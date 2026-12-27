// ===================== 101. v0.91:T4.1 挂起加固机制自测(超时探针 + 未超时对照)=====================
secBegin('101');
{
  // 探针:60s 睡眠进程用 2s 超时跑 → 必超时;断言 timedOut 具名标记 + 退出码 null。
  // 本 check 能执行并通过 = "超时记为失败路径且总运行继续"的机制自证(探针仅 ~2s,不拖慢套件)。
  const probe = spawnT(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { timeout: 2000 });
  check('v101.1:超时机制——2s 超时杀 60s 睡眠探针,timedOut 具名标记 + 套件继续',
    probe.timedOut === true && probe.code === null,
    `timedOut=${probe.timedOut} code=${probe.code} stderr=${JSON.stringify(probe.stderr.slice(0, 150))}`);
  // 对照:未超时的正常子进程不受超时机制影响(退出码/输出原样)。
  const ok = spawnT(process.execPath, ['-e', 'console.log("alive")'], { timeout: 15000 });
  check('v101.2:未超时对照——正常子进程退出码/输出不受超时机制影响',
    ok.timedOut === false && ok.code === 0 && ok.stdout === 'alive\n',
    `timedOut=${ok.timedOut} code=${ok.code} stdout=${JSON.stringify(ok.stdout)}`);
}

// ===================== 103. v0.92:T5.2 C 后端 I/O 面(print 插值串 + 函数体块尾表达式)=====================
// 文件所有权:§103 = 本区全部用例(Agent A)。实现面:src/cbackend.js——emitPrintInterp/
// collectDisplaySegs/evalDisplaySeg(print 插值逐段 printf,displayStr 逐字节对齐:lit 原样/
// i64·u64 十进制/f64 ming_float_str/bool true-false;先全段求值入临时再统一输出)+ emitBlock
// opts.isBody(函数体块尾 = 返回值 return <尾>;unit 尾仅 Call 求值后丢弃;契约+块尾具名拒绝)。
// 零新增 M 码;不支持形态继续具名拒绝。cc 腿沿用 §58 hasCC 探测 + skip 口径;
// 三腿 = tree / vm(--no-wasm) / cc 实跑 stdout 逐字。既有 C 指纹(v58.11 BASE_C_SHA)零变化
// ——本区全部为"此前被拒形态"的解锁,不改任何已编译程序的发射文本(实现 diff 逐行核对)。
