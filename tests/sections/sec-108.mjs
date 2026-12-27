secBegin('108');
{
  const dir108 = path.join(TMP, 'v108');
  fs.mkdirSync(dir108, { recursive: true });
  const mk108 = (name, src) => { const f = path.join(dir108, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const legsOf108 = (f) => [
    ['默认', runMing(['run', f])],
    ['no-wasm', runMing(['run', f, '--no-wasm'])],
    ['no-opt', runMing(['run', f, '--no-opt'])],
    ['tree', runMing(['run', f, '--tree'])],
  ];
  const legsOk108 = (legs, out) => legs.every(([, r]) => r.code === 0 && r.stdout === out);
  const legsBrief108 = (legs) => legs.map(([n, r]) => `${n}:${r.code}/${JSON.stringify(r.stdout)}`).join(' ');
  const firstLine108 = (r) => (r.stderr ?? '').split('\n')[0] ?? '';

  // 1) #81 原探针(架构师实证):闭包经 let 绑定后再调用,两个值各自持有捕获快照。
  //    f2 独立计数 1/2;f 自己的计数仍从 0 起步 → 1;main 的 c 始终 0。
  const srcVclose108 = [
    'fn main() with io {',
    '    let mut c = 0;',
    '    let f = (x: i64) => { c = c + 1; x + c };',
    '    let f2 = f;',
    '    print(f2(0));',
    '    print(f2(0));',
    '    print(f(0));',
    '    print(c);',
    '}',
  ].join('\n');
  {
    const f = mk108('v108_vclose.ming', srcVclose108);
    const legs = legsOf108(f);
    check('v108.1:#81 原探针——let f2 = f 后捕获快照隔离,四腿逐字 1/2/1/0(修复前 VM 1/2/3/0 别名共享)',
      legsOk108(legs, '1\n2\n1\n0\n'), legsBrief108(legs));
  }

  // 2) HOF 重复 map 形态:同一闭包两次传入 map/HOF,每次调用边界拷贝一次捕获
  //    (两个 r 各自 11/22;Map 捕获的 set 不回流 main 的 m → 1/1/2)。
  {
    const f = mk108('v108_hof.ming', [
      'fn main() with io {',
      '    let mut c = 0;',
      '    let f = (x: i64) => { c = c + 1; x + c };',
      '    let r1 = [10, 20].map(f);',
      '    let r2 = [10, 20].map(f);',
      '    print(r1[0]);',
      '    print(r1[1]);',
      '    print(r2[0]);',
      '    print(r2[1]);',
      '    let mut m: Map[str, i64] = { "k": 1 };',
      '    let g = (x: i64) => { m.set("k", m.get("k").unwrap() + x); x };',
      '    let r3 = [1, 2].map(g);',
      '    print(m.get("k").unwrap());',
      '    print(r3[0]);',
      '    print(r3[1]);',
      '}',
    ].join('\n'));
    const legs = legsOf108(f);
    check('v108.2:HOF 重复 map 形态——两次 map(f) 各自捕获快照 11/22/11/22,Map 捕获 set 不回流 main(1/1/2),四腿逐字',
      legsOk108(legs, '11\n22\n11\n22\n1\n1\n2\n'), legsBrief108(legs));
  }

  // 3) 闭包作实参:被调方内的两次调用共享同一个形参值(捕获状态延续),但调用
  //    边界是快照——被调方的写不回流调用方的 f(f 自己的计数 1→2;main 的 c=0)。
  //    修复前 VM 形参别名 f → 被调方调用推进调用方捕获(末位 print(f(0)) = 4)。
  {
    const f = mk108('v108_arg.ming', [
      'fn call2(g: (i64) -> i64) -> i64 {',
      '    let a = g(0);',
      '    let b = g(0);',
      '    a * 100 + b',
      '}',
      'fn main() with io {',
      '    let mut c = 0;',
      '    let f = (x: i64) => { c = c + 1; x + c };',
      '    print(f(0));',
      '    let r = call2(f);',
      '    print(r);',
      '    print(f(0));',
      '    print(c);',
      '}',
    ].join('\n'));
    const legs = legsOf108(f);
    check('v108.3:闭包传参快照——call2 内 g 两次调用为 1/2(共享形参捕获),不回流调用方 f(1/203/2/0 四腿逐字;修复前 VM 1/203/4/0)',
      legsOk108(legs, '1\n203\n2\n0\n'), legsBrief108(legs));
  }

  // 4) 工厂返回闭包 + 绑定拷贝:make 每次返回独立捕获(g1/g2 起点不同),g3 = g1
  //    再取一次快照——三个值互不干扰(修复前 VM g3 别名 g1:1/2/101/3/4/102)。
  {
    const f = mk108('v108_ret.ming', [
      'fn make(start: i64) -> (i64) -> i64 {',
      '    let mut n = start;',
      '    return (x: i64) => { n = n + x; n };',
      '}',
      'fn main() with io {',
      '    let g1 = make(0);',
      '    let g2 = make(100);',
      '    let g3 = g1;',
      '    print(g1(1));',
      '    print(g3(1));',
      '    print(g2(1));',
      '    print(g1(1));',
      '    print(g3(1));',
      '    print(g2(1));',
      '}',
    ].join('\n'));
    const legs = legsOf108(f);
    check('v108.4:闭包返回再调用隔离——工厂独立捕获 + g3 = g1 快照,1/1/101/2/2/102 四腿逐字(修复前 VM 1/2/101/3/4/102)',
      legsOk108(legs, '1\n1\n101\n2\n2\n102\n'), legsBrief108(legs));
  }

  // 5) 容器捕获(Vec)深拷贝:绑定拷贝后两个闭包各持一份 Vec 元素级快照
  //    (f 长 2/3,g 长 2/3;main 的 v 始终长 1)。浅拷贝/恒等会让共享 Vec 继续互写
  //    (修复前 VM 2/3/4/5/1)。
  {
    const f = mk108('v108_vec_cap.ming', [
      'fn main() with io {',
      '    let mut v: Vec[i64] = [1];',
      '    let f = (x: i64) => { v.push(x); v.len() };',
      '    let g = f;',
      '    print(f(2));',
      '    print(g(3));',
      '    print(f(4));',
      '    print(g(5));',
      '    print(v.len());',
      '}',
    ].join('\n'));
    const legs = legsOf108(f);
    check('v108.5:嵌套捕获容器(Vec)深拷贝——f/g 各持元素级快照 2/2/3/3,main 的 v 长 1(四腿逐字;修复前 VM 2/3/4/5)',
      legsOk108(legs, '2\n2\n3\n3\n1\n'), legsBrief108(legs));
  }

  // 6a) __retSpec/窄返回保真(黑盒):窄返回闭包经 let 绑定(触发 vclose 深拷贝)
  //     后调用仍按声明返回类型 u8 归一,读后算术 M4002 三腿逐字(不静默回绕 260)。
  {
    const f = mk108('v108_retspec.ming', [
      'fn main() with io {',
      '    let f: () -> u8 = () => 250;',
      '    let g = f;',
      '    let x = g() + 10u8;',
      '    print(str(x));',
      '}',
    ].join('\n'));
    const runs = ['', '--no-wasm', '--tree'].map((fl) => runMing(fl ? ['run', f, fl] : ['run', f]));
    check('v108.6:__retSpec 保真(黑盒)——窄返回闭包绑定后调用仍归一,三腿 M4002 逐字(整数+溢出:250 + 10 超出 i8u 范围;不静默 260)',
      runs.every((r) => r.code === 101 && firstLine108(r).includes('M4002') && firstLine108(r).includes('整数+溢出:250 + 10 超出 i8u 范围')),
      runs.map((r) => `${r.code}:${JSON.stringify(firstLine108(r).slice(0, 100))}`).join(' | '));
  }

  // 6b) 白盒字段集锁:deepCopy(vclose) 的字段保真(值载体按 interp.js 的 VM 形状
  //     构造)——fnIdx 保持、captures 数组与元素对象为新副本(标量不可变恒等)、
  //     __retSpec 保留、无 __retSpec 时字段不出现、缺 captures 的空捕获形态兜底。
  {
    let ok = false, detail = '';
    try {
      const { V, deepCopy } = await import('../src/interp.js');
      const spec = { bits: 8, signed: false };
      const inner = V.vec([V.int(1)]);
      const clo = { t: 'vclose', fnIdx: 42, captures: [V.int(7), inner], __retSpec: spec };
      const cp = deepCopy(clo);
      const nested = { t: 'vclose', fnIdx: 3, captures: [V.int(9)] };
      const outerCp = deepCopy({ t: 'vclose', fnIdx: 4, captures: [nested] });
      const cpNoSpec = deepCopy({ t: 'vclose', fnIdx: 1, captures: [] });
      const cpNoCap = deepCopy({ t: 'vclose', fnIdx: 2 });
      ok = cp !== clo && cp.t === 'vclose' && cp.fnIdx === 42
        && cp.captures !== clo.captures && cp.captures.length === 2
        && cp.captures[0] === clo.captures[0]
        && cp.captures[1] !== inner && cp.captures[1].a !== inner.a
        && cp.captures[1].a.length === 1 && cp.captures[1].a[0] === inner.a[0]
        && cp.__retSpec === spec
        && outerCp.captures[0] !== nested && outerCp.captures[0].t === 'vclose'
        && outerCp.captures[0].captures !== nested.captures && outerCp.captures[0].fnIdx === 3
        && cpNoSpec.t === 'vclose' && cpNoSpec.fnIdx === 1
        && Array.isArray(cpNoSpec.captures) && cpNoSpec.captures.length === 0
        && !('__retSpec' in cpNoSpec)
        && cpNoCap.t === 'vclose' && cpNoCap.fnIdx === 2
        && Array.isArray(cpNoCap.captures) && cpNoCap.captures.length === 0;
      detail = `cp=${cp.t}/${cp.fnIdx}/${cp.captures?.length} retSpec=${cp.__retSpec === spec} nested=${outerCp.captures?.[0] !== nested} noSpec=${!('__retSpec' in cpNoSpec)} noCap=${Array.isArray(cpNoCap.captures)}`;
    } catch (e) { detail = String((e && e.message) || e); }
    check('v108.7:deepCopy(vclose) 白盒字段集——fnIdx/captures 深拷贝(元素级)/__retSpec 保留/嵌套 vclose 递归快照/空捕获与缺省 captures 兜底',
      ok, detail);
  }

  // 7) AOT dist 权重回归:含 lambda 程序按既有合同回退源码模式(AOT 字节码序列化
  //    对 <闭包> 缺签名具名拒绝),dist 产物执行输出与直跑逐字一致(#81 修复不改
  //    build/dist 管线;权重路径一条)。
  {
    const proj = path.join(dir108, 'aotproj');
    fs.mkdirSync(proj, { recursive: true });
    fs.writeFileSync(path.join(proj, 'ming.toml'), '[project]\nname = "v108_aot"\nversion = "0.1.0"\nentry = "main.ming"\n');
    fs.writeFileSync(path.join(proj, 'main.ming'), srcVclose108);
    const env108 = { ...process.env };
    delete env108.MING_NO_OPT;
    delete env108.MING_WASM_STRICT;
    const bld = spawnSync(process.execPath, [MING, 'build', '--clean-cache'], { encoding: 'utf8', cwd: proj, timeout: 120000, env: env108 });
    const dist = spawnSync(process.execPath, [path.join(proj, 'dist', 'ming-app.mjs')], { encoding: 'utf8', cwd: proj, timeout: 60000, env: env108 });
    const direct = runMing(['run', path.join(proj, 'main.ming')]);
    check('v108.8:AOT dist 权重回归——build(源码模式回退)+ dist 产物输出 1/2/1/0 与直跑逐字一致',
      bld.status === 0 && dist.status === 0 && dist.stdout === '1\n2\n1\n0\n'
      && direct.code === 0 && direct.stdout === dist.stdout,
      `bld=${bld.status} dist=${dist.status}/${JSON.stringify(dist.stdout ?? '')} direct=${direct.code}/${JSON.stringify(direct.stdout ?? '')}`);
  }

}

// ===================== 109. ADR-011 P0:自由变量分析单源化(freenames.js)=====================
// 文件所有权:§109 = 本区全部用例(Agent P0-A,v0.98 ADR-011 P0 纯移动)。
// 背景:collectFreeNames/collectLambdaLocals/addPatNames 自 src/compiler.js(HEAD 37c5d3a
// :1536-1597,62 行)移入零依赖叶模块 src/freenames.js——VM capture plan 与 tree
// captureEnvFor(ADR-011 未来)的单一事实来源;compiler 改为 import 消费。纯移动零行为
// 变化,§109 锁三面:
//   ① 白盒行为:三函数经真实 parse AST 直测——rv1 形态过近似锁定(内层块级 `let g = g+1`
//     的 init 引用外层 g 必须进自由集)+ collectLambdaLocals 死代码锁定(BlockExpr 体不向
//     bound 添加任何名字)+ 合成节点机制锁定 + addPatNames 三模式 + FnStmt 子树排除;
//   ② 字节码等价:5 个含 lambda/闭包/嵌套的程序,当前工作树 vs git worktree HEAD 纯净副本,
//     parse→check→compile 全管线同源对照,functions/pool/patterns/spans/mainFnIdx/
//     entryFnIdx/wasm 规范化 JSON 逐字节一致(优化开/关两态各比一次)。纯移动不改发射的
//     机械证明;每次套件运行自建/自删 worktree(os 临时目录,finally 清理 + prune)。
//   ③ 循环导入防回归:compiler.js import freenames.js 正常发射(freenames 零依赖叶模块,
//     套件全绿即证明;此处显式锁导出面与 CLOSURE 捕获计划发射)。
// 语义铁律(ADR-011 M1,v0.97 审查实证):collectLambdaLocals 的 BlockExpr 分支读 node.stmts
// 而语句在 node.block.stmts——对真实 lambda 体从不下钻 = 死代码,但该死代码承重(内层
// `let g = g+1` 的 init 引用外层 g 被收进自由集恰是 rv1/rv7 双引擎正确行为)。严禁顺手
// 修复——修则 rv1/rv7 翻转;v109.1 即该禁令的回归锚。
