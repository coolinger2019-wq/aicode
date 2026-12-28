#!/usr/bin/env node
// build.mjs — build the experimental `mingrt` native runtime from `mingrt.c`.
//
// Zero third-party dependencies; no network/downloads. Compiles locally with
// gcc/clang (canonical reference compilers) and optionally FTLC (experimental
// external build compiler, detected via MING_FTLC env or `ftlc` on PATH).
//
// Usage:
//   node runtime/mingrt/build.mjs [--out <dir>] [--compiler gcc|clang|ftlc|all]
// Default: --out runtime/mingrt/out, --compiler all (gcc + optional clang/FTLC).
// Exit: 0 on success (at least one requested compiler built), 1 on failure.
// Also writes <out>/build.json (deterministic fields, no timestamps).

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const IS_WIN = process.platform === 'win32';
const EXE = IS_WIN ? '.exe' : '';
const DEFAULT_OUT = path.join(HERE, 'out');
const SOURCE = path.join(HERE, 'mingrt.c');

function whichVersion(cmd, args = ['--version']) {
  try {
    const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true });
    if (r.error || r.status !== 0) return null;
    const text = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
    return text.split(/\r?\n/)[0] || 'ok';
  } catch {
    return null;
  }
}

function findFirst(candidates) {
  for (const c of candidates) {
    if (!c) continue;
    const v = whichVersion(c);
    if (v) return { path: c, version: v };
  }
  return null;
}

function detectGcc() {
  const cands = [];
  if (process.env.MING_CC) cands.push(process.env.MING_CC);
  cands.push('gcc');
  if (IS_WIN) {
    cands.push('C:/w64devkit/bin/gcc.exe');
    cands.push('C:/msys64/ucrt64/bin/gcc.exe');
    cands.push('C:/msys64/mingw64/bin/gcc.exe');
  }
  return findFirst(cands);
}

function detectClang() {
  const cands = ['clang'];
  if (process.env.MING_CLANG) cands.unshift(process.env.MING_CLANG);
  if (IS_WIN) {
    cands.push('C:/Program Files/LLVM/bin/clang.exe');
    cands.push('C:/Program Files (x86)/LLVM/bin/clang.exe');
  }
  return findFirst(cands);
}

function detectFtlc() {
  const cands = [];
  if (process.env.MING_FTLC) cands.push(process.env.MING_FTLC);
  cands.push('ftlc');
  return findFirst(cands);
}

function parseArgs(argv) {
  const opts = { out: DEFAULT_OUT, compiler: 'all', help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' || a === '-o') {
      if (i + 1 >= argv.length) throw new Error('--out requires a directory');
      opts.out = argv[++i];
    } else if (a === '--compiler') {
      if (i + 1 >= argv.length) throw new Error('--compiler requires gcc|clang|ftlc|all');
      opts.compiler = argv[++i];
      if (!['gcc', 'clang', 'ftlc', 'all'].includes(opts.compiler)) {
        throw new Error(`unknown compiler "${opts.compiler}" (expected gcc|clang|ftlc|all)`);
      }
    } else if (a === '--help' || a === '-h') {
      opts.help = true;
    } else {
      throw new Error(`unknown argument "${a}"`);
    }
  }
  return opts;
}

function usage() {
  process.stdout.write(
    'usage: node runtime/mingrt/build.mjs [--out <dir>] [--compiler gcc|clang|ftlc|all]\n' +
    '  --out <dir>        output directory (default runtime/mingrt/out)\n' +
    '  --compiler <name>  gcc (canonical) | clang (canonical) | ftlc (experimental) | all (default)\n' +
    '  env MING_FTLC      path to an externally installed ftlc binary (optional; never auto-downloaded)\n' +
    '  env MING_CC        path to the gcc-family compiler to try first\n');
}

function buildOne(kind, tool, outDir, sourceSha) {
  const outName = `mingrt-${kind}${EXE}`;
  const outPath = path.join(outDir, outName);
  let args;
  if (kind === 'ftlc') {
    // FTLC has no prebuilt-library linking; mingrt only needs libc. Use x86-64
    // baseline for older CPUs (verified FTLC 0.5.0 flag shape).
    args = ['-march=x86-64', '-o', outPath, SOURCE];
  } else {
    args = ['-std=c23', '-O2', '-Wall', '-Wextra', '-Werror', '-o', outPath, SOURCE];
  }
  const t0 = process.hrtime.bigint();
  const r = spawnSync(tool.path, args, { encoding: 'utf8', windowsHide: true });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  if (r.error || r.status !== 0 || !fs.existsSync(outPath)) {
    const detail = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
    throw new Error(`${kind} build failed (${tool.path} ${args.join(' ')}):\n${detail || r.error?.message || `exit ${r.status}`}`);
  }
  const size = fs.statSync(outPath).size;
  return {
    kind,
    record: {
      tool: kind,
      path: tool.path,
      version: tool.version,
      command: [tool.path, ...args],
      source: 'mingrt.c',
      source_sha256: sourceSha,
      output: outName,
      output_bytes: size,
    },
    ms,
    size,
    outPath,
  };
}

function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    process.stderr.write(`build: ${e.message}\n`);
    usage();
    return 1;
  }
  if (opts.help) { usage(); return 0; }
  if (!fs.existsSync(SOURCE)) {
    process.stderr.write(`build: source not found: ${SOURCE}\n`);
    return 1;
  }
  const outDir = path.resolve(opts.out);
  fs.mkdirSync(outDir, { recursive: true });
  const srcBytes = fs.readFileSync(SOURCE);
  const sourceSha = crypto.createHash('sha256').update(srcBytes).digest('hex');

  const want = opts.compiler === 'all' ? ['gcc', 'clang', 'ftlc'] : [opts.compiler];
  const results = [];
  const skipped = [];
  let failed = 0;
  let built = 0;

  for (const kind of want) {
    let tool = null;
    if (kind === 'gcc') tool = detectGcc();
    else if (kind === 'clang') tool = detectClang();
    else tool = detectFtlc();

    if (!tool) {
      const why = kind === 'ftlc'
        ? 'ftlc not found (set MING_FTLC or install ftlc on PATH; not bundled/auto-downloaded)'
        : `${kind} not found (checked MING_CC/PATH/known locations)`;
      if (kind === 'gcc' && (opts.compiler === 'all' || opts.compiler === 'gcc')) {
        // gcc is the canonical compiler; `all` without gcc is a failure.
        process.stderr.write(`[${kind}] unavailable: ${why}\n`);
        failed++;
      } else if (opts.compiler === kind) {
        process.stderr.write(`[${kind}] unavailable: ${why}\n`);
        failed++;
      } else {
        process.stdout.write(`[${kind}] skipped: ${why}\n`);
        skipped.push({ tool: kind, reason: why });
      }
      continue;
    }
    try {
      const res = buildOne(kind, tool, outDir, sourceSha);
      results.push(res.record);
      built++;
      process.stdout.write(
        `[${kind}] ${tool.path} (${tool.version}) -> ${res.outPath} ` +
        `(${res.size} bytes, ${res.ms.toFixed(1)} ms)\n`);
    } catch (e) {
      process.stderr.write(`[${kind}] ${e.message}\n`);
      failed++;
    }
  }

  const infoPath = path.join(outDir, 'build.json');
  const info = {
    schema: 'mingrt-build-info/1',
    source: 'runtime/mingrt/mingrt.c',
    source_sha256: sourceSha,
    built: results,
    skipped,
  };
  fs.writeFileSync(infoPath, JSON.stringify(info, null, 2) + '\n');
  if (failed > 0 || built === 0) return 1;
  return 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) process.exitCode = main(process.argv.slice(2));

export { main };
