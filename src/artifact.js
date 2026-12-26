// src/artifact.js — 字节码产物序列化(v0.39 真 AOT 第一块)
//
// 背景:v0.38 的 dist 只含明文源码 + launcher(运行时才编译)——那不是编译产物。
// 本模块把编译好的字节码(函数指令流/常量池/span 表/wasm 分层)序列化为 JSON,
// 加载端跳过 Checker 与编译器直接执行。
//
// 适用范围(明确边界,超出即拒绝而非静默降级):
//   - 单模块、无 spawn/spawn_all(子任务 worker 从源码编译)
//   - 无用户 trait/impl 方法分发(methodImpls 为空)
//   - 树引擎(--tree)不支持产物加载(树引擎需要完整 AST)
import * as path from 'node:path';
import { vToWire, wireToV, isWireFloatValue, isWireKeyTag } from './interp.js';
// v0.64(#56/S14):操作码集合取自 compiler.js 的 OP(单一事实来源)——artifact.js 只在
// 产物加载路径被引用(vm.js/bin/ming.js 均已加载 compiler),无新增加载开销,无循环导入。
import { OP } from './compiler.js';

export const ARTIFACT_FORMAT = 'ming-bytecode';
export const ARTIFACT_VERSION = 3; // v0.94:float wire 无损编码(-0/±Inf/NaN 白名单字符串 + bits);v2 产物仍可读(版本检查接受 2/3)

// 常量池条目可能是带 __tag 的编译器内部包装(str 键/匹配模式/数组等),
// vToWire 只认 V 值 → 包装层单独编码为 {w:'tag',k,v}(v 本身为 JSON 安全的普通数据)
function minimalDef(d) {
  if (!d || typeof d !== 'object') return d;
  return { nt: d.nt, name: d.name };
}
function stripWireAst(x) {
  if (Array.isArray(x)) return x.map(stripWireAst);
  if (x && typeof x === 'object') {
    const o = {};
    for (const [k, val] of Object.entries(x)) {
      if (k === 'span' || k === 'docs' || k === 'nameSpan' || k === 'mod' || k === 'entry') continue;
      if (k === 'def') { o.def = minimalDef(val); continue; }
      o[k] = stripWireAst(val);
    }
    return o;
  }
  return x;
}
function taggedToWire(kind, v) {
  // v0.88(§4.13.7 四边界):structspec 附带字段规格树(normSpec,纯数据)——AOT
  // MAKESTRUCT ctor 归一依赖;缺省 null(旧产物兼容,ctor 不归一)。'spec'/'specarr'
  // 规格条目走默认 stripWireAst 透传(规格树无 span/def 等剥离键;v0.89 扩展的
  // {kt,vt}/{fn:{ret}} 形态同为纯数据)。
  // v0.89(§4.13.7):enumspec 附带逐 payload 归一规格(normSpecs,纯数据数组)——AOT
  // MAKEENUM 构造归一依赖;缺省 undefined(无窄型 payload 形态,旧产物兼容)。
  if (kind === 'structspec' && v && typeof v === 'object') return { names: v.names, def: minimalDef(v.def), normSpec: v.normSpec ?? null };
  if (kind === 'enumspec' && v && typeof v === 'object') {
    const w = { def: typeof v.def === 'string' ? v.def : minimalDef(v.def), tag: v.tag };
    if (v.normSpecs) w.normSpecs = v.normSpecs;
    return w;
  }
  return stripWireAst(v);
}
function poolItemToWire(v) {
  if (v && typeof v === 'object' && v.__tag) return { w: 'tag', k: v.__tag, v: taggedToWire(v.__tag, v.v) };
  return vToWire(v);
}
function poolItemFromWire(w) {
  if (w && typeof w === 'object' && w.w === 'tag') return { __tag: w.k, v: w.v };
  return wireToV(w);
}

// v0.51.2:类型 -> 纯 wire 描述(只保留运行时需要的判别字段;剥离 mod/entry/decl 反向引用,
// 避免 BigInt 序列化失败与源码 AST 泄漏)
function typeToWire(t) {
  if (!t || typeof t !== 'object') return null;
  switch (t.k) {
    case 'int': return { k: 'int', bits: t.bits, signed: !!t.signed };
    case 'float': return { k: 'float', bits: t.bits };
    case 'bool': case 'str': case 'unit': case 'never': case 'selftype': return { k: t.k };
    case 'param': return { k: 'param', name: t.name };
    case 'vec': return { k: 'vec', el: typeToWire(t.el) };
    case 'map': return { k: 'map', kt: typeToWire(t.kt), vt: typeToWire(t.vt) };
    case 'opt': return { k: 'opt', el: typeToWire(t.el) };
    case 'res': return { k: 'res', ok: typeToWire(t.ok), err: typeToWire(t.err) };
    case 'tuple': return { k: 'tuple', ts: (t.ts ?? []).map(typeToWire) };
    case 'fn': return { k: 'fn', ps: (t.ps ?? []).map(typeToWire), ret: typeToWire(t.ret), effects: [...(t.effects ?? [])] };
    case 'range': return { k: 'range', el: typeToWire(t.el) };
    case 'join': return { k: 'join', el: typeToWire(t.el) };
    case 'struct': case 'enum': return { k: t.k, name: t.name, ...(Array.isArray(t.targs) && t.targs.length ? { targs: t.targs.map(typeToWire) } : {}) };
    default: return { k: t.k, ...(t.name ? { name: t.name } : {}) };
  }
}
// v1.9.x batch 2(ADR-021 §5 wire 收口):checker sig.effectParams(Map<'fs', string[]>,
// 非枚举挂载)→ wire 纯对象 { fs: ["模式", ...] }。仅当存在非空参数集时返回(空集/裸 fs
// 不写字段——既有无参/裸效果程序产物 JSON 字节零变化,v109 门禁与 tools 缓存零校准)。
function effectParamsToWire(sig, decl) {
  const ep = sig?.effectParams;
  if (!ep || typeof ep.entries !== 'function') return undefined;
  // v1.11.0(ADR-022 batch 3):三域泛化——每域独立判定裸 dominates(该域声明含裸节点 =
  // 无界,该域省略,产物按 effects 名单还原裸语义,与源码一致);非裸域全写入,
  // **空数组照写**(exec(allow = []) = 全拒语义,省略即 fail-open 边角——v1.11.0 收口)。
  const bare = declBareDomains(decl);
  const out = {};
  let n = 0;
  for (const [k, arr] of ep.entries()) {
    if (bare.has(k)) continue; // 该域裸 dominates → 省略(产物按名单还原无界)
    if (!Array.isArray(arr)) continue;
    out[k] = arr.slice();
    n++;
  }
  return n > 0 ? out : undefined;
}

// 声明 AST 的逐域裸 dominates 集(ADR-022 batch 3 泛化,自 declHasBareFs):
// fs 裸节点(e.param 缺)/net·exec 裸节点(e.params 缺)/裸 proc 节点(exec 域无界——
// exec 是 proc 域参数化拼写,proc 恒裸形态)。返回 Set(省略域)。
function declBareDomains(decl) {
  const bare = new Set();
  const effects = decl?.effects;
  if (!Array.isArray(effects)) return bare;
  for (const e of effects) {
    if (!e) continue;
    if (e.name === 'fs') {
      const raw = e.params ?? e.patterns ?? e.args ?? e.param ?? e.arg;
      if (raw === undefined || raw === null) bare.add('fs');
    } else if (e.name === 'net' || e.name === 'exec') {
      if (!e.params || typeof e.params !== 'object') bare.add(e.name);
    } else if (e.name === 'proc') {
      bare.add('exec'); // 裸 proc ≡ 裸 exec(域别名,ADR-022 §3)
    }
  }
  return bare;
}

// 声明 AST 是否含裸 fs 节点(`with fs` 无参;节点形态 {name, span, param?},兼容读取链
// 与 interp fsAuthOfEffects 同款)。裸 fs 混列(如 `with fs, fs("a/")`)时声明序裸 dominates
// = 帧授权无界(interp 运行时口径);此形态不写 effectParams,产物侧按 effects 名单
// ('fs')还原为裸 fs 无界语义——源码/产物双模式一致,不引入"产物更严"的假差。
function sigToWire(sig, decl) {
  const w = {
    params: (sig.params ?? []).map(p => ({ name: p.name, mut: !!p.mut, type: typeToWire(p.type) })),
    ret: typeToWire(sig.ret),
    effects: [...(sig.effects ?? [])],
  };
  // v1.9.x batch 2(ADR-021 §5 wire 收口):effectParams 以可枚举字段进 sig wire——仅当
  // fn 声明了参数化 fs 且声明中无裸 fs 节点(见 declBareDomains;additive 字段,缺失 =
  // 无参数化 = 既有语义,旧产物照常加载零破坏)。
  const ep = effectParamsToWire(sig, decl);
  if (ep) w.effectParams = ep;
  return w;
}
function sigFromWire(w) {
  const sig = {
    params: (w?.params ?? []).map(p => ({ name: p.name, mut: !!p.mut, type: p.type })),
    ret: w?.ret ?? { k: 'unit' },
    effects: new Set(w?.effects ?? []),
  };
  // v1.9.x batch 2(ADR-021 §5 wire 收口):effectParams 还原为 Map 并按 checker 形态
  // 非枚举挂载(fsAuthOfSig 经属性读取消费;非枚举 = sig 整对象 JSON 序列化/日志不泄
  // 字段,与 checker defineProperty 先例同口径)。形态合法性已由 validateArtifact 前置
  // 把关,这里只做结构性防御(非对象/值非数组跳过 → 退化 effects 名单语义)。
  const ep = w?.effectParams;
  if (ep && typeof ep === 'object' && !Array.isArray(ep)) {
    const m = new Map();
    for (const k of Object.keys(ep)) {
      if (Array.isArray(ep[k])) m.set(k, ep[k].slice());
    }
    if (m.size > 0) Object.defineProperty(sig, 'effectParams', { value: m, configurable: true, writable: true });
  }
  return sig;
}

// 编译产物 → JSON 可序列化对象
export function serializeArtifact(compiled, opts = {}) {
  const relFile = (f) => {
    if (!f) return f;
    if (opts.baseDir) {
      const r = path.relative(opts.baseDir, f);
      return r.startsWith('..') ? path.basename(f) : r.split(path.sep).join('/');
    }
    return path.basename(f);
  };
  if (compiled.methodImpls && compiled.methodImpls.size > 0) {
    throw new Error('AOT 产物暂不支持用户 trait/impl 方法分发(请用 --with-source 源码模式)');
  }
  const functions = compiled.functions.map((f, i) => {
    if (!f) throw new Error(`AOT 序列化:函数 #${i} 为空`);
    if (!f.entry?.sig) throw new Error(`AOT 序列化:函数 ${f.name} 缺少签名`);
    return {
      name: f.name,
      nParams: f.nParams,
      nLocals: f.nLocals,
      local: !!f.local,
      modFile: relFile(f.modFile), // 项目内相对路径:不泄漏绝对路径
      code: f.code.flat(), // [op,a,b,c,spanIdx] × n → 扁平数字数组
      sig: sigToWire(f.entry.sig, f.entry.decl),
      // v1.9.x batch 2(ADR-021 §5 wire 收口):本地函数帧授权(fsAuth)随产物携带——
      // 仅本地函数且声明了 fs 时写入(裸 fs = null/参数化 = 模式数组;未声明 = 不写字段,
      // 既有产物字节零变化)。模块 fn 的授权经 sig.effectParams(上方 sigToWire)。
      ...(f.fsAuth !== undefined ? { fsAuth: f.fsAuth } : {}),
      ...(f.netAuth !== undefined ? { netAuth: f.netAuth } : {}),
      ...(f.execAuth !== undefined ? { execAuth: f.execAuth } : {}),
    };
  });
  return {
    format: ARTIFACT_FORMAT,
    version: ARTIFACT_VERSION,
    builtBy: null, // bin/ming.js 填充版本号
    functions,
    pool: compiled.pool.map(poolItemToWire),
    spans: compiled.spans.map(sp => sp ? { ...sp, file: relFile(sp.file) } : sp),
    // #77(v1.27.2):模块 const 运行时物化计费事件(additive 可选;无分配 const/旧产物缺省
    // → 旧行为)。span.file 与 spans 同口径相对化,保持产物可移植/确定性。
    ...(compiled.constBilling && Array.isArray(compiled.constBilling.byPool) && compiled.constBilling.byPool.length > 0
      ? {
          constBilling: {
            byPool: compiled.constBilling.byPool.map((ent) => ({
              pool: ent.pool,
              events: ent.events.map((ev) => ({
                owner: ev.owner,
                n: ev.n,
                span: ev.span ? { ...ev.span, file: relFile(ev.span.file) } : null,
              })),
            })),
          },
        }
      : {}),
    mainFnIdx: compiled.mainFnIdx,
    wasm: compiled.wasm
      ? {
          bytes: Buffer.from(compiled.wasm.bytes).toString('base64'),
          eligible: [...compiled.wasm.eligible.entries()], // [[fnIdx, {exportName,nParams}], ...]
          strConsts: compiled.wasm.strConsts ?? [],
        }
      : null,
  };
}

// v0.64(#56/S14,plan §4.5.1):反序列化后置结构校验。实测四种损坏形态失败不一致
// (mainFnIdx 越界/functions=[] → raw TypeError(vm 直接下标访问 undefined)exit 1;
// mainFnIdx=-1 → M3023 exit 101;坏 opcode → M4001 exit 101)——现统一走"不是 Ming
// 字节码产物"稳定诊断通道(exit 1,Error 文案带具体原因;零新增 M 码,复用 :132 既有通道)。
// 校验面 = 运行时被直接下标访问的全部表(任一失败即拒,不再进 VM):
//   - functions 非空数组,每函数 code 长度为 5 的倍数(指令五元组 [op,a,b,c,spanIdx]);
//   - mainFnIdx 为整数且 ∈ [0, functions.length);
//   - pool / spans 为数组;每指令 op ∈ OP(compiler.js 单一事实来源);
//   - spanIdx ∈ [0, spans.length);池下标操作数 ∈ [0, pool.length);
//   - 函数下标操作数(CLOSURE/LDFN)与 wasm.eligible 键 ∈ [0, functions.length);
//   - 跳转目标(JUMP/JUMPFALSE/JUMPNONE/ITERNEXT)∈ [0, 指令数)。
// 残留(接受):LD/ST/SET/ADDI 的局部槽下标、BINSET2 打包操作数不做界校验(语义按
// kind 分派,界信息需随函数携带;损坏该面仍可能运行期失败,但不在 S14 四形态)。
function validateArtifact(a) {
  const bad = (reason) => { throw new Error(`不是 Ming 字节码产物: ${reason}`); };
  const int = (x) => typeof x === 'number' && Number.isInteger(x);
  const desc = (x) => (x === undefined ? '缺失' : Array.isArray(x) ? '空数组' : typeof x);
  if (!Array.isArray(a.functions) || a.functions.length === 0) {
    bad(`functions 必须是非空数组(实际 ${desc(a.functions)})`);
  }
  if (!Array.isArray(a.pool)) bad(`pool 必须是数组(实际 ${desc(a.pool)})`);
  if (!Array.isArray(a.spans)) bad(`spans 必须是数组(实际 ${desc(a.spans)})`);
  const nFns = a.functions.length;
  if (!int(a.mainFnIdx) || a.mainFnIdx < 0 || a.mainFnIdx >= nFns) {
    bad(`mainFnIdx 越界(${a.mainFnIdx},functions=${nFns})`);
  }
  // v0.94(O1 审查 B1):wire 值类型校验。float 的 v 必须是 number 或白名单字符串
  // ('NaN'/'Infinity'/'-Infinity'/'-0')——null 必拒(旧损坏产物:JSON.stringify 把
  // Infinity/NaN 写成 null 的形态,运行期曾静默变成 0);bits 缺省 64,出现时必须
  // 是 32/64。容器递归校验(vec/map/opt/res/tuple);'tag' 包装与 'json' 载荷是普通
  // 数据,不在此面。
  const checkWire = (w, at) => {
    if (!w || typeof w !== 'object' || Array.isArray(w)) bad(`非法 wire 值(${at})`);
    switch (w.w) {
      case 'float':
        if (!isWireFloatValue(w.v)) bad(`非法 float wire 值 ${JSON.stringify(w.v)}(${at})`);
        if (w.bits !== undefined && w.bits !== 32 && w.bits !== 64) bad(`非法 float 位宽 ${JSON.stringify(w.bits)}(${at})`);
        return;
      case 'vec':
        if (!Array.isArray(w.a)) bad(`vec wire 缺少元素数组(${at})`);
        w.a.forEach((x, i) => checkWire(x, `${at}.a[${i}]`));
        return;
      case 'map':
        if (!Array.isArray(w.e)) bad(`map wire 缺少条目数组(${at})`);
        w.e.forEach((pair, i) => {
          if (!Array.isArray(pair) || pair.length !== 2) bad(`map wire 条目非二元组(${at}.e[${i}])`);
          checkWire(pair[0], `${at}.e[${i}].k`);
          checkWire(pair[1], `${at}.e[${i}].v`);
        });
        // R2(v1.27.2):可选键标签 kt(旧产物缺省 = 旧启发式行为);出现则必须是合法标签。
        if (w.kt !== undefined && !isWireKeyTag(w.kt)) bad(`非法 map 键标签 ${JSON.stringify(w.kt)}(${at})`);
        return;
      case 'opt': case 'res':
        if (w.v !== null && w.v !== undefined) checkWire(w.v, `${at}.v`);
        return;
      case 'tuple':
        if (!Array.isArray(w.a)) bad(`tuple wire 缺少元素数组(${at})`);
        w.a.forEach((x, i) => checkWire(x, `${at}.a[${i}]`));
        return;
      case 'int': case 'bool': case 'str': case 'unit': case 'json': case 'tag':
        return;
      default:
        bad(`未知 wire 类型 ${JSON.stringify(w.w)}(${at})`);
    }
  };
  for (let pi = 0; pi < a.pool.length; pi++) checkWire(a.pool[pi], `池条目 #${pi}`);
  // #77(v1.27.2):可选 constBilling(旧产物缺失 = 旧行为,接受)。出现则须满足运行时重放
  // 形状:byPool 非空条目 { pool(池下标合法且唯一), events(非空数组,每项 owner 非负整数、
  // n 正整数、span 为 null 或 {file:string|null, line/col 整数}) }。损坏统一稳定诊断族。
  if (a.constBilling !== undefined) {
    const cb = a.constBilling;
    if (!cb || typeof cb !== 'object' || Array.isArray(cb)) bad(`constBilling 必须是对象(实际 ${desc(cb)})`);
    if (!Array.isArray(cb.byPool)) bad(`constBilling.byPool 必须是数组(实际 ${desc(cb.byPool)})`);
    const seenPools = new Set();
    cb.byPool.forEach((ent, i) => {
      const at = `constBilling.byPool[${i}]`;
      if (!ent || typeof ent !== 'object' || Array.isArray(ent)) bad(`${at} 必须是对象`);
      if (!int(ent.pool) || ent.pool < 0 || ent.pool >= a.pool.length) bad(`${at}.pool 越界或非法(${ent.pool},pool=${a.pool.length})`);
      if (seenPools.has(ent.pool)) bad(`${at}.pool 重复(${ent.pool})`);
      seenPools.add(ent.pool);
      if (!Array.isArray(ent.events) || ent.events.length === 0) bad(`${at}.events 必须是非空数组`);
      ent.events.forEach((ev, j) => {
        const eat = `${at}.events[${j}]`;
        if (!ev || typeof ev !== 'object' || Array.isArray(ev)) bad(`${eat} 必须是对象`);
        if (!int(ev.owner) || ev.owner < 0) bad(`${eat}.owner 必须是非负整数`);
        if (!int(ev.n) || ev.n <= 0) bad(`${eat}.n 必须是正整数`);
        if (ev.span !== null) {
          const sp = ev.span;
          if (!sp || typeof sp !== 'object' || Array.isArray(sp)) bad(`${eat}.span 必须是对象或 null`);
          if (sp.file !== null && typeof sp.file !== 'string') bad(`${eat}.span.file 必须是字符串或 null`);
          if (!int(sp.line) || !int(sp.col)) bad(`${eat}.span.line/col 必须是整数`);
        }
      });
    });
  }
  const opSet = new Set(Object.values(OP));
  const poolSlot = new Map([ // 操作数是常量池下标的指令(口径 = compiler.js OP 注释与发射点)
    [OP.CONST, 1], [OP.GETFIELD, 1], [OP.SETFIELD, 1], [OP.CALLMETHOD, 1],
    [OP.CLOSURE, 2], [OP.PATMATCH, 1], [OP.BIND, 1],
    // v0.88(审查 m1):BIND 第 5 元 c = specarr 池下标(窄型解构归一规格;0 = 无规格合法)
    [OP.BIND, 3], [OP.MAKESTRUCT, 1],
    [OP.MAKEENUM, 1], [OP.CAST, 1], [OP.BINSETI, 2],
    // v0.88(§4.13.7 四边界):ST/SET c 操作数 = 归一规格池下标(v0.87 起;此前未校验,
    // 现补齐界检查——0 = 无规格合法,非 0 必须 ∈ [0, pool.length))。
    [OP.ST, 3], [OP.SET, 3],
  ]);
  const jumpSlot = new Map([ // 操作数是跳转目标(指令下标)的指令
    [OP.JUMP, 1], [OP.JUMPFALSE, 1], [OP.JUMPNONE, 1], [OP.ITERNEXT, 1],
  ]);
  for (let fi = 0; fi < nFns; fi++) {
    const f = a.functions[fi];
    const fname = f && typeof f.name === 'string' ? `"${f.name}"` : `#${fi}`;
    if (!f || typeof f !== 'object' || !Array.isArray(f.code)) bad(`函数 ${fname} 缺少 code 数组`);
    if (f.code.length % 5 !== 0) bad(`函数 ${fname} 的 code 长度不是 5 的倍数(${f.code.length})`);
    // v1.9.x batch 2(ADR-021 §5 wire 收口):新增可选字段形态校验——缺失 = 无参数化
    //(旧产物照常加载);出现但非法 = 损坏,统一进"不是 Ming 字节码产物"稳定诊断族。
    //   sig.effectParams: 纯对象,每值为非空字符串数组(checker 不产生空集);
    //   fsAuth: null(裸 fs = 无界)或非空字符串数组(参数化模式集)。
    const epW = f.sig?.effectParams;
    if (epW !== undefined) {
      if (!epW || typeof epW !== 'object' || Array.isArray(epW)) bad(`函数 ${fname} 的 effectParams 必须是对象(实际 ${desc(epW)})`);
      for (const k of Object.keys(epW)) {
        const arr = epW[k];
        if (!Array.isArray(arr) || arr.length === 0 || arr.some((s) => typeof s !== 'string')) {
          bad(`函数 ${fname} 的 effectParams.${k} 必须是非空字符串数组(实际 ${desc(arr)})`);
        }
      }
    }
    if (f.fsAuth !== undefined) {
      const fa = f.fsAuth;
      if (fa !== null && (!Array.isArray(fa) || fa.length === 0 || fa.some((s) => typeof s !== 'string'))) {
        bad(`函数 ${fname} 的 fsAuth 必须是 null(裸 fs)或非空字符串数组(实际 ${desc(fa)})`);
      }
    }
    // v1.11.0(ADR-022 batch 3):netAuth/execAuth 同形态校验(exec 空数组 = 全拒语义,合法)。
    for (const dom of ['netAuth', 'execAuth']) {
      if (f[dom] !== undefined) {
        const da = f[dom];
        if (da !== null && (!Array.isArray(da) || da.some((s) => typeof s !== 'string'))) {
          bad(`函数 ${fname} 的 ${dom} 必须是 null(裸效果)或字符串数组(exec 空数组 = 全拒,合法;实际 ${desc(da)})`);
        }
      }
    }
    const nIns = f.code.length / 5;
    for (let k = 0; k < f.code.length; k += 5) {
      const at = `函数 ${fname} 指令 #${k / 5}`;
      const op = f.code[k];
      if (!int(op) || !opSet.has(op)) bad(`非法操作码 ${op}(${at})`);
      const si = f.code[k + 4];
      if (!int(si) || si < 0 || si >= a.spans.length) bad(`span 下标越界 ${si}(${at},spans=${a.spans.length})`);
      const ps = poolSlot.get(op);
      if (ps !== undefined) {
        const pi = f.code[k + ps];
        if (!int(pi) || pi < 0 || pi >= a.pool.length) bad(`常量池下标越界 ${pi}(${at},pool=${a.pool.length})`);
      }
      if ((op === OP.CLOSURE || op === OP.LDFN)) {
        const fj = f.code[k + 1];
        if (!int(fj) || fj < 0 || fj >= nFns) bad(`函数下标越界 ${fj}(${at},functions=${nFns})`);
      }
      const js = jumpSlot.get(op);
      if (js !== undefined) {
        const jt = f.code[k + js];
        if (!int(jt) || jt < 0 || jt >= nIns) bad(`跳转目标越界 ${jt}(${at},指令数 ${nIns})`);
      }
    }
  }
  if (a.wasm) {
    if (!Array.isArray(a.wasm.eligible)) bad(`wasm.eligible 必须是数组(实际 ${desc(a.wasm.eligible)})`);
    for (const e of a.wasm.eligible) {
      const fj = Array.isArray(e) ? e[0] : null;
      if (!int(fj) || fj < 0 || fj >= nFns) bad(`wasm eligible 函数下标越界(${fj},functions=${nFns})`);
    }
  }
}

// JSON 对象 → 运行时 compiled 形态(含最小 entry 对象)
export function deserializeArtifact(a) {
  if (!a || a.format !== ARTIFACT_FORMAT) throw new Error('不是 Ming 字节码产物');
  if (a.version !== 2 && a.version !== ARTIFACT_VERSION) throw new Error(`产物版本不支持: ${a.version}(本工具链支持 2..${ARTIFACT_VERSION})`);
  validateArtifact(a);
  const functions = a.functions.map((f) => {
    const code = [];
    for (let k = 0; k + 4 < f.code.length; k += 5) {
      code.push([f.code[k], f.code[k + 1], f.code[k + 2], f.code[k + 3], f.code[k + 4]]);
    }
    return {
      name: f.name,
      nParams: f.nParams,
      nLocals: f.nLocals,
      local: !!f.local,
      modFile: f.modFile,
      code,
      // v1.9.x batch 2(ADR-021 §5 wire 收口):本地函数帧授权还原(三态见 validateArtifact
      // 注;缺失 = 旧产物,落入 vm 既有 fail-closed/透明继承分支)。非本地函数无此字段
      //(模块 fn 授权经 entry.sig.effectParams 还原,fsFrameAuth 消费)。
      ...(f.fsAuth !== undefined ? { fsAuth: f.fsAuth } : {}),
      ...(f.netAuth !== undefined ? { netAuth: f.netAuth } : {}),
      ...(f.execAuth !== undefined ? { execAuth: f.execAuth } : {}),
      entry: { kind: 'fn', sig: sigFromWire(f.sig), decl: { name: f.name, span: null }, mod: null },
    };
  });
  const entryFnIdx = new Map(functions.map((f, i) => [f.entry, i]));
  return {
    functions,
    pool: a.pool.map(poolItemFromWire),
    spans: a.spans,
    // #77(v1.27.2):还原可选 constBilling(缺失 = 旧产物无运行时物化计费)。
    ...(a.constBilling
      ? {
          constBilling: {
            byPool: a.constBilling.byPool.map((ent) => ({
              pool: ent.pool,
              events: ent.events.map((ev) => ({ owner: ev.owner, n: ev.n, span: ev.span ? { ...ev.span } : null })),
            })),
          },
        }
      : {}),
    mainFnIdx: a.mainFnIdx,
    entryFnIdx,
    methodImpls: null,
    patterns: null,
    wasm: a.wasm
      ? {
          bytes: new Uint8Array(Buffer.from(a.wasm.bytes, 'base64')),
          eligible: new Map(a.wasm.eligible),
          strConsts: a.wasm.strConsts,
        }
      : null,
  };
}

// 加载端的最小 check 兼容对象(仅满足运行时读取面:entry.items / modules / methodImpls)
export function makeCheckLike(compiled) {
  const items = new Map();
  for (const fn of compiled.functions) {
    if (!fn.local) items.set(fn.name, fn.entry);
  }
  return {
    entry: { file: '<artifact>', absPath: null, items },
    modules: [],
    diags: [],
    methodImpls: null,
  };
}
