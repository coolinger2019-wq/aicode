// ===================== 69. v0.65:wasm 守护收口 slice 3(plan §4.5.2;守护具名清单清零)=====================
secBegin('69');
// 文件所有权:§69 = 本区全部用例。五形态:expect(msg)/Map unwrap(map_has 导入)/Err unwrap(载荷 display)/
// Vec[str] 下标读(句柄)/下标复合赋值 v[i] += x——正例三引擎逐字 + panic 消息-span-退出码逐字 + strict 存活 + #59 嵌套栈帧。
{
  const dir69 = path.join(TMP, 'v69');
  fs.mkdirSync(dir69, { recursive: true });
  const m69 = (name, src) => { const f = path.join(dir69, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const flags69 = ['', '--no-wasm', '--tree'];
  const runAll69 = (p, extra = []) => flags69.map(f => runMing(f ? ['run', p, ...extra, f] : ['run', p, ...extra]));
  const same69 = (runs, want) => runs.every(r => r.code === 0 && r.stdout === want);
  const fmtRuns69 = (runs) => runs.map(r => `${r.code}:${JSON.stringify(r.stdout)}/${JSON.stringify((r.stderr ?? '').split('\n')[0])}`).join(' | ');
  const strict69c = (p, extra = []) => runMing(['run', p, '--strict-wasm', ...extra], { env: { MING_WASM_DEBUG: '1' } });

  // ---- §69-START(slice 3 用例:五形态正例/panic 对齐/strict 存活/#59 嵌套栈帧)----

  // v69.1 形态 1 正例:expect(编译期字面量 msg)命中路径——三引擎逐字 + strict 存活
  // (msg 经 strConsts 表索引穿越导入边界;宿主 panic_expect 与 interp.js:3246 同源)
  {
    const p = m69('k69_01_expect_hit.ming', [
      'fn g(v: Vec[i64]) -> i64 { return v.get(0).expect("need"); }',
      'fn main() with io { print(str(g([1, 2]))); }',
    ].join('\n'));
    const runs = runAll69(p);
    const s = strict69c(p);
    check('v69.1:expect(字面量 msg)命中——三引擎输出 1 + strict exit 0 + [wasm] fn g OK 无 REJECT',
      same69(runs, '1\n') && s.code === 0 && s.stdout === '1\n'
        && s.stderr.includes('[wasm] fn g OK') && !s.stderr.includes('REJECT') && !s.stderr.includes('回落'),
      `runs=${fmtRuns69(runs)} strict=${s.code}:${JSON.stringify(s.stderr.split('\n').find(l => l.includes('wasm]') || l.includes('回落')) ?? '')}`);
  }

  // v69.2 形态 2 正例:Map unwrap 命中(map_has 导入判定在先;Map expect 命中同批锁定)
  {
    const p = m69('k69_02_mapunwrap_hit.ming', [
      'fn f() -> i64 {',
      '    let m: Map[str, i64] = {"a": 1};',
      '    return m.get("a").unwrap();',
      '}',
      'fn main() with io { print(f()); }',
    ].join('\n'));
    const p2 = m69('k69_02b_mapexpect_hit.ming', [
      'fn f() -> i64 {',
      '    let m: Map[str, i64] = {"a": 1};',
      '    return m.get("a").expect("cfg");',
      '}',
      'fn main() with io { print(f()); }',
    ].join('\n'));
    const runs = runAll69(p);
    const s = strict69c(p);
    const runs2 = runAll69(p2);
    const s2 = strict69c(p2);
    check('v69.2:Map unwrap/expect 命中——三引擎输出 1 + strict exit 0 + [wasm] fn f OK 无 REJECT',
      same69(runs, '1\n') && same69(runs2, '1\n') && s.code === 0 && s2.code === 0
        && s.stderr.includes('[wasm] fn f OK') && !s.stderr.includes('REJECT')
        && s2.stderr.includes('[wasm] fn f OK') && !s2.stderr.includes('REJECT'),
      `runs=${fmtRuns69(runs)} strict=${s.code} runs2=${fmtRuns69(runs2)} strict2=${s2.code}`);
  }

  // v69.3 形态 3 正例:Ok/Err 构造 + Result unwrap Ok 分支(Ok i64 载荷直通 / Ok str 载荷
  // 经 strTable 句柄)——三引擎逐字 + strict 存活。Err 分支 panic(display 载荷)在 v69.7
  // 完整对齐,数值载荷 i64/u64/f64 display 在 v69.9。
  {
    const p = m69('k69_03_resok.ming', [
      'fn oki() -> i64 {',
      '    let r: Result[i64, str] = Ok(7);',
      '    return r.unwrap();',
      '}',
      'fn oks() -> str {',
      '    let r: Result[str, str] = Ok("hello");',
      '    return r.unwrap();',
      '}',
      'fn main() with io {',
      '    print(str(oki()));',
      '    print(oks());',
      '}',
    ].join('\n'));
    const runs = runAll69(p);
    const s = strict69c(p);
    check('v69.3:Ok 构造 + unwrap 两载荷型——三引擎输出 7/hello + strict exit 0 + [wasm] fn OK 无 REJECT',
      same69(runs, '7\nhello\n') && s.code === 0 && s.stdout === '7\nhello\n'
        && s.stderr.includes('[wasm] fn oki OK') && s.stderr.includes('[wasm] fn oks OK') && !s.stderr.includes('REJECT'),
      `runs=${fmtRuns69(runs)} strict=${s.code}:${JSON.stringify(s.stderr.split('\n').find(l => l.includes('REJECT') || l.includes('回落')) ?? '')}`);
  }

  // v69.4 形态 4 正例:Vec[str] 下标读(句柄容器经 vecstr_get,界内返回 str 句柄)
  {
    const p = m69('k69_04_vecstr_read.ming', [
      'fn f() -> str {',
      '    let s: Vec[str] = ["a", "b"];',
      '    return s[0];',
      '}',
      'fn main() with io { print(f()); }',
    ].join('\n'));
    const runs = runAll69(p);
    const s = strict69c(p);
    check('v69.4:Vec[str] 下标读——三引擎输出 a + strict exit 0 + [wasm] fn f OK 无 REJECT',
      same69(runs, 'a\n') && s.code === 0 && s.stdout === 'a\n'
        && s.stderr.includes('[wasm] fn f OK') && !s.stderr.includes('REJECT') && !s.stderr.includes('回落'),
      `runs=${fmtRuns69(runs)} strict=${s.code}:${JSON.stringify(s.stderr.split('\n').find(l => l.includes('wasm]') || l.includes('回落')) ?? '')}`);
  }

  // v69.5 形态 5 正例:下标复合赋值全操作矩阵——i64 七种(+= -= *= /= %= &= |=)+
  // 标量顺带解锁(&= |= ^= %=)+ f64 四种(+= -= *= /=;interp float 无 %,wasm 无 frem)
  {
    const p = m69('k69_05_ops.ming', [
      'fn f() -> i64 {',
      '    let mut v: Vec[i64] = [10, 10, 10, 10, 10, 10, 10];',
      '    v[0] += 5;',
      '    v[1] -= 3;',
      '    v[2] *= 2;',
      '    v[3] /= 4;',
      '    v[4] %= 3;',
      '    v[5] &= 6;',
      '    v[6] |= 9;',
      '    return v[0] + v[1] + v[2] + v[3] + v[4] + v[5] + v[6];',
      '}',
      'fn g() -> i64 {',
      '    let mut x: i64 = 12;',
      '    x &= 10;',
      '    x |= 5;',
      '    x ^= 3;',
      '    x %= 7;',
      '    return x;',
      '}',
      'fn h() -> f64 {',
      '    let mut w: Vec[f64] = [1.0, 2.0, 4.0, 10.0];',
      '    w[0] += 0.5;',
      '    w[1] -= 0.25;',
      '    w[2] *= 2.0;',
      '    w[3] /= 4.0;',
      '    return w[0] + w[1] + w[2] + w[3];',
      '}',
      'fn main() with io {',
      '    print(str(f()));',
      '    print(str(g()));',
      '    print(str(h()));',
      '}',
    ].join('\n'));
    const runs = runAll69(p);
    const s = strict69c(p);
    check('v69.5:下标复合赋值全操作矩阵——三引擎 58/0/13.75 + strict exit 0 + 三 fn OK 无 REJECT',
      same69(runs, '58\n0\n13.75\n') && s.code === 0 && s.stdout === '58\n0\n13.75\n'
        && s.stderr.includes('[wasm] fn f OK') && s.stderr.includes('[wasm] fn g OK') && s.stderr.includes('[wasm] fn h OK')
        && !s.stderr.includes('REJECT'),
      `runs=${fmtRuns69(runs)} strict=${s.code}:${JSON.stringify(s.stderr.split('\n').find(l => l.includes('REJECT') || l.includes('回落')) ?? '')}`);
  }

  // panic 完整对齐公因子:三引擎(默认/no-wasm/tree)+ strict 四路 stderr 全文逐字 + exit 101
  // (strict 路**不带 MING_WASM_DEBUG**:debug 前缀行会破坏全文逐字可比性)
  const panicAlign69 = (p) => {
    const runs = runAll69(p);
    const s = runMing(['run', p, '--strict-wasm']);
    const same4 = runs[0].stderr === runs[1].stderr && runs[0].stderr === runs[2].stderr && runs[0].stderr === s.stderr;
    return { runs, s, same4 };
  };
  const firstLine69 = (r) => (r.stderr ?? '').split('\n')[0];

  // v69.6 panic 对齐 1:Map 缺键 unwrap——map_has 先判定,缺键 → M4006 `对 None 调用 unwrap()`
  // (消息/span/调用栈/exit 与 tree/VM 逐字,strict 同)
  {
    const p = m69('k69_06_mapmiss.ming', [
      'fn f() -> i64 {',
      '    let m: Map[str, i64] = {"a": 1};',
      '    return m.get("b").unwrap();',
      '}',
      'fn main() with io { print(f()); }',
    ].join('\n'));
    const { runs, s, same4 } = panicAlign69(p);
    check('v69.6:Map 缺键 unwrap M4006——四路 stderr 全文逐字 + 首行 `对 None 调用 unwrap()` + exit 101',
      runs.every(r => r.code === 101) && s.code === 101 && same4
        && firstLine69(runs[0]).includes('error M4006') && firstLine69(runs[0]).includes('对 None 调用 unwrap()')
        && runs[0].stderr.includes('at f (') && runs[0].stderr.includes('at main ('),
      fmtRuns69(runs) + ` strict=${s.code} same4=${same4}`);
  }

  // v69.7 panic 对齐 2:Err(str) unwrap——res_unwrap_str 宿主 `对 Err(bad) 调用 unwrap()`
  // (display 载荷与 interp.js:3258 同源;四路 stderr 全文逐字)
  {
    const p = m69('k69_07_errunwrap.ming', [
      'fn f() -> i64 {',
      '    let r: Result[i64, str] = Err("bad");',
      '    return r.unwrap();',
      '}',
      'fn main() with io { print(f()); }',
    ].join('\n'));
    const { runs, s, same4 } = panicAlign69(p);
    check('v69.7:Err(str) unwrap M4006——四路 stderr 全文逐字 + 首行 `对 Err(bad) 调用 unwrap()` + exit 101',
      runs.every(r => r.code === 101) && s.code === 101 && same4
        && firstLine69(runs[0]).includes('error M4006') && firstLine69(runs[0]).includes('对 Err(bad) 调用 unwrap()'),
      fmtRuns69(runs) + ` strict=${s.code} same4=${same4}`);
  }

  // v69.8 panic 对齐 3:expect(字面量 msg)失败——Vec 越界与 Map 缺键两路,消息
  // `expect 失败: <msg>`(span = expect 调用点;四路 stderr 全文逐字)
  {
    const p = m69('k69_08_vecexpect.ming', [
      'fn f() -> i64 {',
      '    let v: Vec[i64] = [1, 2, 3];',
      '    return v.get(10).expect("need");',
      '}',
      'fn main() with io { print(f()); }',
    ].join('\n'));
    const p2 = m69('k69_08b_mapexpect.ming', [
      'fn f() -> i64 {',
      '    let m: Map[str, i64] = {"a": 1};',
      '    return m.get("b").expect("cfg key");',
      '}',
      'fn main() with io { print(f()); }',
    ].join('\n'));
    const a = panicAlign69(p);
    const b = panicAlign69(p2);
    check('v69.8:expect 失败 M4006(Vec 越界 + Map 缺键)——四路 stderr 全文逐字 + `expect 失败: need`/`expect 失败: cfg key` + exit 101',
      a.runs.every(r => r.code === 101) && a.s.code === 101 && a.same4
        && firstLine69(a.runs[0]).includes('expect 失败: need')
        && b.runs.every(r => r.code === 101) && b.s.code === 101 && b.same4
        && firstLine69(b.runs[0]).includes('expect 失败: cfg key'),
      `a=${fmtRuns69(a.runs)} strictA=${a.s.code} same4a=${a.same4} b=${fmtRuns69(b.runs)} strictB=${b.s.code} same4b=${b.same4}`);
  }

  // v69.9 Err 数值载荷 display:i64 直出 / u64 位型保真(isU64 → BigInt.asUintN,经
  // eligible 形参穿越调用边界)/ f64 display(2.0 保一位小数)——三引擎首行逐字 + exit 101
  {
    const pi = m69('k69_09a_erri64.ming', [
      'fn f() -> i64 {',
      '    let r: Result[i64, i64] = Err(7);',
      '    return r.unwrap();',
      '}',
      'fn main() with io { print(f()); }',
    ].join('\n'));
    const pu = m69('k69_09b_erru64.ming', [
      'fn eu(bad: u64) -> u64 {',
      '    let r: Result[u64, u64] = Err(bad);',
      '    return r.unwrap();',
      '}',
      'fn main() with io { print(eu(18446744073709551615)); }',
    ].join('\n'));
    const pf = m69('k69_09c_errf64.ming', [
      'fn f() -> f64 {',
      '    let r: Result[f64, f64] = Err(2.0);',
      '    return r.unwrap();',
      '}',
      'fn main() with io { print(f()); }',
    ].join('\n'));
    const a = panicAlign69(pi);
    const b = panicAlign69(pu);
    const c = panicAlign69(pf);
    const dbgU = strict69c(pu);
    check('v69.9:Err 数值载荷 display 三型(i64=7 / u64 位型保真 18446744073709551615 / f64=2.0)——三引擎首行逐字 + exit 101 + u64 fn wasm OK',
      a.runs.every(r => r.code === 101) && firstLine69(a.runs[0]).includes('对 Err(7) 调用 unwrap()')
        && firstLine69(a.runs[0]) === firstLine69(a.runs[1]) && firstLine69(a.runs[0]) === firstLine69(a.runs[2])
        && b.runs.every(r => r.code === 101) && firstLine69(b.runs[0]).includes('对 Err(18446744073709551615) 调用 unwrap()')
        && firstLine69(b.runs[0]) === firstLine69(b.runs[1]) && firstLine69(b.runs[0]) === firstLine69(b.runs[2])
        && dbgU.code === 101 && dbgU.stderr.includes('[wasm] fn eu OK')
        && c.runs.every(r => r.code === 101) && firstLine69(c.runs[0]).includes('对 Err(2.0) 调用 unwrap()')
        && firstLine69(c.runs[0]) === firstLine69(c.runs[1]) && firstLine69(c.runs[0]) === firstLine69(c.runs[2]),
      `i=${fmtRuns69(a.runs)} u=${fmtRuns69(b.runs)} dbgU=${dbgU.code} f=${fmtRuns69(c.runs)}`);
  }

  // v69.10 下标复合赋值边界:(a) 越界 v[10] += 5——读 flavor 界检查先触发(interp evalExpr
  // target 口径),消息带 `(用 .get(i) 返回 Option)` 后缀、span = target.span;四路 stderr 逐字。
  // (b) 双重求值副作用锁定:interp assignTo 的 rhs 先、读/写两段 base/index 各求值一次
  // (共两次)——io 计数程序三引擎逐字 `i\ni\n25`(main 带 io 恒走 VM,本用例锁定的是
  // interp/assignTo 语义本身;eligible wasm 路径的双重求值由 v69.10c 的 --max-steps
  // 步数差独立观测——下标读写不计费、eligible fn 不可用 io,步数是唯一可观测面)。
  {
    const p = m69('k69_10a_compound_oob.ming', [
      'fn f() -> i64 {',
      '    let mut v: Vec[i64] = [1, 2, 3];',
      '    v[10] += 5;',
      '    return v[0];',
      '}',
      'fn main() with io { print(f()); }',
    ].join('\n'));
    const p2 = m69('k69_10b_doubleeval.ming', [
      'fn idx() -> i64 with io {',
      '    print("i");',
      '    return 1;',
      '}',
      'fn main() with io {',
      '    let mut v: Vec[i64] = [10, 20, 30];',
      '    v[idx()] += 5;',
      '    print(str(v[1]));',
      '}',
    ].join('\n'));
    const a = panicAlign69(p);
    const runs2 = runAll69(p2);
    check('v69.10:下标复合赋值越界 M4003 读 flavor(span=target)+ 双重求值副作用锁定(索引函数被调两次,三引擎逐字 i/i/25)',
      a.runs.every(r => r.code === 101) && a.s.code === 101 && a.same4
        && firstLine69(a.runs[0]).includes('索引越界:长度 3,访问 10(用 .get(i) 返回 Option)')
        && same69(runs2, 'i\ni\n25\n'),
      `a=${fmtRuns69(a.runs)} strictA=${a.s.code} same4=${a.same4} b=${fmtRuns69(runs2)}`);
  }

  // v69.10c(m2 v0.65 审查)双重求值的 eligible wasm 路径可观测对照(--max-steps 步数差):
  // eligible fn 内 `v[idx()] += 5` 按契约 idx 求值两次,每次函数入口 tick 50 步(wasm.js
  // 入口注入 ming_tick)——提升为 `let i = idx()`(一次)后最小通过步数恰差一个 tick
  // (实测 wasm 腿 159 vs 109)。阈值 130 下:两次 → M4001、一次 → exit 0 输出 25。
  // tree/VM 的逐步计步间隔仅 1 步(脆弱)且恰好两次已由 v69.10b 的 io 程序锁定,
  // 故此处只断 wasm 腿(间隔 50 步,阈值容差 ±20 步的主函数步数漂移)。
  {
    const pA = m69('k69_10c_stepcall.ming', [
      'fn idx() -> i64 { return 1; }',
      'fn f() -> i64 {',
      '    let mut v: Vec[i64] = [10, 20, 30];',
      '    v[idx()] += 5;',
      '    return v[1];',
      '}',
      'fn main() with io { print(str(f())); }',
    ].join('\n'));
    const pB = m69('k69_10c_stephoist.ming', [
      'fn idx() -> i64 { return 1; }',
      'fn f() -> i64 {',
      '    let mut v: Vec[i64] = [10, 20, 30];',
      '    let i = idx();',
      '    v[i] += 5;',
      '    return v[1];',
      '}',
      'fn main() with io { print(str(f())); }',
    ].join('\n'));
    const runsA = runAll69(pA);
    const runsB = runAll69(pB);
    const limA = runMing(['run', pA, '--max-steps', '130']);
    const limB = runMing(['run', pB, '--max-steps', '130']);
    check('v69.10c:双重求值 wasm 步数对照——v[idx()] += 5(--max-steps 130 → M4001)vs 提升一次求值(→ exit 0);无限制三引擎逐字 25',
      same69(runsA, '25\n') && same69(runsB, '25\n')
        && limA.code === 101 && firstLine69(limA).includes('M4001') && firstLine69(limA).includes('执行步数超过上限 130')
        && limB.code === 0 && limB.stdout === '25\n',
      `A=${fmtRuns69(runsA)} B=${fmtRuns69(runsB)} limA=${limA.code}:${JSON.stringify(firstLine69(limA))} limB=${limB.code}:${JSON.stringify(limB.stdout)}`);
  }

  // v69.11 Vec[str] 下标读边界:(a) 越界 → M4003 读 flavor(宿主 vecstr_get,消息带
  // `(用 .get(i) 返回 Option)` 后缀 + span)四路逐字;(b) 元素写 → 具名守护
  // `Vec[str] 元素写(句柄容器,登记不做)`(strict exit 2;非 strict 三引擎正常执行)
  {
    const p = m69('k69_11a_vecstr_oob.ming', [
      'fn f() -> str {',
      '    let s: Vec[str] = ["a", "b"];',
      '    return s[5];',
      '}',
      'fn main() with io { print(f()); }',
    ].join('\n'));
    const p2 = m69('k69_11b_vecstr_write.ming', [
      'fn f() -> i64 {',
      '    let mut s: Vec[str] = ["a", "b"];',
      '    s[0] = "z";',
      '    return 1;',
      '}',
      'fn main() with io { print(str(f())); }',
    ].join('\n'));
    const a = panicAlign69(p);
    const runs2 = runAll69(p2);
    const s2 = strict69c(p2);
    check('v69.11:Vec[str] 越界读 M4003 后缀逐字(四路)+ 元素写具名守护 strict exit 2 + 非 strict 三引擎 1',
      a.runs.every(r => r.code === 101) && a.s.code === 101 && a.same4
        && firstLine69(a.runs[0]).includes('索引越界:长度 2,访问 5(用 .get(i) 返回 Option)')
        && same69(runs2, '1\n') && s2.code === 2 && s2.stdout === ''
        && (s2.stderr ?? '').includes('wasm 编译回落(f)') && (s2.stderr ?? '').includes('Vec[str] 元素写(句柄容器,登记不做)'),
      `a=${fmtRuns69(a.runs)} strictA=${a.s.code} same4=${a.same4} b=${fmtRuns69(runs2)} strictB=${s2.code}:${JSON.stringify((s2.stderr ?? '').split('\n')[0])}`);
  }

  // v69.12 #59 嵌套栈帧:(a) main→f→g(g 内越界)三引擎完整 stderr 全文逐字(含 `at g`
  // 帧——v0.63 已知残留就此收口);(b) fib(25) 递归(直调 frame_push/pop 配对)输出逐字。
  // 直调开销 +18% 为信息性(帧进出两次导入调用),不做脆弱的时间断言。
  {
    const p = m69('k69_12a_nested.ming', [
      'fn g() -> i64 {',
      '    let v: Vec[i64] = [1, 2, 3];',
      '    return v[10];',
      '}',
      'fn f() -> i64 {',
      '    return g();',
      '}',
      'fn main() with io { print(f()); }',
    ].join('\n'));
    const p2 = m69('k69_12b_fib.ming', [
      'fn fib(n: i64) -> i64 { if n < 2 { return n; } return fib(n - 1) + fib(n - 2); }',
      'fn main() with io { print(str(fib(25))); }',
    ].join('\n'));
    const a = panicAlign69(p);
    const runs2 = runAll69(p2);
    const s2 = strict69c(p2);
    check('v69.12:#59 嵌套 panic 三帧 stderr 三引擎逐字(at g/at f/at main)+ fib(25)=75025 递归正常 + strict fn OK',
      a.runs.every(r => r.code === 101) && a.s.code === 101 && a.same4
        && a.runs[0].stderr.includes('at g (') && a.runs[0].stderr.includes('at f (') && a.runs[0].stderr.includes('at main (')
        && same69(runs2, '75025\n') && s2.code === 0 && s2.stdout === '75025\n' && s2.stderr.includes('[wasm] fn fib OK'),
      `a=${fmtRuns69(a.runs)} strictA=${a.s.code} same4=${a.same4} b=${fmtRuns69(runs2)} strictB=${s2.code}`);
  }

  // v69.13 组合函数:五形态共存单函数(strict exit 0 + [wasm] fn combo OK;非 strict 三引擎逐字)
  {
    const p = m69('k69_13_combo.ming', [
      'fn combo(v: Vec[i64], s: Vec[str], m: Map[str, i64]) -> i64 {',
      '    let mut w: Vec[i64] = [1, 2, 3];',
      '    w[0] += v.get(1).expect("need");',
      '    let r: Result[i64, str] = Ok(2);',
      '    let e: i64 = r.unwrap();',
      '    let mv: i64 = m.get("a").unwrap();',
      '    let t = s[0];',
      '    let mut total = w[0] + e + mv;',
      '    if t == "ab" { total += 1; }',
      '    return total;',
      '}',
      'fn main() with io { print(str(combo([10, 20, 30], ["ab", "cd"], {"a": 5}))); }',
    ].join('\n'));
    const runs = runAll69(p);
    const s = strict69c(p);
    check('v69.13:五形态组合单函数——三引擎输出 29 + strict exit 0 + [wasm] fn combo OK 无 REJECT',
      same69(runs, '29\n') && s.code === 0 && s.stdout === '29\n'
        && s.stderr.includes('[wasm] fn combo OK') && !s.stderr.includes('REJECT') && !s.stderr.includes('回落'),
      `runs=${fmtRuns69(runs)} strict=${s.code}:${JSON.stringify(s.stderr.split('\n').find(l => l.includes('REJECT') || l.includes('回落')) ?? '')}`);
  }

  // v69.14 守护具名余项(仍具名,strict exit 2):变量 msg expect / Result 非标量载荷
  // (容器与 bool)/ Map 下标复合赋值(通用"赋值目标"文本);非 strict 三引擎语义不变
  // (变量 msg 正常取值 / Err([1,2]) panic / Map 复合赋值求值)
  {
    const p1 = m69('k69_14a_msgvar.ming', [
      'fn f() -> i64 {',
      '    let v: Vec[i64] = [1, 2, 3];',
      '    let msg = "need";',
      '    return v.get(0).expect(msg);',
      '}',
      'fn main() with io { print(str(f())); }',
    ].join('\n'));
    const p2 = m69('k69_14b_resnonscalar.ming', [
      'fn f() -> i64 {',
      '    let r: Result[i64, Vec[i64]] = Err([1, 2]);',
      '    return r.unwrap();',
      '}',
      'fn main() with io { print(f()); }',
    ].join('\n'));
    const p3 = m69('k69_14c_mapcompound.ming', [
      'fn f() -> i64 {',
      '    let mut m: Map[str, i64] = {"a": 1};',
      '    m["a"] += 1;',
      '    return m["a"];',
      '}',
      'fn main() with io { print(str(f())); }',
    ].join('\n'));
    const s1 = strict69c(p1);
    const runs1 = runAll69(p1);
    const s2 = strict69c(p2);
    const runs2 = runAll69(p2);
    const s3 = strict69c(p3);
    const runs3 = runAll69(p3);
    check('v69.14:守护具名余项——变量 msg expect / Result 非标量载荷 / Map 下标复合赋值 均 strict exit 2 具名;非 strict 语义不变',
      s1.code === 2 && (s1.stderr ?? '').includes('expect msg 非编译期字面量(待解锁)') && same69(runs1, '1\n')
        && s2.code === 2 && (s2.stderr ?? '').includes('Result 载荷非标量(容器/结构体/bool 待解锁)')
        && runs2.every(r => r.code === 101) && firstLine69(runs2[0]).includes('对 Err([1, 2]) 调用 unwrap()')
          && firstLine69(runs2[0]) === firstLine69(runs2[1]) && firstLine69(runs2[0]) === firstLine69(runs2[2])
        && s3.code === 2 && (s3.stderr ?? '').includes('wasm 编译回落(f)') && (s3.stderr ?? '').includes('赋值目标')
        && same69(runs3, '2\n'),
      `s1=${s1.code}:${JSON.stringify((s1.stderr ?? '').split('\n')[0])} runs1=${fmtRuns69(runs1)} s2=${s2.code}:${JSON.stringify((s2.stderr ?? '').split('\n')[0])} s3=${s3.code}:${JSON.stringify((s3.stderr ?? '').split('\n')[0])} runs3=${fmtRuns69(runs3)}`);
  }

  // v69.15 unwrap_or/is_some/is_none 口径锁定:函数 shape-eligible + emit 期具名回落
  // (strict exit 2,v0.65 修正既往"不 eligible"表述——REJECT 文本可见);bool 返回形态
  // 函数才是不 eligible(strict exit 0);非 strict 三引擎语义逐字
  {
    const p1 = m69('k69_15a_unwrapor.ming', [
      'fn f() -> i64 {',
      '    let v: Vec[i64] = [1, 2, 3];',
      '    return v.get(10).unwrap_or(7);',
      '}',
      'fn main() with io { print(f()); }',
    ].join('\n'));
    const p2 = m69('k69_15b_issome.ming', [
      'fn f() -> i64 {',
      '    let v: Vec[i64] = [1, 2, 3];',
      '    let b = v.get(0).is_some();',
      '    return if b { 10 } else { 20 };',
      '}',
      'fn main() with io { print(f()); }',
    ].join('\n'));
    const p3 = m69('k69_15c_isnone.ming', [
      'fn f() -> i64 {',
      '    let v: Vec[i64] = [1, 2, 3];',
      '    let b = v.get(0).is_none();',
      '    return if b { 10 } else { 20 };',
      '}',
      'fn main() with io { print(f()); }',
    ].join('\n'));
    const s1 = strict69c(p1);
    const runs1 = runAll69(p1);
    const s2 = strict69c(p2);
    const runs2 = runAll69(p2);
    const s3 = strict69c(p3);
    const runs3 = runAll69(p3);
    check('v69.15:unwrap_or/is_some/is_none——shape-eligible + emit 具名回落(strict exit 2 + REJECT 文本);非 strict 三引擎 7/10/20',
      s1.code === 2 && (s1.stderr ?? '').includes('REJECT: Option 消费链 unwrap_or') && same69(runs1, '7\n')
        && s2.code === 2 && (s2.stderr ?? '').includes('REJECT: Option 消费链 is_some') && same69(runs2, '10\n')
        && s3.code === 2 && (s3.stderr ?? '').includes('REJECT: Option 消费链 is_none') && same69(runs3, '20\n'),
      `s1=${s1.code}:${JSON.stringify((s1.stderr ?? '').split('\n').find(l => l.includes('REJECT')) ?? '')} s2=${s2.code} s3=${s3.code} runs=${fmtRuns69(runs1)}|${fmtRuns69(runs2)}|${fmtRuns69(runs3)}`);
  }

  // v69.16 计费回归(interp.js:2009 M4011 口径,单位 = Vec/Map 元素 + str 字符):
  // (a) Res 句柄构造不计费(Ok/Err → objTable,tree/VM/wasm 三侧同口径)——1000 次构造
  // --max-alloc 0 三引擎 exit 0;(b) Vec[str] 读不计费(vecstr_get → strTable 句柄)——
  // 100 次读 --max-alloc 2(初始 VecLit 恰好 3 单位中的 2)三引擎 exit 0;
  // (c) 对照:循环内 VecLit 构造照常计费 → M4011(证明配额通道本身活着)
  {
    const pRes = m69('k69_16a_resloop.ming', [
      'fn resloop(n: i64) -> i64 {',
      '    let mut acc = 0;',
      '    let mut i = 0;',
      '    while i < n {',
      '        let r: Result[i64, str] = Ok(i);',
      '        acc += r.unwrap();',
      '        i += 1;',
      '    }',
      '    return acc;',
      '}',
      'fn main() with io { print(str(resloop(1000))); }',
    ].join('\n'));
    const pSread = m69('k69_16b_sread.ming', [
      'fn sread(n: i64) -> i64 {',
      '    let s: Vec[str] = ["a", "b"];',
      '    let mut acc = 0;',
      '    let mut i = 0;',
      '    while i < n {',
      '        if s[0] == "a" { acc += 1; }',
      '        i += 1;',
      '    }',
      '    return acc;',
      '}',
      'fn main() with io { print(str(sread(100))); }',
    ].join('\n'));
    const pCharge = m69('k69_16c_charge.ming', [
      'fn chargey(n: i64) -> i64 {',
      '    let mut acc = 0;',
      '    let mut i = 0;',
      '    while i < n {',
      '        let pad = [1, 2];',
      '        acc += pad.len();',
      '        i += 1;',
      '    }',
      '    return acc;',
      '}',
      'fn main() with io { print(str(chargey(100))); }',
    ].join('\n'));
    const runsRes = runAll69(pRes, ['--max-alloc', '0']);
    const runsSread = runAll69(pSread, ['--max-alloc', '2']);
    const rCharge = runMing(['run', pCharge, '--max-alloc', '0']);
    check('v69.16:计费回归——Res 句柄构造与 Vec[str] 读不计费(max-alloc 0/2 三引擎逐字)+ 循环 VecLit 构造照常 M4011',
      same69(runsRes, '499500\n') && same69(runsSread, '100\n')
        && rCharge.code === 101 && (rCharge.stderr ?? '').includes('M4011') && (rCharge.stderr ?? '').includes('内存配额超限'),
      `res=${fmtRuns69(runsRes)} sread=${fmtRuns69(runsSread)} charge=${rCharge.code}:${JSON.stringify(firstLine69(rCharge))}`);
  }

  // v69.17(v0.65 审查 M1)无标注 Result let:resCtorSlotTy 方法体引用了签名上不存在的
  // ctx → `let r = Ok(7)`(无标注)在 emit 期 ReferenceError("ctx is not defined",
  // 非具名回落,违背"守护具名清零后余项全部 strict 具名")。修复(签名 + 调用点传 ctx)后:
  // (a) 无标注 Ok(7) + unwrap 真实经 wasm(strict exit 0 + [wasm] fn f OK;三引擎输出 7);
  // (b) 标注 ok 侧非标量(Result[Vec[i64], str])落具名"Result 载荷非标量"守护
  //     (resolveResAnnTy 对非标量 ok 型返回 null——标注存在而槽型解析不出 = 载荷守护,
  //     与 compileResCtor 同口径;strict exit 2;非 strict 三引擎语义不变)。
  {
    const p1 = m69('k69_17a_resunann.ming', [
      'fn f() -> i64 {',
      '    let r = Ok(7);',
      '    return r.unwrap();',
      '}',
      'fn main() with io { print(str(f())); }',
    ].join('\n'));
    const p2 = m69('k69_17b_resannvec.ming', [
      'fn g() -> i64 {',
      '    let _r: Result[Vec[i64], str] = Ok([1, 2]);',
      '    return 0;',
      '}',
      'fn main() with io { print(str(g())); }',
    ].join('\n'));
    const s1 = strict69c(p1);
    const runs1 = runAll69(p1);
    const s2 = strict69c(p2);
    const runs2 = runAll69(p2);
    check('v69.17:无标注 Result let 经 wasm(三引擎 7 + strict exit 0 + [wasm] fn f OK)+ 标注非标量载荷具名回落(strict exit 2;非 strict 三引擎 0)',
      same69(runs1, '7\n') && s1.code === 0 && (s1.stderr ?? '').includes('[wasm] fn f OK') && !(s1.stderr ?? '').includes('REJECT') && !(s1.stderr ?? '').includes('ctx is not defined')
        && same69(runs2, '0\n') && s2.code === 2 && (s2.stderr ?? '').includes('Result 载荷非标量(容器/结构体/bool 待解锁)') && !(s2.stderr ?? '').includes('ctx is not defined'),
      `s1=${s1.code}:${JSON.stringify((s1.stderr ?? '').split('\n').find(l => l.includes('wasm]')) ?? '')} runs1=${fmtRuns69(runs1)} s2=${s2.code} runs2=${fmtRuns69(runs2)}`);
  }

  // v69.18(v0.65 审查 M2)Result.expect 求值序:interp 方法调用先接收者后实参——此前
  // wasm 先编 msg 再编接收者,`Err(<溢出>).expect(mk())` 双溢出对照中 tree panic span 在
  // Err 载荷(第 6 行)、wasm 在 mk 内(第 2 行)。修复(接收者句柄先编入专属 tempSlot →
  // msg 求值后 drop → 再取回句柄)后四路 span 逐字:(a) 接收者先溢出 → span 第 6 行;
  // (b) 反向对照:接收者 Ok(7) 无害、msg 的 mk() 溢出 → 四路 span 在 mk 内(第 2 行)。
  // M4002 消息文本 wasm 层为通用口径(capabilities WASM 行"遗留登记"预存分歧),
  // 故比对 span 前缀(file:line:col: error M4002[integer-overflow]:)而非全文。
  {
    const spanOf = (r) => {
      const l = (r.stderr ?? '').split('\n')[0];
      const i = l.indexOf(': error M4002');
      return i >= 0 ? l.slice(0, i) : '(no-span:' + l.slice(0, 80) + ')';
    };
    const pR = m69('k69_18a_recvovf.ming', [
      'fn mk() -> str {',
      '    let _x = 9223372036854775807 + 1;',
      '    return "s";',
      '}',
      'fn f() -> i64 {',
      '    return Err(9223372036854775807 + 1).expect(mk());',
      '}',
      'fn main() with io { print(str(f())); }',
    ].join('\n'));
    const pM = m69('k69_18b_msgovf.ming', [
      'fn mk() -> str {',
      '    let _x = 9223372036854775807 + 1;',
      '    return "s";',
      '}',
      'fn f() -> i64 {',
      '    return Ok(7).expect(mk());',
      '}',
      'fn main() with io { print(str(f())); }',
    ].join('\n'));
    const runsR = runAll69(pR);
    const sR = runMing(['run', pR, '--strict-wasm']);
    const runsM = runAll69(pM);
    const sM = runMing(['run', pM, '--strict-wasm']);
    check('v69.18:expect 求值序 recv→args——Err 载荷溢出时四路 span 同在 Err 载荷(第 6 行,mk 未执行);Ok 接收者时四路 span 同在 mk(第 2 行);exit 101',
      runsR.every(r => r.code === 101) && sR.code === 101
        && spanOf(runsR[0]) === spanOf(runsR[1]) && spanOf(runsR[0]) === spanOf(runsR[2]) && spanOf(runsR[0]) === spanOf(sR)
        && spanOf(runsR[0]).endsWith('k69_18a_recvovf.ming:6:36')
        && runsM.every(r => r.code === 101) && sM.code === 101
        && spanOf(runsM[0]) === spanOf(runsM[1]) && spanOf(runsM[0]) === spanOf(runsM[2]) && spanOf(runsM[0]) === spanOf(sM)
        && spanOf(runsM[0]).endsWith('k69_18b_msgovf.ming:2:34'),
      `R=${fmtRuns69(runsR)} sR=${sR.code}:${JSON.stringify(spanOf(sR))} M=${fmtRuns69(runsM)} sM=${sM.code}:${JSON.stringify(spanOf(sM))}`);
  }

  // §69-END
}

