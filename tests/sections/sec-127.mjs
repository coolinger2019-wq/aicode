secBegin('127');
{
  // 覆盖(纯内存,无端口/无监听 → PAR_GROUPS 组3):ADR-028 §7.1 门槛 4 —— B1/B2 护栏。
  //   v127.1 B1 同步内建/HOF 回调内暂停:**必须仍然失败**(ADR-028 §3.3 B1 禁区)
  //   v127.2 B2 方法体走 tree → 其内调用的函数成为嵌套 driver(失败)(ADR-028 §3.3 B2 禁区)
  //   v127.3 X7 专项:嵌套 driver 内暂停 → 具名拒绝且状态不变(frames/driverBaseStack 不变)
  //
  // ⚠ **护栏语义**:这三条锁死的是"禁区必须仍然红"。若未来 HOF 回调协议改造(B1)
  // 或方法体编译进字节码(B2) 被真正支持,前两条**必须翻转为"一致"**(且同步更新本
  // 注释与 ADR §3.3 登记)——**不得为了变绿而删除本节或删掉断言**。
  //
  // 扫描式判据(不硬编码步数):遍历 K = 1..refSteps,统计"暂停时深帧 frames>=2"的
  // 样本数与其中"恢复后输出+退出码与参考一致且无 error"的数量;两个禁区都必须
  // 深帧一致数 === 0(即全部失败),且至少采到 1 个深帧样本(否则 = 没停到深层)。
  //
  // **Y1 强化(否则判据不可证伪)**:只断言"输出/退出码不一致"无法区分
  //   (a) 诚实的具名拒绝 与 (b) 静默错值/伪成功 —— 实测把 resumePause 改成入口即
  //   `return {resumed:true,...}`(不 unwind、不拒绝),旧断言仍会全绿。因此每个
  // 深帧样本还必须逐项满足:
  //   post.nested === true / post.resumed === false / post.paused === true /
  //   post.error instanceof Error 且消息含「嵌套」或「B3」/
  //   拒绝后状态未被破坏(it.frames.length === framesAtPause);
  // 并统计 deepNamedRefusals,要求 === deepSamples(**全部**是具名拒绝,不是"有些不一致")。
  const dir127 = path.join(TMP, 'v127');
  fs.mkdirSync(dir127, { recursive: true });
  const p127 = (n) => path.join(dir127, n);
  const BASE127 = { capture: true, maxMs: Infinity, noWasm: true };
  const guardScan127 = (srcPath) => {
    const ck = new Checker(srcPath);
    const res = ck.run();
    const refIt = new VMInterp(res, { ...BASE127, maxSteps: Infinity });
    const refR = refIt.runMain([]);
    const refOut = refIt.flushCaptured();
    const refSteps = refIt.steps;
    let pausedSamples = 0, deepSamples = 0, deepConsistent = 0, deepNamedRefusals = 0;
    const deepNameSet = new Set();
    for (let K = 1; K <= refSteps; K++) {
      const it = new VMInterp(res, { ...BASE127, maxSteps: Infinity, pauseAtStep: K });
      const pre = it.runMain([]);
      if (pre.paused !== true) break;   // 程序已跑完 / 暂停点不可达
      pausedSamples++;
      const framesAtPause = it.frames.length;
      const frameNames = it.frames.map((f) => f.fn.name);
      const preOut = it.flushCaptured();
      const post = it.resumePause();
      const postOut = it.flushCaptured();
      const consistent = !post.error && preOut + postOut === refOut && post.exitCode === refR.exitCode;
      if (framesAtPause >= 2) {   // 深帧 = 暂停点落在 B1/B2 的禁区内层
        deepSamples++;
        if (consistent) deepConsistent++;
        for (const n of frameNames) deepNameSet.add(n);
        // 具名拒绝 = 四字段齐备 + 拒绝后状态未变;任何一项缺失都说明"红"不是护栏给的。
        const namedRefusal = post.nested === true
          && post.resumed === false
          && post.paused === true
          && post.error instanceof Error
          && /嵌套|B3/.test(post.error.message)
          && it.frames.length === framesAtPause;
        if (namedRefusal) deepNamedRefusals++;
      }
    }
    return {
      refOut, refExit: refR.exitCode, refSteps, pausedSamples, deepSamples, deepConsistent,
      deepNamedRefusals, deepFrameNames: [...deepNameSet],
    };
  };
  // v127.3 专用:嵌套性判据来自 pausedDriverDepth(**暂停那一刻**记录的 driver 栈深)。
  // runMain 返回时内层 driver 已 pop,当前 driverBaseStack 只剩外层,不能拿它判嵌套。
  const x7Scan127 = (srcPath) => {
    const ck = new Checker(srcPath);
    const res = ck.run();
    const refIt = new VMInterp(res, { ...BASE127, maxSteps: Infinity });
    refIt.runMain([]);
    const refSteps = refIt.steps;
    let nestedSamples = 0, nestedOk = 0;
    const bad = [];
    for (let K = 1; K <= refSteps; K++) {
      const it = new VMInterp(res, { ...BASE127, maxSteps: Infinity, pauseAtStep: K });
      const pre = it.runMain([]);
      if (pre.paused !== true) break;
      it.flushCaptured();
      const nested = it.pausedDriverDepth > 1;
      const framesAtPause = it.frames.length;
      const driverStackAtPause = it.driverBaseStack.length;
      const post = it.resumePause();
      if (!nested) continue;
      nestedSamples++;
      const ok = post.nested === true
        && post.resumed === false
        && post.paused === true
        && post.error instanceof Error
        && /嵌套|B3/.test(post.error.message)
        && it.frames.length === framesAtPause          // 状态未被破坏
        && it.driverBaseStack.length === driverStackAtPause
        && it.paused === true;                          // 仍然挂着,可诊断
      if (ok) nestedOk++;
      else bad.push('K=' + K + ' frames=' + framesAtPause + '→' + it.frames.length
        + ' drivers=' + driverStackAtPause + '→' + it.driverBaseStack.length + ' nested=' + post.nested);
    }
    return { nestedSamples, nestedOk, bad };
  };

  // ---- v127.1 B1:同步内建 / HOF 回调(vec.map)内暂停 —— 必须仍然失败 ----
  // 暂停落在 lambda 帧(深帧)时,内建迭代循环在 JS 里继续/帧与 depth 泄漏,恢复不可能
  // 与参考一致 —— 这是 ADR-028 §3.3 B1 登记边界,不是本套件的缺陷。
  // **护栏**(翻转纪律见本节头注):未来 HOF 回调协议被真正支持时,本断言必须翻转为
  // 「一致」,**不得为了变绿而删除本节/删掉断言**。
  fs.writeFileSync(p127('b1_hof.ming'), [
    'fn main() -> i64 with io {',
    '    let v = [1, 2, 3];',
    '    let w = v.map((x) => x * 2);',
    '    print(str(w.len()));',
    '    return 0;',
    '}',
    '',
  ].join('\n'), 'utf8');
  const g1 = guardScan127(p127('b1_hof.ming'));
  check('v127.1:B1 护栏(HOF 回调内暂停)**必须仍然失败** —— 扫描 K=1..refSteps,深帧样本 ≥1、全部为具名拒绝(nested/resumed/paused/error 四字段 + frames 不变),深帧一致数 === 0',
    g1.deepSamples >= 1 && g1.deepConsistent === 0 && g1.deepNamedRefusals === g1.deepSamples,
    'refOut=' + JSON.stringify(g1.refOut) + ' refExit=' + g1.refExit + ' refSteps=' + g1.refSteps
    + ' paused=' + g1.pausedSamples + ' deep=' + g1.deepSamples + ' deepConsistent=' + g1.deepConsistent
    + ' deepNamedRefusals=' + g1.deepNamedRefusals);

  // ---- v127.2 B2:方法体走 tree → 其内调用的函数成为嵌套 driver —— 必须仍然失败 ----
  // trait 方法必须用 `trait D` + `impl D for P` 形式(`impl P { fn ... }` 报 M2002);
  // 方法体由 tree 求值器执行,**方法帧从不出现在 frames 上**(实测深帧链是
  // [main, helper]——helper 在 tree 方法体的 JS 帧之下又起了一个嵌套 driver)。
  // 所以本节实际锁定的是「方法体调用路径上的嵌套 driver 必须被具名拒绝」。
  // **护栏**(翻转纪律见本节头注):未来方法体被编译进字节码时,本断言必须翻转为
  // 「一致」,**不得为了变绿而删除本节/删掉断言**。
  fs.writeFileSync(p127('b2_method.ming'), [
    'trait D { fn d(self) -> i64; }',
    'struct P { x: i64 }',
    'impl D for P { fn d(self) -> i64 { return helper(self.x); } }',
    'fn helper(n: i64) -> i64 { return n * 2; }',
    'fn main() -> i64 with io {',
    '    let p = P { x: 3 };',
    '    print(str(p.d()));',
    '    return 0;',
    '}',
    '',
  ].join('\n'), 'utf8');
  const g2 = guardScan127(p127('b2_method.ming'));
  check('v127.2:B2 护栏(方法体走 tree → 其内调用的函数成为嵌套 driver)**必须仍然失败** —— 深帧样本 ≥1、全部具名拒绝、深帧一致数 === 0,且帧链含 helper、**不含方法名 d**',
    g2.deepSamples >= 1 && g2.deepConsistent === 0 && g2.deepNamedRefusals === g2.deepSamples
    && g2.deepFrameNames.includes('helper') && !g2.deepFrameNames.includes('d'),
    'refOut=' + JSON.stringify(g2.refOut) + ' refExit=' + g2.refExit + ' refSteps=' + g2.refSteps
    + ' paused=' + g2.pausedSamples + ' deep=' + g2.deepSamples + ' deepConsistent=' + g2.deepConsistent
    + ' deepNamedRefusals=' + g2.deepNamedRefusals + ' deepFrameNames=' + g2.deepFrameNames.join(','));

  // ---- v127.3 X7 专项:嵌套 driver 内暂停 → 具名拒绝且状态不变 ----
  // 与 v127.1 同语料(HOF 回调 = 嵌套 driver:main driver 内再起 lambda driver)。
  // 对每个暂停快照 pausedDriverDepth > 1 的样本断言四字段 + frames.length 不变 +
  // driverBaseStack.length 不变;样本数必须 ≥1(否则 = 扫描根本没停到嵌套 driver)。
  const g3 = x7Scan127(p127('b1_hof.ming'));
  check('v127.3:X7 嵌套 driver 内暂停**必须具名拒绝且状态不变** —— pausedDriverDepth>1 的样本 ≥1,全部 nested/resumed/paused/error 四字段成立、frames.length 与 driverBaseStack.length 拒绝前后一致、实例仍处于暂停态',
    g3.nestedSamples >= 1 && g3.nestedOk === g3.nestedSamples,
    'nested=' + g3.nestedSamples + ' ok=' + g3.nestedOk + ' bad=' + JSON.stringify(g3.bad));
}

