# ming-mcp — Ming MCP 服务器(stdio)

> 实现:`bin/ming-mcp.js` + `bin/ming-worker.js`(零依赖,Node ≥18);测试:`tests/mcp_test.mjs`(独立脚本,103 项断言) + `tests/mcp_worker_test.mjs`(常驻 worker 独立测试,79 项断言)。
> 计划来源:`plan.md` §26.2(Wave 3 C4)。协议:JSON-RPC 2.0 over stdio,MCP 基础方法
> (`initialize` / `notifications/initialized` / `ping` / `tools/list` / `tools/call`)。
> P2-3d-1 加固旗标:`--timeout <ms>` / `--root <dir>` / `--no-exec`(均为附加选项,缺省行为不变;
> `--root` 是**工具路径围栏,不是 OS 沙箱**)。

## 1. 启动与接线

```bash
node bin/ming-mcp.js                                   # 启动 stdio MCP 服务器
node bin/ming-mcp.js --timeout 5000 --root ./work      # 全局超时上限 + 路径围栏
node bin/ming-mcp.js --no-exec                         # 禁用 ming_run / ming_test
node bin/ming-mcp.js --help                            # 用法(退出 0)
node bin/ming-mcp.js --version                         # ming-mcp v<package.json version>(退出 0)
node bin/ming-mcp.js --print-tools                     # 打印 tools/list 结果 JSON(调试;退出 0)
```

启动选项(可任意顺序;缺省时行为与无选项完全相同):

| 旗标 | 语义 | 缺省 |
|---|---|---|
| `--timeout <ms>` | 正整数毫秒全局超时上限:所有工具子进程有效超时 = `min(工具默认或 ming_run.timeoutMs, 本值)`;超时返回结构化工具错误(`isError:true` / `timedOut:true`),服务器不崩溃 | 未设置(`ming_run` 10000ms、其余工具 30000ms、`ming_doctor` 60000ms) |
| `--root <dir>` | **路径围栏(非 OS 沙箱)**:`dir` 必须是已存在目录(启动时经 realpath 规范化);工具 `path`/`file` 参数相对 `dir` 解析、绝对路径也须位于 `dir` 内,经词法规范化(`..`)与 realpath(最近存在祖先)判定,越出(含符号链接/junction 逃逸与悬空链接)回 JSON-RPC `-32602`;所有子进程 `cwd=dir` | 未设置(相对路径按服务器启动 cwd 解析,子进程 cwd=服务器 cwd) |
| `--no-exec` | 拒绝执行用户代码的工具 `ming_run` / `ming_test`(schema 校验通过后回 JSON-RPC `-32602`,不启动子进程);`tools/list` 仍列出 7 工具,`ming_check`/`ming_api`/`ming_explain`/`ming_effects`/`ming_doctor` 照常 | 未设置(全部工具可用) |

- 旗标语法支持 `--timeout N` / `--timeout=N`、`--root DIR` / `--root=DIR`;`--help`/`-h`、`--version`/`-v`、`--print-tools` 须单独使用。
- 未知 CLI 参数(含组合旗标中的未知参数)、`--timeout` 缺值/非正整数(如 `0`/`-1`/`abc`/`1.5`/空)、`--root` 缺值/不存在/非目录/空:错误写 stderr,退出码 2。
- MCP 客户端配置示例(路径按本机调整):

```json
{
  "mcpServers": {
    "ming": {
      "command": "node",
      "args": ["C:/code/aicode/bin/ming-mcp.js", "--root", "C:/code/workspace", "--timeout", "30000"],
      "cwd": "C:/code/aicode"
    }
  }
}
```

- 服务器版本从 `bin/ming-mcp.js` 同目录上级的 `package.json` 的 `version` 字段读取(当前 1.27.4)。
- **路径解析(无 `--root`)**:工具中的相对路径(`path` / `file`)按**服务器启动时的 cwd** 解析
  (`path.resolve(cwd, p)`);`ming_api` 的模块名、`ming_explain` 的行列号原样传递。
- **路径解析(`--root`)**:`path` / `file` 相对 root 解析,绝对路径也须规范化后位于 root 内;通过检查的路径以规范化绝对路径传给 `ming`;子进程 `cwd=root`,`ming_api` 的模块名 / `ming_explain` 的行列号不参与路径围栏。
- `--root` 只约束工具的参数路径,不是 OS 沙箱(详细边界见 §6/§7):不降权、不隔离网络/环境/进程;被执行的 Ming 代码仍具宿主权限与 `fs`/`net`/`proc`/`unsafe`/`asm`/`extern` 等能力。
- 服务器自身不切换 cwd;子进程 cwd 为 root(给定 `--root` 时)或服务器 cwd;`ming doctor` 在子进程 cwd 下执行(影响 `ming.toml` 检测)。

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
- 对外仍**顺序串行**处理并保持响应到达顺序;实现上:静态工具 `ming_check`(非 `strictWasm`)/`ming_api`/`ming_explain`/`ming_effects` 走惰性常驻子进程 `bin/ming-worker.js`(私有 stdio 新行 JSON,命令级 allowlist 仅允许 `check|api|explain|effects` 且逐旗标 fail-closed:仅 `check` 允许 `--json`/`--deny-warnings`,`api`/`explain`/`effects` 仅允许 `--json`;其余旗标含 `--watch`/`--verdict`/`--verdict-out`/`--proof-*`/`--contract-coverage`/`--stub`/`--strict-wasm`/`--no-cache`/`--warn-unproven-index` 及未知/短旗标/等号形式在校验阶段具名拒绝 exitCode=2、stdout 空、不调用 runCli、无副作用;每请求前清空 `src/diag.js` 源码行缓存,stdout/stderr 按字节捕获回传;首次调用含 worker 启动约 150–270ms,热态 `ming_check` 实测 ~2ms 档);`ming_run`/`ming_test`/`ming_doctor` 与 `strictWasm` check 仍每次 `spawnSync`。worker 崩溃/启动失败自动回退 `spawnSync` 一次并在下个请求重启;worker 单响应 stdout/stderr 超 8 MiB 时该次回退 `spawnSync`(由后者按 `maxBuffer` 报 ENOBUFS 契约);`notifications/cancelled` 仍被忽略、异步取消/队列 `d2` 仍为已知限制。

### 错误码

| 场景 | JSON-RPC error |
|---|---|
| 非法 JSON 行 / Content-Length 体解析失败 / 无效 Content-Length 头 | `-32700`(id `null`) |
| 消息不是对象 / `jsonrpc`≠`"2.0"` / 非法 id / `method` 非字符串或为空 / 空批量 / 超过 4 MiB | `-32600`(合法 id 回显,否则 `null`) |
| 请求的 `params` 非对象;`tools/call` 的参数错误(见下) | `-32602`(回显 id) |
| 未知方法(请求) | `-32601` |
| `tools/call` 未知工具名;`arguments`/`params` 非对象;缺必填;类型/范围错误;未知参数(`additionalProperties:false`);`ming_api` 只给 `fn` 不给 `module` | `-32602` |
| `--root` 下 `path`/`file` 越出围栏(`..`/绝对路径/符号链接或 junction 逃逸/悬空或无法解析的路径) | `-32602`(回显 id;消息提及 `--root`;不启动子进程) |
| `--no-exec` 下调用 `ming_run`/`ming_test`(schema 校验通过后) | `-32602`(回显 id;消息提及 `--no-exec` 与工具名;不启动子进程) |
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
| `ming_run` | `path*`, `args?`(string[]), `tree?`, `noWasm?`, `timeoutMs?`(1..30000,默认 10000;受 `--timeout` 钳制), `maxSteps?`, `maxAlloc?`, `maxMs?` | `ming run <path> [--tree] [--no-wasm] [--max-steps N] [--max-alloc N] [--max-ms N] [-- ...args]` | `JSON.stringify({exitCode, stdout, stderr, timedOut})` |
| `ming_test` | `path*`, `filter?`, `denyWarnings?` | `ming test <path> --json [--filter F] [--deny-warnings]` | JSON 类 |
| `ming_api` | `module?`, `fn?`(`fn` 需要 `module`) | `ming api [module] [fn] --json` | JSON 类 |
| `ming_explain` | `file*`, `line*`(≥1), `col?`(≥1) | `ming explain <file>:<line>[:<col>] --json` | JSON 类 |
| `ming_effects` | `file*` | `ming effects <file> --json` | JSON 类 |
| `ming_doctor` | 无 | `ming doctor --json` | JSON 类 |

说明:

- `--root` 给定后:带 `path`/`file` 参数的 5 个工具(`ming_check`/`ming_run`/`ming_test`/`ming_explain`/`ming_effects`)的参数必须位于 root 内(见 §1/§6);`ming_api`/`ming_doctor` 无路径参数,也以 `cwd=root` 运行子进程。
- `--no-exec` 给定后:`ming_run`/`ming_test` 在 schema 校验通过后直接回 `-32602`(不 spawn;工具清单保持不变);其余静态/工具链工具照常允许。
- `--timeout` 给定后:所有工具子进程的 `timeout` 取 `min(工具默认或单次 timeoutMs, --timeout)`,超时仍按 §4 返回结构化工具错误(JSON 类 `isError:true` 并附超时说明;`ming_run` `timedOut:true`)。
- `ming_run.args` 仅放在 `--` 之后逐项传入(`spawnSync` argv 数组),**不会**被解析为 `ming`
  的旗标(例如 `["--json","--tree"]` 作为程序参数到达程序);`--root` 不检查 `args` 内的路径。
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
- 超时追加 `[ming-mcp] 子进程超时(<N> ms)`(<N> 为实际生效超时,受 `--timeout` 上限钳制);启动/输出超限错误追加 `[ming-mcp] ...` 说明。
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
- `timedOut`:`spawnSync` 超时(有效超时 = `min(timeoutMs, --timeout)`;`timeoutMs` 默认 10000、最大 30000;`--timeout` 缺省时不变)为 `true`。
- `isError = (exitCode !== 0) || timedOut`。

## 5. 示例会话

```text
→ {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"demo","version":"1.0"}}}
← {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-03-26","capabilities":{"tools":{"listChanged":false}},"serverInfo":{"name":"ming-mcp","version":"1.27.4"},"instructions":"…"}}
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

- 子进程:静态工具走常驻 worker(`spawn(process.execPath, [bin/ming-worker.js], {cwd:<服务器 cwd 或 --root>, env:<清理后的环境>, stdio:pipes, windowsHide:true})`;worker 私有 stdin 新行 JSON 协议,不读 MCP 协议流、不写真实 stdout);其余工具 `spawnSync(process.execPath, [<bin/ming.js 绝对路径>, ...argv], {shell:false, cwd:<服务器 cwd 或 --root>, stdio:['ignore','pipe','pipe'], encoding:'utf8', windowsHide:true, env:<清理后的环境>})` —— 两者都不经过 shell、不拼接命令字符串;`bin/ming.js` 基于 `import.meta.url` 解析,不依赖 cwd。worker 通过 `bin/ming.js` 导出的可调用 `runCli(argv,hooks)` 执行并逐请求捕获输出。
- **子进程环境清理**:继承服务器环境但剥离 12 项子工具链控制/观测旗标
  `MING_WASM_STRICT`、`MING_NO_OPT`、`MING_ALLOC_TRACE`、`MING_PERF_RSS`、
  `MING_CHECK_CACHE_LOG`、`MING_CHECK_CACHE`、`MING_STATS`、`MING_TRACE`、
  `MING_WASM_DEBUG`、`MING_TOOLS_DEBUG`、`MING_HOST_TRACE`、`MING_LSP_TRACE`(大小写不敏感匹配),
  避免开发者 shell 导出的变量改变 `ming` 行为(如 strict 模式与 `--tree` 互斥 exit 1)或向 stderr
  注入内存报告/统计/调试行污染工具文本。保留
  `MING_CC`、`PATH` 等工具链条目;代理变量(`HTTP(S)_PROXY`/`ALL_PROXY`/`NO_PROXY`)与其余
  环境原样继承(程序本身可能依赖代理;测试需自行隔离环境)。`--root`/`--no-exec` **不**清理凭证/代理变量。
- 超时:默认 `ming_run` 由 `timeoutMs` 控制(默认 10000,上限 30000);其余工具 30s;`ming_doctor` 60s
  (其内部 docs_check 自带 30s 超时)。`--timeout <ms>`(正整数)设置全局上限:每个工具子进程的有效超时 =
  `min(工具默认或单次 timeoutMs, --timeout)`;超时不会导致服务器崩溃——JSON 类工具返回 `isError:true`
  并在 `text` 追加 `[ming-mcp] 子进程超时(<实际生效 ms> ms)`,`ming_run` 返回 `timedOut:true,exitCode:null,isError:true`;
  服务器继续处理后续请求。**静态工具 worker 超时**覆盖启动+请求,超时杀 worker 进程树(Windows `taskkill /F /T /PID`;POSIX 进程组/detached),返回同一超时契约且下个请求自动重启;worker 非预期退出/启动失败回退 `spawnSync` 一次。非法/缺值 `--timeout` 启动即 exit 2。
- 输出上限:子进程 `maxBuffer = 8 MiB`;协议单条消息上限 4 MiB。worker 单响应 stdout/stderr 超 8 MiB 时该次回退 `spawnSync` 路径(后者同样受 `maxBuffer = 8 MiB` 限制,超限报 ENOBUFS;`tests/mcp_worker_test.mjs` 以 >8 MiB 目录诊断输出直接覆盖);worker 请求的 stdout/stderr 按原字节回传。
- **路径围栏 `--root <dir>`(显式:工具参数路径围栏,不是 OS 沙箱)**:
  - 入口:`--root` 值相对服务器启动 cwd 解析,启动时要求存在且为目录并经 `realpathSync.native`(回退 `realpathSync`)
    规范化;缺失/不存在/非目录/空值 exit 2。
  - 检查:5 个带 `path`/`file` 参数的工具在 spawn 前解析参数——`path.resolve(root, requested)` 做词法规范化
    (含 `..`),再对已存在路径或"最近存在祖先 + 剩余段"做原生 realpath,要求结果仍位于规范化 root 内
    (`path.relative` 不被 `..`/绝对路径逃逸);`..` 逃出、root 外绝对路径、指向 root 外的符号链接/junction、
    悬空/无法解析路径一律回 JSON-RPC `-32602`(`Invalid params: 路径越出 --root 围栏: ...`),不启动子进程;
    通过检查的规范化路径作为 argv 单项传入,子进程 `cwd=root`。
  - **不能保证(诚实边界)**:`--root` 只约束工具参数中的入口路径字符串,不是操作系统级沙箱——不做 chroot/
    容器/seccomp/rlimit/降权;子进程仍以宿主用户权限运行;`ming_run`/`ming_test` 执行的 Ming 代码仍可凭
    声明的 `fs`/`net`/`proc`/`unsafe`/`asm`/`extern` 等能力访问任意绝对路径、网络或执行命令;`ming_check`
    的模块 `use` 解析与 `ming.toml` 查找、程序运行期相对/绝对文件访问不被强制限制在 root 内(仅子进程 cwd=root
    使相对起点落在 root);校验与子进程启动之间存在 **TOCTOU** 窗口(未用 `openat`/`O_NOFOLLOW` 等原子约束,
    期间把路径替换为符号链接可绕过);`--root` 不检查 `ming_run.args` 中的路径;不防御恶意程序/恶意 MCP 客户端。
  - 路径规范化沿用宿主平台语义(Node `path.relative` 与原生 realpath;Windows 大小写不敏感,短名由 realpath
    规范化);不改变 `ming` 自身对 `use`/诊断路径的展示口径。
- **`--no-exec`(只禁执行用户代码的工具)**:`ming_run`/`ming_test` 在 schema 校验通过后回 JSON-RPC
  `-32602`(`工具 <name> 已被 --no-exec 禁用(不执行用户代码)`)且不 spawn;`tools/list` 仍列出 7 工具(保持 schema
  稳定);`ming_check`/`ming_api`/`ming_explain`/`ming_effects`/`ming_doctor` 仍允许——其中 `ming_check` 只做静态
  检查不执行用户代码,`ming_api`/`explain`/`effects`/`doctor` 为工具链静态查询/自检(仍启动/复用 `ming` 子进程);
  `--no-exec` 不是沙箱。
- 无 `--root` 时路径参数经 `path.resolve(cwd, ...)` 解析后作为 argv 单项传入,不存在路径注入(行为与 P2-3d-1 前一致)。
- 工具执行同步阻塞;`notifications/cancelled` 被忽略(不会打断正在运行的子进程;`P2-3d-1` 保持同步模型,
  异步取消/队列 `d2` 仍为已知限制),超时靠 `--timeout` / `timeoutMs` / 固定超时兜底。

## 7. 已知边界

- 只实现工具面(`tools/list` / `tools/call`);不含 `resources`、`prompts`、`sampling`、
  `completion` 或 progress 通知;`tools/list` 不支持分页游标。
- 同步 stdio 顺序处理,不支持并行工具调用或运行中取消(取消通知被忽略;`P2-3d-1` 未改,`d2` 待独立裁决);服务是单会话进程。
- `--root` 是路径参数围栏而非 OS 沙箱(不降权/不隔离环境网络;执行代码仍具宿主权限;存在校验↔spawn 的 TOCTOU 窗口;不约束 `use`/运行期文件 IO/`args`;见 §6);`--no-exec` 只禁用 `ming_run`/`ming_test`,静态工具仍启动/复用 `ming` 子进程;`--timeout` 只限制子进程/worker 超时,不限制已启动子进程内部的资源消耗(由 ming 自身配额旗标控制)。
- **worker 边界**:`bin/ming-worker.js` 命令级 allowlist 仅允许 `check|api|explain|effects`,并逐旗标 fail-closed(`check`: `--json`/`--deny-warnings`;`api`/`explain`/`effects`: `--json`;其余旗标在 runCli 之前具名拒绝 exitCode=2/无副作用);仅受信 `bin/ming-mcp.js` 写其私有 stdin,不是面向 MCP 客户端的直接入口。**CompileError 在 worker 静态面不可达(经 MCP 启动的 worker 环境剥离 `MING_WASM_STRICT`,静态 check 不调用 `compile()`;`check` 仅 `--strict-wasm` 调用,而该旗标被 worker 拒绝;若直接启动 worker 且外部环境带 `MING_WASM_STRICT=1`,属私有 stdin 信任边界内的自担行为)**;语法/缺失/类型/目录错误路径与直接 CLI 逐字节一致(见测试)。常驻 worker 稳态资源(本机 win32 Node v24.11.0 直接 worker 200 次连续 check,MING_CHECK_CACHE=0):WorkingSet ~50→54 MB 后持平(第 50/100/150/200 次 51.3/53.8/54.0/53.9 MB)、Private ~28–29 MB 稳定;请求延迟中位 ~0.6 ms(首请求含启动 ~102 ms);不构成跨机内存保证。`notifications/cancelled` 仍忽略,worker 串行队列不支持并行工具调用或运行中取消;worker 超时/崩溃自动重启或回退 `spawnSync` 一次(超 8 MiB 输出同),不向客户端暴露内部错误(仍返回既有错误契约);`MING_MCP_DEBUG=1` 才会在 stderr 打 worker pid/回退调试行。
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
node --check bin/ming-mcp.js && node --check bin/ming-worker.js && node --check tests/mcp_test.mjs && node --check tests/mcp_worker_test.mjs
node tests/mcp_test.mjs
node tests/mcp_worker_test.mjs
```

`tests/mcp_test.mjs`:独立脚本,无外网/无端口:临时目录写入 fixture,以 `spawn` 启动服务器并验证握手与协议版本协商、
`tools/list` schema、7 个工具调用、错误路径与入站 JSON-RPC 校验、并发顺序、Content-Length
(多字节/分片/超限后续帧)与批量、中文/空格/`..` 路径、`args` 注入字面量、panic exit 101、
EOF 无换行尾行与退出 0、stdout 纯净性、CLI 调试参数、子进程 `MING_*` 环境清理;以及 P2-3d-1 加固旗标:
`--help`/非法旗标 exit 2、`--timeout` 全局上限/超时后服务器存活/等号形式、`--root` 相对/绝对/`..`
规范化允许与 `..`/绝对/符号链接(junction)逃逸拒绝、子进程 `cwd=root`、无路径工具照常、`--no-exec`
拒绝 `ming_run`/`ming_test`(不 spawn、无副作用文件)且静态工具照常、组合旗标与 schema 校验先行。
当前基线:**MCP 测试: 103 通过, 0 失败**(约 7–10 秒)。

`tests/mcp_worker_test.mjs`(A3b):103+79 联合覆盖常驻静态工具 worker——真实 MCP 服务器/worker 子进程,check/api/explain/effects
输出与直接 CLI 逐字节一致(含错误/缺失文件/解析错误/目录参数/denyWarnings)、worker 逐旗标 allowlist 拒绝(`--watch`/`--verdict`/`--verdict-out`(无文件创建)/`--proof-*`/`--contract-coverage`/`--stub`/`--strict-wasm`/`--no-cache`/`--warn-unproven-index`/未知/短旗标/等号形式)与会话存活、同会话改文件后再查(源码行缓存清除)、`--root`/`--no-exec`/env 12 项剥离、
`--timeout` 超时后仍存活/重启、worker 崩溃回退 `spawnSync` 一次、单响应 >8 MiB 回退 `spawnSync` 的 ENOBUFS 契约、批量/顺序/EOF、stdout 纯净;以及 12 项 env 污染与缓存命中路径。
**worker 测试: 79 通过, 0 失败**(与 mcp_test 合计 182 断言;约 12 秒)。
