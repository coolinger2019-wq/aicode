secBegin('107');
{
  const dir107 = path.join(TMP, 'v107');
  fs.mkdirSync(dir107, { recursive: true });
  const mk107 = (name, src) => { const f = path.join(dir107, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const legsOf107 = (f) => [
    ['默认', runMing(['run', f])],
    ['no-wasm', runMing(['run', f, '--no-wasm'])],
    ['no-opt', runMing(['run', f, '--no-opt'])],
    ['tree', runMing(['run', f, '--tree'])],
  ];
  const legsOk107 = (legs, out) => legs.every(([, r]) => r.code === 0 && r.stdout === out);
  const legsBrief107 = (legs) => legs.map(([n, r]) => `${n}:${r.code}/${JSON.stringify(r.stdout)}`).join(' ');
  const statsOf107 = (r) => {
    const lines = (r.stderr ?? '').split('\n').filter((l) => l.trim() !== '');
    const last = lines[lines.length - 1];
    if (last && last.startsWith('{')) { try { return JSON.parse(last); } catch { return null; } }
    return null;
  };
  const dc107 = (f, extra) => {
    const s = statsOf107(runMing(['run', f, ...extra], { env: { MING_STATS: '1' } }));
    return s ? s.deepCopy : null;
  };

  // 1) #79 原探针(架构师实证):push(Vec) 后调用方变异不得穿透 v[0]。
  const probe107 = mk107('v107_probe.ming', [
    'fn main() with io {',
    '    let mut w: Vec[i64] = [1];',
    '    let mut v: Vec[Vec[i64]] = [];',
    '    v.push(w);',
    '    w.push(2);',
    '    print(v[0].len());',
    '    print(w.len());',
    '}',
  ].join('\n'));
  const legsProbe107 = legsOf107(probe107);
  check('v107.1:#79 原探针——push(Vec) 后 w.push(2) 不穿透 v[0](四腿输出 1/2 逐字)',
    legsOk107(legsProbe107, '1\n2\n'), legsBrief107(legsProbe107));

  // 2) push(Map):Map 实参同样按值入容器。
  {
    const f = mk107('v107_push_map.ming', [
      'fn main() with io {',
      '    let mut m: Map[str, i64] = { "a": 1 };',
      '    let mut v: Vec[Map[str, i64]] = [];',
      '    v.push(m);',
      '    m.set("b", 2);',
      '    print(v[0].len());',
      '    print(m.len());',
      '}',
    ].join('\n'));
    const legs = legsOf107(f);
    check('v107.2:push(Map) 后调用方 m.set 不穿透 v[0](四腿输出 1/2 逐字)',
      legsOk107(legs, '1\n2\n'), legsBrief107(legs));
  }

  // 3) Map.set(str, Vec) 值位隔离:调用方变异 Vec 不穿透 Map 值位。
  {
    const f = mk107('v107_map_set.ming', [
      'fn main() with io {',
      '    let mut w: Vec[i64] = [7];',
      '    let mut mm: Map[str, Vec[i64]] = {};',
      '    mm.set("k", w);',
      '    w.push(8);',
      '    print(mm.get("k").unwrap().len());',
      '    print(w.len());',
      '}',
    ].join('\n'));
    const legs = legsOf107(f);
    check('v107.3:Map.set(str, Vec) 值位隔离——w.push(8) 不穿透 mm["k"](四腿输出 1/2 逐字)',
      legsOk107(legs, '1\n2\n'), legsBrief107(legs));
  }

  // 4) 同类漏拷贝面:insert / extend(元素引用入容器)+ 接收者原地语义对照。
  {
    const f = mk107('v107_insert_extend.ming', [
      'fn main() with io {',
      '    let mut w: Vec[i64] = [3];',
      '    let mut v: Vec[Vec[i64]] = [[9]];',
      '    v.insert(1, w);',
      '    w.push(4);',
      '    print(v[1].len());',
      '    print(w.len());',
      '    let mut src: Vec[Vec[i64]] = [[5]];',
      '    let mut dst: Vec[Vec[i64]] = [];',
      '    dst.extend(src);',
      '    src[0].push(6);',
      '    print(dst[0].len());',
      '    print(src[0].len());',
      '    let mut r: Vec[i64] = [1];',
      '    r.push(2);',
      '    print(r.len());',
      '    print(r[1]);',
      '}',
    ].join('\n'));
    const legs = legsOf107(f);
    check('v107.4:insert(Vec)/extend(Vec[Vec]) 实参隔离 + 接收者仍原地修改(四腿输出 1/2/1/2/2/2 逐字)',
      legsOk107(legs, '1\n2\n1\n2\n2\n2\n'), legsBrief107(legs));
  }

  // 5) 用户方法对照:mut self 原地修改生效、非 self 实参隔离(修复不改用户方法路径)。
  {
    const f = mk107('v107_user_method.ming', [
      'struct Box { v: Vec[i64] }',
      'trait Grow {',
      '    fn add(mut self, x: Vec[i64]) -> i64;',
      '}',
      'impl Grow for Box {',
      '    fn add(mut self, x: Vec[i64]) -> i64 {',
      '        self.v.push(x[0]);',
      '        return self.v.len();',
      '    }',
      '}',
      'fn main() with io {',
      '    let mut b = Box { v: [1] };',
      '    let mut arg: Vec[i64] = [2];',
      '    let n = b.add(arg);',
      '    print(n);',
      '    arg.push(3);',
      '    print(b.v.len());',
      '    print(arg.len());',
      '}',
    ].join('\n'));
    const legs = legsOf107(f);
    check('v107.5:用户方法对照——mut self 原地修改(self.v 长 2)+ 非 self 实参隔离(arg 长 2,四腿 2/2/2 逐字)',
      legsOk107(legs, '2\n2\n2\n'), legsBrief107(legs));
  }

  // 6) 拷贝恰好一次(内建方法):push(w[5]) 与 push(e[空]) 除实参外逐语句相同,
  //    deepCopy 差 = w 元素数 5(tree/VM 同口径;漏拷 = 0,双拷 = 10)。
  {
    const head = [
      'fn main() with io {',
      '    let mut w: Vec[i64] = [1, 2, 3, 4, 5];',
      '    let mut e: Vec[i64] = [];',
      '    let mut v: Vec[Vec[i64]] = [];',
    ];
    const tail = ['    print(w.len());', '    print(e.len());', '    print(v[0].len());', '}'];
    const pushW = mk107('v107_push_w.ming', [...head, '    v.push(w);', ...tail].join('\n'));
    const pushE = mk107('v107_push_e.ming', [...head, '    v.push(e);', ...tail].join('\n'));
    const treeW = dc107(pushW, ['--tree']), treeE = dc107(pushE, ['--tree']);
    const vmW = dc107(pushW, ['--no-wasm']), vmE = dc107(pushE, ['--no-wasm']);
    const dTree = treeW !== null && treeE !== null ? treeW - treeE : null;
    const dVm = vmW !== null && vmE !== null ? vmW - vmE : null;
    check('v107.6:内建方法实参拷贝恰好一次——push(w[5])/push(e[空]) deepCopy 差 = 5(tree/VM 同;漏拷=0/双拷=10)',
      dTree === 5 && dVm === 5, `tree=${treeW}/${treeE} d=${dTree} vm=${vmW}/${vmE} d=${dVm}`);
  }

  // 7) 用户方法对照(deepCopy 口径):VM 用户方法经 tree callUser 绑定拷贝(方法分发当前回落 tree)(差 = 5);
  //    tree 调用点 evalCall + callUser 绑定两次(差 = 10,pre-existing 参考口径)。
  //    若修复在用户方法路径叠加第二份拷贝,VM 差会变成 10。
  {
    const head = [
      'struct Box { v: Vec[i64] }',
      'trait T {',
      '    fn m(self, x: Vec[i64]) -> i64;',
      '}',
      'impl T for Box {',
      '    fn m(self, x: Vec[i64]) -> i64 { return x.len(); }',
      '}',
      'fn main() with io {',
      '    let b = Box { v: [] };',
      '    let mut w: Vec[i64] = [1, 2, 3, 4, 5];',
      '    let mut e: Vec[i64] = [];',
    ];
    const tail = ['    print(w.len());', '    print(e.len());', '}'];
    const mW = mk107('v107_user_w.ming', [...head, '    print(b.m(w));', ...tail].join('\n'));
    const mE = mk107('v107_user_e.ming', [...head, '    print(b.m(e));', ...tail].join('\n'));
    const treeW = dc107(mW, ['--tree']), treeE = dc107(mE, ['--tree']);
    const vmW = dc107(mW, ['--no-wasm']), vmE = dc107(mE, ['--no-wasm']);
    const dTree = treeW !== null && treeE !== null ? treeW - treeE : null;
    const dVm = vmW !== null && vmE !== null ? vmW - vmE : null;
    check('v107.7:用户方法实参不双拷——VM deepCopy 差 = 5(仅形参绑定一次;tree 两次 = 10)',
      dVm === 5 && dTree === 10, `tree=${treeW}/${treeE} d=${dTree} vm=${vmW}/${vmE} d=${dVm}`);
  }

  // 8) 配额对照:deepCopy 不计费(修复前 push 不拷贝、修复后拷贝但都不落 alloc 记账),
  //    同一 --max-alloc 下三腿退出码/stderr 逐字一致。
  {
    const qf = mk107('v107_quota.ming', [
      'fn main() with io {',
      '    let mut w: Vec[i64] = [1, 2];',
      '    let mut v: Vec[Vec[i64]] = [];',
      '    v.push(w);',
      '    print(v[0].len());',
      '}',
    ].join('\n'));
    const t1 = runMing(['run', qf, '--max-alloc', '2', '--tree']);
    const t2 = runMing(['run', qf, '--max-alloc', '2', '--no-wasm']);
    const t3 = runMing(['run', qf, '--max-alloc', '2', '--no-opt']);
    const ok1 = runMing(['run', qf, '--max-alloc', '3', '--tree']);
    const ok2 = runMing(['run', qf, '--max-alloc', '3', '--no-wasm']);
    const ok3 = runMing(['run', qf, '--max-alloc', '3', '--no-opt']);
    check('v107.8:deepCopy 不计费——--max-alloc 2 三腿在 push 处 M4011 逐字(alloc 3=VecLit 2+push 1),--max-alloc 3 三腿通过输出 2',
      t1.code === 101 && t2.code === 101 && t3.code === 101
      && t1.stderr === t2.stderr && t2.stderr === t3.stderr
      && t1.stderr.includes('M4011') && t1.stderr.includes('累计分配 3 超过上限 2')
      && ok1.code === 0 && ok2.code === 0 && ok3.code === 0
      && ok1.stdout === '2\n' && ok2.stdout === ok1.stdout && ok3.stdout === ok1.stdout,
      `tight=${t1.code}/${t2.code}/${t3.code} sameErr=${t1.stderr === t2.stderr && t2.stderr === t3.stderr} loose=${ok1.code}/${ok2.code}/${ok3.code}/${JSON.stringify(ok1.stdout)}`);
  }

  // 9) AOT 产物合同:方法实参拷贝在 execLoop(同一 VM 路径),fromArtifact 执行同输出。
  {
    let aotOut = null, aotErr = '';
    try {
      const art107 = await import('../src/artifact.js');
      const saved = process.env.MING_NO_OPT;
      let built;
      try {
        delete process.env.MING_NO_OPT;
        built = compile(new Checker(probe107).run());
      } finally {
        if (saved === undefined) delete process.env.MING_NO_OPT;
        else process.env.MING_NO_OPT = saved;
      }
      const wire = JSON.parse(JSON.stringify(art107.serializeArtifact(built, { baseDir: ROOT })));
      const vm = VMInterp.fromArtifact(wire, { capture: true });
      const r = vm.runMain([]);
      aotOut = vm.flushCaptured();
      aotErr = 'exit=' + r.exitCode;
    } catch (e) { aotErr = String((e && e.message) || e); }
    check('v107.9:AOT 产物合同——serialize→fromArtifact 执行 #79 探针输出 1/2 与直跑逐字(同一 execLoop 路径)',
      aotErr === 'exit=0' && aotOut === '1\n2\n' && legsProbe107[0][1].stdout === aotOut,
      `aot=${aotErr}/${JSON.stringify(aotOut ?? '')}`);
  }
}

// ===================== 108. #81:VM 闭包值(vclose)deepCopy 捕获快照(值语义)=====================
// 文件所有权:§108 = 本区全部用例(Agent G,v0.97 P1 缺陷 #81)。
// 缺陷:src/interp.js deepCopy 有 tree 闭包分支(case 'closure')但缺 VM 闭包值分支
// (case 'vclose':{ t:'vclose', fnIdx, captures })→ 走 default 恒等。`let f2 = f` /
// HOF 传参 / 容器存取把同一 vclose 交给两个绑定后,双方共享同一 captures 数组;调用
// 任一方对捕获变量的写(OP.ST 的 frame.captures 原地写)穿透另一方 —— tree(闭包
// 复制 = 捕获状态快照)与 VM 双引擎值语义分歧(架构师探针:tree 1/2/1/0 vs VM 1/2/3/0)。
// 修复:deepCopy 增 case 'vclose'——captures 元素逐个 deepCopy(嵌套闭包/容器捕获
// 递归快照),fnIdx 保持(compiled.functions 表索引是规格数据),__retSpec(v0.89
// 传参边界按 fn(ret 窄) 打标)随拷贝保留。CLOSURE 指令构造时的捕获拷贝保留——
// 构造拷贝防构造点后调用方变异穿透,绑定/传参拷贝防两个闭包值共享捕获后互写,非冗余。
// 口径:
//   * 四腿逐字 = 默认(VM+wasm)/--no-wasm/--no-opt/--tree stdout 一致、exit 0;
//   * 捕获快照双向隔离:被调方写不回调用方(③)/调用方已推进的状态不回流拷贝(④);
//   * 容器捕获(Vec)深拷贝 = 元素级快照(⑤;浅拷贝会让共享 Vec 继续互写);
//   * __retSpec 保真 = 窄返回闭包经 let 绑定后调用仍归一(⑥a:M4002 不静默回绕)+
//     白盒字段集锁(⑥b:fnIdx/captures 深拷贝/__retSpec/嵌套 vclose/空捕获);
//   * AOT dist = build 源码模式回退产物执行同输出(⑦;含 lambda 程序按既有合同
//     AOT 字节码序列化具名回退,dist 权重路径不受 #81 修复影响)。
