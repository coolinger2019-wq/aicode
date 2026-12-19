// src/contractcoverage.js — ming check --contract-coverage 契约覆盖率指标(plan.md §30.1)。
//
// 定位:只统计本次 ming check 已经解析出的模块 AST 中「有函数体的 FnDecl」是否声明了
// requires/ensures(源码声明面),不运行程序、不新增诊断码、不改任何检查/证明/退出码语义。
// 纯函数、零依赖;模块标识复用 src/verdict.js 的 moduleIdOf(相对 cwd 归一化,跨目录
// 同名模块可区分;cwd 外/跨盘保留绝对)。
//
// 诚实边界(not_claimed 恒随结果输出):
//   · 覆盖率只统计 requires/ensures 的声明,不代表契约充分、正确、被证明或运行时正确;
//   · 未计入 extern fn / host fn / trait 无体签名(不是有函数体的 FnDecl);
//   · 未计入未加载/未解析/未完整检查的模块;complete=false 时仅基于已加载 AST,可能遗漏。

import { moduleIdOf } from './verdict.js';

export const CONTRACT_COVERAGE_SCHEMA = 'ming-contract-coverage/1';

export const NOT_CLAIMED = Object.freeze([
  '覆盖率只统计源码中 requires/ensures 的声明;不代表契约充分、正确、被证明或运行时正确',
  '未计入 extern fn / host fn / trait 无体签名(它们不是有函数体的 FnDecl)',
  '未计入未加载/未解析/未完整检查的模块;complete=false 时统计基于当前已加载 AST,可能遗漏',
  '不影响 check 退出码、诊断与证明结果;覆盖率不是证明义务,也不是程序正确性结论',
]);

const cmpStr = (a, b) => {
  const x = a ?? '';
  const y = b ?? '';
  return x < y ? -1 : (x > y ? 1 : 0);
};
const cmpNum = (a, b) => (Number(a ?? 0) - Number(b ?? 0));

// 确定性排序:module, line, column, fn(码元序;数字按数值比较;Array.sort 稳定)。
function sortFunctions(list) {
  return list.slice().sort((a, b) => {
    return cmpStr(a.module, b.module)
      || cmpNum(a.line, b.line)
      || cmpNum(a.column, b.column)
      || cmpStr(a.fn, b.fn);
  });
}

// 统计口径:有函数体的 FnDecl 才算函数;requires/ensures 非 null 才算「有契约」。
export function summarizeContractCoverage(functions) {
  const list = Array.isArray(functions) ? functions : [];
  const s = {
    functions: list.length,
    with_requires: 0,
    with_ensures: 0,
    with_both: 0,
    with_any: 0,
    without_any: 0,
    percent_with_any: null,
  };
  for (const f of list) {
    const req = f?.requires === true;
    const ens = f?.ensures === true;
    if (req) s.with_requires += 1;
    if (ens) s.with_ensures += 1;
    if (req && ens) s.with_both += 1;
    if (req || ens) s.with_any += 1;
    else s.without_any += 1;
  }
  s.percent_with_any = s.functions === 0 ? null : Math.round((s.with_any * 1000) / s.functions) / 10;
  return s;
}

// 纯收集/构建:
//   modules: checker.modules 展平列表(成功与抛 MingError 的 checker 都收集);按 absPath 去重。
//   opts: { cwd, dirMode, parseErrors, loadErrors, incomplete, incompleteDetail,
//           complete, note } —— 完整性沿用本次 check 口径(同 verdict);也可直接传
//           complete/note。不完整时 complete=false + note 写原因并说明基于已加载 AST 可能遗漏,
//           已加载模块中的函数仍照常统计。
// 返回 { schema, summary, functions, complete, note, not_claimed }(键序固定)。
export function collectContractCoverage(modules, opts = {}) {
  const {
    cwd = null,
    dirMode = false,
    parseErrors = false,
    loadErrors = false,
    incomplete = false,
    incompleteDetail = null,
  } = opts;
  const list = Array.isArray(modules) ? modules : [];
  const seenAbs = new Set();
  const uniq = [];
  for (const m of list) {
    if (!m || !m.program) continue;
    const key = typeof m.absPath === 'string' ? m.absPath : (m.file ?? '');
    if (seenAbs.has(key)) continue;
    seenAbs.add(key);
    uniq.push(m);
  }
  const functions = [];
  for (const m of uniq) {
    const program = m.program;
    const modAbs = typeof m.absPath === 'string' ? m.absPath : null;
    const modId = moduleIdOf(modAbs, m.file ?? null, cwd);
    const recFile = (sp) => (dirMode ? (modAbs ?? sp?.file ?? m.file ?? null) : (sp?.file ?? m.file ?? null));
    // 迭代栈 + WeakSet 防共享节点/环;跳过 span/nameSpan(元数据,无子 AST)。
    // 祖先含 ImplDecl → method;否则 local===true → local;否则 top。
    const seen = new WeakSet();
    const stack = [{ node: program, inImpl: false }];
    while (stack.length) {
      const cur = stack.pop();
      const node = cur.node;
      if (!node || typeof node !== 'object') continue;
      if (seen.has(node)) continue;
      seen.add(node);
      if (Array.isArray(node)) {
        for (let i = node.length - 1; i >= 0; i--) stack.push({ node: node[i], inImpl: cur.inImpl });
        continue;
      }
      const inImpl = cur.inImpl || node.nt === 'ImplDecl';
      if (node.nt === 'FnDecl' && node.body) {
        const sp = node.span;
        const req = node.requires != null;
        const ens = node.ensures != null;
        const kind = inImpl ? 'method' : (node.local === true ? 'local' : 'top');
        functions.push({
          module: modId,
          file: recFile(sp),
          fn: typeof node.name === 'string' ? node.name : String(node.name ?? ''),
          kind,
          line: sp?.line ?? null,
          column: sp?.col ?? null,
          requires: req,
          ensures: ens,
          has_contract: req || ens,
        });
      }
      const keys = Object.keys(node);
      for (let i = keys.length - 1; i >= 0; i--) {
        const k = keys[i];
        if (k === 'span' || k === 'nameSpan') continue;
        const v = node[k];
        if (v && typeof v === 'object') stack.push({ node: v, inImpl });
      }
    }
  }
  const sorted = sortFunctions(functions);
  const summary = summarizeContractCoverage(sorted);

  const reasons = [];
  if (incomplete) reasons.push(incompleteDetail || '部分入口未完成检查');
  if (loadErrors) reasons.push('存在模块加载失败诊断(M3022/M3025)');
  if (parseErrors) reasons.push('存在词法/语法错误(M1xxx/M2xxx)');
  let complete = opts.complete !== undefined ? !!opts.complete : true;
  if (reasons.length) complete = false;
  if (uniq.length === 0) complete = false;
  let note = opts.note ?? null;
  if (!complete && !note) {
    const why = reasons.length ? `原因:${reasons.join('、')}` : '原因:未获得可扫描的已解析模块或检查未完整完成';
    if (uniq.length === 0) {
      note = `未获得可扫描的已解析模块(${why});contract_coverage 按当前已加载 AST 统计(函数列表可能为空),可能遗漏未加载/未检查模块的函数与契约`;
    } else {
      note = `有模块/入口未加载或未完整解析(${why});contract_coverage 仅基于当前已加载 AST 统计,可能遗漏未加载/未检查模块的函数与契约`;
    }
  }
  return {
    schema: CONTRACT_COVERAGE_SCHEMA,
    summary,
    functions: sorted,
    complete,
    note,
    not_claimed: NOT_CLAIMED.slice(),
  };
}

// 同义导出:构建 = 收集(纯函数,无副作用)。
export const buildContractCoverage = collectContractCoverage;

// 序列化:2 空格缩进 + 单个结尾 LF(与 verdict 同口径;JSON.stringify 转义控制字符)。
export function serializeContractCoverage(doc) {
  return JSON.stringify(doc, null, 2) + '\n';
}

// 文本块(确定性;--json 模式不使用此函数)。percent_with_any 为 null(无函数)时显示 n/a。
export function renderContractCoverageText(doc) {
  const s = doc?.summary ?? summarizeContractCoverage([]);
  const pct = s.percent_with_any === null ? 'n/a' : `${s.percent_with_any}%`;
  const lines = [
    `contract-coverage: 函数 ${s.functions}, 有 requires ${s.with_requires}, 有 ensures ${s.with_ensures}, 任一契约 ${s.with_any} (${pct}), 无契约 ${s.without_any}`,
  ];
  for (const f of doc?.functions ?? []) {
    const line = f.line === null || f.line === undefined ? '?' : f.line;
    lines.push(`  [${f.kind}] ${f.module}:${line} fn ${f.fn}: requires=${f.requires ? 'yes' : 'no'} ensures=${f.ensures ? 'yes' : 'no'}`);
  }
  return lines.join('\n') + '\n';
}
