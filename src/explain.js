// src/explain.js — 调用点可见性静态分析(plan §24 Wave 2 B1)。
//
// 纯静态:只解析源码并查询 src/stdmeta.js(STD_MODULES 重导出 + 固定元数据);
// 不执行、不写盘、不引入第三方依赖、无时间/随机/哈希序依赖(确定性输出)。
// 口径:
//   - 语法/词法错误 → {ok:false, error}(错误串含首条诊断的码与位置);
//   - Call 节点的定位 span 是「callee 首 token .. 右括号」——parser 的 Call.span
//     自身从 `(` 起锚(与 Binary/Field 同口径),这里向左补齐 callee 首 token,
//     使 `ming explain f.ming:3` 指向 `net.http_get(...)` 的调用名时也能命中;
//   - 位置 1 基;span 末端 endCol 为排他端(lexer spanFrom 口径);
//     列省略时按该行取最内层调用(嵌套深度优先,并列取源码序第一个);
//   - 解析调用点时建模词法作用域(参数/块内 let/块级本地 fn/for·while-let·match 模式):
//     局部绑定遮蔽同名 std 模块/内建/顶层 fn 时不解析为 std/builtin,返回 unresolved + note;
//   - 只有显式 `use std.<mod>`(或 as 别名)绑定与根命名空间 `std.<mod>.<fn>` 才解析为 std;
//     未导入的 `<mod>.<fn>` 不再隐式兜底。

import { parse } from './parser.js';
import { BUILTIN_FNS } from './checker.js';
import { STD_MODULES, STD_META, renderSignature, effectsOf, renderType } from './stdmeta.js';
import { sigType, effectNames } from './doc.js';

// 解析失败 → {ok:false, error}。lexer 的词法错误会抛 MingError(带 diags);
// parser 的语法错误走 diags 数组;两者统一为 {ok:false, error} 形态。
function parseSource(file, src) {
  try {
    const parsed = parse(file, src);
    if (parsed.diags && parsed.diags.length) {
      return { ok: false, error: formatParseError(parsed.diags, file) };
    }
    return { ok: true, program: parsed.program };
  } catch (e) {
    if (e && Array.isArray(e.diags) && e.diags.length) {
      return { ok: false, error: formatParseError(e.diags, file) };
    }
    return { ok: false, error: `解析失败: ${e?.message ?? e}` };
  }
}

function formatParseError(diags, file) {
  const d = diags[0];
  const sp = d?.span;
  const where = sp ? `${sp.file ?? file}:${sp.line}:${sp.col}` : file;
  const code = d?.code ? `${d.code} ` : '';
  return `语法错误 ${code}@ ${where}: ${d?.message ?? '未知解析错误'}`;
}

// 顶层 fn 签名:与 src/doc.js 的 collectDocItems 同一渲染口径(sigType + effectNames;
// async 为隐式效果,声明 effects 声明序)。用 sigType 而非 checker.typeStr 是因为
// 这里拿到的是 parser AST 类型节点,不是 checker 内部类型对象。
function fnSignature(decl) {
  const tps = decl.tparams?.length ? `[${decl.tparams.join(', ')}]` : '';
  const params = (decl.params ?? [])
    .map(p => p.self ? (p.mut ? 'mut self' : 'self') : `${p.name}: ${sigType(p.type)}`)
    .join(', ');
  const names = effectNames(decl);
  const eff = names.length ? ` with ${names.join(', ')}` : '';
  return `${decl.async ? 'async ' : ''}fn ${decl.name}${tps}(${params})${decl.ret ? ' -> ' + sigType(decl.ret) : ''}${eff}`;
}

// 宿主端口签名(与 src/doc.js 的 HostFnDecl 渲染同口径:host fn 前缀,无 with host 回显)。
function hostFnSignature(decl) {
  const params = (decl.params ?? []).map(p => `${p.name}: ${sigType(p.type)}`).join(', ');
  return `host fn ${decl.name}(${params})${decl.ret ? ' -> ' + sigType(decl.ret) : ''}`;
}

// host fn 的调用效果:host 隐含 + async(D3 调用类型 Future[T] 的必然配套;checker 同口径)。
const HOST_FN_EFFECTS = ['host', 'async'];

// 文件顶层 fn 列表(声明序)与效果(声明序;async 隐式效果按 effectNames 口径)。
export function effectsOfFile(file, src) {
  const p = parseSource(file, src);
  if (!p.ok) return { ok: false, error: p.error };
  const functions = [];
  for (const it of p.program.items) {
    if (it.nt === 'FnDecl') {
      functions.push({
        name: it.name,
        line: it.span?.line ?? 0,
        signature: fnSignature(it),
        effects: effectNames(it),
      });
    } else if (it.nt === 'HostFnDecl') {
      functions.push({
        name: it.name,
        line: it.span?.line ?? 0,
        signature: hostFnSignature(it),
        effects: HOST_FN_EFFECTS.slice(),
      });
    }
  }
  return { ok: true, functions };
}

// 通用 AST 遍历(只产出 AST 节点;跳过 span/nameSpan/docs 等非节点字段)。
function walkAst(node, fn, seen = new Set()) {
  if (Array.isArray(node)) { for (const x of node) walkAst(x, fn, seen); return; }
  if (!node || typeof node !== 'object') return;
  if (seen.has(node)) return;
  seen.add(node);
  if (typeof node.nt === 'string') fn(node);
  for (const k of Object.keys(node)) {
    if (k === 'span' || k === 'nameSpan' || k === 'docs') continue;
    const v = node[k];
    if (v && typeof v === 'object') walkAst(v, fn, seen);
  }
}

// callee 的最左首 token span(Binary/Field/Call 等节点 span 以操作符起锚,须向左下钻)。
function leftmostSpan(node) {
  let cur = node;
  for (let i = 0; cur && i < 256; i++) {
    switch (cur.nt) {
      case 'Field': cur = cur.base; continue;
      case 'Call': cur = cur.callee; continue;
      case 'Index': cur = cur.base; continue;
      case 'PostQ': cur = cur.expr; continue;
      case 'Binary': cur = cur.l; continue;
      case 'Range': cur = cur.lo; continue;
      case 'Await': if (cur.expr) { cur = cur.expr; continue; } return cur.span ?? null;
      default: return cur.span ?? null;
    }
  }
  return node?.span ?? null;
}

// 调用点完整 span:callee 首 token .. Call.span 末端(右括号后)。
function callSpan(call) {
  const head = leftmostSpan(call.callee);
  const tail = call.span;
  if (!tail) return head;
  if (!head) return tail;
  return {
    line: head.line, col: head.col,
    endLine: tail.endLine ?? tail.line, endCol: tail.endCol ?? tail.col,
  };
}

function spanSize(sp) {
  return (sp.endLine - sp.line) * 1000000 + (sp.endCol - sp.col);
}

function covers(sp, line, col) {
  if (!sp) return false;
  if (line < sp.line || line > sp.endLine) return false;
  if (col == null) return true; // 只给行:整行范围都算命中
  if (line === sp.line && col < sp.col) return false;
  if (line === sp.endLine && col >= sp.endCol) return false; // endCol 排他端(lexer spanFrom)
  return true;
}

// outer 是否严格包含 inner(两端都用排他端口径;相同 span 不算包含)。
function spanContains(outer, inner) {
  if (!outer || !inner) return false;
  if (outer.line === inner.line && outer.col === inner.col
    && outer.endLine === inner.endLine && outer.endCol === inner.endCol) return false;
  if (outer.line > inner.line || (outer.line === inner.line && outer.col > inner.col)) return false;
  if (outer.endLine < inner.endLine || (outer.endLine === inner.endLine && outer.endCol < inner.endCol)) return false;
  return true;
}

// 取 span 包含 (line, col) 的最内层 Call:
//   · 列省略时按整行取候选;嵌套深度(被多少其他候选严格包含)大者优先;
//   · 同深度(并列调用)按源码位置(line/col 升序)取第一个——不按 span 大小,
//     因为同行并列调用 `foo(1,2,3,4); bar()` 的最内层是各自本身,应取源码较前的 foo。
function locateCall(program, line, col) {
  const cands = [];
  walkAst(program, (n) => {
    if (n.nt !== 'Call') return;
    const sp = callSpan(n);
    if (covers(sp, line, col)) cands.push({ call: n, span: sp });
  });
  if (!cands.length) return null;
  for (const c of cands) {
    c.depth = 0;
    for (const o of cands) if (o !== c && spanContains(o.span, c.span)) c.depth++;
  }
  cands.sort((a, b) =>
    b.depth - a.depth
    || a.span.line - b.span.line
    || a.span.col - b.span.col
    || a.span.endLine - b.span.endLine
    || a.span.endCol - b.span.endCol
    || spanSize(a.span) - spanSize(b.span));
  return cands[0];
}

// callee 的扁平路径(Ident / Field 链);其他形态(方法接收者是表达式/调用等)→ null。
function calleePath(callee) {
  const segs = [];
  let cur = callee;
  for (let i = 0; cur && i < 64; i++) {
    if (cur.nt === 'Ident') { segs.unshift(cur.name); return segs; }
    if (cur.nt === 'Field') { segs.unshift(cur.name); cur = cur.base; continue; }
    return null;
  }
  return null;
}

// 展示用 callee 文本:路径能拼则拼,复杂接收者给 `?.name` 兜底。
function calleeLabel(callee) {
  if (!callee) return '?';
  if (callee.nt === 'Ident') return callee.name;
  if (callee.nt === 'Field') {
    const b = callee.base?.nt === 'Ident' || callee.base?.nt === 'Field' ? calleeLabel(callee.base) : '?';
    return `${b}.${callee.name}`;
  }
  return '?';
}

// ---- 词法作用域:调用点可见的局部绑定(遮蔽建模;与 checker.js 的 Scope 同口径)----
// 绑定层:vars(Set: let/const/参数/for·while-let·match 模式) + fns(Map: 块级本地 fn)。
// 同层查找 vars 先于 fns(checker lookupValue 同顺序);沿 parent 链向外。
function makeScope(parent) { return { parent, vars: new Set(), fns: new Map() }; }

function lookupValue(scope, name) {
  for (let s = scope; s; s = s.parent) {
    if (s.vars.has(name)) return { kind: 'var' };
    if (s.fns.has(name)) return { kind: 'fn', decl: s.fns.get(name) };
  }
  return null;
}

function patBinds(pat) {
  const out = [];
  const go = (p) => {
    if (!p || typeof p !== 'object') return;
    if (p.nt === 'PIdent') out.push(p.name);
    else if (p.nt === 'PTuple') for (const q of p.pats ?? []) go(q);
    else if (p.nt === 'PEnum') for (const a of p.args ?? []) go(a);
  };
  go(pat);
  return out;
}

// 找到 targetCall 节点时的词法作用域链(只走到目标调用;捕获调用点的可见局部绑定)。
// 语义要点:
//   - 块内本地 fn 是块级条目:整块预登记(含声明之前、兄弟本地 fn 相互可见);
//   - 本地 fn 体是隔离帧:仅形参 + 同块兄弟本地 fn + 模块项,不捕获外层局部变量
//     (checker #44/checkLocalFnBody 口径);
//   - let 绑定在初始化表达式之后生效;for/while-let/match/参数在各自体内生效;
//   - lambda 闭合捕获外层(新子作用域)。
function findCallScope(program, targetCall) {
  let hit = false;
  let foundScope = null;
  const visit = (node, scope) => {
    if (hit || node == null) return;
    if (Array.isArray(node)) {
      for (const x of node) { visit(x, scope); if (hit) return; }
      return;
    }
    if (typeof node !== 'object') return;
    // parser 的若干包装对象没有 nt(StructLit 字段 {name,value,span}、MapLit 条目 {k,v,span}、
    // StrLit 插值 {expr} 等):不能直接跳过,否则其中的调用会丢失所在词法作用域。
    if (typeof node.nt !== 'string') { visitChildren(node, scope); return; }
    if (node === targetCall) { hit = true; foundScope = scope; return; }
    switch (node.nt) {
      case 'FnDecl':
      case 'HostFnDecl':
        visitFn(node, null, false);
        return;
      case 'ImplDecl':
        for (const m of node.methods ?? []) { visitFn(m, null, false); if (hit) return; }
        return;
      case 'TestDecl':
        visitBlock(node.body, null);
        return;
      case 'FnStmt':
        visitFn(node.decl, scope, true);
        return;
      case 'Lambda': {
        const s = makeScope(scope);
        for (const p of node.params ?? []) if (p.name) s.vars.add(p.name);
        if (node.body?.nt === 'Block') visitBlock(node.body, s);
        else visit(node.body, s);
        return;
      }
      case 'Block': visitBlock(node, scope); return;
      case 'BlockExpr': visitBlock(node.block, scope); return;
      case 'If':
        visit(node.cond, scope);
        if (hit) return;
        visitBlock(node.then, scope);
        if (hit) return;
        if (node.els) {
          if (node.els.nt === 'If') visit(node.els, scope);
          else visitBlock(node.els, scope);
        }
        return;
      case 'Match':
        visit(node.scrutinee, scope);
        if (hit) return;
        for (const arm of node.arms ?? []) {
          const armScope = makeScope(scope);
          for (const n of patBinds(arm.pat)) armScope.vars.add(n);
          if (arm.guard) { visit(arm.guard, armScope); if (hit) return; }
          visit(arm.expr, armScope);
          if (hit) return;
        }
        return;
      case 'For':
        visit(node.iter, scope);
        if (!hit) visitBlock(node.body, scope, patBinds(node.pat));
        return;
      case 'WhileLet':
        visit(node.expr, scope);
        if (!hit) visitBlock(node.body, scope, patBinds(node.pat));
        return;
      case 'While':
        visit(node.cond, scope);
        if (!hit) visitBlock(node.body, scope);
        return;
      case 'Loop':
      case 'UnsafeBlock':
      case 'SyncScopeBlock':
        visitBlock(node.body, scope);
        return;
      case 'AsmBlock':
        for (const iv of node.ins ?? []) { visit(iv.value, scope); if (hit) return; }
        return;
      case 'Let':
        visit(node.init, scope);
        return;
      case 'ConstDecl':
        visit(node.init ?? node.value ?? node.expr, scope);
        return;
      case 'Return':
        visit(node.value, scope);
        return;
      case 'Assign':
        visit(node.target, scope);
        if (!hit) visit(node.value, scope);
        return;
      case 'ExprStmt':
        visit(node.expr, scope);
        return;
      default:
        visitChildren(node, scope);
        return;
    }
  };
  const visitChildren = (node, scope) => {
    for (const k of Object.keys(node)) {
      if (k === 'span' || k === 'nameSpan' || k === 'docs') continue;
      const v = node[k];
      if (v && typeof v === 'object') { visit(v, scope); if (hit) return; }
    }
  };
  const visitFn = (decl, parentScope, local) => {
    // 本地 fn 隔离帧;顶层/impl 方法同样以新作用域为函数体根(模块项不属局部绑定)。
    const s = makeScope(null);
    for (const p of decl.params ?? []) s.vars.add(p.self ? 'self' : p.name);
    if (local && parentScope) for (const [n, d] of parentScope.fns) s.fns.set(n, d);
    if (decl.requires) { visit(decl.requires.expr, s); if (hit) return; }
    if (decl.ensures) { visit(decl.ensures.expr, s); if (hit) return; }
    if (decl.body) visitBlock(decl.body, s);
  };
  const visitBlock = (block, parentScope, preBinds = []) => {
    if (!block || hit) return;
    const s = makeScope(parentScope);
    for (const n of preBinds) s.vars.add(n);
    // 块级本地 fn 预登记(同块重名首个为准;checker 报 M3009)。
    for (const st of block.stmts ?? []) {
      if (st?.nt === 'FnStmt' && st.decl && !s.fns.has(st.decl.name)) s.fns.set(st.decl.name, st.decl);
    }
    for (const st of block.stmts ?? []) {
      if (hit) return;
      visit(st, s);
      if (hit) return;
      if (st?.nt === 'Let') for (const n of patBinds(st.pat)) s.vars.add(n);
      else if (st?.nt === 'ConstDecl' && st.name) s.vars.add(st.name);
    }
    if (block.tail) visit(block.tail, s);
  };
  visit(program, null);
  return hit ? foundScope : null;
}

function buildIndex(program) {
  const topFns = new Map(); // 顶层 fn/host fn:name → {kind, decl}
  const topDups = new Set(); // 同名顶层声明(重复时调用点返回 unresolved)
  const stdImports = new Map(); // 本地绑定名 → std 模块名(仅显式 use std.<mod>[/as])
  const localImports = new Set(); // 本地模块绑定名(避免与 std 模块同名误提示)
  for (const it of program.items) {
    if (it.nt === 'FnDecl' || it.nt === 'HostFnDecl') {
      if (topFns.has(it.name)) topDups.add(it.name);
      else topFns.set(it.name, { kind: it.nt === 'HostFnDecl' ? 'hostfn' : 'fn', decl: it });
    } else if (it.nt === 'UseDecl') {
      const bind = it.alias ?? it.segs[it.segs.length - 1];
      if (it.segs[0] === 'std' && it.segs.length === 2 && STD_MODULES[it.segs[1]]) {
        stdImports.set(bind, it.segs[1]);
      } else if (it.segs[0] !== 'std') {
        localImports.add(bind);
      }
    }
  }
  return { topFns, topDups, stdImports, localImports };
}

function stdFunction(mod, name) {
  const m = STD_MODULES[mod];
  if (!m) return null;
  return m.fns.find((f) => f.name === name) ?? null;
}

const BUILTIN_PARAM_LABELS = { any: 'any', display: 'any', outdisplay: 'any', eq: 'T' };

function builtinSignature(name, b) {
  const ps = (b.params ?? [])
    .map((p) => (typeof p === 'string' ? (BUILTIN_PARAM_LABELS[p] ?? p) : renderType(p)))
    .join(', ');
  return `fn ${name}(${ps}) -> ${renderType(b.ret)}`;
}

function stdResult(mod, f) {
  const meta = STD_META[mod]?.[f.name];
  return {
    kind: 'std',
    callee: `std.${mod}.${f.name}`,
    signature: renderSignature(mod, f),
    effects: effectsOf(f),
    panics: meta?.panics ?? null,
    cost: meta?.cost ?? null,
  };
}

function unresolved(callee, note) {
  return { kind: 'unresolved', callee, signature: null, effects: [], panics: null, cost: null, note };
}

function userFnResult(decl) {
  return {
    kind: 'fn',
    callee: decl.name,
    signature: fnSignature(decl),
    effects: effectNames(decl),
    panics: null,
    cost: null,
    note: '用户函数无静态元数据(见源码;ming api 仅覆盖 std)',
  };
}

function hostFnResult(decl) {
  return {
    kind: 'hostfn',
    callee: decl.name,
    signature: hostFnSignature(decl),
    effects: HOST_FN_EFFECTS.slice(),
    panics: null,
    cost: null,
    note: '宿主端口调用:需要 with host, async(由 ming run --host 提供实现);无静态 panics/cost 元数据',
  };
}

// 调用解析顺序(checker 语义):
//   裸名:局部绑定(vars 优先于本地 fn)→ 顶层 fn/host fn → 内建 → unresolved;
//   std.<mod>.<fn>:局部绑定 std 遮蔽时不解析;否则根命名空间直接可解析;
//   <mod>.<fn>:局部绑定遮蔽 base 时不解析;仅显式 use std.<mod> 绑定(含别名)解析为 std,
//               未 use 的 std 模块名不再隐式兜底;其余为方法/成员 unresolved。
function resolveCall(call, idx, scope) {
  const segs = calleePath(call.callee);
  if (segs && segs.length === 1) {
    const name = segs[0];
    const local = lookupValue(scope, name);
    if (local) {
      if (local.kind === 'fn') return userFnResult(local.decl);
      return unresolved(name, `局部绑定 "${name}" 遮蔽了同名函数/内建(值调用不在静态元数据范围)`);
    }
    if (idx.topDups.has(name)) return unresolved(name, `同名顶层声明重复(见 M3009):"${name}"`);
    const top = idx.topFns.get(name);
    if (top) {
      if (top.kind === 'hostfn') return hostFnResult(top.decl);
      return userFnResult(top.decl);
    }
    if (Object.prototype.hasOwnProperty.call(BUILTIN_FNS, name)) {
      const b = BUILTIN_FNS[name];
      return {
        kind: 'builtin',
        callee: name,
        signature: builtinSignature(name, b),
        effects: b.effect ? [b.effect] : [],
        panics: null,
        cost: null,
        note: '内建函数无静态 panics/cost 元数据(见 GUIDE §18 内建函数)',
      };
    }
    return unresolved(name, `未解析的调用 "${name}":不是同文件顶层 fn / use std.<mod> 绑定 / std.<mod>.<fn> / 内建`);
  }

  if (segs && segs.length === 2) {
    const [base, member] = segs;
    const baseBinding = lookupValue(scope, base);
    if (baseBinding) {
      const importedStd = idx.stdImports.has(base);
      const knownStd = Object.prototype.hasOwnProperty.call(STD_MODULES, base);
      const why = importedStd ? `遮蔽了模块导入 "${base}"` : (knownStd ? `遮蔽了 std 模块名 "${base}"` : null);
      if (baseBinding.kind === 'fn') {
        return unresolved(segs.join('.'), why
          ? `本地函数 "${base}" ${why}(本地函数不能作为模块/值接收者调用 ".${member}",见 M3015)`
          : `本地函数 "${base}" 不能作为模块/值接收者调用 ".${member}"(本地函数是独立函数值,见 M3015)`);
      }
      return unresolved(segs.join('.'), why
        ? `局部绑定 "${base}" ${why}(方法调用不在静态元数据范围)`
        : `方法/成员调用 "${segs.join('.')}" 不在静态元数据范围(局部绑定 "${base}" 是值)`);
    }
    if (idx.stdImports.has(base)) {
      const mod = idx.stdImports.get(base);
      const f = stdFunction(mod, member);
      if (f) return stdResult(mod, f);
      return unresolved(segs.join('.'), `std.${mod} 中没有函数 "${member}"(可用:${STD_MODULES[mod].fns.map((x) => x.name).join(', ')})`);
    }
    if (base === 'std') {
      return unresolved(segs.join('.'), 'std 命名空间调用需要 std.<模块>.<函数> 形态(如 std.net.http_get)');
    }
    if (Object.prototype.hasOwnProperty.call(STD_MODULES, base) && !idx.localImports.has(base)) {
      return unresolved(segs.join('.'), `模块 "${base}" 未导入(需要 use std.${base})`);
    }
  }

  if (segs && segs[0] === 'std') {
    const shadow = lookupValue(scope, 'std');
    if (shadow) {
      return unresolved(segs.join('.'), `局部绑定 "std" 遮蔽了 std 命名空间(不解析为 ${segs.join('.')})`);
    }
    if (segs.length === 3) {
      const [, mod, fnName] = segs;
      const f = stdFunction(mod, fnName);
      if (f) return stdResult(mod, f);
      if (STD_MODULES[mod]) {
        return unresolved(segs.join('.'), `std.${mod} 中没有函数 "${fnName}"(可用:${STD_MODULES[mod].fns.map((x) => x.name).join(', ')})`);
      }
      return unresolved(segs.join('.'), `未知标准库模块 "std.${mod}"`);
    }
    return unresolved(segs.join('.'), 'std 命名空间调用需要 std.<模块>.<函数> 形态(如 std.net.http_get)');
  }

  const label = calleeLabel(call.callee);
  if (call.callee?.nt === 'Field') {
    return unresolved(label, `方法/成员调用 "${label}" 不在静态元数据范围(仅解析同文件顶层 fn / use std.<mod> 绑定 / std.<mod>.<fn> / 内建)`);
  }
  return unresolved(label, `未解析的调用 "${label}":不是同文件顶层 fn / use std.<mod> 绑定 / std.<mod>.<fn> / 内建`);
}

// 调用点解释。line/col 1 基;col 省略(undefined/null)时按整行定位。
// 返回 {ok, found, kind, callee, signature, effects, panics, cost, note?}。
function positionError(line, col) {
  if (!Number.isInteger(line) || line < 1) return `位置非法: line 必须是正整数(1 基),得到 ${String(line)}`;
  if (col != null && (!Number.isInteger(col) || col < 1)) return `位置非法: col 必须是正整数(1 基),得到 ${String(col)}`;
  return null;
}

export function explainAt(file, src, line, col = null) {
  const bad = positionError(line, col);
  if (bad) return { ok: false, error: bad };
  const p = parseSource(file, src);
  if (!p.ok) return { ok: false, error: p.error };
  const hit = locateCall(p.program, line, col);
  if (!hit) return { ok: true, found: false };
  const idx = buildIndex(p.program);
  const scope = findCallScope(p.program, hit.call);
  const r = resolveCall(hit.call, idx, scope);
  const out = {
    ok: true,
    found: true,
    kind: r.kind,
    callee: r.callee,
    signature: r.signature,
    effects: r.effects,
    panics: r.panics,
    cost: r.cost,
  };
  if (r.note) out.note = r.note;
  return out;
}

// 调用点位置(供 CLI 文本头部显示实际调用起点;与 explainAt 同一定位规则)。
export function locateCallAt(file, src, line, col = null) {
  const bad = positionError(line, col);
  if (bad) return { ok: false, error: bad };
  const p = parseSource(file, src);
  if (!p.ok) return { ok: false, error: p.error };
  const hit = locateCall(p.program, line, col);
  if (!hit) return { ok: true, found: false };
  return {
    ok: true,
    found: true,
    line: hit.span.line,
    col: hit.span.col,
    endLine: hit.span.endLine,
    endCol: hit.span.endCol,
  };
}
