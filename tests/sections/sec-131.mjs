// ===================== 131. v1.23:多挂起点(plan §19;ADR-032)=====================
secBegin('131');
{
  // 覆盖(进程内 + 临时目录 + 一次性 CLI 子进程,无端口/无监听 → PAR_GROUPS 组3):
  //   v1.23 把 VM 的**单个**宿主未决句柄 hostPending 改为**多个**(hostPendings: Map<reqId, handle>),
  //   恢复契约随之变为 resumeWith(value, reqId) —— 注入只发生在「该 reqId 正被 await」的时刻。
  //   协议不变量(plan §19.5):
  //     · HOSTCALL 派发前查在飞上限(默认 256,可注入)→ 超限 M4025;
  //     · 句柄显式三态 state: 'pending' | 'value' | 'error'(不再有 settled/settledByReject);
  //     · AWAIT 三态分流:error → M4022;value → 直取不挂起;pending → 挂起;
  //     · 驱动 race 所有在飞 promise,**只标记不注入**(winner 非被 await 者 → 值缓存,等被 await 再用);
  //     · main 正常返回后 hostPendings 非空 → M4026(值/错误被消费时句柄已删,正常 await 不误报);
  //     · M4023 **退役**(码号保留不复用),任何路径不得再发射。
  //   v131.1 双在飞合法(无 M4023)| v131.2 100 轮 await 序确定 | v131.3 已 settled 不二次挂起
  //   v131.4 零重放/reqId 唯一 | v131.5 M4025(注入上限 3)| v131.6 M4026 + 正常 await 对照
  //   v131.7 原 v129.7 形态现在成功 | v131.8 单挂起点零回归 | v131.9 tree/wasm/C 零变化
  //   v131.10 reject 缓存语义(先输出、后 M4022)| v131.11 驱动协议 fail-closed
  //
  // ⚠ 反恒真假检查纪律(与 §126/§127/§128/§129/§130 同款,每条锚「取值 / 失败方式」两侧):
  //   · v131.1 同时断言「两个端口都已被派发(hostPendings.size=2)」与「程序完成 exit 0」;
  //     只断言 paused 区分不了「多挂起点」与「第二个端口被静默丢弃」。
  //   · v131.2 每次运行都断言**完整 stdout** 逐字 + exit;100 轮里 settle 先后两种顺序都实际出现
  //     (settleOrders 集合),因此「输出确定」不是因为宿主恰好总先 resolve 同一个。
  //   · v131.3 断言的 resumeWith 次数 = 1(第二次 await 不得再挂起),不是只断言输出。
  //   · v131.5 断言 M4025 文本里的上限是**注入值 3**、序号 4,且宿主第 4 个调用计数 = 0(派发前拒绝)。
  //   · v131.6 两腿对照:不 await → 101 + 逐字 M4026;await 过 → 0 且 stderr 空(不误报)。
  //   · v131.10 断言 stdout 在错误前已产生("20\n")且 M4022 文本含宿主原始原因 —— 证明 reject
  //     被缓存到「它被 await」的时刻才报,而不是 race 处提前抛。
  const dir131 = path.join(TMP, 'v131');
  fs.mkdirSync(dir131, { recursive: true });
  const p131 = (n) => path.join(dir131, n);
  // UTF8 无 BOM:临时 .ming / 宿主模块全部落在 TMP 下,本节末尾删除(用完删,不留工件)。
  const w131 = (n, lines) => { const f = p131(n); fs.writeFileSync(f, lines.join('\n'), 'utf8'); return f; };
  const hw131 = (n, src) => { const f = p131(n); fs.writeFileSync(f, src, 'utf8'); return f; };
  const errLines131 = (r) => (r.stderr || '').split('\n').filter((l) => l.trim());
  const firstErr131 = (r) => errLines131(r)[0] ?? '';

  // 宿主驱动直调(bin/ming.js 有入口守卫,可安全 import);loadCore 让 Panic/CODES 就绪。
  const { driveHostLoop, loadCore } = await import('../bin/ming.js');
  await loadCore();
  const { Panic } = await import('../src/interp.js');
  const HOST_FIXTURE131 = path.join(ROOT, 'tests', 'fixtures', 'host_basic.mjs');
  const hostMod131 = await import('./fixtures/host_basic.mjs');
  const hostBasic131 = hostMod131.default;

  // 进程内解释器工厂:noWasm(宿主程序不进 wasm 分层;真挂起走 VM 字节码)、capture(取 stdout)。
  const mkIt131 = (res, ports, extra = {}) => new VMInterp(res, {
    capture: true, maxMs: Infinity, maxSteps: Infinity, noWasm: true, hostPorts: ports, ...extra,
  });
  const runCheck131 = (srcPath) => new Checker(srcPath).run();
  const catch131 = async (fn) => { try { return { ok: true, value: await fn() }; } catch (e) { return { ok: false, err: e }; } };
  // 手动端口表:每个端口返回未决 Promise,resolve 由测试侧按 valOf 驱动。
  // v1.23 多挂起点下**允许同时存在多个** pending 项(这是本节的被测面)。
  const manualPorts131 = (names, valOf) => {
    const calls = Object.create(null);
    const pending = [];
    const ports = {};
    for (const n of names) {
      ports[n] = (args) => {
        (calls[n] ??= []).push(args.slice());
        return new Promise((resolve) => { pending.push({ port: n, args: args.slice(), resolve }); });
      };
    }
    return { ports, calls, pending, valOf };
  };
  const takePending131 = (mp, port) => {
    const i = mp.pending.findIndex((p) => p.port === port);
    if (i < 0) throw new Error('v131 内部:端口 ' + port + ' 没有待 resolve 的挂起');
    return mp.pending.splice(i, 1)[0];
  };
  // 从**已取得的** runMain 返回值继续驱动(不重跑 runMain):按当前挂起的 reqId 注入。
  const driveFrom131 = async (it, mp, pre) => {
    const pauses = [];
    let res = pre;
    while (res && res.paused) {
      pauses.push(res.reason);
      const p = takePending131(mp, res.reason.fn);
      p.resolve(mp.valOf(p.port, p.args));
      res = it.resumeWith(await it.pendingPromise, res.reason.reqId);
    }
    return { res, pauses };
  };

  // ---- v131.1 两个端口同时在飞(各返回未决 Promise)→ 都不报 M4023 ----
  // 派发序 slow(reqId=1)、fast(reqId=2);程序先 await fast(第一个 await),因此挂起原因
  // 必须指向 fast(reqId=2),而不是「最后派发的」/「最先派发的」。
  const pTwo131 = w131('multi_two_inflight.ming', [
    'host fn slow(x: i64) -> i64;',
    'host fn fast(x: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let s = slow(2);',
    '    let f = fast(4);',
    '    let a = await f;',
    '    let b = await s;',
    '    print(str(a + b));',
    '    return 0;',
    '}',
    '',
  ]);
  const resTwo131 = runCheck131(pTwo131);
  const mpTwo131 = manualPorts131(['slow', 'fast'],
    (port, args) => (port === 'fast' ? args[0] * 100 : args[0] * 10));
  const itTwo131 = mkIt131(resTwo131, mpTwo131.ports);
  const preTwo131 = await catch131(async () => itTwo131.runMain([]));
  const inflight131 = preTwo131.ok && preTwo131.value && preTwo131.value.paused
    ? itTwo131.hostPendings.size : -1;
  const preTwoFn131 = preTwo131.ok ? preTwo131.value?.reason?.fn : null;
  const preTwoReq131 = preTwo131.ok ? preTwo131.value?.reason?.reqId : null;
  const preTwoKind131 = preTwo131.ok ? preTwo131.value?.reason?.kind : null;
  const driveTwo131 = (preTwo131.ok && preTwo131.value && preTwo131.value.paused)
    ? await catch131(() => driveFrom131(itTwo131, mpTwo131, preTwo131.value)) : { ok: false, err: new Error('未挂起') };
  const outTwo131 = itTwo131.flushCaptured();
  check('v131.1:两个端口**同时在飞**(slow/fast 各返回未决 Promise)→ 两个 future 都成功发起、**不报 M4023**;程序在**第一个 await(await f,即 fast)** 处挂起:reason.kind=host-await、fn=fast、**reqId=2**(派发序 slow=1/fast=2,与「第一个 await 的目标」一致),挂起时 hostPendings.size=2(两个句柄都在表里);恢复后 stdout 逐字 "420\\n"(fast 4*100 + slow 2*10)、exit 0、两端口各被调用恰 1 次、hostPendings 清空',
    resTwo131.diags.filter((d) => d.severity === 'error').length === 0
    && preTwo131.ok && preTwo131.value && preTwo131.value.paused === true
    && preTwoKind131 === 'host-await' && preTwoFn131 === 'fast' && preTwoReq131 === 2
    && inflight131 === 2
    && mpTwo131.calls.slow?.length === 1 && mpTwo131.calls.fast?.length === 1
    && driveTwo131.ok && driveTwo131.value.res && driveTwo131.value.res.exitCode === 0
    && outTwo131 === '420\n'
    && itTwo131.hostPendings.size === 0
    && !(String(preTwo131.err ?? '').includes('M4023')) && !(String(driveTwo131.err ?? '').includes('M4023')),
    'paused=' + (preTwo131.ok ? preTwo131.value?.paused : 'throw ' + (preTwo131.err?.code ?? preTwo131.err))
    + ' kind=' + preTwoKind131 + ' fn=' + preTwoFn131 + ' reqId=' + preTwoReq131
    + ' inflight=' + inflight131 + ' out=' + JSON.stringify(outTwo131)
    + ' exit=' + (driveTwo131.ok ? driveTwo131.value.res.exitCode : (driveTwo131.err?.code ?? String(driveTwo131.err)))
    + ' calls=' + JSON.stringify({ slow: mpTwo131.calls.slow?.length ?? 0, fast: mpTwo131.calls.fast?.length ?? 0 })
    + ' left=' + itTwo131.hostPendings.size);

  // ---- v131.2 按 await 顺序恢复、输出确定:100 轮 stdout 逐字相同(进程内驱动,不起 100 子进程)----
  // settle 顺序按轮次奇偶交替(aa 先 / bb 先),两序都实际出现;输出恒为 await 序(aa 的值在前)。
  const pOrder131 = w131('multi_await_order.ming', [
    'host fn aa(x: i64) -> i64;',
    'host fn bb(x: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let fa = aa(1);',
    '    let fb = bb(2);',
    '    let x = await fa;',
    '    let y = await fb;',
    '    print(str(x) + "," + str(y));',
    '    return 0;',
    '}',
    '',
  ]);
  const resOrder131 = runCheck131(pOrder131);
  const outsOrder131 = [];
  const exitsOrder131 = [];
  const settleSeen131 = new Set();
  for (let round = 0; round < 100; round++) {
    const seq = [];
    const portsRound131 = {
      aa: (args) => new Promise((resolve) => {
        setTimeout(() => { seq.push('aa'); resolve(101); }, round % 2 === 0 ? 0 : 2);
      }),
      bb: (args) => new Promise((resolve) => {
        setTimeout(() => { seq.push('bb'); resolve(202); }, round % 2 === 0 ? 2 : 0);
      }),
    };
    const itRound131 = mkIt131(resOrder131, portsRound131);
    const preRound131 = itRound131.runMain([]);
    if (!preRound131 || !preRound131.paused) { outsOrder131.push('<not-paused>'); exitsOrder131.push(-1); break; }
    const finRound131 = await driveHostLoop(itRound131, portsRound131, preRound131);
    outsOrder131.push(itRound131.flushCaptured());
    exitsOrder131.push(finRound131 && finRound131.exitCode);
    if (seq.length > 0) settleSeen131.add(seq[0]);
  }
  check('v131.2:按 **await 顺序**恢复、输出确定 —— 100 轮进程内驱动(aa/bb 的 settle 先后按轮次奇偶交替,实测两序都出现):每轮 stdout **逐字** "101,202\\n"(先 await 的 aa 值在前,与 settle 先后无关)、exit 0;100 轮输出集合大小 = 1',
    resOrder131.diags.filter((d) => d.severity === 'error').length === 0
    && outsOrder131.length === 100 && new Set(outsOrder131).size === 1
    && outsOrder131.every((o) => o === '101,202\n')
    && exitsOrder131.every((c) => c === 0)
    && settleSeen131.has('aa') && settleSeen131.has('bb'),
    'rounds=' + outsOrder131.length + ' distinctOuts=' + new Set(outsOrder131).size
    + ' out=' + JSON.stringify(outsOrder131[0]) + ' exits=' + JSON.stringify([...new Set(exitsOrder131)])
    + ' settleFirst=' + JSON.stringify([...settleSeen131]));

  // ---- v131.3 await 已 settle 的 future → 不产生第二次挂起(paused 次数 = 1)----
  // aa 25ms、bb 0ms:第一个挂起点是 aa;等待期间 bb 已被驱动标记 value;程序随后 await bb
  // 必须**直取**(AWAIT 的 value 分支),不再进入挂起。判据 = resumeWith 调用次数 = 1。
  const callsNS131 = { aa: 0, bb: 0 };
  const seqNS131 = [];
  const portsNS131 = {
    aa: () => {
      callsNS131.aa++;
      return new Promise((resolve) => setTimeout(() => { seqNS131.push('aa'); resolve(101); }, 25));
    },
    bb: () => {
      callsNS131.bb++;
      return new Promise((resolve) => setTimeout(() => { seqNS131.push('bb'); resolve(202); }, 0));
    },
  };
  const itNS131 = mkIt131(resOrder131, portsNS131);
  let resumeNS131 = 0;
  const origResumeNS131 = itNS131.resumeWith.bind(itNS131);
  itNS131.resumeWith = (v, id) => { resumeNS131++; return origResumeNS131(v, id); };
  const preNS131 = await catch131(async () => itNS131.runMain([]));
  const finNS131 = await catch131(async () => {
    if (!preNS131.ok || !preNS131.value || !preNS131.value.paused) throw new Error('v131.3:未挂起');
    return driveHostLoop(itNS131, portsNS131, preNS131.value);
  });
  const outNS131 = itNS131.flushCaptured();
  check('v131.3:await **已 settle** 的 future → **不产生第二次挂起** —— aa(25ms)先挂起、bb(0ms)在等待期间已被驱动标记 state=value;程序随后「await bb」直取:resumeWith 调用次数 = 1、hostSuspendCount = 1、stdout "101,202\\n"、exit 0;settle 顺序实测 bb 先于 aa(证明 bb 确实在 aa 挂起期间就绪,而不是被再次等待),两端口各调用 1 次',
    preNS131.ok && preNS131.value && preNS131.value.paused === true
    && finNS131.ok && finNS131.value && finNS131.value.exitCode === 0
    && resumeNS131 === 1 && itNS131.hostSuspendCount === 1
    && outNS131 === '101,202\n' && seqNS131[0] === 'bb' && seqNS131.includes('aa')
    && callsNS131.aa === 1 && callsNS131.bb === 1,
    'paused=' + (preNS131.ok ? preNS131.value?.paused : 'throw')
    + ' resumes=' + resumeNS131 + ' suspends=' + itNS131.hostSuspendCount
    + ' out=' + JSON.stringify(outNS131) + ' seq=' + JSON.stringify(seqNS131)
    + ' calls=' + JSON.stringify(callsNS131)
    + ' exit=' + (finNS131.ok ? finNS131.value?.exitCode : (finNS131.err?.code ?? String(finNS131.err))));

  // ---- v131.4 零重放:两个端口各被调用恰 1 次、reqId 唯一 ----
  // 多挂起点不得退化成「重放派发」或「同一 reqId 被复用」:reqId 序列是派发序 {1,2},
  // 挂起序是 await 序(2 然后 1);两个集合都必须恰为 {1,2}。
  const mpReplay131 = manualPorts131(['slow', 'fast'],
    (port, args) => (port === 'fast' ? args[0] * 100 : args[0] * 10));
  const itReplay131 = mkIt131(resTwo131, mpReplay131.ports);
  const preReplay131 = await catch131(async () => itReplay131.runMain([]));
  const driveReplay131 = preReplay131.ok
    ? await catch131(() => driveFrom131(itReplay131, mpReplay131, preReplay131.value)) : { ok: false, err: new Error('未挂起') };
  const pausesReplay131 = driveReplay131.ok ? driveReplay131.value.pauses : [];
  const reqReplay131 = pausesReplay131.map((x) => x.reqId);
  const outReplay131 = itReplay131.flushCaptured();
  check('v131.4:**零重放**(多挂起点下不得退化)—— 两个端口各被调用**恰 1 次**(重放会变 2);挂起原因里的 reqId 序列 = [2,1](先 await fast、后 await slow),去重集合大小 = 2 且排序后 = [1,2];stdout "420\\n"/exit 0;结束后 hostPendings 为空',
    preReplay131.ok && preReplay131.value && preReplay131.value.paused === true
    && driveReplay131.ok && driveReplay131.value.res.exitCode === 0
    && mpReplay131.calls.slow?.length === 1 && mpReplay131.calls.fast?.length === 1
    && JSON.stringify(reqReplay131) === '[2,1]'
    && new Set(reqReplay131).size === 2
    && JSON.stringify([...reqReplay131].sort((a, b) => a - b)) === '[1,2]'
    && outReplay131 === '420\n' && itReplay131.hostPendings.size === 0,
    'reqIds=' + JSON.stringify(reqReplay131) + ' unique=' + new Set(reqReplay131).size
    + ' calls=' + JSON.stringify({ slow: mpReplay131.calls.slow?.length ?? 0, fast: mpReplay131.calls.fast?.length ?? 0 })
    + ' out=' + JSON.stringify(outReplay131) + ' left=' + itReplay131.hostPendings.size
    + ' exit=' + (driveReplay131.ok ? driveReplay131.value.res.exitCode : (driveReplay131.err?.code ?? String(driveReplay131.err))));

  // ---- v131.5 M4025:注入上限 3 + 连发 4 个 → 第 4 个被拒绝(派发前),前 3 个仍能正常 await ----
  // 消息里的两个数字都用**生效值**:上限 3(不是默认 256)、序号 4(= size+1)。
  const pLimit4_131 = w131('multi_limit_four.ming', [
    'host fn p(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = p(1);',
    '    let b = p(2);',
    '    let c = p(3);',
    '    let d = p(4);',
    '    let x = await a;',
    '    let y = await b;',
    '    let z = await c;',
    '    let w = await d;',
    '    print(str(x + y + z + w));',
    '    return 0;',
    '}',
    '',
  ]);
  const resLimit4_131 = runCheck131(pLimit4_131);
  let callsLimit131 = 0;
  const itLimit131 = mkIt131(resLimit4_131, { p: () => { callsLimit131++; return new Promise(() => {}); } }, { maxHostPendings: 3 });
  const limitErr131 = await catch131(async () => itLimit131.runMain([]));
  const pLimit3_131 = w131('multi_limit_three.ming', [
    'host fn p(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = p(1);',
    '    let b = p(2);',
    '    let c = p(3);',
    '    let x = await a;',
    '    let y = await b;',
    '    let z = await c;',
    '    print(str(x + y + z));',
    '    return 0;',
    '}',
    '',
  ]);
  const mpLimit3_131 = manualPorts131(['p'], (port, args) => args[0] * 10);
  const itLimit3_131 = mkIt131(runCheck131(pLimit3_131), mpLimit3_131.ports, { maxHostPendings: 3 });
  const preLimit3_131 = await catch131(async () => itLimit3_131.runMain([]));
  const driveLimit3_131 = preLimit3_131.ok
    ? await catch131(() => driveFrom131(itLimit3_131, mpLimit3_131, preLimit3_131.value)) : { ok: false, err: new Error('未挂起') };
  const outLimit3_131 = itLimit3_131.flushCaptured();
  const M4025_TEXT131 = '宿主未消费请求数已达上限 3:端口 p 的第 4 个 future 被拒绝发起(先 await 已发起的,再调用新的)';
  check('v131.5:M4025[host-pending-limit] —— 「new VMInterp(res, { maxHostPendings: 3 })」 + 连发 4 个未决请求:第 4 个在**派发之前**被拒 → Panic M4025,消息**逐字**「' + M4025_TEXT131 + '」(上限数字 = 生效值 3,不是 256;序号 = size+1 = 4;宿主侧第 4 个调用计数 = 0);对照:同样上限 3 只发 3 个 → 三个都能 await,stdout "60\\n"/exit 0',
    resLimit4_131.diags.filter((d) => d.severity === 'error').length === 0
    && !limitErr131.ok && limitErr131.err instanceof Panic && limitErr131.err.code === 'M4025'
    && limitErr131.err.message === M4025_TEXT131
    && !limitErr131.err.message.includes('256')
    && callsLimit131 === 3
    && preLimit3_131.ok && preLimit3_131.value && preLimit3_131.value.paused === true
    && driveLimit3_131.ok && driveLimit3_131.value.res.exitCode === 0
    && outLimit3_131 === '60\n' && mpLimit3_131.calls.p?.length === 3,
    'err=' + (limitErr131.ok ? '无(静默放行)' : (limitErr131.err?.code ?? String(limitErr131.err)))
    + ' msg=' + JSON.stringify(limitErr131.ok ? '' : limitErr131.err?.message ?? '')
    + ' calls4=' + callsLimit131
    + ' threeOut=' + JSON.stringify(outLimit3_131)
    + ' threeCalls=' + (mpLimit3_131.calls.p?.length ?? 0)
    + ' threeExit=' + (driveLimit3_131.ok ? driveLimit3_131.value.res.exitCode : (driveLimit3_131.err?.code ?? String(driveLimit3_131.err))));

  // ---- v131.6 M4026:发一个 pending 端口、不 await、main 返回 → exit 101 + 逐字;正常 await 对照 ----
  // 判定 = main 正常返回后 hostPendings 非空(与是否 settled 无关);句柄在值被消费时已删除,
  // 所以「正常 await 过」不会误报 —— 两条腿必须在同一个 check 里互为对照。
  const pAbandon131 = w131('multi_abandon.ming', [
    'host fn tick(x: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let f = tick(1);',
    '    print("done");',
    '    return 0;',
    '}',
    '',
  ]);
  const hAbandon131 = hw131('host_abandon.mjs', 'export default { tick: () => new Promise(() => {}) };\n');
  const rAbandon131 = runMing(['run', pAbandon131, '--host', hAbandon131]);
  const mAbandon131 = /\berror M4026\[host-future-abandoned\]: ([^\r\n]+)/.exec(rAbandon131.stderr || '');
  const M4026_TEXT131 = '程序结束时仍有未消费的宿主 future:端口 tick 的结果从未被 await(宿主调用已发出,结果被丢弃);请 await 它,或改用同步端口';
  const pAwaited131 = w131('multi_awaited_ok.ming', [
    'host fn tick(x: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let f = tick(1);',
    '    let a = await f;',
    '    print(str(a));',
    '    return 0;',
    '}',
    '',
  ]);
  const hAwaited131 = hw131('host_awaited_ok.mjs', 'export default { tick: () => Promise.resolve(42) };\n');
  const rAwaited131 = runMing(['run', pAwaited131, '--host', hAwaited131]);
  check('v131.6:M4026[host-future-abandoned] —— 发一个 pending 端口、**不 await**、main 返回:「ming run」 **exit 101**、stdout 先有 "done\\n"、stderr 的 M4026 消息**逐字**「' + M4026_TEXT131 + '」;对照组(正常 await 同一端口):exit 0、stdout "42\\n"、stderr 空 —— 值被消费时句柄已从 hostPendings 删除,正常 await **不误报** M4026',
    rAbandon131.code === 101 && rAbandon131.stdout === 'done\n'
    && !!mAbandon131 && mAbandon131[1] === M4026_TEXT131
    && rAwaited131.code === 0 && rAwaited131.stdout === '42\n' && rAwaited131.stderr === '',
    'abandon=' + rAbandon131.code + '/' + JSON.stringify(rAbandon131.stdout)
    + ' msg=' + JSON.stringify(mAbandon131 ? mAbandon131[1] : firstErr131(rAbandon131))
    + ' | awaited=' + rAwaited131.code + '/' + JSON.stringify(rAwaited131.stdout)
    + ' err=' + JSON.stringify(firstErr131(rAwaited131)));

  // ---- v131.7 M4023 退役:原 v129.7 形态(hang 未决期间调 tick)现在成功 ----
  // v1.21 该形态在第二个端口派发前被 M4023 拒绝;v1.23 起两个未决并存合法,M4023 不再发射。
  // 判据双向:① 挂起时两个句柄都在表里、两端口各被调用 1 次;② 完整驱动后成功退出。
  const pHangTick131 = w131('multi_hang_tick.ming', [
    'host fn hang(x: i64) -> i64;',
    'host fn tick(x: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let f = hang(1);',
    '    let g = tick(2);',
    '    let a = await f;',
    '    let b = await g;',
    '    print(str(a + b));',
    '    return 0;',
    '}',
    '',
  ]);
  const mpHangTick131 = manualPorts131(['hang', 'tick'],
    (port, args) => (port === 'hang' ? args[0] * 10 : args[0] * 10));
  const itHangTick131 = mkIt131(runCheck131(pHangTick131), mpHangTick131.ports);
  const preHangTick131 = await catch131(async () => itHangTick131.runMain([]));
  const inflightHT131 = preHangTick131.ok && preHangTick131.value && preHangTick131.value.paused
    ? itHangTick131.hostPendings.size : -1;
  const driveHangTick131 = preHangTick131.ok
    ? await catch131(() => driveFrom131(itHangTick131, mpHangTick131, preHangTick131.value)) : { ok: false, err: new Error('未挂起') };
  const outHangTick131 = itHangTick131.flushCaptured();
  check('v131.7:M4023 **已退役** —— 原 v129.7 形态(hang 的 future 未决期间调用 tick)现在**成功**:两个端口各被派发**恰 1 次**(hang=1、tick=1),挂起时 hostPendings.size=2(两个未决并存),完整驱动后 stdout "30\\n"/exit 0;全程**不得**出现 M4023(错误对象与消息里都没有该码)。若把单未决限制加回来,本条必须变红',
    preHangTick131.ok && preHangTick131.value && preHangTick131.value.paused === true
    && preHangTick131.value.reason?.fn === 'hang' && inflightHT131 === 2
    && mpHangTick131.calls.hang?.length === 1 && mpHangTick131.calls.tick?.length === 1
    && driveHangTick131.ok && driveHangTick131.value.res.exitCode === 0
    && outHangTick131 === '30\n'
    && !(String(preHangTick131.err ?? '').includes('M4023'))
    && !(String(driveHangTick131.err ?? '').includes('M4023')),
    'paused=' + (preHangTick131.ok ? preHangTick131.value?.paused : 'throw')
    + ' fn=' + (preHangTick131.ok ? preHangTick131.value?.reason?.fn : (preHangTick131.err?.code ?? String(preHangTick131.err)))
    + ' inflight=' + inflightHT131
    + ' calls=' + JSON.stringify({ hang: mpHangTick131.calls.hang?.length ?? 0, tick: mpHangTick131.calls.tick?.length ?? 0 })
    + ' out=' + JSON.stringify(outHangTick131)
    + ' exit=' + (driveHangTick131.ok ? driveHangTick131.value.res.exitCode : (driveHangTick131.err?.code ?? String(driveHangTick131.err))));

  // ---- v131.8 单挂起点零回归:只 await 一个端口的程序,行为与 v1.22 逐字一致 ----
  // 异步腿(端口返回 20ms 后 resolve 的 Promise)与同步腿(端口同步返回)stdout/exit 逐字相同;
  // 异步腿的挂起次数必须恰为 1(多挂起点改造没有把单挂起点变成 0 次或多次)。
  const pSingleAsync131 = w131('multi_single_async.ming', [
    'host fn slow(x: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await slow(4);',
    '    print(str(a));',
    '    return 0;',
    '}',
    '',
  ]);
  const rSingleAsync131 = runMing(['run', pSingleAsync131, '--host', HOST_FIXTURE131]);
  const pSingleSync131 = w131('multi_single_sync.ming', [
    'host fn sync_now(x: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await sync_now(4);',
    '    print(str(a));',
    '    return 0;',
    '}',
    '',
  ]);
  const rSingleSync131 = runMing(['run', pSingleSync131, '--host', HOST_FIXTURE131]);
  hostMod131.reset();
  const itSingle131 = mkIt131(runCheck131(pSingleAsync131), hostBasic131);
  const preSingle131 = await catch131(async () => itSingle131.runMain([]));
  const finSingle131 = await catch131(async () => {
    if (!preSingle131.ok || !preSingle131.value || !preSingle131.value.paused) throw new Error('v131.8:未挂起');
    return driveHostLoop(itSingle131, hostBasic131, preSingle131.value);
  });
  const outSingle131 = itSingle131.flushCaptured();
  check('v131.8:**单挂起点零回归** —— 只 await 一个端口的程序与 v1.22 逐字一致:异步腿(端口 20ms 后 resolve)与同步腿(端口同步返回)stdout 同为 "40\\n"、exit 同为 0、stderr 空;进程内异步腿挂起次数**恰为 1**(hostSuspendCount=1),宿主 slow 被调用 1 次',
    rSingleAsync131.code === 0 && rSingleAsync131.stdout === '40\n' && rSingleAsync131.stderr === ''
    && rSingleSync131.code === 0 && rSingleSync131.stdout === '40\n' && rSingleSync131.stderr === ''
    && rSingleAsync131.stdout === rSingleSync131.stdout && rSingleAsync131.code === rSingleSync131.code
    && preSingle131.ok && preSingle131.value && preSingle131.value.paused === true
    && finSingle131.ok && finSingle131.value && finSingle131.value.exitCode === 0
    && outSingle131 === '40\n' && itSingle131.hostSuspendCount === 1
    && hostMod131.callCount('slow') === 1,
    'async=' + rSingleAsync131.code + '/' + JSON.stringify(rSingleAsync131.stdout)
    + ' sync=' + rSingleSync131.code + '/' + JSON.stringify(rSingleSync131.stdout)
    + ' pauses=' + itSingle131.hostSuspendCount + ' out=' + JSON.stringify(outSingle131)
    + ' calls=' + hostMod131.callCount('slow')
    + ' errA=' + JSON.stringify(firstErr131(rSingleAsync131)) + ' errS=' + JSON.stringify(firstErr131(rSingleSync131)));

  // ---- v131.9 tree **真挂起** + wasm/C 零变化 ----
  // v1.26.0(ADR-033 §8):tree 的 M4021 退役 —— 同一程序在 tree 上真挂起/真恢复(输出 42);
  // wasm(`--strict-wasm` exit 2 具名)与 C(`cc` exit 1 具名)两条腿零变化(它们不接受 host 面)。
  const pTreePending131 = w131('multi_tree_pending.ming', [
    'host fn tick(x: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await tick(1);',
    '    print(str(a));',
    '    return 0;',
    '}',
    '',
  ]);
  const hTreePending131 = hw131('host_tree_pending.mjs', 'export default { tick: () => new Promise(() => {}) };\n');
  const hTreeResolve131 = hw131('host_tree_resolve.mjs', 'export default { tick: () => Promise.resolve(42) };\n');
  const rTree131 = runMing(['run', pTreePending131, '--tree', '--host', hTreeResolve131]);
  const rTreeVm131 = runMing(['run', pTreePending131, '--host', hTreeResolve131]);
  const mTree131 = /\berror (M\d+)\[([^\]]+)\]: ([^\r\n]+)/.exec(rTree131.stderr || '');
  const rStrict131 = runMing(['run', pTreePending131, '--strict-wasm', '--host', hTreePending131]);
  const rCc131 = runMing(['cc', pTreePending131, '--no-run']);
  check('v131.9:**tree 真挂起 + wasm/C 零变化** —— v1.26.0 前「--tree」对 thenable 宿主 exit 101 + M4021[host-vm-only];ADR-033 §8 退役该码后:同一程序(tree 腿、宿主 `Promise.resolve(42)`)exit 0、stdout "42\\n"、stderr 空,与默认(VM)腿**逐字相同**,且**不得**出现 M4021;「--strict-wasm」仍 exit 2 且 stderr 含「程序含 host fn:wasm 不支持宿主端口挂起(ADR-030 §7)」;「cc」仍 exit 1 且首行逐字「C1 不支持该程序形态: host fn」',
    rTree131.code === 0 && rTree131.stdout === '42\n' && rTree131.stderr === ''
    && !mTree131 && !rTree131.stderr.includes('M4021')
    && rTreeVm131.code === 0 && rTreeVm131.stdout === rTree131.stdout
    && rStrict131.code === 2
    && rStrict131.stderr.includes('程序含 host fn:wasm 不支持宿主端口挂起(ADR-030 §7)')
    && rCc131.code === 1 && firstErr131(rCc131) === 'C1 不支持该程序形态: host fn',
    'tree=' + rTree131.code + '/out=' + JSON.stringify(rTree131.stdout)
    + '/err=' + JSON.stringify(firstErr131(rTree131))
    + ' vm=' + rTreeVm131.code + '/out=' + JSON.stringify(rTreeVm131.stdout)
    + ' strict=' + rStrict131.code + '/' + JSON.stringify(firstErr131(rStrict131))
    + ' cc=' + rCc131.code + '/' + JSON.stringify(firstErr131(rCc131)));

  // ---- v131.10 reject 缓存语义:非目标先 reject、目标正常 → 先成功输出,再 await 坏端口才 M4022 ----
  // 程序先 bind bad(rejected)与 good,await good(目标)→ 打印;随后 await bad 才收口 M4022。
  // 若驱动在 race 处提前抛/引擎把 error 当成功值,本条的输出或文本必须变红。
  const callsRej131 = { bad: 0, good: 0 };
  const portsRej131 = {
    bad: () => { callsRej131.bad++; return Promise.reject(new Error('reject from host')); },
    good: () => { callsRej131.good++; return Promise.resolve(20); },
  };
  const pReject131 = w131('multi_reject_cache.ming', [
    'host fn bad(x: i64) -> i64;',
    'host fn good(x: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let fb = bad(1);',
    '    let fg = good(2);',
    '    let x = await fg;',
    '    print(str(x));',
    '    let y = await fb;',
    '    print(str(y));',
    '    return 0;',
    '}',
    '',
  ]);
  const itRej131 = mkIt131(runCheck131(pReject131), portsRej131);
  const preRej131 = await catch131(async () => itRej131.runMain([]));
  const rejCatch131 = preRej131.ok && preRej131.value && preRej131.value.paused
    ? await catch131(() => driveHostLoop(itRej131, portsRej131, preRej131.value)) : { ok: false, err: new Error('未挂起') };
  const outRej131 = itRej131.flushCaptured();
  const M4022_REJ_TEXT131 = '宿主端口 bad 违反宿主协议:throw reject from host(宿主实现必须在 --host 模块内按协议返回值)';
  check('v131.10:**reject 缓存语义** —— 非目标端口 bad 先 reject、目标 good 正常:程序先 await good 并**成功输出** "20\\n",随后「await bad」才报 M4022,消息**逐字**「' + M4022_REJ_TEXT131 + '」(含宿主原始原因 reject from host);证明 reject 被缓存到该句柄**被 await** 的时刻,而不是在 race 处提前抛(否则 stdout 为空);bad/good 各调用 1 次',
    preRej131.ok && preRej131.value && preRej131.value.paused === true
    && !rejCatch131.ok && rejCatch131.err instanceof Panic && rejCatch131.err.code === 'M4022'
    && rejCatch131.err.message === M4022_REJ_TEXT131
    && outRej131 === '20\n'
    && callsRej131.bad === 1 && callsRej131.good === 1,
    'paused=' + (preRej131.ok ? preRej131.value?.paused : 'throw')
    + ' err=' + (rejCatch131.ok ? '无(静默 exit ' + JSON.stringify(rejCatch131.value?.exitCode) + ')' : (rejCatch131.err?.code ?? String(rejCatch131.err)))
    + ' msg=' + JSON.stringify(rejCatch131.ok ? '' : rejCatch131.err?.message ?? '')
    + ' out=' + JSON.stringify(outRej131)
    + ' calls=' + JSON.stringify(callsRej131));

  // ---- v131.11 驱动协议 fail-closed:hostPendings 不是 Map(旧形态)→ 具名错误 ----
  // 驱动不得静默 exit 0、不得拿别的句柄顶替;reqId 查无此句柄同样具名失败(M4001 内部错误)。
  const pProto131 = w131('multi_protocol.ming', [
    'host fn tick(x: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await tick(1);',
    '    print(str(a));',
    '    return 0;',
    '}',
    '',
  ]);
  const resProto131 = runCheck131(pProto131);
  const itOldShape131 = mkIt131(resProto131, { tick: () => new Promise(() => {}) });
  const preOldShape131 = await catch131(async () => itOldShape131.runMain([]));
  itOldShape131.hostPendings = {}; // 旧形态:不是 Map
  itOldShape131.hostPending = { name: 'tick', reqId: 1 };
  const oldShapeCatch131 = preOldShape131.ok && preOldShape131.value && preOldShape131.value.paused
    ? await catch131(() => driveHostLoop(itOldShape131, itOldShape131.hostPorts, preOldShape131.value))
    : { ok: false, err: new Error('未挂起') };
  const itNoHandle131 = mkIt131(resProto131, { tick: () => new Promise(() => {}) });
  const preNoHandle131 = await catch131(async () => itNoHandle131.runMain([]));
  const wantNoHandle131 = preNoHandle131.ok ? preNoHandle131.value?.reason?.reqId : null;
  if (preNoHandle131.ok && preNoHandle131.value && preNoHandle131.value.paused && wantNoHandle131 !== null) {
    itNoHandle131.hostPendings.delete(wantNoHandle131);
  }
  const noHandleCatch131 = preNoHandle131.ok && preNoHandle131.value && preNoHandle131.value.paused
    ? await catch131(() => driveHostLoop(itNoHandle131, itNoHandle131.hostPorts, preNoHandle131.value))
    : { ok: false, err: new Error('未挂起') };
  const oldMsg131 = oldShapeCatch131.ok ? '' : (oldShapeCatch131.err?.message ?? String(oldShapeCatch131.err));
  const noHandleMsg131 = noHandleCatch131.ok ? '' : (noHandleCatch131.err?.message ?? String(noHandleCatch131.err));
  check('v131.11:**驱动协议 fail-closed** —— 构造旧单句柄形态(hostPendings 不是 Map):driveHostLoop **不得**静默 exit 0、也不得拿别的句柄顶替,必须抛具名 Panic M4001,消息含「驱动与解释器不一致:引擎未提供 hostPendings Map」「当前仍是 v1.22 单句柄 hostPending 形态」;第二形态(Map 在但挂起 reqId 查无此句柄)同样 M4001 且消息含「在 hostPendings 中不存在」',
    preOldShape131.ok && preOldShape131.value && preOldShape131.value.paused === true
    && !oldShapeCatch131.ok && oldShapeCatch131.err instanceof Panic && oldShapeCatch131.err.code === 'M4001'
    && oldMsg131.includes('驱动与解释器不一致') && oldMsg131.includes('引擎未提供 hostPendings Map')
    && oldMsg131.includes('当前仍是 v1.22 单句柄 hostPending 形态')
    && preNoHandle131.ok && preNoHandle131.value && preNoHandle131.value.paused === true
    && !noHandleCatch131.ok && noHandleCatch131.err instanceof Panic && noHandleCatch131.err.code === 'M4001'
    && noHandleMsg131.includes('在 hostPendings 中不存在'),
    'old=' + (oldShapeCatch131.ok ? 'silent exit ' + JSON.stringify(oldShapeCatch131.value?.exitCode) : (oldShapeCatch131.err?.code ?? String(oldShapeCatch131.err)))
    + ' msg=' + JSON.stringify(oldMsg131)
    + ' | missing=' + (noHandleCatch131.ok ? 'silent exit ' + JSON.stringify(noHandleCatch131.value?.exitCode) : (noHandleCatch131.err?.code ?? String(noHandleCatch131.err)))
    + ' msg=' + JSON.stringify(noHandleMsg131));

  // ---- v131.12 独立审查 MAJOR-1:**resumeDriver 腿的 M4026 终局检查** ----
  // 判定必须在「正常完成」的两条路径上都做:runMain 直接返回,以及**恢复路径**
  // (程序在 await 之后才结束)。只查前者会漏掉本形态 —— 本条即为那个门。
  // ⚠ 若删掉 src/vm.js 的 resumeDriver 侧 checkAbandonedHostFutures() 调用,本断言必红
  //   (程序静默 exit 0,宿主结果被丢弃)。
  const pResumeAband131 = w131('resume_abandon.ming', [
    'host fn tick(n: i64) -> i64;',
    'host fn slow(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let f = tick(1);',
    '    let s = slow(2);',
    '    let x = await s;',
    '    print(str(x));',
    '    return 0;',
    '}',
    '',
  ]);
  const hResumeAband131 = hw131('h_resume_abandon.mjs', [
    'export default {',
    '  tick: (a) => new Promise((r) => setTimeout(() => r(a[0]), 5)),',
    '  slow: (a) => new Promise((r) => setTimeout(() => r(a[0]), 20)),',
    '};',
    '',
  ].join('\n'));
  const rResumeAband131 = runMing(['run', pResumeAband131, '--host', hResumeAband131]);
  // 注意:stderr 首行可能是 W3101(未使用变量 f)之类的警告,不能取首行 —— 要按 M4026 行定位。
  const msgResumeAband131 = errLines131(rResumeAband131).find((l) => l.includes('M4026')) ?? firstErr131(rResumeAband131);
  check('v131.12:resumeDriver 腿的 M4026(独立审查 MAJOR-1)—— 程序在 **await 之后**才结束、且另有一个未消费的 future:必须在**恢复路径**上也做抛弃判定 → exit 101 + M4026[host-future-abandoned] 逐字(端口 tick),stdout 只含 await 之前的输出("2");**不得静默 exit 0 丢弃宿主结果**。若删掉 resumeDriver 侧的 checkAbandonedHostFutures 调用,本断言必红',
    rResumeAband131.code === 101
    && msgResumeAband131.includes('M4026')
    && msgResumeAband131.includes('程序结束时仍有未消费的宿主 future:端口 tick 的结果从未被 await')
    && rResumeAband131.stdout.trim() === '2',
    'exit=' + rResumeAband131.code + ' out=' + JSON.stringify(rResumeAband131.stdout) + ' msg=' + JSON.stringify(msgResumeAband131.slice(0, 100)));

  // ---- v131.13 独立审查 MINOR-5:**reqId 守卫**(R2 的核心) ----
  // 驱动恒传正确 reqId,所以这条守卫没有运行时证据就会成为「删掉也不红」的死门。
  const pGuard131 = w131('reqid_guard.ming', [
    'host fn tick(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await tick(1);',
    '    print(str(a));',
    '    return 0;',
    '}',
    '',
  ]);
  const hGuard131 = hw131('h_reqid_guard.mjs', 'export default { tick: () => new Promise(() => {}) };\n');
  const { Checker: Checker131 } = await import('../src/checker.js');
  const { VMInterp: VMInterp131 } = await import('../src/vm.js');
  const chk131 = new Checker131(pGuard131).run();
  const itG1 = new VMInterp131(chk131, { capture: true, maxSteps: Infinity, maxMs: Infinity, noWasm: true, hostPorts: { tick: () => new Promise(() => {}) } });
  const preG1 = await catch131(async () => itG1.runMain([]));
  const wantG1 = preG1.ok ? preG1.value?.reason?.reqId : null;
  const wrongIdG1 = await catch131(async () => itG1.resumeWith(9, (wantG1 ?? 1) + 100));
  const itG2 = new VMInterp131(chk131, { capture: true, maxSteps: Infinity, maxMs: Infinity, noWasm: true, hostPorts: { tick: () => new Promise(() => {}) } });
  const preG2 = await catch131(async () => itG2.runMain([]));
  const noIdG2 = await catch131(async () => itG2.resumeWith(9));
  check('v131.13:reqId 守卫(R2)—— ' + '`resumeWith`' + ' 的 reqId **不符**或**缺失**都必须 M4001[内部错误:恢复的请求不是当前被等待的那个(驱动与解释器不一致)],**不得**把值注入到错误的挂起点(错值恢复)。驱动恒传正确 id,故该守卫只能在此实测;若删掉校验,本断言必红',
    preG1.ok && preG1.value.paused === true
    && !wrongIdG1.ok && wrongIdG1.err instanceof Panic && wrongIdG1.err.code === 'M4001'
    && wrongIdG1.err.message.includes('恢复的请求不是当前被等待的那个')
    && preG2.ok && preG2.value.paused === true
    && !noIdG2.ok && noIdG2.err instanceof Panic && noIdG2.err.code === 'M4001',
    'wrong=' + (wrongIdG1.ok ? 'silent' : (wrongIdG1.err?.code ?? String(wrongIdG1.err)))
    + ' missing=' + (noIdG2.ok ? 'silent' : (noIdG2.err?.code ?? String(noIdG2.err)))
    + ' want=' + wantG1);

  // ---- v131.14 独立审查 MINOR-1:M4025 名额含「已 settle 未被消费」的句柄 ----
  // 判据是 hostPendings.size(与 M4026 同口径) → 措辞必须是「未消费」而不是「未决」。
  const pCap131 = w131('cap_value_state.ming', [
    'host fn b2(n: i64) -> i64;',
    'host fn slow(n: i64) -> i64;',
    'host fn c3(n: i64) -> i64;',
    'host fn d5(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = b2(1);',
    '    let s = slow(2);',
    '    let x = await s;',
    '    let c = c3(3);',
    '    let d = d5(4);',
    '    print(str(x));',
    '    return 0;',
    '}',
    '',
  ]);
  const hCap131 = hw131('h_cap_value_state.mjs', [
    'export default {',
    '  b2: (a) => new Promise((r) => setTimeout(() => r(a[0]), 1)),',
    '  slow: (a) => new Promise((r) => setTimeout(() => r(a[0]), 30)),',
    '  c3: (a) => new Promise((r) => setTimeout(() => r(a[0]), 5)),',
    '  d5: (a) => new Promise((r) => setTimeout(() => r(a[0]), 5)),',
    '};',
    '',
  ].join('\n'));
  const chkCap131 = new Checker131(pCap131).run();
  const itCap131 = new VMInterp131(chkCap131, {
    capture: true, maxSteps: Infinity, maxMs: Infinity, noWasm: true,
    hostPorts: { b2: () => new Promise((r) => setTimeout(() => r(1), 1)), slow: () => new Promise((r) => setTimeout(() => r(2), 30)), c3: () => new Promise((r) => setTimeout(() => r(3), 5)), d5: () => new Promise((r) => setTimeout(() => r(4), 5)) },
    maxHostPendings: 2,
  });
  const capRes131 = await catch131(async () => {
    let cur = itCap131.runMain([]);
    cur = await driveHostLoop(itCap131, {}, cur);
    return cur;
  });
  const capMsg131 = capRes131.ok ? '' : (capRes131.err?.message ?? String(capRes131.err));
  const capCode131 = capRes131.ok ? 'none' : (capRes131.err?.code ?? '?');
  check('v131.14:M4025 名额口径 = **未消费**(独立审查 MINOR-1)—— 上限注入 2,先发 b2(随后被驱动标记为 value 态但**未被 await**)与 slow(pending),等 slow 落定后**再发两个**:名额算的是 hostPendings.size(value 态也占名额)→ 报 M4025,且消息称「宿主**未消费**请求数已达上限 2」(若仍称「未决」= 对已 settle 的对象说假话,与 M4026 同一口径),**不得**说 256',
    capCode131 === 'M4025'
    && capMsg131.includes('宿主未消费请求数已达上限 2')
    && !capMsg131.includes('未决请求数')
    && !capMsg131.includes('256'),
    'code=' + capCode131 + ' msg=' + JSON.stringify(capMsg131.slice(0, 110)));


  // 用完删:本节临时 .ming / 宿主模块全部清理(不遗留工件)。
  try { fs.rmSync(dir131, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}



