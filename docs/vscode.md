# VS Code 扩展脚手架（P3-D，预览）——离线协议桥已测，真实宿主未验证

> **状态（诚实边界）**：`editors/vscode/` 是**极简零依赖 VS Code 扩展脚手架**，基于既有 `ming lsp`
> （`src/lsp.js`）实现。其**协议桥与薄包装逻辑已离线测试**（`tests/vscode_ext_test.mjs`，57 断言：
> 清单/语法/配置静态校验、字节级 `Content-Length` 分帧、真实 `node bin/ming.js lsp` 子进程、
> 以及 mock `vscode` 宿主下的 activate/诊断/四 provider/配置重启/deactivate）。
>
> **未验证 / 未发布**：
> - **未在真实 VS Code GUI Extension Host 中加载、运行或验证**（本仓库本地环境没有可自动化的真实 VS Code 宿主；
>   mock 宿主只验证扩展对 VS Code API 的调用形状与本仓库 LSP 的接线，不等于真实 VS Code 验收）；
> - **未打包 `.vsix`**（未运行 `vsce`，它是第三方工具，仓库不引入依赖）；
> - **未上架 Marketplace**，无发布凭据/publisher 实体验证；`editors/vscode/package.json` 标记 `"private": true`；
> - 未在 `package.json` 根目录增加依赖，也未把 `editors/` 加入 npm tarball 或 Release zip（仓库内脚手架）。
>
> 真实宿主验收（打开示例项目展示诊断/补全/跳转/hover 且日志无错）仍是**维护者外部手动步骤**，见 §5。

---

## 1. 文件与职责

| 文件 | 职责 |
|---|---|
| `editors/vscode/package.json` | VS Code 扩展清单：`contributes.languages`（id `ming`，扩展名 `.ming`）、`contributes.grammars`（`source.ming`）、`contributes.configuration`（`ming.path`，默认 `ming`）、`activationEvents: ["onLanguage:ming"]`、`main: "./extension.js"`；**无 `dependencies`/`devDependencies`**（`vscode` 由宿主提供） |
| `editors/vscode/syntaxes/ming.tmLanguage.json` | 基础 TextMate 语法（高亮用途，**不是**解析器等价物）：`//` 与可嵌套 `/* */` 注释、字符串与转义、`\{expr}` 插值、数字与宽度后缀（`i8..f64`）、关键字、声明（`fn`/`struct`/`enum`/`trait`/`impl ... for ...`）、类型、常量、运算符 |
| `editors/vscode/language-configuration.json` | `//` 行注释、`/* */` 块注释、括号、自动闭合/环绕对、`wordPattern`、缩进规则 |
| `editors/vscode/lspClient.js` | **纯 Node CommonJS，零依赖、不 `require('vscode')`**：`encodeMessage`（UTF-8 字节 `Content-Length`）、`MessageParser`（增量解析 split/coalesced 帧、多字节边界、额外头部、坏帧跳过）、`LspClient`（`spawn` 子进程、请求 id/pending 表、initialize、didOpen/didChange/didSave/didClose、hover/completion/definition/documentSymbol、diagnostics/stderr/exit 事件、shutdown/exit、`close`/`dispose` 超时 kill）、`resolveServerCommand`（`ming.path` → 命令） |
| `editors/vscode/extension.js` | **薄宿主适配层**（仅在 VS Code Extension Host 内可运行，`require('vscode')`）：激活时启动 `ming.path` + `lsp`，把 `publishDiagnostics` 映射到 `DiagnosticCollection`；注册 hover/completion/definition/documentSymbol provider（文本/位置转发给 `LspClient`）；转发文档打开/变更/保存/关闭；`ming.path` 变更自动重启；输出通道记录 stderr/启动/错误；`deactivate` 释放 provider/诊断集合/输出通道并优雅关闭子进程（`shutdown`→`exit`→超时 kill） |
| `tests/vscode_ext_test.mjs` | 离线独立测试（57 断言），见 §4 |

## 2. 功能对应（基于 `src/lsp.js` 实际能力）

| 功能 | 服务端能力（`initialize` 实测） | 扩展侧 |
|---|---|---|
| 诊断推送 | `textDocumentSync: 1`（全量）；`didOpen`/`didChange` → `textDocument/publishDiagnostics`，severity 1→Error / 2→Warning，`code`（M/W 码）与 `source: "ming"`，消息可含 `hint:` | 映射为 `vscode.Diagnostic` 写入 `DiagnosticCollection`；`didSave` 转发；`didClose` 清诊断 |
| Hover | `hoverProvider: true`（声明签名 + `///` 文档；std 函数经 `explainAt`） | `registerHoverProvider('ming')` → `vscode.Hover(MarkdownString)` |
| 补全 | `completionProvider: { resolveProvider: false, triggerCharacters: ["."] }` | `registerCompletionItemProvider('ming')`（`CompletionList`，保留 kind/detail/documentation） |
| 跳转定义 | `definitionProvider: true` | `registerDefinitionProvider('ming')` → `vscode.Location` |
| 文档符号 | `documentSymbolProvider: true` | `registerDocumentSymbolProvider('ming')` → `vscode.DocumentSymbol` |

**未实现（不在本脚手架范围）**：格式化（`textDocument/formatting`）、重命名、语义高亮/语义令牌、代码操作/快速修复、
code lens、inlay hints、workspace symbols、`ming/agent/*` 专用方法 UI、配置热重载除 `ming.path` 外的选项、多根工作区逐根服务器、
`completionItem/resolve`、`.vsix` 打包与 Marketplace 元数据（图标/README/LICENSE 文件嵌套等）。

## 3. 使用与开发模式（需真实 VS Code 宿主，本地未实测）

要求：Node.js ≥ 18（VS Code 自带 Node 运行时，用于执行扩展与 `bin/ming.js`），以及可用的 Ming 服务端：

- **方式 A（仓库开发模式，推荐）**：设置 `ming.path` 指向本仓库 `<repo>/bin/ming.js`。
  `resolveServerCommand` 对 `.js`/`.mjs`/`.cjs` 路径使用当前 Node 可执行（`process.execPath`）启动
  `node <ming.path> lsp`，无需全局安装。
- **方式 B（已安装命令/本机构建产物）**：`ming.path` 保持默认 `ming`（或指向可执行文件），扩展执行
  `<ming.path> lsp`；要求 `ming` 在 PATH 中或填写绝对路径。
  注意：Windows 的 `bin/ming.cmd` 是批处理包装，`child_process.spawn` 不直接执行 `.cmd`；请改用
  `bin/ming.js` 或本机 exe/C 构建产物。

加载扩展（未在本仓库验证）：

```bash
# 从仓库根启动 Extension Development Host 窗口（真实 VS Code GUI 必需）
code --extensionDevelopmentPath=<repo>/editors/vscode
```

然后打开任意 `.ming` 文件（如 `examples/hello.ming` 或含类型错误的临时文件），在设置中把
`ming.path` 设为 `<repo>/bin/ming.js`（或已安装的 `ming`）。输出面板的 `Ming Language Server` 通道显示启动/退出/stderr/错误。

也可以在 VS Code 中打开 `editors/vscode/` 目录按 F5（若配置了扩展开发 launch）；本仓库未附带 `.vscode/launch.json`。

## 4. 离线测试（本仓库已运行）

```bash
node tests/vscode_ext_test.mjs     # 57 通过 / 0 失败；离线、无端口/网络、临时文件清理
node --check editors/vscode/lspClient.js editors/vscode/extension.js
node -e "for (const f of ['package.json','language-configuration.json','syntaxes/ming.tmLanguage.json']) JSON.parse(require('fs').readFileSync('editors/vscode/'+f,'utf8'))"
```

`tests/vscode_ext_test.mjs` 覆盖（**离线协议桥 + mock host，不是真实宿主机验证**）：

- **A 清单/语法/配置**（15）：JSON 有效、路径存在、`contributes` 契约、`ming.path` 默认值、零依赖/`private`、
  30 条 TextMate 正则均可被 JS `RegExp` 编译、关键字/常量/类型/声明捕获/字符串插值/注释/数字行为、`node --check`、
  无 `vscode` 时 `lspClient.js` 可加载而 `extension.js` 报 `MODULE_NOT_FOUND: vscode`、`extension.js` 依赖审计。
- **B 分帧单元**（9）：ASCII/中文/emoji 字节 `Content-Length`、合并帧、逐字节切分（含多字节边界）、
  所有单切点（146 个字节边界）、不完整体等待、额外头部/大小写、坏帧（缺长度/坏 JSON/非对象）跳过计数、string chunk。
- **C 真实 `node bin/ming.js lsp` 子进程**（21）：`resolveServerCommand`；initialize capabilities 实际值；
  合法文档空诊断；非法文档 M3002 + W3101；didChange 非法→合法；hover（中文/emoji 文档经服务端回传）；越界 hover null；
  `p.` 补全（x/y/len2，kind 5/5/2）；definition 指向 `fn add` 位置；非标识符 definition null；documentSymbol 层级；
  didSave/didClose；未知方法 `-32601`；shutdown/exit code 0；无 stderr；缺失可执行 ENOENT；早退 exit 3 + stderr；
  未 start 请求报错；挂死服务 `close(300)` 超时 kill 并拒绝挂起请求。
- **D mock `vscode` 宿主**（12）：通过 `Module._load` 注入最小 `vscode` mock 后 `require('extension.js')` 并
  `activate`，驱动真实 LSP 子进程：诊断集合（M3002 Error + W3101 Warning）与 didChange 空诊断；hover/completion/
  definition/documentSymbol provider 返回对应的 `Hover`/`CompletionList`/`Location`/`DocumentSymbol`；
  didSave、didClose 清诊断；`ming.path` 配置变更重启（第二次 started 且重开已打开文档后 hover 有效）；`deactivate`
  释放全部 disposable、provider 返回 null、无警告/错误。**mock 只模拟扩展调用的 API 形状，不代表真实 VS Code 行为已验证。**

CI：`.github/workflows/ci.yml` 的 `docs-and-matrix` job 增跑 `node tests/vscode_ext_test.mjs`（离线、无端口）。

## 5. 真实 VS Code 宿主验收清单（维护者手动，尚未执行）

以下步骤**未在本任务中执行**；完成并记录结果前，不要宣称“VS Code 扩展可用/已验收”：

1. 安装 VS Code（真实 GUI 或可自动化的真实 Extension Host），用
   `code --extensionDevelopmentPath=<repo>/editors/vscode` 启动开发宿主窗口（或 F5）。
2. 设置 `ming.path` = `<repo>/bin/ming.js`（或 PATH 中 `ming`），打开输出面板 `Ming Language Server`：
   应看到 `[server] started ming-lsp 0.4.0 (...)`，无错误堆栈。
3. 打开含类型错误的 `.ming` 文件：编辑器应出现红色波浪线（如 M3002 类型不匹配、W3101 未使用变量）；修正后诊断消失。
4. 在 `fn` 声明/`///` 文档处悬停：应出现 markdown 签名与文档；在 `struct` 值 `p.` 后触发补全：应出现字段/方法；
   在调用处 F12 跳转到定义；`Ctrl+Shift+O` 应出现文档符号。
5. 修改 `ming.path` 为错误值：应弹出警告并在输出通道记录启动失败；改回正确值应自动重启恢复。
6. 关闭窗口：确认无残留 `ming lsp` / node 子进程（`deactivate` 已请求 shutdown/exit 并超时 kill）。
7. 仅在以上通过后，才考虑用外部工具（`npx @vscode/vsce package`，需网络/第三方工具，仓库不安装）打包 `.vsix`
   与发布决策；发布 Marketplace 仍需 publisher/token 与合规审查。本仓库**不包含** `.vsix`，也未发布。

## 6. 已知限制与设计说明

- **宿主未实测**：`extension.js` 只经过 `node --check`、静态依赖审计与 mock 宿主测试；真实 VS Code API 行为
  （事件时序、`DiagnosticCollection`、provider 返回类型兼容、激活生命周期）可能仍有差异，这是本脚手架的首要风险。
- **全量文本同步**：服务端 `textDocumentSync: 1`，每次变更发送整篇文本；大文件高频编辑未优化。
- **保守补全**：服务端补全纯解析、不跑 Checker，类型推不出时返回空列表或 `null`；扩展原样透传。
- **取消令牌未传递**：provider 未处理 `CancellationToken`，请求不取消（最小脚手架）。
- **服务器请求**：最小客户端不支持服务端发起的请求，会回 `-32601` 并广播 `serverRequest` 事件（当前 `ming lsp` 不发）。
- **`ming.path` 解析简单**：仅默认 `ming` 或 `.js/.mjs/.cjs` → `node <path> lsp`；不展开 `~`/环境变量，不处理 `.cmd`/`.bat`（Windows 请指向 `bin/ming.js` 或 exe）。
- **不打包/不入发布物**：`editors/` 不在 npm `files` 或 Release zip 中；`.vsix`/Marketplace 发布未做。
- **语法高亮仅近似**：TextMate 语法是文本模式匹配，不保证与 lexer/parser 完全一致（例如泛型/嵌套插值/罕见转义）；
  `host` 为上下文关键字但在高亮中按关键字着色。

## 7. 相关文档

- [README.md](../README.md) 编辑器集成节 · [README.en.md](../README.en.md) Editor integration
- [GUIDE.md](../GUIDE.md) 修订记录（未发布 P3-D 条目）
- [docs/improvement-plan.md](improvement-plan.md) P3-2 状态
- [docs/release.md](release.md) / [docs/cross-compile.md](cross-compile.md)（分发边界：扩展未进入发布包/npm）
