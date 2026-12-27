secBegin('160');
// ============================================================================
// §160 — #77 模块 const 字符串拼接分配计费三腿对齐（v1.27.2；tree/--no-wasm/默认）
// 覆盖（临时目录 + 一次性 CLI 子进程 + 进程内导入 artifact/vm，无端口/无监听 → PAR_GROUPS 组3）:
//   v160.1 失败三腿：const BIG = "aaaaaaaaaa" + "bbbbbbbbbb"; --max-alloc 5 → 三腿 exit 101,
//          stderr 首行逐字相同含 M4011 / :1:31 / 累计分配 20 超过上限 5，stdout 空
//   v160.2 成功三腿：--max-alloc 1000 → exit 0、stdout 精确、stderr 空
//   v160.3 边界 + --json --mem-report 报告三腿数值一致（total20/events1/peak20/sites 精确；
//          不比较 engine/wasm 字段）；--max-alloc 20 过 / 19 败；失败报告 failure 同源
//   v160.4 重复读取 + 循环读取只计一次（events=1/sites count=1/total=20；max-alloc 20 过/19 败）
//   v160.5 嵌套拼接顺序/span（const NEST：inner 4@1:25 → outer 6@1:33；max-alloc 3 败于 inner 4，
//          max-alloc 4 败于 outer attempted 10；total10/events2）
//   v160.6 const→const 依赖（owner 标记序列：A=8@1:23, B=A+"cc"→10@2:18；print(A);print(B) 与
//          print(B);print(A) 均 total18；只读 A total8；未用 const total0；--max-alloc 边界）
//   v160.7 通用非字符串 const 分配：Vec[i64] 字面量 [1,2,3] total3@1:21（max-alloc 3 过/2 败）
//   v160.8 空串/单字符/纯标量 const：""+"" total0/events0；"a"+"b" total2@1:20 边界 1 败/2 过；
//          const i64 = 1+2 无计费
//   v160.9 优化器折叠/裁剪/窥孔/传播守卫：字符串比较条件、值语句 BIG;、插值 \{BIG}、let 传播、
//          评估为 bool 的 const 分支（P2.b）与 T && F 全常量布尔（P2.a，1:22→2:23）；三腿 + --no-opt 全失败同首行
//   v160.10 AOT artifact：constBilling serialize/deserialize/validate roundtrip；fromArtifact
//           max-alloc 5 → M4011 / 1000 成功；旧产物无字段保持旧行为；非法形状稳定拒绝
//   v160.11 ming build 字节码 dist 携带 constBilling（相对 span）；dist launcher 输出一致；
//           dist runtime VMInterp.fromArtifact maxAlloc 5 → M4011 打印/exit 101
//   v160.12 260 条 const 依赖链编译期捕获隔离：每次模拟重置私有 constEval.allocBytes（防
//           二次累计假 M4011 编译期 raw 崩溃），三腿 exit 0 输出 10000、报告 total=20000/events=2
// ============================================================================
{
  const D160 = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-v160-'));
  const w160 = (name, lines) => {
    const p = path.join(D160, name);
    fs.writeFileSync(p, lines.join('\n'), 'utf8');
    return p;
  };
  const legs160 = [['tree', ['--tree']], ['nowasm', ['--no-wasm']], ['default', []]];
  const run160 = (p, eng, extra = [], opts = {}) => runMing(['run', p, ...eng, ...extra], opts);
  const first160 = (s) => String(s || '').split('\n')[0];
  const parse160 = (s) => { try { return JSON.parse(s); } catch { return null; } };
  const runLegs160 = (p, extra = []) => legs160.map(([n, eng]) => [n, run160(p, eng, extra)]);
  const memLegs160 = (p, extra = [], opts = {}) => legs160.map(([n, eng]) => [n, run160(p, eng, ['--json', '--mem-report', ...extra], opts)]);
  const sumRep160 = (rep) => (rep ? { total: rep.total, events: rep.events, peak: rep.peak, sites: rep.sites } : null);
  const sameReps160 = (reps, want) => {
    const norm = reps.map(([, r]) => sumRep160(parse160(r.stderr)));
    return norm.every((x) => x !== null && JSON.stringify(x) === JSON.stringify(want));
  };

  const big160 = w160('const77.ming', [
    'const BIG: str = "aaaaaaaaaa" + "bbbbbbbbbb";',
    'fn main() with io { print(BIG); }',
  ]);
  const BIG_OUT = 'aaaaaaaaaabbbbbbbbbb\n';

  // ---- v160.1 失败三腿（stderr 首行逐字相同） ----
  {
    const runs = runLegs160(big160, ['--max-alloc', '5']);
    const firsts = runs.map(([, r]) => first160(r.stderr));
    const ok1 = runs.every(([, r]) => r.code === 101 && r.stdout === ''
      && first160(r.stderr).includes('M4011') && first160(r.stderr).includes('alloc-quota-exceeded')
      && first160(r.stderr).includes(`${big160}:1:31`)
      && first160(r.stderr).includes('累计分配 20 超过上限 5'));
    check('v160.1:模块 const 字符串拼接 --max-alloc 5 三腿均 exit 101、stdout 空、stderr 首行逐字相同且含 M4011/:1:31/累计分配 20 超过上限 5（tree/--no-wasm/默认）',
      ok1 && firsts.every((x) => x === firsts[0]),
      runs.map(([n, r]) => `${n}:${r.code}:${JSON.stringify(r.stdout)}:${first160(r.stderr)}`).join(' | '));
  }

  // ---- v160.2 成功三腿 ----
  {
    const runs = runLegs160(big160, ['--max-alloc', '1000']);
    check('v160.2:const BIG --max-alloc 1000 三腿 exit 0、stdout 精确 aaaaaaaaaabbbbbbbbbb、stderr 空',
      runs.every(([, r]) => r.code === 0 && r.stdout === BIG_OUT && r.stderr === ''),
      runs.map(([n, r]) => `${n}:${r.code}:${JSON.stringify(r.stdout)}:${JSON.stringify(r.stderr)}`).join(' | '));
  }

  // ---- v160.3 边界 20/19 + --mem-report 三腿同值 + 失败报告 ----
  {
    const at20 = runLegs160(big160, ['--max-alloc', '20']);
    const at19 = runLegs160(big160, ['--max-alloc', '19']);
    const rep1000 = memLegs160(big160, ['--max-alloc', '1000']);
    const wantRep = {
      total: 20, events: 1, peak: 20,
      sites: [{ file: big160, line: 1, col: 31, alloc: 20, count: 1, max_single: 20 }],
    };
    const repFail = memLegs160(big160, ['--max-alloc', '5']);
    const failReps = repFail.map(([, r]) => parse160(r.stderr));
    const failOk = repFail.every(([, r], i) => {
      const rep = failReps[i];
      return r.code === 101 && rep && rep.total === 20 && rep.events === 1 && rep.peak === 20
        && rep.failure && rep.failure.code === 'M4011' && rep.failure.file === big160
        && rep.failure.line === 1 && rep.failure.col === 31 && rep.failure.attempted === 20 && rep.failure.limit === 5
        && JSON.stringify(sumRep160(rep)) === JSON.stringify(wantRep);
    });
    check('v160.3:边界 --max-alloc 20 三腿过 / 19 败（M4011 :1:31 累计 20）；--json --mem-report 三腿 total=20 events=1 peak=20 sites 精确一致（不比较 engine/wasm）；失败报告 failure={M4011,1:31,attempted20,limit5} 同源',
      at20.every(([, r]) => r.code === 0 && r.stdout === BIG_OUT && r.stderr === '')
        && at19.every(([, r]) => r.code === 101 && r.stdout === ''
          && first160(r.stderr).includes(`${big160}:1:31`)
          && first160(r.stderr).includes('累计分配 20 超过上限 19'))
        && sameReps160(rep1000, wantRep) && failOk,
      `20=${at20.map(([n, r]) => n + ':' + r.code).join(',')} 19=${at19.map(([n, r]) => n + ':' + r.code).join(',')} rep=${JSON.stringify(rep1000.map(([n, r]) => [n, parse160(r.stderr)]).map(([n, x]) => [n, x && sumRep160(x)]))} fail=${JSON.stringify(failReps.map((x) => x && x.failure))}`);
  }

  // ---- v160.4 重复/循环读取只计一次 ----
  {
    const loop160 = w160('loop.ming', [
      'const BIG: str = "aaaaaaaaaa" + "bbbbbbbbbb";',
      'fn main() with io {',
      '    print(BIG);',
      '    print(BIG);',
      '    let mut i = 0;',
      '    while i < 3 { print(BIG); i += 1; }',
      '}',
    ]);
    const wantOut = BIG_OUT.repeat(5);
    const rep = memLegs160(loop160, ['--max-alloc', '1000']);
    const wantRep = {
      total: 20, events: 1, peak: 20,
      sites: [{ file: loop160, line: 1, col: 31, alloc: 20, count: 1, max_single: 20 }],
    };
    const ok20 = runLegs160(loop160, ['--max-alloc', '20']);
    const bad19 = runLegs160(loop160, ['--max-alloc', '19']);
    check('v160.4:同一模块 const 重复读取 + 循环 5 次输出仅首次计费一次（--mem-report total=20 events=1 sites count=1；max-alloc 20 过/19 败），三腿一致',
      sameReps160(rep, wantRep)
        && ok20.every(([, r]) => r.code === 0 && r.stdout === wantOut && r.stderr === '')
        && bad19.every(([, r]) => r.code === 101 && first160(r.stderr).includes('M4011')
          && first160(r.stderr).includes(`${loop160}:1:31`) && first160(r.stderr).includes('累计分配 20 超过上限 19')),
      `rep=${JSON.stringify(rep.map(([n, r]) => [n, sumRep160(parse160(r.stderr))]))} ok20=${ok20.map(([n, r]) => n + ':' + r.code).join(',')} bad19=${bad19.map(([n, r]) => n + ':' + r.code).join(',')}`);
  }

  // ---- v160.5 嵌套拼接：事件顺序/span 与配额边界 ----
  {
    const nested160 = w160('nested.ming', [
      'const NEST: str = ("aa" + "bb") + "cc";',
      'fn main() with io { print(NEST); }',
    ]);
    const at3 = runLegs160(nested160, ['--max-alloc', '3']);
    const at4 = runLegs160(nested160, ['--max-alloc', '4']);
    const at10 = runLegs160(nested160, ['--max-alloc', '10']);
    const rep = memLegs160(nested160, ['--max-alloc', '1000']);
    const wantRep = {
      total: 10, events: 2, peak: 10,
      sites: [
        { file: nested160, line: 1, col: 33, alloc: 6, count: 1, max_single: 6 },
        { file: nested160, line: 1, col: 25, alloc: 4, count: 1, max_single: 4 },
      ],
    };
    const failLine = (r, span, attempted, lim) => r.code === 101 && first160(r.stderr).includes(`${nested160}:${span}`)
      && first160(r.stderr).includes(`累计分配 ${attempted} 超过上限 ${lim}`);
    check('v160.5:嵌套拼接 const NEST = ("aa"+"bb")+"cc" 事件顺序 inner 4@1:25→outer 6@1:33（total=10/events=2）；--max-alloc 3 败于 inner（attempted 4）、4 败于 outer（attempted 10）、10 过；三腿一致',
      at3.every(([, r]) => failLine(r, '1:25', 4, 3))
        && at4.every(([, r]) => failLine(r, '1:33', 10, 4))
        && at10.every(([, r]) => r.code === 0 && r.stdout === 'aabbcc\n' && r.stderr === '')
        && sameReps160(rep, wantRep),
      `3=${at3.map(([n, r]) => n + ':' + first160(r.stderr).replace(nested160, '<f>'))} | 4=${at4.map(([n, r]) => n + ':' + first160(r.stderr).replace(nested160, '<f>'))} | rep=${JSON.stringify(rep.map(([n, r]) => [n, sumRep160(parse160(r.stderr))]))}`);
  }

  // ---- v160.6 const→const 依赖：owner 去重 + 两种顺序 + 只用 A + 未用 ----
  {
    const depAB = w160('dep_ab.ming', [
      'const A: str = "aaaa" + "bbbb";',
      'const B: str = A + "cc";',
      'fn main() with io { print(A); print(B); }',
    ]);
    const depBA = w160('dep_ba.ming', [
      'const A: str = "aaaa" + "bbbb";',
      'const B: str = A + "cc";',
      'fn main() with io { print(B); print(A); }',
    ]);
    const depOnlyA = w160('dep_onlyA.ming', [
      'const A: str = "aaaa" + "bbbb";',
      'const B: str = A + "cc";',
      'fn main() with io { print(A); }',
    ]);
    const unused160 = w160('unused.ming', [
      'const A: str = "aaaa" + "bbbb";',
      'const B: str = A + "cc";',
      'fn main() with io { print("ok"); }',
    ]);
    const wantAB = {
      total: 18, events: 2, peak: 18,
      sites: [
        { file: depAB, line: 2, col: 18, alloc: 10, count: 1, max_single: 10 },
        { file: depAB, line: 1, col: 23, alloc: 8, count: 1, max_single: 8 },
      ],
    };
    const wantBA = {
      total: 18, events: 2, peak: 18,
      sites: [
        { file: depBA, line: 2, col: 18, alloc: 10, count: 1, max_single: 10 },
        { file: depBA, line: 1, col: 23, alloc: 8, count: 1, max_single: 8 },
      ],
    };
    const wantOnlyA = {
      total: 8, events: 1, peak: 8,
      sites: [{ file: depOnlyA, line: 1, col: 23, alloc: 8, count: 1, max_single: 8 }],
    };
    const repAB = memLegs160(depAB, ['--max-alloc', '1000']);
    const repBA = memLegs160(depBA, ['--max-alloc', '1000']);
    const repOnlyA = memLegs160(depOnlyA, ['--max-alloc', '1000']);
    const repUnused = memLegs160(unused160, ['--max-alloc', '1000']);
    const okAB = runLegs160(depAB, ['--max-alloc', '18']);
    const badAB = runLegs160(depAB, ['--max-alloc', '17']);
    const okBA = runLegs160(depBA, ['--max-alloc', '18']);
    const badBA = runLegs160(depBA, ['--max-alloc', '17']);
    const okOnlyA = runLegs160(depOnlyA, ['--max-alloc', '8']);
    const badOnlyA = runLegs160(depOnlyA, ['--max-alloc', '7']);
    const okUnused = runLegs160(unused160, ['--max-alloc', '0']);
    const unusedRep = sumRep160(parse160(repUnused[0][1].stderr));
    check('v160.6:const→const 依赖 owner 去重——print(A);print(B) 与 print(B);print(A) 均 total=18/events=2（A 8@1:23 + B 10@2:18）、只读 A total=8、未用 const total=0；--max-alloc 18 过/17 败于 2:18、A 8 过/7 败于 1:23、unused 0 过',
      sameReps160(repAB, wantAB) && sameReps160(repBA, wantBA) && sameReps160(repOnlyA, wantOnlyA)
        && unusedRep && unusedRep.total === 0 && unusedRep.events === 0 && unusedRep.sites.length === 0
        && okAB.every(([, r]) => r.code === 0 && r.stdout === 'aaaabbbb\naaaabbbbcc\n')
        && badAB.every(([, r]) => r.code === 101 && first160(r.stderr).includes(`${depAB}:2:18`) && first160(r.stderr).includes('累计分配 18 超过上限 17'))
        && okBA.every(([, r]) => r.code === 0 && r.stdout === 'aaaabbbbcc\naaaabbbb\n')
        && badBA.every(([, r]) => r.code === 101 && first160(r.stderr).includes(`${depBA}:2:18`) && first160(r.stderr).includes('累计分配 18 超过上限 17'))
        && okOnlyA.every(([, r]) => r.code === 0 && r.stdout === 'aaaabbbb\n')
        && badOnlyA.every(([, r]) => r.code === 101 && first160(r.stderr).includes(`${depOnlyA}:1:23`) && first160(r.stderr).includes('累计分配 8 超过上限 7'))
        && okUnused.every(([, r]) => r.code === 0 && r.stdout === 'ok\n' && r.stderr === ''),
      `AB=${JSON.stringify(repAB.map(([n, r]) => [n, sumRep160(parse160(r.stderr))]))} BA=${JSON.stringify(repBA.map(([n, r]) => [n, sumRep160(parse160(r.stderr))]))} A=${JSON.stringify(repOnlyA.map(([n, r]) => [n, sumRep160(parse160(r.stderr))]))} unused=${JSON.stringify(unusedRep)}`);
  }

  // ---- v160.7 通用非字符串 const 分配（Vec 字面量） ----
  {
    const vec160 = w160('vec.ming', [
      'const V: Vec[i64] = [1, 2, 3];',
      'fn main() with io { print(str(V.len())); }',
    ]);
    const ok = runLegs160(vec160, ['--max-alloc', '3']);
    const bad = runLegs160(vec160, ['--max-alloc', '2']);
    const rep = memLegs160(vec160, ['--max-alloc', '1000']);
    const wantRep = {
      total: 3, events: 1, peak: 3,
      sites: [{ file: vec160, line: 1, col: 21, alloc: 3, count: 1, max_single: 3 }],
    };
    check('v160.7:通用 const 初始化分配同样重放——const V: Vec[i64] = [1,2,3] total=3@1:21 三腿一致；--max-alloc 3 过输出 3、2 败 M4011 attempted 3',
      ok.every(([, r]) => r.code === 0 && r.stdout === '3\n' && r.stderr === '')
        && bad.every(([, r]) => r.code === 101 && first160(r.stderr).includes(`${vec160}:1:21`) && first160(r.stderr).includes('累计分配 3 超过上限 2'))
        && sameReps160(rep, wantRep),
      `ok=${ok.map(([n, r]) => n + ':' + r.code).join(',')} bad=${bad.map(([n, r]) => n + ':' + first160(r.stderr).replace(vec160, '<f>'))} rep=${JSON.stringify(rep.map(([n, r]) => [n, sumRep160(parse160(r.stderr))]))}`);
  }

  // ---- v160.8 空串 / 单字符 / 纯标量 const ----
  {
    const empty160 = w160('empty.ming', [
      'const E: str = "" + "";',
      'fn main() with io { print(E); }',
    ]);
    const one160 = w160('one.ming', [
      'const O: str = "a" + "b";',
      'fn main() with io { print(O); }',
    ]);
    const scalar160 = w160('scalar.ming', [
      'const N: i64 = 1 + 2;',
      'fn main() with io { print(str(N)); }',
    ]);
    const emptyOk = runLegs160(empty160, ['--max-alloc', '0']);
    const emptyRep = memLegs160(empty160, ['--max-alloc', '100']);
    const oneBad = runLegs160(one160, ['--max-alloc', '1']);
    const oneOk = runLegs160(one160, ['--max-alloc', '2']);
    const scalarOk = runLegs160(scalar160, ['--max-alloc', '0']);
    const scalarRep = memLegs160(scalar160, ['--max-alloc', '100']);
    const wantZero = { total: 0, events: 0, peak: 0, sites: [] };
    check('v160.8:空串拼接 ""+"" 无事件（--max-alloc 0 三腿过、报告 total=0/events=0/sites=[]）；"a"+"b" total=2@1:20（max-alloc 1 败 attempted 2 / 2 过）；const i64 = 1+2 不计费（max-alloc 0 过/报告零）',
      emptyOk.every(([, r]) => r.code === 0 && r.stdout === '\n' && r.stderr === '')
        && sameReps160(emptyRep, wantZero)
        && oneBad.every(([, r]) => r.code === 101 && first160(r.stderr).includes(`${one160}:1:20`) && first160(r.stderr).includes('累计分配 2 超过上限 1'))
        && oneOk.every(([, r]) => r.code === 0 && r.stdout === 'ab\n' && r.stderr === '')
        && scalarOk.every(([, r]) => r.code === 0 && r.stdout === '3\n' && r.stderr === '')
        && sameReps160(scalarRep, wantZero),
      `empty=${emptyOk.map(([n, r]) => n + ':' + r.code).join(',')} emptyRep=${JSON.stringify(emptyRep.map(([n, r]) => [n, sumRep160(parse160(r.stderr))]))} oneBad=${oneBad.map(([n, r]) => n + ':' + first160(r.stderr).replace(one160, '<f>'))} scalar=${scalarOk.map(([n, r]) => n + ':' + r.code).join(',')}`);
  }

  // ---- v160.9 优化器守卫（P1/P2/P4/P5 不得删除/绕过计费触发点）----
  {
    const cmp160 = w160('opt_cmp.ming', [
      'const BIG: str = "aaaaaaaaaa" + "bbbbbbbbbb";',
      'fn main() with io {',
      '    if BIG == "aaaaaaaaaabbbbbbbbbb" { print("y"); }',
      '}',
    ]);
    const pop160 = w160('opt_pop.ming', [
      'const BIG: str = "aaaaaaaaaa" + "bbbbbbbbbb";',
      'fn main() with io {',
      '    BIG;',
      '    print("done");',
      '}',
    ]);
    const interp160 = w160('opt_interp.ming', [
      'const BIG: str = "aaaaaaaaaa" + "bbbbbbbbbb";',
      'fn main() with io {',
      '    print("\\{BIG}");',
      '}',
    ]);
    const prop160 = w160('opt_prop.ming', [
      'const BIG: str = "aaaaaaaaaa" + "bbbbbbbbbb";',
      'fn main() with io {',
      '    let s = BIG;',
      '    print(s);',
      '}',
    ]);
    const bool160 = w160('opt_bool.ming', [
      'const BB: bool = ("a" + "b") == "ab";',
      'fn main() with io { if BB { print("yes"); } else { print("no"); } }',
    ]);
    const andor160 = w160('opt_andor.ming', [
      'const T: bool = ("a" + "b") == "ab";',
      'const F: bool = ("cc" + "dd") == "xx";',
      'fn main() with io { if T && F { print("yes"); } else { print("no"); } }',
    ]);
    const failTri = (p, extra, lim) => {
      const runs = runLegs160(p, [...extra, '--max-alloc', lim]);
      return runs.every(([, r]) => r.code === 101 && first160(r.stderr).includes('M4011')
        && first160(r.stderr).includes(`${p}:1:31`) && first160(r.stderr).includes('累计分配 20 超过上限 5'));
    };
    const failNoOpt = (p, extra, lim, span, attempted) => {
      const runs = [run160(p, ['--no-wasm', '--no-opt'], [...extra, '--max-alloc', lim]),
        run160(p, [], ['--no-opt', ...extra, '--max-alloc', lim])];
      return runs.every((r) => r.code === 101 && first160(r.stderr).includes(`${p}:${span}`)
        && first160(r.stderr).includes(`累计分配 ${attempted}`));
    };
    const okCmpOpt = failTri(cmp160, [], '5') && failNoOpt(cmp160, [], '5', '1:31', 20);
    const okPop = failTri(pop160, [], '5') && failNoOpt(pop160, [], '5', '1:31', 20);
    const okInterp = failTri(interp160, [], '5') && failNoOpt(interp160, [], '5', '1:31', 20);
    const okProp = failTri(prop160, [], '5') && failNoOpt(prop160, [], '5', '1:31', 20);
    const boolRuns = runLegs160(bool160, ['--max-alloc', '1']);
    const boolNoOpt = run160(bool160, ['--no-wasm', '--no-opt'], ['--max-alloc', '1']);
    const okBool = boolRuns.every(([, r]) => r.code === 101 && first160(r.stderr).includes('M4011')
      && first160(r.stderr).includes(`${bool160}:1:23`) && first160(r.stderr).includes('累计分配 2 超过上限 1'))
      && boolNoOpt.code === 101 && first160(boolNoOpt.stderr).includes(`${bool160}:1:23`);
    const ao1 = runLegs160(andor160, ['--max-alloc', '1']);
    const ao3 = runLegs160(andor160, ['--max-alloc', '3']);
    const aoNoOpt = run160(andor160, ['--no-wasm', '--no-opt'], ['--max-alloc', '3']);
    const okAndOr = ao1.every(([, r]) => r.code === 101 && first160(r.stderr).includes(`${andor160}:1:22`) && first160(r.stderr).includes('累计分配 2 超过上限 1'))
      && ao3.every(([, r]) => r.code === 101 && first160(r.stderr).includes(`${andor160}:2:23`) && first160(r.stderr).includes('累计分配 6 超过上限 3'))
      && aoNoOpt.code === 101 && first160(aoNoOpt.stderr).includes(`${andor160}:2:23`);
    check('v160.9:优化器守卫——P1 字符串比较折叠 / P2.b bool const 分支裁剪 / P2.a 全常量布尔 && / P4.a CONST+POP / P4.b 全字面量插值 CONCAT / P5 常量传播 均不得删除或绕过 const 计费触发点：三腿 + --no-opt 同首行 M4011（BIG 类 1:31 attempted20；bool 1:23 attempted2；T&&F 1:22→2:23 attempted6）',
      okCmpOpt && okPop && okInterp && okProp && okBool && okAndOr,
      JSON.stringify({ cmp: okCmpOpt, pop: okPop, interp: okInterp, prop: okProp, bool: okBool, andOr: okAndOr,
        boolFirst: boolRuns.map(([n, r]) => n + ':' + r.code + ':' + first160(r.stderr).replace(bool160, '<f>')),
        ao1: ao1.map(([n, r]) => n + ':' + r.code + ':' + first160(r.stderr).replace(andor160, '<f>')),
        ao3: ao3.map(([n, r]) => n + ':' + r.code + ':' + first160(r.stderr).replace(andor160, '<f>')) }));
  }

  // ---- v160.10 AOT artifact roundtrip/validate/fromArtifact ----
  {
    const { serializeArtifact, deserializeArtifact } = await import('../src/artifact.js');
    const art160 = w160('art.ming', [
      'const BIG: str = "aaaaaaaaaa" + "bbbbbbbbbb";',
      'fn main() with io { print(BIG); }',
    ]);
    const chk160 = new Checker(art160);
    const res160 = chk160.run();
    const errs160 = res160.diags.filter((d) => d.severity === 'error');
    let built160 = null;
    if (errs160.length === 0) built160 = compile(res160);
    const art = built160 ? serializeArtifact(built160, { baseDir: D160 }) : null;
    const artJson = art ? JSON.parse(JSON.stringify(art)) : null;
    const comp2 = artJson ? deserializeArtifact(artJson) : null;
    const cb = comp2 && comp2.constBilling;
    const cbOk = !!cb && Array.isArray(cb.byPool) && cb.byPool.length === 1
      && cb.byPool[0].pool === 0 && cb.byPool[0].events.length === 1
      && cb.byPool[0].events[0].owner === 0 && cb.byPool[0].events[0].n === 20
      && cb.byPool[0].events[0].span && cb.byPool[0].events[0].span.file === 'art.ming'
      && cb.byPool[0].events[0].span.line === 1 && cb.byPool[0].events[0].span.col === 31;
    let afFail = null;
    if (artJson) {
      try {
        const vm = VMInterp.fromArtifact(JSON.parse(JSON.stringify(artJson)), { maxAlloc: 5, capture: true });
        vm.runMain([]);
      } catch (e) { afFail = e; }
    }
    const afFailOk = !!afFail && afFail.code === 'M4011'
      && afFail.message === '内存配额超限:累计分配 20 超过上限 5(用 --max-alloc 调整)'
      && afFail.span && afFail.span.line === 1 && afFail.span.col === 31;
    let afOkOut = '';
    try {
      const vm = VMInterp.fromArtifact(JSON.parse(JSON.stringify(artJson)), { maxAlloc: 1000, capture: true });
      vm.runMain([]);
      afOkOut = vm.flushCaptured();
    } catch { afOkOut = 'THREW'; }
    const oldArt = artJson ? JSON.parse(JSON.stringify(artJson)) : null;
    if (oldArt) delete oldArt.constBilling;
    let oldOk = false;
    try {
      const compOld = deserializeArtifact(oldArt);
      const vmOld = VMInterp.fromArtifact(JSON.parse(JSON.stringify(oldArt)), { maxAlloc: 5, capture: true });
      vmOld.runMain([]);
      oldOk = !('constBilling' in compOld) && vmOld.flushCaptured() === BIG_OUT;
    } catch { oldOk = false; }
    const badShapes = [
      (a) => { a.constBilling = []; },
      (a) => { a.constBilling = { byPool: 'x' }; },
      (a) => { a.constBilling = { byPool: [{ pool: 99999, events: [{ owner: 0, n: 1, span: null }] }] }; },
      (a) => { a.constBilling = { byPool: [{ pool: 0, events: [] }] }; },
      (a) => { a.constBilling = { byPool: [{ pool: 0, events: [{ owner: 0, n: 0, span: null }] }] }; },
      (a) => { a.constBilling = { byPool: [{ pool: 0, events: [{ owner: -1, n: 1, span: null }] }] }; },
      (a) => { a.constBilling = { byPool: [{ pool: 0, events: [{ owner: 0, n: 1, span: { file: 1, line: 0, col: 0 } }] }] }; },
      (a) => { a.constBilling = { byPool: [{ pool: 0, events: [{ owner: 0, n: 1, span: null }] }, { pool: 0, events: [{ owner: 1, n: 1, span: null }] }] }; },
    ];
    let badAll = !!artJson;
    for (const f of badShapes) {
      const a = JSON.parse(JSON.stringify(artJson));
      f(a);
      let msg = '';
      try { deserializeArtifact(a); } catch (e) { msg = e.message; }
      if (!msg.startsWith('不是 Ming 字节码产物:') || !msg.includes('constBilling')) badAll = false;
    }
    check('v160.10:AOT artifact constBilling 往返——compile 捕获→serialize(相对 span art.ming:1:31)→JSON→deserialize→fromArtifact maxAlloc 5 抛 M4011/1000 输出精确；旧产物缺字段保持旧行为（maxAlloc 5 通过）；8 种非法形状稳定族拒绝含 constBilling',
      errs160.length === 0 && !!built160 && !!art && cbOk && afFailOk && afOkOut === BIG_OUT && oldOk && badAll,
      JSON.stringify({ errs: errs160.length, cbOk, afFail: afFail && [afFail.code, afFail.message, afFail.span], afOkOut, oldOk, badAll }));
  }

  // ---- v160.11 ming build 字节码 dist 携带 constBilling + dist launcher/harness ----
  {
    const proj = path.join(D160, 'aot77');
    fs.mkdirSync(proj, { recursive: true });
    fs.writeFileSync(path.join(proj, 'ming.toml'), '[project]\nname = "v160aot"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
    fs.writeFileSync(path.join(proj, 'main.ming'), 'const BIG: str = "aaaaaaaaaa" + "bbbbbbbbbb";\nfn main() with io { print(BIG); }\n', 'utf8');
    const rBuild = runMing(['build'], { cwd: proj, timeout: 120000 });
    const distDir = path.join(proj, 'dist');
    const artPath = path.join(distDir, 'app.bytecode.json');
    const distFile = path.join(distDir, 'ming-app.mjs');
    let art = null;
    try { art = JSON.parse(fs.readFileSync(artPath, 'utf8')); } catch { art = null; }
    const ab = art && art.constBilling && Array.isArray(art.constBilling.byPool) ? art.constBilling.byPool : [];
    const artOk = ab.length === 1 && ab[0].pool === 0 && ab[0].events.length === 1
      && ab[0].events[0].n === 20 && ab[0].events[0].span
      && ab[0].events[0].span.file === 'main.ming'
      && ab[0].events[0].span.line === 1 && ab[0].events[0].span.col === 31;
    const rDist = (rBuild.code === 0 && fs.existsSync(distFile))
      ? spawnT(process.execPath, [distFile], { cwd: proj, timeout: 60000 })
      : { code: -1, stdout: '', stderr: rBuild.stderr };
    const harness = [
      "import { VMInterp } from './runtime/vm.js';",
      "import * as fs from 'node:fs';",
      "const art = JSON.parse(fs.readFileSync(new URL('./app.bytecode.json', import.meta.url), 'utf8'));",
      'const vm = VMInterp.fromArtifact(art, { maxAlloc: 5 });',
      'try { vm.runMain([]); console.log("OK"); }',
      'catch (e) { console.log([e.code, e.message, e.span ? e.span.line + ":" + e.span.col : ""].join("|")); process.exit(101); }',
    ].join('\n');
    const harnessPath = path.join(distDir, 'probe160.mjs');
    if (fs.existsSync(distDir)) fs.writeFileSync(harnessPath, harness, 'utf8');
    const rH = fs.existsSync(harnessPath)
      ? spawnT(process.execPath, [harnessPath], { cwd: proj, timeout: 60000 })
      : { code: -1, stdout: '', stderr: rBuild.stderr };
    check('v160.11:ming build 字节码 dist 携带 constBilling（span 相对化 main.ming:1:31）；dist launcher 输出精确 aaaaaaaaaabbbbbbbbbb；dist runtime VMInterp.fromArtifact maxAlloc 5 → exit 101 打印 M4011|累计分配 20 超过上限 5|1:31',
      rBuild.code === 0 && artOk && rDist.code === 0 && rDist.stdout === BIG_OUT && rDist.stderr === ''
        && rH.code === 101 && rH.stdout.trim() === 'M4011|内存配额超限:累计分配 20 超过上限 5(用 --max-alloc 调整)|1:31',
      JSON.stringify({ build: rBuild.code, artOk, byPool: ab, dist: [rDist.code, rDist.stdout], harness: [rH.code, rH.stdout, rH.stderr && rH.stderr.slice(0, 120)] }));
  }

  // ---- v160.12 const 依赖链编译期捕获隔离（每次模拟重置私有 constEval.allocBytes） ----
  {
    // 260 条 const 依赖链、每条 10000 字符拼接分配：若编译期私有 constEval 的 allocBytes
    // 在多次 fresh 模拟间累计（不清零），总累计 10000×260×261/2 = 339,300,000 > 默认
    // 268,435,456，会在 driveTreeGen 抛未捕获 Panic（tree exit 0 / VM exit 1 三腿分歧）。
    // 清零后每次模拟独立，最大单模拟 2.6M；运行时仅读 A1 → A0(10000)+A1(10000)=20000。
    const half = 'a'.repeat(5000);
    const chainLines = [`const A0: str = "${half}" + "${half}";`];
    for (let i = 1; i < 260; i++) chainLines.push(`const A${i}: str = A${i - 1} + "";`);
    chainLines.push('fn main() with io { print(str(A1.char_len())); }');
    const chain160 = w160('chain260.ming', chainLines);
    const runs = memLegs160(chain160, ['--max-alloc', '20000']);
    const outs = runs.map(([, r]) => parse160(r.stdout));
    const reps = runs.map(([, r]) => parse160(r.stderr));
    const norm = reps.map((rep) => sumRep160(rep));
    const sitesOk = reps.every((rep) => rep && Array.isArray(rep.sites) && rep.sites.length === 2
      && rep.sites.every((s) => s.alloc === 10000 && s.count === 1 && s.max_single === 10000)
      && rep.sites.map((s) => s.line).sort((a, b) => a - b).join(',') === '1,2');
    check('v160.12:260 条 const 依赖链编译期捕获隔离——每次模拟重置私有 constEval.allocBytes（旧实现累计 10000×260×261/2=339,300,000 触发编译期假 M4011 raw Panic）；三腿 exit 0 输出 10000、--mem-report total=20000/events=2/peak=20000、两站点各 10000@line1/2 且三腿数值一致（--max-alloc 20000 恰等配额通过）',
      runs.every(([, r], i) => r.code === 0 && outs[i] && outs[i].ok === true && outs[i].stdout === '10000\n')
        && reps.every((rep) => rep && rep.total === 20000 && rep.events === 2 && rep.peak === 20000)
        && sitesOk
        && norm.every((x) => x !== null && JSON.stringify(x) === JSON.stringify(norm[0])),
      JSON.stringify({ codes: runs.map(([n, r]) => n + ':' + r.code), outs: outs.map((o) => o && o.stdout),
        reps: reps.map((x) => x && [x.total, x.events, x.peak, x.sites && x.sites.length]),
        err0: runs.map(([n, r]) => n + ':' + String(r.stderr || '').slice(0, 100)) }));
  }

  try { fs.rmSync(D160, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

