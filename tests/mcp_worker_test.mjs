// tests/mcp_worker_test.mjs — A3b: MCP 常驻静态工具 worker 独立测试(零依赖/无端口/无外网)
// 用法:node tests/mcp_worker_test.mjs → 打印 ✓/✗ 与「MCP Worker 测试: N 通过, M 失败」,exit 0/1。
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = path.join(ROOT, 'bin', 'ming-mcp.js');
const WORKER = path.join(ROOT, 'bin', 'ming-worker.js');
const MING = path.join(ROOT, 'bin', 'ming.js');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ming-mcp-worker-test-')));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const FIXTURES = {
  'ok.ming': 'fn main() with io {\n    print("ok");\n}\n',
  'bad.ming': 'fn main() with io {\n    let x: i64 = "s";\n    print(x);\n}\n',
  'hello.ming': 'fn main() with io {\n    print("hi");\n}\n',
  't.ming': 'test t1 {\n    assert_eq(1 + 1, 2);\n}\n',
  'explain.ming': 'use std.str;\n\nfn main() with io {\n    print(str.join(["a", "b"]));\n}\n',
  'effects.ming': 'fn helper(x: i64) -> i64 {\n    x + 1\n}\n\nfn main() with io {\n    print(str(helper(1)));\n}\n',
  'warn.ming': 'fn main() with io {\n    let x = 1;\n}\n',
  'parse.ming': 'fn main() with io {\n    let x = ;\n}\n',
};
for (const [name, content] of Object.entries(FIXTURES)) fs.writeFileSync(path.join(TMP, name), content);

// 目录参数 check 夹具(目录模式绕过增量缓存;含好/坏/警告文件)
const DIR_ARGS = path.join(TMP, 'dirargs');
fs.mkdirSync(DIR_ARGS, { recursive: true });
fs.writeFileSync(path.join(DIR_ARGS, 'a_ok.ming'), FIXTURES['ok.ming']);
fs.writeFileSync(path.join(DIR_ARGS, 'b_bad.ming'), FIXTURES['bad.ming']);
fs.writeFileSync(path.join(DIR_ARGS, 'c_warn.ming'), FIXTURES['warn.ming']);

// --root / --no-exec / cwd=root 夹具
const JAIL = path.join(TMP, 'jail root');
fs.mkdirSync(path.join(JAIL, 'sub'), { recursive: true });
fs.mkdirSync(path.join(JAIL, 'use'), { recursive: true });
fs.writeFileSync(path.join(JAIL, 'rootok.ming'), FIXTURES['ok.ming']);
fs.writeFileSync(path.join(JAIL, 't.ming'), FIXTURES['t.ming']);
fs.writeFileSync(path.join(JAIL, 'explain.ming'), FIXTURES['explain.ming']);
fs.writeFileSync(path.join(JAIL, 'effects.ming'), FIXTURES['effects.ming']);
fs.writeFileSync(path.join(JAIL, 'ming.toml'), '[project]\nname = "jailproj"\nversion = "0.1.0"\nentry = "rootok.ming"\n');
fs.writeFileSync(path.join(JAIL, 'marker.ming'), 'use std.fs;\n\nfn main() with io, fs {\n    let _ = std.fs.write_file("marker.txt", "spawned");\n}\n');
fs.writeFileSync(path.join(JAIL, 'use', 'mod.ming'), 'pub fn add(a: i64, b: i64) -> i64 {\n    a + b\n}\n');
fs.writeFileSync(path.join(JAIL, 'use', 'main.ming'), 'use mod;\n\nfn main() with io {\n    print(str(mod.add(1, 2)));\n}\n');
fs.writeFileSync(path.join(TMP, 'outside.ming'), FIXTURES['ok.ming']);
const OUTSIDE_DIR = path.join(TMP, 'outside-dir');
fs.mkdirSync(OUTSIDE_DIR, { recursive: true });
fs.writeFileSync(path.join(OUTSIDE_DIR, 'secret.ming'), FIXTURES['ok.ming']);
let symlinkOk = true;
try {
  fs.symlinkSync(OUTSIDE_DIR, path.join(JAIL, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
} catch { symlinkOk = false; }

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) {
    passed++;
    console.log(`✓ ${name}`);
  } else {
    failed++;
    const d = detail ? ` — ${String(detail).replace(/\s+/g, ' ').slice(0, 360)}` : '';
    console.log(`✗ ${name}${d}`);
  }
}
function section(title) { console.log(`\n— ${title} —`); }

const activeClients = [];

// ---- 通用行协议子进程客户端(同时用于 MCP 服务器 JSON-RPC 与 worker 私有协议) ----
function startClient(args, { cwd = TMP, env = process.env, kind = 'server' } = {}) {
  const child = spawn(process.execPath, args, {
    cwd,
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let outBuf = '';
  let stderrText = '';
  const entries = [];
  const allEntries = [];
  const waiters = [];
  const stderrWaiters = [];
  const arrival = [];
  const rawLines = [];
  const badLines = [];
  const exitPromise = new Promise((resolve) => {
    child.on('close', (code, signal) => resolve({ code, signal }));
    child.on('error', (err) => resolve({ code: null, signal: null, error: String(err?.message ?? err) }));
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    stderrText += chunk;
    for (let i = stderrWaiters.length - 1; i >= 0; i--) {
      const w = stderrWaiters[i];
      let hit = false;
      try { hit = w.pred(stderrText); } catch { hit = false; }
      if (hit) {
        stderrWaiters.splice(i, 1);
        clearTimeout(w.timer);
        w.resolve(stderrText);
      }
    }
  });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    outBuf += chunk;
    let idx;
    while ((idx = outBuf.indexOf('\n')) >= 0) {
      let line = outBuf.slice(0, idx);
      outBuf = outBuf.slice(idx + 1);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      rawLines.push(line);
      if (!line.trim()) { badLines.push(line); continue; }
      let msg;
      try { msg = JSON.parse(line); } catch { badLines.push(line); continue; }
      if (kind === 'server') {
        const ok = msg && typeof msg === 'object'
          && (Array.isArray(msg)
            ? (msg.length > 0 && msg.every((m) => m && typeof m === 'object' && m.jsonrpc === '2.0'))
            : msg.jsonrpc === '2.0');
        if (!ok) badLines.push(line);
      }
      arrival.push(Array.isArray(msg)
        ? msg.map((m) => (m && typeof m === 'object' ? m.id : null))
        : (msg && typeof msg === 'object' ? msg.id : null));
      deliver(msg);
    }
  });

  function deliver(entry) {
    allEntries.push(entry);
    for (let i = 0; i < waiters.length; i++) {
      const w = waiters[i];
      let hit = false;
      try { hit = w.pred(entry); } catch { hit = false; }
      if (hit) {
        waiters.splice(i, 1);
        clearTimeout(w.timer);
        w.resolve(entry);
        return;
      }
    }
    entries.push(entry);
  }

  function waitFor(pred, timeout = 20000, desc = 'entry') {
    for (let i = 0; i < entries.length; i++) {
      if (pred(entries[i])) return Promise.resolve(entries.splice(i, 1)[0]);
    }
    return new Promise((resolve, reject) => {
      const w = { pred, resolve, timer: null };
      w.timer = setTimeout(() => {
        const idx = waiters.indexOf(w);
        if (idx >= 0) waiters.splice(idx, 1);
        reject(new Error(`等待响应超时(${timeout}ms): ${desc}; stderr=${stderrText.slice(-300)}`));
      }, timeout);
      waiters.push(w);
    });
  }

  function waitStderr(pred, timeout = 15000, desc = 'stderr') {
    if (pred(stderrText)) return Promise.resolve(stderrText);
    return new Promise((resolve, reject) => {
      const w = { pred, resolve, timer: null };
      w.timer = setTimeout(() => {
        const idx = stderrWaiters.indexOf(w);
        if (idx >= 0) stderrWaiters.splice(idx, 1);
        reject(new Error(`等待 stderr 超时(${timeout}ms): ${desc}; stderr=${stderrText.slice(-300)}`));
      }, timeout);
      stderrWaiters.push(w);
    });
  }

  let nextId = 1;
  const writeLine = (line) => child.stdin.write(`${line}\n`);
  const sendRawObj = (obj) => writeLine(JSON.stringify(obj));
  function sendRequest(method, params, timeout = 20000) {
    const id = nextId++;
    const p = waitFor((e) => !Array.isArray(e) && e !== null && typeof e === 'object' && e.id === id, timeout, `${method} id=${id}`);
    p.id = id;
    const msg = { jsonrpc: '2.0', id, method };
    if (params !== undefined) msg.params = params;
    sendRawObj(msg);
    return p;
  }
  function workerRequest(argv, timeout = 20000) {
    const id = nextId++;
    const p = waitFor((e) => !Array.isArray(e) && e !== null && typeof e === 'object' && e.id === id, timeout, `worker id=${id}`);
    p.id = id;
    sendRawObj({ id, argv });
    return p;
  }
  async function endAndWait(timeout = 6000) {
    try { child.stdin.end(); } catch { /* ignore */ }
    return Promise.race([exitPromise, sleep(timeout).then(() => ({ timeout: true }))]);
  }
  async function forceKill() {
    try { child.stdin.destroy(); } catch { /* ignore */ }
    if (child.exitCode === null && child.signalCode === null) {
      try { child.kill(); } catch { /* ignore */ }
      await Promise.race([exitPromise, sleep(1500)]);
    } else {
      await Promise.race([exitPromise, sleep(500)]);
    }
  }
  const client = {
    child, exitPromise, endAndWait, forceKill,
    sendRequest, workerRequest, waitFor, waitStderr, writeLine, sendRawObj,
    get stderrText() { return stderrText; },
    get outBuf() { return outBuf; },
    get rawLines() { return rawLines; },
    get badLines() { return badLines; },
    get arrival() { return arrival; },
    get allEntries() { return allEntries; },
    get entries() { return entries; },
    get waiters() { return waiters; },
  };
  activeClients.push(client);
  return client;
}

function textOf(response) {
  const r = response && response.result;
  return r && Array.isArray(r.content) && r.content[0] ? String(r.content[0].text ?? '') : '';
}
function parseJsonText(text) {
  try { return { ok: true, value: JSON.parse(text) }; } catch (e) { return { ok: false, error: e }; }
}
function runCliSync(argv, { cwd = TMP, env = process.env } = {}) {
  const r = spawnSync(process.execPath, [MING, ...argv], {
    cwd, env, encoding: 'utf8', timeout: 60000, windowsHide: true,
  });
  return { exitCode: r.status, stdout: String(r.stdout ?? ''), stderr: String(r.stderr ?? '') };
}
function composeCli(r) {
  let text = r.stdout;
  if (r.stderr) {
    if (text && !text.endsWith('\n')) text += '\n';
    text += `[stderr]\n${r.stderr}`;
  }
  return text;
}
function runWorkerSync(requests, { cwd = TMP, env = process.env } = {}) {
  const input = requests.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n';
  const r = spawnSync(process.execPath, [WORKER], {
    cwd, env, input, encoding: 'utf8', timeout: 60000, windowsHide: true,
  });
  const lines = String(r.stdout ?? '').split('\n').filter((l) => l.length > 0);
  const responses = lines.map((line) => {
    try { return JSON.parse(line); } catch { return { __parseError: line }; }
  });
  return { status: r.status, stdout: String(r.stdout ?? ''), stderr: String(r.stderr ?? ''), lines, responses };
}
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
  const bad = [];
  for (const line of String(r.stdout ?? '').split('\n')) {
    if (!line.trim()) continue;
    try {
      const m = JSON.parse(line);
      if (m && typeof m === 'object' && !Array.isArray(m)) {
        responses.push(m);
        if (m.id !== undefined) byId.set(m.id, m);
      } else bad.push(line);
    } catch { bad.push(line); }
  }
  return { status: r.status, stdout: String(r.stdout ?? ''), stderr: String(r.stderr ?? ''), byId, responses, bad };
}
const rpcCall = (id, name, args) => ({
  jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args },
});
function workerKeysOk(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const keys = Object.keys(obj).sort();
  return keys.length === 4 && keys.join(',') === 'exitCode,id,stderr,stdout'
    && typeof obj.id === 'number' && typeof obj.exitCode === 'number'
    && typeof obj.stdout === 'string' && typeof obj.stderr === 'string';
}

try {
  // ---------- 1. worker 私有协议 / allowlist ----------
  section('worker 协议与 allowlist');
  const w1 = runWorkerSync([
    { id: 1, argv: ['check', 'ok.ming', '--json'] },
    { id: 2, argv: ['api', 'str', 'join', '--json'] },
    { id: 3, argv: ['run', 'hello.ming'] },
    { id: 4, argv: ['test', 't.ming', '--json'] },
    { id: 5, argv: ['doctor', '--json'] },
    { id: 6, argv: ['version'] },
    { id: 7, argv: ['check', 'ok.ming', '--json'] },
  ]);
  check('worker EOF 后自然退出 0', w1.status === 0, `status=${w1.status} stderr=${w1.stderr.slice(0, 120)}`);
  check('worker 所有 stdout 行均为 {id,exitCode,stdout,stderr} 协议对象(无杂讯)',
    w1.lines.length === 7 && w1.responses.every((r) => workerKeysOk(r)),
    `lines=${w1.lines.length} first=${JSON.stringify(w1.responses[0])?.slice(0, 120)}`);
  const wr = new Map(w1.responses.map((r) => [r.id, r]));
  check('worker check/api 正常执行(含 fs.writeSync 直写 fd 的 api JSON 被捕获)',
    wr.get(1)?.exitCode === 0 && wr.get(1)?.stderr === '' && parseJsonText(wr.get(1)?.stdout ?? '').value?.ok === true
      && wr.get(2)?.exitCode === 0 && wr.get(2)?.stderr === ''
      && parseJsonText(wr.get(2)?.stdout ?? '').value?.module === 'std.str'
      && wr.get(2)?.stdout.includes('"join"'),
    JSON.stringify({ c: wr.get(1), a: wr.get(2) }).slice(0, 260));
  const rejected = [3, 4, 5, 6].map((id) => wr.get(id));
  check('worker 拒绝非 allowlist 命令(run/test/doctor/version)具名且 exitCode=2/stdout 空',
    rejected.every((r) => r && r.exitCode === 2 && r.stdout === ''
      && r.stderr.includes('拒绝命令') && /run|test|doctor|version/.test(r.stderr))
      && wr.get(3).stderr.includes('run') && wr.get(4).stderr.includes('test')
      && wr.get(5).stderr.includes('doctor') && wr.get(6).stderr.includes('version'),
    rejected.map((r) => JSON.stringify(r)).join(' | ').slice(0, 300));
  check('worker 拒绝命令后同一进程后续 allowlist 请求仍正常',
    wr.get(7)?.exitCode === 0 && parseJsonText(wr.get(7)?.stdout ?? '').value?.ok === true && wr.get(7)?.stderr === '',
    JSON.stringify(wr.get(7)).slice(0, 200));
  const wInvalid = runWorkerSync([
    '{not json',
    { id: 9, argv: ['check', 'ok.ming', '--json'] },
    { id: 10, argv: ['explain'] },
  ]);
  check('worker 非法 JSON 行回结构化错误(id=null/exitCode=2)且会话继续',
    wInvalid.status === 0 && wInvalid.responses[0]?.id === null && wInvalid.responses[0]?.exitCode === 2
      && String(wInvalid.responses[0]?.stderr).includes('无效 JSON')
      && wInvalid.responses[1]?.id === 9 && wInvalid.responses[1]?.exitCode === 0
      && parseJsonText(wInvalid.responses[1]?.stdout ?? '').value?.ok === true,
    JSON.stringify(wInvalid.responses.slice(0, 2)).slice(0, 300));
  const wEmpty = runWorkerSync([]);
  check('worker 空 stdin EOF 退出 0 且 stdout 为空', wEmpty.status === 0 && wEmpty.stdout === '', `status=${wEmpty.status} out=${JSON.stringify(wEmpty.stdout)}`);

  // ---------- 1b. worker 逐旗标 allowlist(fail-closed) ----------
  section('worker 逐旗标 allowlist');
  const VERDICT_OUT_SIDE = path.join(TMP, 'verdict-out-should-not-exist.json');
  const rejectCases = [
    ['check', ['check', 'ok.ming', '--watch', '--json'], '--watch'],
    ['check', ['check', 'ok.ming', '--verdict-out', VERDICT_OUT_SIDE, '--json'], '--verdict-out'],
    ['check', ['check', 'ok.ming', '--verdict', '--json'], '--verdict'],
    ['check', ['check', 'ok.ming', '--proof-report', '--json'], '--proof-report'],
    ['check', ['check', 'ok.ming', '--proof-format', 'smt-lib', '--json'], '--proof-format'],
    ['check', ['check', 'ok.ming', '--proof-manifest', 'manifest.json', '--json'], '--proof-manifest'],
    ['check', ['check', 'ok.ming', '--contract-coverage', '--json'], '--contract-coverage'],
    ['check', ['check', 'ok.ming', '--stub', 'stubs', '--json'], '--stub'],
    ['check', ['check', 'ok.ming', '--strict-wasm', '--json'], '--strict-wasm'],
    ['check', ['check', 'ok.ming', '--no-cache', '--json'], '--no-cache'],
    ['check', ['check', 'ok.ming', '--warn-unproven-index', '--json'], '--warn-unproven-index'],
    ['check', ['check', 'ok.ming', '--unknown-flag'], '--unknown-flag'],
    ['check', ['check', 'ok.ming', '--json=1'], '--json=1'],
    ['check', ['check', 'ok.ming', '-o', 'x'], '-o'],
    ['check', ['check', 'ok.ming', '--'], '--'],
    ['api', ['api', 'str', '--watch', '--json'], '--watch'],
    ['explain', ['explain', 'explain.ming:4', '--watch', '--json'], '--watch'],
    ['effects', ['effects', 'effects.ming', '--proof-report', '--json'], '--proof-report'],
  ];
  const wFlags = runWorkerSync([
    ...rejectCases.map(([, argv], i) => ({ id: i + 1, argv })),
    { id: 101, argv: ['check', 'ok.ming', '--deny-warnings', '--json'] },
    { id: 102, argv: ['api', 'str', 'join', '--json'] },
  ]);
  const flagRes = new Map(wFlags.responses.map((r) => [r.id, r]));
  check('worker 逐旗标拒绝 --watch/--verdict*(-out)/--proof-*/--stub/--strict-wasm/--no-cache/--warn-unproven-index/未知/短旗标/等号形式(exit 2、stdout 空、具名旗标)',
    wFlags.status === 0 && wFlags.responses.length === rejectCases.length + 2
      && rejectCases.every(([, argv, flag], i) => {
        const r = flagRes.get(i + 1);
        return r && r.exitCode === 2 && r.stdout === ''
          && r.stderr.includes('拒绝旗标') && r.stderr.includes(`"${flag}"`)
          && r.stderr.includes(argv[0]) && r.stderr.includes('仅允许');
      }),
    rejectCases.map(([, , flag], i) => `${flag}:${JSON.stringify(flagRes.get(i + 1))?.slice(0, 120)}`).find((_, i) => {
      const r = flagRes.get(i + 1);
      const [, argv, flag] = rejectCases[i];
      return !(r && r.exitCode === 2 && r.stdout === '' && r.stderr.includes('拒绝旗标')
        && r.stderr.includes(`"${flag}"`) && r.stderr.includes(argv[0]) && r.stderr.includes('仅允许'));
    }) ?? '');
  check('worker 拒绝危险旗标无副作用(--verdict-out 目标文件未创建)且同一会话后续请求正常',
    !fs.existsSync(VERDICT_OUT_SIDE)
      && flagRes.get(101)?.exitCode === 0 && flagRes.get(101)?.stderr === ''
      && parseJsonText(flagRes.get(101)?.stdout ?? '').value?.ok === true
      && flagRes.get(101)?.stdout.includes('deny_warnings')
      && flagRes.get(102)?.exitCode === 0 && parseJsonText(flagRes.get(102)?.stdout ?? '').value?.module === 'std.str',
    JSON.stringify({ side: fs.existsSync(VERDICT_OUT_SIDE), a: flagRes.get(101)?.exitCode, b: flagRes.get(102)?.exitCode }).slice(0, 240));

  // ---------- 2. worker 与直接 CLI 的 stdout/stderr/exit 逐字节一致 ----------
  // 注:CompileError 由 compile() 抛出;静态 check 不编译(check 仅 --strict-wasm 调 compile,
  // 而 worker 逐旗标 allowlist 已拒绝 --strict-wasm,见 §1b)。故此处锁定静态 check 最近错误路径:
  // 语法/解析错误(parse.ming)、缺失文件、类型错误、目录模式(好/坏/警告)。
  section('worker vs 直接 CLI 逐字节一致');
  const cases = [
    ['check json ok', ['check', 'ok.ming', '--json'], 0],
    ['check json error', ['check', 'bad.ming', '--json'], 1],
    ['check text error', ['check', 'bad.ming'], 1],
    ['check missing', ['check', 'no-such-file.ming', '--json'], 1],
    ['check parse error json', ['check', 'parse.ming', '--json'], 1],
    ['check parse error text', ['check', 'parse.ming'], 1],
    ['check directory json', ['check', 'dirargs', '--json'], 1],
    ['check directory text', ['check', 'dirargs'], 1],
    ['check directory denyWarnings json', ['check', 'dirargs', '--json', '--deny-warnings'], 1],
    ['check denyWarnings warning', ['check', 'warn.ming', '--deny-warnings', '--json'], 1],
    ['check denyWarnings clean', ['check', 'ok.ming', '--deny-warnings', '--json'], 0],
    ['api list', ['api', '--json'], 0],
    ['api module', ['api', 'str', '--json'], 0],
    ['api function', ['api', 'str', 'join', '--json'], 0],
    ['api unknown module', ['api', 'no_such_mod', '--json'], 1],
    ['api unknown function', ['api', 'str', 'no_such_fn', '--json'], 1],
    ['explain position', ['explain', 'explain.ming:4', '--json'], 0],
    ['explain col', ['explain', 'explain.ming:4:11', '--json'], 0],
    ['explain missing file', ['explain', 'no-such-file.ming:1', '--json'], 1],
    ['effects ok', ['effects', 'effects.ming', '--json'], 0],
    ['effects missing', ['effects', 'no-such-file.ming', '--json'], 1],
  ];
  const cliByCase = new Map();
  for (const [name, argv, expected] of cases) {
    const cli = runCliSync(argv);
    cliByCase.set(name, { cli, expected });
  }
  const wBatch = runWorkerSync(cases.map(([, argv], i) => ({ id: i + 1, argv })));
  check(`worker 批量流水线 ${cases.length} 请求响应顺序与请求序一致`,
    wBatch.status === 0 && wBatch.responses.length === cases.length
      && wBatch.responses.every((r, i) => r.id === i + 1),
    `status=${wBatch.status} n=${wBatch.responses.length} ids=${wBatch.responses.map((r) => r.id).join(',')}`);
  for (let i = 0; i < cases.length; i++) {
    const [name] = cases[i];
    const { cli, expected } = cliByCase.get(name);
    const r = wBatch.responses[i];
    check(`worker 与 CLI 逐字节一致: ${name}`,
      cli.exitCode === expected && r && r.exitCode === cli.exitCode
        && r.stdout === cli.stdout && r.stderr === cli.stderr,
      `CLI(${cli.exitCode},${JSON.stringify(cli.stdout).slice(0, 100)},${JSON.stringify(cli.stderr).slice(0, 100)}) `
        + `worker(${JSON.stringify(r)?.slice(0, 160)})`);
  }

  // ---------- 3. MCP 路由:静态工具走常驻 worker、输出契约与 CLI 一致 ----------
  section('MCP 静态工具路由与输出契约');
  const sMain = startClient([SERVER], { cwd: TMP, env: { ...process.env, MING_MCP_DEBUG: '1' }, kind: 'server' });
  await sMain.sendRequest('initialize', { protocolVersion: '2025-03-26', capabilities: {} });
  const runBeforeWorker = await sMain.sendRequest('tools/call', { name: 'ming_run', arguments: { path: 'hello.ming' } });
  const testBeforeWorker = await sMain.sendRequest('tools/call', { name: 'ming_test', arguments: { path: 't.ming' } });
  const strictBeforeWorker = await sMain.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'ok.ming', json: true, strictWasm: true } });
  check('ming_run/ming_test/strictWasm check 不启动常驻 worker(保持 spawnSync)',
    !sMain.stderrText.includes('worker 启动')
      && parseJsonText(textOf(runBeforeWorker)).value?.exitCode === 0
      && parseJsonText(textOf(testBeforeWorker)).value?.ok === true
      && strictBeforeWorker.result?.isError === false,
    JSON.stringify({ stderr: sMain.stderrText.slice(0, 200), run: textOf(runBeforeWorker).slice(0, 100), test: textOf(testBeforeWorker).slice(0, 100), strict: textOf(strictBeforeWorker).slice(0, 100) }));

  const directCheckOk = runCliSync(['check', 'ok.ming', '--json']);
  const checkOkRes = await sMain.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'ok.ming' } });
  await sMain.waitStderr((s) => s.includes('worker 启动'), 5000, 'main worker 启动 log');
  check('ming_check 走 worker 且 text/isError 与直接 CLI 契约一致',
    sMain.stderrText.includes('worker 启动') && checkOkRes.result?.isError === false
      && textOf(checkOkRes) === composeCli(directCheckOk) && directCheckOk.exitCode === 0,
    JSON.stringify({ text: textOf(checkOkRes).slice(0, 160), err: sMain.stderrText.slice(0, 120) }));

  const dirCheckRes = await sMain.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'dirargs' } });
  const directDirCheck = runCliSync(['check', path.join(TMP, 'dirargs'), '--json']);
  const dirCheckJson = parseJsonText(textOf(dirCheckRes)).value;
  check('ming_check 目录参数经 worker 与 CLI 逐字节一致(含 files/summary/results,exit 1/isError)',
    dirCheckRes.result?.isError === true && textOf(dirCheckRes) === composeCli(directDirCheck)
      && directDirCheck.exitCode === 1 && dirCheckJson?.ok === false
      && dirCheckJson?.summary?.files === 3 && dirCheckJson?.summary?.errors >= 1
      && dirCheckJson?.files?.length === 3 && dirCheckJson?.results?.length === 3,
    JSON.stringify({ got: textOf(dirCheckRes).slice(0, 180), exp: composeCli(directDirCheck).slice(0, 180) }));

  const apiRes = await sMain.sendRequest('tools/call', { name: 'ming_api', arguments: { module: 'str', fn: 'join' } });
  const directApi = runCliSync(['api', 'str', 'join', '--json']);
  const workerStartsAfterSecond = (sMain.stderrText.match(/worker 启动/g) || []).length;
  check('第二个静态工具调用复用同一常驻 worker(不重复 spawn)且 ming_api 输出与 CLI 一致',
    workerStartsAfterSecond === 1 && apiRes.result?.isError === false
      && textOf(apiRes) === composeCli(directApi) && parseJsonText(textOf(apiRes)).value?.module === 'std.str',
    JSON.stringify({ starts: workerStartsAfterSecond, text: textOf(apiRes).slice(0, 140), stderr: sMain.stderrText.slice(0, 120) }));

  const checkBadTextRes = await sMain.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'bad.ming', json: false } });
  const directCheckBadText = runCliSync(['check', path.join(TMP, 'bad.ming')]);
  check('ming_check json:false 走 worker 且人读 stderr 经 [stderr] 段契约与 CLI 一致',
    checkBadTextRes.result?.isError === true && textOf(checkBadTextRes) === composeCli(directCheckBadText)
      && textOf(checkBadTextRes).includes('[stderr]\n'),
    JSON.stringify({ got: textOf(checkBadTextRes).slice(0, 180), exp: composeCli(directCheckBadText).slice(0, 180) }));

  const explainRes = await sMain.sendRequest('tools/call', { name: 'ming_explain', arguments: { file: 'explain.ming', line: 4 } });
  const directExplain = runCliSync(['explain', path.join(TMP, 'explain.ming') + ':4', '--json']);
  check('ming_explain 走 worker 且输出与 CLI 一致',
    explainRes.result?.isError === false && textOf(explainRes) === composeCli(directExplain),
    JSON.stringify({ got: textOf(explainRes).slice(0, 160), exp: composeCli(directExplain).slice(0, 160) }));

  const effectsRes = await sMain.sendRequest('tools/call', { name: 'ming_effects', arguments: { file: 'effects.ming' } });
  const directEffects = runCliSync(['effects', path.join(TMP, 'effects.ming'), '--json']);
  check('ming_effects 走 worker 且输出与 CLI 一致',
    effectsRes.result?.isError === false && textOf(effectsRes) === composeCli(directEffects),
    JSON.stringify({ got: textOf(effectsRes).slice(0, 160), exp: composeCli(directEffects).slice(0, 160) }));

  const apiUnknownRes = await sMain.sendRequest('tools/call', { name: 'ming_api', arguments: { module: 'no_such_mod' } });
  const directApiUnknown = runCliSync(['api', 'no_such_mod', '--json']);
  check('ming_api 未知模块错误(exit 1/isError)经 worker 与 CLI 逐字节一致',
    apiUnknownRes.result?.isError === true && textOf(apiUnknownRes) === composeCli(directApiUnknown),
    JSON.stringify({ got: textOf(apiUnknownRes).slice(0, 160), exp: composeCli(directApiUnknown).slice(0, 160) }));

  const missingRes = await sMain.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'no-such-file.ming' } });
  const directMissing = runCliSync(['check', path.join(TMP, 'no-such-file.ming'), '--json']);
  check('ming_check 缺失文件经 worker 与 CLI 逐字节一致(M3022/isError)',
    missingRes.result?.isError === true && textOf(missingRes) === composeCli(directMissing)
      && parseJsonText(textOf(missingRes)).value?.diagnostics?.some((d) => d.code === 'M3022'),
    JSON.stringify({ got: textOf(missingRes).slice(0, 160), exp: composeCli(directMissing).slice(0, 160) }));

  const strictRes = await sMain.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'ok.ming', json: true, strictWasm: true } });
  const directStrict = runCliSync(['check', 'ok.ming', '--json', '--strict-wasm']);
  check('ming_check strictWasm 走 spawnSync 且与 CLI --strict-wasm 输出一致',
    strictRes.result?.isError === false && textOf(strictRes) === composeCli(directStrict),
    JSON.stringify({ got: textOf(strictRes).slice(0, 160), exp: composeCli(directStrict).slice(0, 160) }));

  // ---------- 4. 同会话编辑(源码缓存清理)与 worker 内 check 缓存 ----------
  section('同会话编辑与缓存');
  const EDIT_TMP = path.join(TMP, 'edit-session');
  fs.mkdirSync(EDIT_TMP, { recursive: true });
  const EDIT_FILE = path.join(EDIT_TMP, 'edit.ming');
  const editSrc = (lit) => `fn main() with io {\n    let x: i64 = "${lit}";\n    print(x);\n}\n`;
  fs.writeFileSync(EDIT_FILE, editSrc('AAAA'));
  const sEdit = startClient([SERVER], { cwd: EDIT_TMP, kind: 'server' });
  await sEdit.sendRequest('initialize', { protocolVersion: '2025-03-26', capabilities: {} });
  const editFirst = await sEdit.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'edit.ming', json: false } });
  check('同会话编辑前:文本诊断摘录含旧源码 AAAA',
    editFirst.result?.isError === true && textOf(editFirst).includes('AAAA'),
    textOf(editFirst).slice(0, 240));
  fs.writeFileSync(EDIT_FILE, editSrc('BBBB'));
  const editSecond = await sEdit.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'edit.ming', json: false } });
  check('同会话编辑后:再次 check 返回新诊断摘录 BBBB 且不含旧 AAAA(clearSourceCache 生效)',
    editSecond.result?.isError === true && textOf(editSecond).includes('BBBB') && !textOf(editSecond).includes('AAAA'),
    textOf(editSecond).slice(0, 240));
  fs.writeFileSync(EDIT_FILE, 'fn main() with io {\n    print("fixed");\n}\n');
  const editThird = await sEdit.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'edit.ming', json: true } });
  check('同会话修复文件后 check 返回 ok:true(缓存/诊断均正确失效)',
    editThird.result?.isError === false && parseJsonText(textOf(editThird)).value?.ok === true
      && parseJsonText(textOf(editThird)).value?.diagnostics?.length === 0,
    textOf(editThird).slice(0, 200));
  await sEdit.endAndWait();

  const CACHE_TMP = path.join(TMP, 'cache-session');
  fs.mkdirSync(CACHE_TMP, { recursive: true });
  const CACHE_FILE = path.join(CACHE_TMP, 'cache.ming');
  fs.writeFileSync(CACHE_FILE, FIXTURES['ok.ming']);
  const cacheEnv = { ...process.env, MING_CHECK_CACHE_LOG: '1' };
  const wCache = startClient([WORKER], { cwd: CACHE_TMP, env: cacheEnv, kind: 'worker' });
  const c1 = await wCache.workerRequest(['check', 'cache.ming', '--json']);
  check('worker 内 check 缓存首次 miss(日志进响应 stderr)',
    c1.exitCode === 0 && c1.stderr.includes('[check-cache] miss\n')
      && parseJsonText(c1.stdout).value?.ok === true,
    JSON.stringify(c1).slice(0, 260));
  const c2 = await wCache.workerRequest(['check', 'cache.ming', '--json']);
  check('worker 内 check 缓存二次 hit 且 stdout 与首次一致',
    c2.exitCode === 0 && c2.stderr.includes('[check-cache] hit\n')
      && c2.stdout === c1.stdout && c2.stderr !== c1.stderr,
    JSON.stringify(c2).slice(0, 260));
  fs.writeFileSync(CACHE_FILE, FIXTURES['bad.ming']);
  const c3 = await wCache.workerRequest(['check', 'cache.ming', '--json']);
  check('worker 内文件编辑后缓存 miss 且返回新错误诊断(M3002)',
    c3.exitCode === 1 && c3.stderr.includes('[check-cache] miss\n')
      && parseJsonText(c3.stdout).value?.ok === false
      && parseJsonText(c3.stdout).value?.diagnostics?.some((d) => d.code === 'M3002'),
    JSON.stringify(c3).slice(0, 300));
  const c4 = await wCache.workerRequest(['check', 'cache.ming', '--json']);
  check('worker 内编辑后缓存二次 hit 且 stdout 与 miss 时一致',
    c4.exitCode === 1 && c4.stderr.includes('[check-cache] hit\n') && c4.stdout === c3.stdout,
    JSON.stringify(c4).slice(0, 260));
  const cacheExit = await wCache.endAndWait();
  check('缓存测试 worker EOF 退出 0', cacheExit.code === 0 && !cacheExit.timeout, JSON.stringify(cacheExit));

  // ---------- 5. --root 围栏 / cwd=root / --no-exec ----------
  section('--root 围栏、cwd=root 与 --no-exec');
  const sRoot = startClient([SERVER, '--root', JAIL], { cwd: TMP, kind: 'server' });
  await sRoot.sendRequest('initialize', { protocolVersion: '2025-03-26', capabilities: {} });
  const rRel = await sRoot.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'rootok.ming' } });
  check('--root: 相对路径相对 root 解析(worker 静态 check ok)',
    rRel.result?.isError === false && parseJsonText(textOf(rRel)).value?.ok === true,
    textOf(rRel).slice(0, 200));
  check('--root: 子进程 cwd=root → check 缓存在 root/.ming-cache(非服务器 cwd)',
    fs.existsSync(path.join(JAIL, '.ming-cache', 'check')),
    `jailCache=${fs.existsSync(path.join(JAIL, '.ming-cache'))}`);
  const rAbs = await sRoot.sendRequest('tools/call', { name: 'ming_check', arguments: { path: path.join(JAIL, 'sub', '..', 'rootok.ming') } });
  check('--root: 绝对路径规范化后仍在 root 内允许(worker)',
    rAbs.result?.isError === false && parseJsonText(textOf(rAbs)).value?.ok === true,
    textOf(rAbs).slice(0, 200));
  const rUse = await sRoot.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'use/main.ming' } });
  check('--root: root 内 use 相对模块解析成功(worker check ok)',
    rUse.result?.isError === false && parseJsonText(textOf(rUse)).value?.ok === true,
    textOf(rUse).slice(0, 240));
  const rEscape = await sRoot.sendRequest('tools/call', { name: 'ming_check', arguments: { path: '../outside.ming' } });
  check('--root: .. 逃逸被拒(JSON-RPC -32602 提 --root 且无 result)',
    rEscape.error?.code === -32602 && String(rEscape.error?.message).includes('--root') && !rEscape.result,
    JSON.stringify(rEscape).slice(0, 240));
  if (symlinkOk) {
    const rLink = await sRoot.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'escape/secret.ming' } });
    check('--root: junction/符号链接指向 root 外被拒(-32602 提 --root)',
      rLink.error?.code === -32602 && String(rLink.error?.message).includes('--root') && !rLink.result,
      JSON.stringify(rLink).slice(0, 240));
  } else {
    check('--root: junction/符号链接指向 root 外被拒(跳过:平台不允许创建符号链接)', true, 'symlink unsupported');
  }
  const rExplain = await sRoot.sendRequest('tools/call', { name: 'ming_explain', arguments: { file: '../outside.ming', line: 1 } });
  const rEffects = await sRoot.sendRequest('tools/call', { name: 'ming_effects', arguments: { file: 'effects.ming' } });
  check('--root: explain 逃逸拒绝且 effects root 内可用',
    rExplain.error?.code === -32602 && String(rExplain.error?.message).includes('--root')
      && !rExplain.result && rEffects.result?.isError === false
      && parseJsonText(textOf(rEffects)).value?.ok === true,
    JSON.stringify({ ex: rExplain, eff: textOf(rEffects).slice(0, 120) }).slice(0, 280));
  await sRoot.endAndWait();

  // 直接 worker cwd=root 项目模式(ming.toml 入口解析) → 证明 worker cwd 生效
  const wProj = runWorkerSync([{ id: 1, argv: ['check', '--json'] }], { cwd: JAIL });
  check('worker cwd=root 时项目模式 check 读取 root/ming.toml 入口并成功',
    wProj.status === 0 && wProj.responses[0]?.exitCode === 0
      && parseJsonText(wProj.responses[0]?.stdout ?? '').value?.ok === true,
    JSON.stringify(wProj.responses[0]).slice(0, 240));

  const sNoExec = startClient([SERVER, '--no-exec', '--root', JAIL], { cwd: TMP, kind: 'server' });
  await sNoExec.sendRequest('initialize', { protocolVersion: '2025-03-26', capabilities: {} });
  const nRun = await sNoExec.sendRequest('tools/call', { name: 'ming_run', arguments: { path: 'marker.ming' } });
  const nTest = await sNoExec.sendRequest('tools/call', { name: 'ming_test', arguments: { path: 't.ming' } });
  check('--no-exec: ming_run/ming_test 被拒(-32602 提 --no-exec)且不执行(marker.txt 未创建)',
    nRun.error?.code === -32602 && String(nRun.error?.message).includes('--no-exec') && !nRun.result
      && nTest.error?.code === -32602 && String(nTest.error?.message).includes('--no-exec') && !nTest.result
      && !fs.existsSync(path.join(JAIL, 'marker.txt')),
    JSON.stringify({ run: nRun, test: nTest }).slice(0, 300));
  const nCheck = await sNoExec.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'marker.ming' } });
  const nApi = await sNoExec.sendRequest('tools/call', { name: 'ming_api', arguments: { module: 'str', fn: 'join' } });
  const nExplain = await sNoExec.sendRequest('tools/call', { name: 'ming_explain', arguments: { file: 'explain.ming', line: 4 } });
  const nEffects = await sNoExec.sendRequest('tools/call', { name: 'ming_effects', arguments: { file: 'effects.ming' } });
  check('--no-exec: 静态 check/api/explain/effects 仍走 worker 且成功(不执行 marker)',
    nCheck.result?.isError === false && parseJsonText(textOf(nCheck)).value?.ok === true
      && nApi.result?.isError === false && parseJsonText(textOf(nApi)).value?.ok === true
      && nExplain.result?.isError === false && parseJsonText(textOf(nExplain)).value?.found === true
      && nEffects.result?.isError === false && parseJsonText(textOf(nEffects)).value?.ok === true
      && !fs.existsSync(path.join(JAIL, 'marker.txt')),
    JSON.stringify({ check: textOf(nCheck).slice(0, 100), api: textOf(nApi).slice(0, 80), ex: textOf(nExplain).slice(0, 100), eff: textOf(nEffects).slice(0, 100) }).slice(0, 340));
  await sNoExec.endAndWait();

  // ---------- 6. 超时、崩溃回退与重启 ----------
  section('超时 / worker 崩溃回退 / 重启');
  const sTimeout = startClient([SERVER, '--timeout', '1'], { cwd: TMP, env: { ...process.env, MING_MCP_DEBUG: '1' }, kind: 'server' });
  await sTimeout.sendRequest('initialize', { protocolVersion: '2025-03-26', capabilities: {} });
  const t1 = await sTimeout.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'ok.ming' } });
  check('--timeout 1: 首次 check(worker spawn+请求)超时 → 结构化工具错误含 [ming-mcp] 子进程超时(1 ms)',
    t1.result?.isError === true && !t1.error && textOf(t1).includes('[ming-mcp] 子进程超时(1 ms)'),
    JSON.stringify(t1).slice(0, 300));
  const tPing = await sTimeout.sendRequest('ping');
  check('--timeout 1: 超时杀 worker 后服务器仍存活,ping 返回 {}',
    tPing.result !== null && typeof tPing.result === 'object' && Object.keys(tPing.result).length === 0 && !tPing.error,
    JSON.stringify(tPing).slice(0, 200));
  const t2 = await sTimeout.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'ok.ming' } });
  await sTimeout.waitStderr((s) => (s.match(/worker 启动/g) || []).length >= 2 && s.includes('worker 请求超时(1 ms)'), 5000, 'timeout logs');
  const startsAfterT2 = (sTimeout.stderrText.match(/worker 启动/g) || []).length;
  check('--timeout 1: 后续 check 重新 spawn worker 并再次返回结构化超时(非 JSON-RPC error)',
    t2.result?.isError === true && !t2.error && textOf(t2).includes('[ming-mcp] 子进程超时(1 ms)')
      && startsAfterT2 >= 2 && sTimeout.stderrText.includes('worker 请求超时(1 ms)'),
    JSON.stringify({ t2, startsAfterT2, stderr: sTimeout.stderrText.slice(0, 300) }).slice(0, 360));
  const tExit = await sTimeout.endAndWait();
  check('--timeout 1 会话 EOF 退出 0(无残留 worker 句柄)', tExit.code === 0 && !tExit.timeout, JSON.stringify(tExit));

  // 有意的在途崩溃:大文件 check 请求已发送后杀 worker → 应回退 spawnSync 一次且结果一致;下一请求重启 worker
  const BIG_FILE = path.join(TMP, 'big.ming');
  let bigSrc = 'fn main() with io {\n    let mut x = 0;\n';
  for (let i = 0; i < 30000; i++) bigSrc += '    x = x + 1;\n';
  bigSrc += '}\n';
  fs.writeFileSync(BIG_FILE, bigSrc);
  const sCrash = startClient([SERVER], { cwd: TMP, env: { ...process.env, MING_MCP_DEBUG: '1' }, kind: 'server' });
  await sCrash.sendRequest('initialize', { protocolVersion: '2025-03-26', capabilities: {} });
  const bigReq = sCrash.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'big.ming', json: true } }, 30000);
  await sCrash.waitStderr((s) => /worker 请求 id=\d+ 已发送/.test(s), 15000, 'worker 请求已发送');
  const crashPidMatch = /worker 启动 pid=(\d+)/.exec(sCrash.stderrText);
  const crashPid = crashPidMatch ? Number(crashPidMatch[1]) : null;
  if (crashPid) { try { process.kill(crashPid, 'SIGKILL'); } catch { /* ignore */ } }
  const crashRes = await bigReq;
  await sCrash.waitStderr((s) => s.includes('worker 失败,回退 spawnSync 一次'), 5000, 'fallback log');
  check('worker 在途崩溃:回退 spawnSync 一次并返回正确 check 输出(字节一致契约)',
    !!crashPid && crashRes.result?.isError === false
      && parseJsonText(textOf(crashRes)).value?.ok === true
      && sCrash.stderrText.includes('worker 失败,回退 spawnSync 一次'),
    JSON.stringify({ pid: crashPid, res: textOf(crashRes).slice(0, 140), stderr: sCrash.stderrText.slice(-300) }).slice(0, 380));
  const afterCrash = await sCrash.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'ok.ming' } });
  await sCrash.waitStderr((s) => (s.match(/worker 启动/g) || []).length >= 2, 5000, 'respawn log');
  const startsAfterFallback = (sCrash.stderrText.match(/worker 启动/g) || []).length;
  check('回退后下一静态请求重新 spawn worker 并成功',
    afterCrash.result?.isError === false && parseJsonText(textOf(afterCrash)).value?.ok === true
      && startsAfterFallback >= 2,
    JSON.stringify({ startsAfterFallback, res: textOf(afterCrash).slice(0, 120), stderr: sCrash.stderrText.slice(-260) }).slice(0, 360));
  const latestPidMatch = [...sCrash.stderrText.matchAll(/worker 启动 pid=(\d+)/g)].pop();
  const latestPid = latestPidMatch ? Number(latestPidMatch[1]) : null;
  if (latestPid) { try { process.kill(latestPid, 'SIGKILL'); } catch { /* ignore */ } }
  await sCrash.waitStderr((s) => new RegExp(`worker 退出 pid=${latestPid}\\b`).test(s), 10000, 'idle worker exit');
  const afterIdleKill = await sCrash.sendRequest('tools/call', { name: 'ming_api', arguments: { module: 'str', fn: 'join' } });
  await sCrash.waitStderr((s) => (s.match(/worker 启动/g) || []).length >= 3, 5000, 'third worker spawn log');
  const startsAfterIdle = (sCrash.stderrText.match(/worker 启动/g) || []).length;
  check('worker 空闲时被杀:下次请求自动重启 worker 并成功',
    afterIdleKill.result?.isError === false && parseJsonText(textOf(afterIdleKill)).value?.module === 'std.str'
      && startsAfterIdle >= 3,
    JSON.stringify({ startsAfterIdle, res: textOf(afterIdleKill).slice(0, 120), stderr: sCrash.stderrText.slice(-260) }).slice(0, 360));
  const crashExit = await sCrash.endAndWait();
  const activePidMatch = [...sCrash.stderrText.matchAll(/worker 启动 pid=(\d+)/g)].pop();
  const activePid = activePidMatch ? Number(activePidMatch[1]) : null;
  check('活跃 worker 会话 EOF 退出 0 且发出关闭日志',
    crashExit.code === 0 && !crashExit.timeout && sCrash.stderrText.includes(`worker 关闭(EOF) pid=${activePid}`),
    JSON.stringify({ exit: crashExit, stderr: sCrash.stderrText.slice(-200) }).slice(0, 320));

  // ---------- 6b. worker 单流输出 >8 MiB 回退 spawnSync(ENOBUFS 契约) ----------
  section('>8 MiB 输出回退');
  const BIGOUT_TMP = path.join(TMP, 'bigout');
  fs.mkdirSync(BIGOUT_TMP, { recursive: true });
  let bigOutSrc = 'fn main() with io {\n';
  for (let i = 0; i < 12000; i++) bigOutSrc += `    let b${i}: i64 = "s";\n`;
  bigOutSrc += '}\n';
  fs.writeFileSync(path.join(BIGOUT_TMP, 'big.ming'), bigOutSrc);
  fs.writeFileSync(path.join(BIGOUT_TMP, 'ok.ming'), FIXTURES['ok.ming']);
  const sBigOut = startClient([SERVER], { cwd: BIGOUT_TMP, env: { ...process.env, MING_MCP_DEBUG: '1' }, kind: 'server' });
  await sBigOut.sendRequest('initialize', { protocolVersion: '2025-03-26', capabilities: {} });
  const bigOutRes = await sBigOut.sendRequest('tools/call', { name: 'ming_check', arguments: { path: '.' } }, 60000);
  await sBigOut.waitStderr((s) => s.includes('worker 输出超过 8 MiB'), 15000, '>8MiB fallback log');
  const bigOutText = textOf(bigOutRes);
  check('worker 单响应 stdout >8 MiB:回退 spawnSync 一次并按 maxBuffer 契约返回 ENOBUFS(isError,无协议泄漏)',
    bigOutRes.result?.isError === true && !bigOutRes.error
      && sBigOut.stderrText.includes('worker 输出超过 8 MiB,该次回退 spawnSync')
      && bigOutText.includes('[ming-mcp] 子进程错误(ENOBUFS)')
      && sBigOut.badLines.length === 0,
    JSON.stringify({ isError: bigOutRes.result?.isError, len: bigOutText.length, tail: bigOutText.slice(-200), stderr: sBigOut.stderrText.slice(-200) }).slice(0, 360));
  const afterBigOut = await sBigOut.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'ok.ming' } });
  check('>8 MiB 回退后同一会话下一静态请求正常(worker 仍存活且输出正确)',
    afterBigOut.result?.isError === false && parseJsonText(textOf(afterBigOut)).value?.ok === true
      && sBigOut.badLines.length === 0,
    JSON.stringify({ res: textOf(afterBigOut).slice(0, 140), bad: sBigOut.badLines.slice(0, 2) }).slice(0, 260));
  const bigOutExit = await sBigOut.endAndWait();
  check('>8 MiB 回退会话 EOF 退出 0', bigOutExit.code === 0 && !bigOutExit.timeout, JSON.stringify(bigOutExit));

  // ---------- 7. 12 项 MING_* 环境污染剥离(worker 静态路径) ----------
  section('env 污染剥离(12 项 P4-0 MING_*)');
  const POLL_TMP = path.join(TMP, 'polluted');
  fs.mkdirSync(POLL_TMP, { recursive: true });
  for (const name of ['ok.ming', 'bad.ming', 'explain.ming', 'effects.ming']) {
    fs.writeFileSync(path.join(POLL_TMP, name), FIXTURES[name]);
  }
  const pollutedEnv = {
    ...process.env,
    MING_NO_OPT: '1', MING_WASM_STRICT: '1', MING_ALLOC_TRACE: '1', MING_PERF_RSS: '1',
    MING_CHECK_CACHE_LOG: '1', MING_STATS: '1', MING_CHECK_CACHE: '0', MING_TRACE: '1',
    MING_WASM_DEBUG: '1', MING_TOOLS_DEBUG: '1', MING_HOST_TRACE: '1', MING_LSP_TRACE: '1',
  };
  const pollRun = runServerSync([], [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
    rpcCall(2, 'ming_check', { path: 'ok.ming' }),
    rpcCall(3, 'ming_check', { path: 'bad.ming' }),
    rpcCall(4, 'ming_explain', { file: 'explain.ming', line: 4 }),
    rpcCall(5, 'ming_effects', { file: 'effects.ming' }),
    { jsonrpc: '2.0', id: 6, method: 'ping' },
  ], { cwd: POLL_TMP, env: pollutedEnv });
  const pOk = parseJsonText(textOf(pollRun.byId.get(2)));
  const pBad = parseJsonText(textOf(pollRun.byId.get(3)));
  const pEx = parseJsonText(textOf(pollRun.byId.get(4)));
  const pEff = parseJsonText(textOf(pollRun.byId.get(5)));
  check('12 项污染下 worker check ok 仍为纯 JSON(无 wasm_status/[stderr]/[check-cache])',
    pollRun.status === 0 && pOk.ok && pOk.value.ok === true
      && !Object.prototype.hasOwnProperty.call(pOk.value, 'wasm_status')
      && !textOf(pollRun.byId.get(2)).includes('[stderr]')
      && !textOf(pollRun.byId.get(2)).includes('[check-cache]')
      && pollRun.byId.get(2)?.result?.isError === false,
    textOf(pollRun.byId.get(2)).slice(0, 240));
  check('12 项污染下 MING_CHECK_CACHE=0 被剥离(worker 仍在 cwd 写 .ming-cache)且错误 check 无污染 stderr',
    fs.existsSync(path.join(POLL_TMP, '.ming-cache')) && pBad.ok && pBad.value.ok === false
      && pBad.value.diagnostics.some((d) => d.code === 'M3002')
      && pollRun.byId.get(3)?.result?.isError === true
      && !textOf(pollRun.byId.get(3)).includes('[stderr]')
      && !pollRun.stderr.includes('MING_PERF_RSS_KB') && !pollRun.stderr.includes('MING_ALLOC'),
    JSON.stringify({ cache: fs.existsSync(path.join(POLL_TMP, '.ming-cache')), bad: textOf(pollRun.byId.get(3)).slice(0, 140), stderr: pollRun.stderr.slice(0, 160) }).slice(0, 340));
  check('12 项污染下 explain/effects/ping 正常且 stdout 每行纯 JSON-RPC',
    pollRun.status === 0 && pEx.ok && pEx.value.found === true && pEff.ok && pEff.value.ok === true
      && pollRun.byId.get(6)?.result && Object.keys(pollRun.byId.get(6).result).length === 0
      && pollRun.bad.length === 0 && pollRun.responses.length === 6,
    JSON.stringify({ status: pollRun.status, ex: pEx.ok ? pEx.value.ok : null, eff: pEff.ok ? pEff.value.ok : null, bad: pollRun.bad }).slice(0, 300));

  // ---------- 8. 并发/顺序/批量/EOF 排空/stdout 纯净性 ----------
  section('批量/顺序/EOF 排空/stdout 纯净性');
  const sOrder = startClient([SERVER], { cwd: TMP, kind: 'server' });
  await sOrder.sendRequest('initialize', { protocolVersion: '2025-03-26', capabilities: {} });
  const beforeArrival = sOrder.arrival.length;
  const ids = [];
  for (const [name, args] of [
    ['ming_check', { path: 'ok.ming' }],
    ['ming_api', { module: 'str', fn: 'join' }],
    ['ming_explain', { file: 'explain.ming', line: 4 }],
    ['ming_effects', { file: 'effects.ming' }],
  ]) {
    ids.push(sOrder.sendRequest('tools/call', { name, arguments: args }));
  }
  const pingId = sOrder.sendRequest('ping');
  const pipelined = await Promise.all([...ids, pingId]);
  const expectedIds = [...ids.map((p) => p.id), ...[]];
  // pingId 不在 ids 中;用 arrival 记录核对严格顺序
  const pipelinedArrival = sOrder.arrival.slice(beforeArrival);
  check('流水线 4 个静态工具+ping:响应严格按到达序返回且各结果正确',
    pipelinedArrival.length === 5
      && pipelinedArrival.every((id, idx) => id === (idx < ids.length ? ids[idx].id : pingId.id))
      && pipelined.every((r) => r && !r.error)
      && parseJsonText(textOf(pipelined[0])).value?.ok === true
      && parseJsonText(textOf(pipelined[1])).value?.module === 'std.str'
      && parseJsonText(textOf(pipelined[2])).value?.found === true
      && parseJsonText(textOf(pipelined[3])).value?.ok === true
      && pipelined[4].result && Object.keys(pipelined[4].result).length === 0,
    JSON.stringify({ arrival: pipelinedArrival, ids: ids.map((x) => x.id), ping: pingId.id, results: pipelined.map((r) => r.id) }));

  const batchItems = [
    { jsonrpc: '2.0', id: 7001, method: 'ping' },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    rpcCall(7002, 'ming_check', { path: 'ok.ming' }),
    rpcCall(7003, 'ming_api', { module: 'str', fn: 'join' }),
  ];
  sOrder.writeLine(JSON.stringify(batchItems));
  const batchRes = await sOrder.waitFor((e) => Array.isArray(e), 20000, 'batch response');
  check('批量请求含 worker 静态调用:数组响应 3 条(通知不占位)且顺序为 7001/7002/7003',
    Array.isArray(batchRes) && batchRes.length === 3
      && batchRes.map((x) => x.id).join(',') === '7001,7002,7003'
      && batchRes[0].result && Object.keys(batchRes[0].result).length === 0
      && parseJsonText(textOf(batchRes[1])).value?.ok === true
      && parseJsonText(textOf(batchRes[2])).value?.module === 'std.str',
    JSON.stringify(batchRes).slice(0, 320));

  // EOF 排空:写入请求后立刻结束 stdin,响应必须仍返回且进程退出 0
  const eofClient = startClient([SERVER], { cwd: TMP, kind: 'server' });
  await eofClient.sendRequest('initialize', { protocolVersion: '2025-03-26', capabilities: {} });
  const eofReq = eofClient.sendRequest('tools/call', { name: 'ming_check', arguments: { path: 'ok.ming' } }, 10000);
  const eofExit = await eofClient.endAndWait(6000);
  const eofRes = await eofReq;
  check('EOF 时已入队 worker 请求仍完整响应(排空后退出)',
    eofRes.result?.isError === false && parseJsonText(textOf(eofRes)).value?.ok === true,
    JSON.stringify(eofRes).slice(0, 240));
  check('EOF 排空后服务器退出码 0', eofExit.code === 0 && !eofExit.timeout, JSON.stringify(eofExit));

  const sOrderExit = await sOrder.endAndWait();
  check('主会话 stdout 无杂讯/空行,所有响应已消费且 EOF 退出 0',
    sOrder.badLines.length === 0 && sOrder.outBuf.trim() === '' && sOrder.entries.length === 0 && sOrder.waiters.length === 0
      && sOrderExit.code === 0 && !sOrderExit.timeout,
    JSON.stringify({ bad: sOrder.badLines.slice(0, 3), tail: sOrder.outBuf.slice(0, 80), entries: sOrder.entries.length, waiters: sOrder.waiters.length, exit: sOrderExit }).slice(0, 320));
  const mainExit = await sMain.endAndWait();
  check('路由测试会话 EOF 退出 0 且 stdout 纯 JSON-RPC',
    mainExit.code === 0 && !mainExit.timeout && sMain.badLines.length === 0 && sMain.outBuf.trim() === ''
      && sMain.entries.length === 0 && sMain.waiters.length === 0,
    JSON.stringify({ exit: mainExit, bad: sMain.badLines.slice(0, 3), entries: sMain.entries.length, waiters: sMain.waiters.length }).slice(0, 300));
} catch (e) {
  check('测试流程未意外抛异常', false, e?.stack ?? String(e));
} finally {
  for (const c of activeClients) {
    try { await c.forceKill(); } catch { /* ignore */ }
  }
  try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ignore */ }
  console.log(`\nMCP Worker 测试: ${passed} 通过, ${failed} 失败`);
  process.exit(failed ? 1 : 0);
}
