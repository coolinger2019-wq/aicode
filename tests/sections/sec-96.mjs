// ===================== 96. v0.87:ADR-009 S2 Slice[u8] 只读视图(plan §4.13.2 簇 A)=====================
secBegin('96');
// 文件所有权:§96 = 本区全部用例(Agent A)。实现面:src/checker.js(Slice 类型面/view 构造
// 接收者校验/M3051 逃逸门禁/签名禁面/闭包捕获)+ src/interp.js(零拷贝视图对象 + len/get/at,
// tree/VM 共享 callMethod 分派)+ src/wasm.js(view 具名不资格)+ src/diag.js(M3051 三处登记)。
// 契约:docs/adr-009-streaming-slice.md §2.2(三硬约束)/§3 清单 4-7。
// 设计定案(实现期):① 运行时表示 {t:'slice',base,off,len} 共享源数组(零拷贝,白盒锁定);
// ② 块内线性 = M3051[slice-escape](构造规则与逃逸同码,消息区分主语);③ 方法面白名单
// len/get/at,白名单外 M3015;④ 视图越界 M4003 视图变体(消息三引擎逐字,tree/VM 共享实现);
// ⑤ 证明面 v1 暂缓:prover 静态证明面不含 Slice 访问(s.at 是方法调用非 Index 节点,义务
// 不采集——"未采集"≠"已证明",ADR/plan 注记);⑥ wasm:含 view 函数一律回落(strict 具名);
// cc:经既有 C1 门拒绝(Vec[u8] 绑定即 C1,现状面零改动)。
{
  const dir96 = path.join(TMP, 'v96');
  fs.mkdirSync(dir96, { recursive: true });
  const m96 = (name, src) => { const f = path.join(dir96, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const flags96 = ['', '--no-wasm', '--tree'];
  const runAll96 = (p) => flags96.map((fl) => runMing(fl ? ['run', p, fl] : ['run', p]));
  const firstLine96 = (r) => (r.stderr ?? '').split('\n')[0] ?? '';
  const fmtRuns96 = (runs) => runs.map((r) => `${r.code}:${JSON.stringify((r.stdout ?? '').slice(0, 40))}/${JSON.stringify(firstLine96(r).slice(0, 90))}`).join(' | ');
  const j96 = (p) => { const r = runMing(['check', p, '--json']); try { return { r, j: JSON.parse(r.stdout) }; } catch { return { r, j: null }; } };
  // check 层三腿:非法程序 run(三旗标)全部 exit 1 且 stderr 首行逐字(检查先于执行,三引擎同判)
  const checkLegs96 = (p) => flags96.map((fl) => runMing(fl ? ['run', p, fl] : ['run', p]));
  const diagMsgs96 = (p) => { const { j } = j96(p); return (j?.diagnostics ?? []).map((d) => `${d.code}:${d.message}`); };

  // ---- v96.1:正例黄金——view(1,3) 的 len/at/get 三腿逐字 + get 边界(len-1 Some / len None) ----
  {
    const p = m96('v96_1_golden.ming', [
      'fn main() -> i64 with io {',
      '    let v: Vec[u8] = [10u8, 20u8, 30u8, 40u8, 50u8];',
      '    let s = v.view(1, 3);',
      '    print(str(s.len()));',
      '    print(str(s.at(0)));',
      '    print(str(s.at(2)));',
      '    match s.get(0) { Some(b) => print(str(b)), None => print("none") }',
      '    match s.get(3) { Some(b) => print(str(b)), None => print("none") }',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll96(p);
    check('v96.1:view 正例黄金(len=3/at=20,40/get(0)=Some(20)/get(3)=None)三腿逐字',
      runs.every((r) => r.code === 0 && r.stdout === '3\n20\n40\n20\nnone\n'), fmtRuns96(runs));
  }

  // ---- v96.2:零拷贝白盒——view 对象 base/数组同一性 + deepCopy 视图引用复制 + 大 Vec 探针 ----
  {
    const { V, deepCopy } = await import('../src/interp.js');
    const src = 'fn main() -> i64 { return 0; }\n';
    const probe = m96('v96_2_wb.ming', src);
    const cr = new Checker(probe, () => src).run();
    const interp = new VMInterp(cr, { capture: true, tree: true });
    const span = { file: probe, line: 1, col: 1 };
    const vec = V.vec([V.int(10), V.int(20), V.int(30), V.int(40)]);
    const s = driveOnce(interp.vecMethodImpl(vec, 'view', [V.int(1), V.int(2)], span));
    const s2 = deepCopy(s);
    const big = V.vec(Array.from({ length: 10000000 }, (_, i) => V.int(i % 256)));
    const t0 = Date.now();
    const sb = driveOnce(interp.vecMethodImpl(big, 'view', [V.int(0), V.int(10000000)], span));
    const dt = Date.now() - t0;
    const ok = s.t === 'slice' && s.base === vec && s.base.a === vec.a && s.off === 1 && s.len === 2
      && s2 !== s && s2.base === vec && s2.off === 1 && s2.len === 2
      && sb.base === big && sb.base.a === big.a && dt < 2000;
    check('v96.2:零拷贝白盒——视图共享源数组对象(base/a 同一性)+ deepCopy=视图引用复制 + 10M 元素 view 毫秒级',
      ok, `identity=${s.base === vec}/${s.base.a === vec.a} copy=${s2.base === vec} big=${sb.base === big}/${sb.base.a === big.a} ms=${dt}`);
  }

  // ---- v96.3:view 越界(start+len > n)→ M4003 视图变体三腿首行逐字 + exit 101 ----
  {
    const p = m96('v96_3_over.ming', [
      'fn main() -> i64 with io {',
      '    let v: Vec[u8] = [1u8, 2u8, 3u8];',
      '    let s = v.view(1, 3);',
      '    print(str(s.len()));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = checkLegs96(p);
    const msg = '视图越界:长度 3,start+len 4';
    check('v96.3:view 越界 M4003(视图越界:长度 3,start+len 4)三腿首行逐字 + exit 101',
      runs.every((r) => r.code === 101) && runs.every((r) => firstLine96(r).includes(msg))
        && firstLine96(runs[0]) === firstLine96(runs[1]) && firstLine96(runs[0]) === firstLine96(runs[2]),
      fmtRuns96(runs));
  }

  // ---- v96.4:view 负参(start<0 / len<0)→ M4003 三腿逐字(两程序) ----
  {
    const p1 = m96('v96_4a_negstart.ming', 'fn main() -> i64 with io { let v: Vec[u8] = [1u8, 2u8, 3u8]; let s = v.view(-1, 2); return s.len() as i64; }\n');
    const p2 = m96('v96_4b_neglen.ming', 'fn main() -> i64 with io { let v: Vec[u8] = [1u8, 2u8, 3u8]; let s = v.view(0, -2); return s.len() as i64; }\n');
    const r1 = checkLegs96(p1);
    const r2 = checkLegs96(p2);
    const m1 = '视图越界:长度 3,start/len 不能为负: -1/2';
    const m2 = '视图越界:长度 3,start/len 不能为负: 0/-2';
    const okAll = (rs, m) => rs.every((r) => r.code === 101) && rs.every((r) => firstLine96(r).includes(m))
      && firstLine96(rs[0]) === firstLine96(rs[1]) && firstLine96(rs[0]) === firstLine96(rs[2]);
    check('v96.4:view 负 start(-1)与负 len(-2)→ M4003 负参消息逐字(两程序 × 三腿)',
      okAll(r1, m1) && okAll(r2, m2), `a=${fmtRuns96(r1)} | b=${fmtRuns96(r2)}`);
  }

  // ---- v96.5:at 越界 → M4003 视图变体(访问形态)三腿逐字 ----
  {
    const p = m96('v96_5_at.ming', 'fn main() -> i64 with io { let v: Vec[u8] = [1u8, 2u8]; let s = v.view(0, 2); print(str(s.at(5))); return 0; }\n');
    const runs = checkLegs96(p);
    const msg = '视图越界:长度 2,访问 5';
    check('v96.5:at 越界 M4003(视图越界:长度 2,访问 5——对齐索引越界访问形态)三腿首行逐字 + exit 101',
      runs.every((r) => r.code === 101) && runs.every((r) => firstLine96(r).includes(msg))
        && firstLine96(runs[0]) === firstLine96(runs[1]) && firstLine96(runs[0]) === firstLine96(runs[2]),
      fmtRuns96(runs));
  }

  // ---- v96.6:非法接收者三形态(mut 绑定/非 u8 Vec/表达式接收者)→ M3051 逐字(check --json) ----
  {
    const mut = m96('v96_6a_mut.ming', 'fn main() -> i64 { let mut v: Vec[u8] = [1u8, 2u8]; let s = v.view(0, 2); return s.len() as i64; }\n');
    const nonu8 = m96('v96_6b_nonu8.ming', 'fn main() -> i64 { let v = [1, 2]; let s = v.view(0, 2); return s.len() as i64; }\n');
    const expr = m96('v96_6c_expr.ming', 'fn mk() -> Vec[u8] { return [1u8, 2u8]; }\nfn main() -> i64 { let s = mk().view(0, 2); return s.len() as i64; }\n');
    const msgs = { mut: diagMsgs96(mut), nonu8: diagMsgs96(nonu8), expr: diagMsgs96(expr) };
    const mMut = 'M3051:Slice 视图构造被拒绝:"v" 是 mut 绑定——view 只接受非 mut 的 Vec[u8] 绑定(视图存活期内源存储必须不可变,ADR-009 §2.2 硬约束 1)';
    const mNonu8 = 'M3051:Slice 视图构造被拒绝:view 只支持 Vec[u8] 接收者(得到 Vec[i64];Slice[str]/泛型 Slice 登记另裁,ADR-009 §2.2)';
    const mExpr = 'M3051:Slice 视图构造被拒绝:.view() 的接收者必须是 Vec[u8] 绑定名(不接受表达式/字段/下标接收者)';
    check('v96.6:非法接收者三形态 → M3051 消息逐字(mut 绑定/非 u8 Vec/表达式接收者)',
      msgs.mut.includes(mMut) && msgs.nonu8.includes(mNonu8) && msgs.expr.includes(mExpr),
      JSON.stringify(msgs));
  }

  // ---- v96.7:逃逸矩阵 A——return / 传参 / let 再绑定 → M3051 逐字 + run 三腿 exit 1 同判 ----
  {
    const ret = m96('v96_7a_ret.ming', 'fn mk(v: Vec[u8]) -> i64 { let s = v.view(0, 2); return s; }\nfn main() -> i64 { return 0; }\n');
    const arg = m96('v96_7b_arg.ming', 'fn take(x: Vec[u8]) -> i64 { return x.len(); }\nfn main() -> i64 { let v: Vec[u8] = [1u8, 2u8]; let s = v.view(0, 2); return take(s); }\n');
    const rebind = m96('v96_7c_rebind.ming', 'fn main() -> i64 { let v: Vec[u8] = [1u8, 2u8]; let s = v.view(0, 1); let t = s; return t.len() as i64; }\n');
    const mRet = 'M3051:Slice 视图不可逃逸当前块(线性约束):不能 return 视图';
    const mArg = 'M3051:Slice 视图不可逃逸当前块(线性约束):不能作为函数 "take"的实参 #1';
    const mRebind = 'M3051:Slice 视图不可逃逸当前块(线性约束):let 初始化器只能由 .view() 就地产生视图,不能绑定既有视图';
    const legs = checkLegs96(ret);
    const legsOk = legs.every((r) => r.code === 1) && firstLine96(legs[0]) === firstLine96(legs[1]) && firstLine96(legs[0]) === firstLine96(legs[2]);
    check('v96.7:逃逸 A——return/传参/let 再绑定 M3051 消息逐字 + 非法程序 run 三腿 exit 1 同判',
      diagMsgs96(ret).includes(mRet) && diagMsgs96(arg).includes(mArg) && diagMsgs96(rebind).includes(mRebind) && legsOk,
      JSON.stringify({ ret: diagMsgs96(ret), arg: diagMsgs96(arg), rebind: diagMsgs96(rebind) }));
  }

  // ---- v96.8:逃逸矩阵 B——容器/构造载荷五面(Vec.push/Map.set/变体载荷/结构体字段/元组)逐字 ----
  {
    const push = m96('v96_8a_push.ming', 'fn main() -> i64 { let v: Vec[u8] = [1u8]; let mut w: Vec[Vec[u8]] = []; let s = v.view(0, 1); w.push(s); return 0; }\n');
    const map = m96('v96_8b_map.ming', 'fn main() -> i64 { let v: Vec[u8] = [1u8]; let mut m: Map[str, Vec[u8]] = {}; let s = v.view(0, 1); m.set("k", s); return 0; }\n');
    const ctor = m96('v96_8c_ctor.ming', 'enum Box { Held(Vec[u8]), Empty }\nfn main() -> i64 { let v: Vec[u8] = [1u8]; let s = v.view(0, 1); let b = Box.Held(s); return 0; }\n');
    const structF = m96('v96_8d_struct.ming', 'struct B { v: Vec[u8] }\nfn main() -> i64 { let v: Vec[u8] = [1u8]; let s = v.view(0, 1); let b = B { v: s }; return 0; }\n');
    const tuple = m96('v96_8e_tuple.ming', 'fn main() -> i64 { let v: Vec[u8] = [1u8]; let s = v.view(0, 1); let t = (s, 1); return 0; }\n');
    const msgs = {
      push: diagMsgs96(push), map: diagMsgs96(map), ctor: diagMsgs96(ctor), struct: diagMsgs96(structF), tuple: diagMsgs96(tuple),
    };
    const has = (arr, m) => arr.includes(m);
    check('v96.8:逃逸 B——五载荷面 M3051 消息逐字(Vec 元素/Map 值/变体载荷/结构体字段/元组成分)',
      has(msgs.push, 'M3051:Slice 视图不可逃逸当前块(线性约束):Vec 元素不能承载 Slice(Slice[u8])')
        && has(msgs.map, 'M3051:Slice 视图不可逃逸当前块(线性约束):Map 值不能承载 Slice(Slice[u8])')
        && has(msgs.ctor, 'M3051:Slice 视图不可逃逸当前块(线性约束):变体载荷不能承载 Slice(Slice[u8])')
        && has(msgs.struct, 'M3051:Slice 视图不可逃逸当前块(线性约束):结构体字段 "v"不能承载 Slice(Slice[u8])')
        && has(msgs.tuple, 'M3051:Slice 视图不可逃逸当前块(线性约束):元组成分不能承载 Slice((Slice[u8], i64))'),
      JSON.stringify(msgs));
  }

  // ---- v96.9:赋值再绑定(mut s2 = s)→ M3051(视图不可赋值/再绑定)逐字 ----
  {
    const p = m96('v96_9_assign.ming', 'fn main() -> i64 { let v: Vec[u8] = [1u8, 2u8]; let s = v.view(0, 1); let mut s2 = v.view(1, 1); s2 = s; return s2.len() as i64; }\n');
    const mAssign = 'M3051:Slice 视图不可逃逸当前块(线性约束):视图不可赋值/再绑定(只能由 .view() 就地创建并就地消费)';
    check('v96.9:s2 = s(mut 绑定)→ M3051 赋值逃逸消息逐字',
      diagMsgs96(p).includes(mAssign), JSON.stringify(diagMsgs96(p)));
  }

  // ---- v96.10:签名禁面——形参/返回/本地函数签名 → M3051 逐字(三发射点) ----
  {
    const param = m96('v96_10a_param.ming', 'fn probe(s: Slice[u8]) -> i64 { return s.len(); }\nfn main() -> i64 { return 0; }\n');
    const ret = m96('v96_10b_ret.ming', 'fn probe(v: Vec[u8]) -> Slice[u8] { return v.view(0, 1); }\nfn main() -> i64 { return 0; }\n');
    const local = m96('v96_10c_local.ming', 'fn main() -> i64 { fn inner(s: Slice[u8]) -> i64 { return s.len(); } return 0; }\n');
    const mParam = 'M3051:Slice 视图不可跨函数边界(块内线性):形参 "s" 不能是 Slice[u8]';
    const mRet = 'M3051:Slice 视图不可跨函数边界(块内线性):函数返回类型不能是 Slice[u8]';
    check('v96.10:签名禁面——形参/返回/本地函数 M3051 消息逐字(三发射点)',
      diagMsgs96(param).includes(mParam) && diagMsgs96(ret).includes(mRet) && diagMsgs96(local).includes(mParam),
      JSON.stringify({ param: diagMsgs96(param), ret: diagMsgs96(ret), local: diagMsgs96(local) }));
  }

  // ---- v96.11:闭包捕获 → M3051 逐字(lambda 边界上溯判定) ----
  {
    const p = m96('v96_11_capture.ming', 'fn main() -> i64 { let v: Vec[u8] = [1u8, 2u8]; let s = v.view(0, 1); let f = () => s.at(0); return f(); }\n');
    const mCap = 'M3051:Slice 视图不可逃逸当前块(线性约束):绑定 "s" 不可被闭包捕获(视图生命周期钉在词法块内)';
    check('v96.11:lambda 捕获视图绑定 → M3051 消息逐字',
      diagMsgs96(p).includes(mCap), JSON.stringify(diagMsgs96(p)));
  }

  // ---- v96.12:方法面白名单外 → M3015 逐字(to_str/push 不在 len/get/at) ----
  {
    const tostr = m96('v96_12a_tostr.ming', 'fn main() -> i64 { let v: Vec[u8] = [1u8]; let s = v.view(0, 1); let t = s.to_str(); return 0; }\n');
    const msgs = diagMsgs96(tostr);
    check('v96.12:白名单外方法 .to_str → M3015 消息逐字(视图方法面只有 len/get/at)',
      msgs.includes('M3015:Slice[u8] 没有方法 ".to_str"(视图方法面只有 len / get / at;无 mut 方法,只读)'),
      JSON.stringify(msgs));
  }

  // ---- v96.13:内建实参逃逸(debug)+ 跨任务实参(spawn)→ M3051 逐字 ----
  {
    const dbg = m96('v96_13a_debug.ming', 'fn main() -> i64 with io { let v: Vec[u8] = [1u8]; let s = v.view(0, 1); debug(s); return 0; }\n');
    const sp = m96('v96_13b_spawn.ming', 'fn task(x: Vec[u8]) -> i64 { return x.len(); }\nfn main() -> i64 with sync { let v: Vec[u8] = [1u8, 2u8]; let s = v.view(0, 1); let h = std.sync.spawn(task, s); return 0; }\n');
    const msgsDbg = diagMsgs96(dbg);
    const msgsSp = diagMsgs96(sp);
    check('v96.13:内建 debug 实参 + spawn 任务实参 → M3051 消息逐字(逃逸面:调试通道/跨任务)',
      msgsDbg.includes('M3051:Slice 视图不可逃逸当前块(线性约束):不能作为内建 debug 的实参 #1')
        && msgsSp.includes('M3051:Slice 视图不可逃逸当前块(线性约束):不能作为 spawn 任务实参 #1(视图不可跨任务)'),
      JSON.stringify({ dbg: msgsDbg, sp: msgsSp }));
  }

  // ---- v96.14:wasm 具名回落——i64 签名 + 局部 Vec[u8] view:strict exit 2 点名 probe;非 strict 三腿一致 ----
  // v0.88 校准(唯一,§4.13.7 规格树门禁扩张):corpus 的 `let v: Vec[u8]` 标注绑定改为
  // 无标注字面量([7u8,...] 推断同型 Vec[u8],语义零变化)——标注形态自 v0.88 起在
  // declHasNarrowLet 资格面提前排除(规格树归一:tree/VM 算术 panic 而 wasm 裸 i64 即
  // 分歧,必须不进 wasm;v98 锁定),probe 不再进入 emitBody 的 view REJECT 路径,
  // strict 将从 "exit 2 具名回落" 变为 none(exit 0)。本用例意图 = view 的具名回落,
  // 故保持 view 语料、摘除触发新门禁的标注位;标注形态的不资格行为由 §98 断言。
  {
    const p = m96('v96_14_wasm.ming', [
      'fn probe() -> i64 {',
      '    let v = [7u8, 8u8, 9u8];',
      '    let s = v.view(1, 2);',
      '    return s.at(1) as i64 + s.len();',
      '}',
      'fn main() -> i64 with io {',
      '    print(str(probe()));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll96(p);
    const strict = runMing(['run', p, '--strict-wasm']);
    const ok = runs.every((r) => r.code === 0 && r.stdout === '11\n')
      && strict.code === 2 && strict.stderr.includes('strict-wasm: wasm 编译回落(probe)');
    check('v96.14:wasm 不资格——含 view 函数 strict exit 2 具名回落(点名 probe)+ 非 strict 三腿逐字 11(VM 回落语义不变)',
      ok, `${fmtRuns96(runs)} strict=${strict.code}:${JSON.stringify(firstLine96(strict).slice(0, 110))}`);
  }

  // ---- v96.15:cc 现状拒绝——C1 门(Vec[u8] 绑定即 C1,零 cbackend 改动) ----
  {
    const p = m96('v96_15_cc.ming', 'fn main() -> i64 { let v: Vec[u8] = [1u8, 2u8]; let s = v.view(0, 2); return s.at(0) as i64; }\n');
    const r = runMing(['cc', p, '--no-run']);
    check('v96.15:cc 现状面拒绝——C1 不支持该程序形态(exit 1;Vec[u8] 绑定在 C1/C2 面之外,ADR-009 §2.5 矩阵)',
      r.code !== 0 && (r.stderr ?? '').includes('C1 不支持该程序形态'),
      `code=${r.code} stderr=${JSON.stringify((r.stderr ?? '').split('\n')[0]?.slice(0, 120))}`);
  }

  // ---- v96.16:零校准锚——既有 Vec.slice 拷贝语义不变 + view 与 slice 并存(三腿) ----
  {
    const p = m96('v96_16_anchor.ming', [
      'fn main() -> i64 with io {',
      '    let v: Vec[u8] = [1u8, 2u8, 3u8, 4u8];',
      '    let s = v.view(0, 2);',
      '    let w = v.slice(0, 2);',
      '    let mut v2 = v;',
      '    v2.push(99u8);',
      '    print(str(s.len()));',
      '    print(str(s.at(1)));',
      '    print(str(w.len()));',
      '    print(str(v2.len()));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll96(p);
    // view 需非 mut 源(硬约束 1),push 走深拷贝副本 v2(值语义隔离)——视图窗口固定不变,
    // slice 拷贝独立,两者并存零冲突
    check('v96.16:零校准锚——Vec.slice 拷贝语义不变 + view 窗口固定 + 值语义深拷贝隔离(v2.push 不影响视图)三腿逐字',
      runs.every((r) => r.code === 0 && r.stdout === '2\n2\n2\n5\n'), fmtRuns96(runs));
  }
  // ---- v96.17/v96.18(v0.87 审查 MAJOR-1/MINOR-1 修复锁定)----
  {
    // MAJOR-1:lambda 块尾隐式返回视图——逃逸门禁此前只覆盖显式 return,块尾值穿透
    const f = m96('v96_17_lamret.ming', [
      'fn main() with io {',
      '  let f = () => { let vv: Vec[u8] = [9,8,7]; vv.view(0, 2) };',
      '  print(str(f().at(0)));',
      '}',
    ].join('\n'));
    const { r: r17, j: j17 } = j96(f);
    const d17 = (j17?.diagnostics ?? []).find((x) => x.code === 'M3051');
    check('v96.17:lambda 块尾隐式返回视图 → M3051(逃逸门禁覆盖块尾值;审查 MAJOR-1 修复)',
      r17.code === 1 && !!d17 && d17.message.includes('不可逃逸 lambda'), JSON.stringify(j17?.diagnostics ?? []).slice(0, 150));
  }
  {
    // MINOR-1:Slice == 静态拒绝(valueEquals 恒 false 的静默错误值面关闭)
    const f = m96('v96_18_eq.ming', [
      'fn main() with io {',
      '  let v: Vec[u8] = [1,2,3];',
      '  let s = v.view(0, 2);',
      '  let t = v.view(0, 2);',
      '  if s == t { print("eq"); } else { print("diff"); }',
      '}',
    ].join('\n'));
    const { r: r18, j: j18 } = j96(f);
    const d18 = (j18?.diagnostics ?? []).find((x) => x.code === 'M3008');
    check('v96.18:Slice == 静态拒绝 → M3008(视图无值相等面;isComparable slice=false;审查 MINOR-1)',
      r18.code === 1 && !!d18 && d18.message.includes('Slice 视图不支持相等比较'), JSON.stringify(j18?.diagnostics ?? []).slice(0, 150));
  }
  // ---- §96-END
}

// ===================== §97 窄型注解宽度归一(v0.87,plan §4.13.7 / v0.85 审查 M1) =====================
