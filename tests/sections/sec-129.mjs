// ===================== 129. v1.21:宿主 Future 桥(ADR-030;plan §17)=====================
secBegin('129');
{
  // 覆盖(进程内 + 临时目录,无端口/无监听 → PAR_GROUPS 组3):宿主 Future 桥的全行为合同。
  //   语言面 = `host fn 名(params) -> T;`(无体;隐含 host 效果 = 第 16 个;调用类型 Future[T]);
  //     `--host hostmod.mjs` 默认导出 `{ 端口名: (args) => value | Promise }`。
  //   运行时 = VM **真挂起**:`runMain` 返回 {paused:true, reason:{kind:'host-await', fn, reqId, args, span, stack}}
  //     且**帧保留**;`resumeWith(v, reqId)` 注入 + 两层归一(① V.int 表示归一 ② normBindValue 窄型归一,M4002)。
  //   失败面 = M4019(端口缺失)/ M4020(挂起次数上限,上限可注入)/ M4021(tree 遇**未决
  //     Promise**,span = 调用点)/ M4022(宿主违约)/ M4023(第二个未决)/ M4024(嵌套 driver 内挂起)。
  //   引擎矩阵 = VM 真跑;tree **同步宿主真跑**(v1.22,ADR-031;仅未决 Promise → M4021);
  //     wasm --strict-wasm exit 2(含"只声明 host fn 不 await"形态);
  //     cc `C1 不支持该程序形态: host fn`;build 回退源码模式(无 app.bytecode.json)。
  //   v129.1 真挂起 | v129.2 真恢复(与同步宿主逐字) | v129.3 多轮 | v129.4 零重放/reqId
  //   v129.5a/b M4020(注入上限 3 的引擎侧 + 默认上限 100000 的 CLI exit 101)
  //   v129.6a–d M4022 四形态 | v129.7 M4023(第二端口计数 0)
  //   v129.8a 字面 HOF 形态不可达(M3002)/ v129.8b M4024 | v129.9a/b 两层归一
  //   v129.10 恢复期 panic 不吞 | v129.11 CLI 真跑 | v129.12 M4019 | v129.13 模块缺失 exit 1
  //   v129.14 tree 同步宿主真跑 | v129.14b tree 未决 → M4021(调用点) | v129.15a/b/c wasm(含无 await 形态)+ eval 回归 | v129.16 cc
  //   v129.17 AOT 回退 | v129.18 零回归(无 HOSTCALL;正对照含 HOSTCALL)
  //
  // ⚠ **护栏语义(可证伪纪律,与 §126/§127/§128 同款)**:
  //   · v129.9b 锁死 `resumeWith` 的**第二层归一**(normBindValue):注入 200 后
  //     `200 + 100u8` 必须按 i8u 位宽溢出 → M4002。**若注释掉 src/vm.js 的
  //     normBindValue 归一那行,注入值带 i64 标签进入算术,fits 按 64 位判定,溢出静默
  //     (打印 300 / exit 0)→ 本断言必须变红**(v129.19 已实做"注释→变红→复原"演练)。
  //   · v129.4 锁死「零重放」:三个端口各被调用**恰好 1 次**、reqId 递增且唯一 —— 若
  //     OP.AWAIT 退化成"回退 ip 重执行 CALL",端口计数会翻倍 / reqId 会重复。
  //   · v129.1 锁死「真挂起」:宿主 Promise **永不 resolve** 时 `runMain` 必须已经返回
  //     paused 且帧保留(若驱动忙等到底,本检查会超时而不是通过)。
  //   · v129.14 / v129.14b 锁死 v1.22 能力线(ADR-031 §5):tree 对**同步宿主**真实执行,
  //     只在端口真的返回未决 Promise 的**调用点** M4021。若回退成 v1.21 的声明位
  //     blanket 拒绝,这两条必须变红(前者 exit 101/M4021;后者的调用点 span 与新文本
  //     断言失效)。
  //   任何一条都不得为了变绿而删除断言或删除本节。
  const dir129 = path.join(TMP, 'v129');
  fs.mkdirSync(dir129, { recursive: true });
  const p129 = (n) => path.join(dir129, n);
  // fs.writeFileSync(..., 'utf8') 无 BOM(BOM → M1001);临时 .ming 全部落在 TMP 下,收尾随 TMP 清理。
  const w129 = (n, lines) => { const f = p129(n); fs.writeFileSync(f, lines.join('\n'), 'utf8'); return f; };
  const errLines129 = (r) => (r.stderr || '').split('\n').filter((l) => l.trim());

  // 宿主驱动直调:bin/ming.js 有入口守卫(只在被当脚本直接执行时才跑 main),可安全 import;
  // loadCore() 把 Panic/CODES 等绑定就绪(driveHostLoop 的 M4022 构造依赖它们)。
  const { driveHostLoop, loadCore } = await import('../bin/ming.js');
  await loadCore();
  const { Panic, Interp } = await import('../src/interp.js');
  const HOST_FIXTURE129 = path.join(ROOT, 'tests', 'fixtures', 'host_basic.mjs');
  const hostMod129 = await import('./fixtures/host_basic.mjs');
  const hostBasic129 = hostMod129.default;

  // 进程内解释器工厂:noWasm(宿主程序不进 wasm 分层;真挂起走 VM 字节码)、capture(取 stdout)。
  const mkIt129 = (res, ports, extra = {}) => new VMInterp(res, {
    capture: true, maxMs: Infinity, maxSteps: Infinity, noWasm: true, hostPorts: ports, ...extra,
  });
  const runCheck129 = (srcPath) => new Checker(srcPath).run();
  const catch129 = async (fn) => { try { return { ok: true, value: await fn() }; } catch (e) { return { ok: false, err: e }; } };
  // 手动端口表:每个端口返回未决 Promise,resolve 由测试侧按 valOf 驱动(单挂起点 ⇒ 至多一个未决)。
  const manualPorts129 = (names, valOf) => {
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
  const driveManual129 = async (it, mp) => {
    const pauses = [];
    let res = it.runMain([]);
    while (res && res.paused) {
      pauses.push(res.reason);
      const p = mp.pending.shift();
      if (!p) throw new Error('v129 内部:端口 ' + res.reason.fn + ' 没有待 resolve 的挂起');
      p.resolve(mp.valOf(p.port, p.args));
      res = it.resumeWith(await it.pendingPromise, res.reason.reqId);
    }
    return { res, pauses };
  };

  // ---- v129.1 真挂起:未决 Promise → runMain 已返回 + 帧保留 ----
  const pTickOne129 = w129('host_tick_one.ming', [
    'host fn tick(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await tick(1);',
    '    print(str(a));',
    '    return 0;',
    '}',
    '',
  ]);
  const resTickOne129 = runCheck129(pTickOne129);
  hostMod129.reset();
  const it1 = mkIt129(resTickOne129, hostBasic129);
  const r1 = await catch129(async () => it1.runMain([]));
  check('v129.1:真挂起 —— 宿主端口返回**永不 resolve** 的 Promise 时 runMain **已返回**(不是忙等):paused=true、reason.kind=host-await、fn=tick、reqId=1、args=[1]、span 与 Ming 调用栈(首帧 main)齐备;frames.length>0(帧保留)、实例仍处于暂停态、未决句柄在;宿主侧 tick 调用**恰好 1 次**且实参 [1]',
    resTickOne129.diags.filter((d) => d.severity === 'error').length === 0
    && r1.ok && r1.value && r1.value.paused === true
    && r1.value.reason && r1.value.reason.kind === 'host-await'
    && r1.value.reason.fn === 'tick' && r1.value.reason.reqId === 1
    && JSON.stringify(r1.value.reason.args) === '[1]'
    && !!r1.value.reason.span
    && Array.isArray(r1.value.reason.stack) && r1.value.reason.stack.length >= 1
    && r1.value.reason.stack[0].name === 'main'
    && it1.frames.length > 0 && it1.paused === true && it1.hostPendings.size > 0
    && hostMod129.callCount('tick') === 1
    && JSON.stringify(hostMod129.callArgs('tick')) === '[[1]]',
    'err=' + (r1.ok ? 'none' : (r1.err?.code ?? String(r1.err)))
    + ' paused=' + (r1.ok ? r1.value?.paused : 'n/a')
    + ' kind=' + (r1.ok ? r1.value?.reason?.kind : 'n/a')
    + ' fn=' + (r1.ok ? r1.value?.reason?.fn : 'n/a')
    + ' reqId=' + (r1.ok ? r1.value?.reason?.reqId : 'n/a')
    + ' args=' + (r1.ok ? JSON.stringify(r1.value?.reason?.args) : 'n/a')
    + ' frames=' + it1.frames.length + ' calls=' + hostMod129.callCount('tick'));

  // ---- v129.2 真恢复:输出与「宿主同步返回 v」逐字一致 ----
  const pTickTwo129 = w129('host_tick_two.ming', [
    'host fn tick(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await tick(1);',
    '    let b = await tick(2);',
    '    print(str(a + b));',
    '    return 0;',
    '}',
    '',
  ]);
  const resTickTwo129 = runCheck129(pTickTwo129);
  const mp2 = manualPorts129(['tick'], (port, args) => args[0] * 10);
  const it2a = mkIt129(resTickTwo129, mp2.ports);
  const async2 = await catch129(() => driveManual129(it2a, mp2));
  const out2a = it2a.flushCaptured();
  const syncCalls2 = [];
  const it2b = mkIt129(resTickTwo129, { tick: (args) => { syncCalls2.push(args.slice()); return args[0] * 10; } });
  const sync2 = await catch129(async () => it2b.runMain([]));
  const out2b = it2b.flushCaptured();
  check('v129.2:真恢复 —— 同一程序:异步腿(宿主返回未决 Promise,逐次 resumeWith(10)/resumeWith(20))与同步腿(宿主直接返回 10/20)**stdout 逐字相同**("30\\n")、exitCode 同为 0、返回值同为 30;同步腿不产生任何挂起(宿主被调用 2 次)',
    resTickTwo129.diags.filter((d) => d.severity === 'error').length === 0
    && async2.ok && async2.value.res && async2.value.res.paused === false && async2.value.res.exitCode === 0
    && async2.value.pauses.length === 2
    && out2a === '30\n'
    && sync2.ok && sync2.value.exitCode === 0 && out2b === '30\n'
    && out2a === out2b
    && async2.value.res.value && async2.value.res.value.v === 0
    && sync2.value.value && sync2.value.value.v === 0
    && syncCalls2.length === 2,
    'async=' + (async2.ok ? JSON.stringify(out2a) + '/exit' + async2.value.res.exitCode + '/pauses' + async2.value.pauses.length : (async2.err?.code ?? String(async2.err)))
    + ' sync=' + (sync2.ok ? JSON.stringify(out2b) + '/exit' + sync2.value.exitCode : (sync2.err?.code ?? String(sync2.err)))
    + ' same=' + (out2a === out2b) + ' syncCalls=' + syncCalls2.length);

  // ---- v129.3 多轮挂起:同一程序挂起 ≥3 次仍正确 ----
  const pTickThree129 = w129('host_tick_three.ming', [
    'host fn tick(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await tick(1);',
    '    let b = await tick(2);',
    '    let c = await tick(3);',
    '    print(str(a + b + c));',
    '    return 0;',
    '}',
    '',
  ]);
  hostMod129.reset();
  const it3 = mkIt129(runCheck129(pTickThree129), hostBasic129);
  const drives3 = await catch129(async () => {
    const pauses = [];
    let res = it3.runMain([]);
    while (res && res.paused) {
      pauses.push(res.reason);
      const p = hostMod129.takePending('tick');
      if (!p) throw new Error('v129.3:没有待 resolve 的 tick 挂起');
      p.resolve(p.args[0] * 10);
      res = it3.resumeWith(await it3.pendingPromise, res.reason.reqId);
    }
    return { res, pauses };
  });
  const out3 = it3.flushCaptured();
  check('v129.3:多轮挂起 —— 同一程序连续挂起 **3 次**(每次宿主 resolve 后 resumeWith 续跑)仍正确:stdout "60\\n"、exit 0、挂起次数 3、hostSuspendCount=3、宿主 tick 调用 3 次(证明不是"一次性"恢复)',
    drives3.ok && drives3.value.pauses.length === 3
    && out3 === '60\n' && drives3.value.res.exitCode === 0
    && it3.hostSuspendCount === 3 && hostMod129.callCount('tick') === 3,
    'pauses=' + (drives3.ok ? drives3.value.pauses.length : 'n/a')
    + ' out=' + JSON.stringify(out3)
    + ' exit=' + (drives3.ok ? drives3.value.res.exitCode : (drives3.err?.code ?? String(drives3.err)))
    + ' count=' + it3.hostSuspendCount + ' calls=' + hostMod129.callCount('tick'));

  // ---- v129.4 零重放:每个端口恰好 1 次 + reqId 唯一(§17.1.4 核心判据)----
  const pThreePorts129 = w129('host_three_ports.ming', [
    'host fn alpha(n: i64) -> i64;',
    'host fn beta(n: i64) -> i64;',
    'host fn gamma(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await alpha(1);',
    '    let b = await beta(2);',
    '    let c = await gamma(3);',
    '    print(str(a + b + c));',
    '    return 0;',
    '}',
    '',
  ]);
  const mp4 = manualPorts129(['alpha', 'beta', 'gamma'], (port, args) => args[0] * 10);
  const it4 = mkIt129(runCheck129(pThreePorts129), mp4.ports);
  const drives4 = await catch129(() => driveManual129(it4, mp4));
  const out4 = it4.flushCaptured();
  const req4 = drives4.ok ? drives4.value.pauses.map((x) => x.reqId) : [];
  check('v129.4:零重放 —— 三个端口各被 await 1 次:宿主侧 alpha/beta/gamma 调用计数**恰好各 1**(重放会变 2)、reqId 序列 [1,2,3] 严格递增且**无重复**(Set 大小 3);stdout "60\\n"/exit 0。**若 OP.AWAIT 退化成"回退 ip 重执行 CALL",本断言必须变红**',
    drives4.ok && drives4.value.pauses.length === 3 && out4 === '60\n' && drives4.value.res.exitCode === 0
    && mp4.calls.alpha?.length === 1 && mp4.calls.beta?.length === 1 && mp4.calls.gamma?.length === 1
    && JSON.stringify(req4) === '[1,2,3]' && new Set(req4).size === 3,
    'out=' + JSON.stringify(out4)
    + ' calls=' + JSON.stringify({ alpha: mp4.calls.alpha?.length ?? 0, beta: mp4.calls.beta?.length ?? 0, gamma: mp4.calls.gamma?.length ?? 0 })
    + ' reqIds=' + JSON.stringify(req4) + ' unique=' + new Set(req4).size
    + (drives4.ok ? '' : ' err=' + (drives4.err?.code ?? String(drives4.err))));

  // ---- v129.5 M4020:注入 maxHostSuspends=3 + 每次都 resolve → 第 4 次挂起被拒 ----
  // ADR-030 §5.7/§10.2:"宿主永不 resolve"不可达(挂起后不再执行,没有第二次挂起可计数);
  // 上限**可注入**(测试面,不是用户旗标)。判据 = 第 4 次进入挂起时 M4020。
  const pFour129 = w129('host_four_awaits.ming', [
    'host fn tick(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await tick(1);',
    '    let b = await tick(2);',
    '    let c = await tick(3);',
    '    let d = await tick(4);',
    '    print(str(a + b + c + d));',
    '    return 0;',
    '}',
    '',
  ]);
  hostMod129.reset();
  const it5 = mkIt129(runCheck129(pFour129), hostBasic129, { maxHostSuspends: 3 });
  let pauses5 = 0, err5 = null;
  try {
    let res = it5.runMain([]);
    while (res && res.paused) {
      pauses5++;
      const p = hostMod129.takePending('tick');
      if (!p) throw new Error('v129.5:没有待 resolve 的 tick 挂起');
      p.resolve(p.args[0] * 10);
      res = it5.resumeWith(await it5.pendingPromise, res.reason.reqId);
    }
  } catch (e) { err5 = e; }
  const out5 = it5.flushCaptured();
  check('v129.5:M4020 —— 注入 maxHostSuspends=3 且宿主**每次都 resolve**:前 3 次挂起正常,第 4 次挂起被上限拒绝 → 引擎上抛 M4020,消息逐字「挂起次数超过上限(>3):宿主端口未解析 future;请检查宿主实现是否总会 resolve」;hostSuspendCount=4、已返回的暂停态 3、无输出(失败不是静默 exit 0)',
    err5 instanceof Panic && err5.code === 'M4020'
    && err5.message.includes('挂起次数超过上限(>3):宿主端口未解析 future;请检查宿主实现是否总会 resolve')
    && pauses5 === 3 && it5.hostSuspendCount === 4 && hostMod129.callCount('tick') === 4 && out5 === '',
    'err=' + (err5 ? (err5.code ?? String(err5)) : '无(静默)')
    + ' msg=' + JSON.stringify(err5?.message ?? '')
    + ' pauses=' + pauses5 + ' count=' + it5.hostSuspendCount + ' calls=' + hostMod129.callCount('tick') + ' out=' + JSON.stringify(out5));

  // v129.5b:默认上限走**真实 CLI**(exit 101)。maxHostSuspends 只在测试面可注入(ADR-030 §5.7),
  // 所以 CLI 侧用默认 100000:程序循环 100001 次 await 一个"每次都 resolve"的微任务端口,
  // 第 100001 次挂起被拒 → M4020 / exit 101(实测 ~0.25s;不是"宿主永不 resolve"那种活锁等待)。
  const pLimitLoop129 = w129('host_suspend_limit_cli.ming', [
    'host fn fast(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let mut i = 0;',
    '    let mut s = 0;',
    '    while i < 100001 {',
    '        s += await fast(i);',
    '        i += 1;',
    '    }',
    '    print(str(s));',
    '    return 0;',
    '}',
    '',
  ]);
  const r5b = runMing(['run', pLimitLoop129, '--host', HOST_FIXTURE129]);
  check('v129.5b:M4020 默认上限走真实 CLI —— 程序 100001 次 await 每次都 resolve 的端口:第 100001 次挂起被默认上限(100000)拒绝 → **exit 101**、stdout 空、stderr 逐字含「M4020[host-suspend-limit]: 挂起次数超过上限(>100000):宿主端口未解析 future;请检查宿主实现是否总会 resolve」',
    r5b.code === 101 && r5b.stdout === ''
    && r5b.stderr.includes('M4020[host-suspend-limit]')
    && r5b.stderr.includes('挂起次数超过上限(>100000):宿主端口未解析 future;请检查宿主实现是否总会 resolve'),
    'code=' + r5b.code + ' out=' + JSON.stringify(r5b.stdout) + ' line=' + JSON.stringify(errLines129(r5b)[0] ?? ''));

  // ---- v129.6 M4022 四形态:同步 throw / Promise reject / undefined / 类型不符(1.5)----
  const prog4022_129 = (port) => w129('host_4022_' + port + '.ming', [
    'host fn ' + port + '(x: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let v = await ' + port + '(1);',
    '    print(str(v));',
    '    return 0;',
    '}',
    '',
  ]);
  const attempt4022_129 = async (port) => {
    hostMod129.reset();
    const it = mkIt129(runCheck129(prog4022_129(port)), hostBasic129);
    const r = await catch129(() => {
      const pre = it.runMain([]);
      // reject 形态:引擎先返回挂起态,由**真实驱动**driveHostLoop 等待被拒的 Promise → M4022。
      return pre && pre.paused ? driveHostLoop(it, hostBasic129, pre) : pre;
    });
    return { r, it };
  };
  const t4022a = await attempt4022_129('boom');
  const t4022b = await attempt4022_129('reject_port');
  const t4022c = await attempt4022_129('bad_return');
  const t4022d = await attempt4022_129('bad_int');
  check('v129.6a:M4022 形态「同步 throw」 —— 宿主端口 boom 同步抛错 → Panic M4022,消息逐字含「宿主端口 boom 违反宿主协议:throw boom from host(宿主实现必须在 --host 模块内按协议返回值)」;exit 语义 = 101(panic 通道)',
    !t4022a.r.ok && t4022a.r.err instanceof Panic && t4022a.r.err.code === 'M4022'
    && t4022a.r.err.message.includes('宿主端口 boom 违反宿主协议:throw boom from host(宿主实现必须在 --host 模块内按协议返回值)'),
    'err=' + (t4022a.r.ok ? '无(静默通过)' : (t4022a.r.err?.code ?? String(t4022a.r.err))) + ' msg=' + JSON.stringify(t4022a.r.ok ? '' : t4022a.r.err?.message ?? ''));
  check('v129.6b:M4022 形态「Promise reject」 —— 宿主返回 rejected Promise:真实驱动(driveHostLoop)等待时 reject → Panic M4022,消息逐字含「宿主端口 reject_port 违反宿主协议:throw reject from host(宿主实现必须在 --host 模块内按协议返回值)」(驱动不改写消息)',
    !t4022b.r.ok && t4022b.r.err instanceof Panic && t4022b.r.err.code === 'M4022'
    && t4022b.r.err.message.includes('宿主端口 reject_port 违反宿主协议:throw reject from host(宿主实现必须在 --host 模块内按协议返回值)'),
    'err=' + (t4022b.r.ok ? '无(静默通过)' : (t4022b.r.err?.code ?? String(t4022b.r.err))) + ' msg=' + JSON.stringify(t4022b.r.ok ? '' : t4022b.r.err?.message ?? ''));
  check('v129.6c:M4022 形态「返回 undefined」 —— 声明 -> i64 却返回 undefined → Panic M4022,消息逐字含「宿主端口 bad_return 违反宿主协议:bad-return(...)」;**不得把 undefined 当值推栈**',
    !t4022c.r.ok && t4022c.r.err instanceof Panic && t4022c.r.err.code === 'M4022'
    && t4022c.r.err.message.includes('宿主端口 bad_return 违反宿主协议:bad-return(宿主实现必须在 --host 模块内按协议返回值)'),
    'err=' + (t4022c.r.ok ? '无(静默通过)' : (t4022c.r.err?.code ?? String(t4022c.r.err))) + ' msg=' + JSON.stringify(t4022c.r.ok ? '' : t4022c.r.err?.message ?? ''));
  check('v129.6d:M4022 形态「返回类型不符」 —— 声明 -> i64 却返回 1.5(非安全整数)→ Panic M4022,消息逐字含「宿主端口 bad_int 违反宿主协议:bad-int(...)」',
    !t4022d.r.ok && t4022d.r.err instanceof Panic && t4022d.r.err.code === 'M4022'
    && t4022d.r.err.message.includes('宿主端口 bad_int 违反宿主协议:bad-int(宿主实现必须在 --host 模块内按协议返回值)'),
    'err=' + (t4022d.r.ok ? '无(静默通过)' : (t4022d.r.err?.code ?? String(t4022d.r.err))) + ' msg=' + JSON.stringify(t4022d.r.ok ? '' : t4022d.r.err?.message ?? ''));

  // ---- v129.7 M4023 **已退役**(v1.23 多挂起点):同一形态现在**两个未决并存合法** ----
  // v1.21 断言「hang 未决期间调 tick → M4023 拒绝、tick 调用计数 0」;v1.23 解除了单未决限制
  // (plan §19),M4023 退役(码号保留不复用)。本条目改为锁**退役事实**:
  // 两个端口**各被派发一次**(不再被拒),程序在第一个 await 处挂起。
  // ⚠ 若把单未决限制加回来,M4023 会重新发射 → 本条必须变红。
  const pTwoPending129 = w129('host_two_pending.ming', [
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
  hostMod129.reset();
  const it7 = mkIt129(runCheck129(pTwoPending129), hostBasic129);
  const r7 = await catch129(async () => it7.runMain([]));
  check('v129.7:M4023 **已退役**(v1.23 多挂起点)—— 同一形态(hang 未决期间调用 tick)现在**合法**:两个端口各被派发**恰一次**(hang=1、tick=1),程序在第一个 await 处挂起(runMain 返回 paused 且 reason.reqId 指向 hang),**不得**再抛 M4023;本条锁死"单未决限制已解除"这一事实,若把限制加回来则必红',
    r7.ok === true && r7.value && r7.value.paused === true
    && r7.value.reason && r7.value.reason.kind === 'host-await' && r7.value.reason.fn === 'hang'
    && hostMod129.callCount('hang') === 1 && hostMod129.callCount('tick') === 1,
    'paused=' + (r7.ok ? JSON.stringify(r7.value && r7.value.paused) : 'throw') + ' fn=' + (r7.ok ? JSON.stringify(r7.value?.reason?.fn) : (r7.err?.code ?? String(r7.err)))
    + ' hangCalls=' + hostMod129.callCount('hang') + ' tickCalls=' + hostMod129.callCount('tick'));

  // ---- v129.8 M4024 嵌套 driver 内挂起 ----
  // 诚实登记(实测):plan §17.5 举的**字面形态** `v.map((x) => await port(x))` 在 check 期
  // 就被 M3002 拒绝 —— lambda 的 fn 类型是**无效果**的 `(T) -> U`,带 host/async 效果的
  // 闭包不能当 HOF 回调。所以该字面形态**到不了** M4024;M4024 的可达形态 = 方法体
  // (tree 求值)里调用的函数成为嵌套 driver(ADR-028 §3.3 B2 禁区),即 v129.8b。
  const pHof129 = w129('host_hof_literal.ming', [
    'host fn tick(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let v = [1, 2, 3];',
    '    let r = v.map((x) => await tick(x));',
    '    print(str(r.len()));',
    '    return 0;',
    '}',
    '',
  ]);
  const resHof129 = runCheck129(pHof129);
  const hofErrs129 = resHof129.diags.filter((d) => d.severity === 'error');
  check('v129.8a:字面 HOF 形态不可达(如实登记,不写假 check)—— `v.map((x) => await tick(x))` 在 **check 期**即 M3002 拒绝(lambda 的 fn 类型无效果,带 host/async 效果的闭包不能当 HOF 回调;消息含「map 需要」),因此该形态永远到不了 M4024;可达形态见 v129.8b',
    hofErrs129.length > 0
    && hofErrs129.some((d) => d.code === 'M3002' && d.message.includes('map 需要'))
    && !hofErrs129.some((d) => d.code === 'M4024'),
    'errs=' + JSON.stringify(hofErrs129.map((d) => d.code)));

  const pNested129 = w129('host_nested_driver.ming', [
    'host fn tick(n: i64) -> i64;',
    '',
    'trait D { fn d(self) -> i64; }',
    'struct P { x: i64 }',
    'impl D for P {',
    '    fn d(self) -> i64 with async, host {',
    '        return helper(self.x);',
    '    }',
    '}',
    'fn helper(n: i64) -> i64 with async, host {',
    '    return await tick(n);',
    '}',
    'fn main() -> i64 with io, async, host {',
    '    let p = P { x: 1 };',
    '    print(str(p.d()));',
    '    return 0;',
    '}',
    '',
  ]);
  const resNested129 = runCheck129(pNested129);
  const it8 = mkIt129(resNested129, { tick: () => new Promise(() => {}) });
  const pre8 = await catch129(async () => it8.runMain([]));
  const post8 = await catch129(async () => it8.resumeWith(10, pre8.value.reason.reqId));
  check('v129.8b:M4024 —— await 宿主端口位于**嵌套 driver** 内(方法体(tree)调用的 helper 成为第二条 driver 链):runMain 先返回 paused(kind=host-await,pausedDriverDepth>1,帧保留);resumeWith 必须**具名上抛 M4024**(消息逐字含「宿主挂起发生在嵌套 driver 内:await 位于 HOF 回调/方法体/wasm 编组回落等 ADR-028 §3.3 禁区,v1 不可恢复」)——不是 M4001、不是静默 exit 0',
    resNested129.diags.filter((d) => d.severity === 'error').length === 0
    && pre8.ok && pre8.value.paused === true && pre8.value.reason?.kind === 'host-await'
    && it8.pausedDriverDepth > 1 && it8.frames.length > 0
    && !post8.ok && post8.err instanceof Panic && post8.err.code === 'M4024'
    && post8.err.message.includes('宿主挂起发生在嵌套 driver 内:await 位于 HOF 回调/方法体/wasm 编组回落等 ADR-028 §3.3 禁区,v1 不可恢复;请把 await 移到普通调用链上'),
    'prePaused=' + (pre8.ok ? pre8.value?.paused : (pre8.err?.code ?? String(pre8.err)))
    + ' depth=' + it8.pausedDriverDepth + ' frames=' + it8.frames.length
    + ' err=' + (post8.ok ? '无(静默 exit 0)' : (post8.err?.code ?? String(post8.err)))
    + ' msg=' + JSON.stringify(post8.ok ? '' : post8.err?.message ?? ''));

  // ---- v129.9 两层归一:注入越界 / 窄型进入算术 ----
  const pU8Print129 = w129('host_u8_print.ming', [
    'host fn status() -> u8;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let s = await status();',
    '    print(str(s));',
    '    return 0;',
    '}',
    '',
  ]);
  const it9a = mkIt129(runCheck129(pU8Print129), { status: () => new Promise(() => {}) });
  const pre9a = await catch129(async () => it9a.runMain([]));
  const inj9a = await catch129(async () => it9a.resumeWith(300, pre9a.value.reason.reqId));
  check('v129.9a:两层归一 ①注入越界 —— `host fn status() -> u8`,resumeWith(300):第二层 normBindValue 按声明位宽归一 → Panic M4002,消息逐字「整数溢出:300 超出 i8u 范围(绑定归一)」;不得把 300 当 u8 推栈',
    pre9a.ok && pre9a.value.paused === true
    && !inj9a.ok && inj9a.err instanceof Panic && inj9a.err.code === 'M4002'
    && inj9a.err.message.includes('整数溢出:300 超出 i8u 范围(绑定归一)'),
    'inj=' + (inj9a.ok ? '无(静默)' : (inj9a.err?.code ?? String(inj9a.err)))
    + ' msg=' + JSON.stringify(inj9a.ok ? '' : inj9a.err?.message ?? ''));

  const pU8Add129 = w129('host_u8_add.ming', [
    'host fn status() -> u8;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let s = await status();',
    '    let t = s + 100u8;',
    '    print(str(t));',
    '    return 0;',
    '}',
    '',
  ]);
  const it9b = mkIt129(runCheck129(pU8Add129), { status: () => new Promise(() => {}) });
  const pre9b = await catch129(async () => it9b.runMain([]));
  const inj9b = await catch129(async () => it9b.resumeWith(200, pre9b.value.reason.reqId));
  const out9b = it9b.flushCaptured();
  check('v129.9b:两层归一 ②窄型进入算术 —— 注入 200(合法 u8)后 `200 + 100u8`:注入值必须带 **u8 位宽标签**进入 fits 门 → Panic M4002「200 + 100 超出 i8u 范围」,且**无任何输出**(不是静默算成 300)。**若注释掉 src/vm.js 的 normBindValue 归一,本断言必须变红**(v129.19)',
    pre9b.ok && pre9b.value.paused === true
    && !inj9b.ok && inj9b.err instanceof Panic && inj9b.err.code === 'M4002'
    && inj9b.err.message.includes('200 + 100') && inj9b.err.message.includes('超出 i8u 范围')
    && out9b === '',
    'inj=' + (inj9b.ok ? '无(静默输出 ' + JSON.stringify(out9b) + ')' : (inj9b.err?.code ?? String(inj9b.err)))
    + ' msg=' + JSON.stringify(inj9b.ok ? '' : inj9b.err?.message ?? '') + ' out=' + JSON.stringify(out9b));

  // ---- v129.10 恢复期 panic 不吞:resumeWith 期间 panic 必须上抛/具名 ----
  const pResumePanic129 = w129('host_resume_panic.ming', [
    'host fn tick(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await tick(1);',
    '    let v = [1];',
    '    print(str(a));',
    '    return v[5];',
    '}',
    '',
  ]);
  const it10 = mkIt129(runCheck129(pResumePanic129), { tick: () => new Promise(() => {}) });
  const pre10 = await catch129(async () => it10.runMain([]));
  const post10 = await catch129(async () => it10.resumeWith(10, pre10.value.reason.reqId));
  check('v129.10:恢复期 panic 不吞 —— 注入 10 续跑后程序在 `v[5]` 越界:resumeWith 必须**同步上抛 Panic M4003**(「索引越界」),不得返回吞掉错误/静默 exit 0;上抛后实例已按恢复期展开路径清干净(frames=0、depth=0、paused=false)',
    pre10.ok && pre10.value.paused === true
    && !post10.ok && post10.err instanceof Panic && post10.err.code === 'M4003'
    && post10.err.message.includes('索引越界')
    && it10.frames.length === 0 && it10.depth === 0 && it10.paused === false,
    'err=' + (post10.ok ? '无(被吞)' : (post10.err?.code ?? String(post10.err)))
    + ' msg=' + JSON.stringify(post10.ok ? '' : post10.err?.message ?? '')
    + ' frames=' + it10.frames.length + ' depth=' + it10.depth + ' paused=' + it10.paused);

  // ---- v129.11 CLI 端到端:--host 真跑(fixture 用 setTimeout Promise)----
  const pSlow129 = w129('host_cli_slow.ming', [
    'host fn slow(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await slow(1);',
    '    let b = await slow(2);',
    '    print(str(a + b));',
    '    return 0;',
    '}',
    '',
  ]);
  const ledger129 = p129('host_ledger.txt');
  fs.rmSync(ledger129, { force: true });
  const cli11 = runMing(['run', pSlow129, '--host', HOST_FIXTURE129], { env: { MING_TEST_HOST_LEDGER: ledger129 } });
  const ledgerText129 = fs.existsSync(ledger129) ? fs.readFileSync(ledger129, 'utf8') : '';
  check('v129.11:CLI 端到端 --host 真跑 —— fixture 端口 slow 用 setTimeout(20ms) 返回 Promise:stdout "30\\n"、exit 0、stderr 空;宿主侧 ledger 证明被调用**两次**且实参为 [1]、[2](逐字 "slow\\t[1]\\nslow\\t[2]\\n")',
    cli11.code === 0 && cli11.stdout === '30\n' && cli11.stderr === ''
    && ledgerText129 === 'slow\t[1]\nslow\t[2]\n',
    'code=' + cli11.code + ' out=' + JSON.stringify(cli11.stdout) + ' err=' + JSON.stringify(errLines129(cli11)[0] ?? '')
    + ' ledger=' + JSON.stringify(ledgerText129));

  // ---- v129.12 M4019:调用未导出端口 ----
  const pMissing129 = w129('host_missing_port.ming', [
    'host fn missing_port(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let v = await missing_port(1);',
    '    print(str(v));',
    '    return 0;',
    '}',
    '',
  ]);
  const r12 = runMing(['run', pMissing129, '--host', HOST_FIXTURE129]);
  check('v129.12:M4019 —— 声明 host fn missing_port、--host 模块(fixture)不含该端口、程序调用它:exit 101,消息逐字含「M4019[host-port-missing]: 宿主未提供端口 missing_port:--host 模块未导出该函数(宿主端口必须在宿主侧实现)」',
    r12.code === 101 && r12.stderr.includes('M4019[host-port-missing]')
    && r12.stderr.includes('宿主未提供端口 missing_port:--host 模块未导出该函数(宿主端口必须在宿主侧实现)'),
    'code=' + r12.code + ' line=' + JSON.stringify(errLines129(r12)[0] ?? ''));

  // ---- v129.13 --host 模块加载失败 = CLI 输入错误 exit 1 ----
  const missingHost129 = p129('no_such_host_module.mjs');
  fs.rmSync(missingHost129, { force: true });
  const r13 = runMing(['run', pTickOne129, '--host', missingHost129]);
  check('v129.13:--host 模块加载失败 —— 路径不存在时 **exit 1**(CLI 输入错误,而不是宿主违约 101):stderr 含「--host 无法加载宿主模块」与「文件不存在」;不得把它说成 M4022',
    r13.code === 1 && r13.code !== 101
    && r13.stderr.includes('--host 无法加载宿主模块') && r13.stderr.includes('文件不存在')
    && !r13.stderr.includes('M4022'),
    'code=' + r13.code + ' line=' + JSON.stringify(errLines129(r13)[0] ?? ''));

  // ---- v129.14 tree 同步宿主真跑(能力线:静态拒绝 → 动态拒绝;v1.22 / ADR-031 §5)----
  // v1.21 的声明位 blanket 拒绝(rejectHostPortsOnTree)已删除:含 `host fn` 的程序在 tree
  // 上**真实执行**,只有端口真的返回未决 Promise 时,才在该**调用点**具名拒绝 M4021
  // (v129.14b)。本条锁「tree 不再 blanket 拒绝」:同步宿主 + --tree 必须 exit 0 且与 VM
  // 逐字一致。**这是能力线从「静态拒绝」变「动态拒绝」的回归锁:若回退成 blanket 拒绝
  // (声明位 M4021 / exit 101),本条必须变红。**
  const pSyncHost129 = w129('host_sync_tree.ming', [
    'host fn sync_now(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await sync_now(4);',
    '    print(str(a));',
    '    return 0;',
    '}',
    '',
  ]);
  const r14t = runMing(['run', pSyncHost129, '--tree', '--host', HOST_FIXTURE129]);
  const r14v = runMing(['run', pSyncHost129, '--host', HOST_FIXTURE129]);
  check('v129.14(改):tree **不再 blanket 拒绝** —— `--tree` 跑「同步宿主」的含 `host fn` 程序(fixture 的 sync_now 同步返回 4*10):**真实执行**,stdout "40\\n"、exit 0、stderr 空,且与 VM 腿 stdout/exit **逐字一致**;stderr 不含 M4021。⚠ 能力线回归锁:若回退成 v1.21 的「声明了 host fn 就拒绝」,本条必须变红(M4021 / exit 101)',
    r14t.code === 0 && r14t.stdout === '40\n' && r14t.stderr === ''
    && r14t.code === r14v.code && r14t.stdout === r14v.stdout && r14v.code === 0
    && !r14t.stderr.includes('M4021'),
    'tree code=' + r14t.code + ' out=' + JSON.stringify(r14t.stdout)
    + ' | vm code=' + r14v.code + ' out=' + JSON.stringify(r14v.stdout)
    + ' | treeErr=' + JSON.stringify(errLines129(r14t)[0] ?? ''));

  // ---- v129.14b tree 遇 thenable → **真挂起**(v1.26.0:ADR-033 §8,M4021 退役)----
  // 能力线**翻转**:v1.22–v1.25 的 tree 在端口返回 thenable 时具名拒绝 M4021(exit 101);
  // v1.26.0 生成器化后 tree **真挂起**,把挂起请求交给驱动 —— 形状与 VM 的 pauseReason
  // 逐字同构(ADR-033 §2 S1:同字段名 / 同 kind / 同 stack)。
  // ⚠ 断言口径换成**引擎内**(不经 CLI):永不 resolve 的端口跑 CLI 在 tree 上等于"无诊断
  // 挂起"(与 VM 同一语义:--max-ms 在挂起期不推进),子进程会挂到超时,断言永远看不见东西。
  // 故这里直调 `new Interp(...)`:先断言 paused + reason 四件套 + 帧保留,再注入 40 收尾。
  {
    const chk14b = runCheck129(pTickOne129);
    const calls14b = [];
    let resolve14b = null;
    const ports14b = {
      tick: (a) => { calls14b.push(a.slice()); return new Promise((r) => { resolve14b = r; }); },
    };
    const it14b = new Interp(chk14b, { capture: true, maxMs: Infinity, maxSteps: Infinity, hostPorts: ports14b });
    const r14b0 = it14b.runMain([]);
    const reason14b = r14b0?.reason ?? null;
    const reasonOk14b = !!(r14b0 && r14b0.paused === true && reason14b
      && reason14b.kind === 'host-await' && reason14b.fn === 'tick'
      && typeof reason14b.reqId === 'number' && reason14b.reqId >= 1
      && JSON.stringify(reason14b.args) === '[1]'
      && reason14b.span && Number.isFinite(reason14b.span.line) && Number.isFinite(reason14b.span.col)
      && Array.isArray(reason14b.stack) && reason14b.stack.some((f) => f.name === 'main'));
    resolve14b(40);
    const r14b1 = it14b.resumeWith(40, reason14b?.reqId);
    const out14b = it14b.flushCaptured();
    check('v129.14b:tree 遇 **thenable 宿主** → **真挂起**(v1.26.0 ADR-033 §8:M4021 退役) —— pTickOne129(tick 返回未决 Promise)在 tree 上:runMain **已返回**(不是忙等)且 paused=true、reason 四件套齐备(kind=host-await / fn=tick / reqId≥1 / args=[1] / span 指向 await / stack 含 main 帧)、宿主被调用**恰 1 次**;驱动注入 40 后 main 完成、输出 "40\\n"、exit 0。**M4021 不得出现**;CLI 面(spawn)由 **v129.14c** 单独钉住。⚠ 这条与 v129.14/v129.14c 一起构成能力线回归锁:若回退成 M4021/blanket 拒绝,本断言必红',
      reasonOk14b
      && calls14b.length === 1
      && r14b1 && r14b1.paused !== true && r14b1.exitCode === 0
      && out14b === '40\n'
      && it14b.callStack.length === 0,
      'paused=' + JSON.stringify(r14b0?.paused) + ' reason=' + JSON.stringify(reason14b && {
        kind: reason14b.kind, fn: reason14b.fn, reqId: reason14b.reqId, args: reason14b.args,
        span: reason14b.span && (reason14b.span.line + ':' + reason14b.span.col),
        stack: (reason14b.stack ?? []).map((f) => f.name),
      }) + ' calls=' + calls14b.length
      + ' resume=' + JSON.stringify({ paused: r14b1?.paused, exit: r14b1?.exitCode })
      + ' out=' + JSON.stringify(out14b));
  }

  // ---- v129.14c CLI 面(spawn):同一程序 `--tree` 真挂起,不再 exit 101 ----
  // v1.26.0 生成器化最直接的**端到端**证据:走 CLI(bin 的 driveHostLoop 零改动)+ 一个
  // 会 resolve 的宿主端口 → tree 腿 exit 0、stdout "40\\n"、stderr 空、无 M4021。
  {
    const hResolve129 = path.join(dir129, 'host_tick_resolve.mjs');
    fs.writeFileSync(hResolve129, 'export default { tick: (a) => Promise.resolve(a[0] * 40) };\n', 'utf8');
    const r14c = runMing(['run', pTickOne129, '--tree', '--host', hResolve129]);
    const r14cVm = runMing(['run', pTickOne129, '--host', hResolve129]);
    check('v129.14c:【CLI 面 · 真挂起】同一程序(\`await tick(1)\`)经 CLI 在 tree 上**真挂起并恢复**:exit 0、stdout "40\\n"、stderr 空,且与默认(VM)腿逐字相同;**不得**出现 M4021 / exit 101。这条补上 v129.14b 标题原先声称却未断言的 spawn 面(独立审查 MINOR-4)',
      r14c.code === 0 && r14c.stdout === '40\n' && r14c.stderr === ''
      && !r14c.stderr.includes('M4021')
      && r14cVm.code === 0 && r14cVm.stdout === r14c.stdout,
      'tree=' + r14c.code + '/' + JSON.stringify(r14c.stdout) + '/err=' + JSON.stringify(errLines129(r14c)[0] ?? '')
      + ' vm=' + r14cVm.code + '/' + JSON.stringify(r14cVm.stdout));
  }

  // ---- v129.15 wasm:含 host 即 strict exit 2(含"只声明不 await"形态)+ eval 回归 ----
  const r15a = runMing(['run', pTickOne129, '--strict-wasm', '--host', HOST_FIXTURE129]);
  check('v129.15a:wasm 具名拒绝 —— 含 host fn 的调用形态 `--strict-wasm` → exit 2,reason 逐字「程序含 host fn:wasm 不支持宿主端口挂起(ADR-030 §7)」(不是 eligible=0 → none → exit 0 的静默全绿)',
    r15a.code === 2 && r15a.stderr.includes('程序含 host fn:wasm 不支持宿主端口挂起(ADR-030 §7)'),
    'code=' + r15a.code + ' line=' + JSON.stringify(errLines129(r15a)[0] ?? ''));
  const pDeclOnly129 = w129('host_decl_only.ming', [
    'host fn tick(n: i64) -> i64;',
    '',
    'fn main() -> i64 with io {',
    '    print("x");',
    '    return 0;',
    '}',
    '',
  ]);
  const chkDeclOnly129 = runMing(['check', pDeclOnly129]);
  const r15b = runMing(['run', pDeclOnly129, '--strict-wasm']);
  check('v129.15b:wasm 判定位 = **声明位**(不是"是否被调用")—— 含 `host fn tick` 但 main **不调用/不 await** 的程序:check exit 0(合法程序),`--strict-wasm` 仍 exit 2 + 同一 reason(命中度只看 HostFnDecl;ADR-030 §7.2 的缺口已补)',
    chkDeclOnly129.code === 0
    && r15b.code === 2
    && r15b.stderr.includes('程序含 host fn:wasm 不支持宿主端口挂起(ADR-030 §7)'),
    'check=' + chkDeclOnly129.code + ' code=' + r15b.code + ' line=' + JSON.stringify(errLines129(r15b)[0] ?? ''));
  const pEval129 = w129('strict_eval_regress.ming', [
    'fn main() with io, eval {',
    '    match eval("fn main() with io { print(\\"hi\\"); }") {',
    '        Ok(s) => print("OK:" + s),',
    '        Err(e) => print("ERR:" + e),',
    '    }',
    '}',
    '',
  ]);
  const r15c = runMing(['run', pEval129, '--strict-wasm']);
  check('v129.15c:eval 回归(§72.13 锁定,不得被 host 前置判定误伤)—— `with eval` 程序 `--strict-wasm` → exit 0、输出 "OK:hi\\n\\n"、stderr 空(效果级拒绝落在 none 分支,strict 不失败)',
    r15c.code === 0 && r15c.stdout === 'OK:hi\n\n' && r15c.stderr === '',
    'code=' + r15c.code + ' out=' + JSON.stringify(r15c.stdout) + ' err=' + JSON.stringify(errLines129(r15c)[0] ?? ''));

  // ---- v129.16 cc 发射期具名拒绝 ----
  const r16 = runMing(['cc', pTickOne129, '--no-run']);
  check('v129.16:ming cc 发射期具名拒绝 —— 含 host fn 的程序 exit 1,stderr 首行逐字「C1 不支持该程序形态: host fn」(沿用既有 C1 前缀,不新增码;--no-run 也在发射期拒绝)',
    r16.code === 1 && errLines129(r16)[0] === 'C1 不支持该程序形态: host fn',
    'code=' + r16.code + ' line=' + JSON.stringify(errLines129(r16)[0] ?? ''));

  // ---- v129.17 AOT:含 host 的项目 build 回退源码模式 ----
  const projHost129 = fs.mkdtempSync(path.join(TMP, 'v129-proj-'));
  fs.writeFileSync(path.join(projHost129, 'ming.toml'),
    ['[project]', 'name = "v129host"', 'version = "0.1.0"', 'entry = "main.ming"', ''].join('\n'), 'utf8');
  fs.writeFileSync(path.join(projHost129, 'main.ming'), [
    'host fn tick(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await tick(1);',
    '    print(str(a));',
    '    return 0;',
    '}',
    '',
  ].join('\n'), 'utf8');
  try {
    const b17 = runMing(['build'], { cwd: projHost129 });
    const dist17 = path.join(projHost129, 'dist');
    const files17 = fs.existsSync(dist17) ? fs.readdirSync(dist17) : [];
    check('v129.17:AOT —— 含 host fn 的项目 `ming build` 回退**源码模式**:exit 0、dist 内**无** app.bytecode.json 且**有** app.ming;stderr 点名 AOT 不可用(产物里的宿主端口无法识别,宁可不 AOT 也不让语义静默失效)',
      b17.code === 0 && files17.includes('app.ming') && !files17.includes('app.bytecode.json')
      && b17.stderr.includes('AOT 不可用') && b17.stderr.includes('源码模式'),
      'code=' + b17.code + ' files=' + JSON.stringify(files17)
      + ' err=' + JSON.stringify(errLines129(b17)[0] ?? ''));
  } finally {
    try { fs.rmSync(projHost129, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
  }

  // ---- v129.18 零回归:无 host fn 的程序不发射 HOSTCALL(3 程序 + 正对照)----
  // 口径:plan §17.1.4「无 async 程序字节码仍逐字节不变」;本检查用任务允许的替代判据
  // (逐 opcode 断言不含 OP.HOSTCALL)。另加**正对照**:含 host 的程序必须真发射 HOSTCALL,
  // 否则"不含 HOSTCALL"就是恒真假检查。
  const zProgs129 = [
    ['z_print.ming', ['fn main() -> i64 with io {', '    let a = 1 + 2;', '    print(str(a));', '    return 0;', '}', '']],
    ['z_loop.ming', ['fn main() -> i64 with io {', '    let v = [1, 2, 3];', '    let mut s = 0;', '    for x in v {', '        s += x;', '    }', '    print(str(s));', '    return 0;', '}', '']],
    ['z_struct.ming', ['struct P { x: i64 }', '', 'fn main() -> i64 with io {', '    let p = P { x: 7 };', '    if p.x == 7 { print("seven"); } else { print("other"); }', '    return 0;', '}', '']],
  ];
  const codeInfo129 = (res) => {
    const c = compile(res);
    const ops = [];
    for (const f of c.functions) for (const ins of f.code ?? []) ops.push(ins[0]);
    const sha = createHash('sha256').update(JSON.stringify(c.functions.map((f) => ({ name: f.name, code: f.code })))).digest('hex');
    return { ops, sha };
  };
  let zOk129 = true;
  const zDetail129 = [];
  for (const [n, lines] of zProgs129) {
    const p = w129(n, lines);
    const r1z = runCheck129(p);
    const c1 = codeInfo129(r1z);
    const c2 = codeInfo129(runCheck129(p));
    const ok = r1z.diags.filter((d) => d.severity === 'error').length === 0
      && !c1.ops.includes(OP.HOSTCALL) && !c1.ops.includes(OP.AWAIT) && c1.sha === c2.sha;
    if (!ok) zOk129 = false;
    zDetail129.push(n + ':ops=' + c1.ops.length + ',hostcall=' + c1.ops.filter((x) => x === OP.HOSTCALL).length
      + ',await=' + c1.ops.filter((x) => x === OP.AWAIT).length + ',shaSame=' + (c1.sha === c2.sha));
  }
  const hostOps129 = codeInfo129(runCheck129(pFour129)).ops;
  const hostCallN129 = hostOps129.filter((x) => x === OP.HOSTCALL).length;
  check('v129.18:零回归 —— 3 个无 host fn 的程序(io/循环/struct+if)编译产物逐 opcode 断言**不含 OP.HOSTCALL 与 OP.AWAIT**(计划合同"无 async 程序字节码逐字节不变"的允许替代判据),且同源两次编译 sha 相同;正对照:含 host 的程序真发射 ≥4 条 HOSTCALL(证明上述"不含"不是恒真)',
    zOk129 && hostCallN129 >= 4,
    zDetail129.join(' | ') + ' || hostProgram hostcall=' + hostCallN129);

  // ---- v1.21 审查 W1/W2/W3 回归(独立审查轮发现的 fail-open,不得再退) ----
  // W1:64 位整型注入必须按**声明宽度/符号**归一。原先 hostResultToMing 硬编码
  //   V.int(r,64,true) 且 declaredSpecOfTy 对 bits=64 返回 null → 宽度/符号完全不校验;
  //   且不能只靠 normBindValue(它对"同宽同符号"早退,恰好跳过越界检查)。
  const minInt129 = (ty, hostSrc, tail) => w129('w1_' + ty + '.ming', [
    'host fn f() -> ' + ty + ';',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let v = await f();',
    '    ' + tail,
    '    return 0;',
    '}',
  ]);
  const hw1 = (src) => { const f = p129('h_w1.mjs'); fs.writeFileSync(f, src, 'utf8'); return f; };

  const fI64 = minInt129('i64', null, 'print(str(v));');
  const rI64 = runMing(['run', fI64, '--host', hw1('export default { f: () => 9223372036854775808n };')]);
  const okI64 = rI64.code !== 0 && (rI64.stderr || '').includes('M4002');

  const fU64 = minInt129('u64', null, 'print(str(v));');
  const rU64 = runMing(['run', fU64, '--host', hw1('export default { f: () => -1 };')]);
  const okU64 = rU64.code !== 0 && (rU64.stderr || '').includes('M4002');

  // 合法 u64 值 2^63 必须**不被误报**,且 +1u64 正常进位(证明按无符号归一)
  const fU64b = minInt129('u64', null, 'print(str(v + 1u64));');
  const rU64b = runMing(['run', fU64b, '--host', hw1('export default { f: () => 9223372036854775808n };')]);
  const okU64b = rU64b.code === 0 && (rU64b.stdout || '').includes('9223372036854775809');
  check('v129.20:W1 64 位整型注入按声明宽度/符号归一 —— `-> i64` 收 BigInt 2^63 → M4002;`-> u64` 收 -1 → M4002;而合法 u64 值 2^63 收下后 `+1u64` 正常进位输出 9223372036854775809(不误报)。若回退成"硬编码 64/有符号 + 跳过 64 位检查",前两条会静默通过、第三条会误报 M4002',
    okI64 && okU64 && okU64b,
    'i64_2^63=' + rI64.code + '(M4002=' + okI64 + ') u64_-1=' + rU64.code + '(M4002=' + okU64 + ') u64_2^63p1=' + rU64b.code + '/out=' + JSON.stringify((rU64b.stdout || '').trim()) + '(ok=' + okU64b + ')');

  // W3:端口查找必须是 own property —— 否则 `host fn toString()` 会沿原型链命中
  //   Object.prototype.toString,把"宿主没提供该端口"变成"调到了 JS 内置方法"
  //   并接受其返回值 = 信任边界 fail-open(M4019 判据失效)。
  const fProto = w129('w3_proto.ming', [
    'host fn toString() -> str;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let v = await toString();',
    '    print(v);',
    '    return 0;',
    '}',
  ]);
  const rProto = runMing(['run', fProto, '--host', hw1('export default {};')]);
  const okProto = rProto.code !== 0 && (rProto.stderr || '').includes('M4019');
  check('v129.21:W3 端口查找走 own property —— `host fn toString()` 而宿主默认导出 {}(未提供该端口)必须报 M4019**端口缺失**,不得沿原型链命中 Object.prototype.toString 并接受其返回值(信任边界 fail-open)。若把查找改回 `this.hostPorts[name]`,本断言变红(exit 0 且打印 [object Undefined] 一类)',
    okProto,
    'code=' + rProto.code + ' M4019=' + okProto + ' stderr=' + JSON.stringify((rProto.stderr || '').split('\n').filter((l) => l.trim())[0] || ''));

  // W2:宿主端口不可作函数值 —— 否则 checker 说合法、运行时撞合成桩(假诊断)。
  const fVal = w129('w2_value.ming', [
    'host fn tick(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let f = tick;',
    '    let v = await f(3);',
    '    print(str(v));',
    '    return 0;',
    '}',
  ]);
  const rVal = runCheck129(fVal);
  const okVal = rVal.diags.some((d) => d.code === 'M3002' && /不能作为函数值/.test(d.message || ''));
  check('v129.22:W2 宿主端口不可作函数值 —— `let f = tick;` 必须在 **check 期**报 M3002(消息含"不能作为函数值"),不得放过到运行时撞合成桩。若移除 checkIdent 的 host 拒绝分支,本断言变红(check 通过、运行时给假诊断)',
    okVal,
    'diags=' + rVal.diags.map((d) => d.code).join(',') + ' hit=' + okVal);

}


