// ===================== 164. P2-3a:fs 授权路径词法规范化(.. / 分隔符 / 目录自匹配,三腿对齐) =====================
secBegin('164');
// 覆盖(独立 mkdtemp + 显式 cwd;无端口/无监听;gcc 校验门控优雅跳过 → 分组见 manifest group 1):
//   v164.1 纯函数矩阵:fsNormPath/fsPatternOf/fsPatternMatch(相对/绝对/盘符/UNC、`.`/`..`、
//          前导 `..` 保留、根钳制、`\`≡`/`、重复分隔符、目录自匹配、`/*` 自目录拒绝、NUL/畸形 fail-closed)。
//   v164.2 运行时逃逸拒绝:fs("data/") 下 data/../secret.txt 与混合分隔符 data/.\..\secret.txt →
//          M3054 exit 101(VM/tree 一致,消息展示原始请求路径,不泄漏 secret 内容)。
//   v164.3 运行时授权内规范化路径与目录自匹配:data/./a.txt、data/sub/../a.txt、data//a.txt、
//          is_dir("data")/exists("data/sub/..") → 允许,VM/tree stdout 一致。
//   v164.4 模式归一:目录模式 fs("data/sub/../")/fs("data/./**") 允许 data/a.txt;前导 `..` 保留:
//          fs("../data/") 允许 ../data/a.txt,拒绝归一后逃逸的 ../data/../secret.txt。
//   v164.5 静态 M3055 归一:data/./ 覆盖 data/、data/ 覆盖 data/./sub/*、精确 data/a.txt 覆盖
//          data/./a.txt、目录 data/ 覆盖 data(目录自匹配);data/ 不覆盖 data/../secret/(旧字面前缀漏洞)、
//          data/* 仍不覆盖 data(目录本身)。
//   v164.6 win32 大小写(平台守卫):win32 下 fs("data/") 允许 DATA/a.txt 且静态 DATA/ 被 data/ 覆盖;
//          POSIX 保持大小写敏感(DATA/a.txt → M3054;静态 DATA/ → M3055)。
//   v164.7 裸 fs 零变化锚:with io, fs 读 data/../secret.txt 仍成功;非参数化 C 产物不含
//          ming_fs_norm/ming_fs_authorize/fs_auth_(零授权面虚设,gcc 可用则运行成功)。
//   v164.8 C 腿逃逸拒绝(gcc 门控):fs("data/") read_file("data/../secret.txt") → exit 101,
//          stderr 首行与 tree 逐字相等,stdout 空且不泄漏内容。
//   v164.9 C 腿归一正例与目录自匹配/子项边界(gcc 门控):fs("data/sub/../") 下 data/./a.txt、
//          data/sub/../a.txt、is_dir("data") 与 tree stdout 一致;fs("data/*") 下 data/sub/../a.txt
//          允许而 is_dir("data") → M3054 首行与 tree 逐字相等。
//   v164.10 AOT 产物:参数化 fs("data/") + data/../secret.txt build → dist run M3054 exit 101;
//          产物 effectParams 原始模式字节不变(["data/"])。
//   v164.11–14 评审修复回归:前导 `..` 不向上逃逸(静态+动态+C)、模式 NUL 显式长度 fail-closed、
//          混合分隔符/win32 折叠/UNC 冒号前缀 C 腿补测。
//   v164.15 P2-3e C net 授权门 parity:authority 含 `@` userinfo(带端口 userinfo:80@host、
//          无冒号 user@host、user:pass@已授权 host)fail-closed 同码 M3056 解析失败,VM/tree/C 首行逐字。
//   v164.16 P2-3e C net 授权门 parity:host/scheme 大小写不敏感(授权大写↔URL 小写、授权小写↔
//          URL 大写、scheme 双向;HTTP:// 不再误报"仅 http";大小写混合越权/前缀不匹配仍拒)。
//   v164.17 P2-3c 非参数化效果带参 M2008 锁定:15 个效果位置带参(io/time/net/sync/proc/env/rand/
//          crypto/ffi/unsafe/eval/asm/exec/async/host)+14 个效果键名带参(上述去 net/exec/fs 加 fs)
//          逐项 check --json --no-cache exit 1、恰 1 条 M2008[invalid-effect-param] 且消息逐字。
//   v164.18 P2-3c 正例:裸 with env, time 与其他 14 裸效果/裸 exec 均 exit 0 零诊断;合法参数
//          形态 fs("data/**")/fs("data/x.csv")/net(host=...,scheme=...)/exec(allow=[...])/空 allow 均接受。
//   v164.19–27 P2-3b exec(allow) 精确 argv 模板:无空白 legacy 基名兼容与旧 M3057 消息逐字节;
//          含 ASCII 空白模板(split/trim/连续空白折叠、argv[0] 基名 vs 首 token 基名、参数逐项相等)、
//          多出/缺少/不同参数与 argv0 前缀/子串拒绝、模板与 legacy 基名 OR 交互(含空白条目仅模板匹配)、
//          空串/纯空白条目永不匹配 fail-closed、静态 M3055 包含矩阵(正向 legacy 覆盖模板/反向拒绝/
//          模板仅逐字相同/空白条目保守拒绝)、spawn worker 穿透、AOT wire effectParams 保留模板;
//          VM/tree 逐例一致。

{
  const dir164 = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-v164-'));
  const w164 = (name, lines) => { const f = path.join(dir164, name); fs.writeFileSync(f, lines.join('\n') + '\n', 'utf8'); return f; };
  const M3054_TAIL = ';提示:在 with fs(...) 声明中加入覆盖该路径的模式(精确 "f.ext"/目录前缀 "dir/"/显式通配 "dir/**"/直接子项 "dir/*")';
  const first164 = (r) => String((r && r.stderr) || '').split('\n')[0];
  const mkFix164 = (rel) => {
    const base = path.join(dir164, rel);
    fs.rmSync(base, { recursive: true, force: true });
    fs.mkdirSync(path.join(base, 'data', 'sub'), { recursive: true });
    fs.mkdirSync(path.join(base, 'work'), { recursive: true });
    fs.writeFileSync(path.join(base, 'data', 'a.txt'), 'A', 'utf8');
    fs.writeFileSync(path.join(base, 'data', 'sub', 'b.txt'), 'B', 'utf8');
    fs.writeFileSync(path.join(base, 'secret.txt'), 'SECRET-164', 'utf8');
    return base;
  };
  const fixture = mkFix164('fix');
  try {
    // ---- v164.1 纯函数矩阵(导入 checker.js 导出单源)----
    {
      const { fsNormPath, fsPatternOf, fsPatternMatch } = await import('../src/checker.js');
      const win = process.platform === 'win32';
      const normEq = [
        ['data/../secret.txt', 'secret.txt'],
        ['data/.\\..\\secret.txt', 'secret.txt'],
        ['data/./x', 'data/x'],
        ['data//a', 'data/a'],
        ['data/sub/../x', 'data/x'],
        ['../a', '../a'],
        ['../../a/../b', '../../b'],
        ['/../../etc', '/etc'],
        ['///a', '/a'],
        ['//server/share/../x', '//server/share/x'],
        ['//server/share/a/', '//server/share/a'],
        ['C:/foo/../bar', win ? 'c:/bar' : 'C:/bar'],
        ['C:foo/../bar', win ? 'c:bar' : 'C:bar'],
        ['C:/', win ? 'c:/' : 'C:/'],
        ['DATA\\A.TXT', win ? 'data/a.txt' : 'DATA/A.TXT'],
        ['//?/C:/a/', win ? '//?/c:/a' : '//?/C:/a'],
        ['//server/C:/a', win ? '//server/c:/a' : '//server/C:/a'],
        ['//server/C:/a/x', win ? '//server/c:/a/x' : '//server/C:/a/x'],
        ['//server/C:a/x', win ? '//server/c:a/x' : '//server/C:a/x'],
        ['\\\\.\\C:\\a', win ? '//./c:/a' : '//./C:/a'],
        ['\\\\.\\c:\\a\\..\\b', '//./c:/b'],
        ['.', ''],
        ['/', '/'],
      ];
      const normBad = normEq.filter(([inp, exp]) => fsNormPath(inp) !== exp);
      const nullCases = fsNormPath('a\0b') === null && fsNormPath(null) === null && fsNormPath(42) === null;
      const pat = fsPatternOf('data/**');
      const patRoot = fsPatternOf('/**');
      const patChild = fsPatternOf('data/*');
      const patChildRoot = fsPatternOf('/*');
      const patDir = fsPatternOf('data/');
      const patExact = fsPatternOf('data/a.txt');
      const patBad = fsPatternOf('./') === null && fsPatternOf('.') === null
        && fsPatternOf('a/*/b') === null && fsPatternOf('a?') === null
        && fsPatternOf('a\0b') === null && fsPatternOf(null) === null;
      const patOk = !!pat && pat.kind === 'dir' && pat.base === 'data'
        && !!patRoot && patRoot.kind === 'dir' && patRoot.base === '/'
        && !!patChild && patChild.kind === 'child' && patChild.base === 'data'
        && !!patChildRoot && patChildRoot.kind === 'child' && patChildRoot.base === '/'
        && !!patDir && patDir.kind === 'dir' && patDir.base === 'data'
        && !!patExact && patExact.kind === 'exact' && patExact.base === 'data/a.txt';
      const hits = [
        ['data/', 'data', true],
        ['data/', 'data/./a.txt', true],
        ['data/', 'data/sub/../a.txt', true],
        ['data/', 'data/../secret.txt', false],
        ['data/', 'data/.\\..\\secret.txt', false],
        ['data/', 'datax/a.txt', false],
        ['data/**', 'data', true],
        ['data/**', 'data/sub/b.txt', true],
        ['data/*', 'data/a.txt', true],
        ['data/*', 'data', false],
        ['data/*', 'data/', false],
        ['data/*', 'data/sub/b.txt', false],
        ['data/a.txt', 'data/./a.txt', true],
        ['data/a.txt', 'data/a.txt/x', false],
        ['/', '/', true],
        ['/', '/etc', true],
        ['/', 'etc', false],
        ['/*', '/etc', true],
        ['/*', '/etc/passwd', false],
        ['data/', 'DATA/a.txt', win],
        ['DATA/', 'data/a.txt', win],
        ['data/', 'a\0b', false],
        ['../', '../secret', true],
        ['../', '../../secret', false],
        ['../', '../..', false],
        ['../*', '../x', true],
        ['../*', '../..', false],
        ['../*', '../x/y', false],
        ['../..', '../..', true],
        ['../..', '../../x', false],
        ['../../', '../../x', true],
        ['../../', '../../../x', false],
        ['//server/C:/a/', '//server/C:/a/x', true],
        ['//server/C:/a/', '//server/C:a/x', false],
        ['//?/C:/a/', '//?/C:/x', false],
        ['//?/C:/a/', '//?/C:a/x', false],
        ['//./C:/a/', '//./C:/a/x', true],
        ['//./C:/a/', '//./C:a/x', false],
      ];
      const misses = hits.filter(([p, q, exp]) => fsPatternMatch(p, q) !== exp);
      check('v164.1:纯函数矩阵 fsNormPath/fsPatternOf/fsPatternMatch——相对/绝对/盘符/UNC/.././重复分隔符/根钳制/目录自匹配/* 自目录拒绝/NUL 与畸形 fail-closed/win32 大小写分支(守卫)全等',
        normBad.length === 0 && nullCases && patBad && patOk && misses.length === 0,
        `normBad=${JSON.stringify(normBad)} null=${nullCases} patBad=${patBad} patOk=${patOk} misses=${JSON.stringify(misses)}`);
    }

    // ---- v164.2 运行时逃逸拒绝(VM/tree):`..` 与混合分隔符 M3054 + 原始消息 + 不泄漏 ----
    {
      const fDot = w164('esc_dot.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("data/") {',
        '    let r = std.fs.read_file("data/../secret.txt");',
        '    print(r.unwrap());',
        '    return 0;',
        '}',
      ]);
      const fMix = w164('esc_mix.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("data/") {',
        '    let r = std.fs.read_file("data/.\\\\..\\\\secret.txt");',
        '    print(r.unwrap());',
        '    return 0;',
        '}',
      ]);
      const legs = [];
      for (const f of [fDot, fMix]) for (const flag of [[], ['--tree']]) legs.push(runMing(['run', f, ...flag], { cwd: fixture }));
      const wantDot = ': error M3054[fs-path-denied]: fs 路径未授权: 函数 main 请求 "data/../secret.txt",活跃授权集 [fs("data/")]' + M3054_TAIL;
      const wantMix = ': error M3054[fs-path-denied]: fs 路径未授权: 函数 main 请求 "data/.\\..\\secret.txt",活跃授权集 [fs("data/")]' + M3054_TAIL;
      const ok = legs.every((r, i) => r.code === 101 && r.stdout === '' && !String(r.stdout).includes('SECRET-164')
        && !String(r.stderr).includes('SECRET-164')
        && first164(r).endsWith(i < 2 ? wantDot : wantMix));
      check('v164.2:运行时逃逸拒绝——fs("data/") 下 read_file("data/../secret.txt") 与混合分隔符 "data/.\\..\\secret.txt" VM/tree 均 M3054 exit 101(stdout 空、无 secret 内容泄漏、消息展示原始请求路径与原始模式)',
        ok,
        legs.map((r) => `${r.code}/${JSON.stringify(first164(r).slice(-110))}`).join(' | '));
    }

    // ---- v164.3 运行时授权内规范化路径 + 目录自匹配(VM/tree 一致)----
    {
      const f = w164('inside.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("data/") {',
        '    let r1 = std.fs.read_file("data/./a.txt");',
        '    print(r1.unwrap());',
        '    let r2 = std.fs.read_file("data/sub/../a.txt");',
        '    print(r2.unwrap());',
        '    let r3 = std.fs.read_file("data//a.txt");',
        '    print(r3.unwrap());',
        '    print(str(std.fs.is_dir("data")));',
        '    print(str(std.fs.exists("data/sub/..")));',
        '    return 0;',
        '}',
      ]);
      const vm = runMing(['run', f], { cwd: fixture });
      const tr = runMing(['run', f, '--tree'], { cwd: fixture });
      check('v164.3:运行时授权内规范化与目录自匹配——data/./a.txt、data/sub/../a.txt、data//a.txt 读取成功,is_dir("data")/exists("data/sub/..") 为 true;VM/tree 均 exit 0 且 stdout 逐字节一致',
        vm.code === 0 && tr.code === 0 && vm.stdout === tr.stdout && vm.stdout === 'A\nA\nA\ntrue\ntrue\n',
        `vm=${vm.code}/${JSON.stringify(vm.stdout)} tree=${tr.code}/${JSON.stringify(tr.stdout)} vmerr=${JSON.stringify(first164(vm))}`);
    }

    // ---- v164.4 模式归一 + 前导 `..` 保留(目录模式 data/sub/../、data/./**;相对 ../data/) ----
    {
      const f1 = w164('pat_norm.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("data/sub/../") {',
        '    print(std.fs.read_file("data/./a.txt").unwrap());',
        '    print(str(std.fs.is_dir("data")));',
        '    return 0;',
        '}',
      ]);
      const f2 = w164('pat_norm2.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("data/./**") {',
        '    print(std.fs.read_file("data/sub/../a.txt").unwrap());',
        '    return 0;',
        '}',
      ]);
      const f3 = w164('pat_lead.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("../data/") {',
        '    print(std.fs.read_file("../data/./a.txt").unwrap());',
        '    return 0;',
        '}',
      ]);
      const f4 = w164('pat_lead_esc.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("../data/") {',
        '    let _ = std.fs.read_file("../data/../secret.txt");',
        '    return 0;',
        '}',
      ]);
      const wcwd = path.join(fixture, 'work');
      const rs = [[f1, fixture], [f2, fixture], [f3, wcwd]].map(([f, cwd]) => [runMing(['run', f], { cwd }), runMing(['run', f, '--tree'], { cwd })]);
      const r4vm = runMing(['run', f4], { cwd: wcwd });
      const r4tr = runMing(['run', f4, '--tree'], { cwd: wcwd });
      const want4 = ': error M3054[fs-path-denied]: fs 路径未授权: 函数 main 请求 "../data/../secret.txt",活跃授权集 [fs("../data/")]' + M3054_TAIL;
      check('v164.4:模式归一与前导 .. 保留——fs("data/sub/../") 下 data/./a.txt 与 is_dir("data") 允许(stdout "A\\ntrue");fs("data/./**") 下 data/sub/../a.txt 允许;fs("../data/") 下 ../data/./a.txt 允许而 ../data/../secret.txt 归一为 ../secret.txt → M3054(VM/tree 首行逐字)',
        rs.every(([a, b]) => a.code === 0 && b.code === 0 && a.stdout === b.stdout)
        && rs[0][0].stdout === 'A\ntrue\n' && rs[1][0].stdout === 'A\n' && rs[2][0].stdout === 'A\n'
        && r4vm.code === 101 && r4tr.code === 101 && first164(r4vm).endsWith(want4) && first164(r4tr).endsWith(want4),
        `rs=${JSON.stringify(rs.map(([a, b]) => [a.code, a.stdout, b.code, b.stdout]))} e4=${JSON.stringify(first164(r4vm))}`);
    }

    // ---- v164.5 静态 M3055 归一化包含判定(原始模式进消息)----
    {
      const mk = (name, lines) => w164(name, lines);
      const pos = mk('static_pos.ming', [
        'use std.fs;',
        'fn a1() -> bool with fs("data/") { return true; }',
        'fn a2() -> bool with fs("data/./sub/*") { return true; }',
        'fn a3() -> bool with fs("data/./a.txt") { return true; }',
        'fn a4() -> bool with fs("data") { return true; }',
        'fn main() with fs("data/./"), io {',
        '    print(str(a1()));',
        '    fn call2() -> bool with fs("data/") { return a2(); }',
        '    fn call3() -> bool with fs("data/a.txt") { return a3(); }',
        '    fn call4() -> bool with fs("data/") { return a4(); }',
        '    print(str(call2()) + str(call3()) + str(call4()));',
        '}',
      ]);
      const rPos = runMing(['check', pos, '--json']);
      let posDiags = null;
      try { posDiags = JSON.parse(rPos.stdout).diagnostics ?? []; } catch { /* 具名失败 */ }
      const neg1 = mk('static_neg1.ming', [
        'fn c() -> bool with fs("data/../secret/") { return true; }',
        'fn main() with fs("data/"), io { print(str(c())); }',
      ]);
      const neg2 = mk('static_neg2.ming', [
        'fn c() -> bool with fs("data") { return true; }',
        'fn main() with fs("data/*"), io { print(str(c())); }',
      ]);
      const neg3 = mk('static_neg3.ming', [
        'fn c() -> bool with fs("data/./b.txt") { return true; }',
        'fn main() with fs("data/a.txt"), io { print(str(c())); }',
      ]);
      const parseM = (r) => { try { return (JSON.parse(r.stdout).diagnostics ?? []).filter((d) => d.code === 'M3055'); } catch { return []; } };
      const rn1 = runMing(['check', neg1, '--json']);
      const rn2 = runMing(['check', neg2, '--json']);
      const rn3 = runMing(['check', neg3, '--json']);
      const m1 = parseM(rn1), m2 = parseM(rn2), m3 = parseM(rn3);
      check('v164.5:静态 M3055 归一化包含——data/./ 覆盖 data/、data/ 覆盖 data/./sub/*、精确 data/a.txt 覆盖 data/./a.txt、目录 data/ 覆盖 data(目录自匹配)exit 0;data/ 不覆盖 data/../secret/(旧字面前缀漏洞,消息保原始模式)与精确 data/a.txt 不覆盖 data/./b.txt、data/* 不覆盖 data(目录本身)各 M3055 恰 1',
        rPos.code === 0 && Array.isArray(posDiags) && posDiags.length === 0
        && rn1.code === 1 && m1.length === 1 && m1[0].message.includes('"data/../secret/"') && m1[0].message.includes('fs("data/")')
        && rn2.code === 1 && m2.length === 1 && m2[0].message.includes('"data"')
        && rn3.code === 1 && m3.length === 1 && m3[0].message.includes('"data/./b.txt"') && m3[0].message.includes('fs("data/a.txt")'),
        `pos=${rPos.code}/${JSON.stringify((posDiags ?? []).map((d) => d.code + ':' + d.message.slice(0, 80)))} m1=${JSON.stringify(m1.map((d) => d.message.slice(0, 110)))} m2=${JSON.stringify(m2.map((d) => d.message.slice(0, 80)))} m3=${JSON.stringify(m3.map((d) => d.message.slice(0, 80)))}`);
    }

    // ---- v164.6 win32 大小写分支(平台守卫)----
    {
      const win = process.platform === 'win32';
      const f = w164('case_rt.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("data/") {',
        '    print(std.fs.read_file("DATA/a.txt").unwrap());',
        '    return 0;',
        '}',
      ]);
      const fSt = w164('case_static.ming', [
        'fn c() -> bool with fs("DATA/") { return true; }',
        'fn main() with fs("data/"), io { print(str(c())); }',
      ]);
      const vm = runMing(['run', f], { cwd: fixture });
      const tr = runMing(['run', f, '--tree'], { cwd: fixture });
      const chk = runMing(['check', fSt, '--json']);
      const wantDeny = ': error M3054[fs-path-denied]: fs 路径未授权: 函数 main 请求 "DATA/a.txt",活跃授权集 [fs("data/")]' + M3054_TAIL;
      const ok = win
        ? vm.code === 0 && tr.code === 0 && vm.stdout === 'A\n' && tr.stdout === 'A\n' && chk.code === 0
        : vm.code === 101 && tr.code === 101 && first164(vm).endsWith(wantDeny) && first164(tr).endsWith(wantDeny)
          && chk.code === 1 && (() => { try { return (JSON.parse(chk.stdout).diagnostics ?? []).some((d) => d.code === 'M3055'); } catch { return false; } })();
      check('v164.6:win32 大小写(平台守卫)——win32:fs("data/") 允许 DATA/a.txt 且静态 data/ 覆盖 DATA/;POSIX:保持大小写敏感(DATA/a.txt → M3054,静态 DATA/ → M3055)',
        ok,
        `platform=${process.platform} vm=${vm.code}/${JSON.stringify(vm.stdout)} tree=${tr.code} chk=${chk.code}/${JSON.stringify((chk.stdout || '').slice(0, 120))}`);
    }

    // ---- v164.7 裸 fs 零变化锚 + 非参数化 C 产物不含新 helper ----
    {
      const fBare = w164('bare_fs.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs {',
        '    print(std.fs.read_file("data/../secret.txt").unwrap());',
        '    return 0;',
        '}',
      ]);
      const vm = runMing(['run', fBare], { cwd: fixture });
      const tr = runMing(['run', fBare, '--tree'], { cwd: fixture });
      const emit = runMing(['cc', fBare, '--emit-c', '--out', path.join(dir164, 'out_bare')]);
      const cP = path.join(dir164, 'out_bare', 'bare_fs.c');
      const csrc = fs.existsSync(cP) ? fs.readFileSync(cP, 'utf8') : '';
      check('v164.7:裸 fs 零变化锚——with io, fs 读 data/../secret.txt 仍 exit 0 输出 SECRET-164(VM/tree 逐字节);非参数化 C --emit-c exit 0 且产物不含 ming_fs_norm/ming_fs_authorize/fs_auth_(裸 fs 零检查零表,输出形态零变化)',
        vm.code === 0 && tr.code === 0 && vm.stdout === 'SECRET-164\n' && tr.stdout === vm.stdout
        && emit.code === 0 && csrc.length > 0 && !csrc.includes('ming_fs_norm') && !csrc.includes('ming_fs_authorize') && !csrc.includes('fs_auth_'),
        `vm=${vm.code}/${JSON.stringify(vm.stdout)} tree=${tr.code}/${JSON.stringify(tr.stdout)} emit=${emit.code} marks=${[csrc.includes('ming_fs_norm'), csrc.includes('ming_fs_authorize'), csrc.includes('fs_auth_')].join('/')}`);
    }

    // gcc 探测(graceful skip;与 §123 det4 同惯例)
    const det164 = (() => {
      const cands = [];
      if (process.env.MING_CC) cands.push(process.env.MING_CC);
      cands.push('gcc', 'clang', 'cc');
      for (const pp of ['C:/w64devkit/bin/gcc.exe', 'C:/mingw64/bin/gcc.exe']) if (fs.existsSync(pp)) cands.push(pp);
      for (const c of cands) { try { const rr = spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 15000 }); if (rr.status === 0) return c; } catch { /* 次优 */ } }
      return null;
    })();
    const ccRun164 = (f, base, outSub, cwdFix) => {
      const outDir = path.join(dir164, outSub);
      const emit = runMing(['cc', f, '--emit-c', '--out', outDir]);
      const csrc = fs.existsSync(path.join(outDir, base + '.c')) ? fs.readFileSync(path.join(outDir, base + '.c'), 'utf8') : '';
      if (!det164 || emit.code !== 0 || !csrc) return { emit, csrc, run: null };
      const exe = path.join(outDir, base + (process.platform === 'win32' ? '.exe' : ''));
      const rc = spawnSync(det164, [path.join(outDir, base + '.c'), '-o', exe, '-lm', ...(process.platform === 'win32' ? ['-lws2_32'] : [])], { encoding: 'utf8', timeout: 60000 });
      if (rc.status !== 0) return { emit, csrc, run: { code: 'gcc-fail', stdout: '', stderr: (rc.stderr || '').split('\n')[0] } };
      const re = spawnSync(exe, [], { encoding: 'utf8', timeout: 30000, cwd: cwdFix });
      return { emit, csrc, run: { code: re.status, stdout: re.stdout ?? '', stderr: re.stderr ?? '' } };
    };

    // ---- v164.8 C 腿逃逸拒绝(gcc 门控):首行与 tree 逐字 + 不泄漏 ----
    {
      const f = w164('c_esc.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("data/") {',
        '    let r = std.fs.read_file("data/../secret.txt");',
        '    print(r.unwrap());',
        '    return 0;',
        '}',
      ]);
      const t = runMing(['run', f, '--tree'], { cwd: fixture });
      const cr = ccRun164(f, 'c_esc', 'out_c_esc', fixture);
      const ok = t.code === 101 && cr.emit.code === 0 && cr.csrc.includes('ming_fs_norm')
        && (cr.run === null || (cr.run.code === 101 && cr.run.stdout === '' && !String(cr.run.stdout).includes('SECRET-164')
          && !String(cr.run.stderr).includes('SECRET-164')
          && first164(cr.run) === first164(t)));
      check('v164.8:C 腿逃逸拒绝——fs("data/") 下 read_file("data/../secret.txt") C 产物含 ming_fs_norm 并 exit 101、stdout 空、无 secret 泄漏、stderr 首行与 tree 逐字相等;无 gcc 优雅跳过',
        ok, `emit=${cr.emit.code} marks=${cr.csrc.includes('ming_fs_norm')} tree=${t.code}/${JSON.stringify(first164(t))} run=${JSON.stringify(cr.run)}`);
    }

    // ---- v164.9 C 腿归一正例 + 目录自匹配 + `/*` 边界(gcc 门控)----
    {
      const fPos = w164('c_pos.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("data/sub/../") {',
        '    print(std.fs.read_file("data/./a.txt").unwrap());',
        '    print(std.fs.read_file("data/sub/../a.txt").unwrap());',
        '    print(str(std.fs.is_dir("data")));',
        '    print(str(std.fs.exists("data/sub/..")));',
        '    return 0;',
        '}',
      ]);
      const fChildOk = w164('c_child_pos.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("data/*") {',
        '    print(std.fs.read_file("data/./a.txt").unwrap());',
        '    print(std.fs.read_file("data/sub/../a.txt").unwrap());',
        '    return 0;',
        '}',
      ]);
      const fChildSelf = w164('c_child_self.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("data/*") {',
        '    print(std.fs.read_file("data/sub/../a.txt").unwrap());',
        '    print(str(std.fs.is_dir("data")));',
        '    return 0;',
        '}',
      ]);
      const tPos = runMing(['run', fPos, '--tree'], { cwd: fixture });
      const cP = ccRun164(fPos, 'c_pos', 'out_c_pos', fixture);
      const tOk = runMing(['run', fChildOk, '--tree'], { cwd: fixture });
      const cOk = ccRun164(fChildOk, 'c_child_pos', 'out_c_child_pos', fixture);
      const tSelf = runMing(['run', fChildSelf, '--tree'], { cwd: fixture });
      const cSelf = ccRun164(fChildSelf, 'c_child_self', 'out_c_child_self', fixture);
      const selfLeg = (t, c) => t.code === 101 && (c.run === null || (c.run.code === 101 && c.run.stdout === t.stdout && first164(c.run) === first164(t)));
      check('v164.9:C 腿归一正例——fs("data/sub/../") 下 data/./a.txt、data/sub/../a.txt、is_dir("data")、exists("data/sub/..") 与 tree stdout 逐字节一致("A\\nA\\ntrue\\ntrue");fs("data/*") 下 data/./a.txt 与 data/sub/../a.txt 允许(直接子项),is_dir("data") 仍 M3054 首行与 tree 逐字相等;无 gcc 优雅跳过',
        tPos.code === 0 && cP.emit.code === 0 && (cP.run === null || (cP.run.code === 0 && cP.run.stdout === tPos.stdout))
        && tPos.stdout === 'A\nA\ntrue\ntrue\n'
        && tOk.code === 0 && cOk.emit.code === 0 && (cOk.run === null || (cOk.run.code === 0 && cOk.run.stdout === tOk.stdout))
        && tOk.stdout === 'A\nA\n'
        && selfLeg(tSelf, cSelf),
        `pos=${JSON.stringify(cP.run)} tpos=${tPos.code}/${JSON.stringify(tPos.stdout)} ok=${JSON.stringify(cOk.run)} tself=${tSelf.code}/${JSON.stringify(first164(tSelf).slice(-90))} self=${JSON.stringify(cSelf.run)}`);
    }

    // ---- v164.10 AOT 产物:参数化 fs + `../` build → dist M3054;effectParams 原始字节不变 ----
    {
      const proj = path.join(dir164, 'proj_aot');
      fs.mkdirSync(proj, { recursive: true });
      fs.writeFileSync(path.join(proj, 'ming.toml'), '[project]\nname = "proj_aot"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
      fs.writeFileSync(path.join(proj, 'main.ming'), [
        'use std.fs;',
        'fn main() with io, fs("data/") {',
        '    let _ = std.fs.read_file("data/../secret.txt");',
        '}',
      ].join('\n') + '\n', 'utf8');
      const b = runMing(['build'], { cwd: proj });
      const dist = spawnSync(process.execPath, [path.join(proj, 'dist', 'ming-app.mjs')], { cwd: proj, encoding: 'utf8', timeout: 60000 });
      let ep = null;
      try { ep = JSON.parse(fs.readFileSync(path.join(proj, 'dist', 'app.bytecode.json'), 'utf8')).functions.find((x) => x.name === 'main').sig.effectParams; } catch { /* 具名失败 */ }
      const artFirst = String(dist.stderr || '').split('\n')[0];
      const msgBody = 'fs 路径未授权: 函数 main 请求 "data/../secret.txt",活跃授权集 [fs("data/")]' + M3054_TAIL;
      check('v164.10:AOT 产物——参数化 fs("data/") + data/../secret.txt build → dist run exit 101 且首行 M3054: 消息体逐字(请求原始路径);产物 main.sig.effectParams 保持原始模式 ["data/"] 字节不变',
        b.code === 0 && dist.status === 101 && artFirst === 'M3054: ' + msgBody
        && JSON.stringify(ep) === JSON.stringify({ fs: ['data/'] }),
        `build=${b.code} dist=${dist.status} first=${JSON.stringify(artFirst.slice(0, 130))} ep=${JSON.stringify(ep)} berr=${JSON.stringify((b.stderr || '').slice(0, 100))}`);
    }

    // ---- v164.11 前导 `..` 模式不向上逃逸(评审 Critical 1):fs("../") 允许 ../secret,拒绝 ../../secret;fs("../*") 拒绝 ../..;VM/tree/C ----
    {
      const jail = path.join(fixture, 'jail');
      const inner = path.join(jail, 'inner');
      fs.mkdirSync(inner, { recursive: true });
      fs.writeFileSync(path.join(jail, 'secret.txt'), 'JAIL-164', 'utf8');
      const fAllow = w164('lead_dot_allow.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("../") {',
        '    print(std.fs.read_file("../secret.txt").unwrap());',
        '    return 0;',
        '}',
      ]);
      const fEsc = w164('lead_dot_esc.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("../") {',
        '    let r = std.fs.read_file("../../secret.txt");',
        '    print(r.unwrap());',
        '    return 0;',
        '}',
      ]);
      const fChild = w164('lead_dot_child.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("../*") {',
        '    let r = std.fs.read_file("../..");',
        '    print(r.unwrap());',
        '    return 0;',
        '}',
      ]);
      const aVm = runMing(['run', fAllow], { cwd: inner });
      const aTr = runMing(['run', fAllow, '--tree'], { cwd: inner });
      const eVm = runMing(['run', fEsc], { cwd: inner });
      const eTr = runMing(['run', fEsc, '--tree'], { cwd: inner });
      const cVm = runMing(['run', fChild], { cwd: inner });
      const cTr = runMing(['run', fChild, '--tree'], { cwd: inner });
      const cAllow = ccRun164(fAllow, 'lead_dot_allow', 'out_lead_allow', inner);
      const cEsc = ccRun164(fEsc, 'lead_dot_esc', 'out_lead_esc', inner);
      const wantEsc = ': error M3054[fs-path-denied]: fs 路径未授权: 函数 main 请求 "../../secret.txt",活跃授权集 [fs("../")]' + M3054_TAIL;
      const wantChild = ': error M3054[fs-path-denied]: fs 路径未授权: 函数 main 请求 "../..",活跃授权集 [fs("../*")]' + M3054_TAIL;
      const cOk = cAllow.emit.code === 0 && (cAllow.run === null || (cAllow.run.code === 0 && cAllow.run.stdout === 'JAIL-164\n'));
      const cEscOk = cEsc.emit.code === 0 && (cEsc.run === null || (cEsc.run.code === 101 && cEsc.run.stdout === '' && !String(cEsc.run.stderr).includes('SECRET-164') && first164(cEsc.run) === first164(eTr)));
      check('v164.11:前导 .. 目录/子项模式不向上逃逸(评审 Critical 1)——fs("../") 允许 ../secret.txt(JAIL-164)但 ../.. 逃逸的 ../../secret.txt → M3054 exit 101(VM/tree 首行逐字,无 SECRET 泄漏);fs("../*") 对 "../.." → M3054(余段 .. 拒绝);C 腿正/反例与 tree 一致,gcc 门控',
        aVm.code === 0 && aTr.code === 0 && aVm.stdout === 'JAIL-164\n' && aTr.stdout === aVm.stdout
        && eVm.code === 101 && eTr.code === 101 && eVm.stdout === '' && eTr.stdout === ''
        && first164(eVm).endsWith(wantEsc) && first164(eTr).endsWith(wantEsc) && !String(eVm.stderr).includes('SECRET-164')
        && cVm.code === 101 && cTr.code === 101 && cVm.stdout === '' && first164(cVm).endsWith(wantChild) && first164(cTr).endsWith(wantChild)
        && cOk && cEscOk,
        `a=${aVm.code}/${JSON.stringify(aVm.stdout)} e=${eVm.code}/${JSON.stringify(first164(eVm).slice(-90))} c=${cVm.code}/${JSON.stringify(first164(cVm).slice(-80))} cAllow=${JSON.stringify(cAllow.run)} cEsc=${JSON.stringify(cEsc.run)}`);
    }

    // ---- v164.12 静态 M3055 前导 `..` 包含判定(评审 Critical 1):fs("../") 不覆盖 ../../ / ../../secret.txt;fs("../*") 不覆盖 ../.. ----
    {
      const pos = w164('lead_static_pos.ming', [
        'fn d1() -> bool with fs("../data/") { return true; }',
        'fn d2() -> bool with fs("../secret.txt") { return true; }',
        'fn main() with fs("../"), io { print(str(d1()) + str(d2())); }',
      ]);
      const neg1 = w164('lead_static_neg1.ming', [
        'fn c() -> bool with fs("../../") { return true; }',
        'fn main() with fs("../"), io { print(str(c())); }',
      ]);
      const neg2 = w164('lead_static_neg2.ming', [
        'fn c() -> bool with fs("../../secret.txt") { return true; }',
        'fn main() with fs("../"), io { print(str(c())); }',
      ]);
      const neg3 = w164('lead_static_neg3.ming', [
        'fn c() -> bool with fs("../..") { return true; }',
        'fn main() with fs("../*"), io { print(str(c())); }',
      ]);
      const parseM = (r) => { try { return (JSON.parse(r.stdout).diagnostics ?? []).filter((d) => d.code === 'M3055'); } catch { return []; } };
      const rPos = runMing(['check', pos, '--json']);
      const r1 = runMing(['check', neg1, '--json']);
      const r2 = runMing(['check', neg2, '--json']);
      const r3 = runMing(['check', neg3, '--json']);
      const m1 = parseM(r1), m2 = parseM(r2), m3 = parseM(r3);
      check('v164.12:静态 M3055 前导 .. 包含判定(评审 Critical 1)——调用方 fs("../") 覆盖 fs("../data/")/fs("../secret.txt") exit 0 零诊断;不覆盖 fs("../../")(目录向上逃逸)、fs("../../secret.txt")(文件向上逃逸)、fs("../*") 不覆盖 fs("../..")(child 余段 ..)各 M3055 恰 1(消息保原始模式)',
        rPos.code === 0 && parseM(rPos).length === 0 && (() => { try { return (JSON.parse(rPos.stdout).diagnostics ?? []).length === 0; } catch { return false; } })()
        && r1.code === 1 && m1.length === 1 && m1[0].message.includes('"../../"') && m1[0].message.includes('fs("../")')
        && r2.code === 1 && m2.length === 1 && m2[0].message.includes('"../../secret.txt"') && m2[0].message.includes('fs("../")')
        && r3.code === 1 && m3.length === 1 && m3[0].message.includes('"../.."') && m3[0].message.includes('fs("../*")'),
        `pos=${rPos.code}/${JSON.stringify(parseM(rPos).map((d) => d.message.slice(0, 80)))} m1=${JSON.stringify(m1.map((d) => d.message.slice(0, 90)))} m2=${JSON.stringify(m2.map((d) => d.message.slice(0, 90)))} m3=${JSON.stringify(m3.map((d) => d.message.slice(0, 90)))}`);
    }

    // ---- v164.13 模式 NUL fail-closed 三腿一致(评审 Important 2):C 表显式长度,不再被 strlen 截断成目录授权 ----
    {
      const fNul1 = w164('nul_pat1.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("data/\\0") {',
        '    print(std.fs.read_file("data/a.txt").unwrap());',
        '    return 0;',
        '}',
      ]);
      const fNul2 = w164('nul_pat2.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("data/\\0secret") {',
        '    print(std.fs.read_file("data/a.txt").unwrap());',
        '    return 0;',
        '}',
      ]);
      const legs = [];
      for (const [f, base, out] of [[fNul1, 'nul_pat1', 'out_nul1'], [fNul2, 'nul_pat2', 'out_nul2']]) {
        const vm = runMing(['run', f], { cwd: fixture });
        const tr = runMing(['run', f, '--tree'], { cwd: fixture });
        const cr = ccRun164(f, base, out, fixture);
        legs.push({ vm, tr, cr });
      }
      const okLeg = ({ vm, tr, cr }) => vm.code === 101 && tr.code === 101 && vm.stdout === '' && tr.stdout === ''
        && first164(vm).includes('M3054[fs-path-denied]') && first164(vm).includes('活跃授权集 [fs("data/\u0000') && first164(vm) === first164(tr)
        && cr.emit.code === 0 && cr.csrc.includes('_len[]')
        && (cr.run === null || (cr.run.code === 101 && cr.run.stdout === ''
          && first164(cr.run).includes('M3054[fs-path-denied]') && first164(cr.run).includes('请求 "data/a.txt"')
          && first164(cr.run).includes('活跃授权集 [fs("data/')));
      check('v164.13:模式 NUL fail-closed 三腿一致(评审 Important 2)——fs("data/\\0") 与 fs("data/\\0secret") 下 read_file("data/a.txt") tree/VM/C 均 M3054 exit 101(不截断成 data/ 授权;stdout 空);C 产物含 fs_auth_*_len[] 显式长度表并按显式长度拒绝(stdio %s 显示在 NUL 截断,仅显示差;判定 fail-closed);无 gcc 优雅跳过',
        okLeg(legs[0]) && okLeg(legs[1]),
        `n1=${JSON.stringify(legs[0].cr.run)} vm1=${legs[0].vm.code} tr1=${JSON.stringify(first164(legs[0].tr))} n2=${JSON.stringify(legs[1].cr.run)} vm2=${legs[1].vm.code}`);
    }

    // ---- v164.14 C 腿补测(评审 Minor 4):混合分隔符逃逸 / win32 折叠分支 / UNC 冒号前缀(Important 3) ----
    {
      const fMix = w164('c_mix.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("data/") {',
        '    let r = std.fs.read_file("data/.\\\\..\\\\secret.txt");',
        '    print(r.unwrap());',
        '    return 0;',
        '}',
      ]);
      const tMix = runMing(['run', fMix, '--tree'], { cwd: fixture });
      const vMix = runMing(['run', fMix], { cwd: fixture });
      const cMix = ccRun164(fMix, 'c_mix', 'out_c_mix', fixture);
      const mixOk = tMix.code === 101 && vMix.code === 101 && tMix.stdout === '' && vMix.stdout === ''
        && cMix.emit.code === 0 && (cMix.run === null || (cMix.run.code === 101 && cMix.run.stdout === '' && !String(cMix.run.stderr).includes('SECRET-164') && first164(cMix.run) === first164(tMix)));
      const fCase = w164('c_case.ming', [
        'use std.fs;',
        'fn main() -> i64 with io, fs("data/") {',
        '    print(std.fs.read_file("DATA/a.txt").unwrap());',
        '    return 0;',
        '}',
      ]);
      const win = process.platform === 'win32';
      const tCase = runMing(['run', fCase, '--tree'], { cwd: fixture });
      const vCase = runMing(['run', fCase], { cwd: fixture });
      const cCase = ccRun164(fCase, 'c_case', 'out_c_case', fixture);
      const caseOk = win
        ? tCase.code === 0 && vCase.code === 0 && tCase.stdout === 'A\n' && vCase.stdout === 'A\n'
          && cCase.emit.code === 0 && (cCase.run === null || (cCase.run.code === 0 && cCase.run.stdout === tCase.stdout))
        : tCase.code === 101 && vCase.code === 101 && first164(tCase) === first164(vCase)
          && cCase.emit.code === 0 && (cCase.run === null || (cCase.run.code === 101 && cCase.run.stdout === '' && first164(cCase.run) === first164(tCase)));
      const uncs = [
        ['unc_srv', '//server/C:/a/', '//server/C:a/x'],
        ['unc_dot', '//./C:/a/', '//./C:a/x'],
      ];
      const uncOk = uncs.map(([base, pat, req]) => {
        const f = w164(base + '.ming', [
          'use std.fs;',
          'fn main() -> i64 with io, fs("' + pat + '") {',
          '    print(std.fs.read_file("' + req + '").unwrap());',
          '    return 0;',
          '}',
        ]);
        const t = runMing(['run', f, '--tree'], { cwd: fixture });
        const v = runMing(['run', f], { cwd: fixture });
        const c = ccRun164(f, base, 'out_' + base, fixture);
        const want = ': error M3054[fs-path-denied]: fs 路径未授权: 函数 main 请求 "' + req + '",活跃授权集 [fs("' + pat + '")]' + M3054_TAIL;
        const cLeg = c.emit.code === 0 && (c.run === null || (c.run.code === 101 && c.run.stdout === '' && first164(c.run) === first164(t)));
        const legOk = t.code === 101 && v.code === 101 && t.stdout === '' && v.stdout === '' && first164(t).endsWith(want) && first164(v).endsWith(want) && cLeg;
        return { ok: legOk, run: c.run, t: t.code };
      });
      check('v164.14:C 腿补测(评审 Minor 4 / Important 3)——混合分隔符 data/.\\..\\secret.txt C exit 101 首行与 tree 逐字且无泄漏;DATA/a.txt win32 C/tree/VM 允许 exit 0 输出 A、POSIX 三腿 M3054 首行一致;UNC 冒号前缀 //server/C:/a/ 与 //./C:/a/ 不再误匹配 //server/C:a/x、//./C:a/x(tree/VM/C 均 M3054 首行逐字;纯函数矩阵另覆盖 //?/C:/ 归一,源码模式受 M2008 "?" 拒绝不进运行时);无 gcc 优雅跳过',
        mixOk && caseOk && uncOk.every((x) => x.ok),
        `mix=${JSON.stringify({ t: tMix.code, v: vMix.code, c: cMix.run })} case=${JSON.stringify({ win, t: tCase.code, v: vCase.code, c: cCase.run })} unc=${JSON.stringify(uncOk)}`);
    }

    // ---- v164.15 P2-3e userinfo @ fail-closed 三腿一致(authority 含 @ 一律 M3056 解析失败) ----
    {
      const m3056Tail = ';提示:URL 须形如 scheme://host/...,在 with net(host = "...") 声明中加入该 host';
      const cases = [
        ['userinfo_colon', 'net(host = "127.0.0.1")', 'http://127.0.0.1:80@localhost:1/secret'],
        ['userinfo_nocolon', 'net(host = "127.0.0.1")', 'http://127.0.0.1@localhost:1/secret'],
        ['userinfo_allowed', 'net(host = "localhost")', 'http://user:pass@localhost:1/secret'],
      ];
      const legs = cases.map(([base, auth, url]) => {
        const f = w164(base + '.ming', [
          'use std.net;',
          'fn main() -> i64 with io, ' + auth + ' {',
          '    let r = std.net.http_get("' + url + '");',
          '    print(str(r.is_err()));',
          '    return 0;',
          '}',
        ]);
        const vm = runMing(['run', f], { cwd: fixture });
        const tr = runMing(['run', f, '--tree'], { cwd: fixture });
        const cr = ccRun164(f, base, 'out_' + base, fixture);
        const want = ': error M3056[net-host-denied]: net host 解析失败: 函数 main 请求 URL "' + url + '"(fail-closed),活跃授权集 [' + auth + ']' + m3056Tail;
        return { base, vm, tr, cr, want };
      });
      const legOk = (l) => l.vm.code === 101 && l.tr.code === 101 && l.vm.stdout === '' && l.tr.stdout === ''
        && first164(l.vm).endsWith(l.want) && first164(l.tr).endsWith(l.want) && l.vm.stderr === l.tr.stderr
        && l.cr.emit.code === 0 && l.cr.csrc.includes('ming_net_ci_eq')
        && (l.cr.run === null || (l.cr.run.code === 101 && l.cr.run.stdout === '' && first164(l.cr.run) === first164(l.tr)));
      check('v164.15:P2-3e userinfo @ fail-closed parity——authority 含 @(带端口 127.0.0.1:80@localhost、无冒号 127.0.0.1@localhost、user:pass@已授权 host)VM/tree/C 三腿均 M3056 net host 解析失败 exit 101、stdout 空、首行与 tree 逐字相等(旧 C 按首个 ":" 截成授权 host 放行/误报);C 产物含 ming_net_ci_eq;无 gcc 优雅跳过',
        legs.every(legOk),
        legs.map((l) => `${l.base}: vm=${l.vm.code} tr=${l.tr.code} first=${JSON.stringify(first164(l.tr).slice(-120))} c=${JSON.stringify(l.cr.run)}`).join(' | '));
    }

    // ---- v164.16 P2-3e host/scheme 大小写不敏感 parity + 不过度阻断 ----
    {
      const mkRun = (base, auth, url, body) => {
        const f = w164(base + '.ming', [
          'use std.net;',
          'fn main() -> i64 with io, ' + auth + ' {',
          '    let r = std.net.http_get("' + url + '");',
          ...body,
          '    return 0;',
          '}',
        ]);
        const vm = runMing(['run', f], { cwd: fixture });
        const tr = runMing(['run', f, '--tree'], { cwd: fixture });
        const cr = ccRun164(f, base, 'out_' + base, fixture);
        return { vm, tr, cr };
      };
      const isErrBody = ['    print(str(r.is_err()));'];
      const allowOk = (x) => x.vm.code === 0 && x.tr.code === 0 && x.vm.stdout === 'true\n' && x.tr.stdout === 'true\n'
        && x.cr.emit.code === 0 && (x.cr.run === null || (x.cr.run.code === 0 && x.cr.run.stdout === 'true\n'));
      const aHostUp = mkRun('net_host_allow_up', 'net(host = "LOCALHOST")', 'http://localhost:1/x', isErrBody);
      const aHostLo = mkRun('net_host_allow_lo', 'net(host = "localhost")', 'http://LOCALHOST:1/x', isErrBody);
      const aSchUp = mkRun('net_scheme_allow_up', 'net(host = "127.0.0.1", scheme = "HTTP")', 'http://127.0.0.1:1/x', isErrBody);
      const aSchUrlUp = mkRun('net_scheme_url_up', 'net(host = "127.0.0.1", scheme = "http")', 'HTTP://127.0.0.1:1/x', ['    print(r.unwrap_err());']);
      const urlSchOk = aSchUrlUp.vm.code === 0 && aSchUrlUp.tr.code === 0
        && aSchUrlUp.vm.stdout.length > 0 && aSchUrlUp.tr.stdout.length > 0
        && aSchUrlUp.cr.emit.code === 0
        && (aSchUrlUp.cr.run === null || (aSchUrlUp.cr.run.code === 0 && aSchUrlUp.cr.run.stdout.includes('连接失败')
          && !aSchUrlUp.cr.run.stdout.includes('仅支持 http')));
      const denyCase = (base, auth, url, wantFirst) => {
        const x = mkRun(base, auth, url, isErrBody);
        const ok = x.vm.code === 101 && x.tr.code === 101 && x.vm.stdout === '' && x.tr.stdout === ''
          && first164(x.vm).endsWith(wantFirst) && first164(x.tr).endsWith(wantFirst) && x.vm.stderr === x.tr.stderr
          && x.cr.emit.code === 0 && (x.cr.run === null || (x.cr.run.code === 101 && x.cr.run.stdout === '' && first164(x.cr.run) === first164(x.tr)));
        return { ok, x };
      };
      const dScheme = denyCase('net_deny_scheme_case', 'net(host = "localhost", scheme = "HTTP")', 'https://localhost:1/x',
        ': error M3056[net-host-denied]: net scheme 未授权: 函数 main 请求 URL "https://localhost:1/x",活跃授权集 [net(host = "localhost")],请求 scheme "https",活跃 scheme 授权集 [net(scheme = "HTTP")];提示:在 with net(scheme = "...") 声明中加入该 scheme(不声明 scheme 键 = 任意 scheme 授权)');
      const dHost = denyCase('net_deny_host_partial', 'net(host = "localhost")', 'http://LOCALHOST.evil:1/x',
        ': error M3056[net-host-denied]: net host 未授权: 函数 main 请求 host "LOCALHOST.evil"(URL "http://LOCALHOST.evil:1/x"),活跃授权集 [net(host = "localhost")];提示:在 with net(host = "...") 声明中加入该 host');
      check('v164.16:P2-3e host/scheme 大小写不敏感 parity——授权 host 大写/URL 小写、授权小写/URL 大写、授权 scheme 大写/URL 小写均放行(VM/tree/C exit 0,is_err true 连接保留端口 1);授权 scheme=http/URL=HTTP:// 放行且 C 实走连接失败(非"仅支持 http");越权 scheme 大小写混合(HTTP 授权 vs https 请求)与 host 前缀不匹配(LOCALHOST.evil)仍 M3056 首行与 tree 逐字;无 gcc 优雅跳过',
        allowOk(aHostUp) && allowOk(aHostLo) && allowOk(aSchUp) && urlSchOk && dScheme.ok && dHost.ok,
        `hostUp=${JSON.stringify(aHostUp.cr.run)} hostLo=${JSON.stringify(aHostLo.cr.run)} schUp=${JSON.stringify(aSchUp.cr.run)} schUrl=${JSON.stringify(aSchUrlUp.cr.run)} dScheme=${JSON.stringify(dScheme.x.cr.run)} dHost=${JSON.stringify(dHost.x.cr.run)} vm=${[aHostUp.vm.code, aHostLo.vm.code, aSchUp.vm.code, dScheme.x.vm.code, dHost.x.vm.code].join('/')}`);
    }

    // ---- v164.17 P2-3c 非参数化效果带参 M2008 锁定(位置/键名两形态全覆盖) ----
    {
      const posReject = ['io', 'time', 'net', 'sync', 'proc', 'env', 'rand', 'crypto', 'ffi', 'unsafe', 'eval', 'asm', 'exec', 'async', 'host'];
      const namedReject = ['io', 'time', 'sync', 'proc', 'env', 'rand', 'crypto', 'ffi', 'unsafe', 'eval', 'asm', 'async', 'host', 'fs'];
      const posMsg = (eff) => `效果 "${eff}" 不支持位置参数:参数化效果仅 fs("路径模式")/net(host = "...")/exec(allow = [...])(ADR-021/ADR-022 §1)`;
      const namedMsg = (eff) => `效果 "${eff}" 不支持键名参数(键名形态仅 net(host = "...") / exec(allow = [...]);fs 仅支持位置形态 fs("路径模式"))——ADR-021/ADR-022 §1`;
      const probeReject = (name, src, wantMsg) => {
        const f = w164(name + '.ming', [src]);
        const r = runMing(['check', f, '--json', '--no-cache']);
        let j = null;
        try { j = JSON.parse(r.stdout); } catch { /* 具名失败 */ }
        const ds = j && Array.isArray(j.diagnostics) ? j.diagnostics : null;
        const d = ds && ds.length === 1 ? ds[0] : null;
        const ok = r.code === 1 && !!j && j.ok === false && !!d
          && d.code === 'M2008' && d.name === 'invalid-effect-param' && d.severity === 'error' && d.message === wantMsg;
        return { name, ok, got: `${r.code}/${d ? d.code + ':' + JSON.stringify(d.message) : JSON.stringify((r.stdout || '').slice(0, 120))}` };
      };
      const posRes = posReject.map((eff) => probeReject('p2c3_pos_' + eff, `fn main() with ${eff}("x") { }`, posMsg(eff)));
      const namedRes = namedReject.map((eff) => probeReject('p2c3_named_' + eff, `fn main() with ${eff}(allow = ["x"]) { }`, namedMsg(eff)));
      const bad = [...posRes, ...namedRes].filter((x) => !x.ok);
      check('v164.17:P2-3c 非参数化效果带参 M2008 锁定——15 个效果位置带参(io/time/net/sync/proc/env/rand/crypto/ffi/unsafe/eval/asm/exec/async/host;net/exec 仅键名形态)与 14 个效果键名带参(上述非 net/exec 去 fs 加 fs)逐项 ming check --json --no-cache exit 1、恰 1 条 M2008[invalid-effect-param] error 且消息逐字(仅 fs 位置/net 键名/exec 键名为参数化形态)',
        bad.length === 0,
        `bad=${JSON.stringify(bad.slice(0, 6))} total=${posRes.length + namedRes.length} badCount=${bad.length}`);
    }

    // ---- v164.18 P2-3c 正例:裸效果与合法参数形态均接受 ----
    {
      const okCases = [
        ['bare_env_time', 'fn main() with env, time { }'],
        ['bare_all_named', 'fn main() with io, time, fs, net, sync, proc, env, rand, crypto, ffi, unsafe, eval, asm, async, host { }'],
        ['bare_exec', 'fn main() with exec { }'],
        ['param_fs_dir', 'fn main() with io, fs("data/**") { }'],
        ['param_fs_exact', 'fn main() with fs("data/x.csv") { }'],
        ['param_net_host', 'fn main() with net(host = "api.example.com") { }'],
        ['param_net_host_scheme', 'fn main() with net(host = "api.example.com", scheme = "https") { }'],
        ['param_exec', 'fn main() with exec(allow = ["git", "make"]) { }'],
        ['param_exec_empty', 'fn main() with exec(allow = []) { }'],
      ];
      const res = okCases.map(([name, src]) => {
        const f = w164('p2c3_ok_' + name + '.ming', [src]);
        const r = runMing(['check', f, '--json', '--no-cache']);
        let j = null;
        try { j = JSON.parse(r.stdout); } catch { /* 具名失败 */ }
        const ok = r.code === 0 && !!j && j.ok === true && Array.isArray(j.diagnostics) && j.diagnostics.length === 0;
        return { name, ok, got: `${r.code}/${JSON.stringify(j ? { ok: j.ok, diagnostics: j.diagnostics } : (r.stdout || '').slice(0, 120))}` };
      });
      const bad = res.filter((x) => !x.ok);
      check('v164.18:P2-3c 正例——裸 with env, time 与全 15 裸效果及裸 exec 均 check exit 0/ok:true/零诊断;合法参数形态 fs("data/**")、fs("data/x.csv")、net(host = "...", scheme = "...")、exec(allow = ["git", "make"])、exec(allow = []) 均接受(exit 0/零诊断)',
        bad.length === 0,
        `bad=${JSON.stringify(bad)} total=${res.length}`);
    }

    // ---- v164.19–27 P2-3b:exec(allow) 精确 argv 模板(无空白条目 legacy 兼容) ----
    {
      const q164 = (s) => JSON.stringify(s);
      const allowLit = (arr) => arr.map(q164).join(', ');
      let eN = 0;
      const eCall = (cmd, args) => { const v = 'r' + (eN++); return `    let ${v} = std.proc.exec(${q164(cmd)}, [${args.map(q164).join(', ')}]); print(str(${v}.is_err()));`; };
      const eProg = (name, allow, calls) => w164(name, [
        'use std.proc;',
        `fn main() with io, exec(allow = [${allowLit(allow)}]) {`,
        ...calls,
        '}',
      ]);
      const bothEng = (f) => [runMing(['run', f], { cwd: dir164 }), runMing(['run', f, '--tree'], { cwd: dir164 })];
      const eLegacyMsg = (cmd, allow) => 'error M3057[exec-cmd-denied]: exec 命令未授权: 函数 main 请求 "' + cmd + '",活跃授权集 [exec(allow = [' + allow.map((a) => '"' + a + '"').join(', ') + '])];提示:在 with exec(allow = ["..."]) 声明中加入该命令(按 argv 首参基名匹配:"git" 与 "/usr/bin/git" 皆匹配 "git")';
      const E_TPL_TAIL = ';提示:在 with exec(allow = ["..."]) 声明中加入该命令(无空白的条目按 argv 首参基名匹配任意参数;含空白的条目为精确 argv 模板,按 ASCII 空白切分且参数须逐项精确相等,例如 "git status" 仅匹配 ["git", "status"])';
      const eTplMsg = (cmd, args, allow) => 'error M3057[exec-cmd-denied]: exec 命令未授权: 函数 main 请求 "' + cmd + '" 参数 [' + args.map((a) => '"' + a + '"').join(', ') + '],活跃授权集 [exec(allow = [' + allow.map((a) => '"' + a + '"').join(', ') + '])]' + E_TPL_TAIL;
      const eDeny = (res, want) => res[0].code === 101 && res[1].code === 101 && res[0].stdout === '' && res[1].stdout === ''
        && first164(res[0]) === first164(res[1]) && first164(res[0]).endsWith(want);

      // v164.19 legacy 基名允许/拒绝 + 旧消息逐字节
      {
        const fOk = eProg('p23b_legacy_ok.ming', ['git'], [eCall('/nonexistent-b164/git', ['--version'])]);
        const fBad = eProg('p23b_legacy_bad.ming', ['git'], [eCall('make', ['--version'])]);
        const ok = bothEng(fOk), bad = bothEng(fBad);
        check('v164.19:P2-3b legacy 兼容——无空白 allow ["git"] 基名匹配(绝对路径 /nonexistent-b164/git 剥离后过门,VM/tree exit 0 stdout "false\\n" 无 M3057);越权 make VM/tree exit 101、stdout 空、首行逐字节等于旧版 M3057 消息(legacy 文案零变化)',
          ok[0].code === 0 && ok[1].code === 0 && ok[0].stdout === 'false\n' && ok[1].stdout === 'false\n'
          && !ok[0].stderr.includes('M3057') && !ok[1].stderr.includes('M3057')
          && eDeny(bad, eLegacyMsg('make', ['git'])),
          `ok=${ok[0].code}/${JSON.stringify(ok[0].stdout)} bad=${bad[0].code}/${JSON.stringify(first164(bad[0]).slice(-100))}`);
      }

      // v164.20 精确模板允许(空白切分/修剪/连续空白折叠/首 token 基名)
      {
        const allow = ['  /usr/bin/git\tstatus\n', 'make   all'];
        const f = eProg('p23b_tpl_ok.ming', allow, [
          eCall('/nonexistent-b164/git', ['status']),
          eCall('/nonexistent-b164/make', ['all']),
        ]);
        const res = bothEng(f);
        check('v164.20:P2-3b 精确 argv 模板允许——allow ["  /usr/bin/git\\tstatus\\n", "make   all"](首尾空白修剪/连续空白折叠/\\t\\n 计入 ASCII 空白)下 exec("/nonexistent-b164/git", ["status"]) 与 exec("/nonexistent-b164/make", ["all"]) 均过门(首 token 基名 git/make 对 argv0 基名),VM/tree exit 0 stdout 两行 "false" 无 M3057',
          res[0].code === 0 && res[1].code === 0 && res[0].stdout === 'false\nfalse\n' && res[1].stdout === res[0].stdout
          && !res[0].stderr.includes('M3057') && !res[1].stderr.includes('M3057'),
          `vm=${res[0].code}/${JSON.stringify(res[0].stdout)} tree=${res[1].code}/${JSON.stringify(res[1].stdout)}`);
      }

      // v164.21 模板拒绝:缺少/多出/不同参数 + 模板感知消息逐字锁定
      {
        const allow = ['git status'];
        const cases = [
          ['missing', []],
          ['extra', ['status', '--short']],
          ['different', ['log']],
        ];
        const bad = [];
        for (const [tag, args] of cases) {
          const f = eProg('p23b_tpl_deny_' + tag + '.ming', allow, [eCall('git', args)]);
          const res = bothEng(f);
          if (!eDeny(res, eTplMsg('git', args, allow))) bad.push(`${tag}:${res[0].code}/${JSON.stringify(first164(res[0]).slice(-120))}`);
        }
        check('v164.21:P2-3b 模板拒绝(缺少参数 []、多出参数 ["status","--short"]、不同参数 ["log"])——allow ["git status"] 下均 M3057 exit 101、stdout 空、VM/tree 首行一致且逐字等于模板感知消息(含完整参数 ["..."]、活跃授权集与模板提示),拒绝先于任何进程启动',
          bad.length === 0, `bad=${JSON.stringify(bad)}`);
      }

      // v164.22 argv0 前缀/子串拒绝(template + legacy)
      {
        const d1 = bothEng(eProg('p23b_pref1.ming', ['git status'], [eCall('git2', ['status'])]));
        const d2 = bothEng(eProg('p23b_pref2.ming', ['git status'], [eCall('igit', ['status'])]));
        const d3 = bothEng(eProg('p23b_pref3.ming', ['git status'], [eCall('git-extra', ['status'])]));
        const d4 = bothEng(eProg('p23b_pref4.ming', ['git'], [eCall('git2', [])]));
        const wants = [
          eTplMsg('git2', ['status'], ['git status']),
          eTplMsg('igit', ['status'], ['git status']),
          eTplMsg('git-extra', ['status'], ['git status']),
          eLegacyMsg('git2', ['git']),
        ];
        const res = [d1, d2, d3, d4];
        const bad = res.map((r, i) => (eDeny(r, wants[i]) ? null : `${i}:${r[0].code}/${JSON.stringify(first164(r[0]).slice(-100))}`)).filter(Boolean);
        check('v164.22:P2-3b argv0 前缀/子串拒绝——模板 allow ["git status"] 下 git2/igit/git-extra 均不匹配(git2 前缀;igit 子串;git-extra 后缀),legacy allow ["git"] 下 git2 亦拒(基名精确相等);四项均 M3057 exit 101、VM/tree 首行逐字一致(模板/legacy 各自消息)',
          bad.length === 0, `bad=${JSON.stringify(bad)}`);
      }

      // v164.23 模板 vs legacy 基名交互(OR 语义;含空白条目仅模板匹配)
      {
        const fMix1 = eProg('p23b_mix1.ming', ['git', 'git status'], [eCall('/nonexistent-b164/git', ['log', '-1'])]);
        const fMix2 = eProg('p23b_mix2.ming', ['git', 'git status'], [eCall('/nonexistent-b164/git', ['status'])]);
        const fMixDeny = bothEng(eProg('p23b_mix3.ming', ['git', 'git status'], [eCall('make', ['status'])]));
        const fLit1 = eProg('p23b_lit1.ming', ['make'], [eCall('/nonexistent-b164/make', ['status', 'all'])]);
        const fLitDeny = bothEng(eProg('p23b_lit2.ming', ['my tool'], [eCall('/x/my tool', [])]));
        const m1 = bothEng(fMix1), m2 = bothEng(fMix2), l1 = bothEng(fLit1);
        check('v164.23:P2-3b 模板/legacy 交互——allow ["git","git status"] 为条目 OR:git 任意参数(["log","-1"])与模板精确(["status"])均过门(exit 0 stdout "false");因列表含模板,越权 make ["status"] 走模板感知 M3057;legacy allow ["make"] 任意参数过门;含空白条目 ["my tool"] 仅按模板匹配,argv0 字面基名 "my tool" 不匹配(→模板感知 M3057,非 legacy 字面基名)',
          m1[0].code === 0 && m1[1].code === 0 && m1[0].stdout === 'false\n' && m1[1].stdout === 'false\n'
          && m2[0].code === 0 && m2[1].code === 0 && m2[0].stdout === 'false\n' && m2[1].stdout === 'false\n'
          && l1[0].code === 0 && l1[1].code === 0 && l1[0].stdout === 'false\n' && l1[1].stdout === 'false\n'
          && eDeny(fMixDeny, eTplMsg('make', ['status'], ['git', 'git status']))
          && eDeny(fLitDeny, eTplMsg('/x/my tool', [], ['my tool'])),
          `m1=${m1[0].code}/${JSON.stringify(m1[0].stdout)} m2=${m2[0].code} md=${fMixDeny[0].code}/${JSON.stringify(first164(fMixDeny[0]).slice(-100))} ld=${fLitDeny[0].code}/${JSON.stringify(first164(fLitDeny[0]).slice(-100))}`);
      }

      // v164.24 空串/纯空白条目 fail-closed(永不匹配)
      {
        const e1 = bothEng(eProg('p23b_empty1.ming', [''], [eCall('/', [])]));
        const e2 = bothEng(eProg('p23b_empty2.ming', [''], [eCall('git', [])]));
        const ws1 = bothEng(eProg('p23b_ws1.ming', ['   '], [eCall('   ', [])]));
        const ws2 = bothEng(eProg('p23b_ws2.ming', ['\t'], [eCall('git', ['status'])]));
        const fCoexist = eProg('p23b_ws_ok.ming', ['git status', '   '], [eCall('/nonexistent-b164/git', ['status'])]);
        const co = bothEng(fCoexist);
        check('v164.24:P2-3b 空串/纯空白条目 fail-closed——allow [""] 对 argv0 "/"(旧字面空基名边角)与 "git" 均 M3057 exit 101(legacy 消息);allow ["   "] 对 argv0 "   " 不匹配(→模板感知 M3057 参数 []),allow ["\\t"] 对 git status 亦拒;空/纯空白条目不破坏同列表合法模板 ["git status","   "] 允许(exit 0 stdout "false")',
          eDeny(e1, eLegacyMsg('/', [''])) && eDeny(e2, eLegacyMsg('git', ['']))
          && eDeny(ws1, eTplMsg('   ', [], ['   '])) && eDeny(ws2, eTplMsg('git', ['status'], ['\t']))
          && co[0].code === 0 && co[1].code === 0 && co[0].stdout === 'false\n' && co[1].stdout === 'false\n',
          `e1=${e1[0].code} ws1=${ws1[0].code}/${JSON.stringify(first164(ws1[0]).slice(-100))} co=${co[0].code}/${JSON.stringify(co[0].stdout)}`);
      }

      // v164.25 静态 M3055 包含矩阵(legacy 覆盖模板/反向拒/模板仅逐字相同/空白条目保守拒)
      {
        const mCheck = (name, callerAllow, calleeAllow) => {
          const f = w164('p23b_m_' + name + '.ming', [
            `fn probe() -> bool with exec(allow = [${allowLit(calleeAllow)}]) { return true; }`,
            `fn main() with exec(allow = [${allowLit(callerAllow)}]), io { print(str(probe())); }`,
          ]);
          const r = runMing(['check', f, '--json', '--no-cache'], { cwd: dir164 });
          let ds = null;
          try { ds = JSON.parse(r.stdout).diagnostics ?? []; } catch { /* 具名失败 */ }
          const ms = Array.isArray(ds) ? ds.filter((d) => d.code === 'M3055') : [];
          return { code: r.code, ds, ms };
        };
        const posCases = [
          ['legacy_covers_tpl', ['git'], ['git status']],
          ['tpl_exact', ['git status'], ['git status']],
          ['mixed', ['git', 'make all'], ['git status', 'make all']],
          ['token0_path', ['git'], ['/usr/bin/git status']],
          ['legacy_covers_multi_tpl', ['git'], ['git status', 'git log']],
        ];
        const negCases = [
          ['tpl_not_legacy', ['git status'], ['git'], '效果 exec 参数包含失败:被调方 "probe" 需要 exec(allow = ["git"]),调用方 "main" 仅授予 exec(allow = ["git status"])——以下命令不可证明覆盖: "git"'],
          ['tpl_diff', ['git status'], ['git log'], '以下命令不可证明覆盖: "git log"'],
          ['tpl_partial', ['git status'], ['git status', 'git log'], '以下命令不可证明覆盖: "git log"'],
          ['legacy_wrong_cmd', ['git'], ['make status'], '以下命令不可证明覆盖: "make status"'],
          ['p_not_basename', ['/usr/bin/git'], ['git status'], '以下命令不可证明覆盖: "git status"'],
          ['ws_only_not_covered', ['git'], ['   '], '以下命令不可证明覆盖: "   "'],
          ['tpl_no_normalize', ['git status'], ['git  status'], '以下命令不可证明覆盖: "git  status"'],
        ];
        const bad = [];
        for (const [tag, p, ql] of posCases) {
          const r = mCheck(tag, p, ql);
          if (!(r.code === 0 && Array.isArray(r.ds) && r.ds.length === 0)) bad.push(`pos:${tag}:${r.code}/${JSON.stringify((r.ds ?? []).map((d) => d.code))}`);
        }
        for (const [tag, p, ql, frag] of negCases) {
          const r = mCheck(tag, p, ql);
          if (!(r.code === 1 && r.ms.length === 1 && r.ms[0].message.includes(frag) && String(r.ms[0].hint || '').includes('精确 argv 模板'))) {
            bad.push(`neg:${tag}:${r.code}/${JSON.stringify((r.ms[0]?.message ?? '').slice(0, 140))}`);
          }
        }
        check('v164.25:P2-3b 静态 M3055 包含矩阵——正向 5 例 exit 0 零诊断(legacy ["git"] 覆盖模板 ["git status"]/首 token 路径模板/多模板;相同模板;混合);反向 7 例各恰 1 条 M3055 且消息列未覆盖命令(hint 含模板规则):模板 ["git status"] 不覆盖 legacy ["git"]、异模板 ["git log"]、部分未覆盖 ["git log"]、异命令 ["make status"]、非基名调用方 ["/usr/bin/git"] 不覆盖 ["git status"]、纯空白被调方 ["   "] 保守拒、模板不做空白归一 ["git  status"]',
          bad.length === 0, `bad=${JSON.stringify(bad)}`);
      }

      // v164.26 spawn worker 穿透(模板拒绝经 join Err 回传,外层存活)
      {
        const f = w164('p23b_spawn_tpl.ming', [
          'fn wdenied() -> i64 with io, exec(allow = ["git status"]) {',
          '    let _ = std.proc.exec("git", ["log"]);',
          '    return 9;',
          '}',
          'fn main() with io, sync {',
          '    let h = std.sync.spawn(wdenied);',
          '    match std.sync.join(h) { Ok(_) => print("j:ok"), Err(e) => print("j:err:" + e) }',
          '}',
        ]);
        const res = bothEng(f);
        const want = 'j:err:exec 命令未授权: 函数 wdenied 请求 "git" 参数 ["log"],活跃授权集 [exec(allow = ["git status"])]' + E_TPL_TAIL;
        check('v164.26:P2-3b spawn worker 穿透——子任务 fn wdenied with exec(allow = ["git status"]) 内 exec("git", ["log"]) 经同一 callStd 强制点 → 模板感知 M3057 消息经 join Err 回传(含参数 ["log"] 与模板提示),外层 exit 0;VM/tree stdout 逐字一致',
          res[0].code === 0 && res[1].code === 0 && res[0].stdout === res[1].stdout
          && res[0].stdout.trimEnd().endsWith(want) && res[0].stdout.startsWith('j:err:'),
          `vm=${res[0].code}/${JSON.stringify(res[0].stdout.slice(0, 130))} tree=${res[1].code}`);
      }

      // v164.27 AOT wire 保留模板条目且 gate 生效
      {
        const proj = path.join(dir164, 'proj_p23b');
        fs.mkdirSync(proj, { recursive: true });
        fs.writeFileSync(path.join(proj, 'ming.toml'), '[project]\nname = "proj_p23b"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
        fs.writeFileSync(path.join(proj, 'main.ming'), [
          'use std.proc;',
          'fn main() with io, exec(allow = ["git status"]) {',
          '    let r = std.proc.exec("/nonexistent-b164/git", ["status"]);',
          '    print(str(r.is_err()));',
          '}',
        ].join('\n') + '\n', 'utf8');
        const b = runMing(['build'], { cwd: proj });
        const dist = spawnSync(process.execPath, [path.join(proj, 'dist', 'ming-app.mjs')], { cwd: proj, encoding: 'utf8', timeout: 60000 });
        let ep = null;
        try { ep = JSON.parse(fs.readFileSync(path.join(proj, 'dist', 'app.bytecode.json'), 'utf8')).functions.find((x) => x.name === 'main').sig.effectParams; } catch { /* 具名失败 */ }
        check('v164.27:P2-3b AOT 产物——模板 exec(allow = ["git status"]) build exit 0,产物 main.sig.effectParams 原样保留 {exec:["git status"]};dist 运行精确模板允许(exit 0 stdout "false\\n")',
          b.code === 0 && dist.status === 0 && dist.stdout === 'false\n'
          && JSON.stringify(ep) === JSON.stringify({ exec: ['git status'] }),
          `build=${b.code} dist=${dist.status}/${JSON.stringify(dist.stdout)} ep=${JSON.stringify(ep)} berr=${JSON.stringify((b.stderr || '').slice(0, 120))}`);
      }
    }
  } finally {
    try { fs.rmSync(dir164, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
  }
}
