// doc.js — `ming doc` 的文档项构建(单文件与 --index 共用)。
//
// v1.20.0(async v1,T5-B1 F3):本模块从 bin/ming.js 的 collectDocItems/sigType 抽出,
// 行为对**非 async 程序逐字保持**(抽出理由:doc 面的 async 位属于工具链,而 bin/ming.js
// 是主笔独占写者的文件;抽出后 doc 面成为可测模块,主笔接线为一行)。
//
// 契约(async 位,plan §16.3 / ADR-029 §3–§4):
//   - `async` 是**隐式效果**:checker 的 sig.effects 含、FnDecl.effects **不含**
//     (用户显式写 `with async` 时 decl.effects 才含)。因此不能只看 decl.effects:
//       修复前 doc 对 `async fn nested(...) -> i64 with io`(未显式写 async)输出
//       `fn nested(...)`,async 位丢失 —— 与 fmt 的 BUG-1 同族(BUG-3)。
//   - 文档签名的 async 位取 **FnDecl.async**(AST 单一事实来源):
//       签名 = `async fn name(...) -> T with async, io`(隐式 async 必现于效果表首位;
//       用户显式写 `with async` 时**不重复**)。
//   - `--json` 加 `is_async: true`。**取值策略:非 async 函数省略该键**(不写 `false`)——
//     唯一能同时满足「加 schema 位」与「非 async 函数输出逐字不变」的选择;async 函数
//     在 signature 之后追加一个键(键序稳定,便于 diff)。
//   - 名称(name 字段)不变:仍为标识符本身(async 只进签名/detail,见 lsp.js 同款口径)。

// impl 方法/trait 方法的签名(与 fmt.js contractSuffix 同序:requires 前、ensures 后;
// else 消息优先 msgRaw 原样(v0.56 #39 口径),字面量退化 JSON 引号)。
// 附:v1 无 async trait 方法(ADR-029 §8 第 5),但 impl 方法若将来带 async 位同样显式渲染,
// 不静默丢(与非 async 逐字不变)。
function contractSuffixDoc(m, exprSrc) {
  const parts = [];
  const add = (kw, cl) => {
    if (!cl) return;
    const msg = cl.msgRaw != null ? ' else ' + cl.msgRaw : (cl.msg == null ? '' : ' else ' + JSON.stringify(cl.msg));
    parts.push(`${kw} ${exprSrc(cl.expr)}${msg}`);
  };
  add('requires', m.requires);
  add('ensures', m.ensures);
  return parts.length ? ' ' + parts.join(' ') : '';
}

// 效果表渲染:async 为隐式效果 —— decl.effects 不含时补到首位;显式含时不得重复。
export function effectNames(decl) {
  const names = (decl.effects ?? []).map(e => e.name);
  if (decl.async && !names.includes('async')) names.unshift('async');
  return names;
}

function methodSig(m, exprSrc) {
  const ps = m.params.map(p => p.self ? (p.mut ? 'mut self' : 'self') : `${p.name}: ${sigType(p.type)}`).join(', ');
  const names = effectNames(m);
  const eff = names.length ? ` with ${names.join(', ')}` : '';
  const asyncKw = m.async ? 'async ' : '';
  return `${asyncKw}fn ${m.name}(${ps})${m.ret ? ' -> ' + sigType(m.ret) : ''}${eff}${contractSuffixDoc(m, exprSrc)}`;
}

export function collectDocItems(programItems, exprSrc) {
  const items = [];
  for (const it of programItems) {
    if (it.nt === 'FnDecl') {
      const tps = it.tparams.length ? `[${it.tparams.join(', ')}]` : '';
      const params = it.params.map(p => `${p.name}: ${sigType(p.type)}`).join(', ');
      const names = effectNames(it);
      const eff = names.length ? ` with ${names.join(', ')}` : '';
      const asyncKw = it.async ? 'async ' : '';
      const item = {
        kind: 'fn',
        name: it.name,
        line: it.span.line,
        doc: it.docs ?? [],
        signature: `${asyncKw}fn ${it.name}${tps}(${params})${it.ret ? ' -> ' + sigType(it.ret) : ''}${eff}`,
      };
      // 非 async 函数:键完全不出现(逐字向后兼容)。
      if (it.async) item.is_async = true;
      items.push(item);
    } else if (it.nt === 'HostFnDecl') {
      // v1.21(plan §17.4 W2-B / ADR-030 §4.1):宿主端口声明必须出现在 doc 面,否则
      // `ming doc` 漏项(与 v1.20 async 位丢失同族的工具面缺口)。
      // 形态要点:
      //   · 签名前缀是 `host fn`(不是 `async fn`、也不是裸 `fn`)—— 这是三分之一的
      //     声明形态,混写会让文档对读者撒谎;`with host` 不回显(前缀已表达)。
      //   · kind 仍为 'fn':文本输出的既有过滤(fn/struct/enum/const)因此自动包含它,
      //     无需改过滤面(非 host 文件零影响)。
      //   · `is_host: true` 仅在 host 项出现(非 host 项省略该键)——与 is_async 同款
      //     "省略而非 false"策略,保证非 host 输出逐字不变。
      const params = it.params.map(p => `${p.name}: ${sigType(p.type)}`).join(', ');
      const item = {
        kind: 'fn',
        name: it.name,
        line: it.span.line,
        doc: it.docs ?? [],
        signature: `host fn ${it.name}(${params})${it.ret ? ' -> ' + sigType(it.ret) : ''}`,
      };
      item.is_host = true;
      items.push(item);
    } else if (it.nt === 'StructDecl') {
      items.push({ kind: 'struct', name: it.name, line: it.span.line, doc: it.docs ?? [], signature: `struct ${it.name}{ ${it.fields.map(f => `${f.name}: ${sigType(f.type)}`).join(', ')} }` });
    } else if (it.nt === 'EnumDecl') {
      items.push({ kind: 'enum', name: it.name, line: it.span.line, doc: it.docs ?? [], signature: `enum ${it.name} { ${it.variants.map(v => v.name + (v.types.length ? `(${v.types.map(sigType).join(', ')})` : '')).join(', ')} }` });
    } else if (it.nt === 'ConstDecl') {
      items.push({ kind: 'const', name: it.name, line: it.span.line, doc: it.docs ?? [], signature: `const ${it.name}${it.type ? ': ' + sigType(it.type) : ''} = ...` });
    } else if (it.nt === 'TraitDecl') {
      items.push({ kind: 'trait', name: it.name, line: it.span.line, doc: it.docs ?? [], signature: `trait ${it.name} { ${it.methods.map(m => methodSig(m, exprSrc)).join('; ')} }` });
    } else if (it.nt === 'ImplDecl') {
      const tps = it.tparams.length ? `[${it.tparams.join(', ')}]` : '';
      const args = it.typeArgs.length ? `[${it.typeArgs.map(sigType).join(', ')}]` : '';
      items.push({ kind: 'impl', name: `impl ${it.trait} for ${it.typeName}`, line: it.span.line, doc: it.docs ?? [], signature: `impl${tps} ${it.trait} for ${it.typeName}${args} { ${it.methods.map(m => methodSig(m, exprSrc)).join('; ')} }` });
    }
  }
  return items;
}

export function sigType(t) {
  switch (t.nt) {
    case 'TName': return t.name + (t.args.length ? `[${t.args.map(sigType).join(', ')}]` : '');
    case 'TTuple': return `(${t.ts.map(sigType).join(', ')})`;
    case 'TFn': return `(${t.ps.map(sigType).join(', ')}) -> ${sigType(t.ret)}`;
    default: return '?';
  }
}
