// checker.js — Ming 类型检查器。
// 职责:多文件模块加载、名字解析、双向类型检查与推断、穷尽性检查、
//       流分析(缺 return)、可变性检查、内置方法签名表、结构化诊断。
//
// 类型表示(普通对象):
//   {k:'int',bits,signed} {k:'float',bits} {k:'bool'} {k:'str'} {k:'unit'} {k:'never'}
//   {k:'vec',el} {k:'map',kt,vt} {k:'opt',el} {k:'res',ok,err}
//   {k:'tuple',ts} {k:'fn',ps,ret}
//   {k:'struct',name,def,targs} {k:'enum',name,def,targs}   — def 指向 Decl,按引用比较
//   {k:'range',el}
//   {k:'ptr',el,mut}   — v0.54:不透明指针(仅 el=u8;mut 区分 Ptr[mut u8]/Ptr[u8],无隐式转换)
//   {k:'slice',el}     — v0.87(ADR-009 S2):块内线性只读视图(仅 el=u8;块内线性由 M3051 静态保证)
//   {k:'untrusted',el} — v0.61(ADR-002):污点标签 Untrusted[T](编译期,运行时擦除;载体 v1 仅 str)
//   {k:'param',name}   — 泛型参数(检查体内)
//   {k:'var',id}       — 推断变量,由 binds 解析

import { err, warn, MingError, CODE_HINTS } from './diag.js';
import { parse, patternBrief } from './parser.js';
import { linFromInt, linAdd, linMulConst, linIsConst, linEvalAt, proveImplication, solveDiffConstraints, computeSummaries } from './prover.js';
import * as nodeFs from 'node:fs';
import * as nodePath from 'node:path';

// C1(plan §26.1):线性形式的共享空系数表(只读)。linAdd/linMulConst/substLinearForm 等
// 代数 helper 一律新建 Map(不原地改输入);linOfExpr/linOfBoundExpr 可直接复用已存形式的
// 系数表/空表,免去每子表达式一次 Map 克隆(50k 语句 check 的 GC 热点)。
const EMPTY_LIN_COEFFS = new Map();

// ===================== 类型工具 =====================

export const T_BOOL = { k: 'bool' };
export const T_STR = { k: 'str' };
export const T_UNIT = { k: 'unit' };
export const T_NEVER = { k: 'never' };

export function tint(bits, signed = true) { return { k: 'int', bits, signed }; }
export function tfloat(bits) { return { k: 'float', bits }; }
export function mkVec(el) { return { k: 'vec', el }; }
export function mkMap(kt, vt) { return { k: 'map', kt, vt }; }
export function mkOpt(el) { return { k: 'opt', el }; }
export function mkRes(ok, er) { return { k: 'res', ok, err: er }; }
export function mkTuple(ts) { return { k: 'tuple', ts }; }
export function mkFn(ps, ret, effects = new Set()) { return { k: 'fn', ps, ret, effects }; }
export function mkRange(el) { return { k: 'range', el }; }
export function mkJoin(el) { return { k: 'join', el }; }
// v0.54:Ptr 类型面 {k:'ptr', el, mut};el 当前只允许 u8(检查器 resolveTypeAst 强制)
// v0.87(ADR-009 S2):Slice 类型面 {k:'slice', el};el 当前只允许 u8(ADR-009 §2.2:v1 仅
// 字节视图,Slice[str]/泛型 Slice 登记另裁)。块内线性不由类型面表达,由 M3051 逃逸门禁保证。
export function mkSlice(el) { return { k: 'slice', el }; }
export function mkPtr(el, mut = false) { return { k: 'ptr', el, mut: !!mut }; }
// v0.61(ADR-002):污点标签 {k:'untrusted', el};el 允许 str/Json(载体 v1 仅 str,
// v0.68 ADR-004 §2.4 扩 Json,resolveTypeAst 白名单强制)。
// 编译期标签、运行时擦除:值表示与载体相同,运行时分发零改动。
export function mkUntrusted(el) { return { k: 'untrusted', el }; }
// v1.20.0(plan §16.1/§16.3,ADR-027 §7.2):future 类型形态 {k:'future', el}——只由
// `async fn f(...) -> U` 的**调用类型**产生(fn(T) -> Future[U]);`await` 是唯一消费者
// (Future[U] → U)。D1 三条硬口径:
//   ① 用户不可构造(无字面量/无构造器/类型标注位不识别 Future 名——M3001);
//   ② 不可 `as` 转换(As 只认数值),不参与与普通类型的 unify(M3002);
//   ③ Future[T] 之间可统一(同构递归)——支持 let 存储/传递/赋值。
// 运行时擦除(v1 调用点急切求值,§7.2.2 明文允许"已就绪优化为同步取结果"):值表示 = U。
export function mkFuture(el) { return { k: 'future', el }; }

export const INT_TYPES = {
  i8: tint(8, true), i16: tint(16, true), i32: tint(32, true), i64: tint(64, true),
  u8: tint(8, false), u16: tint(16, false), u32: tint(32, false), u64: tint(64, false),
};
export const FLOAT_TYPES = { f32: tfloat(32), f64: tfloat(64) };
export const PRIM_TYPES = { ...INT_TYPES, ...FLOAT_TYPES, bool: T_BOOL, str: T_STR };

export function tvar(binds = null) {
  const t = { k: 'var', id: nextVarId++ };
  if (binds) binds.set(t.id, t);
  return t;
}
let nextVarId = 0;
export function resetVarIds() { nextVarId = 0; }

// v0.55:调用结果符号前缀。Ming 标识符只允许 [A-Za-z0-9_],`$` 不会出现在用户标识符中
// → 符号既不会与形参/局部变量冲突,也不会与 prover 的锚点 '\u0000src' 冲突。
// 每个调用点按直线段遍历序编号(res$0, res$1, ...),保证确定性。
const CALL_RESULT_SYM_PREFIX = 'res$';

// v0.75(plan §4.10 残留裸栈崩溃面清零):checker 表达式递归深度上限——裸栈 RangeError
// → 稳定 M4005[stack-overflow] 诊断(运行时"栈溢出"语义本名,复用零新增码;先例 =
// v0.73 parser exprDepth 复用 M2001 的变体模式 + interp.js 调用栈 depth>250 守卫)。
// 阈值依据(2026-11-16 本机实测,Node v24/win32-x64;直连 Checker API 与 CLI 双口径一致,
// 二分到个位):方法调用链 ".replace(...)" ×N 最低崩点 814 / 成员链 .len ×1291 /
// 二元链 1+1+… ×1465 / 下标链 v[0]… ×2068。守卫计数 = checkExpr 递归层数。
// 450 层 ≈ 最低崩点的 55%(v0.73 审查口径:留跨机余量,V8 帧大小随版本浮动 ±30% 量级)。
// 合法程序实测(examples+tools 32 文件)表达式检查深度远低于 100,fuzz 生成器表达式
// 预算 ≤3 层——阈值余量一个数量级,正常程序绝不触发(§78 v78.6 锁定)。
const CHECK_DEPTH_LIMIT = 450;

// v0.75:const 初始化器走 constExprType 独立递归(不经 checkExpr),实测裸崩点 ~2200
// (2100 存活/2200 崩)——同口径守卫,1200 层 ≈ 54%。
const CONST_DEPTH_LIMIT = 1200;

export function resolveT(t, binds) {
  while (t && t.k === 'var' && binds.has(t.id)) t = binds.get(t.id);
  return t;
}

function occurs(t, id, binds) {
  t = resolveT(t, binds);
  if (!t) return false;
  switch (t.k) {
    case 'var': return t.id === id;
    case 'vec': return occurs(t.el, id, binds);
    case 'map': return occurs(t.kt, id, binds) || occurs(t.vt, id, binds);
    case 'opt': return occurs(t.el, id, binds);
    case 'res': return occurs(t.ok, id, binds) || occurs(t.err, id, binds);
    case 'tuple': return t.ts.some(x => occurs(x, id, binds));
    case 'fn': return t.ps.some(x => occurs(x, id, binds)) || occurs(t.ret, id, binds);
    case 'range': return occurs(t.el, id, binds);
    case 'ptr': return occurs(t.el, id, binds);
    case 'slice': return occurs(t.el, id, binds);
    case 'untrusted': return occurs(t.el, id, binds);
    case 'future': return occurs(t.el, id, binds); // v1.20.0 async
    case 'struct': case 'enum': return (t.targs ?? []).some(x => occurs(x, id, binds));
    default: return false;
  }
}

function effectsSubset(a, b) {
  const as = a.effects ?? new Set();
  const bs = b.effects ?? new Set();
  for (const e of as) if (!bs.has(e)) return false;
  return true;
}

// 尝试统一;成功返回 true(可能写入 binds)
// 顺序关键:var 绑定优先(推断),param 只在两侧都非 var 时绑定(泛型 impl 的结构匹配)
export function unify(a, b, binds) {
  a = resolveT(a, binds); b = resolveT(b, binds);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.k === 'var') {
    if (occurs(b, a.id, binds)) return false;
    binds.set(a.id, b); return true;
  }
  if (b.k === 'var') {
    if (occurs(a, b.id, binds)) return false;
    binds.set(b.id, a); return true;
  }
  if (a.k === 'param') { binds.set('param:' + a.name, b); return true; }
  if (b.k === 'param') { binds.set('param:' + b.name, a); return true; }
  if (a.k !== b.k) {
    if (a.k === 'never') return true; // never 兼容一切
    if (b.k === 'never') return true;
    return false;
  }
  switch (a.k) {
    case 'int': return a.bits === b.bits && a.signed === b.signed;
    case 'float': return a.bits === b.bits;
    case 'bool': case 'str': case 'unit': case 'never': case 'json': return true; // v0.44:json 缺失曾被误判为不兼容(Json 值无法传参/赋值)
    case 'vec': return unify(a.el, b.el, binds);
    case 'range': return unify(a.el, b.el, binds);
    // v0.54:Ptr 精确匹配——mut/非 mut 不同型,无隐式转换
    case 'ptr': return a.mut === b.mut && unify(a.el, b.el, binds);
    // v0.87(ADR-009 S2):Slice 精确匹配(v1 仅 Slice[u8],元素逐位一致)
    case 'slice': return unify(a.el, b.el, binds);
    // v0.61(ADR-002):Untrusted 精确匹配(载体也须一致)——Untrusted[T] 不是 T,
    // 这条免费得到 sink 门禁:未显式接受 Untrusted 的位置全是 sink。
    case 'untrusted': return unify(a.el, b.el, binds);
    // v1.20.0(plan §16.1,D1):Future 逐位同构(同 Future 之间可统一;与普通类型
    // a.k !== b.k → false 已由上方分支拒绝,这里是"Future[str] 与 str 互转 → M3002"的
    // 免费兑现点——不加任何隐式转换)。
    case 'future': return unify(a.el, b.el, binds);
    case 'join': return unify(a.el, b.el, binds);
    case 'opt': return unify(a.el, b.el, binds);
    case 'res': return unify(a.ok, b.ok, binds) && unify(a.err, b.err, binds);
    case 'map': return unify(a.kt, b.kt, binds) && unify(a.vt, b.vt, binds);
    case 'tuple': return a.ts.length === b.ts.length && a.ts.every((x, i) => unify(x, b.ts[i], binds));
    case 'fn': return a.ps.length === b.ps.length && a.ps.every((x, i) => unify(x, b.ps[i], binds)) && unify(a.ret, b.ret, binds) && effectsSubset(a, b);
    case 'struct': case 'enum':
      return a.def === b.def && (a.targs ?? []).length === (b.targs ?? []).length
        && (a.targs ?? []).every((x, i) => unify(x, b.targs[i], binds));
    default: return false;
  }
}

export function typeStr(t, binds = null) {
  const b = binds ?? new Map();
  const r = (x) => typeStr(x, b);
  t = resolveT(t, b);
  if (!t) return '?';
  switch (t.k) {
    case 'int': return Object.entries(INT_TYPES).find(([, v]) => v.bits === t.bits && v.signed === t.signed)?.[0] ?? `i${t.bits}`;
    case 'float': return t.bits === 32 ? 'f32' : 'f64';
    case 'bool': return 'bool';
    case 'str': return 'str';
    case 'json': return 'Json';
    case 'unit': return '()';
    case 'never': return '!';
    case 'var': return '?';
    case 'vec': return `Vec[${r(t.el)}]`;
    case 'map': return `Map[${r(t.kt)}, ${r(t.vt)}]`;
    case 'opt': return `Option[${r(t.el)}]`;
    case 'res': return `Result[${r(t.ok)}, ${r(t.err)}]`;
    case 'range': return `Range[${r(t.el)}]`;
    case 'join': return `Join[${r(t.el)}]`;
    case 'ptr': return `Ptr[${t.mut ? 'mut ' : ''}${r(t.el)}]`; // v0.54
    case 'slice': return `Slice[${r(t.el)}]`; // v0.87(ADR-009 S2)
    case 'untrusted': return `Untrusted[${r(t.el)}]`; // v0.61(ADR-002 清单 15:doc/LSP/接口哈希随渲染串自动覆盖)
    case 'future': return `Future[${r(t.el)}]`; // v1.20.0(plan §16.3):async fn 调用类型
    case 'tuple': return t.ts.length === 0 ? '()' : `(${t.ts.map(r).join(', ')})`;
    case 'fn': { const base = `(${t.ps.map(r).join(', ')}) -> ${r(t.ret)}`; const es = [...(t.effects ?? [])]; return es.length ? base + ' with ' + es.join(', ') : base; }
    case 'param': return t.name;
    case 'typename': case 'typeobj': return t.prim ?? t.name;
    case 'typeref': return t.entry?.decl?.name ?? t.name;
    case 'ctor': return `${t.enumT?.name ?? '?'}.${t.variant}`;
    case 'builtinmod': return `std.${t.mod}.${t.fn?.name}`;
    case 'struct': case 'enum': {
      const base = t.targs?.length ? `${t.name}[${t.targs.map(r).join(', ')}]` : t.name;
      return base;
    }
    default: return '?';
  }
}

// v0.76(M3002 族 fix 处方扩面,§79):实际类型能否作为合法类型标注写回源码——
// 可则返回标注文本(渲染与 typeStr 同一来源,零新协议),不可则返回 null(宁缺毋滥,
// 不给应用后必然引入新错误的处方)。
// 排除面:未解析 var('?')/never('!')/unit 与空元组('()')/enum ctor/元类型(typename 族)/
// 带效果函数类型(parseType 的 TFn 不接受 with 效果子句,替换后必引入新 M2002)。
// 污点边界不在此判:调用点对 typeContainsUntrusted(declared) 先行拒绝——建议摘除
// Untrusted 标注即洗白旁路(M3049 直传位 remedy 措辞纪律同源:直传位语义精确)。
function annotationFixType(t, binds) {
  const b = binds ?? new Map();
  const ok = (x) => {
    x = resolveT(x, b);
    if (!x) return false;
    switch (x.k) {
      case 'int': case 'float': case 'bool': case 'str': case 'json': case 'param': return true;
      case 'vec': case 'opt': case 'range': case 'join': case 'ptr': case 'untrusted': return ok(x.el);
      case 'map': return ok(x.kt) && ok(x.vt);
      case 'res': return ok(x.ok) && ok(x.err);
      case 'tuple': return x.ts.length > 0 && x.ts.every(ok);
      case 'fn': return !(x.effects && x.effects.size) && x.ps.every(ok) && ok(x.ret);
      case 'struct': case 'enum': return (x.targs ?? []).every(ok);
      default: return false;
    }
  };
  if (!ok(t)) return null;
  const s = typeStr(t, b);
  return s === '?' || s === '!' || s === '()' ? null : s;
}

// v0.76 审查 MAJOR-2:Binary/Range/Call/Index/PostQ/Field 六形态的 span 自**操作符**
// token 起(spanFrom(t) 既有口径——M3008 等诊断位置黄金依赖之,parser 不可改),而
// fix 右界需要表达式真实首 token。本助手沿最左子链下钻(Call→callee/Index·Field→
// base/PostQ→expr/Binary→l/Range→lo)直到 full-extent 节点(Ident/字面量/VecLit/
// MapLit/StructLit/Unary 等自首 token 起),取其 span。64 步上限防病理链;取不到
// (null)时调用点回落 init.span 并放弃发射(宁缺毋滥)。
function exprFirstSpan(e) {
  for (let i = 0; e && i < 64; i++) {
    if (e.nt === 'Call') { e = e.callee; continue; }
    if (e.nt === 'Index') { e = e.base; continue; }
    if (e.nt === 'PostQ') { e = e.expr; continue; }
    if (e.nt === 'Field') { e = e.base; continue; }
    if (e.nt === 'Binary') { e = e.l; continue; }
    if (e.nt === 'Range') { e = e.lo; continue; }
    break;
  }
  return e && e.span;
}

// v0.80(fix 结构化处方扩面):span 全域替换的 fix 构造——与既有 4 族(M2002/M3029/
// M3001/M3002)的 fix 对象 schema 完全同形({start,end,replacement},additive 不改协议);
// span 无效(无行号)返回 null,调用点放弃发射(宁缺毋滥)。end 退回口径与 M3001
// cannotFindValue 的既有构造逐字一致。
function spanFix(span, replacement) {
  if (!span?.line) return null;
  return {
    start: { line: span.line, col: span.col },
    end: { line: span.endLine ?? span.line, col: span.endCol ?? span.col },
    replacement,
  };
}

// v0.80:零宽插入的 fix 构造(start = end = span 起点,M2002/M3029 既有插入型处方同形:
// 替换域不吞任何原文,只在锚点前插入文本)。M3004 的 "mut " 补声明用此形态——
// 绑定名本身必须保留。
function insertFix(span, replacement) {
  if (!span?.line) return null;
  const p = { line: span.line, col: span.col };
  return { start: p, end: { ...p }, replacement };
}

// v0.80(M3008 str 拼接 fix):操作数文本的机械重建——仅值等价且必然合法的形态:
// 标识符(逐字)/整数字面量(BigInt 十进制渲染,原为 0x 等进位时替换文本值不变)/
// bool 字面量/浮点字面量(仅纯十进制形态——1e21 等指数渲染形态不确定词法可读性,
// 一律放弃)。复杂表达式(二元/调用/字段链等)返回 null:包一层 str(...) 需"前后各一处
// 插入",单连续替换域无法在不知源文本的前提下表达——宁缺毋滥。
function simpleOperandText(node) {
  if (!node) return null;
  switch (node.nt) {
    case 'Ident': return /^[A-Za-z_][A-Za-z0-9_]*$/.test(node.name) ? node.name : null;
    case 'IntLit': return String(node.v);
    case 'BoolLit': return node.v ? 'true' : 'false';
    case 'FloatLit': {
      const t = String(node.v);
      if (!/^\d+(\.\d+)?$/.test(t)) return null;
      // 整值浮点 String() 渲染无小数点(100.0 → "100")——替换文本必须补 ".0",否则
      // 成为整型字面量,str() 按类型分派输出 "100",与源程序输出 "100.0" 值不等价
      // (v0.80 审查 MAJOR-1)。
      return t.includes('.') ? t : `${t}.0`;
    }
    default: return null;
  }
}

// v0.85(§93,fix 第三波——AI 快照 §6.4 唯一数据支撑族):整数宽度混算的机械处方——
// 把可无损拓宽的窄侧操作数包成 `(x as i64)`。应用后必消除(对应宽度诊断消失)且不静默
// 改语义(窄型值域 ⊂ i64:u32 最大 4294967295 < 2^63)。
// 守卫(宁缺毋滥,v0.76/v0.80 两 MAJOR 先例——锚定替换域计算与排除面):
//   * 恰一侧为 i64(有符号 64 位),另一侧 bits<=32(i8/i16/i32/u8/u16/u32——有符号/
//     无符号窄型进 i64 均无损);
//   * u64 混算不发射:u64→i64 非无损,u64 与窄型单侧拓宽后仍符号性错配(消除不了);
//   * 窄侧必须是 Ident 或整数字面量(simpleOperandText 机械重建;复杂表达式 span 自
//     运算符起,且包一层需前后两处插入,单连续替换域表达不了——放弃);
//   * 任一侧含 Untrusted 不发射(洗白禁令,防御性守卫——整数类型本不含污)。
//   * 带一元负号的字面量(`-1i32`)是 Unary 节点而非 IntLit——不发射(保守;审查 m3 登记)。
// **已知边界(审查 m1,与 v0.80 f-probe 口径对齐)**:本处方消除的是"对应宽度诊断";
// 若该表达式处于窄结果上下文(let 标注/窄形参/窄返回),应用后可能新报 M3002
// (中间类型变 i64 的精确类型错误,非静默改语义)——§93 v93.23 记录锁定。
// 调用面:+ - * /(M3013)与关系比较(M3008);% / 位移 / 按位不发射(逐个核验后保守
// 跳过:%,按位为 M3008 且宽度语义另有口径;位移 << / >> 混宽本就 check 通过,现无诊断面)。
function intWidenFix(l, r, lNode, rNode) {
  if (l?.k !== 'int' || r?.k !== 'int') return null;
  if (typeContainsUntrusted(l) || typeContainsUntrusted(r)) return null;
  const wide = (t) => t.bits === 64 && t.signed === true;
  const narrow = (t) => t.bits <= 32;
  let node = null;
  if (wide(l) && narrow(r)) node = rNode;
  else if (wide(r) && narrow(l)) node = lNode;
  if (!node || (node.nt !== 'Ident' && node.nt !== 'IntLit')) return null;
  const text = simpleOperandText(node);
  if (text === null) return null;
  return spanFix(node.span, `(${text} as i64)`);
}

// 判断类型是否可安全做 == (运行时结构相等)
export function isComparable(t, binds) {
  t = resolveT(t, binds);
  if (!t) return true;
  switch (t.k) {
    case 'fn': return false;
    case 'slice': return false; // v0.87(ADR-009 S2):Slice 无值相等面(视图引用;审查 MINOR-1)
    case 'vec': return isComparable(t.el, binds);
    case 'ptr': return false; // v0.54:Ptr 不支持 ==/!=(用 is_null)
    case 'untrusted': return isComparable(t.el, binds); // v0.61:运行时擦除,相等即载体相等
    case 'future': return false; // v1.20.0:Future 无值相等面(挂起点句柄语义;等待用 await)
    case 'map': return isComparable(t.kt, binds) && isComparable(t.vt, binds);
    case 'opt': return isComparable(t.el, binds);
    case 'res': return isComparable(t.ok, binds) && isComparable(t.err, binds);
    case 'tuple': return t.ts.every(x => isComparable(x, binds));
    case 'struct': return (t.def?.fields ?? []).every(f => isComparable(f.type, binds));
    case 'enum': return t.def.variants.every(v => v.types.every(x => isComparable(x, binds)));
    default: return true;
  }
}

// 值语义深拷贝代价提示:大集合按值传递会拷贝(v0.1 语义;路线图:写时复制)
export function isPrimitiveDisplay(t, binds) {
  t = resolveT(t, binds);
  return t && ['int', 'float', 'bool', 'str'].includes(t.k);
}

// ===================== 效果系统 =====================
// v0.2 已开放:io(stdout/stderr/stdin)、time(时钟)。
// 副作用必须显式声明并逐层传播;声明为纯函数的代码在编译期即可证明无副作用。
// v0.69(ADR-005):eval——运行时编译执行("本函数执行动态编译的代码,其内部效果不可枚举",
// 能力粒度同 proc)。M3029 传播/M3030 列表/契约纯性/wasm 资格闸(effectOk 不含 eval →
// with eval 永不 eligible)/serve handler 白名单(不进 SERVE_HANDLER_EFFECTS → M3002)全部自动覆盖。
// v0.74(ADR-006):asm——第 13 效果,内联汇编("本函数执行手写机器指令并读写寄存器",
// 语言最大逃逸舱口,签名可见性是唯一防线,不承诺汇编代码无害——unsafe 同款诚实口径)。
// 同款自动覆盖:M3029 传播/M3030 列表/契约纯性(pureCtx effects=空集 → 契约内调用含
// asm 函数 M3029)/wasm 资格闸(effectOk 不含 asm → with asm 永不 wasm eligible,C 路径
// 按 C6 旗标放行)/serve handler 白名单(不进 SERVE_HANDLER_EFFECTS → M3002)。
// v1.21(plan §17.2 D2,ADR-030):host——第 16 个效果名,"实现由宿主提供"的能力边界。
// `host fn` 声明隐含本效果(extern fn 隐含 ffi 同口径),调用方必须 `with host`
// (缺失 → 既有 M3029 自动兑现,不需要第二套传播规则)。`host` 本身**不是**硬关键字:
// 取证见 src/parser.js atHostFnStart 注(tools 两个文件把 host 用作局部变量名)。
// 同款自动覆盖:M3029 传播/M3030 列表/wasm 资格闸(effectOk 不含 host → 含宿主端口的
// 程序永不 wasm eligible)/serve handler 白名单。
export const KNOWN_EFFECTS = new Set(['io', 'time', 'fs', 'net', 'sync', 'proc', 'env', 'rand', 'crypto', 'ffi', 'unsafe', 'eval', 'asm', 'exec', 'async', 'host']); // v0.54:unsafe;v0.69:eval;v0.74:asm;v1.11(ADR-022):exec = proc 域的参数化拼写(见 checkEffects 域别名);v1.20(plan §16.3,ADR-027 §7.2):async = 第 15 个效果名(无参数);v1.21(plan §17.2,D2):host = 第 16 个效果名(宿主端口;`host fn` 隐含,同 extern fn 隐含 ffi 口径)

// F3 修复(v1.9.0 复核,m1):效果参数文法非法判定——parser 已对非法模式发 M2008 并
// "文法非法也保留"进 AST(src/parser.js parse 效果声明处,单一事实来源 validateEffectParam,
// 未导出),checker 若照常把这种模式纳入 fs 授权集并参与包含判定(M3055),会级联出
// M2008 + M3055 双发。采集时跳过非法模式(不参与并集/包含判定)——M2008 单发,合法模式
// 不受影响。此处按 validateEffectParam 的 fs 分支词法规则同步副本(空串/`?`/中段 `*`;
// 非 fs 带参的拒绝不在此处——采集点已用 e.name === 'fs' 收窄);parser 规则变更时必须
// 同步本副本。仅用于诊断卫生,不引入运行时行为(M2008 程序不会编译执行)。
function fsParamGrammarIllegal(s) {
  if (typeof s !== 'string' || s === '') return true;
  if (s.includes('?')) return true;
  const tail = s.endsWith('/**') ? '/**' : (s.endsWith('/*') ? '/*' : null);
  if (tail === null) return s.includes('*');
  return s.slice(0, s.length - tail.length).includes('*');
}

// v1.11.0(ADR-022 §1/§2):net/exec 授权集登记——effectParams Map 键 = 效果名('net'/'exec'),
// 值 = string[](net = host 授权集;exec = allow 基名授权集;exec 空数组 = 允许集为空 = 全拒,
// 合法,ADR-022 §1 如实允许)。与 fs 同口径:并集、声明序去重(确定性)、裸名节点不登记
//(缺省 = 无界授权,零破坏锚)。AST 形态(A 定稿,parser 单一事实来源):net/exec 节点
// params = { host?: string[], scheme?: string[], allow?: string[] };parser 保证只挂合法键
//(M2008 已在解析层入账,非法键/值不入 AST——与 fs "文法非法也保留" 不同,net/exec 非法面
// 无可保留信息),此处仅形态防御,不引入行为。wire 序列化(artifact.js effectParamsToWire)
// 按键展开通用,net/exec/net-scheme 键自然进产物(fs 同款;exec 空数组不写 wire = 产物侧
// 降级裸语义——登记缺口,与 interp collectLocalAuthTable 注记同源,联调报告交架构师)。
// v1.12.0(ADR-023 §3,batch 4):net 的 scheme 键入独立域键 'net-scheme'(string[])——
// 同 Map、同并集口径;裸 net 节点两域均不登记(缺省 = 无界 = 覆盖一切,零破坏锚);net 带
// host 无 scheme → 'net' 有 'net-scheme' 无(运行时/包含判定按"未声明 scheme = 任意 scheme
// 授权"裁决口径,ADR-023 §3)。
function regNetExecParams(effectParams, e) {
  if (e.params == null || typeof e.params !== 'object') return;
  const key = e.name === 'net' ? 'host' : 'allow';
  if (Array.isArray(e.params[key])) {
    const arr = effectParams.get(e.name) ?? [];
    for (const v of e.params[key]) {
      if (typeof v !== 'string') continue; // 形态防御
      if (!arr.includes(v)) arr.push(v); // 声明序去重
    }
    effectParams.set(e.name, arr);
  }
  // v1.12.0(ADR-023 §3):net scheme 域——键 'net-scheme'(仅 net 节点;exec 无此域)。
  if (e.name === 'net' && Array.isArray(e.params.scheme)) {
    const sch = effectParams.get('net-scheme') ?? [];
    for (const v of e.params.scheme) {
      if (typeof v !== 'string') continue; // 形态防御
      if (!sch.includes(v)) sch.push(v); // 声明序去重(同 host 并集口径)
    }
    effectParams.set('net-scheme', sch);
  }
}

// v1.11.0(ADR-022):M3055 消息中的授权集显示形态——按各域源码语法(net 多 host 逐键
// 重复,与解析文法一致;exec 为数组字面量)。仅诊断显示,不参与判定。hint 按域具名
//(CODE_HINTS.M3055 为 fs 域注册文案——已发布码不改名,net/exec 发射位传域感知 hint)。
const netParamDisp = (arr) => 'net(' + arr.map((h) => `host = "${h}"`).join(', ') + ')';
const netSchemeParamDisp = (arr) => 'net(' + arr.map((s) => `scheme = "${s}"`).join(', ') + ')';
const execParamDisp = (arr) => 'exec(allow = [' + arr.map((c) => `"${c}"`).join(', ') + '])';
// P2-3b:exec allow 条目形态/覆盖关系(与 interp.execEntryAllows 同口径;ASCII 空白切分):
//   * 无空白条目 = legacy 基名授权(任意参数):覆盖同条目及首 token 基名等于它的模板条目;
//   * 含空白条目 = 精确 argv 模板:只被逐字相同条目或首 token 基名相等的 legacy 条目覆盖;
//     模板调用方不能反向覆盖 legacy 基名条目,也不做 token 归一化相等(除非 p===q);
//   * 空串/纯空白条目永不匹配:只被逐字相同条目(p===q)覆盖,其余一律不覆盖(保守 fail-closed)。
const execEntryHasWs = (s) => /[ \t\r\n\f\v]/.test(s);
const execTemplateTokens = (s) => s.split(/[ \t\r\n\f\v]+/).filter((t) => t.length > 0);
const execCmdBaseName = (cmd) => {
  const i = Math.max(cmd.lastIndexOf('/'), cmd.lastIndexOf('\\'));
  return i === -1 ? cmd : cmd.slice(i + 1);
};
function execParamCovers(p, q) {
  if (p === q) return true;
  if (!execEntryHasWs(q)) return false;
  if (typeof p !== 'string' || p.length === 0 || execEntryHasWs(p)) return false;
  const toks = execTemplateTokens(q);
  if (toks.length === 0) return false;
  return p === execCmdBaseName(toks[0]);
}
const M3055_HINT_NET = '扩调用方的 with net(host = "...") 声明使每个被调方 host 都被覆盖(精确相等,不做通配/子域),或把被调方声明收窄为调用方已授予的子集;调用方改裸 net(无参)即无界授权(覆盖一切)。';
// v1.12.0(ADR-023 §3):net scheme 域 hint——裁决口径:调用方不声明 scheme 键 = 任意
// scheme 授权(覆盖一切,向后兼容);被调方未声明 scheme 键 = 任意 scheme 请求(无界要求,
// 窄授权调用方不可证明覆盖)。
const M3055_HINT_NET_SCHEME = '扩调用方的 with net(host = "...", scheme = "...") 声明使每个被调方 scheme 都被覆盖(精确相等),或把被调方声明收窄为调用方已授予的子集;调用方不声明 scheme 键即任意 scheme 授权(覆盖一切)。';
const M3055_HINT_EXEC = '扩调用方的 with exec(allow = ["..."]) 列表使每个被调方命令都被覆盖(无空白条目按 argv 首参基名精确相等并覆盖该命令的任意模板;含空白条目是精确 argv 模板,仅被相同模板或首 token 基名相等的无空白条目覆盖),或把被调方声明收窄为调用方已授予的子集;调用方改裸 exec(无参)即无界授权(覆盖一切)。';

// ===================== prelude traits =====================
// Eq / ToStr 隐式存在,无需 use。Self 表示"实现者类型"。
// v0.2 限制:trait 方法无默认实现;impl 只针对非泛型用户类型;原始类型内置实现 Eq/ToStr。
const T_SELF = { k: 'selftype' };

export const TRAIT_PRELUDE = {
  Eq: {
    name: 'Eq',
    methods: new Map([['eq', { name: 'eq', params: [{ name: 'other', type: T_SELF }], ret: T_BOOL, selfMut: false }]]),
  },
  ToStr: {
    name: 'ToStr',
    methods: new Map([['to_str', { name: 'to_str', params: [], ret: T_STR, selfMut: false }]]),
  },
  Compare: {
    name: 'Compare',
    methods: new Map([['cmp', { name: 'cmp', params: [{ name: 'other', type: T_SELF }], ret: INT_TYPES.i64, selfMut: false }]]),
  },
};

export const BUILTIN_EQ_TYPES = new Set(['int', 'float', 'bool', 'str']);
export const BUILTIN_TOSTR_TYPES = new Set(['int', 'float', 'bool', 'str']);
export const BUILTIN_CMP_TYPES = new Set(['int', 'float', 'str']);

// ===================== 内置全局函数签名 =====================

// sig(params:[Type|'any'], minArgs, maxArgs, ret, effect?: 'io'|'time')
export const BUILTIN_FNS = {
  // v0.77(架构师裁决,ADR-007 实现期微调):print/print_raw/eprint 内容参数开出向
  // 透传位('outdisplay')——stdout/stderr 是 CLI 工具的存储面,污值写出 = 存储而非
  // 边界穿越(与清单 6 write_file 同判;mingkit read = cat 的回显行为)。透传面仅限
  // Untrusted[str] 载体(Untrusted[Json] 仍 M3049,先 .as_str() 投影);
  // str() 显示位与 debug()/插值/as/stringify/panic 消息位维持 sink(值出口/调试通道,
  // 不是存储面)。运行时零改动:污值擦除为载体值,print 按值输出。
  print: { params: ['outdisplay'], ret: T_UNIT, effect: 'io' },
  eprint: { params: ['outdisplay'], ret: T_UNIT, effect: 'io' },
  print_raw: { params: ['outdisplay'], ret: T_UNIT, effect: 'io' },
  str: { params: ['display'], ret: T_STR },
  debug: { params: ['any'], ret: T_STR, noFn: true },
  assert: { params: [T_BOOL, T_STR], min: 1, max: 2, ret: T_UNIT },
  assert_eq: { params: ['eq', 'eq'], ret: T_UNIT },
  panic: { params: [T_STR], ret: T_NEVER },
  // v0.69(ADR-005):eval——运行时编译执行,显式能力(调用方必须声明 with eval,M3029
  // 逐层传播;契约内/serve handler 白名单外自动拒绝)。Err 载荷恒为 --json 协议同构
  // JSON(编译失败 N 条诊断/运行时失败单条合成诊断)。第 0 实参是污点 sink:params:[T_STR]
  // 走 checkBuiltinCall 通用类型位分支,untrustedMismatchDiag 自动发 M3049(污点值无
  // 类型出口进入 eval;v1 无授权净化器)。
  eval: { params: [T_STR], ret: mkRes(T_STR, T_STR), effect: 'eval' },
};

// prelude 变体别名:裸名 → 内置枚举变体
export const PRELUDE_VARIANTS = {
  Some: { enumName: 'Option', variant: 'Some' },
  None: { enumName: 'Option', variant: 'None' },
  Ok: { enumName: 'Result', variant: 'Ok' },
  Err: { enumName: 'Result', variant: 'Err' },
};

// v0.67(快照三切口收口,plan §4.6.7):M3001 nearest 候选排除的内置构造器名集——
// Ok/Err/Some/None 是 prelude 全局名(allVisibleNames 注入)而非用户可声明的近名,
// 单字母/短失绑名的编辑距离最近者常是它们,任何上下文给"最接近的名字是 Ok"都是误导
// (快照 §2 模式 7/e22 y→Ok;`x + 1` → hint 命中 Ok)。仅值名发射点过滤,见 cannotFindValue。
const PRELUDE_VARIANT_NAMES = new Set(Object.keys(PRELUDE_VARIANTS));

// ===================== stdlib 模块签名 =====================

function mF(name, params, ret, extra = {}) { return { name, params, ret, ...extra }; }
// v0.62(ADR-001 清单 2):std.net.serve 的 handler 效果白名单——语言效果全集
// {io, time, fs, net, env, rand, crypto, proc, sync, unsafe, ffi} 减去三禁效果
// (sync/unsafe/ffi)恰为本集,白名单外一律编译期拒绝(零新增 M 码,清单 4)。
export const SERVE_HANDLER_EFFECTS = new Set(['io', 'time', 'fs', 'net', 'env', 'rand', 'crypto', 'proc', 'exec']); // v1.11(ADR-022):exec = proc 域参数化拼写,白名单同权(裸 proc handler 既有口径不变)

export const STD_MODULES = {
  math: {
    fns: [
      mF('sqrt', [tfloat(64)], tfloat(64)), mF('pow', [tfloat(64), tfloat(64)], tfloat(64)),
      mF('abs', [tfloat(64)], tfloat(64)), mF('floor', [tfloat(64)], tfloat(64)),
      mF('ceil', [tfloat(64)], tfloat(64)), mF('round', [tfloat(64)], tfloat(64)),
      mF('min', [tfloat(64), tfloat(64)], tfloat(64)), mF('max', [tfloat(64), tfloat(64)], tfloat(64)),
      mF('exp', [tfloat(64)], tfloat(64)), mF('ln', [tfloat(64)], tfloat(64)),
      mF('sin', [tfloat(64)], tfloat(64)), mF('cos', [tfloat(64)], tfloat(64)),
      mF('tan', [tfloat(64)], tfloat(64)),
      mF('asin', [tfloat(64)], tfloat(64)), mF('acos', [tfloat(64)], tfloat(64)),
      mF('atan', [tfloat(64)], tfloat(64)), mF('atan2', [tfloat(64), tfloat(64)], tfloat(64)),
      mF('sinh', [tfloat(64)], tfloat(64)), mF('cosh', [tfloat(64)], tfloat(64)),
      mF('tanh', [tfloat(64)], tfloat(64)),
      mF('log2', [tfloat(64)], tfloat(64)), mF('log10', [tfloat(64)], tfloat(64)),
      mF('cbrt', [tfloat(64)], tfloat(64)), mF('hypot', [tfloat(64), tfloat(64)], tfloat(64)),
      mF('pi', [], tfloat(64)), mF('e', [], tfloat(64)),
    ],
  },
  io: {
    fns: [
      // v0.61(ADR-002 §3.1 窄源 v1):read_line 返回 Untrusted[str](stdin 整行不可信)。
      // v0.77(ADR-007 审查 M1 裁决:翻转):stdin 全量内容与 read_line 同源同污——
      // "来源必污一次到位"对本源同样成立;重复注册两行(HEAD 预存)一并清理。
      mF('read_line', [], mkUntrusted(T_STR), { effect: 'io' }),
      mF('read_to_end', [], mkUntrusted(T_STR), { effect: 'io' }),
    ],
  },
  time: {
    fns: [
      mF('now_ms', [], INT_TYPES.i64, { effect: 'time' }),
      mF('sleep', [INT_TYPES.i64], T_UNIT, { effect: 'time' }),
      mF('monotonic_ms', [], INT_TYPES.i64, { effect: 'time' }),
      mF('date_parts', [INT_TYPES.i64], { k: 'json' }, { effect: 'time' }),
      mF('format_iso', [INT_TYPES.i64], T_STR, { effect: 'time' }),
      mF('parse_iso', [T_STR], mkRes(INT_TYPES.i64, T_STR), { effect: 'time' }),
    ],
  },
  // 文件系统(capability:必须声明 fs 效果才可调用)
  // v0.77(ADR-007 清单 1/2/3/6)来源必污一次到位 + 出向透传:
  //   · 源(source,返回污):read_file → Result[Untrusted[str], str];
  //     read_bytes → Result[Untrusted[Vec[u8]], str](第三载体,清单 3);
  //     list_dir → Result[Vec[Untrusted[str]], str](路径条目,sanitize_cli_path 机械净化器直接适用)。
  //   · 出向透传参数位(标记 'outstr'/'outbytes',清单 6):write_file/append_file 内容、
  //     write_bytes/append_bytes 数据——污值合法写盘(存储不是边界穿越,§2.5);
  //     路径参数保持净槽(sink):污路径必须先过 std.unstr.sanitize_path / sanitize_cli_path。
  //   · sink 槽位登记(污值流入 → M3049):fs 全部 path 参数(本模块 #1 与 copy/rename 的 #1#2)。
  fs: {
    fns: [
      mF('read_file', [T_STR], mkRes(mkUntrusted(T_STR), T_STR), { effect: 'fs' }),
      mF('write_file', [T_STR, 'outstr'], mkRes(T_BOOL, T_STR), { effect: 'fs' }),
      mF('append_file', [T_STR, 'outstr'], mkRes(T_BOOL, T_STR), { effect: 'fs' }),
      mF('exists', [T_STR], T_BOOL, { effect: 'fs' }),
      mF('is_dir', [T_STR], T_BOOL, { effect: 'fs' }),
      mF('list_dir', [T_STR], mkRes(mkVec(mkUntrusted(T_STR)), T_STR), { effect: 'fs' }),
      mF('make_dir', [T_STR], mkRes(T_BOOL, T_STR), { effect: 'fs' }),
      mF('remove_file', [T_STR], mkRes(T_BOOL, T_STR), { effect: 'fs' }),
      // v0.82(ADR-008 清单 6):metadata 是文件系统元数据源(路径/大小/时间 = 外部状态,
      // 身份等同内容源)→ Result[Untrusted[Json], str]。Json 载体 v0.68 已存在,投影表
      // (as_str/as_num/is_*/get...)直接适用;运行时零改动(污点编译期标签/运行时擦除)。
      mF('metadata', [T_STR], mkRes(mkUntrusted({ k: 'json' }), T_STR), { effect: 'fs' }),
      mF('copy_file', [T_STR, T_STR], mkRes(T_BOOL, T_STR), { effect: 'fs' }),
      mF('rename', [T_STR, T_STR], mkRes(T_BOOL, T_STR), { effect: 'fs' }),
      mF('remove_dir', [T_STR], mkRes(T_BOOL, T_STR), { effect: 'fs' }),
      mF('remove_dir_recursive', [T_STR], mkRes(T_BOOL, T_STR), { effect: 'fs' }),
      mF('read_bytes', [T_STR], mkRes(mkUntrusted(mkVec(INT_TYPES.u8)), T_STR), { effect: 'fs' }),
      // v0.86(ADR-009 §2.1 S1):最小流式范围读——单次 len ≤ 8MB 上限保留(总量无限制,
      // 用户循环分段 = rossum 30 帧缓冲解法);短读截断合法;外部内容源同源同污(第三载体
      // Untrusted[Vec[u8]],载体白名单不扩/无净旁路)。path 保持净槽(sink)。
      mF('read_bytes_range', [T_STR, INT_TYPES.i64, INT_TYPES.i64], mkRes(mkUntrusted(mkVec(INT_TYPES.u8)), T_STR), { effect: 'fs' }),
      mF('write_bytes', [T_STR, 'outbytes'], mkRes(T_BOOL, T_STR), { effect: 'fs' }),
      mF('append_bytes', [T_STR, 'outbytes'], mkRes(T_BOOL, T_STR), { effect: 'fs' }),
    ],
  },
  // 正则(JS RegExp 桥接;pattern 非法 = 程序员错误 → panic;纯函数,wasm 内自动回落)
  re: {
    fns: [
      mF('is_match', [T_STR, T_STR], T_BOOL),
      mF('find', [T_STR, T_STR], mkOpt(T_STR)),
      mF('find_all', [T_STR, T_STR], mkVec(T_STR)),
      mF('replace', [T_STR, T_STR, T_STR], T_STR),
      mF('split', [T_STR, T_STR], mkVec(T_STR)),
      mF('is_match_bytes', [T_STR, mkVec(INT_TYPES.u8)], T_BOOL),
      mF('find_bytes', [T_STR, mkVec(INT_TYPES.u8)], mkOpt(mkVec(INT_TYPES.u8))),
      mF('replace_bytes', [T_STR, mkVec(INT_TYPES.u8), mkVec(INT_TYPES.u8)], mkVec(INT_TYPES.u8)),
    ],
  },
  // 随机数(能力:rand;确定性模式:seed 后同序列)
  rand: {
    fns: [
      mF('u64', [], INT_TYPES.u64, { effect: 'rand' }),
      mF('f64', [], tfloat(64), { effect: 'rand' }),
      mF('range', [INT_TYPES.i64, INT_TYPES.i64], INT_TYPES.i64, { effect: 'rand' }),
      mF('seed', [INT_TYPES.u64], T_UNIT, { effect: 'rand' }),
    ],
  },
  // 密码学哈希(能力:crypto;node:crypto 桥接;安全工具之北支柱 6 第一块,v0.34)
  crypto: {
    fns: [
      mF('md5', [T_STR], T_STR, { effect: 'crypto' }),
      mF('sha1', [T_STR], T_STR, { effect: 'crypto' }),
      mF('sha256', [T_STR], T_STR, { effect: 'crypto' }),
      mF('sha384', [T_STR], T_STR, { effect: 'crypto' }),
      mF('sha512', [T_STR], T_STR, { effect: 'crypto' }),
      mF('hmac_md5', [T_STR, T_STR], T_STR, { effect: 'crypto' }),
      mF('hmac_sha1', [T_STR, T_STR], T_STR, { effect: 'crypto' }),
      mF('hmac_sha256', [T_STR, T_STR], T_STR, { effect: 'crypto' }),
      mF('hmac_sha384', [T_STR, T_STR], T_STR, { effect: 'crypto' }),
      mF('hmac_sha512', [T_STR, T_STR], T_STR, { effect: 'crypto' }),
      mF('aes256_encrypt', [T_STR, T_STR], mkRes(mkVec(INT_TYPES.u8), T_STR), { effect: 'crypto' }),
      mF('aes256_decrypt', [T_STR, mkVec(INT_TYPES.u8)], mkRes(T_STR, T_STR), { effect: 'crypto' }),
      mF('aes256_gcm_encrypt', [T_STR, T_STR], mkRes(mkVec(INT_TYPES.u8), T_STR), { effect: 'crypto' }),
      mF('aes256_gcm_decrypt', [T_STR, mkVec(INT_TYPES.u8)], mkRes(T_STR, T_STR), { effect: 'crypto' }),
    ],
  },
  // 二进制显式字节序打包/解包(纯函数;安全工具之北支柱 1:拒绝隐式端序,be/le 显式枚举;v0.35)
  bin: {
    fns: [
      mF('pack_u16_le', [INT_TYPES.i64], mkVec(INT_TYPES.u8)),
      mF('pack_u16_be', [INT_TYPES.i64], mkVec(INT_TYPES.u8)),
      mF('pack_u32_le', [INT_TYPES.i64], mkVec(INT_TYPES.u8)),
      mF('pack_u32_be', [INT_TYPES.i64], mkVec(INT_TYPES.u8)),
      mF('pack_u64_le', [INT_TYPES.i64], mkVec(INT_TYPES.u8)),
      mF('pack_u64_be', [INT_TYPES.i64], mkVec(INT_TYPES.u8)),
      mF('unpack_u16_le', [mkVec(INT_TYPES.u8), INT_TYPES.i64], mkRes(INT_TYPES.i64, T_STR)),
      mF('unpack_u16_be', [mkVec(INT_TYPES.u8), INT_TYPES.i64], mkRes(INT_TYPES.i64, T_STR)),
      mF('unpack_u32_le', [mkVec(INT_TYPES.u8), INT_TYPES.i64], mkRes(INT_TYPES.i64, T_STR)),
      mF('unpack_u32_be', [mkVec(INT_TYPES.u8), INT_TYPES.i64], mkRes(INT_TYPES.i64, T_STR)),
      mF('unpack_u64_le', [mkVec(INT_TYPES.u8), INT_TYPES.i64], mkRes(INT_TYPES.i64, T_STR)),
      mF('unpack_u64_be', [mkVec(INT_TYPES.u8), INT_TYPES.i64], mkRes(INT_TYPES.i64, T_STR)),
    ],
  },
  // HTTP 客户端(capability:必须声明 net 效果;同步实现:worker + Atomics)
  // v0.77(ADR-007 清单 8):响应 body → Untrusted[str](外部内容源);请求侧 url/method/
  // headers 保持净槽(sink):url = 目的地控制面(头注入/SSRF 面),headers = CR/LF 头注入面,
  // method 污值流入 → M3049 不变。
  // v1.5(ADR-016 §2.1):body 参数位标 'outstr'(v0.77 清单 6 write_file 同款出向透传,
  // 本地存储 → 网络出向数据面扩面)——污值合法流入 body:发送是存储的远端形态("存储不是
  // 边界穿越"同构);门禁原始目标不受损——渗出通道要件 = 污数据 + 攻击者控制的目的地,
  // url/headers 仍是净槽(攻击者不能选择外传目的地/不能注头),残余风险与 write_file 同级
  // (v0.77 已同等接受)。
  // v0.82(ADR-008 清单 4):http_request_opts 响应头(第二元)→ Untrusted[Map[str,str]]
  // 第四载体——头名与头值同为对端控制,.keys() 洗白通道不留(键值同污,§2.2);
  // 投影表 = UNTRUSTED_METHODS.map(untrustedMapMethod 分派,只读 v1.3)。
  // http_get/http_request 不返回头(签名不动)。
  net: {
    fns: [
      mF('http_get', [T_STR], mkRes(mkTuple([INT_TYPES.i64, mkUntrusted(T_STR)]), T_STR), { effect: 'net' }),
      mF('http_request', [T_STR, T_STR, mkMap(T_STR, T_STR), 'outstr'], mkRes(mkTuple([INT_TYPES.i64, mkUntrusted(T_STR)]), T_STR), { effect: 'net', min: 3, max: 4 }),
      mF('http_request_opts', [T_STR, T_STR, mkMap(T_STR, T_STR), 'outstr', INT_TYPES.i64], mkRes(mkTuple([INT_TYPES.i64, mkUntrusted(mkMap(T_STR, T_STR)), mkUntrusted(T_STR)]), T_STR), { effect: 'net' }),
      // v0.62(ADR-001 §5.2 任务 1):TCP 服务端 v1——固定绑 127.0.0.1(清单 15:签名无
      // host 参数 = 隐式回环);handler 为命名模块函数引用(fn(Untrusted[Json]) -> Json,
      // v0.68 ADR-004 §2.1 候选 A:请求载荷不可信,整树以 Untrusted[Json] 进入 handler,
      // 清单 3 请求/响应键集固定 additive 由 GUIDE/§66 锁定);Ok 路径 v1 不可达,Result
      // 为将来 shutdown API 预留(清单 5)。调用面走 checkStdCall 特例(handler 效果
      // 白名单 + 形态检查,参照 sync.spawn);Ok 的 Err = 绑定/参数失败。
      mF('serve', [INT_TYPES.i64, mkFn([mkUntrusted({ k: 'json' })], { k: 'json' })], mkRes(INT_TYPES.i64, T_STR), { effect: 'net' }),
    ],
  },
  // 格式化(纯函数;v0.27)
  fmt: {
    fns: [
      mF('fixed', [tfloat(64), INT_TYPES.i64], T_STR),
      mF('hex', [INT_TYPES.i64], T_STR),
      mF('bin', [INT_TYPES.i64], T_STR),
      mF('exp', [tfloat(64), INT_TYPES.i64], T_STR),
      mF('align', [T_STR, INT_TYPES.i64, T_STR], T_STR),
    ],
  },
  // 日志(能力:io;级别过滤,stderr 输出;v0.28)
  log: {
    fns: [
      mF('debug', [T_STR], T_UNIT, { effect: 'io' }),
      mF('info', [T_STR], T_UNIT, { effect: 'io' }),
      mF('warn', [T_STR], T_UNIT, { effect: 'io' }),
      mF('error', [T_STR], T_UNIT, { effect: 'io' }),
      mF('set_level', [T_STR], T_UNIT, { effect: 'io' }),
      mF('get_level', [], T_STR, { effect: 'io' }),
    ],
  },
  // 操作系统进程(能力:proc;worker 同步化)
  // v0.77(ADR-007 清单 7,唯一双向函数):cmd/args 是命令注入 sink(污值流入 → M3049,
  // #1/#2 槽位);stdout/stderr 是 source(返回 Untrusted[str])。sync.spawn 的对应口径 =
  // 任务参数污值经形参载体位合法流入(既有 unify),任务返回白名单扩入污载体(checkStdCall)。
  proc: {
    fns: [
      mF('exec', [T_STR, mkVec(T_STR)], mkRes(mkTuple([INT_TYPES.i64, mkUntrusted(T_STR), mkUntrusted(T_STR)]), T_STR), { effect: 'proc' }),
    ],
  },
  // 环境变量(能力:env)
  env: {
    fns: [
      // v0.61(ADR-002 §3.1 窄源 v1):环境变量值不可信 → Option[Untrusted[str]]
      mF('get', [T_STR], mkOpt(mkUntrusted(T_STR)), { effect: 'env' }),
      mF('set', [T_STR, T_STR], mkRes(T_BOOL, T_STR), { effect: 'env' }),
      mF('remove', [T_STR], T_BOOL, { effect: 'env' }),
    ],
  },
  // 污点净化族(v0.61 ADR-002 §3.4;全部纯函数、无效果——契约可用性的关键约束)。
  // 唯一类型跃迁出口:Untrusted[str] -> Result[str, str](可信根单点化;族扩展 = 可信根扩权)。
  //   mark:把干净值标脏(标脏只会更严,公开无危害;测试块与已知干净场景用)
  //   mark_json:v0.68(ADR-004 §3.3 清单 4)——Json 的标脏入口(非净化出口,sanitize_json
  //     不预支);测试块与 Option[Untrusted[Json]] 的 unwrap_or fallback 需要它
  //   sanitize_path:拒绝绝对路径/.. 段等非法形态,Ok 为规范化相对路径(路径实参位授权)
  //   sanitize_cli_path:校验不改写——拒绝 NUL/C0 控制字符,Ok 原串原样返回
  //     (CLI 匹配/比较串授权位,2026-11-14 裁决,ADR §3.4)
  unstr: {
    fns: [
      mF('mark', [T_STR], mkUntrusted(T_STR)),
      mF('mark_json', [{ k: 'json' }], mkUntrusted({ k: 'json' })),
      mF('sanitize_path', [mkUntrusted(T_STR)], mkRes(T_STR, T_STR)),
      mF('sanitize_cli_path', [mkUntrusted(T_STR)], mkRes(T_STR, T_STR)),
    ],
  },
  // 结构化并发(能力:sync;spawn/join/join_detailed 走特例签名)
  sync: {
    fns: [
      mF('spawn', [], mkJoin(tvar()), { effect: 'sync' }),
      mF('spawn_all', [], mkVec(mkRes(tvar(), T_STR)), { effect: 'sync' }),
      mF('join', [], mkRes(tvar(), T_STR), { effect: 'sync' }),
      mF('join_detailed', [], mkRes(tvar(), { k: 'json' }), { effect: 'sync' }),
      mF('cancel', [], T_BOOL, { effect: 'sync' }),
    ],
  },
  // JSON(纯函数)
  // v1.5(ADR-016 §2.2):stringify_untrusted——v0.68 登记候选落地(Json→str 第二出口)。
  // 载体分派在 checkStdCall 特例(下方 json.parse/unpack 先例同款):净 Json → 净 str
  // (与 stringify 同编码);Untrusted[Json] → Untrusted[str](污进污出,编码保污)。
  // 签名 ret = T_STR 仅为错误路径兜底,真实返回类型由特例按载体分派。
  json: {
    fns: [
      mF('stringify', ['jsonval'], T_STR),
      mF('stringify_untrusted', ['jsonval'], T_STR),
      mF('parse', [T_STR], mkRes({ k: 'json' }, T_STR)),
    ],
  },
  // 路径工具(纯函数,无效果)
  path: {
    fns: [
      mF('join', [T_STR, T_STR], T_STR),
      mF('base_name', [T_STR], T_STR),
      mF('dir_name', [T_STR], T_STR),
      mF('extension', [T_STR], T_STR),
    ],
  },
  // 字符串工具(纯函数,无效果;v0.58:join 单次 O(n) 拼接——Builder 方案的最小替代,plan §4.3.5 调整)
  // v0.77(ADR-007 清单 4):index_of 补齐污值代数最小集(定位唯一匹配——mingkit/edit
  // 迁移面实测缺口;返回字符下标,与 .slice_chars 同口径,与 Vec[i64].index_of 一致用
  // Option 承载"未找到")。hay 是载体感知参数位('outstr'):污 str 合法流入纯函数计算,
  // 输出 = 位置(标量净,污点在计数上终结);needle 保持净槽(sink)。
  str: {
    fns: [
      mF('join', [mkVec(T_STR)], T_STR),
      mF('index_of', ['outstr', T_STR], mkOpt(INT_TYPES.i64)),
    ],
  },
  // ADR-036 Wave 2 B3 T1(2026-12-17):严格编解码与码点算法(纯函数,无效果)。
  // 载体感知:base64.encode/decode、utf8.decode/encode 在 checkStdCall 特例按实参载体
  // 分派污返回类型;utf8.is_valid/char_count/char_boundary('outbytes')、unicode.char_len
  // ('outstr')经通用出向透传槽接受污载体、返回净标量。ret 写净结果仅为错误路径/展示兜底。
  base64: {
    fns: [
      mF('encode', [mkVec(INT_TYPES.u8)], T_STR),
      mF('decode', [T_STR], mkRes(mkVec(INT_TYPES.u8), T_STR)),
    ],
  },
  utf8: {
    fns: [
      mF('is_valid', ['outbytes'], T_BOOL),
      mF('decode', [mkVec(INT_TYPES.u8)], mkRes(T_STR, T_STR)),
      mF('encode', [T_STR], mkRes(mkVec(INT_TYPES.u8), T_STR)),
      mF('char_count', ['outbytes'], mkRes(INT_TYPES.i64, T_STR)),
      mF('char_boundary', ['outbytes', INT_TYPES.i64], T_BOOL),
    ],
  },
  unicode: {
    fns: [
      mF('char_len', ['outstr'], INT_TYPES.i64),
      mF('codepoints', [T_STR], mkVec(INT_TYPES.i64)),
      mF('is_scalar', [INT_TYPES.i64], T_BOOL),
      mF('from_codepoint', [INT_TYPES.i64], mkRes(T_STR, T_STR)),
    ],
  },
  // ADR-036 Wave 2 B3 T3/T4(2026-12-17):gzip 封装与 CLI flag 解析(纯函数,无效果)。
  // compress.gzip/gunzip 在 checkStdCall 特例按实参载体分派污返回类型(同 base64/utf8);
  // ret 写净结果仅为错误路径/展示兜底。flag.parse 无载体特例:argv 类型即
  // Vec[Untrusted[str]],返回值保持污(键来自干净的 spec)。
  compress: {
    fns: [
      mF('gzip', [mkVec(INT_TYPES.u8)], mkRes(mkVec(INT_TYPES.u8), T_STR)),
      mF('gunzip', [mkVec(INT_TYPES.u8), INT_TYPES.i64], mkRes(mkVec(INT_TYPES.u8), T_STR)),
    ],
  },
  flag: {
    fns: [
      mF('parse', [mkVec(mkUntrusted(T_STR)), mkVec(T_STR), mkVec(T_STR)],
        mkRes(mkTuple([mkMap(T_STR, mkUntrusted(T_STR)), mkVec(mkUntrusted(T_STR))]), T_STR)),
    ],
  },
  // v0.54:原生存取(能力 unsafe;C 后端兑现,tree/VM 运行时 M4016 诚实拒绝)
  mem: {
    fns: [
      mF('alloc', [INT_TYPES.i64], mkPtr(INT_TYPES.u8, true), { effect: 'unsafe' }),
      mF('free', [mkPtr(INT_TYPES.u8, true)], T_UNIT, { effect: 'unsafe' }),
    ],
  },
};

// ===================== 方法表(签名)=====================
// 每个方法:recv → 参数类型/返回类型的求解函数。T 表示接收者元素类型。
// mut: true 表示修改接收者,要求接收者是可变位置。
// special: 'map' | 'fold' 等需要在 checkMethod 中特殊处理。

export const MUT_METHODS = new Set(['push', 'pop', 'reverse', 'sort', 'sort_by', 'insert', 'remove', 'extend', 'clear', 'set', 'delete', 'heap_push', 'heap_pop', 'heapify', 'bit_set', 'bit_clear']);
export const METHOD_NAMES = {
  vec: ['len', 'push', 'pop', 'get', 'first', 'last', 'contains', 'index_of', 'reverse',
    'sort', 'sort_by', 'map', 'filter', 'fold', 'join', 'slice', 'insert', 'remove',
    'extend', 'clear', 'clone', 'is_empty', 'min', 'max', 'to_str', 'take', 'skip',
    'enumerate', 'zip', 'heap_push', 'heap_pop', 'heap_peek', 'heapify',
    'bit_set', 'bit_clear', 'bit_test', 'bit_count'],
  map: ['len', 'get', 'set', 'has', 'delete', 'keys', 'values', 'items', 'clear', 'clone', 'is_empty'],
  str: ['char_len', 'byte_len', 'chars', 'bytes', 'split', 'trim', 'trim_start', 'trim_end',
    'to_upper', 'to_lower', 'starts_with', 'ends_with', 'contains', 'replace', 'repeat',
    'get', 'slice_chars', 'parse_i64', 'parse_f64', 'is_empty',
    'is_alpha', 'is_digit', 'is_space', 'is_upper', 'is_lower', 'pad_left', 'pad_right', 'to_bytes'],
  opt: ['unwrap', 'expect', 'unwrap_or', 'is_some', 'is_none'],
  res: ['unwrap', 'unwrap_err', 'expect', 'unwrap_or', 'is_ok', 'is_err'],
  int: ['abs', 'to_f32', 'to_f64', 'to_i8', 'to_i16', 'to_i32', 'to_i64', 'to_u8', 'to_u16', 'to_u32', 'to_u64'],
  float: ['abs', 'to_fixed', 'to_f32', 'to_f64', 'to_i8', 'to_i16', 'to_i32', 'to_i64', 'to_u8', 'to_u16', 'to_u32', 'to_u64', 'is_nan', 'is_infinite'],
};
export const TYPE_LEVEL_FNS = {
  int: ['max_value', 'min_value'],
  float: ['infinity', 'neg_infinity', 'nan'],
};

// v0.61(ADR-002 §3.2):Untrusted 载体方法白名单(checker 内置表,可审计);v0.68
// (ADR-004 §3.2)改载体键控——str → 5 方法(只产出非污点载体(纯值)的方法,污点在
// 数值/长度/布尔上终结);json → §3.2 投影表(污进污出、载体随投影收窄;返回类型由
// untrustedJsonMethod 分派)。其它载体无键 = 全拒。运行时零改动:Untrusted 值擦除为
// 载体值,方法按载体实现走(白名单校验只在 checker;投影表测试锁定,ADR-004 清单 8 口径)。
// v0.77(ADR-007 清单 4)污值代数:str 键从 5 方法扩为"白名单 + 保污纯函数集"——
// 规则 = 无效果 str 纯函数在污接收者上输出保污(str→str 输出 Untrusted[str];标量/布尔
// 输出净——位置与计数不携带内容,parse_i64/char_len 先例);vec 键 = 第三载体
// Untrusted[Vec[u8]] 的操作面(len/is_empty,清单 3:"既有白名单在 Vec[u8] 上的对应物")。
// 逐函数豁免裁决表(UNTRUSTED_STR_ALGEBRA,下方)——每函数一行理由,可审计。
// v0.82(ADR-008 清单 5):map 键 = 第四载体 Untrusted[Map[str,str]] 的操作面(只读 v1.3)。
// 语言内 Map 成员谓词的名字是 .has()(ADR 文案写 contains_key 系概念名——实现按净值
// Map 面同名同槽口径,.has(净 str) → bool 与 len/is_empty/get/keys/values 同入投影表)。
export const UNTRUSTED_METHODS = {
  str: ['parse_i64', 'parse_f64', 'char_len', 'byte_len', 'is_empty',
    'starts_with', 'ends_with', 'contains', 'is_alpha', 'is_digit', 'is_space', 'is_upper', 'is_lower',
    'trim', 'trim_start', 'trim_end', 'to_upper', 'to_lower', 'replace', 'repeat', 'slice_chars',
    'pad_left', 'pad_right', 'chars', 'split', 'get', 'bytes', 'to_bytes'],
  json: ['get', 'at', 'as_str', 'as_num', 'as_bool', 'as_arr', 'as_obj',
    'is_null', 'is_bool', 'is_num', 'is_str', 'is_arr', 'is_obj', 'eq',
    // v1.5(ADR-016 §2.2):污进污出序列化(Untrusted[Json] → Untrusted[str],产出恒污)
    'stringify_untrusted'],
  // v1.0.0-rc.2(ADR-012 清单 1/7):vec 键扩 get(元素读解锁,Option[Untrusted[i64]],
  // 元素读即 i64 拓宽)与 to_hex(字节→hex 保污编码,Untrusted[str])。
  vec: ['len', 'is_empty', 'get', 'to_hex'],
  map: ['len', 'is_empty', 'get', 'has', 'keys', 'values'],
};

// v0.77(ADR-007 清单 4)污值代数逐函数裁决表——Untrusted[str] 接收者方法的输出类别。
// kind:'clean'  = 标量/布尔/计数输出,污点终结(不携带内容——v0.61 先例的推广);
//       'keep'   = str→str 纯函数,输出保污 Untrusted[str];
//       'keepVec'= 内容衍生子串序列,输出 Vec[Untrusted[str]](载荷精确保污);
//       'keepOpt'= 内容衍生子串,输出 Option[Untrusted[str]];
//       'keepBytes'= 内容衍生字节,输出 Untrusted[Vec[u8]](第三载体,与 read_bytes 对称)。
// 裁决依据:效果系统对"纯"已有机械定义(无效果即纯),本表复用它,不发明新判定;
// 所有内建 str 方法逐个过表,无函数落在表外(白名单 = 本表键集,UNTRUSTED_METHODS.str)。
// 洗白禁面不受代数影响:print/debug/插值/as/stringify/eval 全部维持 v0.61/v0.68 拒绝。
//   parse_i64  keepResErr  Result[i64, Untrusted[str]]——Ok 净 i64;**Err 载荷保污**:
//                     非数字内容 = 攻击者可控触发,Err 文本回显原串(v0.61"Err 是解析器
//                     消息非内容"系事实性错误依据——实测 Err 就是内容;审查 B1 修正)
//   parse_f64  keepResErr  Result[f64, Untrusted[str]]——同上
//   char_len   clean  i64 计数(位置/计数不携带内容)
//   byte_len   clean  i64 计数
//   is_empty   clean  bool
//   starts_with/ends_with/contains        clean bool(谓词)
//   is_alpha/is_digit/is_space/is_upper/is_lower  clean bool(谓词)
//   trim/trim_start/trim_end/to_upper/to_lower  keep——内容子集/变换,逐字符衍生 → 保污
//   replace    keep——污内容重写(repl 参数是净槽:污模式 → M3049)
//   repeat     keep——污内容的重复展开
//   slice_chars keep——内容切片(edit 行级切片迁移面)
//   pad_left/pad_right keep——污内容补齐
//   chars      keepVec——逐字符衍生(Vec[Untrusted[str]];v1 字符重组旁路裁决由"载荷保污"关闭)
//   split      keepVec——逐行/逐段衍生(log_analyzer 分行迁移面)
//   get        keepOpt——内容衍生子串(Option[Untrusted[str]])
//   bytes/to_bytes keepBytes——内容字节化(污点跟随字节,与 read_bytes 第三载体对称;
//                     re.*/bin.unpack/crypto 消费面维持净槽 → M3049,无字节洗白旁路)
export const UNTRUSTED_STR_ALGEBRA = {
  parse_i64: 'keepResErr', parse_f64: 'keepResErr', char_len: 'clean', byte_len: 'clean', is_empty: 'clean',
  starts_with: 'clean', ends_with: 'clean', contains: 'clean',
  is_alpha: 'clean', is_digit: 'clean', is_space: 'clean', is_upper: 'clean', is_lower: 'clean',
  trim: 'keep', trim_start: 'keep', trim_end: 'keep', to_upper: 'keep', to_lower: 'keep',
  replace: 'keep', repeat: 'keep', slice_chars: 'keep', pad_left: 'keep', pad_right: 'keep',
  chars: 'keepVec', split: 'keepVec', get: 'keepOpt', bytes: 'keepBytes', to_bytes: 'keepBytes',
};

// ===================== 模块 =====================

class Module {
  constructor(file, absPath, src) {
    this.file = file;          // 展示用路径
    this.absPath = absPath;
    this.src = src;
    this.items = new Map();    // name → {kind:'fn'|'struct'|'enum'|'test', decl, pub}
    this.imports = new Map();  // bindName → {std: [...segs]} | {local: Module}
    this.localVarNames = new Set();
  }
  add(name, entry) {
    if (this.items.has(name)) return false;
    this.items.set(name, entry);
    return true;
  }
}

// ===================== 检查器 =====================

// P2-3a(安全修复,stability-contract §4.2 例外):fs 授权路径词法规范化单一事实来源。
// interp fsPatternMatch 与 checker fsParamCovers 共用;cbackend ming_fs_norm/ming_fs_match
// 逐行镜像(§164 锁定三腿一致)。纯字符串算法,无文件系统 I/O/realpath:
//   `\`≡`/`;重复分隔符折叠;`.` 丢弃;`..` 回退前一段;相对路径保留前导 `..`;
//   绝对路径/盘符根 `X:/`/UNC `//server/share` 根处钳制;保留根类;win32 仅 ASCII 小写折叠
//   (与真实文件系统同口径),POSIX 大小写敏感;NUL/非字符串 → null(fail-closed)。
//   符号链接/junction/8.3 短名不在此层(P2-3a2 独立 ADR 登记为已知洞)。
export function fsNormPath(raw) {
  if (typeof raw !== 'string' || raw.includes('\0')) return null;
  let s = raw;
  if (process.platform === 'win32') {
    let folded = '';
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      folded += c >= 65 && c <= 90 ? String.fromCharCode(c + 32) : s[i];
    }
    s = folded;
  }
  s = s.replace(/\\/g, '/');
  let prefix = '';
  let body = s;
  let rel = true;
  let driveRel = false;
  if (body.length >= 2 && body.charCodeAt(1) === 58 && /[A-Za-z]/.test(body[0])) {
    prefix = body.slice(0, 2);
    body = body.slice(2);
    if (body.startsWith('/')) { prefix += '/'; rel = false; body = body.replace(/^\/+/, ''); }
    else driveRel = true;
  } else if (body.startsWith('//') && body.length > 2 && body[2] !== '/') {
    const toks = body.slice(2).split('/').filter((t) => t.length > 0);
    prefix = '//' + toks.slice(0, 2).join('/');
    body = toks.slice(2).join('/');
    rel = false;
  } else if (body.startsWith('/')) {
    prefix = '/';
    rel = false;
    body = body.replace(/^\/+/, '');
  }
  const out = [];
  for (const seg of body.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (out.length > 0 && out[out.length - 1] !== '..') out.pop();
      else if (rel) out.push('..');
      continue;
    }
    out.push(seg);
  }
  const tail = out.join('/');
  if (prefix === '') return tail;
  if (prefix.endsWith('/') || driveRel) return prefix + tail;
  return tail === '' ? prefix : prefix + '/' + tail;
}

// 模式 → {kind, base} 或 null(fail-closed):`/**` 与尾 `/` = dir(目录自匹配 + 其下全部),
// 尾 `/*` = child(直接子项,余段非空且不含 `/`),其余 = exact;模式归一后含 `*`/`?` 或空 base 一律拒绝。
export function fsPatternOf(p) {
  if (typeof p !== 'string' || p.includes('\0')) return null;
  let kind = 'exact';
  let rawBase = p;
  if (p.endsWith('/**')) { kind = 'dir'; rawBase = p.slice(0, -2); }
  else if (p.endsWith('/*')) { kind = 'child'; rawBase = p.slice(0, -1); }
  else if (p.endsWith('/')) { kind = 'dir'; }
  const base = fsNormPath(rawBase);
  if (base === null || base === '' || base.includes('*') || base.includes('?')) return null;
  return { kind, base };
}

// key 是否在 dir base 内(base 自身或其后代):前导 `..` base 不允许 key 额外向上逃逸
// (余段 `..` 或 `../...` 拒绝,例如 fs("../") 不覆盖 ../../secret.txt;JS/C 同规则)。
export function fsInDir(key, base) {
  if (key === base) return true;
  const pfx = base.endsWith('/') ? base : base + '/';
  if (!key.startsWith(pfx)) return false;
  const rest = key.slice(pfx.length);
  return rest.length > 0 && rest !== '..' && !rest.startsWith('../');
}

// key 是否是 base 的直接子项(余段非空单段、不含 `/`、且不是 `..`:前导 `..` base 下 `../..` 拒绝)。
export function fsDirectChild(key, base) {
  const pfx = base.endsWith('/') ? base : base + '/';
  if (!key.startsWith(pfx)) return false;
  const rest = key.slice(pfx.length);
  return rest.length > 0 && rest !== '..' && !rest.includes('/');
}

// 三形态匹配(归一后键):精确相等 / dir 含自身+后代(fsInDir)/ child 直接子项(fsDirectChild)。
export function fsPatternMatch(pat, path) {
  const P = fsPatternOf(pat);
  const key = fsNormPath(path);
  if (P === null || key === null) return false;
  if (P.kind === 'exact') return key === P.base;
  if (P.kind === 'dir') return fsInDir(key, P.base);
  return fsDirectChild(key, P.base);
}

export class Checker {
  constructor(entryFile, readFile = null, options = null) {
    this.readFile = readFile ?? ((p) => nodeFs.readFileSync(p, 'utf8'));
    this.entryFile = entryFile;
    this.options = options ?? {};  // v0.52:checker 选项(--warn-unproven-index 由阶段 3 接 CLI)
    this.proofRecords = [];  // v0.52 阶段 3:边界证明逐义务记录(--proof-report 消费;只记录,不改诊断)
    // v1.1 S-1(--proof-format smt-lib,plan §4.21):逐义务线性 VC 采集(additive;本数组不被
    // --proof-report/--json 既有输出消费,仅 bin/ming.js 的 SMT-LIB 导出经 src/proofsmt.js 渲染)。
    // 元素含 BigInt 线性形式,严禁进入 JSON.stringify 通道(proofs 通道只挑白名单字段)。
    this.proofVcs = [];
    // v0.55:跨函数契约摘要表(module → Map<name, summary>)。阶段 1 只建立(任务 1),
    // 调用后置条件假设(阶段 2)与 --proof-report 摘要统计(阶段 3)后续消费。
    this.summariesByMod = new Map();
    // v0.55:调用点线性上下文(Call AST 节点 → {argForms, assumptions})。
    // 由 buildCallSiteLinear 在 checkFnBody 之前为每个函数建立一次;供 M3041 线性实参扩展。
    this.callSiteLinear = new Map();
    // v0.55 阶段 3(--proof-report 摘要):被调 entry → 调用点 requires 静态判定统计。
    // 口径:该函数作为被调方时,调用点 requires 被可证满足(proven)或被可证违反(violated)的次数;
    // 不可判定/不可编码不计入。统计只读,不进诊断通道。
    this.callStats = new Map();
    this.modules = [];
    this.byPath = new Map();
    this.diags = [];
    this.entry = null;
    this.methodImpls = new Map();  // Map<def, Map<methodName, fnEntry>>
    this.implTraits = new Map();   // Map<def, Set<traitName>>
    this.implInfo = new Map();     // Map<def, Map<traitName, {tparams, bounds}>>
    this.methodEntries = [];       // 待检查体的 impl 方法(伪 fn entry)
    // v0.54 审查 B3:容器/构造器载荷点已报 M3046 的 span(参数传递检查据此去重,
    // 避免 "take(H { p: q })" 在字面量点与实参点各报一次)
    this.ptrPayloadSpans = new Set();
    // v0.64 审查修复 M1(S9 两遍式):serve 静态判定的单一事实来源是 checker 真实解析
    // 结果——checkStdCall 里 std.net.serve 特例解析成功(白名单/形态检查全过)的 Call
    // AST 节点按引用身份记入 serveCallNodes(节点引用即身份),serveCallSites 记录
    // 调用点元数据(handler 名 + 所属模块);run() 收尾统一执行第二遍扫描。
    // 不再用 AST 独立判定"什么是 serve 调用":遮蔽守卫三处同口径(本文件 lookupValue /
    // compiler resolveLocalName / interp lookupVar-first),use std.net 下局部 net: S 的
    // trait 方法 net.serve(7) 解析为方法调用,不进本集合 → 不再误报 M3002。
    this.serveCallNodes = new Set();
    this.serveCallSites = [];
    // v0.67(plan §4.6.7 切口 2):M3012 语境化探针——栈式作用域,非 null 时表示"正在
    // 检查某个插值表达式":其中出现的未解析名(cannotFindValue)或毒化绑定读取
    // (切口 1 的 never 毒化标记)被置位,供 M3012 发射点抑制 debug 建议。合法 never
    // 绑定(loop 派生)不带毒化标记,不置位(其 debug 建议仍然有效)。
    this.nameProbe = null;
    // v0.75(plan §4.10):表达式/常量递归深度计数器(checkExpr/constExprType 入口
    // try/finally 配对进出;异常路径 bail 抛出时 finally 保证递减,恢复路径零残留)。
    this.checkDepth = 0;
    this.constDepth = 0;
    // v0.75:深度守卫正在检查的顶层声明(fn/test/方法 decl 或 const decl)——语句级
    // 捕获网(checkBlock/checkLet)据此登记 depthBailed。函数级网(checkBodies)直接
    // 传入条目,不经此字段。
    this.curBailOwner = null;
    // v0.75:深度守卫已报告的顶层声明 AST 节点。守卫不截断 AST,深子树仍在——后续
    // 只读 AST 的静态遍历(摘要收集/契约静态证明/索引边界/测试字面量/serve 扫描/
    // const 交叉引用)跳过这些声明,防止根因报告后的二次裸崩(遍历器帧更轻但深度同量级)。
    this.depthBailed = new Set();
    // v0.80(fix 结构化处方扩面):函数边界序号——ctx.fnId 在四个函数入口(checkFnBody/
    // checkLocalFnBody/checkTest/checkLambda)各自递增,绑定记录随声明时 fnId 标记;
    // M3004 的 mut 插入处方据此判定"声明与赋值同函数"(跨函数/lambda 捕获不发射)。
    this.fnSeq = 0;
  }

  // v0.75:函数体级深度守卫网——从语句网(checkBlock/checkLet)逃逸的 M4005 bail
  // (块尾表达式、契约表达式)在此入账;毒化该条目并登记 depthBailed,后续只读静态
  // 遍历跳过(poisoned 门槛既有语义)。非 MingError 一律重抛(不含裸 RangeError 吞噬)。
  absorbDepthBail(e, entry) {
    if (!(e instanceof MingError)) throw e;
    this.diags.push(...e.diags);
    entry.poisoned = true;
    this.depthBailed.add(entry.decl);
  }

  // ---------- 加载 ----------
  load(absPath, displayFile, importChain = []) {
    if (this.byPath.has(absPath)) return this.byPath.get(absPath);
    let src;
    try {
      src = this.readFile(absPath);
    } catch (e) {
      throw new MingError([err('M3022', `无法读取模块文件 "${displayFile}": ${e.message}`, importChain.length ? importChain[importChain.length - 1].span : null)]);
    }
    const { program, diags } = parse(displayFile, src);
    const mod = new Module(displayFile, absPath, src);
    mod.program = program;
    this.byPath.set(absPath, mod);
    this.modules.push(mod);
    for (const d of diags) this.diags.push(d);

    // 递归加载 use
    for (const item of program.items) {
      if (item.nt !== 'UseDecl') continue;
      const bind = item.alias ?? item.segs[item.segs.length - 1];
      if (item.segs[0] === 'std') {
        const sub = item.segs.slice(1);
        if (sub.length !== 1 || !STD_MODULES[sub[0]]) {
          this.diags.push(err('M3022', `未知的标准库模块 "std.${sub.join('.')}"(可用:${Object.keys(STD_MODULES).join(', ')})`, item.span));
          continue;
        }
        mod.imports.set(bind, { std: sub[0], span: item.span });
      } else {
        const rel = item.segs.join('/') + '.ming';
        const target = nodePath.resolve(nodePath.dirname(absPath), rel);
        if (importChain.some(c => c.absPath === target)) {
          this.diags.push(err('M3025', `模块循环导入:${[...importChain.map(c => c.file), displayFile].join(' → ')}`, item.span));
          continue;
        }
        if (!nodeFs.existsSync(target)) {
          this.diags.push(err('M3022', `找不到模块文件 "${rel}"(相对于 ${displayFile})`, item.span,
            'use 路径按文件解析:use geom; → 同目录 geom.ming;use utils.math; → utils/math.ming。'));
          continue;
        }
        mod.imports.set(bind, { local: this.load(target, rel, [...importChain, { absPath, file: displayFile, span: item.span }]), span: item.span });
      }
    }
    return mod;
  }

  // ---------- 项注册 ----------
  register(mod) {
    mod.impls = mod.impls ?? [];
    for (const item of mod.program.items) {
      switch (item.nt) {
        case 'StructDecl':
          if (!mod.add(item.name, { kind: 'struct', decl: item, pub: item.pub }))
            this.dupDiag(mod, item.name, item.span);
          break;
        case 'EnumDecl':
          if (!mod.add(item.name, { kind: 'enum', decl: item, pub: item.pub }))
            this.dupDiag(mod, item.name, item.span);
          break;
        case 'FnDecl':
          if (!mod.add(item.name, { kind: 'fn', decl: item, pub: item.pub }))
            this.dupDiag(mod, item.name, item.span);
          break;
        case 'ExternFnDecl': {
          // v0.42:extern fn —— FFI 声明(隐含 ffi 效果,调用方须 with ffi)。
          // 合成桩体让 JS 引擎在运行时以 M4001 明确拒绝;C 后端经 dlsym 兑现真实现。
          const stubCall = { nt: 'Call', callee: { nt: 'Ident', name: 'panic', span: item.span }, args: [{ nt: 'StrLit', parts: [{ lit: 'ffi 调用需要 C 后端(ming cc);JS 引擎不执行 FFI' }], span: item.span }], span: item.span };
          const shaped = { ...item, body: { stmts: [{ nt: 'ExprStmt', expr: stubCall, span: item.span }], tail: null, span: item.span }, span: item.span };
          if (!mod.add(item.name, { kind: 'fn', decl: shaped, pub: false, extern: { lib: item.lib } }))
            this.dupDiag(mod, item.name, item.span);
          break;
        }
        case 'HostFnDecl': {
          // v1.21(plan §17.2 D1/D3,ADR-030):宿主端口声明——**登记为 kind 'fn'**
          // (签名可见性/调用点参数检查/效果传播/M3029 全部复用既有 fn 通道),但
          //   ① `host: true` 标记供引擎/驱动识别(W2-A/W2-B:调用点走宿主分派);
          //   ② 体为**合成桩**(checkFnBody 对 HostFnDecl 早退,不检查);桩的作用与
          //      extern fn 的 M4001 桩同构——引擎未接宿主驱动时以具名 panic 收尾,
          //      而不是"函数找不到"或静默 undefined(H3 fail-closed 的最后一层)。
          //      真挂起/恢复由 W2-A 的 OP.AWAIT 兑现,到不了这里。
          // 调用类型 fn(...) -> Future[T] 的包装在 resolveSigs(resolveHostPort 段)做。
          // v1.21(W2 审查):桩只在"端口被绕过调用点分派"时可达(check 期已拒绝作值,
      // 余下路径属实现缺口);消息必须**如实** —— 旧文案"当前引擎未接宿主驱动"是假话。
      const stubMsg = `宿主端口 "${item.name}" 的调用未经过调用点分派(端口只能直接调用或 await);若你写的就是直接调用,请报告缺陷`;
          const stubCall = { nt: 'Call', callee: { nt: 'Ident', name: 'panic', span: item.span }, args: [{ nt: 'StrLit', parts: [{ lit: stubMsg }], span: item.span }], span: item.span };
          const shaped = { ...item, body: { stmts: [{ nt: 'ExprStmt', expr: stubCall, span: item.span }], tail: null, span: item.span } };
          if (!mod.add(item.name, { kind: 'fn', decl: shaped, pub: false, host: true }))
            this.dupDiag(mod, item.name, item.span);
          break;
        }
        case 'TestDecl':
          if (!mod.add('test:' + item.name, { kind: 'test', decl: item, pub: false }))
            this.dupDiag(mod, 'test ' + item.name, item.span);
          break;
        case 'ConstDecl':
          if (!mod.add(item.name, { kind: 'const', decl: item, pub: item.pub }))
            this.dupDiag(mod, item.name, item.span);
          break;
        case 'TraitDecl':
          if (!mod.add(item.name, { kind: 'trait', decl: item, pub: item.pub }))
            this.dupDiag(mod, item.name, item.span);
          break;
        case 'ImplDecl':
          mod.impls.push(item);
          break;
      }
    }
  }

  dupDiag(mod, name, span) {
    this.diags.push(err('M3009', `"${name}" 在模块 ${mod.file} 中重复定义`, span));
  }

  // ---------- 类型解析 ----------
  resolveTypeAst(ast, mod, tparams = new Map(), selfMode = null) {
    const self = this;
    function go(t) {
      switch (t.nt) {
        case 'TName': {
          if (t.name === 'Self') {
            if (selfMode === 'trait') return T_SELF;
            if (selfMode && typeof selfMode === 'object') return selfMode;
            self.diags.push(err('M3001', '"Self" 只能在 trait 声明或 impl 方法中使用', t.span));
            return T_UNIT;
          }
          const parts = t.name.split('.');
          // 泛型参数
          if (parts.length === 1 && tparams.has(t.name)) {
            if (t.args.length) self.diagT(t.span, `泛型参数 "${t.name}" 不能再带类型参数`);
            return tparams.get(t.name);
          }
          // 内置基本类型
          if (parts.length === 1 && PRIM_TYPES[t.name]) {
            if (t.args.length) self.diagT(t.span, `基本类型 "${t.name}" 不带类型参数`);
            return PRIM_TYPES[t.name];
          }
          // v0.54:Ptr[mut u8] / Ptr[u8](不透明指针;仅 u8 元素,无隐式转换)
          if (parts.length === 1 && t.name === 'Ptr') {
            if (t.args.length !== 1) {
              self.diagT(t.span, `Ptr 需要 1 个类型参数,得到 ${t.args.length}(写法:Ptr[u8] 或 Ptr[mut u8])`);
              return mkPtr(INT_TYPES.u8, false);
            }
            let argAst = t.args[0];
            let mut = false;
            if (argAst.nt === 'TMut') { mut = true; argAst = argAst.type; }
            const el = go(argAst);
            if (!(el?.k === 'int' && el.bits === 8 && el.signed === false)) {
              self.diagT(argAst.span ?? t.span, `Ptr 的元素类型只支持 u8,得到 ${typeStr(el)}`);
              return mkPtr(INT_TYPES.u8, mut);
            }
            return mkPtr(el, mut);
          }
          // v0.87(ADR-009 S2):Slice[u8] 块内线性只读视图。解析面接受任意单实参标注
          // (元素合法性在此强制,先例 = Ptr);非 u8 元素报错回落 Slice[u8](先例口径)。
          // Slice[u8] 可出现在 let 标注(绑定视图创建)与泛型实参位;形参/返回的禁面由
          // 签名检查点发射 M3051;结构体字段/变体载荷为惰性类型(可声明不可构造——构造点
          // 发射 M3051,声明期不拒;审查 MINOR-2 修正注释口径)。
          if (parts.length === 1 && t.name === 'Slice') {
            if (t.args.length !== 1) {
              self.diagT(t.span, `Slice 需要 1 个类型参数,得到 ${t.args.length}(写法:Slice[u8])`);
              return mkSlice(INT_TYPES.u8);
            }
            const el = go(t.args[0]);
            if (!(el?.k === 'int' && el.bits === 8 && el.signed === false)) {
              self.diagT(t.args[0].span ?? t.span, `Slice 的元素类型只支持 u8,得到 ${typeStr(el)}(Slice[str]/泛型 Slice 登记另裁,ADR-009 §2.2)`);
              return mkSlice(INT_TYPES.u8);
            }
            return mkSlice(el);
          }
          // v0.61(ADR-002):Untrusted[T] 污点标签;v0.68(ADR-004 §2.4/清单 3)载体白名单
          // 扩为 {str, Json}——Untrusted[Json] 复用同一构造器(泛型标注,不做别名),
          // unify/typeStr/doc/LSP 渲染全部自动覆盖(清单 15 口径)。其余载体仍拒
          // (M3050,扩载体不得静默);Untrusted[Untrusted[...]] 嵌套仍拒。
          // v0.77(ADR-007 清单 3):白名单扩入 Vec[u8](第三载体)——read_bytes/bytes()
          // 衍生字节流的标污载体;操作面 = UNTRUSTED_METHODS.vec(len/is_empty)。
          // v0.82(ADR-008 清单 4):白名单扩入 Map[str,str](第四载体,键值同污)——
          // http 响应头标污载体;argv 未曾需要新载体(元素级 Vec[Untrusted[str]] 复用
          // str 载体,ADR-008 清单 1),"待解锁清单"中的 argv 项就此销项。
          // v1.0.0-rc.2(ADR-012 清单 3):白名单扩入 i64(污标量载体)——元素读/算术
          // 衍生的污标量可声明(过 helper 签名);无 f64(无来源)、无直接 source、
          // extern 返回污标量不预支(ADR-012 §8)。
          // 剩余待解锁清单 = u8 原始载体/其他容器,按净化器授权矩阵另裁决(ADR-004 §6.1)。
          if (parts.length === 1 && t.name === 'Untrusted') {
            if (t.args.length !== 1) {
              self.diagT(t.span, `Untrusted 需要 1 个类型参数,得到 ${t.args.length}`);
              return mkUntrusted(T_STR);
            }
            const el = go(t.args[0]);
            const isVecU8 = el?.k === 'vec' && el.el?.k === 'int' && el.el.bits === 8 && el.el.signed === false;
            const isMapSS = el?.k === 'map' && el.kt?.k === 'str' && el.vt?.k === 'str';
            const isI64 = el?.k === 'int' && el.bits === 64 && el.signed === true;
            if (el?.k !== 'str' && el?.k !== 'json' && !isVecU8 && !isMapSS && !isI64) {
              self.diags.push(err('M3050',
                `Untrusted 的载体类型只支持 str/Json/Vec[u8]/Map[str,str]/i64,得到 ${typeStr(el)}(其余载体待解锁清单:u8 原始载体/其他容器等,按净化器授权矩阵另裁决,ADR-004 §6.1)`,
                t.span, CODE_HINTS.M3050));
              return mkUntrusted(T_STR);
            }
            return mkUntrusted(el);
          }
          // v1.20.0(plan §16.1/D1 洞 1 修法):Future[T] 可作类型标注(此前走 cannotFindName
          // → M3001"找不到类型或值 Future")。解析路径与 Ptr/Untrusted/Join 同口径:按名识别、
          // 元数 1、递归解析实参。**只加解析面**,不放开 D1 三条硬口径:无构造器(值位
          // `Future(...)` 仍 M3001)、无 `as`(As 只认数值 → M3019)、不与普通类型 unify
          // (unify 的 a.k !== b.k 分支 → M3002)。元素不做白名单限制(async fn 可返回任意 U)。
          if (parts.length === 1 && t.name === 'Future') {
            if (t.args.length !== 1) self.diagT(t.span, `Future 需要 1 个类型参数,得到 ${t.args.length}(写法:Future[T])`);
            return mkFuture(t.args.length ? go(t.args[0]) : T_UNIT);
          }
          if (parts.length === 1 && t.name === 'Vec') {
            if (t.args.length !== 1) self.diagT(t.span, `Vec 需要 1 个类型参数,得到 ${t.args.length}`);
            return mkVec(go(t.args[0]));
          }
          if (parts.length === 1 && t.name === 'Map') {
            if (t.args.length !== 2) self.diagT(t.span, `Map 需要 2 个类型参数,得到 ${t.args.length}`);
            { const kt = go(t.args[0]); const vt = go(t.args[1]); self.checkMapKey(kt, t.args[0].span ?? t.span); return mkMap(kt, vt); }
          }
          if (parts.length === 1 && t.name === 'Option') {
            if (t.args.length !== 1) self.diagT(t.span, `Option 需要 1 个类型参数,得到 ${t.args.length}`);
            return mkOpt(go(t.args[0]));
          }
          if (parts.length === 1 && t.name === 'Result') {
            if (t.args.length !== 2) self.diagT(t.span, `Result 需要 2 个类型参数,得到 ${t.args.length}`);
            return mkRes(go(t.args[0]), go(t.args[1]));
          }
          if (parts.length === 1 && t.name === 'Join') {
            if (t.args.length !== 1) self.diagT(t.span, `Join 需要 1 个类型参数,得到 ${t.args.length}`);
            return mkJoin(t.args.length ? go(t.args[0]) : tvar());
          }
          if (parts.length === 1 && t.name === 'Json') {
            if (t.args.length) self.diagT(t.span, 'Json 类型不带类型参数');
            return { k: 'json' };
          }
          if (parts.length === 1 && t.name === 'Range') {
            const el = t.args.length === 1 ? go(t.args[0]) : INT_TYPES.i64;
            if (el?.k !== 'int') self.diagT(t.span, `Range 的元素必须是整数类型`);
            return mkRange(el);
          }
          // 模块限定类型 geom.Point / 内置枚举 Option(x 方面已在上方处理)
          if (parts.length === 2) {
            const [modBind, typeName] = parts;
            if (modBind === 'std') { self.diagT(t.span, `"std" 不是类型命名空间`); return T_UNIT; }
            const imp = mod.imports.get(modBind);
            if (!imp) { self.cannotFindName(t.name, t.span, mod); return T_UNIT; }
            if (imp.std) { self.diagT(t.span, `"${modBind}" 是标准库模块,不含类型 "${typeName}"`); return T_UNIT; }
            const entry = imp.local.items.get(typeName);
            if (!entry || (entry.kind !== 'struct' && entry.kind !== 'enum')) {
              self.diagT(t.span, `模块 ${modBind} 中没有类型 "${typeName}"`);
              return T_UNIT;
            }
            if (!entry.pub) self.visDiag(entry, typeName, t.span, imp.local);
            return self.instantiateDecl(entry.decl, entry.kind, imp.local, t.args.map(go), t.span);
          }
          if (parts.length === 1 && (mod.items.get(t.name)?.kind === 'struct' || mod.items.get(t.name)?.kind === 'enum')) {
            const entry = mod.items.get(t.name);
            return self.instantiateDecl(entry.decl, entry.kind, mod, t.args.map(go), t.span);
          }
          self.cannotFindName(t.name, t.span, mod);
          return T_UNIT;
        }
        case 'TTuple': {
          if (t.ts.length === 0) return T_UNIT; // () 即 unit
          return mkTuple(t.ts.map(go));
        }
        case 'TFn': return mkFn(t.ps.map(go), go(t.ret));
        case 'TMut': {
          // v0.54:mut 只允许作为 Ptr 的元素修饰(如 let x: mut u8 非法)
          self.diagT(t.span, '"mut" 只能用于 Ptr 的元素类型,例如 Ptr[mut u8]');
          return go(t.type);
        }
        default:
          self.diagT(t.span, '无法解析的类型');
          return T_UNIT;
      }
    }
    return go(ast);
  }

  instantiateDecl(decl, kind, mod, targs, span) {
    const n = decl.tparams.length;
    if (targs.length !== n) {
      this.diags.push(err('M3005', `${kind === 'struct' ? '结构体' : '枚举'} ${decl.name} 需要 ${n} 个类型参数,得到 ${targs.length}`, span));
    }
    const targs2 = [];
    for (let i = 0; i < n; i++) targs2.push(targs[i] ?? tvar());
    if (kind === 'struct') {
      return { k: 'struct', name: decl.name, def: decl, mod, targs: targs2 };
    }
    return { k: 'enum', name: decl.name, def: decl, mod, targs: targs2 };
  }

  diagT(span, msg, hint) { this.diags.push(err('M3002', msg, span, hint)); }

  // v0.61(ADR-002 §2.2/§8.1):污点专用码优先——Untrusted 实参进非 Untrusted 槽
  // (调用实参/赋值/let 标注/return/Map 键/方法实参等一切"期待 T 实际 Untrusted[T]"的位置)
  // → M3049[untrusted-mismatch]。返回 true 表示已发专用码,调用方跳过通用 M3002(避免双报)。
  // 反向(期待 Untrusted、实参裸载体)不在此列——由既有 M3002 拒绝(必须显式 mark,无隐式转换)。
  // v0.71(#69 = N-63.1 + v0.68 审查 m2):判定从"顶层 Untrusted"扩为"递归含污"
  // (typeContainsUntrusted)——嵌套位置(Option[Untrusted[str]] 等容器载荷/变体构造载荷/
  // 块尾/match 臂混型/spawn_all 元素)也发 M3049,不再回落通用 M3002;全部仍正确拒绝,
  // 仅诊断质量(带净化处方 hint),非旁路。直传位(顶层 Untrusted)码与消息逐字不变。
  // v0.72(v0.71 审查 MINOR-1/MINOR-2):if 分支混型点双向接入(仿 match 先例);
  // remedy 按载体形态分流(直传位逐字不变,复合载体中性措辞)。
  untrustedMismatchDiag(actualT, expectedT, span, what) {
    const a = resolveT(actualT, new Map());
    if (!typeContainsUntrusted(a)) return false;
    const e = expectedT != null ? resolveT(expectedT, new Map()) : null;
    // 双侧都含污(如 Option[Untrusted[str]] vs Option[Untrusted[Json]])是结构错配,
    // 不是"污进净槽"——维持通用 M3002(给净化处方即误导)。
    if (e && typeContainsUntrusted(e)) return false;
    // v0.72(v0.71 审查 MINOR-2):remedy 按实际类型形态分流——
    //   · 直传位(a 是 Untrusted[...]):v0.68(ADR-004 §7.2)载体感知双 remedy 逐字不变
    //     (v74.15 锁定)——str 载荷先净化;Json 载荷先投影出 Untrusted[str] 字段再净化
    //     (污点树不能整体进槽,stringify/parse 不开旁路,§4.2)。
    //   · 复合载体(opt/vec/map/res/struct/enum/tuple 等嵌套形态):污值嵌在内部,"把目标
    //     整体改声明为 Untrusted[str]"不成立(如 Raw{p: Untrusted[str]} 复合实参),改中性
    //     措辞——主句"先投影取出污值→按载体净化"方向不丢,str/json 两条净化路径都保留
    //     (Json 内嵌复合形态的 as_str 指引不丢),不给"整体改声明"类误导处方。
    let remedy;
    if (a.k === 'untrusted') {
      const carrier = resolveT(a.el, new Map());
      remedy = carrier?.k === 'json'
        ? '不可信 Json:先经 .as_str() 投影取出 Untrusted[str] 字段并净化(重建 Json 走 std.json.parse),或把目标改声明为 Untrusted[Json]'
        : carrier?.k === 'map'
          ? '不可信 Map:经投影表只读消费(get/has/keys/values,键为净 str),或把目标改声明为 Untrusted[Map[str, str]](v0.82 第四载体,无净化器——ADR-008)'
          : carrier?.k === 'vec'
            ? '不可信字节:经投影消费(len/is_empty/get 元素读/unpack_uN/to_hex 保污编码,ADR-012),或把目标改声明为 Untrusted[Vec[u8]]'
            : carrier?.k === 'int'
              ? '不可信标量:污标量无净化器(空白名单,ADR-012 §4.6),把目标改声明为 Untrusted[i64](污点只增不减;唯一净出口 = 比较输出 bool)'
              : '不可信值:先净化,或把目标改声明为 Untrusted[str]';
    } else {
      remedy = '不可信值嵌套于复合类型:先投影取出污值(容器 .get/.unwrap/解构)再按其载体净化(str 载荷经 std.unstr.sanitize_*;Json 载荷经 .as_str() 投影后净化),或在目标类型对应位置承载 Untrusted';
    }
    this.diags.push(err('M3049',
      `${what}:期望 ${typeStr(e)},实际 ${typeStr(a)}(${remedy})`,
      span));
    return true;
  }
  cannotFindName(name, span, mod, kindHint = '类型或值') {
    const avail = [...mod.items.keys()].filter(k => !k.startsWith('test:'));
    const near = nearest(name, avail);
    this.diags.push(err('M3001', `找不到${kindHint} "${name}"`, span,
      near ? `未定义;最接近的名字是 "${near}"` : `未定义;当前模块可见的名字:${avail.slice(0, 12).join(', ') || '(无)'}`));
  }
  visDiag(entry, name, span, fromMod) {
    if (!entry.pub) {
      this.diags.push(err('M3001', `"${name}" 在模块 ${fromMod.file} 中不是 pub,无法从这里访问`, span,
        '给目标声明加上 pub 前缀,或把逻辑放进同一模块。'));
    }
  }

  // ---------- 顶层入口 ----------
  run() {
    const entryAbs = nodePath.resolve(this.entryFile);
    // displayFile 保留调用方给的形式(LSP 需要绝对路径做诊断过滤;CLI 传相对路径显示友好)
    this.entry = this.load(entryAbs, this.entryFile);
    for (const m of this.modules) this.register(m);
    // 先解析所有模块的签名,再检查所有函数体(跨模块引用与递归)
    for (const m of this.modules) this.resolveSigs(m);
    for (const m of this.modules) this.resolveImpls(m);
    for (const m of this.modules) this.checkBodies(m);
    // S9 两遍式·第二遍(v0.64 审查修复 M1):全部函数体检查完成后,对每个 serve 调用点
    // 扫描其 handler 声明体子树,存在 serveCallNodes 身份命中(嵌套 serve)→ M3002。
    // 顺序无关:handler 定义可在 serve 调用之前或之后(收集完成后扫描);消息/span/hint
    // 沿 v1 口径(span = 内层 serve 调用自身;多点时取声明体子树序首个,与修前遍历序一致)。
    for (const site of this.serveCallSites) {
      const hEntry = site.mod.items.get(site.handlerName);
      // v0.75:深度守卫已报告的 handler 跳过嵌套 serve 扫描(泛 Object.keys 递归对深子树
      // 会二次裸崩);程序因 M4005 已被拒绝,扫描缺失不影响诊断结论。
      const innerServes = hEntry?.decl?.body && !this.depthBailed.has(hEntry.decl)
        ? this.findServeCalls(hEntry.decl.body)
        : [];
      if (innerServes.length) {
        this.diags.push(err('M3002',
          'serve 不能在 handler 内调用(v1 嵌套服务未定义;外层超时硬杀会连带内层服务)',
          innerServes[0].span,
          '把内层 serve 移到入口函数(main)或独立程序;v1 一个进程只挂一个服务,嵌套服务随外层超时被硬杀。'));
      }
    }
    // v1.4(S-5 审查 MAJOR-1):depthBailed 随结果暴露——后续只读 AST 的静态遍历
    // (src/bridge.js 的调用点扫描)必须跳过这些声明,防根因报告后的二次裸崩
    // (v0.75 纪律,与 buildSummaryReport/静态证明的 depthBailed 门槛同源)。
    // 内部字段:不进 CLI/JSON,零行为变化。
    return { modules: this.modules, entry: this.entry, diags: this.diags, methodImpls: this.methodImpls, proofs: this.proofRecords, summaries: this.buildSummaryReport(), vcs: this.proofVcs, depthBailed: this.depthBailed };
  }

  // ---------- v1.21(plan §17.2/§17.3,ADR-030):宿主端口类型面 ----------
  // D4 白名单:宿主端口只支持标量/str/Json 载体(i64 f64 bool str Json)。其余形态
  // (Vec/Map/Option/Result/结构体/Ptr/Untrusted/Future/unit)一律复用既有 M3002,不新增码。
  // **窄整型(i8/u8/i16/u16/i32/u32/u64)放行** —— 架构师裁决(plan §17.2 D4 修订):
  // 宿主返回 `u8` 状态码是正常用法,限制它没有技术理由(编组就是数字);且 §17.5 #11
  // 的窄型归一测试正需要它(`await f() + 100u8` → M4002)。`f32` 仍不放行:
  // 宿主侧 f32 无独立载体,按 f64 传会引入精度口径分歧(与 wasm 的 f32 守护同源)。
  hostPortTyOk(t) {
    const r = resolveT(t, new Map());
    if (!r) return false;
    if (r.k === 'int') return [8, 16, 32, 64].includes(r.bits); // i8..u64 全放行(见上注释)
    if (r.k === 'float') return r.bits === 64;                     // 仅 f64
    return r.k === 'bool' || r.k === 'str' || r.k === 'json';
  }

  // 类型 AST → 宿主端口类型。`unit` 不是 Ming 词表里的类型名(resolveTypeAst 会给
  // M3001 cannot-find-name "unit");本处先归一为 T_UNIT,让"宿主端口必须返回值"落在
  // M3002 上,而不是级联一条"找不到类型 unit"(D4:返回 unit 也拒绝)。
  resolveHostPortTy(ast, mod, tp) {
    if (ast?.nt === 'TName' && ast.name === 'unit' && !(ast.args?.length)) return T_UNIT;
    return this.resolveTypeAst(ast, mod, tp);
  }

  resolveHostPortParam(d, p, mod, tp) {
    const pt = p.type ? this.resolveHostPortTy(p.type, mod, tp) : T_UNIT;
    if (!this.hostPortTyOk(pt)) {
      this.diags.push(err('M3002',
        `host fn "${d.name}" 的参数 "${p.name}" 类型是 ${typeStr(pt)}:宿主端口只支持标量/str/Json 载体(允许 i8/u8/i16/u16/i32/u32/i64/u64 f64 bool str Json)`,
        p.span ?? d.span));
    }
    return { name: p.name, mut: !!p.mut, type: pt, span: p.span };
  }

  resolveHostPortRet(d, mod, tp) {
    if (!d.ret) {
      this.diags.push(err('M3002',
        `host fn "${d.name}" 没有返回类型:宿主端口必须返回值(宿主端口只支持标量/str/Json 载体;无返回语义请用 -> bool 或 -> Json)`,
        d.span));
      return T_UNIT;
    }
    const rt = this.resolveHostPortTy(d.ret, mod, tp);
    if (!this.hostPortTyOk(rt)) {
      const r = resolveT(rt, new Map());
      const why = r?.k === 'future' ? ';Future 不能嵌套(await 的结果已经是值)' : '';
      this.diags.push(err('M3002',
        `host fn "${d.name}" 的返回类型是 ${typeStr(rt)}:宿主端口只支持标量/str/Json 载体(允许 i8/u8/i16/u16/i32/u32/i64/u64 f64 bool str Json${why})`,
        d.ret.span ?? d.span));
    }
    return rt;
  }

  // D5:宿主端口不得声明 requires/ensures——宿主实现不在 Ming 侧,契约无法验。
  // 码的选择(不新增码;三个既有契约码里唯一语义成立的):M3041 = 调用点静态违反
  // requires(不成立)、M3042 = ensures 可静态证伪(不成立)、M3043[contract-not-pure]
  // = "该契约在本位置不可接受"(最近的语义位)。
  checkHostPortClauses(d) {
    const rej = '宿主端口实现不在 Ming 侧,无法验契约';
    if (d.requires) this.diags.push(err('M3043', `host fn "${d.name}" 不得声明 requires(${rej})`, d.requires.span ?? d.span));
    if (d.ensures) this.diags.push(err('M3043', `host fn "${d.name}" 不得声明 ensures(${rej})`, d.ensures.span ?? d.span));
  }

  resolveSigs(mod) {
    for (const [, entry] of mod.items) {
      if (entry.kind === 'fn') {
        const d = entry.decl;
        const tp = new Map(d.tparams.map(n => [n, { k: 'param', name: n }]));
        // 效果:名字校验 + 存入签名
        // v1.9.0(ADR-021 §1/§3):fs 授权模式集——仅 fs 带参节点进入 effectParams(文法已由
        // parser 校验,checker 只认 fs,其余名字的 param 节点忽略,M2008 已在解析层入账);
        // 裸 fs 节点不登记(缺省 = 无界授权,零破坏锚)。同一声明多个 fs(模式) = 并集
        //(声明序去重,确定性);混入裸 fs 时裸 dominates(无界)——不带参即无界,故不登记。
        // v1.11.0(ADR-022):net/exec 域同口径(regNetExecParams;键 = 效果名)。
        const effects = new Set();
        const effectParams = new Map();
        for (const e of d.effects ?? []) {
          if (!KNOWN_EFFECTS.has(e.name)) {
            this.diags.push(err('M3030', `未知的效果 "${e.name}"(可用:${[...KNOWN_EFFECTS].join(', ')})`, e.span));
            continue;
          }
          effects.add(e.name);
          if (e.param != null && e.name === 'fs' && !fsParamGrammarIllegal(e.param)) {
            const arr = effectParams.get('fs') ?? [];
            if (!arr.includes(e.param)) arr.push(e.param);
            effectParams.set('fs', arr);
          }
          if (e.name === 'net' || e.name === 'exec') regNetExecParams(effectParams, e);
        }
        // v1.12.0 联调批(独立审查 M1 修复,option ②):纯 scheme-only 声明(帧内 net 节点
        // 只声明 scheme 键)登记空 host 集 []——与 exec(allow = []) = 全拒合法的既有空集
        // 先例同构(ADR-022 §1"合法但无意义,如实允许")。运行时 netAuthOfEffects 对该形态
        // 本就产出空 host 集(全拒,fail-closed 实测 M3056 活跃授权集 []);不登记 'net' 键
        // 则包含判定误读为"调用方裸 = 无界"(check 绿/运行时恒拒的反向失准)、wire 误读为
        // 裸 net。登记后三面一致:包含按空集判定(仅空对空/空被调方 vacuous 通过),wire
        // 空集照写(batch 3 既有序列化),sig 还原路径 ep.has('net') 命中(注释口径成立)。
        if (effectParams.has('net-scheme') && !effectParams.has('net')) effectParams.set('net', []);
        // v0.46 修复:解析恢复产物——顶层 fn 带裸 self(type:null)只可能来自
        // "impl 缺 for"的恢复路径(真实错误 M2002 已由解析器报告),此处不得崩溃;
        // 标记 poisoned,函数体检查跳过(调用方类型检查必然失败,编译不会发生)
        if (d.params.some(p => p.self && !p.type)) entry.poisoned = true;
        // v1.20.0(plan §16.1 §16.3,D1):`async fn f(x: T) -> U` 的**调用类型**是
        // fn(T) -> Future[U]——签名 ret 包一层 Future,函数体仍以 U 检查(innerRet)。
        // 隐式效果:`async fn` 自身隐式具备 async 效果(ADR-027 §7.2 未写死,取最小值——
        // 声明 `with async` 冗余但合法),于是「调用方必须 with async」由既有 M3029 自动覆盖,
        // 不需要第二套传播规则。innerRet 非枚举挂载(同 effectParams 先例:AOT 产物
        // JSON.stringify(entry.sig) 的字节面不受影响)。
        // v1.21(plan §17.2 D1/D3,ADR-030):宿主端口声明(nt:'HostFnDecl')走单独的类型面——
        //   · 参数/返回类型白名单(D4:仅 i64/f64/bool/str/Json),超出 → 既有 M3002;
        //   · 调用类型 = fn(...) -> Future[T](D3,与 async fn 同口径,mkFuture 复用);
        //   · 隐含 async 效果:D2 只写死 host 隐含;async 是 D3「调用类型是 Future[T]」的
        //     必然配套——Await 分支对 Call 操作数跳过自身 async 检查(见 Await 注),若宿主
        //     端口不带 async,就会出现"非 async 函数 await 宿主端口"的口子,与 v1.20 的
        //     async 效果承诺不一致(plan §17.2 示例也声明 with io, async, host)。
        const isHostPort = d.nt === 'HostFnDecl';
        const innerRet = isHostPort
          ? this.resolveHostPortRet(d, mod, tp)
          : (d.ret ? this.resolveTypeAst(d.ret, mod, tp) : T_UNIT);
        if (d.async) effects.add('async');
        if (isHostPort) effects.add('async'); // 见上
        entry.sig = {
          tparams: d.tparams,
          bounds: d.bounds ?? [],
          params: d.params.map(p => (isHostPort
            ? this.resolveHostPortParam(d, p, mod, tp)
            : { name: p.name, mut: !!p.mut, type: p.type ? this.resolveTypeAst(p.type, mod, tp) : T_UNIT, span: p.span })),
          ret: (d.async || isHostPort) ? mkFuture(innerRet) : innerRet,
          effects,
        };
        if (d.async || isHostPort) Object.defineProperty(entry.sig, 'asyncRet', { value: innerRet, configurable: true, writable: true });
        if (isHostPort) this.checkHostPortClauses(d);
        // v1.9.0(ADR-021):fs 授权模式集——非枚举挂载(checkedSig 先例):编译器 entryFnIdx
        // 序列化 entry.sig 整对象,可枚举新字段会让 AOT 产物 JSON 多出 "effectParams":{}
        //(Map 序列化为空对象,无信息量)→ 字节码等价门禁(v109)假失败。非枚举 = 属性访问
        // 照常、JSON.stringify 跳过,零字节破坏。
        Object.defineProperty(entry.sig, 'effectParams', { value: effectParams, configurable: true, writable: true });
        // v0.61(ADR-002 §3.1):extern 禁止裸 str 返回——C 世界返回值没有可信的,
        // 让漏标成为声明处错误(M3049)而非纪律问题;签名一律按 -> Untrusted[str] 处理,
        // 调用处照常接受(声明错误已报,程序不会编译通过)。
        if (entry.extern && entry.sig.ret?.k === 'str') {
          this.diags.push(err('M3049',
            `extern 函数 "${d.name}" 返回 str 必须声明为 Untrusted[str](C 世界返回值没有可信的)`,
            d.ret?.span ?? d.span));
          entry.sig.ret = mkUntrusted(T_STR);
        }
        // v0.82(ADR-008 清单 2):main 的参数来自 OS argv(调用方控制的外部输入)——
        // 声明为净 Vec[str] 是编译期错误(M3049,extern 裸 str 返回同款先例:让漏标成为
        // 声明处错误而非纪律问题)。唯一合法带参形态 = Vec[Untrusted[str]](元素级污点,
        // list_dir 先例);无参 main 不受影响(REPL/test 空参口径,运行时值交付不变——
        // 污点是编译期标签/运行时擦除)。不改写 sig:main 无 Ming 侧调用点,体内按声明
        // 类型(净)照常检查,错误恰一条落在形参声明处;此检查对任何顶层 fn main 生效
        // (uniform:带参 main 不存在合法净形态,与是否入口模块无关)。
        if (d.name === 'main' && entry.sig.params.length === 1) {
          const pt = resolveT(entry.sig.params[0].type, new Map());
          if (pt?.k === 'vec' && pt.el?.k === 'str') {
            this.diags.push(err('M3049',
              `main 的参数来自 OS argv(外部输入),必须声明为 Vec[Untrusted[str]](元素级污点;得到 Vec[str]——要产出净路径,先过 std.unstr.sanitize_cli_path)`,
              d.params[0].span ?? d.span));
          }
        }
        // v0.87(ADR-009 S2):顶层 fn 签名 Slice 禁面——形参/返回不可含 Slice(块内线性,
        // 视图只就地消费;extern 同面禁入,无 FFI 对应物)。
        this.checkSigNoSlice(entry.sig.params, entry.sig.ret, d.ret?.span ?? d.span);
      } else if (entry.kind === 'trait') {
        const d = entry.decl;
        const methodsSig = new Map();
        for (const m of d.methods) {
          const ps = [];
          for (let i = 1; i < m.params.length; i++) {
            if (!m.params[i].type) continue;
            ps.push({ name: m.params[i].name, type: this.resolveTypeAst(m.params[i].type, mod, new Map(), 'trait'), span: m.params[i].span });
          }
          const ret = m.ret ? this.resolveTypeAst(m.ret, mod, new Map(), 'trait') : T_UNIT;
          // v0.87(ADR-009 S2):trait 方法签名 Slice 禁面(impl 方法同面在 resolveImpls 校验)
          this.checkSigNoSlice(ps, ret, m.ret?.span ?? m.span);
          methodsSig.set(m.name, { name: m.name, params: ps, ret, selfMut: m.selfMut, span: m.span });
        }
        entry.methodsSig = methodsSig;
      } else if (entry.kind === 'struct' || entry.kind === 'enum') {
        const d = entry.decl;
        const tp = new Map(d.tparams.map(n => [n, { k: 'param', name: n }]));
        if (entry.kind === 'struct') {
          for (const f of d.fields) f.rtype = this.resolveTypeAst(f.type, mod, tp);
        } else {
          for (const v of d.variants) v.rtypes = v.types.map(t => this.resolveTypeAst(t, mod, tp));
        }
      } else if (entry.kind === 'const') {
        const d = entry.decl;
        // v0.75:常量表达式深度守卫网——bail 入账后 rtype 毒化 never(底类型与一切
        // unify,标注位不级联;使用点按 never 收敛);登记 depthBailed 后,声明序在前的
        // const 交叉引用(constExprType Ident 分支)不再二次下钻、也不二次报告。
        if (this.depthBailed.has(d)) {
          entry.rtype = T_NEVER;
        } else {
          try {
            entry.rtype = this.constExprType(d.init, mod, new Set([entry]));
          } catch (e) {
            if (e instanceof MingError) {
              this.diags.push(...e.diags);
              entry.rtype = T_NEVER;
              this.depthBailed.add(d);
            } else throw e;
          }
        }
        if (d.type) {
          const declared = this.resolveTypeAst(d.type, mod);
          if (!unify(entry.rtype, declared, new Map())) {
            const dc = err('M3002', `常量 "${d.name}" 标注类型是 ${typeStr(declared)},但表达式是 ${typeStr(entry.rtype)}`, d.span);
            // v0.76(M3002 族 fix 处方扩面):与 checkLet 同款处方——把常量标注改为表达式的
            // 实际类型;替换域同理以 init 起点为右界。污点/不可标注形态不给(见
            // annotationFixType 注释)。
            const fixT = typeContainsUntrusted(declared) ? null : annotationFixType(entry.rtype, null);
            const endSp = exprFirstSpan(d.init) || d.init?.span;
            if (fixT && d.type?.span?.line && endSp?.line) {
              dc.fix = {
                start: { line: d.type.span.line, col: d.type.span.col },
                end: { line: endSp.line, col: endSp.col },
                replacement: `${fixT} = `,
              };
            }
            this.diags.push(dc);
          }
        }
      }
    }
  }

  // 常量表达式:字面量、四则/逻辑运算、字符串拼接、集合/元组字面量、其他常量的引用。
  // 调用、方法、字段访问等一律不是常量(M3031)。
  // v0.75:独立递归面(不经 checkExpr),实测裸崩点 ~2200 → CONST_DEPTH_LIMIT 守卫。
  // 超限 bail(MingError 携带 M4005),由 resolveSigs 的 const 分支捕获入账并毒化 never。
  // try/finally 配对:bail 抛出路径计数必然递减,恢复路径零残留。
  constExprType(ast, mod, visiting) {
    if (this.constDepth >= CONST_DEPTH_LIMIT) {
      throw new MingError([err('M4005', `常量表达式嵌套过深(>${CONST_DEPTH_LIMIT} 层);提示:拆分嵌套结构或引入中间绑定`, ast.span)]);
    }
    this.constDepth++;
    try {
      return this.constExprTypeInner(ast, mod, visiting);
    } finally {
      this.constDepth--;
    }
  }

  constExprTypeInner(ast, mod, visiting) {
    switch (ast.nt) {
      case 'IntLit': return tint(ast.bits, ast.signed);
      case 'FloatLit': return tfloat(ast.bits);
      case 'BoolLit': return T_BOOL;
      case 'StrLit': {
        for (const p of ast.parts) {
          if (p.expr) this.constExprType(p.expr, mod, visiting);
        }
        return T_STR;
      }
      case 'Unary': {
        const t = this.constExprType(ast.expr, mod, visiting);
        const r = resolveT(t, new Map());
        if (ast.op === '!' && r?.k === 'bool') return T_BOOL;
        // v0.56(A2):const 初始化式与普通表达式同一规则——无符号整数不可取负。
        if (ast.op === '-' && r?.k === 'int' && !r.signed) {
          this.diags.push(err('M3008', `一元 "-" 不支持无符号整数 ${typeStr(r)}(无符号取负无意义;先 "as i64" 再取负)`, ast.span));
          return t;
        }
        if (ast.op === '-' && (r?.k === 'int' || r?.k === 'float')) return t;
        this.diags.push(err('M3031', '常量表达式:一元运算只支持 - (数字) 与 ! (bool)', ast.span));
        return null;
      }
      case 'Binary': {
        const lt = this.constExprType(ast.l, mod, visiting);
        const rt = this.constExprType(ast.r, mod, visiting);
        if (!lt || !rt) return null;
        const t = this.checkBinaryOp(ast.op, lt, rt, ast.span, new Map());
        return resolveT(t, new Map());
      }
      case 'VecLit': {
        let elT = null;
        for (const el of ast.elems) {
          const t = this.constExprType(el, mod, visiting);
          if (!t) return null;
          if (!elT) elT = t;
          else if (!unify(t, elT, new Map())) {
            this.diags.push(err('M3031', '常量数组的元素类型不一致', el.span));
          }
        }
        return mkVec(elT ?? tvar());
      }
      case 'MapLit': {
        let kt = null, vt = null;
        for (const en of ast.entries) {
          const k = this.constExprType(en.k, mod, visiting);
          const v = this.constExprType(en.v, mod, visiting);
          if (!k || !v) return null;
          if (!kt) kt = k;
          if (!vt) vt = v;
        }
        return mkMap(kt ?? tvar(), vt ?? tvar());
      }
      case 'TupleLit': {
        const ts = [];
        for (const el of ast.elems) {
          const t = this.constExprType(el, mod, visiting);
          if (!t) return null;
          ts.push(t);
        }
        return mkTuple(ts);
      }
      case 'Ident': {
        const entry = mod.items.get(ast.name);
        if (entry?.kind !== 'const') {
          this.diags.push(err('M3031', `常量表达式只能引用其他常量,不是 "${ast.name}"`, ast.span));
          return null;
        }
        if (visiting.has(entry)) {
          this.diags.push(err('M3031', `常量 "${ast.name}" 存在循环定义`, ast.span));
          return null;
        }
        if (!entry.rtype) entry.rtype = this.constExprType(entry.decl.init, mod, new Set([...visiting, entry]));
        return entry.rtype;
      }
      case 'As': {
        const t = this.constExprType(ast.expr, mod, visiting);
        const target = this.resolveTypeAst(ast.type, mod);
        const r = resolveT(t, new Map()), tr = resolveT(target, new Map());
        const numOk = (x) => x?.k === 'int' || x?.k === 'float';
        if (!numOk(r) || !numOk(tr)) {
          this.diags.push(err('M3019', `常量表达式中的 as 只支持数值类型`, ast.span));
          return null;
        }
        return target;
      }
      default:
        this.diags.push(err('M3031', '这里只能是常量表达式(字面量、运算、其他常量);不接受函数调用', ast.span));
        return null;
    }
  }

  checkBodies(mod) {
    // v0.55(任务 1 + 2):摘要表与调用点线性上下文都在函数体检查之前建立一次。
    //   - 摘要表:按模块;在 M3042 遍之前(阶段 2 将有调用后置条件假设消费它);
    //   - 调用点上下文:checkRequiresAtCallSite 的线性实参扩展需要"当前函数的参数/局部
    //     线性形式",而它在 checkFnBody 内被调用 → 必须先于 checkFnBody 建立。
    // 两者都只读 AST(不依赖类型检查结果),失败一律静默(不产诊断、不改既有行为)。
    this.buildSummaries(mod);
    // v0.75:buildCallSiteLinear 只读下钻表达式树(descend/walk 递归,帧轻但深度同量级),
    // 且在深度守卫运行之前(本遍先于 checkFnBody)——此处裸崩以静默放弃兜底(遍历器设计
    // 合同即"失败一律静默,不产诊断、不改既有行为");程序若真有深链,随后 checkFnBody
    // 的守卫会报 M4005,不影响诊断结论。
    for (const [, entry] of mod.items) {
      if (entry.kind === 'fn' && !entry.poisoned) {
        try { this.buildCallSiteLinear(entry); } catch (e) { if (!(e instanceof RangeError)) throw e; }
      }
    }
    for (const entry of this.methodEntries) {
      if (entry.mod === mod) {
        try { this.buildCallSiteLinear(entry); } catch (e) { if (!(e instanceof RangeError)) throw e; }
      }
    }
    for (const [, entry] of mod.items) {
      if (entry.kind === 'fn' && entry.decl.body) {
        if (entry.poisoned) continue; // v0.46:解析恢复产物(真实错误已在解析期报告)
        // v0.75:函数体级深度守卫网——curBailOwner 供语句网(checkBlock/checkLet)登记
        // depthBailed;块尾/契约表达式的 bail 由 absorbDepthBail 入账并毒化条目。
        this.curBailOwner = entry.decl;
        try {
          this.checkFnBody(entry, mod);
        } catch (e) {
          this.absorbDepthBail(e, entry);
        } finally {
          this.curBailOwner = null;
        }
      }
      if (entry.kind === 'test') {
        this.curBailOwner = entry.decl;
        try {
          this.checkTest(entry, mod);
        } catch (e) {
          this.absorbDepthBail(e, entry);
        } finally {
          this.curBailOwner = null;
        }
      }
    }
    // impl 方法体(在 resolveImpls 中注册到 methodEntries)
    for (const entry of this.methodEntries) {
      if (entry.mod === mod) {
        this.curBailOwner = entry.decl;
        try {
          this.checkFnBody(entry, mod);
        } catch (e) {
          this.absorbDepthBail(e, entry);
        } finally {
          this.curBailOwner = null;
        }
      }
    }
    // v0.44:测试字面量过拟合检查(实现分支条件中出现测试断言的字面量)
    this.checkTestLiteralOverfit(mod);
    // v0.48(M3042):ensures 直线体符号执行(QF_LIA 第一片);v0.55 阶段 2 传入模块摘要表
    // v0.75:depthBailed 条目跳过——守卫已报根因,深子树仍在,静态遍历会二次裸崩。
    for (const [, entry] of mod.items) {
      if (entry.kind === 'fn' && !entry.poisoned && !this.depthBailed.has(entry.decl)) this.checkEnsuresStatically(entry, mod);
    }
    // v0.52 阶段 2(M3045/W3105,QF_LIA 第二片):requires 线性边界的 Vec 索引越界静态证明
    for (const [, entry] of mod.items) {
      if (entry.kind === 'fn' && !entry.poisoned && !this.depthBailed.has(entry.decl)) this.checkIndexBoundsStatically(entry, mod);
    }
  }

  // v0.44(Jenny E0905 的 Ming 版):收集本模块 test 块中的非常量字面量,
  // 扫描非测试函数 if/while 条件中的等值比较 → W3104 告警(不阻断)。
  checkTestLiteralOverfit(mod) {
    // 1) 测试字面量集合(key: 'i:42' / 's:abc';排除通用值)
    const lits = new Map();
    const collect = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { for (const x of node) collect(x); return; }
      if (node.nt === 'IntLit' && typeof node.v === 'bigint') {
        if (node.v !== 0n && node.v !== 1n && node.v !== -1n && node.v !== 2n) {
          lits.set('i:' + node.v, { kind: 'int', v: node.v });
        }
      } else if (node.nt === 'StrLit' && node.parts?.length === 1 && 'lit' in node.parts[0]) {
        if (node.parts[0].lit !== '') lits.set('s:' + node.parts[0].lit, { kind: 'str', v: node.parts[0].lit });
      }
      for (const k of Object.keys(node)) {
        if (k === 'span' || k === 'docs') continue;
        const v = node[k];
        if (v && typeof v === 'object') collect(v);
      }
    };
    for (const [, entry] of mod.items) {
      // v0.75:深度守卫已报告的 test 块跳过(泛 Object.keys 递归对深子树会二次裸崩)。
      if (entry.kind === 'test' && !this.depthBailed.has(entry.decl)) collect(entry.decl.body);
    }
    if (lits.size === 0) return;
    // 2) 实现体:if/while 条件内的比较,一侧是变量、另一侧是测试字面量 → 告警
    const hit = (op, side, other, span) => {
      if (!['==', '!=', '<', '<=', '>', '>='].includes(op)) return;
      if (other?.nt !== 'Ident') return;
      if (side?.nt === 'IntLit' && typeof side.v === 'bigint') {
        const k = 'i:' + side.v;
        if (lits.has(k)) this.diags.push(warn('W3104', `测试字面量 ${side.v} 出现在实现分支条件中(可能针对测试硬编码;若为业务常量,提为命名常量)`, span ?? side.span, '把该值提为命名常量,或让测试使用生成的数据。'));
      } else if (side?.nt === 'StrLit' && side.parts?.length === 1 && 'lit' in side.parts[0]) {
        const k = 's:' + side.parts[0].lit;
        if (lits.has(k)) this.diags.push(warn('W3104', `测试字面量 "${side.parts[0].lit}" 出现在实现分支条件中(可能针对测试硬编码;若为业务常量,提为命名常量)`, span ?? side.span, '把该值提为命名常量,或让测试使用生成的数据。'));
      }
    };
    const walkCond = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { for (const x of node) walkCond(x); return; }
      if (node.nt === 'Binary') {
        hit(node.op, node.l, node.r, node.span);
        hit(node.op, node.r, node.l, node.span);
      }
      for (const k of Object.keys(node)) {
        if (k === 'span' || k === 'docs' || k === 'lit') continue;
        const v = node[k];
        if (v && typeof v === 'object') walkCond(v);
      }
    };
    const walkBody = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { for (const x of node) walkBody(x); return; }
      if (node.nt === 'If' || node.nt === 'While') {
        walkCond(node.cond);
        if (node.then) walkBody(node.then);
        if (node.els) walkBody(node.els);
        if (node.body) walkBody(node.body);
        return;
      }
      if (node.nt === 'Lambda' || node.nt === 'FnStmt') return;
      for (const k of Object.keys(node)) {
        if (k === 'span' || k === 'docs' || k === 'lit') continue;
        const v = node[k];
        if (v && typeof v === 'object') walkBody(v);
      }
    };
    for (const [, entry] of mod.items) {
      // v0.75:深度守卫已报告的函数跳过(泛 Object.keys 递归对深子树会二次裸崩)。
      if (entry.kind === 'fn' && entry.decl.body && !this.depthBailed.has(entry.decl)) walkBody(entry.decl.body);
    }
    for (const entry of this.methodEntries) {
      if (entry.mod === mod && entry.decl.body && !this.depthBailed.has(entry.decl)) walkBody(entry.decl.body);
    }
  }

  // ---------- trait 实现 ----------
  resolveImpls(mod) {
    for (const item of mod.impls ?? []) {
      // trait 查找:prelude 或同模块
      let traitDef = null;
      if (TRAIT_PRELUDE[item.trait]) {
        traitDef = TRAIT_PRELUDE[item.trait];
      } else {
        const entry = mod.items.get(item.trait);
        if (entry?.kind === 'trait') traitDef = { name: entry.decl.name, methods: entry.methodsSig };
      }
      if (!traitDef) {
        this.diags.push(err('M3001', '未知 trait "' + item.trait + '"(prelude 提供 Eq / ToStr / Compare)', item.span));
        continue;
      }
      // 目标类型:同模块 struct/enum(泛型目标自 v0.5 支持)
      const tEntry = mod.items.get(item.typeName);
      if (!tEntry || (tEntry.kind !== 'struct' && tEntry.kind !== 'enum')) {
        this.diags.push(err('M3001', 'impl 的目标必须是本模块的 struct/enum,不是 "' + item.typeName + '"', item.span));
        continue;
      }
      const def = tEntry.decl;
      // impl 的类型参数与目标类型参数模式
      // 目标类型参数里出现的自由名必须被 impl 类型参数覆盖(M3032),否则是未约束参数
      const freeNames = this.collectFreeTypeNames(item.typeArgs);
      const unconstrained = freeNames.filter(n => !item.tparams.includes(n) && !PRIM_TYPES[n] && !['Vec', 'Map', 'Option', 'Result', 'Range'].includes(n) && !(mod.items.get(n)?.kind === 'struct' || mod.items.get(n)?.kind === 'enum'));
      if (unconstrained.length) {
        this.diags.push(err('M3032', '目标类型参数中的 "' + unconstrained.join(', ') + '" 未被 impl 的类型参数覆盖:在 impl[...] 声明它(带 bound),或用具体类型', item.span));
        continue;
      }
      const tpMap = new Map(item.tparams.map(n => [n, { k: 'param', name: n }]));
      const targPattern = item.typeArgs.map(t => this.resolveTypeAst(t, mod, tpMap, undefined));
      if (item.typeArgs.length !== def.tparams.length) {
        this.diags.push(err('M3005', `impl 目标 ${def.name} 需要 ${def.tparams.length} 个类型参数,得到 ${item.typeArgs.length}`, item.span));
        continue;
      }
      if (item.tparams.length && !item.typeArgs.some(t => t.nt === 'TName' && item.tparams.includes(t.name))) {
        this.diags.push(err('M3032', `impl 声明了类型参数 [${item.tparams.join(', ')}],但目标类型参数中未使用`, item.span));
        continue;
      }
      const selfT = { k: tEntry.kind, name: def.name, def, mod, targs: targPattern };
      const implBounds = item.bounds ?? [];

      const implsForDef = this.methodImpls.get(def) ?? new Map();
      const traitsForDef = this.implTraits.get(def) ?? new Set();
      const seen = new Set();

      for (const m of item.methods) {
        if (seen.has(m.name)) {
          this.diags.push(err('M3009', 'impl 中重复的方法 "' + m.name + '"', m.span));
          continue;
        }
        seen.add(m.name);
        const spec = traitDef.methods.get(m.name);
        if (!spec) {
          this.diags.push(err('M3032', 'trait ' + traitDef.name + ' 没有方法 "' + m.name + '"(需要:' + [...traitDef.methods.keys()].join(', ') + ')', m.span));
          continue;
        }
        // 效果
        // v1.9.0(ADR-021):fs 授权模式集与模块 fn 同口径(并集、声明序去重、裸 dominates)
        // v1.11.0(ADR-022):net/exec 域同口径(regNetExecParams;键 = 效果名)
        const effects = new Set();
        const effectParams = new Map();
        for (const e of m.effects ?? []) {
          if (!KNOWN_EFFECTS.has(e.name)) {
            this.diags.push(err('M3030', '未知的效果 "' + e.name + '"', e.span));
            continue;
          }
          effects.add(e.name);
          if (e.param != null && e.name === 'fs' && !fsParamGrammarIllegal(e.param)) {
            const arr = effectParams.get('fs') ?? [];
            if (!arr.includes(e.param)) arr.push(e.param);
            effectParams.set('fs', arr);
          }
          if (e.name === 'net' || e.name === 'exec') regNetExecParams(effectParams, e);
        }
        // v1.12.0 联调批(审查 M1 修复):impl 方法与模块 fn 同口径——纯 scheme-only 登记
        // 空 host 集 [](详见 resolveSigs 同款注释)。
        if (effectParams.has('net-scheme') && !effectParams.has('net')) effectParams.set('net', []);
        const sig = {
          tparams: item.tparams.slice(),
          bounds: implBounds.slice(),
          params: m.params.map((p) => p.self
            ? { name: 'self', mut: !!p.mut, type: selfT, span: p.span, self: true }
            : { name: p.name, mut: false, type: this.resolveTypeAst(p.type, mod, tpMap, selfT), span: p.span }),
          ret: m.ret ? this.resolveTypeAst(m.ret, mod, tpMap, selfT) : T_UNIT,
          effects,
        };
        // v1.9.0(ADR-021):同模块 fn 口径——非枚举挂载(序列化零字节;见 resolveSigs 注)
        Object.defineProperty(sig, 'effectParams', { value: effectParams, configurable: true, writable: true });
        // v0.87(ADR-009 S2):impl 方法签名 Slice 禁面(与 trait 声明/模块函数同口径)
        this.checkSigNoSlice(sig.params.filter(p => !p.self), sig.ret, m.ret?.span ?? m.span);
        // 与 trait 声明匹配
        const nonSelf = sig.params.filter(p => !p.self);
        if (nonSelf.length !== spec.params.length) {
          this.diags.push(err('M3005', '方法 ' + m.name + ' 需要 ' + spec.params.length + ' 个参数(不含 self),得到 ' + nonSelf.length, m.span));
          continue;
        }
        const binds = new Map();
        let ok = true;
        nonSelf.forEach((p, i) => {
          const want = resolveT(spec.params[i].type, new Map())?.k === 'selftype' ? selfT : spec.params[i].type;
          if (!unify(p.type, want, binds)) {
            this.diags.push(err('M3002', '方法 ' + m.name + ' 参数 #' + (i + 1) + ' 类型与 trait 声明不符:期望 ' + typeStr(want) + ',实际 ' + typeStr(p.type), p.span));
            ok = false;
          }
        });
        const wantRet = resolveT(spec.ret, new Map())?.k === 'selftype' ? selfT : spec.ret;
        if (!unify(sig.ret, wantRet, binds)) {
          this.diags.push(err('M3002', '方法 ' + m.name + ' 返回类型与 trait 声明不符:期望 ' + typeStr(wantRet) + ',实际 ' + typeStr(sig.ret), m.span));
          ok = false;
        }
        if (sig.params[0].mut !== spec.selfMut) {
          this.diags.push(err('M3032', '方法 ' + m.name + ' 的 self 可变性与 trait 声明不符:trait 要求 ' + (spec.selfMut ? 'mut self' : 'self'), m.span));
          ok = false;
        }
        if (!ok) continue;
        const pseudoEntry = { kind: 'fn', decl: m, pub: false, sig, mod, methodName: m.name, traitName: traitDef.name, implTypeName: item.typeName };
        implsForDef.set(m.name, pseudoEntry);
        this.methodEntries.push(pseudoEntry);
      }
      // 完整性:当前 trait 的每个方法都要实现(跨 impl 的方法已在注册时按 spec 校验)
      for (const [name] of traitDef.methods) {
        if (!seen.has(name)) {
          this.diags.push(err('M3032', 'impl ' + traitDef.name + ' for ' + def.name + ' 缺少方法 "' + name + '"', item.span));
        }
      }
      this.methodImpls.set(def, implsForDef);
      traitsForDef.add(traitDef.name);
      this.implTraits.set(def, traitsForDef);
      const infoForDef = this.implInfo.get(def) ?? new Map();
      infoForDef.set(traitDef.name, { tparams: item.tparams.slice(), bounds: implBounds.slice() });
      this.implInfo.set(def, infoForDef);
    }
  }

  // v0.77(ADR-007 清单 7):spawn/spawn_all 任务返回的可跨线类型白名单——既有
  // int/float/bool/str/Json/Vec/Map/unit 之外,扩入污载体 Untrusted[载体](第三载体纪律:
  // 载体 = str/Json/Vec[u8],与 resolveTypeAst 白名单一致)。运行时擦除:子任务返回值
  // 就是载体值,vToWire/wireToV 按值序列化零改动;"sync.spawn 同口径"的实现位。
  wireableRetType(ret) {
    const r = resolveT(ret, new Map());
    if (!r) return false;
    if (r.k === 'int' || r.k === 'float' || r.k === 'bool' || r.k === 'str' || r.k === 'json' ||
        r.k === 'vec' || r.k === 'map' || r.k === 'unit') return true;
    if (r.k === 'untrusted') {
      const c = resolveT(r.el, new Map());
      return c?.k === 'str' || c?.k === 'json' ||
        (c?.k === 'vec' && c.el?.k === 'int' && c.el.bits === 8 && c.el.signed === false);
    }
    return false;
  }

  // Join[T] 是线性资源:不能存入集合/元组/struct 字段/enum 载荷/Option/Result(v0.15)
  // (深拷贝语义下,存入集合会产生指向同一子任务的别名句柄,重复 join 语义混乱)
  checkJoinNotStored(t, binds, span, what) {
    const r = resolveT(t, binds);
    if (!r) return;
    if (r.k === 'join') {
      this.diags.push(err('M3034', `Join 句柄不能${what}(句柄是线性资源:克隆出多个别名会指向同一子任务)`, span,
        'join 要尽早;句柄只保存在单个 let 绑定中并直接传给 join。'));
      return;
    }
    switch (r.k) {
      case 'vec': this.checkJoinNotStored(r.el, binds, span, what === '' ? '作为 Vec 元素' : what); return;
      case 'map':
        this.checkJoinNotStored(r.vt, binds, span, '作为 Map 值');
        return;
      case 'tuple': r.ts.forEach(x => this.checkJoinNotStored(x, binds, span, '作为元组成分')); return;
      case 'opt': this.checkJoinNotStored(r.el, binds, span, '作为 Option 载荷'); return;
      case 'res':
        this.checkJoinNotStored(r.ok, binds, span, '作为 Ok 载荷');
        this.checkJoinNotStored(r.err, binds, span, '作为 Err 载荷');
        return;
      case 'struct':
        for (const f of r.def.fields) {
          const ft = substTypes(f.rtype, r.def.tparams, new Map(r.def.tparams.map((n, i) => [n, r.targs[i]])));
          this.checkJoinNotStored(ft, binds, span, `作为字段 ${f.name} 的类型`);
        }
        return;
      case 'enum':
        for (const v of r.def.variants) {
          for (const vt of v.rtypes) {
            const st = substTypes(vt, r.def.tparams, new Map(r.def.tparams.map((n, i) => [n, r.targs[i]])));
            this.checkJoinNotStored(st, binds, span, `作为变体 ${v.name} 的载荷`);
          }
        }
        return;
      default: return;
    }
  }


  // 泛型 bound 检查:类型必须实现 trait(泛型 impl 递归校验其自身 bound)
  boundSatisfied(targ, traitName, ctx, span) {    const r = resolveT(targ, new Map());
    if (!r) return;
    if (r.k === 'param') {
      if (ctx.genericBounds?.get(r.name) === traitName) return;
      this.diags.push(err('M3032', '泛型参数 ' + r.name + ' 未声明实现 ' + traitName + ':在调用方为它添加 bound,例如 [' + r.name + ': ' + traitName + ']', span));
      return;
    }
    if (r.k === 'int' || r.k === 'float' || r.k === 'bool' || r.k === 'str') {
      if (traitName === 'Eq' && BUILTIN_EQ_TYPES.has(r.k)) return;
      if (traitName === 'ToStr' && BUILTIN_TOSTR_TYPES.has(r.k)) return;
      if (traitName === 'Compare' && BUILTIN_CMP_TYPES.has(r.k)) return;
    }
    // 结构化内置:Vec[T] / (T, U) 的 Eq 随元素递归
    if (r.k === 'vec' && traitName === 'Eq') { this.boundSatisfied(r.el, traitName, ctx, span); return; }
    if (r.k === 'tuple' && traitName === 'Eq') { r.ts.forEach(t => this.boundSatisfied(t, traitName, ctx, span)); return; }
    if (r.k === 'struct' || r.k === 'enum') {
      const info = this.implInfo.get(r.def)?.get(traitName);
      if (info) {
        // 泛型 impl:递归校验其自身 bound(例如 impl[T: Eq] Eq for Pair[T, U] → 校验 r.targs[0]: Eq)
        for (const b of info.bounds) {
          const idx = info.tparams.indexOf(b.name);
          if (idx >= 0 && r.targs?.[idx]) this.boundSatisfied(r.targs[idx], b.trait, ctx, span);
        }
        return;
      }
    }
    this.diags.push(err('M3032', typeStr(r) + ' 没有实现 trait ' + traitName + ':写 impl ' + traitName + ' for ' + typeStr(r) + ' { ... }', span));
  }

  // 收集类型 AST 中引用的自由类型名(单段 TName)
  collectFreeTypeNames(t) {
    const out = new Set();
    const walk = (x) => {
      if (!x || typeof x !== 'object') return;
      if (x.nt === 'TName' && !x.name.includes('.')) out.add(x.name);
      for (const k of Object.keys(x)) {
        if (k === 'span') continue;
        const v = x[k];
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object') walk(v);
      }
    };
    (Array.isArray(t) ? t : [t]).forEach(walk);
    return [...out];
  }

  traitMethodsOf(traitName, mod) {
    if (TRAIT_PRELUDE[traitName]) return TRAIT_PRELUDE[traitName].methods;
    const entry = mod?.items.get(traitName);
    if (entry?.kind === 'trait') return entry.methodsSig;
    return null;
  }

  checkFnBody(entry, mod) {
    const d = entry.decl;
    if (d.nt === 'ExternFnDecl') return; // v0.42:外部函数,体为合成桩,不做类型检查
    // v1.21(plan §17.2,ADR-030):宿主端口声明同口径——体是合成 panic 桩(W2-A 的
    // OP.AWAIT 在调用点兑现,桩不可达),不做体检查;参数/返回类型面已在 resolveSigs 的
    // 白名单段(D4)与契约段(D5)判定。
    if (d.nt === 'HostFnDecl') return;
    const scope = new Scope(null, mod);
    for (const p of entry.sig.params) {
      scope.bind(p.name, p.type, p.mut, p.span, true);
    }
    // v1.20.0(plan §16.3,D1):async fn 的**体**返回类型是 U(Future[U] 只是调用类型);
    // inAsync 决定 M3058[async-sync-mix]/M3059[async-blocking-net] 的发射面。
    const bodyRet = entry.sig.asyncRet ?? entry.sig.ret;
    const ctx = {
      mod, scope, fnRet: bodyRet, inLoop: false,
      inAsync: !!d.async,
      fnName: d.name, warnings: this.diags,
      implTypeName: entry.implTypeName ?? null, // v0.46:invariant 字段封装需要知道所在 impl 的目标类型
      fnDecl: d, // v0.44:效果修复处方需要函数体起点(函数签名尾部)
      genericNames: new Set(entry.sig.tparams),
      effects: entry.sig.effects,
      effectParams: entry.sig.effectParams, // v1.9.0(ADR-021):本 fn 的 fs 授权模式集(缺省/裸 = 无界)
      genericBounds: new Map((entry.sig.bounds ?? []).map(b => [b.name, b.trait])),
      fnId: ++this.fnSeq, // v0.80:M3004 mut 插入处方的同函数判定
    };
    // 契约检查(v0.45):纯表达式 + bool;ensures 中 result 绑定返回值
    if (d.requires) {
      const pureCtx = { ...ctx, scope, effects: new Set(), fnDecl: d, contractMode: true };
      const t = this.checkExpr(d.requires.expr, pureCtx, T_BOOL);
      const r = t ? resolveT(t, new Map()) : null;
      if (r && r.k !== 'bool') this.diags.push(err('M3014', `requires 条件必须是 bool,实际是 ${typeStr(r)}`, d.requires.expr.span));
    }
    if (d.ensures) {
      const resScope = new Scope(scope, mod);
      resScope.bind('result', bodyRet, false, d.ensures.expr.span, true);
      const pureCtx = { ...ctx, scope: resScope, effects: new Set(), fnDecl: d, contractMode: true };
      const t = this.checkExpr(d.ensures.expr, pureCtx, T_BOOL);
      const r = t ? resolveT(t, new Map()) : null;
      if (r && r.k !== 'bool') this.diags.push(err('M3014', `ensures 条件必须是 bool,实际是 ${typeStr(r)}`, d.ensures.expr.span));
    }
    // REPL 求值包装(按名字识别):块值即返回值(类型随块推断),不设期望
    const replMode = d.name.startsWith('__repl_');
    const bt = this.checkBlock(d.body, ctx, replMode ? null : (bodyRet.k === 'unit' ? null : bodyRet));
    if (replMode) {
      entry.sig.ret = bt === null ? T_UNIT : bt; // 块值类型作为包装返回类型
      return;
    }
    const ret = bodyRet;
    const binds = new Map();
    if (bt === null) return; // 体内已有诊断
    if (ret.k === 'unit') {
      if (!unify(bt, T_UNIT, binds) && bt.k !== 'never') {
        this.diags.push(err('M3002', `函数 "${d.name}" 没有返回类型,但块产生了 ${typeStr(bt, binds)} 值`, d.body.span,
          '删除块尾表达式,或给函数添加 "-> ' + typeStr(bt, binds) + '"。'));
      }
    } else {
      if (bt.k === 'unit') {
        this.diags.push(err('M3017', `函数 "${d.name}" 标注返回 ${typeStr(ret)},但有的执行路径不会产生返回值`, d.body.span,
          '补上 return 语句或块尾表达式;检查 if/match 的每个分支是否都返回。'));
      } else if (!this.untrustedMismatchDiag(bt, ret, d.body.span, `函数 "${d.name}" 块尾返回类型不匹配`)
        && !unify(bt, ret, binds) && bt.k !== 'never') {
        this.diags.push(err('M3002', `函数 "${d.name}" 返回类型是 ${typeStr(ret)},但块产生 ${typeStr(bt, binds)}`, d.body.span));
      }
    }
    scope.reportUnused(this.diags);
  }

  // v0.59(#44):本地函数签名构建(原 M3047 分支的登记逻辑抽出,供 checkBlock 预登记复用)
  buildLocalFnSig(d, ctx) {
    const tp = new Map(d.tparams.map(n => [n, { k: 'param', name: n }]));
    // v1.9.0(ADR-021):fs 授权模式集与模块 fn 同口径(并集、声明序去重、裸 dominates)
    // v1.11.0(ADR-022):net/exec 域同口径(regNetExecParams;键 = 效果名)
    const effects = new Set();
    const effectParams = new Map();
    for (const e of d.effects ?? []) {
      if (KNOWN_EFFECTS.has(e.name)) effects.add(e.name);
      else this.diags.push(err('M3030', `未知的效果 "${e.name}"(可用:${[...KNOWN_EFFECTS].join(', ')})`, e.span));
      if (e.param != null && e.name === 'fs' && !fsParamGrammarIllegal(e.param)) {
        const arr = effectParams.get('fs') ?? [];
        if (!arr.includes(e.param)) arr.push(e.param);
        effectParams.set('fs', arr);
      }
      if (e.name === 'net' || e.name === 'exec') regNetExecParams(effectParams, e);
    }
    // v1.20.0(plan §16.3):本地 async fn 与模块级同口径——调用类型 fn(...) -> Future[U],
    // 隐式 async 效果,innerRet 非枚举挂载(体检查用)。执行面归 W2-A。
    const innerRet = d.ret ? this.resolveTypeAst(d.ret, ctx.mod, tp) : T_UNIT;
    if (d.async) effects.add('async');
    const sig = {
      tparams: d.tparams,
      params: d.params.map(p => ({ name: p.name, mut: !!p.mut, type: this.resolveTypeAst(p.type, ctx.mod, tp), span: p.span })),
      ret: d.async ? mkFuture(innerRet) : innerRet,
      effects,
      declSpan: d.span ?? null, // v0.59 P2 审查 MINOR#1:重复定义诊断指向首次声明
    };
    if (d.async) Object.defineProperty(sig, 'asyncRet', { value: innerRet, configurable: true, writable: true });
    // v1.9.0(ADR-021):同模块 fn 口径——非枚举挂载(序列化零字节;见 resolveSigs 注)
    Object.defineProperty(sig, 'effectParams', { value: effectParams, configurable: true, writable: true });
    // v0.87(ADR-009 S2):本地函数签名 Slice 禁面(与模块函数同口径)
    this.checkSigNoSlice(sig.params, sig.ret, d.ret?.span ?? d.span);
    return sig;
  }

  // v0.59(#44):本地函数体检查(镜像 checkFnBody)。与模块函数的差异:
  //   * 体作用域不接外层函数作用域(Scope(null, mod) 为底)——不捕获外层局部变量,
  //     与 tree callLocalFn 帧(parent:null)和 VM 独立子函数帧一致;
  //   * parent 是只含同块兄弟本地 fn 签名的 sibScope(无变量)——递归/互递归可见。
  checkLocalFnBody(d, mod, sig, sibs) {
    const sibScope = new Scope(null, mod);
    for (const [n, s2] of sibs) sibScope.registerLocalFn(n, s2);
    const scope = new Scope(sibScope, mod);
    for (const p of sig.params) {
      scope.bind(p.name, p.type, p.mut, p.span, true);
    }
    // v1.20.0:本地 async fn——体返回类型 U(与模块级同口径),inAsync 开启 M3058/M3059。
    const bodyRet = sig.asyncRet ?? sig.ret;
    const ctx = {
      mod, scope, fnRet: bodyRet, inLoop: false,
      inAsync: !!d.async,
      fnName: d.name, warnings: this.diags,
      implTypeName: null,
      fnDecl: d,
      genericNames: new Set(d.tparams),
      effects: sig.effects,
      effectParams: sig.effectParams, // v1.9.0(ADR-021):同 checkFnBody 口径
      genericBounds: new Map(),
      fnId: ++this.fnSeq, // v0.80:M3004 mut 插入处方的同函数判定(本地函数本就不捕获外层)
    };
    // 契约检查(v0.45 口径):纯表达式 + bool;ensures 中 result 绑定返回值
    if (d.requires) {
      const pureCtx = { ...ctx, scope, effects: new Set(), fnDecl: d, contractMode: true };
      const t = this.checkExpr(d.requires.expr, pureCtx, T_BOOL);
      const r = t ? resolveT(t, new Map()) : null;
      if (r && r.k !== 'bool') this.diags.push(err('M3014', `requires 条件必须是 bool,实际是 ${typeStr(r)}`, d.requires.expr.span));
    }
    if (d.ensures) {
      const resScope = new Scope(scope, mod);
      resScope.bind('result', bodyRet, false, d.ensures.expr.span, true);
      const pureCtx = { ...ctx, scope: resScope, effects: new Set(), fnDecl: d, contractMode: true };
      const t = this.checkExpr(d.ensures.expr, pureCtx, T_BOOL);
      const r = t ? resolveT(t, new Map()) : null;
      if (r && r.k !== 'bool') this.diags.push(err('M3014', `ensures 条件必须是 bool,实际是 ${typeStr(r)}`, d.ensures.expr.span));
    }
    const bt = this.checkBlock(d.body, ctx, bodyRet.k === 'unit' ? null : bodyRet);
    const binds = new Map();
    if (bt === null) { scope.reportUnused(this.diags); return; } // 体内已有诊断
    if (bodyRet.k === 'unit') {
      if (!unify(bt, T_UNIT, binds) && bt.k !== 'never') {
        this.diags.push(err('M3002', `函数 "${d.name}" 没有返回类型,但块产生了 ${typeStr(bt, binds)} 值`, d.body.span,
          '删除块尾表达式,或给函数添加 "-> ' + typeStr(bt, binds) + '"。'));
      }
    } else {
      if (bt.k === 'unit') {
        this.diags.push(err('M3017', `函数 "${d.name}" 标注返回 ${typeStr(bodyRet)},但有的执行路径不会产生返回值`, d.body.span,
          '补上 return 语句或块尾表达式;检查 if/match 的每个分支是否都返回。'));
      } else if (!this.untrustedMismatchDiag(bt, bodyRet, d.body.span, `函数 "${d.name}" 块尾返回类型不匹配`)
        && !unify(bt, bodyRet, binds) && bt.k !== 'never') {
        this.diags.push(err('M3002', `函数 "${d.name}" 返回类型是 ${typeStr(bodyRet)},但块产生 ${typeStr(bt, binds)}`, d.body.span));
      }
    }
    scope.reportUnused(this.diags);
  }

  checkTest(entry, mod) {
    const scope = new Scope(null, mod);
    // 测试块允许全部效果(它们是验证脚手架;print 输出会被捕获)
    const ctx = { mod, scope, fnRet: T_UNIT, inLoop: false, fnName: 'test ' + entry.decl.name, warnings: this.diags, genericNames: new Set(), effects: new Set(KNOWN_EFFECTS), fnId: ++this.fnSeq };
    this.checkBlock(entry.decl.body, ctx, null);
    scope.reportUnused(this.diags);
  }

  // v0.54:unsafe {} 门禁——块只能出现在声明 with unsafe 的函数内;块内才允许指针读写/传递
  // v0.54 审查 B4:只要在函数体内消费 unsafe 上下文,该消费就记入当前闭包的效果集
  // (effectSink)。否则 unsafe 块里定义的闭包类型为 "() -> T"(纯),可被纯函数参数接收,
  // 把指针操作洗成无效果调用——违反效果逐层传播合同。
  requireUnsafeContext(ctx, span, what) {
    if (ctx.effectSink) ctx.effectSink.add('unsafe');
    if (ctx.inUnsafe) return true;
    this.diags.push(err('M3046',
      `${what} 必须在 unsafe {} 块内(所在函数需声明 "with unsafe")`,
      span, CODE_HINTS.M3046));
    return false;
  }

  // v0.54:Ptr 实参传递门禁——任何函数(除 extern)收到含 Ptr 的实参都必须在 unsafe 块内。
  // allowPtr=true 用于 extern(签名可接受 Ptr)与 std.mem(已由 mem 专项检查覆盖,避免重复诊断)。
  // v0.54 审查 B3:判定改为递归类型谓词(容器/元组/结构/枚举载荷都算"Ptr 逃逸"),
  // 不再只看实参类型本身 k==='ptr'——否则 Vec[Ptr[mut u8]]/Option[Ptr]/含 Ptr 的结构体
  // 可以把指针偷运出 unsafe 块。泛型形参(param/var)在调用点用**实参类型**判定;
  // 泛型体内类型被擦除时无从静态判定,跳过(见 GUIDE §14.1)。
  checkPtrArgs(args, argTs, ctx, calleeDesc, allowPtr = false) {
    if (allowPtr || ctx.inUnsafe) return;
    for (let i = 0; i < args.length; i++) {
      const t = resolveT(argTs[i], new Map());
      if (!typeContainsPtr(t)) continue;
      const key = spanKey(args[i]?.span);
      if (key && this.ptrPayloadSpans.has(key)) continue; // 构造点已报,不重复
      this.diags.push(err('M3046',
        `把 ${typeStr(t)} 实参传给${calleeDesc} 必须在 unsafe {} 块内(所在函数需声明 "with unsafe")`,
        args[i]?.span, CODE_HINTS.M3046));
    }
  }

  // v0.54 审查 B3:把含 Ptr 的值放进容器/元组/结构体/枚举变体,同样属于指针逃逸。
  // site 是载荷位置的中文主语(如 "Vec 元素"/"结构体字段")。
  checkPtrPayload(t, span, ctx, site) {
    if (ctx.inUnsafe) return;
    const r = t ? resolveT(t, new Map()) : null;
    if (!typeContainsPtr(r)) return;
    const key = spanKey(span);
    if (key && this.ptrPayloadSpans.has(key)) return; // 同一表达式已报(嵌套构造/实参去重)
    if (key) this.ptrPayloadSpans.add(key);
    this.diags.push(err('M3046',
      `${site}含 Ptr(${typeStr(r)}),必须在 unsafe {} 块内(所在函数需声明 "with unsafe")`,
      span, CODE_HINTS.M3046));
  }

  // ===================== v0.87(ADR-009 S2):Slice 块内线性门禁 =====================
  // Slice 只读视图的三条硬约束(ADR-009 §2.2)在 checker 的落点:
  //   硬约束 1(仅非 mut Vec[u8] 可创建)——vecMethod 'view' 接收者校验(vecViewMethod);
  //   硬约束 2(块内线性,不可逃逸)——本节 checkSliceArgs/checkSlicePayload/checkSigNoSlice
  //     + Return/Assign/checkLet 发射点 + checkLambda 捕获检查(checkIdent 内判定);
  //   硬约束 3(方法面白名单 len/get/at)——sliceMethod 分派器(白名单外 M3015)。
  // 消息纪律:构造规则违反与逃逸同码 M3051[slice-escape],消息区分主语;逃逸面发射点
  // 与既有 M3046 门禁(checkPtrArgs/checkPtrPayload)逐点同构。

  // 实参逃逸门禁(镜像 checkPtrArgs;Slice 无 unsafe 豁免——视图永远不可跨调用边界)。
  checkSliceArgs(args, argTs, calleeDesc) {
    for (let i = 0; i < args.length; i++) {
      const t = resolveT(argTs[i], new Map());
      if (!typeContainsSlice(t)) continue;
      this.diags.push(err('M3051',
        `Slice 视图不可逃逸当前块(线性约束):不能作为${calleeDesc}的实参 #${i + 1}`,
        args[i]?.span, CODE_HINTS.M3051));
    }
  }

  // 载荷逃逸门禁(镜像 checkPtrPayload):Vec/Map 元素、变体载荷、元组成分、结构体字段。
  checkSlicePayload(t, span, site) {
    const r = t ? resolveT(t, new Map()) : null;
    if (!typeContainsSlice(r)) return;
    this.diags.push(err('M3051',
      `Slice 视图不可逃逸当前块(线性约束):${site}不能承载 Slice(${typeStr(r)})`,
      span, CODE_HINTS.M3051));
  }

  // 签名禁面:Slice 不可作函数形参/返回类型(v1 最保守——视图只就地消费,不跨函数)。
  // 发射点:loadModule 顶层 fn 签名 / trait 方法签名 / impl 方法签名 / buildLocalFnSig。
  checkSigNoSlice(params, ret, retSpan = null) {
    for (const p of params) {
      if (typeContainsSlice(p.type)) {
        this.diags.push(err('M3051',
          `Slice 视图不可跨函数边界(块内线性):形参 "${p.name}" 不能是 ${typeStr(p.type)}`,
          p.span, CODE_HINTS.M3051));
      }
    }
    if (ret && typeContainsSlice(ret)) {
      this.diags.push(err('M3051',
        `Slice 视图不可跨函数边界(块内线性):函数返回类型不能是 ${typeStr(ret)}`,
        retSpan, CODE_HINTS.M3051));
    }
  }

  // 效果检查:调用方必须声明被调方需要的全部效果
  // contextLabel:非调用场景(如 v0.54 的 unsafe 块)可覆盖消息主语,仍复用 M3029 与修复处方
  // v1.11.0(ADR-022 §2):域别名——exec 是 proc 域的参数化拼写(roadmap §6.2 原文语法
  // `with exec(allow = [...])`;运行时 proc.exec 的强制点按 exec 授权域武装,src/interp.js
  // execGate)。同一能力域两个拼写:required proc 可由调用方 with exec 满足(参数化声明
  // 授权同域内建调用),required exec 可由调用方 with proc 满足(裸 proc = 无界,向后兼容
  // 根,零破坏锚);其余效果名逐一精确。参数级包含仍按拼写分域判定(M3055:exec 键集只在
  // with exec(...) 节点上采集——with proc 裸名不携带参数,无界)。
  checkEffects(ctx, required, span, contextLabel = null, calleeName = null) {
    if (!required || !required.size) return;
    if (ctx.effectSink) for (const e of required) ctx.effectSink.add(e);
    // v1.20.0(plan §16.2,ADR-027 §7.2.1 / §7.2.4):async 函数体内的两条「模型不组合」门禁。
    //   * 发射面 = 直接调用点 + 同一函数体内的块级效果消费(sync scope 块)。
    //     **间接链不追踪**:helper(普通 fn)里再调 sync/net、async 内只调 helper 不报
    //     —— v1 只查直接调用,如实登记(ADR-027 §7.2 未要求跨函数追踪;helper 自身
    //     仍是普通函数,效果照常传播)。
    //   * 门禁先于缺失判定:在 async fn 里声明 `with sync` / `with net` **不合法化**该调用
    //     (声明不是豁免),故命中后从 required 摘除该项,不产出 M3029 双报。
    //   * 消息逐字来自 plan §16.2(M3058 / M3059),两侧由一道门禁共享(单一事实来源);
    //     M3059 的 <被调函数名> = 直接调用点给的真实名字(std 内建为 mod.fn 全名)。
    let required2 = required;
    if (ctx.inAsync) {
      const gate = (eff) => {
        if (!required.has(eff)) return false;
        if (required2 === required) required2 = new Set(required);
        required2.delete(eff);
        return true;
      };
      if (gate('sync')) {
        this.diags.push(err('M3058',
          'async 函数内不得调用带 sync 效果的函数:async 与 sync 是两套模型,v1 不组合;并行请用 spawn,或把异步边界放在进程外',
          span));
      }
      if (gate('net')) {
        // 阻塞 net 的触发面:checker std 签名表里 effect='net' 的全部内建
        // (net.http_get / net.http_request / net.http_request_opts / net.serve)——v1 这四条
        // 全是阻塞实现(HTTP 客户端 = worker+Atomics,serve = accept 线程),没有非阻塞 net。
        this.diags.push(err('M3059',
          `async 函数内不得调用阻塞 net:函数 ${calleeName ?? '被调函数'} 请求阻塞 net;v1 不做 async net,请改用同步函数或把网络边界放在进程外`,
          span));
      }
    }
    const have = ctx.effects;
    const missing = [...required2].filter(e => !have?.has(e)
      && !((e === 'proc' && have?.has('exec')) || (e === 'exec' && have?.has('proc'))));
    if (!missing.length) return;
    const d = err('M3029',
      contextLabel
        ? `${contextLabel}需要效果 [${missing.join(', ')}],但函数 "${ctx.fnName ?? '?'}" 没有声明 "with ${missing.join(', ')}"(当前:[${[...(ctx.effects ?? [])].join(', ') || '纯函数'}])`
        : `此调用需要效果 [${missing.join(', ')}],但函数 "${ctx.fnName ?? '?'}" 声明的是 [${[...(ctx.effects ?? [])].join(', ') || '纯函数'}]`,
      span, CODE_HINTS.M3029);
    // v0.44:结构化修复处方——在函数体 "{" 前补声明缺失效果
    const bodySpan = ctx.fnDecl?.body?.span;
    if (bodySpan?.line) {
      const declared = [...(ctx.effects ?? [])];
      const repl = declared.length ? `, ${missing.join(', ')} ` : ` with ${missing.join(', ')} `;
      d.fix = { start: { line: bodySpan.line, col: bodySpan.col }, end: { line: bodySpan.line, col: bodySpan.col }, replacement: repl };
    }
    this.diags.push(d);
  }

  // ---------- v1.9.0 参数化效果 fs(ADR-021)----------
  // 效果有无判定不变(裸名 M3029 面,既有核对路径零改动);本节只新增"参数包含"面。

  // 覆盖公式(§123 锁定;P2-3a 起先按 fsNormPath/fsPatternOf 词法归一,集合语义对齐运行时):
  //   covers(p, q):p = 授权模式(调用方),q = 要求模式(被调方),均为 parser 已验证文法的模式。
  //   归一后模式 = {kind: exact|dir|child, base};dir grants base 自身及其下全部(目录自匹配),
  //   child grants base 的直接子项(非空余段且不含 `/`)。
  //   exact ⊇ exact:同 base;exact ⊇ dir:仅 exact 同 base 且 dir 无其他路径(不可能)→ false;
  //   dir ⊇ exact:Q.base 在 P 目录内(含相等);dir ⊇ dir/child:Q.base 在 P 目录内;
  //   child ⊇ exact:Q.base 是 P 的直接子项;child ⊇ child:同 base;child ⊇ dir:false。
  //   诊断消息仍用原始模式文本(零消息改动);dir/child 包含经 fsInDir/fsDirectChild
  //   (前导 `..` base 的向上逃逸显式拒绝:fs("../") 不覆盖 fs("../../")/fs("../.."))。
  fsParamCovers(p, q) {
    const P = fsPatternOf(p);
    const Q = fsPatternOf(q);
    if (P === null || Q === null) return false;
    if (Q.kind === 'exact') {
      if (P.kind === 'exact') return P.base === Q.base;
      if (P.kind === 'dir') return fsInDir(Q.base, P.base);
      return fsDirectChild(Q.base, P.base);
    }
    if (Q.kind === 'dir') return P.kind === 'dir' && fsInDir(Q.base, P.base);
    if (P.kind === 'dir') return fsInDir(Q.base, P.base);
    return P.kind === 'child' && P.base === Q.base;
  }

  // 调用点包含判定(M3055[fs-effect-param-containment];span = 调用表达式,ADR-021 §3):
  //   调用方裸 fs(无参)= 覆盖一切(向后兼容根,零破坏锚);
  //   被调方裸 fs = 无界要求 → 参数化调用方不可证明覆盖 → M3055(具名,列 P);
  //   双方参数化 → ∀q∈Q ∃p∈P: fsParamCovers(p, q);有不覆盖的 q → M3055(列出 q 与 P);
  //   调用方根本没有 fs → 只发 M3029(既有路径),不双报。
  // std 内建(std.fs.*)不经过本判定:其效果要求是裸名 fs(M3029 面),路径级授权由运行时
  // M3054(interp fs switch 单点)兑现——动态路径只有运行时强制能拦(ADR-021 §4)。
  checkFsParamContainment(ctx, calleeSig, span, calleeName) {
    if (!calleeSig?.effects?.has('fs')) return;
    if (!ctx.effects?.has('fs')) return; // 缺效果已由 checkEffects 具名,不双报
    const P = ctx.effectParams?.get('fs') ?? null; // null = 裸 fs(无界,覆盖一切)
    if (P === null) return;
    const caller = ctx.fnName ?? '?';
    const Q = calleeSig.effectParams?.get('fs') ?? null;
    if (Q === null) {
      this.diags.push(err('M3055',
        `效果 fs 参数包含失败:被调方 "${calleeName}" 的 fs 为无界(裸),调用方 "${caller}" 仅授予 fs(${P.map((s) => `"${s}"`).join(', ')})——不可证明覆盖`,
        span, CODE_HINTS.M3055));
      return;
    }
    const uncovered = Q.filter((q) => !P.some((p) => this.fsParamCovers(p, q)));
    if (uncovered.length) {
      this.diags.push(err('M3055',
        `效果 fs 参数包含失败:被调方 "${calleeName}" 需要 fs(${Q.map((s) => `"${s}"`).join(', ')}),调用方 "${caller}" 仅授予 fs(${P.map((s) => `"${s}"`).join(', ')})——以下模式不可证明覆盖: ${uncovered.map((s) => `"${s}"`).join(', ')}`,
        span, CODE_HINTS.M3055));
    }
  }

  // v1.11.0(ADR-022 §2):M3055 扩展至 net/exec——同一码,消息按效果名分域。覆盖公式:
  //   精确相等集合包含(∀q∈Q: q ∈ P)——net = host 精确相等(MVP 不做通配/子域);
  //   exec = allow 列表子集(argv 首元素基名,精确相等)。裸名 = 无界向后兼容:
  //   调用方裸(未以参数化拼写声明该效果)= 覆盖一切(零破坏锚);被调方裸 = 无界要求
  //   不可证明覆盖 → M3055。exec 域别名(with proc ≡ 裸 exec = 无界):调用方仅声明
  //   with proc 时 ctx.effects 无 'exec' → 提前返回(无界,同 fs 裸名口径),参数级
  //   包含只在 with exec(...) 节点存在时判定。std 内建(net.http_get/proc.exec 等)不经
  //   本判定:效果要求是裸名 M3029 面,host/allow 级授权由运行时 M3056/M3057(interp
  //   callStd 单点)兑现(ADR-021 §4 同款)。
  checkExactParamContainment(ctx, calleeSig, span, calleeName, domain, disp) {
    if (!calleeSig?.effects?.has(domain)) return;
    if (!ctx.effects?.has(domain)) return; // 缺效果已由 checkEffects 具名(含 proc 别名满足),不双报
    const P = ctx.effectParams?.get(domain) ?? null; // null = 调用方裸(无界,覆盖一切)
    if (P === null) return;
    const caller = ctx.fnName ?? '?';
    const Q = calleeSig.effectParams?.get(domain) ?? null;
    const hint = domain === 'net' ? M3055_HINT_NET : M3055_HINT_EXEC;
    if (Q === null) {
      this.diags.push(err('M3055',
        `效果 ${domain} 参数包含失败:被调方 "${calleeName}" 的 ${domain} 为无界(裸),调用方 "${caller}" 仅授予 ${disp(P)}——不可证明覆盖`,
        span, hint));
      return;
    }
    const covers = domain === 'exec' ? execParamCovers : (p, q) => p === q;
    const uncovered = Q.filter((q) => !P.some((p) => covers(p, q)));
    if (uncovered.length) {
      this.diags.push(err('M3055',
        `效果 ${domain} 参数包含失败:被调方 "${calleeName}" 需要 ${disp(Q)},调用方 "${caller}" 仅授予 ${disp(P)}——以下${domain === 'net' ? ' host ' : '命令'}不可证明覆盖: ${uncovered.map((s) => `"${s}"`).join(', ')}`,
        span, hint));
    }
  }

  // v1.12.0(ADR-023 §3,batch 4):net scheme 域包含判定(M3055 同码,域具名消息)。
  // 授权形态(effectParams):'net-scheme' 键存在 = 调用方/被调方声明了 scheme 集;
  // 键缺省分两种语义(裁决口径,ADR-023 §3):
  //   * 调用方键缺省(裸 net,或 net(host = ...) 未声明 scheme)= 任意 scheme 授权
  //     = 覆盖一切 scheme(向后兼容,零破坏锚)→ 直接通过;
  //   * 被调方键缺省且其 net 参数化('net' 键存在)= 任意 scheme 请求(无界要求)——
  //     窄授权调用方不可证明覆盖 → M3055(列调用方 scheme 集);
  //   * 被调方键缺省且 net 裸('net' 键亦缺省)= 无界 net——host 域 M3055 已具名
  //     (checkExactParamContainment 'net'),本域跳过不双报。
  // 双方均声明 → 精确相等集合包含(∀q∈Q: q ∈ P),同 host 口径。
  checkNetSchemeParamContainment(ctx, calleeSig, span, calleeName) {
    if (!calleeSig?.effects?.has('net')) return;
    if (!ctx.effects?.has('net')) return; // 缺效果已由 checkEffects 具名,不双报
    const P = ctx.effectParams?.get('net-scheme') ?? null;
    if (P === null) return; // 调用方 scheme 无界(裸 net 或未声明 scheme 键)= 覆盖一切(裁决)
    const caller = ctx.fnName ?? '?';
    const calleeHasNetParams = calleeSig.effectParams?.has('net') ?? false;
    const Q = calleeSig.effectParams?.get('net-scheme') ?? null;
    if (Q === null) {
      if (!calleeHasNetParams) return; // 被调方裸 net:host 域 M3055 已报,不双报
      this.diags.push(err('M3055',
        `效果 net scheme 参数包含失败:被调方 "${calleeName}" 的 net 未声明 scheme 授权(任意 scheme 请求),调用方 "${caller}" 仅授予 ${netSchemeParamDisp(P)}——不可证明覆盖`,
        span, M3055_HINT_NET_SCHEME));
      return;
    }
    const uncovered = Q.filter((q) => !P.includes(q));
    if (uncovered.length) {
      this.diags.push(err('M3055',
        `效果 net scheme 参数包含失败:被调方 "${calleeName}" 需要 ${netSchemeParamDisp(Q)},调用方 "${caller}" 仅授予 ${netSchemeParamDisp(P)}——以下 scheme 不可证明覆盖: ${uncovered.map((s) => `"${s}"`).join(', ')}`,
        span, M3055_HINT_NET_SCHEME));
    }
  }

  // v1.11.0(ADR-022):三域包含判定入口(调用点单一入口)——fs 域公式与消息逐字保留
  //(ADR-021);net/exec 域 = 精确相等集合包含(本批)。授权集显示形态按各域源码语法:
  // net(host = "h")逐键重复 / exec(allow = ["c", ...])数组字面量。
  // v1.12.0(ADR-023 §3):net scheme 域入口接入(第四域,同码同入口)。
  checkEffectParamContainment(ctx, calleeSig, span, calleeName) {
    this.checkFsParamContainment(ctx, calleeSig, span, calleeName); // fs 域(ADR-021,不变)
    this.checkExactParamContainment(ctx, calleeSig, span, calleeName, 'net', netParamDisp);
    this.checkExactParamContainment(ctx, calleeSig, span, calleeName, 'exec', execParamDisp);
    this.checkNetSchemeParamContainment(ctx, calleeSig, span, calleeName); // net-scheme 域(ADR-023 §3)
  }

  // v0.74(ADR-006 §1/§3):asm 块操作数校验(仅 out/in;模板/约束/clobber 的字面量性
  // 已由 parser 强制)。out 目标 = 当前函数局部 mut i64 变量——
  //   * 未绑定 → M3001(cannotFindValue;与赋值目标同口径);
  //   * 常量/本地函数 → M3004(不可写入,checkPlace Ident 分支同款消息口径);
  //   * 非 mut → M3004(asm 写入该变量,非 mut 即静默改语义);
  //   * 非 i64 → M3002(全部操作数 i64;Untrusted 载体天然拒绝,无隐式转换)。
  // in 值 = i64 表达式(非 i64 → M3002);in 值按声明序求值(编译器按声明序发射)。
  checkAsmBlock(s, ctx) {
    for (const o of s.outs) {
      const span = o.span ?? s.span;
      const found = ctx.scope.lookupValue(o.target);
      if (!found) {
        const entry = ctx.mod.items.get(o.target);
        if (entry?.kind === 'const') {
          this.diags.push(err('M3004', `"${o.target}" 是常量,不可作为 asm out 目标(asm 写入需要 mut 局部变量)`, span));
          continue;
        }
        this.cannotFindValue(o.target, span, ctx);
        continue;
      }
      if (found.kind === 'fn') {
        this.diags.push(err('M3004', `"${o.target}" 是本地函数,不可作为 asm out 目标`, span));
        continue;
      }
      const v = found.v;
      if (!v.mut) {
        this.diags.push(err('M3004', `"${o.target}" 不是 mut,不能作为 asm out 目标(asm 写入该变量)`, span, '声明时写 let mut x = ...'));
        continue;
      }
      v.used = true; // asm 写入视为使用(抑制 W3101;与 checkPlace 口径一致)
      const r = v.type ? resolveT(v.type, new Map()) : null;
      if (!r || r.k !== 'int' || r.bits !== 64 || !r.signed) {
        this.diags.push(err('M3002', `asm out 目标 "${o.target}" 必须是 i64,实际是 ${typeStr(v.type)}`, span));
      }
    }
    for (const iv of s.ins) {
      const t = this.checkExpr(iv.value, ctx);
      const r = t ? resolveT(t, new Map()) : null;
      if (r && !(r.k === 'int' && r.bits === 64 && r.signed)) {
        this.diags.push(err('M3002', `asm in 操作数必须是 i64,实际是 ${typeStr(t)}`, iv.value.span ?? s.span));
      }
    }
  }

  // ---------- 语句 ----------
  checkBlock(block, ctx, expected, valuePos = false) {
    const scope = new Scope(ctx.scope, ctx.mod);
    ctx = { ...ctx, scope };
    // v0.59(#44):同块本地函数预登记——块级条目语义(与 tree execBlock 提升、编译器
    // compileBlock 预编译同口径):本地 fn 在整个块内可见,互递归不要求声明序。
    // 兄弟签名集挂在 decl.localFnSibs(共享引用),供 checkLocalFnBody 的隔离体作用域
    // 解析"形参 + 同块兄弟(含自身)+ 模块项"这一封闭名字集。
    let localFnSibs = null; // 惰性:无 FnStmt 的块零开销
    for (const s of block.stmts) {
      if (s.nt !== 'FnStmt') continue;
      localFnSibs ??= new Map();
      // 附加元数据用不可枚举属性:不污染 AST 的 Object.keys 遍历(fmt/编译器/证明器
      // 的通用 walker 不受影响);每次检查重建(同一 AST 二次检查也自洽)。
      Object.defineProperty(s.decl, 'localFnSig', { value: this.buildLocalFnSig(s.decl, ctx), configurable: true, writable: true });
      Object.defineProperty(s.decl, 'localFnSibs', { value: localFnSibs, configurable: true, writable: true });
      // v0.59 P2 审查 MINOR#2:泛型本地函数不进入真实调用面(声明处 M3048 统一拒绝)。
      // 但仍登记一个"毒化签名"(形参/返回 never、无效果):块内调用点按 never 收敛,
      // 不再按未定的类型参数 T 级联报错(str(...实际是 T) 消除);never 作为底类型
      // 与一切类型 unify,调用点不会产生类型不匹配。
      if (s.decl.tparams.length > 0) {
        const poison = {
          tparams: [],
          params: s.decl.params.map(p => ({ name: p.name, mut: !!p.mut, type: T_NEVER, span: p.span })),
          ret: T_NEVER,
          effects: new Set(),
          declSpan: s.decl.span ?? s.span,
        };
        localFnSibs.set(s.decl.name, poison);
        scope.registerLocalFn(s.decl.name, poison);
        continue;
      }
      if (localFnSibs.has(s.decl.name)) {
        // v0.59 P2 审查 MINOR#1:同块重名本地函数 → M3009(与模块级对齐;
        // 此前静默"后者胜",解析结果依赖实现细节)。保留首个签名用于块内解析。
        Object.defineProperty(s.decl, 'localFnDup', { value: true, configurable: true, writable: true });
        const prevSpan = localFnSibs.get(s.decl.name)?.declSpan;
        this.diags.push(err('M3009', `本地函数 "${s.decl.name}" 在本块重复定义`, s.decl.span ?? s.span,
          '同一块内只能声明一个同名本地函数;删除重复声明或改名。',
          prevSpan ? [{ span: prevSpan, message: '首次声明在这里' }] : []));
        continue;
      }
      localFnSibs.set(s.decl.name, s.decl.localFnSig);
      // 块级条目:登记进本块作用域——块内任何位置(含声明语句之前)可见,
      // 与 tree execBlock 提升 / 编译器 precompileLocalFns 同口径
      scope.registerLocalFn(s.decl.name, s.decl.localFnSig);
    }
    // v0.75:语句级深度守卫网——表达式/契约的 M4005 bail 在最近语句边界入账,毒化纪律:
    // 根因已报,该语句后续检查放弃,同块后续语句正常检查(§78 v78.7 锁定)。登记
    // curBailOwner 到 depthBailed,后续只读静态遍历(摘要/证明/边界/字面量)跳过本声明。
    // 最近的网先捕获:嵌套块的深链由内层 checkBlock 入账,不重复报告。
    for (const s of block.stmts) {
      try {
        this.checkStmt(s, ctx);
      } catch (e) {
        if (e instanceof MingError) {
          this.diags.push(...e.diags);
          if (this.curBailOwner) this.depthBailed.add(this.curBailOwner);
        } else throw e;
      }
    }
    let bt;
    if (block.tail) {
      // 前面若有必然终止的语句,尾表达式不可达
      for (let i = 0; i < block.stmts.length; i++) {
        if (stmtTerminates(block.stmts[i])) {
          this.diags.push(warn('W3103', '这条语句之后的代码不可达', block.tail.span));
          break;
        }
      }
      // v0.39 修复:值上下文中的块尾也是值位置(此前 expected == null 时 valuePos
      // 恒为 false → 块尾 if 表达式被当作语句形式返回 unit)
      bt = this.checkExpr(block.tail, ctx, expected ?? undefined, expected != null || valuePos);
    } else {
      bt = T_UNIT;
    }
    scope.reportUnused(this.diags);
    // 块是否必然终止(任一语句必然终止 → 块不会正常完成)
    const terminated = block.tail ? false : block.stmts.some(stmtTerminates);
    if (terminated) return T_NEVER;
    return bt;
  }

  checkStmt(s, ctx) {
    switch (s.nt) {
      case 'Let': return this.checkLet(s, ctx);
      case 'Assign': return this.checkAssign(s, ctx);
      case 'Return': {
        const binds = new Map();
        if (s.value) {
          const t = this.checkExpr(s.value, ctx, ctx.fnRet.k === 'unit' ? undefined : ctx.fnRet);
          if (t === null) break; // 表达式已报错;不再连锁
          // v0.87(ADR-009 S2):Slice 逃逸门禁——视图不可 return(块内线性,ADR-009 §2.2
          // 硬约束 2)。专用码先行:根因是逃逸而非类型不匹配。
          if (typeContainsSlice(resolveT(t, new Map()))) {
            this.diags.push(err('M3051',
              'Slice 视图不可逃逸当前块(线性约束):不能 return 视图',
              s.value.span, CODE_HINTS.M3051));
          }
          if (!this.untrustedMismatchDiag(t, ctx.fnRet, s.span, 'return 的值类型与函数返回类型不匹配')
            && !unify(t, ctx.fnRet, binds) && t.k !== 'never' && ctx.fnRet.k !== 'never') {
            this.diags.push(err('M3002', `return 的值类型 ${typeStr(t, binds)} 与函数返回类型 ${typeStr(ctx.fnRet)} 不匹配`, s.span));
          }
        } else if (ctx.fnRet.k !== 'unit' && ctx.fnRet.k !== 'never') {
          this.diags.push(err('M3002', `函数返回类型是 ${typeStr(ctx.fnRet)},裸 return 不能省略返回值`, s.span));
        }
        return;
      }
      case 'Break':
        if (!ctx.inLoop) this.diags.push(err('M3010', 'break 只能出现在循环内', s.span));
        return;
      case 'Continue':
        if (!ctx.inLoop) this.diags.push(err('M3011', 'continue 只能出现在循环内', s.span));
        return;
      case 'While': {
        const t = this.checkExpr(s.cond, ctx, T_BOOL);
        if (!unify(t, T_BOOL, new Map())) {
          this.diags.push(err('M3014', `while 条件必须是 bool,实际是 ${typeStr(t)}`, s.cond.span,
            'Ming 没有真值化:显式写比较,例如 x != 0。'));
        }
        this.checkBlock(s.body, { ...ctx, inLoop: true }, T_UNIT);
        return;
      }
      case 'WhileLet': {
        const t = this.checkExpr(s.expr, ctx);
        const inner = new Scope(ctx.scope, ctx.mod);
        const ctx2 = { ...ctx, scope: inner, bindings: new Map() };
        const r = t ? resolveT(t, new Map()) : null;
        this.checkMatchPattern(s.pat, t, r, ctx2, new Map());
        this.checkBlock(s.body, { ...ctx2, inLoop: true }, T_UNIT);
        return;
      }
      case 'For': {
        const it = this.checkExpr(s.iter, ctx);
        const r = resolveT(it, new Map());
        let elemT = null;
        if (r?.k === 'vec') elemT = r.el;
        else if (r?.k === 'range') elemT = r.el;
        else if (r?.k === 'str') elemT = T_STR;
        else if (r?.k === 'map') elemT = mkTuple([r.kt, r.vt]);
        else {
          this.diags.push(err('M3026', `${typeStr(it)} 不可迭代(for 支持:Vec、Map、str、Range)`, s.iter.span));
          elemT = null;
        }
        const inner = new Scope(ctx.scope, ctx.mod);
        const ctx2 = { ...ctx, scope: inner, bindings: new Map() };
        if (elemT) this.checkPattern(s.pat, elemT, ctx2, s.pat.span, false);
        this.checkBlock(s.body, { ...ctx2, inLoop: true }, T_UNIT);
        return;
      }
      case 'Loop': {
        this.checkBlock(s.body, { ...ctx, inLoop: true }, T_UNIT);
        return;
      }
      case 'SyncScopeBlock': {
        // 结构化并发作用域块:需要 sync 效果;块体为语句序列(unit)
        this.checkEffects(ctx, new Set(['sync']), s.span);
        this.checkBlock(s.body, { ...ctx, inLoop: ctx.inLoop }, T_UNIT);
        return;
      }
      case 'UnsafeBlock': {
        // v0.54:块级效果门禁——先要求函数声明 with unsafe(M3029),块内才置 inUnsafe。
        // 块本身不改变周围效果集:块内调用仍受 ctx.effects 约束(与普通代码一致)。
        this.checkEffects(ctx, new Set(['unsafe']), s.span, 'unsafe {} 块');
        this.checkBlock(s.body, { ...ctx, inUnsafe: true }, T_UNIT);
        return;
      }
      case 'AsmBlock': {
        // v0.74(ADR-006):asm 块门禁——第 13 效果 asm(M3029 逐层传播;契约内/serve
        // handler 白名单自动,见 KNOWN_EFFECTS 注释)。块本身无值、无子语句;
        // 含 asm 的函数不进静态证明面(walkLinearBody/循环义务 walker 的 stmtIsLinear
        // 对 AsmBlock 默认非直线 → 自动放弃收集,本地函数先例口径,无需特判)。
        this.checkEffects(ctx, new Set(['asm']), s.span, 'asm {} 块');
        this.checkAsmBlock(s, ctx);
        return;
      }
      case 'ExprStmt': {
        const expected = s.semi ? undefined : T_UNIT;
        this.checkExpr(s.expr, ctx, expected);
        return;
      }
      case 'FnStmt': {
        // v0.59(#44):本地函数恢复(M3047 移除)——签名登记 + 函数体按模块函数同口径检查。
        // 语义(三引擎一致:tree callLocalFn 帧 / VM 独立子函数帧):
        //   * 块级条目:同块本地 fn 在整个块内可见(checkBlock 已预登记,互递归不要求声明序);
        //   * 隔离帧:体内名字集 = 形参 + 同块兄弟本地 fn(含自身,支持递归/互递归)+ 模块项,
        //     不捕获外层局部变量(引用外层局部在 check 阶段即 M3001,与运行时帧一致);
        //   * 契约 requires/ensures 按模块函数同口径检查并发射(tree callLocalFn 同步补齐)。
        const d = s.decl;
        if (d.tparams.length > 0) {
          // v0.59 P2 审查 MINOR#2:泛型本地函数三引擎均无单态化路径——专用码 M3048
          // (与 M3003 推断失败的码义分开),声明处统一拒绝;不检查体,避免按未定
          // 类型 T 级联。块内调用点已在 checkBlock 预登记 never 毒化签名(底类型),
          // 不按真实泛型签名解析(str(...实际是 T) 消除)。
          this.diags.push(err('M3048',
            `本地函数 "${d.name}" 不支持类型参数:本地函数编译为独立函数帧、不做单态化;泛型函数请声明在模块级(顶层)`,
            d.span ?? s.span));
          return;
        }
        const sig = d.localFnSig ?? this.buildLocalFnSig(d, ctx);
        d.localFnSig = sig;
        if (d.checkedSig === undefined) {
          Object.defineProperty(d, 'checkedSig', { value: sig, configurable: true, writable: true });
        } // 编译器经 decl 读取已解析签名(PostQ retK 等;v0.59 #44)
        if (!d.localFnDup) ctx.scope.registerLocalFn(d.name, sig); // 重复声明已报 M3009,保留首个签名
        this.checkLocalFnBody(d, ctx.mod, sig, d.localFnSibs ?? new Map([[d.name, sig]]));
        return;
      }
      default:
        this.diags.push(err('M2001', `未支持的语句 ${s.nt}`, s.span));
    }
  }

  checkLet(s, ctx) {
    let declared = null;
    if (s.type) declared = this.resolveTypeAst(s.type, ctx.mod);
    let initT = null;
    // v0.67(plan §4.6.7 切口 1·路径 a):毒化收敛判据——初始化器检查窗口内已有根因
    // 诊断入账(诊断计数守卫,保证毒化只在"根因已报"时生效,不吞任何诊断)。
    const initDiagMark = this.diags.length;
    if (s.init) {
      try {
        initT = this.checkExpr(s.init, ctx, declared ?? undefined, true);
      } catch (e) {
        // v0.75:深度守卫 bail——根因 M4005 已随异常入账,这里 initT 置 null 走下方
        // v0.67 切口 1 既有毒化收敛(initFailed → 绑定 never):后续使用点不再级联
        // M3001-nearest 假 fix;登记 depthBailed 供只读静态遍历跳过本声明。
        if (e instanceof MingError) {
          this.diags.push(...e.diags);
          if (this.curBailOwner) this.depthBailed.add(this.curBailOwner);
          initT = null;
        } else throw e;
      }
    }
    const initFailed = s.init && initT === null && this.diags.length > initDiagMark;
    // v0.87(ADR-009 S2):let 的 Slice 逃逸门禁——绑定既有视图值(`let s2 = s`)拒绝;
    // 唯一放行形态 = 初始化器是直接的 .view() 方法调用(视图就地产生)。if/match 等复合
    // 表达式产生的视图同样拒(v1 最保守:Slice 只能由 view() 产生并就地消费)。
    if (initT && typeContainsSlice(resolveT(initT, new Map()))) {
      const isViewInit = s.init.nt === 'Call' && s.init.callee?.nt === 'Field' && s.init.callee.name === 'view';
      // 审查 MINOR-4:初始化检查窗口内已发 M3051(载荷/实参位)则不重复(let 闸降噪,
      // 避免同根因双诊断;initDiagMark 即本初始化器的诊断窗口起点)。
      const innerEsc = this.diags.slice(initDiagMark).some((d) => d.code === 'M3051');
      if (!isViewInit && !innerEsc) {
        this.diags.push(err('M3051',
          'Slice 视图不可逃逸当前块(线性约束):let 初始化器只能由 .view() 就地产生视图,不能绑定既有视图',
          s.init.span, CODE_HINTS.M3051));
      }
    }
    const binds = new Map();
    if (s.init && declared) {
      if (!this.untrustedMismatchDiag(initT, declared, s.span, 'let 标注类型不匹配')
        && !unify(initT, declared, binds)) {
        const d = err('M3002', `let 标注类型是 ${typeStr(declared)},但初始化表达式是 ${typeStr(initT, binds)}`, s.span);
        // v0.76(M3002 族 fix 处方扩面,沿 v0.44 fix 协议零新协议):"把声明类型改为实际
        // 类型"处方。替换域 = 标注首 token 起、初始化表达式首 token 止(含其间 "=")——
        // 类型 AST 的 span 只覆盖首 token,标注全文末尾不可机械取得,故以 init 起点为右界,
        // 替换文本自带 " = "(标注与 = 之间的任意空距/注释一并归一)。污点边界不摘:
        // declared 含 Untrusted → 不给处方(摘标注即洗白旁路);不可标注形态由
        // annotationFixType 判 null(宁缺毋滥)。v0.87:含 Slice 的初始化器同样不给
        // (建议标注 Slice[u8] 对再绑定形态应用后仍是 M3051,处方必然引入新错误)。
        const fixT = (typeContainsUntrusted(declared) || typeContainsSlice(resolveT(initT, new Map())))
          ? null : annotationFixType(initT, binds);
        // 审查 MAJOR-2:六操作符起始形态的 init.span 自操作符起,右界取表达式真实首 token
        const endSp = exprFirstSpan(s.init) || s.init?.span;
        if (fixT && s.type?.span?.line && endSp?.line) {
          d.fix = {
            start: { line: s.type.span.line, col: s.type.span.col },
            end: { line: endSp.line, col: endSp.col },
            replacement: `${fixT} = `,
          };
        }
        this.diags.push(d);
      }
    }
    if (!s.init && !declared) {
      this.diags.push(err('M3003', `let "${patternBrief(s.pat)}" 缺少初始化与类型标注(至少给一个)`, s.span,
        'Ming 没有未初始化的变量:写 let x: T = ...; 或 let x = ...;'));
      // v0.67(切口 1·路径 a):缺初始化的绑定同样毒化 never 收敛(根因 M3003 已报,
      // 使用点不再级联 M3001-nearest 假 fix)。
      this.checkPattern(s.pat, T_NEVER, ctx, s.span, false, s.mutable, true);
      return;
    }
    // v0.67(plan §4.6.7 切口 1·路径 a,#62 主修法):初始化器检查失败(根因诊断已在
    // 该子树入账,如未声明名 M3001 / 白名单外方法 M3050)时,绑定不再整体丢弃而是
    // 毒化为 never(底类型)收敛——M3048 泛型本地函数毒化签名先例(:1714-1718/:2280)。
    // 此前整体丢弃 → M3003"无法推断"先于根因排序(快照 e13/e19)+ 使用点
    // M3001-nearest 假 fix(r→str,f01 应用后更糟);毒化后真实根因唯一优先。
    const poison = initFailed && !declared;
    const patT = declared ?? initT ?? (poison ? T_NEVER : null);
    this.checkPattern(s.pat, patT, ctx, s.span, false, s.mutable, poison, true);
  }

  // letFix:v0.80(M3004 mut 插入处方)——仅 checkLet 直连的简单 PIdent 绑定标记为
  // "可机械补 mut"(绑定名前插 "mut ")。解构元素(PTuple 递归)/while-let/match/for
  // 绑定不传——mut 是 let 级关键字,插进解构括号内是非法语法,while let 无 mut 子句。
  checkPattern(pat, t, ctx, span, refutableOk, forceMut = false, poison = false, letFix = false) {
    // 把模式绑定写入 ctx.scope / ctx.bindings
    t = t ?? null;
    switch (pat.nt) {
      case 'PWild': return;
      case 'PIdent': {
        if (!t) { this.diags.push(err('M3003', `无法推断 "${pat.name}" 的类型`, span, CODE_HINTS.M3003)); return; }
        if (ctx.scope) {
          if (ctx.scope.vars.has(pat.name)) {
            this.diags.push(err('M3016', `同一作用域内 "${pat.name}" 已存在,不能重复绑定`, pat.span,
              'Ming 禁止同层遮蔽;换个名字,或复用已有绑定。'));
          }
          // v0.59-B3:同块 let 与本地函数同名 → M3009(消除顺序敏感:预登记使
          // `let f; fn f` 与 `fn f; let f` 同一诊断;跨块遮蔽仍按词法最近块胜出)。
          if (ctx.scope.localFns.has(pat.name)) {
            this.diags.push(err('M3009', `"${pat.name}" 在本块已声明为本地函数,不能再用同名变量绑定`, pat.span,
              '同一块内一个名字只能有一种声明;换个变量名,或删除同名本地函数。'));
          }
          const bound = ctx.scope.bind(pat.name, t, forceMut || !!ctx.mutAll, pat.span, false);
          // v0.67(切口 1):毒化绑定标记(切口 2 的 M3012 语境化探针据此识别毒化读取;
          // 合法 never 绑定如 loop 派生不带此标记)。重复绑定(M3016 已报)不覆盖旧记录。
          if (poison && !bound.dup) {
            const rec = ctx.scope.lookupLocal(pat.name);
            if (rec) rec.poisoned = true;
          }
          // v0.80:M3004 mut 插入处方标记——绑定名 span + 声明时函数序号(赋值点以
          // letFnId === ctx.fnId 判定同函数;形参 isParam / 捕获 / 跨函数天然不标记)。
          if (letFix && !bound.dup && ctx.fnId != null) {
            const rec = ctx.scope.lookupLocal(pat.name);
            if (rec) { rec.letFixSpan = pat.span; rec.letFnId = ctx.fnId; }
          }
        }
        if (ctx.bindings) ctx.bindings.set(pat.name, t);
        return;
      }
      case 'PTuple': {
        // v0.67(切口 1):毒化 never 的元组解构按底类型静默下推(子绑定同毒化),
        // 不发"元组模式要求元组类型"级联——合法 never(poison=false)行为不变。
        if (poison && t && t.k === 'never') {
          pat.pats.forEach((p) => this.checkPattern(p, T_NEVER, ctx, p.span, refutableOk, forceMut, true));
          return;
        }
        const r = resolveT(t, new Map());
        if (t && r.k !== 'tuple') {
          this.diags.push(err('M3002', `元组模式要求元组类型,实际是 ${typeStr(t)}`, span));
          return;
        }
        if (r && r.ts.length !== pat.pats.length) {
          this.diags.push(err('M3002', `元组模式有 ${pat.pats.length} 个元素,类型有 ${r.ts.length} 个`, span));
          return;
        }
        pat.pats.forEach((p, i) => this.checkPattern(p, r ? r.ts[i] : null, ctx, p.span, refutableOk, forceMut, poison));
        return;
      }
      case 'PLit': {
        // 模式字面量与被匹配类型的一致性在 match 中检查;let 中出现则报错
        this.diags.push(err('M3028', 'let 绑定不支持字面量模式(不可反驳性)', span));
        return;
      }
      case 'PEnum': {
        this.diags.push(err('M3028', 'let 绑定不支持枚举模式(可反驳);用 match 或 while let', span));
        return;
      }
      default:
        this.diags.push(err('M2003', '无效的模式', span));
    }
  }

  checkAssign(s, ctx) {
    const targetT = this.checkPlace(s.target, ctx);
    // v0.39 修复:右值是值位置(此前缺 valuePos → if 表达式右值被当作语句形式返回 unit)
    const valueT = this.checkExpr(s.value, ctx, targetT ?? undefined, true);
    // v0.87(ADR-009 S2):Slice 逃逸门禁——`s2 = s` 与 `s2 = v.view(...)` 都拒(v1 最保守:
    // 视图绑定一经创建不可再赋值)。复合赋值不在此判(切片无算术,checkBinaryOp M3008 为根因)。
    if (s.op === '=' && typeContainsSlice(resolveT(valueT, new Map()))) {
      this.diags.push(err('M3051',
        'Slice 视图不可逃逸当前块(线性约束):视图不可赋值/再绑定(只能由 .view() 就地创建并就地消费)',
        s.value.span ?? s.span, CODE_HINTS.M3051));
    }
    const binds = new Map();
    if (s.op !== '=') {
      // 复合赋值:要求支持对应算术
      const binT = this.checkBinaryOp(s.op[0], targetT, valueT, s.span, binds);
      // v0.77(污值代数配套):复合赋值结果回写目标位同受 sink 门禁——净目标 += 污值
      // → 结果污,赋回净目标 = 洗白旁路,M3049 拦截;污目标累计净值合法(污点只增不减)。
      if (binT && targetT) this.untrustedMismatchDiag(binT, targetT, s.span, '复合赋值类型不匹配');
    } else if (targetT && !this.untrustedMismatchDiag(valueT, targetT, s.span, '赋值类型不匹配')
      && !unify(targetT, valueT, binds)) {
      this.diags.push(err('M3002', `赋值类型不匹配:目标是 ${typeStr(targetT, binds)},值是 ${typeStr(valueT, binds)}`, s.span));
    } else if (targetT) {
      // v0.54 审查 B4:unify(目标, 值) 的效果子集方向是"目标 ⊆ 值"(为实参→形参而设),
      // 赋值需要的是"值 ⊆ 目标";否则闭包可把 unsafe 效果洗进纯函数类型变量。
      this.checkFnEffectNarrowing(targetT, valueT, s.span);
    }
  }

  // 把闭包/函数值放进已声明的函数类型位置(赋值、结构体字段初始化)时,
  // 值的效果集必须 ⊆ 目标效果集——效果只增不减。
  checkFnEffectNarrowing(targetT, valueT, span) {
    const tv = resolveT(targetT, new Map()), vv = valueT ? resolveT(valueT, new Map()) : null;
    if (tv?.k !== 'fn' || vv?.k !== 'fn') return;
    const have = tv.effects ?? new Set();
    const extra = [...(vv.effects ?? new Set())].filter(e => !have.has(e));
    if (!extra.length) return;
    this.diags.push(err('M3029',
      `把需要效果 [${extra.join(', ')}] 的 ${typeStr(vv)} 放进声明为 ${typeStr(tv)} 的位置(效果只增不减)`,
      span, '目标函数类型没有声明这些效果;要么扩宽目标类型,要么把危险操作留在函数体内。'));
  }

  // 可变位置(左值)
  checkPlace(e, ctx) {
    switch (e.nt) {
      case 'Ident': {
        // v0.59-B3:本地函数与变量同口径按词法最近层解析;本地函数不可赋值
        const found = ctx.scope.lookupValue(e.name);
        if (!found) {
          // 常量不可赋值
          const entry = ctx.mod.items.get(e.name);
          if (entry?.kind === 'const') {
            this.diags.push(err('M3004', `"${e.name}" 是常量,不可赋值`, e.span));
            return entry.rtype;
          }
          this.cannotFindValue(e.name, e.span, ctx);
          return null;
        }
        if (found.kind === 'fn') {
          this.diags.push(err('M3004', `"${e.name}" 是本地函数,不可赋值`, e.span, '本地函数不是变量;要可变行为请绑定闭包:let mut g = (x: i64) => ...;'));
          return mkFn(found.sig.params.map(p => p.type), found.sig.ret, new Set(found.sig.effects ?? []));
        }
        const v = found.v;
        if (!v.mut) {
          const d = err('M3004', `"${e.name}" 不是 mut,不能赋值`, e.span, '声明时写 let mut x = ...');
          // v0.80(fix 扩面):在声明的绑定名前插 "mut "。发射守卫(应用后必消除):
          //   * letFixSpan 存在 = 简单 let 绑定(checkLet 直连 PIdent 才标记;解构元素/
          //     while-let/match/for 绑定不标记——mut 是 let 级关键字,插进解构括号内是
          //     非法语法,while let 无 mut 子句);
          //   * letFnId === ctx.fnId = 声明与赋值同函数——形参(isParam,无标记)/lambda
          //     捕获外层变量(lambda 体 fnId 已重置)/跨函数一律不给;
          //   * 复合赋值(x += 1)同经 checkPlace,fix 同样适用。
          if (v.letFixSpan?.line && v.letFnId === ctx.fnId) {
            const fx = insertFix(v.letFixSpan, 'mut ');
            if (fx) d.fix = fx;
          }
          this.diags.push(d);
        }
        v.used = true;
        return v.type;
      }
      case 'Field': {
        const baseT = this.checkPlace(e.base, ctx);
        if (!baseT) return null;
        const r = resolveT(baseT, new Map());
        if (r?.k !== 'struct') {
          this.diags.push(err('M3006', `${typeStr(baseT)} 没有字段 "${e.name}"(字段访问只支持结构体)`, e.span));
          return null;
        }
        const f = r.def.fields.find(x => x.name === e.name);
        if (!f) {
          this.diags.push(err('M3006', `结构体 ${r.name} 没有字段 "${e.name}"(有:${r.def.fields.map(x => x.name).join(', ') || '无'})`, e.span));
          return null;
        }
        // v0.46(M3040):带 invariant 的 struct 字段封装——字段只能在自身 impl 方法内修改
        if (r.def.invariants?.length && ctx.implTypeName !== r.name) {
          this.diags.push(err('M3040', `结构体 ${r.name} 带有 invariant,字段 "${e.name}" 只能在它的 impl 方法内修改`, e.span,
            '通过 impl 提供的(mut)方法修改字段,由方法负责维护不变量。'));
          return null;
        }
        return substTypes(f.rtype, r.def.tparams, r.targs);
      }
      case 'Index': {
        const baseT = this.checkPlace(e.base, ctx);
        if (!baseT) return null;
        const r = resolveT(baseT, new Map());
        const iT = this.checkExpr(e.index, ctx);
        if (r?.k === 'vec') {
          if (!unify(iT, INT_TYPES.i64, new Map())) this.diags.push(err('M3002', `Vec 索引必须是 i64,实际是 ${typeStr(iT)}`, e.index.span));
          return r.el;
        }
        if (r?.k === 'map') {
          if (!this.untrustedMismatchDiag(iT, r.kt, e.index.span, 'map 键类型不匹配')
            && !unify(iT, r.kt, new Map())) this.diags.push(err('M3002', `map 键类型是 ${typeStr(r.kt)},实际是 ${typeStr(iT)}`, e.index.span));
          return r.vt;
        }
        this.diags.push(err('M3020', `${typeStr(baseT)} 不支持索引赋值`, e.span));
        return null;
      }
      default:
        this.diags.push(err('M2007', '赋值目标必须是:变量、结构体字段(p.x)或下标(v[i] / m[k])', e.span));
        return null;
    }
  }

  cannotFindValue(name, span, ctx) {
    // v0.67(切口 2):探针窗口内的未解析名置位(M3012 语境化判定信号 a)
    if (this.nameProbe) this.nameProbe.name = true;
    const avail = [...ctx.scope.allVisibleNames()];
    // v0.67(快照三切口收口,plan §4.6.7):nearest 候选排除内置构造器 Ok/Err/Some/None——
    // prelude 全局名不是用户可声明的近名,短名失绑误命中即误导(无近名 → 无 nearest 句)。
    // 范围:仅本发射点(M3001 值名);模块项路径 cannotFindName 候选本就无内置名;
    // 切口 3 的 M3015 方法表 nearest 不动(§4.7.2 范围界定)。同名候选一并排除——
    // 向失绑名建议构造器 Ok 本身即误导(f02 型),病态命名的建议是接受的对价(审查 MINOR-1);
    // 真实近名如 printt→print 保留,用户自绑定 Okv→Okw 亦然(候选按名过滤,非按来源)。
    const near = nearest(name, avail.filter((n) => !PRELUDE_VARIANT_NAMES.has(n)));
    const d = err('M3001', `找不到值 "${name}"`, span,
      near ? `未定义;最接近的名字是 "${near}"` : (ctx.rootScopeOnly ? '本地函数内只能访问:参数、模块级函数/类型与内置项;不能捕获外层局部变量(v0.1)' : null));
    // v0.44:结构化修复处方——替换为最接近的可见名字
    if (near && span?.line) {
      d.fix = {
        start: { line: span.line, col: span.col },
        end: { line: span.endLine ?? span.line, col: span.endCol ?? span.col },
        replacement: near,
      };
    }
    this.diags.push(d);
  }

  // ---------- 表达式 ----------
  // valuePos:该表达式处于"值位置"(let 初始化、实参、return 值等)。
  // 用于区分语句位置的 if(允许无 else)与值位置的 if(必须有 else)。
  //
  // v0.75(plan §4.10):表达式递归深度守卫。解析器对二元/调用/成员/下标链是**迭代**
  // 下降(v0.73 exprDepth 守卫罩不到),AST 深度可以远超解析递归深度——类型检查时
  // checkExpr 沿深 AST 递归,裸栈 RangeError(实测:调用链 ×814 / 成员链 ×1291 /
  // 二元链 ×1465 / 下标链 ×2068)。守卫在入口计数,超限立即 bail:MingError 携带
  // M4005[stack-overflow] 稳定诊断("栈溢出"语义本名,复用零新增码),由最近的
  // 捕获网入账——checkLet(绑定毒化 never 收敛,v0.67 切口 1 先例)/ checkBlock 语句网
  // (后续语句正常检查)/ checkBodies 函数网(块尾与契约表达式)。毒化纪律:根因已报,
  // 不崩、不雪崩、不误导。
  // try/finally 配对:bail 抛出路径计数必然递减,恢复路径零残留(§76 v76.3 口径)。
  checkExpr(e, ctx, expected, valuePos = false) {
    if (this.checkDepth >= CHECK_DEPTH_LIMIT) {
      throw new MingError([err('M4005', `表达式嵌套过深(>${CHECK_DEPTH_LIMIT} 层);提示:拆分嵌套结构或引入中间绑定`, e.span)]);
    }
    this.checkDepth++;
    try {
      return this.checkExprInner(e, ctx, expected, valuePos);
    } finally {
      this.checkDepth--;
    }
  }

  checkExprInner(e, ctx, expected, valuePos = false) {
    const binds = new Map();
    switch (e.nt) {
      case 'IntLit': {
        if (expected) {
          const r = resolveT(expected, binds);
          if (r?.k === 'int') {
            if (!intLitFits(e, r)) this.diags.push(err('M3002', `字面量 ${e.v} 超出 ${typeStr(r)} 的范围`, e.span));
            return { ...r };
          }
        }
        return tint(e.bits, e.signed);
      }
      case 'FloatLit': {
        if (expected) {
          const r = resolveT(expected, binds);
          if (r?.k === 'float') return { ...r };
        }
        return tfloat(e.bits);
      }
      case 'BoolLit': return T_BOOL;
      case 'StrLit': {
        for (const p of e.parts) {
          if (p.expr) {
            // v0.67(plan §4.6.7 切口 2):语境化探针——栈式保存/恢复,仅覆盖该插值
            // 表达式的检查窗口(嵌套插值各捕获各的)。信号:未解析名(cannotFindValue)
            // 与毒化绑定读取(切口 1 毒化标记)。
            const prevProbe = this.nameProbe;
            this.nameProbe = { name: false, poison: false };
            const t = this.checkExpr(p.expr, ctx);
            const probe = this.nameProbe;
            this.nameProbe = prevProbe;
            const r = resolveT(t, new Map());
            if (r?.k === 'untrusted') {
              // v0.61(ADR-002 §3.2 补丁 b):插值是洗白通道,对 Untrusted 静态拒绝
              // (不用 M3012 的通用 hint——它会误导用户改走同样被禁的 debug)。
              this.diags.push(err('M3050',
                `插值 \\{...} 不接受 ${typeStr(r)}:插值是洗白通道,污点值禁止转成净 str`,
                p.expr.span, CODE_HINTS.M3050));
            } else if (!isPrimitiveDisplay(r, binds)) {
              // v0.67(切口 2):根因是名字未解析/绑定毒化时,通用 debug 建议误导
              // (根因未修时 debug(同名) 仍错,快照 e19/e16;:1957 污点分支先例同款
              // 抑制模式)——改发中性 hint。真类型错(名字已解析)保留现 hint。
              const rootName = probe.name || probe.poison;
              const d = err('M3012', `插值 \\{...} 只支持 int/float/bool/str,实际是 ${typeStr(r)}`, p.expr.span,
                rootName ? '请先修正该值的名称/类型错误(根因见同表达式的更早诊断)。'
                         : '其他类型用 debug(x) 生成调试字符串,或为该类型实现 ToStr trait(fn to_str(self) -> str,见 GUIDE 泛型 impl 节)。');
              // v0.80(fix 扩面):包一层 debug(...)——既有 hint 的机械形态。守卫(应用后
              // 必消除):根因非名字错(rootName 置位时 debug(同名) 仍错,与 hint 抑制同判);
              // 表达式可机械重建(仅简单标识符——替换域 = 插值表达式 span,重建文本恰为
              // 绑定名);debug 的 'any' 位拒绝面排除(fn 值/Ptr/含 Untrusted——后者是
              // 洗白禁面 M3050;never/var 无法承诺消除);null 类型(子表达式已报根因)不给。
              if (!rootName && r && p.expr.nt === 'Ident'
                && r.k !== 'fn' && r.k !== 'ptr' && r.k !== 'never' && r.k !== 'var'
                && !typeContainsUntrusted(r)) {
                const fx = spanFix(p.expr.span, `debug(${p.expr.name})`);
                if (fx) d.fix = fx;
              }
              this.diags.push(d);
            }
          }
        }
        return T_STR;
      }
      case 'Ident': return this.checkIdent(e, ctx, expected);
      case 'Field': return this.checkField(e, ctx, expected);
      case 'Call': return this.checkCall(e, ctx, expected);
      case 'Index': {
        const baseT = this.checkExpr(e.base, ctx);
        const r = resolveT(baseT, new Map());
        const iT = this.checkExpr(e.index, ctx);
        // v1.0.0-rc.2(ADR-012 清单 1)污字节元素读解锁:Untrusted[Vec[u8]] 下标读
        // → Untrusted[i64](元素读即 i64 拓宽,不引入 Untrusted[u8] 载体;"校验 ≠ 净化",
        // 读取不构成洗白出口——提取出的字节仍是攻击者可控原始数据)。越界 M4003 消息与
        // 退出码 101 与净 Vec 同轨逐字(运行时擦除,同一求值路径);mut 元素写不做
        // (ADR-012 §8——checkPlace 索引赋值位维持 M3020)。
        if (r?.k === 'untrusted' && resolveT(r.el, new Map())?.k === 'vec') {
          if (!unify(iT, INT_TYPES.i64, new Map())) this.diags.push(err('M3002', `Vec 索引必须是 i64,实际是 ${typeStr(iT)}`, e.index.span));
          return mkUntrusted(INT_TYPES.i64);
        }
        if (r?.k === 'vec') {
          if (!unify(iT, INT_TYPES.i64, new Map())) this.diags.push(err('M3002', `Vec 索引必须是 i64,实际是 ${typeStr(iT)}`, e.index.span));
          return r.el;
        }
        if (r?.k === 'map') {
          if (!this.untrustedMismatchDiag(iT, r.kt, e.index.span, 'map 键类型不匹配')
            && !unify(iT, r.kt, new Map())) this.diags.push(err('M3002', `map 键类型是 ${typeStr(r.kt)},实际是 ${typeStr(iT)}`, e.index.span));
          return r.vt;
        }
        if (r?.k === 'str') {
          this.diags.push(err('M3020', 'str 不支持 [] 索引(UTF-8 语义歧义)', e.span,
            '用 s.get(i)(字符 Option)、s.chars() 或 s.slice_chars(a, b)。'));
          return T_STR;
        }
        if (r?.k === 'tuple') {
          this.diags.push(err('M3020', '元组不支持 [] 索引', e.span, '用 let (a, b) = t; 解构。'));
          return r.ts[0] ?? T_UNIT;
        }
        this.diags.push(err('M3020', `${typeStr(baseT)} 不支持下标索引`, e.span));
        return null;
      }
      case 'Unary': {
        // v0.40 修复:操作数是值位置(此前缺 valuePos → if 表达式操作数返回 unit)
        const t = this.checkExpr(e.expr, ctx, e.op === '!' ? T_BOOL : (expected && resolveT(expected, binds)?.k === 'float' ? expected : undefined), true);
        const r = resolveT(t, new Map());
        if (e.op === '!') {
          if (r?.k !== 'bool') this.diags.push(err('M3008', `"!" 要求 bool,实际是 ${typeStr(r)}`, e.expr.span));
          return T_BOOL;
        }
        if (r?.k === 'param') {
          this.diags.push(err('M3018', `泛型参数上不能做一元 "-" 运算(v0.1 泛型是参数化的)`, e.expr.span));
          return t;
        }
        // v0.56(A2):无符号取负在任何引擎都没有一致语义(wasm/C 回绕、tree 负值、
        // VM panic)——在类型层直接拒绝。先 "as i64" 再取负即可。
        if (r?.k === 'int' && !r.signed) {
          this.diags.push(err('M3008', `一元 "-" 不支持无符号整数 ${typeStr(r)}(无符号取负无意义;先 "as i64" 再取负)`, e.expr.span,
            '先转换为 i64 再取负:-(x as i64)。'));
          return t;
        }
        // v1.0.0-rc.2(ADR-012 §4.2)污标量取负传播对称:Untrusted[i64] → Untrusted[i64]
        // (污点只增不减;运行时擦除,与净侧同一求值路径)。
        if (r?.k === 'untrusted' && resolveT(r.el, new Map())?.k === 'int') return t;
        if (r?.k === 'int' || r?.k === 'float') return t;
        this.diags.push(err('M3008', `一元 "-" 要求数字类型,实际是 ${typeStr(r)}`, e.expr.span));
        return t;
      }
      case 'Await': {
        // v1.20.0(plan §16.1.4 A3 / §16.2,D1):await 的唯一语义 = Future[U] → U。
        // 操作数非 future(普通值、以及**非 async fn** 的返回值)→ M3002 编译期拒绝,
        // 消息体逐字含「\`await\` 的操作数必须是 \`async fn\` 返回的 future」——复用既有
        // M3002(ADR-027 §16.2 裁决:M3 段新码只为三条 ADR 判定留,M3002 足够)。
        // 有效果门禁:await 需要 async 效果(async fn 隐式具备;普通 fn 须显式 with async)。
        // 顺序:先判操作数形态再查效果——非 future 的 await 本身已无意义,效果缺失不双报。
        const t = this.checkExpr(e.expr, ctx, undefined, true);
        if (!t) return null; // 操作数本身已报根因(poisoned)——不级联第二条 M3002
        const r = resolveT(t, new Map());
        if (r?.k === 'future') {
          // 效果门禁:await 需要 async 效果。**但操作数本身是调用点时跳过本处检查**——
          // future 只能由 async fn 的调用产生,而那次调用的 checkEffects 已经要求 async
          // (签名 effects 里显式含 'async',见 resolveSigs/buildLocalFnSig),同一表达式
          // 再报一次 M3029 只是双报噪声。`let f = lift(1); await f;`(两处表达式)照旧各报。
          if (e.expr.nt !== 'Call') this.checkEffects(ctx, new Set(['async']), e.span);
          return r.el;
        }
        if (r?.k === 'never') return r; // 根因已报(毒化收敛,不级联)
        this.diags.push(err('M3002',
          `\`await\` 的操作数必须是 \`async fn\` 返回的 future,实际是 ${typeStr(t)}`,
          e.span));
        return null;
      }
      case 'Binary': return this.checkBinary(e, ctx, expected);
      case 'Range': {
        const lt = this.checkExpr(e.lo, ctx);
        const rt = this.checkExpr(e.hi, ctx, lt ?? undefined);
        const lr = resolveT(lt, new Map()), rr = resolveT(rt, new Map());
        if (lr?.k !== 'int' || !unify(lr, rr, new Map())) {
          this.diags.push(err('M3008', `区间两端必须是同宽度的整数,实际是 ${typeStr(lr)} 与 ${typeStr(rr)}`, e.span));
          return mkRange(INT_TYPES.i64);
        }
        return mkRange(lr);
      }
      case 'As': {
        // v0.39 修复:as 操作数是值位置(此前缺 valuePos → if 表达式操作数返回 unit)
        const t = this.checkExpr(e.expr, ctx, undefined, true);
        const target = this.resolveTypeAst(e.type, ctx.mod);
        const r = resolveT(t, new Map()), tr = resolveT(target, new Map());
        const numOk = (x) => x?.k === 'int' || x?.k === 'float';
        // v0.61(ADR-002 §3.2 补丁 b):as 是洗白通道(M3019 通道对 Untrusted 关闭),
        // 专用码 M3050 指向净化出口。
        if (r?.k === 'untrusted') {
          this.diags.push(err('M3050',
            `"as" 不接受 ${typeStr(r)}:as 是洗白通道;产出净 str 的唯一出口是 std.unstr.sanitize_path / sanitize_cli_path`,
            e.span, CODE_HINTS.M3050));
          return target;
        }
        if (!numOk(r) || !numOk(tr)) {
          this.diags.push(err('M3019', `"as" 只支持数值类型之间的转换:${typeStr(r)} → ${typeStr(tr)}`, e.span,
            r?.k === 'str' ? '字符串转数字用 s.parse_i64() / s.parse_f64()(返回 Result)' : '数字转字符串用 str(x)'));
          return target;
        }
        return target;
      }
      case 'PostQ': return this.checkPostQ(e, ctx);
      case 'If': return this.checkIf(e, ctx, expected, valuePos);
      case 'Match': return this.checkMatch(e, ctx, expected);
      case 'VecLit': return this.checkVecLit(e, ctx, expected);
      case 'MapLit': return this.checkMapLit(e, ctx, expected);
      case 'TupleLit': {
        if (e.elems.length === 0) return T_UNIT; // () 即 unit
        const ts = e.elems.map(x => this.checkExpr(x, ctx));
        const tt = mkTuple(ts);
        this.checkJoinNotStored(tt, new Map(), e.span, '作为元组成分');
        this.checkPtrPayload(tt, e.span, ctx, '元组成分'); // v0.54 审查 B3
        this.checkSlicePayload(tt, e.span, '元组成分'); // v0.87 ADR-009 S2
        return tt;
      }
      case 'StructLit': return this.checkStructLit(e, ctx);
      case 'Lambda': return this.checkLambda(e, ctx, expected);
      case 'BlockExpr': {
        // 块表达式出现在表达式位置(如 match 分支、闭包体)
        return this.checkBlock(e.block, ctx, expected ?? undefined);
      }
      case 'LoopExpr': {
        this.checkBlock(e.body, { ...ctx, inLoop: true }, T_UNIT);
        // v0.54 审查 B1:loop 内出现 break → 循环以 unit 结束(break 不携带值);
        // 只有完全无 break 的 loop 才是 never。此前恒返回 never,`let x: i64 = loop { break; }`
        // 会静默通过并把 unit 装进 i64。hasBreak 对 unsafe 块递归(见函数定义处)。
        return hasBreak(e.body) ? T_UNIT : T_NEVER;
      }
      default:
        this.diags.push(err('M2001', `未支持的表达式 ${e.nt}`, e.span));
        return null;
    }
  }

  checkIdent(e, ctx, expected) {
    const name = e.name;
    // 局部变量 / 本地函数(按词法最近层交错解析,v0.59-B3)
    const found = ctx.scope.lookupValue(name);
    if (found?.kind === 'var') {
      found.v.used = true;
      // v0.87(ADR-009 S2):Slice 捕获门禁——lambda 体内引用的 Slice 绑定若不在 lambda
      // 自己的作用域层内(沿 scope 链上溯、在 lambdaBase 层之前未命中),即闭包捕获 =
      // 逃逸词法块,M3051。Slice 类型稀有,非 Slice 绑定在此零开销(switch 单跳)。
      if (typeContainsSlice(resolveT(found.v.type, new Map()))) {
        let s = ctx.scope;
        let captured = false;
        for (; s; s = s.parent) {
          if (s.vars.has(name)) break;      // lambda 自身作用域层内的绑定 → 就地引用,放行
          if (s.lambdaBase) { captured = true; break; } // 到达 lambda 边界仍未命中 → 来自外层
        }
        if (captured) {
          this.diags.push(err('M3051',
            `Slice 视图不可逃逸当前块(线性约束):绑定 "${name}" 不可被闭包捕获(视图生命周期钉在词法块内)`,
            e.span, CODE_HINTS.M3051));
        }
      }
      // v0.67(切口 2):毒化绑定读取置位探针(合法 never 无标记,不置位)
      if (this.nameProbe && found.v.poisoned) this.nameProbe.poison = true;
      return found.v.type;
    }
    if (found?.kind === 'fn') {
      const localFn = found.sig;
      if (localFn.tparams?.length) {
        this.diags.push(err('M3048', `泛型本地函数 "${name}" 不能作为值使用(本地函数不做单态化)`, e.span));
        return null;
      }
      return mkFn(localFn.params.map(p => p.type), localFn.ret, new Set(localFn.effects ?? []));
    }
    // 模块级函数(当前模块,用户定义优先于内置)
    const entry = ctx.mod.items.get(name);
    if (entry?.kind === 'fn') {
      // v1.21(W2 审查):宿主端口**不可作为函数值**。端口分派发生在调用点
      // (HOSTCALL 需要端口名 + 实参编组规格),经函数值传递后落不到任何分派点,
      // 只能撞上合成桩 —— 那是"checker 说合法、运行时不可执行"的假诊断。
      // 拒绝面放在这里而非 checkCall:checkCall 对 Ident callee 走自己的分支,
      // 本分支只服务"当作值"的形态。
      if (entry.host === true) {
        this.diags.push(err('M3002',
          `宿主端口 "${name}" 不能作为函数值使用(只能直接调用或 await)`,
          e.span,
          `宿主端口的分派需要调用点的端口名与实参编组规格,经函数值传递后无法定位;
请写 "${name}(...)" 或 "await ${name}(...)".`));
        return null;
      }
      if (entry.sig.tparams.length) {
        this.diags.push(err('M3003', `泛型函数 "${name}" 作为值使用前需要确定类型参数`, e.span, '直接调用它,让类型从实参推断。'));
        return null;
      }
      const ft = mkFn(entry.sig.params.map(p => p.type), entry.sig.ret, new Set(entry.sig.effects ?? []));
      if (entry.extern) ft.extern = true; // v0.54:extern 函数值可接收 Ptr,不受 unsafe 块限制
      return ft;
    }
    if (entry?.kind === 'const') {
      return entry.rtype ?? null;
    }
    // 内置函数不能作为值
    if (BUILTIN_FNS[name]) {
      this.diags.push(err('M3001', `"${name}" 是内置函数,不能作为值传递`, e.span, '需要函数值时用闭包:(x) => ...。'));
      return null;
    }
    // prelude 变体别名
    if (PRELUDE_VARIANTS[name]) {
      const ctor = this.variantCtorType(PRELUDE_VARIANTS[name].enumName, PRELUDE_VARIANTS[name].variant, e.span);
      if (ctor.arity === 0) return ctor.enumT; // None 是完整值
      this.diags.push(err('M3005', `${name} 需要一个值:${name}(表达式)`, e.span));
      return null;
    }
    // 内置类型名 → 类型层(仅用于类型级函数,如 i64.max_value())
    if (PRIM_TYPES[name]) return { k: 'typename', prim: name };
    // std 根命名空间
    if (name === 'std') return { k: 'stdmod', name: 'std' };
    // 导入绑定单独出现 → 提示
    if (ctx.mod.imports.has(name)) {
      this.diags.push(err('M3001', `"${name}" 是模块绑定,需要以 "${name}.成员" 的方式使用`, e.span));
      return null;
    }
    this.cannotFindValue(name, e.span, ctx);
    return null;
  }

  variantCtorType(enumName, variantName, span) {
    if (enumName === 'Option') {
      const T = tvar();
      // v0.61:ps 指向载荷槽——callCtor 据此把实参与载荷 tvar 绑定(deepResolveT
      // 在构造处落定载荷类型;此前载荷 var 从不绑定,污点/类型事实会以 var 外流)。
      return { k: 'ctor', enumT: mkOpt(T), variant: variantName, tvars: [T], ps: [T], arity: variantName === 'None' ? 0 : 1 };
    }
    if (enumName === 'Result') {
      const T = tvar(), E = tvar();
      return { k: 'ctor', enumT: mkRes(T, E), variant: variantName, tvars: [T, E], ps: [variantName === 'Ok' ? T : E], arity: 1 };
    }
    this.diags.push(err('M3024', `未知枚举 "${enumName}"`, span));
    return null;
  }

  checkField(e, ctx, expected) {
    // base 的几种身份:局部变量 / 模块绑定 / 类型名
    const base = e.base;
    if (base.nt === 'Ident') {
      const name = base.name;
      // 局部变量优先(允许局部名遮蔽导入绑定)
      if (!ctx.scope.lookup(name)) {
        // std 根命名空间:std.math.pi() 无需 use
        if (name === 'std') {
          return { k: 'stdmod', name: e.name };
        }
        // 导入模块成员
        if (ctx.mod.imports.has(name)) {
          const imp = ctx.mod.imports.get(name);
          if (imp.std) {
            this.stdModuleMember(imp.std, e.name, e, ctx, expected);
            return null;
          }
          const entry = imp.local.items.get(e.name);
          if (!entry) {
            this.diags.push(err('M3001', `模块 ${name} 中没有 "${e.name}"(可见:${[...imp.local.items.keys()].filter(k => !k.startsWith('test:')).join(', ') || '无'})`, e.span));
            return null;
          }
          return this.moduleEntryValue(entry, e.name, e.span, imp.local, ctx, expected);
        }
        // 内置枚举名 → 变体构造器 Option.Some
        if (name === 'Option' || name === 'Result') {
          return this.variantCtorType(name, e.name, e.span);
        }
        // 用户枚举/结构体的变体(当前模块)
        const entry = ctx.mod.items.get(name);
        if (entry?.kind === 'enum') {
          const v = entry.decl.variants.find(x => x.name === e.name);
          if (!v) {
            this.diags.push(err('M3024', `枚举 ${name} 没有变体 "${e.name}"(有:${entry.decl.variants.map(x => x.name).join(', ')})`, e.span));
            return null;
          }
          const targs = entry.decl.tparams.map(() => tvar());
          const enumT = { k: 'enum', name: entry.decl.name, def: entry.decl, mod: ctx.mod, targs };
          // 零参变体是完整值;带参变体需要调用
          if (v.rtypes.length === 0) return enumT;
          return this.userVariantCtor(enumT, v, targs);
        }
      }
    }
    // 普通字段访问
    const baseT = this.checkExpr(base, ctx, undefined);
    const r = baseT ? resolveT(baseT, new Map()) : null;
    if (r?.k === 'struct') {
      const f = r.def.fields.find(x => x.name === e.name);
      if (!f) {
        this.diags.push(err('M3006', `结构体 ${r.name} 没有字段 "${e.name}"(有:${r.def.fields.map(x => x.name).join(', ') || '无'})`, e.span));
        return null;
      }
      return substTypes(f.rtype, r.def.tparams, r.targs);
    }
    if (r?.k === 'enum') {
      this.diags.push(err('M3006', '枚举值不能直接访问字段;用 match 解构', e.span));
      return null;
    }
    if (r?.k === 'typename') {
      return { k: 'typeobj', prim: r.prim }; // 交给 Call(类型级函数,如 i64.max_value())
    }
    if (r?.k === 'stdmod') {
      return { k: 'stdmod', name: e.name }; // std.math / std.io ...
    }
    if (r?.k === 'param') {
      this.diags.push(err('M3018', `泛型参数 ${r.name} 上没有字段访问(v0.1 泛型是参数化的)`, e.span));
      return null;
    }
    const d = err('M3006', `${typeStr(r)} 没有字段 "${e.name}"`, e.span);
    // v0.80(fix 扩面,快照 e15 高频缺口):Json 点字段访问 → x.get("f")。守卫(应用后
    // 必消除):接收者静态类型 Json;字段名简单标识符(Json 键字面量无需转义);替换域 =
    // 字段名 token(nameSpan)——".f" 变 ".get(\"f\")" 对任意接收者形态(链式/调用结果)
    // 均成立。应用后为 Option[Json] 投影(Json.get 签名)。结构体缺字段(无机械改名)/
    // 枚举(match 解构)/赋值位(checkPlace——Json 无字段写方法)不给。
    if (r?.k === 'json' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(e.name)) {
      const fx = spanFix(e.nameSpan, `get("${e.name}")`);
      if (fx) d.fix = fx;
    }
    this.diags.push(d);
    return null;
  }

  stdModuleMember(stdName, fnName, e, ctx, expected) {
    const m = STD_MODULES[stdName];
    const f = m.fns.find(x => x.name === fnName);
    if (!f) {
      this.diags.push(err('M3001', `std.${stdName} 中没有 "${fnName}"(有:${m.fns.map(x => x.name).join(', ')})`, e.span));
      return null;
    }
    return { k: 'builtinmod', mod: stdName, fn: f };
  }

  moduleEntryValue(entry, name, span, fromMod, ctx, expected) {
    if (entry.kind === 'fn') {
      if (!entry.pub) this.visDiag(entry, name, span, fromMod);
      if (entry.sig.tparams.length) {
        this.diags.push(err('M3003', `泛型函数 "${name}" 作为值使用前需要确定类型参数`, span));
        return null;
      }
      const ft = mkFn(entry.sig.params.map(p => p.type), entry.sig.ret, new Set(entry.sig.effects ?? []));
      if (entry.extern) ft.extern = true; // v0.54
      return ft;
    }
    if (entry.kind === 'enum') {
      if (!entry.pub) this.visDiag(entry, name, span, fromMod);
      return { k: 'typeref', entry, mod: fromMod };
    }
    if (entry.kind === 'struct') {
      if (!entry.pub) this.visDiag(entry, name, span, fromMod);
      return { k: 'typeref', entry, mod: fromMod };
    }
    this.diags.push(err('M3001', `"${name}" 不是值`, span));
    return null;
  }

  userVariantCtor(enumT, variantDecl, targs) {
    const sub = new Map(enumT.def.tparams.map((n, i) => [n, targs[i]]));
    const ps = variantDecl.rtypes.map(t => substTypes(t, enumT.def.tparams, sub));
    return { k: 'ctor', enumT, variant: variantDecl.name, ps, arity: ps.length };
  }

  checkCall(e, ctx, expected) {
    const callee = e.callee;

    // 1) 普通标识符调用(局部/本地函数 > 模块函数 > 内置 > prelude 变体)
    if (callee.nt === 'Ident') {
      const name = callee.name;
      // v0.59-B3:变量与本地函数按词法最近层交错解析(内层 fn 遮蔽外层 let/形参)
      const found = ctx.scope.lookupValue(name);
      if (found?.kind === 'var') {
        found.v.used = true;
        return this.callFnType(found.v.type, e, ctx, expected);
      }
      // 本地函数
      const localFn = found?.kind === 'fn' ? found.sig : null;
      if (localFn) {
        if (localFn.tparams?.length) {
          this.diags.push(err('M3048', `泛型本地函数 "${name}" 不能直接调用(本地函数不做单态化)`, callee.span));
          return null;
        }
        if (e.args.length !== localFn.params.length) {
          this.diags.push(err('M3005', `函数 "${name}" 需要 ${localFn.params.length} 个参数,得到 ${e.args.length}`, e.span));
        }
        const binds = new Map();
        const argTs = [];
        e.args.forEach((a, i) => {
          const t = this.checkExpr(a, ctx, localFn.params[i]?.type ?? undefined, true);
          argTs.push(t);
          if (localFn.params[i] && !this.untrustedMismatchDiag(t, localFn.params[i].type, a.span, `参数 #${i + 1}(${localFn.params[i].name})类型不匹配`)
            && !unify(t, localFn.params[i].type, binds)) {
            this.diags.push(err('M3002', `参数 #${i + 1}(${localFn.params[i].name})类型不匹配:期望 ${typeStr(localFn.params[i].type)},实际 ${typeStr(t, binds)}`, a.span));
          }
        });
        this.checkPtrArgs(e.args, argTs, ctx, `函数 "${name}"`); // v0.54
        this.checkSliceArgs(e.args, argTs, `本地函数 "${name}"`); // v0.87 ADR-009 S2
        this.checkEffects(ctx, localFn.effects, callee.span, null, name);
        this.checkEffectParamContainment(ctx, localFn, callee.span, name); // v1.9.0(ADR-021 §3)+ v1.11.0(ADR-022):三域
        return localFn.ret;
      }
      const entry = ctx.mod.items.get(name);
      if (entry?.kind === 'fn') return this.callUserFn(entry, e, ctx, expected);
      if (entry?.kind === 'const') {
        this.diags.push(err('M3021', `常量 "${name}" 不是函数,不能调用`, callee.span));
        return null;
      }
      if (BUILTIN_FNS[name]) return this.checkBuiltinCall(name, e, ctx);
      if (PRELUDE_VARIANTS[name]) {
        const ctor = this.variantCtorType(PRELUDE_VARIANTS[name].enumName, PRELUDE_VARIANTS[name].variant, callee.span);
        return this.callCtor(ctor, e, ctx);
      }
      // 不是值
      const t = this.checkIdent(callee, ctx);
      if (t) return this.callFnType(t, e, ctx, expected);
      return null;
    }

    // 2) 模块成员调用 math.sqrt(x) / geom.dist(p)
    if (callee.nt === 'Field') {
      const base = callee.base;
      // v0.58(B 审查 MINOR-1):基名被局部/参数变量遮蔽时,按局部值的方法调用解析
      // (与 compiler.js compileCall 的 !resolveLocalName 守卫、interp evalField 的
      // lookupVar-first 一致)。此前 checker 无条件走导入:`use std.str` + 局部
      // str: Vec[str] 时 checker 按 std.str.join 放行(并误报局部 str 未使用),
      // 引擎却按 Vec.join 执行 → checker/引擎静默分歧(math 同形态引擎 M4001)。
      // v0.59-B4:遮蔽面纳入本地函数(函数体内 fn math 遮蔽 use std.math;checker
      // 此前按导入解析,树引擎把 localfn 当接收者落 M4001 内部错误)。
      const baseBinding = base.nt === 'Ident' ? ctx.scope.lookupValue(base.name) : null;
      const baseShadowed = !!baseBinding;
      if (baseBinding?.kind === 'fn') {
        this.diags.push(err('M3015',
          `本地函数 "${base.name}" 不能作为模块/值接收者调用 ".${callee.name}"(本地函数遮蔽了同名导入或类型)`,
          callee.span,
          '本地函数是独立的函数值,没有模块成员或方法;改换本地函数名,或直接以函数调用形式使用。'));
        return null;
      }
      if (!baseShadowed && base.nt === 'Ident' && ctx.mod.imports.has(base.name)) {
        const imp = ctx.mod.imports.get(base.name);
        if (imp.std) {
          const f = this.stdModuleMember(imp.std, callee.name, callee, ctx, expected);
          if (!f) return null;
          return this.checkStdCall(f, e, ctx);
        }
        const entry = imp.local.items.get(callee.name);
        if (!entry) {
          this.diags.push(err('M3001', `模块 ${base.name} 中没有 "${callee.name}"`, callee.span));
          return null;
        }
        if (!entry.pub) this.visDiag(entry, callee.name, callee.span, imp.local);
        if (entry.kind === 'fn') return this.callUserFn(entry, e, ctx, expected);
        if (entry.kind === 'enum') {
          // geom.Shape.Circle(r) — 三段路径在此表示为 Field(Field(geom,Shape),Circle)
          const v = entry.decl.variants.find(x => x.name === callee.name);
          if (!v) { this.diags.push(err('M3024', `枚举 ${entry.decl.name} 没有变体 "${callee.name}"`, callee.span)); return null; }
          const targs = entry.decl.tparams.map(() => tvar());
          const enumT = { k: 'enum', name: entry.decl.name, def: entry.decl, mod: imp.local, targs };
          return this.callCtor(this.userVariantCtor(enumT, v, targs), e, ctx);
        }
        this.diags.push(err('M3001', `"${base.name}.${callee.name}" 不是可调用值`, callee.span));
        return null;
      }
      // 方法调用 recv.method(args)
      return this.checkMethodCall(callee, e, ctx, expected);
    }

    // 3) 其他表达式(闭包、fn 值)
    const ft = this.checkExpr(callee, ctx);
    return this.callFnType(ft, e, ctx, expected);
  }

  callUserFn(entry, e, ctx, expected) {
    const sig = entry.sig;
    const binds = new Map();
    // 效果传播:调用方必须声明被调方的全部效果(v1.20 起带被调名,M3059 消息用)
    this.checkEffects(ctx, sig.effects, e.callee.span, null, entry.decl.name);
    // v1.9.0(ADR-021 §3):fs 参数包含(裸名面通过后,参数化双方逐模式判定)
    this.checkEffectParamContainment(ctx, sig, e.callee.span, entry.decl.name);
    // 泛型:类型参数 → 推断变量(运行时擦除;参数上的操作由体内的 M3018 报告)
    const paramVars = sig.tparams.map(() => tvar());
    const paramMap = new Map(sig.tparams.map((n, i) => [n, paramVars[i]]));
    const argTs = [];
    for (let i = 0; i < e.args.length; i++) {
      const pt = i < sig.params.length ? substTypes(sig.params[i].type, sig.tparams, paramMap) : null;
      argTs.push(this.checkExpr(e.args[i], ctx, pt ?? undefined));
    }
    // v0.54:Ptr 实参传递门禁(extern 签名可接受 Ptr,不受块限制)
    this.checkPtrArgs(e.args, argTs, ctx, `函数 "${entry.decl.name}"`, !!entry.extern);
    this.checkSliceArgs(e.args, argTs, `函数 "${entry.decl.name}"`); // v0.87 ADR-009 S2
    if (e.args.length !== sig.params.length) {
      this.diags.push(err('M3005', `函数 "${entry.decl.name}" 需要 ${sig.params.length} 个参数,得到 ${e.args.length}`, e.span,
        sig.params.length ? `签名: ${entry.decl.name}(${sig.params.map(p => typeStr(p.type)).join(', ')})` : null));
      return sig.ret.k === 'unit' ? T_UNIT : null;
    }
    for (let i = 0; i < sig.params.length; i++) {
      const pt = substTypes(sig.params[i].type, sig.tparams, paramMap);
      if (!this.untrustedMismatchDiag(argTs[i], pt, e.args[i].span, `参数 #${i + 1}(${sig.params[i].name})类型不匹配`)
        && !unify(argTs[i], pt, binds)) {
        this.diags.push(err('M3002', `参数 #${i + 1}(${sig.params[i].name})类型不匹配:期望 ${typeStr(pt, binds)},实际 ${typeStr(argTs[i], binds)}`, e.args[i].span));
      }
    }
    // bound 检查:每个 [T: Trait] 的实参必须实现该 trait
    for (const b of sig.bounds ?? []) {
      const idx = sig.tparams.indexOf(b.name);
      if (idx === -1) continue;
      const targ = resolveT(paramVars[idx], binds);
      if (targ) this.boundSatisfied(targ, b.trait, ctx, e.span);
    }
    // v0.46(M3041):调用点静态契约校验——全部实参为整数字面量时,代入 requires 求值
    if (sig.tparams.length === 0) this.checkRequiresAtCallSite(entry, e, sig);
    const ret = substTypes(sig.ret, sig.tparams, paramMap);
    const resolved = resolveT(ret, binds);
    return resolved ?? ret;
  }

  // v0.46(M3041,Jenny 反例风格):字面量实参代入 requires,静态可判定即编译期报错。
  // v0.55:全部实参为字面量时仍走本路径(行为逐字不变);否则尝试线性实参路径(见下)。
  checkRequiresAtCallSite(entry, e, sig) {
    const req = entry.decl.requires;
    if (!req?.expr) return;
    const litOf = (a) => {
      if (a?.nt === 'IntLit' && a.bits === 64 && typeof a.v === 'bigint') return a.v;
      // 负字面量解析为 Unary(-IntLit)
      if (a?.nt === 'Unary' && a.op === '-' && a.expr?.nt === 'IntLit' && a.expr.bits === 64 && typeof a.expr.v === 'bigint') return -a.expr.v;
      return undefined;
    };
    const binds = new Map();
    for (let i = 0; i < sig.params.length; i++) {
      const v = litOf(e.args[i]);
      if (v === undefined) { this.checkRequiresLinearAtCallSite(entry, e, sig, req); return; } // v0.55:字面量路径不可用 → 线性实参路径
      binds.set(sig.params[i].name, v);
    }
    const r = this.evalContractExpr(req.expr, binds);
    if (!r.ok) return;
    if (r.v === true) { this.noteCallRequires(entry, 'proven'); return; }
    if (r.v !== false) return; // 非 bool 形态(类型错误另有诊断)→ 不做契约判定
    this.noteCallRequires(entry, 'violated');
    const parts = [];
    for (const [n, v] of binds) parts.push(`${n} = ${v}`);
    this.diags.push(err('M3041',
      `调用点静态违反契约:实参使 requires 不成立(反例:${parts.join(', ')})${req.msg ? ';' + req.msg : ''}`,
      e.span, '调整实参以满足前置条件;该错误在运行时本会以 M4015 出现。'));
  }

  // ========== v0.55(任务 1 + 2):跨函数契约摘要 + 调用点线性前置条件证明 ==========
  // 阶段 1:摘要表建立(不消费 ensures)与 M3041 的线性实参扩展。
  // 阶段 2(任务 3 + 4):调用点后置条件假设 —— 被调 requires 完整且当前假设下可证时,
  //   把已证 ensures 代入实参、result 绑定本调用独有的 fresh 符号加入当前假设集;
  //   无摘要/环/requires 不完整/实参非线性 → 结果变量 unknown(依赖它的表达式不参与证明)。
  //   该假设集供 M3042(checkEnsuresStatically)与摘要 post 证明(provenPostFor)共用。
  // 硬门槛:不得误报 —— 任何不可线性化/不可编码/未证明一律静默;
  // 字面量路径(上面的 checkRequiresAtCallSite 主体)逐字不变。

  // 契约表达式 → 线性约束合取(差分约束可编码形态)。
  //   && 拆合取;叶子限 == / < / <= / > / >= 且两侧可经 linOfExpr 线性化;
  //   BoolLit true 是空合取;|| / != / ! / % / 位运算 / 函数调用(len 等)/ 常量引用 → null。
  // null = 不完整:调用方不得把它当作完整前置条件(摘要 ensures 也因此不采用)。
  contractToLinearConj(ast, varMap) {
    if (!ast) return [];
    const leaves = [];
    const collect = (e) => {
      if (e?.nt === 'Binary' && e.op === '&&') { collect(e.l); collect(e.r); return; }
      leaves.push(e);
    };
    collect(ast);
    const out = [];
    for (const leaf of leaves) {
      if (leaf?.nt === 'BoolLit' && leaf.v === true) continue;
      if (leaf?.nt !== 'Binary' || !['==', '<', '<=', '>', '>='].includes(leaf.op)) return null;
      const l = this.linOfExpr(leaf.l, varMap);
      const r = this.linOfExpr(leaf.r, varMap);
      if (!l || !r) return null;
      out.push({ lhs: l, op: leaf.op, rhs: r });
    }
    return out;
  }

  // requires → 差分约束假设集(只取可编码合取叶子;跳过 = 削弱假设,只漏证不误证)。
  requiresAssumptions(expr, varForms) {
    if (!expr) return [];
    const out = [];
    const collect = (e) => {
      if (e?.nt === 'Binary' && e.op === '&&') { collect(e.l); collect(e.r); return; }
      if (e?.nt !== 'Binary' || !['==', '<', '<=', '>', '>='].includes(e.op)) return;
      const l = this.linOfExpr(e.l, varForms);
      const r = this.linOfExpr(e.r, varForms);
      if (!l || !r) return;
      out.push({ lhs: l, op: e.op, rhs: r });
    };
    collect(expr);
    return out;
  }

  // 线性形式代入:把 form 中的变量 x 按 sub 替换为线性形式(缺省变量保留)。
  substLinearForm(form, sub) {
    const out = { coeffs: new Map(), c: form.c };
    for (const [k, cf] of form.coeffs) {
      const r = sub.get(k);
      if (r) {
        const t = linMulConst(r, cf);
        out.c += t.c;
        for (const [kk, vv] of t.coeffs) {
          const nv = (out.coeffs.get(kk) ?? 0n) + vv;
          if (nv === 0n) out.coeffs.delete(kk); else out.coeffs.set(kk, nv);
        }
      } else {
        const nv = (out.coeffs.get(k) ?? 0n) + cf;
        if (nv === 0n) out.coeffs.delete(k); else out.coeffs.set(k, nv);
      }
    }
    return out;
  }

  // v0.55(任务 3):调用表达式的线性结果形式 + 调用后置条件注入。
  // ctx = {summaries, assumptions, calls, symCounter}(walkLinearBody 在启用摘要时建立)。
  // 采用条件(缺一不可,否则返回 null = 结果 unknown,依赖它的表达式不参与证明):
  //   1) 被调是本模块摘要表内的纯函数(非环;ensures 非 null 且有约束);
  //   2) 实参个数匹配且全部可线性化(嵌套调用逐层解析);
  //   3) 被调 requires 完整(摘要 requires 非 null)且每一条在当前假设下可证
  //      —— 绝不假设未证明的前置条件(不可证 → 不采用 ensures)。
  // 采用时:result 绑定本调用独有的 fresh 符号(遍历序编号,不与入口符号/其他调用冲突),
  //   把 ensures 的线性约束按「形参 → 实参形式;result → fresh 符号」代入加入假设集。
  resolveCallLinear(node, varForms, ctx) {
    if (!ctx) return null;
    const callee = node.callee;
    if (callee?.nt !== 'Ident') return null; // 高阶/方法/闭包调用无摘要
    const sum = ctx.summaries?.get(callee.name);
    if (!sum || sum.noSummary || sum.ensures === null || sum.requires === null) return null;
    const params = sum.params ?? [];
    if (!Array.isArray(node.args) || node.args.length !== params.length) return null;
    if (sum.ensures.length === 0) return null; // 无后置条件 → 结果无约束,按 unknown 处理
    const argForms = [];
    for (const a of node.args) {
      const f = this.linOfExpr(a, varForms, undefined, ctx);
      if (!f) return null; // 实参非线性 → 结果 unknown(不得凭空假设)
      argForms.push(f);
    }
    // 3) 前置条件门控:requires 完整且当前路径可证
    const sub = new Map();
    for (let i = 0; i < params.length; i++) sub.set(params[i], argForms[i]);
    for (const c of sum.requires) {
      const goal = { lhs: this.substLinearForm(c.lhs, sub), op: c.op, rhs: this.substLinearForm(c.rhs, sub) };
      if (proveImplication(ctx.assumptions, goal).kind !== 'proven') return null;
    }
    // 后置条件采用:result → fresh 符号(每次调用独立)
    const sym = CALL_RESULT_SYM_PREFIX + (ctx.symCounter++);
    const subResult = new Map(sub);
    subResult.set('result', { coeffs: new Map([[sym, 1n]]), c: 0n });
    for (const c of sum.ensures) {
      ctx.assumptions.push({
        lhs: this.substLinearForm(c.lhs, subResult),
        op: c.op,
        rhs: this.substLinearForm(c.rhs, subResult),
      });
    }
    ctx.calls.push({ node, sym });
    return { coeffs: new Map([[sym, 1n]]), c: 0n };
  }

  // v0.55 修复(B1):直线体分析的共享"纯表达式"判定。
  // 非直线 = 出现控制流节点(If/Match/BlockExpr/Loop/LoopExpr/Lambda)或
  //   Return/Assign/Break/Continue/FnStmt 等语句节点(含嵌套;分支体/闭包体不保证执行)。
  // 线性分析只能穿透纯表达式;遇到非直线表达式必须停止后续线性分析(已收集的结果保留),
  // 否则会把分支内的赋值/返回当作直线路径,造成摘要采用错误后置条件或误报 M3041/M3042/M3045。
  exprIsLinear(e) {
    if (!e || typeof e.nt !== 'string') return true;
    // C1(plan §26.1):叶子快路径 —— 大函数(50k 语句)检查时本函数被反复调用
    // (实测 400k 次 / 150k 唯一节点),Ident/IntLit 等叶子占绝大多数;此前对叶子也走
    // Object.keys+递归框架(每节点分配键数组)。叶子直接返回 true,语义逐字不变。
    // (WeakMap/Symbol 记忆实测更慢:节点哈希/隐藏类变更开销 > Object.keys,故只用快路径。)
    switch (e.nt) {
      case 'If': case 'Match': case 'BlockExpr': case 'Loop': case 'LoopExpr':
      case 'Lambda': case 'FnStmt': case 'Return': case 'Assign':
      case 'Break': case 'Continue': case 'While': case 'For':
      case 'UnsafeBlock': case 'SyncScopeBlock':
        return false;
      // 叶子字面量/标识符无子表达式(回调/插值等非叶子类型仍走通用遍历)
      case 'Ident': case 'IntLit': case 'FloatLit': case 'BoolLit':
        return true;
      default: break;
    }
    for (const k of Object.keys(e)) {
      if (k === 'span' || k === 'docs') continue;
      const v = e[k];
      if (Array.isArray(v)) {
        for (const x of v) if (x && typeof x === 'object' && !this.exprIsLinear(x)) return false;
      } else if (v && typeof v === 'object' && !this.exprIsLinear(v)) {
        return false;
      }
    }
    return true;
  }

  // v0.55 修复(B1):直线语句判定(三处 walker 共用)。只有
  //   Let(PIdent) / Assign(Ident 目标) / ExprStmt(纯表达式) / Return(纯返回值)
  // 允许线性分析;其余语句(控制流/循环/unsafe/局部 fn/元组模式声明等)一律非直线。
  // 复合赋值的线性转移由 walkLinearBody 处理(其余 op 在 walker 内放弃)。
  stmtIsLinear(st) {
    if (!st || typeof st.nt !== 'string') return false;
    switch (st.nt) {
      case 'Return': return !st.value || this.exprIsLinear(st.value);
      case 'Let': return st.pat?.nt === 'PIdent' && this.exprIsLinear(st.init);
      case 'Assign': return st.target?.nt === 'Ident' && this.exprIsLinear(st.value);
      case 'ExprStmt': return this.exprIsLinear(st.expr);
      default: return false;
    }
  }

  // 直线体线性符号执行(与 M3042 checkEnsuresStatically 同口径):
  //   语句仅 Let(PIdent) / Assign(Ident) / ExprStmt / Return;参数为 i64 时以自身符号起步;
  //   Let/Assign 更新变量形式,形式不可计算 → abort;Return/块尾产出返回形式。
  // onCall(callNode, state):在每个被求值的调用表达式处回调(供调用点上下文收集);
  //   只下钻无条件求值的表达式白名单 —— 不下钻 If/Match/Lambda/BlockExpr 等。
  // v0.55(任务 3):opts.summaries(Map<name, summary>)存在时启用调用后置条件解析 ——
  //   纯函数调用结果可绑定为 fresh 符号(res$N,遍历序编号),并采用被调已证 ensures;
  //   opts.assumptions 为初始假设集(函数入口的 requires 归一化)。返回增加 assumptions
  //   (含调用后置的最终假设集)与 calls(已采用后置的调用点记录,信息性)。
  // 返回 { returns:[{form,span}], aborted, varForms, paramNames, paramsAssigned, assumptions, calls }。
  walkLinearBody(entry, onCall, opts = {}) {
    const d = entry.decl;
    const sig = entry.sig;
    const varForms = new Map();
    const paramNames = new Set();
    for (const p of sig.params) {
      if (p.type?.k === 'int' && p.type.bits === 64 && p.type.signed) {
        varForms.set(p.name, { coeffs: new Map([[p.name, 1n]]), c: 0n });
        paramNames.add(p.name);
      }
    }
    const ctx = opts.summaries
      ? { summaries: opts.summaries, assumptions: [...(opts.assumptions ?? [])], calls: [], symCounter: 0 }
      : null;
    const out = {
      returns: [], aborted: false, varForms, paramNames, paramsAssigned: false,
      assumptions: ctx ? ctx.assumptions : [], calls: ctx ? ctx.calls : [],
    };
    const lin = (e) => this.linOfExpr(e, varForms, undefined, ctx);
    const noteAssign = (name) => { if (paramNames.has(name)) out.paramsAssigned = true; };
    const descend = (e) => {
      if (!e || typeof e.nt !== 'string') return;
      if (!this.exprIsLinear(e)) return; // v0.55 修复(B1):控制流/赋值表达式不下钻
      switch (e.nt) {
        case 'Unary': descend(e.expr); return;
        case 'Binary':
          // v0.55 修复(B2):&&/|| 只下钻左侧(左侧必求值;右侧条件求值,
          // 不能当作无条件调用点;右侧调用保守不收集)
          descend(e.l);
          if (e.op !== '&&' && e.op !== '||') descend(e.r);
          return;
        case 'Call':
          if (onCall && e.callee?.nt === 'Ident') onCall(e, out);
          descend(e.callee);
          for (const a of e.args ?? []) descend(a);
          return;
        case 'Field': descend(e.base); return;
        case 'Index': descend(e.base); descend(e.index); return;
        case 'As': case 'PostQ': descend(e.expr); return;
        case 'StrLit': for (const p of e.parts ?? []) if (p.expr) descend(p.expr); return;
        case 'VecLit': case 'TupleLit': for (const x of e.elems ?? []) descend(x); return;
        case 'MapLit': for (const en of e.entries ?? []) { descend(en.k); descend(en.v); } return;
        case 'StructLit': for (const f of e.fields ?? []) descend(f.value); return;
        case 'Range': descend(e.lo); descend(e.hi); return;
        default: return; // If/Match/BlockExpr/Lambda:条件/分支求值不做线性假设
      }
    };
    const walk = (block) => {
      for (const st of block.stmts) {
        // v0.55 修复(B1):非直线语句(含 ExprStmt 包裹的 If/Match/BlockExpr/Loop 等)
        // → 停止后续线性分析;之前已收集的返回/调用保持。
        if (!this.stmtIsLinear(st)) { out.aborted = true; return; }
        if (st.nt === 'Return') {
          descend(st.value);
          const f = st.value ? lin(st.value) : null;
          if (f) out.returns.push({ form: f, span: st.span ?? block.span });
          else out.aborted = true;
          return; // return 后不可达,停止本块(M3042 同口径)
        }
        if (st.nt === 'Let' && st.pat?.nt === 'PIdent') {
          descend(st.init);
          // v0.67(切口 1 路径 a 随带):`let x;`(缺初始化)此前在 lin(null) 崩溃
          // (TypeError 而非诊断,基线即现);缺初始化本就非直线体 → 按放弃口径处理。
          const f = st.init ? lin(st.init) : null;
          if (!f) { out.aborted = true; return; }
          noteAssign(st.pat.name); // 同块重绑定形参(防御;正常会先报重复声明)
          varForms.set(st.pat.name, f);
          continue;
        }
        if (st.nt === 'Assign' && st.target?.nt === 'Ident') {
          descend(st.value);
          noteAssign(st.target.name);
          const cur = varForms.get(st.target.name);
          if (st.op === '=') {
            const f = lin(st.value);
            if (!f || !cur) { out.aborted = true; return; }
            varForms.set(st.target.name, f);
            continue;
          }
          // v0.55 修复(M6):i64 常量复合赋值的线性转移(+=-=*= 常量);
          // 其余复合 op / 非常量右值 / 未追踪变量 → 放弃后续(不误报)。
          if (!['+=', '-=', '*='].includes(st.op) || !cur) { out.aborted = true; return; }
          const rhs = lin(st.value);
          if (!rhs || !linIsConst(rhs)) { out.aborted = true; return; }
          const next = st.op === '*='
            ? linMulConst(cur, rhs.c)
            : linAdd(cur, rhs, st.op === '+=' ? 1n : -1n);
          varForms.set(st.target.name, next);
          continue;
        }
        if (st.nt === 'ExprStmt') { descend(st.expr); continue; }
        // 其余语句在上面的 stmtIsLinear 已拒绝;此处为防御性兜底。
        out.aborted = true;
        return;
      }
      if (!out.aborted && block.tail) {
        descend(block.tail);
        const f = lin(block.tail);
        if (f) out.returns.push({ form: f, span: block.tail.span ?? block.span });
        else out.aborted = true;
      }
    };
    walk(d.body);
    return out;
  }

  // 摘要的 ensures 预证:与 M3042 相同的直线体符号执行 + 本函数可编码 requires 为假设,
  // 证明 ensures 每条合取叶子在返回点成立。返回约束以「形参名 + result 符号」表示
  // (不把 result 代换成返回形式 —— 摘要必须保留 result 与形参的关系供调用点代入)。
  // v0.55 阶段 2:calleeSummaries = 拓扑序上已算出的被调摘要;直线段内的调用按
  //   resolveCallLinear 的门控采用被调已证 ensures(requires 完整且可证才采用),
  //   返回形式因此可依赖调用结果符号(res$N)。
  // null = 不证明/不可编码/非直线体/非 i64 面 → 摘要不采用(调用方不得假设)。
  provenPostFor(entry, calleeSummaries = new Map()) {
    const d = entry.decl;
    const sig = entry.sig;
    if (!d.ensures?.expr || !d.body || !sig) return null;
    if ((sig.effects?.size ?? 0) > 0) return null; // 纯函数(阶段 1 范围)
    if (sig.ret?.k !== 'int' || sig.ret.bits !== 64 || !sig.ret.signed) return null;
    for (const p of sig.params) {
      if (p.type?.k !== 'int' || p.type.bits !== 64 || !p.type.signed) return null;
    }
    if (sig.params.some(p => p.name === 'result')) return null; // 形参名与 result 符号冲突 → 放弃
    const paramNames = new Set(sig.params.map(p => p.name));
    // 假设集 = 本函数可编码 requires(跳过不可编码叶子只会削弱证明前提)+ 被调后置条件
    const paramForms = new Map();
    for (const pn of paramNames) paramForms.set(pn, { coeffs: new Map([[pn, 1n]]), c: 0n });
    const walked = this.walkLinearBody(entry, null, {
      summaries: calleeSummaries,
      assumptions: this.requiresAssumptions(d.requires?.expr, paramForms),
    });
    if (walked.returns.length === 0) return null;
    const retForm = walked.returns[0].form;
    // 返回形式只能依赖形参 + 本次证明的调用结果符号(不得引入其他未知变量)
    for (const k of retForm.coeffs.keys()) {
      if (!paramNames.has(k) && !k.startsWith(CALL_RESULT_SYM_PREFIX)) return null;
    }
    // ensures 以「形参 + result」符号线性化
    const ensMap = new Map();
    for (const pn of paramNames) ensMap.set(pn, { coeffs: new Map([[pn, 1n]]), c: 0n });
    ensMap.set('result', { coeffs: new Map([['result', 1n]]), c: 0n });
    const constraints = this.contractToLinearConj(d.ensures.expr, ensMap);
    if (!constraints) return null;
    const assumptions = walked.assumptions;
    // 假设集自相矛盾 = 前置条件不可达 → 该函数的后置条件不作为摘要(保守)
    if (solveDiffConstraints(assumptions).kind === 'unsat') return null;
    const sub = new Map([['result', retForm]]);
    for (const c of constraints) {
      const goal = { lhs: this.substLinearForm(c.lhs, sub), op: c.op, rhs: this.substLinearForm(c.rhs, sub) };
      if (proveImplication(assumptions, goal).kind !== 'proven') return null;
    }
    return constraints;
  }

  // 函数体内的直接调用边(声明序去重;只保留本模块 fn —— 导入/std/方法/闭包动态调用
  // 不是本模块摘要表的图节点)。闭包体与局部 fn 体不在此刻求值,不作为直接边。
  collectCalls(node, mod) {
    const out = [];
    const seen = new Set();
    const walk = (n) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) { for (const x of n) walk(x); return; }
      if (typeof n.nt === 'string') {
        if (n.nt === 'Call' && n.callee?.nt === 'Ident') {
          const nm = n.callee.name;
          const callee = mod.items.get(nm);
          if (callee?.kind === 'fn' && !callee.extern && !seen.has(nm)) { seen.add(nm); out.push(nm); }
        }
        if (n.nt === 'Lambda' || n.nt === 'FnStmt') return;
      }
      for (const k of Object.keys(n)) {
        if (k === 'span' || k === 'docs') continue;
        const v = n[k];
        if (v && typeof v === 'object') walk(v);
      }
    };
    walk(node);
    return out;
  }

  // 任务 1:按模块建立摘要表(在 M3042 遍之前调用一次)。范围 = 纯函数、i64 形参/返回、
  // 非泛型、非 extern;其余函数不进表(调用方视为"无摘要",不得假设其 ensures)。
  // v0.55 阶段 2:post 不再由 checker 独立预证,而是把 provenPostFor 作为第三参交给
  //   computeSummaries —— 它按拓扑序调用,回调拿到已算出的被调摘要,于是 post 的证明
  //   可以假设"已证被调 ensures"(requires 完整且当前路径可证才采用),形成链式证明。
  // v0.56(#32):无任何 requires/ensures 的模块跳过摘要表构建——M3042/M3041/调用点后置
  //   假设与 --proof-report 摘要都只消费带契约的函数;空表与现行为等价(报告不再为
  //   无契约模块列出 "requires=无 ensures=无" 行)。调用点线性上下文(依赖实参而非契约)
  //   保持不变,见 checkBodies。
  buildSummaries(mod) {
    let hasContract = false;
    for (const [, entry] of mod.items) {
      if (entry.kind !== 'fn') continue;
      if (entry.decl?.requires || entry.decl?.ensures) { hasContract = true; break; }
    }
    if (!hasContract) {
      const empty = new Map();
      this.summariesByMod.set(mod, empty);
      return empty;
    }
    const fns = [];
    const entryByName = new Map();
    for (const [, entry] of mod.items) {
      if (entry.kind !== 'fn' || entry.poisoned || entry.extern) continue;
      if (!entry.decl.body || entry.decl.nt === 'ExternFnDecl') continue;
      // v1.21:宿主端口声明同样不进摘要表(体为合成桩,无 Ming 侧语义可摘;签名含
      // host/async 效果本就被上方纯函数过滤拦下,此处显式拒以免将来放宽纯性口径漏进)。
      if (entry.decl.nt === 'HostFnDecl') continue;
      const sig = entry.sig;
      if (!sig || sig.tparams.length > 0) continue;
      if ((sig.effects?.size ?? 0) > 0) continue; // 纯函数
      if (sig.ret?.k !== 'int' || sig.ret.bits !== 64 || !sig.ret.signed) continue;
      let allI64 = true;
      for (const p of sig.params) {
        if (p.type?.k !== 'int' || p.type.bits !== 64 || !p.type.signed) { allI64 = false; break; }
      }
      if (!allI64) continue;
      // v0.75:collectCalls 只读下钻整棵函数体(泛 Object.keys 递归),在深度守卫运行之前
      // ——裸崩以静默放弃兜底(本遍设计合同"失败一律静默");真有深链随后 checkFnBody
      // 守卫报 M4005,摘要缺失不影响诊断结论。
      let calls;
      try {
        calls = this.collectCalls(entry.decl.body, mod);
      } catch (e) {
        if (!(e instanceof RangeError)) throw e;
        calls = [];
      }
      fns.push({
        name: entry.decl.name,
        params: sig.params.map(p => ({ name: p.name, type: p.type })),
        requires: entry.decl.requires?.expr ?? null,
        ensures: entry.decl.ensures?.expr ?? null,
        calls,
      });
      entryByName.set(entry.decl.name, entry);
    }
    const summaries = computeSummaries(
      fns,
      (ast, varMap) => this.contractToLinearConj(ast, varMap),
      (fn, calleeSummaries) => {
        // 防御:摘要回调内的任何异常都不得影响既有检查(失败 = 不采用该 ensures)
        const e = entryByName.get(fn.name);
        if (!e) return null;
        try { return this.provenPostFor(e, calleeSummaries); } catch { return null; }
      },
    );
    this.summariesByMod.set(mod, summaries);
    return summaries;
  }

  // v0.55 阶段 3:调用点 requires 判定统计(entry = 被调函数;kind = 'proven'|'violated')。
  // 只统计被静态判定过的调用点:字面量路径可判定真/假;线性路径可证满足或可证违反。
  noteCallRequires(entry, kind) {
    if (!entry) return;
    let st = this.callStats.get(entry);
    if (!st) { st = { proven: 0, violated: 0 }; this.callStats.set(entry, st); }
    st[kind] += 1;
  }

  // v0.55 阶段 3(--proof-report 摘要):汇总每个可摘要函数的契约状态与调用点统计。
  // 数据全部来自阶段 1/2 已建立的 this.summariesByMod 与本次检查累积的 this.callStats
  // (不重复计算证明)。顺序 = 模块加载序 + 声明序,确定性。
  //   requires_present/requires_complete: 有 requires 子句 / 且全部叶子可线性编码
  //   ensures_present/ensures_proven:     有 ensures 子句 / 且已证并作为摘要采用
  //   calls_proven/calls_violated:        该函数被调用时 requires 可证满足/可证违反的次数
  buildSummaryReport() {
    const out = [];
    for (const mod of this.modules) {
      const summaries = this.summariesByMod.get(mod);
      if (!summaries) continue;
      for (const [, entry] of mod.items) {
        if (entry.kind !== 'fn' || entry.poisoned || entry.extern) continue;
        const sum = summaries.get(entry.decl.name);
        if (!sum) continue; // 非纯 i64 面 / 泛型 / extern:无契约摘要
        const st = this.callStats.get(entry) ?? { proven: 0, violated: 0 };
        out.push({
          file: entry.decl.span?.file ?? mod.file,
          abs: mod.absPath, // v0.56(B1):报告去重键的成分(展示路径可跨目录同名)
          fn: entry.decl.name,
          requires_present: entry.decl.requires != null,
          requires_complete: sum.requires !== null,
          ensures_present: entry.decl.ensures != null,
          ensures_proven: sum.ensures !== null,
          calls_proven: st.proven,
          calls_violated: st.violated,
        });
      }
    }
    return out;
  }

  // 任务 2 的上下文:为直线段内每个 Call 节点记录实参线性形式与当前假设集。
  // 假设集 = 本函数可编码 requires(被跳过的叶子只削弱假设)。任一形参被重赋值后不再使用
  // 假设集(保守:requires 说的是入口值;虽然变量形式仍以入口符号表示,放弃假设只会漏证)。
  buildCallSiteLinear(entry) {
    const d = entry.decl;
    if (!d?.body || d.nt === 'ExternFnDecl' || !entry.sig) return;
    // v1.21:宿主端口声明不参与调用点线性证明(体为合成桩;契约本身已被 M3043 拒绝)
    if (d.nt === 'HostFnDecl') return;
    const paramForms = new Map();
    for (const p of entry.sig.params) {
      if (p.type?.k === 'int' && p.type.bits === 64 && p.type.signed) {
        paramForms.set(p.name, { coeffs: new Map([[p.name, 1n]]), c: 0n });
      }
    }
    const baseAssumptions = this.requiresAssumptions(d.requires?.expr, paramForms);
    // 假设集自相矛盾(负环)= 当前函数不可达 → 不做线性调用点证明(与 M3045 对
    // requires 不可达函数的处理同口径;避免对死代码报 M3041)。
    if (solveDiffConstraints(baseAssumptions).kind !== 'sat') return;
    this.walkLinearBody(entry, (callNode, st) => {
      const argForms = [];
      for (const a of callNode.args ?? []) {
        const f = this.linOfExpr(a, st.varForms);
        if (!f) return; // 任一实参非线性 → 整个调用放弃(交给运行时 M4015)
        argForms.push(f);
      }
      this.callSiteLinear.set(callNode, {
        argForms,
        // v0.55 修复(B3):反例构造需要调用方上下文 —— 可编码 requires 假设 +
        // 原始 requires 表达式(用于按完整 requires 过滤反例,与 M3045 同口径)。
        assumptions: st.paramsAssigned ? [] : baseAssumptions,
        requiresExpr: d.requires?.expr ?? null,
      });
    });
  }

  // M3041 线性实参路径(v0.55):实参线性形式代入被调 requires 的线性约束,以当前函数
  // 假设集证明"违反条件";可证违反 → M3041 + 被调参数小值反例;不可证 → 静默。
  // 范围:被调可为任意 fn(效果不限制 M3041),全 i64 形参、非泛型、非 extern、
  // 实参个数匹配且全部可线性化;requires 必须完整可编码(任一叶子不可编码 → 整条静默)。
  checkRequiresLinearAtCallSite(entry, e, sig, req) {
    if (entry.extern) return;
    if ((sig.tparams?.length ?? 0) > 0) return; // 泛型:类型擦除,直接跳过
    if (e.args.length !== sig.params.length) return;
    for (const p of sig.params) {
      if (p.type?.k !== 'int' || p.type.bits !== 64 || !p.type.signed) return; // 仅全 i64 形参
    }
    const st = this.callSiteLinear.get(e);
    if (!st || st.argForms.length !== sig.params.length) return;
    const paramForms = new Map();
    for (const p of sig.params) paramForms.set(p.name, { coeffs: new Map([[p.name, 1n]]), c: 0n });
    const constraints = this.contractToLinearConj(req.expr, paramForms);
    if (!constraints || constraints.length === 0) return; // 不完整/空 requires → 静默
    const sub = new Map();
    for (let i = 0; i < sig.params.length; i++) sub.set(sig.params[i].name, st.argForms[i]);
    const assumptions = st.assumptions;
    let allProven = true; // v0.55 阶段 3:全部叶子在假设集下可证满足 → 调用点 proven
    for (const c of constraints) {
      const lhs = this.substLinearForm(c.lhs, sub);
      const rhs = this.substLinearForm(c.rhs, sub);
      // 违反条件 = 该叶子的取反(整数语义):<= → >;< → >=;>= → <;> → <=;== → !=;!= → ==
      const badOp = { '<=': '>', '<': '>=', '>=': '<', '>': '<=', '==': '!=', '!=': '==' }[c.op];
      if (!badOp) { allProven = false; continue; } // 防御:不可编码叶子不参与判定
      if (proveImplication(assumptions, { lhs, op: badOp, rhs }).kind !== 'proven') {
        // 未证违反:继续尝试"可证满足";两者都不成立 → 该调用点不计入统计
        if (proveImplication(assumptions, { lhs, op: c.op, rhs }).kind !== 'proven') allProven = false;
        continue;
      }
      this.noteCallRequires(entry, 'violated');
      const cex = this.findRequiresCex(sig, constraints, c, st);
      const cexText = cex ? `(反例:${cex})` : '';
      this.diags.push(err('M3041',
        `调用点静态违反契约:实参使 requires 不成立${cexText}${req.msg ? ';' + req.msg : ''}`,
        e.span, '调整实参以满足前置条件;该错误在运行时本会以 M4015 出现。'));
      return; // 同一调用点只报一次
    }
    if (allProven) this.noteCallRequires(entry, 'proven');
  }

  // 反例枚举(v0.55 修复 B3):反例必须满足调用方 requires(旧实现只按被调形参枚举
  // {-2..2},会给出调用方根本到不了的值,如调用方 requires x == 10 却报 a = -2)。
  // 调用点上下文 st(由 buildCallSiteLinear 建立):
  //   argForms[i]   被调第 i 个形参的实参线性形式(变量 = 调用方形参);
  //   assumptions   调用方可编码 requires(差分约束);
  //   requiresExpr  调用方完整 requires 表达式(可求值叶子用于过滤,与 M3045 同口径)。
  // 策略:
  //   1) 实参全为常量 → 被调形参值就是实参常量,直接报常量值(不满足其余叶子 → 无反例);
  //   2) 枚举调用方形参(小值域 ∪ 契约/假设中出现的常量),只接受满足调用方 requires 的
  //      赋值,再按实参线性形式计算被调实参值并校验被调 requires;
  //   3) 变量过多/无候选/无上下文 → null("无反例"消息变体)。
  findRequiresCex(sig, constraints, violated, st) {
    const varSet = new Set();
    for (const c of constraints) for (const side of [c.lhs, c.rhs]) for (const k of side.coeffs.keys()) varSet.add(k);
    const names = [];
    for (const p of sig.params) if (varSet.has(p.name)) names.push(p.name);
    if (names.length !== varSet.size) return null; // 契约变量不是全部形参(防御)
    if (names.length === 0) return null;
    const fmt = (env) => names.map(n => `${n} = ${env.get(n)}`).join(', ');
    const cexHolds = (env) => {
      for (const c of constraints) {
        if (c === violated) continue;
        if (!this.cmpLin(linEvalAt(c.lhs, env), c.op, linEvalAt(c.rhs, env))) return false;
      }
      return !this.cmpLin(linEvalAt(violated.lhs, env), violated.op, linEvalAt(violated.rhs, env));
    };
    const hasCtx = st && Array.isArray(st.argForms) && st.argForms.length === sig.params.length;
    // 1) 实参全为常量:反例即真实常量实参
    if (hasCtx && st.argForms.every((f) => linIsConst(f))) {
      const env = new Map();
      for (let i = 0; i < sig.params.length; i++) env.set(sig.params[i].name, st.argForms[i].c);
      return cexHolds(env) ? fmt(env) : null;
    }
    const smallVals = [-2n, -1n, 0n, 1n, 2n];
    // 2) 调用方上下文枚举:保证反例落在调用方 requires 的合法输入集内
    if (hasCtx) {
      const callerVars = [];
      const seen = new Set();
      const noteVar = (k) => { if (!seen.has(k)) { seen.add(k); callerVars.push(k); } };
      for (const f of st.argForms) for (const k of f.coeffs.keys()) noteVar(k);
      for (const a of st.assumptions ?? []) for (const side of [a.lhs, a.rhs]) for (const k of side.coeffs.keys()) noteVar(k);
      if (callerVars.length > 3) return null; // 枚举上限(与 M3045 同款 ≤3 i64)
      const candSet = new Set(smallVals);
      for (const a of st.assumptions ?? []) { candSet.add(a.lhs.c); candSet.add(a.rhs.c); }
      for (const c of constraints) { candSet.add(c.lhs.c); candSet.add(c.rhs.c); }
      let cands = [...candSet].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      if (cands.length > 24) cands = cands.slice(0, 24); // 防御:合取叶子极多时限制枚举规模
      const envCaller = new Map();
      const callerHolds = () => {
        for (const a of st.assumptions ?? []) {
          if (!this.cmpLin(linEvalAt(a.lhs, envCaller), a.op, linEvalAt(a.rhs, envCaller))) return false;
        }
        // 完整 requires 的可求值叶子必须为真;不可求值叶子不据此剔除(M3045 同口径)
        if (st.requiresExpr) {
          const r = this.evalContractExpr(st.requiresExpr, envCaller);
          if (r.ok && r.v !== true) return false;
        }
        return true;
      };
      const envCallee = new Map();
      const calleeEnvOf = () => {
        for (let i = 0; i < sig.params.length; i++) {
          envCallee.set(sig.params[i].name, linEvalAt(st.argForms[i], envCaller));
        }
        return envCallee;
      };
      if (callerVars.length === 0) {
        if (!callerHolds()) return null;
        return cexHolds(calleeEnvOf()) ? fmt(envCallee) : null;
      }
      const idx = new Array(callerVars.length).fill(0);
      for (;;) {
        for (let i = 0; i < callerVars.length; i++) envCaller.set(callerVars[i], cands[idx[i]]);
        if (callerHolds() && cexHolds(calleeEnvOf())) return fmt(envCallee);
        let carry = callerVars.length - 1; // 末位最快推进,确定性枚举序
        while (carry >= 0) {
          idx[carry]++;
          if (idx[carry] < cands.length) break;
          idx[carry] = 0; carry--;
        }
        if (carry < 0) break;
      }
      return null;
    }
    // 3) 无调用点上下文(防御路径):按被调形参小值枚举
    if (names.length > 3) return null;
    const env = new Map();
    const idx = new Array(names.length).fill(0);
    for (;;) {
      for (let i = 0; i < names.length; i++) env.set(names[i], smallVals[idx[i]]);
      if (cexHolds(env)) return fmt(env);
      let carry = names.length - 1; // 末位最快推进,确定性枚举序
      while (carry >= 0) {
        idx[carry]++;
        if (idx[carry] < smallVals.length) break;
        idx[carry] = 0; carry--;
      }
      if (carry < 0) return null;
    }
  }

  cmpLin(a, op, b) {
    switch (op) {
      case '==': return a === b;
      case '!=': return a !== b;
      case '<': return a < b;
      case '<=': return a <= b;
      case '>': return a > b;
      default: return a >= b;
    }
  }

  // ---------- v0.48(M3042,QF_LIA 第一片):ensures 直线体符号执行 ----------
  // 变量追踪为参数的线性形式 {coeffs: Map<param,BigInt>, c: BigInt};
  // 遇非直线语句/非 i64 参数/非子集表达式 → 静默放弃(运行时 M4015 保留,语义不变);
  // 返回点以 `result` 绑定返回值形式求值 ensures:可证明为假 → M3042 + 反例。
  // v0.52:线性形式代数与差分约束证明抽到 src/prover.js,此处只留 AST 适配与诊断。

  // 表达式 → 线性形式;子集之外返回 null(resultForm:`result` 绑定的形式;callCtx:
  // v0.55 调用点后置条件上下文 —— 非 null 时调用表达式可绑定为 fresh 结果符号)。
  linOfExpr(e, varForms, resultForm, callCtx) {
    switch (e.nt) {
      case 'IntLit': {
        if (e.bits !== 64 || typeof e.v !== 'bigint') return null;
        return { coeffs: EMPTY_LIN_COEFFS, c: e.v };
      }
      case 'Ident': {
        if (e.name === 'result' && resultForm) return { coeffs: resultForm.coeffs, c: resultForm.c };
        const f = varForms.get(e.name);
        if (!f) return null;
        return { coeffs: f.coeffs, c: f.c };
      }
      case 'Unary': {
        if (e.op !== '-') return null;
        const a = this.linOfExpr(e.expr, varForms, resultForm, callCtx);
        return a ? linMulConst(a, -1n) : null;
      }
      case 'Binary': {
        const op = e.op;
        if (op === '+') {
          const l = this.linOfExpr(e.l, varForms, resultForm, callCtx), r = this.linOfExpr(e.r, varForms, resultForm, callCtx);
          return (l && r) ? linAdd(l, r, 1n) : null;
        }
        if (op === '-') {
          const l = this.linOfExpr(e.l, varForms, resultForm, callCtx), r = this.linOfExpr(e.r, varForms, resultForm, callCtx);
          return (l && r) ? linAdd(l, r, -1n) : null;
        }
        if (op === '*') {
          const l = this.linOfExpr(e.l, varForms, resultForm, callCtx), r = this.linOfExpr(e.r, varForms, resultForm, callCtx);
          if (l && r && linIsConst(r)) return linMulConst(l, r.c);
          if (l && r && linIsConst(l)) return linMulConst(r, l.c);
          return null;
        }
        return null; // / % 位运算移位 → 放弃
      }
      // v0.55(任务 3):调用结果 —— 仅在后置条件门控通过时绑定为 fresh 符号,否则 null
      case 'Call': return this.resolveCallLinear(e, varForms, callCtx);
      default: return null; // 字段/浮点/字符串等 → 放弃
    }
  }

  // ensures 表达式在(变量 → 线性形式)下的判定:'true' | 'false' | 'unknown'
  // resultForm:返回值的线性形式(result 绑定)
  // assumptions:v0.55 差分约束假设集(本函数 requires + 已验证调用后置);空集 = v0.48 行为
  decideEnsures(e, varForms, resultForm, assumptions = []) {
    switch (e.nt) {
      case 'Ident': {
        if (e.name === 'result') {
          if (linIsConst(resultForm)) return resultForm.c !== 0n ? 'true' : 'false';
          return 'unknown';
        }
        const f = varForms.get(e.name);
        if (f && linIsConst(f)) return f.c !== 0n ? 'true' : 'false';
        return 'unknown';
      }
      case 'Unary': {
        if (e.op !== '!') return 'unknown';
        const inner = this.decideEnsures(e.expr, varForms, resultForm, assumptions);
        return inner === 'true' ? 'false' : inner === 'false' ? 'true' : 'unknown';
      }
      case 'Binary': {
        const op = e.op;
        if (op === '&&' || op === '||') {
          const l = this.decideEnsures(e.l, varForms, resultForm, assumptions);
          if (op === '&&' && l === 'false') return 'false';
          if (op === '||' && l === 'true') return 'true';
          const r = this.decideEnsures(e.r, varForms, resultForm, assumptions);
          if (l === r && l !== 'unknown') return l;
          return 'unknown';
        }
        if (!['==', '!=', '<', '<=', '>', '>='].includes(op)) return 'unknown';
        const l = this.linOfExpr(e.l, varForms, resultForm), r = this.linOfExpr(e.r, varForms, resultForm);
        if (!l || !r) return 'unknown';
        const diff = linAdd(l, r, -1n); // L - R
        // 常量差:直接整数判定(与 v0.48 逐字等价,零求解开销)
        if (linIsConst(diff)) {
          const c = diff.c;
          switch (op) {
            case '==': return c === 0n ? 'true' : 'false';
            case '!=': return c === 0n ? 'false' : 'true';
            case '<': return c < 0n ? 'true' : 'false';
            case '<=': return c <= 0n ? 'true' : 'false';
            case '>': return c > 0n ? 'true' : 'false';
            default: return c >= 0n ? 'true' : 'false';
          }
        }
        // 非常量差交差分约束证明。v0.55:假设集可非空(requires + 已验证调用后置)——
        // 空假设下任何含变量的单一约束皆可满足,与 v0.48 的"非常量 → unknown"严格一致。
        return this.decideCmpByProof(diff, op, assumptions);
      }
      default: return 'unknown';
    }
  }

  // 非常量差的比较叶判定,经 prover 的差分约束证明(成立/证伪两向义务):
  //   '<'  :true ⇔ 证 diff <= -1;false ⇔ 证 diff >= 0
  //   '<=' :true ⇔ 证 diff <= 0; false ⇔ 证 diff >= 1
  //   '>'  :true ⇔ 证 diff >= 1; false ⇔ 证 diff <= 0
  //   '>=' :true ⇔ 证 diff >= 0; false ⇔ 证 diff <= -1
  //   '==' :true ⇔ 双向(<= 0 且 >= 0)均证;false ⇔ 证 <= -1 或 >= 1(单向即可)
  //   '!=' :与 '==' 对偶
  // assumptions 非空时同一义务表即可扩大可证面(阶段 2 跨函数 ensures)。
  decideCmpByProof(diff, op, assumptions = []) {
    const le = (k) => proveImplication(assumptions, { lhs: diff, op: '<=', rhs: linFromInt(k) }).kind === 'proven';
    const ge = (k) => proveImplication(assumptions, { lhs: diff, op: '>=', rhs: linFromInt(k) }).kind === 'proven';
    switch (op) {
      case '<': return le(-1n) ? 'true' : ge(0n) ? 'false' : 'unknown';
      case '<=': return le(0n) ? 'true' : ge(1n) ? 'false' : 'unknown';
      case '>': return ge(1n) ? 'true' : le(0n) ? 'false' : 'unknown';
      case '>=': return ge(0n) ? 'true' : le(-1n) ? 'false' : 'unknown';
      case '==': return (le(0n) && ge(0n)) ? 'true' : (le(-1n) || ge(1n)) ? 'false' : 'unknown';
      default: return (le(-1n) || ge(1n)) ? 'true' : (le(0n) && ge(0n)) ? 'false' : 'unknown'; // '!='
    }
  }

  // v0.48(M3042)+ v0.55(阶段 2):ensures 直线体静态验证。
  // v0.55 扩展:
  //   - 符号执行改用 walkLinearBody(支持调用结果符号);假设集 = 本函数可编码 requires
  //     + 已验证调用后置条件(被调 requires 完整且当前路径可证时才采用其 ensures);
  //   - 可证假 → M3042 + 反例(枚举须同时满足 requires 与假设集;找不到时保留"无反例"变体);
  //   - 不可判定 / 假设集自相矛盾(不可达)→ 静默,运行时 M4015 保留。
  // 无调用且无 requires 的单函数用例:假设集为空,行为与 v0.48 逐字一致(§43/§52/§59.10)。
  checkEnsuresStatically(entry, mod) {
    const d = entry.decl;
    const ens = d.ensures;
    if (!ens?.expr) return;
    if (d.nt === 'HostFnDecl') return; // v1.21:宿主端口声明无 Ming 侧体可做直线符号执行(契约已被 M3043 拒绝)
    const sig = entry.sig;
    // v1:全 i64 参数
    for (const p of sig.params) {
      if (p.type?.k !== 'int' || p.type.bits !== 64 || !p.type.signed) return;
    }
    const body = d.body;
    // 直线体:语句仅 Let/Assign/ExprStmt/Return
    for (const st of body.stmts) {
      if (!['Let', 'Assign', 'ExprStmt', 'Return'].includes(st.nt)) return;
    }
    // 变量入口形式(参数 → 自身符号);假设集 = requires + 调用后置(阶段 2)
    const paramForms = new Map();
    for (const p of sig.params) paramForms.set(p.name, { coeffs: new Map([[p.name, 1n]]), c: 0n });
    const walked = this.walkLinearBody(entry, null, {
      summaries: this.summariesByMod.get(mod),
      assumptions: this.requiresAssumptions(d.requires?.expr, paramForms),
    });
    if (walked.aborted || walked.returns.length === 0) return;
    const assumptions = walked.assumptions;
    // 假设集自相矛盾 = 函数不可达(requires/契约矛盾)→ 静默,不对死代码报错
    if (solveDiffConstraints(assumptions).kind === 'unsat') return;
    for (const ret of walked.returns) {
      const verdict = this.decideEnsures(ens.expr, walked.varForms, ret.form, assumptions);
      if (verdict !== 'false') continue;
      this.reportEnsuresStaticallyFalse(entry, ens, ret.form, assumptions);
      return; // 直线体至多一个返回点
    }
  }

  // v0.55:为 M3042 反例求值构造满足假设集的符号赋值(调用结果符号 res$N)。
  // 1) 等式传播:假设中的等式若一侧恰有一个未定符号(系数 ±1)且另一侧无未定符号,
  //    精确解出该符号;反复至不动点(支持链式 S0 == a + 1 / S1 == S0 + 1)。
  // 2) 剩余未定符号 ≤2 个小值域枚举(只在不等式约束它们时出现)。
  // 3) 最后逐条数值校验全部假设 —— 只有全部成立的赋值才被接受(绝不会伪造反例)。
  // 返回符号+形参的完整赋值 Map(供 linEvalAt / evalContractExpr 复核 ensures);失败 null。
  assignSymbolsForCex(assumptions, syms, baseVals) {
    const env = new Map(baseVals);
    const isKnown = (k) => env.has(k);
    for (let iter = 0; iter < syms.length; iter++) {
      let progress = false;
      for (const a of assumptions) {
        if (a.op !== '==') continue;
        for (const [x, y] of [[a.lhs, a.rhs], [a.rhs, a.lhs]]) {
          const xFree = [...x.coeffs.keys()].filter((k) => !isKnown(k));
          if (xFree.length !== 1) continue;
          const behind = [...y.coeffs.keys()].filter((k) => !isKnown(k));
          if (behind.length !== 0) continue;
          const sym = xFree[0];
          if (!syms.includes(sym)) continue; // 只解调用结果符号
          const coef = x.coeffs.get(sym);
          if (coef !== 1n && coef !== -1n) continue;
          const num = linEvalAt(y, env) - linEvalAt(x, env); // coef*sym + xv == yv
          if (num % coef !== 0n) continue;
          env.set(sym, num / coef);
          progress = true;
          break;
        }
      }
      if (!progress) break;
    }
    const rest = syms.filter((s) => !env.has(s));
    if (rest.length > 2) return null;
    const holds = () => {
      for (const a of assumptions) {
        if (!this.cmpLin(linEvalAt(a.lhs, env), a.op, linEvalAt(a.rhs, env))) return false;
      }
      return true;
    };
    if (rest.length === 0) return holds() ? env : null;
    const cands = [0n, 1n, 2n, 3n, 5n, -1n, -2n, 10n, 100n, -5n];
    if (rest.length === 1) {
      for (const v of cands) { env.set(rest[0], v); if (holds()) return env; }
    } else {
      for (const v0 of cands) {
        env.set(rest[0], v0);
        for (const v1 of cands) { env.set(rest[1], v1); if (holds()) return env; }
      }
    }
    return null;
  }

  // M3042 反例枚举(沿用 v0.48 策略):形参在 cands 小值域枚举(≤3 个),须满足 requires;
  // v0.55:还须满足假设集(调用结果符号由 assignSymbolsForCex 解出/枚举,再以求值复核
  //   ensures 为假)。找不到满足假设的赋值 → 报"无反例"变体(与既有 n > 3 的处理一致)。
  reportEnsuresStaticallyFalse(entry, ens, retForm, assumptions) {
    const d = entry.decl;
    const sig = entry.sig;
    const names = sig.params.map(p => p.name);
    // 假设集/返回形式中的调用结果符号(形参之外的变量);确定性:首次出现序
    const symSet = new Set();
    const noteSyms = (f) => { for (const k of f.coeffs.keys()) if (!names.includes(k)) symSet.add(k); };
    noteSyms(retForm);
    for (const a of assumptions) { noteSyms(a.lhs); noteSyms(a.rhs); }
    const syms = [...symSet];
    const cands = [0n, 1n, 2n, 3n, 5n, -1n, -2n, 10n, 100n, -5n];
    const vals = new Map();
    let found = null;
    const n = names.length;
    if (n <= 3) {
      const idx = new Array(n).fill(0);
      const total = Math.pow(cands.length, n);
      search:
      for (let t = 0; t < total; t++) {
        for (let i = 0; i < n; i++) vals.set(names[i], cands[idx[i]]);
        // requires 过滤(既有策略:只报满足 requires 的反例)
        const rr = this.evalContractExpr(d.requires?.expr ?? { nt: 'BoolLit', v: true }, vals);
        const passR = !d.requires?.expr || (rr.ok && rr.v === true);
        if (passR) {
          // 假设集须数值成立(含被调 ensures 代入后的约束);符号由等式解出或小值域枚举
          const env = this.assignSymbolsForCex(assumptions, syms, vals);
          if (env) {
            const resVal = linEvalAt(retForm, env);
            const v2 = new Map(env);
            v2.set('result', resVal);
            const rr2 = this.evalContractExpr(ens.expr, v2);
            if (rr2.ok && rr2.v === false) {
              found = new Map();
              for (const pn of names) found.set(pn, vals.get(pn));
              break search;
            }
          }
        }
        let carry = 0;
        while (carry < n) {
          idx[carry]++;
          if (idx[carry] < cands.length) break;
          idx[carry] = 0; carry++;
        }
        if (carry >= n) break;
      }
    }
    if (found) {
      const parts = [];
      for (const [k, v] of found) parts.push(`${k} = ${v}`);
      this.diags.push(err('M3042',
        `函数 "${d.name}" 的 ensures 可静态证伪(反例:${parts.join(', ')})${ens.msg ? ';' + ens.msg : ''}`,
        ens.span ?? d.span, '修正确保表达式或函数体;该错误在运行时本会以 M4015 出现。'));
    } else {
      this.diags.push(err('M3042',
        `函数 "${d.name}" 的 ensures 可静态证伪${ens.msg ? ';' + ens.msg : ''}`,
        ens.span ?? d.span, '修正确保表达式或函数体;该错误在运行时本会以 M4015 出现。'));
    }
  }

  // ---------- v0.52 阶段 2(M3045/W3105,QF_LIA 第二片):requires 边界的 Vec 索引越界静态证明 ----------
  // 范围(超范围一律静默放弃,不误报是硬门槛):
  //   i64 参数(含 mut,Assign(=) 更新其线性形式);非 mut 的 Vec[i64] 参数(基名 → len$x 符号);
  //   requires 中可编码的合取叶子(==/</<=/>/>=;|| / != / 非线性 / 未知 len 的叶子跳过 = 不作为假设);
  //   直线体(Let / Assign(= / Ident 目标)/ Return / 纯调用语句——与 M3042 遍历同口径);
  //   单个索引点 buf[i](含作为表达式子项;按求值序内层先登记)。
  // 保守性合同:假设集负环(unsat)= requires 自相矛盾 → 函数不可达 → 整函数跳过报告(语义不变);
  //   义务两向证明:两向都成立 → 安全;任一被证伪 → M3045 + 小值反例(反例按被跳过的可求值
  //   requires 叶子过滤,保证满足完整 requires;无候选则不给反例);其余未证明 → 默认静默,
  //   仅在 options.warnUnprovenIndex(--warn-unproven-index)下发 W3105(文件已有 error 诊断时不叠加)。
  // v0.57(QF_LIA 第四片):范围 for(`for i in lo..hi`)体内的 buf[i] 义务 —— 循环变量绑定新符号
  //   i$<n>,区间约束 lo <= i$<n> < hi 作为循环体内义务的附加假设(每迭代体入口成立:iter 入口求值
  //   一次 + 循环变量每迭代重绑定;break/continue 不破坏不变式);放弃口径:嵌套 for / while / loop /
  //   iter 非 Range / 区间不可线性化 / 体内重赋值循环变量 / 体内改写外层变量或藏分支(脏循环)。
  // 只报告不改语义:运行时 M4003 保留;compiler/interp/vm/cbackend/artifact 零改动。

  // 表达式 → 线性形式(变量:i64 参数名与 len$x 符号;子集之外 → null)。
  // 与 M3042 的 linOfExpr 平行,额外支持 x.len()(仅限被追踪的非 mut Vec 参数)→ 新符号 len$x。
  linOfBoundExpr(e, varForms, vecTracked) {
    switch (e.nt) {
      case 'IntLit': return (e.bits === 64 && typeof e.v === 'bigint') ? { coeffs: EMPTY_LIN_COEFFS, c: e.v } : null;
      case 'Ident': {
        const f = varForms.get(e.name);
        return f ? { coeffs: f.coeffs, c: f.c } : null;
      }
      case 'Unary': {
        if (e.op !== '-') return null;
        const a = this.linOfBoundExpr(e.expr, varForms, vecTracked);
        return a ? linMulConst(a, -1n) : null;
      }
      case 'Binary': {
        const op = e.op;
        if (op === '+' || op === '-') {
          const l = this.linOfBoundExpr(e.l, varForms, vecTracked);
          const r = this.linOfBoundExpr(e.r, varForms, vecTracked);
          return (l && r) ? linAdd(l, r, op === '+' ? 1n : -1n) : null;
        }
        if (op === '*') {
          const l = this.linOfBoundExpr(e.l, varForms, vecTracked);
          const r = this.linOfBoundExpr(e.r, varForms, vecTracked);
          if (l && r && linIsConst(r)) return linMulConst(l, r.c);
          if (l && r && linIsConst(l)) return linMulConst(r, l.c);
          return null;
        }
        return null; // / % 位运算移位比较等 → 放弃
      }
      case 'Call': {
        // x.len():仅限被追踪的非 mut Vec 参数(局部 Vec / mut 参数 / 其他接收者 → 整体 unknown)
        const cal = e.callee;
        if (e.args?.length === 0 && cal?.nt === 'Field' && cal.name === 'len' && cal.base?.nt === 'Ident') {
          const lv = vecTracked.get(cal.base.name);
          if (lv) return { coeffs: new Map([[lv, 1n]]), c: 0n };
        }
        return null;
      }
      default: return null;
    }
  }

  // 按 span 从模块源码切原文(单行直取;跨行逐段拼接;越界返回 null)
  boundSourceText(src, span) {
    if (!src || !span?.line || !span.file) return null;
    const lines = src.split(/\r?\n/);
    const l1 = span.line, l2 = span.endLine ?? span.line;
    if (l1 < 1 || l2 < l1 || l2 > lines.length) return null;
    if (l1 === l2) {
      const line = lines[l1 - 1];
      const a = Math.max(0, (span.col ?? 1) - 1);
      const b = Math.min(line.length, Math.max(a, (span.endCol ?? 1) - 1));
      return line.slice(a, b);
    }
    const out = [lines[l1 - 1].slice(Math.max(0, (span.col ?? 1) - 1))];
    for (let i = l1; i <= l2 - 2; i++) out.push(lines[i]);
    out.push(lines[l2 - 1].slice(0, Math.max(0, (span.endCol ?? 1) - 1)));
    return out.join('\n');
  }

  checkIndexBoundsStatically(entry, mod) {
    const d = entry.decl;
    const sig = entry.sig;
    if (!d.body || !d.requires?.expr || !sig) return; // 无 requires → 无边界可依(含 extern/测试;静默)
    if (d.nt === 'HostFnDecl') return; // v1.21:宿主端口声明无 Ming 侧体可做边界证明(契约已被 M3043 拒绝)

    // 参数分类(签名序,确定性):i64 参数(含 mut);非 mut 的 Vec[i64] 参数 → len$x 符号
    const i64Params = [];
    const vecParamsAll = new Map(); // 原始集合(name → len$x;反例枚举用)
    for (const p of sig.params) {
      const t = p.type;
      if (t?.k === 'int' && t.bits === 64 && t.signed) { i64Params.push(p.name); continue; }
      if (!p.mut && t?.k === 'vec' && t.el?.k === 'int' && t.el.bits === 64 && t.el.signed) {
        vecParamsAll.set(p.name, 'len$' + p.name);
      }
    }
    if (vecParamsAll.size === 0) return; // 无可分析基 → 静默
    const i64ParamSet = new Set(i64Params);

    // 1) requires 归一化:合取叶子 → 差分约束假设(|| / != / 非线性 / 未知 len 的叶子跳过);
    //    被跳过叶子另存 skippedLeaves —— M3045 反例枚举命中后按其过滤(第 4 步),保证反例满足完整 requires
    const varForms = new Map();
    for (const nm of i64Params) varForms.set(nm, { coeffs: new Map([[nm, 1n]]), c: 0n });
    const vecTracked = new Map(vecParamsAll); // 直线体内的存活集合(名字重绑定即移除)
    const assumptions = [];
    const skippedLeaves = [];
    const leaves = [];
    const collectConj = (e) => {
      if (e.nt === 'Binary' && e.op === '&&') { collectConj(e.l); collectConj(e.r); return; }
      leaves.push(e);
    };
    collectConj(d.requires.expr);
    for (const leaf of leaves) {
      if (leaf.nt !== 'Binary' || !['==', '<', '<=', '>', '>='].includes(leaf.op)) { skippedLeaves.push(leaf); continue; } // || / 布尔叶子 → 跳过
      const l = this.linOfBoundExpr(leaf.l, varForms, vecTracked);
      const r = this.linOfBoundExpr(leaf.r, varForms, vecTracked);
      if (!l || !r) { skippedLeaves.push(leaf); continue; } // 非线性 / 未知 len 等 → 该子句不作为假设
      assumptions.push({ lhs: l, op: leaf.op, rhs: r });
    }

    // 2) 假设集负环(unsat)= requires 自相矛盾 → 函数不可达 → 整函数跳过报告(运行时语义不变);
    //    变量超上限(too-many-vars)同样整函数放弃
    if (solveDiffConstraints(assumptions).kind !== 'sat') return;

    // 3) 直线体符号执行:按求值序收集索引义务;遇非直线语句 → 后续义务不再收集。
    //    v0.57(QF_LIA 第四片):范围 for(`for i in lo..hi`,iter 为 Range 且 lo/hi 可线性化)
    //    不再 abort —— 循环变量绑定新符号 i$<n>(确定性编号;$ 不是合法标识符字符,不会撞名),
    //    区间两条线性约束 lo <= i$<n> < hi 作为该循环体内义务的附加假设(extra;每次迭代体入口
    //    都成立 —— iter 在循环入口求值一次、循环变量每迭代重绑定,break/continue 不破坏不变式);
    //    嵌套 for / while / loop / iter 非 Range / 区间不可线性化 / 体内重赋值循环变量 → 保守
    //    放弃(与 v0.52 口径一致:已收集义务保留,其后不再收集)。体内 Assign 改写外层可见变量
    //    或出现不可分析的分支语句 → for 之后整体放弃(脏循环:体内状态可能外泄且不可枚举)。
    const src = mod?.src ?? null;
    const obligations = [];
    const unproven = [];
    let aborted = false;
    let loopSymN = 0; // 循环变量符号计数(i$0, i$1, …;遍历序,确定性)
    let curExtra = null; // 当前循环的附加假设(registerPoint 采集时附着;循环外为 null)
    const registerPoint = (e) => {
      if (e.base.nt !== 'Ident') return;
      const lenVar = vecTracked.get(e.base.name);
      if (!lenVar) return; // 局部 Vec / mut Vec 参数 / 已重绑定名字 → 静默放弃
      const form = this.linOfBoundExpr(e.index, varForms, vecTracked);
      const bs = e.base.span ?? e.span;
      const span = { file: bs.file, line: bs.line, col: bs.col, endLine: e.span?.endLine ?? bs.endLine, endCol: e.span?.endCol ?? bs.endCol };
      // 索引原文:从完整 Index 跨度切方括号内文。不能用 e.index.span 直接切 —— parser 的
      // Binary/Call 子节点 span 起点在操作符/实参括号(buf[n * n] 会截成 "* n"、buf.len() 截成 "()"),
      // 而 Index span 覆盖 buf[...] 全程;取首个 '[' 之后、去掉结尾 ']' 即索引内文(嵌套括号安全)。
      const fullIdx = this.boundSourceText(src, e.span) ?? '';
      const br = fullIdx.indexOf('[');
      const idxText = (br >= 0 && fullIdx.endsWith(']'))
        ? fullIdx.slice(br + 1, -1)
        : (this.boundSourceText(src, e.index.span) ?? '?');
      const text = this.boundSourceText(src, span) ?? `${e.base.name}[…]`;
      obligations.push({ baseName: e.base.name, lenVar, form, span, text, idxText, extra: curExtra, scope: curExtra ? 'loop' : 'body' });
    };
    // 表达式白名单下钻(全部无条件求值且不含嵌套语句);Lambda/Match/If/BlockExpr 等不下钻
    const descend = (e) => {
      if (!e || typeof e.nt !== 'string') return;
      if (!this.exprIsLinear(e)) return; // v0.55 修复(B1):控制流/赋值表达式不下钻
      switch (e.nt) {
        case 'Unary': descend(e.expr); return;
        case 'Binary':
          // v0.55 修复(B2):&&/|| 右侧条件求值,不作为无条件索引点
          descend(e.l);
          if (e.op !== '&&' && e.op !== '||') descend(e.r);
          return;
        case 'Index': descend(e.base); descend(e.index); registerPoint(e); return;
        case 'Field': descend(e.base); return;
        case 'Call': descend(e.callee); for (const a of e.args ?? []) descend(a); return;
        case 'As': case 'PostQ': descend(e.expr); return;
        case 'StrLit': for (const p of e.parts ?? []) if (p.expr) descend(p.expr); return;
        case 'VecLit': case 'TupleLit': for (const x of e.elems ?? []) descend(x); return;
        case 'MapLit': for (const en of e.entries ?? []) { descend(en.k); descend(en.v); } return;
        case 'StructLit': for (const f of e.fields ?? []) descend(f.value); return;
        case 'Range': descend(e.lo); descend(e.hi); return;
        default: return;
      }
    };
    const walk = (block, loop) => {
      for (const st of block.stmts) {
        if (aborted) return;
        // v0.57:循环体内的 break/continue 不破坏不变式(每次迭代体入口 i 仍满足区间),
        // 允许存在;其后语句不可达,停止本块路径的义务收集(已收集的保留)。循环外照旧放弃。
        if (loop && (st.nt === 'Break' || st.nt === 'Continue')) return;
        // v0.57:范围 for(v0.55 修复 B1 口径的例外:For 语句不再一律 abort)
        if (st.nt === 'For') {
          if (loop) { aborted = true; return; } // 嵌套 for → 保守放弃(此前义务保留)
          if (st.pat?.nt !== 'PIdent' || st.iter?.nt !== 'Range') { aborted = true; return; } // 非 PIdent 模式 / iter 非 Range → 放弃
          // iter 在循环入口求值一次:先按循环前环境登记 lo/hi 内的索引义务,再线性化区间
          descend(st.iter);
          const loF = this.linOfBoundExpr(st.iter.lo, varForms, vecTracked);
          const hiF = this.linOfBoundExpr(st.iter.hi, varForms, vecTracked);
          if (!loF || !hiF) { aborted = true; return; } // 区间不可线性化 → 放弃
          const sym = 'i$' + loopSymN;
          loopSymN++;
          const symForm = { coeffs: new Map([[sym, 1n]]), c: 0n };
          const extra = [
            { lhs: loF, op: '<=', rhs: symForm }, // lo <= i(每次迭代体入口成立)
            { lhs: symForm, op: '<', rhs: hiF }, // i < hi(半开区间;hi 为 len$x 时即 i < len$buf)
          ];
          const preVar = new Map(varForms);
          const preVec = new Map(vecTracked);
          const lp = { name: st.pat.name, preNames: new Set(preVar.keys()), dirty: false };
          const savedExtra = curExtra;
          varForms.set(st.pat.name, symForm); // 体内循环变量绑定到区间符号(每迭代重绑定的内层作用域)
          vecTracked.delete(st.pat.name); // 防御:循环变量与 Vec 参数同名时,体内不再按原 Vec 追踪
          curExtra = extra;
          walk(st.body, lp);
          curExtra = savedExtra;
          varForms.clear(); // 体内绑定不外泄(外层同名绑定按词法恢复)
          for (const [k, v] of preVar) varForms.set(k, v);
          vecTracked.clear();
          for (const [k, v] of preVec) vecTracked.set(k, v);
          if (aborted) return; // 体内 return / 重赋值循环变量 / 复合赋值等 → for 之后放弃(此前义务保留)
          if (lp.dirty) { aborted = true; return; } // 体内改写外层变量或藏不可分析语句(分支等)→ for 之后保守放弃
          continue; // break/continue 或干净直线体:不变式不受影响,for 之后继续收集
        }
        // v0.55 修复(B1):非直线语句 → 停止后续索引义务收集(已收集的保留);
        // 循环体内命中时标记脏循环(分支可能改写外层变量)→ for 之后一并放弃
        if (!this.stmtIsLinear(st)) {
          if (loop) loop.dirty = true; else aborted = true;
          return;
        }
        if (st.nt === 'Return') {
          if (st.value) descend(st.value);
          aborted = true; // return 后不可达,结束本块(M3042 同口径;循环体内命中同样放弃 for 之后)
          return;
        }
        if (st.nt === 'Let' && st.pat?.nt === 'PIdent') {
          descend(st.init);
          const f = this.linOfBoundExpr(st.init, varForms, vecTracked);
          if (!f) { aborted = true; return; } // 形式不可计算 → 后续义务 unknown(不报告)
          varForms.set(st.pat.name, f);
          if (vecTracked.has(st.pat.name)) vecTracked.delete(st.pat.name); // 名字重绑定:不再是原 Vec 参数
          continue;
        }
        if (st.nt === 'Assign' && st.target?.nt === 'Ident' && st.op === '=') {
          descend(st.value);
          if (loop && st.target.name === loop.name) { aborted = true; return; } // 重赋值循环变量 → for 之后放弃(此前义务保留)
          const f = this.linOfBoundExpr(st.value, varForms, vecTracked);
          if (!f || !varForms.has(st.target.name)) {
            if (loop) loop.dirty = true; else aborted = true; // 不可编码赋值:外层状态不可知 → for 之后放弃
            return;
          }
          if (loop && loop.preNames.has(st.target.name)) loop.dirty = true; // 循环内改写外层可见变量 → for 之后状态不可知
          varForms.set(st.target.name, f);
          if (vecTracked.has(st.target.name)) vecTracked.delete(st.target.name);
          continue;
        }
        if (st.nt === 'ExprStmt') { descend(st.expr); continue; } // 纯调用/裸表达式语句
        // 其余(复合赋值、下标赋值目标等):无条件求值部分先收集,再放弃
        if (st.nt === 'Assign') { descend(st.target); descend(st.value); }
        aborted = true;
        return;
      }
      if (!aborted && block.tail) descend(block.tail);
    };
    walk(d.body, null);

    // 4) 义务判定:0 <= i 与 i < len$buf;两向证明(成立 / 违反),未证明默认静默
    //    v0.52 阶段 3:逐义务结果同步记入 obResults(--proof-report 消费;诊断输出逐字不变)
    //    v0.57:循环内义务的假设集 = 函数 requires + 所在循环的区间约束(ob.extra);
    //    直线体义务的假设集不变(与 v0.56 逐字同一引用,零行为漂移)
    const cmpHold = (x, op, y) => op === '==' ? x === y : op === '<=' ? x <= y : op === '<' ? x < y : op === '>=' ? x >= y : x > y;
    // v1.3.0 S-3a(ADR-014 §6.2,--proof-format cert):证书数据与真空判定都只在
    // --proof-format cert 生效时计算(additive;不带旗标时本遍的行为与耗时零变化)。
    const wantCert = this.options?.proofCert === true;
    const certOpts = wantCert ? { cert: true } : null;
    const obResults = [];
    for (let oi = 0; oi < obligations.length; oi++) {
      const ob = obligations[oi];
      const obIdx = oi + 1; // 义务标识 vc:<fn>:<序号> 的序号(采集顺序,1 起;规范见 docs/proof-protocol.md)
      const vcFile = ob.span.file ?? mod.file;
      const lf = { coeffs: new Map([[ob.lenVar, 1n]]), c: 0n };
      const eff = ob.extra && ob.extra.length ? assumptions.concat(ob.extra) : assumptions;
      if (!ob.form) {
        const goals = [`0 <= ${ob.idxText}`, `${ob.idxText} < len$${ob.baseName}`];
        unproven.push({ ob, goals, idx: obIdx });
        obResults.push({ ob, kind: 'unproven', obligation: goals.join('; '), counterexample: null });
        // v1.1 S-1:目标不可线性化 → VC 只留注释面(无 check-sat),内部判定两方向均 unknown
        this.proofVcs.push({ file: vcFile, abs: mod.absPath, fn: d.name, index: obIdx, scope: ob.scope ?? 'body', line: ob.span.line ?? null, col: ob.span.col ?? null, idxText: ob.idxText, form: null, lenVar: ob.lenVar, assumptions: eff, low: 'unknown', high: 'unknown' });
        continue;
      }
      // v1.3.0 S-3a:同一次判定顺带取证书(proven ⟺ 编码子集不可满足 ⟺ 负环/常量矛盾);
      // 判定结论与不带旗标时逐字相同(proveImplication 纯函数,opts 只增不改)。
      const lowRes = proveImplication(eff, { lhs: ob.form, op: '>=', rhs: linFromInt(0n) }, certOpts);
      const highRes = proveImplication(eff, { lhs: ob.form, op: '<', rhs: lf }, certOpts);
      const lowOk = lowRes.kind === 'proven';
      const highOk = highRes.kind === 'proven';
      // 真空判定(仅 scope:loop):对 eff(requires ⊕ 循环区间,**不含取反目标**)再做一次
      // 差分求解;不可满足 ⇒ 该路径上不变式不承担义务(vacuous:true,诚实标注而非新语义)。
      // body 作用域由第 2 步的可满足性门保证 eff 可满足 → 显式 false(无需第二次求解)。
      // 与 uses_goal 互相独立:uses_goal 是纯证书属性,不能当真空检测器(ADR-014 §3.4)。
      const vacuous = wantCert ? (ob.scope === 'loop' ? solveDiffConstraints(eff).kind === 'unsat' : false) : false;
      // 断言序号对齐守卫:证书的 `#<n>` = 该方向块内 (assert ...) 的 1 起序,与
      // --proof-format smt-lib 同序。该等式依赖"eff 每条假设都可渲染为 SMT 断言"
      // (proofsmt 的 smtPredicate 只接受五比较符;当前 eff 由 requires 五比较符叶子 ⊕
      // 区间约束构成,恒成立)。若未来 eff 引入不可渲染形态(如 !=),序号会错位 →
      // 此处具名放弃证书(只会少证,绝不产出错序假证书)。
      const certSeqOk = eff.every((a) => a && ['==', '<', '<=', '>', '>='].includes(a.op));
      const attachCert = (v) => {
        if (!wantCert) return v;
        const certOf = (r) => {
          if (!r || r.kind !== 'proven') return null;
          if (!certSeqOk) return { refs: [], usesGoal: false, unavailable: 'unrenderable-assumption' };
          return r.cert ?? null;
        };
        v.vacuous = vacuous;
        v.lowCert = certOf(lowRes);
        v.highCert = certOf(highRes);
        return v;
      };
      // v1.1 S-1:逐方向内部判定(proven = 该方向可证;refuted = 取反可证 = 有反例;unknown = 其余)
      const vc = attachCert({ file: vcFile, abs: mod.absPath, fn: d.name, index: obIdx, scope: ob.scope ?? 'body', line: ob.span.line ?? null, col: ob.span.col ?? null, idxText: ob.idxText, form: ob.form, lenVar: ob.lenVar, assumptions: eff, low: lowOk ? 'proven' : 'unknown', high: highOk ? 'proven' : 'unknown' });
      if (lowOk && highOk) {
        this.proofVcs.push(vc);
        obResults.push({ ob, kind: 'proven', obligation: `0 <= ${ob.idxText} && ${ob.idxText} < len$${ob.baseName}`, counterexample: null });
        continue; // 两向都成立 → 可证安全,不报告
      }
      const lowBad = !lowOk && proveImplication(eff, { lhs: ob.form, op: '<', rhs: linFromInt(0n) }).kind === 'proven';
      const highBad = !highOk && proveImplication(eff, { lhs: ob.form, op: '>=', rhs: lf }).kind === 'proven';
      if (!lowBad && !highBad) {
        const goals = [];
        if (!lowOk) goals.push(`0 <= ${ob.idxText}`);
        if (!highOk) goals.push(`${ob.idxText} < len$${ob.baseName}`);
        unproven.push({ ob, goals, idx: obIdx });
        obResults.push({ ob, kind: 'unproven', obligation: goals.join('; '), counterexample: null });
        this.proofVcs.push(vc);
        continue;
      }
      if (lowBad) vc.low = 'refuted';
      if (highBad) vc.high = 'refuted';
      this.proofVcs.push(vc);
      const kind = lowBad ? 'low' : 'high';
      const oblText = kind === 'low' ? `0 <= ${ob.idxText}` : `${ob.idxText} < len$${ob.baseName}`;
      // 反例:i64 参数从 {-2,-1,0,1,2}、len$x 从 0..8 确定性枚举(签名序,首个变量最慢);
      // v0.57:循环区间符号 i$N 从 {-2..10} 枚举(区间 [lo,hi) 由外层变量决定,小窗口覆盖典型
      // 违反形态;是否满足区间由 eff 全量判定),创建序即枚举序(≤2 个,超限不给反例);
      // 只枚举出现在有效假设集或违反义务中的变量(≤3 个 i64 + ≤2 个 len + ≤2 个循环符号);
      // 命中候选后按被跳过叶子过滤(evalContractExpr 代入求值)—— 反例必须满足完整 requires(v0.52.1)
      const relVars = new Set();
      for (const a of eff) for (const s of [a.lhs, a.rhs]) for (const k of s.coeffs.keys()) relVars.add(k);
      for (const k of ob.form.coeffs.keys()) relVars.add(k);
      if (kind === 'high') relVars.add(ob.lenVar);
      const enumVars = [];
      let nI64 = 0, nLen = 0;
      for (const p of sig.params) {
        if (i64ParamSet.has(p.name) && relVars.has(p.name)) { enumVars.push({ name: p.name, vals: [-2n, -1n, 0n, 1n, 2n] }); nI64++; }
        else if (vecParamsAll.get(p.name) && relVars.has(vecParamsAll.get(p.name))) { enumVars.push({ name: vecParamsAll.get(p.name), vals: [0n, 1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n] }); nLen++; }
      }
      let nLoop = 0;
      for (const k of [...relVars].filter((x) => /^i\$\d+$/.test(x)).sort()) {
        if (nLoop >= 2) break;
        enumVars.push({ name: k, vals: [-2n, -1n, 0n, 1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n, 9n, 10n] });
        nLoop++;
      }
      let found = null;
      if (nI64 <= 3 && nLen <= 2 && nLoop <= 2) {
        const vals = new Map();
        const idx = new Array(enumVars.length).fill(0);
        for (;;) {
          for (let i = 0; i < enumVars.length; i++) vals.set(enumVars[i].name, enumVars[i].vals[idx[i]]);
          if (eff.every((a) => cmpHold(linEvalAt(a.lhs, vals), a.op, linEvalAt(a.rhs, vals)))) {
            const iv = linEvalAt(ob.form, vals);
            if (kind === 'low' ? iv < 0n : iv >= linEvalAt(lf, vals)) {
              // 被跳过叶子逐一代入过滤:可求值(evalContractExpr ok)必须为真,不可求值不据此剔除;
              // 全部候选被滤掉 → found 保持 null,退回"无反例"消息变体
              if (skippedLeaves.every((sl) => { const r2 = this.evalContractExpr(sl, vals); return !r2.ok || r2.v === true; })) {
                found = new Map(vals); break;
              }
            }
          }
          let carry = enumVars.length - 1; // 末位最快推进,确定性枚举序
          while (carry >= 0) {
            idx[carry]++;
            if (idx[carry] < enumVars[carry].vals.length) break;
            idx[carry] = 0; carry--;
          }
          if (carry < 0) break;
        }
      }
      const parts = [];
      if (found) for (const [k, v] of found) parts.push(`${k} = ${v}`);
      const cex = parts.length ? `(反例:${parts.join(', ')})` : '';
      const msgSuffix = d.requires.msg ? ';' + d.requires.msg : '';
      obResults.push({ ob, kind: 'violated', obligation: oblText, counterexample: parts.length ? parts.join(', ') : null });
      const dg = err('M3045',
        `函数 "${d.name}" 的索引 "${ob.text}" 可静态证明越界(违反义务:${oblText})${cex}${msgSuffix}`,
        ob.span,
        `让索引满足 ${oblText} 对所有满足 requires 的调用成立(调整 requires 边界或索引表达式);该越界在运行时本会以 M4003 panic。`);
      // v1.1 S-1(--proof-format smt-lib):义务追溯字段(additive;仅该 checker 选项开启时挂载,
      // 不带新旗标的既有 --json 逐字节不变)。violated = 内部已证反例存在 → solver_status 'sat'。
      if (this.options?.proofAnnotate) {
        dg.proofId = `vc:${d.name}:${obIdx}`;
        dg.solverStatus = 'sat';
      }
      this.diags.push(dg);
    }

    // 5) 未证明清单:默认只收集;options.warnUnprovenIndex(--warn-unproven-index)下发 W3105。
    //    噪声门控:该文件已有 error 诊断(如索引类型错误 M3002)时不再叠加 W3105 —— 错误优先,告警不稀释
    if (this.options?.warnUnprovenIndex && unproven.length > 0) {
      const file = unproven[0].ob.span.file ?? mod.file;
      const hasError = this.diags.some((x) => x.severity === 'error' && (x.span?.file ?? null) === file);
      if (!hasError) {
        for (const u of unproven) {
          const dg = warn('W3105',
            `函数 "${d.name}" 的索引 "${u.ob.text}" 无法静态证明在界内(未证明:${u.goals.join('; ')})`,
            u.ob.span);
          // v1.1 S-1:义务追溯字段(additive;同 M3045 口径)。unproven = 内部放弃判定 → 'unknown'。
          if (this.options?.proofAnnotate) {
            dg.proofId = `vc:${d.name}:${u.idx}`;
            dg.solverStatus = 'unknown';
          }
          this.diags.push(dg);
        }
      }
    }

    // 6) 证明记录(v0.52 阶段 3,--proof-report 消费):仅登记有索引义务的函数;纯只读视图,
    //    不进诊断通道、不影响退出码 —— 与 M3045/W3105 共存而不冲突
    if (obligations.length > 0) {
      const file = obResults[0].ob.span.file ?? mod.file;
      // v0.56(B1):记录携带模块绝对路径——多入口/同显示名不同目录时,报告去重按 abs+fn,
      // 不能再用展示路径(file)反查(util.ming 会被跨目录误合并)。
      const rec = { file, abs: mod.absPath, fn: d.name, total: obligations.length, proven: 0, violated: 0, unproven: 0, obligations: [] };
      for (const r of obResults) {
        rec[r.kind]++;
        rec.obligations.push({
          file, fn: d.name, index: r.ob.idxText, kind: r.kind, obligation: r.obligation,
          line: r.ob.span.line ?? null, col: r.ob.span.col ?? null, counterexample: r.counterexample,
          scope: r.ob.scope ?? 'body', // v0.57:additive —— 'body' 直线体 / 'loop' 范围 for 循环体内
        });
      }
      this.proofRecords.push(rec);
    }
  }

  // 契约表达式线性子集求值(IntLit/Ident/一元 - !/算术 +-*/%/比较/&& ||)。
  // 返回 {ok:true, v:BigInt|bool} 或 {ok:false}(子集之外、除零、i64 溢出均放弃判定)。
  evalContractExpr(e, binds) {
    switch (e.nt) {
      case 'IntLit': {
        if (e.bits !== 64 || typeof e.v !== 'bigint') return { ok: false };
        return { ok: true, v: e.v };
      }
      case 'Ident': {
        const b = binds.get(e.name);
        return b !== undefined ? { ok: true, v: b } : { ok: false };
      }
      case 'Unary': {
        const a = this.evalContractExpr(e.expr, binds);
        if (!a.ok) return a;
        if (e.op === '-' && typeof a.v === 'bigint') return { ok: true, v: -a.v };
        if (e.op === '!' && typeof a.v === 'boolean') return { ok: true, v: !a.v };
        return { ok: false };
      }
      case 'Binary': {
        const op = e.op;
        if (op === '&&' || op === '||') {
          const l = this.evalContractExpr(e.l, binds);
          if (!l.ok || typeof l.v !== 'boolean') return { ok: false };
          if (op === '&&' && !l.v) return { ok: true, v: false };
          if (op === '||' && l.v) return { ok: true, v: true };
          const r = this.evalContractExpr(e.r, binds);
          if (!r.ok || typeof r.v !== 'boolean') return { ok: false };
          return { ok: true, v: r.v };
        }
        const l = this.evalContractExpr(e.l, binds);
        const r = this.evalContractExpr(e.r, binds);
        if (!l.ok || !r.ok) return { ok: false };
        if (['==', '!=', '<', '<=', '>', '>='].includes(op)) {
          if (typeof l.v !== typeof r.v) return { ok: false };
          let b2;
          switch (op) {
            case '==': b2 = l.v === r.v; break;
            case '!=': b2 = l.v !== r.v; break;
            case '<': b2 = l.v < r.v; break;
            case '<=': b2 = l.v <= r.v; break;
            case '>': b2 = l.v > r.v; break;
            default: b2 = l.v >= r.v; break;
          }
          return { ok: true, v: b2 };
        }
        if (typeof l.v !== 'bigint' || typeof r.v !== 'bigint') return { ok: false };
        const I64_MIN = -(2n ** 63n), I64_MAX = (2n ** 63n) - 1n;
        let v;
        switch (op) {
          case '+': v = l.v + r.v; break;
          case '-': v = l.v - r.v; break;
          case '*': v = l.v * r.v; break;
          case '/': if (r.v === 0n || (r.v === -1n && l.v === I64_MIN)) return { ok: false }; v = l.v / r.v; break;
          case '%': if (r.v === 0n) return { ok: false }; v = l.v % r.v; break;
          default: return { ok: false }; // 位运算/移位 v1 不支持(放弃判定)
        }
        if (v < I64_MIN || v > I64_MAX) return { ok: false }; // 溢出语义无法镜像,放弃判定
        return { ok: true, v };
      }
      default: return { ok: false };
    }
  }

  callFnType(ft, e, ctx, expected) {
    const r = resolveT(ft, new Map());
    if (!r) return null;
    if (r.k === 'ctor') return this.callCtor(r, e, ctx);
    if (r.k !== 'fn') {
      this.diags.push(err('M3021', `${typeStr(r)} 不是函数,不能调用`, e.callee.span));
      return null;
    }
    if (r.effects?.size) this.checkEffects(ctx, r.effects, e.callee.span, null, '函数值');
    if (e.args.length !== r.ps.length) {
      this.diags.push(err('M3005', `这个函数需要 ${r.ps.length} 个参数,得到 ${e.args.length}`, e.span));
    }
    const binds = new Map();
    const argTs = [];
    for (let i = 0; i < e.args.length; i++) {
      argTs.push(this.checkExpr(e.args[i], ctx, r.ps[i] ?? undefined));
    }
    this.checkPtrArgs(e.args, argTs, ctx, '函数值', !!r.extern); // v0.54
    this.checkSliceArgs(e.args, argTs, '函数值'); // v0.87 ADR-009 S2
    for (let i = 0; i < Math.min(e.args.length, r.ps.length); i++) {
      if (!this.untrustedMismatchDiag(argTs[i], r.ps[i], e.args[i].span, `参数 #${i + 1} 类型不匹配`)
        && !unify(argTs[i], r.ps[i], binds)) {
        this.diags.push(err('M3002', `参数 #${i + 1} 类型不匹配:期望 ${typeStr(r.ps[i], binds)},实际 ${typeStr(argTs[i], binds)}`, e.args[i].span));
      }
    }
    return resolveT(r.ret, binds) ?? r.ret;
  }

  callCtor(ctor, e, ctx) {
    if (!ctor) return null;
    const binds = new Map();
    if (e.args.length !== ctor.arity) {
      this.diags.push(err('M3005', `变体 ${ctor.enumT.name}.${ctor.variant} 需要 ${ctor.arity} 个值,得到 ${e.args.length}`, e.span));
    }
    const argTs = e.args.map(a => this.checkExpr(a, ctx, ctor.ps?.[0] ?? undefined));
    // v0.54 审查 B3:Some(q)/Ok(q)/用户变体把 Ptr 装进载荷,同样不能在 unsafe 块外。
    // 报在调用表达式 span 上,便于与 checkPtrArgs(直接作为实参)按 span 去重。
    const ptrI = argTs.findIndex(t => typeContainsPtr(t ? resolveT(t, new Map()) : null));
    if (ptrI >= 0) this.checkPtrPayload(argTs[ptrI], e.span, ctx, '变体载荷');
    // v0.87(ADR-009 S2):变体载荷 Slice 禁面(与 Vec 元素/结构体字段同口径)
    const sliceI = argTs.findIndex(t => typeContainsSlice(t ? resolveT(t, new Map()) : null));
    if (sliceI >= 0) this.checkSlicePayload(argTs[sliceI], e.span, '变体载荷');
    if (ctor.ps) {
      for (let i = 0; i < Math.min(argTs.length, ctor.ps.length); i++) {
        if (!unify(argTs[i], ctor.ps[i], binds)) {
          // v0.71(#69 m2):变体构造载荷位接入污点专用码——与 struct 字面量字段前置
          // (checkStructLit,v0.61)同款先例,但不采用其"先前置"结构:Some/Ok/Err 的载荷槽
          // 是泛型 tvar,污实参 unify 成功(绑定 T=Untrusted[...])是污类型自洽传播
          // (v0.61 deepResolveT 修复所保的合法性),必须放行——统一走"unify 失败后前置",
          // 仅具体净槽(用户变体 str 载荷等)发 M3049(带净化处方),其余维持 M3002。
          if (this.untrustedMismatchDiag(argTs[i], ctor.ps[i], e.args[i].span, '变体载荷类型不匹配')) continue;
          this.diags.push(err('M3002', `变体值类型不匹配:期望 ${typeStr(ctor.ps[i], binds)},实际 ${typeStr(argTs[i], binds)}`, e.args[i].span));
        }
      }
    }
    // v0.61:载荷深层落定(deepResolveT)——构造器 tvar 已由实参绑定,不落定会让
    // Option/Result 的污点载荷以未解析 var 外流(逃过 debug 禁面与 sink 检查)。
    return deepResolveT(ctor.enumT, binds) ?? ctor.enumT;
  }

  checkBuiltinCall(name, e, ctx) {
    const spec = BUILTIN_FNS[name];
    if (spec.effect) this.checkEffects(ctx, new Set([spec.effect]), e.callee.span, null, name);
    const min = spec.min ?? spec.params.length;
    const max = spec.max ?? spec.params.length;
    if (e.args.length < min || e.args.length > max) {
      this.diags.push(err('M3005', `${name} 需要 ${min}${max !== min ? '-' + max : ''} 个参数,得到 ${e.args.length}`, e.span));
    }
    // v0.40 修复:内建调用参数是值位置(此前缺 valuePos → if 表达式实参返回 unit)
    const argTs = e.args.map(a => this.checkExpr(a, ctx, undefined, true));
    const binds = new Map();
    for (let i = 0; i < Math.min(argTs.length, spec.params.length); i++) {
      const p = spec.params[i];
      // v0.87(ADR-009 S2):Slice 实参逃逸门禁(先行)——内建的一切参数位都是逃逸面
      // (debug/print/assert_eq/fs/net 全等);已发 M3051 则跳过位特定检查,避免双报。
      if (typeContainsSlice(resolveT(argTs[i], new Map()))) {
        this.diags.push(err('M3051',
          `Slice 视图不可逃逸当前块(线性约束):不能作为内建 ${name} 的实参 #${i + 1}`,
          e.args[i]?.span, CODE_HINTS.M3051));
        continue;
      }
      if (p === 'display') {
        // v0.59 P2 审查 MINOR#2:never 是底类型(表达式已必然终止/被拒绝),
        // 与 str(...) 的显示约束 unify 相容,不再级联 M3002。
        const rt = resolveT(argTs[i], binds);
        // v0.61(ADR-002):print/str 的显示位对 Untrusted 发专用码 M3049
        // (不能当 str 用;打印通道同属注入面)。
        if (rt?.k !== 'never' && rt?.k !== 'untrusted' && !isPrimitiveDisplay(argTs[i], binds)) {
          this.diags.push(err('M3002', `${name} 的参数 #${i + 1} 必须是 int/float/bool/str,实际是 ${typeStr(argTs[i], binds)}`, e.args[i].span,
            '其他类型用 debug(x)。'));
        } else if (rt?.k === 'untrusted') {
          this.untrustedMismatchDiag(argTs[i], T_STR, e.args[i].span, `${name} 的参数 #${i + 1} 类型不匹配`);
        }
      } else if (p === 'outdisplay') {
        // v0.77(架构师裁决):print 家族出向透传位——接受既有显示基元(int/float/bool/
        // str)外,另接受 Untrusted[str](污值合法流出存储面);Untrusted[Json] 等其他
        // 载体维持 M3049(先投影)。never 兼容性沿 v0.59 P2 口径(底类型)。
        // 审查 m5:嵌套污形态(Vec[Untrusted[str]] 等)走 untrustedMismatchDiag(M3049
        // 复合 remedy,对齐 v0.71 嵌套位纪律)——不再落 M3002+误导 hint(走 debug 撞 M3050)。
        const rt = resolveT(argTs[i], binds);
        if (rt?.k === 'untrusted') {
          if (resolveT(rt.el, new Map())?.k !== 'str') {
            this.untrustedMismatchDiag(argTs[i], T_STR, e.args[i].span, `${name} 的参数 #${i + 1} 类型不匹配`);
          }
          // Untrusted[str]:透传放行(存储面,污值写出)
        } else if (typeContainsUntrusted(argTs[i], binds)) {
          this.untrustedMismatchDiag(argTs[i], T_STR, e.args[i].span, `${name} 的参数 #${i + 1} 类型不匹配`);
        } else if (rt?.k !== 'never' && !isPrimitiveDisplay(argTs[i], binds)) {
          this.diags.push(err('M3002', `${name} 的参数 #${i + 1} 必须是 int/float/bool/str,实际是 ${typeStr(argTs[i], binds)}`, e.args[i].span,
            '其他类型用 debug(x)。'));
        }
      } else if (p === 'any') {
        const r = resolveT(argTs[i], binds);
        if (spec.noFn && r?.k === 'fn') this.diags.push(err('M3002', 'debug 不能用于函数值', e.args[i].span));
        // v0.54:Ptr 不可打印/调试
        if (r?.k === 'ptr') this.diags.push(err('M3002', `${typeStr(r)} 不能传给 debug(指针不可打印)`, e.args[i].span));
        // v0.61(ADR-002 §3.2 补丁 b):调试通道即洗白通道——debug(any) 把任意值
        // 转成净 str,实参"含"Untrusted(含容器/struct 载荷递归)一律静态拒绝(与 Ptr 同款禁面)。
        if (r?.k === 'untrusted' || typeContainsUntrusted(r)) {
          this.diags.push(err('M3050',
            `debug 的参数含 ${typeStr(r)}:debug 是洗白通道(把任意值转成净 str),污点值禁止进入`,
            e.args[i].span, CODE_HINTS.M3050));
        }
      } else if (p === 'eq') {
        if (i === 1 && !unify(argTs[0], argTs[1], binds)) {
          this.diags.push(err('M3002', `assert_eq 两侧类型不同:${typeStr(argTs[0], binds)} vs ${typeStr(argTs[1], binds)}`, e.span));
        }
        if (!isComparable(argTs[i], binds)) this.diags.push(err('M3008', 'assert_eq 不支持函数值', e.args[i].span));
      } else if (p === 'jsonval') {
        // v0.68(ADR-004 §4.2):与 checkStdCall 的 jsonval 位同口径——顶层 Untrusted 实参
        // 发专用码 M3049(唯一整体出口闭合),已发专用码则跳过通用 JSON 兼容检查。
        if (this.untrustedMismatchDiag(argTs[i], { k: 'json' }, e.args[i].span, `${name} 的参数 #${i + 1} 类型不匹配`)) continue;
        this.checkJsonCompatible(argTs[i], binds, e.args[i].span);
      } else if (!this.untrustedMismatchDiag(argTs[i], p, e.args[i].span, `${name} 的参数 #${i + 1} 类型不匹配`)
        && !unify(argTs[i], p, binds)) {
        this.diags.push(err('M3002', `${name} 的参数 #${i + 1} 类型不匹配:期望 ${typeStr(p)},实际 ${typeStr(argTs[i], binds)}`, e.args[i].span));
      }
    }
    return spec.ret;
  }

  // JSON 兼容性静态检查(递归):int/float/bool/str/Vec[T]/Map[str,T]/Option[T]/元组/Json
  checkJsonCompatible(t, binds, span, depth = 0) {
    if (depth > 32) { this.diags.push(err('M3033', '类型嵌套过深,无法 JSON 序列化', span)); return; }
    const r = resolveT(t, binds);
    if (!r) return;
    switch (r.k) {
      case 'int': case 'float': case 'bool': case 'str': case 'json': return;
      case 'vec': this.checkJsonCompatible(r.el, binds, span, depth + 1); return;
      case 'tuple': r.ts.forEach(x => this.checkJsonCompatible(x, binds, span, depth + 1)); return;
      case 'opt': this.checkJsonCompatible(r.el, binds, span, depth + 1); return;
      case 'map':
        if (resolveT(r.kt, binds)?.k !== 'str') {
          this.diags.push(err('M3033', `JSON 对象的键必须是 str,实际 ${typeStr(r.kt, binds)}`, span));
          return;
        }
        this.checkJsonCompatible(r.vt, binds, span, depth + 1);
        return;
      default:
        this.diags.push(err('M3033', `${typeStr(r, binds)} 不能 JSON 序列化(结构体/枚举请自行拆解字段)`, span,
          'JSON 兼容类型:int/float/bool/str/Vec[T]/Map[str, T]/Option[T]/元组/Json。'));
    }
  }

  // ---- S9(v0.64,plan §4.5.1/§4.5.7;审查修复 M1 改两遍式)----
  // v1 不再做 AST 独立判定"什么是 serve 调用"(修前 isDirectServeCall 对 Ident 基名只查
  // mod.imports、不咨询遮蔽守卫,use std.net + 局部 net: S 时 trait 方法 net.serve(7) 被
  // 误报 M3002)。两遍式:第一遍在 checkStdCall 的 std.net.serve 特例解析成功处按节点引用
  // 身份收集(遮蔽情形解析为方法调用,根本不进集合);本函数是第二遍——在 run() 收尾对每个
  // serve 调用点的 handler 声明体子树做身份扫描。间接封装(handler 调 helper,helper 体内
  // serve)仍不扫描——检查面是 handler 声明体本身,该残留如实登记(plan §4.5.7 S9/GUIDE)。
  // 嵌套 fn/lambda/match 臂一并下沉——它们是 handler 声明体的子树,且函数体检查期都会
  // 经 checkStdCall 解析登记。seen 防环:checker 给表达式回填的 def/mod 反向引用
  // 可能把扫描带回同一子树。
  findServeCalls(node, out = [], seen = new Set()) {
    if (!node || typeof node !== 'object') return out;
    if (seen.has(node)) return out;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const x of node) this.findServeCalls(x, out, seen);
      return out;
    }
    if (node.nt === 'Call' && this.serveCallNodes.has(node)) out.push(node);
    for (const [k, v] of Object.entries(node)) {
      if (k === 'span' || k === 'nameSpan' || k === 'docs') continue;
      this.findServeCalls(v, out, seen);
    }
    return out;
  }

  checkStdCall(f, e, ctx) {
    // ---- std.sync.spawn / std.sync.join(泛型特例)----
    if (f.mod === 'sync' && f.fn.name === 'spawn') {
      if (f.fn.effect) this.checkEffects(ctx, new Set([f.fn.effect]), e.callee?.span ?? e.span, null, `${f.mod}.${f.fn.name}`);
      if (e.args.length < 1) {
        this.diags.push(err('M3005', 'spawn 需要 1-N 个参数:spawn(函数值, 参数...)', e.span));
        return null;
      }
      const fnT = this.checkExpr(e.args[0], ctx);
      const fnR = resolveT(fnT, new Map());
      if (!fnR || fnR.k !== 'fn') {
        this.diags.push(err('M3002', `spawn 的第一个参数必须是函数值(实际 ${typeStr(fnR, new Map())})`, e.args[0].span,
          'spawn 只接受模块级命名函数值;子任务在隔离子 VM 中运行,建议只 spawn 纯函数。'));
        return null;
      }
      if (e.args.length - 1 !== fnR.ps.length) {
        this.diags.push(err('M3005', `spawn 需要 ${fnR.ps.length} 个任务参数,得到 ${e.args.length - 1}`, e.span));
        return null;
      }
      e.args.slice(1).forEach((a, i) => {
        const at = this.checkExpr(a, ctx, fnR.ps[i]);
        // v0.87(ADR-009 S2):跨任务实参 = 逃逸面(视图不可随任务过界;子任务独立 VM,
        // 视图的宿主侧引用表示无对应物)
        if (typeContainsSlice(resolveT(at, new Map()))) {
          this.diags.push(err('M3051',
            `Slice 视图不可逃逸当前块(线性约束):不能作为 spawn 任务实参 #${i + 1}(视图不可跨任务)`,
            a.span, CODE_HINTS.M3051));
        }
        if (!this.untrustedMismatchDiag(at, fnR.ps[i], a.span, `spawn 参数 #${i + 1} 类型不匹配`)
          && !unify(at, fnR.ps[i], new Map())) {
          this.diags.push(err('M3002', `spawn 参数 #${i + 1} 类型不匹配:期望 ${typeStr(fnR.ps[i])},实际 ${typeStr(at, new Map())}`, a.span));
        }
      });
      const ret = fnR.ret;
      // Join 检查优先于通用跨任务白名单(更具体的错误码 M3034)
      this.checkJoinNotStored(ret, new Map(), e.span, '作为 spawn 的返回类型(子任务句柄不能跨任务)');
      if (fnR.ps.length === 1) this.checkJoinNotStored(fnR.ps[0], new Map(), e.span, '作为 spawn 的参数类型(子任务句柄不能跨任务)');
      if (!this.wireableRetType(ret)) {
        this.diags.push(err('M3002', `spawn 的返回类型 ${typeStr(ret)} 不能跨任务传递(支持:int/u64/float/bool/str/Json/Vec/Map/Untrusted[载体])`, e.span));
        return null;
      }
      return mkJoin(ret);
    }
    if (f.mod === 'sync' && f.fn.name === 'spawn_all') {
      if (f.fn.effect) this.checkEffects(ctx, new Set([f.fn.effect]), e.callee?.span ?? e.span, null, `${f.mod}.${f.fn.name}`);
      if (e.args.length !== 2) {
        this.diags.push(err('M3005', 'spawn_all 需要 2 个参数:spawn_all(单参数函数值, Vec[参数类型])', e.span));
        return null;
      }
      const fnT = this.checkExpr(e.args[0], ctx);
      const fnR = resolveT(fnT, new Map());
      if (!fnR || fnR.k !== 'fn' || fnR.ps.length !== 1) {
        this.diags.push(err('M3002', `spawn_all 的第一个参数必须是单参数函数值(实际 ${typeStr(fnR, new Map())})`, e.args[0].span));
        return null;
      }
      const vT = this.checkExpr(e.args[1], ctx);
      const vR = resolveT(vT, new Map());
      if (!vR || vR.k !== 'vec' || !unify(vR.el, fnR.ps[0], new Map())) {
        // v0.71(#69 N-63.1):元素含污(实际 Vec[Untrusted[...]] 传给净参数函数)→ M3049
        // 指向元素类型,不再回落"第二个参数必须是 Vec[X]"通用码;其余形态维持 M3002。
        if (!(vR && vR.k === 'vec' && this.untrustedMismatchDiag(vR.el, fnR.ps[0], e.args[1].span, 'spawn_all 的 Vec 元素类型不匹配'))) {
          this.diags.push(err('M3002', `spawn_all 的第二个参数必须是 Vec[${typeStr(fnR.ps[0])}](实际 ${typeStr(vR, new Map())})`, e.args[1].span));
        }
        return null;
      }
      const ret = fnR.ret;
      this.checkJoinNotStored(ret, new Map(), e.span, '作为 spawn_all 的任务返回类型');
      if (!this.wireableRetType(ret)) {
        this.diags.push(err('M3002', `spawn_all 的任务返回类型 ${typeStr(ret)} 不能跨任务传递`, e.span));
        return null;
      }
      return mkVec(mkRes(ret, T_STR));
    }
    if (f.mod === 'sync' && f.fn.name === 'join') {
      if (f.fn.effect) this.checkEffects(ctx, new Set([f.fn.effect]), e.callee?.span ?? e.span, null, `${f.mod}.${f.fn.name}`);
      if (e.args.length !== 1) {
        this.diags.push(err('M3005', 'join 需要 1 个参数:join(句柄)', e.span));
        return null;
      }
      const ht = this.checkExpr(e.args[0], ctx);
      const hr = resolveT(ht, new Map());
      if (!hr || hr.k !== 'join') {
        this.diags.push(err('M3002', `join 的参数必须是 Join[T] 句柄(实际 ${typeStr(hr, new Map())})`, e.args[0].span));
        return null;
      }
      return mkRes(hr.el, T_STR);
    }
    if (f.mod === 'sync' && f.fn.name === 'join_detailed') {
      if (f.fn.effect) this.checkEffects(ctx, new Set([f.fn.effect]), e.callee?.span ?? e.span, null, `${f.mod}.${f.fn.name}`);
      if (e.args.length < 1 || e.args.length > 2) {
        this.diags.push(err('M3005', 'join_detailed 需要 1-2 个参数:join_detailed(句柄[, 超时毫秒])', e.span));
        return null;
      }
      const ht = this.checkExpr(e.args[0], ctx);
      const hr = resolveT(ht, new Map());
      if (!hr || hr.k !== 'join') {
        this.diags.push(err('M3002', `join_detailed 的参数必须是 Join[T] 句柄(实际 ${typeStr(hr, new Map())})`, e.args[0].span));
        return null;
      }
      if (e.args.length === 2) {
        const tt = this.checkExpr(e.args[1], ctx, INT_TYPES.i64);
        const tr = resolveT(tt, new Map());
        if (!tr || tr.k !== 'int' || tr.bits !== 64 || tr.signed !== true) {
          this.diags.push(err('M3002', `join_detailed 的超时参数必须是 i64 毫秒(实际 ${typeStr(tr, new Map())})`, e.args[1].span));
          return null;
        }
      }
      return mkRes(hr.el, { k: 'json' });
    }
    if (f.mod === 'sync' && f.fn.name === 'cancel') {
      if (f.fn.effect) this.checkEffects(ctx, new Set([f.fn.effect]), e.callee?.span ?? e.span, null, `${f.mod}.${f.fn.name}`);
      if (e.args.length !== 1) {
        this.diags.push(err('M3005', 'cancel 需要 1 个参数:cancel(句柄)', e.span));
        return null;
      }
      const ht = this.checkExpr(e.args[0], ctx);
      const hr = resolveT(ht, new Map());
      if (!hr || hr.k !== 'join') {
        this.diags.push(err('M3002', `cancel 的参数必须是 Join[T] 句柄(实际 ${typeStr(hr, new Map())})`, e.args[0].span));
        return null;
      }
      return T_BOOL;
    }
    // ---- std.net.serve(v0.62,ADR-001 §5.2 任务 1;参照 sync.spawn 特例)----
    // 形态:实参必须是命名模块函数引用(闭包/lambda、本地函数、变量持函数值、任意表达式
    // 一律拒绝——运行面按 fnref 解析,与 spawn 的运行时口径一致);载荷:单参数
    // Untrusted[Json](v0.68 ADR-004 §2.1 候选 A——请求载荷是网络内容源,整树污进
    // handler,期待 Json 的一切位置自动 M3049,sink 门禁免费)、返回 Json(响应是 Ming
    // 产出,不标,清单 6;v1 不深检请求/响应键集——清单 3,键集由 GUIDE/§66 测试锁定);
    // 效果白名单见 SERVE_HANDLER_EFFECTS,sync/unsafe/ffi 编译期拒绝(清单 2/11;零新增
    // M 码——清单 4,就近复用 M3002 实参形态错)。调用方未声明 with net 由本特例开头的
    // checkEffects 以 M3029 拒绝(既有机制,登记 effect: 'net' 自动生效)。
    if (f.mod === 'net' && f.fn.name === 'serve') {
      if (f.fn.effect) this.checkEffects(ctx, new Set([f.fn.effect]), e.callee?.span ?? e.span, null, `${f.mod}.${f.fn.name}`);
      if (e.args.length !== 2) {
        this.diags.push(err('M3005', 'serve 需要 2 个参数:serve(端口, handler)', e.span));
        return null;
      }
      const pt = this.checkExpr(e.args[0], ctx, INT_TYPES.i64);
      const pr = resolveT(pt, new Map());
      if (!pr || pr.k !== 'int' || pr.bits !== 64 || pr.signed !== true) {
        this.diags.push(err('M3002', `serve 的端口参数必须是 i64(实际 ${typeStr(pr, new Map())})`, e.args[0].span));
      }
      const hArg = e.args[1];
      if (hArg.nt === 'Lambda') {
        this.diags.push(err('M3002', 'serve 的 handler 必须是命名模块函数引用,不接受闭包/lambda', hArg.span,
          '定义模块级 fn handler(req: Untrusted[Json]) -> Json { ... },然后 serve(8080, handler)。'));
        return null;
      }
      // 命名引用形态:Ident = 当前模块级 fn(可非 pub——同模块口径放行)。Field(跨模块
      // 导入)不再放行(M2 收紧,审查修复):v1 请求 worker 管线只加载入口单文件源,跨模块
      // 模块源无法在隔离子 VM 中解析,跨模块 handler 运行期每请求必 500(继承 spawn 管线
      // 既有缺口;serve 在 checker 层先行收紧同口径,待 worker 管线支持多模块源后再放开)。
      // Field 形态一律 M3002 + 专 hint;未定义名/可见性等自然诊断仍由下方 checkExpr 先行
      // 产出,本特例 M3002 追加其上
      let namedRef = false;
      let crossModRef = null;
      if (hArg.nt === 'Ident') {
        namedRef = !ctx.scope.lookupValue(hArg.name) && ctx.mod.items.get(hArg.name)?.kind === 'fn';
      } else if (hArg.nt === 'Field' && hArg.base.nt === 'Ident'
        && !ctx.scope.lookupValue(hArg.base.name) && ctx.mod.imports.has(hArg.base.name)) {
        const imp = ctx.mod.imports.get(hArg.base.name);
        if (!imp.std && imp.local.items.get(hArg.name)?.kind === 'fn') {
          crossModRef = hArg.base.name + '.' + hArg.name;
        }
      }
      if (!namedRef) {
        const ft = this.checkExpr(hArg, ctx); // 未定义名等自然诊断先行产出(spawn 同款)
        const fr = resolveT(ft, new Map());
        this.diags.push(err('M3002',
          crossModRef
            ? `serve 的 handler 不能是跨模块函数引用(${crossModRef};v1 worker 管线不支持跨模块模块源加载,运行期每请求必失败)`
            : `serve 的 handler 必须是命名模块函数引用 fn(Untrusted[Json]) -> Json(不接受闭包/lambda/本地函数/变量/任意表达式;实际 ${typeStr(fr, new Map())})`,
          hArg.span,
          crossModRef
            ? 'v1 worker 管线不支持跨模块模块源加载;handler 须与 serve 同模块(可非 pub,由同模块口径放行)。'
            : '定义模块级 fn handler(req: Untrusted[Json]) -> Json { ... },然后 serve(8080, handler)。'));
        return null;
      }
      const ht = this.checkExpr(hArg, ctx);
      const hr = resolveT(ht, new Map());
      if (!hr || hr.k !== 'fn' || hr.ps.length !== 1) {
        this.diags.push(err('M3002', `serve 的 handler 必须是单参数函数 fn(Untrusted[Json]) -> Json(实际 ${typeStr(hr, new Map())})`, hArg.span));
        return null;
      }
      // 载荷形态(清单 3):形参 Untrusted[Json](v0.68 ADR-004 §2.1——请求载荷不可信,
      // 整树污进 handler)、返回 Json(响应 {status, headers, body} 是 Ming 产出,不标,
      // 清单 6);键集固定 additive,v1 只检类型不深检键集
      const pR = resolveT(hr.ps[0], new Map());
      if (!pR || pR.k !== 'untrusted' || resolveT(pR.el, new Map())?.k !== 'json') {
        this.diags.push(err('M3002', `serve 的 handler 形参必须是 Untrusted[Json](实际 ${typeStr(hr.ps[0], new Map())})`, hArg.span,
          '请求载荷不可信(ADR-004):字段经 .get()/.as_str() 投影后净化使用;返回 Json 不标(响应是 Ming 产出)。'));
        return null;
      }
      const rR = resolveT(hr.ret, new Map());
      if (!rR || rR.k !== 'json') {
        this.diags.push(err('M3002', `serve 的 handler 返回类型必须是 Json(实际 ${typeStr(hr.ret, new Map())})`, hArg.span,
          '响应载荷是 Json{status, headers, body}(键集固定 additive)。'));
        return null;
      }
      // handler 效果白名单(清单 2):SERVE_HANDLER_EFFECTS 之外恰为 sync/unsafe/ffi 三禁效果
      const badEff = [...(hr.effects ?? new Set())].filter(x => !SERVE_HANDLER_EFFECTS.has(x));
      if (badEff.length) {
        this.diags.push(err('M3002',
          `serve 的 handler "${hArg.name}" 声明了 with ${badEff.join(', ')}(白名单:io, time, fs, net, env, rand, crypto, proc)`,
          hArg.span,
          'sync/unsafe/ffi 在 handler 内编译期拒绝(ADR-001 清单 2/11):sync 的结构化并发在 handler 内缺少自然块边界,unsafe/ffi 是 C 原生限定。'));
        return null;
      }
      // S9 两遍式·第一遍(v0.64,plan §4.5.1;审查修复 M1):嵌套 serve 编译期拒绝——
      // handler 体内再挂服务在 v1 无 policing(实测:check 放行、内层真实绑定、外层 30s
      // 硬杀后内层连同在途连接被斩)。此处只登记:本调用已解析为 std.net.serve 且
      // handler 形态/载荷/效果白名单全过,Call 节点按引用身份入 serveCallNodes。
      // 第二遍在 run() 收尾统一扫描 handler 声明体子树(顺序无关:handler 定义可在
      // serve 调用之前或之后,也不再依赖 handler 体与调用点的检查先后);报告位置 =
      // 内层 serve 调用自身 span(沿 v1 口径)。遮蔽情形(局部 net: S 的 trait 方法
      // net.serve)走方法调用路径,不进本特例 → 不登记 → 不误伤。
      this.serveCallNodes.add(e);
      this.serveCallSites.push({ node: e, handlerName: hArg.name, mod: ctx.mod });
      return mkRes(INT_TYPES.i64, T_STR);
    }
    if (f.fn.effect) this.checkEffects(ctx, new Set([f.fn.effect]), e.callee?.span ?? e.span, null, `${f.mod}.${f.fn.name}`);
    // v0.54:std.mem.alloc/free 是原生存取,必须在 unsafe 块内
    if (f.mod === 'mem') this.requireUnsafeContext(ctx, e.callee?.span ?? e.span, `std.mem.${f.fn.name}`);
    const min = f.fn.min ?? f.fn.params.length;
    const max = f.fn.max ?? f.fn.params.length;
    if (e.args.length < min || e.args.length > max) {
      this.diags.push(err('M3005', `std.${f.mod}.${f.fn.name} 需要 ${min}${max !== min ? '-' + max : ''} 个参数,得到 ${e.args.length}`, e.span));
    }
    const binds = new Map();
    const argTs = [];
    // v0.77(ADR-007 清单 5):json.parse 两域接缝——按实参载体分派(机制先例 =
    // v0.68 投影表"按接收者载体分派"):污 str 实参 → Result[Untrusted[Json], str]
    // (投影表 v0.68 全套消费面直接适用);净 str → 净 Json 逐字不变(回归红线)。
    // 污值但载体非 str(如 Untrusted[Json])经 untrustedMismatchDiag 发 M3049;
    // 与 stringify 拒绝对称——读侧污进污出、写侧整体出口闭合。
    if (f.mod === 'json' && f.fn.name === 'parse' && e.args.length === 1) {
      const t = this.checkExpr(e.args[0], ctx, T_STR, true);
      const r = resolveT(t, new Map());
      if (r?.k === 'untrusted' && resolveT(r.el, new Map())?.k === 'str') {
        return mkRes(mkUntrusted({ k: 'json' }), T_STR);
      }
      if (!this.untrustedMismatchDiag(t, T_STR, e.args[0].span, '参数 #1 类型不匹配')
        && !unify(t, T_STR, binds)) {
        this.diags.push(err('M3002', `参数 #1 类型不匹配:期望 str,实际 ${typeStr(t, binds)}`, e.args[0].span));
      }
      return f.fn.ret;
    }
    // v1.5(ADR-016 §2.2):json.stringify_untrusted——v0.68 登记候选落地(Json→str 第二
    // 出口)。载体分派(机制先例 = 上方 json.parse 两域接缝/v0.68 投影表"按接收者载体
    // 分派"):净 Json 实参 → 净 str(与 stringify 同编码,既有调用零迁移);Untrusted[Json]
    // 实参 → Untrusted[str](污进污出,编码保污——产出恒污,只能流向 out 槽位:print 出向
    // 透传/write_file 'outstr'/http body 'outstr'(ADR-016 §2.1),类型层不可回流计算面:
    // debug/插值/as 照旧 M3050/M3008)。污值但载体非 Json → M3049(载体感知 hint);
    // 净非 Json → 通用 JSON 兼容检查(M3033)。错误路径返回污版(根因已报才毒化收敛,
    // v0.67 先例——下游不再级联)。投影表方法形式(Untrusted[Json] 接收者)见
    // untrustedJsonMethod,双形式同 v0.58 use std 口径。零新 M 码。
    if (f.mod === 'json' && f.fn.name === 'stringify_untrusted' && e.args.length === 1) {
      const t = this.checkExpr(e.args[0], ctx);
      const r = resolveT(t, new Map());
      if (r?.k === 'untrusted') {
        if (resolveT(r.el, new Map())?.k === 'json') return mkUntrusted(T_STR);
        this.untrustedMismatchDiag(t, { k: 'json' }, e.args[0].span, '参数 #1 类型不匹配');
        return mkUntrusted(T_STR);
      }
      if (!this.untrustedMismatchDiag(t, { k: 'json' }, e.args[0].span, '参数 #1 类型不匹配')) {
        this.checkJsonCompatible(t, binds, e.args[0].span);
      }
      return T_STR;
    }
    // v1.0.0-rc.2(ADR-012 清单 6):bin.unpack_* 参数槽载体感知——污 Vec[u8] 合法流入
    // 纯函数提取(端序在函数名中显式,不另造 to_uN 方法族 = ADR-007 清单 6"API 不对称 +
    // 双份漂移"否决理由逐字适用),污路径输出 Result[Untrusted[i64], str](载荷保污,
    // 提取语义同元素读);净路径逐字不变(签名面不动,只加感知)。Err 净 str 以 B1 审计
    // 为前提(interp binUnpack 全部 Err 文本 = 位置/长度信息,无字节内容回显——实现期
    // 复核存档,ADR-012 §4.3)。u64 > i64::MAX 的补码位型回绕净污同轨(同一实现)。
    if (f.mod === 'bin' && f.fn.name.startsWith('unpack_') && e.args.length === 2) {
      const bytesBase = mkVec(INT_TYPES.u8);
      const bt = this.checkExpr(e.args[0], ctx, bytesBase, true);
      const br = resolveT(bt, new Map());
      const ot = this.checkExpr(e.args[1], ctx, INT_TYPES.i64, true);
      if (br?.k === 'untrusted' && unify(br.el, bytesBase, new Map())) {
        if (!this.untrustedMismatchDiag(ot, INT_TYPES.i64, e.args[1].span, '参数 #2 类型不匹配')
          && !unify(ot, INT_TYPES.i64, binds)) {
          this.diags.push(err('M3002', `参数 #2 类型不匹配:期望 i64,实际 ${typeStr(ot, binds)}`, e.args[1].span));
        }
        return mkRes(mkUntrusted(INT_TYPES.i64), T_STR);
      }
      if (!this.untrustedMismatchDiag(bt, bytesBase, e.args[0].span, '参数 #1 类型不匹配')
        && !unify(bt, bytesBase, binds)) {
        this.diags.push(err('M3002', `参数 #1 类型不匹配:期望 Vec[u8],实际 ${typeStr(bt, binds)}`, e.args[0].span));
      }
      if (!this.untrustedMismatchDiag(ot, INT_TYPES.i64, e.args[1].span, '参数 #2 类型不匹配')
        && !unify(ot, INT_TYPES.i64, binds)) {
        this.diags.push(err('M3002', `参数 #2 类型不匹配:期望 i64,实际 ${typeStr(ot, binds)}`, e.args[1].span));
      }
      return f.fn.ret;
    }
    // ADR-036 Wave 2 B3 T1(2026-12-17):std.base64 / std.utf8 载体分派 codec——污 str /
    // 污 Vec[u8] 实参合法流入并返回同源污类型(污进污出;机制先例 = 上方 json.parse
    // 两域接缝 / bin.unpack_* 参数槽载体感知)。净实参 → 净返回(逐字不变);载体错配
    // (如 Untrusted[Json] 进 base64.decode)经 untrustedMismatchDiag 发 M3049。
    // Err 恒净 str(文本不含输入内容,污值不经 Err 洗白)。
    if ((f.mod === 'base64' || f.mod === 'utf8') && e.args.length === 1
      && ((f.mod === 'base64' && (f.fn.name === 'encode' || f.fn.name === 'decode'))
        || (f.mod === 'utf8' && (f.fn.name === 'decode' || f.fn.name === 'encode')))) {
      const strIn = (f.mod === 'base64' && f.fn.name === 'decode')
        || (f.mod === 'utf8' && f.fn.name === 'encode');
      const base = strIn ? T_STR : mkVec(INT_TYPES.u8);
      const baseName = strIn ? 'str' : 'Vec[u8]';
      const t = this.checkExpr(e.args[0], ctx, base, true);
      const r = resolveT(t, new Map());
      if (r?.k === 'untrusted' && unify(r.el, base, new Map())) {
        if (f.mod === 'base64' && f.fn.name === 'encode') return mkUntrusted(T_STR);
        if (f.mod === 'base64' && f.fn.name === 'decode') return mkRes(mkUntrusted(mkVec(INT_TYPES.u8)), T_STR);
        if (f.mod === 'utf8' && f.fn.name === 'decode') return mkRes(mkUntrusted(T_STR), T_STR);
        return mkRes(mkUntrusted(mkVec(INT_TYPES.u8)), T_STR); // utf8.encode
      }
      if (!this.untrustedMismatchDiag(t, base, e.args[0].span, '参数 #1 类型不匹配')
        && !unify(t, base, binds)) {
        this.diags.push(err('M3002', `参数 #1 类型不匹配:期望 ${baseName},实际 ${typeStr(t, binds)}`, e.args[0].span));
      }
      return f.fn.ret;
    }
    // ADR-036 Wave 2 B3 T3(2026-12-17):std.compress 载体分派 codec——污 Vec[u8] 实参
    // 合法流入并返回同源污类型(污进污出;机制同上方 base64/utf8 分支)。净实参 → 净返回;
    // gunzip 的第二参数 max_out 仍走净 i64 槽(载体错配同样经 untrustedMismatchDiag 报 M3049)。
    // Err 恒净 str(固定中文文本,不含输入内容,污值不经 Err 洗白)。
    if (f.mod === 'compress' && ((f.fn.name === 'gzip' && e.args.length === 1)
      || (f.fn.name === 'gunzip' && e.args.length === 2))) {
      const base = mkVec(INT_TYPES.u8);
      const t = this.checkExpr(e.args[0], ctx, base, true);
      const r = resolveT(t, new Map());
      const checkMaxOut = () => {
        const ot = this.checkExpr(e.args[1], ctx, INT_TYPES.i64, true);
        if (!this.untrustedMismatchDiag(ot, INT_TYPES.i64, e.args[1].span, '参数 #2 类型不匹配')
          && !unify(ot, INT_TYPES.i64, binds)) {
          this.diags.push(err('M3002', `参数 #2 类型不匹配:期望 i64,实际 ${typeStr(ot, binds)}`, e.args[1].span));
        }
      };
      if (r?.k === 'untrusted' && unify(r.el, base, new Map())) {
        if (f.fn.name === 'gunzip') checkMaxOut();
        return mkRes(mkUntrusted(base), T_STR);
      }
      if (!this.untrustedMismatchDiag(t, base, e.args[0].span, '参数 #1 类型不匹配')
        && !unify(t, base, binds)) {
        this.diags.push(err('M3002', `参数 #1 类型不匹配:期望 Vec[u8],实际 ${typeStr(t, binds)}`, e.args[0].span));
      }
      if (f.fn.name === 'gunzip') checkMaxOut();
      return f.fn.ret;
    }
    e.args.forEach((a, i) => {
      const p = f.fn.params[i];
      if (typeof p === 'string' && p === 'jsonval') {
        // JSON 兼容性静态检查(stringify 等)
        const t = this.checkExpr(a, ctx);
        argTs.push(t);
        // v0.68(ADR-004 §4.2):stringify 是 Json→str 的唯一整体出口(支点)——顶层
        // Untrusted 实参发专用码 M3049(载体感知 hint 由 untrustedMismatchDiag 统一给),
        // 已发专用码则跳过通用 JSON 兼容检查(避免双报);含污容器维持既有 M3033 口径。
        if (this.untrustedMismatchDiag(t, { k: 'json' }, a.span, `参数 #${i + 1} 类型不匹配`)) return;
        this.checkJsonCompatible(t, binds, a.span);
        return;
      }
      // v0.77(ADR-007 清单 6):出向透传参数位('outstr'/'outbytes')——污值合法流入
      // 的存储/纯计算槽(污实参不 M3049),与 21 sink 槽机制同源(净槽默认 M3049)。
      // 接受载体或其污标签形态;标签载体错配(如 Untrusted[Json] 进 outstr)仍 M3049。
      if (typeof p === 'string' && (p === 'outstr' || p === 'outbytes')) {
        const base = p === 'outstr' ? T_STR : mkVec(INT_TYPES.u8);
        const t = this.checkExpr(a, ctx, base, true);
        argTs.push(t);
        const r = resolveT(t, new Map());
        // 审查 m7:never 豁免与 outdisplay 分支对齐(v0.59 P2 底类型口径——never 兼容一切)。
        if (r?.k === 'never') { argTs.push(t); return; }
        const okCarrier = !!r && r.k === base.k && unify(r, base, new Map());
        const okTainted = r?.k === 'untrusted' && unify(r.el, base, new Map());
        if (!okCarrier && !okTainted) {
          if (!this.untrustedMismatchDiag(t, base, a.span, `参数 #${i + 1} 类型不匹配`)) {
            this.diags.push(err('M3002', `参数 #${i + 1} 类型不匹配:期望 ${typeStr(base)},实际 ${typeStr(t, binds)}`, a.span));
          }
        }
        return;
      }
      const t = this.checkExpr(a, ctx, p ?? undefined);
      argTs.push(t);
      if (p && !this.untrustedMismatchDiag(t, p, a.span, `参数 #${i + 1} 类型不匹配`)
        && !unify(t, p, binds)) {
        this.diags.push(err('M3002', `参数 #${i + 1} 类型不匹配:期望 ${typeStr(p)},实际 ${typeStr(t, binds)}`, a.span));
      }
    });
    // mem 的 Ptr 门禁已由上面的专项检查覆盖(allowPtr=true,避免重复诊断)
    this.checkPtrArgs(e.args, argTs, ctx, `std.${f.mod}.${f.fn.name}`, f.mod === 'mem');
    this.checkSliceArgs(e.args, argTs, `std.${f.mod}.${f.fn.name}`); // v0.87 ADR-009 S2
    return f.fn.ret;
  }

  // ---- 方法调用 ----
  checkMethodCall(fieldCallee, callNode, ctx, expected) {
    const name = fieldCallee.name;
    const args = callNode.args;

    // 用户枚举变体构造:Shape.Circle(r);内置:Option.Some(v) / Result.Ok(v)
    if (fieldCallee.base.nt === 'Ident' && !ctx.scope.lookup(fieldCallee.base.name)) {
      const baseName = fieldCallee.base.name;
      if (baseName === 'Option' || baseName === 'Result') {
        const ctor = this.variantCtorType(baseName, name, fieldCallee.span);
        return this.callCtor(ctor, callNode, ctx);
      }
      const ent = ctx.mod.items.get(baseName);
      if (ent?.kind === 'enum') {
        const v = ent.decl.variants.find(x => x.name === name);
        if (!v) {
          this.diags.push(err('M3024', `枚举 ${ent.decl.name} 没有变体 "${name}"`, fieldCallee.span));
          return null;
        }
        const targs = ent.decl.tparams.map(() => tvar());
        const enumT = { k: 'enum', name: ent.decl.name, def: ent.decl, mod: ctx.mod, targs };
        return this.callCtor(this.userVariantCtor(enumT, v, targs), callNode, ctx);
      }
    }

    const recvT = this.checkExpr(fieldCallee.base, ctx);
    const r = recvT ? resolveT(recvT, new Map()) : null;
    if (!r) return null;


  // 类型级函数:i64.max_value() / f64.nan()
    if (r.k === 'typename' || r.k === 'typeobj') {
      return this.typeLevelCall(r.prim ?? r.name, name, args, ctx, fieldCallee);
    }
    // std 命名空间:std.math.pi()(无需 use)
    if (r.k === 'stdmod') {
      const stdName = r.name === 'std' ? name : r.name;
      if (r.name === 'std') {
        // std.math... 还差一层:此处 name 是模块名,应返回 stdmod
        // 但语法上 std.math 必须出现在调用链,这里直接报错并提示
        this.diags.push(err('M3001', `"std.${name}" 是模块,需要继续调用其函数,例如 std.${name}.函数名(...)`, fieldCallee.span));
        return null;
      }
      const f = this.stdModuleMember(stdName, name, fieldCallee, ctx, expected);
      if (!f) return null;
      return this.checkStdCall(f, callNode, ctx);
    }

    const mutNeeded = MUT_METHODS.has(name);

    // v0.61(ADR-002 §3.2):Untrusted 接收者——白名单方法按载体分派(运行时擦除:
    // 值就是载体值,方法实现按载体走,interp 无需新方法;白名单校验只在 checker)。
    // v0.68(ADR-004 §3.2):载体键控——json 载体走投影表 untrustedJsonMethod(整树保污)。
    // v0.77(ADR-007 清单 3/4):载体键控扩第三载体 Vec[u8](len/is_empty);
    // str 载体走污值代数(UNTRUSTED_STR_ALGEBRA 逐函数裁决表)——先按净值签名做
    // arity/参数检查(strMethod,污实参自然 M3049),再按输出类别包装返回类型:
    // clean 原样(污点在标量/布尔上终结),keep/keepVec/keepOpt/keepBytes 保污。
    // v0.82(ADR-008 清单 5):载体键控扩第四载体 Map[str,str](untrustedMapMethod
    // 投影表,只读 v1.3)。白名单外一律 M3050[untrusted-method-forbidden]。
    if (r.k === 'untrusted') {
      const carrier = resolveT(r.el, new Map());
      if (carrier?.k === 'json') {
        return this.untrustedJsonMethod(r, name, args, ctx, callNode, expected);
      }
      if (carrier?.k === 'map') {
        return this.untrustedMapMethod(r, name, args, ctx, callNode, expected);
      }
      const wl = UNTRUSTED_METHODS[carrier?.k] ?? [];
      if (!wl.includes(name)) {
        const surface = carrier?.k === 'vec'
          ? `Untrusted[Vec[u8]] 只能用 ${wl.join(' / ')}(载体计数/元素读解锁/hex 保污编码;re/crypto 消费面维持净槽,bin.unpack 已载体感知)`
          : carrier?.k === 'int'
            ? 'Untrusted[i64] 的方法面是空白名单(污标量无方法——唯一净出口 = 比较输出 bool;无 to_str 无净化器,防堵 污 i64 → 净 str → sink 串注入,ADR-012 §4.6)'
            : `Untrusted[str] 只能用污值代数面 ${wl.join(' / ')}(逐函数裁决见 UNTRUSTED_STR_ALGEBRA);要产出净 str,先过 std.unstr.sanitize_path 或 std.unstr.sanitize_cli_path`;
        this.diags.push(err('M3050',
          `${typeStr(r)} 没有方法 ".${name}"(白名单外:${surface})`,
          fieldCallee.span, CODE_HINTS.M3050));
        return null;
      }
      if (carrier?.k === 'vec') {
        // Untrusted[Vec[u8]] 接收者:len/is_empty 白名单计数不触元素;get = 元素读解锁
        // (v1.0.0-rc.2 ADR-012 清单 1——Option[Untrusted[i64]],元素读即 i64 拓宽);
        // to_hex = 保污编码(v1.0.0-rc.2 ADR-012 清单 7——Untrusted[str],hex 可逆变,
        // 净输出 = 字节级洗白通道);其余按载体 vec 类型走既有面(to_str 在白名单外已拒)。
        const ret = this.vecMethod(carrier, name, args, ctx, callNode, expected, mutNeeded, fieldCallee);
        if (!ret) return ret;
        if (name === 'get') return mkOpt(mkUntrusted(INT_TYPES.i64));
        if (name === 'to_hex') return mkUntrusted(T_STR);
        return ret;
      }
      // str 载体:污值代数分派
      const kind = UNTRUSTED_STR_ALGEBRA[name];
      const ret = this.strMethod(T_STR, name, args, ctx, callNode, expected, fieldCallee);
      if (!ret || kind === 'clean') return ret;
      switch (kind) {
        case 'keep': return mkUntrusted(T_STR);
        case 'keepVec': return mkVec(mkUntrusted(T_STR));
        case 'keepOpt': return mkOpt(mkUntrusted(T_STR));
        case 'keepBytes': return mkUntrusted(mkVec(INT_TYPES.u8));
        case 'keepResErr': return mkRes(ret.ok, mkUntrusted(ret.err));
        default: return ret;
      }
    }

    // Ptr 方法(v0.54):load/store/offset 需 unsafe 上下文;is_null 块外允许
    if (r.k === 'ptr') return this.ptrMethod(r, name, args, ctx, callNode, expected, fieldCallee);
    // Slice 方法(v0.87 ADR-009 S2):白名单 len/get/at,只读
    if (r.k === 'slice') return this.sliceMethod(r, name, args, ctx, callNode, expected, fieldCallee);
    // Vec 方法
    if (r.k === 'vec') return this.vecMethod(r, name, args, ctx, callNode, expected, mutNeeded, fieldCallee);
    if (r.k === 'map') return this.mapMethod(r, name, args, ctx, callNode, expected, mutNeeded, fieldCallee);
    if (r.k === 'str') return this.strMethod(r, name, args, ctx, callNode, expected, fieldCallee);
    if (r.k === 'opt') return this.optMethod(r, name, args, ctx, callNode, expected);
    if (r.k === 'res') return this.resMethod(r, name, args, ctx, callNode, expected);
    if (r.k === 'json') return this.jsonMethod(r, name, args, ctx, callNode, expected);
    if (r.k === 'int') return this.numMethod(r, name, args, ctx, callNode, expected);
    if (r.k === 'float') return this.numMethod(r, name, args, ctx, callNode, expected);
    if (r.k === 'var') {
      this.diags.push(err('M3003', `无法推断接收者类型,不能调用方法 ".${name}"`, fieldCallee.span, CODE_HINTS.M3003));
      return null;
    }
    if (r.k === 'struct' || r.k === 'enum') {
      // 用户方法(trait impl;泛型 impl 的方法签名按接收者实例类型代换)
      const impls = this.methodImpls.get(r.def);
      const mEntry = impls?.get(name);
      if (mEntry) {
        const mspan = fieldCallee.span;
        const sig0 = mEntry.sig;
        const mtparams = sig0.tparams ?? [];
        let sig = sig0;
        if (mtparams.length) {
          if (!r.targs || r.targs.length !== mtparams.length) {
            this.diags.push(err('M4001', '内部错误:泛型方法代换的类型参数数量不符', mspan));
            return null;
          }
          // 泛型约束强化(v0.15):方法调用点校验接收者实例满足 impl 自身 bound
          // (例如 impl[A: Eq, B: Eq] Eq for Pair[A, B] 的 .eq 被调用时,校验 r.targs[0]/[1] 满足 Eq)
          const info = this.implInfo.get(r.def)?.get(mEntry.traitName);
          if (info) {
            for (const bd of info.bounds) {
              const bi = info.tparams.indexOf(bd.name);
              if (bi >= 0 && r.targs[bi]) this.boundSatisfied(r.targs[bi], bd.trait, ctx, mspan);
            }
          }
          const pmap = new Map(mtparams.map((n, i) => [n, r.targs[i]]));
          sig = {
            ...sig0,
            params: sig0.params.map(p => ({ ...p, type: substTypes(p.type, mtparams, pmap) })),
            ret: substTypes(sig0.ret, mtparams, pmap),
            // v1.9.0(ADR-021):effectParams 非枚举,对象展开不复制——泛型代换副本显式携带
            //(此处副本仅检查期存活,不进序列化;可枚举无碍)
            effectParams: sig0.effectParams,
          };
        }
        if (sig.params[0].mut) this.checkMutReceiver(fieldCallee.base, ctx, name, mspan);
        this.checkEffects(ctx, sig.effects, mspan, null, `.${name}()`);
        this.checkEffectParamContainment(ctx, sig, mspan, name); // v1.9.0(ADR-021 §3)+ v1.11.0(ADR-022):fs/net/exec 三域;泛型代换 sig 经展开保留 effectParams
        if (args.length !== sig.params.length - 1) {
          this.diags.push(err('M3005', `方法 .${name}() 需要 ${sig.params.length - 1} 个参数,得到 ${args.length}`, mspan));
          return sig.ret;
        }
        const mbinds = new Map();
        const argTs = [];
        args.forEach((a, i) => {
          const pt = sig.params[i + 1].type;
          const t = this.checkExpr(a, ctx, pt, true);
          argTs.push(t);
          if (!this.untrustedMismatchDiag(t, pt, a.span, `方法 .${name}() 参数 #${i + 1} 类型不匹配`)
            && !unify(t, pt, mbinds)) {
            this.diags.push(err('M3002', `方法 .${name}() 参数 #${i + 1} 类型不匹配:期望 ${typeStr(pt, mbinds)},实际 ${typeStr(t, mbinds)}`, a.span));
          }
        });
        this.checkPtrArgs(args, argTs, ctx, `方法 ".${name}"`); // v0.54
        this.checkSliceArgs(args, argTs, `方法 ".${name}"`); // v0.87 ADR-009 S2
        return sig.ret;
      }
      // v0.67(切口 3):用户类型在已 impl 的方法集内给 nearest 建议(无 impl → 无表,维持现状)
      // v0.80(fix 扩面):同一 nearest 结果结构化为 fix(替换方法名 token);候选取自
      // 接收者真实 impl 方法集,非全局名字表——内置构造器 Ok/Err/Some/None 不在方法表
      // 中,结构性不可能命中(v0.67 M3001 排除先例的同型保障)。
      const mfU = methodNearFix(name, impls ? [...impls.keys()] : null);
      const dU = err('M3015', `${typeStr(r)} 没有方法 ".${name}"${mfU.suffix}`, fieldCallee.span,
        '用户类型的方法必须通过 trait impl 定义:trait T { fn m(self, ...) -> ...; } impl T for ' + r.name + ' { fn m(self, ...) -> ... { ... } }');
      if (mfU.near) {
        const fx = spanFix(fieldCallee.nameSpan, mfU.near);
        if (fx) dU.fix = fx;
      }
      this.diags.push(dU);
      return null;
    }
    if (r.k === 'param') {
      // 泛型参数:bound 声明的 trait 方法可用(运行时按具体类型分派)
      const traitName = ctx.genericBounds?.get(r.name);
      const methods = traitName ? this.traitMethodsOf(traitName, ctx.mod) : null;
      const spec = methods?.get(name);
      if (spec) {
        if (args.length !== spec.params.length) {
          this.diags.push(err('M3005', `方法 .${name}() 需要 ${spec.params.length} 个参数,得到 ${args.length}`, fieldCallee.span));
          return r;
        }
        const mbinds = new Map();
        args.forEach((a, i) => {
          const want = resolveT(spec.params[i].type, new Map())?.k === 'selftype' ? r : spec.params[i].type;
          const t = this.checkExpr(a, ctx, want, true);
          if (!this.untrustedMismatchDiag(t, want, a.span, `方法 .${name}() 参数 #${i + 1} 类型不匹配`)
            && !unify(t, want, mbinds)) {
            this.diags.push(err('M3002', `方法 .${name}() 参数 #${i + 1} 类型不匹配:期望 ${typeStr(want, mbinds)},实际 ${typeStr(t, mbinds)}`, a.span));
          }
        });
        return resolveT(spec.ret, new Map())?.k === 'selftype' ? r : spec.ret;
      }
      this.diags.push(err('M3018', `泛型参数 ${r.name} 上没有方法 ".${name}"(为类型参数添加 bound,例如 [${r.name}: Eq];traits:Eq / ToStr)`, fieldCallee.span));
      return null;
    }
    // v0.67(切口 3):通用接收者兜底——可达接收者(bool/tuple/range/json/never 等)在专用分发处
    // 已被拦截,兜底可达集无 METHOD_NAMES 对应键(审查 NOTE-2 口径修正),
    // nearest 结构性接线但当前恒为空表 → 消息不变(未来加表自动获得建议)。
    // v0.80(fix 扩面):同款 methodNearFix——表空即无 near,fix 自然缺席(v0.67 现状不变)。
    const mfG = methodNearFix(name, METHOD_NAMES[r.k]);
    const dG = err('M3015', `${typeStr(r)} 没有方法 ".${name}"${mfG.suffix}`, fieldCallee.span);
    if (mfG.near) {
      const fx = spanFix(fieldCallee.nameSpan, mfG.near);
      if (fx) dG.fix = fx;
    }
    this.diags.push(dG);
    return null;
  }

  checkMutReceiver(baseExpr, ctx, methodName, span) {
    // v0.51:契约表达式必须纯——禁止 mut 方法修改参数/状态(M3043)
    if (ctx.contractMode) {
      this.diags.push(err('M3043', `契约表达式必须是纯表达式:不能调用会修改接收者的方法 .${methodName}()`, span,
        '把修改操作移出 requires/ensures/invariant,或改用不修改接收者的查询方法。'));
      return false;
    }
    // 方法修改接收者时,要求接收者来自可变绑定(链式 p.x / v[i] 亦然)
    let cur = baseExpr;
    for (;;) {
      if (cur.nt === 'Ident') {
        const v = ctx.scope.lookup(cur.name);
        if (!v) {
          const entry = ctx.mod.items.get(cur.name);
          if (entry?.kind === 'const') {
            this.diags.push(err('M3004', `.${methodName}() 会修改接收者,"${cur.name}" 是常量,不可修改`, span));
            return false;
          }
          this.cannotFindValue(cur.name, cur.span, ctx);
          return false;
        }
        v.used = true;
        if (!v.mut) {
          this.diags.push(err('M3004', `.${methodName}() 会修改接收者,"${cur.name}" 不是 mut`, span,
            '声明时写 let mut ' + cur.name + ' = ...'));
          return false;
        }
        return true;
      }
      if (cur.nt === 'Field' || cur.nt === 'Index') { cur = cur.base; continue; }
      return true; // 临时值,允许(修改副本无效果)
    }
  }

  arityCheck(name, args, min, max, span) {
    if (args.length < min || args.length > max) {
      this.diags.push(err('M3005', `.${name}() 需要 ${min}${max !== min ? '-' + max : ''} 个参数,得到 ${args.length}`, span));
      return false;
    }
    return true;
  }

  // v0.54:Ptr 值方法(不可索引/算术/比较/打印;offset 保持可写性)
  ptrMethod(r, name, args, ctx, callNode, expected, fieldCallee) {
    const span = fieldCallee.span, binds = new Map();
    // v0.54 审查 B4:需要 unsafe 上下文的三个方法把 unsafe 记入闭包效果集。
    // is_null 是块外也允许的纯判断,不污染闭包效果。
    if (name !== 'is_null' && ctx.effectSink) ctx.effectSink.add('unsafe');
    const aT = (i, exp) => this.checkExpr(args[i], ctx, exp);
    switch (name) {
      case 'load':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        this.requireUnsafeContext(ctx, span, '指针操作 ".load()"');
        return INT_TYPES.u8;
      case 'store': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        this.requireUnsafeContext(ctx, span, '指针操作 ".store()"');
        if (!r.mut) {
          this.diags.push(err('M3002', `${typeStr(r)} 是只读指针,不能 store(需要 Ptr[mut u8])`, span,
            'std.mem.alloc 返回 Ptr[mut u8];只读指针只能 load/is_null/offset/传递。'));
        }
        const t = aT(0, INT_TYPES.u8);
        if (!unify(t, INT_TYPES.u8, binds)) {
          this.diags.push(err('M3002', `store 的值必须是 u8,实际是 ${typeStr(t, binds)}`, args[0].span));
        }
        return T_UNIT;
      }
      case 'offset': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        this.requireUnsafeContext(ctx, span, '指针操作 ".offset()"');
        const t = aT(0, INT_TYPES.i64);
        if (!unify(t, INT_TYPES.i64, binds)) {
          this.diags.push(err('M3002', `offset 的偏移量必须是 i64,实际是 ${typeStr(t, binds)}`, args[0].span));
        }
        return mkPtr(r.el, r.mut); // 保持 mut 性
      }
      case 'is_null':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return T_BOOL; // 块外允许(仅空指针判断)
      default:
        this.diags.push(err('M3015', `${typeStr(r)} 没有方法 ".${name}"(Ptr 方法:load/store/offset/is_null)`, span));
        return null;
    }
  }

  vecMethod(r, name, args, ctx, callNode, expected, mutNeeded, fieldCallee) {
    const T = r.el, binds = new Map();
    const span = fieldCallee.span;
    const aT = (i, exp) => this.checkExpr(args[i], ctx, exp);
    switch (name) {
      case 'len': case 'is_empty':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return name === 'len' ? INT_TYPES.i64 : T_BOOL;
      case 'to_str': {
        // v0.31:仅 Vec[u8] 支持(UTF-8 解码,无效序列 → U+FFFD)
        if (!(T && T.k === 'int' && T.bits === 8 && T.signed === false)) {
          this.diags.push(err('M3015', `Vec[${typeStr(T, binds)}] 没有方法 ".to_str"(只有 Vec[u8] 支持,UTF-8 解码)`, span));
          return null;
        }
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return T_STR;
      }
      case 'to_hex': {
        // v1.0.0-rc.2(ADR-012 清单 7):字节→hex 编码(纯函数,无效果)——仅 Vec[u8]。
        // 输出类型由接收者载体决定(污接收者的包装在污 vec 分派位:Untrusted[str] 保污——
        // hex 是内容保持的双射编码,净输出 = 字节级洗白通道);净接收者 → 净 str。
        if (!(T && T.k === 'int' && T.bits === 8 && T.signed === false)) {
          this.diags.push(err('M3015', `Vec[${typeStr(T, binds)}] 没有方法 ".to_hex"(只有 Vec[u8] 支持)`, span));
          return null;
        }
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return T_STR;
      }
      case 'push': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        if (mutNeeded) this.checkMutReceiver(fieldCallee.base, ctx, name, span);
        const t = aT(0, T);
        if (!this.untrustedMismatchDiag(t, T, args[0].span, 'push 的元素类型不匹配') && !unify(t, T, binds)) this.diags.push(err('M3002', `push 的元素类型是 ${typeStr(T, binds)},实际 ${typeStr(t, binds)}`, args[0].span));
        this.checkPtrPayload(t, args[0].span, ctx, 'Vec 元素'); // v0.54 审查 B3
        this.checkSlicePayload(t, args[0].span, 'Vec 元素'); // v0.87 ADR-009 S2
        return T_UNIT;
      }
      case 'pop':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        if (mutNeeded) this.checkMutReceiver(fieldCallee.base, ctx, name, span);
        return mkOpt(T);
      case 'get': case 'first': case 'last': {
        if (name === 'get') {
          if (!this.arityCheck(name, args, 1, 1, span)) return null;
          const t = aT(0, INT_TYPES.i64);
          if (!unify(t, INT_TYPES.i64, binds)) this.diags.push(err('M3002', `get 的索引必须是 i64`, args[0].span));
        } else if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return mkOpt(T);
      }
      case 'contains': case 'index_of': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        if (!isComparable(T, binds)) this.diags.push(err('M3008', `Vec[${typeStr(T)}] 的元素不支持相等比较(含函数值)`, span));
        const t = aT(0, T);
        if (!unify(t, T, binds)) this.diags.push(err('M3002', `参数类型是 ${typeStr(T, binds)},实际 ${typeStr(t, binds)}`, args[0].span));
        return name === 'contains' ? T_BOOL : mkOpt(INT_TYPES.i64);
      }
      case 'reverse': case 'clear':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        this.checkMutReceiver(fieldCallee.base, ctx, name, span);
        return T_UNIT;
      case 'sort':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        this.checkMutReceiver(fieldCallee.base, ctx, name, span);
        {
          const rr = resolveT(T, new Map());
          if (!(rr?.k === 'int' || rr?.k === 'float' || rr?.k === 'str')) {
            this.diags.push(err('M3008', `.sort() 只支持元素为整数/浮点/str 的 Vec;其他类型用 sort_by(比较函数)`, span));
          }
        }
        return T_UNIT;
      case 'sort_by': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        this.checkMutReceiver(fieldCallee.base, ctx, name, span);
        const t = aT(0, mkFn([T, T], INT_TYPES.i64));
        if (!unify(t, mkFn([T, T], INT_TYPES.i64), binds)) {
          this.diags.push(err('M3002', `sort_by 需要 (T, T) -> i64 比较函数,实际 ${typeStr(t, binds)}`, args[0].span));
        }
        return T_UNIT;
      }
      // v1.26.x(ADR-036 T2 Option C):BinaryHeap 方法族——Vec[T] 上的最大堆原地 mut 方法。
      // 元素限可比较标量(与 .sort() 同口径:int/float/str);其他元素类型报既有 M3008。
      // heap_push/heap_pop/heapify 修改接收者(在 MUT_METHODS);heap_peek 只读非 mut。
      case 'heap_push': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        this.checkMutReceiver(fieldCallee.base, ctx, name, span);
        const rr = resolveT(T, new Map());
        if (!(rr?.k === 'int' || rr?.k === 'float' || rr?.k === 'str')) {
          this.diags.push(err('M3008', `.heap_push() 只支持元素为整数/浮点/str 的 Vec;其他类型不支持`, span));
        }
        const t = aT(0, T);
        if (!this.untrustedMismatchDiag(t, T, args[0].span, 'heap_push 的元素类型不匹配') && !unify(t, T, binds)) {
          this.diags.push(err('M3002', `heap_push 的元素类型是 ${typeStr(T, binds)},实际 ${typeStr(t, binds)}`, args[0].span));
        }
        this.checkPtrPayload(t, args[0].span, ctx, 'Vec 元素'); // v0.54 审查 B3
        this.checkSlicePayload(t, args[0].span, 'Vec 元素'); // v0.87 ADR-009 S2
        return T_UNIT;
      }
      case 'heap_pop': case 'heap_peek': case 'heapify': {
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        if (name !== 'heap_peek') this.checkMutReceiver(fieldCallee.base, ctx, name, span);
        const rr = resolveT(T, new Map());
        if (!(rr?.k === 'int' || rr?.k === 'float' || rr?.k === 'str')) {
          this.diags.push(err('M3008', `.${name}() 只支持元素为整数/浮点/str 的 Vec;其他类型不支持`, span));
        }
        return name === 'heapify' ? T_UNIT : mkOpt(T);
      }
      // v1.26.x(ADR-036 T2 Option C):BitSet on Vec[u8]——小端位序(bit i → 字节 i/8 的 1<<(i%8))。
      // 只允许 Vec[u8](其他元素类型报既有 M3008);bit_set/bit_clear 原地 mut;越界运行时 M4003。
      case 'bit_set': case 'bit_clear': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        this.checkMutReceiver(fieldCallee.base, ctx, name, span);
        const rr = resolveT(T, new Map());
        if (!(rr?.k === 'int' && rr?.bits === 8 && rr?.signed === false)) {
          this.diags.push(err('M3008', `.${name}() 只支持 Vec[u8](元素必须为 u8);其他元素类型不支持`, span));
        }
        const t = aT(0, INT_TYPES.i64);
        if (!unify(t, INT_TYPES.i64, binds)) this.diags.push(err('M3002', `${name} 的索引必须是 i64`, args[0].span));
        return T_UNIT;
      }
      case 'bit_test': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        const rr = resolveT(T, new Map());
        if (!(rr?.k === 'int' && rr?.bits === 8 && rr?.signed === false)) {
          this.diags.push(err('M3008', `.bit_test() 只支持 Vec[u8](元素必须为 u8);其他元素类型不支持`, span));
        }
        const t = aT(0, INT_TYPES.i64);
        if (!unify(t, INT_TYPES.i64, binds)) this.diags.push(err('M3002', `bit_test 的索引必须是 i64`, args[0].span));
        return T_BOOL;
      }
      case 'bit_count': {
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        const rr = resolveT(T, new Map());
        if (!(rr?.k === 'int' && rr?.bits === 8 && rr?.signed === false)) {
          this.diags.push(err('M3008', `.bit_count() 只支持 Vec[u8](元素必须为 u8);其他元素类型不支持`, span));
        }
        return INT_TYPES.i64;
      }
      case 'map': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        const U = tvar();
        const ft = aT(0, mkFn([T], U));
        if (!unify(ft, mkFn([T], U), binds)) {
          this.diags.push(err('M3002', `map 需要 (T) -> U 函数,实际 ${typeStr(ft, binds)}`, args[0].span));
          return null;
        }
        return mkVec(resolveT(U, binds) ?? U);
      }
      case 'filter': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        const ft = aT(0, mkFn([T], T_BOOL));
        if (!unify(ft, mkFn([T], T_BOOL), binds)) {
          this.diags.push(err('M3002', `filter 需要 (T) -> bool 函数,实际 ${typeStr(ft, binds)}`, args[0].span));
        }
        return mkVec(T);
      }
      case 'fold': {
        if (!this.arityCheck(name, args, 2, 2, span)) return null;
        const U = tvar();
        const initT = aT(0);
        unify(initT, U, binds); // 先绑定累计类型
        const U2 = resolveT(U, binds) ?? U; // 快照成具体类型,供闭包体检查使用
        const ft = aT(1, mkFn([U2, T], U2));
        if (!unify(ft, mkFn([U2, T], U2), binds)) {
          this.diags.push(err('M3002', `fold 需要 (U, T) -> U 累计函数,实际 ${typeStr(ft, binds)}`, args[1].span));
          return null;
        }
        return U2;
      }
      case 'join': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        {
          const rr = resolveT(T, new Map());
          if (rr?.k !== 'str') this.diags.push(err('M3008', `.join() 只支持 Vec[str];其他类型先 map((x) => str(x))`, span));
        }
        const t = aT(0, T_STR);
        if (!unify(t, T_STR, binds)) this.diags.push(err('M3002', `join 的分隔符必须是 str`, args[0].span));
        return T_STR;
      }
      case 'slice': {
        if (!this.arityCheck(name, args, 2, 2, span)) return null;
        args.forEach((a, i) => { const t = aT(i, INT_TYPES.i64); if (!unify(t, INT_TYPES.i64, binds)) this.diags.push(err('M3002', `slice 的参数必须是 i64`, a.span)); });
        return mkVec(T);
      }
      case 'insert': {
        if (!this.arityCheck(name, args, 2, 2, span)) return null;
        this.checkMutReceiver(fieldCallee.base, ctx, name, span);
        const t0 = aT(0, INT_TYPES.i64);
        if (!unify(t0, INT_TYPES.i64, binds)) this.diags.push(err('M3002', `insert 的索引必须是 i64`, args[0].span));
        const t1 = aT(1, T);
        if (!this.untrustedMismatchDiag(t1, T, args[1].span, 'insert 的元素类型不匹配') && !unify(t1, T, binds)) this.diags.push(err('M3002', `insert 的元素类型是 ${typeStr(T, binds)},实际 ${typeStr(t1, binds)}`, args[1].span));
        this.checkPtrPayload(t1, args[1].span, ctx, 'Vec 元素'); // v0.54 审查 B3
        this.checkSlicePayload(t1, args[1].span, 'Vec 元素'); // v0.87 ADR-009 S2
        return T_UNIT;
      }
      case 'remove': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        this.checkMutReceiver(fieldCallee.base, ctx, name, span);
        const t = aT(0, INT_TYPES.i64);
        if (!unify(t, INT_TYPES.i64, binds)) this.diags.push(err('M3002', `remove 的索引必须是 i64`, args[0].span));
        return T;
      }
      case 'extend': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        this.checkMutReceiver(fieldCallee.base, ctx, name, span);
        const t = aT(0, mkVec(T));
        if (!this.untrustedMismatchDiag(t, mkVec(T), args[0].span, 'extend 的参数类型不匹配') && !unify(t, mkVec(T), binds)) this.diags.push(err('M3002', `extend 的参数类型是 ${typeStr(mkVec(T), binds)},实际 ${typeStr(t, binds)}`, args[0].span));
        this.checkPtrPayload(t, args[0].span, ctx, 'Vec 元素'); // v0.54 审查 B3
        this.checkSlicePayload(t, args[0].span, 'Vec 元素'); // v0.87 ADR-009 S2
        return T_UNIT;
      }
      case 'clone':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return mkVec(T);
      // v1.26.x(ADR-036 T5):急切 iterator 适配器——非 mut,返回新 Vec;不是惰性流。
      // take/skip 参数为 i64,边界在运行时钳制(n≤0/n≥len 不 panic,不越界索引)。
      case 'take': case 'skip': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        const t = aT(0, INT_TYPES.i64);
        if (!unify(t, INT_TYPES.i64, binds)) this.diags.push(err('M3002', `${name} 的参数必须是 i64`, args[0].span));
        return mkVec(T);
      }
      // enumerate:0 基索引与元素组成元组(元素类型无限制,与接收者一致)。
      case 'enumerate': {
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return mkVec(mkTuple([INT_TYPES.i64, T]));
      }
      // zip:另一实参必须是 Vec[U],U 由实参推断;长度 min 在运行时取。
      case 'zip': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        const U = tvar();
        // 先独立推断实参类型(不把未绑定的 U 作为期望类型下推——否则 Vec 字面量会
        // 回显未解 tvar,导致后续解构得到 "?"),再由 unify 绑定 U。
        // 注意:这里不调用 untrustedMismatchDiag——U 此时尚未绑定,期望类型 Vec[U]
        // 不含 Untrusted,会把合法的 Vec[Untrusted[...]] 实参误判为净槽违规(U 也
        // 不会绑定);zip 只是配对元素、不消费到净槽,元素污点由结果类型承载。
        const t = aT(0);
        if (!unify(t, mkVec(U), binds)) {
          this.diags.push(err('M3002', `zip 的参数必须是 Vec,实际 ${typeStr(t, binds)}`, args[0].span));
          return null;
        }
        return mkVec(mkTuple([T, resolveT(U, binds) ?? U]));
      }
      case 'min': case 'max': {
        // 要求元素实现 Compare trait
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        this.boundSatisfied(T, 'Compare', ctx, span);
        return mkOpt(T);
      }
      case 'view':
        // v0.87(ADR-009 S2):Slice 只读视图的唯一构造入口——接收者规则(ADR-009 §2.2
        // 硬约束 1)在此强制:非 mut Vec[u8] 绑定名;运行时界检查在 interp vecMethodImpl。
        return this.vecViewMethod(r, fieldCallee, args, ctx, span);
      default:
        // v0.67(切口 3):全表之外给 nearest 建议(如 setx → set)。v0.80(fix 扩面):
        // 同一 nearest 结果结构化为 fix(替换方法名 token;消息与 fix 单一来源)。
        {
          const mfV = methodNearFix(name, METHOD_NAMES.vec);
          const dV = err('M3015', `Vec[${typeStr(T)}] 没有方法 ".${name}"(有:${METHOD_NAMES.vec.join(', ')})${mfV.suffix}`, span);
          if (mfV.near) {
            const fx = spanFix(fieldCallee.nameSpan, mfV.near);
            if (fx) dV.fix = fx;
          }
          this.diags.push(dV);
        }
        return null;
    }
  }

  // v0.87(ADR-009 S2):view() 接收者规则——唯一 Slice 构造入口(ADR-009 §2.2 硬约束 1)。
  // 接收者必须是**绑定名**(Ident):表达式/字段/下标接收者、mut 绑定、非 u8 Vec 一律
  // M3051(构造规则违反与逃逸同码,消息区分主语)。非 Vec 接收者不进本分派(vec 接收者
  // 才路由到 vecMethod),由既有 M3015"方法不存在"口径处理。
  // 允许面:let 绑定 / fn 形参(非 mut)——值语义下两者的存储在作用域内不可变(非 mut
  // 绑定无元素写/重赋值面,checkPlace M3004 既有口径),视图无别名写面;模块常量(Vec[u8]
  // const)同为不可变存储,一并放行。
  vecViewMethod(r, fieldCallee, args, ctx, span) {
    const base = fieldCallee.base;
    if (base.nt !== 'Ident') {
      this.diags.push(err('M3051',
        'Slice 视图构造被拒绝:.view() 的接收者必须是 Vec[u8] 绑定名(不接受表达式/字段/下标接收者)',
        span, CODE_HINTS.M3051));
      return null;
    }
    const name = base.name;
    const bindsRec = ctx.scope ? ctx.scope.lookupValue(name) : null;
    if (bindsRec?.kind === 'var') {
      if (bindsRec.v.mut) {
        this.diags.push(err('M3051',
          `Slice 视图构造被拒绝:"${name}" 是 mut 绑定——view 只接受非 mut 的 Vec[u8] 绑定(视图存活期内源存储必须不可变,ADR-009 §2.2 硬约束 1)`,
          span, CODE_HINTS.M3051));
        return null;
      }
    } else {
      // 非作用域绑定的 Ident:模块常量(不可变存储,放行)或本地函数/其他(拒绝)。
      const centry = ctx.mod.items.get(name);
      if (centry?.kind !== 'const') {
        this.diags.push(err('M3051',
          `Slice 视图构造被拒绝:"${name}" 不是可创建视图的 Vec[u8] 绑定(只接受非 mut 局部绑定/形参/常量)`,
          span, CODE_HINTS.M3051));
        return null;
      }
    }
    // 元素类型:只支持 Vec[u8](r.k === 'vec' 由分派保证)
    const el = r.el ? resolveT(r.el, new Map()) : null;
    if (!(el?.k === 'int' && el.bits === 8 && el.signed === false)) {
      this.diags.push(err('M3051',
        `Slice 视图构造被拒绝:view 只支持 Vec[u8] 接收者(得到 Vec[${typeStr(r.el, new Map())}];Slice[str]/泛型 Slice 登记另裁,ADR-009 §2.2)`,
        span, CODE_HINTS.M3051));
      return null;
    }
    if (!this.arityCheck('view', args, 2, 2, span)) return null;
    const binds = new Map();
    args.forEach((a, i) => {
      const t = this.checkExpr(a, ctx, INT_TYPES.i64);
      if (!unify(t, INT_TYPES.i64, binds)) this.diags.push(err('M3002', `view 的第 ${i + 1} 个参数必须是 i64`, a.span));
    });
    return mkSlice(INT_TYPES.u8);
  }

  // v0.87(ADR-009 S2):Slice 方法面白名单(ADR-009 §2.2 硬约束 3)——len/get/at,只读。
  // 白名单外 M3015(既有"方法不存在"口径,带 nearest);无 mut 方法。
  sliceMethod(r, name, args, ctx, callNode, expected, fieldCallee) {
    const span = fieldCallee.span;
    switch (name) {
      case 'len':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return INT_TYPES.i64;
      case 'get': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        const binds = new Map();
        const t = this.checkExpr(args[0], ctx, INT_TYPES.i64);
        if (!unify(t, INT_TYPES.i64, binds)) this.diags.push(err('M3002', `get 的索引必须是 i64`, args[0].span));
        return mkOpt(INT_TYPES.u8);
      }
      case 'at': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        const binds = new Map();
        const t = this.checkExpr(args[0], ctx, INT_TYPES.i64);
        if (!unify(t, INT_TYPES.i64, binds)) this.diags.push(err('M3002', `at 的索引必须是 i64`, args[0].span));
        return INT_TYPES.u8;
      }
      default: {
        const mfS = methodNearFix(name, ['len', 'get', 'at']);
        const dS = err('M3015',
          `Slice[u8] 没有方法 ".${name}"(视图方法面只有 len / get / at;无 mut 方法,只读)${mfS.suffix}`,
          span, 'Slice 是块内线性只读视图(ADR-009 §2.2):用 len/get/at 就地消费;返回 Vec 用既有 .slice(start, len)(拷贝语义)。');
        if (mfS.near) {
          const fx = spanFix(fieldCallee.nameSpan, mfS.near);
          if (fx) dS.fix = fx;
        }
        this.diags.push(dS);
        return null;
      }
    }
  }

  mapMethod(r, name, args, ctx, callNode, expected, mutNeeded, fieldCallee) {
    const { kt: K, vt: V } = r, binds = new Map();
    const span = fieldCallee.span;
    const aT = (i, exp) => this.checkExpr(args[i], ctx, exp);
    switch (name) {
      case 'len': case 'is_empty':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return name === 'len' ? INT_TYPES.i64 : T_BOOL;
      case 'get':
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        { const t = aT(0, K); if (!this.untrustedMismatchDiag(t, K, args[0].span, 'map 键类型不匹配') && !unify(t, K, binds)) this.diags.push(err('M3002', `map 键类型是 ${typeStr(K, binds)},实际 ${typeStr(t, binds)}`, args[0].span)); }
        return mkOpt(V);
      case 'set': {
        if (!this.arityCheck(name, args, 2, 2, span)) return null;
        this.checkMutReceiver(fieldCallee.base, ctx, name, span);
        const t0 = aT(0, K); if (!this.untrustedMismatchDiag(t0, K, args[0].span, 'map 键类型不匹配') && !unify(t0, K, binds)) this.diags.push(err('M3002', `map 键类型是 ${typeStr(K, binds)},实际 ${typeStr(t0, binds)}`, args[0].span));
        const t1 = aT(1, V); if (!this.untrustedMismatchDiag(t1, V, args[1].span, 'map 值类型不匹配') && !unify(t1, V, binds)) this.diags.push(err('M3002', `map 值类型是 ${typeStr(V, binds)},实际 ${typeStr(t1, binds)}`, args[1].span));
        this.checkSlicePayload(t1, args[1].span, 'Map 值'); // v0.87 ADR-009 S2
        this.checkPtrPayload(t0, args[0].span, ctx, 'Map 键'); // v0.54 审查 B3
        this.checkPtrPayload(t1, args[1].span, ctx, 'Map 值');
        return T_UNIT;
      }
      case 'has':
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        { const t = aT(0, K); if (!this.untrustedMismatchDiag(t, K, args[0].span, 'map 键类型不匹配') && !unify(t, K, binds)) this.diags.push(err('M3002', `map 键类型是 ${typeStr(K, binds)}`, args[0].span)); }
        return T_BOOL;
      case 'delete':
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        this.checkMutReceiver(fieldCallee.base, ctx, name, span);
        { const t = aT(0, K); if (!this.untrustedMismatchDiag(t, K, args[0].span, 'map 键类型不匹配') && !unify(t, K, binds)) this.diags.push(err('M3002', `map 键类型是 ${typeStr(K, binds)}`, args[0].span)); }
        return T_BOOL;
      case 'keys':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return mkVec(K);
      case 'values':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return mkVec(V);
      case 'items':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return mkVec(mkTuple([K, V]));
      case 'clear':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        this.checkMutReceiver(fieldCallee.base, ctx, name, span);
        return T_UNIT;
      case 'clone':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return mkMap(K, V);
      default:
        // v0.67(切口 3):全表之外给 nearest 建议。v0.80(fix 扩面):同一 nearest
        // 结果结构化为 fix(替换方法名 token;消息与 fix 单一来源)。
        {
          const mfM = methodNearFix(name, METHOD_NAMES.map);
          const dM = err('M3015', `Map[${typeStr(K)}, ${typeStr(V)}] 没有方法 ".${name}"(有:${METHOD_NAMES.map.join(', ')})${mfM.suffix}`, span);
          if (mfM.near) {
            const fx = spanFix(fieldCallee.nameSpan, mfM.near);
            if (fx) dM.fix = fx;
          }
          this.diags.push(dM);
        }
        return null;
    }
  }

  strMethod(r, name, args, ctx, callNode, expected, fieldCallee) {
    const span = fieldCallee.span, binds = new Map();
    const aT = (i, exp) => this.checkExpr(args[i], ctx, exp);
    const strArg = (i, what) => {
      const t = aT(i, T_STR);
      if (!this.untrustedMismatchDiag(t, T_STR, args[i].span, `${what} 的参数必须是 str`) && !unify(t, T_STR, binds)) this.diags.push(err('M3002', `${what} 的参数必须是 str,实际 ${typeStr(t, binds)}`, args[i].span));
    };
    const i64Arg = (i, what) => {
      const t = aT(i, INT_TYPES.i64);
      if (!unify(t, INT_TYPES.i64, binds)) this.diags.push(err('M3002', `${what} 的参数必须是 i64,实际 ${typeStr(t, binds)}`, args[i].span));
    };
    switch (name) {
      case 'char_len': case 'byte_len':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return INT_TYPES.i64;
      case 'chars': if (!this.arityCheck(name, args, 0, 0, span)) return null; return mkVec(T_STR);
      case 'bytes': if (!this.arityCheck(name, args, 0, 0, span)) return null; return mkVec(INT_TYPES.u8);
      case 'split': if (!this.arityCheck(name, args, 1, 1, span)) return null; strArg(0, '.split()'); return mkVec(T_STR);
      case 'trim': case 'trim_start': case 'trim_end': case 'to_upper': case 'to_lower':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return T_STR;
      case 'starts_with': case 'ends_with': case 'contains':
        if (!this.arityCheck(name, args, 1, 1, span)) return null; strArg(0, `.${name}()`); return T_BOOL;
      case 'replace':
        if (!this.arityCheck(name, args, 2, 2, span)) return null; strArg(0, '.replace()'); strArg(1, '.replace()'); return T_STR;
      case 'repeat':
        if (!this.arityCheck(name, args, 1, 1, span)) return null; i64Arg(0, '.repeat()'); return T_STR;
      case 'get':
        if (!this.arityCheck(name, args, 1, 1, span)) return null; i64Arg(0, '.get()'); return mkOpt(T_STR);
      case 'slice_chars':
        if (!this.arityCheck(name, args, 2, 2, span)) return null; i64Arg(0, '.slice_chars()'); i64Arg(1, '.slice_chars()'); return T_STR;
      case 'parse_i64': if (!this.arityCheck(name, args, 0, 0, span)) return null; return mkRes(INT_TYPES.i64, T_STR);
      case 'parse_f64': if (!this.arityCheck(name, args, 0, 0, span)) return null; return mkRes(tfloat(64), T_STR);
      case 'is_empty': if (!this.arityCheck(name, args, 0, 0, span)) return null; return T_BOOL;
      case 'is_alpha': case 'is_digit': case 'is_space': case 'is_upper': case 'is_lower':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return T_BOOL;
      case 'pad_left': case 'pad_right':
        if (!this.arityCheck(name, args, 1, 1, span)) return null; i64Arg(0, '.' + name + '()'); return T_STR;
      case 'to_bytes':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return mkVec(INT_TYPES.u8);
      default:
        // v0.67(切口 3):全表之外给 nearest 建议。v0.80(fix 扩面):同一 nearest
        // 结果结构化为 fix(替换方法名 token;消息与 fix 单一来源)。
        {
          const mfS = methodNearFix(name, METHOD_NAMES.str);
          const dS = err('M3015', `str 没有方法 ".${name}"(有:${METHOD_NAMES.str.join(', ')})${mfS.suffix}`, span);
          if (mfS.near) {
            const fx = spanFix(fieldCallee.nameSpan, mfS.near);
            if (fx) dS.fix = fx;
          }
          this.diags.push(dS);
        }
        return null;
    }
  }

  optMethod(r, name, args, ctx, callNode, expected) {
    const T = r.el, span = callNode.span, binds = new Map();
    switch (name) {
      case 'unwrap': case 'expect': {
        if (!this.arityCheck(name, args, name === 'expect' ? 1 : 0, name === 'expect' ? 1 : 0, span)) return null;
        if (name === 'expect') { const t = this.checkExpr(args[0], ctx, T_STR); if (!unify(t, T_STR, binds)) this.diags.push(err('M3002', 'expect 的参数必须是 str', args[0].span)); }
        return T;
      }
      case 'unwrap_or': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        const t = this.checkExpr(args[0], ctx, T);
        if (!this.untrustedMismatchDiag(t, T, args[0].span, 'unwrap_or 的默认值类型不匹配') && !unify(t, T, binds)) this.diags.push(err('M3002', `unwrap_or 的默认值类型是 ${typeStr(T, binds)},实际 ${typeStr(t, binds)}`, args[0].span));
        return T;
      }
      case 'is_some': case 'is_none':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return T_BOOL;
      default:
        this.diags.push(err('M3015', `Option[${typeStr(T)}] 没有方法 ".${name}"`, span));
        return null;
    }
  }

  resMethod(r, name, args, ctx, callNode, expected) {
    const T = r.ok, E = r.err, span = callNode.span, binds = new Map();
    switch (name) {
      case 'unwrap': case 'expect': {
        if (!this.arityCheck(name, args, name === 'expect' ? 1 : 0, name === 'expect' ? 1 : 0, span)) return null;
        if (name === 'expect') { const t = this.checkExpr(args[0], ctx, T_STR); if (!unify(t, T_STR, binds)) this.diags.push(err('M3002', 'expect 的参数必须是 str', args[0].span)); }
        return T;
      }
      case 'unwrap_err':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return E;
      case 'unwrap_or':
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        { const t = this.checkExpr(args[0], ctx, T); if (!this.untrustedMismatchDiag(t, T, args[0].span, 'unwrap_or 的默认值类型不匹配') && !unify(t, T, binds)) this.diags.push(err('M3002', `unwrap_or 的默认值类型不匹配`, args[0].span)); }
        return T;
      case 'is_ok': case 'is_err':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return T_BOOL;
      default:
        this.diags.push(err('M3015', `Result[${typeStr(T)}, ${typeStr(E)}] 没有方法 ".${name}"`, span));
        return null;
    }
  }

  numMethod(r, name, args, ctx, callNode, expected) {
    const span = callNode.span, binds = new Map();
    const toTargets = { to_i8: INT_TYPES.i8, to_i16: INT_TYPES.i16, to_i32: INT_TYPES.i32, to_i64: INT_TYPES.i64, to_u8: INT_TYPES.u8, to_u16: INT_TYPES.u16, to_u32: INT_TYPES.u32, to_u64: INT_TYPES.u64 };
    if (name.startsWith('to_') && toTargets[name]) {
      if (!this.arityCheck(name, args, 0, 0, span)) return null;
      return mkOpt(toTargets[name]);
    }
    switch (name) {
      case 'abs':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        if (r.k === 'float') return r;
        if (!r.signed) {
          this.diags.push(err('M3008', '无符号整数没有 .abs()', span));
          return null;
        }
        return r;
      case 'to_f32': if (!this.arityCheck(name, args, 0, 0, span)) return null; return tfloat(32);
      case 'to_f64': if (!this.arityCheck(name, args, 0, 0, span)) return null; return tfloat(64);
      case 'to_fixed': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        const t = this.checkExpr(args[0], ctx, INT_TYPES.i64);
        if (!unify(t, INT_TYPES.i64, binds)) this.diags.push(err('M3002', 'to_fixed 的参数必须是 i64(小数位数)', args[0].span));
        return T_STR;
      }
      case 'is_nan': case 'is_infinite':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return T_BOOL;
      default:
        this.diags.push(err('M3015', `${typeStr(r)} 没有方法 ".${name}"`, span));
        return null;
    }
  }

  // 类型级函数:i64.max_value() / u8.min_value() / f64.infinity() ...
  // Json 方法(动态值访问器)
  jsonMethod(r, name, args, ctx, callNode, expected) {
    const span = callNode.span, binds = new Map();
    switch (name) {
      case 'is_null': case 'is_bool': case 'is_num': case 'is_str': case 'is_arr': case 'is_obj':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return T_BOOL;
      case 'as_bool': case 'as_num': case 'as_str': case 'as_arr': case 'as_obj': {
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        const inner = { as_bool: T_BOOL, as_num: tfloat(64), as_str: T_STR, as_arr: mkVec({ k: 'json' }), as_obj: mkMap(T_STR, { k: 'json' }) }[name];
        return mkOpt(inner);
      }
      case 'get': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        const t = this.checkExpr(args[0], ctx, T_STR);
        if (!unify(t, T_STR, binds)) this.diags.push(err('M3002', 'get 的键必须是 str', args[0].span));
        return mkOpt({ k: 'json' });
      }
      case 'at': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        const t = this.checkExpr(args[0], ctx, INT_TYPES.i64);
        if (!unify(t, INT_TYPES.i64, binds)) this.diags.push(err('M3002', 'at 的下标必须是 i64', args[0].span));
        return mkOpt({ k: 'json' });
      }
      case 'eq': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        const t = this.checkExpr(args[0], ctx, { k: 'json' });
        if (!unify(t, { k: 'json' }, binds)) this.diags.push(err('M3002', 'eq 的参数必须是 Json', args[0].span));
        return T_BOOL;
      }
      default:
        this.diags.push(err('M3015', 'Json 没有方法 ".' + name + '"(有:is_null is_bool is_num is_str is_arr is_obj as_bool as_num as_str as_arr as_obj get at eq)', span));
        return null;
    }
  }

  // v0.68(ADR-004 §3.2):Untrusted[Json] 接收者的方法投影表——污进污出、载体随投影
  // 收窄(整树递归标注,清单 2/8/9)。运行时擦除:方法实现零新增,interp 按 Json 载体走
  // 既有 json 运行面;本方法只管 checker 类型面。表外方法 → M3050(消息列投影表 +
  // nearest 近名建议,沿 M3015 口径)。签名与净值 jsonMethod 同形,仅返回类型按投影表替换。
  untrustedJsonMethod(r, name, args, ctx, callNode, expected) {
    const span = callNode.span, binds = new Map();
    const UJ = mkUntrusted({ k: 'json' });
    switch (name) {
      // 谓词:净值(污点在布尔上终结,清单 9)
      case 'is_null': case 'is_bool': case 'is_num': case 'is_str': case 'is_arr': case 'is_obj':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return T_BOOL;
      // 数值/布尔投影:净值;as_str:载体收窄为 Untrusted[str](清单 8,接 v1 str 全套面)
      case 'as_bool': case 'as_num': case 'as_str': {
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        const inner = { as_bool: T_BOOL, as_num: tfloat(64), as_str: mkUntrusted(T_STR) }[name];
        return mkOpt(inner);
      }
      // 容器投影:载荷保污(泛型精确传播,免费)
      case 'as_arr':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return mkOpt(mkVec(UJ));
      case 'as_obj':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return mkOpt(mkMap(T_STR, UJ));
      // v1.5(ADR-016 §2.2):污进污出序列化——Untrusted[Json] 接收者 .stringify_untrusted()
      // → Untrusted[str](编码保污,接收者已污 → 产出恒污;消费面 out-only:print 出向
      // 透传/write_file/http body,类型层不可回流计算面)。模块形式 json.stringify_untrusted(x)
      // 走 checkStdCall 特例(净 Json → 净 str 分派在彼处)。运行时擦除:interp 按 Json
      // 载体走 jsonMethodImpl,污接收者的 str 结果打标由其包装器统一承担(零新增机制)。
      case 'stringify_untrusted':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return mkUntrusted(T_STR);
      // 子树访问:整树污(递归);键/下标参数与净值签名同形
      case 'get': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        const t = this.checkExpr(args[0], ctx, T_STR);
        if (!unify(t, T_STR, binds)) this.diags.push(err('M3002', 'get 的键必须是 str', args[0].span));
        return mkOpt(UJ);
      }
      case 'at': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        const t = this.checkExpr(args[0], ctx, INT_TYPES.i64);
        if (!unify(t, INT_TYPES.i64, binds)) this.diags.push(err('M3002', 'at 的下标必须是 i64', args[0].span));
        return mkOpt(UJ);
      }
      // 相等:净值(污点在布尔上终结);实参净或污均可(Json 或 Untrusted[Json]——否则
      // 两个污子树无法比较,清单 9),其余实参类型错维持 M3002 口径
      case 'eq': {
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        const t = this.checkExpr(args[0], ctx, { k: 'json' });
        const ar = resolveT(t, new Map());
        const jsonish = ar?.k === 'json' || (ar?.k === 'untrusted' && resolveT(ar.el, new Map())?.k === 'json');
        if (!jsonish) this.diags.push(err('M3002', 'eq 的参数必须是 Json', args[0].span));
        return T_BOOL;
      }
      default: {
        const table = UNTRUSTED_METHODS.json;
        this.diags.push(err('M3050',
          `${typeStr(r)} 没有方法 ".${name}"(表外:Untrusted[Json] 只能用投影表 ${table.join(' / ')};取字段用 .get()/.as_str() 后经 std.unstr 净化)${methodNearSuffix(name, table)}`,
          span, CODE_HINTS.M3050));
        return null;
      }
    }
  }

  // v0.82(ADR-008 清单 5):Untrusted[Map[str,str]] 接收者的方法投影表(第四载体,响应头)
  // ——键值同污(§2.2:头名同为对端控制,.keys() 洗白通道不留)、只读 v1.3(§2.3:污容器
  // 源自外部快照,set/delete/clear 会引入"污容器可变"的别名/时序语义,一律 M3050 表外)。
  // 运行时擦除:方法实现零新增,interp 按既有 map 运行面走;本方法只管 checker 类型面。
  // 签名与净值 mapMethod 同形,仅返回类型按投影表替换(键实参是净槽:污键 → M3049)。
  // ADR 文案的 contains_key 在语言内的名字是 .has()(净值 Map 面同名,口径见 UNTRUSTED_METHODS.map)。
  untrustedMapMethod(r, name, args, ctx, callNode, expected) {
    const span = callNode.span, binds = new Map();
    const US = mkUntrusted(T_STR);
    const keyArg = (what) => {
      const t = this.checkExpr(args[0], ctx, T_STR);
      if (!this.untrustedMismatchDiag(t, T_STR, args[0].span, `${what} 的键必须是 str`) && !unify(t, T_STR, binds)) {
        this.diags.push(err('M3002', `${what} 的键必须是 str,实际 ${typeStr(t, binds)}`, args[0].span));
      }
    };
    switch (name) {
      // 计数/谓词:净值(污点在计数/布尔上终结,v0.61 先例)
      case 'len': case 'is_empty':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return name === 'len' ? INT_TYPES.i64 : T_BOOL;
      // 值投影:污进污出——get 按净键查,载荷保污 Option[Untrusted[str]](载体收窄)
      case 'get':
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        keyArg('.get()');
        return mkOpt(US);
      // 成员谓词:净键查询,结果 bool(键名是否在表 = 对端控制的事实,污点在布尔上终结)
      case 'has':
        if (!this.arityCheck(name, args, 1, 1, span)) return null;
        keyArg('.has()');
        return T_BOOL;
      // 键/值序列:全污(Vec[Untrusted[str]]——键名攻击者可控,这正是第四载体的存在理由)
      case 'keys': case 'values':
        if (!this.arityCheck(name, args, 0, 0, span)) return null;
        return mkVec(US);
      default: {
        const table = UNTRUSTED_METHODS.map;
        this.diags.push(err('M3050',
          `${typeStr(r)} 没有方法 ".${name}"(表外:Untrusted[Map] 是外部快照,v1.3 只读——只能用投影表 ${table.join(' / ')};mut 面 set/delete/clear 拒绝)${methodNearSuffix(name, table)}`,
          span, CODE_HINTS.M3050));
        return null;
      }
    }
  }

  typeLevelCall(primName, name, args, ctx, fieldCallee) {
    const span = fieldCallee.span;
    if (!this.arityCheck(name, args, 0, 0, span)) return null;
    const t = PRIM_TYPES[primName];
    if (t.k === 'int') {
      if (name === 'max_value' || name === 'min_value') return t;
    } else if (t.k === 'float') {
      if (['infinity', 'neg_infinity', 'nan'].includes(name)) return t;
    }
    this.diags.push(err('M3015', `${primName} 没有类型级函数 ".${name}"(int: max_value/min_value;float: infinity/neg_infinity/nan)`, span));
    return null;
  }

  // ---- 复合节点 ----
  checkBinary(e, ctx, expected) {
    const op = e.op;
    // v0.39 修复:操作数是值位置(此前缺 valuePos → if 表达式操作数被当作语句形式返回 unit)
    const lt = this.checkExpr(e.l, ctx, undefined, true);
    const rt = this.checkExpr(e.r, ctx, ['==', '!=', '<', '<=', '>', '>='].includes(op) ? lt ?? undefined : undefined, true);
    return this.checkBinaryOp(op, lt, rt, e.span, new Map(), e.l, e.r);
  }

  checkBinaryOp(op, lt, rt, span, binds, lNode = null, rNode = null) {
    const l = resolveT(lt, binds), r = resolveT(rt, binds);
    // 泛型参数上没有运算(v0.1 参数化泛型)
    if (l?.k === 'param' || r?.k === 'param') {
      this.diags.push(err('M3018', `泛型参数上不能做 "${op}" 运算(v0.1 泛型是参数化的;需要操作请具体化类型)`, span,
        'traits 与泛型约束计划于 v0.2。'));
      return l ?? null;
    }
    // v0.54:Ptr 禁止一切算术/比较/相等运算(移动用 p.offset(n),空判断用 p.is_null())
    if (l?.k === 'ptr' || r?.k === 'ptr') {
      if (op === '==' || op === '!=') {
        this.diags.push(err('M3008', `Ptr 不支持 "${op}" 相等比较;用 p.is_null() 判断空指针`, span));
      } else if (['<', '<=', '>', '>='].includes(op)) {
        this.diags.push(err('M3008', `Ptr 不支持 "${op}" 比较`, span));
      } else {
        this.diags.push(err('M3008', `运算符 "${op}" 不支持 ${typeStr(l)} 与 ${typeStr(r)}(Ptr 只能用 offset(n) 移动)`, span));
      }
      return T_BOOL;
    }
    const both = (pred) => l && r && pred(l) && pred(r);
    const same = () => unify(l, r, binds);
    // v1.0.0-rc.2(ADR-012 清单 4/5)污标量判定与底层展开:Untrusted[i64](载体白名单
    // 唯一标量形态,ADR-012 清单 3)参与算术/位运算/比较。taintScalar 判污标量;
    // underInt 展开到底层 int 型——宽度门禁按底层型执行(污标量仅与 i64 域自由组合,
    // 净窄型不隐式拓宽,ADR-012 §4.2),错误消息用原类型渲染(污标签可见)。
    const taintScalar = (t) => t?.k === 'untrusted' && resolveT(t.el, new Map())?.k === 'int';
    const underInt = (t, taint) => (taint ? resolveT(t.el, new Map()) : t);
    switch (op) {
      case '+': case '-': case '*': case '/': {
        if (op === '+' && l?.k === 'str' && r?.k === 'str') return T_STR;
        // v0.77(ADR-007 清单 4)污值代数:拼接是内容处理的基本组合子(纯函数)——
        // 污值参与拼接,输出保污(污点只增不减;结果仍被全部 sink 拒绝,无洗白面)。
        // v0.61 的 "a"+u → M3008 拦截面据此收窄:拒绝位后移到消费 sink(M3049)。
        if (op === '+') {
          const isStrish = (t) => t?.k === 'str' || (t?.k === 'untrusted' && resolveT(t.el, new Map())?.k === 'str');
          if (isStrish(l) && isStrish(r) && (l.k === 'untrusted' || r.k === 'untrusted')) {
            return mkUntrusted(T_STR);
          }
        }
        // v1.0.0-rc.2(ADR-012 清单 4)污标量算术传播:任一操作数为污标量 → 结果
        // Untrusted[i64](i64 域封闭;拼接传播同构,拒绝位后移到消费 sink)。
        const lT = taintScalar(l), rT = taintScalar(r);
        if (lT || rT) {
          const li = underInt(l, lT), ri = underInt(r, rT);
          if (li?.k === 'int' && ri?.k === 'int') {
            if (!unify(li, ri, binds)) {
              const d = li.signed === ri.signed
                ? err('M3013', `整数宽度不同:${typeStr(l)} 与 ${typeStr(r)} 不能直接运算`, span, CODE_HINTS.M3013)
                : err('M3013', `有符号与无符号不能直接运算:${typeStr(l)} 与 ${typeStr(r)}`, span, CODE_HINTS.M3013);
              this.diags.push(d); // 污标量组合不发射拓宽处方(fix 域不含污标注,登记)
              return lT ? l : mkUntrusted(INT_TYPES.i64);
            }
            return mkUntrusted(INT_TYPES.i64);
          }
        }
        if (both(t => t.k === 'int')) {
          if (!same()) {
            const d = l.signed === r.signed
              ? err('M3013', `整数宽度不同:${typeStr(l)} 与 ${typeStr(r)} 不能直接运算`, span, CODE_HINTS.M3013)
              : err('M3013', `有符号与无符号不能直接运算:${typeStr(l)} 与 ${typeStr(r)}`, span, CODE_HINTS.M3013);
            // v0.85(§93):窄→i64 无损拓宽处方(消息逐字不变,只新增 fix 字段)
            if (lNode && rNode) {
              const fx = intWidenFix(l, r, lNode, rNode);
              if (fx) d.fix = fx;
            }
            this.diags.push(d);
            return l;
          }
          return l;
        }
        if (both(t => t.k === 'float')) {
          if (!same()) this.diags.push(err('M3013', `浮点宽度不同:${typeStr(l)} 与 ${typeStr(r)}`, span));
          return l;
        }
        const d = err('M3008', `运算符 "${op}" 不支持 ${typeStr(l)} 与 ${typeStr(r)}`, span,
          (l?.k === 'str' || r?.k === 'str') && op !== '+' ? '字符串只支持 "+";其他比较用对应方法' : null);
        // v0.80(fix 扩面):str 拼接的标量实参包 str(...)。守卫(应用后必消除):
        //   * 仅 "+" 且恰一侧为净 str(另一侧 i64/f64/bool——BUILTIN_TOSTR_TYPES 标量,
        //     str() 的 display 位只收 int/float/bool/str;Json/Vec/struct/fn 包了必产生
        //     新 M3002,违反"应用后必消除");
        //   * 任一侧含 Untrusted 不给(str(u) 是洗白通道 M3049/ADR-002——污值禁入);
        //   * 非 str 操作数可机械重建(标识符/整数字面量/浮点十进制字面量/bool 字面量;
        //     复杂表达式文本不可重建,包一层需二处插入,单域 fix 无法表达——放弃);
        //   * 仅 checkBinary 调用点(lNode/rNode 已传)——常量表达式/复合赋值路径无节点。
        if (op === '+' && lNode && rNode) {
          const noTaint = !typeContainsUntrusted(l) && !typeContainsUntrusted(r);
          let wrapNode = null;
          if (noTaint && l?.k === 'str' && (r?.k === 'int' || r?.k === 'float' || r?.k === 'bool')) wrapNode = rNode;
          else if (noTaint && r?.k === 'str' && (l?.k === 'int' || l?.k === 'float' || l?.k === 'bool')) wrapNode = lNode;
          const text = simpleOperandText(wrapNode);
          if (text !== null) {
            const fx = spanFix(wrapNode.span, `str(${text})`);
            if (fx) d.fix = fx;
          }
        }
        this.diags.push(d);
        return l ?? null;
      }
      case '%': {
        // v1.0.0-rc.2(ADR-012 清单 4)污标量传播:任一污标量 → 按底层 int 判定,
        // 同宽 → Untrusted[i64](位掩码/取模是协议解析主食)。
        if ((taintScalar(l) || taintScalar(r))
          && underInt(l, taintScalar(l))?.k === 'int' && underInt(r, taintScalar(r))?.k === 'int'
          && unify(underInt(l, taintScalar(l)), underInt(r, taintScalar(r)), binds)) {
          return mkUntrusted(INT_TYPES.i64);
        }
        if (both(t => t.k === 'int') && same()) return l;
        this.diags.push(err('M3008', `"%" 只支持同宽度的整数(${typeStr(l)} 与 ${typeStr(r)})`, span));
        return l ?? null;
      }
      case '<<': case '>>': {
        // v1.0.0-rc.2(ADR-012 清单 4)污标量传播:移位位型沿左操作数(既有口径——
        // 移位量宽度不参与 same 判定)。审查 B2:净窄型左操作数 × 污标量按 §4.2 拒绝
        // (M3013,不放宽)——移位的运行时位型/回绕门沿左操作数值标签,静态 Untrusted[i64]
        // 与 u8 门(0..bits-1)矛盾;污左(或净 i64 左)→ Untrusted[i64](运行时 i64 标签
        // 一致);污移位量 × 净窄移位量语义与净 i64 << u8 同轨(位数越界 M4002 值判定)。
        if (taintScalar(l) || taintScalar(r)) {
          const li = underInt(l, taintScalar(l)), ri = underInt(r, taintScalar(r));
          if (li?.k === 'int' && ri?.k === 'int') {
            if (!taintScalar(l) && !(li.bits === 64 && li.signed === true)) {
              const d = li.signed === ri.signed
                ? err('M3013', `整数宽度不同:${typeStr(l)} 与 ${typeStr(r)} 不能直接运算`, span, CODE_HINTS.M3013)
                : err('M3013', `有符号与无符号不能直接运算:${typeStr(l)} 与 ${typeStr(r)}`, span, CODE_HINTS.M3013);
              this.diags.push(d);
              return l;
            }
            return mkUntrusted(INT_TYPES.i64);
          }
        } else if (l?.k === 'int' && r?.k === 'int') return l;
        this.diags.push(err('M3008', `"${op}" 要求两侧都是整数(${typeStr(l)}, ${typeStr(r)})`, span));
        return l ?? null;
      }
      case '&': case '|': case '^': {
        // v1.0.0-rc.2(ADR-012 清单 4)污标量传播:同宽度判定按底层 int(b & 0x0F
        // 掩码拼接是协议解析主食);污标量 × 净窄型 → M3008 照旧(不放宽)。
        if ((taintScalar(l) || taintScalar(r))
          && underInt(l, taintScalar(l))?.k === 'int' && underInt(r, taintScalar(r))?.k === 'int'
          && unify(underInt(l, taintScalar(l)), underInt(r, taintScalar(r)), binds)) {
          return mkUntrusted(INT_TYPES.i64);
        }
        if (both(t => t.k === 'int') && same()) return l;
        if (l?.k === 'bool' && r?.k === 'bool') this.diags.push(err('M3008', '布尔运算用 && / ||,不用 & / |', span));
        else this.diags.push(err('M3008', `"${op}" 只支持同宽度整数(${typeStr(l)}, ${typeStr(r)})`, span));
        return l ?? null;
      }
      case '<': case '<=': case '>': case '>=': {
        // v1.0.0-rc.2(ADR-012 清单 5)污标量比较放宽(限标量 i64):任一侧污标量
        // → 按底层 int 宽度判定(净窄型不隐式拓宽,M3008 照旧),输出净 bool
        // (长度边界判定的基本原语;污点在布尔上终结,ADR-004 清单 9 先例)。
        if (taintScalar(l) || taintScalar(r)) {
          const okT = underInt(l, taintScalar(l))?.k === 'int' && underInt(r, taintScalar(r))?.k === 'int'
            && unify(underInt(l, taintScalar(l)), underInt(r, taintScalar(r)), binds);
          if (!okT) this.diags.push(err('M3008', `"${op}" 不能比较 ${typeStr(l)} 与 ${typeStr(r)}`, span));
          return T_BOOL;
        }
        const ok = (both(t => t.k === 'int') && same()) || (both(t => t.k === 'float') && same()) || (both(t => t.k === 'str'));
        if (!ok) {
          const d = err('M3008', `"${op}" 不能比较 ${typeStr(l)} 与 ${typeStr(r)}`, span);
          // v0.85(§93):混合宽度整数比较是同一无损拓宽面(消息逐字不变,只新增 fix 字段)
          if (lNode && rNode) {
            const fx = intWidenFix(l, r, lNode, rNode);
            if (fx) d.fix = fx;
          }
          this.diags.push(d);
        }
        return T_BOOL;
      }
      case '==': case '!=': {
        // v1.0.0-rc.2(ADR-012 清单 5)污标量比较载体放宽(限标量 i64):任一侧污标量
        // → 按底层 int 判定,输出净 bool(比较不外流载荷;"从帧里读一个字节与期望值
        // 比较"是 G8 关闭的硬约束——mark 仅 str,常量侧无法标污)。范围限定:str/Json/
        // Vec[u8]/Map 载体的跨污界 == 维持 M3002 现状(GAP-S3-3 口径不变);污污 ==
        // 既有合法维持(unify 精确匹配,同标量路径自然覆盖)。
        if (taintScalar(l) || taintScalar(r)) {
          const okT = underInt(l, taintScalar(l))?.k === 'int' && underInt(r, taintScalar(r))?.k === 'int'
            && unify(underInt(l, taintScalar(l)), underInt(r, taintScalar(r)), binds);
          if (!okT) {
            this.diags.push(err('M3002', `"${op}" 两侧类型不同:${typeStr(l, binds)} 与 ${typeStr(r, binds)}`, span));
          }
          return T_BOOL;
        }
        if (!same()) {
          this.diags.push(err('M3002', `"${op}" 两侧类型不同:${typeStr(l, binds)} 与 ${typeStr(r, binds)}`, span));
          return T_BOOL;
        }
        if (!isComparable(l, binds)) this.diags.push(err('M3008',
          resolveT(l, new Map())?.k === 'slice'
            ? 'Slice 视图不支持相等比较(视图无值相等面;用逐字节 get 比较)'
            : '函数值不支持相等比较', span));
        if ((resolveT(l, binds)?.k === 'float')) {
          this.diags.push(warn('W3102', '浮点数用 == 比较可能因精度产生意外结果', span,
            '通常改用差值判断:abs(a - b) < 1e-9(std.math.abs)。确需相等比较可忽略此警告。'));
        }
        return T_BOOL;
      }
      case '&&': case '||': {
        if (!(l?.k === 'bool' && r?.k === 'bool')) {
          this.diags.push(err('M3008', `"${op}" 要求两侧都是 bool,实际 ${typeStr(l)} 与 ${typeStr(r)}`, span));
        }
        return T_BOOL;
      }
      default:
        this.diags.push(err('M2001', `未知运算符 "${op}"`, span));
        return null;
    }
  }

  checkIf(e, ctx, expected, valuePos = false) {
    const ct = this.checkExpr(e.cond, ctx, T_BOOL);
    if (!unify(ct, T_BOOL, new Map())) {
      this.diags.push(err('M3014', `if 条件必须是 bool,实际是 ${typeStr(ct)}`, e.cond.span,
        'Ming 没有真值化:显式写比较,例如 x != 0。'));
    }
    const expR = expected != null ? resolveT(expected, new Map()) : null;
    const stmtForm = expR ? expR.k === 'unit' : !valuePos;
    if (stmtForm) {
      // 语句形式:分支必须是 unit;else 可省略
      this.checkBlock(e.then, ctx, T_UNIT);
      if (e.els) {
        if (e.els.nt === 'If') this.checkIf(e.els, ctx, T_UNIT, false);
        else this.checkBlock(e.els, ctx, T_UNIT);
      }
      return T_UNIT;
    }
    // 值形式:必须有 else
    if (!e.els) {
      this.diags.push(err('M3002', `作为值的 if 必须有 else(此位置期望 ${typeStr(expected)})`, e.span,
        '补上 else 分支,或把它作为语句使用(分支内语句以 ";" 结尾)。'));
      this.checkBlock(e.then, ctx, expected);
      return null;
    }
    const tt = this.checkBlock(e.then, ctx, expected, true);
    const et = e.els.nt === 'If' ? this.checkIf(e.els, ctx, expected, true) : this.checkBlock(e.els, ctx, expected, true);
    const binds = new Map();
    if (tt && et && !unify(tt, et, binds) && tt.k !== 'never' && et.k !== 'never') {
      // v0.72(v0.71 审查 MINOR-1):分支混型且一侧含污(如污臂 vs 净臂)→ M3049(带净化处方),
      // 仿 match 臂先例(untrustedMismatchDiag 双向接入)——污在 then 或 else 均捕获;
      // 双侧净的结构错配与双侧都含污(结构错配)两者都未发码才落通用 M3002,消息文本不变。
      if (!this.untrustedMismatchDiag(et, tt, e.span, 'if 两个分支类型不同')
        && !this.untrustedMismatchDiag(tt, et, e.span, 'if 两个分支类型不同')) {
        this.diags.push(err('M3002', `if 两个分支类型不同:${typeStr(tt, binds)} 与 ${typeStr(et, binds)}`, e.span));
      }
    }
    return tt?.k === 'never' ? et : (tt ?? et);
  }

  checkMatch(e, ctx, expected) {
    // v0.67(plan §4.6.7 切口 1·路径 b,#62 主修法):被匹配值检查失败(类型缺失,且
    // 根因诊断已在 scrutinee 子树入账——诊断计数守卫,不吞任何诊断)时,臂绑定毒化
    // never 收敛,不再整体丢弃。快照 e16:serve 白名单违规 M3002 → Err(e) 臂失绑 →
    // 使用点 e→Ok 假 fix(f02 应用后新增 M3005);毒化后真实根因唯一优先,臂内绑定
    // 按 never 静默收敛。毒化经 armPoison 旗标传递(不走 T_NEVER 恒等),合法 never
    // 被匹配值(loop 派生)路径行为不变。
    const scrDiagMark = this.diags.length;
    const st = this.checkExpr(e.scrutinee, ctx);
    const armPoison = st === null && this.diags.length > scrDiagMark;
    const binds = new Map();
    let resultT = null;
    const covered = { all: false, variants: new Set(), lits: new Set() };
    const scrutR = st ? resolveT(st, new Map()) : null;

    for (const arm of e.arms) {
      // 模式检查
      const armBinds = new Map();
      const scope = new Scope(ctx.scope, ctx.mod);
      const ctx2 = { ...ctx, scope };
      const cover = this.checkMatchPattern(arm.pat, st, scrutR, ctx2, armBinds, armPoison);
      // 带守卫的分支不算覆盖(守卫可能不成立)
      if (!arm.guard) {
        if (cover === 'all') covered.all = true;
        else if (cover === 'variant') covered.variants.add(arm.pat.variant);
        else if (cover && typeof cover === 'object') covered.lits.add(cover.key);
      }

      if (arm.guard) {
        const gt = this.checkExpr(arm.guard, ctx2, T_BOOL);
        if (!unify(gt, T_BOOL, new Map())) this.diags.push(err('M3014', `match 守卫必须是 bool`, arm.guard.span));
      }

      const vt = this.checkExpr(arm.expr, ctx2, expected ?? undefined);
      if (vt) {
        if (resultT === null) resultT = vt;
        else if (!unify(vt, resultT, armBinds) && vt.k !== 'never' && resultT.k !== 'never') {
          // v0.71(#69 N-63.1):臂间混型且一侧含污(如污臂 vs 净臂)→ M3049(带净化处方),
          // 不再报通用 M3002;双侧净的结构错配与双侧都含污仍走 M3002。
          if (!this.untrustedMismatchDiag(vt, resultT, arm.span, 'match 分支类型不一致')
            && !this.untrustedMismatchDiag(resultT, vt, arm.span, 'match 分支类型不一致')) {
            this.diags.push(err('M3002', `match 分支类型不一致:${typeStr(resultT, armBinds)} 与 ${typeStr(vt, armBinds)}`, arm.span));
          }
        }
      }
    }

    // 穷尽性
    if (!covered.all) {
      if (scrutR?.k === 'enum') {
        const missing = scrutR.def.variants.map(v => v.name).filter(n => !covered.variants.has(n));
        if (missing.length) {
          this.diags.push(err('M3007', `match 未覆盖 ${scrutR.name} 的变体:${missing.join(', ')}`, e.span,
            '补齐这些分支,或添加 "_ =>" 兜底分支。'));
        }
      } else if (scrutR?.k === 'opt') {
        if (!(covered.variants.has('Some') && covered.variants.has('None'))) {
          this.diags.push(err('M3007', 'match Option 需要 Some 与 None 分支,或添加 "_" 兜底', e.span));
        }
      } else if (scrutR?.k === 'res') {
        if (!(covered.variants.has('Ok') && covered.variants.has('Err'))) {
          this.diags.push(err('M3007', 'match Result 需要 Ok 与 Err 分支,或添加 "_" 兜底', e.span));
        }
      } else if (scrutR?.k === 'bool') {
        if (!(covered.lits.has('true') && covered.lits.has('false'))) {
          this.diags.push(err('M3007', 'match bool 需要覆盖 true 和 false,或添加 "_" 分支', e.span));
        }
      } else if (scrutR && scrutR.k !== 'never') {
        this.diags.push(err('M3007', `match ${typeStr(scrutR)} 必须有 "_" 或绑定分支兜底(字面量分支无法穷尽)`, e.span));
      }
    }

    if (expected && resultT && !unify(resultT, expected, binds) && resultT.k !== 'never') {
      // v0.71(#69 N-63.1):match 整体值含污而期望净(臂值污→整体污)→ M3049,不再 M3002;
      // 双侧净错配/双侧含污维持 M3002。
      if (!this.untrustedMismatchDiag(resultT, expected, e.span, 'match 的值类型不匹配')) {
        this.diags.push(err('M3002', `match 的值类型 ${typeStr(resultT, binds)} 与期望的 ${typeStr(expected)} 不匹配`, e.span));
      }
    }
    return resultT;
  }

  // 返回:'all' | 'variant' | {key} | null(不覆盖)
  // v0.67(切口 1):poisonArms——被匹配值失型(根因已报)时臂绑定按 never 毒化收敛,
  // 旗标经子模式递归传递;合法 never 被匹配值不携带该旗标,路径不变。
  checkMatchPattern(pat, scrutT, scrutR, ctx, binds, poisonArms = false) {
    switch (pat.nt) {
      case 'PWild': return 'all';
      case 'PIdent': {
        if (!scrutT && poisonArms) scrutT = T_NEVER;
        if (scrutT) {
          const bound = ctx.scope.bind(pat.name, scrutT, false, pat.span, false);
          // v0.67(切口 1):毒化臂绑定标记(切口 2 的 M3012 语境化探针据此识别)
          if (poisonArms && !bound.dup) {
            const rec = ctx.scope.lookupLocal(pat.name);
            if (rec) rec.poisoned = true;
          }
        }
        return 'all';
      }
      case 'PLit': {
        const lit = pat.lit;
        let litT;
        if (lit.kind === 'int') {
          litT = pat.neg ? { ...tint(lit.extra.bits, lit.extra.signed) } : tint(lit.extra.bits, lit.extra.signed);
          const v = BigInt(lit.val) * (pat.neg ? -1n : 1n);
          if (scrutR?.k === 'int') {
            if (!sameIntType(scrutR, litT)) {
              this.diags.push(err('M3013', `模式字面量是 ${typeStr(litT)},被匹配值是 ${typeStr(scrutR)}`, pat.span, CODE_HINTS.M3013));
            } else if (!intFits(v, scrutR.bits, scrutR.signed)) {
              this.diags.push(err('M3002', `字面量 ${v} 超出 ${typeStr(scrutR)} 范围`, pat.span));
            }
          } else if (scrutR && scrutR.k !== 'var') {
            this.diags.push(err('M3002', `整数字面量模式不能匹配 ${typeStr(scrutR)}`, pat.span));
          }
          return { key: 'int:' + v.toString() };
        }
        if (lit.kind === 'str') {
          litT = T_STR;
          if (scrutR && scrutR.k !== 'str' && scrutR.k !== 'var') this.diags.push(err('M3002', `字符串模式不能匹配 ${typeStr(scrutR)}`, pat.span));
          return { key: 'str:' + lit.val };
        }
        litT = T_BOOL;
        if (scrutR && scrutR.k !== 'bool' && scrutR.k !== 'var') this.diags.push(err('M3002', `布尔模式不能匹配 ${typeStr(scrutR)}`, pat.span));
        return { key: lit.val ? 'true' : 'false' };
      }
      case 'PEnum': {
        // prelude 裸变体(enumName=null)与内置 Option/Result / 用户枚举
        const enumName = pat.enumName;
        if (!scrutR) {
          // v0.67(切口 1·路径 b):被匹配值失型时变体臂的载荷绑定毒化 never 收敛,
          // 不再整体丢弃(快照 e16:Err(e) 失绑 → e→Ok 假 fix);载荷真实类型未知,
          // 子模式按 never 递归毒化。毒化旗标传递,scrutT 保持 null(不污染类型事实)。
          if (poisonArms) {
            pat.args.forEach((ap) => this.checkMatchPattern(ap, null, null, ctx, binds, true));
            return 'variant';
          }
          return null;
        }
        // 内置 Option
        if (scrutR.k === 'opt' && (enumName === null || enumName === 'Option')) {
          if (pat.variant === 'Some') {
            if (pat.args.length !== 1) this.diags.push(err('M3005', 'Some 模式需要 1 个子模式', pat.span));
            else this.checkMatchPattern(pat.args[0], scrutR.el, resolveT(scrutR.el, new Map()), ctx, binds);
            return 'variant';
          }
          if (pat.variant === 'None') {
            if (pat.args.length) this.diags.push(err('M3005', 'None 模式不取子模式', pat.span));
            return 'variant';
          }
          this.diags.push(err('M3024', `Option 没有变体 "${pat.variant}"`, pat.span));
          return null;
        }
        // 内置 Result
        if (scrutR.k === 'res' && (enumName === null || enumName === 'Result')) {
          if (pat.variant === 'Ok' || pat.variant === 'Err') {
            const el = pat.variant === 'Ok' ? scrutR.ok : scrutR.err;
            if (pat.args.length !== 1) this.diags.push(err('M3005', `${pat.variant} 模式需要 1 个子模式`, pat.span));
            else this.checkMatchPattern(pat.args[0], el, resolveT(el, new Map()), ctx, binds);
            return 'variant';
          }
          this.diags.push(err('M3024', `Result 没有变体 "${pat.variant}"`, pat.span));
          return null;
        }
        // 用户枚举
        if (scrutR.k === 'enum') {
          if (enumName === null) {
            this.diags.push(err('M3024', `"${pat.variant}" 不是 prelude 变体;用户枚举必须限定:${scrutR.name}.${pat.variant}`, pat.span));
            return null;
          }
          if (enumName !== scrutR.def.name) {
            this.diags.push(err('M3024', `枚举模式 "${enumName}.${pat.variant}" 与被匹配类型 ${scrutR.name} 不符`, pat.span));
            return null;
          }
          const v = scrutR.def.variants.find(x => x.name === pat.variant);
          if (!v) {
            this.diags.push(err('M3024', `枚举 ${scrutR.def.name} 没有变体 "${pat.variant}"(有:${scrutR.def.variants.map(x => x.name).join(', ')})`, pat.span));
            return null;
          }
          if (pat.args.length !== v.rtypes.length) {
            this.diags.push(err('M3005', `变体 ${scrutR.def.name}.${pat.variant} 有 ${v.rtypes.length} 个值,模式给出 ${pat.args.length} 个`, pat.span));
            return 'variant';
          }
          const sub = new Map(scrutR.def.tparams.map((n, i) => [n, scrutR.targs[i]]));
          pat.args.forEach((ap, i) => {
            const vt = substTypes(v.rtypes[i], scrutR.def.tparams, sub);
            this.checkMatchPattern(ap, vt, resolveT(vt, new Map()), ctx, binds);
          });
          return 'variant';
        }
        if (scrutR.k === 'param') {
          this.diags.push(err('M3018', `泛型参数 ${scrutR.name} 上无法做枚举匹配(v0.1 泛型是参数化的,不含操作)`, pat.span));
          return null;
        }
        this.diags.push(err('M3002', `枚举模式不能匹配 ${typeStr(scrutR)}`, pat.span));
        return null;
      }
      case 'PTuple': {
        if (!scrutR || scrutR.k !== 'tuple') {
          // v0.67(切口 1·路径 b):被匹配值失型且毒化生效时,子模式按 never 收敛绑定
          if (!scrutR && poisonArms) {
            pat.pats.forEach((p) => this.checkMatchPattern(p, null, null, ctx, binds, true));
            return 'variant';
          }
          if (scrutR) this.diags.push(err('M3002', `元组模式不能匹配 ${typeStr(scrutR)}`, pat.span));
          return null;
        }
        if (scrutR.ts.length !== pat.pats.length) {
          this.diags.push(err('M3002', `元组模式有 ${pat.pats.length} 个元素,类型有 ${scrutR.ts.length} 个`, pat.span));
          return null;
        }
        const cov = pat.pats.map((p, i) => this.checkMatchPattern(p, scrutR.ts[i], resolveT(scrutR.ts[i], new Map()), ctx, binds, poisonArms));
        return cov.every(x => x === 'all') ? 'all' : 'variant';
      }
      default:
        this.diags.push(err('M2003', '无效的模式', pat.span));
        return null;
    }
  }

  checkVecLit(e, ctx, expected) {
    let elT = null;
    if (expected) {
      const r = resolveT(expected, new Map());
      if (r?.k === 'vec') elT = r.el;
    }
    if (e.elems.length === 0 && !elT) {
      this.diags.push(err('M3003', '无法推断空 Vec 的元素类型', e.span,
        '添加类型标注:`let v: Vec[i64] = [];` 或让上下文确定类型。'));
      return mkVec(tvar());
    }
    const binds = new Map();
    for (const el of e.elems) {
      const t = this.checkExpr(el, ctx, elT ?? undefined);
      if (elT === null) elT = t;
      else if (!this.untrustedMismatchDiag(t, elT, el.span, 'Vec 元素类型不匹配')
        && !unify(t, elT, binds)) {
        this.diags.push(err('M3002', `Vec 元素类型不一致:${typeStr(elT, binds)} 与 ${typeStr(t, binds)}`, el.span));
      }
    }
    if (elT) this.checkJoinNotStored(elT, binds, e.span, '作为 Vec 元素');
    if (e.elems.length > 0) this.checkPtrPayload(elT, e.span, ctx, 'Vec 元素'); // v0.54 审查 B3
    return mkVec(elT ?? tvar());
  }

  checkMapKey(t, span) {
    const r = t ? resolveT(t, new Map()) : null;
    if (!r || r.k === 'param' || r.k === 'var') return;
    if (!['int', 'float', 'bool', 'str'].includes(r.k)) {
      this.diags.push(err('M3044', `Map 键类型必须是 int/float/bool/str,实际是 ${typeStr(r)}`, span,
        '结构/Vec 键没有值语义相等;请用 str 编码或 i64 id 作为键。'));
    }
  }

  checkMapLit(e, ctx, expected) {
    let kt = null, vt = null;
    if (expected) {
      const r = resolveT(expected, new Map());
      if (r?.k === 'map') { kt = r.kt; vt = r.vt; }
    }
    if (e.entries.length === 0 && !kt) {
      this.diags.push(err('M3003', '无法推断空 Map 的键值类型', e.span,
        '添加类型标注:`let m: Map[str, i64] = [:];`。注意 {} 在表达式位置是空 Map,但通常仍需标注。'));
      return mkMap(tvar(), tvar());
    }
    const binds = new Map();
    for (const en of e.entries) {
      const k = this.checkExpr(en.k, ctx, kt ?? undefined);
      const v = this.checkExpr(en.v, ctx, vt ?? undefined);
      if (kt === null) kt = k; else if (!this.untrustedMismatchDiag(k, kt, en.k.span, 'map 键类型不匹配') && !unify(k, kt, binds)) this.diags.push(err('M3002', `map 键类型不一致:${typeStr(kt, binds)} 与 ${typeStr(k, binds)}`, en.k.span));
      if (vt === null) vt = v; else if (!this.untrustedMismatchDiag(v, vt, en.v.span, 'map 值类型不匹配') && !unify(v, vt, binds)) this.diags.push(err('M3002', `map 值类型不一致:${typeStr(vt, binds)} 与 ${typeStr(v, binds)}`, en.v.span));
    }
    if (vt) this.checkJoinNotStored(vt, binds, e.span, '作为 Map 值');
    if (e.entries.length > 0) {
      // v0.54 审查 B3:Map 字面量把 Ptr 装进键/值时同样属于逃逸(键本身另受 M3044 约束)
      this.checkPtrPayload(typeContainsPtr(kt) ? kt : vt, e.span, ctx, 'Map 条目');
    }
    if (!expected) this.checkMapKey(kt, e.span);
    return mkMap(kt ?? tvar(), vt ?? tvar());
  }

  checkStructLit(e, ctx) {
    // 解析类型路径
    let structEntry = null, fromMod = null, name = e.path.join('.');
    if (e.path.length === 1) {
      structEntry = ctx.mod.items.get(e.path[0]);
      fromMod = ctx.mod;
    } else {
      const bind = e.path[0];
      const imp = ctx.mod.imports.get(bind);
      if (!imp) {
        this.diags.push(err('M3001', `找不到结构体 "${name}"`, e.span));
        return null;
      }
      if (imp.std) {
        this.diags.push(err('M3001', `std.${imp.std} 没有结构体 "${e.path[1]}"`, e.span));
        return null;
      }
      structEntry = imp.local.items.get(e.path[1]);
      fromMod = imp.local;
    }
    if (!structEntry || structEntry.kind !== 'struct') {
      this.diags.push(err('M3001', `"${name}" 不是结构体${structEntry?.kind === 'enum' ? '(是枚举;构造变体请用 枚举名.变体名(值))' : ''}`, e.span));
      return null;
    }
    if (fromMod !== ctx.mod && !structEntry.pub) this.visDiag(structEntry, e.path[1], e.span, fromMod);
    const decl = structEntry.decl;
    // 类型参数 → 推断变量
    const tvars = decl.tparams.map(() => tvar());
    const sub = new Map(decl.tparams.map((n, i) => [n, tvars[i]]));
    const seen = new Set();
    const binds = new Map();
    let ptrField = false; // v0.54 审查 B3:任一字段值为含 Ptr 的类型
    for (const f of e.fields) {
      seen.add(f.name);
      const fd = decl.fields.find(x => x.name === f.name);
      if (!fd) {
        this.diags.push(err('M3006', `结构体 ${decl.name} 没有字段 "${f.name}"(有:${decl.fields.map(x => x.name).join(', ') || '无'})`, f.span));
        this.checkExpr(f.value, ctx);
        continue;
      }
      const expected = substTypes(fd.rtype, decl.tparams, sub);
      const ft = this.checkExpr(f.value, ctx, expected, true);
      // v0.61:污点字段禁面——Untrusted 实参进净字段位必须显式拒绝(此前该位无诊断,
      // 不堵即成洗白旁路;仅对 untrusted 发 M3049,其余类型维持既有行为)。
      if (ft && !this.untrustedMismatchDiag(ft, expected, f.value.span, `字段 "${f.name}" 类型不匹配`)) {
        // v1.20.0(plan §16.1/D1 洞 2 修法):字段位此前调 unify 但**丢弃返回值**——unify
        // 失败(如声明 str、给 Future[str];或声明 Future[str]、给 str)静默通过,check/run
        // 全 exit 0。修法与 let 标注位同判据:`if (...) && !unify(...)` 后发 M3002,不做
        // 隐式转换、零新码。unify 成功时照旧写入 binds(绑定未定的类型参数,泛型结构体)。
        if (!unify(expected, ft, binds)) {
          this.diags.push(err('M3002', `字段 "${f.name}" 类型不匹配:期望 ${typeStr(expected, binds)},实际 ${typeStr(ft, binds)}`, f.value.span));
        }
      }
      if (typeContainsPtr(ft)) ptrField = true;
      // v0.87(ADR-009 S2):结构体字段 Slice 禁面(逐字段报,主语带字段名)
      this.checkSlicePayload(ft, f.value.span, `结构体字段 "${f.name}"`);
      this.checkFnEffectNarrowing(expected, ft, f.value.span);  // v0.54 审查 B4
    }
    const missing = decl.fields.filter(f => !seen.has(f.name)).map(f => f.name);
    if (missing.length) {
      this.diags.push(err('M3027', `结构体 ${decl.name} 缺少字段:${missing.join(', ')}`, e.span,
        'Ming 结构体没有默认值:每个字段都必须显式给出。'));
    }
    // 解析未定的类型参数
    const targs = tvars.map(tv => resolveT(tv, binds) ?? tv);
    for (const f of decl.fields) {
      const ft = substTypes(f.rtype, decl.tparams, new Map(decl.tparams.map((n, i) => [n, targs[i]])));
      this.checkJoinNotStored(ft, new Map(), e.span, `作为字段 ${f.name} 的类型`);
    }
    const unresolved = targs.filter(t => t.k === 'var');
    if (unresolved.length) {
      this.diags.push(err('M3003', `无法从字段推断 ${decl.name} 的全部类型参数`, e.span,
        '用 let 标注:`let p: ' + decl.name + '[' + '?, '.repeat(targs.length - 1) + '?] = ' + decl.name + ' { ... };` 或补足字段信息。'));
    }
    // 契约:invariant 类型检查(v0.45)
    if (decl.invariants && decl.invariants.length) {
      const invScope = new Scope(ctx.scope, ctx.mod);
      const targsResolved = targs;
      for (const fd of decl.fields) {
        const ft = substTypes(fd.rtype, decl.tparams, new Map(decl.tparams.map((n, i) => [n, targsResolved[i]])));
        invScope.bind(fd.name, ft, false, fd.span, true);
      }
      const pureCtx = { ...ctx, scope: invScope, effects: new Set(), fnDecl: ctx.fnDecl, contractMode: true };
      for (const inv of decl.invariants) {
        const t = this.checkExpr(inv.expr, pureCtx, T_BOOL);
        const r = t ? resolveT(t, new Map()) : null;
        if (r && r.k !== 'bool') this.diags.push(err('M3014', `invariant 条件必须是 bool,实际是 ${typeStr(r)}`, inv.expr.span));
      }
    }
    const structT = { k: 'struct', name: decl.name, def: decl, mod: fromMod, targs };
    if (ptrField) this.checkPtrPayload(structT, e.span, ctx, '结构体字段'); // v0.54 审查 B3
    return structT;
  }

  checkLambda(e, ctx, expected) {
    let fnExpected = null;
    if (expected) {
      const r = resolveT(expected, new Map());
      if (r?.k === 'fn') fnExpected = r;
    }
    const binds = new Map();
    const ps = e.params.map((p, i) => {
      let t = p.type ? this.resolveTypeAst(p.type, ctx.mod) : null;
      if (!t && fnExpected) t = fnExpected.ps[i] ?? null;
      if (!t) {
        this.diags.push(err('M3003', `闭包参数 "${p.name}" 无法推断类型`, p.span,
          '为参数标注类型:(x: i64) => ...,或让调用的上下文提供函数类型。'));
        t = tvar();
      }
      return { name: p.name, type: t, span: p.span };
    });
    const scope = new Scope(ctx.scope, ctx.mod);
    // v0.87(ADR-009 S2):lambda 边界标记——checkIdent 据此判定 Slice 绑定捕获
    // (视图绑定被闭包捕获 = 逃逸词法块,M3051;判定逻辑见 checkIdent 的 lambdaBase 上溯)。
    scope.lambdaBase = true;
    for (const p of ps) scope.bind(p.name, p.type, false, p.span, true);
    const sink = new Set();
    // v0.79(#71):lambda 体是新函数边界——不继承外层 inLoop。lambda 内裸 continue/break
    // 由 M3011/M3010 拒绝;lambda 体自己的 for/while/loop 正常置位(checkStmt/checkExpr
    // 循环分支),其内部 continue 合法且只作用于 lambda 内的循环。此前 {...ctx} 保留外层
    // 循环的 inLoop,循环内 lambda 的裸 continue 过 check 后:tree 引擎 ContSig 穿透
    // lambda 到外层循环吞迭代,VM 编译子状态无 breakCtx 走防御分支裸 POP 弹穿共享
    // 操作数栈(内部错误崩溃)——与本地函数/普通函数的边界口径一致(v0.59 #44 先例)。
    // v0.80:lambda 体是新函数边界(M3010/M3011 同判)——fnId 重置,lambda 内对捕获的
    // 外层变量赋值不获得 mut 插入处方(声明在彼函数,机械改彼处声明跨边界)。
    const ctx2 = { ...ctx, scope, effectSink: sink, inLoop: false, fnId: ++this.fnSeq };
    let retT;
    const retExpected = fnExpected ? fnExpected.ret : (expected && resolveT(expected, new Map())?.k !== 'fn' ? expected : undefined);
    if (e.body.nt === 'BlockExpr') retT = this.checkBlock(e.body.block, ctx2, retExpected ?? undefined);
    else retT = this.checkExpr(e.body, ctx2, retExpected ?? undefined, true);
    // 返回类型与期望的函数类型对齐(绑定 U 这样的推断变量)
    if (retT && fnExpected) unify(retT, fnExpected.ret, binds);
    // 推断变量填充
    ps.forEach(p => { if (p.type.k === 'var') p.type = resolveT(p.type, binds) ?? p.type; });
    if (retT) retT = resolveT(retT, binds) ?? retT;
    // v0.88(§4.13.7 四边界):统一后的形参 checker 类型回写 Lambda AST——无标注形参
    // 经期望 fn 类型统一为窄型(或容器)时,运行时归一(tree callClosure / VM
    // compileLambda)需要该类型;fnTypeHint 通道全库无写入点(死代码),AST 回写是唯一
    // 可行通道。回写**类型**而非规格树:checker→interp 直接导入会成环(interp→checker
    // 既有边;v0.69 ADR-005 废弃循环导入的先例口径),规格树由引擎侧单一事实来源
    // declaredSpecOfTy 从类型构建。两引擎共享本 AST;类型对象仅内存存活(lambda 不进
    // AOT 序列化)。无期望且无标注 → tvar 原样(引擎侧 spec null,不归一)。
    e.narrowParamTypes = ps.map((p) => p.type);
    // v0.89(§4.13.7):lambda 返回类型同样回写——统一后的返回 checker 类型(内联 HOF
    // 实参经 fn(ret 窄) 期望统一/体尾推断窄型时非 i64)。引擎侧两条消费通道:tree
    // callClosure 的返回规格链第二位(clo.narrowRetSpec)、VM compileLambda 的
    // narrowSpecs.ret(callCompiled RET 归一)。闭包在别处创建、后传入窄返回 HOF 的
    // 形态由传参边界 __retSpec 打标通道覆盖(两通道正交,见 interp.js callClosure 注)。
    e.narrowRetSpec = retT ?? null;
    // v0.87(审查 MAJOR-1):lambda 块尾隐式返回的 Slice 门禁——显式 return 语句已有
    // 逃逸发射点,块尾值/推断返回类型此前无检查点;视图越 lambda 边界 = 逃逸(M3051)。
    if (retT && typeContainsSlice(resolveT(retT, new Map()))) {
      this.diags.push(err('M3051',
        'Slice 视图不可逃逸 lambda(线性约束):块尾/返回值不能是视图',
        e.span ?? e.body.span, CODE_HINTS.M3051));
    }
    if (ctx.effectSink) for (const e of sink) ctx.effectSink.add(e);
    return mkFn(ps.map(p => p.type), retT ?? T_UNIT, sink);
  }

  checkPostQ(e, ctx) {
    const t = this.checkExpr(e.expr, ctx);
    const r = resolveT(t, new Map());
    const fnRet = resolveT(ctx.fnRet, new Map());
    if (r?.k === 'opt') {
      if (fnRet?.k !== 'opt') {
        this.diags.push(err('M3002', `"?" 作用于 Option[T],但当前函数返回 ${typeStr(fnRet)}`, e.span,
          '把函数返回类型改为 Option[...],或用 match / unwrap_or 处理 None。'));
        return r.el;
      }
      const binds = new Map();
      unify(r.el, fnRet.el, binds);
      return resolveT(r.el, binds) ?? r.el;
    }
    if (r?.k === 'res') {
      if (fnRet?.k !== 'res') {
        this.diags.push(err('M3002', `"?" 作用于 Result[T, E],但当前函数返回 ${typeStr(fnRet)}`, e.span,
          '把函数返回类型改为 Result[...],或用 match / unwrap 处理 Err。'));
        return r.ok;
      }
      const binds = new Map();
      unify(r.ok, fnRet.ok, binds);
      if (!unify(r.err, fnRet.err, binds)) {
        this.diags.push(err('M3002', `"?" 的错误类型 ${typeStr(r.err)} 与函数返回的错误类型 ${typeStr(fnRet.err)} 不一致`, e.span));
      }
      return resolveT(r.ok, binds) ?? r.ok;
    }
    this.diags.push(err('M3002', `"?" 只能作用于 Option[T] 或 Result[T, E],实际是 ${typeStr(r)}`, e.span));
    return null;
  }
}

// ===================== 作用域 =====================

class Scope {
  constructor(parent, mod) {
    this.parent = parent;
    this.mod = mod;
    this.vars = new Map();
    this.localFns = new Map();
  }
  bind(name, type, mut, span, isParam) {
    if (this.vars.has(name)) {
      return { dup: true };
    }
    this.vars.set(name, { type, mut, span, used: isParam ? true : false, isParam });
    return { dup: false };
  }
  registerLocalFn(name, sig) { this.localFns.set(name, sig); }
  lookupFn(name) {
    let s = this;
    while (s) {
      if (s.localFns.has(name)) return s.localFns.get(name);
      s = s.parent;
    }
    return null;
  }
  lookupLocal(name) {
    if (this.vars.has(name)) return this.vars.get(name);
    return null;
  }
  // v0.59-B3:统一值名字解析——按"词法最近层"在 vars 与 localFns 间交错查找。
  // 此前 lookup(变量)先遍历完整条父链、lookupFn(本地函数)再遍历一遍,导致内层
  // 本地函数被外层变量越过(tree 是逐层交错),三引擎解析优先级相反。
  // 同层同名(let + fn)由 checkBlock/checkPattern 以 M3009 拒绝,层内先后不敏感。
  lookupValue(name) {
    let s = this;
    while (s) {
      if (s.vars.has(name)) return { kind: 'var', v: s.vars.get(name) };
      if (s.localFns.has(name)) return { kind: 'fn', sig: s.localFns.get(name) };
      s = s.parent;
    }
    return null;
  }
  lookup(name) {
    let s = this;
    while (s) {
      if (s.vars.has(name)) return s.vars.get(name);
      s = s.parent;
    }
    return null;
  }
  *allVisibleNames() {
    let s = this;
    while (s) {
      yield* s.vars.keys();
      yield* s.localFns.keys();
      s = s.parent;
    }
    const m = this.mod;
    if (m) {
      yield* m.items.keys();
      yield* Object.keys(BUILTIN_FNS);
      yield* Object.keys(PRELUDE_VARIANTS);
    }
  }
  reportUnused(diags) {
    for (const [name, v] of this.vars) {
      if (!v.used && !v.isParam && !name.startsWith('_')) {
        diags.push(warn('W3101', `变量 "${name}" 未使用`, v.span,
          '不需要的绑定写 let _ = ...;或暂时以 _ 开头命名。'));
      }
    }
  }
}

// ===================== 流分析 =====================

function stmtTerminates(s) {
  switch (s.nt) {
    case 'Return': case 'Break': case 'Continue': return true;
    case 'ExprStmt': return exprTerminates(s.expr);
    // v0.54 审查 B1:unsafe 块是普通块的一部分,块内终止(return/break/continue/尾 loop)
    // 同样决定函数/循环体的可达性——此前漏接导致 "块内 return 是最后语句" 误报 M3017,
    // 且 loop { unsafe { break; } } 被当作必然终止(unreachable)而不是 unit。
    case 'UnsafeBlock': return blockTerminates(s.body);
    default: return false;
  }
}

// 块是否必然终止:任一语句终止(尾表达式因此不可达)→ 终止;否则看尾表达式自身是否终止。
function blockTerminates(b) {
  if (!b) return false;
  if (b.stmts.some(stmtTerminates)) return true;
  return !!(b.tail && exprTerminates(b.tail));
}

function exprTerminates(e) {
  switch (e.nt) {
    case 'LoopExpr': return !hasBreak(e.body);
    case 'BlockExpr': {
      const b = e.block;
      if (b.tail) return false;
      return b.stmts.some(stmtTerminates);
    }
    case 'If': {
      if (!e.els) return false;
      return blockOrIfTerminates(e.then) && blockOrIfTerminates(e.els);
    }
    case 'Match': {
      return e.arms.length > 0 && e.arms.every(a => armTerminates(a));
    }
    default: return false;
  }
}

function blockOrIfTerminates(x) {
  if (x.nt === 'If') return exprTerminates(x);
  const b = x;
  if (b.tail) return false;
  return b.stmts.some(stmtTerminates);
}

function armTerminates(a) {
  if (a.expr.nt === 'BlockExpr') return blockOrIfTerminates(a.expr.block);
  return false;
}

function hasBreak(block) {
  for (const s of block.stmts) {
    if (s.nt === 'Break') return true;
    if (s.nt === 'ExprStmt' && s.expr.nt === 'LoopExpr' && hasBreak(s.expr.body)) return true;
    if (s.nt === 'While' && hasBreak(s.body)) return true;
    if (s.nt === 'For' && hasBreak(s.body)) return true;
    // v0.54 审查 B1:unsafe 块内的 break 属于外层循环(块本身不建立 break 目标)
    if (s.nt === 'UnsafeBlock' && hasBreak(s.body)) return true;
  }
  if (block.tail && block.tail.nt === 'LoopExpr' && hasBreak(block.tail.body)) return true;
  return false;
}

// ===================== 辅助 =====================

function spanKey(span) {
  if (!span) return null;
  return `${span.file ?? ''}:${span.line ?? 0}:${span.col ?? 0}`;
}

// v0.54 审查 B3:类型是否(递归地)含 Ptr 值。
// 遍历类型结构(容器元素、元组元素、结构体字段、枚举载荷);用 seen 防止递归类型
// (struct Node { next: Option[Node] })无限展开。类型参数(param/var)无法静态判定 → false,
// 调用点传入的具体实参类型由调用方负责判定。
export function typeContainsPtr(t, seen = new Set()) {
  if (!t) return false;
  switch (t.k) {
    case 'ptr': return true;
    case 'vec': case 'opt': case 'range': case 'join': return typeContainsPtr(t.el, seen);
    case 'map': return typeContainsPtr(t.kt, seen) || typeContainsPtr(t.vt, seen);
    case 'res': return typeContainsPtr(t.ok, seen) || typeContainsPtr(t.err, seen);
    case 'tuple': return (t.ts ?? []).some(x => typeContainsPtr(x, seen));
    case 'struct': {
      const def = t.def;
      if (!def?.fields?.length || seen.has(def)) return false;
      const tps = def.tparams ?? [];
      const sub = new Map(tps.map((n, i) => [n, t.targs?.[i] ?? { k: 'param', name: n }]));
      const seen2 = new Set(seen).add(def);
      return def.fields.some(f => f.rtype && typeContainsPtr(substTypes(f.rtype, tps, sub), seen2));
    }
    case 'enum': {
      const def = t.def;
      if (!def?.variants?.length || seen.has(def)) return false;
      const tps = def.tparams ?? [];
      const sub = new Map(tps.map((n, i) => [n, t.targs?.[i] ?? { k: 'param', name: n }]));
      const seen2 = new Set(seen).add(def);
      return def.variants.some(v => (v.rtypes ?? []).some(x => typeContainsPtr(substTypes(x, tps, sub), seen2)));
    }
    default: return false;
  }
}

// v0.87(ADR-009 S2):类型是否(递归地)含 Slice 视图——块内线性逃逸门禁用(仿 typeContainsPtr
// 模式,v0.54 审查 B3 先例)。Slice 只能由 view() 就地创建,任何"含 Slice"的实参/载荷/返回
// 面都是逃逸面 → M3051。泛型参数/推断变量无法静态判定 → false,调用点以实参类型判定。
export function typeContainsSlice(t, seen = new Set()) {
  if (!t) return false;
  switch (t.k) {
    case 'slice': return true;
    case 'vec': case 'opt': case 'range': case 'join': case 'ptr': return typeContainsSlice(t.el, seen);
    case 'map': return typeContainsSlice(t.kt, seen) || typeContainsSlice(t.vt, seen);
    case 'res': return typeContainsSlice(t.ok, seen) || typeContainsSlice(t.err, seen);
    case 'tuple': return (t.ts ?? []).some(x => typeContainsSlice(x, seen));
    case 'struct': {
      const def = t.def;
      if (!def?.fields?.length || seen.has(def)) return false;
      const tps = def.tparams ?? [];
      const sub = new Map(tps.map((n, i) => [n, t.targs?.[i] ?? { k: 'param', name: n }]));
      const seen2 = new Set(seen).add(def);
      return def.fields.some(f => f.rtype && typeContainsSlice(substTypes(f.rtype, tps, sub), seen2));
    }
    case 'enum': {
      const def = t.def;
      if (!def?.variants?.length || seen.has(def)) return false;
      const tps = def.tparams ?? [];
      const sub = new Map(tps.map((n, i) => [n, t.targs?.[i] ?? { k: 'param', name: n }]));
      const seen2 = new Set(seen).add(def);
      return def.variants.some(v => (v.rtypes ?? []).some(x => typeContainsSlice(substTypes(x, tps, sub), seen2)));
    }
    default: return false;
  }
}

// v0.61(ADR-002):类型是否(递归地)含 Untrusted 标签——debug 禁面用(实参"含"
// Untrusted 即拒,容器/struct/Result 载荷不算逃逸)。泛型参数/推断变量无法静态判定 → false。
export function typeContainsUntrusted(t, seen = new Set()) {
  if (!t) return false;
  switch (t.k) {
    case 'untrusted': return true;
    case 'vec': case 'opt': case 'range': case 'join': return typeContainsUntrusted(t.el, seen);
    case 'map': return typeContainsUntrusted(t.kt, seen) || typeContainsUntrusted(t.vt, seen);
    case 'res': return typeContainsUntrusted(t.ok, seen) || typeContainsUntrusted(t.err, seen);
    case 'tuple': return (t.ts ?? []).some(x => typeContainsUntrusted(x, seen));
    case 'struct': {
      const def = t.def;
      if (!def?.fields?.length || seen.has(def)) return false;
      const tps = def.tparams ?? [];
      const sub = new Map(tps.map((n, i) => [n, t.targs?.[i] ?? { k: 'param', name: n }]));
      const seen2 = new Set(seen).add(def);
      return def.fields.some(f => f.rtype && typeContainsUntrusted(substTypes(f.rtype, tps, sub), seen2));
    }
    case 'enum': {
      const def = t.def;
      if (!def?.variants?.length || seen.has(def)) return false;
      const tps = def.tparams ?? [];
      const sub = new Map(tps.map((n, i) => [n, t.targs?.[i] ?? { k: 'param', name: n }]));
      const seen2 = new Set(seen).add(def);
      return def.variants.some(v => (v.rtypes ?? []).some(x => typeContainsUntrusted(substTypes(x, tps, sub), seen2)));
    }
    default: return false;
  }
}

// v0.61(ADR-002):深层解析推断变量(有绑定则落定)。callCtor 此前只对返回类型做
// 顶层 resolveT,载荷 var 未落定即外流——Option/Result 的污点载荷会以"未知 var"
// 逃过 sink/禁面检查。构造器自身的 tvar 在本次调用内已由实参绑定,此处按绑定落定。
function deepResolveT(t, binds, depth = 0) {
  if (!t || depth > 64) return t;
  switch (t.k) {
    case 'var': return deepResolveT(resolveT(t, binds), binds, depth + 1);
    case 'vec': return mkVec(deepResolveT(t.el, binds, depth + 1));
    case 'opt': return mkOpt(deepResolveT(t.el, binds, depth + 1));
    case 'res': return mkRes(deepResolveT(t.ok, binds, depth + 1), deepResolveT(t.err, binds, depth + 1));
    case 'map': return mkMap(deepResolveT(t.kt, binds, depth + 1), deepResolveT(t.vt, binds, depth + 1));
    case 'tuple': return mkTuple(t.ts.map(x => deepResolveT(x, binds, depth + 1)));
    case 'untrusted': return mkUntrusted(deepResolveT(t.el, binds, depth + 1));
    case 'future': return mkFuture(deepResolveT(t.el, binds, depth + 1)); // v1.20.0 async
    case 'ptr': return mkPtr(deepResolveT(t.el, binds, depth + 1), t.mut);
    case 'range': return mkRange(deepResolveT(t.el, binds, depth + 1));
    case 'join': return mkJoin(deepResolveT(t.el, binds, depth + 1));
    case 'struct': case 'enum': return { ...t, targs: (t.targs ?? []).map(x => deepResolveT(x, binds, depth + 1)) };
    default: return t;
  }
}

export function substTypes(t, tparams, sub) {
  if (!tparams?.length) return t;
  const isMap = !(sub instanceof Array);
  function go(t) {
    if (!t) return t;
    if (t.k === 'param') {
      if (isMap) return sub.get(t.name) ?? t;
      const i = tparams.indexOf(t.name);
      return sub[i] ?? t;
    }
    switch (t.k) {
      case 'vec': return mkVec(go(t.el));
      case 'ptr': return mkPtr(go(t.el), t.mut); // v0.54
      case 'untrusted': return mkUntrusted(go(t.el)); // v0.61(ADR-002)
      case 'future': return mkFuture(go(t.el)); // v1.20.0:泛型 async fn(Future[T])的返回类型代换
      case 'map': return mkMap(go(t.kt), go(t.vt));
      case 'opt': return mkOpt(go(t.el));
      case 'res': return mkRes(go(t.ok), go(t.err));
      case 'tuple': return mkTuple(t.ts.map(go));
      case 'fn': return mkFn(t.ps.map(go), go(t.ret));
      case 'range': return mkRange(go(t.el));
      case 'struct': case 'enum': return { ...t, targs: (t.targs ?? []).map(go) };
      default: return t;
    }
  }
  return go(t);
}

function sameIntType(a, b) { return a.bits === b.bits && a.signed === b.signed; }

export function intFits(v, bits, signed) {
  if (signed) return v >= -(1n << BigInt(bits - 1)) && v < (1n << BigInt(bits - 1));
  return v >= 0n && v < (1n << BigInt(bits));
}

function intLitFits(e, t) { return intFits(e.v, t.bits, t.signed); }

function nearest(name, candidates) {
  let best = null, bestD = 3;
  for (const c of candidates) {
    const d = levenshtein(name, c);
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}

// v0.67(plan §4.6.7 切口 3):M3015 的 nearest 后缀——方法表内存在编辑距离 ≤2 的近名
// 时追加"最接近的方法是"(措辞/阈值与 M3001 的 nearest 口径同源:同款 nearest(),
// bestD 起点 3 即 ≤2;快照 e06/走查 setx:全表列齐但不说"最接近的是 set")。
// 无近名返回空串,维持全表现状;opt/res/ptr 等小方法集后置不动(§4.7.2 范围界定)。
// v0.80(fix 扩面):nearest 结果单一来源化——suffix(消息)与 near(fix 处方)由同一
// methodNearFix 产出,消息建议与结构化 fix 恒一致(快照 f03 教训:二者必须同源)。
function methodNearFix(name, table) {
  const near = table && table.length ? nearest(name, table) : null;
  return { near, suffix: near ? `;最接近的方法是 "${near}"` : '' };
}
function methodNearSuffix(name, table) {
  return methodNearFix(name, table).suffix;
}

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[m][n];
}

// ===================== v1.20.0(plan §16.4 R4 / ADR-027 §7.2.2):挂起点集合静态导出 =====================
// 纯函数:输入 checker.run() 的结果(只读 modules/program),输出**确定性**的挂起点列表。
// 判据逐字来自 ADR-027 §7.2.2:源码中**每一处 `await`** 与**每个 `async fn` 的返回**均计入
// 挂起点集合,与 future 是否已完成无关(v1 全就绪也不得从集合里删除该点)。因此:
//   · 每处 Await 表达式节点 → { kind: 'await' }
//   · 每个 async 函数声明   → { kind: 'async-return' }(含块级本地 async fn;
//                             span 取声明起点,即 `async` 关键字)
// 顺序 = 源码遍历序(modules 入栈序 × items 声明序 × 函数体内序遍历序;遍历器按 AST 键插入
// 序,确定性)。不排序、不哈希:**同一程序两次调用逐元素相同** —— W3-A 的静态契约断言据此
// 可复现。本函数不改任何既有检查逻辑:checker.run() 自身不调用它(零回归面),只在外部按需调用。
export function collectSuspendPoints(check) {
  const out = [];
  const seen = new Set(); // AST 节点身份去重(同一节点不经两条引用被计两次)
  const at = (span, mod) => ({
    file: span?.file ?? mod?.file ?? null,
    line: span?.line ?? null,
    col: span?.col ?? null,
  });
  const walk = (node, mod, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 4000) return;
    if (Array.isArray(node)) { for (const x of node) walk(x, mod, depth + 1); return; }
    if (seen.has(node)) return;
    seen.add(node);
    if (node.nt === 'Await') out.push({ ...at(node.span, mod), kind: 'await' });
    if (node.nt === 'FnDecl') {
      // async fn 的**返回**本身是一个挂起点:先记声明,再下钻体(声明序 → 体内 await 序)
      if (node.async === true) out.push({ ...at(node.span, mod), kind: 'async-return' });
      walk(node.body, mod, depth + 1);
      return;
    }
    for (const k of Object.keys(node)) {
      if (k === 'span' || k === 'docs') continue;
      walk(node[k], mod, depth + 1);
    }
  };
  for (const mod of check?.modules ?? []) walk(mod.program, mod, 0);
  return out;
}
