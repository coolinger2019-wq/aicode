// tests/native_runtime_test.mjs — standalone test for the experimental Phase B M1
// native runtime + Ming-subset artifact compiler (`runtime/mingrt/`).
//
// Zero third-party dependencies; not part of tests/run.mjs (experimental track).
// Covers:
//   * compile-proto.mjs -> ming-native-artifact/1 -> mingrt end-to-end parity with
//     `node bin/ming.js run <file>` (tree / default / --no-wasm) on the M1 subset:
//     stdout/exit byte parity + panic first line parity (M4002/M4004/M4005).
//   * fail-closed compile-proto errors (unsupported nodes/effects/types named with span).
//   * fail-closed artifact loader (truncation/magic/version/flags/checksum/unknown
//     opcode/bad operand) + CLI error paths; no crash/signal.
//   * dual-compiled runtime: gcc (canonical) always; FTLC (experimental) when found
//     via MING_FTLC env or `ftlc` on PATH — otherwise the FTLC leg is skipped explicitly.
//     Same fixture corpus must produce byte-identical stdout/stderr/exit with both binaries.
//   * deterministic compilation; build size/time + rough startup timing (info only).
//
// Usage: node tests/native_runtime_test.mjs
// Optional env: MING_FTLC=<path to ftlc binary> (never downloaded by this test).

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IS_WIN = process.platform === 'win32';
const EXE = IS_WIN ? '.exe' : '';
const COMPILE = path.join(ROOT, 'runtime/mingrt/compile-proto.mjs');
const BUILD = path.join(ROOT, 'runtime/mingrt/build.mjs');
const MING = path.join(ROOT, 'bin/ming.js');

let pass = 0;
let fail = 0;
let skipCount = 0;
const failures = [];
const sectionStats = {};

let curSection = '';
function startSection(name) {
  curSection = name;
  sectionStats[name] = { pass: 0, fail: 0, skip: 0 };
  process.stdout.write(`\n== ${name} ==\n`);
}
function check(name, cond, detail = '') {
  if (cond) {
    pass++;
    sectionStats[curSection].pass++;
  } else {
    fail++;
    sectionStats[curSection].fail++;
    failures.push(`${name}${detail ? ': ' + detail : ''}`);
    process.stdout.write(`  ✗ ${name}${detail ? ' — ' + detail : ''}\n`);
  }
}
function skip(name, reason) {
  skipCount++;
  sectionStats[curSection].skip++;
  process.stdout.write(`  - SKIP ${name}: ${reason}\n`);
}

function spawnNode(args, opts = {}) {
  return spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 60000, ...opts });
}
function spawnExe(exe, args, opts = {}) {
  return spawnSync(exe, args, { cwd: ROOT, encoding: 'utf8', timeout: 30000, ...opts });
}
function firstLine(s) {
  return (s ?? '').split(/\r?\n/)[0];
}

function fnv1a32(buf, start) {
  let h = 0x811c9dc5;
  for (let i = start; i < buf.length; i++) {
    h ^= buf[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
function fixChecksum(buf) {
  buf.writeUInt32LE(fnv1a32(buf, 16), 12);
  return buf;
}

function median(xs) {
  const s = xs.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
function timeRuns(fn, runs) {
  const xs = [];
  for (let i = 0; i < runs; i++) {
    const t0 = process.hrtime.bigint();
    fn();
    xs.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  return median(xs);
}

// ---------------- fixture corpus (M1 subset) ----------------
const NORMAL = [
  ['hello_world', `fn main() with io {
    print("hello, 世界");
    print("你好, Ming!");
    print("");
}
`],
  ['hello_like_example', String.raw`fn main() with io {
    let name = "世界";
    print("你好, \{name}!");
    let mut total = 0;
    for i in 1..11 {
        total += i;
    }
    print("1..11 的和是 \{total}");
}
`],
  ['fib_recursive', `fn fib(n: i64) -> i64 {
    if n < 2 {
        return n;
    }
    return fib(n - 1) + fib(n - 2);
}
fn main() with io {
    print(fib(0));
    print(fib(1));
    print(fib(10));
    print("fib(10)=" + str(fib(10)));
}
`],
  ['while_sum', `fn main() with io {
    let mut i = 0;
    let mut sum = 0;
    while i < 100 {
        sum = sum + i;
        i += 1;
    }
    print(sum);
    print(str(sum));
}
`],
  ['for_range_edges', String.raw`fn main() with io {
    let mut count = 0;
    for i in 5..11 {
        count += 1;
        print(i);
    }
    print("count=\{count}");
    let mut seen = 0;
    for x in 0..10 {
        if x == 3 {
            continue;
        }
        if x == 7 {
            break;
        }
        seen += x;
    }
    print(seen);
}
`],
  ['str_builtins', `fn main() with io {
    print(str(0));
    print(str(-42));
    print(str(9223372036854775807));
    print(str(-9223372036854775808));
    print(true);
    print(false);
    print(str(true));
    print(str(false));
}
`],
  ['str_concat_compare', `fn main() with io {
    let a = "Hello";
    let b = ", ";
    let c = "Ming 世界";
    print(a + b + c);
    print("x" + str(123) + "y");
    print("a" + "" + "b");
    print("😀" < "𠀀");
    print("abc" == "abc");
    print("abc" != "abd");
    print("" < "a");
    print("Z" < "a");
}
`],
  ['if_else_expr', `fn classify(x: i64) -> str {
    if x < 0 {
        "neg"
    } else if x == 0 {
        "zero"
    } else {
        "pos"
    }
}
fn main() with io {
    print(classify(-3));
    print(classify(0));
    print(classify(9));
    let picked = if 2 > 1 {
        10
    } else {
        20
    };
    print(picked);
    if picked == 10 {
        print("picked10");
    }
}
`],
  ['mut_shadow_bool', `fn main() with io {
    let x = 1;
    {
        let x = 2;
        print(x);
    }
    print(x);
    let mut y = 10;
    y = 20;
    y += 5;
    y -= 3;
    y *= 2;
    y /= 4;
    y %= 7;
    print(y);
    let b = true;
    print(!b);
    print(b && !b);
    print(b || !b);
}
`],
  ['helper_mutparam', `fn step(mut n: i64, by: i64) -> i64 {
    n = n + by;
    n
}
fn greet(who: str, n: i64) -> str {
    "hi " + who + " " + str(n)
}
fn main() with io {
    let mut acc = 0;
    acc = step(acc, 3);
    acc = step(acc, 4);
    print(acc);
    print(greet("Ming", acc));
}
`],
  ['arith_ops', `fn main() with io {
    let a = 7;
    let b = 3;
    print(a + b);
    print(a - b);
    print(a * b);
    print(a / b);
    print(a % b);
    print(-7 / 3);
    print(-7 % 3);
    print(7 / -3);
    print(7 % -3);
    print(a == b);
    print(a != b);
    print(a < b);
    print(a <= 7);
    print(a > b);
    print(a >= 8);
    print(true && false);
    print(false || true);
    print(!false);
}
`],
  ['i64_bounds', `fn main() with io {
    let mn = -9223372036854775808;
    let mx = 9223372036854775807;
    print(mn);
    print(mx);
    print(mn + 1);
    print(mx - 1);
    print(mn / 2);
    print(mn % 2);
}
`],
  ['nested_blocks_loops', `fn main() with io {
    let mut sum = 0;
    for i in 0..4 {
        let mut j = 0;
        while j < 3 {
            if j == 1 {
                j += 1;
                continue;
            }
            sum += i * 10 + j;
            j += 1;
        }
    }
    print(sum);
}
`],
  ['main_exit_42', `fn main() -> i64 {
    42
}
`],
  ['main_exit_255', `fn main() -> i64 {
    -1
}
`],
];

// Panic fixtures: exit 101, stdout byte parity, panic FIRST LINE byte parity.
const PANICS = [
  ['panic_add_overflow', `fn main() with io {
    print("before");
    let x = 9223372036854775807;
    let y = x + 1;
    print(y);
}
`, 'M4002', ['tree', 'no-wasm', 'default']],
  ['panic_sub_overflow', `fn main() with io {
    let x = -9223372036854775808;
    let y = x - 1;
    print(y);
}
`, 'M4002', ['tree', 'no-wasm', 'default']],
  ['panic_mul_overflow', `fn main() with io {
    let x = 4611686018427387904;
    let y = x * 2;
    print(y);
}
`, 'M4002', ['tree', 'no-wasm', 'default']],
  ['panic_div_zero', `fn main() with io {
    let x = 10;
    let y = 0;
    print(x / y);
}
`, 'M4004', ['tree', 'no-wasm', 'default']],
  ['panic_mod_zero', `fn main() with io {
    let x = 10;
    let y = 0;
    print(x % y);
}
`, 'M4004', ['tree', 'no-wasm', 'default']],
  ['panic_neg_overflow', `fn main() with io {
    let x = -9223372036854775808;
    let y = -x;
    print(y);
}
`, 'M4002', ['tree', 'no-wasm', 'default']],
  ['panic_div_overflow', `fn main() with io {
    let x = -9223372036854775808;
    let y = -1;
    print(x / y);
}
`, 'M4002', ['tree', 'no-wasm', 'default']],
  ['panic_compound_assign', `fn main() with io {
    let mut x = 9223372036854775807;
    x += 1;
    print(x);
}
`, 'M4002', ['tree', 'no-wasm', 'default']],
  // Existing engine divergence: default (VM+wasm) runs deep recursion without the
  // 250-frame limit; tree and --no-wasm enforce M4005. Compare tree + no-wasm only.
  ['panic_stack_overflow', `fn f(n: i64) -> i64 {
    if n == 0 {
        return 0;
    }
    return f(n - 1) + 1;
}
fn main() with io {
    print(f(1000));
}
`, 'M4005', ['tree', 'no-wasm']],
];

// Unsupported sources: must fail closed with named error + source span.
const UNSUPPORTED = [
  ['closure_lambda', `fn main() with io {
    let f = (x: i64) => x;
    print(f(1));
}
`, 'Lambda'],
  ['struct_decl', `struct P { x: i64 }
fn main() with io {
    print(1);
}
`, 'StructDecl'],
  ['enum_decl', `enum E { A, B }
fn main() with io {
    print(1);
}
`, 'EnumDecl'],
  ['host_fn', `host fn tick(n: i64) -> i64;
fn main() with io {
    print(1);
}
`, 'HostFnDecl'],
  ['fs_effect', `fn main() with io, fs("data/") {
    print("x");
}
`, 'effect "fs"'],
  ['async_fn', `async fn f() -> i64 {
    1
}
fn main() with io {
    print(1);
}
`, 'async fn'],
  ['contract_requires', `fn f(x: i64) -> i64 requires x > 0 {
    x
}
fn main() with io {
    print(f(1));
}
`, 'requires'],
  ['test_decl', `fn main() with io {
    print(1);
}
test t {
    assert_eq(1, 1);
}
`, 'TestDecl'],
  ['use_decl', `use std.math;
fn main() with io {
    print(1);
}
`, 'UseDecl'],
  ['const_decl', `const K: i64 = 1;
fn main() with io {
    print(1);
}
`, 'ConstDecl'],
  ['vec_literal', `fn main() with io {
    let v = [1, 2, 3];
    print(1);
}
`, 'VecLit'],
  ['float_literal', `fn main() with io {
    print(1.5);
}
`, 'FloatLit'],
  ['match_expr', `fn main() with io {
    let x = 1;
    match x {
        1 => print("a"),
        _ => print("b")
    }
}
`, 'Match'],
  ['shift_op', `fn main() with io {
    print(1 << 2);
}
`, 'binary operator "<<"'],
  ['u8_literal', `fn main() with io {
    print(1u8);
}
`, 'i8u'],
  ['big_positive_literal', `fn main() with io {
    let x = 9223372036854775808;
    print(x);
}
`, 'outside i64 range'],
  ['main_args', `fn main(args: Vec[Untrusted[str]]) with io {
    print(1);
}
`, 'only i64/bool/str'],
];

function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-native-rt-'));
  const buildDir = path.join(tmpRoot, 'build');
  const fixDir = path.join(tmpRoot, 'fixtures');
  const artDir = path.join(tmpRoot, 'artifacts');
  fs.mkdirSync(fixDir, { recursive: true });
  fs.mkdirSync(artDir, { recursive: true });
  const metrics = {};

  try {
    // ---------------- FTLC detection (optional external compiler) ----------------
    let ftlcPath = null;
    let ftlcReason = '';
    if (process.env.MING_FTLC) {
      if (fs.existsSync(process.env.MING_FTLC)) ftlcPath = process.env.MING_FTLC;
      else ftlcReason = `MING_FTLC set but not found: ${process.env.MING_FTLC}`;
    }
    if (!ftlcPath) {
      const probe = spawnSync('ftlc', ['--version'], { encoding: 'utf8', timeout: 10000 });
      if (!probe.error && probe.status === 0) ftlcPath = 'ftlc';
      else if (!ftlcReason) ftlcReason = 'ftlc not found via MING_FTLC or PATH';
    }

    // ---------------- build runtime ----------------
    startSection('build (gcc canonical, FTLC experimental optional)');
    const buildEnv = { ...process.env };
    if (ftlcPath) buildEnv.MING_FTLC = ftlcPath;
    else delete buildEnv.MING_FTLC;
    const buildRes = spawnNode([BUILD, '--out', buildDir, '--compiler', 'all'], { env: buildEnv });
    check('build.mjs exits 0', buildRes.status === 0, `exit ${buildRes.status}: ${(buildRes.stderr || '').trim().slice(0, 400)}`);
    process.stdout.write(buildRes.stdout ?? '');
    if (buildRes.stderr) process.stdout.write(buildRes.stderr);
    const gccExe = path.join(buildDir, `mingrt-gcc${EXE}`);
    check('gcc runtime binary exists', fs.existsSync(gccExe));
    if (!fs.existsSync(gccExe)) throw new Error('gcc runtime missing after build; cannot continue');
    metrics.gccBytes = fs.statSync(gccExe).size;
    let ftlcExe = null;
    if (ftlcPath) {
      ftlcExe = path.join(buildDir, `mingrt-ftlc${EXE}`);
      check('FTLC runtime binary exists (requested via env/Path)', fs.existsSync(ftlcExe), `build stderr: ${(buildRes.stderr || '').slice(0, 300)}`);
      if (fs.existsSync(ftlcExe)) metrics.ftlcBytes = fs.statSync(ftlcExe).size;
    } else {
      skip('FTLC runtime build', ftlcReason || 'ftlc unavailable');
      check('build.mjs reports explicit FTLC skip when absent', /\[ftlc\] skipped:/.test(buildRes.stdout || ''), buildRes.stdout || '');
    }
    const infoPath = path.join(buildDir, 'build.json');
    check('build.json written with compiler command/version metadata', fs.existsSync(infoPath));
    if (fs.existsSync(infoPath)) {
      const info = JSON.parse(fs.readFileSync(infoPath, 'utf8'));
      const g = (info.built || []).find((b) => b.tool === 'gcc');
      check('build.json records gcc version and command', !!g && typeof g.version === 'string' && Array.isArray(g.command) && g.command.length > 0);
      if (ftlcExe) {
        const f = (info.built || []).find((b) => b.tool === 'ftlc');
        check('build.json records ftlc version and command', !!f && typeof f.version === 'string' && Array.isArray(f.command) && f.command.includes('-march=x86-64'));
      }
    }

    // ---------------- compile helper ----------------
    function compile(name, src) {
      const file = path.join(fixDir, `${name}.ming`);
      const art = path.join(artDir, `${name}.mingc`);
      fs.writeFileSync(file, src);
      const r = spawnNode([COMPILE, file, '-o', art]);
      return { file, art, ...r };
    }
    function runMing(file, engine) {
      const args = [MING, 'run', file];
      if (engine === 'tree') args.push('--tree');
      else if (engine === 'no-wasm') args.push('--no-wasm');
      return spawnNode(args);
    }

    // ---------------- normal fixture parity ----------------
    startSection('compiler/runtime parity on M1 subset fixtures');
    const compiledNormal = new Map();
    for (const [name, src] of NORMAL) {
      const c = compile(name, src);
      check(`${name}: compile-proto exits 0`, c.status === 0, `exit ${c.status}: ${(c.stderr || '').trim().slice(0, 300)}`);
      if (c.status !== 0) continue;
      compiledNormal.set(name, c);
      const rg = spawnExe(gccExe, [c.art]);
      check(`${name}: gcc runtime has no stderr`, (rg.stderr ?? '') === '', rg.stderr);
      let rf = null;
      if (ftlcExe) {
        rf = spawnExe(ftlcExe, [c.art]);
        check(`${name}: FTLC binary byte-identical to gcc binary (stdout/stderr/exit)`,
          rf.status === rg.status && rf.stdout === rg.stdout && rf.stderr === rg.stderr,
          `gcc(exit ${rg.status}) vs ftlc(exit ${rf.status})`);
      }
      for (const eng of ['tree', 'default', 'no-wasm']) {
        const m = runMing(c.file, eng);
        check(`${name}: ${eng} stdout/exit/stderr parity`,
          m.status === rg.status && m.stdout === rg.stdout && m.stderr === rg.stderr,
          `exit ${m.status}/${rg.status} out=${JSON.stringify((m.stdout || '').slice(0, 80))}/${JSON.stringify((rg.stdout || '').slice(0, 80))} err=${JSON.stringify((m.stderr || '').slice(0, 120))}/${JSON.stringify((rg.stderr || '').slice(0, 120))}`);
      }
    }

    // ---------------- panic fixtures (first-line parity, exit 101) ----------------
    startSection('panic parity (exit 101 + first-line stderr; gcc + FTLC)');
    for (const [name, src, code, engines] of PANICS) {
      const c = compile(name, src);
      check(`${name}: compile-proto exits 0`, c.status === 0, `exit ${c.status}: ${(c.stderr || '').trim().slice(0, 300)}`);
      if (c.status !== 0) continue;
      const rg = spawnExe(gccExe, [c.art]);
      check(`${name}: gcc runtime exit 101`, rg.status === 101, `exit ${rg.status}`);
      const rline = firstLine(rg.stderr);
      check(`${name}: panic first line carries ${code} and runtime emits exactly 1 line`, rline.includes(`error ${code}[`) && (rg.stderr || '').trimEnd().split(/\r?\n/).length === 1,
        `first line: ${JSON.stringify(rline)}`);
      if (ftlcExe) {
        const rf = spawnExe(ftlcExe, [c.art]);
        check(`${name}: FTLC binary byte-identical panic output/exit to gcc`,
          rf.status === rg.status && rf.stdout === rg.stdout && rf.stderr === rg.stderr,
          `exit ${rf.status}/${rg.status}`);
      }
      for (const eng of engines) {
        const m = runMing(c.file, eng);
        const mline = firstLine(m.stderr);
        check(`${name}: ${eng} exit/stdout/first-line parity`,
          m.status === rg.status && m.stdout === rg.stdout && mline === rline,
          `exit ${m.status}/${rg.status} stdout=${JSON.stringify(m.stdout)}/${JSON.stringify(rg.stdout)} first=${JSON.stringify(mline)}/${JSON.stringify(rline)}`);
      }
      if (name === 'panic_stack_overflow') {
        const mdef = runMing(c.file, 'default');
        process.stdout.write(`  info: existing engine divergence — default (VM+wasm) exit ${mdef.status} on deep recursion while tree/--no-wasm exit 101 (not compared); no src/ change made.\n`);
      }
    }

    // ---------------- deterministic compile ----------------
    startSection('deterministic artifact + format sanity');
    {
      const [name, src] = NORMAL[1];
      const a = compile(name + '_det1', src);
      const b = compile(name + '_det2', src);
      // input paths differ (file name embedded as display path), so compare after
      // recompiling the same path twice instead:
      const art1 = path.join(artDir, 'det_same.mingc');
      const art2 = path.join(artDir, 'det_same2.mingc');
      const f = path.join(fixDir, 'det_same.ming');
      fs.writeFileSync(f, src);
      const r1 = spawnNode([COMPILE, f, '-o', art1]);
      const r2 = spawnNode([COMPILE, f, '-o', art2]);
      check('repeat compile same source succeeds', r1.status === 0 && r2.status === 0);
      const b1 = fs.readFileSync(art1);
      const b2 = fs.readFileSync(art2);
      check('repeat compile is byte-deterministic', b1.equals(b2));
      check('artifact starts with MNGA magic + version 1.0', b1.subarray(0, 4).toString('ascii') === 'MNGA' && b1.readUInt16LE(4) === 1 && b1.readUInt16LE(6) === 0);
      check('artifact checksum matches FNV-1a over bytes [16..)', b1.readUInt32LE(12) === fnv1a32(b1, 16));
      check('artifact total_size equals file size', b1.readUInt32LE(16) === b1.length);
      check('compiled artifact differs by embedded source path (a vs b)', !fs.readFileSync(a.art).equals(fs.readFileSync(b.art)));
    }

    // ---------------- fail-closed compile errors ----------------
    startSection('fail-closed compiler (named unsupported errors with span)');
    for (const [name, src, keyword] of UNSUPPORTED) {
      const file = path.join(fixDir, `neg_${name}.ming`);
      const art = path.join(artDir, `neg_${name}.mingc`);
      fs.writeFileSync(file, src);
      const r = spawnNode([COMPILE, file, '-o', art]);
      const err = r.stderr || '';
      check(`unsupported ${name}: nonzero exit + named error + span + no artifact`,
        r.status === 1 && err.includes('mingrt-unsupported:') && err.includes(keyword) && /:\d+:\d+\)/.test(err) && !fs.existsSync(art),
        `exit ${r.status} err=${JSON.stringify(err.slice(0, 240))}`);
    }
    {
      const file = path.join(fixDir, 'neg_typeerr.ming');
      const art = path.join(artDir, 'neg_typeerr.mingc');
      fs.writeFileSync(file, 'fn main() with io {\n    let x = "a" + 1;\n    print(x);\n}\n');
      const r = spawnNode([COMPILE, file, '-o', art]);
      check('checker validation still runs (type error -> M-code diagnostic, no artifact)',
        r.status === 1 && /error M3\d{3}\[/.test(r.stderr || '') && !fs.existsSync(art),
        `exit ${r.status} err=${JSON.stringify((r.stderr || '').slice(0, 200))}`);
    }

    // ---------------- corrupt / malformed artifacts ----------------
    startSection('artifact loader fail-closed (corrupt/truncated/unknown)');
    {
      const base = compiledNormal.get('hello_world');
      const good = fs.readFileSync(base.art);
      const badDir = path.join(tmpRoot, 'bad');
      fs.mkdirSync(badDir, { recursive: true });
      const cases = [];
      const mk = (nm, buf) => {
        const p = path.join(badDir, nm + '.mingc');
        fs.writeFileSync(p, buf);
        cases.push([nm, p]);
      };
      mk('truncated', good.subarray(0, good.length - 7));
      const b1 = Buffer.from(good); b1[0] = 0x58; mk('bad_magic', b1);
      const b2 = Buffer.from(good); b2.writeUInt16LE(2, 4); mk('bad_version', b2);
      const b3 = Buffer.from(good); b3.writeUInt32LE(1, 8); mk('bad_flags', b3);
      const b4 = Buffer.from(good); b4[b4.length - 1] ^= 0xff; mk('bad_checksum', b4);
      const b5 = Buffer.from(good);
      const codeOff = b5.readUInt32LE(44);
      b5[codeOff] = 250;
      fixChecksum(b5);
      mk('unknown_opcode', b5);
      const b6 = Buffer.from(good);
      // first PUSH_STR (op 3) operand -> 999999; recompute checksum
      const codeLen = b6.readUInt32LE(48);
      let patched = false;
      for (let i = 0; i < codeLen / 20; i++) {
        const off = codeOff + i * 20;
        if (b6[off] === 3) { b6.writeBigInt64LE(999999n, off + 12); patched = true; break; }
      }
      fixChecksum(b6);
      mk('bad_operand_string_index', b6);
      const b7 = Buffer.from(good);
      b7.writeUInt32LE(good.readUInt32LE(20) + 1, 20); // src_off != 52
      fixChecksum(b7);
      mk('bad_section_offset', b7);

      const expectMsg = {
        truncated: 'artifact error',
        bad_magic: 'bad magic',
        bad_version: 'unsupported artifact version 2.0',
        bad_flags: 'unsupported artifact flags',
        bad_checksum: 'checksum mismatch',
        unknown_opcode: 'unknown opcode',
        bad_operand_string_index: 'string index out of range',
        bad_section_offset: 'source section does not start after header',
      };
      for (const [nm, p] of cases) {
        for (const [tag, exe] of [['gcc', gccExe], ...(ftlcExe ? [['ftlc', ftlcExe]] : [])]) {
          const r = spawnExe(exe, [p]);
          const err = r.stderr || '';
          check(`${nm} (${tag}): exit 1 + named artifact error + no signal`,
            r.status === 1 && r.signal === null && err.startsWith('mingrt: artifact error:') && err.includes(expectMsg[nm]),
            `status=${r.status} signal=${r.signal} err=${JSON.stringify(err.slice(0, 160))}`);
        }
      }
    }

    // ---------------- CLI error paths ----------------
    startSection('CLI error paths / version');
    {
      const base = compiledNormal.get('hello_world');
      for (const [tag, exe] of [['gcc', gccExe], ...(ftlcExe ? [['ftlc', ftlcExe]] : [])]) {
        const noArg = spawnExe(exe, []);
        check(`no args (${tag}): exit 1 + usage`, noArg.status === 1 && /usage: mingrt/.test(noArg.stderr || ''));
        const extra = spawnExe(exe, [base.art, 'extra']);
        check(`extra args (${tag}): exit 1`, extra.status === 1 && /too many arguments/.test(extra.stderr || ''));
        const missing = spawnExe(exe, [path.join(tmpRoot, 'does-not-exist.mingc')]);
        check(`missing file (${tag}): exit 1`, missing.status === 1 && /cannot open artifact/.test(missing.stderr || ''));
        const opt = spawnExe(exe, ['--bogus']);
        check(`unknown option (${tag}): exit 1`, opt.status === 1 && /unknown option/.test(opt.stderr || ''));
        const ver = spawnExe(exe, ['--version']);
        check(`--version (${tag}): exit 0 + schema string`, ver.status === 0 && /ming-native-artifact\/1/.test(ver.stdout || ''));
      }
    }

    // ---------------- metrics (info only) ----------------
    startSection('metrics (informational only)');
    {
      const base = compiledNormal.get('hello_world');
      const rtGccStartup = timeRuns(() => spawnExe(gccExe, ['--version']), 7);
      const rtRunHello = timeRuns(() => spawnExe(gccExe, [base.art]), 5);
      const nodeMingHello = timeRuns(() => runMing(base.file, 'tree'), 3);
      metrics.gccStartupMs = rtGccStartup;
      metrics.gccRunHelloMs = rtRunHello;
      metrics.nodeMingHelloMs = nodeMingHello;
      process.stdout.write(`  sizes: gcc=${metrics.gccBytes}B${metrics.ftlcBytes ? ` ftlc=${metrics.ftlcBytes}B` : ''}\n`);
      process.stdout.write(`  median spawn: mingrt-gcc --version ${rtGccStartup.toFixed(1)}ms | mingrt-gcc hello ${rtRunHello.toFixed(1)}ms | node bin/ming.js run hello --tree ${nodeMingHello.toFixed(1)}ms (includes Node startup)\n`);
      if (ftlcExe) {
        const ftlcStartup = timeRuns(() => spawnExe(ftlcExe, ['--version']), 7);
        const ftlcRunHello = timeRuns(() => spawnExe(ftlcExe, [base.art]), 5);
        metrics.ftlcStartupMs = ftlcStartup;
        metrics.ftlcRunHelloMs = ftlcRunHello;
        process.stdout.write(`  median spawn: mingrt-ftlc --version ${ftlcStartup.toFixed(1)}ms | mingrt-ftlc hello ${ftlcRunHello.toFixed(1)}ms\n`);
      }
      process.stdout.write(`  (RSS not measured here: Windows PowerShell 5.1 Start-Process does not expose peak working set; no unverified number claimed.)\n`);
    }

    // ---------------- summary ----------------
    process.stdout.write('\n== summary ==\n');
    for (const [sec, st] of Object.entries(sectionStats)) {
      process.stdout.write(`  ${sec}: pass=${st.pass} fail=${st.fail} skip=${st.skip}\n`);
    }
    process.stdout.write(`  TOTAL pass=${pass} fail=${fail} skip=${skipCount}\n`);
    const f = metrics.ftlcBytes ? `FTLC=${metrics.ftlcBytes}B` : 'FTLC=skipped';
    process.stdout.write(`  METRICS gcc=${metrics.gccBytes}B ${f} gccStartup=${metrics.gccStartupMs?.toFixed(1)}ms gccHello=${metrics.gccRunHelloMs?.toFixed(1)}ms nodeHello=${metrics.nodeMingHelloMs?.toFixed(1)}ms${metrics.ftlcStartupMs ? ` ftlcStartup=${metrics.ftlcStartupMs.toFixed(1)}ms ftlcHello=${metrics.ftlcRunHelloMs.toFixed(1)}ms` : ''}\n`);
    if (fail > 0) {
      process.stdout.write('\nFAILURES:\n');
      for (const x of failures) process.stdout.write(`  - ${x}\n`);
    }
    return fail === 0 ? 0 : 1;
  } finally {
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

let exitCode = 1;
try {
  exitCode = main();
} catch (e) {
  process.stderr.write(`native_runtime_test: fatal: ${e?.stack ?? e}\n`);
  exitCode = 1;
}
process.exit(exitCode);
