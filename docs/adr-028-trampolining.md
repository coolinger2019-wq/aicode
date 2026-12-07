# ADR-028:VM 蹦床化(帧流转数据)——为 async 深帧挂起解阻

> **状态**:提案(待裁决)· **日期**:2026-12-07 · **版本基线**:v1.18.0(2094 项回归全绿)
> **前置**:ADR-027 §7.6.2 —— 返回式暂停点已验证帧深 1 可停可恢复(66/66 逐字一致),帧深 ≥2 全部不一致。

---

## 1. 要解决的问题

`execLoop()` 是**单帧**语义:它只执行栈顶帧,遇到 `OP.RET` 就 `frames.pop()` 并 `return` 返回值;函数调用是 **JS 递归** —— `OP.CALL` → `callValue` → `callCompiled` → 再进一层 `execLoop`。

后果:暂停在帧深 ≥2 时,**外层 execLoop 的续延住在 JS 调用栈上**。返回式暂停点能让内层帧原地保留,但 JS 栈帧无法交给另一个协程 —— 恢复后必然错位(实测两种形态:`exit=1 vs 0`、`M3008 不能比较 undefined 与 int`)。

**目标**:让帧流变成**数据**(`this.frames`),JS 调用栈深度恒为 1,从而任意帧深都能暂停/恢复。

---

## 2. 现状实测(改动面清点)

蹦床化的全部改动面,**已 grep 穷尽**(2026-12-07,v1.18.0):

| 面 | 站点 | 说明 |
|---|---|---|
| `frames.push` | **1 处**(`callCompiled`,建帧) | 唯一的建帧点 |
| `frames.pop` | **3 处**(`OP.RET`、`OP.QMARK` None、`OP.QMARK` Err) | 全部"弹帧即 return" |
| `frames.length` 读 | 4 处 | 深度上限 / beforeLen / 异常截断 / execLoop 入口绑定 |
| `frame` / `code` 句柄 | `execLoop` **入口绑定一次** | `let frame = frames[last]; let code = frame.fn.code` |
| 簿记栈 push | `callStack` + `fsAuthSaved`/`netAuthSaved`/`execAuthSaved`(条件推) | 各自在 `callCompiled` 推、在尾声/catch 弹 |
| `ensuresStack` / `contractEnvStack` | **不在帧面** | 契约是**编译进字节码**的(`requires` 入口检查 / `ensures` 经 resultSlot,失败走 `OP.PANICX`),与帧管理无关 |
| wasm 直调 | `frame_push`/`frame_pop`(`wasmCallFrames`,仅 panic 栈) | **同步返回**,不进 `this.frames`,不受影响 |

**结论:改动面是 1 push + 3 pop + 1 入口绑定 + 若干簿记。** 这不是"重写解释器",是把 4 个站点从"return"改成"继续循环"。

---

## 3. 设计

### 3.1 三个概念分离

| 概念 | 职责 | 现状 | 目标 |
|---|---|---|---|
| **enterFrame** | 建帧 + 形参归一 + `depth++` + `callStack.push` + 授权栈入栈 | 在 `callCompiled` 里,建帧后立刻递归 `execLoop` | 抽出为独立步骤;**被 `OP.CALL` 直接调用** |
| **leaveFrame** | 弹帧 + `depth--` + `callStack.pop` + 授权栈出栈 | 在 `callCompiled` 尾声 | **被 `OP.RET` / `OP.QMARK` 直接调用** |
| **driver** | 驱动循环直到自己那一帧返回 | `execLoop()` 单帧语义 | `execLoop(baseFrame)`:弹帧后若 `frames.length > baseFrame` 则**继续**,否则返回 |

### 3.2 三个站点改写(核心)

```text
OP.RET:
  现状  const v = stack.pop(); stack.length = frame.stackBase; frames.pop(); return v;
  目标  const v = stack.pop(); stack.length = frame.stackBase;
        frames.pop(); leaveFrame();
        if (frames.length > baseFrame) { stack.push(v); rebind(); continue; }
        return v;

OP.QMARK(None/Err 早退):同 RET,只是推的值是 Option/Result 包装

OP.CALL:
  现状  stack.push(this.callValue(callee, args, span));
  目标  const r = this.callValue(callee, args, span);
        if (r === FRAME_PUSHED) { rebind(); continue; }   // 字节码用户函数
        stack.push(r);                                    // 内建/std/方法/wasm 仍同步
```

`rebind()` = `frame = this.frames[this.frames.length - 1]; code = frame.fn.code;`

### 3.3 什么**不进**蹦床(保持同步)

**只有字节码用户函数调用变成帧压入。** 以下全部保持现状的同步返回:

- 内建函数 / `std.*` 模块方法 / `ctor` / `typeobj`(`callStd` / `typeLevelValue` / `constructVariant`)
- **结构体/枚举方法**(`callMethod` 的 `methodImpls` 分支 —— 当前 VM 方法分发已回落 tree `callUser`)
- **wasm 直调**(`wasmExports`,同步返回,不进 `frames`)
- 闭包到 wasm 的 `vclose`

理由:它们都不建字节码帧,本来就不产生"深层续延"。让它们留在同步路径,**把改动面钉死在用户函数调用上**。

### 3.4 `callCompiled` 保留为外部 API

`callCompiled(fnIdx, args, span, noCopySelf, captures)` 的**签名与语义不变**(返回该函数的值)。它变成:

```text
callCompiled = enterFrame(...) → execLoop(baseFrame) → leaveFrame() 由 RET 完成
```

因为 `execLoop` 现在会在 `frames.length > baseFrame` 时继续,`callCompiled` 天然"跑到自己那帧返回为止"。

**关键收益**:`callCompiled` 的所有既有调用方(`runMain` / `runTests` / `spawn` / `sync` 子解释器 / `eval` / 内建 HOF) **一律零改动**。递归只发生在 `callCompiled` 这一层(被内建 HOF 嵌套时),深度浅且有界。

---

## 4. 必须保持不变的语义(契约清单)

逐条都必须有测试锚,任何一条不满足即 **REJECT**:

1. **三引擎/四后端输出逐字一致** —— 尤其 tree vs VM;字节码**不变**(蹦床化是解释器帧管理,不碰 codegen),因此 **AOT 产物(`dist/`)必须仍然可用**。
2. **`M4005 调用栈过深(>250 层递归);如需更深递归请改写为循环`** —— 消息逐字、exit 101 逐字。语义从"保护 JS 栈"变为"保持既有可观察行为",**不得因为蹦床化不再需要它而放松或删除**。
3. **panic 调用栈** —— `e.stack = this.callStack.slice()` 的内容与顺序不变(它本来就是数据栈)。
4. **`--max-steps` / `--max-ms` / `--max-alloc`** —— 计数口径不变;步数是**指令数**,与帧结构无关。
5. **值语义** —— 实参/形参/接收者的 `deepCopy` 判定点不变(`noCopySelf`、`methodArgsNeedCopy`)。
6. **授权栈(fs/net/exec)** —— 入栈/出栈与函数边界严格配对;`M3054`/`M3056`/`M3057` 的首行消息与 exit 101 逐字。
7. **`syncScopeStack` 异常展开** —— catch 时 drain 到 `scopeBase` 的行为不变。
8. **契约 `requires`/`ensures`/`invariant`** —— 在字节码内,不受影响;`M4015` 消息逐字。
9. **暂停点** —— `pauseAtStep` 语义不变;但**帧深 ≥2 现在也必须可恢复**(ADR-027 §7.6.2 的 §126.4 断言必须翻转)。

---

## 5. 风险与缓解(按危险度排序)

### R1 —— 帧句柄重绑遗漏(**最高危**)

`frame` / `code` 在 `execLoop` 入口绑定一次。若在 `CALL`/`RET`/`QMARK` 之后忘记 `rebind()`,接下来会用**旧帧的 code 数组 + 新帧的 ip** 取指令 —— 静默执行错误指令流,不报错、不 panic,只是结果错。

**缓解**:
- `rebind()` 只写一次,三个站点共用;
- **兜底断言**:循环顶 `if (frame !== this.frames[this.frames.length - 1]) throw new Panic('M4001', '内部错误:执行帧未重绑')` —— 开发期启用(可用 `MING_VM_ASSERT=1` 门控),发布期保留字面量但跳过检查。
- 验收:全部 2094 项 + 差分模糊器 0 分歧。

### R2 —— 簿记栈异常展开遗漏

现状:每层 `callCompiled` 各自 catch 一次、各弹一层授权栈。蹦床化后**一个 driver 可能承载 N 层帧**,panic 必须把 N 层的 `callStack` / 授权栈**全部展开**。

现状的 `catch` 只弹一次 → 展开不完整 → 残留授权导致**后续调用被错误放行**(fail-open,安全面)。

**缓解**:driver 入口记录 `base = { frames, callStack, fsAuthSaved, netAuthSaved, execAuthSaved }` 的**长度**,catch 时**截断到这些长度**而不是逐层弹:
```text
frames.length = base.frames;  callStack.length = base.callStack;
fsAuthSaved.length = base.fsAuthSaved;  /* 同理 net/exec */
/* fsAuth 本身恢复为保存值 —— 见 R3 */
```
**截断比逐层弹更安全**:不依赖"每一层都正确配平",一次性把状态按记录长度复位。

### R3 —— 授权栈的条件推/弹配对

现状:`fsAuth !== undefined` 才推,尾声同条件才弹 —— 靠"同一个 `callCompiled` 的局部变量"保证配对。蹦床化后推在 `enterFrame`、弹在 `leaveFrame`,是**两个函数**,局部变量不共享。

**缓解**:把"是否推了"记在**帧对象**上(`frame.fsPushed = fsAuth !== undefined; frame.fsPrev = this.fsAuth`),`leaveFrame` 按帧内记录恢复。这样配对由数据保证,不由控制流保证。

> 这条同时**简化**了现状:三个平行数组(`*AuthSaved`)可退化为帧字段。**但这是行为等价性风险点** —— 若退化为帧字段,须逐字核验 `M3054`/`M3056`/`M3057` 的首行消息(它们含"活跃授权集")。

### R4 —— 性能

每帧不再消耗 JS 栈,但每条 `CALL`/`RET` 多一次分支与重绑。

**缓解**:`tests/bench.mjs` 前后对照;**判定线**:VM 腿墙钟退化 **> 5% 即 REJECT**(与 §60 P3 invariant 判据同口径)。若超线,退化为"只有暂停/恢复需求时才启用蹦床"(双路径)—— **但双路径本身是风险(R6),默认单路径 + 优化**。

### R5 —— AOT 产物兼容

蹦床化不改 codegen,产物应逐字节不变。

**缓解**:`ming build` 产物在改造前后各生成一次,`sha256` 逐字节比对;并用旧产物跑新解释器 + 新产物跑旧解释器(双向)。

### R6 —— 双路径分裂(明确禁止)

**不得**保留"递归版 execLoop + 蹦床版 execLoop"两条路径。两条语义路径 = 两份 bug 面,且测试只覆盖其中一条的概率极高。

**只有一条路径**:蹦床化后,旧的递归行为不存在。

---

## 6. 替代方案(逐个裁决)

| 方案 | 裁决 | 理由 |
|---|---|---|
| **A. 生成器化 execLoop**(`function*`,调用处 `yield`) | **否决** | JS 生成器确实可跨协程持有,但:(1) 每次调用分配一个生成器对象 → 调用密集负载退化;(2) `yield` 必须散布到**每一个**可能调用用户代码的站点(远多于 3 个),改动面比蹦床大一个量级;(3) 生成器与 `try/finally` 的交互会改变 panic 传播细节(§4.3 的逐字对齐风险)。改动面论证:蹦床 3 站点 vs 生成器 N 站点。 |
| **B. 只支持帧深 1 的 async** | **保留为降级预案** | 成立但语义残缺:`async fn` 体内不能把 `await` 放在任何被调函数里(连 `let x = helper(); await ...` 都受限制),实用性低。**若蹦床化 spike 失败,退回此档并如实文档化**,不伪装成 async。 |
| **C. 编译期 CPS 变换** | **否决** | 改变字节码 → AOT 产物不兼容(违反 §4.1),且 CPS 化会让三引擎差分失去可比性。 |
| **D. 异步放进程外(现状)** | **否决(但它是 v1 答案)** | 这正是 ADR-001 的 `spawn` 方案,已在用。本 ADR 的目的是**取代**它作为唯一途径,不是否定它。 |
| **E. 双路径(短函数递归 / 深函数蹦床)** | **否决** | 见 R6。 |

---

## 7. 验收与回归锚

### 7.1 硬门槛(全过才进 §7.3 第 3 项)

| # | 断言 | 判据 |
|---|---|---|
| 1 | 全量回归 | `node tests/run.mjs` **0 失败** |
| 2 | **帧深 1 不退化** | 探针帧深 1 仍 **66/66** 逐字一致;§126.2(K=10)仍通过 |
| 3 | **帧深 ≥2 翻转** | **§126.4 必须从"必须失败"改为"必须一致"**;探针 `verdict = go`(全深度) |
| 4 | AOT 兼容 | 产物 sha256 改造前后一致;双向运行通过 |
| 5 | 深度上限 | `M4005` 消息 + exit 101 逐字 |
| 6 | 差分 | `node tests/fuzz.mjs --seed 44044 --count 40` **0 分歧** |
| 7 | 性能 | `tests/bench.mjs` VM 腿退化 **≤ 5%** |
| 8 | 授权面 | `M3054`/`M3056`/`M3057` 首行逐字;§123 全过 |

### 7.2 建议实施顺序(单独立项,不在本 ADR 内执行)

1. 抽出 `enterFrame` / `leaveFrame`(**纯重构,不改变调用方式**)→ 全量回归绿 = 行为等价证明;
2. 改 `OP.RET` + `OP.QMARK`(三处 pop 点)→ 回归 + §126.2;
3. 改 `OP.CALL`(帧压入)→ 回归 + §126.4 翻转;
4. 加 R1 兜底断言,跑全量 + 差分;
5. bench 与 AOT 双向对照。

**第 1 步是整个改造的行为等价性锚**:如果"抽函数"这一步就红了,说明现状的簿记有隐式耦合,必须先查清再往下走。

---

## 8. 后果

### 8.1 收益

- **任意帧深可暂停/恢复** → async 最小切片(§7.3 第 3 项)解除架构阻塞;
- **JS 栈深度恒为 1** → 深递归不再受 Node 栈限制(但 `M4005` 250 层语义保留,所以对外不可见);
- 帧流变成数据 → 未来"快照/序列化帧"成为可能(不是承诺,是副产品)。

### 8.2 代价

- 解释器核心最热路径(L1: `CALL`/`RET`)多一次分支 + 重绑;
- 簿记栈从"控制流配对"改为"数据配对"(R3)——**表面简化,实为语义迁移**,需逐条验证;
- 一条新的内部错误码位(`M4001` 复用,不新增码)。

### 8.3 风险残留(如实登记)

- 蹦床化**不解决** tree 腿(递归求值器仍需生成器化/CPS,ADR-027 §7.6.2 已登记);
- 蹦床化**不解决** async 的簿记语义(配额/print 行原子/panic 非传染 —— ADR-027 §5.4 已定,实现另做);
- 蹦床化**不引入** async 语法 —— 它只是让 §7.3 第 3 项可以开始。

---

## 9. 一句话结论

**把 `OP.RET`/`OP.QMARK` 的「弹帧即 return」改成「弹帧后继续循环」,把 `OP.CALL` 的用户函数分支改成「压帧后继续循环」,并就地把三处簿记从控制流配对迁移到数据配对 —— 改动面 1 push + 3 pop + 1 绑定,风险集中在重绑遗漏(R1)与异常展开不全(R2),两条都有可验证的兜底。**