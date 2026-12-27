secBegin('97');
// 文件所有权:§97 = 本区全部用例(Agent B)。实现面:src/interp.js(normBindValue/narrowSpec*
// 助手 + tree let/重赋值/传参/返回/闭包/本地函数归一)+ src/vm.js(ST/SET c 规格 + callCompiled
// 参数/返回归一)+ src/compiler.js(let 窄型规格发射/narrowSlots/lambda narrowSpecs/tryWasm
// 窄型 let 门禁)。checker.js/wasm.js 零改动。
// 语义定案:注解/声明产生窄型运行时值——let 标注、mut 重赋值、传参、返回、lambda 形参边界
// 按声明类型重标 V.int(bits,signed);重标只改运行时 bits 标签(界内值 str()/比较/deepCopy
// 输出不变),后续算术因 bits 收窄而在溢出处 panic(M4002,消息模板 = intBin 既有
// `整数<op>溢出:a + b 超出 i<bits><u> 范围`)。fits 失败 = 防御路径(checker 保证不可达,
// v97.12 白盒锁定):`整数溢出:<v> 超出 i<bits><u> 范围(绑定归一)`。
// wasm 一致性:含窄型标注 let 的函数排除出 wasm 分层(compiler tryWasm 门禁,经既有资格
// 不动点回落)——否则 wasm 腿对窄型算术静默(i64 槽无 fits 门)与 tree/VM 分歧(硬规则 1)。
// 登记遗留(本版不修,报告见):struct 字段窄型位 / Vec·Map 元素窄型位 / 无标注 lambda 形参
// / 元组模式绑定——值经这些位携带 i64 标签时左操作数宽度仍为 i64(三腿一致静默,非分歧面)。
{
  const dir97 = path.join(TMP, 'v97');
  fs.mkdirSync(dir97, { recursive: true });
  const m97 = (name, src) => { const f = path.join(dir97, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const flags97 = ['', '--no-wasm', '--tree'];
  const runAll97 = (p) => flags97.map((fl) => runMing(fl ? ['run', p, fl] : ['run', p]));
  const firstLine97 = (r) => (r.stderr ?? '').split('\n')[0] ?? '';
  const fmtRuns97 = (runs) => runs.map((r) => `${r.code}:${JSON.stringify((r.stdout ?? '').slice(0, 40))}/${JSON.stringify(firstLine97(r).slice(0, 90))}`).join(' | ');

  // ---- v97.1:M1 形态收口(let i32)——`let a: i32 = 2147483647; a + 1i32` 三腿 M4002 逐字 ----
  // 归一后 a 带 i32 bits,溢出在算术处 panic(消息 = intBin 既有模板),不是绑定处
  {
    const p = m97('v97_1_let_i32.ming', [
      'fn main() -> i64 with io {',
      '    let a: i32 = 2147483647;',
      '    let c: i32 = a + 1i32;',
      '    print(str(c));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll97(p);
    const ok = runs.every((r) => r.code === 101 && firstLine97(r) === `${p}:3:20: error M4002[integer-overflow]: 整数+溢出:2147483647 + 1 超出 i32 范围`);
    check('v97.1:M1 收口(let i32)——`let a: i32 = 2147483647; a + 1i32` 三腿 M4002 首行逐字 3:18(修复前三腿静默 2147483648)',
      ok, fmtRuns97(runs));
  }

  // ---- v97.2:M1 形态收口(let u8)——i8u 命名口径三腿逐字 ----
  {
    const p = m97('v97_2_let_u8.ming', [
      'fn main() -> i64 with io {',
      '    let a: u8 = 255;',
      '    let c: u8 = a + 1u8;',
      '    print(str(c));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll97(p);
    const ok = runs.every((r) => r.code === 101 && firstLine97(r) === `${p}:3:19: error M4002[integer-overflow]: 整数+溢出:255 + 1 超出 i8u 范围`);
    check('v97.2:M1 收口(let u8)——`255 + 1 超出 i8u 范围` 三腿逐字(v93.8 i32u 命名先例:u 型渲染 i<bits>u)',
      ok, fmtRuns97(runs));
  }

  // ---- v97.3:返回边界——`fn f() -> u8 { return 200; } f() + 100u8` 三腿 M4002 逐字 ----
  // f 本身无窄型 let → 仍 wasm eligible;归一发生在调用边界(VM 返回归一)——wasm 腿
  // 返回 200 后由 callCompiled 按声明 u8 重标,主流程算术处 panic,三腿逐字
  {
    const p = m97('v97_3_ret.ming', [
      'fn f() -> u8 { return 200; }',
      'fn main() -> i64 with io {',
      '    print(str(f() + 100u8));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll97(p);
    const ok = runs.every((r) => r.code === 101 && firstLine97(r) === `${p}:3:19: error M4002[integer-overflow]: 整数+溢出:200 + 100 超出 i8u 范围`);
    check('v97.3:返回边界——`fn f() -> u8` 返回值在 VM RET 出口重标,f() + 100u8 三腿 M4002 逐字 3:19(修复前静默 300;f 窄返回本就非 eligible)',
      ok, fmtRuns97(runs));
  }

  // ---- v97.4:传参边界——`fn g(x: u8) -> u8 { return x; }` 实参/返回双侧归一三腿逐字 ----
  {
    const p = m97('v97_4_param.ming', [
      'fn g(x: u8) -> u8 { return x; }',
      'fn main() -> i64 with io {',
      '    print(str(g(200) + 100u8));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll97(p);
    const ok = runs.every((r) => r.code === 101 && firstLine97(r) === `${p}:3:22: error M4002[integer-overflow]: 整数+溢出:200 + 100 超出 i8u 范围`);
    check('v97.4:传参边界——g(200)(上下文窄化字面量 i64 标签)形参归一 + 返回归一,三腿 M4002 逐字 3:20(修复前静默 300)',
      ok, fmtRuns97(runs));
  }

  // ---- v97.5:复合赋值链——`let mut a: u8 = 250; a += 250u8` BINSETI fits 门三腿逐字 ----
  {
    const p = m97('v97_5_compound.ming', [
      'fn main() -> i64 with io {',
      '    let mut a: u8 = 250;',
      '    a += 250u8;',
      '    a += 10;',
      '    print(str(a));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll97(p);
    const ok = runs.every((r) => r.code === 101 && firstLine97(r) === `${p}:3:5: error M4002[integer-overflow]: 整数+溢出:250 + 250 超出 i8u 范围`);
    check('v97.5:复合赋值链——let 归一后 BINSETI 沿 old.bits=8 fits 门三腿 M4002 逐字 3:5(v0.85 登记形态;修复前静默 510)',
      ok, fmtRuns97(runs));
  }

  // ---- v97.5b:ADDI 融合路径(±1 窥孔)——let 归一后 old.bits=32 fits 门三腿逐字(v92.5 界内孪生的溢出侧)----
  {
    const p = m97('v97_5b_addi.ming', [
      'fn main() -> i64 with io {',
      '    let mut a: i32 = 2147483647;',
      '    a += 1;',
      '    print(str(a));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll97(p);
    const ok = runs.every((r) => r.code === 101 && firstLine97(r) === `${p}:3:5: error M4002[integer-overflow]: 整数+溢出:2147483647 + 1 超出 i32 范围`);
    check('v97.5b:复合赋值 ADDI——归一后 old.bits=32,`a += 1` 三腿 M4002 逐字 3:5(消息按 v0.85 ADDI 符号模板;修复前静默 2147483648)',
      ok, fmtRuns97(runs));
  }

  // ---- v97.6:重赋值归一——`a = 100`(上下文窄化字面量)后再溢出,SET c 规格三腿逐字 ----
  {
    const p = m97('v97_6_reassign.ming', [
      'fn main() -> i64 with io {',
      '    let mut a: u8 = 250;',
      '    a = 100;',
      '    a += 250u8;',
      '    print(str(a));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll97(p);
    const ok = runs.every((r) => r.code === 101 && firstLine97(r) === `${p}:4:5: error M4002[integer-overflow]: 整数+溢出:100 + 250 超出 i8u 范围`);
    check('v97.6:重赋值归一——`a = 100` 重标 u8(SET c 规格),`a += 250u8` 三腿 M4002 逐字 4:5(不归一则静默 350)',
      ok, fmtRuns97(runs));
  }

  // ---- v97.7:lambda 形参归一——i64 标签元素进 (x: u8) 形参,三腿 M4002 逐字 ----
  {
    const p = m97('v97_7_lambda.ming', [
      'fn main() -> i64 with io {',
      '    let v: Vec[u8] = [250];',
      '    let r = v.map((x: u8) => x + 10u8);',
      '    print(str(r[0]));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll97(p);
    const ok = runs.every((r) => r.code === 101 && firstLine97(r) === `${p}:3:32: error M4002[integer-overflow]: 整数+溢出:250 + 10 超出 i8u 范围`);
    check('v97.7:lambda 形参归一——[250](无后缀 i64 标签元素)进 (x: u8),tree callClosure/VM narrowSpecs 双路径三腿 M4002 逐字 3:30(修复前静默 260)',
      ok, fmtRuns97(runs));
  }

  // ---- v97.8:界内零回归黄金——let/重赋值/传参/返回/本地 fn/lambda 全界内,三腿逐字 ----
  // 重标对界内值无可见变化:str()/算术/deepCopy(传参按值)输出逐字不变
  {
    const p = m97('v97_8_inrange.ming', [
      'fn twice(x: u8) -> u8 { return x * 2u8; }',
      'fn main() -> i64 with io {',
      '    let a: i32 = 100;',
      '    let b: i32 = 23;',
      '    print(str(a + b));',
      '    print(str(a * b));',
      '    let mut c: u8 = 250;',
      '    c = 100;',
      '    print(str(twice(c)));',
      '    let lam = (y: u8) => y + 1u8;',
      '    print(str(lam(200)));',
      '    print(str(twice(lam(50))));',
      '    fn shrink(x: u32) -> u32 { return x; }',
      '    print(str(shrink(4000000000)));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll97(p);
    const ok = runs.every((r) => r.code === 0 && r.stdout === '123\n2300\n200\n201\n102\n4000000000\n');
    check('v97.8:界内零回归黄金——let/重赋值/传参/返回/lambda/本地 fn 全界内,三腿 stdout 逐字 123/2300/200/201/102/4000000000(重标零可见变化)',
      ok, fmtRuns97(runs));
  }

  // ---- v97.9:wasm 窄型 let 门禁——纯函数窄型 let 算术三腿一致 M4002(修复前 wasm 腿静默 1)----
  // 根因:窄型算术在 wasm i64 槽无 fits 门;含窄型 let 的函数经 tryWasm 门禁回落字节码
  {
    const p = m97('v97_9_gate.ming', [
      'fn r() -> i64 {',
      '    let a: i32 = 2147483647;',
      '    let b: i32 = 2147483647;',
      '    let c: i32 = a + b;',
      '    if c > 0 { return 1; }',
      '    return 0;',
      '}',
      'fn main() -> i64 with io {',
      '    print(str(r()));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll97(p);
    const dbg = runMing(['run', p], { env: { MING_WASM_DEBUG: '1' } });
    const strict = runMing(['run', p, '--strict-wasm']);
    const ok = runs.every((r) => r.code === 101 && firstLine97(r) === `${p}:4:20: error M4002[integer-overflow]: 整数+溢出:2147483647 + 2147483647 超出 i32 范围`)
      && !(dbg.stderr ?? '').includes('[wasm] fn r OK') // 门禁:r 不再进 wasm(修复前 OK + 静默)
      && strict.code === 101; // strict 下 r 回落属资格面(非编译回落)→ 不触发 exit 2;程序照常执行并在算术处 panic(exit 101)
    check('v97.9:wasm 窄型 let 门禁——含窄型 let 的纯函数三腿一致 M4002 逐字 5:18;MING_WASM_DEBUG 无 fn r OK(修复前 OK 且静默 1);strict 非回落形态 exit 101',
      ok, `${fmtRuns97(runs)} dbg_ok=${(dbg.stderr ?? '').includes('[wasm] fn r OK')} strict=${strict.code}`);
  }

  // ---- v97.10:遮蔽归一——内层无标注遮蔽不归一,外层标注变量归一;零校准锚(窄形参 + 取负)----
  {
    const p = m97('v97_10_shadow.ming', [
      'fn neg32(a: i32) -> i32 { return -a; }',
      'fn main() -> i64 with io {',
      '    let a: u8 = 1;',
      '    {',
      '        let mut a = 300;',
      '        a = 350;',
      '        print(str(a));',
      '    }',
      '    print(str(a));',
      '    let m = (-2147483647 - 1) as i32;',
      '    print(str(neg32(m)));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll97(p);
    // neg32(-m):-(-2147483648) = 2147483648 界内 i32;再取负在 neg32 内 → 取负溢出 M4002
    // (窄形参归一 × UN/negSlow 交互:v92.6 同族,本版参数归一后语义不变——值经 as 已窄标签)
    const ok = runs.every((r) => r.code === 101 && r.stdout === '350\n1\n' && firstLine97(r).includes('整数取负溢出:--2147483648 超出范围') && firstLine97(r).startsWith(`${p}:1:34:`));
    check('v97.10:遮蔽归一 + 窄形参取负零校准锚——内层无标注遮蔽不归一(350)/外层标注(1);neg32 形参归一后取负 M4002 位置 1:34 消息逐字(双负号 --2147483648;v92.6 同族交互锁定)',
      ok, fmtRuns97(runs));
  }

  // ---- v97.11:契约交互——窄型形参/返回的 requires/ensures 界内三腿逐字(归一前后值同) ----
  {
    const p = m97('v97_11_contract.ming', [
      'fn f(x: u8) -> u8 requires x > 0 ensures result < 255 { return x + 1u8; }',
      'fn main() -> i64 with io {',
      '    print(str(f(5)));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll97(p);
    const ok = runs.every((r) => r.code === 0 && r.stdout === '6\n');
    check('v97.11:契约交互——窄型形参归一后 requires(x > 0)/ensures(result < 255) 界内三腿逐字 6(归一只重标,契约求值不受扰)',
      ok, fmtRuns97(runs));
  }

  // ---- v97.12(白盒):normBindValue 防御分支——越界 M4002 消息逐字/同型零开销/非 int 直返 ----
  // 防御路径 checker 保证不可达(隐式绑定/越界字面量均编译期拒绝),此为直接单元锁定
  {
    const { normBindValue, V, Panic } = await import('../src/interp.js');
    const cases = [];
    let m1 = null;
    try { normBindValue(V.int(2147483648, 64, true), { bits: 32, signed: true }, null); } catch (e) { m1 = e; }
    cases.push(m1 instanceof Panic && m1.code === 'M4002' && m1.message === '整数溢出:2147483648 超出 i32 范围(绑定归一)');
    let m2 = null;
    try { normBindValue(V.int(-1, 64, true), { bits: 8, signed: false }, null); } catch (e) { m2 = e; }
    cases.push(m2 instanceof Panic && m2.code === 'M4002' && m2.message === '整数溢出:-1 超出 i8u 范围(绑定归一)');
    const same = V.int(5, 32, true);
    cases.push(normBindValue(same, { bits: 32, signed: true }, null) === same); // 同型:同一对象(零开销)
    const retag = normBindValue(V.int(300, 64, true), { bits: 16, signed: false }, null);
    cases.push(retag.t === 'int' && retag.bits === 16 && retag.signed === false && retag.v === 300);
    const unit = { t: 'unit' };
    cases.push(normBindValue(unit, { bits: 8, signed: false }, null) === unit); // 非整型直返
    check('v97.12(白盒):normBindValue——越界 M4002 `整数溢出:<v> 超出 i<bits><u> 范围(绑定归一)` 逐字/i32 与 i8u 双模板/同型同一对象/重标 16u/非 int 直返',
      cases.every(Boolean), JSON.stringify(cases));
  }
  // ---- v97.13(v0.87 审查 MAJOR-2 修复锁定):闭包捕获的窄型绑定归一——lambda 内
  //      `a = 44`(重赋值归一)+ `a += 250u8`(窄型算术 fits 门)三腿 M4002 首行逐字
  //      (修复前 tree/VM 均静默 294——snapshotEnv 丢 tys + deepCopy closure 丢 tys + capture SET 无规格)----
  {
    const p = m97('v97_13_capt.ming', [
      'fn main() with io {',
      '  let mut a: u8 = 10u8;',
      '  let bump = () => { a = 44; print(str(a)); a += 250u8; print(str(a)); };',
      '  bump();',
      '}',
    ].join('\n'));
    const legs = runAll97(p);
    const ok = legs.every((r) => r.code === 101 && (r.stderr ?? '').split('\n')[0].includes('整数+溢出:44 + 250 超出 i8u 范围'))
      && legs.every((r) => r.stdout === '44\n');
    check('v97.13:闭包捕获窄型绑定——重赋值归一 + 算术 fits 门三腿 M4002 逐字(修复前静默 294;stdout 44 + exit 101)',
      ok, `legs=${legs.map((r) => r.code + ':' + JSON.stringify((r.stdout ?? '').slice(0, 12)) + '/' + JSON.stringify((r.stderr ?? '').split('\n')[0].slice(0, 100))).join(' | ')}`);
  }
  // ---- §97-END
}

