// ===================== 132. v1.24:tree 生成器化等价性骨架(plan §20)=====================
secBegin('132');
{
  // 覆盖:判据骨架 tests/tree_gen_skeleton.mjs 的**实现臂 + 四条证伪**。
  // v1.24 时本节验证「判据本身有效」(不动 src/interp.js);v1.26.0 生成器化落地后,面 1 的数字
  // 翻成实现臂(97/1/15/0/71),面 2 按 ADR-033 §9 从单臂改双臂(见 v132.1/v132.2 的注释)。
  // 四条证伪全部在 TMP 下的副本里做(--root),真工作树只读。
  //
  // ⚠ 反恒真假检查纪律:
  //   · v132.1/v132.2 断言的是**基线事实**(携带续延 15 / 调用点 98 / 回调内 14 / yield* 0 / aliasRefs 0),
  //     不是「脚本退出码是 0」这种弱断言。
  //   · v132.4–v132.7 四条是**变异 → 必须变红**:若判据退化成恒绿,这四条会同时红。
  const SKEL = path.join(ROOT, 'tests', 'tree_gen_skeleton.mjs');
  const INV = path.join(ROOT, 'tests', 'tree_gen_inventory.json');

  // ⚠ 副本运行时必须调用**副本内**的判据脚本:脚本用相对路径 import ../src/*,
  //   若仍调仓库里的脚本,面 2 会在**未变异的仓库代码**上跑 —— 证伪会变成恒绿。
  //   (这条接线 bug 由 v132.7 自己抓出来:显式红过一次,不是设计出来的。)
  const skelFor = (root) => (root ? path.join(root, 'tests', 'tree_gen_skeleton.mjs') : SKEL);
  const runSkel = (args, root) => spawnT(
    process.execPath,
    [skelFor(root), ...args, ...(root ? ['--root', root] : []), '--json'],
    { timeout: 240000, cwd: root ?? ROOT },
  );
  const parseSkel = (r) => {
    try { return JSON.parse((r.stdout || '').trim()); } catch { return null; }
  };
  // 副本:src + examples + 判据脚本 + 清单,全部落在 TMP(随套件清理)
  const mkCopy = (label) => {
    const dir = path.join(TMP, 'tregen-' + label);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'src'), path.join(dir, 'src'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'examples'), path.join(dir, 'examples'), { recursive: true });
    for (const f of ['tree_gen_skeleton.mjs', 'tree_gen_inventory.json']) {
      fs.copyFileSync(path.join(ROOT, 'tests', f), path.join(dir, 'tests', f));
    }
    return dir;
  };
  const mutateInterp = (dir, fn) => {
    const p = path.join(dir, 'src', 'interp.js');
    const before = fs.readFileSync(p, 'utf8');
    const after = fn(before);
    if (after === before) throw new Error('变异未生效(锚点未命中)');
    fs.writeFileSync(p, after, 'utf8');
  };

  // ---- v132.1 面 1 静态清单锁:**实现臂**(v1.26.0)----
  // v1.24 的基线数字(回调内 14 / yieldStar 0 / declaredGenerators 仅 iterate)是**作业清单**;
  // v1.26.0 完成后翻成实现后的目标值。判据列不改写(ADR-033 §12 A1),两臂的对应:
  //   基线 → 实现:callback 14 → **0**(改写为 for 循环)/ yieldStar 0 → **97**(98 键减驱动器那一处)
  //   / declaredGenerators 1 → **15**(14 个生成器 + 既有产出型 iterate)。
  const r1 = runSkel(['--check']);
  const j1 = parseSkel(r1);
  const inv = fs.existsSync(INV) ? JSON.parse(fs.readFileSync(INV, 'utf8')) : null;
  check('v132.1:面 1 静态清单锁 —— **实现臂**(v1.26.0 生成器化后):--check 退出 0;携带续延方法仍 **15**、调用点仍 **98**、回调内 **0**(14 处箭头已改写为显式循环)、已有 yield* **97**、唯一**不带** yield* 的键必须是 `runMain|callUser|1`(它在驱动器里 pump)、aliasRefs **0**;`declaredGenerators` = **15**(14 个生成器 + 既有产出型 iterate);`leaves` = **71**;`interpDrivers = [runMain]`、`roles` = 14 generator / 1 driver',
    r1.code === 0 && j1 && j1.face1 === 'PASS'
    && j1.carrying === 15 && j1.callSites === 98 && j1.callbackSites === 0 && j1.yieldStar === 97
    && j1.declaredGenerators === 15
    && inv && inv.carrying.length === 15 && inv.callSites.length === 98 && inv.aliasRefs === 0
    // v1.26 起 leaves 69 → **71**:tree 侧驱动 API 必须挂 `class Interp`(bin 的 --tree 建的是
    // `new Interp`),resumeWith / raiseHostReject 两个公开方法进类 ⇒ 结构性漂移,非行为变化。
    // 原始 65 见 v1.24.0;69 见 v1.25.1(宿主核心下沉)。
    && inv.leaves.length === 71
    && inv.declaredGenerators.length === 15
    && inv.declaredGenerators.filter((n) => n !== 'iterate').length === 14
    && inv.declaredGenerators.includes('iterate')
    && inv.declaredGenerators.every((n) => inv.carrying.includes(n) || n === 'iterate')
    // 唯一不带 yield* 的键 = 驱动器里的那一次 callUser(ADR-033 §4 R1:runMain 保持普通函数)
    && inv.callSites.filter((s) => !s.yieldStar).length === 1
    && inv.callSites.filter((s) => !s.yieldStar)[0].key === 'runMain|callUser|1'
    && inv.callSites.filter((s) => s.site === 'callback').length === 0
    // ADR-033 §4/§7:清单必须能区分「该声明成 function*(generator)」与「该保持普通函数但内部 pump(driver)」——
    // 混称会让第二步把 runMain 也写成生成器,从而裂掉同步 API 的五个调用面。
    && inv.interpDrivers.length === 1 && inv.interpDrivers[0] === 'runMain'
    && Object.values(inv.roles).filter((r) => r === 'generator').length === 14
    && Object.values(inv.roles).filter((r) => r === 'driver').length === 1
    && inv.callSites.filter((s) => s.method === 'runMain').length === 1,
    'exit=' + r1.code + ' face1=' + (j1?.face1 ?? 'n/a') + ' carrying=' + (j1?.carrying ?? 'n/a')
    + ' sites=' + (j1?.callSites ?? 'n/a') + ' cb=' + (j1?.callbackSites ?? 'n/a')
    + ' yieldStar=' + (j1?.yieldStar ?? 'n/a') + ' gen=' + (j1?.declaredGenerators ?? 'n/a')
    + ' leaves=' + (inv?.leaves.length ?? 'n/a') + ' alias=' + (inv?.aliasRefs ?? 'n/a')
    + ' noYield=' + JSON.stringify((inv?.callSites ?? []).filter((s) => !s.yieldStar).map((s) => s.key))
    + ' roles=gen' + (inv ? Object.values(inv.roles).filter((r) => r === 'generator').length : '?')
    + '/driver' + (inv ? Object.values(inv.roles).filter((r) => r === 'driver').length : '?'));

  // ---- v132.2 面 2 运行时泄漏探针(**双臂**,ADR-033 §9 S8)----
  // **历史臂**(不再作断言,搬迁为事实记录):v1.24 的"15 个方法返回 0 个 generator"。
  // 生成器化后它必然为假(callUser 等本身是生成器函数,返回 generator 是正常中间态),
  // 故本节的判据换成两条更强的等式:
  //   ① **非侵入**(wrap 前后 stdout/exit 逐字相同)+ 探针真被武装(≥12 个方法被调用);
  //   ② **实现臂**:返回 generator 的方法**必须全部**是那 14 个生成器方法;
  //      驱动器(`runMain`)与 VMInterp 的普通函数覆写面**一个都不得**返回 generator
  //      —— 那正是"漏改 yield* / 半生成器"的静默失败形态。
  const r2 = runSkel(['--all']);
  const j2 = parseSkel(r2);
  const GEN132 = ['evalExpr', 'execBlock', 'execStmt', 'evalCall', 'evalField', 'evalStructLit',
    'callUser', 'callClosure', 'callLocalFn', 'callMethod', 'vecMethodImpl', 'assignTo',
    'checkEnsures', 'callHostPortTree'];
  const viol132 = j2?.probe?.violations ?? [];
  const badViol132 = viol132.filter(([n]) => !GEN132.includes(n));
  check('v132.2:面 2 运行时探针 —— **实现臂**(ADR-033 §9 S8 单臂 → 双臂):跑 15 个确定性语料(10 个真实 examples + 5 个内联),探针包装 15 个携带续延方法 + VMInterp 4 个覆写面:① **非侵入**(wrap 前后 stdout/exit 逐字相同)、被调方法 ≥12(探针真武装)、语料全通过 check;② 返回 generator 的方法**全部**属于那 14 个生成器方法 —— `runMain`(驱动器)与 `VM:*` 覆写面**零** generator 返回。历史臂「0 generator 返回」按 ADR §9 已搬迁为事实记录(生成器化后恒假),不再作为断言',
    j2 && j2.probe && j2.probe.nonInvasive === true
    && j2.probe.armedCount >= 12 && j2.probe.cases === 15 && j2.probe.notChecked.length === 0
    && j2.probe.diffs.length === 0
    && badViol132.length === 0
    && viol132.length >= 12,
    'exit=' + r2.code + ' face2=' + (j2?.face2 ?? 'n/a') + ' cases=' + (j2?.probe?.cases ?? 'n/a')
    + ' armed=' + (j2?.probe?.armedCount ?? 'n/a') + ' violations=' + JSON.stringify(viol132)
    + ' bad=' + JSON.stringify(badViol132)
    + ' nonInvasive=' + (j2?.probe?.nonInvasive ?? 'n/a'));

  // ---- v132.3 确定性:同源两次 --check 输出逐字相同(不得靠哈希序/时间) ----
  const r3a = runSkel(['--check']);
  const r3b = runSkel(['--check']);
  check('v132.3:判据输出确定性 —— 同一源码两次 --check 的 JSON 输出**逐字相同**(判据本身不得引入哈希序/时间/随机;否则清单锁会假红,CI 也会抖)',
    r3a.code === 0 && r3b.code === 0 && r3a.stdout === r3b.stdout,
    'same=' + (r3a.stdout === r3b.stdout) + ' len=' + (r3a.stdout || '').length);

  // ---- v132.4 证伪:漏改 yield*(调用者未跟着改)必红并点名 ----
  let m1 = { code: null, out: '' };
  try {
    const d1 = mkCopy('m1');
    mutateInterp(d1, (s) => {
      // 形态 = **漏改调用点**:方法已是生成器,把 `yield* this.evalStructLit(` 的 yield* 去掉
      const j = s.indexOf('yield* this.evalStructLit(');
      if (j < 0) return s;
      return s.slice(0, j) + 'this.evalStructLit(' + s.slice(j + 'yield* this.evalStructLit('.length);
    });
    const r = runSkel(['--check'], d1);
    m1 = { code: r.code, out: (r.stdout || '') + (r.stderr || '') };
    fs.rmSync(d1, { recursive: true, force: true });
  } catch (e) { m1 = { code: null, out: String(e) }; }
  check('v132.4:【证伪】漏改一个 yield* 必红 —— 把 evalStructLit 生成器化、并给它的内层调用加 yield*,但**不**更新它在 evalExpr 里的调用点(这正是生成器化最真实的失误形态:合法 JS,调用方静默拿到 generator):判据必须 exit≠0 且点名 yieldStar 不符 evalExpr|evalStructLit|1。若判据退化成恒绿,本条必红',
    m1.code !== null && m1.code !== 0
    && m1.out.includes('yieldStar 不符') && m1.out.includes('evalExpr|evalStructLit|1'),
    'exit=' + m1.code + ' hit=' + m1.out.includes('yieldStar 不符'));

  // ---- v132.5 证伪:误把叶子生成器化必红 ----
  let m2 = { code: null, out: '' };
  try {
    const d2 = mkCopy('m2');
    mutateInterp(d2, (s) => s.replace('  lookupVar(name, env) {', '  *lookupVar(name, env) {'));
    const r = runSkel(['--check'], d2);
    m2 = { code: r.code, out: (r.stdout || '') + (r.stderr || '') };
    fs.rmSync(d2, { recursive: true, force: true });
  } catch (e) { m2 = { code: null, out: String(e) }; }
  check('v132.5:【证伪】误生成器化叶子方法必红 —— 把 lookupVar 声明成 *lookupVar(叶子不该是 generator):判据必须 exit≠0 并点名 declaredGenerators 集合漂移。**只看 yield* 文本会漏掉这个形态**(声明成 generator 但体内无 yield*),故判据必须同时锁声明位',
    m2.code !== null && m2.code !== 0 && m2.out.includes('declaredGenerators'),
    'exit=' + m2.code + ' hit=' + m2.out.includes('declaredGenerators'));

  // ---- v132.6 证伪:携带续延集合漂移必红 ----
  let m3 = { code: null, out: '' };
  try {
    const d3 = mkCopy('m3');
    mutateInterp(d3, (s) => s.replace('  *evalField(e, env) {',
      '  driftProbe(e, env) {\n    return this.evalExpr(e, env);\n  }\n\n  *evalField(e, env) {'));
    const r = runSkel(['--check'], d3);
    m3 = { code: r.code, out: (r.stdout || '') + (r.stderr || '') };
    fs.rmSync(d3, { recursive: true, force: true });
  } catch (e) { m3 = { code: null, out: String(e) }; }
  check('v132.6:【证伪】携带续延集合(C)漂移必红 —— 新增一个直接调用 this.evalExpr 的方法:它必须被向上闭包吸收进 C,并因清单未登记而红。**这条防的是「将来有人新增求值路径而忘了生成器化」**,也是闭包规则的活体证据',
    m3.code !== null && m3.code !== 0 && m3.out.includes('carrying'),
    'exit=' + m3.code + ' hit=' + m3.out.includes('carrying'));

  // ---- v132.7 证伪:驱动器返回 generator → 面 2 必红 ----
  // v1.26.0 起 evalField 本身就是生成器,「让它返回 generator」不再是变异(那是它的正常态)。
  // 证伪目标搬到**唯一仍必须返回值的面**:`runMain` 是驱动器(ADR-033 §4 R1),一旦它返回
  // generator,同步 API 的五个调用面全裂 —— 这正是面 2 实现臂要抓的形态。
  let m4 = { code: null, out: '' };
  try {
    const d4 = mkCopy('m4');
    mutateInterp(d4, (s) => s.replace('  runMain(argv = []) {',
      '  runMain(argv = []) {\n    if (true) return (function* () {})();'));
    const r = runSkel(['--all'], d4);
    // --json 模式不打印文本,故判据读 violations 而不是 grep 输出(否则本条会因「找不到文本」而假红)。
    m4 = { code: r.code, j: parseSkel(r), out: (r.stdout || '') + (r.stderr || '') };
    fs.rmSync(d4, { recursive: true, force: true });
  } catch (e) { m4 = { code: null, j: null, out: String(e) }; }
  const v4 = m4.j?.probe?.violations ?? [];
  check('v132.7:【证伪】面 2 能抓「值消费点拿到 generator」 —— 让**驱动器** `runMain` 直接返回一个 generator 对象(等价于「同步 API 边界收到 generator」):探针必须 exit≠0,且 violations 里点名 runMain。这条证明面 2 不是恒绿摆设 —— 生成器化后「漏改 yield* / 把驱动器写成生成器」的运行时对应物就是它',
    m4.code !== null && m4.code !== 0
    && v4.length > 0 && v4.some((v) => v[0] === 'runMain'),
    'exit=' + m4.code + ' violations=' + JSON.stringify(v4));

  // ---- v132.8 / v132.9:锁住 ADR-033 §5.1 所依赖的 VM driver 不变量 ----
  // 独立审查的「最脆弱的一点」:§5.1 的等式(pausedDriverDepth>1 ⟺ 嵌套 callCompiled)只靠一个
  // **没有守卫的实现细节** —— ① driverBaseStack 只在 execLoop 里 push;② 字节码用户函数调用走
  // OP.CALL 蹦床化、不经 callCompiled。任一条被改掉,tree 侧 dispatchDepth 的边界就**静默打偏**,
  // 而 M4024 的分歧只会红在一条语料上。故做成源码级静态断言,与清单同一种机器可查的锁。
  const vmSrc132 = fs.readFileSync(path.join(ROOT, 'src', 'vm.js'), 'utf8');
  const cnt132 = (re) => (vmSrc132.match(re) || []).length;
  const push132 = cnt132(/driverBaseStack\.push\(/g);
  const loopCall132 = cnt132(/this\.execLoop\(/g);
  check('v132.8:【静态锁】VM driver 入栈点唯一 —— driverBaseStack.push( 全文件**恰好 1 处**,且 this.execLoop( 调用点**恰好 2 处**(callCompiled 入口 + resumeDriver 续跑)。ADR-033 §5.1 的「pausedDriverDepth = 1 + 嵌套 callCompiled 数」全靠这条;若哪天有人从别处 push(例如为「多挂起点」另开一层),tree 的 dispatchDepth 边界会静默打偏',
    push132 === 1 && loopCall132 === 2,
    'push=' + push132 + ' execLoopCalls=' + loopCall132);

  // execLoopCore 体内不得调用 callCompiled(OP.CALL 必须蹦床化)
  const coreA132 = vmSrc132.indexOf('  execLoopCore(');
  let coreB132 = -1;
  if (coreA132 >= 0) {
    let d132 = 0, st132 = false;
    for (let i = coreA132; i < vmSrc132.length; i++) {
      const ch = vmSrc132[i];
      if (ch === '{') { d132++; st132 = true; } else if (ch === '}') { d132--; if (st132 && d132 === 0) { coreB132 = i; break; } }
    }
  }
  const coreBody132 = coreB132 > coreA132 ? vmSrc132.slice(coreA132, coreB132) : '';
  const coreCall132 = (coreBody132.match(/this\.callCompiled\(/g) || []).length;
  check('v132.9:【静态锁】字节码用户函数调用**不得**走 callCompiled —— execLoopCore 体内对 this.callCompiled( 的引用必须为 **0**(OP.CALL 走 enterFrame + continue 的蹦床化)。这正是 await_chain_three_deep(main→f→g)在 VM 上 driver 深度为 1 的原因,也是 tree 侧「普通函数链不进边界、不得判 M4024」的唯一依据;若它破了,tree 的边界判定就与 §5.1 不一致',
    coreBody132.length > 0 && coreCall132 === 0,
    'coreLen=' + coreBody132.length + ' coreCallCompiled=' + coreCall132);

  // 用完删:副本已逐个清理,这里兜底(套件整体也会清 TMP)
  for (const lb of ['m1', 'm2', 'm3', 'm4']) {
    try { fs.rmSync(path.join(TMP, 'tregen-' + lb), { recursive: true, force: true }); } catch { /* 尽力而为 */ }
  }
}


