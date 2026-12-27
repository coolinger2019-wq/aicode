// tests/mcp_test.mjs — bin/ming-mcp.js 独立集成测试(stdio JSON-RPC 2.0,无外网/无端口)
// 用法:node tests/mcp_test.mjs  → 打印 ✓/✗ 与「MCP 测试: N 通过, M 失败」,exit 0/1。
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = path.join(ROOT, 'bin', 'ming-mcp.js');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ming-mcp-test-')));
const FIXTURES = {
  'ok.ming': 'fn main() with io {\n    print("ok");\n}\n',
  'bad.ming': 'fn main() with io {\n    let x: i64 = "s";\n    print(x);\n}\n',
  'hello.ming': 'fn main() with io {\n    print("hi");\n}\n',
  'args.ming': 'fn main(args: Vec[Untrusted[str]]) with io {\n    print(str(args.len()));\n    print(args[0]);\n}\n',
  't.ming': 'test t1 {\n    assert_eq(1 + 1, 2);\n}\n',
  't_fail.ming': 'test bad_one {\n    assert_eq(1, 2);\n}\n',
  'explain.ming': 'use std.str;\n\nfn main() with io {\n    print(str.join(["a", "b"]));\n}\n',
  'effects.ming': 'fn helper(x: i64) -> i64 {\n    x + 1\n}\n\nfn main() with io {\n    print(str(helper(1)));\n}\n',
  'panic.ming': 'fn main() with io {\n    let x: i64 = 9223372036854775807;\n    print(str(x + 1));\n}\n',
  'args_shell.ming': 'fn main(args: Vec[Untrusted[str]]) with io {\n    print(str(args.len()));\n    print(args[0]);\n    print(args[1]);\n    print(args[2]);\n}\n',
};
for (const [name, content] of Object.entries(FIXTURES)) fs.writeFileSync(path.join(TMP, name), content);
// 中文/空格路径 + `..` 路径解析用例
const SUBDIR = path.join(TMP, '子目录 空格');
fs.mkdirSync(SUBDIR, { recursive: true });
fs.writeFileSync(path.join(SUBDIR, '你好.ming'), 'fn main() with io {\n    print("你好");\n}\n');

// P2-3d-1 加固旗标夹具:--root 围栏目录(服务器 cwd=TMP,root=JAIL,内容刻意不同)+ 围栏外目录
const JAIL = path.join(TMP, 'jail root');
fs.mkdirSync(path.join(JAIL, 'sub'), { recursive: true });
const OUTSIDE = path.join(TMP, 'outside jail');
fs.mkdirSync(OUTSIDE, { recursive: true });
const JAIL_FILES = {
  'jail-only.ming': FIXTURES['ok.ming'],
  'ok.ming': FIXTURES['ok.ming'],
  'hello.ming': FIXTURES['hello.ming'],
  't.ming': FIXTURES['t.ming'],
  'explain.ming': FIXTURES['explain.ming'],
  'effects.ming': FIXTURES['effects.ming'],
  'sub/nested.ming': FIXTURES['ok.ming'],
  'data.txt': 'jailed-data\n',
  'read_rel.ming': 'use std.fs;\n\nfn main() with io, fs {\n    print(str(std.fs.exists("data.txt")));\n}\n',
  'marker.ming': 'use std.fs;\n\nfn main() with io, fs {\n    let _ = std.fs.write_file("marker.txt", "spawned");\n}\n',
};
for (const [name, content] of Object.entries(JAIL_FILES)) fs.writeFileSync(path.join(JAIL, name), content);
fs.writeFileSync(path.join(OUTSIDE, 'secret.ming'), FIXTURES['ok.ming']);
let symlinkOk = true;
try {
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  fs.symlinkSync(OUTSIDE, path.join(JAIL, 'escape-link'), linkType);
  fs.symlinkSync(path.join(JAIL, 'sub'), path.join(JAIL, 'inside-link'), linkType);
} catch { symlinkOk = false; }

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) {
    passed++;
    console.log(`✓ ${name}`);
  } else {
    failed++;
    const d = detail ? ` — ${String(detail).replace(/\s+/g, ' ').slice(0, 300)}` : '';
    console.log(`✗ ${name}${d}`);
  }
}
function section(title) {
  console.log(`\n— ${title} —`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const child = spawn(process.execPath, [SERVER], {
  cwd: TMP,
  stdio: ['pipe', 'pipe', 'pipe'],
  windowsHide: true,
});

// ---- 测试客户端:按行读 stdout,按 id/谓词配对待测响应 ----
let outBuf = '';
let stderrText = '';
const entries = []; // 未被消费的服务器消息
const allEntries = []; // 全部消息(含已消费)
const waiters = [];
const rawLines = [];
const badStdout = [];
const arrival = [];

const exitPromise = new Promise((resolve) => {
  child.on('close', (code, signal) => resolve({ code, signal }));
  child.on('error', (err) => resolve({ code: null, signal: null, error: String(err?.message ?? err) }));
});
child.stderr.setEncoding('utf8');
child.stderr.on('data', (c) => { stderrText += c; });
child.stdout.setEncoding('utf8');
child.stdout.on('data', (chunk) => {
  outBuf += chunk;
  let idx;
  while ((idx = outBuf.indexOf('\n')) >= 0) {
    let line = outBuf.slice(0, idx);
    outBuf = outBuf.slice(idx + 1);
    if (line.endsWith('\r')) line = line.slice(0, -1);
    rawLines.push(line);
    if (!line.trim()) { badStdout.push(line); continue; }
    let msg;
    try { msg = JSON.parse(line); } catch { badStdout.push(line); continue; }
    if (msg === null || typeof msg !== 'object'
      || (Array.isArray(msg) ? (msg.length === 0 || !msg.every((m) => m && typeof m === 'object' && m.jsonrpc === '2.0')) : msg.jsonrpc !== '2.0')) {
      badStdout.push(line);
    }
    arrival.push(Array.isArray(msg) ? msg.map((m) => (m && typeof m === 'object' ? m.id : null)) : msg?.id);
    deliver(msg);
  }
});

function deliver(entry) {
  allEntries.push(entry);
  for (let i = 0; i < waiters.length; i++) {
    const w = waiters[i];
    let hit = false;
    try { hit = w.predicate(entry); } catch { hit = false; }
    if (hit) {
      waiters.splice(i, 1);
      clearTimeout(w.timer);
      w.resolve(entry);
      return;
    }
  }
  entries.push(entry);
}

function waitForEntry(predicate, timeout = 15000, label = 'entry') {
  for (let i = 0; i < entries.length; i++) {
    if (predicate(entries[i])) return Promise.resolve(entries.splice(i, 1)[0]);
  }
  return new Promise((resolve, reject) => {
    const w = { predicate, resolve, timer: null };
    w.timer = setTimeout(() => {
      const idx = waiters.indexOf(w);
      if (idx >= 0) waiters.splice(idx, 1);
      reject(new Error(`等待响应超时(${timeout}ms): ${label}; stderr=${stderrText.slice(0, 200)}`));
    }, timeout);
    waiters.push(w);
  });
}

let nextId = 1;
function sendRequest(method, params, timeout = 15000) {
  const id = nextId++;
  const msg = { jsonrpc: '2.0', id, method };
  if (params !== undefined) msg.params = params;
  child.stdin.write(`${JSON.stringify(msg)}\n`);
  const promise = waitForEntry((e) => !Array.isArray(e) && e !== null && typeof e === 'object' && e.id === id, timeout, `${method} id=${id}`);
  return { id, promise };
}
function request(method, params, timeout = 15000) {
  return sendRequest(method, params, timeout).promise;
}
async function rawNext(obj, timeout = 5000, label = '') {
  child.stdin.write(`${JSON.stringify(obj)}\n`);
  return waitForEntry((e) => !Array.isArray(e) && e !== null && typeof e === 'object', timeout, label || JSON.stringify(obj).slice(0, 80));
}
function notify(method, params) {
  const msg = { jsonrpc: '2.0', method };
  if (params !== undefined) msg.params = params;
  child.stdin.write(`${JSON.stringify(msg)}\n`);
}

function textOf(res) {
  return res && Array.isArray(res.content) && res.content[0] ? String(res.content[0].text ?? '') : '';
}
function parseJsonText(res) {
  try { return { ok: true, value: JSON.parse(textOf(res)) }; } catch (e) { return { ok: false, error: e, text: textOf(res) }; }
}
async function toolCall(name, args) {
  const res = await request('tools/call', { name, arguments: args });
  if (res.error) throw new Error(`tools/call ${name} 意外返回 JSON-RPC error: ${JSON.stringify(res.error)}`);
  return res.result;
}

// 独立一次性服务器(spawnSync):用于加固旗标测试;逐行解析 JSON-RPC 响应。
function runServerSync(args, lines, opts = {}) {
  const input = lines.map((x) => JSON.stringify(x)).join('\n') + '\n';
  const r = spawnSync(process.execPath, [SERVER, ...args], {
    input,
    encoding: 'utf8',
    cwd: opts.cwd ?? TMP,
    env: opts.env ?? process.env,
    timeout: opts.timeout ?? 60000,
    windowsHide: true,
  });
  const byId = new Map();
  const responses = [];
  for (const line of String(r.stdout ?? '').split('\n')) {
    if (!line.trim()) continue;
    try {
      const m = JSON.parse(line);
      if (m && typeof m === 'object' && !Array.isArray(m)) {
        responses.push(m);
        if (m.id !== undefined) byId.set(m.id, m);
      }
    } catch { /* 聚焦断言;协议纯净性由主会话测试锁定 */ }
  }
  return { status: r.status, stdout: String(r.stdout ?? ''), stderr: String(r.stderr ?? ''), byId, responses };
}
const rpcCall = (id, name, args) => ({
  jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args },
});
function rpcErrOk(res, code, includes) {
  return !!res && !!res.error && res.error.code === code
    && !Object.prototype.hasOwnProperty.call(res, 'result')
    && (includes === undefined || String(res.error.message ?? '').includes(includes));
}

const EXPECTED_TOOLS = ['ming_check', 'ming_run', 'ming_test', 'ming_api', 'ming_explain', 'ming_effects', 'ming_doctor'];
const EXPECTED_REQUIRED = {
  ming_check: ['path'],
  ming_run: ['path'],
  ming_test: ['path'],
  ming_api: [],
  ming_explain: ['file', 'line'],
  ming_effects: ['file'],
  ming_doctor: [],
};

try {
  // ---------- 1. 握手与基础协议 ----------
  section('initialize / notifications / ping');
  const init = await request('initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'mcp-test', version: '1.0.0' },
  });
  check('initialize 回显 protocolVersion 且 id 匹配', init.id === 1 && init.result?.protocolVersion === '2025-03-26', JSON.stringify(init));
  check(
    'initialize 含 capabilities.tools 与 serverInfo{name,version}',
    init.result?.capabilities?.tools && typeof init.result.capabilities.tools === 'object'
      && init.result?.serverInfo?.name === 'ming-mcp'
      && init.result?.serverInfo?.version === pkg.version,
    JSON.stringify(init.result),
  );
  const init2 = await request('initialize', { capabilities: {} });
  check('initialize 缺省 protocolVersion=2024-11-05', init2.result?.protocolVersion === '2024-11-05', JSON.stringify(init2.result));
  const initUnsupported = await request('initialize', { protocolVersion: '9999-01-01', capabilities: {} });
  check('initialize 不支持版本 9999-01-01 → 回退 2024-11-05(不回显)', initUnsupported.result?.protocolVersion === '2024-11-05', JSON.stringify(initUnsupported.result));
  const initOld = await request('initialize', { protocolVersion: '2024-11-05', capabilities: {} });
  check('initialize 支持版本 2024-11-05 回显', initOld.result?.protocolVersion === '2024-11-05', JSON.stringify(initOld.result));

  const beforeNotify = allEntries.length;
  notify('notifications/initialized');
  notify('notifications/cancelled', { requestId: 999, reason: 'test' });
  const ping = await request('ping');
  await sleep(60);
  check('ping 返回 {}', ping.result !== null && typeof ping.result === 'object' && Object.keys(ping.result).length === 0 && !ping.error, JSON.stringify(ping));
  check('无 id 通知(initialized/cancelled)不产生响应', allEntries.length === beforeNotify + 1, `before=${beforeNotify} after=${allEntries.length}`);

  // ---------- 2. tools/list ----------
  section('tools/list');
  const list = await request('tools/list');
  const tools = Array.isArray(list.result?.tools) ? list.result.tools : [];
  const names = tools.map((t) => t.name);
  check('tools/list 至少 7 个工具且含全部约定工具名', tools.length >= 7 && EXPECTED_TOOLS.every((n) => names.includes(n)), JSON.stringify(names));
  const schemaOk = tools.length >= 7 && tools.every((t) =>
    typeof t.name === 'string' && t.name.length > 0
    && typeof t.description === 'string' && t.description.length > 0
    && t.inputSchema && t.inputSchema.type === 'object'
    && t.inputSchema.properties && typeof t.inputSchema.properties === 'object' && !Array.isArray(t.inputSchema.properties)
    && Array.isArray(t.inputSchema.required)
    && t.inputSchema.additionalProperties === false);
  check('每个工具含 description 与完整 inputSchema(object/properties/required/additionalProperties:false)', schemaOk, JSON.stringify(tools.map((t) => t.name)));
  const requiredOk = tools.length >= 7 && EXPECTED_TOOLS.every((n) => {
    const t = tools.find((x) => x.name === n);
    if (!t) return false;
    const req = t.inputSchema.required;
    const props = Object.keys(t.inputSchema.properties);
    return Array.isArray(req) && req.length === EXPECTED_REQUIRED[n].length
      && EXPECTED_REQUIRED[n].every((r) => req.includes(r))
      && req.every((r) => props.includes(r));
  });
  check('各工具 required 与约定一致且都在 properties 中', requiredOk, JSON.stringify(tools.map((t) => ({ n: t.name, r: t.inputSchema?.required }))));

  // ---------- 3. ming_check ----------
  section('ming_check');
  const chkOk = await toolCall('ming_check', { path: 'ok.ming', json: true });
  const pChkOk = parseJsonText(chkOk);
  check(
    'ming_check ok.ming(相对路径按服务器 cwd 解析) → ok:true 且 isError 为假',
    !chkOk.isError && pChkOk.ok && pChkOk.value.ok === true && Array.isArray(pChkOk.value.diagnostics) && pChkOk.value.diagnostics.length === 0,
    textOf(chkOk),
  );
  const chkDefault = await toolCall('ming_check', { path: 'ok.ming' });
  const pChkDefault = parseJsonText(chkDefault);
  check('ming_check 默认 json=true 返回可解析 JSON', !chkDefault.isError && pChkDefault.ok && pChkDefault.value.ok === true, textOf(chkDefault));
  const chkBad = await toolCall('ming_check', { path: 'bad.ming', json: true });
  const pChkBad = parseJsonText(chkBad);
  check(
    'ming_check bad.ming → isError=true 且 diagnostics 含 M3002',
    chkBad.isError === true && pChkBad.ok && pChkBad.value.ok === false
      && Array.isArray(pChkBad.value.diagnostics) && pChkBad.value.diagnostics.some((d) => d.code === 'M3002'),
    textOf(chkBad),
  );
  const chkMissing = await toolCall('ming_check', { path: 'no-such-file.ming', json: true });
  const pChkMissing = parseJsonText(chkMissing);
  check(
    'ming_check 不存在文件 → isError=true 且诊断 M3022',
    chkMissing.isError === true && pChkMissing.ok && pChkMissing.value.ok === false
      && Array.isArray(pChkMissing.value.diagnostics) && pChkMissing.value.diagnostics.some((d) => d.code === 'M3022'),
    textOf(chkMissing),
  );

  // ---------- 3b. 路径解析:中文/空格/`..`/绝对路径 ----------
  section('路径解析(中文/空格/../绝对路径)');
  const chkRelZh = await toolCall('ming_check', { path: '子目录 空格/你好.ming' });
  const pRelZh = parseJsonText(chkRelZh);
  check('相对路径含中文与空格 → ming_check ok:true', !chkRelZh.isError && pRelZh.ok && pRelZh.value.ok === true, textOf(chkRelZh));
  const chkDotDot = await toolCall('ming_check', { path: '子目录 空格/../hello.ming' });
  const pDotDot = parseJsonText(chkDotDot);
  check('相对路径含 .. → path.resolve 后 ming_check ok:true', !chkDotDot.isError && pDotDot.ok && pDotDot.value.ok === true, textOf(chkDotDot));
  const chkAbs = await toolCall('ming_check', { path: path.join(SUBDIR, '你好.ming') });
  const pAbs = parseJsonText(chkAbs);
  check('绝对路径(中文/空格) → ming_check ok:true', !chkAbs.isError && pAbs.ok && pAbs.value.ok === true, textOf(chkAbs));
  const runZh = await toolCall('ming_run', { path: '子目录 空格/你好.ming' });
  const pRunZh = parseJsonText(runZh);
  check('ming_run 中文路径程序 → exitCode 0 / stdout "你好\\n"', !runZh.isError && pRunZh.ok && pRunZh.value.exitCode === 0 && pRunZh.value.stdout === '你好\n', textOf(runZh));

  // ---------- 4. ming_run ----------
  section('ming_run');
  const runHello = await toolCall('ming_run', { path: 'hello.ming' });
  const pHello = parseJsonText(runHello);
  const helloKeysOk = pHello.ok && ['exitCode', 'stdout', 'stderr', 'timedOut'].every((k) => Object.prototype.hasOwnProperty.call(pHello.value, k));
  check(
    'ming_run hello.ming → exitCode 0 / stdout "hi\\n" / stderr 空 / timedOut false / isError 假',
    !runHello.isError && pHello.ok && helloKeysOk && pHello.value.exitCode === 0 && pHello.value.stdout === 'hi\n' && pHello.value.stderr === '' && pHello.value.timedOut === false,
    textOf(runHello),
  );
  const runArgs = await toolCall('ming_run', { path: 'args.ming', args: ['a', 'b'] });
  const pArgs = parseJsonText(runArgs);
  check(
    'ming_run args=["a","b"] → stdout "2\\na\\n"',
    !runArgs.isError && pArgs.ok && pArgs.value.exitCode === 0 && pArgs.value.stdout === '2\na\n' && pArgs.value.timedOut === false,
    textOf(runArgs),
  );
  const runFlagArgs = await toolCall('ming_run', { path: 'args.ming', args: ['--json', '--tree'] });
  const pFlagArgs = parseJsonText(runFlagArgs);
  check(
    'ming_run args 仅位于 -- 之后(旗标样参数不被 ming 解析)',
    !runFlagArgs.isError && pFlagArgs.ok && pFlagArgs.value.exitCode === 0 && pFlagArgs.value.stdout === '2\n--json\n',
    textOf(runFlagArgs),
  );
  const runBad = await toolCall('ming_run', { path: 'bad.ming' });
  const pRunBad = parseJsonText(runBad);
  check(
    'ming_run 错误程序 → isError=true 且 exitCode 非 0',
    runBad.isError === true && pRunBad.ok && pRunBad.value.exitCode !== 0 && pRunBad.value.exitCode !== null && pRunBad.value.timedOut === false,
    textOf(runBad),
  );
  const runTimeout = await toolCall('ming_run', { path: 'hello.ming', timeoutMs: 1 });
  const pTimeout = parseJsonText(runTimeout);
  check(
    'ming_run timeoutMs=1 → timedOut true / exitCode null / isError=true',
    runTimeout.isError === true && pTimeout.ok && pTimeout.value.timedOut === true && pTimeout.value.exitCode === null,
    textOf(runTimeout),
  );
  const runTreeNoWasm = await toolCall('ming_run', { path: 'hello.ming', tree: true, noWasm: true });
  const pTreeNoWasm = parseJsonText(runTreeNoWasm);
  check(
    'ming_run tree:true + noWasm:true 同时给出 → 树引擎执行 exit 0(非错误)',
    !runTreeNoWasm.isError && pTreeNoWasm.ok && pTreeNoWasm.value.exitCode === 0 && pTreeNoWasm.value.stdout === 'hi\n' && pTreeNoWasm.value.stderr === '',
    textOf(runTreeNoWasm),
  );
  const runPanic = await toolCall('ming_run', { path: 'panic.ming' });
  const pPanic = parseJsonText(runPanic);
  check(
    'ming_run panic(整数溢出) → exitCode 101 / isError=true / stderr 含 M4002',
    runPanic.isError === true && pPanic.ok && pPanic.value.exitCode === 101 && pPanic.value.stderr.includes('M4002'),
    textOf(runPanic),
  );
  const trickyArgs = ['; rm -rf /nonexistent-mcp-marker', '"quoted arg"', 'line1\nline2'];
  const runShellArgs = await toolCall('ming_run', { path: 'args_shell.ming', args: trickyArgs });
  const pShellArgs = parseJsonText(runShellArgs);
  const expectedShellOut = '3\n; rm -rf /nonexistent-mcp-marker\n"quoted arg"\nline1\nline2\n';
  check(
    'ming_run args 含分号/引号/换行 → 字面量经 argv 传入(不经 shell)',
    !runShellArgs.isError && pShellArgs.ok && pShellArgs.value.exitCode === 0 && pShellArgs.value.stdout === expectedShellOut && pShellArgs.value.stderr === '',
    textOf(runShellArgs),
  );

  // ---------- 5. ming_test ----------
  section('ming_test');
  const tPass = await toolCall('ming_test', { path: 't.ming' });
  const pTPass = parseJsonText(tPass);
  check(
    'ming_test t.ming → ok:true / passed≥1 / failed 0 / isError 假',
    !tPass.isError && pTPass.ok && pTPass.value.ok === true && pTPass.value.passed >= 1 && pTPass.value.failed === 0,
    textOf(tPass),
  );
  const tFilter = await toolCall('ming_test', { path: 't.ming', filter: 't1' });
  const pTFilter = parseJsonText(tFilter);
  check('ming_test filter="t1" → passed 1', !tFilter.isError && pTFilter.ok && pTFilter.value.ok === true && pTFilter.value.passed === 1, textOf(tFilter));
  const tFilterMiss = await toolCall('ming_test', { path: 't.ming', filter: 'no_such_test_name' });
  const pTMiss = parseJsonText(tFilterMiss);
  check('ming_test filter 不匹配 → passed 0 且非错误', !tFilterMiss.isError && pTMiss.ok && pTMiss.value.ok === true && pTMiss.value.passed === 0 && pTMiss.value.failed === 0, textOf(tFilterMiss));
  const tFail = await toolCall('ming_test', { path: 't_fail.ming' });
  const pTFail = parseJsonText(tFail);
  check('ming_test 断言失败 → isError=true 且 ok:false/failed 1', tFail.isError === true && pTFail.ok && pTFail.value.ok === false && pTFail.value.failed === 1, textOf(tFail));

  // ---------- 6. ming_api / ming_explain / ming_effects / ming_doctor ----------
  section('ming_api / ming_explain / ming_effects / ming_doctor');
  const api = await toolCall('ming_api', { module: 'str', fn: 'join' });
  const pApi = parseJsonText(api);
  const joinFn = pApi.ok ? pApi.value.functions?.[0] : null;
  check(
    'ming_api str join → ok:true / module std.str / 签名与 effects',
    !api.isError && pApi.ok && pApi.value.ok === true && pApi.value.module === 'std.str'
      && Array.isArray(pApi.value.functions) && joinFn?.name === 'join'
      && typeof joinFn?.signature === 'string' && Array.isArray(joinFn?.effects),
    textOf(api),
  );
  const apiList = await toolCall('ming_api', {});
  const pApiList = parseJsonText(apiList);
  check('ming_api 无参数 → 列出模块', !apiList.isError && pApiList.ok && pApiList.value.ok === true && Array.isArray(pApiList.value.modules) && pApiList.value.modules.length >= 1, textOf(apiList));

  const ex = await toolCall('ming_explain', { file: 'explain.ming', line: 4 });
  const pEx = parseJsonText(ex);
  check(
    'ming_explain 第 4 行 → 定位 std.str.join / signature / effects',
    !ex.isError && pEx.ok && pEx.value.ok === true && pEx.value.found === true && pEx.value.kind === 'std'
      && String(pEx.value.callee).includes('join') && typeof pEx.value.signature === 'string' && Array.isArray(pEx.value.effects),
    textOf(ex),
  );
  const exCol = await toolCall('ming_explain', { file: 'explain.ming', line: 4, col: 11 });
  const pExCol = parseJsonText(exCol);
  check('ming_explain 带 col=11 → 仍定位 std.str.join', !exCol.isError && pExCol.ok && pExCol.value.ok === true && pExCol.value.found === true && String(pExCol.value.callee).includes('join'), textOf(exCol));

  const eff = await toolCall('ming_effects', { file: 'effects.ming' });
  const pEff = parseJsonText(eff);
  const effFns = pEff.ok ? pEff.value.functions ?? [] : [];
  const mainFn = effFns.find((f) => f.name === 'main');
  const helperFn = effFns.find((f) => f.name === 'helper');
  check(
    'ming_effects → 顶层函数 main(effects 含 io) 与 helper(effects 空)',
    !eff.isError && pEff.ok && pEff.value.ok === true
      && mainFn && Array.isArray(mainFn.effects) && mainFn.effects.includes('io')
      && helperFn && Array.isArray(helperFn.effects) && helperFn.effects.length === 0,
    textOf(eff),
  );

  const doctor = await toolCall('ming_doctor', {});
  const pDoc = parseJsonText(doctor);
  check(
    'ming_doctor → 返回 checks/summary/version 且 isError 与 summary.fail 一致',
    pDoc.ok && pDoc.value && Array.isArray(pDoc.value.checks) && pDoc.value.checks.length >= 5
      && pDoc.value.summary && typeof pDoc.value.summary.fail === 'number'
      && pDoc.value.ok === (pDoc.value.summary.fail === 0)
      && doctor.isError === !pDoc.value.ok,
    textOf(doctor),
  );
  check('ming_doctor version 与 package.json 一致', pDoc.ok && pDoc.value.version === pkg.version, pDoc.ok ? pDoc.value.version : textOf(doctor));

  // ---------- 7. 错误路径 ----------
  section('错误路径');
  const unkMethod = await request('unknown/method');
  check('未知方法 → JSON-RPC error -32601', unkMethod.error?.code === -32601, JSON.stringify(unkMethod));

  child.stdin.write('{not valid json\n');
  const parseErr = await waitForEntry((e) => !Array.isArray(e) && e !== null && typeof e === 'object' && e.id === null && e.error?.code === -32700, 15000, 'parse error');
  check('非法 JSON 行 → error -32700 且 id null', parseErr.error?.code === -32700, JSON.stringify(parseErr));

  const unkTool = await request('tools/call', { name: 'no_such_tool', arguments: {} });
  check('未知工具名 → JSON-RPC error -32602', unkTool.error?.code === -32602, JSON.stringify(unkTool));

  const missingPath = await request('tools/call', { name: 'ming_check', arguments: {} });
  check('缺必填 path → JSON-RPC error -32602', missingPath.error?.code === -32602, JSON.stringify(missingPath));

  const wrongType = await request('tools/call', { name: 'ming_explain', arguments: { file: 'explain.ming', line: '4' } });
  check('参数类型错误(line 为字符串) → -32602', wrongType.error?.code === -32602, JSON.stringify(wrongType));

  const extraProp = await request('tools/call', { name: 'ming_check', arguments: { path: 'ok.ming', bogus: true } });
  check('未知参数(additionalProperties:false) → -32602', extraProp.error?.code === -32602, JSON.stringify(extraProp));

  const fnNoModule = await request('tools/call', { name: 'ming_api', arguments: { fn: 'join' } });
  check('ming_api 只给 fn 不给 module → -32602', fnNoModule.error?.code === -32602, JSON.stringify(fnNoModule));

  const argsNotObject = await request('tools/call', { name: 'ming_check', arguments: [] });
  check('arguments 非对象 → -32602', argsNotObject.error?.code === -32602, JSON.stringify(argsNotObject));

  // ---------- 7b. 入站 JSON-RPC 2.0 校验 ----------
  section('入站 JSON-RPC 校验');
  const badEmpty = await rawNext({}, 5000, 'empty object');
  check('{} → -32600 id null(jsonrpc 缺失)', badEmpty.error?.code === -32600 && badEmpty.id === null && /jsonrpc/.test(badEmpty.error?.message ?? ''), JSON.stringify(badEmpty));
  const badNoMethod = await rawNext({ jsonrpc: '2.0' }, 5000, 'missing method');
  check('{"jsonrpc":"2.0"} 缺 method → -32600 id null', badNoMethod.error?.code === -32600 && badNoMethod.id === null && /method/.test(badNoMethod.error?.message ?? ''), JSON.stringify(badNoMethod));
  const badMethodNum = await rawNext({ jsonrpc: '2.0', method: 1 }, 5000, 'method number');
  check('method 非字符串(无 id) → -32600 且仍回复 id null', badMethodNum.error?.code === -32600 && badMethodNum.id === null, JSON.stringify(badMethodNum));
  const badMethodEmpty = await rawNext({ jsonrpc: '2.0', method: '' }, 5000, 'method empty');
  check('method 空字符串(无 id) → -32600 且仍回复 id null', badMethodEmpty.error?.code === -32600 && badMethodEmpty.id === null, JSON.stringify(badMethodEmpty));
  const badNoMethodId = await rawNext({ jsonrpc: '2.0', id: 103 }, 5000, 'id without method');
  check('有 id 缺 method → -32600 且回显 id 103', badNoMethodId.error?.code === -32600 && badNoMethodId.id === 103, JSON.stringify(badNoMethodId));
  const badNoJsonrpc = await rawNext({ id: 101, method: 'ping' }, 5000, 'missing jsonrpc');
  check('缺 jsonrpc → -32600 且回显 id 101', badNoJsonrpc.error?.code === -32600 && badNoJsonrpc.id === 101, JSON.stringify(badNoJsonrpc));
  const badJsonrpc10 = await rawNext({ jsonrpc: '1.0', id: 102, method: 'ping' }, 5000, 'jsonrpc 1.0');
  check('jsonrpc:"1.0" → -32600 且回显 id 102', badJsonrpc10.error?.code === -32600 && badJsonrpc10.id === 102, JSON.stringify(badJsonrpc10));
  const badParamsStr = await rawNext({ jsonrpc: '2.0', id: 104, method: 'ping', params: 'x' }, 5000, 'params string');
  check('params 非对象(请求) → -32602 且回显 id 104', badParamsStr.error?.code === -32602 && badParamsStr.id === 104, JSON.stringify(badParamsStr));
  const badIdObj = await rawNext({ jsonrpc: '2.0', id: { bad: true }, method: 'ping' }, 5000, 'invalid id type');
  check('id 非法类型(对象) → -32600 且 id null', badIdObj.error?.code === -32600 && badIdObj.id === null, JSON.stringify(badIdObj));

  // ---------- 8. 并发顺序 / 分帧容错 / 批量 ----------
  section('并发顺序 / 分帧 / 批量');
  const arrivalBefore = arrival.length;
  const reqA = sendRequest('tools/list');
  const reqB = sendRequest('ping');
  const [resA, resB] = await Promise.all([reqA.promise, reqB.promise]);
  const arrivedIds = arrival.slice(arrivalBefore);
  check(
    '连续发 2 个请求不串 id 且按序响应',
    resA.id === reqA.id && resB.id === reqB.id
      && Array.isArray(resA.result?.tools) && resB.result !== null && typeof resB.result === 'object' && Object.keys(resB.result).length === 0
      && arrivedIds.length === 2 && arrivedIds[0] === reqA.id && arrivedIds[1] === reqB.id,
    JSON.stringify({ arrivedIds, reqA: reqA.id, reqB: reqB.id }),
  );

  const clBody = JSON.stringify({ jsonrpc: '2.0', id: 9100, method: 'ping' });
  child.stdin.write(`Content-Length: ${Buffer.byteLength(clBody, 'utf8')}\r\n\r\n${clBody}`);
  const clRes = await waitForEntry((e) => !Array.isArray(e) && e !== null && typeof e === 'object' && e.id === 9100, 15000, 'content-length ping');
  check('Content-Length 分帧容错 → ping 返回 {}', clRes.result !== null && typeof clRes.result === 'object' && Object.keys(clRes.result).length === 0 && !clRes.error, JSON.stringify(clRes));
  const afterCl = await request('ping');
  check('Content-Length 帧之后换行分帧继续可用', afterCl.result !== null && typeof afterCl.result === 'object' && Object.keys(afterCl.result).length === 0, JSON.stringify(afterCl));

  // Content-Length 多字节:长度必须按 UTF-8 字节计(帧体含中文/emoji)
  const clInitBody = JSON.stringify({
    jsonrpc: '2.0', id: 9400, method: 'initialize',
    params: { protocolVersion: '2025-03-26', clientInfo: { name: '测试客户端🀄', version: '1.0' } },
  });
  const clInitBytes = Buffer.byteLength(clInitBody, 'utf8');
  child.stdin.write(`Content-Length: ${clInitBytes}\r\n\r\n${clInitBody}`);
  const clInitRes = await waitForEntry((e) => !Array.isArray(e) && e?.id === 9400, 15000, 'content-length multibyte');
  check(
    'Content-Length 多字节帧体(中文/emoji)按 UTF-8 字节计 → 正确响应',
    clInitBytes > clInitBody.length && clInitRes.result?.protocolVersion === '2025-03-26' && !clInitRes.error,
    JSON.stringify(clInitRes).slice(0, 200),
  );

  // Content-Length 分片:头与帧体跨多个 chunk 到达
  const clFragBody = JSON.stringify({ jsonrpc: '2.0', id: 9401, method: 'ping' });
  const clFragFrame = Buffer.from(`Content-Length: ${Buffer.byteLength(clFragBody, 'utf8')}\r\n\r\n${clFragBody}`, 'utf8');
  let prevCut = 0;
  for (const cutAt of [5, 22, 35, clFragFrame.length]) {
    if (cutAt > prevCut) {
      child.stdin.write(clFragFrame.subarray(prevCut, cutAt));
      prevCut = cutAt;
      await sleep(15);
    }
  }
  const clFragRes = await waitForEntry((e) => !Array.isArray(e) && e?.id === 9401, 15000, 'content-length fragmented');
  check('Content-Length 头/帧体跨 chunk 分片到达 → 正确拼帧响应 ping', clFragRes.result !== null && typeof clFragRes.result === 'object' && Object.keys(clFragRes.result).length === 0 && !clFragRes.error, JSON.stringify(clFragRes));

  // Content-Length 超限:仅消费该头并回 -32600,缓冲中已到达的后续帧不能被丢弃
  child.stdin.write(`Content-Length: 999999999\r\n\r\n${JSON.stringify({ jsonrpc: '2.0', id: 209, method: 'ping' })}\n`);
  const overErr = await waitForEntry((e) => !Array.isArray(e) && e?.id === null && e?.error?.code === -32600, 15000, 'oversize header error');
  const overNext = await waitForEntry((e) => !Array.isArray(e) && e?.id === 209, 15000, 'ping after oversize header');
  check(
    'Content-Length 超限 → 仅回 -32600 且后续帧 ping id=209 仍响应',
    overErr.error?.code === -32600 && overNext.result !== null && typeof overNext.result === 'object' && Object.keys(overNext.result).length === 0 && !overNext.error,
    JSON.stringify({ overErr, overNext }),
  );

  const batchLine = JSON.stringify([
    { jsonrpc: '2.0', id: 9200, method: 'ping' },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 9201, method: 'tools/call', params: { name: 'ming_api', arguments: { module: 'str', fn: 'join' } } },
  ]);
  child.stdin.write(`${batchLine}\n`);
  const batchRes = await waitForEntry((e) => Array.isArray(e), 15000, 'batch response');
  const bPing = Array.isArray(batchRes) ? batchRes.find((x) => x.id === 9200) : null;
  const bCall = Array.isArray(batchRes) ? batchRes.find((x) => x.id === 9201) : null;
  const bCallParsed = bCall?.result ? parseJsonText(bCall.result) : { ok: false };
  check(
    'JSON-RPC 批量请求 → 数组响应(2 条,通知不占条目)',
    Array.isArray(batchRes) && batchRes.length === 2
      && bPing?.result !== null && typeof bPing?.result === 'object' && Object.keys(bPing.result).length === 0
      && bCallParsed.ok && bCallParsed.value.ok === true,
    JSON.stringify(batchRes).slice(0, 300),
  );

  const batchBadLine = JSON.stringify([
    {},
    { jsonrpc: '2.0', id: 9301, method: 'ping' },
    { jsonrpc: '2.0' },
  ]);
  child.stdin.write(`${batchBadLine}\n`);
  const batchBadRes = await waitForEntry((e) => Array.isArray(e), 15000, 'batch with malformed items');
  const bbPing = Array.isArray(batchBadRes) ? batchBadRes.find((x) => x.id === 9301) : null;
  check(
    '批量中畸形元素逐条回 -32600,合法 ping 仍正常响应',
    Array.isArray(batchBadRes) && batchBadRes.length === 3
      && batchBadRes.filter((x) => x && x.error?.code === -32600).length === 2
      && bbPing?.result !== null && typeof bbPing?.result === 'object' && Object.keys(bbPing.result).length === 0,
    JSON.stringify(batchBadRes).slice(0, 300),
  );

  // ---------- 9. 关闭与 stdout 纯净性 ----------
  section('关闭与 stdout 纯净性');
  const tailPing = { jsonrpc: '2.0', id: 9500, method: 'ping' };
  child.stdin.write(JSON.stringify(tailPing)); // 故意不写换行:EOF 尾行
  child.stdin.end();
  const tailRes = await waitForEntry((e) => !Array.isArray(e) && e?.id === 9500, 15000, 'tail without newline');
  check('stdin EOF 无换行尾行 → 仍被处理并响应 ping id=9500', tailRes.result !== null && typeof tailRes.result === 'object' && Object.keys(tailRes.result).length === 0 && !tailRes.error, JSON.stringify(tailRes));
  const exited = await Promise.race([exitPromise, sleep(5000).then(() => ({ timeout: true }))]);
  check('stdin 关闭(EOF)后服务器退出码 0', exited && !exited.timeout && exited.code === 0 && exited.signal == null, JSON.stringify(exited));
  check('stdout 每一行均为合法 JSON-RPC(jsonrpc:"2.0"),无杂讯/空行', rawLines.length > 0 && badStdout.length === 0 && outBuf.trim() === '', `lines=${rawLines.length} bad=${JSON.stringify(badStdout.slice(0, 3))} tail=${JSON.stringify(outBuf.slice(0, 80))}`);
  check('所有响应均被消费(无多余/失配消息,无遗留等待者)', entries.length === 0 && waiters.length === 0, `entries=${entries.length} waiters=${waiters.length}`);

  // ---------- 10. CLI 调试参数 ----------
  section('CLI --help / --version / --print-tools');
  const runCli = (args) => spawnSync(process.execPath, [SERVER, ...args], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  const help = runCli(['--help']);
  check('--help 退出 0 且含用法与工具说明', help.status === 0 && help.stdout.includes('ming-mcp') && help.stdout.includes('--print-tools') && help.stdout.includes('ming_run'), `status=${help.status} stderr=${help.stderr.slice(0, 100)}`);
  const ver = runCli(['--version']);
  check('--version 退出 0 且版本与 package.json 一致', ver.status === 0 && ver.stdout.trim() === `ming-mcp v${pkg.version}`, `status=${ver.status} out=${JSON.stringify(ver.stdout)}`);
  const pt = runCli(['--print-tools']);
  let ptJson = null;
  try { ptJson = JSON.parse(pt.stdout); } catch { ptJson = null; }
  const ptNames = Array.isArray(ptJson?.tools) ? ptJson.tools.map((t) => t.name) : [];
  check('--print-tools 退出 0 且输出 7 个工具定义', pt.status === 0 && ptNames.length === 7 && EXPECTED_TOOLS.every((n) => ptNames.includes(n)), `status=${pt.status} names=${ptNames.join(',')}`);
  const badArg = runCli(['--nope']);
  check('未知 CLI 参数 → exit 2 且错误只写 stderr', badArg.status === 2 && badArg.stdout === '' && badArg.stderr.includes('未知参数'), `status=${badArg.status} out=${JSON.stringify(badArg.stdout.slice(0, 60))}`);

  // ---------- 10b. P2-3d-1 加固旗标:--help / 参数校验 ----------
  section('加固旗标 --help / 参数校验');
  const helpFlags = runCli(['--help']);
  check(
    '--help 列出 --timeout/--root/--no-exec 与默认/非 OS 沙箱说明',
    helpFlags.status === 0 && helpFlags.stdout.includes('--timeout') && helpFlags.stdout.includes('--root')
      && helpFlags.stdout.includes('--no-exec') && helpFlags.stdout.includes('正整数')
      && helpFlags.stdout.includes('非 OS 沙箱') && helpFlags.stdout.includes('ming_run'),
    `status=${helpFlags.status} out=${helpFlags.stdout.slice(0, 160)}`,
  );
  const badTimeoutArgs = [
    ['--timeout', '0'], ['--timeout', '-1'], ['--timeout', 'abc'],
    ['--timeout', '1.5'], ['--timeout', ''], ['--timeout=0'], ['--timeout=abc'], ['--timeout='],
  ];
  const badTimeoutRuns = badTimeoutArgs.map((args) => runCli(args));
  check(
    '--timeout 非正整数/非法值(0/-1/abc/1.5/空,含等号形式) → exit 2 stdout 空 stderr 提 --timeout',
    badTimeoutRuns.every((r) => r.status === 2 && r.stdout === '' && r.stderr.includes('--timeout')),
    badTimeoutRuns.map((r) => `${r.status}:${r.stderr.slice(0, 40)}`).join(' | '),
  );
  const timeoutMissing = runCli(['--timeout']);
  check('--timeout 缺值 → exit 2 stdout 空 stderr 提 --timeout', timeoutMissing.status === 2 && timeoutMissing.stdout === '' && timeoutMissing.stderr.includes('--timeout'), `status=${timeoutMissing.status}`);
  const NOT_DIR = path.join(TMP, 'not-a-dir.txt');
  fs.writeFileSync(NOT_DIR, 'x');
  const badRootRuns = [
    runCli(['--root']),
    runCli(['--root', path.join(TMP, 'no-such-root-dir')]),
    runCli(['--root', NOT_DIR]),
    runCli(['--root=']),
  ];
  check(
    '--root 缺值/不存在/非目录/空 → exit 2 stdout 空 stderr 提 --root',
    badRootRuns.every((r) => r.status === 2 && r.stdout === '' && r.stderr.includes('--root')),
    badRootRuns.map((r) => `${r.status}:${r.stderr.slice(0, 60)}`).join(' | '),
  );
  const badCombo = runCli(['--no-exec', '--bogus']);
  check('组合旗标中出现未知参数 → exit 2 且 stderr 提 未知参数', badCombo.status === 2 && badCombo.stdout === '' && badCombo.stderr.includes('未知参数'), `status=${badCombo.status}`);

  // ---------- 10c. --timeout 全局超时上限 ----------
  section('--timeout 全局超时上限');
  const timeoutTiny = runServerSync(['--timeout', '1'], [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
    rpcCall(2, 'ming_check', { path: 'ok.ming' }),
    rpcCall(3, 'ming_run', { path: 'hello.ming', timeoutMs: 30000 }),
    { jsonrpc: '2.0', id: 4, method: 'ping' },
  ]);
  const tChk = timeoutTiny.byId.get(2);
  const tRun = timeoutTiny.byId.get(3);
  const tPing = timeoutTiny.byId.get(4);
  const pTRun = tRun?.result ? parseJsonText(tRun.result) : { ok: false };
  check(
    '--timeout 1: ming_check 超时 → 结构化工具错误(isError=true,含 子进程超时(1 ms),非 JSON-RPC error)',
    timeoutTiny.status === 0 && !!tChk?.result && tChk.result.isError === true && !tChk.error
      && textOf(tChk.result).includes('[ming-mcp] 子进程超时(1 ms)'),
    JSON.stringify(tChk).slice(0, 300),
  );
  check(
    '--timeout 1: ming_run(timeoutMs=30000) 被全局上限钳制 → timedOut true / exitCode null / isError true',
    !!tRun?.result && tRun.result.isError === true && pTRun.ok && pTRun.value.timedOut === true && pTRun.value.exitCode === null && !tRun.error,
    JSON.stringify(tRun).slice(0, 300),
  );
  check(
    '--timeout 1: 子进程超时后服务器未崩溃,后续 ping 正常返回 {}',
    !!tPing && tPing.result !== null && typeof tPing.result === 'object' && Object.keys(tPing.result).length === 0 && !tPing.error,
    JSON.stringify(tPing),
  );
  const timeoutLarge = runServerSync(['--timeout=60000'], [
    rpcCall(1, 'ming_check', { path: 'ok.ming' }),
    rpcCall(2, 'ming_run', { path: 'hello.ming' }),
    rpcCall(3, 'ming_run', { path: 'hello.ming', timeoutMs: 1 }),
  ]);
  const tlChk = timeoutLarge.byId.get(1);
  const tlRun = timeoutLarge.byId.get(2);
  const tlSmall = timeoutLarge.byId.get(3);
  const pTlChk = tlChk?.result ? parseJsonText(tlChk.result) : { ok: false };
  const pTlRun = tlRun?.result ? parseJsonText(tlRun.result) : { ok: false };
  const pTlSmall = tlSmall?.result ? parseJsonText(tlSmall.result) : { ok: false };
  check(
    '--timeout=60000 等号形式:正常 check/run 仍成功',
    timeoutLarge.status === 0 && pTlChk.ok && pTlChk.value.ok === true && tlChk.result.isError === false
      && pTlRun.ok && pTlRun.value.exitCode === 0 && pTlRun.value.stdout === 'hi\n' && tlRun.result.isError === false,
    JSON.stringify({ status: timeoutLarge.status, chk: pTlChk.ok ? pTlChk.value : null, run: pTlRun.ok ? pTlRun.value : null }).slice(0, 300),
  );
  check(
    '--timeout 60000 下 ming_run timeoutMs=1 仍按较小值超时(全局上限取较小值语义)',
    pTlSmall.ok && pTlSmall.value.timedOut === true && tlSmall.result.isError === true,
    JSON.stringify(tlSmall).slice(0, 250),
  );

  // ---------- 10d. --root 路径围栏(非 OS 沙箱) ----------
  section('--root 路径围栏(非 OS 沙箱)');
  const rootRequests = [
    { jsonrpc: '2.0', id: 100, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
    rpcCall(102, 'ming_check', { path: 'jail-only.ming' }),
    rpcCall(103, 'ming_check', { path: 'sub/../jail-only.ming' }),
    rpcCall(104, 'ming_check', { path: path.join(JAIL, 'sub', 'nested.ming') }),
    rpcCall(105, 'ming_check', { path: '../outside jail/secret.ming' }),
    rpcCall(106, 'ming_run', { path: '../outside jail/secret.ming' }),
    rpcCall(107, 'ming_test', { path: '../outside jail/secret.ming' }),
    rpcCall(108, 'ming_explain', { file: '../outside jail/secret.ming', line: 1 }),
    rpcCall(109, 'ming_effects', { file: '../outside jail/secret.ming' }),
    rpcCall(110, 'ming_check', { path: path.join(OUTSIDE, 'secret.ming') }),
    rpcCall(111, 'ming_check', { path: 'missing-in-jail.ming' }),
    rpcCall(112, 'ming_api', { module: 'str', fn: 'join' }),
    rpcCall(113, 'ming_explain', { file: 'explain.ming', line: 4 }),
    rpcCall(114, 'ming_effects', { file: 'effects.ming' }),
    rpcCall(115, 'ming_test', { path: 't.ming' }),
    rpcCall(116, 'ming_run', { path: 'read_rel.ming' }),
  ];
  if (symlinkOk) {
    rootRequests.push(rpcCall(117, 'ming_check', { path: 'escape-link/secret.ming' }));
    rootRequests.push(rpcCall(118, 'ming_check', { path: 'inside-link/nested.ming' }));
  }
  const rootRun = runServerSync(['--root', JAIL], rootRequests, { cwd: TMP });
  const rGet = (id) => rootRun.byId.get(id);
  const pR102 = rGet(102)?.result ? parseJsonText(rGet(102).result) : { ok: false };
  const pR103 = rGet(103)?.result ? parseJsonText(rGet(103).result) : { ok: false };
  const pR104 = rGet(104)?.result ? parseJsonText(rGet(104).result) : { ok: false };
  check(
    '--root: 相对路径相对 root 解析(jail-only.ming 仅存在于 root) → ming_check ok:true',
    rootRun.status === 0 && pR102.ok && pR102.value.ok === true && rGet(102).result.isError === false,
    JSON.stringify(rGet(102)).slice(0, 250),
  );
  check(
    '--root: 相对路径含 .. 但规范化后仍在 root 内(sub/../jail-only.ming) → 允许 ok:true',
    pR103.ok && pR103.value.ok === true && rGet(103).result.isError === false,
    JSON.stringify(rGet(103)).slice(0, 250),
  );
  check(
    '--root: 绝对路径在 root 内(JAIL/sub/nested.ming) → 允许 ok:true',
    pR104.ok && pR104.value.ok === true && rGet(104).result.isError === false,
    JSON.stringify(rGet(104)).slice(0, 250),
  );
  const rootEscapes = [105, 106, 107, 108, 109];
  check(
    '--root: .. 逃逸(root 外)对 check/run/test/explain/effects 全部拒绝 → JSON-RPC -32602 提 --root 且无 result',
    rootEscapes.every((id) => rpcErrOk(rGet(id), -32602, '--root')),
    rootEscapes.map((id) => `${id}:${JSON.stringify(rGet(id)?.error)}`).join(' | '),
  );
  check(
    '--root: 绝对路径在 root 外 → 拒绝(-32602 提 --root)',
    rpcErrOk(rGet(110), -32602, '--root'),
    JSON.stringify(rGet(110)).slice(0, 250),
  );
  const pR111 = rGet(111)?.result ? parseJsonText(rGet(111).result) : { ok: false };
  check(
    '--root: root 内不存在的路径仍进入工具由 ming 诊断(M3022 工具结果 isError,非路径围栏 JSON-RPC error)',
    !!rGet(111)?.result && !rGet(111).error && rGet(111).result.isError === true && pR111.ok && pR111.value.ok === false
      && Array.isArray(pR111.value.diagnostics) && pR111.value.diagnostics.some((d) => d.code === 'M3022'),
    JSON.stringify(rGet(111)).slice(0, 250),
  );
  const pR112 = rGet(112)?.result ? parseJsonText(rGet(112).result) : { ok: false };
  check(
    '--root: 无路径参数工具 ming_api 照常可用 → ok:true',
    pR112.ok && pR112.value.ok === true && rGet(112).result.isError === false,
    JSON.stringify(rGet(112)).slice(0, 200),
  );
  const pR113 = rGet(113)?.result ? parseJsonText(rGet(113).result) : { ok: false };
  const pR114 = rGet(114)?.result ? parseJsonText(rGet(114).result) : { ok: false };
  check(
    '--root: root 内 ming_explain / ming_effects 照常可用(ok:true)',
    pR113.ok && pR113.value.ok === true && pR113.value.found === true
      && pR114.ok && pR114.value.ok === true && rGet(113).result.isError === false && rGet(114).result.isError === false,
    JSON.stringify({ ex: pR113.ok ? pR113.value : null, eff: pR114.ok ? pR114.value : null }).slice(0, 300),
  );
  const pR115 = rGet(115)?.result ? parseJsonText(rGet(115).result) : { ok: false };
  check(
    '--root: root 内 ming_test 照常可用(ok:true/passed≥1)',
    pR115.ok && pR115.value.ok === true && pR115.value.passed >= 1 && rGet(115).result.isError === false,
    JSON.stringify(rGet(115)).slice(0, 250),
  );
  const pR116 = rGet(116)?.result ? parseJsonText(rGet(116).result) : { ok: false };
  check(
    '--root: 子进程 cwd=root → ming_run read_rel.ming 读到 root 内 data.txt(stdout "true\\n")',
    pR116.ok && pR116.value.exitCode === 0 && pR116.value.stdout === 'true\n' && pR116.value.stderr === '',
    JSON.stringify(rGet(116)).slice(0, 250),
  );
  if (symlinkOk) {
    const pR118 = rGet(118)?.result ? parseJsonText(rGet(118).result) : { ok: false };
    check(
      '--root: 符号链接/junction 指向 root 外 → 拒绝(-32602 提 --root)',
      rpcErrOk(rGet(117), -32602, '--root'),
      JSON.stringify(rGet(117)).slice(0, 250),
    );
    check(
      '--root: 符号链接/junction 指向 root 内 → 规范化后允许(ming_check ok:true)',
      !!rGet(118)?.result && !rGet(118).error && rGet(118).result.isError === false && pR118.ok && pR118.value.ok === true,
      JSON.stringify(rGet(118)).slice(0, 250),
    );
  } else {
    check('--root: 符号链接/junction 指向 root 外 → 拒绝(跳过:平台不允许创建符号链接)', true, 'symlink unsupported');
    check('--root: 符号链接/junction 指向 root 内 → 规范化后允许(跳过:平台不允许创建符号链接)', true, 'symlink unsupported');
  }

  // ---------- 10e. --no-exec 禁用执行类工具(与 --root/--timeout 组合) ----------
  section('--no-exec 禁用执行类工具(组合旗标)');
  const noExecRun = runServerSync(['--no-exec', '--root', JAIL, '--timeout', '60000'], [
    { jsonrpc: '2.0', id: 201, method: 'ping' },
    { jsonrpc: '2.0', id: 202, method: 'tools/list' },
    rpcCall(203, 'ming_run', { path: 'hello.ming' }),
    rpcCall(204, 'ming_test', { path: 't.ming' }),
    rpcCall(205, 'ming_run', { path: 'marker.ming' }),
    rpcCall(206, 'ming_check', { path: 'marker.ming' }),
    rpcCall(207, 'ming_api', { module: 'str', fn: 'join' }),
    rpcCall(208, 'ming_explain', { file: 'explain.ming', line: 4 }),
    rpcCall(209, 'ming_effects', { file: 'effects.ming' }),
    rpcCall(210, 'ming_run', {}),
  ], { cwd: TMP });
  const nGet = (id) => noExecRun.byId.get(id);
  const nList = nGet(202)?.result?.tools;
  const nListNames = Array.isArray(nList) ? nList.map((t) => t.name) : [];
  check(
    '--no-exec/--root/--timeout 任意顺序组合:服务器启动,tools/list 仍列出 7 工具(含 ming_run/ming_test)',
    noExecRun.status === 0 && nGet(201)?.result !== null && typeof nGet(201)?.result === 'object'
      && nListNames.length === 7 && EXPECTED_TOOLS.every((n) => nListNames.includes(n)),
    JSON.stringify(nGet(201)).slice(0, 150),
  );
  check(
    '--no-exec: ming_run 被拒 → JSON-RPC -32602 提 --no-exec/ming_run 且无 result(不启动子进程)',
    rpcErrOk(nGet(203), -32602, '--no-exec') && String(nGet(203).error.message).includes('ming_run'),
    JSON.stringify(nGet(203)).slice(0, 250),
  );
  check(
    '--no-exec: ming_test 被拒 → JSON-RPC -32602 提 --no-exec/ming_test 且无 result',
    rpcErrOk(nGet(204), -32602, '--no-exec') && String(nGet(204).error.message).includes('ming_test'),
    JSON.stringify(nGet(204)).slice(0, 250),
  );
  check(
    '--no-exec: 带副作用程序 marker.ming 的 ming_run 被拒且 marker.txt 未创建(未 spawn)',
    rpcErrOk(nGet(205), -32602, '--no-exec') && !fs.existsSync(path.join(JAIL, 'marker.txt')),
    JSON.stringify({ res: nGet(205), marker: fs.existsSync(path.join(JAIL, 'marker.txt')) }).slice(0, 250),
  );
  const pN206 = nGet(206)?.result ? parseJsonText(nGet(206).result) : { ok: false };
  check(
    '--no-exec: 静态 ming_check 仍允许(marker.ming ok:true)且不执行代码(marker.txt 仍未创建)',
    pN206.ok && pN206.value.ok === true && nGet(206).result.isError === false && !fs.existsSync(path.join(JAIL, 'marker.txt')),
    JSON.stringify(nGet(206)).slice(0, 250),
  );
  const pN207 = nGet(207)?.result ? parseJsonText(nGet(207).result) : { ok: false };
  check(
    '--no-exec: 静态 ming_api 仍允许(str join ok:true)',
    pN207.ok && pN207.value.ok === true && nGet(207).result.isError === false,
    JSON.stringify(nGet(207)).slice(0, 200),
  );
  const pN208 = nGet(208)?.result ? parseJsonText(nGet(208).result) : { ok: false };
  const pN209 = nGet(209)?.result ? parseJsonText(nGet(209).result) : { ok: false };
  check(
    '--no-exec: 静态 ming_explain / ming_effects 仍允许(ok:true)',
    pN208.ok && pN208.value.ok === true && pN209.ok && pN209.value.ok === true
      && nGet(208).result.isError === false && nGet(209).result.isError === false,
    JSON.stringify({ ex: pN208.ok ? pN208.value : null, eff: pN209.ok ? pN209.value : null }).slice(0, 300),
  );
  check(
    '--no-exec: schema 校验仍先于禁用判定(ming_run 缺 path → -32602 必填,非 --no-exec 消息)',
    rpcErrOk(nGet(210), -32602, '必填') && !String(nGet(210).error.message).includes('--no-exec'),
    JSON.stringify(nGet(210)).slice(0, 250),
  );

  // ---------- 11. 子进程环境清理 ----------
  section('子进程环境清理(MING_* 污染隔离)');
  const pollutedEnv = {
    ...process.env,
    MING_WASM_STRICT: '1', MING_NO_OPT: '1', MING_ALLOC_TRACE: '1',
    MING_STATS: '1', MING_PERF_RSS: '1', MING_WASM_DEBUG: '1',
  };
  const pollLines = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'ming_run', arguments: { path: path.join(TMP, 'hello.ming') } } },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ming_run', arguments: { path: path.join(TMP, 'hello.ming'), tree: true } } },
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'ming_check', arguments: { path: path.join(TMP, 'ok.ming') } } },
  ].map((x) => JSON.stringify(x)).join('\n') + '\n';
  const poll = spawnSync(process.execPath, [SERVER], { input: pollLines, encoding: 'utf8', env: pollutedEnv, cwd: TMP, timeout: 60000, windowsHide: true });
  const pollById = new Map();
  for (const line of String(poll.stdout ?? '').split('\n')) {
    if (!line.trim()) continue;
    try {
      const m = JSON.parse(line);
      if (m && typeof m === 'object' && m.id !== undefined) pollById.set(m.id, m);
    } catch { /* ignore */ }
  }
  const pRun = parseJsonText(pollById.get(2)?.result);
  const pTree = parseJsonText(pollById.get(3)?.result);
  const pChk = parseJsonText(pollById.get(4)?.result);
  check(
    'env 污染(MING_ALLOC_TRACE/MING_STATS/MING_PERF_RSS)被剥离 → run stderr 为空且 exit 0',
    poll.status === 0 && pRun.ok && pRun.value.exitCode === 0 && pRun.value.stdout === 'hi\n' && pRun.value.stderr === '' && pollById.get(2)?.result?.isError === false,
    JSON.stringify({ status: poll.status, run: pRun.ok ? pRun.value : null, err: String(poll.stderr ?? '').slice(0, 120) }),
  );
  check(
    'env 污染(MING_WASM_STRICT)被剥离 → run tree:true exit 0(非 strict 互斥 exit 1)',
    pTree.ok && pTree.value.exitCode === 0 && pTree.value.stdout === 'hi\n' && pTree.value.stderr === '' && pollById.get(3)?.result?.isError === false,
    JSON.stringify({ tree: pTree.ok ? pTree.value : null }),
  );
  const chkPolledText = textOf(pollById.get(4)?.result);
  check(
    'env 污染(MING_WASM_STRICT/MING_PERF_RSS)被剥离 → check 返回纯 JSON 且无 wasm_status/[stderr]',
    pChk.ok && pChk.value.ok === true && !Object.prototype.hasOwnProperty.call(pChk.value, 'wasm_status')
      && pollById.get(4)?.result?.isError === false && !chkPolledText.includes('[stderr]'),
    chkPolledText.slice(0, 200),
  );
} catch (e) {
  check('测试流程未意外抛异常', false, e?.stack ?? String(e));
} finally {
  try { child.stdin.destroy(); } catch { /* ignore */ }
  if (child.exitCode === null && child.signalCode === null) {
    try { child.kill(); } catch { /* ignore */ }
    await Promise.race([exitPromise, sleep(2000)]);
  }
  try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ignore */ }
  console.log(`\nMCP 测试: ${passed} 通过, ${failed} 失败`);
  if (stderrText.trim()) console.log(`[server stderr] ${stderrText.trim().slice(0, 500)}`);
  process.exit(failed ? 1 : 0);
}
