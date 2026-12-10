# tests/fixtures/gen/ —— tree 生成器化(ADR-033)语料 + 宿主端口模块

本目录只为**下一步 tree 生成器化**(ADR-033 §12 验收门 A1–A10)准备**可运行语料**,不改任何既有文件。
本文件只写**期望**(合同口径),不写"当前通过/失败" —— 现状由验收命令现场取。

- 宿主模块:`host_gen.mjs`(默认导出 = 端口表,键 = 端口名,值为 `(args) => value | Promise`;
  与 `tests/fixtures/host_basic.mjs`(§129/§130)同一协议形态,不发明新协议)。`protocol` 是同一张表的
  元数据镜像(CLI 只读默认导出)。
- 运行:`node bin/ming.js run <file>.ming --host tests/fixtures/gen/host_gen.mjs [--tree]`
- 确定性:唯一的"晚一拍"= `setTimeout(fn, 0)` / `queueMicrotask`;无真实延时、随机数、网络、文件时序。

## 宿主端口表(`host_gen.mjs`)

| 端口 | 就绪形态 | 行为 |
|---|---|---|
| `now(n)` | 同步就绪值 | `n * 10`(不产生挂起) |
| `later(n)` | 宏任务(`setTimeout 0`) | `n + 1` |
| `tick(n)` | 微任务(`queueMicrotask`) | `n * 2` |
| `count(n)` | 宏任务 | `n`,并累加调用计数(零重放断言面) |
| `text(s)` | 同步就绪值 | `s + "!"` |
| `reject_port(n)` | 永远 reject | 错误消息固定 `gen-host:reject:port-always-rejects` |
| `hold(n)` | 永不 settle | 只服务"未消费 future"语料 |

计数观测面:`MING_GEN_HOST_COUNT=1` 时,进程退出前向 **stderr** 打印一行
`gen-host: calls now=0 later=0 tick=0 count=2 text=0 reject_port=0 hold=0`
(走 stderr,避免污染 stdout 逐字比对;不设环境变量 = 零输出)。

## 映射表

期望列 = **生成器化之后**的合同口径(逐字);`退出码` 一律同时给出。现状与第二步口径会分叉的行
(今天的 `a5_method_direct_await` / `a5_nested_method_await` / 零重放计数)在列内**两个值并列**标注"今天 / 第二步后"。

| 文件名 | 覆盖的验收门 | 期望结果(stdout 逐字 / 诊断码) | 为什么这样设计 |
|---|---|---|---|
| `a4_await_macrotask.ming` | **A4**(M4021 退役 / 真挂起),A6,parity 表 #3 | stdout `5\n`;exit 0;stderr 空;不得出现 M4021 | `await later(4)` 的端口在**宏任务**后才 settle(`later(4)=5`)。真挂起的最小形态:一处 await、一个值。今天 `--tree` 走 M4021 正是 A4 要翻转的那条能力线 |
| `a4_await_microtask.ming` | **A4**,parity 表 #3 | stdout `6\n`;exit 0;stderr 空 | 与上一条**同目的、不同就绪时机**:`tick` 用 `queueMicrotask`,`later` 用 `setTimeout 0`。生成器化若把"微任务级就绪"当成"同步就绪"(或反之),两文件只有一个会错 —— 分开写才分得清 |
| `multi_await_order.ming` | **A4**、parity 表 #8(恢复顺序 = await 顺序) | stdout `10\n3\nok!\n`;exit 0 | 连续 `await now(1); await later(2); await text("ok")`:第一个是同步就绪值,后两个是异步。三行输出把**求值序**钉成逐字可比;若恢复顺序被 settle 顺序劫持(sync 值先、异步后),行序会变 |
| `a7_zero_replay_count.ming` | **A7**(零重放,计数 = 2) | stdout `11\n`;exit 0;`MING_GEN_HOST_COUNT=1` 时 stderr 行里 `count=2`(不是 1、不是 4);**今天 tree = 1 / 第二步后 = 2**(树腿今天第一个 `await` 即 M4021,只派发一次;VM 今天实测 = 2,plan.md §22.7) | 同一端口被 `await` **两次**:`count(5)`、`count(6)`。判据 = 端口调用次数**恰为 2** —— 1 表示第二次被缓存/复用(假做),4 表示挂起点被回退重放(零重放破)。**两次调用都必须真穿过挂起** |
| `a8_abandoned_future.ming` | **A8**(抛弃判定) | stdout `3\n`;随后 `M4026[host-future-abandoned]`,**逐字**:`程序结束时仍有未消费的宿主 future:端口 hold 的结果从未被 await(宿主调用已发出,结果被丢弃);请 await 它,或改用同步端口`;exit 101 | 任务点名形态 `let f = port(); let x = await g(); return 0;`:future 发了不消费,程序在**另一条 await 之后**正常结束。判定必须在 `runMain` 完成路径上生效(不是只在挂起路径)。`M4026` 的码名/正文与 VM 逐字一致才有差分意义 |
| `a8_consumed_out_of_order.ming` | **A8 负例**(不误报)+ **A7** | stdout `2\n3\n`;exit 0;`later=2`;不得出现 M4026 | `let f = later(1); let g = later(2); await f; await g;`:两个 future **都**被消费,但恢复序 = **await 序**(不是 settle 序)。既是 M4026 的负例(消费过就不许误报),也锁"多挂起点并存时恢复不乱序" |
| `a5_hof_callback_await.ming` | **A5**(禁区等式,**字面形态**) | `check` 期即 `M3002[mismatched-types]`,首条消息逐字:`map 需要 (T) -> U 函数,实际 (i64) -> i64 with host, async`;`check`/`run` 均 exit 1;**期望 M4024 不可达** | 这是 ADR-033 §5 与 plan §17.5 点名的字面形态 `v.map((x) => await tick(x))`。它到不了运行时(见"语法限制" #1),所以本文件的价值 = **把"不可达"钉成语料**:若有人悄悄放开 lambda 的宿主/异步效果,本文件的 check 会变绿 —— 那正是能力扩张触发的信号。**注意 check 输出是 3 条,不是 1 条**:`M3002`(map,`5:19`)→ `M3015[unknown-method]`(`r.len`,`6:16`;`r` 因首条错误被毒化,此条渲染成 `!`)→ `M3002`(`str(?)`,`6:20`,同一毒化渲染成 `?`)级联。黄金断言取**首条**(或按 `5:19` 定位),写成"stderr 恰 1 条 M3002"会假红 |
| `a5_nested_method_await.ming` | **A5**(可达的 M4024 形态) | VM 腿:`M4024[host-nested-suspend]` 逐字 `宿主挂起发生在嵌套 driver 内:await 位于 HOF 回调/方法体/wasm 编组回落等 ADR-028 §3.3 禁区,v1 不可恢复;请把 await 移到普通调用链上`,span = `await tick(n)` 的调用点;exit 101。tree 腿:见下方"待裁决标记" | M4024 的**可达**形态(§129 v129.8b):`main` 同步调方法体 `p.d()`,方法体调 `helper`,await 在最里层。A5 要的"同码同文同位置"就在这条链上判定 |
| `a5_method_direct_await.ming` | **A5**(ADR-033 §7「方法体委派」源) | **今天两腿同码**:`M4021[host-vm-only]` @ `13:26`,栈 `scale ← main`(最新在前),exit 101;**第二步落地后 = `M4024`** —— 今天 VM 腿 = `M4021`、第二步之后 = `M4024`(这是**诊断码变化**,不是新增行为) | 与 `a5_nested_method_await.ming` 只差一步:`await tick(...)` **直接写在方法体里**,中间**没有普通函数**。VM 上 `impl` 方法体不进字节码,`callMethod → callUser` 走**防御回落**(`src/vm.js:1966–1968`:`indexOfEntry` 未命中 → `super.callUser`),所以 VM 腿实际跑的是 tree 路径 → `M4021`。ADR-033 §7 裁决「`VMInterp` 四个覆写保持普通函数;tree 腿委派路径挂起 → `M4024`」——第二条腿(§5 的 B-a 方法派发边界)同理。这两条路径一落地,本文件的两腿都会从 `M4021` 翻成 `M4024`,因此**必须有语料钉住**,否则下一步会静默改掉一个用户可见的诊断码 |
| `await_chain_three_deep.ming` | **A4 传导**、A6 | stdout `14\n`;exit 0 | `main → f → g`,`await` 只在最里层 `g`(`later(6)=7`,`f` 再乘 2)。生成器化必须让 `yield*` 穿透**两层普通函数**;任何一层漏改,值位置就会冒出 generator(§9 实现臂要抓的静默失败形态) |
| `try_propagate_across_await.ming` | **A4 传导** + 错误通道 | stdout `20\nodd\n`;exit 0 | `let h = half_even(v)?;` —— `?` 的提前返回发生在 await **之后**:一条腿 `Ok`(20),一条腿 `Err`("odd")。挂起恢复后再走 `?` 是很容易漏改的路径;两行输出把两条腿都钉住 |
| `early_return_result_await.ming` | **A4 传导** + `return Err` 早退 | stdout `neg\n3\n`;exit 0 | 任务点名的形态:`let v = await count(n); if v < 0 { return Err("neg") } return Ok(v)`。负值走 `return Err`,正值走 `return Ok`;同一函数两个出口,必须在挂起之后仍然分得清 |
| `a3_value_positions.ming` | **A3**(值消费点无 generator)+ **A4** + 退出码通道 | stdout `21\n10\n`;exit **11**(= main 返回的 await 值);exit 通道:返回 awaited 值 | 一条程序覆盖四类值消费点:算符(`a + b`)、赋值(`acc = a`)、`print` 实参、`return` 值;返回值同时是**退出码通道**(11),所以"挂起后值仍是 Ming 值"这条在退出码上也可见 |
| `ctrl_sync_port_golden.ming` | **A6**(零可见变化)/ A4 的**非挂起对照** | stdout `neg\n30\n`;exit 0;stderr 空 | 与 `early_return_result_await.ming` 逐字同形,只把端口换成**同步就绪**的 `now`。它必须**始终**是 exit 0:生成器化后若把同步端口也当成挂起点(或把值位置弄成 generator),本文件立刻变红 —— 这是"不挂起路径逐字不变"的锚 |

### 待裁决标记(必须由第二步显式裁决,不由语料替它决定)

`a5_nested_method_await.ming` 的 **tree 腿**期望值取决于 ADR-033 尚未落地的判据边界。**本节给三条,不是两条**:

0. **现状(实测,must-not-skip)= tree `M4021[host-vm-only]` @ `18:22`,栈 `helper ← d ← main`(最新在前),exit 101。**
   tree 今天根本不能挂起,下面两种口径**都还没生效** —— 照 1/2 预写断言,今天直接撞红。三条都必须在第二步落地后重取现场。

剩下两种是**未来口径**,都能自洽:

1. 若 tree 沿用 `yield*` **连续链**语义:`callMethod` 是 14 个生成器之一 → `main → d → helper` 是一条连续链,
   本语料在 tree 上**真挂起成功**(exit 0, stdout `2\n`)—— 于是与 VM 的 M4024 **分歧**。
2. 若 tree 把"方法体起来的第二条链"也判为禁区(与 VM `pausedDriverDepth > 1` 对齐),tree 也发 M4024 ——
   差分一致,但 §5 的 `dispatchDepth` 判据**覆盖不到**它(只覆盖 `vecMethodImpl` 的 3 处 HOF)。

ADR-033 §5 的理由 1(差分合同)指向口径 2,§5 的实现机制(`dispatchDepth`)指向口径 1 的缺口。
**本语料的作用是把这道分叉摆到台面上**;第二步落地时请把裁决写进 ADR-033 §15 回填表。

## 与 A1–A10 的覆盖关系(哪些门**不能**用语料表达)

| 门 | 是否在本目录 | 说明 |
|---|---|---|
| A1 | ✗ | 静态清单面(`tests/tree_gen_inventory.json` 97 键 / roles / interpDrivers),不是可运行语料 |
| A2 | ✗ | 同上(14 个 `callback` 键翻转 + 3 处 `dispatchDepth` guard 标记) |
| A3 | ✓ 部分(`a3_value_positions.ming`) | 四类值消费点的**运行时**锚;静态判据(正/负例各 1 条)仍在 §132 |
| A4 | ✓(`a4_await_macrotask` / `a4_await_microtask` / 传导三文件 / `ctrl_sync_port_golden`) | M4021 零发射 + tree 真挂起 |
| A5 | ✓ 部分(`a5_hof_callback_await` = 不可达证明;`a5_nested_method_await` = 可达形态;`a5_method_direct_await` = 方法体委派源) | "删 `dispatchDepth` 判定 → 变红"的证伪锁需要**可达**的 HOF 形态,而 check 期就拒了(见下 #1) |
| A6 | ✓ 部分(`ctrl_sync_port_golden` + 本目录全部非 host 形态) | 真正判据是全量 tree/VM/C 差分 + 模糊器,不在 fixtures |
| A7 | ✓(`a7_zero_replay_count.ming` → `count=2`;`a8_consumed_out_of_order.ming` → `later=2`) | 逐端口计数,含多挂起点。判据"每端口恰 1 次"这里按**每次 await 恰 1 次派发**表达(同一端口两处 await ⇒ 2) |
| A8 | ✓(`a8_abandoned_future` 正例 + `a8_consumed_out_of_order` 负例) | 两条腿(`runMain` / `resumeWith`)各需 1 条负例;本目录给的是 CLI 端到端,引擎内两条腿的负例需 §132 直调 |
| A9 | ✗ | `VMInterp` tree 腿委派(`eval` 内层 / wasm 回落 / `sync` worker)是白盒面,CLI 语料到不了 |
| A10 | ✗ | 套件计数 + `docs_check`,不是语料 |

## 语法限制(实测,如实登记)

1. **HOF 回调内不允许 `await`**(最重要的限制)。`v.map((x) => await port(x))` 在 **check 期**就被拒:
   `M3002: map 需要 (T) -> U 函数,实际 (i64) -> i64 with host, async` —— lambda 的 fn 类型是**无效果**的
   `(T) -> U`,带 `host`/`async` 效果的闭包不能当 HOF 回调。因此:
   - ADR-033 **A5 的字面形态(§5 的 3 处 `vecMethodImpl` HOF 回调)在语言面上不可达**,`M4024` 只能由
     **方法体起的嵌套 driver** 触发(`a5_nested_method_await.ming`);
   - "删掉 `dispatchDepth` 判定 → 断言变红"这条锁,若只靠 .ming 语料**无法构造**(没有能过 check 的形态会
     进入 `vecMethodImpl` 回调并挂起)。该锁必须用白盒直调(引擎内注入)或等语言面放宽后补语料。
   - 最接近的合法替代形态 = `a5_nested_method_await.ming`(trait 方法体 → helper → await),已本目录交付。
2. **`host fn` 的参数/返回是白名单**(`i8/u8/i16/u16/i32/u32/i64/u64` / `f64` / `bool` / `str` / `Json`),
   不能返回 `Result`/`Option`/结构体。所以"端口失败"只能表达成**宿主违约**(抛错 / reject / 类型不符 → `M4022`),
   不能写成"端口返回 `Err`"。`s2b_reject_port.ming` 因此用 **reject** 表达 S2b,期望码是 `M4022`(不是 `Result` 通道)。
3. **未消费 future 必然带 `W3101` 警告**。`let f = port();` 这个形态在语义上就是"绑定未使用",
   `check` 会警告 `W3101[unused-variable]`(`exit 仍是 0`)。这是 A8 判据的**必要**形态,不为了消警告改写成
   `let _f = ...`(改名会掩盖"确实发了一个没人消费的 future"这一事实)。判据比较时按 `M4026` 行定位,不要取首行。
4. **`?` 与 `await` 共存合法**(实测):带 `with async, host` 的函数里可以 `let h = f(v)?;`,且 `?` 的提前返回
   发生在 await 之后没问题(`try_propagate_across_await.ming`)。`return Err(...)` 早退同法合法
   (`early_return_result_await.ming`)。
5. **CLI 观测不到 `reqId` / 挂起序列**。`pauseReason`(含 `reqId`/`stack`)只活在引擎实例上,`bin` 不打印。
   所以"恢复顺序"/"挂起次数"只能**间接**断言:stdout 行序 + 端口调用计数。要逐项比 `(reqId, fn)` 序列
   (§10 parity 表 #1/#8)必须走进程内直调(§132),不在本目录能力内。
6. **端口不能当函数值、不能跨模块/`pub`**:`let f = tick;` → `M3002`(不能作为函数值);`pub host fn` → `M2002`。
   故本目录全部语料只在**同文件内**声明并使用端口。
7. **`host` 是上下文关键字**:`host fn` 之外 `host` 仍可作标识符;不影响本目录语法,但生成器语料不要用 `host`
   作变量名(会与端口声明混淆读者)。

## 验收命令(现状由现场取,本文件不预写)

```bash
# 逐个 check:除 a5_hof_callback_await.ming(期望 M3002 / exit 1,见上 #1)外必须 exit 0
node bin/ming.js check tests/fixtures/gen/<file>.ming

# 逐树腿跑(现状口径:15 文件 = 13×M4021 exit 101 + 1×M3002 exit 1(a5_hof_callback_await,check 期已拒) + 1×exit 0(ctrl_sync_port_golden))
# 树腿**今天没有** M4022/M4024 —— 那两类只在 VM 腿出现(s2b_reject_port / a5_nested_method_await)
node bin/ming.js run tests/fixtures/gen/<file>.ming --host tests/fixtures/gen/host_gen.mjs --tree

# 零重放计数:tree 今天 = 1(第一个 await 即 M4021,只派发一次);VM = 2(plan.md §22.7;生成器化后 tree 必须变 2)
MING_GEN_HOST_COUNT=1 node bin/ming.js run tests/fixtures/gen/a7_zero_replay_count.ming \
  --host tests/fixtures/gen/host_gen.mjs --tree      # 今天 stderr:... count=1 ...(不是 2);第二步后 = count=2
```
