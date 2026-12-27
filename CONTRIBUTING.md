# 贡献指南（Contributing）

感谢你愿意为 Ming（明）做出贡献。Ming 的目标是让生成式 AI 更难写出错的代码、更容易被验证；因此本仓库对**语义一致性、诊断稳定性和可验证证据**的要求高于一般的功能速度。动手前请先读 [AGENTS.md](AGENTS.md)（仓库硬规则）、[docs/quickref.md](docs/quickref.md)（语言速查）与 [GUIDE.md](GUIDE.md)。

## 环境

- **Node.js ≥ 18**（`package.json` 的 `engines.node >= 18`）；推荐使用当前 LTS 线 **Node 22 / 24**（Node 18/20 已结束上游支持，仅按最低版本要求保留兼容）。
- **零 npm 运行时依赖**：工具链与运行时只使用 Node 标准库与仓库内文件；不要新增 `dependencies` / `devDependencies`。
- **C 腿可选**：只有运行 `ming cc`、native 目标或涉及 C 后端的用例才需要 `gcc` / `clang`；没有编译器时相关断言按既有守卫跳过且套件保持绿（不得伪绿，跳过原因需在测试名或注释中写明）。
- 无需构建步骤：直接 `node bin/ming.js …` 即可运行。

## 本地回路

在仓库根目录执行：

```bash
node bin/ming.js check examples/hello.ming        # 类型检查（可加 --json）
node tests/docs_check.mjs                         # 文档数字/治理/元数据一致性门禁
node tests/known_defects.mjs                      # 已知缺陷台账校验
node tests/run.mjs --parallel                     # 全量回归套件（提交前必须 0 失败）
node tests/fuzz.mjs --seed 44044 --count 40       # 多后端差分模糊（0 分歧）
```

- 改语言语义/工具链时，提交前必须跑 `node tests/run.mjs` 全量（支持 `--parallel`，每次全量运行、无分节过滤）且 **0 失败**；涉及跨引擎行为时再跑固定种子的 `tests/fuzz.mjs`。
- 改了文档数字、版本、治理文件或 `package.json` 元数据时，跑 `node tests/docs_check.mjs`，必须全绿。
- 其它专项测试：`node tests/mcp_test.mjs`、`node tests/web_test.mjs`、`node tests/sea_test.mjs`、`node tests/vmopt_test.mjs`（按改动面选择）。
- 格式：Ming 源文件必须通过 `node bin/ming.js fmt <文件> --check`（必要时 `--write`，可能需两遍到定点）；仓库脚本保持零第三方依赖的纯 ESM。

## 新增回归分节（§N）的同步规则

新增一个 `tests/run.mjs` 分节时，必须同时完成以下同步（缺一即 `docs_check` / 并行布局失败）：

1. 在 `tests/run.mjs` 文件头分节说明中登记该分节，并新增 `tests/sections/sec-<N>.mjs`（含恰好 1 行列 0 `secBegin('N');`）；
2. 在 `tests/sections/manifest.json` 的 `sections` 登记 `{ label, file, group }`（单一事实来源；未登记/缺文件/未登记 `sec-*.mjs` 则 `--parallel` / `--groups` 启动即 exit 2 具名缺节；固定端口/非 0 监听类分节同组串行（现行 §66/§68/§111 同组），`listen(0)` 动态端口分节可分散；缓存清/删/命中连续性分节同组串行（现行 §61/§76/§77/§104/§138 同组：全目录删 `.ming-cache/tools` 与命中断言不得跨组）；存在跨节标识符依赖的分节必须同组（§1+§6）；新分节按实测耗时归入当前最轻组以保持 LPT 均衡；现行 8 组，默认并发 = min(组数, 可用 CPU 数)）；
3. 同步更新 `README.md` 回归测试行（`| 回归测试 | **N 项全绿**(§1–§M;…) |`）、`README.plain.md` 自动测试行、`README.en.md` 对应行与 `AGENTS.md` §3 套件行（`回归套件（N 项，含各版本分节 §1..§M；…）`）；
4. 遵守 `AGENTS.md` §5（测试与验证）与 §7（提交规范与版本三处同步）；新增诊断码须在 `src/diag.js` `CODES`、`docs/diagnostics.md` 与测试三处登记；文档预算 `AGENTS.md` ≤160 行、`docs/quickref.md` ≤400 行。

## 提交、PR 与独立审查约定

- **提交信息**：`Ming vX.Y.Z — <一句话摘要>`（或在途任务用 `fix(...)` / `docs(...)` / `test(...)` 的约定式标题），正文用中文列要点，并写明测试数量与关键修复。
- **一次提交只做一件事**：语言语义、诊断、测试、文档同步放在同一提交内，避免“代码已改、文档/断言未同步”的中间态。
- **PR 内容**：说明问题/动机、改动面、行为差异（含三/四引擎一致性）、新增或修改的测试、文档同步清单，以及本地验证命令与结果。
- **独立审查**：每个改动在合并前应由 fresh-context reviewer 只读审查并复跑验收命令；审查发现的反例应先写测试再修。语言语义与诊断码的已发布承诺面（见 `docs/stability-contract.md`）的破坏性变更必须走弃用流程。
- **不可静默改变语义**：三引擎输出必须一致；panic 消息与退出码 101 必须逐字对齐；不得引入依赖时间/随机/哈希序的确定性行为。
- **敏感信息**：不要在提交、Issue、PR 或测试夹具中放入真实凭证/API key；安全问题按 [SECURITY.md](SECURITY.md) 私下披露，不要开公开 Issue。

## 许可

- 本项目及仓库内所有自主研发的软件、文档、示例与工具（包括 Ming）采用 **MIT + NO CLAUDE License（MITNC-1.0）**，完整条款见 [LICENSE](LICENSE)；SPDX 标识：`LicenseRef-MITNC-1.0`（`package.json` 的 `license` 字段为 `SEE LICENSE IN LICENSE`）。
- 提交贡献即表示你同意你的贡献按仓库 `LICENSE` 中的条款授权。
- 第三方依赖或第三方素材如有单独许可证，从其规定；请勿引入与 `LICENSE` 不兼容的代码或素材。
