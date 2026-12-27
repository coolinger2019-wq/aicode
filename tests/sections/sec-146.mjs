// ===================== 146. Wave 3 C3:交叉编译目标(ming cc --target,plan §26.3)=====================
secBegin('146');
{
  const ct = await import('../src/crosstarget.js');
  const D146 = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-sec146-'));
  const f146 = path.join(D146, 'prog.ming');
  fs.writeFileSync(f146, [
    'fn fib(n: i64) -> i64 {',
    '    if n < 2 { return n; }',
    '    return fib(n - 1) + fib(n - 2);',
    '}',
    'fn main() with io {',
    '    print(str(fib(10)));',
    '}',
    '',
  ].join('\n'));
  const host146 = ct.hostTarget();
  // PATH 指向空目录 + 清空 MING_*:交叉探测必失败(不依赖本机是否装有 zig/交叉 gcc)。
  const emptyBin146 = path.join(D146, 'empty-bin');
  fs.mkdirSync(emptyBin146, { recursive: true });
  const noToolEnv146 = { PATH: emptyBin146, Path: emptyBin146, MING_CROSS_CC: '', MING_CROSS_CC_FLAGS: '', MING_CC: '', MING_CC_FLAGS: '' };

  // ---- 模块纯函数 ----
  const req146 = ['x86_64-windows-gnu', 'i686-windows-gnu', 'x86_64-linux-gnu', 'aarch64-linux-gnu', 'x86_64-macos', 'aarch64-macos'];
  const list146 = ct.targetList();
  check('v146.1:SUPPORTED_TARGETS 含 6 必需目标(另含 x86_64-linux-musl)、TARGET_INFO 完整(os/arch/abi/desc/exeSuffix)、targetList 返回副本',
    req146.every(t => ct.SUPPORTED_TARGETS.includes(t)) && ct.SUPPORTED_TARGETS.length >= 6
      && ct.SUPPORTED_TARGETS.includes('x86_64-linux-musl')
      && list146.length === ct.SUPPORTED_TARGETS.length && list146.every(t => ct.SUPPORTED_TARGETS.includes(t))
      && ct.SUPPORTED_TARGETS.every(t => {
        const i = ct.TARGET_INFO[t];
        return i && typeof i.os === 'string' && i.os && typeof i.arch === 'string' && i.arch
          && typeof i.abi === 'string' && i.abi && typeof i.desc === 'string' && i.desc
          && (i.os === 'windows' ? i.exeSuffix === '.exe' : i.exeSuffix === '');
      })
      && (() => { list146.push('X'); return ct.targetList().length === ct.SUPPORTED_TARGETS.length && !ct.targetList().includes('X'); })(),
    JSON.stringify({ n: ct.SUPPORTED_TARGETS.length, targets: ct.SUPPORTED_TARGETS }));

  const hp146 = ct.hostTargetFor;
  const hostCases146 = [
    ['win32', 'x64', 'x86_64-windows-gnu'],
    ['win32', 'ia32', 'i686-windows-gnu'],
    ['linux', 'x64', 'x86_64-linux-gnu'],
    ['linux', 'arm64', 'aarch64-linux-gnu'],
    ['darwin', 'x64', 'x86_64-macos'],
    ['darwin', 'arm64', 'aarch64-macos'],
    ['freebsd', 'x64', null],
    ['win32', 'arm64', null],
    ['linux', 'ia32', null],
    ['darwin', 'ia32', null],
  ];
  const badHost146 = hostCases146.filter(([p, a, want]) => hp146(p, a) !== want);
  check('v146.2:hostTargetFor 平台矩阵(win32 x64/ia32、linux x64/arm64、darwin x64/arm64、未知 → null)且 hostTarget() 与 process.platform/arch 一致',
    badHost146.length === 0 && ct.hostTarget() === hp146(process.platform, process.arch),
    JSON.stringify({ bad: badHost146, host: ct.hostTarget() }));

  const probedU146 = [];
  const rU146 = ct.resolveCrossCC('nope', { env: {}, probe: (c) => { probedU146.push(c); return true; }, host: 'x86_64-linux-gnu' });
  check('v146.3:未知 target → ok:false、error 含 未知目标+可用列表,且不探测任何编译器',
    rU146.ok === false && rU146.error.includes('未知目标') && rU146.error.includes('可用')
      && ct.SUPPORTED_TARGETS.every(t => rU146.error.includes(t)) && probedU146.length === 0,
    JSON.stringify(rU146));

  const callsEnv146 = [];
  const probeAll146 = (c, a) => { callsEnv146.push(c + ' ' + a.join(' ')); return true; };
  const rEnv1 = ct.resolveCrossCC('x86_64-macos', { env: { MING_CROSS_CC: 'my-cross-cc', MING_CROSS_CC_FLAGS: '-fuse-ld=lld  -v' }, probe: probeAll146, host: 'x86_64-linux-gnu' });
  const rEnv2 = ct.resolveCrossCC('x86_64-linux-gnu', { env: { MING_CROSS_CC: 'my-cross-cc' }, probe: probeAll146, host: 'x86_64-linux-gnu' });
  check('v146.4:MING_CROSS_CC 最高优先(任意 target 含宿主,强制使用不探测)+ MING_CROSS_CC_FLAGS 空格切分附加参数',
    rEnv1.ok === true && rEnv1.kind === 'env' && rEnv1.cc === 'my-cross-cc' && rEnv1.args.length === 2 && rEnv1.args[0] === '-fuse-ld=lld' && rEnv1.args[1] === '-v'
      && rEnv2.ok === true && rEnv2.kind === 'env' && rEnv2.cc === 'my-cross-cc' && rEnv2.args.length === 0 && callsEnv146.length === 0,
    JSON.stringify({ rEnv1, rEnv2, callsEnv146 }));

  const seenMcHost146 = [];
  const rMcHost146 = ct.resolveCrossCC('x86_64-linux-gnu', { env: { MING_CC: 'my-gcc' }, probe: (c) => { seenMcHost146.push(c); return c === 'my-gcc'; }, host: 'x86_64-linux-gnu' });
  const seenMcCross146 = [];
  const rMcCross146 = ct.resolveCrossCC('aarch64-linux-gnu', { env: { MING_CC: 'my-gcc' }, probe: (c) => { seenMcCross146.push(c); return c === 'my-gcc'; }, host: 'x86_64-linux-gnu' });
  check('v146.5:MING_CC 仅同宿主目标生效(native,探测命中 my-gcc);非宿主交叉目标忽略 MING_CC → ok:false',
    rMcHost146.ok === true && rMcHost146.kind === 'native' && rMcHost146.cc === 'my-gcc' && rMcHost146.args.length === 0 && seenMcHost146[0] === 'my-gcc'
      && rMcCross146.ok === false && !seenMcCross146.includes('my-gcc') && rMcCross146.error.includes('没有可用于目标 aarch64-linux-gnu'),
    JSON.stringify({ rMcHost146, rMcCross146, seenMcCross146 }));

  const callsHost146 = [];
  const rGcc146 = ct.resolveCrossCC('x86_64-linux-gnu', { env: {}, probe: (c) => { callsHost146.push(c); return c === 'gcc'; }, host: 'x86_64-linux-gnu' });
  const callsNone146 = [];
  const rNone146 = ct.resolveCrossCC('x86_64-linux-gnu', { env: {}, probe: (c) => { callsNone146.push(c); return false; }, host: 'x86_64-linux-gnu' });
  check('v146.6:同宿主探测命中 gcc → native;全不可用 → ok:false 含 本机 C 编译器/MING_CC/Fix/--target-list',
    rGcc146.ok === true && rGcc146.kind === 'native' && rGcc146.cc === 'gcc' && rGcc146.args.length === 0 && callsHost146[0] === 'gcc'
      && rNone146.ok === false && rNone146.error.includes('没有可用于目标 x86_64-linux-gnu 的本机 C 编译器')
      && rNone146.error.includes('MING_CC') && rNone146.error.includes('Fix') && rNone146.error.includes('--target-list')
      && callsNone146.includes('clang') && callsNone146.includes('cc'),
    JSON.stringify({ rGcc146, rNone146, callsHost146 }));

  const rZig146 = ct.resolveCrossCC('x86_64-windows-gnu', { env: {}, probe: (c, a) => c === 'zig' && a[0] === 'version', host: 'x86_64-linux-gnu' });
  check('v146.7:交叉目标探测命中 zig → kind:zig, cc:zig, args ["cc","-target",<triple>]',
    rZig146.ok === true && rZig146.kind === 'zig' && rZig146.cc === 'zig'
      && JSON.stringify(rZig146.args) === JSON.stringify(['cc', '-target', 'x86_64-windows-gnu']),
    JSON.stringify(rZig146));

  const rGccCross146 = ct.resolveCrossCC('aarch64-linux-gnu', { env: {}, probe: (c) => c === 'aarch64-linux-gnu-gcc', host: 'x86_64-linux-gnu' });
  const rGccAlias146 = ct.resolveCrossCC('x86_64-windows-gnu', { env: {}, probe: (c) => c === 'x86_64-w64-mingw32-gcc', host: 'x86_64-linux-gnu' });
  const rClangCross146 = ct.resolveCrossCC('aarch64-linux-gnu', { env: {}, probe: (c) => c === 'aarch64-linux-gnu-clang', host: 'x86_64-linux-gnu' });
  check('v146.8:交叉探测 <triple>-gcc 命中 / windows 别名 x86_64-w64-mingw32-gcc 命中 / 回落 <triple>-clang 命中',
    rGccCross146.ok === true && rGccCross146.kind === 'cross-gcc' && rGccCross146.cc === 'aarch64-linux-gnu-gcc'
      && rGccAlias146.ok === true && rGccAlias146.kind === 'cross-gcc' && rGccAlias146.cc === 'x86_64-w64-mingw32-gcc'
      && rClangCross146.ok === true && rClangCross146.kind === 'cross-clang' && rClangCross146.cc === 'aarch64-linux-gnu-clang',
    JSON.stringify({ rGccCross146, rGccAlias146, rClangCross146 }));

  const triedNo146 = [];
  const rNo146 = ct.resolveCrossCC('x86_64-macos', { env: {}, probe: (c) => { triedNo146.push(c); return false; }, host: 'x86_64-linux-gnu' });
  check('v146.9:交叉目标无工具链 → ok:false,具名错误含 target/已尝试 MING_CROSS_CC+zig+<triple>-gcc+<triple>-clang/host/Fix/--target-list',
    rNo146.ok === false
      && ['没有可用于目标 x86_64-macos 的交叉编译器', 'MING_CROSS_CC', 'zig', 'x86_64-macos-gcc', 'x86_64-macos-clang', 'host=x86_64-linux-gnu', 'Fix', '--target-list'].every(s => rNo146.error.includes(s))
      && triedNo146.join(',') === 'zig,x86_64-macos-gcc,x86_64-macos-clang',
    JSON.stringify({ rNo146, triedNo146 }));

  const aWin146 = ct.compilerArgs('x86_64-windows-gnu', { args: ['cc', '-target', 'x86_64-windows-gnu'] }, { cfile: 'a.c', out: 'a.exe', staticLink: true });
  const aLin146 = ct.compilerArgs('x86_64-linux-gnu', { args: [] }, { cfile: 'a.c', out: 'a' });
  const aMac146 = ct.compilerArgs('aarch64-macos', { args: ['cc', '-target', 'aarch64-macos'] }, { cfile: 'a.c', out: 'a' });
  check('v146.10:compilerArgs 形态(前缀 args + -O2 [--static] cfile -o out -lm [windows -lws2_32])与 targetExeSuffix(windows .exe/其余空)',
    JSON.stringify(aWin146) === JSON.stringify(['cc', '-target', 'x86_64-windows-gnu', '-O2', '-static', 'a.c', '-o', 'a.exe', '-lm', '-lws2_32'])
      && JSON.stringify(aLin146) === JSON.stringify(['-O2', 'a.c', '-o', 'a', '-lm'])
      && JSON.stringify(aMac146) === JSON.stringify(['cc', '-target', 'aarch64-macos', '-O2', 'a.c', '-o', 'a', '-lm'])
      && ct.targetExeSuffix('x86_64-windows-gnu') === '.exe' && ct.targetExeSuffix('i686-windows-gnu') === '.exe'
      && ct.targetExeSuffix('x86_64-linux-gnu') === '' && ct.targetExeSuffix('x86_64-macos') === '' && ct.targetExeSuffix('nope') === '',
    JSON.stringify({ aWin146, aLin146, aMac146 }));

  const desc146 = ct.describeTargetList({ host: 'x86_64-windows-gnu' });
  check('v146.11:describeTargetList 含宿主目标行与 [本机] 标记、全部 target、MING_CROSS_CC/zig/--emit-c 提示',
    desc146.includes('宿主目标(host): x86_64-windows-gnu') && desc146.includes('[本机]')
      && ct.SUPPORTED_TARGETS.every(t => desc146.includes(t))
      && desc146.includes('MING_CROSS_CC') && desc146.includes('zig') && desc146.includes('--emit-c'),
    desc146.slice(0, 200));

  // ---- CLI ----
  const rList146 = runMing(['cc', '--target-list']);
  const rListJ146 = runMing(['cc', '--target-list', '--json']);
  let jList146 = null; try { jList146 = JSON.parse(rListJ146.stdout); } catch { /* 断言报错 */ }
  check('v146.12:CLI ming cc --target-list(文本 exit 0 含 host+全部 target;JSON ok:true/host/targets 全量且 host 标记恰 1 个)',
    rList146.code === 0 && rList146.stdout.includes('宿主目标(host): ' + (host146 ?? 'unknown'))
      && ct.SUPPORTED_TARGETS.every(t => rList146.stdout.includes(t))
      && rListJ146.code === 0 && jList146 && jList146.ok === true && jList146.host === host146
      && Array.isArray(jList146.targets) && jList146.targets.length === ct.SUPPORTED_TARGETS.length
      && jList146.targets.filter(x => x.host).length === (host146 ? 1 : 0)
      && jList146.targets.every(x => x.target && x.os && x.arch && x.abi && x.exeSuffix !== undefined),
    JSON.stringify({ code: rList146.code, jcode: rListJ146.code, j: jList146 && { ok: jList146.ok, host: jList146.host, n: jList146.targets?.length }, err: rList146.stderr.slice(0, 120) }));

  const rListFile146 = runMing(['cc', f146, '--target-list']);
  check('v146.13:--target-list 带位置文件参数仍打印列表 exit 0(不要求/不检查文件)',
    rListFile146.code === 0 && rListFile146.stdout.includes('x86_64-linux-gnu') && rListFile146.stdout.includes('宿主目标(host)'),
    JSON.stringify({ code: rListFile146.code, out: rListFile146.stdout.slice(0, 120) }));

  const outU146 = path.join(D146, 'out-unknown');
  const rUk146 = runMing(['cc', f146, '--target', 'nope', '--out', outU146]);
  const rUj146 = runMing(['cc', f146, '--target', 'nope', '--out', outU146, '--json']);
  let jUj146 = null; try { jUj146 = JSON.parse(rUj146.stdout); } catch { /* 断言报错 */ }
  check('v146.14:CLI 未知 --target → exit 1 具名(含 未知目标+可用),JSON {ok:false,error},不产生输出目录/exe',
    rUk146.code === 1 && rUk146.stderr.includes('未知目标') && rUk146.stderr.includes('可用') && rUk146.stderr.includes('x86_64-windows-gnu')
      && rUj146.code === 1 && jUj146 && jUj146.ok === false && typeof jUj146.error === 'string' && jUj146.error.includes('未知目标')
      && !fs.existsSync(outU146),
    JSON.stringify({ code: rUk146.code, err: rUk146.stderr.slice(0, 160), jcode: rUj146.code, j: jUj146, exists: fs.existsSync(outU146) }));

  const crossTarget146 = (host146 && host146.endsWith('-macos')) ? 'x86_64-linux-gnu' : 'x86_64-macos';
  const outX146 = path.join(D146, 'out-cross');
  const exeX146 = path.join(outX146, 'prog' + ct.targetExeSuffix(crossTarget146));
  const rXk146 = runMing(['cc', f146, '--target', crossTarget146, '--out', outX146], { env: noToolEnv146 });
  const rXj146 = runMing(['cc', f146, '--target', crossTarget146, '--out', outX146, '--json'], { env: noToolEnv146 });
  let jXj146 = null; try { jXj146 = JSON.parse(rXj146.stdout); } catch { /* 断言报错 */ }
  check('v146.15:CLI 交叉目标无工具链(PATH 清空) → exit 1 具名(没有可用于目标...交叉编译器/Fix/--target-list),JSON ok:false,不生成输出目录/exe',
    rXk146.code === 1 && rXk146.stderr.includes(`没有可用于目标 ${crossTarget146} 的交叉编译器`)
      && rXk146.stderr.includes('MING_CROSS_CC') && rXk146.stderr.includes('zig') && rXk146.stderr.includes('Fix') && rXk146.stderr.includes('--target-list')
      && rXj146.code === 1 && jXj146 && jXj146.ok === false && jXj146.error.includes(`没有可用于目标 ${crossTarget146}`)
      && !fs.existsSync(outX146) && !fs.existsSync(exeX146),
    JSON.stringify({ target: crossTarget146, code: rXk146.code, err: rXk146.stderr.slice(0, 200), jcode: rXj146.code, j: jXj146, exists: fs.existsSync(outX146) }));

  const outE1 = path.join(D146, 'emit-target'), outE2 = path.join(D146, 'emit-plain');
  const rE1 = runMing(['cc', f146, '--emit-c', '--target', 'x86_64-linux-gnu', '--out', outE1], { env: noToolEnv146 });
  const rE2 = runMing(['cc', f146, '--emit-c', '--out', outE2], { env: noToolEnv146 });
  const cE1 = path.join(outE1, 'prog.c'), cE2 = path.join(outE2, 'prog.c');
  const cE1txt = fs.existsSync(cE1) ? fs.readFileSync(cE1, 'utf8') : '';
  const cE2txt = fs.existsSync(cE2) ? fs.readFileSync(cE2, 'utf8') : '';
  check('v146.16:--emit-c --target x86_64-linux-gnu(无工具链) exit 0 产 C 源且与无 target --emit-c 逐字节相同;不生成 exe',
    rE1.code === 0 && rE2.code === 0 && cE1txt.length > 0 && cE1txt === cE2txt
      && !fs.existsSync(path.join(outE1, 'prog')) && !fs.existsSync(path.join(outE1, 'prog.exe')),
    JSON.stringify({ code1: rE1.code, code2: rE2.code, len: cE1txt.length, same: cE1txt === cE2txt, err: rE1.stderr.slice(0, 120) }));

  const rMiss146 = runMing(['cc', f146, '--target']);
  const rMiss146b = runMing(['cc', f146, '--target', '--json']);
  check('v146.17:--target 缺值 → exit 1 具名 "--target 需要一个值"(不吞后续 --json 旗标)',
    rMiss146.code === 1 && rMiss146.stderr.includes('--target 需要一个值')
      && rMiss146b.code === 1 && rMiss146b.stderr.includes('--target 需要一个值'),
    JSON.stringify({ a: [rMiss146.code, rMiss146.stderr.slice(0, 80)], b: [rMiss146b.code, rMiss146b.stderr.slice(0, 80)] }));

  const detectHost146 = () => {
    const cands = [];
    if (process.env.MING_CC) cands.push(process.env.MING_CC);
    cands.push('gcc', 'clang', 'cc');
    for (const p of ['C:/w64devkit/bin/gcc.exe', 'C:/mingw64/bin/gcc.exe', 'C:/msys64/mingw64/bin/gcc.exe', 'C:/TDM-GCC-64/bin/gcc.exe']) {
      if (fs.existsSync(p)) cands.push(p);
    }
    for (const c of cands) {
      try { const r = spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 15000 }); if (r.status === 0) return c; } catch { /* 试下一个 */ }
    }
    return null;
  };
  if (!host146) {
    check('v146.18:CLI 宿主 target 用本机 cc 编译并运行(跳过)', true, 'skip: hostTarget()=null(平台不在支持列表)');
  } else if (!detectHost146()) {
    check('v146.18:CLI 宿主 target 用本机 cc 编译并运行(跳过)', true, 'skip: 无本机 C 编译器');
  } else {
    const localCC146 = detectHost146();
    const outH146 = path.join(D146, 'out-host');
    const rH146 = runMing(['cc', f146, '--target', host146, '--out', outH146, '--no-run', '--json'], { env: { MING_CROSS_CC: '', MING_CROSS_CC_FLAGS: '' } });
    let jH146 = null; try { jH146 = JSON.parse(rH146.stdout); } catch { /* 断言报错 */ }
    const exeH146 = path.join(outH146, 'prog' + ct.targetExeSuffix(host146));
    const runH146 = fs.existsSync(exeH146) ? spawnSync(exeH146, [], { encoding: 'utf8', timeout: 60000 }) : { status: -1, stdout: '' };
    const treeH146 = runMing(['run', f146, '--tree']);
    check('v146.18:CLI 宿主 --target 走本机 cc:--no-run --json ok:true(target/cc/kind/exe 按平台后缀)、产物运行输出与 tree 一致',
      rH146.code === 0 && jH146 && jH146.ok === true && jH146.target === host146 && jH146.cc === localCC146 && jH146.kind === 'native'
        && jH146.exe === exeH146 && fs.existsSync(exeH146) && runH146.status === 0 && runH146.stdout === treeH146.stdout && runH146.stdout === '55\n',
      JSON.stringify({ code: rH146.code, j: jH146, localCC146, exeExists: fs.existsSync(exeH146), run: [runH146.status, runH146.stdout], tree: treeH146.stdout, err: rH146.stderr.slice(0, 200) }));
  }

  const outForced146 = path.join(D146, 'out-forced');
  const forcedTarget146 = host146 ?? 'x86_64-linux-gnu';
  const exeForced146 = path.join(outForced146, 'prog' + ct.targetExeSuffix(forcedTarget146));
  const badCross146 = path.join(D146, 'no-such-cross-cc' + (process.platform === 'win32' ? '.exe' : ''));
  const rForced146 = runMing(['cc', f146, '--target', forcedTarget146, '--out', outForced146, '--no-run'], { env: { MING_CROSS_CC: badCross146, MING_CROSS_CC_FLAGS: '' } });
  check('v146.19:MING_CROSS_CC 强制优先于本机探测(指向不存在编译器 → exit 1 编译失败,不回落本机 gcc、不生成 exe)',
    rForced146.code === 1 && rForced146.stderr.includes('C 编译失败') && !fs.existsSync(exeForced146),
    JSON.stringify({ code: rForced146.code, err: rForced146.stderr.slice(0, 160), exe: fs.existsSync(exeForced146) }));

  try { fs.rmSync(D146, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

