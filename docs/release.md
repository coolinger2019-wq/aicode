# Release 打包与分发（v0.58 起；P3-B 更新）

> 本文说明 Ming 的 GitHub Release 打包流程、包内容物、校验方式与 npm 发布状态；
> 不承诺安装器/包管理器，也不代表已执行任何外部发布动作。跨编译与 SEA/native 分发限制另见
> [cross-compile.md](cross-compile.md)。

## 流程：tag 推送 → artifact → 手动 Release

1. **打 tag 并推送**（维护者外部动作，本仓库/本次任务不执行）：
   `git tag v0.58.0 && git push origin v0.58.0`（tag 名须匹配 `v*`；**仅从 CI 绿的 main 打 tag**——
   release job 只做快速门禁/冒烟 + 打包，不含全量回归，回归由 ci.yml 在 main 上把关）。
2. **Actions 自动打包**：`.github/workflows/release.yml` 的 `package` job（ubuntu-latest + Node 20）
   依次执行：
   - CLI 冒烟：`node bin/ming.js version` + `node bin/ming.js run examples/hello.ming`；
   - 版本一致性校验：`package.json` 与 `bin/ming.js` 的 `VERSION` 一致；
   - 零 npm 依赖校验：`dependencies` / `devDependencies` 必须为空；
   - 文档/台账快速门禁：`node tests/docs_check.mjs` + `node tests/known_defects.mjs`
     （检查文档数字/版本锚点与已知缺陷台账，非全量回归）；
   - 打包：
     ```bash
     zip -r "dist-release/ming-${{ github.ref_name }}.zip" \
       bin src tools skills scripts tests examples docs \
       GUIDE.md README.md README.en.md README.plain.md AGENTS.md \
       LICENSE SECURITY.md CONTRIBUTING.md CHANGELOG.md package.json \
       -x "*.ming-cache/*" "*.zcode/*" "*ming-cc-out/*" "*dist/*"
     ```
   - zip 清单核对：`unzip -l` 打印清单，并以 `unzip -Z1` 逐项断言关键文件存在：
     `bin/ming.js`、`src/checker.js`、`tools/mingkit.ming`、`skills/ming/SKILL.md`、
     `GUIDE.md`、`README.md`、`README.en.md`、`README.plain.md`、`AGENTS.md`、
     `LICENSE`、`SECURITY.md`、`CONTRIBUTING.md`、`CHANGELOG.md`、`package.json`；
   - 校验和：在 `dist-release/` 内执行
     `sha256sum "ming-${{ github.ref_name }}.zip" > SHA256SUMS`（文件名不含目录前缀）；
   - 上传 workflow artifact：`actions/upload-artifact@v4`，artifact 名 `ming-<tag>`
     （tag 本身带 `v`，命名不再重复加 v），内容为 zip 与 `SHA256SUMS`。
3. **维护者手动创建 GitHub Release**（外部动作，本仓库/本次任务不执行）：在 GitHub Releases 页以该
   tag 创建 Release，并把 artifact zip 与 `SHA256SUMS` 附为资产；用户下载后可校验：
   ```bash
   sha256sum -c SHA256SUMS
   unzip -l ming-<tag>.zip
   ```

**为何不自动创建 Release**：常见 gh-release 类 action（如 `softprops/action-gh-release`）均为第三方社区
action，违反本仓库“只用官方 action”纪律（ci.yml 同款约束）；自动化的收益不值得引入第三方供应链面。
手动创建 Release 只需一次点击 + 拖拽上传 zip 与 `SHA256SUMS`。

**为何不自动发布 npm**：release workflow **不包含** `npm publish`、registry 配置或发布 token；
只产出 GitHub workflow artifact。参见下文“npm 发布状态”。

## 包内容物（与 release.yml 实际一致）

- **包含**：
  - `bin/`（CLI 与运行时）、`src/`（编译器全量源）、`tools/`（自举工具）、
    `skills/`（`README.md` + `ming/SKILL.md` Agent Skill）、`scripts/`（SEA/eval/playground 等脚本）、
    `tests/`（回归与独立测试）、`examples/`（示例）、`docs/`（文档全量）；
  - 根文档/治理：`GUIDE.md`、`README.md`、`README.en.md`、`README.plain.md`、`AGENTS.md`、
    `LICENSE`、`SECURITY.md`、`CONTRIBUTING.md`、`CHANGELOG.md`、`package.json`（零依赖，仅版本/元数据）。
- **排除**：`.ming-cache/`（构建缓存）、`.zcode/`（会话工件）、`ming-cc-out/`（C 后端输出）、
  `dist/`（AOT/Web/native/SEA 等本地产物；不包含任何预编译二进制）。
- **不包含**：`node_modules/`、Git 历史、`dist/sea/ming.exe` 等本机构建产物、任何交叉编译目标产物。

解包后即用：`node bin/ming.js run examples/hello.ming`（要求 Node ≥ 18，零 npm 安装步骤）。
zip 是**源码+脚本+文档+测试**分发包；原生可执行文件需在目标环境自行用 `ming cc` / `ming build --target native`
/ `scripts/build-sea.mjs` 构建（限制见 [cross-compile.md](cross-compile.md)）。

## npm 发布状态（明确：未发布）

- **当前状态**：**NOT published / 未在公共 npm registry 上发布**。仓库没有任何自动 `npm publish` 流程、
  registry/token 配置或发布记录；release.yml 不上传 npm。本地仅做过离线 `npm pack --dry-run` 检查。
- **打包元数据**：`package.json` 保持零运行时依赖、版本不因 P3-B 变更；`files` 已包含
  `bin/`、`src/`、`tools/`、`scripts/`、`docs/`、`examples/`、`skills/` 与根文档/治理文件
  （`GUIDE.md`、`README.md`、`README.en.md`、`README.plain.md`、`AGENTS.md`、`LICENSE`、
  `SECURITY.md`、`CONTRIBUTING.md`、`CHANGELOG.md`）。`npm pack --dry-run` 本地实测会列出
  `bin/ming.js`、`skills/ming/SKILL.md`、`AGENTS.md` 与全部治理/文档文件，使 README 中的
  `skills/`、`AGENTS.md` 链接在包内可解析。
- **剩余限制**：
  - `tests/` **不在** npm tarball 中（包清单有意不包含测试套件）；需要跑回归请使用 GitHub Release zip
    或仓库源码。
  - 未声明 `private`/`publishConfig`/发布 token；包名 `ming-lang` 在公共 registry 的可用性、
    许可证表述（`SEE LICENSE IN LICENSE`）与是否发布均需**维护者决定**。
  - 若未来决定发布，需由维护者在具备凭据的环境显式执行 `npm pack` / `npm publish --dry-run` /
    `npm publish` 并在全新环境复核安装；**本仓库与本次任务不执行该外部动作**。

## 校验与本地可复现检查

本地（不触发外部发布）可执行：

```bash
node bin/ming.js version && node bin/ming.js run examples/hello.ming   # workflow 冒烟等价
node tests/docs_check.mjs && node tests/known_defects.mjs              # workflow 快速门禁
npm pack --dry-run --json | node -e "..."                              # 离线检查 npm 文件清单
node bin/ming.js cc --target-list                                      # 交叉目标列表
```

GitHub workflow 本身只在 tag 推送或手动 dispatch 时于 GitHub Ubuntu runner 运行；本地验证为静态检查
（§62 v58.34 扩展断言 zip 内容/关键文件/SHA256SUMS/官方 action/零依赖/不自动发布）+ 等价命令，**不**声称
已在本地执行 Release workflow 或创建 GitHub Release。

## 分发渠道状态一览

| 渠道 | 状态 | 说明 |
|---|---|---|
| GitHub Release zip + `SHA256SUMS` | 手动（维护者） | release.yml 只产 artifact；无预编译二进制；需手动创建 Release |
| npm registry | **未发布** | 仅本地 `npm pack --dry-run`；需维护者决定 + 凭据后另行发布 |
| SEA 单可执行 | 仅宿主本地构建 | Node ≥ 20.12；postject 可能需网络/安装；无交叉编译；`perf` 不支持；`dist/sea/` 是本机忽略产物，不是发布物 |
| `ming cc --target` 交叉编译 | 仅 C 静态子集 | 7 个 triple；需外部交叉工具链（`MING_CROSS_CC` / zig / `<triple>-gcc` 等）；不自动下载工具链；仓库不附带产物 |
| `ming build --target native` | 仅宿主本机 | C 静态子集；无交叉、无 `--static` |
| `ming build --target web` / playground | 本地静态产物 | 生成离线静态站点/playground；不提供在线托管或部署 |

详见 [cross-compile.md](cross-compile.md)、[sea.md](sea.md)、[native-target.md](native-target.md)、
[web-target.md](web-target.md)。

## 本地分发替代方案

- **`ming build`**：产出 `dist/` 字节码 AOT 产物（v0.49 起内容寻址缓存），适合同语言版本间快速分发项目。
- **`ming cc`**：编译为原生可执行文件（需 gcc/clang，见 `docs/capabilities.md` 的 unsafe/C 支持行），
  适合无 Node 环境的目标机；交叉目标用 `ming cc --target <triple>`（见 [cross-compile.md](cross-compile.md)）。
- **`scripts/build-sea.mjs`**：宿主平台 Node SEA 单可执行（见 [sea.md](sea.md)），不用于跨平台分发。

## 零 npm 纪律

工具链与运行时保持 Node ≥ 18 零依赖（仓库根 AGENTS.md 硬规则 3）：`package.json` 不得出现
`dependencies`/`devDependencies`；release.yml 的零依赖校验步骤会在发现依赖时使打包失败。
