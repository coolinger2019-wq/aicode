// src/verdict.js — ming check --verdict 统一裁决/假设工件的构建与序列化(plan.md §28.3,v1.27.0)。
//
// 定位:只把一次 ming check 已经产生的真实数据(诊断、collectProofs 同源的证明记录、
// 已解析模块 AST、--stub 实际装载结果、--strict-wasm 的 wasmLayerStatus、旗标)整理成
// 确定性的机器可读 JSON。不运行程序、不新增诊断码、不改任何检查/证明语义。
//
// 口径:
//   · 键顺序稳定、LF、结尾换行、无时间戳/随机/绝对临时路径;同输入+同旗标逐字节相同;
//   · proven 只表示 checker 已采集的 QF_LIA Vec 索引边界义务(proof-report 的 kind='proven');
//     不证明终止/资源上界/一般功能正确性/运行时内存安全/外部实现正确性/硬件与 JS 运行时;
//   · obligations / proof_summary 与 proof-report 的 collectProofs 结果同源(去重键 abs+fn);
//   · assumptions 的 extern/host/unsafe/asm 来自本次实际解析出的模块 AST(不猜、不编造),
//     解析失败导致没有可扫描 AST 时 complete=false 并在 note 写明;
//   · engines 只记录本次 check 真正观察到的数据(C 后端/运行结果一律不伪造)。
//
// 纯构建/序列化函数无副作用;writeVerdictAtomic 是唯一的磁盘写入(同目录 tmp+rename)。
// 零第三方依赖、无顶层副作用。

import * as fs from 'node:fs';
import * as path from 'node:path';

export const VERDICT_SCHEMA = 'ming-verdict/1';

// 恒有的诚实边界(静态字符串数组,原样进入 assumptions.not_claimed)。
export const NOT_CLAIMED = Object.freeze([
  '不证明终止性(termination)',
  '不证明资源上界(resource bounds:时间/内存/栈)',
  '不证明一般功能正确性(functional correctness:程序输出是否符合意图)',
  '不证明运行时内存安全(runtime memory safety;unsafe/asm 仅在 C 原生后端真实执行,悬垂/越界是进程级 UB)',
  '不证明外部实现正确性(extern/FFI、--stub 桩契约、host 端口与外部库由调用方信任,不被证明)',
  '不证明硬件与 JS 运行时正确性(Node/V8、操作系统、libc、wasm 宿主实现)',
  'proven 仅指已采集的 QF_LIA 边界义务(Vec 索引),不消除运行时检查(M4003),也不代表其它性质',
]);

// 恒有的「不在 check 裁决内」清单。
export const NOT_CHECKED = Object.freeze([
  '程序运行结果、运行时 panic/退出码与测试块不在 check 裁决内(check 只做静态检查)',
  'wasm 分层只在 --strict-wasm 下验证资格/编译/实例化是否存活,不执行 wasm 代码,不证明运行结果',
  'C 后端与交叉编译路径不在 check 裁决内(未运行 ming cc;无 analyze 数据不写 C 资格结论)',
  'unsafe/asm 块仅在 check 中做静态记录与类型/效果检查;真实执行只在 C 原生后端(ming cc)',
  '运行时契约(M4015)、eval 动态代码、未加载模块与外部实现不在静态检查内',
  '索引边界义务之外的 requires/ensures/invariant 性质不进入 obligations(仅 Vec 索引 QF_LIA 边界义务)',
]);

// 稳定排序/比较用:码元序(不用 localeCompare,避免区域设置影响确定性)。
const cmpStr = (a, b) => {
  const x = a ?? '';
  const y = b ?? '';
  return x < y ? -1 : (x > y ? 1 : 0);
};
const cmpNum = (a, b) => (Number(a ?? 0) - Number(b ?? 0));

function sortRecords(list, keys) {
  return list.slice().sort((a, b) => {
    for (const k of keys) {
      if (k === 'line' || k === 'column') {
        const d = cmpNum(a[k], b[k]);
        if (d !== 0) return d;
      } else {
        const d = cmpStr(a[k], b[k]);
        if (d !== 0) return d;
      }
    }
    return 0;
  });
}

// 模块标识:优先用模块的 absPath 相对 cwd 的归一化路径(POSIX 分隔符),绝对路径在 cwd 外/
// 跨盘时保留(仍归一化分隔符);这样目录模式/多入口下不同目录的同名模块(display file 可能
// 都是 "lib.ming")能被区分,同时 cwd 内的普通输入不引入绝对临时路径。仅作稳定标识,不是
// 新的路径解析规则;同输入+同旗标+同 cwd 逐字节稳定。
export function moduleIdOf(absPath, file, cwd) {
  const src = (typeof absPath === 'string' && absPath.length > 0)
    ? absPath
    : (typeof file === 'string' && file.length > 0 ? file : null);
  if (src === null) return null;
  let p = src;
  if (path.isAbsolute(p)) {
    const base = (typeof cwd === 'string' && cwd.length > 0) ? cwd : process.cwd();
    const rel = path.relative(base, p);
    p = rel ? rel : path.basename(p);
  }
  return p.split(path.sep).join('/').replace(/\\/g, '/');
}

// ---------- 诊断归一(--verdict 的 diagnostics) ----------
// 输入 = 既有 diagJson(diags) 的条目;输出键序稳定:
//   code/name/severity/message/file/line/col/column/endLine/endCol + 可选 hint/fix/notes/
//   proof_obligation_id/solver_status。
// `column` 是 `col` 的别名(plan §28.3 用 column 命名;col 保留以与 check --json 对齐)。
// 缺失位置沿用 check 诊断协议(file=null, line/col=0),不编造额外位置。
export function normalizeDiagnostics(rawDiags) {
  return (rawDiags ?? []).map((d) => {
    const out = {
      code: d.code,
      name: d.name,
      severity: d.severity,
      message: d.message,
      file: d.file ?? null,
      line: d.line ?? 0,
      col: d.col ?? 0,
      column: d.column ?? d.col ?? 0,
      endLine: d.endLine ?? 0,
      endCol: d.endCol ?? 0,
    };
    if (d.hint !== undefined) out.hint = d.hint;
    if (d.fix !== undefined) out.fix = d.fix;
    if (d.notes !== undefined) out.notes = d.notes;
    if (d.proof_obligation_id !== undefined) out.proof_obligation_id = d.proof_obligation_id;
    if (d.solver_status !== undefined) out.solver_status = d.solver_status;
    return out;
  });
}

// ---------- 源码/AST 事实扫描(assumptions 的真实数据来源) ----------
// modules: checker.modules 展平列表(可含多个入口共享的同一模块;按 absPath 去重)。
// parseErrors: 本次诊断是否含词法/语法错误(M1xxx/M2xxx)。
// loadErrors: 本次诊断是否含模块加载失败(M3022/M3025)。
// incomplete/incompleteDetail: 是否有入口未完成检查(checked.length < checkFiles.length)
//   或输入读取告警等——AST 扫描可能遗漏未加载/未检查的模块与声明。
// cwd/dirMode: 记录里的 module = 相对 cwd 的归一化模块标识;dirMode 时 file 按诊断口径
//   归一为模块绝对路径(与非目录模式保持既有 proof-report 展示路径口径)。
// 返回 { modules, complete, note, extern_fns, host_fns, unsafe, asm }。
//   extern_fns: [{ file, module, fn, line, column, lib }]
//   host_fns:   [{ file, module, fn, line, column }]
//   unsafe/asm: [{ file, module, line, column, fn }](fn = 最近的外层 FnDecl 名,无则 null)
export function scanModules(modules, {
  parseErrors = false,
  loadErrors = false,
  incomplete = false,
  incompleteDetail = null,
  cwd = null,
  dirMode = false,
} = {}) {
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
  const extern_fns = [];
  const host_fns = [];
  const unsafe = [];
  const asm = [];
  for (const m of uniq) {
    const program = m.program;
    const modAbs = typeof m.absPath === 'string' ? m.absPath : null;
    const modId = moduleIdOf(modAbs, m.file ?? null, cwd);
    const recFile = (sp) => (dirMode ? (modAbs ?? sp?.file ?? m.file ?? null) : (sp?.file ?? m.file ?? null));
    const items = Array.isArray(program?.items) ? program.items : [];
    for (const item of items) {
      const sp = item?.span;
      const file = recFile(sp);
      if (item?.nt === 'ExternFnDecl') {
        extern_fns.push({
          file, module: modId, fn: item.name, line: sp?.line ?? null, column: sp?.col ?? null,
          lib: item.lib ?? null,
        });
      } else if (item?.nt === 'HostFnDecl') {
        host_fns.push({ file, module: modId, fn: item.name, line: sp?.line ?? null, column: sp?.col ?? null });
      }
    }
    // 通用 AST 遍历:只识别 UnsafeBlock / AsmBlock 节点(块可出现于 fn/lambda/本地 fn/impl 方法);
    // 迭代栈 + WeakSet 防共享节点/环;跳过 span/nameSpan 元数据(无子 AST)。
    const seen = new WeakSet();
    const stack = [{ node: program, fn: null }];
    while (stack.length) {
      const cur = stack.pop();
      const node = cur.node;
      if (!node || typeof node !== 'object') continue;
      if (seen.has(node)) continue;
      seen.add(node);
      if (Array.isArray(node)) {
        for (let i = node.length - 1; i >= 0; i--) stack.push({ node: node[i], fn: cur.fn });
        continue;
      }
      let fnName = cur.fn;
      if (node.nt === 'FnDecl' && typeof node.name === 'string') fnName = node.name;
      if (node.nt === 'UnsafeBlock' || node.nt === 'AsmBlock') {
        const sp = node.span;
        const rec = {
          file: recFile(sp),
          module: modId,
          line: sp?.line ?? null,
          column: sp?.col ?? null,
          fn: fnName ?? null,
        };
        if (node.nt === 'UnsafeBlock') unsafe.push(rec);
        else asm.push(rec);
      }
      const keys = Object.keys(node);
      for (let i = keys.length - 1; i >= 0; i--) {
        const k = keys[i];
        if (k === 'span' || k === 'nameSpan') continue;
        const v = node[k];
        if (v && typeof v === 'object') stack.push({ node: v, fn: fnName });
      }
    }
  }
  let complete = true;
  let note = null;
  const reasons = [];
  if (incomplete) reasons.push(incompleteDetail || '部分入口未完成检查');
  if (loadErrors) reasons.push('存在模块加载失败诊断(M3022/M3025)');
  if (parseErrors) reasons.push('存在词法/语法错误(M1xxx/M2xxx)');
  if (uniq.length === 0) {
    complete = false;
    note = '未获得可扫描的已解析模块(入口在读取/加载阶段失败);extern/unsafe/asm/host_fn 清单不可得,按空数组列出——不代表源码中不存在';
  } else if (reasons.length) {
    complete = false;
    note = `有模块/入口未加载或未完整解析(原因:${reasons.join('、')});assumptions 清单按当前已加载 AST 列出,可能遗漏声明(空数组不代表源码中不存在)`;
  }
  return {
    modules: uniq.length,
    complete,
    note,
    extern_fns: sortRecords(extern_fns, ['module', 'file', 'line', 'column', 'fn', 'lib']),
    host_fns: sortRecords(host_fns, ['module', 'file', 'line', 'column', 'fn']),
    unsafe: sortRecords(unsafe, ['module', 'file', 'line', 'column', 'fn']),
    asm: sortRecords(asm, ['module', 'file', 'line', 'column', 'fn']),
  };
}

// ---------- 证明义务(与 collectProofs/proof-report 同源) ----------
// proofs = collectProofs(checked, false) 的返回值({ summary, functions, summaries })。
// 每条义务保留既有 proof-report 字段(index/kind/obligation/line/col/counterexample/scope/file/fn),
// 追加:
//   id             = `vc:<fn>:<序号>`(序号 1 起,与 proof-report --proof-format smt-lib 的
//                    proof_obligation_id 同一公式;跨模块同名函数时 id 可重复,用 module 区分,
//                    唯一键 = (module, id))
//   module         = 相对 cwd 的归一化模块标识(目录模式/多入口跨目录同名模块可区分;非绝对临时路径)
//   file           = 展示路径;目录模式按诊断口径归一为模块绝对路径(与非目录模式 proof-report 一致)
//   status         = 既有 kind:proven | violated | unproven(violated = 已静态证反例,单列不混入 unknown)
//   column         = col 的别名
//   solver_status  = 内部证明器口径 proven→unsat / violated→sat / unproven→unknown
//                    (与 --proof-format smt-lib 注解同公式;不是外部求解器结论)
export function collectObligations(proofs, { cwd = null, dirMode = false } = {}) {
  const out = [];
  const funcs = Array.isArray(proofs?.functions) ? proofs.functions : [];
  for (const rec of funcs) {
    const obs = Array.isArray(rec?.obligations) ? rec.obligations : [];
    const moduleId = moduleIdOf(rec?.abs, rec?.file, cwd);
    const recFile = dirMode && typeof rec?.abs === 'string' && rec.abs.length > 0 ? rec.abs : null;
    for (let i = 0; i < obs.length; i++) {
      const o = obs[i];
      const kind = o.kind;
      out.push({
        id: `vc:${rec.fn}:${i + 1}`,
        module: moduleId,
        file: recFile ?? o.file,
        fn: o.fn,
        index: o.index,
        kind,
        status: kind,
        obligation: o.obligation,
        line: o.line ?? null,
        col: o.col ?? null,
        column: o.col ?? null,
        counterexample: o.counterexample ?? null,
        scope: o.scope ?? 'body',
        solver_status: kind === 'proven' ? 'unsat' : (kind === 'violated' ? 'sat' : 'unknown'),
      });
    }
  }
  return out;
}

// proof_summary 由实际 obligations 逐条计数(与 proof-report 的 summary 同源互推):
//   total = proven + violated + unproven + unknown;unknown 是保留态(当前 checker 不产出,
//   恒 0;unproven = 证明器放弃判定,不并入 unknown)。collected=false 表示本次没有任何
//   完整采集:所有入口都完成检查且无模块加载失败/词法语法错误;部分入口/模块失败时
//   obligations 仅保留已成功入口的真实记录(可非空),collected=false + not_collected/
//   notes 标明不完整;所有入口在解析/加载阶段失败时数值全 0 占位、notes 写明。
export function buildProofSummary(obligations, proofs, collected = true) {
  const s = { total: 0, proven: 0, violated: 0, unproven: 0, unknown: 0, functions: 0, collected: !!collected };
  for (const o of obligations ?? []) {
    s.total += 1;
    if (o.status === 'proven') s.proven += 1;
    else if (o.status === 'violated') s.violated += 1;
    else if (o.status === 'unproven') s.unproven += 1;
    else s.unknown += 1;
  }
  s.functions = Array.isArray(proofs?.functions) ? proofs.functions.length : 0;
  return s;
}

// ---------- 信任项/假设 ----------
export function buildAssumptions({
  modules,
  parseErrors = false,
  loadErrors = false,
  incomplete = false,
  incompleteDetail = null,
  cwd = null,
  dirMode = false,
  stubEntries = null,
  flags = {},
} = {}) {
  const facts = scanModules(modules, { parseErrors, loadErrors, incomplete, incompleteDetail, cwd, dirMode });
  // --stub 实际装载的桩契约:loaded.index 是「函数名 → 首个生效条目」;排序由构建方保证确定性。
  const stubs = [];
  for (const e of stubEntries ?? []) {
    if (!e) continue;
    stubs.push({ file: e.file ?? e.stub ?? null, fn: e.fn ?? e.name ?? null, line: e.line ?? null });
  }
  const sortedStubs = sortRecords(stubs, ['file', 'line', 'fn']).map((s) => ({ file: s.file, fn: s.fn, line: s.line }));
  const normFlags = {
    strict_wasm: !!flags.strictWasm,
    deny_warnings: !!flags.denyWarnings,
    warn_unproven_index: !!flags.warnUnprovenIndex,
    no_cache: !!flags.noCache,
    json: !!flags.json,
    stub: !!flags.stub,
  };
  return {
    stubs: sortedStubs,
    extern_fns: facts.extern_fns,
    host_fns: facts.host_fns,
    unsafe: facts.unsafe,
    asm: facts.asm,
    flags: normFlags,
    scan: { modules: facts.modules, complete: facts.complete, note: facts.note },
    not_claimed: NOT_CLAIMED.slice(),
    not_checked: NOT_CHECKED.slice(),
  };
}

// ---------- 引擎/后端观察 ----------
// wasm: 只有 --strict-wasm 且检查全过(allOk)才真正调用 wasmLayerStatus(与既有一致);
//       status 取既有聚合 wasm_status: 'ok' | 'fallback' | 'none';未执行 → 'not_checked'。
// files: 每个入口的 { file, status, eligible, reason }(来自 wasmLayerStatus 返回值)。
// c:     check 从不运行 C 后端/交叉编译/资格 analyze → status='not_run', eligible='unknown'
//        (明确写 unknown,不伪造资格结论,也不伪造运行结果)。
export function buildEngines({ wasmRequested = false, wasmChecked = false, wasmStatus = null, wasmFiles = [] } = {}) {
  let wasmNote = null;
  if (!wasmChecked) {
    wasmNote = wasmRequested
      ? '已请求 --strict-wasm,但本次检查存在 error 诊断,未执行 wasm 分层验证(与既有 --strict-wasm 行为一致);不产生 wasm 资格结论'
      : '未带 --strict-wasm:check 不编译/不实例化 wasm,不产生 wasm 资格结论(非 strict 下 wasm 静默回落不可见)';
  }
  return {
    wasm: {
      requested: !!wasmRequested,
      checked: !!wasmChecked,
      status: wasmChecked ? (wasmStatus ?? 'none') : 'not_checked',
      files: (wasmFiles ?? []).map((f) => ({
        file: f.file ?? null,
        status: f.status,
        eligible: typeof f.eligible === 'number' ? f.eligible : 0,
        reason: f.reason ?? null,
      })),
      note: wasmNote,
    },
    c: {
      run: false,
      eligible: 'unknown',
      status: 'not_run',
      note: 'check 不运行 C 后端,也不执行 C 资格 analyze;不在此写 C 资格或运行结论(需另用 ming cc)',
    },
  };
}

// ---------- 裁决文档 ----------
// 键顺序(固定):schema → tool → ok → exit_code → inputs → files → diagnostics → summary →
//   obligations → proof_summary → not_collected → notes → assumptions → engines。
// ok 由最终退出码推导(exit_code===0);exit_code 与 check 退出语义一致:0 通过 / 1 诊断或
// deny-warnings 失败 / 2 --strict-wasm 回落。参数/前置输入错误不产出裁决文档(stderr 具名 exit 1)。
export function buildVerdict({
  version,
  exitCode,
  inputs = [],
  files = [],
  diagnostics = [],
  proofs = null,
  collected = true,
  checkedAny = null,
  modules = [],
  parseErrors = false,
  loadErrors = false,
  incomplete = false,
  incompleteDetail = null,
  cwd = null,
  dirMode = false,
  stubEntries = null,
  flags = {},
  engines = {},
}) {
  const normDiags = normalizeDiagnostics(diagnostics);
  const errors = normDiags.filter((d) => d.severity === 'error').length;
  const warnings = normDiags.filter((d) => d.severity === 'warning').length;
  // 即使 collected=false(部分失败),也保留已成功入口的真实义务记录;是否完整由
  // proof_summary.collected + not_collected/notes 说明,不从成功的输入里丢弃真实数据。
  const obligations = proofs ? collectObligations(proofs, { cwd, dirMode }) : [];
  const proofSummary = buildProofSummary(obligations, proofs, collected);
  const notCollected = [];
  const notes = [];
  if (!collected) {
    notCollected.push('obligations');
    const any = checkedAny === null ? (obligations.length > 0 || (proofs?.functions?.length ?? 0) > 0) : !!checkedAny;
    notes.push(any
      ? '证明记录未完整采集(部分入口未完成检查,或存在未加载/未完整解析的模块);obligations 仅来自已成功检查的部分,可能遗漏未加载模块的义务'
      : '未产生可收集的证明记录(检查在解析/加载阶段失败);obligations 为空不代表没有义务');
  } else if (obligations.length === 0) {
    notes.push('已采集证明记录但索引边界义务数为 0(证明面只覆盖已采集的 Vec 索引 QF_LIA 边界义务;requires/ensures 等其它性质不在此列)');
  }
  return {
    schema: VERDICT_SCHEMA,
    tool: { name: 'ming', version: String(version ?? '') },
    ok: exitCode === 0,
    exit_code: exitCode,
    inputs: (inputs ?? []).map((x) => String(x)),
    files: (files ?? []).map((x) => String(x)),
    diagnostics: normDiags,
    summary: {
      files: (files ?? []).length,
      diagnostics: normDiags.length,
      errors,
      warnings,
    },
    obligations,
    proof_summary: proofSummary,
    not_collected: notCollected,
    notes,
    assumptions: buildAssumptions({
      modules, parseErrors, loadErrors, incomplete, incompleteDetail, cwd, dirMode, stubEntries, flags,
    }),
    engines: buildEngines(engines),
  };
}

// 序列化:2 空格缩进 + 单个结尾 LF(JSON.stringify 把 CR 等控制字符转义,文本内只含 LF)。
export function serializeVerdict(doc) {
  return JSON.stringify(doc, null, 2) + '\n';
}

// 原子写:同目录临时文件(.verdict.<pid>.<n>.tmp,open wx 独占创建)+ fsync + rename 覆盖;
// 任一步失败 → 关闭并 unlink 临时文件,返回 { ok:false, message };成功后不留临时文件。
// 不自动创建父目录(与 --proof-manifest 同口径:路径不可写 = 具名失败)。
export function writeVerdictAtomic(filePath, text) {
  const abs = path.resolve(filePath);
  const dir = path.dirname(abs);
  const base = path.basename(abs);
  let fd = null;
  let tmp = null;
  try {
    for (let n = 0; n < 100; n++) {
      const cand = path.join(dir, `.${base}.${process.pid}.${n}.tmp`);
      try {
        fd = fs.openSync(cand, 'wx');
        tmp = cand;
        break;
      } catch (e) {
        if (e && e.code === 'EEXIST' && n < 99) continue;
        throw e;
      }
    }
    if (fd === null || tmp === null) throw new Error('无法创建临时文件');
    fs.writeFileSync(fd, text, 'utf8');
    try { fs.fsyncSync(fd); } catch { /* 某些文件系统不支持 fsync;rename 仍保证可见性 */ }
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmp, abs);
    tmp = null;
    return { ok: true };
  } catch (e) {
    try { if (fd !== null) fs.closeSync(fd); } catch { /* 尽力而为 */ }
    try { if (tmp !== null) fs.unlinkSync(tmp); } catch { /* 尽力而为 */ }
    return { ok: false, message: String(e?.message ?? e) };
  }
}
