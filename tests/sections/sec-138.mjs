secBegin('138');
{
  const v138 = path.join(TMP, 'v138');
  fs.mkdirSync(v138, { recursive: true });
  const W138 = (name, src) => {
    const f = path.join(v138, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, src, 'utf8');
    return f;
  };
  const allocModule = await import('../src/allocreport.js');
  const { ALLOC_TOP_N, createAllocTrace, recordAlloc, finalizeAllocReport, formatAllocReportText } = allocModule;
  const { VERSION: VERSION138 } = await import('../bin/ming.js');
  const { Interp } = await import('../src/interp.js');

  // 受控 env(可复现):默认剥离可能改变行为的 env(含 MING_ALLOC_TRACE/MING_STATS);需要时显式注入。
  const STRIP138 = ['MING_ALLOC_TRACE', 'MING_STATS', 'MING_WASM_STRICT', 'MING_NO_OPT', 'MING_TOOLS_DEBUG',
    'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy'];
  const env138 = (extra = {}) => {
    const e = { ...process.env };
    for (const k of STRIP138) delete e[k];
    return { ...e, ...extra };
  };
  const run138 = (args, extraEnv = {}, opts = {}) => runMing(args, { ...opts, env: env138(extraEnv) });
  const spawn138 = (args, extraEnv = {}, opts = {}) => spawnT(process.execPath, args, { ...opts, env: env138(extraEnv) });
  const parse138 = (s) => { try { return JSON.parse(s); } catch { return null; } };
  const lines138 = (s) => (s === '' ? [] : s.replace(/\n$/, '').split('\n'));
  const stripMs138 = (o) => { const x = { ...o }; delete x.ms; return JSON.stringify(x); };
  const stripDbg138 = (s) => s.split('\n').filter((l) => !l.startsWith('[tools-cache] ')).join('\n').replace(/\n$/, '');

  // §8.1 夹具 A(无警告版;VM 基线 24)
  const fA = W138('fixture.ming', [
    'fn make(n: i64) -> Vec[i64] {',
    '    let mut xs: Vec[i64] = [];',
    '    let mut i = 0;',
    '    while i < n {',
    '        xs.push(i);',
    '        i += 1;',
    '    }',
    '    xs',
    '}',
    '',
    'fn main() with io {',
    '    let a = make(5);',
    '    let b = make(3);',
    '    let s = "ab" + "cd";',
    '    let t = s.repeat(3);',
    '    print(a.len() + b.len() + t.char_len());',
    '}',
    '',
  ].join('\n'));
  const humanA = [
    '内存报告(单位=配额单位,非字节/非 RSS):合计 24 / 上限 268435456;峰值 24;事件 10;分配点 3(列出 3)',
    `  12  ${fA}:15:21  (1 次,单次最大 12)`,
    `  8   ${fA}:5:16   (8 次,单次最大 1)`,
    `  4   ${fA}:14:18  (1 次,单次最大 4)`,
  ].join('\n');

  // ---- #1/#12 human 格式与确定性(tree/VM 各两跑逐字节相同)----
  const onA1 = run138(['run', fA, '--mem-report']);
  const onA2 = run138(['run', fA, '--mem-report']);
  const onT1 = run138(['run', fA, '--tree', '--mem-report']);
  const onT2 = run138(['run', fA, '--tree', '--mem-report']);
  check('v138.1:human 多行文本逐字匹配 ADR §5.2 夹具 A;VM/tree 连跑两次 stderr 逐字节相同(确定性)',
    onA1.code === 0 && onA1.stdout === '20\n' && onA1.stderr === humanA + '\n'
    && onA2.stderr === onA1.stderr
    && onT1.code === 0 && onT1.stdout === '20\n' && onT1.stderr === humanA + '\n'
    && onT2.stderr === onT1.stderr,
    `vm=${JSON.stringify(onA1.stderr.slice(0, 220))} tree=${JSON.stringify(onT1.stderr.slice(0, 220))}`);

  // ---- #2 默认关闭零变化 ----
  const offA = run138(['run', fA]);
  const offAj = run138(['run', fA, '--json']);
  check('v138.2:默认关闭零输出/零变化(不带旗标 stdout/stderr/退出码与基线一致)',
    offA.code === 0 && offA.stdout === '20\n' && offA.stderr === ''
    && onA1.code === offA.code && onA1.stdout === offA.stdout
    && offAj.code === 0 && offAj.stderr === '',
    `code=${offA.code}/${onA1.code} out=${JSON.stringify(offA.stdout)} err=${JSON.stringify(offA.stderr)}`);

  // ---- #3 与 --max-alloc 同源同失败位置(VM 与 tree 各一)----
  const limitCases = [[5, 5, 16, 6], [11, 14, 18, 12], [23, 15, 21, 24]];
  const limitOk = [];
  let limitDetail = '';
  for (const [lim, ln, col, attempted] of limitCases) {
    for (const eng of [[], ['--tree']]) {
      const r = run138(['run', fA, '--json', '--mem-report', '--max-alloc', String(lim), ...eng]);
      const j = parse138(r.stdout);
      const rep = parse138(r.stderr);
      const d = j?.diagnostics?.[0];
      const msgNum = Number((d?.message ?? '').match(/累计分配 (\d+)/)?.[1]);
      const ok = r.code === 101 && !!j && j.ok === false && !!rep && !!rep.failure
        && rep.failure.code === 'M4011' && rep.failure.limit === lim
        && rep.failure.file === d.file && rep.failure.line === d.line && rep.failure.col === d.col
        && rep.failure.line === ln && rep.failure.col === col
        && rep.failure.attempted === attempted && msgNum === attempted
        && rep.total === attempted && rep.peak === attempted;
      if (!ok) limitDetail += ` ${eng.length ? 'tree' : 'vm'}/${lim}:code=${r.code} d=${d?.line}:${d?.col} f=${rep?.failure?.line}:${rep?.failure?.col} att=${rep?.failure?.attempted} msg=${msgNum}`;
      limitOk.push(ok);
    }
  }
  check('v138.3:与 --max-alloc 同源同失败位置(5→6@5:16 / 11→12@14:18 / 23→24@15:21;VM 与 tree 各一;failure=M4011 诊断 file/line/col,attempted=消息累计数)',
    limitOk.every(Boolean), limitDetail || `ok=${limitOk.filter(Boolean).length}/${limitOk.length}`);

  // ---- human 失败行逐字 ----
  const fail23 = run138(['run', fA, '--max-alloc', '23', '--mem-report']);
  check('v138.4:human 失败行逐字(失败位置 ... 累计尝试 24 > 上限 23)',
    fail23.code === 101 && fail23.stderr.includes('内存报告(单位=配额单位')
    && fail23.stderr.endsWith(`失败位置: ${fA}:15:21 (M4011;累计尝试 24 > 上限 23)。\n`),
    fail23.stderr.slice(-220));

  // ---- #4/#8 total 与 MING_STATS 交叉 + 同开顺序 ----
  const statsA = run138(['run', fA, '--json', '--mem-report'], { MING_STATS: '1' });
  const slA = lines138(statsA.stderr);
  const repS = parse138(slA[0]);
  const mstats = parse138(slA[1]);
  check('v138.5:总量口径交叉校验(total=24=MING_STATS.alloc)且 MING_STATS 同开两行:报告在前、MING_STATS 在后',
    statsA.code === 0 && slA.length === 2
    && !!repS && repS.version === 1 && repS.total === 24 && repS.peak === 24 && repS.events === 10
    && repS.limit === 268435456 && repS.engine === 'vm' && repS.wasm === true
    && !!mstats && mstats.alloc === 24 && typeof mstats.instr === 'number' && typeof mstats.steps === 'number',
    `lines=${slA.length} rep=${JSON.stringify(repS).slice(0, 120)} stats=${JSON.stringify(mstats)}`);

  // ---- #4 --max-alloc 0:首个 n>0 计费即 M4011 ----
  const lim0 = run138(['run', fA, '--json', '--mem-report', '--max-alloc', '0']);
  const j0 = parse138(lim0.stdout), rep0 = parse138(lim0.stderr);
  const d0 = j0?.diagnostics?.[0];
  check('v138.6:--max-alloc 0 下首个 n>0 计费即 M4011(total=attempted=1@5:16,events=1,peak=1)',
    lim0.code === 101 && rep0 && rep0.total === 1 && rep0.events === 1 && rep0.peak === 1
    && rep0.failure && rep0.failure.attempted === 1 && rep0.failure.line === 5 && rep0.failure.col === 16
    && rep0.failure.limit === 0 && d0 && d0.line === 5 && d0.col === 16,
    `code=${lim0.code} rep=${JSON.stringify(rep0).slice(0, 200)}`);

  // ---- #5 top-N 与确定性全序 ----
  const topLines = ['fn main() with io {'];
  for (let i = 0; i < 25; i++) {
    const blen = i < 9 ? 4 : (i < 17 ? 3 : 2);
    topLines.push('    let s' + i + ' = "a" + "' + 'b'.repeat(blen) + '";');
  }
  topLines.push('    print("' + Array.from({ length: 25 }, (_, i) => '${s' + i + '}').join('') + '");');
  topLines.push('}');
  topLines.push('');
  const fTop = W138('topn.ming', topLines.join('\n'));
  const top1 = run138(['run', fTop, '--json', '--mem-report']);
  const top2 = run138(['run', fTop, '--json', '--mem-report']);
  const repTop = parse138(top1.stderr);
  const siteCmp138 = (a, b) => {
    if (a.alloc !== b.alloc) return b.alloc - a.alloc;
    if (a.count !== b.count) return b.count - a.count;
    if (a.file !== b.file) { if (a.file === null) return 1; if (b.file === null) return -1; return a.file < b.file ? -1 : 1; }
    if (a.line !== b.line) return a.line - b.line;
    return a.col - b.col;
  };
  const topOrderOk = !!repTop && repTop.sites.every((s, i, arr) => i === 0 || siteCmp138(arr[i - 1], s) <= 0);
  const topExpectedLines = Array.from({ length: 20 }, (_, i) => i + 2);
  const topExpectedAllocs = topExpectedLines.map((ln) => (ln <= 10 ? 5 : (ln <= 18 ? 4 : 3)));
  check('v138.7:top-N 与确定性全序(>20 点:25 点取 20、omitted=5、alloc 降序/并列按 file·line·col;重复运行逐字节一致)',
    top1.code === 0 && !!repTop && repTop.total === 101 && repTop.events === 25 && repTop.total_sites === 25
    && repTop.sites.length === 20 && repTop.omitted_sites === 5 && repTop.top_n === 20
    && topOrderOk
    && repTop.sites.map((s) => s.line).join(',') === topExpectedLines.join(',')
    && repTop.sites.map((s) => s.alloc).join(',') === topExpectedAllocs.join(',')
    && top1.stderr === top2.stderr,
    `code=${top1.code} rep=${JSON.stringify(repTop).slice(0, 260)}`);

  // ---- #6 <unknown> 桶与空报告(JSON 与 human 分开断言;直接 import 纯模块)----
  const tU = createAllocTrace();
  recordAlloc(tU, 0, null, 0, Infinity);
  recordAlloc(tU, -3, null, 0, Infinity);
  recordAlloc(tU, 1, null, 1, Infinity);
  const repU = finalizeAllocReport(tU, { total: 1, limit: Infinity, engine: 'vm', wasm: false });
  const humanU = formatAllocReportText(repU);
  check('v138.8:<unknown> 桶(JSON 与 human 分开断言)+ n<=0 不计事件/不计点 + 非有限 limit→null',
    ALLOC_TOP_N === 20 && repU.version === 1 && repU.events === 1 && repU.total_sites === 1
    && repU.peak === 1 && repU.total === 1 && repU.limit === null && repU.unit === 'quota'
    && repU.omitted_sites === 0 && repU.top_n === 20
    && JSON.stringify(repU.sites[0]) === JSON.stringify({ file: null, line: 0, col: 0, alloc: 1, count: 1, max_single: 1 })
    && repU.failure === null
    && humanU.includes('<unknown>') && humanU.startsWith('内存报告(单位=配额单位'),
    `rep=${JSON.stringify(repU)} human=${JSON.stringify(humanU)}`);

  const repEmpty = finalizeAllocReport(createAllocTrace(), { total: 0, limit: Infinity, engine: 'tree', wasm: false });
  check('v138.9:空/零分配报告(total 0、events 0、sites []、limit null、failure null)',
    repEmpty.total === 0 && repEmpty.events === 0 && repEmpty.total_sites === 0 && repEmpty.sites.length === 0
    && repEmpty.omitted_sites === 0 && repEmpty.limit === null && repEmpty.peak === 0 && repEmpty.failure === null
    && repEmpty.engine === 'tree' && repEmpty.wasm === false,
    JSON.stringify(repEmpty));

  // ---- #5 排序全序(alloc↓ → count↓ → file 码元↑(null 最后) → line↑ → col↑)----
  const tSort = createAllocTrace();
  let runSum = 0;
  const addS = (n, file, line, col) => { runSum += n; recordAlloc(tSort, n, { file, line, col }, runSum, Infinity); };
  addS(2, 'b.ming', 1, 1); addS(1, 'b.ming', 1, 1);
  addS(2, 'a.ming', 2, 1); addS(2, 'a.ming', 1, 5); addS(2, null, 0, 0);
  addS(3, 'a.ming', 1, 1);
  const repSort = finalizeAllocReport(tSort, { total: runSum, limit: Infinity, engine: 'vm', wasm: false });
  const sortKeys = repSort.sites.map((s) => `${s.file ?? 'null'}:${s.line}:${s.col}:${s.alloc}:${s.count}`).join('|');
  check('v138.10:排序全序(alloc↓ → count↓ → file 码元↑(null 最后) → line↑ → col↑)',
    sortKeys === 'b.ming:1:1:3:2|a.ming:1:1:3:1|a.ming:1:5:2:1|a.ming:2:1:2:1|null:0:0:2:1',
    sortKeys);

  // ---- T1 引擎侧:构造器 allocTrace/enableAllocTrace 幂等/allocReport/越限 failure 同源;VM tree 腿继承 ----
  const fakeCheck = { entry: { file: 'unit138.ming', absPath: null, items: new Map() }, modules: [], diags: [], methodImpls: null };
  const iOff = new Interp(fakeCheck, {});
  iOff.chargeAllocBytes(3, { file: 'unit138.ming', line: 1, col: 2 });
  const iOn = new Interp(fakeCheck, { allocTrace: true });
  const traceOn = iOn.allocTrace;
  const traceIdem = iOn.enableAllocTrace();
  iOn.chargeAllocBytes(2, { file: 'unit138.ming', line: 3, col: 4 });
  iOn.chargeAllocBytes(0, { file: 'unit138.ming', line: 3, col: 4 });
  const repI = iOn.allocReport({ engine: 'vm', wasm: false });
  const iFail = new Interp(fakeCheck, { allocTrace: true, maxAlloc: 5 });
  let thrownI = null;
  try { iFail.chargeAllocBytes(6, { file: 'unit138.ming', line: 7, col: 8 }); } catch (e) { thrownI = e; }
  const repF = iFail.allocReport({ engine: 'vm', wasm: false });
  const vTree = new VMInterp(fakeCheck, { tree: true, allocTrace: true });
  vTree.chargeAllocBytes(4, { file: 'unit138.ming', line: 9, col: 10 });
  const repV = vTree.allocReport({ engine: 'tree', wasm: false });
  check('v138.11:Interp 构造器 allocTrace/enableAllocTrace 幂等/allocReport/越限 failure 同源;VM tree 腿继承;默认关闭 sink 不建 trace',
    iOff.allocTrace === null && iOff.allocBytes === 3
    && traceOn === traceIdem && iOn.allocBytes === 2
    && repI.total === 2 && repI.events === 1 && repI.sites.length === 1 && repI.sites[0].file === 'unit138.ming'
    && repI.sites[0].line === 3 && repI.sites[0].col === 4 && repI.sites[0].alloc === 2
    && !!thrownI && thrownI.code === 'M4011' && thrownI.message.includes('累计分配 6')
    && repF.total === 6 && repF.peak === 6 && repF.failure && repF.failure.line === 7 && repF.failure.col === 8
    && repF.failure.attempted === 6 && repF.failure.limit === 5
    && vTree.tree === true && repV.engine === 'tree' && repV.wasm === false && repV.total === 4
    && repV.sites[0].file === 'unit138.ming' && repV.sites[0].alloc === 4,
    `off=${iOff.allocTrace} repI=${JSON.stringify(repI)} repF=${JSON.stringify(repF?.failure)} repV=${JSON.stringify(repV).slice(0, 140)}`);

  // ---- #7 --json 协议(stdout 键集不变;stderr 一行报告 JSON)----
  const onAj = run138(['run', fA, '--json', '--mem-report']);
  const offAj2 = run138(['run', fA, '--json']);
  const onJ = parse138(onAj.stdout), offJ = parse138(offAj2.stdout);
  const onJl = lines138(onAj.stderr);
  const repJ = parse138(onJl[0]);
  check('v138.12:--json 成功路径 stdout 键集/键序不变(除 ms 外逐字段相同),stderr 恰一行可解析报告 JSON',
    onAj.code === 0 && offAj2.code === 0 && !!onJ && !!offJ
    && JSON.stringify(Object.keys(onJ)) === JSON.stringify(Object.keys(offJ))
    && stripMs138(onJ) === stripMs138(offJ)
    && onJl.length === 1 && !!repJ && repJ.version === 1 && repJ.engine === 'vm' && repJ.wasm === true
    && repJ.unit === 'quota' && repJ.total === 24 && repJ.limit === 268435456 && repJ.peak === 24
    && repJ.events === 10 && repJ.total_sites === 3 && repJ.omitted_sites === 0 && repJ.top_n === 20
    && repJ.failure === null && repJ.sites.length === 3 && repJ.sites[0].line === 15 && repJ.sites[0].col === 21,
    `stdout=${JSON.stringify(Object.keys(onJ ?? {}))} err=${JSON.stringify(onAj.stderr.slice(0, 200))}`);

  const mjOn = run138(['run', fA, '--json', '--mem-report', '--max-alloc', '5']);
  const mjOff = run138(['run', fA, '--json', '--max-alloc', '5']);
  const mjOnJ = parse138(mjOn.stdout), mjOffJ = parse138(mjOff.stdout);
  const mjLines = lines138(mjOn.stderr);
  const mjRep = parse138(mjLines[0]);
  check('v138.13:--json M4011 路径 stdout 键集不变、stderr 恰一行报告带 failure(未开 MING_STATS);基线 stderr 空',
    mjOn.code === 101 && mjOff.code === 101 && mjOff.stderr === ''
    && !!mjOnJ && !!mjOffJ
    && JSON.stringify(Object.keys(mjOnJ)) === JSON.stringify(Object.keys(mjOffJ))
    && stripMs138(mjOnJ) === stripMs138(mjOffJ)
    && mjLines.length === 1 && !!mjRep && !!mjRep.failure
    && mjRep.failure.code === 'M4011' && mjRep.failure.line === 5 && mjRep.failure.col === 16
    && mjRep.failure.attempted === 6 && mjRep.total === 6 && mjRep.limit === 5,
    `code=${mjOn.code}/${mjOff.code} lines=${mjLines.length} err=${mjOn.stderr.slice(0, 200)}`);

  // ---- #9 退出码与 panic 诊断首行 ----
  const fDiv = W138('div.ming', 'fn main() with io { let a = 1; let b = 0; print(str(a / b)); }\n');
  const fSleep = W138('sleep.ming', [
    'use std.io;',
    'use std.time;',
    '',
    'fn main() with io, time {',
    '    std.time.sleep(300);',
    '    print("done");',
    '}',
    '',
  ].join('\n'));
  const p1Off = run138(['run', fA, '--max-alloc', '5']);
  const p1On = run138(['run', fA, '--max-alloc', '5', '--mem-report']);
  const pDivOff = run138(['run', fDiv]);
  const pDivOn = run138(['run', fDiv, '--mem-report']);
  const pMsOff = run138(['run', fSleep, '--max-ms', '100']);
  const pMsOn = run138(['run', fSleep, '--max-ms', '100', '--mem-report']);
  const firstLine138 = (s) => s.split('\n')[0];
  check('v138.14:退出码与诊断首行逐字不变(M4011/M4004 普通 panic/M4012;报告只追加在诊断之后)',
    p1Off.code === 101 && p1On.code === 101 && firstLine138(p1Off.stderr) === firstLine138(p1On.stderr)
    && pDivOff.code === 101 && pDivOn.code === 101 && firstLine138(pDivOff.stderr) === firstLine138(pDivOn.stderr)
    && pMsOff.code === 101 && pMsOn.code === 101 && firstLine138(pMsOff.stderr) === firstLine138(pMsOn.stderr)
    && firstLine138(p1On.stderr).includes('M4011') && firstLine138(pDivOn.stderr).includes('M4004')
    && firstLine138(pMsOn.stderr).includes('M4012')
    && p1On.stderr.includes('内存报告(单位=配额单位') && pDivOn.stderr.includes('内存报告(单位=配额单位')
    && pMsOn.stderr.includes('内存报告(单位=配额单位')
    && !p1Off.stderr.includes('内存报告') && !pDivOff.stderr.includes('内存报告') && !pMsOff.stderr.includes('内存报告'),
    `codes=${p1Off.code}/${p1On.code},${pDivOff.code}/${pDivOn.code},${pMsOff.code}/${pMsOn.code} lines=${JSON.stringify(firstLine138(p1Off.stderr).slice(0, 80))}|${JSON.stringify(firstLine138(pDivOff.stderr).slice(0, 80))}|${JSON.stringify(firstLine138(pMsOff.stderr).slice(0, 80))}`);

  // ---- #10 失败类型:--max-steps 耗尽 / 普通 panic / --max-ms / eval 内层 / sync worker 内层 ----
  const fStep = W138('steps.ming', 'fn main() with io { let mut i = 0; while i < 1000000 { i += 1; } print(str(i)); }\n');
  const rsStep = run138(['run', fStep, '--json', '--mem-report', '--max-steps', '50']);
  const jStep = parse138(rsStep.stdout), repStep = parse138(rsStep.stderr);
  check('v138.15:--max-steps 耗尽(M4001):报告仍输出且 failure null、total/events 0',
    rsStep.code === 101 && jStep && jStep.diagnostics && jStep.diagnostics[0].code === 'M4001'
    && !!repStep && repStep.failure === null && repStep.total === 0 && repStep.events === 0 && repStep.sites.length === 0,
    `code=${rsStep.code} rep=${JSON.stringify(repStep).slice(0, 160)}`);

  const rDivJ = run138(['run', fDiv, '--json', '--mem-report']);
  const jDiv = parse138(rDivJ.stdout), repDiv = parse138(rDivJ.stderr);
  check('v138.16:普通 panic(M4004):报告 failure null(仅 M4011 写入 failure)',
    rDivJ.code === 101 && jDiv && jDiv.diagnostics && jDiv.diagnostics[0].code === 'M4004'
    && !!repDiv && repDiv.failure === null && repDiv.total === 0 && repDiv.events === 0,
    `code=${rDivJ.code} rep=${JSON.stringify(repDiv).slice(0, 160)}`);

  const rMsJ = run138(['run', fSleep, '--json', '--mem-report', '--max-ms', '100']);
  const jMs = parse138(rMsJ.stdout), repMs = parse138(rMsJ.stderr);
  check('v138.17:--max-ms 熔断(M4012):报告存在且 failure null(宽松断言,不锁数字)',
    rMsJ.code === 101 && jMs && jMs.diagnostics && jMs.diagnostics[0].code === 'M4012'
    && !!repMs && repMs.unit === 'quota' && repMs.version === 1 && repMs.failure === null && repMs.top_n === 20,
    `code=${rMsJ.code} rep=${JSON.stringify(repMs).slice(0, 160)}`);

  const evalSrc138 = 'fn main() with io { let mut v: Vec[i64] = []; for i in 0..1000 { v.push(i); } print(str(v.len())); }';
  const fEval = W138('eval_inner.ming', [
    'fn main() with io, eval {',
    '    match eval(' + JSON.stringify(evalSrc138) + ') {',
    '        Ok(s) => print("OK:" + s),',
    '        Err(e) => { print("ERR:" + e); },',
    '    }',
    '}',
    '',
  ].join('\n'));
  const rEval = run138(['run', fEval, '--json', '--mem-report', '--max-alloc', '500']);
  const jEval = parse138(rEval.stdout), repEval = parse138(rEval.stderr);
  check('v138.18:eval 内层 M4011 不计入主报告(主 failure null;内层错误按既有 Err 呈现)',
    rEval.code === 0 && jEval && jEval.ok === true && jEval.stdout.includes('M4011')
    && !!repEval && repEval.failure === null,
    `code=${rEval.code} out=${JSON.stringify(jEval?.stdout?.slice(0, 120))} rep=${JSON.stringify(repEval).slice(0, 160)}`);

  const fSync = W138('sync_inner.ming', [
    'use std.sync;',
    'fn fill(n: i64) -> i64 { let mut v: Vec[i64] = []; for i in 0..1000 { v.push(i); } return v.len(); }',
    'fn main() with io, sync {',
    '    match std.sync.join(std.sync.spawn(fill, 1)) {',
    '        Ok(v) => print("OK:" + str(v)),',
    '        Err(e) => print("ERR:" + e),',
    '    }',
    '}',
    '',
  ].join('\n'));
  const rSync = run138(['run', fSync, '--json', '--mem-report', '--max-alloc', '500']);
  const jSync = parse138(rSync.stdout), repSync = parse138(rSync.stderr);
  check('v138.19:sync worker 内层 M4011 不计入主报告(主 failure null;worker 错误经 join Err 呈现)',
    rSync.code === 0 && jSync && jSync.ok === true && jSync.stdout.includes('ERR:')
    && (jSync.stdout.includes('M4011') || jSync.stdout.includes('内存配额超限'))
    && !!repSync && repSync.failure === null,
    `code=${rSync.code} out=${JSON.stringify(jSync?.stdout?.slice(0, 120))} rep=${JSON.stringify(repSync).slice(0, 160)}`);

  // ---- #11 零分配程序 ----
  const fZero = W138('zero.ming', 'fn main() with io { print("hi"); }\n');
  const rZero = run138(['run', fZero, '--json', '--mem-report']);
  const jZero = parse138(rZero.stdout), repZero = parse138(rZero.stderr);
  const rZeroT = run138(['run', fZero, '--mem-report']);
  check('v138.20:零分配程序仍输出报告(total 0/events 0/sites [];退出码与 stdout 不变)',
    rZero.code === 0 && jZero && jZero.stdout === 'hi\n' && jZero.exit_code === 0
    && repZero && repZero.total === 0 && repZero.events === 0 && repZero.sites.length === 0 && repZero.failure === null
    && rZeroT.code === 0 && rZeroT.stdout === 'hi\n'
    && rZeroT.stderr === '内存报告(单位=配额单位,非字节/非 RSS):合计 0 / 上限 268435456;峰值 0;事件 0;分配点 0(列出 0)\n',
    `rep=${JSON.stringify(repZero)} text=${JSON.stringify(rZeroT.stderr)}`);

  // ---- #12 引擎/字段 ----
  const rEngDef = run138(['run', fA, '--json', '--mem-report']);
  const rEngNo = run138(['run', fA, '--json', '--mem-report', '--no-wasm']);
  const rEngTree = run138(['run', fA, '--json', '--mem-report', '--tree']);
  const repDef = parse138(rEngDef.stderr), repNo = parse138(rEngNo.stderr), repTree = parse138(rEngTree.stderr);
  check('v138.21:引擎/字段:默认 vm/true、--no-wasm vm/false、--tree tree/false;三者同夹具 total 24',
    repDef && repDef.engine === 'vm' && repDef.wasm === true && repDef.total === 24
    && repNo && repNo.engine === 'vm' && repNo.wasm === false && repNo.total === 24
    && repTree && repTree.engine === 'tree' && repTree.wasm === false && repTree.total === 24,
    `def=${JSON.stringify(repDef && { e: repDef.engine, w: repDef.wasm, t: repDef.total })} no=${JSON.stringify(repNo && { e: repNo.engine, w: repNo.wasm, t: repNo.total })} tree=${JSON.stringify(repTree && { e: repTree.engine, w: repTree.wasm, t: repTree.total })}`);

  // ---- #13 env 等价(只认精确 '1')----
  const envRunText = run138(['run', fA], { MING_ALLOC_TRACE: '1' });
  const envRunJson = run138(['run', fA, '--json'], { MING_ALLOC_TRACE: '1' });
  const envTrue = run138(['run', fA], { MING_ALLOC_TRACE: 'true' });
  check('v138.22:env 等价(精确 1):MING_ALLOC_TRACE=1 与旗标在 human/JSON 下 stderr 逐字节一致;非 "1" 不启用',
    envRunText.code === 0 && envRunText.stdout === onA1.stdout && envRunText.stderr === onA1.stderr
    && envRunJson.code === 0 && envRunJson.stderr === onAj.stderr && parse138(envRunJson.stderr) !== null
    && envTrue.code === 0 && envTrue.stderr === '' && envTrue.stdout === offA.stdout,
    `textEq=${envRunText.stderr === onA1.stderr} jsonEq=${envRunJson.stderr === onAj.stderr} trueErr=${JSON.stringify(envTrue.stderr)}`);

  // ---- #13/#14 tools prebuilt 缓存 miss/hit(确定性制造 miss:按 toolCacheKey 复现键)----
  const tdir138 = path.join(v138, 'tdir');
  fs.mkdirSync(tdir138, { recursive: true });
  fs.writeFileSync(path.join(tdir138, 'a.txt'), 'alpha\nbeta\n', 'utf8');
  fs.writeFileSync(path.join(tdir138, 'b.txt'), 'gamma\n', 'utf8');
  const compilerHash138 = (() => {
    const files = [];
    for (const dirName of ['bin', 'src']) {
      const dir = path.join(ROOT, dirName);
      for (const n of fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort()) files.push(dirName + '/' + n);
    }
    files.sort();
    const h = createHash('sha256');
    for (const rel of files) { h.update(rel + '\u0000'); h.update(fs.readFileSync(path.join(ROOT, rel))); h.update('\u0000'); }
    return h.digest('hex').slice(0, 32);
  })();
  const toolSrc138 = fs.readFileSync(path.join(ROOT, 'tools', 'treehash.ming'), 'utf8');
  const cacheKey138 = createHash('sha256').update(JSON.stringify({
    v: VERSION138, node: process.versions.node.split('.')[0], compiler: compilerHash138,
    noOpt: false, tool: 'treehash.ming', src: toolSrc138,
  })).digest('hex');
  const cacheFile138 = path.join(ROOT, '.ming-cache', 'tools', cacheKey138 + '.json');
  fs.rmSync(cacheFile138, { force: true });
  const toolMiss = run138(['tools', 'treehash', tdir138, '--mem-report'], { MING_TOOLS_DEBUG: '1' });
  const toolHit = run138(['tools', 'treehash', tdir138, '--mem-report'], { MING_TOOLS_DEBUG: '1' });
  const toolEnv = run138(['tools', 'treehash', tdir138], { MING_ALLOC_TRACE: '1' });
  const repToolMiss = stripDbg138(toolMiss.stderr);
  const repToolHit = stripDbg138(toolHit.stderr);
  check('v138.23:tools <tool> prebuilt 缓存 miss/hit:两次报告非空且逐字节一致;env 与旗标一致',
    toolMiss.code === 0 && toolHit.code === 0
    && toolMiss.stderr.includes('[tools-cache] stored treehash.ming') && toolHit.stderr.includes('[tools-cache] hit treehash.ming')
    && repToolMiss === repToolHit && repToolHit === stripDbg138(toolEnv.stderr)
    && /内存报告\(.*事件 ([1-9]\d*);分配点 ([1-9]\d*)\(/.test(repToolHit),
    `miss=${toolMiss.stderr.slice(0, 160)} hit=${toolHit.stderr.slice(0, 160)} eq=${repToolMiss === repToolHit}`);

  // ---- #15 正允许表拒绝 ----
  const rejectCmds = [
    ['test', fA], ['check', fA], ['build'], ['cc', fA], ['doctor'], ['api'], ['explain', fA + ':1'], ['effects', fA],
    ['fmt', fA], ['doc', fA], ['lsp'], ['repl'], ['bridge'], ['init'], ['help'], ['--help'], ['-h'], ['version'], ['--version'],
    ['tools', '--list'], ['tools', 'list'], ['tools'],
  ];
  const rejRes = rejectCmds.map((c) => run138([...c, '--mem-report'], {}, { cwd: v138, timeout: 15000 }));
  const rejOk = rejRes.every((r) => r.code === 1 && r.stderr.includes('--mem-report 只用于执行程序') && r.stderr.includes('请去掉该旗标'));
  check('v138.24:正允许表拒绝(显式 --mem-report):test/check/build/...+help/version/tools 列表 = stderr 具名 + exit 1',
    rejOk, rejectCmds.map((c, i) => `${c[0]}:${rejRes[i].code}:${rejRes[i].stderr.slice(0, 60)}`).join(' | '));

  const rejJson1 = run138(['test', fA, '--mem-report', '--json'], {}, { cwd: v138 });
  const rejJson2 = run138(['version', '--mem-report', '--json'], {}, { cwd: v138 });
  const rj1 = parse138(rejJson1.stdout), rj2 = parse138(rejJson2.stdout);
  check('v138.25:拒绝面 --json 走既有 fail 协议(stdout 一行 {ok:false,error} + exit 1;不新造协议)',
    rejJson1.code === 1 && rejJson1.stderr === '' && !!rj1 && rj1.ok === false && /--mem-report 只用于执行程序/.test(rj1.error)
    && rejJson2.code === 1 && rejJson2.stderr === '' && !!rj2 && rj2.ok === false && /--mem-report 只用于执行程序/.test(rj2.error),
    `1=${rejJson1.code}/${JSON.stringify(rj1)} 2=${rejJson2.code}/${JSON.stringify(rj2)}`);

  const rejUnknown = run138(['tools', 'nosuchtool138', '--mem-report'], {}, { cwd: v138 });
  check('v138.26:tools <未知工具> --mem-report 保持既有"未知工具"错误(不被旗标改成成功;不生成报告)',
    rejUnknown.code === 1 && rejUnknown.stderr.includes('未知工具 "nosuchtool138"') && !rejUnknown.stderr.includes('内存报告')
    && !rejUnknown.stderr.includes('--mem-report 只用于执行程序'),
    rejUnknown.stderr.slice(0, 160));

  // ---- #15 项目模式(run 无文件参数)----
  const proj138 = path.join(v138, 'proj');
  fs.mkdirSync(proj138, { recursive: true });
  fs.writeFileSync(path.join(proj138, 'ming.toml'), '[project]\nname = "alloc138"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
  fs.writeFileSync(path.join(proj138, 'main.ming'), 'fn main() with io {\n    let s = "ab" + "cd";\n    print(str(s.char_len()));\n}\n', 'utf8');
  const projRun = run138(['run', '--mem-report'], {}, { cwd: proj138 });
  check('v138.27:项目模式 ming run --mem-report(无文件参数)→ projectEntry 正常运行并输出报告(不误拒)',
    projRun.code === 0 && projRun.stdout === '4\n' && projRun.stderr.includes('内存报告(单位=配额单位')
    && projRun.stderr.includes('合计 4 ') && projRun.stderr.includes('分配点 1(列出 1)'),
    `code=${projRun.code} out=${JSON.stringify(projRun.stdout)} err=${JSON.stringify(projRun.stderr.slice(0, 200))}`);

  // ---- #13 env 只影响 run/tools <tool> 执行路径(test/tools --list 不产生报告)----
  const fTest = W138('unit_test.ming', 'test t1 { assert_eq(1, 1); }\n');
  const tOff = run138(['test', fTest]);
  const tEnv = run138(['test', fTest], { MING_ALLOC_TRACE: '1' });
  const listOff = run138(['tools', '--list']);
  const listEnv = run138(['tools', '--list'], { MING_ALLOC_TRACE: '1' });
  check('v138.28:MING_ALLOC_TRACE=1 只影响 run/tools <tool> 执行路径:ming test 与 tools --list 不产生报告(输出/退出码不变)',
    tOff.code === tEnv.code && tOff.stdout === tEnv.stdout && tOff.stderr === tEnv.stderr && !tEnv.stderr.includes('内存报告')
    && listOff.code === listEnv.code && listOff.stdout === listEnv.stdout && listOff.stderr === listEnv.stderr && !listEnv.stderr.includes('内存报告'),
    `test=${tOff.code}/${tEnv.code} list=${listOff.code}/${listEnv.code}`);

  // ---- #16 build 拒绝 + dist launcher ----
  const bproj138 = path.join(v138, 'bproj');
  fs.mkdirSync(bproj138, { recursive: true });
  fs.writeFileSync(path.join(bproj138, 'ming.toml'), '[project]\nname = "allocbuild138"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
  fs.writeFileSync(path.join(bproj138, 'main.ming'), [
    'fn main(args: Vec[Untrusted[str]]) with io {',
    '    print(str(args.len()));',
    '    if args.len() > 0 { print(args[0]); }',
    '}',
    '',
  ].join('\n'), 'utf8');
  const bRej = run138(['build', '--mem-report'], {}, { cwd: bproj138 });
  const bRejJ = run138(['build', '--mem-report', '--json'], {}, { cwd: bproj138 });
  const bRejJObj = parse138(bRejJ.stdout);
  check('v138.29:ming build --mem-report 走 fail 口径拒绝 exit 1(文本 stderr / --json stdout JSON)',
    bRej.code === 1 && bRej.stderr.includes('--mem-report 只用于执行程序') && bRej.stderr.includes('build 不执行程序')
    && bRejJ.code === 1 && !!bRejJObj && bRejJObj.ok === false && /--mem-report 只用于执行程序/.test(bRejJObj.error)
    && !fs.existsSync(path.join(bproj138, 'dist')),
    `text=${bRej.code}/${bRej.stderr.slice(0, 80)} json=${bRejJ.code}/${JSON.stringify(bRejJObj)}`);

  const bBuild = run138(['build'], {}, { cwd: bproj138, timeout: 120000 });
  const launcher138 = path.join(bproj138, 'dist', 'ming-app.mjs');
  if (bBuild.code === 0 && fs.existsSync(launcher138)) {
    const lBase = spawn138([launcher138], {}, { cwd: bproj138 });
    const lFlag = spawn138([launcher138, '--mem-report'], {}, { cwd: bproj138 });
    const lEnv = spawn138([launcher138], { MING_ALLOC_TRACE: '1' }, { cwd: bproj138 });
    check('v138.30:build 产物 launcher:不生成报告;--mem-report 按既有 argv 透传为程序参数;MING_ALLOC_TRACE=1 仅具名 stderr 提示(不改 stdout/退出码)',
      lBase.code === 0 && lBase.stdout === '0\n' && lBase.stderr === ''
      && lFlag.code === 0 && lFlag.stdout === '1\n--mem-report\n' && lFlag.stderr === '' && !lFlag.stderr.includes('内存报告')
      && lEnv.code === 0 && lEnv.stdout === lBase.stdout
      && lEnv.stderr.includes('MING_ALLOC_TRACE 不适用于 ming build 产物:launcher 不生成分配报告')
      && !lEnv.stderr.includes('内存报告'),
      `base=${lBase.code}/${JSON.stringify(lBase.stdout)}/${JSON.stringify(lBase.stderr)} flag=${lFlag.code}/${JSON.stringify(lFlag.stdout)}/${JSON.stringify(lFlag.stderr)} env=${lEnv.code}/${JSON.stringify(lEnv.stderr)}`);
  } else {
    check('v138.30:build 产物 launcher', false, `build code=${bBuild.code} stderr=${(bBuild.stderr ?? '').slice(0, 160)} stdout=${(bBuild.stdout ?? '').slice(0, 160)}`);
  }

  // ---- #17 已知跨引擎分歧登记(strcat 夹具)----
  const fB = W138('strcat.ming', [
    'fn cat(a: str, b: str) -> str {',
    '    return a + b;',
    '}',
    '',
    'fn main() with io {',
    '    print(cat("😀", "😀"));',
    '}',
    '',
  ].join('\n'));
  const dB = [
    ['def', [], 2, 0],
    ['nowasm', ['--no-wasm'], 4, 101],
    ['tree', ['--tree'], 4, 101],
  ].map(([name, eng, total, lim3Code]) => {
    const free = run138(['run', fB, '--json', '--mem-report', ...eng]);
    const freeRep = parse138(free.stderr);
    const lim = run138(['run', fB, '--json', '--mem-report', '--max-alloc', '3', ...eng]);
    const limJ = parse138(lim.stdout), limRep = parse138(lim.stderr);
    return { name, free, freeRep, lim, limJ, limRep, total, lim3Code };
  });
  const dBok = dB.every((x) =>
    x.free.code === 0 && x.freeRep && x.freeRep.total === x.total && x.freeRep.failure === null
    && x.lim.code === x.lim3Code
    && (x.lim3Code === 0
      ? (x.limJ && x.limJ.ok === true && x.limRep && x.limRep.total === 2 && x.limRep.failure === null)
      : (x.limJ && x.limJ.ok === false && x.limJ.diagnostics?.[0]?.line === 2 && x.limJ.diagnostics?.[0]?.col === 14
         && x.limRep && x.limRep.failure && x.limRep.failure.attempted === 4 && x.limRep.failure.line === 2 && x.limRep.failure.col === 14)));
  check('v138.31:已知跨引擎分歧登记(strcat):默认 total=2、--no-wasm/--tree total=4;--max-alloc 3 默认 exit 0、另两腿 M4011 累计 4 @2:14',
    dBok, dB.map((x) => `${x.name}:free=${x.freeRep?.total}/${x.freeRep?.failure ? 'F' : '-'} lim=${x.lim.code}/${x.limRep?.failure?.attempted}@${x.limRep?.failure?.line}:${x.limRep?.failure?.col}`).join(' | '));

  // ---- #18 发射路径:既有栈溢出夹具 + 白盒内部错误/RangeError ----
  const fStack = W138('stack.ming', 'fn f(n: i64) -> i64 { return f(n + 1); } fn main() with io { print(str(f(0))); }\n');
  const rStack = run138(['run', fStack, '--json', '--mem-report']);
  const jStack = parse138(rStack.stdout), repStack = parse138(rStack.stderr);
  check('v138.32:既有栈溢出夹具:报告仍输出(M4005,exit 101;不锁 RangeError/Panic 具体兜底分支)',
    rStack.code === 101 && jStack && jStack.diagnostics && jStack.diagnostics[0].code === 'M4005'
    && !!repStack && repStack.version === 1 && repStack.unit === 'quota',
    `code=${rStack.code} rep=${JSON.stringify(repStack).slice(0, 160)}`);

  const nodeMajor138 = Number(process.versions.node.split('.')[0]);
  const nodeMinor138 = Number(process.versions.node.split('.')[1]);
  const hasImportFlag138 = nodeMajor138 >= 20 || (nodeMajor138 === 18 && nodeMinor138 >= 18);
  const vmUrl138 = pathToFileURL(path.join(ROOT, 'src', 'vm.js')).href;
  const patchInternal = W138('patch_internal.mjs', `import { VMInterp } from ${JSON.stringify(vmUrl138)};\nVMInterp.prototype.runMain = function () { throw new Error('alloc138-internal-boom'); };\n`);
  const patchRange = W138('patch_range.mjs', `import { VMInterp } from ${JSON.stringify(vmUrl138)};\nVMInterp.prototype.runMain = function () { throw new RangeError('alloc138-range-boom'); };\n`);
  if (hasImportFlag138) {
    const pi = spawn138(['--import', pathToFileURL(patchInternal).href, MING, 'run', fA, '--mem-report']);
    const pr = spawn138(['--import', pathToFileURL(patchRange).href, MING, 'run', fA, '--mem-report']);
    check('v138.33:发射路径白盒(内部错误 exit 2):报告在 emitRunStats 之前输出、不改变内部错误退出码/诊断',
      pi.code === 2 && pi.stdout === ''
      && pi.stderr.includes('内部错误(这是 Ming 工具链的 bug') && pi.stderr.includes('alloc138-internal-boom')
      && pi.stderr.includes('内存报告(单位=配额单位') && pi.stderr.includes('合计 0 '),
      `code=${pi.code} err=${pi.stderr.slice(0, 260)}`);
    check('v138.34:发射路径白盒(RangeError → M4005 exit 101):报告输出、诊断首行不变',
      pr.code === 101 && pr.stdout === ''
      && pr.stderr.includes('M4005[stack-overflow]: 调用栈过深') && !pr.stderr.includes('alloc138-range-boom')
      && pr.stderr.includes('内存报告(单位=配额单位') && pr.stderr.includes('合计 0 '),
      `code=${pr.code} err=${pr.stderr.slice(0, 260)}`);
  } else {
    check('v138.33:发射路径白盒内部错误(跳过:Node < 18.18 无 --import)', true, 'skip: Node ' + process.versions.node);
    check('v138.34:发射路径白盒 RangeError(跳过:Node < 18.18 无 --import)', true, 'skip: Node ' + process.versions.node);
  }

  // ---- #18 不发射路径 ----
  const noFile = run138(['run', '--mem-report'], {}, { cwd: v138 });
  const strictConflict = run138(['run', fA, '--strict-wasm', '--tree', '--mem-report'], {}, { cwd: v138 });
  const loadFailJ = run138(['run', path.join(v138, 'does_not_exist_138.ming'), '--json', '--mem-report'], {}, { cwd: v138 });
  const loadFailJObj = parse138(loadFailJ.stdout);
  const hostMissing = run138(['run', fA, '--host', path.join(v138, 'no_host_138.mjs'), '--mem-report'], {}, { cwd: v138 });
  const hostBad = W138('host_bad.mjs', 'export default 42;\n');
  const hostProtocol = run138(['run', fA, '--host', hostBad, '--mem-report'], {}, { cwd: v138 });
  const fFb = W138('fb.ming', [
    'fn g(v: Vec[i64]) -> i64 { let msg = "need"; return v.get(0).expect(msg); }',
    'fn main() with io { print(str(g([1, 2]))); }',
    '',
  ].join('\n'));
  const strictFb = run138(['run', fFb, '--strict-wasm', '--mem-report'], {}, { cwd: v138 });
  check('v138.35:不发射路径无报告(!file / strict 互斥 / check-load 失败 / --host 加载失败 / 宿主违约 M4022 / strict-wasm 回落 exit 2)',
    noFile.code === 1 && noFile.stderr.includes('run 需要一个 .ming 文件') && !noFile.stderr.includes('内存报告')
    && strictConflict.code === 1 && strictConflict.stderr.includes('互斥') && !strictConflict.stderr.includes('内存报告')
    && loadFailJ.code === 1 && loadFailJ.stderr === '' && !!loadFailJObj && loadFailJObj.ok === false
    && hostMissing.code === 1 && hostMissing.stderr.includes('--host 无法加载宿主模块') && !hostMissing.stderr.includes('内存报告')
    && hostProtocol.code === 101 && hostProtocol.stderr.includes('M4022') && !hostProtocol.stderr.includes('内存报告')
    && strictFb.code === 2 && strictFb.stderr.includes('strict-wasm:') && !strictFb.stderr.includes('内存报告'),
    `noFile=${noFile.code} conflict=${strictConflict.code} load=${loadFailJ.code}/${JSON.stringify(loadFailJ.stderr.slice(0, 60))} host=${hostMissing.code}/${hostProtocol.code} fb=${strictFb.code}/${JSON.stringify(strictFb.stderr.slice(0, 80))}`);

  // ---- #20 env 别名经 proc.exec 子进程继承(登记行为,自动化)----
  const fChild = W138('inherit_child.ming', 'fn main() with io { print("child-ok"); }\n');
  const fParent = W138('inherit_parent.ming', [
    'use std.proc;',
    'fn main() with io, proc {',
    '    match std.proc.exec(' + JSON.stringify(process.execPath) + ', [' + JSON.stringify(MING) + ', "run", ' + JSON.stringify(fChild) + ']) {',
    '        Ok((exit, so, se)) => { print(str(exit)); print(so); print(se); },',
    '        Err(e) => print("ERR:" + e),',
    '    }',
    '}',
    '',
  ].join('\n'));
  const inheritRun = run138(['run', fParent], { MING_ALLOC_TRACE: '1' });
  check('v138.36:env 别名经 proc.exec 子进程继承(登记行为):子 ming run 报告进入父程序捕获的 stderr;父自身报告仍走父 stderr',
    inheritRun.code === 0
    && inheritRun.stdout.includes('child-ok')
    && inheritRun.stdout.includes('内存报告(单位=配额单位') && inheritRun.stdout.includes('合计 0 ')
    && inheritRun.stderr.includes('内存报告(单位=配额单位'),
    `code=${inheritRun.code} out=${JSON.stringify(inheritRun.stdout.slice(0, 200))} err=${JSON.stringify(inheritRun.stderr.slice(0, 160))}`);

  fs.rmSync(v138, { recursive: true, force: true });
}

// ==================== §139 plan §25 Wave 2 B5:ming check --watch ====================
// 覆盖(开发期文件监听;非确定性功能,只断言可观测的确定性锚点):
//   --watch 与 --json 互斥具名错误 exit 1 · 其他命令/help/--help/无命令/坏参数带 --watch 具名拒绝 exit 1 ·
//   前置参数/配置/输入错误(proof-format/proof-manifest/stub/strict-wasm 冲突/不存在输入路径)在监听前 exit 1 不挂起 ·
//   非 watch check 输出/退出码不变(警告/错误/干净三锚) ·
//   子进程 watch:初始 [watch] 启动头 + 既有 W3101 渲染;无变更 1.2s 存活;
//   写源文件触发 [watch] 文件变更 头 + 重新检查为 M3002(含新源码摘录,验证源码行缓存清理);
//   error 后仍存活;轮询等待(15s,容忍高负载);结束杀进程/清临时目录 ·
//   初始输出去掉 [watch] 行后与普通 check 逐字一致 · 目录参数递归监听 + `_` 开头目录忽略 ·
//   项目模式(ming.toml):监听项目根递归、改 imported 子目录触发、改 entry 重读清单生效.
//   坏 ming.toml:普通 check 与 check --watch 均具名 M5001 exit 1、无 formatDiag TypeError ·
//   启动窗口追赶:watcher 先于首检建立,spawn 后立即写入的新内容最终必被检查(W3101).
//   Windows 下 child.kill('SIGINT') 是平台强制终止(不执行 JS handler),故本节的终止断言只证明进程终止;
//   SIGINT exit 0 由处理器路径保证(POSIX 可验证),不在 Windows 上伪造.
//   (文件监听不占 TCP 端口 → PAR_GROUPS 组3;跨平台递归性能不承诺,见 GUIDE §19)
