# Ming Agent Skills

本目录存放可被支持 Agent Skills 规范的代理按需加载的 **Ming 工作法**（工作流 SOP）。

| Skill | 入口 | 何时加载 |
|-------|------|----------|
| `ming` | [`ming/SKILL.md`](ming/SKILL.md) | 编写/修改/调试/审查 Ming（.ming）程序，或使用 ming CLI 的 `check`/`run`/`test`/`fmt`/`api`/`explain`/`effects`/`proof-report`/`verdict` 等命令时 |

## 它们是什么 / 不是什么

- `SKILL.md` 以 YAML frontmatter 开头（`name`、`description`），正文保持在 500 行以内，是**按需加载**的 Ming 工作法：何时用、先读什么、60 秒示例、工作回路（写 → `check --json` → 修 → `test` → `fmt --check` → 全量门禁）、语言硬规则、契约与边界证明口径、`check --verdict`（v1.27.0+）、命令行/JSON/退出码、常见陷阱。
- 与仓库文档分工：
  - [`docs/quickref.md`](../docs/quickref.md) = **语言规格速查**（写代码前先查它；≤400 行）；
  - 本 skill = **工作流 SOP**（怎么查、怎么写、怎么验证、口径与陷阱）；
  - [`AGENTS.md`](../AGENTS.md) = **仓库内 AI/维护者协作硬规则**（测试门禁、诊断码登记、提交规范、已知陷阱）。
- 它们不是语言规范的替代品：若 skill 与 quickref、GUIDE、实现或测试冲突，以 quickref / GUIDE / 实现与测试为准，并应报告文档漂移。

## 如何加载

- **支持 Agent Skills 的代理/客户端**：把 `skills/ming/` 整个目录复制到该代理使用的 skills 目录即可（目录名 `ming`，入口文件名 `SKILL.md` 保持不变）。不同平台的具体 skills 路径与自动发现规则以对应代理的文档为准——本仓库不绑定特定平台路径，也**没有**把该 skill 发布到任何目录市场。
- **在本仓库内工作的代理**：先读 [`docs/quickref.md`](../docs/quickref.md)；需要 Ming 工作法时读 [`skills/ming/SKILL.md`](ming/SKILL.md)；与 [`AGENTS.md`](../AGENTS.md) 配合使用（仓库协作规则以 AGENTS.md 为准）。
- **手动注入**：也可直接把 `skills/ming/SKILL.md` 的正文作为上下文/系统提示加入。
- 加载后先确认 CLI 版本：`node bin/ming.js version`（或已安装时的 `ming version`）。`check --verdict` 需要 **v1.27.0+**；更早版本不识别该旗标，会被当作未知旗标忽略（普通 check 仍可能 exit 0，看着像通过——务必先看版本）。

## 相关文档

- [`docs/quickref.md`](../docs/quickref.md) — 单文件语言速查
- [`GUIDE.md`](../GUIDE.md) — 使用指南与修订记录
- [`docs/diagnostics.md`](../docs/diagnostics.md) — 稳定诊断码表（M1xxx–M4xxx / W3xxx）
- [`docs/proof-protocol.md`](../docs/proof-protocol.md) — 证明义务 / SMT-LIB / 证书 / manifest 协议
- [`docs/threat-model.md`](../docs/threat-model.md) — 信任边界与不承诺面（v1.27.0+）
- [`docs/verdict.md`](../docs/verdict.md) — `ming check --verdict` 裁决协议（v1.27.0+）
- [`AGENTS.md`](../AGENTS.md) — 仓库协作硬规则与测试门禁
