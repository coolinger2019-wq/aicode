// ===================== 133. v1.26:tree 生成器化验收(ADR-033 §12 A1–A11)=====================
secBegin('133');
{
  // 覆盖(一次性 CLI 子进程 + 进程内解释器,无端口/无监听 → PAR_GROUPS 组3):
  //   tree 生成器化(v1.26.0)的**行为**合同 —— 语料来自 `tests/fixtures/gen/`(W1-B 交付,
  //   README 里逐条给了期望值与黄金)。本节只做行为面;静态面在 §132 + 清单。
  //   逐条对应: A4 真挂起/M4021 退役 · A5 禁区等式(M4024 可达形态)· A7 零重放 ·
  //   A8 抛弃判定(两腿)· S2b 拒绝经 gen.throw · A6 同步端口对照 · A11 边界适配器穷举 ·
  //   ADR-033 §7.1 三条细节(driveTreeGen 清理 / M4024 单一来源 / 判定在宿主调用之后)。
  const GEN_DIR = path.join(ROOT, 'tests', 'fixtures', 'gen');
  const GHOST = path.join(GEN_DIR, 'host_gen.mjs');
  const genProg = (n) => path.join(GEN_DIR, n + '.ming');
  const runGen = (n, leg, extra = {}) => {
    const args = ['run', genProg(n), '--host', GHOST];
    if (leg === 'tree') args.push('--tree');
    return runMing(args, { timeout: 120000, ...extra });
  };
  // stderr 里第一条 `M####[code]` 诊断(行:列: error Mxxxx[name]: message)
  const genDiag = (r) => /^(.*):(\d+):(\d+): error (M\d+)\[([^\]]+)\]: (.*)$/m.exec(r.stderr || '');
  const genBoth = (n) => ({ t: runGen(n, 'tree'), v: runGen(n, 'vm') });

  // ---- v133.1 A4 真挂起的黄金表:7 个语料,tree 与 VM **逐字**相同 ----
  // 每个元组 = [文件, stdout 黄金, exit]。README 的期望值原样搬来,不现场推算。
  const A4_GOLD = [
    ['a4_await_macrotask', '5\n', 0],        // 宏任务就绪(setTimeout 0)
    ['a4_await_microtask', '6\n', 0],        // 微任务就绪(queueMicrotask)
    ['await_chain_three_deep', '14\n', 0],   // main→f→g:yield* 穿两层普通函数
    ['multi_await_order', '10\n3\nok!\n', 0],// 恢复顺序 = await 顺序(非 settle 顺序)
    ['early_return_result_await', 'neg\n3\n', 0], // await 之后的 return Err / return Ok
    ['try_propagate_across_await', '20\nodd\n', 0], // await 之后的 `?` 提前返回
    ['a3_value_positions', '21\n10\n', 11],  // 四类值消费点 + 退出码通道 awaited 值
  ];
  for (const [name, wantOut, wantExit] of A4_GOLD) {
    const { t, v } = genBoth(name);
    check(`v133.1:【A4 真挂起】${name} —— tree 与 VM 两腿 stdout 逐字 = ${JSON.stringify(wantOut)}、exit = ${wantExit};两腿 stdout/stderr/exit **完全一致**(含退出码通道:async main 的返回值经 await 后仍决定退出码);**不得**出现 M4021。若 tree 仍在挂起点拒绝、或值位置出现 generator、或退出码通道被吞成 0,本断言必红`,
      t.code === wantExit && t.stdout === wantOut
      && v.code === wantExit && v.stdout === wantOut
      && t.stdout === v.stdout && t.code === v.code && t.stderr === v.stderr
      && !t.stderr.includes('M4021'),
      'tree=' + t.code + '/' + JSON.stringify(t.stdout) + '/err=' + JSON.stringify((t.stderr || '').slice(0, 120))
      + ' vm=' + v.code + '/' + JSON.stringify(v.stdout)
      + ' want=' + wantExit + '/' + JSON.stringify(wantOut));
  }
  check('v133.1b:【A6 对照 · 同步端口永不挂起】ctrl_sync_port_golden —— 与 early_return_result_await 逐字同形,只把端口换成**同步就绪**的 now:_「不挂起路径零可见变化」的锚:两腿 exit 0、stdout "neg\\n30\\n"、stderr 空,且 runMain **一次都不 paused**(进程内断言见 v133.9)',
    (() => { const { t, v } = genBoth('ctrl_sync_port_golden'); return t.code === 0 && t.stdout === 'neg\n30\n' && t.stderr === '' && v.code === 0 && v.stdout === t.stdout; })(),
    (() => { const { t, v } = genBoth('ctrl_sync_port_golden'); return 'tree=' + t.code + '/' + JSON.stringify(t.stdout) + ' vm=' + v.code + '/' + JSON.stringify(v.stdout); })());

  // ---- v133.2 A7 零重放:每端口调用次数恰 1(同一端口两处 await ⇒ 2)----
  const a7t = runGen('a7_zero_replay_count', 'tree', { env: { MING_GEN_HOST_COUNT: '1' } });
  const a7v = runGen('a7_zero_replay_count', 'vm', { env: { MING_GEN_HOST_COUNT: '1' } });
  const a7count = (r) => /count=(\d+)/.exec(r.stderr || '')?.[1] ?? 'n/a';
  check('v133.2:【A7 零重放】a7_zero_replay_count —— 同一端口 `count` 被 await **两次**:`MING_GEN_HOST_COUNT=1` 时 stderr 的计数行必须是 `count=2`(**tree 今天=1 是 v1.25 的口径**,生成器化后必须变 2;4 = 挂起点被回退重放)。两腿都必须 =2,且 stdout "11\\n"、exit 0 逐字相同',
    a7t.code === 0 && a7t.stdout === '11\n' && a7count(a7t) === '2'
    && a7v.code === 0 && a7v.stdout === '11\n' && a7count(a7v) === '2'
    && a7t.stdout === a7v.stdout,
    'tree=' + a7t.code + '/' + JSON.stringify(a7t.stdout) + ' count=' + a7count(a7t)
    + ' vm=' + a7v.code + '/' + JSON.stringify(a7v.stdout) + ' count=' + a7count(a7v));

  // ---- v133.3 A5 禁区等式(B-a 方法派发,可达):两腿同码同文同位置 ----
  const A5_MSG = '宿主挂起发生在嵌套 driver 内:await 位于 HOF 回调/方法体/wasm 编组回落等 ADR-028 §3.3 禁区,v1 不可恢复;请把 await 移到普通调用链上';
  const a5n = genBoth('a5_nested_method_await');
  const a5nD = { t: genDiag(a5n.t), v: genDiag(a5n.v) };
  check('v133.3:【A5 禁区等式 · 可达形态】a5_nested_method_await —— `main → 方法 d → helper → await`:`dispatchDepth > 0` 时不得挂起。**两腿同码同文同位置**:exit 均 101、M4024[host-nested-suspend]、消息逐字 `' + A5_MSG + '`、span 行:列 **相同**(= `await tick(n)` 的 await 关键字,不是方法声明行)。⚠ 删掉 `callMethod` 的 dispatchDepth 守卫 → tree 会"成功挂起" → 本条必红(差分合同)',
    a5n.t.code === 101 && a5n.v.code === 101
    && a5nD.t && a5nD.v && a5nD.t[4] === 'M4024' && a5nD.v[4] === 'M4024'
    && a5nD.t[6] === A5_MSG && a5nD.v[6] === A5_MSG
    && a5nD.t[2] === a5nD.v[2] && a5nD.t[3] === a5nD.v[3]
    && a5n.t.stdout === a5n.v.stdout,
    'tree=' + a5n.t.code + '/' + JSON.stringify(a5nD.t && [a5nD.t[4], a5nD.t[2] + ':' + a5nD.t[3]])
    + ' vm=' + a5n.v.code + '/' + JSON.stringify(a5nD.v && [a5nD.v[4], a5nD.v[2] + ':' + a5nD.v[3]]));
  // ADR-033 §8.1 登记的**码变化**:方法体直接 await 从 M4021 翻成 M4024(两腿)。
  const a5d = genBoth('a5_method_direct_await');
  const a5dD = { t: genDiag(a5d.t), v: genDiag(a5d.v) };
  check('v133.3b:【A5 · ADR §8.1 的码变化】a5_method_direct_await —— `main → 方法体 → await`(中间无普通函数):v1.25 今天两腿都是 `M4021 @ 13:26`;生成器化后两腿都必须是 **M4024**(嵌套 driver = 真实原因)且同文同位置、exit 101。这条钉住"退役 M4021 顺带翻掉的一条码",否则它会**静默**变化',
    a5d.t.code === 101 && a5d.v.code === 101
    && a5dD.t && a5dD.v && a5dD.t[4] === 'M4024' && a5dD.v[4] === 'M4024'
    && a5dD.t[6] === A5_MSG && a5dD.v[6] === A5_MSG
    && a5dD.t[2] === a5dD.v[2] && a5dD.t[3] === a5dD.v[3],
    'tree=' + a5d.t.code + '/' + JSON.stringify(a5dD.t && [a5dD.t[4], a5dD.t[2] + ':' + a5dD.t[3]])
    + ' vm=' + a5d.v.code + '/' + JSON.stringify(a5dD.v && [a5dD.v[4], a5dD.v[2] + ':' + a5dD.v[3]]));

  // ---- v133.4 S2b:拒绝经 gen.throw 注入,让 M4022 在 await 处抛出 ----
  const s2b = genBoth('s2b_reject_port');
  const s2bD = { t: genDiag(s2b.t), v: genDiag(s2b.v) };
  const S2B_MSG = '宿主端口 reject_port 违反宿主协议:throw gen-host:reject:port-always-rejects(宿主实现必须在 --host 模块内按协议返回值)';
  check('v133.4:【S2b】拒绝经 `gen.throw` 注入 —— s2b_reject_port:宿主 Promise reject → 引擎按统一模板发 M4022,**在 await 处抛出**(不是驱动侧代发、不是 exit 0)。两腿 exit 101、M4022[host-protocol-error]、消息逐字 `' + S2B_MSG + '`、span 同位置;stdout 空(拒绝发生在 print 之前)',
    s2b.t.code === 101 && s2b.t.stdout === '' && s2bD.t && s2bD.t[4] === 'M4022' && s2bD.t[6] === S2B_MSG
    && s2b.v.code === 101 && s2b.v.stdout === '' && s2bD.v && s2bD.v[4] === 'M4022' && s2bD.v[6] === S2B_MSG
    && s2bD.t[2] === s2bD.v[2] && s2bD.t[3] === s2bD.v[3],
    'tree=' + s2b.t.code + '/' + JSON.stringify(s2bD.t && [s2bD.t[4], s2bD.t[6]?.slice(0, 40), s2bD.t[2] + ':' + s2bD.t[3]])
    + ' vm=' + s2b.v.code + '/' + JSON.stringify(s2bD.v && [s2bD.v[4], s2bD.v[6]?.slice(0, 40)]));

  // ---- v133.5 A8 抛弃判定(M4026)—— **两腿都生效**,且永不 settle 的端口有界失败 ----
  // v1.26.1(ADR-032 模型):挂起点在 `await`(调用处只建句柄)⇒ `let f = port()` 不再"当场被
  // 消费",未 await 的 future 会留在 `hostPendings` 里 → 程序结束时 M4026。这是 (B) 的
  // **核心价值**:永不 settle 的端口从"挂死到 --max-ms(挂起期不推进 ⇒ 实际永不返回)"变成
  // **有界失败**(3 行输出之后立刻具名 panic)。
  const abT = runGen('a8_abandoned_future', 'tree');
  const abV = runGen('a8_abandoned_future', 'vm');
  const abLine = (r) => (r.stderr || '').split('\n').find((l) => l.includes('M4026')) ?? '';
  const ABANDON_MSG = '程序结束时仍有未消费的宿主 future:端口 hold 的结果从未被 await(宿主调用已发出,结果被丢弃);请 await 它,或改用同步端口';
  check('v133.5:【A8 抛弃判定 · **两条腿**】a8_abandoned_future(永不 settle 的 `hold`)—— `let f = hold(1); let x = await later(2);`:两腿 stdout "3\\n"、exit 101、stderr 含 `M4026[host-future-abandoned]` 且正文逐字 =「' + ABANDON_MSG + '」;判据按 **M4026 行**定位(该形态必然伴随 W3101 警告,不得取首行)。v1.26.0 时 tree 腿**不可能**产生 M4026(挂起点在调用处 = 每次调用都被消费),本改动把它拉回与 VM 同模型',
    abT.code === 101 && abT.stdout === '3\n'
    && abLine(abT).includes('M4026[host-future-abandoned]') && abLine(abT).includes(ABANDON_MSG)
    && abV.code === 101 && abV.stdout === '3\n'
    && abLine(abV).includes('M4026[host-future-abandoned]') && abLine(abV).includes(ABANDON_MSG)
    && abT.stdout === abV.stdout,
    'tree=' + abT.code + '/' + JSON.stringify(abT.stdout) + '/' + JSON.stringify(abLine(abT).slice(0, 130))
    + ' vm=' + abV.code + '/' + JSON.stringify(abV.stdout));
  // **有界**性单列:该形态在 v1.26.0 会挂到子进程超时(挂起期 --max-ms 不推进)。
  {
    const t0 = Date.now();
    const r = runGen('a8_abandoned_future', 'tree');
    const dt = Date.now() - t0;
    check('v133.5b:【A8 · 有界失败】tree 腿跑 a8_abandoned_future(端口**永不 settle**)必须**有限时间**返回 —— 本改动前该形态在 tree 上无诊断挂起(驱动永远等那个 promise,`--max-ms` 在挂起期不推进 ⇒ 实际不返回);现在 stdout 先出 "3\\n" 再 M4026 exit 101,整条子进程 < 60s(spawn 超时是 120s,本条必须远早于它)',
      r.code === 101 && r.stdout === '3\n' && dt < 60000 && abLine(r).includes('M4026'),
      'code=' + r.code + ' ms=' + dt + ' out=' + JSON.stringify(r.stdout));
  }
  // 零重放:`hold` 建了句柄、**从未 await** ⇒ 宿主调用次数恰 1(不是 0/2);两腿同。
  {
    const cnt = (r) => /hold=(\d+)/.exec(r.stderr || '')?.[1] ?? 'n/a';
    const t = runGen('a8_abandoned_future', 'tree', { env: { MING_GEN_HOST_COUNT: '1' } });
    const v = runGen('a8_abandoned_future', 'vm', { env: { MING_GEN_HOST_COUNT: '1' } });
    check('v133.5c:【A7 零重放 · 抛弃形态】`MING_GEN_HOST_COUNT=1` 跑 a8_abandoned_future:`hold` 的宿主调用次数两腿都是 **1**(建了句柄、从未 await —— 0 表示没派发、2 表示挂起点重放),`later` 也是 **1**(它被 await 过恰好一次);两腿计数行逐字一致',
      cnt(t) === '1' && cnt(v) === '1'
      && /later=1/.test(t.stderr || '') && /later=1/.test(v.stderr || ''),
      'tree hold=' + cnt(t) + ' vm hold=' + cnt(v)
      + ' treeLine=' + JSON.stringify(((t.stderr || '').split('\n').find((l) => l.includes('calls ')) ?? '').slice(0, 120)));
  }
  // **证伪**:把泵完成路径的 `checkAbandonedHostFutures()` 删掉,上面的正例必须变红。
  {
    let mut = null;
    try {
      const dir = path.join(TMP, 'v133_mut');
      fs.rmSync(dir, { recursive: true, force: true });
      fs.cpSync(path.join(ROOT, 'src'), path.join(dir, 'src'), { recursive: true });
      fs.cpSync(path.join(ROOT, 'bin'), path.join(dir, 'bin'), { recursive: true });
      const ip = path.join(dir, 'src', 'interp.js');
      const before = fs.readFileSync(ip, 'utf8');
      const after = before.replace('    this.checkAbandonedHostFutures();',
        '    /* 变异:删除抛弃判定(R4) */');
      if (after === before) throw new Error('变异未生效(锚点未命中)');
      fs.writeFileSync(ip, after, 'utf8');
      const r = spawnT(process.execPath,
        [path.join(dir, 'bin', 'ming.js'), 'run', genProg('a8_abandoned_future'), '--host', GHOST, '--tree'],
        { timeout: 120000, cwd: dir });
      mut = { code: r.code, out: (r.stdout || '') + (r.stderr || '') };
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (e) { mut = { code: null, out: String(e) }; }
    check('v133.5d:【证伪】删掉泵完成路径的 `checkAbandonedHostFutures()` → 抛弃判定必红 —— 在 TMP 副本里删掉 `#pump` 完成路径上的那一句(变异),同一程序在 tree 上必须变为 **exit 0 且无 M4026**(= 宿主调用被静默丢弃)。这条证明 v133.5 的绿不是摆设:R4「完成路径必须查抛弃、两条腿都查」是**可证伪**的',
      mut.code !== null && mut.code === 0 && !mut.out.includes('M4026'),
      'exit=' + mut.code + ' hasM4026=' + mut.out.includes('M4026')
      + ' out=' + JSON.stringify(mut.out.slice(0, 120)));
  }
  // 负例(消费过就不许误报)+ 多挂起点不乱序
  check('v133.5e:【A8 负例 + 多挂起点不乱序】a8_consumed_out_of_order —— `let f = later(1); let g = later(2); await f; await g;`:两个 future **都**被消费 ⇒ 两腿 stdout "2\\n3\\n"、exit 0、**不得**出现 M4026;行序 2→3 锁住"恢复顺序 = await 顺序"(不是 settle 顺序)',
    (() => { const { t, v } = genBoth('a8_consumed_out_of_order'); return t.code === 0 && t.stdout === '2\n3\n' && !t.stderr.includes('M4026') && v.code === 0 && v.stdout === '2\n3\n' && !v.stderr.includes('M4026'); })(),
    (() => { const { t, v } = genBoth('a8_consumed_out_of_order'); return 'tree=' + t.code + '/' + JSON.stringify(t.stdout) + ' vm=' + v.code + '/' + JSON.stringify(v.stdout); })());

  // ---- v133.6 M4021 退役的**静态**面:零发射 + 码号保留 ----
  {
    const srcDir = path.join(ROOT, 'src');
    const srcFiles = fs.readdirSync(srcDir).filter((f) => f.endsWith('.js'));
    const emit4021 = [];
    for (const f of srcFiles) {
      const txt = fs.readFileSync(path.join(srcDir, f), 'utf8');
      // 只看**非注释行**:注释里保留"已退役/旧函数名"字样是文档,不是发射点。
      const codeLines4021 = txt.split('\n').filter((l) => {
        const c = l.replace(/^\s+/, '');
        return !(c.startsWith('//') || c.startsWith('*') || c.startsWith('/*'));
      });
      if (codeLines4021.some((l) => /Panic\(\s*'M4021'/.test(l) || /M4021_MSG_TREE/.test(l))) emit4021.push(f);
    }
    const diagSrc = fs.readFileSync(path.join(srcDir, 'diag.js'), 'utf8');
    check('v133.6:【A4 · M4021 退役】`src/` 里 M4021 **零发射**:不得再有 `Panic(\'M4021\'…)` 发射点、不得再导出 `M4021_MSG_TREE`(v1.22–v1.25 的 tree 拒绝面已删除);但 `src/diag.js` 的 CODES **保留** M4021[host-vm-only](码号保留、不复用 —— AGENTS §6.2)并标注已废弃',
      emit4021.length === 0 && /M4021:\s*'host-vm-only'/.test(diagSrc),
      'emit=' + JSON.stringify(emit4021) + ' codesKept=' + /M4021:\s*'host-vm-only'/.test(diagSrc));
  }

  // ---- v133.7 A5′ 语言面不可达钉死:HOF 回调内 await 在 check 期就 M3002 ----
  {
    const chkHof = runMing(['check', genProg('a5_hof_callback_await')], { timeout: 120000 });
    const first = (chkHof.stderr || '').split('\n').find((l) => l.includes('M3002')) ?? '';
    check('v133.7:【A5′ 不可达钉死】a5_hof_callback_await —— `v.map((x) => await tick(x))` 在 **check 期**即拒:exit 1、首条 M3002 消息逐字含「map 需要 (T) -> U 函数,实际 (i64) -> i64 with host, async」。本语料的价值 = 把"lambda 不能当带效果的 HOF 回调"钉成**语言面事实**:若哪天悄悄放开,HOF 回调内挂起就成了新能力,本文件的 check 会变绿 —— 那正是能力扩张的信号',
      chkHof.code === 1 && first.includes('map 需要 (T) -> U 函数,实际 (i64) -> i64 with host, async')
      && !(chkHof.stdout || '').includes('ok'),
      'exit=' + chkHof.code + ' first=' + JSON.stringify(first.slice(0, 160)));
  }

  // ---- v133.8 S1 挂起对象逐字同构 + 零重放 + R2/R5 的驱动侧失败面(进程内)----
  {
    const { Interp, Panic } = await import('../src/interp.js');
    const { VMInterp } = await import('../src/vm.js');
    const { Checker } = await import('../src/checker.js');
    const chkA4 = new Checker(genProg('a4_await_macrotask')).run();
    const mkManual = () => {
      const st = { calls: [], resolves: [] };
      const ports = {
        later: (a) => { st.calls.push(a.slice()); return new Promise((r) => { st.resolves.push(r); }); },
      };
      return { st, ports };
    };
    const mT = mkManual();
    const mV = mkManual();
    const itT = new Interp(chkA4, { capture: true, maxMs: Infinity, maxSteps: Infinity, hostPorts: mT.ports });
    const itV = new VMInterp(chkA4, { capture: true, noWasm: true, maxMs: Infinity, maxSteps: Infinity, hostPorts: mV.ports });
    const pT = itT.runMain([]);
    const pV = itV.runMain([]);
    const shapeOf = (r) => r?.reason ? JSON.stringify({
      kind: r.reason.kind, fn: r.reason.fn, reqId: r.reason.reqId, args: r.reason.args,
      span: r.reason.span && { line: r.reason.span.line, col: r.reason.span.col },
      stack: (r.reason.stack ?? []).map((f) => f.name),
    }) : null;
    const sT = shapeOf(pT); const sV = shapeOf(pV);
    // R5:reqId 不匹配 → M4001(不降级成"注入最近一个值")
    let mismatch = null;
    try { itT.resumeWith(5, 9999); } catch (e) { mismatch = e; }
    // 正常注入(twice? 每腿各一次)→ 完成
    mT.st.resolves[0](5);
    const fT = itT.resumeWith(5, pT.reason.reqId);
    // R2:完成后再 resume → M4001(复用已结束的生成器 = 静默 undefined 当值)
    let reuse = null;
    try { itT.resumeWith(5, 1); } catch (e) { reuse = e; }
    mV.st.resolves[0](5);
    const fV = itV.resumeWith(5, pV.reason.reqId);
    check('v133.8:【S1 逐字同构 + R2/R5 + 零重放】a4_await_macrotask(进程内,手动 resolve)—— ① 两腿 `pauseReason` 的 {kind, fn, reqId, args, span(line:col), stack(帧名)} **JSON 逐字相同**;② 宿主端口**恰被调用 1 次**、注入后两腿 exitCode 0 且输出 "5\\n";③ `resumeWith` 传错 reqId → **M4001**(不是静默注入);④ 完成后再次 `resumeWith` → **M4001**(R2:生成器已置 null)',
      !!sT && sT === sV
      && mT.st.calls.length === 1 && mV.st.calls.length === 1
      && fT && fT.exitCode === 0 && itT.flushCaptured() === '5\n'
      && fV && fV.exitCode === 0 && itV.flushCaptured() === '5\n'
      && mismatch instanceof Panic && mismatch.code === 'M4001'
      && reuse instanceof Panic && reuse.code === 'M4001',
      'shapeT=' + sT + ' shapeV=' + sV + ' callsT=' + mT.st.calls.length + ' callsV=' + mV.st.calls.length
      + ' mismatch=' + (mismatch?.code ?? 'none') + ' reuse=' + (reuse?.code ?? 'none'));
  }

  // ---- v133.9 A6 对照:同步端口 → runMain 一次都不 paused ----
  {
    const { Interp } = await import('../src/interp.js');
    const { Checker } = await import('../src/checker.js');
    const chkC = new Checker(genProg('ctrl_sync_port_golden')).run();
    let pauses = 0, calls = 0;
    const itC = new Interp(chkC, {
      capture: true, maxMs: Infinity, maxSteps: Infinity,
      hostPorts: { now: (a) => { calls++; return a[0] * 10; } },
    });
    const rc = itC.runMain([]);
    if (rc && rc.paused) pauses++;
    check('v133.9:【A6 同步端口对照】同一程序换成**同步就绪**端口:`runMain` **一次都不 paused**、端口被调用 2 次(两次 clamp_positive)、exit 0、输出 "neg\\n30\\n"。这条防"把同步端口也当挂起点"的假挂起(那会让不挂起路径出现可见变化)',
      pauses === 0 && calls === 2 && rc && rc.exitCode === 0 && itC.flushCaptured() === 'neg\n30\n',
      'pauses=' + pauses + ' calls=' + calls + ' exit=' + (rc?.exitCode ?? 'n/a') + ' out=' + JSON.stringify(itC.flushCaptured()));
  }

  // ---- v133.10 §7.1 细节 1:driveTreeGen 抛 M4024 前**先 gen.return()** ----
  // 直接白盒:构造一个带 finally 的生成器,模拟"被驱动的树链在挂起时被拒" —— 若实现漏了
  // gen.return(),finally 不会跑,长命实例会残留 dispatchDepth > 0 → 之后**每次**挂起都假 M4024。
  {
    const { driveTreeGen, Panic } = await import('../src/interp.js');
    let cleaned = false;
    const fakeInterp = { hostPendings: new Map() };
    const gen = (function* () {
      try {
        yield { kind: 'host-await', fn: 'tick', reqId: 7, args: [], span: { line: 1, col: 1 }, stack: [] };
      } finally { cleaned = true; }
    })();
    let thrown = null;
    try { driveTreeGen(fakeInterp, gen); } catch (e) { thrown = e; }
    check('v133.10:【ADR-033 §7.1 细节 1】`driveTreeGen` 抛 M4024 前必须**先 `gen.return()`** —— 白盒:让被驱动的生成器在 yield 处挂起并带 `finally`;`driveTreeGen` 必须以 M4024 拒绝(exit-语义)且 **finally 已执行**(cleaned=true)。漏了 gen.return() ⇒ 悬挂的 finally(尤其 `dispatchDepth--`)永不执行 ⇒ 长命实例(ming test 子实例 / eval 内层)残留 dispatchDepth > 0,之后每次挂起都假 M4024',
      thrown instanceof Panic && thrown.code === 'M4024' && thrown.message === A5_MSG && cleaned === true,
      'code=' + (thrown?.code ?? 'n/a') + ' cleaned=' + cleaned);
  }

  // ---- v133.11 A11 边界适配器穷举锁(ADR-033 §12 A11 / §7.1,落点①–⑥)**扫全仓库 + 锚定**----
  // 「字节码/普通函数面 → 树生成器」的每一个调用点都必须被**左侧紧邻**的适配前缀包住:
  //   · `driveTreeGen(`   = 消费面要**值**(驱动到完成;挂起 = M4024)
  //   · `genOfValue(`     = 生产面把**值**包成一次性生成器(树链 `yield*` 用)
  //   · `yield*`          = 树链内部
  //   · `super.`          = VMInterp 的**覆写委派**(合法:上游是树链,交回生成器)
  // ⚠ v1.26.2(独立审查 MINOR-5):判据从「整行含关键词」改为**锚定调用表达式左侧**的前缀 ——
  // 行尾注释里写一句 `// super.` 不再能放行一个裸调用(见 v133.11b/c 的变异)。
  // 扫描面 = `src/**` + `bin/**` 里除 `interp.js` 之外的全部 `.js`;**例外名单显式为空**。
  const A11_NAMES = 'evalExpr|execBlock|execStmt|evalCall|evalField|evalStructLit|callUser|callClosure|callLocalFn|callMethod|vecMethodImpl|assignTo|checkEnsures|callHostPortTree';
  const A11_CALL = new RegExp('(\\bthis\\.|\\.)(' + A11_NAMES + ')\\(', 'g');
  // 左侧前缀(到调用点为止)必须**以**适配器结尾 —— 四处锚,不许行内任意位置命中。
  const A11_ANCHORS = [
    /driveTreeGen\([^;{}()]*,\s*$/,                                   // driveTreeGen(<interp>, this.<call>)
    /driveTreeGen\([^;{}()]*,\s*[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/,   // driveTreeGen(<interp>, <recv>.<call>)
    /genOfValue\(\(\s*\)\s*=>\s*$/,            // genOfValue(() => <call>)
    /yield\s*\*\s*$/,                          // yield* <call>
    /super$/,                                  // super.<call>
  ];
  const scanA11 = (rootDir) => {
    const hits = []; const bare = [];
    for (const dir of ['src', 'bin']) {
      const abs = path.join(rootDir, dir);
      if (!fs.existsSync(abs)) continue;
      for (const f of fs.readdirSync(abs)) {
        if (!f.endsWith('.js')) continue;
        const rel = dir + '/' + f;
        if (rel === 'src/interp.js') continue;   // 生成器本体:调用点全在生成器体内
        fs.readFileSync(path.join(abs, f), 'utf8').split('\n').forEach((l, i) => {
          const code = l.replace(/^\s+/, '');
          if (code.startsWith('//') || code.startsWith('*')) return;   // 整行注释不算调用点
          A11_CALL.lastIndex = 0;
          let m;
          while ((m = A11_CALL.exec(l)) !== null) {
            // 调用表达式左侧前缀(去掉代码前的整行注释后仍按原列定位 —— 行内 `//` 之后不算代码)
            const slash = l.indexOf('//');
            if (slash >= 0 && m.index > slash) break;      // 行尾注释里的方法名不产生调用
            const prefix = l.slice(0, m.index);
            hits.push(rel);
            if (!A11_ANCHORS.some((re) => re.test(prefix))) {
              bare.push(rel + ':' + (i + 1) + ': ' + l.trim().slice(0, 100));
            }
          }
        });
      }
    }
    const per = hits.reduce((mm, f) => ({ ...mm, [f]: (mm[f] ?? 0) + 1 }), {});
    return { hits, bare, per };
  };
  {
    const sc = scanA11(ROOT);
    check('v133.11:【A11 边界适配器穷举锁 · 全仓库 + 锚定】`src/**` + `bin/**`(除 `interp.js`)里每一个 `this.<生成器方法>(` / `.<生成器方法>(` 调用点,其**左侧紧邻前缀**必须以 `driveTreeGen(` / `genOfValue(() =>` / `yield*` / `super` 结尾(**行尾注释里的关键词不算**);例外名单显式为空。当前应恰好 **8** 处:vm.js 6(2 处 `driveTreeGen` + 4 处 `super.callUser/callClosure` 委派)· compiler.js 1(编译期常量求值)· repl.js 1(REPL 求值行),裸调用 **0**',
      sc.bare.length === 0
      && sc.hits.length === 8
      && (sc.per['src/vm.js'] ?? 0) === 6
      && (sc.per['src/compiler.js'] ?? 0) === 1
      && (sc.per['src/repl.js'] ?? 0) === 1,
      'bare=' + JSON.stringify(sc.bare) + ' per=' + JSON.stringify(sc.per));
  }
  // ---- v133.11b/c 证伪:裸调用必红;裸调用 + 行尾 `// super.` 注释**也**必红 ----
  {
    const mkMutA11 = (label, mutate) => {
      const dir = path.join(TMP, 'v133_a11_' + label);
      fs.rmSync(dir, { recursive: true, force: true });
      fs.cpSync(path.join(ROOT, 'src'), path.join(dir, 'src'), { recursive: true });
      fs.cpSync(path.join(ROOT, 'bin'), path.join(dir, 'bin'), { recursive: true });
      const vmPath = path.join(dir, 'src', 'vm.js');
      const before = fs.readFileSync(vmPath, 'utf8');
      const after = mutate(before);
      if (after === before) throw new Error('变异未生效(锚点未命中)');
      fs.writeFileSync(vmPath, after, 'utf8');
      const sc = scanA11(dir);
      fs.rmSync(dir, { recursive: true, force: true });
      return sc;
    };
    let mT1 = null, mCmt = null;
    try {
      mT1 = mkMutA11('t1', (s) => s.replace(
        'stack.push(driveTreeGen(this, this.callMethod(recv, name, args, null, { span: this.spanOf(frame, ins) }, null)));',
        'stack.push(this.callMethod(recv, name, args, null, { span: this.spanOf(frame, ins) }, null));'));
    } catch (e) { mT1 = { bare: [String(e)] }; }
    try {
      mCmt = mkMutA11('cmt', (s) => s.replace(
        'stack.push(driveTreeGen(this, this.callMethod(recv, name, args, null, { span: this.spanOf(frame, ins) }, null)));',
        'stack.push(this.callMethod(recv, name, args, null, { span: this.spanOf(frame, ins) }, null)); // super.'));
    } catch (e) { mCmt = { bare: [String(e)] }; }
    check('v133.11b:【证伪 · 裸调用】把 `OP.CALLMETHOD` 的 `driveTreeGen(this, …)` 拆掉(T1 变异)→ 扫描必须报**裸调用**(bare ≥ 1)。这条防"适配器被顺手删掉"',
      !!mT1 && Array.isArray(mT1.bare) && mT1.bare.length >= 1,
      'bare=' + JSON.stringify(mT1?.bare ?? null));
    check('v133.11c:【证伪 · 行尾注释不得放行】同一处裸调用,但行尾加 `// super.` 注释 → 扫描**仍须**报裸调用(锚定判据只看调用表达式左侧前缀,不看整行)。这条正是 MINOR-5 的验收:旧的整行正则会被这行注释骗过',
      !!mCmt && Array.isArray(mCmt.bare) && mCmt.bare.length >= 1,
      'bare=' + JSON.stringify(mCmt?.bare ?? null));
  }
  // ---- v133.12 §7.1 细节 2/3 的静态锁 ----
  {
    const interpSrc = fs.readFileSync(path.join(ROOT, 'src', 'interp.js'), 'utf8');
    const vmSrc2 = fs.readFileSync(path.join(ROOT, 'src', 'vm.js'), 'utf8');
    const litCount = (vmSrc2.match(/宿主挂起发生在嵌套 driver 内/g) || []).length;
    const incCount = (interpSrc.match(/this\.dispatchDepth\+\+/g) || []).length;
    const decCount = (interpSrc.match(/this\.dispatchDepth--/g) || []).length;
    const msgExport = /export const M4024_MSG\s*=/.test(interpSrc);
    check('v133.12:【ADR-033 §7.1 细节 2/3 静态锁】① M4024 消息**单一来源**:`interp.js` 导出 `M4024_MSG`,而 `vm.js` 里该字面量出现 **0** 次(改引常量;三处各写一份 = 措辞漂移);② 守卫**唯一位**:`this.dispatchDepth++` 恰 **1** 处、`this.dispatchDepth--` 恰 **1** 处(都在 `callMethod`)—— 多一处守卫只增加漏加风险,不增加覆盖面(审查 MAJOR-1);③ 判定在**宿主调用之后**:`callHostPortTree` 里 `hostReservePending(` 必须出现在 `dispatchDepth > 0` 之前(保 MING_GEN_HOST_COUNT 与 VM 一致)',
      litCount === 0 && incCount === 1 && decCount === 1 && msgExport
      && (() => {
        const i = interpSrc.indexOf('*callHostPortTree(');
        const j = interpSrc.indexOf('hostReservePending(name, args, r, hostSpan', i);
        const k = interpSrc.indexOf('this.dispatchDepth > 0', i);
        return i >= 0 && j > i && k > j;
      })(),
      'vmLiteral=' + litCount + ' inc=' + incCount + ' dec=' + decCount + ' msgExport=' + msgExport);
  }
  // ---- v133.13 `sort_by` 改写的**元素序等价**(ADR-033 §6 的 3 处 HOF 回调之一)----
  // 改写 = 稳定自底向上归并(`yield*` 写不进 `Array#sort` 的比较器)。可观察面必须等价:
  // 元素**序**与 `Array#sort` 的**稳定**结果逐元素相同(相等键保持原相对序)。
  // 比较**次数/次序**与 TimSort 不同 —— 只有带副作用或非一致性的比较器才可能观察到,已登记。
  {
    const pSort = path.join(TMP, 'v133_sort_by.ming');
    const KEYS = [3, 1, 2, 3, 1, 2, 3, 1, 2, 3, 1, 2];   // 12 元素 + 重复键(3 组各 4 个)
    fs.writeFileSync(pSort, [
      'struct P { k: i64, v: i64 }',
      '',
      'fn main() -> i64 with io {',
      '    let mut xs: Vec[P] = [];',
      '    let ks = [' + KEYS.map((k) => String(k)).join(', ') + '];',
      '    let mut i = 0;',
      '    for k in ks {',
      '        xs.push(P { k: k, v: i });',
      '        i += 1;',
      '    }',
      '    xs.sort_by((a: P, b: P) => a.k - b.k);',
      '    let mut s = "";',
      '    for p in xs {',
      '        s += str(p.v) + ",";',
      '    }',
      '    print(s);',
      '    return 0;',
      '}',
      '',
    ].join('\n'), 'utf8');
    const runSort = (leg) => {
      const args = ['run', pSort];
      if (leg === 'tree') args.push('--tree');
      return runMing(args, { timeout: 120000 });
    };
    const expect = KEYS.map((k, i) => ({ k, v: i })).sort((a, b) => a.k - b.k).map((x) => x.v + ',').join('') + '\n';
    const st = runSort('tree'); const sv = runSort('vm');
    check('v133.13:【A6 等价 · `sort_by` 稳定归并】12 个元素、键 `[3,1,2,3,1,2,3,1,2,3,1,2]`(3 组重复键,用 `v` 记录原始下标)—— 两腿输出必须**逐元素**等于 `Array#sort` 的**稳定**结果 `' + expect.trim() + '`(相等键保持原相对序),且两腿逐字相同、exit 0。改写把比较器回调换成显式归并(`yield*` 写不进 `Array#sort`);本条锁"元素序不变"(比较次数/次序与 TimSort 不同,已登记为非可观察面)',
      st.code === 0 && st.stdout === expect && sv.code === 0 && sv.stdout === expect && st.stdout === sv.stdout,
      'tree=' + st.code + '/' + JSON.stringify(st.stdout) + ' vm=' + sv.code + '/' + JSON.stringify(sv.stdout)
      + ' expect=' + JSON.stringify(expect));
  }
  // ---- v133.14 M4020(挂起次数上限)—— 两腿同码同文(独立审查 MAJOR-1)----
  // tree 从"第一个 thenable 就 M4021"变成"能真挂起"之后,**活锁护栏**必须与 VM 同口径:
  // 否则「宿主每次都 resolve、但程序无限 await」在 tree 上会静默跑到 --max-ms(挂起期不推进
  // ⇒ 实际不返回),而 VM 在 100000 次时具名失败 —— 那是放宽,不是改进。
  {
    const { Interp: InterpM4020, Panic: PanicM4020 } = await import('../src/interp.js');
    const { VMInterp: VMInterpM4020 } = await import('../src/vm.js');
    const { Checker: CheckerM4020 } = await import('../src/checker.js');
    const prog4020 = path.join(TMP, 'v133_m4020.ming');
    fs.writeFileSync(prog4020, [
      'host fn later(n: i64) -> i64;',
      '',
      'async fn main() -> i64 with io, async, host {',
      '    let a = await later(1);',
      '    let b = await later(2);',
      '    let c = await later(3);',
      '    print(str(a + b + c));',
      '    return 0;',
      '}',
      '',
    ].join('\n'), 'utf8');
    const chk4020 = new CheckerM4020(prog4020).run();
    const mkPorts4020 = () => {
      const st = { pending: [], calls: 0 };
      const ports = { later: () => { st.calls++; return new Promise((r) => { st.pending.push(r); }); } };
      return { st, ports };
    };
    const drive4020 = (it, st) => {
      let r = it.runMain([]); const trace = [];
      try {
        while (r && r.paused) {
          trace.push(r.reason.reqId);
          const res = st.pending.shift();
          if (res) res(42);
          r = it.resumeWith(42, r.reason.reqId);
        }
        return { ok: true, r, trace };
      } catch (e) { return { ok: false, err: e, trace }; }
    };
    const mk = (Cls) => {
      const { st, ports } = mkPorts4020();
      const it = new Cls(chk4020, {
        capture: true, maxMs: Infinity, maxSteps: Infinity, noWasm: true,
        hostPorts: ports, maxHostSuspends: 2,      // 注入小上限(测试面,非用户旗标)
      });
      return drive4020(it, st);
    };
    const rT = mk(InterpM4020);
    const rV = mk(VMInterpM4020);
    check('v133.14:【MAJOR-1 · M4020 两腿同码同文】注入 `maxHostSuspends: 2`,程序连发 **3** 次 `await`(端口每次都 resolve):两腿都在**第 3 次挂起**处具名失败 —— `M4020[host-suspend-limit]`、消息逐字 `挂起次数超过上限(>2):宿主端口未解析 future;请检查宿主实现是否总会 resolve`、前两次挂起**正常恢复**(trace 长度 = 2)。tree 侧这是**新增**护栏:没有它 = 活锁在 tree 上静默跑到超时(fail-open)',
      rT.ok === false && rT.err instanceof PanicM4020 && rT.err.code === 'M4020'
      && rV.ok === false && rV.err instanceof PanicM4020 && rV.err.code === 'M4020'
      && rT.err.message === rV.err.message
      && rT.err.message === '挂起次数超过上限(>2):宿主端口未解析 future;请检查宿主实现是否总会 resolve'
      && rT.trace.length === 2 && rV.trace.length === 2,
      'tree=' + (rT.ok ? 'ok' : rT.err.code + ':' + JSON.stringify(rT.err.message)) + ' trace=' + JSON.stringify(rT.trace)
      + ' | vm=' + (rV.ok ? 'ok' : rV.err.code + ':' + JSON.stringify(rV.err.message)) + ' trace=' + JSON.stringify(rV.trace));
    // ---- v133.15 证伪:删掉 tree 的 M4020 判定 → tree 变绿,VM 仍红 ----
    let mut4020 = null;
    try {
      const { pathToFileURL } = await import('node:url');
      const dir = path.join(TMP, 'v133_mut4020');
      fs.rmSync(dir, { recursive: true, force: true });
      fs.cpSync(path.join(ROOT, 'src'), path.join(dir, 'src'), { recursive: true });
      const ip = path.join(dir, 'src', 'interp.js');
      const before = fs.readFileSync(ip, 'utf8');
      const after = before.replace(
        '        if (++this.hostSuspendCount > this.maxHostSuspends) {\n'
        + '          this.hostPendings.delete(av.reqId);\n'
        + "          throw new Panic('M4020', M4020_MSG(this.maxHostSuspends), av.span ?? awSpan);\n"
        + '        }',
        '        /* 变异:删除 M4020 判定(活锁护栏) */');
      if (after === before) throw new Error('变异未生效(锚点未命中)');
      fs.writeFileSync(ip, after, 'utf8');
      const u = pathToFileURL(dir).href;
      const { Interp: InterpMut } = await import(u + '/src/interp.js');
      const { VMInterp: VMInterpMut } = await import(u + '/src/vm.js');
      const { Checker: CheckerMut } = await import(u + '/src/checker.js');
      const chkMut = new CheckerMut(prog4020).run();
      const mkMut = (Cls) => {
        const { st, ports } = mkPorts4020();
        const it = new Cls(chkMut, {
          capture: true, maxMs: Infinity, maxSteps: Infinity, noWasm: true,
          hostPorts: ports, maxHostSuspends: 2,
        });
        return drive4020(it, st);
      };
      const t = mkMut(InterpMut); const v = mkMut(VMInterpMut);
      mut4020 = { t, v };
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (e) { mut4020 = { err: String(e) }; }
    check('v133.15:【证伪】删掉 tree 的 M4020 判定 → 该腿必绿(VM 仍红)—— TMP 副本里删掉 `Await` 挂起点的 `++hostSuspendCount > maxHostSuspends` 判定:同一程序同一注入上限下,变异后的 tree **跑完 exit 0**(3 次挂起全部成功 = 活锁无护栏),而同一副本的 VM **仍 M4020**(它的计数在 vm.js 的 OP.AWAIT,不随本变异改变)。这条证明 v133.14 的绿是承重的',
      !!mut4020 && !!mut4020.t && !!mut4020.v
      && mut4020.t.ok === true
      && mut4020.v.ok === false && mut4020.v.err && mut4020.v.err.code === 'M4020',
      mut4020 && mut4020.err ? 'mutErr=' + mut4020.err
        : ('treeMut=' + (mut4020?.t?.ok ? 'ok(无护栏)' : 'unexpected') + ' vmMut=' + (mut4020?.v?.ok ? 'ok' : mut4020?.v?.err?.code)));
  }
}

