secBegin('110');
{
  const dir110 = path.join(TMP, 'v110');
  fs.mkdirSync(dir110, { recursive: true });
  const mk110 = (name, src) => { const f = path.join(dir110, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const legsOf110 = (f) => [
    ['tree', runMing(['run', f, '--tree'])],
    ['默认', runMing(['run', f])],
    ['no-wasm', runMing(['run', f, '--no-wasm'])],
  ];
  const legsOk110 = (legs, out) => legs.every(([, r]) => r.code === 0 && r.stdout === out);
  const legsBrief110 = (legs) => legs.map(([n, r]) => `${n}:${r.code}/${JSON.stringify(r.stdout)}`).join(' ');
  // MING_STATS 采集(tree/nowasm 腿):stats 行走 stderr,尾行 JSON;失败返回 -1。
  const statsLeg110 = (f, legArgs) => {
    const r = runMing(['run', f, ...legArgs], { env: { MING_STATS: '1' } });
    const m = (r.stderr ?? '').match(/\{"instr".*"deepCopy":(\d+)(?:.*"alloc":(null|\d+))?(?:.*"callMethod":(\d+))?/);
    return m ? { deepCopy: Number(m[1]), alloc: m[2] === 'null' ? null : Number(m[2]), callMethod: m[3] === undefined ? null : Number(m[3]), code: r.code } : { deepCopy: -1, alloc: null, callMethod: null, code: r.code };
  };
  const statsTree110 = (f) => statsLeg110(f, ['--tree']);
  const statsNoWasm110 = (f) => statsLeg110(f, ['--no-wasm']);

  // ---- ① 创建过滤有效性(计数门):大容器 + 零自由闭包(p_big_parent 缩版 300/200)
  //      + 深链 × 大容器(8 层 × 50 元素 pad)。对照数字:HEAD 1702094 worktree 实测
  //      同口径 tree deepCopy = 1509(缩版)/ 4677(深链);改后 1206 / 853。
  //      缩版差值 −303 = 创建不再快照 big(vec 1 + 300 元素)+ main 帧 i/acc 两标量;
  //      深链差值 −3824 = 各层 pad/a_k 前缀快照消失(创建只拷自由名 a_{i-1} 单闭包值)。
  {
    const src110a = [
      'fn main() with io {',
      '    let mut big: Vec[i64] = [];',
      '    let mut i: i64 = 0;',
      '    while i < 300 { big.push(i); i += 1; }',
      '    let mut acc: i64 = 0;',
      '    {',
      '        let f = () => 1;',
      '        let mut k: i64 = 0;',
      '        while k < 200 {',
      '            let g = f;',
      '            acc += g();',
      '            k += 1;',
      '        }',
      '    }',
      '    print(acc);',
      '}',
    ].join('\n');
    const fa = mk110('v110_bigparent_small.ming', src110a);
    const legs = legsOf110(fa);
    const st = statsTree110(fa);
    const sw = statsNoWasm110(fa);
    check('v110.1:创建过滤有效性(大容器缩版)——零自由闭包 () => 1 定义于 300 元素 Vec 作用域 + 200 次 let 复制:'
      + ' 输出 200 三腿逐字;tree deepCopy ≤1250(实测 1206,HEAD 1509,−303 = big 快照面消失)'
      + ' 且 VM 腿强不变量 deepCopy=405/instr=43/alloc=300/callMethod=300 逐字',
      legsOk110(legs, '200\n') && st.deepCopy > 0 && st.deepCopy <= 1250
        && sw.deepCopy === 405 && sw.alloc === 300 && sw.callMethod === 300,
      `${legsBrief110(legs)} treeDeepCopy=${st.deepCopy} noWasmDeepCopy=${sw.deepCopy}/alloc=${sw.alloc}/cm=${sw.callMethod}`);
  }
  {
    const b = ['fn main() with io {', '    let a0 = (x: i64) => x + 0;'];
    for (let i = 1; i <= 8; i++) {
      b.push('    {');
      b.push(`        let mut pad${i}: Vec[i64] = [];`);
      b.push(`        let mut j${i}: i64 = 0;`);
      b.push(`        while j${i} < 50 { pad${i}.push(j${i}); j${i} += 1; }`);
      b.push(`        let a${i} = (x: i64) => a${i - 1}(x) + 1;`);
    }
    b.push('    let f = a8;');
    b.push('    print(f(0));');
    for (let i = 0; i < 8; i++) b.push('    }');
    b.push('}');
    const fb = mk110('v110_deep_pads.ming', b.join('\n'));
    const legs = legsOf110(fb);
    const st = statsTree110(fb);
    // P2 复校准(计数门,ADR-011 §5.4/复核位 #8 纪律:门槛 = 区分度,按实测校准,
    // "无指数"与"VM 逐字不变"不放宽):P1 期实测 853(上限 900)——P1 的复制路径
    // deepCopy(closure) 只拷重建链顶层帧(认领名住在 parent 级帧,顶层为空壳),嵌套
    // 捕获值递归停在首个空壳帧 = #82 缺陷在创建路径经嵌套值复制延续(祖父帧共享)。
    // P2 复制点过滤化后每个绑定边界对认领链完整快照(每条自由变量边恰复制一次,
    // 与 VM 递归 captures 深拷同语义)——实测 925(+72,3 层缩版逐层手数精确对账
    // P1 20/P2 32):增量全部来自链长 O(d²) 的合法快照,与 pad 尺寸无关(pad 快照面
    // 仍为 0,本门槛的区分度目的保持)。HEAD 4677 对照保留。
    check('v110.2:创建过滤有效性(深链 × 大容器)——8 层链每层 50 元素 pad(body 只引用上一层闭包):'
      + ' 输出 8 三腿逐字;tree deepCopy ≤1000(实测 925;HEAD 4677;P1 期 853,P2 复制点'
      + ' 全链快照语义修正 +72——增量随链长 O(d²) 非 pad 尺寸,计数不随 pad 尺寸乘开)',
      legsOk110(legs, '8\n') && st.deepCopy > 0 && st.deepCopy <= 1000,
      `${legsBrief110(legs)} treeDeepCopy=${st.deepCopy}`);
  }

  // ---- ② 四锚回归(期望值按实测钉死;tree 与 VM 腿分歧面 = #82 已知,P1 保持现状)
  {
    // e79_vclose(VM 探针 tree 对照;VM 腿回归锚)
    const f = mk110('v110_e79_vclose.ming', [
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
    const legs = legsOf110(f);
    check('v110.3:e79_vclose 锚——let f2 = f 捕获快照隔离 1/2/1/0 三腿逐字(P1 零校准)',
      legsOk110(legs, '1\n2\n1\n0\n'), legsBrief110(legs));
  }
  {
    // e79_closure(HOF 闭包;VM 腿回归锚)
    const f = mk110('v110_e79_closure.ming', [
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
    const legs = legsOf110(f);
    check('v110.4:e79_closure 锚——HOF 重复 map + Map 捕获 11/22/11/22/1/1/2 三腿逐字(P1 零校准)',
      legsOk110(legs, '11\n22\n11\n22\n1\n1\n2\n'), legsBrief110(legs));
  }
  {
    // n1(#82 H 验语料):外层 lambda 体内块级 let h,h 捕获外层形参 g,let w2 = w1 复制。
    // P1 期 tree 1/2/3/1(parent 帧共享,#82 已知分歧,现状钉)——P2 复制点过滤化后翻绿:
    // 三腿 1/1/2/1(计数器在 h.env 的 parent 帧,P2 经 captureEnvFor 按自由集重建,
    // g 逐名快照不再共享;VM 腿期望值逐字零校准)。
    const f = mk110('v110_n1.ming', [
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
    const legs = legsOf110(f);
    check('v110.5:n1 锚——复制后互隔离 1/1/2/1 三腿逐字(P2 翻绿校准,头注预登记;P1 期 tree 现状 1/2/3/1)',
      legsOk110(legs, '1\n1\n2\n1\n'), legsBrief110(legs));
  }
  {
    // n3(决定性锚):wrapA(直接返回 lambda,g 落拷贝体自身 env.vars → 复制天然隔离)
    // vs wrapB(块级 let h,g 在 parent 帧 → P1 期复制共享 1/2/3)。P2 复制点过滤化后
    // wrapA ≡ wrapB(双段 1/1/2)——块结构不可观察(P3),tree = VM 三腿逐字
    // (P2 翻绿校准,头注预登记;P1 期 tree 现状 1/1/2·1/2/3)。
    const f = mk110('v110_n3.ming', [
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
    const legs = legsOf110(f);
    check('v110.6:n3 决定性锚——wrapA ≡ wrapB 双段 1/1/2·1/1/2 三腿逐字(P2 翻绿校准,头注预登记;P1 期 tree wrapB 1/2/3)',
      legsOk110(legs, '1\n1\n2\n1\n1\n2\n'), legsBrief110(legs));
  }

  // ---- ③ tys 保真(t1 锚):闭包捕获窄型绑定,经复制后 += 仍归一(6/6/7/5;
  //      captureEnvFor 的 tys 子集随认领帧重建——tys 丢则第 3 值静默回绕 7→非归一值)
  {
    const f = mk110('v110_t1.ming', [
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
    const legs = legsOf110(f);
    check('v110.7:t1 tys 保真——u8 窄型捕获经 captureEnvFor 子集保留,复制后 f/g 各自 += 归一 6/6/7/5 三腿逐字',
      legsOk110(legs, '6\n6\n7\n5\n'), legsBrief110(legs));
  }

  // ---- ④ localFns 保真(t4 锚):闭包引用块级本地 fn,经复制后调用仍解析(t4 的
  //      double 在创建帧 localFns 命中 → captureEnvFor 认领条目浅拷;丢则 g(3)/f(3)
  //      未找到名 panic M4001)
  {
    const f = mk110('v110_t4.ming', [
      'fn main() with io {',
      '    fn double(x: i64) -> i64 { x * 2 }',
      '    let f = (y: i64) => double(y) + 1;',
      '    let g = f;',
      '    print(str(g(3)));',
      '    print(str(f(3)));',
      '}',
    ].join('\n'));
    const legs = legsOf110(f);
    check('v110.8:t4 localFns 保真——块级本地 fn 经 captureEnvFor 命中条目浅拷,复制后调用 7/7 三腿逐字',
      legsOk110(legs, '7\n7\n'), legsBrief110(legs));
  }

  // ---- ⑤ 求值等价:过滤链 vs 全量快照链对同一程序求值逐字——引用外层大容器
  //      (big 200 元素,闭包求和:漏捕获则 M4001/错值)+ body 内 let 遮蔽外层名
  //      (过近似收进自由集,owner=外层,多拷不可观察)+ 嵌套捕获链(h2 捕获 h1 与
      //      add 两个不同层 owner)。三腿逐字 19900/19900/100/10/1010/1010/1000。
  {
    const f = mk110('v110_eval_equiv.ming', [
      'fn main() with io {',
      '    let mut big: Vec[i64] = [];',
      '    let mut i: i64 = 0;',
      '    while i < 200 { big.push(i); i += 1; }',
      '    let s = () => {',
      '        let mut t: i64 = 0;',
      '        let mut j: i64 = 0;',
      '        while j < 200 { t += big.get(j).unwrap(); j += 1; }',
      '        t',
      '    };',
      '    let s2 = s;',
      '    print(s());',
      '    print(s2());',
      '    let g: i64 = 10;',
      '    let f = () => { let g: i64 = 100; g };',
      '    print(f());',
      '    print(g);',
      '    let base: i64 = 1000;',
      '    let mk = (add: i64) => {',
      '        let h1 = () => base + add;',
      '        let h2 = () => h1() + add;',
      '        h2',
      '    };',
      '    let w = mk(5);',
      '    let w2 = w;',
      '    print(w());',
      '    print(w2());',
      '    print(base);',
      '}',
    ].join('\n'));
    const legs = legsOf110(f);
    check('v110.9:求值等价——过滤链捕获大容器求和 19900×2 + 遮蔽形态 100/10 + 嵌套捕获链 1010×2/1000,三腿逐字'
      + '(漏捕获/错 owner 在此断言红)',
      legsOk110(legs, '19900\n19900\n100\n10\n1010\n1010\n1000\n'), legsBrief110(legs));
  }
  // ---- ⑤c 多层同名遮蔽(A-let多层 缩版;变异检测器):owner 解析必须"最近绑定层胜"
  //      (lookupVar 同口径)——外层 g=1 与 wrap 体块 g=100 同名,内层 h 捕获**中层** g;
  //      owner 解析变异(恒取最外层,ADR-011 §5.5 实验注入实测)时 tree 输出 8(错值)
  //      vs VM 107 = 双引擎分歧,本锚必抓。三腿逐字 107。
  {
    const f = mk110('v110_shadow_layers.ming', [
      'fn main() with io {',
      '    let g: i64 = 1;',
      '    let wrap = (p: i64) => {',
      '        let g: i64 = 100;',
      '        let h = () => g + p;',
      '        h',
      '    };',
      '    let f = wrap(7);',
      '    print(f());',
      '}',
    ].join('\n'));
    const legs = legsOf110(f);
    check('v110.10:多层同名遮蔽——内层 h 捕获中层块级 g(最近绑定层 owner),三腿逐字 107'
      + '(owner 解析变异恒取最外层时 tree 翻 8 = 实测验证本锚为检测器)',
      legsOk110(legs, '107\n'), legsBrief110(legs));
  }

  // ---- ⑤b 分歧锚翻绿(t2/t5/t6/p_closure_in_vec,.zcode 语料源码逐字入库):
  //      P1 期本组锁现状红值(复制路径 parent 浅拷未动,头注预登记"P2 落地时本组按
  //      翻绿值校准");P2 复制点过滤化后全部翻绿——容器/struct/Vec 边界的复制隔离
  //      与 VM 逐字(P2 校准,tree 腿翻绿值见各 check;VM 腿零校准)。
  {
    const f = mk110('v110_t2.ming', [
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
    const legs = legsOf110(f);
    check('v110.11:t2 容器存储锚翻绿——Map 值与 v[0] 互隔离 1/1/1/2/2 三腿逐字(P2 翻绿校准,头注预登记;P1 期 tree 1/1/1/2/3)',
      legsOk110(legs, '1\n1\n1\n2\n2\n'), legsBrief110(legs));
  }
  {
    const f = mk110('v110_t5.ming', [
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
    const legs = legsOf110(f);
    check('v110.12:t5 struct 字段锚翻绿——整值复制后字段互隔离 1/1/2 三腿逐字(P2 翻绿校准,头注预登记;P1 期 tree 1/2/3)',
      legsOk110(legs, '1\n1\n2\n'), legsBrief110(legs));
  }
  {
    const f = mk110('v110_t6.ming', [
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
    const legs = legsOf110(f);
    check('v110.13:t6 闭包数组互写锚翻绿(A-闭包数组对抗)——同值双 push 互隔离 1/1/2/2 三腿逐字(P2 翻绿校准,头注预登记;P1 期 tree 1/2/3/4)',
      legsOk110(legs, '1\n1\n2\n2\n'), legsBrief110(legs));
  }
  {
    const f = mk110('v110_piv.ming', [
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
    const legs = legsOf110(f);
    check('v110.14:p_closure_in_vec 锚翻绿——Vec/Map 存取互隔离 1/1/1/1 三腿逐字(P2 翻绿校准,头注预登记;P1 期 tree 1/2/1/2)',
      legsOk110(legs, '1\n1\n1\n1\n'), legsBrief110(legs));
  }

  // ---- ⑥ AOT dist 一条:含 lambda 程序按既有合同 AOT 字节码序列化具名回退源码模式,
  //      dist 产物执行输出与直跑逐字一致(P1 不改 build/dist 管线;权重路径一条)。
  {
    const proj = path.join(dir110, 'aotproj');
    fs.mkdirSync(proj, { recursive: true });
    fs.writeFileSync(path.join(proj, 'ming.toml'), '[project]\nname = "v110_aot"\nversion = "0.1.0"\nentry = "main.ming"\n');
    const srcAot110 = [
      'fn main() with io {',
      '    let mut a = 5u8;',
      '    let f = () => { a = a + 1u8; a };',
      '    let g = f;',
      '    print(str(f()));',
      '    print(str(g()));',
      '    print(str(f()));',
      '    print(str(a));',
      '}',
    ].join('\n');
    fs.writeFileSync(path.join(proj, 'main.ming'), srcAot110);
    const env110 = { ...process.env };
    delete env110.MING_NO_OPT;
    delete env110.MING_WASM_STRICT;
    const bld = spawnSync(process.execPath, [MING, 'build', '--clean-cache'], { encoding: 'utf8', cwd: proj, timeout: 120000, env: env110 });
    const dist = spawnSync(process.execPath, [path.join(proj, 'dist', 'ming-app.mjs')], { encoding: 'utf8', cwd: proj, timeout: 60000, env: env110 });
    const direct = runMing(['run', path.join(proj, 'main.ming')]);
    check('v110.15:AOT dist 权重——t1 形态(窄型捕获闭包)build(源码模式回退)+ dist 产物 6/6/7/5 与直跑逐字一致',
      bld.status === 0 && dist.status === 0 && dist.stdout === '6\n6\n7\n5\n'
      && direct.code === 0 && direct.stdout === dist.stdout,
      `bld=${bld.status} dist=${dist.status}/${JSON.stringify(dist.stdout ?? '')} direct=${direct.code}/${JSON.stringify(direct.stdout ?? '')}`);
  }
}

// ===================== 111. ADR-011 P2:复制点过滤化(#82 翻绿收官)=====================
// 文件所有权:§111 = 本区全部用例(Agent P2-A,ADR-011 P2)。
// 缺陷(#82 收官):tree 闭包复制点(deepCopy case 'closure')此前只深拷拷贝体自身
// env.vars,parent 帧浅拷共享(v0.97 审查 B1 回退后现状)——一切"已存在闭包值被再
// 复制"的边界(let/实参/返回/Vec/Map/struct 字段)上,两个闭包值经共享 parent 帧互写
// 可见,块结构成为可观察语义(n3 的 wrapA ≡ wrapB 在 VM 成立、在 tree 不成立)。
// P2 修复(src/interp.js):deepCopy closure 分支改用创建点同款 captureEnvFor
// (v.body, v.params, v.env)——复制 = 对"body 求值时可经 env 链按名到达的绑定状态"
// 做值快照(ADR-011 §2.1 语义等价论证:body 未引用的绑定不可经该闭包观察);嵌套
// 闭包值(自由变量的值本身是 closure)经 deepCopy 递归走同一函数——间接引用链
// (g 捕获 h,h 捕获 x)按值快照逐层传递:collectFreeNames 只收 body 直接 Ident(g),
// x 经 h 的值复制在 h 自己的链上再捕获,每个绑定值沿自由变量边恰复制一次(无 v0.97
// 回退修法的"vars 内嵌闭包 + parent 链重走"双路重复 2^n)。旧 snapshotEnv 删除
// (P1 后零调用点);其 MING_DBG_TYS/__dbgId 调试字段不迁移(全仓零消费者,
// __snapSeq 从未声明——MING_DBG_TYS=1 路径本就 ReferenceError 隐患,§111.15 grep 钉死)。
// vclose(VM 平面捕获)分支保持 #81 现状不动(captureEnvFor 是树引擎 closure 专属);
// 全部 VM 腿期望值零校准 = 强不变量(P2 不触 vm.js,任何 VM 漂移 = 实现越界)。
// P2 行为面(实测钉死,2026-11-21):
//   * 翻绿锚七条(§110 P1 期现状红值 → 本区翻绿值):n3/n1/t2/t5/t6/v81_4/
//     p_closure_in_vec tree 腿翻绿与 VM 腿逐字(ADR-011 §4.1 "C1 后"列全部兑现);
//     P1 期 tree 现状对照值保留在 §110 各 check 名(头注预登记的复校准)。
//   * 间接引用链对抗(ADR-011 §3.1.3 关键风险):修复前 tree 10/20/30/40/50(共享
//     计数器,git stash 实测)vs VM 10/10/20/20/30;修复后三腿 10/10/20/20/30/0。
//   * 回归锚零校准:e79_vclose/e79_closure/t1/t4 三腿逐字与 §110 同值;A-循环内
//     闭包复制(循环内 let 复制)修复前后双引擎一致(0/0/1/1/2/2)。
//   * 性能门槛(ADR-011 §5.4 G2,P2 后 min-of-5 实测):p_chain_22 tree 138ms/deepCopy
//     664(门 ≤250ms,多项式非指数)/p_big_parent 152ms、deepCopy 26,006(门 ≤250ms、
//     ≤28,000)/p_bind_closure_hot 837ms(门 ≤850)、deepCopy 5,000,004 逐字;计数门
//     v110.1/v110.2 与 P1 实测同值(零自由变量复制仍计 1 条目/iter)。
