// src/webtarget.js — C2 Web 目标(plan §26.4):把 wasm-eligible 纯函数打包成离线可用的 Web 页面。
//
// 构建期 Node 模块(可读写文件);生成的 ming-web.js / index.html 里的运行时是纯浏览器 JS
// (零 Node API、零外网/CDN、无 eval)。产物确定性:不写时间戳/随机,同一输入 → 逐字节相同。
//
// 资格单一事实来源 = src/wasm.js 的 analyzeEligibility / tryCompileWasm(与 VM 严格一致)。
// 子集边界:仅 wasm-eligible 纯函数(i64/u64/f64/str 标量及 wasm 已支持的 Vec/Map 形参;Vec/Map 返回值当前 wasm 发射期拒绝);
// 含 io/fs/net/ffi/unsafe/asm、闭包/lambda、本地函数、契约(requires/ensures)、窄型 let 等形态
// 不在 wasm 机会集合中 → 在 program.json 中标记 wasm:false。main with io 不参与导出。
//
// API:
//   WEB_TARGET_VERSION                 产物协议版本(1)
//   webExportList(check, compiled)     所有函数的导出元数据(源码声明序,wasm true/false)
//   renderWebTarget({check, compiled, title?, mingVersion?}) → { html, glue, wasm, programJson, manifest }
//   buildWebTarget({check, compiled, outDir, title?, mingVersion?}) → 写 4 个文件并返回 { files, manifest }
//   formatWebManifest(manifest)        稳定格式的 program.json 文本(2 空格缩进 + 换行)
// 约定:check = new Checker(...).run() 的结果(含 modules);compiled = compile(check)。

import * as fs from 'node:fs';
import * as path from 'node:path';
import { analyzeEligibility, tryCompileWasm, MATH_IMPORTS } from './wasm.js';

export const WEB_TARGET_VERSION = 1;
export const WEB_FILES = ['index.html', 'ming-web.js', 'program.json', 'app.wasm'];
export const WEB_NO_ELIGIBLE_MSG = 'web 目标: 程序没有 wasm 可资格函数(需要纯数值/str 函数;无 io/fs/net)';
export const WEB_DEFAULT_TITLE = 'Ming Web 目标';

export class WebTargetError extends Error {
  constructor(message, code = 'MING_WEB_TARGET') {
    super(message);
    this.name = 'WebTargetError';
    this.code = code;
  }
}

export function readMingVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    return String(pkg.version ?? '0.0.0');
  } catch {
    return '0.0.0';
  }
}

// checker 类型 → 人类可读类型标签(同时是 program.json 的 params/ret 字符串)
export function typeLabel(t) {
  if (!t || typeof t !== 'object') return '?';
  switch (t.k) {
    case 'int': {
      if (t.bits !== 64) return `${t.signed === false ? 'u' : 'i'}${t.bits ?? '?'}`;
      return t.signed === false ? 'u64' : 'i64';
    }
    case 'float': return `f${t.bits ?? 64}`;
    case 'str': return 'str';
    case 'bool': return 'bool';
    case 'unit': return 'unit';
    case 'vec': return `Vec[${typeLabel(t.el)}]`;
    case 'map': return `Map[${typeLabel(t.kt)}, ${typeLabel(t.vt)}]`;
    case 'opt': return `Option[${typeLabel(t.el)}]`;
    case 'res': return `Result[${typeLabel(t.ok)}, ${typeLabel(t.err)}]`;
    case 'untrusted': return `Untrusted[${typeLabel(t.el)}]`;
    case 'future': return `Future[${typeLabel(t.el)}]`;
    case 'tuple': return `(${(t.ts ?? t.elts ?? []).map(typeLabel).join(', ')})`;
    default: return typeof t.k === 'string' ? t.k : '?';
  }
}

// 所有函数(按 compiled.functions = 源码声明序)的导出元数据。
// wasm:true 的条目携带 exportName('m'+fnIdx,与 wasm.js emitModule 的导出名一致)与参数/返回类型。
export function webExportList(check, compiled, preEligible = null) {
  if (!compiled || !Array.isArray(compiled.functions)) {
    throw new WebTargetError('web 目标: 缺少编译产物 compiled.functions');
  }
  const eligible = preEligible instanceof Map ? preEligible : analyzeEligibility(check, compiled);
  const out = [];
  const fns = compiled.functions;
  for (let i = 0; i < fns.length; i++) {
    const f = fns[i];
    if (!f) continue;
    const sig = f.entry?.sig;
    const params = (sig?.params ?? []).map((p) => typeLabel(p.type));
    const paramNames = (sig?.params ?? []).map((p, k) => (p.name !== undefined ? String(p.name) : `arg${k}`));
    const ret = sig?.ret ? typeLabel(sig.ret) : 'unit';
    const info = eligible.get(i);
    if (info) {
      out.push({
        name: String(f.name ?? `m${i}`),
        wasm: true,
        exportName: info.exportName,
        fnIndex: i,
        nParams: info.nParams,
        params,
        paramNames,
        ret,
      });
    } else {
      out.push({
        name: String(f.name ?? `m${i}`),
        wasm: false,
        reason: '不在 wasm 机会集合',
        fnIndex: i,
        nParams: f.nParams ?? params.length,
        params,
        paramNames,
        ret,
      });
    }
  }
  return out;
}

export function formatWebManifest(manifest) {
  return JSON.stringify(manifest, null, 2) + '\n';
}

// 把 JSON 安全嵌进 JS(含内联 <script>):转义 `<` `>` `&` 及 U+2028/U+2029。
function safeJsJson(v) {
  return JSON.stringify(v).replace(/[<>&\u2028\u2029]/g, (ch) => {
    switch (ch) {
      case '<': return '\\u003c';
      case '>': return '\\u003e';
      case '&': return '\\u0026';
      case '\u2028': return '\\u2028';
      default: return '\\u2029';
    }
  });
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

// 60 个非 math 导入的真实处理器(名称与 src/wasm.js 导入表一致;顺序按 wasm 导入节规范序,math 26 项在渲染期插入).
// 注意:这些函数不由本模块直接调用;渲染期只取 Function.prototype.toString() 嵌入 createRuntimeCore 内部,
// 届时闭包局部(state/strTable/objTable/spanAt/keyStr/strAt/objAt/MingWebError/Vint/Vfloat/Vstr/Vvec/Vmap/
// chargeAlloc/ensureMem/mingAllocRaw/wasmFrames/paramTop/memory)才存在。
// 因此函数体严禁引用本模块作用域变量,也不得出现 HTML 注释或脚本结束标记字样。
const WEB_IMPORT_IMPLS = {
  tick: () => {
    state.steps += 50;
    if (state.steps > state.maxSteps) {
      throw new MingWebError('M4001', '执行步数超过上限 ' + state.maxSteps + '(可能是死循环;用 --max-steps 调整)', null);
    }
    if ((state.steps & 16383) < 50) {
      if (state.maxMs !== Infinity && Date.now() - state.runStart >= state.maxMs) {
        throw new MingWebError('M4012', '执行时间超过上限 ' + state.maxMs + 'ms(用 --max-ms 调整)', null);
      }
    }
  },
  panic_m4002: (spanIdx) => {
    throw new MingWebError('M4002', '整数运算溢出/移位越界', spanAt(spanIdx));
  },
  panic_m4004: (spanIdx) => {
    throw new MingWebError('M4004', '整数除零', spanAt(spanIdx));
  },
  str_const: (off) => {
    const h = strTable.length;
    strTable.push(strAt(off));
    return h;
  },
  str_cat: (a, b) => {
    const h = strTable.length;
    strTable.push(strAt(a) + strAt(b));
    return h;
  },
  str_eq: (a, b) => (strTable[Number(a)] === strTable[Number(b)] ? 1 : 0),
  str_len: (h) => BigInt([...strAt(h)].length),
  vec_new: () => { const h = objTable.length; objTable.push(Vvec([])); return h; },
  vec_len: (h) => {
    const o = objAt(h);
    return BigInt(o && o.a ? o.a.length : 0);
  },
  vec_get_i64: (h, i) => {
    const o = objAt(h);
    const a = (o && o.a) || [];
    const idx = Number(i);
    if (!Number.isInteger(idx) || idx < 0 || idx >= a.length) {
      throw new MingWebError('M4003', '索引越界:长度 ' + a.length + ',访问 ' + idx + '(用 .get(i) 返回 Option)', null);
    }
    const el = a[idx];
    if (!el || el.t !== 'int') throw new MingWebError('M4001', '内部错误:vec 元素类型', null);
    return BigInt(el.v);
  },
  vec_get_f64: (h, i) => {
    const o = objAt(h);
    const a = (o && o.a) || [];
    const idx = Number(i);
    if (!Number.isInteger(idx) || idx < 0 || idx >= a.length) {
      throw new MingWebError('M4003', '索引越界:长度 ' + a.length + ',访问 ' + idx, null);
    }
    const el = a[idx];
    if (!el || el.t !== 'float') throw new MingWebError('M4001', '内部错误:vec 元素类型', null);
    return el.v;
  },
  vec_get_str: (h, i) => {
    const o = objAt(h);
    const a = (o && o.a) || [];
    const idx = Number(i);
    if (!Number.isInteger(idx) || idx < 0 || idx >= a.length) {
      throw new MingWebError('M4003', '索引越界:长度 ' + a.length + ',访问 ' + idx, null);
    }
    const el = a[idx];
    if (!el || el.t !== 'str') throw new MingWebError('M4001', '内部错误:vec 元素类型', null);
    strTable.push(el.v);
    return strTable.length - 1;
  },
  vec_push_i64: (h, v) => { const o = objAt(h); if (o && o.a) o.a.push(Vint(BigInt(v), 64, true)); },
  vec_push_f64: (h, v) => { const o = objAt(h); if (o && o.a) o.a.push(Vfloat(v)); },
  vec_push_str: (h, sh) => { const o = objAt(h); if (o && o.a) o.a.push(Vstr(strAt(sh))); },
  map_new: () => { const h = objTable.length; objTable.push(Vmap(new Map())); return h; },
  map_len: (h) => {
    const o = objAt(h);
    return BigInt(o && o.m ? o.m.size : 0);
  },
  map_get_i64: (h, kh, spanIdx) => {
    const o = objAt(h);
    const m = (o && o.m) || new Map();
    const k = keyStr(kh);
    if (!m.has(k)) throw new MingWebError('M4007', 'map 中不存在键 ' + debugStr(Vstr(k)) + '(用 .get(k) 返回 Option)', spanAt(spanIdx));
    return BigInt(m.get(k).v);
  },
  map_get_f64: (h, kh, spanIdx) => {
    const o = objAt(h);
    const m = (o && o.m) || new Map();
    const k = keyStr(kh);
    if (!m.has(k)) throw new MingWebError('M4007', 'map 中不存在键 ' + debugStr(Vstr(k)) + '(用 .get(k) 返回 Option)', spanAt(spanIdx));
    return m.get(k).v;
  },
  map_get_str: (h, kh, spanIdx) => {
    const o = objAt(h);
    const m = (o && o.m) || new Map();
    const k = keyStr(kh);
    if (!m.has(k)) throw new MingWebError('M4007', 'map 中不存在键 ' + debugStr(Vstr(k)) + '(用 .get(k) 返回 Option)', spanAt(spanIdx));
    strTable.push(m.get(k).v);
    return strTable.length - 1;
  },
  map_set_i64: (h, kh, v) => { const o = objAt(h); if (o && o.m) o.m.set(keyStr(kh), Vint(BigInt(v), 64, true)); },
  map_set_f64: (h, kh, v) => { const o = objAt(h); if (o && o.m) o.m.set(keyStr(kh), Vfloat(v)); },
  map_set_str: (h, kh, sh) => { const o = objAt(h); if (o && o.m) o.m.set(keyStr(kh), Vstr(strAt(sh))); },
  ming_grow: (ptr, newBytes) => {
    const p = Number(ptr);
    const dv0 = new DataView(memory.buffer);
    const len = Number(dv0.getBigInt64(p, true));
    const block = Number(newBytes);
    const newTop = mingAllocRaw(block, true);
    ensureMem(newTop + block);
    const dv = new DataView(memory.buffer);
    const capElems = Math.floor((block - 16) / 8);
    dv.setBigInt64(newTop, BigInt(len), true);
    dv.setBigInt64(newTop + 8, BigInt(capElems), true);
    if (len > 0) {
      const buf = new Uint8Array(memory.buffer);
      buf.set(buf.slice(p + 16, p + 16 + len * 8), newTop + 16);
    }
    return newTop;
  },
  str_from_i64: (v) => { strTable.push(BigInt(v).toString()); return strTable.length - 1; },
  str_from_f64: (v) => { strTable.push(floatStrOf(v)); return strTable.length - 1; },
  str_from_bool: (v) => { strTable.push(v ? 'true' : 'false'); return strTable.length - 1; },
  str_lt: (a, b) => (strAt(a) < strAt(b) ? 1 : 0),
  str_le: (a, b) => (strAt(a) <= strAt(b) ? 1 : 0),
  str_gt: (a, b) => (strAt(a) > strAt(b) ? 1 : 0),
  str_ge: (a, b) => (strAt(a) >= strAt(b) ? 1 : 0),
  str_trim: (h) => { strTable.push(strAt(h).trim()); return strTable.length - 1; },
  str_trim_start: (h) => { strTable.push(strAt(h).replace(/^\s+/, '')); return strTable.length - 1; },
  str_trim_end: (h) => { strTable.push(strAt(h).replace(/\s+$/, '')); return strTable.length - 1; },
  str_upper: (h) => { strTable.push(strAt(h).toUpperCase()); return strTable.length - 1; },
  str_lower: (h) => { strTable.push(strAt(h).toLowerCase()); return strTable.length - 1; },
  str_replace: (h, a, b) => { strTable.push(strAt(h).split(strAt(a)).join(strAt(b))); return strTable.length - 1; },
  str_contains: (h, a) => (strAt(h).includes(strAt(a)) ? 1 : 0),
  str_starts: (h, a) => (strAt(h).startsWith(strAt(a)) ? 1 : 0),
  str_ends: (h, a) => (strAt(h).endsWith(strAt(a)) ? 1 : 0),
  map_key_at: (h, i) => {
    const o = objAt(h);
    const m = (o && o.m) || new Map();
    const keys = [...m.keys()];
    const idx = Number(i);
    if (!Number.isInteger(idx) || idx < 0 || idx >= keys.length) {
      throw new MingWebError('M4003', 'map 迭代越界:长度 ' + keys.length + ',访问 ' + idx, null);
    }
    strTable.push(keys[idx]);
    return strTable.length - 1;
  },
  ming_alloc: (nBytes, spanIdx) => {
    const n = Number(nBytes);
    chargeAlloc(n, spanAt(spanIdx));
    const top = (paramTop + 7) & ~7;
    ensureMem(top + n);
    paramTop = top + n;
    return top;
  },
  ming_copy_vec: (ptr) => {
    const p = Number(ptr);
    const dv0 = new DataView(memory.buffer);
    const len = Number(dv0.getBigInt64(p, true));
    const block = 16 + len * 8;
    const newTop = mingAllocRaw(block, false);
    ensureMem(newTop + block);
    const dv = new DataView(memory.buffer);
    dv.setBigInt64(newTop, BigInt(len), true);
    dv.setBigInt64(newTop + 8, BigInt(len), true);
    if (len > 0) {
      const buf = new Uint8Array(memory.buffer);
      buf.set(buf.slice(p + 16, p + 16 + len * 8), newTop + 16);
    }
    return newTop;
  },
  panic_m4003: (spanIdx, idx, len) => {
    throw new MingWebError('M4003', '索引越界:长度 ' + len + ',访问 ' + idx + '(用 .get(i) 返回 Option)', spanAt(spanIdx));
  },
  panic_m4003w: (spanIdx, idx, len) => {
    throw new MingWebError('M4003', '索引越界:长度 ' + len + ',访问 ' + idx, spanAt(spanIdx));
  },
  panic_m4006: (spanIdx) => {
    throw new MingWebError('M4006', '对 None 调用 unwrap()', spanAt(spanIdx));
  },
  ming_alloc_elem: (nElems, spanIdx) => {
    const n = Number(nElems);
    chargeAlloc(n, spanAt(spanIdx));
    return mingAllocRaw(16 + n * 8, false);
  },
  panic_expect: (spanIdx, strIdx) => {
    throw new MingWebError('M4006', 'expect 失败: ' + strAt(strIdx), spanAt(spanIdx));
  },
  map_has: (h, kh) => {
    const o = objAt(h);
    const m = (o && o.m) || new Map();
    return m.has(keyStr(kh)) ? 1 : 0;
  },
  vecstr_get: (h, i, spanIdx) => {
    const o = objAt(h);
    const a = (o && o.a) || [];
    const idx = Number(i);
    if (!Number.isInteger(idx) || idx < 0 || idx >= a.length) {
      throw new MingWebError('M4003', '索引越界:长度 ' + a.length + ',访问 ' + idx + '(用 .get(i) 返回 Option)', spanAt(spanIdx));
    }
    const el = a[idx];
    if (!el || el.t !== 'str') throw new MingWebError('M4001', '内部错误:vec 元素类型', null);
    strTable.push(el.v);
    return strTable.length - 1;
  },
  res_new_i64: (isErr, isU64, v) => {
    const pv = Number(isU64) ? Vint(BigInt.asUintN(64, v), 64, false) : Vint(v, 64, true);
    objTable.push({ t: 'enum', def: 'builtin-res', tag: Number(isErr) ? 'Err' : 'Ok', vals: [pv] });
    return objTable.length - 1;
  },
  res_new_f64: (isErr, v) => {
    objTable.push({ t: 'enum', def: 'builtin-res', tag: Number(isErr) ? 'Err' : 'Ok', vals: [Vfloat(v)] });
    return objTable.length - 1;
  },
  res_new_str: (isErr, sh) => {
    objTable.push({ t: 'enum', def: 'builtin-res', tag: Number(isErr) ? 'Err' : 'Ok', vals: [Vstr(strAt(sh))] });
    return objTable.length - 1;
  },
  res_unwrap_i64: (h, spanIdx, isExpect) => {
    const v = objTable[Number(h)];
    if (!v || v.def !== 'builtin-res') throw new MingWebError('M4001', '内部错误:Result 句柄', null);
    if (v.tag === 'Ok') return BigInt(v.vals[0].v);
    throw new MingWebError('M4006', Number(isExpect) ? 'expect 失败: ' + v.vals[0].v : '对 Err(' + displayStr(v.vals[0]) + ') 调用 unwrap()', spanAt(spanIdx));
  },
  res_unwrap_f64: (h, spanIdx, isExpect) => {
    const v = objTable[Number(h)];
    if (!v || v.def !== 'builtin-res') throw new MingWebError('M4001', '内部错误:Result 句柄', null);
    if (v.tag === 'Ok') return Number(v.vals[0].v);
    throw new MingWebError('M4006', Number(isExpect) ? 'expect 失败: ' + v.vals[0].v : '对 Err(' + displayStr(v.vals[0]) + ') 调用 unwrap()', spanAt(spanIdx));
  },
  res_unwrap_str: (h, spanIdx, isExpect) => {
    const v = objTable[Number(h)];
    if (!v || v.def !== 'builtin-res') throw new MingWebError('M4001', '内部错误:Result 句柄', null);
    if (v.tag === 'Ok') {
      strTable.push(v.vals[0].v);
      return strTable.length - 1;
    }
    throw new MingWebError('M4006', Number(isExpect) ? 'expect 失败: ' + v.vals[0].v : '对 Err(' + displayStr(v.vals[0]) + ') 调用 unwrap()', spanAt(spanIdx));
  },
  frame_push: (fnIdx, spanIdx) => {
    wasmFrames.push({ fnIdx: Number(fnIdx), span: spanAt(spanIdx) });
  },
  frame_pop: () => { wasmFrames.pop(); },
  panic_m4002_op: (a, b, op, kind, spanIdx) => {
    const opStr = { 42: '*', 43: '+', 45: '-', 47: '/', 60: '<<', 62: '>>' }[op] || '?';
    const u = (x) => BigInt.asUintN(64, x);
    let msg;
    if (kind === 0) msg = '整数' + opStr + '溢出:' + a + ' ' + opStr + ' ' + b + ' 超出 i64 范围';
    else if (kind === 1) msg = '整数' + opStr + '溢出:' + u(a) + ' ' + opStr + ' ' + u(b) + ' 超出 i64u 范围';
    else if (kind === 2) msg = '整数除法溢出:' + a + ' / ' + b;
    else if (kind === 3) msg = '移位位数 ' + b + ' 越界(必须在 0..63)';
    else if (kind === 4) msg = '移位位数 ' + u(b) + ' 越界(必须在 0..63)';
    else msg = '整数取负溢出:-' + a + ' 超出范围';
    throw new MingWebError('M4002', msg, spanAt(spanIdx));
  },
  panic_m4004_op: (a, kind, spanIdx) => {
    const u = (x) => BigInt.asUintN(64, x);
    let msg;
    if (kind === 0) msg = '整数除零:' + a + ' / 0';
    else if (kind === 1) msg = '整数取模零:' + a + ' % 0';
    else if (kind === 2) msg = '整数除零:' + u(a) + ' / 0';
    else msg = '整数取模零:' + u(a) + ' % 0';
    throw new MingWebError('M4004', msg, spanAt(spanIdx));
  },
};

// math 导入映射与 src/wasm.js MATH_IMPORTS 同源(ln → Math.log 等;pi/e 零参常量取 Math.PI/Math.E),直接内联发射。
const WEB_MATH_DIRECT = new Map(MATH_IMPORTS.map(([n, fn]) => [n, n === 'pi' ? 'Math.PI' : (n === 'e' ? 'Math.E' : 'Math.' + fn.name)]));

// 规范导入序 = src/wasm.js emitModule 导入节顺序(tick/panic_m4002/panic_m4004, math 26, 其余 57)。
const WEB_IMPORT_CANONICAL = (() => {
  const nonMath = Object.keys(WEB_IMPORT_IMPLS);
  return [...nonMath.slice(0, 3), ...MATH_IMPORTS.map(([n]) => 'math_' + n), ...nonMath.slice(3)];
})();

const RUNTIME_IMPORT_MARKER = '/*__MING_WEB_IMPORT_IMPLS__*/';

// ============================================================================
// wasm 导入使用扫描(P4-4):解析 wasm 节/导入表/代码节指令,收集直接 call(0x10)
// 命中的导入名。自包含(不依赖 src/wasm.js 内部);保守原则:未知操作码/前缀、
// table、call_indirect、解析错误 → fallback:true,调用方回落完整运行时;
// 绝不把已使用的导入当作 stub。导出供测试/工具检查实际使用集合。
// ============================================================================
function readUleb(bytes, st, end) {
  let result = 0;
  let shift = 0;
  for (let i = 0; i < 5; i++) {
    if (st.pos >= end) throw new Error('uleb 越界');
    const b = bytes[st.pos++];
    result += (b & 0x7f) * (2 ** shift);
    if ((b & 0x80) === 0) return result;
    shift += 7;
  }
  throw new Error('uleb 过长');
}

function skipSleb(bytes, st, end) {
  for (let i = 0; i < 10; i++) {
    if (st.pos >= end) throw new Error('sleb 越界');
    if ((bytes[st.pos++] & 0x80) === 0) return;
  }
  throw new Error('sleb 过长');
}

function readWasmName(bytes, st, end) {
  const len = readUleb(bytes, st, end);
  if (st.pos + len > end) throw new Error('名称越界');
  const s = Buffer.from(bytes.subarray(st.pos, st.pos + len)).toString('utf8');
  st.pos += len;
  return s;
}

function skipWasmLimits(bytes, st, end) {
  const flags = readUleb(bytes, st, end);
  readUleb(bytes, st, end);
  if (flags & 1) readUleb(bytes, st, end);
}

// valtype 位置出现 0x63/0x64(引用类型 ref null ht / ref ht,后跟 heaptype)时显式拒绝:
// 扫描器只支持单字节数值/向量 valtype(0x7f..0x7b/0x70/0x6f);引用类型会让后续长度/指令
// 游标错位,保守 fallback 到完整运行时。注意指令流里的 0x63/0x64 是数值 opcode(f64.lt/gt),
// 不在本检查范围。
function readValtype(bytes, st, end, ctx) {
  if (st.pos >= end) throw new Error(ctx + ' valtype 越界');
  const b = bytes[st.pos++];
  if (b === 0x63 || b === 0x64) {
    throw new Error('引用类型 valtype 0x' + b.toString(16) + '(' + ctx + ')');
  }
  return b;
}

function skipBlocktype(bytes, st, end) {
  if (st.pos >= end) throw new Error('blocktype 越界');
  const b = bytes[st.pos];
  if (b === 0x63 || b === 0x64) {
    throw new Error('引用类型 valtype 0x' + b.toString(16) + '(blocktype)');
  }
  skipSleb(bytes, st, end);
}

const WASM_SIMPLE_OPS = new Set([0x00, 0x01, 0x05, 0x0b, 0x0f, 0x1a, 0x1b]);

function scanWasmInstrs(bytes, st, end, funcImports, usedSet) {
  while (st.pos < end) {
    const op = bytes[st.pos++];
    if (op === 0x10) {
      const idx = readUleb(bytes, st, end);
      if (idx < funcImports.length) usedSet.add(funcImports[idx]);
      continue;
    }
    if (op >= 0x02 && op <= 0x04) { skipBlocktype(bytes, st, end); continue; } // block/loop/if blocktype
    if (op === 0x0c || op === 0x0d) { readUleb(bytes, st, end); continue; } // br/br_if
    if (op === 0x0e) { // br_table: vec(labelidx) + default
      const n = readUleb(bytes, st, end);
      if (n > end - st.pos) throw new Error('br_table 越界');
      for (let i = 0; i <= n; i++) readUleb(bytes, st, end);
      continue;
    }
    if (op === 0x11) throw new Error('call_indirect');
    if (op === 0x1c) { // typed select: vec(valtype)
      const n = readUleb(bytes, st, end);
      if (n > end - st.pos) throw new Error('typed select 越界');
      for (let i = 0; i < n; i++) readValtype(bytes, st, end, 'typed select');
      continue;
    }
    if (op >= 0x20 && op <= 0x24) { readUleb(bytes, st, end); continue; } // local.*/global.*
    if (op === 0x25 || op === 0x26) throw new Error('table 指令');
    if (op >= 0x28 && op <= 0x3e) { // memarg(align, offset)
      const align = readUleb(bytes, st, end);
      if (align & 0x40) throw new Error('multi-memory memarg');
      readUleb(bytes, st, end);
      continue;
    }
    if (op === 0x3f || op === 0x40) { readUleb(bytes, st, end); continue; } // memory.size/grow
    if (op === 0x41 || op === 0x42) { skipSleb(bytes, st, end); continue; } // i32/i64.const
    if (op === 0x43) { if (st.pos + 4 > end) throw new Error('f32.const 越界'); st.pos += 4; continue; }
    if (op === 0x44) { if (st.pos + 8 > end) throw new Error('f64.const 越界'); st.pos += 8; continue; }
    if (op >= 0x45 && op <= 0xc4) continue; // 数值/比较/转换/符号扩展(无立即数)
    if (op >= 0xd0 && op <= 0xd6) { // 引用指令(ref.null heaptype / ref.func / br_on_null...)
      if (op === 0xd0) skipSleb(bytes, st, end);
      else if (op === 0xd2 || op === 0xd5 || op === 0xd6) readUleb(bytes, st, end);
      continue;
    }
    if (op === 0xfc) {
      const sub = readUleb(bytes, st, end);
      if (sub <= 7) continue; // trunc_sat
      if (sub === 8) { readUleb(bytes, st, end); readUleb(bytes, st, end); continue; } // memory.init(dataidx, memidx)
      if (sub === 9) { readUleb(bytes, st, end); continue; } // data.drop
      if (sub === 10) { readUleb(bytes, st, end); readUleb(bytes, st, end); continue; } // memory.copy
      if (sub === 11) { readUleb(bytes, st, end); continue; } // memory.fill
      if (sub >= 12 && sub <= 17) throw new Error('table 指令(bulk)');
      throw new Error('未知 0xfc 子操作码 ' + sub);
    }
    if (op === 0xfd) throw new Error('simd 前缀 0xfd');
    if (op === 0xfe) throw new Error('threads 前缀 0xfe');
    if (op === 0xfb) throw new Error('gc 前缀 0xfb');
    if (WASM_SIMPLE_OPS.has(op)) continue;
    throw new Error('未知操作码 0x' + op.toString(16));
  }
}

export function scanWasmImports(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || []);
  const imports = [];
  const funcImports = [];
  const usedSet = new Set();
  try {
    if (bytes.length < 8 || bytes[0] !== 0 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
      throw new Error('wasm 魔数无效');
    }
    if (bytes[4] !== 1 || bytes[5] !== 0 || bytes[6] !== 0 || bytes[7] !== 0) throw new Error('wasm 版本无效');
    const st = { pos: 8 };
    let codeSeen = false;
    while (st.pos < bytes.length) {
      const id = bytes[st.pos++];
      if (id > 12) throw new Error('未知 section id ' + id);
      const size = readUleb(bytes, st, bytes.length);
      const secEnd = st.pos + size;
      if (secEnd > bytes.length) throw new Error('section 越界');
      if (id === 2) { // import section
        if (codeSeen) throw new Error('import 节在 code 节之后');
        const count = readUleb(bytes, st, secEnd);
        for (let i = 0; i < count; i++) {
          const module = readWasmName(bytes, st, secEnd);
          const name = readWasmName(bytes, st, secEnd);
          if (st.pos >= secEnd) throw new Error('import kind 越界');
          const kind = bytes[st.pos++];
          if (kind === 0) {
            readUleb(bytes, st, secEnd);
            imports.push({ module, name, kind: 'func' });
            funcImports.push(name);
          } else if (kind === 1) {
            throw new Error('table 导入');
          } else if (kind === 2) {
            skipWasmLimits(bytes, st, secEnd);
            imports.push({ module, name, kind: 'memory' });
          } else if (kind === 3) {
            readValtype(bytes, st, secEnd, 'global import');
            if (st.pos >= secEnd) throw new Error('global 导入越界');
            st.pos++; // mutability
            imports.push({ module, name, kind: 'global' });
          } else if (kind === 4) {
            if (st.pos >= secEnd) throw new Error('tag 导入越界');
            st.pos++;
            readUleb(bytes, st, secEnd);
            imports.push({ module, name, kind: 'tag' });
          } else {
            throw new Error('未知导入 kind ' + kind);
          }
        }
        if (st.pos !== secEnd) throw new Error('import section 尾随字节');
      } else if (id === 4) {
        throw new Error('table 节');
      } else if (id === 9) {
        throw new Error('element 节');
      } else if (id === 10) { // code section
        codeSeen = true;
        const count = readUleb(bytes, st, secEnd);
        for (let i = 0; i < count; i++) {
          const bodySize = readUleb(bytes, st, secEnd);
          const bodyEnd = st.pos + bodySize;
          if (bodyEnd > secEnd) throw new Error('code body 越界');
          const bst = { pos: st.pos };
          const localGroups = readUleb(bytes, bst, bodyEnd);
          for (let g = 0; g < localGroups; g++) {
            readUleb(bytes, bst, bodyEnd);
            readValtype(bytes, bst, bodyEnd, 'locals');
          }
          scanWasmInstrs(bytes, bst, bodyEnd, funcImports, usedSet);
          if (bst.pos !== bodyEnd) throw new Error('code body 尾随字节');
          st.pos = bodyEnd;
        }
        if (st.pos !== secEnd) throw new Error('code section 尾随字节');
      } else {
        st.pos = secEnd;
      }
    }
    const used = [];
    const seen = new Set();
    for (const n of funcImports) {
      if (usedSet.has(n) && !seen.has(n)) { seen.add(n); used.push(n); }
    }
    return { ok: true, fallback: false, reason: null, imports, funcImports, used };
  } catch (e) {
    return { ok: false, fallback: true, reason: e && e.message ? e.message : String(e), imports, funcImports, used: [] };
  }
}

// 渲染期导入规划(P4-A2 提为导出纯函数,便于直接测试 fallback/未知导入分支):
// - fullRuntime:true → usedNames:null 完整运行时(不扫描);
// - 扫描失败/保守 fallback → usedNames:null 完整运行时;
// - 已用导入必须存在于实现表,否则 WebTargetError(MING_WEB_E_IMPORT)(绝不静默挂 stub)。
export function planWebRuntimeImports(wasmBytes, { fullRuntime = false } = {}) {
  if (fullRuntime) return { usedNames: null, fallback: false, scan: null };
  const scan = scanWasmImports(wasmBytes);
  if (!scan.ok || scan.fallback) return { usedNames: null, fallback: true, scan };
  for (const n of scan.used) {
    const known = n.startsWith('math_')
      ? WEB_MATH_DIRECT.has(n.slice(5))
      : Object.prototype.hasOwnProperty.call(WEB_IMPORT_IMPLS, n);
    if (!known) {
      throw new WebTargetError('web 目标: 实际 wasm 使用了运行时未实现的导入 ' + n, 'MING_WEB_E_IMPORT');
    }
  }
  return { usedNames: scan.used, fallback: false, scan };
}

// ============================================================================
// 浏览器运行时(纯 JS,自包含)。注意:本函数经 Function.prototype.toString()
// 原样嵌入生成的 ming-web.js 与 index.html —— 函数体内严禁引用模块作用域变量,
// 只能使用 config 与浏览器/JS 全局;也不得出现 HTML 注释/脚本结束标记字样。
// ============================================================================
function mingWebRuntimeBundle(config) {
  'use strict';
  const PROGRAM = config.PROGRAM || null;
  const STR_CONSTS = config.STR_CONSTS || [];
  const WASM_BASE64 = config.WASM_BASE64 || '';
  const VERSION = 1;
  const I64_MIN = -(2n ** 63n);
  const I64_MAX = 2n ** 63n - 1n;
  const U64_MAX = 2n ** 64n - 1n;

  class MingWebError extends Error {
    constructor(code, message, span) {
      super(message);
      this.name = 'MingWebError';
      this.code = code;
      this.span = span || null;
    }
    toString() {
      return this.code ? this.code + ': ' + this.message : this.message;
    }
  }

  function formatError(e) {
    if (e === null || e === undefined) return String(e);
    if (e.code) return e.code + ': ' + (e.message || String(e));
    return String(e.message || e);
  }

  // 纯 JS base64 解码(不依赖 atob/Buffer;Node 与浏览器通用)
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function b64ToBytes(b64) {
    const clean = String(b64 || '').replace(/[^A-Za-z0-9+/=]/g, '');
    const out = [];
    let buf = 0;
    let bits = 0;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean.charAt(i);
      if (ch === '=') break;
      const v = B64.indexOf(ch);
      if (v < 0) continue;
      buf = (buf << 6) | v;
      bits += 6;
      while (bits >= 8) {
        bits -= 8;
        out.push((buf >> bits) & 0xff);
      }
      buf = bits > 0 ? buf & ((1 << bits) - 1) : 0;
    }
    return new Uint8Array(out);
  }

  // ---------- 最小 Ming 值模型(与 interp.js 的 V 语义对齐;不参与编译面) ----------
  function Vint(v, bits, signed) {
    return { t: 'int', bits: bits || 64, signed: signed !== false, v: typeof v === 'bigint' ? v : BigInt(v) };
  }
  function Vfloat(v) { return { t: 'float', bits: 64, v: Number(v) }; }
  function Vstr(v) { return { t: 'str', v: String(v) }; }
  function Vvec(a) { return { t: 'vec', a: a || [] }; }
  function Vmap(m) { return { t: 'map', m: m || new Map() }; }

  function floatStr(x) {
    if (Number.isNaN(x)) return 'NaN';
    if (x === Infinity) return 'Infinity';
    if (x === -Infinity) return '-Infinity';
    if (Number.isInteger(x) && Math.abs(x) < 1e21) return x.toFixed(1);
    return String(x);
  }

  function debugStr(v) {
    if (!v) return '?';
    switch (v.t) {
      case 'int': return v.v.toString();
      case 'float': return floatStr(v.v);
      case 'bool': return v.v ? 'true' : 'false';
      case 'str': return '"' + v.v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t') + '"';
      case 'unit': return '()';
      case 'vec': return '[' + v.a.map(debugStr).join(', ') + ']';
      case 'map': return '{' + [...v.m.entries()].map(([k, val]) => debugStr(Vstr(k)) + ': ' + debugStr(val)).join(', ') + '}';
      case 'enum': return v.vals.length ? v.tag + '(' + v.vals.map(debugStr).join(', ') + ')' : v.tag;
      default: return '?';
    }
  }

  function displayStr(v) {
    if (!v) return '?';
    switch (v.t) {
      case 'int': return v.v.toString();
      case 'float': return floatStr(v.v);
      case 'bool': return v.v ? 'true' : 'false';
      case 'str': return v.v;
      case 'unit': return '()';
      case 'enum': return v.vals.length ? v.tag + '(' + v.vals.map(displayStr).join(', ') + ')' : v.tag;
      default: return debugStr(v);
    }
  }

  function deepCopyV(v) {
    if (!v || typeof v !== 'object') return v;
    if (v.t === 'vec') return { t: 'vec', a: v.a.map(deepCopyV) };
    if (v.t === 'map') {
      const m = new Map();
      for (const [k, x] of v.m) m.set(k, deepCopyV(x));
      return { t: 'map', m };
    }
    if (v.t === 'enum') return { t: 'enum', def: v.def, tag: v.tag, vals: v.vals.map(deepCopyV) };
    return v;
  }

  function vecElemOf(rt) {
    if (rt === 'Vec[i64]') return 'i64';
    if (rt === 'Vec[f64]') return 'f64';
    if (rt === 'Vec[str]') return 'str';
    return null;
  }
  function isMapType(rt) {
    return typeof rt === 'string' && rt.length > 5 && rt.slice(0, 4) === 'Map[' && rt.charAt(rt.length - 1) === ']';
  }
  function mapValType(rt) {
    const inner = rt.slice(4, -1);
    const comma = inner.indexOf(',');
    return comma >= 0 ? inner.slice(comma + 1).trim() : inner.trim();
  }

  function createRuntimeCore(wasmBytes, options) {
    options = options || {};
    const bytes = wasmBytes instanceof Uint8Array ? wasmBytes : new Uint8Array(wasmBytes || []);
    const program = options.program || PROGRAM;
    const strTable = [];
    const initialConsts = options.strConsts !== undefined ? options.strConsts : STR_CONSTS;
    for (let i = 0; i < initialConsts.length; i++) strTable.push(String(initialConsts[i]));
    const objTable = [];
    const spans = options.spans || [];
    const state = {
      steps: 0,
      allocBytes: 0,
      maxSteps: options.maxSteps !== undefined ? options.maxSteps : Infinity,
      maxAlloc: options.maxAlloc !== undefined ? options.maxAlloc : 268435456,
      maxMs: options.maxMs !== undefined ? options.maxMs : 600000,
      runStart: Date.now(),
    };
    let memory = null;
    let exportsObj = null;
    let paramTop = 0;
    const wasmFrames = [];

    const spanAt = (idx) => (spans[Number(idx)] !== undefined ? spans[Number(idx)] : null);
    const keyStr = (kh) => (strTable[Number(kh)] !== undefined ? strTable[Number(kh)] : '');
    const objAt = (h) => objTable[Number(h)];
    const strAt = (h) => (strTable[Number(h)] !== undefined ? strTable[Number(h)] : '');
    const floatStrOf = floatStr;

    function chargeAlloc(n, span) {
      if (n <= 0) return;
      state.allocBytes += n;
      if (state.allocBytes > state.maxAlloc) {
        throw new MingWebError('M4011', '内存配额超限:累计分配 ' + state.allocBytes + ' 超过上限 ' + state.maxAlloc + '(用 --max-alloc 调整)', span);
      }
    }

    function ensureMem(need) {
      const cur = memory.buffer.byteLength;
      if (need > cur) memory.grow(Math.ceil((need - cur) / 65536));
    }

    function mingAllocRaw(n, charge) {
      const top = (paramTop + 7) & ~7;
      if (charge) chargeAlloc(n, null);
      ensureMem(top + n);
      paramTop = top + n;
      return top;
    }

    function stubImport() {
      throw new MingWebError('MING_WEB_E_IMPORT', 'web 目标: 该运行时已按实际 wasm imports 裁剪,调用了未包含的导入(fullRuntime 模式包含全部实现)', null);
    }
    const imports = {};
    /*__MING_WEB_IMPORT_IMPLS__*/

    let mod;
    try {
      mod = new WebAssembly.Module(bytes);
    } catch (e) {
      throw new MingWebError('MING_WEB_E_WASM', 'wasm 模块无效: ' + (e && e.message ? e.message : String(e)), null);
    }
    const inst = new WebAssembly.Instance(mod, { ming: imports });
    exportsObj = inst.exports;
    memory = exportsObj.mem;
    if (!memory) throw new MingWebError('MING_WEB_E_WASM', 'wasm 模块缺少内存导出 mem', null);

    function wasmWriteVecNum(v, kind) {
      const a = v.a || [];
      const blockBytes = 16 + a.length * 8;
      const ptr = mingAllocRaw(blockBytes, false);
      ensureMem(ptr + blockBytes);
      const dv = new DataView(memory.buffer);
      dv.setBigInt64(ptr, BigInt(a.length), true);
      dv.setBigInt64(ptr + 8, BigInt(a.length), true);
      for (let i = 0; i < a.length; i++) {
        if (kind === 'float' || kind === 'f64') dv.setFloat64(ptr + 16 + 8 * i, Number(a[i].v), true);
        else dv.setBigInt64(ptr + 16 + 8 * i, BigInt(a[i].v), true);
      }
      return ptr;
    }

    function hostArgError(msg) {
      return new MingWebError('MING_WEB_E_ARG', msg, null);
    }

    function parseIntArg(v, name, signed) {
      const ty = signed ? 'i64' : 'u64';
      let b;
      if (typeof v === 'bigint') b = v;
      else if (typeof v === 'number') {
        if (!Number.isInteger(v)) throw hostArgError('参数 ' + name + ' 需要整数(' + ty + '),收到 ' + String(v));
        if (!Number.isSafeInteger(v)) throw hostArgError('参数 ' + name + ' 超出 JS 安全整数范围,请用字符串或 BigInt 传入');
        b = BigInt(v);
      } else if (typeof v === 'string') {
        const s = v.trim();
        if (!/^[+-]?[0-9]+$/.test(s)) throw hostArgError('参数 ' + name + ' 需要整数(' + ty + '),收到 "' + v + '"');
        b = BigInt(s);
      } else {
        throw hostArgError('参数 ' + name + ' 需要整数(' + ty + ')');
      }
      if (signed) {
        if (b < I64_MIN || b > I64_MAX) throw hostArgError('参数 ' + name + ' 超出 i64 范围: ' + b.toString());
        return b;
      }
      if (b < 0n || b > U64_MAX) throw hostArgError('参数 ' + name + ' 超出 u64 范围: ' + b.toString());
      return BigInt.asIntN(64, b);
    }

    function parseFloatArg(v, name) {
      if (typeof v === 'number') return v;
      if (typeof v === 'bigint') return Number(v);
      if (typeof v === 'string') {
        const s = v.trim();
        if (s === '') throw hostArgError('参数 ' + name + ' 需要浮点数(f64),收到空串');
        const n = Number(s);
        if (Number.isNaN(n) && !/^[+-]?nan$/i.test(s)) throw hostArgError('参数 ' + name + ' 需要浮点数(f64),收到 "' + v + '"');
        return n;
      }
      throw hostArgError('参数 ' + name + ' 需要浮点数(f64)');
    }

    function parseStrArg(v, name) {
      if (typeof v === 'string') return v;
      throw hostArgError('参数 ' + name + ' 需要字符串(str)');
    }

    function parseArrayArg(v, name) {
      if (Array.isArray(v)) return v;
      if (typeof v === 'string') {
        const s = v.trim();
        if (s === '') return [];
        try {
          const parsed = JSON.parse(s);
          if (Array.isArray(parsed)) return parsed;
        } catch (e) { /* fallthrough */ }
        throw hostArgError('参数 ' + name + ' 需要 JSON 数组,收到 "' + v + '"');
      }
      throw hostArgError('参数 ' + name + ' 需要数组');
    }

    function parseObjectArg(v, name) {
      if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Map)) return v;
      if (typeof v === 'string') {
        const s = v.trim();
        try {
          const parsed = JSON.parse(s);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
        } catch (e) { /* fallthrough */ }
        throw hostArgError('参数 ' + name + ' 需要 JSON 对象,收到 "' + v + '"');
      }
      throw hostArgError('参数 ' + name + ' 需要对象');
    }

    function rawFromReturn(rt, raw) {
      if (rt === 'unit' || rt === undefined || rt === null) return null;
      if (rt === 'i64') return BigInt(raw);
      if (rt === 'u64') return BigInt.asUintN(64, raw);
      if (rt === 'f64') return Number(raw);
      if (rt === 'bool') return !!raw;
      if (rt === 'str') return strAt(raw);
      const ve = vecElemOf(rt);
      if (ve === 'i64' || ve === 'f64') {
        const p = Number(raw);
        const dv = new DataView(memory.buffer);
        const len = Number(dv.getBigInt64(p, true));
        const out = [];
        for (let i = 0; i < len; i++) {
          if (ve === 'f64') out.push(dv.getFloat64(p + 16 + 8 * i, true));
          else out.push(dv.getBigInt64(p + 16 + 8 * i, true));
        }
        return out;
      }
      if (ve === 'str') {
        const o = objTable[Number(raw)];
        const a = (o && o.a) || [];
        return a.map((el) => (el && el.t === 'str' ? el.v : ''));
      }
      if (isMapType(rt)) {
        const o = objTable[Number(raw)];
        const m = (o && o.m) || new Map();
        const vt = mapValType(rt);
        const out = new Map();
        for (const [k, val] of m) {
          if (vt === 'i64' || vt === 'u64') out.set(k, BigInt(val.v));
          else if (vt === 'f64') out.set(k, Number(val.v));
          else out.set(k, val && val.v !== undefined ? String(val.v) : '');
        }
        return out;
      }
      return raw;
    }

    function formatRawReturn(rt, val) {
      if (rt === 'unit' || rt === undefined || rt === null) return '()';
      if (rt === 'i64' || rt === 'u64') return val.toString();
      if (rt === 'f64') return floatStr(val);
      if (rt === 'bool') return val ? 'true' : 'false';
      if (rt === 'str') return val;
      const ve = vecElemOf(rt);
      if (ve === 'i64') return '[' + val.map((x) => x.toString()).join(', ') + ']';
      if (ve === 'f64') return '[' + val.map((x) => floatStr(x)).join(', ') + ']';
      if (ve === 'str') return '[' + val.map((x) => debugStr(Vstr(x))).join(', ') + ']';
      if (isMapType(rt)) {
        const vt = mapValType(rt);
        const parts = [];
        for (const [k, v] of val) {
          let vs;
          if (vt === 'i64' || vt === 'u64') vs = v.toString();
          else if (vt === 'f64') vs = floatStr(v);
          else vs = debugStr(Vstr(v));
          parts.push(debugStr(Vstr(k)) + ': ' + vs);
        }
        return '{' + parts.join(', ') + '}';
      }
      return String(val);
    }

    function findEntry(nameOrExport) {
      const fns = (program && program.functions) || [];
      for (let i = 0; i < fns.length; i++) {
        const f = fns[i];
        if (f && f.wasm && f.exportName === nameOrExport) return f;
      }
      for (let i = 0; i < fns.length; i++) {
        const f = fns[i];
        if (f && f.wasm && f.name === nameOrExport) return f;
      }
      return null;
    }

    function invoke(nameOrExport, args, rawMode) {
      const entry = findEntry(nameOrExport);
      if (!entry) {
        throw new MingWebError('MING_WEB_E_NOFUNC', 'web 目标: 没有名为 ' + String(nameOrExport) + ' 的 wasm 导出函数', null);
      }
      const fn = exportsObj[entry.exportName];
      if (typeof fn !== 'function') {
        throw new MingWebError('MING_WEB_E_EXPORT', 'web 目标: wasm 模块缺少导出 ' + entry.exportName, null);
      }
      const list = args === undefined || args === null ? [] : args;
      if (typeof list.length !== 'number' || typeof list === 'string') {
        throw new MingWebError('MING_WEB_E_ARGS', 'web 目标: ' + entry.name + ' 的实参必须是数组', null);
      }
      const n = entry.nParams || 0;
      if (list.length !== n) {
        throw new MingWebError('MING_WEB_E_ARGS', 'web 目标: ' + entry.name + ' 需要 ' + n + ' 个参数,实际 ' + list.length + ' 个', null);
      }
      const ptypes = entry.params || [];
      const pnames = entry.paramNames || [];
      const wasmArgs = [];
      const savedTop = paramTop;
      try {
        for (let i = 0; i < n; i++) {
          const pt = ptypes[i];
          const pname = pnames[i] || ('#' + (i + 1));
          const a = list[i];
          if (pt === 'f64') { wasmArgs.push(parseFloatArg(a, pname)); continue; }
          if (pt === 'str') { strTable.push(parseStrArg(a, pname)); wasmArgs.push(strTable.length - 1); continue; }
          if (pt === 'i64' || pt === 'u64') { wasmArgs.push(parseIntArg(a, pname, pt === 'i64')); continue; }
          const ve = vecElemOf(pt);
          if (ve === 'i64' || ve === 'f64') {
            const arr = parseArrayArg(a, pname);
            const vals = arr.map((x) => (ve === 'f64' ? Vfloat(parseFloatArg(x, pname)) : Vint(parseIntArg(x, pname, true), 64, true)));
            wasmArgs.push(wasmWriteVecNum(Vvec(vals), ve === 'f64' ? 'float' : 'int'));
            continue;
          }
          if (ve === 'str') {
            const arr = parseArrayArg(a, pname);
            const vals = arr.map((x) => Vstr(parseStrArg(x, pname)));
            wasmArgs.push(objTable.length);
            objTable.push(Vvec(vals));
            continue;
          }
          if (isMapType(pt)) {
            const obj = parseObjectArg(a, pname);
            const vt = mapValType(pt);
            const m = new Map();
            const keys = Object.keys(obj);
            for (let k = 0; k < keys.length; k++) {
              const key = keys[k];
              const val = obj[key];
              if (vt === 'i64' || vt === 'u64') m.set(key, Vint(parseIntArg(val, pname + '.' + key, vt === 'i64'), 64, vt === 'i64'));
              else if (vt === 'f64') m.set(key, Vfloat(parseFloatArg(val, pname + '.' + key)));
              else m.set(key, Vstr(parseStrArg(val, pname + '.' + key)));
            }
            wasmArgs.push(objTable.length);
            objTable.push(Vmap(m));
            continue;
          }
          throw new MingWebError('MING_WEB_E_ARGS', 'web 目标: 暂不支持的参数类型 ' + pt + ' (' + entry.name + '.' + pname + ')', null);
        }
        let raw;
        try {
          raw = fn.apply(null, wasmArgs);
        } catch (e) {
          if (e instanceof MingWebError) throw e;
          throw new MingWebError('M4005', 'wasm 执行异常:' + (e && e.message ? e.message : String(e)), null);
        }
        const rt = entry.ret || 'unit';
        const val = rawFromReturn(rt, raw);
        return rawMode ? val : formatRawReturn(rt, val);
      } finally {
        paramTop = savedTop;
      }
    }

    function call(nameOrExport, args) { return invoke(nameOrExport, args, false); }
    function callRaw(nameOrExport, args) { return invoke(nameOrExport, args, true); }

    return {
      version: VERSION,
      exports: exportsObj,
      imports: imports,
      memory: memory,
      program: program,
      functions: (program && program.functions) || [],
      strTable: strTable,
      objTable: objTable,
      wasmFrames: wasmFrames,
      call: call,
      callRaw: callRaw,
      callExport: call,
    };
  }

  function attachUi(rt, program) {
    const api = {
      version: VERSION,
      runtime: rt,
      functions: (program && program.functions) || [],
      call: function (name, args) { return rt.call(name, args); },
      callRaw: function (name, args) { return rt.callRaw(name, args); },
      ready: null,
    };
    api.ready = Promise.resolve(api);
    if (typeof document === 'undefined') return api;
    const cards = document.querySelectorAll('[data-ming-fn]');
    for (let ci = 0; ci < cards.length; ci++) {
      (function (card) {
        const exportName = card.getAttribute('data-ming-fn');
        const form = card.querySelector('form[data-ming-form]');
        const out = card.querySelector('[data-result]');
        const errBox = card.querySelector('[data-error]');
        if (!form) return;
        form.addEventListener('submit', function (ev) {
          if (ev && ev.preventDefault) ev.preventDefault();
          const inputs = form.querySelectorAll('[data-arg]');
          const args = [];
          for (let i = 0; i < inputs.length; i++) args.push(inputs[i].value);
          try {
            const value = rt.call(exportName, args);
            if (out) { out.textContent = value; out.setAttribute('data-state', 'ok'); }
            if (errBox) { errBox.textContent = ''; errBox.hidden = true; }
            card.setAttribute('data-status', 'ok');
          } catch (e) {
            const msg = formatError(e);
            if (out) { out.textContent = '—'; out.setAttribute('data-state', 'err'); }
            if (errBox) { errBox.textContent = msg; errBox.hidden = false; }
            card.setAttribute('data-status', 'err');
          }
        });
      })(cards[ci]);
    }
    return api;
  }

  function boot() {
    if (typeof document === 'undefined') return null;
    const rt = createRuntimeCore(b64ToBytes(WASM_BASE64), { program: PROGRAM, strConsts: STR_CONSTS });
    const api = attachUi(rt, PROGRAM);
    if (typeof window !== 'undefined') window.MingWeb = api;
    return api;
  }

  function mergeOpts(options) {
    const o = {};
    if (options) {
      for (const k in options) {
        if (Object.prototype.hasOwnProperty.call(options, k)) o[k] = options[k];
      }
    }
    if (o.program === undefined && PROGRAM) o.program = PROGRAM;
    if (o.strConsts === undefined) o.strConsts = STR_CONSTS;
    return o;
  }

  return {
    VERSION: VERSION,
    Program: PROGRAM,
    strConsts: STR_CONSTS,
    wasmBase64: WASM_BASE64,
    b64ToBytes: b64ToBytes,
    formatError: formatError,
    createRuntime: function (wasmBytes, options) {
      return createRuntimeCore(wasmBytes, mergeOpts(options));
    },
    createEmbeddedRuntime: function (options) {
      return createRuntimeCore(b64ToBytes(WASM_BASE64), mergeOpts(options));
    },
    boot: boot,
    attachUi: attachUi,
  };
}

// ============================================================================
// 产物生成
// ============================================================================

function renderParamField(fn, idx, type, name) {
  const id = 'arg-' + fn.exportName + '-' + idx;
  const isNum = type === 'i64' || type === 'u64' || type === 'f64';
  if (isNum) {
    const isFloat = type === 'f64';
    const extra = type === 'u64' ? ' min="0"' : '';
    return `<label class="field" for="${escHtml(id)}"><span class="field-label">${escHtml(name)} <span class="ty">${escHtml(type)}</span></span>`
      + `<input id="${escHtml(id)}" data-arg="${idx}" name="arg${idx}" type="number" step="${isFloat ? 'any' : '1'}"${extra} value="0" inputmode="${isFloat ? 'decimal' : 'numeric'}" autocomplete="off" aria-label="${escHtml(name + ': ' + type)}"></label>`;
  }
  let ph = '文本';
  if (type.startsWith('Vec[')) ph = 'JSON 数组,如 [1,2,3]';
  else if (type.startsWith('Map[')) ph = 'JSON 对象,如 {"a":1}';
  return `<label class="field" for="${escHtml(id)}"><span class="field-label">${escHtml(name)} <span class="ty">${escHtml(type)}</span></span>`
    + `<input id="${escHtml(id)}" data-arg="${idx}" name="arg${idx}" type="text" value="" placeholder="${escHtml(ph)}" autocomplete="off" spellcheck="false" aria-label="${escHtml(name + ': ' + type)}"></label>`;
}

function renderFunctionCard(fn, idx) {
  const params = fn.params || [];
  const names = fn.paramNames || [];
  const sig = `${fn.name}(${params.map((t, i) => `${names[i] ?? `arg${i}`}: ${t}`).join(', ')}) -> ${fn.ret}`;
  const fields = params.map((t, i) => renderParamField(fn, i, t, names[i] ?? `arg${i}`)).join('\n        ');
  const formBody = params.length
    ? `\n        ${fields}\n        <div class="actions"><button type="submit">调用</button></div>\n      `
    : '\n        <p class="muted">此函数无参数。</p>\n        <div class="actions"><button type="submit">调用</button></div>\n      ';
  const desc = params.length
    ? `输入参数后点击「调用」;由浏览器内 wasm 直接计算并返回 <code>${escHtml(fn.ret)}</code>。`
    : `无参数纯函数;点击「调用」由浏览器内 wasm 直接计算并返回 <code>${escHtml(fn.ret)}</code>。`;
  const safeExp = escHtml(fn.exportName);
  return `      <section class="card" id="card-${safeExp}" data-ming-fn="${safeExp}" data-fn-index="${idx}">
        <div class="card-head">
          <h2><code class="fn">${escHtml(fn.name)}</code><span class="sig">${escHtml(sig)}</span></h2>
          <span class="badge" title="wasm 导出名 ${safeExp}">wasm · ${safeExp}</span>
        </div>
        <p class="desc">${desc}</p>
        <form class="run-form" data-ming-form novalidate>${formBody}</form>
        <div class="out"><span class="out-label">结果</span><output data-result data-state="idle">—</output></div>
        <div class="err" data-error role="alert" hidden></div>
      </section>`;
}

const HTML_STYLE = `
:root {
  color-scheme: light dark;
  --bg: #f6f7f9;
  --panel: #ffffff;
  --ink: #16181d;
  --muted: #5d6470;
  --line: #dfe3e9;
  --accent: #2f6fdf;
  --accent-ink: #ffffff;
  --ok: #17693a;
  --err: #b3261e;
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
    --accent-ink: #0b1220;
    --ok: #7ee2a8;
    --err: #ff8a80;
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
.wrap { max-width: 920px; margin: 0 auto; padding: 28px 18px 48px; }
.hero { margin-bottom: 22px; }
.kicker { margin: 0 0 6px; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
.hero h1 { margin: 0 0 8px; font-size: clamp(24px, 4vw, 36px); line-height: 1.2; word-break: break-word; }
.lede { margin: 0; color: var(--muted); max-width: 68ch; }
code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace; background: var(--code-bg); padding: .08em .35em; border-radius: 5px; font-size: .92em; }
.cards { display: grid; gap: 16px; }
.card { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 18px; }
.card-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.card-head h2 { margin: 0; font-size: 18px; font-weight: 650; display: flex; flex-wrap: wrap; align-items: baseline; gap: 10px; }
.card-head .fn { background: transparent; padding: 0; font-size: 18px; }
.card-head .sig { color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 13px; font-weight: 400; }
.badge { font-size: 12px; color: var(--muted); border: 1px solid var(--line); border-radius: 999px; padding: 1px 9px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.desc { margin: 0 0 12px; color: var(--muted); font-size: 14px; }
.run-form { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px; margin: 0 0 12px; }
.field { display: flex; flex-direction: column; gap: 4px; min-width: 150px; flex: 1 1 150px; }
.field-label { font-size: 12px; color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.field-label .ty { color: var(--muted); opacity: .8; }
.field input { width: 100%; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); color: var(--ink); font: inherit; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 14px; }
.field input:focus { outline: 2px solid var(--accent); outline-offset: 1px; border-color: var(--accent); }
.actions { display: flex; gap: 8px; }
button { padding: 8px 16px; border: 0; border-radius: 8px; background: var(--accent); color: var(--accent-ink); font: inherit; font-weight: 600; cursor: pointer; }
button:hover { filter: brightness(1.06); }
button:active { filter: brightness(.95); }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.out { display: flex; align-items: baseline; gap: 10px; background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 9px 12px; min-height: 40px; }
.out-label { font-size: 12px; color: var(--muted); flex: 0 0 auto; }
.out output { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 15px; white-space: pre-wrap; word-break: break-word; color: var(--ok); }
.out output[data-state="idle"] { color: var(--muted); }
.out output[data-state="err"] { color: var(--err); }
.err { margin-top: 8px; color: var(--err); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 13px; white-space: pre-wrap; word-break: break-word; }
.err[hidden] { display: none; }
.card[data-status="err"] { border-color: var(--err); }
.card[data-status="ok"] { border-color: var(--ok); }
.unexported { margin-top: 20px; background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 12px 18px; color: var(--muted); font-size: 14px; }
.unexported summary { cursor: pointer; color: var(--ink); font-weight: 600; }
.unexported ul { margin: 8px 0; padding-left: 20px; }
.unexported li { margin: 2px 0; }
.muted { color: var(--muted); font-size: 14px; }
.foot { margin-top: 26px; color: var(--muted); font-size: 12px; border-top: 1px solid var(--line); padding-top: 12px; }
.foot p { margin: 4px 0; }
`;

const WEB_RUNTIME_SOURCE = mingWebRuntimeBundle.toString();

// 生成 createRuntimeCore 内部的导入装配片段:全 86 键按 wasm.js 导入节规范序建立
// (WebAssembly.Instance 要求每个已声明导入可调用);usedNames=null → 完整运行时(全部实现),
// 否则只发射实际使用的处理器(math 直接映射 Math.*;其余取自 WEB_IMPORT_IMPLS),未用键挂 stubImport。
function buildImportSetupSource(usedNames) {
  const used = usedNames ? new Set(usedNames) : null;
  const entries = [];
  for (const key of WEB_IMPORT_CANONICAL) {
    if (used && !used.has(key)) continue;
    if (key.startsWith('math_')) {
      const base = key.slice(5);
      const direct = WEB_MATH_DIRECT.get(base);
      entries.push('      ' + key + ': ' + ((base === 'pi' || base === 'e') ? 'function () { return ' + direct + '; }' : direct));
    } else {
      entries.push('      ' + key + ': ' + WEB_IMPORT_IMPLS[key].toString());
    }
  }
  return [
    '    const __impl = {',
    entries.join(',\n'),
    '    };',
    '    const __names = ' + JSON.stringify(WEB_IMPORT_CANONICAL.join(' ')) + '.split(" ");',
    '    for (let i = 0; i < __names.length; i++) { const n = __names[i]; imports[n] = __impl[n] || stubImport; }',
  ].join('\n');
}

function buildRuntimeSource(usedNames) {
  // split(marker) + 字符串拼接(parts[0] + 装配片段 + parts[1]);直接拼接,不复用 String.replace 字符串替换(避免 $ 模式特殊语义)。
  const parts = WEB_RUNTIME_SOURCE.split(RUNTIME_IMPORT_MARKER);
  if (parts.length !== 2) {
    throw new WebTargetError('web 目标: 运行时模板导入标记缺失或重复', 'MING_WEB_E_IMPORT');
  }
  return parts[0] + buildImportSetupSource(usedNames) + parts[1];
}

function renderHtml({ manifest, wasmBase64, strConsts, runtimeSource }) {
  const title = String(manifest.title ?? WEB_DEFAULT_TITLE);
  const fns = manifest.functions || [];
  const wasmFns = fns.filter((f) => f.wasm);
  const otherFns = fns.filter((f) => !f.wasm);
  const cards = wasmFns.map((f, i) => renderFunctionCard(f, i)).join('\n');
  const hidden = otherFns.length
    ? `\n      <details class="unexported">\n        <summary>未导出到 Web 的函数(${otherFns.length})</summary>\n        <ul>\n${otherFns.map((f) => `          <li><code>${escHtml(f.name)}</code> — ${escHtml(f.reason || '不在 wasm 机会集合')} <span class="muted">(${escHtml(f.ret)})</span></li>`).join('\n')}\n        </ul>\n        <p class="muted">子集边界:仅 wasm-eligible 纯函数可导出;含 io/fs/net/ffi、闭包/lambda、本地函数、契约或窄型 let 等形态不在 wasm 机会集合中(详见 docs/web-target.md)。</p>\n      </details>`
    : '';
  const inlineScript = [
    '<script>',
    '(function () {',
    "'use strict';",
    `  const PROGRAM = ${safeJsJson(manifest)};`,
    `  const STR_CONSTS = ${safeJsJson(strConsts)};`,
    `  const WASM_BASE64 = ${JSON.stringify(wasmBase64)};`,
    `  const RUNTIME = (${runtimeSource})({ PROGRAM: PROGRAM, STR_CONSTS: STR_CONSTS, WASM_BASE64: WASM_BASE64 });`,
    '  RUNTIME.boot();',
    '})();',
    '</script>',
  ].join('\n');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="ming-web-target" content="${WEB_TARGET_VERSION}">
<meta name="ming-web-runtime" content="./ming-web.js">
<meta name="ming-web-program" content="./program.json">
<meta name="ming-web-wasm" content="./app.wasm">
<title>${escHtml(title)}</title>
<style>${HTML_STYLE}</style>
</head>
<body>
<main class="wrap">
  <header class="hero">
    <p class="kicker">Ming Web 目标 · v${WEB_TARGET_VERSION} · 离线自包含</p>
    <h1>${escHtml(title)}</h1>
    <p class="lede">本页由 <code>ming build --target web</code> 生成:wasm-eligible 纯函数在浏览器内直接执行(i64 / u64 / f64 / str),无外网依赖、无 CDN、无 eval。输入参数后点击「调用」即可。</p>
  </header>
  <section class="cards" aria-label="导出函数">
${cards}
  </section>${hidden}
  <footer class="foot">
    <p>Ming ${escHtml(manifest.ming)} · 导出 ${wasmFns.length} 个 wasm 函数 / 共 ${fns.length} 个函数 · 运行时与 Node 侧 VM 宿主语义一致(数值 / str / vec / map / panic / 配额)。</p>
    <p>文件:index.html(自包含) · ming-web.js(ESM 运行时,可与 app.wasm / program.json 一起托管) · app.wasm · program.json</p>
  </footer>
</main>
${inlineScript}
</body>
</html>
`;
}

function renderGlue({ manifest, wasmBase64, strConsts, runtimeSource }) {
  const lines = [
    '// ming-web.js — Ming Web 目标运行时(由 ming build --target web 生成;请勿手改)',
    '// 纯 ESM / 零 Node API / 无外网依赖。浏览器顶层自动 boot;Node 下 import 后调 createRuntime(bytes) 即可测试。',
    '',
    `const PROGRAM = ${safeJsJson(manifest)};`,
    `const STR_CONSTS = ${safeJsJson(strConsts)};`,
    `const WASM_BASE64 = ${JSON.stringify(wasmBase64)};`,
    '',
    `const RUNTIME = (${runtimeSource})({ PROGRAM: PROGRAM, STR_CONSTS: STR_CONSTS, WASM_BASE64: WASM_BASE64 });`,
    '',
    'export const WEB_TARGET_VERSION = RUNTIME.VERSION;',
    'export const program = RUNTIME.Program;',
    'export const functions = RUNTIME.Program ? RUNTIME.Program.functions : [];',
    'export const strConsts = RUNTIME.strConsts;',
    'export const wasmBase64 = RUNTIME.wasmBase64;',
    'export const b64ToBytes = RUNTIME.b64ToBytes;',
    'export const formatError = RUNTIME.formatError;',
    'export const createRuntime = RUNTIME.createRuntime;',
    'export const createEmbeddedRuntime = RUNTIME.createEmbeddedRuntime;',
    'export const boot = RUNTIME.boot;',
    'export const attachUi = RUNTIME.attachUi;',
    '',
    '// 浏览器环境自动启动(检测 document;Node import 时不触发,供测试手动 createRuntime)',
    "if (typeof document !== 'undefined') { RUNTIME.boot(); }",
    '',
  ];
  return lines.join('\n');
}

// 生成三件文本 + wasm 字节(纯函数;不写盘)。无 eligible 函数或 wasm 编译失败 → 抛 WebTargetError。
export function renderWebTarget({ check, compiled, title = WEB_DEFAULT_TITLE, mingVersion = readMingVersion(), fullRuntime = false } = {}) {
  if (!compiled || !Array.isArray(compiled.functions)) {
    throw new WebTargetError('web 目标: 缺少编译产物 compiled.functions');
  }
  if (!check || !Array.isArray(check.modules)) {
    throw new WebTargetError('web 目标: 缺少 checker 结果 check.modules');
  }
  let eligible;
  try {
    eligible = analyzeEligibility(check, compiled);
  } catch (e) {
    if (e instanceof WebTargetError) throw e;
    throw new WebTargetError('web 目标: 资格分析失败: ' + (e && e.message ? e.message : String(e)));
  }
  if (!eligible || eligible.size === 0) {
    throw new WebTargetError(WEB_NO_ELIGIBLE_MSG, 'MING_WEB_E_NO_ELIGIBLE');
  }
  let w;
  try {
    // 确定性:WasmCompiler.spanId 会向 compiled.spans 追加新条目;直接在调用方对象上
    // 反复编译会改变后续 span 索引 → 字节漂移。克隆 spans 后编译,原对象零副作用,
    // 同一 (check, compiled) 重复 render/build 逐字节相同。
    const compiledForWasm = {
      ...compiled,
      spans: Array.isArray(compiled.spans) ? compiled.spans.slice() : [],
    };
    w = tryCompileWasm(check, compiledForWasm);
  } catch (e) {
    if (e instanceof WebTargetError) throw e;
    throw new WebTargetError('web 目标: wasm 编译失败: ' + (e && e.message ? e.message : String(e)), 'MING_WEB_E_WASM_COMPILE');
  }
  if (!w || !w.bytes || !w.eligible || w.eligible.size === 0) {
    throw new WebTargetError('web 目标: wasm 编译失败(eligible ' + eligible.size + ' 个函数;模块发射/校验未通过)', 'MING_WEB_E_WASM_COMPILE');
  }
  const functions = webExportList(check, compiled, eligible);
  const safeTitle = title === undefined || title === null ? WEB_DEFAULT_TITLE : String(title);
  const manifest = {
    target: 'web',
    version: WEB_TARGET_VERSION,
    ming: String(mingVersion),
    title: safeTitle,
    functions,
  };
  const wasmBytes = w.bytes instanceof Uint8Array ? w.bytes : new Uint8Array(w.bytes);
  const strConsts = Array.isArray(w.strConsts) ? w.strConsts.map(String) : [];
  const wasmBase64 = Buffer.from(wasmBytes).toString('base64');
  // fullRuntime:true 或扫描 fallback → usedNames:null 完整运行时(全部 86 实现);
  // 已用但无实现导入 → MING_WEB_E_IMPORT,绝不把已用导入变 stub。
  const plan = planWebRuntimeImports(wasmBytes, { fullRuntime });
  const usedNames = plan.usedNames;
  const runtimeSource = buildRuntimeSource(usedNames);
  const glue = renderGlue({ manifest, wasmBase64, strConsts, runtimeSource });
  const html = renderHtml({ manifest, wasmBase64, strConsts, runtimeSource });
  const programJson = formatWebManifest(manifest);
  return { html, glue, wasm: wasmBytes, programJson, manifest };
}

// 写产物到 outDir:index.html / ming-web.js / program.json / app.wasm(确定性内容;返回绝对路径列表)。
export function buildWebTarget({ check, compiled, outDir, title = WEB_DEFAULT_TITLE, mingVersion = readMingVersion(), fullRuntime = false } = {}) {
  if (!outDir || typeof outDir !== 'string') {
    throw new WebTargetError('web 目标: 缺少输出目录 outDir', 'MING_WEB_E_OUTDIR');
  }
  const r = renderWebTarget({ check, compiled, title, mingVersion, fullRuntime });
  const absOut = path.resolve(outDir);
  try {
    // 保护:--out 指向已存在普通文件,或已存在含同名产物但非 web 目标输出的目录(用户文件)时具名拒绝,
    // 绝不静默覆盖/抛裸 EEXIST 栈(审查 C2 MINOR)。
    if (fs.existsSync(absOut) && !fs.statSync(absOut).isDirectory()) {
      throw new WebTargetError(`web 目标: 输出路径已存在且不是目录:${absOut}(请用 --out 指向目录)`, 'MING_WEB_E_OUTDIR');
    }
    const htmlPath = path.join(absOut, 'index.html');
    const gluePath = path.join(absOut, 'ming-web.js');
    const jsonPath = path.join(absOut, 'program.json');
    const wasmPath = path.join(absOut, 'app.wasm');
    if (fs.existsSync(absOut)) {
      const existing = [htmlPath, gluePath, jsonPath, wasmPath].filter((p) => fs.existsSync(p));
      if (existing.length > 0) {
        let owned = false;
        try {
          const prev = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
          owned = prev && prev.target === 'web';
        } catch { owned = false; }
        if (!owned) {
          throw new WebTargetError(`web 目标: 输出目录已有非 web 目标产物(${existing.map((p) => path.basename(p)).join(', ')});拒绝覆盖用户文件(请换 --out 目录或先清空)`, 'MING_WEB_E_OUTDIR');
        }
      }
    }
    fs.mkdirSync(absOut, { recursive: true });
    for (const [p, data, enc] of [[htmlPath, r.html, 'utf8'], [gluePath, r.glue, 'utf8'], [jsonPath, r.programJson, 'utf8'], [wasmPath, r.wasm, undefined]]) {
      fs.writeFileSync(p, data, enc);
    }
    return { files: [htmlPath, gluePath, jsonPath, wasmPath], manifest: r.manifest, outDir: absOut };
  } catch (e) {
    if (e instanceof WebTargetError) throw e;
    throw new WebTargetError(`web 目标: 无法写入输出目录 ${absOut}: ${e?.message ?? e}`, 'MING_WEB_E_OUTDIR');
  }
}

// 供 CLI 集成时便捷调用:给定源码文件路径与可选的输出目录。
// (bin/ming.js 的 cmdBuild 已持有 check/compiled;此辅助用于独立脚本/测试)
export function defaultWebOutDir(baseDir = '.') {
  return path.resolve(baseDir, 'dist', 'web');
}
