# Ming 评测基准语料库（M3，`tests/eval-corpus/`）

本目录是 `docs/eval-protocol.md`（`ming-eval-task/1`）的最小基准语料库，包含 **6 个独立任务**。每个任务目录仅含两个文件：

- `tasks/<task_id>/task.json` —— 任务清单（严格遵循 `ming-eval-task/1` 键集）；
- `tasks/<task_id>/candidate.ming` —— 原创参考候选（非模型生成）。

## 边界与声明

- **来源**：全部任务与候选为原创参考样例，`provenance: "reference"`；**不是模型生成**，不是排行榜，也不构成任何效果结论或 RL 效果承诺。
- **许可**：`license: "MITNC-1.0"`，与仓库许可（MIT + NO CLAUDE / MITNC-1.0）一致。
- **与 T1 语料独立**：T1 对照实验语料位于 `tests/experiment/tasks/`（14 个任务，含 `spec.md`/`input/`/`expected/`/`verify.*`/`solutions/`）。本语料库与 T1 **不混用、不合并统计**，任务 ID 与目录结构均独立。
- **确定性**：所有候选不使用随机、时间、环境变量、文件/网络/进程等效果；仅使用纯函数、`test` 块与 `main` 的 `with io`（`print`）。
- **任务清单策略**：`policy` 与 `limits` 省略（协议默认禁止 `ffi/unsafe/asm/eval/sync/host/proc/env/fs/net`；默认 `max_steps=10000000`、`max_alloc=268435456`、`max_ms=600000`）；`stages` 为 `["verdict","test","run"]`；`expect` 显式给出 `compile_ok/test_pass/run_exit/stdout`。

## 任务清单

| task_id | category | 考察点 | prompt 概要 | 期望（stdout / test / proof） | provenance | license |
|---|---|---|---|---|---|---|
| `logic_add_pair` | `logic` | 纯函数整数加法、`test` 块断言、`print` 输出 | 实现 `add(a: i64, b: i64) -> i64` 与 `main` 打印 `add(2, 3)` | stdout `"5\n"`；2 个 test 块通过；`proof_summary.total=0` | `reference` | `MITNC-1.0` |
| `types_enum_shape` | `types` | 枚举定义、穷尽 `match`、浮点打印格式 | `enum Shape { Circle(f64), Rect(f64, f64), Point }` + `area`/`label`，打印三行 | stdout `"circle: 12.0\nrect: 12.0\npoint: 0.0\n"`；2 个 test 块通过；`total=0` | `reference` | `MITNC-1.0` |
| `contracts_clamp` | `contracts` | `requires`/`ensures` 声明与运行时契约检查 | 带 `requires lo <= hi`、`ensures result >= lo && result <= hi` 的 `clamp`，打印三个夹取结果 | stdout `"10 0 7\n"`；1 个 test 块通过；`total=0`；运行无 M4015 | `reference` | `MITNC-1.0` |
| `proof_vec_sum` | `proof` | `requires` 边界 + 范围 `for i in 0..n` 的 `Vec[i64]` 索引静态证明 | `sum_range(buf: Vec[i64], n: i64)` 在 `requires n >= 0 && n <= buf.len()` 下循环累加 `buf[i]`，打印结果 | stdout `"60\n"`；1 个 test 块通过；`proof_summary: total=1, proven=1, violated=0, unproven=0, unknown=0, functions=1, collected=true`（`vc:sum_range:1`, `kind=proven`, `scope=loop`） | `reference` | `MITNC-1.0` |
| `text_join_words` | `text` | `use std.str;` + `str.join` 字符串拼接 | 纯函数 `join_with_dash` 用 `str.join` 以 `-` 连接单词，打印固定短语 | stdout `"ming-makes-meaning-explicit\n"`；2 个 test 块通过；`total=0` | `reference` | `MITNC-1.0` |
| `repair_test_fix` | `repair` | 修复实现并通过两组 `test` 块（任一失败即 `test_pass=false`） | 实现 `abs_i64` 绝对值函数，含 `abs_negative`/`abs_non_negative` 两个 test 块，打印两个结果 | stdout `"42 3\n"`；2 个 test 块通过；`total=0` | `reference` | `MITNC-1.0` |

> 所有 `task.json` 的 `task_id` 与所在目录名一致，`candidate` 指向同目录 `candidate.ming`，`round: 1`，`prompt` 内联在 `task.json`（无 `prompt.md`）。

## 如何运行

评测入口为 `scripts/eval.mjs`（与本语料库并行实现；协议与 `task_success` 判定见 `docs/eval-protocol.md` §3/§4/§8）：

```bash
# 套件评测（JSON 报告到 stdout）
node scripts/eval.mjs --suite tests/eval-corpus/tasks --json

# 参考报告确定性自检（两次运行逐字节一致；快照写到 docs/eval-reference-report.json）
node scripts/eval-reference.mjs --out docs/eval-reference-report.json

# 单任务评测（示例）
node scripts/eval.mjs --task tests/eval-corpus/tasks/proof_vec_sum --json
```

参考报告快照/刷新/边界见 [`docs/eval-reference.md`](../../docs/eval-reference.md)，真实外部 agent 运行 playbook 见 [`docs/eval-protocol.md`](../../docs/eval-protocol.md) §11。**参考报告只用本语料的参考候选（非模型生成），不是外部模型评测。**

各任务的独立实测命令（工具链 v1.27.4，当前仓库版本）：

```bash
node bin/ming.js effects tests/eval-corpus/tasks/<task_id>/candidate.ming --json
node bin/ming.js check   tests/eval-corpus/tasks/<task_id>/candidate.ming --json --no-cache
node bin/ming.js check   tests/eval-corpus/tasks/<task_id>/candidate.ming --verdict --verdict-out <tmp> --no-cache --json
node bin/ming.js test    tests/eval-corpus/tasks/<task_id>/candidate.ming --json --max-steps 10000000 --max-alloc 268435456 --max-ms 600000
node bin/ming.js run     tests/eval-corpus/tasks/<task_id>/candidate.ming --max-steps 10000000 --max-alloc 268435456 --max-ms 600000
```

## 实测摘要（6 个参考候选）

| task_id | effects | check | test（passed/failed） | run stdout（JSON 字符串） | run exit | proof_summary（total/proven/violated） |
|---|---|---|---|---|---|---|
| `logic_add_pair` | `io`（仅 main） | exit 0，0 诊断 | 2 / 0 | `"5\n"` | 0 | 0 / 0 / 0 |
| `types_enum_shape` | `io`（仅 main） | exit 0，0 诊断 | 2 / 0 | `"circle: 12.0\nrect: 12.0\npoint: 0.0\n"` | 0 | 0 / 0 / 0 |
| `contracts_clamp` | `io`（仅 main） | exit 0，0 诊断 | 1 / 0 | `"10 0 7\n"` | 0 | 0 / 0 / 0 |
| `proof_vec_sum` | `io`（仅 main） | exit 0，0 诊断 | 1 / 0 | `"60\n"` | 0 | **1 / 1 / 0** |
| `text_join_words` | `io`（仅 main） | exit 0，0 诊断 | 2 / 0 | `"ming-makes-meaning-explicit\n"` | 0 | 0 / 0 / 0 |
| `repair_test_fix` | `io`（仅 main） | exit 0，0 诊断 | 2 / 0 | `"42 3\n"` | 0 | 0 / 0 / 0 |

> `proof_summary` 只统计已采集的 Vec 索引 QF_LIA 边界义务，不证明终止性、一般功能正确性，也不消除运行时 M4003 检查（见 `docs/verdict.md`、`docs/proof-protocol.md`）。
