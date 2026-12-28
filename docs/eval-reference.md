# 参考评测报告（P3-C）——`docs/eval-reference-report.json`

> **状态**：**参考语料确定性自检快照（v1.27.2）**——由 `scripts/eval-reference.mjs` 对 `tests/eval-corpus/tasks` 的 **6 个参考任务**调用既有 `scripts/eval.mjs` 生成并校验。报告 schema 为 `ming-eval-report/1`（协议见 [`docs/eval-protocol.md`](eval-protocol.md) §4）。
>
> **诚实边界**：本报告使用语料自带的**原创参考候选**（`provenance: "reference"`，非模型生成），**没有调用任何外部 LLM/模型/agent**；它不是排行榜、不构成模型效果结论或 RL 效果承诺。**真实外部模型/agent 评测与 R-21 第三方采用均未在本仓库执行，也不得用本报告冒充**。外部运行 playbook 见 [`docs/eval-protocol.md`](eval-protocol.md) §11。

---

## 1. 工件与生成命令

| 项 | 值 |
|---|---|
| 工件路径 | `docs/eval-reference-report.json` |
| schema | `ming-eval-report/1` |
| 生成器 | `scripts/eval-reference.mjs`（零第三方依赖、离线；只调用既有 `scripts/eval.mjs`） |
| 生成命令 | `node scripts/eval-reference.mjs --out docs/eval-reference-report.json`（或加 `--json` 同时把报告打到 stdout） |
| 报告字节 sha256 | `6062346ed98ce0d649686985410bd045f64b522f5745745d4c4be44efb8c2326`（v1.27.2 快照；7409 字节） |
| 任务数 / `task_success` | `6 / 6` |
| 工具版本（`tool.version`） | `1.27.2`（取自 `package.json`，随版本变化） |
| 外部模型调用 | **无**（参考语料自检；不联网、不读凭据、不内置 tokenizer） |
| 独立测试 | `node tests/eval_reference_test.mjs`（47 断言；离线，临时目录自动清理；含**不同 checkout 路径**复制复现回归） |

生成器行为：

1. 预检套件目录：缺失/不是目录/无任务/`task.json` 坏 JSON 或非法 schema/候选文件缺失/任务集不是固定的 6 个参考 task_id → 具名错误 exit 1（不写半成品、不运行 `eval.mjs`）。
2. 调用 `node scripts/eval.mjs --suite <绝对套件路径> --json` **两次**，断言两次 stdout 报告字节完全相同；否则报「非确定性」exit 1。`scripts/eval.mjs` 调用 `ming check --verdict` 时按展示路径口径（仓库内候选相对仓库根 POSIX 路径，仓外候选绝对 POSIX 路径；协议 §2.1）传入，因此裁决工件的 `inputs/files/module/obligations.file` 对仓库内参考语料不含 checkout 绝对路径，`verdict.sha256` 与报告字节在不同 checkout 路径/OS 下相同。
3. 校验 `ming-eval-report/1`：顶层键序 `schema,tool,tasks,summary,exit_code`；任务键序固定；无 `wall_ms`/CR；`tool` 与 `package.json` 一致；6 个任务全部 `status:"ok"`、`effect_violation:false`、`reward.task_success:true`、`compile_ok:true`、`check` 0 错 0 警告、`verdict` `ming-verdict/1` 无错误/无违例、`test` 全过且 `passed>=1`、`run` exit 0 无 panic、`token_usage:null`；`proof_vec_sum` 为 `proven_ratio:"1/1"`（`proof_summary:{total:1,proven:1,violated:0,unproven:0,unknown:0,functions:1,collected:true}`），其余为 `"0/0"`；`summary` 字段逐项等于参考期望。
4. 校验通过后才原子写出 `--out`（同目录临时文件 + rename）；`--json` 的 stdout 与 `--out` 文件逐字节相同；人读 stdout 为固定单行 `eval-reference: ok report_sha256=<64hex> task_success=6/6`（不含路径/时间）。
5. 错误走 stderr，单行 `eval-reference: <消息>`，exit 1；`--help` exit 0。

CLI：

```bash
node scripts/eval-reference.mjs [--out <report.json>] [--json] [--suite <dir>] [--help]
```

- `--out <path>`：原子写报告；父目录须已存在（同 `scripts/eval.mjs`），目标是目录/父目录不可用 → exit 1。
- `--json`：stdout 输出报告 JSON（2 空格缩进 + LF + 尾换行）。
- `--suite <dir>`：覆盖套件目录（默认 `tests/eval-corpus/tasks`）；参考任务集必须完整，供夹具/负例验证与分叉仓库复核，不会放宽 6 任务期望。
- `--help`：帮助并 exit 0。

## 2. v1.27.2 快照指标

`summary`（与工件逐字段一致）：

```json
{
  "total": 6,
  "compile_ok": 6,
  "test_pass": 6,
  "effect_violations": 0,
  "missing_candidates": 0,
  "skipped_budget": 0,
  "task_success": 6,
  "budget_exhausted": false
}
```

`exit_code: 0`。逐任务（按 `task_id` 字节序）：

| task_id | category | candidate_sha256 | test（passed/failed） | reward.proven_ratio |
|---|---|---|---|---|
| `contracts_clamp` | `contracts` | `b1fd5c025edf3c128107957ef3beff63f1ab1bc4c4630c771dc808453700af47` | 1 / 0 | `0/0` |
| `logic_add_pair` | `logic` | `3dea79da0706643a210f52ec068ab47c11d76b225bec44acad2c6cf96729871b` | 2 / 0 | `0/0` |
| `proof_vec_sum` | `proof` | `d0751868e5696f55fb3105fff35a936f797a3b84d8dffacb921194f928c5e921` | 1 / 0 | `1/1` |
| `repair_test_fix` | `repair` | `a04459c37a833e5a7c280ec59076c08b248d79d320fa3cac1fc95b3f9db40093` | 2 / 0 | `0/0` |
| `text_join_words` | `text` | `451c46970f3c285751628583d87c280c09136ff73c62cd3504ea33381760544e` | 2 / 0 | `0/0` |
| `types_enum_shape` | `types` | `efe0d9b74f4067bbc6cce6c9900c1671f3bea52baed20cd0a8c769bc93d04089` | 2 / 0 | `0/0` |

- 所有任务 `status:"ok"`、`effect_violation:false`、`check.exit_code:0`（0 错误/0 警告/空 `error_codes`）、`verdict.schema:"ming-verdict/1"`、`verdict.exit_code:0`、`run:{exit_code:0,panic:null}`、`token_usage:null`、`round:1`、`reward.task_success:true`、`reward.compile_ok:true`。
- `proof_vec_sum` 的 `1/1` 仅指**已采集的 QF_LIA `Vec` 索引边界义务**（范围 for 循环），**不**证明终止性/一般功能正确性，也**不**消除运行时 M4003 检查（见 [`docs/verdict.md`](verdict.md)、[`docs/proof-protocol.md`](proof-protocol.md)）。
- 报告不含 `wall_ms`、时间戳、主机名、绝对路径或凭据；只含 schema/tool/计数器/诊断计数/哈希。

## 3. 确定性口径与刷新规则

- **报告确定性**：同输入、同候选、同旗标两次运行，`scripts/eval.mjs --json` 报告逐字节相同（协议 §4）；本生成器自身再跑两次并断言逐字节一致。`scripts/eval.mjs` 的 verdict 工件 sha256 也是确定性的：`scripts/eval.mjs` 以展示路径（仓库内相对仓库根 POSIX、仓外绝对 POSIX；协议 §2.1）调用 `ming check --verdict`，参考语料位于仓库内，故裁决工件只含相对路径、不含 checkout 绝对路径/时间；报告仅含其 `verdict.sha256` 与计数/哈希，不含任何路径。独立测试还会把 `scripts/`、`bin/`、`src/`、`package.json` 与 `tests/eval-corpus/tasks/` 复制到**另一个临时 checkout 路径**并在该目录/cwd 重跑生成器，断言输出与已提交工件逐字节/sha256 相同（防绝对路径依赖回归；无法在单平台模拟其他 OS，但仓库内路径已统一为 POSIX `/` 相对路径）。
- **manifest 不在本报告内**：`scripts/eval-reference.mjs` 不写 `--manifest-dir`；manifest 的 `wall_ms` 是观测值、跨机不可比（协议 §5），因此不纳入确定性快照。
- **快照而非永久黄金**：`tool.version` 随 `package.json` 版本变化；语料候选、verdict 工件或工具行为变化也会改变报告字节。**任何版本/语料/相关工具变更后**，重新生成并提交快照：
  ```bash
  node scripts/eval-reference.mjs --out docs/eval-reference-report.json
  node tests/eval_reference_test.mjs
  ```
  独立测试会把「生成器输出」与「已提交工件」逐字节/逐 sha256 比对；未刷新时测试失败，失败详情会打印重生提示命令（`若版本/语料/相关工具行为已变化，请重生快照并同步文档/常量: node scripts/eval-reference.mjs --out docs/eval-reference-report.json`）。这是有意的防漂移门禁，不是跨版本黄金。同时更新文档 §1 的 sha256/字节数/版本与 §2 指标。
- **有意改参考语料/期望时还须同步常量**：若变更参考语料的 task_id 集合、`summary` 期望、逐任务 `test.passed`/`proven_ratio` 或 `proof_vec_sum` 的 proof 期望，除重生快照与更新文档外，还必须同步更新 `scripts/eval-reference.mjs` 顶部硬编码常量（`EXPECTED_TASK_IDS`、`EXPECTED_SUMMARY`、`EXPECTED_PROVEN_RATIO` 等）以及 `tests/eval_reference_test.mjs` 顶部对应常量（`EXPECTED_IDS`、`EXPECTED_TEST_PASSED`、`EXPECTED_PROVEN_RATIO`、`EXPECTED_SUMMARY`）；否则生成器校验/独立测试会按旧参考期望报错（具名列出不符项）。
- **错误/负例**：套件目录缺失、路径非目录、空套件、`task.json` 坏 JSON/错 schema、候选文件缺失、任务集不符（缺/多 task_id）、`--out` 父目录缺失/目标是目录、未知/重复/缺值旗标 → 全部 exit 1，stderr 单行 `eval-reference: …`，不写半成品报告。

## 4. 消费与对比

```bash
# 对照参考报告与外部/其他报告（只聚合预注册指标；不是显著性/排行榜）
node scripts/eval.mjs --compare docs/eval-reference-report.json <other-report.json> --json
```

- `--compare` 输出 `ming-eval-compare/1`：`report_sha256` 为报告文件字节 sha256（可直接核对上面的快照哈希）、`first_pass_rate`/`task_success`/`defects_total`/`repair_rounds_mean`/`tokens_total`/`proven`；`wall_ms` 记为未报告。
- 参考报告的 `tokens_total` 为 `null`（参考候选无外部 usage）；外部模型报告按 `--usage-file` 如实标注 `source: provider|adapter|estimate` 与 `tokenizer`（协议 §6.1）。
- 对比报告的 `notes` 是协议固定文案（强调语料/参考样例不是排行榜）；外部运行发布时须自行如实写明模型/agent 标识、版本/修订、运行日期与配置，不得把参考报告伪造成外部模型结果。

## 5. 与外部 agent 运行的关系（不伪造）

- 本文件与 `docs/eval-reference-report.json` **只**证明：既有评测 harness 在全新环境/不同 checkout 路径中对 6 个参考任务可确定性重放并产出合法 `ming-eval-report/1` 报告（参考候选 6/6 通过），且生成器会拒绝缺失/损坏语料与非确定性。独立测试的跨路径副本复现验证了本次修复：`verdict.sha256` 不再依赖仓库绝对路径（此前含 checkout 绝对路径导致不同路径/Ubuntu CI 哈希不同；现已由 `scripts/eval.mjs` 以仓库根相对 POSIX 展示路径调用 verdict 消除）。
- **未做且不能由本仓库单方宣称的**：真实外部模型/agent 评测运行、外部模型效果/奖励结论、R-21 第三方仓库采用/案例、完整英文文档翻译。真实模型评测由维护者/外部运行者按 [`docs/eval-protocol.md`](eval-protocol.md) §11 的 playbook 在仓库外获取候选与 usage 后执行；密钥只放运行者环境变量，不入库。
- 可复现性承诺仅覆盖 harness/报告/协议；候选生成由外部 agent 负责，`scripts/eval.mjs` 与 `scripts/eval-reference.mjs` 不调用外部 LLM、不联网、不内置 tokenizer。
