#!/usr/bin/env node
// tests/tree_gen_skeleton.mjs — tree 生成器化的**等价性骨架**(plan §20)
//
// 本文件**只建判据,不动求值器**:`src/interp.js` 零改动是本步的硬验收(plan §20.8 #8)。
//
// 判据三面(plan §20.3):
//   面 1 静态清单锁        —— 机器推导「携带续延方法集合 C」+「必须 yield* 的调用点清单」,
//                             与提交的 tests/tree_gen_inventory.json 逐项比对。漏改/误改 → 红并点名。
//   面 2 运行时泄漏探针    —— 包装 C 内方法与 VMInterp 覆写面,跑确定性语料,
//                             统计「方法返回值是 generator」的次数,与声明值核对(基线 = 0);
//                             并断言探针**非侵入**(wrap 前后 stdout/exit 逐字相同)。
//   面 3 差分/挂起序列等价 —— **接口预留**,第二步填(见 plan §20.6)。
//
// 推导铁律(plan §20.4):闭包**只看「X 调用了谁」,不看「谁调用了 X」**。
// 后者会把 chargeAllocBytes / childEnv 这类叶子助手全卷进来 —— 第一版就算错成 71 方法 / 273 调用点。
//
// 用法:
//   node tests/tree_gen_skeleton.mjs                 # = --check
//   node tests/tree_gen_skeleton.mjs --check         # 断言清单与源码一致(退出码 0/1)
//   node tests/tree_gen_skeleton.mjs --write         # 重写清单(改代码后显式执行并审阅 diff)
//   node tests/tree_gen_skeleton.mjs --probe         # 运行时探针(基线臂)
//   node tests/tree_gen_skeleton.mjs --all           # check + probe
//   node tests/tree_gen_skeleton.mjs --json          # 机器可读输出(与上面组合)
//   node tests/tree_gen_skeleton.mjs --root <dir>    # 对一份副本运行(证伪自检用)

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(HERE, '..');
const INVENTORY_REL = path.join('tests', 'tree_gen_inventory.json');
const INTERP_REL = path.join('src', 'interp.js');
const VM_REL = path.join('src', 'vm.js');

const ROOTS = ['evalExpr', 'execBlock', 'execStmt'];
// VMInterp 覆写的携带续延方法 = **驱动器**(普通函数,内部蹦床驱动生成器),不跟着变生成器。
// 否则 runMain 的同步 API 形状会裂(bin/tests/repl/wasm 回落/eval 内层全量破)。
const DRIVER_METHODS = ['runMain', 'runTests', 'callUser', 'callClosure'];
// 基类里**保持普通函数**的携带续延方法(ADR-033 §4:runMain 是驱动器,不是生成器)。
// 与 DRIVER_METHODS 的区别:后者是 VMInterp 的**覆写面**(ADR-033 §7 保持驱动器形状)。
// 两个清单必须分开命名 —— 混称会让「应该 function*」和「应该 pump」分不清。
const INTERP_DRIVERS = ['runMain'];

// ===================== 参数 =====================

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n, dflt) => {
  const i = argv.indexOf(n);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};
const ROOT = path.resolve(opt('--root', DEFAULT_ROOT));
const AS_JSON = flag('--json');
const MODE = flag('--write') ? 'write'
  : flag('--probe') ? 'probe'
    : flag('--all') ? 'all'
      : 'check';

// ===================== 源码解析 =====================

/** 取 `class <name>` 的方法体范围(借括号匹配),返回 [{name, start, end}](行下标,含端点)。 */
function classMethods(lines, className) {
  const declRe = new RegExp('^(?:export\\s+)?class\\s+' + className + '\\b');
  let begin = -1;
  for (let i = 0; i < lines.length; i++) if (declRe.test(lines[i])) { begin = i; break; }
  if (begin < 0) throw new Error('找不到 class ' + className);

  let depth = 0, started = false, end = lines.length - 1;
  for (let k = begin; k < lines.length; k++) {
    for (const ch of lines[k]) {
      if (ch === '{') { depth++; started = true; }
      else if (ch === '}') depth--;
    }
    if (started && depth === 0) { end = k; break; }
  }

  const METHOD_RE = /^  (\*?)([A-Za-z_$][\w$]*)\(([^)]*)\)\s*\{/;
  const out = [];
  for (let i = begin + 1; i < end; i++) {
    const m = METHOD_RE.exec(lines[i]);
    if (!m) continue;
    let d = 0, s = false, e = i;
    for (let k = i; k <= end; k++) {
      for (const ch of lines[k]) {
        if (ch === '{') { d++; s = true; }
        else if (ch === '}') d--;
      }
      if (s && d === 0) { e = k; break; }
    }
    out.push({ name: m[2], start: i, end: e, isGen: m[1] === '*' });
  }
  return out;
}

/** 直接把方法体拼成一个字符串,并给出「偏移 → 行/列」的换算表。 */
function bodyText(lines, m) {
  const parts = [];
  const lineOf = [];
  let off = 0;
  for (let k = m.start; k <= m.end; k++) {
    lineOf.push({ off, line: k + 1 });
    parts.push(lines[k]);
    off += lines[k].length + 1;
  }
  return { text: parts.join('\n'), lineOf };
}

function locate(lineOf, idx) {
  let lo = 0, hi = lineOf.length - 1, best = lineOf[0];
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineOf[mid].off <= idx) { best = lineOf[mid]; lo = mid + 1; } else hi = mid - 1;
  }
  return { line: best.line, col: idx - best.off + 1 };
}

/**
 * 先算**箭头函数体的字符区间**,再用「包含关系」判定调用点位置。
 *
 * 为什么不用反向扫描:反向扫描无法分辨「同一方法体内更早的语句里的 `=>`」——
 * 第一版就这样把 `evalCall` 里的 `return this.callClosure(...)` 误判成回调体内
 * (实测 40 个,真值 14 个)。区间法让边界显式、可打印、可复核。
 *
 * 区间规则:
 *   · `=> {` → 体 = 配对花括号区间。
 *   · `=> expr` → 体 = 向前扫到**深度 0 的语句/参数分隔符**(`,` `)` `}` `;`)为止。
 *
 * ⚠ 已知盲区(plan §20.7 #2):词法扫描,不解析字符串/注释里的 `=>`。
 *   当前语料无此类字面量;若将来出现,先修这里再用清单。
 */
function arrowSpans(text) {
  const spans = [];
  const pairs = []; // 花括号配对(供 `=> {` 用)
  const stack = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') stack.push(i);
    else if (text[i] === '}') { const o = stack.pop(); if (o !== undefined) pairs.push([o, i]); }
  }
  const maxDepthEnd = (from) => {
    let depth = 0;
    for (let i = from; i < text.length; i++) {
      const ch = text[i];
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') { if (depth === 0) return i; depth--; }
      else if (depth === 0 && (ch === ',' || ch === ';')) return i;
    }
    return text.length;
  };
  for (const mm of text.matchAll(/=>/g)) {
    const at = mm.index + 2;
    let j = at;
    while (j < text.length && /\s/.test(text[j])) j++;
    if (text[j] === '{') {
      const pr = pairs.find(([o]) => o === j);
      spans.push([j, pr ? pr[1] : text.length]);
    } else {
      spans.push([j, maxDepthEnd(j)]);
    }
  }
  return spans;
}

const insideArrow = (spans, idx) => spans.some(([a0, b0]) => idx >= a0 && idx < b0);

/** 从 edges 做**向上**闭包(调用者方向):X 携带 ⟺ X∈根 或 X 直接调用了携带方法。 */
function carryingClosure(edges, roots) {
  const carries = new Set(roots);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [name, callees] of edges) {
      if (carries.has(name)) continue;
      for (const c of callees) if (carries.has(c)) { carries.add(name); changed = true; break; }
    }
  }
  return carries;
}

function analyze(root) {
  const interpFile = path.join(root, INTERP_REL);
  const src = fs.readFileSync(interpFile, 'utf8');
  const lines = src.split('\n');
  const methods = classMethods(lines, 'Interp');
  const names = methods.map((m) => m.name);

  // 直接出边(this.X( );同时收集「方法成员被**不带调用**引用」的候选(别名漏洞面)。
  const edges = new Map();
  const refCandidates = []; // 先收集,等 carries 算完再筛(只关心携带续延方法被取引用)
  for (const m of methods) {
    const { text, lineOf } = bodyText(lines, m);
    const out = new Set();
    for (const mm of text.matchAll(/this\.([A-Za-z_$][\w$]*)\(/g)) out.add(mm[1]);
    edges.set(m.name, out);
    for (const mm of text.matchAll(/this\.([A-Za-z_$][\w$]*)(?!\s*\()/g)) {
      const callee = mm[1];
      if (!names.includes(callee)) continue;
      const at = locate(lineOf, mm.index);
      refCandidates.push({ method: m.name, callee, line: at.line, col: at.col });
    }
  }

  const carries = carryingClosure(edges, ROOTS);

  // 别名漏洞面:把**携带续延方法本身**当值引用(`const f = this.evalExpr; f(...)`)
  // 会让「调用点清单」漏登记 —— 这是静态面的唯一结构性盲区(plan §20.7 #1)。
  // 普通成员访问(hostPorts / syncTasks / frames …)与生成器化无关,不计入。
  const alias = refCandidates.filter((r) => carries.has(r.callee));

  // 调用点枚举:携带续延的被调方法 → 必须 yield*;site 区分 direct / callback
  const callSites = [];
  for (const m of methods) {
    const { text, lineOf } = bodyText(lines, m);
    const spans = arrowSpans(text);
    const ordinal = new Map();
    const CALL_RE = /(yield\s*\*?\s*)?this\.([A-Za-z_$][\w$]*)\(/g;
    for (const mm of text.matchAll(CALL_RE)) {
      const callee = mm[2];
      if (!carries.has(callee)) continue;
      const n = (ordinal.get(callee) ?? 0) + 1;
      ordinal.set(callee, n);
      const callIdx = mm.index + (mm[1] ? mm[1].length : 0);
      const at = locate(lineOf, callIdx);
      const site = insideArrow(spans, callIdx) ? 'callback' : 'direct';
      const yieldStar = Boolean(mm[1] && /yield\s*\*/.test(mm[1]));
      callSites.push({
        key: m.name + '|' + callee + '|' + n,
        method: m.name, callee, ordinal: n, site, yieldStar,
        line: at.line, col: at.col,
      });
    }
  }

  // 叶子方法体内的 yield*(误生成器化)。
  // ⚠ 必须排除**产出型生成器**(如 `iterate` —— 给 for-in 产出元素,体内本就该有 yield):
  //    产出型(yield 出**值**)与续延型(yield 出**执行权**)是两件事,混一起判会一上来就假红。
  const leafYield = [];
  for (const m of methods) {
    if (carries.has(m.name) || m.isGen) continue;
    const { text, lineOf } = bodyText(lines, m);
    for (const mm of text.matchAll(/yield\s*\*/g)) {
      const at = locate(lineOf, mm.index);
      leafYield.push({ method: m.name, line: at.line, col: at.col });
    }
  }

  // VMInterp:覆写面 + super.* 委派(驱动器边界的证据)
  const vmFile = path.join(root, VM_REL);
  const vmSrc = fs.readFileSync(vmFile, 'utf8');
  const vmLines = vmSrc.split('\n');
  const vmMethods = classMethods(vmLines, 'VMInterp');
  const vmOverrides = vmMethods.filter((m) => carries.has(m.name)).map((m) => m.name).sort();
  const superDelegations = [];
  for (const m of vmMethods) {
    const { text, lineOf } = bodyText(vmLines, m);
    for (const mm of text.matchAll(/super\.([A-Za-z_$][\w$]*)\(/g)) {
      if (!carries.has(mm[1])) continue;
      const at = locate(lineOf, mm.index);
      superDelegations.push({ method: m.name, callee: mm[1], line: at.line });
    }
  }

  const declaredGenerators = methods.filter((m) => m.isGen).map((m) => m.name).sort();

  return {
    interpFile, src, methods, names, declaredGenerators,
    carries: [...carries].sort(),
    leaves: names.filter((n) => !carries.has(n)).sort(),
    callSites: callSites.sort((a, b) => a.key.localeCompare(b.key)),
    alias,
    leafYield,
    vmOverrides,
    superDelegations,
  };
}

// ===================== 面 1:清单比对 =====================

function buildInventory(a) {
  return {
    schema: 1,
    note: 'tree 生成器化静态清单锁(plan §20.4)。键 = method|callee|ordinal;行号不入键(否则无关编辑即红)。'
      + '改 src/interp.js 后必须 `node tests/tree_gen_skeleton.mjs --write` 并**审阅 diff**。',
    roots: ROOTS,
    carrying: a.carries,
    leaves: a.leaves,
    interpDrivers: INTERP_DRIVERS,
    vmOverrideDrivers: DRIVER_METHODS,
    roles: Object.fromEntries(a.carries.map((m) => [m, INTERP_DRIVERS.includes(m) ? 'driver' : 'generator'])),
    vmOverrides: a.vmOverrides,
    declaredGenerators: a.declaredGenerators,
    callSites: a.callSites.map((s) => ({
      key: s.key, method: s.method, callee: s.callee, ordinal: s.ordinal,
      site: s.site, yieldStar: s.yieldStar,
    })),
    aliasRefs: a.alias.length,
  };
}

function compareInventory(decl, a) {
  const errs = [];
  const actual = buildInventory(a);
  // 行号不入清单(否则无关编辑即红),但**诊断必须给行号** —— 从本次扫描结果现取。
  const lineOfKey = new Map(a.callSites.map((s) => [s.key, s.line + ':' + s.col]));

  const eqSet = (label, x, y) => {
    const A = new Set(x), B = new Set(y);
    const onlyDecl = [...A].filter((v) => !B.has(v));
    const onlySrc = [...B].filter((v) => !A.has(v));
    if (onlyDecl.length || onlySrc.length) {
      errs.push(label + ' 集合不符: 声明独有 [' + onlyDecl.join(', ') + '] / 源码独有 [' + onlySrc.join(', ') + ']');
    }
  };
  eqSet('carrying', decl.carrying, actual.carrying);
  eqSet('leaves', decl.leaves, actual.leaves);
  eqSet('vmOverrides', decl.vmOverrides, actual.vmOverrides);
  eqSet('declaredGenerators', decl.declaredGenerators ?? [], actual.declaredGenerators);
  eqSet('interpDrivers', decl.interpDrivers ?? [], actual.interpDrivers);
  eqSet('vmOverrideDrivers', decl.vmOverrideDrivers ?? (decl.driverMethods ?? []), actual.vmOverrideDrivers);

  if (decl.aliasRefs !== actual.aliasRefs) {
    errs.push('aliasRefs 声明 ' + decl.aliasRefs + ' ≠ 源码 ' + actual.aliasRefs
      + '(出现 this.X 不带调用的引用传递 = 清单不完备;见 plan §20.7 #1)');
    for (const r of a.alias.slice(0, 5)) errs.push('   别名: ' + r.method + ' L' + r.line + ' this.' + r.callee);
  }

  const declMap = new Map((decl.callSites ?? []).map((s) => [s.key, s]));
  const actMap = new Map(actual.callSites.map((s) => [s.key, s]));
  for (const [k, s] of actMap) {
    const d = declMap.get(k);
    if (!d) {
      errs.push('未登记调用点: ' + k + ' (' + s.method + ' L' + (lineOfKey.get(k) ?? s.line) + ', site=' + s.site + ')'
        + ' —— 新增了携带续延的调用点,必须 --write 并审阅');
      continue;
    }
    if (d.yieldStar !== s.yieldStar) {
      errs.push('yieldStar 不符: ' + k + ' (' + s.method + ' L' + (lineOfKey.get(k) ?? s.line) + ')'
        + ' 声明=' + d.yieldStar + ' 源码=' + s.yieldStar
        + (s.yieldStar ? ' —— 该调用点不该有 yield*(检查是否误生成器化)' : ' —— **漏改 yield* = 静默把 generator 当值**'));
    }
    if (d.site !== s.site) {
      errs.push('site 不符: ' + k + ' (' + s.method + ' L' + (lineOfKey.get(k) ?? s.line) + ') 声明=' + d.site + ' 源码=' + s.site
        + ' —— 回调→直接(改写为循环)或反之,需审阅');
    }
  }
  for (const k of declMap.keys()) {
    if (!actMap.has(k)) errs.push('已登记但源码不存在: ' + k + '(调用点被删除?清单需 --write)');
  }

  // 叶子方法体内不得有 yield*(误生成器化)
  for (const y of a.leafYield) {
    errs.push('叶子方法体内出现 yield*: ' + y.method + ' L' + y.line
      + ' —— 调用方会拿到 generator(该方法是普通函数,不该生成器化)');
  }
  if ((decl.leafYieldCount ?? 0) !== a.leafYield.length) {
    errs.push('leafYieldCount 声明 ' + (decl.leafYieldCount ?? 0) + ' ≠ 源码 ' + a.leafYield.length);
  }

  return { errs, actual };
}

// ===================== 面 2:运行时探针 =====================

// 确定性语料:真实 examples(已实测能在 tree 上干净跑完)+ 内联程序(hermetic)。
const CORPUS_EXAMPLES = [
  'hello.ming', 'numbers.ming', 'fib.ming', 'fizzbuzz.ming', 'closures.ming',
  'shapes.ming', 'traits.ming', 'generics.ming', 'generics_impl.ming', 'results.ming',
];

// 内联程序覆盖 examples 不打到的点:struct 字面量 / 嵌套闭包 / HOF 链 / match 臂 / while+mut
const CORPUS_INLINE = [
  ['inline_struct.ming', [
    'struct P { x: i64, y: i64 }',
    '',
    'fn main() -> i64 with io {',
    '    let p = P { x: 3, y: 4 };',
    '    let q = P { x: p.x + 1, y: p.y + 1 };',
    '    print(str(p.x * q.x + p.y * q.y));',
    '    return 0;',
    '}',
  ].join('\n')],
  ['inline_hof_chain.ming', [
    'fn main() -> i64 with io {',
    '    let v = [1, 2, 3, 4, 5];',
    '    let w = v.map((x) => x * 2);',
    '    let f = w.filter((x) => x > 4);',
    '    let mut s = 0;',
    '    for x in f {',
    '        s += x;',
    '    }',
    '    print(str(s));',
    '    return 0;',
    '}',
  ].join('\n')],
  ['inline_nested_closure.ming', [
    'fn main() -> i64 with io {',
    '    let k = 3;',
    // 闭包形参在 `let` 绑定位必须带类型标注(M3003 无法推断),HOF 位才可省。
    '    let outer = (x: i64) => {',
    '        let inner = (y: i64) => x + y + k;',
    '        return inner(10);',
    '    };',
    '    print(str(outer(5)));',
    '    return 0;',
    '}',
  ].join('\n')],
  ['inline_while_mut.ming', [
    'fn main() -> i64 with io {',
    '    let mut i = 0;',
    '    let mut acc = 1;',
    '    while i < 5 {',
    '        acc *= 2;',
    '        i += 1;',
    '    }',
    '    print(str(acc));',
    '    return 0;',
    '}',
  ].join('\n')],
  ['inline_result_match.ming', [
    'fn div(a: i64, b: i64) -> Result[i64, str] {',
    '    if b == 0 {',
    '        return Err("div by zero");',
    '    }',
    '    return Ok(a / b);',
    '}',
    '',
    'fn main() -> i64 with io {',
    '    let r = div(9, 3);',
    '    match r {',
    '        Ok(v) => { print(str(v)); }',
    '        Err(e) => { print(e); }',
    '    }',
    '    return 0;',
    '}',
  ].join('\n')],
];

const isGenerator = (v) =>
  v !== null && typeof v === 'object'
  && typeof v.next === 'function' && typeof v.throw === 'function'
  && typeof v[Symbol.iterator] === 'function';

function installProbe(Interp, VMInterp, carries) {
  const stat = { generatorReturns: {}, calls: {} };
  const restore = [];
  const wrapOne = (proto, name, label) => {
    const orig = proto[name];
    if (typeof orig !== 'function') return;
    stat.generatorReturns[label] = 0;
    stat.calls[label] = 0;
    const wrapped = function (...args) {
      const r = orig.apply(this, args);
      stat.calls[label]++;
      if (isGenerator(r)) stat.generatorReturns[label]++;
      return r; // 原样返回:探针不改语义
    };
    Object.defineProperty(proto, name, { value: wrapped, configurable: true, writable: true });
    restore.push(() => Object.defineProperty(proto, name, { value: orig, configurable: true, writable: true }));
  };
  for (const n of carries) wrapOne(Interp.prototype, n, n);
  for (const n of DRIVER_METHODS) wrapOne(VMInterp.prototype, n, 'VM:' + n);
  return { stat, restore: () => restore.forEach((f) => f()) };
}

async function runProbe(a) {
  const { Checker } = await import('../src/checker.js');
  const { Interp } = await import('../src/interp.js');
  const { VMInterp } = await import('../src/vm.js');

  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TEMP ?? '/tmp'), 'tregen-'));
  const cleanup = [];
  const cases = [];
  for (const name of CORPUS_EXAMPLES) {
    const f = path.join(ROOT, 'examples', name);
    if (fs.existsSync(f)) cases.push({ name: 'example:' + name, file: f });
  }
  for (const [name, src] of CORPUS_INLINE) {
    const f = path.join(tmp, name);
    fs.writeFileSync(f, src, 'utf8');
    cleanup.push(f);
    cases.push({ name: 'inline:' + name, file: f });
  }

  const runCase = (file) => {
    const res = new Checker(file).run();
    const errs = res.diags.filter((d) => d.severity === 'error');
    if (errs.length) return { checked: false, codes: errs.map((d) => d.code), out: '', exit: null };
    const it = new Interp(res, { capture: true, maxSteps: Infinity, maxMs: Infinity, noWasm: true });
    let r;
    try { r = it.runMain([]); } catch (e) { return { checked: true, threw: e?.code ?? String(e), out: it.flushCaptured?.() ?? '', exit: null }; }
    const out = it.flushCaptured?.() ?? '';
    return { checked: true, out, exit: r?.exitCode ?? null, paused: Boolean(r?.paused) };
  };

  // 基线(未包装)
  const baseline = cases.map((c) => ({ name: c.name, ...runCase(c.file) }));

  // 安装探针后重跑
  const { stat, restore } = installProbe(Interp, VMInterp, a.carries);
  let wrapped;
  try {
    wrapped = cases.map((c) => ({ name: c.name, ...runCase(c.file) }));
  } finally {
    restore();
    for (const f of cleanup) { try { fs.unlinkSync(f); } catch { /* 尽力 */ } }
    try { fs.rmdirSync(tmp); } catch { /* 尽力 */ }
  }

  const diffs = [];
  for (let i = 0; i < baseline.length; i++) {
    const b = baseline[i], w = wrapped[i];
    if (b.out !== w.out || b.exit !== w.exit || b.threw !== w.threw) {
      diffs.push({ name: b.name, baseOut: b.out, wrapOut: w.out, baseExit: b.exit, wrapExit: w.exit });
    }
  }
  const nonZero = Object.entries(stat.generatorReturns).filter(([, v]) => v > 0);
  const armed = Object.entries(stat.calls).filter(([, v]) => v > 0);
  const notChecked = baseline.filter((b) => b.checked === false);

  return {
    tmp, cases: baseline.length, notChecked, stat, diffs, nonZero,
    armedCount: armed.length, armed: armed.map(([k, v]) => k + '×' + v),
    baseline: baseline.map((b) => ({ name: b.name, exit: b.exit, outLen: b.out.length })),
  };
}

// ===================== main =====================

const a = analyze(ROOT);
const invPath = path.join(ROOT, INVENTORY_REL);

const out = {};
let code = 0;

if (MODE === 'write') {
  const inv = buildInventory(a);
  inv.leafYieldCount = a.leafYield.length;
  fs.writeFileSync(invPath, JSON.stringify(inv, null, 2) + '\n', 'utf8');
  out.written = invPath;
  out.carrying = a.carries.length;
  out.callSites = a.callSites.length;
  out.callbackSites = a.callSites.filter((s) => s.site === 'callback').length;
} else if (MODE === 'check' || MODE === 'all') {
  if (!fs.existsSync(invPath)) {
    out.errs = ['清单不存在: ' + invPath + ' —— 先跑 --write'];
    code = 1;
  } else {
    const decl = JSON.parse(fs.readFileSync(invPath, 'utf8'));
    const { errs } = compareInventory(decl, a);
    out.errs = errs;
    out.carrying = a.carries.length;
    out.callSites = a.callSites.length;
    out.callbackSites = a.callSites.filter((s) => s.site === 'callback').length;
    out.yieldStar = a.callSites.filter((s) => s.yieldStar).length;
    out.declaredGenerators = a.declaredGenerators.length;
    out.face1 = errs.length === 0 ? 'PASS' : 'FAIL';
    if (errs.length) code = 1;
  }
}

if (MODE === 'probe' || MODE === 'all') {
  const p = await runProbe(a);
  out.probe = {
    cases: p.cases,
    notChecked: p.notChecked,
    generatorReturns: p.stat.generatorReturns,
    violations: p.nonZero,
    armedCount: p.armedCount,
    armed: p.armed,
    nonInvasive: p.diffs.length === 0,
    diffs: p.diffs,
  };
  const face2ok = p.nonZero.length === 0 && p.diffs.length === 0 && p.armedCount >= 12 && p.notChecked.length === 0;
  out.face2 = face2ok ? 'PASS' : 'FAIL';
  if (!face2ok) code = 1;
}

if (AS_JSON) {
  process.stdout.write(JSON.stringify(out, null, 2) + '\n');
} else {
  if (out.written) {
    process.stdout.write('清单已写入: ' + path.relative(ROOT, out.written) + '\n');
    process.stdout.write('  携带续延方法 ' + out.carrying + ' · 调用点 ' + out.callSites
      + '(其中回调内 ' + out.callbackSites + ')\n');
  }
  if (out.face1) {
    process.stdout.write('面 1 静态清单锁: ' + out.face1 + '\n');
    process.stdout.write('  携带续延 ' + out.carrying + ' 方法 · 调用点 ' + out.callSites
      + '(回调内 ' + out.callbackSites + ' 不可 yield*) · 已有 yield* ' + out.yieldStar
      + ' · 生成器函数声明 ' + out.declaredGenerators + '\n');
    for (const e of out.errs) process.stdout.write('  ✗ ' + e + '\n');
  }
  if (out.probe) {
    process.stdout.write('面 2 运行时探针: ' + out.face2 + '\n');
    process.stdout.write('  语料 ' + out.probe.cases + ' 个 · 被调方法 ' + out.probe.armedCount + ' · generator 返回 '
      + (out.probe.violations.length ? out.probe.violations.length + ' 处违规' : '0') + '\n');
    process.stdout.write('  非侵入(wrap 前后逐字): ' + (out.probe.nonInvasive ? '是' : '否') + '\n');
    for (const v of out.probe.violations) process.stdout.write('  ✗ ' + v[0] + ' 返回 generator ×' + v[1] + '\n');
    for (const d of out.probe.diffs) process.stdout.write('  ✗ 侵入: ' + d.name + ' base=' + JSON.stringify(d.baseOut) + ' wrap=' + JSON.stringify(d.wrapOut) + '\n');
    for (const n of out.probe.notChecked) process.stdout.write('  ✗ 语料未通过 check: ' + n.name + ' ' + JSON.stringify(n.codes) + '\n');
  }
}

process.exit(code);
