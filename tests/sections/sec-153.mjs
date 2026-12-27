secBegin('153');
{
  // plan §31.1(审查 BLOCKER-1 回退后):C 后端最小资格扩面 = 仅空 Vec 字面量在期望载体类型
  // vi64(及已有 vu8 路径)时发射 ming_vec_lit(0, 0);Vec[u8] let 标注不新接受(仍 C1 拒绝),
  // 其余具名 C1 拒绝(Vec[f64]/Vec[bool] 标注/闭包等)不变——P2-2b 起 Vec[str] 局部构造/push/join
  // 已进入 C 子集(§166;v153.7 改用 Vec[f64]/Vec[bool] 作拒绝对照,不削弱 Vec[u8] 负例)。
  // 另含审查 MINOR-5:容器 ==/!= 具名 C1 拒绝。
  // 全部夹具在独立临时目录;有 gcc 才编译运行,无 gcc 优雅跳过。
  // 无端口/无监听 → PAR_GROUPS 组3。
  const D153 = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-sec153-'));
  const w153 = (name, lines) => { const f = path.join(D153, name); fs.writeFileSync(f, lines.join('\n'), 'utf8'); return f; };
  const det153 = (() => {
    const cands = [];
    if (process.env.MING_CC) cands.push(process.env.MING_CC);
    cands.push('gcc', 'clang', 'cc');
    for (const pp of ['C:/w64devkit/bin/gcc.exe', 'C:/mingw64/bin/gcc.exe', 'C:/msys64/mingw64/bin/gcc.exe', 'C:/TDM-GCC-64/bin/gcc.exe']) {
      if (fs.existsSync(pp)) cands.push(pp);
    }
    for (const c of cands) {
      try { const rr = spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 15000 }); if (rr.status === 0) return c; } catch { /* 次优 */ }
    }
    return null;
  })();
  const first153 = (r) => String(r.stderr || '').split('\n')[0];
  const exeSuf153 = process.platform === 'win32' ? '.exe' : '';
  // C 腿:--emit-c(不要求编译器)→ 有 gcc 且发射成功则 --no-run 编译并运行 exe。
  const ccRun153 = (f, base, outSub) => {
    const outDir = path.join(D153, outSub);
    const emit = runMing(['cc', f, '--emit-c', '--out', outDir]);
    const cFile = path.join(outDir, base + '.c');
    const csrc = fs.existsSync(cFile) ? fs.readFileSync(cFile, 'utf8') : '';
    let built = null, run = null;
    if (det153 && emit.code === 0 && csrc) {
      built = runMing(['cc', f, '--no-run', '--out', outDir]);
      const exe = path.join(outDir, base + exeSuf153);
      if (built.code === 0 && fs.existsSync(exe)) {
        const rr = spawnSync(exe, [], { encoding: 'utf8', timeout: 30000 });
        run = { code: rr.status, stdout: rr.stdout ?? '', stderr: rr.stderr ?? '' };
      }
    }
    return { emit, csrc, built, run };
  };

  // ---- 核心程序:let mut v: Vec[i64] = []; while ... v.push(sq(i)); len/索引读 + 空 Vec 直接 len ----
  const fLoop153 = w153('emptyvec.ming', [
    'fn sq(x: i64) -> i64 { return x * x; }',
    '',
    'fn main() with io {',
    '    let mut v: Vec[i64] = [];',
    '    let mut i: i64 = 0;',
    '    while i < 5 {',
    '        v.push(sq(i));',
    '        i = i + 1;',
    '    }',
    '    print(str(v.len()));',
    '    print(str(v[0]));',
    '    print(str(v[2]));',
    '    print(str(v[4]));',
    '    let empty: Vec[i64] = [];',
    '    print(str(empty.len()));',
    '}',
    '',
  ]);
  const rLoopTree153 = runMing(['run', fLoop153, '--tree']);
  const rLoopNoWasm153 = runMing(['run', fLoop153, '--no-wasm']);
  const legLoop153 = ccRun153(fLoop153, 'emptyvec', 'out-loop');
  check('v153.1:空 Vec 字面量(期望载体 vi64)不再 C1 拒绝:cc --emit-c exit 0、stderr 不含「空 Vec 字面量」、C 源含 ming_vec_lit(0, 0) 与 ming_vec_push、eligible 1',
    legLoop153.emit.code === 0 && !legLoop153.emit.stderr.includes('空 Vec 字面量')
      && legLoop153.csrc.includes('ming_vec_lit(0, 0)') && legLoop153.csrc.includes('ming_vec_push')
      && legLoop153.emit.stdout.includes('eligible 1'),
    JSON.stringify({ code: legLoop153.emit.code, err: legLoop153.emit.stderr.slice(0, 160), hasEmpty: legLoop153.csrc.includes('ming_vec_lit(0, 0)'), hasPush: legLoop153.csrc.includes('ming_vec_push') }));
  check('v153.2:有 gcc 时 cc --no-run 编译空 Vec push 循环程序 exit 0;exe exit 0 且 stdout 与 --tree/--no-wasm 逐字一致(5/0/4/16/0);无 gcc 优雅跳过',
    !det153 || (legLoop153.built?.code === 0 && legLoop153.run?.code === 0
      && rLoopTree153.code === 0 && rLoopNoWasm153.code === 0
      && legLoop153.run.stdout === rLoopTree153.stdout && rLoopNoWasm153.stdout === rLoopTree153.stdout
      && legLoop153.run.stdout === '5\n0\n4\n16\n0\n'),
    JSON.stringify({ det: !!det153, built: legLoop153.built && legLoop153.built.code, run: legLoop153.run && { code: legLoop153.run.code, out: legLoop153.run.stdout, err: legLoop153.run.stderr.slice(0, 120) }, tree: rLoopTree153.stdout, nowasm: rLoopNoWasm153.stdout }));

  // ---- 空 Vec 直接 len(不 push) ----
  const fEmpty153 = w153('emptyonly.ming', [
    'fn main() with io {',
    '    let v: Vec[i64] = [];',
    '    print(str(v.len()));',
    '}',
    '',
  ]);
  const treeEmpty153 = runMing(['run', fEmpty153, '--tree']);
  const legEmpty153 = ccRun153(fEmpty153, 'emptyonly', 'out-empty');
  check('v153.3:空 Vec 直接 len:--emit-c exit 0、C 源含 ming_vec_lit(0, 0);有 gcc 时 --no-run 编译运行输出 "0\\n" 与 --tree 逐字一致;无 gcc 优雅跳过',
    legEmpty153.emit.code === 0 && legEmpty153.csrc.includes('ming_vec_lit(0, 0)')
      && (!det153 || (legEmpty153.built?.code === 0 && legEmpty153.run?.code === 0
        && treeEmpty153.code === 0 && legEmpty153.run.stdout === treeEmpty153.stdout && legEmpty153.run.stdout === '0\n')),
    JSON.stringify({ code: legEmpty153.emit.code, run: legEmpty153.run && { code: legEmpty153.run.code, out: legEmpty153.run.stdout }, tree: treeEmpty153.stdout, err: legEmpty153.emit.stderr.slice(0, 120) }));

  // ---- 空 Vec 下标越界 M4003 行为与 tree 一致(首行逐字) ----
  const fOob153 = w153('emptyoob.ming', [
    'fn main() with io {',
    '    let v: Vec[i64] = [];',
    '    print(str(v[0]));',
    '}',
    '',
  ]);
  const treeOob153 = runMing(['run', fOob153, '--tree']);
  const legOob153 = ccRun153(fOob153, 'emptyoob', 'out-oob');
  check('v153.4:空 Vec 下标越界 M4003 与 tree 一致:有 gcc 时 --no-run 编译成功、exe exit 101 且 stderr 首行与 --tree 首行逐字相等(含 M4003 与 长度 0,访问 0);无 gcc 优雅跳过',
    !det153 || (legOob153.emit.code === 0 && legOob153.built?.code === 0 && legOob153.run?.code === 101
      && treeOob153.code === 101 && first153(legOob153.run) === first153(treeOob153)
      && first153(legOob153.run).includes('M4003') && first153(legOob153.run).includes('长度 0,访问 0')),
    JSON.stringify({ det: !!det153, emit: legOob153.emit.code, built: legOob153.built && legOob153.built.code, run: legOob153.run && { code: legOob153.run.code, first: first153(legOob153.run) }, t: { code: treeOob153.code, first: first153(treeOob153) } }));

  // ---- BLOCKER-1 回退负例:Vec[u8] let 标注仍 C1 拒绝(不得新接受) ----
  // 语义背景:u8 元素算术按 u8 溢出语义(tree/VM M4002 exit101);若 C 以 i64 载体接收该标注
  // 会静默输出 i64 结果(200+100=300)——按契约撤销标注,下列五形态的标注均须 C1 具名拒绝。
  const u8Cases153 = [
    ['add', ['let v: Vec[u8] = [200, 100];', 'print(str(v[0] + v[1]));']],
    ['sub', ['let v: Vec[u8] = [1, 2];', 'print(str(v[0] - v[1]));']],
    ['mul', ['let v: Vec[u8] = [20, 20];', 'print(str(v[0] * v[1]));']],
    ['shl', ['let v: Vec[u8] = [1, 8];', 'print(str(v[0] << v[1]));']],
    ['getadd', ['let v: Vec[u8] = [200, 100];', 'print(str(v.get(0).unwrap() + v.get(1).unwrap()));']],
  ];
  const u8Res153 = u8Cases153.map(([name, body]) => {
    const f = w153('u8_' + name + '.ming', ['fn main() with io {', ...body.map((l) => '    ' + l), '}', '']);
    const tr = runMing(['run', f, '--tree']);
    const em = runMing(['cc', f, '--emit-c', '--out', path.join(D153, 'out-u8-' + name)]);
    return { name, tr, em, exists: fs.existsSync(path.join(D153, 'out-u8-' + name)) };
  });
  check('v153.5:Vec[u8] let 标注按契约回退拒绝——u8 算术五形态(200+100 / 1-2 / 20*20 / 1<<8 / get().unwrap()+get().unwrap())在 tree 均 checker 通过并 exit 101 M4002(非静默回绕),ming cc --emit-c 均 exit 1 且具名 C1 "let 标注 Vec(C2 仅数值/str/Vec[i64])"、不产 C 源/目录(不再静默按 i64 执行)',
    u8Res153.every((x) => x.tr.code === 101 && x.tr.stderr.includes('M4002')
      && x.em.code === 1 && x.em.stderr.includes('C1 不支持该程序形态')
      && x.em.stderr.includes('let 标注 Vec(C2 仅数值/str/Vec[i64])') && !x.exists),
    JSON.stringify(u8Res153.map((x) => ({ n: x.name, tree: [x.tr.code, first153(x.tr)], em: [x.em.code, x.em.stderr.slice(0, 100)], exists: x.exists }))));

  // ---- Vec[u8] 只读/空字面量标注与 mut 形态同样 C1 拒绝(标注回退后无入口) ----
  const fU8Read153 = w153('vecu8read.ming', [
    'fn main() with io {',
    '    let v: Vec[u8] = [65, 66, 67];',
    '    print(str(v.len()));',
    '    print(str(v[0]));',
    '    let e: Vec[u8] = [];',
    '    print(str(e.len()));',
    '    print(str(e.is_empty()));',
    '}',
    '',
  ]);
  const rU8Read153 = runMing(['cc', fU8Read153, '--emit-c', '--out', path.join(D153, 'out-u8read')]);
  const fU8Push153 = w153('vecu8push.ming', [
    'fn main() with io {',
    '    let mut v: Vec[u8] = [];',
    '    v.push(65);',
    '    print(str(v.len()));',
    '}',
    '',
  ]);
  const rU8Push153 = runMing(['cc', fU8Push153, '--emit-c', '--out', path.join(D153, 'out-u8push')]);
  check('v153.6:Vec[u8] let 标注无例外——非空只读(len/下标读)/空 Vec[u8] len/is_empty/let mut v: Vec[u8] = [] 后 push 全部在 cc --emit-c exit 1 具名 C1 "let 标注 Vec(C2 仅数值/str/Vec[i64])"(标注回退,不进发射);均不产 C 源/目录',
    rU8Read153.code === 1 && rU8Read153.stderr.includes('C1 不支持该程序形态') && rU8Read153.stderr.includes('let 标注 Vec(C2 仅数值/str/Vec[i64])')
      && rU8Push153.code === 1 && rU8Push153.stderr.includes('C1 不支持该程序形态') && rU8Push153.stderr.includes('let 标注 Vec(C2 仅数值/str/Vec[i64])')
      && !fs.existsSync(path.join(D153, 'out-u8read')) && !fs.existsSync(path.join(D153, 'out-u8push')),
    JSON.stringify({ read: [rU8Read153.code, rU8Read153.stderr.slice(0, 140)], push: [rU8Push153.code, rU8Push153.stderr.slice(0, 140)] }));

  // ---- 不支持形态仍 C1 具名拒绝(防放宽过度):Vec[f64]/Vec[bool] 标注 / 闭包 ----
  // (P2-2b:Vec[str] 局部构造/push/join 已支持,见 §166;此处改用仍不支持的标量元素 Vec 标注作对照)
  const fVf64_153 = w153('vecf64.ming', [
    'fn main() with io {',
    '    let v: Vec[f64] = [];',
    '    print(str(v.len()));',
    '}',
    '',
  ]);
  const rVf64_153 = runMing(['cc', fVf64_153, '--emit-c', '--out', path.join(D153, 'out-vf64')]);
  const fVbool153 = w153('vecbool.ming', [
    'fn main() with io {',
    '    let v: Vec[bool] = [];',
    '    print(str(v.len()));',
    '}',
    '',
  ]);
  const rVbool153 = runMing(['cc', fVbool153, '--emit-c', '--out', path.join(D153, 'out-vbool')]);
  const fClo153 = w153('closure.ming', [
    'fn main() with io {',
    '    let f = (x: i64) => x + 1;',
    '    print(str(f(1)));',
    '}',
    '',
  ]);
  const rClo153 = runMing(['cc', fClo153, '--emit-c', '--out', path.join(D153, 'out-clo')]);
  check('v153.7:不支持形态仍 C1 具名拒绝(防放宽过度):Vec[f64]/Vec[bool] 空字面量标注 → "let 标注 Vec(C2 仅数值/str/Vec[i64])";闭包 → "let 推导 null";均 exit 1 且不产 C 源/目录(P2-2b 后 Vec[str] 已支持,见 §166)',
    rVf64_153.code === 1 && rVf64_153.stderr.includes('C1 不支持该程序形态') && rVf64_153.stderr.includes('let 标注 Vec(C2 仅数值/str/Vec[i64])')
      && rVbool153.code === 1 && rVbool153.stderr.includes('C1 不支持该程序形态') && rVbool153.stderr.includes('let 标注 Vec(C2 仅数值/str/Vec[i64])')
      && rClo153.code === 1 && rClo153.stderr.includes('C1 不支持该程序形态') && rClo153.stderr.includes('let 推导 null')
      && !fs.existsSync(path.join(D153, 'out-vf64')) && !fs.existsSync(path.join(D153, 'out-vbool')) && !fs.existsSync(path.join(D153, 'out-clo')),
    JSON.stringify({ vf64: [rVf64_153.code, rVf64_153.stderr.slice(0, 120)], vbool: [rVbool153.code, rVbool153.stderr.slice(0, 120)], clo: [rClo153.code, rClo153.stderr.slice(0, 120)] }));

  // ---- 无标注空 Vec 仍被 checker 拒绝 M3003(类型推断不放宽) ----
  const fUnann153 = w153('unannotated.ming', [
    'fn main() with io {',
    '    let v = [];',
    '    print(str(v.len()));',
    '}',
    '',
  ]);
  const rUnann153 = runMing(['cc', fUnann153, '--emit-c', '--out', path.join(D153, 'out-unann')]);
  check('v153.8:无类型标注的空 Vec(let v = [];)仍被 checker 拒绝 M3003(不因空 Vec 扩面而放宽类型推断);cc --emit-c exit 1 且不产 C 源/目录',
    rUnann153.code === 1 && rUnann153.stderr.includes('M3003') && !fs.existsSync(path.join(D153, 'out-unann')),
    JSON.stringify({ code: rUnann153.code, err: rUnann153.stderr.slice(0, 160), exists: fs.existsSync(path.join(D153, 'out-unann')) }));

  // ---- 非空 Vec 字面量路径不变:数组 + ming_vec_lit(__a<n>, 3) ----
  const fNon153 = w153('nonempty.ming', [
    'fn main() with io {',
    '    let v: Vec[i64] = [1, 2, 3];',
    '    print(str(v[2]));',
    '}',
    '',
  ]);
  const rNonTree153 = runMing(['run', fNon153, '--tree']);
  const legNon153 = ccRun153(fNon153, 'nonempty', 'out-nonempty');
  check('v153.9:非空 Vec 字面量发射不变:--emit-c exit 0、C 源含 ming_vec_lit(__a<n>, 3) 且不含 ming_vec_lit(0, 0);有 gcc 时编译运行输出 "3\\n" 与 --tree 一致;无 gcc 优雅跳过',
    legNon153.emit.code === 0 && /ming_vec_lit\(__a\d+, 3\)/.test(legNon153.csrc) && !legNon153.csrc.includes('ming_vec_lit(0, 0)')
      && (!det153 || (legNon153.built?.code === 0 && legNon153.run?.code === 0
        && rNonTree153.code === 0 && legNon153.run.stdout === rNonTree153.stdout && legNon153.run.stdout === '3\n')),
    JSON.stringify({ emit: legNon153.emit.code, hasLit: /ming_vec_lit\(__a\d+, 3\)/.test(legNon153.csrc), run: legNon153.run && { code: legNon153.run.code, out: legNon153.run.stdout } }));

  // ---- 审查 MINOR-5:容器相等/不等比较 → 具名 C1 拒绝(不再输出裸 struct 比较的坏 C) ----
  const fEq153 = w153('veceq.ming', [
    'fn main() with io {',
    '    let v: Vec[i64] = [1];',
    '    let w: Vec[i64] = [1];',
    '    print(str(v == w));',
    '    print(str(v != w));',
    '    if v == w { print("eq"); }',
    '    print("done");',
    '}',
    '',
  ]);
  const treeEq153 = runMing(['run', fEq153, '--tree']);
  const rEq153 = runMing(['cc', fEq153, '--emit-c', '--out', path.join(D153, 'out-veceq')]);
  const fEqNe153 = w153('veceqne.ming', [
    'fn main() with io {',
    '    let v: Vec[i64] = [1];',
    '    let w: Vec[i64] = [1];',
    '    print(str(v != w));',
    '}',
    '',
  ]);
  const rEqNe153 = runMing(['cc', fEqNe153, '--emit-c', '--out', path.join(D153, 'out-veceqne')]);
  const fEqCond153 = w153('veceqcond.ming', [
    'fn main() with io {',
    '    let v: Vec[i64] = [1];',
    '    let w: Vec[i64] = [1];',
    '    if v != w { print("ne"); }',
    '    print("done");',
    '}',
    '',
  ]);
  const rEqCond153 = runMing(['cc', fEqCond153, '--emit-c', '--out', path.join(D153, 'out-veceqcond')]);
  check('v153.10:容器相等/不等具名 C1 拒绝(MINOR-5):Vec[i64] ==/!= 表达式位与 if 条件位均 cc --emit-c exit 1 具名 "Vec/容器 ==|!= 比较(C 后端不支持 vi64 值比较)"(不再 exit 0 输出非法 C);tree 对同程序正常输出 true/false/eq/done;均不产 C 源/目录',
    treeEq153.code === 0 && treeEq153.stdout === 'true\nfalse\neq\ndone\n'
      && rEq153.code === 1 && rEq153.stderr.includes('C1 不支持该程序形态') && rEq153.stderr.includes('Vec/容器 == 比较(C 后端不支持 vi64 值比较)')
      && rEqNe153.code === 1 && rEqNe153.stderr.includes('C1 不支持该程序形态') && rEqNe153.stderr.includes('Vec/容器 != 比较(C 后端不支持 vi64 值比较)')
      && rEqCond153.code === 1 && rEqCond153.stderr.includes('Vec/容器 != 比较(C 后端不支持 vi64 值比较)')
      && !fs.existsSync(path.join(D153, 'out-veceq')) && !fs.existsSync(path.join(D153, 'out-veceqne')) && !fs.existsSync(path.join(D153, 'out-veceqcond')),
    JSON.stringify({ tree: [treeEq153.code, treeEq153.stdout], eq: [rEq153.code, rEq153.stderr.slice(0, 160)], ne: [rEqNe153.code, rEqNe153.stderr.slice(0, 160)], cond: [rEqCond153.code, rEqCond153.stderr.slice(0, 160)] }));

  try { fs.rmSync(D153, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

