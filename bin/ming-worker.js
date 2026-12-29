#!/usr/bin/env node
// bin/ming-worker.js — A3b: MCP 常驻静态工具 worker(零依赖,Node ≥18;内部私有协议)
//
// 由 bin/ming-mcp.js 以子进程启动(stdio 管道隔离);也用于独立测试。
// 协议:stdin 每行一条 JSON 请求 {id, argv};stdout 每行一条 JSON 响应
//       {id, exitCode, stdout, stderr}(仅这四键;stdout 只写协议,不混工具输出)。
// 安全边界:
//   * allowlist 仅 check|api|explain|effects(其余命令具名拒绝,exitCode=2;
//     run/test/doctor 等永不在此执行);
//   * 逐旗标 allowlist(fail-closed):仅接受 MCP 静态路由实际使用的旗标——
//       check  : --json, --deny-warnings
//       api    : --json
//       explain: --json
//       effects: --json
//     其余任意旗标(如 --watch/--verdict/--verdict-out/--proof-report/--proof-format/
//     --proof-manifest/--contract-coverage/--stub/--strict-wasm/--no-cache/
//     --warn-unproven-index、未知旗标、-o/-h 等短旗标、`--` 与 `--flag=value` 形式)
//     一律在校验阶段具名拒绝(exitCode=2、stdout 空、不调用 runCli、无文件写入等副作用);
//   * 复用 bin/ming.js 的可调用 runCli(argv, hooks) 逐请求捕获进程输出,不写真实 stdout/stderr;
//   * 每请求前清空 src/diag.js 的源码行缓存(同一会话内文件修改后诊断摘录不陈旧);
//   * 不调用 process.exit();stdin EOF 后等队列排空并自然退出 0;请求内异常转为非零响应,worker 存活。
import { runCli } from './ming.js';
import { clearSourceCache } from '../src/diag.js';

const ALLOWED_COMMANDS = new Set(['check', 'api', 'explain', 'effects']);
// 布尔旗标精确匹配(不接受 =value 变体);与 bin/ming-mcp.js 各静态工具 argv 构造一一对应。
const ALLOWED_FLAGS = new Map([
  ['check', new Set(['--json', '--deny-warnings'])],
  ['api', new Set(['--json'])],
  ['explain', new Set(['--json'])],
  ['effects', new Set(['--json'])],
]);
const protocolWrite = process.stdout.write.bind(process.stdout);

function toText(chunk) {
  if (typeof chunk === 'string') return chunk;
  if (chunk instanceof Uint8Array) return Buffer.from(chunk).toString('utf8');
  return String(chunk);
}

function makeCapture(list) {
  return function write(chunk, encoding, cb) {
    list.push(toText(chunk));
    const callback = typeof encoding === 'function' ? encoding : cb;
    if (typeof callback === 'function') queueMicrotask(callback);
    return true;
  };
}

function sendResponse(obj) {
  try {
    protocolWrite(`${JSON.stringify(obj)}${'\n'}`);
  } catch { /* stdout 已关闭:尽力而为 */ }
}

async function runRequest(req) {
  if (req === null || typeof req !== 'object' || Array.isArray(req)
    || !(typeof req.id === 'number' || typeof req.id === 'string')
    || !Array.isArray(req.argv) || !req.argv.every((x) => typeof x === 'string')) {
    const id = req && typeof req === 'object' && !Array.isArray(req)
      && (typeof req.id === 'number' || typeof req.id === 'string') ? req.id : null;
    return { id, exitCode: 2, stdout: '', stderr: '[ming-worker] 无效请求:需要 {id, argv: string[]}\n' };
  }
  const cmd = req.argv[0];
  if (typeof cmd !== 'string' || !ALLOWED_COMMANDS.has(cmd)) {
    return {
      id: req.id,
      exitCode: 2,
      stdout: '',
      stderr: `[ming-worker] 拒绝命令 "${cmd ?? ''}":仅允许 check|api|explain|effects\n`,
    };
  }
  const allowedFlags = ALLOWED_FLAGS.get(cmd);
  for (let i = 1; i < req.argv.length; i++) {
    const tok = req.argv[i];
    if (tok.startsWith('-') && !allowedFlags.has(tok)) {
      const list = allowedFlags.size ? [...allowedFlags].join('|') : '无旗标';
      return {
        id: req.id,
        exitCode: 2,
        stdout: '',
        stderr: `[ming-worker] 拒绝旗标 "${tok}":${cmd} 仅允许 ${list}\n`,
      };
    }
  }
  const out = [];
  const err = [];
  const origOut = process.stdout.write;
  const origErr = process.stderr.write;
  process.stdout.write = makeCapture(out);
  process.stderr.write = makeCapture(err);
  let exitCode = 1;
  try {
    clearSourceCache();
    const hooks = {
      writeFd(fd, data) {
        const s = toText(data);
        if (fd === 1) out.push(s);
        else if (fd === 2) err.push(s);
      },
    };
    const result = await runCli(req.argv.slice(), hooks);
    if (typeof result === 'number' && Number.isFinite(result)) exitCode = result;
    else if (result === null || result === undefined) exitCode = 0;
    else exitCode = result ? 1 : 0;
  } catch (e) {
    exitCode = 1;
    err.push(`[ming-worker] 内部错误:${e?.stack ?? e}\n`);
  } finally {
    process.stdout.write = origOut;
    process.stderr.write = origErr;
    try { clearSourceCache(); } catch { /* 尽力而为 */ }
  }
  return { id: req.id, exitCode, stdout: out.join(''), stderr: err.join('') };
}

let chain = Promise.resolve();
let pending = 0;
let eof = false;

function enqueueLine(line) {
  if (!line.trim()) return;
  pending++;
  const task = chain.then(async () => {
    // 活跃请求期间保持事件循环存活(异步动态 import 的等待不依赖 stdin handle)。
    const keepAlive = setInterval(() => {}, 1000);
    let req = null;
    try {
      try {
        req = JSON.parse(line);
      } catch {
        sendResponse({ id: null, exitCode: 2, stdout: '', stderr: '[ming-worker] 无效 JSON 请求\n' });
        return;
      }
      const res = await runRequest(req);
      sendResponse(res);
    } catch (e) {
      const id = req && typeof req === 'object' && !Array.isArray(req)
        && (typeof req.id === 'number' || typeof req.id === 'string') ? req.id : null;
      sendResponse({ id, exitCode: 1, stdout: '', stderr: `[ming-worker] 内部错误:${e?.stack ?? e}\n` });
    } finally {
      clearInterval(keepAlive);
      pending--;
    }
  });
  chain = task.catch(() => {});
}

let inbuf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  inbuf += chunk;
  let idx;
  while ((idx = inbuf.indexOf('\n')) >= 0) {
    let line = inbuf.slice(0, idx);
    inbuf = inbuf.slice(idx + 1);
    if (line.endsWith('\r')) line = line.slice(0, -1);
    enqueueLine(line);
  }
});

function finishInput() {
  if (eof) return;
  eof = true;
  if (inbuf.trim()) {
    const line = inbuf.replace(/\r$/, '');
    inbuf = '';
    enqueueLine(line);
  } else {
    inbuf = '';
  }
  if (pending === 0) {
    process.exitCode = 0;
    return;
  }
  const keepAlive = setInterval(() => {}, 1000);
  chain.then(() => {
    clearInterval(keepAlive);
    process.exitCode = 0;
  });
}

process.stdin.on('end', finishInput);
process.stdin.on('error', () => { finishInput(); });
