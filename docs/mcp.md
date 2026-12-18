# ming-mcp — Ming MCP 服务器(stdio)

> 实现:`bin/ming-mcp.js`(零依赖,Node ≥18);测试:`tests/mcp_test.mjs`(独立脚本,73 项断言)。
> 计划来源:`plan.md` §26.2(Wave 3 C4)。协议:JSON-RPC 2.0 over stdio,MCP 基础方法
> (`initialize` / `notifications/initialized` / `ping` / `tools/list` / `tools/call`)。

## 1. 启动与接线

```bash
node bin/ming-mcp.js                 # 启动 stdio MCP 服务器
node bin/ming-mcp.js --help          # 用法(退出 0)
node bin/ming-mcp.js --version       # ming-mcp v<package.json version>(退出 0)
node bin/ming-mcp.js --print-tools   # 打印 tools/list 结果 JSON(调试;退出 0)
```

- 未知 CLI 参数:错误写 stderr,退出码 2。
- MCP 客户端配置示例(路径按本机调整):

```json
{
  "mcpServers": {
    "ming": {
      "command": "node",
      "args": ["C:/code/aicode/bin/ming-mcp.js"],
      "cwd": "C:/code/aicode"
    }
  }
}
```

- 服务器版本从 `bin/ming-mcp.js` 同目录上级的 `package.json` 的 `version` 字段读取(当前 1.26.0)。
- **路径解析**:工具中的相对路径(`path` / `file`)按**服务器启动时的 cwd** 解析
  (`path.resolve(cwd, p)`);`ming_api` 的模块名、`ming_explain` 的行列号原样传递。
- 服务器自身不切换 cwd;`ming doctor` 在服务器 cwd 下执行(影响 `ming.toml` 检测)。

## 2. 传输与分帧

- 主传输:**换行分隔 JSON**——每行一条 JSON-RPC 消息(UTF-8),空行忽略。
- 容错:若当前缓冲以 `Content-Length:` 开头,按 LSP 风格 `Content-Length: <UTF-8 字节数>\r\n\r\n<body>` 读取精确字节数的消息体(长度按 UTF-8 字节,可跨 chunk 分片到达),之后可继续换行分帧。头中声明的长度为非数字/负数等格式无效时回 `-32700`;可解析但超过 4 MiB 或不可安全表示时回 `-32600`;两种情况均仅消费该头,不丢弃缓冲中已到达的后续帧,继续按正常分帧解析。
- **入站校验(JSON-RPC 2.0)**:`jsonrpc` 必须为 `"2.0"`;`id` 若给出必须是字符串、数字或 `null`;`method` 必须是非空字符串;`params` 若给出必须是对象。`jsonrpc`/`id`/`method` 违规回 `-32600`(合法 `id` 则回显,否则 `id:null`),`method` 非法时即使无 `id` 也回 `-32600`;请求的 `params` 非对象回 `-32602`(回显 id),无 `id` 通知的非法 params 静默忽略不回复。**仅**「`jsonrpc` 合法 + `method` 非空字符串 + 无 `id`」的消息才视为通知不回复。
- **stdout 只写协议消息**(每行一条 JSON;批量响应为一个 JSON 数组);启动/诊断日志只写 stderr
  (`MING_MCP_DEBUG=1` 可观测 stdin/stdout 错误)。
- 通知(无 `id`,如 `notifications/initialized`、`notifications/cancelled`)一律**不回复**(带 `id` 的宽容返回 `result:{}`),
  也不会中断会话或取消正在执行的工具调用(工具调用同步执行,通知排队到其后)。
- 批量请求(JSON 数组)受支持:逐条处理,通知不产生条目;全为通知时无响应;空数组回 `-32600`。
- 单条消息上限 4 MiB(超限丢弃并回 `-32600`);stdin EOF 时处理剩余无换行的尾行(若有),
  随后正常退出 0;SIGINT/SIGTERM 处理器尝试退出 0(Windows 信号口径见 §7)。
- 请求处理是**同步顺序**的(`spawnSync`);同一会话内响应按请求到达顺序输出。

### 错误码

| 场景 | JSON-RPC error |
|---|---|
| 非法 JSON 行 / Content-Length 体解析失败 / 无效 Content-Length 头 | `-32700`(id `null`) |
| 消息不是对象 / `jsonrpc`≠`"2.0"` / 非法 id / `method` 非字符串或为空 / 空批量 / 超过 4 MiB | `-32600`(合法 id 回显,否则 `null`) |
| 请求的 `params` 非对象;`tools/call` 的参数错误(见下) | `-32602`(回显 id) |
| 未知方法(请求) | `-32601` |
| `tools/call` 未知工具名;`arguments`/`params` 非对象;缺必填;类型/范围错误;未知参数(`additionalProperties:false`);`ming_api` 只给 `fn` 不给 `module` | `-32602` |
| 工具内部未捕获异常 | `-32603` |

> 不存在的文件、语法/类型错误、运行失败**不是** JSON-RPC error:它们由 `ming` 自身诊断,
> 以 `tools/call` 结果 `isError:true` 返回,文本里保留诊断码(如 `M3002` / `M3022`)。

## 3. 工具清单

每个 `tools/call` 成功进入执行后返回
`{content:[{type:"text", text}], isError:boolean}`。所有 `inputSchema` 均为
`type:"object"`、带 `properties`/`required`、`additionalProperties:false`。

| 工具 | 参数(必填 *) | 对应命令 | 返回 `text` 契约 |
|---|---|---|---|
| `ming_check` | `path*`, `json?=true`, `denyWarnings?`, `strictWasm?` | `ming check <path> [--json] [--deny-warnings] [--strict-wasm]` | JSON 类(见 §4);`json:false` 时返回人读输出 |
| `ming_run` | `path*`, `args?`(string[]), `tree?`, `noWasm?`, `timeoutMs?`(1..30000,默认 10000), `maxSteps?`, `maxAlloc?`, `maxMs?` | `ming run <path> [--tree] [--no-wasm] [--max-steps N] [--max-alloc N] [--max-ms N] [-- ...args]` | `JSON.stringify({exitCode, stdout, stderr, timedOut})` |
| `ming_test` | `path*`, `filter?`, `denyWarnings?` | `ming test <path> --json [--filter F] [--deny-warnings]` | JSON 类 |
| `ming_api` | `module?`, `fn?`(`fn` 需要 `module`) | `ming api [module] [fn] --json` | JSON 类 |
| `ming_explain` | `file*`, `line*`(≥1), `col?`(≥1) | `ming explain <file>:<line>[:<col>] --json` | JSON 类 |
| `ming_effects` | `file*` | `ming effects <file> --json` | JSON 类 |
| `ming_doctor` | 无 | `ming doctor --json` | JSON 类 |

说明:

- `ming_run.args` 仅放在 `--` 之后逐项传入(`spawnSync` argv 数组),**不会**被解析为 `ming`
  的旗标(例如 `["--json","--tree"]` 作为程序参数到达程序)。
- `ming_run` 不附加 `--json`(程序 stdout 原样进 `stdout` 字段);`maxSteps/maxAlloc/maxMs`
  仅在提供时追加为 `--max-steps/--max-alloc/--max-ms N`。
- `ming_run` 的 `tree:true` 与 `noWasm:true` 可同时给出:由树引擎执行并退化为无 wasm,
  命令成功(exit 0、`isError:false`)。
- `ming_run.args` 含空格、引号、分号、换行或 `--json`/`--tree` 等旗标样字符串时均作为普通
  argv 字面量传给程序(不经 shell,不会被 `ming run` 解析为旗标)。
- `ming_api` 不传参数时列出模块(等价 `ming api --json`),传 `module` 列出函数,传
  `module`+`fn` 查看签名/效果/panics/cost。

## 4. 返回契约

### JSON 类工具(`ming_check` / `ming_test` / `ming_api` / `ming_explain` / `ming_effects` / `ming_doctor`)

- 默认附加 `--json`;**`text` = 子进程 stdout 原文**(即 Ming 的 `--json` 结果,可直接
  `JSON.parse`;`ming_check` 传 `json:false` 时为人读输出)。
- 子进程 stderr 非空时追加一段:

  ```text
  <stdout>
  [stderr]
  <stderr>
  ```

  (正常 `--json` 成功/诊断路径 stderr 为空,`text` 保持纯 JSON;若 stderr 非空则文本不再保证
  是纯 JSON。)
- 超时追加 `[ming-mcp] 子进程超时(<N> ms)`;启动/输出超限错误追加 `[ming-mcp] ...` 说明。
- `isError = (exitCode !== 0) || timedOut`。`exitCode` 为 `null`(超时/信号/启动失败)也算错误。
- 退出码不会放进 `text`(它已由 `isError` 表达;需要精确退出码用 `ming_run` 的 JSON 载荷)。

### `ming_run`

`text` 固定为一个 JSON 对象字符串:

```json
{"exitCode":0,"stdout":"hi\n","stderr":"","timedOut":false}
```

- `exitCode`:子进程退出码,超时/被杀/启动失败时为 `null`。
- `stdout` / `stderr`:子进程原始输出(最多 8 MiB;超限时 spawnSync 报 `ENOBUFS`,`exitCode:null`,
  `stderr` 追加 `[ming-mcp] 子进程错误(ENOBUFS): ...`)。
- `timedOut`:`spawnSync` 超时(`timeoutMs`,默认 10000,最大 30000)为 `true`。
- `isError = (exitCode !== 0) || timedOut`。

## 5. 示例会话

```text
→ {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"demo","version":"1.0"}}}
← {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-03-26","capabilities":{"tools":{"listChanged":false}},"serverInfo":{"name":"ming-mcp","version":"1.26.0"},"instructions":"…"}}
→ {"jsonrpc":"2.0","method":"notifications/initialized"}
→ {"jsonrpc":"2.0","id":2,"method":"tools/list"}
← {"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"ming_check","description":"…","inputSchema":{"type":"object","properties":{…},"required":["path"],"additionalProperties":false}}, …]}}
→ {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"ming_check","arguments":{"path":"demo.ming"}}}
← {"jsonrpc":"2.0","id":3,"result":{"content":[{"type":"text","text":"{\n  \"ok\": true,\n  \"diagnostics\": []\n}"}],"isError":false}}
→ {"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"ming_run","arguments":{"path":"hello.ming","args":["a","b"]}}}
← {"jsonrpc":"2.0","id":4,"result":{"content":[{"type":"text","text":"{\"exitCode\":0,\"stdout\":\"hi\\n\",\"stderr\":\"\",\"timedOut\":false}"}],"isError":false}}
→ {"jsonrpc":"2.0","id":5,"method":"ping"}
← {"jsonrpc":"2.0","id":5,"result":{}}
```

- `initialize`:支持协议版本集 `["2025-03-26", "2024-11-05"]`。请求的
  `params.protocolVersion` 命中支持集则原样回显;缺失、非字符串或不受支持(如 `"9999-01-01"`)
  一律回默认支持版本 `2024-11-05`(不回显不支持的版本)。
  `capabilities.tools.listChanged=false`;`serverInfo={name:"ming-mcp", version:<package.json version>}`。
- `ping` → `{}`。
- 批量示例:`[{"jsonrpc":"2.0","id":10,"method":"ping"},{"jsonrpc":"2.0","method":"notifications/initialized"}]`
  → `[{"jsonrpc":"2.0","id":10,"result":{}}]`。

## 6. 安全、超时与上限

- 子进程:`spawnSync(process.execPath, [<bin/ming.js 绝对路径>, ...argv], {shell:false, cwd:<启动 cwd>,
  stdio:['ignore','pipe','pipe'], encoding:'utf8', windowsHide:true, env:<清理后的环境>})` ——
  不经过 shell、不拼接命令字符串;`bin/ming.js` 基于 `import.meta.url` 解析,不依赖 cwd;子进程
  stdin 为 ignore,绝不读取 MCP 协议流。
- **子进程环境清理**:继承服务器环境但剥离子工具链控制/观测旗标
  `MING_WASM_STRICT`、`MING_NO_OPT`、`MING_ALLOC_TRACE`、`MING_STATS`、`MING_WASM_DEBUG`、
  `MING_PERF_RSS`(大小写不敏感匹配),避免开发者 shell 导出的变量改变 `ming` 行为(如 strict
  模式与 `--tree` 互斥 exit 1)或向 stderr 注入内存报告/统计/调试行污染工具文本。保留
  `MING_CC`、`PATH` 等工具链条目;代理变量(`HTTP(S)_PROXY`/`ALL_PROXY`/`NO_PROXY`)与其余
  环境原样继承(程序本身可能依赖代理;测试需自行隔离环境)。
- 超时:`ming_run` 由 `timeoutMs` 控制(默认 10000,上限 30000);其余工具 30s;`ming_doctor` 60s
  (其内部 docs_check 自带 30s 超时)。
- 输出上限:子进程 `maxBuffer = 8 MiB`;协议单条消息上限 4 MiB。
- 路径参数经 `path.resolve(cwd, ...)` 解析后作为 argv 单项传入,不存在路径注入。
- 工具执行同步阻塞;`notifications/cancelled` 被忽略(不会打断正在运行的子进程),超时靠
  `timeoutMs` / 固定超时兜底。

## 7. 已知边界

- 只实现工具面(`tools/list` / `tools/call`);不含 `resources`、`prompts`、`sampling`、
  `completion` 或 progress 通知;`tools/list` 不支持分页游标。
- 同步 stdio 顺序处理,不支持并行工具调用或运行中取消;服务是单会话进程。
- `ming_run` 不暴露 `--strict-wasm`、`--mem-report`、`--host` 等旗标(需要时直接用 `ming` CLI)。
- JSON 类工具把 stderr 追加在 stdout 之后,因此 stderr 非空时 `text` 不再是纯 JSON。
- `ming-mcp` 版本取自 `package.json`;`bin/ming.js` 的 `VERSION` 若与 `package.json` 不一致,
  `ming_doctor` 会在 `ming` 检查项给出 warn。
- **Windows 信号退出码平台限定**:stdin EOF 后退出 0 为跨平台保证;POSIX 上 `SIGINT`/`SIGTERM`
  处理器调用 `process.exit(0)`。Windows 无真正的 POSIX 信号语义,`TerminateProcess` 可能在
  处理器运行前终止进程,导致退出码非 0 或 `signal` 字段口径与 POSIX 不同——需要优雅结束时
  请关闭 stdin(EOF)而非依赖信号。
- Content-Length 头声明长度超限/非法时只消费该头并继续解析后续字节(若对端真的发送了超长
  帧体,该数据会被当作后续帧,可能产生额外 `-32600`/`-32700`;这不是正常客户端的用法)。

## 8. 测试

```bash
node --check bin/ming-mcp.js && node --check tests/mcp_test.mjs
node tests/mcp_test.mjs
```

独立脚本,无外网/无端口:临时目录写入 fixture,以 `spawn` 启动服务器并验证握手与协议版本协商、
`tools/list` schema、7 个工具调用、错误路径与入站 JSON-RPC 校验、并发顺序、Content-Length
(多字节/分片/超限后续帧)与批量、中文/空格/`..` 路径、`args` 注入字面量、panic exit 101、
EOF 无换行尾行与退出 0、stdout 纯净性、CLI 调试参数、子进程 `MING_*` 环境清理。
当前基线:**MCP 测试: 73 通过, 0 失败**(约 8 秒)。
