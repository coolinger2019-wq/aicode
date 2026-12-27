// ===================== 126. v1.18:VM 返回式暂停点(ADR-027 §7.6.2 spike)=====================
secBegin('126');
{
  // 覆盖(纯内存,无端口/无子进程 → 任意组):
  //   v126.1 opt-in 零影响:pauseAtStep 缺省时 paused 恒 false、输出/退出码等于黄金
  //   v126.2 帧深 1 恢复闭环:暂停(帧链存活)→ resumePause → 输出+退出码逐字一致,状态干净
  //   v126.3 暂停点落在步边界:暂停已产出输出是参考前缀,steps >= K
  //   v126.4 帧深 ≥2 连续字节码链:**必须一致**(ADR-028 蹦床化已落地——此断言由
  //      "必须失败"翻转而来;若回退蹦床化,此断言必须同步回退)
  //   v126.5 重复/空恢复安全:未暂停时 resumePause 返回 resumed=false,不改状态
  //   v126.6 X2:深帧暂停 → 恢复期 panic(M4003)→ 实例被 unwindTo 展开干净
  //      (frames/depth/callStack/授权簿记全 0;若 resumePause 回退成不展开,此断言必须变红)
  const dir126 = path.join(TMP, 'v126');
  fs.mkdirSync(dir126, { recursive: true });
  const p126 = (n) => path.join(dir126, n);
  fs.writeFileSync(p126('fib.ming'), [
    'fn fib(n: i64) -> i64 {',
    '    if n < 2 {',
    '        return n;',
    '    }',
    '    return fib(n - 1) + fib(n - 2);',
    '}',
    '',
    'fn main() -> i64 with io {',
    '    let mut total = 0;',
    '    for i in 1..6 {',
    '        total += fib(i);',
    '    }',
    '    print(str(total));',
    '    return 0;',
    '}',
    '',
  ].join('\n'), 'utf8');

  const ck126 = new Checker(p126('fib.ming'));
  const res126 = ck126.run();
  const BASE126 = { capture: true, maxMs: Infinity, noWasm: true };

  // 参考路径
  const refIt = new VMInterp(res126, { ...BASE126, maxSteps: Infinity });
  const refR = refIt.runMain([]);
  const refOut = refIt.flushCaptured();
  const refSteps = refIt.steps;

  // ---- v126.1:opt-in 零影响 ----
  const offIt = new VMInterp(res126, { ...BASE126, maxSteps: Infinity });
  const offR = offIt.runMain([]);
  const offOut = offIt.flushCaptured();
  check('v126.1:返回式暂停点 opt-in —— 不给 pauseAtStep 时 paused 恒 false,输出/退出码等于黄金 "12\\n"/0',
    offIt.paused === false && offR.paused === undefined
    && offOut === '12\n' && offR.exitCode === 0 && offIt.frames.length === 0
    && offOut === refOut && offR.exitCode === refR.exitCode,
    'paused=' + offIt.paused + ' out=' + JSON.stringify(offOut) + ' exit=' + offR.exitCode + ' frames=' + offIt.frames.length);

  // ---- v126.2 帧深 1 恢复闭环 ----
  const K1 = 10; // 实测帧深 1 区间(K=1..66)
  const p1It = new VMInterp(res126, { ...BASE126, maxSteps: Infinity, pauseAtStep: K1 });
  const p1R = p1It.runMain([]);
  const p1Pre = p1It.flushCaptured();
  const p1Frames = p1It.frames.length;
  const p1Steps = p1It.steps;
  const p1Resume = p1It.resumePause();
  const p1Post = p1It.flushCaptured();
  // Y7:成功恢复后**状态必须干净**——蹦床化把帧/深度/调用栈/授权簿记都放进 driver 的
  // 数据结构;恢复成功却留下残余 = 状态已错位,下一条闭环无从谈起。
  const p1Clean = p1It.depth === 0 && p1It.callStack.length === 0 && p1It.frames.length === 0
    && p1It.fsAuthSaved.length === 0 && p1It.netAuthSaved.length === 0 && p1It.execAuthSaved.length === 0
    && p1It.fsAuth === null && p1It.netAuth === null && p1It.execAuth === null;
  check('v126.2:帧深 1 暂停→恢复闭环 —— 暂停时帧链存活(1 帧)、resumePause 后输出+退出码与参考逐字一致、状态干净(帧/深度/调用栈/授权簿记全 0)',
    p1R.paused === true && p1Frames === 1
    && p1Pre + p1Post === refOut && p1Resume.exitCode === refR.exitCode
    && p1Resume.resumed === true && p1Clean,
    'paused=' + p1R.paused + ' frames=' + p1Frames + ' out=' + JSON.stringify(p1Pre + p1Post) + ' exit=' + p1Resume.exitCode
    + ' left=' + p1It.frames.length + ' depth=' + p1It.depth + ' cs=' + p1It.callStack.length
    + ' saved=' + p1It.fsAuthSaved.length + '/' + p1It.netAuthSaved.length + '/' + p1It.execAuthSaved.length
    + ' auth=' + String(p1It.fsAuth) + '/' + String(p1It.netAuth) + '/' + String(p1It.execAuth));

  // ---- v126.3 暂停点落在步边界 ----
  check('v126.3:暂停点落在步边界 —— 已产出输出是参考前缀、steps >= K(不吞不掉)',
    refOut.startsWith(p1Pre) && p1Steps >= K1 && refSteps > K1,
    'pre=' + JSON.stringify(p1Pre) + ' steps=' + p1Steps + ' K=' + K1 + ' ref=' + refSteps);

  // ---- v126.4 帧深 ≥2 连续字节码链:**必须一致**(ADR-028 蹦床化已落地)----
  // 翻转锚:本断言原为"必须失败"(蹦床化前,外层续延住在 JS 调用栈上)——ADR-028
  // §7.2 第 3b 步把 OP.CALL 的字节码用户函数调用改为帧压入后,main 起始的连续
  // 字节码调用链任意深度可暂停/恢复,**此断言由"必须失败"翻转为"必须一致"**。
  // **若回退蹦床化,此处必须同步回退为"必须失败"**(否则 = 删除护栏,不是修绿)。
  // 仍红的护栏面(B1 HOF 回调 / B2 方法体)不在本节,见 ADR-028 §3.3 边界登记。
  const K2 = 40; // 实测帧深 3 区间
  const p2It = new VMInterp(res126, { ...BASE126, maxSteps: Infinity, pauseAtStep: K2 });
  const p2R = p2It.runMain([]);
  const p2Pre = p2It.flushCaptured();
  const p2Frames = p2It.frames.length;
  const p2Resume = p2It.resumePause();
  const p2Post = p2It.flushCaptured();
  const p2Consistent = !p2Resume.error && p2Pre + p2Post === refOut && p2Resume.exitCode === refR.exitCode;
  // Y7:与 v126.2 同口径——成功恢复后帧/深度/调用栈/授权簿记必须全部归零且活指针为 null。
  const p2Clean = p2It.depth === 0 && p2It.callStack.length === 0 && p2It.frames.length === 0
    && p2It.fsAuthSaved.length === 0 && p2It.netAuthSaved.length === 0 && p2It.execAuthSaved.length === 0
    && p2It.fsAuth === null && p2It.netAuth === null && p2It.execAuth === null;
  check('v126.4:帧深 ≥2 连续字节码链恢复必须一致(ADR-028 蹦床化已落地)—— 暂停确实发生在深帧,恢复后输出+退出码与参考逐字一致、无 error、状态干净(帧/深度/调用栈/授权簿记全 0)',
    p2R.paused === true && p2Frames >= 2 && p2Consistent
    && p2Resume.resumed === true && p2Clean,
    'paused=' + p2R.paused + ' frames=' + p2Frames + ' consistent=' + p2Consistent
    + ' err=' + (p2Resume.error ? p2Resume.error.code : 'null')
    + ' out=' + JSON.stringify(p2Pre + p2Post) + ' exit=' + p2Resume.exitCode
    + ' left=' + p2It.frames.length + ' depth=' + p2It.depth + ' cs=' + p2It.callStack.length
    + ' saved=' + p2It.fsAuthSaved.length + '/' + p2It.netAuthSaved.length + '/' + p2It.execAuthSaved.length
    + ' auth=' + String(p2It.fsAuth) + '/' + String(p2It.netAuth) + '/' + String(p2It.execAuth));

  // ---- v126.5 空恢复安全 ----
  const freshIt = new VMInterp(res126, { ...BASE126, maxSteps: Infinity });
  const empty = freshIt.resumePause();
  check('v126.5:未暂停时 resumePause 安全 —— resumed=false、paused=false,不产生副作用',
    empty.resumed === false && empty.paused === false && freshIt.frames.length === 0 && freshIt.paused === false,
    'resumed=' + empty.resumed + ' paused=' + empty.paused + ' frames=' + freshIt.frames.length);

  // ---- v126.6 X2:深帧暂停 → 恢复期 panic,实例必须被展开干净 ----
  // 语料:deep(i) 返回 v[i](v 长度 2)——i=1 正常,i=2 越界 → M4003 panic。先停在
  // deep(1) 的深帧(frames ≥ 2),恢复续跑必然走到 i=2 的越界点,panic 由 resumePause
  // 的 catch 接住并 unwindTo(driver 入口快照)展开。
  // **若 resumePause 回退成不展开(unwindTo 缺失或只截一部分),本断言必须变红**:
  // frames/depth/callStack/授权栈会停在暂停态的 N 层,实例带脏状态、不可复用。
  const p6 = p126('panic_resume.ming');
  fs.writeFileSync(p6, [
    'fn deep(n: i64) -> i64 {',
    '    let v = [1, 2];',
    '    return v[n];',
    '}',
    '',
    'fn main() -> i64 with io {',
    '    let mut t = 0;',
    '    for i in 1..6 {',
    '        t += deep(i);',
    '    }',
    '    print(str(t));',
    '    return 0;',
    '}',
    '',
  ].join('\n'), 'utf8');
  const ck6 = new Checker(p6);
  const res6 = ck6.run();
  let p6It = null, p6FramesAtPause = 0;
  for (let K = 1; ; K++) {
    const it = new VMInterp(res6, { ...BASE126, maxSteps: Infinity, pauseAtStep: K });
    const pre = it.runMain([]);
    if (pre.paused !== true) break;   // 程序已跑完(或已在越界点 panic)→ 暂停点不可达
    it.flushCaptured();
    if (it.frames.length >= 2) { p6It = it; p6FramesAtPause = it.frames.length; break; }
  }
  const p6Post = p6It ? p6It.resumePause() : null;
  const p6Err = p6Post ? p6Post.error : null;
  const p6Clean = p6It !== null
    && p6It.frames.length === 0 && p6It.depth === 0 && p6It.callStack.length === 0
    && p6It.fsAuthSaved.length === 0 && p6It.netAuthSaved.length === 0 && p6It.execAuthSaved.length === 0
    && p6It.fsAuth === null && p6It.netAuth === null && p6It.execAuth === null;
  check('v126.6:X2 深帧暂停→恢复期 panic 必须展开干净 —— M4003 越界后 frames/depth/callStack/授权簿记全 0、活指针 null、error 非空',
    p6It !== null && p6FramesAtPause >= 2 && p6Err != null && p6Err.code === 'M4003' && p6Clean,
    'deepFrames=' + p6FramesAtPause + ' err=' + (p6Err ? p6Err.code : 'null')
    + ' frames=' + (p6It ? p6It.frames.length : 'n/a') + ' depth=' + (p6It ? p6It.depth : 'n/a')
    + ' cs=' + (p6It ? p6It.callStack.length : 'n/a')
    + ' saved=' + (p6It ? [p6It.fsAuthSaved.length, p6It.netAuthSaved.length, p6It.execAuthSaved.length].join('/') : 'n/a')
    + ' auth=' + (p6It ? [String(p6It.fsAuth), String(p6It.netAuth), String(p6It.execAuth)].join('/') : 'n/a'));
}


