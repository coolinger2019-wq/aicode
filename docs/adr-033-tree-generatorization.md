# ADR-033: tree 生成器化 —— 挂起请求的形状与驱动器契约

> **状态**:**提案(未实施,零实现改动)** —— 本 ADR 只定形状与契约,`src/interp.js` 仍保持 v1.24.0 原样。本版 v1.25.0 = **设计落盘**;实现归后续版本(判决见 §15) · **决策日期**:2026-12-10 · **决策基线**:v1.24.0(2192 项回归全绿,等价性骨架已交付)
> **授权来源**:维护者「先写 ADR-033 定挂起请求的形状 + 驱动器契约,再动 15 个方法」(2026-12-10)· 前一步 = `plan.md` §20(等价性骨架,v1.24.0)
> **前置**:ADR-028(v1.19.0 蹦床化:帧落堆、`driverBaseStack`、§3.3 嵌套 driver 禁区)· ADR-030(v1.21.0 宿主 Future 桥:单挂起点、真挂起/恢复协议)· ADR-031(v1.22.0 tree 同步宿主:拒绝面从声明位收到调用点)· ADR-032(v1.23.0 多挂起点:`hostPendings` / 按 `reqId` 注入 / `M4023` 退役)
> **关联**:`plan.md` §21 = 本 ADR 的合同(S1–S8 裁决 + A1–A10 验收)· `tests/tree_gen_inventory.json` = 第二步的**逐项作业清单**(98 键 / 15 方法 / 14 回调)· `docs/diagnostics.md` M4021 / M4024 行 · `docs/capabilities.md` 宿主桥行
> **立场**:本 ADR 定「生成器化之后 tree 侧的形状、驱动契约与禁区口径」,**不写实现代码**。文中〔源码确认〕= 决策日在工作树(v1.24.0)读到的源码;〔实测〕= 决策日跑出的真实计数;〔合同〕= `plan.md` §20/§21 的预裁文本。**所有 M 码消息以 `src/*.js` 的实际发射文本为唯一事实来源**(§2/§5/§8 逐字抄录,不凭记忆)。

---

## 1. 问题:三处必须先裁决,不能边写边定

### 1.1 起点(v1.24.0 的代码事实)

〔实测,`node tests/tree_gen_skeleton.mjs --check`〕

| 事实 | 数字/位置 |
|---|---|
| `class Interp` 方法 | **80**(15 携带续延 + 65 叶子) |
| 必须 `yield*` 的调用点 | **98** |
| 其中在**箭头回调内**(`yield*` 写不进去,必须改写为循环) | **14** |
| 别名引用(`this.<携带方法>` 不带调用) | **0** |
| 既有生成器 | **1**(`iterate`,**产出型** —— 给 `for-in` 产出元素) |
| 15 个携带续延方法的**角色拆分** | **14 个生成器** + **1 个驱动器**(`runMain`,见 §4) |
| 第二步应翻 `yieldStar` 的键 | **97**(98 减去 `runMain｜callUser｜1` ——它在驱动器里 pump,不 `yield*`) |
| 携带续延方法 | `evalExpr` `execBlock` `execStmt` `evalCall` `evalField` `evalStructLit` `callUser` `callClosure` `callLocalFn` `callMethod` `vecMethodImpl` `assignTo` `checkEnsures` `callHostPortTree` `runMain` |

〔源码确认〕tree 侧现在**没有挂起面**:`runMain` 返回 `{ value, exitCode }`;含端口调用且拿到未决 Promise 时,`callHostPortTree` 抛 **M4021**("tree 引擎无法让出")。v1.23.0 的多挂起点只在 VM 侧(`hostPendings` / `resumeWith` / `driveHostLoop`)。

### 1.2 待裁决 A:`yield` 出去的东西是什么形状

`bin/ming.js` 的驱动靠 `isHostAwait(res)` 分流,而它的判据是 `res?.paused === true && res.reason?.kind === 'host-await'`。若 tree 自造一套形状(比如 `{ __suspend: true, ... }`),就必须在驱动里加一层翻译 —— 而"同一个语义有两份文本/两条路径"正是 ADR-028 §5 R9 与 ADR-032 §5 反复吃亏的地方。

### 1.3 待裁决 B:谁驱动(pump)生成器,`runMain` 的同步形状怎么保

`runMain` 是**同步 API 的边界**:`bin/ming.js`、`tests/run.mjs`(2185 项里的绝大多数)、`repl`、wasm 编组回落、`eval()` 内层、`sync` worker 全按 `{ value, exitCode }` 读它。生成器化后若让 `runMain` 直接**返回生成器**,这五个面同时裂。反过来,若 `runMain` 留在外面,它必须自己把生成器开到"完成"或"挂起"——这就是驱动器(pump)的形状问题。

### 1.4 待裁决 C(不在维护者点名里,但必须先答):禁区口径

生成器化**技术上**让 tree 具备了在 HOF 回调里挂起的能力:那 3 处 `vecMethodImpl` 的 `sort/map/filter` 回调一旦改成 `for` 循环,`yield*` 就能从回调体一路传到驱动。而 VM 在同样位置会抛 **M4024**。

**这是能力扩张,不是实现细节** —— 必须先裁决,否则第二步会顺手把 tree 做得比 VM 更宽,而且是**无声**地更宽。

---

## 2. 决策 S1:挂起请求 = VM `pauseReason` 的**逐字同构**

〔源码确认〕`src/vm.js` 构造挂起理由(宿主派发处):

```js
this.pauseReason = {
  kind: 'host-await', fn: h.name, reqId: h.reqId, args: h.args,
  span, stack: this.callStack.slice(),
};
```

〔源码确认〕驱动分流(`bin/ming.js`):

```js
function isHostAwait(res) {
  return res?.paused === true && res.reason?.kind === 'host-await';
}
```

**决策**:tree 的生成器**直接 `yield` 这个对象本身**(同一字段名、同一语义、同一 `kind` 常量)。禁止包装层、禁止改 `kind`、禁止改字段名。

**理由三条**:

1. **驱动零改动**。`driveHostLoop` 的六步(取 `want` → 定位句柄 → 二选一注入 → `race` → 赢家只标记)对 tree/VM 完全同构 —— 这份协议只有一个事实来源。
2. **诊断位置单一事实来源**。`span` 进 M4002/M4022 的报错位置,`stack` 进 panic 栈。若 tree 另造字段名,`panicInfoJson` 与两处消息模板就得各写一份分歧逻辑。
3. **给面 2 留锚点**。`yield` 表达式的**返回值**就是注入值(见 S2),所以「值位置不得出现 generator」这条判据可以直接落在 `yield` 的接收处,不需要额外约定。

**三个字段在 tree 侧的来源〔源码确认〕**:

| 字段 | VM 来源 | tree 来源 | 是否同形 |
|---|---|---|---|
| `fn` | 句柄 `h.name` | `callHostPortTree` 内的端口名 | ✅ |
| `reqId` | 句柄 `h.reqId` | 同一 `hostPendings` 编号(与 VM 共用 `Interp` 字段) | ✅ |
| `args` | 已编组的 JS 实参 | 同(`hostArgToJs` 后) | ✅ |
| `span` | 调用点 span | 调用点 span(`callHostPortTree` 已有) | ✅ |
| `stack` | `this.callStack.slice()`(`{name, span}`) | **同一个字段** —— `src/interp.js:1465` 已有 `this.callStack = []`,元素形状同为 `{name, span}`,`callUser` 在 1740 push、1766/1785 pop、1779 供 `panicInfoJson` 取用 | ✅ |

> **这条是本 ADR 最省事也最关键的裁决**:`stack` 不需要新建数据结构,`Interp.callStack` 已经存在且形状一致 —— 若拍脑袋新造一个"tree 专用栈",两引擎的 panic 栈会立刻分歧。

**边界(本 ADR 明确排除)**:tree **只产出** `kind: 'host-await'`。`PROBE_PAUSE`(`src/vm.js:18` 的 `Symbol`)是 VM 蹦床 X2 面的产物,tree 无对应物。将来若 tree 需要第二种挂起理由,**必须新增 `kind` 值**(不复用 `host-await`),且 `isHostAwait` 对它继续返回 `false`。

---

## 3. 决策 S2:归一化留在**引擎侧**,生成器只见 Ming 值

〔源码确认〕VM 现在的路径:驱动调 `interp.resumeWith(h.value, want)` → 内部 `injectHostValue` 做两层归一(`hostResultToMing` + 深拷贝)→ 把**Ming 值**推上操作数栈。

**决策**:tree 的 `resumeWith(value, reqId)` 走**同一条归一** —— 先归一成 Ming 值,再 `gen.next(normVal)`。因此 **AWAIT 处 `yield` 表达式的值恒为 Ming 值**,永远见不到原始 JS 值。

**理由**:归一(JS 值 ↔ Ming 值)只能有一个事实来源。若让生成器接收原始 JS 值再自己归一,`hostReadyValue` 这段逻辑就会在 AWAIT 分支里出现第二份 —— 而 ADR-030 §6.5 与 ADR-032 §9 的两次教训正是"双路径必漂移"。

**推论(必须写清)**:`resumeWith` 是**唯一注入入口**。驱动器不得走 `gen.next()` 之外的注入路径(不得直接改实例字段再 pump)。

---

## 4. 决策 S3:驱动器契约 —— `runMain` 保持**普通函数**,内部 pump

形状(伪码,**是契约不是实现**):

```
runMain(argv) {
  this.driverGen = this.#mainGen(argv);   // *mainGen 是生成器函数
  return this.#pump(START);               // 驱动到 完成 或 挂起
}

#pump(injected) {
  r = (injected === START) ? this.driverGen.next() : this.driverGen.next(injected);
  if (!r.done) {                          // ← 挂起
    this.pauseReason = r.value;           // 形状见 S1
    return { value: PROBE_PAUSE_TREE, exitCode: 0, paused: true, reason: r.value };
  }
  this.driverGen = null;                  // 一次性
  this.checkAbandonedHostFutures();       // ADR-032 §9 的教训
  return { value: r.value, exitCode: <退出码通道,逐字同现状> };
}

resumeWith(value, reqId) {
  norm = <与 VM 同一份归一>;
  return this.#pump(norm);                // 唯一注入入口
}
```

**七条契约**:

| # | 契约 | 为什么是硬约束 |
|---|---|---|
| **R1** | `runMain` / `runTests` 的**签名与返回形状不变**。非挂起路径**逐字**同现状(含退出码通道:payload 为 `int` 才取退出码,`async fn main` 按 `Future` 载荷判定) | 五个调用面(bin/tests/repl/wasm 回落/`eval` 内层)按 `{value, exitCode}` 读。形状一变,2185 项里的绝大多数会以**内部错误**而不是断言失败的形式炸 |
| **R2** | 生成器对象**只存活在实例字段**;`done` 后置 `null`;对已完成实例再 `resumeWith` → **M4001 具名失败** | 复用已完成的生成器 = 静默返回 `undefined` 当值(ADR-032 §3 同类故障) |
| **R3** | Panic **原样穿透**驱动器,不得 `catch` 后改写或重抛 | 报错位置由 Panic 自带 span 决定(S1 的 `span`)。驱动器若 catch,`M4022` 的位置会漂到驱动里 |
| **R4** | 完成路径**必须**调 `checkAbandonedHostFutures()` | ADR-032 §9 实测过:只查一条腿会漏 `let f = port(); let x = await g(); return 0;` |
| **R5** | `reqId` 不匹配 / 缺失 → **M4001**,不得降级成"注入最近一个值" | 错值恢复比崩溃更坏(ADR-032 §3 实测:`101,202` 变 `202,202` 且 exit 0) |
| **R6** | 挂起态**跨 `runMain` 返回存活**:帧在生成器对象里(天然满足),但 `pauseReason` 必须**留在实例上** | `bin` 读的是 `res.reason`(S1)。若只在局部变量里,驱动拿不到 `reqId` |
| **R7** | 驱动器**禁止**在 `catch` 里重新 pump | 二次 pump = 重放进一段已执行的求值 → 零重放承诺破 |

**`PROBE_PAUSE_TREE` 的取值**:〔源码确认〕`PROBE_PAUSE` 在 `src/vm.js:18` 定义,**未导出**。tree 需要一个**同语义不同实例**的哨兵(因为 `bin` 只按 `paused && kind` 分流,不认哨兵身份)。决策:tree 侧使用**自己的** `Symbol`,**不得**从 `vm.js` 导入(否则 `interp.js → vm.js` 的 ESM 循环导入,ADR-005 §9 已踩过)。

**`runTests` 的口径**:`ming test` **不装端口表**(`bin` 侧对 `--host` 具名拒绝),所以 test 体内调端口得到的是 **M4019**(未提供端口),**挂起不可达**。若将来支持 test 面挂起,按 §5 禁区口径处理(见 §6.4),本 ADR 不预支。

---

## 5. 决策 S4:**嵌套禁区口径不变(M4024)** —— 本 ADR 最重要的否决项

〔源码确认〕VM 的判定(`src/vm.js:615`),消息逐字:

> `M4024` · `宿主挂起发生在嵌套 driver 内:await 位于 HOF 回调/方法体/wasm 编组回落等 ADR-028 §3.3 禁区,v1 不可恢复;请把 await 移到普通调用链上`
> 位置 = `this.pauseReason?.span ?? null`
> 触发条件 = `pausedDriverDepth > 1`

**决策**:tree 生成器化后 **保留同一禁区**,同一诊断码、**同一消息文本**、同一位置口径。挂起只允许发生在「`main` 起始的**连续 `yield*` 链**」上。

**三条理由**:

1. **三/四引擎差分是语义合同**。tree 单方面更宽 → 该区**不可测**:差分器只会看到"一边成功、一边 M4024"。宁可两边都拒绝。
2. **能力扩张应独立 ADR**。放宽 HOF 挂起 = 新的语义面(嵌套挂起下的恢复顺序、`hostPendings` 生命周期、panic 栈形状全要重答)。它不是"顺手打开"的开关。
3. **单向门**。现在拒绝,将来放宽是**纯增量**;反过来先宽松再收紧是**破坏性变更**,要走 `docs/stability-contract.md` §4 弃用流程(≥1 minor 警告)。

**实现机制(契约级)**:实例字段 `dispatchDepth`(原稿叫 `callbackDepth`,v1.25.0 期间被实测推翻,见 §5.1)。

- 进入**派发边界**时 `+1`,`finally` 中 `-1`(必须 `finally`,否则 panic 穿透后计数泄漏,后续正常挂起会假 M4024)。
- **挂起点**判定:`dispatchDepth > 0` → M4024(消息/位置逐字抄 VM)。
- 判据(第二步的锁):`a5_nested_method_await.ming` 的 tree 与 VM **同码同文同位置**;删掉该判定 → 该断言必须变红。

### 5.1 「派发边界」到底在哪(实测校准,原稿打偏了)

〔源码确认〕VM 的 driver 只有一个入栈点:**`execLoop(baseFrame)` 里的 `driverBaseStack.push`**
(全文件仅此一处,`try/finally` 外壳)。`execLoop` 的调用点也只有两个:**`callCompiled`**(新程序入口/嵌套回落)
与 **`resumeDriver`**(续跑,并把栈深压回 1)。

**量纲**:`pausedDriverDepth = 1 + 嵌套 `callCompiled` 的次数`(根 `callCompiled` 记 1,故 `> 1` ⟺ 发生了嵌套)。
〔实测校准〕`main → f → g`,`await` 在 g ⇒ `pausedDriverDepth = 1`;`main → 方法 d → helper → await` ⇒ `= 2`。

`callCompiled` 的**嵌套来源**(全部经三条通道):

| VM 路径 | 是否新 driver | 依据(符号名,不引行号) |
|---|---|---|
| `runMain` → `callCompiled(main)` | **第 1 层**(允许挂起) | `VMInterp.runMain` |
| 字节码用户函数/闭包值调用 | **否**——帧内 `OP.CALL` **蹦床化**(`enterFrame` + `continue`) | `execLoopCore` 的 `OP.CALL` 分支 |
| `callMethod` → 方法实现 → `callUser` → `callCompiled` | **第 2 层**(→ M4024) | `VMInterp.callUser` |
| `vecMethodImpl`(HOF) → `callClosure` → `callCompiled` | **第 2 层**(→ M4024) | `VMInterp.callClosure` |
| wasm 编组回落 → `callValue` → `callCompiled` | 第 2 层(tree 无 wasm,不适用) | `callValue` 的 `vclose`/`fnref` 分支 |

> 原稿把第三条通道漏写成"两处派发",并把 `callValue` 的两行误记为 `callClosure` —— 这两条已在审查中纠正。
> **但结论不变**:嵌套的真实来源是「**宿主 JS 帧回调进字节码**」,而不是"任何函数调用"。

→ **tree 的对应物 = 与这些派发一一对应的位置**,不是"所有闭包回调"。原稿的 `callbackDepth`
把 `evalCall` 里按 `OP.CALL` 语义的普通函数调用也算作边界 —— **那样会让 `await_chain_three_deep`
(main → f → g,VM 上深度 1、正常 exit 0)在 tree 上假 M4024**。这正是"判据打偏"的形态:不是漏红,是**假红**。

**定案的边界清单(tree)**:

| 边界 | 位置 | 对应 VM | 守卫位 |
|---|---|---|---|
| **B-a 方法派发**(**主守卫,唯一一处**) | `callMethod` 进入用户方法实现 / `vecMethodImpl` 的整段派发 | `callUser` → 第 2 层 | `callMethod` 进出各 `±1` |
| **B-b HOF 回调**(B-a 的**子集**,不单独加守卫) | `vecMethodImpl` 的 **4** 处 `callClosure`(`sort_by` / `map` / `filter` / `fold`) | `callClosure` → 第 2 层 | 由 B-a 覆盖(调用方已在边界内) |

> **为什么不给 B-b 单独加守卫**:`vecMethodImpl` 只从 `callMethod` 进入,B-a 的计数在整段派发期间都是 `> 0`,
> 已覆盖其内的 4 处回调。**加第二处守卫只增加漏加的风险,不增加覆盖面**(审查 MAJOR-1)。
> 但 **4 处回调仍必须改写为 `for` 循环**(`yield*` 写不进回调体)—— 那是 §6 的静态改写工作量,不是守卫。

**不在边界内**(对应 VM 同 driver,必须能正常挂起):`evalCall` 的 `callUser`/`callClosure`(`OP.CALL` 语义)、
`callLocalFn`、`callHostPortTree` → `evalExpr`、`execBlock`/`execStmt` 链。

### 5.2 一条推翻原稿的实测:HOF 回调内 `await` 在**语言面不可达**

〔实测,W1-B 语料,2026-12-10〕`v.map((x) => await tick(x))` 在 **check 期**就报
`M3002[mismatched-types]: map 需要 (T) -> U 函数,实际 (i64) -> i64 with host, async` ——
**lambda 的 fn 类型不带效果**,所以带 `host`/`async` 的闭包不能当 HOF 回调。

后果,必须写清:

1. **B-b(HOF 回调)今天不可达** —— 没有任何能过 check 的形态会走进 HOF 回调并挂起。
   因此 **A5 的证伪锁不能只靠 `.ming` 语料**,必须白盒直调(进程内构造 HOF 路径)。
2. **可达的一半是 B-a(方法派发)** —— `main → 方法 d → helper → await` 在 VM 上确实抛 M4024
   (实测 `a5_nested_method_await.ming`),而 tree 若照连续 `yield*` 链实现会**成功挂起** → **分歧**。
   这正是 §5 要堵的口子,也是原稿 `callbackDepth` **堵不住**的那一半。
3. **B-b 不需要单独守卫,但 4 处回调仍必须改写**:B-a 的计数在 `vecMethodImpl` 整段派发期间已 `> 0`,
   覆盖其内的 `sort_by/map/filter/fold` 4 处闭包点 —— 所以守卫**只有 `callMethod` 一处**(§5.1)。
   而那 4 处 `.map/.filter/.sort/.fold` 回调**必须改成 `for` 循环**(语法层面写不进 `yield*`),
   否则语言面将来放宽(允许 lambda 带效果)时,这 4 处就是第一批漏网。

> **诚实边界**:生成器化**确实**让 tree 有能力放宽这件事。我们不启用,是**故意**的,不是做不到。这句话要留在文档里,否则将来有人会以为"tree 挂起受限是因为技术做不到"。

---

## 6. 决策 S5:14 处回调分**两类**,不能一概而论

〔实测〕14 处回调内调用点的分布(键 = `方法|被调|序号`):

| 类别 | 处数 | 位置 | 改写方式 | 是否禁区 |
|---|---|---|---|---|
| **参数/元素求值** | **11** | `evalCall`×8、`evalExpr`×2、`callHostPortTree`×1 | 改写为 `for` 循环,**顺序求值** | **否** |
| **真 HOF 用户回调** | **3** | `vecMethodImpl` 的 `sort_by` / `map` / `filter`(**注:实测共 4 处闭包点**,另含 `fold`) | 改写为 `for`;**守卫由 B-a 覆盖** | **是**(但 `await` 语言面不可达,见 §5.2) |
| **方法派发**(独立边界,含上面的 HOF 派发) | — | `callMethod` → 方法实现;`vecMethodImpl` 整段 | **B-a 派发守卫(唯一守卫位)** | **是**(可达形态,VM 实测 M4024) |

**为什么必须分开**:11 处里 `e.args.map(a => this.evalExpr(a, env))` 是**实参求值**,不是用户回调 —— 若把它也算禁区,`f(g(), h())` 这种最常见的形态会假 M4024,而 VM 在同一程序上完全正常。这是**假红**的一种,比漏红更伤(会让人怀疑判据)。

**判据**:§132 的 `site` 字段(`callback` → `direct`)在第二步必须**恰好 14 处翻转**;守卫位**只有 `callMethod` 一处**(清单里加 `guard` 标记,与 `site` 分开记;`vecMethodImpl` 的 4 处回调只翻转 `site`,**不加** `guard`)。

---

## 7. 决策 S6:`VMInterp` 四个覆写**保持驱动器形状**,tree 腿委派继续是禁区

〔源码确认〕`src/vm.js:101`:`this.tree = opts.tree ?? false;` —— `VMInterp` 在 `tree` 模式下的四个覆写全部委派给基类:

| 覆写 | tree 腿行为 |
|---|---|
| `runMain`(519) | `if (this.tree) return super.runMain(argv);` |
| `runTests`(847) | `if (this.tree) return super.runTests(filter);` |
| `callUser`(2021) | `if (this.tree) return super.callUser(...)`(2022/2025) |
| `callClosure`(2028) | `if (this.tree) return super.callClosure(...)`(2029/2034) |

**问题**:一个方法**不能既是生成器又是普通函数**。若 `Interp.callUser` 变生成器,`VMInterp.callUser` 的 `super.callUser(...)` 拿到的就是 generator —— 普通函数无法把挂起**上抛**给调用方。

**决策**:`VMInterp` 的四个覆写**保持普通函数(驱动器)**;tree 腿委派路径上若发生挂起 → **M4024**。

**理由**:`this.tree` 出现在**四个**委派源 —— 原稿只列了三处,审查实测补出**第四处**:

| # | 委派源 | 触达方式 | 原稿是否列出 |
|---|---|---|---|
| 1 | `eval()` 内层 | 内层另建实例(且不继承 `hostPorts`) | ✅ |
| 2 | wasm 编组回落 | VM 专属,tree 无 | ✅(不适用) |
| 3 | `sync` worker | 子 worker 内独立实例 | ✅ |
| 4 | **方法体回调** | **CLI 可直接触达**:`impl` 方法体不进字节码 → `callMethod` → `callUser` 的 `indexOfEntry` 未命中 → **回落 `super.callUser`** | ❌ **漏了** |

第四处的**实测证据**(`tests/fixtures/gen/a5_method_direct_await.ming`,`main → 方法体直接 await`):
> 不带 `--tree` 时 **VM 腿也走 tree 路径**,得到的是 tree 的 `M4021`(与 `--tree` 腿 **stderr 逐字节相同**)。

这四处**都属于 ADR-028 §3.3 的 B1/B3 禁区**,所以本决策**不新增任何能力、不新增任何形状**,只是把既有禁区口径延续到生成器化之后。

> **若不做这条裁决会怎样**:第二步会在 `vm.js` 撞上一句"这里必须 `yield*` 但不是生成器",然后**即兴发明**一个"半生成器"形状(比如让 `callUser` 返回 `{gen}` 包装、由调用方逐个 `.next()`)—— 那就等于给同一份协议加第二个事实来源,正是 S1 要避免的。

### 7.1 边界适配器(S6b)—— §7 的空白,实施期第一件事就撞上了

〔实测 2026-12-10,`gen-impl` 实施期,架构师已复核源码〕§7 只裁了「四个覆写保持驱动器」,
**没裁**「被驱动的树链内部遇到字节码返回值怎么办」。这一半不是文字细节,它决定 `vm.js` 必须改。

**两条实测事实**:

1. **VM 字节码会直接调用即将生成器化的方法**(两处,穷举):
   - `execLoopCore` 的 `OP.CALLMETHOD`:`stack.push(this.callMethod(...))` —— 期望**值**;
   - `callValue` 的 `fnref` 防御支:`return this.callUser(...)` —— 期望**值**。
   生成器化后它们会拿到 generator,`stack.push(generator)` = 操作数栈被污染。
2. **反向也成立**:树生成器链里 `yield* this.callClosure(...)`,而 `VMInterp.callClosure` 返回**值**
   ⇒ `TypeError: object is not iterable`(实测)。
   且这不是理论:VM 腿上 `v.map` / `v.len` / `impl` 方法体**确实**进入基类 `callMethod`/`callUser`
   (实测 `tree entries hit: ["tree.callMethod:area","tree.callUser:area","tree.callMethod:map","tree.callMethod:len"]`)。

**决策 S6b**:在**两种形状相遇的边界**放两个**模块级**适配器(不进 `class Interp`,故不动 `leaves`):

| 适配器 | 方向 | 语义 |
|---|---|---|
| `genOfValue(thunk)` | 值 → 生成器 | 一次性生成器,`next()` 时才执行 `thunk`;供树链 `yield*` 消费 VM 的返回值 |
| `driveTreeGen(interp, gen)` | 生成器 → 值 | 把树生成器驱动到完成;若挂起 ⇒ **M4024**(嵌套 driver 禁区),并先 `gen.return()` 清理其 `finally` 栈 |

**落点(穷举,共 6 处,跨 3 个文件)** —— 原稿只列了 `vm.js` 的 4 处,实施期与架构师复扫各补出 1 处:

| # | 文件 | 位置 | 改法 |
|---|---|---|---|
| ① | `vm.js` | `execLoopCore` · `OP.CALLMETHOD` | `stack.push(driveTreeGen(this, this.callMethod(...)))` |
| ② | `vm.js` | `callValue` · `fnref` 防御支 | `return driveTreeGen(this, this.callUser(...))` |
| ③ | `vm.js` | `VMInterp.callUser` 非 tree 支 | 返回 `genOfValue(() => this.callCompiled(...))` |
| ④ | `vm.js` | `VMInterp.callClosure` 的 `vclose` 支 | 同上 |
| ⑤ | **`compiler.js`** | **编译期常量求值** `constEval.evalExpr(entry.decl.init, …)` | `driveTreeGen(this.constEval, …)`(const init 不含 await,不会挂起) |
| ⑥ | **`repl.js`** | **REPL 求值** `interp.callUser(result.entry, entry, null, [], null)` | `driveTreeGen(interp, …)`(REPL 无 `hostPorts`,挂起不可达) |

> **⑤⑥ 是"架构师穷举不全"的实证**:写 §7.1 时我只扫了 `vm.js`;实施者撞出 ⑤(编译期常量求值),
> 架构师复扫 `src/**` + `bin/**` 才找出 ⑥(REPL)。**所以 A11 的静态锁必须扫全仓库,不能只锁 `vm.js`** ——
> 否则下一个新增的跨界调用点会静默泄漏 generator。

**三条必须遵守的细节**(错一条就是静默故障):

1. **`gen.return()` 清理**:`driveTreeGen` 抛 M4024 前**必须先关掉**被驱动的生成器 —— 否则它悬挂的
   `finally`(尤其 `dispatchDepth--`)**永不执行**;长命实例(`ming test` 的子实例、`eval` 内层)会残留
   `dispatchDepth > 0`,导致之后**每一次**挂起都假 M4024。
2. **`M4024` 消息单一来源**:`M4024_MSG` 定义在 `interp.js` 并导出;`callMethod` 守卫、`driveTreeGen`、
   以及 `vm.js` 原有那条(现在是内联字面量)都引它。
3. **`M4024` 的判定在宿主调用**之后**(保 parity):VM 是先派发宿主、再在 resume 时拒。tree 若在 `impl(args)`
   之前就拒,`MING_GEN_HOST_COUNT` 会与 VM 不一致。故顺序 = 派发 → `hostReservePending` → 判 `dispatchDepth`
   → 若 `> 0` 则 `hostPendings.delete(reqId)` 再抛(等价于 VM 的 `unwindTo` 整表回滚)。

**为什么这不算"能力扩张"**:适配器把「两种形状」显式摆在边界上,并**不**让 tree 获得新能力
(`driveTreeGen` 一遇挂起就 M4024);它换掉的是"§7 的空白被实现者即兴填掉"这一风险。

**为什么否决另外两条路**:

| 备选 | 否决理由 |
|---|---|
| 把 14 个方法做成 `*#私有生成器` + 公开普通驱动器 | `declaredGenerators` 少一个(14≠15);且 `this.#callUser(` 不被扫描 → `evalCall｜callUser｜1` 等键从清单**消失** → 98/97 全崩 |
| 让 VM 腿不再进树代码(impl 方法体编进字节码) | 那是独立 ADR + 独立版本;§5.1/§7 明确不允许顺手做 |

---

## 8. 决策 S7:`M4021` 退役

〔源码确认〕`M4021` 的现行语义(v1.22.0 起):**tree 引擎无法让出**;`callHostPortTree` 在端口返回未决 Promise 时抛它,消息带端口名 + 调用点 span。

生成器化后 tree **能**让出 → 该语义消失。

**决策**:**退役**(码号保留,**不复用** —— 同 `M4023` 先例,AGENTS §6.2)。

**落点(第二步必须逐条做)**:

| 位置 | 动作 |
|---|---|
| `src/interp.js` | `M4021_MSG_TREE(name)` 与 `callHostPortTree` 的拒绝分支删除 |
| `src/diag.js` | CODES 保留 `M4021`,标注「已废弃(v1.26)」 |
| `docs/diagnostics.md` | 行同步:语义 → 退役说明 + 取代路标 |
| ADR-030 §7.1 / ADR-031 §5 | 加一行"已被 ADR-033 取代(tree 可真挂起)" |
| `docs/capabilities.md` | 宿主桥的「tree 拒绝未决 Promise」行**翻转**为「tree 真挂起(v1.26.0)」 |
| `GUIDE.md` | 修订记录登记**可观察行为变化**:`ming run --tree --host` 从 M4021 变成真挂起 |

**这是本 ADR 唯一的用户可见行为改变**,必须显式登记 —— 不是"内部整理"。

### 8.1 同一次改动会**顺带**翻掉一条码(审查 MAJOR-1,必须预先登记)

「方法体直接 `await`」(`main → 方法体 → await`,中间无普通函数)**今天在 VM 腿也走 tree 委派**(§7 第四源),
所以它现在报的是 **`M4021`**。第二步按 §7 落地后,该路径会**变成 `M4024`**(嵌套 driver)。

- **这是改进,不是回归**:`M4021` 说"tree 不能挂起,请用 VM"—— 而 tree 马上就能挂起,这句提示自相矛盾;
  `M4024` 说的是真实原因(嵌套 driver 不可恢复)。
- **但它是可观察的码变化**,不能算"内部整理"。必须:
  1. 在 `GUIDE.md` 修订记录里与 tree 侧退役**分列**登记(两条变化,不是一个);
  2. 由 `tests/fixtures/gen/a5_method_direct_await.ming` 钉住 —— 今天两腿都是 `M4021 @ 13:26`,
     第二步后**两腿都应变 `M4024`**;
  3. `docs/diagnostics.md` 的 `M4021` 行要写明"退役前最后一版的行为"与"退役后该形态改报 `M4024`"。

> 若不做 1/2,这次翻转会**静默发生**:现有语料里没有任何文件钉「方法体直接 await」,
> 而 `a5_nested_method_await`(方法体 → helper → await)只覆盖了更深的链。

---

## 9. 决策 S8:判据从「基线臂」换到「实现臂」,不是删旧臂

〔实测〕v1.24.0 的面 2 断言 = 「15 个方法**返回 0 个 generator**」。生成器化后该断言**必然为假**(`callUser` 本身就是生成器函数,返回 generator 是**正常中间态**)。

**决策**:面 2 从**单臂**变**双臂**,旧断言**搬迁**而非删除:

| 臂 | 基线(v1.24.0) | 实现后(v1.26.0) |
|---|---|---|
| **历史臂** | 「0 generator 返回」**成立** | 保留为历史事实记录,**不再作为断言**;改为断言「**14 个方法**是生成器函数 + `runMain` 是驱动器」(与面 1 的 `roles` / `interpDrivers` 一致) |
| **实现臂(新)** | 不可用(无 generator) | 在**值消费点**断言「不是 generator」:算符操作数、`print`/`eprint` 实参、赋值右值、`return` 值、`yield` 接收处 |

**理由**:值位置出现 generator 是生成器化的**唯一**静默失败形态(§1.2 与 `plan.md` §20 的动机)。历史臂搬走后若不补实现臂,判据就只剩静态面 —— 而静态面看不见"漏改的调用点把 generator 当值"。

**面 3 同时启用**(§20.6 已定契约):同一批 host 程序 `--tree` vs 默认腿,`stdout`/`stderr`/`exit` 逐字;挂起序列 `(reqId, fn)` 逐项相等;每端口调用次数恰 1(零重放)。

---

## 10. 与 VM 的 parity 表(逐项可核)

| # | 面 | VM(v1.24.0 事实) | tree(生成器化后) | 判据 |
|---|---|---|---|---|
| 1 | 挂起对象 | `{kind:'host-await', fn, reqId, args, span, stack}` | **逐字同** | 两腿 `JSON.stringify(reason)` 相等 |
| 2 | 归一化位置 | 引擎侧(`injectHostValue`) | 引擎侧(`resumeWith`) | 生成器内不得出现原始 JS 值 |
| 3 | 挂起触发 | AWAIT 遇到未决句柄 | AWAIT 遇到未决句柄 | 同一程序两腿挂起次数相等 |
| 4 | 禁区 | `pausedDriverDepth > 1` → M4024 | **`dispatchDepth > 0`** → M4024(唯一守卫位 `callMethod`,判定点在 `Await`) | 消息/位置逐字 |
| 5 | 零重放 | `ip` 越过 AWAIT | `yield` 挂起点越过 | 端口调用计数恰 1 |
| 6 | 在飞上限 | `M4025`(cap 256,injectable) | **同** | 同码同文 |
| 7 | 抛弃判定 | `M4026`(两条腿都查) | **同**(`runMain` + `resumeWith`) | 同码同文 |
| 8 | 恢复顺序 | await 顺序(非 settle 顺序) | **同** | `reqId` 恢复序列相等 |
| 9 | 消息来源 | 引擎侧模板函数 | 引擎侧**同一份**模板 | 逐字 |
| 10 | 诊断码 | M4001/M4002/M4019/M4020–M4026 | **同**(M4021 退役) | 逐字 |

> **第 4 项是这张表的要害**:它把 §5 的否决项变成可测的等式。若 tree 放宽禁区,这一行立刻分歧。

---

## 11. 代价与边界(诚实,不粉饰)

### 11.1 生成器化不改变**可见**语义 —— 除 M4021 退役

除 §8 那一处,第二步应当是**纯实现改动**。这条必须被验证,不能被承诺:验收门 A6(§12)= 「非 host 程序 tree/VM/C 三腿全量差分逐字」。

### 11.2 栈与内存的形态变化

- **未挂起时**:tree 仍是 JS 递归(受 JS 栈限制),与现状相同。
- **挂起时**:帧活在生成器对象里(堆)。所以挂起态内存 = O(帧数),与 VM 的 `frames` 同量级。
- **不承诺**深度上限变化:生成器化**不**把递归变成迭代 —— 真正的 depth 上限仍由 JS 引擎决定。想改那条,是另一件事。

### 11.3 性能不承诺

`yield*` 有成本(每层一次 `.next()` 往返)。`--tree` 在仓库里是**参照腿**,不是性能腿(AGENTS §1:多引擎差分是语义合同)。本 ADR **不承诺**任何 `--tree` 性能指标;若第二步实测出现显著回退,如实登记在 `tests/bench.mjs` 报告里,不作为阻塞。

### 11.4 两套挂起机制并存(不统一)

VM 用**蹦床**(ADR-028:帧数组 + `execLoop`),tree 用**生成器**(本 ADR)。**这是刻意的**:蹦床是为字节码的显式栈设计的,生成器是为 JS 的自然递归设计的。统一它们会同时牺牲两边的可读性,收益为零。

### 11.6 `sort_by` 改写为**稳定归并**:元素序等价,比较次数/次序不等

`yield*` 写不进 `Array#sort` 的比较器,所以 `vecMethodImpl` 的 `sort_by` 改为**显式稳定自底向上归并**
(`v133.13` 钉住:12 元素含重复键,两腿输出逐元素 = `Array#sort` 的稳定结果)。

| 面 | 结论 |
|---|---|
| **元素序** | **等价**(相等键保持原相对序) |
| 比较次数 / 次序 | **不等**(与 V8 TimSort 不同)。**一致比较器下不可观察** —— 观察到它需要副作用或非一致性比较器,而带效果的闭包当不了 HOF 回调(§5.2) |
| **非一致比较器** | **元素序相对 v1.25 会变**(实测:`(a,b)=>(a.k*5+b.k*3)%4-1` 由 `0..11` 变 `3,9,2,5,8,11,1,4,7,10,0,6`)。这属"比较器违反严格弱序"的未定义面,已在 GUIDE Vec 表登记「比较器须满足严格弱序;违反时不承诺元素序」 |

### 11.7 两处**不对称**必须登记(审查 MINOR-6)

1. **`M4024` 的 stderr 不等长**:两腿**同码同文同位置**,但 tree 多出「调用栈(Ming 层)…」——
   因为 VM 的 `M4024` 在 `resumeDriver` 里抛,彼时无活跃 Ming 帧。**判据只比首诊断,不比整段 stderr**
   (`§133` 的 `genDiag` 口径)。
2. **`hold`(永不 settle)在 VM 上是 `exit 13`**(Node unsettled top-level await,无诊断),
   在 tree 上是 `exit 101 + M4024`(有界)。这是 **pre-existing** 事实(非本改动引入),但意味着
   A5 的「同码同文」以**端口会 settle** 为前提。已由 `a5_nested_method_await`(会 settle)钉住。

### 11.5 本 ADR **不新增**诊断码

只退役 `M4021`。若第二步发现需要新码,**先回到本 ADR 补裁决**,不在实现里顺手加。

---

## 12. 验收门(第二步的合同,判据列不改写)

| # | 断言 | 判据 |
|---|---|---|
| **A1** | 面 1 清单**逐项翻真**:**97** 键 `yieldStar` = `true`,而 `runMain｜callUser｜1` **保持 `false`**(它在驱动器里 pump);`declaredGenerators` = **14** + `iterate` = 15;`interpDrivers` = `['runMain']`;`roles` = 14 generator / 1 driver;`leaves` 仍 65 且无 `yield*` | §132 v132.1 改臂 |
| **A2** | 14 个 `callback` 键**恰好**翻成 `direct`(清单 `callback 剩余 = 0`);守卫位**只有 `callMethod` 一处**(`dispatchDepth` 的 `++`/`--` 各恰 1 处且在 `try/finally`),`vecMethodImpl` 的 4 处回调**不加**守卫(由 B-a 覆盖)。**清单无 `guard` 字段**(§5.1 已裁掉双守卫) | 清单 diff + §132 + §133 静态锁 |
| **A3** | 面 2 **实现臂**:值消费点无 generator(4 类消费点各 1 条正/负例) | 新 check |
| **A4** | **M4021 退役**:含 host 的程序在 `--tree` 下**真挂起**(不再 exit 101);`M4021` 零发射 | 新 check + `grep` 发射点 |
| **A5** | **禁区等式(B-a,可达)**:`a5_nested_method_await.ming` 在 tree/VM **同码同文同位置** M4024;删 `dispatchDepth` 判定 → 变红 | `tests/fixtures/gen/a5_nested_method_await.ming` |
| **A5′** | **禁区等式(B-b,语言面不可达)**:白盒直调 `vecMethodImpl` 的 HOF 路径并在回调里挂起 → M4024(证明守卫位存在);同时 `.ming` 语料 `a5_hof_callback_await.ming` **必须停在 check 期 M3002**(钉住"不可达"是语言面事实,不是实现遗漏) | 白盒 + 语料 |
| **A6** | **零可见变化**(除 A4):非 host 程序 tree/VM/C 三腿逐字;模糊器双种子 0 分歧 | §132 + fuzz |
| **A7** | **零重放**:每端口调用次数恰 1(含挂起后再挂起) | 计数断言 |
| **A8** | **抛弃判定**在 `runMain` 与 `resumeWith` **两条腿**都生效 | 两条腿各 1 条负例 |
| **A9** | `VMInterp` tree 腿委派挂起 → **M4024**(不是崩溃、不是半生成器) | 白盒 |
| **A10** | 全量回归 2192 → 2192+**不少于 20** 条新 check 全绿;`docs_check` 18/18 | 套件 |
| **A11** | **边界适配器穷举锁**(§7.1):**全仓库**(`src/**` + `bin/**`,除 `interp.js` 自身)对 14 个携带续延方法的每一次调用,都必须被 `driveTreeGen(` 或 `genOfValue(` 包裹(或位于 `yield*` 行内 / 是 `super.` 覆写委派)。**不得只锁 `vm.js`** —— ⑤⑥ 两个漏点就在别的文件里 | §133 源码级静态断言 |

---

## 13. 对肩与前置(与既有 ADR 的关系)

| ADR | 关系 |
|---|---|
| ADR-028 | **不冲突**:VM 蹦床继续存在;本 ADR 只管 tree 侧形状。§3.3 禁区**沿用**(§5/§7) |
| ADR-030 | **部分取代**:§7.1「tree 拒绝未决 Promise」的**实现**被取代(能力线翻转);协议本体(单挂起点)已被 ADR-032 取代 |
| ADR-031 | **部分取代**:§5 的 M4021 路径退役。ADR-031 的核心裁决「拒绝面从声明位收到调用点」**保留意义** —— 它把 blanket 拒绝变成**动态判定**,正是这次能平滑升级的前提 |
| ADR-032 | **完全兼容**:`hostPendings` / 按 `reqId` 注入 / `M4025` / `M4026` 全部原样复用。本 ADR 只是让 tree 接入同一协议 |
| `plan.md` §20 | **前置**:等价性骨架(清单锁 + 探针 + 4 证伪)是第二步的作业清单与回归闸 |

---

## 14. 不做什么(逐条点名,防"顺手")

| 不做 | 理由 |
|---|---|
| **在 HOF 回调里挂起** | 能力扩张,独立 ADR(§5)。差分合同先于方便 |
| `select` / `join` / `race` 语言原语 | 无需求证据;`plan.md` 未登记 |
| 改 VM 协议(蹦床、`hostPendings`、`driveHostLoop` 分流) | S1 的存在意义就是让驱动**零改动** |
| 改 `bin/ming.js` 的 `isHostAwait` / `driveHostLoop` | 同上。若必须改,说明 S1 裁决错了,回到 ADR 而不是就地绕过 |
| 用生成器替换 VM 蹦床 | §11.4:两套机制并存是刻意的 |
| tree 的字节码化 / 统一两引擎执行模型 | 超出本 ADR 目标;`--tree` 的价值正是"与 VM 结构不同" |
| 新增诊断码 | §11.5 |
| 承诺 `--tree` 性能 | §11.3 |
| 支持 `ming test --host` | 既有登记(`M4019` in test 面);不因本 ADR 顺带打开 |

---

## 15. 实施回填

> 本节由第二步实施后回填;§1–§14 保持决策时的原貌。**状态 = 提案,尚未实施** —— 表内为空是事实,不是遗漏。

| 项 | 回填 |
|---|---|
| 实际上线 | ⬜ 待第二步 |
| `driverGen` / `#pump` 落点 | ⬜ |
| `dispatchDepth` 守卫落点 | ⬜ **`callMethod` 的 `++`/`--`(try/finally);判定点在 `Await` 分支**;`M4024_MSG` 单一来源 |
| 面 1 清单 flip(98 键) | ⬜ |
| 面 2 双臂 | ⬜ |
| M4021 退役执行 | ⬜ |
| 决策偏差(实施期与本 ADR 不符之处) | ⬜ **必须逐条登记,包括原因** |

---

## 16. 决策后自检:本 ADR 的数字被清单纠出过一次错

第一稿 §9/§12 写的是「15 个方法全部是生成器函数、98 键 `yieldStar` 全为 `true`」。
用 `tests/tree_gen_inventory.json` 反查后立即发现**错**:

```
runMain 体内的携带续延调用点: 1 ["runMain|callUser|1 site=direct"]
应翻 yieldStar 的: 97  总数: 98
应为 generator function 的候选: 14
```

`runMain` 是 **§4 定义的驱动器**(普通函数,内部 pump),它**不该**变成生成器,它体内那 1 个
`callUser` 调用点也**不该** `yield*`。所以正确数字是 **14 生成器 + 97 键**。

**顺带发现一处命名隐患**:清单原本只有一个 `driverMethods`,同时指"基类的 `runMain`"和
"`VMInterp` 的四个覆写面" —— 两个概念被一个名字糊在一起,正是这次算错 15/98 的原因。
已拆成 `interpDrivers`(基类保持普通函数的携带续延方法)与 `vmOverrideDrivers`(`VMInterp` 覆写面),
并给 15 个方法各记 `role: 'generator' | 'driver'`;§132 v132.1 的基线断言同步加了这一区分
(`roles` = 14/1、`interpDrivers` = `['runMain']`)。

> **这条记录的意义**:`plan.md` §20 的判据不是为了"证明生成器化"才建的 —— 它在本 ADR 还只是草稿时
> 就纠了一次错。**判据先行**的收益在动第一行实现代码之前就已经兑现。
