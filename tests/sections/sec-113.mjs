secBegin('113');
{
  // ==================== §113 S-1:--proof-format smt-lib(v1.1 首批,plan §4.21)====================
  // 义务 → SMT-LIB 2.0 导出:旗标解析/未知值拒绝/逐字节确定性/结构 sanity/proven 与反例的
  // solver_status 可区分/--json 加法字段(带旗标才出现,无旗标逐字节不变)/无契约行为/
  // --proof-report 并存/保留字重写/循环 scope/不可线性化/多文件/退出码零变化。
  // 规范见 docs/proof-protocol.md;编码模块 src/proofsmt.js(纯函数,判定与编码分离)。
  // Z3 消费验证由 CI z3-verify job(tests/z3_check.mjs;2026-11-26 接入)自动执行——本机无 z3 时
// 该脚本跳过、CI 上真跑;本节仍以严格语法自检器兜底,不谎称已验证。
  const dir113 = path.join(TMP, 'v113');
  fs.mkdirSync(dir113, { recursive: true });
  const mk113 = (name, src) => { const f = path.join(dir113, name); fs.writeFileSync(f, src.endsWith('\n') ? src : src + '\n', 'utf8'); return f; };

  // ---- SMT-LIB 结构自检器(零依赖;规范 §3.1 五条结构不变式 + declare 前置 + 保留字)----
  // 保留字单一事实来源 = src/proofsmt.js 导出(2026-11-23 审查 MINOR-1:双源手抄表先例漂移 HEX≠HEXADECIMAL,废除)。
  const { SMT_RESERVED: SMT_RESERVED_113 } = await import('../src/proofsmt.js');
  const smtStruct113 = (script) => {
    const lines = script.split('\n');
    if (lines[0] !== '(set-logic QF_LIA)') return '首行非 (set-logic QF_LIA)';
    if (lines[lines.length - 1] !== '' || lines[lines.length - 2] !== '(exit)') return '末尾非 (exit)';
    let depth = 0, inPush = 0, checks = 0, seenAssert = false;
    const blockSyms = new Set();
    for (const raw of lines.slice(1, lines.length - 2)) {
      const line = raw.trim();
      if (line === '' || line.startsWith(';')) continue;
      const noStr = line.replace(/"[^"]*"/g, '""'); // 字符串字面量先剥离再数括号
      for (const ch of noStr) {
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        if (depth < 0) return '括号配平(负深度)';
      }
      if (noStr === '(push)') { inPush++; seenAssert = false; blockSyms.clear(); continue; }
      if (noStr === '(pop)') { if (inPush <= 0) return 'pop 无配对 push'; inPush--; continue; }
      const dm = noStr.match(/^\(declare-const (\S+) Int\)$/);
      if (dm) {
        if (inPush === 0) return 'declare-const 在 push 块外';
        if (seenAssert) return 'declare-const 出现在 assert 之后';
        if (blockSyms.has(dm[1])) return `块内重复声明:${dm[1]}`;
        if (SMT_RESERVED_113.has(dm[1])) return `声明了保留字:${dm[1]}`;
        blockSyms.add(dm[1]);
        continue;
      }
      if (noStr.startsWith('(assert ') || noStr.startsWith('(check-sat')) {
        if (inPush === 0) return `块外命令:${line}`;
        if (noStr === '(check-sat)') checks++;
        else seenAssert = true;
        continue;
      }
      if (noStr.startsWith('(set-info ')) { if (inPush > 0) return 'set-info 在 push 块内'; continue; }
      return `未识别命令:${line}`;
    }
    if (depth !== 0) return '括号配平(残余深度)';
    if (inPush !== 0) return 'push/pop 未配平';
    return checks;
  };

  // ---- 语料(proven / violated / unproven / 混合 / 无契约 / 无索引 / 循环 / 保留字 / 不可线性化)----
  const okF = mk113('ok.ming', [
    'fn get(buf: Vec[i64], i: i64) -> i64 requires i >= 0 && i < buf.len() {',
    '    return buf[i];',
    '}',
    'fn main() with io { print(str(get([1, 2], 1))); }',
  ].join('\n'));
  const badF = mk113('bad.ming', [
    'fn f(buf: Vec[i64], n: i64) -> i64 requires n == buf.len() {',
    '    return buf[n];',
    '}',
    'fn main() with io { print(str(f([1, 2], 2))); }',
  ].join('\n'));
  const unprovF = mk113('unprov.ming', [
    'fn g(buf: Vec[i64], n: i64) -> i64 requires n <= buf.len() {',
    '    return buf[n];',
    '}',
    'fn main() with io { print(str(g([1, 2], 0))); }',
  ].join('\n'));
  const mixedF = mk113('mixed.ming', [
    'fn get(buf: Vec[i64], i: i64) -> i64 requires i >= 0 && i < buf.len() {',
    '    return buf[i];',
    '}',
    'fn f(buf: Vec[i64], n: i64) -> i64 requires n == buf.len() {',
    '    return buf[n];',
    '}',
    'fn main() with io { print(str(get([1, 2], 1)) + str(f([1, 2], 2))); }',
  ].join('\n'));
  const emptyF = mk113('empty.ming', 'fn main() with io { print("hi"); }');
  const noidxF = mk113('noidx.ming', [
    'fn h(buf: Vec[i64], n: i64) -> i64 requires n >= 0 { return n + 1; }',
    'fn main() with io { print(str(h([1], 0))); }',
  ].join('\n'));
  const loopF = mk113('loop.ming', [
    'fn sum(buf: Vec[i64], n: i64) -> i64 requires n == buf.len() {',
    '    let mut s = 0;',
    '    for i in 0..n { s += buf[i]; }',
    '    return s;',
    '}',
    'fn main() with io { print(str(sum([1, 2, 3], 3))); }',
  ].join('\n'));
  const resvF = mk113('resv.ming', [
    'fn r(div: i64, buf: Vec[i64]) -> i64 requires div >= 0 && div < buf.len() {',
    '    return buf[div];',
    '}',
    'fn main() with io { print(str(r(0, [1]))); }',
  ].join('\n'));
  const nlF = mk113('nl.ming', [
    'fn nl(buf: Vec[i64], n: i64) -> i64 requires n >= 0 {',
    '    return buf[n * n];',
    '}',
    'fn main() with io { print(str(nl([1], 1))); }',
  ].join('\n'));

  // v113.1 文本模式:旗标接受;stdout 纯脚本;stderr 零输出;退出码 0(零语义变化)
  const r113ok = runMing(['check', okF, '--proof-format', 'smt-lib']);
  check('v113.1:proven 语料文本模式——exit 0/stdout 纯脚本(首行 set-logic,末行 exit)/stderr 空',
    r113ok.code === 0 && r113ok.stderr === '' && r113ok.stdout.startsWith('(set-logic QF_LIA)\n') && r113ok.stdout.endsWith('(exit)\n'),
    `code=${r113ok.code} stderr=${JSON.stringify(r113ok.stderr.slice(0, 120))} head=${JSON.stringify(r113ok.stdout.slice(0, 60))}`);

  // v113.2 违反语料:退出码口径零变化(exit 1 + M3045 在 stderr),脚本仍在 stdout
  const r113bad = runMing(['check', badF, '--proof-format', 'smt-lib']);
  check('v113.2:违反语料退出码零变化——exit 1 + M3045 走 stderr + stdout 仍为完整脚本',
    r113bad.code === 1 && r113bad.stderr.includes('M3045[index-bounds-violated]') && r113bad.stdout.includes('(check-sat)') && !r113bad.stdout.includes('M3045'),
    `code=${r113bad.code} stderr=${JSON.stringify(r113bad.stderr.slice(0, 120))}`);

  // v113.3 未知取值拒绝(空格形式 + 等号形式):不静默,exit 1,不输出脚本
  const r113u1 = runMing(['check', okF, '--proof-format', 'json']);
  const r113u2 = runMing(['check', okF, '--proof-format=json']);
  check('v113.3:未知取值拒绝(--proof-format json / =json 两形式)——exit 1 + stderr 具名(消息同时列出 smt-lib 与 cert;v1.03.0 取值扩展)+ 无脚本输出',
    r113u1.code === 1 && r113u1.stderr.includes('--proof-format 仅支持 "smt-lib" 或 "cert"') && r113u1.stderr.includes('"json"') && !r113u1.stdout.includes('set-logic')
    && r113u2.code === 1 && r113u2.stderr.includes('仅支持 "smt-lib" 或 "cert"') && r113u2.stderr.includes('"json"'),
    `space=${r113u1.code}/${JSON.stringify(r113u1.stderr.slice(0, 80))} eq=${r113u2.code}/${JSON.stringify(r113u2.stderr.slice(0, 80))}`);

  // v113.4 缺值拒绝(解析层)
  const r113u3 = runMing(['check', okF, '--proof-format']);
  check('v113.4:缺值拒绝——exit 1 + "需要一个值"', r113u3.code === 1 && r113u3.stderr.includes('--proof-format 需要一个值'),
    `code=${r113u3.code} stderr=${JSON.stringify(r113u3.stderr.slice(0, 80))}`);

  // v113.5 逐字节确定性:同输入跑两遍,stdout 与 stderr 完全一致
  const r113d1 = runMing(['check', mixedF, '--proof-format', 'smt-lib']);
  const r113d2 = runMing(['check', mixedF, '--proof-format', 'smt-lib']);
  check('v113.5:逐字节确定性——两遍 stdout/stderr 完全一致(无时间戳/无随机序)',
    r113d1.stdout === r113d2.stdout && r113d1.stderr === r113d2.stderr && r113d1.code === r113d2.code,
    `len=${r113d1.stdout.length}/${r113d2.stdout.length}`);

  // v113.6 结构 sanity(全部语料过结构自检器;check-sat 计数 = 2×可编码义务)
  const scripts113 = {};
  for (const [nm, f] of [['ok', okF], ['bad', badF], ['unprov', unprovF], ['mixed', mixedF], ['empty', emptyF], ['noidx', noidxF], ['loop', loopF], ['resv', resvF], ['nl', nlF]]) {
    const rr = runMing(['check', f, '--proof-format', 'smt-lib']);
    scripts113[nm] = rr.stdout;
  }
  const stOk = smtStruct113(scripts113.ok);
  const stMixed = smtStruct113(scripts113.mixed);
  const stAll = ['bad', 'unprov', 'loop', 'resv'].map((nm) => smtStruct113(scripts113[nm])).every((v) => typeof v === 'number');
  check('v113.6:结构 sanity——ok=2 块/mixed=4 块 check-sat;bad/unprov/loop/resv 全过自检器(括号/declare 前置/push-pop 配平/保留字)',
    stOk === 2 && stMixed === 4 && stAll,
    `ok=${JSON.stringify(stOk)} mixed=${JSON.stringify(stMixed)} all=${stAll}`);

  // v113.7 零义务脚本:无契约函数 / 有 requires 无索引 → 头 + "; 无证明义务" + (exit),exit 0
  const emptyWant = ['(set-logic QF_LIA)', '(set-info :source "Ming 证明义务导出(QF_LIA 子集;规范见 docs/proof-protocol.md)")', '; 无证明义务', '(exit)', ''].join('\n');
  const r113e = runMing(['check', emptyF, '--proof-format', 'smt-lib']);
  const r113n = runMing(['check', noidxF, '--proof-format', 'smt-lib']);
  check('v113.7:零义务脚本(empty/无索引两语料)——恰 4 行诚实声明,不伪装成可检事实,exit 0',
    r113e.code === 0 && r113e.stdout === emptyWant && r113n.code === 0 && r113n.stdout === emptyWant,
    `empty=${JSON.stringify(r113e.stdout.slice(0, 80))} noidx=${JSON.stringify(r113n.stdout.slice(0, 80))}`);

  // v113.8 内部判定注释:proven/refuted/unknown 逐块如实(期望文本与义务状态一一对应;
  // refuted 注记携带假设集可满足性豁免口径——2026-11-23 审查 MAJOR-3,见协议 §3.4/§6.2)
  const REFUTED_113 = 'refuted(内部判定违反方向被假设集强制;期望 sat——若外部 unsat,先核对假设集自身可满足性,见协议 §6.2 规则 4)';
  const okProv = (scripts113.ok.match(/proven\(期望 unsat\)/g) ?? []).length;
  const badRef = scripts113.bad.includes(REFUTED_113) && scripts113.bad.includes('unknown(内部未判定;外部结论不设期望)');
  check('v113.8:判定注释如实——ok 恰 2 处 proven(期望 unsat)零 refuted/unknown;bad 同义务含 refuted(豁免口径全文)+ unknown',
    okProv === 2 && !scripts113.ok.includes('refuted') && !scripts113.ok.includes('unknown') && badRef,
    `okProv=${okProv} badRef=${badRef}`);

  // v113.9 --json 义务条目 solver_status 可区分:proven→unsat / violated→sat,id 同一方案
  const r113j = runMing(['check', mixedF, '--json', '--proof-report', '--proof-format', 'smt-lib']);
  let j113 = null;
  try { j113 = JSON.parse(r113j.stdout); } catch { /* 下面的 check 报具名失败 */ }
  const obl113 = (nm) => j113?.proofs?.functions?.find((x) => x.fn === nm)?.obligations ?? [];
  check('v113.9:JSON 义务条目 solver_status 可区分——get(proven)→unsat / f(violated)→sat,id=vc:<fn>:1',
    r113j.code === 1 && j113?.proof_smt?.length > 0
    && obl113('get')[0]?.solver_status === 'unsat' && obl113('get')[0]?.proof_obligation_id === 'vc:get:1'
    && obl113('f')[0]?.solver_status === 'sat' && obl113('f')[0]?.proof_obligation_id === 'vc:f:1',
    `code=${r113j.code} get=${JSON.stringify(obl113('get')[0]?.solver_status)}/${JSON.stringify(obl113('get')[0]?.proof_obligation_id)} f=${JSON.stringify(obl113('f')[0]?.solver_status)}/${JSON.stringify(obl113('f')[0]?.proof_obligation_id)}`);

  // v113.10 诊断加法字段:M3045→sat(vc:f:1);W3105→unknown
  const r113d = runMing(['check', badF, '--json', '--proof-format', 'smt-lib']);
  const j113d = JSON.parse(r113d.stdout);
  const m3045 = j113d.diagnostics.find((x) => x.code === 'M3045');
  const r113w = runMing(['check', unprovF, '--json', '--warn-unproven-index', '--proof-format', 'smt-lib']);
  const j113w = JSON.parse(r113w.stdout);
  const w3105 = j113w.diagnostics.find((x) => x.code === 'W3105');
  check('v113.10:诊断加法字段——M3045 带 proof_obligation_id=vc:f:1 + solver_status=sat;W3105 带 solver_status=unknown',
    m3045?.proof_obligation_id === 'vc:f:1' && m3045?.solver_status === 'sat'
    && w3105?.proof_obligation_id === 'vc:g:1' && w3105?.solver_status === 'unknown',
    `M3045=${JSON.stringify(m3045?.proof_obligation_id)}/${JSON.stringify(m3045?.solver_status)} W3105=${JSON.stringify(w3105?.proof_obligation_id)}/${JSON.stringify(w3105?.solver_status)}`);

  // v113.11 加法式锁定:无旗标 --json 既有键集逐字不变;带旗标恰增 2 键,共同字段值相等
  const jBase = JSON.parse(runMing(['check', badF, '--json']).stdout);
  const baseKeys = Object.keys(jBase.diagnostics[0]);
  const wantKeys = ['code', 'name', 'severity', 'message', 'file', 'line', 'col', 'endLine', 'endCol', 'hint'];
  const withKeys = Object.keys(j113d.diagnostics[0]);
  const commonSame = wantKeys.every((k) => JSON.stringify(jBase.diagnostics[0][k]) === JSON.stringify(j113d.diagnostics[0][k]));
  check('v113.11:加法式锁定——无旗标诊断键集恰为既有 10 键且无 proof_smt;带旗标恰增 proof_obligation_id/solver_status 两键,共同字段逐字相等',
    JSON.stringify(baseKeys) === JSON.stringify(wantKeys) && !('proof_smt' in jBase)
    && withKeys.length === wantKeys.length + 2 && withKeys.includes('proof_obligation_id') && withKeys.includes('solver_status') && commonSame,
    `base=${JSON.stringify(baseKeys)} with=${JSON.stringify(withKeys)} same=${commonSame}`);

  // v113.12 --proof-report 并存:文本 stdout = 摘要行 + 脚本;JSON proofs 与 proof_smt 共存
  const r113p = runMing(['check', mixedF, '--proof-report', '--proof-format', 'smt-lib']);
  const setLogicAt = r113p.stdout.indexOf('(set-logic QF_LIA)');
  check('v113.12:--proof-report 并存——文本 stdout 先摘要行(义务 1,proven/violated)后脚本;JSON proofs+proof_smt 同对象',
    r113p.code === 1 && setLogicAt > 0 && r113p.stdout.slice(0, setLogicAt).includes('义务 1') && r113p.stdout.includes('proven 1') && r113p.stdout.includes('violated 1')
    && 'proofs' in j113 && 'proof_smt' in j113,
    `code=${r113p.code} setLogicAt=${setLogicAt} head=${JSON.stringify(r113p.stdout.slice(0, 80))}`);

  // v113.13 循环义务:scope: loop 注释 + i$0 符号 + 区间约束入假设集
  check('v113.13:循环义务——scope: loop 注记/i$0 声明/区间约束 (<= 0 i$0) 与 (< i$0 n) 断言,两方向 proven',
    scripts113.loop.includes('(scope: loop)') && scripts113.loop.includes('(declare-const i$0 Int)')
    && scripts113.loop.includes('(assert (<= 0 i$0))') && scripts113.loop.includes('(assert (< i$0 n))')
    && (scripts113.loop.match(/proven\(期望 unsat\)/g) ?? []).length === 2,
    `has=${scripts113.loop.includes('(scope: loop)')}/${scripts113.loop.includes('(declare-const i$0 Int)')} prov=${(scripts113.loop.match(/proven\(期望 unsat\)/g) ?? []).length}`);

  // v113.14 保留字重写:参数名 div → div_v(双射;原样保留面不动)
  check('v113.14:保留字重写——div 参数声明为 div_v,原符号 div 不再出现于 declare',
    scripts113.resv.includes('(declare-const div_v Int)') && !scripts113.resv.includes('(declare-const div Int)') && scripts113.resv.includes('(>= div_v 0)'),
    `has=${scripts113.resv.includes('(declare-const div_v Int)')}/${scripts113.resv.includes('(>= div_v 0)')}`);

  // v113.15 不可线性化义务:目标未编码 → 只留注释,无 check-sat;W3105 仍 unknown
  const stNl = smtStruct113(scripts113.nl);
  const r113nl = runMing(['check', nlF, '--json', '--warn-unproven-index', '--proof-format', 'smt-lib']);
  const j113nl = JSON.parse(r113nl.stdout);
  const wNl = j113nl.diagnostics.find((x) => x.code === 'W3105');
  check('v113.15:不可线性化义务(n*n)——脚本含诚实注释且 0 个 check-sat(仍过结构自检);W3105=unknown/id=vc:nl:1',
    scripts113.nl.includes('索引表达式不可线性化') && stNl === 0
    && wNl?.proof_obligation_id === 'vc:nl:1' && wNl?.solver_status === 'unknown',
    `stNl=${JSON.stringify(stNl)} W=${JSON.stringify(wNl?.proof_obligation_id)}/${JSON.stringify(wNl?.solver_status)}`);

  // v113.16 多文件:文件分节注释按命令行顺序;义务 id 各文件独立
  const r113m = runMing(['check', mixedF, resvF, '--proof-format', 'smt-lib']);
  const filesAt = [...r113m.stdout.matchAll(/; ===== 文件:(.+) =====/g)].map((m) => m[1]);
  check('v113.16:多文件——两处文件分节按命令行顺序(mixed 前 resv 后),结构与 id 方案跨文件一致',
    r113m.code === 1 && filesAt.length === 2 && filesAt[0].endsWith('mixed.ming') && filesAt[1].endsWith('resv.ming')
    && smtStruct113(r113m.stdout) === 6,
    `code=${r113m.code} files=${JSON.stringify(filesAt)} checks=${JSON.stringify(smtStruct113(r113m.stdout))}`);

  // v113.17 其他命令不消费:run 忽略 --proof-format(值被解析但程序照常运行,非脚本输出)
  const r113r = runMing(['run', emptyF, '--proof-format', 'smt-lib']);
  check('v113.17:ming run 不消费旗标——程序输出 hi(非 SMT 脚本),exit 0',
    r113r.code === 0 && r113r.stdout === 'hi\n' && !r113r.stdout.includes('set-logic'),
    `code=${r113r.code} out=${JSON.stringify(r113r.stdout.slice(0, 40))}`);

  // v113.18 无旗标 --proof-report 黄金零校准:义务条目键集恰为既有 8 键(无新增字段)
  const jNoFlag = JSON.parse(runMing(['check', unprovF, '--json', '--proof-report']).stdout);
  const obKeys = Object.keys(jNoFlag.proofs.functions[0].obligations[0]);
  const wantObKeys = ['file', 'fn', 'index', 'kind', 'obligation', 'line', 'col', 'counterexample', 'scope'];
  check('v113.18:无旗标 --proof-report 零校准——义务条目恰为既有 9 键,无 proof_obligation_id/solver_status',
    JSON.stringify(obKeys) === JSON.stringify(wantObKeys) && !('proof_smt' in jNoFlag),
    `keys=${JSON.stringify(obKeys)}`);

  // v113.19 审查修复回归(2026-11-23 独立审查 3 MAJOR):_ 保留字重写 / 跨行索引注释空白折叠 /
  // refuted 假设集不可满足豁免语料(n+m<=len 差分编码 skip 形态,外部必答 unsat)。
  const usF = mk113('us.ming', [
    'fn pick(buf: Vec[i64], _: i64) -> i64 requires _ >= 0 && _ < buf.len() {',
    '    return buf[_];',
    '}',
    'fn main() with io { print(str(pick([1, 2], 1))); }',
  ].join('\n'));
  const mlineF = mk113('mline.ming', [
    'fn m(buf: Vec[i64], n: i64) -> i64 requires n >= 0 && n + 1 < buf.len() {',
    '    return buf[',
    '        n + 1',
    '    ];',
    '}',
    'fn main() with io { print(str(m([1, 2], 0))); }',
  ].join('\n'));
  const lsatF = mk113('lsat.ming', [
    'fn ls(buf: Vec[i64], n: i64, m: i64) -> i64 requires n >= 1 && m >= 1 && n + m <= buf.len() && buf.len() <= 1 {',
    '    return buf[n];',
    '}',
    'fn main() with io { print(str(ls([1], 1, 1))); }',
  ].join('\n'));
  const r113us = runMing(['check', usF, '--proof-format', 'smt-lib']);
  const r113ml = runMing(['check', mlineF, '--proof-format', 'smt-lib']);
  const r113ls = runMing(['check', lsatF, '--proof-format', 'smt-lib']);
  // 裸 token 行检测:非空行必须以 ; 或 ( 起(注释破裂即脚本非法——SMT-LIB 注释以 ; 起行、行尾终止)
  const mlLinesOk = r113ml.stdout.split('\n').every((l) => l === '' || l.startsWith(';') || l.startsWith('('));
  const lsM3045 = (() => { try { return JSON.parse(runMing(['check', lsatF, '--json', '--proof-format', 'smt-lib']).stdout).diagnostics.some((d) => d.code === 'M3045' && d.solver_status === 'sat'); } catch { return false; } })();
  check('v113.19:审查 MAJOR-1/2/3 回归——_ 参数声明 __v(保留字)/跨行索引注释折叠单行无裸 token/refuted 语料带假设集豁免口径注记 + M3045 solver_status=sat',
    r113us.code === 0 && r113us.stdout.includes('(declare-const __v Int)') && smtStruct113(r113us.stdout) === 2
    && r113ml.code === 0 && smtStruct113(r113ml.stdout) === 2 && mlLinesOk && r113ml.stdout.includes('索引 n + 1(scope: body)')
    && r113ls.code === 1 && r113ls.stdout.includes(REFUTED_113) && smtStruct113(r113ls.stdout) === 2 && lsM3045,
    `us=${r113us.code}/${r113us.stdout.includes('(declare-const __v Int)')} ml=${r113ml.code}/${mlLinesOk}/${r113ml.stdout.includes('索引 n + 1(scope: body)')} ls=${r113ls.code}/${r113ls.stdout.includes(REFUTED_113)}/${lsM3045}`);

  // ==================== v1.02.6 R-20:provenance manifest(ADR-013)====================
  // sidecar 确定性出处清单:旗标组合(缺 --proof-format / 缺值 / `-` 拒绝并给替代指引)/
  // 字段形状与固定序/solver 恒 null/义务 id 与内部判定原值(与 --proof-report 聚合一致)/
  // 确定性双跑逐字节/pass_hash 独立复算(含作用域敏感度)/sources sha256 独立复算
  // (含 use 依赖与相对展示路径)/--json additive 与落盘同构造/无旗标输出逐字节不变。
  // 规范:docs/proof-protocol.md §4.5;实现:src/manifest.js(纯构造段)。
  const { computePassHash: passHash113 } = await import('../src/manifest.js');
  // pass_hash 范围 = 协议 §4.5 的硬编码三文件表(审查 MINOR-4:独立复算不许引用实现导出,
  // 否则实现改范围时测试会跟着改而失去独立性)。
  const PASS_FILES_LITERAL_113 = ['src/checker.js', 'src/prover.js', 'src/proofsmt.js'];
  const manifestPath113 = path.join(dir113, 'mixed.manifest.json');
  const prevManifest113 = path.join(dir113, 'mixed.manifest.prev.json');

  // v113.20 旗标组合:缺 --proof-format(空格/= 两形式)→ exit 1 具名(v1.03.1:消息列出
  // smt-lib 与 cert 两取值——manifest v2 放开 cert);缺值 → 解析层"需要一个值";
  // `-`(空格/= 两形式)→ exit 1 具名 + 替代指引(写文件),零工件输出、零 manifest 落盘。
  const rMnoFmt = runMing(['check', okF, '--proof-manifest', manifestPath113]);
  const rMnoFmtEq = runMing(['check', okF, '--proof-manifest=' + manifestPath113]);
  const rMval = runMing(['check', okF, '--proof-format', 'smt-lib', '--proof-manifest']);
  const rMstdout = runMing(['check', okF, '--proof-format', 'smt-lib', '--proof-manifest', '-']);
  const rMstdoutEq = runMing(['check', okF, '--proof-format=smt-lib', '--proof-manifest=-']);
  check('v113.20:--proof-manifest 旗标组合——缺 --proof-format(空格/= 两形式)exit 1 具名(消息含 smt-lib 与 cert);缺值"需要一个值";`-`(两形式)exit 1 具名 + 替代指引 + 零工件/零落盘',
    rMnoFmt.code === 1 && rMnoFmt.stdout === '' && rMnoFmt.stderr.includes('--proof-manifest 需要与 --proof-format smt-lib 或 cert 同用')
    && rMnoFmtEq.code === 1 && rMnoFmtEq.stderr.includes('需要与 --proof-format smt-lib 或 cert 同用')
    && rMval.code === 1 && rMval.stderr.includes('--proof-manifest 需要一个值')
    && rMstdout.code === 1 && rMstdout.stdout === '' && rMstdout.stderr.includes('不支持 "-"') && rMstdout.stderr.includes('文件路径')
    && rMstdoutEq.code === 1 && rMstdoutEq.stdout === '' && rMstdoutEq.stderr.includes('文件路径')
    && !fs.existsSync(manifestPath113),
    `noFmt=${rMnoFmt.code}/${JSON.stringify(rMnoFmt.stderr.slice(0, 90))} val=${rMval.code}/${JSON.stringify(rMval.stderr.slice(0, 60))} dash=${rMstdout.code}/${JSON.stringify(rMstdout.stderr.slice(0, 90))} dashEq=${rMstdoutEq.code} exists=${fs.existsSync(manifestPath113)}`);

  // v113.21 字段形状 + 版本同源 + 义务一致性(与 §4.2 --proof-report 聚合口径互推)+
  // unknown 不折叠(low 原值)+ 零义务空数组。
  const rMjson = runMing(['check', mixedF, '--json', '--proof-report', '--proof-format', 'smt-lib', '--proof-manifest', manifestPath113]);
  let jM = null, mRaw = '', m = null;
  try { jM = JSON.parse(rMjson.stdout); mRaw = fs.readFileSync(manifestPath113, 'utf8'); m = JSON.parse(mRaw); } catch { /* 下方 check 具名失败 */ }
  const emptyMan113 = path.join(dir113, 'empty.manifest.json');
  const rMempty = runMing(['check', emptyF, '--json', '--proof-format', 'smt-lib', '--proof-manifest', emptyMan113]);
  let mEmpty = null;
  try { mEmpty = JSON.parse(fs.readFileSync(emptyMan113, 'utf8')); } catch { /* 下方 check 具名失败 */ }
  const verRaw = runMing(['version']).stdout.trim();
  const ver113 = (verRaw.match(/v(\d+\.\d+\.\d+)/) ?? [])[1];
  const verPkg113 = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const kindFromVerdict113 = (iv) => iv.low === 'proven' && iv.high === 'proven' ? 'proven'
    : (iv.low === 'refuted' || iv.high === 'refuted') ? 'violated' : 'unproven';
  const reportObl113 = jM?.proofs?.functions?.flatMap((f) => f.obligations.map((o) => ({ id: o.proof_obligation_id, kind: o.kind }))) ?? [];
  const manObl113 = (m?.obligations ?? []).map((o) => ({ id: o.id, kind: kindFromVerdict113(o.internal_verdict) }));
  const wantTop113 = ['manifest_format', 'spec', 'tool', 'collection', 'integer_model', 'engine_contract', 'obligations', 'solver', 'artifacts'];
  check('v113.21:manifest 字段形状——顶层 9 键固定序(v1 的 8 键原序 + 末尾 artifacts)/format=2/spec/tool.version 与 ming version 及 package.json 同源/pass_hash 前缀/integer_model 与 engine_contract 逐字/solver===null/smt 模式义务条目仍为 v1 三键(无 cert)/义务 id+方向与 --proof-report 聚合互推/unknown 不折叠/零义务空数组',
    rMjson.code === 1 && m !== null
    && JSON.stringify(Object.keys(m)) === JSON.stringify(wantTop113)
    && m.manifest_format === 2 && m.spec === 'ming-proof-protocol/1'
    && m.tool?.name === 'ming' && m.tool?.version === ver113 && ver113 === verPkg113
    && m.collection?.pass === 'checkIndexBoundsStatically'
    && /^sha256:[0-9a-f]{64}$/.test(m.collection?.pass_hash ?? '')
    && JSON.stringify(m.integer_model) === JSON.stringify({ domain: 'Int', semantics: 'i64 checked', overflow: 'panic M4002' })
    && JSON.stringify(m.engine_contract) === JSON.stringify({ eval_order: 'source-order (v1.2.5: #90/#92/#93 materialized)', differential: '4 legs × 40 programs (PR: seed 44044 × 25; nightly: 3 seeds × 120)' })
    && m.solver === null
    && JSON.stringify(m.obligations.map((o) => o.id)) === JSON.stringify(['vc:get:1', 'vc:f:1'])
    && m.obligations.every((o) => JSON.stringify(Object.keys(o)) === JSON.stringify(['id', 'scope', 'internal_verdict']))
    && m.obligations.every((o) => o.scope === 'body'
      && ['proven', 'refuted', 'unknown'].includes(o.internal_verdict.low)
      && ['proven', 'refuted', 'unknown'].includes(o.internal_verdict.high))
    && m.obligations.some((o) => o.id === 'vc:get:1' && o.internal_verdict.low === 'proven' && o.internal_verdict.high === 'proven')
    && m.obligations.some((o) => o.id === 'vc:f:1' && o.internal_verdict.low === 'unknown' && o.internal_verdict.high === 'refuted')
    && JSON.stringify(reportObl113) === JSON.stringify(manObl113)
    && scripts113.mixed.includes('vc:get:1') && scripts113.mixed.includes('vc:f:1')
    && JSON.stringify(Object.keys(m.artifacts ?? {})) === JSON.stringify(['smt_lib_sha256'])
    && /^sha256:[0-9a-f]{64}$/.test(m.artifacts?.smt_lib_sha256 ?? '')
    && rMempty.code === 0 && Array.isArray(mEmpty?.obligations) && mEmpty.obligations.length === 0
    && mEmpty.collection.sources.length === 1
    && JSON.stringify(Object.keys(mEmpty.artifacts ?? {})) === JSON.stringify(['smt_lib_sha256']),
    `code=${rMjson.code} keys=${JSON.stringify(Object.keys(m ?? {}))} ver=${ver113}/${verPkg113}/${m?.tool?.version} obl=${JSON.stringify(manObl113)} report=${JSON.stringify(reportObl113)} solver=${JSON.stringify(m?.solver)} artifacts=${JSON.stringify(m?.artifacts)} empty=${rMempty.code}/${JSON.stringify(mEmpty?.obligations)}`);

  // v113.22 逐字节确定性:独立进程双跑;末尾恰一个 LF、无 CR(UTF-8 LF 口径);
  // 文本模式 stdout 与不带 manifest 的脚本输出逐字节相同(旁车不改变脚本字节)。
  const rMd1 = runMing(['check', mixedF, '--proof-format', 'smt-lib', '--proof-manifest', manifestPath113]);
  fs.copyFileSync(manifestPath113, prevManifest113);
  const rMd2 = runMing(['check', mixedF, '--proof-format', 'smt-lib', '--proof-manifest', manifestPath113]);
  const rMscriptOnly = runMing(['check', mixedF, '--proof-format', 'smt-lib']);
  const mBytes1 = fs.readFileSync(prevManifest113);
  const mBytes2 = fs.readFileSync(manifestPath113);
  check('v113.22:manifest 逐字节确定性——独立进程两遍字节完全一致;UTF-8 LF、末尾恰一个换行、无 CR;文本模式 stderr 回执一行且 stdout 与不带 manifest 的脚本逐字节相同',
    rMd1.code === 1 && rMd2.code === 1 && mBytes1.length > 0 && mBytes1.equals(mBytes2)
    && mBytes1[mBytes1.length - 1] === 0x0A && mBytes1[mBytes1.length - 2] !== 0x0A && !mBytes1.includes(0x0D)
    && rMd1.stderr.includes('provenance manifest 已写入') && rMd1.stdout.startsWith('(set-logic QF_LIA)\n')
    && rMd1.stdout === rMscriptOnly.stdout && rMd1.code === rMscriptOnly.code
    && mRaw === JSON.stringify(m, null, 2) + '\n',
    `code=${rMd1.code}/${rMd2.code} bytes=${mBytes1.length}/${mBytes2.length} tail=${[...mBytes1.slice(-2)]} cr=${mBytes1.includes(0x0D)} scriptSame=${rMd1.stdout === rMscriptOnly.stdout} stderr=${JSON.stringify(rMd1.stderr.slice(0, 100))}`);

  // v113.23 pass_hash 独立复算:测试侧按协议拼接方案(硬编码三文件表)重算,实例化副本
  // 同内容同值、改一字节必变(作用域敏感度;不触碰仓库源文件)。
  const recomputePass113 = (root) => {
    const h = createHash('sha256');
    h.update('ming-proof-protocol/1\n', 'utf8');
    for (const rel of PASS_FILES_LITERAL_113) {
      const bytes = fs.readFileSync(path.join(root, ...rel.split('/')));
      h.update(rel + '\n' + createHash('sha256').update(bytes).digest('hex') + '\n', 'utf8');
    }
    return 'sha256:' + h.digest('hex');
  };
  const copyRoot113 = path.join(dir113, 'passcopy');
  fs.mkdirSync(path.join(copyRoot113, 'src'), { recursive: true });
  for (const rel of PASS_FILES_LITERAL_113) fs.copyFileSync(path.join(ROOT, rel), path.join(copyRoot113, rel));
  const hashRepo113 = recomputePass113(ROOT);
  const hashCopied113 = recomputePass113(copyRoot113);
  const hashImplCopy113 = passHash113(copyRoot113);
  fs.appendFileSync(path.join(copyRoot113, 'src', 'proofsmt.js'), '\n; provenance sensitivity probe\n', 'utf8');
  const hashMut113 = recomputePass113(copyRoot113);
  check('v113.23:pass_hash 独立复算——测试侧按协议方案对 checker/prover/proofsmt 三文件重算 == manifest 值;副本同内容同值(实现同方案)、改 proofsmt 一字节必变',
    m !== null && m.collection.pass_hash === hashRepo113 && hashCopied113 === hashRepo113
    && hashImplCopy113 === hashCopied113 && hashMut113 !== hashRepo113,
    `man=${m?.collection?.pass_hash} repo=${hashRepo113} copy=${hashCopied113} impl=${hashImplCopy113} mut=${hashMut113}`);

  // v113.24 sources sha256 独立复算:相对展示路径原样(§3.3,不绝对化)/原始字节哈希/
  // use 依赖入 sources(其义务入 obligations)。
  fs.writeFileSync(path.join(dir113, 'ok.manifest.json'), '', 'utf8');
  const rMrel = runMing(['check', 'ok.ming', '--json', '--proof-format', 'smt-lib', '--proof-manifest', 'ok.manifest.json'], { cwd: dir113 });
  let mRel = null;
  try { mRel = JSON.parse(fs.readFileSync(path.join(dir113, 'ok.manifest.json'), 'utf8')); } catch { /* 下方具名失败 */ }
  const depDir113 = path.join(dir113, 'dep');
  fs.mkdirSync(depDir113, { recursive: true });
  fs.writeFileSync(path.join(depDir113, 'dep.ming'), [
    'pub fn pick(buf: Vec[i64], i: i64) -> i64 requires i >= 0 && i < buf.len() {',
    '    return buf[i];',
    '}',
    '',
  ].join('\n'), 'utf8');
  fs.writeFileSync(path.join(depDir113, 'main.ming'), [
    'use dep;',
    'fn main() with io { print(str(dep.pick([1], 0))); }',
    '',
  ].join('\n'), 'utf8');
  const rMdep = runMing(['check', 'main.ming', '--json', '--proof-format', 'smt-lib', '--proof-manifest', 'main.manifest.json'], { cwd: depDir113 });
  let mDep = null;
  try { mDep = JSON.parse(fs.readFileSync(path.join(depDir113, 'main.manifest.json'), 'utf8')); } catch { /* 下方具名失败 */ }
  const shaRaw113 = (p) => 'sha256:' + createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  const depFiles113 = (mDep?.collection?.sources ?? []).map((s) => s.file);
  check('v113.24:sources 复算——单文件 file="ok.ming" 相对路径原样 + sha256 原始字节独立复算;use 依赖 dep.ming 按加载序入 sources(展示路径相对)且其义务入 obligations',
    rMrel.code === 0 && mRel?.collection?.sources?.length === 1
    && mRel.collection.sources[0].file === 'ok.ming'
    && mRel.collection.sources[0].sha256 === shaRaw113(path.join(dir113, 'ok.ming'))
    && rMdep.code === 0 && JSON.stringify(depFiles113) === JSON.stringify(['main.ming', 'dep.ming'])
    && mDep?.collection?.sources?.[0]?.sha256 === shaRaw113(path.join(depDir113, 'main.ming'))
    && mDep?.collection?.sources?.[1]?.sha256 === shaRaw113(path.join(depDir113, 'dep.ming'))
    && JSON.stringify(mDep?.obligations?.map((o) => o.id)) === JSON.stringify(['vc:pick:1'])
    && mDep?.obligations?.[0]?.internal_verdict?.low === 'proven' && mDep?.obligations?.[0]?.internal_verdict?.high === 'proven',
    `rel=${rMrel.code}/${JSON.stringify(mRel?.collection?.sources)} want=${shaRaw113(path.join(dir113, 'ok.ming'))} dep=${rMdep.code}/${JSON.stringify(depFiles113)} obl=${JSON.stringify(mDep?.obligations?.map((o) => o.id))}`);

  // v113.25 --json additive 同构造 + 无旗标零变化:proof_manifest 与落盘深相等;
  // **原始字节**比较——带 manifest 输出的前缀(到 proof_manifest 前)与不带 manifest 的
  // 输出逐字节相同(不 parse 重排);无旗标 --json/文本两遍逐字节一致且无 manifest 回执。
  const rMbase = runMing(['check', mixedF, '--json', '--proof-report', '--proof-format', 'smt-lib']);
  const baseHead113 = rMbase.stdout.slice(0, rMbase.stdout.lastIndexOf('\n}'));
  const additiveRaw113 = baseHead113.length > 0
    && rMjson.stdout.startsWith(baseHead113 + ',\n  "proof_manifest": ')
    && rMjson.stdout.endsWith('\n}\n');
  const baseJson1 = runMing(['check', mixedF, '--json']);
  const baseJson2 = runMing(['check', mixedF, '--json']);
  const baseText = runMing(['check', mixedF]);
  check('v113.25:--json additive——proof_manifest 与落盘文件深相等;带 manifest 输出在 proof_manifest 之前的字节与不带 manifest 输出逐字节相同(原始字节,不 parse 重排);无旗标 --json/文本两遍逐字节一致、无 manifest 字段与回执',
    JSON.stringify(jM?.proof_manifest) === JSON.stringify(m) && additiveRaw113
    && baseJson1.stdout === baseJson2.stdout && !baseJson1.stdout.includes('proof_manifest')
    && baseText.stdout === '' && !baseText.stderr.includes('provenance manifest'),
    `same=${JSON.stringify(jM?.proof_manifest) === JSON.stringify(m)} additiveRaw=${additiveRaw113} twice=${baseJson1.stdout === baseJson2.stdout} leak=${baseJson1.stdout.includes('proof_manifest')}/${baseText.stderr.includes('provenance manifest')}`);

  // v113.26 项目模式(审查 MAJOR-1;v1.03.1 v2 语义更新):裸 check + ming.toml 时 sources.file
  // 必须是项目相对路径(相对 ming.toml 所在目录);**v1 面(除 artifacts 外全部字段)在两个不同
  // 临时根下逐字节相同**;同一根重跑 manifest 逐字节相同(v2 的权威确定性口径)。
  // 已知例外(§4.5 v2 / §3.3 传导):脚本文件分节在项目模式沿用入口解析路径(绝对),而 v2 的
  // artifacts 如实绑定该脚本字节 ⇒ 两个不同根下 artifacts.smt_lib_sha256 必然不同、manifest
  // 字节不同——差异**仅限** artifacts(本断言锁定该限制,不假装跨根字节相同)。
  const projA113 = path.join(dir113, 'projA');
  const projB113 = path.join(dir113, 'projB');
  const projSrc113 = [
    'fn get(buf: Vec[i64], i: i64) -> i64 requires i >= 0 && i < buf.len() {',
    '    return buf[i];',
    '}',
    'fn main() with io { print(str(get([1, 2], 1))); }',
    '',
  ].join('\n');
  for (const d of [projA113, projB113]) {
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'main.ming'), projSrc113, 'utf8');
    fs.writeFileSync(path.join(d, 'ming.toml'), '[project]\nname = "pm"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
  }
  const rProjA113 = runMing(['check', '--json', '--proof-format', 'smt-lib', '--proof-manifest', 'm.json'], { cwd: projA113 });
  const rProjB113 = runMing(['check', '--json', '--proof-format', 'smt-lib', '--proof-manifest', 'm.json'], { cwd: projB113 });
  let mProjA113 = null, jProjA113 = null, mProjB113 = null;
  try { mProjA113 = JSON.parse(fs.readFileSync(path.join(projA113, 'm.json'), 'utf8')); jProjA113 = JSON.parse(rProjA113.stdout); } catch { /* 下方具名失败 */ }
  try { mProjB113 = JSON.parse(fs.readFileSync(path.join(projB113, 'm.json'), 'utf8')); } catch { /* 下方具名失败 */ }
  const projBytesA113 = fs.existsSync(path.join(projA113, 'm.json')) ? fs.readFileSync(path.join(projA113, 'm.json')) : Buffer.alloc(0);
  const projBytesB113 = fs.existsSync(path.join(projB113, 'm.json')) ? fs.readFileSync(path.join(projB113, 'm.json')) : Buffer.alloc(0);
  const projFile113 = mProjA113?.collection?.sources?.[0]?.file ?? '';
  // 同一根重跑(v2 确定性权威口径):再次运行 projA,字节必须一致。
  const rProjA113b = runMing(['check', '--json', '--proof-format', 'smt-lib', '--proof-manifest', 'm.json'], { cwd: projA113 });
  const projBytesA2_113 = fs.readFileSync(path.join(projA113, 'm.json'));
  // v1 面比较:去掉 artifacts 后两不同根的 JSON 逐字节相同(序列化口径:同一键序)。
  const stripArt113 = (mm) => { const c = { ...(mm ?? {}) }; delete c.artifacts; return JSON.stringify(c); };
  const projV1Same113 = mProjA113 !== null && mProjB113 !== null && stripArt113(mProjA113) === stripArt113(mProjB113);
  // 脚本侧项目模式例外(§3.3 登记):文件分节仍为入口解析路径(绝对)——本断言锁定"例外存在",
  // 与 manifest 侧相对化互不掩盖;未来修脚本侧时本断言随协议 §3.3 同步更新。
  const projSect113 = (jProjA113?.proof_smt ?? '').match(/; ===== 文件:(.+) =====/)?.[1] ?? '';
  const projScriptAbs113 = projSect113 !== '' && path.isAbsolute(projSect113) && projSect113.endsWith('main.ming');
  // artifacts 差异 = 脚本字节差异的如实传导(两根本质上导出了两份不同字节的脚本)。
  const projArtDiff113 = mProjA113?.artifacts?.smt_lib_sha256 !== undefined
    && mProjA113.artifacts.smt_lib_sha256 !== mProjB113?.artifacts?.smt_lib_sha256;
  check('v113.26:项目模式 sources 项目相对(MAJOR-1;v2 更新)——sources.file="main.ming"(无盘符/无前导 / 或 \\)/脚本侧例外(§3.3)仍为绝对路径/v1 面(去 artifacts)两不同根逐字节相同/同一根重跑逐字节相同/**artifacts 跨根必不同(脚本字节含入口解析路径,§4.5 登记的 v2 传导限制)**',
    rProjA113.code === 0 && rProjB113.code === 0 && projFile113 === 'main.ming'
    && !/[A-Za-z]:/.test(projFile113) && !projFile113.startsWith('/') && !projFile113.includes('\\')
    && projBytesA113.length > 0 && projV1Same113 && projArtDiff113
    && rProjA113b.code === 0 && projBytesA113.equals(projBytesA2_113)
    && mProjA113?.collection?.sources?.length === 1 && projScriptAbs113,
    `code=${rProjA113.code}/${rProjB113.code} file=${JSON.stringify(projFile113)} bytes=${projBytesA113.length}/${projBytesB113.length} v1Same=${projV1Same113} artDiff=${projArtDiff113} rerunSame=${projBytesA113.equals(projBytesA2_113)} scriptAbs=${projScriptAbs113}`);

  // v113.27 输出路径重合拒绝(审查 m1):manifest 路径 = 源文件 → exit 1 具名"拒绝覆盖",
  // 源文件字节不变、无脚本输出(防静默覆盖数据丢失)。
  const clobberF113 = mk113('clobber.ming', 'fn main() with io { print("keep"); }\n');
  const clobberBefore113 = fs.readFileSync(clobberF113);
  const rClobber113 = runMing(['check', clobberF113, '--proof-format', 'smt-lib', '--proof-manifest', clobberF113]);
  const clobberAfter113 = fs.readFileSync(clobberF113);
  check('v113.27:输出路径重合拒绝(m1)——--proof-manifest 指向被检查源文件时 exit 1 具名("重合"/"拒绝覆盖"),源文件字节不变、stdout 零输出',
    rClobber113.code === 1 && rClobber113.stdout === ''
    && rClobber113.stderr.includes('重合') && rClobber113.stderr.includes('拒绝覆盖')
    && clobberBefore113.equals(clobberAfter113) && clobberAfter113.toString('utf8').includes('keep'),
    `code=${rClobber113.code} stdoutLen=${rClobber113.stdout.length} stderr=${JSON.stringify(rClobber113.stderr.slice(0, 120))} intact=${clobberBefore113.equals(clobberAfter113)}`);

  // v113.28 不可读输入(审查 m2):M3022 诊断照常 + 脚本照常 + manifest 只列可读源;
  // 不出现"构造失败"伪措辞;回执在诊断之后(审查 n4)。
  const nopeF113 = path.join(dir113, 'nope.ming');
  const gmPath113 = path.join(dir113, 'gm.json');
  const rUnread113 = runMing(['check', okF, nopeF113, '--proof-format', 'smt-lib', '--proof-manifest', gmPath113]);
  let mUnread113 = null;
  try { mUnread113 = JSON.parse(fs.readFileSync(gmPath113, 'utf8')); } catch { /* 下方具名失败 */ }
  check('v113.28:不可读输入(m2/n4)——M3022 诊断照常(stderr)、脚本照常(stdout)、manifest 只列可读源 1 条、无"构造失败"措辞、回执在诊断之后、exit 1',
    rUnread113.code === 1 && rUnread113.stdout.startsWith('(set-logic QF_LIA)\n') && rUnread113.stderr.includes('M3022')
    && !rUnread113.stderr.includes('构造失败')
    && mUnread113?.collection?.sources?.length === 1 && mUnread113.collection.sources[0].file === okF
    && rUnread113.stderr.includes('provenance manifest 已写入')
    && rUnread113.stderr.indexOf('M3022') < rUnread113.stderr.indexOf('provenance manifest 已写入'),
    `code=${rUnread113.code} script=${rUnread113.stdout.startsWith('(set-logic QF_LIA)\n')} src=${JSON.stringify(mUnread113?.collection?.sources)} stderr=${JSON.stringify(rUnread113.stderr.slice(0, 140))}`);

  // v113.29 同名跨目录重复 id 的登记性断言(NOTE-3;记录后续版本候选,不阻断):§2.3 口径下
  // 不同模块可有同名 vc:f:1——manifest 无 file 字段消歧,消费者按 obligations 序对照脚本
  // 文件分节;sources 提供文件清单。当前行为锁定,消歧方案 = 后续版本候选(id 携带文件限定;
  // v1.03.1 的 manifest v2 已用于 artifacts 证书指纹绑定,本项未随 v2 交付)。
  const dupSrc113 = [
    'fn f(buf: Vec[i64], i: i64) -> i64 requires i >= 0 && i < buf.len() {',
    '    return buf[i];',
    '}',
    'fn main() with io { print(str(f([1], 0))); }',
    '',
  ].join('\n');
  const dupDirA113 = path.join(dir113, 'dupdirA');
  const dupDirB113 = path.join(dir113, 'dupdirB');
  fs.mkdirSync(dupDirA113, { recursive: true });
  fs.mkdirSync(dupDirB113, { recursive: true });
  const dupA113 = path.join(dupDirA113, 'f.ming');
  const dupB113 = path.join(dupDirB113, 'f.ming');
  fs.writeFileSync(dupA113, dupSrc113, 'utf8');
  fs.writeFileSync(dupB113, dupSrc113, 'utf8');
  const dupMan113 = path.join(dir113, 'dup.manifest.json');
  const rDup113 = runMing(['check', dupA113, dupB113, '--json', '--proof-format', 'smt-lib', '--proof-manifest', dupMan113]);
  let mDup113 = null, jDup113 = null;
  try { mDup113 = JSON.parse(fs.readFileSync(dupMan113, 'utf8')); jDup113 = JSON.parse(rDup113.stdout); } catch { /* 下方具名失败 */ }
  const dupIds113 = (mDup113?.obligations ?? []).map((o) => o.id);
  check('v113.29:同名跨目录重复 id 登记(NOTE-3)——两目录各含 f.ming(fn f)时 obligations 为 ["vc:f:1","vc:f:1"](§2.3 跨模块消歧靠 file/脚本分节,manifest 无 file 字段;后续版本候选:条目携带文件限定——v1.03.1 的 v2 已用于 artifacts,本项未随 v2 交付),sources 2 条、脚本 2 个文件分节',
    rDup113.code === 0 && dupIds113.length === 2 && dupIds113[0] === 'vc:f:1' && dupIds113[1] === 'vc:f:1'
    && mDup113?.collection?.sources?.length === 2
    && (jDup113?.proof_smt?.match(/; ===== 文件:/g) ?? []).length === 2
    && mDup113.collection.sources[0].file !== mDup113.collection.sources[1].file,
    `code=${rDup113.code} ids=${JSON.stringify(dupIds113)} src=${mDup113?.collection?.sources?.length} sections=${(jDup113?.proof_smt?.match(/; ===== 文件:/g) ?? []).length}`);

  // ==================== v1.03.1:manifest v2(证书指纹绑定,ADR-013 §6 / ADR-014 §9 U8)====================
  // v2 = v1 的 8 键原序 + **末尾** artifacts(manifest_format 升 2;字段只增不改);
  // artifacts 绑定"manifest ↔ 该次导出实际产出的工件文本字节"(键序 smt_lib_sha256 →
  // cert_sha256,各自存在才输出);smt 模式 obligations 条目形状与 v1 逐字节相同;
  // cert 模式追加 cert{low,high}={has_cert,uses_goal,vacuous,reason}(与证书文本逐项同源)。
  // 规范:docs/proof-protocol.md §4.5(v2 节);实现:src/manifest.js(buildProvenanceArtifacts)。
  const shaText113 = (t) => 'sha256:' + createHash('sha256').update(t, 'utf8').digest('hex');
  const CERT_HEAD_113 = '; ===== Ming 线性不可满足证书(cert v1)=====';
  const certDirKeys113 = ['has_cert', 'uses_goal', 'vacuous', 'reason'];

  // v113.30 smt 侧工件指纹:测试侧对**工件文本**独立复算 sha256(文本模式 stdout = 纯脚本);
  // --json 的 proof_smt 与文本 stdout 逐字节相同且哈希一致;text/JSON 两次落盘 manifest
  // 逐字节相同(artifacts 进入确定性面,不是随机/时间派生)。
  const hashMan113 = path.join(dir113, 'hash.manifest.json');
  const hashManPrev113 = path.join(dir113, 'hash.manifest.prev.json');
  const rMhashText113 = runMing(['check', mixedF, '--proof-format', 'smt-lib', '--proof-manifest', hashMan113]);
  let mHashText113 = null;
  try { mHashText113 = JSON.parse(fs.readFileSync(hashMan113, 'utf8')); } catch { /* 下方具名失败 */ }
  fs.copyFileSync(hashMan113, hashManPrev113);
  const rMhashJson113 = runMing(['check', mixedF, '--json', '--proof-format', 'smt-lib', '--proof-manifest', hashMan113]);
  let mHashJson113 = null, jMhash113 = null;
  try { mHashJson113 = JSON.parse(fs.readFileSync(hashMan113, 'utf8')); jMhash113 = JSON.parse(rMhashJson113.stdout); } catch { /* 下方具名失败 */ }
  // 审查 M4:两次构造的确定性比较用**落盘原始字节**(Buffer.equals),不是 parse 后的对象级相等。
  const hashBytesText113 = fs.readFileSync(hashManPrev113);
  const hashBytesJson113 = fs.readFileSync(hashMan113);
  check('v113.30:manifest v2 工件指纹(smt 侧)——artifacts 恰 [smt_lib_sha256];测试侧对 stdout 文本独立复算 sha256 == manifest 值;--json 的 proof_smt 与文本 stdout 逐字节相同且哈希一致;text/JSON 两次落盘 manifest **原始字节**相同(Buffer.equals)',
    rMhashText113.code === 1 && rMhashText113.stderr.includes('provenance manifest 已写入')
    && JSON.stringify(Object.keys(mHashText113?.artifacts ?? {})) === JSON.stringify(['smt_lib_sha256'])
    && mHashText113?.artifacts?.smt_lib_sha256 === shaText113(rMhashText113.stdout)
    && rMhashJson113.code === 1 && jMhash113?.proof_smt === rMhashText113.stdout
    && mHashJson113?.artifacts?.smt_lib_sha256 === shaText113(jMhash113?.proof_smt ?? '')
    && hashBytesText113.length > 0 && hashBytesText113.equals(hashBytesJson113),
    `code=${rMhashText113.code}/${rMhashJson113.code} art=${JSON.stringify(mHashText113?.artifacts)} want=${shaText113(rMhashText113.stdout)} sameJson=${jMhash113?.proof_smt === rMhashText113.stdout} bytes=${hashBytesText113.length}/${hashBytesJson113.length} byteEq=${hashBytesText113.equals(hashBytesJson113)}`);

  // v113.31 cert 模式放开 + v2 结构:--proof-format cert --proof-manifest 合法(此前具名拒绝);
  // 证书 stdout 与不带 manifest 逐字节相同(旁车不改工件);artifacts 恰 [cert_sha256] 且
  // == 测试侧对证书 stdout 的 sha256;顶层 9 键/format=2;义务条目追加 cert(low/high 各四键)。
  const certManOk113 = path.join(dir113, 'ok.cert.manifest.json');
  const rMcertOk113 = runMing(['check', okF, '--proof-format', 'cert', '--proof-manifest', certManOk113]);
  const rCertOnly113 = runMing(['check', okF, '--proof-format', 'cert']);
  let mCertOk113 = null;
  try { mCertOk113 = JSON.parse(fs.readFileSync(certManOk113, 'utf8')); } catch { /* 下方具名失败 */ }
  const certObl113 = mCertOk113?.obligations?.[0];
  check('v113.31:cert 模式被接受(v2 放开)——exit 0/回执/证书 stdout 与不带 manifest 逐字节相同;artifacts 恰 [cert_sha256] 且 == 独立复算证书文本 sha256;顶层 9 键(artifacts 末尾)/format=2;obligations[0] 追加 cert(low/high 各恰 has_cert/uses_goal/vacuous/reason)',
    rMcertOk113.code === 0 && rMcertOk113.stderr.includes('provenance manifest 已写入')
    && rMcertOk113.stdout === rCertOnly113.stdout && rMcertOk113.stdout.startsWith(CERT_HEAD_113 + '\n')
    && JSON.stringify(Object.keys(mCertOk113 ?? {})) === JSON.stringify(wantTop113)
    && mCertOk113?.manifest_format === 2
    && JSON.stringify(Object.keys(mCertOk113?.artifacts ?? {})) === JSON.stringify(['cert_sha256'])
    && mCertOk113?.artifacts?.cert_sha256 === shaText113(rMcertOk113.stdout)
    && JSON.stringify(Object.keys(certObl113 ?? {})) === JSON.stringify(['id', 'scope', 'internal_verdict', 'cert'])
    && JSON.stringify(Object.keys(certObl113?.cert ?? {})) === JSON.stringify(['low', 'high'])
    && JSON.stringify(Object.keys(certObl113?.cert?.low ?? {})) === JSON.stringify(certDirKeys113)
    && JSON.stringify(Object.keys(certObl113?.cert?.high ?? {})) === JSON.stringify(certDirKeys113),
    `code=${rMcertOk113.code} same=${rMcertOk113.stdout === rCertOnly113.stdout} keys=${JSON.stringify(Object.keys(mCertOk113 ?? {}))} fmt=${mCertOk113?.manifest_format} art=${JSON.stringify(mCertOk113?.artifacts)} obKeys=${JSON.stringify(Object.keys(certObl113 ?? {}))}`);

  // v113.32 cert obligations 与**证书文本**逐项一致(单一事实来源 = 同一次渲染):
  //   proven 方向:has_cert=true + uses_goal/vacuous 与文本 `; uses_goal:`/`; vacuous:` 同值;
  //   unknown/refuted:has_cert=false + uses_goal/vacuous 为 null + reason 为对应标记;
  //   常量索引 proven 但无证书:reason='const-false'(文本 `; 无证书:常量矛盾`)。
  const constF113 = mk113('const.ming', [
    'fn c(buf: Vec[i64], n: i64) -> i64 requires n >= 0 {',
    '    return buf[0];',
    '}',
    'fn main() with io { print(str(c([1, 2], 2))); }',
  ].join('\n'));
  const certManMix113 = path.join(dir113, 'mix.cert.manifest.json');
  const rMcertMix113 = runMing(['check', mixedF, '--proof-format', 'cert', '--proof-manifest', certManMix113]);
  let mCertMix113 = null;
  try { mCertMix113 = JSON.parse(fs.readFileSync(certManMix113, 'utf8')); } catch { /* 下方具名失败 */ }
  const certManConst113 = path.join(dir113, 'const.cert.manifest.json');
  const rMcertConst113 = runMing(['check', constF113, '--proof-format', 'cert', '--proof-manifest', certManConst113]);
  let mCertConst113 = null;
  try { mCertConst113 = JSON.parse(fs.readFileSync(certManConst113, 'utf8')); } catch { /* 下方具名失败 */ }
  const mixCertObl113 = (id) => (mCertMix113?.obligations ?? []).find((o) => o.id === id)?.cert;
  const get113 = mixCertObl113('vc:get:1') ?? {};
  const f113 = mixCertObl113('vc:f:1') ?? {};
  const constCert113 = mCertConst113?.obligations?.[0]?.cert ?? {};
  const textUsesGoal113 = (dirText) => dirText.includes('; uses_goal: true') ? true : dirText.includes('; uses_goal: false') ? false : null;
  const textVacuous113 = (dirText) => dirText.includes('; vacuous: true') ? true : dirText.includes('; vacuous: false') ? false : null;
  const dirText113 = (txt, vcId, dir) => {
    const seg = txt.split(/(?=^; ---- vc:)/m).find((s) => s.startsWith(`; ---- ${vcId} `)) ?? '';
    return seg.split(/(?=^; dir: )/m).find((s) => s.startsWith(`; dir: ${dir}`)) ?? '';
  };
  const getLowText113 = dirText113(rMcertMix113.stdout, 'vc:get:1', 'low');
  const getHighText113 = dirText113(rMcertMix113.stdout, 'vc:get:1', 'high');
  check('v113.32:cert obligations 与证书文本逐项一致——proven(两方向):has_cert=true + uses_goal/vacuous 文本同值 + reason=null;unknown/refuted:has_cert=false + uses_goal/vacuous=null + reason=unknown/refuted;常量索引 proven 无证书:reason=const-false + uses_goal=null + vacuous=false(proven 方向恒有值,文本 `; 无证书:常量矛盾`)',
    rMcertMix113.code === 1 && rMcertConst113.code === 0
    && get113.low?.has_cert === true && get113.high?.has_cert === true
    && get113.low?.uses_goal === textUsesGoal113(getLowText113) && get113.low?.uses_goal === true
    && get113.high?.uses_goal === textUsesGoal113(getHighText113)
    && get113.low?.vacuous === textVacuous113(getLowText113) && get113.low?.vacuous === false
    && get113.high?.vacuous === textVacuous113(getHighText113)
    && get113.low?.reason === null && get113.high?.reason === null
    && f113.low?.has_cert === false && f113.low?.uses_goal === null && f113.low?.vacuous === null && f113.low?.reason === 'unknown'
    && f113.high?.has_cert === false && f113.high?.uses_goal === null && f113.high?.vacuous === null && f113.high?.reason === 'refuted'
    && constCert113.low?.has_cert === false && constCert113.low?.reason === 'const-false'
    && constCert113.low?.uses_goal === null && constCert113.low?.vacuous === false
    && rMcertConst113.stdout.includes('; 无证书:常量矛盾'),
    `get=${JSON.stringify(get113)} f=${JSON.stringify(f113)} const=${JSON.stringify(constCert113)} lowText=${JSON.stringify(getLowText113.slice(0, 120))}`);

  // v113.33 组合矩阵:cert + --proof-report(文本 stdout = 摘要行 + 证书;工件哈希 = **证书文本**
  // 而不是整段 stdout——旁车绑定的是工件,不是混合流);JSON 侧 proof_cert 与文本尾部逐字相同
  // 且哈希一致;cert 模式 `--proof-manifest -` 仍拒绝(两工件争用 stdout)。
  const certManPr113 = path.join(dir113, 'pr.cert.manifest.json');
  const rMcertPr113 = runMing(['check', badF, '--proof-report', '--proof-format', 'cert', '--proof-manifest', certManPr113]);
  let mCertPr113 = null;
  try { mCertPr113 = JSON.parse(fs.readFileSync(certManPr113, 'utf8')); } catch { /* 下方具名失败 */ }
  const rCertPrJson113 = runMing(['check', badF, '--json', '--proof-report', '--proof-format', 'cert']);
  let jCertPr113 = null;
  try { jCertPr113 = JSON.parse(rCertPrJson113.stdout); } catch { /* 下方具名失败 */ }
  const rMcertDash113 = runMing(['check', okF, '--proof-format', 'cert', '--proof-manifest', '-']);
  check('v113.33:组合矩阵(cert)——--proof-report 并存时 stdout = 摘要行 + 证书且以证书文本结尾;manifest 的 cert_sha256 == JSON proof_cert 的 sha256(工件 ≠ 整段 stdout);`--proof-manifest -` 在 cert 模式仍 exit 1 具名 + 零证书/零落盘',
    rMcertPr113.code === 1 && rMcertPr113.stdout.endsWith(jCertPr113?.proof_cert ?? '\u0000')
    && rMcertPr113.stdout.indexOf('义务 1') < rMcertPr113.stdout.indexOf(CERT_HEAD_113)
    && mCertPr113?.artifacts?.cert_sha256 === shaText113(jCertPr113?.proof_cert ?? '')
    && rMcertDash113.code === 1 && rMcertDash113.stdout === '' && rMcertDash113.stderr.includes('不支持 "-"') && rMcertDash113.stderr.includes('文件路径'),
    `code=${rMcertPr113.code} tail=${rMcertPr113.stdout.endsWith(jCertPr113?.proof_cert ?? '')} order=${rMcertPr113.stdout.indexOf('义务 1') < rMcertPr113.stdout.indexOf(CERT_HEAD_113)} hash=${mCertPr113?.artifacts?.cert_sha256 === shaText113(jCertPr113?.proof_cert ?? '')} dash=${rMcertDash113.code}/${JSON.stringify(rMcertDash113.stderr.slice(0, 80))}`);

  // v113.34 v1→v2 兼容锚点(文档级,不冒充有 v1 消费者解析器):去掉 artifacts 后顶层恰为
  // v1 的 8 键且**原序**——v2 只增不改;协议**头部状态/范围行**(§4.5 入口)与 §4.5 兼容句
  // 同锚定(2026-11-27 审查 M1:防头部与正文漂移——头部过期即失败),并锁定严格校验
  // `manifest_format === 1` 的消费者拒绝 v2 的预期口径(M7)。
  const v1View113 = { ...(mHashText113 ?? {}) };
  delete v1View113.artifacts;
  const protoText113 = fs.readFileSync(path.join(ROOT, 'docs', 'proof-protocol.md'), 'utf8');
  check('v113.34:v1→v2 兼容锚点——删掉 artifacts 后顶层恰为 v1 的 8 键且原序(v2 字段只增不改);协议头部含 "v1.03.1 manifest v2" 与 "schema v2(v1→v2,§4.5)"(M1 防头部漂移);§4.5 含兼容句("v2 = v1"/"字段只增不改"/严格校验 manifest_format === 1 的预期口径)',
    JSON.stringify(Object.keys(v1View113)) === JSON.stringify(wantTop113.slice(0, 8))
    && protoText113.includes('v2 = v1')
    && protoText113.includes('字段只增不改')
    && protoText113.includes('v1.03.1 manifest v2')
    && protoText113.includes('schema v2(v1→v2,§4.5)')
    && protoText113.includes('manifest_format === 1'),
    `keys=${JSON.stringify(Object.keys(v1View113))} doc=${protoText113.includes('v2 = v1')}/${protoText113.includes('字段只增不改')}/${protoText113.includes('v1.03.1 manifest v2')}/${protoText113.includes('schema v2(v1→v2,§4.5)')}/${protoText113.includes('manifest_format === 1')}`);

  // v113.35 cert 视图的 vacuous:true 锁定(空区间 0..0:eff 自身矛盾)——proven 两方向
  // has_cert:true + uses_goal:false + vacuous:true + reason:null,与证书文本 `; uses_goal: false`
  // / `; vacuous: true` 逐项一致。真空 proven 不得被折成"边界已证"(§10.4),manifest 如实携带。
  const vacF113 = mk113('vac.ming', [
    'fn f(buf: Vec[i64], n: i64) -> i64 requires n >= 0 {',
    '    let mut s = 0;',
    '    for k in 0..0 { s += buf[k]; }',
    '    return s;',
    '}',
    'fn main() with io { print(str(f([1, 2], 2))); }',
  ].join('\n'));
  const vacMan113 = path.join(dir113, 'vac.cert.manifest.json');
  const rMvac113 = runMing(['check', vacF113, '--proof-format', 'cert', '--proof-manifest', vacMan113]);
  let mVac113 = null;
  try { mVac113 = JSON.parse(fs.readFileSync(vacMan113, 'utf8')); } catch { /* 下方具名失败 */ }
  const vacCert113 = mVac113?.obligations?.[0]?.cert ?? {};
  check('v113.35:cert 视图 vacuous:true 锁定(空区间)——obligations[0].cert low/high 均 has_cert:true + uses_goal:false + vacuous:true + reason:null;证书文本同值(uses_goal: false ×2 / vacuous: true ×2);artifacts.cert_sha256 == 证书 stdout 独立复算',
    rMvac113.code === 0 && mVac113?.obligations?.length === 1
    && vacCert113.low?.has_cert === true && vacCert113.low?.uses_goal === false && vacCert113.low?.vacuous === true && vacCert113.low?.reason === null
    && vacCert113.high?.has_cert === true && vacCert113.high?.uses_goal === false && vacCert113.high?.vacuous === true && vacCert113.high?.reason === null
    && (rMvac113.stdout.match(/; uses_goal: false/g) ?? []).length === 2
    && (rMvac113.stdout.match(/; vacuous: true/g) ?? []).length === 2
    && mVac113?.artifacts?.cert_sha256 === shaText113(rMvac113.stdout),
    `code=${rMvac113.code} cert=${JSON.stringify(vacCert113)} text=${(rMvac113.stdout.match(/; uses_goal: false/g) ?? []).length}/${(rMvac113.stdout.match(/; vacuous: true/g) ?? []).length} art=${mVac113?.artifacts?.cert_sha256 === shaText113(rMvac113.stdout)}`);

  // v113.36 多文件 + cert + manifest 的下标对齐(2026-11-27 审查 M5b):两个文件都有 `fn get`
  // (跨文件重复 id `vc:get:1`)——obligations[i] 必须与**同一次渲染**的 certs[i] 对齐;用可区分
  // 形态锁定:文件 A = body 义务(uses_goal:true/vacuous:false),文件 B = loop 义务(空区间,
  // uses_goal:false/vacuous:true)。若视图错位,scope/vacuous 必互换而失败。
  const alignA113 = mk113('al_a.ming', [
    'fn get(buf: Vec[i64], i: i64) -> i64 requires i >= 0 && i < buf.len() {',
    '    return buf[i];',
    '}',
    'fn main() with io { print(str(get([1, 2], 1))); }',
  ].join('\n'));
  const alignB113 = mk113('al_b.ming', [
    'fn get(buf: Vec[i64], n: i64) -> i64 requires n >= 0 {',
    '    let mut s = 0;',
    '    for k in 0..0 { s += buf[k]; }',
    '    return s;',
    '}',
    'fn main() with io { print(str(get([1, 2], 2))); }',
  ].join('\n'));
  const alignMan113 = path.join(dir113, 'align.cert.manifest.json');
  const rAlign113 = runMing(['check', alignA113, alignB113, '--proof-format', 'cert', '--proof-manifest', alignMan113]);
  let mAlign113 = null;
  try { mAlign113 = JSON.parse(fs.readFileSync(alignMan113, 'utf8')); } catch { /* 下方具名失败 */ }
  const alignObls113 = mAlign113?.obligations ?? [];
  const alignCertA113 = alignObls113[0]?.cert ?? {};
  const alignCertB113 = alignObls113[1]?.cert ?? {};
  check('v113.36:多文件 + cert + manifest 下标对齐——两文件同名 fn（跨文件重复 id vc:get:1）时 obligations 序 = [body(uses_goal:true/vacuous:false), loop(空区间:uses_goal:false/vacuous:true)];cert 视图逐条与同一次渲染对齐(A/B 不互换);证书文本两文件分节、第二分节 vacuous:true;artifacts.cert_sha256 == 证书 stdout 独立复算',
    rAlign113.code === 0 && alignObls113.length === 2
    && alignObls113[0].id === 'vc:get:1' && alignObls113[0].scope === 'body'
    && alignObls113[1].id === 'vc:get:1' && alignObls113[1].scope === 'loop'
    && alignCertA113.low?.has_cert === true && alignCertA113.low?.uses_goal === true && alignCertA113.low?.vacuous === false
    && alignCertB113.low?.has_cert === true && alignCertB113.low?.uses_goal === false && alignCertB113.low?.vacuous === true
    && alignCertA113.high?.uses_goal === true && alignCertA113.high?.vacuous === false
    && alignCertB113.high?.uses_goal === false && alignCertB113.high?.vacuous === true
    && (rAlign113.stdout.match(/^; ===== 文件:/gm) ?? []).length === 2
    && (rAlign113.stdout.match(/^; ---- vc:get:1 /gm) ?? []).length === 2
    && mAlign113?.artifacts?.cert_sha256 === shaText113(rAlign113.stdout),
    `code=${rAlign113.code} obl=${JSON.stringify(alignObls113.map((o) => ({ id: o.id, scope: o.scope })))} A=${JSON.stringify(alignCertA113)} B=${JSON.stringify(alignCertB113)} sect=${(rAlign113.stdout.match(/^; ===== 文件:/gm) ?? []).length}/${(rAlign113.stdout.match(/^; ---- vc:get:1 /gm) ?? []).length} art=${mAlign113?.artifacts?.cert_sha256 === shaText113(rAlign113.stdout)}`);
}

