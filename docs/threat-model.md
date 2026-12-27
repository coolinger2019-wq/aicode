# Ming 威胁模型（Threat Model）

> 适用范围：Ming 语言与工具链（v1.27.2 / `plan.md` §28–§31，2026-12-19 初版；2026-12-27 P0 批次修订）。覆盖 tree / VM / wasm 分层 / C 后端四条执行路径、AOT、web 目标、Node SEA、`ming-mcp`/LSP/REPL 工具面与 `.ming-cache`。
> 一句话：**Ming 面向 AI 生成代码，把 AI 当作潜在不可信的代码作者**；它由测试与差分 fuzz 支撑的承诺是"未声明效果编译期不可达 + 运行时授权 + 诊断/裁决可审计 + 值语义/确定性合同"，**不是**"程序一定正确"或"程序一定安全"。
> **这不是形式化证明。** 本文件不声称终止性、资源上界、无 UB、一般功能正确性。带数学味道的只有 QF_LIA 边界义务与线性证书，其范围与受信基座见 §4.3 与 `docs/proof-protocol.md` §7、§10.7。
> 约定：路径相对仓库根；每条能力陈述给出文件/符号/文档依据；任何一条若与代码不符，按 §6 修订本文，而不是把它读成承诺。

## 1. 威胁模型一句话

| 角色 | 假设 |
|---|---|
| 代码作者（人类或 AI，含恶意或被诱导的 AI） | **不可信**：可能写错逻辑、虚构 API、滥用权限、只满足测试表面 |
| 被执行的 Ming 程序 | 在声明的效果范围内可以做任何事；未声明效果编译期不可达（M3029）；参数化 `fs`/`net`/`exec` 另经静态包含（M3055）与运行时授权（M3054/M3056/M3057） |
| 宿主/驱动（`--host` 模块、MCP 客户端、REPL/LSP 调用方、浏览器嵌入方） | **可信**：`--host` 模块即同进程任意 Node 代码；MCP 客户端控制工具调用 |
| 运行时与工具链（Node/V8、OS、libc、编译器、构建工具） | **受信基座**：§3 逐项列出，不证明其正确 |
| 外部被调实现（`extern`/FFI、`--stub` 对端、`host fn` 实现、外部求解器） | **只被信任，不被证明**；签名/契约是否属实由提供方与集成方负责 |
| 构建与缓存环境（本地文件系统、`.ming-cache`、postject/npm registry） | 可信本地环境；不防御同机攻击者、恶意依赖或供应链 |

**边界一句话**：Ming 不信任 AI 写出的代码，但信任执行它的运行时、宿主与本地构建环境。

## 2. 承诺面与不承诺面

### 2.1 只声称可被 `tests/run.mjs`、差分 fuzz、独立审查证实的性质

- **跨引擎一致**：`tree`（`--tree`）、字节码 VM（`--no-wasm`）、VM+wasm（默认）、C 后端（`ming cc`）在各自支持面上输出、panic 首行、退出码 101 一致；回归锚 `tests/run.mjs` 分节、`tests/fuzz.mjs`（树 / VM+wasm / VM-only / C 腿差分）、`tests/support_matrix/run.mjs` 逐格实测、`docs/support-matrix.md`。历史缺陷（如 #90 C 实参求值序）即由这些门抓出后修复（`docs/plan.md` §5.1）。
- **诊断码稳定与协议**：已发布诊断码不改号；`--json` 字段只增不改；panic 退出码 101；`docs/stability-contract.md` §2 P1–P8（语法/类型、效果、内置签名、诊断码、CLI/`--json`、AOT wire、值语义/确定性/panic 首行、污点系统）。
- **效果门禁**：无 `with` 的函数在类型层不可触达危险面；调用方须声明被调方效果，否则 M3029；闭包继承创建处效果（`docs/quickref.md` §7；`src/checker.js`）。参数化效果另有静态包含 M3055 与运行时强制 M3054/M3056/M3057（`src/interp.js`，C 已发射面见 §3）；**P2-3a 起 fs 路径匹配先做词法规范化**（`\`≡`/`、`.`/`..` 折叠、目录自匹配、win32 ASCII 大小写；前导 `..` 模式不向上逃逸；C 授权表显式长度防 NUL 截断；三腿一致；POSIX 字面反斜杠别名残余与符号链接/junction/8.3 已知洞见 §4.5）。参数化 `net` 的 host/scheme 在初始门与每次重定向（直连手动跟随 ≤20 跳 / 代理 ≤6 跳；N-1 已修）都复核；userinfo `@` 一律 fail-closed；跨 origin 剥离 `Authorization`/`Cookie`/`Proxy-Authorization`（端口不进授权维度，同 host 跨 port 允许）。
- **值语义与确定性**：赋值/传参/返回/闭包捕获/容器元素深拷贝；Map 插入序、求值序确定、整数溢出/除零/移位越界 panic（M4002/M4004）；无隐式转换、无 null、无真值化（`docs/quickref.md` §3–§4；stability P7）。**已知例外 #80**：`Vec.slice`/`Vec.filter` 返回容器在绑定前与源共享元素（未绑定的内联链式会写穿源 Vec），已裁决维持文档限制（§4.1；`GUIDE.md` §10）。
- **污点门禁**：`Untrusted[T]` 编译期标签；污值进未显式接受 Untrusted 的槽 → M3049；洗白通道 → M3050；净化器只有 `std.unstr.sanitize_path` / `sanitize_cli_path`（`docs/quickref.md` §17；`src/checker.js` `mkUntrusted`/M3049 发射面）。
- **静态边界义务**：仅对"已采集"的 QF_LIA 索引边界义务报 `proven`；`proven` 不消除运行时 M4003 检查；`--proof-format cert` 的线性证书可被第三方按 `docs/proof-protocol.md` §10.2 的冻结判据独立复核（`tests/cert_check.mjs`、`tests/z3_check.mjs`）。
- **可审计输出**：稳定诊断（code/severity/message/hint）、`--json`、`--proof-report` / `--proof-format smt-lib|cert` / `--proof-manifest`、`ming explain`/`ming effects`、测试与审查记录（`docs/release-checklist.md`、`plan.md` 审查波次记录）。
- **自动化门**：`tests/docs_check.mjs` 校验版本三处/README 最新版本/工具数/能力矩阵计数；`tests/support_matrix/run.mjs` 逐格比对；`node tests/run.mjs` 全量回归每次全跑无分节过滤（`AGENTS.md` §5）。

### 2.2 明确不承诺

- **终止性**：不证明也不保证程序终止。死循环只受 `--max-steps` / `--max-ms` 配额约束，默认 `maxSteps=Infinity`（`docs/web-target.md` §10 也如实写明页面可被死循环卡到墙钟熔断）。
- **资源上界**：`--max-alloc` / `--max-steps` / `--max-ms` / M4011/M4012/M4018 是**执行配额与拒绝语义**，不是内存/时间上界；wasm bump 堆不回收，配额放大时驻留随拼接总量增长（`docs/plan.md` §5.1 #48/#49 口径）；宿主/OS 资源不受控。
- **一般功能正确性**：类型检查通过、`proven`、`ming check` 退出 0 都不代表实现满足意图；契约/测试本身可能写错或写弱；AI 写出的逻辑仍可能错。
- **无 UB 证明**：`unsafe`/`Ptr`、`asm`、`extern`/FFI、C 后端产物直接触碰进程级未定义行为——悬垂/越界解引用是进程级 UB，Ming 不捕获（`AGENTS.md` §9；`docs/quickref.md` §7）。V8/Node 自身缺陷同样不在保证内。
- **侧信道**：不承诺时间/缓存/内存/网络侧信道防护，不提供常量时间语义；`net` host 授权不做 DNS/重绑定建模。
- **恶意源码/依赖/构建环境**：Ming 不提供 OS 沙箱；程序按声明的效果（`io`/`fs`/`net`/`env`/`proc.exec` 等）可使用进程权限；不防御恶意依赖、构建脚本、`--host` 模块、postject/npm registry、被篡改的本地缓存或产物。
- **运行时正确性**：不证明 Node/V8、WebAssembly 引擎、浏览器、libc/POSIX/Winsock、文件系统/网络实现或硬件正确。
- **C 后端/libc/外部依赖正确性**：C 后端只对 eligible 形态发射；生成的 C 依赖 gcc/clang、libc、系统 socket、动态库符号（`src/cbackend.js`；`docs/support-matrix.md`）；这些层的错误无证明。
- **wasm 宿主实现正确性**：`src/vm.js` 的 `ming.*` 宿主导入、`src/webtarget.js` 的浏览器 glue 与 WebAssembly 引擎均受信。
- **完整编译器正确性**：lexer/parser/checker/compiler/opt/wasm/C 发射器与优化 pass 未被证明正确；fuzz 是有限抽样，且差分 fuzz 无法发现多引擎共有的同一误解（§4.2）；已登记未修项见 §4.1。
- **非承诺面（stability N1–N7）**：性能数字、wasm 资格覆盖面、C 后端支持子集、LSP 能力面、非 panic 消息措辞细节、内部字段/内部表示、资源配额估算细节——都不构成合同（`docs/stability-contract.md` §3）。

## 3. 可信基清单（Trusted Base）

| # | 信任项 | 我们信任什么（仓库依据） | 后果 / 边界 |
|---|---|---|---|
| 1 | Node.js / V8 与 JS 语义 | `package.json` `engines.node >=18`；tree/VM 以 JS 实现（`src/interp.js`、`src/vm.js`），依赖 Number/IEEE-754、BigInt、GC、调用栈。递归守卫：parser 表达式深度 120（`src/parser.js`，按 Node v24/win32 实测，`AGENTS.md` §9）、引擎 250 层栈守卫（部分平台可能晚于 V8 原生栈耗尽，tree 以 RangeError 兜底 M4005）；CI 矩阵覆盖 Node 18（EOL，仅冒烟）/20/22/24（§4.6） | V8/Node 算术、GC、栈行为错误会直接成为 Ming 行为；跨平台深度守卫不承诺先于裸崩 |
| 2 | Node 内建模块 | `node:zlib`（`std.compress`，`src/interp.js` 顶部 import，ADR-036 §4.3/D8）、`node:fs`/`node:net`/`node:http`/`node:https`/`node:child_process`/`node:worker_threads`/`node:crypto` 等随 Node 分发的实现；`std.compress` 不承诺跨 Node/zlib 版本压缩字节相同 | Node/OS 的 I/O、网络、压缩、加密语义即 Ming 的语义；代理/Linux/Windows 差异不在 Ming 证明内 |
| 3 | 四条执行路径 | tree：`src/interp.js`（生成器化求值，`--tree`）；VM：`src/compiler.js` 字节码 + `src/vm.js`（`--no-wasm`；默认叠 wasm 层）；wasm 层：`src/wasm.js` 发射 + `src/vm.js` 的 `WebAssembly.Instance` 与 `ming.*` 宿主导入（`tryWasm`）；C 后端：`src/cbackend.js` 内联 C 运行时发射（**无独立 `src/cbridge` 模块**；`src/bridge.js` 是契约桩提取/核对，不是 C 运行时），需 gcc/clang，`--target` 由 `src/crosstarget.js` 选工具链 | 四条路径各自的实现都属受信基座；一致性由测试/差分 fuzz/支持矩阵实测，不是证明；C 与 wasm 只覆盖各自资格子集 |
| 4 | wasm 资格分析单一来源 | `src/wasm.js` 的 `WasmCompiler.analyze(opts)`；`analyzeEligibility(check, compiled, opts)` 与 `tryCompileWasm` 复用同一分析（`wasmLayerStatus` 同源）；wasm 路径**不传**扩展旗标（严格拒绝 `ffi`/`unsafe`/`asm`/`fs`/`net`），C 后端才传 `ffi`/`unsafe`/`asm`/`fsEffects`/`netEffects`（`src/wasm.js` `analyze` 注释；`AGENTS.md` §6） | 资格可扩可缩（stability N2）；两种路径用同一分析器是纪律，不是对分析器本身的证明 |
| 5 | host fn / async / host future 桥 | 语法 `host fn ...;`（`src/parser.js` `parseHostFn`）；`ming run --host 模块.mjs` 的默认导出提供实现；`src/interp.js` 基类（`hostArgToJs`/`hostResultToJs`/`hostRejectMessage`/`hostPendings`/`checkAbandonedHostFutures`）与 `src/vm.js` 蹦床、tree 生成器驱动共享协议；错误码 M4018/M4020/M4024/M4025/M4026（`docs/quickref.md` §7） | 宿主 JS 实现与 Promise 行为受信；挂起语义受"嵌套 driver 禁区"M4024 限制；tree 与 VM 对 host port 返回宽度校验存在**已登记差异**（`plan.md` §22.9 #1），待独立 ADR 裁决；C 后端对 host fn 具名拒绝（`src/cbackend.js` `Unsupported(' host fn')`）；wasm 对含 host fn 的程序具名回落（`wasmLayerStatus`） |
| 6 | `Untrusted` 污点模型与参数化效果授权表 | 编译期类型标签 `{k:'untrusted', el}`（`src/checker.js`；`mkUntrusted`；来源/投影/sink 见 `docs/quickref.md` §17）；运行时擦除。参数化效果：`with fs(...)`/`net(host=..., scheme=...)`/`exec(allow=[...])`，静态包含 M3055，运行时 `src/interp.js` 的 `fsFrameAuth`/`netFrameAuth`/`execFrameAuth`、`fsGate`/`netGate`/`execGate`（唯一入口 `callStd`）；C 已发射面在 `src/cbackend.js` 为逐函数授权表（`netAuthTables`/`fs_auth_*`/`net_auth_*`，ADR-023/024/025）；fs 匹配单源 `src/checker.js` `fsNormPath`/`fsPatternOf`/`fsPatternMatch`（P2-3a），C 侧 `ming_fs_norm`/`ming_fs_match` 逐行镜像 | 裸效果名 = 无界授权；污点仅防"未净化的外部值直入 sink"，不防逻辑漏洞（§4.5）；授权是规范化字符串/模式匹配（不做 realpath/符号链接解析），不是 OS 级隔离；`exec` 的 C 面不在支持清单 |
| 7 | `extern fn` / FFI | `extern "库" fn 符号(...) -> ...;`，隐含 `ffi` 效果；C 后端 `dlopen`/`dlsym` 真调用（`src/cbackend.js`）；JS 引擎拒绝调用（GUIDE v0.42 条目 M4001）；extern 的 `str` 返回必须写 `-> Untrusted[str]`（M3049）；i64 等数值返回不受此限（C4 基础面）；GUIDE §18 明确"类型系统不校验 FFI 语义，**签名即承诺**"；C `strlen` 语义导致内嵌 NUL 静默截断（`GUIDE.md` v0.43/§18；`docs/plan.md` §5.1 #55） | 动态库、ABI、符号签名与返回内容全部受信；不防御恶意本地库、符号劫持或 FFI 内存错误 |
| 8 | `unsafe` / `asm` / `std.mem` | 仅 `ming cc` 真实执行（C5/C6 旗标仅 cc 路径传入 `analyze`）：`with unsafe`+`Ptr`+`std.mem.alloc/free`（C 后端 malloc/free）、`asm { ... }` 内联汇编；tree/VM 与 wasm 回落 VM 在执行到 `std.mem`/`Ptr`/`asm` 时以 M4016/M4017 panic（`AGENTS.md` §9；`docs/quickref.md` §7；`src/interp.js`） | `std.mem.alloc` 失败复用 M4011；悬垂/越界解引用是进程级 UB，Ming 不捕获、不证明；内联汇编依赖目标编译器的汇编语义（支持矩阵探针 13 在非 x86-64 上如实报红） |
| 9 | AOT 产物与 `ming build` | `src/artifact.js` `serializeArtifact`/`deserializeArtifact`/`validateArtifact`（结构/索引/wire 值/跳转面校验，稳定诊断"不是 Ming 字节码产物"）；`bin/ming.js` `ming build` 产出 `dist/`（`app.bytecode.json` 字节码或 `app.ming` 源码回退 + runtime + launcher，`VMInterp.fromArtifact`）；回退源码模式形态：net / `with sync` / unsafe / eval / asm / async（含 host 端口）/ 含 `test` 块（`docs/quickref.md` §18；`docs/support-matrix.md` ↩️ 列） | 产物/构建缓存是本地文件，**无签名、无来源认证**；`validateArtifact` 只保证结构健全，不保证未被篡改；AOT 只省编译不改变引擎语义，仍跑在 Node 上；构建缓存键含 `compilerSourceHash` 与 Node 主版本（`bin/ming.js`），但产物可信仍依赖本地文件系统 |
| 10 | Web 目标 `ming build --target web` | `src/webtarget.js`：输出自包含 `index.html` + `ming-web.js`（ESM）+ `app.wasm` + `program.json`；资格分析/`tryCompileWasm` 复用 `src/wasm.js` 单一来源；浏览器 glue 实现 `ming.*` 导入并以 `src/vm.js` 为权威对照；纯 wasm 计算，无 io/fs/net | 受信基座 = 浏览器 JS/WebAssembly/BigInt 引擎 + glue；**未在真实浏览器端到端实测**（`docs/web-target.md` §10：Node 24 模拟 DOM/实例化）；panic 无位置行（span 未随产物导出）；默认配额可被死循环拖到墙钟熔断；严格 CSP 需允许 inline 或外部 ESM 托管 |
| 11 | Node SEA 单可执行 | `scripts/build-sea.mjs` + 自写打包器 `scripts/esm-bundle.mjs`；产物 = 复制的 `node.exe` + 注入 blob（Node 24 经 postject；Node ≥25.5 内置 `--build-sea` 分支按文档实现但未本机实跑），**仍链接并内嵌 Node 运行时**；`docs/sea.md` §6–§7 | 未签名（签名损坏警告）、主脚本为明文 JS 可提取、assets 运行时解包到 `os.tmpdir()/ming-sea/<hash>`（同机可写者可篡改）、`MING_POSTJECT`/`npm install postject` 属构建期信任、仅宿主平台构建、`perf` 不可用、`init`/`bridge`/`--stub` 等未在 SEA 下系统测试 |
| 12 | `ming-mcp` / LSP / REPL 工具面 | `bin/ming-mcp.js`（stdio JSON-RPC 2.0；7 个工具 `ming_check`/`ming_run`/`ming_test`/`ming_api`/`ming_explain`/`ming_effects`/`ming_doctor`，经 `spawnSync(process.execPath, [bin/ming.js,...])` 直传 argv（Node 默认不经 shell）调 CLI、剥离子工具链 `MING_*` 观测/控制变量、超时与 8 MiB 输出上限，`docs/mcp.md` §6–§7）；LSP `src/lsp.js`（stdio JSON-RPC，`Content-Length` 按 UTF-8 字节计）；REPL `src/repl.js` | 工具面不是沙箱：`ming_run`/`ming_test` 执行被调代码，继承启动 cwd 与用户权限；MCP 客户端/IDE 被视为可信调用方，不防御恶意客户端；同步顺序处理、不可运行中取消；LSP/REPL 仅开发期便利，无认证/隔离承诺 |
| 13 | `.ming-cache` 检查/编译缓存 | 检查缓存 `src/checkcache.js`：仅普通 `ming check` 显式普通文件 + 允许旗标 `{json, deny-warnings, warn-unproven-index}`；键 = sha256(schema + `VERSION` + cwd + 输入展示路径 + 归一旗标)，记录含 `deps:[{path,sha256}]`（入口 + 全部已加载模块）与回放的 stdout/stderr/exitCode；命中前重算 deps sha256；损坏/写失败静默回退；`--no-cache`/`MING_CHECK_CACHE=0` 禁用（`plan.md` §27.1；`GUIDE.md` §19） | **可陈旧边界**：键不含 `compilerSourceHash`（只含 `VERSION`）；同版本改 `src/` 或依赖未列入 `deps` 时可能命中旧记录；缓存是普通本地文件，不签名不认证——能改 `.ming-cache` 的同机攻击者已等价于控制本地环境。构建缓存/自举工具缓存键含 `compilerSourceHash`（`bin/ming.js` `compilerSourceHash`），但同样只是本地文件 |
| 14 | `--stub` 桩契约与桥 | `src/bridge.js`：`loadStubs`/`parseMingi`/`checkExternsAgainstStubs`（同名 `extern fn` 签名失配 → M3052）、调用点 requires 满足性（M3053）；`bridge extract --from ts|py|rust` 是确定性 JSDoc/文法启发式提取（非完整 AST，不调 NLP/LLM）；`docs/bridge-protocol.md` §1、§4.4、§5–§6 | 桩是**声明性工件**：只核对签名/候选契约，**不验证外部实现**；无同名桩的 extern 零报告；extern 效果是元数据只注记不核对；桩/签名本身不可信时 check 仍可能通过；外部实现正确性完全由提供方负责 |

> C 面/宿主面当前**不完整**：`fs.metadata`、`http_request`/`serve`、match-on-Result、`Vec[u8]`/`Vec[str]` mut/for-in、https TLS、代理、lstat 语义批、桥 3/4、async net、host fn 的 C 发射等均登记为未做/拒绝（`AGENTS.md` §10 "已登记不做"；`GUIDE.md` §18；`docs/support-matrix.md`）。C1 拒绝是具名 fail-closed（`C1 不支持该程序形态: ...` exit 1），不是静默错译。

## 4. 已知洞、不设防与覆盖边界

### 4.1 已登记的语义缺陷与跨引擎差异（以仓库台账为准）

- **总台账**：`docs/plan.md` §5.1（2026-11-11 起的 code-review/安全审计/多轮审查逐项登记，已修项保留为回归锚；**仍有"登记未修"行**）；`plan.md` §22.9（本轮故意不修的已知项）。**机器可读索引**：`docs/known-defects.json`（`node tests/known_defects.mjs` 校验；§159；状态以该台账为准）。本文不复述全部，只列威胁模型相关的代表项，引用前请以仓库当前文本核实（部分行号/状态会随修复演进）。
- **#80 — `Vec.slice`/`Vec.filter` 浅拷贝元素（已裁决维持文档限制，R-3/2026-11-22）**：返回容器在绑定前与源 Vec 共享元素；绑定变量后按值语义深拷贝隔离；未绑定的内联链式使用（如 `v.slice(0,1)[0].push(2)`）会写穿源 Vec（`GUIDE.md` §10；`docs/plan.md` §5.1 #80）。因此"所有操作都深拷贝"是**有例外**的简化表述。
- **wasm/C 与解释器差异（已修与残留）**：`docs/plan.md` §5.1 #48/#49 的 wasm `str_cat`/`std.str.join` 分配计费不一致已修（v0.59.0），但同条目登记的 **BMP 口径差异**（wasm `str_len` 码点数 vs interp UTF-16 长度，代理对每字符差 1）与 **`--max-alloc` bump 堆不回收、驻留随拼接总量增长**继续有效；已登记未修行包括 #74/#75（ctor 值重赋值假阳性、无载荷变体作值不对称）、#76（print 插值段 Call 被 C1 误拒）等。**#77**（module const 字符串拼接/通用 const 初始化绕过 VM 分配计费；v1.27.2 已修，§160 回归：编译期 owner 标记 `constBilling` + VM 首次 `OP.CONST` 物化重放到同一 `chargeAllocBytes` sink，计量口径=按运行时首次物化/与 tree 一致；优化器守卫 + AOT artifact additive `constBilling`）、**#59**（wasm→wasm 直调 panic 栈缺内层 Ming 帧；v0.65 已修，三引擎完整 stderr 逐字）与 **#71**（lambda 体内 `continue`/`break` 的 checker 漏洞；v0.79 已修，§82 有回归）、**#58**（mut Vec 元素写越界 panic 位置：JS 引擎 v0.64 已修——compiler SETINDEX span 对齐、三引擎 panic 位置逐字；cc 侧语句列/后缀残留 v0.83 收口——vec_set 表达式级 span + 去 flavor 读后缀，§90 v90.11/v90.12 回归）、**#93/#94**（v1.02.5：C 比较/f64/位运算二元操作数按源码序物化；`<<=`/`>>=` 语法面 M2001 锁定 + cbackend/wasm 白名单死分支删除 + compiler 显式防御断言，§115 v115.34–v115.40 回归）属**已修回归锚**，不再算未修。**R2**（`Map[i64,*]` 键迭代/显示；v1.27.2 已修，§158 回归，`docs/adr-036-std-expansion.md` §8 裁决；整数键显示为整型并保留窄键位宽/符号、`Map[f64,*]` 整值键仍浮点、wire `kt` 使 AOT/spawn 跨边界保型而旧 wire 缺省保持旧行为、`Set-on-Map[i64,bool]` 自此纳入承诺）同列已修回归锚。已修项（如 #90 C 调用实参求值序、#48/#49 wasm 分配计费）保留回归断言。
- **tree 与 VM 的 host port 差异**：`plan.md` §22.9 #1——tree 的 `callHostPortTree` 与基类 `hostReadyValue` 对返回值的 64 位宽度校验**不等价**（tree 做校验、VM 注入路径不做），统一会改变语义，需独立 ADR 裁决；不是"已保证三引擎一致"的面。
- **C 引擎能力差（不是 bug，但不可当三引擎相等）**：`GUIDE.md` §18 与 `AGENTS.md` §10——C 腿无重定向跟随、无代理、https 无 TLS 返回具名 `Err`、`http_request`/`serve` 拒绝、`fs.metadata` 拒绝、match-on-Result 拒绝等；panic 只复刻首行（`AGENTS.md` §9；差分与测试均按首行比对）。
- **C 后端 panic/API 登记的残余**：#76（print 插值段某些 Call 被 C1 误拒）等见 `docs/plan.md` §5.1；`docs/support-matrix.md` 是当前逐形态事实表（21 形态 × 5 列，v1.27.2/Node 24.11 于 2026-12-27 重生成，会随版本重生成）。
- **REPL `let` 陷阱**：#60（`let x = 1;` 在 REPL 静默成功但不入持久声明集，下一行引用报 M3001；`src/repl.js`；`docs/plan.md` §5.1），属已知交互缺陷。

### 4.2 差分 fuzz 覆盖 ≠ 语义证明

- `tests/fuzz.mjs` 的 oracle 是"同一随机程序在多后端输出一致"（stdout + 退出码 + 错误码），不是独立语义规格；**多引擎共享的同一误解**可整体通过。
- 生成器有形态盲区：历史事故——VM 复合赋值窥孔 bug 曾因早期生成器不生成 `+=` 漏网，v0.51.6 才进生成器；v0.88 后又扩了副作用子表达式（`--side-prob`）、`wide` 族（`std.base64`/`utf8`/`unicode`/`compress`/`flag`）等（`tests/fuzz.mjs` 头注释；`AGENTS.md` §9）。当前仍不能穷举所有语言形态与 panic 路径。
- 常规门：`node tests/fuzz.mjs --seed 44044 --count 40`（README 状态：三种子 44044/777/20261 × 40 零分歧，指特定版本/运行）；CI 另有 `--count 25` 与 nightly 固定三种子 + 随机种子各 × 120（随机种子由 `nightly-random` job 生成并打印到日志）；`tests/proof_fuzz.mjs` 100/300 例以独立反例求值器核对证明器，覆盖也是抽样。`tests/bench.mjs`/覆盖率是信息性观测（`AGENTS.md` §5；README 状态），不是门。

### 4.3 静态证明只覆盖"已采集"的 QF_LIA 边界义务

- `ming check --proof-format smt-lib` / `--proof-report` 只覆盖**已采集**的索引边界义务（`i64` 索引、`Vec[i64]` 等有限面）；`docs/proof-protocol.md` §7 列出**静默放弃**面：`while`/`loop`、非直线体、嵌套 `for`、脏循环、`||`/`!=`/非线性叶、不可线性化区间、`mut Vec` 参数、非 `Vec[i64]` 元素、别名重绑定、本地函数、requires 自相矛盾（负环→整函数跳过）、变量总数 >12；"**义务未采集 ≠ 已证明**"。
- **`proven` 不消除运行时检查**：M4003 边界 panic 原样保留（证书/证明只报告，不改运行时语义）。
- **证书只证数学一步**：`--proof-format cert` 只覆盖"已采集义务中判定来源为单一负环的 `proven` 方向"，无单一负环的 `proven` 以 `; 无证书:<原因>` 具名跳过；`docs/proof-protocol.md` §10.5 的**不承诺**清单、§10.7 的受信基座（AST→线性形式含 `||`/非线性丢弃、线性形式→文本、约束→引用、源码→义务、运行时安全）均不经证书检验。证书不是"程序正确性证明"。
- **外部求解器/Z3 验证**：`tests/z3_check.mjs` 只证"Ming 输出的 SMT-LIB 可被 Z3 逐块消费并与内部判定对照"（CI `z3-verify` job）；Alethe 不是 Ming 的产出、不进入构建链/CI 门槛（proof-protocol §5、§6.4）。
- **静态证明面不含本地函数**（`AGENTS.md` §9；运行时契约 M4015 仍执行）；证明面不含一般功能契约、终止性、内存安全、效果或污点（污点/效果属 checker 另行检查，非 SMT 证明）。

### 4.4 wasm 静默回落与资格/支持的可见性

- `tryCompileWasm` 失败返回 `null` 不报错；**默认只有静默回落**。可见手段：`--strict-wasm`（或 `MING_WASM_STRICT=1`；eligible>0 回落 → exit 2 并点名函数/原因，与 `--tree`/`--no-wasm` 互斥）、`MING_WASM_DEBUG=1`（`[wasm] fn <名字> OK`/`REJECT`）、`run --json` 的 `wasm_status`（`docs/quickref.md` §18；`src/wasm.js` `wasmLayerStatus`；`AGENTS.md` §9）。
- 符合资格（shape）但发射期拒绝的形态（数值 `VecLit`、`MapLit`、`Vec/Map.len` 等非直接调用、带上下标元素写、闭包/本地函数/泛型/窄型 let/契约等）会**整模块**回落；web 目标则把 `tryCompileWasm` 返回 null 具名化为 `MING_WEB_E_WASM_COMPILE`，不静默丢函数（`docs/web-target.md` §4、§10）。
- 资格面是可扩可缩的非承诺面（stability N2）；`--strict-wasm` 通过也不代表 wasm 路径是安全的——它只说明"有函数被 wasm 编译并执行"，安全/一致性仍靠 §3 的受信基座与 §4.2 的测试。
- C 后端资格经同一 `analyze` 但传扩展旗标，支持面以 `docs/support-matrix.md` 与 `C1` 具名拒绝为准（stability N3）。

### 4.5 授权与污点模型不设防的面

- **无界设计（P2-3c，2026-12-27；效果授权粒度总表）**：参数化授权**仅** `fs` / `net` / `exec` 三域；其余效果只有整体能力门禁（`with` 声明与逐层传播 M3029/M3055），**没有参数化授权维度——显式无界是设计选择而非遗漏**。裸效果名（`with fs` / `with net` / `with proc` / `with exec` 等）不写参数即无授权检查（`src/interp.js` `fsGate` 等仅在活跃授权集非 null 时触发；`docs/quickref.md` §7）。
  | 效果 | 参数形态 | 授权粒度 / 无界说明 |
  |---|---|---|
  | `fs` | 位置 `fs("路径模式")`（精确路径 / 目录前缀尾 `/` / 尾 `/*` 或 `/**`） | 路径模式授权（M3054 运行时 / M3055 静态；P2-3a 词法规范化）；裸 `fs` 无界；仅位置形态，`fs(host = ...)` 键名形态 M2008 |
  | `net` | 键名 `net(host = "...", scheme = "...")`（scheme 可选） | host 精确 + scheme 第二维（M3056）；端口不进授权维度；裸 `net` 无界；`net.serve` 不在出站门；仅键名形态，`net("...")` 位置形态 M2008 |
  | `proc` / `exec` | 键名 `exec(allow = ["git", ...])`（`exec` 是 `proc` 域的参数化拼写，`required proc ← with exec`） | **P2-3b**：无空白条目 = legacy argv 首参基名精确 allowlist（参数不限）；含 ASCII 空白条目 = 精确 argv 模板（按 ASCII 空白切分、首 token 基名 + 参数逐项相等，无引号/转义/通配；空串/纯空白条目永不匹配；参数含空白不可表达 = fail-closed）——M3057；条目间 OR；空数组 = 全拒；静态包含 M3055（legacy 基名条目覆盖同命令模板，模板仅覆盖相同模板/不被基名反向覆盖）；裸 `proc` / 裸 `exec` 无界；`proc("...")` / `exec("...")` 位置形态 M2008 |
  | `io` | 无（整体能力） | stdout/stderr/stdin；无有意义的授权键，显式无界；带参 M2008 |
  | `time` | 无（整体能力） | 时钟/睡眠；无有意义的授权键，显式无界；带参 M2008 |
  | `env` | 无（整体能力） | 整个进程环境读写，显式无界；带参 M2008。**`env("KEY")` / `env(allow = [...])` 键级 allowlist 未实现，登记为独立 ADR 候选（P2-3c 不预支；当前一律无界；宿主/MCP 可在子进程侧清理环境）** |
  | `rand` | 无（整体能力） | 随机数/seed（`rand.seed` 可确定性化）；显式无界；带参 M2008 |
  | `crypto` | 无（整体能力） | 算法/密钥/数据皆实参，无密钥库概念，参数化只会是装饰；显式无界；带参 M2008 |
  | `sync` | 无（整体能力） | 并发/worker 能力；资源由宿主/通用配额约束，不是授权维度；显式无界；带参 M2008 |
  | `eval` | 无（整体能力） | 运行期再编译 Ming 源码：实际能力即任意代码执行，无可信静态白名单、无沙箱；显式无界；带参 M2008 |
  | `ffi`（`extern fn` 隐含） | 无（整体能力） | C/FFI 信任边界；显式无界；带参 M2008 |
  | `unsafe` | 无（整体能力） | 仅 C 原生执行；进程级 UB 信任面；显式无界；带参 M2008 |
  | `asm` | 无（整体能力） | 仅 C 原生执行；内联汇编信任面；显式无界；带参 M2008 |
  | `async` | 无（整体能力） | 调度/挂起能力，非资源授权维；显式无界；带参 M2008 |
  | `host` | 无（整体能力） | 宿主端口（`--host` 任意 Node 代码，拥有进程全部权限）；显式无界；带参 M2008 |

  语法边界：参数必须是纯字符串字面量（非字面量 M2001）；**非参数化效果带参（位置或键名形态）与参数形态错配一律 M2008[invalid-effect-param] 拒绝**（`env("K")`/`io("x")`/`rand(allow = ["x"])`/`unsafe("x")` 等；`net("...")` 位置形态与 `fs(host = ...)` 键名形态同 M2008），解析层错误消息具名只列 `fs("路径模式")` / `net(host = "...")` / `exec(allow = [...])` 三种合法参数形态（`src/parser.js` `validateEffectParam`/`parseEffectNamedParams`，§164 v164.17–18 锁定）。
- **fs 授权是词法规范化路径模式（P2-3a 已修 `..`/分隔符/目录自匹配；符号链接等仍不设防）**：`fsNormPath`/`fsPatternOf`/`fsPatternMatch`（单一事实来源 `src/checker.js`，`src/interp.js` `fsGate` 与 C `ming_fs_norm`/`ming_fs_match` 三腿一致）在匹配前做纯字符串词法规范化：`\`≡`/`、重复分隔符折叠、`.` 丢弃、`..` 回退前段、相对保留前导 `..`、绝对/盘符 `X:/`/UNC `//server/share` 根处钳制、**win32 仅 ASCII 大小写折叠**（POSIX 大小写敏感）；目录模式 `dir/`/`dir/**` 含目录自身，`/*` 仍仅直接子项；NUL/畸形 fail-closed；消息展示原始请求路径与原始模式。**已关闭（安全修复，stability §4.2 例外，§164，plan §33）**：`fs("data/")` 下 `data/../secret.txt`、混合分隔符 `data/.\..\secret.txt` 等字面前缀绕过（旧行为 allow → 新行为 M3054 exit 101，C 腿首行对齐；静态 M3055 同步归一）。**已关闭补齐（P2-3a 复核修复）**：① 前导 `..` 目录/子项模式不再向上逃逸——`fs("../")` 覆盖 `../x` 但拒绝 `../../x`（余段 `..` 或 `../...`），`fs("../*")` 拒绝 `../..`，`fsParamCovers` 同规则（`fs("../")` 不覆盖 `fs("../../")`）；② C 模式授权表携带显式字节长度（`fs_auth_*_len[]` + `sizeof` 字面量与 `cstr` 的 `\000` 转义），`ming_fs_match` 按长度扫描并在内嵌 NUL 处 fail-closed（`fs("data/\0")` 不再被截断成 `data/` 目录授权）；C 消息打印含 NUL 模式时标准 stdio 仍止于 NUL（仅显示差，判定按长度）；③ UNC 前缀种类显式跟踪：仅 2 字符盘符相对路径无分隔连接，UNC `//server/C:/...`/`//?/C:/...` 始终以 `/` 连接后续段（JS/C 一致，`//server/C:/a/` 不匹配 `//server/C:a/x`）。**仍不设防/已知洞（P2-3a2 独立 ADR 登记）**：**符号链接/junction/reparse point、8.3 短名与长名拼写、大小写只做 ASCII 折叠（非 Unicode 大小写折叠）**——不做 `realpath`/文件系统查询，因此授权前缀内指向外部的符号链接仍可逃逸（TOCTOU 同理）；`sanitize_path` 仍只是拒绝式校验（`docs/quickref.md` §17），不是符号链接防线。**POSIX 字面反斜杠别名残余**：所有平台匹配层把 `\` 当分隔符（`\`≡`/`），POSIX 上名字含字面 `\` 的文件/目录因此会被按路径分隔符归一（例如 `fs("data/")` 下原始 `data\x` 归一到 `data/x` 被视为授权内）；这不是跨前缀越权的 `..` 逃逸，但属文档化残余——POSIX 上使用参数化 fs 时应避免含 `\` 的文件名（推荐先过 `sanitize_path`）。**模式后缀分类仅认原始 `/`**：`/**`、`/*`、尾 `/` 是目录/通配形态；`fs("data\\")` 是精确路径 `data`（不是目录前缀），匹配前 body 内的 `\` 仍按分隔符归一。
- **net 授权（N-1 已修，2026-12-19 后续提交；§150；C 授权门 parity P2-3e 2026-12-27，§164 v164.15–16）**：`netGate` 用 `urlHostOf` 的 authority 切片（`://` 后至首个 `/`、`?`、`#`；`@` userinfo 一律 fail-closed），端口不进授权维度，不做通配/子域；host/scheme 比较大小写不敏感（展示原文）。C 授权门 `ming_net_authorize`/`ming_net_url_host` 逐项镜像上述口径（authority `#` 边界、`@` 解析失败同码 M3056 首行逐字、host/scheme ASCII 大小写不敏感、端口不进授权），`ming_net_get` 的 scheme 判定同口径大小写不敏感。**初始门**在 `callStd` 连接前（worker 尚未创建）；**参数化 net** 的直连 worker 手动跟随（≤20 跳）与代理手工循环（≤6 跳）在**下一跳 fetch/proxyOnce 之前**对解析后的 `Location` 重核 host+scheme，失败由主线程复用 `netGate` 产生同码 M3056（span=调用点）；Location 空/缺失/不可解析 fail-closed；跨 origin（scheme/host/port 任一变化）剥离 `Authorization`/`Cookie`/`Proxy-Authorization`；裸 `net`（无参数）行为不变；C 后端不跟随重定向、`net.serve` 不在出站门内。历史：N-1（v1.27.0 披露的"仅初始 URL 检查"缺口）由独立安全复核实跑确认，修复后经 `review-netfix` 复核 PASS；userinfo 带端口绕过也在复核中闭环。
- **exec 授权只看命令基名**：`execGate` 取 argv 首参基名（末 `/` 或 `\` 之后）在 allowlist 内精确匹配（`src/interp.js`；`docs/quickref.md` §7），**不限制参数**；授权了 `git`/`make` 等即可通过其参数触发任意文件/网络动作（再叠加该进程继承的 OS 权限）。空数组 = 全拒。
- **运行时强制点覆盖**：tree/VM 的 `callStd` 单点；C 后端只对已真实发射的 fs/net 内建生成本地授权表并前置 `ming_fs_authorize`/`ming_net_authorize`（ADR-023/024/025；`src/cbackend.js`）；`proc.exec` 的 C 面不支持（C1）。wasm 路径不传 fs/net 旗标 → 带 fs/net 函数永不 wasm eligible；带 `with sync`/unsafe/eval/asm/async/host 的程序也有各自回退/拒绝口径。
- **污点是编译期标签、运行时擦除**：不是运行时 taint tracking，也不跟踪跨进程/跨语言后的值；只识别 `docs/quickref.md` §17 列出的来源/sink/投影/净化器；`mark`/`mark_json` 只标脏；没有 `sanitize_json`/`assume_clean`；`eval` 的 `Untrusted[str]` 实参直接 M3049 且无净化器。类型系统不校验 FFI 语义（`GUIDE.md` §18）。
- **`--host` 模块是任意 Node 代码**：它拥有进程全部权限，Ming 的静态检查/授权表对它无约束；宿主端口实现本身的可信性不在 Ming 保证内（§3 #5）。
- **`eval(src)`**：独立编译单元、失败一律 `Err`、嵌套 >64 层 Err、有 `eval` 效果门禁、serve handler/契约内拒绝、`ming build` 回退源码模式（`docs/quickref.md` §7）；但它是"运行期再编译 Ming 代码"，编译/执行仍受同一受信基座约束，不提供额外沙箱。

### 4.6 测试环境与平台假设

- **本机测量环境**：Windows + Node v24.11.0（`docs/sea.md`、`docs/vm-optimization.md`、`docs/support-matrix.md` 快照均为该机）；`package.json` `engines.node >=18`，零第三方依赖（`AGENTS.md` §6）；C 腿使用 `C:/w64devkit/bin/gcc.exe`（`AGENTS.md` §5）或 PATH 中的 gcc/clang。
- **CI 矩阵**（`.github/workflows/ci.yml`，以文件为准）：`test` job 的 `matrix.os = [ubuntu-latest, macos-latest, windows-latest]` × `node = [18, 20, 22, 24]`（12 组合）；**Node 18 的 `smoke=true` 走冒烟**（`docs_check` + check/run/test 抽样；不跑全量套件）——Node 18 已于 2025-04 EOL，仅保留为"旧引擎可启动、核心语义可执行"的冒烟级兼容信号，`engines.node >=18` 不收缩；Node 20/22/24 跑全量 `tests/run.mjs --parallel`；**所有矩阵节点**都跑 `perf --quick --gate`、wasm strict 存活、fuzz(25)、proof_fuzz(100)；`typecheck` job（ubuntu + Node 22，timeout 20m）用 `npm install --no-save --prefix .ming-cache/ts-tools typescript@5.9.3 @types/node@26.6.12` 安装固定版本开发工具并运行 `scripts/typecheck.mjs --tsc .ming-cache/ts-tools/node_modules/typescript/bin/tsc -- --typeRoots .ming-cache/ts-tools/node_modules/@types`（实跑 tsc 非跳过；TS 7.1.2 对现有非 strict tsconfig 报 13 个存量错误故固定 5.9.3，不写入 `package.json`、运行时仍零依赖）；`c-backend` job 仅 ubuntu/macos + Node 20（无编译器自动跳过 C 测试）；`docs-and-matrix` ubuntu + Node 20；`z3-verify` ubuntu + Node 22；`coverage` job（非 schedule，**windows-latest + Node 24**，timeout 50m；内层 `RUN_TIMEOUT_MS=40m`；与实测基线 win32/Node v24.11 同平台同主版本）跑 `node tests/coverage.mjs --json`（默认 `--parallel` 插桩全量）并由 `node tests/coverage_gate.mjs` 对 `tests/coverage.baseline.json` 做逐文件行/函数覆盖率棘轮（环境身份不符 `ENV_MISMATCH`/低于基线/缺文件/新增未登记 `src/*.js` → exit 1，不设覆盖率容差；`parseFailures` 仅信息展示不阻断；仅官方 upload-artifact 上传结果，不依赖 gcc）；nightly 仅 ubuntu + Node 22（固定三种子 44044/7/2026 ×120 与 proof_fuzz 300）；`nightly-random` job（仅 schedule，ubuntu + Node 22）用 bash `$RANDOM` 生成 6 位随机 seed、打印到日志/step summary 后跑 `tests/fuzz.mjs --count 120`（PR/push 的 `test` job 固定种子 44044×25 / proof 100 不变）；`perf-trend` job（非 schedule，ubuntu-latest + Node 22，timeout 15m）先跑 `node scripts/perf_trend.mjs --self-test`，再 `node bin/ming.js perf --quick --json > perf-current.json`（不带 `--gate`），由 `node scripts/perf_trend.mjs perf-current.json tests/perf.baseline.json --threshold 20 --warn-only --json > perf-trend.json` 与基线做相对阈值比较（默认 20%；跨机/跨 Node 相对差异仅 WARN、exit 0 不阻断 CI；脚本自检失败、perf 采集失败、JSON 缺失/损坏/schema 不符仍 exit 2 使 job 失败），并用官方 `actions/upload-artifact@v4` 上传 `perf-current.json`/`perf-trend.json`（artifact `perf-trend-<run_id>`，保留 7 天）；原 `test` job 的绝对上限门禁 `ming perf --quick --gate` 不变。（本机测量为 Node 24.11；CI 以上述 workflow 为准）。
- **跨平台边界**：深度守卫阈值按 Node v24/win32 实测，不承诺在其他环境先于裸崩（stability N5；`AGENTS.md` §9）；macOS runner 上 tree 250 层守卫可能晚于 V8 原生栈耗尽，tree 以 RangeError 兜底通用 M4005（无位置行）。`docs/sea.md` 的 Node ≥25.5 内置 SEA 分支未实跑。
- **性能数字是实测非契约**（stability N1）：`docs/vm-optimization.md` 的 1.26x 几何平均、`docs/sea.md` 的启动/运行时间、`README.md` 的覆盖率/bench、`docs/bench-vs-baselines.md` 的跨语言对比都是特定机器/版本的一次测量；`tests/bench.mjs` 仅作信息性回归锚（回退 WARN 不阻断）；`ming perf` 是本地预算门禁工具，不构成跨机性能承诺。

### 4.7 其他不设防面（点到为止）

- 进程级资源耗尽、OOM、`RangeError`、宿主超时与 `SIGKILL` 属环境/平台行为；M4011/M4012/M4018/M4020/M4024/M4025/M4026 只是 Ming 定义的具名拒绝点，不是资源上限证明。
- `ming-mcp`/LSP/REPL 的输入解析做了分帧与上限校验（`docs/mcp.md` §2、§6），但工具执行无沙箱、无用户隔离；MCP 的 `notifications/cancelled` 被忽略、同步阻塞（`docs/mcp.md` §6–§7）。
- `.ming-cache` 之外的临时文件、SEA 解包目录（`os.tmpdir()/ming-sea/<hash>`）、`dist/`、`dist/web/` 都是本地可写文件；不防御同机篡改（`docs/sea.md` §7）。
- 工具链自身（`bin/ming.js`、`src/*`、`tests/*`、`scripts/*`）是受信代码；构建/发布脚本、CI workflow、第三方 GitHub Action（`actions/checkout`、`actions/setup-node`）与 postject 的信任不在语言层。

## 5. AI 生成代码的威胁模型

- **AI 是潜在不可信的代码作者**。它可能语义写错、编造不存在的 API/诊断、只让测试表面通过、在满足类型与效果签名的前提下做出危险逻辑，或主动尝试绕过门禁。Ming 的设计把对抗点前移到"能力声明与授权"，而不是假定作者诚实。
- **Ming 提供的是这四件事**（其余由人/测试负责）：
  1. **未声明效果编译期不可达**：函数须在签名写 `with io, fs, net, ...` 并逐层传播（M3029）；闭包/本地函数/间接调用同口径；`eval`/`extern`/`host fn` 有各自的门（`docs/quickref.md` §7；`src/checker.js`）。
  2. **运行时授权**：参数化 `fs/net/exec` 的静态包含（M3055）+ 运行时强制（M3054/M3056/M3057，exit 101），覆盖 tree/VM 与 C 已发射面；参数化 `fs` 路径经词法规范化匹配（P2-3a，符号链接/junction/8.3 仍为 §4.5 已知洞）；参数化 `net` 的 host/scheme 对每次重定向逐跳复核（N-1 已修）；裸效果为显式无界授权（§4.5），不是默认放行。
  3. **诊断/裁决可审计**：稳定码（M1xxx–M4xxx/W3xxx，不改号，`docs/diagnostics.md`）+ hint + `--json` + `ming explain`/`ming effects` / proof-report / SMT / cert / provenance manifest（哈希绑定）；模型/工具的判定可以被第三方用文档化判据复核（proof-protocol §10）。
  4. **值语义与确定性**：无别名、深拷贝、Map 插入序、求值序固定、溢出必 panic——消除一整类别名/顺序类 bug（`docs/quickref.md` §3–§4；stability P7），也让差分测试与复现更可信。**例外 #80**：`Vec.slice`/`Vec.filter` 的未绑定内联链式共享（§4.1），不要把"深拷贝"读成无例外。
- **Ming 不保证**：
  - AI 写出的**逻辑**符合人类意图或规格；契约/测试/类型标注本身可能错或弱；`proven` 只说明已采集的边界义务（§4.3）。
  - 没有安全检查被"骗过"的绝对性：fuzz 是抽样（§4.2）、checker/compiler 未被证明（§2.2）、已登记洞可能仍在（§4.1）。
  - 恶意 AI 生成的代码仍可在**声明范围内**消耗资源（死循环/大分配/大输出）、泄露数据（`print`/`fs.write_*`/`net`/`env` 等效果一旦被调用方授予）、用 `unsafe`/`asm`/`extern` 造成进程级 UB——这些是能力边界的代价，应由调用方最小化授权并审查。
  - 不防**恶意依赖/构建脚本/供应链**：外部包、`--host` 模块、`postject`/npm registry、CI Action、`MING_CC`/`MING_CROSS_CC` 指向的程序都属信任边界外/受信输入。
- **给审查者的最小清单**：先看 `with` 效果签名与参数化授权是否最小化；看 `Untrusted` 是否在 sink 前经唯一净化族；看是否用了 `extern`/`host fn`/`unsafe`/`asm`/`eval`（需要独立人工审查）；不要用 `check` 成功替代功能测试；怀疑 wasm 时加 `--strict-wasm`；不要相信"所有引擎绿"等于语义正确（§4.2）。

## 6. 如何复核本模型

- **回归与差分**：`node tests/run.mjs`（或 `--parallel`；全量、每次全跑）；`node tests/fuzz.mjs --seed 44044 --count 40`（另两种子 777/20261 见 README 状态）；`node tests/proof_fuzz.mjs --count 100`；独立脚本 `tests/web_test.mjs`、`tests/mcp_test.mjs`、`tests/sea_test.mjs`、`tests/vmopt_test.mjs`、`tests/opt_gate.mjs`、`tests/known_defects.mjs`、`tests/docs_check.mjs`；有编译器时 `node tests/support_matrix/run.mjs`；有 z3 时 `node tests/z3_check.mjs`。`tests/run.mjs` 的子进程统一 120s 超时（`docs/release-checklist.md` 清单第 4 项 / `docs/plan.md` v0.91 T4.1）；本机全量历史实测约 6–21 分钟（随并行负载/机器而异；2026-12-18 单次 1227.5s），CI 并行实测见 `docs/release-checklist.md`。
- **证明工件**：`ming check f.ming --proof-report --json`（义务与 `solver_status`）；`--proof-format smt-lib`（QF_LIA 脚本，结构不变式冻结于 proof-protocol §3）；`--proof-format cert`（线性负环证书，判据冻结于 §10.2，`node tests/cert_check.mjs` 逐字节黄金 + 独立复核）；`--proof-manifest <path>`（provenance，哈希绑定）；外部 z3 消费与内部判定逐块对照（`tests/z3_check.mjs`）。先读 `docs/proof-protocol.md` §7、§10.5–§10.7 再解读结果。
- **独立审查**：仓库流程为"实现者 → fresh-context reviewer（只读 diff/代码并独立复跑）→ 修复 → 复核"（`plan.md` 多轮记录、`docs/release-checklist.md`）；审查重点包括证伪、复跑实跑、数字与主张核对。**诚实边界**：流程记录也承认个别任务 reviewer 返回空、由 lead 自验并自行修复的缺口（`plan.md` 第 282 行附近）；独立审查是过程期望，不是数学保证。本文件自身与 §28.1 的新增内容应接受独立 reviewer 逐条对照仓库核对。
- **文档漂移门**：`node tests/docs_check.mjs`（版本三处、README 最新版本、工具数、能力矩阵计数、quickref ≤400 行等）；但本文件**不在** docs_check 的自动数字校验范围，新增/修改时必须人工核对引用与事实。`docs/support-matrix.md` 由 `tests/support_matrix/run.mjs --write` 机器生成，重跑即可刷新。已知缺陷台账 `docs/known-defects.json` 由 `node tests/known_defects.mjs` 校验（`docs_check` 第 10 项复用同一校验器；schema `ming-known-defects/1`，`fixed` 的 `§N` 引用须在 `tests/run.mjs` 找到 `secBegin('N')`）。
- **本文件的修订**：任何受信基座、已知洞、承诺面的变化都应更新对应条目并在下面登记；删改结论需要同步更新测试/文档依据、独立复核；若发现代码与本文不一致，按"文档是缺陷"处理（`docs/stability-contract.md` §7 的口径）——先修代码/测试，或在独立审查确认后修本文并登记理由。

## 7. 修订记录

| 版本/日期 | 范围 | 变更 | 复核 |
|---|---|---|---|
| 初版 2026-12-19（随 v1.27.0 发布；`plan.md` §28） | `docs/threat-model.md` | 建立承诺面/不承诺面、14 项可信基、已知洞（含 R2、#80、wasm 静默回落、证明边界、CI 矩阵按 workflow 校正为 Node 18/20/22、缓存陈旧边界、net 重定向不重入授权门 N-1）、AI 生成代码威胁模型与复核方法。review-docs 独立复核后订正：#58/#59/#71 状态、extern 仅 str 返回需 Untrusted[str]、#80 例外、CI Node 18 实际门禁、GUIDE §19 引用、N-1 升级为已登记 P1 并在用户面披露 | review-docs 独立复核（2026-12-19）；M1–M3/Minor 已修；B1/N-1 确认为真实 P1，登记未修并披露（发布后优先修） |
| 安全修复 2026-12-19（v1.27.1 发布，2026-12-19） | `docs/threat-model.md` §2.1/§4.5/§5/§7 | **N-1 关闭**：参数化 net 重定向逐跳复核 host+scheme（直连手动跟随 ≤20 跳 / 代理 ≤6 跳；下一跳连接前拒绝）；userinfo fail-closed；跨 origin 剥离 Authorization/Cookie/Proxy-Authorization；裸 net/C 后端不变；回归 §150 43 条。独立 `review-netfix` 首轮 1 BLOCKER（userinfo 带端口绕过）+ 4 MINOR → 全修后复核 PASS |
| 2026-12-26（P0-2 台账批次） | `docs/threat-model.md` §4.1/§6/§7 | 增机器可读已知缺陷台账索引 `docs/known-defects.json`（`node tests/known_defects.mjs` 校验；§159；`docs_check` 第 10 项复用校验器）；未改任何缺陷状态结论（R2 已由 P0-1 记入 §4.1；#58/#93/#94 状态订正归 P0-4、#77 修复归 P0-3） | 待独立复核 |
| 2026-12-27（P0-3 #77 批次） | `docs/threat-model.md` §4.1/§7 | **#77 移入已修回归锚**：模块 const 初始化分配计费 VM 运行时首次物化重放（tree 对齐，§160；计量口径=按运行时首次物化/与 tree 一致；通用 const 分配、优化器守卫、AOT artifact additive `constBilling`）；`docs/known-defects.json` #77→fixed/§160；未改其他缺陷状态 | 待独立复核 |
| 2026-12-27（P0-4 复核批次） | `docs/threat-model.md` §4.1/§7、`docs/plan.md` §5.1、`GUIDE.md` §24 | **#58/#93/#94 移入已修回归锚**（只读复核，零代码改动）：#58 = §90 v90.11/v90.12（JS 引擎 v0.64 已修，cc 侧残留 v0.83 收口）；#93/#94 = §115 v115.34–v115.40（v1.02.5）；`docs/plan.md` §5.1 旧索引行加"状态以 `docs/known-defects.json` 为准"订正注记，不改写历史记录；`docs/known-defects.json` 维持三条 `fixed`（`tests:["§90"]`/`["§115"]`）；既有 §90/§115 断言全绿 | 待独立复核 |
| 2026-12-27（v1.27.2 发布） | `docs/threat-model.md` 范围行/§4.1/§7 | **P0 批次收口并发布 v1.27.2**：R2（Map 整数键类型保真，§158）与 #77（模块 const 分配计费三腿对齐，§160）为已修回归锚；#58/#93/#94 维持已修（§90/§115）；已知缺陷状态以机器可读台账 `docs/known-defects.json`（`updated: 2026-12-27`，15 项，§159 校验器）为准；`docs/support-matrix.md` 重生成至 v1.27.2；`#93/#94` 死分支措辞订正为 cbackend/wasm 白名单 + compiler 显式防御断言 | 随 v1.27.2 发布（待维护者/独立复核） |
| 2026-12-27（P1-A CI 硬化） | `docs/threat-model.md` §3/§4.2/§4.6/§7 | **CI 矩阵扩为 Node 18/20/22/24**：Node 18 已于 2025-04 EOL，沿用 `smoke=true` 仅作冒烟级兼容信号（`engines.node >=18` 不收缩），Node 20/22/24 全量 `--parallel`；**新增 `typecheck` job**（ubuntu + Node 22，timeout 20m，固定 `typescript@5.9.3` + `@types/node@26.6.12` 装入 `.ming-cache/ts-tools`，实跑 `scripts/typecheck.mjs`；TS 7.1.2 对现有非 strict tsconfig 有 13 个存量错误故固定 5.9.3；仅开发工具、运行时零依赖）；**nightly 随机种子**：保留固定三种子 + proof_fuzz 300，新增 schedule-only `nightly-random` job（`$RANDOM` 生成并打印 6 位 seed 后 fuzz×120），PR/push 固定种子 44044×25 / proof 100 不变 | 待独立复核 |
| 2026-12-27（P1-C 覆盖率门禁） | `docs/threat-model.md` §4.6/§7、`docs/coverage-baseline.md`、`GUIDE.md` §24 | **新增 CI `coverage` job**（非 schedule，windows-latest + Node 24，timeout 50m；与基线 win32/Node v24.11 同平台同主版本）：`node tests/coverage.mjs --json`（默认 `--parallel` 插桩全量，子进程继承 `NODE_V8_COVERAGE` 并集/最大计数聚合）→ `node tests/coverage_gate.mjs coverage-current.json tests/coverage.baseline.json` 逐文件行/函数棘轮（环境身份不符 `ENV_MISMATCH`/低于基线/基线文件缺失/新增未登记 `src/*.js` → exit 1，不设容差；仅官方 upload-artifact）；`docs/coverage-baseline.md` 刷新为 v1.27.2 当前全量基线（实测）；`docs_check` 第 12 项改覆盖率基线二态断言（当前 `v<pkgVersion>` 或历史快照；bench 仍强制历史快照），仍 30/30 | 待独立复核 |
| 2026-12-27（P1-C 复核修复） | `docs/threat-model.md` §4.6/§7、`tests/coverage*.mjs`、`.github/workflows/ci.yml`、`docs/coverage-baseline.md`、`GUIDE.md` §24 | **复核 Important 修复**：coverage job 改为 windows-latest + Node 24（匹配基线 win32/Node v24.11；内层 `RUN_TIMEOUT_MS=40m`，job timeout 50m）；基线 JSON 记录 `platform` + `node`，gate 校验平台一致与 Node 主版本一致（`ENV_MISMATCH` exit 1，不加覆盖率容差），并在输出展示环境/`coverageJsonFiles`/`parseFailures`；`parseFailures` 文档化为信息字段（被终止辅助子进程截断 JSON）；`runSummary` 只取 stdout 整行总计；self-test 版本读 `package.json`（不再硬编码）并增环境不匹配/缺 platform 用例（49/49）；文档口径措辞订正（顶层代码计入分母但不计为已覆盖） | 待独立复核 |
| 2026-12-27（P1-D 性能趋势） | `docs/threat-model.md` §4.6/§7、`scripts/perf_trend.mjs`、`.github/workflows/ci.yml`、`docs/bench-vs-baselines.md`、`docs/improvement-plan.md`、`GUIDE.md` §24 | **新增 `scripts/perf_trend.mjs`（零依赖）**：`node scripts/perf_trend.mjs <current.json> [baseline.json] [--threshold <pct=20>] [--warn-only] [--json] [--self-test] [--help]`；兼容 `ming perf --json` 输出（无 schema，顶层 `metrics`）与 `tests/perf.baseline.json`（`schema ming-perf-baseline-v1`），并兼容 `current.metrics`/`baseline.metrics` 包装与扁平顶层数值对象；对共有数值 metric 计算 `deltaPct=(cur-base)/base*100`，`>阈值` 为 `regress`，base 缺失/非数值/`<=0` 或 current 缺失/非有限 → `skip` 带 reason；退化默认 exit 1，`--warn-only` 仍报 WARN/`status:"regress"` 但 exit 0，输入缺失/坏 JSON/schema 不符/无 metrics/参数错误 exit 2（stderr 具名；`--json` 成功时 stdout 仅一个 `ming-perf-trend-v1` 文档）；**新增 CI `perf-trend` job**（非 schedule，ubuntu-latest + Node 22，timeout 15m）跑自检 + `ming perf --quick --json` + 相对阈值 `--warn-only --json` 并用官方 `upload-artifact@v4` 上传 `perf-current.json`/`perf-trend.json`（artifact `perf-trend-<run_id>`）；原 `test` job 的 `perf --quick --gate` 绝对上限门禁不变；`docs/bench-vs-baselines.md` §9 仅加一句指向说明（不改历史数据/不刷新 bench 快照），`docs/improvement-plan.md` P1-6 状态注记；未改 `src/`/诊断码/依赖/`tests/run.mjs`，未 bump 版本（仍 v1.27.2） | 待独立复核 |
| 2026-12-27（P2-3e C net 授权门 parity） | `src/cbackend.js`、`src/diag.js`、`docs/diagnostics.md`、`docs/adr-025-c-net-emission.md`、`docs/threat-model.md` §4.5/§7、`GUIDE.md` §24、`docs/improvement-plan.md`、`tests/sections/sec-164.mjs` | C `ming_net_url_host` 镜像 `urlHostOf`（authority 止于 `/`/`?`/`#`，含 `@` userinfo fail-closed 同码 M3056 解析失败）；`ming_net_authorize` host/scheme 比较改 ASCII 大小写不敏感（`ming_net_ci_eq`）；`ming_net_get` scheme 判定大小写不敏感（`ming_net_scheme_is`）；消息形态与 interp 逐字不变；§164 v164.15–16（C gcc 门控 + tree/VM）；M3056 诊断/ADR/威胁模型文案去陈旧（原"scheme 不大小写归一"/"userinfo 切片不匹配"与实现不符）；未改 C net 能力边界（无重定向/TLS/代理），未新增诊断码/版本 bump |
| 2026-12-27（P2-3a 安全修复） | `docs/threat-model.md` §2.1/§3/§4.5/§5/§7、`docs/diagnostics.md`、`GUIDE.md` §14.3/§24、`docs/plan.md` §33/N-3、`docs/improvement-plan.md`、`docs/capabilities.md`、`docs/quickref.md`、`skills/ming/SKILL.md` | **fs 授权路径词法规范化（安全修复例外，stability §4.2；§164 10 条）**：`src/checker.js` `fsNormPath`/`fsPatternOf`/`fsPatternMatch` 单源；interp `fsGate` 全部 17 fs 内建 + checker M3055 + C `ming_fs_norm`/`ming_fs_match`/`ming_fs_authorize` 三腿一致（`\`≡`/`、`.`/`..` 折叠、相对前导 `..` 保留、绝对/盘符/UNC 根钳制、win32 ASCII 大小写折叠、目录自匹配、`/*` 不含自身、NUL/畸形 fail-closed；消息保持原始文本）；关闭 `data/../secret.txt`/`data/.\..\secret.txt` 字面前缀绕过；§123 v123.89 按目录自匹配重校准（零校准审计已记录）；裸 fs/非参数化 C 产物/AOT effectParams 字节不变；**符号链接/junction/8.3 短名/long-name 仍不设防，登记为 P2-3a2 独立 ADR 候选**；未新增诊断码/版本 bump | 待独立复核 |
| 2026-12-27（P2-3a 复核修复） | `docs/threat-model.md` §2.1/§4.5/§7、`src/checker.js`、`src/interp.js`、`src/cbackend.js`、`src/diag.js`、`docs/diagnostics.md`、`GUIDE.md`、`docs/plan.md` §33、`docs/improvement-plan.md`、`docs/capabilities.md`、`docs/quickref.md`、`skills/ming/SKILL.md`、`README` 三语/`AGENTS.md`/`tests/sections/sec-164.mjs` | **P2-3a 评审修复（Critical 1 + Important 2/3 + Minors）**：前导 `..` 目录/子项模式与 M3055 包含禁止向上逃逸（`fsInDir`/`fsDirectChild` JS+C+interp 同规则，§164 v164.11/v164.12 树/VM/C/静态）；C 模式表显式长度（`fs_auth_*_len[]`、`cstr` 转义 `\000`、长度感知 `ming_fs_match`）使内嵌 NUL 模式 fail-closed 且与 JS 一致（v164.13）；UNC 前缀显式 `driveRel` 种类使 `//server/C:/...`/`//?/C:/...`/`\\\\.\\C:\\...` JS/C 一致（v164.1/v164.14）；C 腿补测混合分隔符/win32 折叠/UNC 冒号（v164.14）；文档如实登记 POSIX 字面反斜杠别名残余与模式后缀仅认原始 `/`；§164 10→14 条、总计 2861→2865；`docs/known-defects.json` 仍 15 项、版本仍 v1.27.2 | 待独立复核 |
| 2026-12-27（P2-3b exec allow 精确 argv 模板） | `src/interp.js`、`src/checker.js`、`src/diag.js`、`docs/diagnostics.md`、`docs/threat-model.md` §4.5/§7、`GUIDE.md` §14.3.1/§24、`docs/quickref.md` §7、`docs/improvement-plan.md`、`docs/capabilities.md`、`skills/ming/SKILL.md`、`tests/sections/sec-164.mjs`、`README` 三语/`AGENTS.md` | **exec allow 条目扩展精确 argv 模板（兼容旧 legacy basename）**：无 ASCII 空白条目保持 legacy 基名精确匹配任意参数（M3057 文案逐字节不变）；含 ASCII 空白条目按 ASCII 空白切分为精确 argv 模板（argv[0] 基名=首 token 基名、参数个数与逐项相等；无引号/转义/通配；空串/纯空白永不匹配 fail-closed）；条目 OR；静态 M3055 `execParamCovers`（legacy 基名覆盖同命令模板，模板仅逐字相同或被 legacy 覆盖，反向拒绝；空/纯空白保守）；无新 M 码/无隐藏 env 策略/无 parser-AST-wire 变更/C 仍 C1 拒绝；§164 v164.19–27（9 条：legacy 消息逐字节、模板允许/拒绝、argv0 前缀子串、交互、空/空白、M3055 矩阵、spawn 穿透、AOT wire），总 2869→2878。 |
| 2026-12-27（P2-3c 非参数化效果无界设计） | `docs/threat-model.md` §4.5/§7、`docs/diagnostics.md`、`GUIDE.md` §14/§24、`docs/quickref.md`、`docs/improvement-plan.md`、`skills/ming/SKILL.md`、`tests/sections/sec-164.mjs`、`README` 三语/`AGENTS.md` | **显式无界设计表**：逐效果列授权粒度——仅 `fs`（位置路径模式）/ `net`（键名 host+scheme）/ `exec`（键名 allow，`proc` 域参数化拼写）有参数形态；`io`/`time`/`env`/`rand`/`crypto`/`sync`/`eval`/`ffi`/`unsafe`/`asm`/`async`/`host` 与裸 `proc`/`exec` 为整体能力显式无界；非参数化效果带参（位置或键名）及形态错配（`net("...")`/`fs(host = ...)`）一律 M2008[invalid-effect-param]（消息具名仅 fs/net/exec 三形态）；**`env("KEY")` 键级 allowlist 未实现，登记独立 ADR 候选**；§164 v164.17（15 位置 + 14 键名 M2008 逐字锁定）与 v164.18（裸效果/合法参数形态正例）2 条，总 2867→2869；零 `src/`/行为/诊断码/版本变更 | 待独立复核 |

> 引用口径提醒：本文写于 2026-12-19；`docs/plan.md` §5.1 的缺陷状态、`docs/support-matrix.md` 的实测快照、测试计数与 CI 矩阵都可能随后续提交变化。引用本文时请同时核对当前代码与上述单一事实来源（缺陷状态以 `docs/known-defects.json` 为准）。
