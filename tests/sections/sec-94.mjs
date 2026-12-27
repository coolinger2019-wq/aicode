// ===================== 94. v0.85:VM ADDI 两件收口(plan §4.13.5 v0.85 审查登记 ②/③)=====================
secBegin('94');
// 文件所有权:§94 = 本区全部用例。实现面:src/vm.js OP.ADDI。
// ② >2^53 合法 i64 和假报 M4002(硬规则 1 双引擎分歧):VM ADDI number 路径
//    isSafeInteger 失败曾直接置 null 按溢出 panic;现回落 BigInt 精确重算
//    (interp.intBin '+' 同款策略),合法和正常产出、真溢出仍 M4002。
// ③ ADDI `-=` 越界消息模板:统一 `整数+溢出:a + -1` 曾与 tree 的
//    `整数-溢出:a - 1`(intBin('-') → panicOverflow('-'))分歧;现按增量符号选模板。
// 范围说明:ADDI 仅由 compiler.js 发射于 `x += 1` / `x -= 1`(IntLit 恰为 1;
// `x += 2`/`x += y` 走 BINSETI/BINSET2 → intBin,不在本修复面)。
// 窄型 `+=` 溢出属 v0.85 登记 ①(Agent A §93 intBin fits 门);该修复与本文合并后,
// v94.10 按"两批合并后"口径锁定三腿 M4002(缺该修复时 tree 会静默回绕 127+1=128)。
// 窄型 `-=` 由 intBin '-' 既有 fits 门覆盖,照常锁定(v94.4/v94.5)。
{
  const dir94 = path.join(TMP, 'v94');
  fs.mkdirSync(dir94, { recursive: true });
  const m94 = (name, src) => { const f = path.join(dir94, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const threeLegs94 = (p) => ['', '--no-wasm', '--tree'].map((fl) => runMing(fl ? ['run', p, fl] : ['run', p]));
  const fl94 = (r) => ((r.stderr ?? '').split('\n')[0] || '');

  // ---- v94.1:合法 sum > 2^53(number 精度失效 ≠ 溢出)三腿逐字 ----
  {
    const p = m94('v94_safe53.ming', [
      'fn main() -> i64 with io {',
      '  let mut x: i64 = 9007199254740991;',
      '  x += 1;',
      '  print(str(x));',
      '  let mut y: i64 = -9007199254740991;',
      '  y -= 1;',
      '  print(str(y));',
      '  y += 1;',
      '  print(str(y));',
      '  let mut z: i64 = 9223372036854775806;',
      '  z += 1;',
      '  print(str(z));',
      '  z -= 1;',
      '  print(str(z));',
      '  return 0;',
      '}',
    ].join('\n'));
    const want = '9007199254740992\n-9007199254740992\n-9007199254740991\n9223372036854775807\n9223372036854775806\n';
    const legs = threeLegs94(p);
    check('v94.1:2^53-1 += 1 / -2^53-1 -= 1 / i64::MAX-1 ± 1 均合法——三腿逐字(修复前 VM ADDI isSafeInteger 失败假报 M4002)',
      legs.every((r) => r.code === 0 && r.stdout === want),
      `legs=${legs.map((r) => r.code + ':' + JSON.stringify((r.stdout ?? '').slice(0, 80)) + ':' + JSON.stringify(fl94(r).slice(0, 80))).join(' | ')}`);
  }

  // ---- v94.2:i64::MAX += 1 真溢出——三腿首行逐字 M4002(exit 101) ----
  {
    const p = m94('v94_max.ming', [
      'fn main() -> i64 with io {',
      '  let mut x: i64 = 9223372036854775807;',
      '  x += 1;',
      '  print(str(x));',
      '  return 0;',
      '}',
    ].join('\n'));
    const legs = threeLegs94(p);
    const msg = 'M4002[integer-overflow]: 整数+溢出:9223372036854775807 + 1 超出 i64 范围';
    const ok = legs.every((r) => r.code === 101 && fl94(r).startsWith(p + ':3:3:') && fl94(r).includes(msg))
      && fl94(legs[0]) === fl94(legs[1]) && fl94(legs[0]) === fl94(legs[2]);
    check('v94.2:i64::MAX += 1 三腿 M4002 首行逐字(整数+溢出:9223372036854775807 + 1 超出 i64 范围)',
      ok, `legs=${legs.map((r) => r.code + ':' + JSON.stringify(fl94(r).slice(0, 100))).join(' | ')}`);
  }

  // ---- v94.3:i64::MIN -= 1 真溢出——三腿首行逐字(修复前 VM 为 `整数+溢出:a + -1`) ----
  {
    const p = m94('v94_min.ming', [
      'fn main() -> i64 with io {',
      '  let mut x: i64 = -9223372036854775808;',
      '  x -= 1;',
      '  print(str(x));',
      '  return 0;',
      '}',
    ].join('\n'));
    const legs = threeLegs94(p);
    const msg = 'M4002[integer-overflow]: 整数-溢出:-9223372036854775808 - 1 超出 i64 范围';
    const ok = legs.every((r) => r.code === 101 && fl94(r).startsWith(p + ':3:3:') && fl94(r).includes(msg))
      && fl94(legs[0]) === fl94(legs[1]) && fl94(legs[0]) === fl94(legs[2]);
    check('v94.3:i64::MIN -= 1 三腿 M4002 首行逐字(整数-溢出:-9223372036854775808 - 1 超出 i64 范围)',
      ok, `legs=${legs.map((r) => r.code + ':' + JSON.stringify(fl94(r).slice(0, 100))).join(' | ')}`);
  }

  // ---- v94.4:i8 下界 -= 1——窄宽度 '-' 模板三腿逐字 ----
  {
    const p = m94('v94_i8.ming', [
      'fn main() -> i64 with io {',
      '  let mut x: i8 = -128i8;',
      '  x -= 1;',
      '  print(str(x));',
      '  return 0;',
      '}',
    ].join('\n'));
    const legs = threeLegs94(p);
    const msg = 'M4002[integer-overflow]: 整数-溢出:-128 - 1 超出 i8 范围';
    const ok = legs.every((r) => r.code === 101 && fl94(r).includes(msg))
      && fl94(legs[0]) === fl94(legs[1]) && fl94(legs[0]) === fl94(legs[2])
      && fl94(legs[0]).startsWith(p + ':3:3:');
    check('v94.4:i8::MIN -= 1 三腿 M4002 首行逐字(整数-溢出:-128 - 1 超出 i8 范围;位置 3:3)',
      ok, `legs=${legs.map((r) => r.code + ':' + JSON.stringify(fl94(r).slice(0, 100))).join(' | ')}`);
  }

  // ---- v94.5:i32 下界 -= 1——i32 宽度 '-' 模板三腿逐字 ----
  {
    const p = m94('v94_i32.ming', [
      'fn main() -> i64 with io {',
      '  let mut y: i32 = (-2147483647 - 1) as i32;',
      '  y -= 1;',
      '  print(str(y));',
      '  return 0;',
      '}',
    ].join('\n'));
    const legs = threeLegs94(p);
    const msg = 'M4002[integer-overflow]: 整数-溢出:-2147483648 - 1 超出 i32 范围';
    const ok = legs.every((r) => r.code === 101 && fl94(r).includes(msg))
      && fl94(legs[0]) === fl94(legs[1]) && fl94(legs[0]) === fl94(legs[2])
      && fl94(legs[0]).startsWith(p + ':3:3:');
    check('v94.5:i32::MIN -= 1 三腿 M4002 首行逐字(整数-溢出:-2147483648 - 1 超出 i32 范围;位置 3:3)',
      ok, `legs=${legs.map((r) => r.code + ':' + JSON.stringify(fl94(r).slice(0, 100))).join(' | ')}`);
  }

  // ---- v94.6:u8 下界 -= 1——无符号同模板(后缀 `i8u` 沿 panicOverflow 既有口径) ----
  {
    const p = m94('v94_u8.ming', [
      'fn main() -> i64 with io {',
      '  let mut x: u8 = 0u8;',
      '  x -= 1;',
      '  print(str(x));',
      '  return 0;',
      '}',
    ].join('\n'));
    const legs = threeLegs94(p);
    const msg = 'M4002[integer-overflow]: 整数-溢出:0 - 1 超出 i8u 范围';
    const ok = legs.every((r) => r.code === 101 && fl94(r).includes(msg))
      && fl94(legs[0]) === fl94(legs[1]) && fl94(legs[0]) === fl94(legs[2])
      && fl94(legs[0]).startsWith(p + ':3:3:');
    check('v94.6:u8 0 -= 1 三腿 M4002 首行逐字(整数-溢出:0 - 1 超出 i8u 范围;后缀沿既有 panicOverflow 口径,位置 3:3)',
      ok, `legs=${legs.map((r) => r.code + ':' + JSON.stringify(fl94(r).slice(0, 100))).join(' | ')}`);
  }

  // ---- v94.7:界内 ±1 多宽度零回归(i64/i32/i8/u8;修复对合法路径零扰动) ----
  {
    const p = m94('v94_inrange.ming', [
      'fn main() -> i64 with io {',
      '  let mut a: i64 = 5;',
      '  a -= 1;',
      '  a += 1;',
      '  print(str(a));',
      '  let mut b: i32 = 5i32;',
      '  b -= 1;',
      '  b += 1;',
      '  print(str(b));',
      '  let mut c: i8 = -128i8;',
      '  c += 1;',
      '  c -= 1;',
      '  print(str(c));',
      '  let mut d: u8 = 0u8;',
      '  d += 1;',
      '  d -= 1;',
      '  print(str(d));',
      '  return 0;',
      '}',
    ].join('\n'));
    const legs = threeLegs94(p);
    check('v94.7:界内 ±1 多宽度零回归——i64 5→4→5、i32 5→4→5、i8 -128→-127→-128、u8 0→1→0 三腿逐字',
      legs.every((r) => r.code === 0 && r.stdout === '5\n5\n-128\n0\n'),
      `legs=${legs.map((r) => r.code + ':' + JSON.stringify((r.stdout ?? '').slice(0, 40))).join(' | ')}`);
  }

  // ---- v94.8:v92.5 零校准重断言(i32 局部 ±1 三腿;本修复不改变合法路径) ----
  {
    const p = m94('v94_v925.ming', [
      'fn main() -> i64 with io {',
      '  let a: i64 = 5;',
      '  let mut x: i32 = a as i32;',
      '  x += 1;',
      '  print(x);',
      '  x -= 1;',
      '  print(x);',
      '  0',
      '}',
    ].join('\n'));
    const legs = threeLegs94(p);
    check('v94.8:v92.5 零校准重断言——i32 局部 += 1/-= 1 三腿一致(5→6→5)',
      legs.every((r) => r.code === 0 && r.stdout === '6\n5\n'),
      `legs=${legs.map((r) => r.code + ':' + JSON.stringify((r.stdout ?? '').slice(0, 40))).join(' | ')}`);
  }

  // ---- v94.9:v91.9 零校准锚点重断言(i32::MIN 取负仍 M4002 2:72 逐字) ----
  {
    const p = m94('v94_v919.ming', 'fn f(a: i32) -> i32 { return -a; }\nfn main() -> i64 with io { let a = (-2147483647 - 1) as i32; print(str(-a)); return 0; }\n');
    const legs = threeLegs94(p);
    const ok = legs.every((r) => r.code === 101 && fl94(r).includes('M4002'))
      && fl94(legs[0]) === fl94(legs[1]) && fl94(legs[0]) === fl94(legs[2])
      && fl94(legs[0]).includes('整数取负溢出:--2147483648 超出范围')
      && fl94(legs[0]).startsWith(p + ':2:72:');
    check('v94.9:v91.9 零校准锚点——i32::MIN 取负三腿仍 M4002 首行逐字(位置 2:72)',
      ok, `legs=${legs.map((r) => r.code + ':' + JSON.stringify(fl94(r).slice(0, 90))).join(' | ')}`);
  }
  // ---- v94.10:窄型 `+=` 溢出跨批交互(登记 ①,Agent A §93 intBin fits 门)——
  //      断言按"两批合并后"口径:三腿 M4002 首行逐字(缺该修复时 tree 静默回绕 127+1=128) ----
  {
    const cases = [
      ['v94_i8add.ming', ['fn main() -> i64 with io {', '  let mut x: i8 = 127i8;', '  x += 1;', '  print(str(x));', '  return 0;', '}'].join('\n'),
        'M4002[integer-overflow]: 整数+溢出:127 + 1 超出 i8 范围'],
      ['v94_u8add.ming', ['fn main() -> i64 with io {', '  let mut x: u8 = 255u8;', '  x += 1;', '  print(str(x));', '  return 0;', '}'].join('\n'),
        'M4002[integer-overflow]: 整数+溢出:255 + 1 超出 i8u 范围'],
    ];
    let ok = true;
    const detail = [];
    for (const [name, src, msg] of cases) {
      const p = m94(name, src);
      const legs = threeLegs94(p);
      if (!(legs.every((r) => r.code === 101 && fl94(r).startsWith(p + ':3:3:') && fl94(r).includes(msg))
        && fl94(legs[0]) === fl94(legs[1]) && fl94(legs[0]) === fl94(legs[2]))) ok = false;
      detail.push(name + '=' + legs.map((r) => r.code + ':' + JSON.stringify(fl94(r).slice(0, 90))).join(' | '));
    }
    check('v94.10:窄型 += 1 溢出三腿 M4002 首行逐字(i8 127 / i8u 255;登记 ① 的 intBin fits 门与 ADDI 合并后口径)',
      ok, detail.join(' ;; '));
  }
  // ---- v94.11:相邻复合赋值形态核验——ADDI 仅 ±1;`x -= 2`(BINSETI)/`x += y`(BINSET2)
  //      走 intBin 既有 '-'/'+' 模板,三腿首行逐字(证明本修复的符号选择与既有面同口径) ----
  {
    const cases = [
      ['v94_sub2.ming', ['fn main() -> i64 with io {', '  let mut x: i64 = -9223372036854775808;', '  x -= 2;', '  print(str(x));', '  return 0;', '}'].join('\n'),
        'M4002[integer-overflow]: 整数-溢出:-9223372036854775808 - 2 超出 i64 范围', 3],
      ['v94_addvar.ming', ['fn main() -> i64 with io {', '  let mut x: i64 = 9223372036854775807;', '  let y: i64 = 1;', '  x += y;', '  print(str(x));', '  return 0;', '}'].join('\n'),
        'M4002[integer-overflow]: 整数+溢出:9223372036854775807 + 1 超出 i64 范围', 4],
    ];
    let ok = true;
    const detail = [];
    for (const [name, src, msg, line] of cases) {
      const p = m94(name, src);
      const legs = threeLegs94(p);
      if (!(legs.every((r) => r.code === 101 && fl94(r).startsWith(p + ':' + line + ':3:') && fl94(r).includes(msg))
        && fl94(legs[0]) === fl94(legs[1]) && fl94(legs[0]) === fl94(legs[2]))) ok = false;
      detail.push(name + '=' + legs.map((r) => r.code + ':' + JSON.stringify(fl94(r).slice(0, 90))).join(' | '));
    }
    check('v94.11:相邻形态 `x -= 2`(BINSETI)与 `x += y`(BINSET2)溢出三腿首行逐字(符号模板与 ADDI 同口径)',
      ok, detail.join(' ;; '));
  }
  // ---- v94.12:wasm 腿同口径——eligible 函数内 `x -= 1` 下界溢出(严格模式证明 wasm
  //      真实执行,非 VM 回落;wasm 本就 '-' 模板,VM 修复后四腿首行逐字) ----
  {
    const p = m94('v94_elig_sub.ming', [
      'fn g(a: i64) -> i64 { let mut x = a; x -= 1; return x; }',
      'fn main() with io { print(str(g(-9223372036854775808))); }',
    ].join('\n') + '\n');
    const msg = 'M4002[integer-overflow]: 整数-溢出:-9223372036854775808 - 1 超出 i64 范围';
    const legs = threeLegs94(p);
    const strict = runMing(['run', p, '--strict-wasm']);
    const ok = legs.every((r) => r.code === 101 && fl94(r).includes(msg))
      && fl94(legs[0]) === fl94(legs[1]) && fl94(legs[0]) === fl94(legs[2])
      && strict.code === 101 && fl94(strict) === fl94(legs[0]);
    check('v94.12:eligible 函数内 `x -= 1` 下界溢出——四腿(tree/VM/wasm/strict exit 101)首行逐字(wasm 真实执行不回落)',
      ok, `legs=${legs.map((r) => r.code + ':' + JSON.stringify(fl94(r).slice(0, 90))).join(' | ')} strict=${strict.code}:${JSON.stringify(fl94(strict).slice(0, 90))}`);
  }

  // ---- v94.13:wasm 腿合法 2^53 和——eligible 函数内 `x += 1` 三腿逐字 +
  //      [wasm] fn h OK(MING_WASM_DEBUG 证明真实经 wasm 而非 VM 回落) ----
  {
    const p = m94('v94_elig_safe53.ming', [
      'fn h(a: i64) -> i64 { let mut x = a; x += 1; return x; }',
      'fn main() with io { print(str(h(9007199254740991))); }',
    ].join('\n') + '\n');
    const want = '9007199254740992\n';
    const legs = threeLegs94(p);
    const strict = runMing(['run', p, '--strict-wasm']);
    const dbg = runMing(['run', p], { env: { MING_WASM_DEBUG: '1' } });
    const ok = legs.every((r) => r.code === 0 && r.stdout === want)
      && strict.code === 0 && strict.stdout === want
      && dbg.stdout === want && (dbg.stderr ?? '').includes('[wasm] fn h OK');
    check('v94.13:eligible 函数内 `x += 1` 于 2^53-1——四腿逐字 9007199254740992 且 wasm 真实执行([wasm] fn h OK)',
      ok, `legs=${legs.map((r) => r.code + ':' + JSON.stringify((r.stdout ?? '').slice(0, 40))).join(' | ')} strict=${strict.code}:${JSON.stringify(strict.stdout)} dbg=${JSON.stringify((dbg.stderr ?? '').split('\n').filter((l) => l.includes('[wasm] fn h')).join(' '))}`);
  }
  // ---- §94-END
}

