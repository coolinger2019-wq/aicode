secBegin('154');
{
  // plan §31.2:`ming build --target native` 静态子集 AOT(与 ming cc 同 C 资格/发射单源)。
  // 临时目录;有 gcc 才做编译/运行断言,无 gcc 优雅跳过(仅缺编译器具名错误断言改在无 gcc 环境跑)。
  // 无端口/无监听 → PAR_GROUPS 组3。
  // 规范化 macOS /var → /private/var 符号链接:子进程 process.cwd() 返回物理路径,
  // 默认 cwd 产物路径必须与测试用 D154 拼出的期望一致(CI #254/#255 v154.5/v154.13)。
  const D154 = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ming-sec154-')));
  const det154 = (() => {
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
  const exeSuf154 = process.platform === 'win32' ? '.exe' : '';
  const loopLines154 = [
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
  ];
  const f154 = path.join(D154, 'loop154.ming');
  fs.writeFileSync(f154, loopLines154.join('\n'), 'utf8');
  const tree154 = runMing(['run', f154, '--tree']);
  const nowasm154 = runMing(['run', f154, '--no-wasm']);

  // ---- v154.1 文件模式 + --out + --json 协议 ----
  const out154a = path.join(D154, 'native');
  const jb154 = runMing(['build', '--target', 'native', f154, '--out', out154a, '--json']);
  let j154 = null; try { j154 = JSON.parse(jb154.stdout); } catch { /* 断言报错 */ }
  const cFile154a = path.join(out154a, 'loop154.c');
  const exe154a = path.join(out154a, 'loop154' + exeSuf154);
  check('v154.1:build --target native <f> --out <tmp>/native --json → exit 0、stdout 纯 JSON(可 parse、2 空格缩进、尾换行、无时间戳/无额外文本)、键序固定 ok,target,entry,out_dir,c_file,exe,eligible,compiler,diagnostics、ok:true/target:native/entry 原样/out_dir 正确/eligible>=1/c_file+exe 存在绝对路径/compiler 非空/diagnostics 空、stderr 空;无 gcc 优雅跳过',
    !det154 || (jb154.code === 0 && jb154.stderr === ''
      && jb154.stdout.endsWith('\n') && jb154.stdout.trim().startsWith('{') && jb154.stdout.trim().endsWith('}')
      && j154 && !/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(jb154.stdout)
      && Object.keys(j154).join(',') === 'ok,target,entry,out_dir,c_file,exe,eligible,compiler,diagnostics'
      && j154.ok === true && j154.target === 'native' && j154.entry === f154
      && j154.out_dir === out154a && j154.c_file === cFile154a && j154.exe === exe154a
      && j154.eligible >= 1 && typeof j154.compiler === 'string' && j154.compiler.length > 0
      && Array.isArray(j154.diagnostics) && j154.diagnostics.length === 0
      && fs.existsSync(cFile154a) && fs.existsSync(exe154a)),
    JSON.stringify({ det: !!det154, code: jb154.code, stderr: jb154.stderr.slice(0, 160), keys: j154 ? Object.keys(j154) : null, j: j154 && { ok: j154.ok, target: j154.target, entry: j154.entry, out_dir: j154.out_dir, c_file: j154.c_file, exe: j154.exe, eligible: j154.eligible, compiler: j154.compiler, diagnostics: j154.diagnostics } }));
  let cBytes154a = null;
  try { cBytes154a = fs.readFileSync(cFile154a); } catch { cBytes154a = null; }

  // ---- v154.2 重复构建:确定性 + 目标已存在 exe 的覆盖(Windows 先删后 rename) ----
  const jb154b = runMing(['build', '--target', 'native', f154, '--out', out154a, '--json']);
  let j154b = null; try { j154b = JSON.parse(jb154b.stdout); } catch { /* 断言报错 */ }
  check('v154.2:同输入重复构建(目标 exe 已存在 → Win32 先删后 rename 覆盖):exit 0、两次 stdout 逐字相同(无时间戳/pid)且 .c 逐字节相同;exe 仍存在;无 gcc 优雅跳过',
    !det154 || (jb154b.code === 0 && jb154b.stderr === '' && jb154b.stdout === jb154.stdout
      && j154b && j154b.ok === true && cBytes154a && fs.existsSync(cFile154a)
      && Buffer.compare(cBytes154a, fs.readFileSync(cFile154a)) === 0 && fs.existsSync(exe154a)),
    JSON.stringify({ det: !!det154, code: jb154b.code, sameStdout: jb154b.stdout === jb154.stdout, sameC: !!(cBytes154a && fs.existsSync(cFile154a) && Buffer.compare(cBytes154a, fs.readFileSync(cFile154a)) === 0), exists: fs.existsSync(exe154a) }));

  // ---- v154.3 运行 native exe:stdout 与 --tree / --no-wasm 逐字一致 ----
  let run154a = null;
  if (det154 && fs.existsSync(exe154a)) {
    const rr = spawnSync(exe154a, [], { encoding: 'utf8', timeout: 30000, cwd: D154 });
    run154a = { code: rr.status, stdout: rr.stdout ?? '', stderr: rr.stderr ?? '' };
  }
  check('v154.3:运行 native exe → exit 0、stdout 与 ming run --tree / --no-wasm 逐字一致(5/0/4/16/0)、stderr 空;tree 与 --no-wasm 亦 exit 0 且一致;无 gcc 优雅跳过',
    !det154 || (run154a && run154a.code === 0 && run154a.stderr === ''
      && tree154.code === 0 && nowasm154.code === 0
      && run154a.stdout === tree154.stdout && nowasm154.stdout === tree154.stdout
      && run154a.stdout === '5\n0\n4\n16\n0\n'),
    JSON.stringify({ det: !!det154, run: run154a, tree: tree154.stdout, tcode: tree154.code, nowasm: nowasm154.stdout }));

  // ---- v154.4 文本模式输出 ----
  const out154t = path.join(D154, 'native-text');
  const tb154 = runMing(['build', '--target', 'native', f154, '--out', out154t]);
  const cFile154t = path.join(out154t, 'loop154.c');
  const exe154t = path.join(out154t, 'loop154' + exeSuf154);
  check('v154.4:文本模式 → exit 0、stdout 含 "native 目标构建通过:<exe>(1 个 eligible 函数)" + c_file/exe 两行 + "运行:<exe>" 提示、stderr 空且 c/exe 存在;无 gcc 优雅跳过',
    !det154 || (tb154.code === 0 && tb154.stderr === ''
      && tb154.stdout.includes(`native 目标构建通过:${exe154t}(1 个 eligible 函数)`)
      && tb154.stdout.includes(`  ${cFile154t}`) && tb154.stdout.includes(`  ${exe154t}`)
      && tb154.stdout.includes(`运行:${exe154t}`)
      && fs.existsSync(cFile154t) && fs.existsSync(exe154t)),
    JSON.stringify({ det: !!det154, code: tb154.code, out: tb154.stdout, err: tb154.stderr.slice(0, 120) }));

  // ---- v154.5 省 --out:默认 <cwd>/dist/native/<base><suffix> ----
  const cwd154 = path.join(D154, 'cwd-default');
  fs.mkdirSync(cwd154, { recursive: true });
  const jdef154b = runMing(['build', '--target', 'native', f154, '--json'], { cwd: cwd154 });
  let jdef154 = null; try { jdef154 = JSON.parse(jdef154b.stdout); } catch { /* 断言报错 */ }
  const defOut154 = path.join(cwd154, 'dist', 'native');
  const defExe154 = path.join(defOut154, 'loop154' + exeSuf154);
  const defC154 = path.join(defOut154, 'loop154.c');
  check('v154.5:省 --out(临时 cwd 运行 CLI)→ 默认写 <cwd>/dist/native/<base><suffix>;--json out_dir/c_file/exe 指向该目录且产物存在;无 gcc 优雅跳过',
    !det154 || (jdef154b.code === 0 && jdef154b.stderr === '' && jdef154
      && jdef154.ok === true && jdef154.target === 'native'
      && jdef154.out_dir === defOut154 && jdef154.c_file === defC154 && jdef154.exe === defExe154
      && fs.existsSync(defC154) && fs.existsSync(defExe154)),
    JSON.stringify({ det: !!det154, code: jdef154b.code, out_dir: jdef154 && jdef154.out_dir, expected: defOut154, err: jdef154b.stderr.slice(0, 120) }));

  // ---- v154.6/v154.7 不支持形态:闭包 / struct → 具名 C1 拒绝且无产物(tree/VM 上合法但 C 子集外) ----
  const fClo154 = path.join(D154, 'closure154.ming');
  fs.writeFileSync(fClo154, ['fn main() with io {', '    let f = (x: i64) => x + 1;', '    print(str(f(1)));', '}', ''].join('\n'), 'utf8');
  const outClo154 = path.join(D154, 'closure-out');
  const rCloT154 = runMing(['build', '--target', 'native', fClo154, '--out', outClo154]);
  const rCloJ154 = runMing(['build', '--target', 'native', fClo154, '--out', outClo154, '--json']);
  let jClo154 = null; try { jClo154 = JSON.parse(rCloJ154.stdout); } catch { /* 断言报错 */ }
  check('v154.6:不支持形态(闭包 let f = (x: i64) => x + 1;)→ exit 1、文本 stderr 含 "native 目标"/"C1 不支持该程序形态"/"完整语义请用 ming run 或 ming build 字节码 AOT";--json {ok:false,error} 同含且 stderr 空;不创建输出目录/无 .c/exe',
    rCloT154.code === 1 && rCloT154.stdout === '' && rCloT154.stderr.includes('native 目标')
      && rCloT154.stderr.includes('C1 不支持该程序形态') && rCloT154.stderr.includes('完整语义请用 ming run 或 ming build 字节码 AOT')
      && rCloJ154.code === 1 && rCloJ154.stderr === '' && jClo154 && jClo154.ok === false
      && jClo154.error.includes('native 目标') && jClo154.error.includes('C1 不支持该程序形态')
      && !fs.existsSync(outClo154),
    JSON.stringify({ code: rCloT154.code, err: rCloT154.stderr.slice(0, 200), j: jClo154, exists: fs.existsSync(outClo154) }));
  const fSt154 = path.join(D154, 'struct154.ming');
  fs.writeFileSync(fSt154, ['struct P { x: i64 }', 'fn main() with io {', '    let p = P { x: 1 };', '    print(str(p.x));', '}', ''].join('\n'), 'utf8');
  const outSt154 = path.join(D154, 'struct-out');
  const rStT154 = runMing(['build', '--target', 'native', fSt154, '--out', outSt154]);
  const rStJ154 = runMing(['build', '--target', 'native', fSt154, '--out', outSt154, '--json']);
  let jSt154 = null; try { jSt154 = JSON.parse(rStJ154.stdout); } catch { /* 断言报错 */ }
  check('v154.7:不支持形态(struct 值)→ exit 1、文本含 "native 目标" 与 "C1";--json {ok:false,error} 含 native 目标/C1;不创建输出目录/无 .c/exe',
    rStT154.code === 1 && rStT154.stderr.includes('native 目标') && rStT154.stderr.includes('C1')
      && rStJ154.code === 1 && jSt154 && jSt154.ok === false && jSt154.error.includes('native 目标') && jSt154.error.includes('C1')
      && !fs.existsSync(outSt154),
    JSON.stringify({ code: rStT154.code, err: rStT154.stderr.slice(0, 200), j: jSt154, exists: fs.existsSync(outSt154) }));

  // ---- v154.8 checker error 前置:diagnostics + exit 1 + 无产物 ----
  const fBad154 = path.join(D154, 'bad154.ming');
  fs.writeFileSync(fBad154, ['fn f(x: i64) -> i64 { return "s"; }', 'fn main() with io { print(str(f(1))); }', ''].join('\n'), 'utf8');
  const outBadT154 = path.join(D154, 'bad-out-t');
  const outBadJ154 = path.join(D154, 'bad-out-j');
  const rBadT154 = runMing(['build', '--target', 'native', fBad154, '--out', outBadT154]);
  const rBadJ154 = runMing(['build', '--target', 'native', fBad154, '--out', outBadJ154, '--json']);
  let jBad154 = null; try { jBad154 = JSON.parse(rBadJ154.stdout); } catch { /* 断言报错 */ }
  check('v154.8:check error(类型错)→ exit 1;文本 stderr 含诊断 M3002、stdout 空;--json {ok:false,exit_code:1,diagnostics:[M3002]}(无 error 键)、stderr 空;两模式均不创建输出目录/无 .c/exe',
    rBadT154.code === 1 && rBadT154.stdout === '' && rBadT154.stderr.includes('M3002')
      && rBadJ154.code === 1 && rBadJ154.stderr === '' && jBad154 && jBad154.ok === false
      && jBad154.exit_code === 1 && jBad154.error === undefined
      && Array.isArray(jBad154.diagnostics) && jBad154.diagnostics.some((d) => d.code === 'M3002')
      && !fs.existsSync(outBadT154) && !fs.existsSync(outBadJ154),
    JSON.stringify({ t: [rBadT154.code, rBadT154.stderr.slice(0, 100)], j: jBad154 && { ok: jBad154.ok, exit_code: jBad154.exit_code, codes: jBad154.diagnostics?.map((d) => d.code), err: jBad154.error }, ex: [fs.existsSync(outBadT154), fs.existsSync(outBadJ154)] }));

  // ---- v154.9 未知 target 消息更新为 (可用: web, native) ----
  const outNope154 = path.join(D154, 'nope-out');
  const rNopeT154 = runMing(['build', '--target', 'nope', f154, '--out', outNope154]);
  const rNopeJ154 = runMing(['build', '--target', 'nope', f154, '--out', outNope154, '--json']);
  let jNope154 = null; try { jNope154 = JSON.parse(rNopeJ154.stdout); } catch { /* 断言报错 */ }
  check('v154.9:未知 target → exit 1 具名 "未知目标 \\"nope\\"(可用: web, native)"(文本 stderr / --json {ok:false,error});不创建输出目录',
    rNopeT154.code === 1 && rNopeT154.stderr.includes('未知目标 "nope"') && rNopeT154.stderr.includes('(可用: web, native)')
      && rNopeJ154.code === 1 && rNopeJ154.stderr === '' && jNope154 && jNope154.ok === false
      && jNope154.error.includes('(可用: web, native)') && !fs.existsSync(outNope154),
    JSON.stringify({ code: rNopeT154.code, err: rNopeT154.stderr.slice(0, 140), j: jNope154, exists: fs.existsSync(outNope154) }));

  // ---- v154.10 --clean-cache 与 native 互斥 ----
  const outCC154 = path.join(D154, 'cc-out');
  const rCCT154 = runMing(['build', '--target', 'native', f154, '--out', outCC154, '--clean-cache']);
  const rCCJ154 = runMing(['build', '--target', 'native', f154, '--out', outCC154, '--clean-cache', '--json']);
  let jCC154 = null; try { jCC154 = JSON.parse(rCCJ154.stdout); } catch { /* 断言报错 */ }
  check('v154.10:--clean-cache 与 --target native 互斥 → exit 1、stderr 含 "--clean-cache"/"不适用"/"native";--json {ok:false,error} 同含且 stderr 空;不创建输出目录',
    rCCT154.code === 1 && rCCT154.stderr.includes('--clean-cache') && rCCT154.stderr.includes('不适用') && rCCT154.stderr.includes('native')
      && rCCJ154.code === 1 && rCCJ154.stderr === '' && jCC154 && jCC154.ok === false && jCC154.error.includes('--clean-cache')
      && !fs.existsSync(outCC154),
    JSON.stringify({ code: rCCT154.code, err: rCCT154.stderr.slice(0, 160), j: jCC154, exists: fs.existsSync(outCC154) }));

  // ---- v154.11 --help / usage 含 native ----
  const rHelp154 = runMing(['--help']);
  const rHelpB154 = runMing(['help']);
  check('v154.11:--help/help exit 0、stderr 空;usage 含 "--target web|native"、native 目标说明(gcc/clang、docs/native-target.md、可用: web, native)且仍含 web 说明',
    rHelp154.code === 0 && rHelp154.stderr === '' && rHelpB154.code === 0 && rHelpB154.stdout === rHelp154.stdout
      && rHelp154.stdout.includes('--target web|native')
      && rHelp154.stdout.includes('ming build --target native')
      && rHelp154.stdout.includes('docs/native-target.md')
      && rHelp154.stdout.includes('可用: web, native')
      && rHelp154.stdout.includes('ming build --target web'),
    JSON.stringify({ code: rHelp154.code, hasWebNative: rHelp154.stdout.includes('--target web|native'), hasNativeDesc: rHelp154.stdout.includes('ming build --target native'), hasDoc: rHelp154.stdout.includes('docs/native-target.md') }));

  // ---- v154.12 忽略不适用旗标(非 json stderr 提示;--title 不影响产物) ----
  const outIg154 = path.join(D154, 'native-ignored');
  const rIgT154 = runMing(['build', '--target', 'native', f154, '--out', outIg154, '--with-source', '--no-opt', '--no-dist', '--title', 'T154']);
  const rIgJ154 = runMing(['build', '--target', 'native', f154, '--out', outIg154, '--with-source', '--no-opt', '--no-dist', '--title', 'T154', '--json']);
  let jIg154 = null; try { jIg154 = JSON.parse(rIgJ154.stdout); } catch { /* 断言报错 */ }
  const igC154 = path.join(outIg154, 'loop154.c');
  check('v154.12:--with-source/--no-opt/--no-dist/--title 在 native 下忽略:非 json exit 0、stderr 含 "[native] 忽略" 与四个旗标名;--json stderr 空且 JSON 成功;--title 不影响产物(.c 与基线构建逐字节相同);无 gcc 优雅跳过',
    !det154 || (rIgT154.code === 0 && rIgT154.stderr.includes('[native] 忽略')
      && ['--with-source', '--no-opt', '--no-dist', '--title'].every((f) => rIgT154.stderr.includes(f))
      && rIgT154.stdout.includes('native 目标构建通过')
      && rIgJ154.code === 0 && rIgJ154.stderr === '' && jIg154 && jIg154.ok === true && jIg154.target === 'native'
      && fs.existsSync(igC154) && cBytes154a && Buffer.compare(cBytes154a, fs.readFileSync(igC154)) === 0),
    JSON.stringify({ det: !!det154, t: [rIgT154.code, rIgT154.stderr.slice(0, 200)], j: [rIgJ154.code, rIgJ154.stderr.slice(0, 100), jIg154 && jIg154.ok], exists: fs.existsSync(igC154) }));

  // ---- v154.13 项目模式:无位置参数 + ming.toml → 清单入口 + 默认 <proj>/dist/native ----
  const P154 = path.join(D154, 'proj154');
  fs.mkdirSync(P154, { recursive: true });
  fs.writeFileSync(path.join(P154, 'ming.toml'), '[project]\nname = "native154"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
  fs.writeFileSync(path.join(P154, 'main.ming'), loopLines154.join('\n'), 'utf8');
  const rPj154b = runMing(['build', '--target', 'native', '--json'], { cwd: P154 });
  let jPj154 = null; try { jPj154 = JSON.parse(rPj154b.stdout); } catch { /* 断言报错 */ }
  const projOut154 = path.join(P154, 'dist', 'native');
  const projC154 = path.join(projOut154, 'main.c');
  const projExe154 = path.join(projOut154, 'main' + exeSuf154);
  let pjRun154 = null;
  if (det154 && fs.existsSync(projExe154)) {
    const rr = spawnSync(projExe154, [], { encoding: 'utf8', timeout: 30000, cwd: P154 });
    pjRun154 = { code: rr.status, stdout: rr.stdout ?? '', stderr: rr.stderr ?? '' };
  }
  check('v154.13:项目模式(无位置参数 + ming.toml)→ 清单入口 path.resolve(proj/main.ming)、默认输出 <项目根>/dist/native/main.c + main<suffix>;--json entry/out_dir/c_file/exe 正确;运行 exe 输出与 --tree 一致(5/0/4/16/0);无 gcc 优雅跳过',
    !det154 || (rPj154b.code === 0 && rPj154b.stderr === '' && jPj154 && jPj154.ok === true && jPj154.target === 'native'
      && jPj154.entry === path.join(P154, 'main.ming') && jPj154.out_dir === projOut154
      && jPj154.c_file === projC154 && jPj154.exe === projExe154
      && fs.existsSync(projC154) && fs.existsSync(projExe154)
      && pjRun154 && pjRun154.code === 0 && pjRun154.stdout === '5\n0\n4\n16\n0\n'),
    JSON.stringify({ det: !!det154, code: rPj154b.code, err: rPj154b.stderr.slice(0, 160), j: jPj154 && { entry: jPj154.entry, out_dir: jPj154.out_dir, c_file: jPj154.c_file, exe: jPj154.exe }, run: pjRun154 }));

  // ---- v154.14 多入口 / 入口不存在 → 具名 exit 1 无产物 ----
  const outMulti154 = path.join(D154, 'multi-out');
  const rMulti154 = runMing(['build', '--target', 'native', f154, fClo154, '--out', outMulti154]);
  const fMiss154 = path.join(D154, 'missing.ming');
  const outMiss154 = path.join(D154, 'missing-out');
  const rMiss154 = runMing(['build', '--target', 'native', fMiss154, '--out', outMiss154]);
  check('v154.14:多个入口文件 → exit 1 具名 "最多接受一个入口文件";入口不存在 → exit 1 具名 "native 目标: 入口文件不存在";两者均不创建输出目录',
    rMulti154.code === 1 && rMulti154.stderr.includes('最多接受一个入口文件')
      && rMiss154.code === 1 && rMiss154.stderr.includes('native 目标: 入口文件不存在')
      && !fs.existsSync(outMulti154) && !fs.existsSync(outMiss154),
    JSON.stringify({ multi: [rMulti154.code, rMulti154.stderr.slice(0, 100)], miss: [rMiss154.code, rMiss154.stderr.slice(0, 120)] }));

  // ---- v154.15 非 build/cc 命令带 --target 拒绝消息同步 ----
  const rRunT154 = runMing(['run', f154, '--target', 'native']);
  const rChkT154 = runMing(['check', f154, '--target', 'native']);
  check('v154.15:非 build/cc 命令带 --target → exit 1 具名拒绝(run/check);消息含 "--target 只用于"、"web|native"、"不支持 --target"',
    [rRunT154, rChkT154].every((r) => r.code === 1 && r.stderr.includes('--target 只用于') && r.stderr.includes('web|native') && r.stderr.includes('不支持 --target')),
    JSON.stringify([rRunT154.stderr.slice(0, 140), rChkT154.stderr.slice(0, 140)]));

  // ---- v154.16 缺编译器(仅在无 gcc 环境执行此断言;有 gcc 环境跳过但通过) ----
  let noccOk154 = true;
  if (!det154) {
    const outNoCC154 = path.join(D154, 'nocc-out');
    const rNoCC154 = runMing(['build', '--target', 'native', f154, '--out', outNoCC154]);
    noccOk154 = rNoCC154.code === 1 && rNoCC154.stderr.includes('native 目标: 未找到 C 编译器') && !fs.existsSync(outNoCC154);
  }
  check('v154.16:缺 C 编译器环境 → 具名 "native 目标: 未找到 C 编译器(需要 gcc 或 clang;可设 MING_CC 指向编译器路径)" exit 1 且不创建输出目录;本机有 gcc 时本断言条件跳过(仍计通过)',
    noccOk154, 'det=' + det154);

  // ---- v154.17 审查 MAJOR-1:--out 为已存在普通文件 → 具名 fail(JSON 合法/无裸栈) ----
  const outFile154 = path.join(D154, 'out-is-a-file');
  fs.writeFileSync(outFile154, 'not a directory', 'utf8');
  const rOutFT154 = runMing(['build', '--target', 'native', f154, '--out', outFile154]);
  const rOutFJ154 = runMing(['build', '--target', 'native', f154, '--out', outFile154, '--json']);
  let jOutF154 = null; try { jOutF154 = JSON.parse(rOutFJ154.stdout); } catch { /* 断言报错 */ }
  const stack154 = (s) => /(^|\n)\s+at\s+/.test(s) || /node:internal|Error: EEXIST|TypeError/.test(s);
  check('v154.17:审查 MAJOR-1:--out 指向已存在普通文件 → 文本/--json 均 exit 1 具名 "native 目标: 无法写入输出目录/文件 \\"<path>\\""(文本 stderr / --json 合法单行 JSON {ok:false,error});stderr 无裸 Node 栈;文件未被改动;不产 .c/exe',
    rOutFT154.code === 1 && rOutFT154.stdout === '' && rOutFT154.stderr.includes('native 目标: 无法写入输出目录/文件')
      && rOutFT154.stderr.includes(outFile154) && !stack154(rOutFT154.stderr)
      && rOutFJ154.code === 1 && rOutFJ154.stderr === '' && jOutF154 && jOutF154.ok === false
      && typeof jOutF154.error === 'string' && jOutF154.error.includes('native 目标: 无法写入输出目录/文件')
      && jOutF154.error.includes(outFile154) && !stack154(rOutFJ154.stdout)
      && fs.readFileSync(outFile154, 'utf8') === 'not a directory'
      && !fs.existsSync(path.join(outFile154, 'loop154.c')),
    JSON.stringify({ t: [rOutFT154.code, rOutFT154.stderr.slice(0, 220)], j: [rOutFJ154.code, jOutF154, rOutFJ154.stderr.slice(0, 80)] }));

  // ---- v154.18 审查 MINOR-1:cc 专用旗标在 native 下具名拒绝 ----
  const ccOnlyFlags154 = ['static', 'emit-c', 'no-run', 'target-list'];
  const ccOnlyRes154 = ccOnlyFlags154.map((f) => {
    const od = path.join(D154, 'cconly-' + f);
    const r = runMing(['build', '--target', 'native', f154, '--out', od, '--' + f]);
    return { f, r, ex: fs.existsSync(od) };
  });
  const outStaticJ154 = path.join(D154, 'cconly-static-json');
  const rStaticJ154 = runMing(['build', '--target', 'native', f154, '--out', outStaticJ154, '--static', '--json']);
  let jStatic154 = null; try { jStatic154 = JSON.parse(rStaticJ154.stdout); } catch { /* 断言报错 */ }
  check('v154.18:审查 MINOR-1:cc 专用旗标 --static/--emit-c/--no-run/--target-list 在 native 下具名拒绝 → 各 exit 1、stderr 含 "native 目标不支持 --<flag>"、不创建输出目录;--static --json → exit 1、stdout 合法 JSON {ok:false,error} 含 native 目标不支持 --static、stderr 空',
    ccOnlyRes154.every((x) => x.r.code === 1 && x.r.stderr.includes(`native 目标不支持 --${x.f}`) && !x.ex)
      && rStaticJ154.code === 1 && rStaticJ154.stderr === '' && jStatic154 && jStatic154.ok === false
      && jStatic154.error.includes('native 目标不支持 --static') && !fs.existsSync(outStaticJ154),
    JSON.stringify({ flags: ccOnlyRes154.map((x) => [x.f, x.r.code, x.r.stderr.slice(0, 100), x.ex]), j: [rStaticJ154.code, jStatic154] }));

  // ---- v154.19/v154.20 审查 MINOR-2:编译失败状态(假编译器 MING_CC)—— .c 保留、临时 exe 清理、旧 exe 保留 ----
  const fakeSrc154 = path.join(D154, 'fakecc154.c');
  fs.writeFileSync(fakeSrc154, [
    '#include <stdio.h>',
    '#include <string.h>',
    'int main(int argc, char** argv) {',
    '    if (argc > 1 && strcmp(argv[1], "--version") == 0) { printf("fakecc 1.0\\n"); return 0; }',
    '    fprintf(stderr, "fakecc: simulated compile failure\\n");',
    '    return 1;',
    '}',
    '',
  ].join('\n'), 'utf8');
  let fakeExe154 = null;
  if (det154) {
    const cand = path.join(D154, 'fakecc154' + exeSuf154);
    const fc = spawnSync(det154, [fakeSrc154, '-o', cand], { encoding: 'utf8', timeout: 60000 });
    if (fc.status === 0) fakeExe154 = cand;
  }
  let fakeText154 = null, fakeTextC154 = false, fakeTextExe154 = false, fakeTextTmp154 = [];
  if (det154 && fakeExe154) {
    const outFT = path.join(D154, 'fake-text-out');
    fakeText154 = runMing(['build', '--target', 'native', f154, '--out', outFT], { env: { MING_CC: fakeExe154 } });
    fakeTextC154 = fs.existsSync(path.join(outFT, 'loop154.c'));
    fakeTextExe154 = fs.existsSync(path.join(outFT, 'loop154' + exeSuf154));
    fakeTextTmp154 = fs.existsSync(outFT) ? fs.readdirSync(outFT).filter((n) => n.includes('.tmp-')) : [];
  }
  check('v154.19:审查 MINOR-2:假编译器(MING_CC,--version 通过/编译 exit 1)文本模式 → exit 1、stderr 透传 "fakecc: simulated compile failure" 且具名 "native 目标: C 编译失败"、stdout 空;新 .c 保留、无 exe、无 .tmp-* 残留;无 gcc/假编译器编译失败时跳过',
    !det154 || (!!fakeExe154 && fakeText154 && fakeText154.code === 1 && fakeText154.stdout === ''
      && fakeText154.stderr.includes('fakecc: simulated compile failure') && fakeText154.stderr.includes('native 目标: C 编译失败')
      && fakeTextC154 && !fakeTextExe154 && fakeTextTmp154.length === 0),
    JSON.stringify({ det: !!det154, fake: !!fakeExe154, code: fakeText154 && fakeText154.code, err: fakeText154 && fakeText154.stderr.slice(0, 240), c: fakeTextC154, exe: fakeTextExe154, tmp: fakeTextTmp154 }));

  let preFake154 = null, fakeJson154 = null, oldExeRun154 = null, cChanged154 = false, cKept154 = false, oldExeStill154 = false, tmpAfter154 = [];
  if (det154 && fakeExe154) {
    const fFake154 = path.join(D154, 'fake154.ming');
    fs.writeFileSync(fFake154, loopLines154.join('\n'), 'utf8');
    const outFJ = path.join(D154, 'fake-json-out');
    preFake154 = runMing(['build', '--target', 'native', fFake154, '--out', outFJ, '--json']);
    const cPath = path.join(outFJ, 'fake154.c');
    const exePath = path.join(outFJ, 'fake154' + exeSuf154);
    const cBefore = fs.existsSync(cPath) ? fs.readFileSync(cPath) : null;
    const newLines = loopLines154.map((l) => (l.includes('print(str(v.len()));') ? '    print(str(9000));' : l));
    fs.writeFileSync(fFake154, newLines.join('\n'), 'utf8');
    fakeJson154 = runMing(['build', '--target', 'native', fFake154, '--out', outFJ, '--json'], { env: { MING_CC: fakeExe154 } });
    const cAfter = fs.existsSync(cPath) ? fs.readFileSync(cPath) : null;
    cKept154 = !!cAfter;
    cChanged154 = !!(cBefore && cAfter && Buffer.compare(cBefore, cAfter) !== 0);
    oldExeStill154 = fs.existsSync(exePath);
    tmpAfter154 = fs.existsSync(outFJ) ? fs.readdirSync(outFJ).filter((n) => n.includes('.tmp-')) : [];
    if (oldExeStill154) {
      const rr = spawnSync(exePath, [], { encoding: 'utf8', timeout: 30000 });
      oldExeRun154 = { code: rr.status, stdout: rr.stdout ?? '' };
    }
  }
  let jFake154 = null; try { jFake154 = JSON.parse(fakeJson154 ? fakeJson154.stdout : ''); } catch { /* 断言报错 */ }
  check('v154.20:审查 MINOR-2:先成功构建(真编译器,旧 exe 输出 5/0/4/16/0)后改源并用假编译器 --json 重建 → exit 1、stdout 合法 JSON {ok:false,error} 含 "native 目标: C 编译失败"、stderr 透传 fakecc 标记;新 .c 已覆盖旧 .c 且保留、无 .tmp-* 残留;上次成功旧 exe 保留且仍输出旧结果(未被本次失败覆盖/删除)',
    !det154 || (!!fakeExe154 && preFake154 && preFake154.code === 0 && fakeJson154
      && fakeJson154.code === 1 && fakeJson154.stderr.includes('fakecc: simulated compile failure')
      && jFake154 && jFake154.ok === false && jFake154.error.includes('native 目标: C 编译失败')
      && cKept154 && cChanged154 && tmpAfter154.length === 0 && oldExeStill154
      && oldExeRun154 && oldExeRun154.code === 0 && oldExeRun154.stdout === '5\n0\n4\n16\n0\n'),
    JSON.stringify({ det: !!det154, fake: !!fakeExe154, pre: preFake154 && preFake154.code, code: fakeJson154 && fakeJson154.code, err: fakeJson154 && fakeJson154.stderr.slice(0, 200), j: jFake154, cKept: cKept154, cChanged: cChanged154, tmp: tmpAfter154, old: oldExeRun154 }));

  // ---- v154.21 审查 MINOR-3:坏清单项目模式 → stderr M5001 + --json {ok:false,diagnostics:[...]}(与 web 同 projectEntry) ----
  const Pbad154 = path.join(D154, 'badproj154');
  fs.mkdirSync(Pbad154, { recursive: true });
  fs.writeFileSync(path.join(Pbad154, 'ming.toml'), '[project]\nname = ""\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
  fs.writeFileSync(path.join(Pbad154, 'main.ming'), loopLines154.join('\n'), 'utf8');
  const rBadPj154 = runMing(['build', '--target', 'native', '--json'], { cwd: Pbad154 });
  let jBadPj154 = null; try { jBadPj154 = JSON.parse(rBadPj154.stdout); } catch { /* 断言报错 */ }
  check('v154.21:审查 MINOR-3:项目模式下坏 ming.toml(name="")→ exit 1、stderr 含 M5001[invalid-manifest](无 TypeError 栈)、--json stdout 为 {ok:false,diagnostics:[M5001...]}(与 web 同 projectEntry 形状)、不创建 dist/native;不产 .c/exe',
    rBadPj154.code === 1 && rBadPj154.stderr.includes('M5001[invalid-manifest]') && !stack154(rBadPj154.stderr)
      && jBadPj154 && jBadPj154.ok === false && Array.isArray(jBadPj154.diagnostics)
      && jBadPj154.diagnostics.some((d) => d.code === 'M5001') && jBadPj154.error === undefined
      && !fs.existsSync(path.join(Pbad154, 'dist', 'native')),
    JSON.stringify({ code: rBadPj154.code, err: rBadPj154.stderr.slice(0, 160), j: jBadPj154 && { ok: jBadPj154.ok, codes: jBadPj154.diagnostics?.map((d) => d.code), keys: Object.keys(jBadPj154) }, ex: fs.existsSync(path.join(Pbad154, 'dist', 'native')) }));

  // ---- v154.22 审查 BLOCKER-1:native 对 Vec[u8] 标注(200+100)具名 C1 拒绝,不静默按 i64 编译 ----
  const fU8Nat154 = path.join(D154, 'u8native154.ming');
  fs.writeFileSync(fU8Nat154, ['fn main() with io {', '    let v: Vec[u8] = [200, 100];', '    print(str(v[0] + v[1]));', '}', ''].join('\n'), 'utf8');
  const outU8Nat154 = path.join(D154, 'u8native-out');
  const rU8Nat154 = runMing(['build', '--target', 'native', fU8Nat154, '--out', outU8Nat154, '--json']);
  let jU8Nat154 = null; try { jU8Nat154 = JSON.parse(rU8Nat154.stdout); } catch { /* 断言报错 */ }
  check('v154.22:审查 BLOCKER-1:build --target native 对 Vec[u8] let 标注(200+100 算术)exit 1、stdout 合法 JSON {ok:false,error} 含 "native 目标"、"C1 不支持该程序形态"、"let 标注 Vec(C2 仅数值/str/Vec[i64])";不创建输出目录、不产 .c/exe(不静默按 i64 编译)',
    rU8Nat154.code === 1 && rU8Nat154.stderr === '' && jU8Nat154 && jU8Nat154.ok === false
      && jU8Nat154.error.includes('native 目标') && jU8Nat154.error.includes('C1 不支持该程序形态')
      && jU8Nat154.error.includes('let 标注 Vec(C2 仅数值/str/Vec[i64])') && !fs.existsSync(outU8Nat154),
    JSON.stringify({ code: rU8Nat154.code, j: jU8Nat154, ex: fs.existsSync(outU8Nat154) }));

  try { fs.rmSync(D154, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

