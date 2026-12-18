#!/usr/bin/env node
// tests/sea_test.mjs — Node SEA 单可执行独立测试(plan.md §27.3)。
//
// 默认流程(每次独立重复运行):
//   1. 实跑 `node scripts/build-sea.mjs --out dist/sea/ming.exe`(Node ≥20.12 + postject;
//      环境不满足且无法自动装 postject 时打印 `SKIP: ...` 并 exit 0);
//   2. 以 `node bin/ming.js` 为基准,对 version/--version/--help/run/check/test/
//      fmt/doc/api/explain/effects/tools/--host/spawn/repl/lsp/proof smt-lib 做
//      stdout/stderr/exit code 逐字节对照;
//   3. 验证「无仓库环境」:把 exe 复制到临时空目录运行 version/run/check/tools;
//      验证内嵌资源冷解包(删掉解包根目录后第一次运行会重建);
//   4. 验证文档登记的支持面:doctor(docs_check 因不内嵌 docs 而 warn 跳过)、
//      build(项目构建 + 产物运行 + 缓存命中)、perf(SEA 下具名失败,文档登记不支持);
//   5. 输出计数 + exit 0/1,清理临时目录。
//
// 选项:
//   --bench           测试之后追加启动/运行对比测量(默认 15 次中位,交替采样)
//   --bench-only      只跑测量(要求已有 exe,不构建/不跑功能断言)
//   --samples N       测量次数(默认 15;每项至少 9 次才有统计意义)
//   --no-build        复用已有 exe(不重新构建;调试用)
//   --out <path>      指定 exe 路径(默认 win32: dist/sea/ming.exe;其他: dist/sea/ming)
//   --help            显示帮助
//
// 说明:测量时设置 MING_CHECK_CACHE=0,避免 check 增量缓存把真正检查工作跳过;
// 每个子进程都是独立进程,交替采样降低机器负载漂移,中位数对离群更稳。

import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MING = path.join(ROOT, 'bin', 'ming.js');
const BUILD_SCRIPT = path.join(ROOT, 'scripts', 'build-sea.mjs');
const DEFAULT_EXE = path.join(ROOT, 'dist', 'sea', process.platform === 'win32' ? 'ming.exe' : 'ming');

function parseArgs(argv) {
  const o = { bench: false, benchOnly: false, samples: 15, noBuild: false, out: DEFAULT_EXE, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--bench') o.bench = true;
    else if (a === '--bench-only') { o.benchOnly = true; o.bench = true; }
    else if (a === '--no-build') o.noBuild = true;
    else if (a === '--samples') { const v = Number(argv[++i]); if (!Number.isInteger(v) || v < 1) { console.error('--samples 需要正整数'); process.exit(2); } o.samples = v; }
    else if (a === '--out') { const v = argv[++i]; if (!v || v.startsWith('--')) { console.error('--out 需要一个路径'); process.exit(2); } o.out = path.resolve(process.cwd(), v); }
    else { console.error(`不认识的参数 "${a}"(见 --help)`); process.exit(2); }
  }
  return o;
}

const HELP = `用法: node tests/sea_test.mjs [--bench] [--bench-only] [--samples N] [--no-build] [--out <path>]\n`;

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) { process.stdout.write(HELP); process.exit(0); }
  await main(opts);
}

async function main(opts) {
  const EXE = opts.out;
  const state = { pass: 0, fail: 0, failures: [] };
  const check = (name, cond, detail = '') => {
    if (cond) { state.pass++; process.stdout.write(`  ✓ ${name}\n`); }
    else {
      state.fail++; state.failures.push(name + (detail ? ` — ${detail}` : ''));
      process.stdout.write(`  ✗ ${name}${detail ? ` — ${detail}` : ''}\n`);
    }
  };
  const baseEnv = { ...process.env, MING_CHECK_CACHE: '0' };
  const runSync = (cmd, args, o = {}) => spawnSync(cmd, args, {
    cwd: o.cwd ?? ROOT,
    env: o.env ?? baseEnv,
    input: o.input,
    encoding: 'utf8',
    timeout: o.timeout ?? 90000,
    maxBuffer: 64 * 1024 * 1024,
  });
  const runSea = (args, o = {}) => runSync(EXE, args, o);
  const runBase = (args, o = {}) => runSync(process.execPath, [MING, ...args], o);
  const runBoth = (args, o = {}) => ({ sea: runSea(args, o), base: runBase(args, o) });
  const sameResult = (a, b) => !!a && !!b && a.status === b.status && a.stdout === b.stdout && a.stderr === b.stderr;
  const describe = (r) => `exit=${r?.status} stdout=${JSON.stringify(String(r?.stdout ?? '').slice(0, 160))} stderr=${JSON.stringify(String(r?.stderr ?? '').slice(0, 240))}`;
  const parity = (name, args, o = {}) => {
    const { sea, base } = runBoth(args, o);
    check(name, sameResult(sea, base), `sea(${describe(sea)}) base(${describe(base)})`);
    return { sea, base };
  };

  // ---------- 1) 构建 ----------
  if (opts.benchOnly) {
    if (!fs.existsSync(EXE)) { console.error(`--bench-only: 找不到 ${EXE}(先运行 node scripts/build-sea.mjs 或去掉 --bench-only)`); process.exit(1); }
    await runBench(opts, EXE, state, true);
    process.exit(0);
  }
  process.stdout.write('[1] 构建: node scripts/build-sea.mjs\n');
  if (!opts.noBuild) {
    const b = runSync(process.execPath, [BUILD_SCRIPT, '--out', EXE], { timeout: 600000 });
    const out = String(b.stdout ?? '') + String(b.stderr ?? '');
    const tail = out.trim().split(/\r?\n/).slice(-14).join('\n');
    if (b.status !== 0) {
      if (/\[E_NO_SEA_FLAG\]|\[E_NO_POSTJECT\]|\[E_NO_NODE\]/.test(out)) {
        const line = (out.match(/\[E_[A-Z_]+\][^\r\n]*/) || [out.match(/\[E_[A-Z_]+\]/)?.[0] || '环境不满足'])[0];
        process.stdout.write(`SKIP: ${line}\n`);
        process.exit(0);
      }
      process.stdout.write(tail + '\n');
      check('build-sea 构建成功', false, `exit=${b.status}`);
      finish(state);
      return;
    }
    process.stdout.write(tail + '\n');
    check('build-sea 构建成功(含冒烟 version + --host 动态 import)', /冒烟测试:/.test(out) && /完成:/.test(out), tail.slice(-300));
  }
  check('产物存在且体积合理(>30MB)', fs.existsSync(EXE) && fs.statSync(EXE).size > 30 * 1024 * 1024, fs.existsSync(EXE) ? `size=${fs.statSync(EXE).size}` : 'missing');
  if (!fs.existsSync(EXE)) { check('产物存在', false, EXE); finish(state); return; }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-sea-test-'));
  try {
    const T = (f) => path.join(tmpRoot, f);
    const w = (f, s) => fs.writeFileSync(T(f), s);

    // ---------- 测试语料(全部临时目录,不改仓库) ----------
    w('hello.ming', [
      'fn main() with io {',
      '    let mut total = 0;',
      '    for i in 1..11 {',
      '        total += i;',
      '    }',
      '    print(str(total));',
      '}',
      '',
    ].join('\n'));
    w('bad.ming', 'fn main() -> i64 {\n    return true;\n}\n');
    w('test.ming', [
      'fn fib(n: i64) -> i64 {',
      '    if n < 2 { return n; }',
      '    return fib(n - 1) + fib(n - 2);',
      '}',
      '',
      'test fib_small {',
      '    assert_eq(fib(10), 55);',
      '}',
      '',
      'fn main() with io {',
      '    print(str(fib(10)));',
      '}',
      '',
    ].join('\n'));
    w('doc.ming', [
      '/// Adds two numbers.',
      'fn add(a: i64, b: i64) -> i64 {',
      '    return a + b;',
      '}',
      '',
      'fn main() with io {',
      '    print(str(add(1, 2)));',
      '}',
      '',
    ].join('\n'));
    w('explain.ming', [
      'fn main() with io {',
      '    let s = "hi";',
      '    print(str.len(s));',
      '}',
      '',
    ].join('\n'));
    w('fmtbad.ming', 'fn main() with io {\nlet x=1;\nprint(str(x));\n}\n');
    w('hostprog.ming', [
      'host fn slow(n: i64) -> i64;',
      '',
      'async fn main() -> i64 with io, async, host {',
      '    let a = await slow(2);',
      '    print(str(a));',
      '    return 0;',
      '}',
      '',
    ].join('\n'));
    w('host.mjs', 'export default { slow: (args) => Promise.resolve(Number(args[0]) * 10) };\n');
    w('spawn.ming', [
      'use std.sync;',
      'fn fib(n: i64) -> i64 { if n < 2 { return n; } return fib(n - 1) + fib(n - 2); }',
      'fn main() with io, sync {',
      '    let all = std.sync.spawn_all(fib, [10, 12]);',
      '    let mut total = 0;',
      '    for res in all { total += res.unwrap(); }',
      '    print(str(total));',
      '}',
      '',
    ].join('\n'));
    w('proof.ming', [
      'fn sum(buf: Vec[i64], n: i64) -> i64 requires n == buf.len() {',
      '    let mut s = 0;',
      '    for i in 0..n { s += buf[i]; }',
      '    return s;',
      '}',
      'fn main() with io { print(str(sum([1, 2, 3], 3))); }',
      '',
    ].join('\n'));

    // ---------- 2) 冷解包 + 无仓库环境 ----------
    process.stdout.write('[2] 内嵌资源冷解包与无仓库环境\n');
    const dbgEnv = { ...baseEnv, MING_SEA_DEBUG: '1' };
    const dbg = runSea(['version'], { cwd: tmpRoot, env: dbgEnv });
    const mRoot = /\[sea\][^\n]*root=([^\n]+?)\s+node=/.exec(String(dbg.stderr ?? ''));
    const extractRoot = mRoot ? mRoot[1].trim() : null;
    check('MING_SEA_DEBUG=1 显示 isSea=true 与解包根目录', dbg.status === 0 && /isSea=true/.test(String(dbg.stderr ?? '')) && !!extractRoot && extractRoot.toLowerCase() !== ROOT.toLowerCase(), String(dbg.stderr ?? '').slice(0, 200));
    if (extractRoot && fs.existsSync(extractRoot)) {
      fs.rmSync(extractRoot, { recursive: true, force: true });
      const t0 = Date.now();
      const cold = runSea(['version'], { cwd: tmpRoot });
      const coldMs = Date.now() - t0;
      check('删除解包根目录后首次运行可重建(冷解包)', cold.status === 0 && /^Ming v/.test(String(cold.stdout ?? '')) && fs.existsSync(path.join(extractRoot, '.ming-sea-root.json')), `exit=${cold.status} ${coldMs}ms stderr=${String(cold.stderr ?? '').slice(0, 200)}`);
      const warm = runSea(['version'], { cwd: tmpRoot });
      check('重建后再次运行正常(暖解包)', warm.status === 0 && warm.stdout === cold.stdout, `exit=${warm.status}`);
      process.stdout.write(`  · 冷解包首次运行(含 version): ${coldMs} ms(仅参考,受机器负载影响)\n`);
    } else {
      check('可定位解包根目录', false, 'MING_SEA_DEBUG 未给出 root');
    }

    // 把 exe 复制到临时空目录(不带仓库文件),验证真正自包含。
    const iso = T('isolated');
    fs.mkdirSync(iso, { recursive: true });
    const isoExe = path.join(iso, process.platform === 'win32' ? 'ming.exe' : 'ming');
    fs.copyFileSync(EXE, isoExe);
    fs.writeFileSync(path.join(iso, 'hello.ming'), fs.readFileSync(T('hello.ming')));
    fs.writeFileSync(path.join(iso, 'bad.ming'), fs.readFileSync(T('bad.ming')));
    const isoRun = (args) => runSync(isoExe, args, { cwd: iso });
    const isoVersion = isoRun(['version']);
    const baseVersion = runBase(['version'], { cwd: iso });
    check('空目录副本 version 与基准一致', sameResult(isoVersion, baseVersion), describe(isoVersion));
    check('空目录副本 run hello.ming 输出 55', isoRun(['run', 'hello.ming']).stdout === '55\n' && isoRun(['run', 'hello.ming']).status === 0);
    const isoCheck = isoRun(['check', 'bad.ming']);
    const baseCheck = runBase(['check', 'bad.ming'], { cwd: iso });
    check('空目录副本 check bad.ming 与基准逐字节一致(exit 1 + 诊断)', sameResult(isoCheck, baseCheck), describe(isoCheck));
    const isoTools = isoRun(['tools', 'wc', 'hello.ming']);
    const baseTools = runBase(['tools', 'wc', 'hello.ming'], { cwd: iso });
    check('空目录副本 tools wc 与基准一致(内嵌工具+源码可用)', sameResult(isoTools, baseTools), describe(isoTools));
    check('空目录副本首行均为 Ming 版本', /^Ming v\d+\.\d+\.\d+/.test(String(isoVersion.stdout ?? '')), JSON.stringify(String(isoVersion.stdout ?? '')));

    // ---------- 3) 与 node bin/ming.js 逐字节对照 ----------
    process.stdout.write('[3] 与 node bin/ming.js 输出/退出码对照\n');
    parity('version', ['version'], { cwd: tmpRoot });
    parity('--version', ['--version'], { cwd: tmpRoot });
    parity('--help', ['--help'], { cwd: tmpRoot });
    parity('run hello.ming', ['run', 'hello.ming'], { cwd: tmpRoot });
    parity('run hello.ming --tree(树引擎)', ['run', 'hello.ming', '--tree'], { cwd: tmpRoot });
    parity('check hello.ming(合法,exit 0)', ['check', 'hello.ming'], { cwd: tmpRoot });
    parity('check hello.ming --json', ['check', 'hello.ming', '--json'], { cwd: tmpRoot });
    parity('check bad.ming(非法,exit 1 + 诊断)', ['check', 'bad.ming'], { cwd: tmpRoot });
    parity('check bad.ming --json', ['check', 'bad.ming', '--json'], { cwd: tmpRoot });
    const ccSea = runSea(['cc', 'hello.ming', '--emit-c', '--out', 'cc-sea'], { cwd: tmpRoot });
    const ccBase = runBase(['cc', 'hello.ming', '--emit-c', '--out', 'cc-base'], { cwd: tmpRoot });
    const ccFile = (d) => path.join(tmpRoot, d, 'hello.c');
    check('cc hello.ming --emit-c 的 C 源与基准逐字节一致', ccSea.status === 0 && ccBase.status === 0 && fs.existsSync(ccFile('cc-sea')) && fs.existsSync(ccFile('cc-base')) && fs.readFileSync(ccFile('cc-sea')).equals(fs.readFileSync(ccFile('cc-base'))), `status ${ccSea.status}/${ccBase.status} ${String(ccSea.stderr ?? '').slice(0, 160)}`);
    parity('test test.ming', ['test', 'test.ming'], { cwd: tmpRoot });
    parity('fmt fmtbad.ming --check', ['fmt', 'fmtbad.ming', '--check'], { cwd: tmpRoot });
    parity('fmt fmtbad.ming(输出规范化源码)', ['fmt', 'fmtbad.ming'], { cwd: tmpRoot });
    parity('doc doc.ming --json', ['doc', 'doc.ming', '--json'], { cwd: tmpRoot });
    parity('api std.str --json', ['api', 'std.str', '--json'], { cwd: tmpRoot });
    parity('api(无参数列模块)', ['api'], { cwd: tmpRoot });
    parity('explain explain.ming:3:5 --json', ['explain', 'explain.ming:3:5', '--json'], { cwd: tmpRoot });
    parity('effects explain.ming --json', ['effects', 'explain.ming', '--json'], { cwd: tmpRoot });
    parity('tools --list', ['tools', '--list'], { cwd: tmpRoot });
    parity('tools wc hello.ming', ['tools', 'wc', 'hello.ming'], { cwd: tmpRoot });
    parity('run --host(原生 import() 动态载入宿主模块)', ['run', 'hostprog.ming', '--host', 'host.mjs'], { cwd: tmpRoot });
    parity('run spawn.ming(worker 从解包 src 载入)', ['run', 'spawn.ming'], { cwd: tmpRoot });
    parity('repl(stdin 交互脚本)', ['repl'], { cwd: tmpRoot, input: '1 + 2\nlet x = 5\nx * 2\n:quit\n' });
    const frame = (m) => { const s = JSON.stringify(m); return `Content-Length: ${Buffer.byteLength(s)}\r\n\r\n${s}`; };
    const lspInput = frame({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
      + frame({ jsonrpc: '2.0', id: 2, method: 'shutdown', params: null })
      + frame({ jsonrpc: '2.0', method: 'exit' });
    parity('lsp(stdio JSON-RPC initialize/shutdown/exit)', ['lsp'], { cwd: tmpRoot, input: lspInput });
    const proofSea = runSea(['check', 'proof.ming', '--proof-format', 'smt-lib', '--proof-manifest', 'pm-sea.json'], { cwd: tmpRoot });
    const proofBase = runBase(['check', 'proof.ming', '--proof-format', 'smt-lib', '--proof-manifest', 'pm-base.json'], { cwd: tmpRoot });
    check('check --proof-format smt-lib 输出与基准一致', proofSea.status === 0 && proofBase.status === 0 && proofSea.stdout === proofBase.stdout, `sea(${describe(proofSea)}) base(${describe(proofBase)})`);
    const pmSea = fs.existsSync(T('pm-sea.json')) ? fs.readFileSync(T('pm-sea.json')) : null;
    const pmBase = fs.existsSync(T('pm-base.json')) ? fs.readFileSync(T('pm-base.json')) : null;
    check('--proof-manifest 逐字节一致(pass_hash 读取解包 src 源码指纹)', !!pmSea && !!pmBase && pmSea.equals(pmBase), pmSea ? `len ${pmSea.length} vs ${pmBase?.length}` : 'missing manifest');

    // ---------- 4) 文档登记的支持面/限制 ----------
    process.stdout.write('[4] 支持面与限制(doctor / build / perf / bundle-only)\n');
    const docSea = runSea(['doctor', '--json'], { cwd: tmpRoot });
    let docJson = null;
    try { docJson = JSON.parse(docSea.stdout); } catch { /* 下面断言会报 */ }
    check('doctor --json 在本机临时目录 exit 0 且 ok=true', docSea.status === 0 && docJson?.ok === true, `exit=${docSea.status} out=${String(docSea.stdout ?? '').slice(0, 200)} err=${String(docSea.stderr ?? '').slice(0, 200)}`);
    const dc = docJson?.checks?.find((c) => c.id === 'docs_check');
    check('doctor: docs_check 在不内嵌 docs 时 warn 跳过(不是 fail)', !!dc && dc.status === 'warn' && /docs_check\.mjs 不存在|跳过/.test(dc.detail || ''), JSON.stringify(dc));
    check('doctor 的核心检查 node/ming/core/wasm 均 ok', ['node', 'ming', 'core', 'wasm'].every((id) => docJson?.checks?.find((c) => c.id === id)?.status === 'ok'), JSON.stringify(docJson?.checks?.map((c) => [c.id, c.status])));

    // build:临时项目,SEA 构建 + 产物可运行 + 二次缓存命中。
    const proj = T('proj');
    fs.mkdirSync(proj, { recursive: true });
    fs.writeFileSync(path.join(proj, 'ming.toml'), '[project]\nname = "seaproj"\nversion = "0.1.0"\nentry = "app.ming"\n');
    fs.writeFileSync(path.join(proj, 'app.ming'), 'fn add(a: i64, b: i64) -> i64 {\n    return a + b;\n}\n\nfn main() with io {\n    print(str(add(2, 3)));\n}\n');
    const b1 = runSea(['build', '--json'], { cwd: proj });
    let bj1 = null;
    try { bj1 = JSON.parse(b1.stdout); } catch { /* ignore */ }
    check('build --json(SEA) 成功并产出 dist/ming-app.mjs + runtime', b1.status === 0 && bj1?.ok === true && fs.existsSync(path.join(proj, 'dist', 'ming-app.mjs')) && fs.existsSync(path.join(proj, 'dist', 'runtime', 'checker.js')), `exit=${b1.status} ${String(b1.stderr ?? '').slice(0, 200)} ${String(b1.stdout ?? '').slice(0, 160)}`);
    const builtRun = spawnSync(process.execPath, [path.join(proj, 'dist', 'ming-app.mjs')], { cwd: proj, encoding: 'utf8', timeout: 60000 });
    check('build 产物 node dist/ming-app.mjs 运行输出 5', builtRun.status === 0 && builtRun.stdout === '5\n', `exit=${builtRun.status} out=${JSON.stringify(String(builtRun.stdout ?? '').slice(0, 100))} err=${JSON.stringify(String(builtRun.stderr ?? '').slice(0, 200))}`);
    const b2 = runSea(['build', '--json'], { cwd: proj });
    let bj2 = null;
    try { bj2 = JSON.parse(b2.stdout); } catch { /* ignore */ }
    check('build 二次运行缓存命中(cache_hit=true 且 build_key 相同)', b2.status === 0 && bj2?.cache_hit === true && bj2?.build_key === bj1?.build_key, `exit=${b2.status} cache_hit=${bj2?.cache_hit} key=${bj2?.build_key} vs ${bj1?.build_key}`);

    // perf:文档登记为 SEA 下不支持(measurePerf 用 process.execPath 当 node 跑 `-e 0`)。
    const perf = runSea(['perf', '--quick', '--json'], { cwd: tmpRoot });
    let pj = null;
    try { pj = JSON.parse(perf.stdout); } catch { /* ignore */ }
    check('perf 在 SEA 下具名失败(exit 1 + JSON ok:false 且说明 perf 测量失败)', perf.status === 1 && pj?.ok === false && /perf 测量失败/.test(String(pj?.error ?? '')), `exit=${perf.status} out=${String(perf.stdout ?? '').slice(0, 200)}`);

    // --bundle-only:不经 SEA 也能产出可在 node 下运行的 CJS 单文件(调试/无 postject 可用)。
    const bundleOut = T('ming.bundle.cjs');
    const bo = runSync(process.execPath, [BUILD_SCRIPT, '--bundle-only', '--out', bundleOut], { timeout: 120000 });
    check('--bundle-only 产出单文件 bundle', bo.status === 0 && fs.existsSync(bundleOut) && fs.statSync(bundleOut).size > 1000000, `exit=${bo.status} ${String(bo.stderr ?? '').slice(0, 200)}`);
    if (fs.existsSync(bundleOut)) {
      const bv = spawnSync(process.execPath, [bundleOut, 'version'], { cwd: tmpRoot, encoding: 'utf8', timeout: 60000 });
      check('node ming.bundle.cjs version 与基准一致', bv.status === 0 && bv.stdout === baseVersion.stdout, `exit=${bv.status} out=${JSON.stringify(String(bv.stdout ?? '').slice(0, 100))} err=${JSON.stringify(String(bv.stderr ?? '').slice(0, 200))}`);
      const bh = spawnSync(process.execPath, [bundleOut, 'run', 'hello.ming'], { cwd: tmpRoot, encoding: 'utf8', timeout: 60000 });
      check('node ming.bundle.cjs run hello.ming 输出 55', bh.status === 0 && bh.stdout === '55\n', `exit=${bh.status} out=${JSON.stringify(String(bh.stdout ?? '').slice(0, 100))} err=${JSON.stringify(String(bh.stderr ?? '').slice(0, 200))}`);
    }

    // ---------- 5) 可选测量 ----------
    if (opts.bench) {
      process.stdout.write('[5] 启动/运行对比测量\n');
      await runBench(opts, EXE, state, false, baseEnv, T);
    }
  } finally {
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* 尽力清理 */ }
  }
  finish(state);
}

function finish(state) {
  process.stdout.write(`\nsea_test: ${state.pass} 通过, ${state.fail} 失败\n`);
  if (state.fail) {
    for (const f of state.failures) process.stdout.write(`  FAIL: ${f}\n`);
    process.exit(1);
  }
  process.exit(0);
}

// 启动/运行对比测量:同机、交替采样、N 次中位。不设"必须更快"的断言(如实报告)。
async function runBench(opts, EXE, state, benchOnly, baseEnv = null, T = null) {
  const N = opts.samples;
  const benchDir = T ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'ming-sea-bench-'));
  const dir = T ? T('bench') : benchDir;
  fs.mkdirSync(dir, { recursive: true });
  const hello = path.join(dir, 'bench_hello.ming');
  fs.writeFileSync(hello, 'fn main() with io {\n    let mut total = 0;\n    for i in 1..11 {\n        total += i;\n    }\n    print(str(total));\n}\n');
  const env = { ...(baseEnv ?? process.env), MING_CHECK_CACHE: '0' };
  const cases = [
    ['version', ['version']],
    ['check small', ['check', 'bench_hello.ming']],
    ['run hello', ['run', 'bench_hello.ming']],
  ];
  const med = (xs) => { const a = xs.slice().sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
  const fmt = (x) => String(Math.round(x * 10) / 10).padStart(7);
  const timeRun = (cmd, args) => {
    const t0 = process.hrtime.bigint();
    const r = spawnSync(cmd, args, { cwd: dir, env, encoding: 'utf8', timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    if (r.status !== 0 && args[0] !== 'check') throw new Error(`bench 运行失败: ${cmd} ${args.join(' ')} exit=${r.status} ${String(r.stderr ?? '').slice(0, 200)}`);
    return ms;
  };
  process.stdout.write(`  (N=${N}, 交替采样, cwd=${dir}, MING_CHECK_CACHE=0; 单位 ms,中位 [min..max])\n`);
  try {
    // warmup(含 node 侧 compile cache 与 exe 侧解包/缓存预热)
    for (const [, args] of cases) { timeRun(EXE, args); timeRun(process.execPath, [MING, ...args]); }
    for (const [name, args] of cases) {
      const seaT = [], baseT = [];
      for (let i = 0; i < N; i++) {
        if (i % 2 === 0) {
          seaT.push(timeRun(EXE, args));
          baseT.push(timeRun(process.execPath, [MING, ...args]));
        } else {
          baseT.push(timeRun(process.execPath, [MING, ...args]));
          seaT.push(timeRun(EXE, args));
        }
      }
      const sm = med(seaT), bm = med(baseT);
      const delta = sm - bm;
      const pct = bm > 0 ? (100 * (bm - sm) / bm) : 0;
      process.stdout.write(`  ${name.padEnd(12)} SEA ${fmt(sm)} [${Math.round(Math.min(...seaT))}..${Math.round(Math.max(...seaT))}]  node ${fmt(bm)} [${Math.round(Math.min(...baseT))}..${Math.round(Math.max(...baseT))}]  Δ ${delta >= 0 ? '+' : ''}${Math.round(delta * 10) / 10} ms (SEA ${pct >= 0 ? '快' : '慢'} ${Math.abs(pct).toFixed(1)}%)\n`);
    }
    if (benchOnly) state.pass++; // bench-only 不需要断言;此计数仅用于统一 finish
  } finally {
    if (benchDir) { try { fs.rmSync(benchDir, { recursive: true, force: true }); } catch { /* ignore */ } }
  }
}
