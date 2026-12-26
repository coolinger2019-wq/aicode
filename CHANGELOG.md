# 变更记录（Changelog）

本文件记录 Ming 的版本变更摘要；语言面细节以 [GUIDE.md](GUIDE.md) 修订记录为准。
更早版本的逐版主题与测试数见 [README.md](README.md) 的“版本历史”表（[README.en.md](README.en.md) 为英文对应表）。

## [Unreleased]

- 尚无未发布条目（下一批 P1–P3 见 [docs/improvement-plan.md](docs/improvement-plan.md)）。

## [v1.27.2] - 2026-12-27

**P0 批次（patch）：正确性修复 + 已知缺陷台账 + 文档/治理门禁**（零新增诊断码，零第三方依赖）：

- **R2 · Map 整数键类型保真**：Map 值携带键类型标签 `__keyTy`，`keys`/`values`/`items`/`debugStr`/`for-in` 的整数键显示为整型并保留窄键位宽/符号（`Map[u8,str]` → `{1: "a", 200: "b"}`；`Map[u8,str]` 键算术按 u8 溢出 M4002、`Map[u64,str]` 不误溢）；`Map[f64,*]` 整值键仍为浮点 `{1.0: "a"}`；>2^53 大 i64 键保持精确；wire/AOT 产物携带可选 `kt` 字段使 `ming build` 常量 Map 与 `spawn`/`serve` 跨任务保型，旧 wire/旧产物缺省保持旧启发式；`Set-on-Map[i64,bool]` 纳入承诺（裁决见 `docs/adr-036-std-expansion.md` §8；§158 11 条）。
- **#77 · 模块 const 分配计费与 tree 对齐**：编译期按 const 所有者捕获 `constBilling` 事件序列，VM 在首次 `OP.CONST` 物化时按序重放到同一 `chargeAllocBytes` sink（每 owner 一次，未用 const 不计费）；覆盖字符串拼接/嵌套拼接/`const→const` 依赖/Vec 等通用 const 分配；`--max-alloc` 与 `--mem-report` 在 tree / `--no-wasm` / 默认（VM+wasm）三腿同判；优化器对带计费池下标跳过折叠/裁剪/窥孔/传播；AOT artifact additive `constBilling`（旧产物兼容）（§160 12 条）。
- **已知缺陷机器可读台账**：新增 `docs/known-defects.json`（schema `ming-known-defects/1`，15 项）与校验器 `tests/known_defects.mjs`（`node tests/known_defects.mjs`；`docs_check` 第 10 项复用；§159 5 条）；过期"未修"条目 #58（§90 v90.11/v90.12；JS 引擎 v0.64 已修，cc 侧残留 v0.83 收口）与 #93/#94（§115 v115.34–v115.40；v1.02.5）订正为已修回归锚；`docs/threat-model.md` §4.1 与 `docs/plan.md` §5.1 状态注记同步。
- **支持矩阵与文档门禁**：`docs/support-matrix.md` 重生成到当前版本（105 格与 EXP 一致）；`docs_check` 新增支持矩阵新鲜度断言（第 11 项）；`docs/coverage-baseline.md` / `docs/bench-vs-baselines.md` 加 `状态：历史快照` 标注、`docs/plan.md` 头部版本与计划归位（第 12 项）；`docs/improvement-plan.md` 入库；`docs_check` 26 → 30 项断言。
- **开源治理与包元数据**：新增 [SECURITY.md](SECURITY.md)、[CONTRIBUTING.md](CONTRIBUTING.md)、本文件；`package.json` 增加 `files`（含治理文件）、`repository`、`homepage`、`bugs`、`keywords`（不新增依赖）；README 三版补充治理链接与 `docs/improvement-plan.md` 链接；`docs_check` 第 13 项断言。
- **发布同步**：`package.json` / `bin/ming.js` VERSION / `GUIDE.md` 头部 → 1.27.2；README 三版当前版本/版本历史/测试计数（2840 项，§1–§160）；`AGENTS.md` §1/§3/§10（160 行）；`docs/threat-model.md` 修订行；`tests/perf.baseline.json` `ming` 元数据 1.27.2；`docs/known-defects.json` `updated: 2026-12-27`。
- **验证**：`node tests/run.mjs --parallel` **2840 通过 / 0 失败**（4 组 exit 0，160 节，§158 11/11、§159 5/5、§160 12/12）；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 items ✓；`node tests/support_matrix/run.mjs` 全格与 EXP 一致；fuzz 三种子（44044/777/20261）×40 0 分歧；`proof_fuzz --count 100` 0 误报；`scripts/verify-proof.mjs --json` ok:true；`node bin/ming.js version` = `Ming v1.27.2`。

## [v1.27.1] - 2026-12-19

**v1.27.0 后累积发布（安全修复 + 验证基建 + 热点下沉）**：

- **N-1 安全修复**：`net(host=...)`/scheme 重定向逐跳复核（直连手动跟随 ≤20 跳 / 代理 ≤6 跳；userinfo fail-closed；跨 origin 剥离 Authorization/Cookie/Proxy-Authorization；§150 43 条回环回归；v1.27.0 已知边界关闭）。
- **验证深度定向交付**：`ming check --contract-coverage` 契约覆盖率（§151 24 条；只统计 requires/ensures 声明，非证明）；`scripts/verify-proof.mjs` 外部证明验证入口（§152 7 条；cert_check + z3_check + Python verify_cert，z3/python 缺失时 skipped）；`docs/rattle-followup-eval.md`（4–6 评估）。
- **热点下沉**：C 资格扩面（空 `Vec[i64]` 字面量 → 动态 push 循环可 AOT，§153 10 条）；`ming build --target native` 静态子集 AOT（§154 22 条；与 `ming cc` 同一 C 发射单源；不支持形态具名 `C1`，非全语言 JIT；`docs/native-target.md`）。
- **同版本追加 · LLM 研究支持 M1–M3**：`scripts/eval.mjs`（§155 22 条；`--task/--suite/--compare`，确定性报告 `ming-eval-report/1`，`effects --json` 门禁、预算门禁）、`scripts/llm-cassette.mjs`（§156 23 条；`host fn` 录制/回放，`ming-llm-cassette/1`）、`tests/eval-corpus/` 6 任务与 `--compare`（§157 12 条；`ming-eval-compare/1`）；协议 `docs/eval-protocol.md`（§155–§157 共 57 条；发布时总 2812 项/§1–§157）。
- **文档**：`docs/threat-model.md`、`skills/ming/SKILL.md`、`docs/contract-coverage.md`、`docs/rattle-followup-eval.md`、`docs/native-target.md` 等同步。
- 诚实边界：VM 微优化仍 1.26x（未达 10×）；native 仅 C 静态子集（单机微基准非泛化承诺）；SEA 下 `perf` 不支持；威胁模型非形式化证明。

更早版本（v1.27.0 及之前）见 [README.md](README.md) 版本历史与 [GUIDE.md](GUIDE.md) 修订记录。
