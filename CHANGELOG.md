# 变更记录（Changelog）

本文件记录 Ming 的版本变更摘要；语言面细节以 [GUIDE.md](GUIDE.md) 修订记录为准。
更早版本的逐版主题与测试数见 [README.md](README.md) 的“版本历史”表（[README.en.md](README.en.md) 为英文对应表）。

## [Unreleased]

- 改进计划 P0 批次（正确性/文档/治理）进行中；发布号与完整条目在发布任务（P0-8）统一填写。
- 治理文件补齐：[SECURITY.md](SECURITY.md)、[CONTRIBUTING.md](CONTRIBUTING.md)、本文件；`package.json` 增加 `files`、`repository`、`homepage`、`bugs`、`keywords` 元数据（不新增依赖）。
- `tests/docs_check.mjs` 增补治理文件与包元数据断言（第 13 项）。

## [v1.27.1] - 2026-12-19

**v1.27.0 后累积发布（安全修复 + 验证基建 + 热点下沉）**：

- **N-1 安全修复**：`net(host=...)`/scheme 重定向逐跳复核（直连手动跟随 ≤20 跳 / 代理 ≤6 跳；userinfo fail-closed；跨 origin 剥离 Authorization/Cookie/Proxy-Authorization；§150 43 条回环回归；v1.27.0 已知边界关闭）。
- **验证深度定向交付**：`ming check --contract-coverage` 契约覆盖率（§151 24 条；只统计 requires/ensures 声明，非证明）；`scripts/verify-proof.mjs` 外部证明验证入口（§152 7 条；cert_check + z3_check + Python verify_cert，z3/python 缺失时 skipped）；`docs/rattle-followup-eval.md`（4–6 评估）。
- **热点下沉**：C 资格扩面（空 `Vec[i64]` 字面量 → 动态 push 循环可 AOT，§153 10 条）；`ming build --target native` 静态子集 AOT（§154 22 条；与 `ming cc` 同一 C 发射单源；不支持形态具名 `C1`，非全语言 JIT；`docs/native-target.md`）。
- **文档**：`docs/threat-model.md`、`skills/ming/SKILL.md`、`docs/contract-coverage.md`、`docs/rattle-followup-eval.md`、`docs/native-target.md` 等同步。
- 诚实边界：VM 微优化仍 1.26x（未达 10×）；native 仅 C 静态子集（单机微基准非泛化承诺）；SEA 下 `perf` 不支持；威胁模型非形式化证明。

更早版本（v1.27.0 及之前）见 [README.md](README.md) 版本历史与 [GUIDE.md](GUIDE.md) 修订记录。
