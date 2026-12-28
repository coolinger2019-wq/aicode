#!/usr/bin/env node
// scripts/build-playground.mjs — P3-A 静态 playground 生成器(基于 `--target web` 预编译示例)。
//
// 用法:node scripts/build-playground.mjs [--out <目录>] [--title <文本>] [--json] [--help]
// 默认输出 <repo>/dist/playground/(.gitignore 已忽略);自包含离线静态目录,无服务器/无网络/无 CDN。
// 复用 src/webtarget.js 的 renderWebTarget(与 `ming build --target web` 同一资格/发射/运行时),
// 每个策划示例落盘 4 个 web 目标产物 + source.ming,顶层 index.html 为示例目录(源码 + iframe 预览)。
// 重要边界:只预编译固定示例集(纯 wasm-eligible 函数);不是浏览器内 Ming 编译器,不运行任意代码。
// 确定性:无时间戳/随机/机器绝对路径;示例顺序固定;同一输入两次生成逐字节相同。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Checker } from '../src/checker.js';
import { compile } from '../src/compiler.js';
import { renderWebTarget, WEB_TARGET_VERSION } from '../src/webtarget.js';
import { SEVERITY } from '../src/diag.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const PLAYGROUND_GENERATOR = 'ming-playground';
export const PLAYGROUND_VERSION = 1;
export const PLAYGROUND_DEFAULT_TITLE = 'Ming Playground · 静态示例集';
export const PLAYGROUND_DEFAULT_OUT = path.join(ROOT, 'dist', 'playground');

// 策划示例清单(顺序即页面/导航/确定性输出顺序)。全部为 wasm-eligible 纯函数 + main with io 演示。
export const PLAYGROUND_EXAMPLES = [
  {
    slug: 'fib',
    file: 'examples/web_fib.ming',
    title: '斐波那契与整数',
    description: '递归 fib、欧几里得 gcd、f64 加法与字符串拼接。',
  },
  {
    slug: 'strings',
    file: 'examples/web_strings.ming',
    title: '字符串与插值',
    description: '字符串拼接、Unicode 文本、i64 / f64 插值转字符串。',
  },
  {
    slug: 'math',
    file: 'examples/web_math.ming',
    title: '数值与 std.math',
    description: '整数循环求和、square，以及 std.math.hypot / pi / min / max。',
  },
  {
    slug: 'containers',
    file: 'examples/web_containers.ming',
    title: 'Vec 与 Map 形参',
    description: 'Vec[i64] / Vec[str] / Map[str, i64] 形参的索引读取。',
  },
];

export class PlaygroundError extends Error {
  constructor(message, code = 'MING_PLAYGROUND_E') {
    super(message);
    this.name = 'PlaygroundError';
    this.code = code;
  }
}

function escHtml(s) {
  return String(s).replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      default: return '&#39;';
    }
  });
}

const PLAYGROUND_STYLE = `
:root {
  color-scheme: light dark;
  --bg: #f6f7f9;
  --panel: #ffffff;
  --ink: #16181d;
  --muted: #5d6470;
  --line: #dfe3e9;
  --accent: #2f6fdf;
  --code-bg: #eef1f5;
  --radius: 12px;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0f1115;
    --panel: #171a21;
    --ink: #e8ebf0;
    --muted: #9aa3b2;
    --line: #2a303b;
    --accent: #6aa2ff;
    --code-bg: #202531;
  }
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  background: var(--bg);
  color: var(--ink);
  font-family: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  line-height: 1.55;
}
.wrap { max-width: 1180px; margin: 0 auto; padding: 28px 18px 48px; }
.kicker { margin: 0 0 6px; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
h1 { margin: 0 0 8px; font-size: clamp(24px, 4vw, 36px); line-height: 1.2; word-break: break-word; }
h2 { margin: 0 0 6px; font-size: 21px; line-height: 1.25; }
h3 { margin: 0 0 8px; font-size: 15px; color: var(--muted); font-weight: 650; }
.lede { margin: 0; color: var(--muted); max-width: 86ch; }
code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace; background: var(--code-bg); padding: .08em .35em; border-radius: 5px; font-size: .92em; }
a { color: var(--accent); }
a:focus-visible, pre:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.example-nav { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 14px 18px; margin: 20px 0 22px; }
.example-nav ol { margin: 0; padding-left: 22px; }
.example-nav li { margin: 4px 0; }
.example-nav .file { color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 13px; margin-left: 6px; }
.example { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 18px; margin: 0 0 20px; scroll-margin-top: 12px; }
.example-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px; }
.example .meta { margin: 0; color: var(--muted); font-size: 13px; }
.example .desc { margin: 8px 0 14px; color: var(--muted); }
.example-grid { display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr); align-items: start; }
@media (max-width: 860px) { .example-grid { grid-template-columns: minmax(0, 1fr); } }
.source-panel pre { margin: 0; padding: 12px; background: var(--code-bg); border: 1px solid var(--line); border-radius: 8px; overflow: auto; max-height: 420px; font-size: 13px; line-height: 1.5; }
.source-panel pre code { background: transparent; padding: 0; font-size: inherit; }
.demo-panel iframe { display: block; width: 100%; height: 760px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); }
.demo-panel .hint { margin: 0 0 8px; color: var(--muted); font-size: 13px; }
.demo-panel .hint:last-child { margin: 8px 0 0; }
.foot { margin-top: 26px; color: var(--muted); font-size: 12px; border-top: 1px solid var(--line); padding-top: 12px; }
.foot p { margin: 4px 0; }
`;

function renderIndexHtml({ title, examples, mingVersion }) {
  const navItems = examples.map((ex) =>
    `    <li><a href="#${ex.slug}"><strong>${escHtml(ex.title)}</strong> <span class="file">${escHtml(ex.file)}</span></a></li>`
  ).join('\n');
  const sections = examples.map((ex) => {
    const wasmFns = ex.manifest.functions.filter((f) => f.wasm).length;
    const totalFns = ex.manifest.functions.length;
    return `  <section class="example" id="${ex.slug}" aria-labelledby="${ex.slug}-title">
    <div class="example-head">
      <h2 id="${ex.slug}-title">${escHtml(ex.title)}</h2>
      <p class="meta"><code>${escHtml(ex.file)}</code> · wasm 函数 ${wasmFns} / 共 ${totalFns} · <a href="./${ex.slug}/index.html">独立页面</a></p>
    </div>
    <p class="desc">${escHtml(ex.description)}</p>
    <div class="example-grid">
      <div class="source-panel">
        <h3>源码</h3>
        <pre tabindex="0"><code>${escHtml(ex.source)}</code></pre>
      </div>
      <div class="demo-panel">
        <h3>运行与输出</h3>
        <p class="hint">下方是「${escHtml(ex.slug)}」预编译页面:点击「调用」按钮执行函数,结果显示在「结果」区;参数可修改后重新调用。</p>
        <iframe src="./${ex.slug}/index.html" title="${escHtml(ex.slug + ' — ' + ex.title + ' 交互运行')}"></iframe>
        <p class="hint"><a href="./${ex.slug}/index.html">在新页面打开这个示例</a></p>
      </div>
    </div>
  </section>`;
  }).join('\n');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="ming-playground" content="${PLAYGROUND_VERSION}">
<meta name="ming-web-target" content="${WEB_TARGET_VERSION}">
<title>${escHtml(title)}</title>
<style>${PLAYGROUND_STYLE}</style>
</head>
<body>
<div class="wrap">
<header>
  <p class="kicker">Ming Playground · 静态预编译示例 · 离线自包含</p>
  <h1>${escHtml(title)}</h1>
  <p class="lede">本页由 <code>node scripts/build-playground.mjs</code> 生成:每个示例都是纯 wasm-eligible Ming 函数经 <code>ming build --target web</code>(<code>src/webtarget.js</code>)预编译的静态页面,源码可见、在浏览器内直接调用并显示结果。无服务器、无网络请求、无 CDN、无外部字体;这是<b>静态预编译示例集</b>,不是浏览器内编译器,不能运行任意 Ming 代码。</p>
</header>
<nav class="example-nav" aria-label="示例选择">
  <h2>示例选择</h2>
  <ol>
${navItems}
  </ol>
</nav>
<main>
${sections}
</main>
<footer class="foot">
  <p>Ming ${escHtml(mingVersion)} · 生成器 <code>scripts/build-playground.mjs</code>(schema <code>${PLAYGROUND_GENERATOR}/${PLAYGROUND_VERSION}</code>) · 共 ${examples.length} 个预编译示例 · 确定性输出(无时间戳/随机)。</p>
  <p>限制:仅策划好的纯函数示例(wasm-eligible 子集);不支持闭包/泛型/io/fs/net 等;不含托管/部署;未做真实浏览器自动化验证(以 Node 运行时测试 + 静态 HTML/脚本检查验证)。</p>
</footer>
</div>
</body>
</html>
`;
}

// 纯函数:读取/检查/编译/渲染全部示例,不写盘。无 eligible 或 wasm 编译失败 → PlaygroundError。
export function renderPlayground({ rootDir = ROOT, title = PLAYGROUND_DEFAULT_TITLE, examples = PLAYGROUND_EXAMPLES } = {}) {
  if (typeof title !== 'string' || title.length === 0) {
    throw new PlaygroundError('playground 标题必须是非空字符串', 'MING_PLAYGROUND_E_TITLE');
  }
  if (!Array.isArray(examples) || examples.length === 0) {
    throw new PlaygroundError('playground 示例清单为空', 'MING_PLAYGROUND_E_SOURCE');
  }
  const seen = new Set();
  const rendered = [];
  for (const ex of examples) {
    if (!ex || typeof ex.slug !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(ex.slug)) {
      throw new PlaygroundError(`非法示例 slug:${JSON.stringify(ex && ex.slug)}`, 'MING_PLAYGROUND_E_SOURCE');
    }
    if (seen.has(ex.slug)) throw new PlaygroundError(`重复示例 slug:${ex.slug}`, 'MING_PLAYGROUND_E_SOURCE');
    seen.add(ex.slug);
    if (typeof ex.file !== 'string' || ex.file.length === 0 || path.isAbsolute(ex.file) || ex.file.split(/[\\/]/).includes('..')) {
      throw new PlaygroundError(`示例源码路径必须是仓库内相对路径:${JSON.stringify(ex.file)}`, 'MING_PLAYGROUND_E_SOURCE');
    }
    const absSrc = path.join(rootDir, ex.file);
    let source;
    try {
      source = fs.readFileSync(absSrc, 'utf8');
    } catch (e) {
      throw new PlaygroundError(`示例源码不可读:${ex.file}: ${e?.message ?? e}`, 'MING_PLAYGROUND_E_SOURCE');
    }
    let check;
    try {
      check = new Checker(ex.file, () => source).run();
    } catch (e) {
      throw new PlaygroundError(`示例检查异常:${ex.file}: ${e?.message ?? e}`, 'MING_PLAYGROUND_E_CHECK');
    }
    const errors = (check.diags || []).filter((d) => d && d.severity === SEVERITY.ERROR);
    if (errors.length > 0) {
      const first = errors[0];
      throw new PlaygroundError(`示例 ${ex.file} 有类型/语法错误:${first.code ?? '?'} ${first.message ?? ''}`.trim(), 'MING_PLAYGROUND_E_CHECK');
    }
    let compiled;
    try {
      compiled = compile(check);
    } catch (e) {
      throw new PlaygroundError(`示例编译失败:${ex.file}: ${e?.message ?? e}`, 'MING_PLAYGROUND_E_CHECK');
    }
    let web;
    try {
      web = renderWebTarget({ check, compiled, title: ex.title });
    } catch (e) {
      throw new PlaygroundError(`示例 ${ex.file} web 目标生成失败:${e?.message ?? e}`, 'MING_PLAYGROUND_E_WEB');
    }
    const wasmFns = web.manifest.functions.filter((f) => f.wasm);
    if (wasmFns.length === 0) {
      throw new PlaygroundError(`示例 ${ex.file} 没有 wasm-eligible 函数`, 'MING_PLAYGROUND_E_WEB');
    }
    rendered.push({
      slug: ex.slug,
      file: ex.file,
      title: String(ex.title),
      description: String(ex.description ?? ''),
      source,
      web,
      manifest: web.manifest,
      wasmFunctions: wasmFns.length,
      totalFunctions: web.manifest.functions.length,
    });
  }
  const mingVersion = rendered[0].manifest.ming;
  const manifest = {
    generator: PLAYGROUND_GENERATOR,
    version: PLAYGROUND_VERSION,
    target: 'web',
    title,
    ming: mingVersion,
    examples: rendered.map((ex) => ({
      slug: ex.slug,
      file: ex.file,
      title: ex.title,
      description: ex.description,
      wasmFunctions: ex.wasmFunctions,
      totalFunctions: ex.totalFunctions,
    })),
  };
  const indexHtml = renderIndexHtml({ title, examples: rendered, mingVersion });
  const manifestJson = JSON.stringify(manifest, null, 2) + '\n';
  const files = [
    { rel: 'index.html', data: indexHtml, enc: 'utf8' },
    { rel: 'playground.json', data: manifestJson, enc: 'utf8' },
  ];
  for (const ex of rendered) {
    files.push(
      { rel: `${ex.slug}/index.html`, data: ex.web.html, enc: 'utf8' },
      { rel: `${ex.slug}/ming-web.js`, data: ex.web.glue, enc: 'utf8' },
      { rel: `${ex.slug}/program.json`, data: ex.web.programJson, enc: 'utf8' },
      { rel: `${ex.slug}/app.wasm`, data: ex.web.wasm, enc: undefined },
      { rel: `${ex.slug}/source.ming`, data: ex.source, enc: 'utf8' },
    );
  }
  return { manifest, files, examples: rendered };
}

function checkOwnedOutDir(absOut) {
  if (fs.existsSync(absOut) && !fs.statSync(absOut).isDirectory()) {
    throw new PlaygroundError(`playground: 输出路径已存在且不是目录:${absOut}(请用 --out 指向目录)`, 'MING_PLAYGROUND_E_OUTDIR');
  }
  if (!fs.existsSync(absOut)) return { exists: false, owned: false };
  const entries = fs.readdirSync(absOut);
  if (entries.length === 0) return { exists: true, owned: false };
  let owned = false;
  try {
    const prev = JSON.parse(fs.readFileSync(path.join(absOut, 'playground.json'), 'utf8'));
    owned = prev && prev.generator === PLAYGROUND_GENERATOR && prev.version === PLAYGROUND_VERSION;
  } catch { owned = false; }
  if (!owned) {
    throw new PlaygroundError(`playground: 输出目录非空且不是 playground 生成器产物:${absOut}(拒绝覆盖用户文件;请换 --out 目录或先清空)`, 'MING_PLAYGROUND_E_OUTDIR');
  }
  return { exists: true, owned: true };
}

// 落盘:先完整渲染全部示例再写盘;拒绝覆盖非 playground 产物;重建本工具产物目录会清理旧内容。
export function buildPlayground({ outDir, title = PLAYGROUND_DEFAULT_TITLE, rootDir = ROOT } = {}) {
  if (!outDir || typeof outDir !== 'string') {
    throw new PlaygroundError('playground: 缺少输出目录 outDir', 'MING_PLAYGROUND_E_OUTDIR');
  }
  const absOut = path.resolve(outDir);
  const state = checkOwnedOutDir(absOut);
  const rendered = renderPlayground({ rootDir, title });
  try {
    if (state.owned) fs.rmSync(absOut, { recursive: true, force: true });
    fs.mkdirSync(absOut, { recursive: true });
    for (const f of rendered.files) {
      const p = path.join(absOut, ...f.rel.split('/'));
      fs.mkdirSync(path.dirname(p), { recursive: true });
      if (f.enc) fs.writeFileSync(p, f.data, f.enc);
      else fs.writeFileSync(p, f.data);
    }
  } catch (e) {
    if (e instanceof PlaygroundError) throw e;
    throw new PlaygroundError(`playground: 无法写入输出目录 ${absOut}: ${e?.message ?? e}`, 'MING_PLAYGROUND_E_OUTDIR');
  }
  return {
    outDir: absOut,
    manifest: rendered.manifest,
    files: rendered.files.map((f) => f.rel),
  };
}

const HELP = `build-playground — Ming 静态 playground 生成器(P3-A)

用法:
  node scripts/build-playground.mjs [--out <目录>] [--title <文本>] [--json] [--help]

选项:
  --out <目录>   输出目录(默认 <repo>/dist/playground,已 gitignore;拒绝覆盖非 playground 产物目录)
  --title <文本> 顶层页面标题(默认「${PLAYGROUND_DEFAULT_TITLE}」)
  --json         输出确定性 JSON 摘要(stdout)
  --help         显示帮助

产物:
  index.html              示例目录(示例选择/源码/iframe 预览;无外链/无脚本)
  playground.json         生成器标记与示例元数据(schema ${PLAYGROUND_GENERATOR}/${PLAYGROUND_VERSION})
  <slug>/index.html       预编译交互页面(与 ming build --target web 同源)
  <slug>/ming-web.js      ESM 运行时(与 web 目标产物一致)
  <slug>/program.json     wasm 导出元数据
  <slug>/app.wasm         wasm 模块字节
  <slug>/source.ming      示例源码副本

边界:只预编译固定策划示例(纯 wasm-eligible 函数),不是浏览器内 Ming 编译器;
不含托管/部署/网络/CDN;确定性输出(无时间戳/随机/绝对机器路径);exit 0/1。`;

function parseArgv(argv) {
  const opts = { out: null, title: null, json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) return { error: '--out 需要目录参数' };
      opts.out = argv[++i];
    } else if (a === '--title') {
      if (i + 1 >= argv.length) return { error: '--title 需要文本参数' };
      opts.title = argv[++i];
    } else if (a === '--json') {
      opts.json = true;
    } else if (a === '--help' || a === '-h') {
      opts.help = true;
    } else {
      return { error: `未知参数 "${a}"` };
    }
  }
  return opts;
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseArgv(argv);
  if (opts.error) {
    process.stderr.write(`playground: ${opts.error}\n`);
    return 1;
  }
  if (opts.help) {
    process.stdout.write(HELP + '\n');
    return 0;
  }
  const outDir = opts.out ? path.resolve(process.cwd(), opts.out) : PLAYGROUND_DEFAULT_OUT;
  const title = opts.title !== null ? opts.title : PLAYGROUND_DEFAULT_TITLE;
  try {
    const res = buildPlayground({ outDir, title });
    if (opts.json) {
      process.stdout.write(JSON.stringify({
        ok: true,
        generator: PLAYGROUND_GENERATOR,
        version: PLAYGROUND_VERSION,
        out: res.outDir,
        title: res.manifest.title,
        ming: res.manifest.ming,
        count: res.manifest.examples.length,
        examples: res.manifest.examples,
        files: res.files,
      }, null, 2) + '\n');
    } else {
      process.stdout.write(`playground 生成完成:${res.manifest.title}(${res.manifest.examples.length} 个示例)\n`);
      for (const rel of res.files) process.stdout.write(`  ${rel}\n`);
      process.stdout.write(`打开:${path.join(res.outDir, 'index.html')}\n`);
    }
    return 0;
  } catch (e) {
    if (e instanceof PlaygroundError) {
      process.stderr.write(e.message + '\n');
      return 1;
    }
    throw e;
  }
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  main().then((code) => { process.exitCode = code; }).catch((e) => {
    process.stderr.write(`playground: 未预期错误:${e?.stack ?? e}\n`);
    process.exitCode = 1;
  });
}
