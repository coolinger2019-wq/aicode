# AGENTS.md — Ming 项目 AI 协作指南

> 任何 AI 代理在本仓库工作前必读。人类维护者同样适用。
> **Ming（明）**——程序的含义必须和它写出来的一模一样。

---

## 1. 项目是什么

Ming 是一门为 **AI 与人类协作** 设计的编程语言（当前 v1.27.4，1.0 已正式发布），目标是让生成式 AI 更难写出错的代码、更容易被验证。核心立场：

- **显式**：无隐式转换、无 null、无真值化、无操作符重载、`mut` 显式声明
- **效果系统**：副作用必须声明并逐层传播（`with io, fs, ffi`），门禁即安全边界
- **值语义**：赋值/传参深拷贝，无别名 bug；确定性（Map 插入序、求值序、溢出必 panic）
- **机器友好**：所有工具支持 `--json`；稳定诊断码 M1xxx–M4xxx / W3xxx 带 hint
- **多后端**：树引擎 / 字节码 VM（含 WASM 分层）/ C 原生后端（`ming cc`）；三/四引擎差分是语义合同

## 2. 第一原则

1. **先读文档再动手**：`docs/quickref.md`（单文件完整速查，≤400 行，先读这个）、`GUIDE.md`（使用指南与权威细节）、`docs/design.md`（设计哲学与北星）、`docs/diagnostics.md`（诊断码表）、`docs/threat-model.md`（承诺面/可信基/已知洞——**不是形式化证明**；声称任何验证/安全性质前先读）、`skills/ming/SKILL.md`（Agent Skill 工作流 SOP，按需加载）、`README.md`（状态与路线图）、`docs/plan.md` / `plan.md`（计划与执行弧线）、`docs/references.md`（参考语言跟踪）。
2. **计划落盘**：长期工作在 `docs/plan.md` 登记；已完成项移出。
3. **用 Ming 写 Ming 工具**（维护者明确要求）：遇到不便的工具缺口，优先用 Ming 编写（见 `tools/`），工具的真实使用即语言验证——使用时发现的 bug 必须修复并补测试。
4. **只承诺测过的**：设计文档 ≠ 已交付；任何声明必须能被 `node tests/run.mjs` 或差分模糊器证明。

## 3. 仓库结构

```
bin/ming.js          CLI 入口（run/check/test/fmt/doc/build/cc/lsp/repl/api/doctor/version）
src/                 lexer → parser → checker → compiler → interp/vm/wasm/cbackend
                     diag（诊断码与格式化）· artifact（AOT 字节码产物）· fmt · lsp · repl · manifest
                     proofsmt（S-1 SMT-LIB 导出）· bridge（S-4 契约桥：extract/loadStubs/M3052）
tests/run.mjs        回归套件（2938 项，含各版本分节 §1..§166（165 节，§163 保留）；每次运行全量，无分节过滤）
tests/mcp_test.mjs   MCP 服务器独立测试（`bin/ming-mcp.js`，103 项；`node tests/mcp_test.mjs`）· `tests/mcp_worker_test.mjs` MCP 常驻静态工具 worker 独立测试（A3b：79 项；`node tests/mcp_worker_test.mjs`）· `tests/lsp_flow.mjs` LSP 会话测试（A3a memoization 加固：29 项；`node tests/lsp_flow.mjs`）
tests/web_test.mjs   Web 目标独立测试（`src/webtarget.js` 140 项；`node tests/web_test.mjs`）· `tests/playground_test.mjs` 静态 playground 生成器（96 项；`node tests/playground_test.mjs`）· `tests/eval_reference_test.mjs` 参考评测报告（47 项；`node tests/eval_reference_test.mjs`）· `tests/vscode_ext_test.mjs` VS Code 扩展脚手架离线测试（P3-D；61 项；`node tests/vscode_ext_test.mjs`；mock 宿主非真实 VS Code）
tests/sea_test.mjs   Node SEA 单可执行测试（`scripts/build-sea.mjs`，46 项；`node tests/sea_test.mjs`；`--bench` 复测启动）
tests/vmopt_test.mjs VM 优化语义边界回归（独立脚本，40 项）
scripts/             Node SEA 构建（`build-sea.mjs` + 自写 ESM→CJS 打包器 `esm-bundle.mjs`；构建期可选 postject，不入运行时依赖）· `verify-proof.mjs`（外部证明验证入口：cert_check/z3_check/Python verify_cert）· `build-playground.mjs`（P3-A 静态 playground 生成器：`--target web` 预编译示例，默认 `dist/playground/` gitignored）· `eval-reference.mjs`（P3-C 参考评测报告生成器：确定性重放 6 个语料参考任务 → `docs/eval-reference-report.json`；非外部模型评测）· `perf-mcp-driver.mjs`（P4-0 MCP warm 计时驱动：单服务器进程 initialize+runs 次 tools/call ming_check 单行 JSON）· runtime/mingrt/ Phase B M1 实验原型（原生 C 运行时 + Ming 子集工件编译器 + build.mjs；gcc canonical/可选 FTLC 双编译；默认关闭、不并入 2938 套件；独立测试 tests/native_runtime_test.mjs；ADR-039）
tests/fuzz.mjs       多后端差分模糊器（树 / VM+wasm / VM-only / C 腿；wide 族含 std 窄型形态 tbase64/tutf8/tcompress/tflag）
tests/proof_fuzz.mjs 静态证明模糊器（边界证明 1/2 + summaries + v0.57 loops 模式；反例独立求值器）
tests/bench.mjs      性能基准（tree vs vm(wasm) vs cc；v0.57 基线对比 --write-baseline）
tests/coverage.mjs   覆盖率观测（NODE_V8_COVERAGE；信息性不设门槛；基线见 docs/coverage-baseline.md）
tools/               自举工具（20 个，Ming 自写）：mingkit 文件补丁（read/write/replace 恰好 1 处/insert/del/count）·
                     edit 行级编辑（按行号，与 mingkit 按模式互补）· engdiff 三引擎差分 · diaghot 诊断热力图（目录展开 + --top）·
                     wc 行词字节（多文件 + total）· tree 目录树（深度可选）· find_files 按名查找 · json_query JSON 点路径（a.b.0.c）·
                     todo_scan 待办扫描 · log_analyzer 日志计数 · batch_rename 批量改名（幂等）· file_organizer 按扩展名归档 · xnsni URL→xn-- 十六进制 SNI 改写助手 · xnopen 改写+自动探测+Chrome 启动（CCS 2026 §4.3；探测对比原/改写响应码；Chrome 无法改 Host 头的硬限制如实内置）· certverify 证书自洽校验（§10 冻结判据的 Ming 第二实现，仅自洽 MVP；对照 SMT 重算登记候选）· treehash 目录确定性指纹（逐文件行 + TREEHASH = sha256 拼接串；内容级 sha256 受污点契约所限——指纹 = 路径+字节长度，如实标注）· semver 语义化版本比较/bump/check（strict 数值段，不支持 prerelease）· moltbook moltbook 应用集成客户端（agent 注册/登录/查看/答复/查询八子命令；--base-url/--creds；api_key 永不打印；污点链经 sanitize_cli_path + body 出向透传，ADR-016）。
                     纪律：错误走 stderr、失败退出码 1；破坏性操作目录必须显式给出；全部 `ming fmt --check` 规范
examples/            可运行示例 · editors/vscode/ VS Code 扩展脚手架（P3-D 预览：离线协议桥+mock 宿主已测；真实宿主未验证、未打包/未上架；零依赖）
docs/                design.md 设计 · diagnostics.md 诊断码 · capabilities.md 能力矩阵 · plan.md 计划 · improvement-plan.md 改进计划(v1.27.1 起 P0–P3;P0 于 v1.27.2 完成;P1–P3 已随 v1.27.3 发布，余项 P2-3a2a/ADR-037 M1 待做) · known-defects.json 已知缺陷机器可读台账(§159) · llm-research.md LLM 研究支持设计稿(M1–M3 已交付) · eval-protocol.md 评测/奖励协议(scripts/eval.mjs、scripts/llm-cassette.mjs;不是 OS 沙箱;§11 外部 agent playbook) · eval-reference.md 参考评测报告快照与边界(P3-C;docs/eval-reference-report.json;非外部模型评测) · vscode.md VS Code 扩展脚手架(P3-D;离线协议桥+mock 宿主已测，真实宿主未验证/未上架)
docs/threat-model.md 威胁模型（承诺/不承诺、可信基 14 项、已知洞、AI 生成代码威胁；非形式化证明）
docs/verdict.md      `ming check --verdict` 裁决协议（`src/verdict.js`，`ming-verdict/1`，§149 36 条）
docs/contract-coverage.md 契约覆盖率（`src/contractcoverage.js`，§151 24 条；只统计声明非证明）· docs/rattle-followup-eval.md Rattle 后续 4–6 项评估（§30）· docs/adr-037-loop-invariants.md 显式循环 invariant 注解 + 外部 SMT/Why3 旁路 ADR（P3-E；M0 已裁决 2026-12-28：方向批准、语法暂缓 sidecar-first、实现未开始，零代码/冻结协议与 syntax 零变更）· docs/adr-038-fs-symlink-policy.md fs 符号链接与 Windows 路径边界裁决（ADR-038，2026-12-28：保持词法授权+文档化残余，P2-3a2a lstat parity 待做，实现未开始）· docs/native-target.md native 目标（`build --target native`，§153/§154）· cross-compile.md 跨编译目标（`ming cc --target` 7 triple）与 native/SEA 分发限制（P3-B；无预编译二进制/npm 未发布）· docs/adr-039-native-runtime.md 原生 `mingrt` 运行时 + Ming 子集工件原型（Phase B M1，实验/opt-in；FTLC/gcc 双编译；未进入 2938 套件）
GUIDE.md             使用指南 + 修订记录（每次改动必须登记）· 治理文件 SECURITY.md 安全披露 / CONTRIBUTING.md 贡献指南 / CHANGELOG.md 变更记录
skills/              Agent Skill（`ming/SKILL.md` 工作流 SOP + `README.md`；含 `--verdict` v1.27.0+）
```

## 4. 常用命令

```bash
node bin/ming.js run   examples/hello.ming        # 运行（默认 VM+wasm）
node bin/ming.js run   f.ming --tree              # 树引擎对照
node bin/ming.js run   f.ming --no-wasm           # VM 关闭 wasm
node bin/ming.js run   f.ming --strict-wasm       # wasm 回落可见失败（exit 2；与 --tree/--no-wasm 互斥）
node bin/ming.js check f.ming --json              # 类型检查（JSON 协议，含 fix 处方）
node bin/ming.js check f.ming --strict-wasm       # 检查 + wasm 分层存活验证（eligible 回落 → exit 2）
node bin/ming.js test  f.ming                     # test 块
node bin/ming.js fmt   f.ming --write             # 唯一风格
node bin/ming.js build                            # 项目模式：dist 字节码产物（AOT；v0.49 内容寻址缓存，命中即跳过）
node bin/ming.js build --with-source              # 附带源码
node bin/ming.js build --clean-cache              # 清理缓存与 dist 并全量重建
node bin/ming.js tools --list                     # 自举工具统一入口（工具本体仍是 Ming）
node bin/ming.js tools patch f.ming 旧串 新串      # 精确替换恰好 1 处（0/多处拒绝）
node bin/ming.js tools diff f.ming                # 多引擎差分（engdiff 路由）
node bin/ming.js cc    f.ming                     # C 原生后端（需 gcc/clang）
node bin/ming.js cc    f.ming --emit-c|--no-run|--static
node bin/ming.js bridge extract --from ts f.ts --out 目录   # TS JSDoc → .mingi 契约桩（v1.2 S-4；确定性输出）
node bin/ming.js check f.ming --stub 目录          # 契约桥核对：同名 extern fn 签名失配 → M3052
node bin/ming.js repl|lsp|doc|version
```

自举工具（推荐一律走 `ming tools` 统一入口；`--` 之后的参数透传给工具本体）：

```bash
node bin/ming.js tools patch f.ming 旧串 新串        # 精确补丁恰好 1 处（0/多处拒绝）
node bin/ming.js tools edit show f.ming 1 20         # 行级编辑（show/get/set/ins/del/sub/append）
node bin/ming.js tools diff f.ming                   # 三引擎差分一条命令
node bin/ming.js tools diag src -- --top 5           # 诊断热力图（目录递归 + Top-N）
node bin/ming.js tools json pkg.json deps.0.name     # JSON 点路径（obj 键 + arr 下标）
node bin/ming.js tools wc a.txt b.txt                # 行/词/字节（多文件附 total）
node bin/ming.js tools tree . 2 | todo .             # 目录树限深 / 待办扫描
```

**工具优先判据**（usage-audit 待办收口，2026-11-15）：文件内**精确字符串补丁**用 `ming tools patch`（0/多处拒绝，禁止手工 sed 风险）；**按行号编辑**用 `ming tools edit`；**JSON 字段提取**用 `ming tools json`（点路径 a.b.0.c）；**诊断热点定位**用 `ming tools diag`；**多引擎输出对照**用 `ming tools diff`。目录树/待办/查找/批量改名同理优先 tools——工具即语言验证面，使用中发现的 bug 与语言 bug 同等对待。

## 5. 测试与验证（提交前硬门槛）

```bash
node tests/run.mjs                    # 全量回归，必须 0 失败（每次全量运行,无分节过滤;约 6–20 分钟）
node tests/fuzz.mjs --seed 44044 --count 40   # 差分模糊（多后端必须 0 分歧）
node tests/bench.mjs                 # 基准（信息性；无编译器时 C 腿自动跳过）
```

- C 腿/编译器相关：本机 gcc 在 `C:/w64devkit/bin/gcc.exe`，探测顺序 `MING_CC` → PATH → 已知便携位置；无编译器时相关测试自动跳过（保持绿）。
- 新增功能必须同时：实现 + 分节测试 + 文档（GUIDE 修订记录、诊断码表、能力矩阵按需）。
- 套件分节并行化（2026-11-22；P1-1a 拆分 + P1-1b 重均衡，单一来源 = `tests/sections/manifest.json`，现行 8 组 LPT 均衡）：新增/改名/删除分节必须同步 `tests/sections/sec-<节>.mjs` 与清单 `sections`/`group` 映射（未登记/缺文件/多余 sec-*.mjs → `--parallel`/`--groups` 启动即 exit 2 具名）；固定端口/非 0 监听类分节同组串行（现行 §66/§68/§111 同组），`listen(0)` 动态端口分节可分散；缓存清/删/命中连续性分节同组串行（现行 §61/§76/§77/§104/§138 同组：§61/§76 全目录删 `.ming-cache/tools`，§77/§104/§138 断言命中，其余组不得并发触碰）；有跨节标识符依赖的分节必须同组（§1+§6）；`--jobs N` 为上限并发组数，默认并发 = min(组数, 可用 CPU 数)。

## 6. 硬规则

1. **语言语义不可静默改变**。三引擎输出必须一致；panic 的消息与退出码 101 必须逐字对齐（含 M4002/M4003/M4004/M4006/M4007/M4013）。
2. **诊断码稳定**：新增用空号段（M5xxx 之外的 M4xxx 余量、W3xxx 余量）；已发布码不得改号。新码三处登记：`src/diag.js` CODES、`docs/diagnostics.md`、测试。
3. **不引入第三方依赖**：工具链与运行时保持 Node ≥ 18 零依赖。
4. **效果门禁**：碰 io/fs/net/ffi 等能力的代码必须在签名声明；extern fn 隐含 `ffi`。无门禁代码在类型层不得触达危险面。
5. **值语义**：Vec/Map 赋值/传参深拷贝；C 后端用 `ming_vec_copy`/`ming_map_copy`，wasm 用 `ming_copy_vec`。
6. **wasm/C 资格**：资格分析单一事实来源在 `src/wasm.js`（`analyze(opts)`）；wasm 路径不传扩展旗标（严格），C 后端按 C1/C2/C3 旗标放行；extern fn 预标记并跳过桩体。
7. **确定性**：不得引入依赖时间/随机/哈希序的行为；测试与基准的输出必须可复现。
8. **稳定性契约**：1.0 起承诺面（docs/stability-contract.md §2 P1–P8）的破坏性变更必须走该契约 §4 弃用流程（弃用警告 ≥1 个 minor → 移除；安全修复例外须 plan 登记 + 最小复现 + 零校准审计）；T2.2 冻结令已确认（2026-11-22）——冻结面（语法/关键字/类型面/效果名/诊断码族/内置函数）冻结期不新增；**冻结令已随 v1.00.0 GA（2026-11-23）解除**（冻结令管开发期，契约管 1.0 后用户兼容）。

## 7. 提交规范

- 消息：`Ming vX.Y.Z — <一句话摘要>`，正文用中文列要点（含测试数量与关键修复）。
- 版本三处同步：`package.json`、`bin/ming.js` 的 `VERSION`、GUIDE 修订记录新增条目；**每次版本发布必须同步更新 README.md 路线图与 docs/plan.md（已完成项移出、新版本条目登记）**，避免文档与实现漂移。
- 提交前：`node tests/run.mjs` 全绿；模糊器抽查 0 分歧。
- 已知环境事项：本机 Git 推送需 `GIT_CREDENTIAL_HELPER=false`（Windows 凭证管理器缓存了 gitee 凭证）；远程是 GitHub `coolinger2019-wq/aicode`。
- 会话工件（`.zcode/`）不入库（已在 .gitignore）。

## 8. 常见任务速查

| 任务 | 步骤 |
|------|------|
| 加一条静态检查/警告 | `src/checker.js` 发射点 → `src/diag.js` CODES → `docs/diagnostics.md` → `tests/run.mjs` 分节测试（正/负例） |
| 加 std 函数 | `src/interp.js` 效果函数 switch → checker 签名表 → GUIDE 文档 → 双引擎测试（tree/vm 一致） |
| 改 C 后端 | `src/cbackend.js`（资格经 wasm.js）；跑 `ming cc --emit-c` 快照 + 四方一致 + panic 首行对齐测试 |
| 改 wasm | `MING_WASM_DEBUG=1` 验证编译/实例化存活（§32 门禁）；保持三引擎差分绿 |
| 修语义 bug | 先写最小复现 → `tests/run.mjs` 回归（双引擎/四后端）→ 再改实现 |
| 加自举工具 | `tools/<name>.ming`，入口 `fn main(args: Vec[Untrusted[str]]) -> i64 with io, ...`（v0.82 ADR-008：argv 元素级污点——路径位过 `std.unstr.sanitize_cli_path`、数值位 `parse_i64`、内容位保污透传；净声明 `Vec[str]` → M3049）；**错误走 stderr、失败退出 1**；`ming fmt <文件> --write` 到规范（可能需两遍到定点）；`bin/ming.js` TOOL_CMDS 登记路由 + GUIDE 工具链表 + 测试 |

## 9. 已知陷阱

- **wasm 静默回落**：`tryCompileWasm` 失败返回 null 不报错；排查用 `MING_WASM_DEBUG=1`，并要求 `[wasm] fn <名字> OK` 且无 `REJECT`；或加 `--strict-wasm`（回落 → exit 2 并点名函数/原因）。v0.56 已修 W1 一元负号 / W2 循环内 if 的 break-continue br 深度 / F1 for-in continue 自增 / F2 `inferNumType`；**v0.59 已收口 #40 f64 局部/混合槽序、#41 Map 形参、#42 Vec 多形参、#43 str 返回、#45 值型 if、#46 块尾 unit if**，并修 6 个潜伏 bug（strConsts 空串 / VECMAP VOID / alloc 导入索引 / map_get 顺序 / 移位 64 / 守护口径）。**剩余守护**（不影响语义，strict 可见且原因具名）：VecLit 数值元素（容器表示未统一）、Vec 下标读/mut 元素写（宿主 `panic_m4003` 导入待补）、Option 消费链（宿主 M4006/M4007 导入待补）、f64 复合赋值等——见 plan §4.3.8/§5.1；改 wasm 签名/槽位/locals 时先跑 §63 P1 组（21 项）。
- **本地函数四条限制（v0.59 #44）**：函数体内 `fn` 是**块级条目**（同块可见、递归/互递归、契约同模块函数口径），但 (1) **不捕获外层局部**（引用 → check M3001；tree 帧 parent=null / VM 独立子函数帧同口径）；(2) **块级可见**（离开声明块即不可见）；(3) **泛型不支持**（**M3048**，专用码）且 **C 后端不支持**（`C1 不支持该程序形态: 语句 FnStmt`）；(4) **静态证明面不含本地函数**（M3041/M3042/M3045/W3105/proof-report 不遍历；运行时契约 M4015 仍执行）。同块 `let` 与 `fn` 同名、同块重名 `fn` → **M3009**；跨块遮蔽按词法最近块胜。M3047 已废弃不再发射——看到 M3047 即文档/实现漂移。
- **C 后端 panic 对齐**：`ming run` 的 panic stderr 含源码摘录与调用栈；C 侧只复刻**首行**（差分与测试均按首行比对）。
- **CRLF**：C 产物用 `_setmode(_O_BINARY)` 关闭 CRLF 翻译；`.gitignore` 与会话工件保持干净。
- **mingkit 转义**：只认 `\n \t \\` 一层；透明转义不存在，未知转义原样保留——嵌套 shell 时注意层数。
- **`Json` 类型**：unify 曾有 json 缺失分支 bug（v0.44 修）；Json 值可赋值/传参，但结构体不自动序列化（M3033）。
- **VM 操作数栈**：全帧共享 `valueStack`；`RET`/`?` 提前返回会截断到帧 `stackBase`（v0.44 修复 match-arm-return 残留）。
- **fmt 需两遍到定点**：注释瀑布按源行距保留空行,一次 `--write` 后注释占行可能触发再排;跑到 `fmt --check` 全绿为止(2026-11-12 已登记 plan.md #20)。v0.56 起 else/else-if 头行尾注释已一遍到定点(#22),且 `requires`/`ensures`/`invariant` 不再被 fmt 丢弃(#36);契约 `else` 插值消息已由 `msgRaw` 原样保留(v0.56.0 修,#39;运行时消息语义不变)。
- **strict-wasm 与解释器旗标互斥**：`--strict-wasm`（或 `MING_WASM_STRICT=1`）观测的正是 wasm 分层本身，与 `--tree`/`--no-wasm` 同时出现 → exit 1；strict 下 eligible>0 回落 → exit 2，非 strict 仍静默回落 exit 0（§57 v53.1-7 锁定）。**N-1 已修（v1.27.1，2026-12-19）**：`net(host=)/scheme` 现对每次 3xx 重定向逐跳复核（直连手动跟随 ≤20 跳 / 代理 ≤6 跳；userinfo fail-closed；跨 origin 剥离 Authorization/Cookie/Proxy-Authorization；裸 net 不变；§150 43 条回环回归）。v1.27.1 起包含本修复（v1.27.0 tag 仍含旧缺口）。
- **模糊器覆盖不等于语义证明**：v0.51.6 起生成器已含 `+=/-=/*=`（含 while 内）；VM 复合赋值窥孔 bug 曾因早期生成器不生成 `+=` 漏网。语义可疑时仍要写最小 .ming 复现跑 `--tree` 对照，别只信模糊绿。
- **unsafe 仅 C 原生可用**：`with unsafe`/`Ptr`/`std.mem` 在 tree/VM（以及 wasm 回落 VM）以 **M4016** panic（exit 101，消息逐字）；`ming cc` 是唯一真实执行者（C5 旗标仅 cc 路径传入）。`std.mem.alloc` 的 malloc 失败复用 **M4011**（不返回空指针）。悬垂/越界解引用是进程级 UB，Ming 不捕获——写 unsafe 测试时不要制造越界访问（§58 黄金均用 1–3 字节分配且界内）。
- **契约循环义务（v0.57）**：静态边界证明覆盖范围 for（`for i in lo..hi`，循环变量确定性符号 `i$<n>` + 半开区间假设入义务假设集）；**proven 不消除运行时 M4003**，`--warn-unproven-index` 对循环义务同口径（W3105）。脏循环（体内重赋值循环变量/改写外层可见变量/藏分支）、嵌套 for、`while`/`loop`、区间不可线性化一律静默放弃——"义务未采集"不等于"义务已证明"，别在文档或结论里混用。
- **解析深嵌套守卫（v0.73）**：parser 表达式递归深度阈值 120（合法边界实测 118 层;examples+tools 最大深度 12）——测试/示例语料嵌套勿超 118 层,超限报 M2001"表达式嵌套过深"(非 token 错位);跨机不承诺守卫先于裸崩（阈值按 Node v24/win32 实测）。**同族（v1.26.x CI 定案）**：引擎 250 层递归守卫在部分平台（macos runner）可能晚于 V8 原生栈耗尽——tree 腿走 bin RangeError 兜底通用 M4005（无位置行），v63.47 已按 v114.48 先例平台容忍（语义面 M4005 exit 101 / 不静默循环不放松）。
- **LSP 分帧是字节口径（v0.58）**：stdio JSON-RPC 的 `Content-Length` 按 **UTF-8 字节**计,消息体含中文/emoji 时按字符累计会截断会话——服务端与测试两侧都必须 Buffer 分帧（lsp.js LspServer 与 §62 lspParse 同款）;坏 JSON 体/空体帧不杀会话（parse 失败 → msg undefined,不发错误响应照常续读），排查用 `MING_LSP_TRACE=1` 观测 chunk 与缓冲。
- **`use std.str` 下调用/方法双形式解析口径（v0.58）**：裸调用形式 `str(42)` 永远是内建（编译器 compileNamedValue 内建分支先于 use 导入），方法形式 `str.join(v)` 按导入解析为 std 模块;模块级 `fn str` 遮蔽时模块 fn 赢;**局部变量遮蔽基名**（`let str: Vec[str]` 后 `str.join(",")`）按局部值的方法调用解析（checker/compiler/interp 三处同口径的遮蔽守卫）——改这三处任何一处都要跑 §62 v58.26/v58.27 三引擎断言。wasm 侧 `str.join` 所在函数非直接调用 REJECT（strict 可见回落,exit 2）,cc C1 发射期拒绝,均不影响语义正确性。

## 10. 当前状态与下一步

- **v1.00.0 GA → v1.27.4**（2026-11-23~12-29，**2938 项全绿**；§1–§166）：v1.02–v1.14 = 契约桥 1/2/3（ADR-018/019）+ Agent 原生协议（ADR-020）+ 参数化效果 fs/net/exec 与 C 后端 fs/net 发射（ADR-021–025）；v1.15–v1.17 = 无头浏览器自动化 + net 出站代理；v1.18–v1.26 = async v1（ADR-027/029，M3058/M3059/M4018）+ VM 蹦床化（ADR-028）+ 宿主 Future 桥（ADR-030）+ tree 同步宿主/多挂起点（ADR-031/032）+ tree 真挂起 = 求值器生成器化（ADR-033 第二步，M4021 退役）；Wave 3 C1（2026-12-18）= `ming perf` 性能/内存预算门禁 + 按命令惰性加载 + checker 热路径优化（§145）；Wave 3 C3（2026-12-18）= `ming cc --target <triple>` / `--target-list` 交叉编译目标（`src/crosstarget.js`，§146）；Wave 3 C2（2026-12-18）= `ming build --target web` 离线 Web 目标（`src/webtarget.js`，§147）；Wave 3 C4（2026-12-18）= `ming-mcp` MCP 服务器（`bin/ming-mcp.js`，`docs/mcp.md`，独立测试 `tests/mcp_test.mjs` 73 项，暴露 check/run/test/api/explain/effects/doctor 给 agent）；C1 后续（2026-12-18）= `ming check` 增量结果缓存（`src/checkcache.js`，§148：显式普通文件 + 仅 3 个允许旗标默认启用 `<cwd>/.ming-cache/check`，deps=入口+全部已加载模块 sha256，命中回放 stdout/stderr/exit 且不加载 parser/checker，`--no-cache`/`MING_CHECK_CACHE=0` 禁用，`MING_CHECK_CACHE_LOG=1` 观测，坏缓存/写失败静默回退）；C1 后续其余两项（2026-12-18）= VM 执行引擎热路径优化（`src/vm.js`/`src/interp.js`，`docs/vm-optimization.md`，独立回归 `tests/vmopt_test.mjs` 40 条；进程内纯执行核心 5 项几何平均 ≈1.26x，CLI 端到端 1.03–1.29x；结论：语义等价 JS VM 微优化不可达 10x）与 Node SEA 单可执行（`scripts/build-sea.mjs` + 自写打包器 `scripts/esm-bundle.mjs`，`docs/sea.md`，`tests/sea_test.mjs` 46 条；`version` 持平、`run hello` 快 ~9%、`check` 快 ~2.6%；`perf` 在 SEA 下不可用已登记）；**v1.27.0（2026-12-19）= 对照 Rattle 的三项**：`docs/threat-model.md`（承诺/不承诺、可信基 14 项、已知洞；非形式化证明，复核发现 net 重定向不重入授权门（N-1，P1，docs/plan.md §25；v1.27.1 已包含修复（v1.27.0 发布后修复）：逐跳复核 host+scheme + userinfo fail-closed + 跨 origin 剥离凭据，§150 43 条回环回归，见 plan.md §29）等边界已登记）、`skills/ming/SKILL.md`（368 行 Agent Skill 工作流 SOP + skills/README.md）、`ming check --verdict [--verdict-out <path>]`（`src/verdict.js` + `docs/verdict.md`，确定性 `ming-verdict/1` 裁决/假设 JSON，§149 36 条，绕 check 缓存；互斥 `--watch`/`--proof-report`/`--proof-format`/`--proof-manifest`）；**v1.27.1（2026-12-19）**：`ming check --contract-coverage`（`src/contractcoverage.js` + `docs/contract-coverage.md`，§151 24 条；只统计 requires/ensures 声明，不等于契约充分/被证明）、`scripts/verify-proof.mjs`（cert_check + z3_check + Python verify_cert：7 自洽 + proven/loop 配对；§152 7 条；无 z3/python 时 skipped 不失败）、`docs/rattle-followup-eval.md`（4–6 评估：4 不做证明助手化 / 5 性能不改代码·数量级走 wasm·C·AOT / 6 维持 ADR-035 Defer·不默认线性化）；**v1.27.1（2026-12-19）**：`src/cbackend.js` 空 `Vec` 字面量（vi64/vu8）发射 `ming_vec_lit(0,0)` → 动态 `Vec[i64]` push 循环进入 C 子集（§153 10 条；`Vec[u8]` let 标注经审查实测 u8 算术在 C/native 静默按 i64 执行，**已回退 C1 拒绝**；容器 `==`/`!=` 改具名 C1 拒绝）；`ming build --target native [file] [--out <目录>] [--json]`（`bin/ming.js` `cmdBuildNative`、`docs/native-target.md`、§154 22 条）经与 `ming cc` 同一 `emitC(result,compiled,{unsafe:true,asm:true})` 编译为本机可执行（默认 `<项目根或 cwd>/dist/native/<base>.c + <base><.exe>`）；不支持形态具名 `C1` 拒绝不写 .c/exe、check error 走 diagnostics、`--clean-cache` 互斥、无构建缓存/交叉编译/`--static`；**非全语言 JIT、不静默回退**；struct/闭包/`Vec[str]`/HOF 仍 C1 拒绝（wasm 已覆盖五个 bench 程序，未改 wasm.js）；**v1.27.2（2026-12-27）= P0 批次**：R2 Map 整数键类型保真（`__keyTy` 标签 + wire/AOT `kt`；§158 11 条）、#77 模块 const 初始化分配计费三腿对齐（`constBilling` 运行时首次物化重放；§160 12 条）、`docs/known-defects.json` 已知缺陷台账 + 校验器（§159 5 条；#58/#93/#94 订正为已修回归锚）、支持矩阵刷新/历史快照标注/治理文件与包元数据（`docs_check` 30/30；`docs/improvement-plan.md` P0 全部完成）；**P2-1a（v1.27.3，2026-12-27）**：`src/stdmeta.js` 增量 `STD_SURFACE`/`stdFunctionInfo` + §162 表面一致性守卫（7 条，套件 2851 项/§1..§162；`ming api` 输出逐字节不变、无元数据字段泄漏）；**P2-3a（v1.27.3，2026-12-27）**：fs 授权路径词法规范化（`\`≡`/`、`.`/`..` 折叠、目录自匹配、win32 ASCII 大小写、前导 `..` 不向上逃逸、C 显式长度表防 NUL 截断、UNC 冒号前缀与 JS 对齐；interp/checker/C 三腿对齐，符号链接/junction/8.3 短名仍登记为已知洞待独立 ADR）+ §164 14 条（评审修复后；套件 2865 项/§1..§164）；**P2-3e（v1.27.3，2026-12-27）**：C net 授权门 parity（userinfo `@` fail-closed / host+scheme 大小写不敏感）+ §164 v164.15–16（套件 2867 项/§1..§164）；**P2-3c（v1.27.3，2026-12-27）**：非参数化效果「无界设计」明文（threat-model §4.5 授权粒度表 / GUIDE §14 / quickref §7：仅 fs/net/exec 参数化，io/time/env/rand/crypto/sync/eval/ffi/unsafe/asm/async/host 与裸 proc/exec 显式无界，带参 M2008；`env("KEY")` 键白名单未实现，独立 ADR 候选）+ §164 v164.17–18 M2008 锁定（套件 2869 项/§1..§164）；**P2-3d-1（v1.27.3，2026-12-28）**：MCP 启动旗标 `--timeout`/`--root`/`--no-exec`（`--root` 仅工具参数路径围栏非 OS 沙箱；`--no-exec` 仅禁 run/test；同步模型不变、取消仍忽略），`docs/mcp.md`/`threat-model.md` §4.7/独立测试 `tests/mcp_test.mjs` 73→103 项（CI docs-and-matrix 增跑）；**P2-4a（v1.27.3，2026-12-28）**：`Map[K,bool].add(k)`/`remove(k)` 便利 mut 方法（仅 bool 值 Map 否则 M3008；非 mut → M3004；add 已存在无操作、新键插 true 计 1 同 Map.set；remove 缺键无操作计 0；均返回 ()；保留插入序与 R2 键显示；tree/VM 一致，wasm 不资格 strict `none`，C 既有 C1 fail-closed）+ §165 9 条（套件 2887 项/§1..§165）；**P2-2b（v1.27.3，2026-12-28）**：C 静态子集新增局部 `Vec[str]`（标注/空与非空字面量/push/join + 值位 `str(x)`；`ming_vecs_lit/push/join` 与 `ming_str_from_*` 按需发射；get/for-in/下标赋值/其他 mut/函数签名仍 C1 具名拒绝；Vec[u8] 等标注负例不放宽）+ §166 11 条（套件 2910 项/§1..§166，P2-2b 时 2898 + P3-A 3 示例使 §5 动态检查 +12；bench #8/#10 cc/native 腿 + 支持矩阵 25 形态×5 列=125 格）；**v1.27.3（2026-12-28）= P1–P3 批次 + 真实 CI 修复**：CI 基建（Node 18/20/22/24、typecheck/coverage/perf-trend/nightly 随机种子）+ 测试分节（165 节/8 组）+ §161 性质测试；stdmeta 单源/typestr 解环（§162）/fs 词法规范化与 C net parity（§164）/exec argv 模板/非参数化效果无界/MCP 旗标/Map.add-remove（§165）/wasm math 22→26/C 局部 Vec[str]（§166）/支持矩阵 25×5=125；playground/eval-reference/发布包/VS Code 脚手架/ADR-037 M0（M1 未开始）+ ADR-038（P2-3a2a 待做）；known-defects 18；真实 CI 修复（macOS 管道冲刷/§154 realpath/覆盖率基线刷新/§124 v124.9）；总 2910/§1..§166（165 节，§163 保留）、docs_check 30/30、零新诊断码（diag 仅 hint）。**P4-A1a（2026-12-29，v1.27.4）**：C 静态子集 `Vec[str]` 完整形态——`get`/`pop`（`Option[str]` 最小载体 `ming_opts`：unwrap/unwrap_or/is_some/is_none/Some/None/注解）、`for-in`（活迭代+循环变量遮蔽/嵌套/break/continue；循环体重赋值迭代变量 C1 具名 fail-closed）、下标赋值（写 flavor M4003）、`Vec[str]`/`Option[str]` 形参/返回与 mut 参数 `ming_vecs_copy` 深拷贝、`isNumericSig` 仅 C 扩展面（wasm 不变）；`usesVecStrSet`/`usesOptStr` 按需发射（非 Vec[str] C 产物逐字节不变，§58 锚绿）；§166 16→22（总 2926→2932，无新 §/manifest 不变）；GUIDE §24/CHANGELOG/docs/plan.md/plan.md/improvement-plan/capabilities/native-target/support-matrix/README 三语同步。**P4-A1b（2026-12-29，v1.27.4）**：C 静态子集 str 方法 + for-in 调用表达式（bench #4 词频通路）——`split`(非空字面量分隔符)/`chars`/`parse_i64`(Result[i64,str] 复用 ri64 载体)/`to_upper`/`to_lower`(仅 ASCII 字面量)与 `for x in <call expr>` 经临时局部求值一次进入 C 子集；`usesStrSplit`/`usesStrChars`/`usesParseI64` 按需发射（非相关 C 产物逐字节不变）；split 空/动态分隔符、to_upper/to_lower 非 ASCII/非字面量、parse_f64 与其余 str 方法仍具名 C1；§166 22→28（总 2932→2938）；支持矩阵行 26（26 形态×5 列=130 格）；文档同步 GUIDE §24/CHANGELOG/docs/plan.md §33/plan.md §26.1/improvement-plan/native-target/capabilities/quickref(400 行)/support-matrix/README 三语/AGENTS §3/§10(160 行)。**P4-A2（2026-12-29，v1.27.4）**：Web/AOT 体积守卫收尾——`src/webtarget.js` 导出 `planWebRuntimeImports`（`fullRuntime:true`/fallback 回落完整运行时；未知已用导入 fail-closed `MING_WEB_E_IMPORT`，行为保持）；scanner 对 valtype `0x63/0x64`（locals/typed select/blocktype/global import）显式拒绝并保守 fallback（指令流 f64.lt/gt 不误拒）；`tests/web_test.mjs` 121→140（+19 直接测试），`playground_test` 96/0 与 ≤30000B/≤40000B 守卫保持；`perf_trend` 已自动纳入 `web_fib_kb`/`web_math_kb`/`aot_total_kb`/`aot_bytecode_kb`（CI 仍 `--threshold 20 --warn-only` 观察，不升硬门禁）；文档措辞统一 `split(marker)+concat`；总套件 2938/§1..§166 不变，零新诊断码/新 src 文件/依赖。 **v1.27.4（2026-12-29）发布**：P4-4/P4-0/P4-2/P4-3a + Phase A（A3a LSP memoization+加固、A3b MCP 常驻静态工具 worker+加固、A1a/A1b/A2）+ Phase B M1 实验原型（runtime/mingrt + ADR-039；默认关闭、不并入主套件/CI；gcc/clang canonical + FTLC 0.5.0 可选双编译 parity；独立测试 260/206+1 skip；M2/M3 未开始）随 v1.27.4 发布；回归 2938 项/§1–§166、docs_check 30/30、known_defects 18、coverage_gate_test 49/49；零新诊断码/依赖。
- **v0.44–v1.00 弧线**：诊断码稳定与 `--json` 修复处方、契约系统 + 静态边界证明（QF_LIA 四片）、污点 `Untrusted` 载体与污值代数（ADR-002/004/007/012）、std.fs / std.net 服务端（ADR-001）、C 后端 C1–C6（`ming cc`）、自举工具 20 个、LSP 补全/跳转/符号、`ming doc --json`、bridge extract、eval/asm/unsafe。
- **计划权威**：`docs/plan.md` §4.20–§4.36（语言计划）、根目录 `plan.md` §1–§23（执行弧线；§23 = pomarlang 对照与下一步行动方案，Wave 1 项列于下一行）。
- **下一步（plan §23 Wave 1 已全交付）**：A1–A7 全部已实现（`--deny-warnings`、`ming check/test <目录>`、`ming doctor`、`ming api`（`panics:`/`cost:`）、文档预算（本文件 + `docs/quickref.md` + `docs_check` 第 8 组）、fmt 写前往返守卫；v1.27.0 已发布；§134–§154 新分节（N-1 安全修复 §150 + 契约覆盖率/外部验证 §151/§152 + C 资格扩面/native 目标 §153/§154））；Wave 2：B1 `ming explain`/`ming effects`/LSP hover 已交付（plan §24），B2 分配可观测已交付（ADR-034，`--mem-report` / `MING_ALLOC_TRACE=1`），B5 `ming check --watch` 已交付（plan §25），B4 线性资源 ADR-035 已批准（建议推迟实施，待维护者裁决），B3 std 补齐 ADR-036 已批准（T1 `std.base64`/`std.utf8`/`std.unicode` 已交付（§140）、T3 `std.compress` 已交付（§141）、T4 `std.flag` 已交付（§142）、T5 Vec 急切迭代器 `take/skip/enumerate/zip` 已交付（§143）、T2 collections **Option C** 已交付（§144：Vec 最大堆 `heap_*`、`Vec[u8]` 位操作 `bit_*`、Set-on-Map 文档化；P2-4a 补 `Map.add/remove`（§165），R2 后 Set-on-Map 键含 str/int/float/bool）；现行 **24 模块/142 函数/19 override**）；Wave 3：C1 `ming perf` 已交付（§145），C3 `ming cc --target`/`--target-list` 已交付（§146），C2 `ming build --target web` 已交付（§147），C1 后续 `ming check` 增量结果缓存已交付（§148）。
- **已登记不做 / 待独立裁决（点名制，不预支）**：M4024 禁区（HOF 回调内挂起，需独立 ADR）、async 的 AOT wire 字段、tree 与基类宿主归一（独立 ADR）、`fs.metadata` 的 C 发射、`http_request`/`serve` 的 C 面、match-on-Result C 面、`Vec[u8]` mut·for-in / `Vec[str]` 的 contains/reverse 等其余方法、for-in 循环体重赋值迭代变量、Option[str] 的 match/print/str/expect（P4-A1a 已支持 get/pop/for-in/下标赋值/签名/值语义 mut 深拷贝）、https TLS 的 C 腿（独立 ADR）、proxy 仅 interp 面、lstat 语义批（rm_rf/rename）、桥 3（WIT）/ 桥 4（编排）、async net 与 select/join/race/超时/取消（v1 封闭）、语言出口候选（fs mode/no-replace/URL 编码/treehash sha256/凭证样板收编）、R-21 与第三方采用（真门槛）、M4022 四文本合并与 hostPorts 默认值（plan §22.9 故意不修）。
