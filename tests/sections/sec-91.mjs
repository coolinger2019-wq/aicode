// ===================== 91. v0.83:位置/工具链面小件清账(plan §4.13.4 P1.1)=====================
secBegin('91');
// 文件所有权:§91 = 本区全部用例(Agent B)。实现面:src/interp.js(negSlow 补 span 参数 +
// N-60.1 四位点 terminate 先于熔断检查/finally 收割)+ src/lsp.js(completionFor 出口过滤
// mingLspPlaceholder 前缀候选);tests/run.mjs 本区 + §87 neg 断言解锁校准(理由化:tree
// negSlow 补 span 后四腿位置同源一致,§87 头注"位置不锁,将来修复零校准"承诺兑现,消息文本
// 逐字零校准)。全仓库 grep:取负 <unknown> 既有断言仅 §87 头注/注释/neg 分支(已解锁),
// 无其它校准点;§86 白盒直连 callClosure/callLocalFn 不经 negSlow,零适配(本区 v91.8 重锚)。
// ① 取负溢出 tree 位置缺口(plan §4.12.6 登记行):negSlow(v, span=null) 一元负号两调用点
//   接 e.span(与 compiler UN 指令 span 同源,interp.js evalExpr Unary)——四腿 panic 首行逐字。
//   发现登记(不预支,#72 候选):i32::MIN 取负 tree 静默越界(2147483648,evalExpr number
//   路径无 fits 检查)vs VM/wasm M4002 <unknown>(vm.js UN 快路径 this.negSlow(v) 无 span)
//   ——预存双引擎语义分歧,非本项回归,实现面在 vm.js(Agent A 所有权),登记架构师裁决。
// ② LSP 占位符泄漏(v0.80 审查 NOTE-2):`use x as ` 别名位回落通用列表时候选含
//   mingLspPlaceholder0(kind 9)——占位修复文本被解析成 UseDecl.alias 经 useImportsOf 登记
//   (泄漏复现条件:目标本地模块文件真实存在)。过滤落点 = completionFor 唯一出口(所有
//   列表路径汇合的去重循环),入口(parseForCompletion 占位修复机制)不动。
// ③ N-60.1(plan §5.1):M4012 先于 worker.terminate → 库/REPL 场景泄漏运行中 worker。
//   评估结论:四位点(syncSpawnAll/syncJoin/syncJoinDetailed/exitSyncScope)全在
//   src/interp.js,修复 = terminate 先于 checkTimeQuota + 两处循环 finally 收割,~20 行、
//   单文件、观察面(panic 码/消息/退出码)逐字不变 → **动手**(随版)。v91.6/v91.7 白盒:
//   worker 'exit' 事件 = terminate 证据;120s join 超时路径不可实测(等价覆盖:超时分支
//   terminate 在检查之前由 v91.7 join_detailed 1ms 形态锁定同一代码路径)。
{
  const dir91 = path.join(TMP, 'v91');
  fs.mkdirSync(dir91, { recursive: true });
  const m91 = (name, src) => { const f = path.join(dir91, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const fl91 = (r) => {
    const ls = (r.stderr ?? '').split('\n');
    return ls.find(l => l.includes(': error M4002')) ?? ls[0] ?? '';
  };
  const msg91 = (r) => {
    const m = /^(.*? error M4002\[integer-overflow\]: )(.*)$/.exec(fl91(r));
    return m ? m[2] : '(no-m4002:' + fl91(r).slice(0, 90) + ')';
  };
  const ccAvail91 = (() => {
    if (process.env.MING_CC && fs.existsSync(process.env.MING_CC)) return true;
    for (const c of ['C:/w64devkit/bin/gcc.exe', 'C:/mingw64/bin/gcc.exe', 'C:/msys64/mingw64/bin/gcc.exe', 'C:/TDM-GCC-64/bin/gcc.exe']) {
      if (fs.existsSync(c)) return true;
    }
    return spawnSync('gcc', ['--version'], { encoding: 'utf8', timeout: 15000 }).status === 0;
  })();
  // LSP 多文件公用夹具:v91.3 泄漏场景(目标文件必须真实存在)与 v91.5 as-别名正例共用
  m91('geom.ming', [
    'pub fn add(a: i64, b: i64) -> i64 { return a + b; }',
    'pub struct Pt { x: i64, y: i64 }',
    '',
  ].join('\n'));

  // ---- v91.1:取负溢出四腿(tree/VM/wasm/cc)panic 首行逐字(位置 + 消息) ----
  {
    const p = m91('f91_neg.ming', 'fn f(a: i64) -> i64 { return -a; }\nfn main() with io { print(str(f(-9223372036854775808))); }\n');
    const rW = runMing(['run', p]);               // 默认 = VM+wasm
    const rV = runMing(['run', p, '--no-wasm']);  // VM 直译
    const rT = runMing(['run', p, '--tree']);     // tree(v0.83 前首行为 <unknown>:0:0)
    const ccR = ccAvail91 ? runMing(['cc', p]) : null;
    const want = '整数取负溢出:--9223372036854775808 超出范围';
    let ok = [rW, rV, rT].every(r => r.code === 101 && msg91(r) === want)
      && fl91(rW) === fl91(rV) && fl91(rW) === fl91(rT)
      && fl91(rT).startsWith(p + ':1:30:');   // tree 位置锁定(与 compiler UN 指令 span 同源)
    ok = ok && (!ccR || (ccR.code === 101 && msg91(ccR) === want && fl91(ccR) === fl91(rW)));
    check('v91.1:取负溢出四腿位置逐字(tree/VM/wasm/cc 首行同 file:line:col=:1:30:) + 消息逐字',
      ok, `wasm=${JSON.stringify(fl91(rW))} vm=${JSON.stringify(fl91(rV))} tree=${JSON.stringify(fl91(rT))} cc=${ccR ? ccR.code + ':' + JSON.stringify(fl91(ccR)) : 'skip'}`);
  }

  // ---- v91.2:取负正常路径零回归(界内取负三腿输出一致;#72 登记见头注) ----
  {
    const p = m91('f91_negok.ming', 'fn f(a: i64) -> i64 { return -a; }\nfn main() with io { print(str(f(42)) + str(f(-42))); }\n');
    const runs = ['', '--no-wasm', '--tree'].map(f => runMing(f ? ['run', p, f] : ['run', p]));
    check('v91.2:界内取负零回归——f(42)/f(-42) → -4242 三腿逐字(仅溢出形态走 negSlow 带 span)',
      runs.every(r => r.code === 0 && r.stdout === '-4242\n'),
      `runs=${runs.map(r => r.code + ':' + JSON.stringify(r.stdout)).join(' | ')}`);
  }

  // ---- v91.3:LSP use-alias 回落列表占位符过滤(v0.80 NOTE-2) ----
  {
    const p = m91('f91_usealias.ming', 'use geom as \n');
    const r = completionFor(p, fs.readFileSync(p, 'utf8'), 0, 12);
    const ph = (r?.items ?? []).filter(i => String(i.label).startsWith('mingLspPlaceholder'));
    check('v91.3:use-alias 回落列表不含 mingLspPlaceholder 前缀候选(出口过滤;列表仍活着非空)',
      r !== null && ph.length === 0 && r.isIncomplete === false && r.items.length > 0
      && r.items.some(i => i.label === 'std' && i.kind === 9),
      `r=${JSON.stringify(r && r.items.slice(0, 5))} ph=${JSON.stringify(ph)}`);
  }

  // ---- v91.4:LSP 代表性正例零回归(标识符前缀 + std 模块成员列表) ----
  {
    const p1 = m91('f91_ident.ming', 'fn main() with io { let mut total = 0; print(str(to)); }\n');
    const s1 = fs.readFileSync(p1, 'utf8');
    const col1 = s1.indexOf('str(to') + 'str(to'.length; // 光标在 `to` 之后
    const r1 = completionFor(p1, s1, 0, col1);
    const p2 = m91('f91_std.ming', ['fn main() with io {', '  std.', '}', ''].join('\n'));
    const r2 = completionFor(p2, fs.readFileSync(p2, 'utf8'), 1, 6);
    check('v91.4:LSP 正例零回归——标识符 `to` → [total](kind 6);`std.` 列模块(kind 9,含 math/str)',
      r1 !== null && JSON.stringify(r1.items.map(i => i.label + ':' + i.kind)) === JSON.stringify(['total:6'])
      && r2 !== null && r2.items.every(i => i.kind === 9)
      && r2.items.some(i => i.label === 'math') && r2.items.some(i => i.label === 'str'),
      `ident=${JSON.stringify(r1 && r1.items)} std=${JSON.stringify(r2 && r2.items.slice(0, 4))}`);
  }

  // ---- v91.5:§85 形态多文件正例零回归锚(as 别名成员补全) ----
  {
    const p = m91('f91_mf.ming', 'use geom as g;\nfn main() {\n  let x = g.\n}\n');
    const r = completionFor(p, fs.readFileSync(p, 'utf8'), 2, 12);
    check('v91.5:§85 形态锚——`use geom as g;` 后 `g.` → add/Pt 恰两项(kinds 3/22 + 签名摘要)',
      r !== null && JSON.stringify(r.items.map(i => i.label)) === JSON.stringify(['add', 'Pt'])
      && JSON.stringify(r.items.map(i => i.kind)) === JSON.stringify([3, 22])
      && JSON.stringify(r.items.map(i => i.detail)) === JSON.stringify(['fn add(a: i64, b: i64) -> i64', 'struct Pt { x: i64, y: i64 }']),
      `r=${JSON.stringify(r)}`);
  }

  // ---- v91.6:N-60.1 M4012 路径白盒——熔断时运行中 worker 被 terminate(exit 事件证据) ----
  // 修复前:M4012 在 terminate 之前抛出 → worker 泄漏(库场景);修复后:terminate 先于检查。
  {
    const { Panic } = await import('../src/interp.js');
    const wbSrc = 'use std.time;\nfn slow(n: i64) -> i64 with time { time.sleep(60000); return n; }\n';
    const p = m91('f91_wbslow.ming', wbSrc);
    const cr = new Checker(p, () => wbSrc).run();
    const interp = new VMInterp(cr, { capture: true, maxMs: 30000 });
    interp.runStart = Date.now() - interp.maxMs - 10; // remainingMs() < 0 → wait 超时 0ms → 'timed-out'
    const mod = cr.modules.find(m => m.file === p);
    const fnEntry = mod.items.get('slow');
    const h = interp.syncSpawn([{ t: 'fnref', mod, entry: fnEntry }, { t: 'int', v: 1, bits: 64, signed: true }], null);
    const task = interp.syncTasks.get(h.id);
    let exited = false;
    task.worker.on('exit', () => { exited = true; });
    let threw = null;
    try { interp.syncJoin([h], null); } catch (e) { threw = e; }
    await new Promise(res => {
      if (exited) return res();
      const tid = setTimeout(res, 3000);
      task.worker.on('exit', () => { exited = true; clearTimeout(tid); res(); });
    });
    check('v91.6:N-60.1 M4012 路径——熔断 Panic M4012 消息逐字 + 运行中 worker 已 terminate(exit 事件)',
      threw instanceof Panic && threw.code === 'M4012'
      && threw.message === '执行时间超过上限 30000ms(用 --max-ms 调整)' && exited,
      `threw=${threw ? threw.code + ':' + threw.message : 'null(未熔断)'} exited=${exited}`);
  }

  // ---- v91.7:N-60.1 超时与正常路径白盒——join_detailed 超时 Err M4010 + 正常 join Ok,均收割 ----
  {
    const wbSrc = 'use std.time;\nfn slow(n: i64) -> i64 with time { time.sleep(60000); return n; }\nfn add1(n: i64) -> i64 { return n + 1; }\n';
    const p = m91('f91_wbjoin.ming', wbSrc);
    const cr = new Checker(p, () => wbSrc).run();
    const interp = new VMInterp(cr, { capture: true });
    const mod = cr.modules.find(m => m.file === p);
    const slowEntry = mod.items.get('slow');
    const addEntry = mod.items.get('add1');
    const h1 = interp.syncSpawn([{ t: 'fnref', mod, entry: slowEntry }, { t: 'int', v: 1, bits: 64, signed: true }], null);
    const t1 = interp.syncTasks.get(h1.id);
    let exited1 = false;
    t1.worker.on('exit', () => { exited1 = true; });
    const rTimeout = interp.syncJoinDetailed([h1, { t: 'int', v: 1, bits: 64, signed: true }], null);
    await new Promise(res => {
      if (exited1) return res();
      const tid = setTimeout(res, 3000);
      t1.worker.on('exit', () => { exited1 = true; clearTimeout(tid); res(); });
    });
    const code1 = rTimeout?.tag === 'Err' && rTimeout.vals[0]?.t === 'json'
      ? String(rTimeout.vals[0].v.get('code')?.v ?? '') : '(not-err)';
    const h2 = interp.syncSpawn([{ t: 'fnref', mod, entry: addEntry }, { t: 'int', v: 41, bits: 64, signed: true }], null);
    const t2 = interp.syncTasks.get(h2.id);
    let exited2 = false;
    t2.worker.on('exit', () => { exited2 = true; });
    const rOk = interp.syncJoin([h2], null);
    await new Promise(res => {
      if (exited2) return res();
      const tid = setTimeout(res, 3000);
      t2.worker.on('exit', () => { exited2 = true; clearTimeout(tid); res(); });
    });
    const okVal = rOk?.tag === 'Ok' ? rOk.vals[0]?.v : '(not-ok)';
    check('v91.7:N-60.1 超时/正常路径——join_detailed 1ms → Err M4010 + exit;正常 join → Ok(42) + exit + 句柄清理',
      code1 === 'M4010' && exited1 && rOk?.tag === 'Ok' && okVal === 42 && exited2 && !interp.syncTasks.has(h2.id),
      `timeout=${code1} exited1=${exited1} join=${rOk?.tag ?? 'null'}:${String(okVal)} exited2=${exited2} stale=${interp.syncTasks.has(h2.id)}`);
  }

  // ---- v91.8:§86 brkContGuard 白盒零回归锚(ContSig M4001 消息逐字) ----
  {
    const f8 = m91('f91_wb86.ming', 'fn main() -> i64 with io { let g = (a: i64) => a + 1; print(g(1)); return 0; }\n');
    const interp8 = new VMInterp(new Checker(f8).run(), { capture: true, tree: true });
    const clo8 = {
      t: 'closure', params: [{ name: 'a' }],
      body: { nt: 'BlockExpr', block: { stmts: [{ nt: 'Continue', span: { file: 'wb', line: 1, col: 1 } }] } },
      env: { vars: new Map(), parent: null, mod: null }, fnType: null,
    };
    let e8 = null;
    try { driveOnce(interp8.callClosure(clo8, [{ t: 'int', v: 1n }], null)); } catch (err) { e8 = err; }
    check('v91.8:§86 brkContGuard 白盒零回归锚——合成闭包体裸 continue 具名 Panic M4001 消息逐字(不再穿透)',
      e8 !== null && e8.code === 'M4001'
      && e8.message === '内部错误(树引擎):lambda/本地函数体内的 break/continue 穿透了函数调用帧(checker 已拦截,不应到达)',
      `e=${e8 ? e8.constructor.name + ':' + e8.code + ':' + e8.message : 'null(信号穿透——守卫缺失)'}`);
  }
  // ---- v91.9:#72 缺陷收口(架构师集成)——i32::MIN 取负 tree 曾静默返回 2147483648
  //      (number 路径无 fits 门)vs VM/wasm M4002——双引擎语义分歧;修复 = interp.js
  //      number 路径补 signed fits 门 + vm.js UN negSlow 补 span。锁:三腿 M4002 首行
  //      逐字(含位置 2:72——panic 点在第二行 main 体内);cc C1 拒绝该形态不进断言。
  {
    const p = path.join(TMP, 'v91', 'v91_9_i32min.ming');
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, 'fn f(a: i32) -> i32 { return -a; }\nfn main() -> i64 with io { let a = (-2147483647 - 1) as i32; print(str(-a)); return 0; }\n');
    const legs = ['', '--no-wasm', '--tree'].map((fl) => runMing(fl ? ['run', p, fl] : ['run', p]));
    const fl91 = (r) => ((r.stderr ?? '').split('\n')[0] || '');
    const ok91 = legs.every((r) => r.code === 101 && (r.stderr ?? '').includes('M4002'))
      && fl91(legs[0]) === fl91(legs[1]) && fl91(legs[0]) === fl91(legs[2])
      && fl91(legs[0]).includes('整数取负溢出:--2147483648 超出范围')
      && fl91(legs[0]).startsWith(p + ':2:72:');
    check('v91.9:#72——i32::MIN 取负三腿 M4002 首行逐字(位置 2:72;tree 曾静默 2147483648)',
      ok91, `legs=${legs.map((r) => r.code + ':' + JSON.stringify(fl91(r).slice(0, 90))).join(' | ')}`);
  }
  // ---- §91-END
}

