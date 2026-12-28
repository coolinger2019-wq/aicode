secBegin('145');
{
  const perf = await import('../src/perf.js');
  const {
    PERF_KEYS, PERF_ASSIGN_LINES, PERF_BASELINE_SCHEMA, PERF_GATE_CORE, PERF_GATE_EXTRA,
    makePerfFixture, writePerfFixture, measurePerf, evaluatePerf, computeLimits,
    saveBaseline, loadBaseline, perfDate, formatPerfText, median,
  } = perf;
  const D145 = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-sec145-'));
  const T145 = (name) => path.join(D145, name);
  const repoBaselinePath = path.join(ROOT, 'tests', 'perf.baseline.json');
  const repoBaselineBefore = fs.readFileSync(repoBaselinePath, 'utf8');
  const v145Version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const MARGIN145 = {
    startup_ms: 1.5, check_50k_ms: 1.5, peak_rss_mb: 1.3, run_hello_ms: 1.5, startup_overhead_ms: 1.5,
    run_hello_rss_mb: 1.3, check_cache_hit_ms: 1.5, check_cache_hit_rss_mb: 1.3, mcp_warm_ms: 1.5,
    web_fib_kb: 1.3, web_math_kb: 1.3, aot_total_kb: 1.3, aot_bytecode_kb: 1.3, native_c_kb: 1.3, native_exe_kb: 1.3,
  };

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
  // fake runner 按 P4-0 契约模拟:
  //   run hello 写 MING_PERF_RSS_KB;缓存 cold 写 miss + 临时 .ming-cache/check 文件,hit 写 hit+RSS;
  //   MCP driver 打印 {ok:true,calls_ms};web/aot/native 构建写已知字节产物(便于精确 KB 断言)。
  const mkRunner145 = (o = {}) => {
    const calls = [];
    const sleep = (ms) => { if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
    const writeSized = (dir, name, bytes) => {
      const p = path.join(dir, name);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, Buffer.alloc(bytes, 0x61));
    };
    const runner = (cmd, args, opt) => {
      calls.push({ cmd, args, opt });
      if (args[0] === '-e') { sleep(o.bootMs ?? 1); return { status: 0, stdout: '0', stderr: '' }; }
      if (args[1] === 'version') { sleep(o.versionMs ?? 2); return { status: 0, stdout: 'Ming vX\n', stderr: '' }; }
      if (args[1] === 'run') {
        sleep(o.runMs ?? 3);
        return { status: 0, stdout: 'hi\n', stderr: o.noRss ? '' : `MING_PERF_RSS_KB=${o.runRssKb ?? 20480}\n` };
      }
      if (args[0] && path.basename(args[0]) === 'perf-mcp-driver.mjs') {
        if (o.mcpThrow) throw new Error('mcp spawn boom');
        if (o.mcpTimeout) {
          if (o.mcpTimeoutChildPid) {
            const pfIdx = args.indexOf('--pid-file');
            if (pfIdx >= 0) fs.writeFileSync(args[pfIdx + 1], String(o.mcpTimeoutChildPid), 'utf8');
          }
          return { status: null, stdout: '', stderr: '', signal: 'SIGKILL', pid: o.mcpTimeoutPid ?? 424242, error: { code: 'ETIMEDOUT', message: 'spawnSync node ETIMEDOUT' } };
        }
        if (o.mcpFailStatus) return { status: 1, stdout: '', stderr: 'mcp driver boom' };
        if (o.mcpBadJson) return { status: 0, stdout: 'not-json\n', stderr: '' };
        const runsIdx = args.indexOf('--runs');
        const n = runsIdx >= 0 ? Number(args[runsIdx + 1]) : 3;
        if (o.mcpBadShape) return { status: 0, stdout: JSON.stringify({ ok: true, calls_ms: [] }) + '\nnoise\n', stderr: '' };
        const arr = o.mcpCalls ? o.mcpCalls.slice() : Array.from({ length: n }, (_, i) => (i + 1) * 10);
        sleep(o.mcpDriverMs ?? 2);
        return { status: 0, stdout: JSON.stringify({ ok: true, calls_ms: arr }) + '\n', stderr: '' };
      }
      if (args[1] === 'build') {
        if (args.includes('--target') && args.includes('web')) {
          const outDir = args[args.indexOf('--out') + 1];
          const ex = args.some((a) => a.endsWith('web_fib.ming')) ? 'fib' : 'math';
          if (o.webFail && ex === 'fib') return { status: 1, stdout: '', stderr: 'web build boom' };
          if (o.webFailMath && ex === 'math') return { status: 1, stdout: '', stderr: 'web math boom' };
          const sizes = ex === 'fib'
            ? { 'index.html': 2048, 'ming-web.js': 1024, 'program.json': 1024, 'app.wasm': 512 }
            : { 'index.html': 3072, 'ming-web.js': 1536, 'program.json': 1024, 'app.wasm': 512 };
          if (o.webMissing && ex === 'fib') delete sizes['app.wasm'];
          for (const [name, bytes] of Object.entries(sizes)) writeSized(outDir, name, bytes);
          return { status: 0, stdout: '{"ok":true}\n', stderr: '' };
        }
        if (args.includes('--target') && args.includes('native')) {
          const outDir = args[args.indexOf('--out') + 1];
          if (o.nativeThrow) throw new Error('native runner boom');
          if (o.nativeFail) return { status: 1, stdout: '{"ok":false,"error":"no cc"}\n', stderr: '' };
          writeSized(outDir, 'hello.c', o.nativeCBytes ?? 4096);
          if (!o.nativePartial) writeSized(outDir, process.platform === 'win32' ? 'hello.exe' : 'hello', o.nativeExeBytes ?? 8192);
          return { status: 0, stdout: '{"ok":true}\n', stderr: '' };
        }
        if (!fs.existsSync(path.join(opt.cwd, 'ming.toml')) || !fs.existsSync(path.join(opt.cwd, 'main.ming'))) {
          return { status: 1, stdout: '', stderr: 'aot project files missing' };
        }
        if (o.aotFail) return { status: 1, stdout: '', stderr: 'aot build boom' };
        if (o.aotNoDist) return { status: 0, stdout: '{"ok":true}\n', stderr: '' };
        const dist = path.join(opt.cwd, 'dist');
        writeSized(dist, '.ming-dist.json', 48);
        writeSized(dist, 'ming-app.mjs', 512);
        writeSized(dist, 'runtime/a.js', 2000);
        if (!o.aotMissingBytecode) writeSized(dist, 'app.bytecode.json', 1024);
        return { status: 0, stdout: '{"ok":true}\n', stderr: '' };
      }
      if (args[1] === 'check') {
        const env = opt.env || {};
        if (env.MING_CHECK_CACHE === '1') {
          if (!env.MING_PERF_RSS) {
            if (o.cacheFailCold) return { status: 1, stdout: '', stderr: 'cold boom' };
            writeSized(opt.cwd, '.ming-cache/check/fake-p4-0.json', 64);
            return { status: 0, stdout: '{"ok":true}\n', stderr: o.cacheNoMiss ? 'no marker\n' : '[check-cache] miss\n' };
          }
          sleep(o.cacheHitMs ?? 5);
          if (o.cacheFailHit) return { status: 1, stdout: '', stderr: 'hit boom' };
          return {
            status: 0, stdout: '{"ok":true}\n',
            stderr: (o.cacheNoHit ? 'no marker\n' : '[check-cache] hit\n') + (o.noRss ? '' : `MING_PERF_RSS_KB=${o.cacheRssKb ?? 51200}\n`),
          };
        }
        if (o.failCheck) return { status: 1, stdout: '', stderr: '模拟失败' };
        sleep(o.checkMs ?? 4);
        return { status: 0, stdout: '', stderr: o.noRss ? 'clear' : `warn-line\n${o.rssStderr ?? 'MING_PERF_RSS_KB=102400\n'}` };
      }
      return { status: 0, stdout: '', stderr: '' };
    };
    return { calls, runner };
  };
  const kind145 = (c) => {
    if (c.args[0] === '-e') return 'boot';
    if (c.args[1] === 'version') return 'version';
    if (c.args[1] === 'run') return 'run';
    if (c.args[1] === 'check') {
      const env = c.opt.env || {};
      if (env.MING_CHECK_CACHE === '1') return env.MING_PERF_RSS === '1' ? 'cache-hit' : 'cache-cold';
      return 'check';
    }
    if (c.args[1] === 'build') {
      if (c.args.includes('--target') && c.args.includes('web')) return c.args.some((a) => a.endsWith('web_fib.ming')) ? 'web-fib' : 'web-math';
      if (c.args.includes('--target') && c.args.includes('native')) return 'native';
      return 'aot';
    }
    if (c.args[0] && path.basename(c.args[0]) === 'perf-mcp-driver.mjs') return 'mcp';
    return 'other';
  };
  const countKinds145 = (calls) => {
    const out = {};
    for (const c of calls) { const k = kind145(c); out[k] = (out[k] || 0) + 1; }
    return out;
  };
  {
    const { calls, runner } = mkRunner145();
    const m = measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, runner });
    const kinds = calls.map(kind145);
    const counts = countKinds145(calls);
    const checkCall = calls.find((c) => kind145(c) === 'check');
    const checkDir = checkCall ? path.dirname(checkCall.args[2]) : '';
    const cacheCalls = calls.filter((c) => kind145(c) === 'cache-cold' || kind145(c) === 'cache-hit');
    const aotCall = calls.find((c) => kind145(c) === 'aot');
    const aotCwd = aotCall ? aotCall.opt.cwd : '';
    const mcpCall = calls.find((c) => kind145(c) === 'mcp');
    check('v145.4:measurePerf(full 默认 3 次) = 21 次调用(旧 4 类×3 + 缓存 cold1/hit3 + MCP1 + 构建 4×1)、16 指标顺序/数值、RSS 100/20/50MB、web/AOT/native 精确 KB、env 分步、cwd 透传、缓存/临时目录已清理',
      calls.length === 21 && counts.boot === 3 && counts.version === 3 && counts.run === 3 && counts.check === 3
        && counts['cache-cold'] === 1 && counts['cache-hit'] === 3 && counts.mcp === 1
        && counts['web-fib'] === 1 && counts['web-math'] === 1 && counts.aot === 1 && counts.native === 1
        && Object.keys(counts).length === 11
        && JSON.stringify(Object.keys(m)) === JSON.stringify(PERF_KEYS)
        && m.node_boot_ms > 0 && m.startup_ms > 0 && m.startup_overhead_ms >= 0 && m.check_50k_ms > 0 && m.run_hello_ms > 0
        && m.peak_rss_mb === 100 && m.run_hello_rss_mb === 20 && m.check_cache_hit_ms > 0 && m.check_cache_hit_rss_mb === 50
        && m.mcp_warm_ms === 20 && m.web_fib_kb === 4.5 && m.web_math_kb === 6 && m.aot_total_kb === 3.5
        && m.aot_bytecode_kb === 1 && m.native_c_kb === 4 && m.native_exe_kb === 8
        && calls.every((c) => c.cmd === process.execPath && c.opt.env && typeof c.opt.env === 'object')
        && calls.filter((c) => !['cache-cold', 'cache-hit', 'aot'].includes(kind145(c))).every((c) => c.opt.cwd === D145)
        && cacheCalls.length === 4 && cacheCalls.every((c) => c.opt.cwd === checkDir && c.args[0] === '/x/bin/ming.js'
          && path.basename(c.args[2]) === 'perf50k.ming' && c.args[c.args.length - 1] === '--json')
        && path.dirname(aotCwd) === checkDir
        && mcpCall && path.basename(mcpCall.args[0]) === 'perf-mcp-driver.mjs'
        && mcpCall.args[0] === path.join(ROOT, 'scripts', 'perf-mcp-driver.mjs')
        && mcpCall.args.includes('--runs') && mcpCall.args[mcpCall.args.indexOf('--runs') + 1] === '3' && mcpCall.opt.cwd === D145
        && mcpCall.opt.timeout === 130000 && mcpCall.opt.killSignal === 'SIGKILL'
        && mcpCall.opt.detached === (process.platform !== 'win32')
        && calls.filter((c) => kind145(c) === 'check').every((c) => c.opt.env.MING_PERF_RSS === '1' && c.opt.env.MING_CHECK_CACHE === '0')
        && calls.filter((c) => kind145(c) === 'run').every((c) => c.opt.env.MING_PERF_RSS === '1')
        && cacheCalls.filter((c) => kind145(c) === 'cache-cold').every((c) => c.opt.env.MING_CHECK_CACHE === '1' && c.opt.env.MING_CHECK_CACHE_LOG === '1' && !c.opt.env.MING_PERF_RSS)
        && cacheCalls.filter((c) => kind145(c) === 'cache-hit').every((c) => c.opt.env.MING_PERF_RSS === '1' && c.opt.env.MING_CHECK_CACHE === '1')
        && checkCall.args[0] === '/x/bin/ming.js' && checkCall.args[1] === 'check' && path.basename(checkCall.args[2]) === 'perf50k.ming'
        && checkDir && !fs.existsSync(checkDir),
      JSON.stringify({ m, kinds, counts }));
  }
  {
    const { calls, runner } = mkRunner145({ bootMs: 5, versionMs: 0, noRss: true });
    const before = new Set(fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('ming-perf-')));
    const m = measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, quick: true, runner });
    const after = fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('ming-perf-') && !before.has(n));
    const counts = countKinds145(calls);
    check('v145.5:measurePerf(quick)= 11 次调用(每类 1 次 + 缓存 cold/hit + MCP1 + 构建 4×1)、startup_overhead_ms 下限 0、RSS 缺失→null、无临时目录残留',
      calls.length === 11 && counts.boot === 1 && counts.version === 1 && counts.run === 1 && counts.check === 1
        && counts['cache-cold'] === 1 && counts['cache-hit'] === 1 && counts.mcp === 1
        && counts['web-fib'] === 1 && counts['web-math'] === 1 && counts.aot === 1 && counts.native === 1
        && m.peak_rss_mb === null && m.run_hello_rss_mb === null && m.check_cache_hit_rss_mb === null
        && m.mcp_warm_ms === 10 && m.native_c_kb === 4 && m.native_exe_kb === 8
        && m.startup_overhead_ms >= 0 && after.length === 0,
      JSON.stringify({ calls: calls.length, counts, m, after }));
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
    const { calls, runner } = mkRunner145({ bootMs: 0, versionMs: 0, runMs: 0, checkMs: 0 });
    const m = measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, count: 2, runner });
    const counts = countKinds145(calls);
    check('v145.7:measurePerf(count:2) 每类 2 次 + 构建类各 1 次(尺寸不受 runs 影响) + 指标非负',
      calls.length === 16 && counts.boot === 2 && counts.version === 2 && counts.run === 2 && counts.check === 2
        && counts['cache-cold'] === 1 && counts['cache-hit'] === 2 && counts.mcp === 1
        && counts['web-fib'] === 1 && counts['web-math'] === 1 && counts.aot === 1 && counts.native === 1
        && PERF_KEYS.every(k => typeof m[k] === 'number' && m[k] >= 0), JSON.stringify({ counts, m }));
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
    check('v145.15:formatPerfText 人读:16 指标标签 + gate 未启用/✓ 通过/✗ 失败明细 + skipped 提示 + N/A',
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
  const nullable145 = new Set(['run_hello_rss_mb', 'check_cache_hit_rss_mb', 'native_c_kb', 'native_exe_kb']);
  check('v145.16:CLI perf --quick --json:exit 0、顶层 7 键与 16 指标键集固定、非 null 指标为正数(startup_overhead_ms 可 0/可空指标 null 或 >0)、gate=null、limits={}、date/node/ming/quick 正确、无 ming-perf-* 残留、耗时合理',
    rA.code === 0 && !rA.timedOut && keyShapeA && metricsA
      && PERF_KEYS.every(k => {
        const v = jA.metrics[k];
        if (nullable145.has(k)) return v === null || (typeof v === 'number' && v > 0);
        if (k === 'startup_overhead_ms') return typeof v === 'number' && v >= 0;
        return typeof v === 'number' && v > 0;
      })
      && jA.gate === null && JSON.stringify(jA.limits) === '{}' && jA.quick === true
      && /^\d{4}-\d{2}-\d{2}$/.test(jA.date) && jA.node === process.version && jA.ming === v145Version
      && newPerfDirs.length === 0 && elapsedA < 90000,
    JSON.stringify({ code: rA.code, elapsedA, jA, stderr: rA.stderr.slice(0, 300), newPerfDirs }));

  const rB = runMing(['perf', '--quick', '--gate', '--json', '--limit-startup-ms', '999999', '--limit-check-ms', '999999', '--limit-rss-mb', '999999']);
  let jB = null; try { jB = JSON.parse(rB.stdout); } catch { /* 断言报错 */ }
  check('v145.17:CLI perf --quick --gate --json + 宽松 --limit-* 覆盖:exit 0、gate.ok=true、breaches=[]、quick 只核对核心三项、limits 为覆盖值',
    rB.code === 0 && jB && jB.gate && jB.gate.ok === true && jB.gate.breaches.length === 0
      && JSON.stringify(jB.gate.checked) === JSON.stringify(PERF_GATE_CORE)
      && jB.limits.startup_ms === 999999 && jB.limits.check_50k_ms === 999999 && jB.limits.peak_rss_mb === 999999
      && Object.keys(jB.limits).every((k) => PERF_KEYS.includes(k))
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
  const rQGuard = runMing(['perf', '--quick', '--write-baseline', '--json']);
  let jQGuard = null; try { jQGuard = JSON.parse(rQGuard.stdout); } catch { /* 断言报错 */ }
  const rW = runMing(['perf', '--quick', '--write-baseline', tmpBase145]);
  let jW = null; try { jW = JSON.parse(fs.readFileSync(tmpBase145, 'utf8')); } catch { /* 断言报错 */ }
  const limitsFormulaW145 = jW && PERF_KEYS.every((k) => {
    if (!(k in jW.metrics)) return false;
    const v = jW.metrics[k];
    if (v === null) return !(k in jW.limits);
    return typeof v === 'number' && jW.limits[k] === Math.max(1, Math.ceil(v * (MARGIN145[k] ?? 1.5)));
  });
  check('v145.19:CLI perf --quick --write-baseline <tmp>:exit 0、stdout 打印路径、临时文件可解析(16 指标/limits/budgets)、全部数值阈值=实测×余量(旧 1.5/1.3 + 新 10 项)、null 不写 limits、quick:true、仓库默认基线未被改动;--quick --write-baseline(缺省仓库路径)被具名拒绝 exit 1 且仓库基线不变',
    rW.code === 0 && rW.stdout.includes(`基线已写入 ${tmpBase145}`) && jW && jW.schema === PERF_BASELINE_SCHEMA
      && jW.quick === true && jW.node === process.version && jW.ming === v145Version
      && JSON.stringify(Object.keys(jW.metrics)) === JSON.stringify(PERF_KEYS)
      && jW.limits && Object.keys(jW.limits).length >= 5 && JSON.stringify(jW.budgets) === JSON.stringify(jW.limits)
      && limitsFormulaW145
      && jW.limits.startup_ms === Math.max(1, Math.ceil(jW.metrics.startup_ms * 1.5))
      && jW.limits.check_50k_ms === Math.max(1, Math.ceil(jW.metrics.check_50k_ms * 1.5))
      && jW.limits.peak_rss_mb === Math.max(1, Math.ceil(jW.metrics.peak_rss_mb * 1.3))
      && Object.keys(jW.limits).every((k) => PERF_KEYS.includes(k))
      && rQGuard.code === 1 && jQGuard && jQGuard.ok === false && jQGuard.error.includes('perf --quick 不能覆盖仓库默认基线')
      && fs.readFileSync(repoBaselinePath, 'utf8') === repoBaselineBefore,
    JSON.stringify({ code: rW.code, stdout: rW.stdout.slice(-200), jW, stderr: rW.stderr.slice(0, 200), guard: [rQGuard.code, jQGuard] }));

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
  check('v145.24:仓库 tests/perf.baseline.json 可解析:16 指标键集、旧 3 项正阈值、非 null 指标 limits 均为正、date/node/ming 元数据且 quick:false',
    repoBase && JSON.stringify(Object.keys(repoBase.metrics ?? {})) === JSON.stringify(PERF_KEYS)
      && repoBase.limits.startup_ms > 0 && repoBase.limits.check_50k_ms > 0 && repoBase.limits.peak_rss_mb > 0
      && PERF_KEYS.every((k) => (repoBase.metrics[k] === null
        ? !(k in repoBase.limits)
        : (typeof repoBase.metrics[k] === 'number' && typeof repoBase.limits[k] === 'number' && repoBase.limits[k] > 0)))
      && typeof repoBase.date === 'string' && typeof repoBase.node === 'string'
      && repoBase.ming === v145Version && repoBase.quick === false,
    JSON.stringify(repoBase && { date: repoBase.date, node: repoBase.node, ming: repoBase.ming, quick: repoBase.quick, keys: Object.keys(repoBase.metrics ?? {}), limits: repoBase.limits }));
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

  // ---- P4-0 新指标聚焦断言 ----
  // v145.26: env 剥离/分步设置 + cwd 归属 + 缓存假文件随临时目录清理(仓库根无写入)
  {
    const savedEnv = {};
    const ambient = {
      MING_NO_OPT: '1', MING_WASM_STRICT: '1', MING_ALLOC_TRACE: '1', MING_PERF_RSS: 'leak',
      MING_CHECK_CACHE_LOG: '1', MING_STATS: '1', MING_CHECK_CACHE: '1',
      MING_TRACE: '1', MING_WASM_DEBUG: '1', MING_TOOLS_DEBUG: '1', MING_HOST_TRACE: '1', MING_LSP_TRACE: '1',
      MING_CC: 'fake-cc-145', HTTPS_PROXY: 'http://proxy.test:8080',
    };
    for (const [k, v] of Object.entries(ambient)) { savedEnv[k] = process.env[k]; process.env[k] = v; }
    let calls = [], m = null, err = null;
    try {
      const rr = mkRunner145();
      calls = rr.calls;
      m = measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, quick: true, runner: rr.runner });
    } catch (e) { err = e; } finally {
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
    }
    const cacheCalls = calls.filter((c) => kind145(c) === 'cache-cold' || kind145(c) === 'cache-hit');
    const cacheCwd = cacheCalls.length ? cacheCalls[0].opt.cwd : '';
    const aotCall = calls.find((c) => kind145(c) === 'aot');
    const envOf = (kind, pick) => calls.filter((c) => kind145(c) === kind).every((c) => pick(c.opt.env || {}));
    const hasKeyCI = (env, key) => Object.keys(env).some((k) => k.toUpperCase() === key.toUpperCase());
    const noForbidden = calls.every((c) => {
      const env = c.opt.env || {};
      const kind = kind145(c);
      return !hasKeyCI(env, 'MING_NO_OPT') && !hasKeyCI(env, 'MING_WASM_STRICT') && !hasKeyCI(env, 'MING_ALLOC_TRACE')
        && !hasKeyCI(env, 'MING_STATS') && !hasKeyCI(env, 'MING_TRACE') && !hasKeyCI(env, 'MING_WASM_DEBUG')
        && !hasKeyCI(env, 'MING_TOOLS_DEBUG') && !hasKeyCI(env, 'MING_HOST_TRACE') && !hasKeyCI(env, 'MING_LSP_TRACE')
        && (kind === 'cache-cold' || kind === 'cache-hit' ? hasKeyCI(env, 'MING_CHECK_CACHE_LOG') : !hasKeyCI(env, 'MING_CHECK_CACHE_LOG'))
        && (['run', 'check', 'cache-hit'].includes(kind) ? env.MING_PERF_RSS === '1' : !hasKeyCI(env, 'MING_PERF_RSS'))
        && (['check', 'cache-cold', 'cache-hit', 'mcp'].includes(kind) ? hasKeyCI(env, 'MING_CHECK_CACHE') : !hasKeyCI(env, 'MING_CHECK_CACHE'));
    });
    const preserved = calls.every((c) => {
      const env = c.opt.env || {};
      const cc = Object.keys(env).find((k) => k.toUpperCase() === 'MING_CC');
      const px = Object.keys(env).find((k) => k.toUpperCase() === 'HTTPS_PROXY');
      const pk = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH');
      const prevPath = pk && Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
      return cc && env[cc] === 'fake-cc-145' && px && env[px] === 'http://proxy.test:8080'
        && (!pk || (prevPath && env[prevPath] === process.env[pk]));
    });
    check('v145.26:measurePerf 子进程 env 剥离 ambient 12 旗标(含 trace/debug)并按步设置(保留 PATH/MING_CC/proxy);缓存 cwd 在临时目录且失败/成功后无 .ming-cache 残留、仓库根无假缓存文件',
      !err && m && calls.length === 11 && noForbidden && preserved
        && envOf('run', (e) => e.MING_PERF_RSS === '1' && !hasKeyCI(e, 'MING_CHECK_CACHE'))
        && envOf('check', (e) => e.MING_PERF_RSS === '1' && e.MING_CHECK_CACHE === '0' && !hasKeyCI(e, 'MING_CHECK_CACHE_LOG'))
        && envOf('cache-cold', (e) => e.MING_CHECK_CACHE === '1' && e.MING_CHECK_CACHE_LOG === '1' && !hasKeyCI(e, 'MING_PERF_RSS'))
        && envOf('cache-hit', (e) => e.MING_CHECK_CACHE === '1' && e.MING_CHECK_CACHE_LOG === '1' && e.MING_PERF_RSS === '1')
        && envOf('mcp', (e) => e.MING_CHECK_CACHE === '0' && !hasKeyCI(e, 'MING_CHECK_CACHE_LOG') && !hasKeyCI(e, 'MING_PERF_RSS'))
        && envOf('web-fib', (e) => !hasKeyCI(e, 'MING_CHECK_CACHE') && !hasKeyCI(e, 'MING_PERF_RSS'))
        && calls.filter((c) => !['cache-cold', 'cache-hit', 'aot'].includes(kind145(c))).every((c) => c.opt.cwd === D145)
        && cacheCwd && cacheCwd !== D145 && cacheCwd !== ROOT && path.resolve(cacheCwd).startsWith(path.resolve(os.tmpdir()))
        && cacheCalls.every((c) => c.opt.cwd === cacheCwd && !path.isAbsolute(c.args[2]))
        && aotCall && path.dirname(aotCall.opt.cwd) === cacheCwd
        && !fs.existsSync(cacheCwd) && !fs.existsSync(path.join(cacheCwd, '.ming-cache'))
        && !fs.existsSync(path.join(ROOT, '.ming-cache', 'check', 'fake-p4-0.json')),
      JSON.stringify({ err: err && err.message, calls: calls.length, cacheCwd, repoFake: fs.existsSync(path.join(ROOT, '.ming-cache', 'check', 'fake-p4-0.json')) }));
  }
  // v145.27: 缓存 miss/hit 校验失败 throw 且清理临时目录
  {
    const before = new Set(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('ming-perf-')));
    const tryErr = (opts) => {
      let err = null;
      try { measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, quick: true, runner: mkRunner145(opts).runner }); } catch (e) { err = e; }
      return err;
    };
    const eNoMiss = tryErr({ cacheNoMiss: true });
    const eNoHit = tryErr({ cacheNoHit: true });
    const eFailCold = tryErr({ cacheFailCold: true });
    const eFailHit = tryErr({ cacheFailHit: true });
    const after = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('ming-perf-') && !before.has(n));
    check('v145.27:缓存 cold 缺 miss/hit 缺 hit/子进程非 0 → throw 具名错误且清理临时目录',
      eNoMiss instanceof Error && /check cache cold miss 失败:缺少 \[check-cache\] miss 标记/.test(eNoMiss.message)
        && eNoHit instanceof Error && /check cache hit 失败:缺少 \[check-cache\] hit 标记/.test(eNoHit.message)
        && eFailCold instanceof Error && /check cache cold miss 失败\(exit 1\)/.test(eFailCold.message) && eFailCold.message.includes('cold boom')
        && eFailHit instanceof Error && /check cache hit 失败\(exit 1\)/.test(eFailHit.message) && eFailHit.message.includes('hit boom')
        && after.length === 0,
      JSON.stringify({ eNoMiss: eNoMiss && eNoMiss.message, eNoHit: eNoHit && eNoHit.message, eFailCold: eFailCold && eFailCold.message, eFailHit: eFailHit && eFailHit.message, after }));
  }
  // v145.28: MCP driver JSON 单行/median/错误路径 + 外层超时兜底 + driver CLI 参数/超时清理
  {
    const driverScript = path.join(ROOT, 'scripts', 'perf-mcp-driver.mjs');
    const rr = mkRunner145({ mcpCalls: [40, 10, 30] });
    const m = measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, runner: rr.runner });
    const mcpCalls = rr.calls.filter((c) => kind145(c) === 'mcp');
    const tryErr = (opts) => {
      let err = null;
      try { measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, quick: true, runner: mkRunner145(opts).runner }); } catch (e) { err = e; }
      return err;
    };
    const before = new Set(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('ming-perf-')));
    const eJson = tryErr({ mcpBadJson: true });
    const eShape = tryErr({ mcpBadShape: true });
    const eStatus = tryErr({ mcpFailStatus: true });
    const eThrow = tryErr({ mcpThrow: true });
    const killedPids = [];
    let eTimeout = null;
    try {
      measurePerf({
        mingPath: '/x/bin/ming.js', cwd: D145, quick: true,
        runner: mkRunner145({ mcpTimeout: true, mcpTimeoutPid: 424242, mcpTimeoutChildPid: 434343 }).runner,
        treeKiller: (pid) => killedPids.push(pid),
      });
    } catch (e) { eTimeout = e; }
    const after = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('ming-perf-') && !before.has(n));
    const runDriver = (args) => spawnSync(process.execPath, [driverScript, ...args], { cwd: ROOT, encoding: 'utf8', timeout: 15000, windowsHide: true });
    const dHelp = runDriver(['--help']);
    const dBadRuns = runDriver(['--runs', '0']);
    const dBadFlag = runDriver(['--bogus']);
    const dMissing = runDriver(['--timeout']);
    const dMissingPid = runDriver(['--pid-file']);
    const dTimeout = runDriver(['--runs', '1', '--timeout', '1']);
    const kpOk = typeof perf.killProcessTree === 'function' && perf.killProcessTree(0) === false;
    check('v145.28:MCP driver 单次调用(3 runs)JSON → median 30、cwd/env/外层超时(120000+10000)/detached/killSignal/pid-file 正确;坏 JSON/坏形状/非 0/抛错/外层超时(调用 treeKiller driver+pidfile 子 pid) → throw 且清理;driver --help/坏参数 exit 2/1ms 内部超时 exit 1 清理',
      m.mcp_warm_ms === 30 && mcpCalls.length === 1
        && mcpCalls[0].opt.cwd === D145 && mcpCalls[0].opt.env.MING_CHECK_CACHE === '0'
        && mcpCalls[0].args[0] === driverScript
        && mcpCalls[0].args.includes('--timeout') && mcpCalls[0].args[mcpCalls[0].args.indexOf('--timeout') + 1] === '120000'
        && mcpCalls[0].args.includes('--pid-file') && path.basename(mcpCalls[0].args[mcpCalls[0].args.indexOf('--pid-file') + 1]) === 'mcp-server.pid'
        && mcpCalls[0].opt.timeout === 130000 && mcpCalls[0].opt.killSignal === 'SIGKILL'
        && mcpCalls[0].opt.detached === (process.platform !== 'win32')
        && eJson instanceof Error && /mcp warm driver 输出无效:null/.test(eJson.message)
        && eShape instanceof Error && /mcp warm driver 输出无效/.test(eShape.message)
        && eStatus instanceof Error && /mcp warm driver 失败\(exit 1\)/.test(eStatus.message) && eStatus.message.includes('mcp driver boom')
        && eThrow instanceof Error && eThrow.message.includes('mcp spawn boom')
        && eTimeout instanceof Error && /mcp warm driver 启动失败.*ETIMEDOUT/.test(eTimeout.message)
        && JSON.stringify(killedPids) === JSON.stringify([424242, 434343])
        && dHelp.status === 0 && /用法:/.test(dHelp.stdout) && /--runs/.test(dHelp.stdout) && /--timeout/.test(dHelp.stdout)
        && dBadRuns.status === 2 && /--runs 需要正整数/.test(dBadRuns.stderr)
        && dBadFlag.status === 2 && /未知参数:--bogus/.test(dBadFlag.stderr)
        && dMissing.status === 2 && /--timeout 需要参数/.test(dMissing.stderr)
        && dMissingPid.status === 2 && /--pid-file 需要参数/.test(dMissingPid.stderr)
        && dTimeout.status === 1 && dTimeout.stdout === '' && /^perf-mcp-driver: 超时\(1ms\)$/m.test(dTimeout.stderr)
        && kpOk && after.length === 0,
      JSON.stringify({ mcpWarm: m.mcp_warm_ms, mcpCalls: mcpCalls.length, errors: [eJson, eShape, eStatus, eThrow, eTimeout].map((e) => e && e.message), killedPids, driver: [dHelp.status, dBadRuns.status, dBadFlag.status, dMissing.status, dMissingPid.status, dTimeout.status, dTimeout.stderr.slice(0, 120)], kpOk, after }));
  }
  // v145.29: web/AOT 尺寸聚合精确 bytes→KB、仅构建一次(count 无关)、确定性、失败/缺失 throw
  {
    const a1 = mkRunner145();
    const m1 = measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, count: 2, runner: a1.runner });
    const a2 = mkRunner145();
    const m2 = measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, count: 3, runner: a2.runner });
    const buildCounts = (calls) => countKinds145(calls);
    const c1 = buildCounts(a1.calls), c2 = buildCounts(a2.calls);
    const webFibCall = a1.calls.find((c) => kind145(c) === 'web-fib');
    const aotCall = a1.calls.find((c) => kind145(c) === 'aot');
    const before = new Set(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('ming-perf-')));
    const tryErr = (opts) => {
      let err = null;
      try { measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, quick: true, runner: mkRunner145(opts).runner }); } catch (e) { err = e; }
      return err;
    };
    const eWebFail = tryErr({ webFail: true });
    const eWebMiss = tryErr({ webMissing: true });
    const eAotNoDist = tryErr({ aotNoDist: true });
    const eAotMissBc = tryErr({ aotMissingBytecode: true });
    const after = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('ming-perf-') && !before.has(n));
    check('v145.29:web/AOT 尺寸精确 bytes→1024 round1(4.5/6/3.5/1 KB)、count=2/3 均每构建一次且结果确定、web/AOT 失败或产物缺失 throw 具名且清理',
      m1.web_fib_kb === 4.5 && m1.web_math_kb === 6 && m1.aot_total_kb === 3.5 && m1.aot_bytecode_kb === 1
        && m2.web_fib_kb === m1.web_fib_kb && m2.web_math_kb === m1.web_math_kb
        && m2.aot_total_kb === m1.aot_total_kb && m2.aot_bytecode_kb === m1.aot_bytecode_kb
        && c1['web-fib'] === 1 && c1['web-math'] === 1 && c1.aot === 1 && c1.native === 1
        && c2['web-fib'] === 1 && c2['web-math'] === 1 && c2.aot === 1 && c2.native === 1
        && webFibCall && webFibCall.args[1] === 'build' && webFibCall.args.includes('examples/web_fib.ming')
        && webFibCall.args.includes('--target') && webFibCall.args.includes('web') && webFibCall.args.includes('--json')
        && path.basename(webFibCall.args[webFibCall.args.indexOf('--out') + 1]) === 'web-fib'
        && aotCall && aotCall.args[0] === '/x/bin/ming.js' && aotCall.args[1] === 'build' && aotCall.args.includes('--json')
        && path.basename(aotCall.opt.cwd) === 'aot-proj'
        && eWebFail instanceof Error && /build web examples\/web_fib\.ming 失败\(exit 1\)/.test(eWebFail.message) && eWebFail.message.includes('web build boom')
        && eWebMiss instanceof Error && /web 产物缺失:/.test(eWebMiss.message) && eWebMiss.message.includes('app.wasm')
        && eAotNoDist instanceof Error && /aot 产物缺失:/.test(eAotNoDist.message)
        && eAotMissBc instanceof Error && /aot 字节码产物缺失:/.test(eAotMissBc.message) && eAotMissBc.message.includes('app.bytecode.json')
        && after.length === 0,
      JSON.stringify({ m1, m2, c1, c2, errors: [eWebFail, eWebMiss, eAotNoDist, eAotMissBc].map((e) => e && e.message), after }));
  }
  // v145.30: native best-effort(失败/部分/抛错 → null 不抛;成功数值见 v145.4)
  {
    const mFail = measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, quick: true, runner: mkRunner145({ nativeFail: true }).runner });
    const mPartial = measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, quick: true, runner: mkRunner145({ nativePartial: true }).runner });
    const mThrow = measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, quick: true, runner: mkRunner145({ nativeThrow: true }).runner });
    const mOk = measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, quick: true, runner: mkRunner145({ nativeCBytes: 2048, nativeExeBytes: 3072 }).runner });
    check('v145.30:native best-effort:构建非 0/缺 exe/runner 抛错 → null 不抛;成功按 c/exe 字节→KB(c 2/exe 3;4/8 见 v145.4)',
      mFail.native_c_kb === null && mFail.native_exe_kb === null && mFail.web_fib_kb === 4.5
        && mPartial.native_c_kb === 4 && mPartial.native_exe_kb === null
        && mThrow.native_c_kb === null && mThrow.native_exe_kb === null
        && mOk.native_c_kb === 2 && mOk.native_exe_kb === 3,
      JSON.stringify({ fail: [mFail.native_c_kb, mFail.native_exe_kb], partial: [mPartial.native_c_kb, mPartial.native_exe_kb], thr: [mThrow.native_c_kb, mThrow.native_exe_kb], ok: [mOk.native_c_kb, mOk.native_exe_kb] }));
  }
  // v145.31: 新指标 limits 余量/基线往返/null 省略/门禁忽略
  {
    const mNew = {
      ...M145,
      node_boot_ms: 100, run_hello_rss_mb: 10, check_cache_hit_ms: 20, check_cache_hit_rss_mb: 30, mcp_warm_ms: 40,
      web_fib_kb: 50, web_math_kb: 60, aot_total_kb: 70, aot_bytecode_kb: 80, native_c_kb: 90, native_exe_kb: null,
    };
    const cl = computeLimits(mNew);
    const bp = T145('roundtrip16.json');
    const saved = saveBaseline(bp, { date: '2026-12-28', node: 'v0.0.0-test', ming: '9.9.9', quick: false, metrics: mNew, limits: cl, gate: null });
    const raw = JSON.parse(fs.readFileSync(bp, 'utf8'));
    const loaded = loadBaseline(bp);
    const evIgnore = evaluatePerf(
      { ...mNew, run_hello_rss_mb: 9999, check_cache_hit_ms: 9999, mcp_warm_ms: 9999, web_fib_kb: 9999, native_c_kb: 9999, native_exe_kb: 9999 },
      { ...L145, run_hello_rss_mb: 1, check_cache_hit_ms: 1, mcp_warm_ms: 1, web_fib_kb: 1, native_c_kb: 1, native_exe_kb: 1 });
    check('v145.31:computeLimits 新指标余量(延迟 ×1.5、RSS/体积 ×1.3、null 省略)、基线往返保留 16 指标+null 且 limits/budgets 同步、evaluatePerf 门禁忽略新指标',
      cl.run_hello_rss_mb === 13 && cl.check_cache_hit_ms === 30 && cl.check_cache_hit_rss_mb === 39
        && cl.mcp_warm_ms === 60 && cl.web_fib_kb === 65 && cl.web_math_kb === 78 && cl.aot_total_kb === 91
        && cl.aot_bytecode_kb === 104 && cl.native_c_kb === 117 && !('native_exe_kb' in cl)
        && saved.metrics.native_exe_kb === null && raw.metrics.native_exe_kb === null && loaded.metrics.native_exe_kb === null
        && JSON.stringify(Object.keys(raw.metrics)) === JSON.stringify(PERF_KEYS)
        && JSON.stringify(raw.budgets) === JSON.stringify(raw.limits) && raw.limits.web_fib_kb === 65 && raw.limits.mcp_warm_ms === 60
        && !('native_exe_kb' in loaded.limits)
        && JSON.stringify(PERF_GATE_CORE) === JSON.stringify(['startup_ms', 'check_50k_ms', 'peak_rss_mb'])
        && JSON.stringify(PERF_GATE_EXTRA) === JSON.stringify(['run_hello_ms', 'startup_overhead_ms'])
        && evIgnore.ok === true && evIgnore.breaches.length === 0
        && JSON.stringify(evIgnore.checked) === JSON.stringify([...PERF_GATE_CORE, ...PERF_GATE_EXTRA])
        && !evIgnore.checked.includes('web_fib_kb') && !evIgnore.checked.includes('mcp_warm_ms'),
      JSON.stringify({ cl, evIgnore, raw: { metrics: raw.metrics, limits: raw.limits } }));
  }
  // v145.32: 人读文本新行单位/N/A
  {
    const mTxt = {
      ...M145, run_hello_rss_mb: 20.5, check_cache_hit_ms: 45.2, check_cache_hit_rss_mb: null, mcp_warm_ms: 60.1,
      web_fib_kb: 4.5, web_math_kb: 6, aot_total_kb: 3.5, aot_bytecode_kb: 1, native_c_kb: null, native_exe_kb: null,
    };
    const txt = formatPerfText({ date: '2026-12-28', node: process.version, ming: v145Version, quick: true, metrics: mTxt, limits: {}, gate: null });
    check('v145.32:formatPerfText 新 10 行:单位 ms/MB/KB 与 null → N/A(缓存命中 RSS/native 双项)',
      /run_hello_rss_mb\s+20\.5 MB/.test(txt) && /check_cache_hit_ms\s+45\.2 ms/.test(txt)
        && /check_cache_hit_rss_mb\s+N\/A/.test(txt) && /mcp_warm_ms\s+60\.1 ms/.test(txt)
        && /web_fib_kb\s+4\.5 KB/.test(txt) && /web_math_kb\s+6\.0 KB/.test(txt)
        && /aot_total_kb\s+3\.5 KB/.test(txt) && /aot_bytecode_kb\s+1\.0 KB/.test(txt)
        && /native_c_kb\s+N\/A/.test(txt) && /native_exe_kb\s+N\/A/.test(txt),
      JSON.stringify(txt));
  }
  // v145.33: 失败路径清理无 .ming-cache 残留(临时 cwd 在 os.tmpdir,仓库根不落假缓存文件)
  {
    const before = new Set(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('ming-perf-')));
    const rr = mkRunner145({ webFail: true });
    let err = null;
    try { measurePerf({ mingPath: '/x/bin/ming.js', cwd: D145, quick: true, runner: rr.runner }); } catch (e) { err = e; }
    const cacheCall = rr.calls.find((c) => kind145(c) === 'cache-cold');
    const cacheCwd = cacheCall ? cacheCall.opt.cwd : '';
    const after = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('ming-perf-') && !before.has(n));
    const relRepo = cacheCwd ? path.relative(ROOT, cacheCwd) : '';
    // 跨盘符(Windows: 仓库在 D:、os.tmpdir() 在 C:)时 path.relative 返回绝对路径(如
    // "C:\\Users\\..."),并非以 '..' 开头,但仍明确表示 cacheCwd 不在仓库内;同盘符仓库外返回
    // 以 '..' 开头。两者都视为 repo 外;仓库内(含 ROOT 本身)则两条件均不成立。
    const cacheResolved = cacheCwd ? path.resolve(cacheCwd) : '';
    const repoResolved = path.resolve(ROOT);
    const repoPrefix = repoResolved.endsWith(path.sep) ? repoResolved : repoResolved + path.sep;
    const outsideRepo = !!relRepo && (relRepo.startsWith('..') || path.isAbsolute(relRepo))
      && !!cacheResolved && cacheCwd !== ROOT && cacheResolved !== repoResolved
      && !cacheResolved.startsWith(repoPrefix);
    check('v145.33:缓存校验完成后构建失败 → throw;临时 cwd(.ming-cache/check 假文件)整体清理、不在仓库根内(同盘符 .. / 跨盘符绝对路径)、仓库 .ming-cache/check 无 fake-p4-0.json、无 ming-perf-* 残留',
      err instanceof Error && err.message.includes('web build boom')
        && outsideRepo
        && !fs.existsSync(cacheCwd) && !fs.existsSync(path.join(cacheCwd, '.ming-cache', 'check', 'fake-p4-0.json'))
        && !fs.existsSync(path.join(ROOT, '.ming-cache', 'check', 'fake-p4-0.json'))
        && after.length === 0,
      JSON.stringify({ err: err && err.message, cacheCwd, relRepo, outsideRepo, after, repoFake: fs.existsSync(path.join(ROOT, '.ming-cache', 'check', 'fake-p4-0.json')) }));
  }

  try { fs.rmSync(D145, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}
