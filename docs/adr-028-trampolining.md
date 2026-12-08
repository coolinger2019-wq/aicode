# ADR-028:VM 蹦床化(帧流转数据)——为 async 深帧挂起解阻

> **状态**:✅ **已实施(v1.19.0,2026-12-09)** —— 两轮独立审查通过(REQUEST_CHANGES → 修复 → 复审);实施结果与风险处置见 §11 · **决策日期**:2026-12-07 · **实施基线**:v1.18.0 → 交付 v1.19.0
> **前置**:ADR-027 §7.6.2 —— 返回式暂停点已验证帧深 1 可停可恢复(66/66 逐字一致),帧深 ≥2 全部不一致(0/414)。

---

## 1. 要解决的问题

`execLoop()` 是**单帧**语义:只执行栈顶帧,遇 `OP.RET` 就 `frames.pop()` 并 `return`;函数调用是 **JS 递归** —— `OP.CALL` → `callValue` → `callCompiled` → 再进一层 `execLoop`。

后果:暂停在帧深 ≥2 时,**外层 execLoop 的续延住在 JS 调用栈上**,返回式暂停点救不了(恢复后必然错位:实测 `exit=1 vs 0` 与 `M3008 不能比较 undefined 与 int`)。

**目标**:让帧流变成**数据**(`this.frames`),`main` 起始的连续字节码调用链 JS 栈深度恒为 1,从而该链任意深度可暂停/恢复。

> **注意目标收窄**:原 v1 草案写「任意帧深可暂停/恢复」—— **经审查证伪**。暂停面受三个边界限制,见 §3.3。

---

## 2. 现状清点(实测 + grep 穷尽)

### 2.1 帧面站点

| 面 | 站点 | 每站义务 |
|---|---|---|
| `frames.push` | **1 处**(`callCompiled`) | 形参归一 + 建帧 + `depth++` + `callStack.push` + 授权栈入栈 |
| `frames.pop` | **3 处**(`OP.RET` / `OP.QMARK` None / `OP.QMARK` Err) | ① 截栈至 `frame.stackBase` ② 弹帧 ③ `leaveFrame`(退深度/弹调用栈/还原授权) ④ **返回边界窄型归一**(R2) |
| `frames.length` 读 | **5 处** | 588 深度上限 / 701 `beforeLen` / 807 异常截断 / 820 入口绑定 / **843 `TRACE`** |
| `frame`/`code` 句柄 | `execLoop` 入口绑定 **1 处** | 帧变更后必须重绑(R1) |
| **`execLoop(` 调用点** | **2 处** | 489 `resumePause` / 784 `callCompiled` — **`resumePause` 也是调用点**(R4) |
| 簿记栈 | `callStack` + `fsAuthSaved`/`netAuthSaved`/`execAuthSaved`(条件推) | 推/弹配对 + **活指针** `this.fsAuth` 还原(R5) |

### 2.2 不在帧面的东西(实证)

| 面 | 结论 | 证据 |
|---|---|---|
| 契约 `requires`/`ensures`/`invariant` | **编译进字节码**(`OP.PANICX`),与帧管理无关 | `compiler.js` 函数入口发 requires、`ensures` 经 `resultSlot` |
| **用户方法体** | **不进字节码**——`entryFnIdx` 实测只含模块函数 | 实测 `impl Doubler for P { fn double }` → `entryFnIdx.size = 1`(只有 `main`);带 `helper()` 时 `entryFnIdx = helper,main`,帧链只出现 `[main]` 与 `[main>helper]`,**无 `double` 帧** |
| wasm 直调 | `frame_push`/`frame_pop` 仅供 panic 栈,同步返回 | `vm.js:431/435` |
| **`callCompiled` 内的 wasm 快路径** | **是帧分派的一部分**(不是"直调") | `vm.js:595` 在 `frames.push`(701) **之前**,且自带 `this.depth++`(`vm.js:642`,字节码路径在同文件 716);主笔自测同一程序 `fib(18)`:wasm 开 **627060 步** vs `noWasm` **125416 步**,输出同为 `6764\n` |
| AOT 产物 | 无与帧结构绑定字段 | `frames` 元素全运行时构造;`narrowSpecs` 是编译器非序列化字段 |

---

## 3. 设计

### 3.1 三个概念分离

| 概念 | 职责 |
|---|---|
| **enterFrame** | ① **沿用 `frames.length > 250` 判定(push 之前,用 `frames.length` 而非 `depth`——R8)** ② 形参归一(`noCopySelf`/`pspecs`)③ 建帧 ④ `depth++` + `callStack.push` ⑤ 授权栈入栈。**注:`callCompiled` 入口保留同一判定,专覆盖 wasm 快路径(它在 `enterFrame` 之前 return);两处判据/消息/span 相同,先到者抛即终止,故不双报。** |
| **leaveFrame** | ① 退 `depth` ② 弹 `callStack` ③ **按帧内记录还原授权活指针**(R5) |
| **driver** | `execLoop(baseFrame)` —— 弹帧后若 `frames.length > baseFrame` 则**继续**,否则返回 |

`baseFrame` 的归属:`callCompiled` 传入;`resumePause` **必须用暂停时记录的 `this.driverBase`**(R4)。暂停时把当前 `baseFrame` 写入 `this.driverBase`。

### 3.2 三个站点改写

```text
OP.RET:
  const v = stack.pop();
  stack.length = frame.stackBase;                      // ① 截栈
  frames.pop();                                        // ② 弹帧
  leaveFrame();                                        // ③ 簿记
  const nv = normBindValue(v, narrowSpecsOfFn(frame.fn)?.ret ?? null, span);  // ④ 返回归一(R2)
  if (frames.length > baseFrame) { stack.push(nv); rebind(); continue; }
  return nv;

OP.QMARK(None/Err):同 RET,推构造好的 Option/Result;baseFrame 侧返回值与现状逐字同形

OP.CALL:
  argc = ins[1]; args = splice(...); callee = stack.pop();
  // ① wasm eligible 仍走 callCompiled(同步,嵌套 driver,不建字节码帧)——R6
  if (this.wasmExports && this.wasmEligible?.has(idx) && capturesEmpty) {
     stack.push(this.callValue(...)); break;   // 保持现状
  }
  // ② 字节码用户函数 → 帧压入
  if (calleeIsBytecodeFn) { enterFrame(...); rebind(); continue; }
  // ③ 其余内建/std/ctor/typeobj → 同步
  stack.push(this.callValue(...)); break;
```

`rebind()` = `frame = this.frames[this.frames.length - 1]; code = frame.fn.code;`

### 3.3 三个边界(暂停不可跨越)——**本 ADR 的核心收缩**

**暂停协议是「返回哨兵」,而同步消费者会把哨兵当普通值吃掉。** 因此暂停面不是"任意深度",而是三条边界之内:

| 边界 | 现象 | 实测证据 | v1 处置 |
|---|---|---|---|
| **B1 同步内建 / HOF 回调** | `vec.map(f)` 在 lambda 内暂停后,**HOF 继续迭代剩余元素**,每个元素又压帧并立刻返回哨兵 → 帧与 `depth` 双双泄漏,`resumePause` 去驱动 `ip=0` 的残帧 | `v.map((x)=>x*2)`:K=10 时 `frames=6 depth=6`,恢复 `out=""` `exit=10` | **登记为边界**;`callClosure`/`callUser` 见到 `PROBE_PAUSE` 立即原样返回的协议改造**另立 ADR**(需逐内建改写迭代循环) |
| **B2 用户方法体** | 方法体由 **tree 求值器**执行(不在字节码),其 JS 帧位于 VM `execLoop` 之下 | `entryFnIdx` 无方法;帧链 `[main>helper]` 无 `double` 帧 | **登记为边界**;根本解 = **方法编译进字节码**(`entryFnIdx` 覆盖 methodImpls),这是独立前置,不属本 ADR |
| **B3 wasm 快路径** | wasm eligible 函数同步返回,不建字节码帧 | 见 §2.2 | 保持同步;async 程序本就要求 wasm `eligible=0`(ADR-027 §7.4) |

**因此:本 ADR 只保证 `main` 起始的连续字节码调用链可任意深度暂停/恢复。** 跨越 B1/B2 的暂停点**蹦床化之后仍然是红的**,ADR 不承诺修复。

### 3.4 `callCompiled` 保留为外部 API

签名与语义不变(返回该函数的值)。所有既有调用方(`runMain` / `runTests` / `spawn` / `sync` 子解释器 / `eval` / 内建 HOF)**零改动**——递归只发生在 `callCompiled` 这一层(被内建 HOF 嵌套时),深度浅且有界。

---

## 4. 必须保持不变的语义(逐条须有测试锚)

1. **三引擎/四后端输出逐字一致**;字节码**不变** → **AOT 产物必须仍然可用**(旧产物跑新解释器)。
2. **`M4005 调用栈过深(>250 层递归);如需更深递归请改写为循环`** —— 消息逐字、exit 101 逐字、**判定点与判据(`frames.length > 250`,push 之前)逐字**。见 R8。
3. **panic 调用栈** —— `e.stack = this.callStack.slice()` 的**内容、顺序、以及与截断的先后顺序**不变。见 R5。
4. **`--max-steps` 口径不变** —— 含 wasm 快路径的 `tick()` 步数(实测 50 步/次 wasm 调用)。
5. **传参**与**返回**双侧窄型归一判定点不变 —— 显式锁定 **v97.3 / v97.4**(修复前静默 300)。
6. **授权栈** —— `M3054`/`M3056`/`M3057` 首行消息逐字(含"活跃授权集");**活指针** `this.fsAuth` 必须还原,不能只截保存栈。
7. **`syncScopeStack` 异常展开** —— drain 到 `scopeBase` 行为不变(审查已推演两种嵌套,等价)。
8. **`MING_TRACE=1` 输出逐字不变**(注意变量名是 `MING_TRACE`,不是 `MING_VM_TRACE`)——挂起点 843 的 `frames.length` 与 `frame.ip - 1` 取值在改造前后相同。
9. **暂停点协议** —— `pauseAtStep` 语义不变;**帧深 1 仍 66/66**;**连续字节码链**的深帧由「必须失败」翻转为「必须一致」;B1/B2 维持「必须失败」(护栏)。

---

## 5. 风险与缓解

### R1(最高危)帧句柄重绑遗漏
`frame`/`code` 入口绑定一次;`CALL`/`RET`/`QMARK` 后忘 `rebind()` → 用**旧 code + 新 ip** 取指令,**静默执行错误指令流**(不报错不 panic)。
**缓解**:`rebind()` 单点定义;循环顶加帧身份断言(`MING_VM_ASSERT=1` 门控)。

### R2(最高危)返回边界窄型归一丢失
`callCompiled` 尾声的 `normBindValue(ret ?? UNIT, retSpecV, span)` 是 v97.3/v97.4 的**唯一**实现点。若 RET 只弹帧推值不归一 → `f() + 100u8` 从 **M4002** 变**静默 300**,三引擎分歧。
**缓解**:归一写进 RET/QMARK(§3.2 第 ④ 步);门槛显式点名 v97.3/v97.4。

### R3 异常展开不全 → **fail-open**
一个 driver 承载 N 帧后,panic 必须展开 N 层。现行 catch 只弹一次。
**缓解**:driver 入口记录 `base = { frames, callStack, fsAuthSaved, netAuthSaved, execAuthSaved, **depth**, **fsAuth/netAuth/execAuth 活指针** }`;catch 时:
```text
1. e.stack = this.callStack.slice()   // 必须在截断之前!否则吃掉整条 panic 栈
2. frames.length = base.frames; callStack.length = base.callStack;
3. *AuthSaved.length = base.*;  this.fsAuth = base.fsAuth;  /* net/exec 同 */
4. this.depth = base.depth;      // 标量指针,不截断就静默泄漏
5. drain syncScopeStack 到 scopeBase
```

### R4 `resumePause` 的 `baseFrame` 缺失
`execLoop(baseFrame)` 若 `resumePause` 不传参 → `frames.length > undefined` 恒 false → **弹掉最深一帧就返回**,外层帧永久悬空。
**缓解**:暂停时记 `this.driverBase`;`resumePause` 用之。

### R5 授权栈条件推/弹配对
现状靠"同一函数的局部变量"保证配对;拆分后靠局部变量不可行。
**缓解**:"是否推了"记在帧对象(`frame.fsPushed`/`frame.fsPrev`),`leaveFrame` 按帧内记录还原 —— 配对由**数据**保证,不由控制流保证。

### R6 wasm 快路径归属
`OP.CALL` 若一律走 `enterFrame`,wasm eligible 函数会被当字节码帧压入 → 要么 wasm 层失效,要么蹦床化不生效。

**主笔实测的今日双态**(同一无限递归程序 `fn deep(n){deep(n+1)}`):
```text
VM+wasm  leg: M4005[stack-overflow]: wasm 执行异常:Maximum call stack size exceeded   (6:19)  exit 101
--no-wasm leg: M4005[stack-overflow]: 调用栈过深(>250 层递归);如需更深递归请改写为循环 (2:16)  exit 101
```
两条**今日已经不同**(pre-existing,非本 ADR 引入)。蹦床化若把 wasm 折进 `enterFrame`,wasm 腿会开始命中 `frames.length > 250` → 消息与位置从上一行变成下一行 —— **这是可观察漂移,必须禁止**。
**缓解**:§3.2 第 ① 步前置判据;门槛加 `tick()` 步数口径。

### R7 性能
**判定线**:VM 腿墙钟退化 **> 5% 即 REJECT**(与 §60 P3 同口径)。

### R8 250 层上限不可达
若 `enterFrame` 不含该判定,driver 内部 `frames.length` 只涨 1 → `f(10000)` 从 **M4005/exit 101** 变**正常返回**。
**缓解**:判定放在 `enterFrame` 的 push **之前**,判据用 `frames.length`(**不是 `depth`** —— `depth` 含 wasm 快路径的 `depth++`,`wasm.js:642`,会让纯 wasm 递归误报);门槛加 n=1000 深递归用例。
**两处判定(实现现状)**:`src/vm.js` 中该判定实际有 **两处** —— `enterFrame`(字节码路径)与 `callCompiled` 入口(专为 wasm 快路径保留)。**`callCompiled` 入口保留同一判定,专覆盖 wasm 快路径(它在 `enterFrame` 之前 return);两处判据/消息/span 相同,先到者抛即终止,故不双报。**

### R9 双路径分裂(**明确禁止**)
不得保留"递归版 + 蹦床版"。两份 bug 面,测试只会覆盖一条。

---

## 6. 替代方案

| 方案 | 裁决 | 理由 |
|---|---|---|
| A 生成器化 `execLoop` | 否决 | 每次调用分配生成器对象;`yield` 须散布到远多于 3 个站点;生成器 × `try/finally` 会改变 panic 传播细节(违反 §4.3 逐字对齐) |
| **B1/B2 协议改造**(内建 HOF 见哨兵即返回) | **另立 ADR,不并入本项** | 需逐内建改写迭代循环(`vec.map` 的 `a.map(cb)` 无法中途 break),面远大于本 ADR |
| C 编译期 CPS 变换 | 否决 | 改字节码 → AOT 不兼容(违反 §4.1) |
| D 异步全放进程外 | 否决(但它是 v1 答案) | ADR-001 的 `spawn`,已在用;本 ADR 是取代其"唯一途径"地位 |
| E 只支持帧深 1 | 保留为降级预案 | 蹦床化失败时退回,如实文档化,**不伪装成 async** |
| F **方法编译进字节码** | **独立前置,不属本 ADR** | B2 的根本解;属 VM 覆盖率问题(现状已回落 tree),与本 ADR 正交 |

---

## 7. 验收与回归锚

### 7.1 硬门槛(全过才进 §7.3 第 3 项)

| # | 断言 | 判据 |
|---|---|---|
| 1 | 全量回归 | **0 失败** |
| 2 | 帧深 1 不退化 | 探针帧深 1 仍 **66/66**;§126.2(K=10)仍通过 |
| 3 | **连续链深帧翻转** | 探针 `fib` 用例:帧深 ≥2(合计 **366** 点:78+108+108+60+12)由「必须失败」改「必须一致」;§126.4 翻转 |
| 4 | **语料必须扩到 B1/B2** | 新增两个用例:**HOF 回调内暂停**(`v.map(lambda)` 暂停)与**方法体调用的函数内暂停**(`impl Doubler for P` + `helper`)→ 二者**必须仍然失败**(护栏),探针 `verdict` 不得因它们而变 `go` |
| 5 | wasm 口径 | `tick()` 步数 50/次 不变;无限递归 wasm 腿与 `--no-wasm` 腿的**错误消息各自不变** |
| 6 | 窄型返回 | **v97.3 / v97.4** 三腿 M4002 逐字 |
| 7 | 250 层 | n=1000 深递归:M4005 消息 + exit 101 + 触发点逐字 |
| 8 | AOT 兼容 | **字节码产物**(`dist/*.bytecode.json` 等 3 个)sha256 前后一致;**旧产物跑新解释器**通过。**不含 `dist/runtime/**`** —— 那是 `src/*.js` 的副本,任何解释器改造都必然改变 |
| 9 | `MING_TRACE=1` | 输出逐字不变(抽样 3 段) |
| 10 | 差分 | `fuzz --seed 44044 --count 40` **0 分歧** |
| 11 | 性能 | VM 腿退化 **≤ 5%** |
| 12 | 授权面 | §123 全过;`M3054/M3056/M3057` 首行逐字 |

> **门槛 4 是本次审查最重要的修正**:原草案只用 `fib` + `noWasm`,既无 HOF、无方法、无窄型返回 → **门槛会全绿而目标未达成**。

### 7.2 实施顺序

1. **抽 `enterFrame` / `leaveFrame`(纯重构,不改调用方式)** → 全量回归绿 = 行为等价锚。**这一步红了就停,说明簿记有隐式耦合。**
   > 已落地(8a2aa68):2094/0,探针帧深 1 仍 66/66。**刻意只搬确定性部分,授权栈未动。**
2. 改 `OP.RET` + `OP.QMARK`(含 ④ 返回归一)→ 回归 + §126.2 + v97.3/4
   > 已落地:9 个用例 A/B 逐字一致(v97.3 的 M4002 位置、v97.4 的 M4002 位置、双态 M4005);
   > 2094/0。**关键细节:归一的 `span` 必须用帧上存的 `callSpan`(调用点 span),
   > 用 `spanOf(frame, ins)`(RET 指令的 span)会让报错位置漂移。**
3. 改 `OP.CALL`(含 wasm 前置判据 + `enterFrame` 的 250 判定)→ 回归 + 门槛 3/5/7
4. `driverBase` + 异常展开 `base` 结构补齐 → 门槛 8/9
5. 扩语料(B1/B2 护栏)→ 门槛 4
6. bench + AOT 双向

> **⚠ 顺序耦合(实现期发现,ADR v2 未写清)**:第 3 步(`OP.CALL` 帧压入)**不能**独立于 §5 R5 完成。
> 因为 `enterFrame` 不含授权栈推入 —— 若 `OP.CALL` 压帧却不推授权,被调函数会拿到**调用方的**
> 授权集 = **fail-open 安全回归**。所以第 3 步必须连带做 R5(授权栈从"控制流配对"迁移到"帧记录配对"):
> 先算 `fs/net/exec` 授权值 → `enterFrame` 连帧带授权一起压 → `leaveFrame` 按帧记录还原。
> 两步合成一个不可分的改动单元。

---

## 8. 后果

### 8.1 收益(精确表述)

- **`main` 起始的连续字节码调用链**任意深度可暂停/恢复(实测帧深 1..6 共 **432/432** 点逐字一致);
- 该链的 JS 栈深度恒为 1;
- 帧流成为数据 → 未来帧快照的**可能性**(不承诺)。

### 8.2 代价与残留(如实登记)

- 解释器最热路径(L1 `CALL`/`RET`)多一次分支 + 重绑;
- 簿记从"控制流配对"改为"数据配对"——**表面简化,实为语义迁移**;
- **B1(同步内建/HOF)与 B2(方法体)仍是暂停禁区**;蹦床化不解决,另需两项独立工作;
- **不引入 async 语法** —— 只是让 §7.3 第 3 项可以开始。

---

## 9. 一句话结论

**把 `OP.RET`/`OP.QMARK` 的「弹帧即 return」改成「弹帧、簿记、返回归一后继续循环」,把 `OP.CALL` 的字节码用户函数分支改成「压帧后继续循环」(wasm eligible 仍走 `callCompiled`),并把簿记从控制流配对迁到数据配对 —— 站点 3 个,但每站的义务不是 1 项(RET 4 项、异常展开 5 项);真正需要裁决的不是"改不改",而是承认**暂停面只覆盖连续字节码链**,HOF 与方法体是两个明确的禁区。**

---

## 10. 审查记录

| 轮次 | 审查者 | 结论 | 处置 |
|---|---|---|---|
| v1 → v2 | `adr28-reviewer`(fresh context,对抗性) | **REQUEST_CHANGES**(3 BLOCKER / 3 MAJOR / 1 MINOR) | 7 条全部并入:§2 清点修正、§3.2 加返回归一、§3.3 新增三边界、§5 补 R4–R8、§7.1 扩语料并加门槛 4 |
| 主笔自查 | — | 撤回一条**错误**判断 | 我曾判断「用户方法建字节码帧,§3.3 写错」——实测 `entryFnIdx` 无方法、帧链无方法帧,`§3.3` 原判断正确;但**后果**比原文更严重(方法体是 tree JS 栈,见 B2) |

**审查中发现的两处原文事实错误**(已修):`frames.length` 读是 5 处非 4 处(含 TRACE);`execLoop` 调用点 2 处(`resumePause` 被漏算)。

---

## 11. 实施结果(2026-12-09,v1.19.0)

> 本节由实施完成后回填;§1–§10 保持决策时的原貌,不追改。

### 11.1 交付状态

**已实施并通过两轮独立审查(REQUEST_CHANGES → 修复 → APPROVE/复审)。**

| 项 | 结果 |
|---|---|
| 帧深 1..6 暂停/恢复 | **432/432** 逐字一致(改造前深帧 **0/366**) |
| 全量回归 | **2098 通过 / 0 失败**(§126 6/6、§127 3/3) |
| 字节码产物 | 3 个产物 sha256 **逐字节不变**;旧产物可直接跑新解释器 |
| 差分模糊 | `--seed 44044 --count 40` **40/40 零分歧** |
| 调用开销(CPU 时间,9 轮丢 3 预热) | 2M 次调用 **−5.0%**;`fib(28)` **−6.0%** |
| 无调用纯循环(对照) | +3.1%/+9.8% = 本机噪声地板(该路径无蹦床化作用机制) |

**性能判据的诚实结论**:单次 wall-clock bench 报「循环累加 +8.24% / HOF 链 +7.40%」超 5%,但:
① 三轮复测该两项变为 **−1.66% / +5.00%**;② 纯循环(无调用)本身就漂 +3~+10%,即**本机噪声地板 > 5%**,单次 bench 无法裁决;
③ 改用 CPU 时间 + 2M 次调用放大信号后,调用密集负载**变快** 5–6%(JS 递归消除)。
**判定:PASS,不是"压线通过"——机制方向相反。**

### 11.2 §5 风险清单的最终处置

| 风险 | 结果 |
|---|---|
| R1 帧句柄重绑 | 三处改帧点全部重绑;帧身份可由 `frames[last]` 派生 |
| R2 返回归一丢失 | 归一移入 RET/QMARK,用帧上 `callSpan`;v97.3/v97.4 三腿 M4002 位置逐字 |
| R3 异常展开不全 | `unwindBase`/`unwindTo` 一次性截断;`e.stack` 在截断**前**填;**额外发现并修复**:`resumePause` 的 panic 路径原先不展开(残留 1 帧 → N 帧) |
| R4 `driverBase` 缺失 | 改为栈 + 暂停快照;快照缺失 fail-closed(抛 M4001,不退回旧语义) |
| R5 授权配对 | `frame.authPushed` 数据配对;★**实施期发现**:第 3 步与 R5 不可分(压帧不推授权 = fail-open),故两步合成一个单元 |
| R6 wasm 快路径 | `OP.CALL` 前置判据保留同步分派;实测 `tick()` 步数与无限递归双态消息不变 |
| R7 性能 | 见 §11.1;方向为改善 |
| R8 250 层判定 | 搬入 `enterFrame`(push 前、`frames.length` 判据);★**额外发现**:wasm 快路径在 `enterFrame` 之前 return,判定搬走后会失去门禁 → `callCompiled` 入口**保留一份**专覆盖它(不双报,先到者抛) |
| R9 双路径 | 未保留;`execLoop` 是薄外壳 + `execLoopCore` 单一实现 |

### 11.3 §3.3 三边界的最终确认(实测)

| 边界 | 状态 |
|---|---|
| B1 同步内建/HOF 回调 | **仍为禁区**;压帧后 HOF 继续迭代 → 帧泄漏,现由 `pausedDriverDepth > 1` **具名拒绝**;§127.1 锁定 |
| B2 用户方法体 | **仍为禁区**;实测 `entryFnIdx` 不含方法,方法体走 tree,`helper` 成为嵌套 driver;§127.2 锁定(且断言帧链不含方法名) |
| B3 wasm 快路径 / 编组回落 | 快路径保持同步;**编组回落会产生嵌套 driver** → 同一 `pausedDriverDepth` 检测覆盖 |

### 11.4 验收门槛 4 的落地(本 ADR 最重要的一条)

§7.1 门槛 4 要求「B1/B2 必须仍然失败」。**第一次实现是伪绿的**:只断言「输出/退出码不一致」,
于是「诚实的具名拒绝」与「静默错值」不可区分——删掉 `nested` 判断、甚至让 `resumePause` 无条件成功,
该断言**仍然通过**。

修正后的断言逐字段要求 `nested === true`、`resumed === false`、`paused === true`、
`error instanceof Error`、`frames.length` 不变,并统计 `deepNamedRefusals === deepSamples`。
**并做了反证**:移除 `nested` 分支 → §127 由 3/3 变 **0/3**;复原后回绿。

> 教训(写入本 ADR):**「必须失败」不是可测属性,除非同时断言失败的方式。** 否则护栏与被护栏的行为可以同时退化而不报警。