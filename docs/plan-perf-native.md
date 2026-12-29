# Ming 性能/体积/内存计划：Phase A（小原生 exe + 常驻引擎）与 Phase B（原生 `mingrt` 运行时）

> **状态**：计划草案 v1（2026-12-29；待维护者确认后拆任务执行）；本轮只写计划，不改语义/版本/协议。**更新（2026-12-29）**：B0.1 FTLC 0.5.0 M0 spike 与 Phase B M1 原型（ADR-039 + `runtime/mingrt/` + `tests/native_runtime_test.mjs`）已交付，结果与边界见文末「§B-M1 实测记录」；Phase A 未因本实验改动。
> **前置现状**：v1.27.3 已发布（`origin/main` = `9c5e256` 之后继续推进）；P4-4 Web 运行时 tree-shake（`ming-web.js` ~27–28KB / `index.html` ~37–39KB）、P4-0 16 项 perf 基线、P4-2 首个内存切片已完成；P4-3a wasm 正确性/资格修复 + `__ri` 修复 + lexer 惰性表 + fuzz harness 修复待随覆盖率基线一并推送。
> **相关文档**：`docs/perf` 指标见 `tests/perf.baseline.json` / `GUIDE.md` perf 行；`docs/cross-compile.md`；`docs/native-target.md`；`docs/support-matrix.md`；`docs/adr-038-fs-symlink-policy.md`（ADR 风格先例）。

---

## 0. 目标与判定标准

Ming 不在峰值速度/单文件体积上正面 PK C/Rust/Node；目标是在 **AI 编程闭环**（生成→检查→修复→运行→验证）上做到最好，同时把部署/分发成本降到可接受：

1. **反馈延迟**：常驻引擎/增量缓存，消除每次工具调用的 Node 启动税（当前 MCP `ming_check` warm ~148ms → 目标 2–5ms；50k check 冷 470ms → warm ~230–340ms、缓存命中 ~10ms）。
2. **可预测内存**：`check 50k` 冷峰值 RSS 248MB 双峰问题逐阶段降低（先分配/GC 压力，再流式 lexer 等）；warm MCP 稳态有上限。
3. **小体积原生执行**：在不引入第三方运行时、不牺牲四引擎语义一致的前提下，让更多程序能以几十 KB–几 MB 的原生产物运行（C 静态子集 exe 当前 hello 仅 87.2KB）；Web 产物 ~27–28KB 持续守卫；SEA 保留为可选单文件分发（~90MB 主要是 Node 本体，不主动优化体积）。
4. **可审计**：所有收益都进入 `perf`/`perf_trend`/`support-matrix`/`bench` 等可复跑基线；无收益或高 parity 风险时明确停在 Phase A。

---

# Phase A：近期低风险（复用现有资产）

> 原则：不改语言语义/诊断码/冻结协议；每个切片 `实现者 → 独立 reviewer → 修复 → 全量 2910/当前数 → 推送 CI 绿`；C/wasm 改动必须带严格 wasm 探针/差分 fuzz/support-matrix/native parity。
> **建议顺序**：A3a(LSP memoization，最小) → A3b(MCP 常驻静态 worker，AI 收益最大) → A1a(C `Vec[str]` 完整形态) → A1b(C 字符串方法 + bench #4) → A2(Web/AOT 体积守卫收尾) → A1c(后续按收益评估)。

## A1. C 静态子集扩面（小原生 exe 覆盖更多 bench/工具形态）

复用 `src/cbackend.js`、`tests/support_matrix/run.mjs`、§166 差分矩阵、`ming build --target native`；每批按形态切，保持「非 C 产物/非相关 C 产物逐字节不变（按需 helper 发射）」。

### A1a · C `Vec[str]` 完整形态（P2-2b batch 2）
- **范围**：`get(i)`/`Option[str]` 载体与 `unwrap`/`unwrap_or`、`for s in xs`、`xs[i] = s`（M4003 写风味首行对齐）、`pop`、`Vec[str]` 形参/返回值与 mut 实参深拷贝；共享分析器 `isNumericSig`/`mingTyNum` 单源扩展；`str(x)` helper 已解锁（P4-3a）。
- **约束**：越界/panic 首行与 tree/VM 逐字一致；`Vec[u8]` 等标注负例不放宽；非 Vec[str] 程序 C 输出零漂移（`usesVecStr` 门控）；不支持形态仍 C1 具名拒绝；更新 §166 负例（已有 C1 拒绝断言按需改正例并注明理由）；支持矩阵对应行更新；native parity。
- **验收**：§166 新/改断言通过；tree/VM/default/cc 输出一致；bench #? 相关形态；fuzz 0 分歧；docs/GUIDE/capabilities/native-target/support-matrix 同步；全量套件绿；CI 绿。
- **风险/回滚**：C 输出快照扩散 → 严格按需 helper + 非相关形态逐字节锚；Option[str] 载体泛化复杂 → 先只放行 `get` 所需形态，其余仍具名拒绝。

### A1b · C 字符串方法与 bench #4 词频通路
- **范围**：`str.split/to_upper/to_lower/chars/parse_i64/parse_f64`（及 `for x in <call expr>` 经临时局部）；`inferTy` 与 emit 白名单同步；`Map.keys/values/items` 视 bench #4 需要一并评估；on-demand C runtime helper。
- **约束**：Unicode/UTF-8/UTF-16 口径与 tree/VM 逐字节一致（`split`/`to_upper`/`to_lower` 需先核对引擎语义并锁定测试）；无关程序 C 产物零变化；AOT golden 锚；无第三方 Unicode 库（纯 C 自实现/已有运行时代码）。
- **验收**：bench #4 word-count cc 腿可跑且输出=tree/VM；新增 §166/支撑矩阵行；fuzz wide 族 0 分歧；native `--target native` parity；性能基准不倒退（信息性）。
- **风险**：Unicode 大小写复杂度（若引擎语义仅 ASCII 或特定表，按现有实现镜像并锁定）；拆 `for-in call` 表达式求值一次语义；不满足则 fail-closed 拒绝。

### A1c · 后续候选（不做或单独 ADR）
- C 静态子集的 Map 完整形态、struct 局部/invariant、闭包/HOF、match guard/tuple/Json：按 bench 需求与实现成本逐个评估；闭包/HOF 可能为多日/ADR 级（先不做，避免拖垮 Phase A）。

## A2. Web / AOT 体积守卫收尾
- 保持 `ming-web.js ≤ 30000B`、`index.html ≤ 40000B` 守卫（已由 playground_test 96 项锁）；A2 可选补：
  - `web_test` 补 tree-shake 的 fallback（table/call_indirect）与 unknown-import 分支直接测试（Stage 4 reviewer Minor）；
  - scanner valtype 对 `0x63/0x64` 显式拒绝/回退（Minor）；
  - docs 渲染期注入措辞统一为实际实现 `split(marker) + 字符串拼接(parts[0] + snippet + parts[1])`（直接拼接，不复用 `String.replace` 字符串替换而避开其 `$` 模式特殊语义）；
  - `perf` 的 `web_fib_kb`/`web_math_kb`/`aot_total_kb`/`aot_bytecode_kb` 纳入 `perf_trend --warn-only` 观察（键并集已自动覆盖；不提升为硬门禁/不改阈值，稳定后再评估）。
- **不做**：仅为了体积删减语义/错误信息/诊断；Web runtime 全表保留 `fullRuntime:true` 回退。
- **A2 状态（2026-12-29，已完成，未发布）**：`tests/web_test.mjs` 121→**140/0**（+19 直接测试：`call_indirect`/table 指令/table 导入/element 节 fallback；`fullRuntime:true` 不扫描保留完整运行时；`planWebRuntimeImports` 已知/未知导入 fail-closed `WebTargetError(MING_WEB_E_IMPORT)`；valtype `0x63/0x64` 在 locals/typed select/blocktype/global import 显式拒绝 fallback + 数值 `0x7e` 对照 + 指令流 `0x63/0x64` f64.lt/gt 不误拒）；`tests/playground_test.mjs` **96/0** 与体积守卫保持（≤30000B/≤40000B）；`perf_trend --self-test` 32/32（含 `web_fib_kb ×1.3` 与 nullable 指标 skip；CI 仍 `--threshold 20 --warn-only`，未动 `src/perf.js`/`tests/perf.baseline.json`）；`docs/web-target.md`/`GUIDE.md` 措辞与计数同步；总套件 2938/§1..§166 不变，无版本 bump/新诊断码/新 `src/*.js`/新依赖。

## A3. Stage 1 反馈延迟（AI 体验收益最大）

### A3a · LSP 解析/查询 memoization（低风险，先做）
- **范围**：LSP 每 URI 分析缓存按文档文本/版本 key；`hover` 当前解析两次 → 单次 parse + 复用 AST；`parseModuleFile` 按 `(path,mtimeMs,size)`/内容哈希缓存（设上限）；`didChange`/`didClose` 清缓存；外部模块变化失效；不改变诊断/查询输出协议。
- **测试**：`tests/lsp_flow.mjs` 扩展（缓存命中后结果与冷态逐字节一致；didChange 后失效；外部模块修改失效；大文件 hover 时间/调用次数断言可用计数器或行为）；`tests/sections` LSP 相关节保持通过。
- **验收**：lsp_flow 6→N/0；全量套件；无协议变更；`docs/`（GUIDE/LSP 说明）。
- **状态（2026-12-29，已完成 + 加固，未发布）**：A3a 首次交付（lsp_flow 6→15/0）后加固（15→**29/0**）：诊断依赖 bigint stat 指纹 `mtimeNs+size+ino+dev` + 内容 sha256（同 stat 复算哈希；仅诊断路径，hover/completion/definition/documentSymbol 不哈希）、嵌套缺失导入扫描（入口 + 每个 Checker 读入模块的非 std `use` 相对模块目录、缺失也记依赖；`use` 与路径间夹注释的缺失目标不记，已有模块仍经 `readFile` 记录）、`parseModuleFile` 高分辨率指纹 + 词法错误 null 缓存 + LRU 触碰/替换位置修正、`docEntryFor` 替换位置修正、词法错误 hover 跳过 `explainAt`；协议/输出逐字节不变，无新诊断码/版本/依赖，总 2938/§1..§166 不变；残余：hover/completion/definition/documentSymbol 模块缓存不哈希（同 `mtimeNs+size+ino+dev` 强制改写不检测）。

### A3b · MCP 常驻静态工具 worker（收益最大，核心切片）
- **架构（按 scout 设计，可进一步简化）**：
  - 新增 `bin/ming-worker.js`（零依赖）：从 `bin/ming.js` 导入可调用入口（将 `main()` 包装为 `export async function runCli(argv, hooks)`，保留 `__isCliEntry` 入口守卫）；stdin/stdout 新行 JSON 私有协议 `{id, argv}` → `{id, exitCode, stdout, stderr}`；仅允许 `check|api|explain|effects`（allowlist，其他拒绝）；每请求前 `clearSourceCache()`（防 `diag.js` 全局行缓存复用旧源码）；借用原 `process.stdout/stderr.write` 捕获输出并原样返回；不得调用 `process.exit`。
  - `bin/ming-mcp.js`：加惰性 `WorkerClient`；spawn worker 时 `cwd = OPT_ROOT ?? CWD`、`env = CHILD_ENV`（与现 CLI 子进程完全一致：`--root` 围栏、MING_* 剥离）；请求串行队列；响应顺序不变；stdout 仍只输出 MCP JSON-RPC（worker 私有管道隔离）；`notifications/cancelled` 仍忽略（保持 v1 同步语义文档化）。
  - 路由：非 `strictWasm` 的 `ming_check` 与 `ming_api`/`ming_explain`/`ming_effects` 走 worker；`ming_run`/`ming_test`/`ming_doctor` 及 `strictWasm` 继续现有 `spawnSync`（安全/语义隔离）；超时由 MCP 侧计时并杀 worker 树（沿用/复用 P4-0 的树杀逻辑与 `[ming-mcp] 子进程超时(N ms)` 契约），下次请求自动重启；worker 崩溃/启动失败回退 `spawnSync` 一次，保持输出字节一致。
  - 安全边界：worker 仍是非特权子进程（无新沙箱声明）；`--root` 围栏在 MCP 层先校验，worker cwd=root；`--no-exec` 仍拒绝 run/test（worker 不包含）；env 剥离清单扩展（P4-0 的 12 项）；不新增诊断码/不改 CLI 输出格式。
- **测试**（`tests/mcp_test.mjs` + 可新增独立 `tests/mcp_worker_test.mjs` 并接入 CI docs-and-matrix）：
  - worker 与直接 CLI 对 check（json/文本/错误/denyWarnings/缺失文件）、api、explain、effects 的 stdout/stderr/exit 逐字节一致；
  - 同会话内改文件后再 check（错误→修正）返回新诊断/摘录（`clearSourceCache` 生效）；
  - 缓存命中/失效（`MING_CHECK_CACHE_LOG=1`）在 worker 内正常；
  - `--root` 相对/绝对/逃逸拒绝与 cwd=root 的 use/manifest 解析；`--no-exec` 静态工具仍可用、run/test 拒绝且无副作用；
  - `--timeout 1` 首次 check 超时返回结构化错误且 ping 仍活、下次请求重启；worker 非预期退出回退/重启；env 污染（12 个 MING_*）剥离；批量/顺序；EOF 正常 exit 0；stdout 无污染；
  - 旧 `tests/mcp_test.mjs` 103 项全部保持；新增计数同步 AGENTS/README/docs。
- **性能验收**：`tests/perf.baseline.json` 的 `mcp_warm_ms` 从 ~148ms 显著下降（目标热态单次 2–5ms 级别；50k check 冷 ~230–340ms、缓存命中 ~10ms；用 `ming perf --quick` 实测记录，不设跨机硬门禁，先 `perf_trend` 观察）；子进程数量/内存稳态记录（避免常驻泄漏）。
- **A3b 加固实测（2026-12-29，未发布）**：worker 逐旗标 allowlist fail-closed（`check` 仅 `--json`/`--deny-warnings`，`api`/`explain`/`effects` 仅 `--json`；危险/未知旗标在 `runCli` 前具名拒绝 exitCode=2/无副作用）。补齐解析错误与目录 check 字节 parity（`CompileError` 仅在 `compile()` 抛出，静态 check 不编译，仅 `--strict-wasm` 调 compile 且被白名单拒绝 → 静态面不可达）、真实 >8 MiB 单流输出回退 `spawnSync` 的 ENOBUFS 契约。**基线决策**：`tests/perf.baseline.json` 的 `mcp_warm_ms` 保持 148.2 不刷新——`perf --quick` 是无 `--count` 的 runs=1 单次调用，包含首次 worker spawn，本机实测 149.4ms 与基线一致；full（默认 3 次）/driver `--runs 9` 中位 1.74ms（[127.101,1.8,1.33,1.689,1.9,1.553,1.74,1.69,1.743]）。把基线改成 ~2ms 会让 CI `perf --quick`（runs=1 冷启动）在 `perf_trend` 中恒定 +7000% 噪声/误报；`mcp_warm_ms` 不在 `PERF_GATE_CORE/PERF_GATE_EXTRA` 硬门禁清单，故保留基线并在报告/GUIDE 诚实记录双口径（quick=冷首次调用、full=热态中位）。**稳态资源**（本机 win32 Node v24.11.0 直接 worker 200 次连续 check，`MING_CHECK_CACHE=0`）：WorkingSet 49.6→53.9 MB（第 50/100/150/200 次 51.3/53.8/54.0/53.9 MB 持平）、Private 28.1→28.9 MB 稳定；请求中位 0.62 ms（首请求 102.3 ms）；cache-enabled 路径 WorkingSet 49.9→53.7 MB/Private 27.9→28.7 MB、中位 0.76 ms。不构成跨机内存保证、不加脆弱绝对耗时断言到测试套件。
- **回滚**：worker 路径可用常量/环境降级到原 `spawnSync`；单独文件+handler 分支隔离，REVERT 无数据格式变化。

### A3c · 暂缓（不本阶段做）
- 目录/项目级 check 缓存（需全量文件扫描/增删检测/stub deps，失效风险中高，先看 A3b 后真实命中率）；
- warm `run`/`test` worker（用户代码效果/全局状态/异步/超时隔离风险高，保持子进程每次执行）；
- 自研 JIT/VM 10x 微优化（已证 JS VM 上限 ~1.26x，不做）。

## A4. Phase A 工程流程与验收（每个切片通用）
1. 实现者 subagent 出提交（不 push/tag）→ 独立 reviewer（只读、复跑验收）→ 修复轮 → 全量套件 + 受影响独立测试/差分/fuzz/docs_check/known_defects/coverage_gate（新增 `src/*.js` 需全量覆盖刷新基线）。
2. 计数/文档同步纪律：AGENTS ≤160 行、quickref ≤400 行、README 三语/run.mjs 注释/docs_check 30/30；历史版本记录不改。
3. 性能基线：`perf` 16 指标沿用；若改动 perf 相关路径，重跑 `perf --quick/json` 记录前后值；不收紧噪声门禁。
4. 每个切片推送后监控真实 CI 至绿（Windows/macOS runner 容量取消按 infra 重试并记录）。
5. **Phase A 退出条件**：A3a/A3b 落地且 mcp_warm 实测下降；A1a/A1b 至少一个完整形态通过（`Vec[str]` 完整或 `str.split` 解锁 bench #4）；A2 体积守卫稳定；无语义/诊断码/冻结协议变更；全量套件与 CI 绿。

---

# Phase B：原生 `mingrt` 执行运行时 v1（独立 ADR 项目）

> 定位：**部署/执行路径**，不是替代 Node 编译器/检查器，也不替代 tree/VM/wasm/C 四引擎合同。先决定、后最小实现、再扩集；M1 不达标就停/Defer，退回 Phase A。
> 触发条件：Phase A 让开发闭环足够好后，若维护者/第三方采用需要「无 Node 依赖、单文件小体积、可预测低内存」的部署形态，即启动 Phase B；否则可长期停在 Phase A。

## B0. ADR（建议 `docs/adr-039-native-runtime.md`，需独立评审）
决定至少包含：
1. **范围**：`mingrt` 为独立 C 可执行/库（C + libc，零第三方库；不放 QuickJS/Wasmtime/Rust 工具链）；编译器/检查器仍 Node CLI；原生运行时只执行版本化工件；默认不启用（opt-in）。
2. **v1 子集（fail-closed）**：纯函数 + `main with io` 的 stdout/print；数值 i64/u64/f64/bool、字符串基础、`Vec[i64]`/`Vec[str]` 基础、基本控制流/函数调用（具体清单在 ADR 冻结）；明确排除到后续阶段：async/host/net/serve/fs/exec/ffi/unsafe/asm/eval/sync/闭包/HOF/Json/struct/enum/Option/Result/契约（或按 M2 决定扩展顺序）；子集外必须在**构建工件时**和**运行时加载时**双向具名拒绝，绝不静默猜语义/回退 JS 引擎。
3. **工件格式**：独立版本化 schema（如 `ming-native-artifact/1` 或扩展现有 AOT artifact additive 字段并保留旧 `ming build` 字节不变）；`ming build --target native-runtime`（或独立 `--native-artifact`）产出；加载器校验 magic/version/checksum/feature flags；未知版本/特性拒绝。不破坏现有 AOT wire/`ming build` 默认产物。
4. **parity 合同**：支持子集内 stdout/stderr/exit code/panic 首行与 M 码与 tree/VM（及 wasm/cc 可达面）逐字一致；i64 检查溢出、除零、OOB、Map 插入序/求值序、值语义深拷贝、UTF-16/字符串口径（按现有实现，不引入新 Unicode 语义）；`--max-steps`/`--max-alloc`/`--mem-report` 若纳入须先定义精确同口径（否则 ADR 明示 v1 不支持并拒绝相应工件 flag）；不消除任何运行时检查。
5. **安全/受信基座**：C 运行时非 OS 沙箱；效果门禁在构建期静态检查，运行时仅执行支持效果；无 host fn/网络/文件系统直至独立扩展；诊断/退出行为计入 `docs/threat-model.md` 更新；零第三方依赖/供应链。
6. **构建/跨平台**：复用 gcc/clang/mingw 与 `src/crosstarget.js` 7 triples 工具链探测；`mingrt` 源码随仓库/Release 可选资产；不可用时优雅跳过（不伪绿）；Windows/POSIX 行为、路径/换行/stdio 二进制模式对齐。
7. **版本/稳定性**：artifact format 版本化；运行时不兼容即明确报错；`mingrt --version`/capabilities 查询；旧 artifact/新运行时兼容矩阵；性能指标进入 `perf` 趋势。
8. **验收与停止条件**：M1 若 parity 成本高/覆盖面过窄 → 停在 Phase A 并记录；不启动全原生工具链重写，除非第三方采用明确要求单二进制无 Node 且愿承担维护。
9. **非目标**：不自动推断/不新增语法/不改诊断码/不改冻结证明协议；不替换 Node 开发体验；不做在线服务/OS 沙箱。

## B0.1 可选外部编译器 **FTLC** 实验轨（2026-12-29 维护者提议：尝试引用 FTLC 开源 C/C++ 编译器）

**FTLC 是什么**：Rysana 的 MIT（含 runtime exception）开源 C23/C++23 编译器 `rysana-os/ftlc`，自带 runtime/library、单遍多核直出机器码，宣称比 GCC 快约 40×；当前 0.5.0（2026-12-28，首个版本 0.4.22 为 2026-12-25，极新）。平台：x86-64 Linux 稳定；arm64 Linux / macOS Apple silicon / x86-64 Windows **实验**；WASI 需从源码构建。自身差异（`docs/differences.md`）：自带 C/C++ 库导致部分数学函数末位舍入、`rand()`/哈希/容器顺序/`std::sort` 等与 GCC/Clang 不同；无预编译 `.o/.a/.so` 链接；`-lm`/`-lpthread` 无操作；x86-64 默认 Haswell（需 `-march=x86-64` 以便老 CPU）；`-f` 列表固定、无 coverage、仅支持 `-fsanitize=undefined`；Windows x64 自述 experimental。**社区/独立测试反馈正确性仍有坑（不宜作为唯一可信编译器）**；许可证允许编译产物归用户，但 FTLC 名称/logo 为商标。

**定位建议（实验，不破坏现有零依赖/可复现纪律）**：
- **不 vendor FTLC 源码/二进制进仓库、不自动下载、不进运行时依赖**；由维护者/实验者手动安装或在本地临时目录放置（记录版本+`checksums.txt` SHA-256，如 0.5.0 x64-windows `0e2406e4…`），作为**可选外部构建工具**，与现有 `gcc/clang` 同层（`MING_CC` 预探测链）；`gcc/clang` 仍是 canonical 参考编译器与 CI 必测，FTLC 失败/不支持则明确回退/拒绝，不静默。
- **用途 1（先做）**：用 FTLC 编译我们自己的 C 产物评估收益与风险：`ming cc --emit-c` 生成代码、`ming build --target native`、以及 Phase B `runtime/mingrt` 的 C 运行时代码。对比 GCC/Clang 与 FTLC：编译耗时、exe 体积、启动/RSS、输出/exit/panic 首行/诊断逐字节一致；重点核对 f64 输出/数学、`printf`/`snprintf` 百分比/格式化、`str`/UTF-8、内存/未定义行为、flag 兼容（`-O2/-o/-march=x86-64`，Windows `-lws2_32` 等是否需适配）。
- **用途 2（Phase B 新运行时）**：以 FTLC 的 C23/C++23 + 自带 runtime/静态 exe 能力为**实验编译目标**，写出新的 `runtime/mingrt`（C23 或 C++23，零第三方源码依赖，不使用其 std 容器语义影响 Ming 输出；见 B1），目标静态单文件/极小启动；同时始终保留 gcc/clang 构建路径与 parity 测试，产物必须双编译器验证一致后才可发布/宣传。
- **不采用**：直接把 FTLC 的 C/C++ 标准库语义当作 Ming 语言运行时语义（其数学末位、哈希/顺序、locale/宽字符、rand 等与 Ming parity 合同冲突风险）；不把 FTLC 作为 CI 唯一编译器；不将 FTLC 二进制纳入 `package.json`/Release 默认资产（如需可选分发另行 ADR+校验和）。
- **可行性 spike（M0，先于 M1 正式实现）**：① 本地临时安装 FTLC 0.5.0（x64-windows/Linux，校验 SHA-256）；② 编译最小 C hello 与 `ming cc --emit-c` 代表夹具（math/fs/net/mem/panic），对比 gcc 输出与产物；③ 记录支持的 flag/平台/失败模式；④ 写一个最小 `runtime/mingrt/hello.c`（C23）用双编译器编译对比启动/体积/RSS；⑤ 输出 spike 报告 + ADR-039 草案。spike 期间不改现有 `src/`/CI 必测；通过后再决定 FTLC 在 Phase B 中的角色（首选实验编译器 / 仅可选后端 / 放弃）。

## B0.2 失败/停止条件（含 FTLC 实验）
- M1 parity 成本高、仅覆盖极少数程序或 FTLC 在双编译器对比中无法通过（输出/panic/数学/平台稳定性不达标）→ 停止 Phase B / FTLC 实验，记录报告并退回 Phase A；不启动全原生工具链重写。
- FTLC 若仅适合作为可选外部构建工具（不进默认/CI 必测），则保留为维护者实验后端；不 vendor、不自动下载、不冒充已验证。

## B1. M1 最小可行原型（C 字节码解释器 + 工件加载器）
- **交付**：`runtime/`（不加入 `src/*.js` 覆盖口径）下 C 运行时（单文件或少量文件）+ 构建脚本；`ming build` 新 target 生成最小工件；`mingrt` 读取并执行 hello/fib/循环/字符串基础/Vec 基础。
- **硬指标**（目标，基于本机/CI 实测后标定）：启动 ≤5–10ms、RSS ≤10MB、二进制 ≤1MB；输出/退出码/panic 首行与 tree/VM/wasm/C 一致；不支持子集具名拒绝（构建期 + 加载期）；C 无第三方库；Windows/POSIX 可编（ubuntu/macos c-backend CI 跑，Windows 按 gcc 可用跳过）。
- **trips**：先写最小差分 corpus（hello/fib/loop/str/Vec）+ 复用 fuzz 子集随机程序；不通过就 fail-closed 删减支持面。
- **产出**：ADR 落盘 + 原型报告 + CI 测试门（不阻塞现有套件；可独立测试脚本 + docs-and-matrix/c-backend 步骤）。

## B2. M2 扩展到实用子集
按顺序并逐个过差分/parity：`Vec` 完整、`Map`、`struct`/`enum`/`Option`/`Result`、契约运行时检查、资源/步数限制与分配计费口径、字符串/UTF-16 细节；每加形态先写正/负/panic/边界差分测试与 fuzz；不满足 parity 的形态保持 fail-closed，不半支持。

## B3. M3 打包/发布/度量
- 按平台构建 `mingrt`（复用 `ming cc --target` 的 7 triple/MING_CROSS_CC 工具链策略），Release workflow 可选资产（不替代 zip 源码/SEA；需维护者决定）；`perf` 增加 `native_runtime_exe_kb`/`native_runtime_startup_ms`/`native_runtime_rss_mb` 趋势指标；支持矩阵/文档诚实标注支持子集与限制；不自动 npm 发布。

## B4. 风险与回退
| 风险 | 缓解 |
|---|---|
| 语义 parity 漂移（i64/BigInt、UTF-16、Map 插入序、求值序、深拷贝、panic 文本） | 先冻结最小子集；每条正/负/panic 差分测试；随机 fuzz 对比 tree/VM/wasm/C；不支持 fail-closed |
| 内存管理（GC/深拷贝/计费） | 先 arena/引用计数或受控 GC 设计；`--max-alloc` 若纳入须同口径；先拒绝不支持特性 |
| C 跨平台/工具链 | 复用 `crosstarget` 7 triple 与 gcc/clang/mingw；CI ubuntu/macos 实跑，Windows 可跳过+文档；不下载工具链 |
| 维护两套执行器成本 | C 运行时只做部署执行子集；不碰 Node 编译器/检查器；每形态有矩阵/测试成本预算；M1 不达标即停 |
| 体积/性能未达标 | 用 `perf` 指标反向验证；不宣传未测数字；不替换默认 CLI |
| 安全承诺被误读 | threat-model 明确非沙箱/受信基座/支持效果集，不新增承诺面 |

---

## 优先级与当前行动

1. **先收尾当前在途**：Stage3a + lexer 惰性表 + fuzz harness 修复；完成本地完整插桩覆盖率（2926 全量）→ `--write-baseline`（v1.27.3）→ 同步 `docs/coverage-baseline.md` → 推送并真实 CI 绿。之后按本计划启动 Phase A。
2. **Phase A 启动顺序（建议）**：
   - **A3a** LSP memoization（小、低风险，1 个提交可验收）；
   - **A3b** MCP 常驻静态 worker（高收益，拆 1–2 个提交：worker 协议/入口重构 → MCP 路由/超时/回退/测试）；
   - **A1a** C `Vec[str]` 完整形态；
   - **A1b** C 字符串方法/bench #4；
   - **A2** Web/AOT 守卫 Minor 收尾；
   - A1c/项目级缓存等按收益再评估。
3. **Phase B / FTLC 实验（维护者 2026-12-29 明确“做新的，做强的”）**：Phase B 作为独立实验轨立即启动 M0：先做 FTLC 0.5.0 可行性 spike（临时目录内校验安装、编译 Ming C 产物与最小 `runtime/mingrt/hello.c` 双编译器对比、尺寸/启动/RSS/输出/flag 兼容记录）+ ADR-039 草案；通过后进入 M1 新 C/C++ 运行时原型（FTLC 为实验首选编译目标、gcc/clang 为 canonical 双验证，绝不牺牲 parity/一致性）；Phase A 持续按优先级并行/顺序推进，Phase B 不阻塞 Phase A。

---

## 附：可执行验收命令（每切片通用）
```bash
node tests/run.mjs --parallel
node tests/fuzz.mjs --seed 44044 --count 40
node tests/fuzz.mjs --seed 777 --count 40          # 视风险抽测
node tests/docs_check.mjs                          # 30/30
node tests/known_defects.mjs                       # 18 items ✓
node tests/coverage_gate_test.mjs                  # 49/49
node tests/web_test.mjs / node tests/playground_test.mjs  # Web/A1 相关时
node tests/mcp_test.mjs / node tests/lsp_flow.mjs        # A3 相关时
node bin/ming.js perf --quick --json               # 观测 mcp_warm_ms/产物尺寸
node scripts/perf_trend.mjs --self-test
git diff --check
```

---

## §B-M1 实测记录（2026-12-29；FTLC M0 spike + Phase B M1 原型；实验轨，默认关闭）

> 交付物：`docs/adr-039-native-runtime.md`（提案/实验，含完整工件 schema、parity 合同、FTLC 评估、M1/M2/M3 与停止条件）、`runtime/mingrt/{mingrt.c,compile-proto.mjs,build.mjs,README.md,.gitignore}`、独立测试 `tests/native_runtime_test.mjs`（不并入 `tests/run.mjs`/2926 套件）、报告 `.superpowers/sdd/improvement-plan/p4-b-m1-runtime-report.md`。**零 `src/`/`bin/`/既有测试/版本/诊断码/语义/基线改动**；无 push/tag。

### B0.1 FTLC 0.5.0 M0 spike（已验证事实）
- 工具：FTLC 0.5.0（`ftlc 0.5.0 (x64-windows, experimental)`），本地二进制临时路径验证，sha256 `0e2406e44de958ac436d576a3140c5f845f7d0355f3431c5883d1c74a9378794`；许可证 MIT + runtime exception；平台 x86-64 Linux 稳定、arm64 Linux / macOS Apple silicon / x86-64 Windows 实验；WASI 需源码构建。
- 用法/限制：`ftlc -march=x86-64 -o out.exe hello.c` 可用（x86-64 基线避免 Haswell 默认；支持 `-O0/-O3/-Wall/-Werror/-std=gnu23`，默认 `-O3`/`gnu23`）；无预编译库链接（`-lm`/`-lpthread` no-op，`-lws2_32` 被拒绝）；自带 runtime/library 的数学末位、`rand()`/哈希/容器顺序等与 gcc 不同——**不依赖 FTLC 标准库语义作为 Ming 语义**。
- 体积实测：最小 C hello FTLC **17,920 B** vs gcc **87,313 B**；`ming cc --emit-c examples/hello.ming` C 经 FTLC **46,592 B**（输出正确，有 unused variable 警告）vs gcc **89,288 B**。
- 结论：保留 FTLC 为**可选实验构建编译器**（`MING_FTLC`/PATH 探测，不 vendor、不自动下载、不进 CI、不进默认/Release 资产），gcc/clang 为 canonical；任何产物须双编译对比一致（本机 gcc/clang 中 clang 未安装未实测）。

### Phase B M1 原型（已交付，实验）
- **实现**：`runtime/mingrt/mingrt.c`（C23 单文件，仅标准 C 头文件；栈式字节码解释器 + 严格工件加载器；加载器校验 magic/版本/标志/FNV-1a/段边界/操作码/操作数/函数名唯一/唯一 main/每函数末指令必须为 `RETURN`，并做解释器纵深防御（取指前复核 `entry <= pc < end && pc < code_count`，`PUSH_STR`/`JMP*`/`CALL` 复核索引，越界走 `M4001[panic]` exit 101 不 OOB）；i64 检查溢出 M4002、除/模零 M4004、>250 层递归 M4005（含 main 帧，与 tree 同口径）；panic 首行 `<file>:<line>:<col>: error <code>[<name>]: <message>` + exit 101；`main -> i64` 退出码 mod 256；Windows 二进制 stdio 仅 LF）；`compile-proto.mjs`（零依赖 Node ESM，只读复用 `src/checker.js`/`parser.js`，先跑完整 checker 再 fail-closed 白名单编译；子集外 `mingrt-unsupported: ... (at file:line:col)` exit 1；仅在成功后临时文件+rename 原子写目标，任何失败删除陈旧/半成品目标（`-o` 与输入同路径则保留输入））；`build.mjs`（gcc `-std=c23 -O2 -Wall -Wextra -Werror`；FTLC `-march=x86-64`；`build.json` 记录路径/版本/命令/源码 sha256/产物字节数，无时间戳）；独立工件 `ming-native-artifact/1`（小端：52B 头 magic `MNGA`/版本/标志/FNV-1a 校验和/段长 + 源路径段/字符串表/函数表/20B 定长指令；不触碰既有 `ming build` AOT 字节码）。
- **M1 子集（冻结）**：`main with io`（unit 或 `-> i64`，无参数）+ 纯函数/`with io` 函数；类型 i64/bool/str/unit（unit 仅隐式）；let/mut/块级遮蔽/`_`；`= += -= *= /= %=`；if/else if/else（语句/表达式）；while；range-`for`（lo/hi 在外层作用域从左到右各求值一次后再绑定循环变量——循环变量遮蔽外层同名变量时端点仍解析外层绑定；`break`/`continue`）；`return`；一元 `- !`；二元 `+ - * / % == != < <= > >= && ||`（短路；str `+`/比较用 UTF-16 码元序；全部 i64 运算检查溢出）；直接调用/递归；内建 `print`/`str`；字符串插值。子集外（async/host/extern/net/serve/fs/exec/ffi/unsafe/asm/eval/sync/闭包/HOF/Json/struct/enum/trait/impl/Option/Result/Vec/Map/契约/test/use/const/泛型/`pub fn`/浮点/窄整数/位运算等）编译期具名拒绝，加载期未知操作码/越界操作数/坏校验/未知版本/标志/缺 RETURN/重名/非法函数表拒绝。
- **实测（本机 win32 x64 / Node v24.11.0 / gcc 16.2.0 / FTLC 0.5.0）**：
  - `node --check runtime/mingrt/build.mjs runtime/mingrt/compile-proto.mjs tests/native_runtime_test.mjs` 通过。
  - 有 FTLC（`MING_FTLC=...`）：**260 pass / 0 fail / 0 skip**；无 FTLC：**206 pass / 0 fail / 1 skip**（FTLC 腿显式跳过并打印原因，不伪绿）。覆盖：18 正常夹具（含 range-for 端点双向遮蔽、端点左到右各求值一次/空区间）对 `--tree`/default/`--no-wasm` stdout+exit+stderr 逐字节一致；9 panic 夹具 exit 101 + stdout + stderr 首行逐字一致（M4002 加/减/乘/除法溢出/取负溢出/复合赋值，M4004 除零/模零，M4005 深递归）；18 子集外源码（含 `pub fn`）具名拒绝+源位置+无工件；21 类损坏/畸形工件（截断/未知版本/标志/校验和/段偏移/尾随字节/未知操作码/越界字符串索引/非零 padding/缺函数末 RETURN（单函数与多函数非末函数）/非法跳转目标/越界局部槽/函数表 reserved/函数区间不连续/nlocals 超限/main arity/缺 main/重复 main/重名函数）双二进制 exit 1 无信号且 stdout 为空；stale 目标：checker/unsupported 失败删除已有目标、`-o==输入` 保留输入、成功覆盖已有目标、无临时文件残留（7 项）；CLI 错误路径；重复编译逐字节确定；gcc 70,802B / FTLC 75,264B 双编译对全夹具输出/退出码/panic 首行逐字节一致。
  - 编译耗时（本机，波动）：gcc ~0.78–0.99s；FTLC ~0.10–0.11s。粗测进程启动（`process.hrtime` 包裹 spawn，仅信息性）：gcc `--version` 中位约 7.6–18.6ms、跑 hello 约 8.4–19.4ms；FTLC 约 9.4–20.4ms；`node bin/ming.js run hello --tree` 约 131–170ms（含 Node 启动）。**RSS 未测**（PowerShell 5.1 `Start-Process` 不暴露峰值工作集，不编造数字）。
  - 既有引擎分歧观察（未改 `src/`；登记 known-defect candidate，未改 `docs/known-defects.json`）：`f(249)` 在 `--tree` 报 M4005 而 `--no-wasm` 成功；`f(250/251/1000)` 在 `--tree`/`--no-wasm` 报 M4005 而默认（VM+wasm）成功返回；`mingrt` 采用 tree 口径（含 main 帧 >250），M4005 差分只与 tree/--no-wasm 比较。M1 未实现完整 panic 渲染（不输出源码摘录/调用栈后续行）、无 GC/配额/`--max-steps`、非沙箱、未测 clang/Linux/macOS/fuzz/恶意工件资源耗尽（结构畸形工件已 fail-closed 测试）。
- **状态**：M1 原型达成（实验轨，默认关闭；含评审修复：range-for 端点外层作用域、加载器 RETURN/结构校验+解释器越界防御、`pub fn` 拒绝、失败编译删除陈旧目标/原子写、畸形工件测试扩面）；M2（Vec/Map/struct/enum/Option/Result/字符串方法/契约/限额与 GC 口径）与 M3（打包/发布/perf 指标）**未开始**，须维护者按 ADR-039 §7 停止条件另行批准；不启动全原生工具链重写。
- **验证**（本任务，不跑 13 分钟全量套件）：`node --check` 通过；`tests/native_runtime_test.mjs` 260/0（有 FTLC）与 206/0/1 skip（无 FTLC）；`tests/docs_check.mjs` 30/30；`tests/known_defects.mjs` 18 ✓；`tests/coverage_gate_test.mjs` 49/49；`git diff --check` 干净；`AGENTS.md` 160 行 / `docs/quickref.md` 400 行；未改 `tests/perf.baseline.json` / 覆盖率基线。
