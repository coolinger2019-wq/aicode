// scripts/esm-bundle.mjs — Ming CLI 的自写零依赖 ESM→单文件(CJS)打包器。
//
// 用途:Node SEA 的注入主脚本(Node 24 及以前)只支持 CommonJS 单脚本,而
// bin/ming.js 与 src/*.js 是 ESM(静态 import、动态 import()、import.meta.url、
// 一个 export { ... } 列表、入口的顶层 await)。本模块把这些模块打成一个 CJS
// 脚本:每个模块包成注册表里的一个函数,静态 import 改写为 __ming_require,
// 动态字面量 import() 改写为 Promise.resolve(__ming_require(id)),
// import.meta.url 改写为按模块虚拟路径(file:///<root>/<模块 id>)生成的串。
//
// 设计约束(plan.md §27.3):
//   * 零第三方依赖(只用 node: 内建),可直接在仓库内运行;
//   * 只处理本仓库实际出现的语法形态,但对未知/危险的 export 形态具名报错,
//     不静默产出错误 bundle;
//   * 字符串/注释/模板字面量/正则字面量里的 "import"/"export"/"import.meta"
//     不参与改写 —— 例如 bin/ming.js 内生成 Web 运行时的字符串里就有
//     `await import('./runtime/checker.js')` 与 `import.meta.url`,它们属于
//     产物文本,不能被当成打包器的输入。
//
// 资源策略见 docs/sea.md:SEA 运行时把内嵌 assets 解包到临时根目录(按内容
// 哈希寻址),所有 import.meta.url 都指向该根下的虚拟路径,从而让
// bin/ming.js / src/interp.js(worker 载入)、src/manifest.js(源码指纹)等
// 继续按"仓库布局"工作。

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void',
  'throw', 'case', 'do', 'else', 'yield', 'await',
]);

// 把非代码区域(注释、字符串、模板原文、正则字面量)替换为空格(保留换行与长度)。
// 返回的 masked 与 src 等长;masked[i] 仍是原字符当且仅当 i 位于"代码"区域。
export function maskNonCode(src) {
  const n = src.length;
  const out = src.split('');
  const blank = (a, b) => {
    for (let k = Math.max(0, a); k < Math.min(n, b); k++) {
      if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' ';
    }
  };
  let i = 0;
  let valueEnd = false; // 上一个有效 token 是否以"值"结束(决定 / 是除号还是正则)

  function scan(stopAtBrace) {
    let depth = 0;
    while (i < n) {
      const c = src[i];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n') { i++; continue; }
      if (c === '/' && src[i + 1] === '/') {
        const s = i;
        while (i < n && src[i] !== '\n') i++;
        blank(s, i);
        continue;
      }
      if (c === '/' && src[i + 1] === '*') {
        const s = i;
        i += 2;
        while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
        i = Math.min(n, i + 2);
        blank(s, i);
        continue;
      }
      if (c === "'" || c === '"') {
        const s = i;
        i++;
        while (i < n && src[i] !== c) {
          if (src[i] === '\\') i++;
          if (i < n && src[i] === '\n') break; // 非法未闭合字符串:不吞掉后续行
          i++;
        }
        if (i < n && src[i] === c) i++;
        blank(s, i);
        valueEnd = true;
        continue;
      }
      if (c === '`') {
        const start = i;
        blank(i, i + 1);
        i++;
        let qStart = i;
        while (i < n) {
          const ch = src[i];
          if (ch === '\\') { i += 2; continue; }
          if (ch === '`') {
            blank(qStart, i + 1);
            i++;
            break;
          }
          if (ch === '$' && src[i + 1] === '{') {
            blank(qStart, i + 2);
            i += 2;
            scan(true);
            if (i < n && src[i] === '}') { blank(i, i + 1); i++; }
            qStart = i;
            continue;
          }
          i++;
        }
        void start;
        valueEnd = true;
        continue;
      }
      if (c === '/') {
        // 正则字面量 or 除号:按上一个 token 判断(JS 的经典歧义;这里只服务于"遮蔽").
        if (!valueEnd) {
          let j = i + 1;
          let inClass = false;
          let closed = false;
          while (j < n) {
            const ch = src[j];
            if (ch === '\\') { j += 2; continue; }
            if (ch === '\n') break;
            if (ch === '[') inClass = true;
            else if (ch === ']') inClass = false;
            else if (ch === '/' && !inClass) { j++; while (j < n && /[A-Za-z]/.test(src[j])) j++; closed = true; break; }
            j++;
          }
          if (closed) {
            blank(i, j);
            i = j;
            valueEnd = true;
            continue;
          }
        }
        i++;
        valueEnd = false;
        continue;
      }
      if (/[A-Za-z_$]/.test(c)) {
        const s = i;
        i++;
        while (i < n && /[\w$]/.test(src[i])) i++;
        const word = src.slice(s, i);
        valueEnd = !REGEX_PRECEDING_KEYWORDS.has(word);
        continue;
      }
      if (/[0-9]/.test(c)) {
        i++;
        while (i < n && /[\w.]/.test(src[i])) i++;
        valueEnd = true;
        continue;
      }
      if (c === '{') { depth++; i++; valueEnd = false; continue; }
      if (c === '}') {
        if (depth === 0 && stopAtBrace) return;
        if (depth > 0) depth--;
        i++;
        valueEnd = true; // 保守:把 } 当值结尾,避免误判除号后的正则为正则
        continue;
      }
      if (c === ')' || c === ']') { i++; valueEnd = true; continue; }
      if (c === '+' && src[i + 1] === '+') { i += 2; valueEnd = true; continue; }
      if (c === '-' && src[i + 1] === '-') { i += 2; valueEnd = true; continue; }
      i++;
      valueEnd = false;
    }
  }

  scan(false);
  return out.join('');
}

function lineOf(src, pos) {
  let line = 1;
  for (let k = 0; k < pos && k < src.length; k++) if (src[k] === '\n') line++;
  return line;
}

function isCodeAt(masked, pos, ch) {
  return pos >= 0 && pos < masked.length && masked[pos] === ch;
}

function resolveRelative(fromId, spec, root) {
  const abs = path.resolve(root, path.dirname(fromId), spec);
  const rel = path.relative(root, abs).split(path.sep).join('/');
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`模块说明符超出仓库根: ${fromId} -> ${spec}`);
  }
  if (!fs.existsSync(abs)) throw new Error(`找不到模块文件: ${spec} (来自 ${fromId};解析为 ${abs})`);
  return { id: rel, abs };
}

function parseStaticImport(src, start) {
  const rest = src.slice(start);
  let m = /^import\s+([^;\n]*?)\s+from\s+(['"])([^'"\n]+)\2[ \t]*;?/.exec(rest);
  let clause = '';
  let spec;
  if (m) {
    clause = m[1].trim();
    spec = m[3];
  } else {
    m = /^import\s*(['"])([^'"\n]+)\1[ \t]*;?/.exec(rest);
    if (!m) throw new Error('无法解析 import 语句(仅支持单行 import)');
    spec = m[2];
  }
  if (!clause) return { start, end: start + m[0].length, clause, spec };
  return { start, end: start + m[0].length, clause, spec };
}

function renderImportClause(clause, reqExpr) {
  const c = clause.trim();
  if (!c) return `${reqExpr};`;
  if (/^\*\s+as\s+[A-Za-z_$][\w$]*$/.test(c)) {
    const name = c.replace(/^\*\s+as\s+/, '');
    return `const ${name} = ${reqExpr};`;
  }
  if (c.startsWith('{') && c.endsWith('}')) {
    const inner = c.slice(1, -1).trim();
    if (!inner) return `${reqExpr};`;
    const parts = inner.split(',').map(s => s.trim()).filter(Boolean).map((s) => {
      const m = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(s);
      if (!m) throw new Error(`不支持的 import 具名说明符: ${s}`);
      return m[2] ? `${m[1]}: ${m[2]}` : m[1];
    });
    return `const { ${parts.join(', ')} } = ${reqExpr};`;
  }
  // 默认导入形态(当前仓库未使用;支持 default / default + named / default + namespace)
  let rest = c;
  const dm = /^([A-Za-z_$][\w$]*)\s*(?:,\s*(.*))?$/.exec(c);
  if (dm) {
    const name = dm[1];
    rest = (dm[2] || '').trim();
    if (!rest) return `const ${name} = ${reqExpr}.default;`;
    if (rest.startsWith('{') && rest.endsWith('}')) {
      const named = renderImportClause(rest, '__ming_default_mod').replace(/^const /, '');
      return `const __ming_default_mod = ${reqExpr}; const ${name} = __ming_default_mod.default; const ${named}`;
    }
    if (/^\*\s+as\s+[A-Za-z_$][\w$]*$/.test(rest)) {
      const ns = rest.replace(/^\*\s+as\s+/, '');
      return `const __ming_default_mod = ${reqExpr}; const ${name} = __ming_default_mod.default; const ${ns} = __ming_default_mod;`;
    }
  }
  throw new Error(`不支持的 import 子句: ${clause}`);
}

// 找到所有静态 import 语句(带 masked 代码区校验)。
function findStaticImports(src, masked) {
  const out = [];
  const re = /(^|\n)([ \t]*)import\b/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const start = m.index + m[1].length + m[2].length;
    if (!isCodeAt(masked, start, 'i')) continue;
    const after = src.slice(start + 6);
    if (/^\s*[.(]/.test(after)) continue; // import() / import.meta
    const st = parseStaticImport(src, start);
    out.push(st);
    re.lastIndex = Math.max(re.lastIndex, start + 6);
  }
  return out;
}

function findDynamicLiteralImports(src, masked) {
  const out = [];
  const re = /\bimport\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    if (!isCodeAt(masked, m.index, 'i')) continue;
    out.push({ start: m.index, end: m.index + m[0].length, spec: m[2] });
  }
  return out;
}

function findImportMetaUrls(src, masked) {
  const out = [];
  const re = /import\.meta\.url/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    if (!isCodeAt(masked, m.index, 'i')) continue;
    out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

// 从声明关键字之后找语句结尾(分号 / 顶层换行 ASI)。masked 中字符串与注释已遮蔽。
function findStatementEnd(masked, pos) {
  let depth = 0;
  let sawAssign = false;
  for (let i = pos; i < masked.length; i++) {
    const c = masked[i];
    if (c === '=' && masked[i + 1] !== '=' && masked[i - 1] !== '=' && masked[i - 1] !== '!' && masked[i - 1] !== '<' && masked[i - 1] !== '>') sawAssign = true;
    if (c === '(' || c === '[' || c === '{') { depth++; continue; }
    if (c === ')' || c === ']' || c === '}') { if (depth > 0) depth--; continue; }
    if (depth === 0 && c === ';') return i + 1;
    if (depth === 0 && c === '\n') {
      if (!sawAssign) continue;
      const prev = masked.slice(pos, i).trimEnd();
      if (prev.endsWith(',') || prev.endsWith('=') || prev.endsWith('+') || prev.endsWith('-') || prev.endsWith('*') || prev.endsWith('/') || prev.endsWith('&&') || prev.endsWith('||') || prev.endsWith('?')) continue;
      let j = i + 1;
      while (j < masked.length && (masked[j] === ' ' || masked[j] === '\t' || masked[j] === '\n' || masked[j] === '\r')) j++;
      const nxt = masked[j];
      if (nxt === '.' || nxt === ',' || nxt === ')' || nxt === ']' || nxt === '}' || nxt === '?' || nxt === ':') continue;
      return i + 1;
    }
  }
  return masked.length;
}

function splitTopLevelCommas(masked, from, to) {
  const segs = [];
  let depth = 0;
  let start = from;
  for (let i = from; i < to; i++) {
    const c = masked[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') { if (depth > 0) depth--; }
    else if (c === ',' && depth === 0) {
      segs.push([start, i]);
      start = i + 1;
    }
  }
  segs.push([start, to]);
  return segs;
}

// 收集 export 改写。返回 {repls, getters}。
function collectExports(id, src, masked) {
  const repls = [];
  const getters = new Map(); // 对外导出名 -> 本地标识符
  const addGetter = (exported, local) => {
    if (!/^[A-Za-z_$][\w$]*$/.test(exported) || !/^[A-Za-z_$][\w$]*$/.test(local)) {
      throw new Error(`[${id}] 不支持的 export 名称: ${exported} <- ${local}`);
    }
    if (getters.has(exported) && getters.get(exported) !== local) {
      throw new Error(`[${id}] 重复导出名: ${exported}`);
    }
    getters.set(exported, local);
  };
  const re = /(^|\n)([ \t]*)export\b/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const start = m.index + m[1].length + m[2].length;
    if (!isCodeAt(masked, start, 'e')) continue;
    const tag = `[${id}:${lineOf(src, start)}]`;
    // `export` 与声明关键字之间允许换行/注释(本仓库 interp.js 就有
    // `export // 注释\nfunction ...` 的写法);masked 已把注释变空格,用它跳空白。
    let q = start + 6;
    while (q < masked.length && /\s/.test(masked[q])) q++;
    const rest = src.slice(q);
    if (/^default\b/.test(rest)) throw new Error(`${tag} 不支持 export default(本打包器只处理本仓库实际使用的形态)`);
    if (/^\*/.test(rest)) throw new Error(`${tag} 不支持 export * 转发`);
    if (/^\{/.test(rest)) {
      const close = src.indexOf('}', q);
      if (close < 0) throw new Error(`${tag} export { ... } 未闭合`);
      const body = src.slice(q + 1, close);
      if (/\bfrom\b/.test(body)) throw new Error(`${tag} 不支持 export { ... } from 转发`);
      for (const raw of body.split(',')) {
        const s = raw.trim();
        if (!s) continue;
        const sm = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(s);
        if (!sm) throw new Error(`${tag} 不支持的 export 说明符: ${s}`);
        addGetter(sm[2] || sm[1], sm[1]);
      }
      let end = close + 1;
      while (end < src.length && (src[end] === ' ' || src[end] === '\t')) end++;
      if (src[end] === ';') end++;
      repls.push({ start, end, text: '' });
      continue;
    }
    const fn = /^(async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/.exec(rest);
    if (fn) {
      repls.push({ start, end: start + 6, text: '' });
      addGetter(fn[2], fn[2]);
      continue;
    }
    const cl = /^class\s+([A-Za-z_$][\w$]*)/.exec(rest);
    if (cl) {
      repls.push({ start, end: start + 6, text: '' });
      addGetter(cl[1], cl[1]);
      continue;
    }
    const vd = /^(const|let|var)\b/.exec(rest);
    if (vd) {
      const afterKw = q + vd[0].length;
      let p = afterKw;
      while (p < src.length && (src[p] === ' ' || src[p] === '\t')) p++;
      if (src[p] === '{' || src[p] === '[') throw new Error(`${tag} 不支持解构导出声明的打包(请改写为独立 export)`);
      const end = findStatementEnd(masked, p);
      const segs = splitTopLevelCommas(masked, p, end);
      for (const [a, b] of segs) {
        const seg = src.slice(a, b).trim();
        const nm = /^([A-Za-z_$][\w$]*)/.exec(seg);
        if (!nm) throw new Error(`${tag} 无法解析 export 变量声明: ${seg.slice(0, 60)}`);
        addGetter(nm[1], nm[1]);
      }
      repls.push({ start, end: start + 6, text: '' });
      re.lastIndex = Math.max(re.lastIndex, start + 6);
      continue;
    }
    throw new Error(`${tag} 不支持的 export 形态: ${rest.split('\n')[0].slice(0, 80)}`);
  }
  return { repls, getters };
}

function applyReplacements(src, repls) {
  const sorted = repls.slice().sort((a, b) => a.start - b.start || a.end - b.end);
  let out = '';
  let pos = 0;
  for (const r of sorted) {
    if (r.start < pos) throw new Error(`内部错误:改写区间重叠 (${r.start} < ${pos})`);
    if (r.start < 0 || r.end > src.length || r.end < r.start) throw new Error('内部错误:改写区间越界');
    out += src.slice(pos, r.start) + r.text;
    pos = r.end;
  }
  out += src.slice(pos);
  return out;
}

// 改写一个模块。返回 {code, deps, getters}。
export function transformModule({ id, src, root, deferDeps = null }) {
  const masked = maskNonCode(src);
  const deps = [];
  const repls = [];
  const deferred = [];

  // 1) 静态 import
  const imports = findStaticImports(src, masked);
  for (const im of imports) {
    let spec = im.spec;
    let reqId = spec;
    if (spec.startsWith('./') || spec.startsWith('../')) {
      const r = resolveRelative(id, spec, root);
      reqId = r.id;
      deps.push(r.id);
    } else if (!spec.startsWith('node:')) {
      throw new Error(`[${id}:${lineOf(src, im.start)}] 不支持的模块说明符 "${spec}"(仅支持相对路径与 node: 内建)`);
    }
    let text;
    try {
      text = renderImportClause(im.clause, `__ming_require(${JSON.stringify(reqId)})`);
    } catch (e) {
      throw new Error(`[${id}:${lineOf(src, im.start)}] ${e.message}`);
    }
    if (deferDeps && deferDeps.has(reqId)) {
      // ESM 循环导入(compiler.js <-> opt.js):真实 ESM 靠 live binding 让
      // opt.js 只在函数体内读取 compiler 的 OP/BIN。这里把循环边上的静态
      // import 挪到模块体末尾(getters 之后)再 require,既保证函数体能看到
      // 已初始化的绑定,又不会在依赖初始化中读到空 exports。
      repls.push({ start: im.start, end: im.end, text: '' });
      deferred.push(text);
    } else {
      repls.push({ start: im.start, end: im.end, text });
    }
  }

  // 2) export 声明 / 列表
  const ex = collectExports(id, src, masked);
  repls.push(...ex.repls);

  // 3) 动态字面量 import()
  for (const dy of findDynamicLiteralImports(src, masked)) {
    let reqId = dy.spec;
    if (dy.spec.startsWith('./') || dy.spec.startsWith('../')) {
      const r = resolveRelative(id, dy.spec, root);
      reqId = r.id;
      deps.push(r.id);
    } else if (!dy.spec.startsWith('node:')) {
      throw new Error(`[${id}:${lineOf(src, dy.start)}] 不支持的动态 import 说明符 "${dy.spec}"`);
    }
    repls.push({ start: dy.start, end: dy.end, text: `Promise.resolve(__ming_require(${JSON.stringify(reqId)}))` });
  }

  // 4) import.meta.url
  const metaUrlHits = findImportMetaUrls(src, masked);
  for (const mt of metaUrlHits) {
    repls.push({ start: mt.start, end: mt.end, text: '__ming_metaUrl' });
  }

  // 5) 未处理的 import.meta(非 .url)具名拒绝
  const restMasked = masked.split('');
  for (const mt of metaUrlHits) for (let k = mt.start; k < mt.end; k++) restMasked[k] = ' ';
  const maskedNoMetaUrl = restMasked.join('');
  if (/\bimport\.meta\b/.test(maskedNoMetaUrl)) {
    const mm = /\bimport\.meta\b/.exec(maskedNoMetaUrl);
    throw new Error(`[${id}:${lineOf(src, mm.index)}] 不支持的 import.meta 用法(仅支持 import.meta.url)`);
  }

  let code = applyReplacements(src, repls);
  if (ex.getters.size) {
    const lines = [];
    for (const [exported, local] of ex.getters) {
      lines.push(`;__ming_export(${JSON.stringify(exported)}, function () { return ${local}; });`);
    }
    code += '\n' + lines.join('\n') + '\n';
  }
  return { code, deps, getters: [...ex.getters.keys()], deferred };
}

// 递归发现模块图并返回源码表。动态 import 的相对字面量也纳入(惰性加载)。
export function collectModules({ root, entry = 'bin/ming.js' }) {
  const rootAbs = path.resolve(root);
  const modules = new Map(); // id -> {id, abs, src, masked, deps}
  const queue = [entry];
  while (queue.length) {
    const id = queue.shift();
    if (modules.has(id)) continue;
    const abs = path.resolve(rootAbs, ...id.split('/'));
    if (!fs.existsSync(abs)) throw new Error(`找不到入口/模块文件: ${id} (${abs})`);
    let src = fs.readFileSync(abs, 'utf8');
    if (src.startsWith('#!')) {
      const nl = src.indexOf('\n');
      src = nl < 0 ? '' : '\n' + src.slice(nl + 1); // 保留行数,去掉 shebang
    }
    const masked = maskNonCode(src);
    const { deps } = transformModule({ id, src, root: rootAbs });
    modules.set(id, { id, abs, src, masked, deps });
    for (const d of deps) if (!modules.has(d)) queue.push(d);
  }
  return modules;
}

// Tarjan 强连通分量。返回 Map<id, sccId> 与 scc 大小表;用于识别 ESM 循环导入。
function stronglyConnected(modules) {
  let index = 0;
  const idx = new Map(), low = new Map(), onStack = new Set(), stack = [];
  const comp = new Map(), comps = [];
  const visit = (v) => {
    idx.set(v, index); low.set(v, index); index++;
    stack.push(v); onStack.add(v);
    for (const w of modules.get(v)?.deps ?? []) {
      if (!modules.has(w)) continue;
      if (!idx.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v), idx.get(w)));
      }
    }
    if (low.get(v) === idx.get(v)) {
      const members = [];
      for (;;) {
        const w = stack.pop();
        onStack.delete(w);
        members.push(w);
        comp.set(w, comps.length);
        if (w === v) break;
      }
      comps.push(members);
    }
  };
  for (const v of modules.keys()) if (!idx.has(v)) visit(v);
  return { comp, comps };
}

// 生成可注入 SEA 的 CJS 单文件。options:
//   root, entry, assetKeys (string[]), assetHash (string)
// 返回 { code, moduleIds, bytes }。
export function bundle({ root, entry = 'bin/ming.js', assetKeys = [], assetHash = 'dev' }) {
  const rootAbs = path.resolve(root);
  const modules = collectModules({ root: rootAbs, entry });
  const { comp, comps } = stronglyConnected(modules);
  const bodies = [];
  for (const [id, mod] of modules) {
    const myComp = comp.get(id);
    const deferDeps = new Set();
    for (const d of mod.deps) {
      if (d !== id && modules.has(d) && comp.get(d) === myComp && comps[myComp].length > 1) deferDeps.add(d);
    }
    let { code, deferred } = transformModule({ id, src: mod.src, root: rootAbs, deferDeps });
    if (deferred && deferred.length) code += '\n' + deferred.join('\n') + '\n';
    const isEntry = id === entry;
    const head = `${isEntry ? 'async ' : ''}function (__ming_exports, __ming_require, __ming_export, __ming_metaUrl) {`;
    bodies.push(`  ${JSON.stringify(id)}: ${head}\n${code}\n  }`);
  }
  const assetKeysJson = JSON.stringify(assetKeys);
  const code = `'use strict';
// Generated by scripts/esm-bundle.mjs — do not edit. Source modules are bundled below.
const __nodePath = require('node:path');
const __nodeFs = require('node:fs');
const __nodeOs = require('node:os');
const __nodeUrl = require('node:url');
const __seaApi = (() => { try { return require('node:sea'); } catch { return null; } })();
const __isSea = !!(__seaApi && typeof __seaApi.isSea === 'function' && __seaApi.isSea());
const __ASSET_KEYS = ${assetKeysJson};
const __ASSET_HASH = ${JSON.stringify(assetHash)};
const __DEV_ROOT = ${JSON.stringify(rootAbs)};
const __ENTRY_ID = ${JSON.stringify(entry)};

function __extractAssets() {
  const base = __nodePath.join(__nodeOs.tmpdir(), 'ming-sea', __ASSET_HASH);
  const marker = __nodePath.join(base, '.ming-sea-root.json');
  const valid = () => { try { return __nodeFs.existsSync(marker); } catch { return false; } };
  if (valid()) return base;
  if (!__seaApi || typeof __seaApi.getAsset !== 'function') {
    throw new Error('MING_SEA_ASSETS: 当前运行时不支持 node:sea.getAsset(需要 Node >=20.12 的 SEA API)');
  }
  __nodeFs.mkdirSync(__nodePath.dirname(base), { recursive: true });
  const tmp = base + '.tmp-' + process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  try {
    for (const key of __ASSET_KEYS) {
      const parts = key.split('/');
      const dest = __nodePath.join(tmp, ...parts);
      __nodeFs.mkdirSync(__nodePath.dirname(dest), { recursive: true });
      __nodeFs.writeFileSync(dest, Buffer.from(__seaApi.getAsset(key)));
    }
    __nodeFs.writeFileSync(__nodePath.join(tmp, '.ming-sea-root.json'), JSON.stringify({ schema: 1, hash: __ASSET_HASH, count: __ASSET_KEYS.length }) + '\\n');
    try {
      __nodeFs.renameSync(tmp, base);
    } catch (e) {
      if (valid()) { try { __nodeFs.rmSync(tmp, { recursive: true, force: true }); } catch {} return base; }
      try { __nodeFs.rmSync(base, { recursive: true, force: true }); } catch {}
      __nodeFs.renameSync(tmp, base);
    }
  } catch (e) {
    try { __nodeFs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    throw new Error('MING_SEA_ASSETS: 内嵌资源解包失败: ' + (e && e.message ? e.message : e));
  }
  return base;
}

let __root;
const __envRoot = process.env.MING_SEA_ROOT;
if (__envRoot) {
  __root = __nodePath.resolve(__envRoot);
} else if (__isSea) {
  __root = __nodePath.join(__nodeOs.tmpdir(), 'ming-sea', __ASSET_HASH);
  if (!__nodeFs.existsSync(__nodePath.join(__root, '.ming-sea-root.json'))) __root = __extractAssets();
} else {
  __root = __DEV_ROOT;
}
if (process.env.MING_SEA_DEBUG === '1') {
  process.stderr.write('[sea] isSea=' + __isSea + ' root=' + __root + ' node=' + process.version + '\\n');
}

// 规范 process.argv,让 bin/ming.js 的 process.argv.slice(2) 与 __isCliEntry() 照旧工作:
//   * SEA 里 Node 24 给的是 [exe, exe(占位脚本路径), ...userArgs];把 argv[1] 换成
//     虚拟入口 <root>/bin/ming.js,用户参数仍在 index 2 起(bin 用 slice(2),
//     __isCliEntry() 用 argv[1] 与 import.meta.url 对比 —— 两者都照旧成立);
//   * perf 等子进程会以 [exe, <root>/bin/ming.js, 'version', ...] 形式调用(模拟 node),
//     这时第一个用户参数是脚本路径,先剥掉;
//   * 非 SEA(直接用 node 跑 bundle.cjs)把 argv[1] 换成虚拟入口(保留 argv[2..] 用户参数)。
const __virtualBin = __nodePath.join(__root, 'bin', 'ming.js');
(function () {
  const argv = process.argv;
  if (__isSea) {
    const a0 = String(argv[0] || '');
    const a1 = String(argv[1] || '');
    const placeholder = !!a1 && (__nodePath.resolve(a1) === __nodePath.resolve(a0) || __nodePath.basename(a1) === __nodePath.basename(a0) || __nodePath.basename(a1).toLowerCase() === __nodePath.basename(a0).toLowerCase());
    let userArgs = placeholder ? argv.slice(2) : argv.slice(1);
    if (userArgs.length && (String(userArgs[0]) === __virtualBin || /[\\\\/]bin[\\\\/]ming\\.js$/.test(String(userArgs[0])))) userArgs = userArgs.slice(1);
    argv.length = 1;
    argv.push(__virtualBin, ...userArgs);
  } else if (argv.length > 1) {
    argv[1] = __virtualBin;
  }
})();

const __defs = {
${bodies.join(',\n')}
};
const __cache = Object.create(null);
const __builtinSet = new Set(require('node:module').builtinModules);
function __metaUrlFor(id) {
  return __nodeUrl.pathToFileURL(__nodePath.join(__root, ...id.split('/'))).href;
}
function __ming_require(id) {
  if (id.startsWith('node:') || __builtinSet.has(id)) return require(id);
  const cached = __cache[id];
  if (cached) return cached.exports;
  const def = __defs[id];
  if (!def) throw new Error('MING_SEA_BUNDLE: 未知模块 ' + id);
  const module = { exports: {} };
  __cache[id] = module;
  const ret = def(module.exports, __ming_require, function (name, getter) {
    Object.defineProperty(module.exports, name, { enumerable: true, configurable: true, get: getter });
  }, __metaUrlFor(id));
  if (ret && typeof ret.then === 'function') module.__promise = ret;
  return module.exports;
}
const __entryExports = __ming_require(__ENTRY_ID);
if (__cache[__ENTRY_ID] && __cache[__ENTRY_ID].__promise) {
  __cache[__ENTRY_ID].__promise.catch(function (e) {
    process.nextTick(function () { throw e; });
  });
}
`;
  // 语法自检(只编译不执行):任何未改写的 ESM 语法 / 模板字符串误伤都会在这里失败。
  try {
    new vm.Script(code, { filename: 'ming-sea-bundle.cjs' });
  } catch (e) {
    throw new Error('MING_SEA_BUNDLE_SYNTAX: 打包结果语法检查失败: ' + (e && e.message ? e.message : e));
  }
  return { code, moduleIds: [...modules.keys()], bytes: Buffer.byteLength(code, 'utf8') };
}

// CLI 自检辅助:允许 `node scripts/esm-bundle.mjs --check` 只做打包并打印统计(不注入)。
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const r = bundle({ root, assetKeys: [], assetHash: 'check' });
  process.stdout.write(`bundled ${r.moduleIds.length} modules, ${r.bytes} bytes\n`);
  for (const id of r.moduleIds) process.stdout.write(`  ${id}\n`);
}
