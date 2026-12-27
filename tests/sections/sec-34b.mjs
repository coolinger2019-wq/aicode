// ===================== 34b. v0.39:C 后端 C1(ming cc)=====================
secBegin('34b');
// (#34 去重,v0.56:原编号 34,与 v0.34 段重复;文档无 §34 指向本段,v0.34 段保持 34。)
{
  const cdir = path.join(TMP, 'cc39');
  fs.mkdirSync(cdir, { recursive: true });
  const detectCC39 = () => {
    const candidates = [];
    if (process.env.MING_CC) candidates.push(process.env.MING_CC);
    candidates.push('gcc', 'clang', 'cc');
    for (const p of ['C:/w64devkit/bin/gcc.exe', 'C:/mingw64/bin/gcc.exe', 'C:/msys64/mingw64/bin/gcc.exe', 'C:/TDM-GCC-64/bin/gcc.exe']) {
      if (fs.existsSync(p)) candidates.push(p);
    }
    for (const c of candidates) {
      try { const r = spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 15000 }); if (r.status === 0) return c; } catch { /* 试下一个 */ }
    }
    return null;
  };
  const firstLine = (s) => (s ?? '').split('\n')[0];

  // --emit-c 快照(不依赖编译器,恒跑)
  const c1src = [
    'fn fib(n: i64) -> i64 {',
    '    if n < 2 { return n; }',
    '    return fib(n - 1) + fib(n - 2);',
    '}',
    '',
    'fn sum_to(n: i64) -> i64 {',
    '    let mut total: i64 = 0;',
    '    for i in 1..n + 1 {',
    '        total += i;',
    '    }',
    '    return total;',
    '}',
    '',
    'fn main() with io {',
    '    print(str(fib(15)));',
    '    print(str(sum_to(100)));',
    '}',
  ].join('\n');
  const c1file = path.join(cdir, 'c1.ming');
  fs.writeFileSync(c1file, c1src);
  const rc = spawnSync(process.execPath, [MING, 'cc', c1file, '--emit-c', '--out', path.join(cdir, 'out')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
  const cPath = path.join(cdir, 'out', 'c1.c');
  const cCode = fs.existsSync(cPath) ? fs.readFileSync(cPath, 'utf8') : '';
  check('v39:emit-c 产出 C 源', rc.status === 0 && cCode.includes('__builtin_add_overflow') && cCode.includes('ming_panic') && cCode.includes('static long long m'), 'code=' + rc.status + ' stderr=' + (rc.stderr ?? '').slice(0, 150));
  check('v39:emit-c 含 AOT main 与 _setmode', cCode.includes('ming_main') && cCode.includes('_O_BINARY'), '');

  // AOT 形态外拒绝(str main)
  // v0.40(C2):str/Vec 形态已入 C 面 —— 原"str main 拒绝"改为正向用例;插值串仍属 C3
  fs.writeFileSync(path.join(cdir, 'strmain.ming'), 'fn main() with io { print("hello"); print(str("abc".char_len())); }');
  const rs = spawnSync(process.execPath, [MING, 'cc', path.join(cdir, 'strmain.ming'), '--out', path.join(cdir, 'out')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
  const exeS = path.join(cdir, 'out', 'strmain' + (process.platform === 'win32' ? '.exe' : ''));
  const rccS = spawnSync(exeS, [], { encoding: 'utf8', timeout: 60000 });
  const rjS = runMing(['run', path.join(cdir, 'strmain.ming')]);
  check('v40:str main 正向(cc = run)', rccS.status === 0 && rccS.stdout === rjS.stdout, 'cc=' + JSON.stringify(rccS.stdout) + ' js=' + JSON.stringify(rjS.stdout) + ' build=' + rs.status);
  fs.writeFileSync(path.join(cdir, 'interp.ming'), 'fn main() with io { print("x=\\{1}"); }');
  const ri = spawnSync(process.execPath, [MING, 'cc', path.join(cdir, 'interp.ming'), '--out', path.join(cdir, 'out')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
  // v0.92(T5.2)重校准:print 插值串由 C4 具名拒绝解锁为 C 面支持(逐段 printf,displayStr
  // 对齐;plan §4.15 T5.2)——原断言"插值串属 C3 → cc 拒绝"随合法解锁翻转,正向断言
  // cc = run 逐字;插值段的其余不支持形态(非标量段等)仍具名拒绝(见 §103)。
  const rjI = runMing(['run', path.join(cdir, 'interp.ming')]);
  check('v40:print 插值串入 C 面(T5.2 解锁;cc = run 逐字;原 C3 拒绝断言随合法解锁翻转)',
    ri.status === 0 && rjI.code === 0 && ri.stdout === rjI.stdout && rjI.stdout === 'x=1\n',
    'cc=' + ri.status + '/' + JSON.stringify(ri.stdout) + ' js=' + rjI.code + '/' + JSON.stringify(rjI.stdout));

  const ccBin = detectCC39();
  if (ccBin) {
    // 四方一致:tree = vm(+wasm) = vm(--no-wasm) = cc 原生产物
    const build = spawnSync(process.execPath, [MING, 'cc', c1file, '--out', path.join(cdir, 'out')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
    const exe = path.join(cdir, 'out', 'c1' + (process.platform === 'win32' ? '.exe' : ''));
    const rcc = fs.existsSync(exe) ? spawnSync(exe, [], { encoding: 'utf8', timeout: 60000 }) : { status: -1, stdout: '' };
    const rvm = runMing(['run', c1file]);
    const rtree = runMing(['run', c1file, '--tree']);
    const rnow = runMing(['run', c1file, '--no-wasm']);
    check('v39:cc 四方一致(fib+循环)', build.status === 0 && rcc.status === 0 && rcc.stdout === rvm.stdout && rvm.stdout === rtree.stdout && rvm.stdout === rnow.stdout,
      'build=' + build.status + ' cc=' + JSON.stringify(rcc.stdout) + ' vm=' + JSON.stringify(rvm.stdout) + ' tree=' + JSON.stringify(rtree.stdout));

    // panic 对齐:main 内具体消息(binopValues)与 fn 内消息,首行 + 退出码 101
    // v0.81(N-65.4):wasm 腿统一为操作数逐字口径后,架构师已收口 cc 侧残留
    // (cbackend.js ctx.specific 门拆除——M4002 四引擎逐字),fullLine 全部恢复 true
    // = 首行全等硬门槛(三形态均是);M4004(除零)eligible 泛化分叉另行登记不预支。
    const panicSrcs = [
      ['main-ovf', 'main 内溢出', 'fn main() with io { let x = 9223372036854775807; let y = x + 1; print(str(y)); }', true],
      ['fn-ovf', 'fn 内溢出', 'fn boom(a: i64, b: i64) -> i64 { return a * b; } fn main() with io { print(str(boom(3037000500, 3037000500))); }', true],
      ['div-zero', '除零', 'fn main() with io { print(str(10 / 0)); }', true],
    ];
    for (const [fileKey, desc, src, fullLine] of panicSrcs) {
      const pf = path.join(cdir, 'panic-' + fileKey + '.ming');
      fs.writeFileSync(pf, src);
      const rj = runMing(['run', pf]);
      spawnSync(process.execPath, [MING, 'cc', pf, '--out', path.join(cdir, 'out')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      const pexe = path.join(cdir, 'out', 'panic-' + fileKey + (process.platform === 'win32' ? '.exe' : ''));
      const rc2 = fs.existsSync(pexe) ? spawnSync(pexe, [], { encoding: 'utf8', timeout: 60000 }) : { status: -1, stderr: '' };
      const ok = fullLine
        ? rj.code === 101 && rc2.status === 101 && firstLine(rj.stderr) === firstLine(rc2.stderr)
        : rj.code === 101 && rc2.status === 101;
      check('v39:panic 首行对齐(' + desc + ')',
        ok, 'js=' + JSON.stringify(firstLine(rj.stderr)) + ' cc=' + JSON.stringify(firstLine(rc2.stderr)) + ' codes=' + rj.code + '/' + rc2.status);
    }

    // u64/类型级/as 截断 全字节一致
    fs.writeFileSync(path.join(cdir, 'u64c.ming'), [
      'fn umax(a: u64, b: u64) -> u64 {',
      '    if a > b { return a; }',
      '    return b;',
      '}',
      'fn narrow(x: i64) -> i64 {',
      '    return x as u8 as i64;',
      '}',
      'fn main() with io {',
      '    print(str(umax(u64.max_value(), 5u64)));',
      '    print(str(narrow(300)));',
      '    print(str(narrow(-1)));',
      '    print(str(i64.min_value()));',
      '}',
    ].join('\n'));
    const uf = path.join(cdir, 'u64c.ming');
    const build2 = spawnSync(process.execPath, [MING, 'cc', uf, '--out', path.join(cdir, 'out')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
    const uexe = path.join(cdir, 'out', 'u64c' + (process.platform === 'win32' ? '.exe' : ''));
    const ru = fs.existsSync(uexe) ? spawnSync(uexe, [], { encoding: 'utf8', timeout: 60000 }) : { status: -1, stdout: '' };
    const ruj = runMing(['run', uf]);
    check('v39:cc u64/as/类型级 一致', build2.status === 0 && ru.status === 0 && ru.stdout === ruj.stdout,
      'cc=' + JSON.stringify(ru.stdout) + ' js=' + JSON.stringify(ruj.stdout) + ' build=' + build2.status);
    check('v39:编译器探测命中', typeof ccBin === 'string' && ccBin.length > 0, 'cc=' + ccBin);
  } else {
    check('v39:C 腿(无编译器,跳过运行时差分)', true);
  }

  // 模糊器 v0.39 快速档(新形态:f64+math/match/loop/Option/Vec/str 方法)。
  // v1.00.0-rc.2 曾因生成器扩污字节形态(tbytes)改变 rng 流,新 seed 39039 程序集命中
  // 一个**既有 C 后端缺陷**(纯 i64:深嵌套值型 if 条件 + && + NaN float cast 派生的
  // 近 i64::MIN 乘法溢出——cc 在 JS 短路跳过的位置求值 panic 子表达式;plan §5.1 #85),
  // 临时重钉为标准验收种子 44044。v1.02.1 #85 修复(emitLogical 守卫块 / match guard
  // 惰性 / while 条件语句化)后**恢复原种子 39039**:实测 40/40 程序 0 分歧(含 C 腿;
  // 专项回归见 §115)。标准验收种子集 44044/777/20261 的快速档按文档手动跑。
  const fuzz39 = spawnSync(process.execPath, [path.join(ROOT, 'tests', 'fuzz.mjs'), '--count', '40', '--seed', '39039'], { encoding: 'utf8', cwd: ROOT, timeout: 300000 });
  check('v39:模糊器加深形态(40 程序一致;v1.02.1 #85 修复后种子恢复原 39039)',
    fuzz39.status === 0 && /分歧 0/.test(fuzz39.stdout ?? ''), 'code=' + fuzz39.status + ' tail=' + (fuzz39.stdout ?? '').slice(-150));
}

