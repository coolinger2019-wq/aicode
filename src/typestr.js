// src/typestr.js — P2-1b-1:类型核(构造器/常量/推理变量)与 typeStr 渲染叶子。
// 从 src/checker.js 原样迁出,零 import(无 diag/parser/prover 依赖);
// src/stdmeta.js 与 src/checker.js 均从此导入(checker 并重导出旧公共名,保持对象/函数同一引用)。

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

// P4-2(内存切片):binds 可为 null/undefined = 无绑定(与空 Map 读语义等价:resolveT 只读)。
// 调用方传真实 Map 仍完全兼容;unify/checkBinaryOp 等写绑定路径继续要求真实 Map。
export function resolveT(t, binds) {
  if (binds) {
    while (t && t.k === 'var' && binds.has(t.id)) t = binds.get(t.id);
  }
  return t;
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
