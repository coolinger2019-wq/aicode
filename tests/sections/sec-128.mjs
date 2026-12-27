// ===================== 128. v1.20.0:async v1 语言面(ADR-029;plan §16)=====================
secBegin('128');
{
  // 覆盖(纯内存 + 临时目录,无端口/无监听 → PAR_GROUPS 组3):async v1 的全行为合同。
  //   语言面 = `async fn` + `await` + `with async`(硬关键字;async/await 自 v0.2 起在 RESERVED,
  //     故标识符轴零破坏面——ADR-029 §1.1);调用类型 = Future[U],`await` 解包,`with async` 第 15 效果。
  //   语义面(ADR-029 §2):v1 无真实挂起源 ⇒ 输出 ≡ 同构同步程序;tree 与 VM **都真实执行**。
  //   拒绝面(§6):wasm `--strict-wasm` → exit 2 + 具名 reason;`ming cc` → 发射期 C1;
  //     `ming build` → 回退源码模式(M4018 在产物中无法生效)。
  //   v128.1 三腿一致 | v128.2 M3058 正反 | v128.3 M3059 正反 | v128.4 M4018 63/64/65 + M4005 不遮蔽
  //   v128.5 await 非 future / Future[str]↔str | v128.6 静态挂起点集合 | v128.7 asyncFrames 复位
  //   v128.8 wasm 具名拒绝 + eval 回归(+ C 面) | v128.9 AOT 回退 | v128.10 fmt 保 async | v128.11 `?` 双引擎
  //
  // ⚠ **护栏语义(可证伪纪律,与 §126/§127 同款)**:
  //   · v128.7 锁的是 `unwindTo` 对 `asyncFrames` 的复位——**若漏复位,此断言必须变红**
  //     (第一次展开残留 61 个计数 → 第二次第 4 帧即假 M4018:fail-closed 变 fail-spurious)。
  //   · v128.10 锁的是 fmt **不得静默丢弃 `async`**(P1 数据丢失,曾实测 `fmt --write` 把
  //     `async fn` 写成 `fn` 且 exit 0)——**若去掉 fmt.js 的 async 渲染,此断言必须变红**。
  //   · v128.11 锁的是 async fn 内 `?` 的双引擎一致性(实施期实测曾 VM 41 / tree 141,
  //     `retKind` 穿透 `Future` 后修复)——**若回退 retKind 穿透,此断言必须变红**。
  //   任何一条都不得为了变绿而删除断言/删除本节(§126/§127 的翻转纪律同款)。
  const dir128 = path.join(TMP, 'v128');
  fs.mkdirSync(dir128, { recursive: true });
  const p128 = (n) => path.join(dir128, n);
  const w128 = (n, lines) => { const f = p128(n); fs.writeFileSync(f, lines.join('\n'), 'utf8'); return f; };
  // 三腿:默认(wasm 对 async 具名回落 → VM 执行)/ --no-wasm / --tree
  const LEGS128 = [[], ['--no-wasm'], ['--tree']];
  const legs128 = (p, extra = []) => LEGS128.map((f) => runMing(['run', p, ...extra, ...f]));
  const same3_128 = (rs) => rs.length === 3 && rs.every((r) => r.code === rs[0].code && r.stdout === rs[0].stdout);
  const brief128 = (rs) => rs.map((r, i) => `${['默认', '--no-wasm', '--tree'][i]}=${r.code}/${JSON.stringify(r.stdout)}`).join(' ');
  const errLines128 = (r) => (r.stderr || '').split('\n').filter((l) => l.trim());

  // ---- v128.1 三腿一致:await lift(41) → 42 ----
  const pLift128 = w128('lift.ming', [
    'async fn lift(x: i64) -> i64 with async { return x + 1; }',
    '',
    'fn main() -> i64 with io, async {',
    '    let v = await lift(41);',
    '    print(str(v));',
    '    return 0;',
    '}',
    '',
  ]);
  const lift3_128 = legs128(pLift128);
  check('v128.1:async v1 三腿一致 —— await lift(41) → "42\\n" / exit 0;默认(wasm 具名回落 → VM)/ --no-wasm / --tree 的 stdout 与 exit 逐字相同(v1 无真实挂起:输出 ≡ 同构同步程序)',
    same3_128(lift3_128) && lift3_128.every((r) => r.code === 0) && lift3_128[0].stdout === '42\n',
    brief128(lift3_128));

  // ---- v128.2 M3058[async-sync-mix] 反例 + 正例 ----
  // 反例:async fn 内调带 sync 效果的函数 → 编译期 error(不是运行时 panic:run exit 1,非 101)
  const pMixNeg128 = w128('m3058_neg.ming', [
    'fn s() -> i64 with sync { return 1; }',
    '',
    'async fn bad() -> i64 with async {',
    '    return s();',
    '}',
    '',
    'fn main() -> i64 with io, async { return await bad(); }',
    '',
  ]);
  const mixChk128 = runMing(['check', pMixNeg128]);
  const mixRun128 = runMing(['run', pMixNeg128]);
  check('v128.2:M3058[async-sync-mix] 反例 —— async fn 内调带 sync 效果的函数:check exit 1 且消息逐字含「async 函数内不得调用带 sync 效果的函数」与「v1 不组合」;run exit 1(编译期门禁,不是运行时 panic)',
    mixChk128.code === 1
    && mixChk128.stderr.includes('M3058[async-sync-mix]')
    && mixChk128.stderr.includes('async 函数内不得调用带 sync 效果的函数')
    && mixChk128.stderr.includes('v1 不组合')
    && mixChk128.stderr.includes('async 函数内不得调用带 sync 效果的函数:async 与 sync 是两套模型,v1 不组合;并行请用 spawn,或把异步边界放在进程外')
    && mixRun128.code === 1,
    'check=' + mixChk128.code + ' run=' + mixRun128.code + ' line=' + JSON.stringify(errLines128(mixChk128)[0] ?? ''));

  // 正例①:非 async 函数调 sync(同步面自身合法,门禁只认 async 上下文)
  // 正例②:async fn 内调**非** sync 的普通函数(不得误报)
  const pSyncPos128 = w128('m3058_pos_sync.ming', [
    'fn s() -> i64 with sync { return 1; }',
    '',
    'fn main() -> i64 with io, sync {',
    '    print(str(s()));',
    '    return 0;',
    '}',
    '',
  ]);
  const pAsyncPos128 = w128('m3058_pos_async.ming', [
    'fn helper(x: i64) -> i64 { return x * 2; }',
    '',
    'async fn lift(x: i64) -> i64 with async {',
    '    return helper(x) + 1;',
    '}',
    '',
    'fn main() -> i64 with io, async {',
    '    print(str(await lift(20)));',
    '    return 0;',
    '}',
    '',
  ]);
  const syncPos128 = runMing(['run', pSyncPos128]);
  const asyncPos128 = runMing(['run', pAsyncPos128]);
  check('v128.2b:M3058 正例 —— 非 async 函数调 sync 不发射 M3058("1\\n" / exit 0);async fn 内调非 sync 的普通函数也不误报("41\\n" / exit 0)',
    syncPos128.code === 0 && syncPos128.stdout === '1\n' && !syncPos128.stderr.includes('M3058')
    && asyncPos128.code === 0 && asyncPos128.stdout === '41\n' && !asyncPos128.stderr.includes('M3058'),
    'sync=' + syncPos128.code + '/' + JSON.stringify(syncPos128.stdout) + ' async=' + asyncPos128.code + '/' + JSON.stringify(asyncPos128.stdout));

  // ---- v128.3 M3059[async-blocking-net] 反例 + 正例 ----
  const pNetNeg128 = w128('m3059_neg.ming', [
    'use std.net;',
    '',
    'async fn bad() -> i64 with async, net {',
    '    let _r = net.http_get("http://127.0.0.1:1/");',
    '    return 0;',
    '}',
    '',
    'fn main() -> i64 with io, async, net { await bad(); return 0; }',
    '',
  ]);
  const netChk128 = runMing(['check', pNetNeg128]);
  const netRun128 = runMing(['run', pNetNeg128]);
  check('v128.3:M3059[async-blocking-net] 反例 —— async fn 内调 net.http_get:check exit 1,消息逐字含「async 函数内不得调用阻塞 net」并点名被调函数 net.http_get;且与效果声明无关(with net 不合法化该调用,无 M3029 双报)',
    netChk128.code === 1
    && netChk128.stderr.includes('M3059[async-blocking-net]')
    && netChk128.stderr.includes('async 函数内不得调用阻塞 net:函数 net.http_get 请求阻塞 net;v1 不做 async net,请改用同步函数或把网络边界放在进程外')
    && !netChk128.stderr.includes('M3029')
    && netRun128.code === 1,
    'check=' + netChk128.code + ' run=' + netRun128.code + ' line=' + JSON.stringify(errLines128(netChk128)[0] ?? ''));

  // 正例:同一阻塞调用在**非** async 函数里 → 无 M3059(只剩既有效果门禁;不实跑连接,只 check)
  const pNetPos128 = w128('m3059_pos.ming', [
    'use std.net;',
    '',
    'fn grab() -> i64 with net {',
    '    let _r = net.http_get("http://127.0.0.1:1/");',
    '    return 0;',
    '}',
    '',
    'fn main() -> i64 with io, net { return grab(); }',
    '',
  ]);
  const netPos128 = runMing(['check', pNetPos128]);
  check('v128.3b:M3059 正例 —— 同一条阻塞 net 调用在非 async 函数里 check exit 0、无 M3059(门禁只认 async 上下文,不改既有 net 效果门禁)',
    netPos128.code === 0 && !netPos128.stderr.includes('M3059') && !netPos128.stderr.includes('M3058'),
    'code=' + netPos128.code + ' diags=' + JSON.stringify(errLines128(netPos128)));

  // ---- v128.4 M4018 协程上限:§7.4 硬门槛 63 / 64 / 65 ----
  // 判据 = 活跃 async 帧数 > 64(ADR-029 §5.3),量纲是"仍在执行中的 async 函数帧数":
  //   main 是普通 fn(不计),chain(n) 递归 n+1 层 ⇒ chain(62)=63 帧、chain(63)=64 帧、chain(64)=65 帧。
  const chain128 = (n) => w128('chain_' + n + '.ming', [
    'async fn chain(n: i64) -> i64 with async {',
    '    if n <= 0 { return 0; }',
    '    return await chain(n - 1);',
    '}',
    '',
    'fn main() -> i64 with io, async {',
    '    let v = await chain(' + n + ');',
    '    print(str(v));',
    '    return 0;',
    '}',
    '',
  ]);
  const c62_128 = legs128(chain128(62));
  const c63_128 = legs128(chain128(63));
  check('v128.4a:M4018 通过侧 —— chain(62) = 63 个活跃 async 帧、chain(63) = 64 个活跃 async 帧:两例三腿(默认/--no-wasm/--tree)都 "0\\n" + exit 0(边界是 >64,不是 >=64)',
    c62_128.every((r) => r.code === 0 && r.stdout === '0\n') && c63_128.every((r) => r.code === 0 && r.stdout === '0\n'),
    'chain62=' + brief128(c62_128) + ' chain63=' + brief128(c63_128));

  const c64vm128 = runMing(['run', chain128(64), '--no-wasm']);
  const c64tree128 = runMing(['run', chain128(64), '--tree']);
  const MSG4018_128 = '协程数量超过上限(>64):活跃 async 帧过多;请减少嵌套 await 或改用循环';
  check('v128.4b:M4018 失败侧 —— chain(64) = 65 个活跃 async 帧:VM(--no-wasm)与 --tree 两腿同为 exit 101,消息逐字含 M4018[coroutine-limit] 与「协程数量超过上限(>64):活跃 async 帧过多;请减少嵌套 await 或改用循环」(两腿同一条消息,不得漂移)',
    c64vm128.code === 101 && c64tree128.code === 101
    && c64vm128.stderr.includes('M4018[coroutine-limit]') && c64tree128.stderr.includes('M4018[coroutine-limit]')
    && c64vm128.stderr.includes(MSG4018_128) && c64tree128.stderr.includes(MSG4018_128),
    'vm=' + c64vm128.code + ' tree=' + c64tree128.code
    + ' vmLine=' + JSON.stringify(errLines128(c64vm128)[0] ?? '') + ' treeLine=' + JSON.stringify(errLines128(c64tree128)[0] ?? ''));

  // 不互相遮蔽:65 < 250 ⇒ M4018 必先于 M4005;纯 fn 递归 251 层仍走 M4005(两条判据同位置、各管一维)。
  // **默认腿不断言 M4005**:wasm 快路径是原生递归,HEAD 行为亦然(不在本次改动承诺面)。
  const pRec128 = w128('rec251.ming', [
    'fn rec(n: i64) -> i64 {',
    '    if n <= 0 { return 0; }',
    '    return rec(n - 1);',
    '}',
    '',
    'fn main() -> i64 with io {',
    '    print(str(rec(251)));',
    '    return 0;',
    '}',
    '',
  ]);
  const recNoWasm128 = runMing(['run', pRec128, '--no-wasm']);
  const recTree128 = runMing(['run', pRec128, '--tree']);
  check('v128.4c:两条判据不互相遮蔽 —— 纯 fn 递归 251 层在 --no-wasm 与 --tree 两腿都是 exit 101 + M4005「调用栈过深(>250 层递归)」(65 < 250,M4018 必先于 M4005;本形态全场无 async 帧)',
    recNoWasm128.code === 101 && recTree128.code === 101
    && recNoWasm128.stderr.includes('M4005[stack-overflow]') && recTree128.stderr.includes('M4005[stack-overflow]')
    && recNoWasm128.stderr.includes('调用栈过深(>250 层递归)') && recTree128.stderr.includes('调用栈过深(>250 层递归)')
    && !recNoWasm128.stderr.includes('M4018'),
    'noWasm=' + recNoWasm128.code + ' tree=' + recTree128.code
    + ' line=' + JSON.stringify(errLines128(recNoWasm128)[0] ?? ''));

  // ---- v128.5 await 非 future / Future[str] ↔ str ----
  const pAwait42_128 = w128('await_nonfuture.ming', [
    'fn main() -> i64 with io, async {',
    '    let v = await 42;',
    '    print(str(v));',
    '    return 0;',
    '}',
    '',
  ]);
  const a42chk128 = runMing(['check', pAwait42_128]);
  const a42run128 = runMing(['run', pAwait42_128]);
  check('v128.5a:await 非 future → M3002(复用码,不新增)—— `await 42`:check exit 1、消息逐字含「`await` 的操作数必须是 `async fn` 返回的 future」;run exit 1(编译期拒绝,不落到运行时)',
    a42chk128.code === 1
    && a42chk128.stderr.includes('M3002[mismatched-types]')
    && a42chk128.stderr.includes('`await` 的操作数必须是 `async fn` 返回的 future')
    && a42run128.code === 1,
    'check=' + a42chk128.code + ' run=' + a42run128.code + ' line=' + JSON.stringify(errLines128(a42chk128)[0] ?? ''));

  // Future 不可与普通类型 unify(ADR-029 §3.1):双向各一条 M3002。用 mut 重赋值形态让两侧
  // 都出现在诊断文本里(实测量纲逐字:目标是 <T>,值是 <U>)。
  const pFutToStr128 = w128('future_to_str.ming', [
    'async fn g() -> str with async { return "x"; }',
    '',
    'fn main() -> i64 with io, async {',
    '    let mut s = "x";',
    '    s = g();',
    '    print(s);',
    '    return 0;',
    '}',
    '',
  ]);
  const pStrToFut128 = w128('str_to_future.ming', [
    'async fn g() -> str with async { return "x"; }',
    '',
    'fn main() -> i64 with io, async {',
    '    let mut f = g();',
    '    f = "x";',
    '    print(await f);',
    '    return 0;',
    '}',
    '',
  ]);
  const f2s128 = runMing(['check', pFutToStr128]);
  const s2f128 = runMing(['check', pStrToFut128]);
  check('v128.5b:Future[str] 与 str 互赋 → 双向各一条 M3002 —— str := Future[str] 报「赋值类型不匹配:目标是 str,值是 Future[str]」;Future[str] := str 报「目标是 Future[str],值是 str」(两侧都点名 Future[str],没有隐式解包)',
    f2s128.code === 1 && f2s128.stderr.includes('M3002')
    && f2s128.stderr.includes('赋值类型不匹配:目标是 str,值是 Future[str]')
    && s2f128.code === 1 && s2f128.stderr.includes('M3002')
    && s2f128.stderr.includes('赋值类型不匹配:目标是 Future[str],值是 str'),
    'fut2str=' + f2s128.code + ' ' + JSON.stringify(errLines128(f2s128)[0] ?? '')
    + ' | str2fut=' + s2f128.code + ' ' + JSON.stringify(errLines128(s2f128)[0] ?? ''));

  // ---- v128.6 静态挂起点集合(ADR-027 §7.2.2 契约面;checker.collectSuspendPoints 进程内直调)----
  // 契约:每一处 `await` + 每个 `async fn` 的返回都计入,**与 future 是否已完成无关**(v1 全就绪
  // 也不得从集合里删点)。顺序 = 源码遍历序,不排序不哈希 ⇒ 两次调用逐元素相同。
  const pSuspend128 = w128('suspend_points.ming', [
    'async fn fetch_name(id: i64) -> str with async, io {',
    '    let n = await lookup(id);',
    '    return n;',
    '}',
    '',
    'async fn lookup(id: i64) -> str with async { return "x"; }',
    '',
    'fn main() -> i64 with io, async {',
    '    let s = await fetch_name(1);',
    '    print(s);',
    '    return 0;',
    '}',
    '',
  ]);
  const resSuspend128 = new Checker(pSuspend128).run();
  const sp1_128 = collectSuspendPoints(resSuspend128);
  const spAwait128 = sp1_128.filter((x) => x.kind === 'await').length;
  const spRet128 = sp1_128.filter((x) => x.kind === 'async-return').length;
  check('v128.6a:静态挂起点集合 —— §16.3 示例程序:2 处 await + 2 个 async-return(lookup / fetch_name,块级本地 async fn 同口径),共 4 点;程序本身 0 错误',
    resSuspend128.diags.filter((d) => d.severity === 'error').length === 0
    && sp1_128.length === 4 && spAwait128 === 2 && spRet128 === 2,
    'total=' + sp1_128.length + ' await=' + spAwait128 + ' async-return=' + spRet128
    + ' kinds=' + JSON.stringify(sp1_128.map((x) => x.kind)));

  const pNoAsync128 = w128('suspend_none.ming', [
    'fn add(a: i64, b: i64) -> i64 { return a + b; }',
    '',
    'fn main() -> i64 with io {',
    '    print(str(add(1, 2)));',
    '    return 0;',
    '}',
    '',
  ]);
  const spNone128 = collectSuspendPoints(new Checker(pNoAsync128).run());
  check('v128.6b:非 async 程序 → 挂起点集合 0 + 0(普通 fn 的返回不是挂起点;无 await 即无点)',
    spNone128.length === 0,
    'total=' + spNone128.length + ' kinds=' + JSON.stringify(spNone128.map((x) => x.kind)));

  const sp2_128 = collectSuspendPoints(resSuspend128);
  check('v128.6c:静态集合确定性 —— 同一程序两次调用结果**逐元素完全相同**(顺序 = 源码遍历序;不依赖时间/随机/哈希序)',
    JSON.stringify(sp1_128) === JSON.stringify(sp2_128),
    'len=' + sp1_128.length + '/' + sp2_128.length + ' first=' + JSON.stringify(sp1_128[0] ?? null));

  // ---- v128.7 asyncFrames 复位(C2 的回归锁)----
  // 语料:61 个活跃 async 帧后越界(chain(60) ⇒ main + chain(60..0) = 61 个 async 帧)——
  // 展开时若 asyncFrames 不复位,第一次 panic 残留 61,第二次跑到第 4 帧就 61+4 > 64 → 假 M4018。
  const pLeak128 = w128('asyncframes_reset.ming', [
    'async fn chain(n: i64) -> i64 with async {',
    '    if n <= 0 {',
    '        let v = [1];',
    '        return v[1];',
    '    }',
    '    return await chain(n - 1);',
    '}',
    '',
    'fn main() -> i64 with io, async {',
    '    let x = await chain(60);',
    '    print(str(x));',
    '    return 0;',
    '}',
    '',
  ]);
  const resLeak128 = new Checker(pLeak128).run();
  const itLeak128 = new VMInterp(resLeak128, { capture: true, maxMs: Infinity, noWasm: true, maxSteps: Infinity });
  const codesLeak128 = [];
  const msgsLeak128 = [];
  for (let i = 0; i < 2; i++) {
    try {
      itLeak128.runMain([]);
      codesLeak128.push('(无 panic)');
      msgsLeak128.push('');
    } catch (e) {
      codesLeak128.push(e?.code ?? '(非 Panic:' + String(e?.message ?? e) + ')');
      msgsLeak128.push(String(e?.message ?? ''));
    }
  }
  check('v128.7:asyncFrames 复位(C2 回归锁)—— 同一 VMInterp 实例连跑两次「61 个活跃 async 帧后 M4003 越界」:两次都必须是 M4003(第二次**不得**变 M4018),跑完 asyncFrames === 0 且 frames 归零。**若 unwindTo 漏复位 asyncFrames,此断言必须变红**',
    codesLeak128[0] === 'M4003' && codesLeak128[1] === 'M4003'
    && msgsLeak128.every((m) => m.includes('索引越界'))
    && itLeak128.asyncFrames === 0 && itLeak128.frames.length === 0 && itLeak128.depth === 0,
    'codes=' + codesLeak128.join(',') + ' asyncFrames=' + itLeak128.asyncFrames
    + ' frames=' + itLeak128.frames.length + ' depth=' + itLeak128.depth);

  // ---- v128.8 wasm 具名拒绝 + eval 回归(+ C 面)----
  const strictAsync128 = runMing(['run', pLift128, '--strict-wasm']);
  check('v128.8a:wasm 具名拒绝 —— async 程序 --strict-wasm → exit 2,stderr 逐字含「程序含 async:wasm 不支持 async v1(ADR-027 §7.4 / ADR-029 §6)」(不是 eligible=0 → none → exit 0 的静默全绿;判定按程序是否含 async,不按 eligible 计数)',
    strictAsync128.code === 2
    && strictAsync128.stderr.includes('程序含 async:wasm 不支持 async v1(ADR-027 §7.4 / ADR-029 §6)'),
    'code=' + strictAsync128.code + ' line=' + JSON.stringify(errLines128(strictAsync128)[0] ?? ''));

  // eval 回归(§72.13 锁定):with eval 的效果级拒绝 → wasm_status 'none' → strict **不失败**。
  // async 的前置判定只看 async,这条路径必须原样绿——本次改动**不得**把它带红。
  const pEval128 = w128('eval_strict.ming', [
    'fn main() with io, eval {',
    '    match eval("fn main() with io { print(\\"hi\\"); }") {',
    '        Ok(s) => print("OK:" + s),',
    '        Err(e) => print("ERR:" + e),',
    '    }',
    '}',
    '',
  ]);
  const evalStrict128 = runMing(['run', pEval128, '--strict-wasm']);
  check('v128.8b:eval 回归(§72.13 锁定)—— with eval 程序 --strict-wasm → exit 0 且输出 "OK:hi\\n\\n"(效果级拒绝落在 none 分支,不被 async 的 fallback 前置判定误伤)',
    evalStrict128.code === 0 && evalStrict128.stdout === 'OK:hi\n\n' && evalStrict128.stderr === '',
    'code=' + evalStrict128.code + ' out=' + JSON.stringify(evalStrict128.stdout) + ' err=' + JSON.stringify(errLines128(evalStrict128)[0] ?? ''));

  const nonStrict128 = runMing(['run', pLift128]);
  check('v128.8c:非 strict 的 async 程序 → exit 0、输出 "42\\n"(wasm 静默回落 VM,与既有回落纪律一致;strict 才把回落变可见失败)',
    nonStrict128.code === 0 && nonStrict128.stdout === '42\n' && nonStrict128.stderr === '',
    'code=' + nonStrict128.code + ' out=' + JSON.stringify(nonStrict128.stdout));

  // C 面(plan §16.6 第 2 条的「wasm / C 具名拒绝」):发射期即拒绝,不依赖本机 gcc。
  const ccAsync128 = runMing(['cc', pLift128, '--no-run']);
  check('v128.8d:ming cc 发射期具名拒绝 —— async 程序 exit 1,stderr 首行逐字「C1 不支持该程序形态: async fn」(沿用既有 C1 前缀,不新增码;--no-run 也在发射期拒绝)',
    ccAsync128.code === 1 && (errLines128(ccAsync128)[0] ?? '') === 'C1 不支持该程序形态: async fn',
    'code=' + ccAsync128.code + ' line=' + JSON.stringify(errLines128(ccAsync128)[0] ?? ''));

  // ---- v128.9 AOT 回退(防 M4018 在产物中失效)----
  // artifact.js 剥离 decl 且不序列化 fn.async ⇒ 产物中的 async 无法识别,M4018 失效
  // (实测 65 帧 async 链在产物里 exit 0)。故 build 走 fail-closed 源码回退,并在 stderr 点名。
  const mkproj128 = (name, lines) => {
    const dir = fs.mkdtempSync(path.join(TMP, 'v128-' + name + '-'));
    fs.writeFileSync(path.join(dir, 'ming.toml'),
      ['[project]', 'name = "' + name + '"', 'version = "0.1.0"', 'entry = "main.ming"', ''].join('\n'), 'utf8');
    fs.writeFileSync(path.join(dir, 'main.ming'), lines.join('\n'), 'utf8');
    return dir;
  };
  const projAsync128 = mkproj128('asyncbuild', [
    'async fn lift(x: i64) -> i64 with async { return x + 1; }',
    '',
    'fn main() -> i64 with io, async {',
    '    let v = await lift(41);',
    '    print(str(v));',
    '    return 0;',
    '}',
    '',
  ]);
  const projSync128 = mkproj128('syncbuild', [
    'fn main() -> i64 with io {',
    '    print("sync");',
    '    return 0;',
    '}',
    '',
  ]);
  try {
    const bAsync128 = runMing(['build'], { cwd: projAsync128 });
    const distAsync128 = path.join(projAsync128, 'dist');
    const filesAsync128 = fs.existsSync(distAsync128) ? fs.readdirSync(distAsync128) : [];
    check('v128.9a:async 项目 ming build 回退源码模式 —— exit 0、dist 内**无** app.bytecode.json 且**有** app.ming,stderr 含「M4018 在产物中无法生效」(fail-closed:宁可不 AOT,不让协程上限在产物里静默失效)',
      bAsync128.code === 0
      && !filesAsync128.includes('app.bytecode.json') && filesAsync128.includes('app.ming')
      && bAsync128.stderr.includes('M4018 在产物中无法生效'),
      'code=' + bAsync128.code + ' files=' + JSON.stringify(filesAsync128)
      + ' err=' + JSON.stringify(errLines128(bAsync128)[0] ?? ''));

    const bSync128 = runMing(['build'], { cwd: projSync128 });
    const distSync128 = path.join(projSync128, 'dist');
    const filesSync128 = fs.existsSync(distSync128) ? fs.readdirSync(distSync128) : [];
    check('v128.9b:AOT 回退是 async 专属(对照)—— 非 async 项目 build:dist 内**有** app.bytecode.json 且**无** app.ming(既有 AOT 承诺零变化)',
      bSync128.code === 0
      && filesSync128.includes('app.bytecode.json') && !filesSync128.includes('app.ming'),
      'code=' + bSync128.code + ' files=' + JSON.stringify(filesSync128));
  } finally {
    // 用完删除项目临时目录(含 .ming-cache 与 dist)
    try { fs.rmSync(projAsync128, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
    try { fs.rmSync(projSync128, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
  }

  // ---- v128.10 fmt 保 async 且幂等(P1 回归锁:曾静默丢弃 async)----
  // 4 形态 = 裸 / pub / 带契约(requires+ensures)/ 带注释(顶部 + 行尾 + 体内)。
  // 每形态三个断言:--write 后仍含 `async fn`、连跑两次 sha256 相同、fmt --check exit 0。
  const fmtShape128 = (name, lines) => {
    const f = w128(name, lines);
    const w1 = runMing(['fmt', f, '--write']);
    const h1 = createHash('sha256').update(fs.readFileSync(f)).digest('hex');
    const text1 = fs.readFileSync(f, 'utf8');
    const w2 = runMing(['fmt', f, '--write']);
    const h2 = createHash('sha256').update(fs.readFileSync(f)).digest('hex');
    const chk = runMing(['fmt', f, '--check']);
    return { w1, w2, chk, h1, h2, keeps: text1.includes('async fn '), text: text1 };
  };
  const fPlain128 = fmtShape128('fmt_plain.ming', [
    'async fn lift(x: i64) -> i64 with async { return x + 1; }',
    '',
    'fn main() -> i64 with io, async {',
    '    print(str(await lift(41)));',
    '    return 0;',
    '}',
    '',
  ]);
  check('v128.10a:fmt 保 async —— 形态「async fn」:fmt --write 仍含 `async fn`、连跑两次 sha256 相同、fmt --check exit 0(**P1 回归锁:若 fmt 去掉 async 渲染,此断言必须变红**)',
    fPlain128.w1.code === 0 && fPlain128.w2.code === 0 && fPlain128.keeps
    && fPlain128.h1 === fPlain128.h2 && fPlain128.chk.code === 0,
    'keeps=' + fPlain128.keeps + ' shaSame=' + (fPlain128.h1 === fPlain128.h2)
    + ' check=' + fPlain128.chk.code + ' text=' + JSON.stringify(fPlain128.text.split('\n')[0] ?? ''));

  const fPub128 = fmtShape128('fmt_pub.ming', [
    'pub async fn lift(x: i64) -> i64 with async { return x + 1; }',
    '',
    'fn main() -> i64 with io, async {',
    '    print(str(await lift(41)));',
    '    return 0;',
    '}',
    '',
  ]);
  check('v128.10b:fmt 保 async —— 形态「pub async fn」(async 与 pub 并列、都在 fn 之前):--write 后仍含 `async fn`、两次 sha256 相同、--check exit 0',
    fPub128.w1.code === 0 && fPub128.w2.code === 0 && fPub128.keeps
    && fPub128.h1 === fPub128.h2 && fPub128.chk.code === 0
    && fPub128.text.includes('pub async fn '),
    'keeps=' + fPub128.keeps + ' pubAsync=' + fPub128.text.includes('pub async fn ')
    + ' shaSame=' + (fPub128.h1 === fPub128.h2) + ' check=' + fPub128.chk.code);

  const fCtr128 = fmtShape128('fmt_contract.ming', [
    'async fn lift(x: i64) -> i64 with async',
    '    requires x >= 0',
    '    ensures result >= x {',
    '    return x + 1;',
    '}',
    '',
    'fn main() -> i64 with io, async {',
    '    print(str(await lift(41)));',
    '    return 0;',
    '}',
    '',
  ]);
  check('v128.10c:fmt 保 async —— 形态「带契约」(requires + ensures):--write 后仍含 `async fn` 且契约行未丢、两次 sha256 相同、--check exit 0',
    fCtr128.w1.code === 0 && fCtr128.w2.code === 0 && fCtr128.keeps
    && fCtr128.h1 === fCtr128.h2 && fCtr128.chk.code === 0
    && fCtr128.text.includes('requires x >= 0') && fCtr128.text.includes('ensures result >= x'),
    'keeps=' + fCtr128.keeps + ' ctr=' + (fCtr128.text.includes('requires') && fCtr128.text.includes('ensures'))
    + ' shaSame=' + (fCtr128.h1 === fCtr128.h2) + ' check=' + fCtr128.chk.code);

  const fCmt128 = fmtShape128('fmt_comment.ming', [
    '// 顶部注释:async 链',
    'async fn lift(x: i64) -> i64 with async { // 行尾注释',
    '    // 体内注释',
    '    return x + 1;',
    '}',
    '',
    'fn main() -> i64 with io, async {',
    '    print(str(await lift(41)));',
    '    return 0;',
    '}',
    '',
  ]);
  check('v128.10d:fmt 保 async —— 形态「带注释」(顶部 + 行尾 + 体内):--write 后仍含 `async fn` 且三条注释未丢、两次 sha256 相同、--check exit 0',
    fCmt128.w1.code === 0 && fCmt128.w2.code === 0 && fCmt128.keeps
    && fCmt128.h1 === fCmt128.h2 && fCmt128.chk.code === 0
    && fCmt128.text.includes('// 顶部注释') && fCmt128.text.includes('// 行尾注释') && fCmt128.text.includes('// 体内注释'),
    'keeps=' + fCmt128.keeps + ' cmts=' + (fCmt128.text.match(/\/\//g) ?? []).length
    + ' shaSame=' + (fCmt128.h1 === fCmt128.h2) + ' check=' + fCmt128.chk.code);

  // ---- v128.11 async fn 内 `?` 的双引擎分歧回归锁 ----
  // 实施期实测:async fn 内 `let x = v.get(0)?;` 曾 VM 41 / tree 141(早退返回值串位);
  // `retKind` 穿透 `Future` 后两腿一致。本锁的价值 = **两条腿必须逐字相同**,golden 只是附加锚。
  // Option:成功路径与 None 早退路径各一;Result:Ok 与 Err 早退各一。
  // 注:`await f(n)?` = `await (f(n)?)`(`?` 是后缀、优先级高于前缀 await)⇒ 对 future 必须写
  // `(await f(n))?`,否则合法地被 M3002 拒绝(future 不是 Option/Result)。
  const pOptQ128 = w128('qmark_option.ming', [
    'async fn at(v: Vec[i64], i: i64) -> Option[i64] with async {',
    '    let x = v.get(i)?;',
    '    return Some(x + 1);',
    '}',
    '',
    'fn main() -> i64 with io, async {',
    '    match await at([41, 141], 0) {',
    '        Some(x) => print("a=" + str(x)),',
    '        None => print("a=none"),',
    '    }',
    '    match await at([41, 141], 5) {',
    '        Some(x) => print("b=" + str(x)),',
    '        None => print("b=none"),',
    '    }',
    '    return 0;',
    '}',
    '',
  ]);
  const qOpt3_128 = legs128(pOptQ128);
  check('v128.11a:async fn 内 `?` 处理 Option —— 成功 "a=42" 与 None 早退 "b=none":VM(--no-wasm)/ --tree / 默认三腿 stdout 与 exit 逐字一致("a=42\\nb=none\\n"/0);**若回退 retKind 穿透 Future,此断言必须变红**(曾 VM 41 / tree 141)',
    same3_128(qOpt3_128) && qOpt3_128.every((r) => r.code === 0 && r.stdout === 'a=42\nb=none\n'),
    brief128(qOpt3_128));

  const pResQ128 = w128('qmark_result.ming', [
    'async fn parse(n: i64) -> Result[i64, str] with async {',
    '    if n < 0 { return Err("neg"); }',
    '    return Ok(n + 1);',
    '}',
    '',
    'async fn chain(n: i64) -> Result[i64, str] with async {',
    '    let x = (await parse(n))?;',
    '    return Ok(x * 2);',
    '}',
    '',
    'fn main() -> i64 with io, async {',
    '    match await chain(41) {',
    '        Ok(v) => print("ok=" + str(v)),',
    '        Err(e) => print("err=" + e),',
    '    }',
    '    match await chain(-1) {',
    '        Ok(v) => print("ok2=" + str(v)),',
    '        Err(e) => print("err2=" + e),',
    '    }',
    '    return 0;',
    '}',
    '',
  ]);
  const qRes3_128 = legs128(pResQ128);
  check('v128.11b:async fn 内 `?` 处理 Result —— Ok 路径 "ok=84" 与 Err 早退 "err2=neg":三腿 stdout 与 exit 逐字一致("ok=84\\nerr2=neg\\n"/0);`(await f(n))?` 的早退返回值不得串位',
    same3_128(qRes3_128) && qRes3_128.every((r) => r.code === 0 && r.stdout === 'ok=84\nerr2=neg\n'),
    brief128(qRes3_128));
}


