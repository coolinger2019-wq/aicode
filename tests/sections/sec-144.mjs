secBegin('144');
{
  // 144. ADR-036 Wave 2 B3 T2 Option C(collections):Vec 最大堆 heap_* / Vec[u8] 位操作 bit_* / Set-on-Map 文档化
  const v144 = path.join(TMP, 'v144');
  fs.mkdirSync(v144, { recursive: true });
  const W144 = (name, src) => {
    const f = path.join(v144, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, src, 'utf8');
    return f;
  };
  const run3_144 = (p, extra = []) => {
    const runs = [];
    for (const fl of ['', '--no-wasm', '--tree']) {
      runs.push(runMing(fl ? ['run', p, ...extra, fl] : ['run', p, ...extra]));
    }
    return runs;
  };
  const same3_144 = (runs, want) => runs.every((r) => r.code === 0 && r.stdout === want);
  const fmt3_144 = (runs) => runs.map((r) => `${r.code}:${JSON.stringify(r.stdout)}/${JSON.stringify((r.stderr ?? '').slice(0, 100))}`).join(' | ');
  const site144 = (rep, line, col) => (rep?.sites ?? []).find((s) => s.line === line && s.col === col);

  // ---- 最大堆基础:空堆 peek/pop → None;push/peek/pop;负数/重复/0 ----
  const fHeapBasic144 = W144('heap_basic.ming', [
    'fn main() with io {',
    '    let mut h: Vec[i64] = [];',
    '    let e0 = h.heap_pop();',
    '    let e1 = h.heap_peek();',
    '    print(match e0 { Some(x) => str(x), None => "none" } + "," + match e1 { Some(x) => str(x), None => "none" });',
    '    h.heap_push(-5);',
    '    h.heap_push(10);',
    '    h.heap_push(3);',
    '    h.heap_push(3);',
    '    h.heap_push(7);',
    '    h.heap_push(0);',
    '    print(str(h.len()) + ":" + str(h.heap_peek().unwrap_or(-999)) + ":" + str(h.heap_pop().unwrap_or(-999)));',
    '    let mut out = "";',
    '    loop { match h.heap_pop() { Some(x) => { out = out + str(x) + ","; } None => { break; } } }',
    '    print(out);',
    '    let tail = h.heap_pop();',
    '    let tail2 = h.heap_peek();',
    '    print(match tail { Some(x) => str(x), None => "N" } + "," + match tail2 { Some(x) => str(x), None => "N" } + "," + str(h.len()));',
    '}',
    '',
  ].join('\n'));
  const wantHeapBasic144 = ['none,none', '6:10:10', '7,3,3,0,-5,', 'N,N,0'].join('\n') + '\n';
  const heapBasicRuns144 = run3_144(fHeapBasic144);
  check('v144.1:最大堆基础:空 Vec 的 heap_peek()/heap_pop() → None;heap_push 负数/0/重复值后 len=6、peek=10、pop=10;其余 pop 非增序列 7,3,3,0,-5(重复值保留多次);排空后 pop/peek → None;tree/VM/--no-wasm 逐字一致',
    same3_144(heapBasicRuns144, wantHeapBasic144), fmt3_144(heapBasicRuns144));

  // ---- 确定性随机序列与 JS 参考堆对拍(固定种子 LCG;穿插 push/pop,每步 peek/pop/len 断言) ----
  let seed144 = 144036;
  const next144 = () => { seed144 = (Math.imul(seed144, 1103515245) + 12345) & 0x7fffffff; return seed144; };
  const vals144 = Array.from({ length: 40 }, () => (next144() % 41) - 20);
  const ref144 = [];
  const popSeq144 = [];
  const expLines144 = [];
  const srcHeapRef144 = ['fn main() with io {', '    let mut h: Vec[i64] = [];'];
  const pushRef144 = (x) => { srcHeapRef144.push(`    h.heap_push(${x});`); ref144.push(x); };
  const popRef144 = () => {
    ref144.sort((a, b) => b - a);
    const pk = ref144[0];
    const pv = ref144.shift();
    popSeq144.push(pv);
    expLines144.push(`${pk}:${pv}:${ref144.length}`);
    srcHeapRef144.push('    print(str(h.heap_peek().unwrap_or(-9999)) + ":" + str(h.heap_pop().unwrap_or(-9999)) + ":" + str(h.len()));');
  };
  for (const x of vals144.slice(0, 24)) pushRef144(x);
  for (let i = 0; i < 10; i++) popRef144();
  for (const x of vals144.slice(24)) pushRef144(x);
  while (ref144.length > 0) popRef144();
  expLines144.push('N:0');
  srcHeapRef144.push('    let z = h.heap_pop();');
  srcHeapRef144.push('    print(match z { Some(x) => str(x), None => "N" } + ":" + str(h.len()));');
  srcHeapRef144.push('}', '');
  const fHeapRef144 = W144('heap_ref.ming', srcHeapRef144.join('\n'));
  const heapRefRuns144 = run3_144(fHeapRef144);
  const wantHeapRef144 = expLines144.join('\n') + '\n';
  const nonIncreasing144 = popSeq144.slice(0, 10).every((x, i) => i === 0 || popSeq144[i - 1] >= x)
    && popSeq144.slice(10).every((x, i, arr) => i === 0 || arr[i - 1] >= x);
  check('v144.2:最大堆与 JS 参考堆对拍(固定种子 144036 LCG 生成 40 个 [-20,20] 值,含重复):先 push 24 个、pop 10 个并逐次核对 peek/pop/len,再 push 16 个、pop 至空再 pop → None;实际输出与参考堆逐行一致且两段弹出序列各自非增;tree/VM/--no-wasm 逐字一致',
    same3_144(heapRefRuns144, wantHeapRef144) && nonIncreasing144,
    `${fmt3_144(heapRefRuns144)} || nonInc=${nonIncreasing144} ref=${JSON.stringify(popSeq144.slice(0, 8))}`);

  // ---- float / str 最大堆、heapify 对乱序 Vec、幂等、空 heapify、u8 窄整数元素 ----
  const fHeapKinds144 = W144('heap_kinds.ming', [
    'fn main() with io {',
    '    let mut fs: Vec[f64] = [1.5, -2.5, 3.0, 3.0, 0.25, 0.0];',
    '    fs.heapify();',
    '    fs.heapify();',
    '    let mut out = "";',
    '    loop { match fs.heap_pop() { Some(x) => { out = out + str(x) + ","; } None => { break; } } }',
    '    print(out);',
    '    let mut ss: Vec[str] = ["banana", "apple", "zebra", "apple", "Zoo", "aa"];',
    '    ss.heapify();',
    '    let mut so = "";',
    '    for i in 0..6 { match ss.heap_pop() { Some(x) => { so = so + x + ","; } None => { so = so + "N"; } } }',
    '    print(so);',
    '    let mut ints: Vec[i64] = [5, 1, 9, 9, -3, 7, 0, 1];',
    '    ints.heapify();',
    '    let mut io2 = "";',
    '    loop { match ints.heap_pop() { Some(x) => { io2 = io2 + str(x) + ","; } None => { break; } } }',
    '    print(io2);',
    '    let mut idem: Vec[i64] = [7, 4, 5, 1, 3];',
    '    idem.heapify();',
    '    let before = idem.clone();',
    '    idem.heapify();',
    '    let mut eq = true;',
    '    for i in 0..idem.len() { if idem[i] != before[i] { eq = false; } }',
    '    print(str(eq) + ":" + str(idem.len()) + ":" + str(idem.heap_peek().unwrap_or(-1)));',
    '    let mut empty: Vec[i64] = [];',
    '    empty.heapify();',
    '    print(str(empty.heap_pop() == None) + "," + str(empty.heap_peek() == None) + "," + str(empty.len()));',
    '    let mut u8s: Vec[u8] = [3u8, 1u8, 2u8];',
    '    u8s.heapify();',
    '    print(str(u8s.heap_pop().unwrap_or(0u8)) + "," + str(u8s.heap_pop().unwrap_or(0u8)) + "," + str(u8s.heap_pop().unwrap_or(0u8)));',
    '}',
    '',
  ].join('\n'));
  const wantHeapKinds144 = [
    '3.0,3.0,1.5,0.25,0.0,-2.5,',
    'zebra,banana,apple,apple,aa,Zoo,',
    '9,9,7,5,1,1,0,-3,',
    'true:5:7',
    'true,true,0',
    '3,2,1',
  ].join('\n') + '\n';
  const heapKindsRuns144 = run3_144(fHeapKinds144);
  check('v144.3:最大堆对 float/str/int 三类元素均成立(数值按 </>、str 按码元字典序:Zoo < aa < apple < banana < zebra);heapify 对乱序 Vec 后 pop 序列 == 降序排序;已为堆时再次 heapify 幂等(逐元素相同且 len/peek 不变);空 Vec heapify 无事;Vec[u8] 整数元素同样支持;tree/VM/--no-wasm 逐字一致',
    same3_144(heapKindsRuns144, wantHeapKinds144), fmt3_144(heapKindsRuns144));

  // ---- mut 方法原地语义 + 值语义(绑定副本/传参副本隔离) ----
  const fHeapVal144 = W144('heap_value.ming', [
    'fn addone(mut h: Vec[i64]) -> i64 {',
    '    h.heap_push(100);',
    '    return h.heap_peek().unwrap_or(-1);',
    '}',
    'fn drain(mut h: Vec[i64]) -> i64 {',
    '    let mut n = 0;',
    '    loop { match h.heap_pop() { Some(_) => { n += 1; } None => { break; } } }',
    '    return n;',
    '}',
    'fn main() with io {',
    '    let mut a: Vec[i64] = [3, 1, 2];',
    '    let b = a;',
    '    a.heap_push(9);',
    '    a.heapify();',
    '    print(str(a.len()) + ":" + str(a.heap_peek().unwrap_or(-1)) + "|" + str(b.len()) + ":" + str(b[0]) + "," + str(b[1]) + "," + str(b[2]));',
    '    let r = addone(a);',
    '    print(str(r) + ":" + str(a.len()) + ":" + str(a.heap_peek().unwrap_or(-1)));',
    '    let c = a;',
    '    let n1 = drain(a);',
    '    print(str(n1) + ":" + str(a.len()) + ":" + str(c.len()) + ":" + str(c.heap_peek().unwrap_or(-1)));',
    '}',
    '',
  ].join('\n'));
  const wantHeapVal144 = ['4:9|3:3,1,2', '100:4:9', '4:4:4:9'].join('\n') + '\n';
  const heapValRuns144 = run3_144(fHeapVal144);
  check('v144.4:最大堆 mut 语义与值语义:heap_push/heapify 原地修改 mut 接收者(len 3→4、peek=9),先前 let 副本 b 仍为 [3,1,2];mut 形参内 heap_push/heap_pop 只改形参副本、不写穿调用方(返回 100 后 a 仍 len4/peek9;drain 排出副本 4 个元素后调用方 a 仍 len4,先前副本 c 仍 len4/peek9);tree/VM/--no-wasm 逐字一致',
    same3_144(heapValRuns144, wantHeapVal144), fmt3_144(heapValRuns144));

  // ---- 元素类型限制:正例 Vec[i64]/Vec[f64]/Vec[str] OK;Vec[bool]/Vec[Pt]/Vec[Vec[i64]]/Vec[Result] → M3008 ----
  const fHeapOk144 = W144('heap_type_ok.ming', [
    'fn main() with io {',
    '    let mut a: Vec[i64] = [2, 1];',
    '    a.heap_push(3); let _a1 = a.heap_pop(); let _a2 = a.heap_peek(); a.heapify();',
    '    let mut b: Vec[f64] = [2.0, 1.0];',
    '    b.heap_push(3.0); let _b1 = b.heap_pop(); let _b2 = b.heap_peek(); b.heapify();',
    '    let mut c: Vec[str] = ["b", "a"];',
    '    c.heap_push("c"); let _c1 = c.heap_pop(); let _c2 = c.heap_peek(); c.heapify();',
    '    print("ok");',
    '}',
    '',
  ].join('\n'));
  const heapOkR144 = runMing(['check', fHeapOk144]);
  const fHeapBad144 = W144('heap_type_bad.ming', [
    'struct Pt { x: i64, }',
    'fn main() with io {',
    '    let mut b: Vec[bool] = [true];',
    '    b.heap_push(false);',
    '    let _p = b.heap_pop();',
    '    let _k = b.heap_peek();',
    '    b.heapify();',
    '    let mut ps: Vec[Pt] = [Pt { x: 1 }];',
    '    ps.heap_push(Pt { x: 2 });',
    '    let mut vs: Vec[Vec[i64]] = [[1]];',
    '    let _v = vs.heap_pop();',
    '    let rs: Vec[Result[i64, str]] = [Ok(1)];',
    '    let _r = rs.heap_peek();',
    '    print("x");',
    '}',
    '',
  ].join('\n'));
  const heapBadR144 = runMing(['check', fHeapBad144]);
  const heapBadCodes144 = (heapBadR144.stderr.match(/error M\d{4}/g) || []).map((s) => s.slice(6));
  check('v144.5:最大堆元素类型限制(与 .sort() 同口径):Vec[i64]/Vec[f64]/Vec[str] 上 heap_push/pop/peek/heapify 全部 check exit 0;Vec[bool](四方法)、Vec[Pt]、Vec[Vec[i64]]、Vec[Result[i64,str]] → 既有 M3008(消息含方法名/只支持元素为整数/浮点/str),共 7×M3008 且无其它 error 码',
    heapOkR144.code === 0 && heapBadR144.code === 1 && heapBadCodes144.length === 7
    && heapBadCodes144.every((c) => c === 'M3008')
    && ['heap_push', 'heap_pop', 'heap_peek', 'heapify'].every((m) => heapBadR144.stderr.includes('.' + m + '() 只支持元素为整数/浮点/str 的 Vec')),
    `ok=${heapOkR144.code} bad=${heapBadR144.code} codes=${JSON.stringify(heapBadCodes144)} err=${heapBadR144.stderr.slice(0, 500)}`);

  // ---- mut 接收者拒绝(M3004):heap_push/heap_pop/heapify/bit_set/bit_clear;非 mut 读方法允许 ----
  const fMutBad144 = W144('mut_bad.ming', [
    'fn main() with io {',
    '    let h: Vec[i64] = [3, 1, 2];',
    '    h.heap_push(4);',
    '    let _p = h.heap_pop();',
    '    h.heapify();',
    '    let b: Vec[u8] = [0u8];',
    '    b.bit_set(0);',
    '    b.bit_clear(0);',
    '    print("x");',
    '}',
    '',
  ].join('\n'));
  const mutBadR144 = runMing(['check', fMutBad144]);
  const mutBadCodes144 = (mutBadR144.stderr.match(/error M\d{4}/g) || []).map((s) => s.slice(6));
  const fMutOk144 = W144('mut_ok.ming', [
    'fn main() with io {',
    '    let h: Vec[i64] = [3, 2, 1];',
    '    let b: Vec[u8] = [0u8];',
    '    print(str(h.heap_peek().unwrap_or(-1)) + "," + str(b.bit_test(0)) + "," + str(b.bit_count()));',
    '}',
    '',
  ].join('\n'));
  const mutOkR144 = runMing(['run', fMutOk144]);
  check('v144.6:mut 接收者拒绝(既有 M3004):非 mut 的 h.heap_push/heap_pop/heapify 与 b.bit_set/bit_clear → 5×M3004(消息含各方法名与不是 mut 提示),无其它 error 码;只读方法 heap_peek/bit_test/bit_count 在非 mut 接收者上合法且运行输出 3,false,0',
    mutBadR144.code === 1 && mutBadCodes144.length === 5 && mutBadCodes144.every((c) => c === 'M3004')
    && ['heap_push', 'heap_pop', 'heapify', 'bit_set', 'bit_clear'].every((m) => mutBadR144.stderr.includes('.' + m + '() 会修改接收者'))
    && mutOkR144.code === 0 && mutOkR144.stdout === '3,false,0\n',
    `bad=${mutBadR144.code} codes=${JSON.stringify(mutBadCodes144)} || ok=${mutOkR144.code}:${JSON.stringify(mutOkR144.stdout)} err=${mutBadR144.stderr.slice(0, 420)}`);

  // ---- MUT_METHODS/METHOD_NAMES 登记 + arity M3005 / 实参类型 M3002 ----
  const { MUT_METHODS: MM144, METHOD_NAMES: MN144 } = await import('../src/checker.js');
  const mutSet144 = ['heap_push', 'heap_pop', 'heapify', 'bit_set', 'bit_clear'].every((n) => MM144.has(n))
    && ['heap_peek', 'bit_test', 'bit_count'].every((n) => !MM144.has(n));
  const namesSet144 = ['heap_push', 'heap_pop', 'heap_peek', 'heapify', 'bit_set', 'bit_clear', 'bit_test', 'bit_count'].every((n) => MN144.vec.includes(n));
  const fArity144 = W144('arity.ming', [
    'fn main() with io {',
    '    let mut h: Vec[i64] = [1, 2];',
    '    h.heap_push();',
    '    h.heap_push(1, 2);',
    '    h.heap_push("x");',
    '    let _a = h.heap_peek(1);',
    '    h.heapify(0);',
    '    let mut b: Vec[u8] = [0u8];',
    '    b.bit_set("x");',
    '    let _t = b.bit_test(1.5);',
    '    b.bit_set();',
    '    b.bit_clear(1, 2);',
    '    let _c = b.bit_count(1);',
    '    let _d = b.bit_test();',
    '    print("x");',
    '}',
    '',
  ].join('\n'));
  const arityR144 = runMing(['check', fArity144]);
  const arityCodes144 = (arityR144.stderr.match(/error M\d{4}/g) || []).map((s) => s.slice(6));
  const cnt144 = (c) => arityCodes144.filter((x) => x === c).length;
  check('v144.7:MUT_METHODS 登记:heap_push/heap_pop/heapify/bit_set/bit_clear ∈ MUT_METHODS,heap_peek/bit_test/bit_count ∉;METHOD_NAMES.vec 含全部 8 个新方法名;诊断复用既有码:arity 错 → 8×M3005(heap_push 0/2、heap_peek 1、heapify 1、bit_set 0、bit_clear 2、bit_count 1、bit_test 0),实参类型错 → 3×M3002(heap_push("x")、bit_set("x")、bit_test(1.5)),无其它 error 码',
    mutSet144 && namesSet144 && arityR144.code === 1 && arityCodes144.length === 11
    && cnt144('M3005') === 8 && cnt144('M3002') === 3
    && arityR144.stderr.includes('bit_set 的索引必须是 i64') && arityR144.stderr.includes('heap_push 的元素类型是'),
    `mut=${mutSet144} names=${namesSet144} codes=${JSON.stringify(arityCodes144)} err=${arityR144.stderr.slice(0, 480)}`);

  // ---- 未知方法 M3015:方法表含 8 个新名字,nearest 建议生效 ----
  const fNear144 = W144('near.ming', [
    'fn main() with io {',
    '    let b: Vec[u8] = [0u8];',
    '    let _x = b.bit_se(0);',
    '    print("x");',
    '}',
    '',
  ].join('\n'));
  const nearR144 = runMing(['check', fNear144]);
  check('v144.8:未知 Vec 方法仍报 M3015,方法表含 8 个新名字(提示列表 heap_push, heap_pop, heap_peek, heapify, bit_set, bit_clear, bit_test, bit_count),nearest 建议 "bit_set"(b.bit_se)',
    nearR144.code === 1 && nearR144.stderr.includes('M3015')
    && nearR144.stderr.includes('最接近的方法是 "bit_set"')
    && nearR144.stderr.includes('heap_push, heap_pop, heap_peek, heapify, bit_set, bit_clear, bit_test, bit_count'),
    `code=${nearR144.code} err=${nearR144.stderr.slice(0, 480)}`);

  // ---- 位操作基础:小端位序(bit 0 = LSB)、跨字节、清除、计数、len*8-1 边界、空 Vec count=0、非 mut 只读 ----
  const fBitBasic144 = W144('bit_basic.ming', [
    'fn main() with io {',
    '    let mut v: Vec[u8] = [0u8, 0u8];',
    '    v.bit_set(0);',
    '    v.bit_set(7);',
    '    v.bit_set(8);',
    '    print(str(v[0]) + "," + str(v[1]) + "," + str(v.bit_count()));',
    '    print(str(v.bit_test(0)) + "," + str(v.bit_test(1)) + "," + str(v.bit_test(7)) + "," + str(v.bit_test(8)) + "," + str(v.bit_test(9)) + "," + str(v.bit_test(15)));',
    '    v.bit_clear(7);',
    '    print(str(v[0]) + "," + str(v[1]) + "," + str(v.bit_count()) + "," + str(v.bit_test(7)) + "," + str(v.bit_test(0)));',
    '    v.bit_set(15);',
    '    print(str(v[0]) + "," + str(v[1]) + "," + str(v.bit_count()) + "," + str(v.bit_test(15)));',
    '    v.bit_clear(0); v.bit_clear(8); v.bit_clear(15);',
    '    print(str(v[0]) + "," + str(v[1]) + "," + str(v.bit_count()));',
    '    let z: Vec[u8] = [];',
    '    print(str(z.bit_count()));',
    '    let ro: Vec[u8] = [5u8, 128u8];',
    '    print(str(ro.bit_test(0)) + "," + str(ro.bit_test(2)) + "," + str(ro.bit_test(15)) + "," + str(ro.bit_count()));',
    '}',
    '',
  ].join('\n'));
  const wantBitBasic144 = [
    '129,1,3',
    'true,false,true,true,false,false',
    '1,1,2,false,true',
    '1,129,3,true',
    '0,0,0',
    '0',
    'true,true,true,3',
  ].join('\n') + '\n';
  const bitBasicRuns144 = run3_144(fBitBasic144);
  check('v144.9:BitSet 小端位序(bit i → 字节 i/8 的 1<<(i%8),bit 0 = LSB):set(0)/set(7)/set(8) 后字节为 129,1(0x81,0x01)、count=3;逐位 test 0/1/7/8/9/15 = true,false,true,true,false,false;clear(7) 保其余位;set(15)=len*8-1 边界 → 字节 1,129、count=3;全部清除 → 0,0,0;空 Vec bit_count()=0;非 mut Vec 上 bit_test/bit_count 合法(5,128 → true,true,true,3);tree/VM/--no-wasm 逐字一致',
    same3_144(bitBasicRuns144, wantBitBasic144), fmt3_144(bitBasicRuns144));

  // ---- 越界:i<0 / i>=len*8 / i64 max / 空 Vec 位操作 → 既有 M4003(exit 101;调用点位置;三引擎逐字) ----
  const oobCases144 = [
    ['len8_set', ['fn main() with io {', '    let mut b: Vec[u8] = [0u8];', '    b.bit_set(8);', '    print("no");', '}', ''], 'bit_set', 'bit_set 索引越界:长度 1(位数 8),访问 8'],
    ['neg_clear', ['fn main() with io {', '    let mut b: Vec[u8] = [0u8];', '    b.bit_clear(-1);', '    print("no");', '}', ''], 'bit_clear', 'bit_clear 索引越界:长度 1(位数 8),访问 -1'],
    ['max_test', ['fn main() with io {', '    let b: Vec[u8] = [0u8];', '    let _x = b.bit_test(9223372036854775807);', '    print("no");', '}', ''], 'bit_test', 'bit_test 索引越界:长度 1(位数 8),访问 9223372036854775807'],
    ['len16_set', ['fn main() with io {', '    let mut b: Vec[u8] = [0u8, 0u8];', '    b.bit_set(16);', '    print("no");', '}', ''], 'bit_set', 'bit_set 索引越界:长度 2(位数 16),访问 16'],
    ['empty_test', ['fn main() with io {', '    let z: Vec[u8] = [];', '    let _x = z.bit_test(0);', '    print("no");', '}', ''], 'bit_test', 'bit_test 索引越界:长度 0(位数 0),访问 0'],
    ['empty_set', ['fn main() with io {', '    let mut z: Vec[u8] = [];', '    z.bit_set(0);', '    print("no");', '}', ''], 'bit_set', 'bit_set 索引越界:长度 0(位数 0),访问 0'],
    ['empty_clear', ['fn main() with io {', '    let mut z: Vec[u8] = [];', '    z.bit_clear(0);', '    print("no");', '}', ''], 'bit_clear', 'bit_clear 索引越界:长度 0(位数 0),访问 0'],
  ];
  const oobFails144 = [];
  let oobOk144 = true;
  const oobInfo144 = {};
  for (const [name, lines, method, msg] of oobCases144) {
    const src = lines.join('\n');
    const p = W144(`oob_${name}.ming`, src);
    const srcLines = src.split('\n');
    const lineNo = srcLines.findIndex((l) => l.includes(method + '(')) + 1;
    const colNo = srcLines[lineNo - 1].indexOf(method + '(') + method.length + 1;
    const runs = run3_144(p);
    const ok = runs.every((r) => r.code === 101 && r.stdout === ''
      && r.stderr.includes(`:${lineNo}:${colNo}: error M4003`) && r.stderr.includes(msg))
      && runs[0].stderr === runs[1].stderr && runs[0].stderr === runs[2].stderr;
    if (!ok) { oobOk144 = false; oobFails144.push(`${name}:${runs.map((r) => `${r.code}/${JSON.stringify(r.stderr.slice(0, 120))}`).join('|')}`); }
    if (name === 'len8_set') oobInfo144.site = { p, lineNo, colNo };
  }
  const oobJsonR144 = runMing(['run', oobInfo144.site.p, '--json']);
  let oobJ144 = null; try { oobJ144 = JSON.parse(oobJsonR144.stdout); } catch { /* 断言报错 */ }
  const oobD144 = oobJ144?.diagnostics?.[0];
  const oobJsonOk144 = oobJsonR144.code === 101 && !!oobJ144 && oobJ144.ok === false && oobJ144.exit_code === 101
    && oobD144?.code === 'M4003' && oobD144.line === oobInfo144.site.lineNo && oobD144.col === oobInfo144.site.colNo
    && oobD144.message === 'bit_set 索引越界:长度 1(位数 8),访问 8';
  check('v144.10:位操作越界 → 既有 M4003、exit 101、位置=调用点(调用括号 \'(\' 的 1 基列):len*8(8)、-1、i64 max(9223372036854775807)、len2 的 16、空 Vec 的 bit_test/bit_set/bit_clear 均触发;消息逐字含长度/位数/访问索引;VM/--no-wasm/tree stderr 逐字一致、stdout 空;--json 进程 exit 101 且报 M4003 exit_code=101、line/col/message 对应(8 为例)',
    oobOk144 && oobJsonOk144,
    `oob=${oobOk144} fails=${oobFails144.join(' || ').slice(0, 600)} json=${JSON.stringify(oobD144)}`);

  // ---- 位操作元素类型限制:只允许 Vec[u8];其它元素 → 既有 M3008 ----
  const fBitType144 = W144('bit_type.ming', [
    'fn main() with io {',
    '    let mut a: Vec[i64] = [0];',
    '    a.bit_set(0);',
    '    a.bit_clear(0);',
    '    let _t = a.bit_test(0);',
    '    let _c = a.bit_count();',
    '    let mut s: Vec[str] = ["x"];',
    '    s.bit_set(0);',
    '    let bs: Vec[bool] = [true];',
    '    let _x = bs.bit_test(0);',
    '    let mut vv: Vec[Vec[u8]] = [[0u8]];',
    '    vv.bit_clear(0);',
    '    print("x");',
    '}',
    '',
  ].join('\n'));
  const bitTypeR144 = runMing(['check', fBitType144]);
  const bitTypeCodes144 = (bitTypeR144.stderr.match(/error M\d{4}/g) || []).map((s) => s.slice(6));
  check('v144.11:位操作元素类型限制:只允许 Vec[u8];Vec[i64](bit_set/bit_clear/bit_test/bit_count)、Vec[str](bit_set)、Vec[bool](bit_test)、Vec[Vec[u8]](bit_clear)→ 既有 M3008(消息含 .方法名() 只支持 Vec[u8](元素必须为 u8)),共 7×M3008 且无其它 error 码;Vec[u8] 正例由运行测试覆盖',
    bitTypeR144.code === 1 && bitTypeCodes144.length === 7 && bitTypeCodes144.every((c) => c === 'M3008')
    && ['bit_set', 'bit_clear', 'bit_test', 'bit_count'].every((m) => bitTypeR144.stderr.includes('.' + m + '() 只支持 Vec[u8]')),
    `code=${bitTypeR144.code} codes=${JSON.stringify(bitTypeCodes144)} err=${bitTypeR144.stderr.slice(0, 500)}`);

  // ---- 进程内表示断言:bit_set/clear 保持 u8 标签(bits=8/signed=false,值 0..255);越界直接抛 Panic M4003;堆 Option/原地 ----
  const { Interp: I144, V: V144, Panic: P144 } = await import('../src/interp.js');
  const it144 = new I144({ entry: {} }, {});
  const callVec144 = (recv, name, args) => it144.vecMethodImpl(recv, name, args, null).next().value;
  const b144 = V144.vec([V144.int(0n, 8, false), V144.int(0n, 8, false)]);
  callVec144(b144, 'bit_set', [V144.int(0n)]);
  callVec144(b144, 'bit_set', [V144.int(7n)]);
  callVec144(b144, 'bit_set', [V144.int(8n)]);
  const tagOk144 = b144.a[0].t === 'int' && b144.a[0].bits === 8 && b144.a[0].signed === false && b144.a[0].v === 129
    && b144.a[1].t === 'int' && b144.a[1].bits === 8 && b144.a[1].signed === false && b144.a[1].v === 1;
  const cntOk144 = callVec144(b144, 'bit_count', []).v === 3;
  const tstOk144 = callVec144(b144, 'bit_test', [V144.int(7n)]).v === true && callVec144(b144, 'bit_test', [V144.int(6n)]).v === false;
  callVec144(b144, 'bit_clear', [V144.int(7n)]);
  const clrOk144 = b144.a[0].v === 1 && b144.a[0].bits === 8 && b144.a[0].signed === false && callVec144(b144, 'bit_count', []).v === 2;
  let oobPanic144 = null;
  try { callVec144(b144, 'bit_test', [V144.int(16n)]); } catch (e) { oobPanic144 = e; }
  const oobPanicOk144 = oobPanic144 instanceof P144 && oobPanic144.code === 'M4003';
  const h144 = V144.vec([V144.int(3n), V144.int(1n), V144.int(2n)]);
  callVec144(h144, 'heapify', []);
  const pushR144 = callVec144(h144, 'heap_push', [V144.int(9n)]);
  const popR144 = callVec144(h144, 'heap_pop', []);
  const peekR144 = callVec144(h144, 'heap_peek', []);
  const empty144 = V144.vec([]);
  const heapInProcOk144 = pushR144.t === 'unit' && h144.a.length === 3 && popR144.t === 'enum' && popR144.tag === 'Some' && popR144.vals[0].v === 9
    && peekR144.t === 'enum' && peekR144.tag === 'Some' && peekR144.vals[0].v === 3
    && callVec144(h144, 'heap_pop', []).vals[0].v === 3
    && callVec144(empty144, 'heap_pop', []).tag === 'None' && callVec144(empty144, 'heap_peek', []).tag === 'None';
  check('v144.12:运行时表示(进程内直接调用 vecMethodImpl):bit_set 后元素仍是 u8 标签(t=\'int\',bits=8,signed=false,值 129/1;bit 8 落第二字节),bit_clear 同样保持 u8 标签;bit_count/test 正确;直接调用越界 bit_test(16) 抛 Panic M4003;堆:heap_push 返回 unit、先 push 9 后 pop 9 且 len 3、heap_peek Some(3)、再 pop Some(3),空 Vec pop/peek 均 None',
    tagOk144 && cntOk144 && tstOk144 && clrOk144 && oobPanicOk144 && heapInProcOk144,
    `tag=${tagOk144} cnt=${cntOk144} tst=${tstOk144} clr=${clrOk144} oobPanic=${oobPanicOk144}:${oobPanic144?.code} heap=${heapInProcOk144} b0=${JSON.stringify(b144.a[0])}`);

  // ---- 位操作原地 mut 与值语义(绑定副本/传参副本隔离) ----
  const fBitVal144 = W144('bit_value.ming', [
    'fn setbit(mut v: Vec[u8]) -> i64 {',
    '    v.bit_set(0);',
    '    return v.bit_count();',
    '}',
    'fn main() with io {',
    '    let mut a: Vec[u8] = [0u8, 0u8];',
    '    let b = a;',
    '    a.bit_set(0);',
    '    a.bit_set(8);',
    '    print(str(a[0]) + "," + str(a[1]) + "," + str(b[0]) + "," + str(b[1]));',
    '    let n = setbit(a);',
    '    print(str(n) + ":" + str(a.bit_count()));',
    '    let copy = a;',
    '    a.bit_clear(0);',
    '    print(str(a[0]) + "," + str(copy[0]) + "," + str(copy.bit_count()));',
    '}',
    '',
  ].join('\n'));
  const wantBitVal144 = ['1,1,0,0', '2:2', '0,1,2'].join('\n') + '\n';
  const bitValRuns144 = run3_144(fBitVal144);
  check('v144.13:位操作 mut/值语义:bit_set 原地修改 mut 接收者 a(第 0/8 位 → 字节 1,1),先前绑定副本 b 仍 [0,0];mut 形参内再 bit_set(0) 后返回副本 count=2 且调用方计数仍 2;copy 后再 bit_clear 不改 copy(copy[0]=1/count=2);tree/VM/--no-wasm 逐字一致',
    same3_144(bitValRuns144, wantBitVal144), fmt3_144(bitValRuns144));

  // ---- 计费 §6.5:heap_push 按 1 计;heap_pop/heap_peek/heapify/bit_* 0;--mem-report 三引擎一致 ----
  const fMem144 = W144('mem.ming', [
    'fn main() with io {',
    '    let mut h: Vec[i64] = [1, 2, 3];',
    '    h.heap_push(4);',
    '    let _p = h.heap_pop();',
    '    let _q = h.heap_peek();',
    '    h.heapify();',
    '    let mut b: Vec[u8] = [0u8, 0u8];',
    '    b.bit_set(0);',
    '    b.bit_clear(0);',
    '    let _t = b.bit_test(1);',
    '    let _c = b.bit_count();',
    '    print("ok");',
    '}',
    '',
  ].join('\n'));
  const memRuns144 = [
    runMing(['run', fMem144, '--mem-report', '--json']),
    runMing(['run', fMem144, '--mem-report', '--json', '--no-wasm']),
    runMing(['run', fMem144, '--mem-report', '--json', '--tree']),
  ];
  const memReps144 = memRuns144.map((r) => { try { return JSON.parse(r.stderr); } catch { return null; } });
  const memOk144 = memRuns144.every((r, i) => {
    const rep = memReps144[i];
    return r.code === 0 && !!rep && rep.total === 6 && rep.events === 3
      && site144(rep, 2, 27)?.alloc === 3 // Vec[i64] 字面量 [1, 2, 3]
      && site144(rep, 7, 26)?.alloc === 2 // Vec[u8] 字面量 [0u8, 0u8]
      && site144(rep, 3, 16)?.alloc === 1 // heap_push(4) 调用点 span
      && (rep.sites ?? []).length === 3
      && !(rep.sites ?? []).some((s) => [4, 5, 6, 8, 9, 10, 11].includes(s.line));
  });
  check('v144.14:计费 --mem-report(VM/--no-wasm/tree 一致):heap_push(4)=1(计在调用点 3:16);heap_pop/heap_peek/heapify 与 bit_set/bit_clear/bit_test/bit_count 均 0 计费(4/5/6/8/9/10/11 行无 site);仅 Vec 字面量 3(2:27)与 2(7:26)另计;total=6、events=3、sites=3',
    memOk144, JSON.stringify(memReps144.map((rep) => rep && { total: rep.total, events: rep.events, sites: rep.sites.map((s) => `${s.line}:${s.col}=${s.alloc}`) })).slice(0, 800));

  // ---- 0 计费方法不触发配额;heap_push 超限 M4011 位置=调用点 ----
  const fZero144 = W144('zero.ming', [
    'fn main() with io {',
    '    let mut h: Vec[i64] = [1, 2, 3];',
    '    let _p = h.heap_pop();',
    '    let _q = h.heap_peek();',
    '    h.heapify();',
    '    let mut b: Vec[u8] = [0u8, 0u8];',
    '    b.bit_set(0);',
    '    b.bit_clear(0);',
    '    let _t = b.bit_test(1);',
    '    let _c = b.bit_count();',
    '    print("ok");',
    '}',
    '',
  ].join('\n'));
  const zeroRuns144 = [
    runMing(['run', fZero144, '--max-alloc', '5']),
    runMing(['run', fZero144, '--max-alloc', '5', '--no-wasm']),
    runMing(['run', fZero144, '--max-alloc', '5', '--tree']),
  ];
  const fLim144 = W144('lim.ming', [
    'fn main() with io {',
    '    let mut h: Vec[i64] = [1, 2, 3];',
    '    h.heap_push(9);',
    '    print("ok");',
    '}',
    '',
  ].join('\n'));
  const limAt4Runs144 = [
    runMing(['run', fLim144, '--max-alloc', '4']),
    runMing(['run', fLim144, '--max-alloc', '4', '--tree']),
  ];
  check('v144.15:0 计费方法不消耗配额:字面量总量 5(Vec[i64] 3 + Vec[u8] 2)后调用 heap_pop/heap_peek/heapify/bit_set/bit_clear/bit_test/bit_count,--max-alloc 5 在 VM/--no-wasm/tree 均 exit 0 输出 ok;heap_push 正好到上限(--max-alloc 4 = 字面量 3 + push 1)VM/tree 均 exit 0',
    zeroRuns144.every((r) => r.code === 0 && r.stdout === 'ok\n')
    && limAt4Runs144.every((r) => r.code === 0 && r.stdout === 'ok\n'),
    `${zeroRuns144.map((r) => `${r.code}:${JSON.stringify(r.stdout)}:${JSON.stringify(r.stderr.slice(0, 80))}`).join(' | ')} || ${limAt4Runs144.map((r) => `${r.code}:${JSON.stringify(r.stderr.slice(0, 80))}`).join(' | ')}`);

  const limRuns144 = [
    runMing(['run', fLim144, '--max-alloc', '3', '--json']),
    runMing(['run', fLim144, '--max-alloc', '3', '--json', '--tree']),
  ];
  const limJs144 = limRuns144.map((r) => { try { return JSON.parse(r.stdout); } catch { return null; } });
  const limOk144 = limRuns144.every((r, i) => {
    const j = limJs144[i], d = j?.diagnostics?.[0];
    return r.code === 101 && !!j && j.ok === false && !!d && d.code === 'M4011'
      && d.line === 3 && d.col === 16
      && d.message.includes('累计分配 4 超过上限 3');
  });
  check('v144.16:heap_push 计费超限 --max-alloc 3 → M4011 exit 101,位置=调用点 3:16(字面量 3 先计,heap_push 新元素按 1 计 → 累计 4>3);VM 与 tree 诊断码/位置/消息逐字一致',
    limOk144, limJs144.map((j) => j?.diagnostics?.[0] && `${j.diagnostics[0].code}@${j.diagnostics[0].line}:${j.diagnostics[0].col}:${j.diagnostics[0].message}`).join(' | ').slice(0, 500));

  // ---- --strict-wasm 形态 a:可资格数值签名 helper 内调 heap/bit 方法 → 非直接调用回落 exit 2、点名 helper ----
  const strictA144 = [
    ['probe_heap_push', 'let mut h: Vec[i64] = [1, 2, 3]; h.heap_push(5); let w = h;', 'a + w.len()', '5'],
    ['probe_heap_pop', 'let mut h: Vec[i64] = [1, 9, 3]; let _p = h.heap_pop();', 'a + h.len()', '3'],
    ['probe_bit_set', 'let mut b = "AB".to_bytes(); b.bit_set(8); let w = b.bit_count();', 'a + w', '6'],
    ['probe_bit_count', 'let b = "AB".to_bytes(); let w = b.bit_count();', 'a + w', '5'],
  ].map(([fn, stmt, ret, want]) => {
    const src = [
      `fn ${fn}(a: i64) -> i64 {`,
      '    ' + stmt,
      `    return ${ret};`,
      '}',
      `fn main() with io { print(str(${fn}(1))); }`,
      '',
    ].join('\n');
    const p = W144(`strict_a_${fn}.ming`, src);
    const rs = runMing(['run', p, '--strict-wasm']);
    const rp = runMing(['run', p]);
    const rt = runMing(['run', p, '--tree']);
    const rn = runMing(['run', p, '--no-wasm']);
    const ok = rs.code === 2 && rs.stderr.includes('strict-wasm:')
      && rs.stderr.includes('非直接调用') && rs.stderr.includes(fn)
      && rp.code === 0 && rp.stdout === want + '\n'
      && rt.code === 0 && rt.stdout === want + '\n'
      && rn.code === 0 && rn.stdout === want + '\n';
    return `${fn}:${ok}:${rs.code}:${rp.code}:${JSON.stringify(rp.stdout)}:${JSON.stringify(rs.stderr.slice(0, 80))}`;
  });
  check('v144.17:--strict-wasm 形态 a(可资格数值签名 fn probe_heap_push/probe_heap_pop/probe_bit_set/probe_bit_count(i64)->i64 内含 heap_push/heap_pop/bit_set/bit_count;bit helper 用 "AB".to_bytes() 避免窄 let 使函数在资格阶段出局)→ 四者均 emit 期非直接调用回落 exit 2、stderr 点名对应 helper;非 strict/tree/--no-wasm 输出一致(5/3/6/5)',
    strictA144.every((s) => s.split(':')[1] === 'true'), strictA144.join(' | ').slice(0, 900));

  // ---- --strict-wasm 形态 b:shape 级不资格 helper → wasm_status "none" exit 0(不是回落) ----
  const fStrictB144 = W144('strict_b.ming', [
    'fn probe_heap_b(v: Vec[i64]) -> Result[i64, str] {',
    '    let mut h = v;',
    '    h.heap_push(9);',
    '    return Ok(h.heap_pop().unwrap_or(0));',
    '}',
    'fn probe_bit_b(b: Vec[u8]) -> i64 {',
    '    let mut z = b;',
    '    z.bit_set(0);',
    '    return z.bit_count();',
    '}',
    'fn main() with io {',
    '    match probe_heap_b([1, 2, 3]) { Ok(x) => { print(str(x)); } Err(e) => { print(e); } }',
    '    print(str(probe_bit_b([0u8, 0u8])));',
    '}',
    '',
  ].join('\n'));
  const strictB144 = runMing(['run', fStrictB144, '--strict-wasm', '--json']);
  let jB144 = null; try { jB144 = JSON.parse(strictB144.stdout); } catch { /* 断言报错 */ }
  const strictBTree144 = runMing(['run', fStrictB144, '--tree']);
  const strictBNo144 = runMing(['run', fStrictB144, '--no-wasm']);
  check('v144.18:--strict-wasm 形态 b(shape 级不资格:fn probe_heap_b(Vec[i64])->Result[i64,str] 内用 heap_push/heap_pop;fn probe_bit_b(Vec[u8])->i64 内用 bit_set/bit_count;两者都不在 wasm 资格形状)→ wasm_status:"none"、strict exit 0(非回落),输出 9 与 1;tree/--no-wasm 一致',
    strictB144.code === 0 && !!jB144 && jB144.ok === true && jB144.wasm_status === 'none' && jB144.stdout === '9\n1\n'
    && strictBTree144.code === 0 && strictBTree144.stdout === '9\n1\n'
    && strictBNo144.code === 0 && strictBNo144.stdout === '9\n1\n',
    `code=${strictB144.code} status=${jB144?.wasm_status} out=${JSON.stringify(jB144?.stdout)} tree=${strictBTree144.code}/${JSON.stringify(strictBTree144.stdout)} err=${JSON.stringify(strictB144.stderr.slice(0, 120))}`);

  // ---- --strict-wasm:main 带 io 直接调用 heap/bit 方法 → none exit 0 ----
  const fStrictC144 = W144('strict_c.ming', [
    'fn main() with io {',
    '    let mut h: Vec[i64] = [3, 1, 2];',
    '    h.heapify();',
    '    h.heap_push(5);',
    '    let top = h.heap_pop().unwrap_or(0);',
    '    let mut b: Vec[u8] = [0u8, 0u8];',
    '    b.bit_set(0);',
    '    b.bit_set(9);',
    '    print(str(top) + "," + str(h.len()) + "," + str(b[0]) + "," + str(b[1]) + "," + str(b.bit_count()));',
    '}',
    '',
  ].join('\n'));
  const strictC144 = runMing(['run', fStrictC144, '--strict-wasm', '--json']);
  let jC144 = null; try { jC144 = JSON.parse(strictC144.stdout); } catch { /* 断言报错 */ }
  check('v144.19:main 带 io 直接调用 heap/bit 方法:--strict-wasm exit 0、wasm_status:"none"(不因方法报错),输出 5,3,1,2,2',
    strictC144.code === 0 && !!jC144 && jC144.ok === true && jC144.wasm_status === 'none' && jC144.stdout === '5,3,1,2,2\n',
    `code=${strictC144.code} status=${jC144?.wasm_status} out=${JSON.stringify(jC144?.stdout)} err=${JSON.stringify(strictC144.stderr.slice(0, 120))}`);

  // ---- ming cc --emit-c:C1 fail-closed(不写 C 发射;exit 1 + "C1 不支持",stdout 空) ----
  const ccForms144 = [
    ['heap_push', ['fn main() with io {', '    let mut h: Vec[i64] = [1, 2];', '    h.heap_push(3);', '    print(str(h.len()));', '}', ''].join('\n')],
    ['heap_pop', ['fn main() with io {', '    let mut h: Vec[i64] = [1, 2];', '    let x = h.heap_pop();', '    print(str(x.unwrap_or(0)));', '}', ''].join('\n')],
    ['heap_peek', ['fn main() with io {', '    let mut h: Vec[i64] = [1, 2];', '    let x = h.heap_peek();', '    print(str(x.unwrap_or(0)));', '}', ''].join('\n')],
    ['heapify', ['fn main() with io {', '    let mut h: Vec[i64] = [1, 2];', '    h.heapify();', '    print(str(h.len()));', '}', ''].join('\n')],
    ['bit_set', ['fn main() with io {', '    let mut b: Vec[u8] = [0u8];', '    b.bit_set(0);', '    print(str(b[0]));', '}', ''].join('\n')],
    ['bit_clear', ['fn main() with io {', '    let mut b: Vec[u8] = [1u8];', '    b.bit_clear(0);', '    print(str(b[0]));', '}', ''].join('\n')],
    ['bit_test', ['fn main() with io {', '    let b: Vec[u8] = [1u8];', '    print(str(b.bit_test(0)));', '}', ''].join('\n')],
    ['bit_count', ['fn main() with io {', '    let b: Vec[u8] = [1u8];', '    print(str(b.bit_count()));', '}', ''].join('\n')],
  ].map(([name, src]) => {
    const p = W144(`cc_${name}.ming`, src);
    const r = runMing(['cc', p, '--emit-c']);
    return `${name}:${r.code}:${r.stderr.includes('C1 不支持')}:${r.stdout === ''}`;
  });
  check('v144.20:ming cc --emit-c 对 heap_push/heap_pop/heap_peek/heapify/bit_set/bit_clear/bit_test/bit_count 八种方法形态均 exit 1、stderr 含 "C1 不支持"、stdout 不产 C 产物(fail-closed;不改 cbackend)',
    ccForms144.every((s) => s.endsWith(':1:true:true')), ccForms144.join(' | '));

  // ---- AOT:ming build + node dist/ming-app.mjs 与 tree 逐字一致(含最大堆 + 位操作) ----
  const proj144 = path.join(v144, 'aot');
  fs.mkdirSync(proj144, { recursive: true });
  fs.writeFileSync(path.join(proj144, 'ming.toml'), '[project]\nname = "t2caot"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
  const aotSrc144 = [
    'fn main() with io {',
    '    let mut h: Vec[i64] = [3, 1, 4, 1, 5, 9, 2, 6];',
    '    h.heapify();',
    '    h.heap_push(8);',
    '    let mut out = "";',
    '    loop { match h.heap_pop() { Some(x) => { out = out + str(x) + ","; } None => { break; } } }',
    '    print(out);',
    '    let mut b: Vec[u8] = [0u8, 0u8, 0u8];',
    '    b.bit_set(0);',
    '    b.bit_set(9);',
    '    b.bit_set(23);',
    '    print(str(b.bit_count()) + ":" + str(b[0]) + "," + str(b[1]) + "," + str(b[2]));',
    '    let ab = b.bit_test(23);',
    '    b.bit_clear(9);',
    '    print(str(ab) + ":" + str(b.bit_count()) + ":" + str(b[1]));',
    '}',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(proj144, 'main.ming'), aotSrc144, 'utf8');
  const b144Aot = spawnT(process.execPath, [MING, 'build'], { cwd: proj144, timeout: 60000 });
  const dist144 = path.join(proj144, 'dist', 'ming-app.mjs');
  const rDist144 = (b144Aot.code === 0 && fs.existsSync(dist144))
    ? spawnT(process.execPath, [dist144], { cwd: proj144, timeout: 60000 })
    : { code: -1, stdout: '', stderr: (b144Aot.stderr ?? '') + '(build failed)' };
  const aotTree144 = runMing(['run', path.join(proj144, 'main.ming'), '--tree']);
  const aotWant144 = [
    '9,8,6,5,4,3,2,1,1,',
    '3:1,2,128',
    'true:2:0',
  ].join('\n') + '\n';
  check('v144.21:AOT:ming build 成功 + node dist/ming-app.mjs 输出与 tree 及期望逐字一致(heapify/heap_push/循环 heap_pop + bit_set 跨字节/bit_count/bit_test/bit_clear 均在 VM callMethod 实现,不改 artifact wire/版本)',
    b144Aot.code === 0 && rDist144.code === 0 && rDist144.stdout === aotWant144
    && aotTree144.code === 0 && aotTree144.stdout === aotWant144,
    `build=${b144Aot.code}/${JSON.stringify((b144Aot.stderr ?? '').slice(0, 120))} dist=${rDist144.code}:${JSON.stringify(rDist144.stdout)} tree=${aotTree144.code}:${JSON.stringify(aotTree144.stdout)}`);

  // ---- Set-on-Map:Map[str,bool] / Map[bool,bool] / Map[f64,bool] 三引擎一致(键限非整数;不断言 Map[i64,bool]) ----
  const fSetOnMap144 = W144('set_on_map.ming', [
    'fn main() with io {',
    '    let mut s: Map[str, bool] = {};',
    '    s.set("a", true); s.set("b", true); s.set("a", true); s.set("c", true);',
    '    print(str(s.len()) + "," + str(s.has("a")) + "," + str(s.has("z")) + "," + str(s.is_empty()));',
    '    print(str(s.delete("a")) + "," + str(s.delete("a")) + "," + str(s.len()) + "," + str(s.has("a")));',
    '    for (k, v) in s { print("E" + k + ":" + str(v)); }',
    '    for k in s.keys() { print("K" + k); }',
    '    print(str(s.values().len()));',
    '    let mut b: Map[bool, bool] = {};',
    '    b.set(true, true); b.set(false, true); b.set(true, true);',
    '    print(str(b.len()) + "," + str(b.has(true)) + "," + str(b.has(false)) + "," + str(b.is_empty()));',
    '    print(str(b.delete(true)) + "," + str(b.delete(true)) + "," + str(b.len()));',
    '    for k in b.keys() { print("B" + str(k)); }',
    '    let mut f: Map[f64, bool] = {};',
    '    f.set(1.5, true); f.set(-0.25, true); f.set(1.5, true);',
    '    print(str(f.len()) + "," + str(f.has(1.5)) + "," + str(f.has(2.5)) + "," + str(f.is_empty()));',
    '    for k in f.keys() { print("F" + str(k)); }',
    '    let mut e: Map[str, bool] = {};',
    '    print(str(e.is_empty()) + "," + str(e.len()));',
    '    e.set("x", true);',
    '    e.clear();',
    '    print(str(e.is_empty()) + "," + str(e.len()) + "," + str(s.has("c")));',
    '}',
    '',
  ].join('\n'));
  const wantSetOnMap144 = [
    '3,true,false,false',
    'true,false,2,false',
    'Eb:true',
    'Ec:true',
    'Kb',
    'Kc',
    '2',
    '2,true,true,false',
    'true,false,1',
    'Bfalse',
    '2,true,false,false',
    'F1.5',
    'F-0.25',
    'true,0',
    'true,0,true',
  ].join('\n') + '\n';
  const setOnMapRuns144 = run3_144(fSetOnMap144);
  check('v144.22:Set-on-Map(既有 Map 方法、无新类型):Map[str,bool] 用 set(k,true) 去重/has/delete(返回 bool 并移除)/len/is_empty、for-in/keys/values 正确;Map[bool,bool] 同样成立且 keys 打印 true/false;Map[f64,bool] 键 1.5/-0.25 去重与 keys 显示浮点口径(1.5、-0.25)一致;clear 后 is_empty;tree/VM/--no-wasm 逐字一致(按 ADR D3 只承诺 str/bool/f64 键,不断言 Map[i64,bool])',
    same3_144(setOnMapRuns144, wantSetOnMap144), fmt3_144(setOnMapRuns144));

  // ---- ming api 不受影响:24 模块/142 函数/19 override;无 std.collections;8 个方法名不进 STD_MODULES ----
  const a144 = runMing(['api', '--json']);
  let jA144 = null; try { jA144 = JSON.parse(a144.stdout); } catch { /* 断言报错 */ }
  const mods144 = Array.isArray(jA144?.modules) ? jA144.modules : [];
  const totalFns144 = mods144.reduce((sum, m) => sum + (m.functions ?? 0), 0);
  const { STD_MODULES: SM144 } = await import('../src/checker.js');
  const { STD_SIG_OVERRIDES: OV144 } = await import('../src/stdmeta.js');
  const ovCount144 = Object.values(OV144).reduce((a, o) => a + Object.keys(o).length, 0);
  const newMethodNames144 = ['heap_push', 'heap_pop', 'heap_peek', 'heapify', 'bit_set', 'bit_clear', 'bit_test', 'bit_count'];
  const methodsInStd144 = Object.values(SM144 ?? {}).some((m) => (m.fns ?? []).some((f) => newMethodNames144.includes(f.name)));
  check('v144.23:ming api 不受影响:模块数 24、函数总数 142、STD_SIG_OVERRIDES 19(计数不变);无 std.collections 模块;heap_*/bit_* 8 个方法名不进入 STD_MODULES(它们不是 std 函数,不改 stdmeta)',
    a144.code === 0 && !!jA144 && jA144.ok === true && mods144.length === 24 && totalFns144 === 142
    && !mods144.some((m) => m.name === 'collections') && ovCount144 === 19 && !methodsInStd144,
    `code=${a144.code} mods=${mods144.length} fns=${totalFns144} ov=${ovCount144} collections=${mods144.some((m) => m.name === 'collections')} inStd=${methodsInStd144}`);

  // ---- 工具面:explain 对 Vec.heap_push / Vec.bit_set 仍 unresolved;LSP 本地 Vec 方法补全仍空 ----
  const fExp144 = W144('explain.ming', [
    'fn main() with io {',
    '    let mut h: Vec[i64] = [1, 2, 3];',
    '    h.heap_push(4);',
    '    let mut b: Vec[u8] = [0u8];',
    '    b.bit_set(0);',
    '    print(str(h.len()) + str(b.bit_count()));',
    '}',
    '',
  ].join('\n'));
  const expR144a = runMing(['explain', `${fExp144}:3`, '--json']);
  const expR144b = runMing(['explain', `${fExp144}:5`, '--json']);
  let jExp144a = null, jExp144b = null;
  try { jExp144a = JSON.parse(expR144a.stdout); } catch { /* 断言报错 */ }
  try { jExp144b = JSON.parse(expR144b.stdout); } catch { /* 断言报错 */ }
  const lspSrc144 = ['fn main() with io {', '    let mut h: Vec[i64] = [1, 2, 3];', '    h.', '}', ''].join('\n');
  const lspFile144 = W144('lsp.ming', lspSrc144);
  const lspR144 = completionFor(lspFile144, lspSrc144, 2, 6);
  const expOk144 = (j, callee) => j && j.ok === true && j.found === true && j.kind === 'unresolved' && j.callee === callee
    && typeof j.note === 'string' && j.note.includes('不在静态元数据范围');
  check('v144.24:工具面边界:ming explain 对 h.heap_push(4) 与 b.bit_set(0) 调用点仍 kind=unresolved、callee 对应、note 说明方法/成员不在静态元数据范围(不假冒 std);LSP 本地 Vec 值的方法补全仍为空列表(不新增内置方法补全承诺;既有补全/hover 回归由 §62/§137/§140 覆盖)',
    expR144a.code === 0 && expR144b.code === 0 && expOk144(jExp144a, 'h.heap_push') && expOk144(jExp144b, 'b.bit_set')
    && !!lspR144 && Array.isArray(lspR144.items) && lspR144.items.length === 0,
    `a=${JSON.stringify(jExp144a).slice(0, 220)} b=${JSON.stringify(jExp144b).slice(0, 220)} lsp=${JSON.stringify(lspR144)}`);

  // ---- 既有 Vec/Map 方法回归:sort/sort_by/push/pop/take/skip/map/filter + Map set/get/has/delete ----
  const fReg144 = W144('regression.ming', [
    'fn main() with io {',
    '    let mut v: Vec[i64] = [3, 1, 2];',
    '    v.push(0);',
    '    v.sort();',
    '    let p = v.pop().unwrap_or(-1);',
    '    let t = v.take(2);',
    '    let s = v.skip(1);',
    '    print(str(v.len()) + ":" + str(v[0]) + "," + str(v[1]) + "," + str(v[2]) + ":" + str(p));',
    '    print(str(t.len()) + ":" + str(s.len()));',
    '    let mut w: Vec[i64] = [5, 2, 9, 1];',
    '    w.sort_by((a: i64, b: i64) => if a < b { 1 } else { if a > b { -1 } else { 0 } });',
    '    print(str(w[0]) + "," + str(w[1]) + "," + str(w[2]) + "," + str(w[3]));',
    '    let mut m: Map[str, i64] = {"a": 1};',
    '    m.set("b", 2);',
    '    print(str(m.get("a").unwrap_or(-1)) + "," + str(m.has("b")) + "," + str(m.delete("b")) + "," + str(m.len()));',
    '}',
    '',
  ].join('\n'));
  const wantReg144 = ['3:0,1,2:3', '2:2', '9,5,2,1', '1,true,true,1'].join('\n') + '\n';
  const regRuns144 = run3_144(fReg144);
  check('v144.25:既有 Vec/Map 方法回归:push/pop/sort/take/skip 与 sort_by(降序比较器)及 Map set/get/has/delete/len 行为不变(新方法名不干扰既有分派);tree/VM/--no-wasm 逐字一致',
    same3_144(regRuns144, wantReg144), fmt3_144(regRuns144));

  try { fs.rmSync(v144, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

// ==================== §145(C1 性能/内存预算:ming perf + 实测优化回归;plan §26.1)====================
