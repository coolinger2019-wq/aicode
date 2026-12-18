// src/crosstarget.js — C3 交叉编译目标解析(plan.md §26.3)
// 零依赖;纯函数 + 可注入 probe(测试不依赖本机交叉工具链)。
// 工具链选择优先级(见 resolveCrossCC):
//   1) MING_CROSS_CC(任意 target,含本机;最高优先,强制使用,不探测;MING_CROSS_CC_FLAGS 空格分隔附加参数)
//   2) 同宿主目标(target === host):MING_CC → gcc/clang/cc → 已知便携位置(w64devkit 等)
//   3) 交叉目标(非宿主;MING_CC 不用于交叉目标):zig cc -target <triple> → <triple>-gcc(含 mingw 别名)→ <triple>-clang
// 无可用工具链 → 具名错误(列出已尝试编译器/目标列表提示),不产半成品。
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';

export const SUPPORTED_TARGETS = [
  'x86_64-windows-gnu',
  'i686-windows-gnu',
  'x86_64-linux-gnu',
  'aarch64-linux-gnu',
  'x86_64-linux-musl',
  'x86_64-macos',
  'aarch64-macos',
];

export const TARGET_INFO = {
  'x86_64-windows-gnu': { os: 'windows', arch: 'x86_64', abi: 'gnu', exeSuffix: '.exe', desc: 'Windows x64 (MinGW-w64 GNU ABI)' },
  'i686-windows-gnu': { os: 'windows', arch: 'x86', abi: 'gnu', exeSuffix: '.exe', desc: 'Windows x86 (MinGW-w64 GNU ABI)' },
  'x86_64-linux-gnu': { os: 'linux', arch: 'x86_64', abi: 'gnu', exeSuffix: '', desc: 'Linux x64 (glibc)' },
  'aarch64-linux-gnu': { os: 'linux', arch: 'aarch64', abi: 'gnu', exeSuffix: '', desc: 'Linux arm64 (glibc)' },
  'x86_64-linux-musl': { os: 'linux', arch: 'x86_64', abi: 'musl', exeSuffix: '', desc: 'Linux x64 (musl;static-friendly)' },
  'x86_64-macos': { os: 'macos', arch: 'x86_64', abi: 'none', exeSuffix: '', desc: 'macOS x64 (needs SDK/clang or zig)' },
  'aarch64-macos': { os: 'macos', arch: 'aarch64', abi: 'none', exeSuffix: '', desc: 'macOS arm64 (needs SDK/clang or zig)' },
};

// 交叉 gcc/clang 前缀别名表(mingw-w64 惯例名)。
const GCC_ALIASES = {
  'x86_64-windows-gnu': ['x86_64-w64-mingw32'],
  'i686-windows-gnu': ['i686-w64-mingw32'],
};

// 已知便携位置(同 bin/ming.js 的 detectCCompiler;仅本机编译器候选)。
const PORTABLE_CC = [
  'C:/w64devkit/bin/gcc.exe',
  'C:/mingw64/bin/gcc.exe',
  'C:/msys64/mingw64/bin/gcc.exe',
  'C:/TDM-GCC-64/bin/gcc.exe',
];

export function targetList() {
  return SUPPORTED_TARGETS.slice();
}

export function isSupportedTarget(target) {
  return typeof target === 'string' && Object.prototype.hasOwnProperty.call(TARGET_INFO, target);
}

export function targetExeSuffix(target) {
  const info = TARGET_INFO[target];
  return info ? info.exeSuffix : '';
}

// 由 process.platform/arch 推导宿主 target;不支持的平台返回 null。
export function hostTargetFor(platform, arch) {
  if (platform === 'win32') {
    if (arch === 'x64') return 'x86_64-windows-gnu';
    if (arch === 'ia32') return 'i686-windows-gnu';
    return null;
  }
  if (platform === 'linux') {
    if (arch === 'x64') return 'x86_64-linux-gnu';
    if (arch === 'arm64') return 'aarch64-linux-gnu';
    return null;
  }
  if (platform === 'darwin') {
    if (arch === 'x64') return 'x86_64-macos';
    if (arch === 'arm64') return 'aarch64-macos';
    return null;
  }
  return null;
}

export function hostTarget() {
  return hostTargetFor(process.platform, process.arch);
}

function defaultProbe(cmd, args) {
  try {
    const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 15000 });
    return r.status === 0;
  } catch {
    return false;
  }
}

function envNonEmpty(env, key) {
  const v = env ? env[key] : undefined;
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

// 解析 target 对应的编译器。
// 返回 { ok:true, target, kind:'env'|'native'|'zig'|'cross-gcc'|'cross-clang', cc, args }
// 或 { ok:false, error }。
export function resolveCrossCC(target, { env = process.env, probe = defaultProbe, host = hostTarget() } = {}) {
  if (!isSupportedTarget(target)) {
    return { ok: false, error: `未知目标 "${target}"(可用: ${SUPPORTED_TARGETS.join(', ')})` };
  }

  // 1) MING_CROSS_CC:最高优先级,任意 target(含本机)强制使用;不探测。
  const crossCC = envNonEmpty(env, 'MING_CROSS_CC');
  if (crossCC) {
    const extra = envNonEmpty(env, 'MING_CROSS_CC_FLAGS');
    return {
      ok: true,
      target,
      kind: 'env',
      cc: crossCC,
      args: extra ? extra.split(/\s+/).filter(Boolean) : [],
    };
  }

  // 2) 同宿主目标:本机编译器(MING_CC 优先 → PATH gcc/clang/cc → 便携位置)。
  if (target === host) {
    const mingCC = envNonEmpty(env, 'MING_CC');
    const candidates = [];
    if (mingCC) candidates.push(mingCC);
    candidates.push('gcc', 'clang', 'cc');
    for (const p of PORTABLE_CC) if (fs.existsSync(p)) candidates.push(p);
    for (const c of candidates) {
      if (probe(c, ['--version'])) return { ok: true, target, kind: 'native', cc: c, args: [] };
    }
    return {
      ok: false,
      error: `没有可用于目标 ${target} 的本机 C 编译器(已尝试 ${mingCC ? 'MING_CC/' : ''}gcc/clang/cc/便携路径;host=${host})。Fix: 安装 gcc 或 clang,或设置 MING_CC=<编译器>;目标列表: ming cc --target-list`,
    };
  }

  // 3) 交叉目标:MING_CC 不用于非宿主目标(需显式 MING_CROSS_CC)。
  // 3a) zig cc(目标名直接传 triple;zig 接受这些 gnu/musl/macos triple)。
  if (probe('zig', ['version'])) {
    return { ok: true, target, kind: 'zig', cc: 'zig', args: ['cc', '-target', target] };
  }
  const triples = [target, ...(GCC_ALIASES[target] ?? [])];
  // 3b) <triple>-gcc(含 mingw 别名)
  for (const t of triples) {
    const cmd = `${t}-gcc`;
    if (probe(cmd, ['--version'])) return { ok: true, target, kind: 'cross-gcc', cc: cmd, args: [] };
  }
  // 3c) <triple>-clang(含 mingw 别名)
  for (const t of triples) {
    const cmd = `${t}-clang`;
    if (probe(cmd, ['--version'])) return { ok: true, target, kind: 'cross-clang', cc: cmd, args: [] };
  }
  const tried = [
    'MING_CROSS_CC',
    'zig',
    ...triples.map((t) => `${t}-gcc`),
    ...triples.map((t) => `${t}-clang`),
  ].join('/');
  return {
    ok: false,
    error: `没有可用于目标 ${target} 的交叉编译器(已尝试 ${tried};host=${host})。Fix: 安装 zig 或设置 MING_CROSS_CC=<编译器>;目标列表: ming cc --target-list`,
  };
}

// 构造编译器参数:resolved.args 前缀 + 既有 cc 旗标顺序(-O2 [--static] cfile -o out -lm [win: -lws2_32])。
export function compilerArgs(target, resolved, { cfile, out, staticLink = false } = {}) {
  const info = TARGET_INFO[target] || {};
  const prefix = Array.isArray(resolved?.args) ? resolved.args : [];
  return [
    ...prefix,
    '-O2',
    ...(staticLink ? ['-static'] : []),
    cfile,
    '-o',
    out,
    '-lm',
    ...(info.os === 'windows' ? ['-lws2_32'] : []),
  ];
}

// 人读目标列表(不探测工具链;host 标记 [本机])。
export function describeTargetList({ host = hostTarget() } = {}) {
  const lines = [];
  lines.push('Ming 支持的 C 交叉编译目标(ming cc --target <triple>):');
  for (const t of SUPPORTED_TARGETS) {
    const info = TARGET_INFO[t];
    const mark = t === host ? ' [本机]' : '';
    lines.push(`  ${t.padEnd(20)} ${info.os}/${info.arch}/${info.abi}  ${info.desc}${mark}`);
  }
  lines.push(`宿主目标(host): ${host ?? 'unknown(不在支持列表)'}`);
  lines.push('工具链选择: MING_CROSS_CC(最高优先,任意目标) → 同宿主: MING_CC/gcc/clang/cc/便携路径 → 交叉目标: zig cc → <triple>-gcc(含 mingw 别名) → <triple>-clang');
  lines.push('限制: 仅 C 后端;交叉目标产物通常不能在宿主直接运行(用 --no-run);macOS 目标需 SDK 或 zig;不自动下载工具链;--emit-c 只发射 C 源并忽略 --target');
  return lines.join('\n');
}
