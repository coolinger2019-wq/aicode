# 评测/奖励协议（实验性 v1）——`ming-eval-task/1` · `ming-eval-report/1` · `ming-eval-manifest/1` · `ming-llm-cassette/1`

> **状态**：**实验性协议 v1（已实现最小切片 M1–M3）**——`scripts/eval.mjs`（评测/沙箱奖励入口 + 对比）与 `scripts/llm-cassette.mjs`（外部 LLM 调用录制/回放）为独立零依赖脚本；不改语言语义、诊断码、既有命令、测试计数口径之外的代码。设计稿见 [`docs/llm-research.md`](llm-research.md)（架构裁决 Q1–Q7 见其 §9）。
> **参考报告与外部运行**：仓库提交的确定性参考报告见 [`docs/eval-reference.md`](eval-reference.md) / `docs/eval-reference-report.json`（`scripts/eval-reference.mjs` 对 6 个参考任务自检，**不是外部模型评测**）；真实外部 agent/模型运行 playbook 见 §11。
> **不是 OS 沙箱**：harness 只做「子进程隔离 + 资源配额（`--max-steps/--max-alloc/--max-ms`）+ 效果门禁（`ming effects --json`）」；不提供网络命名空间、只读挂载、seccomp 或用户切换。运行不可信候选须由调用方另加容器/低权限用户加固。
> **不调外部 LLM**：harness 只消费已落盘的候选文件与外部提供的 usage JSON；仓库内不内置 LLM 适配器、不联网、不存密钥；**不内置 tokenizer/词表**（`source` 必须如实标注 `provider|adapter|estimate`）。
> **不把检查/证明夸大为证明**：`check`/`verdict`/`proof_summary` 只是既有工件的记录；`proven` 仅表示已采集的 QF_LIA Vec 索引边界义务，不消除运行时 M4003，不证明终止性/一般功能正确性/资源上界（见 [`docs/verdict.md`](verdict.md)、[`docs/proof-protocol.md`](proof-protocol.md) §7/§10）。

---

## 1. 工件族与入口

| 工件 | schema | 产出 | 说明 |
|---|---|---|---|
| 任务清单（输入） | `ming-eval-task/1` | 人工/语料提供 | 单任务规格：prompt、候选文件、阶段、期望、策略、限额 |
| 评测报告 | `ming-eval-report/1` | `scripts/eval.mjs --json` / `--out` | 确定性；无墙钟/时间戳；逐任务字段 + 汇总 |
| 实验 manifest | `ming-eval-manifest/1` | `scripts/eval.mjs --manifest-dir <dir>` | 每次评估的身份与观测值；含 `wall_ms`/`token_usage`（仅 manifest 记录墙钟） |
| 对比报告 | `ming-eval-compare/1` | `scripts/eval.mjs --compare` | 多份报告聚合 T1 预注册指标（`wall_ms` 记为未报告） |
| 录制/回放 | `ming-llm-cassette/1` | `scripts/llm-cassette.mjs` 的 `createHost()`；CLI `check` | 经既有 `host fn`/`--host` 接缝录制/回放外部 LLM 调用（JSONL） |
| 录制校验 | `ming-llm-cassette-check/1` | `node scripts/llm-cassette.mjs check <file.jsonl> [--json]` | 逐行 schema/哈希/序号校验 |
| 参考报告（快照） | `ming-eval-report/1` | `scripts/eval-reference.mjs --out docs/eval-reference-report.json` | 6 个参考任务的确定性自检快照；非外部模型评测（[docs/eval-reference.md](eval-reference.md)） |

**CLI（`scripts/eval.mjs`，cwd = 仓库根，由脚本位置推导）**：

```bash
node scripts/eval.mjs --task <task.json|任务目录> [--candidate <file.ming>] [options]
node scripts/eval.mjs --suite <目录> [--candidates <目录>] [options]
node scripts/eval.mjs --compare <report1.json> <report2.json> [...] [--out <cmp.json>] [--json]
node scripts/eval.mjs --help

options:
  --out <report.json>      原子写报告（临时文件 + rename）
  --manifest-dir <dir>     为每个已评估候选写 <task_id>.json（manifest）
  --model-id <ID>          模型标识（默认 "unspecified"；只入 manifest，不入报告）
  --model-revision <REV>   模型版本（默认 "unspecified"；只入 manifest）
  --round <N>              修复轮次标记（正整数，默认取 task.round ?? 1；写入报告 tasks[].round 与 manifest/对比）
  --usage-file <file.json> 外部 token usage（见 §6）
  --max-tokens <N>         harness 层预算门禁（见 §6）
  --json                   stdout 输出确定性 JSON（报告或对比）
```

- **`--task`**：`task.json` 路径或其所在目录；`--candidate` 仅与 `--task` 同用（显式给出时必须存在，否则 exit 1）。
- **`--suite`**：发现 `<目录>/*/task.json`（仅直接子目录），按 `task_id` 字节序排序；`task_id` 重复 → 用法错误。`--candidates <目录>`：候选取 `<目录>/<task_id>.ming`，缺失 → 该任务 `status: "missing_candidate"`（不视为 harness 失败）；未给 `--candidates` 时用任务自带的 `task.candidate`（缺失 → exit 1）。
- **`--compare`**：读取 1 份或多份 `ming-eval-report/1`；不能与 `--task/--suite/--candidates/--manifest-dir/--usage-file/--max-tokens/--model-*/--round` 混用。
- **退出码**：`0` = 报告/对比已成功产生（候选失败只体现在任务字段，不影响 harness）；`1` = 用法错误、任务清单非法、候选（显式）缺失、usage 文件非法、效果扫描失败（fail-closed，见 §2.4/§4）、报告/对比写出失败、对比输入非法。错误走 stderr（`eval: <消息>`）；非法时**不写半成品报告/不残留本次 manifest/不评估后续任务**（先全量校验再执行；全部任务评估成功后才统一写 `--out` 与 manifests，任一写出失败清理本次已写文件）。
- **`--json`**：stdout 只输出一份 JSON（2 空格缩进 + 换行）；未给 `--json` 时输出确定性人读行（不含时间）。`--out` 给出时文件内容与 `--json` 的 stdout 逐字节相同。
- **原子写**：同目录临时文件写完再 `renameSync`；失败清理临时文件。

---

## 2. 公共确定性规则

1. **无时间戳、无随机、无主机名/用户名/绝对临时路径**（输入路径相对仓库根为 POSIX `/` 相对路径；仓库外的绝对路径原样 POSIX 化——同一输入路径下两次运行逐字节相同）。
2. **JSON 固定键序**（字段表顺序）、2 空格缩进、UTF-8 LF、文件末尾单个换行；`sha256` 为 64 位小写十六进制。
3. **sha256 口径**：`sha256hex(x)` = 对 UTF-8 字节串（字符串）或原始字节（文件）做 SHA-256 的小写 hex。
4. **退出码/panic/看门狗口径**：子进程退出码原样记录；**所有子进程（effects/check/verdict/test/run）的看门狗超时统一为 `limits.max_ms + 30000`ms**（无固定下限或特判）。超时/子进程异常时，`runMing` 以 `status: 124`、`abnormal: true` 返回（stdout 保留已捕获部分）；各阶段记录口径：`effects` 超时 → 效果扫描失败 → harness 错误 exit 1（见 §4）；`check` 超时 → `check.exit_code = 124`（stdout 可解析时仍按其诊断统计，通常不可解析 → `errors: 0, warnings: 0, error_codes: []`）；`verdict` 超时 → `verdict.exit_code = 124`（`schema`/`summary`/`proof_summary` 从可解析 stdout 取值否则 `null`，`sha256` 取可读的 `--verdict-out` 文件否则 `null`）；`test` 超时 → `test.exit_code = 124`（stdout 可解析时按解析值，通常 `passed: 0, failed: 0`）；`run` 超时 → `run = {exit_code: 124, panic: null}`（stdout 仍按原样用于 `expect.stdout` 比较）。`panic` 仅当 `run.exit_code === 101` 时取 stderr 首个 `/\b(M\d{4})\[/` 匹配的码（如 `M4004`），否则为 `null`。
5. **轮次/模型元数据**：`round` 写入报告每任务 `tasks[].round` 以及 manifest/对比；`model`（`--model-id`/`--model-revision`）只入 manifest，报告不记录模型名（对比靠报告 label/文件名）。
6. **`scripts/eval.mjs` 调用的既有命令**（均以仓库根为 cwd、`node <ROOT>/bin/ming.js` 调用；effects/check/test/run 以 `path.resolve` 绝对路径传入；**verdict 以展示路径传入**——仓库内候选为相对仓库根 POSIX 路径、仓外候选为绝对 POSIX 路径，与 §2.1 的 `displayInputPath`/manifest `inputs[].path` 口径一致，使裁决工件不嵌入 checkout 绝对路径、`verdict.sha256` 跨路径/OS 可复现；直接调用 `ming check` 的 CLI 语义不变）：

| 步骤 | 命令 | 用途 |
|---|---|---|
| 效果扫描 | `effects <candidate> --json` | 禁用效果命中 → `effect_violation`；失败（exit≠0 / 超时 / 坏 JSON / `ok!==true` / `functions` 非数组）→ harness 错误 exit 1（fail-closed） |
| 编译/类型 | `check <candidate> --json --no-cache` | `check{exit_code,errors,warnings,error_codes}` |
| 裁决工件 | `check <candidate> --verdict --verdict-out <tmp> --no-cache --json` | `verdict{schema,sha256,exit_code,summary,proof_summary}`（读 `<tmp>` 字节算 sha256） |
| 测试 | `test <candidate> --json --max-steps <N> --max-alloc <N> --max-ms <N>` | `test{exit_code,passed,failed}` |
| 运行 | `run <candidate> --max-steps <N> --max-alloc <N> --max-ms <N>` | `run{exit_code,panic}`；stdout 仅用于 `expect.stdout` 比较，不入报告 |

### 2.1 路径记录口径

- 报告/对比 manifest 中不出现命令行绝对路径；
- **manifest `inputs[].path`**：输入文件相对仓库根（POSIX `/`）；若在仓库根外，用绝对路径 POSIX 化（`C:/...`）；
- **verdict 展示路径**（`scripts/eval.mjs` 调用 `ming check --verdict` 的候选参数）：与 `manifest inputs[].path` 同口径——仓库内候选用相对仓库根 POSIX 路径（如 `tests/eval-corpus/tasks/<id>/candidate.ming`），仓外候选用绝对 POSIX 路径。`ming check` 原样把 CLI 参数写入裁决工件 `inputs`/`files` 及非目录模式 `diagnostics.file`/`obligations.file`/`assumptions.*.file`（`module` 本来就是相对 cwd 归一 POSIX）；因此仓库内参考语料的裁决工件/`verdict.sha256`/报告不依赖 checkout 绝对路径，跨 checkout 路径/OS 逐字节可复现；仓外候选在同一输入路径下确定（对外分享时自行归一）。直接调用 `ming check` 的行为不变（仍是命令行参数原样）；
- **`--usage-file` 的 `tasks` 键**为 `task_id`，不是路径。
- **仓外输入（如临时夹具）**在 manifest `inputs[].path` 记绝对 POSIX 路径；报告/对比不含路径，对外分享 manifest 前自行归一。

---

## 3. 任务清单 `ming-eval-task/1`

任务目录建议：`<task_dir>/task.json` + `<task_dir>/candidate.ming`（或 `task.candidate` 指定）。**严格键集**：未知顶层键/`expect`/`policy`/`limits` 子键 → 任务清单非法（exit 1）。

| 字段 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `schema` | string | 是 | — | 恒为 `"ming-eval-task/1"` |
| `task_id` | string | 是 | — | `[A-Za-z0-9][A-Za-z0-9_.-]*`；套件内唯一 |
| `title` | string | 否 | — | 人读标题（不入报告） |
| `category` | string | 否 | — | 类目（如 `logic`/`types`/`contracts`/`proof`/`text`/`repair`）；原样进报告 `tasks[].category`（缺省 `null`） |
| `prompt` | string | 是 | — | 非空；`prompt_sha256` 入 manifest；**不进**报告 |
| `candidate` | string | 否 | `"candidate.ming"` | 相对任务目录的候选文件；禁止绝对路径/`..` 段/盘符 |
| `stages` | string[] | 否 | `["verdict","test","run"]` | 子集，唯一，规范化顺序 `verdict,test,run`；`check` 与效果扫描恒执行、不可关 |
| `expect` | object | 否 | 见下 | 任务成功判据（`reward.task_success`） |
| `expect.compile_ok` | bool | 否 | `true` | `check.exit_code === 0` 必须等于该值 |
| `expect.test_pass` | bool | 否 | `true` | 仅当 `test` 阶段实际执行时生效：`test.exit_code === 0 && test.failed === 0 && test.passed >= 1` 必须等于该值。无 `test` 块时实测 `exit_code=0, passed=0, failed=0` → 实际值 `false`（默认 `expect.test_pass:true` → `task_success:false`；显式 `expect.test_pass:false` 时该条件成立） |
| `expect.run_exit` | int\|null | 否 | `0` | 仅当 `run` 阶段实际执行时生效：`run.exit_code === 该值`；`null` = 不检查 |
| `expect.stdout` | string\|null | 否 | `null` | 仅当 `run` 阶段实际执行时生效：`run` 的 stdout 必须逐字节等于该串；`null` = 不检查 |
| `policy` | object | 否 | `{}` | 只允许键 `forbid_effects` |
| `policy.forbid_effects` | string[] | 否 | `["ffi","unsafe","asm","eval","sync","host","proc","env","fs","net"]` | 仅当效果扫描成功（exit 0、合法 JSON 对象、`ok===true`、`functions` 为数组）才与 `functions[].effects` 求交集，非空 → `effect_violation`（不执行任何后续阶段）；扫描失败 → harness 错误 exit 1（fail-closed，见 §4） |
| `limits` | object | 否 | `{}` | 只允许键 `max_steps`/`max_alloc`/`max_ms` |
| `limits.max_steps` | int ≥1 | 否 | `10000000` | 传给 `test`/`run` 的 `--max-steps`（注意 `--max-steps` 缺省无上限，harness 必须显式给有限值） |
| `limits.max_alloc` | int ≥1 | 否 | `268435456` | 传给 `test`/`run` 的 `--max-alloc` |
| `limits.max_ms` | int ≥1 | 否 | `600000` | 传给 `test`/`run` 的 `--max-ms` |
| `provenance` | string | 否 | `"unspecified"` | 语料来源标注（入 manifest `inputs[].provenance`；语料库要求逐任务填写） |
| `license` | string | 否 | `"unspecified"` | 语料许可标注（仅语料库清单使用；不入报告/manifest） |
| `round` | int ≥1 | 否 | `1` | 默认轮次（CLI `--round` 优先） |

`expect` 缺省 `{}` 等价 `{compile_ok:true, test_pass:true, run_exit:0, stdout:null}`。

**`task_success` 判定**（全部按字面量/整数比较，无浮点）：

1. `effect_violation === true` → `false`。
2. `compile_ok_actual = (check.exit_code === 0)`；若 `compile_ok_actual !== expect.compile_ok` → `false`（编译失败时后续阶段不执行，仅此判据）。
3. 编译通过时：`test` 阶段执行过 → `(test.exit_code === 0 && test.failed === 0 && test.passed >= 1) === expect.test_pass`（无 `test` 块时实际值 `false`）；`run` 阶段执行过 → `expect.run_exit === null || run.exit_code === expect.run_exit`，且 `expect.stdout === null || run.stdout === expect.stdout`（stdout 逐字节比较，含尾换行）。

---

## 4. 评测报告 `ming-eval-report/1`

```json
{
  "schema": "ming-eval-report/1",
  "tool": { "name": "ming", "version": "1.27.1" },
  "tasks": [
    {
      "task_id": "logic_add_pair",
      "category": "logic",
      "round": 1,
      "candidate_sha256": "<64-hex>",
      "status": "ok",
      "effect_violation": false,
      "check": { "exit_code": 0, "errors": 0, "warnings": 0, "error_codes": [] },
      "verdict": {
        "schema": "ming-verdict/1",
        "sha256": "<64-hex>",
        "exit_code": 0,
        "summary": { "files": 1, "diagnostics": 0, "errors": 0, "warnings": 0 },
        "proof_summary": { "total": 0, "proven": 0, "violated": 0, "unproven": 0, "unknown": 0, "functions": 0, "collected": true }
      },
      "test": { "exit_code": 0, "passed": 2, "failed": 0 },
      "run": { "exit_code": 0, "panic": null },
      "token_usage": null,
      "reward": { "task_success": true, "compile_ok": true, "proven_ratio": "0/0" }
    }
  ],
  "summary": { "total": 1, "compile_ok": 1, "test_pass": 1, "effect_violations": 0, "missing_candidates": 0, "skipped_budget": 0, "task_success": 1, "budget_exhausted": false },
  "exit_code": 0
}
```

字段规则：

| 字段 | 说明 |
|---|---|
| `tool` | `{name:"ming", version:<package.json version>}`（键序固定） |
| `tasks[]` 固定键序 | `task_id, category, round, candidate_sha256, status, effect_violation, check, verdict, test, run, token_usage, reward` |
| `status` | `ok`（已评估）\| `effect_violation` \| `missing_candidate`（仅 `--candidates` 缺文件）\| `skipped_budget`（预算耗尽后的剩余任务） |
| `candidate_sha256` | 候选文件字节 sha256（`missing_candidate`/`skipped_budget` 为 `null`） |
| `effect_violation` | bool；`status==="effect_violation"` 时为 `true` |
| `check` | `{exit_code, errors, warnings, error_codes}`；`errors` = `severity==="error"` 诊断数、`warnings` = `severity==="warning"` 数、`error_codes` = error 诊断码去重升序；未执行 → `null` |
| `verdict` | `{schema, sha256, exit_code, summary, proof_summary}`；`sha256` = `--verdict-out` 文件字节 sha256（`eval.mjs` 以 §2.1 展示路径调用 verdict，仓内候选不含 checkout 绝对路径，跨路径/OS 可复现）；未执行 → `null` |
| `test` | `{exit_code, passed, failed}`；未执行 → `null` |
| `run` | `{exit_code, panic}`；未执行 → `null` |
| `token_usage` | `{input, output, total, tokenizer, source}` 或 `null`（按 `--usage-file` 取值；`missing_candidate`/`skipped_budget` 记 `null`） |
| `reward` | `{task_success, compile_ok, proven_ratio}`；`proven_ratio` = `"<proven>/<total>"`（`verdict===null` 时为 `null`）；`skipped_budget`/`missing_candidate` → `null` |
| `summary` | `total`（全部任务数）、`compile_ok`（`check.exit_code===0` 数）、`test_pass`（`test.exit_code===0 && test.failed===0 && test.passed>=1` 数）、`effect_violations`、`missing_candidates`、`skipped_budget`、`task_success`（`reward.task_success===true` 数）、`budget_exhausted`（bool） |
| `exit_code` | 恒 `0`（见 §1 退出码） |

**执行流程（每任务，按序）**：

1. 读入/校验任务（已先全量校验）；解析候选路径（`--candidate`/`--candidates`/`task.candidate`）；`missing_candidate` 直接记条目并继续（不写 manifest）。
2. 效果扫描（fail-closed）：凡 `effects` 子进程 `abnormal`（超时/异常）、`exit_code !== 0`、stdout 不是合法 JSON 对象、`ok !== true`、或 `functions` 不是数组 → 抛 harness 错误（stderr 单行 `eval: 效果扫描失败（<candidate>: <原因>）`，exit 1），不执行 check/verdict/test/run、不写 `--out`、不写本次任何 manifest（全部任务评估成功后才统一写出）。仅当扫描成功时：命中禁用效果 → `status: "effect_violation"`，`effect_violation: true`，`check/verdict/test/run/reward = null`（不执行 check/test/run；`candidate_sha256`/`token_usage` 照记；写 manifest：`verdict: null`）。
3. `check`（`--no-cache`）→ 若 `exit_code !== 0`：`status: "ok"`，`verdict/test/run = null`，`reward = {task_success: <按 §3 判定>, compile_ok:false, proven_ratio:null}`。
4. 编译通过：按 `stages` 顺序执行 `verdict` → `test` → `run`；任何一项的 `exit_code` 都原样记录，不中止后续阶段；`reward` 按 §3 判定。
5. 预算门禁（§6）在任务评估完成后检查：若 `--max-tokens N` 给出且累计 `token_usage.total` 之和 `> N` → 剩余任务记 `status: "skipped_budget"`（`candidate_sha256` 等为 `null`、`reward: null`、不写 manifest），`summary.budget_exhausted: true`。
6. 报告只写 `status != "skipped_budget" && status != "missing_candidate"` 才可能为 `ok`/`effect_violation`；所有任务条目顺序 = 套件排序/命令行顺序。
7. **产物写出与失败清理**：全部任务评估完成后统一写出——先将报告 `atomicWrite(--out)`（若给出），再创建 `--manifest-dir` 并逐个 `atomicWrite(<task_id>.json)`。任一 manifest 创建/写入失败 → 删除本次已写的 manifest 文件及已写的 `--out`，错误走 stderr 单行 `eval: …`、exit 1。`--out` 父目录不存在/不可用等预检失败在任何评估/manifest 目录创建之前即 exit 1（§1 退出码）。

**确定性验收**：同输入、同候选、同旗标两次运行，报告 JSON 逐字节相同（无 `wall_ms`/时间戳）。

---

## 5. 实验 manifest `ming-eval-manifest/1`

每个被评估候选（`ok` 或 `effect_violation`）一份，写 `<manifest-dir>/<task_id>.json`；**键序固定**：

```json
{
  "schema": "ming-eval-manifest/1",
  "task_id": "logic_add_pair",
  "model": { "id": "unspecified", "revision": "unspecified" },
  "round": 1,
  "prompt_sha256": "<64-hex>",
  "candidate_sha256": "<64-hex>",
  "ming_version": "1.27.1",
  "node_version": "v24.11.0",
  "flags": ["--max-steps", "10000000", "--max-alloc", "268435456", "--max-ms", "600000"],
  "seed": 0,
  "inputs": [
    { "path": "tests/eval-corpus/tasks/logic_add_pair/task.json", "sha256": "<64-hex>", "provenance": "reference" },
    { "path": "tests/eval-corpus/tasks/logic_add_pair/candidate.ming", "sha256": "<64-hex>", "provenance": "reference" }
  ],
  "verdict": {
    "schema": "ming-verdict/1",
    "sha256": "<64-hex>",
    "exit_code": 0,
    "summary": { "files": 1, "diagnostics": 0, "errors": 0, "warnings": 0 },
    "proof_summary": { "total": 0, "proven": 0, "violated": 0, "unproven": 0, "unknown": 0, "functions": 0, "collected": true }
  },
  "token_usage": null,
  "wall_ms": 0
}
```

| 字段 | 说明 |
|---|---|
| `model` | `{id, revision}` 来自 `--model-id`/`--model-revision`（缺省 `"unspecified"`）；不存凭据 |
| `round` | 有效轮次（`--round` 优先，否则 `task.round ?? 1`） |
| `prompt_sha256` | `sha256hex(task.prompt)`（UTF-8） |
| `candidate_sha256` | 候选文件字节 sha256 |
| `ming_version` / `node_version` | 仓库根 `package.json` 的 `version`；`process.version` |
| `flags` | 该任务有效资源旗标规范序：`["--max-steps", "<n>", "--max-alloc", "<n>", "--max-ms", "<n>"]` |
| `seed` | 恒 `0`（本 harness 不用随机） |
| `inputs` | 固定顺序 `[task.json, 候选文件]`；`path` 按 §2.1；`sha256` 为对应文件字节；`provenance` = `task.provenance` |
| `verdict` | 同报告 `verdict`；未执行（效果违规/编译失败）→ `null` |
| `token_usage` | 同报告；`--usage-file` 未提供该任务 → `null` |
| `wall_ms` | 该任务评估墙钟毫秒（整数，观测值，跨机不可比）；写入时已过 `Math.max(0, Math.round(...))`；**仅此字段在两次运行间可变**（若 `--usage-file`/时钟不同，`token_usage` 属外部输入） |

**确定性验收**：同输入同旗标两次运行，除 `wall_ms`（以及外部的 `token_usage`）外逐字节相同（`ming_version`/`node_version` 同机同值）。

**路径口径**：`inputs[].path` 见 §2.1——仓外输入（如临时夹具）记绝对 POSIX 路径；报告/对比不含路径，对外分享 manifest 前自行归一。

**未包含（v1 有意）**：`cassette_sha256`/签名链接（Q7：cassette 仍是实验性协议，见 §7）；`wall_ms` 不入报告/对比。

---

## 6. token usage、预算门禁与对比

### 6.1 `--usage-file <file.json>`

```json
{
  "default": { "input": 0, "output": 0, "tokenizer": "TOKENIZER_NAME", "source": "provider" },
  "tasks": {
    "logic_add_pair": { "input": 100, "output": 50, "tokenizer": "TOKENIZER_NAME", "source": "adapter" }
  }
}
```

- 顶层只允许 `default`、`tasks`；`tasks` 键为 `task_id`；未知键/类型错/负整数/`source` 不在 `provider|adapter|estimate`/`tokenizer` 非空字符串 → exit 1。
- `total` 可省略；若给出必须等于 `input + output`。规范化后 `token_usage = {input, output, total, tokenizer, source}`（固定键序）。
- 任务在 `tasks` 中有条目用该条目，否则用 `default`，否则 `null`。
- **不内置 tokenizer**：`estimate` 值不得伪装为精确值；`tokenizer` 必填（估算也要标注，如 `"heuristic-utf8-bytes/4"`）。

### 6.2 `--max-tokens N`（harness 层预算门禁）

- `N` 为正整数；仅对本次 `eval.mjs` 运行有效，不是语言内建、不影响 `ming run/test`。
- 累计口径 = 已评估任务（`status` 为 `ok`/`effect_violation`）的 `token_usage.total` 之和（`null` 计 0）。
- 每个任务完成后若累计 **> N** → 后续未执行任务记 `skipped_budget`，`summary.budget_exhausted: true`。
- 例：`N=150`，任务 1 用 100、任务 2 用 60 → 任务 1、2 均评估，任务 3 起跳过。

### 6.3 `--compare` → `ming-eval-compare/1`

`node scripts/eval.mjs --compare a.json b.json [--out cmp.json] [--json]`

```json
{
  "schema": "ming-eval-compare/1",
  "reports": [
    {
      "label": "a",
      "report_sha256": "<64-hex>",
      "tasks_total": 6,
      "metrics": {
        "first_pass_rate": "6/6",
        "task_success": 6,
        "defects_total": 0,
        "repair_rounds_mean": "6/6",
        "tokens_total": 0,
        "proven": "3/3"
      }
    }
  ],
  "not_reported": ["wall_ms"],
  "notes": [
    "指标按 T1 预注册口径(首次通过率/缺陷数/修复轮次/token/墙钟);wall_ms 仅记入 manifest,报告/对比不采集",
    "语料/候选为仓库参考样例(reference),不是模型生成,不构成排行榜或效果结论"
  ]
}
```

- `label` = 报告文件 basename 去 `.json`；重名按出现序追加 `#2`、`#3`…；`report_sha256` = 报告文件字节 sha256。
- `first_pass_rate` = `"<task_success>/<tasks_total>"`（本 harness 单次评测即一轮；多轮用 `--round` 标记后分别产出报告再对比）。
- `defects_total` = Σ 每任务 `(check ? check.errors : 0) + (test ? test.failed : 0) + (run && (run.panic !== null || run.exit_code !== 0) ? 1 : 0)`。
- `repair_rounds_mean` = `"<Σround>/<已评估任务数>"`（已评估 = `status` 为 `ok`/`effect_violation`；0 个 → `null`）。
- `tokens_total` = Σ `token_usage.total`（有 usage 的任务；全部为 `null` → `null`）。
- `proven` = `"<Σproven>/<Σtotal>"`（`verdict !== null` 的任务；无 → `null`）。
- `not_reported` 恒 `["wall_ms"]`；`notes` 固定两条（逐字）。
- 对比输入须为合法 `ming-eval-report/1`（`schema`、`tasks` 数组、`summary`）；否则 exit 1。

---

## 7. 录制/回放 `ming-llm-cassette/1`（实验性）

LLM 调用天然非确定；用既有 `host fn` + `--host` 接缝把外部调用收敛到宿主端口：Ming 侧写

```ming
host fn llm_call(req: str) -> str;

async fn main() -> i64 with io, async, host {
    let a = await llm_call("hello");
    print(a);
    return 0;
}
```

宿主模块用 `scripts/llm-cassette.mjs` 的 `createHost()` 提供端口（VM/tree 均真挂起）。注意 **M4024**：HOF 回调/方法体等嵌套 driver 内挂起被禁——`await llm_call(...)` 须位于普通调用链。

**JSONL 每行一次交换**（无凭据、无 prompt 原文、无 header 原文）：

```json
{"schema":"ming-llm-cassette/1","seq":1,"request_hash":"<64-hex>","model_id":"MODEL_ID","model_revision":"MODEL_REVISION","request":{"prompt_sha256":"<64-hex>","temperature":0,"max_tokens":1024},"response":{"text":"RESPONSE_TEXT","text_sha256":"<64-hex>","stop_reason":"end_turn"},"token_usage":{"input":0,"output":0,"total":0,"tokenizer":"TOKENIZER_NAME","source":"provider"}}
```

- **规范 JSON**：对象键按码元序升序、无空白、数组保序；`canonicalJson()`（`scripts/llm-cassette.mjs` 导出）。
- **`request`** = `{prompt_sha256: sha256hex(prompt), temperature, max_tokens}`；**`request_hash` = `sha256hex(canonicalJson(request))`**。
- **`response`** = `{text, text_sha256: sha256hex(text), stop_reason}`（`stop_reason` 非空字符串，缺省 `"end_turn"`）。
- **`token_usage`** = `{input, output, total: input+output, tokenizer, source}`（`source ∈ provider|adapter|estimate`；缺省 `{0,0,0,"unspecified","adapter"}`）。
- **严格键集**：顶层只能有 `schema,seq,request_hash,model_id,model_revision,request,response,token_usage`；`request/response/token_usage` 子键只能是上述字段；未知键/类型错/哈希不符/`seq` 非 1..N 递增 → 非法（校验失败）。
- **`model_id`/`model_revision`** 非空字符串（缺省 `"unspecified"`）。

**`scripts/llm-cassette.mjs` 导出**（零第三方依赖）：

| 导出 | 说明 |
|---|---|
| `sha256hex(x)` | UTF-8 字符串/字节 → 小写 hex |
| `canonicalJson(v)` | 规范 JSON 字符串 |
| `requestHash(request)` | `sha256hex(canonicalJson(request))` |
| `createHost(opts)` | 返回 `{ [port]: handler }` 宿主端口表（`port` 缺省 `"llm_call"`）；`handler(args)` 首参为 prompt 字符串 |
| `loadCassette(path)` / `validateCassette(linesOrPath)` | 读取/校验（校验结果 `{ok, lines, entries, errors}`） |

`createHost(opts)`：`{mode:'record'|'replay', cassette:<path>, modelId?, modelRevision?, temperature?=0, maxTokens?=1024, tokenizer?='unspecified', tokenSource?='adapter', port?='llm_call', compute?(prompt)}`。

- **记录（record）**：`compute(prompt)` 返回 `string`（文本）或 `{text, stop_reason?, token_usage?}`（可 async）；`request_hash` 计算后追加一行。**不写 prompt 原文、不写凭据/环境变量**。
  - **已有 cassette 校验**：目标文件已存在且含非空白内容时，先按 `validateCassette` 校验全部已有行；不合法 → 抛 `Error("cassette_invalid: <首个错误>")`（如 `cassette_invalid: line 1: invalid JSON`），不调用追加、不改写文件；合法 → `seq` 续写（已有内容末尾无 `\n` 时先补一个 `\n` 再追加）。文件不存在或 0 字节/纯空白 → 视为新文件，首行 `seq:1`（不报 `cassette_invalid`，整体写入首行）。
  - 已导出 API 的严格校验：`requestHash(request)` 要求 `request` 恰有 `prompt_sha256,temperature,max_tokens` 三键，缺键或多键 → `TypeError`（错误信息点名键）；`createHost(opts)` 只接受 `mode,cassette,modelId,modelRevision,temperature,maxTokens,tokenizer,tokenSource,port,compute`，未知键 → `TypeError`（列出未知键）；`handler(args)` 要求 `args` 为至少 1 个元素的数组且 `args[0]` 为字符串；CLI 无参数等同 `--help`（exit 0），`check` 的未知旗标/重复 `--json` → stderr `llm-cassette: …`、exit 1。
- **回放（replay）**：启动时加载 cassette 建立 `request_hash → seq 最小条目` 表（重复 hash 取 `seq` 最小者）；端口返回 `response.text`；缺失 → 抛 `Error("cassette_miss: <request_hash>")`（经宿主端口拒绝 → Ming `M4022` panic，exit 101；**不静默编造响应**）。
- **边界**：只回放录制，不验证 LLM 输出正确性；cassette 可被篡改（无签名/哈希链冻结；Q7 留待后续）；重放只保证「同 prompt/参数 → 同响应」，不保证模型行为。

**校验 CLI**：`node scripts/llm-cassette.mjs check <file.jsonl> [--json]`

```json
{ "schema": "ming-llm-cassette-check/1", "ok": true, "lines": 1, "entries": [ { "seq": 1, "request_hash": "<64-hex>", "valid": true } ], "errors": [] }
```

`ok` = 全部行合法且文件非空；`errors` 为 `"line <n>: <原因>"` 固定序；exit `0` 合法 / `1` 非法或用法错误。

---

## 8. 语料与奖励边界

1. **语料**：`tests/eval-corpus/`（README = 来源/许可清单；`tasks/<task_id>/task.json` + `candidate.ming`）。语料任务为原创参考样例（`provenance: "reference"`，许可 `MITNC-1.0`，与仓库一致）；**不是模型生成，不是排行榜**；T1 对照实验语料独立存于 `tests/experiment/tasks/`，不混用、不合并统计。
2. **奖励口径**：主信号 = `reward.task_success` 二值（§3）；`compile_ok`/`test_pass`/`proven_ratio`/`proof_summary` 只作分层辅助信号。**未经 RL 实验验证，不构成效果承诺**。
3. **沙箱边界**：子进程 + 资源配额 + 效果门禁；阻塞内建（`read_line`/`read_to_end`）与 RegExp 回溯不受 `--max-ms` 中断（见 [`docs/diagnostics.md`](diagnostics.md) 资源口径）；容器/低权限用户加固由调用方负责。
4. **不可信候选**：只作为普通文件交给 `ming check/effects/test/run` 子进程；harness 不 `eval` 候选、不拼 shell、不把候选内容写入报告/manifest（只写 sha256 与计数/码）。
5. **密钥**：任何报告/manifest/cassette/日志都不含凭据；`--usage-file`/cassette 只接受白名单字段。
6. **候选自带测试的诚实边界**：测试由候选自带（候选可写空壳/自证测试）；M1 只保证 `test_pass` 的「至少 1 条 test 全过」口径（`test.exit_code === 0 && test.failed === 0 && test.passed >= 1`），不保证测试覆盖 prompt 语义或验收正确性；独立验收应依赖 `expect.stdout`/外部验收器/`proof_summary` 等辅助信号。

---

## 9. 示例

```bash
# 单任务评测（报告到 stdout，JSON）
node scripts/eval.mjs --task tests/eval-corpus/tasks/logic_add_pair --json

# 参考报告确定性自检与快照重生（6 个参考任务；两次运行逐字节一致；不调外部 LLM）
node scripts/eval-reference.mjs --out docs/eval-reference-report.json

# 套件 + manifest + 对比（dist 不存在时先建目录；--out 父目录须已存在）
mkdir -p dist
node scripts/eval.mjs --suite tests/eval-corpus/tasks --out dist/eval-ref.json --manifest-dir dist/eval-manifest --model-id reference --model-revision repo --json
node scripts/eval.mjs --compare dist/eval-ref.json other.json --out dist/eval-compare.json --json

# 录制与回放（宿主模块内 import scripts/llm-cassette.mjs 的 createHost）
node bin/ming.js run prog.ming --host host_record.mjs
node bin/ming.js run prog.ming --host host_replay.mjs
node scripts/llm-cassette.mjs check cassette.jsonl --json
```

---

## 10. 未做 / 边界（v1）

- 不调外部 LLM、不内置适配器、不内置 tokenizer/词表、不做 OS 级沙箱（容器/命名空间/seccomp）。
- 不发布排行榜/跨模型结论；对比报告只是把既有报告按 T1 指标口径聚合。
- `wall_ms` 只在 manifest（观测值），不进报告/对比。
- cassette 无签名/哈希链、manifest 不绑定 cassette 哈希（Q7 留待后续）；`M4024` 限制下挂起调用不能在 HOF 回调内。
- 不改 `ming run/check/test/effects` 的既有输出（harness 只调用它们）。
- 仓库**未执行**真实外部模型/agent 评测，也未发生 R-21 第三方采用；`docs/eval-reference-report.json` 只是参考语料自检（参考候选、无外部 LLM）。真实外部运行由维护者/外部运行者按 §11 在仓库外完成，不得伪造结果。

---

## 11. 外部 agent 运行 playbook（真实模型评测）

> **先读声明（诚实边界）**：本节是给**维护者/外部运行者**在仓库外执行真实外部模型/agent 评测的操作手册。仓库内**没有**执行过任何真实外部模型/agent 评测；`docs/eval-reference-report.json` 由 `scripts/eval-reference.mjs` 对 `tests/eval-corpus/tasks` 的**原创参考候选**（`provenance:"reference"`，非模型生成）生成，是 harness 确定性自检，**不是**外部模型报告，**不得**改名为外部模型结果发布。R-21 第三方采用/案例同样需要外部仓库真实引用，不能伪造。
>
> harness 自身**不调外部 LLM、不联网、不存密钥、不内置 tokenizer/词表、不是 OS 沙箱**（§10）。外部 agent 的模型调用、候选生成、API 密钥管理全部在仓库外由运行者负责；运行不可信候选时应另加容器/低权限用户等加固。

### 11.1 准备外部运行者环境

1. 全新环境取得仓库（clone 或解压 release zip；Node ≥ 18，零第三方运行时依赖），在仓库根执行命令。
2. 离线自检 harness 与参考语料（可选但推荐，确认环境一致）：
   ```bash
   node scripts/eval-reference.mjs --json > /dev/null && echo "harness ok"
   ```
   或直接跑独立测试 `node tests/eval_reference_test.mjs`。
3. 创建外部工作目录（`.ming-cache/` 已 gitignore；也可放仓库外，报告不含路径）：
   ```bash
   mkdir -p .ming-cache/eval/<agent>-candidates
   ```
4. **密钥只放环境变量**：外部 agent/适配器用的 API key、token 只放在运行者 shell/CI secret/env（例如 `PROVIDER_API_KEY`），**绝不**写进 `task.json`/候选目录/usage 文件/cassette/报告/manifest/仓库文件；`scripts/eval.mjs` 不读取任何凭据或 API key 环境变量。不要把 `.env`、凭据或真实响应中的敏感内容提交到仓库。

### 11.2 由外部 agent 生成候选与 usage

1. **任务输入**：按 `tests/eval-corpus/tasks/*/task.json` 读取 6 个任务（按 `task_id` 字节序：`contracts_clamp`、`logic_add_pair`、`proof_vec_sum`、`repair_test_fix`、`text_join_words`、`types_enum_shape`）。每个任务的用户输入是 `task.json` 的 `prompt` 全文；任务清单的 `expect`/`policy`/`limits`/`stages` 是 harness 判据，**不要**当作提示泄漏给被测 agent（除非实验设计明确如此并记录）。外部 agent 对每个 `task_id` 独立生成候选文件：
   ```
   <cand-dir>/<task_id>.ming      # 6 个文件；缺失 → 该任务记 missing_candidate
   ```
   harness 不会自动调用模型、不自动修复、不自动多轮；修复轮次由外部运行者自行循环，每轮用不同候选目录与 `--round N` 分别生成报告（`--round` 写入报告 `tasks[].round` 与 manifest/对比，不改变单次 `task_success` 判据）。也可直接复用既有 6 个参考候选做自检（那就是参考报告，不是模型结果）。
2. **usage 文件（可选，推荐）**：若外部 agent/API 返回 token 用量，按 §6.1 写成 usage JSON（字段严格白名单，键为 `task_id`；`source` 必须如实为 `provider|adapter|estimate`；`tokenizer` 必填且用真实名称/估算口径，例如 `"heuristic-utf8-bytes/4"`）：
   ```json
   {
     "default": { "input": 0, "output": 0, "tokenizer": "PROVIDER_TOKENIZER_NAME", "source": "provider" },
     "tasks": {
       "logic_add_pair": { "input": 123, "output": 45, "tokenizer": "PROVIDER_TOKENIZER_NAME", "source": "provider" }
     }
   }
   ```
   没有 usage 时省略 `--usage-file`，报告 `token_usage` 为 `null`。仓库不内置 tokenizer/词表，`estimate` 不得伪装为精确值。
3. **cassette（可选，仅经 Ming 宿主端口调用时）**：若外部适配器通过 Ming `host fn` + `--host` 的 `llm_call` 端口调用模型，可用 `scripts/llm-cassette.mjs` `createHost()` 录制/回放（§7）：
   - record 模式宿主模块内 `createHost({ mode:'record', cassette:'<path>.jsonl', modelId, modelRevision, compute })`（`compute` 由外部适配器实现，调用模型 API）；replay 模式 `mode:'replay'` 同 prompt/参数返回同响应，缺失 `cassette_miss`（不静默编造）。
   - cassette 每行只有 `prompt_sha256`/响应文本/usage，**不写 prompt 原文、不写凭据/header/环境变量**；校验：
     ```bash
     node scripts/llm-cassette.mjs check .ming-cache/eval/<agent>-cassette.jsonl --json
     ```
   - 边界：cassette 只回放录制，不验证 LLM 输出正确性；无签名/哈希链，manifest 不绑定 cassette 哈希（§7/§10）。不要把含敏感响应的 cassette 提交到仓库。

### 11.3 运行 harness（报告 + manifest + 预算门禁）

```bash
# 在仓库根；--out 父目录（.ming-cache/eval）须已存在
AGENT=my-agent
MODEL_ID=my-model-id
MODEL_REV=my-model-revision-or-agent-commit
mkdir -p .ming-cache/eval
node scripts/eval.mjs --suite tests/eval-corpus/tasks \
  --candidates .ming-cache/eval/$AGENT-candidates \
  --out .ming-cache/eval/$AGENT-report.json \
  --manifest-dir .ming-cache/eval/manifest-$AGENT \
  --model-id "$MODEL_ID" --model-revision "$MODEL_REV" \
  --round 1 \
  --usage-file .ming-cache/eval/$AGENT-usage.json \
  --json
# 可选：追加 --max-tokens <正整数> 启用 harness 层累计 token 预算门禁（超过后剩余任务 skipped_budget）；
# 无 usage 文件时删去 --usage-file 行（报告 token_usage 为 null）。
```

- `--candidates <dir>`：候选取 `<dir>/<task_id>.ming`，缺失记 `missing_candidate`（不视为 harness 失败；报告退出码仍 0）。未给 `--candidates` 时用任务自带 `candidate.ming`（即参考候选）。
- `--model-id`/`--model-revision`：只入 manifest（`model.{id,revision}`），不入报告；填真实模型/agent 标识与版本/提交，缺省 `"unspecified"` 应避免用于正式外部报告。
- `--out`：原子写 `ming-eval-report/1` 报告（内容与 `--json` stdout 逐字节相同）；父目录须存在，失败 exit 1 不写半成品。
- `--manifest-dir`：每个已评估任务写 `<dir>/<task_id>.json`（`ming-eval-manifest/1`，§5：真实 `prompt_sha256`/候选 sha256/`ming_version`/`node_version`/资源旗标/输入路径与 sha/`verdict`/`token_usage`/`wall_ms`）。**manifest 含 `wall_ms`（观测值，跨机不可比），不是确定性报告的一部分**；仓外输入路径见 §2.1，对外分享前自行确认路径无敏感信息；manifest 不存凭据。
- `--usage-file`：可选；见 §6.1 严格 schema。
- `--max-tokens N`：可选正整数 harness 预算门禁（§6.2）：累计 `token_usage.total > N` 后剩余任务记 `skipped_budget`、`summary.budget_exhausted:true`；不是语言内建，不影响 `ming run/test`；`N` 是否计入外部 agent 实际总成本由运行者自行披露。
- `--round N`：正整数修复轮次标记，写入报告每任务 `tasks[].round` 与 manifest/对比。
- 退出码 `0` = 报告已产生（候选失败只体现在任务字段）；`1` = 用法错误/任务清单或 usage 非法/显式候选缺失/effects 扫描失败（fail-closed）/写出失败。**效果门禁**：命中禁止效果 → `effect_violation`，不执行 check/test/run；`effects` 扫描异常 → exit 1。`check` 失败不执行后续阶段（`compile_ok` 仍按 `expect.compile_ok` 判）。

### 11.4 对比与发布可复现报告

```bash
# 对比参考快照与外部报告（只聚合 T1 预注册指标；不是显著性/排行榜）
node scripts/eval.mjs --compare docs/eval-reference-report.json .ming-cache/eval/$AGENT-report.json \
  --out .ming-cache/eval/$AGENT-compare.json --json
# 校验报告字节哈希（发布时随附）
node -e "const fs=require('fs'),c=require('crypto');const p=process.argv[1];const b=fs.readFileSync(p);console.log(p,c.createHash('sha256').update(b).digest('hex'))" .ming-cache/eval/$AGENT-report.json
```

- **报告本身可复现**：同一批候选文件 + 同一 `--usage-file` + 同旗标重跑 `scripts/eval.mjs --suite ... --candidates ... --json`，报告逐字节相同（含 `verdict.sha256`；仓库内候选的裁决展示路径相对仓库根，跨 checkout 路径/OS 相同；仓外候选同输入路径下确定，见 §2.1）；`--compare` 输出中的 `report_sha256` 即报告文件字节 sha256，可用于核对。manifest 除 `wall_ms`/外部 usage 外一致；报告不含 `wall_ms`/路径/密钥/候选正文（只有 sha256 与计数）。`--compare` 的 `notes` 是协议固定文案（语料/参考样例非排行榜）；外部发布时须在说明中如实写清模型/agent 标识与修订、运行日期、harness/仓库版本、候选来源与 usage 口径（`source`/`tokenizer`）、`--max-tokens` 设置、命令与报告 sha256，不得把参考报告当外部模型结果。
- **发布位置由外部决定**：把外部报告 JSON（及其 sha256、manifest、可选 usage/cassette 摘要）放在外部运行者自己的报告仓库/发布物中；**不要**覆盖或改名 `docs/eval-reference-report.json`（它是参考语料自检快照）。若要在仓库内归档某次真实外部运行，应作为独立新增文件并明确标注模型/日期/来源与「外部运行」字样，同时保留参考快照不变。
- **禁止**：伪造外部模型结果、用参考报告冒充真实模型运行、把 API key/凭据写进任何工件/仓库、把 `estimate` usage 标成 `provider`、把 harness 描述为 OS 沙箱或跨模型排行榜结论。
- **参考快照维护**：只有版本/参考语料/相关工具行为有意变化时，才由维护者重新生成 `docs/eval-reference-report.json`（`node scripts/eval-reference.mjs --out docs/eval-reference-report.json`）、更新 [`docs/eval-reference.md`](eval-reference.md) 快照数字并跑 `node tests/eval_reference_test.mjs`；外部运行不改变参考快照。

### 11.5 仍未做 / 外部职责

- 仓库**未**运行真实外部模型/agent 评测；**未**发生 R-21 第三方仓库采用/案例；`docs/improvement-plan.md` P3-3 如实保留这些外部项。
- 无 LLM 适配器/客户端/API 调用、无 tokenizer、无 OS 沙箱、无自动多轮修复/自动验收器、无显著性/跨模型结论；candidate 自带测试的诚实边界见 §8.6（独立验收应依赖 `expect.stdout`/外部验收器/proof_summary 等辅助信号）。
- 真实运行结果与案例只能在外部真实执行后按 §11.4 如实发布；仓库只提供可复现 harness、参考快照与本节 playbook。
