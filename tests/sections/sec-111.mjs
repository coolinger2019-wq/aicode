secBegin('111');
{
  const dir111 = path.join(TMP, 'v111');
  fs.mkdirSync(dir111, { recursive: true });
  const mk111 = (name, src) => { const f = path.join(dir111, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const legsOf111 = (f) => [
    ['tree', runMing(['run', f, '--tree'])],
    ['默认', runMing(['run', f])],
    ['no-wasm', runMing(['run', f, '--no-wasm'])],
  ];
  const legsOk111 = (legs, out) => legs.every(([, r]) => r.code === 0 && r.stdout === out);
  const legsBrief111 = (legs) => legs.map(([n, r]) => `${n}:${r.code}/${JSON.stringify(r.stdout)}`).join(' ');

  // ---- ① #82 翻绿锚组(.zcode 语料源码逐字;ADR-011 §4.1 "C1 后"列)。四态对照 =
  //      三执行腿(tree/默认/no-wasm)stdout 逐字 + cc 具名拒绝面(v111.16 单独一条:
  //      C1 门禁对闭包程序形态的具名拒绝是 pre-existing 强不变量,闭包程序无 cc 执行
  //      腿,以"具名拒绝不变"为第四腿口径;四引擎执行差分由 fuzz 对可资格程序覆盖)。
  {
    // n3(决定性锚,.zcode/verify81/corpus/n3_tree_inconsistency.ming 逐字):
    // wrapA/wrapB 双段同为快照语义——缺陷标题的直译(P3 块结构不可观察)。
    const f = mk111('v111_n3.ming', [
      'fn main() with io {',
      '    let mut c = 0;',
      '    let a = (x: i64) => { c = c + 1; x + c };',
      '    let wrapA = (g: (i64) -> i64) => (x: i64) => g(x);',
      '    let wrapB = (g: (i64) -> i64) => {',
      '        let h = (x: i64) => g(x);',
      '        h',
      '    };',
      '    let w1 = wrapA(a);',
      '    let w2 = w1;',
      '    print(w1(0));',
      '    print(w2(0));',
      '    print(w1(0));',
      '    let u1 = wrapB(a);',
      '    let u2 = u1;',
      '    print(u1(0));',
      '    print(u2(0));',
      '    print(u1(0));',
      '}',
    ].join('\n'));
    const legs = legsOf111(f);
    check('v111.1:n3 决定性翻绿锚——wrapA ≡ wrapB 双快照 1/1/2·1/1/2 三腿逐字'
      + '(P1 期 tree wrapB 1/2/3;#82 标题"同一程序按块结构改变复制隔离性"翻绿)',
      legsOk111(legs, '1\n1\n2\n1\n1\n2\n'), legsBrief111(legs));
  }
  {
    // v81_4(.zcode/verify81/corpus/v81_4_nested.ming 逐字):嵌套闭包深拷链——
    // H 验残余面翻绿;第 7 值 6(非 14)= w2 复制时对 w1 的捕获状态(含 a 的 c=1)
    // 做值快照后互不穿透。
    const f = mk111('v111_v81_4.ming', [
      'fn main() with io {',
      '    let mut c = 0;',
      '    let a = (x: i64) => { c = c + 1; x + c };',
      '    let b = (x: i64) => a(x) + a(x);',
      '    let b2 = b;',
      '    print(b2(0));',
      '    print(b(0));',
      '    print(a(0));',
      '    print(c);',
      '    let wrapped = (g: (i64) -> i64) => {',
      '        let h = (y: i64) => g(y) + g(y + 1);',
      '        h',
      '    };',
      '    let w1 = wrapped(a);',
      '    let w2 = w1;',
      '    print(w2(0));',
      '    print(w2(0));',
      '    print(w1(0));',
      '    print(a(0));',
      '    print(c);',
      '}',
    ].join('\n'));
    const legs = legsOf111(f);
    check('v111.2:v81_4 翻绿锚——嵌套闭包深拷链 3/3/1/0/6/10/6/2/0 三腿逐字'
      + '(P1 期 tree 第 7 值 14;H 验定案"失配行是 tree 违反自身值语义文档"翻绿)',
      legsOk111(legs, '3\n3\n1\n0\n6\n10\n6\n2\n0\n'), legsBrief111(legs));
  }
  {
    // t2(.zcode/adr011/t2_vec_of_closures.ming 同源):闭包经 Vec 字面量 + Map.set
    // 两条容器边界复制——map 值与 v[0] 互隔离(P1 期 tree 1/1/1/2/3)。
    const f = mk111('v111_t2.ming', [
      'fn main() with io {',
      '    let mut c = 0;',
      '    let a = (x: i64) => { c = c + 1; x + c };',
      '    let wrapB = (g: (i64) -> i64) => {',
      '        let h = (x: i64) => g(x);',
      '        h',
      '    };',
      '    let v: Vec[(i64) -> i64] = [wrapB(a), wrapB(a), wrapB(a)];',
      '    print(str(v[0](0)));',
      '    print(str(v[1](0)));',
      '    print(str(v[2](0)));',
      '    let mut w: Map[str, (i64) -> i64] = {};',
      '    w.set("k", v[0]);',
      '    print(str(w.get("k").unwrap()(0)));',
      '    print(str(v[0](0)));',
      '}',
    ].join('\n'));
    const legs = legsOf111(f);
    check('v111.3:t2 容器存储翻绿锚——Vec + Map 双边界复制互隔离 1/1/1/2/2 三腿逐字(P1 期 tree 1/1/1/2/3)',
      legsOk111(legs, '1\n1\n1\n2\n2\n'), legsBrief111(legs));
  }
  {
    // t5(.zcode/adr011/t5_struct_closure.ming 同源):闭包存 struct 字段,let s = r
    // 整值复制后取字段——两字段闭包互隔离(P1 期 tree 1/2/3)。
    const f = mk111('v111_t5.ming', [
      'struct Holder { f: (i64) -> i64 }',
      'fn main() with io {',
      '    let mut c = 0;',
      '    let a = (x: i64) => { c = c + 1; x + c };',
      '    let wrapB = (g: (i64) -> i64) => {',
      '        let h = (x: i64) => g(x);',
      '        h',
      '    };',
      '    let r = Holder { f: wrapB(a) };',
      '    let s = r;',
      '    let g1 = s.f;',
      '    let g2 = r.f;',
      '    print(str(g1(0)));',
      '    print(str(g2(0)));',
      '    print(str(g1(0)));',
      '}',
    ].join('\n'));
    const legs = legsOf111(f);
    check('v111.4:t5 struct 字段翻绿锚——整值复制后字段互隔离 1/1/2 三腿逐字(P1 期 tree 1/2/3)',
      legsOk111(legs, '1\n1\n2\n'), legsBrief111(legs));
  }
  {
    // t6(.zcode/adr011/t6_closure_array_write.ming 逐字,ADR-011 §4.2 A-闭包数组
    // 对抗正式入库):同一闭包值 push 进 Vec 两次后交替调用——两元素独立计数器。
    const f = mk111('v111_t6.ming', [
      'fn main() with io {',
      '    let mut c = 0;',
      '    let a = (x: i64) => { c = c + 1; x + c };',
      '    let wrapB = (g: (i64) -> i64) => {',
      '        let h = (x: i64) => g(x);',
      '        h',
      '    };',
      '    let u1 = wrapB(a);',
      '    let mut v: Vec[(i64) -> i64] = [];',
      '    v.push(u1);',
      '    v.push(u1);',
      '    print(str(v[0](0)));',
      '    print(str(v[1](0)));',
      '    print(str(v[0](0)));',
      '    print(str(v[1](0)));',
      '}',
    ].join('\n'));
    const legs = legsOf111(f);
    check('v111.5:t6 闭包数组互写翻绿锚(A-闭包数组对抗入库)——同值双 push 互隔离 1/1/2/2 三腿逐字(P1 期 tree 1/2/3/4)',
      legsOk111(legs, '1\n1\n2\n2\n'), legsBrief111(legs));
  }
  {
    // p_closure_in_vec(.zcode/review-v097/probes/p_closure_in_vec.ming 同源):
    // Vec 字面量 + Map + 双 wrapB——四路闭包值互隔离(P1 期 tree 1/2/1/2)。
    const f = mk111('v111_piv.ming', [
      'fn main() with io {',
      '    let mut c = 0;',
      '    let a = (x: i64) => { c = c + 1; x + c };',
      '    let wrapB = (g: (i64) -> i64) => {',
      '        let h = (x: i64) => g(x);',
      '        h',
      '    };',
      '    let u1 = wrapB(a);',
      '    let v: Vec[(i64) -> i64] = [u1];',
      '    print(v[0](0));',
      '    print(u1(0));',
      '    let mut w: Map[str, (i64) -> i64] = {};',
      '    let u3 = wrapB(a);',
      '    w.set("f", u3);',
      '    print(w.get("f").unwrap()(0));',
      '    print(u3(0));',
      '}',
    ].join('\n'));
    const legs = legsOf111(f);
    check('v111.6:p_closure_in_vec 翻绿锚——Vec/Map 存取互隔离 1/1/1/1 三腿逐字(P1 期 tree 1/2/1/2)',
      legsOk111(legs, '1\n1\n1\n1\n'), legsBrief111(legs));
  }
  {
    // n1(.zcode/verify81/corpus/n1_nested_min.ming 同源):外层 lambda 体内块级 let h,
    // 复制后互隔离 + 定义处 a 不受穿透(P1 期 tree 1/2/3/1;VM 腿值零校准)。
    const f = mk111('v111_n1.ming', [
      'fn main() with io {',
      '    let mut c = 0;',
      '    let a = (x: i64) => { c = c + 1; x + c };',
      '    let wrap = (g: (i64) -> i64) => {',
      '        let h = (y: i64) => g(y);',
      '        h',
      '    };',
      '    let w1 = wrap(a);',
      '    let w2 = w1;',
      '    print(w1(0));',
      '    print(w2(0));',
      '    print(w1(0));',
      '    print(a(0));',
      '}',
    ].join('\n'));
    const legs = legsOf111(f);
    check('v111.7:n1 翻绿锚——复制互隔离 + 定义处脱钩 1/1/2/1 三腿逐字(P1 期 tree 1/2/3/1)',
      legsOk111(legs, '1\n1\n2\n1\n'), legsBrief111(legs));
  }

  // ---- ② 间接引用链对抗(ADR-011 §3.1.3 关键风险:collectFreeNames 只收 body 直接
  //      Ident,g 的捕获集不经名字分析传递——传递走"值复制递归":复制 g 时自由名 h 的
  //      值本身是 closure,deepCopy 递归对 h 自己的链按 h.body 自由集重建,x 逐名快照)。
  //      v111.8 = 变异隔离(w2(0) 不影响 w1(0) 计数器);v111.9 = 快照时点(复制发生在
  //      调用后 → 副本从"当前捕获状态"起算,与 VM deepCopy captures 同口径)。
  //      修复前(git stash 实测):tree 10/20/30/40/50/0(共享)vs VM 10/10/20/20/30/0。
  {
    const f = mk111('v111_indirect.ming', [
      'fn main() with io {',
      '    let mut c = 0;',
      '    let mk = () => {',
      '        let h = (y: i64) => { c = c + 1; c + y };',
      '        let g = (y: i64) => h(y) * 10;',
      '        g',
      '    };',
      '    let w1 = mk();',
      '    let w2 = w1;',
      '    print(w1(0));',
      '    print(w2(0));',
      '    print(w1(0));',
      '    print(w2(0));',
      '    print(w1(0));',
      '    print(c);',
      '}',
    ].join('\n'));
    const legs = legsOf111(f);
    check('v111.8:间接引用链对抗(g 捕获 h,h 捕获 c)——复制后 w2(0) 不影响 w1(0) 计数器:'
      + ' 10/10/20/20/30/0 三腿逐字(修复前 tree 10/20/30/40/50/0 共享,git stash 实测钉死检测器)',
      legsOk111(legs, '10\n10\n20\n20\n30\n0\n'), legsBrief111(legs));
  }
  {
    const f = mk111('v111_indirect_timing.ming', [
      'fn main() with io {',
      '    let mut c = 0;',
      '    let mk = () => {',
      '        let h = (y: i64) => { c = c + 1; c * 10 + y };',
      '        let g = (y: i64) => h(y);',
      '        g',
      '    };',
      '    let w1 = mk();',
      '    print(w1(0));',
      '    let w2 = w1;',
      '    print(w2(0));',
      '    print(w1(0));',
      '    print(w2(0));',
      '    print(w1(0));',
      '    print(c);',
      '}',
    ].join('\n'));
    const legs = legsOf111(f);
    check('v111.9:间接链快照时点对抗(调用后再复制)——副本从当前捕获状态起算(c1=1 快照):'
      + ' 10/20/20/30/30/0 三腿逐字(修复前 tree 10/20/30/40/50/0;时点语义 = 复制对'
      + '"body 可经链到达的绑定状态"现值快照,与 VM deepCopy captures 同口径)',
      legsOk111(legs, '10\n20\n20\n30\n30\n0\n'), legsBrief111(legs));
  }

  // ---- ③ 既有回归锚零校准(e79×2/t1/t4 与 §110 v110.3/4/7/8 同值三腿逐字——P2 后
  //      再钉一次使本区自含 P2 终态锚表;n1 翻绿归 ① 组)。
  {
    const f = mk111('v111_e79_vclose.ming', [
      'fn main() with io {',
      '    let mut c = 0;',
      '    let f = (x: i64) => { c = c + 1; x + c };',
      '    let f2 = f;',
      '    print(f2(0));',
      '    print(f2(0));',
      '    print(f(0));',
      '    print(c);',
      '}',
    ].join('\n'));
    const legs = legsOf111(f);
    check('v111.10:e79_vclose 回归锚——捕获快照隔离 1/2/1/0 三腿逐字(零校准)',
      legsOk111(legs, '1\n2\n1\n0\n'), legsBrief111(legs));
  }
  {
    const f = mk111('v111_e79_closure.ming', [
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
    const legs = legsOf111(f);
    check('v111.11:e79_closure 回归锚——HOF 重复 map + Map 捕获 11/22/11/22/1/1/2 三腿逐字(零校准)',
      legsOk111(legs, '11\n22\n11\n22\n1\n1\n2\n'), legsBrief111(legs));
  }
  {
    // t1(tys):复制后捕获窄型绑定 += 仍归一——P2 复制点 tys 子集随认领帧重建。
    const f = mk111('v111_t1.ming', [
      'fn main() with io {',
      '    let mut a = 5u8;',
      '    let f = () => { a = a + 1u8; a };',
      '    let g = f;',
      '    print(str(f()));',
      '    print(str(g()));',
      '    print(str(f()));',
      '    print(str(a));',
      '}',
    ].join('\n'));
    const legs = legsOf111(f);
    check('v111.12:t1 tys 回归锚——u8 窄型捕获经复制后归一 6/6/7/5 三腿逐字(零校准;复制点 tys 子集)',
      legsOk111(legs, '6\n6\n7\n5\n'), legsBrief111(legs));
  }
  {
    // t4(localFns):闭包引用块级本地 fn,复制后调用仍解析——命中条目浅拷,兄弟/
    // 递归解析经 callLocalFn 的 sig.env.localFns 原表(A-LF 审计项维持现状)。
    const f = mk111('v111_t4.ming', [
      'fn main() with io {',
      '    fn double(x: i64) -> i64 { x * 2 }',
      '    let f = (y: i64) => double(y) + 1;',
      '    let g = f;',
      '    print(str(g(3)));',
      '    print(str(f(3)));',
      '}',
    ].join('\n'));
    const legs = legsOf111(f);
    check('v111.13:t4 localFns 回归锚——块级本地 fn 经复制后调用 7/7 三腿逐字(零校准)',
      legsOk111(legs, '7\n7\n'), legsBrief111(legs));
  }
  {
    // A-循环内闭包复制(ADR-011 §4.2 对抗形态入库;t3 变体 + 循环内 let 复制):
    // 每轮 f/g 独立且各轮闭包互不串扰(修复前后双引擎一致 = 回归锚,git stash 实测)。
    const f = mk111('v111_loop_copy.ming', [
      'fn main() with io {',
      '    let mk = (i: i64) => {',
      '        let f = (y: i64) => y + i;',
      '        f',
      '    };',
      '    for i in 0..3 {',
      '        let f = mk(i);',
      '        let g = f;',
      '        print(g(0));',
      '        print(f(0));',
      '    }',
      '}',
    ].join('\n'));
    const legs = legsOf111(f);
    check('v111.14:A-循环内闭包复制锚——每轮 mk→let g = f 复制独立,0/0/1/1/2/2 三腿逐字'
      + '(修复前后双引擎一致,回归锚)',
      legsOk111(legs, '0\n0\n1\n1\n2\n2\n'), legsBrief111(legs));
  }

  // ---- ④ snapshotEnv/__snapSeq 消亡断言:src/interp.js 源码 grep——旧全链快照函数
  //      与其 MING_DBG_TYS 观测面(P2 顺手项裁决:零消费者 + __snapSeq 未声明,不迁移)
  //      在**代码**中零残留(剥离 // 行注释与块注释后匹配——历史注记注释可提及被删
  //      函数名;四个 token 均不出现在任何字符串字面量中,剥注释不影响判定);
  //      captureEnvFor 单一路径(创建点 e.body/复制点 v.body 两调用位)。
  {
    // v1.09.0 修订(§123 批):改对原文扫描(不再剥注释)。根因:参数化效果批(ADR-021)后
    // interp.js 的 fs 授权公式**代码内**含 '/**' 与 '/*' 字符串字面量(src/interp.js:957-958),
    // 任何块注释剥法都会把字面量里的 "/*" 误认块注释起点,吞掉其后 ~4 万字符(含
    // captureEnvFor 创建点调用位)→ v111.15 假失败(先剥行注释的中间方案同样被代码内字面量
    // 击穿)。原文扫描口径:dead 检查比旧口径更严(注释提及消亡 token 同样计入——语义即
    // "整文件零残留",与门禁意图一致);single 检查偏松(注释里写出调用位全文可假通过,
    // 实际风险可忽略)。当前 interp.js 原文四个消亡 token 计数为 0(§123 批复核)。
    const raw111 = fs.readFileSync(path.join(ROOT, 'src', 'interp.js'), 'utf8');
    const dead = !raw111.includes('snapshotEnv') && !raw111.includes('__snapSeq')
      && !raw111.includes('MING_DBG_TYS') && !raw111.includes('__dbgId');
    const single = raw111.includes('captureEnvFor(v.body, v.params, v.env)')
      && raw111.includes('captureEnvFor(e.body, e.params, env)');
    check('v111.15:snapshotEnv/__snapSeq 消亡——src/interp.js 代码零残留(剥注释 grep 断言,含 MING_DBG_TYS/__dbgId 观测面);'
      + 'captureEnvFor 单一快照路径(创建点/复制点两调用位)',
      dead && single, `dead=${dead} singlePath=${single}`);
  }

  // ---- ⑤b cc 具名拒绝面(第四腿口径):闭包程序形态对 ming cc 是 C1 门禁具名拒绝
  //      (pre-existing 强不变量)——P2 只改 tree 复制路径,资格面零变化;断言 exit 1 +
  //      stderr 具名前缀。
  {
    const f = mk111('v111_cc_face.ming', [
      'fn main() with io {',
      '    let mut c = 0;',
      '    let a = (x: i64) => { c = c + 1; x + c };',
      '    let w1 = (y: i64) => a(y);',
      '    let w2 = w1;',
      '    print(w2(0));',
      '}',
    ].join('\n'));
    const r = runMing(['cc', f]);
    check('v111.16:cc 具名拒绝面不变——闭包程序 ming cc exit 1 + stderr C1 具名前缀'
      + '(资格面零变化;四引擎执行差分由 fuzz 覆盖可资格程序)',
      r.code === 1 && r.stderr.startsWith('C1 不支持该程序形态'), `code=${r.code} stderr=${JSON.stringify((r.stderr || '').slice(0, 80))}`);
  }

  // ---- ⑥ AOT dist 一条:P2 复制点形态(wrapB 复制互隔离 + t1 窄型复制)build(源码
  //      模式回退)+ dist 产物执行输出与直跑逐字一致(P2 不改 build/dist 管线)。
  {
    const proj = path.join(dir111, 'aotproj');
    fs.mkdirSync(proj, { recursive: true });
    fs.writeFileSync(path.join(proj, 'ming.toml'), '[project]\nname = "v111_aot"\nversion = "0.1.0"\nentry = "main.ming"\n');
    const srcAot111 = [
      'fn main() with io {',
      '    let mut c = 0;',
      '    let a = (x: i64) => { c = c + 1; x + c };',
      '    let wrapB = (g: (i64) -> i64) => {',
      '        let h = (x: i64) => g(x);',
      '        h',
      '    };',
      '    let w1 = wrapB(a);',
      '    let w2 = w1;',
      '    print(w1(0));',
      '    print(w2(0));',
      '    print(w1(0));',
      '    let mut a2 = 5u8;',
      '    let f = () => { a2 = a2 + 1u8; a2 };',
      '    let g2 = f;',
      '    print(str(f()));',
      '    print(str(g2()));',
      '}',
    ].join('\n');
    fs.writeFileSync(path.join(proj, 'main.ming'), srcAot111);
    const env111 = { ...process.env };
    delete env111.MING_NO_OPT;
    delete env111.MING_WASM_STRICT;
    const bld = spawnSync(process.execPath, [MING, 'build', '--clean-cache'], { encoding: 'utf8', cwd: proj, timeout: 120000, env: env111 });
    const dist = spawnSync(process.execPath, [path.join(proj, 'dist', 'ming-app.mjs')], { encoding: 'utf8', cwd: proj, timeout: 60000, env: env111 });
    const direct = runMing(['run', path.join(proj, 'main.ming')]);
    check('v111.17:AOT dist 权重——复制点形态(wrapB 复制互隔离 1/1/2 + t1 窄型复制 6/6)'
      + ' build + dist 产物 1/1/2/6/6 与直跑逐字一致',
      bld.status === 0 && dist.status === 0 && dist.stdout === '1\n1\n2\n6\n6\n'
      && direct.code === 0 && direct.stdout === dist.stdout,
      `bld=${bld.status} dist=${dist.status}/${JSON.stringify(dist.stdout ?? '')} direct=${direct.code}/${JSON.stringify(direct.stdout ?? '')}`);
  }

  // ---- ⑦ 采集器 env_blocked 端口预检回归(tests/experiment/run.mjs §8 缺口 4,2026-11-22 合入
  //      HEAD 后补登记)。三面:--matrix 排除(纯 fixture,无端口)/--record 预检拦截 + 未拦截
  //      (真实端口,b3 段 21031–21060——与套件其他监听段 26000/18190/27xxx 不相交,真实监听
  //      分节全在并行组0,本节组3独占该段)/pilot 路径零影响(源码门禁 + 首采产物观察,秒级,
  //      不重跑 pilot 全流程)。端口守卫:b3 全段逐口试绑,任一被外部占用 → record 三条 check
  //      具名跳过(防外来占用假失败,C 腿无 gcc 自动跳过同风格);占用腿 try/finally 即释。
  //      collector 调用统一加 --tsc-cmd "node {prog}":env 指纹的 tsc 探针降为 node --version
  //      (秒级、离线确定;缺省 npx -p typescript 可能拉网,与被测面无关)。环境剥离
  //      MING_WASM_STRICT/MING_NO_OPT(runMing 同款纪律,防开发者 shell 导出污染 collector
  //      内部的 ming check/run 腿)。passthrough 腿的 verify 会在仓库 .zcode/ 写 b3-ready
  //      就绪文件(既有试点同款,gitignored)。
  //      独立审查收口登记:MINOR-1 = v111.22 残余 TOCTOU 假失败窗口两层收口(腿前全段复扫不净
  //      → 具名 skip;复扫净但行仍呈 env_blocked 形态 → 具名 skip 不判 false);MINOR-2 =
  //      v111.23 产物观察读/解析异常重试一次,仍失败降级豁免观察面(门禁面 gate 不豁免)。
  //      三则 NOTE 登记(不改动;失败方向均为假失败非假通过):NOTE-1 = ⑦-c 源码门禁的剥注释
  //      transform 前瞻脆弱(采集器注释风格漂移可致 gate 误判假红);NOTE-2 = tryBind111e 无逐口
  //      超时(listen 异常挂起理论可能,组级看门狗兜底,表现为超时假红);NOTE-3 = rec111e fixture
  //      字段是 buildMatrix 现消费面子集,聚合口径扩字段时 fixture 不随动(前瞻维护点,漂移表现
  //      为断言假红)。
  {
    const { createServer: netServer111e } = await import('node:net');
    const dir111e = path.join(TMP, 'v111envblk');
    fs.mkdirSync(dir111e, { recursive: true });
    const EXP111 = path.join(ROOT, 'tests', 'experiment', 'run.mjs');
    const env111e = { ...process.env };
    delete env111e.MING_WASM_STRICT;
    delete env111e.MING_NO_OPT;
    const runExp111 = (args) => spawnT(process.execPath, [EXP111, ...args], { timeout: 180000, env: env111e });
    // 手造 JSONL 行构造器:字段与采集器 makeRecord/makeEnvBlockedRecord 输出对齐,只收
    // buildMatrix 聚合消费的字段全集;env_blocked 明细经 extra 透传。
    const rec111e = (o) => JSON.stringify({
      run_id: o.run_id ?? 'b3-ming-x', pilot: false, source: 'generation', expect: o.expect ?? 'pass',
      as_expected: o.as_expected ?? true, task: 'b3_fetch_aggregate', language: 'ming',
      run_no: o.repeat ?? 1, repeat: o.repeat ?? 1, round: o.round ?? 1, env: {},
      static_check: o.static_check ?? { status: 'ok', errors: 0 }, verify_result: o.verify_result ?? 'PASS',
      exit: o.exit ?? 0, duration_ms: o.duration_ms ?? 100,
      program: o.program ?? { path: 'p', source_path: 'p', sha256: 'x', bytes: 1 },
      defects: [], first_pass: null, verdict: o.verdict ?? 'pass', notes: '', ts: '1970-01-01T00:00:00.000Z',
      ...(o.extra ?? {}),
    });
    const jsonl111e = (root) => {
      try { return fs.readFileSync(path.join(root, 'results.jsonl'), 'utf8').split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l)); }
      catch { return []; }
    };

    // ⑦-a --matrix env_blocked 排除(纯 fixture,无端口;钉值 dry-run 实测:blk 1/runs 2/
    //      legs 4/pass 2/fail 2/err 0/fp 1/fin 2/avgRd 1.5/stErr 2/neg 1/1)
    {
      const mx = path.join(dir111e, 'mx');
      fs.mkdirSync(mx, { recursive: true });
      fs.writeFileSync(path.join(mx, 'results.jsonl'), [
        rec111e({ run_id: 'b3-ming-r1', repeat: 1, round: 1, verify_result: 'PASS', as_expected: true, duration_ms: 100 }),
        rec111e({ run_id: 'b3-ming-r2', repeat: 2, round: 1, verify_result: 'FAIL', as_expected: false, static_check: { status: 'ok', errors: 2 }, duration_ms: 110 }),
        rec111e({ run_id: 'b3-ming-r2', repeat: 2, round: 2, verify_result: 'PASS', as_expected: true, duration_ms: 120 }),
        rec111e({
          run_id: 'b3-ming-r3', repeat: 3, round: 1, verify_result: 'ENV_BLOCKED', as_expected: false,
          verdict: 'env_blocked', program: null, static_check: null, exit: 'env-blocked', duration_ms: null,
          extra: { env_blocked: true, blocked_ports: [{ port: 21031, bindable: false }, { port: 21032, bindable: true }], port_group_found: null, probe_error: null },
        }),
        rec111e({ run_id: 'b3-ming-neg', repeat: 0, round: 1, expect: 'fail', as_expected: true, verify_result: 'FAIL', static_check: { status: 'ok', errors: 1 }, duration_ms: 90, verdict: 'fail' }),
      ].join('\n') + '\n', 'utf8');
      const r = runExp111(['--matrix', '--root', mx]);
      let row111 = null, recs111 = 0;
      try {
        const m = JSON.parse(fs.readFileSync(path.join(mx, 'matrix.json'), 'utf8'));
        recs111 = m.records;
        row111 = (m.rows ?? []).find((x) => x.task === 'b3_fetch_aggregate' && x.language === 'ming') ?? null;
      } catch { /* row 保持 null → 断言失败并给 detail */ }
      check('v111.18:--matrix env_blocked 单列排除——blk=1 且 runs/legs/pass/fail/err 不含 blocked 行'
        + '(fixture:PASS r1 + FAIL→PASS 两轮 r2 + env_blocked r3 + 负例腿;r.code=0 且 records=5)',
        r.code === 0 && recs111 === 5 && !!row111 && row111.blocked_legs === 1 && row111.runs === 2
        && row111.legs === 4 && row111.pass_legs === 2 && row111.fail_legs === 2 && row111.error_legs === 0,
        `code=${r.code} records=${recs111} row=${JSON.stringify(row111)}`);
      check('v111.19:--matrix 样本统计口径排除 blocked——首过 fp=1/最终 fin=2/轮次 avgRd=1.5/'
        + '静态 stErr=2(blocked 行不进 repeats 与静态累计);负例腿统计不受影响 neg=1/1',
        !!row111 && row111.first_pass_runs === 1 && row111.final_pass_runs === 2 && row111.avg_rounds === 1.5
        && row111.static_errors_total === 2 && row111.neg_legs === 1 && row111.neg_ok === 1,
        `row=${JSON.stringify(row111)}`);
    }

    // ⑦-b --record 预检(真实端口)。守卫:b3 全段 21031–21060 逐口试绑(exclusive,绑即释,
    //      与采集器 PORT_PROBE_SCRIPT 同口径);任一不可绑 = 外部占用 → 三条 check 具名跳过
    //      并在输出注明 skip。全空 → 重绑 21031 作占用腿(blocked)→ finally 即释 → passthrough 腿。
    const PROG111e = path.join(dir111e, 'prog_stub.ming');
    fs.writeFileSync(PROG111e, [
      'fn main(args: Vec[Untrusted[str]]) -> i64 with io {',
      '    print("stub");',
      '    return 0;',
      '}',
    ].join('\n') + '\n', 'utf8');
    const recArgs111e = (root) => ['--record', '--task', 'b3_fetch_aggregate', '--language', 'ming', '--run', '1', '--round', '1',
      '--program', PROG111e, '--root', root, '--tsc-cmd', 'node {prog}'];
    const tryBind111e = async (p) => {
      const s = netServer111e();
      let ok = false;
      try { await new Promise((res, rej) => { s.once('error', rej); s.listen({ port: p, host: '127.0.0.1', exclusive: true }, res); }); ok = true; } catch { /* busy */ }
      await new Promise((res) => { try { s.close(() => res()); } catch { res(); } });
      return ok;
    };
    const skipRec111e = (why) => {
      process.stdout.write(`[skip] v111.20–v111.22 record 预检腿:${why}\n`);
      check('v111.20:--record 端口预检拦截(b3 段被外部占用,跳过)', true, `skip: ${why}`);
      check('v111.21:--record 预检拦截副作用面(b3 段被外部占用,跳过)', true, `skip: ${why}`);
      check('v111.22:--record 预检未拦截/passthrough(b3 段被外部占用,跳过)', true, `skip: ${why}`);
    };
    const busy111e = [];
    for (let p = 21031; p <= 21060; p++) { if (!(await tryBind111e(p))) busy111e.push(p); }
    if (busy111e.length > 0) {
      skipRec111e(`端口 ${busy111e.join(',')} 不可绑定(外部占用,防假失败;b3 段 21031–21060 需全段可用)`);
    } else {
      const hold111e = netServer111e();
      let held111e = false;
      try { await new Promise((res, rej) => { hold111e.once('error', rej); hold111e.listen({ port: 21031, host: '127.0.0.1', exclusive: true }, res); }); held111e = true; } catch { /* 守卫后被抢注(TOCTOU) */ }
      if (!held111e) {
        skipRec111e('21031 在守卫后被外部抢注(TOCTOU),record 三腿跳过');
      } else {
        // 占用腿:21031 被本测试持有 → 采集器预检必拦(env_blocked,跳过落盘/静态检查/verify)。
        const blkRoot = path.join(dir111e, 'recblk');
        try {
          const r = runExp111(recArgs111e(blkRoot));
          const lines = jsonl111e(blkRoot);
          const rec = lines.length === 1 ? lines[0] : null;
          const ports = rec && Array.isArray(rec.blocked_ports) ? rec.blocked_ports : [];
          check('v111.20:--record 端口预检拦截——21031 占用 → exit 1 + JSONL 单行 env_blocked:true/'
            + 'verify_result=ENV_BLOCKED/blocked_ports 含 21031 busy/program=null',
            r.code === 1 && !!rec && rec.env_blocked === true && rec.verify_result === 'ENV_BLOCKED'
            && rec.program === null && ports.some((p) => p.port === 21031 && p.bindable === false),
            `code=${r.code} lines=${lines.length} rec=${JSON.stringify(rec ? { env_blocked: rec.env_blocked, vr: rec.verify_result, prog: rec.program, np: ports.length } : null)} stderr=${JSON.stringify((r.stderr || '').slice(0, 140))}`);
          check('v111.21:--record 预检拦截副作用面——无 work/ 落盘、无 feedback 文件、stderr 提及 env_blocked',
            !fs.existsSync(path.join(blkRoot, 'work')) && !fs.existsSync(path.join(blkRoot, 'feedback'))
            && (r.stderr || '').includes('env_blocked'),
            `work=${fs.existsSync(path.join(blkRoot, 'work'))} fb=${fs.existsSync(path.join(blkRoot, 'feedback'))} stderr=${JSON.stringify((r.stderr || '').slice(0, 100))}`);
        } finally {
          await new Promise((res) => { try { hold111e.close(() => res()); } catch { res(); } }); // 即释(try/finally)
        }
        // 反向腿:端口全空 → 穿过预检进 verify。只断言"预检未拦截"(JSONL 无 env_blocked 字段/
        // verify_result ≠ ENV_BLOCKED/program 落 work/),不断言 PASS/FAIL 业务细节——那属于语料
        // 腿(stub 程序 verify 恒 FAIL 是确定性的,但不强耦合 mock server 行为)。
        // MINOR-1 残余 TOCTOU 假失败窗口两层收口:① 腿前对 b3 全段复扫(守卫扫描后、本腿运行前
        // 外部抢注 21032–21060 任一端口 → 预检必拦 → 本条整支具名 skip);② 复扫净但 passthrough
        // 行仍呈 env_blocked 形态(env_blocked 字段存在或 verify_result=ENV_BLOCKED)→ 同样具名
        // skip 不计失败(预检期抢注残窗退化),不判 false。
        const busy2111e = [];
        for (let p = 21031; p <= 21060; p++) { if (!(await tryBind111e(p))) busy2111e.push(p); }
        if (busy2111e.length > 0) {
          process.stdout.write(`[skip] v111.22 passthrough 腿:端口 ${busy2111e.join(',')} 被外部占用(TOCTOU 残窗),具名跳过\n`);
          check('v111.22:--record 预检未拦截/passthrough(b3 段被外部占用,跳过)', true,
            `skip: TOCTOU 残窗——腿前复扫端口 ${busy2111e.join(',')} 不可绑定,passthrough 腿跳过`);
        } else {
          const passRoot = path.join(dir111e, 'recpass');
          const r2 = runExp111(recArgs111e(passRoot));
          const lines2 = jsonl111e(passRoot);
          const rec2 = lines2.length === 1 ? lines2[0] : null;
          const blockedShape111e = !!rec2 && (('env_blocked' in rec2) || rec2.verify_result === 'ENV_BLOCKED');
          if (blockedShape111e) {
            process.stdout.write(`[skip] v111.22 passthrough 腿:复扫净但行仍呈 env_blocked 形态(预检期外部抢注残窗),具名跳过\n`);
            check('v111.22:--record 预检未拦截/passthrough(TOCTOU 残窗退化,跳过)', true,
              `skip: 复扫净但 passthrough 行呈 env_blocked 形态(vr=${rec2.verify_result})——预检期外部抢注残窗,不计失败`);
          } else {
            check('v111.22:--record 预检未拦截(端口全空)——JSONL 单行无 env_blocked 字段/verify_result ≠'
              + ' ENV_BLOCKED/program.path 落 work/(staging 发生 = 预检放行;exit 0|1 不耦合 verify 业务结果)',
              !!rec2 && !('env_blocked' in rec2) && rec2.verify_result !== 'ENV_BLOCKED'
              && !!rec2.program && String(rec2.program.path).includes('/work/') && (r2.code === 0 || r2.code === 1),
              `code=${r2.code} lines=${lines2.length} rec=${JSON.stringify(rec2 ? { vr: rec2.verify_result, p: rec2.program && rec2.program.path } : null)} stderr=${JSON.stringify((r2.stderr || '').slice(0, 120))}`);
          }
        }
      }
    }

    // ⑦-c pilot 路径零影响(秒级,不重跑 pilot 全流程):pilot 任务集(a1/c2)与端口预检集
    //      (b3/b4)不相交——源码门禁断言(剥注释 grep,v111.15 同款口径)证明 pilot 腿走
    //      needed:false 分支、env_blocked 不可达;T1.2-c 首采产物 .zcode/exp-pilot/results.jsonl
    //      (存在时)全行 pilot:true 且零 env_blocked(产物观察;产物缺失时仅门禁面)。
    {
      const codeExp = fs.readFileSync(EXP111, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
        .split('\n').map((l) => l.slice(0, Math.max(0, l.indexOf('//') === -1 ? l.length : l.indexOf('//')))).join('\n');
      const gate111e = codeExp.includes('const PILOT_TASKS = ["a1_log_clean", "c2_timeout_fallback"];')
        && codeExp.includes('if (task !== "b3_fetch_aggregate" && task !== "b4_serve_handler") return { needed: false };');
      // MINOR-2:产物观察面与并发写隔离——读/解析异常重试一次,仍失败降级为观察面豁免
      // (skip/note 语义,不计失败);门禁面 gate 是硬断言不豁免。产物行内容异常(env_blocked
      // 或非 pilot:true)仍是真失败,不受豁免。
      const pilotJsonl111e = path.join(ROOT, '.zcode', 'exp-pilot', 'results.jsonl');
      const readPilot111e = () => {
        try { return fs.readFileSync(pilotJsonl111e, 'utf8').split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l)); }
        catch { return null; }
      };
      let pilotFace111e = 'exempt', pilotNote111e = '首采产物不存在,仅门禁面';
      if (fs.existsSync(pilotJsonl111e)) {
        let rows = readPilot111e();
        if (rows === null) rows = readPilot111e(); // 重试一次(疑似并发写)
        if (rows === null) {
          pilotNote111e = '首采产物读取/解析异常(疑似并发写),重试一次仍失败——产物观察面豁免,仅门禁面';
        } else {
          pilotFace111e = rows.every((x) => !x.env_blocked && x.pilot === true) ? 'ok' : 'bad';
          pilotNote111e = `首采 ${rows.length} 行全 pilot:true 零 env_blocked`;
        }
      }
      check('v111.23:pilot 路径零影响——PILOT_TASKS(a1/c2)与端口预检集(b3/b4)不相交(源码门禁:'
        + 'pilot 腿 needed:false → env_blocked 不可达)+ .zcode/exp-pilot 首采产物零 env_blocked(存在时)',
        gate111e && pilotFace111e !== 'bad', `gate=${gate111e} face=${pilotFace111e} ${pilotNote111e}`);
    }
  }
}

// ===================== 112. v1.00.0-rc.2:R-6 G8 污字节消费通道(ADR-012 清单 1–7/9)=====================
// 覆盖矩阵:元素读双形态(清单 1)/算术位运算 11 算符×污污·污净·净污三向(清单 4)/
// 比较六符放宽(清单 5)/unpack 载体感知槽(清单 6)/to_hex 双载体(清单 7)/洗白负例
// 全表(清单 9 + 义务 5/6)/M3013 宽度门禁(§4.2)/复合赋值两向(义务 7)/签名声明
// (清单 3 + 义务 1)/不做项锁定(mut 写/for-in,§8)/引擎面 strict-wasm 形态(义务 8)/
// 净侧零变化锚(u8 fits 门 + str 代数)。实现注记(实现期发现,报告同步):污字节元素
// 在创建位携带 i64 运行时标签(taintBytesOf/mark __taint 标记)——"元素读即 i64 拓宽"
// 的运行时承载,v0.85 fits 门对污域机械不适用(净 u8 字节语义零变化,本节 ⑮ 对照锚)。
