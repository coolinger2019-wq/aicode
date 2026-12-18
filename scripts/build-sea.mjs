#!/usr/bin/env node
// scripts/build-sea.mjs — 把 Ming CLI 打成 Node SEA 单可执行文件(plan.md §27.3)。
//
// 流程:
//   1. 自写 ESM→CJS 打包器(scripts/esm-bundle.mjs)把 bin/ming.js + 递归相对
//      import 的全部 src/*.js 打成单入口 bundle.cjs;
//   2. 收集要内嵌的资源(assets):src/**/*.js、bin/ming.js、tools/**/*.ming、
//      package.json、examples/hello.ming —— 运行时按内容哈希解包到临时根目录
//      (见 docs/sea.md),使 tools/build/doctor(除 docs_check 外)/manifest 源码
//      指纹 / worker 源码载入 / repl 版本读取等继续按"仓库布局"工作;
//   3. `node --experimental-sea-config sea-config.json` 生成 blob;
//      Node ≥25.5 若支持内置 `--build-sea` 则优先用它(输出直接是 exe,免 postject);
//   4. Node 24 等旧版本:复制 node 可执行文件 + postject 注入 blob。
//      postject 是构建期可选工具,绝不进 package.json dependencies;解析顺序:
//        MING_POSTJECT 环境变量 → PATH 里的 postject → 仓库缓存
//        .ming-cache/sea-tools(node_modules/postject/dist/cli.js)→ 用 npm 临时装到该缓存;
//   5. 冒烟运行新 exe 的 `version`,通过后才原子替换目标产物(--out);
//      任何步骤失败都具名报错 exit 1,不留下半成品。
//
// 用法:
//   node scripts/build-sea.mjs [--out dist/sea/ming.exe]
//   node scripts/build-sea.mjs --bundle-only [--out <bundle.cjs>]   (仅打包,调试用)
//
// 退出码:0 成功;1 失败(错误信息带 [E_...] 码)。测试脚本遇到
// [E_NO_SEA_FLAG] / [E_NO_POSTJECT] / [E_NO_NODE] 时按环境不满足 SKIP。

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import * as crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bundle } from './esm-bundle.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const POSTJECT_VERSION = '1.0.0-alpha.6';
const SEA_FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const MIN_NODE = [20, 12, 0]; // node:sea.getAsset / isSea 的 API 门槛(20.12+)
const SEA_CONFIG_FLAG = '--experimental-sea-config';
const BUILD_SEA_FLAG = '--build-sea';
const pkg = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')); } catch { return {}; }
})();

class BuildError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function usage() {
  return [
    'Ming SEA 构建工具(plan.md §27.3)',
    '',
    '用法:',
    '  node scripts/build-sea.mjs [--out dist/sea/ming.exe]',
    '  node scripts/build-sea.mjs --bundle-only [--out <bundle.cjs>]',
    '',
    '选项:',
    '  --out <path>     输出路径(默认 win32: dist/sea/ming.exe;其他平台: dist/sea/ming)',
    '  --bundle-only    只生成 CJS 单文件 bundle(不生成 blob/不注入;可用 node 直接运行)',
    '  --no-code-cache  关闭 SEA useCodeCache(默认尝试开启;开启时构建会冒烟验证 version 与 --host 动态 import,失败自动回退)',
    '  --code-cache     强制开启 useCodeCache(不做自动回退;Node 文档注明 useCodeCache 会禁用主脚本里的 import(),本机 v24.11 实测 --host 仍可用)',
    '  -h, --help       显示本帮助',
    '',
    '构建依赖:',
    '  * Node.js ≥20.12(本机验证 v24.11.0);Node ≥25.5 用内置 --build-sea,旧版用 postject。',
    '  * postject 不在 package.json 依赖里:优先 MING_POSTJECT 环境变量 → PATH →',
    '    .ming-cache/sea-tools 缓存 → 自动 npm 安装到该缓存。',
    '  * 环境变量 MING_POSTJECT 可指向 postject 可执行文件或其 dist/cli.js。',
    '',
  ].join('\n');
}

function parseArgs(argv) {
  const opts = { out: null, bundleOnly: false, help: false, codeCache: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') { opts.help = true; continue; }
    if (a === '--bundle-only') { opts.bundleOnly = true; continue; }
    if (a === '--code-cache') { opts.codeCache = true; continue; }
    if (a === '--no-code-cache') { opts.codeCache = false; continue; }
    if (a === '--out') {
      const v = argv[++i];
      if (!v || v.startsWith('--')) throw new BuildError('E_ARGS', '--out 需要一个路径');
      opts.out = v;
      continue;
    }
    if (a.startsWith('--out=')) { opts.out = a.slice('--out='.length); continue; }
    throw new BuildError('E_ARGS', `不认识的参数 "${a}"(见 --help)`);
  }
  return opts;
}

function defaultOut(bundleOnly) {
  if (bundleOnly) return path.join(ROOT, '.ming-cache', 'sea', 'ming.bundle.cjs');
  const name = process.platform === 'win32' ? 'ming.exe' : 'ming';
  return path.join(ROOT, 'dist', 'sea', name);
}

function defaultOutDisplay() {
  return process.platform === 'win32' ? 'dist/sea/ming.exe' : 'dist/sea/ming';
}

function fmtBytes(n) {
  if (!Number.isFinite(n)) return String(n);
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

function run(cmd, args, { cwd = ROOT, timeout = 120000, env = process.env } = {}) {
  const r = spawnSync(cmd, args, { cwd, timeout, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw r.error;
  return r;
}

function nodeHelpText() {
  const r = run(process.execPath, ['--help'], { timeout: 30000 });
  return String(r.stdout ?? '') + '\n' + String(r.stderr ?? '');
}

function checkNodeSupport() {
  const cur = process.versions.node.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const a = cur[i] ?? 0, b = MIN_NODE[i] ?? 0;
    if (a > b) break;
    if (a < b) throw new BuildError('E_NO_NODE', `SEA 构建需要 Node.js ≥${MIN_NODE.join('.')}(当前 v${process.versions.node})`);
  }
  const help = nodeHelpText();
  const hasBuildSea = new RegExp(`(^|\\s)${BUILD_SEA_FLAG}([=\\s]|$)`).test(help);
  const hasSeaConfig = help.includes(SEA_CONFIG_FLAG);
  if (!hasBuildSea && !hasSeaConfig) {
    throw new BuildError('E_NO_SEA_FLAG', `当前 Node v${process.versions.node} 的 --help 里没有 ${SEA_CONFIG_FLAG} 或 ${BUILD_SEA_FLAG};无法构建 SEA`);
  }
  return { hasBuildSea, hasSeaConfig };
}

// 收集内嵌资源。注意:刻意不内嵌 tests/docs_check.mjs(它依赖完整文档树;
// 不内嵌时 doctor 会把 docs_check 标为 warn 跳过,而不是 fail,见 docs/sea.md)。
function collectAssets() {
  const keys = [];
  const walk = (relDir, ext) => {
    const absDir = path.join(ROOT, relDir);
    if (!fs.existsSync(absDir)) return;
    const entries = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      const rel = relDir + '/' + e.name;
      if (e.isDirectory()) walk(rel, ext);
      else if (e.isFile() && e.name.endsWith(ext)) keys.push(rel);
    }
  };
  walk('src', '.js');
  walk('tools', '.ming');
  for (const rel of ['bin/ming.js', 'package.json', 'examples/hello.ming']) {
    if (fs.existsSync(path.join(ROOT, rel))) keys.push(rel);
  }
  const uniq = [...new Set(keys)].sort();
  const hash = crypto.createHash('sha256');
  hash.update('ming-sea-assets-v1\n');
  let bytes = 0;
  for (const k of uniq) {
    const buf = fs.readFileSync(path.join(ROOT, ...k.split('/')));
    bytes += buf.length;
    hash.update(k + '\0');
    hash.update(crypto.createHash('sha256').update(buf).digest('hex'));
    hash.update('\n');
  }
  return { keys: uniq, hash: hash.digest('hex').slice(0, 16), bytes };
}

function locateOnPath(names) {
  const pathEnv = process.env.PATH || process.env.Path || '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  for (const d of dirs) {
    for (const n of names) {
      const p = path.join(d, n);
      try { if (fs.existsSync(p) && fs.statSync(p).isFile()) return p; } catch { /* ignore */ }
    }
  }
  return null;
}

function npmInstallPostject() {
  const toolsDir = path.join(ROOT, '.ming-cache', 'sea-tools');
  fs.mkdirSync(toolsDir, { recursive: true });
  const args = ['install', '--no-save', '--no-audit', '--no-fund', '--prefix', toolsDir, `postject@${POSTJECT_VERSION}`];
  let r;
  const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (fs.existsSync(npmCli)) {
    r = run(process.execPath, [npmCli, ...args], { timeout: 180000 });
  } else {
    r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, {
      cwd: ROOT, timeout: 180000, encoding: 'utf8', shell: process.platform === 'win32',
      maxBuffer: 16 * 1024 * 1024,
    });
    if (r.error) r = { ...r, status: r.status ?? 1, stderr: String(r.stderr ?? '') + (r.error.message || '') };
  }
  return { toolsDir, ok: r.status === 0, tail: `${r.stdout ?? ''}\n${r.stderr ?? ''}`.trim().split(/\r?\n/).slice(-6).join(' | ') };
}

// 返回 {kind:'js'|'exe', path}。
function findPostject(log) {
  const env = process.env.MING_POSTJECT;
  if (env) {
    const p = path.resolve(env);
    if (!fs.existsSync(p)) {
      throw new BuildError('E_NO_POSTJECT', `MING_POSTJECT 指向的路径不存在: ${p}`);
    }
    return { kind: /\.(c?js|mjs)$/i.test(p) ? 'js' : 'exe', path: p };
  }
  const cached = path.join(ROOT, '.ming-cache', 'sea-tools', 'node_modules', 'postject', 'dist', 'cli.js');
  if (fs.existsSync(cached)) return { kind: 'js', path: cached };
  const names = process.platform === 'win32' ? ['postject.exe', 'postject.cmd', 'postject'] : ['postject'];
  const onPath = locateOnPath(names);
  if (onPath) return { kind: /\.(c?js|mjs)$/i.test(onPath) ? 'js' : 'exe', path: onPath };
  log('未找到 postject(MING_POSTJECT/PATH/缓存均无);尝试用 npm 装到 .ming-cache/sea-tools …');
  const inst = npmInstallPostject();
  if (inst.ok && fs.existsSync(cached)) return { kind: 'js', path: cached };
  throw new BuildError('E_NO_POSTJECT',
    `需要构建期工具 postject@${POSTJECT_VERSION},但自动安装失败(${inst.tail || '无输出'})。` +
    `请任选其一后重试: npm i -g postject@${POSTJECT_VERSION};` +
    ` npm install --no-save --prefix .ming-cache/sea-tools postject@${POSTJECT_VERSION};` +
    ` 或设置 MING_POSTJECT=<postject 可执行文件或 dist/cli.js 的路径>。` +
    `(postject 不是运行时依赖,不在 package.json 中;Node ≥25.5 可用内置 --build-sea 免去它。)`);
}

function runPostject(pj, args) {
  let r;
  if (pj.kind === 'js') {
    r = run(process.execPath, [pj.path, ...args], { timeout: 240000 });
  } else if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(pj.path)) {
    // .cmd 批处理只能经 shell 启动。
    const q = (s) => (/[\s"&|<>^()]/.test(s) ? '"' + String(s).replace(/"/g, '""') + '"' : s);
    r = spawnSync(`${q(pj.path)} ${args.map(q).join(' ')}`, { cwd: ROOT, timeout: 240000, encoding: 'utf8', shell: true, maxBuffer: 64 * 1024 * 1024 });
  } else {
    r = run(pj.path, args, { timeout: 240000 });
  }
  return r;
}

function smokeVersion(exe, cwd) {
  let r;
  try {
    r = spawnSync(exe, ['version'], { cwd, encoding: 'utf8', timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
  } catch (e) {
    throw new BuildError('E_VERIFY', `冒烟运行失败: ${e?.message ?? e}`);
  }
  if (r.error) throw new BuildError('E_VERIFY', `冒烟运行失败: ${r.error.message ?? r.error}`);
  const out = String(r.stdout ?? '').trim();
  if (r.status !== 0 || !/^Ming v\d+\.\d+\.\d+/.test(out)) {
    throw new BuildError('E_VERIFY', `新产物 \`version\` 冒烟测试未通过(exit ${r.status});stdout=${JSON.stringify(out.slice(0, 200))}; stderr=${JSON.stringify(String(r.stderr ?? '').slice(0, 400))}`);
  }
  return out;
}

function atomicInstall(srcFile, outAbs) {
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  const staged = outAbs + '.tmp-' + process.pid;
  try {
    fs.copyFileSync(srcFile, staged);
    try {
      fs.renameSync(staged, outAbs);
    } catch {
      // Windows 上目标已存在时 rename 可能失败:显式删旧再改名(失败仍保留旧产物由调用方处理)。
      try { fs.rmSync(outAbs, { force: true }); } catch { /* ignore */ }
      fs.renameSync(staged, outAbs);
    }
  } catch (e) {
    try { fs.rmSync(staged, { force: true }); } catch { /* ignore */ }
    throw new BuildError('E_INSTALL', `无法写入输出文件 ${outAbs}: ${e?.message ?? e}`);
  }
}

// 冒烟:验证 SEA 主脚本里的原生 import()(run --host)仍可用。
// useCodeCache 的官方文档注明 import() 不可用,但本机 Node v24.11 实测可用;
// 因此开启 code cache 时多跑这一项,失败就自动回退到 useCodeCache=false。
function smokeHostImport(exe, dir) {
  const hd = path.join(dir, 'host-smoke');
  fs.mkdirSync(hd, { recursive: true });
  fs.writeFileSync(path.join(hd, 'host.mjs'), 'export default { tick: (args) => Number(args[0]) * 10 };\n');
  fs.writeFileSync(path.join(hd, 'prog.ming'), [
    'host fn tick(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await tick(2);',
    '    print(str(a));',
    '    return 0;',
    '}',
    '',
  ].join('\n'));
  const r = spawnSync(exe, ['run', 'prog.ming', '--host', 'host.mjs'], { cwd: hd, encoding: 'utf8', timeout: 60000, maxBuffer: 16 * 1024 * 1024 });
  if (r.error) return { ok: false, detail: r.error.message ?? String(r.error) };
  const ok = r.status === 0 && String(r.stdout).trim() === '20';
  return { ok, detail: `exit ${r.status} stdout=${JSON.stringify(String(r.stdout ?? '').trim())} stderr=${JSON.stringify(String(r.stderr ?? '').trim().slice(0, 240))}` };
}

function main(argv) {
  const opts = parseArgs(argv);
  if (opts.help) { process.stdout.write(usage()); return 0; }
  const outAbs = path.resolve(process.cwd(), opts.out || defaultOut(opts.bundleOnly));
  const log = (msg) => process.stdout.write(`[build-sea] ${msg}\n`);
  const tStart = Date.now();

  if (opts.bundleOnly) {
    const assets = collectAssets();
    const t0 = Date.now();
    const b = bundle({ root: ROOT, entry: 'bin/ming.js', assetKeys: assets.keys, assetHash: assets.hash });
    fs.mkdirSync(path.dirname(outAbs), { recursive: true });
    fs.writeFileSync(outAbs, b.code);
    log(`bundle: ${b.moduleIds.length} 个模块, ${fmtBytes(b.bytes)} (${Date.now() - t0} ms) → ${outAbs}`);
    log(`内嵌资源键 ${assets.keys.length} 个 (${fmtBytes(assets.bytes)}, hash ${assets.hash}) — 仅 SEA 运行时解包;直接用 node 运行时根为仓库根`);
    log('--bundle-only:跳过 blob 与注入。');
    return 0;
  }

  log(`Node ${process.version} · ${process.platform}-${process.arch} · Ming v${pkg.version ?? '?'} · 目标 ${outAbs}`);
  const support = checkNodeSupport();
  const useBuiltin = support.hasBuildSea;
  log(`SEA 路径: ${useBuiltin ? '内置 --build-sea(Node ≥25.5)' : `--experimental-sea-config${support.hasSeaConfig ? '' : '(缺失!)'} + postject`}`);

  // 1) 打包
  const assets = collectAssets();
  const t0 = Date.now();
  let b;
  try {
    b = bundle({ root: ROOT, entry: 'bin/ming.js', assetKeys: assets.keys, assetHash: assets.hash });
  } catch (e) {
    throw new BuildError('E_BUNDLE', e?.message ?? String(e));
  }
  log(`打包: ${b.moduleIds.length} 个模块 → ${fmtBytes(b.bytes)} (${Date.now() - t0} ms);内嵌资源 ${assets.keys.length} 个 ${fmtBytes(assets.bytes)} (hash ${assets.hash})`);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-sea-build-'));
  try {
    const bundlePath = path.join(tmpDir, 'bundle.cjs');
    fs.writeFileSync(bundlePath, b.code);
    const assetsMap = {};
    for (const k of assets.keys) assetsMap[k] = path.join(ROOT, ...k.split('/'));
    let nodeExeSize = 0;
    try { nodeExeSize = fs.statSync(process.execPath).size; } catch { /* ignore */ }
    let pj = null;

    // 生成/注入一个候选 exe。useCodeCache 作为配置字段传给 SEA blob。
    const makeExe = (tag, useCodeCache) => {
      const cfgPath = path.join(tmpDir, `sea-config-${tag}.json`);
      if (useBuiltin) {
        // Node ≥25.5: 配置里的 output 直接是最终可执行文件;不需要 postject。
        const out = path.join(tmpDir, `ming-sea-${tag}${process.platform === 'win32' ? '.exe' : ''}`);
        const cfg = { main: bundlePath, output: out, disableExperimentalSEAWarning: true, assets: assetsMap };
        if (useCodeCache) cfg.useCodeCache = true;
        fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');
        const t1 = Date.now();
        const r = run(process.execPath, [BUILD_SEA_FLAG, cfgPath], { timeout: 300000 });
        if (r.status !== 0 || !fs.existsSync(out)) {
          throw new BuildError('E_BUILD_SEA', `node ${BUILD_SEA_FLAG} 失败(exit ${r.status}): ${String(r.stderr ?? '').trim().split(/\r?\n/).slice(-6).join(' | ') || String(r.stdout ?? '').trim().slice(-400)}`);
        }
        log(`--build-sea (${tag}): ${fmtBytes(fs.statSync(out).size)} (${Date.now() - t1} ms)`);
        return out;
      }
      if (!support.hasSeaConfig) {
        throw new BuildError('E_NO_SEA_FLAG', `当前 Node v${process.versions.node} 既无 ${BUILD_SEA_FLAG} 也无 ${SEA_CONFIG_FLAG}`);
      }
      const blobPath = path.join(tmpDir, `sea-prep-${tag}.blob`);
      const cfg = { main: bundlePath, output: blobPath, disableExperimentalSEAWarning: true, assets: assetsMap };
      if (useCodeCache) cfg.useCodeCache = true;
      fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');
      const t1 = Date.now();
      const r = run(process.execPath, [`${SEA_CONFIG_FLAG}=${cfgPath}`], { timeout: 180000 });
      if (r.status !== 0 || !fs.existsSync(blobPath) || fs.statSync(blobPath).size === 0) {
        throw new BuildError('E_BLOB', `生成 SEA blob 失败(exit ${r.status}): ${String(r.stderr ?? '').trim().split(/\r?\n/).slice(-6).join(' | ') || String(r.stdout ?? '').trim().slice(-400)}`);
      }
      log(`blob (${tag}, useCodeCache=${useCodeCache}): ${fmtBytes(fs.statSync(blobPath).size)} (${Date.now() - t1} ms)`);
      if (!pj) pj = findPostject(log);
      const out = path.join(tmpDir, `ming-sea-${tag}${process.platform === 'win32' ? '.exe' : ''}`);
      fs.copyFileSync(process.execPath, out);
      const args = [out, 'NODE_SEA_BLOB', blobPath, '--sentinel-fuse', SEA_FUSE];
      if (process.platform === 'darwin') args.push('--macho-segment-name', 'NODE_SEA');
      const t2 = Date.now();
      log(`postject: ${pj.path} → 注入(可能需数秒)…`);
      const pr = runPostject(pj, args);
      if (pr.status !== 0) {
        throw new BuildError('E_INJECT', `postject 注入失败(exit ${pr.status}): ${(`${pr.stderr ?? ''}\n${pr.stdout ?? ''}`).trim().split(/\r?\n/).slice(-6).join(' | ')}`);
      }
      log(`注入完成 (${Date.now() - t2} ms)${pr.stderr && /signature/i.test(String(pr.stderr)) ? ';Windows 签名失效警告属预期(postject 改写 PE 后未重签,不影响本机运行)' : ''}`);
      return out;
    };

    // code cache 默认自动尝试(true);显式 --no-code-cache 则只跑 false;--code-cache 强制 true。
    // 只有"可能由 code cache 引起"的失败才回退重试(postject 缺失/参数错等重试无意义)。
    const retryable = new Set(['E_BLOB', 'E_BUILD_SEA', 'E_VERIFY', 'E_VERIFY_HOST']);
    const attempts = opts.codeCache === null ? [true, false] : [opts.codeCache];
    let tempExe = null;
    let usedCodeCache = false;
    let smoke = '';
    for (let ai = 0; ai < attempts.length; ai++) {
      const cc = attempts[ai];
      const tag = cc ? 'cc' : 'nocc';
      try {
        tempExe = makeExe(tag, cc);
        // 冒烟:version + --host 动态 import(证明原生 import() 在本机该 Node 上可用)。
        smoke = smokeVersion(tempExe, tmpDir);
        const hostSmoke = smokeHostImport(tempExe, tmpDir);
        if (!hostSmoke.ok) {
          throw new BuildError('E_VERIFY_HOST', `--host 动态 import 冒烟测试未通过: ${hostSmoke.detail}`);
        }
        usedCodeCache = cc;
        log(`冒烟测试: ${smoke};--host 动态 import: OK`);
        if (!smoke.includes(`v${pkg.version}`) && pkg.version) log(`提示: exe 版本 ${smoke} 与 package.json v${pkg.version} 不同(源码漂移?)`);
        break;
      } catch (e) {
        if (ai < attempts.length - 1 && e instanceof BuildError && retryable.has(e.code)) {
          log(`useCodeCache=${cc} 的构建/冒烟失败 [${e.code}]: ${String(e.message).slice(0, 240)};自动回退到 useCodeCache=false 重试…`);
          tempExe = null;
          continue;
        }
        throw e;
      }
    }
    if (!tempExe) throw new BuildError('E_INTERNAL', '没有生成候选 exe');

    // 3) 安装最终产物(先复制到同目录临时名再 rename,失败不留半成品)。
    atomicInstall(tempExe, outAbs);
    const finalSize = fs.statSync(outAbs).size;
    const delta = nodeExeSize ? finalSize - nodeExeSize : 0;
    log(`完成: ${outAbs} (${fmtBytes(finalSize)};node 可执行文件 ${fmtBytes(nodeExeSize)}${delta ? `, ${delta >= 0 ? '+' : ''}${fmtBytes(Math.abs(delta))}` : ''};useCodeCache=${usedCodeCache}) · 总耗时 ${((Date.now() - tStart) / 1000).toFixed(1)} s`);
    return 0;
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* 尽力清理 */ }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    if (e instanceof BuildError) {
      process.stderr.write(`[build-sea] 失败 [${e.code}]: ${e.message}\n`);
    } else {
      process.stderr.write(`[build-sea] 失败 [E_INTERNAL]: ${e?.stack ?? e}\n`);
    }
    process.exitCode = 1;
  }
}
