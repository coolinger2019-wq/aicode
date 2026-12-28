#!/usr/bin/env node
// scripts/perf-mcp-driver.mjs — P4-0: ming perf 的 MCP warm 计时驱动(零依赖;node >=18)。
//
// 用法(由 src/perf.js 以子进程启动一次;cwd/env 继承调用方):
//   node scripts/perf-mcp-driver.mjs [--runs N=3] [--path examples/hello.ming] [--timeout MS=120000]
//
// 行为:
//   - spawn bin/ming-mcp.js(stdio 管道,cwd=process.cwd(),env 继承);
//   - 发送 initialize + notifications/initialized;
//   - 连续 runs 次计时 tools/call {name:"ming_check", arguments:{path:"examples/hello.ming"}}
//     (计时仅覆盖 tools/call 往返:包含 MCP 分发 + 子 ming check,不含 driver/服务器启动);
//   - 校验每次响应无 error 且 result.isError !== true;失败/超时 → stderr 诊断 + exit 1,并清理子进程;
//   - 成功 → stdout 单行确定性 JSON {ok:true,calls_ms:[...]}(诊断只走 stderr);父进程取中位数。
import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.resolve(HERE, '..', 'bin', 'ming-mcp.js');
const DEFAULT_RUNS = 3;
const DEFAULT_PATH = 'examples/hello.ming';
const DEFAULT_TIMEOUT_MS = 120000;

function fail(msg, code = 1) {
  try { fs.writeSync(2, `perf-mcp-driver: ${msg}\n`); } catch { /* 尽力而为 */ }
  process.exit(code);
}

function parseArgs(argv) {
  const opts = { runs: DEFAULT_RUNS, targetPath: DEFAULT_PATH, timeoutMs: DEFAULT_TIMEOUT_MS };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--runs' || a === '--path' || a === '--timeout') {
      if (i + 1 >= argv.length) fail(`${a} 需要参数`, 2);
      const v = argv[++i];
      if (a === '--runs') {
        if (!/^\d+$/.test(v) || Number(v) < 1) fail(`--runs 需要正整数,得到 "${v}"`, 2);
        opts.runs = Number(v);
      } else if (a === '--timeout') {
        if (!/^\d+$/.test(v) || Number(v) < 1) fail(`--timeout 需要正整数毫秒,得到 "${v}"`, 2);
        opts.timeoutMs = Number(v);
      } else {
        if (!v) fail('--path 需要非空路径', 2);
        opts.targetPath = v;
      }
    } else {
      fail(`未知参数:${a}`, 2);
    }
  }
  return opts;
}

function killTree(child) {
  try {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    if (process.platform === 'win32' && child.pid) {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 5000 });
    } else {
      child.kill('SIGKILL');
    }
  } catch { /* 尽力而为 */ }
}

async function stopChild(child) {
  try { child.stdin.end(); } catch { /* 可能已关闭 */ }
  await new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) { resolve(); return; }
    let settled = false;
    const done = () => { if (settled) return; settled = true; clearTimeout(t); resolve(); };
    const t = setTimeout(() => { killTree(child); done(); }, 1000);
    child.once('exit', done);
    child.once('error', done);
  });
  if (child.exitCode === null && child.signalCode === null) killTree(child);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const child = spawn(process.execPath, [SERVER], {
    cwd: process.cwd(),
    env: process.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    shell: false,
    windowsHide: true,
  });
  let stderrTail = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    stderrTail += chunk;
    if (stderrTail.length > 4096) stderrTail = stderrTail.slice(-4096);
    try { fs.writeSync(2, chunk); } catch { /* 尽力而为 */ }
  });
  child.stdin.on('error', () => { /* 服务端提前退出时由 exit 事件统一报错 */ });
  const pending = new Map();
  let buf = '';
  let nextId = 1;
  let finished = false;
  const rejectPending = (err) => {
    for (const p of pending.values()) p.reject(err);
    pending.clear();
  };
  child.on('error', (e) => { rejectPending(new Error(`ming-mcp 启动失败:${e?.message ?? e}`)); });
  child.on('exit', (code, signal) => {
    if (!finished) rejectPending(new Error(`ming-mcp 提前退出(code=${code}, signal=${signal})${stderrTail ? `: ${stderrTail.trim().slice(-200)}` : ''}`));
  });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).replace(/\r$/, '');
      buf = buf.slice(idx + 1);
      if (!line.trim()) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg && Object.prototype.hasOwnProperty.call(msg, 'id') && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        p.resolve(msg);
      }
    }
  });
  const rpc = (method, params) => {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      try {
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      } catch (e) {
        pending.delete(id);
        reject(e);
      }
    });
  };
  const notify = (method, params) => {
    try {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
    } catch { /* 忽略;后续 RPC 会报错 */ }
  };
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`超时(${opts.timeoutMs}ms)`)), opts.timeoutMs);
  });
  try {
    const init = await Promise.race([
      rpc('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'ming-perf-mcp-driver', version: '1' },
      }),
      timeout,
    ]);
    if (init.error) throw new Error(`initialize 错误:${JSON.stringify(init.error)}`);
    if (!init.result || typeof init.result !== 'object') throw new Error('initialize 缺少 result');
    notify('notifications/initialized', {});
    const callsMs = [];
    for (let i = 0; i < opts.runs; i++) {
      const t0 = process.hrtime.bigint();
      const res = await Promise.race([
        rpc('tools/call', { name: 'ming_check', arguments: { path: opts.targetPath } }),
        timeout,
      ]);
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      if (res.error) throw new Error(`tools/call 错误:${JSON.stringify(res.error)}`);
      if (!res.result || res.result.isError === true) {
        throw new Error(`ming_check isError:${JSON.stringify(res.result)}`);
      }
      callsMs.push(Math.round(ms * 1000) / 1000);
    }
    clearTimeout(timer);
    finished = true;
    await stopChild(child);
    fs.writeSync(1, JSON.stringify({ ok: true, calls_ms: callsMs }) + '\n');
    process.exit(0);
  } catch (e) {
    clearTimeout(timer);
    finished = true;
    rejectPending(e instanceof Error ? e : new Error(String(e)));
    await stopChild(child);
    fail(e?.message ?? String(e), 1);
  }
}

main().catch((e) => fail(e?.message ?? String(e), 1));
