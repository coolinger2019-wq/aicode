#!/usr/bin/env node
// bin/ming-mcp.js — Ming MCP 服务器(stdio,JSON-RPC 2.0,零依赖,Node ≥18)
// 传输:换行分隔 JSON(每行一条消息);同时容错 LSP 风格 Content-Length: 字节分帧。
// stdout 只写协议消息;所有日志/诊断只走 stderr。子进程:
//   spawnSync(process.execPath, [bin/ming.js, ...argv], { shell:false, timeout, maxBuffer })
// 路径参数相对服务器启动时的 cwd 解析;用户 run args 只放在 `--` 之后,不进入 ming 旗标区。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MING_BIN = path.join(__dirname, 'ming.js');
const CWD = process.cwd();

const SERVER_NAME = 'ming-mcp';
const DEFAULT_PROTOCOL_VERSION = '2024-11-05';
const SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'];
const MAX_MESSAGE_BYTES = 4 * 1024 * 1024;
const MAX_CHILD_OUTPUT = 8 * 1024 * 1024;
const CHILD_TIMEOUT_MS = 30_000;
const DOCTOR_TIMEOUT_MS = 60_000;
const RUN_DEFAULT_TIMEOUT_MS = 10_000;
const RUN_MAX_TIMEOUT_MS = 30_000;

function readVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    if (pkg && typeof pkg.version === 'string' && pkg.version) return pkg.version;
  } catch { /* 回退到与 bin/ming.js VERSION 同步的常量 */ }
  return '1.26.0';
}
const VERSION = readVersion();

// 子进程环境:继承服务器环境,但剥离子工具链控制/观测旗标(否则开发者 shell 导出的
// MING_WASM_STRICT / MING_ALLOC_TRACE / MING_STATS 等会改变命令语义或污染 stderr/工具文本)。
// 保留 MING_CC、PATH 等工具链条目;代理变量与其他环境原样继承。
const CHILD_ENV_STRIP = new Set([
  'ming_wasm_strict', 'ming_no_opt', 'ming_alloc_trace', 'ming_stats',
  'ming_wasm_debug', 'ming_perf_rss',
]);
const CHILD_ENV = Object.fromEntries(
  Object.entries(process.env).filter(([k, v]) => v !== undefined && !CHILD_ENV_STRIP.has(k.toLowerCase())),
);

const HELP = `ming-mcp v${VERSION} — Ming 语言 MCP 服务器(stdio, JSON-RPC 2.0)

用法:
  node bin/ming-mcp.js                启动 stdio MCP 服务器(换行分隔 JSON;兼容 Content-Length 分帧)
  node bin/ming-mcp.js --help         显示本帮助
  node bin/ming-mcp.js --version      显示版本
  node bin/ming-mcp.js --print-tools  打印 tools/list 结果 JSON(调试)

说明:
  * 工具: ming_check / ming_run / ming_test / ming_api / ming_explain / ming_effects / ming_doctor
  * 相对路径按服务器启动时的 cwd 解析;子进程 argv 直传,不经过 shell。
  * stdout 仅协议消息;日志与诊断只写 stderr。详见 docs/mcp.md。
`;

// ---------- 参数校验(手写 JSON Schema 子集:object/string/boolean/integer/array) ----------
const S = (description, extra = {}) => ({ type: 'string', description, ...extra });
const B = (description) => ({ type: 'boolean', description });
const I = (description, extra = {}) => ({ type: 'integer', description, ...extra });

function validateValue(schema, value, where, errs) {
  const t = schema.type;
  if (t === 'object') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      errs.push(`${where} 必须是对象`);
      return;
    }
    for (const r of schema.required ?? []) {
      if (!Object.prototype.hasOwnProperty.call(value, r)) errs.push(`${where}.${r} 为必填`);
    }
    for (const k of Object.keys(value)) {
      if (schema.properties && Object.prototype.hasOwnProperty.call(schema.properties, k)) {
        validateValue(schema.properties[k], value[k], `${where}.${k}`, errs);
      } else if (schema.additionalProperties === false) {
        errs.push(`${where}.${k} 不是可识别的参数`);
      }
    }
    return;
  }
  if (t === 'string') {
    if (typeof value !== 'string') { errs.push(`${where} 必须是字符串`); return; }
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      errs.push(`${where} 长度不能小于 ${schema.minLength}`);
    }
    return;
  }
  if (t === 'boolean') {
    if (typeof value !== 'boolean') errs.push(`${where} 必须是布尔值`);
    return;
  }
  if (t === 'integer') {
    if (!Number.isInteger(value)) { errs.push(`${where} 必须是整数`); return; }
    if (schema.minimum !== undefined && value < schema.minimum) errs.push(`${where} 不能小于 ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) errs.push(`${where} 不能大于 ${schema.maximum}`);
    return;
  }
  if (t === 'array') {
    if (!Array.isArray(value)) { errs.push(`${where} 必须是数组`); return; }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      errs.push(`${where} 元素个数不能超过 ${schema.maxItems}`);
    }
    if (schema.items) value.forEach((v, i) => validateValue(schema.items, v, `${where}[${i}]`, errs));
  }
}

// ---------- 子进程调用 ----------
function runMing(argv, timeoutMs) {
  let r;
  try {
    r = spawnSync(process.execPath, [MING_BIN, ...argv], {
      cwd: CWD,
      env: CHILD_ENV,
      encoding: 'utf8',
      timeout: timeoutMs,
      maxBuffer: MAX_CHILD_OUTPUT,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'], // 子进程绝不读取 MCP 的 stdin
    });
  } catch (e) {
    return {
      exitCode: null, stdout: '', stderr: '', timedOut: false,
      note: `[ming-mcp] 启动子进程失败: ${e?.message ?? e}`,
    };
  }
  const stdout = typeof r.stdout === 'string' ? r.stdout : '';
  let stderr = typeof r.stderr === 'string' ? r.stderr : '';
  let exitCode = typeof r.status === 'number' ? r.status : null;
  let timedOut = false;
  let note = null;
  if (r.error) {
    if (r.error.code === 'ETIMEDOUT') {
      timedOut = true;
      exitCode = null;
    } else {
      // 例如 ENOBUFS(超过 8 MiB 输出上限):子进程未正常结束
      note = `[ming-mcp] 子进程错误(${r.error.code ?? 'ERR'}): ${r.error.message ?? r.error}`;
      exitCode = null;
    }
  }
  return { exitCode, stdout, stderr, timedOut, note };
}

function composeJsonText(r) {
  let text = r.stdout;
  if (r.stderr) {
    if (text && !text.endsWith('\n')) text += '\n';
    text += `[stderr]\n${r.stderr}`;
  }
  if (r.note) {
    if (text && !text.endsWith('\n')) text += '\n';
    text += r.note;
  }
  return text;
}

// JSON 类工具契约:text = 子进程 stdout 原文(默认附加 --json);stderr 非空时追加
// `[stderr]\n...` 段;超时/启动错误追加 `[ming-mcp] ...`;exitCode≠0 或超时 → isError=true。
function jsonToolResult(argv, timeoutMs) {
  const r = runMing(argv, timeoutMs);
  let text = composeJsonText(r);
  if (r.timedOut) {
    if (text && !text.endsWith('\n')) text += '\n';
    text += `[ming-mcp] 子进程超时(${timeoutMs} ms)`;
  }
  const isError = r.exitCode !== 0 || r.timedOut;
  return { content: [{ type: 'text', text }], isError };
}

// ---------- 工具定义 ----------
const TOOLS = [
  {
    name: 'ming_check',
    description: '对 .ming 文件或目录做静态检查(等价 `ming check <path> [--json]`)。默认返回 `ming check --json` 的原始 JSON 文本;退出码非 0 时 isError=true。',
    inputSchema: {
      type: 'object',
      properties: {
        path: S('待检查的 .ming 文件或目录(相对服务器 cwd 或绝对路径)', { minLength: 1 }),
        json: B('是否附加 --json 并返回 JSON 文本(默认 true;false 时返回人读输出)'),
        denyWarnings: B('附加 --deny-warnings:任意 W3xxx 警告也视为失败(exit 1)'),
        strictWasm: B('附加 --strict-wasm:wasm 分层回落时 exit 2'),
      },
      required: ['path'],
      additionalProperties: false,
    },
    handler(a) {
      const argv = ['check', path.resolve(CWD, a.path)];
      if (a.json !== false) argv.push('--json');
      if (a.denyWarnings) argv.push('--deny-warnings');
      if (a.strictWasm) argv.push('--strict-wasm');
      return jsonToolResult(argv, CHILD_TIMEOUT_MS);
    },
  },
  {
    name: 'ming_run',
    description: '运行 .ming 程序(等价 `ming run <path> [flags] [-- ...args]`)。返回 json 文本 {"exitCode","stdout","stderr","timedOut"};退出码非 0 或超时 → isError=true。args 只作为 `--` 之后的程序参数传入。',
    inputSchema: {
      type: 'object',
      properties: {
        path: S('待运行的 .ming 文件(相对服务器 cwd 或绝对路径)', { minLength: 1 }),
        args: {
          type: 'array',
          description: '传给程序的参数(位于 `--` 之后,不进入 ming 旗标区)',
          items: { type: 'string', description: '单个程序参数' },
        },
        tree: B('使用树引擎(--tree)'),
        noWasm: B('关闭 wasm 分层(--no-wasm)'),
        timeoutMs: I('子进程超时毫秒数(默认 10000,上限 30000)', { minimum: 1, maximum: RUN_MAX_TIMEOUT_MS }),
        maxSteps: I('附加 --max-steps N(步数配额)', { minimum: 0 }),
        maxAlloc: I('附加 --max-alloc N(分配配额)', { minimum: 0 }),
        maxMs: I('附加 --max-ms N(执行时间配额,毫秒)', { minimum: 0 }),
      },
      required: ['path'],
      additionalProperties: false,
    },
    handler(a) {
      const argv = ['run', path.resolve(CWD, a.path)];
      if (a.tree) argv.push('--tree');
      if (a.noWasm) argv.push('--no-wasm');
      if (a.maxSteps !== undefined) argv.push('--max-steps', String(a.maxSteps));
      if (a.maxAlloc !== undefined) argv.push('--max-alloc', String(a.maxAlloc));
      if (a.maxMs !== undefined) argv.push('--max-ms', String(a.maxMs));
      if (Array.isArray(a.args) && a.args.length) argv.push('--', ...a.args);
      const timeoutMs = a.timeoutMs ?? RUN_DEFAULT_TIMEOUT_MS;
      const r = runMing(argv, timeoutMs);
      let stderr = r.stderr;
      if (r.note) stderr = stderr ? `${stderr}\n${r.note}` : r.note;
      const payload = { exitCode: r.exitCode, stdout: r.stdout, stderr, timedOut: r.timedOut };
      return {
        content: [{ type: 'text', text: JSON.stringify(payload) }],
        isError: r.exitCode !== 0 || r.timedOut,
      };
    },
  },
  {
    name: 'ming_test',
    description: '运行 .ming 文件/目录中的 test 块(等价 `ming test <path> --json [--filter F] [--deny-warnings]`)。返回 `ming test --json` 原始 JSON 文本;有失败或退出码非 0 时 isError=true。',
    inputSchema: {
      type: 'object',
      properties: {
        path: S('待测试的 .ming 文件或目录(相对服务器 cwd 或绝对路径)', { minLength: 1 }),
        filter: S('只运行匹配的测试名(--filter 名称)', { minLength: 1 }),
        denyWarnings: B('附加 --deny-warnings:出现任意 W3xxx 警告即失败'),
      },
      required: ['path'],
      additionalProperties: false,
    },
    handler(a) {
      const argv = ['test', path.resolve(CWD, a.path), '--json'];
      if (a.filter !== undefined) argv.push('--filter', a.filter);
      if (a.denyWarnings) argv.push('--deny-warnings');
      return jsonToolResult(argv, CHILD_TIMEOUT_MS);
    },
  },
  {
    name: 'ming_api',
    description: '查询 Ming 标准库 API(等价 `ming api [module] [fn] --json`)。不传参数列出模块;传 module 列出函数;传 module+fn 查看签名/效果/panics/cost。',
    inputSchema: {
      type: 'object',
      properties: {
        module: S('标准库模块名,如 str 或 std.str', { minLength: 1 }),
        fn: S('函数名(需要同时提供 module),如 join', { minLength: 1 }),
      },
      required: [],
      additionalProperties: false,
    },
    handler(a) {
      if (a.fn !== undefined && a.module === undefined) {
        throw new RpcError(-32602, 'Invalid params: 提供 fn 时必须同时提供 module');
      }
      const argv = ['api'];
      if (a.module !== undefined) argv.push(a.module);
      if (a.fn !== undefined) argv.push(a.fn);
      argv.push('--json');
      return jsonToolResult(argv, CHILD_TIMEOUT_MS);
    },
  },
  {
    name: 'ming_explain',
    description: '解释某个源码位置(1 基行/列)最内层调用的签名、效果、panics、cost(等价 `ming explain <file>:<line>[:<col>] --json`)。',
    inputSchema: {
      type: 'object',
      properties: {
        file: S('Ming 源文件路径(相对服务器 cwd 或绝对路径)', { minLength: 1 }),
        line: I('行号(1 基)', { minimum: 1 }),
        col: I('列号(1 基,可选)', { minimum: 1 }),
      },
      required: ['file', 'line'],
      additionalProperties: false,
    },
    handler(a) {
      const abs = path.resolve(CWD, a.file);
      const loc = `${abs}:${a.line}${a.col !== undefined ? `:${a.col}` : ''}`;
      return jsonToolResult(['explain', loc, '--json'], CHILD_TIMEOUT_MS);
    },
  },
  {
    name: 'ming_effects',
    description: '列出 .ming 文件顶层函数与声明的效果(等价 `ming effects <file> --json`)。返回 JSON 文本;退出码非 0 时 isError=true。',
    inputSchema: {
      type: 'object',
      properties: {
        file: S('Ming 源文件路径(相对服务器 cwd 或绝对路径)', { minLength: 1 }),
      },
      required: ['file'],
      additionalProperties: false,
    },
    handler(a) {
      return jsonToolResult(['effects', path.resolve(CWD, a.file), '--json'], CHILD_TIMEOUT_MS);
    },
  },
  {
    name: 'ming_doctor',
    description: '环境自检(等价 `ming doctor --json`):Node/Ming 版本、核心模块、WebAssembly、C 编译器、docs_check、ming.toml。返回 JSON 文本;存在 fail 项时 isError=true。',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    handler() {
      return jsonToolResult(['doctor', '--json'], DOCTOR_TIMEOUT_MS);
    },
  },
];

const TOOL_MAP = new Map(TOOLS.map((t) => [t.name, t]));

class RpcError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function callTool(params) {
  if (typeof params.name !== 'string' || !params.name) {
    throw new RpcError(-32602, 'Invalid params: tools/call 需要 name(非空字符串)');
  }
  const tool = TOOL_MAP.get(params.name);
  if (!tool) throw new RpcError(-32602, `Unknown tool: ${params.name}`);
  let args = params.arguments;
  if (args === undefined) args = {};
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    throw new RpcError(-32602, 'Invalid params: arguments 必须是对象');
  }
  const errs = [];
  validateValue(tool.inputSchema, args, 'arguments', errs);
  if (errs.length) throw new RpcError(-32602, `Invalid params: ${errs.join('; ')}`);
  return tool.handler(args);
}

// ---------- JSON-RPC 2.0 分发 ----------
const NOT_HANDLED = Symbol('NOT_HANDLED');

function dispatch(method, params) {
  switch (method) {
    case 'initialize': {
      // MCP 规范:请求的版本受支持则回显,否则回服务端支持的版本(默认 2024-11-05)。
      const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : null;
      const pv = requested !== null && SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
        ? requested
        : DEFAULT_PROTOCOL_VERSION;
      return {
        protocolVersion: pv,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, version: VERSION },
        instructions: 'Ming 语言工具链 MCP 服务器:ming_check / ming_run / ming_test / ming_api / ming_explain / ming_effects / ming_doctor。',
      };
    }
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return {}; // 通知通常无 id(不回复);带 id 时宽容地返回空对象
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: TOOLS };
    case 'tools/call':
      return callTool(params);
    default:
      return NOT_HANDLED;
  }
}

function makeError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

function processMessage(msg) {
  if (msg === null || typeof msg !== 'object' || Array.isArray(msg)) {
    return makeError(null, -32600, 'Invalid Request');
  }
  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id');
  const rawId = hasId ? msg.id : null;
  const idOk = !hasId || rawId === null || typeof rawId === 'string' || (typeof rawId === 'number' && Number.isFinite(rawId));
  const echoId = hasId && idOk ? rawId : null;
  // JSON-RPC 2.0:jsonrpc 必须为 "2.0";id 若给出必须合法;method 必须是非空字符串
  // (无 id 但 method 非法也要回 -32600,只有合法形状的无 id 消息才算通知不回复)。
  if (msg.jsonrpc !== '2.0') {
    return makeError(echoId, -32600, 'Invalid Request: jsonrpc 必须为 "2.0"');
  }
  if (!idOk) return makeError(null, -32600, 'Invalid Request: id 必须是字符串、数字或 null');
  if (typeof msg.method !== 'string' || msg.method.length === 0) {
    return makeError(echoId, -32600, 'Invalid Request: method 必须是非空字符串');
  }
  const isNotification = !hasId;
  if (msg.params !== undefined && (msg.params === null || typeof msg.params !== 'object' || Array.isArray(msg.params))) {
    return isNotification ? null : makeError(echoId, -32602, 'Invalid params: params 必须是对象');
  }
  if (isNotification) {
    // notifications/initialized、notifications/cancelled 及任何无 id 消息:不回复
    return null;
  }
  try {
    const result = dispatch(msg.method, msg.params ?? {});
    if (result === NOT_HANDLED) return makeError(echoId, -32601, `Method not found: ${msg.method}`);
    return { jsonrpc: '2.0', id: echoId, result };
  } catch (e) {
    if (e instanceof RpcError) return makeError(echoId, e.code, e.message);
    process.stderr.write(`[ming-mcp] 内部错误: ${e?.stack ?? e}\n`);
    return makeError(echoId, -32603, 'Internal error');
  }
}

function sendRaw(obj) {
  try {
    process.stdout.write(`${JSON.stringify(obj)}\n`);
  } catch (e) {
    if (process.env.MING_MCP_DEBUG === '1') process.stderr.write(`[ming-mcp] stdout 写入失败: ${e?.message ?? e}\n`);
  }
}

function handleMessageText(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    sendRaw(makeError(null, -32700, 'Parse error'));
    return;
  }
  if (Array.isArray(parsed)) {
    if (parsed.length === 0) {
      sendRaw(makeError(null, -32600, 'Invalid Request: 空批量请求'));
      return;
    }
    const responses = [];
    for (const item of parsed) {
      const res = processMessage(item);
      if (res) responses.push(res);
    }
    if (responses.length) sendRaw(responses);
    return;
  }
  const res = processMessage(parsed);
  if (res) sendRaw(res);
}

// ---------- stdio 分帧:换行 JSON(主)+ Content-Length 字节分帧(容错) ----------
let inbuf = Buffer.alloc(0);

function isContentLengthHeader(buf) {
  return /^content-length[ \t]*:/i.test(buf.subarray(0, Math.min(buf.length, 24)).toString('latin1'));
}

function maybeContentLengthHeader(buf) {
  const head = buf.subarray(0, Math.min(buf.length, 20)).toString('latin1').toLowerCase();
  const key = 'content-length';
  if (head.length <= key.length) return key.startsWith(head);
  return head.startsWith(key) && /^[ \t]*$/.test(head.slice(key.length));
}

function pump(final) {
  for (;;) {
    // 跳过帧间空行/CRLF
    let skip = 0;
    while (skip < inbuf.length && (inbuf[skip] === 0x0a || inbuf[skip] === 0x0d)) skip++;
    if (skip > 0) inbuf = inbuf.subarray(skip);
    if (inbuf.length === 0) return;

    if (isContentLengthHeader(inbuf)) {
      let sepIdx = inbuf.indexOf('\r\n\r\n');
      let sepLen = 4;
      if (sepIdx < 0) {
        sepIdx = inbuf.indexOf('\n\n');
        sepLen = 2;
      }
      if (sepIdx < 0) {
        if (inbuf.length > 65536 || final) {
          if (final) process.stderr.write('[ming-mcp] EOF 时 Content-Length 头不完整,已丢弃\n');
          inbuf = Buffer.alloc(0);
          return;
        }
        return; // 等头部到齐
      }
      const headerText = inbuf.subarray(0, sepIdx).toString('latin1');
      const m = /^content-length[ \t]*:[ \t]*(\d+)/i.exec(headerText);
      if (!m) {
        inbuf = inbuf.subarray(sepIdx + sepLen);
        sendRaw(makeError(null, -32700, 'Parse error: 无效的 Content-Length 头'));
        continue;
      }
      const len = Number(m[1]);
      const bodyStart = sepIdx + sepLen;
      if (!Number.isSafeInteger(len) || len < 0 || len > MAX_MESSAGE_BYTES) {
        // 仅消费该头(不丢弃缓冲区里已到达的后续帧),继续按正常分帧解析
        inbuf = inbuf.subarray(bodyStart);
        sendRaw(makeError(null, -32600, 'Invalid Request: 消息超过 4 MiB 上限或 Content-Length 无效'));
        continue;
      }
      if (inbuf.length < bodyStart + len) {
        if (final) {
          process.stderr.write('[ming-mcp] EOF 时 Content-Length 帧体不完整,已丢弃\n');
          inbuf = Buffer.alloc(0);
        }
        return; // 等帧体到齐(按字节)
      }
      const body = inbuf.subarray(bodyStart, bodyStart + len).toString('utf8');
      inbuf = inbuf.subarray(bodyStart + len);
      handleMessageText(body);
      continue;
    }

    if (!final && maybeContentLengthHeader(inbuf)) return; // 头部前缀尚未收全

    const nl = inbuf.indexOf(0x0a);
    if (nl < 0) {
      if (inbuf.length > MAX_MESSAGE_BYTES) {
        inbuf = Buffer.alloc(0);
        sendRaw(makeError(null, -32600, 'Invalid Request: 单条消息超过 4 MiB 上限'));
        return;
      }
      if (final) {
        const rest = inbuf.toString('utf8');
        inbuf = Buffer.alloc(0);
        if (rest.trim()) handleMessageText(rest.replace(/\r$/, ''));
      }
      return;
    }
    const lineBuf = inbuf.subarray(0, nl);
    inbuf = inbuf.subarray(nl + 1);
    if (lineBuf.length > MAX_MESSAGE_BYTES) {
      sendRaw(makeError(null, -32600, 'Invalid Request: 单条消息超过 4 MiB 上限'));
      continue;
    }
    let line = lineBuf.toString('utf8');
    if (line.endsWith('\r')) line = line.slice(0, -1);
    if (!line.trim()) continue;
    handleMessageText(line);
  }
}

function serve() {
  process.stdin.on('data', (chunk) => {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    inbuf = inbuf.length ? Buffer.concat([inbuf, buf]) : buf;
    pump(false);
  });
  process.stdin.on('end', () => {
    pump(true);
    process.exitCode = 0;
  });
  process.stdin.on('error', (e) => {
    if (process.env.MING_MCP_DEBUG === '1') process.stderr.write(`[ming-mcp] stdin 错误: ${e?.message ?? e}\n`);
    process.exitCode = 0;
  });
  process.stdout.on('error', (e) => {
    // 客户端关闭管道(EPIPE):静默退出 0
    if (e && (e.code === 'EPIPE' || e.code === 'ERR_STREAM_DESTROYED')) process.exit(0);
    if (process.env.MING_MCP_DEBUG === '1') process.stderr.write(`[ming-mcp] stdout 错误: ${e?.message ?? e}\n`);
  });
  const onSignal = () => { process.exit(0); };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
}

// ---------- 入口 ----------
const argv = process.argv.slice(2);
if (argv.length === 0) {
  serve();
} else {
  const a = argv[0];
  if (a === '--help' || a === '-h') {
    process.stdout.write(HELP);
  } else if (a === '--version' || a === '-v') {
    process.stdout.write(`${SERVER_NAME} v${VERSION}\n`);
  } else if (a === '--print-tools') {
    process.stdout.write(`${JSON.stringify({ tools: TOOLS }, null, 2)}\n`);
  } else {
    process.stderr.write(`ming-mcp: 未知参数 "${a}"\n\n${HELP}`);
    process.exitCode = 2;
  }
}
