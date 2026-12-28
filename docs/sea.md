# Ming SEA 单可执行(plan.md §27.3)

把 Ming CLI(`bin/ming.js` + `src/*.js`)打成**一个** Node SEA(Single Executable
Application)可执行文件:`dist/sea/ming.exe`。不需要目标机安装 Node,也不需要在
旁边放仓库源码就能跑 `version` / `run` / `check` / `test` / `fmt` / `doc` / `api` /
`explain` / `effects` / `lsp` / `repl` 等核心命令(支持面见下表)。

实现文件:

| 文件 | 作用 |
|---|---|
| `scripts/esm-bundle.mjs` | 自写零依赖 ESM→CJS 单文件打包器(含 JS 词法遮蔽器/模块图/SCC 循环处理) |
| `scripts/build-sea.mjs` | 构建脚本:打包 → 内嵌资源 → SEA blob → 注入(postject 或 Node ≥25.5 内置 `--build-sea`)→ 冒烟 → 原子落盘 |
| `tests/sea_test.mjs` | 独立测试(默认实跑构建 + 与 `node bin/ming.js` 逐字节对照 + 无仓库环境 + 支持面;可选 `--bench` 测量) |
| `dist/sea/ming.exe` | 构建产物(本机生成,**不入库**;`dist/sea/.gitignore` 忽略本目录,根 `.gitignore` 未含 `dist/`) |

> **分发状态（P3-B）**：SEA 仅支持**宿主平台**本地构建，没有跨平台/交叉编译，也没有 SEA release job；
> 仓库与 Release zip **不包含**预编译 SEA 二进制。本机 `dist/sea/ming.exe` 是 `.gitignore` 忽略的
> 本地构建产物（版本可能落后于源码，本机实测曾为旧版），**不是发布物**。完整分发限制与其它渠道状态见
> [cross-compile.md](cross-compile.md) 与 [release.md](release.md)。

## 1. 前置条件

- **Node.js ≥ 20.12**(需要 `node:sea` 的 `isSea()` / `getAsset()`;本机实测
  **v24.11.0 win32-x64**)。Node 24 只有 `--experimental-sea-config`(生成 blob),没有
  内置注入;Node ≥ 25.5 新增 `--build-sea <config>` 内置注入,脚本检测到
  `node --help` 含 `--build-sea` 时优先走内置路径(本机 24.11 无此旗标,内置路径按
  Node 官方文档实现但**未在本机实跑**,见 §7)。
- **构建期工具 postject**(仅旧路径需要;Node ≥25.5 不需要):
  - 官方文档: <https://nodejs.org/api/single-executable-applications.html>(实测拉取
    v24.24 页面;本机 24.11 行为一致),参考实现 `nodejs/postject`。
  - **不进 `package.json`**,不是运行时依赖;构建脚本解析顺序:
    1. 环境变量 `MING_POSTJECT`(可指向 postject 可执行文件,或 npm 包里的
       `node_modules/postject/dist/cli.js`);
    2. `PATH` 中的 `postject`(`postject.exe` / `postject.cmd`);
    3. 仓库缓存 `.ming-cache/sea-tools/node_modules/postject/dist/cli.js`
       (`.ming-cache/` 已 gitignore);
    4. 都没有时自动执行
       `npm install --no-save --no-audit --no-fund --prefix .ming-cache/sea-tools postject@1.0.0-alpha.6`
       (需要 npm + 网络;失败则具名 `[E_NO_POSTJECT]` 并给出手动安装建议:
       `npm i -g postject@1.0.0-alpha.6` 或设置 `MING_POSTJECT`)。
  - 实测 `npm view postject version` = `1.0.0-alpha.6`(可获取);本机把 postject 装在
    `.ming-cache/sea-tools`(2 个包,约 1.4 s)。
  - 注入命令(Windows):
    `postject <exe> NODE_SEA_BLOB <blob> --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2`
    (macOS 追加 `--macho-segment-name NODE_SEA`)。postject 会打印
    `warning: The signature seems corrupted!` —— 改写 PE 未重签的预期警告,exit 0,
    本机可正常运行,不需要 signtool。
- 构建期间会写 `.ming-cache/`(postject 缓存、`--bundle-only` 默认输出等),这些都被
  `.gitignore` 忽略。

## 2. 构建与用法

```bash
# 完整构建(默认 dist/sea/ming.exe;本机约 27 s,其中 postject 注入约 22-24 s)
node scripts/build-sea.mjs

# 指定输出
node scripts/build-sea.mjs --out dist/sea/ming.exe

# 只打包成 CJS 单文件(不生成 blob/不注入;可直接用 node 运行,调试/无 postject 环境)
node scripts/build-sea.mjs --bundle-only --out .ming-cache/sea/ming.bundle.cjs
node .ming-cache/sea/ming.bundle.cjs version

# 选项
node scripts/build-sea.mjs --no-code-cache        # 关闭 useCodeCache(见 §5)
node scripts/build-sea.mjs --code-cache           # 强制开启(不做自动回退)
node scripts/build-sea.mjs --help
```

构建步骤(脚本打印每步耗时/大小):

1. 检查 Node 版本与 `node --help` 能力(不满足 → `[E_NO_NODE]` / `[E_NO_SEA_FLAG]`);
2. 收集内嵌资源(`src/**/*.js`、`tools/**/*.ming`、`bin/ming.js`、`package.json`、
   `examples/hello.ming`,按内容计算 16 位 hash);
3. `scripts/esm-bundle.mjs` 把 29 个模块打成约 2.08 MB 的 `bundle.cjs`(语法自检通过才继续);
4. 写 `sea-config.json`(`main` = bundle,`output` = blob,`assets` = 资源映射,
   `disableExperimentalSEAWarning: true`,默认 `useCodeCache: true`);
5. `node --experimental-sea-config=sea-config.json` 生成 blob(本机约 4.39 MB,约 0.4 s);
6. 复制当前 `node.exe` 到临时目录 → postject 注入(约 22-24 s);
7. 冒烟:`<tempExe> version` 必须通过;**并且**跑一个临时 `run --host` 程序验证
   `useCodeCache` 下主脚本内的原生 `import()` 仍工作(见 §5);
   `useCodeCache=true` 若构建或冒烟失败会自动回退 `useCodeCache=false` 重试一次;
8. 全部通过后才把临时 exe 复制到 `<out>.tmp-<pid>` 再 rename 成目标(同目录原子替换);
   任何步骤失败 exit 1(具名 `[E_...]`),不产生半成品,临时目录在 `finally` 清理。

`--out` 默认:win32 → `dist/sea/ming.exe`;其他平台 → `dist/sea/ming`。

### 运行

```bash
dist/sea/ming.exe version
dist/sea/ming.exe run path/to/prog.ming
dist/sea/ming.exe check path/to/prog.ming --json
```

SEA 可执行文件与 `node bin/ming.js` 的命令行接口一致(参数从第一个用户参数开始)。

## 3. 产物与体积(本机实测)

本机实测构建输出(2026-12-18,Node v24.11.0 win32-x64,`useCodeCache=true`):

| 项 | 数值 |
|---|---|
| `dist/sea/ming.exe` | **90.22 MB**(94,597,632 B) |
| 本机 `node.exe` | 85.71 MB(89,872,896 B) |
| SEA 增量 | **+4.51 MB**(bundle 2.08 MB + assets 2.28 MB 压缩进 blob + code cache) |
| SEA blob | 4.39 MB(`useCodeCache=true`;`--no-code-cache` 时 4.36 MB) |
| CJS bundle | 2.08 MB / 29 个模块(入口 + 27 个 src + 新 `checkcache.js`) |
| 内嵌 assets | 51 个文件,2.28 MB(src 28 个 js、tools 20 个 ming、bin/ming.js、package.json、examples/hello.ming) |
| postject 注入耗时 | 约 22-24 s(防病毒/磁盘负载会波动) |
| 完整构建耗时 | 约 27 s(含打包 ~1.2 s、blob ~0.4 s、冒烟) |

> 体积随源码增长而变化;以构建脚本当次打印与 `tests/sea_test.mjs --bench` 实测为准。
> SEA 仍是 **Node 运行时**:产物 = node.exe + 注入的 blob;它不会比 node.exe 小,
> 换来的是单文件分发 + 不需要目标机仓库/Node 安装。

## 4. 打包器做法(`scripts/esm-bundle.mjs`)

Node 24 SEA 的注入主脚本只支持 **CommonJS**(官方文档:“currently only supports
running a single embedded script using the CommonJS module system”)。Ming CLI 是
ESM(`"type":"module"`),因此打包器把每个模块包成注册表里的一个函数:

```js
const __defs = {
  "bin/ming.js": async function (__ming_exports, __ming_require, __ming_export, __ming_metaUrl) { ... },
  "src/diag.js": function (...) { ... },
  ...
};
```

改写的语法形态(均为本仓库实际出现的形态):

- **静态 import**:`import * as ns from 'node:path'` → `const ns = __ming_require('node:path')`;
  `import { a, b as c } from './x.js'` → `const { a, b: c } = __ming_require('src/x.js')`;
  `import 'x'` 支持;默认导入形态也有实现但本仓库未用。相对说明符解析为模块 id;
  `node:*` 内建走原生 `require`(SEA 注入脚本可 `require` 全部内建)。
- **export**:
  - `export function/class/const/let/var` 去掉 `export` 关键字;`export { ... }`(仅
    `src/lsp.js` 末尾一处)整句移除;
  - 每个导出名在模块体末尾注册 getter:`__ming_export('NAME', function(){ return NAME; })`
    (`Object.defineProperty(exports, NAME, {get})`),保留 ESM 风格的 live binding;
  - 本仓库没有 `export default` / `export *` / `export { } from`;遇到则**具名报错**
    (`不支持的 export 形态`),绝不静默产错。
  - 注意 `src/interp.js:222` 有 `export // 注释\nfunction jsonText` 的写法(注释把
    `export` 与 `function` 隔开),打包器按 masked 源码跳过空白/注释,正确识别为
    `export function jsonText`。
- **动态 import()**:
  - 字面量 `import('../src/x.js')` → `Promise.resolve(__ming_require('src/x.js'))`;
    `import('node:child_process')` 同理走内建;
  - 非字面量 `import(pathToFileURL(abs).href)`(`loadHostModule` 的 `--host` 模块载入)
    保持原生 `import()`,不参与打包。
- **`import.meta.url`** → 每模块的虚拟 URL 字符串 `__ming_metaUrl`,即
  `pathToFileURL(path.join(<root>, <模块 id>))`。`bin/ming.js` 的
  `__dirname = dirname(fileURLToPath(import.meta.url))` 因而是 `<root>/bin`,
  `src/interp.js` 的 `SRC_DIR` 是 `<root>/src`,`src/manifest.js` 的 `REPO_ROOT` 是
  `<root>`,`src/repl.js` / `src/webtarget.js` 读 `<root>/package.json`。
  这里 `<root>` 是 §5 的运行时根(SEA 下为内嵌资源解包目录;用 node 直接跑 bundle
  或 `--bundle-only` 时为仓库根)。
- **入口顶层 await**:`bin/ming.js` 末尾有 `await main()`;入口模块函数写成 `async function`,
  启动器调用后把返回的 Promise 挂 `.catch(e => process.nextTick(() => { throw e; }))`,
  未捕获错误仍以 uncaught exception(exit 1)呈现。其余 28 个模块无顶层 await。
- **ESM 循环导入**:`src/compiler.js` ↔ `src/opt.js`(compiler 导入 `optimize`,opt 导入
  `OP`/`BIN`;opt 有注释说明依赖 live binding、只在函数体内读)。打包器用 Tarjan
  强连通分量找出同一 SCC 内的静态 import(循环边),把这条边上的 import 语句从模块
  顶部移到模块体末尾(getters 注册之后)再 `__ming_require`;这样 `opt.js` 解构
  `OP`/`BIN` 时 compiler 的常量已初始化,`optimize` 在 compiler 侧也可见。
  (真正的 ESM 是依赖先求值 + live binding;这里用「延迟循环边 require + getter
  导出」达到等价效果,本仓库 29 个模块的实测回归与对比测试全绿。)
- **不误伤字符串/注释/模板/正则**:`maskNonCode()` 是一个小型 JS 词法遮蔽器(字符串、
  模板原文、注释、正则字面量 → 空格,保留换行和长度;`${...}` 表达式内部仍按代码扫描)。
  这点是必需的:`bin/ming.js` 内生成 Web 运行时的字符串里有
  `await import('./runtime/checker.js')` 与 `import.meta.url`(产物文本,不是打包器输入)。
  所有 import/export/import.meta 粗匹配都先检查 masked 对应位置是否仍是代码字符。
- **自检**:生成后 `new vm.Script(code)` 只编译不执行,任何漏改的 ESM 语法/模板误伤
  都会在构建期抛 `MING_SEA_BUNDLE_SYNTAX`。

运行时(打包后的 `__ming_require`):按模块 id 缓存 `{exports}`;模块函数以普通函数
调用(严格模式由文件顶部 `'use strict'` 打开,`this` 为 undefined);`node:*` 与
`node:module` 的 builtin 名单走原生 require。`__extractAssets` 等运行时辅助见 §5。

### 打包器限制(诚实边界)

- 只支持本仓库实际使用的 import/export 形态;`export default`、`export *`、`export {} from`、
  裸包名(`import x from 'lodash'`)会具名失败。新增语法若未覆盖,构建期报错而不是产出坏包。
- 具名 import 被转成解构快照(`const { a } = require(id)`):对 const/function/class 且不重赋值的
  导出等价;若未来导出可变 `let` 且导入方依赖跨模块 live 更新,需要改写导入方。
- 同一 SCC 内的循环边 import 延后到模块末尾;若该模块在顶层(初始化期)读取循环依赖的
  绑定,会得到 TDZ ReferenceError(本仓库的 compiler↔opt 不这样做)。新增循环依赖需
  跑 `node tests/sea_test.mjs` / 回归确认。
- 非字面量 `import()` 保留原生;若目标环境(Node 版本/平台)因 `useCodeCache` 等导致
  原生 import() 不可用,`--host` 会失败 —— 构建期 `--host` 冒烟未通过会自动回退
  `useCodeCache=false`。

## 5. 资源/路径策略(内嵌 + 临时根解包)

**选择**:不要求用户把仓库文件放在 exe 旁边,而是把所需仓库资源**内嵌为 SEA assets**,
运行时按内容哈希解包到一个临时根目录,`import.meta.url` 都指向这个根。原因:
`bin/ming.js`(以及 `src/manifest.js`/`repl.js`/`webtarget.js`/`interp.js` 的 worker)
会按仓库布局用 `__dirname/..`、`import.meta.url` 读文件;只改 `__dirname` 到 exe 目录
会让 `tools`/`build`/manifest 指纹/worker 源码等都失效。内嵌后**零仓库依赖**也能覆盖
这些命令,且 `dist/sea/ming.exe` 单独拷到别处即可用。

### 内嵌清单(构建时收集,共 51 个)

- `src/**/*.js`(全部源模块;供 build 复制 runtime、manifest 的 pass_hash 源码指纹、
  interp 的 worker `SRC_URL` 载入、`spawn`/`spawn_all`、`std.net.serve`)
- `tools/**/*.ming`(20 个自举工具;`ming tools ...` 从 `<root>/tools` 读取)
- `bin/ming.js`(build 的 `compilerSourceHash()` 读 `<root>/bin` 与 `<root>/src`)
- `package.json`(doctor 版本比对、repl 横幅版本、webtarget 版本)
- `examples/hello.ming`(占位示例;很小)

**刻意不内嵌**:`tests/docs_check.mjs` 及文档树。`doctor` 因此把 `docs_check` 标为
`warn`(detail: `tests/docs_check.mjs 不存在(跳过)`),不会 fail;`doctor` 仍 exit 0
(`ok: true`)。若想跑完整 docs_check,可设置 `MING_SEA_ROOT=<完整仓库根>` 让根指向仓库
(见下)。

### 解包机制

- 目标目录:`os.tmpdir()/ming-sea/<assetHash16>`(hash = 资源键+内容 sha256 的前 16 位;
  本机实测 hash 例:`a7aa9c937d7e3a84`,随源码变化)。
- 标记文件 `<root>/.ming-sea-root.json`(hash/count/schema)。启动时若标记存在直接用;
  否则把每个 asset 用 `node:sea.getAsset(key)` 取原始字节写入
  `<root>.tmp-<pid>-<time>-<rand>/`,写标记,再 `rename` 成 `<root>`(并发/残留时
  检查并清理,失败抛 `MING_SEA_ASSETS` 具名错误)。写入是原始的 Buffer 字节,保证
  `src`/`bin` 源码指纹与仓库字节一致。
- 根目录优先级:`MING_SEA_ROOT` 环境变量(绝对化) > SEA 解包根 > 非 SEA(直接跑
  bundle / `--bundle-only`)时为构建时的仓库根(嵌入在 bundle 里的 `__DEV_ROOT`)。
- `MING_SEA_DEBUG=1`:向 stderr 打一行
  `[sea] isSea=true root=<root> node=v24.11.0`,便于确认/测试(默认零输出)。
- 冷启动代价:首次运行需解包 51 个文件(本机实测冷解包+`version` 约 0.7–1.0 s,受机器负载
  影响,仅参考);之后每次只做一次 `existsSync(marker)`。解包根按 hash 复用;清理可删
  `%TEMP%/ming-sea`(`$TMPDIR/ming-sea`)。旧 hash 目录不会自动清理。
- `MING_SEA_ROOT=<目录>` 覆盖可用于:把 exe 指向一个真实仓库(如 `C:\code\aicode`)以
  实时读仓库文件、跑 docs_check;或指向空目录做"资源缺失降级"实验。**不要指向不可信目录**
  (它会让 exe 执行那里的 tools/*.ming 等资源)。

### `process.argv` / 入口守卫适配(不改 `bin/ming.js`)

- Node 24 SEA 的 `process.argv` 是 `[exe, exe(占位脚本路径), ...用户参数]`。打包入口
  在加载 bin 之前规范化:`argv[1] = <root>/bin/ming.js`(虚拟入口),用户参数保持在
  index ≥2。这样 `bin/ming.js` 的 `process.argv.slice(2)` 与 `__isCliEntry()`
  (比较 `argv[1]` 与 `import.meta.url` 的 realpath)都按原样工作。
- 若第一个用户参数看起来是脚本路径(`*[\\/]bin[\\/]ming\.js` 或等于虚拟入口),先剥掉
  再规范化 —— 这是给 `ming perf` 那类以 `[exe, mingPath, ...]` 形式 spawn 自己的子进程
  留的口子(不过 perf 仍因 `node -e 0` 不可用,见下表)。
- 非 SEA(直接 `node bundle.cjs ...`):`argv[1]` 换成虚拟入口(仍保留用户参数从 index 2 起)。
- 环境变量不重写;`MING_*` 行为保持。

## 6. 支持面(本机实跑,逐字节对照 `node bin/ming.js`)

`tests/sea_test.mjs` 46 条断言(见 §8)全部通过;以下均在**临时空目录/临时项目**、
exe 单独拷贝或默认位置实跑(不是只看 `version`):

| 命令/能力 | SEA 独立运行 | 说明 / 实测 |
|---|---|---|
| `version`、`--version`、`--help` | ✅ | 输出与 `node bin/ming.js` 逐字节一致 |
| `run <file>`(默认 VM+wasm、`--tree`) | ✅ | hello 程序输出 `55`;与 node 基准一致 |
| `check <file>`(含 `--json`、非法程序 exit 1+诊断) | ✅ | 与基准 stdout/stderr/exit 逐字节一致 |
| `test <file>` | ✅ | 与基准一致 |
| `fmt <file>`、`fmt --check` | ✅ | 与基准一致 |
| `doc <file> --json` | ✅ | 与基准一致 |
| `api`、`api std.str --json` | ✅ | 与基准一致 |
| `explain <file>:<line>:<col> --json` | ✅ | 与基准一致 |
| `effects <file> --json` | ✅ | 与基准一致 |
| `lsp`(stdio JSON-RPC) | ✅ | initialize/shutdown/exit 输入下输出与基准一致 |
| `repl`(stdin 脚本) | ✅ | 横幅版本读 `<root>/package.json`;与基准一致 |
| `tools --list`、`tools wc ...`(以及任意内嵌 tools) | ✅ | tools 源来自解包 `<root>/tools`;与基准一致 |
| `run --host <module.mjs>` | ✅ | 原生 `import()` 载入宿主模块;与基准一致;`useCodeCache=true` 下本机实测可用(构建期冒烟) |
| `run <使用 std.sync.spawn/spawn_all 的程序>` | ✅ | worker eval 内 `import(workerData.checkerUrl)` 从解包 `<root>/src` 载入;与基准一致 |
| `check --proof-format smt-lib`、`--proof-manifest` | ✅ | 输出与基准一致,manifest 随 pass_hash(读解包 src)与基准**逐字节一致**;`--proof-format cert` 也实跑输出与基准相同(未纳入测试断言) |
| `cc <file> --emit-c --out <dir>` | ✅ | 发射的 `.c` 与基准逐字节一致(测试断言);真正调用 C 编译器未在测试中覆盖(需 gcc,本机在 `C:/w64devkit/bin/gcc.exe`;二进制探测/子进程路径逻辑未改) |
| `build`(项目模式) | ✅ | 临时项目 `build --json` 成功→`dist/ming-app.mjs` + `dist/runtime/*` 可 `node` 运行输出 `5`→二次构建 `cache_hit=true` 且 build_key 相同 |
| `doctor`、`doctor --json` | ✅(带告警) | exit 0、`ok:true`;node/ming/core/wasm 等 ok;`docs_check` 为 `warn`(未内嵌 docs,跳过);`manifest` 按当前目录有无 ming.toml |
| `perf` | ❌ 不支持 | 见下;SEA 下具名失败 exit 1,`--json` 输出 `{ok:false,error:"perf 测量失败:node -e 0 失败(...)"}`,文档登记 |
| `init` / `bridge` / `--stub` 等其余命令 | 未在 SEA 下系统测试 | 纯 JS 路径理论可用,但不在此承诺;需要时以 `node bin/ming.js` 为准或补测试 |

### 为什么 `perf` 不支持

`src/perf.js` 的 `measurePerf` 把 `process.execPath` 当 Node 用:
`node_boot_ms` 跑 `process.execPath -e 0`;并 spawn `[mingPath, 'version']` /
`[mingPath, 'run', 'examples/hello.ming']`(其中 `mingPath = <root>/bin/ming.js`)。
在 SEA 里 `process.execPath` 是 `ming.exe`,不是 Node:`ming.exe -e 0` 被 CLI 当成
未知命令(打印 usage、exit 1),于是 `perf` 在第一个指标 `node -e 0` 就报
`perf 测量失败`。即使 `MING_SEA_ROOT` 指向仓库、argv 适配让 `[mingPath, ...]` 调用
可用,`-e 0` 仍无法模拟 Node 启动基线;彻底支持需要改 `bin/ming.js`/`src/perf.js`
(例如 SEA 下改用别的方式估 node boot 或跳过该指标),按所有权约定本任务不改它们。
`perf` 是仓库维护者的性能门禁工具,不是语言运行时能力;SEA 的启动收益可用
`node tests/sea_test.mjs --bench` 测量(见 §8)。

### 为什么 `doctor` 的 `docs_check` 是 warn

内嵌全部文档(README/GUIDE/AGENTS/docs/* 等)会让体积/维护面变大且 docs_check 依赖
完整文档树;选择不内嵌,doctor 走既有"tests/docs_check.mjs 不存在(跳过)"的 warn 路径。
`MING_SEA_ROOT=C:\code\aicode` 时 root 指向真实仓库,`docs_check` 会真正执行(结果取决于
仓库文档是否自洽;本任务并行编辑文档期间实测它 exit 1 / doctor `ok:false`,属仓库文档
漂移,与本 SEA 路径无关;此时 exe 依赖仓库文件,不是自包含模式)。

## 7. 安全与限制

- **未签名**:SEA 产物 = 复制的 `node.exe` + postject 注入了 blob 的修改版;postject 会
  报告签名损坏(`warning: The signature seems corrupted!`),本机可运行但 **没有有效
  Authenticode 签名**。分发时如需签名,按 Windows `signtool sign /fd SHA256` 等流程
  重新签名(本任务不在构建中签名,也未在无签名机器上验证)。
- **不是编译/混淆**:打包后的主脚本是明文 JS(可在二进制中提取 blob);内嵌 assets 也
  是原始仓库文件文本。SEA 只提供单文件分发与"无需 Node/仓库"的便利,不提供代码保护。
- **构建工具信任**:`MING_POSTJECT` 指向的程序会被执行;自动 `npm install postject@
  1.0.0-alpha.6` 需要网络并信任 npm registry。postject 仅构建期使用(运行时不需要)。
- **资源解包目录**:默认写到系统临时目录 `ming-sea/<hash>`;内容来自内嵌 blob(可信构建
  输入),但同机其他进程若有临时目录写权限可篡改解包文件(与多数临时目录缓存同风险)。
  可设 `MING_SEA_ROOT` 指向自定义目录,但 exe 会执行该目录下的 `tools/*.ming` 等资源,
  **只应指向可信位置**。
- **缓存不自动清理**:旧 hash 的解包目录留在临时目录,需手动删 `ming-sea`;每次构建
  hash 变化会新增目录。
- **`useCodeCache` 官方注意事项**:Node 文档写明 `useCodeCache: true` 时 `import()` 不可用;
  本机 Node v24.11 实测 `run --host`(主脚本内原生 `import()` 载入外部 `.mjs`)与
  `spawn` worker 正常,因此默认尝试开启(省去主脚本解析,启动更快,见 §8),并在构建期
  冒烟验证 `--host`;若构建/冒烟失败脚本自动回退 `useCodeCache=false` 重试。若你在别的
  Node 版本/平台遇到 `--host` 异常,可用 `--no-code-cache` 重建。`useCodeCache` 是
  Node 24 的 `--experimental-sea-config` 配置字段;Node ≥25.5 的 `--build-sea` 配置
  同样接受该字段(按官方文档实现,未在本机实跑)。
- **Node ≥25.5 内置 `--build-sea` 路径**:脚本按 `node --help` 检测到 `--build-sea`
  时走内置注入(`config.output` 直接是可执行文件路径,无 postject),并保留 version +
  `--host` 冒烟/失败自动回退;本机只有 24.11,无法实跑验证这条分支,属未测路径
  (升级 Node 后用 `tests/sea_test.mjs` 应能直接验证)。
- **只支持宿主平台构建**:blob 与 `node.exe` 必须同版本/同平台;`useCodeCache`/`snapshot`
  不能跨平台。`scripts/build-sea.mjs` 没有交叉编译 SEA 的选项。需要交叉目标请用 `ming cc --target <triple>`
  （仅 C 静态子集，需外部交叉工具链；见 [cross-compile.md](cross-compile.md)）。
- **打包器限制**见 §4 末尾;新增 ESM 语法/循环依赖/外部包导入需先更新打包器与测试。
- **`perf` 不支持**见 §6;这属于 SEA 环境下 `bin/ming.js/src/perf.js` 的 `process.execPath`
  假设,未改那些文件。
- **仓库 `.gitignore`**:根 `.gitignore` 当前**未忽略 `dist/`**;本任务只添加了
  `dist/sea/.gitignore`(忽略该目录其余文件、保留自身)避免误提交 90 MB 二进制。
  建议 lead 在根 `.gitignore` 加一行 `dist/sea/`(或 `dist/`)作为双保险。

## 8. 测试与复现

```bash
# 独立测试(默认重新构建 dist/sea/ming.exe,46 条断言;约 1 分钟,视机器负载)
node tests/sea_test.mjs

# 不重新构建,复用已有 exe(调试)
node tests/sea_test.mjs --no-build

# 追加启动/运行对比测量(默认 15 次,交替采样)
node tests/sea_test.mjs --bench --samples 15

# 只测量(要求已有 exe)
node tests/sea_test.mjs --bench-only --samples 15
```

测试覆盖(详见文件头注释):

1. 实跑 `scripts/build-sea.mjs`,断言构建日志含冒烟 `version` + `--host` 动态 import、
   产物存在且 >30 MB;若环境不满足(无 SEA 旗标 / 无 postject 且装不上 / Node 版本低),
   打印 `SKIP: <[E_...]>` 并 exit 0(本机 postject 可用,实跑不跳过)。
2. 冷解包:删掉解包根目录后首次运行可重建;输出重建耗时供参考。
3. 把 exe 复制到临时空目录(不带任何仓库文件):`version`、`run hello.ming`、`check
   bad.ming`、`tools wc hello.ming` 与 `node bin/ming.js` 逐字节一致。
4. 在临时目录与基准逐字节对照(exit code + stdout + stderr):`version`、`--version`、
   `--help`、`run`(hello / `--tree`)、`check`(合法/非法/`--json`)、`test`、`fmt`
   (`--check`/输出源码)、`doc --json`、`api`(清单与 `std.str --json`)、`explain`、
   `effects`、`tools --list`、`tools wc`、`run --host`、`run spawn`、`repl`、`lsp`、
   `check --proof-format smt-lib`、`--proof-manifest` 字节一致、`cc --emit-c` 的 `.c`
   字节一致。
5. 支持面:`doctor --json`(exit 0/ok/核心检查 ok/docs_check warn)、`build`(产出可运行、
   二次缓存命中)、`perf`(SEA 下具名失败 exit 1)、`--bundle-only` 产物可用 `node` 运行。
6. `--bench`:version / check small / run hello 三项,SEA vs `node bin/ming.js`,同机
   同 cwd,交替采样,中位 [min..max],`MING_CHECK_CACHE=0`,先 warmup;不设"必须更快"断言。

### 实测数字(2026-12-18,Node v24.11.0,win32-x64,同机)

> 机器当时有其他代理/测试在跑,测值有噪声;使用交替采样与中位数,记录如下。
> 复现命令:`node tests/sea_test.mjs --bench-only --samples 15`(`MING_CHECK_CACHE=0`,
> 先 warmup;cwd 为系统临时目录;`dist/sea/ming.exe` 默认 `useCodeCache=true`)。
> `node bin/ming.js` 侧也启用了其内置的 `enableCompileCache`(仓库 `.ming-cache/compile`),
> 即比较的是"用户实际会遇到的 warm 路径"。

| 命令(临时 cwd) | SEA 中位 [min..max] ms | `node bin/ming.js` 中位 [min..max] ms | Δ(SEA − node) |
|---|---|---|---|
| `version` | 356.1 [305..412] | 357.3 [323..434] | −1.1 ms(SEA 快 0.3%,基本持平/噪声) |
| `check` 小型合法文件 | 343.0 [320..380] | 352.3 [316..387] | −9.3 ms(SEA 快 2.6%) |
| `run` hello.ming | 423.8 [341..518] | 466.8 [376..609] | −43.0 ms(SEA 快 9.2%) |

同机更早一次 15 次采样(code-cache exe,当时负载更高):`version` 314.5 vs 322.2、
`check` 394.0 vs 433.5、`run` 377.4 vs 428.4(趋势一致,绝对值随机器负载漂移)。

**解读(诚实)**:

- SEA 仍是 Node 运行时:启动基线与 `node` 同量级;收益来自**免去 ESM 逐模块解析/加载**
  与 V8 code cache 复用。`run` 需要加载 core 模块图,SEA 的单文件 + code cache 在这里
  收益最明显;`version` 在 `node bin/ming.js` 本就走最轻的惰性加载路径,所以收益较小
  (在负载高时甚至可能落进噪声范围)。**不是"去掉 Node 启动"的魔法**。
- 在没有 `useCodeCache` 时(同机 15 次采样,`--no-code-cache` 构建的 exe,当时后台仍有
  其他测试):`version` 346.3 vs 293.5 ms(SEA 慢 18.0%,+52.8 ms)、`check` 532.7 vs
  522.4 ms(慢 2.0%)、`run` 630.1 vs 613.1 ms(慢 2.8%);早期 21 次采样也显示
  `version` 慢约 60 ms(399 vs 340)。原因:整个 2.08 MB bundle 在启动时被解析,而基准的
  `version` 只解析 bin + 内建导入。这促使默认尝试 `useCodeCache=true`(见 §7 注意事项);
  `--no-code-cache` 构建可复现该形态。
- 冷启动(首次解包)比暖启动多约 0.7–1.0 s(见 §8 第 2 步日志;当次实测 682 ms),之后是暖路径。

### 可行性与尝试记录(调研结论)

- 本机 `node --version` = v24.11.0;`node --help` 有 `--experimental-sea-config=...`,**没有**
  `--build-sea`(Node 25.5 才加入,见 Node CLI 文档 `--build-sea=config` 与官方博客/PR)。
- 最小实验:小 CJS 入口 + `sea-config.json` → `node --experimental-sea-config sea-config.json`
  → 复制 node.exe → postject 注入 → 运行成功(确认 Windows PE 注入无需 signtool、只需
  `--sentinel-fuse`,无需 `--macho-segment-name`;签名警告只是警告)。
- 资源实验:`assets` 配置 + `require('node:sea').getAsset` 在 24.11 可用
  (`Object.keys(require('node:sea'))` = isSea/getAsset/getRawAsset/getAssetAsBlob/getAssetKeys)。
- `npm view postject version` → `1.0.0-alpha.6`;用
  `npm install --no-save --no-audit --no-fund --prefix .ming-cache/sea-tools postject@1.0.0-alpha.6`
  安装成功;postject cli 路径 `.../postject/dist/cli.js`,用 `node <cli.js> ...` 注入。
- 实际失败/修复:`argv` 形态不是最初设想的 `[exe, args...]` 而是 `[exe, exe, args...]`
  (第一次冒烟报"未知命令 <exe 路径>");规范化后修好。
- 实际失败/修复:首次打包用顶层 `export` 正则漏掉 `export` 与声明间夹注释的
  `interp.js:222`;改为按 masked 跳过空白/注释后修好。首次跑 `run` 报 `Cannot read
  properties of undefined (reading 'JUMP')`:compiler↔opt 循环导入被解构成空 exports;
  用 SCC 延迟循环边 require 修好。
- 实际失败/修复:`useCodeCache` 默认关时 `run` 可以但启动慢;开启后 version 中位从
  ~399 ms 降到 ~314 ms(当次噪声下),`--host` 实测仍可用 → 默认自动开启 + 冒烟 + 回退。

## 9. 未来

- 升级到 Node ≥25.5 后用内置 `--build-sea` 重建(脚本自动检测;无需 postject/npm),并跑
  `tests/sea_test.mjs` 验证该分支;若内置路径支持更多配置(如 `execArgvExtension`)可
  进一步精简。
- 若上游确认 `useCodeCache` + `import()` 的版本差异,可把自动回退改成按 Node 版本/平台
  精确选择,省掉失败重试的 ~25 s。
- 内嵌 docs_check 所需文档或改为在 exe 内直接调用 docs 检查函数,可让 `doctor` 在独立
  环境也报告 docs_check ok(会增加体积/内嵌清单)。
- 若需要 `perf` 在 SEA 下可用,需要在 `bin/ming.js`/`src/perf.js` 增加 SEA 分支(用独立
  `node` 可执行或不同的 boot 基线口径) —— 属于后续集成项。
- 打包器可扩展更多 ESM 形态(可变导出 live binding、跨 SCC 延迟等)并补专门单测;
  目前由全量 CLI 对照测试兜底。
