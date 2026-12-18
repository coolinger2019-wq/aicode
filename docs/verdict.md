# `ming check --verdict` 协议规范(`ming-verdict/1`)

> 版本:v1.27.0 · plan.md §28.3 · 实现:`src/verdict.js` + `bin/ming.js` 的 `cmdCheck`/`main` · 测试:`tests/run.mjs` §149
>
> 一句话:**把一次 `ming check` 已经算出的真实数据(诊断、证明义务、已解析模块里的信任项、wasm 观察)整理成确定性的机器可读裁决 JSON**——说清楚 check 了什么、证了什么、没证什么、信任了什么。不新增检查、不执行程序、不发明"verdict"。

---

## 1. 定位与诚实边界

`--verdict` 是 `ming check` 的输出模式,不是新的验证器:

- **proven 只表示 checker 已采集的 QF_LIA Vec 索引边界义务**(与 `--proof-report` 的 `kind: "proven"` 同一份 `collectProofs` 数据)。它**不消除运行时检查**(`M4003` 仍在),也不代表终止性、资源上界、一般功能正确性、运行时内存安全、外部实现正确性或硬件/JS 运行时正确性。
- `assumptions` 的 `extern_fns`/`host_fns`/`unsafe`/`asm` 来自**本次实际解析出的模块 AST**;扫不到(入口读取/解析失败或词法语法错误导致 AST 不完整)时写 `scan.complete: false` + `scan.note`,空数组**不代表源码中不存在**。
- `engines` 只记录本次 check **真正观察到**的数据:wasm 仅在 `--strict-wasm` 且检查无 error 时做资格/编译/实例化存活验证;C 后端/资格 analyze 不运行,写 `status: "not_run"` / `eligible: "unknown"`,不伪造运行结果。
- `not_claimed` / `not_checked` 是恒有的静态字符串数组(每次运行原样出现),列出本裁决不声称/不检查的范围。字段可扩展,但已有字段名/含义在 `ming-verdict/1` 内稳定。

---

## 2. CLI

```
ming check <file.ming|目录...> --verdict [--verdict-out <path>] [其它允许旗标]
ming check <file.ming|目录...> --verdict-out <path>        # 只写文件,stdout/exit 保持普通 check
```

| 旗标 | 语义 |
|------|------|
| `--verdict` | stdout **只输出单个裁决 JSON**(不混人读诊断/proofs/汇总文本);**stderr 默认无输出**:人读诊断/proofs、`strict-wasm:` 回落提示、`--deny-warnings` 人读提示、空目录/输入读取告警、`[check-cache]` 日志均不打印(数据进 JSON);参数/前置错误仍具名走 stderr(§2 末尾)。退出码仍按 check 语义:0 通过 / 1 有诊断或 `--deny-warnings` 失败 / 2 `--strict-wasm` 可见回落。`ok` 由最终检查退出码推导(`exit_code === 0`)。 |
| `--verdict-out <path>` | 把**同一份**裁决 JSON 原子写文件(tmp+rename);对**能完成检查**的普通 check(文本或 `--json`,含诊断 error/warning 与空目录告警)stdout/stderr/退出码逐字不变(仅多写一个文件;成功写盘零额外 stderr)。可与 `--verdict` 同用(两处同一文本)。`-` 拒绝:stdout 只承载一个工件。缺值走既有参数错误(`--verdict-out 需要一个值`,exit 1);等号形式空串(`--verdict-out=`)同样按缺值具名拒绝。前置错误、路径碰撞、写失败见下文与 §3(会改变 exit/stdout 或 stderr)。 |
| `--verdict-out=<path>` | 等号形式同样支持;**只按第一个 `=` 切分**,值里的 `=` 原样保留(`--verdict-out=a=b.json` 写入文件 `a=b.json`,不是 `a`)。 |

**互斥(具名 stderr、exit 1,不得静默忽略;先于 `--proof-format`/`--proof-manifest` 取值校验):**

- `--verdict` 与 `--watch`
- `--verdict-out <path>` 与 `--watch`(不建监听)
- `--verdict`/`--verdict-out` 与 `--proof-report`、`--proof-format`、`--proof-manifest`(证明工件模式与裁决模式分开;裁决自身已含义务摘要)

**允许并须理解语义:**

| 旗标 | 与 verdict 同用的语义 |
|------|------------------------|
| `--stub <目录\|文件>` | 正常加载/核对桩契约(M3052/M3053 照常进 `diagnostics`);`assumptions.stubs` 列出**实际装载成功**的桩条目(路径/函数名/行),`flags.stub: true`。`--stub` 不可读/格式错仍走 `failFatal`(stderr 具名 exit 1,不产裁决文档)。 |
| `--strict-wasm`(或 `MING_WASM_STRICT=1`) | 正常做 wasm 分层验证;`engines.wasm` 记录 `requested/checked/status/files/reason`;回落 → 进程 exit 2、`ok:false`、`exit_code:2`。 |
| `--deny-warnings` | 任意 W3xxx → exit 1、`ok:false`、`exit_code:1`;`summary.warnings` 仍按实际计数。 |
| `--warn-unproven-index` | 未证明索引义务照常发 W3105 进入 `diagnostics`(不改退出码);义务仍以 `status:"unproven"` 列出。 |
| `--no-cache` | 对 verdict 调用无额外影响(它们本来就绕过缓存);`assumptions.flags.no_cache: true`。 |
| `--json` | 允许。`--verdict` 同用时 **stdout 仍只输出裁决文档**(不是普通 check JSON),`assumptions.flags.json: true`;仅 `--verdict-out` 同用时 stdout 保持普通 `check --json` 输出、文件写裁决文档。 |

**仅 check 接受**:其它命令(含 `run`/`test`/`version`/`help` 等)带 `--verdict`/`--verdict-out` 具名 stderr exit 1,不写文件、不静默忽略。

**无命令形态**:`ming --verdict` / `ming --verdict-out x`(argv[0] 即旗标)同样走「只用于 ming check」的具名消息(stderr、exit 1,提示 `缺少 check 命令(用法:ming check <inputs...> ...)`),不落入未知命令用法输出。

**`--watch` 与 `--json` 同现**:若同时带 `--verdict`/`--verdict-out`,报 **verdict × watch 互斥**(stderr 具名、stdout 为空),优先于 `--watch × --json`;不带 verdict 时既有 `--watch 与 --json 互斥` 行为不变。

**前置/参数错误不产出裁决文档**:互斥、`--verdict-out -`、缺值/空串、`--strict-wasm` 与 `--tree`/`--no-wasm` 冲突、`--proof-format` 非法取值、`--stub` 读取/格式错误、空目录零输入、清单/入口错误、`--verdict-out` 与输入或已加载模块源文件重合等,均走既有 `fail`/`failFatal` 口径:**stderr 具名、exit 1、stdout 为空**,不写输出文件。**统一性**:只要本次调用带 `--verdict` 或 `--verdict-out`(`verdictActive`),即使同时带 `--json`,这些错误路径也绝不把 `{ok:false,error}` 或 check JSON 写到 stdout(含 `--json --verdict-out --watch`、`run/version --json --verdict-out`、`run --watch --json --verdict`、项目清单/入口错误 + `--json --verdict-out`、无命令 `--verdict --json`)。

**增量缓存**:含 `--verdict` 或 `--verdict-out` 的任何调用**绕过** `ming check` 增量缓存——不加载 `src/checkcache.js`、不读不写 `<cwd>/.ming-cache/check`、`MING_CHECK_CACHE_LOG=1` 时**不打** `[check-cache] hit|miss`。紧随其后的普通 check 缓存行为零变化(首次 miss、第二次 hit,与未带 verdict 时相同)。

---

## 3. 原子写(`--verdict-out`)

- 写盘路径:`<dir>/.<basename>.<pid>.<n>.tmp`(同目录、`openSync(..., 'wx')` 独占创建)→ 写入 UTF-8 全文 → `fsyncSync`(不支持则忽略)→ `close` → `renameSync` 覆盖目标;成功后不留 `.tmp`。
- 任一步失败:关闭 fd、`unlinkSync` 临时文件 → stdout 普通 check 输出已按原样输出(若有),再向 stderr 写一行 `--verdict-out 无法写入 "<path>": <原因>` 并 **exit 1**;**不崩、不留半文件、不自动创建父目录**。目标是已存在目录同样具名失败。
- 注意:`--verdict-out` 写失败只改变**进程退出码**(→1)与 stderr;**裁决文档内的 `exit_code` 仍是 check 的语义退出码**(例如检查本身通过时 `ok:true, exit_code:0`,但进程因写失败 exit 1;若同时带 `--verdict`,stdout 仍是完整的该裁决 JSON)。这是唯一的"文档 `exit_code` ≠ 进程退出码"情形。
- `--verdict-out -` 拒绝(同 `--proof-manifest` 理由:stdout 只承载一个工件)。
- **路径碰撞守卫**:目标路径 `path.resolve` 与任一输入文件(`checkFiles` 或命令行输入)或本次已加载模块(`checker.modules` 的 `absPath`,含 `use` 导入的模块;Windows 大小写不敏感比较)重合时,在输出/写盘前拒绝:stderr 具名 `--verdict-out 不能覆盖输入/已加载模块源文件 "<path>"(与 <...> 重合;…)`,**exit 1、stdout 为空、不写任何文件、不改源文件**(即使同时带 `--verdict`/`--json`)。覆盖仅限"不重合的独立输出路径"。
- 写失败(stderr `--verdict-out 无法写入 …`)与路径碰撞/前置错误不同:写失败发生在普通 check 输出(或 `--verdict` 裁决 JSON)之后,所以 stdout 保留已输出的正常结果,stderr 追加一行,exit 1。

---

## 4. 确定性

- 键顺序固定(顶层:见 §5;子对象/义务/诊断条目同理),2 空格缩进,**LF**,**结尾单个换行**。
- **无时间戳、随机数、PID、绝对临时路径、`--verdict-out` 输出路径**进入文档(临时文件名只用于原子写,不进 JSON)。
- 同输入 + 同旗标 + 同环境两次运行 stdout/落盘文件逐字节相同。
- 诊断沿用 check 的排序/去重(单文件为 `sortDiags` 序,目录模式为归一去重后序);`assumptions` 清单按 `(module, file, line, column, fn, …)` 码元序排序;`inputs`/`files` 保持命令行顺序。
- 诊断 `message` 由既有 checker/diag 文本原样带入(不重写);个别读取失败消息可能含 Node 错误文本中的绝对路径,那是诊断内容本身而非裁决工件的临时路径。
- 模块标识 `module` = 模块 `absPath` 相对 cwd 的归一化路径(`/` 分隔;在 cwd 外或跨盘时保留归一化绝对路径),不含工件临时文件路径;同输入+同旗标+同 cwd 稳定。目录模式 `obligations[].file`/`assumptions` 的 `file` 按既有诊断口径归一为该模块的绝对路径。

---

## 5. 顶层字段与键顺序

| 顺序 | 字段 | 类型 | 说明 |
|------|------|------|------|
| 1 | `schema` | string | 恒为 `"ming-verdict/1"` |
| 2 | `tool` | object | `{ "name": "ming", "version": "<VERSION>" }`(键序 name, version) |
| 3 | `ok` | boolean | `exit_code === 0`。strict-wasm 回落/deny-warnings 失败/诊断 error 均为 `false` |
| 4 | `exit_code` | 0\|1\|2 | check 语义退出码(0 通过;1 诊断或 `--deny-warnings`;2 `--strict-wasm` 回落) |
| 5 | `inputs` | string[] | 本次检查的入口展示路径,**命令行顺序**:显式单文件/目录参数原样(不展开);**项目模式**(无文件参数)为 `projectEntry` 解析后的清单 entry **绝对路径** |
| 6 | `files` | string[] | 实际检查文件的展示路径:单文件/多文件参数原样;**目录模式**为展开并排序后的绝对路径;项目模式为入口绝对路径(与 check 既有显示口径一致) |
| 7 | `diagnostics` | object[] | 与 check 一致的稳定诊断条目(见 §6) |
| 8 | `summary` | object | `{ files, diagnostics, errors, warnings }`(由实际数据计数,键序固定) |
| 9 | `obligations` | object[] | 已采集的证明义务(见 §7);完全未采集时为 `[]` 并配合 `not_collected`/`notes`(部分失败时仍保留已成功入口的真实记录) |
| 10 | `proof_summary` | object | `{ total, proven, violated, unproven, unknown, functions, collected }` |
| 11 | `not_collected` | string[] | 本次**未完整采集**的数据类别(当前仅可能 `["obligations"]`):存在未完成检查的入口、模块加载失败(M3022/M3025)、词法/语法错误(M1/M2)或输入读取告警,证明记录可能不完整;完全正常检查时为 `[]`。部分失败时 `obligations` 仍可含已成功入口的真实记录(同时 `collected:false`) |
| 12 | `notes` | string[] | 说明:未采集/未完整采集原因(部分失败/全部失败分别措辞);或已完整采集但义务数为 0(证明面只覆盖 Vec 索引 QF_LIA 边界义务) |
| 13 | `assumptions` | object | 本次实际依赖/信任项(见 §8) |
| 14 | `engines` | object | 本次 check 观察到的引擎/后端状态(见 §9) |

---

## 6. `diagnostics` 与 `summary`

`diagnostics[i]` 键序:`code, name, severity, message, file, line, col, column, endLine, endCol` + 可选 `hint, fix, notes, proof_obligation_id, solver_status`(来自既有 `diagJson(diags)`,不新增/不改写诊断码与消息)。

- `severity`:`"error" | "warning"`(既有 checker 口径)。
- `col` 与 `column` 是同一值的两个名字:`col` 对齐 `check --json` 的既有协议,`column` 对齐本协议的字段命名。
- 无位置的诊断沿用 check 协议:`file: null, line: 0, col: 0, column: 0, endLine: 0, endCol: 0`(不编造位置)。
- `summary`: `{ files: files.length, diagnostics: diagnostics.length, errors: <severity=error 条数>, warnings: <severity=warning 条数> }`。

---

## 7. `obligations` 与 `proof_summary`

**同源**:`bin/ming.js` 在 verdict 模式总是调用与 `--proof-report` **同一个** `collectProofs(checked, false)`(同样的 `abs+fn` 去重、同样的逐义务字段;不额外跑 `--proof-format smt-lib` 注解)。因此:

- `proof_summary.functions === proof-report.proofs.summary.functions`
- `proof_summary.total === proof-report.proofs.summary.obligations`
- `proof_summary.proven === proofs.summary.proven`
- `proof_summary.violated === proofs.summary.violated`
- `proof_summary.unproven === proofs.summary.unproven`
- `obligations.length === proof_summary.total`

`obligations[i]` 字段(键序):

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | string | `vc:<fn>:<序号>`(每函数 1 起,与 `--proof-format smt-lib` 的 `proof_obligation_id` 同公式)。**单靠 `id` 不保证全局唯一**(跨模块同名函数可同为 `vc:get:1`);唯一键是 `(module, id)` |
| `module` | string | 模块标识:模块 `absPath` 相对 cwd 的归一化路径(`/` 分隔,如 `dm2/x/lib.ming`;cwd 外/跨盘时保留归一化绝对路径)。目录模式/多入口下跨目录同名模块(display file 可能同为 `lib.ming`)靠它区分;不含临时工件路径,同 cwd 下确定 |
| `file` | string | 非目录模式 = 既有 proof-report 展示路径(导入模块可能为 `lib.ming`);**目录模式**按既有诊断口径归一为模块绝对路径(`rec.abs`),两个不同目录的同名模块 `file` 不同 |
| `fn` | string | 函数名 |
| `index` | string | 索引表达式原文(既有 `index`) |
| `kind` | `"proven" \| "violated" \| "unproven"` | 既有 proof-report 判定:已证在界 / 可静态证越界(反例存在) / 证明器放弃 |
| `status` | string | 同 `kind`(第四态 `violated` 是静态已证违反,不混入 `unknown`/`unproven`);保留 `unknown` 作为未定态名但当前 checker 记录不产出 |
| `obligation` | string | 义务公式文本(既有 `obligation`;`unproven` 为未满足目标列表) |
| `line` | number\|null | 既有义务采集位置 |
| `col` / `column` | number\|null | 同一值的两个名字 |
| `counterexample` | string\|null | 既有反例文本(violated 时非空,proven/unproven 为 `null`) |
| `scope` | string | 既有 `scope`:`"body"` 直线体 / `"loop"` 范围 for 循环体 |
| `solver_status` | string | 内部证明器口径(与 smt-lib 注解同公式):`proven → "unsat"`、`violated → "sat"`、`unproven → "unknown"`;不是外部求解器结论 |

`proof_summary` 键序:`total, proven, violated, unproven, unknown, functions, collected`。

- `total = proven + violated + unproven + unknown`(由实际 `obligations` 逐条计数)。
- `unknown`:保留计数(当前不产出 → 恒 0);`unproven` 单列,不并入 `unknown`。
- `collected`:**证明记录是否被完整采集**——`true` 当且仅当 `checked.length > 0`、所有输入入口都完成了检查(`checked.length === checkFiles.length`)、无模块加载失败诊断(M3022/M3025)、无词法/语法错误(M1/M2)且无输入读取告警;否则 `false`,同时 `not_collected` 含 `"obligations"`、`notes` 写明原因。**部分失败**(如多入口 `[ok.ming, nope.ming]`、`use nothere;`)时 `collected:false`,但 `obligations` 保留已成功检查入口/模块的真实记录(可非空),`notes` 说明"仅来自已成功检查的部分,可能遗漏未加载模块的义务";**全部失败**(没有任何 `checked` 结果)时 `obligations: []`、各计数 0,`notes` 说明"未产生可收集的证明记录…obligations 为空不代表没有义务"。这些 0 **只表示未采集**,不表示"没有义务"或"全部未证明"。
- `proven` **只能是**已采集的 QF_LIA 边界义务(Vec 索引);`requires`/`ensures`/`invariant` 等其它性质不在 `obligations` 内(契约摘要仍看 `--proof-report`,与 verdict 互斥)。

---

## 8. `assumptions`(信任项/假设)

键序:`stubs, extern_fns, host_fns, unsafe, asm, flags, scan, not_claimed, not_checked`。全部由 `src/verdict.js` 的 `buildAssumptions`/`scanModules` 从真实数据构造。

| 字段 | 类型 | 数据来源与口径 |
|------|------|----------------|
| `stubs` | `{file, fn, line}[]` | 仅 `--stub` 时非空:实际装载成功(`bridge.loadStubs`)的桩索引 `loaded.index`(同名首个生效条目),按 `(file, line, fn)` 排序。`file` 为桩的展示路径(目录桩保留子路径);`line` 为桩条目行号。未带 `--stub` 为 `[]`。 |
| `extern_fns` | `{file, module, fn, line, column, lib}[]` | 已解析模块顶层的 `ExternFnDecl`(`extern [lib] fn`);`lib` 无声明时为 `null`;`module` 为模块标识(见 §7;cwd 相对归一化路径),`file` 非目录模式为声明所在展示路径、目录模式为模块绝对路径。 |
| `host_fns` | `{file, module, fn, line, column}[]` | 已解析模块顶层的 `HostFnDecl`(`host fn 端口名(...);`,实现由宿主提供);`module`/`file` 口径同上。 |
| `unsafe` | `{file, module, line, column, fn}[]` | 已解析 AST 中的 `UnsafeBlock` 节点(源码出现处);`fn` 为最近外层 `FnDecl` 名,无则 `null`;`module`/`file` 口径同上。**仅 C 原生后端(`ming cc`)真实执行;tree/VM/wasm 不执行 unsafe 语义。** 这里**只列实际出现的 `unsafe { ... }` 块**;仅声明 `with unsafe` 效果或使用 `Ptr` 签名但没有 `UnsafeBlock` 的函数不在此列(效果/类型仍由 checker 约束)。 |
| `asm` | `{file, module, line, column, fn}[]` | 已解析 AST 中的 `AsmBlock` 节点;`fn`/`module`/`file` 同上。**仅 `ming cc` 真实执行。** 同样**只列实际出现的 `asm { ... }` 块**,不列仅声明 `with asm` 效果而无 asm 块的函数。 |
| `flags` | object | 键序固定:`strict_wasm`(含 `MING_WASM_STRICT=1` 的实际生效值)、`deny_warnings`、`warn_unproven_index`、`no_cache`(仅 CLI `--no-cache`;`MING_CHECK_CACHE=0` 不在此字段)、`json`、`stub`(是否带 `--stub`)。布尔值。 |
| `scan` | object | `{ modules, complete, note }`:实际扫描到的**去重模块数**(`absPath` 去重);`complete === true` 当且仅当 `modules > 0`、全部输入入口都完成检查(`checked.length === checkFiles.length`,无 `MingError` 中途失败)、无模块加载失败诊断(`M3022`/`M3025`)、无词法/语法错误(`M1xxx`/`M2xxx`)、无输入读取告警;否则 `complete: false`,`note` 逐项列出原因(如 `部分入口未完成检查(已完成 1/2)`、`存在模块加载失败诊断(M3022/M3025)`、`存在词法/语法错误(M1xxx/M2xxx)`)并说明「有模块/入口未加载或未完整解析…assumptions 清单按当前已加载 AST 列出,可能遗漏声明(空数组不代表源码中不存在)」。`modules === 0` 用另一条 note(未获得可扫描的已解析模块…清单不可得)。 |
| `not_claimed` | string[] | 恒有静态数组(原样复制 `NOT_CLAIMED`):不证明终止性、资源上界、一般功能正确性、运行时内存安全、外部实现正确性、硬件与 JS 运行时正确性;`proven` 仅指已采集 QF_LIA 边界义务、不消除运行时检查。 |
| `not_checked` | string[] | 恒有静态数组(原样复制 `NOT_CHECKED`):运行结果/运行时 panic/测试块不在 check;wasm 只在 `--strict-wasm` 验证存活、不执行不证明结果;C 后端/交叉编译不在 check、无 analyze 不写资格;unsafe/asm 仅静态记录、真实执行只在 `ming cc`;运行时契约/eval/未加载模块/外部实现不在静态检查;仅 Vec 索引边界义务进入 `obligations`。 |

**不编造**:找不到对应 AST/装载数据时列空数组或 `"unknown"`(如 `engines.c.eligible`),并在 `scan.note`/`engines.*.note` 说明原因。`--stub` 的契约**不被证明**,只被信任并在 `stubs` 如实列出。

> 注意:`scan.complete: true` 只表示"当前 AST 已完整扫描",不表示语义检查通过(诊断 error 仍可能使 check exit 1);`scan.complete: false` 时空的 `extern_fns`/`host_fns`/`unsafe`/`asm` **不代表源码没有这些构造**。

---

## 9. `engines`

键序:`wasm, c`。

### `engines.wasm`

| 字段 | 类型 | 说明 |
|------|------|------|
| `requested` | boolean | 是否请求严格 wasm 观测(`--strict-wasm` 或 `MING_WASM_STRICT=1`) |
| `checked` | boolean | 本次是否真的调用 `wasmLayerStatus`(仅 `requested && 检查无 error`;与既有 `--strict-wasm` 行为一致) |
| `status` | string | `checked` 时取既有聚合 `wasm_status`:`"ok" \| "fallback" \| "none"`;否则 `"not_checked"` |
| `files` | `{file, status, eligible, reason}[]` | `checked` 时逐入口的 `wasmLayerStatus` 结果(`file` 为入口展示路径;`status` 同三态;`eligible` 为数量;`reason` 回落原因文本或 `null`);否则 `[]` |
| `note` | string\|null | 未执行原因说明(`requested` 但检查有 error → 未执行;或未带 `--strict-wasm` 不产生 wasm 结论);已执行且无回落时为 `null`(ok 时也是 `null`;说明仅针对未检查/未执行) |

`--strict-wasm` 且检查通过时:任一入口 `fallback` → 进程 exit 2、`ok:false`、`exit_code:2`,仍输出完整裁决(含 `engines.wasm.files[].reason`);全部 `none` → exit 0、`status:"none"`。

### `engines.c`

恒为:`{ "run": false, "eligible": "unknown", "status": "not_run", "note": "check 不运行 C 后端,也不执行 C 资格 analyze;不在此写 C 资格或运行结论(需另用 ming cc)" }`。

**不伪造运行结果**:`ming check` 不运行 C 后端、不执行 C 资格分析;需要 C 资格/交叉编译/运行结论请另用 `ming cc --emit-c` / `ming cc --target <triple>` / `ming cc --no-run`。

---

## 10. 示例(真实输出)

输入 `proof.ming`:

```ming
fn get(buf: Vec[i64], i: i64) -> i64 requires i >= 0 && i < buf.len() { return buf[i]; }
fn loose(buf: Vec[i64], n: i64) -> i64 requires n >= 0 && n <= buf.len() { return buf[n]; }
fn main() -> i64 { get([1, 2], 1) + loose([1, 2], 1) }
```

`node bin/ming.js check proof.ming --verdict`(exit 0;`tool.version` 随实际 `VERSION`):

```json
{
  "schema": "ming-verdict/1",
  "tool": {
    "name": "ming",
    "version": "1.27.0"
  },
  "ok": true,
  "exit_code": 0,
  "inputs": [
    "proof.ming"
  ],
  "files": [
    "proof.ming"
  ],
  "diagnostics": [],
  "summary": {
    "files": 1,
    "diagnostics": 0,
    "errors": 0,
    "warnings": 0
  },
  "obligations": [
    {
      "id": "vc:get:1",
      "module": "proof.ming",
      "file": "proof.ming",
      "fn": "get",
      "index": "i",
      "kind": "proven",
      "status": "proven",
      "obligation": "0 <= i && i < len$buf",
      "line": 1,
      "col": 80,
      "column": 80,
      "counterexample": null,
      "scope": "body",
      "solver_status": "unsat"
    },
    {
      "id": "vc:loose:1",
      "module": "proof.ming",
      "file": "proof.ming",
      "fn": "loose",
      "index": "n",
      "kind": "unproven",
      "status": "unproven",
      "obligation": "n < len$buf",
      "line": 2,
      "col": 83,
      "column": 83,
      "counterexample": null,
      "scope": "body",
      "solver_status": "unknown"
    }
  ],
  "proof_summary": {
    "total": 2,
    "proven": 1,
    "violated": 0,
    "unproven": 1,
    "unknown": 0,
    "functions": 2,
    "collected": true
  },
  "not_collected": [],
  "notes": [],
  "assumptions": {
    "stubs": [],
    "extern_fns": [],
    "host_fns": [],
    "unsafe": [],
    "asm": [],
    "flags": {
      "strict_wasm": false,
      "deny_warnings": false,
      "warn_unproven_index": false,
      "no_cache": false,
      "json": false,
      "stub": false
    },
    "scan": {
      "modules": 1,
      "complete": true,
      "note": null
    },
    "not_claimed": [
      "不证明终止性(termination)",
      "不证明资源上界(resource bounds:时间/内存/栈)",
      "不证明一般功能正确性(functional correctness:程序输出是否符合意图)",
      "不证明运行时内存安全(runtime memory safety;unsafe/asm 仅在 C 原生后端真实执行,悬垂/越界是进程级 UB)",
      "不证明外部实现正确性(extern/FFI、--stub 桩契约、host 端口与外部库由调用方信任,不被证明)",
      "不证明硬件与 JS 运行时正确性(Node/V8、操作系统、libc、wasm 宿主实现)",
      "proven 仅指已采集的 QF_LIA 边界义务(Vec 索引),不消除运行时检查(M4003),也不代表其它性质"
    ],
    "not_checked": [
      "程序运行结果、运行时 panic/退出码与测试块不在 check 裁决内(check 只做静态检查)",
      "wasm 分层只在 --strict-wasm 下验证资格/编译/实例化是否存活,不执行 wasm 代码,不证明运行结果",
      "C 后端与交叉编译路径不在 check 裁决内(未运行 ming cc;无 analyze 数据不写 C 资格结论)",
      "unsafe/asm 块仅在 check 中做静态记录与类型/效果检查;真实执行只在 C 原生后端(ming cc)",
      "运行时契约(M4015)、eval 动态代码、未加载模块与外部实现不在静态检查内",
      "索引边界义务之外的 requires/ensures/invariant 性质不进入 obligations(仅 Vec 索引 QF_LIA 边界义务)"
    ]
  },
  "engines": {
    "wasm": {
      "requested": false,
      "checked": false,
      "status": "not_checked",
      "files": [],
      "note": "未带 --strict-wasm:check 不编译/不实例化 wasm,不产生 wasm 资格结论(非 strict 下 wasm 静默回落不可见)"
    },
    "c": {
      "run": false,
      "eligible": "unknown",
      "status": "not_run",
      "note": "check 不运行 C 后端,也不执行 C 资格 analyze;不在此写 C 资格或运行结论(需另用 ming cc)"
    }
  }
}
```

其它形态要点:

- **诊断错误**:`ok:false, exit_code:1`,诊断条目如 `{ "code": "M3002", "name": "mismatched-types", "severity": "error", "message": "…", "file": "err.ming", "line": 1, "col": 20, "column": 20, "endLine": …, "endCol": …, "hint": "…", "fix": {…} }`。
- **`--strict-wasm` 回落**:`exit_code:2`, `engines.wasm.status:"fallback"`, `files:[{ "file":"fallback.ming", "status":"fallback", "eligible":1, "reason":"wasm 编译回落(g):…" }]`。
- **`--stub stubs`**:`assumptions.stubs:[{ "file":"stubs/api.mingi", "fn":"ext_probe", "line":2 }]`, `assumptions.flags.stub:true`。
- **extern/host/unsafe/asm**:如 `extern_fns:[{ "file":"assume.ming", "module":"assume.ming", "fn":"ext_probe", "line":1, "column":1, "lib":"libdemo" }]`、`unsafe:[{ "file":"assume.ming", "module":"assume.ming", "line":4, "column":5, "fn":"unsafe_probe" }]`。
- **跨目录同名模块**(目录模式 `check dm2 --verdict` 或 `check dm2/x/main.ming dm2/y/main.ming --verdict`):两条义务 `id` 同为 `vc:get:1` 但 `module` 分别为 `dm2/x/lib.ming` 与 `dm2/y/lib.ming`;目录模式 `file` 同时归一为绝对路径(如 `…/dm2/x/lib.ming`),非目录多入口模式 `file` 可同为 `lib.ming`,唯一键 = `(module, id)`。`assumptions.extern_fns` 等同样带 `module`。
- **入口读取失败(M3022)**:`ok:false, exit_code:1`, `proof_summary.collected:false`, `not_collected:["obligations"]`, `notes` 写明未产生可收集证明记录, `assumptions.scan.complete:false` + `note`(清单不可得、不虚报);**`use nothere;`** 时 `scan.complete:false` + `note` 含 `M3022`/`可能遗漏`, `collected:false` + `not_collected:["obligations"]` + `notes` 说明仅部分采集/未完整采集;多入口 `check ok.ming nope.ming --verdict` 同理(`scan.note` 含 `部分入口未完成检查(已完成 1/2)`)。

---

## 11. 与既有 check 行为的关系

- **零语言语义变更、零新增诊断码**:裁决只是输出/旁车工件;`check` 的通过/失败判定、诊断码与消息、退出码语义(除 `--verdict-out` 写失败按 §3 覆盖为 1)均未改变。
- **普通 check(文本/`--json`)加 `--verdict-out`**:对**能完成检查**的调用(文本或 `--json`,含诊断 error/warning、带其它有效输入时的空目录告警)stdout、stderr、退出码与不带该旗标时**逐字相同**(仅多写一个文件;成功写盘时零额外 stderr)。**例外**:① 前置/参数错误(空目录零输入、清单/入口错误、stub 读取/格式错、互斥、`-`、缺值、与输入/已加载模块源文件重合)走 §2 的 `failFatal` 口径——stderr 具名、exit 1、**stdout 为空**、不写文件(因此 `check emptydir --json` 的普通 stdout `{ok:false,error}` 在加 `--verdict-out` 后变为 stderr 文本、stdout 空);② 原子写失败走 §3——已按普通 check 输出后追加 stderr 行并 exit 1。
- **`--verdict` 下 stderr 默认无输出**:`--verdict` 抑制空目录/输入读取告警与所有已讨论的人读提示(数据进 JSON);仅 `--verdict-out`(不带 `--verdict`)时普通 check 的这些 stderr 告警原样保留。
- **`--verdict` 绕缓存**:见 §2;普通 check 缓存行为零变化(§148 既有断言不变)。
- **`--verdict` 与 `--proof-*` 互斥**:需要逐义务证明报告/SMT-LIB/证书/provenance manifest 时用证明工件模式;需要"诊断 + 义务摘要 + 信任项 + wasm 观察"的统一快照时用 verdict 模式。
- **hint 的边界**:`--verdict` 从不声称程序"已验证";只看 `proof_summary.proven/violated/unproven/unknown` 与 `assumptions` 即可复核它到底证了什么、信任了什么。

## 12. 实现/测试/修订

- 实现:`src/verdict.js`(纯构建/序列化 + 原子写辅助;`bin/ming.js` 按需 `lazyVerdict()` 加载);`bin/ming.js` 的 `cmdCheck`/`main`/`parseArgs`/usage。
- 测试:`tests/run.mjs` §149(`v149.1`–`v149.36`,**36 条**;临时目录 + 一次性 CLI 子进程,登记 `PAR_GROUPS` 组 3;含审查回归:M3022/部分入口失败、目录/多入口跨目录同名模块的 `module` 身份、导入模块 assumptions、假构造不误报、项目模式、空目录告警口径、源文件覆盖拒绝、含 `=` 的 `--verdict-out`、`--json` 错误路径 / `--watch` 互斥 / 无命令形态)。
- 文档:GUIDE §19 + 修订记录 v1.27.0;`docs/quickref.md` check 行内补旗标;README/AGENTS 计数由发布提交统一更新。
