# 跨编译与分发限制（`ming cc --target` / native / SEA）

> 本文如实登记 Ming 的跨编译能力与本地分发边界（P3-B）。**仓库不附带预编译二进制，也没有自动发布
> npm 包或各平台可执行文件的 workflow**；所有构建都需要在目标环境或带有外部工具链的本机执行。
> 相关文档：[release.md](release.md)（发布包与 npm 发布状态）、[sea.md](sea.md)（Node SEA 单可执行）、
> [native-target.md](native-target.md)（`ming build --target native`）、[web-target.md](web-target.md)（`--target web`）。

## 1. `ming cc --target <triple>`（C 后端交叉编译）

实现：`src/crosstarget.js`（纯函数 + 可注入 probe，测试 §146）与 `bin/ming.js` 的 `cmdCC`。

```bash
node bin/ming.js cc --target-list                 # 列出支持目标与宿主目标
node bin/ming.js cc --target-list --json          # {ok:true,host,targets:[{target,os,arch,abi,exeSuffix,desc,host}]}
node bin/ming.js cc --emit-c f.ming --out out     # 只发射 C 源；忽略 --target，不要求交叉工具链
node bin/ming.js cc f.ming --target x86_64-linux-gnu --no-run   # 只构建不运行（交叉产物通常不能在宿主运行）
node bin/ming.js cc f.ming --target x86_64-linux-musl --static --no-run
```

### 支持的目标（共 7 个：6 个必需目标 + `x86_64-linux-musl`）

| triple | os / arch / abi | 输出后缀 | 说明 |
|---|---|---|---|
| `x86_64-windows-gnu` | windows / x86_64 / gnu | `.exe` | Windows x64（MinGW-w64 GNU ABI；Win x64 宿主目标） |
| `i686-windows-gnu` | windows / x86 / gnu | `.exe` | Windows x86（MinGW-w64 GNU ABI） |
| `x86_64-linux-gnu` | linux / x86_64 / gnu | 无 | Linux x64（glibc） |
| `aarch64-linux-gnu` | linux / aarch64 / gnu | 无 | Linux arm64（glibc） |
| `x86_64-linux-musl` | linux / x86_64 / musl | 无 | Linux x64（musl；static-friendly） |
| `x86_64-macos` | macos / x86_64 / none | 无 | macOS x64（需要 SDK/clang 或 zig） |
| `aarch64-macos` | macos / aarch64 / none | 无 | macOS arm64（需要 SDK/clang 或 zig） |

宿主目标由 `process.platform` / `process.arch` 推导（win32 x64/ia32、linux x64/arm64、darwin x64/arm64；
其它平台为 `null`，不在支持列表）。

### 工具链选择优先级（`resolveCrossCC`）

1. **`MING_CROSS_CC`**：最高优先，任意目标（含宿主）强制使用且不探测；`MING_CROSS_CC_FLAGS` 按空白
   切分为附加参数。
2. **同宿主目标**：`MING_CC` → PATH 中的 `gcc` / `clang` / `cc` → 已知便携位置（`C:/w64devkit/bin/gcc.exe` 等）。
3. **交叉目标（非宿主；`MING_CC` 不用于交叉目标）**：`zig cc -target <triple>` → `<triple>-gcc`
   （Windows 别名 `x86_64-w64-mingw32-gcc` / `i686-w64-mingw32-gcc`）→ `<triple>-clang`。

找不到工具链或未知目标：exit 1，具名错误列出已尝试的编译器、宿主目标、`Fix` 与 `--target-list`；
`--json` 为 `{ok:false,error}`，**不创建输出目录、不产半成品 exe**。`--target` 缺值或写成单横线
`-target` 同样具名 exit 1，不静默回落本机编译。解析与 CLI 形态测试见 §146（v146.1–v146.19）。

### 限制（诚实登记）

- **仅 C 后端静态子集**：与普通 `ming cc` 同一 `emitC` 资格/发射单源；子集外程序具名
  `C1 不支持该程序形态:<原因>` exit 1。`wasm` / `web` / `native` 目标不支持交叉编译。
- **不自动下载工具链**：`zig` / 交叉 `gcc` / `clang` / macOS SDK 需调用方预先安装并通过 `PATH` 或
  `MING_CROSS_CC` 提供；仓库与 Release zip 不含交叉工具链或预编译产物。
- **交叉产物通常不能在宿主直接运行**：请用 `--no-run`；未加 `--no-run` 时若产物无法在宿主执行，会
  具名提示并 exit 1（不静默当作成功）。
- **`--emit-c` 只发射 C 源并忽略 `--target`**：不要求交叉工具链；同一输入发射结果与不带 `--target`
  的 `--emit-c` 逐字节相同（§146 v146.16）。真正编译才解析目标与工具链。
- **`--static`** 原样传给目标编译器（`-static`），是否可用取决于工具链（`x86_64-linux-musl` 更友好）；
  编译器失败时透传其 stderr 并 exit 1。
- **macOS 目标**需要 SDK/clang 或 zig；本仓库测试用注入 probe 覆盖解析逻辑，并用空 PATH 验证缺失
  工具链的具名失败；**本次任务未实际构建、验证或分发任何交叉编译目标产物**（需外部安装对应工具链）。
- `ming build --target native` 是**宿主本机**构建：使用本机 `MING_CC` / PATH gcc/clang，不支持
  `--target <triple>` / `--static`（详见 [native-target.md](native-target.md)）。

## 2. Node SEA 单可执行的分发限制

实现与完整说明见 [sea.md](sea.md)。

- **仅宿主平台（host-only）**：SEA blob 与复制的 `node` 可执行文件必须同版本/同平台/同架构；
  `scripts/build-sea.mjs` 没有交叉编译 SEA 的选项。要为 Linux/macOS 产出单文件可执行，必须在对应
  宿主上构建（当前仓库**没有** SEA CI/release job）。
- **Node ≥ 20.12**：需要 `node:sea`；本机实测 Node v24.11 win32-x64，Node ≥25.5 的 `--build-sea`
  内置路径按官方文档实现但本机未实跑。
- **postject（旧路径构建期可选工具）**：不进 `package.json`、不是运行时依赖；未安装且缓存缺失时脚本可能
  自动 `npm install --no-save ... postject@1.0.0-alpha.6`（需要 npm + 网络），或由 `MING_POSTJECT` /
  `PATH` / `.ming-cache/sea-tools` 提供。
- **不支持 `perf`**：SEA 下 `process.execPath` 是 `ming.exe` 而非 Node，`perf` 以具名错误 exit 1；
  其它命令支持面见 `docs/sea.md` §6（`init`/`bridge` 等未系统测试）。
- **未签名**：产物是改写后的 Node 可执行文件，无有效代码签名；不是代码保护/混淆。
- **本地 `dist/sea/ming.exe` 不是发布物**：该路径已被 `.gitignore` 忽略，只是本机构建产物（版本可能
  落后于当前源码，本机实测曾为旧版）；**不在 Release zip、npm tarball 或任何发布渠道中**。

## 3. 其它分发形态与状态

| 形态 | 状态 / 限制 |
|---|---|
| GitHub Release zip | 手动创建；仅源码+脚本+文档+测试（见 [release.md](release.md)），**无预编译二进制** |
| npm 包 | **未发布**到公共 registry；`package.json` `files` 已含 `skills/` 与 `AGENTS.md`，仅做过本地 `npm pack --dry-run`；实际发布需维护者决定 + 凭据（见 [release.md](release.md)） |
| `ming cc --target` 交叉产物 | 仅 C 静态子集；需外部交叉工具链；仓库不提供/未发布预编译目标产物 |
| SEA 单可执行 | 仅宿主构建；Node ≥ 20.12；postject 可能需网络安装；`perf` 不支持；无 SEA release job |
| `ming build --target native` | 仅宿主本机、C 静态子集；无交叉、无 `--static`、无缓存（[native-target.md](native-target.md)） |
| `ming build --target web` | 离线静态站点产物；`scripts/build-playground.mjs` 可生成静态 playground，但**在线托管/部署未提供**（[web-target.md](web-target.md) §12） |

验证命令（不触发任何外部发布）：`node bin/ming.js cc --target-list`、
`node tests/run.mjs --parallel`（含 §146/§153/§154）、`node tests/sea_test.mjs`。
