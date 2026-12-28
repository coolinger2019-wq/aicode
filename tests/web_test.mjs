// tests/web_test.mjs — C2 Web 目标(plan §26.4)独立测试脚本(零第三方依赖)。
// 用法:node tests/web_test.mjs → 打印 ✓/✗ 与「Web 测试: N 通过, M 失败」,exit 0/1。
//
// 覆盖面(≥15 断言):
//   - examples/web_fib.ming 的 check / run(--tree / --no-wasm / 默认 / --strict-wasm)
//   - buildWebTarget 产物四件套存在、program.json schema、声明序、wasm:false 标记
//   - 构建确定性(同一 check/compiled 两次构建 + 全新检查/编译再构建,逐字节相同)
//   - index.html:标题/卡片/输入控件(number/text)/结果与错误区/内联 wasm base64/无外网引用/内联脚本语法
//   - XSS:title 含 <script> 在 HTML 文本与内联脚本中均转义
//   - Node import ming-web.js → createRuntime → 调用 wasm 导出(数值/f64/str/边界/类型解析)
//   - 与 ming run --tree / --no-wasm / 默认 输出逐行一致
//   - imports 覆盖:WebAssembly.Module.imports 全表(module=ming)均由 glue 提供,实例化即签名校验
//   - 错误路径:除零 M4004 / 溢出 M4002 / 下标越界 M4003 / Map 缺键 M4007(与 CLI 消息一致)
//   - Vec/Map 形参、字符串插值(str_from_i64/f64)、std.math 导入、内嵌运行时、panic 后状态可复用
//   - 无 eligible 函数程序 → 具名 WebTargetError(MING_WEB_E_NO_ELIGIBLE)且不落盘
//   - 模拟 DOM:boot() 挂载 window.MingWeb { call, functions, ready },表单提交写结果/错误区
//   - P4-4 wasm imports 裁剪:扫描器 used 集合(4 示例)、glue 含已用/省未用处理器、未用 stub 抛 MING_WEB_E_IMPORT、
//     fullRuntime 恢复 86 处理器与 26/26 math 映射、wasm/program.json 字节不变、保守 fallback
//   - P4-A2 直接测试:call_indirect/table/element fallback、planWebRuntimeImports 未知导入 fail-closed
//     MING_WEB_E_IMPORT、fullRuntime 不扫描、valtype 0x63/0x64(locals/typed select/blocktype/global import)
//     显式拒绝 fallback、指令流 0x63/0x64(f64.lt/gt)不误拒
// 临时目录用后清理;不写仓库文件。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Checker } from '../src/checker.js';
import { compile } from '../src/compiler.js';
import { MATH_IMPORTS } from '../src/wasm.js';
import {
  buildWebTarget,
  renderWebTarget,
  formatWebManifest,
  webExportList,
  scanWasmImports,
  planWebRuntimeImports,
  WEB_TARGET_VERSION,
  WEB_FILES,
  WEB_NO_ELIGIBLE_MSG,
} from '../src/webtarget.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MING = path.join(ROOT, 'bin', 'ming.js');
const EX = path.join(ROOT, 'examples', 'web_fib.ming');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ming-web-test-')));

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

function runMing(args, opts = {}) {
  const env = { ...process.env, ...(opts.env ?? {}) };
  for (const k of ['MING_WASM_STRICT', 'MING_NO_OPT', 'MING_ALLOC_TRACE', 'MING_WASM_DEBUG']) {
    if (!opts.env || !Object.prototype.hasOwnProperty.call(opts.env, k)) delete env[k];
  }
  return spawnSync(process.execPath, [MING, ...args], { encoding: 'utf8', cwd: ROOT, env, timeout: 30000 });
}

function grab(fn) {
  try { fn(); return null; } catch (e) { return e; }
}
function attempt(fn) {
  try { return { ok: true, value: fn() }; } catch (e) { return { ok: false, error: e }; }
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

let imported = 0;
async function importGlue(gluePath) {
  imported++;
  return import(pathToFileURL(gluePath).href + '?case=' + imported);
}

async function main() {
  console.log('[1] examples/web_fib.ming 检查与运行');
  {
    const rCheck = runMing(['check', EX]);
    check('ming check examples/web_fib.ming 通过', rCheck.status === 0, `status=${rCheck.status} ${rCheck.stderr}`);
    const rStrictCheck = runMing(['check', EX, '--strict-wasm']);
    check('ming check --strict-wasm 通过(无回落)', rStrictCheck.status === 0, `status=${rStrictCheck.status} ${rStrictCheck.stderr}`);
    const rDef = runMing(['run', EX]);
    const rTree = runMing(['run', EX, '--tree']);
    const rNoWasm = runMing(['run', EX, '--no-wasm']);
    const rStrict = runMing(['run', EX, '--strict-wasm']);
    check('ming run --tree 输出 55', rTree.status === 0 && rTree.stdout === '55\n', `status=${rTree.status} out=${JSON.stringify(rTree.stdout)} err=${rTree.stderr}`);
    check('默认 / --no-wasm / --tree 三者输出一致', rDef.stdout === '55\n' && rNoWasm.stdout === '55\n' && rDef.stdout === rTree.stdout && rDef.stdout === rNoWasm.stdout,
      `def=${JSON.stringify(rDef.stdout)} nowasm=${JSON.stringify(rNoWasm.stdout)} tree=${JSON.stringify(rTree.stdout)}`);
    check('--strict-wasm exit 0 且输出 55', rStrict.status === 0 && rStrict.stdout === '55\n', `status=${rStrict.status} out=${JSON.stringify(rStrict.stdout)} err=${rStrict.stderr}`);
    const rFmt = runMing(['fmt', EX, '--check']);
    check('示例符合 ming fmt 规范', rFmt.status === 0, rFmt.stdout + rFmt.stderr);
  }

  const exSrc = fs.readFileSync(EX, 'utf8');
  const exCheck = new Checker(EX, () => exSrc).run();
  const exCompiled = compile(exCheck);
  check('示例 checker 零诊断', exCheck.diags.length === 0, JSON.stringify(exCheck.diags));

  console.log('[2] 构建产物与 program.json schema');
  const TITLE = 'Ming Web 示例';
  const out1 = path.join(TMP, 'out1');
  const out2 = path.join(TMP, 'out2');
  const out3 = path.join(TMP, 'out3');
  const b1 = buildWebTarget({ check: exCheck, compiled: exCompiled, outDir: out1, title: TITLE });
  check('WEB_TARGET_VERSION=1 且 WEB_FILES 四件', WEB_TARGET_VERSION === 1 && WEB_FILES.length === 4 && WEB_FILES.join(',') === 'index.html,ming-web.js,program.json,app.wasm');
  check('构建产物四件套齐全', b1.files.length === 4 && WEB_FILES.every((n) => fs.existsSync(path.join(out1, n))),
    JSON.stringify(fs.readdirSync(out1)));
  check('buildWebTarget 返回的 files 为四件绝对路径', b1.files.length === 4 && b1.files.every((p) => path.isAbsolute(p) && fs.existsSync(p)));

  const manifestJson = fs.readFileSync(path.join(out1, 'program.json'), 'utf8');
  const manifest1 = JSON.parse(manifestJson);
  check('program.json 顶层 schema', manifest1.target === 'web' && manifest1.version === 1 && manifest1.ming === pkg.version && manifest1.title === TITLE && Array.isArray(manifest1.functions),
    JSON.stringify({ target: manifest1.target, version: manifest1.version, ming: manifest1.ming, title: manifest1.title }));
  check('manifest 返回对象与 program.json 一致', JSON.stringify(b1.manifest) === JSON.stringify(manifest1));
  check('program.json 文本 = formatWebManifest(manifest)', manifestJson === formatWebManifest(manifest1) && manifestJson.endsWith('\n'));
  check('functions 顺序 = 源码声明序(fib,gcd,addf,greet,main)', manifest1.functions.map((f) => f.name).join(',') === 'fib,gcd,addf,greet,main',
    manifest1.functions.map((f) => f.name).join(','));
  const fn = (n) => manifest1.functions.find((f) => f.name === n);
  check('fib: wasm:true, exportName, 1×i64→i64', (() => {
    const f = fn('fib');
    return f && f.wasm === true && /^m\d+$/.test(f.exportName) && f.fnIndex === 0 && f.nParams === 1 && f.params.join(',') === 'i64' && f.ret === 'i64';
  })(), JSON.stringify(fn('fib')));
  check('gcd: wasm:true, 2×i64→i64', (() => {
    const f = fn('gcd');
    return f && f.wasm === true && /^m\d+$/.test(f.exportName) && f.nParams === 2 && f.params.join(',') === 'i64,i64' && f.ret === 'i64';
  })(), JSON.stringify(fn('gcd')));
  check('addf: wasm:true, 2×f64→f64', (() => {
    const f = fn('addf');
    return f && f.wasm === true && f.nParams === 2 && f.params.join(',') === 'f64,f64' && f.ret === 'f64';
  })(), JSON.stringify(fn('addf')));
  check('greet: wasm:true, str→str', (() => {
    const f = fn('greet');
    return f && f.wasm === true && f.nParams === 1 && f.params.join(',') === 'str' && f.ret === 'str';
  })(), JSON.stringify(fn('greet')));
  check('main with io: wasm:false + reason=不在 wasm 机会集合', (() => {
    const f = fn('main');
    return f && f.wasm === false && f.reason === '不在 wasm 机会集合' && f.ret === 'unit';
  })(), JSON.stringify(fn('main')));
  check('wasm 导出名互不重复', new Set(manifest1.functions.filter((f) => f.wasm).map((f) => f.exportName)).size === 4);
  check('webExportList 直接调用返回同构列表', JSON.stringify(webExportList(exCheck, exCompiled).map((f) => ({ name: f.name, wasm: f.wasm, exportName: f.exportName })))
    === JSON.stringify(manifest1.functions.map((f) => ({ name: f.name, wasm: f.wasm, exportName: f.exportName }))));

  console.log('[3] index.html 自包含 / 控件 / 无外网 / 内联脚本');
  const html1 = fs.readFileSync(path.join(out1, 'index.html'), 'utf8');
  const glue1Text = fs.readFileSync(path.join(out1, 'ming-web.js'), 'utf8');
  const wasm1 = fs.readFileSync(path.join(out1, 'app.wasm'));
  const b64_1 = Buffer.from(wasm1).toString('base64');
  check('HTML <title> 含标题且含说明文案', html1.includes(`<title>${TITLE}</title>`) && html1.includes('ming build --target web'));
  check('HTML 含 4 张函数卡片与 4 个调用按钮', (html1.match(/data-ming-fn="/g) || []).length === 4 && (html1.match(/<button type="submit">调用<\/button>/g) || []).length === 4);
  check('HTML 输入控件按类型:number×5 / text×1', (html1.match(/type="number"/g) || []).length === 5 && (html1.match(/type="text"/g) || []).length === 1,
    `number=${(html1.match(/type="number"/g) || []).length} text=${(html1.match(/type="text"/g) || []).length}`);
  const htmlMarkup1 = html1.split('<script>')[0];
  check('HTML 含结果/错误区域各 4 个', (htmlMarkup1.match(/data-result/g) || []).length === 4 && (htmlMarkup1.match(/data-error/g) || []).length === 4,
    `result=${(htmlMarkup1.match(/data-result/g) || []).length} error=${(htmlMarkup1.match(/data-error/g) || []).length}`);
  check('HTML 内联 wasm base64 与 app.wasm 一致', html1.includes(`const WASM_BASE64 = "${b64_1}";`));
  let embeddedManifestOk = false;
  {
    const pm = html1.match(/^  const PROGRAM = (.+);$/m);
    if (pm) {
      try { embeddedManifestOk = JSON.stringify(JSON.parse(pm[1])) === JSON.stringify(manifest1); } catch { embeddedManifestOk = false; }
    }
  }
  check('HTML 内联 manifest 与 program.json 数据结构一致', embeddedManifestOk);
  check('HTML 无 http(s) 外链 / 无外链 script/link', !/https?:\/\//i.test(html1) && !/<script[^>]*\bsrc=/i.test(html1) && !/<link[^>]*\bhref=/i.test(html1));
  check('HTML 无 eval / innerHTML', !/\beval\s*\(/.test(html1) && !/innerHTML/.test(html1));
  check('ming-web.js 为纯 ESM(无 node: 导入 / require / 外网 URL)', !/\brequire\s*\(/.test(glue1Text) && !/(?:from|import)\s*['"]node:/.test(glue1Text) && !/https?:\/\//i.test(glue1Text));
  let inlineScriptOk = false;
  {
    const m = html1.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/);
    if (m) {
      const inlineFile = path.join(TMP, 'inline-check.js');
      fs.writeFileSync(inlineFile, m[1], 'utf8');
      const r = spawnSync(process.execPath, ['--check', inlineFile], { encoding: 'utf8' });
      inlineScriptOk = r.status === 0;
      if (!inlineScriptOk) console.log('    inline --check:', r.stderr);
    }
  }
  check('index.html 内联运行时脚本语法有效(node --check)', inlineScriptOk);

  console.log('[4] 确定性(同输入两次构建 + 全新编译构建逐字节相同)');
  const b2 = buildWebTarget({ check: exCheck, compiled: exCompiled, outDir: out2, title: TITLE });
  check('第二次构建返回同 manifest', JSON.stringify(b2.manifest) === JSON.stringify(b1.manifest));
  {
    const diffs1 = WEB_FILES.filter((n) => Buffer.compare(fs.readFileSync(path.join(out1, n)), fs.readFileSync(path.join(out2, n))) !== 0);
    check('两次构建四件逐字节相同', diffs1.length === 0, diffs1.join(','));
    const freshCheck = new Checker(EX, () => exSrc).run();
    const freshCompiled = compile(freshCheck);
    buildWebTarget({ check: freshCheck, compiled: freshCompiled, outDir: out3, title: TITLE });
    const diffs2 = WEB_FILES.filter((n) => Buffer.compare(fs.readFileSync(path.join(out1, n)), fs.readFileSync(path.join(out3, n))) !== 0);
    check('全新 check/compile 后再次构建四件逐字节相同', diffs2.length === 0, diffs2.join(','));
  }

  console.log('[5] XSS / 注入转义');
  {
    const xssTitle = '<script>alert("x")</script> & "q"';
    const xss = renderWebTarget({ check: exCheck, compiled: exCompiled, title: xssTitle });
    check('标题中的 <script> 在 HTML 文本中 HTML 转义', !xss.html.includes('<script>alert') && xss.html.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &quot;q&quot;'));
    check('内联脚本仅有一个 </script> 且标题 < 被 \\u003c 转义', (xss.html.match(/<\/script>/g) || []).length === 1 && !xss.html.includes('</script><script>alert') && xss.html.includes('\\u003cscript\\u003e'));
    check('program.json 保留标题原值(仅数据,不参与 HTML 解析)', JSON.parse(xss.programJson).title === xssTitle);
    check('XSS 探针后重新生成与原构建一致(无残留状态)', renderWebTarget({ check: exCheck, compiled: exCompiled, title: TITLE }).html === html1);
  }

  console.log('[6] Node import ming-web.js → createRuntime → 调用导出函数');
  const glue1 = await importGlue(path.join(out1, 'ming-web.js'));
  check('glue ESM 导出 createRuntime/createEmbeddedRuntime/boot/functions/program', typeof glue1.createRuntime === 'function' && typeof glue1.createEmbeddedRuntime === 'function' && typeof glue1.boot === 'function'
    && Array.isArray(glue1.functions) && glue1.functions.length === manifest1.functions.length && glue1.program && glue1.program.target === 'web');
  check('glue 内嵌 strConsts = ["hi "] 且 wasmBase64 与 app.wasm 一致', JSON.stringify(glue1.strConsts) === JSON.stringify(['hi ']) && glue1.wasmBase64 === b64_1,
    JSON.stringify(glue1.strConsts));
  const rt = glue1.createRuntime(wasm1);
  check('createRuntime 实例化 wasm 并暴露 exports/memory/call', rt && rt.exports && rt.memory instanceof WebAssembly.Memory && typeof rt.call === 'function' && typeof rt.callRaw === 'function');

  const wmod = new WebAssembly.Module(wasm1);
  const impList = WebAssembly.Module.imports(wmod);
  const impNames = new Set(impList.map((i) => i.name));
  const missingImp = impList.filter((i) => i.module !== 'ming' || typeof rt.imports[i.name] !== 'function');
  check('wasm imports 全表(module=ming)均由 glue 提供(实例化签名校验通过)', missingImp.length === 0 && impList.length === 86,
    `count=${impList.length} bad=${missingImp.map((i) => i.module + '.' + i.name).join(',')}`);
  const MUST_IMPORTS = [
    'tick', 'panic_m4002', 'panic_m4004', 'panic_m4002_op', 'panic_m4004_op',
    'str_const', 'str_cat', 'str_eq', 'str_len',
    'vec_new', 'vec_len', 'vec_get_i64', 'vec_get_f64', 'vec_get_str', 'vec_push_i64', 'vec_push_f64', 'vec_push_str',
    'map_new', 'map_len', 'map_get_i64', 'map_get_f64', 'map_get_str', 'map_set_i64', 'map_set_f64', 'map_set_str', 'map_key_at', 'map_has',
    'ming_grow', 'ming_alloc', 'ming_copy_vec', 'ming_alloc_elem',
    'str_from_i64', 'str_from_f64', 'str_from_bool', 'str_lt', 'str_le', 'str_gt', 'str_ge',
    'str_trim', 'str_trim_start', 'str_trim_end', 'str_upper', 'str_lower', 'str_replace', 'str_contains', 'str_starts', 'str_ends',
    'vecstr_get', 'panic_m4003', 'panic_m4003w', 'panic_m4006', 'panic_expect',
    'res_new_i64', 'res_new_f64', 'res_new_str', 'res_unwrap_i64', 'res_unwrap_f64', 'res_unwrap_str',
    'frame_push', 'frame_pop',
    'math_sqrt', 'math_pow', 'math_abs', 'math_floor', 'math_ceil', 'math_round', 'math_exp', 'math_ln', 'math_sin', 'math_cos', 'math_tan',
    'math_asin', 'math_acos', 'math_atan', 'math_atan2', 'math_sinh', 'math_cosh', 'math_tanh', 'math_log2', 'math_log10', 'math_cbrt', 'math_hypot',
    'math_min', 'math_max', 'math_pi', 'math_e',
  ];
  check('导入名覆盖 wasm.js 导入表(含泛化 panic/math_ln 等全部 86 项)', MUST_IMPORTS.every((n) => impNames.has(n)) && impNames.size === MUST_IMPORTS.length,
    `must=${MUST_IMPORTS.length} actual=${impNames.size} missing=${MUST_IMPORTS.filter((n) => !impNames.has(n)).join(',')}`);

  const callCases = [
    ['fib', [10], '55'],
    ['fib', [20], '6765'],
    ['fib', [0], '0'],
    ['fib', [1], '1'],
    ['fib', [-3], '-3'],
    ['fib', ['10'], '55'],
    ['fib', [20n], '6765'],
    ['gcd', [48, 18], '6'],
    ['gcd', [0, 5], '5'],
    ['gcd', [5, 0], '5'],
    ['gcd', [0, 0], '0'],
    ['gcd', ['48', '18'], '6'],
    ['addf', [0.5, 0.25], '0.75'],
    ['addf', [1, 2], '3.0'],
    ['addf', ['0.5', '0.25'], '0.75'],
    ['greet', ['ming'], 'hi ming'],
    ['greet', [''], 'hi '],
    ['greet', ['明'], 'hi 明'],
  ];
  for (const [name, args, want] of callCases) {
    const r = attempt(() => rt.call(name, args));
    const got = r.ok ? r.value : null;
    check(`rt.call ${name}(${args.map((a) => (typeof a === 'bigint' ? a + 'n' : JSON.stringify(a))).join(', ')}) = ${JSON.stringify(want)}`,
      r.ok && got === want, r.ok ? `got=${JSON.stringify(got)}` : `${r.error.code}: ${r.error.message}`);
  }
  check('rt.call 以 exportName 调用(m0 → fib)', rt.call(fn('fib').exportName, [10]) === '55');
  check('rt.callRaw 类型:fib→bigint 55n / addf→number 0.75 / greet→string', rt.callRaw('fib', [10]) === 55n && typeof rt.callRaw('fib', [10]) === 'bigint'
    && rt.callRaw('addf', [0.5, 0.25]) === 0.75 && rt.callRaw('greet', ['ming']) === 'hi ming');

  {
    const e1 = grab(() => rt.call('main', []));
    check('调用未导出函数(main)→ MING_WEB_E_NOFUNC', e1 && e1.code === 'MING_WEB_E_NOFUNC', e1 && e1.message);
    const e2 = grab(() => rt.call('fib', []));
    check('参数个数不符 → MING_WEB_E_ARGS', e2 && e2.code === 'MING_WEB_E_ARGS', e2 && e2.message);
    const e3 = grab(() => rt.call('fib', ['abc']));
    check('i64 非法输入 → MING_WEB_E_ARG', e3 && e3.code === 'MING_WEB_E_ARG' && /需要整数\(i64\)/.test(e3.message), e3 && e3.message);
    const e4 = grab(() => rt.call('fib', ['9223372036854775808']));
    check('i64 越界输入 → MING_WEB_E_ARG', e4 && e4.code === 'MING_WEB_E_ARG' && /超出 i64 范围/.test(e4.message), e4 && e4.message);
    const e5 = grab(() => rt.call('addf', ['not-a-number', 1]));
    check('f64 非法输入 → MING_WEB_E_ARG', e5 && e5.code === 'MING_WEB_E_ARG', e5 && e5.message);
    const e6 = grab(() => rt.call('greet', [123]));
    check('str 非字符串输入 → MING_WEB_E_ARG', e6 && e6.code === 'MING_WEB_E_ARG', e6 && e6.message);
    check('非法调用后 runtime 仍可正常调用', rt.call('fib', [10]) === '55');
  }

  console.log('[7] 与 ming run --tree / --no-wasm 结果一致');
  {
    const cmpSrc = [
      'fn fib(n: i64) -> i64 { if n <= 1 { return n; } return fib(n - 1) + fib(n - 2); }',
      'fn gcd(a: i64, b: i64) -> i64 { let mut x: i64 = a; let mut y: i64 = b; while y != 0 { let t: i64 = x % y; x = y; y = t; } return x; }',
      'fn addf(a: f64, b: f64) -> f64 { return a + b; }',
      'fn greet(name: str) -> str { return "hi " + name; }',
      'fn main() with io {',
      '    print(str(fib(10)));',
      '    print(str(fib(20)));',
      '    print(str(fib(0)));',
      '    print(str(fib(-3)));',
      '    print(str(gcd(48, 18)));',
      '    print(str(gcd(0, 5)));',
      '    print(str(addf(0.5, 0.25)));',
      '    print(greet("ming"));',
      '}',
    ].join('\n');
    const cmpFile = path.join(TMP, 'cmp.ming');
    fs.writeFileSync(cmpFile, cmpSrc, 'utf8');
    const rTree = runMing(['run', cmpFile, '--tree']);
    const rNoWasm = runMing(['run', cmpFile, '--no-wasm']);
    const rDef = runMing(['run', cmpFile]);
    check('对照程序 --tree exit 0', rTree.status === 0, rTree.stderr);
    const lines = rTree.stdout.replace(/\n$/, '').split('\n');
    const rtLines = [
      rt.call('fib', [10]), rt.call('fib', [20]), rt.call('fib', [0]), rt.call('fib', [-3]),
      rt.call('gcd', [48, 18]), rt.call('gcd', [0, 5]), rt.call('addf', [0.5, 0.25]), rt.call('greet', ['ming']),
    ];
    check('glue 输出逐行 = --tree 输出', JSON.stringify(rtLines) === JSON.stringify(lines), `glue=${JSON.stringify(rtLines)} tree=${JSON.stringify(lines)}`);
    check('--no-wasm 与 --tree 输出逐字一致', rNoWasm.stdout === rTree.stdout, `nowasm=${JSON.stringify(rNoWasm.stdout)}`);
    check('默认 VM+wasm 与 --tree 输出逐字一致', rDef.stdout === rTree.stdout, `def=${JSON.stringify(rDef.stdout)}`);
  }

  check('createEmbeddedRuntime(内嵌 base64+strConsts)可用', (() => {
    const rte = glue1.createEmbeddedRuntime();
    return rte.call('fib', [10]) === '55' && rte.call('greet', ['明']) === 'hi 明' && rte.call('addf', [0.25, 0.5]) === '0.75';
  })());

  console.log('[8] 错误路径 / Vec·Map 形参 / 字符串插值 / std.math 导入');
  {
    const errSrc = [
      'fn divz(a: i64, b: i64) -> i64 { return a / b; }',
      'fn addov(a: i64, b: i64) -> i64 { return a + b; }',
      'fn at(v: Vec[i64], i: i64) -> i64 { return v[i]; }',
      'fn at_str(v: Vec[str], i: i64) -> str { return v[i]; }',
      'fn interp(n: i64) -> str { return "v=\\{n}"; }',
      'fn fmt(x: f64) -> str { return "x=\\{x}"; }',
      'fn mget(m: Map[str, i64], k: str) -> i64 { return m[k]; }',
      'fn hyp(a: f64, b: f64) -> f64 { return std.math.hypot(a, b); }',
      'fn ln1(x: f64) -> f64 { return std.math.ln(x); }',
      'fn mmin(a: f64, b: f64) -> f64 { return std.math.min(a, b); }',
      'fn mmax(a: f64, b: f64) -> f64 { return std.math.max(a, b); }',
      'fn mpi() -> f64 { return std.math.pi(); }',
      'fn me() -> f64 { return std.math.e(); }',
      'fn min_nan() -> f64 { return std.math.min(0.0 / 0.0, 1.0); }',
      'fn max_nan() -> f64 { return std.math.max(1.0, 0.0 / 0.0); }',
      'fn min_zero() -> f64 { return 1.0 / std.math.min(0.0, -0.0); }',
      'fn max_zero() -> f64 { return 1.0 / std.math.max(0.0, -0.0); }',
      'fn min_inf() -> f64 { return std.math.min(3.0, 1.0 / 0.0); }',
      'fn max_ninf() -> f64 { return std.math.max(3.0, -1.0 / 0.0); }',
      'fn min_ninf() -> f64 { return std.math.min(3.0, -1.0 / 0.0); }',
      'fn max_inf() -> f64 { return std.math.max(3.0, 1.0 / 0.0); }',
      'fn main() with io { print("ok"); }',
    ].join('\n');
    const errFile = path.join(TMP, 'errprog.ming');
    fs.writeFileSync(errFile, errSrc, 'utf8');
    const eCheck = new Checker(errFile, () => errSrc).run();
    const eCompiled = compile(eCheck);
    check('错误路径对照程序检查零诊断', eCheck.diags.length === 0, JSON.stringify(eCheck.diags));
    const outErr = path.join(TMP, 'out-err');
    buildWebTarget({ check: eCheck, compiled: eCompiled, outDir: outErr, title: 'Err Probe' });
    const gErr = await importGlue(path.join(outErr, 'ming-web.js'));
    const ert = gErr.createRuntime(fs.readFileSync(path.join(outErr, 'app.wasm')));
    check('Vec[i64] 形参(JS 数组)与 JSON 字符串均可用', ert.call('at', [[10, 20, 30], 1]) === '20' && ert.call('at', ['[7,8]', 0]) === '7');
    check('Vec[str] 形参可用', ert.call('at_str', [['a', 'b'], 1]) === 'b' && ert.call('at_str', ['["x","y"]', 0]) === 'x');
    check('Map[str,i64] 形参可用(对象 / JSON 字符串)', ert.call('mget', [{ a: 1, b: 2 }, 'b']) === '2' && ert.call('mget', ['{"x": 42}', 'x']) === '42');
    check('字符串插值 str_from_i64 / str_from_f64 与 VM 一致', ert.call('interp', [42]) === 'v=42' && ert.call('fmt', [1.5]) === 'x=1.5' && ert.call('fmt', [2]) === 'x=2.0');
    check('std.math 导入(hypot/ln)可用', ert.call('hyp', [3, 4]) === '5.0' && ert.call('ln1', [1]) === '0.0');
    check('std.math 导入(min/max/pi/e)可用且 NaN/±0/±Infinity 语义与 JS Math 一致',
      ert.call('mmin', [1.5, 2.5]) === '1.5' && ert.call('mmax', [1.5, 2.5]) === '2.5'
      && ert.call('mpi', []) === '3.141592653589793' && ert.call('me', []) === '2.718281828459045'
      && ert.call('min_nan', []) === 'NaN' && ert.call('max_nan', []) === 'NaN'
      && ert.call('min_zero', []) === '-Infinity' && ert.call('max_zero', []) === 'Infinity'
      && ert.call('min_inf', []) === '3.0' && ert.call('max_ninf', []) === '3.0'
      && ert.call('min_ninf', []) === '-Infinity' && ert.call('max_inf', []) === 'Infinity',
      [ert.call('mmin', [1.5, 2.5]), ert.call('mmax', [1.5, 2.5]), ert.call('mpi', []), ert.call('me', []),
        ert.call('min_nan', []), ert.call('max_nan', []), ert.call('min_zero', []), ert.call('max_zero', []),
        ert.call('min_inf', []), ert.call('max_ninf', []), ert.call('min_ninf', []), ert.call('max_inf', [])].join('|'));
    check('正常除法 divz(7,2)=3', ert.call('divz', [7, 2]) === '3');

    const eDiv = grab(() => ert.call('divz', [5, 0]));
    check('除零 panic → M4004 消息与 VM 一致', eDiv && eDiv.code === 'M4004' && eDiv.message === '整数除零:5 / 0', eDiv && `${eDiv.code}:${eDiv.message}`);
    const eAdd = grab(() => ert.call('addov', [9223372036854775807n, 1]));
    check('i64 溢出 panic → M4002 消息与 VM 一致', eAdd && eAdd.code === 'M4002' && eAdd.message === '整数+溢出:9223372036854775807 + 1 超出 i64 范围', eAdd && `${eAdd.code}:${eAdd.message}`);
    const eAt = grab(() => ert.call('at', [[10, 20, 30], 5]));
    check('Vec[i64] 越界 panic → M4003(带 Option 提示后缀)', eAt && eAt.code === 'M4003' && eAt.message === '索引越界:长度 3,访问 5(用 .get(i) 返回 Option)', eAt && `${eAt.code}:${eAt.message}`);
    const eAtStr = grab(() => ert.call('at_str', [['a', 'b'], 5]));
    check('Vec[str] 越界 panic → M4003(带 Option 提示后缀)', eAtStr && eAtStr.code === 'M4003' && eAtStr.message === '索引越界:长度 2,访问 5(用 .get(i) 返回 Option)', eAtStr && `${eAtStr.code}:${eAtStr.message}`);
    const eMap = grab(() => ert.call('mget', [{ a: 1 }, 'z']));
    check('Map 缺键 panic → M4007 消息与 VM 一致', eMap && eMap.code === 'M4007' && eMap.message === 'map 中不存在键 "z"(用 .get(k) 返回 Option)', eMap && `${eMap.code}:${eMap.message}`);
    check('panic 后 runtime 可复用(paramTop 归还,结果正确)', ert.call('divz', [6, 2]) === '3' && ert.call('at', [[1, 2], 1]) === '2' && ert.call('mget', [{ a: 1, b: 2 }, 'a']) === '1');

    // 与 CLI(--tree / --no-wasm) 的 panic 首行消息对照
    const panicSrc = (body) => errSrc.replace(/fn main\(\) with io \{[\s\S]*\}\s*$/, 'fn main() with io {\n    ' + body + '\n}\n');
    const pDiv = path.join(TMP, 'panic-div.ming');
    fs.writeFileSync(pDiv, panicSrc('print(str(divz(5, 0)));'), 'utf8');
    const rpTree = runMing(['run', pDiv, '--tree']);
    const rpNoWasm = runMing(['run', pDiv, '--no-wasm']);
    check('CLI --tree 除零 panic 消息含 glue 同文', rpTree.status === 101 && rpTree.stderr.includes('M4004') && rpTree.stderr.includes(eDiv.message), rpTree.stderr.split('\n')[0]);
    check('CLI --no-wasm 与 --tree 除零 panic 首行逐字一致', rpNoWasm.stderr.split('\n')[0] === rpTree.stderr.split('\n')[0]);
    const pAt = path.join(TMP, 'panic-at.ming');
    fs.writeFileSync(pAt, panicSrc('let v: Vec[i64] = [10, 20, 30];\n    print(str(v[5]));'), 'utf8');
    const raTree = runMing(['run', pAt, '--tree']);
    const raWasm = runMing(['run', pAt]);
    check('CLI --tree / 默认(wasm 路径)越界消息一致且含 glue 同文', raTree.status === 101 && raWasm.status === 101
      && raTree.stderr.includes(eAt.message) && raWasm.stderr.split('\n')[0].replace(/^.*: error M4003\[[^\]]+\]: /, '') === raTree.stderr.split('\n')[0].replace(/^.*: error M4003\[[^\]]+\]: /, ''),
      `tree=${raTree.stderr.split('\n')[0]} wasm=${raWasm.stderr.split('\n')[0]}`);
  }

  console.log('[9] 无 eligible 函数 → 具名错误且不落盘半成品');
  {
    const noSrc = 'fn main() with io { print("hi"); }\n';
    const noFile = path.join(TMP, 'noel.ming');
    fs.writeFileSync(noFile, noSrc, 'utf8');
    const noCheck = new Checker(noFile, () => noSrc).run();
    const noCompiled = compile(noCheck);
    const e = grab(() => renderWebTarget({ check: noCheck, compiled: noCompiled }));
    check('renderWebTarget 抛 WebTargetError(MING_WEB_E_NO_ELIGIBLE)', e && e.name === 'WebTargetError' && e.code === 'MING_WEB_E_NO_ELIGIBLE' && e.message === WEB_NO_ELIGIBLE_MSG,
      e ? `${e.name}/${e.code}: ${e.message}` : 'no error');
    check('错误消息含中文具名指引', !!e && e.message.includes('web 目标:') && e.message.includes('没有 wasm 可资格函数'));
    const noOut = path.join(TMP, 'noel-out');
    const e2 = grab(() => buildWebTarget({ check: noCheck, compiled: noCompiled, outDir: noOut }));
    check('buildWebTarget 同样抛错且不创建输出目录(无半成品)', e2 && e2.code === 'MING_WEB_E_NO_ELIGIBLE' && !fs.existsSync(noOut));
  }

  console.log('[10] 模拟 DOM:boot() / window.MingWeb / 表单提交');
  {
    const fake = makeFakeCard(fn('fib').exportName, ['10']);
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    let api = null;
    let bootErr = null;
    try {
      globalThis.document = fake.doc;
      globalThis.window = {};
      api = glue1.boot();
    } catch (e) {
      bootErr = e;
    }
    check('boot() 在浏览器式环境挂载 window.MingWeb = { call, functions, ready }', !bootErr && api && globalThis.window.MingWeb === api
      && typeof api.call === 'function' && typeof api.callRaw === 'function' && Array.isArray(api.functions) && api.functions.length === 5
      && api.ready && typeof api.ready.then === 'function', bootErr ? String(bootErr.stack || bootErr) : 'shape mismatch');
    let resolved = null;
    if (api) resolved = await api.ready;
    check('MingWeb.ready resolve 到 api 且 api.call 可用', resolved === api && api.call('fib', [10]) === '55' && api.call('greet', ['web']) === 'hi web');
    fake.values[0] = '10';
    fake.submit({ preventDefault() {} });
    check('UI 表单提交调用 wasm 并写入结果区域', fake.out.textContent === '55' && fake.card.attrs['data-status'] === 'ok' && fake.err.hidden === true && fake.out.attrs['data-state'] === 'ok',
      `out=${JSON.stringify(fake.out.textContent)} err=${JSON.stringify(fake.err.textContent)}`);
    fake.values[0] = 'abc';
    fake.submit({ preventDefault() {} });
    check('UI 输入错误显示到错误区域且不抛到页面', fake.card.attrs['data-status'] === 'err' && fake.err.hidden === false && fake.err.textContent.includes('MING_WEB_E_ARG') && fake.out.textContent === '—',
      `err=${JSON.stringify(fake.err.textContent)}`);
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    if (prevDoc === undefined) delete globalThis.document;
    if (prevWin === undefined) delete globalThis.window;
    check('清理模拟 DOM 后 document/window 恢复 undefined', typeof document === 'undefined' && typeof window === 'undefined');
  }

  console.log('[11] 模块 API 表面');
  {
    check('WEB_TARGET_VERSION / renderWebTarget / buildWebTarget / formatWebManifest / webExportList 均已导出',
      WEB_TARGET_VERSION === 1 && typeof renderWebTarget === 'function' && typeof buildWebTarget === 'function'
      && typeof formatWebManifest === 'function' && typeof webExportList === 'function');
    check('formatWebManifest 确定性(键序固定、2 空格缩进、尾换行)', formatWebManifest({ b: 1, a: 2 }) === '{\n  "b": 1,\n  "a": 2\n}\n');
    const r0 = renderWebTarget({ check: exCheck, compiled: exCompiled, title: TITLE });
    check('renderWebTarget 返回 { html, glue, wasm:Uint8Array, programJson }', typeof r0.html === 'string' && typeof r0.glue === 'string'
      && r0.wasm instanceof Uint8Array && typeof r0.programJson === 'string' && r0.programJson === formatWebManifest(r0.manifest));
    const noOutdir = grab(() => buildWebTarget({ check: exCheck, compiled: exCompiled }));
    check('buildWebTarget 缺 outDir → 具名错误 MING_WEB_E_OUTDIR', noOutdir && noOutdir.code === 'MING_WEB_E_OUTDIR');
    check('renderWebTarget 未改原 compiled.spans(无副作用)', (() => {
      const before = exCompiled.spans.length;
      renderWebTarget({ check: exCheck, compiled: exCompiled, title: TITLE });
      return exCompiled.spans.length === before;
    })());
  }

  console.log('[12] P4-4 wasm imports 裁剪 / 扫描器 / stub / fullRuntime');
  {
    const EXPECTED_USED = [
      ['examples/web_fib.ming', ['tick', 'str_const', 'str_cat', 'str_len', 'ming_alloc', 'frame_push', 'frame_pop', 'panic_m4002_op', 'panic_m4004_op']],
      ['examples/web_strings.ming', ['tick', 'str_const', 'str_cat', 'str_len', 'str_from_i64', 'str_from_f64', 'ming_alloc']],
      ['examples/web_math.ming', ['tick', 'math_hypot', 'math_min', 'math_max', 'math_pi', 'panic_m4002_op']],
      ['examples/web_containers.ming', ['tick', 'map_get_i64', 'panic_m4003', 'vecstr_get']],
    ];
    const rendered = {};
    for (const [rel, expected] of EXPECTED_USED) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      const ck = new Checker(rel, () => src).run();
      const cp = compile(ck);
      const r = renderWebTarget({ check: ck, compiled: cp, title: 'TreeShake ' + rel });
      const scan = scanWasmImports(r.wasm);
      rendered[rel] = { r, scan };
      check(`${rel}: scanWasmImports used 集合 = 预期 ${expected.length} 项`, scan.ok && !scan.fallback
        && JSON.stringify([...scan.used].sort()) === JSON.stringify([...expected].sort()),
      JSON.stringify(scan.used));
    }
    const fibR = rendered['examples/web_fib.ming'].r;
    check('web_fib 裁剪 glue 含已用处理器(含 str_cat/panic_m4002_op)且省未用处理器(Math.sinh/toUpperCase/map 缺键)',
      fibR.glue.includes('strTable.push(strAt(a) + strAt(b))') && fibR.glue.includes("'整数' + opStr")
        && !fibR.glue.includes('Math.sinh') && !fibR.glue.includes('.toUpperCase()') && !fibR.glue.includes('map 中不存在键'),
      `len=${fibR.glue.length}`);
    const mathR = rendered['examples/web_math.ming'].r;
    check('web_math 裁剪 glue 直接内联 math 映射(Math.hypot/min/max/PI)且无 MATH_SPECS',
      mathR.glue.includes('math_hypot: Math.hypot') && mathR.glue.includes('math_min: Math.min')
        && mathR.glue.includes('math_max: Math.max') && mathR.glue.includes('return Math.PI')
        && !mathR.glue.includes('MATH_SPECS') && !mathR.glue.includes('Math.sinh'),
      `len=${mathR.glue.length}`);
    check('四示例裁剪 glue 均无 MATH_SPECS 且省略未用 math/res 处理器',
      Object.values(rendered).every(({ r }) => !r.glue.includes('MATH_SPECS') && !r.glue.includes('Math.log10') && !r.glue.includes('Result 句柄')));
    const impNamesOrdered = impList.map((i) => i.name);
    const rtKeys = Object.keys(rt.imports);
    check('runtime.imports 保留 86 键且顺序 = wasm import 节规范序', rtKeys.length === 86
      && JSON.stringify(rtKeys) === JSON.stringify(impNamesOrdered), `keys=${rtKeys.length} orderMatch=${JSON.stringify(rtKeys) === JSON.stringify(impNamesOrdered)}`);
    const stubMath = grab(() => rt.imports.math_sinh());
    const stubNonMath = grab(() => rt.imports.str_upper());
    check('未用 math 导入为可调用 stub,调用抛 MING_WEB_E_IMPORT', stubMath && stubMath.name === 'MingWebError' && stubMath.code === 'MING_WEB_E_IMPORT',
      stubMath ? `${stubMath.name}/${stubMath.code}: ${stubMath.message}` : 'no error');
    check('未用非 math 导入为可调用 stub,调用抛 MING_WEB_E_IMPORT', stubNonMath && stubNonMath.name === 'MingWebError' && stubNonMath.code === 'MING_WEB_E_IMPORT',
      stubNonMath ? `${stubNonMath.name}/${stubNonMath.code}: ${stubNonMath.message}` : 'no error');

    const full = renderWebTarget({ check: exCheck, compiled: exCompiled, title: fibR.manifest.title, fullRuntime: true });
    check('fullRuntime glue 恢复全部处理器(Math.sinh/toUpperCase/map 缺键)且无 MATH_SPECS',
      full.glue.includes('Math.sinh') && full.glue.includes('.toUpperCase()') && full.glue.includes('map 中不存在键')
        && !full.glue.includes('MATH_SPECS'), `len=${full.glue.length}`);
    const fullDir = path.join(TMP, 'full-runtime');
    fs.mkdirSync(fullDir, { recursive: true });
    const fullGluePath = path.join(fullDir, 'ming-web.js');
    fs.writeFileSync(fullGluePath, full.glue, 'utf8');
    const glueFull = await importGlue(fullGluePath);
    const rtFull = glueFull.createRuntime(full.wasm);
    const mathMapOk = MATH_IMPORTS.every(([n, fn]) => {
      const got = rtFull.imports['math_' + n];
      if (n === 'pi' || n === 'e') return typeof got === 'function' && got() === fn();
      return got === fn;
    });
    check('fullRuntime 26/26 math 导入直接映射逐项一致(pi/e 零参常量)', mathMapOk && Object.keys(rtFull.imports).length === 86);
    check('fullRuntime 非 math 处理器非 stub(str_upper 可用且与裁剪运行时不是同一 stub)',
      rtFull.imports.str_upper !== rt.imports.str_upper && rtFull.imports.str_upper(0) === rtFull.strTable.length - 1
        && rtFull.call('fib', [10]) === '55', 'str_upper restore');
    check('裁剪仅改 glue:默认与 fullRuntime 的 app.wasm / program.json 逐字节相同',
      Buffer.compare(Buffer.from(fibR.wasm), Buffer.from(full.wasm)) === 0 && fibR.programJson === full.programJson
        && fibR.manifest.title === full.manifest.title);

    const wasmHeader = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
    const scTable = scanWasmImports(new Uint8Array([...wasmHeader, 0x04, 0x01, 0x00]));
    check('扫描器:table 节保守 fallback(ok:false,fallback:true)', !scTable.ok && scTable.fallback && /table/.test(scTable.reason),
      JSON.stringify({ ok: scTable.ok, fallback: scTable.fallback, reason: scTable.reason }));
    const scTrunc = scanWasmImports(new Uint8Array([...wasmHeader, 0x02, 0x0a, 0x01]));
    check('扫描器:截断/解析错误保守 fallback(不误判 used 为空)', !scTrunc.ok && scTrunc.fallback,
      JSON.stringify({ ok: scTrunc.ok, fallback: scTrunc.fallback, reason: scTrunc.reason }));

    // P4-A2: 直接测试 tree-shake fallback / unknown-import / valtype 0x63|0x64
    const ulebBytes = (n) => {
      const out = [];
      let v = n;
      do {
        let b = v & 0x7f;
        v >>>= 7;
        if (v) b |= 0x80;
        out.push(b);
      } while (v);
      return out;
    };
    const sec = (id, payload) => [id, ...ulebBytes(payload.length), ...payload];
    const nameBytes = (s) => [s.length, ...[...s].map((ch) => ch.charCodeAt(0))];
    const codeSec = (body) => sec(10, [1, ...ulebBytes(body.length), ...body]);
    const importSec = (name, kind, desc) => sec(2, [1, ...nameBytes('ming'), ...nameBytes(name), kind, ...desc]);
    const synthetic = (sections) => new Uint8Array([...wasmHeader, ...sections.flat()]);
    const codeCall0 = codeSec([0, 0x10, 0x00, 0x0b]);

    const tickBytes = synthetic([importSec('tick', 0, [0]), codeCall0]);
    const scTick = scanWasmImports(tickBytes);
    check('扫描器:直接 call 已知导入 tick → used=[tick]', scTick.ok && !scTick.fallback && JSON.stringify(scTick.used) === JSON.stringify(['tick']),
      JSON.stringify(scTick));
    const planTick = planWebRuntimeImports(tickBytes);
    check('planWebRuntimeImports:已知已用导入返回 usedNames=[tick] 且 fallback=false',
      !planTick.fallback && JSON.stringify(planTick.usedNames) === JSON.stringify(['tick']) && planTick.scan && planTick.scan.ok,
      JSON.stringify(planTick.usedNames));

    const unknownBytes = synthetic([importSec('bogus_import', 0, [0]), codeCall0]);
    const scUnknown = scanWasmImports(unknownBytes);
    check('扫描器:未知导入名仍如实进入 used(扫描器不丢信息)',
      scUnknown.ok && !scUnknown.fallback && JSON.stringify(scUnknown.used) === JSON.stringify(['bogus_import']), JSON.stringify(scUnknown.used));
    const eUnknown = grab(() => planWebRuntimeImports(unknownBytes));
    check('planWebRuntimeImports:未知已用导入 fail-closed WebTargetError(MING_WEB_E_IMPORT),不静默挂 stub',
      eUnknown && eUnknown.name === 'WebTargetError' && eUnknown.code === 'MING_WEB_E_IMPORT' && eUnknown.message.includes('bogus_import'),
      eUnknown ? `${eUnknown.name}/${eUnknown.code}: ${eUnknown.message}` : 'no error');
    const eUnknownMath = grab(() => planWebRuntimeImports(synthetic([importSec('math_bogus', 0, [0]), codeCall0])));
    check('planWebRuntimeImports:未知 math_ 导入同样 fail-closed MING_WEB_E_IMPORT',
      eUnknownMath && eUnknownMath.name === 'WebTargetError' && eUnknownMath.code === 'MING_WEB_E_IMPORT' && eUnknownMath.message.includes('math_bogus'),
      eUnknownMath ? `${eUnknownMath.name}/${eUnknownMath.code}: ${eUnknownMath.message}` : 'no error');

    const callIndirectBytes = synthetic([codeSec([0, 0x41, 0x00, 0x11, 0x00, 0x00, 0x0b])]);
    const scCallIndirect = scanWasmImports(callIndirectBytes);
    check('扫描器:call_indirect 指令保守 fallback(具名原因)',
      !scCallIndirect.ok && scCallIndirect.fallback && /call_indirect/.test(scCallIndirect.reason),
      JSON.stringify({ ok: scCallIndirect.ok, fallback: scCallIndirect.fallback, reason: scCallIndirect.reason }));
    const planCallIndirect = planWebRuntimeImports(callIndirectBytes);
    check('planWebRuntimeImports:call_indirect fallback → usedNames=null(回落完整运行时)',
      planCallIndirect.fallback && planCallIndirect.usedNames === null && planCallIndirect.scan && planCallIndirect.scan.fallback,
      JSON.stringify({ fallback: planCallIndirect.fallback, usedNames: planCallIndirect.usedNames }));
    const tableInstrBytes = synthetic([codeSec([0, 0x41, 0x00, 0x25, 0x00, 0x0b])]);
    const scTableInstr = scanWasmImports(tableInstrBytes);
    check('扫描器:table.get 指令保守 fallback',
      !scTableInstr.ok && scTableInstr.fallback && /table/.test(scTableInstr.reason),
      JSON.stringify({ ok: scTableInstr.ok, fallback: scTableInstr.fallback, reason: scTableInstr.reason }));
    const scTableImport = scanWasmImports(synthetic([importSec('tbl', 1, [0x70, 0x00, 0x01])]));
    check('扫描器:table 导入保守 fallback',
      !scTableImport.ok && scTableImport.fallback && /table/.test(scTableImport.reason),
      JSON.stringify({ ok: scTableImport.ok, fallback: scTableImport.fallback, reason: scTableImport.reason }));
    const scElement = scanWasmImports(synthetic([sec(9, [0])]));
    check('扫描器:element 节保守 fallback',
      !scElement.ok && scElement.fallback && /element/.test(scElement.reason),
      JSON.stringify({ ok: scElement.ok, fallback: scElement.fallback, reason: scElement.reason }));

    const planFull = planWebRuntimeImports(new Uint8Array([0xde, 0xad]), { fullRuntime: true });
    check('planWebRuntimeImports:fullRuntime:true 不扫描即保留完整运行时(usedNames=null)',
      planFull.usedNames === null && planFull.fallback === false && planFull.scan === null, JSON.stringify(planFull));

    const scLocal63 = scanWasmImports(synthetic([codeSec([1, 1, 0x63, 0x70, 0x0b])]));
    check('扫描器:locals valtype 0x63 显式拒绝 fallback(具名 valtype/0x63)',
      !scLocal63.ok && scLocal63.fallback && /valtype 0x63/.test(scLocal63.reason) && /locals/.test(scLocal63.reason),
      JSON.stringify({ ok: scLocal63.ok, fallback: scLocal63.fallback, reason: scLocal63.reason }));
    const scLocal64 = scanWasmImports(synthetic([codeSec([1, 1, 0x64, 0x70, 0x0b])]));
    check('扫描器:locals valtype 0x64 显式拒绝 fallback',
      !scLocal64.ok && scLocal64.fallback && /valtype 0x64/.test(scLocal64.reason) && /locals/.test(scLocal64.reason),
      JSON.stringify({ ok: scLocal64.ok, fallback: scLocal64.fallback, reason: scLocal64.reason }));
    const scLocalI64 = scanWasmImports(synthetic([codeSec([1, 1, 0x7e, 0x0b])]));
    check('扫描器:locals 数值 valtype 0x7e 仍正常解析(不误拒)',
      scLocalI64.ok && !scLocalI64.fallback && scLocalI64.used.length === 0,
      JSON.stringify({ ok: scLocalI64.ok, fallback: scLocalI64.fallback, reason: scLocalI64.reason }));
    const scSelect63 = scanWasmImports(synthetic([codeSec([0, 0x41, 0x00, 0x41, 0x00, 0x41, 0x00, 0x1c, 0x01, 0x63, 0x70, 0x0b])]));
    check('扫描器:typed select valtype 0x63 显式拒绝 fallback',
      !scSelect63.ok && scSelect63.fallback && /valtype 0x63/.test(scSelect63.reason) && /typed select/.test(scSelect63.reason),
      JSON.stringify({ ok: scSelect63.ok, fallback: scSelect63.fallback, reason: scSelect63.reason }));
    const scBlock64 = scanWasmImports(synthetic([codeSec([0, 0x02, 0x64, 0x70, 0x0b, 0x0b])]));
    check('扫描器:blocktype valtype 0x64 显式拒绝 fallback',
      !scBlock64.ok && scBlock64.fallback && /valtype 0x64/.test(scBlock64.reason) && /blocktype/.test(scBlock64.reason),
      JSON.stringify({ ok: scBlock64.ok, fallback: scBlock64.fallback, reason: scBlock64.reason }));
    const scGlobal63 = scanWasmImports(synthetic([importSec('g', 3, [0x63, 0x70, 0x00])]));
    check('扫描器:global 导入 valtype 0x63 显式拒绝 fallback',
      !scGlobal63.ok && scGlobal63.fallback && /valtype 0x63/.test(scGlobal63.reason) && /global import/.test(scGlobal63.reason),
      JSON.stringify({ ok: scGlobal63.ok, fallback: scGlobal63.fallback, reason: scGlobal63.reason }));
    const scGlobalI64 = scanWasmImports(synthetic([importSec('g', 3, [0x7e, 0x00])]));
    check('扫描器:global 导入数值 valtype 0x7e 仍正常解析',
      scGlobalI64.ok && !scGlobalI64.fallback && scGlobalI64.imports.some((i) => i.kind === 'global'),
      JSON.stringify({ ok: scGlobalI64.ok, fallback: scGlobalI64.fallback, reason: scGlobalI64.reason }));
    const scF64Cmp = scanWasmImports(synthetic([codeSec([0, 0x44, 0, 0, 0, 0, 0, 0, 0, 0, 0x63, 0x44, 0, 0, 0, 0, 0, 0, 0, 0, 0x64, 0x0b])]));
    check('扫描器:指令流 0x63/0x64(f64.lt/gt 数值 opcode)不被误拒',
      scF64Cmp.ok && !scF64Cmp.fallback,
      JSON.stringify({ ok: scF64Cmp.ok, fallback: scF64Cmp.fallback, reason: scF64Cmp.reason }));
  }
}

let mainErr = null;
try {
  await main();
} catch (e) {
  mainErr = e;
  failed++;
  console.error('  ✗ 未捕获异常:', e && e.stack ? e.stack : e);
} finally {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* best effort */ }
}

console.log(`Web 测试: ${passed} 通过, ${failed} 失败`);
if (mainErr) console.error('失败原因:', mainErr.message);
if (failed > 0) process.exit(1);
process.exit(0);
