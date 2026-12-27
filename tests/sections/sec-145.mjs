secBegin('145');
{
  const perf = await import('../src/perf.js');
  const {
    PERF_KEYS, PERF_ASSIGN_LINES, PERF_BASELINE_SCHEMA, PERF_GATE_CORE,
    makePerfFixture, writePerfFixture, measurePerf, evaluatePerf, computeLimits,
    saveBaseline, loadBaseline, perfDate, formatPerfText, median,
  } = perf;
  const D145 = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-sec145-'));
  const T145 = (name) => path.join(D145, name);
  const repoBaselinePath = path.join(ROOT, 'tests', 'perf.baseline.json');
  const repoBaselineBefore = fs.readFileSync(repoBaselinePath, 'utf8');
  const v145Version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

  // ---- 模块纯函数:fixture 确定性 ----
  const f3 = makePerfFixture(3);
  check('v145.1:makePerfFixture(3) 确定性形状(头部 2 行 + 3 条 x = x + (i%97) + print + } 共 7 行)',
    f3 === ['fn main() with io {', '    let mut x = 0;', '    x = x + 0;', '    x = x + 1;', '    x = x + 2;', '    print(str(x));', '}', ''].join('\n'),
    JSON.stringify(f3));
  const fBigA = makePerfFixture(), fBigB = makePerfFixture();
  check('v145.2:默认 fixture = 50,000 条赋值语句(50,004 行;同进程两次调用逐字节相等)',
    PERF_ASSIGN_LINES === 50000 && fBigA === fBigB && fBigA.split('\n').length - 1 === 50004
      && fBigA.startsWith('fn main() with io {\n    let mut x = 0;\n') && fBigA.endsWith('    print(str(x));\n}\n'),
    `lines=${fBigA.split('\n').length - 1}`);
  const wf145 = writePerfFixture(T145('fixdir'), 5);
  check('v145.3:writePerfFixture(dir, N) 写 <dir>/perf50k.ming 且内容 = makePerfFixture(N)',
    wf145.dir === T145('fixdir') && path.basename(wf145.file) === 'perf50k.ming'
      && fs.readFileSync(wf145.file, 'utf8') === makePerfFixture(5));

  // ---- 模块:measurePerf(注入 runner;不跑真实子进程)----
  const mkRunner145 = (o = {}) => {
    const calls = [];
    const sleep = (ms) => { if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
    const runner = (cmd, args, opt) => {
      calls.push({ cmd, args, opt });
      if (o.failCheck && args[1] === 'check') return { status: 1, stdout: '', stderr: '模拟失败' };
      if (args[0] === '-e') { sleep(o.bootMs ?? 1); return { status: 0, stdout: '0', stderr: '' }; }
      if (args[1] === 'version') { sleep(o.versionMs ?? 2); return { status: 0, stdout: 'Ming vX\n', stderr: '' }; }
      if (args[1] === 'run') { sleep(o.runMs ?? 3); return { status: 0, stdout: 'hi\n', stderr: '' }; }
      if (args[1] === 'check') {
        sleep(o.checkMs ?? 4);
        return { status: 0, stdout: '', stderr: o.noRss ? 'clear' : `warn-line\n${o.rssStderr ?? 'MING_PERF_RSS_KB=102400\n'}` };
      }
      return { status: 0, stdout: '', stderr: '' };
    };
    return { calls, runner };
  };
  {
    const { calls, runner } = mkRunner145();
    const m = measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, runner });
    const kinds = calls.map((c) => c.args[0] === '-e' ? 'boot' : c.args[1]);
    const checkCall = calls.find((c) => c.args[1] === 'check');
    const checkDir = checkCall ? path.dirname(checkCall.args[2]) : '';
    check('v145.4:measurePerf(full 默认 3 次) = 12 次调用(4 类×3)、指标顺序/数值、RSS=102400KB→100MB、check env MING_PERF_RSS=1、cwd 透传、临时目录已清理',
      calls.length === 12 && kinds.filter(k => k === 'boot').length === 3 && kinds.filter(k => k === 'version').length === 3
        && kinds.filter(k => k === 'run').length === 3 && kinds.filter(k => k === 'check').length === 3
        && JSON.stringify(Object.keys(m)) === JSON.stringify(PERF_KEYS)
        && m.node_boot_ms > 0 && m.startup_ms > 0 && m.startup_overhead_ms >= 0 && m.check_50k_ms > 0 && m.run_hello_ms > 0
        && m.peak_rss_mb === 100
        && calls.every((c) => c.opt.cwd === D145 && c.cmd === process.execPath)
        && calls.filter((c) => c.args[1] === 'check').every((c) => c.opt.env && c.opt.env.MING_PERF_RSS === '1')
        && calls.filter((c) => c.args[1] !== 'check').every((c) => !c.opt.env)
        && checkCall.args[0] === '/x/bin/ming.js' && checkCall.args[1] === 'check' && path.basename(checkCall.args[2]) === 'perf50k.ming'
        && checkDir && !fs.existsSync(checkDir),
      JSON.stringify({ m, kinds }));
  }
  {
    const { calls, runner } = mkRunner145({ bootMs: 5, versionMs: 0, noRss: true });
    const before = new Set(fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('ming-perf-')));
    const m = measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, quick: true, runner });
    const after = fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('ming-perf-') && !before.has(n));
    check('v145.5:measurePerf(quick)= 4 次调用(每类 1 次)、startup_overhead_ms 下限 0、RSS 缺失→null、无临时目录残留',
      calls.length === 4 && m.peak_rss_mb === null && m.startup_overhead_ms >= 0 && after.length === 0,
      JSON.stringify({ calls: calls.length, m, after }));
  }
  {
    const { runner } = mkRunner145({ failCheck: true });
    const before = new Set(fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('ming-perf-')));
    let err = null, m = null;
    try { m = measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, quick: true, runner }); } catch (e) { err = e; }
    const after = fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('ming-perf-') && !before.has(n));
    check('v145.6:measurePerf 子进程失败 → throw 具名错误(含 check 50k/exit 1/模拟失败)且 finally 清理临时目录',
      m === null && err instanceof Error && /check 50k fixture/.test(err.message) && /exit 1/.test(err.message)
        && err.message.includes('模拟失败') && after.length === 0,
      err ? err.message : JSON.stringify(m));
  }
  {
    const m = measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, count: 2, runner: mkRunner145({ bootMs: 0, versionMs: 0, runMs: 0, checkMs: 0 }).runner });
    check('v145.7:measurePerf(count:2) 每类 2 次 + 指标非负(获准值为 0 的测量不伪装为正)',
      PERF_KEYS.every(k => typeof m[k] === 'number' && m[k] >= 0), JSON.stringify(m));
  }

  // ---- 模块:evaluatePerf / computeLimits ----
  const M145 = { node_boot_ms: 100, startup_ms: 130, startup_overhead_ms: 30, check_50k_ms: 500, run_hello_ms: 200, peak_rss_mb: 250 };
  const L145 = { startup_ms: 200, check_50k_ms: 700, peak_rss_mb: 300, run_hello_ms: 250, startup_overhead_ms: 40 };
  const evOk145 = evaluatePerf(M145, L145);
  const evEq145 = evaluatePerf(M145, { startup_ms: 130, check_50k_ms: 500, peak_rss_mb: 250 });
  check('v145.8:evaluatePerf 通过:全部 checked、零 breaches、ok=true;value == limit 不算越界(严格 >)',
    evOk145.ok === true && evOk145.breaches.length === 0 && evOk145.skipped.length === 0
      && JSON.stringify(evOk145.checked) === JSON.stringify(['startup_ms', 'check_50k_ms', 'peak_rss_mb', 'run_hello_ms', 'startup_overhead_ms'])
      && evEq145.ok === true && evEq145.breaches.length === 0,
    JSON.stringify({ evOk145, evEq145 }));
  {
    const ev = evaluatePerf({ ...M145, startup_ms: 250, check_50k_ms: 800, peak_rss_mb: 301 }, L145);
    const bStart = ev.breaches.find(b => b.metric === 'startup_ms');
    const bCheck = ev.breaches.find(b => b.metric === 'check_50k_ms');
    const bRss = ev.breaches.find(b => b.metric === 'peak_rss_mb');
    check('v145.9:evaluatePerf 越界:breaches=[{metric,value,limit,ratio}] 三项具名、ratio 舍入两位、ok=false',
      ev.ok === false && ev.breaches.length === 3
        && bStart && bStart.value === 250 && bStart.limit === 200 && bStart.ratio === 1.25
        && bCheck && bCheck.value === 800 && bCheck.limit === 700 && bCheck.ratio === 1.14
        && bRss && bRss.value === 301 && bRss.limit === 300 && bRss.ratio === 1,
      JSON.stringify(ev));
  }
  {
    const evQuick = evaluatePerf({ ...M145, run_hello_ms: 999, startup_overhead_ms: 99 }, { ...L145, run_hello_ms: 1, startup_overhead_ms: 1 }, { quick: true });
    const evNull = evaluatePerf({ ...M145, peak_rss_mb: null }, L145);
    check('v145.10:evaluatePerf quick 只核对核心三项(忽略 extras 超限);缺指标(null)记 skipped 不越界;limit=0 时 ratio=null',
      evQuick.ok === true && JSON.stringify(evQuick.checked) === JSON.stringify(PERF_GATE_CORE) && evQuick.breaches.length === 0
        && evNull.ok === true && evNull.skipped.length === 1 && evNull.skipped[0].metric === 'peak_rss_mb' && !evNull.checked.includes('peak_rss_mb')
        && evaluatePerf({ ...M145, startup_ms: 2 }, { startup_ms: 0 }).breaches[0].ratio === null,
      JSON.stringify({ evQuick, evNull }));
  }
  {
    const cl = computeLimits({ startup_ms: 130, check_50k_ms: 500, peak_rss_mb: 250, run_hello_ms: 200, startup_overhead_ms: 0, node_boot_ms: 100 });
    check('v145.11:computeLimits 余量:startup/check/run/overhead ×1.5 ceil、peak_rss ×1.3 ceil、下限 1、缺指标省略',
      cl.startup_ms === 195 && cl.check_50k_ms === 750 && cl.peak_rss_mb === 325 && cl.run_hello_ms === 300
        && cl.startup_overhead_ms === 1 && cl.node_boot_ms === 150 && !('missing' in cl),
      JSON.stringify(cl));
  }

  // ---- 模块:基线读写 / date / format ----
  {
    const bp = T145('nested/baseline.json');
    const rep = { date: '2026-02-03', node: 'v0.0.0-test', ming: '9.9.9', quick: false, metrics: M145, limits: computeLimits(M145), gate: null };
    const saved = saveBaseline(bp, rep);
    const raw = JSON.parse(fs.readFileSync(bp, 'utf8'));
    const loaded = loadBaseline(bp);
    check('v145.12:saveBaseline/loadBaseline 往返:schema/date/node/ming/quick/metrics/budgets/limits 字段齐全且 limits=budgets=computeLimits',
      saved.schema === PERF_BASELINE_SCHEMA && raw.schema === PERF_BASELINE_SCHEMA && raw.date === '2026-02-03' && raw.node === 'v0.0.0-test'
        && raw.ming === '9.9.9' && raw.quick === false && JSON.stringify(raw.budgets) === JSON.stringify(raw.limits)
        && raw.limits.startup_ms === 195 && raw.limits.peak_rss_mb === 325
        && loaded && loaded.limits.startup_ms === 195 && loaded.limits.peak_rss_mb === 325 && loaded.metrics.check_50k_ms === 500
        && raw.metrics.startup_overhead_ms === 30,
      JSON.stringify(raw).slice(0, 300));
  }
  fs.writeFileSync(T145('bad.json'), '{not json', 'utf8');
  fs.writeFileSync(T145('nodelims.json'), JSON.stringify({ date: 'x', limits: { foo: 1 } }), 'utf8');
  check('v145.13:loadBaseline 缺失/坏 JSON/无合法 limits → null(不崩)',
    loadBaseline(T145('missing.json')) === null && loadBaseline(T145('bad.json')) === null && loadBaseline(T145('nodelims.json')) === null);
  check('v145.14:median 中位(奇/偶/null 过滤) + perfDate 尊重 MING_PERF_DATE、缺省 YYYY-MM-DD',
    median([3, 1, 2]) === 2 && median([4, 1, 3, 2]) === 2.5 && median([1, null, 3, undefined]) === 2
      && perfDate({ MING_PERF_DATE: '2026-12-18' }) === '2026-12-18' && /^\d{4}-\d{2}-\d{2}$/.test(perfDate({})));
  {
    const txtOk = formatPerfText({ date: '2026-12-18', node: process.version, ming: '1.26.0', quick: true, metrics: M145, limits: L145, gate: { ok: true, breaches: [], checked: PERF_GATE_CORE, skipped: [] } });
    const txtBad = formatPerfText({ date: '2026-12-18', node: process.version, ming: '1.26.0', quick: false, metrics: { ...M145, peak_rss_mb: null }, limits: L145,
      gate: { ok: false, breaches: [{ metric: 'startup_ms', value: 250, limit: 200, ratio: 1.25 }], checked: ['startup_ms'], skipped: [{ metric: 'peak_rss_mb', limit: 300 }] } });
    const txtNull = formatPerfText({ date: '2026-12-18', node: process.version, ming: '1.26.0', quick: true, metrics: M145, limits: {}, gate: null });
    check('v145.15:formatPerfText 人读:6 指标标签 + gate 未启用/✓ 通过/✗ 失败明细 + skipped 提示 + N/A',
      PERF_KEYS.every(k => txtOk.includes(k)) && txtOk.includes('gate: ✓ 通过') && txtOk.includes('startup_ms')
        && txtBad.includes('gate: ✗ 失败(1 项超阈值)') && txtBad.includes('✗ startup_ms: 250 > 200 (ratio 1.25)')
        && txtBad.includes('跳过 1 项') && txtBad.includes('N/A') && txtNull.includes('gate: 未启用'),
      JSON.stringify({ txtOk, txtBad }));
  }

  // ---- CLI:ming perf ----
  const beforePerfDirs = new Set(fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('ming-perf-')));
  const tA = Date.now();
  const rA = runMing(['perf', '--quick', '--json']);
  const elapsedA = Date.now() - tA;
  let jA = null; try { jA = JSON.parse(rA.stdout); } catch { /* 断言报错 */ }
  const newPerfDirs = fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('ming-perf-') && !beforePerfDirs.has(n));
  const keyShapeA = jA && JSON.stringify(Object.keys(jA)) === JSON.stringify(['date', 'node', 'ming', 'quick', 'metrics', 'limits', 'gate']);
  const metricsA = jA && jA.metrics && JSON.stringify(Object.keys(jA.metrics)) === JSON.stringify(PERF_KEYS);
  check('v145.16:CLI perf --quick --json:exit 0、键集固定、6 指标为正数(startup_overhead_ms 为 max(0,…) 可 0)、gate=null、limits={}、date/node/ming/quick 正确、无 ming-perf-* 残留、耗时合理',
    rA.code === 0 && !rA.timedOut && keyShapeA && metricsA
      && PERF_KEYS.every(k => typeof jA.metrics[k] === 'number' && (k === 'startup_overhead_ms' ? jA.metrics[k] >= 0 : jA.metrics[k] > 0))
      && jA.gate === null && JSON.stringify(jA.limits) === '{}' && jA.quick === true
      && /^\d{4}-\d{2}-\d{2}$/.test(jA.date) && jA.node === process.version && jA.ming === v145Version
      && newPerfDirs.length === 0 && elapsedA < 60000,
    JSON.stringify({ code: rA.code, elapsedA, jA, stderr: rA.stderr.slice(0, 300), newPerfDirs }));

  const rB = runMing(['perf', '--quick', '--gate', '--json', '--limit-startup-ms', '999999', '--limit-check-ms', '999999', '--limit-rss-mb', '999999']);
  let jB = null; try { jB = JSON.parse(rB.stdout); } catch { /* 断言报错 */ }
  check('v145.17:CLI perf --quick --gate --json + 宽松 --limit-* 覆盖:exit 0、gate.ok=true、breaches=[]、quick 只核对核心三项、limits 为覆盖值',
    rB.code === 0 && jB && jB.gate && jB.gate.ok === true && jB.gate.breaches.length === 0
      && JSON.stringify(jB.gate.checked) === JSON.stringify(PERF_GATE_CORE)
      && jB.limits.startup_ms === 999999 && jB.limits.check_50k_ms === 999999 && jB.limits.peak_rss_mb === 999999
      && rB.stderr.trim() === '',
    JSON.stringify({ code: rB.code, jB: jB && jB.gate, stderr: rB.stderr.slice(0, 300) }));

  const rC = runMing(['perf', '--quick', '--gate', '--json', '--limit-startup-ms', '0.001', '--limit-check-ms', '999999', '--limit-rss-mb', '999999']);
  let jC = null; try { jC = JSON.parse(rC.stdout); } catch { /* 断言报错 */ }
  const bC = jC && jC.gate && jC.gate.breaches && jC.gate.breaches.find(b => b.metric === 'startup_ms');
  check('v145.18:CLI breach:exit 1、stdout 仍为合法 JSON(gate.ok=false + breaches[{metric,value,limit,ratio}])、stderr 含具名 FAIL startup_ms 行',
    rC.code === 1 && jC && jC.gate && jC.gate.ok === false && bC && bC.metric === 'startup_ms' && bC.limit === 0.001
      && typeof bC.value === 'number' && bC.value > 0.001 && typeof bC.ratio === 'number'
      && /^FAIL startup_ms: [\d.]+ > 0\.001 \(ratio [\d.]+\)$/m.test(rC.stderr),
    JSON.stringify({ code: rC.code, jC: jC && jC.gate, stderr: rC.stderr.slice(0, 300) }));

  const tmpBase145 = T145('cli-baseline.json');
  const rW = runMing(['perf', '--quick', '--write-baseline', tmpBase145]);
  let jW = null; try { jW = JSON.parse(fs.readFileSync(tmpBase145, 'utf8')); } catch { /* 断言报错 */ }
  check('v145.19:CLI perf --quick --write-baseline <tmp>:exit 0、stdout 打印路径、临时文件可解析(含 limits/budgets/metrics)、阈值=实测×余量、quick:true、仓库默认基线未被改动',
    rW.code === 0 && rW.stdout.includes(`基线已写入 ${tmpBase145}`) && jW && jW.schema === PERF_BASELINE_SCHEMA
      && jW.quick === true && jW.node === process.version && jW.ming === v145Version
      && JSON.stringify(Object.keys(jW.metrics)) === JSON.stringify(PERF_KEYS)
      && jW.limits && Object.keys(jW.limits).length >= 5 && JSON.stringify(jW.budgets) === JSON.stringify(jW.limits)
      && jW.limits.startup_ms === Math.max(1, Math.ceil(jW.metrics.startup_ms * 1.5))
      && jW.limits.check_50k_ms === Math.max(1, Math.ceil(jW.metrics.check_50k_ms * 1.5))
      && jW.limits.peak_rss_mb === Math.max(1, Math.ceil(jW.metrics.peak_rss_mb * 1.3))
      && fs.readFileSync(repoBaselinePath, 'utf8') === repoBaselineBefore,
    JSON.stringify({ code: rW.code, stdout: rW.stdout.slice(-200), jW, stderr: rW.stderr.slice(0, 200) }));

  // 错误路径(均在测量前拒绝,毫秒级)
  const rE1 = runMing(['perf', '--bogus', '--json']);
  let jE1 = null; try { jE1 = JSON.parse(rE1.stdout); } catch { /* 断言报错 */ }
  const rE2 = runMing(['perf', 'foo', '--json']);
  let jE2 = null; try { jE2 = JSON.parse(rE2.stdout); } catch { /* 断言报错 */ }
  const rE3 = runMing(['perf', '--quick', '--count', '0', '--json']);
  let jE3 = null; try { jE3 = JSON.parse(rE3.stdout); } catch { /* 断言报错 */ }
  const rE4 = runMing(['perf', '--limit-startup-ms', 'abc', '--quick']);
  const rE5 = runMing(['perf', '--bogus']);
  check('v145.20:CLI 旗标/参数纪律:未知旗标(--bogus)+ 位置参数 + --count 0 均 exit 1 JSON {ok:false,error} 具名;小数阈值非法值由 parseArgs 拒绝(--limit-startup-ms 需要非负数字);文本模式未知旗标走 stderr',
    rE1.code === 1 && jE1 && jE1.ok === false && jE1.error.includes('perf 不识别旗标:--bogus')
      && rE2.code === 1 && jE2 && jE2.ok === false && jE2.error.includes('perf 不接受位置参数')
      && rE3.code === 1 && jE3 && jE3.ok === false && jE3.error.includes('--count 需要 1..50')
      && rE4.code === 1 && rE4.stderr.includes('--limit-startup-ms 需要非负数字,得到 "abc"')
      && rE5.code === 1 && rE5.stderr.includes('perf 不识别旗标:--bogus') && rE5.stdout === '',
    JSON.stringify({ rE1: [rE1.code, jE1], rE2: [rE2.code, jE2], rE3: [rE3.code, jE3], rE4: [rE4.code, rE4.stderr.slice(0, 120)], rE5: rE5.code }));
  const rH1 = runMing(['perf', '--host', 'x.mjs', '--json']);
  let jH1 = null; try { jH1 = JSON.parse(rH1.stdout); } catch { /* 断言报错 */ }
  const rHelp = runMing(['--help']);
  check('v145.21:perf 不误判为未知命令;--help 含 perf 行与 --gate/--quick 说明;--host 经 HOST_IRRELEVANT_CMDS 具名拒绝 exit 1',
    rH1.code === 1 && jH1 && jH1.ok === false && jH1.error.includes('--host 只用于 ming run') && jH1.error.includes('perf')
      && rHelp.code === 0 && rHelp.stdout.includes('ming perf') && rHelp.stdout.includes('--gate') && rHelp.stdout.includes('--write-baseline')
      && !rHelp.stdout.includes('未知命令') && rA.stdout && !rA.stdout.includes('未知命令'),
    JSON.stringify({ host: [rH1.code, jH1], helpHasPerf: rHelp.stdout.includes('ming perf') }));

  // ---- MING_PERF_RSS 退出钩子 ----
  const rRss1 = runMing(['version'], { env: { MING_PERF_RSS: '1' } });
  const rRss2 = runMing(['version']);
  const mRss1 = rRss1.stderr.match(/^MING_PERF_RSS_KB=(\d+)$/m);
  check('v145.22:MING_PERF_RSS=1 退出钩子:stdout 逐字不变(仅版本行)、stderr 恰一行 MING_PERF_RSS_KB=<正整数>;未设 env 时完全无该行',
    rRss1.code === 0 && rRss1.stdout === `Ming v${v145Version}\n` && mRss1 && Number(mRss1[1]) > 0
      && rRss1.stderr.trim().split(/\r?\n/).length === 1 && !rRss2.stderr.includes('MING_PERF_RSS_KB'),
    JSON.stringify({ out: rRss1.stdout, err: rRss1.stderr, err2: rRss2.stderr }));
  const rRss3 = runMing(['check', 'examples/hello.ming', '--json'], { env: { MING_PERF_RSS: '1' } });
  let jRss3 = null; try { jRss3 = JSON.parse(rRss3.stdout); } catch { /* 断言报错 */ }
  check('v145.23:MING_PERF_RSS=1 下 check --json:stdout 仍为纯合法 JSON(钩子只写 stderr,不污染协议)、stderr 含 RSS 标记',
    rRss3.code === 0 && jRss3 && jRss3.ok === true && Array.isArray(jRss3.diagnostics) && /^MING_PERF_RSS_KB=\d+$/m.test(rRss3.stderr),
    JSON.stringify({ code: rRss3.code, stdoutHead: rRss3.stdout.slice(0, 80), stderr: rRss3.stderr }));

  // ---- 仓库基线 + 行为不变回归(checker 热路径优化:树/VM 输出一致 + 契约/循环语料)----
  const repoBase = loadBaseline(repoBaselinePath);
  check('v145.24:仓库 tests/perf.baseline.json 可解析:含 startup_ms/check_50k_ms/peak_rss_mb 正阈值与 date/node/ming 元数据',
    repoBase && repoBase.limits.startup_ms > 0 && repoBase.limits.check_50k_ms > 0 && repoBase.limits.peak_rss_mb > 0
      && typeof repoBase.date === 'string' && typeof repoBase.node === 'string' && repoBase.ming === v145Version,
    JSON.stringify(repoBase && { date: repoBase.date, node: repoBase.node, ming: repoBase.ming, limits: repoBase.limits }));
  const fReg145 = mingFile('reg145.ming', [
    'fn addk(x: i64, k: i64) -> i64',
    '    requires x >= 0 && k >= 0',
    '    ensures result == x + k',
    '{',
    '    x + k',
    '}',
    'fn main() with io {',
    '    let mut acc = 0;',
    '    let mut i = 0;',
    '    while i < 5 {',
    '        if i == 2 { acc = acc + addk(i, 10); } else { acc = acc + addk(i, 1); }',
    '        i = i + 1;',
    '    }',
    '    let xs: Vec[i64] = [1, 2, 3];',
    '    let mut sum = 0;',
    '    for j in 0..xs.len() {',
    '        sum = sum + xs[j];',
    '    }',
    '    print(str(acc) + ":" + str(sum));',
    '}',
    '',
  ].join('\n'));
  const regVm145 = runMing(['run', fReg145]);
  const regTree145 = runMing(['run', fReg145, '--tree']);
  const regChk145 = runMing(['check', fReg145, '--json']);
  let jChk145 = null; try { jChk145 = JSON.parse(regChk145.stdout); } catch { /* 断言报错 */ }
  // acc: addk(i,1)=i+1(i=0,1,3,4 → 1+2+4+5) + addk(2,10)=12 = 24;sum=1+2+3=6
  check('v145.25:checker 热路径优化行为回归:含 requires/ensures/while/if/for+索引的语料 check 零诊断,run 输出 "24:6",tree 与 VM 逐字一致',
    regVm145.code === 0 && regTree145.code === 0 && regVm145.stdout === '24:6\n' && regTree145.stdout === regVm145.stdout
      && regChk145.code === 0 && jChk145 && jChk145.ok === true && jChk145.diagnostics.length === 0,
    JSON.stringify({ vm: [regVm145.code, regVm145.stdout, regVm145.stderr.slice(0, 200)], tree: [regTree145.code, regTree145.stdout], chk: jChk145 }));

  try { fs.rmSync(D145, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

