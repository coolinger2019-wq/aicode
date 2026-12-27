secBegin('143');
{
  // 143. ADR-036 Wave 2 B3 T5:Vec 急切 iterator 适配器 take/skip/enumerate/zip
  const v143 = path.join(TMP, 'v143');
  fs.mkdirSync(v143, { recursive: true });
  const W143 = (name, src) => {
    const f = path.join(v143, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, src, 'utf8');
    return f;
  };
  const run3_143 = (p, extra = []) => {
    const runs = [];
    for (const fl of ['', '--no-wasm', '--tree']) {
      runs.push(runMing(fl ? ['run', p, ...extra, fl] : ['run', p, ...extra]));
    }
    return runs;
  };
  const same3_143 = (runs, want) => runs.every((r) => r.code === 0 && r.stdout === want);
  const fmt3_143 = (runs) => runs.map((r) => `${r.code}:${JSON.stringify(r.stdout)}/${JSON.stringify((r.stderr ?? '').slice(0, 100))}`).join(' | ');
  const site143 = (rep, line, col) => (rep?.sites ?? []).find((s) => s.line === line && s.col === col);

  // ---- take 边界矩阵(0/负/1/中间/len/len+1/i64 极大值;不 panic、不越界索引) ----
  const fTake143 = W143('take.ming', [
    'fn show(v: Vec[i64]) -> str {',
    '    let mut s = str(v.len());',
    '    for x in v { s = s + "," + str(x); }',
    '    return s;',
    '}',
    'fn main() with io {',
    '    let v: Vec[i64] = [10, 20, 30, 40];',
    '    print(show(v.take(0)));',
    '    print(show(v.take(-1)));',
    '    print(show(v.take(-100)));',
    '    print(show(v.take(1)));',
    '    print(show(v.take(2)));',
    '    print(show(v.take(4)));',
    '    print(show(v.take(5)));',
    '    print(show(v.take(9223372036854775807)));',
    '}',
    '',
  ].join('\n'));
  const wantTake143 = ['0', '0', '0', '1,10', '2,10,20', '4,10,20,30,40', '4,10,20,30,40', '4,10,20,30,40'].join('\n') + '\n';
  const takeRuns143 = run3_143(fTake143);
  check('v143.1:Vec.take 边界矩阵(i64 元素):n=0/-1/-100→空;n=1/中间/len→对应前缀;n=len+1/9223372036854775807→全量;不 panic、不越界;tree/VM/--no-wasm 逐字一致',
    same3_143(takeRuns143, wantTake143), fmt3_143(takeRuns143));

  // ---- skip 边界矩阵 ----
  const fSkip143 = W143('skip.ming', [
    'fn show(v: Vec[i64]) -> str {',
    '    let mut s = str(v.len());',
    '    for x in v { s = s + "," + str(x); }',
    '    return s;',
    '}',
    'fn main() with io {',
    '    let v: Vec[i64] = [10, 20, 30, 40];',
    '    print(show(v.skip(0)));',
    '    print(show(v.skip(-1)));',
    '    print(show(v.skip(-100)));',
    '    print(show(v.skip(1)));',
    '    print(show(v.skip(2)));',
    '    print(show(v.skip(4)));',
    '    print(show(v.skip(5)));',
    '    print(show(v.skip(9223372036854775807)));',
    '}',
    '',
  ].join('\n'));
  const wantSkip143 = ['4,10,20,30,40', '4,10,20,30,40', '4,10,20,30,40', '3,20,30,40', '2,30,40', '0', '0', '0'].join('\n') + '\n';
  const skipRuns143 = run3_143(fSkip143);
  check('v143.2:Vec.skip 边界矩阵(i64 元素):n=0/-1/-100→全量;n=1/中间→对应后缀;n=len/len+1/9223372036854775807→空;tree/VM/--no-wasm 逐字一致',
    same3_143(skipRuns143, wantSkip143), fmt3_143(skipRuns143));

  // ---- 空 Vec + u8 窄元素(元素类型 T 随接收者保持) ----
  const fEmpty143 = W143('empty.ming', [
    'fn main() with io {',
    '    let e: Vec[i64] = [];',
    '    print(str(e.take(3).len()) + "," + str(e.take(0).len()) + "," + str(e.take(-1).len()));',
    '    print(str(e.skip(3).len()) + "," + str(e.skip(0).len()) + "," + str(e.skip(-1).len()));',
    '    let b: Vec[u8] = [1u8, 2u8, 3u8, 4u8];',
    '    let t = b.take(2);',
    '    let s = b.skip(2);',
    '    print(str(t.len()) + ":" + str(t[0]) + "," + str(t[1]) + "|" + str(s.len()) + ":" + str(s[0]) + "," + str(s[1]));',
    '    let z = b.zip([9u8, 8u8, 7u8]);',
    '    print(str(z.len()));',
    '    for (x, y) in z { print(str(x) + ":" + str(y)); }',
    '}',
    '',
  ].join('\n'));
  const wantEmpty143 = ['0,0,0', '0,0,0', '2:1,2|2:3,4', '3', '1:9', '2:8', '3:7'].join('\n') + '\n';
  const emptyRuns143 = run3_143(fEmpty143);
  check('v143.3:空 Vec 上 take/skip 恒空;Vec[u8] 窄元素经 take/skip/zip 保持 u8(元素类型 T 随接收者,无隐式拓宽);tree/VM/--no-wasm 逐字一致',
    same3_143(emptyRuns143, wantEmpty143), fmt3_143(emptyRuns143));

  // ---- enumerate:0 基索引、保序、元组解构 ----
  const fEnum143 = W143('enumerate.ming', [
    'fn main() with io {',
    '    let v: Vec[str] = ["a", "bb", "ccc"];',
    '    let e = v.enumerate();',
    '    print(str(e.len()));',
    '    for (i, s) in e { print(str(i) + "=" + s); }',
    '    let ns: Vec[i64] = [10, 20];',
    '    let e2 = ns.enumerate();',
    '    let p0 = e2[0];',
    '    let (i0, x0) = p0;',
    '    let p1 = e2[1];',
    '    let (i1, x1) = p1;',
    '    print(str(i0) + ":" + str(x0) + ";" + str(i1) + ":" + str(x1));',
    '    let empty: Vec[i64] = [];',
    '    print(str(empty.enumerate().len()));',
    '}',
    '',
  ].join('\n'));
  const wantEnum143 = ['3', '0=a', '1=bb', '2=ccc', '0:10;1:20', '0'].join('\n') + '\n';
  const enumRuns143 = run3_143(fEnum143);
  check('v143.4:Vec.enumerate 产出 Vec[(i64, T)] 0 基索引、保序;for 元组解构与下标取元组再解构一致;空 Vec → 空;tree/VM/--no-wasm 逐字一致',
    same3_143(enumRuns143, wantEnum143), fmt3_143(enumRuns143));

  // ---- zip:等长/左长/右长/空 ----
  const fZipLen143 = W143('zip_len.ming', [
    'fn main() with io {',
    '    let a: Vec[i64] = [1, 2, 3];',
    '    let b: Vec[i64] = [10, 20, 30];',
    '    let c: Vec[i64] = [7];',
    '    for (x, y) in a.zip(b) { print(str(x) + ":" + str(y)); }',
    '    for (x, y) in a.zip(c) { print("L" + str(x) + ":" + str(y)); }',
    '    for (x, y) in c.zip(a) { print("R" + str(x) + ":" + str(y)); }',
    '    let e: Vec[i64] = [];',
    '    print(str(a.zip(e).len()) + "," + str(e.zip(a).len()) + "," + str(e.zip(e).len()));',
    '}',
    '',
  ].join('\n'));
  const wantZipLen143 = ['1:10', '2:20', '3:30', 'L1:7', 'R7:1', '0,0,0'].join('\n') + '\n';
  const zipLenRuns143 = run3_143(fZipLen143);
  check('v143.5:Vec.zip 长度 = min(len, other.len) 且保序:等长/左长(截断)/右长(截断)/任一方或双方为空 → 空;tree/VM/--no-wasm 逐字一致',
    same3_143(zipLenRuns143, wantZipLen143), fmt3_143(zipLenRuns143));

  // ---- zip 类型推断:U 由实参推断(Vec[i64]/Vec[str]/Vec[Vec[i64]]/Vec[Map[str,i64]]/内联字面量) ----
  const fZipInf143 = W143('zip_infer.ming', [
    'fn main() with io {',
    '    let ns: Vec[i64] = [1, 2, 3];',
    '    let ss: Vec[str] = ["a", "bb"];',
    '    let z1 = ns.zip(ss);',
    '    let z1t: Vec[(i64, str)] = z1;',
    '    for (n, s) in z1t { print("S" + str(n) + s); }',
    '    let z2 = ss.zip(ns);',
    '    let z2t: Vec[(str, i64)] = z2;',
    '    for (s, n) in z2t { print("R" + s + str(n)); }',
    '    let vs: Vec[Vec[i64]] = [[1], [2, 3]];',
    '    let z3 = ns.zip(vs);',
    '    let z3t: Vec[(i64, Vec[i64])] = z3;',
    '    for (n, w) in z3t { print("V" + str(n) + ":" + str(w.len()) + ":" + str(w[0])); }',
    '    let ms: Vec[Map[str, i64]] = [{"a": 1}, {"b": 2}];',
    '    let z4 = ns.zip(ms);',
    '    let z4t: Vec[(i64, Map[str, i64])] = z4;',
    '    for (n, m) in z4t { print("M" + str(n) + ":" + str(m.len()) + ":" + str(m.get("a").unwrap_or(-1))); }',
    '    let z5 = ns.zip(["x", "y", "z"]);',
    '    let z5t: Vec[(i64, str)] = z5;',
    '    for (n, s) in z5t { print("I" + str(n) + s); }',
    '}',
    '',
  ].join('\n'));
  const wantZipInf143 = ['S1a', 'S2bb', 'Ra1', 'Rbb2', 'V1:1:1', 'V2:2:2', 'M1:1:1', 'M2:1:-1', 'I1x', 'I2y', 'I3z'].join('\n') + '\n';
  const zipInfRuns143 = run3_143(fZipInf143);
  // reviewer MAJOR 回归:U 可为 Untrusted[str]——clean.zip(untrusted)/untrusted.zip(untrusted)/
  // untrusted.zip(clean) 都合法(U 由实参绑定,污元素留在结果类型;不误报净槽 M3049);
  // 同一 Vec[Untrusted[str]] 上 take/skip/enumerate/fold 也照常通过。
  const fZipUT143 = W143('zip_untrusted.ming', [
    'fn main() with io {',
    '    let a: Vec[Untrusted[str]] = [std.unstr.mark("a"), std.unstr.mark("bb")];',
    '    let b: Vec[i64] = [1, 2];',
    '    let z1 = b.zip(a);',
    '    let z1t: Vec[(i64, Untrusted[str])] = z1;',
    '    print(str(z1t.len()));',
    '    for (n, s) in z1t { print("U" + str(n) + "=" + s); }',
    '    let z2 = a.zip(a);',
    '    let z2t: Vec[(Untrusted[str], Untrusted[str])] = z2;',
    '    for (l, r) in z2t { print("A" + l + r); }',
    '    let z3 = a.zip(b);',
    '    let z3t: Vec[(Untrusted[str], i64)] = z3;',
    '    for (s, n) in z3t { print("B" + s + str(n)); }',
    '    let t = a.take(1);',
    '    let s = a.skip(1);',
    '    let e = a.enumerate();',
    '    let f = a.fold(0, (acc: i64, x: Untrusted[str]) => acc + 1);',
    '    print(str(t.len()) + "," + str(s.len()) + "," + str(e.len()) + "," + str(f));',
    '    let ts: Vec[Untrusted[str]] = t;',
    '    print("T" + ts[0]);',
    '    let ss: Vec[Untrusted[str]] = s;',
    '    print("S" + ss[0]);',
    '    let es: Vec[(i64, Untrusted[str])] = e;',
    '    for (i, x) in es { print("E" + str(i) + ":" + x); }',
    '}',
    '',
  ].join('\n'));
  const wantZipUT143 = ['2', 'U1=a', 'U2=bb', 'Aaa', 'Abbbb', 'Ba1', 'Bbb2', '1,1,2,2', 'Ta', 'Sbb', 'E0:a', 'E1:bb'].join('\n') + '\n';
  const zipUTRuns143 = run3_143(fZipUT143);
  check('v143.6:zip 类型推断 U 由实参决定:Vec[i64]/Vec[str]/Vec[Vec[i64]]/Vec[Map[str,i64]]/内联 Vec 字面量均推断正确(结果类型 Vec[(T,U)] 经显式标注核对);左右元素类型可交换;U 也可为 Untrusted[str](b.zip(a)/a.zip(a)/a.zip(b) 均 check exit 0 且结果保留 Untrusted,不误报 M3049);同一 Vec[Untrusted[str]] 上 take/skip/enumerate/fold 仍通过;tree/VM/--no-wasm 逐字一致',
    same3_143(zipInfRuns143, wantZipInf143) && same3_143(zipUTRuns143, wantZipUT143),
    `${fmt3_143(zipInfRuns143)} || ${fmt3_143(zipUTRuns143)}`);

  // ---- 元素类型无限制:struct / tuple / Result ----
  const fElem143 = W143('elements.ming', [
    'struct Pt {',
    '    x: i64,',
    '    y: i64,',
    '}',
    'fn main() with io {',
    '    let ps: Vec[Pt] = [Pt { x: 1, y: 2 }, Pt { x: 3, y: 4 }, Pt { x: 5, y: 6 }];',
    '    let pt = ps.take(2);',
    '    let ps2 = ps.skip(1);',
    '    print(str(pt.len()) + ":" + str(pt[0].x) + "," + str(pt[1].y));',
    '    print(str(ps2.len()) + ":" + str(ps2[0].x) + "," + str(ps2[1].y));',
    '    let pe = ps.enumerate();',
    '    for (i, p) in pe { print("PE" + str(i) + ":" + str(p.x) + ":" + str(p.y)); }',
    '    let pz = ps.zip([10, 20]);',
    '    for (p, n) in pz { print("PZ" + str(p.x) + ":" + str(n)); }',
    '    let ts: Vec[(i64, str)] = [(1, "a"), (2, "b"), (3, "c")];',
    '    let tt = ts.take(2);',
    '    let t0 = tt[0];',
    '    let (tn, tf) = t0;',
    '    print("T" + str(tn) + ":" + tf);',
    '    let tsk = ts.skip(2);',
    '    let t1 = tsk[0];',
    '    let (sn, sf) = t1;',
    '    print("K" + str(sn) + ":" + sf);',
    '    let te = ts.enumerate();',
    '    for (i, pair) in te {',
    '        let (n, s) = pair;',
    '        print("TE" + str(i) + ":" + str(n) + ":" + s);',
    '    }',
    '    let tz = ts.zip([true, false]);',
    '    for (pair, flag) in tz {',
    '        let (n, s) = pair;',
    '        print("TZ" + str(n) + ":" + s + ":" + str(flag));',
    '    }',
    '    let rs: Vec[Result[i64, str]] = [Ok(1), Err("bad"), Ok(3)];',
    '    let rt = rs.take(2);',
    '    for r in rt { match r { Ok(v) => { print("RO" + str(v)); } Err(e) => { print("RE" + e + "!"); } } }',
    '    let rk = rs.skip(1);',
    '    for r in rk { match r { Ok(v) => { print("KO" + str(v)); } Err(e) => { print("KE" + e + "!"); } } }',
    '    let re = rs.enumerate();',
    '    for (i, r) in re { match r { Ok(v) => { print("EO" + str(i) + ":" + str(v)); } Err(e) => { print("EE" + str(i) + ":" + e + "!"); } } }',
    '    let rz = rs.zip([7, 8]);',
    '    for (r, n) in rz { match r { Ok(v) => { print("ZO" + str(v) + ":" + str(n)); } Err(e) => { print("ZE" + e + ":" + str(n)); } } }',
    '}',
    '',
  ].join('\n'));
  const wantElem143 = [
    '2:1,4', '2:3,6',
    'PE0:1:2', 'PE1:3:4', 'PE2:5:6',
    'PZ1:10', 'PZ3:20',
    'T1:a', 'K3:c',
    'TE0:1:a', 'TE1:2:b', 'TE2:3:c',
    'TZ1:a:true', 'TZ2:b:false',
    'RO1', 'REbad!',
    'KEbad!', 'KO3',
    'EO0:1', 'EE1:bad!', 'EO2:3',
    'ZO1:7', 'ZEbad:8',
  ].join('\n') + '\n';
  const elemRuns143 = run3_143(fElem143);
  check('v143.7:元素类型无限制:struct/tuple/Result 元素经 take/skip/enumerate/zip 均保持值语义与元组/结构体访问(元素类型无白名单限制);tree/VM/--no-wasm 逐字一致',
    same3_143(elemRuns143, wantElem143), fmt3_143(elemRuns143));

  // ---- 既有 Vec 方法回归(map/filter/fold/join/slice/clone/contains/index_of/min/max/sort) ----
  const fReg143 = W143('regression.ming', [
    'fn main() with io {',
    '    let v: Vec[i64] = [1, 2, 3, 4];',
    '    let m = v.map((x: i64) => x * 2);',
    '    let f = v.filter((x: i64) => x % 2 == 0);',
    '    let sum = v.fold(0, (acc: i64, x: i64) => acc + x);',
    '    print(str(m[0]) + "," + str(m[3]));',
    '    print(str(f.len()));',
    '    print(str(sum));',
    '    let words: Vec[str] = ["a", "b", "c"];',
    '    print(words.join("-"));',
    '    let sl = v.slice(1, 3);',
    '    print(str(sl.len()) + ":" + str(sl[0]) + "," + str(sl[1]));',
    '    let c = v.clone();',
    '    let e = v.contains(3);',
    '    let idx = v.index_of(4);',
    '    print(str(c.len()) + "," + str(e) + "," + str(idx.unwrap_or(-1)));',
    '    let mn = v.min().unwrap_or(-1);',
    '    let mx = v.max().unwrap_or(-1);',
    '    print(str(mn) + "," + str(mx));',
    '    let mut s: Vec[i64] = [3, 1, 2];',
    '    s.sort();',
    '    print(str(s[0]) + "," + str(s[1]) + "," + str(s[2]));',
    '}',
    '',
  ].join('\n'));
  const wantReg143 = ['2,8', '2', '10', 'a-b-c', '2:2,3', '4,true,3', '1,4', '1,2,3'].join('\n') + '\n';
  const regRuns143 = run3_143(fReg143);
  check('v143.8:既有 Vec 方法回归:map/filter/fold/join/slice/clone/contains/index_of/min/max/sort 行为不变(新方法名不干扰既有分派);tree/VM/--no-wasm 逐字一致',
    same3_143(regRuns143, wantReg143), fmt3_143(regRuns143));

  // ---- 非 mut:调用后接收者/实参不变 ----
  const fImm143 = W143('immutable.ming', [
    'fn main() with io {',
    '    let v: Vec[i64] = [1, 2, 3, 4];',
    '    let o: Vec[i64] = [9, 8];',
    '    let _a = v.take(2);',
    '    let _b = v.skip(1);',
    '    let _c = v.enumerate();',
    '    let _d = v.zip(o);',
    '    print(str(v.len()) + ":" + str(v[0]) + "," + str(v[1]) + "," + str(v[2]) + "," + str(v[3]));',
    '    print(str(o.len()) + ":" + str(o[0]) + "," + str(o[1]));',
    '}',
    '',
  ].join('\n'));
  const wantImm143 = '4:1,2,3,4\n2:9,8\n';
  const immRuns143 = run3_143(fImm143);
  check('v143.9:四个方法均非 mut(不在 MUT_METHODS;非 mut 接收者可用,无需声明 mut):调用后接收者与 zip 实参长度/元素逐项不变;tree/VM/--no-wasm 逐字一致',
    same3_143(immRuns143, wantImm143), fmt3_143(immRuns143));

  // ---- 值语义:结果独立(真实结果绑定直接突变 + 内联链式临时值;另用进程内直接断言对象不共享) ----
  const fVal143b = W143('value_semantics2.ming', [
    'struct Pt {',
    '    x: i64,',
    '    y: i64,',
    '}',
    'fn main() with io {',
    '    let mut v: Vec[Vec[i64]] = [[1, 2], [3], [4, 5]];',
    '    let t = v.take(2);',
    '    let sk = v.skip(1);',
    '    let en = v.enumerate();',
    '    let z = v.zip([[9], [8], [7]]);',
    '    let z0 = z[0];',
    '    let (za, zb) = z0;',
    '    let en0 = en[0];',
    '    let (ei0, ev0) = en0;',
    '    let mut tk = v.take(1);',
    '    tk[0].push(66);',
    '    let mut skm = v.skip(1);',
    '    skm[0].push(77);',
    '    print(str(v[0].len()) + "," + str(v[1].len()) + "," + str(tk[0].len()) + "," + str(skm[0].len()));',
    '    v[0].push(55);',
    '    v[1].push(44);',
    '    print(str(t[0].len()) + "," + str(sk[0].len()) + "," + str(za.len()) + "," + str(zb.len()) + "," + str(ev0.len()));',
    '    v.skip(1)[0].push(33);',
    '    v.take(1)[0].push(22);',
    '    print(str(v[0].len()) + "," + str(v[1].len()));',
    '    let mut ps: Vec[Pt] = [Pt { x: 7, y: 1 }, Pt { x: 8, y: 2 }];',
    '    let mut pt = ps.take(1);',
    '    pt[0].x = 9;',
    '    print(str(ps[0].x) + "," + str(pt[0].x));',
    '    let mut psk = ps.skip(1);',
    '    psk[0].x = 10;',
    '    print(str(ps[1].x) + "," + str(psk[0].x));',
    '}',
    '',
  ].join('\n'));
  const wantVal143 = ['2,1,3,2', '2,1,2,1,2', '3,2', '7,9', '8,10'].join('\n') + '\n';
  const valRuns143 = run3_143(fVal143b);
  // 进程内直接断言:四方法返回的元素对象与接收者/实参不共享(不被 let 绑定拷贝掩盖);
  // 直接突变结果元素后源元素不变(含 zip/enumerate 的元组内元素)。
  const { Interp: I143, V: V143 } = await import('../src/interp.js');
  const it143 = new I143({ entry: {} }, {});
  const callVec143 = (recv, name, args) => it143.vecMethodImpl(recv, name, args, null).next().value;
  const nums143 = (...xs) => V143.vec(xs.map((x) => V143.int(BigInt(x))));
  const rTake143 = V143.vec([nums143(1, 2), nums143(3)]);
  const resTake143 = callVec143(rTake143, 'take', [V143.int(1n)]);
  const takeShared143 = resTake143.a[0] === rTake143.a[0];
  resTake143.a[0].a.push(V143.int(77n));
  const rSkip143 = V143.vec([nums143(1, 2), nums143(3), nums143(4, 5)]);
  const resSkip143 = callVec143(rSkip143, 'skip', [V143.int(1n)]);
  const skipShared143 = resSkip143.a[0] === rSkip143.a[1];
  resSkip143.a[0].a.push(V143.int(88n));
  const rA143 = V143.vec([nums143(1), nums143(2)]);
  const rB143 = V143.vec([nums143(3), nums143(4)]);
  const resZip143 = callVec143(rA143, 'zip', [rB143]);
  const zipShared143 = resZip143.a[0].a[0] === rA143.a[0] || resZip143.a[0].a[1] === rB143.a[0];
  resZip143.a[0].a[0].a.push(V143.int(99n));
  resZip143.a[0].a[1].a.push(V143.int(98n));
  const resEnum143 = callVec143(rA143, 'enumerate', []);
  const enumShared143 = resEnum143.a[0].a[1] === rA143.a[0];
  const enumIdx143 = Number(resEnum143.a[0].a[0].v);
  resEnum143.a[0].a[1].a.push(V143.int(97n));
  const deepCopyIndep143 = !takeShared143 && rTake143.a[0].a.length === 2
    && !skipShared143 && rSkip143.a[1].a.length === 1
    && !zipShared143 && rA143.a[0].a.length === 1 && rB143.a[0].a.length === 1
    && !enumShared143 && enumIdx143 === 0 && rA143.a[0].a.length === 1;
  check('v143.10:值语义/深拷贝隔离:真实结果绑定直接突变(take 的嵌套元素/struct 字段、skip 的嵌套元素/struct 字段)不影响源;修改原 v 不影响先前结果;内联链式临时值 v.skip(1)[0].push / v.take(1)[0].push 不写穿源;进程内直接断言四方法结果元素与接收者/实参互不共享对象(take/skip/zip/enumerate 元组内元素均独立);tree/VM/--no-wasm 逐字一致',
    same3_143(valRuns143, wantVal143) && deepCopyIndep143,
    `${fmt3_143(valRuns143)} || deepCopyIndep=${deepCopyIndep143} shared=${takeShared143}/${skipShared143}/${zipShared143}/${enumShared143}`);

  // ---- 诊断:类型错 M3002 / arity M3005(既有码,不新增) ----
  const fDiag143 = W143('diag.ming', [
    'fn main() with io {',
    '    let v: Vec[i64] = [1, 2, 3];',
    '    let _a = v.take("x");',
    '    let _b = v.take(1.5);',
    '    let _c = v.skip("y");',
    '    let _d = v.zip(1);',
    '    let _e = v.zip("s");',
    '    let _f = v.take();',
    '    let _g = v.take(1, 2);',
    '    let _h = v.skip();',
    '    let _i = v.enumerate(1);',
    '    let _j = v.zip();',
    '    let _k = v.zip([1], [2]);',
    '    print("x");',
    '}',
    '',
  ].join('\n'));
  const diagR143 = runMing(['check', fDiag143]);
  const codes143 = (diagR143.stderr.match(/error M\d{4}/g) || []).map((s) => s.slice(6));
  const countCode143 = (c) => codes143.filter((x) => x === c).length;
  // reviewer MAJOR 回归:zip 结果中的 Untrusted 元素进净槽仍被拒(M3049 不洗白)。
  const fTaint143 = W143('taint_zip.ming', [
    'fn main() with io {',
    '    let a: Vec[Untrusted[str]] = [std.unstr.mark("a")];',
    '    let b: Vec[i64] = [1];',
    '    let _z1: Vec[(i64, str)] = b.zip(a);',
    '    let z2 = b.zip(a);',
    '    let _bad: Vec[(i64, str)] = z2;',
    '    for (n, s) in z2 {',
    '        let clean: str = s;',
    '        print(clean);',
    '    }',
    '    print("x");',
    '}',
    '',
  ].join('\n'));
  const taintR143 = runMing(['check', fTaint143]);
  const taintCodes143 = (taintR143.stderr.match(/error M\d{4}/g) || []).map((s) => s.slice(6));
  check('v143.11:四个方法的 check 诊断复用既有码(不新增):n 非 i64 → M3002(take str/f64、skip str);zip 非 Vec 实参 → M3002(i64/str);arity 错 → M3005(take 0/2、skip 0、enumerate 1、zip 0/2);共 5×M3002 + 6×M3005、无其它 error 码;zip 结果中的 Untrusted 元素进净槽仍 M3049(b.zip(a) 整体给 Vec[(i64,str)]、z2 给 Vec[(i64,str)]、解构元素给净 str 槽共 3 处,无其它 error 码)',
    diagR143.code === 1 && codes143.length === 11 && countCode143('M3002') === 5 && countCode143('M3005') === 6
    && taintR143.code === 1 && taintCodes143.length === 3 && taintCodes143.every((c) => c === 'M3049'),
    `code=${diagR143.code} codes=${JSON.stringify(codes143)} err=${diagR143.stderr.slice(0, 300)} || taint=${taintR143.code} codes=${JSON.stringify(taintCodes143)}`);

  // ---- 未知方法 M3015:方法表含新名字,nearest 建议生效 ----
  const fNear143 = W143('near.ming', [
    'fn main() with io {',
    '    let v: Vec[i64] = [1];',
    '    let _x = v.tak(1);',
    '    print("x");',
    '}',
    '',
  ].join('\n'));
  const nearR143 = runMing(['check', fNear143]);
  check('v143.12:未知 Vec 方法仍报 M3015 且方法表含 4 个新名字(提示列表 take, skip, enumerate, zip),nearest 建议 "take"(v.tak);不回归既有 unknown-method 口径',
    nearR143.code === 1 && nearR143.stderr.includes('M3015')
    && nearR143.stderr.includes('最接近的方法是 "take"')
    && nearR143.stderr.includes('take, skip, enumerate, zip'),
    `code=${nearR143.code} err=${nearR143.stderr.slice(0, 400)}`);

  // ---- 计费 §6.5:--mem-report 输出元素数(调用点 span;空结果 0) ----
  const fChg143 = W143('chg.ming', [
    'fn main() with io {',
    '    let v: Vec[i64] = [1, 2, 3, 4];',
    '    let _a = v.take(2);',
    '    let _b = v.skip(1);',
    '    let _c = v.enumerate();',
    '    let _d = v.zip([9, 8]);',
    '    print("ok");',
    '}',
    '',
  ].join('\n'));
  const chgRuns143 = [
    runMing(['run', fChg143, '--mem-report', '--json']),
    runMing(['run', fChg143, '--mem-report', '--json', '--no-wasm']),
    runMing(['run', fChg143, '--mem-report', '--json', '--tree']),
  ];
  const chgReps143 = chgRuns143.map((r) => { try { return JSON.parse(r.stderr); } catch { return null; } });
  const chgOk143 = chgRuns143.every((r, i) => {
    const rep = chgReps143[i];
    return r.code === 0 && !!rep && rep.total === 17 && rep.events === 6
      && site143(rep, 2, 23)?.alloc === 4 // Vec 字面量
      && site143(rep, 3, 20)?.alloc === 2 // take(2)
      && site143(rep, 4, 20)?.alloc === 3 // skip(1)
      && site143(rep, 5, 25)?.alloc === 4 // enumerate()
      && site143(rep, 6, 19)?.alloc === 2 // zip 输出(2)
      && site143(rep, 6, 20)?.alloc === 2; // zip 实参字面量 [9, 8]
  });
  check('v143.13:计费 --mem-report(VM/--no-wasm/tree 数值一致):take(2)=2、skip(1)=3、enumerate()=4、zip=min(4,2)=2,各计在调用点 span(3:20/4:20/5:25/6:19);输入字面量另计;total=17、events=6',
    chgOk143, JSON.stringify(chgReps143.map((rep) => rep && { total: rep.total, events: rep.events, sites: rep.sites.map((s) => `${s.line}:${s.col}=${s.alloc}`) })).slice(0, 900));

  const fChgEmpty143 = W143('chg_empty.ming', [
    'fn main() with io {',
    '    let v: Vec[i64] = [1, 2, 3];',
    '    let _a = v.take(0);',
    '    let _b = v.skip(99);',
    '    let e: Vec[i64] = [];',
    '    let _c = e.enumerate();',
    '    let _d = v.zip(e);',
    '    print("ok");',
    '}',
    '',
  ].join('\n'));
  const chgEmptyRuns143 = [
    runMing(['run', fChgEmpty143, '--mem-report', '--json']),
    runMing(['run', fChgEmpty143, '--mem-report', '--json', '--tree']),
  ];
  const chgEmptyReps143 = chgEmptyRuns143.map((r) => { try { return JSON.parse(r.stderr); } catch { return null; } });
  const chgEmptyOk143 = chgEmptyRuns143.every((r, i) => {
    const rep = chgEmptyReps143[i];
    return r.code === 0 && !!rep && rep.total === 3 && rep.events === 1
      && site143(rep, 2, 23)?.alloc === 3
      && !(rep.sites ?? []).some((s) => s.line >= 3);
  });
  check('v143.14:空结果计费 0:take(0)/skip(99)/空 Vec.enumerate()/zip(空 Vec) 不产生计费事件(空接收者不报 event);仅 Vec 字面量 3 计费(total=3、events=1,3 行起无 site);VM/tree 一致',
    chgEmptyOk143, JSON.stringify(chgEmptyReps143.map((rep) => rep && { total: rep.total, events: rep.events, sites: rep.sites.map((s) => `${s.line}:${s.col}=${s.alloc}`) })).slice(0, 600));

  // ---- --max-alloc 超限 M4011:位置 = 调用点 span(VM/tree 逐字) ----
  const limFiles143 = [
    ['take', ['fn main() with io {', '    let v: Vec[i64] = [1, 2, 3, 4];', '    let _a = v.take(2);', '    print("ok");', '}', ''].join('\n'), '5', 6, 3, 20],
    ['skip', ['fn main() with io {', '    let v: Vec[i64] = [1, 2, 3];', '    let _b = v.skip(1);', '    print("ok");', '}', ''].join('\n'), '4', 5, 3, 20],
    ['enumerate', ['fn main() with io {', '    let v: Vec[i64] = [1, 2];', '    let _c = v.enumerate();', '    print("ok");', '}', ''].join('\n'), '3', 4, 3, 25],
    ['zip', ['fn main() with io {', '    let v: Vec[i64] = [1, 2, 3];', '    let _d = v.zip([9]);', '    print("ok");', '}', ''].join('\n'), '4', 5, 3, 19],
  ];
  const limDetails143 = [];
  let limOk143 = true;
  for (const [name, src, lim, cumulative, line, col] of limFiles143) {
    const p = W143(`lim_${name}.ming`, src);
    for (const eng of [[], ['--tree']]) {
      const r = runMing(['run', p, '--max-alloc', lim, '--json', ...eng]);
      let j = null; try { j = JSON.parse(r.stdout); } catch { /* 断言报错 */ }
      const d = j?.diagnostics?.[0];
      const ok = r.code === 101 && !!j && j.ok === false && !!d && d.code === 'M4011'
        && d.line === line && d.col === col
        && d.message.includes(`累计分配 ${cumulative} 超过上限 ${lim}`);
      if (!ok) { limOk143 = false; limDetails143.push(`${name}/${eng.join('') || 'vm'}:${r.code}:${JSON.stringify(d && { line: d.line, col: d.col, msg: d.message })}`); }
    }
  }
  check('v143.15:计费超限 --max-alloc → M4011 exit 101,位置 = 调用点 span:take 6>5@3:20、skip 5>4@3:20、enumerate 4>3@3:25、zip 5>4@3:19(zip 实参字面量先计,输出再计);VM 与 tree 消息/位置逐字一致',
    limOk143, limDetails143.join(' | ').slice(0, 700));

  // ---- --strict-wasm:两种 helper 形态 + main(带 io)直调 ----
  const strictA143 = [
    ['probe_take', 'let w = v.take(2);', '3'],
    ['probe_skip', 'let w = v.skip(1);', '3'],
    ['probe_enum', 'let w = v.enumerate();', '4'],
    ['probe_zip', 'let w = v.zip([9, 8]);', '3'],
  ].map(([fn, stmt, want]) => {
    const src = [
      `fn ${fn}(a: i64) -> i64 {`,
      '    let v: Vec[i64] = [1, 2, 3];',
      `    ${stmt}`,
      '    return a + w.len();',
      '}',
      `fn main() with io { print(str(${fn}(1))); }`,
      '',
    ].join('\n');
    const p = W143(`strict_a_${fn}.ming`, src);
    const rs = runMing(['run', p, '--strict-wasm']);
    const rp = runMing(['run', p]);
    const rt = runMing(['run', p, '--tree']);
    const rn = runMing(['run', p, '--no-wasm']);
    const ok = rs.code === 2 && rs.stderr.includes('strict-wasm:')
      && rs.stderr.includes('非直接调用') && rs.stderr.includes(fn)
      && rp.code === 0 && rp.stdout === want + '\n'
      && rt.code === 0 && rt.stdout === want + '\n'
      && rn.code === 0 && rn.stdout === want + '\n';
    return `${fn}:${ok}:${rs.code}:${rp.code}:${JSON.stringify(rp.stdout)}`;
  });
  check('v143.16:--strict-wasm 形态 a(可资格数值签名 fn probe_take/probe_skip/probe_enum/probe_zip(i64)->i64 分别内含 Vec.take/skip/enumerate/zip)→ 四者均 emit 期非直接调用回落 exit 2、stderr 点名对应 probe;非 strict/tree/--no-wasm 正常一致(输出 3/3/4/3)',
    strictA143.every((s) => s.split(':')[1] === 'true'), strictA143.join(' | '));
  const fStrictB143 = W143('strict_b.ming', [
    'fn probe_bytes(b: Vec[u8]) -> i64 {',
    '    let c = b.take(2);',
    '    return c.len();',
    '}',
    'fn main() with io { print(str(probe_bytes([1u8, 2u8, 3u8]))); }',
    '',
  ].join('\n'));
  const strictB143 = runMing(['run', fStrictB143, '--strict-wasm', '--json']);
  let jB143 = null; try { jB143 = JSON.parse(strictB143.stdout); } catch { /* 断言报错 */ }
  check('v143.17:--strict-wasm 形态 b(shape 级不资格 fn probe_bytes(Vec[u8])->i64;Vec[u8] 不在 wasm numOkElem)→ wasm_status:"none"、strict exit 0(不是回落),输出 2',
    strictB143.code === 0 && !!jB143 && jB143.ok === true && jB143.wasm_status === 'none' && jB143.stdout === '2\n',
    `code=${strictB143.code} status=${jB143?.wasm_status} out=${JSON.stringify(jB143?.stdout)} err=${JSON.stringify(strictB143.stderr.slice(0, 120))}`);
  const fStrictC143 = W143('strict_c.ming', [
    'fn main() with io {',
    '    let v: Vec[i64] = [1, 2, 3];',
    '    let a = v.take(2);',
    '    let b = v.skip(1);',
    '    let c = v.enumerate();',
    '    let d = v.zip([9, 8]);',
    '    print(str(a.len()) + "," + str(b.len()) + "," + str(c.len()) + "," + str(d.len()));',
    '}',
    '',
  ].join('\n'));
  const strictC143 = runMing(['run', fStrictC143, '--strict-wasm', '--json']);
  let jC143 = null; try { jC143 = JSON.parse(strictC143.stdout); } catch { /* 断言报错 */ }
  check('v143.18:main 带 io 直接调用四个方法:--strict-wasm exit 0、wasm_status:"none"(不因新方法报错),输出 2,2,3,2',
    strictC143.code === 0 && !!jC143 && jC143.ok === true && jC143.wasm_status === 'none' && jC143.stdout === '2,2,3,2\n',
    `code=${strictC143.code} status=${jC143?.wasm_status} out=${JSON.stringify(jC143?.stdout)} err=${JSON.stringify(strictC143.stderr.slice(0, 120))}`);

  // ---- ming cc --emit-c:C1 fail-closed(既有口径,不写 C 发射) ----
  const ccForms143 = [
    ['take_let', ['fn main() with io {', '    let v: Vec[i64] = [1, 2, 3];', '    let w = v.take(2);', '    print(str(w.len()));', '}', ''].join('\n')],
    ['skip_let', ['fn main() with io {', '    let v: Vec[i64] = [1, 2, 3];', '    let w = v.skip(1);', '    print(str(w.len()));', '}', ''].join('\n')],
    ['enumerate_let', ['fn main() with io {', '    let v: Vec[i64] = [1, 2, 3];', '    let w = v.enumerate();', '    print(str(w.len()));', '}', ''].join('\n')],
    ['zip_let', ['fn main() with io {', '    let v: Vec[i64] = [1, 2, 3];', '    let w = v.zip([9, 8]);', '    print(str(w.len()));', '}', ''].join('\n')],
    ['take_chain', ['fn main() with io {', '    let v: Vec[i64] = [1, 2, 3];', '    print(str(v.take(2).len()));', '}', ''].join('\n')],
  ].map(([name, src]) => {
    const p = W143(`cc_${name}.ming`, src);
    const r = runMing(['cc', p, '--emit-c']);
    return `${name}:${r.code}:${r.stderr.includes('C1 不支持')}:${r.stdout === ''}`;
  });
  check('v143.19:ming cc --emit-c 对 Vec.take/skip/enumerate/zip 四方法(let 绑定形态)及 take 链式打印形态均 exit 1、stderr 含 "C1 不支持"、stdout 不产 C 产物(fail-closed;按既有 C1 口径,不改 cbackend)',
    ccForms143.every((s) => s.endsWith(':1:true:true')), ccForms143.join(' | '));

  // ---- AOT:ming build + node dist/ming-app.mjs 与 tree 逐字一致 ----
  const proj143 = path.join(v143, 'aot');
  fs.mkdirSync(proj143, { recursive: true });
  fs.writeFileSync(path.join(proj143, 'ming.toml'), '[project]\nname = "t5aot"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
  const aotSrc143 = [
    'struct Pt {',
    '    x: i64,',
    '    y: i64,',
    '}',
    'fn main() with io {',
    '    let v: Vec[i64] = [10, 20, 30];',
    '    let a = v.take(2);',
    '    let b = v.skip(1);',
    '    let c = v.enumerate();',
    '    let d = v.zip(["a", "b"]);',
    '    print(str(a.len()) + ":" + str(a[0]) + "," + str(a[1]));',
    '    print(str(b.len()) + ":" + str(b[0]) + "," + str(b[1]));',
    '    for (i, x) in c { print("E" + str(i) + "=" + str(x)); }',
    '    for (n, s) in d { print("Z" + str(n) + "=" + s); }',
    '    let ps: Vec[Pt] = [Pt { x: 1, y: 2 }, Pt { x: 3, y: 4 }];',
    '    let q = ps.take(1);',
    '    print(str(q[0].x) + "," + str(q[0].y));',
    '}',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(proj143, 'main.ming'), aotSrc143, 'utf8');
  const b143 = spawnT(process.execPath, [MING, 'build'], { cwd: proj143, timeout: 60000 });
  const dist143 = path.join(proj143, 'dist', 'ming-app.mjs');
  const rDist143 = (b143.code === 0 && fs.existsSync(dist143))
    ? spawnT(process.execPath, [dist143], { cwd: proj143, timeout: 60000 })
    : { code: -1, stdout: '', stderr: (b143.stderr ?? '') + '(build failed)' };
  const aotTree143 = runMing(['run', path.join(proj143, 'main.ming'), '--tree']);
  const aotWant143 = [
    '2:10,20', '2:20,30',
    'E0=10', 'E1=20', 'E2=30',
    'Z10=a', 'Z20=b',
    '1,2',
  ].join('\n') + '\n';
  check('v143.20:AOT:ming build 成功 + node dist/ming-app.mjs 输出与 tree 逐字一致(四个方法在 VM callMethod 实现,落字节码产物);嵌套 struct 元素同验',
    b143.code === 0 && rDist143.code === 0 && rDist143.stdout === aotWant143
    && aotTree143.code === 0 && aotTree143.stdout === aotWant143,
    `build=${b143.code}/${JSON.stringify(b143.stderr.slice(0, 120))} dist=${rDist143.code}:${JSON.stringify(rDist143.stdout)} tree=${aotTree143.code}:${JSON.stringify(aotTree143.stdout)}`);

  // ---- ming api 不受影响:24 模块/142 函数/19 override;无 std.iter;Vec 方法不进 STD_MODULES ----
  const a143 = runMing(['api', '--json']);
  let jA143 = null; try { jA143 = JSON.parse(a143.stdout); } catch { /* 断言报错 */ }
  const mods143 = Array.isArray(jA143?.modules) ? jA143.modules : [];
  const totalFns143 = mods143.reduce((sum, m) => sum + (m.functions ?? 0), 0);
  const { STD_MODULES: SM143 } = await import('../src/checker.js');
  const { STD_SIG_OVERRIDES: OV143 } = await import('../src/stdmeta.js');
  const ovCount143 = Object.values(OV143).reduce((a, o) => a + Object.keys(o).length, 0);
  const vecMethodNames143 = ['take', 'skip', 'enumerate', 'zip'];
  const vecMethodsInStd143 = Object.values(SM143 ?? {}).some((m) => (m.fns ?? []).some((f) => vecMethodNames143.includes(f.name)));
  check('v143.21:ming api 不受影响:模块数 24、函数总数 142、STD_SIG_OVERRIDES 19(计数不变);无 std.iter 模块;Vec 的 take/skip/enumerate/zip 不进入 STD_MODULES(不是 std 函数)',
    a143.code === 0 && !!jA143 && jA143.ok === true && mods143.length === 24 && totalFns143 === 142
    && !mods143.some((m) => m.name === 'iter') && ovCount143 === 19 && !vecMethodsInStd143,
    `code=${a143.code} mods=${mods143.length} fns=${totalFns143} ov=${ovCount143} iter=${mods143.some((m) => m.name === 'iter')} vecInStd=${vecMethodsInStd143}`);

  // ---- 工具面:explain 对 Vec 方法仍 unresolved(不假冒 std);LSP 本地 Vec 方法补全为空(不承诺未实现) ----
  const fExp143 = W143('explain.ming', [
    'fn main() with io {',
    '    let v: Vec[i64] = [1, 2, 3];',
    '    let w = v.take(2);',
    '    print(str(w.len()));',
    '}',
    '',
  ].join('\n'));
  const expR143 = runMing(['explain', `${fExp143}:3`, '--json']);
  let jExp143 = null; try { jExp143 = JSON.parse(expR143.stdout); } catch { /* 断言报错 */ }
  const lspSrc143 = ['fn main() with io {', '    let v: Vec[i64] = [1, 2, 3];', '    v.', '}', ''].join('\n');
  const lspFile143 = W143('lsp.ming', lspSrc143);
  const lspR143 = completionFor(lspFile143, lspSrc143, 2, 6);
  check('v143.22:工具面边界:ming explain 对 v.take 调用点仍 kind=unresolved(note 说明方法/成员不在静态元数据范围,不假冒 std);LSP 本地 Vec 值的方法补全仍为空列表(不新增内置方法补全,与 ADR-036 T5 现状一致;既有补全/hover 回归由 §62/§137/§140 覆盖)',
    expR143.code === 0 && !!jExp143 && jExp143.ok === true && jExp143.found === true
    && jExp143.kind === 'unresolved' && jExp143.callee === 'v.take'
    && typeof jExp143.note === 'string' && jExp143.note.includes('不在静态元数据范围')
    && !!lspR143 && Array.isArray(lspR143.items) && lspR143.items.length === 0,
    `explain=${JSON.stringify(jExp143).slice(0, 300)} lsp=${JSON.stringify(lspR143)}`);

  try { fs.rmSync(v143, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

