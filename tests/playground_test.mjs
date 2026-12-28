// tests/playground_test.mjs — P3-A 静态 playground 生成器独立测试(零第三方依赖)。
// 用法:node tests/playground_test.mjs → 打印 ✓/✗ 与「Playground 测试: N 通过, M 失败」,exit 0/1。
//
// 覆盖:
//   - CLI 生成到临时目录 exit 0;根 index.html/playground.json + 每示例 5 文件(4 web 产物 + source.ming)
//   - 两次全新生成 + 重建已有 playground 目录(清理陈旧文件)逐字节相同(递归 sha256 对照)
//   - 无外网 http(s)/CDN/外链 script/link/@import;相对链接/iframe 目标存在;无机器绝对路径
//   - 顶层 index:标题/说明/示例选择 nav/每个示例 section/源码转义/iframe;标题 XSS 转义
//   - 每示例页面:data-ming-fn / form / button / data-result / data-error 与 wasm 函数数一致;
//     内联脚本 node --check;program.json target/version/functions 与预期一致
//   - 在 Node 导入生成的 ming-web.js + createRuntime/app.wasm,按黄金值执行函数;
//     与 ming run --tree / --strict-wasm 输出一致;示例 ming fmt --check 通过
//   - 模拟 DOM 验证生成 glue 的 attachUi 表单绑定(非真实浏览器);不宣称浏览器 E2E
//   - 输出目录保护:非 playground 非空目录/普通文件/空串标题拒绝且不落盘;空目录允许;
//    纯函数 renderPlayground 具名错误码(缺源/非法 slug/重复 slug/无 wasm 资格)
//   - P4-4 产物体积基线:4 个固定示例 ming-web.js ≤ 30,000B、index.html ≤ 40,000B
// 临时目录用后清理;不写仓库文件。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  PLAYGROUND_GENERATOR,
  PLAYGROUND_VERSION,
  PLAYGROUND_DEFAULT_TITLE,
  PLAYGROUND_DEFAULT_OUT,
  PLAYGROUND_EXAMPLES,
  PlaygroundError,
  renderPlayground,
} from '../scripts/build-playground.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GEN = path.join(ROOT, 'scripts', 'build-playground.mjs');
const MING = path.join(ROOT, 'bin', 'ming.js');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ming-playground-test-')));

let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, detail = '') {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    const d = detail ? ` — ${String(detail).replace(/\s+/g, ' ').slice(0, 400)}` : '';
    failures.push(name + d);
    console.log(`  ✗ ${name}${d}`);
  }
}

function grab(fn) {
  try { fn(); return null; } catch (e) { return e; }
}

function runGen(args, opts = {}) {
  return spawnSync(process.execPath, [GEN, ...args], {
    cwd: opts.cwd ?? ROOT,
    encoding: 'utf8',
    timeout: 120000,
  });
}

function runMing(args) {
  const env = { ...process.env };
  for (const k of ['MING_WASM_STRICT', 'MING_NO_OPT', 'MING_ALLOC_TRACE', 'MING_WASM_DEBUG']) delete env[k];
  return spawnSync(process.execPath, [MING, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60000,
    env,
  });
}

// 独立于生成器清单的期望(防止生成器改坏清单而测试跟着变绿)。
const EXPECTED = [
  {
    slug: 'fib',
    file: 'examples/web_fib.ming',
    title: '斐波那契与整数',
    wasmFns: ['fib', 'gcd', 'addf', 'greet'],
    totalFns: 5,
    mainOutput: '55\n',
    calls: [
      ['fib', [10], '55'],
      ['fib', [20], '6765'],
      ['fib', [0], '0'],
      ['fib', [-3], '-3'],
      ['gcd', [48, 18], '6'],
      ['gcd', [0, 5], '5'],
      ['addf', [0.5, 0.25], '0.75'],
      ['addf', [1, 2], '3.0'],
      ['greet', ['ming'], 'hi ming'],
      ['greet', ['明'], 'hi 明'],
    ],
  },
  {
    slug: 'strings',
    file: 'examples/web_strings.ming',
    title: '字符串与插值',
    wasmFns: ['greet', 'echo2', 'label', 'ratio'],
    totalFns: 5,
    mainOutput: 'hello, Ming!\nhi · hi\nn=42\nx=1.5\n',
    calls: [
      ['greet', ['Ming'], 'hello, Ming!'],
      ['greet', [''], 'hello, !'],
      ['echo2', ['hi'], 'hi · hi'],
      ['label', [42], 'n=42'],
      ['label', [-7], 'n=-7'],
      ['ratio', [1.5], 'x=1.5'],
      ['ratio', [2], 'x=2.0'],
    ],
  },
  {
    slug: 'math',
    file: 'examples/web_math.ming',
    title: '数值与 std.math',
    wasmFns: ['square', 'sum_to', 'hypot', 'circle_area', 'clamp01'],
    totalFns: 6,
    mainOutput: '49\n55\n5.0\n3.141592653589793\n1.0\n',
    calls: [
      ['square', [7], '49'],
      ['square', [-3], '9'],
      ['sum_to', [10], '55'],
      ['sum_to', [0], '0'],
      ['hypot', [3, 4], '5.0'],
      ['circle_area', [1], '3.141592653589793'],
      ['clamp01', [2.5], '1.0'],
      ['clamp01', [-1], '0.0'],
      ['clamp01', [0.5], '0.5'],
    ],
  },
  {
    slug: 'containers',
    file: 'examples/web_containers.ming',
    title: 'Vec 与 Map 形参',
    wasmFns: ['at', 'at_str', 'mget'],
    totalFns: 4,
    mainOutput: '20\nalpha\n2\n',
    calls: [
      ['at', [[10, 20, 30], 1], '20'],
      ['at', ['[7,8]', 0], '7'],
      ['at_str', [['alpha', 'beta'], 0], 'alpha'],
      ['at_str', ['["x","y"]', 1], 'y'],
      ['mget', [{ a: 1, b: 2 }, 'b'], '2'],
      ['mget', ['{"x":42}', 'x'], '42'],
    ],
  },
];

function walkTree(dir) {
  const out = [];
  function rec(d, rel) {
    for (const ent of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const p = path.join(d, ent.name);
      const r = rel ? rel + '/' + ent.name : ent.name;
      if (ent.isDirectory()) rec(p, r);
      else out.push(r);
    }
  }
  rec(dir, '');
  return out;
}

function hashTree(dir) {
  const map = {};
  for (const rel of walkTree(dir)) {
    map[rel] = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, ...rel.split('/')))).digest('hex');
  }
  return map;
}

function combinedHash(map) {
  const h = crypto.createHash('sha256');
  for (const rel of Object.keys(map).sort()) h.update(rel + ':' + map[rel] + '\n');
  return h.digest('hex');
}

function makeFakeCard(exportName, initialValues) {
  const values = initialValues.slice();
  const out = {
    textContent: '—',
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k] ?? null; },
  };
  const err = { textContent: '', hidden: true };
  let submitHandler = null;
  const form = {
    querySelectorAll(sel) {
      if (sel === '[data-arg]') return values.map((v) => ({ value: v }));
      return [];
    },
    addEventListener(type, fn) { if (type === 'submit') submitHandler = fn; },
  };
  const card = {
    attrs: { 'data-ming-fn': exportName },
    getAttribute(k) { return this.attrs[k] ?? null; },
    setAttribute(k, v) { this.attrs[k] = v; },
    querySelector(sel) {
      if (sel === 'form[data-ming-form]') return form;
      if (sel === '[data-result]') return out;
      if (sel === '[data-error]') return err;
      return null;
    },
  };
  const doc = {
    querySelectorAll(sel) {
      if (sel === '[data-ming-fn]') return [card];
      return [];
    },
  };
  return {
    doc, card, out, err, values,
    submit(ev) {
      if (!submitHandler) throw new Error('submit handler 未注册');
      submitHandler(ev);
    },
  };
}

let importedSeq = 0;
async function importGeneratedGlue(outDir, slug) {
  const src = fs.readFileSync(path.join(outDir, slug, 'ming-web.js'), 'utf8');
  const mjsPath = path.join(TMP, `glue-${slug}-${++importedSeq}.mjs`);
  fs.writeFileSync(mjsPath, src, 'utf8');
  return import(pathToFileURL(mjsPath).href);
}

async function main() {
  console.log('[1] 生成器 CLI 与产物结构');
  check('PLAYGROUND_GENERATOR/VERSION 导出常量', PLAYGROUND_GENERATOR === 'ming-playground' && PLAYGROUND_VERSION === 1);
  check('默认示例清单 4 项且与测试期望集合一致', Array.isArray(PLAYGROUND_EXAMPLES) && PLAYGROUND_EXAMPLES.map((e) => e.slug).join(',') === EXPECTED.map((e) => e.slug).join(','));
  const out1 = path.join(TMP, 'out1');
  const out2 = path.join(TMP, 'out2');
  const r1 = runGen(['--out', out1, '--json']);
  let j1 = null;
  try { j1 = JSON.parse(r1.stdout); } catch { j1 = null; }
  check('生成器第一次运行 exit 0 且 --json 可解析', r1.status === 0 && j1 && j1.ok === true, `status=${r1.status} stderr=${r1.stderr}`);
  check('--json 摘要:generator/version/count/ming/标题', j1 && j1.generator === 'ming-playground' && j1.version === 1 && j1.count === EXPECTED.length
    && j1.ming === pkg.version && j1.title === PLAYGROUND_DEFAULT_TITLE, JSON.stringify(j1 && { generator: j1.generator, version: j1.version, count: j1.count, ming: j1.ming }));
  check('--json 摘要示例顺序/slug/file/计数', j1 && j1.examples.map((e) => e.slug).join(',') === EXPECTED.map((e) => e.slug).join(',')
    && j1.examples.every((e, i) => e.file === EXPECTED[i].file && e.wasmFunctions === EXPECTED[i].wasmFns.length && e.totalFunctions === EXPECTED[i].totalFns),
  JSON.stringify(j1 && j1.examples));
  const expectedFiles = ['index.html', 'playground.json'];
  for (const ex of EXPECTED) {
    for (const f of ['index.html', 'ming-web.js', 'program.json', 'app.wasm', 'source.ming']) expectedFiles.push(`${ex.slug}/${f}`);
  }
  const actualFiles1 = walkTree(out1);
  check('生成文件集合 = 根 2 件 + 每示例 5 件', JSON.stringify(actualFiles1) === JSON.stringify([...expectedFiles].sort()),
    `actual=${actualFiles1.join(',')}`);
  check('--json files 列表与磁盘文件一致(有序)', j1 && JSON.stringify([...j1.files].sort()) === JSON.stringify(actualFiles1));

  for (const ex of EXPECTED) {
    const srcDisk = fs.readFileSync(path.join(ROOT, ex.file));
    const srcCopy = fs.readFileSync(path.join(out1, ex.slug, 'source.ming'));
    check(`${ex.slug}: source.ming 与示例源码逐字节一致`, Buffer.compare(srcDisk, srcCopy) === 0);
    const manifestPath = path.join(out1, ex.slug, 'program.json');
    let manifest = null;
    try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch { manifest = null; }
    check(`${ex.slug}: program.json target=web/version=1/ming/title`, manifest && manifest.target === 'web' && manifest.version === 1
      && manifest.ming === pkg.version && manifest.title === ex.title && Array.isArray(manifest.functions));
    const wasmNames = manifest ? manifest.functions.filter((f) => f.wasm).map((f) => f.name) : [];
    check(`${ex.slug}: wasm 函数集合/总数符合预期`, JSON.stringify(wasmNames) === JSON.stringify(ex.wasmFns)
      && manifest && manifest.functions.length === ex.totalFns && manifest.functions.some((f) => f.name === 'main' && f.wasm === false),
    JSON.stringify({ wasmNames, total: manifest && manifest.functions.length }));
    check(`${ex.slug}: app.wasm 魔数 \\0asm 且 ming-web.js 为纯 ESM`, (() => {
      const wasm = fs.readFileSync(path.join(out1, ex.slug, 'app.wasm'));
      const glue = fs.readFileSync(path.join(out1, ex.slug, 'ming-web.js'), 'utf8');
      return wasm.length >= 8 && wasm[0] === 0 && wasm[1] === 0x61 && wasm[2] === 0x73 && wasm[3] === 0x6d
        && typeof glue === 'string' && glue.includes('export const createRuntime')
        && !/\brequire\s*\(/.test(glue) && !/(?:from|import)\s*['"]node:/.test(glue);
    })());
  }
  {
    const pj = JSON.parse(fs.readFileSync(path.join(out1, 'playground.json'), 'utf8'));
    check('playground.json schema/示例元数据/目标标记', pj.generator === 'ming-playground' && pj.version === 1 && pj.target === 'web'
      && pj.title === PLAYGROUND_DEFAULT_TITLE && pj.ming === pkg.version
      && pj.examples.length === EXPECTED.length
      && pj.examples.every((e, i) => e.slug === EXPECTED[i].slug && e.file === EXPECTED[i].file && e.title === EXPECTED[i].title && typeof e.description === 'string' && e.description.length > 0));
    check('playground.json 文本 = 2 空格缩进 + 尾换行', fs.readFileSync(path.join(out1, 'playground.json'), 'utf8') === JSON.stringify(pj, null, 2) + '\n');
  }

  console.log('[2] 确定性:两次全新生成 + 重建已有产物目录逐字节相同');
  const r2 = runGen(['--out', out2]);
  check('第二次生成 exit 0(人读输出)', r2.status === 0 && r2.stdout.includes('playground 生成完成') && r2.stdout.includes('index.html'), `status=${r2.status} stderr=${r2.stderr}`);
  const h1 = hashTree(out1);
  const h2 = hashTree(out2);
  check('两次全新生成文件树逐字节相同(sha256)', JSON.stringify(h1) === JSON.stringify(h2) && Object.keys(h1).length === expectedFiles.length,
    `files=${Object.keys(h1).length} combined=${combinedHash(h1)} vs ${combinedHash(h2)}`);
  {
    fs.writeFileSync(path.join(out1, 'stale-user-leftover.txt'), 'stale', 'utf8');
    const r3 = runGen(['--out', out1, '--json']);
    check('重建已有 playground 目录 exit 0(允许覆盖自有产物)', r3.status === 0, `status=${r3.status} stderr=${r3.stderr}`);
    const h3 = hashTree(out1);
    check('重建后目录与全新生成逐字节相同且陈旧文件已清理', JSON.stringify(h3) === JSON.stringify(h2)
      && !fs.existsSync(path.join(out1, 'stale-user-leftover.txt')));
  }

  console.log('[3] 离线/无外链/无绝对路径/HTML 结构/转义');
  {
    const textRels = actualFiles1.filter((r) => /\.(html|js|json|ming)$/.test(r));
    const allText = textRels.map((r) => fs.readFileSync(path.join(out1, ...r.split('/')), 'utf8'));
    check('所有文本产物无 http(s):// 外链', allText.every((t) => !/https?:\/\//i.test(t)),
      textRels.filter((r, i) => /https?:\/\//i.test(allText[i])).join(','));
    check('所有文本产物无机器绝对路径(仓库根/临时目录)', allText.every((t) => !t.includes(ROOT) && !t.includes(TMP)));
    const topIndex = fs.readFileSync(path.join(out1, 'index.html'), 'utf8');
    check('顶层 index.html 无 <script>/<link>/外链资源/@import', !/<script/i.test(topIndex) && !/<link\b/i.test(topIndex)
      && !/\b@import\b/i.test(topIndex) && !/(?:src|href)\s*=\s*["'](?:https?:)?\/\//i.test(topIndex));
    check('顶层 index.html 基础可访问性:<html lang=zh-CN>/charset/viewport/标题', topIndex.startsWith('<!doctype html>\n<html lang="zh-CN">')
      && topIndex.includes('<meta charset="utf-8">') && topIndex.includes('name="viewport"')
      && topIndex.includes(`<title>${PLAYGROUND_DEFAULT_TITLE}</title>`)
      && topIndex.includes('aria-label="示例选择"'));
    check('顶层 index.html 含示例选择 nav 与全部示例锚点/iframe', (() => {
      const navLinks = [...topIndex.matchAll(/<a href="#([^"]+)"/g)].map((m) => m[1]);
      const ids = [...topIndex.matchAll(/<section class="example" id="([^"]+)" aria-labelledby="([^"]+)-title">/g)].map((m) => ({ id: m[1], labelId: m[2] }));
      const iframes = [...topIndex.matchAll(/<iframe src="([^"]+)" title="([^"]+)"><\/iframe>/g)].map((m) => ({ src: m[1], title: m[2] }));
      return JSON.stringify(navLinks) === JSON.stringify(EXPECTED.map((e) => e.slug))
        && ids.length === EXPECTED.length && ids.every((x, i) => x.id === EXPECTED[i].slug && x.labelId === EXPECTED[i].slug && topIndex.includes(`id="${x.labelId}-title"`))
        && iframes.length === EXPECTED.length && iframes.every((f, i) => f.src === `./${EXPECTED[i].slug}/index.html` && f.title.includes(EXPECTED[i].title));
    })(), '顶层导航/分区/iframe 结构');
    check('顶层 index.html 展示每个示例的标题/描述/文件/源码(HTML 转义)', EXPECTED.every((ex) => {
      const src = fs.readFileSync(path.join(ROOT, ex.file), 'utf8');
      const escSrc = src.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
      return topIndex.includes(ex.title) && topIndex.includes(ex.file) && topIndex.includes(`<pre tabindex="0"><code>${escSrc}</code></pre>`);
    }) && topIndex.includes('-&gt;') && !topIndex.includes('<pre tabindex="0"><code>fn fib(n: i64) -> i64'));
    check('顶层相对链接/iframe 目标均存在且无绝对/协议相对 URL', (() => {
      const refs = [...topIndex.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
      return refs.length > 0 && refs.every((u) => {
        if (u.startsWith('#')) return topIndex.includes(`id="${u.slice(1)}"`);
        if (/^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('//') || u.startsWith('/')) return false;
        const rel = u.replace(/^\.\//, '').split('#')[0];
        return fs.existsSync(path.join(out1, ...rel.split('/')));
      });
    })());
  }

  console.log('[4] 每示例页面:控件接线静态检查 / 内联脚本语法 / 内联运行时可用');
  const glueModules = {};
  for (const ex of EXPECTED) {
    const html = fs.readFileSync(path.join(out1, ex.slug, 'index.html'), 'utf8');
    const n = ex.wasmFns.length;
    check(`${ex.slug}: 每 wasm 函数 1 张卡片/表单/调用按钮/结果/错误区`, (html.match(/data-ming-fn="/g) || []).length === n
      && (html.match(/<form class="run-form" data-ming-form/g) || []).length === n
      && (html.match(/<button type="submit">调用<\/button>/g) || []).length === n
      && (html.match(/<output data-result/g) || []).length === n
      && (html.match(/<div class="err" data-error/g) || []).length === n,
    `wasmFns=${n}`);
    check(`${ex.slug}: 页面内联 wasm base64 与 app.wasm 一致且无外链/eval/innerHTML`, (() => {
      const wasm = fs.readFileSync(path.join(out1, ex.slug, 'app.wasm'));
      const b64 = Buffer.from(wasm).toString('base64');
      return html.includes(`const WASM_BASE64 = "${b64}";`)
        && !/https?:\/\//i.test(html) && !/<script[^>]*\bsrc=/i.test(html) && !/<link[^>]*\bhref=/i.test(html)
        && !/\beval\s*\(/.test(html) && !/innerHTML/.test(html);
    })());
    let inlineOk = false;
    {
      const m = html.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/);
      if (m) {
        const f = path.join(TMP, `inline-${ex.slug}.js`);
        fs.writeFileSync(f, m[1], 'utf8');
        inlineOk = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' }).status === 0;
      }
    }
    check(`${ex.slug}: 内联脚本通过 node --check`, inlineOk);
    const mod = await importGeneratedGlue(out1, ex.slug);
    glueModules[ex.slug] = mod;
    check(`${ex.slug}: 生成 ming-web.js 可导入并导出运行时 API/函数表`, typeof mod.createRuntime === 'function' && typeof mod.createEmbeddedRuntime === 'function'
      && typeof mod.attachUi === 'function' && Array.isArray(mod.functions) && mod.functions.length === ex.totalFns
      && mod.program && mod.program.target === 'web' && mod.program.title === ex.title);
    const wasm = fs.readFileSync(path.join(out1, ex.slug, 'app.wasm'));
    const rt = mod.createRuntime(wasm);
    check(`${ex.slug}: createRuntime 实例化并用 app.wasm 调用黄金用例`, ex.calls.every(([fn, args, want]) => {
      try { return rt.call(fn, args) === want; } catch { return false; }
    }), JSON.stringify(ex.calls.map(([fn, args]) => {
      try { return [fn, args, rt.call(fn, args)]; } catch (e) { return [fn, args, 'ERR:' + e.message]; }
    })));
    check(`${ex.slug}: createEmbeddedRuntime(内嵌 base64) 调用首个黄金用例一致`, (() => {
      const embedded = mod.createEmbeddedRuntime();
      const [fn, args, want] = ex.calls[0];
      return embedded.call(fn, args) === want;
    })());
  }

  console.log('[5] 示例源码/CLI 对照(--tree 与 --strict-wasm 输出黄金值、fmt --check)');
  for (const ex of EXPECTED) {
    const rf = runMing(['fmt', ex.file, '--check']);
    check(`${ex.file}: ming fmt --check 通过`, rf.status === 0, rf.stdout + rf.stderr);
    const rt = runMing(['run', ex.file, '--tree']);
    const rs = runMing(['run', ex.file, '--strict-wasm']);
    check(`${ex.file}: ming run --tree 输出黄金值`, rt.status === 0 && rt.stdout === ex.mainOutput,
      `status=${rt.status} out=${JSON.stringify(rt.stdout)} err=${rt.stderr}`);
    check(`${ex.file}: ming run --strict-wasm 与 --tree 逐字一致`, rs.status === 0 && rs.stdout === rt.stdout,
      `status=${rs.status} out=${JSON.stringify(rs.stdout)} err=${rs.stderr}`);
  }

  console.log('[6] 模拟 DOM 绑定生成 glue 的 attachUi(非真实浏览器;仅验证接线逻辑)');
  {
    const mod = glueModules.fib;
    const fibEntry = mod.functions.find((f) => f.name === 'fib');
    const fake = makeFakeCard(fibEntry ? fibEntry.exportName : '', ['10']);
    const prevDoc = Object.prototype.hasOwnProperty.call(globalThis, 'document') ? globalThis.document : undefined;
    globalThis.document = fake.doc;
    let submitErr = null;
    try {
      const rt = mod.createRuntime(fs.readFileSync(path.join(out1, 'fib', 'app.wasm')));
      mod.attachUi(rt, mod.program);
      fake.submit({ preventDefault() {} });
      if (fake.out.textContent !== '55' || fake.card.getAttribute('data-status') !== 'ok' || fake.err.hidden !== true) {
        submitErr = `成功分支不符 out=${fake.out.textContent} status=${fake.card.getAttribute('data-status')} hidden=${fake.err.hidden}`;
      }
      fake.values[0] = 'abc';
      fake.submit({ preventDefault() {} });
      if (!/MING_WEB_E_ARG|需要整数/.test(fake.err.textContent) || fake.err.hidden !== false
        || fake.card.getAttribute('data-status') !== 'err' || fake.out.textContent !== '—') {
        submitErr = `错误分支不符 err=${fake.err.textContent} hidden=${fake.err.hidden} status=${fake.card.getAttribute('data-status')}`;
      }
    } catch (e) {
      submitErr = String(e && e.message ? e.message : e);
    } finally {
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
    }
    check('模拟 DOM:提交 form(data-arg=10) 写 data-result=55,非法输入写 data-error 且 status=err', submitErr === null, submitErr);
  }

  console.log('[7] 输出目录保护 / 参数与渲染错误路径');
  {
    const userDir = path.join(TMP, 'userdir');
    fs.mkdirSync(userDir, { recursive: true });
    fs.writeFileSync(path.join(userDir, 'notes.txt'), 'user data', 'utf8');
    const r = runGen(['--out', userDir, '--json']);
    check('非空非 playground 目录被拒绝(exit 1)且不覆盖用户文件', r.status === 1 && /拒绝覆盖|不是 playground/.test(r.stderr)
      && fs.readFileSync(path.join(userDir, 'notes.txt'), 'utf8') === 'user data'
      && !fs.existsSync(path.join(userDir, 'index.html')) && !fs.existsSync(path.join(userDir, 'playground.json')),
    `status=${r.status} stderr=${r.stderr}`);
    const plainFile = path.join(TMP, 'plain.txt');
    fs.writeFileSync(plainFile, 'keep me', 'utf8');
    const rf = runGen(['--out', plainFile]);
    check('--out 指向普通文件被拒绝且文件不变', rf.status === 1 && /不是目录/.test(rf.stderr) && fs.readFileSync(plainFile, 'utf8') === 'keep me',
      `status=${rf.status} stderr=${rf.stderr}`);
    const emptyDir = path.join(TMP, 'emptydir');
    fs.mkdirSync(emptyDir);
    const re = runGen(['--out', emptyDir, '--json']);
    check('空目录允许写入并生成产物', re.status === 0 && fs.existsSync(path.join(emptyDir, 'index.html')) && fs.existsSync(path.join(emptyDir, 'playground.json')),
      `status=${re.status} stderr=${re.stderr}`);
    const freshOut = path.join(TMP, 'never-created');
    const rt0 = runGen(['--out', freshOut, '--title', '']);
    check('空标题拒绝(exit 1)且不创建输出目录', rt0.status === 1 && /标题/.test(rt0.stderr) && !fs.existsSync(freshOut),
      `status=${rt0.status} stderr=${rt0.stderr}`);
    check('--out 缺值 / 未知参数 → exit 1 具名错误', (() => {
      const a = runGen(['--out']);
      const b = runGen(['--bogus']);
      return a.status === 1 && /--out 需要目录参数/.test(a.stderr) && b.status === 1 && /未知参数/.test(b.stderr);
    })());
    check('--help exit 0 且列出用法/边界', (() => {
      const h = runGen(['--help']);
      return h.status === 0 && h.stdout.includes('--out') && h.stdout.includes('不是浏览器内 Ming 编译器');
    })());
  }
  {
    const badFile = path.join(TMP, 'noeligible.ming');
    fs.writeFileSync(badFile, 'fn main() with io { print("hi"); }\n', 'utf8');
    const e1 = grab(() => renderPlayground({ rootDir: TMP, examples: [{ slug: 'noelig', file: 'noeligible.ming', title: 'x', description: 'x' }] }));
    check('纯函数:无 wasm 资格示例 → PlaygroundError(MING_PLAYGROUND_E_WEB)', e1 instanceof PlaygroundError && e1.code === 'MING_PLAYGROUND_E_WEB',
      e1 && `${e1.code}: ${e1.message}`);
    const e2 = grab(() => renderPlayground({ examples: [{ slug: 'missing', file: 'examples/definitely_missing.ming', title: 'x', description: 'x' }] }));
    check('纯函数:示例源码缺失 → MING_PLAYGROUND_E_SOURCE', e2 instanceof PlaygroundError && e2.code === 'MING_PLAYGROUND_E_SOURCE', e2 && e2.code);
    const e3 = grab(() => renderPlayground({ examples: [{ slug: '../bad', file: 'examples/web_fib.ming', title: 'x', description: 'x' }] }));
    check('纯函数:非法 slug → MING_PLAYGROUND_E_SOURCE', e3 instanceof PlaygroundError && e3.code === 'MING_PLAYGROUND_E_SOURCE', e3 && e3.code);
    const e4 = grab(() => renderPlayground({ examples: [
      { slug: 'dup', file: 'examples/web_fib.ming', title: 'a', description: 'a' },
      { slug: 'dup', file: 'examples/web_fib.ming', title: 'b', description: 'b' },
    ] }));
    check('纯函数:重复 slug → MING_PLAYGROUND_E_SOURCE', e4 instanceof PlaygroundError && e4.code === 'MING_PLAYGROUND_E_SOURCE', e4 && e4.code);
  }

  console.log('[8] --title 自定义与 XSS 转义');
  {
    const outX = path.join(TMP, 'xss');
    const xssTitle = '<script>alert("x")</script> & "q"';
    const rx = runGen(['--out', outX, '--title', xssTitle, '--json']);
    const idx = rx.status === 0 ? fs.readFileSync(path.join(outX, 'index.html'), 'utf8') : '';
    const pj = rx.status === 0 ? JSON.parse(fs.readFileSync(path.join(outX, 'playground.json'), 'utf8')) : null;
    check('--title 在顶层 HTML 文本中转义且不注入 <script>', rx.status === 0
      && !idx.includes('<script>alert') && idx.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &quot;q&quot;')
      && idx.includes('<meta name="ming-playground" content="1">'));
    check('--title 原值保存在 playground.json(纯数据)', pj && pj.title === xssTitle);
    check('含 <script> 的标题仍无顶层 <script> 标签', rx.status === 0 && !/<script/i.test(idx));
  }

  console.log('[9] 默认输出目录常量(不实际写仓库)');
  check('默认输出目录 = <repo>/dist/playground', path.resolve(PLAYGROUND_DEFAULT_OUT) === path.join(ROOT, 'dist', 'playground'));
  check('PLAYGROUND_EXAMPLES 每项含 slug/file/title/description', PLAYGROUND_EXAMPLES.every((e) => e.slug && e.file && e.title && e.description));

  console.log('[10] P4-4 产物体积基线(ming-web.js ≤ 30,000B / index.html ≤ 40,000B)');
  for (const ex of EXPECTED) {
    const glueBytes = fs.statSync(path.join(out1, ex.slug, 'ming-web.js')).size;
    const htmlBytes = fs.statSync(path.join(out1, ex.slug, 'index.html')).size;
    check(`${ex.slug}: ming-web.js ${glueBytes}B ≤ 30,000B`, glueBytes <= 30000, `${glueBytes}B`);
    check(`${ex.slug}: index.html ${htmlBytes}B ≤ 40,000B`, htmlBytes <= 40000, `${htmlBytes}B`);
  }
}

try {
  await main();
} catch (e) {
  failed++;
  failures.push('未预期异常: ' + (e && e.stack ? e.stack : e));
  console.error('  ✗ 未预期异常:', e);
} finally {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log(`\nPlayground 测试: ${passed} 通过, ${failed} 失败`);
if (failed > 0) {
  console.error('失败项:');
  for (const f of failures) console.error('  - ' + f);
  process.exitCode = 1;
} else {
  process.exitCode = 0;
}
