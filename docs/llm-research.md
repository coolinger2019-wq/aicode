# Ming 对 LLM 研究的支持——设计稿（2026-12-21）

> **状态**：**设计稿 + M1–M3 已按 [`docs/eval-protocol.md`](eval-protocol.md) 落地（2026-12-21，未 bump 版本）**——M0（本稿评审）完成；M1 `scripts/eval.mjs` 沙箱/奖励入口、M2 manifest + token 计量 + `scripts/llm-cassette.mjs` 录制回放、M3 `tests/eval-corpus/` 语料 + `--compare` 对比已交付（§8 表；测试 §155–§157 共 57 条，总 2812 项 / §1–§157）。**A 路线仍不立项**；不改语言语义、诊断码与既有 `ming` 命令行为，不新增第三方依赖。
> **基线**：设计稿基线 2026-12-21（HEAD `466da33`，提交日 2026-12-20；v1.27.1 + MIT + NO CLAUDE 许可）；M1–M3 落地后 `tests/run.mjs` **2812 项 / §1–§157**（`AGENTS.md:32`、`README.md:110`）· Node ≥18（本机 v24）/ Windows。
> **登记位置**：`plan.md` §33（设计稿）+ §34（M1–M3 落地）、`docs/plan.md` §31（设计稿）+ §32（落地）。
> **相关文档**：[`docs/eval-protocol.md`](eval-protocol.md) · [`docs/verdict.md`](verdict.md) · [`docs/proof-protocol.md`](proof-protocol.md) · [`docs/contract-coverage.md`](contract-coverage.md) · [`docs/quickref.md`](quickref.md) · [`docs/diagnostics.md`](diagnostics.md) · [`docs/threat-model.md`](threat-model.md) · [`docs/stability-contract.md`](stability-contract.md) · [`docs/rattle-followup-eval.md`](rattle-followup-eval.md) · [`docs/native-target.md`](native-target.md) · [`docs/mcp.md`](mcp.md) · [`docs/bridge-protocol.md`](bridge-protocol.md) · [`docs/experiment-design.md`](experiment-design.md) · [`docs/adr-035-linear-resources.md`](adr-035-linear-resources.md) · [`skills/ming/SKILL.md`](../skills/ming/SKILL.md)
> **一句话**：LLM 研究分两条路线——**A（用 Ming 做 LLM 训练/推理/数值实验）远且不做**，只登记边界与最小探针；**B（Ming 作为 LLM 代码生成与 Agent 研究的验证/评测/沙箱/可验证奖励环境）近且与 Ming 定位一致，是推荐路线**，拆 M0–M3 分阶段提案。

---

## 1. 摘要（先看裁决）

| 路线 | 含义 | 裁决 | 依据 |
|---|---|---|---|
| **A** | 用 Ming 写 LLM 训练 / 推理 / 数值实验（张量、低精度、自动微分、加速器） | **不立项**；只登记边界 + 最小探针建议（真要做须独立 ADR） | 缺口是结构性的，且会正面触碰 P7 值语义、零依赖、确定性与冻结面（§7） |
| **B** | Ming 作为 LLM 代码生成与 Agent 研究的**验证 / 评测 / 沙箱 / 可验证奖励环境** | **推荐路线（M0–M3 已交付，§8）**；拆 M0–M3 分阶段提案（M0 = 本文评审） | 与“AI 生成代码的可信验证层/契约层/效果策略执行层”定位同源（`docs/design.md`、`docs/plan.md:1995`）；`--verdict`/`--contract-coverage`/MCP/契约桥等资产已就位（§3） |
| **明确不做** | 训练/推理框架、张量/AD/GPU、模型服务、prompt 内容策略、排行榜承诺、把检查/证明夸大为证明 | 见 §10 | 与 `docs/threat-model.md` 的“承诺/不承诺”口径一致 |

**落地说明**：M1–M3 已按本稿 + [`docs/eval-protocol.md`](eval-protocol.md) 交付（独立脚本 `scripts/eval.mjs`、`scripts/llm-cassette.mjs`、语料 `tests/eval-corpus/`、测试 §155–§157 共 57 条；不改语言语义、诊断码、既有 `ming` 命令行为）。§6/§8/§9 的设计草案原文保留作设计记录；实现细节（CLI、字段、退出码、`--candidates` 缺失记 `missing_candidate`、manifest 不含 `cassette_sha256` 等）以协议文档为准。

---

## 2. 术语与目标工作流

- **A 路线**=Ming 本身承担数值/训练计算；**B 路线**=Ming 及其工具链为外部 LLM/Agent 提供**可复验的判定工件**（`ming-verdict/1`、`ming-contract-coverage/1`、`ming-proof-verify/1`、诊断/退出码）。
- 外部 LLM = 任何代码生成者（商用 API、本地模型、Agent harness）；在 Ming 威胁模型里**代码作者不可信**（`docs/threat-model.md:13-19` 角色表与边界一句话），因此 B 路线的每一环都以“可复验工件”而非模型自报为准。

| 工作流 | 说明 | 目标度量/产出 | 现有接缝 |
|---|---|---|---|
| **W1 代码模型评测** | 给定任务 prompt，度量生成代码的首过/缺陷/修复成本 | 首次通过率、缺陷数、修复轮次、token 消耗、墙钟（T1 预注册口径，`docs/plan.md:1489`） | `tests/experiment/run.mjs`（T1.2-a 采集器）、`docs/experiment-design.md` §3 |
| **W2 Agent / 工具使用评测** | 多步“检查 → 修复 → 再检查”回路，度量工具调用效率与收敛轮次 | 修复轮次、工具调用轨迹、失败样例 | `bin/ming-mcp.js`（MCP）、`ming lsp`、`ming explain/effects/api`、`fix` 处方、`skills/ming/SKILL.md` |
| **W3 RL 后训练可验证奖励** | 沙箱执行候选程序，用确定性工件给出分层奖励 | `compile_ok`/`contract_ok`/`proof tallies`/`test_pass`/运行时 panic 码/任务完成 | `ming check --verdict`、`ming test`、`ming run` 资源门禁（§6.2） |
| **W4 合成数据 / 契约语料生成** | 从 TS/Py/Rust 契约桩、差分模糊器生成任务与反例 | 语料集 + 许可证清单 + 预注册指标 | `ming bridge extract --from ts\|py\|rust`、`tests/fuzz.mjs`、`tests/proof_fuzz.mjs` |
| **W5 可复现实验** | 固定 manifest、录制回放外部调用、离线复算报告 | `ming-eval-manifest/1` + `ming-llm-cassette/1` + 报告 | `host fn`/`--host` 接缝；`scripts/verify-proof.mjs` 的确定性脚本先例 |

---

## 3. 现状盘点

### 3.1 可直接复用的资产

| 资产 | 协议 / 形态 | 证据（文件:行 / 章节） |
|---|---|---|
| 版本与规模 | v1.27.1；2812 项 / §1–§157（落地后）；24 个 std 模块 / 142 函数 | `README.md:110,330`；`AGENTS.md:32`；`node bin/ming.js api --json`（实测 24 模块、函数数合计 142） |
| 四条执行路径（`docs/threat-model.md:54` 可信基 #3） | tree（`interp.js`）/ VM（`compiler.js`+`vm.js`，默认叠 wasm 层；`--no-wasm` 为 VM-only）/ wasm 层（`wasm.js` 按函数资格分层）/ C 后端（`ming cc`）；`ming build --target native` 是 C 后端静态子集 AOT 的**构建目标**（仅数值/str/`Vec[i64]`；`Vec[u8]` 仅既有载体路径，如 `read_bytes` 返回；`Vec[u8]` let 标注与 u8 元素算术具名 C1 拒绝） | [`docs/native-target.md`](native-target.md) §1/§4；`docs/threat-model.md:54`；`tests/run.mjs` §153/§154 |
| 值语义与确定性 | 赋值/传参/返回/闭包捕获/集合存入全部深拷贝；Map 插入序、求值序、panic 首行合同 | `docs/stability-contract.md:75` P7；`docs/quickref.md:75`（`docs/design.md:29-34` 同源） |
| 效果门禁 | 效果全集 `io time fs net sync proc(exec) env rand crypto ffi unsafe eval asm async host`；参数化 `fs(allow=)`/`net(host=,scheme=)`/`exec(allow=)` | `docs/quickref.md:116-120`；ADR-021/022（`docs/adr-021-parameterized-effects.md`、`docs/adr-022-net-exec-effects.md`） |
| 污点 `Untrusted` | `Untrusted[str]/[Json]/[Vec[u8]]/[Map[str,str]]/[i64]`；净槽 → M3049；`http_request` body 出向透传 | `docs/quickref.md:317`；`src/diag.js:68`（M3049）；`docs/adr-016-moltbook-integration.md:3,21-25` |
| `std.sync` | `spawn/spawn_all/join/join_detailed/cancel`、`sync scope`；每任务隔离子 VM（`worker_threads`）、wire 深拷贝、Join 线性资源（M3034） | `docs/quickref.md:302`；`docs/adr-001-concurrency.md:17` |
| async v1 | `async fn`/`await`/`with async` + `host fn`/`--host`（VM 与 tree 真挂起）；HOF 回调/方法体等嵌套 driver 内挂起 → M4024；async net 与 select/join/race/超时/取消登记“v1 封闭” | `docs/quickref.md:130-132`；`src/diag.js:137`（M4024）；ADR-029/`docs/adr-029-async-v1.md` |
| 资源门禁 | `--max-steps`（默认无上限）、`--max-alloc 268435456`、`--max-ms 600000`；超限 M4011/M4012 | `docs/quickref.md:348`；`bin/ming.js:713-715`；`docs/diagnostics.md:109-110` |
| 流式 I/O 边界 | `read_bytes` 单文件 8MB 上限；`read_bytes_range` 单次 ≤8MB 分段；`read_line` 流式 | `GUIDE.md:1095,1096,1102`；`docs/quickref.md:297` |
| `--verdict` | `ming-verdict/1`：`schema/tool/ok/exit_code/inputs/files/diagnostics/summary/obligations/proof_summary/not_collected/notes/assumptions/engines`；`assumptions` 键序 `stubs, extern_fns, host_fns, unsafe, asm, flags, scan, not_claimed, not_checked`；`--verdict-out` 原子写；绕 check 缓存 | `docs/verdict.md:58,84-101,154-165,350`；`src/verdict.js:22`；测试 §149 36 条（`docs/verdict.md:357`） |
| 契约覆盖率 | `ming-contract-coverage/1`；只统计 requires/ensures 声明，不代表契约充分/被证明 | `src/contractcoverage.js:15`；`docs/contract-coverage.md:1-23,367`；§151 24 条 |
| QF_LIA 边界证明 | `--proof-format smt-lib\|cert`；只覆盖已采集的 Vec 索引边界义务；`proven` 不消除运行时 M4003 | `docs/proof-protocol.md:280`（§7 边界）、`:320`（§10 证书）、`:419`（§10.7 受信基座） |
| 外部证明验证 | `scripts/verify-proof.mjs`：`ming-proof-verify/1`，cert_check + z3_check + Python verify_cert；无 z3/python 时 skipped 不冒充通过 | `scripts/verify-proof.mjs:1-12,37,220`；`docs/proof-protocol.md:438`（§11）；§152 7 条 |
| 差分模糊器 | 多后端差分（tree / VM+wasm / VM-only / C 腿）；静态证明模糊 + 反例独立求值器 | `tests/fuzz.mjs`、`tests/proof_fuzz.mjs`；`AGENTS.md` §3 |
| 诊断与 `fix` 处方 | `--json` 稳定诊断对象；`fix` 为机器可应用处方 `{start,end,replacement}`（additive） | `docs/diagnostics.md:4`；`docs/quickref.md:392`；`src/checker.js:268-269` |
| MCP 服务器 | `ming_check/ming_run/ming_test/ming_api/ming_explain/ming_effects/ming_doctor` | `bin/ming-mcp.js:56`；`docs/mcp.md`；`tests/mcp_test.mjs` 73 项 |
| Agent Skill | 工作流 SOP（368 行） | `skills/ming/SKILL.md` |
| 契约桥与自举工具 | `ming bridge extract --from ts\|py\|rust` → `.mingi` 桩 + `ming check --stub`（M3052）；20 个 Ming 自写工具（`patch/edit/diff/json/...`） | `docs/bridge-protocol.md:1-12`；`tools/`（20 文件）；`AGENTS.md` §4 |
| 已有实验采集器 | `tests/experiment/run.mjs`（T1.2-a）：`--prompt-tokens/--completion-tokens`、JSONL 行含 `tokens`/`wall_ms: null`（M5 槽位） | `tests/experiment/run.mjs:38-39,458-459`；`tests/experiment/tasks/` 14 任务 |
| 未决/登记 | ADR-035 线性资源 opt-in `Defer`；威胁模型（可信基 14 项、已知洞，非形式化证明）；性能路线 §5 | `docs/adr-035-linear-resources.md:1-6`；`docs/threat-model.md:48-65`（§3 可信基 14 项）；`docs/rattle-followup-eval.md:58-102`（§5） |

### 3.2 缺口

| 缺口 | 现状证据 | 影响 |
|---|---|---|
| 无统一评测入口与报告协议 | 现有脚本各司其职：`scripts/verify-proof.mjs` 只做证明验证，`tests/experiment/run.mjs` 是 T1 专用采集器；无 `ming eval`/通用 harness | W1/W3 无法一条命令出可对比报告（设计草案 §6.2） |
| 无实验 manifest 协议 | T1 JSONL 自带 `tokens`/`wall_ms` 槽位但无统一 manifest schema、无 verdict 工件 hash 绑定 | 跨模型对照缺少可复算的身份（设计草案 §6.1） |
| 无外部 LLM 调用录制/回放 | `host fn`/`--host` 可挂宿主 Promise，但无 cassette 协议；模型调用天然非确定 | 无法离线复现 Agent/修复轨迹（设计草案 §6.3） |
| core 无 tokenizer/成本计量 | 零第三方依赖（`AGENTS.md` §6.3）；`ming api` 无 token 面；T1 的 token 为未标注估算（`docs/plan.md:1817`） | 成本只能由外部 adapter 报数，须标注来源（设计草案 §6.4） |
| 无 OS 级沙箱 | 资源门禁为进程内配额；阻塞内建（`read_line`/`read_to_end`）与 RegExp 回溯不受 `--max-ms` 中断（`docs/diagnostics.md:110`） | 进程+配额≠OS 级沙箱，须外部容器加固（§6.2 诚实边界） |
| 无张量/低精度/线程/SIMD/GPU | `f32` 按 f64 精度存储（`GUIDE.md:1736`）；`std.math` 全 f64（`docs/quickref.md:294`）；`Slice[u8]` 仅 u8 只读块内视图（`docs/adr-009-streaming-slice.md:35,88-95`）；无共享内存线程（`std.sync` 为 `worker_threads` 隔离子 VM + wire 深拷贝，ADR-001:17） | A 路线不可行（§7） |
| 大数组拷贝与配额 | P7 深拷贝（`docs/stability-contract.md:75`）；`--max-alloc` 默认 268435456（`bin/ming.js:714`）；`Vec[u8]` 逐字节装箱（`GUIDE.md:1102` 注记） | 数值/大张量场景成本高（§7） |
| 无统一基准语料许可 | T1 语料在 `tests/experiment/tasks/`，无面向外部发布的许可证清单 | 对外分发前须裁决 Q6 |
| 结构化补丁/上下文裁剪协议缺位 | `fix` 处方只覆盖部分诊断；`ming tools patch` 需精确旧串、`edit` 需行号；无 token 预算上下文打包 | W2 修复回路仍需人工/Agent 拼装（§6.6） |

---

## 4. 设计原则与约束

1. **复用既有协议风格**：schema 常量（如 `VERDICT_SCHEMA = 'ming-verdict/1'`，`src/verdict.js:22`）、确定性 JSON（无时间戳、无随机、无哈希序、键序固定、路径归一）、退出码沿用 `0/1/101/2`（`docs/quickref.md:347`）、`--json` additive（不带旗标输出逐字节不变）、零第三方依赖（Node ≥18）、不改既有命令行为。
2. **分数/奖励必须来自可复验工件**：只认 `ming check --verdict`、`ming test`、`ming run` 退出码与诊断码等确定性输出；**不采信模型自报**（对照 `docs/threat-model.md` 角色表与 `skills/ming/SKILL.md` SOP）。
3. **外部 LLM 输出按不可信输入**：候选代码、模型回复、录制文件一律视为不可信数据——不经 `eval`、不拼 shell 命令、只落盘为普通文件后由 `ming check/test/run` 消费；涉及 Ming 内部数据面时遵守 `Untrusted` 污点边界（`docs/quickref.md:317`、M3049 `src/diag.js:68`、ADR-016 出向透传）。密钥永不入 manifest/cassette/报告。
4. **诚实边界**：`check` ≠ 证明（`docs/verdict.md:9-17`）；契约覆盖率只统计声明（`docs/contract-coverage.md:1-23`）；QF_LIA 只覆盖已采集的 Vec 索引边界义务（`docs/proof-protocol.md:280`）；**进程+配额≠OS 级沙箱**；不防御“资源耗尽之外”的对抗性攻击面（容器/OS 隔离由外部承担）。
5. **非侵入**：设计只新增独立脚本或（经裁决的）新顶层命令；不新增语言语义、诊断码、关键字、效果名；不改 2755 项既有断言（`docs/verdict.md:345-350` 的零回归口径）。

---

## 5. 设计总览（B 路线工件族）

> 落地后状态（2026-12-21）：本表各行均已按 [`docs/eval-protocol.md`](eval-protocol.md) 交付（M1–M3）；“设计草案/未实现”为写作时口径。

| 工件 | 建议 schema / 入口 | 状态 | 说明 |
|---|---|---|---|
| 实验 manifest | `ming-eval-manifest/1`（§6.1） | 已交付（M2） | 单次任务运行的确定性身份与观测值 |
| 评测/奖励报告 | `ming-eval-report/1`（§6.2） | 已交付（M1） | `tasks[]` + `summary` + 退出码；由 harness 产出 |
| 沙箱/奖励入口 | `scripts/eval.mjs`（Q2 裁决：独立脚本；未做 `ming eval`） | 已交付（M1） | 组合既有 check/test/run 与资源门禁 |
| 录制/回放 | `ming-llm-cassette/1` JSONL（§6.3） | 已交付（M2，`scripts/llm-cassette.mjs`） | 经 `host fn`/`--host` 接缝录制外部 LLM 调用 |
| 预算门禁 | harness 层 `--max-tokens N`（§6.4） | 已交付（M2，`scripts/eval.mjs`） | 不是语言内建 |
| 基准语料 | 任务目录 + manifest + 许可清单（§6.5） | 已交付（M3，`tests/eval-corpus/`） | 对齐 T1 预注册指标 |
| 裁决/证明/覆盖率工件 | `ming-verdict/1`、`ming-contract-coverage/1`、`ming-proof-verify/1` | **复用（已实现）** | 见 §3.1 |

数据流（设计草案）：`任务目录 + 外部模型输出 → 候选文件 → sha256 → ming effects/check/verdict/test/run（受限旗标）→ ming-eval-report/1 + ming-eval-manifest/1 → 汇总对比`。

---

## 6. 设计草案（B 路线）

> **落地状态（2026-12-21）**：§6.1–§6.5 已实现为 [`docs/eval-protocol.md`](eval-protocol.md) 的 `ming-eval-task/1` + `scripts/eval.mjs` + `scripts/llm-cassette.mjs` + `tests/eval-corpus/`；下文保留设计稿原文（标题中的「设计草案/未实现」为写作时状态）。

### 6.1 评测/实验 manifest（`ming-eval-manifest/1`，设计草案/未实现）

定位：**一次任务运行**的确定性记录；与 `ming-verdict/1`（`docs/verdict.md` §5）同风格——schema 常量、固定键序、无时间戳、路径归一为 POSIX 相对路径、可对比。

| 字段 | 类型 | 说明 |
|---|---|---|
| `schema` | string | 恒为 `ming-eval-manifest/1` |
| `task_id` | string | 任务标识（如 `a1_log_clean`，对齐 `tests/experiment/tasks/`） |
| `model` | object | `{id, revision}`（模型标识与版本）；不存凭据 |
| `prompt_sha256` | string | 实际发给模型的 prompt（裁剪后）内容 sha256 |
| `candidate_sha256` | string | 候选源码目录内容指纹（逐文件路径+字节长度+sha256 后合并，规则冻结） |
| `ming_version` / `node_version` | string | 工具链指纹（`ming version` 与 `process.version`） |
| `flags` | string[] | 生效的确定性旗标（如 `--max-steps N --max-alloc 268435456 --max-ms 600000`），规范序 |
| `seed` | i64 | 任务/fuzz 种子（无随机来源时为 `0`） |
| `inputs` | object[] | `{path, sha256, provenance}`；`provenance` 如 `repo`/`generated`/`recorded` |
| `verdict` | object | `{schema, sha256, exit_code, summary, proof_summary}`（由 `--verdict-out` 工件摘要而来） |
| `token_usage` | object | `{input, output, total, tokenizer, source}`；`source ∈ provider\|adapter\|estimate` |
| `wall_ms` | i64 | 墙钟毫秒（观测值，跨机不可比；**不是时间戳**） |

示例（占位值）：

```json
{
  "schema": "ming-eval-manifest/1",
  "task_id": "TASK_ID",
  "model": { "id": "MODEL_ID", "revision": "MODEL_REVISION" },
  "prompt_sha256": "<64-hex>",
  "candidate_sha256": "<64-hex>",
  "ming_version": "1.27.1",
  "node_version": "v24.x.y",
  "flags": ["--max-steps", "10000000", "--max-alloc", "268435456", "--max-ms", "600000"],
  "seed": 44044,
  "inputs": [{ "path": "tasks/TASK_ID/input/data.txt", "sha256": "<64-hex>", "provenance": "repo" }],
  "verdict": {
    "schema": "ming-verdict/1",
    "sha256": "<64-hex>",
    "exit_code": 0,
    "summary": { "files": 1, "diagnostics": 0, "errors": 0, "warnings": 0 },
    "proof_summary": { "total": 2, "proven": 1, "violated": 0, "unproven": 1, "unknown": 0, "functions": 1, "collected": true }
  },
  "token_usage": { "input": 0, "output": 0, "total": 0, "tokenizer": "TOKENIZER_NAME", "source": "provider" },
  "wall_ms": 0
}
```

- **确定性**：同候选 + 同旗标 + 同工具链 → 除 `token_usage`/`wall_ms` 外逐字节相同；`candidate_sha256` 随模型输出变化（这正是被测量）。路径分隔符归一为 `/`，不写绝对临时路径（沿用 `scripts/verify-proof.mjs` 确定性口径）。
- **失败语义**：schema 缺字段/类型错/哈希非法 → harness 具名 stderr、exit 1、不写半成品 manifest（与 `--verdict-out` 原子写同思路）。

### 6.2 沙箱执行与可验证奖励（设计草案/未实现）

**入口二选一（Q2）**：独立脚本 `scripts/eval.mjs`（先例：`scripts/verify-proof.mjs` 零依赖、cwd 由脚本位置推导）或顶层子命令 `ming eval`。建议 M1 先走脚本，不新增语言语义/诊断码。

**候选目录输入流程**（全部复用既有命令，设计草案）：

1. **静态门禁**：`node bin/ming.js effects <候选.ming> --json` 检查顶层声明效果；命中禁用效果集（`ffi/unsafe/asm/eval/sync/host`，及按任务策略禁用的 `fs/net/proc/env`）→ 直接判 `effect_violation`，不执行。
2. **编译/类型**：`node bin/ming.js check <候选.ming> --json` → `compile_ok = (exit_code === 0)`、诊断码列表。
3. **裁决工件**：`node bin/ming.js check <候选.ming> --verdict --verdict-out <tmp>`（绕 check 缓存，`docs/verdict.md:58`）→ `obligations`/`proof_summary`/`assumptions.not_claimed`。
4. **测试**：`node bin/ming.js test <候选.ming> --json --max-steps N --max-alloc 268435456 --max-ms 600000`（`--max-steps` 默认无上限，harness **必须**显式给有限值，`docs/quickref.md:348`）。
5. **运行**：`node bin/ming.js run <候选.ming> --max-steps N --max-alloc 268435456 --max-ms 600000` → 退出码与 panic 码（M4xxx/101，`docs/quickref.md:347`）。

**奖励信号分层（设计草案，不夸大）**：

| 信号 | 来源 | 说明 |
|---|---|---|
| `compile_ok` | `check --json` exit 0 | 类型/语法硬门 |
| `contract_ok` | `contract-coverage` 摘要（可选） | **只统计声明覆盖率，不代表契约充分/被证明**（`docs/contract-coverage.md:1-23`） |
| `proof_tallies` | `verdict.proof_summary` | `proven/violated/unproven/unknown/total/collected`；仅已采集 QF_LIA 义务 |
| `test_pass` | `test --json` | 通过/失败计数与退出码 |
| `runtime_panic_code` | `run` 退出码 + stderr 首行/JSON | 如 M4011/M4012/M4003 等 |
| `task_success` | 任务验收器 | 任务级布尔（二值主信号） |

建议主奖励 = `task_success` 二值；辅助稠密信号只用于排序/诊断（如 `compile_ok` → `test_pass` → `proven/total`），比例以字符串 `"proven/total"` 记录避免浮点不确定。**本表是草案，未经 RL 实验验证，不构成效果承诺。**

**产出 `ming-eval-report/1`**（设计草案/未实现）：

```json
{
  "schema": "ming-eval-report/1",
  "tool": { "name": "ming", "version": "1.27.1" },
  "tasks": [
    {
      "task_id": "TASK_ID",
      "candidate_sha256": "<64-hex>",
      "status": "ok",
      "effect_violation": false,
      "check": { "exit_code": 0, "errors": 0, "warnings": 0, "error_codes": [] },
      "verdict": {
        "schema": "ming-verdict/1",
        "sha256": "<64-hex>",
        "proof_summary": { "total": 2, "proven": 1, "violated": 0, "unproven": 1, "unknown": 0, "functions": 1, "collected": true }
      },
      "test": { "exit_code": 0, "passed": 3, "failed": 0 },
      "run": { "exit_code": 0, "panic": null },
      "reward": { "task_success": true, "compile_ok": true, "proven_ratio": "1/2" }
    }
  ],
  "summary": { "total": 1, "compile_ok": 1, "test_pass": 1, "task_success": 1, "budget_exhausted": false },
  "exit_code": 0
}
```

- **退出码语义（设计草案）**：`0` = 报告成功写出（候选失败只体现在 `tasks[].status`/`reward`，不是 harness 失败）；`1` = 用法错误 / 任务清单非法 / 报告写失败。候选进程的 `101` panic 与 `check` 的 `1/2` 原样记入字段，不改变 harness 退出码。
- **确定性**：同输入同旗标两次运行报告逐字节相同（不含时间戳/墙钟；`wall_ms`/`token_usage` 只进 manifest）。
- **诚实边界**：这是**进程级配额 + 效果门禁**，不是 OS 级沙箱——不提供网络命名空间、只读挂载或 seccomp；`read_line`/`read_to_end` 阻塞与 RegExp 回溯不受 `--max-ms` 中断（`docs/diagnostics.md:110`）。运行不可信候选时应由外部容器/低权限用户加固（Q5 待裁决）。

### 6.3 外部调用录制/回放（`ming-llm-cassette/1`，设计草案/未实现）

LLM 调用天然非确定；利用既有 `host fn` + `--host` 接缝（`with host, async` + `await`，`docs/quickref.md:132`）把外部调用收敛到宿主端口。注意 **M4024**：方法体/HOF 回调等嵌套 driver 内挂起被禁（`src/diag.js:137`），录制/回放调用须位于普通调用链（直接用 `await host_fn(...)`，不要包进 HOF 回调）。

JSONL 每行一次交换（无凭据、无 header 原文）：

```json
{"schema":"ming-llm-cassette/1","seq":1,"request_hash":"<64-hex>","model_id":"MODEL_ID","model_revision":"MODEL_REVISION","request":{"prompt_sha256":"<64-hex>","temperature":0,"max_tokens":1024},"response":{"text":"RESPONSE_TEXT","text_sha256":"<64-hex>","stop_reason":"end_turn"},"token_usage":{"input":0,"output":0,"total":0,"tokenizer":"TOKENIZER_NAME","source":"provider"}}
```

- **录制**：宿主端口把请求规范化后算 `request_hash`（sha256），写入响应与 usage；**凭据只放环境变量/本地密钥存储，不写入 cassette、manifest 或报告**（脱敏白名单：只允许 `model_id/revision/prompt_sha256/params`）。
- **回放**：离线按 `request_hash` 查表；缺失 → 具名错误 `cassette_miss`（任务 `status: "cassette_miss"`，不静默编造响应）；同 hash 多条取 `seq` 最小并记录告警。
- **边界**：只回放录制，不验证 LLM 输出正确性；录制文件本身可被篡改 → 建议 manifest 记录 `cassette_sha256`，需要更强保证时参考 `ming-proof-verify/1` 的“确定性工件 + 外部复核入口”思路（`scripts/verify-proof.mjs:1-12`）另加签名/哈希链（设计草案，Q7）。

### 6.4 Token/成本计量与预算门禁（设计草案/未实现）

- core **不含 tokenizer**（零第三方依赖 + 词表体积约束，`AGENTS.md` §6.3）：token 数由外部 provider/adapter 返回，manifest 必填 `token_usage.tokenizer` 与 `source ∈ provider|adapter|estimate`；估算值不得伪装为精确值（T1 的“未标注估算”偏差见 `docs/plan.md:1817`）。
- 可选本地 tokenizer 词表另立 ADR（Q4）；在此之前不得在仓库内新增词表文件。
- 预算门禁放在 harness 层：`scripts/eval.mjs --max-tokens N`（设计草案/未实现），累计 `token_usage.total` 超 N 即停止后续任务，报告记 `summary.budget_exhausted: true`，剩余任务 `status: "skipped_budget"`；**不是语言内建、不影响 `ming run/test`**。

### 6.5 基准语料与指标（设计草案/未实现）

- **预注册指标**（引用 T1 口径，`docs/plan.md:1489`；`docs/experiment-design.md` §3）：①首次通过率（一次生成即过验收）②缺陷数（编译/测试失败计，按任务归一）③修复轮次 ④token 消耗 ⑤墙钟。T1 的方法学教训一并继承：天花板效应与 M5 `wall_ms` 未采集、token 为估算（`docs/experiment-report.md:19,80,165,167`；`docs/plan.md:1867`）；不得事后增删指标。
- **任务类目建议**：类型/契约（requires/ensures）、安全污点（`Untrusted`/M3049）、并发（`std.sync`/Join）、修复（给定错误诊断与 `fix` 处方）、证明（Vec 边界义务 proven/violated/unproven）、纯逻辑/数值（对齐既有 `tests/experiment/tasks/` 14 任务）。
- **语料来源**：`tests/experiment/tasks/`（T1 既存，`tests/experiment/README.md`）、`ming bridge extract --from ts|py|rust` 生成 `.mingi` 桩（M3052/M3053，`docs/bridge-protocol.md`）、`tests/fuzz.mjs` 与 `tests/proof_fuzz.mjs` 差分反例。
- **最小规模与许可**：待维护者裁决（Q6）；对外分发前每个任务须标注来源与许可证。

### 6.6 上下文/修复回路工具（只列评估，不改实现）

已有：MCP 七工具（`bin/ming-mcp.js:56`、`docs/mcp.md`）、LSP（`ming lsp`、`docs/agent-protocol.md`）、`fix` 处方（`docs/quickref.md:392`、`src/checker.js:268-269`）、`ming tools patch/edit`、`ming explain`、`ming effects`、`ming api`（24 模块/142 函数）、`skills/ming/SKILL.md`。

建议固化的调用方式（设计草案）：① 每次修复轮 = `check --json`（取 `code/line/hint/fix`）→ 应用 `fix` 或 `tools patch` → 重跑 `check`，轨迹入 cassette/manifest；② `ming effects --json` 作为沙箱前置效果检查；③ Agent 入口优先走 MCP/`skills/ming/SKILL.md` SOP。
缺口（只登记）：无统一结构化补丁协议（`fix` 仅部分诊断发射，`tools patch` 需精确旧串，`tools edit` 需行号）；无 token 预算的上下文裁剪/打包工具；无“评测失败样例 → 回归任务”的标准晋升流程。

---

## 7. A 路线评估（数值栈：仅登记，不立项）

| 缺口 | 现状证据 | 影响 |
|---|---|---|
| f32 真舍入 / bf16 / f16 | `GUIDE.md:1736`：“f32 运算按 f64 精度存储(v0.1 简化)”；`std.math` 全部 f64（`docs/quickref.md:294`；`ming api --json` math 26 函数） | 无法做低精度训练/推理或位精确数值实验 |
| N 维张量 + 算子 / 自动微分 | std 24 模块 142 函数无张量/矩阵/AD（`ming api --json`）；只有一维 `Vec[T]` 与 `Slice[u8]` 只读块内视图（`docs/adr-009-streaming-slice.md:35,88-95`） | 张量算子、反向传播全部缺失 |
| 零拷贝/视图/原地写 | `Slice[u8]` 仅 u8、不可逃逸、仅非 mut Vec 创建（ADR-009 §2.2）；值语义深拷贝 P7（`docs/stability-contract.md:75`） | 大数组赋值/传参/返回复制，视图与原地更新无表达 |
| 线程 / SIMD / GPU | 无共享内存线程（`std.sync.spawn` 为隔离子 VM + wire 深拷贝，`docs/adr-001-concurrency.md:17`）；效果表无 SIMD/GPU 效果（`docs/quickref.md:120`）；`async` 仅协作式挂起（`docs/quickref.md:130-132`） | 无法并行数据面/向量化/加速器执行 |
| 大配额 / mmap / 流式迭代 | `--max-alloc` 默认 268435456（`bin/ming.js:714`）；`read_bytes` 8MB 上限、`read_bytes_range` 单次 ≤8MB、无 mmap（`GUIDE.md:1095,1096,1102`）；`Vec[u8]` 逐字节装箱（`GUIDE.md:1102` 内存注记） | 大模型权重/数据集无法驻留与随机访问 |
| AOT/native 覆盖面 | `ming build --target native` 只接受 C 静态子集，struct/闭包/`Vec[str]`/HOF 具名 C1 拒绝（[`docs/native-target.md`](native-target.md) 头两段） | 数值内循环即便下沉也受子集限制 |

**会触碰的契约**：P7 值语义（零拷贝/原地写与深拷贝冲突）、零第三方依赖（BLAS/张量库）、确定性（并行归约/GPU 非确定与确定性合同冲突）、冻结面（新类型/效果/内置需走稳定性契约与 ADR）、资源记账（M4011 估算口径）。因此**仅登记，不立项**；如要试，只做**独立探针**（① f32 真舍入 ② `Vec[f64]` 只读视图）并走独立 ADR，不预支张量/GPU。
**与性能路线的衔接**：`docs/rattle-followup-eval.md` §5（L58–L102）已裁决——VM 微优化几何平均 ≈1.26x、不可达 10x；数量级路线优先 ① 扩大 wasm/C 资格面 ② `--target native` 静态子集 AOT ③ tree/VM 作为语义 oracle。数值栈应排在 `--target native` 之后，先 wasm/C/native，不预支 GPU。

---

## 8. 里程碑 M0–M3 与验收口径（提案）

共同门槛：不破坏既有 2755 项全绿（`node tests/run.mjs`，新增分节须同步 `PAR_GROUPS`，`AGENTS.md` §5）、零第三方依赖、`node tests/docs_check.mjs` 26/26、`docs_check` 与相关文档同步；每项实现前需维护者批准对应 Q。

| 里程碑 | 交付物 | 验收命令/测试形态 | 不做项 |
|---|---|---|---|
| **M0 设计稿评审**（✅ 已交付，`cf1611d`） | `docs/llm-research.md` | reviewer PASS；相对链接有效；不改代码/测试/版本 | 任何实现 |
| **M1 沙箱/奖励入口最小切片**（✅ 已交付） | `scripts/eval.mjs`（`--task/--suite`；先例 `scripts/verify-proof.mjs`；Q2 裁决不新增 `ming eval`）；`docs/eval-protocol.md`；§155 22 条（组 3） | 已实测：单任务夹具 check/verdict/test/run 四段字段齐全；同输入两次报告逐字节相同；禁用效果候选 `effect_violation` 且不执行；`node tests/run.mjs` 2812 全绿；`docs_check` 26/26 | 不调外部 LLM、不含 tokenizer、不声称 OS 沙箱 |
| **M2 manifest + 录制回放 + token 计量**（✅ 已交付） | `scripts/llm-cassette.mjs`（`createHost`/`check`；`ming-llm-cassette/1`）；`scripts/eval.mjs --manifest-dir/--usage-file/--max-tokens`（`ming-eval-manifest/1`）；§156 23 条 | 已实测：离线回放复现同响应；`cassette_miss` → M4022（exit 101）；cassette/manifest 无密钥样串；除 `wall_ms` 外 manifest 逐字节稳定；token 来源标注 `provider|adapter|estimate`；`skipped_budget` 预算门禁 | 模型服务、密钥管理、本地 tokenizer（Q4：不内置） |
| **M3 基准语料 + 多模型对照报告**（✅ 已交付） | `tests/eval-corpus/`（README + 6 任务：logic/types/contracts/proof/text/repair；`provenance:reference`、`license:MITNC-1.0`）+ `--compare`（`ming-eval-compare/1`）；§157 12 条 | 已实测：参考语料 6/6 `task_success`；类型错误覆盖候选 5/6、`defects_total=1`；指标按 T1 口径（`wall_ms` 记未报告）；报告标注限制 | 不发布“排行榜”承诺、不做训练/微调 |

**落地验证（2026-12-21）**：`node tests/run.mjs --parallel` **2812 通过 / 0 失败**（4 组 exit 0，157 节，§155 22/22、§156 23/23、§157 12/12，墙钟 958.6s）；`node tests/run.mjs --groups` 布局自检 4 组 / 157 节；`node tests/docs_check.mjs` 26/26；`node --check scripts/eval.mjs scripts/llm-cassette.mjs tests/run.mjs`；独立 `review-llm-eval` 首轮 REQUEST_CHANGES（1 BLOCKER + 2 MAJOR + 8 MINOR）→ 已修 → **复核 PASS**（2026-12-21，只读复核）。

---

## 9. 未决问题（Q1–Q7）与架构裁决（2026-12-21）

> 维护者授权“持续完成任务，不要我再次确认”；以下 Q1–Q7 按建议方向由架构裁决并落地（实现见 [`docs/eval-protocol.md`](eval-protocol.md)）。

| # | 问题 | 建议倾向 |
|---|---|---|
| **Q1** | 是否只走 B 路线？A 路线是否单独立 ADR/探针？ | 只走 B；A 仅登记，探针须独立 ADR |
| **Q2** | 沙箱入口：`ming eval` 顶层子命令 vs `scripts/eval.mjs` 独立脚本？ | M1 先脚本（零既有命令改动，先例 `scripts/verify-proof.mjs`）；成熟后再议子命令 |
| **Q3** | LLM 适配器位置与安全边界：仓库内脚本 vs 外部 provider 适配器；密钥如何隔离？ | 适配器放仓库外或独立可选脚本；密钥只走环境变量，永不入库 |
| **Q4** | 是否允许本地 tokenizer/词表（第三方素材 vs 零依赖原则）？ | 不在 core 引入；如需要另立 ADR 并评估体积/许可 |
| **Q5** | 沙箱隔离强度：进程+配额 / 容器 / 两者？ | 两者：harness 负责进程+配额+效果门禁，容器加固由调用方提供 |
| **Q6** | 基准语料来源与许可（T1 语料可否对外发布、新语料许可）？ | 先内部使用并逐任务标来源；对外发布前逐项许可审查 |
| **Q7** | 录制回放是否升格为正式协议（含 hash/签名要求）？ | M2 先作实验性协议（参照 `docs/bridge-protocol.md` 的 MVP 声明），再决定是否冻结 |

**架构裁决（2026-12-21，已按此落地）**：

- **Q1**：只走 B 路线；A 仅登记不立项，探针须独立 ADR。
- **Q2**：先 `scripts/eval.mjs` 独立脚本，不新增 `ming eval` 子命令（不改既有命令）。
- **Q3**：仓库不内置 LLM 适配器、不联网；候选与 usage 由外部提供；密钥不入库（manifest/cassette/报告均不含凭据）。
- **Q4**：不内置 tokenizer/词表；token 由外部 provider/adapter 报数并标 `source`；本地 tokenizer 若要做另立 ADR。
- **Q5**：harness 负责子进程 + 资源配额 + 效果门禁；OS 级/容器加固由调用方提供（协议明示不是 OS 沙箱）。
- **Q6**：语料先内部使用（`tests/eval-corpus/`，逐任务 `provenance: "reference"`、`license: "MITNC-1.0"`）；对外发布前逐项许可审查。
- **Q7**：cassette 以实验性协议 `ming-llm-cassette/1` 交付（无签名/哈希链；manifest 不绑定 cassette 哈希），冻结/签名留待后续。

---

## 10. 明确不做（Non-goals）

- **训练/推理框架**：不做模型训练、微调、推理引擎或权重格式。
- **张量/自动微分/GPU**：不新增张量类型、AD、线程、SIMD、GPU 效果（A 路线仅登记，§7）。
- **模型服务**：不提供模型托管、API 网关、prompt 路由或密钥托管服务。
- **prompt 内容策略**：不规定任务 prompt 的措辞风格、不实现内容审核；prompt 由调用方提供并哈希入 manifest。
- **“排行榜”承诺**：不发布跨模型排名或“更少写错”的既成结论；指标按 T1 预注册口径诚实报告（含反例与局限）。
- **不把检查/证明夸大为证明**：契约覆盖率只统计声明；QF_LIA 只是已采集的 Vec 索引边界义务；`proven` 不消除运行时 M4003；本设计不声称终止性、资源上界、一般功能正确性（`docs/threat-model.md`、`docs/proof-protocol.md:280,419`）。

---

## 11. 参考（仓库文件 / 章节 / 命令）

- **现状与定位**：`AGENTS.md` §1、§3、§6、§10 · `README.md:110,330` · `docs/design.md` · `docs/plan.md:1489,1817,1867`（T1 预注册与结论）· `docs/plan.md:1995`（验证层定位）· `docs/experiment-design.md` §1–§3 · `tests/experiment/README.md` · `tests/experiment/run.mjs:38-39,458-459`
- **裁决/验证协议**：[`docs/verdict.md`](verdict.md) §1、§2、§5、§8、§11、§12 · [`docs/contract-coverage.md`](contract-coverage.md) §1 · [`docs/proof-protocol.md`](proof-protocol.md) §7、§10（§10.2–§10.7）、§11 · [`docs/diagnostics.md`](diagnostics.md):3,109-110 · [`docs/threat-model.md`](threat-model.md) §1–§2 · [`docs/stability-contract.md`](stability-contract.md) P7（:75）· [`docs/adr-009-streaming-slice.md`](adr-009-streaming-slice.md) §2.2 · [`docs/adr-016-moltbook-integration.md`](adr-016-moltbook-integration.md) §2.1 · [`docs/adr-029-async-v1.md`](adr-029-async-v1.md) · [`docs/adr-035-linear-resources.md`](adr-035-linear-resources.md)
- **实现/测试锚点**：`src/verdict.js:22` · `src/contractcoverage.js:15` · `src/diag.js:68,137` · `src/checker.js:268-269` · `bin/ming.js:713-715` · `bin/ming-mcp.js:56` · `scripts/verify-proof.mjs:1-12,37,220` · `tests/run.mjs` §149（36 条）/§151（24 条）/§152（7 条）/§153（10 条）/§154（22 条）· `tests/fuzz.mjs` · `tests/proof_fuzz.mjs` · `tests/mcp_test.mjs`（73 项）· `tests/docs_check.mjs`（26 项断言）
- **指南/参考**：[`docs/quickref.md`](quickref.md) §7（效果）、§16（标准库）、§17（污点）、§18（工具链）、§20（AI 纪律）· `GUIDE.md:1095-1102,1736` · [`docs/native-target.md`](native-target.md) · [`docs/mcp.md`](mcp.md) · [`docs/bridge-protocol.md`](bridge-protocol.md) · [`skills/ming/SKILL.md`](../skills/ming/SKILL.md) · [`docs/rattle-followup-eval.md`](rattle-followup-eval.md) §4–§6
- **命令（现状可核对）**：`node bin/ming.js version` · `node bin/ming.js api --json` · `node bin/ming.js check <f.ming> --verdict [--verdict-out <p>] [--json]` · `node bin/ming.js check <f.ming> --contract-coverage --json` · `node bin/ming.js check <f.ming> --stub <目录>` · `node bin/ming.js test <f.ming> --json --max-steps N --max-alloc 268435456 --max-ms 600000` · `node bin/ming.js run <f.ming> --max-steps N --max-alloc 268435456 --max-ms 600000 [--host 模块.mjs]` · `node bin/ming.js effects <f.ming> --json` · `node bin/ming.js bridge extract --from ts|py|rust <源> --out <目录>` · `node scripts/verify-proof.mjs [--json]` · `node tests/docs_check.mjs`
- **M1–M3 落地（2026-12-21）**：[`docs/eval-protocol.md`](eval-protocol.md)（`ming-eval-task/1`/`ming-eval-report/1`/`ming-eval-manifest/1`/`ming-llm-cassette/1`/`ming-eval-compare/1`）· `scripts/eval.mjs` · `scripts/llm-cassette.mjs` · `tests/eval-corpus/`（README + 6 任务）· `tests/run.mjs` §155（22 条）/§156（23 条）/§157（12 条）· `tests/run.mjs` 总 2812 项 / §1–§157
- **原设计草案项（现状）**：`scripts/eval.mjs` 已交付 · `scripts/llm-cassette.mjs` 已交付 · `tests/eval-corpus/` 已交付 · `ming eval` 顶层子命令未做（Q2 裁决先脚本）
