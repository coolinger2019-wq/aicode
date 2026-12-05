#!/usr/bin/env node
// ============================================================================
// scripts/typecheck.mjs —— 渐进式类型检查入口(有 tsc 就跑,没有就跳过)
// Progressive type-check entry point: run tsc when available, skip otherwise.
//
// 口径 / Policy:
//   检查范围由仓库根的 tsconfig.json 固定(checkJs + 非 strict,见该文件注释)。
//   tsc 与 @types/node 都是**开发机可选工具**,不是运行时依赖:仓库零依赖纪律
//   不变,缺工具时这里打印一行提示并 exit 0,不阻塞任何人。
//   tsc / @types/node are optional dev-machine tools, never runtime dependencies:
//   when absent, print one line and exit 0 so nothing is blocked.
//
// 探测顺序 / Probe order:
//   1) <repo>/node_modules/typescript/bin/tsc      (仓库本地安装,用 node 执行)
//   2) npx --no-install tsc                        (不联网、不安装)
//   3) 全局 tsc                                    (PATH)
//   4) --tsc <path> / MING_TSC=<path>              (显式注入,CI 或便携工具链)
//   全部不存在 → 打印「未找到 tsc,跳过类型检查(安装: npm i -D typescript @types/node)」
//   并 exit 0(与仓库 gcc 探测同理:缺工具跳过,失败才算失败)。
//
// 用法 / Usage:
//   node scripts/typecheck.mjs
//   node scripts/typecheck.mjs --tsc /path/to/typescript/bin/tsc
//   node scripts/typecheck.mjs -- --typeRoots /path/to/@types   (其余参数透传给 tsc)
//
// 退出码 / Exit codes:
//   0  tsc 通过,或未找到 tsc(跳过)
//   非 0  tsc 报告的退出码(存在类型错误 / tsc 自身失败)
//   2   本脚本参数错误
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TSCONFIG = 'tsconfig.json';
const IS_WIN = process.platform === 'win32';
const SKIP_MSG = '未找到 tsc,跳过类型检查(安装: npm i -D typescript @types/node)';

/** @param {string} text */
function say(text) { process.stdout.write(text + '\n'); }

function printHelp() {
  say('用法 / usage: node scripts/typecheck.mjs [--tsc <path>] [-- <tsc 额外参数>]');
  say('');
  say('  --tsc <path>  显式指定 tsc(typescript/bin/tsc 脚本或可执行文件)');
  say('  也可以用环境变量 MING_TSC=<path>');
  say('  -- 之后的所有参数原样透传给 tsc(例如 -- --typeRoots <dir>)');
}

/**
 * 解析本脚本自己的参数。`--` 之后是透传给 tsc 的参数。
 * @param {string[]} argv
 * @returns {{ tsc: string | null, forwarded: string[] }}
 */
function parseCli(argv) {
  /** @type {string | null} */
  let tsc = null;
  /** @type {string[]} */
  const forwarded = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--tsc') {
      const v = argv[++i];
      if (!v) { console.error('--tsc 缺少路径 / --tsc needs a path'); process.exit(2); }
      tsc = v;
    } else if (a.startsWith('--tsc=')) {
      tsc = a.slice('--tsc='.length);
    } else if (a === '--') {
      forwarded.push(...argv.slice(i + 1));
      break;
    } else if (a === '--help' || a === '-h') {
      printHelp();
      process.exit(0);
    } else {
      console.error(`未知参数 / unknown argument: ${a}`);
      printHelp();
      process.exit(2);
    }
  }
  return { tsc, forwarded };
}

/**
 * 跑一次 tsc,把 stdio 直接接给终端。
 * @param {string} command
 * @param {string[]} args
 * @param {boolean} [shell]
 * @returns {import('node:child_process').SpawnSyncReturns<Buffer>}
 */
function runTsc(command, args, shell = false) {
  const res = spawnSync(command, args, {
    cwd: ROOT,
    stdio: 'inherit',
    windowsHide: true,
    shell,
  });
  if (res.error) {
    console.error(`[typecheck] 无法执行 tsc / failed to execute tsc: ${res.error.message}`);
    process.exit(1);
  }
  if (res.signal) {
    console.error(`[typecheck] tsc 被信号终止 / tsc terminated by signal: ${res.signal}`);
    process.exit(1);
  }
  process.exit(res.status === null ? 1 : res.status);
}

/**
 * 探测 `<command> <prefix...> --version` 是否真的是 TypeScript 编译器。
 * 只按退出码不够:npm 上另有一个同名 `tsc` 占位包,npx 会打印
 * "This is not the tsc command you are looking for" 并 exit 0。所以必须
 * 核对输出里的 `Version X.Y.Z`。/ Exit code alone is not enough: a same-named
 * npm placeholder prints a banner and exits 0, so check the version string.
 * @param {string} command
 * @param {string[]} prefixArgs
 * @param {boolean} [shell]
 * @returns {boolean}
 */
function probe(command, prefixArgs, shell = false) {
  const res = spawnSync(command, [...prefixArgs, '--version'], {
    cwd: ROOT,
    encoding: 'utf8',
    windowsHide: true,
    shell,
    timeout: 60000,
  });
  if (res.error || res.status !== 0) return false;
  const out = String(res.stdout || '') + String(res.stderr || '');
  return /\bVersion\s+\d+\.\d+\.\d+/.test(out);
}

/** @param {string} p @returns {boolean} */
function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}

/**
 * 把 --tsc / MING_TSC 的注入值变成可直接执行的命令。
 * 文件按 node 脚本执行(TS 的 bin/tsc 是无扩展名的 Node 脚本);其余按命令名。
 * @param {string} spec
 * @returns {{ command: string, args: string[], shell: boolean } | null}
 */
function resolveInjectedTsc(spec) {
  const candidate = path.isAbsolute(spec) ? spec : path.resolve(process.cwd(), spec);
  if (isFile(candidate)) {
    const base = path.basename(candidate).toLowerCase();
    if (base === 'tsc' || base.endsWith('.js') || base.endsWith('.cjs') || base.endsWith('.mjs')) {
      // 以本机 node 执行 TS 的 bin/tsc(Windows 上无扩展名的脚本不能直接 spawn)
      return { command: process.execPath, args: [candidate], shell: false };
    }
    // .exe / .cmd 等可执行文件
    return { command: candidate, args: [], shell: IS_WIN && base.endsWith('.cmd') };
  }
  // 不是文件:当作 PATH 上的命令名
  return { command: spec, args: [], shell: IS_WIN };
}

const cli = parseCli(process.argv.slice(2));
const injectedSpec = cli.tsc || process.env.MING_TSC || null;

/** @type {{ command: string, args: string[], shell: boolean, label: string } | null} */
let chosen = null;

if (injectedSpec) {
  const resolved = resolveInjectedTsc(injectedSpec);
  if (!resolved) {
    console.error(`--tsc 指定的 tsc 不可用 / unusable --tsc path: ${injectedSpec}`);
    process.exit(2);
  }
  // 注入值不再探测 --version:调用方明确点名了工具,直接跑,失败就如实报错。
  chosen = { ...resolved, label: `injected: ${injectedSpec}` };
} else {
  // 1) 仓库本地安装(零依赖纪律下通常不存在,存在即首选)
  const localTsc = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
  if (isFile(localTsc)) {
    chosen = { command: process.execPath, args: [localTsc], shell: false, label: 'local node_modules' };
  }

  // 2) npx --no-install(绝不联网安装)
  if (!chosen && probe('npx', ['--no-install', 'tsc', '--version'], IS_WIN)) {
    chosen = {
      command: 'npx',
      args: ['--no-install', 'tsc'],
      shell: IS_WIN,
      label: 'npx --no-install',
    };
  }

  // 3) 全局 tsc(PATH)
  if (!chosen && probe('tsc', ['--version'], IS_WIN)) {
    chosen = { command: 'tsc', args: [], shell: IS_WIN, label: 'global tsc' };
  }
}

if (!chosen) {
  say(SKIP_MSG);
  process.exit(0);
}

say(`[typecheck] using ${chosen.label}`);
runTsc(
  chosen.command,
  [...chosen.args, '-p', TSCONFIG, ...cli.forwarded],
  chosen.shell
);
