# ADR-035: 线性资源 `own` 句柄——先立合同,暂不落 API(提案;建议推迟实现)

> **状态**:**提案(未实施,零实现改动)** —— 本 ADR 只定语义合同、边界与实施门槛;`src/`、`bin/`、`tests/` 与其它文档保持基线原样。实现归后续经维护者批准的版本。
> **决策日期**:2026-12-17 · **本版**:初稿 · **对照**:Pomar `own`(官网 <https://bbodi.github.io/pomarlang/>、指南 <https://github.com/bbodi/pomarlang/blob/main/doc/guide.md>,2026-12-17 取读)、Ming 既有 Join / Slice / 宿主 Future 先例。
> **授权来源**:`plan.md` §23.5 Wave 2 **B4**(`plan.md:1946`):「先写 ADR:给新暴露句柄(`std.fs.File`/`std.net.Conn`/线程 join 句柄之一)引入 `own` 类型;编译器路径完整 close;`detach` 显式泄漏;与三引擎/差分合同对齐」。同节并明确「**需独立 ADR**,不预支」(`plan.md:1962`)。
> **决策基线**:v1.26.0 工作树(2026-12-17;本工作树含尚未提交改动,全量测试数以当时实际为准)。**本 ADR 的行号均为该快照**;稳定锚是「文件 + 符号名/分节名」,行号仅辅助定位。
> **决策依赖的现存事实**:`plan.md` §23.1/§23.3/§23.4(`:1867–1873`、`:1887`、`:1908`、`:1912–1923`、`:1946`、`:1962`)· `docs/references.md` §6(`:134–151`)· `docs/stability-contract.md` P1/P2/P4/P7 与 §4(`:39–41`、`:45–49`、`:57–61`、`:75–79`、`:107–113`)· `docs/adr-003-mask.md`(`:18`、`:91`)· `docs/adr-009-streaming-slice.md`(`:5`、`:42`)· 本 ADR §1 的源码证据。
> **立场(结论先行)**:**本波次不做「完整 `own` 语言面 + 新 std 句柄」;建议推迟(Defer),先立规则与触发条件。** 当前标准库没有任何需要显式 close 的长生命周期句柄;唯一句柄 `Join[T]` 已有自己的线性口径(M3034 + scoped 块),宿主 Future 已有运行时抛弃判定(M4026)。在一项具体 std 句柄需求(最可能是 `std.fs.File` 的流式读/写)被单独论证前,投入路径敏感线性分析、标准库类型出口、运行时状态机、授权门禁与 AOT wire 的跨切面成本不成比例。
> **本 ADR 不注册任何新诊断码、不新增任何语言关键字、不改任何诊断/运行时行为**;§3.6 的 M 码只是「若批准做」的候选,实现时才按三处登记。

---

## 决策摘要(先看)

- **裁决:推迟(Defer)**。不是永久否决;方向(线性资源必须「每条路径恰好消费一次」、显式泄漏必须写 `detach`)被承认为将来的合同。触发条件见 §2.4。
- **若维护者随后选择「做」,目标形态已定**(§3):
  - **不新增 `own` 关键字/语法**:不透明句柄类型本身是线性的(例如 `fs.File`);类型内线性性经 `Option`/`Result` 递归传播。
  - **不做 RAII / defer / 借用检查器 / 生命周期**;不提供隐式自动关闭。`close` 与 `detach` 是显式调用;`detach` 是唯一被认可的泄漏。
  - **每条正常完成路径**上所有权恰好消耗一次;`if`/`match` 分支必须一致;循环内不得搬移外层句柄;`?` 在存在活句柄时禁用;**panic 路径豁免**(进程终止释放 OS 资源);**不把 `Join` 回填成「必须消耗」**(会破坏 P1 已接受程序)。
  - **只有 `Option`/`Result` 可携带线性载荷**(`open` 的 `Result[fs.File, str]` 是错误通道);`Vec`/`Map`/元组/结构体/枚举/闭包/泛型/spawn/host/extern/async 一律禁入。
  - 新增静态码候选 **M3060 / M3061 / M3062**(空号段已核实);**不新增运行时代码**,句柄状态机对双 close/已关后使用返回 `Result` 的 `Err`(防御,不是主保证);授权拒绝继续用既有 **M3054**。
  - tree / VM 为真实执行面;wasm 永不 eligible(fs 效果既有闸);C 后端**具名拒绝**(不静默错译);AOT 要么完整支持(含 wire),要么具名回退/拒绝,不得半成品。
  - 零破坏:不改现有 Join 行为、不改现有 fs/net API、不改效果名、不把 `own` 升为关键字(`let own = 41` 今天合法并实测可运行)。

---

## 1. 背景与问题

### 1.1 Pomar 的 `own` 对照

Pomar 的设计图景(其官网「Why own instead of RAII, defer or a borrow checker?」与指南「Ownership」节,2026-12-17 取读):

- `own struct` / `own enum` / `own error` 声明「**每条路径必须恰好消费一次**」的类型;所有权经 `own x` 标记在调用点显式移交。官网原文:「The checker walks every path and rejects any that forgets the handle or closes it twice.」
- **cleanup 是写在行上的普通调用**:`close(own conn)`;故意不关闭要显式 `detach`(线程:`thread::detach(own t)`);叶子释放用 `#unsafe forget(own x)`。**不做 RAII/defer**:官网明确说 RAII/defer 会在 `}` 处隐式展开,与「逐行可读」冲突。
- 容器「按所持内容成为 own」:`Array[own File]`、`Map[Str, own Conn]`;泛型用 `[own T]` 约束;普通数据保持 plain。Pomar 同时有 `*T`/`*mut T` 借用,但不是借用检查器(`plan.md:1873` 记录了其自认的无借用检查器短板)。
- Ming 的定位对照(`plan.md:1867–1873`、`1887`、`1908`、`1912–1923`):Ming **不照搬调用点强制 `set`/`&mut`/`own` 标记语法**(§23.4 已明确不采纳);`plan.md:1887` 的判断是「我们缺通用 `own`,当前暴露句柄少,急迫性中」。

以上 Pomar 形态均见其官网 Design choices 与指南 Ownership/Threads 章节(2026-12-17 取读);未在抓取中核实的实现细节不作断言,以原项目当前文档为准。

本 ADR 吸收 Pomar 的三条实质:逐路径恰好消费一次、显式 `detach`、不做 defer/RAII;**不吸收**其调用点标记语法、`own struct` 用户声明面、容器携带 own、`*T` 借用面;理由见 §3.1 / §3.4 与 §23.4。

### 1.2 Ming 现有的线性/抛弃先例(它们各自保证了什么)

| 面 | 现行机制 | 源码/文档证据 | **保证什么 / 不保证什么** |
|---|---|---|---|
| **`Join[T]`** | 线性资源的**存储禁入**:不能存入 `Vec`/`Map`/元组/struct 字段/enum 载荷/`Option`/`Result`,不能作 `spawn`/`spawn_all` 参数或返回 → **M3034** | `src/checker.js:1988–2025`(`checkJoinNotStored`)、`:5387–5394`、`:5419`;`src/diag.js:58`;`docs/diagnostics.md:82`;`GUIDE.md:1099`;测试 `tests/run.mjs:779–789` | **不保证**「每条路径必须 join」(可丢下句柄;若绑定从未使用只报 `W3101[unused-variable]`,若句柄另作使用则连该警告也没有——没有路径完整/抛弃诊断);**不禁止**句柄经参数/返回/`let` 复制(运行时 `deepCopy` 对 `handle` 返回同一对象,`src/interp.js:91`);**不静态禁止**二次 join——第二次在运行时返回 `Err("join:句柄 #… 不存在或已 join 过")`(`src/interp.js:4233–4239`、`tests/run.mjs:765–768`)。`sync scope { }` 提供块退出自动 join(`src/interp.js:4411–4467`、`GUIDE.md:1081–1096`),但那是**并发作用域**语义,不是通用资源析构。 |
| **`Slice[u8]`** | 块内线性只读视图:不可 return、不可存容器/字段/传参/捕获、仅非 `mut` Vec 创建 → **M3051** | `src/checker.js:2300–2344`(`checkSliceArgs`/`checkSlicePayload`/`checkSigNoSlice`)、`:2670–2676`、`:3329–3341`;`docs/adr-009-streaming-slice.md:42`、`:92–93`;`GUIDE.md:166`(hint) | 保证视图**不逃逸词法块**;没有「消费所有权」概念(视图是只读借用),没有逐路径消耗。 |
| **宿主 `Future`** | `main` 正常返回时 `hostPendings` 非空 → 运行时 **M4026[host-future-abandoned]**,exit 101;VM 与 tree 两条返回路径都查 | `src/interp.js:1727–1738`(`checkAbandonedHostFutures`)、`:1947`;`src/vm.js:526`、`:655`;`src/diag.js:148`;`docs/diagnostics.md:124`;测试 `tests/run.mjs:38276`、`:38519` | 只覆盖宿主 Future 的**未消费**;不是静态线性;不能类推到一般句柄。 |

结论:**Ming 已有三种「线性/生命周期」相邻机制,但没有一个同时具备「路径完整 + 使用恰好一次 + 显式泄漏」的通用合同**。既有设计判断(同一类问题):ADR-003 在复核 mask 时明确指出「Ming 无 File/Lib 类需 close 的资源句柄;唯一句柄 `Join[T]` 已被 M3034 + scoped 块显式解决」(`docs/adr-003-mask.md:18`,并在 `:91` 再次确认);ADR-009 选择了「无借用检查器的语言里,把视图生命周期钉在词法块内」(`docs/adr-009-streaming-slice.md:42`);ADR-030/032 则用运行时抛弃检查兜住宿主 Future。若将来引入 File 句柄,ADR-003 的「前提不存在」句将变为「前提出现」,但 mask 的拒绝理由(签名与真实效果分离等,`docs/adr-003-mask.md:20–25`)不因此改变;实现时需在 ADR-003 复核表与相关文档补一条「前提变化、结论不变」的注记。

### 1.3 当前标准库的句柄/资源面(用证据说话)

| 模块 | 现状(本工作树) | 证据 | 对 B4 的含义 |
|---|---|---|---|
| `std.fs` | **17 个一次性内建**,全是「路径进、整值出/写」:`read_file/write_file/append_file/exists/is_dir/list_dir/make_dir/remove_file/metadata/copy_file/rename/remove_dir/remove_dir_recursive/read_bytes/read_bytes_range/write_bytes/append_bytes`。**没有 `open`/`close`/`File` 类型** | `src/checker.js:566–591`;`GUIDE.md:936–951`;`src/interp.js:1230–1236`(路径实参位) | 没有可挂 `own` 的长期句柄;`read_bytes_range` 已是「单次 ≤8MB、总量循环」的最小流式(`GUIDE.md:949`),但明确「仍不覆盖:常驻句柄/seek 的随机访问 Reader 抽象、mmap」(`GUIDE.md:955`);`docs/capabilities.md:16` 同样登记「真流式 Reader/无常驻句柄的随机访问抽象/mmap 仍不覆盖」。 |
| `std.net` | **4 个函数**:`http_get/http_request/http_request_opts/serve`;HTTP 客户端整 body 返回(响应体上限 8MB、无流式/取消);`serve` 是驻留调用,**Ok 路径 v1 不可达**(无优雅停机),固定 127.0.0.1、每请求 worker | `src/checker.js:664–676`;`GUIDE.md:981`、`:1005–1009`;`src/interp.js:4470–4478`(逐字注释:「Ok 路径 v1 不可达」);`docs/capabilities.md:22–23` | **没有 `Conn` 类型/连接句柄**;做 `Conn` 需要先重审 serve 生命周期、accept/连接模型、优雅停机与 async net(`docs/capabilities.md:57`:async v1 不做 async net) —— 远大于 B4 的语言机制工作。 |
| `std.sync` | `spawn -> Join[R]`、`spawn_all -> Vec[Result[R,str]]`、`join`、`join_detailed`、`cancel`;`sync scope` 块自动 join | `src/checker.js:734–741`;`GUIDE.md:1059–1065`、`:1079–1101` | 「线程 join 句柄」**已经存在**且是 `Join[T]`;把它改造成必须消耗是破坏性变更(§3.5),不是新增能力。 |
| 宿主端口 / `Future` | `host fn` 调用的调用类型是 `Future[T]`;未 `await` 的宿主句柄在 main 返回时审计(M4026) | `src/checker.js:1165–1172`(Future 类型面)、`:49–56`;`src/interp.js:1727–1738`;`docs/capabilities.md:57` | 已有自己的生命周期模型;不把 `own` 强加给它。 |

**结论(§23.3 的「急迫性中」得到源码确认)**:B4 要引入的「新暴露句柄」目前**不存在**;要么先创造 `std.fs.File` 或 `std.net.Conn` 的 API,要么只做没有用户的语言机制。两者都需要独立的需求证据与 API 设计。

### 1.4 为什么 M3034 不能直接承载新的 `own` 句柄

1. **M3034 只做存储/逃逸禁入,不做路径完整性**:`Join` 的检查点是 Vec/Map/元组/struct/enum/Option/Result 的构造点与 spawn 签名(`src/checker.js:1990–2024`、`:7134`、`:7166`、`:7242`、`:5387–5394`);普通 `let h: Join[T] = …` 标注本身并不被拒(实测 `let h: Join[i64] = spawn(work); join(h)` 通过,exit 0)。它不检查「函数返回前是否 join」。实测一个 `let h = spawn(work); print("main done");`(未 join)能通过检查并正常退出(§1.5)。
2. **M3034 不禁句柄复制**:`deepCopy` 对 `handle` 原样返回(`src/interp.js:91`);`Join` 可作普通函数参数/返回(实测 §1.5),`let h2 = h` 之后两个名字指向同一运行时句柄;双消费只在运行时由 `syncJoin` 的 `syncTasks.delete` 暴露(`src/interp.js:4236–4244`)。对 Join 而言,重复 join 变成 `Err` 尚可接受;**对 File 而言,句柄别名意味着双 close/use-after-close,可能关闭被 OS 复用的另一个 fd——不可接受**。
3. **M3034 的码名与语义已发布**:`M3034[join-handle-escapes]` 的含义是「Join 句柄逃逸」(`src/diag.js:58`、`docs/diagnostics.md:82`)。按稳定性契约 P4,已发布码的 name 与含义不变(`docs/stability-contract.md:57–61`);把它扩成「所有线性资源」会悄悄改变码义。新资源应有自己的码(§3.6)。
4. **放弃 Join 的「必须消耗」不现实**:`Join` 已有合法用法(例如由 `sync scope` 收尾、把句柄留到作用域末端,或 `cancel` 后不 join)与现有测试;补上「每条路径必须消耗」会缩小 P1 接受集(§5.3)。
5. **资源失败模型不同**:`Join` 泄漏的是 worker(CLI 进程退出即终止;实测见 §1.5),File 泄漏的是 OS fd/pty/锁,在长驻进程里会累积;File 的 `close` 失败还可以从 `Result` 表达。因此 File 需要「静态路径完整 + 运行时状态机」双层,Join 没有这一需求。

### 1.5 实测(决策日,系统临时目录夹具,已清理;不提交)

所有夹具为 `.ming` 源文件,放在系统临时目录 `…/ming-adr035/`;`node bin/ming.js check|run <file> [--tree]` 运行,运行后目录删除。

| # | 夹具意图 | 实测 |
|---|---|---|
| 1 | `let own = 41; print(str(own + 1));` | `run --tree` → `42`、exit 0。**`own` 今天是合法标识符**(与 `src/lexer.js:7–19` 关键字表、`:33–39` 保留字表一致)。把 `own` 升为硬关键字会缩小 P1 接受集。 |
| 2 | `let h = std.sync.spawn(work); print("main done");`(不 join;子任务 `sleep(5000)`) | `check` → exit 0,未使用绑定只报 `W3101[unused-variable]: 变量 "h" 未使用`(若绑定另作使用则没有该警告;这不是抛弃诊断);`run --tree` → stdout `main done`、exit 0,耗时约 0.24s(CLI 在 main 返回后由 `process.exit` 结束,见 `bin/ming.js:3031`;**不等待** 5s 子任务)。**没有 M3034/M4026**。库/REPL 嵌入不在该观察内。 |
| 3 | `let h = spawn(work); let a = join(h); let b = join(h);` | `run --tree` → `true false`、第二行 `second err: join:句柄 #1 不存在或已 join 过`、exit 0。**重复消费是运行时 `Err`,不是静态错误**(与既有测试 `tests/run.mjs:765–768` 一致)。 |
| 4 | `let h = spawn(work); let h2 = h; print(join(h2).unwrap()); match join(h) { … }` | `run --tree` → `7` 然后 `join:句柄 #1 不存在或已 join 过`、exit 0。**检查器允许复制别名**;`deepCopy` 对句柄返回同一对象(`src/interp.js:91`)。 |
| 5 | `fn helper(h: Join[i64]) -> i64 …`;`fn make() -> Join[i64] { return spawn(work); }` | 两者 `check` exit 0、`run --tree` 输出 `7`。**Join 可作普通函数参数/返回**(不是 spawn 的参数/返回;M3034 只拦后者)。 |
| 6 | `use std.fs; fn usage(f: fs.File) -> i64 { … }` | `check` → exit 1:`M3002[mismatched-types]: "fs" 是标准库模块,不含类型 "File"`(命中 `src/checker.js:1209`)。 |
| 7 | `fn usage(f: File) -> i64 { … }`(不带模块限定) | `check` → exit 1:`M3001[cannot-find-name]: 找不到类型或值 "File"`。 |
| 8 | `struct File { x: i64, }` + 构造/读取 | `run --tree` → `1`、exit 0。**全局 `File` 名已被用户类型合法占用**,不能把标准句柄注册为全局内置类型。 |
| 9 | `use std.fs` 下 `read_bytes_range` 等既有 API | 无新增句柄面;`GUIDE.md:949`/`955` 已登记其边界(`read_bytes_range` 是分段读,不是常驻句柄)。 |
| 10 | `let h: Join[i64] = std.sync.spawn(work); print(join(h).unwrap());` | `run --tree` → `7`、exit 0。**`let` 类型标注本身允许 `Join`**;M3034 拦的是存储/逃逸构造点与 spawn 签名,不是普通绑定(§1.4 #1)。 |

观察:当前语言/标准库的全部「资源句柄」证据指向 **Join** 与 **宿主 Future**;它们各自的风险面已被 M3034、scoped 块与 M4026 覆盖,而「新暴露句柄」尚不存在。

### 1.6 本次结论

- **缺口是真实的**:一旦新增流式 `File` 或连接 `Conn`,现有 M3034 口径不足以给出「每条路径 close」的保证;必须新设计。
- **但缺口目前没有宿主**:std.fs 无长期句柄,std.net 无连接句柄,线程句柄已是 Join;现有代码没有可被 `own` 改造而不破坏兼容的目标。
- **因此本波次裁决为推迟**(§2.4),并把「若要做」的设计写完整,避免将来临时拍脑袋。

---

## 2. 目标、非目标与裁决

### 2.1 目标(仅当维护者批准「做」时)

1. 为**一种**明确需要显式生命周期的标准库句柄(候选:`std.fs.File` 的流式读/写)建立「所有权恰好消耗一次」的静态合同;每条**正常完成路径**要么 `close`,要么 `detach`,要么把所有权交还调用方/返回。
2. 在不改变既有程序接受集、不新增关键字/效果名/既有 API 行为的前提下交付;新类型与新函数全部 additive。
3. `detach` 是唯一被认可的泄漏;不提供 RAII/defer/析构函数/隐式关闭。
4. 与效果门禁(fs 授权)、资源门禁(`--max-alloc`/`--max-ms`)、污点系统、值语义(不可拷贝的例外)有显式且可测试的交互。
5. 三/四引擎合同如实登记:tree/VM 一致;wasm 资格面明确;C 后端要么支持要么具名拒绝;AOT 要么支持要么不静默降级。

### 2.2 非目标(本 ADR 明确不做)

| 不做 | 理由 / 去向 |
|---|---|
| `defer`/RAII/析构/自动 close | 与「显式」及 §23.4 一致;Pomar 也明确不做。除 panic 终止外没有隐式清理路径;panic 也不执行 close。 |
| 借用检查器/生命周期标注/`*T` 用户借用 | 非目标;Ming 的值语义路线不引入借用检查器(`plan.md:1918`)。§3.2 的「非消耗内建操作」只限标准库资源操作,不是语言借用。 |
| 调用点强制 `own x`/`set`/`&mut` 标记语法 | `plan.md:1917`、§23.4 已裁决不采纳;`own` 若存在只能是类型属性,不做调用点关键字(本 ADR 更进一步:连类型关键字也不加,见 §3.1)。 |
| 新增语言关键字 `own`(硬或软) | `own` 当前是合法标识符(实测 §1.5 #1、`src/lexer.js:7–19`/`:33–39`);新增关键字会破坏 P1。 |
| 新增效果名(如 `own`/`resource`) | 稳定性契约 P2:效果名集合是承诺面(`docs/stability-contract.md:45–49`);本设计复用 `fs`。 |
| 用户自定义 `own struct`/`own enum`/泛型 `own T`/`[own T]` | 泛型能力扩张;非目标;也会把容器携带 own 的复杂度引入。 |
| `Vec[own File]`/`Map[..., own File]`/元组/结构体字段/用户枚举载荷/闭包捕获/跨任务携带 | 与值语义及 M3034 先例一致;**唯一例外是 `Option`/`Result` 载荷**(§3.2,错误通道需要)。 |
| 修改 `Join` 为「必须消耗」 | 破坏 P1 既有程序;见 §3.5、§5.3。 |
| 新建 `std.fs.open/read/close` 等 API 或 `std.net.Conn` | 本 ADR 只固定机制;具体 std API 需自己的 API ADR/需求证据(§2.4、§8 Q2/Q3)。 |
| C 后端运行时 / wasm 支持 | 见 §4.2:wasm 由效果闸天然排除;C 需独立 C 运行时与授权表设计,不在本提案。 |
| 新增运行时 M4 码 / 改 M4026 / 改 M3054 | 不新增 M4;双 close/已关后使用返回 `Result` 的 `Err` 作防御;授权拒绝复用 M3054;M4026 维持宿主 Future 专用。 |
| 运行时 fd 计数配额 / `--max-fds` | 不在 B4;`--max-alloc` 管的是配额单位,不是 fd 数。 |

### 2.3 裁决选项

| 选项 | 内容 | 成本/风险 | 判定 |
|---|---|---|---|
| **A 做(完整)** | 现在同时新增 `std.fs.File` API + `own` 语义 + 路径敏感检查 + 运行时 + 测试 | 高:跨 checker/std/runtime/artifact/docs;无现有句柄需求;需要解决 §8 的 Q2–Q13 | ❌ 本波次不做 |
| **B 推迟(Defer)** | 接受本 ADR 的语义与边界;不写代码;等触发条件 | 低;风险是将来若出现临时句柄 API 无合同——用 §2.4 的触发器与 §5.3 的纪律兜底 | ✅ **建议** |
| **C 不做(永久)** | 明确永久不提供通用 own 句柄;所有句柄都按 Join 式「存储禁入 + 运行时错误」处理 | 排除将来流式文件/连接的安全 close 保证;与 §23.3 的「急迫性中」判断冲突 | ❌ 不建议(留未来) |
| **D 仅语言、无 API** | 只做线性检查机制,不暴露任何 std 句柄 | 无用户价值、无法验收;且无法验证真实运行时交互 | ❌ 否 |

### 2.4 裁决与触发条件

**裁决:选项 B(推迟)。** 本 ADR 不实现任何代码;`plan.md` 的 B4 行在本 ADR 通过后可标注「ADR 落盘,实现推迟,等待触发」。重新打开(转为 A)需要**同时**满足:

1. **具体需求证据**:至少一项标准库/用户场景需要**长生命周期**句柄且 `read_bytes_range` 类分段一次性 API 不够(例如真正的流式文件读写、随机 seek、长连接 `Conn`);记录最小用例与现有替代方案的缺口。
2. **API 范围获独立批准**:针对该句柄的 std API ADR/设计接受「构造返回 `Result[File, str]`、操作借用、`close`/`detach` 显式消耗、类型获取路径(`fs.File` 或等价)」。
3. **维护者对 §8 的关键裁决定案**:至少 Q3(API 形态)、Q4(Option/Result 例外)、Q5(`own` 表示法)、Q7(P7 值语义例外)、Q9(fs 授权策略)、Q10(C/AOT 边界)。
4. **验收资源就绪**:能承担 §6 的路径敏感检查、负例/正例、tree/VM 差分、AOT/引擎边界测试与独立审查。

**为什么不「先做一个句柄 API,之后再补线性」**:若先暴露无静态保证的 close API,会复制 Join 的缺口(可忘 close、可别名),并且一旦用户代码/文档/产物依赖该 API,再收紧为「必须 close」就是破坏性变更(stability-contract §4)。正确顺序是:**需求 → API 设计 → 同一版本内交付线性合同与实现**;至少也是「先定合同,后发布 API」。

---

## 3. 语言面设计(候选并裁决;仅当批准「做」时生效)

### 3.1 `own` 的语法/类型系统表示:三候选与裁决

| 候选 | 形态 | 优点 | 缺点 | 判定 |
|---|---|---|---|---|
| **A** | 新增 `own T` 类型前缀 + 用户可 `own struct`/`own enum`(Pomar 式) | 与 Pomar 最接近;可 grep | 新语法/上下文解析;`own` 关键字破坏 P1;若允许容器/泛型携带 own,线性性递归到所有构造器,需要借用/生命周期配套;与 §23.4 的「不照搬 `own` 标记」冲突 | ❌ |
| **B** | **不透明资源类型本身是线性的**:不透明 std 类型如 `fs.File` 是线性类型;无 `own` 关键字;**线性性经 `Option`/`Result` 递归传播**;其它容器/字段/泛型禁止承载 | 零新语法;`own` 继续作标识符;把线性放在类型里,与 Join/Slice 的「类型/检查点」先例一致;用户只写 `fs.File`;标准库类型解析扩展集中在一处 | 需要显式禁止容器/泛型携带;用户函数不能声明借用,只能消耗或返回;类型名需解决 std 类型出口 | ✅ **采用** |
| **C** | 只在**类型位置**引入上下文关键字 `own`(如 `f: own fs.File`),调用点不写 | 可 grep;不破坏 `let own` 这种值位置 | 仍新增类型语法与 parser/fmt/doc/LSP 改动;对语义无增量;两套写法易漂移;需要维护「值位置 own」与「类型位置 own」的歧义 | ❌(可作未来 fallback,若维护者坚持 grep 可见性) |

**裁决 B 的细节**:

- 资源类型以**不透明标准库类型**表示;用户可见写法是 `use std.fs;` 后的 `fs.File`(或未来 `use std.net; net.Conn`)。**不注册全局 `File`/`Conn` 名**——实测用户可合法声明 `struct File`(§1.5 #8),全局名会与用户类型冲突。
- 类型解析现状:`fs.File` 的两段类型路径已被解析器接受,但检查器在 `imp.std` 分支报「标准库模块不含类型」(§1.5 #6、`src/checker.js:1206–1209`)。因此只需扩展 std 类型出口;不需要新增语法。完整写法 `std.fs.File` 目前不是类型路径(检查器明确把 `std` 当非类型命名空间,`src/checker.js:1206`),本提案要求文档用 `use std.fs; fs.File`;若实现期要支持全限定 `std.fs.File`,需另做类型路径扩展与测试(§8 Q3)。
- 内部类型表示(建议):`{ k:'opaque', name:'std.fs.File', linear:true }`;`typeStr` 渲染为 `fs.File`(对 `ming doc`/`api`/LSP);解析器/格式化器无需知道 `own`。线性谓词 `typeContainsLinear(t)` **递归扫描所有类型构造器**,以便发现嵌套在线性载荷里的禁止位置;但只有 `opt`/`res` 是**允许承载**线性的包装:`Vec/Map/tuple/struct/enum/fn` 的位置上出现线性即 M3060。
- 可选扩展留到未来:若将来有多种资源且需要泛型容器/借用,再评估 `own T` 或 `[own T]`;本 ADR 不预支。

### 3.2 不变量与语义约定

**核心不变量**:在线性资源类型上,所有权在**每条正常完成路径**上**恰好被消耗一次**;不存在隐式 drop/close;不存在两个可同时使用的所有者。

- **线性类型**:`fs.File`(以及将来其它不透明资源类型)是线性类型;`Option[L]`/`Result[L,E]`/`Result[T,L]` 若含线性载荷,则整体是线性类型(递归)。线性类型不能被重复、丢弃。
- **值语义例外**:线性值是**身份值/只可移动(move-only)**,不参与深拷贝:
  - `deepCopy` 对资源值返回同一对象(身份),与当前 `handle`、`hostfuture` 的既有做法一致(`src/interp.js:88–162`,尤其 `:91`、`:155–159`)。**值语义承诺对所有非资源值继续成立**;资源句柄是显式的、受类型约束的例外(与 Slice 视图、hostfuture 一样需文档化)。
  - 因此 `let g = f` 对线性资源是**移动**(所有权转给 `g`),不是复制;`f` 之后不可再用。函数实参/返回/`match` 绑定同理:转移所有权。
  - **保护的源头是静态检查**,不是 `deepCopy`:若线性检查有漏,`deepCopy` 返回身份会让两个名字共享同一句柄;运行时状态机能防双 close/已关后使用,但不能消除 fd 泄漏(§4.1)。测试必须覆盖负例,不能只测正例。
- **消耗(consume)**:`close(f)`、`detach(f)`、把 `f` 作为**耗资源的参数**传给用户函数、把 `f` 返回、把 `f` 存入 `Ok(f)`/`Some(f)`(产生线性包装)、绑定转移(`let g = f`)都算消耗/转移(具体哪一类由签名决定)。消耗后原名字不可用。
- **非消耗操作(borrow-like)**:标准库资源操作(如 `read(f, n)`、`write(f, data)`、未来的 `seek`)把句柄形参声明为**非消耗**;调用后当前绑定仍持有所有权。**只有标准库资源 API 能声明非消耗句柄参数;用户函数不能**。这不是借用检查器:没有引用类型、没有生命周期;句柄始终只有一个变量所有者;不存在可存储的别名。
- **丢弃**:`let _ = f` 是隐式丢弃,禁止(M3061);`let _ = open_read(p)` 丢弃的是含资源的线性 `Result` 包装(Ok 路径会带出句柄、Err 路径被静默忽略,同样 M3061,不能靠 `let _` 吞掉错误路径);只有 `let _ = close(f)` 这类右侧为非线性的写法合法(§3.3)。`detach(f)` 是**唯一**被认可的故意泄漏;它消耗 `f` 并明确放弃关闭。
- **panic**:语言级 panic 终止进程(exit 101,`docs/stability-contract.md:77`;`try/catch` 是保留字未实现,`src/lexer.js:36`),不是可继续的异常路径。**panic 路径豁免 close 义务**(否则算术溢出/越界等隐式 panic 会使任何持有句柄的代码不可检查);OS 资源由进程终止释放。这是「不做 defer/RAII」的直接后果,必须在文档中写明。
- **错误路径**:以 `Result` 表示的普通错误**不豁免**;必须在每个错误分支上显式 close/detach/转移(或在返回前关闭)。`?` 是普通早退,不是 panic,见下。

### 3.3 线性检查规则(路径完整性与使用恰好一次)

实现上需要在类型检查阶段跟踪「当前活着的线性绑定 + 已消耗状态」;`checkBlock` 的顺序语句循环与函数体块类型检查目前没有线性状态(`src/checker.js:2579–2659`、`:2082–2148`),新增分析需在 `checkBlock`/`checkStmt`/`checkIf`/`checkMatch`/`checkExpr` 的相应节点上维护路径状态(或增加只依赖已标注类型的独立线性 pass)。以下是**合同层规则**(实现细节见 §6 T2):

| 位置/形态 | 规则 | 违反诊断(候选) |
|---|---|---|
| **函数入口/出口** | 线性形参进入时活;函数每条**正常返回**路径必须消耗它(或把它作为返回值转移)。函数返回类型为线性时,必须在每条正常路径产生一个线性值(不能隐式丢弃)。`main` 返回 unit,故 `main` 内线性值必须消耗完。 | M3061(未消耗) |
| **`return`** | `return f` 把 `f` 转移给调用方(返回类型须匹配);若 `return` 时还有**其他**活线性值 → 未消耗。`return Result[File,str]` 等线性包装同样按返回值转移。 | M3061 |
| **`if` / `match`** | 每个分支独立分析;分支结束时,对每个进入分支前已活的线性变量,要么**所有分支都消耗**,要么**所有分支都保留**;不允许「一支消耗、另一支保留」(之后的使用/退出无法安全判定)。分支内新产生的线性值必须在该分支正常结束前消耗/返回。**没有 `else` 的 `if`**:false 路径同样参与合并,因此在 then 里 close 而 else 不 close → 错。 | M3061;分支不一致的错报位置建议在 `if`/`match` 起点或 `let` 处 |
| **模式 `_`/不绑定** | 解构 `Result[File,str]`/`Option[File]` 时,线性载荷必须被**绑定**(如 `Ok(f)`);`Ok(_)`/`Some(_)` 等忽略线性载荷的形态 → M3061,即使该分支随后 `panic`。**这是有意的更严策略**:显式 `_` 丢弃不等同于 panic 终止——防止未来把该分支的 `panic` 改成 `return`/其它非终止路径时静默泄漏,且规则简单(不依赖"该分支恰好会 panic"的判断)。要终止就绑定 `Ok(f)` 后 `panic`(活值在 panic 路径豁免),或先 close/detach;非线性的另一侧(E)可 `_`。 | M3061 |
| **`?` 早退** | `?` 在 `None`/`Err` 时立即 return,不是 panic。**若 `?` 点仍有任何活的线性值 → M3061**(早退会泄漏它们)。此外,若 `?` 所在 `Option`/`Result` 的**提前返回分支**携带线性载荷(如 `Result[str, File]`),也要么显式 `match`,要么先转为不携带线性的错误类型;v1 保守禁止这种 `?`。**合法**(在返回类型匹配的函数里):`let f = std.fs.open_read(p)?;`——此时无其它活线性值,`Err` 载荷为 `str`(无线性),`Ok` 载荷 `File` 成为新绑定。 | M3061 |
| **`while` / `loop` / `for`** | 循环可能 0 次/多次。规则:(a) 进入循环前已活的线性值**不得**在循环内被消耗(只能被非消耗操作使用),(b) 循环体内新产生的线性值必须在**每次迭代**的正常结束、`continue`、`break` 路径上被消耗/转移。`for` 迭代器元素若含线性则该容器本身已被禁(§3.2);因此 `for` 一般不带线性值。 | M3061(循环内未消耗/外层被搬移) |
| **`break` / `continue`** | 视作当前迭代的提前结束:迭代内产生的线性值必须已消耗/转移;外层活线性值不得被消耗。 | M3061 |
| **`let` / 赋值** | `let f = ...` 产生新线性绑定;`let g = f` 是移动,`f` 变「已消耗」;若之后使用 `f` → M3062。给已活线性变量重新赋值前,旧值必须已消耗,否则 M3061;赋值 `f = new` 是移动/替换。`let _ = f` 禁用(§3.2)。 | M3062 / M3061 |
| **表达式语句 / 返回值被丢弃** | 线性值或线性包装**作为无绑定表达式语句/被丢弃的块尾/被丢弃的函数返回值** → M3061。例:`open_read(p);`(丢弃 `Result[fs.File, str]`)、`make_file();`(函数返回 `Result[fs.File, str]` 却不用)、`match open_read(p) { Ok(_) => ... }`(模式 `_` 丢弃载荷,见上一行)。必须绑定并消费、`return` 转移,或 `close`/`detach`;不能以"调用一下、结果不要"绕过。 | M3061 |
| **闭包/lambda** | 线性值不能被闭包捕获;lambda 的参数/返回类型不能是线性类型(闭包可能被调用 0 次/多次;调用点不在静态路径上)。闭包体内使用外层线性值 → M3060(捕获)或 M3062。 | M3060 |
| **结构体/枚举/元组/`Vec`/`Map`/泛型** | 不能声明/构造/存储含线性类型的字段、元素、载荷、泛型实参;不能把线性值放进这些容器;不能把这些容器作为承载线性的类型别名。`Result`/`Option` 是唯一例外(§3.2)。 | M3060 |
| **函数实参** | 传参给**消耗型**形参 → 转移(调用后原变量不可用);传给**非消耗**的 std 资源形参 → 原变量仍活(仅内建可声明);传给普通函数但形参类型含线性 → 消耗(用户函数一律消耗)。传值给非接收线性类型的形参 → 类型错误 `M3002`(或 M3060,若属于禁止位置)。 | M3062/M3002/M3060 |
| **函数值 / 高阶函数 / spawn 目标** | 用户函数**可以**声明线性形参/返回类型并**直接调用**(如 `helper(f)`、`return f`):直接调用点可做路径检查。但含线性类型的函数类型不能作为值:`let g = helper`、把 `helper` 作 HOF 实参、存入/返回 `fn` 值、作 `spawn`/`spawn_all` 目标 → M3060。理由:间接调用/重放/0 次调用无法按静态路径检查。 | M3060 |
| **`spawn` / `spawn_all` / host / extern / async / trait·impl 方法** | 线性值不能作为 `spawn`/`spawn_all` 参数或返回(与 M3034 的 spawn 规则一致;wire 无法表达)。`extern fn`/`host fn`/`async fn` 的签名不接收线性类型(FFI/宿主 wire/挂起点先不做);`trait`/`impl` 方法签名也不接收线性类型(v1 保守,避免方法分发与拷贝点)。在 `async fn` 中或跨 `await` 不使用线性值。 | M3060 |
| **`detach`** | `detach(f)` 显式消耗并放弃关闭;之后 `f` 不可用;不当作「未消耗」。 | — |
| **`panic` / 隐式 panic** | 终止路径,豁免 close 义务(§3.2);但显式 `Ok(_)` 丢弃线性载荷不受此豁免。 | — |
| **`test` 块 / `eval` / REPL** | `test` 块按函数规则检查(测试有全部效果)。`std.eval` 内层按其自己的检查管线执行;线性资源不跨 eval 边界。REPL 的顶层绑定生命周期未设计,v1 不承诺在 REPL 里保留未关闭的句柄(§4.5)。 | M3061/M3060;文档边界 |

**`let _` 的两种形态(差别)**:`let _ = f` 丢弃的是**裸资源句柄**;`let _ = open_read(p)` 丢弃的是**含资源的线性 `Result` 包装**(Ok 路径会带出句柄、Err 路径被静默忽略)。两者都 → M3061,但前者是直接丢弃句柄,后者还必须先 `match` 或 `?` 处理错误通道;只有 RHS 不含线性类型时(如 `let _ = close(f)`,close 已消耗 f 且结果是 `Result[bool,str]`)才合法。`open_read(p);`(表达式语句)与 `match open_read(p) { Ok(_) => ... }`(模式 `_`)同样是丢弃线性值/包装,一律 M3061;若调用者不关心读到的数据,也必须绑定 `f` 并在每条正常路径上 close/detach 或返回。

**「路径穷尽」的口径**:指**正常完成路径**(到达函数退出/调用方的那条路径)。`panic`、无限 `loop`(无正常退出)视为终止路径,不要求在终止前 close(但终止前的显式丢弃仍按上表)。这与 `checkBlock` 对 `return`/`stmtTerminates` 的既有处理一致(`src/checker.js:2655–2657` 有「块是否必然终止」判断;具体线性分析实现还需覆盖 panic/隐式终止,见 §6 T2)。

**分支合并的简单规则**:不要把「可能已消耗」状态带入合并;所有**能正常到达合并点**的分支必须给出相同的消费结论。这样 `if cond { close(f); } else { close(f); }` 合法,而只关一支 → 在 `if` 处报 M3061(错误信息应指明「另一分支未 close」),从而避免后续使用产生歧义。`return`/`panic` 终止的分支不贡献合并状态;若一支终止、另一支正常到达,则合并后的状态就是正常分支的状态(例如另一支已 close,则合并后 `f` 已消耗,不可再用)。实现时以「终止分支不贡献 merge 状态」为准。

### 3.4 构造/操作/关闭 API 形态:候选与裁决

| 候选 | 形态 | 评价 | 裁决 |
|---|---|---|---|
| **A 免费函数** | `std.fs.open_read(path) -> Result[fs.File, str]`;`std.fs.read(f, len)`/`std.fs.write(f, bytes)` 非消耗;`std.fs.close(f)`/`std.fs.detach(f)` 消耗 | 与各 std 模块全部免费函数的既有风格一致(`src/checker.js:519–742`);不需要给不透明类型加方法分派;只需在 `STD_MODULES` 里给读/写函数加「非消耗形参」元数据 | ✅ **采用(v1)** |
| **B 方法** | `f.read(n)`/`f.write(b)`/`f.close()`/`f.detach()` | 接收者借用更自然;但需要新增 std 不透明类型的方法表、checker 方法分派、运行时方法分派;当前 std 无类型方法先例 | ❌ 留作未来糖;若采用必须另补方法解析与测试 |
| **C 构造器/静态方法** | `fs.File.open(path)` | 标准库无类型命名空间/静态方法先例;类型命名空间扩展(§3.1)叠加方法,成本更高 | ❌ |
| **D 调用点 `own` 标记** | `close(own f)`/`detach(own f)`(Pomar 式) | 与 §23.4 冲突;需要新语法/关键字,破坏 `own` 标识符;对已由类型决定的语义无增量 | ❌ |

**类型与 API 的候选形态**(示例;最终名字/模式由 std API ADR 定,这里只固定「生命周期形态」):

```ming
use std.fs;

fn main() with io, fs {
    let f = match std.fs.open_read("data.bin") {
        Ok(f) => f,
        Err(e) => { print("open: " + e); return; }
    };

    // read 非消耗:调用后 f 仍归本函数
    match std.fs.read(f, 64) {
        Ok(chunk) => { print(str(chunk.len())); }
        Err(e) => { print("read: " + e); }
    }

    // close 消耗 f:之后 f 不可再用
    match std.fs.close(f) {
        Ok(_) => {}
        Err(e) => { print("close: " + e); }
    }
}
```

- **签名硬约束**(名字/模式可变,以下生命周期不可变):
  - 构造(如 `open_read`/`open_write`/`open_append`,或带模式参数的单函数)返回 `Result[fs.File, str]`;失败路径不产生句柄。
  - 读/写/seek 类操作把句柄形参声明为**非消耗**;读返回 `Result[Untrusted[Vec[u8]], str]`(文本时为 `Untrusted[str]`)等外部输入源类型,写的数据位沿用 `write_bytes` 的**出向透传**位(污值可写,路径/目的地保持净槽),与 `GUIDE.md:1275–1277`、`:1307` 的污点口径一致。
  - `close(f)` 返回 `Result[bool, str]`(或 `Result[(), str]`);**无论 Ok/Err 都消耗 `f`**;之后 `f` 不可用。
  - `detach(f)` 返回 `()`;消耗 `f`,不关闭底层句柄;这是唯一被认可的泄漏。
  - 所有操作都要求 `fs` 效果(调用链须声明 `with fs`;不改效果名集合)。
- **类型拼写**:文档/示例用 `use std.fs;` + `fs.File`;**不**把 `File` 注册成全局类型(§1.5 #8)。`std.fs.File` 全限定写法若需要,另做类型解析扩展(§8 Q3)。
- **`Option`/`Result` 的例外为何必须**:Ming 没有 null/异常/输出参数;`Result` 是 fallible 构造的唯一错误通道。若连 `Result[File,str]` 都禁止,`open` 只能 `panic` 或根本没有 API。线性包装的**安全性**来自本 ADR 的「必须消耗」检查,而不是 Join 那种「仅存储禁入」;所以能让 `Result[File,str]` 合法,但仍然禁止 `Vec`/`Map`/元组/结构体/枚举/闭包/泛型承载。这是对 Join 先例(M3034 连 `Option`/`Result` 都禁)的一处明确偏离,理由与代价见 §5.3。
- **不做「构造器语法」**:没有字面量/`File(...)` 构造器;只能由受信任的 std 函数创建。`File` 不能 `as` 转换,不能 `Eq`/`Compare`(句柄身份不应有值相等),不能 JSON 序列化/插值(§4.3/§5.4 的检查接入点)。

### 3.5 与现有 `Join` 线性口径的统一程度(裁决:统一机制,不统一强度)

- **统一**:
  - 运行时句柄都是「身份值、`deepCopy` 不复制、不能被 wire 序列化」;
  - 存储/逃逸禁入的检查框架共用(对 `Join` 继续发射 M3034;对新资源发射 M3060,错误文案各自准确);
  - 新的资源值不复用 `Join` 的 `handle` 运行时标签(建议 `resource`),避免改变 Join 的显示(`<join#id>`)/`syncJoin` 类型判断(`src/interp.js:89–92`、`:172–193`、`:4235`)。
- **不统一(由于兼容性)**:
  - `Join` 保持「仅存储禁入 + scoped 自动 join + 运行时双消费 Err」的 M3034 口径;**不**升级为「必须消耗」,否则已接受的「不 join 的 Join 绑定」会从 exit 0 变为编译错误(P1 破坏;§5.3)。
  - 新资源类型走「必须消耗」的严格线性档(§3.2/§3.3),诊断用新码 M3060–M3062,不改写 M3034 的语义(`docs/stability-contract.md` P4)。
- **若未来要统一**:只能在 major / §4 弃用流程中评估把 Join 升级到严格档;本 ADR 不启动。可以在文档中把现状称为「**两档线性**:M3034 存储禁入档(Join)/ 严格所有权档(未来资源)」,避免读者误以为 Join 已保证每条路径 join。

### 3.6 诊断码、错误类型与退出码

**需要新码**:M3034 已发布且为 Join 专用(`src/diag.js:58`、`docs/diagnostics.md:82`);M3001/M3002 只能表达类型不匹配,无法表达「路径未消耗/已消耗后再用/禁止承载」。按 P4,已发布码不改名、不复用(`docs/stability-contract.md:57–61`),新增码走空号段。

**空号段核实(本工作树)**:M3xxx 目前用到 M3059(`src/diag.js:73–81`,M3058/M3059 为 async 码);**M3035–M3039、M3060 及以后未被 `src/diag.js` / `docs/diagnostics.md` 命中**(`rg` 实测);M4xxx 用到 M4026(`src/diag.js:148`),M4027+ 空;W3xxx 用到 W3105,W3106+ 空。

**候选码(仅在批准实现时三处登记:`src/diag.js` CODES、`docs/diagnostics.md`、测试)**:

| 候选 | name | 触发 | 建议消息/ hint 要点 |
|---|---|---|---|
| **M3060** | `linear-resource-escapes` | 线性资源被放入禁止位置/容器/字段/元组/枚举载荷/闭包捕获/泛型/`spawn`/`host`/`extern`/`async`/trait 方法签名等 | 「线性资源不能{位置}:句柄必须在当前函数内沿所有权转移,不能存入容器/字段、被闭包捕获或跨任务/宿主边界」;hint 指向:用 `let` 绑定、显式 `close`/`detach` 或 `return` 交还调用方;不要存入集合/字段。 |
| **M3061** | `linear-resource-unconsumed` | 某条正常路径/函数退出/循环迭代/`?` 早退/`let _`/模式 `_` 处有未消耗线性值;或 `if`/`match` 分支消费结论不一致 | 「线性资源 "{name}" 在{路径}上未被消耗:每条正常路径必须恰好 close 或 detach 一次」;hint:在该路径调用 `std.fs.close(f)` 或显式 `std.fs.detach(f)`;`if`/`match` 每个分支、循环每次迭代、提前返回都要处理;panic 路径除外。 |
| **M3062** | `linear-resource-used-after-consume` | 已 `close`/`detach`/移动/返回后再次使用同一变量 | 「线性资源 "{name}" 已被消耗,不能再使用」;hint:消耗后绑定失效;不要再次 close/read/传参/返回。 |

- 这些码名/消息**尚未注册**;若将来实现时 M3060–M3062 被别的特性占用,取当时尚未发布的下一个空号(不得复用已发布码);三处登记是硬规则(`AGENTS.md:100`)。
- 普通类型错误(把 `File` 当作 `i64`/`str`、`close` 参数类型不对等)沿用 M3002/M3005 等既有码;效果缺失沿用 M3029;fs 路径未授权沿用 **M3054**(运行时,exit 101);外来的 `M4011`/`M4012` 保留。**不新增 M4xxx 运行时码**;句柄状态机对已关闭/已 detached 的再次操作返回 `Result` 的 `Err`(防御;正常应由静态检查拦截)。若维护者要在 main 返回时审计未关闭句柄(类似 M4026),需要新的 M4 码(候选 M4027),本 ADR 不建议(§8 Q8)。
- **退出码**:静态错误(`ming check`/`ming run` 编译前)→ exit 1(既有诊断路径);运行时 fs 授权违反(M3054)→ panic exit 101;配额(M4011/M4012)→ exit 101;文件操作失败为 `Result` 的 `Err`(程序自行处理,可 exit 0;`.unwrap()` 失败按既有 M4006 exit 101);不新增退出码语义。
- **诊断位置**:M3061 建议指向未消耗绑定的 `let`/形参声明(或 `if`/`match` 的分支点,并带注记指出另一分支);M3062 指向使用点;M3060 指向禁止位置/构造点。`--json` 沿用既有对象 shape(additive 不需要新字段)。

---

## 4. 运行时与多引擎合同(若实施)

### 4.1 运行时表示、值语义与 `deepCopy`

- 新值标签建议 `t:'resource'`(不复用 Join 的 `t:'handle'`),字段至少:`kind:'fs.File'`、`id`、`path`(打开时的原始路径,用于授权复核)、`state:'open'|'closed'|'detached'`、底层 Node fd/句柄。`displayStr`/`debugStr` 可显示 `<file#id>`(不暴露内容;路径是否显示由实现/测试决定,不得改变 Join 的输出)。
- `deepCopy` 对 `resource` **返回同一对象**(身份),与 `handle`/`hostfuture` 同款(`src/interp.js:91`、`:155–159`)。如果复制一份 fd 对象,会制造两个可分别 close 的所有者——正是本 ADR 要禁止的。`deepCopy` 本身的身份行为不是所有权保证(§3.2);静态检查是主保证。
- **禁止通道**:`Vec`/`Map`/tuple/struct/enum/closure 若在运行时收到 resource 值(只有检查器漏洞才可达),`deepCopy` 仍按身份复制包装对象;但 `spawn` 的 wire 序列化必须显式拒绝 resource(检查器 M3060 先行;运行时失败应是内部错误/具名错误,而非静默编造句柄)。`vToWire`/`wireToV` 不得把句柄写成可跨任务/宿主/字节码池的普通值。
- **状态机(防御)**:
  - `open` 成功 → `open`;`close` 无论底层成功/失败 → `closed`(尝试即消耗,不允许重试同一句柄);`detach` → `detached`(不调用底层 close);
  - 对 `closed`/`detached` 的 `read`/`write`/`seek`/再次 `close` → 返回 `Err("file: 句柄已关闭/已分离")`(不 panic、不关闭别的 fd);`detach` 对已消耗句柄→静态应先拦截,运行时作无操作/Err;
  - 读/写前若 `path` 授权复核失败 → **M3054** panic(exit 101),与既有 fs 门同族;`close`/`detach` 不做路径读写授权(见 §4.3)。
- **Node 层**:`open` 使用 `fs.openSync` 等同步 API 获取 fd;只支持普通文件(或明确列入的 mode),对 FIFO/目录等拒绝/返回 Err(避免不可中断阻塞;与 `read_bytes_range` 的「仅大小可 stat 的普通文件」口径一致,`GUIDE.md:949`)。读取用 `readSync`/写入用 `writeSync`,每次读取按实际字节计入配额(§4.4)。`close` 调 `closeSync`;错误作为 `Err` 返回。`detach` 不调 `closeSync`。
- **`--max-alloc` 计费**:读操作把实际读入的字节数(或字符数,若文本模式)在返回前 `chargeAllocBytes(n, span)`,与 `fs.read_bytes_range` 计费口径一致(`src/interp.js:3321`);`write` 的实参内容已在值创建时计费,不重复计;`open`/`close`/`detach` 不计费。`n<=0` 不计。`--max-alloc` 不统计打开的 fd 数;fd 纪律由线性检查负责。

### 4.2 引擎矩阵

| 面 | 结论(若实施) | 证据/说明 |
|---|---|---|
| **tree** | 支持(真实执行) | tree 与 VM 共用 `Interp.callStd` 的 std 分派(`src/interp.js:3177–3182`);资源运行时实现优先放在基类 `Interp`,tree 自动获得;需测试 tree 与 VM 逐字一致。 |
| **VM(`--no-wasm`)** | 支持 | 同上;VM 字节码的 std 调用走 `this.callStd`(`src/vm.js:1504`、`:1856`)。`compiler.js` 无需为资源值新增 opcode(构造/操作都是 std 调用);但需验证 VM 的拷贝点不制造别名(检查器 M3060 先拦)。 |
| **VM+wasm(默认)** | 资源操作由 VM 解释执行;纯 helper 仍可能由 wasm 加速 | wasm 资格分析按 `sig.effects` 过滤:wasm 路径不传 `fsEffects`,带 fs 效果的函数永不 eligible(`src/wasm.js:573–585`,注释 `:577–578`)。资源操作都要求 fs 效果,故不会进 wasm;同程序的纯函数 helper 仍可 eligible。不得把「程序含 File」误读为「整个程序必须 strict 失败」;按既有三态(`none`/`ok`/`fallback`)测试。 |
| **wasm 独立执行** | **不支持,且现有闸已拒绝** | 新 API 不新增 wasm 导入/发射;`fs` 效果函数今天即 never eligible(`src/wasm.js` 同上)。`--strict-wasm` 下若 `eligible=0` 则为既有 `none` 行为;若存在 eligible helper 必须照常通过(`docs/stability-contract.md` N2 不承诺资格覆盖)。 |
| **C 后端(`ming cc`)** | **v1 不支持:发射期具名拒绝,不静默错译** | 注意:**不能说「fs 类永远不能 C」**——现有 `fs` 的 16 个一次性内建已被 C 后端真实发射(`src/cbackend.js:72–98`、`:2154`;`docs/plan.md` ADR-023/024)。新的 `File` 句柄需要新的 C 运行时/授权表/生命周期,不在本提案;应由 `FS_SIGS`/类型转换之外显式拒绝,走既有 `C1 不支持该程序形态:` 口径(`src/cbackend.js:1410`、`:2123–2135`、`:2367`)。测试必须锁定「拒绝且 exit 1,不产 C 产物」,而不是崩溃或错误编译。 |
| **AOT(`ming build`)** | **必须显式裁决:支持或具名拒绝/回退,不得半成品** | AOT 的 `typeToWire` 目前枚举类型 kind(`src/artifact.js:65–81`),`sigToWire` 写函数签名(`:130–161`),`ARTIFACT_VERSION=3` 并支持 2..3 区间(`:18`、`:361`);新增 `opaque/linear` 类型要么加 wire 分支并做版本/区间接受(P6),要么对含资源签名的程序走既有的源码回退/具名拒绝。现有 fs 程序与 AOT 的关系不在本 ADR 的实测范围内,不能假设「含 File 就永远不能 build」或相反;应加 AOT 往返与旧产物兼容测试。 |

### 4.3 效果门禁与 fs 路径授权

- **效果**:句柄的构造与每个操作都要求 **fs** 效果(调用链必须声明 `with fs`);不新增效果名,不改现有效果名集合(当前 `KNOWN_EFFECTS` 16 项见 `src/checker.js:382`;P2 的效果名承诺面不因本 ADR 改变)。因此 `close`/`detach` 也要求 fs(持有资源即已声明能力)。无门禁代码无法在类型层获得/操作 `fs.File`。**注**:`docs/stability-contract.md` P2 正文记 13 个效果名,源码 `KNOWN_EFFECTS` 现为 16 个(`exec`/`async`/`host` 已随版本加入);契约文档计数滞后,本 ADR 以源码 16 项为准,建议同步修订契约文档(本 ADR 不改契约)。
- **授权模型(关键)**:
  - 现状:运行时 fs 门禁是 `Interp.fsGate`,在 `callStd` 入口按 `FS_PATH_ARGS` 取字符串路径参数(未知 fs 函数默认检查第 0 参 fail-closed),与当前帧活跃的 `fsAuth` 模式集匹配;失败 → M3054 panic(`src/interp.js:1230–1236`、`:3097–3111`、`:3177–3182`)。裸 `fs` 帧的 `fsAuth` 为 `null`,短路放行。
  - **句柄操作没有路径实参**:`read(f, n)`/`write(f, data)` 的首参是句柄,不是字符串;若沿用 `FS_PATH_ARGS` 的「按字符串参数取路径」会静默跳过门禁(路径检查失效)。因此句柄必须携带打开时的 `path`;对**读/写/seek 等访问操作**,在 `fsAuth !== null` 时用同一 `fsPatternMatch` 重新检查 `handle.path` 是否在**当前帧**活跃授权集内,不在则 M3054 panic。这样,一个在 `fs("/data/")` 帧打开的句柄被传入 `fs("/other/")` 帧时,该帧的访问操作不能读 `/data/...`,句柄不能凭空扩大授权;**裸 `fs` 帧本身仍是既有的无界授权语义(不受此检查)**。
  - `open` 本身仍按路径参数走既有门禁;`close`/`detach` **不做路径匹配**(释放持有的资源不应被授权策略阻断;否则无法清理),但仍要求 fs 效果。此点建议维护者确认(§8 Q9)。
  - 静态面:用户函数间的 `fs` 参数包含检查仍走 `checkFsParamContainment`(M3055,`src/checker.js:2438–2457`);std 内建不被静态检查,由运行时 M3054 兑现(注释 `src/checker.js:2436–2437`)。新增 std.fs 函数应沿用同一设计;`fs` 路径参数(open 的 path)继续是污点 sink——污值路径需先 `sanitize_path`/`sanitize_cli_path`(M3049;`GUIDE.md:1275–1305`),读结果按 `Untrusted[...]` 输出源标污,写数据位保持出向透传位(`GUIDE.md:1307`)。**这与现有 fs 的污点口径一致,不是新政策。**
- **与 taint 交互**:句柄本身不是 `Untrusted` 载体;`read` 返回 `Untrusted[Vec[u8]]`/`Untrusted[str]` 维持现有来源;`write` 的数据位接受污值(合法出向)但路径/目标保持净槽。`File` 不能经 `print`/插值/debug 输出为文本(更不允许把路径/内容泄漏到文本);`json.stringify` 对含线性类型应拒绝(M3033,待实现时接入 `checkJsonCompatible`)。这些是 T1/T3 的接入点。

### 4.4 资源门禁(`--max-alloc` / `--max-ms` / `--max-steps`)

- **`--max-alloc`**:新读 API 按**实际读入量**在返回前计费(同 `read_bytes_range` 的 `chargeAllocBytes(bytes.length, span)`,`src/interp.js:3321`);`read_file`/`read_bytes` 已有台账(`:3241`、`:3261`)。配额规则、单位(配额单位,非字节/RSS)与跨引擎已知分歧不变(ADR-034;`GUIDE.md:1500`)。
- **`--max-ms`**:现有钳制面是阻塞内建 `sleep/join/exec/http`(`GUIDE.md:1500`);fs 的内建本身不在钳制列表,当前登记了 stdin/RegExp 不可抢占边界。新 File 操作不应宣称可抢占;`open`/`read`/`write` 对普通文件的同步 I/O 计入同步执行,`checkTimeQuota` 在步数边界照常检查;**不新增**阻塞等待钳制逻辑(`--max-ms` 行为不改)。若未来要支持 FIFO/管道/网络句柄,需单独裁决不可中断边界。
- **`--max-steps`**:无变化;资源操作是 std 调用,不改变步数语义。
- **不新增 fd 配额**:当前没有 `--max-fds`;打开句柄数由线性检查 + 运行时状态机约束;`--max-alloc`/`--max-ms` 都不会因「未关闭 fd 很多」而先报错(诚实边界)。

### 4.5 与 Join / host Future / async / eval / REPL 的边界

- **Join**:独立运行时不变量与诊断(M3034);不把 File 放进 Join 或反之;`spawn` 参数/返回禁止线性资源(M3060,与 M3034 的 spawn 规则一致)。`sync scope` 不成为自动 close 机制;scoped 块不是资源析构器。
- **host Future**:`Future[T]` 的运行期擦除/未消费审计 M4026 不变;host fn 签名不接受线性类型(M3060)。`await` 是潜在挂起点,而 async v1 无真实挂起(`docs/capabilities.md:57`);为避免未来挂起模型引入「跨挂起点线性资源」的语义债,**v1 禁止线性值出现在 `async fn`/跨 `await`**;若未来要做,需单独 ADR 设计挂起期间的资源所有权。
- **`extern fn`/unsafe**:线性类型不进 FFI ABI(需要 C 端资源语义与所有权约定,另立项);`with unsafe` 不能绕过线性检查。
- **`std.eval`**:内层是有独立检查的编译单元(`GUIDE.md:1424`),线性资源不跨 eval 边界;eval 内若使用新 API,按其自身检查管线处理并遵循错误隔离语义;不承诺跨 eval 传递句柄。
- **REPL/库嵌入**:REPL 的顶层绑定生命周期与函数局部不同,本 ADR 不设计「REPL 中保留未关闭句柄」;v1 建议在 REPL 内要求同一输入内关闭/分离,或由 REPL 拒绝顶层线性绑定(实现边界登记、测试)。库嵌入方使用 `Interp` 时,每个 `runMain` 的 main 返回可视为函数退出(静态检查已保证);未设计的 REPL/多入口场景不承诺。
- **宿主 future M4026**:即使程序同时持有 File 与未消费 host future,M4026 仍只审计 hostPendings;File 的未关闭由静态检查拒绝(正常路径)。不在运行时为 File 增加「main 返回时审计」(§8 Q8)。

---

## 5. 迁移、兼容性与工具影响

### 5.1 新 API 是 additive 吗?

**是(按 §3.1 的 B 方案)**,前提是完成 §6 的全部配套:

- **零新语法**:不添加关键字(尤其不改 `own`;实测 `let own = 41` 合法,§1.5 #1)、不添加类型构造器语法、不添加字面量。`fs.File` 是标准库类型出口的新增,不是新语法。
- **零新效果名**:复用 `fs`;不改现有 `KNOWN_EFFECTS` 集合(当前 16 项,见 `src/checker.js:382`;P2 的效果名承诺面不变)。
- **既有 API 不变**:`std.fs` 的 17 个函数签名/语义/错误消息不变;`std.net`/`std.sync` 不变;Join 的 M3034 口径不变;不改变 `deepCopy` 对既有类型的处理(只新增 `resource` 分支/默认身份);不改变 `M4026`。
- **既有程序**:不使用新类型的程序在检查器/运行时/产物上走原路径;不改变任何已接受程序为拒绝(因为线性检查只作用于含线性类型的表达式;新类型不能由旧代码产生)。
- **新诊断码**:只可能出现在使用新 API 的新代码上;不改变旧程序的诊断码。新码在 `src/diag.js`/`docs/diagnostics.md`/测试三处登记(P4);**本 ADR 不注册**。
- **唯一需要维护者确认的承诺面解释**:P7 值语义的「所有赋值/传参深拷贝」需要为新的**资源类型**加一条类型层例外(身份/只可移动),既有类型走原语义。可表述为「值语义覆盖所有非资源类型;资源类型由线性合同约束」,不改变旧行为。是否允许该 additive 例外列入 §8 Q7;不确认则不能实施。

### 5.2 逐项稳定性契约检查(`docs/stability-contract.md`)

| 承诺 | 影响 | 依据/做法 |
|---|---|---|
| **P1 语法与类型规则** | additive;不改变既有程序接受集 | 无新语法/关键字;新类型只由 `fs.File` 标准类型出口引入;新增类型规则只在 `File` 出现时生效。`docs/stability-contract.md:39–41`。 |
| **P2 效果系统** | 不变 | 只用既有 `fs` 效果;不新增效果名;契约文档 P2 正文记 13 项而源码 `KNOWN_EFFECTS` 现为 16 项,计数滞后以源码为准(§4.3 注);`docs/stability-contract.md:45–49`。 |
| **P3 内置签名** | 新增签名(additive);既有签名不变 | 新 std.fs 函数加入 `STD_MODULES`;`ming api`/docs 补元数据;`docs/stability-contract.md:51–55`。 |
| **P4 诊断码** | 新增码;旧码不改 | 候选 M3060–M3062;实现时三处登记;M3034/M4026 不改号不改义;`docs/stability-contract.md:57–61`。 |
| **P5 CLI 与 `--json`** | 不变 | 不加新 CLI 旗标、不改退出码语义;`--json` 诊断 shape 不变;`docs/stability-contract.md:63–67`。 |
| **P6 AOT wire** | 若支持 AOT,需新增类型 wire 分支并走版本/区间接受;若拒绝则具名,不静默 | `src/artifact.js:18`、`:65–81`、`:130–161`、`:361`;`docs/stability-contract.md:69–73`。 |
| **P7 值语义/确定性/panic** | 旧类型不变;新资源是显式身份例外 | `deepCopy` 既有行为不变;新资源仅 `resource` 分支;panic 首行/退出码不变;确定性不引入时间/随机;`docs/stability-contract.md:75–79`。 |
| **P8 污点** | 沿用既有源/sink 规则 | 新 fs path 是 sink,读结果是 `Untrusted[...]` 源,写数据位沿用出向透传;`docs/stability-contract.md:81–85`。 |

**非承诺面**:性能、wasm 资格、C 支持子集、LSP 能力、内部表示等按 N1–N7 处理;新增资源 API 的 C 不支持是 N3 的具名拒绝,不是承诺破坏。

### 5.3 与 Join 的兼容性(为什么不能顺手改造)

- 现行 Join 的 M3034 只限制存储/逃逸位置;实测允许:
  - 丢弃句柄不 join(§1.5 #2),
  - 作普通函数参数/返回(§1.5 #5),
  - 别名复制后二次 join 得到运行时 `Err`(§1.5 #3/#4)。
- 若把 Join 改成「每条路径必须 join/ detach」,这些已接受程序会变成编译错误——违反稳定性契约 P1(「编译器接受的程序集合与拒绝理由不变」,`docs/stability-contract.md:41`)且不是安全修复例外的典型(没有既有 panic/内存风险,只是资源纪律强化)。如确要统一,须走 §4 弃用流程(≥1 minor 警告)或在 major 窗口。
- 本 ADR 的「两档线性」是诚实的:Join 档不承诺路径完整,File 档承诺。文档需明确告知用户这个差别,避免把「线性资源」当作统一保证。
- 若未来新增资源类型需要与 Join 交互(例如把 Join 放入 File 容器),一律禁止(M3060),避免混合所有权。

### 5.4 工具与文档影响(批准实现时)

| 面 | 影响 | 落点 |
|---|---|---|
| **诊断** | 新码 M3060–M3062(候选) | `src/diag.js` CODES/hints、`docs/diagnostics.md`、测试;`ming check --json` 自动带 name;不改旧消息 |
| **`ming doc` / `ming api`** | 新类型 `fs.File` 与新 std 函数的签名/panics/cost | `src/stdmeta.js` `STD_META`(必须与 `STD_MODULES` 一一对应,`docs_check [9]` 强制,`src/stdmeta.js:4–12`);`STD_SIG_OVERRIDES` 仅在渲染必要时;`typeStr` 新 kind |
| **`ming explain` / `effects` / LSP hover** | 新 std 函数自动可解析(需 `STD_MODULES`/`STD_META` 完整);`fs.File` 是类型名、不是调用——explain 负例应为 unresolved/found:false(不误解析),悬停类型名可不支持(如实返回 null/既有口径) | `src/explain.js`/`src/lsp.js` 复用 stdmeta;补新函数正例与 `fs.File` 负例;不改 B1 协议 |
| **`ming fmt`** | 若按方案 B 无新语法,格式化器无需改动;**与用户既有 `struct File` 共存**;`fs.File` 已可解析/格式化;若采用 `own` 类型前缀则需 parser/fmt 往返 | 计划:方案 B 零 parser 改动;测试 `fmt --check` 幂等(含 `use std.fs; fs.File` 与旧 `struct File` 文件) |
| **`docs/quickref.md`** | 加 `std.fs` 资源行、语义要点、码段;维持 ≤400 行 | 修订时同步;不可只加不删导致超预算 |
| **`GUIDE.md`** | §14 效果、§18 std.fs 新句柄/所有权、§22 值语义例外、§24 修订记录;`docs/capabilities.md`、`support-matrix`(若加形态) | 未交付不写入;文档只描述已交付 |
| **`docs/plan.md` / `plan.md`** | B4 状态行(ADR 落盘/实现/推迟);`docs/plan` 若新增形态登记 | 本 ADR 不改 plan;由维护者登记 |
| **`docs/adr-003-mask.md`** | 其「无 File 句柄」前提将变化(结论不变) | 实现时追加注记;不推翻 mask 拒绝理由 |
| **`docs/stability-contract.md`** | 需确认 P7 的资源类型例外表述;实现时同步 | Q7;不修改契约的既有类型行为 |
| **测试/文档门禁** | `docs_check` 的 std 元数据/行数/版本断言;`tests/support_matrix` 若新形态;`PAR_GROUPS` 登记新分节 | `tests/docs_check.mjs:314` 等;见 §6 |

---

## 6. 实现计划(仅当批准「做」;T1..T8)

### 6.1 前置 gate

1. 维护者批准 §2.4 的门槛并给出 §8 的关键裁决(Q3/Q4/Q5/Q7/Q9/Q10)。
2. 一个独立的 std API 设计(至少一个具体 File 句柄接口;§3.4 的示例仅形态)通过评审;未通过则**不开工**。
3. 本 ADR 的最小测试判据先建(建议先用 §1.5 的夹具扩成判据,防止实现走样)。
4. 不做半成品发布:新码、类型、API、运行时、文档同版本交付;不得先发布无静态检查的句柄 API 再补。

### 6.2 工作分解(文件落点以当前工作树为准;函数名/锚点定位)

| 任务 | 落点 | 内容 | 验收 |
|---|---|---|---|
| **T1 类型面与 std 类型出口** | `src/checker.js`(类型节点/`typeStr`:196 附近;`resolveTypeAst` 的 `imp.std` 分支 `:1206–1209`;`STD_MODULES.fs` `:566–591`;`deepResolveT`/`substTypes`/`unify`/`checkJsonCompatible` 等);`src/stdmeta.js`(类型渲染/元数据) | 新增不透明线性类型 `fs.File`;线性谓词 `typeContainsLinear`(递归扫描全部构造器,仅 `opt`/`res` 允许承载)与禁止位置立法;类型拼写 `use std.fs; fs.File`;全局 `File` 不注册;`typeStr` 渲染;JSON/插值/相等/`as` 禁面;类型解析/统一/代换;无需 parser/fmt 改动(方案 B) | 类型解析正/负例;`fs.File` 可作 let/参数/返回;`Vec[fs.File]` 等 M3060;`fs.File` 作 JSON/插值被拒;旧类型零变化 |
| **T2 线性检查(路径完整/恰好一次)** | `src/checker.js`(`checkBlock` `:2579–2659`、`checkStmt`/`checkIf`/`checkMatch`/`checkExpr`;`checkLet`/`checkAssign`/`checkPostQ` `:7335–7364`;`checkLambda`;`checkFnBody` `:2082–2148`;`buildLocalFnSig`;`checkEffects` 调用点);可选纯状态辅助 `src/linear.js`;`src/diag.js`(新码/提示);`docs/diagnostics.md` | 线性状态跟踪;移动/消耗/非消耗元数据;if/match 分支合并;循环/break/continue;return/?/panic;模式 `_`;闭包捕获;函数值/HOF/spawn 目标禁面(含线性函数类型);容器/字段/泛型/spawn/host/extern/async/trait 禁面;表达式语句/返回值丢弃;函数入口/出口;`let _`;诊断位置/hint;不改变 Join 的 M3034 | 负例清单(§6.3)全部命中正确码;正例不被拒;与 `check` 的既有诊断顺序不回归;`M3034` 旧测试保持;新码三处登记 |
| **T3 std API 签名与元数据** | `src/checker.js`(`STD_MODULES.fs` 新 fns;非消耗形参元数据;污点 sink/outbound 表);`src/stdmeta.js`(`STD_META`/`STD_SIG_OVERRIDES`);`GUIDE`/`docs` 后续 | 至少 `open_read`(/`open_write`/`open_append` 或模式变体)`read`/`write`/`close`/`detach` 候选签名;read/write 形参非消耗;close/detach 消耗;路径/结果/写数据污点口径;fs 效果;`panics:`/`cost:` 文本;`ming api`/`doc` 渲染;`ming explain`/`ming effects` 对新函数可解析、`fs.File` 类型名不作调用(负例/说明);`ming fmt --check` 幂等 | `stdmeta ↔ STD_MODULES` 一一对应;`docs_check [9]` 绿;签名文本可被 parser 往返;`ming explain`/hover 可查新函数、`effects` 列出 fs 效果、`fs.File` 不误报为可调用;参数纪律;`fmt --check` 幂等 |
| **T4 运行时实现** | `src/interp.js`(新值标签/`deepCopy` :88–162;`callStd` :3177;fs 分支 :3230+;`fsGate` :3097–3111;`FS_PATH_ARGS` :1230–1236;`chargeAllocBytes` :3977;`displayStr`/`debugStr`;`vToWire`/wire;`interp` 初始化) | 打开/读写/关闭/分离;句柄对象含 path/state/id;Node fs 同步实现;普通文件限制;错误转 `Result`;状态机(双 close/已关后用 → Err);读计费;路径授权复核;`close`/`detach` 不做路径匹配;资源值不写成 wire;display/debug;不改变 Join 的 `handle` 路径 | tree/VM 输出一致;状态机白盒测试;M3054 授权正/负;M4011 计费;`--max-ms`/`--max-steps` 不回归;既有 fs 17 内建行为逐字不变 |
| **T5 引擎与 AOT 边界** | `src/wasm.js`(确认 fs 效果拒绝,无需新增);`src/cbackend.js`(显式拒绝 `fs.File` 新 API/类型;`FS_SIGS`/`emitFsCall`/`C1` 口径);`src/artifact.js`(`typeToWire`/`sigToWire`/`validateArtifact`/版本);`bin/ming.js`(若 build 回退/拒绝需要输出);`tests/support_matrix/run.mjs`(如新增形态) | wasm:资源操作永不 eligible,strict 三态测试;C:具名拒绝 exit 1,不产 C;AOT:支持(类型 wire + 版本/区间)或具名回退/拒绝;不静默;旧产物仍可读;树/VM/AOT 输出一致 | `--strict-wasm` 行为;`ming cc` 拒绝消息/退出码/无产物;`ming build` 正例或具名拒绝;旧 artifact 接受;support-matrix 若适用 |
| **T6 测试** | `tests/run.mjs` 新分节 **§140**(当前最大 §139,`tests/run.mjs:41402`;若届时另有新增则顺延)+ `PAR_GROUPS` 组 3(`tests/run.mjs:216–225`);`tests/fuzz.mjs` 资源族;`tests/docs_check.mjs`(如需要);`tests/support_matrix/run.mjs` | §6.3 全部正/反/路径/循环/早退/panic/引擎/AOT/授权/配额/工具用例(含 `explain`/`effects` 负例、`fmt` 幂等与旧 `struct File` 共存);`PAR_GROUPS` 登记(组 3,无端口(临时目录可用));fuzz 资源族;`docs_check` 全绿 | `node tests/run.mjs` 全绿;新分节定向通过;`--parallel` 走 `PAR_GROUPS` 不报缺节;fuzz 0 分歧;docs_check 全绿 |
| **T7 文档与工具** | `GUIDE.md`(§14/§18/§22/§24)、`docs/quickref.md`、`docs/capabilities.md`、`docs/support-matrix.md`(如适用)、`docs/diagnostics.md`、`src/stdmeta.js`、`docs/adr-003-mask.md` 前提注记、`docs/plan.md`/`plan.md` 状态、`docs/stability-contract.md`(P7 例外表述,如 Q7 同意) | 只写已交付;明确「无 RAII/defer」「两档线性」「panic 豁免」「`?` 限制」「只普通文件」「wasm/C/AOT 边界」「detach 泄漏」;`ming api`/`explain` 元数据;修订记录;版本三处同步(仅发布时) | `docs_check` 断言;quickref ≤400 行;文档与测试事实一致;未实现内容不写入 |
| **T8 验收与独立审查** | 计划/台账、审查记录(不是新文件交付,属流程) | 全量回归、`fuzz`/`proof_fuzz`、`bench` 信息性、独立审查(重点查 checker 路径分析、运行时状态、授权、AOT);确认 0 分歧 | 全绿 + 审查通过后发布;不接受半成品 |

### 6.3 测试要点(实现时锁定,对应 §2.1 与 §3)

**A. 正例**
1. `open_read` 成功 → `read`(多次,不消耗)→ `close`;tree/VM 输出/退出码逐字一致。
2. `open` 失败 → `Err` 分支不产生句柄,无泄漏;`open(...)?` 在无活句柄函数中编译通过并按 `?` 语义早退。
3. `detach(f)` 编译通过,显式泄漏;后续使用 `f` → M3062。
4. 用户函数可声明线性形参/返回并**直接调用**:`fn helper(f: fs.File)` + `helper(f)`(消耗 f)合法;把 `f` 传给消耗型 helper / `return f` / `match Ok(f)` 转移;调用方或被调方之一负责 close,不重不漏。
5. `Result[File,str]`/`Option[File]` 的 `match`、`?` 合法路径;嵌套包装按同一线性规则。
6. 每个 `if`/`match` 分支都 close(或都 detach/转移)的正例。

**B. 反例与路径**
7. **M3061**:`let f = open;` 未 close 函数结束;只 close 一支;`match` 一支未 close;`Ok(_)`/`Some(_)` 忽略线性载荷;`open_read(p);`(无绑定表达式语句丢弃线性包装);`match open_read(p) { Ok(_) => ... }`(模式 `_` 丢弃);`make_file();`(丢弃线性函数返回值);`let _ = f` 与 `let _ = open_read(p)`(裸句柄 vs 线性 `Result` 包装,均拒);线性形参未消耗;`main` 结束仍活。
8. **M3061**:`?` 作用时 `f` 仍活(例如 `let x = read(f, n)?;` 后未 close);`?` 的错误载荷本身为线性(保守禁止)。
9. **循环**:循环内创建并在每次迭代 close → 允许;循环内创建后 `break`/`continue` 前未 close → M3061;在循环内 close 外层 `f` → M3061(可能 0 次/多次);循环外 f 只被 read → 允许,循环后仍须 close。
10. **M3062**:close 后 read/close/传参/返回;detach 后使用;移动后使用原变量;分支中已消耗后在合并点使用。
11. **M3060**:`Vec[fs.File]`/`Map[str, fs.File]`/元组/struct 字段/用户 enum 载荷/泛型实参/闭包捕获/lambda 参数/`spawn` 参数或返回/`host fn`/`extern fn`/`async fn`/trait·impl 方法;**含线性形参/返回的用户函数作函数值**(`let g = helper`、传 HOF、存/返 `fn`、作 `spawn` 目标);用户函数直接调用 `helper(f)` 仍合法(正例)。
12. **panic 豁免**:持有活句柄直接 `panic(...)`/触发隐式 panic M4002 等编译通过、运行 exit 101;显式 `Ok(_) => panic(...)` 因丢弃载荷仍 M3061。
13. **类型/污点**:`File` 当 `i64`/`str`、`close` 参数错类型 → M3002/M3005;污值路径未净化 → M3049;读结果 `Untrusted` 不能直接当净 `str`;写数据出向透传合法。

**C. 句柄状态与授权/配额**
14. 运行时状态机:白盒模拟已关闭/已分离句柄上的 `read`/`close` → `Err`(不 panic、不关闭另一个 fd);需要验证静态检查之外的防御路径(可进程内直接构造/调用,或受控测试钩子;不依赖用户可写出的未检查程序)。
15. `fs` 路径授权:一个在 `with fs("/data/")` 帧打开 `/data/a` 的句柄被传入 `with fs("/other/")` 的 helper(参数 `f: fs.File`,调用链的 fs 声明被静态覆盖检查放行),该帧内 `read` → M3054;同一句柄在 `/data/` 帧可读;裸 `fs` 帧按既有语义无限制;`close`/`detach` 在无路径授权时仍可调用(按 Q9 裁决);open 的动态路径越权仍 M3054。
16. `--max-alloc`:读 N 字节使累计配额增加 N,低配额触发 M4011 且位置/消息与既有口径一致;`--max-alloc 0` 首次读即越限;`open/close/detach` 不计费;tree/VM 同源(若触及既有 strcat 分歧,按 ADR-034 口径如实登记)。
17. `--max-ms`/`--max-steps` 行为不变;`--max-ms` 不因 File 读取而被宣传为可抢占;`M4012` 既有用例不回归。
18. 三引擎:`tree`/`--no-wasm` 输出一致;默认 VM+wasm 中资源仍由解释器执行;wasm 资格/`--strict-wasm` 按既有 `none`/`ok`/`fallback` 语义;`ming cc` 对含 File 程序具名拒绝;`ming build` 按 T5 裁决(支持则往返一致;拒绝则具名)。

**D. 工具与回归**
19. `ming fmt --check`(示例/测试源;含 `use std.fs;`/`fs.File`/新 API)幂等;**旧用户文件 `struct File { ... }` 经 fmt/check/run 不受影响(新旧 `File` 共存)**;无新 parser 回归(方案 B)。
20. `ming api std.fs`/`ming doc` 新类型/函数签名/`panics:`/`cost:`;`ming explain`/`ming effects`/LSP hover 对新增 std 调用可解析且 `effects` 列出 `fs`;**负例**:`ming explain` 指向 `fs.File` 类型名所在的非调用行/类型名 → found:false/unresolved(不误报为函数调用),LSP hover 不误解析;`--json` shape 不变。
21. `docs_check` 全绿;`support_matrix`(若加形态)期望与实际一致;`tests/run.mjs` 新分节登记 `PAR_GROUPS` 组 3;全量 0 失败;`tests/fuzz.mjs` 资源族 + 既有种子 0 分歧;`tests/proof_fuzz.mjs` 0 误报(若有影响)。
22. **旧程序零变化**:既有 Join/M3034、宿主 Future/M4026、std.fs 17 内建、Slice、异步、AOT 旧产物、`--json` 的逐字断言不改;回归基线不因新特性改动而校准(除明确行为变化且登记)。

**E. 差分 fuzz 扩展(草案)**
- 在 `tests/fuzz.mjs` 增加一个**受控模板族**(不是随意生成会破坏线性规则的代码):生成成对的程序形态——`open`/`read`/`write`/`close`/`detach` 的顺序与分支(每个正常路径都合法消耗),用临时目录下固定/清空文件;只比较 tree 与 VM(`--no-wasm` 与默认同名;wasm 对这些函数非 eligible;C 若拒绝则该族不进 C 腿,或断言具名拒绝),做 stdout/exit code/诊断码差分。若随机语法生成难以保证线性合法性,先用固定模板 + 随机参数/分支,再扩到生成器;不为了让 fuzz 生成新语法而放松类型检查。
- 目的:锁「同一程序在 tree/VM 上对资源操作的状态、错误消息、授权/配额行为一致」;不能替代 §6.3 A–D 的静态负例(负例由 `check` 精确断码)。

---

## 7. 风险与回滚

| 风险 | 等级 | 缓解 |
|---|---|---|
| 线性检查漏判(放行别名/漏 close),导致 fd 泄漏或双 close | 高 | 规则尽量保守(分支必须一致、循环内禁搬移、`?` 禁活句柄、模式 `_` 禁丢);运行时状态机防双 close/已关后用;白盒防御测试;独立审查专门攻击路径分析;不把"值语义/静态保证"建立在 `deepCopy` 上 |
| 误报导致可用性差(无 defer 的必然代价) | 中-高 | 规则与文档明确;`detach` 出口;示例展示 `match`/错误路径;负例/正例覆盖;若真实用例证明规则过严,按 ADR 修订(不静默放宽) |
| `?` 限制使常见代码难写 | 中 | 文档明确:持句柄时用 `match` 显式 close;或先 close 再 `?`;不引入 defer;这是 §2.2 的取舍 |
| 授权绕过(句柄携带路径但门禁不检查/路径记录被伪造) | 高 | 句柄由 std 创建,路径不可伪造;读写/seek 按当前帧 `fsAuth` 用 `fsPatternMatch` 复核;`close`/`detach` 仅释放;测试越权路径;std 内建静态包含不检查的既有口径不变 |
| 与污点/资源门禁交互产生双重计费或洗白 | 中 | 读走外部输入计费/标污;写数据沿出向透传;路径 sink 不变;`File` 不成为污载体;测试 `--max-alloc`/M3049 |
| AOT wire 新增类型导致旧产物/运行时不一致 | 中-高 | `typeToWire`/`sigFromWire`/版本区间/validateArtifact 全测;要么完整支持要么具名拒绝;不做静默 `null` 类型 |
| C/wasm 用户误以为「fs 永不 C/wasm」 | 中 | 文档按 §4.2 写清:wasm fs 永不 eligible;C 现有 16 个 fs 已发射,新 File 句柄 v1 拒绝;不是「fs 整体永久不能 C」 |
| 误把 `own` 改成关键字/改 Join 契约 | 高(兼容性) | §3.1/§3.5 锁定;`own` 标识符测试;P1 回归;Join 旧测试保持 |
| 半成品上线(先发布 API 后补线性) | 高 | §2.4 的触发器与 §6.1 的 gate;新 API/类型/码/运行时/文档一个版本;拒绝半成品 |
| 文档/元数据漂移 | 中 | `stdmeta ↔ STD_MODULES` 由 docs_check 强制;GUIDE 修订记录;`quickref` 行数门禁;`ming api` 输出测试 |
| 现在推迟导致将来临时拍脑袋 | 中 | 本 ADR 给出完整目标设计、触发条件与 §8 问题;若出现需求,先对照本 ADR,再走 §2.4 与 §6 |
| 维护者/需求改变结论 | 低 | 推迟不是永久否决;触发后按 §2.4 重开,重新评审成本可接受 |

**回滚**:
- **现在**:零代码/零诊断码/零文档改动(除本 ADR),无需回滚;删除/改写本 ADR 即可。
- **实施后**:全部为 additive(若按方案 B):移除新 std 函数/类型/诊断码发射/运行时值分支/测试与文档即可回到基线;没有持久化数据或 AOT 旧产物破坏(若已发布的新 AOT 版本需按 P6 处理)。因新诊断码已发布则不能复用/收回(P4),故**不要在未决定长期保留前登记新码**;本 ADR 选择先推迟正是为此。
- **部分实现失败**:在合并前撤销;守卫测试/审查是门。若只发现运行时性能/兼容问题,可先停用公开 API(内部实现保留),但一旦公开过就不应删除合法用户面而不走 §4。

---

## 8. 未决问题(交维护者裁决)

| # | 问题 | 选项/建议 |
|---|---|---|
| **Q1** | **B4 现在做还是推迟?** | **建议推迟**(§2.4)。若做,先触发新一轮架构评审并确认资源。 |
| **Q2** | **若做,先做哪个句柄?** | 建议 **File 流式**优先(局限于 `std.fs`,可借用现有 fs 授权/污点/资源门禁);`Conn` 需要先解决 `serve` 无 Ok/无优雅停机、无 accept/连接模型、async net 不做(`docs/capabilities.md:23`、`:57`),成本更大;线程 Join 已存在,不自造新线程句柄。**也请裁决:是否值得为 std 新增 File/Conn 句柄,还是先等真实用例?** |
| **Q3** | **API 形态与类型拼写** | 建议免费函数(§3.4 A);`use std.fs;` + `fs.File`;不注册全局 `File`(用户可声明 `struct File`,§1.5 #8)。是否支持 `std.fs.File` 全限定类型路径?是否要方法糖?最终由 std API ADR 定。 |
| **Q4** | **`Option`/`Result` 可否携带线性资源?** | **必须允许**(否则 `open` 无错误通道);`Result[File,str]`/`Option[File]` 按线性包装处理,仍禁 `Vec`/`Map`/tuple/struct/user enum/闭包/泛型。若不同意,替代只能是 `open` panic 或不做 File API——请在评审中明确。 |
| **Q5** | **`own` 是关键字/类型修饰还是「固有线性类型」?** | 建议固有线性(§3.1 B):不新增关键字;`own` 继续可作标识符;线性由 `fs.File` 类型携带。若坚持 grep 可见的 `own T`,需另行接受 parser/fmt/类型语法成本和 `let own` 兼容性处理(§3.1 C)。 |
| **Q6** | **是否把现有 Join 升级为「必须消耗」?** | **不建议在 1.x 做**(会破坏 P1 既有程序;§3.5/§5.3);若要统一,按 major/§4 流程另案。是否至少给未 join 的 Join 加警告(新 W 码)也请单独裁决(本 ADR 不做)。 |
| **Q7** | **P7 值语义例外** | 新资源类型是身份/只可移动,是值语义承诺的类型层例外;建议在稳定性契约为「资源类型」加注(旧类型不改)。请确认是否接受;不接受则该方案不能发布。 |
| **Q8** | **运行时是否加 main 返回的未关闭句柄审计(类似 M4026,新 M4027)?** | 建议 **不加**为 v1 主保证:静态检查已要求路径完整;状态机只做双 close/已关后用防御。若维护者更重视「检查器漏洞兜底」,可后续单独立项(需新 M4 码、退出 101 语义、REPL/库边界),不在本 ADR 预支。 |
| **Q9** | **句柄操作的 fs 授权策略** | 建议:句柄记录打开路径;`read`/`write`/`seek` 在当前帧有参数化 `fsAuth` 时用 `fsPatternMatch` 复核,越权 M3054;`open` 按既有路径参数门禁;`close`/`detach` 不做路径授权(允许清理)。若要求 close 也验证路径,会带来「拿到句柄但无权关闭」的清理困境;请裁决。 |
| **Q10** | **C 后端与 AOT 的长期支持边界** | 建议 v1 C 具名拒绝新句柄(现有 fs 16 内建继续支持;C 句柄另案);wasm 永不 eligible(既有);AOT 要么完整支持(类型 wire + 版本区间)要么具名拒绝/源码回退,不做静默。请确认是否要求首版就支持 C/AOT。 |
| **Q11** | **async/host/extern/FFI 的线性边界** | 建议 v1 全部禁止线性类型(签名/跨 await/spawn/host/extern);未来若做 async File 或 FFI 资源,另立 ADR 设计挂起期所有权/ABI。 |
| **Q12** | **资源配额口径** | 建议 `read` 按实际读入量计 `--max-alloc`(同 `read_bytes_range`);`open/close/detach` 不计;`--max-ms` 不新增阻塞钳制;不新增 fd 配额。请确认。 |
| **Q13** | **文档与契约联动** | 若实施需同步更新 `docs/adr-003-mask.md` 前提、`docs/capabilities.md`(流式/句柄行)、`docs/support-matrix.md`、`docs/stability-contract.md`(P7 例外)、GUIDE/diagnostics/quickref/plan;是否允许在本 ADR 通过后先由维护者更新 plan 状态,再由实现版本更新其余文档? |

---

## 9. 诚实边界与结论

1. **本 ADR 是提案,不是已交付能力**:没有新增 `own` 关键字、没有 `std.fs.File`/`std.net.Conn`、没有新诊断码、没有运行时/编译器改动。§3–§6 的设计都标注为「若实施」;未经维护者裁决,不要把它读成「Ming 已支持线性资源」。
2. **证据边界**:§1.5 的测试是决策日在系统临时目录运行的夹具,已清理;它们证明的是**现有**行为(Join 可丢弃/可复制别名/运行时双 join Err、`own` 是合法标识符、`fs.File`/全局 `File` 不能作为类型、`struct File` 可声明、std 无长期句柄)。其余行号引用是当前工作树(2026-12-17)的静态证据,行为证据以 §1.5 为准;行号会漂移,稳定锚是文件+符号名/分节名。
3. **Pomar 证据是二手设计对照**:本文引用其官网/指南的公开说明(2026-12-17 取读),不是对其实现完备性的背书;其设计细节以原项目为准。Ming 不照搬其调用点标记、容器携带 own、用户 `own struct` 或借用模型(§23.4 与 §3.1)。
4. **推迟不是永不做**:§2.4 的触发条件一旦满足,应按本 ADR 的规则与 §6 的流程重开;若届时有更好证据(例如已有需求证明 File/Conn 是必要的、或 C/AOT 支持被要求),可以在评审中修订设计,但不应绕过「先定合同、同版交付 API」的原则。
5. **没有做全量测试**:本 ADR 无代码改动,未运行全量回归;§6 的验收清单是实施时的义务,不是已完成事实。`docs_check`/测试数量以实施时工作树为准。
6. **边界**:`std.fs` 的现有一次性 API、`Join` 的 M3034 口径、宿主 Future 的 M4026、Slice 的 M3051 都不因本 ADR 改变。若将来实现与其中任一项冲突,以稳定性契约(P1–P8)与既有 ADR 为先,重新裁决,不得静默改变旧程序行为。

**最终裁决**:**B4 的 ADR = 本文件;实现选择「推迟(Defer)」。** 方向、规则、诊断候选、运行时/三引擎合同、兼容性判断与实施计划已写清;触发条件满足后再按 §6 执行,且任何新 API 必须先有独立设计,不能先发布无静态关闭保证的句柄。

---

### 附:本次证据检索与临时夹具记录(不进仓库)

- 源码/文档证据:见 §1.2–§1.4、§1.3、§4.2 的行号;关键静态锚点: `src/checker.js` 的 `checkJoinNotStored`/`checkPostQ`/`STD_MODULES`/`KNOWN_EFFECTS`;`src/interp.js` 的 `deepCopy`/`fsGate`/`callStd`/`syncJoin`/`exitSyncScope`/`checkAbandonedHostFutures`;`src/wasm.js` 的 `effectOk`;`src/cbackend.js` 的 `FS_SIGS`/`emitFsCall`;`src/artifact.js` 的 `typeToWire`/`ARTIFACT_VERSION`;`src/lexer.js` 的 KEYWORDS/RESERVED;`src/stdmeta.js` 的 STD_META;`tests/run.mjs` 的 sync/M3034 测试与 `PAR_GROUPS`。
- 临时夹具(均在系统临时目录 `…/ming-adr035/`,运行后删除):
  - `abandon.ming`、`slowabandon.ming`(未 join 的 Join;M4026 对照组);
  - `double.ming`(重复 join)、`joincopy.ming`(`let h2 = h` 别名)、`joinparam.ming`/`joinret.ming`(Join 参数/返回)、`joinelet.ming`(`let h: Join[i64]` 标注);
  - `stdtype.ming`/`stdtype2.ming`(`fs.File`/`File` 类型检查负例)、`filetype.ming`(`struct File` 可声明);
  - `ownid.ming`(`own` 作标识符);
  - 临时目录已删除;未提交、未改工作树其它文件。
- 运行过的判据(摘要):`node bin/ming.js check|run <fixture> [--tree]`;实际输出见 §1.5。用于本 ADR 的证据采集,不是正式回归测试;正式测试按 §6.3 落在 `tests/run.mjs`/`tests/fuzz.mjs`。

---

## 2026-12-19 补充:Rattle 线性资源对照评估（不改原裁决）

> 来源:`plan.md` §30.3 第 6 项 + 维护者指示;完整评估见 [`docs/rattle-followup-eval.md`](rattle-followup-eval.md) §6。本节只追加评估记录,不修改本 ADR 原裁决与 §1–§9 任何条款。

- **对照**:Rattle 采用「linear 默认 + Drop/Copy 显式」的所有权取向(二手设计对照,未做源码级复核;以原项目为准)。
- **结论不变:维持 `Defer`(推迟)**,不默认线性化、不新增关键字、不改 `Join`/`Slice`/宿主 `Future` 行为;原 §2.4 的触发条件继续有效。
- **为什么不能照搬 Rattle**:
  1. **P7 值语义**:Ming 承诺赋值/传参/返回/闭包捕获/集合存入全部深拷贝(`docs/stability-contract.md` P7);move 语义或默认显式 `Copy` 会缩小 P1 接受集、改变既有示例/测试的可观察行为,属承诺面破坏性变更。
  2. **深拷贝下线性不自然**:资源句柄若按深拷贝会复制出两个可独立关闭的所有者;它只能是显式、受类型约束的「身份值/只可移动」例外,不适合做全语言默认。
  3. **保证机理不同**:Rattle 的保证依赖其 MIR 证明/硬件模型;Ming 的保证是类型检查 + 运行时状态机 + 三/四引擎差分。无同等证明/运行时支撑的语法移植只会产生「看似线性、实际可双 close/泄漏」的假保证。
  4. **既有兼容性**:`Join[T]` 的 M3034 只做存储禁入(可丢弃/可复制别名),改成「必须消耗」破坏 P1;`own` 今天是合法标识符,升为关键字同样破坏 P1;已发布码义不变(P4)。
- **若未来重启**:仍是 opt-in 路径——**不透明 std 句柄类型本身线性 + 显式 `close`/`detach` + 不引入 RAII/借用检查器/生命周期**,`Option`/`Result` 是唯一线性包装,panic 路径豁免,「需求 → API 设计 → 同版本交付线性合同与实现」。
- **重新评估触发条件**(需同时满足,对齐 §2.4):①具体长生命周期句柄需求证据(最可能是 `std.fs.File` 流式读/写、随机 seek、长连接 `Conn`,`read_bytes_range` 类一次性 API 不够);②该句柄的 std API 设计获独立批准(含 `Result[File,str]` 错误通道、显式消耗签名);③维护者对 §8 Q3/Q4/Q5/Q7/Q9/Q10 等关键裁决定案;④路径敏感检查/差分/引擎边界测试与独立审查资源就绪。任一条件未满足前不重开实现。
- **现状复核(承接 §1.2/§1.3)**:`std.fs` 仍为 17 个一次性内建(无 `File`/`open`/`close` 长期句柄);`std.net` 无 `Conn`;`Join[T]` 仍只有 M3034 存储禁入 + `sync scope`,宿主 Future 仍是运行时 M4026;`own` 仍是合法标识符。候选码 M3060/M3061/M3062 保持未注册,本补充不新增关键字、诊断码或 API。
- **本补充未改**:任何源码、测试、诊断码、`std` API、运行时或其它文档;仅追加本节与评估文档。评估结论不等于实现批准;重启仍须按 §2.4 逐项满足并以维护者裁决为准。
