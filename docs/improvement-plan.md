# Ming v1.27.1 改进计划 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 v1.27.1 之后一个发布批次内清掉正确性欠账（R2、#77）、校正过期缺陷登记、建立机器可读的已知缺陷台账与文档新鲜度门禁、补齐开源治理文件；随后按 P1–P3 解决验证效率、多引擎维护成本与生态问题。

**Architecture:** P0 = 3 个行为修复/测试分节（`tests/run.mjs` 新增 §158–§160）+ 1 个只读复核任务（#58/#93/#94 实际已修、文档过期，复用既有 §90/§115 断言）+ 3 组文档/治理门禁（扩展 `tests/docs_check.mjs`，不新增 § 分节）+ 1 个发布收尾任务。除 R2 与 #77 缺陷修复外不改语言语义、不新增诊断码、不引入依赖。P1 拆测试套件并把覆盖率/类型检查/Node 24/性质测试纳入 CI；P2 用单一元数据源与 C/wasm 资格扩面降低多引擎成本；P3 做分发、编辑器与外部验证。

**Tech Stack:** Node.js ≥18（零运行时依赖）、纯 ESM JS（`src/`）、Ming 自举工具（`tools/`）、现有测试 harness（`tests/run.mjs` 分节 + `PAR_GROUPS`、`tests/docs_check.mjs`、`tests/support_matrix/run.mjs`、`tests/fuzz.mjs`）。

**Spec:** 本文件 §0（v1.27.1 / HEAD `c851bcf` 不足分析与路线）；相关契约：`AGENTS.md`、`docs/threat-model.md`、`docs/stability-contract.md`、`docs/plan.md`、`docs/proof-protocol.md`。

**落盘目标（仓库内）:** 新文档 `docs/improvement-plan.md`（本文件内容）；在 `docs/plan.md` 追加指针节；`docs/plan.md` 是计划台账，根 `plan.md` 是执行弧线记录，这一分工写入 `docs/plan.md` 头部一行。

## Global Constraints

- **语言语义与诊断码稳定**：已发布诊断码不改号、不复用；本批不新增 M 码。R2 是缺陷修复，必须先取得维护者/架构裁决并记录在 `docs/adr-036-std-expansion.md` §8；被黄金锁定的 v99.4 预期同步更新并在测试名与文档中说明原因。
- **零第三方运行时依赖**：`package.json` 不新增 `dependencies`/`devDependencies`；`engines.node >=18` 不变；工具优先用 Ming 写（本计划 P0 不新增 `tools/` 工具）。
- **测试纪律（AGENTS §5）**：每次变更 `node tests/run.mjs` 全量 0 失败。新增 § 必须（a）在 `tests/run.mjs` 文件头分节说明中登记；（b）加入 `PAR_GROUPS`（P0 的 §158–§160 全部入组 3：仅临时目录+一次性 CLI 子进程，无端口/无跨节标识符）；（c）同步更新 `README.md` 回归测试行（`| 回归测试 | **N 项全绿**(§1–§M;…) |`）、`README.plain.md` 自动测试行、`README.en.md` 对应行与 `AGENTS.md` §3 套件行（`回归套件（N 项，含各版本分节 §1..§M；…）`），否则 `docs_check` 失败。新用例使用全局 `check('v<§>.<n>:…', cond, detail)`，放在 `secEndAll();` 之前。
- **文档纪律（AGENTS §7）**：每项改动在 `GUIDE.md` 修订记录登记（未发布条目；发布任务统一改版本）；`node tests/docs_check.mjs` 必须全绿；`AGENTS.md` ≤160 行、`docs/quickref.md` ≤400 行（预算由 `docs_check` 强制）。
- **docs_check 计数**：基线 26 项断言；P0-2/P0-5/P0-6/P0-7 各新增 1 项 → 批次末 **30 项**（`passCount` 动态计数，不硬编码；文档中引用当前数时写 30/30，历史发布记录不改）。
- **确定性**：测试不依赖时间、随机或哈希序；fuzz 固定种子可复现；快照文档统一由 harness 生成。
- **C 腿条件**：涉及 `ming cc` 的用例沿用既有 `detectCC()`/`hasCC` 守卫；无 gcc/clang 环境跳过且套件保持绿，不得伪绿（跳过断言要在测试名/注释写明）。
- **独立审查**：每个 task 完成后 fresh-context reviewer 只读审查 + 复跑验收命令；发现的反例先写测试再修。
- **版本**：各 task 期间文档中以 `vNEXT` 指代本批发布号；P0-8 统一替换。提交按 task 独立提交（`fix(...)`/`docs(...)`/`test(...)`）。

## Review Focus

1. **Map 键类型边界**：`Map[f64,*]` 的整数值键（如 `1.0`）不得被误判为 int；`>2^53` 的 i64 键必须保持 bigint 路径；`json.as_obj` 与无标注推断路径不得因 `__keyTy` 缺失而回归。
2. **值语义边界**：`keys()/items()/for-in` 返回的键值必须是独立值（修改它不影响 Map）；`deepCopy`/`clone()`/重赋值后 `__keyTy` 不丢；`Map[u8,str]` 的 v99.4 既有断言只改预期显示、不改语义意图。
3. **分配计费边界（#77）**：`--max-alloc` 恰好等于/差 1 于计费总量、空串/单字符、同一模块 const 多次引用不得重复计费；tree / `--no-wasm` / 默认（VM+wasm）三腿必须同判；`--mem-report` 三腿数值一致。
4. **复核任务不盲改文档**：#58/#93/#94 的"已修"结论先跑既有 §90/§115 断言与四腿探针确认；若既有断言与实现不符，按"文档是缺陷"处理但只改状态与证据，不削弱断言；`detectCC()` 为假时 C 腿断言沿用跳过模式。
5. **文档/快照新鲜度**：历史快照必须带显式 `历史快照` 标记，不能与"当前"混用；新文档名/行内链接不得破坏 `docs_check` 的版本链解析与行数预算。

---

## 0. 全量路线总览

### 0.1 已核实事实（2026-12-26 本机探针，Node v24.11.0 / win32-x64 / gcc 可用）

| 项 | 实测 | 结论 |
|---|---|---|
| R2 | `v99.4` 既有黄金锁 `{1.0: "a", 200.0: "b"}`；`keyValue(number)` 恒返回 `V.float` | **未修**，需裁决 + 修复（§158） |
| #77 | `const BIG: str = "aaaaaaaaaa" + "bbbbbbbbbb";` + `--max-alloc 5`：`--tree` exit 101 M4011（第 1 行第 31 列，累计分配 20），`--no-wasm` 与默认 exit 0 | **未修**，VM 侧漏计费（§160） |
| #58 | 越界写四腿（tree/--no-wasm/默认/cc）首行均为 `…:4:4: error M4003[…] 索引越界:长度 3,访问 5`（位置=target.span、无读后缀）；既有断言 v90.11/v90.12 在 **§90** | **已修**（v0.90.11–12）；`docs/threat-model.md` §4.1 仍列为未修 → **文档过期** |
| #93 | 既有断言 v115.34–v115.38 在 **§115**（v1.02.5 源码序物化） | **已修**；威胁模型 §4.1 仍列为未修 → **文档过期** |
| #94 | `x <<= 2` 解析期 M2001（语言不支持移位复合）；既有断言 v115.40 在 **§115** 锁定语法面不放开、cbackend/wasm 白名单无死分支 | **已修/已锁定**（v1.02.5）；威胁模型 §4.1 仍列为未修 → **文档过期** |

> 结论：P0 的实现面只剩 **R2** 与 **#77** 两个真实行为缺陷；原来担心的 #58/#93/#94 是台账/威胁模型漂移，用一个复核任务校正（不新增 §）。

### 0.2 P0（本次细化为任务级）

| Task | 内容 | 测试归属 | 依赖 |
|---|---|---|---|
| P0-1 | R2 — Map 整数键类型保真（含 Set-on-Map[i64] 启用） | `tests/run.mjs` **§158** | 先取得 R2 裁决 |
| P0-2 | 已知缺陷台账 `docs/known-defects.json` + 校验器 | **§159** + `docs_check` +1 | 建议在 P0-1 之后（将 R2 记为 fixed） |
| P0-3 | #77 — 模块 const 字符串拼接分配计费三腿对齐 | **§160** | 无 |
| P0-4 | 复核过期"未修"条目（#58/#93/#94）并修正威胁模型/台账 | 复用既有 **§90 / §115**（无新 §） | P0-2 台账落盘后 |
| P0-5 | 支持矩阵刷新到 `vNEXT` + 新鲜度断言 | `docs_check` +1（无新 §） | 无 |
| P0-6 | 过期基准快照标注 + `docs/plan.md` 版本头/计划归位 + 本计划入库 | `docs_check` +1（无新 §） | 无 |
| P0-7 | 治理文件（SECURITY/CONTRIBUTING/CHANGELOG）+ `package.json` 元数据 | `docs_check` +1（无新 §） | 无 |
| P0-8 | 批次发布：版本号/文档同步/全量门禁/tag | 全部既有门禁 | 以上全部完成 |

执行顺序建议：P0-1 → P0-2 → P0-3 → P0-4 → P0-5/P0-6/P0-7 并行 → P0-8。

> **状态（2026-12-27）**：P0-1..P0-8 全部完成，随 **v1.27.2**（2026-12-27）发布（回归 2840 项/§1–§160；`docs_check` 30/30）；下方 P0 任务复选框已全部勾选。P1–P3 已随 v1.27.3 发布（见下方发布状态；余项见诚实边界）。
>
> **v1.27.4 发布状态（2026-12-29）**：P4 性能/内存/体积（P4-4/P4-0/P4-2/P4-3a）+ Phase A（A3a LSP memoization+加固、A3b MCP 常驻静态工具 worker+加固、A1a C `Vec[str]` 完整形态、A1b C 字符串方法+bench #4 词频、A2 Web/AOT 体积守卫收尾）+ Phase B M1 实验原型（`runtime/mingrt` + ADR-039；默认关闭、不并入主套件/CI；gcc/clang canonical + FTLC 0.5.0 可选双编译；M2/M3 未开始）随 **v1.27.4** 发布（回归 **2938 项/§1–§166**，165 节/§163 保留；docs_check 30/30；known_defects 18 项；coverage_gate_test 49/49；eval_reference_test 47/47；支持矩阵 26 形态×5 列=130 格；零新增诊断码、零第三方依赖）。**未完成/外部推进**：ADR-037 M1 未开始；P2-3a2a lstat parity 未实现（仍为 `fs-rm-rf-symlink-lstat` P1 deferred）；外部 LLM/agent 评测、R-21 第三方采用、npm 发布、Marketplace 上架、托管 playground 部署与真实 VS Code Extension Host 验收待外部/维护者推进。
>
> **v1.27.3 发布状态（2026-12-28）**：P1–P3 已完成切片随 **v1.27.3** 发布（回归 **2910 项/§1–§166**，165 节/§163 保留；`docs_check` 30/30；`known_defects` 18 项：open=2 fixed=6 documented-limit=6 deferred=2 wontfix=2；`coverage_gate_test` 49/49；`eval_reference_test` 47/47；支持矩阵 25 形态×5 列=125 格；覆盖率基线为 commit `6701334` 全量实测（31 文件；该 commit 已含本版 P1–P3 `src/` 改动，当时 `package.json` 仍为 1.27.2，baseline JSON `version: 1.27.2` 作实测标记保留）91.5% 行 / 93.3% 函数，发布准备提交未改 `src/*.js`、数字对 v1.27.3 HEAD 有效；零新增诊断码、零第三方依赖）。**已交付**：P1（CI 矩阵 Node 18/20/22/24、typecheck/coverage/perf-trend/nightly 随机种子 job、测试分节 165/8 组、§161 性质测试）；P2（`STD_SURFACE`/`stdFunctionInfo` 单源 + `typestr.js` 解环 §162、fs 授权路径词法规范化 §164、C net 授权门 parity、exec allow 精确 argv 模板、非参数化效果无界明文 + M2008、MCP `--timeout`/`--root`/`--no-exec`（103 项）、`Map[K,bool].add/remove` §165、wasm `std.math` `min/max/pi/e`（22→26）、C 局部 `Vec[str]` §166、支持矩阵 25×5=125）；P3（静态 playground 生成器/88 项、参考评测报告与外部 agent playbook/47 项（非外部模型评测）、发布包完整性与 `SHA256SUMS`/npm 未发布状态/跨编译文档、VS Code 脚手架/61 项（mock 宿主非真实宿主）、ADR-037 M0 sidecar-first + ADR-038 符号链接裁决）；真实 CI 修复（macOS 管道冲刷 `__flushAndExit`、§154 realpath、覆盖率基线刷新、§124 v124.9 重试/超时与 coverage tail）。**未完成/外部推进（诚实边界，不改写下文任务历史状态）**：ADR-037 M1（sidecar 循环不变量）未开始；P2-3a2a lstat parity 未实现（C `ming_fs_rm_rf` 目录 symlink / `rename` 目标 symlink 仍为 `fs-rm-rf-symlink-lstat` P1 deferred）；外部 LLM/agent 评测与 R-21 第三方采用未执行；npm 实际发布、Marketplace 上架、各平台预编译产物、托管 playground 部署与真实 VS Code Extension Host 验收仍待外部/维护者推进。

### 0.3 P1–P3（路线级；进入前再写任务级计划）

**P1 验证与 CI 效率（2–4 周）**

- **P1-1 拆分 `tests/run.mjs`**（现 49,932 行、§1–§160 全在一个文件）：按领域拆成 `tests/sections/` 模块，由单一入口加载；`PAR_GROUPS` 改为从清单派生（保留 `--groups` 布局自检与 section 编号不变）；端口类分节继续组内串行但优先改为 `listen(0)` 动态端口。验收（P1-1b 修订）：`node tests/run.mjs --groups` 报 8 组/161 节；`node tests/run.mjs --parallel` 0 失败，本地 16 核墙钟 ≤330s、CI 2–4 vCPU 现实目标 ≤700–750s（30m timeout 不变；CI ≤360s 需另议 sharding → 另立 P1-1c）；无 § 号变化。**状态（2026-12-27，未发布 P1-1a/P1-1b）**：P1-1a 已行为保持地拆为 `tests/sections/manifest.json`（有序分节 + group 映射）+ 161 个 `sec-<节>.mjs` + 入口编排（串行/并行/`--groups` 同一清单；4 组/161 节/2844 项；`--groups` 输出逐字节不变）；P1-1b 按 2026-12-27 实测逐节耗时（基线 1112.9s，161 节总和 2725.5s）LPT 重均衡为 **8 组**（§5 载体组1；缓存串行 lane §61/§76/§77/§104/§138 同组=组2——§61/§76 清/删 `.ming-cache/tools` 与 §77/§104/§138 命中连续性断言必须串行，修审查 Important；固定端口 §66/§68/§111 同组=组3；§1+§6 同组=组5；其余 LPT 均衡；默认并发 = min(组数, 可用 CPU 数)，`--jobs N` 语义不变），`--groups` 报 8 组/161 节/`--jobs 8`；同机全量 `--parallel` **2844/0**、墙钟 **780.1s**（-29.9%，组 542.5–779.4s；评审修复后重跑）。§150 夹具 keepAliveTimeout=0 + §61/§63 bench 超时守卫 300→600s（断言未改，修并行下 ECONNRESET/误杀）。实测边界：本环境并行吞吐饱和于 ~4–5 核（12 组试跑 704.9s 且触发 bench 超时/§150 抖动，已回退 8 组），故本地 ≤330s 在本机未达成；8 组无过订阅 16 核估时 324.9–347.9s/组（下界 sum/8=340.7s）；CI 4 vCPU 默认并发 4 时 8 组两波 ≈682s（≤750s 目标）。
- **P1-2 覆盖率门禁**：新增 CI job 跑 `node tests/coverage.mjs`（先刷新 vNEXT 全量基线），对 `src/` 设不低于基线的棘轮；允许逐文件阈值表。验收：CI coverage job 绿；`docs/coverage-baseline.md` 增加 vNEXT 当前快照。**状态（2026-12-27，未发布 P1-C）**：`tests/coverage.mjs` 默认 `--parallel` 插桩并实测 v1.27.2 全量基线（`tests/coverage.baseline.json` + `docs/coverage-baseline.md` 当前快照）；新增 `tests/coverage_gate.mjs` 逐文件行/函数棘轮（缺文件/新 `src/*.js`/退化/坏基线均 exit 1，`--json`/`--write-baseline`）；CI 新增 `coverage` job（ubuntu + Node 22，timeout 45m，官方 action）并上传 artifact；`docs_check` 第 12 项改二态断言（仍 30/30）。
- **P1-3 类型检查进 CI**：CI 单独 job 安装固定版本 TypeScript（仅开发工具，运行时仍零依赖）跑 `node scripts/typecheck.mjs`；先保持现有非 strict 配置通过，再对叶子模块（`diag.js`/`freenames.js`/`stdmeta.js`/`prover.js`）收紧 checkJs。验收：`node scripts/typecheck.mjs` exit 0 且 CI 出现该 step。
- **P1-4 CI 矩阵**：`test` job 加入 Node 24（与本地测量一致）；对 Node 18（2025-04 EOL）二选一并写进 README/AGENTS：保留冒烟级并注明 EOL，或提升 `engines`（走稳定性契约流程）；nightly 使用随机种子 fuzz×120 + proof_fuzz×300，PR 保持固定种子 44044×25 / proof×100。验收：三 OS × Node 20/22/24 全量绿；nightly 绿且日志写出随机种子。
- **P1-5 性质测试**（**§161**）：fmt 幂等且不改 token/诊断、lexer→parser 往返、同一程序两次运行 stdout/stderr/退出码逐字节一致；新 std 函数注册到差分生成器资产表。验收：§161 入组 3；`node tests/run.mjs --parallel` 绿；`node tests/fuzz.mjs --seed 44044 --count 40` 0 分歧。**状态（2026-12-27，未发布 P1-B）**：§161 已交付（4 条，语料 45 文件 fmt 幂等/诊断保留/解析往返/运行确定性）；"新 std 函数注册到差分生成器资产表"延后（`tests/fuzz.mjs` 现无资产表，本任务未改 fuzz）。
- **P1-6 性能趋势**：`perf` 结果上传为 CI artifact，对同 runner 类历史的相对阈值（>20% 退化 WARN/FAIL），保留 CI 绝对上限防灾难；刷新 `tests/bench.baseline.json` 与 `docs/bench-vs-baselines.md` 到 vNEXT。验收：CI 出现 artifact；人为注入退化能在测试分支触发 WARN/FAIL（本地验证脚本即可）。**状态（2026-12-27，未发布 P1-D）**：新增零依赖 `scripts/perf_trend.mjs`（相对基线阈值默认 20%、`--warn-only`/`--json`/`--self-test`、退化默认 exit 1、坏输入 exit 2；兼容 `ming perf --json` 输出与 `tests/perf.baseline.json` 形状）；CI 新增 `perf-trend` job（ubuntu + Node 22，timeout 15m，`perf --quick --json` + 相对趋势 `--warn-only --json`，官方 `upload-artifact@v4` 上传 `perf-current.json`/`perf-trend.json`），保留 `test` job 的 `perf --quick --gate` 绝对上限；`docs/bench-vs-baselines.md` 仅加指向说明（本任务不改历史数据/不刷新 bench 基准数据，刷新 `tests/bench.baseline.json` 与 vNEXT 跨语言数字留待含实测数据的后续任务）。**P4-0（2026-12-28，未发布）**：性能基线扩展为 16 指标（旧 6 + 新 10 项趋势只读：`run_hello_rss_mb`/`check_cache_hit_ms`/`check_cache_hit_rss_mb`/`mcp_warm_ms`/`web_fib_kb`/`web_math_kb`/`aot_total_kb`/`aot_bytecode_kb`/`native_c_kb`/`native_exe_kb`；`PERF_GATE_CORE`/`PERF_GATE_EXTRA` 门禁清单与 schema 不变，新指标仅记 limits/budgets 不阻断；`--json` 顶层 7 键不变）；新增零依赖 `scripts/perf-mcp-driver.mjs`（单 MCP 服务器进程 initialize+initialized+runs 次计时 `tools/call ming_check`，单行 JSON `{ok:true,calls_ms}`，父取中位）；缓存命中用临时 cwd 50k fixture（冷 miss + hits 校验）；web/AOT/native 构建产物每项只测一次（native best-effort null 不抛）；§145 25→33（套件 2910→2918）、`perf_trend --self-test` 30→32（新指标自动比较 + null skip）；`tests/perf.baseline.json` 重生成（date 2026-12-28/ming 1.27.3/full 16 指标；旧 6 项沿用上一基线（2026-12-19）值/阈值（未在本次重测；仅 `peak_rss_mb` 为保守高态 248MB/限 323，现测 185MB），新 10 项当次实测）。

**P4-A3a 加固（2026-12-29，未发布）**：LSP 缓存失效加固（`src/lsp.js`）——诊断依赖改用 `statSync({bigint:true})` 高分辨率指纹 `mtimeNs+size+ino+dev` + 内容 sha256（命中同 stat 仍复算哈希，捕捉同 mtime+size 原地改写；仅诊断路径哈希，hover 不哈希）；扫描入口与每个 Checker readFile 模块的非 std `use` 目标（相对模块目录、缺失也记依赖），嵌套缺失导入创建/删除/传递改写均失效；`parseModuleFile` 改高分辨率 stat 指纹、词法错误 null 按指纹缓存、LRU 触碰/替换位置修正（`docEntryFor` 同修）；词法错误 hover 跳过 `explainAt` 重解析；`tests/lsp_flow.mjs` 15→**29/0**（+14：嵌套缺失导入四态、同 stat 哈希失效、同 mtimeMs 不同 mtimeNs 失效、词法错误 null/恢复、LRU 32/64 逐出重建、词法错误 hover 多次/恢复/exit 0）；协议/输出逐字节不变，无新诊断码/版本 bump/新 `src/*.js`/依赖，总 2938/§1..§166 不变；残余（hover/completion 模块缓存不哈希）如实登记。验证：`node --check`、lsp_flow 29/0 二次运行、相关 LSP 节、`docs_check` 30/30、`known_defects` 18 ✓、`coverage_gate_test` 49/49。

**P4-A3b 加固（2026-12-29，未发布）**：MCP 常驻静态 worker 逐旗标 allowlist fail-closed（`check` 仅 `--json`/`--deny-warnings`，`api`/`explain`/`effects` 仅 `--json`；`--watch`/`--verdict*`/`--proof-*`/`--contract-coverage`/`--stub`/`--strict-wasm`/`--no-cache`/`--warn-unproven-index`/未知/短/等号旗标在 runCli 前具名拒绝 exitCode=2/stdout 空/无副作用/会话存活）；`tests/mcp_worker_test.mjs` 68→79/0 补测解析错误与目录参数 CLI parity、逐旗标拒绝、真实 >8 MiB 单流输出回退 `spawnSync` 的 ENOBUFS 契约（CompileError 静态面不可达已在报告/docs 说明：静态 check 不调用 `compile()`，仅 `--strict-wasm` 调用且被白名单拒绝）；稳态证据：`perf-mcp-driver --runs 9` 热态中位 1.74ms（首调用 127.1ms）、`ming perf --quick` `mcp_warm_ms`=149.4ms（runs=1 冷启动与基线 148.2 一致 → `tests/perf.baseline.json` 不刷新，避免 quick/perf_trend 误报；`mcp_warm_ms` 非硬门禁项）、worker 200 次连续 check 稳态 WorkingSet ~54MB/Private ~29MB 持平（单机观测，非跨机承诺）；`docs/mcp.md`/`docs/threat-model.md`/`GUIDE.md`/`CHANGELOG.md`/`docs/plan.md`/`plan.md`/`docs/plan-perf-native.md`/`AGENTS.md` 同步（无版本/诊断码/依赖/套件计数/新 src 文件）。

- **P4-2 首个内存切片（2026-12-28，未发布）**：`src/lexer.js` 运算符表分派/驻留/冻结共享默认 extra；`src/diag.js` 惰性源码行缓存（只存 raw src，首摘录切行并替换条目）；`src/typestr.js` `resolveT` 容忍 null/undefined + `src/checker.js` checkExprInner 去每表达式 Map 与 109 处只读 `resolveT(..., new Map())` 省略 binds（写路径仍真实 Map）；§161 v161.5–v161.7 回归（§161 4→7，套件 2918→2921，无新 §）；行为/诊断/AST/span/输出逐字节不变，零新诊断码/依赖，不改 `src/perf.js`/perf baseline；语料 check/fmt/lex+AST hash 一致、fuzz seed 44044×40 0 分歧；探针 parse 峰值 157.4–160.2→151.3–152.4 MB、lex GC 后堆 45.2→41.9 MB、1k Map 11,038→3,046（lex 峰值低态持平/高态 GC 抖动消失，如实）；文档同步 GUIDE §24/docs/plan.md §33/plan.md §26.1/CHANGELOG Unreleased/README 三语/AGENTS §3（160 行不变；quickref 400 行不变）。
- **P4-3a wasm 正确性与资格修复（2026-12-28，未发布）**：`src/wasm.js`（零新增导入/导入表顺序不变/无新诊断码/无版本 bump）修复 str 顺序比较 `< <= > >=` 导入索引（`extraImportIdx`）、真实发射值位 `str(i64/f64/bool/str)`、区间 `for i in lo..hi` 降级为 `While` 同构 i64 计数循环（起止一次求值/空区间/i64.min/循环头 tick/嵌套 break·continue/遮蔽/wildcard）、空 `Vec[str]` 标注 + `.len()`/`.is_empty()`（复用 `vec_new/vec_len`，仅 `Vec[str]`）；共享 `analyze()` 识别 `BUILTIN_CALL_NAMES`（str 留资格；不支持内建 emit 期具名 fallback 不再静默 none；C helper `str(...)` 解除 P2-2b 边界，§166 v166.5 正例，`docs/native-target.md`/`docs/web-target.md` 同步）；§166 追加 v166.12–v166.16（§166 11→16，套件 2921→2926，无新 §/manifest 不变）；目标验证 §166 16/16、受影响 §63/§67/§69/§103/§153/§154/§162 152/152、fuzz seed 44044×40 0 分歧、docs_check 30/30、known_defects 18 ✓、coverage_gate_test 49/49、web_test/support_matrix（见 GUIDE §24）；文档同步 GUIDE §24/docs/plan.md §33/plan.md §26.1/CHANGELOG Unreleased/README 三语/AGENTS §3（160 行不变；quickref 400 行不变）。

- **P4-A1a C 静态子集 Vec[str] 完整形态（2026-12-29，未发布）**：`src/cbackend.js` 补齐 `Vec[str].get/pop` → `Option[str]` 最小载体 `ming_opts`（Some/None/注解/unwrap/unwrap_or/is_some/is_none；None unwrap M4006 首行 parity、越界 get/空 pop None）、`for-in Vec[str]`（对齐 tree/VM 活迭代长度/元素、循环变量每轮新绑定、break/continue/嵌套/遮蔽/空；循环体内直接重赋值迭代变量静态具名 C1 拒绝）、下标赋值 `ming_vecs_set`（写 flavor M4003 无读后缀、target.span）、`Vec[str]`/`Option[str]` 形参返回与 mut 参数 `ming_vecs_copy` 深拷贝；`src/wasm.js` `isNumericSig` 仅 C 扩展旗标放行（extern 槽与 wasm 路径不变）；`usesOptStr`/`usesVecStrSet` 按需发射（非 Vec[str] C 产物逐字节不变，§58 锚 20/20）；残余 fail-closed 具名（contains/reverse 等其余方法、for-in 重赋值、Option[str].expect/match/print/str）；§166 16→22（总 2926→2932，无新 §/manifest 不变；v166.17–22 + v166.5/§123 v123.112 转正）；验证 §166 22/22、§58 20/20、fuzz seed 44044×40 0 分歧、docs_check 30/30、known_defects 18 ✓、coverage_gate_test 49/49、支持矩阵 `--write` 幂等/`--json` pass:true failCount:0、AGENTS 160 行/quickref 400 行；文档同步 GUIDE §24/docs/plan.md §33/plan.md §26.1/CHANGELOG Unreleased/README 三语/docs/native-target.md/docs/capabilities.md/docs/support-matrix.md/AGENTS §3/§10；未 push/tag。

- **P4-A1b C 静态子集 str 方法 + for-in 调用表达式（2026-12-29，未发布）**：`src/cbackend.js` 补齐 `str.split`(仅非空字符串字面量分隔符；`ming_str_split` UTF-8 字节精确匹配 JS 非空分隔符语义)/`str.chars`(`ming_str_chars_vec` UTF-8 码点)/`str.parse_i64`(复用 `ri64`/`ming_res`；JS trim 含 U+3000 完整空白集 + BigInt i64 范围 + 逐字错误文案；`is_ok/is_err/unwrap/unwrap_err/unwrap_or` 可用；M4006 首行 parity)/`str.to_upper`/`str.to_lower`(仅全 ASCII 字符串字面量编译期折叠)/`for x in <call expr>`(求值一次入临时局部后复用 Ident 迭代降级；Vec[str]/str/Vec[i64]/Map[str,i64])；`usesStrSplit`/`usesStrChars`/`usesParseI64` 按需发射（非相关 C 产物逐字节不变，§58 锚 20/20）；残余 fail-closed 具名（split 空/动态分隔符、to_upper/to_lower 非 ASCII/非字面量、parse_f64、其余 str 方法、Map.keys/values/items）；bench #4 词频 cc/native 腿解锁（`tests/bench.mjs` #4 `ccAble=true`）；§166 16→22→28（总 2932→2938，§166 28/28）；支持矩阵追加行 26（26 形态×5 列=130 格，全格 ✅）；验证 §166 28/28、§58 20/20、fuzz seed 44044×40 0 分歧、docs_check 30/30、known_defects 18 ✓、coverage_gate_test 49/49、支持矩阵 `--write` 幂等/`--json` pass:true failCount:0、AGENTS 160 行/quickref 400 行；文档同步 GUIDE §24/docs/plan.md §33/plan.md §26.1/CHANGELOG/README 三语/docs/native-target.md/docs/capabilities.md/docs/support-matrix.md/AGENTS §3/§10；未 push/tag。
- **P4-A2 Web/AOT 体积守卫收尾（2026-12-29，未发布）**：`src/webtarget.js` 导出 `planWebRuntimeImports`（`fullRuntime:true`/fallback → 完整运行时；未知已用导入 fail-closed `MING_WEB_E_IMPORT`；`renderWebTarget` 改调，行为与产物字节不变）；scanner valtype `0x63/0x64` 在 locals/typed select/blocktype/global import 显式拒绝并保守 fallback（指令流 f64.lt/gt 不误拒）；`tests/web_test.mjs` 121→**140/0**（+19 直接测试：known/unknown/math_bogus、fullRuntime、call_indirect/table/element fallback、四位置 valtype + 数值对照）；`tests/playground_test.mjs` 96/0 与 `ming-web.js ≤ 30,000B`/`index.html ≤ 40,000B` 守卫保持；`perf_trend` 已按 metric 键并集自动纳入 `web_fib_kb`/`web_math_kb`/`aot_total_kb`/`aot_bytecode_kb`（CI `--threshold 20 --warn-only` 观察，不提升硬门禁/不改基线）；文档措辞统一实际 `split(marker)+concat`；总套件 2938/§1..§166 不变，无版本 bump/新诊断码/新 `src/*.js`/依赖；未 push/tag。

**P2 引擎维护成本与支持面（1–2 个月，落地前每项独立 ADR/评审）**

- **P2-1 语义元数据单源化（预留 §162）**：以 `src/stdmeta.js`（已是 24 模块/142 函数 panics/cost 的单一事实源，`docs_check` 已有 3 项覆盖）为基础，增加机器可读字段（effects、mut、参数化授权、wasm/C 资格旗标），由 checker/interp/vm/wasm/cbackend/`ming doc`/`explain` 共同消费；新增 std 函数只改“元数据 + 实现叶”。验收：§162 校验元数据 ↔ 各引擎表层一致；`node tests/docs_check.mjs` 绿；`ming api` 输出不变。**状态（2026-12-27，未发布 P2-1a，增量非破坏）**：`src/stdmeta.js` 新增 `STD_SURFACE`（schema `ming-std-surface/1`：auth fs/net/proc、wasm imports 22、C mathSafe/fs/net/mem、mut=false）与 `stdFunctionInfo(mod,name)`（`{effects,mut,auth,wasm,c}`；effects 仍派生自 `STD_MODULES`）；`src/interp.js` 仅 `export` 既有 `FS_PATH_ARGS`/`NET_URL_ARGS`，`src/cbackend.js` 仅 `export` 既有 `MATH_SAFE`/`FS_SIGS`/`NET_SIGS`（零行为改动，wasm 未改）；新增 §162（`tests/sections/sec-162.mjs`，7 条；manifest 组1）：表面完备/分派静态锁/授权表+3 运行时 M3054/M3056/M3057 探针/wasm 旗标（记录 min/max/pi/e 无 wasm 导入的已知表面事实）/C 旗标（25 函数，排除项记录为事实）/`ming api` 无泄漏/`explain` 同源且 `src/doc.js` 不引用 stdmeta；`ming api` 4 份快照前后 sha256 逐字节相同；`docs_check` 保持 30/30。P2-1b（引擎真正消费元数据）仍待独立推进。**状态（2026-12-27，未发布 P2-1b-2，零行为改动）**：interp 授权实参位表单源派生（`FS_PATH_ARGS = STD_SURFACE.auth.fs.args`、`NET_URL_ARGS = STD_SURFACE.auth.net.args`，`execGate` argv0 位取 `STD_SURFACE.auth.proc.args.exec`；导出名/值/`callStd` 142 case/§150 授权行为不变）；`bin/ming.js` dist runtime 复制清单补 `stdmeta.js`（interp 已静态 import，防 dist source 模式缺模块）；§162 v162.3 加强同引用/无字面表/无回边/双导入序子进程探针（仍 7 条，总 2851，无新 §）；**状态（2026-12-27，未发布 P2-1b-4，零行为改动）**：`src/stdmeta.js` 重导出 `STD_MODULES`（与 `src/checker.js` 同一对象引用，无循环导入/TDZ）；`bin/ming.js` `cmdApi` 经 `lazyStdmeta()` 取表（去掉函数体内直接 `import('../src/checker.js')`）；`src/explain.js` 的 `STD_MODULES` 改由 `stdmeta.js` 导入（`BUILTIN_FNS` 仍来自 `checker.js`，导入行数不变）；§162 v162.1/v162.6/v162.7 原地加强同引用/静态导入边（仍 7 条/总 2869，无新 §）；`src/doc.js` 保持不接入 stdmeta（P2-1 原文 “ming doc” 口径经复核指 `ming api`/`explain`）；4 份 `ming api` 快照与 explainAt 样本 sha256 逐字节相同。P2-1b 其余（P2-1b-1 checker 类型叶、P2-1b-3 C 表）待独立推进。**状态（2026-12-28，未发布 P2-1b-1，零行为改动，解环）**：新增零 import 叶子 `src/typestr.js`（从 checker 原样迁出类型核 T_*/tint/tfloat/mk*/INT_TYPES/FLOAT_TYPES/PRIM_TYPES/tvar/resetVarIds/resolveT + typeStr）；`mF` + `STD_MODULES`（24 模块/142 函数原样含 `net.http_request.min=3/max=4`、无 mut 键）迁入 `src/stdmeta.js` 由其定义并导出，stdmeta 改为从 typestr 导入（不再 import checker，导入图有向无环）；`src/checker.js` 从 typestr/stdmeta 导入并重导出全部旧公共名（`STD_MODULES`/`typeStr` 等同一对象/函数引用）；`bin/ming.js` dist runtime 复制清单补 `typestr.js`；§162 原地加强静态导入边/同引用/导入序 4 探针+api（仍 7 条，总 2878，无新 §）；覆盖率基线刷新（`tests/coverage.baseline.json` + `docs/coverage-baseline.md`，新增 `typestr.js` 行，checker/stdmeta 数字重测）。P2-1b 其余（P2-1b-3 C 表）待独立推进。**状态（2026-12-28，未发布 P2-1b-3，零行为改动）**：`src/cbackend.js` 消费 `STD_SURFACE`——`MATH_SAFE` 顺序取自 `STD_SURFACE.c.mathSafe`；`FS_SIGS` 名称/arity/键序取自 `STD_SURFACE.c.fs`、`paths:2` 取自 `STD_SURFACE.auth.fs.args[n].length===2`（`C_FS_RET` 本地 C 载体叶）；`NET_SIGS` 取自 `STD_SURFACE.c.net`（`C_NET_RET` 叶）；`emitFsCall` 路径实参位取 `STD_SURFACE.auth.fs.args[name]`、mem arity 取 `STD_SURFACE.c.mem.alloc/free`；导入图 `cbackend→stdmeta→typestr` 无环（wasm 仍零导入）；§162 v162.5 原地加强表顺序/表形/静态边/双导入序/`--emit-c` 代表夹具共仍 7 条（总 2887 不变）；`ming cc --emit-c` math/fs/net/mem 代表夹具与 3 条 C1 拒绝消息改前改后逐字节相同；`ming api` 4 份快照 sha256 不变；`docs_check` 30/30。 后续（2026-12-28，未发布）：`tests/coverage.mjs` 并行插桩并发默认上限 4 组（`--parallel --jobs <N>`，N=min(4,CPU)；`--jobs 1..4`/`COVERAGE_JOBS` 校验始终执行、非法或 >4 具名 exit 2，`--serial` 下合法值被忽略；`meta.runJobs` additive），避免 >4 核主机在 `NODE_V8_COVERAGE` 下 §61/§63 bench 600s 超时；`docs/coverage-baseline.md` 刷新流程注明 ≤4 并发可复现要求（推荐 `--jobs 4`）；基线/数字零改动（r3 即 4 并发口径），未改 `tests/run.mjs`/`src/`/workflows/package.json/known-defects/matrix/bench/版本。
- **P2-2 C/wasm 资格扩面（预留 §163+）**：按 `docs/rattle-followup-eval.md` §5.3，优先 `Vec[str]` 构造/拼接与 `Map` 更新等形态；每项配套正/负 C1、`--strict-wasm`、bench 形态 × 后端自动矩阵、类型化临时变量差分回归（防 `Vec[u8]` 类静默误译）。验收：`node tests/support_matrix/run.mjs` 全格一致且矩阵纳入 v1.15–v1.27 新形态；`node tests/bench.mjs` 不倒退超过 WARN 阈值；`ming build --target native` 运行结果与 tree/VM 一致。**状态（2026-12-28，未发布：P2-2a/P2-2c/P2-2b 已完成）**：wasm `std.math` 补齐 `min`/`max`/`pi`/`e`（`MATH_IMPORTS` 22→26，追加 `Math.min/Math.max` 二元与零参 `T_MATH0` 常量导入；`webtarget` `MATH_SPECS` 零参特化映射 `Math.PI/Math.E`；`STD_SURFACE.wasm.imports` 26/26）；§162 v162.4 原地加强（仍 7 条/总 2887，无新 §）断言 26/26 无缺口 + `--strict-wasm` `wasm_status:"ok"` 且 tree/no-wasm/默认逐字一致（NaN/±0/±Infinity/常量）；`tests/web_test.mjs` 导入 82→86 项 + min/max/pi/e 边界（104→105 项）；`docs/web-target.md`/`GUIDE.md`/`AGENTS.md` 同步；无 C 改动/无新 M 码/版本仍 v1.27.2。**P2-2c 已完成（2026-12-28，未发布）**：`tests/support_matrix/run.mjs` PROBES 扩至 24 形态（新增 22 async/await、23 host fn 声明位(未调用)、24 Map.add/remove(Set-on-Map)），逐格五列实测钉死（120 格：✅69/⛔26/☠️25/↩️8/–0，pass:true failCount:0）；渲染时从 `docs/capabilities.md` 派生判定表摘要（59 行 42✅14🟡3❌）并重生成 `docs/support-matrix.md`（2026-12-28，幂等）；ci.yml 注释/step 名与 threat-model/stability-contract 当时矩阵事实同步 24 形态（P2-2b 追加第 25 行后现为 25 形态×5 列=125 格：✅74/⛔26/☠️25/↩️8/–0）；无 `src/` 改动/版本仍 v1.27.2/总套件 2887 不变。**P2-2b 已完成（2026-12-28，未发布）**：C 后端局部 `Vec[str]` 进入静态子集——`let`/`let mut` 标注 `Vec[str]`、空/非空字面量、`push`、`join`、既有 `len`/`is_empty`/下标读；值位 `str(i64/u64/f64/bool/str)` 转换（解锁 bench #8/#10 `"k"+str(j)`/`print(str(n)+":"+s)`）；运行时 `ming_vecs_lit/push/join` + `ming_str_from_*` 全部按需发射（`usesVecStr`/`usesStrConv`；非 Vec[str]/非值位 str(x) 程序 C 输出不变，§58 指纹锚保持）；`Vec[str].get`/`for-in`/下标赋值/其他 mut 方法/函数签名仍具名 C1 拒绝（**P4-A1a 已补齐 get/pop/Option[str]/for-in/下标赋值/函数签名/mut 深拷贝，见 P4-A1a 条目**）；`Vec[u8]` 等标注负例不放宽；§166 11 条（manifest 组1，总 2887→2898/§1..§166；P2-2b 时点，P3-A 3 示例使 §5 动态检查 +12 后现总 2910）类型化临时变量差分/值语义/OOB/M4011 计费/bench 形态矩阵/native parity/AOT；`tests/bench.mjs` #8/#10 `ccAble=true`（实测 cc 10.97ms / 43.73ms，无新 cc/vm WARN；基线 tree/vm 绝对 WARN 22 为既有 2026-11-19 快照差异）；支持矩阵新增 25 `Vec[str] 构造/push/join` 行（25 形态×5 列=125 格，✅74/⛔26/☠️25/↩️8/–0；原 P2-2c 记 24 形态为当时状态）；`docs/native-target.md`/`docs/threat-model.md`/`docs/stability-contract.md`/`docs/capabilities.md`/GUIDE/quickref/AGENTS/README 三语同步；无新 `src` 文件/诊断码/opcode/wire/版本 bump（仍 v1.27.2）。
- **P2-3 安全边界加固（预留 §164+，逐项裁决、版本化语义）**：fs 授权路径规范化（`..`/符号链接策略/Windows 大小写与短名）；exec 可选 argv allowlist；为 io/time/env/rand/crypto/sync/eval 评估参数化授权或写明“无界”；MCP 增加超时、取消与沙箱旗标；每项更新 `docs/threat-model.md` 与回归测试。验收：新增 § 分节全绿；`node tests/fuzz.mjs` 三固定种子 0 分歧；威胁模型条目与实现同步。**状态（2026-12-27，未发布 P2-3a 已完成；P2-3a2 待独立 ADR）**：fs 授权路径词法规范化（`..`/`.`/分隔符/win32 ASCII 大小写/目录自匹配）在 interp `fsGate`（17 内建）+ checker `fsParamCovers`（M3055）+ C `ming_fs_norm`/`ming_fs_match` 三腿对齐；关闭 `data/../secret.txt` 字面前缀绕过；§164 14 条（manifest 组1；总 2851→2865；评审修复后含前导 `..` 不向上逃逸、C 显式长度表防 NUL 截断、UNC 冒号前缀对齐、C 腿补测）；§123 v123.89 目录自匹配零校准审计；threat-model §4.5/plan §33 登记（含 POSIX 字面反斜杠别名残余）；符号链接/junction/8.3 短名仍为已知洞（P2-3a2 独立 ADR 候选）。**P2-3a2 裁决（2026-12-28，未实现）**：新增 `docs/adr-038-fs-symlink-policy.md`（仅裁决落盘，零代码）——授权层保持词法匹配 + 文档化残余（不改为 realpath/非 OS 沙箱；`--root` 为工具面特例）；本阶段不做授权层 Windows junction/reparse/8.3 短名/UNC/设备路径/Unicode 大小写完备性（`docs/known-defects.json` `fs-symlink-lexical-gap` documented-limit）；操作语义层切片 **P2-3a2a（优先安全批，待排期）** = C/tree/VM `remove_dir_recursive`/相关删除与 `rename` 的 lstat 语义 parity + 测试（POSIX `lstat` 不跟随 symlink；Windows `REPARSE_POINT` 只摘链接；完整批落地前 C 对检测到的目录 symlink 先 fail-closed 具名 `Err` 不跟随删除；Linux/macOS CI 真 symlink 测试、Windows 无权限 skip+文档；stability §4.2 零校准审计；C 产物可能新增 lstat helper 而**非 fs 程序 C 产物逐字节不变**；当前 C `ming_fs_rm_rf` 跟随目录 symlink 未修，`known-defects` `fs-rm-rf-symlink-lstat` P1 deferred）；**P2-3a2b（可选，待排期）** = 更严文档/诊断（仍不改授权模型）；ADR-037 M1 仅在有带宽且不挤占 P0/安全批时开。**P2-3e C net 授权门 parity 已完成（2026-12-27，未发布）**：C `ming_net_url_host` 镜像 `urlHostOf`（authority 止于 `/`/`?`/`#`，含 `@` userinfo fail-closed 同码 M3056 解析失败），`ming_net_authorize` host/scheme 改 ASCII 大小写不敏感（`ming_net_ci_eq`），`ming_net_get` scheme 判定大小写不敏感（`ming_net_scheme_is`）；M3056 消息首行与 interp 逐字一致；§164 v164.15–16（C gcc 门控 + tree/VM；总 2865→2867）；M3056 诊断/ADR-025/threat-model §4.5 文案去陈旧；未新增诊断码/未改 C net 能力边界。**P2-3c 非参数化效果「无界设计」明文已完成（2026-12-27，未发布，零代码/行为变更）**：threat-model §4.5 效果授权粒度总表（仅 fs 位置/net 键名 host+scheme/exec 键名 allow 参数化；io/time/env/rand/crypto/sync/eval/ffi/unsafe/asm/async/host 与裸 proc/exec 显式无界；非参数化效果带参及形态错配 M2008）；GUIDE §14/§24、quickref §7（400 行）、diagnostics M2008 文案去陈旧、SKILL 同步；§164 v164.17–18（15 位置 + 14 键名 M2008 逐字锁定；裸效果与合法参数形态正例；总 2867→2869）；`env("KEY")` 键级 allowlist 未实现（独立 ADR 候选）。**P2-3b exec argv allowlist 已完成（2026-12-27，未发布）**：`exec(allow = [...])` 无 ASCII 空白条目保持 legacy 基名精确匹配（M3057 旧消息逐字节）；含 ASCII 空白条目为精确 argv 模板（空白切分/修剪/折叠，无引号转义通配，argv[0] 基名=首 token 基名且参数逐项相等，含空白条目仅模板匹配，空串/纯空白永不匹配 fail-closed，条目 OR）；`src/checker.js` `execParamCovers` M3055（legacy 基名覆盖同命令模板、模板仅逐字相同或被 legacy 覆盖、不反向、空白条目保守拒绝）；`src/interp.js` `execEntryAllows` 单点强制 + `src/diag.js` M3057/M2008 hint + diagnostics/threat-model §4.5/GUIDE/quickref/capabilities/SKILL 同步；无新 M 码/无 parser-AST-wire 改动/C 仍 C1 拒绝/无隐藏 env 策略；§164 v164.19–27（9 条，VM/tree 一致 + spawn 穿透 + AOT wire）；总 2869→2878。**P2-3d-1 MCP 加固旗标已完成（2026-12-28，未发布）**：`bin/ming-mcp.js` 新增 `--timeout <ms>`（正整数全局子进程超时上限，与工具默认/单次 `timeoutMs` 取较小值；非法/缺值 exit 2）、`--root <dir>`（工具 `path`/`file` 参数路径围栏：相对 root、绝对须在 root 内，词法+原生 realpath 最近存在祖先规范化，拒 `..`/符号链接 junction 逃逸 `-32602`；子进程 `cwd=root`；**显式非 OS 沙箱**，不降权/不隔离环境网络、有校验↔spawn TOCTOU、执行代码仍具宿主权限与效果能力）、`--no-exec`（`ming_run`/`ming_test` schema 校验后 `-32602` 不 spawn，`tools/list` 仍列 7 工具；静态工具照常）；同步模型不变、`notifications/cancelled` 仍忽略（d2 取消/队列未实现）；`docs/mcp.md`、threat-model §3/§4.7/§7、GUIDE、AGENTS §3（103 项）、`.github/workflows/ci.yml` docs-and-matrix 增 `node tests/mcp_test.mjs`；`tests/mcp_test.mjs` 73→103 项；未改 `src/`/诊断码/依赖/版本/主套件计数（2878/§164）/`tests/run.mjs`。
- **P2-4 标准库后续（预留 §165+）**：R2 关闭后实现 `Map.add/remove` 与 ADR-036 下评估 Deque/BinaryHeap/BitSet；ADR-035 维持 Defer（除非出现“长生命周期句柄”需求证据并满足其触发条件）。验收：`stdmeta` 与 docs_check 同步；三引擎差分测试。**状态（2026-12-28，未发布 P2-4a 已完成）**：`Map[K,bool].add(k)`/`remove(k)` 便利 mut 方法已交付（`src/checker.js` `METHOD_NAMES.map`/`MUT_METHODS`/`mapMethod` + `src/interp.js` `mapMethodImpl`；仅 bool 值 Map，否则 M3008；非 mut → M3004；键类型 M3002/arity M3005；add 已存在无操作、新键 `k -> true` 计 1 同 `Map.set`，remove 缺键无操作计 0，均返回 `()`；R2 后含整数键）；§165 9 条（manifest 组1，总 2878→2887/§1..§165）；GUIDE §10/§18、quickref 行内、ADR-036 状态与 §7、README 三语/AGENTS 同步；`stdmeta` 零改动（24/142/19）且 `docs_check` 30/30；P2-4 余项（Deque/BinaryHeap/BitSet 评估）待后续裁决。

**P3 产品化与生态（长期，可并行）**

- **P3-1 分发**：Win/Linux/macOS 可执行产物、npm 发布决策与元数据、交叉编译文档、基于 `--target web` 的在线 playground。验收：全新机器按 README 安装后 `ming version`/`ming run examples/hello.ming` 成功。**状态（2026-12-28，未发布 P3-A 已完成切片）**：离线静态 playground 生成器 `scripts/build-playground.mjs`（复用 `renderWebTarget` 预编译 4 个策划示例 `examples/web_fib|web_strings|web_math|web_containers.ming`，默认 `dist/playground/` 已 gitignore，确定性/输出目录保护/无外网/无绝对路径，不是浏览器内编译器）；`tests/playground_test.mjs` 96 断言（P4-4 增 8 条产物体积基线：4 示例 `ming-web.js`≤30,000B / `index.html`≤40,000B）+ CI `docs-and-matrix` 运行；`docs/web-target.md` §12/§13；`src/webtarget.js` P4-4 按实际 wasm imports 裁剪运行时（`WEB_IMPORT_IMPLS` + `scanWasmImports` + `stubImport`/`fullRuntime`；`tests/web_test.mjs` 121）；P3-A 新增的 3 个 `examples/web_*.ming` 使 §5 的 `examples/*.ming` 动态检查每文件 +4（共 +12），套件计数 2898→2910（无新 §；README 三语/AGENTS/GUIDE 已同步 2910，P3-C 全量实测 2910/0）。仍待独立推进：Win/Linux/macOS 可执行产物、npm 发布决策/元数据、交叉编译文档、真实托管/部署与全新机器按 README 验收。**状态（2026-12-28，未发布 P3-B 已完成切片）**：`.github/workflows/release.yml` 发布 zip 补齐 `LICENSE`/`README.en.md`/`README.plain.md`/`SECURITY.md`/`CONTRIBUTING.md`/`CHANGELOG.md`（连同 `skills/scripts/tests/examples/docs` 与根文档），新增关键文件核对（`bin/ming.js` 等）、`docs_check`+`known_defects` 快速门禁与 `SHA256SUMS` 并随 artifact 上传；仍仅官方 action、零依赖、手动 GitHub Release、无 `npm publish`/自动 Release；§62 v58.34 原地扩展断言（无新 §/计数不变 2910/§1..§166）；`package.json` `files` 增补 `skills/` 与 `AGENTS.md`（零依赖/版本不变），本地 `npm pack --dry-run` 列出二者但 **npm 未发布**（发布需维护者决定+凭据；`tests/` 不入 npm tarball）；重写 `docs/release.md`（实际 zip 内容/校验/npm 未发布状态）并新增 `docs/cross-compile.md`（`ming cc --target` 7 目标=6 必需+`x86_64-linux-musl`、工具链优先级与 C 子集限制、SEA 仅宿主/Node ≥20.12/`perf` 不支持/`dist/sea` 忽略产物非发布物、仓库无预编译二进制；本次未构建/分发交叉或 SEA 产物、未运行 GitHub Release workflow）；README 三语 / `docs/native-target.md` / `docs/sea.md` / AGENTS 文档树已链接同步，`docs_check` 30/30、`known_defects` 15 ✓、`coverage_gate_test` 49/49。仍待外部/维护者：各平台预编译可执行产物与 SEA CI job、npm 实际发布决策/执行、真实托管部署与全新机器按 README 验收。
- **P3-2 编辑器**：基于现有 LSP 的 VS Code 扩展（诊断/补全/跳转/hover）。验收：扩展在示例项目里展示 3 类功能且日志无错。**状态（2026-12-28，未发布 P3-D 已完成脚手架切片，真实宿主验收未达成）**：新增 `editors/vscode/` 极简零依赖扩展脚手架（`package.json` 清单无依赖 `private`+`engines.vscode ^1.82.0`（内置 Node ≥18）、TextMate 语法+language-configuration、纯 Node `kindMap.js`（LSP 1 基→VS Code 0 基显式 kind 映射）、`lspClient.js` 字节级 Content-Length 分帧/增量解析/`maxMessageBytes` 16 MiB 防护/spawn `ming lsp` 客户端（`.js` 携带 `ELECTRON_RUN_AS_NODE=1`）、薄 `extension.js` vscode 适配：诊断集合+四 provider（kind 映射）+文档事件+lifecycle 队列串行配置重启+deactivate 等待队列并清理）；`tests/vscode_ext_test.mjs` **61** 断言（清单/语法/配置/kind 映射单元静态、分帧含中文/emoji 与逐字节/坏帧/超大长度、真实 `bin/ming.js lsp` 子进程 initialize/诊断 M3002+W3101/hover/completion/definition/documentSymbol/错误路径/shutdown exit 0、mock `vscode` 宿主（真实 0 基枚举）activate→诊断/提供商映射/单次与连续两次串行重启/释放无存活子进程），CI `docs-and-matrix` 增跑；`docs/vscode.md`（含真实宿主手动验收清单与明确边界）+ README.md/README.en.md/AGENTS/GUIDE 同步；未改 `src/`/根 `package.json`/版本/主套件计数（2910）。**仍未完成/外部**：真实 VS Code Extension Host GUI 加载与验收（3 类功能 + 日志无错）、`.vsix` 打包（`vsce` 第三方/网络）、Marketplace 发布决策与凭据；`editors/` 未进入 npm tarball/Release zip；mock 宿主不等同真实 VS Code 验收。
- **P3-3 外部验证**：用真实外部 agent 跑 `scripts/eval.mjs` 语料并发布可复现 `ming-eval-report/1` 报告；推动 R-21 第三方采用与案例；关键文档英文版。验收：报告可在全新环境按 `docs/eval-protocol.md` 复现；至少 1 个第三方仓库引用。**状态（2026-12-28，未发布 P3-C 已完成切片）**：新增零依赖离线生成器 `scripts/eval-reference.mjs`（重放 6 个参考任务两次断言报告逐字节相同、校验 `ming-eval-report/1`/6 任务 `task_success`/`proof_vec_sum 1/1`/参考期望、缺失/损坏/缺候选/任务集不符语料 exit 1 不写半成品、原子写/打印），提交参考快照 `docs/eval-reference-report.json`（v1.27.2，7409 字节，sha256 `6062346e…`，**参考语料自检，非外部模型评测**）；`docs/eval-reference.md` + `docs/eval-protocol.md` §11 外部 agent 运行 playbook（`--candidates`/`--usage-file`/`--max-tokens`/`--manifest-dir`/`--compare`/cassette 校验、密钥仅 env 不入库、发布可复现报告、明确未执行真实外部运行且禁止伪造）；**复核修复**：`scripts/eval.mjs` 调用 `ming check --verdict` 改用 §2.1 展示路径（仓库内相对仓库根 POSIX/仓外绝对 POSIX）消除裁决工件中的 checkout 绝对路径依赖，`verdict.sha256` 与报告跨 checkout 路径/OS 可复现；`tests/eval_reference_test.mjs` 47 断言（含不同 checkout 路径副本复现回归）+ CI `docs-and-matrix` 增跑；`tests/eval-corpus/README.md` 工具链快照更新；无 `src/`/版本/诊断码变更（`scripts/eval.mjs` 与既有 §155 v155.3 展示路径口径同步；无新 §/计数不变）。仍待外部推进：真实外部模型/agent 评测运行与结果发布、R-21 第三方仓库采用/案例、关键文档完整英文版。
- **P3-4 验证深度（仅独立 ADR 后）**：显式循环 invariant 注解 + 外部 SMT/Why3 旁路；协议升版前不扩 QF_LIA 理论、不宣称数组内容性质。验收：ADR 通过后的单独计划。**状态（2026-12-28，未发布 P3-E，仅设计 ADR）**：新增 `docs/adr-037-loop-invariants.md`（提案，未批准/未实现）：记录现有 QF_LIA 证明面与 `while`/`loop` 静默放弃边界、struct `invariant` 只是运行时契约；给出显式用户书写循环 invariant 的语法候选空间（不终裁）、Hoare base/preservation/exit 义务模型、独立版本化协议/清单与可选外部 SMT/Why3 旁路信任标签、M0 维护者裁决 → M1 协议/采集/测试 → M2 受限内部验证/证书 → M3 可选外部可复现验证的分阶段路线与 7 个开放问题；`docs/proof-protocol.md` 仅追加 §12 指针、`docs/threat-model.md` §4.3/§7、`docs/plan.md` §33、GUIDE 修订记录、README/AGENTS 行内同步；**未改 `src/`/`bin/`/`tests/`/冻结协议/QF_LIA/证书判据/语法/诊断码/运行时，未运行外部求解器，无版本 bump（仍 v1.27.2/2910 项）**。协议升版与维护者裁决前不扩 QF_LIA 理论、不宣称数组内容性质。**M0 裁决（2026-12-28，仅落盘，零代码/零语法/零协议/零运行时）**：方向有条件批准（显式注解/验证器只验证不推断），**语法暂缓 sidecar-first**（M1 只吃外部 sidecar，源码零改；语言内语法延后独立语法 ADR；未来语言面优先循环头复用 `invariant`、禁止新增关键字、不做注释注解）；Q1–Q7 逐条裁决记录于 `docs/adr-037-loop-invariants.md` §6（含独立协议 `ming-loop-invariant-protocol/1`、外部求解器仅 `external-unverified` 永不进 Ming 证明状态、默认静态不改运行时/不消除 M4003、opt-in 旗标/缓存键/指标桶、M1 细化约束）；实现未开始（M1–M3 未开），**M1 仅在带宽且不挤占 P0/安全批时开，整项可 Defer**；`known-defects` `loop-invariant-unimplemented` P3 deferred。仍待：后续独立计划（M1+）。

**明确不做**：JS VM 微优化（1.26x 平台期）；默认线性/`own` 或新增关键字；未升版协议扩证明理论/证书判据；LLM 数值栈（A 路线）；引入第三方运行时依赖。

---

## 1. 新测试分节与文件映射

| 分节 | 内容 | 归属 | `PAR_GROUPS` | 预计 check 数 |
|---|---|---|---|---|
| §158 | R2 Map 整数键类型保真 + Set-on-Map[i64] | P0-1 | 组 3 | 7 |
| §159 | 已知缺陷台账校验（正例 + 负例夹具） | P0-2 | 组 3 | 5 |
| §160 | #77 模块 const 字符串拼接分配计费三腿对齐 | P0-3 | 组 3 | 3 |
| 复用 §90 | #58 越界写四腿 panic 首行对齐（既有 v90.11/v90.12） | P0-4 只读复核 | 不变 | 0 |
| 复用 §115 | #93 求值序 / #94 移位复合死分支（既有 v115.34–v115.40） | P0-4 只读复核 | 不变 | 0 |
| §165 | P2-4a Map.add/remove（Set-on-Map 便利 mut 方法） | P2-4 | 组 1 | 9 |
| §161+ | 预留：P1-5 性质测试、P2 各项 | P1/P2 | 无端口→组 3 | 批次内定 |

**每新增一个 § 的固定动作（缺一不可；P1-1a/P1-1b 后已更新，下方 P0 期旧写法仅存档）：**

1. 在 `tests/sections/sec-<N>.mjs` 写分节正文，文件恰含 1 行列 0 `secBegin('<N>');`，块头注释写明覆盖与无端口/无监听归属。
2. 在 `tests/sections/manifest.json` 的 `sections` 追加 `{ "label": "<N>", "file": "sec-<N>.mjs", "group": <G> }`；组由 `tests/sections/manifest.json` 单一来源派生（`--groups` 自检会拒绝漏登记/坏清单），按 LPT 选非固定端口组（固定端口 lane = 组3；缓存串行 lane = 组2；§1+§6 = 组5）。
3. 更新 `tests/run.mjs` 文件头分节说明（组布局成员 + 分节说明 + 依赖审计注记）。
4. 同步 4 处计数文档：`README.md` 回归测试行（N 项 / §1–§M）、`README.plain.md` 自动测试行、`README.en.md` 回归行、`AGENTS.md` §3 套件行；`node tests/docs_check.mjs` 验证。
5. 在 `GUIDE.md` 修订记录（未发布条目）登记；在 `docs/known-defects.json` 对应条目更新 `tests`/`status`（P0-2 之后）。

**预计目标状态**：批次完成时 `tests/run.mjs` 末节 = §160，总项数 = 基线 2812 + 本批新增 check 数（§158 7 条 + §159 5 条 + §160 3 条 = **约 2827**，以 `node tests/run.mjs --parallel` 输出总数为准并写入 4 处计数文档）。

**验收命令约定（每个代码 task 末尾都跑）：**

```bash
node --check src/interp.js src/vm.js tests/run.mjs
node tests/run.mjs --parallel                  # 0 失败；输出 §158–§160 各自 pass=N fail=0
node tests/docs_check.mjs                      # 全绿（批次末 30 项）
node tests/fuzz.mjs --seed 44044 --count 40    # 0 分歧
```

---

## 2. P0 任务级计划

### Task P0-1: R2 — Map 整数键类型保真（§158）

**Files:**
- Modify: `src/interp.js`（`keyValue` ~L236、`debugStr` map ~L226、`normKey` ~L398、`deepCopy` map ~L125–129、`normBindValue` map 规格分支 ~L1084–1098、map 字面量创建 ~L3180–3198、for-in ~L2965、`mapMethodImpl` keys/items ~L5924/5926）
- Modify: `src/vm.js`（map 字面量创建 ~L1663、for-in ~L1990）
- Test: `tests/run.mjs`（新增 §158；更新 v99.4 用例 ~L22669 的预期显示）
- Docs: `docs/adr-036-std-expansion.md`、`GUIDE.md` §10/§18、`docs/threat-model.md` §4.1、`docs/plan.md`、`docs/known-defects.json`（台账落盘后回填）

**Interfaces:**
- Produces: `keyValue(k, keyTy = null)` — `keyTy ∈ {'int','float','bool','str',null}`；`'int'` → `V.int(k)`（bigint 或安全整数 number 均接受），`'float'` → `V.float(Number(k))`，`'bool'` → `V.bool(k)`，`'str'` → `V.str(k)`，`null` → 保持现行启发式。
- Produces: Map 值新增标签字段 `__keyTy`（与既有 `__valTy` 并列），由 `spec.kt` 或字面量键全同类型推断得到；不改 `normKey` 的存储形态与 Map 相等语义。

- [x] **Step 0: 记录裁决（阻塞项）**

在 `docs/adr-036-std-expansion.md` §8 追加 R2 裁决：整数键的 `keys()/values()/items()/debugStr/for-in` 一律按整数显示（`{1: "a", 200: "b"}`），`Map[f64,*]` 的整值键仍按浮点显示（`{1.0: "a"}`）；大 i64 键原样；Set-on-Map[i64,bool] 自此纳入承诺。裁决日期与裁决人入档。

- [x] **Step 1: 写失败测试（§158）**

在 `tests/run.mjs` 末尾 `secEndAll();` 之前加 `secBegin('158');` 块并登记 `PAR_GROUPS` 组 3。夹具程序（三腿：`--tree` / `--no-wasm` / 默认）：

```ming
fn main() with io {
    let m: Map[u8, str] = {1u8: "a", 200u8: "b"};
    print(str(debug(m)));
    print(str(debug(m.keys())));
    print(str(debug(m.items())));
    let mut s = "";
    for (k, v) in m { s = s + str(k) + "=" + v + ";"; }
    print(s);
}
```

断言（`v158.1`–`v158.7`）：

- `v158.1`：`Map[u8,str]` 三腿 stdout 逐字 `{1: "a", 200: "b"}\n[1, 200]\n[(1, "a"), (200, "b")]\n1=a;200=b;\n`。
- `v158.2`：`Map[f64,str] = {1.0: "a", 200.0: "b"}` 仍输出 `{1.0: "a", 200.0: "b"}` 与 keys `[1.0, 200.0]`（防误转 int）。
- `v158.3`：`Map[i64,str] = {9007199254740993: "x"}` 输出 `{9007199254740993: "x"}`（>2^53 路径）。
- `v158.4`：Set-on-Map[i64]：`let mut s: Map[i64, bool] = {}; s.set(1, true); s.set(200, true); s.set(1, false);` → `debug(s)` 为 `{1: false, 200: true}`，`s.has(200)` true、`s.delete(1)` 后 `{200: true}`；三腿一致。
- `v158.5`：标签经拷贝/重绑定保留：`let m2 = m.clone(); let m3: Map[u8, str] = m;` → 两者 `debug` 均 `{1: "a", 200: "b"}`。
- `v158.6`：推断字面量 `let a = {1: "a", 2: "b"};` 显示 `{1: "a", 2: "b"}`；`let b = {1.0: "a"};` 显示 `{1.0: "a"}`。
- `v158.7`：更新既有 `v99.4`（~L22669）预期：输出第 3 行由 `{1.0: "a", 200.0: "b"}` 改为 `{1: "a", 200: "b"}`（仅改预期，不改程序；测试名注明“R2 修复前为预存口径”）。另断言 `json.as_obj` 键（str）显示仍为字符串且不受 `__keyTy` 影响。

- [x] **Step 2: 运行测试确认失败**

Run: `node tests/run.mjs --parallel`（或先 `node bin/ming.js run <tmp>/r2.ming --tree` 三腿快验）
Expected: §158 的 v158.1/v158.3/v158.4/v158.5/v158.6/v158.7 失败（显示 `1.0` 等），v158.2 通过。

- [x] **Step 3: 实现**

1. `src/interp.js` `keyValue(k, keyTy = null)`：按 `keyTy` 返回对应 `V.*`；`keyTy === null` 保持现行逻辑。
2. Map 标签 `__keyTy`：`normBindValue` 的 Map 规格分支（`spec.kt !== undefined`）从 `spec.kt` 映射 `'int'|'float'|'bool'|'str'` 并写入返回的 map 对象；map 字面量创建（interp ~L3180–3198、vm ~L1663）在键全为同一标量类型时推断写入，否则 `null`；`deepCopy` map 分支（interp ~L129）复制 `__keyTy`；`normBindValue` 内 `keyValue(k)` 重标路径传 `v.__keyTy`。
3. 所有渲染/迭代点传标签：`debugStr` map（interp ~L226）、for-in（interp ~L2965；vm ~L1990）、`mapMethodImpl` 的 `keys`/`items`（~L5924/5926）。
4. 不改 `normKey` 存储（int 仍存 number/bigint 原语）、不改 `valueEquals`、不改检查器类型规则。

- [x] **Step 4: 运行验收 + 文档同步**

Run:
```bash
node --check src/interp.js src/vm.js tests/run.mjs
node tests/run.mjs --parallel
node tests/docs_check.mjs
node tests/fuzz.mjs --seed 44044 --count 40
```
Expected: 全量 0 失败且 §158 全过；docs_check 绿；fuzz 0 分歧。

Docs：`GUIDE.md` §10/§18 把 R2 限制改为“已修（vNEXT）”并更新 Set-on-Map[i64] 承诺；`docs/adr-036-std-expansion.md` §1.3/§8 状态改已修；`docs/threat-model.md` §4.1 R2 移入已修回归锚；`docs/known-defects.json`（P0-2 落盘后）将 R2 置 `fixed`、`tests:["§158"]`；`GUIDE.md` 修订记录登记；README/AGENTS 计数同步（+7 个 check、§max→158 或当前最大值）。

- [x] **Step 5: 提交**

```bash
git add src/interp.js src/vm.js tests/run.mjs README.md README.en.md README.plain.md AGENTS.md GUIDE.md docs/adr-036-std-expansion.md docs/threat-model.md docs/plan.md
git commit -m "fix(map): R2 整数键类型保真 — keys/items/for-in/debugStr 保留整型显示（§158）"
```

---

### Task P0-2: 已知缺陷台账 `docs/known-defects.json` + 校验器（§159）

**Files:**
- Create: `docs/known-defects.json`、`tests/known_defects.mjs`
- Modify: `tests/run.mjs`（新增 §159，组 3）、`tests/docs_check.mjs`（新增 `checkKnownDefects()` 并调用）
- Docs: `docs/threat-model.md` §4.1/§6、`docs/plan.md` §5.1 段落、`AGENTS.md` §3 文档树（保持 ≤160 行，只改既有行文本）

**Interfaces:**
- Produces `tests/known_defects.mjs`:
  - `export function validateKnownDefects(repoRoot) -> { ok: boolean, errors: {code: string, id?: string, message: string}[], counts: {total, open, fixed, 'documented-limit', deferred, wontfix} }`
  - 读取 `<repoRoot>/docs/known-defects.json` 与 `<repoRoot>/tests/run.mjs`，校验 schema 与 `§N` 测试引用是否存在于 `secBegin('N')`。
  - CLI：`node tests/known_defects.mjs` 打印 `known-defects: <N> items (open=… fixed=… documented-limit=… deferred=… wontfix=…) ✓` 并 exit 0；有错逐条打印 `code [id]: message` 并 exit 1。
- `docs/known-defects.json` schema `ming-known-defects/1`：

```json
{
  "schema": "ming-known-defects/1",
  "updated": "2026-12-26",
  "items": [
    {
      "id": "R2",
      "title": "Map 整数键 keys/items/for-in/debugStr 显示为浮点",
      "severity": "P0",
      "status": "fixed",
      "engines": ["tree", "vm", "wasm", "cc"],
      "observable": "debug(m) 输出 {1.0: \"a\"}",
      "docs": ["GUIDE.md", "docs/adr-036-std-expansion.md"],
      "tests": ["§158"],
      "ruling": "2026-12-26 裁决：整数键保持整型显示（ADR-036 §8）"
    }
  ]
}
```

校验错误码（固定供 §159 负例断言）：`schema`、`duplicate-id`、`bad-status`、`bad-severity`、`missing-field`、`fixed-no-test`、`test-ref-missing`、`documented-limit-no-doc`、`open-no-ruling`。规则：`status ∈ {open, fixed, documented-limit, deferred, wontfix}`；`severity ∈ {P0,P1,P2,P3}`；`fixed` 必须至少 1 个 `§N`/路径测试引用且 `§N` 必须在 `tests/run.mjs` 存在；`documented-limit` 必须至少 1 个 `docs` 引用；`open`/`deferred` 必须非空 `ruling`。

- [x] **Step 1: 建台账初始条目**

覆盖 `docs/threat-model.md` §4.1、`docs/plan.md` §22.9 #1–#3、`docs/adr-036-std-expansion.md` 点名的项，初始状态按 2026-12-26 事实填写：

| id | status（初始） | tests / docs 与说明 |
|---|---|---|
| R2 | fixed（若 P0-1 已做）/ open（若未做） | `tests:["§158"]`；裁决见 ADR-036 §8 |
| 80 | documented-limit | `docs:["GUIDE.md"]`（§10 例外说明） |
| 74 | documented-limit | `docs:["GUIDE.md"]`（§7 ctor 重赋值假阳性） |
| 76 | documented-limit | `docs:["GUIDE.md"]`（§19 C1 措辞） |
| 77 | documented-limit → P0-3 后 fixed | `tests:["§160"]` |
| 75 | open | `ruling`: 维持登记（用户不可见） |
| 78 | open | `ruling`: 测试面缺口，冻结后首批补测候选（补测时同步 `tests`） |
| 58 | **fixed** | `tests:["§90"]`；2026-12-26 四腿探针 + 既有 v90.11/v90.12（v0.90.11–12 已修；威胁模型 §4.1 误列为未修） |
| 93 | **fixed** | `tests:["§115"]`；既有 v115.34–v115.38（v1.02.5 源码序物化；威胁模型 §4.1 误列为未修） |
| 94 | **fixed** | `tests:["§115"]`；既有 v115.40（`<<=`/`>>=` 语法面 M2001，白名单死分支已删） |
| 48-bmp | documented-limit | wasm `str_len` 码点 vs UTF-16 长度 |
| 48-bump-heap | documented-limit | `--max-alloc` bump 堆不回收 |
| host-port-width | open | plan §22.9 #1，需独立 ADR 裁决哪边对 |
| m4022-texts | wontfix | plan §22.9 #2：文本本来就不同，合并会改消息 |
| hostports-default | wontfix | plan §22.9 #3：值相同、无分歧 |

- [x] **Step 2: 写校验器 + 失败测试（§159）**

先在 `tests/run.mjs` 加 `secBegin('159')` 块（组 3），断言：

- `v159.1`：`validateKnownDefects(ROOT).ok === true` 且 `counts.total === items.length`、各状态计数之和等于 total。
- `v159.2`：负例夹具（`fs.mkdtempSync` 下写 `docs/known-defects.json` + 最小 `tests/run.mjs`）：重复 id → `duplicate-id`；非法 status → `bad-status`；`fixed` 无 tests → `fixed-no-test`；`fixed` 引用不存在的 `§999` → `test-ref-missing`；`documented-limit` 无 docs → `documented-limit-no-doc`；`open` 无 ruling → `open-no-ruling`。
- `v159.3`：仓库真实台账中每个 `fixed` 条目的 `§N` 引用都能在 `tests/run.mjs` 找到 `secBegin('N')`（含 §90/§115/§158/§160）。
- `v159.4`：CLI `node tests/known_defects.mjs` exit 0，stdout 以 `known-defects:` 开头且含 `✓`；损坏的临时根（通过 `MING_KNOWN_DEFECTS_ROOT` 指向 tmp 布局）exit 1。
- `v159.5`：`docs/known-defects.json` 可 `JSON.parse`，`updated` 为 `YYYY-MM-DD`，每个 item 的 `engines` 为非空数组。

Run: `node tests/run.mjs --parallel` → §159 失败。实现 `validateKnownDefects` 与 CLI；`tests/docs_check.mjs` 顶部 `import { validateKnownDefects } from './known_defects.mjs';`，新增 `checkKnownDefects()` 并在主流程调用（`docs_check` 变 27 项）；失败时 `fail('docs/known-defects.json', null, '台账校验', 'ok', '<N> 条错误…')`。

- [x] **Step 3: 文档引用与计数同步**

`docs/threat-model.md` §4.1“总台账”加一句“机器可读索引：`docs/known-defects.json`（`node tests/known_defects.mjs` 校验）”；`docs/plan.md` §5.1 文首加同句；AGENTS §3 文档树在既有行补文件名（不增行）；README 计数（+5 checks、§max）；GUIDE 修订记录；提交。

Run:
```bash
node tests/known_defects.mjs
node tests/run.mjs --parallel
node tests/docs_check.mjs
```
Expected: CLI exit 0；§159 全过；docs_check 27 项绿。

- [x] **Step 4: 提交**

```bash
git add docs/known-defects.json tests/known_defects.mjs tests/run.mjs tests/docs_check.mjs docs/threat-model.md docs/plan.md AGENTS.md README.md README.en.md README.plain.md GUIDE.md
git commit -m "docs(known-defects): 已知缺陷机器可读台账 + 校验器（§159）"
```

---

### Task P0-3: #77 — 模块 const 字符串拼接分配计费三腿对齐（§160）

**Files:**
- Modify: `src/vm.js`（模块常量物化/常量池装载路径）、按需 `src/compiler.js`（const 装载指令）与 `src/interp.js`（参照计费口径；如需抽共享 helper）
- Test: `tests/run.mjs`（新增 §160，组 3）
- Docs: `GUIDE.md` §7 已知限制 #77、`docs/threat-model.md` §4.1、`docs/known-defects.json`、`docs/plan.md`

**Interfaces:**
- 口径与 tree 一致：模块 const 字符串拼接在**运行时物化点**按字符串计费单位调用 `chargeAllocBytes(n, span)` 一次（同一常量不得在多次读取时重复计费；数值以 tree 对同一程序的计算总量为准）。
- 测试夹具：

```ming
const BIG: str = "aaaaaaaaaa" + "bbbbbbbbbb";
fn main() with io { print(BIG); }
```

- [x] **Step 1: 写失败测试（§160）**

- `v160.1`：`runMing(['run', f, ...eng, '--max-alloc', '5'])` 三腿（`--tree` / `--no-wasm` / 默认）均 exit 101、stderr 首行逐字相同且含 `M4011`（当前 tree 腿过：第 1 行第 31 列、累计分配 20；VM 两腿 exit 0 → 失败）。
- `v160.2`：`--max-alloc 1000` 三腿 exit 0、stdout `aaaaaaaaaabbbbbbbbbb\n`、stderr 为空。
- `v160.3`：`--mem-report` 下三腿对 `BIG` 的分配计费量一致（按报告中的分配条目解析比对；若 `--mem-report` 与 `--max-alloc` 组合受限，则对比 `MING_ALLOC_TRACE=1` 文本中的该常量条目）。边界补充：断言 `--max-alloc 20` 恰好等于 tree 计费总量时通过、`--max-alloc 19` 时失败（防 off-by-one）。

- [x] **Step 2: 运行确认失败**

Run: `node bin/ming.js run <tmp>/const77.ming --tree --max-alloc 5`（exit 101 M4011）与 `node bin/ming.js run <tmp>/const77.ming --no-wasm --max-alloc 5`（exit 0）对照；再 `node tests/run.mjs --parallel` 确认 §160 失败。

- [x] **Step 3: 实现 VM 侧计费**

定位 VM 模块常量物化路径（常量池字符串装入槽位/模块初始化处），对树侧会收费的 const 字符串物化调用 `chargeAllocBytes`（与 `--mem-report` 同一 sink），每常量恰一次；保证默认腿（VM+wasm）与 `--no-wasm` 同路径生效；不改 `--max-alloc` 单位与 `M4011` 文本。若优化器（`src/opt.js` 常量折叠）提前合并字符串，计费仍须在运行时物化点发生，与 tree 总量相等（tree 对同一程序为 20，位置列 31——若 VM 侧行/列与 tree 不同，按 tree 的 span 定位或以调用点对齐后再锁断言）。

- [x] **Step 4: 验收与文档**

Run:
```bash
node --check src/vm.js src/interp.js src/compiler.js tests/run.mjs
node tests/run.mjs --parallel
node tests/docs_check.mjs
node tests/fuzz.mjs --seed 44044 --count 40
```
Expected: §160 全过；全量 0 失败；docs_check 绿；fuzz 0 分歧。

Docs：`GUIDE.md` §7 把 #77 从已知限制改为已修（vNEXT）并保留一句“计量口径=按运行时物化”；`docs/threat-model.md` §4.1 #77 移入已修回归锚；`docs/known-defects.json` #77 `fixed` + `tests:["§160"]`（裁决：与 tree 对齐）；`docs/plan.md` §5.1 状态更新；README/AGENTS 计数（+3、§max）；GUIDE 修订记录。

- [x] **Step 5: 提交**

```bash
git add src/vm.js src/interp.js src/compiler.js tests/run.mjs GUIDE.md docs/threat-model.md docs/known-defects.json docs/plan.md README.md README.en.md README.plain.md AGENTS.md
git commit -m "fix(vm): #77 模块 const 字符串拼接分配计费与 tree 对齐（§160）"
```

---

### Task P0-4: 复核过期"未修"条目（#58/#93/#94）并修正文档（无新 §）

**Files:**
- Modify: `docs/threat-model.md` §4.1（把 #58/#93/#94 从未修列表移入已修回归锚，注明证据节号/版本）、`docs/known-defects.json`（条目状态 `fixed` + `tests:["§90"]` / `["§115"]`）、`docs/plan.md` §5.1 / 旧索引处加一行“状态以 known-defects.json 为准”

**Interfaces:** 只读复核 + 文档修订；不改 `src/` 任何行为、不改既有断言。

- [x] **Step 1: 确认既有断言与四腿行为**

Run:
```bash
node tests/run.mjs --parallel     # §90 v90.11/v90.12、§115 v115.34–v115.40 必须全绿；若任一红 → 先登记为活缺陷，本任务暂停该条
```
另可用临时夹具手验（2026-12-26 已实测一致）：越界写 `v[i] = 9`（i=5）四腿首行 `…:4:4: error M4003[index-out-of-bounds]: 索引越界:长度 3,访问 5`（写 flavor 无读后缀）；`x <<= 2` 四腿均为解析期 M2001；`left() - right()` 左操作数先 panic。

- [x] **Step 2: 修订威胁模型与台账**

`docs/threat-model.md` §4.1 从“已登记未修”清单移出 #58/#93/#94，加入“已修回归锚”并写明：`#58 = §90 v90.11/v90.12（v0.90.11–12）`、`#93/#94 = §115 v115.34–v115.40（v1.02.5）`；若发现旧版索引（如 docs/plan.md 旧条目）与之矛盾，在旧条目处加“状态以 `docs/known-defects.json` 为准”而不重写历史版本记录。`docs/known-defects.json` 三条 `fixed`，`tests:["§90"]` / `["§115"]`（§N 必须真实存在于 `tests/run.mjs`，由 §159 校验）。

- [x] **Step 3: 验收**

```bash
node tests/known_defects.mjs
node tests/docs_check.mjs
node tests/run.mjs --parallel
```
Expected: 台账校验 0 错；docs_check 27 项绿（本任务不加新断言）；全量 0 失败。

- [x] **Step 4: 提交**

```bash
git add docs/threat-model.md docs/known-defects.json docs/plan.md
git commit -m "docs(known-defects): 校正 #58/#93/#94 过期未修登记（已修锚 §90/§115）"
```

---

### Task P0-5: 支持矩阵刷新 + 新鲜度断言（docs_check +1）

**Files:**
- Modify: `docs/support-matrix.md`（由 harness 重新生成）、`tests/docs_check.mjs`（新增 `checkSupportMatrixFreshness(pkgVersion)`）
- 视结果 Modify: `tests/support_matrix/run.mjs`（仅在实测行为变化时修 EXP，并记录理由）

- [x] **Step 1: 实测比对当前 EXP**：`node tests/support_matrix/run.mjs --json`；若 `pass:false`，逐格核对差异是真实行为漂移还是 EXP 过期，先写裁决记录再改 EXP（不得盲改）。
- [x] **Step 2: 重新生成文档**：`node tests/support_matrix/run.mjs --write`；确认 diff 仅为 `生成时间` 与 `**Ming**:v…` 版本行（预期 v1.14.0 → 当前版本；若行为漂移则 diff 含矩阵状态并随 Step 1 裁决说明）。
- [x] **Step 3: docs_check 断言**：`checkSupportMatrixFreshness(pkgVersion)` 读取 `docs/support-matrix.md`，断言首 40 行存在 `**Ming**:v${pkgVersion} ` 与 `**生成时间**:YYYY-MM-DD`；失败时 `fail('docs/support-matrix.md', line, '矩阵版本/生成时间', …)`；主流程调用后 docs_check 计数 +1。
- [x] **Step 4: 验收**：连续跑两次 `node tests/support_matrix/run.mjs --write` 第二次 `git diff --stat` 为空（幂等）；`node tests/support_matrix/run.mjs` exit 0；`node tests/docs_check.mjs` 绿（28 项）。提交 `docs(support-matrix): 刷新到 vNEXT + docs_check 新鲜度断言`。

---

### Task P0-6: 过期基准快照标注 + 计划归位 + 本计划入库（docs_check +1）

**Files:**
- Create: `docs/improvement-plan.md`（本文件内容，含状态勾选列）
- Modify: `docs/coverage-baseline.md`、`docs/bench-vs-baselines.md`、`docs/plan.md`（头部版本 + 指针节）、`README.md`/`README.en.md` 文档索引、`AGENTS.md` §3（只改既有行）、`tests/docs_check.mjs`（新增 `checkPlanAndSnapshotStatus(pkgVersion)`）

- [x] **Step 1: 快照状态标注**
  - `docs/coverage-baseline.md` 顶部（前 15 行内）加 `> 状态：历史快照（最近全量插桩 v0.96 / 2026-11-20；v1.27.1 之后未重测，当前版本覆盖率待 P1-2 刷新）`；把含“当前”的旧快照标题改为“历史快照”（v0.96 / v0.84 两处）。
  - `docs/bench-vs-baselines.md` 顶部加 `> 状态：历史快照（数据采集于 v0.92 / 2026-11-20；现行性能锚见 tests/perf.baseline.json）`。
- [x] **Step 2: 计划文档归位**
  - `docs/plan.md` 第 4 行 `当前版本：**v0.100.0**` → 当前 `package.json` 版本（v1.27.1）；头部加一行分工说明（`docs/plan.md` = 计划台账；根 `plan.md` = 执行弧线记录）。
  - `docs/plan.md` 末尾 `## 33. 改进计划（2026-12-26）` 指针节：链接 `[improvement-plan.md](improvement-plan.md)` 核对 intact、P0 状态更新；README/README.en 文档索引与 AGENTS §3 既有行补 `docs/improvement-plan.md`（AGENTS 维持 160 行）。
- [x] **Step 3: docs_check 断言**：`checkPlanAndSnapshotStatus(pkgVersion)`：（a）`docs/plan.md` 头部 `当前版本：**v${pkgVersion}**` + 分工注记；（b）`docs/plan.md` 含链接 `improvement-plan.md` 且 `docs/improvement-plan.md` 存在非空；（c）`docs/coverage-baseline.md` 与 `docs/bench-vs-baselines.md` 前 20 行含 `状态：历史快照` 标记（旧 `历史快照` 字样不算）；失败项逐条 fail；主流程调用后计数 +1。
- [x] **Step 4: 验收**：`node tests/docs_check.mjs` 绿（29 项）；`rg -n "当前版本：\\*\\*v0\\.100\\.0" docs/plan.md` 无匹配；`rg -n "状态：历史快照" docs/coverage-baseline.md docs/bench-vs-baselines.md` 有匹配。提交 `docs(plan): 快照历史标注 + docs/plan.md 版本头 + 改进计划入库`。

---

### Task P0-7: 治理文件 + package.json 元数据（docs_check +1）

**Files:**
- Create: `SECURITY.md`、`CONTRIBUTING.md`、`CHANGELOG.md`
- Modify: `package.json`、`README.md`、`README.en.md`、`tests/docs_check.mjs`（新增 `checkGovernanceArtifacts(pkgVersion)`）

- [x] **Step 1: 写三个治理文件**
  - `SECURITY.md`：支持版本（当前最新 minor；旧版不承诺修复）、私密披露渠道（GitHub Security Advisories：`https://github.com/coolinger2019-wq/aicode/security/advisories/new`；如维护者提供邮箱再加）、范围（`bin/`/`src/`/`scripts/`/`tools/` 与运行时）与不承诺面链接 `docs/threat-model.md`、响应不承诺 SLA、致谢方式。
  - `CONTRIBUTING.md`：环境（Node ≥18，推荐 20/22/24；零 npm 运行时依赖；C 腿可选 gcc/clang）、本地回路（`node bin/ming.js check …`、`node tests/docs_check.mjs`、`node tests/run.mjs --parallel`、`node tests/fuzz.mjs --seed 44044 --count 40`）、新增 § 的 PAR_GROUPS/README/AGENTS 同步规则（指向 `AGENTS.md` §5/§7）、提交/PR/独立审查约定、许可说明（见 `LICENSE`）。
  - `CHANGELOG.md`：`## [Unreleased]` + `## [v1.27.1] - 2026-12-19` 起头（摘要与 README 版本历史一致），注明更早版本见 README 版本历史；后续每版在 P0-8 发布任务追加。
- [x] **Step 2: package.json 元数据**：新增 `"files": ["bin/","src/","tools/","scripts/","docs/","examples/","GUIDE.md","README.md","README.en.md","README.plain.md","LICENSE"]`、`"repository": {"type":"git","url":"https://github.com/coolinger2019-wq/aicode.git"}`、`"homepage": "https://github.com/coolinger2019-wq/aicode#readme"`、`"bugs": {"url": "https://github.com/coolinger2019-wq/aicode/issues"}`、`"keywords": ["ming","programming-language","verification","effects","contracts","ai"]`；`"license"` 维持 `"SEE LICENSE IN LICENSE"`（除非维护者给出 SPDX 标识并要求改）。**不新增依赖字段**。
- [x] **Step 3: README 链接**：`README.md` 文档索引/底部与 `README.en.md` 对应处加 SECURITY / CONTRIBUTING / CHANGELOG 链接；AGENTS §3 既有行可补文件名（不超行数预算）。
- [x] **Step 4: docs_check 断言**：`checkGovernanceArtifacts(pkgVersion)`：三文件存在且非空；`CHANGELOG.md` 含 `v${pkgVersion}`；`SECURITY.md` 含 `docs/threat-model.md`；`README.md` 含 `SECURITY.md` 与 `CONTRIBUTING.md`；`package.json.repository.url === 'https://github.com/coolinger2019-wq/aicode.git'` 且 `files` 含 `'bin/'`、`'src/'`。主流程调用后 docs_check 计数 +1。
- [x] **Step 5: 验收**：`node tests/docs_check.mjs` 绿（**30 项**）；`node -e "const p=require('./package.json'); if(!Array.isArray(p.files)||!p.repository||!p.homepage||!p.bugs) process.exit(1); console.log('metadata ok')"`；若 npm 可用：`npm pack --dry-run` 不报错且清单含 `bin/ming.js`。提交 `docs(governance): SECURITY/CONTRIBUTING/CHANGELOG + 包元数据（docs_check 30）`。

---

### Task P0-8: 批次发布（vNEXT）

**Files:**
- Modify: `package.json`、`bin/ming.js`（`VERSION`）、`GUIDE.md`（头部 + 修订记录 `未发布` → `vNEXT`）、`README.md`/`README.en.md`/`README.plain.md`（当前版本 + 历史行 + 测试计数）、`AGENTS.md`（§1/§3/§10）、`docs/plan.md`（当前版本 + 状态表）、`docs/threat-model.md`（vNEXT 修订记录）、`docs/known-defects.json`（`updated`）、`tests/perf.baseline.json`（`ming` 字段，按 plan §32 清单）、`docs/improvement-plan.md`（任务勾选/状态）

- [x] **Step 1: 定版本号**：维护者确认 `vNEXT`（建议 `v1.27.2` 纯修复+治理；若视为 minor 则 `v1.28.0`）；全文替换 `vNEXT` 占位并保持三处版本一致（package.json / bin/ming.js / GUIDE 头部）。
- [x] **Step 2: 发布同步**：按 `plan.md` §32 清单更新所有版本引用与历史条目；`docs/plan.md` 指针节写入 P0 完成状态；`docs/known-defects.json` 中本批已修项（R2/#77）为 `fixed` 且 `tests` 指向 §158/§160，已校正项（#58/#93/#94）保持 fixed（§90/§115）。
- [x] **Step 3: 最终门禁（全部必须绿）**

```bash
node tests/run.mjs --parallel                 # 0 失败，总项数与 §max 已同步 4 处计数文档（末节 §160）
node tests/docs_check.mjs                     # 30 项断言全部一致
node tests/fuzz.mjs --seed 44044 --count 40   # 0 分歧
node tests/fuzz.mjs --seed 777 --count 40     # 0 分歧
node tests/fuzz.mjs --seed 20261 --count 40   # 0 分歧
node tests/proof_fuzz.mjs --count 100         # 0 误报
node tests/support_matrix/run.mjs             # 全格与 EXP 一致
node scripts/verify-proof.mjs --json          # ok:true（无 z3/python 时 skipped 不失败）
node bin/ming.js version                      # Ming vNEXT
```

- [x] **Step 4: 提交、打标与发布**：单一发布提交（消息 `Ming vNEXT — <摘要>`，正文列要点/测试数/修复）；`git tag vNEXT`；`git push origin main` 与 tag（本机需 `GIT_CREDENTIAL_HELPER=false`）；GitHub Release workflow 产 zip，由维护者手动创建 Release 并附 zip；确认 Actions 全绿。

### P0 完成定义（DoD）

- `node tests/run.mjs --parallel` 全量 0 失败；末节为 §160；总项数在 README.md / README.en.md / README.plain.md / AGENTS.md §3 四处一致且 `docs_check` 通过。
- 新增 §158–§160 各自通过；R2 与 #77 在 `docs/known-defects.json` 中为 `fixed` 并带 `§158`/`§160`；#58/#93/#94 为 `fixed` 且带 `§90`/`§115`，威胁模型 §4.1 不再把它们列为未修。
- `node tests/docs_check.mjs` 30 项全绿；`docs/support-matrix.md` 版本 = 当前版本；`docs/coverage-baseline.md` 与 `docs/bench-vs-baselines.md` 带 `历史快照` 标记；`docs/plan.md` 头部版本正确且包含 `docs/improvement-plan.md` 链接。
- `SECURITY.md` / `CONTRIBUTING.md` / `CHANGELOG.md` 存在；`package.json` 含 `files`/`repository`/`homepage`/`bugs`/`keywords`，运行时依赖为空。
- fuzz 三种子各 40 均 0 分歧；`node tests/support_matrix/run.mjs` 通过；发布任务完成或已明确由维护者执行。

---

## 3. 风险与回退

| 风险 | 触发点 | 回退/处置 |
|---|---|---|
| R2 修复改动 `__keyTy` 遗漏某条 Map 构造路径 → 键显示倒退 | §158 v158.2/v158.6/v158.7 或 fuzz 失败 | 保持 `keyValue(k, null)` 走旧路径；逐路径补标签并加断言；不得用“删黄金断言”过关 |
| #77 修复导致重复计费/漏计费 | §160 三腿 `--mem-report` 不一致或既有 `--max-alloc` 用例红 | 不改变计量单位，只补 VM 物化点；以 tree 数值为准回归；回退到“保留文档限制”需维护者裁决并更新台账 `documented-limit` |
| P0-4 复核发现某条既有断言其实是红的 | §90/§115 断言失败 | 该条按活缺陷重新登记（open）并单独开修复任务；不要在本批里删/松断言 |
| docs_check 新断言过严影响后续刷新 | P1-2 把 coverage-baseline 刷新为当前时断言失败 | 断言按“当前版本或显式历史标记”二态设计，刷新时同步调整并在修订记录说明 |
| 发布清单遗漏导致版本漂移 | `docs_check` 红 | 以 `docs_check` 输出为唯一事实源，逐条修正三处版本/README/AGENTS 链 |
