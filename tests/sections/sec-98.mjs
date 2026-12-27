// ===================== 98. v0.88:窄型注解遗留边界四项归一(plan §4.13.7 规格树)=====================
secBegin('98');
// 文件所有权:§98 = 本区全部用例(Agent A)。实现面:src/interp.js(declaredSpecOfTyAst/
// PatAst/Ty/StructDef 规格树 + normBindValue 递归 + deepCopy 值标签 __elemTy/__spec/
// narrowParamTypes 保留 + bindPattern 逐槽登记 + assignTo Field/Index + vecMethodImpl
// push/insert/extend/slice + evalStructLit ctor 归一 + callUser/callLocalFn/callClosure
// 规格树化)/ src/compiler.js(Let 规格树池化 __tag 'spec' + BIND specarr + StructLit
// normSpec + compileLambda narrowParamTypes + declHasNarrowLet 扩展)/ src/vm.js(resolveConst
// 解包 + BIND/SETFIELD/SETINDEX/MAKESTRUCT 对称 + narrowSpecsOfFn 树化)/ src/checker.js
// (checkLambda 形参类型回写 e.narrowParamTypes)/ src/wasm.js + src/compiler.js(资格门禁
// 两副本:Vec[窄]/元组标注 let 具名排除)/ src/artifact.js(structspec normSpec wire +
// validateArtifact ST/SET 池下标界检查)。
// 语义:四条 v0.87 登记遗留边界(struct 字段/Vec 元素/无标注 lambda 形参/元组模式)的值
// 归一——静默回绕 → M4002,向"溢出必 panic"契约收敛(v0.85/v0.87 同族先例)。零校准审计:
// 唯一校准 = v96.14 corpus 摘除 Vec[u8] 标注位(语义同型,意图=view 具名回落,注释在案);
// 其余全绿零校准。
{
  const dir98 = path.join(TMP, 'v98');
  fs.mkdirSync(dir98, { recursive: true });
  const m98 = (name, src) => { const f = path.join(dir98, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const flags98 = ['', '--no-wasm', '--tree'];
  const runAll98 = (p) => flags98.map((fl) => runMing(fl ? ['run', p, fl] : ['run', p]));
  const firstLine98 = (r) => (r.stderr ?? '').split('\n')[0] ?? '';
  const fmtRuns98 = (runs) => runs.map((r) => `${r.code}:${JSON.stringify((r.stdout ?? '').slice(0, 40))}/${JSON.stringify(firstLine98(r).slice(0, 90))}`).join(' | ');
  const panics98 = (runs, msg) => runs.every((r) => r.code === 101 && firstLine98(r).includes(msg));

  // ---- v98.1:①struct 字段 ctor 归一——`S{a: 250}` 字段值 i64 标签在构造处重标,
  //      `s.a + 10u8` 三腿 M4002(修复前静默 260) ----
  {
    const p = m98('v98_1_ctor.ming', [
      'struct S { a: u8 }',
      'fn main() with io {',
      '    let s = S { a: 250 };',
      '    let x = s.a + 10u8;',
      '    print(str(x));',
      '}',
    ].join('\n'));
    const runs = runAll98(p);
    check('v98.1:①struct ctor 归一——字段值构造处重标,读后窄型算术三腿 M4002(整数+溢出:250 + 10 超出 i8u 范围;修复前静默 260)',
      panics98(runs, '整数+溢出:250 + 10 超出 i8u 范围'), fmtRuns98(runs));
  }

  // ---- v98.2:①struct 界内零回归——ctor 字段读/display/界内算术/嵌套字段 三腿逐字 ----
  {
    const p = m98('v98_2_inrange.ming', [
      'struct Inner { x: u8 }',
      'struct S { a: u8, b: i64, i: Inner }',
      'fn main() with io {',
      '    let s = S { a: 250, b: 300, i: Inner { x: 200 } };',
      '    print(str(s.a));',
      '    print(str(s.b));',
      '    print(str(s.i.x));',
      '    print(str(s.a + 5u8));',
      '    print(str(debug(s)));',
      '}',
    ].join('\n'));
    const runs = runAll98(p);
    check('v98.2:①struct 界内零回归——字段读/display/界内算术/嵌套 struct 三腿逐字 250/300/200/255/S{a: 250, b: 300, i: Inner{x: 200}}',
      runs.every((r) => r.code === 0 && r.stdout === '250\n300\n200\n255\nS{a: 250, b: 300, i: Inner{x: 200}}\n'),
      fmtRuns98(runs));
  }

  // ---- v98.3:①字段写归一——界内 `s.a = 250` 重标(读后算术 M4002)+ 复合写
  //      `s.a += 250u8` 走 assignTo Field 算术路径 M4002(修复前:读位 i64 标签静默) ----
  {
    const p1 = m98('v98_3a_fieldwrite.ming', [
      'struct S { a: u8 }',
      'fn main() with io {',
      '    let mut s = S { a: 5 };',
      '    s.a = 250;',
      '    let x = s.a + 10u8;',
      '    print(str(x));',
      '}',
    ].join('\n'));
    const p2 = m98('v98_3b_fieldcompound.ming', [
      'struct S { a: u8 }',
      'fn main() with io {',
      '    let mut s = S { a: 10 };',
      '    s.a += 250u8;',
      '    print(str(s.a));',
      '}',
    ].join('\n'));
    const r1 = runAll98(p1);
    const r2 = runAll98(p2);
    check('v98.3:①字段写归一——界内写重标后算术 M4002 + 复合写算术路径 M4002(250 + 10 / 10 + 250 超出 i8u 范围;修复前静默 260)',
      panics98(r1, '整数+溢出:250 + 10 超出 i8u 范围') && panics98(r2, '整数+溢出:10 + 250 超出 i8u 范围'),
      `a=${fmtRuns98(r1)} | b=${fmtRuns98(r2)}`);
  }

  // ---- v98.4:①传参规格树(struct 形参)——h(s: S) 内 `s.a + 10u8` M4002;ctor 归一
  //      在调用点字面量处收口,形参归一为防御性重复(两引擎同口径) ----
  {
    const p = m98('v98_4_param.ming', [
      'struct S { a: u8 }',
      'fn h(s: S) -> i64 with io {',
      '    return (s.a + 10u8) as i64;',
      '}',
      'fn main() with io {',
      '    print(str(h(S { a: 250 })));',
      '}',
    ].join('\n'));
    const runs = runAll98(p);
    check('v98.4:①struct 形参规格树链——h 内窄型算术三腿 M4002(250 + 10 超出 i8u 范围;修复前静默 260)',
      panics98(runs, '整数+溢出:250 + 10 超出 i8u 范围'), fmtRuns98(runs));
  }

  // ---- v98.5:②Vec 元素——`let v: Vec[i32] = [1, 2147483647]` 元素逐个归一,
  //      `v[1] + 1i32` 三腿 M4002(修复前静默 2147483648);界内读零回归 ----
  {
    const p1 = m98('v98_5a_veclet.ming', [
      'fn main() with io {',
      '    let v: Vec[i32] = [1, 2147483647];',
      '    let x = v[1] + 1i32;',
      '    print(str(x));',
      '}',
    ].join('\n'));
    const p2 = m98('v98_5b_vecinrange.ming', [
      'fn main() with io {',
      '    let v: Vec[i32] = [1, 2147483647];',
      '    print(str(v[0]));',
      '    print(str(v[1]));',
      '    print(str(v[0] + 1i32));',
      '    print(str(debug(v)));',
      '}',
    ].join('\n'));
    const r1 = runAll98(p1);
    const r2 = runAll98(p2);
    check('v98.5:②Vec 标注初始化归一——元素逐个重标,读后算术三腿 M4002(2147483647 + 1 超出 i32 范围;修复前静默)+ 界内读/display 零回归',
      panics98(r1, '整数+溢出:2147483647 + 1 超出 i32 范围') && r2.every((r) => r.code === 0 && r.stdout === '1\n2147483647\n2\n[1, 2147483647]\n'),
      `a=${fmtRuns98(r1)} | b=${fmtRuns98(r2)}`);
  }

  // ---- v98.6:②push 归一——__elemTy 打标后 push 实参按元素规格重标
  //      (修复前 v[2] 静默 2147483648) ----
  {
    const p = m98('v98_6_push.ming', [
      'fn main() with io {',
      '    let mut v: Vec[i32] = [1, 2];',
      '    v.push(2147483647);',
      '    let x = v[2] + 1i32;',
      '    print(str(x));',
      '}',
    ].join('\n'));
    const runs = runAll98(p);
    check('v98.6:②push 归一——__elemTy 携带元素规格,push 后读算术三腿 M4002(2147483647 + 1 超出 i32 范围;修复前静默)',
      panics98(runs, '整数+溢出:2147483647 + 1 超出 i32 范围'), fmtRuns98(runs));
  }

  // ---- v98.7:②元素写归一——`v[i] = max` 重标 + 复合写 `v[0] += 1i32` 算术路径
  //      (tree assignTo Index / VM setIndexValue 对称) ----
  {
    const p1 = m98('v98_7a_idxwrite.ming', [
      'fn main() with io {',
      '    let mut v: Vec[i32] = [1, 2];',
      '    v[1] = 2147483647;',
      '    let x = v[1] + 1i32;',
      '    print(str(x));',
      '}',
    ].join('\n'));
    const p2 = m98('v98_7b_idxcompound.ming', [
      'fn main() with io {',
      '    let mut v: Vec[i32] = [2147483647, 2];',
      '    v[0] += 1i32;',
      '    print(str(v[0]));',
      '}',
    ].join('\n'));
    const r1 = runAll98(p1);
    const r2 = runAll98(p2);
    check('v98.7:②元素写归一——下标写重标后算术 M4002 + 复合下标写算术 M4002(2147483647 + 1 超出 i32 范围;修复前静默)',
      panics98(r1, '整数+溢出:2147483647 + 1 超出 i32 范围') && panics98(r2, '整数+溢出:2147483647 + 1 超出 i32 范围'),
      `a=${fmtRuns98(r1)} | b=${fmtRuns98(r2)}`);
  }

  // ---- v98.8:②重赋值归一——`v = [max]`(narrowSlots {el} 规格)元素重标
  //      (修复前重赋值容器字面量元素静默) ----
  {
    const p = m98('v98_8_reassign.ming', [
      'fn main() with io {',
      '    let mut v: Vec[i32] = [1, 2];',
      '    v = [2147483647, 3];',
      '    let x = v[0] + 1i32;',
      '    print(str(x));',
      '}',
    ].join('\n'));
    const runs = runAll98(p);
    check('v98.8:②Vec 重赋值归一——narrowSlots 规格树({el})重赋值元素重标,读算术三腿 M4002(修复前静默)',
      panics98(runs, '整数+溢出:2147483647 + 1 超出 i32 范围'), fmtRuns98(runs));
  }

  // ---- v98.9:②传参/返回规格树链——容器字面量直接作实参(h([max, 1]))在形参边界
  //      归一;返回 Vec[i32] 经 RET 边界归一;跨链读算术 M4002 ----
  {
    const p = m98('v98_9_cross.ming', [
      'fn idv(v: Vec[i32]) -> Vec[i32] {',
      '    return v;',
      '}',
      'fn main() with io {',
      '    let w = idv([2147483647, 1]);',
      '    let x = w[0] + 1i32;',
      '    print(str(x));',
      '}',
    ].join('\n'));
    const runs = runAll98(p);
    check('v98.9:②传参+返回规格树链——容器字面量实参在形参边界归一,跨函数读算术三腿 M4002(修复前静默)',
      panics98(runs, '整数+溢出:2147483647 + 1 超出 i32 范围'), fmtRuns98(runs));
  }

  // ---- v98.10:②clone/slice __elemTy 保留——拷贝后 push/读算术归一不断档
  //      (deepCopy/sliceMethodImpl 标签随行) ----
  {
    const p1 = m98('v98_10_clone.ming', [
      'fn main() with io {',
      '    let mut v: Vec[i32] = [1, 2];',
      '    let mut w = v.clone();',
      '    w.push(2147483647);',
      '    let x = w[2] + 1i32;',
      '    print(str(x));',
      '}',
    ].join('\n'));
    const p2 = m98('v98_10b_slice.ming', [
      'fn main() with io {',
      '    let mut v: Vec[i32] = [1, 2];',
      '    let mut w = v.slice(0, 2);',
      '    w.push(2147483647);',
      '    let x = w[2] + 1i32;',
      '    print(str(x));',
      '}',
    ].join('\n'));
    const r1 = runAll98(p1);
    const r2 = runAll98(p2);
    check('v98.10:②clone/slice __elemTy 保留——拷贝链 push 归一三腿 M4002(deepCopy/slice 标签随行;修复前静默)',
      panics98(r1, '整数+溢出:2147483647 + 1 超出 i32 范围') && panics98(r2, '整数+溢出:2147483647 + 1 超出 i32 范围'),
      `a=${fmtRuns98(r1)} | b=${fmtRuns98(r2)}`);
  }

  // ---- v98.11:②嵌套 Vec[Vec[u8]]——规格树 {el:{el}} 递归,内层元素归一 ----
  {
    const p = m98('v98_11_nested.ming', [
      'fn main() with io {',
      '    let vv: Vec[Vec[u8]] = [[250]];',
      '    let inner = vv[0];',
      '    let x = inner[0] + 10u8;',
      '    print(str(x));',
      '}',
    ].join('\n'));
    const runs = runAll98(p);
    check('v98.11:②嵌套容器规格树——Vec[Vec[u8]] 内层元素归一,读算术三腿 M4002(250 + 10 超出 i8u 范围;修复前静默 260)',
      panics98(runs, '整数+溢出:250 + 10 超出 i8u 范围'), fmtRuns98(runs));
  }

  // ---- v98.12:③无标注 lambda 形参——checker 统一 (u8)->u8 后回写 narrowParamTypes,
  //      lambda 内 `x + 100u8` 三腿 M4002(修复前 x i64 标签静默 350) ----
  {
    const p = m98('v98_12_lam.ming', [
      'fn h(f: (u8) -> u8) -> i64 with io {',
      '    let r = f(250);',
      '    return r as i64;',
      '}',
      'fn main() with io {',
      '    print(str(h((x) => x + 100u8)));',
      '}',
    ].join('\n'));
    const runs = runAll98(p);
    check('v98.12:③无标注 lambda 形参归一——期望 fn 类型统一为 u8,lambda 内算术三腿 M4002(250 + 100 超出 i8u 范围;修复前静默 350)',
      panics98(runs, '整数+溢出:250 + 100 超出 i8u 范围'), fmtRuns98(runs));
  }

  // ---- v98.13:③标注形参回归锚(v0.87 形态逐字)+ 无标注 Vec[u8] 形参(容器统一) ----
  {
    const p1 = m98('v98_13a_lamannot.ming', [
      'fn h(f: (u8) -> u8) -> i64 with io {',
      '    let r = f(250);',
      '    return r as i64;',
      '}',
      'fn main() with io {',
      '    print(str(h((x: u8) => x + 100u8)));',
      '}',
    ].join('\n'));
    const p2 = m98('v98_13b_lamvec.ming', [
      'fn h(f: (Vec[u8]) -> u8) -> i64 with io {',
      '    let r = f([250]);',
      '    return r as i64;',
      '}',
      'fn main() with io {',
      '    print(str(h((v) => v[0] + 10u8)));',
      '}',
    ].join('\n'));
    const r1 = runAll98(p1);
    const r2 = runAll98(p2);
    check('v98.13:③标注形参回归锚 M4002 逐字(250 + 100 超出 i8u 范围,v0.87 形态零变化)+ 无标注 Vec[u8] 形参统一归一(250 + 10 超出 i8u 范围;修复前静默 260)',
      panics98(r1, '整数+溢出:250 + 100 超出 i8u 范围') && panics98(r2, '整数+溢出:250 + 10 超出 i8u 范围'),
      `a=${fmtRuns98(r1)} | b=${fmtRuns98(r2)}`);
  }

  // ---- v98.14:④元组模式绑定——标注 `let (a, _): (u8, u8) = ...` 逐分量归一;来源 =
  //      Map 值位(第五同族缺口,本版登记不修)经 unwrap 的 u8 型 i64 标签值;
  //      无标注元组绑定零回归锚 ----
  {
    const p1 = m98('v98_14a_tupbind.ming', [
      'fn main() with io {',
      '    let m: Map[str, u8] = { "a": 250 };',
      '    let (a, _b): (u8, u8) = (m.get("a").unwrap(), 20u8);',
      '    let x = a + 10u8;',
      '    print(str(x));',
      '}',
    ].join('\n'));
    const p2 = m98('v98_14b_tupanchor.ming', [
      'fn main() with io {',
      '    let (a, b) = (1, 2);',
      '    print(str(a + b));',
      '}',
    ].join('\n'));
    const r1 = runAll98(p1);
    const r2 = runAll98(p2);
    check('v98.14:④元组模式绑定归一——标注 PTuple × TTuple 逐分量重标,分量算术三腿 M4002(250 + 10 超出 i8u 范围;修复前静默)+ 无标注元组绑定零回归 3',
      panics98(r1, '整数+溢出:250 + 10 超出 i8u 范围') && r2.every((r) => r.code === 0 && r.stdout === '3\n'),
      `a=${fmtRuns98(r1)} | b=${fmtRuns98(r2)}`);
  }

  // ---- v98.15:④元组模式重赋值——BIND 逐槽 narrowSlots 登记,`a = <u8 型标签值>`
  //      SET 归一(VM specarr 下标数组路径与 tree env.tys 同口径) ----
  {
    const p = m98('v98_15_tupreassign.ming', [
      'fn main() with io {',
      '    let m: Map[str, u8] = { "a": 250 };',
      '    let mut (a, _b): (u8, u8) = (5u8, 20u8);',
      '    a = m.get("a").unwrap();',
      '    let x = a + 10u8;',
      '    print(str(x));',
      '}',
    ].join('\n'));
    const runs = runAll98(p);
    check('v98.15:④元组模式重赋值归一——逐槽 narrowSlots 登记,SET 重标后算术三腿 M4002(250 + 10 超出 i8u 范围;修复前静默 260)',
      panics98(runs, '整数+溢出:250 + 10 超出 i8u 范围'), fmtRuns98(runs));
  }

  // ---- v98.16:零校准锚——v97.1 形态(let i32 叶)重断言逐字 + v97.13 闭包捕获形态
  //      逐字(规格树化后叶语义零变化) ----
  {
    const p1 = m98('v98_16a_anchor.ming', [
      'fn main() -> i64 with io {',
      '    let a: i32 = 2147483647;',
      '    let b = a + 1i32;',
      '    print(str(b));',
      '    return 0;',
      '}',
    ].join('\n'));
    const p2 = m98('v98_16b_capt.ming', [
      'fn main() with io {',
      '  let mut a: u8 = 10u8;',
      '  let bump = () => { a = 44; print(str(a)); a += 250u8; print(str(a)); };',
      '  bump();',
      '}',
    ].join('\n'));
    const r1 = runAll98(p1);
    const r2 = runAll98(p2);
    check('v98.16:零校准锚——v97.1 let i32 叶三腿首行逐字(:3:15 M4002 逐字消息)+ v97.13 闭包捕获形态逐字(44/整数+溢出:44 + 250)',
      r1.every((r) => r.code === 101 && firstLine98(r) === `${p1}:3:15: error M4002[integer-overflow]: 整数+溢出:2147483647 + 1 超出 i32 范围`)
        && r2.every((r) => r.code === 101 && (r.stderr ?? '').split('\n')[0].includes('整数+溢出:44 + 250 超出 i8u 范围') && r.stdout === '44\n'),
      `a=${fmtRuns98(r1)} | b=${fmtRuns98(r2)}`);
  }

  // ---- v98.17:wasm 资格面——Vec[窄] 标注 let / 元组标注 let 函数具名排除出 wasm 分层
  //      (MING_WASM_DEBUG 无 fn OK;strict exit 0——其余 eligible 函数照常);
  //      Vec[i64] 标注控制组保持 eligible(不过度排除) ----
  {
    const p = m98('v98_17_gate.ming', [
      'fn pure(x: i64) -> i64 {',
      '    return x * 2;',
      '}',
      'fn veclet() -> i64 {',
      '    let mut v: Vec[i32] = [1, 2];',
      '    v.push(3);',
      '    return v[0] as i64 + v[1] as i64;',
      '}',
      'fn tuplet() -> i64 {',
      '    let (a, b): (u8, u8) = (5u8, 6u8);',
      '    return a as i64 + b as i64;',
      '}',
      'fn vec64() -> i64 {',
      '    let v: Vec[i64] = [1, 2];',
      '    return v[0] + v[1];',
      '}',
      'fn main() with io {',
      '    print(str(pure(3)));',
      '    print(str(veclet()));',
      '    print(str(tuplet()));',
      '    print(str(vec64()));',
      '}',
    ].join('\n'));
    const runs = runAll98(p);
    const dbg = runMing(['run', p], { env: { MING_WASM_DEBUG: '1' } });
    const strict = runMing(['run', p, '--strict-wasm']);
    const ok = runs.every((r) => r.code === 0 && r.stdout === '6\n3\n11\n3\n')
      && (dbg.stderr ?? '').includes('[wasm] fn pure OK')
      && (dbg.stderr ?? '').includes('[wasm] fn vec64 OK')
      && !(dbg.stderr ?? '').includes('[wasm] fn veclet OK')
      && !(dbg.stderr ?? '').includes('[wasm] fn tuplet OK')
      && strict.code === 0 && strict.stdout === '6\n3\n11\n3\n';
    check('v98.17:wasm 门禁——Vec[窄]/元组标注 let 函数具名排除(无 fn veclet/tuplet OK),Vec[i64] 控制组保持 eligible,strict exit 0,三腿 6/3/11/3',
      ok, `runs=${fmtRuns98(runs)} dbg_ok=${JSON.stringify((dbg.stderr ?? '').split('\n').filter((l) => l.includes('[wasm] fn'))) } strict=${strict.code}`);
  }

  // ---- v98.18:AOT 规格树透传——ming build 真字节码产物(非源码回退)跨边界等值;
  //      structspec normSpec / __tag 'spec' 池条目经 wire 往返,溢出形态 dist M4002 ----
  {
    const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-v98-'));
    fs.writeFileSync(path.join(proj, 'ming.toml'), '[project]\nname = "v98aot"\nversion = "0.1.0"\nentry = "main.ming"\n');
    fs.writeFileSync(path.join(proj, 'main.ming'), [
      'struct S { a: u8, b: i64 }',
      'fn main() with io {',
      '    let s = S { a: 250, b: 7 };',
      '    print(str(s.a));',
      '    let mut v: Vec[i32] = [1, 2147483647];',
      '    v.push(5);',
      '    print(str(v[0]));',
      '    let (a, _b): (u8, u8) = (200u8, 20u8);',
      '    print(str(a));',
      '}',
    ].join('\n'));
    const build = spawnSync(process.execPath, [MING, 'build'], { encoding: 'utf8', cwd: proj, timeout: 120000 });
    const aotOk = build.status === 0 && fs.existsSync(path.join(proj, 'dist', 'app.bytecode.json')) && !fs.existsSync(path.join(proj, 'dist', 'app.ming'));
    const run1 = spawnSync(process.execPath, [path.join(proj, 'dist', 'ming-app.mjs')], { encoding: 'utf8', cwd: proj, timeout: 60000 });
    // 溢出形态:ctor 字段 250 → s.a + 10u8 → M4002(dist 字节码 VM 经 wire normSpec 归一)
    fs.writeFileSync(path.join(proj, 'ovf.ming'), [
      'struct S { a: u8 }',
      'fn main() with io {',
      '    let s = S { a: 250 };',
      '    let x = s.a + 10u8;',
      '    print(str(x));',
      '}',
    ].join('\n'));
    fs.writeFileSync(path.join(proj, 'ming.toml'), '[project]\nname = "v98aot"\nversion = "0.1.0"\nentry = "ovf.ming"\n');
    spawnSync(process.execPath, [MING, 'build'], { encoding: 'utf8', cwd: proj, timeout: 120000 });
    const run2 = spawnSync(process.execPath, [path.join(proj, 'dist', 'ming-app.mjs')], { encoding: 'utf8', cwd: proj, timeout: 60000 });
    check('v98.18:AOT 规格树透传——build 真字节码产物(normSpec/spec 池条目 wire 往返),dist 界内 250/1/200 逐字 + 溢出形态 M4002 exit 101',
      aotOk && run1.status === 0 && run1.stdout === '250\n1\n200\n'
        && run2.status === 101 && (run2.stderr ?? '').includes('M4002') && (run2.stderr ?? '').includes('整数+溢出:250 + 10 超出 i8u 范围'),
      `build=${build.status} r1=${run1.status}:${JSON.stringify(run1.stdout)} r2=${run2.status}:${JSON.stringify((run2.stderr ?? '').split('\n')[0])}`);
    fs.rmSync(proj, { recursive: true, force: true });
  }

  // ---- §98-END
}

