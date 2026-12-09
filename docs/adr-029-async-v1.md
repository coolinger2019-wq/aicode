# ADR-029: async v1 —— 语言面最小切片

> **状态**:**已实施**(v1.20.0,2026-12-09 交付:tree / VM 真实执行,wasm / C 具名拒绝,`ming build` 回退源码模式;§9 回填表已填满) · **决策日期**:2026-12-09 · **实施基线**:v1.19.0(2098 项回归全绿)
> **前提**:ADR-027(语义契约;§7.2 四条裁决 2026-12-07 入库)· ADR-028(VM 蹦床化,2026-12-09 交付 v1.19.0)
> **关联**:`plan.md` §16(async v1 实施计划)· `docs/diagnostics.md`(M3058 / M3059 / M4018)· `docs/capabilities.md`(引擎矩阵)· `GUIDE.md` §14(效果表)
> **立场**:本 ADR 定 v1 的**架构决定与边界**,不写实现代码。文中〔实测〕= 2026-12-09 在 HEAD `a6b030f` 上的真实执行或源码就读结果,〔源码确认〕= 单一事实来源原文。不确定处一律进 §9 回填表,不猜。

---

## 1. 问题

ADR-027(2026-12-07)把 async 的**语义**定案了:协作式挂起(§5.2)、静态挂起点集合(§5.3 / §7.2.2)、四条实现裁决(§7.2)。它**没有定 v1 怎么实现** —— ADR-027 的立场是"只定语义契约,不写实现代码"。

ADR-027 §7.3 第 3 项给出下一步:「最小语言切片:**`async fn` + `await` + `with async`**(仅 tree + VM 真实执行)」。ADR-028 已把第 2 项(暂停/恢复可行性)从 no-go 推到 go:帧深 1..6 可暂停/恢复 **432/432**。

本 ADR 把第 3 项的实现边界定死,交付四件事:

1. 「v1 没有真实挂起源」升格为架构决定,并写明它的两条代价;
2. `Future[T]` / `await` / `async` / `with async` 的 v1 语义(可测判据,不是方向);
3. 三条诊断码的判据 + 四个引擎的拒绝形态;
4. **明确不做**的清单,以及**未完成债务**的显式继承方式。

### 1.1 决策时的起点(快照:HEAD `a6b030f`)

| 项 | 实测 |
|---|---|
| `async` / `await` 用作标识符 | **已拒绝**:`src/lexer.js:15` 的 `RESERVED`(v0.2 起)含 `async`、`await` → M1006〔源码确认〕 |
| `async` 作关键字 | 不在 `KEYWORDS`(`src/lexer.js:6`);`await` 亦不在〔源码确认〕 |
| `async` 作效果 | 不在 `KNOWN_EFFECTS`(`src/checker.js:361`:14 名 — io, time, fs, net, sync, proc, env, rand, crypto, ffi, unsafe, eval, asm, exec)〔源码确认〕 |
| 语言面 | 全仓 `async` 命中仅:bridge.js 桥跳过分支(TS/Py/Rust 桥,与本项无关)/ interp.js 宿主 JS 串 / vm.js 探针注释 / lexer.js `RESERVED`〔实测〕 |
| M3058 / M3059 / M4018 | 空号(diag.js 现用至 M3057、M4017)〔源码确认〕 |

> 第一行不只是现状,是一个**结论**:`async`/`await` 从 v0.2 起就是保留字,所以把它们升为关键字在**标识符轴上零破坏面** —— plan §16.1.4 的 A1 风险(既有程序的 `async` 标识符突然报错)在本仓库没有实现面。
>
> 上表是**决策起点**,不是当前状态:W1-A 已在同日开始落地(`src/parser.js` / `src/checker.js` / `src/lexer.js` 的 `async` 关键字、修饰位与 `await` 解析)。实现现状与实测结果见 §9(2026-12-09 已填)。

### 1.2 决策时的探针(2026-12-09,〔实测〕)

| 探针 | 结果 | 对本 ADR 的作用 |
|---|---|---|
| `unsafe fn f() -> i64 { ... }` | **非法**:`M2001[unexpected-token]: 顶层只能是 fn / struct / enum / use / test / const / trait / impl 声明(可加 pub),实际是 "unsafe"` | 更正 plan §16.3 的一处依据:`fn` 的既有修饰位只有 `pub`,`unsafe` 是块语句与效果名,不是函数修饰符 —— "与 `unsafe fn` 先例一致"在本仓库无对应先例(§4.1) |
| `await` 的前端/后端 | 可解析(`Await` 节点);编译器腿报 `M2001[unexpected-token]: 未支持的表达式 Await`,tree 腿报 `M4001[panic]: 内部错误:未知表达式 Await`(exit 101) | 证明"两腿真实执行"是 W2-A 的活,不与 W1-A 重复(§6) |
| `io.print("x")` | **非法**:`M3001[cannot-find-name]: 找不到值 "io"` —— 效果名不是值,副作用内建是 `print` | 示例语法必须按内建写(§4.2);`with io` 只声明效果,不引入 `io` 这个名字 |

---

## 2. 核心决定:v1 没有真实挂起源,因此挂起点是契约而非运行时动作

这是本 ADR 最重要的一节。

### 2.1 四条裁决合起来的推论

| 裁决 | 推论 |
|---|---|
| §7.2.4 不做 async net,禁在 async 内调阻塞 net | 没有网络挂起 |
| §7.2.1 禁 async 与 sync 组合 | 没有子进程 / 线程挂起 |
| §7.5 可 await 的对象仅限用户 async fn 的 future | 没有宿主 Future / IO 桥 |
| §7.2.2 允许「已就绪优化为同步取结果」,但不得从挂起点集合删除该点 | **挂起点 = 静态契约** |

### 2.2 结论

**v1 async 程序的输出 ≡ 同构同步程序的输出。**

`await` 处不存在"交出去"的动作。v1 可 `await` 的对象只有用户 `async fn` 的 future(§7.2.4 的封闭清单),而用户 `async fn` 的函数体里所有可调用面(§7.2.1 禁 sync、§7.2.4 禁阻塞 net)都不产生真实挂起;递归下去,叶子只剩纯代码。归纳可得:**任何 `await` 一经求值,其操作数的结果已经就绪**。`await` 只是**取结果**,不是**让出**。

这带来两条必须明说的后果 —— ADR 的价值在这两条上:

**后果 1:tree 腿不需要生成器化 / CPS;本 ADR 不构成「tree 已支持挂起」的承诺。**

`scripts/probe_async_resume.mjs` 报 tree「无快照面、续延驻留 JS 递归栈」(ADR-027 §7.6.2 末段)是**真的**。但 v1 没有东西要恢复:**没有快照面,是因为没有挂起要快照**。第 4 项(可挂起 IO)落地时 tree 腿**必须**补生成器化(或显式续延栈),届时是本 ADR 的**未完成债务**,由第 4 项 ADR 显式继承(§7.2 代价 ③、§8 第 10 行)。

**后果 2:VM 腿的蹦床化(v1.19.0,ADR-028)在 v1 不是必需的。**

ADR-028 让 `main` 起始的连续字节码链任意深度可暂停/恢复,并把暂停面收窄到三条边界(B1 同步内建/HOF、B2 用户方法体、B3 wasm 快路径)。v1 的 async **一次都不会用到它** —— 没有暂停请求发生。它是第 4 项的门票,已经备好。

**即:架构投入先行于需求一代。** 这不是优点,是本 ADR 要如实登记的**代价**(§7.2 代价 ①),同时写明这笔投入买到了什么(§7.1 收益 3)。

### 2.3 与 ADR-027 §7.2 的逐条对照(不冲突证明)

| 裁决原文(逐字) | 本 ADR 的落地 | 判定 |
|---|---|---|
| §7.2.1「**裁决:不能。**」「`async fn` 体内不得调用带 `sync` 效果的函数(含 `spawn` / `spawn_all` / `join` / `join_detailed` / `sync` scope)。**编译期拒绝**——新码 **M3058[async-sync-mix]**」 | §5.2:M3058 的发射点 = checker 调用点,编译期 error;不引入任何运行时协作机制 | 不冲突:裁决已定"编译期拒绝",本 ADR 只补发射位置与判据 |
| §7.2.2「**裁决:算——契约按静态挂起点。**」「源码中**每一处 `await`** 与 **`async fn` 的返回**均计入挂起点集合,与 future 是否已完成**无关**」「实现可将「已就绪」优化为同步取结果,但**不得从挂起点集合中删除该点**」 | §3.2:急切求值 = 该优化做到全域(§2.2 已证全就绪);挂起点集合仍是静态导出面(§10 第 6 条) | 不冲突,且本 ADR 是这条裁决的直接实现 |
| §7.2.3「**裁决:有硬上限。**」「默认同时存活协程上限 **64**(可配置,但**必须有有限默认值**)」「超限**必须失败**——新码 **M4018[coroutine-limit]**」「计数**不含** `spawn` 的 worker」 | §5.3:M4018 判据 = 活跃 async 帧数 > 64;spawn worker 不进该计数器;v1 把 64 定为常量(§4.1,不做效果参数) | 不冲突;量纲由 §5.3 定死(帧数,不是递归深度、不是栈深) |
| §7.2.4「**裁决:v1 不做 async 版 net;async 上下文禁止调用现有阻塞 net。**」「v1 可 `await` 的对象书面清单:**仅限用户 `async fn` 的 future**。本切片不新增任何内建原语——无 `sleep`、无 `yield`、无宿主 Future 桥。清单是封闭的」 | §3.1(await 只解包用户 future)+ §5.2(M3059)+ §8 第 1/9 行(逐个点名) | 不冲突 |

> 判定:四条裁决在 ADR-029 内**零改写、零削弱**。本 ADR 只新增三样裁决未覆盖的东西:发射位置与判据、`Future[T]` 的表示、四引擎的拒绝形态。

---

## 3. `Future[T]` 的表示(v1 简化)

### 3.1 调用类型与 `await`

- `async fn f(x: T) -> U` 的**调用类型** = `fn(T) -> Future[U]`。
- `await : Future[U] -> U`。
- `await` 的操作数不是 `Future[_]` → **M3002**(复用,不新增码),消息体含「`await` 的操作数必须是 `async fn` 返回的 future」。
- `Future[T]` **可存储**:`let f = lookup(1);` 合法,`f` 的类型是 `Future[U]`。
- `Future[T]` **不可用户构造**(无 `Future(...)` 形式)、**不可 `as`**、**不与普通类型 `unify`** —— 三者全部 → M3002。
- v1 不做:`Future` 上的任何方法(无 `.ready()` / `.then()`)、`select` / `join` / `race`、async lambda、async trait 方法(§8)。

### 3.2 急切求值:调用点执行,`await` 只是解包

v1 在**调用点急切求值**:`let f = lookup(1)` 这一句就把 `lookup` 的函数体执行完,`f` 持的是**已就绪的结果**;`await f` 取出它,不做事。

这是 ADR-027 §7.2.2「已就绪优化为同步取结果」的**直接实现** —— 在 v1 里"已就绪"是**全域性质**(§2.2),不是个别优化。

理由(不是图省事):

- §2.2 已证 v1 不存在真实挂起源,故 v1 的 future 在任何时刻都已就绪;
- 若改成惰性计划(调用不执行、`await` 才执行),`await` 就必须承担"运行函数体"的职责 → 每个 `await` 都要一个执行入口,而 tree 腿没有续延面,于是**惰性计划在 v1 立刻要求生成器化** —— 那是把第 4 项的工作提前做,且做在错误的层。

### 3.3 已知张力(必须登记,不藏)

「急切求值」意味着 `let f = lookup(1)` **立刻**执行 `lookup` 的副作用(如 `io.print`)。这与"future 是惰性计划"的直觉不同:多数语言的 `async fn` 调用只创建计划,副作用发生在 `await` 时。

三个登记点:

1. **ADR-027 §7.2.2 允许** —— 它管的是挂起点集合,不管求值时机;
2. v1 的 `Future[T]` 因此更接近「**已求值结果的句柄**」而不是「计划」。GUIDE 必须这样写,否则用户会按别的语言的直觉读代码(§10 第 4 条的 GUIDE 面补充项);
3. 只要程序里两个 `await` 之间夹着 `io.print`,`let f = lookup(1); print("a"); await f;` 的打印顺序就是 `lookup 体 → a`,不是 `a → lookup 体`。**这正是"同构同步程序"的定义**,不是缺陷。

### 3.4 第 4 项落地时这个语义怎么办:**收紧**

**裁决:第 4 项(可挂起 IO)落地时,语义收紧为「调用 = 执行到首个真实挂起点为止;无真实挂起点则同步执行完毕」;`await` 从"解包"变为"驱动到完成"。**

理由与代价核算:

- 收紧是**唯一自洽的方向**:一旦函数体里存在真实挂起源,"调用点跑完整段"与挂起互斥 —— 那等于让调用点阻塞,即取消 async 语义。
- **对 v1 语料零可观察差异**(这是本裁决的关键):v1 程序的 `async fn` 函数体只含 (a) 纯代码、(b) 对其他用户 `async fn` 的调用、(c) 被 §7.2.1 / §7.2.4 禁止的 sync 与 net 面。(b) 递归下去,叶子必然是纯代码 —— 故任何 v1 调用链里都没有真实挂起点,收紧后仍然"同步执行完毕"。**因此本收紧不构成破坏性变更,不走 `docs/stability-contract.md` §4 弃用流程。**
- 反过来,若裁决"保持"(坚持调用点跑完),第 4 项就无法把挂起放进去 —— 那等于第 4 项永不落地。本 ADR 拒绝这条。

---

## 4. 语法面

### 4.1 定案

| 项 | 定案 |
|---|---|
| `async` 修饰位置 | **`async` 在 `fn` 之前**(与 `pub` 并列:`pub async fn`)。注意:`unsafe` 是块语句与效果名,**不是**函数修饰符 —— `unsafe fn f()` 实测 M2001(§1.2),故 plan §16.3「与 `unsafe fn` 的先例一致」一句在本仓库无对应先例;`async` 是本仓库新引入的前置修饰符,结论(修饰位在 `fn` 之前)不变 |
| `await` 形态 | **前缀一元表达式**,操作数是完整的一元 → 后缀链 |
| 优先级 | 按一元前缀处理,与既有 `!` / `-` **同优先级路径**:`src/parser.js:1230` `parseUnary` 自递归后落 `parsePostfix`。故 `await f(x)` = `await (f(x))`、`await m.k` = `await (m.k)`;`await a + 1` = `(await a) + 1`;`await a as T` = `(await a) as T`(`parseAs` 在 `parseUnary` 之上,`src/parser.js:1220`) |
| `with async` | **第 15 个效果名**(`KNOWN_EFFECTS` 14 名 + 1),**无参数**。上限不是效果参数,是 §5.3 的常量 64;不做 `async(limit=...)` |
| 传播 | 同 P2 现状:`async fn` 的调用点必须声明 `with async` 或向上传播;`await` 需要 async 效果:`async fn` 隐式具备;普通 fn 须**显式** `with async`(即 `main` 可以是普通 `fn`,只要声明 `with async`,与 §4.2 示例一致) |

### 4.2 完整示例

```ming
async fn lookup(id: i64) -> str with async {
    return "x";
}

async fn fetch_name(id: i64) -> str with async, io {
    let f = lookup(id);       // f: Future[str];调用点急切求值(§3.2)
    print("fetched");         // 打印先于此处的 await(§3.3 第 3 点)
    let n = await f;          // await 解包已就绪的结果
    return n;
}

fn main() -> i64 with io, async {
    let s = await fetch_name(1);
    print(s);
    return 0;
}
```

判据:同一程序 `ming run --tree` 与 `ming run`(VM)输出逐字一致,均为 `fetched` + `x` 两行;wasm / `ming cc` 具名拒绝(§6)。

判据的**证据基线**〔实测 2026-12-09〕:把上例去掉 `async` / `await` / `with async` 得到的同构同步程序(`lookup` 返回 `"x"`、`fetch_name` 先 `print("fetched")` 再取 `lookup` 的结果、`main` 打印结果)`ming run --tree` 输出 `fetched` + `x`,exit 0。async 版当前在 tree 腿报 `M4001 内部错误:未知表达式 Await`(exit 101),即 W2-A 未接线 —— 这正是 §1.2 第二行。

> 校准定案(2026-12-09 实施期实测,§9 第 1 行):`await` 与后缀链的**最终**优先级 = **一元前缀取完整后缀链**,与 `!` / `-` 同一条实现路径(`parseUnary` 自递归后落 `parsePostfix`)——`await f(x).len()` 解析为 `await (f(x).len())`;上文按字面落地,无修正。示例的编译与执行**已完成双跑校准**:`ming run --tree` 与 `ming run`(VM)均输出 `fetched` + `x`、exit 0;wasm / C 具名拒绝(§9 第 8 行)。

---

## 5. 诊断

### 5.1 三条码(逐字抄 plan §16.2,两 agent 的单一事实来源)

```text
M3058[async-sync-mix]
  async 函数内不得调用带 sync 效果的函数:async 与 sync 是两套模型,v1 不组合;
  并行请用 spawn,或把异步边界放在进程外

M3059[async-blocking-net]
  async 函数内不得调用阻塞 net:函数 <被调函数名> 请求阻塞 net;
  v1 不做 async net,请改用同步函数或把网络边界放在进程外

M4018[coroutine-limit]
  协程数量超过上限(>64):活跃 async 帧过多;请减少嵌套 await 或改用循环
```

### 5.2 M3058 / M3059 的判据(编译期)

- 发射点 = checker 调用点(`checkCall` 族)。条件:**当前函数带 `async` 效果**,且被调函数签名含 `sync`(M3058)/ 被调为阻塞 net 内建或含 `net` 效果的函数(M3059)。
- M3059 的 `<被调函数名>` 填被调函数名;内建 `net.http_get` / `net.http_request` / `net.http_request_opts` / `net.serve` 直接以该内建名填。
- 两条都是 **error(exit 1)**,不是 warning。
- 间接调用链(函数值 / HOF 回调)**不追踪**(§9 第 3 行):v1 只查直接调用点与同一函数体内的块级效果消费,helper 内再调 sync/net 不报(已登记为 v1 边界)。

### 5.3 M4018 的判据(运行时)

- **判据:活跃 async 帧数 > 64。** 量纲是「当前仍在执行中的 async 函数帧数」——不是递归深度,不是调用栈深度。
- **检查点 = async 帧入口**,与 250 层递归判定**同一位置、同一纪律**(先增后比):VM 在 `enterFrame` 的 push 之前(`src/vm.js:639`,判据 `this.frames.length > 250`);tree 在 `callUser` 的 `this.depth++` 之后(`src/interp.js:1554`)。
- **递减**:帧退出时递减 —— VM 在 `leaveFrame`(`src/vm.js:700` 的 `this.depth--` 同处),tree 在函数返回处(`this.depth--` 同处)。
- **异常展开:随 `base` 一次性复位。** `base` 是 ADR-028 §5 R3 的簿记快照,决策时 11 个字段(`src/vm.js:769` `unwindBase`:`frames / depth / callStack / fsSaved / netSaved / execSaved / fsAuth / netAuth / execAuth / scopeBase`;实施后 **12** 个——增 `asyncFrames`,见 §9 第 7 行)。**M4018 的计数器必须进这个结构并进 `unwindTo`(`src/vm.js:793`)** —— 否则一次 panic 展开就永久泄漏 N 个计数,后续程序被假 M4018 打死。这是本 ADR 对 ADR-028 §5 R3 的唯一增量要求(证据见 §9 第 7 行)。
- **65 < 250,所以 M4018 必先于 M4005 触发。** 两者不互相遮蔽,可用同一递归形态分别验证:
  - `await` 链 65 层 → **M4018**(第 65 个 async 帧入口即抛,此时帧深 ≈ 65 < 250);
  - 纯 `fn` 链 251 层 → **M4005**(消息逐字「调用栈过深(>250 层递归);如需更深递归请改写为循环」)。
- 计数**不含** `spawn` 的 worker(§7.2.3 原文);worker 走既有 sync 基建。
- 边界是 `> 64`:63 通过 / 64 通过 / 65 失败。

### 5.4 M3002(复用,不新增码)

`await` 操作数非 `Future[_]` → M3002(类型不匹配),消息体含「`await` 的操作数必须是 `async fn` 返回的 future」。M3 段新码只为 M3058 / M3059 留,不为这条留。

---

## 6. 引擎矩阵

| 引擎 | v1 async | 判据 |
|---|---|---|
| tree | **真实执行** | 急切求值 ⇒ 同构同步;无快照面需求(§2.2 后果 1) |
| VM | **真实执行** | 同上;蹦床化(ADR-028)在 v1 不投入使用 |
| wasm | **具名拒绝** | `analyze()` eligible=0 → `--strict-wasm` 可见 |
| C(`ming cc`) | **发射期具名拒绝** | `C1 不支持该程序形态: async fn`(沿用既有先例,**不新增码**;前缀逐字见 `bin/ming.js:1791`) |

### 6.1 wasm 拒绝的落点(实现形态裁决)

**裁决:拒绝做成"程序级具名回落"(状态 `fallback` + 具名 reason),不能只依赖 `analyze()` 的 eligible=0。**

依据〔源码确认〕:

- `src/wasm.js:254`:当 `eligible.size === 0` 时 `wasmLayerStatus` 返回 **`{ status: 'none', reason: null }`**;
- `bin/ming.js:283–295`:只有 `status === 'fallback'` 才 `exit 2` 并打印 `strict-wasm: <reason>`;`none` 不失败。

于是纯 async 程序的函数全带 `async` 效果 ⇒ 全不 eligible ⇒ `none` ⇒ **strict 下 exit 0,一句点名都没有**,直接违反 plan §16.6 第 2 条「`--strict-wasm` exit 2 且点名」。

**定案**:W2-A 在 `wasmLayerStatus` 前置一个程序级判定(检查结果内含 `async` 效果 ⇒ `status: 'fallback'`,reason = 「async 程序不支持 wasm 分层(ADR-027 §7.4:async 的 wasm 资格必须是硬性 eligible = 0)」)。非 strict 路径行为不变(静默回落 VM,exit 0);无 async 程序零影响。与既有 `eval` 先例(`none` → strict exit 0)的差别**只对 async 生效**,理由 = 异步面是等价性前提而非保守选择(ADR-027 §7.6.1 P5 的连带结论)。实测形态见 §9 第 6 行。

> 边界注:若 async 程序里有纯函数(`helper()`)且它 eligible,则 `analyze()` 的 eligible > 0 且能发射,聚合状态为 `ok` —— 所以阻止 strict 判定的是**状态聚合**,不是 eligible 计数。故前置判定按「程序含 `async` 效果」而非按「eligible 是否为 0」。

---

## 7. 代价与收益(诚实)

### 7.1 收益

| # | 收益 | 判据 |
|---|---|---|
| 1 | 语言面可用:`async fn` + `await` + `with async` 在 tree / VM 真实执行 | §10 第 2 条 |
| 2 | 静态挂起点集合可测(契约面,不是运行时面) | §10 第 6 条 |
| 3 | 第 4 项的门票已就位:VM 任意深帧暂停/恢复(ADR-028,432/432) | ADR-028 §11.1 |
| 4 | 无 async 程序零影响(`RESERVED` 早已占位,标识符轴零破坏面) | §1.1 第一行 |

### 7.2 代价

**① 架构投入先行于需求一代。**
ADR-028(蹦床化:解释器最热路径改造 + 两轮独立审查 + 簿记从"控制流配对"迁到"数据配对")在 v1 的 async 里**没有任何消费者** —— v1 不发出暂停请求。它是第 4 项的门票,而第 4 项另开 ADR。
本 ADR 认这笔账,并写明它买到的东西:第 4 项从"先改解释器再谈语义"降为"接上挂起源即可"(ADR-028 §11.1 的 432/432 是硬证据)。若第 4 项最终不做,这笔投入是沉没成本 —— 本 ADR 不声称它已被兑现。

**② 急切求值让 `Future` 与直觉不同**(§3.3):副作用发生在调用点,不发生在 `await`。这是文档负担(必须写清),也是第 4 项收紧语义的起点。

**③ tree 腿将来必须补生成器化 —— 本 ADR 的未完成债务。**
v1 不生成器化**是因为 v1 不需要**,不是因为"tree 已经支持挂起"。第 4 项落地时 tree 腿要补(生成器化或显式续延栈,ADR-027 §7.6.2 已给两条路),届时 §2.2 后果 1 由第 4 项 ADR **显式继承**并标记关闭。任何文档不得把本 ADR 读成"tree 已可挂起"。

### 7.3 已接受但不划算的边角

- M4018 的计数器在 v1 恒为 0 或小值 —— 它存在的意义是让第 4 项一开就能用同一判据验收(63 / 64 / 65)。
- `Future[T]` 的**运行时表示**由实现自行决定(值即值 / 单字段包装)。本 ADR 只约束类型层(§3.1)与语义(§3.2);表示形态见 §9 第 5 行。

---

## 8. 不做什么(逐条点名)

| # | 不做 | 依据 / 后果 |
|---|---|---|
| 1 | **async net**(`await http_get` 等) | §7.2.4;网络边界仍在进程外(同步 `net` 或宿主驱动) |
| 2 | **并行** | 协作式 = 单线程;要并行用 `spawn_all`(ADR-027 §7.5、§8.3 风险 2) |
| 3 | **async 与 sync 组合** | §7.2.1;M3058 编译期拒绝 |
| 4 | **async lambda / async 闭包捕获规则变更** | §7.2.4 封闭清单;v1 无此形态 |
| 5 | **async trait 方法** | 同上;方法体不在字节码(ADR-028 §3.3 B2 亦为暂停禁区) |
| 6 | **`select` / `join` / `race`** | 需要"同时推进多个 future" —— v1 无真实挂起,无从推进 |
| 7 | **`Future` 上的任何方法** | §3.1;`Future[T]` 只有 `await` 一个消费者 |
| 8 | **跨进程异步边界** | `spawn` / `serve` 是 sync 面;异步边界不进 IPC |
| 9 | **内建 future 原语**(`sleep` / `yield` / 宿主 Future 桥) | §7.2.4 后半句;清单封闭 |
| 10 | **tree 生成器化 / CPS** | §2.2 后果 1 + §7.2 代价 ③(债务,不是完成) |
| 11 | **REPL 中的 `await`** | **不支持**:REPL 顶层输入按普通表达式求值、无 async 上下文,`await` 在 REPL 不可用;需要异步面请写成文件用 `ming run`(本行 2026-12-09 补齐) |

---

## 9. 实现回填(已填,2026-12-09)

| 项 | 回填 |
|---|---|
| `await` 优先级最终形态 | **一元前缀取完整后缀链**,与 `!` / `-` 同一条实现路径(`parseUnary` 自递归后落 `parsePostfix`)。`await f(x).len()` = **`await (f(x).len())`**(不是 `(await f(x)).len()`);`await a + 1` = `(await a) + 1`;`await a as T` = `(await a) as T`。§4.1 的判据按字面落地,无修正 |
| `async` 关键字策略(硬/上下文) | **硬关键字**(`KEYWORDS` 收录):`let async = 1;` → **M2003[invalid-pattern]**(「let 绑定只支持 名字 / _ / (元组模式),实际是 "async"」)〔实测〕。**占用取证 = 0**:全仓 **173** 个 `.ming` 中 `async` / `await` 作为标识符占用 **0** 处 → 标识符轴零破坏面(plan §16.1.4 的 A1 风险在本仓库无实现面)。`await` 同为硬关键字 |
| 间接调用链是否追踪 M3059(及 M3058) | **不追踪。** 两条门禁只查**直接调用点 + 同一函数体内的块级效果消费**;helper 内再调 sync/net、async 内只调 helper → **不报**(helper 自身是普通函数,效果照常传播)。已登记为 v1 边界(`docs/diagnostics.md` 两行 + `GUIDE.md` v1.20.0 条目 + §8) |
| 各引擎实测结果 | **tree** = 真实执行(急切求值,输出 ≡ 同构同步程序);**VM** = 真实执行(同上,**蹦床化在 v1 未投入使用**);**wasm** = 具名拒绝(`--strict-wasm` → **exit 2** + `程序含 async:wasm 不支持 async v1(ADR-027 §7.4 / ADR-029 §6)`);**C(`ming cc`)** = 发射期 `C1 不支持该程序形态: async fn`(exit 1,不产 C 产物);**AOT(`ming build`)** = **回退源码模式**(无 `app.bytecode.json`,stderr 具名 `M4018 在产物中无法生效`)——因 `artifact.js` 剥离 `decl`、不序列化 `fn.async`。三腿一致实测:3 程序 × 4 腿 + 11 个扩充语料逐字节一致 |

补充回填位(与本 ADR 的判据一一对应):

| # | 回填项 | 回填 | 对应节 |
|---|---|---|---|
| 5 | `Future[T]` 运行时表示 | **运行期擦除**:运行时就是其载荷值本身(无包装对象、无新 opcode);`await` 是恒等变换,只在类型层存在(§3.1 的类型约束照旧可测) | §7.3 |
| 6 | wasm 拒绝落点的实测形态(§6.1 裁决的落地证据) | **程序级前置判定已落地**(不是只依赖 `analyze()` 的 eligible=0):`--strict-wasm` → **exit 2** + `strict-wasm: 程序含 async:wasm 不支持 async v1(ADR-027 §7.4 / ADR-029 §6)`〔实测,§4.2 示例〕;非 strict 静默回落 VM / exit 0;无 async 程序零影响 | §6.1 |
| 7 | M4018 计数器已并入 `unwindBase` / `unwindTo` 的证据 | **已并入**(`unwindBase` 增 `asyncFrames` 字段,`unwindTo` 复位)。证据 = panic 后计数器复位为 **0**;**反证** = 去掉复位 → 后续程序变假 M4018。251 层纯 `fn` 仍 M4005,stderr 与 HEAD 逐字节相同;边界 **63 / 64 通过、65 失败**(VM 与 tree 逐字) | §5.3 |
| 8 | §4.2 示例的双腿输出(`fetched` + `x` 两行逐字) | **`fetched` + `x` 两行逐字**(`ming run --tree` 与 `ming run` 均 exit 0)〔实测 2026-12-09〕;`--strict-wasm` → exit 2 具名;`ming cc` → `C1 不支持该程序形态: async fn` | §4.2 |
| 9 | `pub` 与 `async` 的组合序(`pub async fn` / `async pub fn` 是否同义) | **`pub async fn` 合法**(`async` 与 `pub` 并列于 `fn` 之前,**顺序固定**);`async pub fn` → **M2002[expected-token]**(「"async" 之后必须是 fn(异步函数声明)」)〔实测〕——**没有反向同义形式** | §4.1 |

---

## 10. 验收门(对应 ADR-027 §7.4 五条 + 本 ADR 自加三条)

| # | §7.4 原文 | 判据 | 归属 |
|---|---|---|---|
| 1 | 四条已裁决并入库,无开放问题(§7.4 第 1 条;原判据措辞见 ADR-027) | ADR-027 §7.2 已入库(2026-12-07) | 已完成 |
| 2 | **仅 tree + VM 真实执行**;wasm / C 具名拒绝 | 同一程序三腿输出逐字一致;`--strict-wasm` exit 2 且点名;`ming cc` 发射期具名拒绝 | W2-A |
| 3 | **无 async 程序全量回归不变** | 2098 项全绿 + 全语料 grep `async` 零占用 + 字节码产物 sha256 不变 | W3-B |
| 4 | GUIDE 写明四条 | ① async ≠ 并行 ② v1 无 async net ③ 禁混用 ④ 禁 async 内阻塞 net | W2-B |
| 5 | M3058/M3059/M4018 各至少一正一反 | 六条 check;协程 63/64 通过、65 失败 | W3-A |

附加(本计划自加,防空转绿):

| # | 断言 |
|---|---|
| 6 | `await` 已完成 future **仍计入挂起点集合**(静态集合导出可测) |
| 7 | `await` 非 future → M3002 编译期拒绝,消息含「必须是 async fn 返回的 future」 |
| 8 | async 帧计数器在正常返回 / panic / 蹦床化弹帧三条路径上都递减(跑完 counter === 0) |
