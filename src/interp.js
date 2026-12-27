// interp.js — Ming 树遍历解释器。
// 核心语义:
//   * 值语义:赋值/传参/闭包捕获都是深拷贝,不存在别名(消除共享可变状态)
//   * 整数运算全程检查:溢出 / 除零 / 移位越界 → panic(M4002/M4004)
//   * 无 null;索引/键缺失 → panic,或用 get() 拿 Option
//   * panic 携带 Ming 调用栈(Ming 层文件:行:列)

import { err, diagJson, cacheSourceLines, Diagnostic, MingError } from './diag.js';
import { Checker, PRIM_TYPES, INT_TYPES, typeStr, resolveT, unify, mkOpt, mkRes, T_UNIT, T_STR, T_BOOL, fsNormPath, fsPatternOf, fsInDir, fsDirectChild } from './checker.js';
// P2-1b-2:授权实参位表单源派生自 stdmeta.STD_SURFACE.auth(interp→stdmeta→checker 有向无环)。
import { STD_SURFACE } from './stdmeta.js';
// ADR-011 P0/P1(#82):自由变量分析单一事实来源(与 compiler compileLambda 捕获计划
// 同源;本模块为零依赖叶模块,interp 导入无环)。
import { collectFreeNames } from './freenames.js';
// ADR-034:分配可观测纯模块(零依赖、零副作用;只在 allocTrace 开启时被 chargeAllocBytes 调用)。
import { createAllocTrace, recordAlloc, finalizeAllocReport } from './allocreport.js';
import * as nodeFs from 'node:fs';
import * as nodePath from 'node:path';
import * as nodeCrypto from 'node:crypto';
import * as nodeZlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

// 源码文件绝对 URL(wasm/worker eval 的 ESM import 用)
const SRC_DIR = nodePath.dirname(fileURLToPath(import.meta.url));
const SRC_URL = (f) => 'file:///' + nodePath.join(SRC_DIR, f).split(nodePath.sep).join('/');
import { Worker } from 'node:worker_threads';
import * as nodeChildProcess from 'node:child_process';

// ===================== 运行时值 =====================
// 全部带类型标签 t:
//   int{bits,signed,v: number|BigInt} —— 值表示优化(v0.4):|v| ≤ 2^53-1 时用 JS number
//   (安全整数,运算精确),超出才落 BigInt。所有创建口经 V.int 归一化,因此同一数值
//   恒为同一表示,相等比较可直接 ===。float{bits,v} bool{v} str{v} unit{} vec{a:[]} map{m:Map}
//   tuple{a:[]} struct{def,name,fields:Map} enum{def,name,tag,vals:[]}
//   closure{params,body,env,fnType} fnref{mod,entry} range{lo,hi}

const INT_MAX_SAFE = Number.MAX_SAFE_INTEGER; // 2^53-1

export function normInt(v) {
  return typeof v === 'bigint' ? (v >= -INT_MAX_SAFE && v <= INT_MAX_SAFE ? Number(v) : v) : v;
}

const SMALL_INT_CACHE = new Array(256);
// bool 不可变（运行时从不原地改 bool 对象），真/假各驻留一个实例：比较/条件
// 不再每次分配 { t:'bool', v }。非布尔实参保持原对象语义（防御性回退）。
const BOOL_TRUE = { t: 'bool', v: true };
const BOOL_FALSE = { t: 'bool', v: false };
export class V {
  static int(v, bits = 64, signed = true) {
    const n = normInt(v);
    // 小整数驻留:i64 常见值共享对象,降低分配压力(整数不可变,共享安全)
    if (bits === 64 && signed && typeof n === 'number' && Number.isInteger(n) && n >= -128 && n <= 127) {
      const cached = SMALL_INT_CACHE[n + 128];
      if (cached !== undefined) return cached;
      const obj = { t: 'int', bits, signed, v: n };
      SMALL_INT_CACHE[n + 128] = obj;
      return obj;
    }
    return { t: 'int', bits, signed, v: n };
  }
  static float(v, bits = 64) { return { t: 'float', bits, v }; }
  static bool(v) {
    if (v === true) return BOOL_TRUE;
    if (v === false) return BOOL_FALSE;
    return { t: 'bool', v };
  }
  static str(v) { return { t: 'str', v }; }
  static unit() { return UNIT; }
  static vec(a = []) { return { t: 'vec', a }; }
  static map(m = new Map()) { return { t: 'map', m }; }
  static tuple(a) { return { t: 'tuple', a }; }
  static struct(def, fields) { return { t: 'struct', def, name: def.name, fields }; }
  static enumv(def, tag, vals) { return { t: 'enum', def, name: def.name, tag, vals }; }
  // v0.88(§4.13.7):narrowParamTypes = checker 统一后的 lambda 形参 checker 类型
  // (checker 回写 AST e.narrowParamTypes;无标注形参经期望 fn 类型统一时非空;规格树
  // 由引擎侧 declaredSpecOfTy 从类型构建——checker 不反向导入 interp,避免环)。
  // v0.89(§4.13.7):narrowRetSpec = checker 统一后的 lambda 返回 checker 类型
  // (checkLambda 回写 AST e.narrowRetSpec;HOF 形参 fn(ret 窄) 统一或体尾推断为窄型时
  // 非空;规格树由引擎侧 declaredSpecOfTy 构建——与 narrowParamTypes 同通道同判据)。
  static closure(params, body, env, fnType, narrowParamTypes = null, narrowRetSpec = null) { return { t: 'closure', params, body, env, fnType, narrowParamTypes, narrowRetSpec }; }
  static fnref(mod, entry) { return { t: 'fnref', mod, entry }; }
  static range(lo, hi) { return { t: 'range', lo, hi }; }
  static json(kind, v) { return { t: 'json', kind, v }; }
  static handle(id) { return { t: 'handle', id }; }
}

export const UNIT = { t: 'unit' };

// O0.1(plan §4.16,MING_STATS=1):deepCopy 入口计数器——VM 与 tree 共用同一实现,
// 插桩一处。计数口径 = deepCopy 函数被调用的次数(含容器元素/闭包捕获递归产生的
// 内层调用,即"入口"口径)。未开启 MING_STATS=1 时仅一次模块级布尔判断(启动时读
// 一次 env,不在热路径上碰 process.env),零对象分配;读数经 getDeepCopyCount /
// resetDeepCopyCount 导出,bin/ming.js 的 MING_STATS 出口消费。
export const DEEP_COPY_STATS = process.env.MING_STATS === '1';
let deepCopyCount = 0;
export function getDeepCopyCount() { return deepCopyCount; }
export function resetDeepCopyCount() { deepCopyCount = 0; }

export function deepCopy(v) {
  if (DEEP_COPY_STATS) deepCopyCount++;
  switch (v.t) {
    case 'int': case 'float': case 'bool': case 'str': case 'unit': case 'range': case 'json': case 'handle':
      return v;
    // v0.88(§4.13.7):__elemTy(元素规格标签)随拷贝保留——跨 let/传参/clone 边界的
    // vec 对象 push/元素写归一不断档(标签是规格树数据,元素对象共享安全)。
    // 审查 B1(a):__taint(vec 级,字节化产物/源读取位打标)随拷贝保留——to_hex 从
    // 接收者保标的读取位跨绑定边界不断档。
    case 'vec': {
      // 常见形态：叶子元素（int/float/bool/str/unit/range/json/handle/fnref/hostfuture）
      // deepCopy 本就原样返回——手写循环内联该判定，免去逐元素函数调用与 map 回调。
      // MING_STATS 开启时保留旧 map(deepCopy) 路径，逐次递归计数口径逐项不变。
      if (DEEP_COPY_STATS) return { t: 'vec', a: v.a.map(deepCopy), __elemTy: v.__elemTy, __taint: v.__taint };
      const src = v.a, n = src.length, out = new Array(n);
      for (let i = 0; i < n; i++) {
        const x = src[i], t = x.t;
        out[i] = (t === 'int' || t === 'float' || t === 'bool' || t === 'str' || t === 'unit' || t === 'range' || t === 'json' || t === 'handle' || t === 'fnref' || t === 'hostfuture')
          ? x : deepCopy(x);
      }
      return { t: 'vec', a: out, __elemTy: v.__elemTy, __taint: v.__taint };
    }
    // v0.87(ADR-009 S2):Slice 视图复制 = 复制视图引用(地址+偏移+长度),非数据拷贝
    // ——值语义世界的显式视图例外(ADR-009 §2.2);共享同一 base 数组,零数据拷贝。
    // checker 的 M3051 块内线性门禁保证视图不逃逸,深拷贝仅在解释器管线的值搬运位出现。
    case 'slice': return { t: 'slice', base: v.base, off: v.off, len: v.len };
    case 'tuple': return { t: 'tuple', a: v.a.map(deepCopy) };
    case 'map': {
      // v0.89(§4.13.7):__valTy(值规格标签)随拷贝保留——跨 let/传参/clone 边界的
      // map 对象 set/下标写归一不断档(与 vec __elemTy 同款;键存储为 JS 原语)。
      // R2(v1.27.2):__keyTy(键类型标签 int/float/bool/str)随拷贝保留——跨边界键显示保型。
      const m = new Map();
      for (const [k, val] of v.m) m.set(k, deepCopy(val));
      return { t: 'map', m, __valTy: v.__valTy, __keyTy: v.__keyTy };
    }
    // v0.88(§4.13.7):__spec(字段规格标签)随拷贝保留——结构体值跨边界后字段写
    // (assignTo Field / VM SETFIELD)归一不断档。
    case 'struct': {
      if (!DEEP_COPY_STATS) {
        const fields = new Map();
        for (const [k, val] of v.fields) {
          const t = val.t;
          fields.set(k, (t === 'int' || t === 'float' || t === 'bool' || t === 'str' || t === 'unit' || t === 'range' || t === 'json' || t === 'handle' || t === 'fnref' || t === 'hostfuture')
            ? val : deepCopy(val));
        }
        return { t: 'struct', def: v.def, name: v.name, fields, __spec: v.__spec };
      }
      const fields = new Map();
      for (const [k, val] of v.fields) fields.set(k, deepCopy(val));
      return { t: 'struct', def: v.def, name: v.name, fields, __spec: v.__spec };
    }
    case 'enum': return { t: 'enum', def: v.def, name: v.name, tag: v.tag, vals: v.vals.map(deepCopy) };
    case 'closure': {
      // ADR-011 P2(#82):复制点过滤化——复制 = 对"body 求值时可经 env 链按名到达的
      // 绑定状态"做值快照:用复制闭包 body 的自由集过滤重建 env 链(与创建点同款
      // captureEnvFor,__freeNames 缓存创建/复制共用)。body 未引用的绑定不可经该闭包
      // 观察(lookupVar/declaredNarrowTy 按**名**触达 env 链),拷贝与否/是否共享不可
      // 观察(ADR-011 §2.1);修复一切"已存在闭包值被再复制"边界(let/实参/返回/
      // Vec/Map/struct 字段)的 parent 帧共享分歧——n3 wrapA ≡ wrapB(块结构不可观察),
      // 两个闭包值互写隔离(值语义;t2/t5/t6/v81_4/p_closure_in_vec 翻绿,§111 钉死)。
      // 嵌套闭包值(自由变量的值本身是 closure)经 deepCopy 递归走同一函数——间接引用
      // 链(g 捕获 h,h 捕获 x)按值快照逐层传递:collectFreeNames 只收 body 直接
      // Ident(g),x 经 h 的值复制在 h 自己的链上再捕获——每个绑定值沿自由变量边恰复制
      // 一次,无 v0.97 回退修法的"vars 内嵌闭包 + parent 链重走"双路重复(2^n OOM 根因;
      // §111 间接链对抗实测钉死:共享形态 tree 10/20/30/40/50 → 快照形态 10/10/20/20/30)。
      // 既有口径并入 captureEnvFor(v0.59-B2/v0.87/v0.88/v0.89):mod 共享引用、localFns
      // 命中条目浅拷(条目对象共享——A-LF 审计项维持现状;本地 fn 的兄弟/递归解析经
      // callLocalFn 的 sig.env.localFns 原表进行,不依赖复制帧的表)、tys/narrowParamTypes/
      // narrowRetSpec/__retSpec 随拷贝保留(规格位归一不断档)。
      return { t: 'closure', params: v.params, body: v.body, env: captureEnvFor(v.body, v.params, v.env), fnType: v.fnType, narrowParamTypes: v.narrowParamTypes, narrowRetSpec: v.narrowRetSpec, __retSpec: v.__retSpec };
    }
    // v0.97(#81):VM 闭包值(OP.LDFN/OP.CLOSURE 产出的 { t:'vclose', fnIdx, captures })。
    // 此前缺本分支走 default 恒等 → `let f2 = f` / HOF 传参后两个值别名共享同一
    // captures 数组;调用任一方对捕获变量的写(帧 captures 原地写)穿透另一方 =
    // 双引擎值语义分歧(tree `1/2/1/0` vs VM `1/2/3/0`)。值语义下闭包复制 = 捕获
    // 状态快照(tree case 'closure' 同口径)——captures 元素逐个深拷贝(嵌套闭包/
    // 容器捕获递归快照;CLOSURE 构造时已有一次捕获拷贝,此处是绑定/传参边界的
    // 第二次,非冗余:构造拷贝防构造点后调用方变异穿透,此处拷贝防两个闭包值共享
    // 捕获后互写)。__retSpec(v0.89 传参边界按 fn(ret 窄) 打标)随拷贝保留——返回位
    // 归一规格不得因一次 let 绑定丢失。fnIdx 指向同一 compiled.functions 表,索引
    // 本身是规格数据无需复制。
    case 'vclose': {
      // v0.97 审查 m2:字段扩展保留({...v} 而非白名单重建,未来新标签不丢失);
      // 空捕获(模块函数值)归一为新 vclose(新对象 + 空 captures 数组,计 1 entry)——
      // 语义上可复用原对象,但白盒契约(v108.7)锁定"captures 恒为数组"的归一形态。
      if (!v.captures || v.captures.length === 0) return { ...v, captures: [] };
      return { ...v, captures: v.captures.map(deepCopy) };
    }
    case 'fnref': return v;
    // v1.26.1(ADR-032 模型):宿主 future 句柄**按身份放行**(原样返回,与 VM 既有行为一致 ——
    // VM 侧一直走 default 恒等,此处显式化以钉住不变量)。理由:句柄的 state/value/error
    // 由驱动按 hostPendings 里的**同一个对象**更新;复制一份 = 变量持有的副本永远停在
    // pending,而表里那个已经 value → await 永远等不到(静默挂死)。
    case 'hostfuture': return v;
    default: return v;
  }
}

export function displayStr(v) {
  switch (v.t) {
    case 'int': return v.v.toString();
    case 'float': return floatStr(v.v);
    case 'bool': return v.v ? 'true' : 'false';
    case 'str': return v.v;
    case 'unit': return '()';
    case 'json': return jsonText(v);
    case 'handle': return `<join#` + v.id + `>`;
    default: return debugStr(v);
  }
}

function floatStr(x) {
  if (Number.isNaN(x)) return 'NaN';
  if (x === Infinity) return 'Infinity';
  if (x === -Infinity) return '-Infinity';
  if (Number.isInteger(x) && Math.abs(x) < 1e21) return x.toFixed(1);
  return String(x);
}

export function debugStr(v) {
  switch (v.t) {
    case 'int': return v.v.toString();
    case 'float': return floatStr(v.v);
    case 'bool': return v.v ? 'true' : 'false';
    case 'str': return '"' + v.v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t') + '"';
    case 'unit': return '()';
    case 'json': return jsonText(v);
    case 'handle': return `<join#` + v.id + `>`;
    case 'vec': return '[' + v.a.map(debugStr).join(', ') + ']';
    case 'tuple': return '(' + v.a.map(debugStr).join(', ') + ')';
    case 'map': return '{' + [...v.m.entries()].map(([k, val]) => `${debugStr(keyValue(k, v.__keyTy ?? null))}: ${debugStr(val)}`).join(', ') + '}';
    case 'struct': return `${v.name}{${[...v.fields.entries()].map(([k, val]) => `${k}: ${debugStr(val)}`).join(', ')}}`;
    case 'enum': return v.vals.length ? `${v.tag}(${v.vals.map(debugStr).join(', ')})` : v.tag;
    case 'closure': return '<闭包>';
    case 'fnref': return `<fn ${v.entry?.decl?.name ?? '?'}>`;
    case 'range': return `${displayStr(v.lo)}..${displayStr(v.hi)}`;
    default: return '?';
  }
}

// keyTy(R2,v1.27.2):Map 键类型标签——normKey 只存 JS 原语(number 同时承载 i64 安全
// 整数与 f64),无标签时 int 键会被启发式误判为 float(1.0);且键运算须保留声明宽度/
// 符号(u8 溢出 M4002、u64 无符号大整数)。标签形态(纯 JSON 数据,wire 携带):
//   {kind:'int', bits:8|16|32|64, signed:boolean} | {kind:'float', bits:32|64}
//   | {kind:'bool'} | {kind:'str'}
// 兼容旧字符串形态 'int'|'float'|'bool'|'str'(无宽度时 int=64 有符号/float=64)。
// null 保持现行启发式(旧值/无标注来源/as_obj 等)。由声明规格(spec.ktag / spec.kt)
// 或字面量键全同标量类型+宽度推断得到。
export function keyValue(k, keyTy = null) {
  const tag = normKeyTag(keyTy);
  if (tag) {
    if (tag.kind === 'int') return V.int(k, typeof tag.bits === 'number' ? tag.bits : 64, tag.signed === undefined ? true : !!tag.signed);
    if (tag.kind === 'float') return V.float(Number(k), typeof tag.bits === 'number' ? tag.bits : 64);
    if (tag.kind === 'bool') return V.bool(k);
    if (tag.kind === 'str') return V.str(k);
  }
  if (typeof k === 'bigint') return V.int(k);
  if (typeof k === 'boolean') return V.bool(k);
  if (typeof k === 'number') return V.float(k);
  return V.str(k);
}

// 键标签归一(旧字符串形态 → 具名宽度对象;非法/null → null)。
function normKeyTag(keyTy) {
  if (typeof keyTy === 'string') {
    if (keyTy === 'int') return { kind: 'int', bits: 64, signed: true };
    if (keyTy === 'float') return { kind: 'float', bits: 64 };
    if (keyTy === 'bool') return { kind: 'bool' };
    if (keyTy === 'str') return { kind: 'str' };
    return null;
  }
  if (keyTy && typeof keyTy === 'object' && typeof keyTy.kind === 'string') return keyTy;
  return null;
}

export // ===================== JSON(动态值)=====================
// Json 值:{t:'json', kind:'null'|'bool'|'num'|'str'|'arr'|'obj', v}
//   null→null  bool→bool  num→number  str→string  arr→[Json]  obj→Map<string,Json>
// Json 视为不可变值(同 str):deepCopy 原样返回,as_obj 返回副本。

function jsonText(v) { return jsonWrite(v); }

function jsonWrite(v) {
  switch (v.kind) {
    case 'null': return 'null';
    case 'bool': return v.v ? 'true' : 'false';
    case 'num': return jsonNum(v.v);
    case 'str': return JSON.stringify(v.v);
    case 'arr': return '[' + v.v.map(jsonWrite).join(',') + ']';
    case 'obj': {
      const parts = [];
      for (const [k, val] of v.v) parts.push(JSON.stringify(k) + ':' + jsonWrite(val));
      return '{' + parts.join(',') + '}';
    }
    default: return 'null';
  }
}

function jsonNum(x) {
  if (Number.isNaN(x) || !Number.isFinite(x)) return 'null'; // JS JSON.stringify 同款约定
  return String(x);
}

function jsonEquals(a, b) {
  if (a.kind !== b.kind) {
    // num 与 bool/str 不等;null 仅与 null
    return false;
  }
  switch (a.kind) {
    case 'null': return true;
    case 'bool': case 'num': case 'str': return a.v === b.v;
    case 'arr': return a.v.length === b.v.length && a.v.every((x, i) => jsonEquals(x, b.v[i]));
    case 'obj': {
      if (a.v.size !== b.v.size) return false;
      for (const [k, val] of a.v) {
        const other = b.v.get(k);
        if (!other || !jsonEquals(val, other)) return false;
      }
      return true;
    }
    default: return false;
  }
}

// 手写递归下降 JSON 解析(无依赖;错误带位置)
function parseJsonText(src) {
  let i = 0;
  const err = (msg) => new Error(`JSON 语法错误(位置 ${i + 1}): ${msg}`);
  const ws = () => { while (i < src.length && ' \t\n\r'.includes(src[i])) i++; };
  const value = (depth) => {
    ws();
    if (i >= src.length) throw err('意外结束');
    const ch = src[i];
    if (ch === '{') return obj(depth);
    if (ch === '[') return arr(depth);
    if (ch === '"') return V.json('str', str());
    if (ch === 't') { expect('true'); return V.json('bool', true); }
    if (ch === 'f') { expect('false'); return V.json('bool', false); }
    if (ch === 'n') { expect('null'); return V.json('null', null); }
    return num();
  };
  const expect = (word) => {
    if (src.startsWith(word, i)) { i += word.length; return; }
    throw err(`期望 "${word}"`);
  };
  const obj = (depth) => {
    i++; ws();
    const m = new Map();
    if (src[i] === '}') { i++; return V.json('obj', m); }
    for (;;) {
      ws();
      if (src[i] !== '"') throw err('对象的键必须是字符串');
      const k = str();
      ws();
      if (src[i] !== ':') throw err('对象键后缺少 ":"');
      i++; ws();
      m.set(k, value(depth + 1));
      ws();
      if (src[i] === ',') { i++; continue; }
      if (src[i] === '}') { i++; return V.json('obj', m); }
      throw err('对象中缺少 "," 或 "}"');
    }
  };
  const arr = (depth) => {
    i++; ws();
    const a = [];
    if (src[i] === ']') { i++; return V.json('arr', a); }
    for (;;) {
      a.push(value(depth + 1));
      ws();
      if (src[i] === ',') { i++; ws(); continue; }
      if (src[i] === ']') { i++; return V.json('arr', a); }
      throw err('数组中缺少 "," 或 "]"');
    }
  };
  const str = () => {
    i++; // 开头引号
    let out = '';
    for (;;) {
      if (i >= src.length) throw err('字符串未闭合');
      const ch = src[i];
      if (ch === '"') { i++; return out; }
      if (ch === '\\') {
        i++;
        const e = src[i];
        switch (e) {
          case '"': out += '"'; i++; break;
          case '\\': out += '\\'; i++; break;
          case '/': out += '/'; i++; break;
          case 'b': out += '\b'; i++; break;
          case 'f': out += '\f'; i++; break;
          case 'n': out += '\n'; i++; break;
          case 'r': out += '\r'; i++; break;
          case 't': out += '\t'; i++; break;
          case 'u': {
            const hex = src.slice(i + 1, i + 5);
            const cp = Number.parseInt(hex, 16);
            if (Number.isNaN(cp)) throw err('无效的 \\u 转义');
            out += String.fromCodePoint(cp);
            i += 5;
            break;
          }
          default: throw err(`未知转义 "\\\\${e}"`);
        }
        continue;
      }
      if (ch.charCodeAt(0) < 0x20) throw err('字符串中有未转义的控制字符');
      out += ch;
      i++;
    }
  };
  const num = () => {
    const start = i;
    if (src[i] === '-') i++;
    if (src[i] === '0') { i++; }
    else if (/[1-9]/.test(src[i] ?? '')) { i++; while (/[0-9]/.test(src[i] ?? '')) i++; }
    else throw err('无效的数字');
    if (src[i] === '.') { i++; if (!/[0-9]/.test(src[i] ?? '')) throw err('小数点后缺少数字'); while (/[0-9]/.test(src[i] ?? '')) i++; }
    if (src[i] === 'e' || src[i] === 'E') { i++; if (src[i] === '+' || src[i] === '-') i++; if (!/[0-9]/.test(src[i] ?? '')) throw err('指数缺少数字'); while (/[0-9]/.test(src[i] ?? '')) i++; }
    const text = src.slice(start, i);
    const n = Number(text);
    if (!Number.isFinite(n)) throw err(`数字 "${text}" 无效`);
    return V.json('num', n);
  };
  const top = value(0);
  ws();
  if (i < src.length) throw err('JSON 文档结束后有多余内容');
  return top;
}

export function normKey(v) {
  switch (v.t) {
    case 'int': case 'float': case 'bool': case 'str': return v.v;
    default: return v; // 检查器已排除其他类型
  }
}

export function valueEquals(a, b) {
  if (a.t !== b.t) return false;
  switch (a.t) {
    case 'int': return a.v === b.v; // 检查器保证同宽
    case 'float': return a.v === b.v;
    case 'bool': case 'str': case 'unit': return a.v === b.v;
    case 'vec': return a.a.length === b.a.length && a.a.every((x, i) => valueEquals(x, b.a[i]));
    case 'tuple': return a.a.length === b.a.length && a.a.every((x, i) => valueEquals(x, b.a[i]));
    case 'map': {
      if (a.m.size !== b.m.size) return false;
      for (const [k, v] of a.m) {
        if (!b.m.has(k) || !valueEquals(v, b.m.get(k))) return false;
      }
      return true;
    }
    case 'struct': {
      // #73(v0.90):AOT 反序列化后每个构造点的 spec.def 各自独立对象(minimalDef 只保
      // {nt,name},wire 不变),`a.def !== b.def` 曾使 dist 中同类型构造值相等恒 false——
      // 源码/VM 路径池条目共享 checker decl 对象,无此问题。改为"同类型判定"后逐字段
      // 比较:def 同对象(源码/VM 快路径)或 name 相同且字段名集合一致。
      // 判定依据:checker 的 == 只在同一 struct 类型上合法(decl 恒等;def.name 无模块
      // 限定,跨模块同名 struct 不 unify、不可能进入比较),AOT 下 def 身份不可靠,
      // name+字段名集合是保守替身——同名不同布局(字段数/字段名不同)判 false。字段类型
      // 不可得(AOT def 是 minimal {nt,name}),同名同布局但来源不同模块的值在合法程序
      // 中不可比较,不构成误 true 面;字段级比较兜住字段值类型差异。字段名字面量必须
      // 写全(M3027),集合判定不依赖字面量书写序(fields 插入按字面量序)。
      if (a.def !== b.def) {
        if (a.name !== b.name || a.fields.size !== b.fields.size) return false;
        for (const k of a.fields.keys()) if (!b.fields.has(k)) return false;
      }
      for (const [k, v] of a.fields) {
        if (!valueEquals(v, b.fields.get(k))) return false;
      }
      return true;
    }
    // #73(v0.90):enum 同根因——AOT 下每个构造点的 enumspec.def 各自独立(minimalDef
    // {nt,name}),恒等判定曾使同枚举构造值相等恒 false(实测 E.A(1)==E.A(1) dist=false)。
    // 同改"同类型判定":def 同对象或 name 相同(builtin Option/Result 的 def 是同一字符串
    // 常量,恒等成立);tag 与载荷逐位比较兜住变体/载荷差异。与 struct 同依据:跨模块
    // 同名枚举不 unify,合法程序不可能比较。
    case 'enum': {
      if (a.def !== b.def && a.name !== b.name) return false;
      return a.tag === b.tag
        && a.vals.length === b.vals.length && a.vals.every((x, i) => valueEquals(x, b.vals[i]));
    }
    case 'range': return a.lo.v === b.lo.v && a.hi.v === b.hi.v;
    case 'json': return jsonEquals(a, b);
    default: return false;
  }
}

// ===================== 整数运算(检查;number 快路径 + BigInt 慢路径)=====================

function panicOverflow(op, a, b, span = null) {
  return new Panic('M4002', `整数${op}溢出:${a.v} ${op} ${b.v} 超出 i${a.bits}${a.signed ? '' : 'u'} 范围`, span);
}

// 双类型 fit 检查:v 可能是 number(安全整数)或 BigInt
export function fits(v, bits, signed) {
  if (typeof v === 'number') {
    if (bits <= 53) {
      // v0.84:用幂运算而非位移——`1 << (bits - 1)` 在 bits=32 时得 -2147483648
      // (JS 位运算 32 位有符号),区间检查恒 false:i32 的 number 快路径全部绕行
      // (vm.js ADDI 更会假报 M4002),int.to_i32() 恒 None。2 ** 31 精确且无此怪癖。
      // 边界:v0.84 时 fits 门只覆盖 intBin `-`/一元 `-`/VM ADDI/to_*;`+`/`*`/`/`
      // number 快路径从不调用 fits——窄型静默溢出为预存缺口。v0.85(§93)已收口:
      // `+`/`*` 快路径条件补 fits、`/` 在精确商后补 fits,越界统一回落 BigInt 慢路径
      // (M4002: `+`/`*` 同 `-` 模板「整数+溢出:a + b 超出 iN 范围」;`/` 走除法模板
      // 「整数除法溢出:a / b」,无"超出范围"后缀)。
      if (signed) { const m = (2 ** (bits - 1)); return v >= -m && v < m; }
      return v >= 0 && v < (2 ** bits);
    }
    // bits=64:number 路径只可能在安全整数内 → 一定在 i64/u64 范围内(符号已由运算守卫保证)
    if (signed) return v >= -INT_MAX_SAFE && v <= INT_MAX_SAFE;
    return v >= 0;
  }
  if (signed) return v >= -(1n << BigInt(bits - 1)) && v < (1n << BigInt(bits - 1));
  return v >= 0n && v < (1n << BigInt(bits));
}

export function intBin(op, a, b, span = null) {
  const { bits, signed } = a;
  const bad = (msg) => new Panic('M4002', msg, span);
  const av = a.v, bv = b.v;
  const bothNum = typeof av === 'number' && typeof bv === 'number';

  if (bothNum && (op === '+' || op === '-' || op === '*' || op === '/' || op === '%')) {
    switch (op) {
      case '+': {
        const r = av + bv;
        // v0.85(§93):窄型(i8/i16/i32/u8/u16/u32)溢出在 number 快路径静默回绕——
        // 与 `-`(v0.56 A2)同款补 fits 门;不 fit → BigInt 精确路径统一 panic M4002。
        if (!Number.isSafeInteger(r) || !fits(r, bits, signed)) return intBinSlow(op, a, b, span); // 可能仍在 i64 内:精确重算
        return V.int(r, bits, signed);
      }
      case '-': {
        const r = av - bv;
        // v0.56(A2):快路径也要做 fit 检查——无符号 (0u64 - 1u64) 的结果是负数,
        // 旧实现直接返回 V.int(-1, 64, false),导致 tree/VM 输出 -1 而 wasm/C
        // 报 M4002。不 fit 时走 BigInt 精确路径(统一 panic)。
        if (!Number.isSafeInteger(r) || !fits(r, bits, signed)) return intBinSlow(op, a, b, span);
        return V.int(r, bits, signed);
      }
      case '*': {
        const r = av * bv;
        // v0.85(§93):同 `+`——窄型乘法溢出必须在 number 快路径拦下(127i8 * 2i8 等)。
        if (!Number.isSafeInteger(r) || !fits(r, bits, signed)) return intBinSlow(op, a, b, span);
        return V.int(r, bits, signed);
      }
      case '/': {
        if (bv === 0) throw new Panic('M4004', `整数除零:${av} / 0`, span);
        // (av - av % bv) / bv:余数与被减数都是精确安全整数 → 商精确
        const rem = av % bv;
        const r = (av - rem) / bv;
        // v0.85(§93):精确商越出操作数宽度(i32::MIN / -1 = 2^31)→ 慢路径统一
        // M4002("整数除法溢出:a / b",intBinSlow 既有模板);% 结果恒在界内,不动。
        if (!fits(r, bits, signed)) return intBinSlow(op, a, b, span);
        return V.int(r, bits, signed);
      }
      case '%': {
        if (bv === 0) throw new Panic('M4004', `整数取模零:${av} % 0`, span);
        return V.int(av % bv, bits, signed);
      }
    }
  }
  return intBinSlow(op, a, b, span);
}

// BigInt 慢路径:精确计算(任意宽度、溢出检查)
function intBinSlow(op, a, b, span) {
  const { bits, signed } = a;
  const bad = (msg) => new Panic('M4002', msg, span);
  const av = BigInt(a.v), bv = BigInt(b.v);
  switch (op) {
    case '+': {
      const r = av + bv;
      if (!fits(r, bits, signed)) throw panicOverflow('+', a, b, span);
      return V.int(r, bits, signed);
    }
    case '-': {
      const r = av - bv;
      if (!fits(r, bits, signed)) throw panicOverflow('-', a, b, span);
      return V.int(r, bits, signed);
    }
    case '*': {
      const r = av * bv;
      if (!fits(r, bits, signed)) throw panicOverflow('*', a, b, span);
      return V.int(r, bits, signed);
    }
    case '/': {
      if (bv === 0n) throw new Panic('M4004', `整数除零:${av} / 0`, span);
      const r = av / bv;
      if (!fits(r, bits, signed)) throw bad(`整数除法溢出:${av} / ${bv}`);
      return V.int(r, bits, signed);
    }
    case '%': {
      if (bv === 0n) throw new Panic('M4004', `整数取模零:${av} % 0`, span);
      return V.int(av % bv, bits, signed);
    }
    case '<<': {
      if (bv < 0n || bv >= BigInt(bits)) throw new Panic('M4002', `移位位数 ${bv} 越界(必须在 0..${bits - 1})`, span);
      const r = av << bv;
      if (!fits(r, bits, signed)) throw panicOverflow('<<', a, b, span);
      return V.int(r, bits, signed);
    }
    case '>>': {
      if (bv < 0n || bv >= BigInt(bits)) throw new Panic('M4002', `移位位数 ${bv} 越界(必须在 0..${bits - 1})`, span);
      return V.int(av >> bv, bits, signed);
    }
    case '&': return V.int(av & bv, bits, signed);
    case '|': return V.int(av | bv, bits, signed);
    case '^': return V.int(av ^ bv, bits, signed);
    default: throw new Error(`intBin: ${op}`);
  }
}

// ===================== 污字节运行时标记(v1.0.0-rc.2,ADR-012) =====================

// 【显式不变量(审查 B1(d))】static Untrusted[i64] ⇒ runtime i64 label(无 fits 门):
// 检查器类型为 Untrusted[i64] 的值,运行时必须携带 i64 元素标签,污域算术才与类型承诺
// 一致。因此——污源载体值必须打 __taint(read_bytes/read_bytes_range/env.get/read_line/
// read_file/list_dir/proc.exec stdout+stderr/net.http_* body+响应头/mark/mark_json/
// json.parse 污实参),且所有**新建污载体值**的路径必须传播标记:str keep 代数(strMethodImpl
// 包装器)/拼接(binopValues)/str.join/Json 投影链(jsonMethodImpl 包装器)/to_hex(接收者
// 保标)/wire 序列化(vToWire/wireToV str/json 分支,serve argWire 恒 t:1)。新增任何产出 Untrusted[str]/
// Untrusted[Json] 的运行时路径时,必须在此表补传播位——否则 check exit 0 的程序会以
// u8 fits 门 M4002 形态运行期失败(B1 三路径教训:to_hex 往返/Json 投影链/spawn wire)。
// 唯一消费位 = bytes/to_bytes 的字节元素创建(V.int i64 拓宽标签,见 taintBytesOf)——
// "元素读即 i64 拓宽"(ADR-012 清单 1)的运行时形态:污字节参与算术走 i64 域(v0.85
// fits 门对污域不适用,无回绕面,ADR-012 §4.2);净 Vec[u8] 字节维持 u8 标签(既有窄型
// 语义零变化)。纪律:恒新建载体对象(str/json 不可变,复制对象头安全)——禁止对实参/
// 池对象原地打标(VM OP.CONST 直推池共享对象,原地改会跨值污染);Json 投影的子树载荷
// 例外(父已污、子树只经污上下文可达,向下打标一致)。
export function taintStr(v) { return { ...v, __taint: true }; }

// 污字节向量化:字节元素一律 i64 标签(污域统一 i64)。与净侧 [...buf].map(b =>
// V.int(BigInt(b), 8, false)) 的唯一差异就是元素标签;值本身逐字节不变。
export function taintBytesOf(buf) { return [...buf].map(b => V.int(BigInt(b))); }

// ===================== ADR-036 Wave 2 B3 T1:严格编解码/码点 helper =====================
// 模块级函数(不进 class Interp):不改变 §132 tree 生成器化静态清单锁的 class 方法集合。
// 约定:Err 文本只含 0 基位置/长度/固定原因,绝不回显输入内容(污值安全)。

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_VAL = (() => {
  const a = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64_ALPHABET.length; i++) a[B64_ALPHABET.charCodeAt(i)] = i;
  return a;
})();

// RFC 4648 标准字母表 + 固定 '=' 填充,无换行。
function b64EncodeBuf(buf) { return buf.toString('base64'); }

// 严格 base64 解码(与 Buffer.from(s,'base64') 的宽松行为故意不同):长度须 4 的倍数、
// 只收 ASCII 标准字母与末尾 1-2 位 '='、同 quadruple 数据字符数 2/3/4、非零尾随位 → Err。
// 返回 {ok:true, buf} 或 {ok:false, msg}(msg 不含输入内容)。
function b64DecodeStrict(s) {
  const n = s.length;
  if (n === 0) return { ok: true, buf: Buffer.alloc(0) };
  if (n % 4 !== 0) return { ok: false, msg: `base64:长度 ${n} 不是 4 的倍数` };
  for (let i = 0; i < n; i++) {
    const code = s.charCodeAt(i);
    if (code > 0x7F) return { ok: false, msg: `base64:第 ${i} 个字符非法(仅接受 ASCII 标准字母表与 = 填充)` };
    const ch = s[i];
    if (ch === '=') {
      if (i < n - 2) return { ok: false, msg: `base64:填充 '=' 只能出现在末 2 位(0 基位置 ${i})` };
      continue;
    }
    if (B64_VAL[code] < 0) return { ok: false, msg: `base64:第 ${i} 个字符非法(仅接受 ASCII 标准字母表与 = 填充)` };
  }
  const q = n - 4;
  const c0 = s[q], c1 = s[q + 1], c2 = s[q + 2], c3 = s[q + 3];
  let data;
  if (c3 === '=') {
    if (c2 === '=') {
      if (c0 === '=' || c1 === '=') return { ok: false, msg: `base64:填充非法(0 基位置 ${q})` };
      data = 2;
    } else {
      if (c0 === '=' || c1 === '=') return { ok: false, msg: `base64:填充非法(0 基位置 ${q})` };
      data = 3;
    }
  } else {
    if (c0 === '=' || c1 === '=' || c2 === '=') return { ok: false, msg: `base64:填充非法(0 基位置 ${q})` };
    data = 4;
  }
  if (data === 2) {
    if ((B64_VAL[s.charCodeAt(q + 1)] & 0x0F) !== 0) return { ok: false, msg: `base64:非零尾随位(0 基位置 ${q + 1})` };
  } else if (data === 3) {
    if ((B64_VAL[s.charCodeAt(q + 2)] & 0x03) !== 0) return { ok: false, msg: `base64:非零尾随位(0 基位置 ${q + 2})` };
  }
  // 至此输入已是规范编码;Buffer 的解码结果唯一确定
  return { ok: true, buf: Buffer.from(s, 'base64') };
}

const UTF8_REASON_TEXT = {
  truncated: '序列被截断',
  overlong: '过长编码',
  surrogate: '编码了代理项',
  'out-of-range': '码点超过 U+10FFFF',
  'invalid-continuation': '非法续字节',
  continuation: '游离续字节',
  'invalid-lead': '非法首字节',
};

// 严格 UTF-8 扫描(拒绝过长编码/代理项编码/>U+10FFFF/截断/游离续字节/非法续字节;BOM 作为内容允许)。
// 续字节语义区分:序列首位即 10xxxxxx = 游离续字节;期望续字节处取到非续字节 = 非法续字节。
// 返回 {ok:true, count}(count = Unicode 标量值个数)或 {ok:false, offset, reason}。
function utf8Scan(buf) {
  const n = buf.length;
  let i = 0, count = 0;
  while (i < n) {
    const b0 = buf[i];
    if (b0 < 0x80) { i += 1; count++; continue; }
    if (b0 >= 0xC2 && b0 <= 0xDF) {
      if (i + 1 >= n) return { ok: false, offset: i, reason: 'truncated' };
      const b1 = buf[i + 1];
      if ((b1 & 0xC0) !== 0x80) return { ok: false, offset: i + 1, reason: 'invalid-continuation' };
      i += 2; count++; continue;
    }
    if (b0 >= 0xE0 && b0 <= 0xEF) {
      if (i + 2 >= n) return { ok: false, offset: i, reason: 'truncated' };
      const b1 = buf[i + 1], b2 = buf[i + 2];
      if ((b1 & 0xC0) !== 0x80) return { ok: false, offset: i + 1, reason: 'invalid-continuation' };
      if ((b2 & 0xC0) !== 0x80) return { ok: false, offset: i + 2, reason: 'invalid-continuation' };
      if (b0 === 0xE0 && b1 < 0xA0) return { ok: false, offset: i, reason: 'overlong' };
      if (b0 === 0xED && b1 > 0x9F) return { ok: false, offset: i, reason: 'surrogate' };
      i += 3; count++; continue;
    }
    if (b0 >= 0xF0 && b0 <= 0xF4) {
      if (i + 3 >= n) return { ok: false, offset: i, reason: 'truncated' };
      const b1 = buf[i + 1], b2 = buf[i + 2], b3 = buf[i + 3];
      if ((b1 & 0xC0) !== 0x80) return { ok: false, offset: i + 1, reason: 'invalid-continuation' };
      if ((b2 & 0xC0) !== 0x80) return { ok: false, offset: i + 2, reason: 'invalid-continuation' };
      if ((b3 & 0xC0) !== 0x80) return { ok: false, offset: i + 3, reason: 'invalid-continuation' };
      if (b0 === 0xF0 && b1 < 0x90) return { ok: false, offset: i, reason: 'overlong' };
      if (b0 === 0xF4 && b1 > 0x8F) return { ok: false, offset: i, reason: 'out-of-range' };
      i += 4; count++; continue;
    }
    if (b0 >= 0x80 && b0 <= 0xBF) return { ok: false, offset: i, reason: 'continuation' };
    if (b0 === 0xC0 || b0 === 0xC1) return { ok: false, offset: i, reason: 'overlong' };
    return { ok: false, offset: i, reason: 'invalid-lead' };
  }
  return { ok: true, count };
}

function utf8ErrText(scan) {
  return `utf8:字节偏移 ${scan.offset}: ${UTF8_REASON_TEXT[scan.reason] ?? '非法 UTF-8'}`;
}

// 严格 UTF-8 编码:输入含孤立代理项即 Err(位置 = UTF-16 索引);与 str.to_bytes 的宽松
// U+FFFD 替换不同(两者并存,GUIDE 明示)。
function utf8EncodeStrict(s) {
  const out = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xD800 && c <= 0xDBFF) {
      const c2 = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
      if (c2 >= 0xDC00 && c2 <= 0xDFFF) {
        const cp = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
        out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
        i++;
        continue;
      }
      return { ok: false, offset: i };
    }
    if (c >= 0xDC00 && c <= 0xDFFF) return { ok: false, offset: i };
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
    else out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
  }
  return { ok: true, bytes: out };
}

// 码点计数 helper:str.char_len() 与 std.unicode.char_len 共用(禁止两份实现)。
function charLenOf(s) { return [...s].length; }

// 每码点一个数值;孤立代理项按 UTF-16 码元值 0xD800–0xDFFF 出现(与既有 str 码点口径一致)。
function codepointsOf(s) {
  const out = [];
  for (const ch of s) out.push(ch.codePointAt(0));
  return out;
}

// ===================== ADR-036 Wave 2 B3 T3/T4:gzip 封装 / flag 解析 helper =====================
// 模块级函数(不进 class Interp):不改变 §132 tree 生成器化静态清单锁的 class 方法集合(leaves=71)。
// 约定:Err 文本 = 固定中文 + 0 基位置/固定原因,绝不回显输入内容(污值安全);Err 恒净 str。

const COMPRESS_MAX_OUT = 268435456; // 256 MiB(与默认 maxAlloc 同量级;max_out 硬上限)

// 单成员 gzip(level 6)+ 头归一:MTIME(4..7)=0、OS(9)=255(unknown)。CRC32/ISIZE 只覆盖
// 解压数据,归一头字段不需要重算校验。不承诺跨 Node/zlib 版本压缩字节相同(ADR §4.3)。
function gzipEncodeNorm(buf) {
  try {
    const out = nodeZlib.gzipSync(buf, { level: 6 });
    out[4] = 0; out[5] = 0; out[6] = 0; out[7] = 0; // MTIME = 0
    out[9] = 255; // OS = unknown
    return { ok: true, buf: out };
  } catch {
    return { ok: false, msg: 'compress:gzip 压缩失败' };
  }
}

// 有上限解压:max_out 合法域由调用方先特判(1..256 MiB;0 不得传给 zlib——Node
// maxOutputLength 要求 >=1,否则 ERR_OUT_OF_RANGE)。支持 Node 默认多成员拼接;
// 用 sync `info:true` 的 engine.bytesWritten 检测尾随字节(见下)。错误按 e.code
// 映射固定中文,不透传 zlib 英文消息。
function gunzipBounded(buf, maxOut) {
  try {
    // ADR §4.3 "尾随非 gzip 字节 → Err":Node/zlib 默认把成员后的 0 字节当尾部填充并
    // 忽略其后全部输入(如成员 + [0,0x58] 会被当成合法)。用 sync `info:true` 返回的
    // engine.bytesWritten(实际消费的输入字节数)对比 buf.length:任何尾随字节(含 0 填充
    // 及其后内容)→ 拒。合法 gzip(末字节 0 或非 0)、空 gzip、多成员(无尾随)均相等。
    // Node 18+ 均支持 convenience sync 的 `info` 选项(Class Options;Node 18 文档已核实)。
    const r = nodeZlib.gunzipSync(buf, { maxOutputLength: maxOut, info: true });
    if (!r || !r.engine || typeof r.engine.bytesWritten !== 'number') {
      return { ok: false, msg: 'compress:gzip 内部错误' };
    }
    if (r.engine.bytesWritten !== buf.length) {
      return { ok: false, msg: 'compress:非法 gzip 数据' };
    }
    return { ok: true, buf: r.buffer };
  } catch (e) {
    const code = e && e.code;
    if (code === 'Z_DATA_ERROR' || code === 'Z_BUF_ERROR') return { ok: false, msg: 'compress:非法 gzip 数据' };
    if (code === 'ERR_BUFFER_TOO_LARGE') return { ok: false, msg: 'compress:解压输出超过上限' };
    if (code === 'ERR_OUT_OF_RANGE') return { ok: false, msg: 'compress:解压参数非法' };
    return { ok: false, msg: 'compress:gzip 内部错误' };
  }
}

// CLI 长选项解析(ADR §4.4,v1 刻意最小):仅 --name(bool)/--name=value/--name value;
// 不支持短选项;-- 之后全为位置参数;单独 - 是位置参数;value 选项取下一 token(即使以 - 开头);
// bool 带 = → Err;重复同名最后一次胜出、Map 插入序保持首次出现位置。
// spec 非法(空名/重复名/同时出现在 bools 与 values/名字含 = 或空白)→ M4001(程序员错误,
// spec 是净值可进消息)。Err 只含 0 基位置与固定原因,不回显 token。
const FLAG_BAD_SPEC_NAME = /[=\s]/;
function flagParseImpl(argsVec, boolsVec, valuesVec, span) {
  const bools = boolsVec.a.map((x) => x.v);
  const values = valuesVec.a.map((x) => x.v);
  const boolSet = new Set();
  for (let i = 0; i < bools.length; i++) {
    const n = bools[i];
    if (n.length === 0) throw new Panic('M4001', `flag.parse:非法 spec:bools 第 ${i} 项选项名为空`, span);
    if (FLAG_BAD_SPEC_NAME.test(n)) throw new Panic('M4001', `flag.parse:非法 spec:选项名 "${n}" 含 '=' 或空白`, span);
    if (boolSet.has(n)) throw new Panic('M4001', `flag.parse:非法 spec:选项名 "${n}" 重复`, span);
    boolSet.add(n);
  }
  const valSet = new Set();
  for (let i = 0; i < values.length; i++) {
    const n = values[i];
    if (n.length === 0) throw new Panic('M4001', `flag.parse:非法 spec:values 第 ${i} 项选项名为空`, span);
    if (FLAG_BAD_SPEC_NAME.test(n)) throw new Panic('M4001', `flag.parse:非法 spec:选项名 "${n}" 含 '=' 或空白`, span);
    if (valSet.has(n)) throw new Panic('M4001', `flag.parse:非法 spec:选项名 "${n}" 重复`, span);
    valSet.add(n);
  }
  for (const n of boolSet) {
    if (valSet.has(n)) throw new Panic('M4001', `flag.parse:非法 spec:选项名 "${n}" 同时出现在 bools 与 values`, span);
  }
  const flags = new Map();
  const positional = [];
  const err = (msg) => V.enumv('builtin-res', 'Err', [V.str(msg)]);
  let i = 0;
  let stop = false;
  while (i < argsVec.a.length) {
    const el = argsVec.a[i];
    const tok = el.v;
    if (stop) { positional.push(taintStr(el)); i++; continue; }
    if (tok === '--') { stop = true; i++; continue; }
    if (tok === '-' || tok.length === 0 || tok[0] !== '-') { positional.push(taintStr(el)); i++; continue; }
    if (tok.length >= 2 && tok[1] === '-') {
      const eq = tok.indexOf('=');
      const name = eq >= 0 ? tok.slice(2, eq) : tok.slice(2);
      if (boolSet.has(name)) {
        if (eq >= 0) return err(`flag:第 ${i} 个参数:bool 选项不接受值`);
        flags.set(name, taintStr(V.str('true')));
        i++;
        continue;
      }
      if (valSet.has(name)) {
        if (eq >= 0) {
          const val = tok.slice(eq + 1);
          flags.set(name, taintStr(V.str(val)));
          i++;
        } else {
          if (i + 1 >= argsVec.a.length) return err(`flag:第 ${i} 个参数:选项缺少值`);
          flags.set(name, taintStr(argsVec.a[i + 1]));
          i += 2;
        }
        continue;
      }
      return err(`flag:第 ${i} 个参数:未知选项`);
    }
    return err(`flag:第 ${i} 个参数:短选项不受支持`);
  }
  return V.enumv('builtin-res', 'Ok', [V.tuple([V.map(flags), V.vec(positional)])]);
}

// ===================== 窄型绑定归一(v0.87,plan §4.13.7 / v0.85 审查 M1) =====================

// 窄型声明名 → [bits, signed]。只有这六个名字构成"绑定归一"边界;i64/u64 恒为
// 运行时原生死(归一无意义),Ptr[u8]/Vec[u8] 等带实参类型不是窄型声明位。
export const NARROW_INT_NAMES = {
  i8: [8, true], i16: [16, true], i32: [32, true],
  u8: [8, false], u16: [16, false], u32: [32, false],
};

// AST 类型标注 → 窄型规格 {bits, signed} | null。仅裸 TName 命中(泛型实参 args
// 非空即容器/Ptr 面,一律不归一——元素/字段位是登记的遗留边界,见报告)。
export function narrowSpecOfTyAst(t) {
  if (t && t.nt === 'TName' && !(t.args && t.args.length)) {
    const spec = NARROW_INT_NAMES[t.name];
    if (spec) return { bits: spec[0], signed: spec[1] };
  }
  return null;
}

// checker 类型 → 窄型规格 {bits, signed} | null(k:'int' 且 bits<64;i64/u64/泛型
// 参数/别名一律 null)。
export function narrowSpecOfTy(t) {
  if (t && t.k === 'int' && typeof t.bits === 'number' && t.bits < 64) {
    return { bits: t.bits, signed: !!t.signed };
  }
  return null;
}

// ===================== 声明类型规格树(v0.88,plan §4.13.7 四边界归一) =====================
//
// v0.87 的归一规格只有"窄型 int 叶"(narrowSpecOfTyAst/narrowSpecOfTy);v0.88 把
// 规格升级为树,覆盖登记的四条遗留边界(struct 字段/Vec 元素/无标注 lambda 形参/
// 元组模式);v0.89 同族收口再扩两支(Map 值位/lambda 返回位)。规格树形态:
//   {bits, signed}        窄型 int 叶(重标)
//   {el: <spec>}          Vec[el](逐元素归一 + 给 vec 值打 __elemTy 供 push/写归一)
//   {ts: [spec|null...]}  元组(逐分量;null 分量不归一)
//   {fields: {名: spec}}  结构体(逐字段归一 + 给 struct 值打 __spec 供字段写归一)
//   {kt: <spec|null>, vt: <spec|null>}  Map(值位按 vt 递归归一 + 给 map 值打 __valTy
//                         供 set/下标写归一;键位归一实际空转——键存储为 JS number
//                         原语无标签位,键位守门在 checker 越界键字面量 M3002;{kt}
//                         为文档性声明,审查 m2 修正注释口径)
//   {fn: {ret: <spec>}}   fn(ret 窄)(闭包值打 __retSpec 供 callClosure 返回归一)
//   null                  其余类型不归一(i64/u64 运行时原生死;enum payload 在构造位
//                         按 def 归一不走规格树,泛型为登记遗留)

const SPEC_DEPTH_LIMIT = 24; // 递归深度守卫(嵌套容器/递归结构体防御;合法面远小于此)

// AST 类型标注 → 规格树 | null。裸窄型 TName → 叶;Vec[<可归一元素>] → {el};
// Map[k, v](任一位可归一)→ {kt, vt}(v0.89);TTuple → {ts}(任一分量可归一才成树);
// 命名结构体/其余 → null(AST 侧无 checker 解析,struct 声明走 declaredSpecOfStructDef;
// enum payload 在构造位按 def.variants 归一,不经本函数)。
export function declaredSpecOfTyAst(t, depth = 0) {
  if (!t || typeof t !== 'object' || depth > SPEC_DEPTH_LIMIT) return null;
  if (t.nt === 'TName') {
    if (!(t.args && t.args.length)) {
      const spec = NARROW_INT_NAMES[t.name];
      return spec ? { bits: spec[0], signed: spec[1] } : null;
    }
    if (t.name === 'Vec' && t.args.length === 1) {
      const el = declaredSpecOfTyAst(t.args[0], depth + 1);
      return el ? { el } : null;
    }
    if (t.name === 'Map' && t.args.length === 2) {
      const kt = declaredSpecOfTyAst(t.args[0], depth + 1);
      const vt = declaredSpecOfTyAst(t.args[1], depth + 1);
      // R2(v1.27.2):Map 键类型标签(整/浮/布/串 + 窄宽/符号)——kt 保持既有窄键归一叶,
      // ktag 独立携带键类型标签(含 i64/u64/f32/f64 宽度与符号)。未知键型(泛型/别名)留 null。
      const ktag = keyTagOfAstTy(t.args[0]);
      return (kt || vt || ktag) ? { kt, vt, ktag } : null;
    }
    return null;
  }
  if (t.nt === 'TTuple') {
    const ts = (t.ts ?? []).map((x) => declaredSpecOfTyAst(x, depth + 1));
    return ts.some(Boolean) ? { ts } : null;
  }
  // v0.89(§4.13.7):fn 标注((params) -> ret)——返回位可归一才成树({fn:{ret}});
  // 形参位不进规格(fn 形参的归一由 lambda 自身 narrowParamTypes/AST 标注承担)。
  if (t.nt === 'TFn') {
    const ret = declaredSpecOfTyAst(t.ret, depth + 1);
    return ret ? { fn: { ret } } : null;
  }
  return null;
}

// "let 模式 × 标注" → 规格树 | null。PTuple 模式配 TTuple 标注逐位置递归(嵌套元组
// 模式同构下推);其余形态(PIdent/PWild)退化为对整个标注取规格。
export function declaredSpecOfPatAst(pat, t, depth = 0) {
  if (!t || typeof t !== 'object' || depth > SPEC_DEPTH_LIMIT) return null;
  if (pat && pat.nt === 'PTuple' && t.nt === 'TTuple' && pat.pats.length === t.ts.length) {
    const ts = pat.pats.map((p, i) => declaredSpecOfPatAst(p, t.ts[i], depth + 1));
    return ts.some(Boolean) ? { ts } : null;
  }
  return declaredSpecOfTyAst(t, depth);
}

// 结构体声明 → 字段规格树({fields}) | null。字段类型优先取 checker 解析后的
// rtype(可下钻嵌套结构体字段),缺省回退 AST;泛型字段(rtype 含 param)→ null。
// def.__normSpec 缓存(decl 对象进程内存活,编译/解释两阶段共享)。
  // 注(审查 m3):__normSpec 缓存写入不区分 depth——若首调发生在 >20 层嵌套链中段,
  // depth 受限的残缺结果会被固化(实际影响趋零:合法面远小于 24 层窄型嵌套)。
export function declaredSpecOfStructDef(def, depth = 0) {
  if (!def || typeof def !== 'object' || depth > SPEC_DEPTH_LIMIT) return null;
  if (def.__normSpec !== undefined) return def.__normSpec;
  const fields = {};
  let any = false;
  for (const f of def.fields ?? []) {
    const fs = f.rtype ? declaredSpecOfTy(f.rtype, depth + 1) : declaredSpecOfTyAst(f.type, depth + 1);
    if (fs) { fields[f.name] = fs; any = true; }
  }
  const spec = any ? { fields } : null;
  try { def.__normSpec = spec; } catch { /* 冻结对象防御:缓存失败仅损失复用 */ }
  return spec;
}

// checker 类型 → 规格树 | null(memory 编译/AOT wire 通用:wire 的 vec/tuple/int/map
// 完整回传判别字段;struct wire 只有名字无 def → null——struct 值恒在 ctor 归一,
// 传参/返回归一对 struct 是防御性重复,见报告;fn 类型 → {fn:{ret}}(v0.89:闭包
// 形参经 fn(ret 窄) 类型归一时打 __retSpec)。
export function declaredSpecOfTy(t, depth = 0) {
  if (!t || typeof t !== 'object' || depth > SPEC_DEPTH_LIMIT) return null;
  // v1.20.0(plan §16.1.1,R1 运行时擦除):Future[T] 的运行时值 ≡ T 的载荷 —— async fn 的
  // 返回规格必须穿透包装取载荷规格,否则 `async fn f() -> Vec[u8]` 的返回边界归一
  // (窄型元素重标 + __elemTy)会被静默跳过(tree/VM 同源). Future 不出现在形参位
  // (用户不可标注 Future,D1),故本分支只服务 async fn 的 sig.ret。
  if (t.k === 'future') return declaredSpecOfTy(t.el, depth + 1);
  if (t.k === 'int' && typeof t.bits === 'number' && t.bits < 64) {
    return { bits: t.bits, signed: !!t.signed };
  }
  if (t.k === 'vec') {
    const el = declaredSpecOfTy(t.el, depth + 1);
    return el ? { el } : null;
  }
  if (t.k === 'map') {
    const kt = declaredSpecOfTy(t.kt, depth + 1);
    const vt = declaredSpecOfTy(t.vt, depth + 1);
    // R2(v1.27.2):Map 键类型标签(与 declaredSpecOfTyAst 同口径;checker 类型面)。
    const ktag = keyTagOfCheckerTy(t.kt);
    return (kt || vt || ktag) ? { kt, vt, ktag } : null;
  }
  if (t.k === 'tuple') {
    const ts = (t.ts ?? []).map((x) => declaredSpecOfTy(x, depth + 1));
    return ts.some(Boolean) ? { ts } : null;
  }
  if (t.k === 'fn') {
    const ret = declaredSpecOfTy(t.ret, depth + 1);
    return ret ? { fn: { ret } } : null;
  }
  if (t.k === 'struct' && t.def) return declaredSpecOfStructDef(t.def, depth);
  return null;
}

// 规格树相等(幂等快路径:已按同规格归一的值直接返回,免逐元素重扫)。
function specEq(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (a.bits !== undefined || b.bits !== undefined) return a.bits === b.bits && a.signed === b.signed;
  if (a.el || b.el) return !!a.el && !!b.el && specEq(a.el, b.el);
  if (a.ts || b.ts) {
    if (!a.ts || !b.ts || a.ts.length !== b.ts.length) return false;
    return a.ts.every((x, i) => specEq(x, b.ts[i]));
  }
  if (a.fields || b.fields) {
    if (!a.fields || !b.fields) return false;
    const ka = Object.keys(a.fields);
    const kb = Object.keys(b.fields);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => specEq(a.fields[k], b.fields[k]));
  }
  // v0.89(§4.13.7):Map {kt,vt} 与 fn {fn:{ret}} 规格相等(幂等快路径;嵌套容器位
  // Vec[Map[str,u8]] 等经 el 分支递归到达)。null 位(不可归一)按同值判等。
  if (a.kt !== undefined || a.fn !== undefined || b.kt !== undefined || b.fn !== undefined) {
    if (a.kt !== undefined && b.kt !== undefined) {
      if (!specEq(a.kt, b.kt) || !specEq(a.vt, b.vt)) return false;
      // R2(v1.27.2):Map 规格附带键标签 ktag;旧规格(无 ktag)与新规格不等(缺省=旧行为)。
      if (a.ktag === undefined && b.ktag === undefined) return true;
      return keyTagEq(a.ktag ?? null, b.ktag ?? null);
    }
    if (a.fn !== undefined && b.fn !== undefined) return specEq(a.fn.ret, b.fn.ret);
    return false;
  }
  return false;
}

// 绑定边界归一(v0.88 规格树递归;v0.89 扩 Map/fn 两支):
//   叶 {bits,signed} → 窄型 int 重标(v0.87 语义逐字不变,V.int 池载体同形态);
//   {el} + vec      → 逐元素递归归一,新 vec 对象携带 __elemTy(push/insert/extend/
//                     元素写归一的依据;deepCopy/slice/clone 保留标签);
//   {ts} + tuple    → 逐分量递归(分量规格 null 不归一);
//   {fields} + struct → 逐字段递归,新 struct 对象携带 __spec(字段写归一的依据);
//   {kt,vt} + map   → 键/值位递归归一(v0.89;键位重标后在 normKey 存储位落为原语,
//                     归一的可见面 = 越界键防御性 panic),新 map 对象携带 __valTy
//                     (set/下标写归一的依据;deepCopy/clone 保留标签);
//   {fn:{ret}} + closure → 闭包值挂 __retSpec(v0.89;callClosure 返回归一的依据;
//                     fnref 不挂——fnref 调用走 callUser 按 sig 归一,已覆盖)。
// 主路径 = 已在界内的重标(类型检查流保证:checker 拒绝 i64→窄型的隐式绑定与越界
// 字面量,as/to_* 结果恒 fit,算术结果带窄 bits 且经 fits 门)——重标只改运行时 bits
// 标签,str()/比较/deepCopy 对界内值输出不变。fits 失败在检查器合法程序可达的路径 =
// 静默算术链(登记遗留边界的读位)流经归一边界;其余为防御路径 → M4002 panic,模板
// 对齐 panicOverflow(intBinSlow 同款 `i<bits><u>` 渲染),后缀"(绑定归一)"点明溢出
// 发生在绑定边界而非算术处。
export function normBindValue(v, spec, span = null) {
  if (!spec || !v) return v;
  if (spec.bits !== undefined) {
    if (v.t !== 'int') return v;
    if (v.bits === spec.bits && v.signed === spec.signed) return v;
    if (!fits(v.v, spec.bits, spec.signed)) {
      throw new Panic('M4002', `整数溢出:${v.v} 超出 i${spec.bits}${spec.signed ? '' : 'u'} 范围(绑定归一)`, span);
    }
    return V.int(v.v, spec.bits, spec.signed);
  }
  if (spec.el) {
    if (v.t !== 'vec') return v;
    if (v.__elemTy && specEq(v.__elemTy, spec.el)) return v;
    return { t: 'vec', a: v.a.map((x) => normBindValue(x, spec.el, span)), __elemTy: spec.el };
  }
  if (spec.ts) {
    if (v.t !== 'tuple') return v;
    return { t: 'tuple', a: v.a.map((x, i) => normBindValue(x, spec.ts[i], span)) };
  }
  if (spec.fields) {
    if (v.t !== 'struct') return v;
    if (v.__spec && specEq(v.__spec, spec)) return v;
    const fields = new Map();
    for (const [k, val] of v.fields) {
      // 规格外字段走 deepCopy(审查 m2 注):全部调用路径传入值已是私有副本(evalStructLit/
      // callUser/SETFIELD/MAKESTRUCT/BIND 均先 deepCopy),此处深拷贝属防御性冗余——
      // 大 Vec 字段会多付一次全量拷贝;保留以对齐 {ts} 分支的保守口径,perf 另裁。
      fields.set(k, spec.fields[k] ? normBindValue(val, spec.fields[k], span) : deepCopy(val));
    }
    return { t: 'struct', def: v.def, name: v.name, fields, __spec: spec };
  }
  // v0.89(§4.13.7):Map 值位——{kt,vt} 规格(键/值位递归;新 map 对象 __valTy 恒按
  // 规格重建,不继承来源标签——声明 Map[str,i64] 的绑定不得沿用来源 u8 标签)。无幂等
  // Map {kt,vt}:值位按 vt 递归归一 + __valTy 打标;键位归一实际空转(审查 m2 修正
  // 注释口径:窄键经 normKey 存储为 number 原语,叶规格对 float 直返——键位守门在
  // checker 的越界键字面量 M3002,运行时防御 panic 对实际键表示不可达;{kt} 位为
  // 文档性声明)。重建 = 语义;调用面均为窄值 map,规模小。
  // R2(v1.27.2):键位同携带键类型标签(__keyTy,由 spec.ktag 取;旧规格无 ktag → null
  // 保持旧行为)——keyValue 按来源 __keyTy 重标后 normKey 仍落原语存储;新 map 标签
  // 恒按声明规格重建(含窄宽/符号,键迭代/算术保型)。
  if (spec.kt !== undefined) {
    if (v.t !== 'map') return v;
    const m = new Map();
    const keyTy = spec.ktag ? keyTagOfSpec(spec.ktag) : null;
    for (const [k, val] of v.m) {
      const kv = normBindValue(keyValue(k, v.__keyTy ?? null), spec.kt, span);
      m.set(normKey(kv), normBindValue(val, spec.vt, span));
    }
    return { t: 'map', m, __valTy: spec.vt ?? null, __keyTy: keyTy };
  }
  // v0.89(§4.13.7):lambda 返回位——{fn:{ret}} 规格给闭包挂 __retSpec(vclose 同形
  // 态处理;fnref 保持原样)。优先 __retSpec 打标通道(tree callClosure 读),VM 侧
  // vclose 返回归一走 narrowSpecs.ret(compileLambda 自 narrowRetSpec 回写构建)。
  if (spec.fn !== undefined) {
    if (v.t !== 'closure' && v.t !== 'vclose') return v;
    if (v.__retSpec && specEq(v.__retSpec, spec.fn.ret)) return v;
    return { ...v, __retSpec: spec.fn.ret };
  }
  return v;
}

// v0.89(§4.13.7 M1b,推断型静默面——值标签驱动):构造位元素统一窄标签 → 元素规格。
// 全部元素为同一 (bits,signed) 的窄型 int(运行时标签即事实类型——后缀字面量/已归一
// 绑定/窄型算术结果)→ 返回叶规格;空容器/含 i64 标签或非 int 元素/标签不一致 → null
// (不打标)。与声明驱动正交:有标注用声明规格(let 归一覆盖),无标注用值标签。
// tree(VecLit/MapLit)与 VM(MAKEVEC/MAKEMAP)共享本判定,双引擎同判据。
export function uniformNarrowSpec(items) {
  if (!items || items.length === 0) return null;
  let spec = null;
  for (const x of items) {
    if (!x || x.t !== 'int' || typeof x.bits !== 'number' || x.bits >= 64) return null;
    if (!spec) spec = { bits: x.bits, signed: !!x.signed };
    else if (x.bits !== spec.bits || x.signed !== spec.signed) return null;
  }
  return spec;
}

// R2(v1.27.2):Map 键类型标签基础设施(单一事实来源;tree/VM/compiler/wasm/wire 共用)。
// AST 类型标注名 → 键标签(仅裸 TName 标量类型;别名/泛型/容器 → null)。
function keyTagOfAstTy(t) {
  if (!t || t.nt !== 'TName' || (t.args && t.args.length)) return null;
  switch (t.name) {
    case 'i8': return { kind: 'int', bits: 8, signed: true };
    case 'i16': return { kind: 'int', bits: 16, signed: true };
    case 'i32': return { kind: 'int', bits: 32, signed: true };
    case 'i64': return { kind: 'int', bits: 64, signed: true };
    case 'u8': return { kind: 'int', bits: 8, signed: false };
    case 'u16': return { kind: 'int', bits: 16, signed: false };
    case 'u32': return { kind: 'int', bits: 32, signed: false };
    case 'u64': return { kind: 'int', bits: 64, signed: false };
    case 'f32': return { kind: 'float', bits: 32 };
    case 'f64': return { kind: 'float', bits: 64 };
    case 'bool': return { kind: 'bool' };
    case 'str': return { kind: 'str' };
    default: return null;
  }
}

// checker 类型 → 键标签(int 含 bits/signed;float 含 bits;bool/str;其余 null)。
function keyTagOfCheckerTy(t) {
  if (!t || typeof t !== 'object') return null;
  if (t.k === 'int' && typeof t.bits === 'number') return { kind: 'int', bits: t.bits, signed: !!t.signed };
  if (t.k === 'float' && typeof t.bits === 'number') return { kind: 'float', bits: t.bits };
  if (t.k === 'bool') return { kind: 'bool' };
  if (t.k === 'str') return { kind: 'str' };
  return null;
}

// 规格键位 spec.kt / 标签 → 规范键标签(深拷纯数据;窄型叶 {bits,signed} → int 标签)。
export function keyTagOfSpec(kt) {
  if (!kt) return null;
  if (typeof kt === 'string') return normKeyTag(kt);
  const kind = typeof kt.kind === 'string' ? kt.kind : null;
  if (kind === 'int') return { kind: 'int', bits: typeof kt.bits === 'number' ? kt.bits : 64, signed: kt.signed === undefined ? true : !!kt.signed };
  if (kind === 'float') return { kind: 'float', bits: typeof kt.bits === 'number' ? kt.bits : 64 };
  if (kind === 'bool') return { kind: 'bool' };
  if (kind === 'str') return { kind: 'str' };
  if (kt.bits !== undefined) return { kind: 'int', bits: kt.bits, signed: !!kt.signed };
  return null;
}

// 键标签判等(用于规格幂等比较;兼容旧字符串形态;null=无标签)。
function keyTagEq(a, b) {
  const x = normKeyTag(a), y = normKeyTag(b);
  if (!x || !y) return x === y;
  if (x.kind !== y.kind) return false;
  if (x.kind === 'int') return x.bits === y.bits && (x.signed === undefined ? true : !!x.signed) === (y.signed === undefined ? true : !!y.signed);
  if (x.kind === 'float') return x.bits === y.bits;
  return true;
}

// wire 键标签形态校验(artifact.js validateArtifact 消费;旧 wire 缺 kt 合法=旧行为)。
export function isWireKeyTag(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  if (x.kind === 'int') return (x.bits === 8 || x.bits === 16 || x.bits === 32 || x.bits === 64) && typeof x.signed === 'boolean';
  if (x.kind === 'float') return x.bits === 32 || x.bits === 64;
  if (x.kind === 'bool' || x.kind === 'str') return true;
  return false;
}

// 字面量键运行时值 → 全同标量类型+宽度/符号的键标签(空/混合/非标量 → null;MapLit 用)。
export function uniformKeyTag(keys) {
  if (!keys || keys.length === 0) return null;
  let tag = null, sig = null;
  for (const k of keys) {
    let cur = null;
    if (k && k.t === 'int') cur = { kind: 'int', bits: typeof k.bits === 'number' ? k.bits : 64, signed: !!k.signed };
    else if (k && k.t === 'float') cur = { kind: 'float', bits: typeof k.bits === 'number' ? k.bits : 64 };
    else if (k && k.t === 'bool') cur = { kind: 'bool' };
    else if (k && k.t === 'str') cur = { kind: 'str' };
    if (!cur) return null;
    const s = cur.kind + ':' + (cur.bits ?? '') + ':' + (cur.signed ?? '');
    if (sig === null) { sig = s; tag = cur; }
    else if (sig !== s) return null;
  }
  return tag;
}

// ===================== panic 信号 =====================

export class Panic {
  constructor(code, message, span = null) {
    this.code = code; this.message = message; this.span = span;
    this.stack = [];
    this.cause = null;   // v0.30 错误链:{code, message, stack:[{name,file,line,col}]} | null
  }
}

export class RetSig { constructor(value) { this.value = value; } }

// ===================== 参数化效果 fs 运行时强制(ADR-021,P1 6.2)=====================
// 授权形态三值:undefined = 该帧未声明 fs 效果(透明,不产生授权栈条目);
// null = 裸 fs(无界授权,现行为);string[] = 参数化模式集(强制检查)。

// 效果声明列表(AST)→ fs 授权形态(联调定稿:A 的 parser 形态 = 节点 {name, span, param?},
// param 为单数字符串;同一 with 列表多个 fs(模式) = 授权集并集——checker effectParams
// 同口径"并集、声明序去重、裸 dominates")。返回:undefined = 未声明 fs(透明,不产生
// 授权栈条目);null = 裸 fs(无界授权,现行为);string[] = 参数化模式集。
// 兼容读取面保留多字段防御(params/patterns/args/param/arg,元素 string 或 {v}/{val} 节点)。
function fsAuthOfEffects(effects) {
  if (!Array.isArray(effects)) return undefined;
  let hasFs = false;
  const pats = [];
  for (const eff of effects) {
    if (!eff || eff.name !== 'fs') continue;
    hasFs = true;
    const raw = eff.params ?? eff.patterns ?? eff.args ?? eff.param ?? eff.arg;
    if (raw === undefined || raw === null) return null; // 裸 fs = 无界,dominates 并集(零破坏锚)
    const arr = Array.isArray(raw) ? raw : [raw];
    for (const x of arr) {
      const s = typeof x === 'string' ? x : (x?.v ?? x?.val);
      if (typeof s === 'string' && !pats.includes(s)) pats.push(s); // 声明序去重(确定性)
    }
  }
  if (!hasFs) return undefined;
  return pats;
}

// checker sig 形态(checker entry/AOT wire 防御面)。联调定稿:A 形态 = sig.effectParams
// 为 Map<'fs', string[]>(仅参数化效果登记;缺省/裸 = 无界)。兼容面:sig.effects 名单
// (Set(string) 或含对象项;现状 AOT wire 只保效果名——带参程序 AOT 帧降级裸 fs 语义,
// batch 2 收口 wire 形态,如实登记)。
function fsAuthOfSig(sig) {
  if (!sig) return undefined;
  const ep = sig.effectParams;
  if (ep && typeof ep.get === 'function' && ep.has('fs')) {
    const arr = ep.get('fs');
    return Array.isArray(arr) ? arr.slice() : [];
  }
  const sigEffects = sig.effects;
  if (!sigEffects || typeof sigEffects[Symbol.iterator] !== 'function') return undefined;
  for (const eff of sigEffects) {
    if (typeof eff === 'string') {
      if (eff === 'fs') return null; // 名单只有名:裸 fs = 无界(AOT 降级语义)
      continue;
    }
    if (eff && eff.name === 'fs') {
      const raw = eff.params ?? eff.patterns ?? eff.param;
      if (raw === undefined || raw === null) return null;
      const arr = Array.isArray(raw) ? raw : [raw];
      return arr.map((x) => (typeof x === 'string' ? x : (x?.v ?? x?.val))).filter((s) => typeof s === 'string');
    }
  }
  return undefined;
}

// 帧 → 授权形态:先 AST decl.effects(源码模式;模块 fn/本地函数副表同源),后 checker
// sig(AOT wire/防御)。导出供 vm.js 字节码帧路径复用(同一事实来源,tree/VM 同口径)。
export function fsFrameAuth(entry) {
  const d = fsAuthOfEffects(entry?.decl?.effects);
  if (d !== undefined) return d;
  return fsAuthOfSig(entry?.sig);
}

// ===================== 参数化效果 net/exec 运行时强制(ADR-022,P1 6.2 batch 3)=====================
// 授权三值形态与 fs 完全同构(undefined = 该帧未声明该效果(透明,不产生授权栈条目);
// null = 裸效果(无界授权,零破坏锚);string[] = 参数化集(强制检查))。net 的参数
// = host 集并集;exec 的参数 = allowlist 并集;裸 dominates(同一声明混列裸名即无界,
// 与 fsAuthOfEffects 同口径)。

// 参数载荷 → 字符串集(声明序去重)。联调防御读取面(ADR-022 §1 文法:A 的 parser
// 落地后校准):namedKey 命名键节点({host: ...}/{allow: [...]});fs 先例的多字段
// 兼容面(params/patterns/args/param/arg)在调用方展开;元素 string 或 {v}/{val} 节点。
// 提取不出任何字符串 → [](空集 = 该域全拒,fail-closed)——绝不因形态未知而放行。
function paramStringsOf(raw, namedKey) {
  if (raw === undefined || raw === null) return null;
  let cur = raw;
  if (!Array.isArray(cur) && typeof cur === 'object' && cur[namedKey] !== undefined) cur = cur[namedKey];
  const arr = Array.isArray(cur) ? cur : [cur];
  const out = [];
  for (const x of arr) {
    const s = typeof x === 'string' ? x : (x?.v ?? x?.val ?? x?.[namedKey]);
    if (typeof s === 'string' && !out.includes(s)) out.push(s);
  }
  return out;
}

// ===================== net scheme 域(v1.12.0,ADR-023 §3,P1 6.2 batch 4)=====================
// scheme 是 net 域内的第二授权维:请求放行 = host ∈ host 授权集 **且**(无 scheme 授权 ∨
// URL scheme ∈ scheme 授权集);未声明 scheme 键 = 任意 scheme 授权(裁决口径,零破坏锚——
// 既有 net(host = ...) 程序运行时行为逐字节不变)。scheme 授权集随帧授权入栈/出栈,承载
// 形态 = **host 授权数组上的非枚举属性 `schemes`**(仅声明了 scheme 的帧附加):帧授权的
// push/pop 消费方(interp callUser/callLocalFn 与 vm.js 字节码帧——后者盲推 netAuth 值)
// 无需感知新维;数组形态不变,vm.js/compiler.js/artifact.js 零改动。非枚举 = JSON 序列化
// 不携带:artifact.js 的 netAuth 校验(null | string[])照常通过。诚实登记:**AOT 产物模式
// 不承载 net 程序**(usesNet → `ming build` 一律回退源码模式,v0.62 惯例/v123.67 锚)——
// scheme 授权的全部真实执行面在源码模式(tree/VM 双引擎一致,VM 本地 fn 帧经
// collectLocalAuthTable 副表恒命中),netAuth 值仅在进程内经帧授权栈传递,无 JSON 边界;
// 产物 wire 不含 net 域。netAuthOfSig 的 'net-scheme' 读取为防御面(checker sig 形态,
// effectParamsToWire 按键展开通用序列化已核实,'net-scheme' 键自然容纳)。
const NET_SCHEMES_PROP = 'schemes';

// host 授权数组 + scheme 集 → 带 scheme 维的授权数组(非枚举属性,不改宿主元素)。
// schemes 空/null 或宿主非数组时不附加(纯 host 帧保持既有值形态,零破坏锚)。
function attachNetSchemes(hosts, schemes) {
  if (Array.isArray(schemes) && schemes.length > 0 && Array.isArray(hosts)) {
    try {
      Object.defineProperty(hosts, NET_SCHEMES_PROP, { value: schemes.slice(), enumerable: false, configurable: true });
    } catch { /* 极端封冻对象:scheme 维静默缺省 = 任意 scheme(host 门不受影响) */ }
  }
  return hosts;
}

// 帧/表值 → scheme 授权形态:带非枚举 schemes 属性且非空 = 声明了 scheme 集(强制检查);
// 否则 null = 未声明 scheme 键 = 任意 scheme 授权(裁决口径)。
function netSchemesOf(auth) {
  const s = auth?.[NET_SCHEMES_PROP];
  return Array.isArray(s) && s.length > 0 ? s : null;
}

// net 节点参数载荷 → scheme 集(声明序去重;提取不出 = null)。与 paramStringsOf 同防御面
//(元素 string 或 {v}/{val} 节点;namedKey = 'scheme')。
function netSchemeStringsOf(raw) {
  if (raw === undefined || raw === null) return null;
  let cur = raw;
  if (!Array.isArray(cur) && typeof cur === 'object' && cur.scheme !== undefined) cur = cur.scheme;
  const arr = Array.isArray(cur) ? cur : [cur];
  const out = [];
  for (const x of arr) {
    const s = typeof x === 'string' ? x : (x?.v ?? x?.val ?? x?.scheme);
    if (typeof s === 'string' && !out.includes(s)) out.push(s);
  }
  return out;
}

// 效果声明列表(AST)→ net 授权形态。返回:undefined = 未声明 net(透明);null = 裸
// net(无界);string[] = host 授权集(精确相等匹配;声明 scheme 时附非枚举 schemes 属性
// = scheme 授权集,见上方 scheme 域注记)。
// scheme 并集口径(与 checker 'net-scheme' Map 同构):跨参数化 net 节点取声明 scheme 的
// 并集(声明序去重);未声明 scheme 的参数化节点不扩宽(混列 `net(host = "a"), net(host = "b",
// scheme = "https")` → scheme 授权 = ["https"],帧内 http 对 host a 一并拒——帧级并集
// 语义,与 checker 域包含同构,方向 fail-closed);全帧无 scheme 声明 → 不附加属性 =
// 任意 scheme(零破坏锚)。
function netAuthOfEffects(effects) {
  if (!Array.isArray(effects)) return undefined;
  let hasNet = false;
  const hosts = [];
  const schemes = [];
  let hasScheme = false;
  for (const eff of effects) {
    if (!eff || eff.name !== 'net') continue;
    hasNet = true;
    // 带参括号判定:裸节点 = 恰无任何参数键(parser 裸节点形状 {name, span});节点带
    // 未知字段形态时不回落裸名(裸名 = 无界 = fail-open),按无命中处理(fail-closed)。
    const present = [eff.param, eff.params, eff.patterns, eff.args, eff.arg, eff.host, eff.hosts]
      .filter((v) => v !== undefined);
    if (present.length === 0) {
      const extra = Object.keys(eff).filter((k) => k !== 'name' && k !== 'span' && k !== 'docs');
      if (extra.length === 0) return null; // 裸 net = 无界,dominates 并集(零破坏锚)
      continue; // 未知字段形态:空命中(全拒方向)
    }
    const strs = paramStringsOf(present[0], 'host') ?? [];
    for (const s of strs) if (!hosts.includes(s)) hosts.push(s); // 声明序去重(确定性)
    const sch = netSchemeStringsOf(present[0]) ?? [];
    for (const s of sch) { if (!schemes.includes(s)) schemes.push(s); hasScheme = true; }
  }
  if (!hasNet) return undefined;
  // v1.12.0:帧内任一参数化 net 节点声明过 scheme → 附非枚举 schemes 属性(并集)。
  return hasScheme ? attachNetSchemes(hosts, schemes) : hosts;
}

// 效果声明列表(AST)→ exec 授权形态。返回:undefined = 未声明 exec(透明);null = 裸
// exec(无界);string[] = allowlist(基名精确相等匹配)。
// 域别名(ADR-022 §2):exec 是 proc 域的参数化拼写——required proc ← with exec 满足,
// 反向亦然;节点名 'exec' 与 'proc' 都进入本域提取(裸 proc = 裸 exec = 无界,既有
// `with proc` 程序零破坏;proc 带参形态解析层 M2008 拒绝,防御性读取仅在坏程序可达)。
function execAuthOfEffects(effects) {
  if (!Array.isArray(effects)) return undefined;
  let hasExec = false;
  const allow = [];
  for (const eff of effects) {
    if (!eff || (eff.name !== 'exec' && eff.name !== 'proc')) continue;
    hasExec = true;
    const present = [eff.param, eff.params, eff.patterns, eff.args, eff.arg, eff.allow, eff.allowlist]
      .filter((v) => v !== undefined);
    if (present.length === 0) {
      const extra = Object.keys(eff).filter((k) => k !== 'name' && k !== 'span' && k !== 'docs');
      if (extra.length === 0) return null; // 裸 exec/proc = 无界,dominates 并集(零破坏锚)
      continue; // 未知字段形态:空命中(全拒方向)
    }
    const strs = paramStringsOf(present[0], 'allow') ?? [];
    for (const s of strs) if (!allow.includes(s)) allow.push(s); // 声明序去重(确定性)
  }
  if (!hasExec) return undefined;
  return allow;
}

// checker sig 形态(与 fsAuthOfSig 同构;AOT wire 已知分歧同款如实登记:同名混列形态
// effectParams 只见参数化节点 → 名单化 sig 下裸名 dominate 不成立,源码模式正确——
// 与 fs 的 v1.10 wire 口径一致,不另立)。
// v1.12.0(ADR-023 §3):'net-scheme' 键存在(非空数组)→ 附非枚举 schemes 属性(AOT 模块
// fn 的 scheme 授权经 wire 存活:effectParamsToWire 按键展开通用,'net-scheme' 自然进产物;
// sigFromWire 还原 Map 后经本函数重建 scheme 维)。仅 'net-scheme' 无 'net'(scheme-only
// 声明)→ 空 host 集 fail-closed(全拒),不误判裸 net。
function netAuthOfSig(sig) {
  if (!sig) return undefined;
  const ep = sig.effectParams;
  if (ep && typeof ep.get === 'function' && ep.has('net')) {
    const arr = ep.get('net');
    const hosts = Array.isArray(arr) ? arr.slice() : [];
    const sch = ep.get('net-scheme');
    return attachNetSchemes(hosts, Array.isArray(sch) ? sch.slice() : null);
  }
  const sigEffects = sig.effects;
  if (!sigEffects || typeof sigEffects[Symbol.iterator] !== 'function') return undefined;
  for (const eff of sigEffects) {
    if (typeof eff === 'string') {
      if (eff === 'net') return null; // 名单只有名:裸 net = 无界(AOT 降级语义)
      continue;
    }
    if (eff && eff.name === 'net') {
      const raw = eff.params ?? eff.patterns ?? eff.param;
      if (raw === undefined || raw === null) return null;
      const hosts = paramStringsOf(raw, 'host') ?? [];
      return attachNetSchemes(hosts, netSchemeStringsOf(raw));
    }
  }
  return undefined;
}

function execAuthOfSig(sig) {
  if (!sig) return undefined;
  const ep = sig.effectParams;
  if (ep && typeof ep.get === 'function' && ep.has('exec')) {
    const arr = ep.get('exec');
    return Array.isArray(arr) ? arr.slice() : [];
  }
  const sigEffects = sig.effects;
  if (!sigEffects || typeof sigEffects[Symbol.iterator] !== 'function') return undefined;
  for (const eff of sigEffects) {
    if (typeof eff === 'string') {
      // 域别名:名单名 'exec' 与 'proc' 同域(裸 = 无界,AOT 降级语义)
      if (eff === 'exec' || eff === 'proc') return null;
      continue;
    }
    if (eff && (eff.name === 'exec' || eff.name === 'proc')) {
      const raw = eff.params ?? eff.patterns ?? eff.param;
      if (raw === undefined || raw === null) return null;
      return paramStringsOf(raw, 'allow') ?? [];
    }
  }
  return undefined;
}

// 帧 → net/exec 授权形态:与 fsFrameAuth 同构(先 AST decl.effects,后 checker sig)。
// 导出供 vm.js 字节码帧路径复用(同一事实来源,tree/VM 同口径)。
export function netFrameAuth(entry) {
  const d = netAuthOfEffects(entry?.decl?.effects);
  if (d !== undefined) return d;
  return netAuthOfSig(entry?.sig);
}

export function execFrameAuth(entry) {
  const d = execAuthOfEffects(entry?.decl?.effects);
  if (d !== undefined) return d;
  return execAuthOfSig(entry?.sig);
}

// 本地函数授权副表(VM 字节码路径专用)。编译器为本地函数存储最小 entry
//(compiler.js compileLocalFn:decl 只保 {name, span}、sig 只保效果名名单——
// effectParams 不进编译产物,既有 AOT 序列化选择),字节码帧拿不到本地函数
// 声明的参数化效果。本表在解释器构造期一次性遍历程序 AST 收集"声明了参数化
// 面效果(fs/net/exec,ADR-021/022)的本地函数"(键 = 模块文件 + 函数名,值 =
// {fs?, net?, exec?} 分域三值——仅声明了的域有键),vm.js 对 fn.local 帧先查本表
//(与 tree callLocalFn 的 decl.effects 同源,双引擎一致),查不到再走
// fsFrameAuth/netFrameAuth/execFrameAuth(sig 名单形态 → 裸语义)。wire 形态收口
//(effectParams 进产物;fs 已于 v1.10 收口)后本表可逐步退役。
// 同名键冲突(同模块同名本地函数、授权形态不同)→ 按域 fail-closed:冲突双方
// 出现过的每个域置空集(该域全拒),未声明域保持透明——歧义身份按安全面处理。
export function collectLocalAuthTable(check) {
  const table = new Map();
  const specs = [];
  // B2 修复(v1.9.0 复核):按真实 AST 字段遍历。此前 walkStmts 只走 [body, thenBody,
  // elseBody]——If 节点字段是 then/els(parser.js parseIf),thenBody/elseBody 不存在;
  // match 臂(arms[].expr,块臂包 BlockExpr.block)与裸块也从不下钻 → if/else/match 臂/
  // 裸块/lambda 体里声明的参数化本地函数漏采,VM 侧查表 miss 后回落 entry 名单形态
  //(fs 误读为裸 fs = 无界)→ fail-open。改用节点驱动的通用下钻:凡是 AST 节点/数组/
  // 块({stmts})一律递归,FnStmt 在任何块级条目位置(含 if/match 臂、裸块、lambda 体、
  // impl 方法体、test 体)都会被采到,未来 AST 加新块承载形态也无需同步本表。
  // seen 集合(对象身份去重)必须有:checker 会把解析后类型回挂到声明/字段(如 struct
  // 字段 rtype、本地函数 localFnSig),类型 .def 回指声明 → 递归 struct 形成环
  //(examples/modules.ming 实测栈溢出);按身份去重同时避免共享子结构重复遍历。
  const seen = new Set();
  const walkNode = (n, modFile) => {
    if (!n || typeof n !== 'object') return;
    if (seen.has(n)) return;
    seen.add(n);
    if (Array.isArray(n)) { for (const x of n) walkNode(x, modFile); return; }
    if (n.nt === 'FnStmt' && n.decl) collect(n.decl, modFile);
    for (const k in n) {
      // decl:FnStmt 的声明体由 collect 自行下钻(避免双访);span/docs 非代码结构
      if (k === 'decl' || k === 'span' || k === 'docs') continue;
      const v = n[k];
      if (v && typeof v === 'object') walkNode(v, modFile);
    }
  };
  const walkStmts = (block, modFile) => {
    if (!block || typeof block !== 'object') return;
    for (const s of block.stmts ?? []) walkNode(s, modFile);
  };
  const collect = (decl, modFile) => {
    // ADR-022(batch 3):三分域同走一次 effects(各提取器独立三值;未声明域 undefined)
    const fs = fsAuthOfEffects(decl.effects);
    const net = netAuthOfEffects(decl.effects);
    const exec = execAuthOfEffects(decl.effects);
    if (fs === undefined && net === undefined && exec === undefined) return; // 未声明任何参数化面效果:不入表(透明继承)
    // v1.12.0(ADR-023 §3):scheme 维入表值(net !== undefined 时才有意义;裸 net = null
    // 无门,scheme 恒 undefined)。入表目的 = 同名冲突检测:net 数组上的非枚举 schemes
    // 属性对 JSON.stringify 不可见,同名本地函数"仅 scheme 授权不同"的两形态若只比
    // {fs,net,exec} 会误判相同(首个胜出 = fail-open);scheme 作为可枚举字段参与冲突
    // 比对(null = 声明 net 未声明 scheme = 任意 scheme)。vm.js 只读 fs/net/exec 三键,
    // 本字段对其透明;net 值本身带非枚举 schemes 属性,VM 源码模式帧推送后 netGate 可读。
    const scheme = net === undefined ? undefined : (net === null ? undefined : netSchemesOf(net));
    specs.push([modFile, decl.name, { fs, net, exec, scheme }]);
    // 嵌套本地函数体内的更深 FnStmt
    walkStmts(decl.body, modFile);
  };
  const mods = [check?.entry, ...(check?.modules ?? [])].filter(Boolean);
  for (const mod of mods) {
    const modFile = mod.file ?? '<unknown>';
    for (const it of mod.items?.values?.() ?? []) {
      if (!it?.decl) continue;
      // 只收本地函数(FnStmt)——模块 fn 的授权走 entry 形态(decl.effects 直接可读),
      // 不入本表(避免模块 fn 与本地 fn 同名时的键冲突误伤)。从 it.decl 整体下钻:
      // 覆盖 fn 体、impl 方法体、test 体等全部 FnStmt 容器。
      walkNode(it.decl, modFile);
    }
  }
  for (const [modFile, name, a] of specs) {
    const key = modFile + '\u0000' + name;
    if (table.has(key)) {
      const prev = table.get(key);
      const same = JSON.stringify(prev) === JSON.stringify(a);
      if (!same) {
        // 歧义身份:按域 fail-closed(冲突双方出现过的每个域置空集 = 该域全拒;
        // 未声明域保持透明——纯 fs 时代的全拒口径在 fs 域上逐字保留)
        const merged = {};
        // v1.12.0(ADR-023 §3):scheme 入冲突域清单——同名本地函数仅 scheme 授权不同时
        // (net 数组上的非枚举属性对 JSON 不可见)也能触发 fail-closed;置空集 = 该域全拒。
        for (const dom of ['fs', 'net', 'exec', 'scheme']) {
          if (prev[dom] !== undefined || a[dom] !== undefined) merged[dom] = [];
        }
        table.set(key, merged);
      }
    } else {
      table.set(key, a);
    }
  }
  return table;
}

// ADR-021 §2 三形态匹配(确定性;无 glob 引擎)。P2-3a:归一/模式解析单源 = checker.js
// (fsNormPath/fsPatternOf;目录自匹配/win32 ASCII 大小写/NUL 畸形 fail-closed),本函数
// 按归一键做三形态比较(零函数计数变化;消息仍展示原始请求路径与声明模式)。
function fsPatternMatch(p, path) {
  const pat = fsPatternOf(p);
  if (pat === null) return false;
  const key = fsNormPath(path);
  if (key === null) return false;
  if (pat.kind === 'exact') return key === pat.base;
  if (pat.kind === 'dir') {
    return fsInDir(key, pat.base);
  }
  return fsDirectChild(key, pat.base);
}

// fs 内建的路径实参位(未知 fs 函数默认首参 fail-closed;write 家族第 2 参是内容,不检)。
// 全部 fs 内建(17 个)经 callStd 单点进门禁,本表只决定"检哪些实参位"。
// P2-1b-2:单源派生自 src/stdmeta.js STD_SURFACE.auth.fs.args(导出名/值不变,零行为改动)。
export const FS_PATH_ARGS = STD_SURFACE.auth.fs.args;

// ADR-022(batch 3):net 内建的 URL 实参位(仅三个 http 入口有出站 URL;serve 是本地
// 回环监听,无出站 URL 语义,不在 net 门范围)。http_request/http_request_opts 的
// method 在第 0 位、URL 在第 1 位(与 callStd 分派处的实参序一致)。
// P2-1b-2:单源派生自 STD_SURFACE.auth.net.args(导出名/值不变,零行为改动)。
export const NET_URL_ARGS = STD_SURFACE.auth.net.args;

// net 出站代理支持(2026-12-06;env 驱动,零 API 面变更)。
// 动机:Node 24.11.0 的 --use-env-proxy 对 fetch 与 node:https 均不生效(实测出口 IP 不变),
// 而 geo 受限环境下无代理则 20 个自举工具全部不可用(moltbook 实测 403 geo_blocked)。
// 实现:代理存在时走 node:http/https + CONNECT 隧道(自定义 https.Agent.createConnection),
// 复用 Node 的 HTTP/1.1 客户端(分块编码/响应解析不自写);**无代理时保持原生 fetch**,
// 行为与引入前逐字节一致(零回归面)。
// 环境变量:HTTPS_PROXY/https_proxy(https)、HTTP_PROXY/http_proxy(http)、NO_PROXY/no_proxy(旁路)。
const NET_PROXY_IMPORTS = [
  "import http from 'node:http';",
  "import https from 'node:https';",
  "import tls from 'node:tls';",
];

const NET_PROXY_HELPER = [
  'function pickProxy(u) {',
  "  const env = process.env;",
  "  const no = env.NO_PROXY || env.no_proxy || '';",
  "  const host = u.hostname.toLowerCase();",
  "  if (no) {",
  "    for (const raw of String(no).split(',')) {",
  "      const p = raw.trim().toLowerCase();",
  "      if (!p) continue;",
  "      const bare = p.charAt(0) === '.' ? p.slice(1) : p;",
  "      if (bare === '*' || host === bare || host.endsWith('.' + bare)) return null;",
  "    }",
  "  }",
  "  const isHttps = u.protocol === 'https:';",
  "  let v = isHttps ? (env.HTTPS_PROXY || env.https_proxy) : (env.HTTP_PROXY || env.http_proxy);",
  "  // ALL_PROXY 是业界惯例的兜底变量(curl 同口径)。必须认它:Node 自带的 env-proxy",
  "  // (NODE_USE_ENV_PROXY=1)认 ALL_PROXY,若本函数不认,就会出现「我们判定无代理 → 回落原生",
  "  // fetch → fetch 却按 ALL_PROXY 走了代理」的不一致。实测:127.0.0.1:1 连接拒绝被代理接走,",
  "  // is_err 从 true 翻成 false,§123 三条连线用例假失败。认它 = 两条路径同口径。",
  "  if (!v) v = env.ALL_PROXY || env.all_proxy;",
  "  return v && String(v).trim() ? String(v).trim() : null;",
  '}',
  'function proxyAuth(p) {',
  "  if (!p.username) return {};",
  "  const raw = decodeURIComponent(p.username) + ':' + decodeURIComponent(p.password || '');",
  "  return { 'Proxy-Authorization': 'Basic ' + Buffer.from(raw).toString('base64') };",
  '}',
  'function connectAgent(proxyUrl, targetHost, targetPort) {',
  '  const p = new URL(proxyUrl);',
  '  class ProxyAgent extends https.Agent {',
  '    createConnection(opts, cb) {',
  '      const authority = targetHost + ":" + targetPort;',
  '      const headers = Object.assign({ Host: authority }, proxyAuth(p));',
  '      const creq = http.request({ host: p.hostname, port: Number(p.port || 80), method: "CONNECT", path: authority, headers: headers });',
  '      creq.once("connect", (res, socket) => {',
  '        if (res.statusCode !== 200) {',
  '          socket.destroy();',
  '          cb(new Error("proxy CONNECT " + res.statusCode + " " + (res.statusMessage || "")));',
  '          return;',
  '        }',
  '        const t = tls.connect({ socket: socket, servername: targetHost });',
  '        t.once("secureConnect", () => cb(null, t));',
  '        t.once("error", (e) => cb(e));',
  '      });',
  '      creq.once("error", (e) => cb(e));',
  '      creq.end();',
  '    }',
  '  }',
  '  return new ProxyAgent({ keepAlive: false });',
  '}',
  'function proxyOnce(url, init) {',
  '  return new Promise((resolve, reject) => {',
  '    const u = new URL(url);',
  '    const isHttps = u.protocol === "https:";',
  '    const mod = isHttps ? https : http;',
  '    const headers = Object.assign({}, init.headers || {});',
  '    const opts = { method: init.method || "GET", headers: headers };',
  '    if (isHttps) {',
  '      opts.hostname = u.hostname;',
  '      opts.port = Number(u.port || 443);',
  '      opts.path = u.pathname + u.search;',
  '      opts.agent = connectAgent(init._proxy, u.hostname, Number(u.port || 443));',
  '    } else {',
  '      const p = new URL(init._proxy);',
  '      opts.hostname = p.hostname;',
  '      opts.port = Number(p.port || 80);',
  '      opts.path = u.href;',
  '      headers.Host = u.host;',
  '      Object.assign(headers, proxyAuth(p));',
  '      opts.agent = new http.Agent({ keepAlive: false });',
  '    }',
  '    const req = mod.request(opts, (res) => {',
  '      const chunks = [];',
  '      res.on("data", (c) => chunks.push(c));',
  '      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }));',
  '      res.on("error", reject);',
  '    });',
  '    req.on("error", reject);',
  '    if (init.signal) init.signal.addEventListener("abort", () => req.destroy(new Error("aborted")));',
  '    if (init.body && opts.method !== "GET" && opts.method !== "HEAD") req.write(init.body);',
  '    req.end();',
  '  });',
  '}',
  // N-1(plan §29):参数化 net 授权的 worker 侧逐跳复核。host 提取口径与主线程
  // urlHostOf 完全一致(字符串切片):先取 "://" 后至首个 "/"、"?"、"#" 的 authority,
  // authority 含 "@" → null(userinfo fail-closed,防 `127.0.0.1:80@localhost` 被截成
  // 授权集内 host 而 WHATWG 实际访问 localhost 的绕过);无 "@" 再按首个 ":" 截端口。
  // host/scheme 比较统一 toLowerCase(WHATWG URL 规范化后 hostname/scheme 为小写,
  // authSpec.hosts/schemes 由主线程传小写副本;声明文本仍用于主线程消息展示)。
  // auth = workerData.auth({hosts, schemes}) 仅在主线程 netAuth !== null 时非空;
  // auth 为 null 时以下函数全部短路(裸 net 零检查,行为逐字不变)。拒绝以专属错误对象
  // (__netDeniedUrl) 抛出,由 worker 顶层 catch 走状态码 -2 把失败 URL 交回主线程,
  // 主线程复用既有 netGate 生成逐字 M3056(三形态/当前函数名/span 同源)。
  'function urlHostW(u) {',
  '  const i = u.indexOf("://");',
  '  if (i === -1) return null;',
  '  const rest = u.slice(i + 3);',
  '  let end = rest.length;',
  '  for (let j = 0; j < rest.length; j++) {',
  '    const c = rest[j];',
  '    if (c === "/" || c === "?" || c === "#") { end = j; break; }',
  '  }',
  '  const authority = rest.slice(0, end);',
  '  if (authority.indexOf("@") !== -1) return null;',
  '  const cp = authority.indexOf(":");',
  '  const host = cp === -1 ? authority : authority.slice(0, cp);',
  '  return host || null;',
  '}',
  'function urlSchemeW(u) {',
  '  const i = u.indexOf("://");',
  '  if (i === -1) return null;',
  '  return u.slice(0, i);',
  '}',
  'function netDenied(url) {',
  '  const e = new Error("net auth denied");',
  '  e.__netDeniedUrl = String(url === undefined || url === null ? "" : url);',
  '  return e;',
  '}',
  'function authDenyUrl(u, auth) {',
  '  if (!auth) return null;',
  '  const h = urlHostW(u);',
  '  if (h === null) return u;',
  '  if (auth.hosts.indexOf(h.toLowerCase()) === -1) return u;',
  '  if (auth.schemes !== null) {',
  '    const s = urlSchemeW(u);',
  '    if (s === null || auth.schemes.indexOf(s.toLowerCase()) === -1) return u;',
  '  }',
  '  return null;',
  '}',
  'function sameOriginW(a, b) {',
  '  try {',
  '    const x = new URL(a); const y = new URL(b);',
  '    return x.protocol === y.protocol && x.hostname === y.hostname && x.port === y.port;',
  '  } catch (e) { return false; }',
  '}',
  'function stripCredW(headers) {',
  '  for (const k of Object.keys(headers)) {',
  '    const lk = k.toLowerCase();',
  '    if (lk === "authorization" || lk === "cookie" || lk === "proxy-authorization") delete headers[k];',
  '  }',
  '}',
  'async function netFetch(url, init) {',
  '  const auth = workerData.auth || null;',
  '  let u;',
  '  try { u = new URL(url); } catch (e) { if (auth) throw netDenied(url); return fetch(url, init); }',
  '  const px = pickProxy(u);',
  // 裸 net(auth === null):与引入 N-1 修复前逐字同路径(原生 fetch 自动跟随 / 原代理循环)。
  '  if (!auth) {',
  '    if (!px) return fetch(url, init);',
  '    let cur = url;',
  '    let method = init.method || "GET";',
  '    let body = init.body;',
  '    for (let i = 0; i < 6; i++) {',
  '      const r = await proxyOnce(cur, { method: method, headers: init.headers, body: body, signal: init.signal, _proxy: px });',
  '      const loc = r.headers && r.headers.location;',
  '      const redir = [301, 302, 303, 307, 308].indexOf(r.status) !== -1;',
  '      if (loc && redir && init.redirect !== "manual") {',
  '        cur = new URL(loc, cur).href;',
  '        if (r.status === 303 || ((r.status === 301 || r.status === 302) && method === "POST")) { method = "GET"; body = undefined; }',
  '        continue;',
  '      }',
  '      return {',
  '        status: r.status,',
  '        headers: { forEach: (fn) => { const h = r.headers || {}; for (const k of Object.keys(h)) { const v = h[k]; fn(Array.isArray(v) ? v.join(", ") : String(v), k); } } },',
  '        text: async () => r.text,',
  '      };',
  '    }',
  '    throw new Error("too many redirects: " + url);',
  '  }',
  // 参数化 net + 直连(无代理):手动跟随,每跳 fetch 前先复核 host/scheme;最多 20 跳
  // (fetch 默认);Location 空/不可解析 fail-closed(netDenied → 主线程 M3056);301/302/303
  // 按 fetch 口径改 GET,307/308 保持 method/body;跨 origin(scheme/host/port 任一变化)
  // 剥离 authorization/cookie/proxy-authorization(手动跟随须自担 fetch 原本的剥离)。
  '  if (!px) {',
  '    let cur = url;',
  '    let method = init.method || "GET";',
  '    let body = init.body;',
  '    const headers = Object.assign({}, init.headers || {});',
  '    let redirects = 0;',
  '    for (;;) {',
  '      const bad = authDenyUrl(cur, auth);',
  '      if (bad !== null) throw netDenied(bad);',
  '      const reqInit = { method: method, headers: headers, redirect: "manual", signal: init.signal };',
  '      if (body !== undefined && body !== "" && method !== "GET" && method !== "HEAD") reqInit.body = body;',
  '      const r = await fetch(cur, reqInit);',
  '      const redir = [301, 302, 303, 307, 308].indexOf(r.status) !== -1;',
  '      if (!redir || init.redirect === "manual") {',
  '        return { status: r.status, headers: { forEach: (fn) => { r.headers.forEach((v, k) => fn(v, k)); } }, text: async () => await r.text() };',
  '      }',
  '      if (r.body) { try { await r.body.cancel(); } catch (e) { /* 释放重定向响应体,避免连接悬挂 */ } }',
  '      const loc = r.headers.get("location");',
  '      if (!loc) throw netDenied("");',
  '      let next;',
  '      try { next = new URL(loc, cur); } catch (e) { throw netDenied(loc); }',
  '      if (redirects >= 20) throw new Error("too many redirects: " + url);',
  '      redirects++;',
  '      if (r.status === 303 || ((r.status === 301 || r.status === 302) && method === "POST")) {',
  '        if (!(r.status === 303 && method === "HEAD")) {',
  '          method = "GET"; body = undefined;',
  '          for (const k of Object.keys(headers)) { const lk = k.toLowerCase(); if (lk === "content-length" || lk === "content-type") delete headers[k]; }',
  '        }',
  '      }',
  '      const nextHref = next.href;',
  '      if (!sameOriginW(cur, nextHref)) stripCredW(headers);',
  '      cur = nextHref;',
  '    }',
  '  }',
  // 参数化 net + 代理:≤6 跳保持;每跳 proxyOnce 前先复核;Location 解析/空 fail-closed;
  // 跨 origin 同样剥离凭据头。
  '  let cur = url;',
  '  let method = init.method || "GET";',
  '  let body = init.body;',
  '  const headers = Object.assign({}, init.headers || {});',
  '  for (let i = 0; i < 6; i++) {',
  '    const bad = authDenyUrl(cur, auth);',
  '    if (bad !== null) throw netDenied(bad);',
  '    const r = await proxyOnce(cur, { method: method, headers: headers, body: body, signal: init.signal, _proxy: px });',
  '    const loc = r.headers && r.headers.location;',
  '    const redir = [301, 302, 303, 307, 308].indexOf(r.status) !== -1;',
  '    if (redir && init.redirect !== "manual") {',
  '      if (!loc) throw netDenied("");',
  '      let nextHref;',
  '      try { nextHref = new URL(loc, cur).href; } catch (e) { throw netDenied(loc); }',
  '      if (r.status === 303 || ((r.status === 301 || r.status === 302) && method === "POST")) {',
  '        if (!(r.status === 303 && method === "HEAD")) {',
  '          method = "GET"; body = undefined;',
  '          for (const k of Object.keys(headers)) { const lk = k.toLowerCase(); if (lk === "content-length" || lk === "content-type") delete headers[k]; }',
  '        }',
  '      }',
  '      if (!sameOriginW(cur, nextHref)) stripCredW(headers);',
  '      cur = nextHref;',
  '      continue;',
  '    }',
  '    return {',
  '      status: r.status,',
  '      headers: { forEach: (fn) => { const h = r.headers || {}; for (const k of Object.keys(h)) { const v = h[k]; fn(Array.isArray(v) ? v.join(", ") : String(v), k); } } },',
  '      text: async () => r.text,',
  '    };',
  '  }',
  '  throw new Error("too many redirects: " + url);',
  '}',
];

// URL host 段提取(ADR-022 §2:MVP 字符串切片,不做完整 RFC 语义)——"://"之后至首个
// "/"、"?"、"#" 的 authority;authority 含 "@" → null(userinfo fail-closed:否则
// "http://127.0.0.1:80@localhost:T/x" 会在首个 ":" 截成授权集内的 "127.0.0.1",而
// WHATWG URL 实际 hostname=localhost → 重定向/代理绕过;主线程与 worker urlHostW 同口径);
// 无 "@" 时按 authority 内首个 ":" 截端口(host 授权不看端口);无 "://"、authority 或
// host 为空 → null(解析失败 = fail-closed)。已知边界(如实登记):IPv6 字面量(如
// http://[::1]/)仍按首个 ":" 截断为不匹配 host → 拒绝;MVP 按 ADR §4 不做。
function urlHostOf(u) {
  const i = u.indexOf('://');
  if (i === -1) return null;
  const rest = u.slice(i + 3);
  let end = rest.length;
  for (let j = 0; j < rest.length; j++) {
    const c = rest[j];
    if (c === '/' || c === '?' || c === '#') { end = j; break; }
  }
  const authority = rest.slice(0, end);
  if (authority.includes('@')) return null;
  const cp = authority.indexOf(':');
  const host = cp === -1 ? authority : authority.slice(0, cp);
  return host || null;
}

// URL scheme 段提取(v1.12.0,ADR-023 §3:MVP 字符串切片,同 host 口径)——"://"之前
// 全段;无 "://" → null(host 门先行拒绝,本提取仅在 host 解析成功后调用,正常不可达,
// 防御性返回 null = 拒绝方向)。scheme 比较 = 大小写不敏感精确相等(URL scheme 规范化
// 小写;netGate 匹配与 worker authDenyUrl 同口径),不做通配/白名单。
function urlSchemeOf(u) {
  const i = u.indexOf('://');
  if (i === -1) return null;
  return u.slice(0, i);
}

// argv 首参基名(ADR-022 §2):末 "/"或"\\"之后(POSIX/Windows 路径皆剥);"git" 与
// "/usr/bin/git"/"C:\\bin\\git.exe" 的基名分别是 "git"/"git"/"git.exe"。
function cmdBaseName(cmd) {
  const i = Math.max(cmd.lastIndexOf('/'), cmd.lastIndexOf('\\'));
  return i === -1 ? cmd : cmd.slice(i + 1);
}

// P2-3b:v1.27.2 增量——exec allow 条目两形态(ASCII 空白 = space/tab/CR/LF/FF/VT;
// 与 checker.execParamCovers 同口径,单一语义双实现):
//   * 无空白条目 = legacy 基名精确匹配,参数不限;
//   * 含空白条目 = 精确 argv 模板:按 ASCII 空白切分(连续空白折叠,首尾忽略),无引号/转义;
//     argv[0] 基名须等于首 token 基名,其余参数个数相等且逐项 ===;
//   * 空串与纯空白条目永不匹配(fail-closed)。
const EXEC_WS_RE = /[ \t\r\n\f\v]/;
function execEntryHasWs(s) { return EXEC_WS_RE.test(s); }
function execTemplateTokens(s) {
  const parts = s.split(/[ \t\r\n\f\v]+/);
  const out = [];
  for (const p of parts) if (p.length > 0) out.push(p);
  return out;
}
function execEntryAllows(entry, base, argVals) {
  if (typeof entry !== 'string' || entry.length === 0) return false;
  if (!execEntryHasWs(entry)) return base === entry;
  const toks = execTemplateTokens(entry);
  if (toks.length === 0) return false;
  if (cmdBaseName(toks[0]) !== base) return false;
  const need = toks.length - 1;
  if (!Array.isArray(argVals) || argVals.length !== need) return false;
  for (let i = 0; i < need; i++) {
    if (argVals[i] !== toks[i + 1]) return false;
  }
  return true;
}

class BrkSig { }
class ContSig { }

// ===================== async v1 运行时参数(plan §16.1.3 / ADR-029 §5.3)=====================
// M4018 判据 = **活跃 async 函数帧数 > 64**。量纲是"当前仍在执行中的 async 帧数"(不是
// 递归深度、不是调用栈深),检查点 = async 帧入口(与 250 层递归判定同一位置纪律:先增后比),
// 计数器 `this.asyncFrames` 进/出配对减。上限是**全局常量**(`with async` 无参数,ADR-029 §4.1)。
// 消息逐字来自 plan §16.2 —— 两引擎共用本常量(tree 直接用/VM import),单一事实来源。
export const ASYNC_FRAME_LIMIT = 64;
export const M4018_MSG = '协程数量超过上限(>64):活跃 async 帧过多;请减少嵌套 await 或改用循环';
// v1.26.0(ADR-033 §8 / plan §21.2 S7):**M4021 退役**。v1.22 的
// `M4021_MSG_TREE(name)` 与 callHostPortTree 的 thenable 拒绝分支已删除 —— tree 生成器化后
// 能真挂起,「tree 引擎无法让出」这一语义消失(码号 M4021 保留、不复用,同 M4023 先例)。
// 该形态的现行去向:① 普通调用链上的 await → **真挂起/恢复**;② 方法体/HOF 回调等
// 嵌套 driver 内的 await → **M4024**(ADR-033 §8.1 登记的码变化,由
// `tests/fixtures/gen/a5_method_direct_await.ming` 钉住)。

// ── ADR-033 §5(S4)/§7.1(S6b):M4024 的**单一来源**─────────────────────────────
// 文本**逐字**来自 `src/vm.js` 的原内联字面量(ADR-028 §3.3 B1/B3 禁区,不得改一个字)。
// 生成器化后有三处要发同一条消息,三处各写一份 = 措辞漂移:
//   ① callMethod 的 dispatchDepth 守卫(唯一守卫位,§5.1 B-a);
//   ② driveTreeGen(VM 字节码面驱动树链时遇到挂起,§7.1);
//   ③ vm.js 的 resumeDriver(X7 嵌套 driver 判定,v1.26 起改引本常量)。
// ── M4020 的**单一来源**(v1.26.2,独立审查 MAJOR-1)─────────────────────────────
// 文本**逐字**抄自 vm.js 的原内联字面量(带插值 ⇒ 是函数不是常量):两腿(treeNode 的
// `Await` 挂起点 / VM 的 OP.AWAIT)与将来的第三处都必须引它,三处各写一份 = 措辞漂移。
export function M4020_MSG(limit) {
  return `挂起次数超过上限(>${limit}):宿主端口未解析 future;请检查宿主实现是否总会 resolve`;
}

export const M4024_MSG =
  '宿主挂起发生在嵌套 driver 内:await 位于 HOF 回调/方法体/wasm 编组回落等 ADR-028 §3.3 禁区,v1 不可恢复;请把 await 移到普通调用链上';

// v1.26.0(ADR-033 §4 / 契约 R1):tree 侧的挂起哨兵 —— **本文件自己的 Symbol**。
// 不得从 vm.js 导入:① `PROBE_PAUSE` 在 vm.js 未导出;② `interp.js → vm.js` 会造成 ESM
// 循环导入(ADR-005 §9 已踩过)。驱动只按 `paused === true && reason.kind === 'host-await'`
// 分流(bin/ming.js 的 isHostAwait),**不认哨兵身份** —— 所以"同语义不同实例"是安全的。
const PROBE_PAUSE_TREE = Symbol('ming.tree.probe.pause');

// ── ADR-033 §7.1(S6b):两种形状相遇处的两个**模块级**适配器 ────────────────────────
// 为什么必须在模块级(不进 `class Interp`):它们不是求值路径方法,进了类就会被静态清单
// 当成"求值路径方法"(leaves 漂移),而且类体内的方法只能二选一(生成器 / 普通函数)。
//
// `genOfValue` —— **值 → 生成器**:VM 腿把字节码返回值交给树生成器链时用。树上 `yield*`
// 只认生成器(实测 `yield*` 一个 Ming 值 → TypeError: object is not iterable)。
// thunk 在 `next()` 时才执行(惰性 = 与"直接调用"同一求值时刻,不多也不少一次)。
export function* genOfValue(thunk) { return thunk(); }

// `driveTreeGen` —— **生成器 → 值**:VM 字节码面(期望**值**)把树生成器驱动到完成。
// 挂起 = 嵌套 driver 禁区 → M4024(同码同文,span 取挂起请求的调用点)。
// ⚠ 抛之前**必须先 `gen.return()`** 关掉生成器(ADR-033 §7.1 细节 1):否则它悬挂的
// `finally`(尤其 `callMethod` 的 `dispatchDepth--`)**永不执行**,长命实例(`ming test` 的
// 子实例 / `eval` 内层)会残留 `dispatchDepth > 0`,之后**每一次**挂起都假 M4024。
export function driveTreeGen(interp, gen) {
  const r = gen.next();
  if (r.done) return r.value;
  const reason = r.value;   // 形状 = pauseReason(S1)
  // 该请求的结局被丢弃(等价于 VM 的 unwindTo 整表回滚):不删则实例复用后假 M4026。
  if (reason && reason.reqId !== undefined && interp.hostPendings) {
    interp.hostPendings.delete(reason.reqId);
  }
  try { gen.return(undefined); } catch { /* 生成器已关闭 / 内部 finally 抛错:清理尽力而为 */ }
  throw new Panic('M4024', M4024_MSG, reason?.span ?? null);
}

// ===================== 解释器 =====================

export class Interp {
  constructor(checkResult, opts = {}) {
    this.check = checkResult;
    this.syncTasks = new Map(); // handleId → {sab, worker, done}
    this.syncTaskSeq = 0;
    this.randState = (BigInt(Date.now()) ^ BigInt(process.pid)) & 0xFFFFFFFFn; // mulberry32
    this.syncTaskSeq = 0;
    this.syncScopeStack = [];   // scoped 块栈(v0.17):[{tasks: [handleId]}]
    this.entry = checkResult.entry;
    this.methodImpls = checkResult.methodImpls ?? null;
    this.out = opts.out ?? process.stdout;
    this.errOut = opts.errOut ?? process.stderr;
    this.logLevel = 1;                         // std.log 阈值(v0.28):0=debug 1=info 2=warn 3=error
    // v0.32 发布期门禁:内存配额(累计分配口径)+ 时间熔断
    this.maxAlloc = opts.maxAlloc ?? 268_435_456;   // 累计分配单位上限(Vec/Map 元素 + str 字符)
    this.allocBytes = 0;
    // ADR-034:分配可观测(opt-in)。默认 null = 零输出/零行为变化;只读聚合,不改计费口径。
    this.allocTrace = null;
    if (opts.allocTrace) this.enableAllocTrace();
    this.maxMs = opts.maxMs ?? 600_000;             // 墙钟上限(默认 10 分钟)
    this.runStart = Date.now();
    this.capture = opts.capture ?? false;      // 测试模式:捕获 print
    this.ensuresStack = [];                    // v0.51:当前函数帧的 ensures(contract 覆盖所有返回路径)
    // v0.56(A1):当前函数帧的合约环境(仅形参绑定;body 的 let 不得遮蔽契约变量)
    this.contractEnvStack = [];
    this.captured = [];
    this.stdin = opts.stdin ?? null;           // 预读的 stdin 文本
    this.stdinPos = 0;
    this.stdinLoaded = false;
    this.maxSteps = opts.maxSteps ?? Infinity;
    // v1.22(plan §18.4 / ADR-030 §6.3 实施注):宿主端口表 name → (args) => 值|Promise。
    // 装载在驱动(bin/ming.js --host),**查找在调用点**(见 callHostPortTree ②:否则
    // M4019 没有 span 与 Ming 调用栈,与有 span 的 M4022 诊断质量不一致)。与 VM 腿
    // 同落点(vm.js 构造器同形);不带 --host 时为 null = 每个端口调用都 M4019。
    this.hostPorts = opts.hostPorts ?? null;
    // ── v1.25.1(plan §22.3 P1-2):宿主 future 的机制态**下沉到基类**────────────────
    // 原先只在 VM 的构造器里(vm.js)。tree 腿在下一步(ADR-033 生成器化)要用**同一份**
    // 机制与**同一套默认值**;复制一份 = 归一/上限两个事实来源(ADR-028 §5 R9 的病根),
    // 反向 import = ESM 循环(ADR-005 §9)。故状态与机制一起住基类。
    // v1.23(plan §19.3 R1 / §19.5):在飞宿主请求从**单个**变为**多个**,按 reqId 索引。
    // 句柄 {t:'hostfuture', name, reqId, args, promise, kind, spec, span,
    //        state:'pending'|'value'|'error', value, error, valueIsMing}。
    // state 是**唯一事实来源**(取代 settled/settledByReject 双布尔旁标):pending = 在飞;
    // value = 已解出(值可能仍是宿主原值,等被 await 时归一);error = 宿主 reject(等被
    // await 时由引擎发 M4022)。
    // **句柄离开本 Map = "该请求的结局被消费"**:① 注入(injectHostValue ← resumeWith);
    // ② AWAIT 直取已决值(settledHostValue);③ AWAIT / 驱动收口 reject(raiseHostReject)。
    // 提前删 = 漏 M4026;不删 = 正常 await 过的程序在 main 返回时被假 M4026 打死。
    this.hostPendings = new Map();
    // v1.23(plan §19.3 R5):在飞上限,**派发之前**判定(超限时宿主不得收到第 N+1 个请求,
    // 否则宿主已执行而语言层丢弃结果 = 副作用泄漏)。可注入(测试面);M4025 消息里的
    // 两个数字都用**生效值**,不硬编码 256。
    this.maxHostPendings = opts.maxHostPendings ?? 256;
    // v1.26.0(ADR-033 §5 / plan §22.10 潜伏项):reqId 领号序列**下沉基类**。
    // 原先只在 vm.js 构造器里初始化,而 vm.js 在 `if (this.tree) { … return; }` 早退时
    // **跳过了那一行** → `new VMInterp(…, { tree: true })` 的 hostReqSeq 是 undefined,
    // 生成器化后 tree 侧第一次挂起就 `++undefined = NaN`(实测确认)。故在基类初始化一次。
    this.hostReqSeq = 0;
    // ── v1.26.2(独立审查 MAJOR-1:tree 腿缺 M4020 = fail-open)──────────────────────
    // R8:挂起次数上限**可注入**(默认 100000)。注入是测试面,不是用户旗标 ——
    // 「宿主永不 resolve」不可达(挂起后不再执行,没有第二次挂起可计数),M4020 只能靠
    // "每次都 resolve 的小上限"构造。
    // **量纲 = 累计挂起次数,不是并发数**(H2),且 panic 路径**不回滚**(与 VM 的 unwindTo
    // 明确不回滚本计数同口径):回滚会让"活锁"重新变成无限挂起。
    // 字段下沉基类的原因与 hostPendings 同款:tree 腿要用同一份机制与同一套默认值。
    this.maxHostSuspends = opts.maxHostSuspends ?? 100000;
    this.hostSuspendCount = 0;
    this.pauseReason = null;     // {kind:'host-await', fn, reqId, args}(runMain/resume 返回)
    this.pendingPromise = null;  // 驱动 await 的对象 = **当前被 await 的那个**句柄的 promise
    // ── v1.26.0(ADR-033 §4/§5.1):tree 侧生成器化后的两条驱动态 ──────────────────
    // driverGen = tree 的**主求值体生成器**;§4 R2:只活在本字段,done 后置 null(对已完成
    // 实例再 resumeWith → M4001,不得静默返回 undefined)。仅由 runMain / runTests 创建。
    this.driverGen = null;
    this.driverSig = null;       // main 的 sig(退出码通道判定用;runTests 面为 null)
    // dispatchDepth = ADR-033 §5.1 的**唯一守卫位**计数器(B-a 方法派发):callMethod 进
    // `+1` / finally `-1`。挂起点判 `> 0` → M4024(嵌套 driver 禁区)。**必须 finally**,
    // 否则 panic 穿透后计数泄漏,后续正常挂起会假 M4024。B-b(HOF 回调)由 B-a 覆盖,不另加。
    this.dispatchDepth = 0;
    // v1.26.0(ADR-033 §2 S1):当前求值中的 await 表达式 span(null = 不在 await 内)。
    // 宿主挂起/拒绝的 span 必须与 VM 的 OP.AWAIT 同源 = **await 关键字位置**(见 evalExpr 的 Await 分支)。
    this.awaitSpan = null;
    // v0.69(审查 MAJOR-1):eval 嵌套深度跨层累积——内层 Interp 构造时从 host 传入
    // (每层 eval 是新 Interp 实例,实例字段无法跨层累积;不传则 0)。守卫使 M4005 触发
    // 深度确定性化(64 层,与机器栈大小无关;RangeError 兜底见 BUILTIN_IMPLS.eval)。
    this.evalDepth = opts.evalDepth ?? 0;
    this.steps = 0;
    this.depth = 0;
    // v1.20.0(plan §16.1.3 / ADR-029 §5.3,R2):活跃 async 帧计数器 —— M4018 的判据源。
    // 构造器初始 0;async 帧入口先增后比(>64 即抛),帧退出(正常返回/RetSig 早退/panic
    // 展开)减。tree 腿在 callUser/callLocalFn 的 async 分支进出配对;VM 腿在
    // enterFrame/leaveFrame 配对,并把本字段并入 unwindBase/unwindTo(panic 一次性复位,
    // 否则一次展开后计数永久泄漏 → 后续被假 M4018 打死)。
    this.asyncFrames = 0;
    this.callStack = []; // {name, span}
    // ADR-021(P1 6.2):参数化效果 fs 运行时强制——活跃帧授权集。
    // null = 活跃帧链无参数化 fs 帧(裸 fs/未声明 fs 帧)= 门禁短路,零检查零开销
    //(裸效果程序输出逐字节不变,零破坏锚);string[] = 最近一个声明参数化 fs 的帧的
    // 模式集(子帧授权 = 被调方声明集,ADR-021 §4 MVP 简化:调用点已被静态 M3055
    // 证明覆盖,运行时以被调方声明集为活跃集)。裸 fs 帧 = null(无界,现行为)。
    this.fsAuth = null;
    this.fsAuthSaved = []; // push/pop 配对恢复栈(仅声明 fs 效果的帧产生条目)
    // ADR-022(P1 6.2 batch 3):net/exec 域授权态——与 fs 平行的三值同构(null = 活跃
    // 帧链无参数化 net/exec 帧 = 门禁短路零开销,裸效果程序输出逐字节不变;string[] =
    // 最近一个声明参数化 net/exec 的帧的授权集,子帧 = 被调方声明集)。三个域各自
    // 独立 push/pop(平行三集帧结构:声明只带 net 的帧不产生 fs 条目,反之亦然)。
    this.netAuth = null;
    this.netAuthSaved = [];
    this.execAuth = null;
    this.execAuthSaved = [];
    // 本地函数授权副表(VM 字节码帧用;构造期一次 AST 遍历,见 collectLocalAuthTable;
    // v1.11 起值 = {fs?, net?, exec?} 分域三值;v1.12.0 scheme 维入表值参与同名冲突检测,
    // net 值本身附非枚举 schemes 属性承载 scheme 授权)
    this.localAuth = collectLocalAuthTable(checkResult);
    // v0.56(#28):块是否需要独立环境(let/本地 fn 才引入绑定);按 AST 块缓存,
    // 无绑定块(如循环体 total += i)直接复用父环境,避免每次进入块分配 Map。
    this.blockScopeCache = new WeakMap();
  }

  write(s) {
    if (this.capture) this.captured.push(s);
    else this.out.write(s);
  }
  writeErr(s) {
    if (this.capture) this.captured.push(s);
    else this.errOut.write(s);
  }

  flushCaptured() { const s = this.captured.join(''); this.captured = []; return s; }

  // 模块环境:全局为空(模块项按名字解析),每个模块一个根 env
  rootEnv(mod) { return { vars: new Map(), parent: null, mod }; }

  // v0.56(#23/#28):块作用域子环境。每次进入块(let 所在块/循环体/if/match 臂/unsafe 等)
  // 建立一层;名字解析沿 parent 链(见 lookupVar),因此外层变量仍可见可赋值,
  // 而块内 let 与循环变量只写本层,退出块即消失。localFns 不预置:FnStmt 按需在
  // 本层创建,未创建时 lookupVar 沿 parent 查外层声明。
  childEnv(env) { return { vars: new Map(), parent: env, mod: env.mod }; }

  // v0.56(#28):块只在本层引入绑定(let / 本地 fn)时才需要独立环境;
  // 无绑定块与父环境语义等价(赋值仍经 lookupVar 穿透),复用父环境以保持性能。
  blockNeedsScope(block) {
    let need = this.blockScopeCache.get(block);
    if (need === undefined) {
      need = block.stmts.some(s => s.nt === 'Let' || s.nt === 'FnStmt');
      this.blockScopeCache.set(block, need);
    }
    return need;
  }

  // v1.21 的 `rejectHostPortsOnTree()`(声明位 blanket 拒绝)与它的辅助读面
  // `hostPortDecls()` 均已于 v1.22 **删除**:判据从「程序声明了 host fn」(静态位)
  // 窄化为「端口实际返回 thenable」(动态挂起点,plan §18.3/§18.4)。tree 现在**真实执行**
  // 同步宿主程序,能力边界只在真的无法同步取值时具名暴露 —— 见 importedHostPortEntry /
  // callHostPortTree。**不要把 blanket 拒绝加回来**(v1.26 起连 M4021 也已退役,ADR-033 §8):那会让同步宿主程序
  // 无法在 tree 上运行/差分,与 plan §18.1 第一步的目的相反。
  // v1.22.1(独立审查 MINOR-5):`hostPortDecls()` 当时被注释称为"wasm/C 资格与驱动
  // 诊断的判据源",实则**零调用方**(wasm/C 用 `compiled.functions[].entry.host`)
  // —— 误导性死代码,已随之删除。

  // v1.22(plan §18.4 / ADR-030 §6.3):宿主端口调用的**静态识别**(导入模块成员形态),
  // 与 VM 编译器 `Compiler#resolveHostPortEntry`(src/compiler.js)"逐条同口径"。
  // VM 只支持两种调用形态,树腿**不多不少**覆盖这两种:
  //   ① 裸名 `port(...)`:**本地名遮蔽优先**(变量/形参/本地 fn),否则本模块项 fn 且
  //      host=true —— 在 evalCall 的 Ident 分支内联判定(那里已持有 env.mod.items.get
  //      的结果,不重复查表,热路径零额外开销);
  //   ② 导入模块成员 `mod.port(...)`:基名未被本地名遮蔽时,查 imports 的 local 模块项
  //      —— 本方法。
  // 多支持(如任意表达式值)= 造双引擎分歧(VM 该路径走 CALL 撞合成桩);少支持 = 漏
  // (M4019/编组/归一在 tree 上不可达)。经函数值传递的端口由 checker 拒绝(M3002:
  // "宿主端口不能作为函数值使用"),故 arr 元素 / 结构体字段 / 闭包捕获等间接路径到不了这里。
  // 〔注册面事实〕`pub host fn` 被 parser 拒绝(host fn 不是模块导出项)、非 pub 成员跨模块
  // 引用被 checker 拒(M3001),所以形态 ② 当前**语言面不可达**;保留本方法与 VM 第二支
  // 同构,是为了不让"将来放开 pub 时的双引擎分歧"潜伏在这里(不是多支持)。
  importedHostPortEntry(callee, env) {
    if (callee.nt !== 'Field' || callee.base.nt !== 'Ident') return null;
    // 先查导入表(未导入 = 一次 Map.get 即返回;常见方法调用不为此付 lookupVar 的链式代价)
    const imp = env.mod.imports.get(callee.base.name);
    const entry = imp?.local?.items?.get(callee.name);
    if (!(entry?.kind === 'fn' && entry.host === true)) return null;
    // 命中候选后才查遮蔽:局部名(变量/形参/本地 fn)优先 —— 与 VM 的 !resolveLocalName 同判据
    return this.lookupVar(callee.base.name, env) ? null : entry;
  }

  // ── v1.25.1(plan §22.3 P1-3/P1-4/P1-5):宿主 future 核心(基类)──────────────────────
  // 三条腿共用**同一份**归一/抛弃/在飞上限机制;复制一份 = 双事实来源(ADR-028 §5 R9),
  // 反向 import(interp.js → vm.js)= ESM 循环(ADR-005 §9)。故全部下沉到此,vm.js 继续 import。
  // VM 侧原有的同款定义已删除(继承即可);调用点一行不变。

  // 就绪值:入向编组 + **两层归一**(R4 / §5.5,顺序固定 —— 顺序颠倒会让窄型检查
  // 看到错误的位宽:① V.int 表示归一 ② normBindValue 窄型归一,越界 M4002)。
  hostReadyValue(r, name, span, hr) {
    const m = hostResultToMing(r, hr?.kind ?? 'int', hr?.decl ?? null);
    if (!m.ok) {
      // W1(审查):宽度/符号越界与窄型归一**同码同量纲**(M4002),不混进 M4022 ——
      // M4022 是"载体/协议不符"(宿主 bug),M4002 是"值超出声明范围"(数据问题),
      // 责任方不同,合并会让用户按错方向排查。
      if (m.rangeFail) {
        throw new Panic('M4002',
          `整数溢出:${m.raw} 超出 i${m.bits}${m.signed ? '' : 'u'} 范围(宿主端口返回)`, span);
      }
      throw new Panic('M4022',
        `宿主端口 ${name} 违反宿主协议:${m.reason}(宿主实现必须在 --host 模块内按协议返回值)`, span);
    }
    return hr?.spec ? normBindValue(m.v, hr.spec, span) : m.v;
  }

  // ① 在飞上限(plan §19.3 R5,原 M4023 单挂起点限制已退役):**派发之前**判定。
  //    超限时宿主不得收到第 N+1 个请求 —— 否则宿主已执行、语言层丢弃结果 = 副作用
  //    泄漏且无法撤销(与 v1.21 M4023 同一纪律)。上限可注入;消息里的数字用生效值:
  //    "第 <size+1> 个 future" 即本次被拒调用。
  //    判据 = `hostPendings.size`(含已 settle 未被消费的句柄 —— 名额口径是"未消费"不是"未决")。
  hostPendingLimit(name, span) {
    if (this.hostPendings.size >= this.maxHostPendings) {
      throw new Panic('M4025',
        `宿主未消费请求数已达上限 ${this.maxHostPendings}:端口 ${name} 的第 ${this.hostPendings.size + 1} 个 future 被拒绝发起(先 await 已发起的,再调用新的)`,
        span);
    }
  }

  // 发起一个宿主 future(plan §22.3 P1-5):上限判定 + 句柄构造 + `hostPendings.set`。
  // **VM 的 hostDispatch 与 tree 的挂起点共用本方法** —— 句柄字段与 reqId 分配顺序是判据
  // (§5.3「同一 reqId 只出现一次」),故逐字照搬,不得在此处"顺手"合并或省略字段。
  // reqId 由**调用点**在派发前后按同一条单调序列领取(`++this.hostReqSeq`,VM 在派发后、
  // thenable 判定前领号 —— 与"是否 thenable"无关的**每次派发**都领号)。领号位留在 vm.js
  // (hostReqSeq 是 VM 蹦床专属的簿记,P1-5 不搬),本方法只负责入表,故 reqId 显式传入。
  // v1.26.1(独立审查 MAJOR-1):归一默认值(kind/spec)**由本方法自行取**,`hr` 原样传入。
  // 默认值留在调用点会让同一基类出现两套约定(hostReadyValue 的默认在内部、本方法的在外部),
  // `?? 'int'` / `?? null` 于是变成第二份事实(tree 内联路径是第三份);漏传 spec 的后果是
  // **静默丢窄型归一**(u8 端口不再报 M4002)—— 正是 ADR-028 §5 R9 要消灭的形态。
  hostReservePending(name, args, promise, span, reqId, hr) {
    // 内部自行取默认:调用点不得再算 kind/spec(hr 可缺省,故同款 `?.` 语义,与改前等价)
    const kind = hr?.kind ?? 'int';
    const spec = hr?.spec ?? null;
    // 入表前的不变式断言:名额仍须有空位。**现行 `--host` 协议下恒真** —— 宿主端口拿不到
    // 引擎实例(bin/ming.js 只取 mod.default,端口被不带接收者调用),故本门在真实协议下
    // 不可达;白盒强行让端口闭包持有 interp 时它会响,但那时 outer 已真实执行过(名额被
    // inner 占掉)。故它**只防表溢出**,**不提供**「宿主未收到第 N+1 个请求」这条纪律的
    // 副作用保证(那条纪律由调用点的派发前判定承担);保留 = 一次整数比较、幂等、fail-closed。
    this.hostPendingLimit(name, span);
    const h = {
      t: 'hostfuture', name, reqId, args, promise,
      kind, spec, span,
      // v1.23.1(自审):**显式三态**取代 settled + settledByReject 两个布尔 ——
      // 布尔 + 旁标编码三态(未决/有值/有错)是"判据与措辞对不上"的温床
      // (v1.22.1 MINOR-1 的同类)。state 也直接决定 AWAIT 走哪条支。
      state: `pending`, value: null, error: null, valueIsMing: false,
    };
    // v1.23(plan §19.3 R1):多未决 —— 以 reqId 入表,**不覆盖**已有句柄。
    // pendingPromise 不在此写:它必须指向"当前被 await 的那个"(AWAIT 挂起时写),
    // 写在这里会让驱动在多个在飞请求下拿到"最后派发的",而不是"正在等的"。
    this.hostPendings.set(reqId, h);
    return h;
  }

  // v1.23(plan §19.3 R6 / §19.5):main 正常返回后的抛弃判定。
  // **判定 = hostPendings 非空**,不是"存在 pending 态" —— 已 value 态但从未 await 的
  // 同样是抛弃(宿主调用已发出、结果被丢弃,与句柄处于哪一态无关)。句柄在值被消费时
  // 已从表里删除(injectHostValue / AWAIT 直取 / raiseHostReject),所以"正常 await 过"
  // 不会留在这里。
  // 端口名取**第一个 pending 态**的(plan §19.5);若全部已 value/error(全被丢弃)则取
  // 第一个句柄(诊断仍要点名)。
  checkAbandonedHostFutures() {
    if (this.hostPendings.size === 0) return;
    let h = null;
    for (const cand of this.hostPendings.values()) {
      if (cand.state === `pending`) { h = cand; break; }
    }
    if (!h) { for (const cand of this.hostPendings.values()) { h = cand; break; } }
    throw new Panic('M4026',
      // 消息是 plan §19.4 的**预裁逐字文本**(单一事实来源):不得为了"覆盖三态"改写
      // "未决"这一措辞 —— 合同文本与 code 字面是测试锚点,措辞漂移 = 合同漂移。
      `程序结束时仍有未消费的宿主 future:端口 ${h.name} 的结果从未被 await(宿主调用已发出,结果被丢弃);请 await 它,或改用同步端口`,
      h.span ?? null);
  }

  // v1.26.0(ADR-033 §2/§3/§22.2 S2/S2b):tree 引擎的宿主端口派发 —— 同步宿主**真实执行**,
  // thenable 宿主**真挂起**(不再拒绝;M4021 已退役,ADR §8)。六步语义顺序 = **单一事实来源**
  // (与 VM `hostDispatch`(src/vm.js)逐步对齐;顺序本身是判据):
  //   ① 求值实参 → hostArgToJs 出向编组(ADR-030 §6.4)
  //   ①b 在飞上限(派发**之前**,与 VM 同序同码:超限时宿主不得收到第 N+1 个请求)
  //   ② 端口查找在**调用点**、判据 = **own property** → 缺失 = M4019(span = 调用点)
  //   ③ 调 impl;同步 throw = M4022(宿主违约);领号位 = 派发之后、thenable 判定之前
  //      (与"是否 thenable"无关的**每次派发**都领号 —— §5.3「同一 reqId 只出现一次」判据源)
  //   ④ thenable → **挂起点**:入表 → 判 M4024 禁区 → `yield`(挂起请求对象 = VM pauseReason 的
  //      逐字同构,S1)。恢复的值由 resumeWith 归一成 Ming 值后注入;拒绝由 raiseHostReject
  //      经 `gen.throw` 在 await 处抛 M4022(S2b)。
  //   ⑤ 就绪值 → hostResultToMing(入向编组 + 第一层 V.int 归一);rangeFail = M4002;!ok = M4022
  //   ⑥ normBindValue(载荷规格) 收口 —— 第二层窄型归一,**顺序不可颠倒**(§5.5:
  //      先归一窄型再进算术,否则 `await f() + 100u8` 的 fits 门按 64 位判定、溢出静默)
  // 与 VM 的**唯一**语义差(plan §22.9 #1 登记,**故意不统一**):⑤⑥ 的 tree 版本带
  // **声明宽度/符号**校验(declaredSpecOfTy 对 bits=64 返回 null,只传 kind 会让 64 位两型
  // 完全不校验),VM 的注入路径没有这一层。统一它会改变语义 ⇒ 需独立 ADR 裁决。
  *callHostPortTree(entry, e, env) {
    const name = entry.decl.name;
    // v1.26.0(ADR-033 §2 S1):**挂起/拒绝路径**的 span = 外层 await 表达式的 span(与 VM 的
    // OP.AWAIT 同源,见 evalExpr 的 Await 分支);直接调用(未 await、把 future 存值)回落
    // 调用点 span —— VM 对"从未被 await 的句柄"也正是 HOSTCALL 的 span(h.span 未被覆盖)。
    // 同步就绪路径(M4019 与 ⑤⑥ 的 M4002/M4022)仍用调用点 e.span:VM 的 hostDispatch 取
    // HOSTCALL 指令的 span = 调用点(与 AWAIT 的覆盖点不同,这是 VM 既有口径,不改)。
    const hostSpan = this.awaitSpan ?? e.span;
    // ① 实参求值 + 出向编组(值语义:实参深拷贝后再编组,与其它调用路径同纪律)。
    // v1.26.0(ADR-033 §6):箭头 `e.args.map(a => …)` 改写为显式 for —— `yield*` 写不进
    // 回调体;语义不变:左到右逐个、每个恰求值一次、deepCopy 的位置不变。
    const args = [];
    for (const a of e.args) args.push(hostArgToJs(deepCopy(yield* this.evalExpr(a, env))));
    // ①b 在飞上限:**派发之前**(与 VM hostDispatch 的第一句同序、同码、同文)。
    this.hostPendingLimit(name, e.span);
    // ② 端口查找:**own property** —— 直接下标会沿原型链命中 Object.prototype.toString
    //    /constructor 等,把"宿主没提供这个端口"变成"调到了 JS 内置方法"并接受其返回值
    //    = 信任边界 fail-open(M4019 判据失效)。与 VM hostDispatch 及驱动侧同口径。
    const table = this.hostPorts;
    const impl = table && Object.prototype.hasOwnProperty.call(table, name) ? table[name] : undefined;
    if (typeof impl !== 'function') {
      throw new Panic('M4019',
        `宿主未提供端口 ${name}:--host 模块未导出该函数(宿主端口必须在宿主侧实现)`, e.span);
    }
    // ③ 派发(每个调用点**恰好一次** —— 零重放的判据锚在这里;挂起点在 yield 之后,不重放)
    let r;
    try {
      r = impl(args);
    } catch (err) {
      // 宿主同步抛错 = 违约(§6.3 throw 行),**文本取自唯一模板**(hostRejectMessage)——
      // 与 vm.js 的 hostDispatch / raiseHostReject 共用一份,不再手抄第二份字面量。
      throw new Panic('M4022', hostRejectMessage(name, err), e.span);
    }
    // 领号位与 VM hostDispatch 逐字同序:派发之后、thenable 判定之前。
    const reqId = ++this.hostReqSeq;
    // ④ 就绪判定(§6.2):thenable 与否。**判据 = thenable**,不是"未决"。
    // v1.22.1(独立审查 MINOR-6):读 `.then` 本身可能抛(恶意/畸形宿主的 getter)。
    // 那属于**宿主违约**,必须 M4022;漏出去会变成"内部错误(Ming 工具链的 bug)"exit 2 —— 归错责任方。
    let isThenable = false;
    try {
      isThenable = r !== null && typeof r === 'object' && typeof r.then === 'function';
    } catch (err) {
      throw new Panic('M4022',
        `宿主端口 ${name} 违反宿主协议:读取 .then 时抛出 ${err?.message ?? String(err)}(宿主实现必须在 --host 模块内按协议返回值)`, e.span);
    }
    if (isThenable) {
      // v1.26.1(ADR-032 模型 / ADR-033 §2):**调用处只建句柄,挂起点在 `await`** ——
      // tree 腿与 VM 腿同形(VM 的 `hostDispatch` 也是"返回句柄、AWAIT 才挂起")。
      // 返回值 = 句柄本身({t:'hostfuture', …},deepCopy 原样放行故身份不变),可被
      // `let f = port()` 绑定、被传参、**稍后再 await**;未 await 即抛弃 → M4026。
      // 句柄载荷 = {kind, spec}(与 VM 句柄同形;窄型归一在注入/直取时由 hostReadyValue 用
      // spec 收口。**不存 decl** —— decl 只是 tree 同步路径的加严面,见上方 §22.9 #1 注)。
      const retTy = entry.sig?.asyncRet
        ?? (entry.sig?.ret?.k === 'future' ? entry.sig.ret.el : entry.sig?.ret);
      const hr = { kind: retTy?.k ?? 'int', spec: declaredSpecOfTy(retTy) };
      // M4024 禁区判定**不在这里**(判定点跟着挂起点走 = Await 分支);§7.1 细节 3 的
      // "先派发再判"在此自然成立:宿主已被调用、句柄已入表,拒绝发生在 await 处。
      return this.hostReservePending(name, args, r, hostSpan, reqId, hr);
    }
    // ⑤ 入向编组 + 第一层归一。kind/decl 来源与 VM 的 `hr` 同构:载荷类型 = 端口声明的
    //    返回值(Future[T] 的载荷);int 载荷必须带**声明宽度/符号**(declaredSpecOfTy 对
    //    bits=64 返回 null,只传 kind 会让 64 位两型的宽度/符号完全不校验)。
    const retTy2 = entry.sig?.asyncRet
      ?? (entry.sig?.ret?.k === 'future' ? entry.sig.ret.el : entry.sig?.ret);
    const kind = retTy2?.k ?? 'int';
    const decl = kind === 'int' && typeof retTy2?.bits === 'number'
      ? { bits: retTy2.bits, signed: !!retTy2.signed }
      : null;
    const m = hostResultToMing(r, kind, decl);
    if (!m.ok) {
      // 宽度/符号越界与窄型归一**同码同量纲**(M4002),不混进 M4022:M4022 是"载体/协议
      // 不符"(宿主 bug),M4002 是"值超出声明范围"(数据问题) —— 责任方不同(与 VM 同裁)。
      if (m.rangeFail) {
        throw new Panic('M4002',
          `整数溢出:${m.raw} 超出 i${m.bits}${m.signed ? '' : 'u'} 范围(宿主端口返回)`, e.span);
      }
      throw new Panic('M4022',
        `宿主端口 ${name} 违反宿主协议:${m.reason}(宿主实现必须在 --host 模块内按协议返回值)`, e.span);
    }
    // ⑥ 第二层归一:载荷规格收口(§5.5)。span = 调用点(与 VM 注入路径的 h.span 同位置)
    const spec = declaredSpecOfTy(retTy2);
    return spec ? normBindValue(m.v, spec, e.span) : m.v;
  }

  // ── v1.26.0(ADR-033 §4 / 契约 R1–R7):tree 的**驱动器**───────────────────────────
  // runMain 是**同步 API 的边界**:bin/ming.js、tests/run.mjs、repl、wasm 编组回落、eval()
  // 内层、sync worker 全按 `{ value, exitCode }` 读它。所以它保持**普通函数**、签名与返回
  // 形状不变(§4 R1):建生成器 → pump 到「完成」或「挂起」。
  // ⚠ 主求值体生成器 = `this.callUser(...)` 那一个(它的帧链**就是** main 的帧链)——
  // 不另包一层 `*mainGen`:① 多包的生成器会让 `declaredGenerators` 变 16(§12 A1 锁 15);
  // ② 把 `yield* this.callUser(...)` 搬进包装体,静态清单的 `runMain|callUser|1` 键会
  // **消失**(98/97 全崩)。ADR §4 的 `#mainGen` 是伪码,裁决见 plan §22.10。
  runMain(argv = []) {
    // v1.22(plan §18.3/§18.4):**不再**做声明位 blanket 拒绝(v1.21 的
    // rejectHostPortsOnTree 已删除)。含 host fn 的程序在 tree 上真实执行;V1.26 起端口返回
    // thenable 时 tree **真挂起**(M4021 退役,ADR §8),由调用方的 driveHostLoop 恢复。
    const entry = this.entry;
    const mainEntry = entry.items.get('main');
    if (!mainEntry || mainEntry.kind !== 'fn') {
      throw new Panic('M3023', `入口文件 ${entry.file} 缺少 main 函数`);
    }
    const sig = mainEntry.sig;
    const args = [];
    if (sig.params.length >= 1) {
      args.push(V.vec(argv.map(a => V.str(a))));
    }
    if (sig.params.length > 1) {
      // v0.82(ADR-008):消息随 main 合法带参形态翻转(args: Vec<Untrusted[str]],元素级污点);
      // 本码只在形参个数 >1 时发射,污点载体是编译期标签,运行时值交付路径不变。
      throw new Panic('M3023', 'main 最多接受一个参数:args: Vec[Untrusted[str]]');
    }
    this.driverSig = sig;
    this.driverGen = this.callUser(entry, mainEntry, null, args, mainEntry.decl?.span ?? null);
    return this.#pump('start');
  }

  // ── v1.26.0(ADR-033 §3/§22.2 S2):恢复入口 —— **唯一注入入口** ────────────────────
  // 先按与 VM 同一份 `hostReadyValue` 归一再 `gen.next(norm)` ⇒ 生成器里 `yield` 的接收值
  // 恒为 Ming 值,永远见不到原始 JS 值(归一只能有一个事实来源,ADR-030 §6.5/ADR-032 §9)。
  // R5:reqId 不匹配 / 句柄缺失 / 生成器已结束 → M4001(**不**降级成"注入最近一个值")。
  resumeWith(value, reqId) {
    const h = this.#resumeHandle(reqId, '恢复');
    const norm = this.hostReadyValue(value, h.name, h.span, { kind: h.kind, spec: h.spec });
    // 句柄离开 hostPendings = 该请求的结局被消费(与 VM injectHostValue 同口径):
    // 不删则正常 await 过的请求会在 main 返回时被假 M4026 打死。
    h.state = 'value';
    h.value = norm;
    h.valueIsMing = true;
    this.hostPendings.delete(reqId);
    return this.#pump('inject', norm);
  }

  // ── v1.26.0(plan §22.2 S2b):拒绝经 `gen.throw` 注入 ─────────────────────────────
  // 让 M4022 **在 await 处**抛出(不用哨兵值):与 VM 的 AWAIT `error` 分支同源
  // (同 hostRejectMessage + 同 h.span)。哨兵法会把错误通道写进值通道,违反"无 null /
  // 无真值化"立场,并让 `yield` 的接收类型变成 union。
  raiseHostReject(reqId) {
    const h = this.#resumeHandle(reqId, '拒绝');
    const stack = Array.isArray(this.pauseReason?.stack) ? this.pauseReason.stack.slice() : [];
    const span = h.span ?? this.pauseReason?.span ?? null;
    this.hostPendings.delete(reqId);
    const p = new Panic('M4022', hostRejectMessage(h.name, h.error), span);
    // 本方法在被驱动的生成器之外构造 Panic,各层 catch 的 `!e.stack.length` 判断会代填
    // 当前 callStack —— 那不是挂起点的栈。故显式拷挂起时快照(pauseReason.stack),与
    // VM raiseHostReject 同款(否则"M4022 无 Ming 调用栈")。
    if (stack.length) p.stack = stack;
    return this.#pump('reject', p);
  }

  // R2/R5 的共用守卫(私有:不进静态清单,也不许外部调)。
  #resumeHandle(reqId, what) {
    if (!this.driverGen) {
      // R2:生成器 done 后已置 null;复用 = 静默把 undefined 当值(ADR-032 §3 同类故障)
      throw new Panic('M4001',
        `内部错误:${what}时 tree 生成器已结束(driverGen 已置 null;驱动与解释器不一致)`, null);
    }
    const want = this.pauseReason?.reqId;
    if (reqId === undefined || reqId !== want) {
      throw new Panic('M4001',
        '内部错误:恢复的请求不是当前被等待的那个(驱动与解释器不一致)',
        this.pauseReason?.span ?? null);
    }
    const h = this.hostPendings.get(reqId);
    if (!h) throw new Panic('M4001', '内部错误:恢复注入时缺少未决宿主句柄', this.pauseReason?.span ?? null);
    return h;
  }

  // ── v1.26.0(ADR-033 §4):驱动器泵(私有)─────────────────────────────────────────
  // kind: 'start'(首次)/ 'inject'(resumeWith 的 Ming 值)/ 'reject'(raiseHostReject 的 Panic)
  // R3:Panic **原样穿透** —— 本泵不 catch、不改写、不重抛;R7:**禁止**在 catch 里二次 pump
  // (二次 pump = 重放一段已执行的求值 → 零重放承诺破)。
  #pump(kind, payload) {
    const gen = this.driverGen;
    const r = kind === 'inject' ? gen.next(payload)
      : kind === 'reject' ? gen.throw(payload)
        : gen.next();
    if (!r.done) {
      // 挂起(S1):reason 直接就是 VM pauseReason 的逐字同构对象;R6 —— 它必须留在**实例**上
      // (bin 读 res.reason 拿 reqId),不能只活局部变量。
      this.pauseReason = r.value;
      this.pendingPromise = this.hostPendings.get(r.value?.reqId)?.promise ?? null;
      return { value: PROBE_PAUSE_TREE, exitCode: 0, paused: true, reason: r.value };
    }
    // 完成:生成器一次性(R2),再 resumeWith → M4001。
    this.driverGen = null;
    this.pauseReason = null;
    this.pendingPromise = null;
    // R4:完成路径**必须**查抛弃 —— 两条腿(runMain 首跑 / resumeWith 续跑收口)都经本泵,
    // 故两条腿都查。ADR-032 §9 实测过只查一条会漏 `let f = port(); let x = await g();`。
    this.checkAbandonedHostFutures();
    let code = 0;
    // R1 退出码通道,与 v1.20 起的旧 runMain 尾逐字等价:`async fn main() -> i64` 的 sig.ret
    // 是 Future[i64],运行时值仍是 i64 —— 按**载荷**类型判定(否则 async main 的返回值被
    // 静默吞成 0);非 async main 的 sig.ret 不是 future ⇒ 逐字等价。
    const sig = this.driverSig;
    const retTy = sig && sig.ret && sig.ret.k === 'future' ? sig.ret.el : sig?.ret;
    if (retTy && retTy.k === 'int' && r.value && r.value.t === 'int') {
      code = Number((BigInt(r.value.v) % 256n + 256n) % 256n);
    }
    return { value: r.value, exitCode: code };
  }

  runTests(filter = null) {
    // v1.22(plan §18.3/§18.4):**不再**对含 `host fn` 的程序预先给一条具名失败行
    // (v1.21 的声明位 blanket 拒绝已删除)。新语义 = test 体**真的跑**;哪个 test 里
    // 的端口调用出事,就按**与其它 panic 完全相同**
    // 的结果通道呈现(下面 catch 分支:`M40xx[消息]` + Ming 调用栈 + 失败计数 → exit 1),
    // 呈现形态零退化(比旧的单行文案还多出调用栈与调用点 span)。v1.26 起 thenable 不再被拒
    // (M4021 退役,ADR-033 §8);test 面若真挂起(不可达 —— 本方法不装端口表),由泵 fail-closed 成 M4024。
    // 附带如实登记:`ming test` 不装宿主端口表(--host 只对 run 有效,bin 侧具名拒绝),
    // 故 test 体内调用端口在 test 模式下得到的是 M4019(未提供端口)——与 `run` 不带
    // --host、以及 VM 腿完全同码同文。可执行性判据在 test 模式下始终由"端口表是否存在"
    // 决定,不由"程序里是否声明了 host fn"决定。
    const results = [];
    const tests = [...this.entry.items.entries()].filter(([n, e]) => e.kind === 'test');
    for (const [name, entry] of tests) {
      const testName = name.slice(5);
      if (filter && !testName.includes(filter)) continue;
      // v0.60(#54 另一半):资源门禁旗标透传到测试子实例——与 VMInterp.runTests(vm.js)同形。
      // --tree 时 VMInterp.runTests 回落到本方法,此前只传 maxSteps,--max-alloc/--max-ms
      // 对 test 块不生效(VM/--no-wasm 路径已生效 → 三引擎分歧);noWasm 对纯 Interp 无害。
      const sub = new Interp(this.check, { out: this.out, errOut: this.errOut, capture: true, stdin: this.stdin, noWasm: this.noWasm, maxSteps: this.maxSteps, maxAlloc: this.maxAlloc, maxMs: this.maxMs, hostPorts: this.hostPorts });
      const r = { name: testName, ok: false, output: '', error: null, span: entry.decl.span };
      try {
        // #61(v0.71 任务 4):callSpan 传测试块声明位置——此前传 null,失败诊断栈行
        // 显示 `at test <名> (undefined:undefined:undefined)`。只影响失败栈行的位置,
        // 通过路径行为/输出不变。N-60.4(test 模式 M4011 栈行 undefined)同源一并解决。
        // v1.26.0(ADR-033 §4 R1):callUser 已是生成器 —— test 体必须**驱动到完成**,
        // 否则 body 一次都不执行而 `r.ok` 恒真(静默假绿)。test 面不装端口表
        // (bin 侧 --host 对 test 具名拒绝),故挂起不可达;真挂到就按 §5 禁区 fail-closed。
        sub.driverSig = null;
        sub.driverGen = sub.callUser(this.entry, entry, null, [], entry.decl.span ?? null);
        const pr = sub.#pump('start');
        if (pr.paused) throw new Panic('M4024', M4024_MSG, pr.reason?.span ?? null);
        r.ok = true;
      } catch (e) {
        if (e instanceof Panic) {
          r.error = `${e.code}[${e.message}]` + (e.stack.length ? '\n' + e.stack.map(f => `  at ${f.name} (${f.span?.file}:${f.span?.line}:${f.span?.col})`).join('\n') : '');
          r.span = e.span ?? entry.decl.span;
        } else { r.error = String(e?.message ?? e); }
      }
      r.output = sub.flushCaptured();
      results.push(r);
    }
    return results;
  }

  // ---------- 函数调用 ----------
  *callUser(mod, entry, env, args, callSpan, noCopySelf = false) {
    const decl = entry.decl;
    const vars = new Map();
    const params = entry.sig?.params ?? [];
    // v0.87(§4.13.7)/v0.88(规格树):传参边界归一——实参值按形参声明类型规格树重标
    //(窄型叶沿用;Vec[窄] 形参逐元素归一 + 打 __elemTy,直接传容器字面量如
    // h([2147483647, 1]) 的元素标签在此收窄;窄型形参函数本就不 wasm eligible,
    // tree/VM 同口径)。
    const pspecs = params.map((p) => declaredSpecOfTy(p.type));
    for (let i = 0; i < params.length; i++) {
      let a = (noCopySelf && i === 0) ? args[i] : deepCopy(args[i]);
      if (pspecs[i]) a = normBindValue(a, pspecs[i], callSpan);
      vars.set(params[i].name, a);
    }
    // 返回规格(两个返回出口共用:块尾值与 RetSig 早退)——v0.88 规格树化
    //(Vec[窄] 返回逐元素归一 + 打 __elemTy,return [字面量] 直接归一)。
    const retSpec = declaredSpecOfTy(entry.sig?.ret);
    const fenv = { vars, parent: null, mod };
    this.depth++;
    if (this.depth > 250) {
      this.depth--;
      throw new Panic('M4005', `调用栈过深(>250 层递归);如需更深递归请改写为循环`, callSpan);
    }
    // v1.20.0(plan §16.1.3 / ADR-029 §5.3,R2):M4018 协程上限——判据 = 活跃 async 帧数 > 64,
    // 检查点是 **async 函数帧入口**(与上方 250 层递归判定同一位置纪律:先增后比)。
    // 65 < 250,故同一递归形态下 M4018 必然先于 M4005 触发(两者不互相遮蔽)。
    // 进出配对:正常返回与 catch(含 RetSig 早退/panic 展开)两处各减一次(见下方 );
    // 抛出处先把刚加的 1 撤回,计数不留残值。
    const asyncFrame = decl.async === true;
    if (asyncFrame) {
      this.asyncFrames++;
      if (this.asyncFrames > ASYNC_FRAME_LIMIT) {
        this.asyncFrames--;
        this.depth--;
        throw new Panic('M4018', M4018_MSG, callSpan);
      }
    }
    // #61:测试块帧名与编译器口径对齐(compiler.js 给 test 块的函数名即 `test <名>`,
    // VM 路径栈帧用它)——此前 tree 路径推裸 decl.name,失败栈行是 `at <名>` 而非
    // `at test <名>`,三引擎分歧。仅 kind === 'test' 受影响,常规函数帧名不变。
    this.callStack.push({ name: entry.kind === 'test' ? `test ${decl.name}` : decl.name, span: callSpan });
    this.ensuresStack.push(decl.ensures ?? null);
    // v0.56(A1):合约环境 = 形参帧 fenv。body 块环境是它的子环境,let 只写子层;
    // mut 形参重赋值写回 fenv,因此合约看到形参最终值(v0.49 既有语义)。
    this.contractEnvStack.push(fenv);
    // ADR-021(P1 6.2):帧授权集入栈——子帧 = 被调方声明的 fs 参数集(ADR-021 §4 MVP
    // 简化;调用点已被静态 M3055 证明覆盖)。未声明 fs 的帧不产生条目(透明继承);
    // 裸 fs 帧 = null(无界)。main 经本入口进入,根授权 = main 声明集,自然成立。
    const fsAuth = fsFrameAuth(entry);
    if (fsAuth !== undefined) { this.fsAuthSaved.push(this.fsAuth); this.fsAuth = fsAuth; }
    // ADR-022(P1 6.2 batch 3):net/exec 域同机制同口径(平行授权栈,互不影响)。
    const netAuth = netFrameAuth(entry);
    if (netAuth !== undefined) { this.netAuthSaved.push(this.netAuth); this.netAuth = netAuth; }
    const execAuth = execFrameAuth(entry);
    if (execAuth !== undefined) { this.execAuthSaved.push(this.execAuth); this.execAuth = execAuth; }
    try {
      this.step();
      if (decl.requires) {
        const rv = yield* this.evalExpr(decl.requires.expr, fenv);
        if (!(rv.t === 'bool' && rv.v)) {
          throw new Panic('M4015', decl.requires.msg ? `契约违反: ${decl.requires.msg} (实际: false)` : '契约违反: requires (实际: false)', decl.requires.span ?? callSpan);
        }
      }
      const v = yield* this.execBlock(decl.body, fenv, { fnRet: entry.sig?.ret ?? null, fnEnsures: decl.ensures ?? null, bodyBlock: true });
      this.depth--;
      if (asyncFrame) this.asyncFrames--; // v1.20.0(R2):退出路径① 正常返回
      this.callStack.pop();
      this.ensuresStack.pop();
      this.contractEnvStack.pop();
      if (fsAuth !== undefined) this.fsAuth = this.fsAuthSaved.pop();
      if (netAuth !== undefined) this.netAuth = this.netAuthSaved.pop();
      if (execAuth !== undefined) this.execAuth = this.execAuthSaved.pop();
      // v0.87(§4.13.7):返回边界归一——块尾值按声明返回窄型重标(ensures 已在
      // checkEnsures/块尾按未归一值检查,tree/VM 同口径)。
      return normBindValue(v ?? UNIT, retSpec, callSpan);
    } catch (e) {
      // v0.30 修复:callStack 一直存在但从未接到 Panic.stack——"panic 输出 Ming 层调用栈"的
      // 承诺实际从未生效。最深一帧收到 Panic 时填全链(最老在前,展示层负责反转),外层不覆盖。
      if (e instanceof Panic && !e.stack.length) {
        e.stack = this.callStack.slice();
      }
      this.depth--;
      // v1.20.0(R2):退出路径② RetSig 早退 / 退出路径③ panic 展开(逐层配对;tree 腿没有
      // unwindBase 式的整体复位,靠每个函数帧自己的 catch 配对,口径与 depth/callStack 同款)
      if (asyncFrame) this.asyncFrames--;
      this.callStack.pop();
      this.ensuresStack.pop();
      this.contractEnvStack.pop();
      if (fsAuth !== undefined) this.fsAuth = this.fsAuthSaved.pop();
      if (netAuth !== undefined) this.netAuth = this.netAuthSaved.pop();
      if (execAuth !== undefined) this.execAuth = this.execAuthSaved.pop();
      if (e instanceof RetSig) return normBindValue(e.value, retSpec, callSpan);
      throw e;
    }
  }

  // v0.51:在所有返回出口检查 ensures(?/嵌套 return 不再漏检);闭包/普通函数均以 null 隔离
  *checkEnsures(env, tv, span) {
    const ens = this.ensuresStack[this.ensuresStack.length - 1];
    if (!ens) return;
    // v0.56(A1):契约名字解析只基于合约环境(形参帧),不接受 body 当前块环境——
    // 否则 `let a = ...`/`let result = ...` 会遮蔽形参或返回值。result 写入合约
    // 环境的独立子层,恒指返回值(形参同名也不影响)。
    const base = this.contractEnvStack.length ? this.contractEnvStack[this.contractEnvStack.length - 1] : env;
    const renv = this.childEnv(base);
    renv.vars.set('result', deepCopy(tv ?? UNIT));
    const rv = yield* this.evalExpr(ens.expr, renv);
    if (!(rv.t === 'bool' && rv.v)) {
      throw new Panic('M4015', ens.msg ? `契约违反: ${ens.msg} (实际: ${debugStr(tv ?? UNIT)})` : `契约违反: ensures (实际: ${debugStr(tv ?? UNIT)})`, ens.span ?? span);
    }
  }

  // v0.81(plan §4.12.5 NOTE-1):tree 侧纵深防御——lambda/本地函数体是新函数边界
  // (v0.79 #71 语义定案),continue/break 不穿透函数调用帧。checker 已在函数边界拒绝
  // 裸 continue/break(M3010/M3011,checkLambda 自 v0.79 起重置 inLoop);循环内的合法
  // 信号由循环自身的 execStmt catch 就地消化,永不跨函数边界——此分支修复后不可达。
  // 若到达即为 checker 与引擎边界不一致的工具链 bug(修复前历史行为:信号穿透 lambda
  // 调用帧被外层循环捕获,吞迭代 exit 0)。与 compiler.js compileStmt Break/Continue
  // 防御分支(v0.79 ② 具名 CompileError)同模式同口径;M4001 = 既有内部不变量码。
  brkContGuard(e, span) {
    if (e instanceof BrkSig || e instanceof ContSig) {
      throw new Panic('M4001', '内部错误(树引擎):lambda/本地函数体内的 break/continue 穿透了函数调用帧(checker 已拦截,不应到达)', span);
    }
    return e;
  }

  *callClosure(clo, args, callSpan) {
    if (clo.t === 'fnref') {
      return yield* this.callUser(clo.mod, clo.entry, null, args, callSpan);
    }
    // v0.59(#44):本地函数作值(tree 形态 {t:'localfn'})——直接调用路径此前缺失
    // (callClosure 只有 fnref/closure 分支,HOF/存值调用会 TypeError),现路由 callLocalFn。
    if (clo.t === 'localfn') {
      return yield* this.callLocalFn(clo.sig, args, { span: callSpan });
    }
    const vars = new Map();
    // v0.87(§4.13.7)/v0.88(§4.13.7 四边界):lambda 形参归一——优先级:checker 类型
    //(clo.fnType.ps,防御性死代码——fnTypeHint 全库无写入点)→ AST 标注(标注形参,
    // v0.87 形态;declaredSpecOfTyAst 覆盖 Vec[窄] 标注)→ **checker 统一后回写的
    // narrowParamTypes(无标注形参经期望 fn 类型统一——本版新面;类型经单一事实来源
    // declaredSpecOfTy 构建规格树)**。
    const lamSpecs = clo.params.map((p, i) => {
      const ct = clo.fnType?.ps?.[i];
      return narrowSpecOfTy(ct) ?? declaredSpecOfTyAst(p.type) ?? declaredSpecOfTy(clo.narrowParamTypes?.[i]) ?? null;
    });
    for (let i = 0; i < clo.params.length; i++) {
      let a = deepCopy(args[i]);
      if (lamSpecs[i]) a = normBindValue(a, lamSpecs[i], callSpan);
      vars.set(clo.params[i].name, a);
    }
    const fenv = { vars, parent: clo.env, mod: clo.env.mod };
    this.depth++;
    if (this.depth > 250) {
      this.depth--;
      throw new Panic('M4005', `调用栈过深(>250 层递归)`, callSpan);
    }
    const fnType = clo.fnType;
    // v0.89(§4.13.7):lambda 返回位归一——优先级链:
    //   ① clo.__retSpec(值标签驱动:闭包实参经 fn(ret 窄) 形参规格归一时打标——
    //      闭包在别处创建、后传入窄返回 HOF 的形态,checker 回写通道覆盖不到);
    //   ② declaredSpecOfTy(clo.narrowRetSpec)(checker 回写:checkLambda 统一完成后
    //      e.narrowRetSpec,内联 HOF 实参/体尾推断窄返回的形态);
    //   ③ declaredSpecOfTy(fnType?.ret)(防御性死代码——fnTypeHint 全库无写入点,保留
    //      与 v0.88 口径一致)。
    // null → 不归一(推断 i64 返回 = 运行时原生死)。
    const retSpec = clo.__retSpec ?? declaredSpecOfTy(clo.narrowRetSpec) ?? declaredSpecOfTy(fnType?.ret);
    this.callStack.push({ name: '<闭包>', span: callSpan });
    this.ensuresStack.push(null);
    try {
      this.step();
      let v;
      if (clo.body.nt === 'BlockExpr') v = yield* this.execBlock(clo.body.block, fenv, { fnRet: fnType?.ret ?? null });
      else v = yield* this.evalExpr(clo.body, fenv);
      this.depth--;
      this.callStack.pop();
      this.ensuresStack.pop();
      return normBindValue(v ?? UNIT, retSpec, callSpan);
    } catch (e) {
      // v1.9.0(参数化效果批顺带对齐):lambda 帧 Panic 调用链补齐——与 callUser/
      // callLocalFn/callCompiled 同序(最深一帧在弹栈前填全链,最老在前,外层不覆盖)。
      // 此前本 catch 不填 → tree 的 lambda 内 panic 栈缺 <闭包> 帧(VM 字节码帧有)——
      // 预存双引擎分歧(lambda 内调用 panic 时 stderr 调用栈差一帧,基准 HEAD 实测)。
      if (e instanceof Panic && !e.stack.length) {
        e.stack = this.callStack.slice();
      }
      this.depth--;
      this.callStack.pop();
      this.ensuresStack.pop();
      if (e instanceof RetSig) return normBindValue(e.value, retSpec, callSpan);
      // v0.81 纵深防御:BrkSig/ContSig 不得穿透 lambda 调用帧(见 brkContGuard 注)
      this.brkContGuard(e, callSpan);
      throw e;
    }
  }

  step() {
    if (++this.steps > this.maxSteps) {
      throw new Panic('M4001', `执行步数超过上限 ${this.maxSteps}(可能是死循环;用 --max-steps 调整)`);
    }
    // v0.32:墙钟熔断(每 16384 步轮询一次,摊薄 Date.now 开销)
    if ((this.steps & 16383) === 0) this.checkTimeQuota(null);
  }

  // ---------- 语句 ----------
  *execBlock(block, env, ctx) {
    // v0.56(#28):块体在子环境执行——let 只写本块;块尾表达式/return/ensures 亦在子环境
    // 求值(沿 parent 可见外层变量)。if/match 臂/unsafe/sync scope/BlockExpr/循环体/函数体
    // 全部经此入口,自动获得词法块作用域;无绑定块复用父环境(blockNeedsScope)。
    // v0.60(#47):仅函数体块(callUser/callLocalFn 传 bodyBlock)在块尾查 ensures——
    // 表达式内嵌块(if 分支/match 臂/BlockExpr)的块尾不得二次触发同一函数的 ensures
    // 求值,否则 ensures 含块尾表达式时无限重入(→ M4005);内层块一律传 bodyBlock:false。
    const isBody = ctx?.bodyBlock === true;
    const innerCtx = isBody ? { ...ctx, bodyBlock: false } : ctx;
    const benv = this.blockNeedsScope(block) ? this.childEnv(env) : env;
    // v0.59(#44):同块本地函数提升登记——块级条目语义(与 checker checkBlock 预登记、
    // 编译器 compileBlock 预编译同口径):本地 fn 在整个块内可见,互递归不要求声明序。
    for (const s of block.stmts) {
      if (s.nt === 'FnStmt') {
        if (!benv.localFns) benv.localFns = new Map();
        benv.localFns.set(s.decl.name, { name: s.decl.name, decl: s.decl, mod: benv.mod, env: benv });
      }
    }
    for (const s of block.stmts) yield* this.execStmt(s, benv, innerCtx);
    if (block.tail) {
      const tv = yield* this.evalExpr(block.tail, benv);
      if (isBody) yield* this.checkEnsures(benv, tv, block.tail.span);
      return tv;
    }
    return UNIT;
  }

  *execStmt(s, env, ctx) {
    switch (s.nt) {
      case 'Let': {
        if (s.init) {
          const v = yield* this.evalExpr(s.init, env);
          // v0.87(§4.13.7)/v0.88(§4.13.7 四边界):按"模式位置 × 声明标注"构建规格树
          // 并归一——PIdent 叶(沿用 v0.87)/Vec[窄] 标注({el},元素逐个归一 + 值打
          // __elemTy)/元组标注(PTuple × TTuple 逐分量)。env.tys 登记移入 bindPattern
          // (元组解构逐绑定槽登记,重赋值归一不再断档;遮蔽解析沿 lookupVar 同链口径,
          // 见 declaredNarrowTy)。PWild 丢弃全部绑定 → 不归一(与 VM POP 路径一致;
          // 归一的唯一可见效果是防御性 panic,丢弃位无绑定语义)。
          const spec = s.pat.nt === 'PWild' ? null : declaredSpecOfPatAst(s.pat, s.type);
          // v0.90(引擎一致性第三波):归一 panic 位置对齐 VM——VM ST/BIND 的 span 是
          // 模式节点(编译器 emitBinds/compileLetPattern 以 pat.span 发射,PIdent = 绑定名
          // token);tree 曾传 Let 语句 span,同一程序 panic 列位差数列(实测 p2c:tree 3:5
          // vs VM 3:9,消息逐字相同)。改传 s.pat.span 与 VM 指令 span 同源。
          this.bindPattern(s.pat, spec ? normBindValue(v, spec, s.pat.span) : v, env, spec);
        }
        return;
      }
      case 'Assign': {
        const val = yield* this.evalExpr(s.value, env);
        yield* this.assignTo(s.target, s.op, val, env);
        return;
      }
      case 'Return': {
        const v = s.value ? deepCopy(yield* this.evalExpr(s.value, env)) : UNIT;
        yield* this.checkEnsures(env, v, s.span);
        throw new RetSig(v);
      }
      case 'Break': throw new BrkSig();
      case 'Continue': throw new ContSig();
      case 'While': {
        for (;;) {
          this.step();
          const c = yield* this.evalExpr(s.cond, env);
          if (!c.v) break;
          try { yield* this.execBlock(s.body, env, ctx); }
          catch (e) { if (e instanceof BrkSig) break; if (e instanceof ContSig) continue; throw e; }
        }
        return;
      }
      case 'WhileLet': {
        for (;;) {
          this.step();
          const v = yield* this.evalExpr(s.expr, env);
          const binds = this.matchPattern(s.pat, v);
          if (!binds) break;
          // v0.56(#23):模式变量绑定到本次迭代的子环境,循环结束不外泄;
          // 循环体 execBlock 在其下再建一层,沿 parent 链可见。
          const ienv = this.childEnv(env);
          for (const [k, val] of binds) ienv.vars.set(k, deepCopy(val));
          try { yield* this.execBlock(s.body, ienv, ctx); }
          catch (e) { if (e instanceof BrkSig) break; if (e instanceof ContSig) continue; throw e; }
        }
        return;
      }
      case 'For': {
        const it = yield* this.evalExpr(s.iter, env);
        for (const item of this.iterate(it, s.iter.span)) {
          this.step();
          // v0.56(#23):循环变量每迭代为内层绑定(与 VM/compiler 的 pushScope 一致),
          // 外层同名变量不被改写,循环结束不泄漏末次迭代值。
          const ienv = this.childEnv(env);
          this.bindPattern(s.pat, item, ienv);
          try { yield* this.execBlock(s.body, ienv, ctx); }
          catch (e) { if (e instanceof BrkSig) break; if (e instanceof ContSig) continue; throw e; }
        }
        return;
      }
      case 'Loop': {
        for (;;) {
          this.step();
          try { yield* this.execBlock(s.body, env, ctx); }
          catch (e) { if (e instanceof BrkSig) break; if (e instanceof ContSig) continue; throw e; }
        }
        return;
      }
      case 'UnsafeBlock': {
        // v0.54:语义 = 普通块;tree/VM 的真实拒绝发生在 std.mem / Ptr 方法(M4016)。
        // 若块内没有指针操作,树引擎照常执行(与 VM 编译结果一致)
        yield* this.execBlock(s.body, env, ctx);
        return;
      }
      case 'AsmBlock': {
        // v0.74(ADR-006 §2):asm 块仅由 C 原生后端(ming cc)真实执行;tree 引擎诚实
        // 拒绝——消息与 VM(OP.ASM)逐字一致,M4016 unsafe 先例句式。exit 101。
        throw new Panic('M4017', '内联汇编仅由 C 原生后端(ming cc)执行;tree/VM 不伪装机器语义', s.span);
      }
      case 'SyncScopeBlock': {
        this.enterSyncScope();
        let unwinding = null;
        try {
          yield* this.execBlock(s.body, env, ctx);
        } catch (e) {
          unwinding = e;
          throw e;
        } finally {
          // finally 在 rethrow 抛出前执行;此时 drain 子任务(展开中吞错)
          if (unwinding) this.drainAllSyncScopes();
        }
        if (!unwinding) this.exitSyncScope(false, s.span);
        return;
      }
      case 'ExprStmt': yield* this.evalExpr(s.expr, env); return;
      case 'FnStmt': {
        // 本地函数注册到当前 env(v0.59 #44:execBlock 已提升登记,此处幂等兜底;
        // env 字段供 callLocalFn 构建同块兄弟可见的帧,支持递归/互递归)
        if (!env.localFns) env.localFns = new Map();
        env.localFns.set(s.decl.name, { name: s.decl.name, decl: s.decl, mod: env.mod, env });
        return;
      }
      default: throw new Error(`execStmt: ${s.nt}`);
    }
  }

  // 本地函数名解析:env.vars 找不到时查模块项与本地 fn
  // 本地 fn 注册到 env.localFns
  lookupVar(name, env) {
    let e = env;
    while (e) {
      if (e.vars.has(name)) return { kind: 'var', v: e.vars.get(name), owner: e };
      if (e.localFns?.has(name)) return { kind: 'localfn', sig: e.localFns.get(name) };
      e = e.parent;
    }
    return null;
  }

  // v0.87(§4.13.7):变量声明窄型查询——沿 lookupVar 同链口径:**最近绑定层胜出**。
  // 该层 vars 有名字但 tys 无登记(如无标注 let / 循环变量 / 形参)→ null(不归一);
  // 名字在本层不存在才继续向上。tys 只在带窄型标注的 let 处登记,遮蔽语义与 vars 一致。
  declaredNarrowTy(name, env) {
    let e = env;
    while (e) {
      if (e.vars.has(name)) return e.tys?.get(name) ?? null;
      e = e.parent;
    }
    return null;
  }

  *assignTo(target, op, val, env) {
    let finalVal = deepCopy(val); // 值语义:任何存储都先拷贝,消除别名
    if (op !== '=') {
      const cur = yield* this.evalExpr(target, env);
      finalVal = this.binopValues(op[0], cur, val, target.span);
    }
    switch (target.nt) {
      case 'Ident': {
        const found = this.lookupVar(target.name, env);
        if (!found || found.kind !== 'var') throw new Panic('M4001', `内部错误:赋值目标 ${target.name} 未找到`, target.span);
        // v0.87(§4.13.7):重赋值同为绑定边界——`a = 100`(上下文窄化的字面量)运行时
        // 带 i64 标签,不归一则后续窄型算术回到静默回绕。复合赋值结果沿左操作数窄 bits
        // (已归一)→ 此处重标为无操作;普通赋值 i64 标签值 → 重标为声明窄型。
        finalVal = normBindValue(finalVal, this.declaredNarrowTy(target.name, env), target.span);
        found.owner.vars.set(target.name, finalVal);
        return;
      }
      case 'Field': {
        const base = yield* this.evalExpr(target.base, env);
        if (base.t !== 'struct') throw new Panic('M4001', `内部错误:字段赋值目标不是结构体`, target.span);
        // v0.88(§4.13.7 四边界):字段写归一——按结构体值携带的字段规格(__spec,
        // ctor/绑定/传参归一时打标)重标;规格外字段不归一(与 ctor 口径一致)。
        const fspec = base.__spec ? base.__spec.fields?.[target.name] : null;
        if (fspec) finalVal = normBindValue(finalVal, fspec, target.span);
        base.fields.set(target.name, finalVal);
        return;
      }
      case 'Index': {
        const base = yield* this.evalExpr(target.base, env);
        const idx = yield* this.evalExpr(target.index, env);
        if (base.t === 'vec') {
          const i = Number(idx.v);
          if (!Number.isInteger(i) || i < 0 || i >= base.a.length) {
            throw new Panic('M4003', `索引越界:长度 ${base.a.length},访问 ${i}`, target.span);
          }
          // v0.88(§4.13.7 四边界):元素写归一——按 vec 值携带的元素规格(__elemTy)。
          const espec = base.__elemTy;
          if (espec) finalVal = normBindValue(finalVal, espec, target.span);
          base.a[i] = finalVal;
          return;
        }
        if (base.t === 'map') {
          // v0.89(§4.13.7):Map 值写归一——按 map 值携带的值规格(__valTy,声明归一/
          // 值标签驱动打标;与 vec __elemTy 同口径)。
          const vspec = base.__valTy;
          if (vspec) finalVal = normBindValue(finalVal, vspec, target.span);
          base.m.set(normKey(idx), finalVal);
          return;
        }
        throw new Panic('M4001', `内部错误:索引赋值目标类型错误`, target.span);
      }
      default:
        throw new Panic('M4001', `内部错误:无效赋值目标`, target.span);
    }
  }

  // v0.83:span 参数(默认 null 保持向后兼容——vm.js UN 快路径经 Interp 继承调用本方法,
  // 一元负号溢出时 tree 位置与 VM/wasm/cc 同源 e.span;消息文本逐字不变)。
  negSlow(v, span = null) {
    const r = 0n - BigInt(v.v);
    if (!fits(r, v.bits, v.signed)) {
      throw new Panic('M4002', '整数取负溢出:-' + v.v + ' 超出范围', span);
    }
    return V.int(r, v.bits, v.signed);
  }

  // ---------- 模式 ----------
  // v0.88(§4.13.7 四边界):spec = 该模式位置的声明规格树(PTuple 逐位置下推)。
  // PIdent 绑定值后把规格登记进 env.tys(叶沿用 v0.87;{el} 规格树同口径)——重赋值
  // assignTo Ident 按 declaredNarrowTy 归一。PWild/无标注位置不登记。
  bindPattern(pat, v, env, spec = null) {
    switch (pat.nt) {
      case 'PWild': return;
      case 'PIdent': {
        env.vars.set(pat.name, deepCopy(v)); // 值语义:绑定即拷贝
        if (spec) {
          if (!env.tys) env.tys = new Map();
          env.tys.set(pat.name, spec);
        } else if (v && v.t === 'int' && typeof v.bits === 'number' && v.bits < 64) {
          // v0.89(§4.13.7 M1a,推断型静默面——值标签驱动登记):无标注绑定且初值携带
          // 窄型运行时标签(后缀字面量/窄型算术结果/已归一来源)→ 按值标签登记 tys
          // (值标签即事实类型;checker 推断上下文与之一致)。重赋值归一
          // (assignTo Ident → declaredNarrowTy)由此不断档——`let mut (a,b) = (5u8,6u8);
          // a = 250; a + 10u8` 三腿 M4002(修复前重赋值回 i64 标签静默 260)。
          // 声明驱动优先:有标注(spec 非 null)用声明规格,本分支只补推断型。
          if (!env.tys) env.tys = new Map();
          env.tys.set(pat.name, { bits: v.bits, signed: !!v.signed });
        }
        return;
      }
      case 'PTuple': pat.pats.forEach((p, i) => this.bindPattern(p, v.a[i], env, spec?.ts?.[i] ?? null)); return;
      default: throw new Panic('M4001', '内部错误:无效的 let 模式');
    }
  }

  matchPattern(pat, v) {
    const binds = new Map();
    if (this.tryPattern(pat, v, binds)) return binds;
    return null;
  }

  tryPattern(pat, v, binds) {
    switch (pat.nt) {
      case 'PWild': return true;
      case 'PIdent': binds.set(pat.name, v); return true;
      case 'PLit': {
        const lit = pat.lit;
        if (lit.kind === 'int') {
          if (v.t !== 'int') return false;
          const lv = normInt(BigInt(lit.val) * (pat.neg ? -1n : 1n));
          return typeof v.v === typeof lv ? v.v === lv : BigInt(v.v) === BigInt(lv);
        }
        if (lit.kind === 'str') return v.t === 'str' && v.v === lit.val;
        return v.t === 'bool' && v.v === (lit.val === 'true');
      }
      case 'PEnum': return this.tryEnumPattern(pat, v, binds);
      case 'PTuple': {
        if (v.t !== 'tuple' || v.a.length !== pat.pats.length) return false;
        return pat.pats.every((p, i) => this.tryPattern(p, v.a[i], binds));
      }
      default: return false;
    }
  }

  tryEnumPattern(pat, v, binds) {
    // 内置 Option/Result
    if (v.t === 'enum' && v.def === 'builtin-opt') {
      if (pat.variant !== v.tag) return false;
      return pat.args.every((a, i) => this.tryPattern(a, v.vals[i], binds));
    }
    if (v.t !== 'enum') return false;
    // 名字核对:限定名必须一致;裸名(None 等)跳过核对
    if (pat.enumName !== null && pat.enumName !== v.def.name) return false;
    if (pat.variant !== v.tag) return false;
    if (pat.args.length !== v.vals.length) return false;
    return pat.args.every((a, i) => this.tryPattern(a, v.vals[i], binds));
  }

  // ---------- 迭代 ----------
  *iterate(it, span) {
    switch (it.t) {
      case 'vec': yield* it.a; return;
      case 'tuple': yield* it.a; return;
      case 'str': for (const ch of it.v) yield V.str(ch); return;
      case 'range': {
        if (typeof it.lo.v === 'number' && typeof it.hi.v === 'number') {
          for (let i = it.lo.v; i < it.hi.v; i++) {
            this.step();
            yield V.int(i, it.lo.bits, it.lo.signed);
          }
        } else {
          for (let i = BigInt(it.lo.v); i < BigInt(it.hi.v); i += 1n) {
            this.step();
            yield V.int(i, it.lo.bits, it.lo.signed);
          }
        }
        return;
      }
      case 'map': {
        for (const [k, v] of it.m) {
          yield V.tuple([keyValue(k, it.__keyTy ?? null), v]);
        }
        return;
      }
      default:
        throw new Panic('M3026', `${it.t} 不可迭代`, span);
    }
  }

  // ---------- 表达式 ----------
  *evalExpr(e, env) {
    this.step();
    switch (e.nt) {
      case 'IntLit': return V.int(e.v, e.bits, e.signed);
      case 'FloatLit': return V.float(e.v, e.bits);
      case 'BoolLit': return V.bool(e.v);
      case 'StrLit': {
        if (e.parts.length === 1 && 'lit' in e.parts[0]) return V.str(e.parts[0].lit);
        let s = '';
        for (const p of e.parts) {
          if ('lit' in p) s += p.lit;
          else {
            const v = yield* this.evalExpr(p.expr, env);
            s += displayStr(v);
          }
        }
        return V.str(s);
      }
      case 'Ident': {
        const found = this.lookupVar(e.name, env);
        if (found?.kind === 'var') return found.v;
        if (found?.kind === 'localfn') return { t: 'localfn', sig: found.sig };
        // prelude 变体 None
        if (e.name === 'None') return V.enumv('builtin-opt', 'None', []);
        if (e.name === 'std') return { t: 'stdmod', name: 'std' };
        // 模块项:常量 / 函数值
        const entry = env.mod.items.get(e.name);
        if (entry?.kind === 'const') {
          if (entry.cvalue === undefined) {
            entry.cvalue = yield* this.evalExpr(entry.decl.init, { vars: new Map(), parent: null, mod: env.mod });
          }
          return entry.cvalue;
        }
        if (entry?.kind === 'fn') return V.fnref(env.mod, entry);
        throw new Panic('M4001', `内部错误:名字 ${e.name} 未在运行时解析`, e.span);
      }
      case 'Field': return yield* this.evalField(e, env);
      case 'Call': return yield* this.evalCall(e, env);
      case 'Index': {
        const base = yield* this.evalExpr(e.base, env);
        const idx = yield* this.evalExpr(e.index, env);
        if (base.t === 'vec') {
          const i = Number(idx.v);
          if (!Number.isInteger(i) || i < 0 || i >= base.a.length) {
            throw new Panic('M4003', `索引越界:长度 ${base.a.length},访问 ${i}(用 .get(i) 返回 Option)`, e.span);
          }
          return base.a[i];
        }
        if (base.t === 'map') {
          const k = normKey(idx);
          if (!base.m.has(k)) {
            throw new Panic('M4007', `map 中不存在键 ${debugStr(idx)}(用 .get(k) 返回 Option)`, e.span);
          }
          return base.m.get(k);
        }
        throw new Panic('M4001', `内部错误:索引目标类型错误`, e.span);
      }
      case 'Await': {
        // v1.20.0(plan §16.1.1 / ADR-029 §2.2,R1 运行时擦除):await 在运行期是**恒等**——
        // 求值操作数并原样得到其值。async fn 的调用点已急切求值(§3.2),future 在 v1
        // 恒为"已就绪结果的句柄",没有挂起面需要驱动/恢复(挂起点集合是静态契约,
        // 由 checker.collectSuspendPoints 导出,不靠运行期让出)。
        // v1.26.0(ADR-033 §2 S1 对齐):宿主挂起/拒绝的 span 与 VM 同源 = **await 表达式**
        // 的位置。VM 在 OP.AWAIT 处把 `h.span` 覆盖成该指令的 span(compiler 以 Await 节点
        // 发射),pauseReason.span 也取它;tree 侧必须在求值操作数时把同一个 span 暴露出来,
        // 否则两腿的 reason/M4022/M4024 位置会差一个"调用点 vs await"的列差(A5/S2b 的
        // "同位置"判据)。save/restore 支持嵌套 await(await f(await g()))。
        const prevAwait = this.awaitSpan;
        const awSpan = e.span ?? prevAwait;
        this.awaitSpan = awSpan;
        let av;
        try {
          av = yield* this.evalExpr(e.expr, env);
        } finally {
          this.awaitSpan = prevAwait;
        }
        // 非宿主句柄 = v1.20 的恒等语义(用户 async fn 的 future 在 v1 恒为已就绪载荷值)
        if (!av || av.t !== 'hostfuture') return av;
        // 与 VM 的 OP.AWAIT 逐字同口径:h.span 覆盖成 **await 表达式**的位置
        // (M4002/M4022/M4024 的报错位置 = await,不是调用点 —— A5/S2b 的"同位置"判据)。
        if (e.span) av.span = e.span;
        if (av.state === 'error') {
          // 宿主 Promise reject → 引擎按统一模板发 M4022(消息单一来源);句柄被消费。
          this.hostPendings.delete(av.reqId);
          throw new Panic('M4022', hostRejectMessage(av.name, av.error), av.span ?? awSpan);
        }
        if (av.state === 'value') {
          // 已 settled(驱动 race 赢家只标记不注入)→ 不挂起、直取;值被消费 → 出表。
          this.hostPendings.delete(av.reqId);
          if (av.valueIsMing) return av.value;
          const norm = this.hostReadyValue(av.value, av.name, av.span, { kind: av.kind, spec: av.spec });
          av.value = norm;
          av.valueIsMing = true;
          return norm;
        }
        // pending → **挂起点**(ADR-033 §5.1 B-a 的判定点;计数仍只由 callMethod 维护)。
        if (this.dispatchDepth > 0) {
          // 方法派发 / 其内 HOF 回调里的 await = 嵌套 driver 禁区。
          // 句柄出表 = VM 的 unwindTo 整表回滚(保 MING_GEN_HOST_COUNT 与 VM 一致)。
          this.hostPendings.delete(av.reqId);
          throw new Panic('M4024', M4024_MSG, av.span ?? awSpan);
        }
        // R8 / H2:累计挂起次数上限(活锁护栏),与 VM 的 OP.AWAIT 逐字同序同文 ——
        // 在 yield **之前**判;panic 路径**不回滚**本计数(累计量;VM unwindTo 亦不复位)。
        if (++this.hostSuspendCount > this.maxHostSuspends) {
          this.hostPendings.delete(av.reqId);
          throw new Panic('M4020', M4020_MSG(this.maxHostSuspends), av.span ?? awSpan);
        }
        // S1:yield 出来的对象**就是** VM 的 pauseReason(同字段名 / 同 kind / 同 stack 形状),
        // 驱动(bin/ming.js 的 driveHostLoop)零改动地按它分流。stack 复用 Interp.callStack。
        // S2:恢复值由 resumeWith 归一成 Ming 值后注入;此处**不得**再做任何编组/拷贝。
        return yield {
          kind: 'host-await', fn: av.name, reqId: av.reqId, args: av.args,
          span: av.span ?? awSpan, stack: this.callStack.slice(),
        };
      }
      case 'Unary': {
        const v = yield* this.evalExpr(e.expr, env);
        if (e.op === '!') return V.bool(!v.v);
        if (v.t === 'int') {
          if (typeof v.v === 'number') {
            const r = -v.v;
            // v0.83(#72):signed 窄型取负越界必须 panic——此前 number 路径只查
            // SafeInteger,-2147483648(i32::MIN)取负得 2147483648(越界)静默返回,
            // 与 VM/wasm 的 M4002 双引擎分歧;u64 取负无溢出概念(0-x 位型)不走此门。
            if (!Number.isSafeInteger(r) || (v.signed && !fits(r, v.bits, true))) return this.negSlow(v, e.span);
            return V.int(r, v.bits, v.signed);
          }
          return this.negSlow(v, e.span);
        }
        return V.float(-v.v, v.bits);
      }
      case 'Binary': {
        if (e.op === '&&') {
          const l = yield* this.evalExpr(e.l, env);
          if (!l.v) return V.bool(false);
          return V.bool((yield* this.evalExpr(e.r, env)).v);
        }
        if (e.op === '||') {
          const l = yield* this.evalExpr(e.l, env);
          if (l.v) return V.bool(true);
          return V.bool((yield* this.evalExpr(e.r, env)).v);
        }
        const l = yield* this.evalExpr(e.l, env);
        const r = yield* this.evalExpr(e.r, env);
        return this.binopValues(e.op, l, r, e.span);
      }
      case 'Range': {
        const lo = yield* this.evalExpr(e.lo, env);
        const hi = yield* this.evalExpr(e.hi, env);
        return V.range(lo, hi);
      }
      case 'As': {
        const v = yield* this.evalExpr(e.expr, env);
        return this.castValue(v, e.type, e.span); // v0.33 修复:字段名是 type(与解析器/VM 一致);asType 恒为 undefined,树引擎一切 as 必崩
      }
      case 'PostQ': {
        const v = yield* this.evalExpr(e.expr, env);
        if (v.t === 'enum') {
          if (v.def === 'builtin-opt' && v.tag === 'None') {
            const rv = V.enumv('builtin-opt', 'None', []);
            yield* this.checkEnsures(env, rv, e.span);
            throw new RetSig(rv);
          }
          if (v.def === 'builtin-res' && v.tag === 'Err') {
            const rv = V.enumv('builtin-res', 'Err', v.vals);
            yield* this.checkEnsures(env, rv, e.span);
            throw new RetSig(rv);
          }
          return v.vals[0];
        }
        throw new Panic('M4001', '内部错误:"?" 目标不是 Option/Result', e.span);
      }
      case 'If': {
        const c = yield* this.evalExpr(e.cond, env);
        if (c.v) return yield* this.execBlock(e.then, env, {});
        if (e.els) {
          return e.els.nt === 'If' ? yield* this.evalExpr(e.els, env) : yield* this.execBlock(e.els, env, {});
        }
        return UNIT;
      }
      case 'Match': {
        const v = yield* this.evalExpr(e.scrutinee, env);
        for (const arm of e.arms) {
          const binds = this.matchPattern(arm.pat, v);
          if (!binds) continue;
          if (arm.guard) {
            const genv = { vars: binds, parent: env, mod: env.mod };
            if (!(yield* this.evalExpr(arm.guard, genv)).v) continue;
          }
          // 值语义:分支绑定是 scrutinee 子值的拷贝
          const avars = new Map();
          for (const [k, val] of binds) avars.set(k, deepCopy(val));
          const aenv = { vars: avars, parent: env, mod: env.mod };
          return yield* this.evalExpr(arm.expr, aenv);
        }
        throw new Panic('M4001', '内部错误:match 无分支命中(检查器应已拦截)', e.span);
      }
      case 'VecLit': {
        this.chargeAllocBytes(e.elems.length, e.span);
        // v1.26.0(ADR-033 §6):箭头 → 显式 for(元素左到右、每个恰一次、deepCopy 位置不变)
        const items = [];
        for (const x of e.elems) items.push(deepCopy(yield* this.evalExpr(x, env)));
        // v0.89(§4.13.7 M1b):推断容器值标签驱动打标——元素统一窄标签 → __elemTy
        // (push/元素写归一生效;有标注 let 随后按声明规格归一,幂等)。
        const vspec = uniformNarrowSpec(items);
        return vspec ? { t: 'vec', a: items, __elemTy: vspec } : V.vec(items);
      }
      case 'MapLit': {
        this.chargeAllocBytes(e.entries.length, e.span);
        const m = new Map();
        const vals = [];
        const keys = [];
        for (const en of e.entries) {
          const k = yield* this.evalExpr(en.k, env);
          const v = deepCopy(yield* this.evalExpr(en.v, env));
          vals.push(v);
          keys.push(k);
          m.set(normKey(k), v);
        }
        // v0.89(§4.13.7 M1b):推断 Map 值标签驱动打标——值统一窄标签 → __valTy
        // (set/下标写归一生效;键位不参与——键存储为原语)。
        // R2(v1.27.2):键全为同一标量类型 → __keyTy(整键显示为整型,浮点键保持浮点)。
        const vspec = uniformNarrowSpec(vals);
        const kty = uniformKeyTag(keys);
        if (vspec || kty) {
          const o = { t: 'map', m };
          if (vspec) o.__valTy = vspec;
          if (kty) o.__keyTy = kty;
          return o;
        }
        return V.map(m);
      }
      case 'TupleLit': {
        // v1.26.0(ADR-033 §6):箭头 → 显式 for(同上:顺序/次数/deepCopy 位置不变)
        if (e.elems.length === 0) return UNIT;
        const telems = [];
        for (const x of e.elems) telems.push(deepCopy(yield* this.evalExpr(x, env)));
        return V.tuple(telems);
      }
      case 'StructLit': return yield* this.evalStructLit(e, env);
      case 'Lambda': {
        // 值语义:创建闭包时快照可见环境,捕获后与外部脱钩
        // ADR-011 P1(#82):快照改为自由变量过滤化(captureEnvFor)——只拷 body 按
        // 名可达的绑定,未引用绑定不进闭包;"创建时快照"时点语义不变(与 VM 捕获计划
        // 同一时刻、同一脱钩语义,§2.3)。
        // v0.88(§4.13.7):checker 统一后的形参类型随闭包携带(callClosure 据此构规格;
        // 深拷贝闭包分支同步保留)。
        // v0.89(§4.13.7):checker 统一后的返回类型随闭包携带(callClosure 返回归一
        // 优先级链第二位;深拷贝闭包分支同步保留)。
        return V.closure(e.params, e.body, captureEnvFor(e.body, e.params, env), e.fnTypeHint ?? null, e.narrowParamTypes ?? null, e.narrowRetSpec ?? null);
      }
      case 'BlockExpr': return yield* this.execBlock(e.block, env, {});
      case 'LoopExpr': {
        for (;;) {
          this.step();
          try { yield* this.execBlock(e.body, env, {}); }
          catch (ex) { if (ex instanceof BrkSig) return UNIT; if (ex instanceof ContSig) continue; throw ex; }
        }
      }
      default:
        throw new Panic('M4001', `内部错误:未知表达式 ${e.nt}`, e.span);
    }
  }

  *evalField(e, env) {
    // 类型级:Option.Some / Result.Ok / 用户枚举变体 / 模块函数
    if (e.base.nt === 'Ident') {
      const n = e.base.name;
      const found = this.lookupVar(n, env);
      if (!found) {
        if (n === 'Option') return { t: 'ctor', enumName: 'Option', variant: e.name };
        if (n === 'Result') return { t: 'ctor', enumName: 'Result', variant: e.name };
        if (n === 'std') return { t: 'stdmod', name: e.name };
        if (env.mod.imports.has(n)) {
          const imp = env.mod.imports.get(n);
          if (imp.std) return { t: 'stdfn', mod: imp.std, name: e.name };
          const entry2 = imp.local.items.get(e.name);
          if (entry2?.kind === 'fn') return V.fnref(imp.local, entry2);
          if (entry2?.kind === 'enum') {
            const vv = entry2.decl.variants.find(x => x.name === e.name);
            if (vv && vv.types.length === 0) return V.enumv(entry2.decl, e.name, []);
            return { t: 'ctor', def: entry2.decl, variant: e.name };
          }
        }
        if (PRIM_TYPES[n]) return { t: 'typeobj', prim: n };
      }
      // 当前模块的枚举变体
      if (!found) {
        const entry = env.mod.items.get(n);
        if (entry?.kind === 'enum') {
          const vv = entry.decl.variants.find(x => x.name === e.name);
          if (vv && vv.types.length === 0) return V.enumv(entry.decl, e.name, []);
          return { t: 'ctor', def: entry.decl, variant: e.name };
        }
      }
    }
    const base = yield* this.evalExpr(e.base, env);
    if (base.t === 'struct' && base.fields.has(e.name)) {
      return base.fields.get(e.name);
    }
    // 方法调用的接收者:交回给 Call 处理(检查器已验证方法存在)
    return { t: 'methrecv', base, name: e.name };
  }

  *evalStructLit(e, env) {
    // 解析结构体定义
    let def = null;
    if (e.path.length === 1) {
      const entry = env.mod.items.get(e.path[0]);
      def = entry?.decl ?? null;
    } else {
      const imp = env.mod.imports.get(e.path[0]);
      if (imp?.local) {
        const entry = imp.local.items.get(e.path[1]);
        def = entry?.decl ?? null;
      }
    }
    if (!def) throw new Panic('M4001', `内部错误:结构体 ${e.path.join('.')} 未找到`, e.span);
    const fields = new Map();
    for (const f of e.fields) {
      fields.set(f.name, deepCopy(yield* this.evalExpr(f.value, env)));
    }
    if (def.invariants && def.invariants.length) {
      const invEnv = { vars: new Map(fields), parent: env, mod: env.mod };
      for (const inv of def.invariants) {
        const rv = yield* this.evalExpr(inv.expr, invEnv);
        if (!(rv.t === 'bool' && rv.v)) {
          throw new Panic('M4015', '契约违反: invariant (实际: false)', inv.span ?? e.span);
        }
      }
    }
    // v0.88(§4.13.7 四边界):ctor 归一——按结构体声明字段规格树重标字段值并给值打
    // __spec(后续字段写/嵌套归一的依据;invariant 检查沿用归一前值,与改动前口径一致
    // ——比较/相等不受标签影响)。无窄型字段 → spec null → 原样返回。
    const sv = V.struct(def, fields);
    const spec = declaredSpecOfStructDef(def);
    return spec ? normBindValue(sv, spec, e.span) : sv;
  }

  *evalCall(e, env) {
    // v1.26.0(ADR-033 §6):本方法内 8 处「实参 map + 箭头」形态全部改写为显式 for 循环 ——
    // `yield*` 写不进箭头回调体。语义逐条不变:实参**左到右逐个**求值、每个**恰好一次**、
    // `deepCopy` 的位置不变(求值后立刻拷贝,与改前同一时刻)。
    // (注:静态清单扫描器是**词法**的,注释里不要写 `this.<方法>(` 形态,否则会被计为调用点。)
    const callee = e.callee;
    if (callee.nt === 'Ident') {
      const name = callee.name;
      const found = this.lookupVar(name, env);
      if (found?.kind === 'var') {
        const f = found.v;
        const args = [];
        for (const a of e.args) args.push(deepCopy(yield* this.evalExpr(a, env)));
        // v0.59(#44):localfn 形态(本地函数作值 let g = twice; g(3))加入可调用集
        if (f.t === 'closure' || f.t === 'fnref' || f.t === 'localfn') return yield* this.callClosure(f, args, e.span);
        // v0.90(引擎一致性第三波):枚举构造器值作可调用(let c = E.A; c(250))——
        // checker 按 ctor 类型合法化(callCtor 位数检查),VM 经 callValue 'ctor' 正常
        // 构造;tree 曾漏分发误报 M4001 "不是函数"(双引擎分歧)。与 VM callValue 同构。
        if (f.t === 'ctor') return this.constructVariant(f, args, e.span);
        throw new Panic('M4001', `${name} 不是函数`, e.span);
      }
      if (found?.kind === 'localfn') {
        const args = [];
        for (const a of e.args) args.push(deepCopy(yield* this.evalExpr(a, env)));
        return yield* this.callLocalFn(found.sig, args, e);
      }
      // 模块项(本模块)。v1.22:宿主端口的**裸名形态**在此派发 —— 位置与 VM 同序
      // (compileCall 的第一句就是 resolveHostPortEntry,先于 prelude 变体分支与普通 fn
      // 调用)。走到这里已排除本地名遮蔽(上面两个分支:变量/形参优先),与 VM 编译器的
      // `!resolveLocalName` 判据同口径;此处复用手上这个 entry,不再重复查表。
      const entry = env.mod.items.get(name);
      if (entry?.kind === 'fn' && entry.host === true) return yield* this.callHostPortTree(entry, e, env);
      // prelude 变体构造
      if (name === 'Some') {
        const someArgs = [];
        for (const a of e.args) someArgs.push(deepCopy(yield* this.evalExpr(a, env)));
        return V.enumv('builtin-opt', 'Some', someArgs);
      }
      if (name === 'Ok' || name === 'Err') {
        const resArgs = [];
        for (const a of e.args) resArgs.push(deepCopy(yield* this.evalExpr(a, env)));
        return V.enumv('builtin-res', name, resArgs);
      }
      // 模块级函数
      if (entry?.kind === 'fn') {
        const args = [];
        for (const a of e.args) args.push(deepCopy(yield* this.evalExpr(a, env)));
        return yield* this.callUser(env.mod, entry, env, args, e.span);
      }
      if (BUILTIN_IMPLS[name]) {
        const args = [];
        for (const a of e.args) args.push(deepCopy(yield* this.evalExpr(a, env)));
        return BUILTIN_IMPLS[name](this, args, e.span);
      }
      throw new Panic('M4001', `内部错误:调用目标 ${name} 未解析`, e.span);
    }
    if (callee.nt === 'Field') {
      // v1.22:宿主端口的**导入模块成员形态**(`mod.port(...)`)——与 VM 编译器
      // resolveHostPortEntry 第二支同口径(基名未被本地名遮蔽 + imports.local 里 host=true)。
      // 判据放在求值 callee 之前(VM 在编译期就分派;求值成 fnref 后会落到合成桩)。
      const hport = this.importedHostPortEntry(callee, env);
      if (hport) return yield* this.callHostPortTree(hport, e, env);
      const f = yield* this.evalExpr(callee, env);
      const args = [];
      for (const a of e.args) args.push(deepCopy(yield* this.evalExpr(a, env)));
      if (f.t === 'ctor') return this.constructVariant(f, args, e.span);
      if (f.t === 'stdmod') return this.callStd(f.name, callee.name, args, e.span);
      if (f.t === 'stdfn') return this.callStd(f.mod, f.name, args, e.span);
      if (f.t === 'closure' || f.t === 'fnref') return yield* this.callClosure(f, args, e.span);
      if (f.t === 'localfn') return yield* this.callLocalFn(f.sig, args, e);
      if (f.t === 'typeobj') return this.typeLevelValue(f.prim, callee.name, e.span);
      if (f.t === 'methrecv') {
        // 嵌套路径:std.math.pi() / geom.Shape.Circle(r)
        if (f.base.t === 'stdmod') return this.callStd(f.base.name, f.name, args, e.span);
        if (f.base.t === 'ctor' && f.base.variant === f.base.def?.name) {
          return this.constructVariant({ def: f.base.def, variant: f.name }, args, e.span);
        }
        return yield* this.callMethod(f.base, f.name, args, callee, e, env);
      }
      // 方法调用
      return yield* this.callMethod(f, callee.name, args, callee, e, env);
    }
    // 其他:先求值再调用
    const f = yield* this.evalExpr(callee, env);
    const args = [];
    for (const a of e.args) args.push(deepCopy(yield* this.evalExpr(a, env)));
    if (f.t === 'closure' || f.t === 'fnref' || f.t === 'localfn') return yield* this.callClosure(f, args, e.span);
    // v0.90(引擎一致性第三波):ctor 值经表达式形态到达(如 ctor 存入 Vec 后 v[0](250))
    // ——VM callValue 'ctor' 同构;非可调目标维持既有 M4001 消息(与 VM default 逐字一致)。
    if (f.t === 'ctor') return this.constructVariant(f, args, e.span);
    throw new Panic('M4001', '内部错误:调用目标不是函数', e.span);
  }

  *callLocalFn(sig, args, e) {
    const decl = sig.decl;
    const vars = new Map();
    // v0.87(§4.13.7)/v0.88(规格树):本地函数传参/返回归一(与模块函数 callUser 同
    // 口径;声明类型取 AST 标注——本地函数 sig 无 checker 化 sig.params,decl.params
    // 带 type AST;规格树覆盖 Vec[窄]/元组标注形态)。
    const pspecs = decl.params.map((p) => declaredSpecOfTyAst(p.type));
    decl.params.forEach((p, i) => {
      let a = deepCopy(args[i]);
      if (pspecs[i]) a = normBindValue(a, pspecs[i], e.span);
      vars.set(p.name, a);
    });
    const retSpec = declaredSpecOfTyAst(decl.ret);
    // v0.59(#44):帧 = 形参 + 同块兄弟本地 fn(含自身——递归/互递归经声明 env 的
    // localFns 表解析);parent 恒为 null:不捕获外层局部变量(与 checker 隔离体作用域、
    // VM 独立子函数帧同口径)。
    const sibFns = sig.env?.localFns;
    const fenv = { vars, parent: null, mod: sig.mod, localFns: sibFns ?? new Map([[sig.name, sig]]) };
    this.depth++;
    if (this.depth > 250) { this.depth--; throw new Panic('M4005', `调用栈过深(>250 层递归);如需更深递归请改写为循环`, e.span); }
    // v1.20.0(plan §16.1.3,R2):本地 async fn 与模块函数同口径计数(块级 async fn 也是
    // 真正的 async 帧;VM 腿在本地方记录上携带 fn.async,见 compiler.compileLocalFn)。
    const asyncFrame = decl.async === true;
    if (asyncFrame) {
      this.asyncFrames++;
      if (this.asyncFrames > ASYNC_FRAME_LIMIT) {
        this.asyncFrames--;
        this.depth--;
        throw new Panic('M4018', M4018_MSG, e.span);
      }
    }
    this.callStack.push({ name: decl.name, span: e.span });
    // v0.59(#44):契约按模块函数(callUser)同口径——ensures 覆盖所有返回出口
    // (ensuresStack),合约名字解析基于形参帧(contractEnvStack)。
    this.ensuresStack.push(decl.ensures ?? null);
    this.contractEnvStack.push(fenv);
    // ADR-021(P1 6.2):本地函数帧授权集入栈/出栈——与 callUser 同口径(本地 fn 声明
    // 效果与模块函数同语法;未声明 fs 的帧透明继承)。
    const fsAuth = fsFrameAuth({ decl });
    if (fsAuth !== undefined) { this.fsAuthSaved.push(this.fsAuth); this.fsAuth = fsAuth; }
    // ADR-022(P1 6.2 batch 3):net/exec 域同机制同口径(平行授权栈,互不影响)。
    const netAuth = netFrameAuth({ decl });
    if (netAuth !== undefined) { this.netAuthSaved.push(this.netAuth); this.netAuth = netAuth; }
    const execAuth = execFrameAuth({ decl });
    if (execAuth !== undefined) { this.execAuthSaved.push(this.execAuth); this.execAuth = execAuth; }
    try {
      this.step();
      if (decl.requires) {
        const rv = yield* this.evalExpr(decl.requires.expr, fenv);
        if (!(rv.t === 'bool' && rv.v)) {
          throw new Panic('M4015', decl.requires.msg ? `契约违反: ${decl.requires.msg} (实际: false)` : '契约违反: requires (实际: false)', decl.requires.span ?? e.span);
        }
      }
      const v = yield* this.execBlock(decl.body, fenv, { fnRet: null, bodyBlock: true });
      this.depth--; if (asyncFrame) this.asyncFrames--; // v1.20.0(R2):退出路径① 正常返回
      this.callStack.pop();
      this.ensuresStack.pop();
      this.contractEnvStack.pop();
      if (fsAuth !== undefined) this.fsAuth = this.fsAuthSaved.pop();
      if (netAuth !== undefined) this.netAuth = this.netAuthSaved.pop();
      if (execAuth !== undefined) this.execAuth = this.execAuthSaved.pop();
      // v0.87(§4.13.7):本地函数返回边界归一(decl.ret AST 标注;两个返回出口同口径)
      return normBindValue(v ?? UNIT, retSpec, e.span);
    } catch (ex) {
      // Panic 调用链在弹帧前填充(与 callUser/callCompiled 同序:最老在前)
      if (ex instanceof Panic && !ex.stack.length) {
        ex.stack = this.callStack.slice();
      }
      // v1.20.0(R2):退出路径② RetSig 早退 / ③ panic 展开(与 callUser 同款配对)
      this.depth--; if (asyncFrame) this.asyncFrames--;
      this.callStack.pop();
      this.ensuresStack.pop();
      this.contractEnvStack.pop();
      if (fsAuth !== undefined) this.fsAuth = this.fsAuthSaved.pop();
      if (netAuth !== undefined) this.netAuth = this.netAuthSaved.pop();
      if (execAuth !== undefined) this.execAuth = this.execAuthSaved.pop();
      if (ex instanceof RetSig) return normBindValue(ex.value, retSpec, e.span);
      // v0.81 纵深防御:BrkSig/ContSig 不得穿透本地函数调用帧(见 brkContGuard 注)
      this.brkContGuard(ex, e.span);
      throw ex;
    }
  }

  constructVariant(ctor, args, span) {
    if (ctor.def === 'builtin-opt' || ctor.enumName === 'Option') {
      if (ctor.variant === 'Some') return V.enumv('builtin-opt', 'Some', args);
      return V.enumv('builtin-opt', 'None', []);
    }
    if (ctor.def === 'builtin-res' || ctor.enumName === 'Result') {
      return V.enumv('builtin-res', ctor.variant, args);
    }
    const def = ctor.def;
    // v0.89(§4.13.7):enum payload 构造位归一——按声明变体类型逐位重标(优先 checker
    // 解析后的 rtypes,缺省回退 AST types;泛型 payload(rtype 含 param)规格 null 不归一)。
    // match 绑定/字段读沿 vals 取值即带窄标签;VM 对称位 = MAKEENUM 的 normSpecs。
    const variant = def?.variants?.find((x) => x.name === ctor.variant);
    if (variant) {
      const ts = variant.rtypes ?? variant.types;
      if (Array.isArray(ts)) {
        const specs = ts.map((t) => declaredSpecOfTy(t) ?? declaredSpecOfTyAst(t));
        if (specs.some(Boolean)) args = args.map((a, i) => (specs[i] ? normBindValue(a, specs[i], span) : a));
      }
    }
    return V.enumv(def, ctor.variant, args);
  }

  typeLevelValue(prim, name, span) {
    if (prim.startsWith('i') || prim.startsWith('u')) {
      if (name === 'max_value') {
        const t = PRIM_TYPES[prim];
        return V.int(t.signed ? (1n << BigInt(t.bits - 1)) - 1n : (1n << BigInt(t.bits)) - 1n, t.bits, t.signed);
      }
      if (name === 'min_value') {
        const t = PRIM_TYPES[prim];
        return V.int(t.signed ? -(1n << BigInt(t.bits - 1)) : 0n, t.bits, t.signed);
      }
    } else {
      if (name === 'infinity') return V.float(Infinity, prim === 'f32' ? 32 : 64);
      if (name === 'neg_infinity') return V.float(-Infinity, prim === 'f32' ? 32 : 64);
      if (name === 'nan') return V.float(NaN, prim === 'f32' ? 32 : 64);
    }
    throw new Panic('M4001', `内部错误:类型级函数 ${prim}.${name}`, span);
  }

  // M3054[fs-path-denied] 具名 panic(exit 101,与 M4016/M4017 同族:违反自身声明的
  // 效果边界)。诊断对象含:请求路径、活跃授权模式集、当前 fn 名(ADR-021 §4)。
  // 仅在活跃帧链存在参数化 fs 时可达(fsAuth !== null 由 callStd 短路保证)。
  fsGate(fnName, args, span) {
    const idxs = FS_PATH_ARGS[fnName] ?? [0]; // 未知 fs 内建按首参路径防御(fail-closed)
    const denied = [];
    for (const i of idxs) {
      const p = args[i]?.v;
      if (typeof p !== 'string') continue; // 防御:路径位非字符串不检(不可能形态)
      if (!this.fsAuth.some((pat) => fsPatternMatch(pat, p))) denied.push(p);
    }
    if (denied.length === 0) return;
    const curFn = this.callStack[this.callStack.length - 1]?.name ?? '<unknown>';
    const pats = this.fsAuth.map((p) => `fs("${p}")`).join(', ');
    throw new Panic('M3054',
      `fs 路径未授权: 函数 ${curFn} 请求 "${denied.join('", "')}",活跃授权集 [${pats}];提示:在 with fs(...) 声明中加入覆盖该路径的模式(精确 "f.ext"/目录前缀 "dir/"/显式通配 "dir/**"/直接子项 "dir/*")`,
      span ?? null);
  }

  // M3056[net-host-denied] 具名 panic(exit 101,与 M3054 同族:违反自身声明的效果
  // 边界)。ADR-022 §2 batch 3:仅三 http 入口有出站 URL 语义(NET_URL_ARGS;serve 是
  // 本地回环监听,无出站 URL,不在本门;switch 穷举无未知 net 内建)。**初始门在连接前**——
  // 本方法 panic 时 httpOpts 的 worker 尚未创建,绝不发起真实网络请求;参数化 net 的
  // 3xx 重定向由 worker 手动跟随,在**下一跳连接前**逐跳复核(§150/plan §29),重定向
  // 拒绝时首跳已发出(span=调用点,复用本方法生成逐字 M3056)。host 提取 =
  // 字符串切片(urlHostOf);解析失败 fail-closed 同码(authority 含 userinfo "@" → null)。
  // host 匹配 = 授权集内比较,大小写不敏感(与 WHATWG URL hostname 小写规范化、
  // worker authDenyUrl 同口径;消息仍展示声明文本与 URL 原文;不做通配/子域)。仅在活跃
  // 帧链存在参数化 net 时可达(netAuth !== null 由 callStd 短路保证)。
  // v1.12.0(ADR-023 §3,batch 4):host 检查后追加 scheme 检查——活跃授权数组带非枚举
  // schemes 属性(netSchemesOf 非 null)时,请求 URL 的 scheme 段("://"之前,大小写不敏感)
  // ∈ scheme 授权集,否则同码 M3056 panic(初始门仍在连接前);无 schemes 属性 = 未声明
  // scheme 键 = 任意 scheme 放行(裁决口径,既有程序零破坏锚——M3056 三既有消息形态
  // 逐字节不变)。scheme 活跃时 host 拒绝/scheme 拒绝两条消息均追加 scheme 信息段
  // `,请求 scheme "<s>",活跃 scheme 授权集 [net(scheme = "..."), ...]`(任务模板);
  // URL 解析失败变体不变(scheme 段无可提取,fail-closed 在 host 位先行具名)。
  netGate(fnName, args, span) {
    const idx = NET_URL_ARGS[fnName];
    if (idx === undefined) return; // net.serve 等:无出站 URL 语义
    const u = args[idx]?.v;
    if (typeof u !== 'string') return; // 防御:URL 位非字符串不检(类型层不可能形态)
    const curFn = this.callStack[this.callStack.length - 1]?.name ?? '<unknown>';
    const pats = this.netAuth.map((h) => `net(host = "${h}")`).join(', ');
    const schemes = netSchemesOf(this.netAuth); // null = 未声明 scheme 键 = 任意 scheme(零破坏锚)
    const spats = schemes === null ? '' : schemes.map((s) => `net(scheme = "${s}")`).join(', ');
    const h = urlHostOf(u);
    if (h === null) {
      throw new Panic('M3056',
        `net host 解析失败: 函数 ${curFn} 请求 URL "${u}"(fail-closed),活跃授权集 [${pats}];提示:URL 须形如 scheme://host/...,在 with net(host = "...") 声明中加入该 host`,
        span ?? null);
    }
    const hL = h.toLowerCase();
    if (!this.netAuth.some((x) => String(x).toLowerCase() === hL)) {
      const schemeSeg = schemes === null ? '' : `,请求 scheme "${urlSchemeOf(u)}",活跃 scheme 授权集 [${spats}]`;
      throw new Panic('M3056',
        `net host 未授权: 函数 ${curFn} 请求 host "${h}"(URL "${u}"),活跃授权集 [${pats}]${schemeSeg};提示:在 with net(host = "...") 声明中加入该 host`,
        span ?? null);
    }
    if (schemes !== null) {
      const s = urlSchemeOf(u);
      const sL = s === null ? null : s.toLowerCase();
      if (sL === null || !schemes.some((x) => String(x).toLowerCase() === sL)) {
        throw new Panic('M3056',
          `net scheme 未授权: 函数 ${curFn} 请求 URL "${u}",活跃授权集 [${pats}],请求 scheme "${s}",活跃 scheme 授权集 [${spats}];提示:在 with net(scheme = "...") 声明中加入该 scheme(不声明 scheme 键 = 任意 scheme 授权)`,
          span ?? null);
      }
    }
  }

  // M3057[exec-cmd-denied] 具名 panic(exit 101,M3054/M3056 同族)。ADR-022 §2
  // batch 3:强制点 = proc.exec 的 callStd 分派入口——spawn/spawn_all 的子任务
  // worker 内同样经本点(子任务 VMInterp 根帧 = 被孵化函数自己的声明集,worker 启动
  // 走 interp.callUser,无独立旁路)。匹配 = 遍历 allow 条目 OR(execEntryAllows):
  // 无空白条目按 argv 首参基名精确相等(legacy);含空白条目为精确 argv 模板(P2-3b)。
  // 仅在活跃帧链存在参数化 exec 时可达(execAuth !== null 由 callStd 短路保证)。
  execGate(fnName, args, span) {
    if (fnName !== 'exec') return; // proc 模块现仅 exec(穷举);防御性具名
    const cmd = args[STD_SURFACE.auth.proc.args.exec]?.v; // P2-1b-2:argv0 实参位单源取自 STD_SURFACE.auth.proc
    if (typeof cmd !== 'string') return; // 防御:命令位非字符串不检(类型层不可能形态)
    const base = cmdBaseName(cmd);
    const rawArgs = args[1];
    const argVals = rawArgs && Array.isArray(rawArgs.a) ? rawArgs.a.map((x) => x?.v) : null;
    for (const entry of this.execAuth) {
      if (execEntryAllows(entry, base, argVals)) return;
    }
    const curFn = this.callStack[this.callStack.length - 1]?.name ?? '<unknown>';
    const pats = `exec(allow = [${this.execAuth.map((c) => `"${c}"`).join(', ')}])`;
    // legacy-only 活跃集保留原消息逐字节(既有 v123.65/v123.66 契约);含模板条目时具名模板规则。
    if (!this.execAuth.some((c) => execEntryHasWs(c))) {
      throw new Panic('M3057',
        `exec 命令未授权: 函数 ${curFn} 请求 "${cmd}",活跃授权集 [${pats}];提示:在 with exec(allow = ["..."]) 声明中加入该命令(按 argv 首参基名匹配:"git" 与 "/usr/bin/git" 皆匹配 "git")`,
        span ?? null);
    }
    const argDisp = `[${(argVals ?? []).map((s) => (typeof s === 'string' ? `"${s}"` : String(s))).join(', ')}]`;
    throw new Panic('M3057',
      `exec 命令未授权: 函数 ${curFn} 请求 "${cmd}" 参数 ${argDisp},活跃授权集 [${pats}];提示:在 with exec(allow = ["..."]) 声明中加入该命令(无空白的条目按 argv 首参基名匹配任意参数;含空白的条目为精确 argv 模板,按 ASCII 空白切分且参数须逐项精确相等,例如 "git status" 仅匹配 ["git", "status"])`,
      span ?? null);
  }

  callStd(modName, fnName, args, span) {
    // ADR-021(P1 6.2):参数化效果 fs 运行时强制——强制点 = 本入口。tree/VM 共用
    // callStd(VM 字节码 std 调用走 this.callStd),单点即双引擎一致;wasm 直调仅纯
    // 函数(带 fs 效果的函数永不 wasm eligible),故本点覆盖全部真实 fs 执行面。
    // 活跃授权集为 null(裸效果程序)时短路:零检查零开销,既有程序输出逐字节不变。
    if (this.fsAuth !== null && modName === 'fs') this.fsGate(fnName, args, span);
    // ADR-022(P1 6.2 batch 3):net/exec 域门——同一强制点、同一短路锚。带 net/proc
    // 效果的函数同样永不 wasm eligible(wasm.js 资格分析按效果判定),本点即全部真实
    // net/exec 执行面;活跃授权集 null(裸效果程序)时短路,零检查零开销。
    if (this.netAuth !== null && modName === 'net') this.netGate(fnName, args, span);
    if (this.execAuth !== null && modName === 'proc') this.execGate(fnName, args, span);
    switch (`${modName}.${fnName}`) {
      case 'math.sqrt': return V.float(Math.sqrt(asF64(args[0])), 64);
      case 'math.pow': return V.float(Math.pow(asF64(args[0]), asF64(args[1])), 64);
      case 'math.abs': return V.float(Math.abs(asF64(args[0])), 64);
      case 'math.floor': return V.float(Math.floor(asF64(args[0])), 64);
      case 'math.ceil': return V.float(Math.ceil(asF64(args[0])), 64);
      case 'math.round': return V.float(Math.round(asF64(args[0])), 64);
      case 'math.min': return V.float(Math.min(asF64(args[0]), asF64(args[1])), 64);
      case 'math.max': return V.float(Math.max(asF64(args[0]), asF64(args[1])), 64);
      case 'math.exp': return V.float(Math.exp(asF64(args[0])), 64);
      case 'math.ln': return V.float(Math.log(asF64(args[0])), 64);
      case 'math.sin': return V.float(Math.sin(asF64(args[0])), 64);
      case 'math.cos': return V.float(Math.cos(asF64(args[0])), 64);
      case 'math.tan': return V.float(Math.tan(asF64(args[0])), 64);
      // v0.29 数学补全
      case 'math.asin': return V.float(Math.asin(asF64(args[0])), 64);
      case 'math.acos': return V.float(Math.acos(asF64(args[0])), 64);
      case 'math.atan': return V.float(Math.atan(asF64(args[0])), 64);
      case 'math.atan2': return V.float(Math.atan2(asF64(args[0]), asF64(args[1])), 64);
      case 'math.sinh': return V.float(Math.sinh(asF64(args[0])), 64);
      case 'math.cosh': return V.float(Math.cosh(asF64(args[0])), 64);
      case 'math.tanh': return V.float(Math.tanh(asF64(args[0])), 64);
      case 'math.log2': return V.float(Math.log2(asF64(args[0])), 64);
      case 'math.log10': return V.float(Math.log10(asF64(args[0])), 64);
      case 'math.cbrt': return V.float(Math.cbrt(asF64(args[0])), 64);
      case 'math.hypot': return V.float(Math.hypot(asF64(args[0]), asF64(args[1])), 64);
      case 'math.pi': return V.float(Math.PI, 64);
      case 'math.e': return V.float(Math.E, 64);
      case 'io.read_line': {
        // v0.60(#52):stdin 行按 UTF-16 长度计费(外部输入边界)
        const line = this.readLine();
        this.chargeAllocBytes(line.length, span);
        return taintStr(V.str(line)); // v1.0.0-rc.2(ADR-012):污源标记(to_bytes 字节 i64 拓宽的传播起点)
      }
      // 日志(v0.28):级别过滤,`[LEVEL] msg` 到 stderr;set_level 非法值 = 程序员错误 → panic
      case 'log.debug': return this.logEmit(0, 'DEBUG', args[0].v);
      case 'log.info': return this.logEmit(1, 'INFO', args[0].v);
      case 'log.warn': return this.logEmit(2, 'WARN', args[0].v);
      case 'log.error': return this.logEmit(3, 'ERROR', args[0].v);
      case 'log.set_level': {
        const lv = { debug: 0, info: 1, warn: 2, error: 3 }[args[0].v];
        if (lv === undefined) throw new Panic('M4001', '非法日志级别: ' + args[0].v + '(有效:debug/info/warn/error)', null);
        this.logLevel = lv;
        return UNIT;
      }
      case 'log.get_level': return V.str(['debug', 'info', 'warn', 'error'][this.logLevel]);
      case 'time.now_ms': return V.int(BigInt(Date.now()), 64, true);
      // ---- std.fs(capability:调用方必须声明 fs 效果,检查器强制)----
      case 'fs.read_file': {
        // v0.60(#52):外部输入边界计费——先 stat 取文件字节预记账再读;stat 失败交给
        // 下方 readFileSync 出 Err 不计费;stat 成功但读失败保持已计费(偏保守:实际未读到也算配额)
        let size = -1;
        try { size = nodeFs.statSync(args[0].v).size; } catch { /* stat 失败:不计费,Err 由下方 read 出 */ }
        if (size >= 0) this.chargeAllocBytes(size, span);
        try {
          const content = nodeFs.readFileSync(args[0].v, 'utf8');
          return V.enumv('builtin-res', 'Ok', [taintStr(V.str(content))]); // v1.0.0-rc.2(ADR-012):污源标记
        } catch (e) {
          return V.enumv('builtin-res', 'Err', [V.str(String(e.message))]);
        }
      }
      // v0.31 二进制 I/O 雏形:整文件 ↔ Vec[u8];单文件上限 8MB(无流式)
      case 'fs.read_bytes': {
        // v0.60(#52):8MB 守卫后按文件字节计费(外部输入边界);stat 失败走 Err 不计费
        let st;
        try {
          st = nodeFs.statSync(args[0].v);
          if (st.size > 8 * 1024 * 1024) {
            return V.enumv('builtin-res', 'Err', [V.str('read_bytes:文件超过 8MB 上限(' + st.size + ' 字节): ' + args[0].v)]);
          }
        } catch (e) {
          return V.enumv('builtin-res', 'Err', [V.str(String(e.message))]);
        }
        this.chargeAllocBytes(st.size, span);
        try {
          const buf = nodeFs.readFileSync(args[0].v);
          // v1.0.0-rc.2(ADR-012 清单 1 + 审查 B1(a)):污字节元素 i64 标签 + vec 级 __taint
          // ("元素读即 i64 拓宽"的运行时承载——污域算术无 fits 门;净 Vec[u8] 字节维持
          // u8 标签,既有窄型语义零变化;vec 标记 = to_hex 从接收者保标的读取位)
          const outRead = V.vec(taintBytesOf(buf));
          outRead.__taint = true;
          return V.enumv('builtin-res', 'Ok', [outRead]);
        } catch (e) {
          return V.enumv('builtin-res', 'Err', [V.str(String(e.message))]);
        }
      }
      // v0.86(ADR-009 §2.1 S1):最小流式范围读(path, start, len)——单次 len ≤ 8MB
      // (总量无限制,用户循环分段);短读截断合法(读越文件尾 → 返回实际读取量);
      // 分段 readSync(每段 ≤ 1MB)限制单次 syscall 读长;缓冲仍为请求区间一次性分配
      // (Buffer.alloc(actual),≤8MB)——内存口径见 GUIDE(Vec[u8] 逐字节装箱,大帧须逐帧消费)。
      // fd 在 finally 关闭。
      // 边界顺序(ADR-009 §2.1):负参 Err → >8MB Err → len=0 Ok(空,无需触盘)→
      // 打开后 stat:start >= size Err → 实际量 = min(len, size - start)。
      // 计费(v0.60 #52 外部输入边界口径):按实际返回字节数一次计入 --max-alloc,
      // 放在 IO 成功之后(catch 不吞 M4011 Panic——charge 在 try/finally 之外)。
      case 'fs.read_bytes_range': {
        const startB = BigInt(args[1].v);
        const lenB = BigInt(args[2].v);
        if (startB < 0n || lenB < 0n) {
          return V.enumv('builtin-res', 'Err', [V.str('read_bytes_range: start/len 不能为负: ' + startB + '/' + lenB)]);
        }
        if (lenB > 8n * 1024n * 1024n) {
          return V.enumv('builtin-res', 'Err', [V.str('read_bytes_range: 单次读取上限 8MB(len = ' + lenB + ')')]);
        }
        if (lenB === 0n) {
          return V.enumv('builtin-res', 'Ok', [V.vec([])]);
        }
        const lenN = Number(lenB);
        let fd = null;
        let bytes = null;
        try {
          fd = nodeFs.openSync(args[0].v, 'r');
          const size = nodeFs.fstatSync(fd).size;
          if (startB >= BigInt(size)) {
            return V.enumv('builtin-res', 'Err', [V.str('read_bytes_range: start 超出文件大小: ' + startB + ' >= ' + size)]);
          }
          const startN = Number(startB);
          const actual = Math.min(lenN, size - startN); // 短读截断(读越文件尾合法)
          const buf = Buffer.alloc(actual);
          let off = 0;
          const SEG = 1024 * 1024; // 每段 ≤ 1MB
          while (off < actual) {
            const n = Math.min(SEG, actual - off);
            const got = nodeFs.readSync(fd, buf, off, n, startN + off);
            if (got <= 0) break; // 文件收缩竞态:按实读截断(短读合法)
            off += got;
          }
          bytes = off === actual ? buf : buf.subarray(0, off);
        } catch (e) {
          return V.enumv('builtin-res', 'Err', [V.str(String(e.message))]);
        } finally {
          if (fd !== null) { try { nodeFs.closeSync(fd); } catch { /* 关闭失败不掩盖原结果 */ } }
        }
        this.chargeAllocBytes(bytes.length, span);
        // v1.0.0-rc.2(ADR-012 清单 1 + 审查 B1(a)):污字节元素 i64 标签 + vec 级 __taint
        // (与 read_bytes 同源同污同标签;审查中发现本位原实现漏改 u8 标签——§112.22
        // 掩码值形态掩盖了它,非掩码算术会退 u8 门,已修并补 §112.25 非掩码回归)
        const outRange = V.vec(taintBytesOf(bytes));
        outRange.__taint = true;
        return V.enumv('builtin-res', 'Ok', [outRange]);
      }
      case 'fs.write_bytes': {
        const r = this.u8VecToFile(args[0].v, args[1], 'write');
        if (r !== null) return V.enumv('builtin-res', 'Err', [V.str(r)]);
        return V.enumv('builtin-res', 'Ok', [V.bool(true)]);
      }
      case 'fs.append_bytes': {
        const r = this.u8VecToFile(args[0].v, args[1], 'append');
        if (r !== null) return V.enumv('builtin-res', 'Err', [V.str(r)]);
        return V.enumv('builtin-res', 'Ok', [V.bool(true)]);
      }
      case 'fs.write_file': {
        try {
          nodeFs.writeFileSync(args[0].v, args[1].v, 'utf8');
          return V.enumv('builtin-res', 'Ok', [V.bool(true)]);
        } catch (e) {
          return V.enumv('builtin-res', 'Err', [V.str(String(e.message))]);
        }
      }
      case 'fs.append_file': {
        try {
          nodeFs.appendFileSync(args[0].v, args[1].v, 'utf8');
          return V.enumv('builtin-res', 'Ok', [V.bool(true)]);
        } catch (e) {
          return V.enumv('builtin-res', 'Err', [V.str(String(e.message))]);
        }
      }
      case 'fs.exists': return V.bool(nodeFs.existsSync(args[0].v));
      case 'fs.is_dir': {
        try { return V.bool(nodeFs.statSync(args[0].v).isDirectory()); }
        catch { return V.bool(false); }
      }
      case 'fs.list_dir': {
        let names;
        try {
          names = nodeFs.readdirSync(args[0].v, 'utf8');
        } catch (e) {
          return V.enumv('builtin-res', 'Err', [V.str(String(e.message))]);
        }
        // v0.60(#52):目录条目按元素数计费(外部输入边界)
        this.chargeAllocBytes(names.length, span);
        return V.enumv('builtin-res', 'Ok', [V.vec(names.map(n => taintStr(V.str(n))))]);
      }
      case 'fs.make_dir': {
        try {
          nodeFs.mkdirSync(args[0].v, { recursive: true });
          return V.enumv('builtin-res', 'Ok', [V.bool(true)]);
        } catch (e) {
          return V.enumv('builtin-res', 'Err', [V.str(String(e.message))]);
        }
      }
      case 'fs.metadata': {
        try {
          const st = nodeFs.statSync(args[0].v);
          const meta = V.json('obj', new Map([
            ['size', V.json('num', st.size)],
            ['is_dir', V.json('bool', st.isDirectory())],
            ['is_file', V.json('bool', st.isFile())],
            ['modified_ms', V.json('num', st.mtimeMs)],
            ['name', V.json('str', nodePath.basename(args[0].v))],
          ]));
          return V.enumv('builtin-res', 'Ok', [meta]);
        } catch (e) {
          return V.enumv('builtin-res', 'Err', [V.str(String(e.message))]);
        }
      }
      case 'fs.copy_file': {
        try { nodeFs.copyFileSync(args[0].v, args[1].v); return V.enumv('builtin-res', 'Ok', [V.bool(true)]); }
        catch (e) { return V.enumv('builtin-res', 'Err', [V.str(String(e.message))]); }
      }
      case 'fs.rename': {
        try { nodeFs.renameSync(args[0].v, args[1].v); return V.enumv('builtin-res', 'Ok', [V.bool(true)]); }
        catch (e) { return V.enumv('builtin-res', 'Err', [V.str(String(e.message))]); }
      }
      case 'fs.remove_dir': {
        try { nodeFs.rmdirSync(args[0].v, { recursive: false }); return V.enumv('builtin-res', 'Ok', [V.bool(true)]); }
        catch (e) { return V.enumv('builtin-res', 'Err', [V.str(String(e.message))]); }
      }
      case 'fs.remove_dir_recursive': {
        try { nodeFs.rmSync(args[0].v, { recursive: true, force: true }); return V.enumv('builtin-res', 'Ok', [V.bool(true)]); }
        catch (e) { return V.enumv('builtin-res', 'Err', [V.str(String(e.message))]); }
      }
      case 'proc.exec': return this.procExec(args[0].v, args[1], span);
      case 'env.get': {
        const v = process.env[args[0].v];
        // v1.0.0-rc.2(ADR-012):污源标记(to_bytes 字节 i64 拓宽的传播起点)
        return v === undefined ? V.enumv('builtin-opt', 'None', []) : V.enumv('builtin-opt', 'Some', [taintStr(V.str(v))]);
      }
      case 'env.set': {
        try { process.env[args[0].v] = args[1].v; return V.enumv('builtin-res', 'Ok', [V.bool(true)]); }
        catch (e) { return V.enumv('builtin-res', 'Err', [V.str(String(e.message))]); }
      }
      case 'env.remove': {
        const had = args[0].v in process.env;
        delete process.env[args[0].v];
        return V.bool(had);
      }
      // ---- std.unstr(v0.61 ADR-002 §3.4;污点净化族,纯函数零效果)----
      // 运行时擦除:Untrusted 值就是载体值,无污点位——这里只按值形态判定,不做能力检查
      // (效果门禁在 checker 侧签名;族内全无效果 → 契约内可调用,M4015 场景)。
      case 'unstr.mark':
        // 标脏不改值(值即载体;span 透传由调用层承担)。v1.0.0-rc.2(ADR-012):返回
        // **新建**载体对象并打运行时污标记——实参可能是池共享常量(OP.CONST 直推)或
        // 变量持有的值,原地打标会跨值污染;标记唯一消费位 = bytes/to_bytes 字节化边界。
        return taintStr({ ...args[0] });
      case 'unstr.mark_json':
        // v0.68/ADR-004 §3.3:标脏入口(Json→Untrusted[Json])——值即载体,span 透传由
        // 调用层承担。审查 B1(b):返回**新建**根对象并打 __taint(实参可能是共享对象,
        // 原地打标会跨值污染;投影链 get/at/as_str 的标记起点)
        return { ...args[0], __taint: true };
      case 'unstr.sanitize_path': {
        // Err 判定顺序固定(ADR §3.4):空串 → 绝对路径 → .. 段 → 空段
        const raw = args[0].v;
        if (raw.length === 0) return V.enumv('builtin-res', 'Err', [V.str('sanitize_path: 路径不能为空')]);
        // v0.61/M2(审查修复):盘符相对路径(`C:x`)也是绝对路径形态——冒号即拒,不要求冒号后跟分隔符
        if (raw.startsWith('/') || raw.startsWith('\\') || /^[A-Za-z]:/.test(raw)) {
          return V.enumv('builtin-res', 'Err', [V.str('sanitize_path: 拒绝绝对路径: "' + raw + '"')]);
        }
        // 按单个分隔符切分(连续分隔符产生内部空段,a//b 即非法空段判据);尾随分隔符容忍
        // (即 Ok 规则的"去尾随 /"):先剥掉末尾空段,`a/b/` → Ok a/b 而 `a//b` → Err
        const segs = raw.split(/[\\/]/);
        while (segs.length > 0 && segs[segs.length - 1] === '') segs.pop();
        if (segs.some(s => s === '..')) {
          return V.enumv('builtin-res', 'Err', [V.str('sanitize_path: 拒绝 .. 段: "' + raw + '"')]);
        }
        if (segs.some(s => s.length === 0)) {
          return V.enumv('builtin-res', 'Err', [V.str('sanitize_path: 空段: "' + raw + '"')]);
        }
        // 规范化:丢弃 . 段,统一 / 连接;结果为空(输入全是 . 段)→ 与空串同口径 Err
        const out = segs.filter(s => s !== '.').join('/');
        if (out.length === 0) return V.enumv('builtin-res', 'Err', [V.str('sanitize_path: 路径不能为空')]);
        return V.enumv('builtin-res', 'Ok', [V.str(out)]);
      }
      case 'unstr.sanitize_cli_path': {
        // 校验不改写(2026-11-14 裁决):CLI 用户是参数信任根,允许绝对/相对/.. 段,Ok 原串原样返回
        const raw = args[0].v;
        if (raw.length === 0) return V.enumv('builtin-res', 'Err', [V.str('sanitize_cli_path: 路径不能为空')]);
        // v0.64/S12(净化器既定收紧,拒绝优于含糊):拒绝集扩展——C0(<0x20,含 NUL/换行/制表)/
        // DEL(0x7F)/ C1(0x80–0x9F)/ Unicode 双向控制符(U+202A–202E,LRE/RLE/PDF/LRO/RLO,
        // 防终端呈现欺骗)。按 UTF-16 码元遍历;代理对码元 0xD800–0xDFFF 不在任何拒绝区间,
        // 明确放行(≥0x10000 的字符两个码元均 >0x202E,不误拒)
        const badCu = (cu) => cu < 0x20 || cu === 0x7F || (cu >= 0x80 && cu <= 0x9F) || (cu >= 0x202A && cu <= 0x202E);
        for (let i = 0; i < raw.length; i++) {
          if (badCu(raw.charCodeAt(i))) {
            // 消息内原串按 \uXXXX 转义(拒绝集内逐码点,确定性小写 4 位 hex),防 stderr 注入;
            // 按 UTF-16 码点遍历——代理对成单字符,超 BMP 不在拒绝集,原样保留
            let esc = '';
            for (const ch of raw) {
              const cp = ch.codePointAt(0);
              esc += badCu(cp) ? '\\u' + cp.toString(16).padStart(4, '0') : ch;
            }
            return V.enumv('builtin-res', 'Err', [V.str('sanitize_cli_path: 含控制字符: "' + esc + '"')]);
          }
        }
        return V.enumv('builtin-res', 'Ok', [V.str(raw)]);
      }
      case 'io.read_to_end': {
        if (!this.stdinLoaded) {
          if (this.stdin === null) { try { this.stdin = nodeFs.readFileSync(0, 'utf8'); } catch { this.stdin = ''; } }
          this.stdinLoaded = true;
        }
        const rest = this.stdin.slice(this.stdinPos);
        this.stdinPos = this.stdin.length;
        // v0.60(#52):stdin 全量按 UTF-16 长度计费;进程内不可抢占边界(plan §4.4.4 任务 3;文档由 CLI agent 落 GUIDE)
        this.chargeAllocBytes(rest.length, span);
        return V.str(rest);
      }
      case 'fs.remove_file': {
        try {
          nodeFs.unlinkSync(args[0].v);
          return V.enumv('builtin-res', 'Ok', [V.bool(true)]);
        } catch (e) {
          return V.enumv('builtin-res', 'Err', [V.str(String(e.message))]);
        }
      }
      // ---- std.path(纯函数)----
      // N-1(plan §29):_netFnName/_netArgs 供 worker 拒绝(status -2)回传失败 URL 后,主线程
      // 复制 args、替换 URL 实参位,复用既有 netGate 生成逐字 M3056(当前函数名/授权集同源)。
      case 'net.http_get': return this.httpOpts({ method: 'GET', url: args[0].v, headers: {}, body: '', timeoutMs: 35000, redirect: 'follow', withHeaders: false, _netFnName: 'http_get', _netArgs: args }, span);
      case 'net.http_request': {
        const hs = {};
        if (args[2].t === 'map') for (const [k, v] of args[2].m) hs[String(k)] = String(v.v);
        return this.httpOpts({ method: args[0].v, url: args[1].v, headers: hs, body: args.length > 3 ? args[3].v : '', timeoutMs: 35000, redirect: 'follow', withHeaders: false, _netFnName: 'http_request', _netArgs: args }, span);
      }
      case 'net.http_request_opts': {
        const hs = {};
        if (args[2].t === 'map') for (const [k, v] of args[2].m) hs[String(k)] = String(v.v);
        return this.httpOpts({ method: args[0].v, url: args[1].v, headers: hs, body: args.length > 4 ? args[3].v : '', timeoutMs: Number(args[4].v), redirect: 'follow', withHeaders: true, _netFnName: 'http_request_opts', _netArgs: args }, span);
      }
      case 'net.serve': return this.netServe(args, span);
      // ---- std.mem(v0.54;原生存取)----
      // tree/VM 没有真实指针面:C 原生后端(ming cc)兑现,解释执行诚实拒绝。
      // panic 码 M4016[native-only-feature],消息与 panic 首行逐字对齐 plan §4.2.5。
      case 'mem.alloc':
      case 'mem.free':
        throw new Panic('M4016', 'unsafe 指针操作仅在 C 原生后端可用', span);
      // ---- std.sync(结构化并发)----
      case 'sync.spawn': return this.syncSpawn(args, span);
      case 'sync.spawn_all': return this.syncSpawnAll(args, span);
      case 'sync.join': return this.syncJoin(args, span);
      case 'sync.join_detailed': return this.syncJoinDetailed(args, span);
      case 'sync.cancel': return this.syncCancel(args, span);
      case 'path.join': return V.str(nodePath.join(args[0].v, args[1].v));
      case 'path.base_name': return V.str(nodePath.basename(args[0].v));
      case 'path.dir_name': return V.str(nodePath.dirname(args[0].v));
      case 'path.extension': return V.str(nodePath.extname(args[0].v));
      // ---- std.str(纯函数)----
      // v0.58:join 单次拼接 O(n)(Builder 方案的最小替代;依序连接,空 Vec → "",
      // 语义与 `+` 逐字一致;入参 Vec 已由既有管道深拷贝,此处只读不改写)
      case 'str.join': {
        const parts = args[0].a;
        const buf = new Array(parts.length);
        for (let i = 0; i < parts.length; i++) buf[i] = parts[i].v;
        const out = buf.join('');
        // v0.59(#49):按结果长度计费,与 Vec 方法 join(interp 内 out.length)及 `+` 同口径;
        // 此前不计费 → 同程序 std.join 在紧配额下 exit 0 而 Vec.join M4011(不对称)。
        this.chargeAllocBytes(out.length, span);
        // v1.0.0-rc.2(ADR-012):任一元素污 str → 结果跟随(污点只增不减)
        const joined = V.str(out);
        if (parts.some(x => x.__taint)) joined.__taint = true;
        return joined;
      }
      // v0.77(ADR-007 清单 4):str.index_of(hay, needle) -> Option[i64]——污值代数最小集
      // 补齐(定位唯一匹配;mingkit/edit 迁移面缺口)。返回**字符**(码点)下标,与
      // .char_len/.slice_chars 同口径(非 UTF-16 码元,含增补平面字符时两口径才会分歧);
      // 未找到 → None(与 Vec[u8].index_of 的 Option 承载一致,无 -1 哨兵)。纯扫描,
      // 不产生新内容,不计费。wasm/cc:std 调用非直接消费 → 既有的具名回落路径(零新机制)。
      case 'str.index_of': {
        const hay = args[0].v, needle = args[1].v;
        const idx = hay.indexOf(needle);
        if (idx < 0) return V.enumv('builtin-opt', 'None', []);
        const cp = [...hay.slice(0, idx)].length;
        return V.enumv('builtin-opt', 'Some', [V.int(BigInt(cp), 64, true)]);
      }
      // ---- std.base64(纯函数;ADR-036 Wave 2 B3 T1)----
      case 'base64.encode': {
        const buf = this.u8VecToBuf(args[0], span);
        if (!buf) throw new Panic('M4001', 'base64.encode:参数必须是 Vec[u8](元素 0..255)', span);
        const out = b64EncodeBuf(buf);
        this.chargeAllocBytes(out.length, span); // 按输出 UTF-16 长度计费
        return args[0].__taint ? taintStr(V.str(out)) : V.str(out);
      }
      case 'base64.decode': {
        const r = b64DecodeStrict(args[0].v);
        if (!r.ok) return V.enumv('builtin-res', 'Err', [V.str(r.msg)]);
        this.chargeAllocBytes(r.buf.length, span); // 按输出字节(元素)数计费
        const tainted = !!args[0].__taint;
        const out = tainted ? V.vec(taintBytesOf(r.buf)) : V.vec([...r.buf].map(b => V.int(BigInt(b), 8, false)));
        if (tainted) out.__taint = true; // 载体级污标记(与 fs.read_bytes 同形)
        return V.enumv('builtin-res', 'Ok', [out]);
      }
      // ---- std.utf8(纯函数;ADR-036 Wave 2 B3 T1)----
      case 'utf8.is_valid': {
        const buf = this.u8VecToBuf(args[0], span);
        if (!buf) throw new Panic('M4001', 'utf8.is_valid:参数必须是 Vec[u8](元素 0..255)', span);
        return V.bool(utf8Scan(buf).ok);
      }
      case 'utf8.decode': {
        const buf = this.u8VecToBuf(args[0], span);
        if (!buf) throw new Panic('M4001', 'utf8.decode:参数必须是 Vec[u8](元素 0..255)', span);
        const scan = utf8Scan(buf);
        if (!scan.ok) return V.enumv('builtin-res', 'Err', [V.str(utf8ErrText(scan))]);
        const out = buf.toString('utf8'); // 已严格校验;保留 BOM(不隐式剥离)
        this.chargeAllocBytes(out.length, span); // 按输出 UTF-16 长度计费
        const sv = V.str(out);
        return V.enumv('builtin-res', 'Ok', [args[0].__taint ? taintStr(sv) : sv]);
      }
      case 'utf8.encode': {
        const enc = utf8EncodeStrict(args[0].v);
        if (!enc.ok) return V.enumv('builtin-res', 'Err', [V.str(`utf8:孤立代理项(0 基 UTF-16 位置 ${enc.offset})`)]);
        this.chargeAllocBytes(enc.bytes.length, span); // 按输出字节(元素)数计费
        const tainted = !!args[0].__taint;
        let out;
        if (tainted) {
          out = V.vec(taintBytesOf(Buffer.from(enc.bytes)));
          out.__taint = true;
        } else {
          out = V.vec(enc.bytes.map(b => V.int(BigInt(b), 8, false)));
        }
        return V.enumv('builtin-res', 'Ok', [out]);
      }
      case 'utf8.char_count': {
        const buf = this.u8VecToBuf(args[0], span);
        if (!buf) throw new Panic('M4001', 'utf8.char_count:参数必须是 Vec[u8](元素 0..255)', span);
        const scan = utf8Scan(buf);
        if (!scan.ok) return V.enumv('builtin-res', 'Err', [V.str(utf8ErrText(scan))]);
        return V.enumv('builtin-res', 'Ok', [V.int(BigInt(scan.count), 64, true)]);
      }
      case 'utf8.char_boundary': {
        const len = args[0].a.length;
        const bBI = BigInt(args[1].v);
        if (bBI < 0n || bBI > BigInt(len)) return V.bool(false);
        const bi = Number(bBI);
        if (bi === len) return V.bool(true);
        const el = args[0].a[bi];
        const byte = el && el.t === 'int' ? Number(el.v) : 0;
        return V.bool((byte & 0xC0) !== 0x80); // 结构边界:查该字节是否续字节,不检查整串
      }
      // ---- std.unicode(纯函数;ADR-036 Wave 2 B3 T1)----
      case 'unicode.char_len': return V.int(BigInt(charLenOf(args[0].v)), 64, true);
      case 'unicode.codepoints': {
        const cps = codepointsOf(args[0].v);
        this.chargeAllocBytes(cps.length, span); // 按输出元素数计费
        return V.vec(cps.map(cp => V.int(BigInt(cp), 64, true)));
      }
      case 'unicode.is_scalar': {
        const cp = BigInt(args[0].v);
        return V.bool(cp >= 0n && cp <= 0x10FFFFn && !(cp >= 0xD800n && cp <= 0xDFFFn));
      }
      case 'unicode.from_codepoint': {
        const cp = BigInt(args[0].v);
        if (cp < 0n || cp > 0x10FFFFn || (cp >= 0xD800n && cp <= 0xDFFFn)) {
          return V.enumv('builtin-res', 'Err', [V.str('unicode:码点不是标量值(须 0..0x10FFFF 且非 0xD800..0xDFFF)')]);
        }
        const out = String.fromCodePoint(Number(cp));
        this.chargeAllocBytes(out.length, span); // 按输出 UTF-16 长度计费(1 码点 = 1–2 码元)
        return V.enumv('builtin-res', 'Ok', [V.str(out)]);
      }
      // ---- std.compress(纯函数;ADR-036 Wave 2 B3 T3;Node 内置 zlib)----
      case 'compress.gzip': {
        const buf = this.u8VecToBuf(args[0], span);
        if (!buf) throw new Panic('M4001', 'compress.gzip:参数必须是 Vec[u8](元素 0..255)', span);
        const r = gzipEncodeNorm(buf);
        if (!r.ok) return V.enumv('builtin-res', 'Err', [V.str(r.msg)]);
        this.chargeAllocBytes(r.buf.length, span); // 成功输出按字节(元素)数计费
        const tainted = !!args[0].__taint;
        const out = tainted ? V.vec(taintBytesOf(r.buf)) : V.vec([...r.buf].map(b => V.int(BigInt(b), 8, false)));
        if (tainted) out.__taint = true; // 载体级污标记(与 base64.decode/fs.read_bytes 同形)
        return V.enumv('builtin-res', 'Ok', [out]);
      }
      case 'compress.gunzip': {
        const buf = this.u8VecToBuf(args[0], span);
        if (!buf) throw new Panic('M4001', 'compress.gunzip:参数必须是 Vec[u8](元素 0..255)', span);
        const maxBI = BigInt(args[1].v);
        // 0 必须 Err:Node maxOutputLength 要求 >=1,不得把 0 传给 zlib(ADR §4.3)
        if (maxBI < 1n || maxBI > BigInt(COMPRESS_MAX_OUT)) {
          return V.enumv('builtin-res', 'Err', [V.str('compress:max_out 超出范围(须 1..268435456)')]);
        }
        const r = gunzipBounded(buf, Number(maxBI));
        if (!r.ok) return V.enumv('builtin-res', 'Err', [V.str(r.msg)]);
        this.chargeAllocBytes(r.buf.length, span); // 成功解压后按输出字节(元素)数计费
        const tainted = !!args[0].__taint;
        const out = tainted ? V.vec(taintBytesOf(r.buf)) : V.vec([...r.buf].map(b => V.int(BigInt(b), 8, false)));
        if (tainted) out.__taint = true;
        return V.enumv('builtin-res', 'Ok', [out]);
      }
      // ---- std.flag(纯函数;ADR-036 Wave 2 B3 T4)----
      case 'flag.parse': {
        const r = flagParseImpl(args[0], args[1], args[2], span);
        if (r.tag === 'Ok') {
          const tup = r.vals[0];
          // 计费:结果 Map 条目 + positional 元素各按 1 计;值字符串复用 argv,不重复计费
          this.chargeAllocBytes(tup.a[0].m.size + tup.a[1].a.length, span);
        }
        return r;
      }
      // ---- std.json(纯函数)----
      case 'json.stringify': {
        // 检查器已保证 JSON 兼容类型;这里把 Ming 值转为 Json 值再输出
        return V.str(jsonWrite(this.toMingJson(args[0])));
      }
      // v1.5(ADR-016 §2.2):stringify_untrusted——污进污出序列化(v0.68 登记候选落地)。
      // 与 stringify 同编码;载体分派在 checker(checkStdCall 特例:净 Json → 净 str /
      // Untrusted[Json] → Untrusted[str])。运行时污点承载:污根 __taint 跟随输出
      // (与 json.parse 打标/str.join 污点只增不减同口径;纯函数不计费,同 stringify)。
      case 'json.stringify_untrusted': {
        const out = V.str(jsonWrite(this.toMingJson(args[0])));
        if (args[0].__taint) out.__taint = true;
        return out;
      }
      case 'json.parse': {
        try {
          const root = parseJsonText(args[0].v);
          // 审查 B1(b):污 str 解析出的 Json 树根打 __taint(污进污出的运行时承载,
          // 投影链 get/at/as_str 的标记起点;parseJsonText 每次新建根对象,打标安全)
          if (args[0].__taint) root.__taint = true;
          return V.enumv('builtin-res', 'Ok', [root]);
        } catch (e) {
          return V.enumv('builtin-res', 'Err', [V.str(String(e.message))]);
        }
      }
      // ---- std.time.sleep(效果 time;Atomics 同步睡眠)----
      case 'fmt.fixed': return V.str(args[0].v.toFixed(Math.max(0, Math.min(100, Number(args[1].v)))));
      case 'fmt.hex': return V.str('0x' + BigInt.asUintN(64, BigInt(args[0].v)).toString(16));
      case 'fmt.bin': return V.str('0b' + BigInt.asUintN(64, BigInt(args[0].v)).toString(2));
      case 'fmt.exp': return V.str(args[0].v.toExponential(Math.max(0, Math.min(100, Number(args[1].v)))));
      case 'fmt.align': {
        // 宽度对齐(v0.28):字符数口径;不足补空格,超宽原样;center 左侧取 floor(补齐偏右)
        const s = args[0].v;
        const width = Number(args[1].v);
        const mode = args[2].v;
        const len = [...s].length;
        if (width <= len) return V.str(s);
        const pad = width - len;
        if (mode === 'left') return V.str(s + ' '.repeat(pad));
        if (mode === 'right') return V.str(' '.repeat(pad) + s);
        if (mode === 'center') {
          const l = Math.floor(pad / 2);
          return V.str(' '.repeat(l) + s + ' '.repeat(pad - l));
        }
        throw new Panic('M4001', '非法对齐模式: ' + mode + '(有效:left/right/center)', null);
      }
      case 're.is_match': return V.bool(this.reCompile(args[0].v, 'u').test(args[1].v));
      case 're.find': {
        const m = this.reCompile(args[0].v, 'u').exec(args[1].v);
        return m ? V.enumv('builtin-opt', 'Some', [V.str(m[0])]) : V.enumv('builtin-opt', 'None', []);
      }
      case 're.find_all': {
        const re = this.reCompile(args[0].v, 'gu');
        const out = [];
        for (const m of args[1].v.matchAll(re)) out.push(V.str(m[0]));
        return V.vec(out);
      }
      case 're.replace': {
        const re = this.reCompile(args[0].v, 'gu');
        return V.str(args[1].v.replace(re, args[2].v));
      }
      case 're.split': {
        const re = this.reCompile(args[0].v, 'gu');
        return V.vec(args[1].v.split(re).map(x => V.str(x)));
      }
      // 字节流正则(v0.36;安全工具之北支柱 4):Vec[u8] 按 latin1 无损解码(1 字节 = 1 码点
      // 0..255),pattern 可用 \xNN 匹配原始字节;结果再按 latin1 编回,全程零损坏
      case 're.is_match_bytes': {
        const buf = this.u8VecToBuf(args[1], span);
        return V.bool(this.reCompile(args[0].v, 'u').test(buf.toString('latin1')));
      }
      case 're.find_bytes': {
        const buf = this.u8VecToBuf(args[1], span);
        const m = this.reCompile(args[0].v, 'u').exec(buf.toString('latin1'));
        if (!m) return V.enumv('builtin-opt', 'None', []);
        const out = Buffer.from(m[0], 'latin1');
        return V.enumv('builtin-opt', 'Some', [V.vec([...out].map(b => V.int(BigInt(b), 8, false)))]);
      }
      case 're.replace_bytes': {
        const buf = this.u8VecToBuf(args[1], span);
        const rep = this.u8VecToBuf(args[2], span);
        const re = this.reCompile(args[0].v, 'gu');
        const out = buf.toString('latin1').replace(re, rep.toString('latin1'));
        const ob = Buffer.from(out, 'latin1');
        return V.vec([...ob].map(x => V.int(BigInt(x), 8, false)));
      }
      case 'time.monotonic_ms': {
        return V.int(BigInt(Math.floor(performance.now())), 64, true);
      }
      case 'time.date_parts': {
        const d = new Date(Number(args[0].v));
        const obj = new Map([
          ['year', V.json('num', d.getFullYear())],
          ['month', V.json('num', d.getMonth() + 1)],
          ['day', V.json('num', d.getDate())],
          ['hour', V.json('num', d.getHours())],
          ['min', V.json('num', d.getMinutes())],
          ['sec', V.json('num', d.getSeconds())],
          ['weekday', V.json('num', d.getDay() === 0 ? 7 : d.getDay())],
        ]);
        return V.json('obj', obj);
      }
      case 'time.format_iso': {
        const d = new Date(Number(args[0].v));
        const p2 = (x) => String(x).padStart(2, '0');
        return V.str(d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate())
          + 'T' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds()));
      }
      case 'time.parse_iso': {
        const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(args[0].v.trim());
        if (!m) return V.enumv('builtin-res', 'Err', [V.str('不是有效的 ISO 日期时间: ' + args[0].v)]);
        const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0));
        if (Number.isNaN(d.getTime())) return V.enumv('builtin-res', 'Err', [V.str('日期超出范围: ' + args[0].v)]);
        return V.enumv('builtin-res', 'Ok', [V.int(BigInt(d.getTime()), 64, true)]);
      }
      // 密码学哈希(v0.34;安全工具之北支柱 6 第一块):node:crypto 桥接,hex 输出小写
      case 'crypto.md5': return V.str(nodeCrypto.createHash('md5').update(args[0].v, 'utf8').digest('hex'));
      case 'crypto.sha1': return V.str(nodeCrypto.createHash('sha1').update(args[0].v, 'utf8').digest('hex'));
      case 'crypto.sha256': return V.str(nodeCrypto.createHash('sha256').update(args[0].v, 'utf8').digest('hex'));
      case 'crypto.sha384': return V.str(nodeCrypto.createHash('sha384').update(args[0].v, 'utf8').digest('hex'));
      case 'crypto.sha512': return V.str(nodeCrypto.createHash('sha512').update(args[0].v, 'utf8').digest('hex'));
      // HMAC(v0.35):(key, msg) → hex
      case 'crypto.hmac_md5': return V.str(nodeCrypto.createHmac('md5', args[0].v).update(args[1].v, 'utf8').digest('hex'));
      case 'crypto.hmac_sha1': return V.str(nodeCrypto.createHmac('sha1', args[0].v).update(args[1].v, 'utf8').digest('hex'));
      case 'crypto.hmac_sha256': return V.str(nodeCrypto.createHmac('sha256', args[0].v).update(args[1].v, 'utf8').digest('hex'));
      case 'crypto.hmac_sha384': return V.str(nodeCrypto.createHmac('sha384', args[0].v).update(args[1].v, 'utf8').digest('hex'));
      case 'crypto.hmac_sha512': return V.str(nodeCrypto.createHmac('sha512', args[0].v).update(args[1].v, 'utf8').digest('hex'));
      // AES-256-CBC(v0.36;支柱 6):key = 恰好 32 字节的 UTF-8 串;输出 = IV(16B 随机)+ 密文;
      // 无认证(CBC 无 HMAC 时可被篡改)——防篡改请组合 hmac_sha256(key, data),文档明示
      case 'crypto.aes256_encrypt': {
        const key = Buffer.from(args[0].v, 'utf8');
        if (key.length !== 32) {
          return V.enumv('builtin-res', 'Err', [V.str(`aes256_encrypt:key 必须恰好 32 字节(AES-256),得到 ${key.length}`)]);
        }
        const iv = nodeCrypto.randomBytes(16);
        const cipher = nodeCrypto.createCipheriv('aes-256-cbc', key, iv);
        const ct = Buffer.concat([cipher.update(args[1].v, 'utf8'), cipher.final()]);
        const out = Buffer.concat([iv, ct]);
        return V.enumv('builtin-res', 'Ok', [V.vec([...out].map(b => V.int(BigInt(b), 8, false)))]);
      }
      case 'crypto.aes256_decrypt': {
        const key = Buffer.from(args[0].v, 'utf8');
        if (key.length !== 32) {
          return V.enumv('builtin-res', 'Err', [V.str(`aes256_decrypt:key 必须恰好 32 字节(AES-256),得到 ${key.length}`)]);
        }
        const data = this.u8VecToBuf(args[1], span);
        if (!data || data.length < 32 || (data.length - 16) % 16 !== 0) {
          return V.enumv('builtin-res', 'Err', [V.str(`aes256_decrypt:密文长度非法(需 IV 16B + 16 的倍数),得到 ${data ? data.length : '非 Vec[u8]'}`)]);
        }
        try {
          const iv = data.subarray(0, 16);
          const decipher = nodeCrypto.createDecipheriv('aes-256-cbc', key, iv);
          const pt = Buffer.concat([decipher.update(data.subarray(16)), decipher.final()]);
          return V.enumv('builtin-res', 'Ok', [V.str(pt.toString('utf8'))]);
        } catch (e) {
          return V.enumv('builtin-res', 'Err', [V.str('解密失败:密文损坏或密钥错误(padding 校验未通过)')]);
        }
      }
      // AES-256-GCM(v0.37;带认证 AEAD):输出 = nonce(12B 随机)+ auth tag(16B)+ 密文;
      // 解密时认证校验失败(tag 不符/密钥错误/密文被篡改)→ Err——弥补 CBC 无认证的缺口
      case 'crypto.aes256_gcm_encrypt': {
        const key = Buffer.from(args[0].v, 'utf8');
        if (key.length !== 32) {
          return V.enumv('builtin-res', 'Err', [V.str(`aes256_gcm_encrypt:key 必须恰好 32 字节(AES-256),得到 ${key.length}`)]);
        }
        const nonce = nodeCrypto.randomBytes(12);
        const cipher = nodeCrypto.createCipheriv('aes-256-gcm', key, nonce);
        const ct = Buffer.concat([cipher.update(args[1].v, 'utf8'), cipher.final()]);
        const tag = cipher.getAuthTag();
        const out = Buffer.concat([nonce, tag, ct]);
        return V.enumv('builtin-res', 'Ok', [V.vec([...out].map(b => V.int(BigInt(b), 8, false)))]);
      }
      case 'crypto.aes256_gcm_decrypt': {
        const key = Buffer.from(args[0].v, 'utf8');
        if (key.length !== 32) {
          return V.enumv('builtin-res', 'Err', [V.str(`aes256_gcm_decrypt:key 必须恰好 32 字节(AES-256),得到 ${key.length}`)]);
        }
        const data = this.u8VecToBuf(args[1], span);
        if (!data || data.length < 12 + 16) {
          return V.enumv('builtin-res', 'Err', [V.str(`aes256_gcm_decrypt:密文长度非法(需 nonce 12B + tag 16B + 密文,至少 28 字节),得到 ${data ? data.length : '非 Vec[u8]'}`)]);
        }
        try {
          const nonce = data.subarray(0, 12);
          const tag = data.subarray(12, 28);
          const decipher = nodeCrypto.createDecipheriv('aes-256-gcm', key, nonce);
          decipher.setAuthTag(tag);
          const pt = Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
          return V.enumv('builtin-res', 'Ok', [V.str(pt.toString('utf8'))]);
        } catch (e) {
          return V.enumv('builtin-res', 'Err', [V.str('认证失败:密文被篡改、nonce 不符或密钥错误(GCM tag 校验未通过)')]);
        }
      }
      // 二进制显式字节序(v0.35;安全工具之北支柱 1):pack 值域超限 = 不变量破坏 → panic;
      // unpack 越界/短缓冲 = 数据驱动错误 → Err;u64 读数 ≥ 2^63 按补码位型转 i64(与 fmt.hex 对称)
      case 'bin.pack_u16_le': return this.binPack(args[0].v, 2, 'le', 16);
      case 'bin.pack_u16_be': return this.binPack(args[0].v, 2, 'be', 16);
      case 'bin.pack_u32_le': return this.binPack(args[0].v, 4, 'le', 32);
      case 'bin.pack_u32_be': return this.binPack(args[0].v, 4, 'be', 32);
      case 'bin.pack_u64_le': return this.binPack(args[0].v, 8, 'le', 64);
      case 'bin.pack_u64_be': return this.binPack(args[0].v, 8, 'be', 64);
      case 'bin.unpack_u16_le': return this.binUnpack(args[0], args[1].v, 2, 'le', false, span);
      case 'bin.unpack_u16_be': return this.binUnpack(args[0], args[1].v, 2, 'be', false, span);
      case 'bin.unpack_u32_le': return this.binUnpack(args[0], args[1].v, 4, 'le', false, span);
      case 'bin.unpack_u32_be': return this.binUnpack(args[0], args[1].v, 4, 'be', false, span);
      case 'bin.unpack_u64_le': return this.binUnpack(args[0], args[1].v, 8, 'le', true, span);
      case 'bin.unpack_u64_be': return this.binUnpack(args[0], args[1].v, 8, 'be', true, span);
      case 'rand.u64': {
        this.randStep();
        const hi = this.randState;
        this.randStep();
        const lo = this.randState & 0xFFFFFFFFn;
        return V.int((hi << 32n) | lo, 64, false);
      }
      case 'rand.f64': {
        this.randStep();
        return V.float(Number(this.randState) / 4294967296, 64);
      }
      case 'rand.range': {
        const lo = BigInt(args[0].v), hi = BigInt(args[1].v);
        if (hi <= lo) throw new Panic('M4001', 'rand.range 要求 lo < hi', span);
        this.randStep();
        const r = this.randState & 0x7FFFFFFFFFFFFFFFn;
        return V.int(lo + (r % (hi - lo)), 64, true);
      }
      case 'rand.seed': {
        this.randState = BigInt(args[0].v) & 0xFFFFFFFFn;
        return UNIT;
      }
      case 'time.sleep': {
        const ms = Number(args[0].v);
        if (Number.isFinite(ms) && ms > 0) {
          // v0.60(#53):阻塞内建受 --max-ms 钳制——等待时长钳到剩余配额(配额已尽不等待,
          // 直接熔断检查),醒来立即 checkTimeQuota → M4012;不再绕过墙钟轮询
          const rem = this.remainingMs();
          if (rem <= 0) this.checkTimeQuota(span);
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, Math.min(ms, rem)));
          this.checkTimeQuota(span);
        }
        return UNIT;
      }
      default:
        throw new Panic('M4001', `内部错误:std.${modName}.${fnName} 未实现`, span);
    }
  }

  // Ming JSON 兼容值 → Json 值(stringify 的输入;检查器已静态校验兼容)
  toMingJson(v) {
    switch (v.t) {
      case 'json': return v;
      case 'int': return V.json('num', Number(v.v));
      case 'float': return V.json('num', v.v);
      case 'bool': return V.json('bool', v.v);
      case 'str': return V.json('str', v.v);
      case 'vec': return V.json('arr', v.a.map(x => this.toMingJson(x)));
      case 'tuple': return V.json('arr', v.a.map(x => this.toMingJson(x)));
      case 'map': {
        const m = new Map();
        for (const [k, val] of v.m) m.set(String(k), this.toMingJson(val));
        return V.json('obj', m);
      }
      case 'enum': {
        // Option[T]:None → null,Some → 内值
        if (v.def === 'builtin-opt') {
          return v.tag === 'Some' ? this.toMingJson(v.vals[0]) : V.json('null', null);
        }
        return V.json('null', null);
      }
      default: return V.json('null', null);
    }
  }

  // Json 方法(recv.t === 'json')。审查 B1(b):污 Json 接收者的投影链标记包装——
  // as_str 新建 str 打标;get/at 载荷(Json 子树,父已污、子树只经污上下文可达,
  // 向下打标一致)与 as_arr 元素打标;as_bool/as_num 净标量不触碰(ADR-004 清单 9)。
  jsonMethodImpl(recv, name, args, span) {
    const r = this.jsonMethodImplInner(recv, name, args, span);
    if (recv.__taint && r) {
      if (r.t === 'str') r.__taint = true;
      else if (r.t === 'enum' && r.def === 'builtin-opt' && r.tag === 'Some') {
        const p = r.vals[0];
        if (p?.t === 'str' || p?.t === 'json') p.__taint = true;
        else if (p?.t === 'vec') for (const x of p.a) { if (x.t === 'json') x.__taint = true; }
      }
    }
    return r;
  }

  jsonMethodImplInner(recv, name, args, span) {
    const j = recv;
    switch (name) {
      case 'is_null': return V.bool(j.kind === 'null');
      case 'is_bool': return V.bool(j.kind === 'bool');
      case 'is_num': return V.bool(j.kind === 'num');
      case 'is_str': return V.bool(j.kind === 'str');
      case 'is_arr': return V.bool(j.kind === 'arr');
      case 'is_obj': return V.bool(j.kind === 'obj');
      case 'as_bool': return j.kind === 'bool' ? V.enumv('builtin-opt', 'Some', [V.bool(j.v)]) : V.enumv('builtin-opt', 'None', []);
      case 'as_num': return j.kind === 'num' ? V.enumv('builtin-opt', 'Some', [V.float(j.v)]) : V.enumv('builtin-opt', 'None', []);
      case 'as_str': return j.kind === 'str' ? V.enumv('builtin-opt', 'Some', [V.str(j.v)]) : V.enumv('builtin-opt', 'None', []);
      case 'as_arr': return j.kind === 'arr' ? V.enumv('builtin-opt', 'Some', [V.vec(j.v.slice())]) : V.enumv('builtin-opt', 'None', []);
      case 'as_obj': {
        if (j.kind !== 'obj') return V.enumv('builtin-opt', 'None', []);
        // 副本键保持裸形态(同 normKey 口径):Ming Map 的键存原始 string/bigint/bool/number,
        // get/has/delete 经 normKey 归一、keys/items 经 keyValue 还原;此前误存 Ming 包装值
        // (V.str(k))导致 get/has 对存在的键查不到、keys() 双重包装([object Object])。
        const m = new Map();
        for (const [k, val] of j.v) m.set(k, val);
        return V.enumv('builtin-opt', 'Some', [V.map(m)]);
      }
      case 'get': {
        if (j.kind !== 'obj') return V.enumv('builtin-opt', 'None', []);
        const k = args[0].v;
        return j.v.has(k) ? V.enumv('builtin-opt', 'Some', [j.v.get(k)]) : V.enumv('builtin-opt', 'None', []);
      }
      case 'at': {
        if (j.kind !== 'arr') return V.enumv('builtin-opt', 'None', []);
        const i = Number(args[0].v);
        if (!Number.isInteger(i) || i < 0 || i >= j.v.length) return V.enumv('builtin-opt', 'None', []);
        return V.enumv('builtin-opt', 'Some', [j.v[i]]);
      }
      case 'eq': return V.bool(jsonEquals(j, args[0]));
      // v1.5(ADR-016 §2.2):stringify_untrusted 投影表方法形式(模块形式在 callStd)。
      // 与 stringify 同编码;污接收者的 str 结果打标由 jsonMethodImpl 包装器统一承担
      // (净接收者 → 净 str,不触碰)。
      case 'stringify_untrusted': return V.str(jsonWrite(j));
      default:
        throw new Panic('M4001', `内部错误:Json.${name}`, span);
    }
  }

  // 进程内不可抢占边界(plan §4.4.4 任务 3;文档由 CLI agent 落 GUIDE):stdin 同步读阻塞
  // 期间主线程无法执行任何熔断检查,--max-ms 对它不生效
  readLine() {
    if (!this.stdinLoaded) {
      if (this.stdin === null) {
        try { this.stdin = nodeFs.readFileSync(0, 'utf8'); } catch { this.stdin = ''; }
      }
      this.stdinLoaded = true;
    }
    if (this.stdinPos >= this.stdin.length) return '';
    let nl = this.stdin.indexOf('\n', this.stdinPos);
    let line;
    if (nl === -1) { line = this.stdin.slice(this.stdinPos); this.stdinPos = this.stdin.length; }
    else { line = this.stdin.slice(this.stdinPos, nl); this.stdinPos = nl + 1; }
    return line.replace(/\r$/, '');
  }

  // ---------- 外部进程(v0.24):worker 同步化 ----------
  procExec(cmd, argsV, span) {
    const CAP = 10 * 1024 * 1024;
    const sab = new SharedArrayBuffer(8 + CAP);
    const argList = argsV.a.map(x => x.v);
    const workerCode = [
      "import { workerData, parentPort } from 'node:worker_threads';",
      "import * as cp from 'node:child_process';",
      'try {',
      "    cp.execFile(workerData.cmd, workerData.args, { timeout: 55000, maxBuffer: workerData.cap, encoding: 'utf8' }, (err, stdout, stderr) => {",
      '      const code = err && typeof err.code === "number" ? err.code : (err ? -1 : 0);',
      '      const payload = { ok: true, exit: code, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") };',
      '      if (err && err.killed) payload.ok = false;',
      '      const bytes = Buffer.from(JSON.stringify(payload), "utf8").slice(0, workerData.cap);',
      '      Buffer.from(workerData.sab).set(bytes, 8);',
      '      const i32 = new Int32Array(workerData.sab);',
      '      Atomics.store(i32, 1, bytes.length);',
      '      Atomics.store(i32, 0, 1);',
      '      Atomics.notify(i32, 0);',
      '    });',
      '} catch (e) {',
      '    const bytes = Buffer.from(JSON.stringify({ ok: true, exit: -1, stdout: "", stderr: String(e.message) }), "utf8");',
      '    Buffer.from(workerData.sab).set(bytes, 8);',
      '    const i32 = new Int32Array(workerData.sab);',
      '    Atomics.store(i32, 1, bytes.length);',
      '    Atomics.store(i32, 0, 1);',
      '    Atomics.notify(i32, 0);',
      '}',
    ].join('\n');
    let worker;
    try {
      worker = new Worker(workerCode, { eval: true, workerData: { sab, cap: CAP, cmd, args: argList } });
    } catch (e) {
      return V.enumv('builtin-res', 'Err', [V.str('无法启动 exec worker: ' + e.message)]);
    }
    const int32 = new Int32Array(sab);
    // v0.60(#53):等待钳到剩余墙钟配额——配额已尽直接熔断(M4012)不等待,唤醒后再查一次;
    // worker 内部 55s 超时不动:子进程自身有界,主线程侧配额负责全局墙钟(文档边界)
    const rem = this.remainingMs();
    if (rem <= 0) this.checkTimeQuota(span);
    const wr = Atomics.wait(int32, 0, 0, Math.max(0, Math.min(60000, rem)));
    this.checkTimeQuota(span);
    if (wr === 'timed-out') {
      worker.terminate();
      return V.enumv('builtin-res', 'Err', [V.str('exec 超时(60s): ' + cmd)]);
    }
    const len = Atomics.load(int32, 1);
    const text = len > 0 ? Buffer.from(sab, 8, len).toString('utf8') : '';
    let parsed;
    try { parsed = JSON.parse(text); } catch {
      return V.enumv('builtin-res', 'Err', [V.str('exec:结果损坏')]);
    }
    if (parsed.exit === -1 && parsed.stderr) {
      return V.enumv('builtin-res', 'Err', [V.str('命令不存在或无法执行: ' + parsed.stderr)]);
    }
    // v0.60(#52):子进程输出按 stdout+stderr 字符数计费(外部输入边界;仅 Ok 组装处一次)
    this.chargeAllocBytes(parsed.stdout.length + parsed.stderr.length, span);
    return V.enumv('builtin-res', 'Ok', [V.tuple([
      V.int(BigInt(parsed.exit)),
      taintStr(V.str(parsed.stdout)), // v1.0.0-rc.2(ADR-012):污源标记
      taintStr(V.str(parsed.stderr)),
    ])]);
  }

  // v0.32 发布期门禁:动态熔断
  // 内存配额:累计分配口径(估算,非 RSS)——Vec/Map 按元素、str 按字符计费;超限 M4011
  // v0.60(#52)计费原则:计费点 = 值创建(Vec/Map 字面量、push/extend、str 拼接/repeat/join)
  // + 外部输入边界(fs/stdin/proc/net 结果);派生值(deepCopy、json.parse、re.*、wasm 参数搬运)
  // 不重复计费。单位口径:文件按字节、字符串按 UTF-16 长度、Vec 按元素——配额是累计分配
  // 估算(沿用 v0.32 既有口径,不新增单位)。
  chargeAllocBytes(n, span) {
    if (n <= 0) return;
    this.allocBytes += n;
    // ADR-034:只读观测(opt-in)。必须在 > maxAlloc 抛 Panic 之前记录,使 failure 与
    // M4011 诊断同源(同 span、同 attempted = 越限时累计分配值);不改判定与异常文本。
    if (this.allocTrace) recordAlloc(this.allocTrace, n, span, this.allocBytes, this.maxAlloc);
    if (this.allocBytes > this.maxAlloc) {
      throw new Panic('M4011', `内存配额超限:累计分配 ${this.allocBytes} 超过上限 ${this.maxAlloc}(用 --max-alloc 调整)`, span);
    }
  }

  // v0.60(#53):剩余墙钟配额——阻塞内建(sleep/exec/join/http)等待前钳制用;无配额 → Infinity
  remainingMs() {
    return this.maxMs === Infinity ? Infinity : this.maxMs - (Date.now() - this.runStart);
  }

  // 时间熔断:墙钟超限 M4012(调用方按步数取模轮询,避免每步 Date.now 开销;
  // v0.60(#53)起阻塞内建的等待点在等待前后显式检查,不再绕过轮询)
  // v0.60(#53):比较用 >=——阻塞等待钳到剩余配额后恰在上限边界唤醒,严格 > 会因
  // Date.now 毫秒取整在"恰好 == 上限"处漏报;达到上限即熔断(自旋轮询路径无观察差异)
  checkTimeQuota(span) {
    if (this.maxMs !== Infinity && Date.now() - this.runStart >= this.maxMs) {
      throw new Panic('M4012', `执行时间超过上限 ${this.maxMs}ms(用 --max-ms 调整)`, span);
    }
  }

  // std.log 输出(v0.28):达到阈值才写 stderr;日志只影响诊断流,不影响程序值
  logEmit(level, name, msg) {
    if (level >= this.logLevel) this.errOut.write('[' + name + '] ' + msg + '\n');
    return UNIT;
  }

  reCompile(pattern, flags) {
    const key = pattern + '\u0000' + flags;
    let re = this.reCache?.get(key);
    if (!re) {
      try { re = new RegExp(pattern, flags); }
      catch (e) { throw new Panic('M4001', '非法正则 pattern: ' + String(e.message), null); }
      this.reCache?.set(key, re);
    }
    return re;
  }

  cachedRe(pattern, flags) {
    const key = pattern + '\u0000' + flags;
    let re = this.reCache?.get(key);
    if (!re) {
      try { re = new RegExp(pattern, flags); }
      catch (e) { throw new Panic('M4001', '非法正则 pattern: ' + String(e.message), null); }
      this.reCache?.set(key, re);
    }
    return re;
  }

  randStep() {
    this.randState = (this.randState + 0x6D2B79F5n) & 0xFFFFFFFFn;
    let t = this.randState;
    t = ((t ^ (t >> 15n)) * (t | 1n)) & 0xFFFFFFFFn;
    t = (t ^ (t + ((t ^ (t >> 7n)) * (t | 61n)))) & 0xFFFFFFFFn;
    this.randState = (t ^ (t >> 14n)) & 0xFFFFFFFFn;
  }

  // ---------- 结构化并发(v0.14)----------
  // spawn(函数值, 参数?) → Join[T]:子任务在隔离子 VM(worker)中运行;
  // join(句柄) → Result[T, str]:Atomics 阻塞等待。深拷贝边界 = wire 序列化。
  syncSpawn(args, span) {
    const fnVal = args[0];
    // fnref(树引擎/模块函数值)与 vclose(VM 字节码 LDFN)两种形态;闭包拒绝
    let fnName, modFile;
    if (fnVal && fnVal.t === 'fnref') {
      fnName = fnVal.entry.decl.name;
      modFile = fnVal.mod.file;
    } else if (fnVal && fnVal.t === 'vclose' && this.compiled) {
      const wf = this.compiled.functions[fnVal.fnIdx];
      if (!wf || wf.local || wf.name === '<闭包>') throw new Panic('M4001', 'spawn 目标必须是模块级命名函数,不能是闭包', span);
      fnName = wf.entry.decl.name;
      modFile = wf.modFile;
    } else if (fnVal && fnVal.t === 'localfn') {
      // v0.59(#44):本地函数作值传给 spawn——与 VM(vclose wf.local)同一消息
      throw new Panic('M4001', 'spawn 目标必须是模块级命名函数,不能是闭包', span);
    } else {
      throw new Panic('M4001', '内部错误:spawn 目标必须是模块命名函数值', span);
    }
    const entryPath = this.check.entry.absPath ?? this.check.entry.file;
    const argWires = args.slice(1).map(a => vToWire(a));
    const argWire = JSON.stringify(argWires); // JSON 数组(每参一个 wire)
    if (argWire.length > 32 * 1024 * 1024) {
      throw new Panic('M4001', 'spawn 参数序列化超过 32MB 上限', span);
    }
    const CAP = 32 * 1024 * 1024;
    const sab = new SharedArrayBuffer(8 + CAP);
    const workerCode = this.syncWorkerCode();
    let worker;
    try {
      worker = new Worker(workerCode, {
        eval: true,
        workerData: {
          sab, cap: CAP, argWire,
          fnName, modFile, entryPath,
          checkerUrl: SRC_URL('checker.js'),
          vmUrl: SRC_URL('vm.js'),
          interpUrl: SRC_URL('interp.js'),
          maxSteps: this.maxSteps === Infinity ? 500_000_000 : this.maxSteps,
          maxAlloc: this.maxAlloc,
          maxMs: this.maxMs === Infinity ? 3_600_000 : this.maxMs,
        },
      });
    } catch (e) {
      throw new Panic('M4001', '无法启动子任务 worker: ' + e.message, span);
    }
    const id = ++this.syncTaskSeq;
    this.syncTasks.set(id, { sab, worker });
    if (this.syncScopeStack.length) this.syncScopeStack[this.syncScopeStack.length - 1].tasks.push(id);
    return V.handle(id);
  }

  // spawn_all(fn, Vec[T]) -> Vec[Result[R, str]]:批量并行,接口不暴露句柄(与线性纪律自洽)
  syncSpawnAll(args, span) {
    const fnVal = args[0];
    const listV = args[1];
    let fnName, modFile;
    if (fnVal && fnVal.t === 'fnref') {
      fnName = fnVal.entry.decl.name;
      modFile = fnVal.mod.file;
    } else if (fnVal && fnVal.t === 'vclose' && this.compiled) {
      const wf = this.compiled.functions[fnVal.fnIdx];
      if (!wf || wf.local || wf.name === '<闭包>') throw new Panic('M4001', 'spawn_all 目标必须是模块级命名函数', span);
      fnName = wf.entry.decl.name;
      modFile = wf.modFile;
    } else if (fnVal && fnVal.t === 'localfn') {
      // v0.59(#44):本地函数作值传给 spawn_all——与 VM(vclose wf.local)同一消息
      throw new Panic('M4001', 'spawn_all 目标必须是模块级命名函数', span);
    } else {
      throw new Panic('M4001', '内部错误:spawn_all 目标必须是模块命名函数值', span);
    }
    const entryPath = this.check.entry.absPath ?? this.check.entry.file;
    const results = [];
    const tasks = [];
    for (const item of listV.a) {
      const argWire = JSON.stringify([vToWire(item)]);
      const CAP = 32 * 1024 * 1024;
      const sab = new SharedArrayBuffer(8 + CAP);
      const workerCode = this.syncWorkerCode();
      let worker;
      try {
        worker = new Worker(workerCode, {
          eval: true,
          workerData: {
            sab, cap: CAP, argWire, fnName, modFile, entryPath,
            checkerUrl: SRC_URL('checker.js'),
            vmUrl: SRC_URL('vm.js'),
            interpUrl: SRC_URL('interp.js'),
            maxSteps: this.maxSteps === Infinity ? 500_000_000 : this.maxSteps,
            maxAlloc: this.maxAlloc,
            maxMs: this.maxMs === Infinity ? 3_600_000 : this.maxMs,
          },
        });
      } catch (e) {
        tasks.push({ sab: null, worker: null, failed: e.message });
        continue;
      }
      tasks.push({ sab, worker });
    }
    // 启动完毕后逐个等待(后面的任务在等待前面时已并行运行)
    // v0.83(N-60.1):terminate 先于熔断检查 + finally 收割——M4012(或子任务 panic)中止
    // 循环时,当前任务与尚未轮到的任务都不再泄漏运行中 worker(库/REPL 场景)。
    // wait 返回即两态:'ok' = 结果已写入 SAB 且 worker 自然结束(terminate 无害,SAB 是
    // 共享内存读回不受影响);'timed-out' = 仍在运行(本就应硬杀)。观察面(panic 码/消息/
    // 退出码/输出)逐字不变——只把 terminate 的时序从"检查之后"挪到"检查之前"。
    try {
      for (const task of tasks) {
        if (task.failed) { results.push(V.enumv('builtin-res', 'Err', [V.str('无法启动子任务 worker: ' + task.failed)])); continue; }
        const int32 = new Int32Array(task.sab);
        // v0.60(#53):每次等待都钳到剩余墙钟配额,唤醒后熔断检查(M4012)——批量 join 不再绕过 --max-ms
        const wr = Atomics.wait(int32, 0, 0, Math.max(0, Math.min(120000, this.remainingMs())));
        try { task.worker.terminate(); } catch { /* 已退出 */ }
        this.checkTimeQuota(span);
        if (wr === 'timed-out') {
          results.push(V.enumv('builtin-res', 'Err', [V.str('join 超时(120s)')]));
          continue;
        }
        const len = Atomics.load(int32, 1);
        const text = len > 0 ? Buffer.from(task.sab, 8, len).toString('utf8') : '';
        try {
          const parsed = JSON.parse(text);
          if (!parsed.ok) results.push(V.enumv('builtin-res', 'Err', [V.str(String(parsed.error))]));
          else results.push(V.enumv('builtin-res', 'Ok', [wireToV(parsed.value)]));
        } catch {
          results.push(V.enumv('builtin-res', 'Err', [V.str('join:子任务结果损坏')]));
        }
      }
    } finally {
      for (const t of tasks) {
        if (!t.failed) { try { t.worker.terminate(); } catch { /* 已退出/已终止 */ } }
      }
    }
    return V.vec(results);
  }

  // worker 启动代码抽出共用(spawn / spawn_all)
  syncWorkerCode() {
    return [
      "import { workerData, parentPort } from 'node:worker_threads';",
      "import * as nodeFs from 'node:fs';",
      'try {',
      "  const { Checker } = await import(workerData.checkerUrl);",
      "  const { VMInterp } = await import(workerData.vmUrl);",
      "  const { wireToV, vToWire, driveTreeGen } = await import(workerData.interpUrl);",
      "  const src = nodeFs.readFileSync(workerData.entryPath, 'utf8');",
      "  const checker = new Checker(workerData.entryPath, () => src);",
      '  const result = checker.run();',
      "  const errs = result.diags.filter(d => d.severity === 'error');",
      "  if (errs.length) throw new Error('子任务编译失败: ' + errs[0].message);",
      '  let target = null;',
      '  for (const m of result.modules) {',
      "    if (workerData.modFile && m.file !== workerData.modFile) continue;",
      "    const e = m.items.get(workerData.fnName);",
      "    if (e?.kind === 'fn') { target = { m, e }; break; }",
      '  }',
      '  if (!target) {',
      '    for (const m of result.modules) {',
      "      const e = m.items.get(workerData.fnName);",
      "      if (e?.kind === 'fn') { target = { m, e }; break; }",
      '    }',
      '  }',
      "  if (!target) throw new Error('子任务找不到函数 ' + workerData.fnName);",
      '  const interp = new VMInterp(result, { capture: true, maxSteps: workerData.maxSteps, maxAlloc: workerData.maxAlloc, maxMs: workerData.maxMs });',
      '  const argv = JSON.parse(workerData.argWire).map(wireToV);',
      // v1.26.0(ADR-033):基类 callUser 已是**生成器** —— 子任务里必须驱动到完成
      // (子任务不装宿主端口表,故不会挂起;真挂起 = M4024 由 driveTreeGen 具名抛出)。
      '  const ret = driveTreeGen(interp, interp.callUser(target.m, target.e, null, argv, target.e.decl?.span ?? null));',
      "  const out = JSON.stringify({ ok: true, value: vToWire(ret) });",
      '  flush(workerData, out);',
      '} catch (e) {',
      "  const isPanic = e && typeof e.code === 'string' && Array.isArray(e.stack);",
      '  const out = JSON.stringify({',
      '    ok: false,',
      '    error: String(e?.message ?? e),',
      "    code: isPanic ? e.code : 'M4001',",
      '    stack: isPanic ? e.stack.map(f => ({ name: f.name, file: f.span?.file ?? "?", line: f.span?.line ?? 0, col: f.span?.col ?? 0 })) : [],',
      '  });',
      '  try { flush(workerData, out); } catch { }',
      '}',
      'function flush(wd, text) {',
      '  const bytes = Buffer.from(text, "utf8");',
      '  const capped = bytes.slice(0, wd.cap);',
      '  Buffer.from(wd.sab).set(capped, 8);',
      '  const i32 = new Int32Array(wd.sab);',
      '  Atomics.store(i32, 1, capped.length);',
      '  Atomics.store(i32, 0, 1);',
      '  Atomics.notify(i32, 0);',
      "  parentPort.postMessage('done');",
      '}',
    ].join('\n');
  }

  syncJoin(args, span) {
    const h = args[0];
    if (!h || h.t !== 'handle') throw new Panic('M4001', '内部错误:join 目标必须是句柄', span);
    const task = this.syncTasks.get(h.id);
    if (!task) {
      return V.enumv('builtin-res', 'Err', [V.str('join:句柄 #' + h.id + ' 不存在或已 join 过')]);
    }
    if (task.cancelled) {
      this.syncTasks.delete(h.id);
      return V.enumv('builtin-res', 'Err', [V.str('任务已取消: #' + h.id)]);
    }
    this.syncTasks.delete(h.id);
    const int32 = new Int32Array(task.sab);
    // v0.60(#53):等待钳到剩余墙钟配额,唤醒后熔断检查(M4012)——阻塞 join 不再绕过 --max-ms
    const wr = Atomics.wait(int32, 0, 0, Math.max(0, Math.min(120000, this.remainingMs())));
    // v0.83(N-60.1):先 terminate 再熔断检查(与 syncSpawnAll 同口径)——M4012 抛出路径
    // 不再泄漏运行中 worker;'ok' 态 terminate 无害(结果已写入 SAB),观察面逐字不变。
    try { task.worker.terminate(); } catch { /* 已退出 */ }
    this.checkTimeQuota(span);
    if (wr === 'timed-out') {
      return V.enumv('builtin-res', 'Err', [V.str('join 超时(120s):任务 #' + h.id)]);
    }
    const len = Atomics.load(int32, 1);
    const text = len > 0 ? Buffer.from(task.sab, 8, len).toString('utf8') : '';
    let parsed;
    try { parsed = JSON.parse(text); } catch { return V.enumv('builtin-res', 'Err', [V.str('join:子任务结果损坏: ' + text.slice(0, 200))]); }
    if (!parsed.ok) return V.enumv('builtin-res', 'Err', [V.str(String(parsed.error))]);
    try {
      return V.enumv('builtin-res', 'Ok', [wireToV(parsed.value)]);
    } catch (e) {
      return V.enumv('builtin-res', 'Err', [V.str('join:结果反序列化失败 ' + e.message)]);
    }
  }

  // Vec[u8] → Buffer(v0.36);非 u8 字节返回 null(调用方决定 panic/Err)
  u8VecToBuf(val, span) {
    if (!val || val.t !== 'vec') throw new Panic('M4001', '内部错误:期望 Vec[u8]', span);
    const buf = Buffer.alloc(val.a.length);
    for (let i = 0; i < val.a.length; i++) {
      const el = val.a[i];
      if (el.t !== 'int' || el.v < 0n || el.v > 255n) return null;
      buf[i] = Number(el.v);
    }
    return buf;
  }

  // 显式字节序打包(v0.35):值域超限 = 不变量破坏 → panic;bits 为位型宽度
  binPack(val, size, order, bits) {
    const v = BigInt(val);
    if (bits < 64) {
      const max = (1n << BigInt(bits)) - 1n;
      if (v < 0n || v > max) {
        throw new Panic('M4001', `pack_u${bits}_${order}:值 ${v} 超出 u${bits} 范围(0..${max});需要截断请显式 as`, null);
      }
    }
    // bits=64:任意 i64 按 u64 补码位型(与 fmt.hex/bin 对称)
    const buf = Buffer.alloc(size);
    const big = BigInt.asUintN(64, v);
    for (let i = 0; i < size; i++) {
      const byte = order === 'le' ? (big >> BigInt(8 * i)) & 0xffn : (big >> BigInt(8 * (size - 1 - i))) & 0xffn;
      buf[i] = Number(byte);
    }
    return V.vec([...buf].map(x => V.int(BigInt(x), 8, false)));
  }

  // 显式字节序解包(v0.35):越界/短缓冲 → Err;u64 读数按补码位型转 i64(wrap64=true)
  binUnpack(val, off, size, order, wrap64, span) {
    if (!val || val.t !== 'vec') return V.enumv('builtin-res', 'Err', [V.str('unpack:第一个参数必须是 Vec[u8]')]);
    const offN = Number(off);
    if (!Number.isInteger(offN) || offN < 0 || offN + size > val.a.length) {
      return V.enumv('builtin-res', 'Err', [V.str(`unpack:偏移越界(需 [${offN}, ${offN + size}),长度 ${val.a.length})`)]);
    }
    let big = 0n;
    for (let i = 0; i < size; i++) {
      const el = val.a[offN + i];
      if (el.t !== 'int' || el.v < 0n || el.v > 255n) {
        return V.enumv('builtin-res', 'Err', [V.str(`unpack:字节 #${offN + i} 不在 u8 范围`)]);
      }
      const b = BigInt(el.v);
      big = order === 'le' ? (big | (b << BigInt(8 * i))) : ((big << 8n) | b);
    }
    if (wrap64) big = BigInt.asIntN(64, big);
    return V.enumv('builtin-res', 'Ok', [V.int(big, 64, true)]);
  }

  // Vec[u8] → 写文件(v0.31 二进制雏形);返回 null = 成功,string = 错误消息
  u8VecToFile(path, val, mode) {
    if (!val || val.t !== 'vec') return 'write_bytes:第二个参数必须是 Vec[u8]';
    const buf = Buffer.alloc(val.a.length);
    for (let i = 0; i < val.a.length; i++) {
      const el = val.a[i];
      if (el.t !== 'int' || el.v < 0n || el.v > 255n) return 'write_bytes:元素 #' + i + ' 不在 u8 范围(0-255)';
      buf[i] = Number(el.v);
    }
    if (buf.length > 8 * 1024 * 1024) return 'write_bytes:超过 8MB 单文件上限';
    try {
      if (mode === 'append') nodeFs.appendFileSync(path, buf);
      else nodeFs.writeFileSync(path, buf);
      return null;
    } catch (e) {
      return String(e.message);
    }
  }

  // join_detailed(v0.30 错误链;v0.31 可选超时):Ok 与 join 相同;Err → Json {code, message, stack}——
  // 子任务 panic 的错误码与 Ming 层调用栈经 wire v2 保留,不再退化为纯消息字符串。
  // 超时:Err 码 M4010(任务超时),任务被硬杀(terminate)且句柄失效;cancel 后:Err M4010"任务已取消"。
  syncJoinDetailed(args, span) {
    const h = args[0];
    if (!h || h.t !== 'handle') throw new Panic('M4001', '内部错误:join_detailed 目标必须是句柄', span);
    let timeoutMs = 120000;
    if (args.length > 1) {
      timeoutMs = Number(args[1].v);
      if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
        throw new Panic('M4001', 'join_detailed 超时必须为正毫秒,得到: ' + String(args[1]?.v), span);
      }
      timeoutMs = Math.min(timeoutMs, 3_600_000);
    }
    const task = this.syncTasks.get(h.id);
    if (!task) {
      return V.enumv('builtin-res', 'Err', [this.panicInfoJson('M4001', 'join_detailed:句柄 #' + h.id + ' 不存在或已 join 过', [])]);
    }
    if (task.cancelled) {
      this.syncTasks.delete(h.id);
      return V.enumv('builtin-res', 'Err', [this.panicInfoJson('M4010', '任务已取消: #' + h.id, [])]);
    }
    this.syncTasks.delete(h.id);
    const int32 = new Int32Array(task.sab);
    // v0.60(#53):显式用户超时与剩余墙钟配额取小;唤醒后熔断检查(M4012)——配额先尽则熔断,
    // 否则维持 M4010 任务超时语义不变
    const wr = Atomics.wait(int32, 0, 0, Math.max(0, Math.min(timeoutMs, this.remainingMs())));
    // v0.83(N-60.1):先 terminate 再熔断检查(与 syncJoin 同口径)——M4012 抛出路径不再
    // 泄漏运行中 worker;同时补齐正常返回路径的显式收割(原版仅超时路径 terminate)。
    try { task.worker.terminate(); } catch { /* 已退出 */ }
    this.checkTimeQuota(span);
    if (wr === 'timed-out') {
      return V.enumv('builtin-res', 'Err', [this.panicInfoJson('M4010', 'join_detailed 超时(' + timeoutMs + 'ms):任务 #' + h.id, [])]);
    }
    const len = Atomics.load(int32, 1);
    const text = len > 0 ? Buffer.from(task.sab, 8, len).toString('utf8') : '';
    let parsed;
    try { parsed = JSON.parse(text); } catch {
      return V.enumv('builtin-res', 'Err', [this.panicInfoJson('M4001', 'join_detailed:子任务结果损坏: ' + text.slice(0, 200), [])]);
    }
    if (!parsed.ok) {
      const frames = Array.isArray(parsed.stack) ? parsed.stack : [];
      return V.enumv('builtin-res', 'Err', [this.panicInfoJson(String(parsed.code ?? 'M4001'), String(parsed.error), frames)]);
    }
    try {
      return V.enumv('builtin-res', 'Ok', [wireToV(parsed.value)]);
    } catch (e) {
      return V.enumv('builtin-res', 'Err', [this.panicInfoJson('M4001', 'join_detailed:结果反序列化失败 ' + e.message, [])]);
    }
  }

  // cancel(v0.31):硬杀子任务(terminate,不可捕获);句柄仍被跟踪 → join/join_detailed 得"任务已取消"
  syncCancel(args, span) {
    const h = args[0];
    if (!h || h.t !== 'handle') throw new Panic('M4001', '内部错误:cancel 目标必须是句柄', span);
    const task = this.syncTasks.get(h.id);
    if (!task) return V.bool(false);
    if (!task.cancelled) {
      task.cancelled = true;
      try { task.worker.terminate(); } catch { /* 已退出 */ }
    }
    return V.bool(true);
  }

  // 错误链 Json 形态:{code: str, message: str, stack: Vec[str]("at 名 (file:line:col)")}
  panicInfoJson(code, message, frames) {
    const m = new Map([
      ['code', V.json('str', code)],
      ['message', V.json('str', message)],
      ['stack', V.json('arr', frames.map(f => V.json('str', `at ${f.name} (${f.file}:${f.line}:${f.col})`)))],
    ]);
    return V.json('obj', m);
  }

  // ---------- scoped 并发块(v0.17)----------
  enterSyncScope() {
    const frame = { tasks: [] };
    this.syncScopeStack.push(frame);
    return frame;
  }

  // swallow=true:正在异常展开,子任务错误吞掉;false:正常退出,子任务 panic 向上抛
  // v0.83(N-60.1):terminate 先于熔断检查 + finally 收割——M4012(或子任务 panic)中止
  // 循环时,当前任务与尚未轮到的任务都不再泄漏运行中 worker(库/REPL 场景)。观察面逐字不变。
  exitSyncScope(swallow, span) {
    const frame = this.syncScopeStack.pop();
    if (!frame) return;
    try {
      for (const id of frame.tasks) {
        const task = this.syncTasks.get(id);
        if (!task) continue; // 已显式 join
        if (task.cancelled) { this.syncTasks.delete(id); continue; } // v0.31:已取消的任务不再等待(terminate 后 SAB 永不写)
        this.syncTasks.delete(id);
        const int32 = new Int32Array(task.sab);
        // v0.60(#53):等待钳到剩余墙钟配额,唤醒后熔断检查(M4012)——scoped 收尾不再绕过 --max-ms
        const wr = Atomics.wait(int32, 0, 0, Math.max(0, Math.min(120000, this.remainingMs())));
        try { task.worker.terminate(); } catch { /* 已退出 */ }
        this.checkTimeQuota(span);
        if (wr === 'timed-out') {
          if (!swallow) throw new Panic('M4001', 'scoped 子任务 join 超时(120s)', span);
          continue;
        }
        const len = Atomics.load(int32, 1);
        const text = len > 0 ? Buffer.from(task.sab, 8, len).toString('utf8') : '';
        let parsed;
        try { parsed = JSON.parse(text); } catch { continue; }
        if (!parsed.ok && !swallow) {
          // v0.30 错误链:子任务真实 panic 码透传(不再硬编码 M4001),原始栈作 cause
          const p = new Panic(String(parsed.code ?? 'M4001'), 'scoped 子任务失败: ' + String(parsed.error), span);
          p.cause = {
            code: String(parsed.code ?? 'M4001'),
            message: String(parsed.error),
            stack: Array.isArray(parsed.stack) ? parsed.stack : [],
          };
          throw p;
        }
      }
    } finally {
      // 尚在 syncTasks 的 = 未轮到的任务(cancelled 的 worker 已被 cancel 终止,重杀无害)
      for (const id of frame.tasks) {
        const t = this.syncTasks.get(id);
        if (t && !t.cancelled) { try { t.worker.terminate(); } catch { /* 已退出 */ } }
      }
    }
  }

  drainAllSyncScopes() {
    while (this.syncScopeStack.length) {
      try { this.exitSyncScope(true, null); } catch { /* 吞掉:正在展开 */ }
    }
  }

  // ---------- std.net.serve(v0.62,ADR-001 §5.2 任务 2;worker-per-connection,连接只是传输)----------
  // serve(端口, handler) -> Result[i64, str]:v1 最小 HTTP server。
  // 主线程只做绑定协调与驻留(Atomics.wait,与 join/http_get 同款纪律);accept 线程独占 socket
  // 读写(自带事件循环,绝不阻塞——服务器必须在不被 Atomics 阻塞的线程上 accept);请求 worker
  // 复用 syncWorkerCode 编译/载入管线,每请求一个隔离子 VM(capture:true,print 捕获丢弃——清单 9),
  // 按请求分派(keep-alive 空闲连接不占名额)。裁决参数(清单 6/7/8/15):固定 127.0.0.1 回环、
  // 并发 worker 16 / FIFO 队列 256 / 体上限 8MB / handler 超时 30s(固定)。Err 路径:实参形态
  // 防御(返回 Err 不 panic)/端口非法/绑定失败(EADDRINUSE 等,消息含端口与原因);Ok 路径 v1
  // 不可达(无优雅停机,主线程驻留)——清单 5。零新增 M 码(清单 4)。
  netServe(args, span) {
    const errServe = (msg) => V.enumv('builtin-res', 'Err', [V.str('serve: ' + msg)]);
    if (args.length !== 2) return errServe('需要 2 个参数:serve(端口, handler)');
    const [portV, fnVal] = args;
    // 端口:i64 值形态(小整数驻留为 number,大值落 BigInt) + 1..65535(错误表:端口参数非法 → Err 值)
    let port = null;
    if (portV && portV.t === 'int') {
      const pv = portV.v;
      if ((typeof pv === 'number' && Number.isInteger(pv) && pv >= 1 && pv <= 65535)
        || (typeof pv === 'bigint' && pv >= 1n && pv <= 65535n)) port = Number(pv);
    }
    if (port === null) return errServe('端口非法(需 1..65535 的 i64)');
    // handler:fnref(树引擎)与 vclose(VM 字节码)两种模块级命名函数形态;解析逻辑与 syncSpawn
    // 同款,但按运行面口径非预期形态返回 Err 而非 M4001 panic(任务规格:checker 已保证形态,
    // 此处纯防御)
    let fnName, modFile;
    if (fnVal && fnVal.t === 'fnref') {
      fnName = fnVal.entry.decl.name;
      modFile = fnVal.mod.file;
    } else if (fnVal && fnVal.t === 'vclose' && this.compiled) {
      const wf = this.compiled.functions[fnVal.fnIdx];
      if (!wf || wf.local || wf.name === '<闭包>') return errServe('handler 必须是模块级命名函数,不能是闭包/本地函数');
      fnName = wf.entry.decl.name;
      modFile = wf.modFile;
    } else {
      return errServe('handler 必须是模块级命名函数 fn(Json) -> Json 的引用值');
    }
    const entryPath = this.check.entry.absPath ?? this.check.entry.file;
    const ERR_CAP = 4096;
    // 绑定 SAB 布局:i32[0]=绑定标记(0 待定/1 成功/2 失败) i32[1]=消息字节数 i32[2]=致命标记
    // i32[3]=保留;消息字节从 offset 16 起
    const sab = new SharedArrayBuffer(16 + ERR_CAP);
    let accept;
    try {
      accept = new Worker(this.serveAcceptCode(), {
        eval: true,
        workerData: {
          sab, port, errCap: ERR_CAP,
          reqWorkerCode: this.syncWorkerCode(), // 请求 worker 复用 spawn 的编译/载入管线(清单 6:32MB SAB/请求)
          cap: 32 * 1024 * 1024,
          bodyLimit: 8 * 1024 * 1024, // 清单 7:体上限 8MB(与 http 客户端同款)
          maxWorkers: 16, queueLimit: 256, timeoutMs: 30000, // 清单 6/8:16/256/30s 固定,v1 不暴露旗标
          fnName, modFile, entryPath,
          checkerUrl: SRC_URL('checker.js'),
          vmUrl: SRC_URL('vm.js'),
          interpUrl: SRC_URL('interp.js'),
          maxSteps: this.maxSteps === Infinity ? 500_000_000 : this.maxSteps,
          maxAlloc: this.maxAlloc,
          maxMs: this.maxMs === Infinity ? 3_600_000 : this.maxMs,
        },
      });
    } catch (e) {
      return errServe('无法启动 accept 线程: ' + e.message);
    }
    const i32 = new Int32Array(sab);
    const readMsg = () => {
      const len = Atomics.load(i32, 1);
      return len > 0 ? Buffer.from(sab, 16, len).toString('utf8') : '未知原因';
    };
    // 第 3 层护栏(审查修复 B1):主线程观测 accept 线程死亡——'error'(线程内未捕获异常)
    // 或 'exit' code≠0(异常终止)→ 主线程自写共享内存置致命标记(i32[2]=9,主线程可自写),
    // 驻留循环下一片(≤60s)唤醒后诚实返回 Err,而非悬挂一个死服务。消息只在尚未有致命
    // 标记时写入(不覆盖 accept 线程自身 reportFatal 的消息);localFatal 优先于 SAB 消息,
    // "serve: accept 线程异常终止: …" 与既有兜底("serve: 服务线程异常终止: …")同款可辨。
    let localFatal = null;
    const markAcceptDead = (why) => {
      if (localFatal !== null) return;
      localFatal = 'accept 线程异常终止: ' + why;
      try {
        if (Atomics.load(i32, 2) !== 9) {
          const b = Buffer.from(localFatal, 'utf8').slice(0, ERR_CAP);
          Buffer.from(sab).set(b, 16);
          Atomics.store(i32, 1, b.length);
          Atomics.store(i32, 2, 9);
        }
      } catch { /* SAB 写失败不影响 localFatal 路径 */ }
    };
    accept.on('error', (e) => markAcceptDead(String(e && e.message || e)));
    accept.on('exit', (code) => { if (code !== 0) markAcceptDead('exit code ' + code); });
    // 绑定结果等待(清单 15:listen(port, '127.0.0.1') 固定回环;失败 → Err 值不 panic)。
    // m1(审查修复):等待预算可被 --max-ms 截断(不足 30s)——超时消息带实际等待时长,
    // 不再笼统声称"30s"
    const bindBudget = Math.max(0, Math.min(30000, this.remainingMs()));
    const bindWait = Atomics.wait(i32, 0, 0, bindBudget);
    this.checkTimeQuota(span);
    if (bindWait === 'timed-out') {
      try { accept.terminate(); } catch { /* 已退出 */ }
      if (localFatal !== null) return errServe(localFatal);
      if (Atomics.load(i32, 2) === 9) return errServe('服务线程异常终止: ' + readMsg());
      return errServe('绑定超时(实际等待 ' + bindBudget + 'ms,上限 30s): 端口 ' + port);
    }
    if (Atomics.load(i32, 0) !== 1) {
      const msg = readMsg();
      try { accept.terminate(); } catch { /* 已退出 */ }
      return errServe('绑定失败(端口 ' + port + '): ' + msg);
    }
    // Ok 路径:主线程驻留(服务期间不返回;v1 无优雅停机——清单 5,Ok 返回值为将来 shutdown API 预留)
    for (;;) {
      // --max-ms 照常生效:每次唤醒检查熔断(任务 7;服务端进程被熔断属门禁语义)
      const rem = this.remainingMs();
      if (rem !== Infinity && rem <= 0) this.checkTimeQuota(span);
      const chunk = rem === Infinity ? 60000 : Math.min(60000, Math.max(1, rem));
      // 驻留等待:i32[0] 恒为 1(v1 无停机写入)→ 每片 timed-out;将来 shutdown API 置 2 即唤醒
      const wr = Atomics.wait(i32, 0, 1, chunk);
      if (wr !== 'timed-out') break; // 停机信号(v1 不可达,预留)
      if (Atomics.load(i32, 2) === 9) {
        // 致命兜底:accept 线程异常终止时诚实返回 Err,而非悬挂一个死服务
        // (localFatal = 主线程观测的 error/exit≠0;否则取 accept 线程 reportFatal 的消息)
        try { accept.terminate(); } catch { /* 已退出 */ }
        return errServe(localFatal !== null ? localFatal : '服务线程异常终止: ' + readMsg());
      }
      this.checkTimeQuota(span);
    }
    try { accept.terminate(); } catch { /* 已退出 */ }
    return V.enumv('builtin-res', 'Ok', [V.int(BigInt(port))]);
  }

  // accept 线程启动代码:node:http 封装 + 体上限 + 背压(16/256)+ 每请求派发隔离子 worker + 响应写回。
  // 本线程自有事件循环,任何位置都不得 Atomics.wait(会冻住 accept);与主线程只经 SAB 通信
  // (绑定结果 / 致命标记),与请求 worker 经 SAB + 'done' 消息(syncWorkerCode flush 协议)。
  // 错误响应体统一 Json{code, message}(ADR §2.1 错误表;事件码为响应载荷字符串,非诊断码,不进
  // M 码登记);异常响应(413/500/503/504)写完即关闭连接,正常 2xx 保持 keep-alive(连接只是传输)。
  serveAcceptCode() {
    return [
      "import { workerData, parentPort, Worker } from 'node:worker_threads';",
      "import * as nodeHttp from 'node:http';",
      'const i32 = new Int32Array(workerData.sab);',
      'let bindDone = false;',
      'let active = 0;', // 活跃请求 worker 数(上限 16,清单 6)
      'const queue = [];', // FIFO 等待队列(上限 256;到达序 = 确定序,ADR 确定性口径)
      'function report(flag, msg) {',
      '  if (msg !== undefined) {',
      '    const b = Buffer.from(String(msg), "utf8").slice(0, workerData.errCap);',
      '    Buffer.from(workerData.sab).set(b, 16);',
      '    Atomics.store(i32, 1, b.length);',
      '  }',
      '  Atomics.store(i32, 0, flag);',
      '  Atomics.notify(i32, 0);',
      '}',
      // 致命标记只置 i32[2](主线程驻留循环每次唤醒轮询;不 notify——避免被误读为停机信号)
      'function reportFatal(msg) {',
      '  const b = Buffer.from(String(msg), "utf8").slice(0, workerData.errCap);',
      '  Buffer.from(workerData.sab).set(b, 16);',
      '  Atomics.store(i32, 1, b.length);',
      '  Atomics.store(i32, 2, 9);',
      '}',
      // 错误响应统一 Json;close=true 时响应写完即关闭连接(res.destroy 于 end 回调,flush 后再关)
      'function writeJson(res, status, bodyObj, close) {',
      '  if (res.headersSent) return;',
      '  const headers = { "Content-Type": "application/json" };',
      '  if (close) headers["Connection"] = "close";',
      '  res.writeHead(status, headers);',
      '  if (close) res.end(JSON.stringify(bodyObj), () => { try { res.destroy(); } catch { } });',
      '  else res.end(JSON.stringify(bodyObj));',
      '}',
      // 第 1 层护栏(审查修复 B1):异步回调(settle/admit/流事件)的未捕获异常不得杀死
      // 本线程——线程死亡 = 主线程驻留无停机的死服务(悬挂,请求侧表现为连接异常)。
      // 捕获后 reportFatal,主线程驻留循环 ≤60s 内诚实返回 Err(与第 3 层主线程对
      // worker error/exit 的观测互为双保险)
      'process.on("uncaughtException", (e) => reportFatal("accept 线程异常: " + String(e && e.message || e)));',
      // 第 2 层护栏(审查修复 B1):响应写路径的同步异常(非法头/流已毁)降级为 500
      // internal_error;头已发(半写)→ destroy 连接;降级再失败 → destroy。绝不外抛——
      // 外抛 = uncaughtException(第 1 层兜底前的最后防线)
      'function safeWrite(res, fn) {',
      '  try { fn(); } catch (e) {',
      '    try {',
      '      if (!res.headersSent) writeJson(res, 500, { code: "internal_error", message: String(e && e.message || e) }, true);',
      '      else res.destroy();',
      '    } catch { try { res.destroy(); } catch { } }',
      '  }',
      '}',
      // 响应头字符白名单(拒绝优于截断,与体超限同口径):允许 \t、可打印 ASCII(0x20-0x7e)
      // 与 ≥0x80(非 ASCII 文本);拒绝 CR/LF/NUL 等控制字符——CRLF 注入 writeHead 会抛
      // ERR_INVALID_CHAR(曾因此杀死线程 → 服务悬挂)
      'function headerSafe(s) {',
      '  for (let i = 0; i < s.length; i += 1) {',
      '    const c = s.charCodeAt(i);',
      '    if (c !== 9 && c < 128 && (c < 32 || c === 127)) return false;',
      '  }',
      '  return true;',
      '}',
      'function badHeader(res) {',
      '  safeWrite(res, () => writeJson(res, 500, { code: "internal_error", message: "响应头含非法字符" }, true));',
      '}',
      // 请求管线:node:http 解析(宿主语义,不进 Ming 合同)→ 体上限(清单 7/D:超限 413,handler 不执行,
      // "拒绝优于截断")→ admit 背压 → dispatch 每请求 worker
      'function handleRequest(req, res) {',
      '  const cl = Number(req.headers["content-length"]);',
      '  if (Number.isFinite(cl) && cl > workerData.bodyLimit) {',
      '    safeWrite(res, () => writeJson(res, 413, { code: "body_too_large", message: "请求体超过 8MB 上限" }, true));',
      '    return;',
      '  }',
      '  const chunks = [];',
      '  let total = 0;',
      '  let settled = false;', // 413 后 end/error 再入护栏
      '  req.on("data", (c) => {',
      '    if (settled) return;',
      '    total += c.length;',
      '    if (total > workerData.bodyLimit) {',
      '      settled = true;',
      '      chunks.length = 0;',
      '      safeWrite(res, () => writeJson(res, 413, { code: "body_too_large", message: "请求体超过 8MB 上限" }, true));',
      '      return;',
      '    }',
      '    chunks.push(c);',
      '  });',
      '  req.on("end", () => {',
      '    if (settled) return;',
      '    settled = true;',
      '    admit(Buffer.concat(chunks).toString("utf8"), req, res);',
      '  });',
      '  req.on("error", () => { settled = true; });',
      '}',
      'function lowerHeaders(h) {',
      '  const out = {};',
      '  for (const k of Object.keys(h)) {',
      '    const v = h[k];',
      '    out[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : String(v);',
      '  }',
      '  return out;',
      '}',
      'function admit(bodyStr, req, res) {',
      '  // 背压(清单 6/E):活跃满 → FIFO 队列;队列也满 → 到达即拒 503(不排队)',
      '  const task = { reqJson: {',
      '    method: String(req.method || "GET"),',
      '    path: String(req.url || "/"),', // req.url 原样(含 query 串,handler 可自行拆分)
      '    headers: lowerHeaders(req.headers),', // node:http 已小写化;显式 toLowerCase 再收一道
      '    body: bodyStr,',
      '  }, res };',
      '  if (active >= workerData.maxWorkers) {',
      '    if (queue.length >= workerData.queueLimit) {',
      '      safeWrite(res, () => writeJson(res, 503, { code: "queue_full", message: "服务过载:等待队列已满(" + workerData.queueLimit + ")" }, true));',
      '      return;',
      '    }',
      '    queue.push(task);',
      '    return;',
      '  }',
      '  dispatch(task);',
      '}',
      'function dispatch(task) {',
      '  active += 1; // 名额占用;启动失败/结果取回/超时时同步释放(清单 16)',
      // 审查终修 3:serve 载荷恒为 Untrusted[Json](checker 签名硬约束)→ wire 恒带
      // t 键——handler 投影链(get/as_str)在请求 worker 内从根级恢复污标记
      '  const argWire = JSON.stringify([{ w: "json", kind: "obj", v: task.reqJson, t: 1 }]);',
      '  const sab = new SharedArrayBuffer(8 + workerData.cap);', // 清单 6:复用 spawn 的 32MB/请求 SAB 预留
      '  const wi32 = new Int32Array(sab);',
      '  let worker;',
      '  try {',
      '    worker = new Worker(workerData.reqWorkerCode, { eval: true, workerData: {',
      '      sab, cap: workerData.cap, argWire,',
      '      fnName: workerData.fnName, modFile: workerData.modFile, entryPath: workerData.entryPath,',
      '      checkerUrl: workerData.checkerUrl, vmUrl: workerData.vmUrl, interpUrl: workerData.interpUrl,',
      '      maxSteps: workerData.maxSteps, maxAlloc: workerData.maxAlloc, maxMs: workerData.maxMs,',
      '    } });',
      '  } catch (e) {',
      '    release();',
      '    // 清单 16:启动失败 → 500 + 名额同步释放 + 计入请求计数(响应即计数)',
      '    safeWrite(task.res, () => writeJson(task.res, 500, { code: "worker_start_failed", message: String(e && e.message || e) }, true));',
      '    return;',
      '  }',
      '  let done = false;',
      '  const timer = setTimeout(() => {',
      '    if (done) return;',
      '    done = true;',
      '    try { worker.terminate(); } catch { }',
      '    release();',
      '    // 清单 8:30s 硬杀(terminate;join_detailed M4010 同款纪律)→ 504',
      '    safeWrite(task.res, () => writeJson(task.res, 504, { code: "timeout", message: "M4010: handler 超时(" + workerData.timeoutMs + "ms)" }, true));',
      '  }, workerData.timeoutMs);',
      '  const settle = (fn) => { if (done) return; done = true; clearTimeout(timer); release(); fn(); };',
      '  worker.on("message", (m) => {',
      '    if (m !== "done" || done) return;', // syncWorkerCode flush 后 postMessage("done");SAB 读取有先后边
      '    settle(() => {',
      '      let parsed = null;',
      '      try {',
      '        const len = Atomics.load(wi32, 1);',
      '        const text = len > 0 ? Buffer.from(sab, 8, len).toString("utf8") : "";',
      '        parsed = JSON.parse(text);',
      '      } catch { parsed = null; }',
      '      if (!parsed || parsed.ok !== true) {',
      '        // handler panic:请求级隔离——500 + M 码透传(其余请求不受影响,spawn_all 独立 Err 同款)',
      '        const code = parsed && parsed.code ? String(parsed.code) : "M4001";',
      '        const msg = parsed ? String(parsed.error) : "handler 结果损坏";',
      '        safeWrite(task.res, () => writeJson(task.res, 500, { code: "handler_panic", message: code + ": " + msg }, true));',
      '      } else safeWrite(task.res, () => respond(task.res, parsed.value));',
      '      try { worker.terminate(); } catch { } // spawn_all 同款:结果取回即回收',
      '    });',
      '  });',
      '  worker.on("error", (e) => {',
      '    settle(() => safeWrite(task.res, () => writeJson(task.res, 500, { code: "worker_start_failed", message: String(e && e.message || e) }, true)));',
      '  });',
      '  worker.on("exit", () => {',
      '    settle(() => safeWrite(task.res, () => writeJson(task.res, 500, { code: "worker_start_failed", message: "请求 worker 异常退出" }, true)));',
      '  });',
      '}',
      'function release() {',
      '  active -= 1;',
      '  const next = queue.shift();', // FIFO:先到先服务(同步派发,避免 admit 与补位竞争超卖名额)
      '  if (next) dispatch(next);',
      '}',
      'function respond(res, wireVal) {',
      '  // 响应 Json {status, headers, body};缺省 200 / {} / ""(键集 additive,v1 不深检——清单 3)',
      '  const v = wireVal && wireVal.w === "json" && wireVal.kind === "obj"',
      '    && wireVal.v && typeof wireVal.v === "object" ? wireVal.v : {};',
      '  const status = typeof v.status === "number" && Number.isInteger(v.status)',
      '    && v.status >= 100 && v.status <= 599 ? v.status : 200;',
      '  const headers = {};',
      '  if (v.headers && typeof v.headers === "object" && !Array.isArray(v.headers)) {',
      '    for (const k of Object.keys(v.headers)) {',
      '      if (!headerSafe(k)) { badHeader(res); return; }',
      '      const hv = v.headers[k];',
      '      if (typeof hv === "string") {',
      '        if (!headerSafe(hv)) { badHeader(res); return; }',
      '        headers[k] = hv;',
      '      }',
      '      else if (typeof hv === "number" || typeof hv === "boolean") headers[k] = String(hv);',
      '    }',
      '  }',
      '  const body = typeof v.body === "string" ? v.body : "";',
      '  const blen = Buffer.byteLength(body, "utf8");',
      '  if (blen > workerData.bodyLimit) {',
      '    // 清单 7/G:响应体超限 → 500 并关闭连接(不截断——截断破坏 Content-Length)',
      '    writeJson(res, 500, { code: "response_too_large", message: "响应体超过 8MB 上限(" + blen + " 字节)" }, true);',
      '    return;',
      '  }',
      '  const hasCT = Object.keys(headers).some((k) => k.toLowerCase() === "content-type");',
      '  if (!hasCT) headers["Content-Type"] = "application/json";',
      '  res.writeHead(status, headers);',
      '  res.end(body);',
      '}',
      'try {',
      '  const server = nodeHttp.createServer((req, res) => {',
      '    // 响应流错误(客户端中途断开等)不监听会走 uncaughtException(第 1 层兜底);',
      '    // 就地消音 + destroy,不影响其它请求',
      '    res.on("error", () => { try { res.destroy(); } catch { } });',
      '    try { handleRequest(req, res); } catch (e) {',
      '      // accept 线程内部异常护栏:不得让线程死亡(主线程驻留无停机,死服务 = 悬挂);',
      '      // v0.64/S16 标签拆分:同步异常是请求处理故障,非 worker 启动失败 → internal_error',
      '      // (worker_start_failed 仅保留给 dispatch 的 new Worker 抛错 / worker error·exit 事件)',
      '      if (!res.headersSent) safeWrite(res, () => writeJson(res, 500, { code: "internal_error", message: String(e && e.message || e) }, true));',
      '      else { try { res.destroy(); } catch { } }',
      '    }',
      '  });',
      '  server.on("clientError", (err, socket) => {',
      '    try {',
      '      const body = JSON.stringify({ code: "bad_request", message: String(err && err.message || err) });',
      '      if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\\r\\nConnection: close\\r\\nContent-Type: application/json\\r\\nContent-Length: " + Buffer.byteLength(body) + "\\r\\n\\r\\n" + body);',
      '      else socket.destroy();',
      '    } catch { try { socket.destroy(); } catch { } }',
      '  });',
      '  server.on("error", (e) => {',
      '    const msg = String(e && e.message || e);',
      '    if (!bindDone) { bindDone = true; report(2, msg); }', // 绑定失败:EADDRINUSE/权限等 → 主线程 Err
      '    else reportFatal("server error: " + msg);', // 绑定成功后的 server 级错误:v1 不恢复,驻留轮询兜底
      '  });',
      // 清单 15:签名无 host 参数 = 隐式回环;node:http 缺省绑全部接口,必须显式收窄
      '  server.listen(workerData.port, "127.0.0.1", () => { bindDone = true; report(1); });',
      '} catch (e) {',
      '  const msg = "accept 线程初始化失败: " + String(e && e.message || e);',
      '  if (!bindDone) { bindDone = true; report(2, msg); }',
      '  else reportFatal(msg);',
      '}',
    ].join('\n');
  }

  // 同步 HTTP GET:worker 线程内 fetch,主线程 Atomics.wait 阻塞,响应经 SharedArrayBuffer 传回。
  // 限制:响应体上限 8MB(超出截断,utf8 断字以替换符容错);固定 35s 总超时。
  // http_get = httpRequest('GET', url, null, '')
  // 统一 HTTP 执行(v0.27):超时/重定向可配;响应头经 JS 对象直传(JS VM 路径)
  httpOpts(o, span) {
    const CAP = 8 * 1024 * 1024;
    const HCAP = 64 * 1024;
    const sab = new SharedArrayBuffer(8 + CAP + HCAP);
    // N-1(plan §29):仅参数化 net(netAuth !== null)下发授权集给 worker 做逐跳复核;
    // 裸 net 为 null(worker 走原 fetch/原代理路径,逐字不变)。
    const authOn = this.netAuth !== null;
    const authSchemes = authOn ? netSchemesOf(this.netAuth) : null;
    // 小写副本:WHATWG URL 的 hostname/scheme 规范化为小写,worker authDenyUrl 同口径
    // 小写比较;声明原文 netAuth 仍留主线程 netGate 生成消息/授权集展示。
    const authSpec = authOn
      ? { hosts: [...this.netAuth].map((h) => String(h).toLowerCase()), schemes: authSchemes === null ? null : authSchemes.map((s) => String(s).toLowerCase()) }
      : null;
    const workerCode = [
      "import { workerData, parentPort } from 'node:worker_threads';",
      ...NET_PROXY_IMPORTS,
      ...NET_PROXY_HELPER,
      '(async () => {',
      '  try {',
      '    const ctrl = new AbortController();',
      '    const timer = setTimeout(() => ctrl.abort(), workerData.timeoutMs);',
      "    const init = { method: workerData.method, redirect: workerData.redirect, signal: ctrl.signal };",
      '    if (Object.keys(workerData.headers).length) init.headers = workerData.headers;',
      "    if (workerData.body !== '' && workerData.method !== 'GET' && workerData.method !== 'HEAD') init.body = workerData.body;",
      '    const resp = await netFetch(workerData.url, init);',
      '    const status = resp.status;',
      '    const respHeaders = {};',
      "    resp.headers.forEach((v, k) => { respHeaders[k] = v; });",
      "    const bytes = Buffer.from(await resp.text(), 'utf8');",
      '    const capped = bytes.slice(0, workerData.cap);',
      '    const hb = Buffer.from(JSON.stringify(respHeaders), "utf8");',
      '    Buffer.from(workerData.sab).set(capped, 12);',
      '    Buffer.from(workerData.sab).set(hb.slice(0, workerData.hcap), 8 + workerData.cap);',
      '    const i32 = new Int32Array(workerData.sab);',
      '    Atomics.store(i32, 0, status);',
      '    Atomics.store(i32, 1, capped.length);',
      '    Atomics.store(i32, 2, Math.min(hb.length, workerData.hcap));',
      '    clearTimeout(timer);',
      '  } catch (e) {',
      '    const i32e = new Int32Array(workerData.sab);',
      '    if (e && typeof e === "object" && typeof e.__netDeniedUrl === "string") {',
      '      const ub = Buffer.from(e.__netDeniedUrl, "utf8");',
      '      const ul = Math.min(ub.length, workerData.cap);',
      '      Buffer.from(workerData.sab).set(ub.slice(0, ul), 8);',
      '      Atomics.store(i32e, 1, ul);',
      '      Atomics.store(i32e, 0, -2);',
      '    } else {',
      '      const msg = Buffer.from("E:" + e.message, "utf8").slice(0, 500);',
      '      Buffer.from(workerData.sab).set(msg, 8);',
      '      Atomics.store(i32e, 0, -1);',
      '      Atomics.store(i32e, 1, msg.length);',
      '    }',
      '  }',
      '  Atomics.notify(new Int32Array(workerData.sab), 0);',
      "  parentPort.postMessage('done');",
      '})();',
    ].join('\n');
    let worker;
    try {
      worker = new Worker(workerCode, { eval: true, workerData: { sab, cap: CAP, hcap: HCAP, url: o.url, method: o.method, headers: o.headers, body: o.body, timeoutMs: o.timeoutMs, redirect: o.redirect, auth: authSpec } });
    } catch (e) {
      return V.enumv('builtin-res', 'Err', [V.str('无法启动 HTTP worker: ' + e.message)]);
    }
    const int32 = new Int32Array(sab);
    const waitMs = Math.max(1000, o.timeoutMs + 5000);
    // v0.60(#53):等待钳到剩余墙钟配额,唤醒后熔断检查(M4012)——阻塞 HTTP 不再绕过 --max-ms
    const waitResult = Atomics.wait(int32, 0, 0, Math.max(0, Math.min(waitMs, this.remainingMs())));
    this.checkTimeQuota(span);
    if (waitResult === 'timed-out') {
      worker.terminate();
      return V.enumv('builtin-res', 'Err', [V.str('请求超时(' + Math.round(o.timeoutMs / 1000) + 's): ' + o.url)]);
    }
    const status = Atomics.load(int32, 0);
    // N-1(plan §29):worker 逐跳复核拒绝 → 状态 -2,失败 URL 以 UTF-8 字节置于偏移 8
    // (长度上限 CAP;不截断到 500 字节,避免 URL 失真)。主线程复制 args 并替换 URL 位,
    // 调既有 netGate 生成 M3056(三形态/当前函数名/span/授权集逐字同源),随后 worker 已终止。
    if (status === -2) {
      worker.terminate();
      const ulen = Atomics.load(int32, 1);
      const badUrl = Buffer.from(sab, 8, ulen).toString('utf8');
      const fnName = o._netFnName;
      const rawArgs = o._netArgs;
      if (this.netAuth !== null && typeof fnName === 'string' && NET_URL_ARGS[fnName] !== undefined && Array.isArray(rawArgs)) {
        const gargs = rawArgs.slice();
        gargs[NET_URL_ARGS[fnName]] = V.str(badUrl);
        this.netGate(fnName, gargs, span);
      }
      // netGate 未抛(理论上仅授权集在回传间隙变化):仍 fail-closed 为 Err,不返回 3xx/body。
      return V.enumv('builtin-res', 'Err', [V.str('net 授权复核失败: ' + badUrl)]);
    }
    if (status < 0) {
      const elen = Atomics.load(int32, 1);
      const emsg = elen > 0 ? Buffer.from(sab, 8, elen).toString('utf8').replace(/^E:/, '') : o.url;
      return V.enumv('builtin-res', 'Err', [V.str(emsg)]);
    }
    const len = Atomics.load(int32, 1);
    const hlen = Atomics.load(int32, 2);
    const body = Buffer.from(sab, 12, len).toString('utf8');
    // v0.60(#52):响应体按 UTF-16 长度计费(外部输入边界;body 值构造处一次,响应头/状态码不计)
    this.chargeAllocBytes(body.length, span);
    const hdrJson = hlen > 0 ? Buffer.from(sab, 8 + CAP, hlen).toString('utf8') : '{}';
    const headersMap = new Map();
    // v1.0.0-rc.2(ADR-012):污源标记(响应头键值同污 v0.82 口径;values() 元素 → to_bytes 传播起点)
    for (const [k, v] of Object.entries(JSON.parse(hdrJson))) headersMap.set(k, taintStr(V.str(v)));
    if (o.withHeaders) {
      return V.enumv('builtin-res', 'Ok', [V.tuple([V.int(BigInt(status)), V.map(headersMap), taintStr(V.str(body))])]);
    }
    return V.enumv('builtin-res', 'Ok', [V.tuple([V.int(BigInt(status)), taintStr(V.str(body))])]);
  }

  httpRequest(method, url, headersVal, body, span) {
    // N-1(plan §29):旧死方法(grep 无调用者,仅 tree_gen_inventory 登记)不再保留独立
    // worker 路径——委托 httpOpts,共享 netGate 及参数化 net 的重定向逐跳复核/手动跟随/
    // 跨 origin 剥离。签名与返回形状保持:`Ok((status: i64, body: str))`(withHeaders=false,
    // 与旧实现同形);timeout 30s(旧实现 worker 30s / 主线程等 35s,此处沿用 30s 总超时)。
    const headersObj = {};
    if (headersVal && headersVal.t === 'map') {
      for (const [k, v] of headersVal.m) headersObj[String(k)] = String(v.v);
    }
    const fnName = method === 'GET' ? 'http_get' : 'http_request';
    const mArgs = method === 'GET'
      ? [V.str(url)]
      : [V.str(method), V.str(url), V.map(new Map()), V.str(body ?? '')];
    return this.httpOpts({ method, url, headers: headersObj, body: body ?? '', timeoutMs: 30000, redirect: 'follow', withHeaders: false, _netFnName: fnName, _netArgs: mArgs }, span);
  }

  // ---------- 方法 ----------
  *callMethod(recv, name, args, fieldCallee, callNode, env) {
    const span = callNode.span;
    // ── ADR-033 §5.1(S4):**唯一守卫位**(B-a 方法派发)──────────────────────────────
    // 对应 VM 的 `callUser → callCompiled`(第 2 层 driver):方法体 / 其内的 HOF 回调里挂起
    // = 嵌套 driver = ADR-028 §3.3 禁区 ⇒ 挂起点(callHostPortTree)判 `dispatchDepth > 0`
    // 抛 M4024(同码同文同位置)。**必须 finally**:panic 穿透后若漏减,计数永久泄漏,之后
    // 每次正常挂起都会假 M4024(长命实例尤其致命)。
    // B-b(`vecMethodImpl` 的 4 处 callClosure)**不单独加守卫** —— 它们只在 B-a 的派发期间
    // 可达,此处计数已 > 0;加第二处只增加漏加风险,不增加覆盖面(审查 MAJOR-1)。
    // **不在边界内**(与 VM 同 driver,必须能正常挂起):evalCall 的 callUser/callClosure、
    // callLocalFn、callHostPortTree → evalExpr、execBlock/execStmt —— 给它们加守卫会让
    // await_chain_three_deep(main→f→g,VM 上深度 1)在 tree 上**假 M4024**。
    this.dispatchDepth++;
    try {
      switch (recv.t) {
        case 'vec': return yield* this.vecMethodImpl(recv, name, args, span);
        // v0.87(ADR-009 S2):Slice 只读视图(tree/VM 共享本分派;VM CALLMETHOD 直接落到这里)
        case 'slice': return this.sliceMethodImpl(recv, name, args, span);
        case 'map': return this.mapMethodImpl(recv, name, args, span);
        case 'str': return this.strMethodImpl(recv, name, args, span);
        case 'json': return this.jsonMethodImpl(recv, name, args, span);
        case 'enum': {
          // 用户方法(trait impl):self 直接传入(mut self 的修改要生效)
          const mEntry = this.methodImpls?.get(recv.def)?.get(name);
          if (mEntry) return yield* this.callUser(mEntry.mod, mEntry, null, [recv, ...args], span, true);
          return this.enumMethodImpl(recv, name, args, span);
        }
        case 'struct': {
          const mEntry = this.methodImpls?.get(recv.def)?.get(name);
          if (mEntry) {
            const ret = yield* this.callUser(mEntry.mod, mEntry, null, [recv, ...args], span, true);
            // v0.47:mut self 原地修改接收者 → 返回后重查 invariant(树/VM 一致)
            if (recv.t === 'struct' && recv.def?.invariants?.length && mEntry.decl?.params?.[0]?.self && mEntry.decl.params[0].mut) {
              const invEnv = { vars: new Map(recv.fields), parent: null, mod: mEntry.mod };
              for (const inv of recv.def.invariants) {
                const rv = yield* this.evalExpr(inv.expr, invEnv);
                if (!(rv.t === 'bool' && rv.v)) {
                  throw new Panic('M4015', '契约违反: invariant (实际: false)', inv.span ?? span);
                }
              }
            }
            return ret;
          }
          throw new Panic('M4001', `内部错误:${recv.name} 没有方法 .${name}`, span);
        }
        case 'bool': return this.boolMethodImpl(recv, name, args, span);
        // v0.54 审查 M1:Ptr 只可能在非 C 后端被观察到(正常路径在 std.mem/Ptr 方法处已 M4016)。
        // 防御:C 侧语义之外的方法调用不得落到 "内部错误:<t> 没有方法" M4001,统一按原生限定拒绝。
        case 'ptr': throw new Panic('M4016', 'unsafe 指针操作仅在 C 原生后端可用', span);
        case 'int': case 'float': return this.numMethodImpl(recv, name, args, span);
        default:
          throw new Panic('M4001', `内部错误:${recv.t} 没有方法 .${name}`, span);
      }
    } finally {
      this.dispatchDepth--;
    }
  }

  // v0.87(ADR-009 S2):Slice 只读视图——唯一构造入口 view(start, len)(零拷贝:视图
  // 对象共享源 Vec 的同一 JS 数组,不复制数据;ADR-009 §2.2 零拷贝承诺)。接收者规则
  // (非 mut Vec[u8] 绑定名)由 checker M3051 强制,这里只做运行时界检查(M4003 视图
  // 变体,消息三引擎逐字——tree/VM 共享本实现)。
  sliceMethodImpl(s, name, args, span) {
    switch (name) {
      case 'len': return V.int(BigInt(s.len));
      case 'get': {
        const i = Number(args[0].v);
        if (!Number.isInteger(i) || i < 0 || i >= s.len) return V.enumv('builtin-opt', 'None', []);
        return V.enumv('builtin-opt', 'Some', [deepCopy(s.base.a[s.off + i])]); // 值语义:访问器返回副本
      }
      case 'at': {
        const i = Number(args[0].v);
        if (!Number.isInteger(i) || i < 0 || i >= s.len) {
          // 越界口径与 Vec 下标读同族(索引越界:长度 <n>,访问 <i>),视图变体前缀"视图越界"
          throw new Panic('M4003', `视图越界:长度 ${s.len},访问 ${i}`, span);
        }
        return deepCopy(s.base.a[s.off + i]);
      }
      default:
        throw new Panic('M4001', `内部错误:Slice[u8] 没有方法 .${name}`, span);
    }
  }

  *vecMethodImpl(recv, name, args, span) {
    const a = recv.a;
    switch (name) {
      // v0.87(ADR-009 S2):view(start, len) —— 零拷贝只读视图构造。界检查运行时:
      // 负参/越界 → M4003 视图变体(消息三引擎逐字)。计费:0(视图不复制数据,仅创建
      // 视图引用对象;与 Join 句柄/迭代状态同口径,不进 --max-alloc 记账)。
      case 'view': {
        const st = Number(args[0].v);
        const sl = Number(args[1].v);
        if (!Number.isInteger(st) || !Number.isInteger(sl) || st < 0 || sl < 0) {
          throw new Panic('M4003', `视图越界:长度 ${a.length},start/len 不能为负: ${st}/${sl}`, span);
        }
        if (st + sl > a.length) {
          throw new Panic('M4003', `视图越界:长度 ${a.length},start+len ${st + sl}`, span);
        }
        return { t: 'slice', base: recv, off: st, len: sl };
      }
      case 'len': return V.int(BigInt(a.length));
      case 'is_empty': return V.bool(a.length === 0);
      // v0.88(§4.13.7 四边界):push/insert/extend 按接收者携带的元素规格(__elemTy)
      // 归一新元素——跨 let/传参边界的 vec 值都在绑定处打标,变异面由此闭合。
      case 'push':
        this.chargeAllocBytes(1, span);
        a.push(recv.__elemTy ? normBindValue(args[0], recv.__elemTy, span) : args[0]);
        return UNIT;
      case 'pop': return a.length ? V.enumv('builtin-opt', 'Some', [a.pop()]) : V.enumv('builtin-opt', 'None', []);
      case 'get': {
        const i = Number(args[0].v);
        if (!Number.isInteger(i) || i < 0 || i >= a.length) return V.enumv('builtin-opt', 'None', []);
        return V.enumv('builtin-opt', 'Some', [deepCopy(a[i])]); // 值语义:访问器返回副本
      }
      case 'first': return a.length ? V.enumv('builtin-opt', 'Some', [deepCopy(a[0])]) : V.enumv('builtin-opt', 'None', []);
      case 'last': return a.length ? V.enumv('builtin-opt', 'Some', [deepCopy(a[a.length - 1])]) : V.enumv('builtin-opt', 'None', []);
      case 'contains': return V.bool(a.some(x => valueEquals(x, args[0])));
      case 'index_of': {
        const i = a.findIndex(x => valueEquals(x, args[0]));
        return i === -1 ? V.enumv('builtin-opt', 'None', []) : V.enumv('builtin-opt', 'Some', [V.int(BigInt(i))]);
      }
      case 'reverse': a.reverse(); return UNIT;
      case 'clear': a.length = 0; return UNIT;
      // v0.31 二进制雏形:Vec[u8] → str(UTF-8 解码,无效序列 → U+FFFD;纯函数)
      case 'to_str': {
        const buf = Buffer.alloc(a.length);
        for (let i = 0; i < a.length; i++) {
          const el = a[i];
          if (el.t !== 'int' || el.v < 0n || el.v > 255n) {
            throw new Panic('M4001', `to_str:元素 #${i} 不在 u8 范围(0-255)`, span);
          }
          buf[i] = Number(el.v);
        }
        return V.str(buf.toString('utf8'));
      }
      // v1.0.0-rc.2(ADR-012 清单 7):字节 → hex 编码(纯函数;小写无前缀,与
      // fmt.hex/crypto digest('hex') 同风格)。污点擦除:净/污接收者同一实现,
      // 输出类型标注(净 str vs Untrusted[str])由 checker 决定。逐字节查表编码
      // 确定性;非法元素 panic 与 to_str 同轨(M4001,消息逐字风格)。
      // 审查 B1(a):污接收者的输出 str 打 __taint(从接收者保标)——hex 是字节化的
      // 逆变换,`to_hex().to_bytes()` 往返必须保持 i64 标签,否则二次字节化退回 u8 门。
      case 'to_hex': {
        let out = '';
        for (let i = 0; i < a.length; i++) {
          const el = a[i];
          if (el.t !== 'int' || el.v < 0n || el.v > 255n) {
            throw new Panic('M4001', `to_hex:元素 #${i} 不在 u8 范围(0-255)`, span);
          }
          out += el.v.toString(16).padStart(2, '0');
        }
        return recv.__taint ? taintStr(V.str(out)) : V.str(out);
      }
      case 'sort': {
        const first = a[0];
        if (first && (first.t === 'int' || first.t === 'float')) a.sort((x, y) => (x.v < y.v ? -1 : x.v > y.v ? 1 : 0));
        else if (first && first.t === 'str') a.sort((x, y) => (x.v < y.v ? -1 : x.v > y.v ? 1 : 0));
        else throw new Panic('M4001', 'sort:元素不支持排序', span);
        return UNIT;
      }
      case 'sort_by': {
        const cmp = args[0];
        // v1.26.0(ADR-033 §6 / §5.2 B-b):比较器回调改写为显式循环 —— `yield*` 写不进
        // `Array#sort` 的比较器(HOF 回调体)。实现 = **稳定**自底向上归并:
        //   · 元素序与 `Array#sort` 的**稳定**结果一致(相等键保持原相对序:比较结果 <= 0 取左);
        //   · 元素**不重新求值、不拷贝**(原地排序,与 `a.sort` 同址语义);
        //   · 比较**次数与次序**与 TimSort 不同 —— 只有带副作用或非一致性的比较器才可能观察到
        //     (语言面上带效果的闭包不能当 HOF 回调,见 ADR §5.2),如实登记于此。
        const n = a.length;
        let src = a.slice();
        let dst = new Array(n);
        for (let width = 1; width < n; width *= 2) {
          for (let lo = 0; lo < n; lo += 2 * width) {
            const mid = Math.min(lo + width, n);
            const hi = Math.min(lo + 2 * width, n);
            let i = lo, j = mid, k = lo;
            while (i < mid && j < hi) {
              const c = Number((yield* this.callClosure(cmp, [src[i], src[j]], span)).v);
              if (c <= 0) { dst[k++] = src[i++]; } else { dst[k++] = src[j++]; }
            }
            while (i < mid) dst[k++] = src[i++];
            while (j < hi) dst[k++] = src[j++];
          }
          const tmp = src; src = dst; dst = tmp;
        }
        for (let i = 0; i < n; i++) a[i] = src[i];
        return UNIT;
      }
      // v1.26.x(ADR-036 T2 Option C):BinaryHeap 方法族——Vec[T] 上的最大堆(堆顶=最大值),原地 mut。
      // 比较器与 Vec.sort 同口径(整数/浮点按 </>,str 按码元字典序;相等/NaN 比较返回 0,不额外定义 NaN 次序)。
      // 计费(§6.5):heap_push 新元素按 1 计(同 Vec.push);heap_pop/heap_peek/heapify 0。
      case 'heap_push': {
        this.chargeAllocBytes(1, span);
        const x = recv.__elemTy ? normBindValue(args[0], recv.__elemTy, span) : args[0];
        a.push(x);
        heapSiftUp(a, a.length - 1, span);
        return UNIT;
      }
      case 'heap_pop': {
        const n = a.length;
        if (n === 0) return V.enumv('builtin-opt', 'None', []);
        const top = a[0];
        const last = a.pop();
        if (n > 1) {
          a[0] = last;
          heapSiftDown(a, 0, n - 1, span);
        }
        return V.enumv('builtin-opt', 'Some', [top]); // 与 Vec.pop 同口径:取出元素(已脱离堆)
      }
      case 'heap_peek':
        if (a.length === 0) return V.enumv('builtin-opt', 'None', []);
        return V.enumv('builtin-opt', 'Some', [deepCopy(a[0])]); // 与 Vec.first/last/get 同口径:访问器返回副本
      case 'heapify': {
        // 自底向上 O(n)
        const n = a.length;
        for (let i = Math.floor(n / 2) - 1; i >= 0; i--) heapSiftDown(a, i, n, span);
        return UNIT;
      }
      // v1.26.x(ADR-036 T2 Option C):BitSet on Vec[u8]——小端位序(bit i → 字节 i/8 的 1<<(i%8),bit 0 = LSB)。
      // 越界 → M4003(与 Vec 索引越界同族,message 含长度与访问位);索引用 BigInt 比较(i64 全范围不丢精度)。
      // 置位/清除后元素保持 u8 标签(V.int(..., 8, false),值 0..255)。计费:四者均 0(§6.5)。
      case 'bit_set': case 'bit_clear': case 'bit_test': {
        const bi = typeof args[0].v === 'bigint' ? args[0].v : BigInt(args[0].v);
        const nbits = BigInt(a.length) * 8n;
        if (bi < 0n || bi >= nbits) {
          throw new Panic('M4003', `${name} 索引越界:长度 ${a.length}(位数 ${nbits}),访问 ${bi}`, span);
        }
        const byteIdx = Number(bi >> 3n), bitIdx = Number(bi & 7n);
        const cur = Number(a[byteIdx].v) & 0xff;
        const mask = 1 << bitIdx;
        if (name === 'bit_set') {
          a[byteIdx] = V.int(BigInt((cur | mask) & 0xff), 8, false);
          return UNIT;
        }
        if (name === 'bit_clear') {
          a[byteIdx] = V.int(BigInt(cur & ~mask & 0xff), 8, false);
          return UNIT;
        }
        return V.bool((cur & mask) !== 0);
      }
      case 'bit_count': {
        // 全部字节 popcount 之和(O(n))
        let cnt = 0;
        for (const el of a) {
          let x = Number(el.v) & 0xff;
          while (x) { x &= x - 1; cnt += 1; }
        }
        return V.int(BigInt(cnt));
      }
      case 'map': {
        const f = args[0];
        // VM 快路径:字节码闭包(vclose)免 genOfValue/yield* 包装,直驱 callCompiled
        // (与 callClosure 的 vclose 分支逐参同义;tree/Interp 无 callCompiled 仍走下方通用路径)。
        if (f && f.t === 'vclose' && !this.tree && typeof this.callCompiled === 'function') {
          const out = [];
          const caps = f.captures ?? [];
          for (const x of a) out.push(this.callCompiled(f.fnIdx, [x], span, false, caps));
          this.chargeAllocBytes(out.length, span);
          return V.vec(out);
        }
        // v1.26.0(ADR-033 §6):`a.map(x => …)` → 显式 for(元素恰一次、结果序不变)
        const out = [];
        for (const x of a) out.push(yield* this.callClosure(f, [x], span));
        this.chargeAllocBytes(out.length, span);
        return V.vec(out);
      }
      case 'filter': {
        const f = args[0];
        if (f && f.t === 'vclose' && !this.tree && typeof this.callCompiled === 'function') {
          const out = [];
          const caps = f.captures ?? [];
          for (const x of a) {
            if (this.callCompiled(f.fnIdx, [x], span, false, caps).v) out.push(x);
          }
          this.chargeAllocBytes(out.length, span);
          return V.vec(out);
        }
        // v1.26.0(ADR-033 §6):`a.filter(x => …)` → 显式 for(元素恰一次、保序)
        const out = [];
        for (const x of a) {
          if ((yield* this.callClosure(f, [x], span)).v) out.push(x);
        }
        this.chargeAllocBytes(out.length, span);
        return V.vec(out);
      }
      case 'fold': {
        let acc = args[0];
        const f = args[1];
        if (f && f.t === 'vclose' && !this.tree && typeof this.callCompiled === 'function') {
          const caps = f.captures ?? [];
          for (const x of a) acc = this.callCompiled(f.fnIdx, [acc, x], span, false, caps);
          return acc;
        }
        for (const x of a) acc = yield* this.callClosure(f, [acc, x], span);
        return acc;
      }
      case 'join': {
        const out = V.str(a.map(x => displayStr(x)).join(args[0].v));
        this.chargeAllocBytes(out.v.length, span);
        return out;
      }
      case 'slice': {
        const s = Number(args[0].v), e2 = Number(args[1].v);
        if (!Number.isInteger(s) || !Number.isInteger(e2) || s < 0 || e2 < s || e2 > a.length) {
          throw new Panic('M4003', `slice 越界:请求 [${s}, ${e2}),长度 ${a.length}`, span);
        }
        this.chargeAllocBytes(e2 - s, span);
        const out = V.vec(a.slice(s, e2));
        // v0.88(§4.13.7):子切片元素类型不变,__elemTy 随行(后续 push/写归一不断档)。
        if (recv.__elemTy) out.__elemTy = recv.__elemTy;
        return out;
      }
      // v1.26.x(ADR-036 T5):急切 iterator 适配器——返回独立新 Vec(深拷贝元素,不与
      // 接收者/实参共享内部表示),不修改接收者/实参;计费 = 输出元素数(调用点 span)。
      case 'take': {
        const n = Number(args[0].v);
        const cnt = n <= 0 ? 0 : Math.min(n, a.length);
        const out = V.vec(a.slice(0, cnt).map(deepCopy));
        this.chargeAllocBytes(out.a.length, span);
        if (recv.__elemTy) out.__elemTy = recv.__elemTy;
        return out;
      }
      case 'skip': {
        const n = Number(args[0].v);
        const start = n <= 0 ? 0 : Math.min(n, a.length);
        const out = V.vec(a.slice(start).map(deepCopy));
        this.chargeAllocBytes(out.a.length, span);
        if (recv.__elemTy) out.__elemTy = recv.__elemTy;
        return out;
      }
      case 'enumerate': {
        const out = a.map((x, i) => V.tuple([V.int(BigInt(i)), deepCopy(x)]));
        this.chargeAllocBytes(out.length, span);
        return V.vec(out);
      }
      case 'zip': {
        const b = args[0].a;
        const cnt = Math.min(a.length, b.length);
        const out = new Array(cnt);
        for (let i = 0; i < cnt; i += 1) out[i] = V.tuple([deepCopy(a[i]), deepCopy(b[i])]);
        this.chargeAllocBytes(cnt, span);
        return V.vec(out);
      }
      case 'insert': {
        const i = Number(args[0].v);
        if (!Number.isInteger(i) || i < 0 || i > a.length) throw new Panic('M4003', `insert 索引越界:长度 ${a.length},插入点 ${i}`, span);
        a.splice(i, 0, recv.__elemTy ? normBindValue(args[1], recv.__elemTy, span) : args[1]);
        this.chargeAllocBytes(1, span);
        return UNIT;
      }
      case 'remove': {
        const i = Number(args[0].v);
        if (!Number.isInteger(i) || i < 0 || i >= a.length) throw new Panic('M4003', `remove 索引越界:长度 ${a.length},删除点 ${i}`, span);
        return a.splice(i, 1)[0];
      }
      case 'extend':
        this.chargeAllocBytes(args[0].a.length, span);
        for (const x of args[0].a) a.push(recv.__elemTy ? normBindValue(x, recv.__elemTy, span) : x);
        return UNIT;
      case 'clone':
        this.chargeAllocBytes(a.length, span);
        return deepCopy(recv);
      case 'min': case 'max': {
        if (a.length === 0) return V.enumv('builtin-opt', 'None', []);
        let best = a[0];
        for (let i = 1; i < a.length; i++) {
          const c = cmpScalar(a[i], best);
          if ((name === 'min' && c < 0) || (name === 'max' && c > 0)) best = a[i];
        }
        return V.enumv('builtin-opt', 'Some', [best]);
      }
      default: throw new Panic('M4001', `内部错误:Vec.${name}`, span);
    }
  }

  mapMethodImpl(recv, name, args, span) {
    const m = recv.m;
    switch (name) {
      case 'len': return V.int(BigInt(m.size));
      case 'is_empty': return V.bool(m.size === 0);
      case 'get': {
        const k = normKey(args[0]);
        return m.has(k) ? V.enumv('builtin-opt', 'Some', [deepCopy(m.get(k))]) : V.enumv('builtin-opt', 'None', []);
      }
      case 'set': {
        const k = normKey(args[0]);
        if (!m.has(k)) this.chargeAllocBytes(1, span);
        // v0.89(§4.13.7):Map 值写归一——按接收者携带的值规格(__valTy,声明归一/
        // 值标签驱动打标)重标;越界值 = 防御路径(检查器拒绝越界字面量)→ M4002。
        m.set(k, recv.__valTy ? normBindValue(args[1], recv.__valTy, span) : args[1]);
        return UNIT;
      }
      case 'has': return V.bool(m.has(normKey(args[0])));
      case 'delete': return V.bool(m.delete(normKey(args[0])));
      // P2-4a(ADR-036 T2C-3):Set-on-Map 便利 mut 方法(仅 Map[K,bool] 由 checker 把关)。
      // add: 已存在则无操作(不改原值/不计费);新键插入 true 并按 Map.set 口径计费 1(调用点 span)。
      // remove: 存在则移除,不存在则无操作;计费 0。均返回 ()。
      case 'add': {
        const k = normKey(args[0]);
        if (!m.has(k)) {
          this.chargeAllocBytes(1, span);
          m.set(k, V.bool(true));
        }
        return UNIT;
      }
      case 'remove': {
        m.delete(normKey(args[0]));
        return UNIT;
      }
      case 'keys': return V.vec([...m.keys()].map((k) => keyValue(k, recv.__keyTy ?? null)));
      case 'values': return V.vec([...m.values()].map(deepCopy));
      case 'items': return V.vec([...m.entries()].map(([k, v]) => V.tuple([keyValue(k, recv.__keyTy ?? null), deepCopy(v)])));
      case 'clear': m.clear(); return UNIT;
      case 'clone': return deepCopy(recv);
      default: throw new Panic('M4001', `内部错误:Map.${name}`, span);
    }
  }

  // v1.0.0-rc.2(ADR-012):污 str 接收者的运行时污标记传播包装——recv.__taint(污源/
  // mark 打标)沿 keep 代数面跟随派生 str(keep 家族输出全是新建对象,原地打标安全),
  // 并在字节化边界(bytes/to_bytes)落为元素 i64 标签("元素读即 i64 拓宽"的运行时承载)。
  // 结果按形态分流:str → 打标;vec-of-str(chars/split)→ 元素打标;Some(str)(get)→
  // 载荷打标;vec-of-int(bytes/to_bytes)→ 元素 i64 标签重标(taintBytesOf 同口径)。
  // 净接收者短路零开销(__taint 未定义 → falsy);clean 输出(bool/int/None)不触碰。
  strMethodImpl(recv, name, args, span) {
    const r = this.strMethodImplInner(recv, name, args, span);
    if (recv.__taint && r) {
      if (r.t === 'str') r.__taint = true;
      else if (r.t === 'vec') {
        // 审查 B1(a):字节化产物 vec 打 vec 级标记(to_hex 从接收者保标的读取位;
        // 元素 i64 标签之外的载体级信号——deepCopy/wire 沿 __taint 透传保持)
        r.__taint = true;
        if (r.a.length > 0 && r.a[0].t === 'str') { for (const x of r.a) x.__taint = true; }
        else { for (let i = 0; i < r.a.length; i++) { if (r.a[i].t === 'int') r.a[i] = V.int(r.a[i].v); } }
      } else if (r.t === 'enum' && r.def === 'builtin-opt' && r.tag === 'Some' && r.vals[0]?.t === 'str') {
        r.vals[0].__taint = true;
      }
    }
    return r;
  }

  strMethodImplInner(recv, name, args, span) {
    const s = recv.v;
    switch (name) {
      case 'eq': return V.bool(valueEquals(recv, args[0]));
      case 'cmp': return V.int(BigInt(cmpScalar(recv, args[0])));
      case 'to_str': return V.str(s);
      case 'char_len': return V.int(BigInt(charLenOf(s))); // ADR-036 T1:与 std.unicode.char_len 共用同一 helper
      case 'byte_len': return V.int(BigInt(Buffer.byteLength(s, 'utf8')));
      case 'chars': return V.vec([...s].map(c => V.str(c)));
      case 'bytes': return V.vec([...Buffer.from(s, 'utf8')].map(b => V.int(BigInt(b), 8, false)));
      case 'split': return V.vec(s.split(args[0].v).map(x => V.str(x)));
      case 'trim': return V.str(s.trim());
      case 'trim_start': return V.str(s.replace(/^\s+/, ''));
      case 'trim_end': return V.str(s.replace(/\s+$/, ''));
      case 'to_upper': return V.str(s.toUpperCase());
      case 'to_lower': return V.str(s.toLowerCase());
      case 'starts_with': return V.bool(s.startsWith(args[0].v));
      case 'ends_with': return V.bool(s.endsWith(args[0].v));
      case 'contains': return V.bool(s.includes(args[0].v));
      case 'replace': {
        // 空模式:按 Unicode 码点插入(与 C 后端 ming_str_replace 对齐)
        const out = V.str(args[0].v === '' ? [...s].join(args[1].v) : s.split(args[0].v).join(args[1].v));
        this.chargeAllocBytes(out.v.length, span);
        return out;
      }
      case 'repeat': {
        const n = Number(args[0].v);
        if (n < 0 || s.length * n > 10_000_000) throw new Panic('M4001', 'repeat:次数非法或结果过大', span);
        this.chargeAllocBytes(s.length * n, span);
        return V.str(s.repeat(n));
      }
      case 'get': {
        const chars = [...s];
        const i = Number(args[0].v);
        if (!Number.isInteger(i) || i < 0 || i >= chars.length) return V.enumv('builtin-opt', 'None', []);
        return V.enumv('builtin-opt', 'Some', [V.str(chars[i])]);
      }
      case 'slice_chars': {
        const chars = [...s];
        const a0 = Number(args[0].v), b0 = Number(args[1].v);
        if (!Number.isInteger(a0) || !Number.isInteger(b0) || a0 < 0 || b0 < a0 || b0 > chars.length) {
          throw new Panic('M4003', `slice_chars 越界:请求 [${a0}, ${b0}),字符数 ${chars.length}`, span);
        }
        return V.str(chars.slice(a0, b0).join(''));
      }
      case 'parse_i64': {
        const t = s.trim();
        if (/^[+-]?\d+$/.test(t)) {
          const v = BigInt(t);
          if (v >= -(2n ** 63n) && v < 2n ** 63n) return V.enumv('builtin-res', 'Ok', [V.int(v)]);
          return V.enumv('builtin-res', 'Err', [V.str(`超出 i64 范围: ${t}`)]);
        }
        return V.enumv('builtin-res', 'Err', [V.str(`不是有效的整数: "${t}"`)]);
      }
      case 'parse_f64': {
        const x = Number(s.trim());
        if (s.trim() !== '' && !Number.isNaN(x)) return V.enumv('builtin-res', 'Ok', [V.float(x)]);
        return V.enumv('builtin-res', 'Err', [V.str(`不是有效的浮点数: "${s.trim()}"`)]);
      }
      case 'is_empty': return V.bool(s === '');
      case 'is_alpha': return V.bool(s.length > 0 && /^\p{L}+$/u.test(s));
      case 'is_digit': return V.bool(s.length > 0 && /^\p{Nd}+$/u.test(s));
      case 'is_space': return V.bool(s.length > 0 && /^\s+$/u.test(s));
      case 'is_upper': return V.bool(s.length > 0 && /\p{L}/u.test(s) && s === s.toUpperCase());
      case 'is_lower': return V.bool(s.length > 0 && /\p{L}/u.test(s) && s === s.toLowerCase());
      case 'pad_left': {
        const chars = [...s], n = Number(args[0].v);
        return V.str(n > chars.length ? ' '.repeat(n - chars.length) + s : s);
      }
      case 'pad_right': {
        const chars = [...s], n = Number(args[0].v);
        return V.str(n > chars.length ? s + ' '.repeat(n - chars.length) : s);
      }
      // v0.31 二进制雏形:UTF-8 编码(纯函数;解码见 Vec[u8].to_str)
      case 'to_bytes': {
        const buf = Buffer.from(s, 'utf8');
        this.chargeAllocBytes(buf.length, span);
        return V.vec([...buf].map(b => V.int(BigInt(b), 8, false)));
      }
      default: throw new Panic('M4001', `内部错误:str.${name}`, span);
    }
  }

  enumMethodImpl(recv, name, args, span) {
    // Option / Result
    const isOpt = recv.def === 'builtin-opt';
    const isRes = recv.def === 'builtin-res';
    if (isOpt) {
      const some = recv.tag === 'Some';
      switch (name) {
        case 'is_some': return V.bool(some);
        case 'is_none': return V.bool(!some);
        case 'unwrap': case 'expect':
          if (!some) throw new Panic('M4006', name === 'expect' ? `expect 失败: ${args[0].v}` : '对 None 调用 unwrap()', span);
          return deepCopy(recv.vals[0]);
        case 'unwrap_or': return deepCopy(some ? recv.vals[0] : args[0]);
        default: throw new Panic('M4001', `内部错误:Option.${name}`, span);
      }
    }
    if (isRes) {
      const ok = recv.tag === 'Ok';
      switch (name) {
        case 'is_ok': return V.bool(ok);
        case 'is_err': return V.bool(!ok);
        case 'unwrap': case 'expect':
          if (!ok) throw new Panic('M4006', name === 'expect' ? `expect 失败: ${recv.vals[0].v}` : `对 Err(${displayStr(recv.vals[0])}) 调用 unwrap()`, span);
          return deepCopy(recv.vals[0]);
        case 'unwrap_err':
          if (ok) throw new Panic('M4006', `对 Ok(${displayStr(recv.vals[0])}) 调用 unwrap_err()`, span);
          return deepCopy(recv.vals[0]);
        case 'unwrap_or': return deepCopy(ok ? recv.vals[0] : args[0]);
        default: throw new Panic('M4001', `内部错误:Result.${name}`, span);
      }
    }
    throw new Panic('M4001', `内部错误:枚举 ${recv.name} 没有方法 .${name}`, span);
  }

  boolMethodImpl(recv, name, args, span) {
    switch (name) {
      case 'eq': return V.bool(valueEquals(recv, args[0]));
      case 'to_str': return V.str(displayStr(recv));
      default: throw new Panic('M4001', `内部错误:bool.${name}`, span);
    }
  }

  numMethodImpl(recv, name, args, span) {
    if (recv.t === 'int') {
      switch (name) {
        case 'eq': return V.bool(valueEquals(recv, args[0]));
        case 'cmp': return V.int(BigInt(cmpScalar(recv, args[0])));
        case 'to_str': return V.str(displayStr(recv));
        case 'abs': return V.int(recv.v < 0n ? -recv.v : recv.v, recv.bits, recv.signed);
        case 'to_f32': return V.float(Number(recv.v), 32);
        case 'to_f64': return V.float(Number(recv.v), 64);
        default: return this.intToImpl(recv, name, span);
      }
    }
    switch (name) {
      case 'eq': return V.bool(valueEquals(recv, args[0]));
      case 'cmp': return V.int(BigInt(cmpScalar(recv, args[0])));
      case 'to_str': return V.str(displayStr(recv));
      case 'abs': return V.float(Math.abs(recv.v), recv.bits);
      case 'to_fixed': return V.str(recv.v.toFixed(Number(args[0].v)));
      case 'to_f32': return V.float(recv.v, 32);
      case 'to_f64': return V.float(recv.v, 64);
      case 'is_nan': return V.bool(Number.isNaN(recv.v));
      case 'is_infinite': return V.bool(!Number.isFinite(recv.v) && !Number.isNaN(recv.v));
      default: {
        // float → int 安全转换
        const targets = { to_i8: INT_TYPES.i8, to_i16: INT_TYPES.i16, to_i32: INT_TYPES.i32, to_i64: INT_TYPES.i64, to_u8: INT_TYPES.u8, to_u16: INT_TYPES.u16, to_u32: INT_TYPES.u32, to_u64: INT_TYPES.u64 };
        if (targets[name]) {
          const t = targets[name];
          if (Number.isNaN(recv.v) || !Number.isFinite(recv.v)) return V.enumv('builtin-opt', 'None', []);
          const trunc = BigInt(Math.trunc(recv.v));
          if (!fits(trunc, t.bits, t.signed)) return V.enumv('builtin-opt', 'None', []);
          return V.enumv('builtin-opt', 'Some', [V.int(trunc, t.bits, t.signed)]);
        }
        throw new Panic('M4001', `内部错误:float.${name}`, span);
      }
    }
  }

  intToImpl(recv, name, span) {
    const targets = { to_i8: INT_TYPES.i8, to_i16: INT_TYPES.i16, to_i32: INT_TYPES.i32, to_i64: INT_TYPES.i64, to_u8: INT_TYPES.u8, to_u16: INT_TYPES.u16, to_u32: INT_TYPES.u32, to_u64: INT_TYPES.u64 };
    if (targets[name]) {
      const t = targets[name];
      if (!fits(recv.v, t.bits, t.signed)) return V.enumv('builtin-opt', 'None', []);
      return V.enumv('builtin-opt', 'Some', [V.int(recv.v, t.bits, t.signed)]);
    }
    throw new Panic('M4001', `内部错误:int.${name}`, span);
  }

  // ---------- 运算 ----------
  binopValues(op, l, r, span) {
    switch (op) {
      case '+': case '-': case '*': case '/': case '%': case '<<': case '>>': case '&': case '|': case '^': {
        if (l.t === 'int' && r.t === 'int') return intBin(op, l, r, span);
        if (l.t === 'float' && r.t === 'float') {
          switch (op) {
            case '+': return V.float(l.v + r.v, l.bits);
            case '-': return V.float(l.v - r.v, l.bits);
            case '*': return V.float(l.v * r.v, l.bits);
            case '/': return V.float(l.v / r.v, l.bits);
          }
        }
        if (op === '+' && l.t === 'str' && r.t === 'str') {
          this.chargeAllocBytes(l.v.length + r.v.length, span);
          const out = V.str(l.v + r.v);
          // v1.0.0-rc.2(ADR-012):拼接传播的运行时承载——任一侧污 str,结果跟随
          // (checker v0.77 微调①同构;标记沿 to_bytes 字节化边界继续生效)
          if (l.__taint || r.__taint) out.__taint = true;
          return out;
        }
        throw new Panic('M3008', `运算符 "${op}" 不支持 ${l.t} 与 ${r.t}`, span);
      }
      case '==': return V.bool(valueEquals(l, r));
      case '!=': return V.bool(!valueEquals(l, r));
      case '<': case '<=': case '>': case '>=': {
        const cmp = compareValues(l, r, span);
        switch (op) {
          case '<': return V.bool(cmp < 0);
          case '<=': return V.bool(cmp <= 0);
          case '>': return V.bool(cmp > 0);
          case '>=': return V.bool(cmp >= 0);
        }
        break;
      }
      default:
        throw new Panic('M4001', `内部错误:运算符 ${op}`, span);
    }
  }

  castValue(v, typeAst, span) {
    const tn = typeAst.nt === 'TName' ? typeAst.name.split('.').pop() : null;
    const target = tn ? PRIM_TYPES[tn] : null;
    if (!target) throw new Panic('M4001', '内部错误:as 目标类型', span);
    if (target.k === 'float') {
      if (v.t === 'int') return V.float(Number(v.v), target.bits);
      if (v.t === 'float') return V.float(v.v, target.bits);
    }
    if (target.k === 'int') {
      if (v.t === 'float') {
        if (!Number.isFinite(v.v)) {
          return V.int(target.signed ? (v.v > 0 ? (1n << BigInt(target.bits - 1)) - 1n : -(1n << BigInt(target.bits - 1))) : (v.v > 0 ? (1n << BigInt(target.bits)) - 1n : 0n), target.bits, target.signed);
        }
        const trunc = BigInt(Math.trunc(v.v));
        return clampInt(trunc, target);
      }
      if (v.t === 'int') {
        // 位截断(与 Rust as 语义一致)
        const src = BigInt(v.v);
        const mask = (1n << BigInt(target.bits)) - 1n;
        let bits = ((src % (mask + 1n)) + mask + 1n) % (mask + 1n);
        if (target.signed && bits >= (1n << BigInt(target.bits - 1))) bits -= (1n << BigInt(target.bits));
        return V.int(bits, target.bits, target.signed);
      }
    }
    throw new Panic('M3008', `"as" 不支持 ${v.t} → ${tn}`, span);
  }
}

// ADR-034:分配可观测的采集开关与只读快照。定义为 class 外原型方法以保持 §132 的
// tree 生成器化静态清单锁(leaves 集合只锁 class Interp 内的方法集合)基线不变;
// 二者均非续延方法、不参与生成器化,行为与类方法一致(非枚举、可写、可配置)。
Object.defineProperty(Interp.prototype, 'enableAllocTrace', {
  value: function enableAllocTrace() {
    if (!this.allocTrace) this.allocTrace = createAllocTrace();
    return this.allocTrace;
  },
  writable: true,
  configurable: true,
});
Object.defineProperty(Interp.prototype, 'allocReport', {
  value: function allocReport(meta = {}) {
    return finalizeAllocReport(this.allocTrace, {
      total: this.allocBytes,
      limit: this.maxAlloc,
      engine: meta.engine,
      wasm: meta.wasm,
    });
  },
  writable: true,
  configurable: true,
});

function clampInt(v, t) {
  const min = t.signed ? -(1n << BigInt(t.bits - 1)) : 0n;
  const max = t.signed ? (1n << BigInt(t.bits - 1)) - 1n : (1n << BigInt(t.bits)) - 1n;
  if (v < min) v = min;
  if (v > max) v = max;
  return V.int(v, t.bits, t.signed);
}

function cmpScalar(l, r) {
  const c = compareValues(l, r, null);
  return c < 0 ? -1 : c > 0 ? 1 : 0;
}

// v1.26.x(ADR-036 T2 Option C):BinaryHeap 比较与上滤/下滤(O(log n) / O(n) heapify)。
// 比较口径对齐 Vec.sort 的 `a<b ? -1 : a>b ? 1 : 0`(数值按 </>;str 按 UTF-16 码元字典序;NaN 比较返回 0)。
function heapCmp(x, y, span) {
  if ((x.t === 'int' || x.t === 'float') && (y.t === 'int' || y.t === 'float')) {
    return x.v < y.v ? -1 : x.v > y.v ? 1 : 0;
  }
  if (x.t === 'str' && y.t === 'str') return x.v < y.v ? -1 : x.v > y.v ? 1 : 0;
  throw new Panic('M4001', 'heap:元素不支持堆序(仅整数/浮点/str)', span);
}
function heapSiftUp(a, i, span) {
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (heapCmp(a[i], a[p], span) <= 0) break;
    const t = a[i]; a[i] = a[p]; a[p] = t;
    i = p;
  }
}
function heapSiftDown(a, i, n, span) {
  for (;;) {
    const l = i * 2 + 1;
    if (l >= n) break;
    let best = l;
    const r = l + 1;
    if (r < n && heapCmp(a[r], a[l], span) > 0) best = r;
    if (heapCmp(a[best], a[i], span) <= 0) break;
    const t = a[i]; a[i] = a[best]; a[best] = t;
    i = best;
  }
}

function compareValues(l, r, span) {
  if (l.t === 'int' && r.t === 'int') return l.v < r.v ? -1 : l.v > r.v ? 1 : 0;
  if (l.t === 'float' && r.t === 'float') return l.v < r.v ? -1 : l.v > r.v ? 1 : 0;
  if (l.t === 'str' && r.t === 'str') return l.v < r.v ? -1 : l.v > r.v ? 1 : 0;
  throw new Panic('M3008', `不能比较 ${l.t} 与 ${r.t}`, span);
}

function asF64(v) {
  if (v.t === 'float') return v.v;
  if (v.t === 'int') return Number(v.v);
  throw new Panic('M3008', '需要浮点数参数');
}

// ===================== 内置函数实现(参数向量形式,树遍历与 VM 两引擎共用)=====================

// v0.69(ADR-005):eval 的 Err 载荷组装——恒为 --json 协议同构 JSON(diagJson 同源映射)。
// 诊断按 (line,col) 排序(全部位于 '<eval>' 单一虚拟文件内,无需 file 维)。
function evalSortDiags(diags) {
  return diags.slice().sort((a, b) =>
    (a.span?.line ?? 0) - (b.span?.line ?? 0) || (a.span?.col ?? 0) - (b.span?.col ?? 0));
}
function evalErrV(diags) {
  return V.enumv('builtin-res', 'Err', [V.str(JSON.stringify({ ok: false, diagnostics: diagJson(diags) }))]);
}

const EVAL_FILE = '<eval>';

export const BUILTIN_IMPLS = {
  print(host, args) {
    host.write(displayStr(args[0]) + '\n');
    return UNIT;
  },
  eprint(host, args) {
    host.writeErr(displayStr(args[0]) + '\n');
    return UNIT;
  },
  // 不分页:不附加换行(精确输出,与 print 互补)
  print_raw(host, args) {
    host.write(displayStr(args[0]));
    return UNIT;
  },
  str(host, args) {
    return V.str(displayStr(args[0]));
  },
  debug(host, args) {
    return V.str(debugStr(args[0]));
  },
  assert(host, args, span) {
    if (!args[0].v) {
      throw new Panic('M4008', args[1] ? args[1].v : '断言失败', span);
    }
    return UNIT;
  },
  assert_eq(host, args, span) {
    if (!valueEquals(args[0], args[1])) {
      throw new Panic('M4008', `assert_eq 失败:左 = ${debugStr(args[0])},右 = ${debugStr(args[1])}`, span);
    }
    return UNIT;
  },
  panic(host, args, span) {
    throw new Panic('M4001', args[0].v, span);
  },
  contract_fail(host, args, span) {
    const msg = args[0].v;
    const actual = args.length > 1 ? debugStr(args[1]) : 'false';
    throw new Panic('M4015', `${msg} (实际: ${actual})`, span);
  },
  // v0.69(ADR-005):eval——运行时编译执行(独立编译单元,显式能力 with eval)。
  // 内层恒 tree 参考实现(new Interp,sync 子解释器先例 interp.js 同款;不用 VMInterp——
  // interp.js→vm.js 是 ESM 循环导入,且 tree 无字节码编译面,内层失败模式只剩编译诊断/
  // panic/熔断三类,Err 化干净完整;ADR-005 清单 5 裁决微调)。全部 M 检查在内层原档执行
  // 零降级;编译失败/panic/配额熔断一律 Err 化(--json 协议同构),panic 不穿透边界——
  // 内层程序的失败是外层的值,不是外层的崩溃。仅 Panic 与 MingError(内层模块装载失败,
  // 如 use 目标不可读 → M3022)Err 化;其余异常不吞(继续抛——不掩盖 bug)。
  eval(host, args) {
    // 嵌套深度守卫(v0.69 审查 MAJOR-1):每层 new Interp 的 depth 归零(interp.js:589 只守
    // 单引擎调用栈),eval 链式自递归不经过它 → JS 栈耗尽抛 RangeError 穿透 Err 化边界
    // (bin 兜底转 M4005 exit 101,外层 Err 分支永不执行)。host 上计嵌套深度,超限走既有
    // Panic → Err 化通道;finally 保证 Err/panic 路径同样减计。
    host.evalDepth = (host.evalDepth ?? 0) + 1;
    if (host.evalDepth > 64) {
      // 直接抛(尚在 try 之外);panic 穿透各层 finally 逐层减计,由第 64 层 evalInner 的
      // catch 转 Err 值——外层程序收到 Err("eval 嵌套过深")而非进程崩溃。
      throw new Panic('M4005', 'eval 嵌套过深(>64 层);提示:eval 内层是独立编译单元,链式自递归不受引擎递归深度守卫保护', null);
    }
    try {
      return evalInner(host, args);
    } catch (e) {
      // JS 栈耗尽(RangeError)发生在远低于 64 层的某层(每层 eval 的 parser/checker/interp
      // 递归消耗远大于引擎递归守卫的一层)——沿途各层 re-throw,仅最外层 eval 边界(depth=1)
      // 转 Err:此时栈已回卷,有充足余量构造 Err 载荷(消息与 CLI M4005 兜底逐字同款)。
      if (e instanceof RangeError && host.evalDepth === 1) {
        const d = new Diagnostic('M4005', 'error', '调用栈过深(递归或嵌套过深);提示:改写为循环', { file: EVAL_FILE, line: 0, col: 0 });
        return V.enumv('builtin-res', 'Err', [V.str(JSON.stringify({ ok: false, diagnostics: [d.toJson()] }))]);
      }
      throw e;
    } finally {
      host.evalDepth--;
    }
  },
};

function evalInner(host, args) {
  const src = args[0].v;
    let result;
    try {
      const checker = new Checker(EVAL_FILE, () => src);
      result = checker.run();
    } catch (e) {
      // 内层模块装载失败属内层编译单元的失败(ADR-005 §2.2"编译失败一律 Err 化")
      if (e instanceof MingError) return evalErrV(evalSortDiags(e.diags));
      throw e;
    }
    // 内层有 error 级诊断 → Err 化全量诊断(按 (line,col) 排序;警告不阻断,随载荷携带)
    if (result.diags.some(d => d.severity === 'error')) {
      return evalErrV(evalSortDiags(result.diags));
    }
    // 诊断源码摘录(REPL 同款):内层诊断 file='<eval>',span 指向字符串内坐标
    cacheSourceLines(EVAL_FILE, src);
    // 配额沿 sync 子解释器先例全量继承(maxSteps/maxAlloc/maxMs,按调用重置;放大窗口
    // ADR-005 §5 ⑤ 如实登记)。maxSteps 为 Infinity 时沿 spawn/sync 先例(interp.js:2112
    // 同款)收敛到 500M 有界兜底——外层未开配额时内层死循环不悬挂宿主。
    // capture:true 拦截内层 print/eprint 进 Ok 载荷。
    // 注意:两引擎都经 impl(host, args, span) 脱离对象调用,host 才是解释器实例,不能用 this。
    const inner = new Interp(result, { out: host.out, errOut: host.errOut, capture: true, stdin: host.stdin, noWasm: host.noWasm, maxSteps: host.maxSteps === Infinity ? 500_000_000 : host.maxSteps, maxAlloc: host.maxAlloc, maxMs: host.maxMs, evalDepth: host.evalDepth });
    try {
      // 复用 run 入口路径;缺 main 抛 Panic('M3023') → 下方 catch 转 Err。
      // Ok 载荷 = 捕获 stdout;退出码语义属进程边界,不进 v1 Err 判定(ADR-005 清单 4)。
      inner.runMain([]);
    } catch (e) {
      if (e instanceof Panic) {
        // 运行时失败单条合成诊断(panic M4001/M4003/... 与熔断 M4001/M4011/M4012 同通道);
        // Err 路径丢弃内层已捕获输出(flushCaptured 不调用,随 inner 一起被回收)
        const d = new Diagnostic(e.code, 'error', e.message, e.span ?? { file: EVAL_FILE, line: 0, col: 0 });
        return V.enumv('builtin-res', 'Err', [V.str(JSON.stringify({ ok: false, diagnostics: [d.toJson()] }))]);
      }
      throw e;
    }
    return V.enumv('builtin-res', 'Ok', [V.str(inner.flushCaptured())]);
}

// 闭包创建时对环境链做深拷贝快照(值语义:捕获后与外部脱钩)
// ---------- 任务边界 wire 序列化(v0.14)----------
// 支持跨任务类型:int/u64/float/bool/str/unit/Json/Vec/Map(递归)、Option/Result(标量成分);
// 不支持:struct/enum(用户)/闭包/函数值/句柄(结构含 AST 引用,克隆后身份失效)。
// v0.94(O1 审查 B1):float 值无损 wire 编码。有限值保留裸 number 形态(旧产物 /
// 旧 worker 消息完全兼容);NaN/±Infinity/-0 是 JSON 不可表示值,用白名单字符串标记
// (裸 number 经 JSON.stringify 会变成 null 或 0——AOT dist 曾把 1e308*10 变 null、
// 把 -0.0 变 +0)。bits 随 wire 携带(f32 池常量 AOT 不再退化为 f64);缺省 64 兼容
// 旧产物。注意 -0 与 0 的判定必须用 Object.is(x, -0),x === -0 恒真。
const FLOAT_WIRE_SPECIALS = new Set(['NaN', 'Infinity', '-Infinity', '-0']);
function floatToWire(x) {
  if (Number.isNaN(x)) return 'NaN';
  if (x === Infinity) return 'Infinity';
  if (x === -Infinity) return '-Infinity';
  if (Object.is(x, -0)) return '-0';
  return x;
}
function floatFromWire(x) {
  if (typeof x === 'number') return x;
  switch (x) {
    case 'NaN': return NaN;
    case 'Infinity': return Infinity;
    case '-Infinity': return -Infinity;
    case '-0': return -0;
    default: throw new Error('非法 float wire 值: ' + String(x));
  }
}
// artifact.js validateArtifact 消费(值域单一事实来源,避免两处白名单漂移)
export function isWireFloatValue(x) {
  return typeof x === 'number' || FLOAT_WIRE_SPECIALS.has(x);
}

export function vToWire(v) {
  switch (v.t) {
    case 'int': return { w: 'int', bits: v.bits, signed: v.signed, v: v.v.toString() };
    case 'float': return { w: 'float', bits: v.bits, v: floatToWire(v.v) };
    case 'bool': return { w: 'bool', v: v.v };
    // 审查 B1(c):污 str 的 wire 值带 t 键(spawn 任务参数/serve 载荷/任务返回;
    // 净 str 无 t 键 → wire 形态与修复前逐字相同)
    case 'str': return { w: 'str', v: v.v, t: v.__taint ? 1 : undefined };
    case 'unit': return { w: 'unit' };
    // 审查终修 1:污 Json 的 wire 值带 t 键(spawn 任务参数/任务返回;净 Json 无 t 键
    // → wire 形态与修复前逐字相同)
    case 'json': return { w: 'json', kind: v.kind, v: jsonWireOf(v), t: v.__taint ? 1 : undefined };
    // 审查 B1(c) vec 侧:污 vec 的 wire 值带 t 键(净 vec 无 t 键 → 形态逐字不变)
    case 'vec': return { w: 'vec', a: v.a.map(vToWire), t: v.__taint ? 1 : undefined };
    case 'map': {
      // R2(v1.27.2):可选 kt = 键类型标签(纯 JSON 数据);缺省/旧 wire 保持旧启发式行为。
      const w = { w: 'map', e: [...v.m.entries()].map(([k, val]) => [wireKey(k), vToWire(val)]) };
      if (v.__keyTy) w.kt = v.__keyTy;
      return w;
    }
    case 'enum': {
      if (v.def === 'builtin-opt') {
        return { w: 'opt', some: v.tag === 'Some', v: v.vals.length ? vToWire(v.vals[0]) : null };
      }
      if (v.def === 'builtin-res') {
        return { w: 'res', ok: v.tag === 'Ok', v: v.vals.length ? vToWire(v.vals[0]) : null };
      }
      throw new Error('用户枚举不能跨任务传递');
    }
    case 'tuple': return { w: 'tuple', a: v.a.map(vToWire) };
    default:
      throw new Error(v.t + ' 不能跨任务传递');
  }
}

function jsonWireOf(v) {
  switch (v.kind) {
    case 'null': return null;
    case 'bool': case 'num': case 'str': return v.v;
    case 'arr': return v.v.map(x => jsonWireOf(x));
    case 'obj': { const o = {}; for (const [k, val] of v.v) o[k] = jsonWireOf(val); return o; }
    default: return null;
  }
}

function wireKey(k) {
  if (typeof k === 'bigint') return { w: 'int', v: k.toString() };
  if (typeof k === 'boolean') return { w: 'bool', v: k };
  if (typeof k === 'number') return { w: 'float', v: floatToWire(k) };
  return { w: 'str', v: k };
}

export function wireToV(w) {
  switch (w.w) {
    case 'int': return V.int(BigInt(w.v), w.bits, w.signed);
    case 'float': return V.float(floatFromWire(w.v), w.bits ?? 64);
    case 'bool': return V.bool(w.v);
    // 审查 B1(c):污 str 跨任务/serve wire 保留 __taint(t 键仅在污值出现;
    // JSON.stringify 丢弃 undefined → 净 str wire 形态逐字不变,双向兼容)
    case 'str': return w.t ? taintStr(V.str(w.v)) : V.str(w.v);
    case 'unit': return UNIT;
    // v0.62(S2 serve 修复):顶层 Json 值此前被 jsonUnwire 多包一层(V.json 外壳)——
    // Ming Json obj 表示是 {t:'json', kind:'obj', v: Map},而非 v: V.json(...);
    // 双重包裹使 .get/.as_* 全部落 j.v.has is not a function。spawn/join 顶层 Json 载荷
    // 同受影响(潜伏 bug,serve 请求载荷首触达)。取 .v 解一层,nested 值(jsonUnwire
    // 返回的 V.json)不受影响——与 parseJsonText 的表示对齐。
    // 审查终修 2:污 Json 的 wire 值带 t 键——根级 __taint 恢复(jsonMethodImpl 包装器
    // 向下传播已就绪,根级恢复即充分;净 Json 无 t 键 → 构造形态与修复前逐字相同)
    case 'json': {
      const outJ = { t: 'json', kind: w.kind, v: jsonUnwire(w.kind, w.v).v };
      if (w.t) outJ.__taint = true;
      return outJ;
    }
    // 审查 B1(c) vec 侧:污 vec 的 wire 值带 t 键(to_hex 从接收者保标的读取位跨
    // spawn/serve 边界不断档;净 vec 无 t 键,wire 形态与修复前逐字相同)
    case 'vec': {
      const outV = V.vec(w.a.map(wireToV));
      if (w.t) outV.__taint = true;
      return outV;
    }
    case 'map': {
      const m = new Map();
      for (const [k, val] of w.e) m.set(unwireKey(k), wireToV(val));
      const outM = V.map(m);
      // R2(v1.27.2):旧 wire 缺 kt → 旧启发式显示行为;新 wire kt 存在则恢复键类型标签。
      if (w.kt !== undefined && w.kt !== null) outM.__keyTy = w.kt;
      return outM;
    }
    case 'opt': return w.some ? V.enumv('builtin-opt', 'Some', [wireToV(w.v)]) : V.enumv('builtin-opt', 'None', []);
    case 'res': return w.ok ? V.enumv('builtin-res', 'Ok', [wireToV(w.v)]) : V.enumv('builtin-res', 'Err', [wireToV(w.v)]);
    case 'tuple': return V.tuple(w.a.map(wireToV));
    default: throw new Error('未知 wire 类型 ' + w.w);
  }
}

function jsonUnwire(kind, v) {
  switch (kind) {
    case 'null': return V.json('null', null);
    case 'bool': return V.json('bool', v);
    case 'num': return V.json('num', v);
    case 'str': return V.json('str', v);
    case 'arr': return V.json('arr', v.map(x => jsonUnwire(kindOfJson(x), x)));
    case 'obj': {
      const m = new Map();
      for (const [k, val] of Object.entries(v)) m.set(k, jsonUnwire(kindOfJson(val), val));
      return V.json('obj', m);
    }
    default: return V.json('null', null);
  }
}

function kindOfJson(v) {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'number') return 'num';
  if (typeof v === 'string') return 'str';
  if (Array.isArray(v)) return 'arr';
  return 'obj';
}
function unwireKey(k) {
  if (k.w === 'int') return BigInt(k.v);
  if (k.w === 'bool') return k.v;
  if (k.w === 'float') return floatFromWire(k.v);
  return k.v;
}

// v1.23.1(自审):M4022「宿主 Promise reject」的**唯一**消息模板 —— 引擎 AWAIT 的 `error` 分支
// 与 raiseHostReject(驱动在被 await 的句柄已 reject 时调用)共用。与 v1.21 驱动侧文本逐字相同,
// 改这里 = 改全仓(ADR-028 §5 R9:双路径必漂移)。
// v1.25.1(plan §22.3 P1-1):本模板由 src/vm.js 模块级**下沉到此**(同赴的还有 hostReadyValue /
// hostPendingLimit / hostReservePending / checkAbandonedHostFutures)。归属判据 = 反向 import
// (interp.js → vm.js)会造 ESM 循环(ADR-005 §9 已踩过),方向只能是 vm.js → interp.js;
// 而模板与用它的机制必须**同住一处**,否则 M4022 文本回落到两处手抄。
export function hostRejectMessage(name, err) {
  return `宿主端口 ${name} 违反宿主协议:throw ${err?.message ?? String(err)}(宿主实现必须在 --host 模块内按协议返回值)`;
}

// ===================== v1.21 宿主编组(ADR-030 §6.4)=====================
// 出向(Ming → 宿主 JS):整型通道**原样**——安全范围内是 JS number,超出 2^53-1 是
// BigInt(与 V.int 同一表示)。不二次转换的理由(§6.4 裁决):一律 BigInt 会让宿主拿到
// `42n` 与 JS 生态默认值不一致;一律 number 会让 i64/u64 超 2^53 静默丢精度。
// f64/bool/str 零转换(str 的运行期表示就是 JS string);Json 深拷贝成 JS 值,
// 对象键序 = Ming Map 插入序(与既有 jsonWireOf 同一条实现)。
export function hostArgToJs(v) {
  if (!v || typeof v !== 'object') return v;
  switch (v.t) {
    case 'int': return v.v;
    case 'float': return v.v;
    case 'bool': return v.v;
    case 'str': return v.v;
    case 'json': return jsonWireOf(v);
    default: return undefined;
  }
}

// 入向(宿主 JS → Ming):**第一层** = V.int 表示归一(§5.5 ①,plan R4)。
// **第二层**(窄型 normBindValue,越界 M4002)必须由调用方在同一位置**按固定顺序
// 追加**——顺序颠倒会让窄型检查看到错误的位宽标签(`await f()+100u8` 的 fits 门按
// 注入值的 bits 判定,不归一则按 64 位判定,溢出静默)。
// 返回 { ok:true, v } 或 { ok:false, reason }(reason = M4022 的原因位,§6.3 表)。
export function hostResultToMing(r, kind, decl) {
  switch (kind) {
    case 'int': {
      // 接受安全整数 number 与 BigInt(§6.4 整型通道)。三个失败面分开(§6.3 表):
      //   · 非 number/BigInt(undefined/函数/symbol/对象)→ bad-return(载体不符)
      //   · number 但非安全整数(1.5 / NaN / 2**60)→ bad-int(数值面不符)
      //   · 超出**声明宽度/符号** → rangeFail(调用方映射 M4002,ADR-030 §6.4/§5.5)
      // W1(审查):原先硬编码 V.int(r, 64, true) + declaredSpecOfTy 对 bits=64 返回 null
      // → 64 位两型的宽度/符号**完全不校验**(`-> i64` 收 2^63、`-> u64` 收 -1 静默通过),
      // 且合法 u64 值 2^63 被标成有符号后 +1u64 误报 M4002。故在此按声明宽度归一。
      // 注意:不能只靠 normBindValue —— 它对"同宽同符号"走早退(v.bits===spec.bits && v.signed===spec.signed),
      // 恰好会跳过越界检查;而 hostResultToMing 产出的正是 64/有符号,故 64 位检查必须在这里做。
      const bits = decl && typeof decl.bits === 'number' ? decl.bits : 64;
      const signed = decl && decl.signed !== undefined ? !!decl.signed : true;
      let raw;
      if (typeof r === 'bigint') raw = r;
      else if (typeof r === 'number') {
        if (!Number.isSafeInteger(r)) return { ok: false, reason: 'bad-int' };
        raw = r;
      } else return { ok: false, reason: 'bad-return' };
      if (!fits(raw, bits, signed)) return { ok: false, rangeFail: true, raw, bits, signed };
      return { ok: true, v: V.int(raw, bits, signed) };
    }
    case 'float':
      // ±Infinity / NaN 照收(IEEE,与语言内 f64 语义一致)
      if (typeof r !== 'number') return { ok: false, reason: 'bad-return' };
      return { ok: true, v: V.float(r, 64) };
    case 'bool':
      // 不做真值化(语言立场):0/1、"true" 一律 bad-bool
      if (typeof r !== 'boolean') return { ok: false, reason: 'bad-bool' };
      return { ok: true, v: V.bool(r) };
    case 'str':
      if (typeof r !== 'string') return { ok: false, reason: 'bad-str' };
      return { ok: true, v: V.str(r) };
    case 'json':
      return jsonFromJs(r, new Set());
    default:
      return { ok: false, reason: 'bad-return' };
  }
}

// Json 入向:深拷贝成 Ming Json 值;对象键序 = JS 对象自有属性序(规范确定,不排序)。
// fail-closed(plan H3):函数 / symbol / undefined / BigInt 元素 / 循环引用 → bad-return。
function jsonFromJs(x, seen) {
  if (x === null) return { ok: true, v: V.json('null', null) };
  const t = typeof x;
  if (t === 'boolean') return { ok: true, v: V.json('bool', x) };
  if (t === 'number') return { ok: true, v: V.json('num', x) };
  if (t === 'string') return { ok: true, v: V.json('str', x) };
  // function / symbol / undefined / bigint 都不是 Json 载体(§6.4 失败面)
  if (t !== 'object') return { ok: false, reason: 'bad-return' };
  if (seen.has(x)) return { ok: false, reason: 'bad-return' }; // 循环引用
  seen.add(x);
  try {
    if (Array.isArray(x)) {
      const arr = [];
      for (const el of x) {
        const r = jsonFromJs(el, seen);
        if (!r.ok) return r;
        arr.push(r.v);
      }
      return { ok: true, v: V.json('arr', arr) };
    }
    const m = new Map();
    for (const k of Object.keys(x)) {
      const r = jsonFromJs(x[k], seen);
      if (!r.ok) return r;
      m.set(k, r.v);
    }
    return { ok: true, v: V.json('obj', m) };
  } finally {
    seen.delete(x); // 只拦**循环**引用;同一子对象在多处出现是合法的
  }
}

// ADR-011 P1+P2(#82):自由变量过滤快照——闭包创建点(v0.99)与复制点(本版)共用的
// 唯一环境快照路径,取代已删除的旧"全链全量深拷"快照函数(其创建点唯一调用点已于
// P1 改线,函数本体连同其 env 门控的调试序号观测字段于 P2 删除——全仓零消费者,
// 且序号变量从未声明,门控开启路径本就是 ReferenceError 隐患;精确名与裁决记录见
// ADR-011 §6 P2 行):
// 只深拷 body 求值时可经 env 链按名到达的绑定,未引用绑定不进闭包。语义等价
// (ADR-011 §2.1):闭包值的全部语言可观察面 = 调用它(body 求值);body 求值只能经
// lookupVar/declaredNarrowTy 按名触达 env 链,名字不在自由集的绑定不可达,拷贝与否/
// 是否共享不可观察;可达绑定逐名深拷 → 逐名命中同值。
// 成本 O(自由变量数 × 嵌套内容) + O(free × 链深) 的 owner 解析,与链上无关绑定
// (如 p_big_parent 的 10000 元素 Vec)无关。
function captureEnvFor(body, params, chain) {
  // 步骤 1:自由变量集——frenames.js 单一事实来源,与 compiler compileLambda 捕获计划
  // 同款调用(bound = 形参名;纯过近似语义原样:内层 let/嵌套 lambda 绑定名不排除,
  // collectLambdaLocals 承重死代码勿修——ADR-011 M1 禁令)。结果缓存在 Lambda body
  // AST 节点(创建/复制共用;AST 随 parse 生成、生命周期单次编译,无失效面)。
  let free = body.__freeNames;
  if (!free) {
    const bound = new Set();
    for (const p of params) bound.add(p.name);
    const out = [];
    collectFreeNames(body, bound, out, new Set());
    free = new Set(out);
    body.__freeNames = free;
  }
  // 零自由变量快路径(free.size === 0):链上无可认领绑定——body 不引用任何链上名字,
  // 帧内容(含 tys/localFns)按 §2.1 不可观察论证不可达,重建 = 等深空壳帧链(与一般
  // 路径空 claims 的输出逐字段一致:vars 空 Map/localFns·tys undefined/mod 逐帧共享)。
  // 省去 claims Map + frames 数组 + Set 迭代器三次分配——p_bind_closure_hot 形态
  // (1M 次 let 复制零自由闭包)的热路径,ADR-011 §3.1.5"墙钟同量级"要求(实测无快路径
  // P2 较 P1 +8~10%,快路径后平价;深度保持不变,复制计数仍 = 1 条目/次)。
  if (free.size === 0) {
    let acc0 = null;
    for (let e = chain; e; e = e.parent) acc0 = { vars: new Map(), parent: acc0, mod: e.mod, localFns: undefined, tys: undefined };
    return acc0;
  }
  // 步骤 2:owner 解析——逐名沿 chain 找最近绑定层(lookupVar 逐字口径:帧内先 vars
  // 后 localFns,最近绑定层胜);命中帧认领该名;全链未命中(模块项/内建)→ 丢弃。
  const claims = new Map();
  for (const name of free) {
    for (let e = chain; e; e = e.parent) {
      if (e.vars.has(name) || e.localFns?.has(name)) {
        let c = claims.get(e);
        if (!c) { c = { vars: new Set(), localFns: new Set() }; claims.set(e, c); }
        if (e.vars.has(name)) c.vars.add(name); else c.localFns.add(name);
        break;
      }
    }
  }
  // 步骤 3:深度保持过滤重建——为链上每一帧建新帧(空壳也保留:遮蔽关系靠帧序不变性,
  // 塌缩空帧的微优化登记不做——ADR-011 复核位 #4);新帧 vars = 该帧被认领绑定的深拷;
  // tys = 认领名的相应子集(t1 锚:窄型捕获重赋值归一不断档);localFns = 命中条目浅拷
  // (t4 锚;条目对象共享——A-LF 审计项维持现状;兄弟/递归解析经 callLocalFn 的
  // sig.env.localFns 原表进行,不依赖快照帧的表);
  // parent 逐层挂接;mod 共享引用。
  const frames = [];
  for (let e = chain; e; e = e.parent) frames.push(e);
  let acc = null;
  for (let i = frames.length - 1; i >= 0; i--) {
    const src = frames[i];
    const claim = claims.get(src);
    const vars = new Map();
    let localFns, tys;
    if (claim) {
      for (const name of claim.vars) {
        vars.set(name, deepCopy(src.vars.get(name)));
        if (src.tys?.has(name)) {
          if (!tys) tys = new Map();
          tys.set(name, src.tys.get(name));
        }
      }
      if (claim.localFns.size) {
        localFns = new Map();
        for (const name of claim.localFns) localFns.set(name, src.localFns.get(name));
      }
    }
    acc = { vars, parent: acc, mod: src.mod, localFns, tys };
  }
  return acc;
}

// 给 Lambda 记录类型提示(调用闭包时需要 ret 类型)
export function annotateLambdas(program) {
  void program;
}

void T_STR; void T_BOOL; void T_UNIT; void unify; void typeStr; void mkOpt; void mkRes; void resolveT; void err;
