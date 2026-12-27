secBegin('115');
{
  const dir115 = path.join(TMP, 'v115');
  fs.mkdirSync(dir115, { recursive: true });
  const w115 = (name, src) => { const f = path.join(dir115, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const detectCC115 = () => {
    const candidates = [];
    if (process.env.MING_CC) candidates.push(process.env.MING_CC);
    candidates.push('gcc', 'clang', 'cc');
    for (const p of ['C:/w64devkit/bin/gcc.exe', 'C:/mingw64/bin/gcc.exe', 'C:/msys64/mingw64/bin/gcc.exe', 'C:/TDM-GCC-64/bin/gcc.exe']) {
      if (fs.existsSync(p)) candidates.push(p);
    }
    for (const c of candidates) {
      try { const r = spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 15000 }); if (r.status === 0) return c; } catch { /* 试下一个 */ }
    }
    return null;
  };
  const hasCC115 = !!detectCC115();
  const first115 = (s) => (s ?? '').split('\n')[0];
  const legs115 = (f, tag) => {
    const tree = runMing(['run', f, '--tree']);
    const vm = runMing(['run', f]);
    const cc = hasCC115 ? spawnT(process.execPath, [MING, 'cc', f, '--out', path.join(dir115, 'c-' + tag)], { timeout: 180000 }) : null;
    return { tree, vm, cc };
  };
  // 正常腿:退出码 + stdout 全等(cc 仅在有编译器时参与);panic 腿另比 stderr 首行逐字。
  const sameLegs115 = (r, panic = false) => {
    const all = [r.tree, r.vm, ...(r.cc ? [r.cc] : [])];
    return all.every((x) => x.code === all[0].code && x.stdout === all[0].stdout
      && (!panic || first115(x.stderr) === first115(all[0].stderr)));
  };
  const fmtLegs115 = (r) => `tree=${r.tree.code}/${JSON.stringify(r.tree.stdout)}/${JSON.stringify(first115(r.tree.stderr))}`
    + ` vm=${r.vm.code}/${JSON.stringify(r.vm.stdout)}/${JSON.stringify(first115(r.vm.stderr))}`
    + ` cc=${r.cc ? r.cc.code + '/' + JSON.stringify(r.cc.stdout) + '/' + JSON.stringify(first115(r.cc.stderr)) : 'skip'}`;
  const pint115 = (r) => r.tree.code === 101 && r.vm.code === 101 && (!r.cc || r.cc.code === 101)
    && r.tree.stdout === '' && first115(r.tree.stderr).includes('M4002')
    && sameLegs115(r, true);

  // ---- v115.1 最小复现:&& 左假 → RHS(溢出乘法)在 JS 短路跳过,cc 不得求值 ----
  const min115 = w115('min_and.ming', [
    'fn main() with io {',
    '    let b = 9223372036854775807;',
    '    let c = 2;',
    '    if (0 > 1) && ((b * c) > 0) { print("t"); } else { print("f"); }',
    '    print("end");',
    '}',
  ].join('\n'));
  {
    const r = legs115(min115, 'min-and');
    check('v115.1:#85 最小复现——&& 左假时 RHS 溢出乘法不求值(tree/vm/cc 退出码 0 + stdout 逐字 "f/end";修复前 cc 在 JS 跳过的位置 M4002 exit 101)',
      sameLegs115(r) && r.tree.code === 0 && r.tree.stdout === 'f\nend\n' && (!r.cc || r.cc.stdout === 'f\nend\n'),
      fmtLegs115(r));
  }

  // ---- v115.2 || 对称:左真 → RHS 不求值 ----
  const or115 = w115('or_skip.ming', [
    'fn main() with io {',
    '    let b = 9223372036854775807;',
    '    let c = 2;',
    '    if (1 > 0) || ((b * c) > 0) { print("hit"); } else { print("miss"); }',
    '    print("end");',
    '}',
  ].join('\n'));
  {
    const r = legs115(or115, 'or-skip');
    check('v115.2:#85 || 对称——左真时 RHS 溢出乘法不求值(三腿 0 + "hit/end")',
      sameLegs115(r) && r.tree.code === 0 && r.tree.stdout === 'hit\nend\n' && (!r.cc || r.cc.stdout === 'hit\nend\n'),
      fmtLegs115(r));
  }

  // ---- v115.3 逻辑作为值(emitBin 位置):&& 左假 / || 左真 均不得求值 RHS ----
  const val115 = w115('logic_value.ming', [
    'fn main() with io {',
    '    let b = 9223372036854775807;',
    '    let c = 2;',
    '    let x = (0 > 1) && ((b * c) > 0);',
    '    let y = (1 > 0) || ((b * c) > 0);',
    '    if x { print("x-true"); } else { print("x-false"); }',
    '    if y { print("y-true"); } else { print("y-false"); }',
    '    print("end");',
    '}',
  ].join('\n'));
  {
    const r = legs115(val115, 'logic-val');
    check('v115.3:#85 逻辑值位置——let x = (假 && 溢出) / y = (真 || 溢出) RHS 惰性(三腿 0 + "x-false/y-true/end")',
      sameLegs115(r) && r.tree.code === 0 && r.tree.stdout === 'x-false\ny-true\nend\n',
      fmtLegs115(r));
  }

  // ---- v115.4/v115.5 值型 if 深嵌套:左假整段跳过(含 else 分支溢出);左真按条件选分支 ----
  const deepSrc115 = (x) => [
    'fn main() with io {',
    '    let b = 9223372036854775807;',
    '    let c = 2;',
    `    let x = ${x};`,
    '    if (x > 5) && ((if (x > 4) { 1 } else { (b * c) }) > 0) { print("hit"); } else { print("miss"); }',
    '    print("end");',
    '}',
  ].join('\n');
  {
    const r = legs115(w115('deep_skip.ming', deepSrc115(3)), 'deep-skip');
    check('v115.4:#85 值型 if 深嵌套条件——&& 左假时含溢出 else 分支的整个值型 if 不求值(三腿 0 + "miss/end")',
      sameLegs115(r) && r.tree.code === 0 && r.tree.stdout === 'miss\nend\n' && (!r.cc || r.cc.stdout === 'miss\nend\n'),
      fmtLegs115(r));
  }
  {
    const r = legs115(w115('deep_take.ming', deepSrc115(10)), 'deep-take');
    check('v115.5:#85 值型 if 深嵌套条件——&& 左真时值型 if 按条件选 then 分支,picked 分支不含溢出(三腿 0 + "hit/end")',
      sameLegs115(r) && r.tree.code === 0 && r.tree.stdout === 'hit\nend\n' && (!r.cc || r.cc.stdout === 'hit\nend\n'),
      fmtLegs115(r));
  }

  // ---- v115.6/v115.7 对照形态:JS 会求值时 cc 必须同样求值,panic 首行逐字 ----
  const andTake115 = w115('and_take.ming', [
    'fn main() with io {',
    '    let b = 9223372036854775807;',
    '    let c = 2;',
    '    if (1 > 0) && ((b * c) > 0) { print("hit"); } else { print("miss"); }',
    '    print("end");',
    '}',
  ].join('\n'));
  {
    const r = legs115(andTake115, 'and-take');
    check('v115.6:#85 对照——&& 左真时 RHS 仍求值(三腿 exit 101 + stderr 首行 M4002 逐字 + stdout 空)',
      pint115(r), fmtLegs115(r));
  }
  const orTake115 = w115('or_take.ming', [
    'fn main() with io {',
    '    let b = 9223372036854775807;',
    '    let c = 2;',
    '    if (0 > 1) || ((b * c) > 0) { print("hit"); } else { print("miss"); }',
    '    print("end");',
    '}',
  ].join('\n'));
  {
    const r = legs115(orTake115, 'or-take');
    check('v115.7:#85 对照——|| 左假时 RHS 仍求值(三腿 exit 101 + stderr 首行 M4002 逐字)',
      pint115(r), fmtLegs115(r));
  }

  // ---- v115.8/v115.9 match guard 惰性(done 旗标顺序块):命中臂之后的 guard 不求值 ----
  const guardLazy115 = w115('guard_lazy.ming', [
    'fn main() with io {',
    '    let b = 9223372036854775807;',
    '    let c = 2;',
    '    let x = match 0 { 0 => 1, _ if (b * c) > 0 => 2, _ => 3 };',
    '    print(str(x));',
    '}',
  ].join('\n'));
  {
    const r = legs115(guardLazy115, 'guard-lazy');
    check('v115.8:#85 match guard 惰性——首臂命中后,后续臂 guard 中的溢出乘法不求值(三腿 0 + "1";修复前 cc M4002)',
      sameLegs115(r) && r.tree.code === 0 && r.tree.stdout === '1\n' && (!r.cc || r.cc.stdout === '1\n'),
      fmtLegs115(r));
  }
  const guardTake115 = w115('guard_take.ming', [
    'fn main() with io {',
    '    let b = 9223372036854775807;',
    '    let c = 2;',
    '    let x = match 1 { 0 => 1, _ if (b * c) > 0 => 2, _ => 3 };',
    '    print(str(x));',
    '}',
  ].join('\n'));
  {
    const r = legs115(guardTake115, 'guard-take');
    check('v115.9:#85 对照——match guard 真正需要求值时仍求值(三腿 exit 101 + stderr 首行 M4002 逐字)',
      pint115(r), fmtLegs115(r));
  }

  // ---- v115.10 while 条件每轮求值(语句化条件):算术语义 + && 组合 ----
  const while115 = w115('while_cond.ming', [
    'fn main() with io {',
    '    let mut i = 0;',
    '    while (i * 2) < 10 { i = i + 1; }',
    '    print(str(i));',
    '    let mut j = 0;',
    '    while j < 3 && j >= 0 { j = j + 1; }',
    '    print(str(j));',
    '}',
  ].join('\n'));
  {
    const r = legs115(while115, 'while-cond');
    check('v115.10:#85 while 条件每轮求值——(i*2)<10 → 5 与 j<3 && j>=0 → 3(三腿 0 + "5/3";修复前 cc 条件提升到循环外死循环/错值)',
      sameLegs115(r) && r.tree.code === 0 && r.tree.stdout === '5\n3\n' && (!r.cc || r.cc.stdout === '5\n3\n'),
      fmtLegs115(r));
  }

  // ---- v115.11 既有 cc 黄金零回归:examples/fib.ming(while + 递归 eligible + 插值) ----
  {
    const rf = legs115(path.join(ROOT, 'examples', 'fib.ming'), 'fib');
    check('v115.11:#85 既有 cc 黄金零回归——examples/fib.ming(while/递归/插值)三腿 stdout 逐字',
      rf.tree.code === 0 && rf.vm.code === 0 && rf.tree.stdout === rf.vm.stdout
      && (!rf.cc || (rf.cc.code === 0 && rf.cc.stdout === rf.vm.stdout)),
      fmtLegs115(rf));
  }

  // ---- v115.12 §77 asm 存活抽查(cc 真实执行;asm 仅 x86-64 gcc 形态)----
  if (hasCC115 && process.arch === 'x64') {
    const asm115 = w115('asm_alive.ming', [
      'fn bswap64(x: i64) -> i64 with asm {',
      '    let mut r: i64 = 0;',
      '    asm { "mov %1, %0\\n\\tbswap %0" out("=r", mut r) in("r", x) }',
      '    return r;',
      '}',
      'fn main() with io, asm {',
      '    print(str(bswap64(72623859790382856) == 578437695752307201));',
      '}',
    ].join('\n'));
    const r = spawnT(process.execPath, [MING, 'cc', asm115, '--out', path.join(dir115, 'c-asm')], { timeout: 180000 });
    check('v115.12:#85 §77 asm 存活抽查——bswap64 经 cc 真实执行 exit 0 + stdout "true"(C6 旗标面零改动)',
      r.code === 0 && r.stdout === 'true\n', `cc=${r.code}/${JSON.stringify(r.stdout)}/${JSON.stringify(first115(r.stderr))}`);
  } else {
    check('v115.12:#85 §77 asm 存活抽查(跳过)', true, 'skip: 无 C 编译器或非 x64 架构');
  }

  // ---- 2026-11-23 审查回归(v115.13–v115.16):同族 pre-existing 缺陷 ——
  // v115.13 无 guard 通配非末尾:全部臂按源序命中(旧实现通配留最后 → 其后臂抢先,cc 静默错值)
  const wild115 = w115('wild_order.ming', [
    'fn main() with io {',
    '    let x = match 5 { _ => 1, 5 => 2 };',
    '    let y = match 5 { 1 => 10, _ => 20, 5 => 30 };',
    '    print(str(x));',
    '    print(str(y));',
    '}',
  ].join('\n'));
  {
    const r = legs115(wild115, 'wild-order');
    check('v115.13:审查 MAJOR-1 通配非末尾——match 5 { _ => 1, 5 => 2 } 三腿 "1";_ 居中时 "20"(源序首臂命中;修复前 cc 输出 2/30)',
      sameLegs115(r) && r.tree.code === 0 && r.tree.stdout === '1\n20\n' && (!r.cc || r.cc.stdout === '1\n20\n'),
      fmtLegs115(r));
  }

  // v115.14 while 条件每轮重算 + continue(条件含 checked 算术;i 的推进每轮重判)
  const cont115 = w115('while_continue.ming', [
    'fn main() with io {',
    '    let mut i = 0;',
    '    let mut s = 0;',
    '    while (i * 2) < 12 {',
    '        i = i + 1;',
    '        if i == 2 { continue; }',
    '        s = s + i;',
    '    }',
    '    print(str(s));',
    '}',
  ].join('\n'));
  {
    const r = legs115(cont115, 'while-continue');
    check('v115.14:while 条件每轮重算 + continue——(i*2)<12 + i==2 continue 时三腿 "19"(修复前 cc 条件单次求值死循环)',
      sameLegs115(r) && r.tree.code === 0 && r.tree.stdout === '19\n' && (!r.cc || r.cc.stdout === '19\n'),
      fmtLegs115(r));
  }

  // v115.15 match 位于循环体内:done 旗标每轮重初始化
  const loopMatch115 = w115('match_in_loop.ming', [
    'fn main() with io {',
    '    let mut i = 0;',
    '    let mut s = 0;',
    '    while i < 4 {',
    '        s = s + match i { 0 => 1, 1 => 2, 2 => 4, _ => 8 };',
    '        i = i + 1;',
    '    }',
    '    print(str(s));',
    '}',
  ].join('\n'));
  {
    const r = legs115(loopMatch115, 'match-loop');
    check('v115.15:match 在循环体内——done 旗标每轮重初始化,三腿累加 "15"',
      sameLegs115(r) && r.tree.code === 0 && r.tree.stdout === '15\n' && (!r.cc || r.cc.stdout === '15\n'),
      fmtLegs115(r));
  }

  // v115.16 unwrap_or 回退实参急切求值(审查 MAJOR-2):裸调用与取负溢出均须 panic
  const uw115a = w115('unwrap_or_call.ming', [
    'fn boom() -> i64 {',
    '    let z = 9223372036854775807;',
    '    return z + 1;',
    '}',
    'fn main() with io {',
    '    let o = Some(1);',
    '    let y = o.unwrap_or(boom());',
    '    print(str(y));',
    '}',
  ].join('\n'));
  const uw115b = w115('unwrap_or_neg.ming', [
    'fn main() with io {',
    '    let m = -9223372036854775808;',
    '    let o = Some(1);',
    '    print(str(o.unwrap_or(-m)));',
    '}',
  ].join('\n'));
  {
    const ra = legs115(uw115a, 'uw-call');
    const rb = legs115(uw115b, 'uw-neg');
    check('v115.16:审查 MAJOR-2 unwrap_or 急切求值——Some(1).unwrap_or(boom()/ -i64::MIN) 三腿 exit 101 + M4002 首行逐字(修复前 cc 三元惰性跳过静默出 1)',
      pint115(ra) && pint115(rb),
      `${fmtLegs115(ra)} | ${fmtLegs115(rb)}`);
  }

  // ---- 2026-11-26 v1.02.2 #90:调用实参求值序(plan §5.1)----
  // 缺陷(登记形态):C 标准不规定函数实参求值顺序——本机 gcc x86-64 实测右→左;两个实参
  // 都 panic 时 cc 的首条 panic 行与 tree/VM(源码序左→右)相反(退出码同为 101,违反
  // AGENTS §9 "panic 逐字对齐"口径)。二元操作数实测左→右与 JS 一致(非问题面,本批不动)。
  // 修法 = cbackend 全部实参发射点按源码序物化入临时(emitArgTmp),调用文本只引用临时。

  // v115.17 用户函数调用双 panic 实参:首行 = 第 1 行 fa(修复前 cc = 第 2 行 fb)
  const argOrder115 = w115('arg_order.ming', [
    'fn fa() -> i64 { let z = 9223372036854775807; return z + 1; }',
    'fn fb() -> i64 { let z = 9223372036854775807; return z + 1; }',
    'fn take(a: i64, b: i64) -> i64 { return a; }',
    'fn main() with io { print(str(take(fa(), fb()))); }',
  ].join('\n'));
  {
    const r = legs115(argOrder115, 'arg-order');
    check('v115.17:#90 用户调用双 panic 实参——take(fa(), fb()) 三腿 101,stderr 首行 = fa(第 1 行)逐字(修复前 cc 首行 fb 第 2 行)',
      pint115(r) && first115(r.tree.stderr).includes(':1:') && (!r.cc || first115(r.cc.stderr).includes(':1:')),
      fmtLegs115(r));
  }

  // v115.18 方法调用(slice_chars)双 panic 实参:首行 = 第 1 行 va
  const sliceOrder115 = w115('slice_order.ming', [
    'fn va() -> i64 { let z = 9223372036854775807; return z + 1; }',
    'fn vb() -> i64 { let z = 9223372036854775807; return z + 1; }',
    'fn main() with io { let s = "abcd"; print(s.slice_chars(va(), vb())); }',
  ].join('\n'));
  {
    const r = legs115(sliceOrder115, 'slice-order');
    check('v115.18:#90 方法调用双 panic 实参——"abcd".slice_chars(va(), vb()) 三腿 101,首行 = va(第 1 行)逐字(修复前 cc 首行 vb 第 2 行)',
      pint115(r) && first115(r.tree.stderr).includes(':1:') && (!r.cc || first115(r.cc.stderr).includes(':1:')),
      fmtLegs115(r));
  }

  // v115.19 方法调用(Map.set)混合类型双 panic 实参:key(str 载体,M4003 第 1 行)先于 value(i64,M4002 第 2 行)
  const mapSetOrder115 = w115('map_set_order.ming', [
    'fn sa() -> str { let s = "ab"; return s.slice_chars(9, 10); }',
    'fn vb() -> i64 { let z = 9223372036854775807; return z + 1; }',
    'fn main() with io { let mut m: Map[str, i64] = { "a": 1 }; m.set(sa(), vb()); print("ok"); }',
  ].join('\n'));
  {
    const r = legs115(mapSetOrder115, 'map-set-order');
    check('v115.19:#90 Map.set 混合类型双 panic 实参——首行 = sa(M4003 第 1 行)先于 vb(M4002 第 2 行),三腿 101 逐字(修复前 cc 求值 vb 先)',
      r.tree.code === 101 && r.vm.code === 101 && (!r.cc || r.cc.code === 101)
      && r.tree.stdout === '' && first115(r.tree.stderr).includes('M4003')
      && first115(r.tree.stderr).includes(':1:') && sameLegs115(r, true)
      && (!r.cc || first115(r.cc.stderr).includes(':1:')),
      fmtLegs115(r));
  }

  // v115.20 str 比较 helper(ming_str_eq)双 panic 实参:首行 = 第 1 行 sa
  const strEqOrder115 = w115('str_eq_order.ming', [
    'fn sa() -> str { let s = "ab"; return s.slice_chars(9, 10); }',
    'fn sb() -> str { let s = "cd"; return s.slice_chars(9, 10); }',
    'fn main() with io { let b = sa() == sb(); print(str(b)); }',
  ].join('\n'));
  {
    const r = legs115(strEqOrder115, 'str-eq-order');
    check('v115.20:#90 str 比较 helper 双 panic 实参——sa() == sb() 三腿 101,首行 = sa(第 1 行)逐字(修复前 cc 首行 sb 第 2 行)',
      r.tree.code === 101 && r.vm.code === 101 && (!r.cc || r.cc.code === 101)
      && r.tree.stdout === '' && first115(r.tree.stderr).includes('M4003')
      && first115(r.tree.stderr).includes(':1:') && sameLegs115(r, true)
      && (!r.cc || first115(r.cc.stderr).includes(':1:')),
      fmtLegs115(r));
  }

  // v115.21 对照形态:单实参与正常双实参调用输出不变(物化不改变正常路径语义)
  const normalOrder115 = w115('arg_normal.ming', [
    'fn id(x: i64) -> i64 { return x; }',
    'fn add(a: i64, b: i64) -> i64 { return a + b; }',
    'fn main() with io { print(str(id(7))); print(str(add(id(2), id(3)))); }',
  ].join('\n'));
  {
    const r = legs115(normalOrder115, 'arg-normal');
    check('v115.21:#90 对照——单实参 id(7) 与正常双实参 add(id(2), id(3)) 三腿 0 + "7/5"(零语义变化)',
      sameLegs115(r) && r.tree.code === 0 && r.tree.stdout === '7\n5\n' && (!r.cc || r.cc.stdout === '7\n5\n'),
      fmtLegs115(r));
  }

  // v115.22 二元操作数回归(seed 39039 形态):wa()+wb() 首行 = 左调用(第 1 行),三腿一致。
  // 审查 m1:同函数同行(wf()+wf())无判别力(首行恒 :1:,修复前也通过)——必须两个不同函数不同行。
  const binWfOrder115 = w115('bin_wf_order.ming', [
    'fn wa() -> i64 { let z = 9223372036854775807; return z + 1; }',
    'fn wb() -> i64 { let z = 9223372036854775807; return z + 1; }',
    'fn main() with io { let x = wa() + wb(); print(str(x)); }',
  ].join('\n'));
  {
    const r = legs115(binWfOrder115, 'bin-wf-order');
    check('v115.22:#90 二元操作数回归(seed 39039 形态)——wa() + wb() 三腿 101,首行 = 左调用 wa 第 1 行逐字(本机 + 左→右稳定)',
      pint115(r) && first115(r.tree.stderr).match(/:1:\d+: error/) !== null && (!r.cc || first115(r.cc.stderr).match(/:1:\d+: error/) !== null),
      fmtLegs115(r));
  }

  // ---- v115.23+ #92(v1.02.4):`/ % << >>` 守卫先求值右操作数(四引擎 gap,pre-existing)----
  // 缺陷形态:四算子不走 __builtin_*_overflow 实参位,发射文本是"守卫 + 正式运算"多次
  // 引用操作数文本(C 不规定求值序;gcc x86-64 实测守卫 `(b == 0LL)`/`(b < 0 || b >= 64)`
  // 先求值 RHS)→ wa()/wb() 双 panic 时 cc 首行 = wb(第 2 行),tree/VM = wa(第 1 行);
  // 成功路径两侧表达式还被重求值(plan §5.1 #91)。修复 = emitBin 按源码序把两侧物化为
  // 临时(emitArgTmp;#90 同哲学),守卫/消息/正式运算只引用临时;消息模板打印的是值
  // (fprintf 的 %lld/%llu 实参),换临时名不改文本。
  const binGuardSrc115 = (op) => [
    'fn wa() -> i64 { let z = 9223372036854775807; return z + 1; }',
    'fn wb() -> i64 { let z = 9223372036854775807; return z + 1; }',
    `fn main() with io { let x = wa() ${op} wb(); print(str(x)); }`,
  ].join('\n');
  for (const [tag, op] of [['div', '/'], ['mod', '%'], ['shl', '<<'], ['shr', '>>']]) {
    const f = w115('bin_guard_' + tag + '.ming', binGuardSrc115(op));
    const r = legs115(f, 'bin-guard-' + tag);
    check(`v115.${23 + ['div', 'mod', 'shl', 'shr'].indexOf(tag)}:#92 \`a ${op} b\` 双 panic 求值序——wa/wb 异行,三腿 101 且首行 = 左调用 wa(第 1 行)逐字(修复前 cc 首行 = wb 第 2 行)`,
      pint115(r) && first115(r.tree.stderr).match(/:1:\d+: error/) !== null && (!r.cc || first115(r.cc.stderr).match(/:1:\d+: error/) !== null),
      fmtLegs115(r));
  }

  // v115.27/v115.28 移位守卫非法量:消息逐字不变(tree 模板)且三腿首行一致
  const shlBad115 = w115('bin_guard_shl_bad.ming', 'fn main() with io { let a = 1; let s = 64; let x = a << s; print(str(x)); }');
  {
    const r = legs115(shlBad115, 'bin-guard-shl64');
    check('v115.27:#92 移位守卫非法量 64——三腿 101,首行逐字 = "移位位数 64 越界(必须在 0..63)"(M4002;物化不改消息)',
      pint115(r) && first115(r.tree.stderr).endsWith('M4002[integer-overflow]: 移位位数 64 越界(必须在 0..63)'),
      fmtLegs115(r));
  }
  const shlNeg115 = w115('bin_guard_shl_neg.ming', 'fn main() with io { let a = 1; let s = -1; let x = a >> s; print(str(x)); }');
  {
    const r = legs115(shlNeg115, 'bin-guard-shlneg');
    check('v115.28:#92 移位守卫非法量 -1(>> 同码)——三腿 101,首行逐字 = "移位位数 -1 越界(必须在 0..63)"(M4002)',
      pint115(r) && first115(r.tree.stderr).endsWith('M4002[integer-overflow]: 移位位数 -1 越界(必须在 0..63)'),
      fmtLegs115(r));
  }

  // v115.29 消息保真:调用形态的除零/取模零仍打印**值**(不是临时名),文本逐字 = tree 模板
  const zeroCallSrc115 = (op) => [
    'fn wa() -> i64 { let v = 5; return v; }',
    'fn wb() -> i64 { let v = 0; return v; }',
    `fn main() with io { let x = wa() ${op} wb(); print(str(x)); }`,
  ].join('\n');
  {
    const rd = legs115(w115('bin_guard_zero_div.ming', zeroCallSrc115('/')), 'bin-guard-zd');
    const rm = legs115(w115('bin_guard_zero_mod.ming', zeroCallSrc115('%')), 'bin-guard-zm');
    const ok115 = (r, msg) => r.tree.code === 101 && r.vm.code === 101 && (!r.cc || r.cc.code === 101)
      && r.tree.stdout === '' && first115(r.tree.stderr).endsWith(msg) && sameLegs115(r, true);
    check('v115.29:#92 消息保真——wa()/wb()(wa=5,wb=0)除零/取模零三腿首行逐字"整数除零:5 / 0"/"整数取模零:5 % 0"(打印值非临时名)',
      ok115(rd, 'M4004[division-by-zero]: 整数除零:5 / 0') && ok115(rm, 'M4004[division-by-zero]: 整数取模零:5 % 0'),
      fmtLegs115(rd) + ' | ' + fmtLegs115(rm));
  }

  // v115.30 u64 同族:无符号除法/移位的双 panic 首行对齐(emitCheckedU 同门)
  const uBinSrc115 = (op) => [
    'fn wa() -> u64 { let z = u64.max_value(); return z + 1u64; }',
    'fn wb() -> u64 { let z = u64.max_value(); return z + 1u64; }',
    `fn main() with io { let x = wa() ${op} wb(); print(str(x)); }`,
  ].join('\n');
  {
    const ru = legs115(w115('bin_guard_u_div.ming', uBinSrc115('/')), 'bin-guard-ud');
    const rs = legs115(w115('bin_guard_u_shl.ming', uBinSrc115('<<')), 'bin-guard-us');
    check('v115.30:#92 u64 同族——wa()/wb() 双 panic 的 / 与 << 三腿 101,首行 = wa(第 1 行)逐字(修复前 cc = 第 2 行)',
      pint115(ru) && pint115(rs) && first115(ru.tree.stderr).match(/:1:\d+: error/) !== null && first115(rs.tree.stderr).match(/:1:\d+: error/) !== null
      && (!ru.cc || first115(ru.cc.stderr).match(/:1:\d+: error/) !== null) && (!rs.cc || first115(rs.cc.stderr).match(/:1:\d+: error/) !== null),
      fmtLegs115(ru) + ' | ' + fmtLegs115(rs));
  }

  // v115.31 对照:正常四算子 + 复合赋值输出不变(物化零语义漂移)
  const normalBin115 = w115('bin_guard_normal.ming', [
    'fn main() with io {',
    '    let a = 100; let b = 7;',
    '    print(str(a / b)); print(str(a % b)); print(str(a << 2)); print(str(a >> 3));',
    '    print(str(a + b)); print(str(a - b)); print(str(a * b));',
    '    let mut c = 100; c /= b; c *= 2; print(str(c));',
    '}',
  ].join('\n'));
  {
    const r = legs115(normalBin115, 'bin-guard-normal');
    check('v115.31:#92 对照——正常 / % << >> + - * 与复合赋值(/= *=)三腿 0,"14/2/400/12/107/93/700/28"(物化不改语义)',
      sameLegs115(r) && r.tree.code === 0 && r.tree.stdout === '14\n2\n400\n12\n107\n93\n700\n28\n'
      && (!r.cc || r.cc.stdout === '14\n2\n400\n12\n107\n93\n700\n28\n'),
      fmtLegs115(r));
  }

  // v115.32 单次求值结构断言(--emit-c 不依赖编译器,审查 MINOR-2 扩展为七算子循环):
  // main 体内调用恰 2 次(一侧一次),正式运算两侧都引用临时。修复前(重求值,§5.1 #91)
  // main 体内 m0()/m1() 共 8 次(守卫 1 + 消息 1 + 第二守卫 2 + 正式运算 2,含消息重调用)。
  {
    const opTags115 = [['add', '+'], ['sub', '-'], ['mul', '*'], ['div', '/'], ['mod', '%'], ['shl', '<<'], ['shr', '>>']];
    const results = [];
    let okAll115 = true;
    for (const [tag, op] of opTags115) {
      const f = w115('bin_guard_emit_' + tag + '.ming', binGuardSrc115(op));
      const emDir = path.join(dir115, 'emit-single-' + tag);
      const em = spawnSync(process.execPath, [MING, 'cc', f, '--emit-c', '--out', emDir], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      const emFile = path.join(emDir, 'bin_guard_emit_' + tag + '.c');
      const emSrc = fs.existsSync(emFile) ? fs.readFileSync(emFile, 'utf8') : '';
      const mi = emSrc.indexOf('void ming_main(void) {');
      const mj = mi >= 0 ? emSrc.indexOf('\n    }\n', mi) : -1;
      const body = mi >= 0 && mj > mi ? emSrc.slice(mi, mj) : '';
      const calls = (body.match(/\bm\d+\(\)/g) ?? []).length;
      const formal = op === '/' ? /\b__t\d+ \/ __t\d+\b/
        : op === '%' ? /\b__t\d+ % __t\d+\b/
        : op === '<<' ? /\b__t\d+ << __t\d+\b/
        : op === '>>' ? /\b__t\d+ >> __t\d+\b/
        : /\b__builtin_\w+_overflow\(__t\d+, __t\d+,/.test(body);
      const ok = em.status === 0 && calls === 2 && formal;
      if (!ok) okAll115 = false;
      results.push(`${tag}:${em.status}/${calls}/${formal}`);
    }
    check('v115.32:#92 单次求值(§5.1 #91 算术面,七算子)——emit-c 的 main 体内调用恰 2 次(一侧一次)且正式运算引用临时(+ - * 走 __builtin_overflow(__t,__t,…),其余为 "__t op __t")',
      okAll115, 'results=' + JSON.stringify(results));
  }

  // v115.33 最强形态(审查 MINOR-2):LHS panic + RHS 移位守卫非法——修复前 cc 报 RHS 守卫
  // (移位位数 64 越界),tree/VM 报 LHS 溢出(整数+溢出);修复后三腿消息选择与首行逐字对齐。
  const lhsRhs115 = w115('bin_guard_lhs_rhs.ming', [
    'fn wa() -> i64 { let z = 9223372036854775807; return z + 1; }',
    'fn wb() -> i64 { let v = 64; return v; }',
    'fn main() with io { let x = wa() << wb(); print(str(x)); }',
  ].join(String.fromCharCode(10)));
  {
    const r = legs115(lhsRhs115, 'bin-guard-lhs-rhs');
    check('v115.33:审查 MINOR-2——LHS panic + RHS 移位守卫非法(wa() << wb(),wb=64)三腿 101 且首行 = wa 溢出"整数+溢出"(修复前 cc 报"移位位数 64 越界")',
      pint115(r) && first115(r.tree.stderr).match(/:1:\d+: error/) !== null && first115(r.tree.stderr).includes('整数+溢出')
      && (!r.cc || (first115(r.cc.stderr).match(/:1:\d+: error/) !== null && first115(r.cc.stderr).includes('整数+溢出'))),
      fmtLegs115(r));
  }

  // ---- v115.34+ #93(v1.02.5,plan §5.1):数值/bool 比较、f64 `+ - * /`、`& | ^` 的操作数求值序 ----
  // 缺陷(残余登记,v1.02.4 审查 NOTE-3):三类二元运算仍发射为单条 C 表达式,C 标准不规定
  // 同语句子表达式求值序。**观测面经审查 MINOR-2 修正**:同码双 panic 形态(v115.34–36)
  // 本机 gcc 16.2 修复前也通过(恰好左→右);但 RHS 含 checked 算术的比较形态(v115.37)
  // 在修复前即可观测分歧(HEAD cc 报 RHS 守卫 M4004、tree/VM 报左 M4003);跨编译器确定性
  // 锁 = v115.39 结构断言。修法 = #90/#92 同一哲学:emitArgTmp 按源码序物化两侧
  // (比较面含 bool/f64;i64/u64 位运算;f64 四则)。比较/位运算/四则自身无 panic 消息面
  // (f64 除零 = IEEE ±Inf/NaN 不 panic),判别靠双 panic 操作数:首行必须是左侧调用。
  // 注意:f64 无自身 panic,且 C1 资格面拒绝 io 函数(不能调打印函数做 stdout 副作用判别),
  // 故 f64 面用"左 M4003(越界读)+ 右 M4004(除零)"两种不同 M 码的子表达式判别——首行
  // M4003 即证明左侧先求值(比同码同函数形态更强)。
  const cmp93Src = (op) => [
    'fn wa() -> i64 { let z = 9223372036854775807; return z + 1; }',
    'fn wb() -> i64 { let z = 9223372036854775807; return z + 1; }',
    `fn main() with io { let x = wa() ${op} wb(); print(str(x)); }`,
  ].join('\n');
  {
    const results = [];
    let okAll93 = true;
    for (const [tag, op] of [['lt', '<'], ['eq', '=='], ['ge', '>=']]) {
      const r = legs115(w115('cmp93_' + tag + '.ming', cmp93Src(op)), 'cmp93-' + tag);
      const ok = pint115(r) && first115(r.tree.stderr).match(/:1:\d+: error/) !== null
        && (!r.cc || first115(r.cc.stderr).match(/:1:\d+: error/) !== null);
      if (!ok) okAll93 = false;
      results.push(tag + ':' + (ok ? 'ok' : 'FAIL') + '(' + fmtLegs115(r) + ')');
    }
    check('v115.34:#93 数值比较求值序——i64 wa() op wb()(<, ==, >=)双 panic 三腿 101,首行 = wa(第 1 行)逐字(修复前 cc 依赖 gcc 左→右实现细节)',
      okAll93, results.join(' | '));
  }

  const bit93Src = (op) => [
    'fn wa() -> i64 { let z = 9223372036854775807; return z + 1; }',
    'fn wb() -> i64 { let z = 9223372036854775807; return z + 1; }',
    `fn main() with io { let x = wa() ${op} wb(); print(str(x)); }`,
  ].join('\n');
  {
    const results = [];
    let okAll93 = true;
    for (const [tag, op] of [['and', '&'], ['or', '|'], ['xor', '^']]) {
      const r = legs115(w115('bit93_' + tag + '.ming', bit93Src(op)), 'bit93-' + tag);
      const ok = pint115(r) && first115(r.tree.stderr).match(/:1:\d+: error/) !== null
        && (!r.cc || first115(r.cc.stderr).match(/:1:\d+: error/) !== null);
      if (!ok) okAll93 = false;
      results.push(tag + ':' + (ok ? 'ok' : 'FAIL') + '(' + fmtLegs115(r) + ')');
    }
    check('v115.35:#93 位运算求值序——i64 wa() op wb()(& | ^)双 panic 三腿 101,首行 = wa(第 1 行)逐字(修复前 cc 依赖 gcc 实现细节)',
      okAll93, results.join(' | '));
  }

  const u64Cmp93 = w115('u64_cmp93.ming', [
    'fn ua() -> u64 { let z = u64.max_value(); return z + 1u64; }',
    'fn ub() -> u64 { let z = u64.max_value(); return z + 1u64; }',
    'fn main() with io { let b = ua() < ub(); print(str(b)); }',
  ].join('\n'));
  const u64Bit93 = w115('u64_bit93.ming', [
    'fn ua() -> u64 { let z = u64.max_value(); return z + 1u64; }',
    'fn ub() -> u64 { let z = u64.max_value(); return z + 1u64; }',
    'fn main() with io { let b = ua() & ub(); print(str(b)); }',
  ].join('\n'));
  {
    const rc = legs115(u64Cmp93, 'u64-cmp93');
    const rb = legs115(u64Bit93, 'u64-bit93');
    const okU = (r) => pint115(r) && first115(r.tree.stderr).match(/:1:\d+: error/) !== null
      && (!r.cc || first115(r.cc.stderr).match(/:1:\d+: error/) !== null);
    check('v115.36:#93 u64 同族——无符号比较 < 与位运算 & 的双 panic 首行 = ua(第 1 行)逐字(emitArgTmp u64 载体同门)',
      okU(rc) && okU(rb), fmtLegs115(rc) + ' | ' + fmtLegs115(rb));
  }

  // f64 面:左 = Vec 越界读(M4003),右 = 整数除零(M4004)——首行 M4003 即左侧先求值。
  // (f64 自身无 panic;io 函数不 eligible,无法用打印函数做 stdout 序判别。)
  const f64Order93 = (tag, op) => w115('f64_93_' + tag + '.ming', [
    'fn main() with io {',
    '    let v = [1, 2];',
    '    let z = 0;',
    `    let a = (v[9] as f64) ${op} ((10 / z) as f64);`,
    '    print(str(a));',
    '}',
  ].join('\n'));
  {
    const rc = legs115(f64Order93('cmp', '<'), 'f64-93-cmp');
    const ra = legs115(f64Order93('add', '+'), 'f64-93-add');
    const okF = (r) => r.tree.code === 101 && r.vm.code === 101 && (!r.cc || r.cc.code === 101)
      && r.tree.stdout === '' && first115(r.tree.stderr).includes('M4003')
      && first115(r.tree.stderr).includes(':4:') && sameLegs115(r, true)
      && (!r.cc || (first115(r.cc.stderr).includes('M4003') && first115(r.cc.stderr).includes(':4:')));
    check('v115.37:#93 f64 面求值序——(v[9] as f64) op ((10 / z) as f64)(比较 < / 四则 +)首行 = 左 M4003(第 4 行),不出现右侧 M4004(修复前 cc 依赖 gcc 左→右)',
      okF(rc) && okF(ra), fmtLegs115(rc) + ' | ' + fmtLegs115(ra));
  }

  // 正常路径零语义漂移:f64 IEEE(±Inf/NaN)+ 四则 + 比较 + 负数位运算三腿输出逐字。
  const normal93 = w115('bin93_normal.ming', [
    'fn main() with io {',
    '    let a = 1.0 / 0.0; let b = -1.0 / 0.0; let c = 0.0 / 0.0;',
    '    let d = 7.5 * 2.0 - 3.0 / 1.5;',
    '    let e = 3.5 < 2.5; let f = 3.5 >= 3.5;',
    '    let g = 6 & 3; let h = -8 | 3; let i = 5 ^ 3;',
    '    print(str(a)); print(str(b)); print(str(c)); print(str(d));',
    '    print(str(e)); print(str(f)); print(str(g)); print(str(h)); print(str(i));',
    '}',
  ].join('\n'));
  {
    const r = legs115(normal93, 'bin93-normal');
    const want93 = 'Infinity\n-Infinity\nNaN\n13.0\nfalse\ntrue\n2\n-5\n6\n';
    check('v115.38:#93 对照——f64 ±Inf/NaN + 四则 + 比较 + 负数位运算三腿 0,stdout 逐字 "Infinity/-Infinity/NaN/13.0/false/true/2/-5/6"(物化不改语义)',
      sameLegs115(r) && r.tree.code === 0 && r.tree.stdout === want93 && (!r.cc || r.cc.stdout === want93),
      fmtLegs115(r));
  }

  // v115.39 单次求值结构断言(--emit-c,不依赖编译器;与 v115.32 #92 同款):
  // 每个操作数调用恰一次(一侧一条临时声明),正式运算文本只引用临时。
  {
    const cases93 = [
      ['f64add', 'f64', '+'], ['f64sub', 'f64', '-'], ['f64mul', 'f64', '*'], ['f64div', 'f64', '/'],
      ['f64lt', 'f64', '<'],
      ['i64lt', 'i64', '<'], ['i64eq', 'i64', '=='], ['i64and', 'i64', '&'], ['i64or', 'i64', '|'], ['i64xor', 'i64', '^'],
      ['u64lt', 'u64', '<'], ['u64and', 'u64', '&'],
    ];
    const results = [];
    let okAll93 = true;
    for (const [tag, ty, op] of cases93) {
      const lit = (n) => ty === 'f64' ? n + '.5' : ty === 'u64' ? n + 'u64' : String(n);
      const f = w115('emit93_' + tag + '.ming', [
        `fn ma() -> ${ty} { return ${lit(1)}; }`,
        `fn mb() -> ${ty} { return ${lit(2)}; }`,
        `fn main() with io { let x = ma() ${op} mb(); }`,
      ].join('\n'));
      const emDir = path.join(dir115, 'emit93-' + tag);
      const em = spawnSync(process.execPath, [MING, 'cc', f, '--emit-c', '--out', emDir], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      const emFile = path.join(emDir, 'emit93_' + tag + '.c');
      const emSrc = fs.existsSync(emFile) ? fs.readFileSync(emFile, 'utf8') : '';
      const mi = emSrc.indexOf('void ming_main(void) {');
      const mj = mi >= 0 ? emSrc.indexOf('\n    }\n', mi) : -1;
      const body = mi >= 0 && mj > mi ? emSrc.slice(mi, mj) : '';
      const calls = (body.match(/\bm\d+\(\)/g) ?? []).length;
      const escOp = op.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const formal = new RegExp('\\b__t\\d+ ' + escOp + ' __t\\d+\\b').test(body);
      const ok = em.status === 0 && calls === 2 && formal;
      if (!ok) okAll93 = false;
      results.push(`${tag}:${em.status}/${calls}/${formal}`);
    }
    check('v115.39:#93 单次求值结构断言——比较/f64 四则/位运算(i64/u64)每操作数调用恰 2 次(一侧一次)且正式运算只引用临时(__t op __t)',
      okAll93, 'results=' + JSON.stringify(results));
  }

  // ---- v115.40 #94(v1.02.5,plan §5.1):`<<=`/`>>=` 死分支收口 ----
  // parser.js ASSIGN_OPS 不含移位复合(词法 OPS2 把 `<<=` 拆成 `<<` + `=` → RHS 起始 `=`
  // → M2001),Assign 节点不可达;cbackend/wasm 白名单与 compiler 通用路径的移位分支是
  // 死代码——compiler 侧 BIN['<']=13/BIN['>']=15 若被未来语法误触会静默发射比较指令。
  // 处置:两处白名单删除 + compiler 显式防御断言(源码结构锁定,行为面锁 M2001 回归)。
  {
    const shiftAssign94 = (op, tag) => w115('shift_assign_94_' + tag + '.ming', [
      'fn main() -> i64 with io {',
      '    let mut x: i64 = 1;',
      `    x ${op} 1;`,
      '    x',
      '}',
    ].join('\n'));
    const rs = runMing(['check', shiftAssign94('<<=', 'shl')]);
    const rr = runMing(['check', shiftAssign94('>>=', 'shr')]);
    const cb94 = fs.readFileSync(path.join(ROOT, 'src', 'cbackend.js'), 'utf8');
    const wm94 = fs.readFileSync(path.join(ROOT, 'src', 'wasm.js'), 'utf8');
    const cp94 = fs.readFileSync(path.join(ROOT, 'src', 'compiler.js'), 'utf8');
    const ps94 = fs.readFileSync(path.join(ROOT, 'src', 'parser.js'), 'utf8');
    check('v115.40:#94 死分支锁定——`x <<= 1`/`x >>= 1` 仍在解析期 M2001(语法面不放开);cbackend/wasm 白名单不含 \'<<=\'/\'>>=\';compiler 含防御断言;parser ASSIGN_OPS 无移位复合',
      rs.code === 1 && rr.code === 1
      && (rs.stderr ?? '').includes('M2001') && (rr.stderr ?? '').includes('M2001')
      && (rs.stderr ?? '').includes('无法解析的表达式') && (rr.stderr ?? '').includes('无法解析的表达式')
      && !cb94.includes("'<<='") && !cb94.includes("'>>='")
      && !wm94.includes("'<<='") && !wm94.includes("'>>='")
      && cb94.includes("['+=', '-=', '*=', '/=', '%=']")
      && cp94.includes('不支持的复合赋值:')
      && !/ASSIGN_OPS = new Set\(\[[^\]]*'<<='/.test(ps94) && !/ASSIGN_OPS = new Set\(\[[^\]]*'>>='/.test(ps94),
      `check=${rs.code}/${rr.code} stderr=${JSON.stringify((rs.stderr ?? '').slice(0, 80))} cbShift=${cb94.includes("'<<='")}/${cb94.includes("'>>='")} wmShift=${wm94.includes("'<<='")}/${wm94.includes("'>>='")} guard=${cp94.includes('不支持的复合赋值:')}`);
  }

  // v115.41 审查 MINOR-1:条件位双面——`if ma() < mb()` 的 emit-c 也必须物化两侧。
  // 只回退 emitCond 半边而保留 emitBin 时,本断言必红(评审在临时副本实测过该回退盲区)。
  {
    const condResults = [];
    let condOk = true;
    for (const [tag, ty, lit] of [['i64', 'i64', (n) => String(n)], ['f64', 'f64', (n) => n + '.5']]) {
      const f = w115('emit93_cond_' + tag + '.ming', [
        `fn ma() -> ${ty} { return ${lit(1)}; }`,
        `fn mb() -> ${ty} { return ${lit(2)}; }`,
        `fn main() with io { if ma() < mb() { print("t"); } else { print("f"); } print("end"); }`,
      ].join('\n'));
      const emDir = path.join(dir115, 'emit93-cond-' + tag);
      const em = spawnSync(process.execPath, [MING, 'cc', f, '--emit-c', '--out', emDir], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      const emFile = path.join(emDir, 'emit93_cond_' + tag + '.c');
      const emSrc = fs.existsSync(emFile) ? fs.readFileSync(emFile, 'utf8') : '';
      const mi = emSrc.indexOf('void ming_main(void) {');
      const mj = mi >= 0 ? emSrc.indexOf('\n    }\n', mi) : -1;
      const body = mi >= 0 && mj > mi ? emSrc.slice(mi, mj) : '';
      const calls = (body.match(/\bm\d+\(\)/g) ?? []).length;
      const formal = /\bif \(\(__t\d+ < __t\d+\)\)/.test(body);
      if (!(em.status === 0 && calls === 2 && formal)) condOk = false;
      condResults.push(`${tag}:${em.status}/${calls}/${formal}`);
    }
    check('v115.41:审查 MINOR-1——条件位 `if ma() < mb()` 的 emit-c 同样物化两侧(calls=2 且 "if ((__t < __t))";只回退 emitCond 半边时本断言必红)',
      condOk, 'results=' + JSON.stringify(condResults));
  }

  // v115.42 审查 NOTE-3:bool 比较面(值位/条件位 ==/!=)三腿一致。**诚实限制**:bool 返回
  // 调用的比较形态走 C1 面被拒("比较两侧类型"实测)——故用例用 bool 变量(cc 可达),
  // 锁 bool 比较语义与条件位;调用形态的 bool 比较物化在 C1 面不可达(如实登记)。
  const boolCmp93 = w115('bool_cmp93.ming', [
    'fn main() with io {',
    '    let a = true; let b = false;',
    '    let x = a == b;',
    '    let y = a != b;',
    '    print(str(x)); print(str(y));',
    '    if a != b { print("t"); } else { print("f"); }',
    '    print("end");',
    '}',
  ].join('\n'));
  {
    const r = legs115(boolCmp93, 'bool-cmp93');
    check('v115.42:审查 NOTE-3——bool 值位/条件位 ==/!= 三腿 0 且 stdout 逐字 "false/true/t/end"(调用形态 bool 比较在 C1 不可达,如实限制)',
      sameLegs115(r) && r.tree.code === 0 && r.tree.stdout === 'false\ntrue\nt\nend\n' && (!r.cc || r.cc.stdout === 'false\ntrue\nt\nend\n'),
      fmtLegs115(r));
  }
}
// ===================== §116 SMT-LIB fixture 黄金本地门槛(R-19;审查 NOTE-4)====================
