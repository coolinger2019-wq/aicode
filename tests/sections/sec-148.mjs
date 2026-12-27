secBegin('148');
{
  // C1 后续(plan §27.1):ming check 增量结果缓存 —— src/checkcache.js 模块单测 + CLI
  // miss/hit/失效/旗标隔离/禁用/损坏回退/写失败/bypass/输出逐字等价/50k 耗时报告。
  // 无端口/无监听 → PAR_GROUPS 组3。全部夹具在独立临时目录(不读写仓库缓存)。
  const cc148 = await import('../src/checkcache.js');
  const crypto148 = await import('node:crypto');
  const D148 = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-sec148-'));
  const E148 = (extra = {}) => ({ MING_CHECK_CACHE: '1', MING_CHECK_CACHE_LOG: '1', ...extra });
  const stripLog148 = (s) => s.split('\n').filter((l) => !/^\[check-cache\] (hit|miss)$/.test(l)).join('\n');
  const logLines148 = (s) => (s.match(/^\[check-cache\] (?:hit|miss)$/gm) || []);
  const jsonFiles148 = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')) : []);
  const mkDir148 = (rel) => { const p = path.join(D148, rel); fs.mkdirSync(p, { recursive: true }); return p; };
  const write148 = (p, src) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, src, 'utf8'); return p; };
  const mkProj148 = (name, libSrc, mainSrc) => {
    const p = mkDir148(name);
    if (libSrc !== null) write148(path.join(p, 'lib.ming'), libSrc);
    write148(path.join(p, 'main.ming'), mainSrc);
    const cw = fs.realpathSync(p);
    return { p: cw, cache: path.join(cw, '.ming-cache', 'check') };
  };
  const LIB148 = 'pub fn add(a: i64, b: i64) -> i64 { return a + b; }\n';
  const MAIN148 = 'use lib;\nfn main() with io { print(str(lib.add(1, 2))); }\n';

  // ---- 模块单测:computeKey / loadCache / saveCache / verifyRecord / pruneCache ----
  const KEY_FLAGS148 = { json: false, denyWarnings: false, warnUnprovenIndex: false, stderrTty: false };
  const baseArgs148 = { version: '1.26.0', cwd: path.join(D148, 'k'), inputs: ['main.ming', 'lib.ming'], flags: KEY_FLAGS148 };
  const k0 = cc148.computeKey(baseArgs148);
  check('v148.1:checkcache 模块协议:CHECK_CACHE_SCHEMA=1 / cacheDir=<cwd>/.ming-cache/check / computeKey 为 64 位十六进制 sha256 / 导出函数齐全',
    cc148.CHECK_CACHE_SCHEMA === 1 && cc148.cacheDir(path.join(D148, 'k')) === path.join(D148, 'k', '.ming-cache', 'check')
      && typeof k0 === 'string' && /^[0-9a-f]{64}$/.test(k0)
      && ['cacheDir', 'computeKey', 'loadCache', 'saveCache', 'verifyRecord', 'pruneCache', 'hashFile'].every((n) => typeof cc148[n] === 'function'),
    JSON.stringify({ k0, dir: cc148.cacheDir(path.join(D148, 'k')) }));

  const kSame = cc148.computeKey({ ...baseArgs148, flags: { stderrTty: false, warnUnprovenIndex: false, denyWarnings: false, json: false } });
  const kInputOrder = cc148.computeKey({ ...baseArgs148, inputs: ['lib.ming', 'main.ming'] });
  const kInputSet = cc148.computeKey({ ...baseArgs148, inputs: ['main.ming'] });
  const kFlagJson = cc148.computeKey({ ...baseArgs148, flags: { ...KEY_FLAGS148, json: true } });
  const kFlagDeny = cc148.computeKey({ ...baseArgs148, flags: { ...KEY_FLAGS148, denyWarnings: true } });
  const kFlagWarn = cc148.computeKey({ ...baseArgs148, flags: { ...KEY_FLAGS148, warnUnprovenIndex: true } });
  const kFlagExtra = cc148.computeKey({ ...baseArgs148, flags: { ...KEY_FLAGS148, extra: 1 } });
  const kCwd = cc148.computeKey({ ...baseArgs148, cwd: path.join(D148, 'k2') });
  const kVersion = cc148.computeKey({ ...baseArgs148, version: '1.26.1' });
  const kDistinct = new Set([k0, kInputOrder, kInputSet, kFlagJson, kFlagDeny, kFlagWarn, kFlagExtra, kCwd, kVersion]).size;
  check('v148.2:computeKey 确定性 + 对输入(顺序/集合)、三个允许旗标、额外旗标、cwd、version 均敏感;对象键序不影响结果',
    k0 === kSame && kDistinct === 9,
    JSON.stringify({ same: k0 === kSame, distinct: kDistinct }));

  const cacheT148 = path.join(D148, 'unit-cache');
  const keyT148 = cc148.computeKey({ version: '1.26.0', cwd: D148, inputs: ['a.ming'], flags: { json: true } });
  const aT148 = write148(path.join(D148, 'unit-a.ming'), 'fn a() {}\n');
  const recT148 = {
    schema: cc148.CHECK_CACHE_SCHEMA, key: keyT148,
    deps: [{ path: path.resolve(aT148), sha256: cc148.hashFile(aT148) }],
    result: { exitCode: 1, stdout: '{"ok":false}\n', stderr: '诊断行\n' },
  };
  const savedT148 = cc148.saveCache(cacheT148, keyT148, recT148);
  const filesT148 = fs.existsSync(cacheT148) ? fs.readdirSync(cacheT148) : [];
  const loadedT148 = cc148.loadCache(cacheT148, keyT148);
  check('v148.3:saveCache/loadCache 往返逐字段一致;落盘文件为 <key>.json;无 .tmp 残留;不存在的键返回 null',
    savedT148 === true && filesT148.length === 1 && filesT148[0] === keyT148 + '.json'
      && JSON.stringify(loadedT148) === JSON.stringify(recT148)
      && cc148.loadCache(cacheT148, 'b'.repeat(64)) === null && !filesT148.some((f) => f.endsWith('.tmp')),
    JSON.stringify({ savedT148, filesT148, loaded: !!loadedT148 }));

  const cacheBad148 = path.join(D148, 'unit-bad');
  fs.mkdirSync(cacheBad148, { recursive: true });
  const badKey148 = 'c'.repeat(64);
  const badCases148 = [
    ['garbage', '{{{ not json'],
    ['array', '[]'],
    ['wrongKey', JSON.stringify({ ...recT148, key: 'd'.repeat(64) })],
    ['wrongSchema', JSON.stringify({ ...recT148, schema: 99 })],
    ['noResult', JSON.stringify({ schema: 1, key: badKey148, deps: recT148.deps })],
    ['emptyDeps', JSON.stringify({ ...recT148, key: badKey148, deps: [] })],
    ['badDep', JSON.stringify({ ...recT148, key: badKey148, deps: [{ path: aT148 }] })],
    ['badExit', JSON.stringify({ ...recT148, key: badKey148, result: { exitCode: '0', stdout: '', stderr: '' } })],
    ['badStdout', JSON.stringify({ ...recT148, key: badKey148, result: { exitCode: 0, stdout: 1, stderr: '' } })],
  ];
  let badAllNull148 = true;
  for (const [, text] of badCases148) {
    fs.writeFileSync(path.join(cacheBad148, badKey148 + '.json'), text, 'utf8');
    if (cc148.loadCache(cacheBad148, badKey148) !== null) badAllNull148 = false;
  }
  let badThrew148 = false;
  try { cc148.loadCache(cacheBad148, '../escape'); cc148.loadCache(path.join(D148, 'no-such-dir'), badKey148); } catch { badThrew148 = true; }
  check('v148.4:loadCache 坏 JSON/数组/错 key/错 schema/缺 result/空 deps/坏 dep/坏字段类型均返回 null 不抛;非法 key 路径安全',
    badAllNull148 && !badThrew148, JSON.stringify({ badCases: badCases148.length, badAllNull148, badThrew148 }));

  const vA148 = write148(path.join(D148, 'unit-verify/a.ming'), 'fn a() { return 1; }\n');
  const vB148 = write148(path.join(D148, 'unit-verify/b.ming'), 'fn b() { return 2; }\n');
  const shaA148 = crypto148.createHash('sha256').update(fs.readFileSync(vA148)).digest('hex');
  const recV148 = { schema: 1, key: 'e'.repeat(64), deps: [{ path: vA148, sha256: shaA148 }, { path: vB148, sha256: cc148.hashFile(vB148) }], result: { exitCode: 0, stdout: '', stderr: '' } };
  const okV148 = cc148.verifyRecord(recV148, cc148.hashFile);
  const hashEq148 = cc148.hashFile(vA148) === shaA148;
  fs.appendFileSync(vA148, '// changed\n', 'utf8');
  const modV148 = cc148.verifyRecord(recV148, cc148.hashFile);
  fs.rmSync(vB148, { force: true });
  const missV148 = cc148.verifyRecord(recV148, cc148.hashFile);
  const extraV148 = cc148.verifyRecord({ ...recV148, deps: [...recV148.deps, { path: path.join(D148, 'unit-verify/none.ming'), sha256: '0'.repeat(64) }] }, cc148.hashFile);
  const invalidV148 = cc148.verifyRecord(null, cc148.hashFile) === false && cc148.verifyRecord({ deps: [] }, cc148.hashFile) === false;
  check('v148.5:hashFile=文件字节 sha256;verifyRecord 全匹配 true;改内容/缺文件/多 dep 缺失/空 deps/非法记录 false',
    okV148 === true && hashEq148 && modV148 === false && missV148 === false && extraV148 === false && invalidV148,
    JSON.stringify({ okV148, hashEq148, modV148, missV148, extraV148, invalidV148 }));

  const pruneDir148 = mkDir148('unit-prune');
  const pruneNames148 = [];
  for (let i = 0; i < 5; i++) {
    const n = String(i + 1).repeat(64).slice(0, 64) + '.json';
    pruneNames148.push(n);
    const p = path.join(pruneDir148, n);
    fs.writeFileSync(p, '{}', 'utf8');
    fs.utimesSync(p, new Date(1700000000000 + i * 10000), new Date(1700000000000 + i * 10000));
  }
  fs.writeFileSync(path.join(pruneDir148, 'keep.txt'), 'x', 'utf8');
  const removed148 = cc148.pruneCache(pruneDir148, 3);
  const left148 = fs.readdirSync(pruneDir148).filter((f) => f.endsWith('.json')).sort();
  const keptNewest148 = JSON.stringify(left148) === JSON.stringify(pruneNames148.slice(2).sort());
  const pruneMissing148 = cc148.pruneCache(path.join(D148, 'no-such-prune-dir'), 1) === 0;
  check('v148.6:pruneCache(max=3) 按 mtime 保留最新 3 个 .json、删最旧 2 个,非 .json 不碰;缺目录返回 0 不抛',
    removed148 === 2 && keptNewest148 && fs.existsSync(path.join(pruneDir148, 'keep.txt')) && pruneMissing148,
    JSON.stringify({ removed148, left148, keptNewest148, pruneMissing148 }));

  const blockFile148 = write148(path.join(D148, 'unit-block-file'), 'not a dir');
  const saveBlocked148 = cc148.saveCache(blockFile148, keyT148, recT148);
  const renameDir148 = mkDir148('unit-rename-block');
  fs.mkdirSync(path.join(renameDir148, keyT148 + '.json'), { recursive: true });
  const saveRenameFail148 = cc148.saveCache(renameDir148, keyT148, recT148);
  const leftoverTmp148 = fs.readdirSync(renameDir148).filter((f) => f.endsWith('.tmp'));
  const badKeySave148 = cc148.saveCache(renameDir148, '../evil', recT148);
  const cyc148 = { schema: 1 }; cyc148.self = cyc148;
  const cycSave148 = cc148.saveCache(renameDir148, keyT148, cyc148);
  const leftoverTmp148b = fs.readdirSync(renameDir148).filter((f) => f.endsWith('.tmp'));
  check('v148.7:saveCache 写失败/rename 失败/非法 key/不可序列化记录 → 返回 false,不抛;失败后清理临时文件无 .tmp 残留',
    saveBlocked148 === false && saveRenameFail148 === false && leftoverTmp148.length === 0 && badKeySave148 === false
      && cycSave148 === false && leftoverTmp148b.length === 0,
    JSON.stringify({ saveBlocked148, saveRenameFail148, leftoverTmp148, badKeySave148, cycSave148, leftoverTmp148b }));

  // ---- CLI:首次 miss → 第二次 hit → 输出逐字一致 ----
  const P1 = mkProj148('p1', LIB148, MAIN148);
  const r1a148 = runMing(['check', 'main.ming', '--json'], { cwd: P1.p, env: E148() });
  let j1a148 = null; try { j1a148 = JSON.parse(r1a148.stdout); } catch { /* 断言报错 */ }
  const p1Files148 = jsonFiles148(P1.cache);
  check('v148.8:CLI 首次 check --json(cwd=临时项目,LOG=1)→ miss;exit 0、stdout 纯 JSON ok:true、stderr 恰一行 [check-cache] miss、生成 1 个缓存文件',
    r1a148.code === 0 && !!j1a148 && j1a148.ok === true && r1a148.stderr === '[check-cache] miss\n' && p1Files148.length === 1,
    JSON.stringify({ code: r1a148.code, err: r1a148.stderr.slice(0, 120), files: p1Files148.length, out: r1a148.stdout.slice(0, 120) }));

  const p1RecPath148 = path.join(P1.cache, p1Files148[0] ?? 'missing.json');
  let p1Rec148 = null; try { p1Rec148 = JSON.parse(fs.readFileSync(p1RecPath148, 'utf8')); } catch { /* 断言报错 */ }
  const p1DepPaths148 = p1Rec148 ? p1Rec148.deps.map((d) => d.path).sort() : [];
  const p1DepWant148 = [path.resolve(P1.p, 'main.ming'), path.resolve(P1.p, 'lib.ming')].sort();
  check('v148.9:缓存记录 {schema,key,deps,result}:schema=1/key=文件名/deps=入口+被 use 的模块(绝对路径,sha256=当前文件哈希)/result 为 JSON 输出且未混入日志',
    !!p1Rec148 && p1Rec148.schema === 1 && p1Rec148.key === (p1Files148[0] ?? '').replace(/\.json$/, '')
      && JSON.stringify(p1DepPaths148) === JSON.stringify(p1DepWant148)
      && p1Rec148.deps.every((d) => d.sha256 === cc148.hashFile(d.path))
      && p1Rec148.result.exitCode === 0 && p1Rec148.result.stdout === r1a148.stdout && p1Rec148.result.stderr === '',
    JSON.stringify({ rec: p1Rec148 && { schema: p1Rec148.schema, key: p1Rec148.key, deps: p1DepPaths148, stderr: p1Rec148.result?.stderr } }));

  const r1b148 = runMing(['check', 'main.ming', '--json'], { cwd: P1.p, env: E148() });
  check('v148.10:同命令第二次 → hit;stdout 与首次逐字相同、退出码相同、stderr 恰一行 hit、缓存文件数不变(不重写新键)',
    r1b148.code === 0 && r1b148.stderr === '[check-cache] hit\n' && r1b148.stdout === r1a148.stdout && jsonFiles148(P1.cache).length === 1,
    JSON.stringify({ code: r1b148.code, err: r1b148.stderr.slice(0, 120), same: r1b148.stdout === r1a148.stdout }));

  fs.appendFileSync(path.join(P1.p, 'lib.ming'), 'pub fn broken() -> i64 { return true; }\n', 'utf8');
  const r1c148 = runMing(['check', 'main.ming', '--json'], { cwd: P1.p, env: E148() });
  let j1c148 = null; try { j1c148 = JSON.parse(r1c148.stdout); } catch { /* 断言报错 */ }
  check('v148.11:编辑被 use 的 lib.ming(新增 M3002 诊断)→ miss;输出变化且含新诊断、exit 1;同键记录覆盖为 error 结果',
    r1c148.code === 1 && r1c148.stderr === '[check-cache] miss\n' && r1c148.stdout !== r1a148.stdout
      && !!j1c148 && j1c148.ok === false && j1c148.diagnostics.some((d) => d.code === 'M3002')
      && jsonFiles148(P1.cache).length === 1 && JSON.parse(fs.readFileSync(p1RecPath148, 'utf8')).result.exitCode === 1,
    JSON.stringify({ code: r1c148.code, err: r1c148.stderr.slice(0, 120), codes: j1c148 && j1c148.diagnostics && j1c148.diagnostics.map((d) => d.code) }));
  const r1d148 = runMing(['check', 'main.ming', '--json'], { cwd: P1.p, env: E148() });
  check('v148.12:含 error 诊断(exit 1)的结果同样可命中:回放 exit 1 与逐字相同 stdout',
    r1d148.code === 1 && r1d148.stderr === '[check-cache] hit\n' && r1d148.stdout === r1c148.stdout,
    JSON.stringify({ code: r1d148.code, err: r1d148.stderr.slice(0, 80) }));

  // ---- CLI:编辑入口文件 → miss ----
  const P2 = mkProj148('p2', LIB148, MAIN148);
  const r2a148 = runMing(['check', 'main.ming', '--json'], { cwd: P2.p, env: E148() });
  const r2b148 = runMing(['check', 'main.ming', '--json'], { cwd: P2.p, env: E148() });
  write148(path.join(P2.p, 'main.ming'), 'use lib;\nfn main() with io {\n    let unused: i64 = 1;\n    print(str(lib.add(1, 2)));\n}\n');
  const r2c148 = runMing(['check', 'main.ming', '--json'], { cwd: P2.p, env: E148() });
  let j2c148 = null; try { j2c148 = JSON.parse(r2c148.stdout); } catch { /* 断言报错 */ }
  check('v148.13:基线 miss→hit 后编辑入口 main.ming → miss;新输出含 W3101、stdout 与旧输出不同、exit 0',
    r2a148.code === 0 && r2a148.stderr === '[check-cache] miss\n' && r2b148.code === 0 && r2b148.stderr === '[check-cache] hit\n'
      && r2c148.code === 0 && r2c148.stderr === '[check-cache] miss\n' && r2c148.stdout !== r2a148.stdout
      && !!j2c148 && j2c148.ok === true && j2c148.diagnostics.some((d) => d.code === 'W3101'),
    JSON.stringify({ a: r2a148.stderr.trim(), b: r2b148.stderr.trim(), c: r2c148.stderr.trim(), codes: j2c148 && j2c148.diagnostics && j2c148.diagnostics.map((d) => d.code) }));

  // ---- CLI:--deny-warnings 与默认不串用;--json 变体 ----
  const WARN148 = 'fn main() with io {\n    let unused: i64 = 1;\n    print("hi");\n}\n';
  const P3 = mkDir148('p3');
  write148(path.join(P3, 'warn.ming'), WARN148);
  const C3 = path.join(P3, '.ming-cache', 'check');
  const cw3 = fs.realpathSync(P3);
  const d1 = runMing(['check', 'warn.ming'], { cwd: cw3, env: E148() });
  const d2 = runMing(['check', 'warn.ming'], { cwd: cw3, env: E148() });
  check('v148.14:同一警告文件默认旗标 miss→hit:stderr 除日志行外逐字相同(含 W3101 诊断),exit 0',
    d1.code === 0 && d2.code === 0 && logLines148(d1.stderr).join() === '[check-cache] miss' && logLines148(d2.stderr).join() === '[check-cache] hit'
      && d1.stderr.includes('W3101') && stripLog148(d1.stderr) === stripLog148(d2.stderr) && d1.stdout === d2.stdout,
    JSON.stringify({ c1: d1.code, c2: d2.code, logs: [logLines148(d1.stderr), logLines148(d2.stderr)], eq: stripLog148(d1.stderr) === stripLog148(d2.stderr) }));
  const d3 = runMing(['check', 'warn.ming', '--deny-warnings'], { cwd: cw3, env: E148() });
  const d4 = runMing(['check', 'warn.ming', '--deny-warnings'], { cwd: cw3, env: E148() });
  check('v148.15:--deny-warnings 与默认不串用(各自 key):带旗标首次 miss、exit 1 且含警告失败提示;第二次 hit、输出同首次(去日志)',
    d3.code === 1 && d4.code === 1 && logLines148(d3.stderr).join() === '[check-cache] miss' && logLines148(d4.stderr).join() === '[check-cache] hit'
      && d3.stderr.includes('--deny-warnings: 1 条警告导致失败(exit 1)') && stripLog148(d3.stderr) === stripLog148(d4.stderr)
      && jsonFiles148(C3).length === 2,
    JSON.stringify({ c3: d3.code, c4: d4.code, logs: [logLines148(d3.stderr), logLines148(d4.stderr)], files: jsonFiles148(C3).length }));
  const d5 = runMing(['check', 'warn.ming', '--deny-warnings', '--json'], { cwd: cw3, env: E148() });
  const d6 = runMing(['check', 'warn.ming', '--deny-warnings', '--json'], { cwd: cw3, env: E148() });
  let jd5 = null; try { jd5 = JSON.parse(d5.stdout); } catch { /* 断言报错 */ }
  const d7 = runMing(['check', 'warn.ming', '--json'], { cwd: cw3, env: E148() });
  const d8 = runMing(['check', 'warn.ming', '--json'], { cwd: cw3, env: E148() });
  let jd7 = null; try { jd7 = JSON.parse(d7.stdout); } catch { /* 断言报错 */ }
  check('v148.16:--deny-warnings --json 与默认 --json 各自 miss→hit、互不串用:前者 ok:false/deny_warnings/warnings=1,后者 ok:true 且无 deny 字段;hit stdout 逐字同 miss',
    d5.code === 1 && d6.code === 1 && d6.stdout === d5.stdout && !!jd5 && jd5.ok === false && jd5.deny_warnings === true && jd5.warnings === 1
      && logLines148(d5.stderr).join() === '[check-cache] miss' && logLines148(d6.stderr).join() === '[check-cache] hit'
      && d7.code === 0 && d8.code === 0 && d8.stdout === d7.stdout && !!jd7 && jd7.ok === true && !('deny_warnings' in jd7) && !('warnings' in jd7)
      && logLines148(d7.stderr).join() === '[check-cache] miss' && logLines148(d8.stderr).join() === '[check-cache] hit'
      && d5.stdout !== d7.stdout && jsonFiles148(C3).length === 4,
    JSON.stringify({ deny: jd5 && { ok: jd5.ok, deny: jd5.deny_warnings, warnings: jd5.warnings }, def: jd7 && { ok: jd7.ok }, files: jsonFiles148(C3).length }));

  // ---- CLI:默认零日志(LOG 未设/0/非 1)与记录不夹带日志 ----
  const P3H = mkDir148('p3h');
  write148(path.join(P3H, 'warn.ming'), WARN148);
  const cw3h = fs.realpathSync(P3H);
  const h1 = runMing(['check', 'warn.ming'], { cwd: cw3h, env: { MING_CHECK_CACHE: '1', MING_CHECK_CACHE_LOG: '0' } });
  const h2 = runMing(['check', 'warn.ming'], { cwd: cw3h, env: { MING_CHECK_CACHE: '1', MING_CHECK_CACHE_LOG: '0' } });
  const h3 = runMing(['check', 'warn.ming'], { cwd: cw3h, env: { MING_CHECK_CACHE: '1', MING_CHECK_CACHE_LOG: 'true' } });
  const hRecFiles = jsonFiles148(path.join(cw3h, '.ming-cache', 'check'));
  let hRec = null; try { hRec = JSON.parse(fs.readFileSync(path.join(cw3h, '.ming-cache', 'check', hRecFiles[0]), 'utf8')); } catch { /* 断言报错 */ }
  check('v148.17:默认零日志(LOG 未设/0/非 1):miss 与 hit 的 stdout/stderr 逐字相同且含诊断;记录内不夹带 [check-cache] 行',
    h1.code === 0 && h2.code === 0 && h3.code === 0 && h1.stderr === h2.stderr && h2.stderr === h3.stderr
      && h1.stderr.includes('W3101') && !h1.stderr.includes('[check-cache]') && h1.stdout === h2.stdout
      && !!hRec && !hRec.result.stderr.includes('[check-cache]') && hRec.result.stderr === h1.stderr && hRecFiles.length === 1,
    JSON.stringify({ codes: [h1.code, h2.code, h3.code], eq12: h1.stderr === h2.stderr, eq23: h2.stderr === h3.stderr, hasLog: h1.stderr.includes('[check-cache]') }));

  // ---- CLI:--warn-unproven-index 变体 ----
  const IDX148 = [
    'fn loose(buf: Vec[i64], n: i64) -> i64 requires n >= 0 && n <= buf.len() {',
    '    return buf[n];',
    '}',
    'fn main() with io { print(str(loose([1, 2], 0))); }',
    '',
  ].join('\n');
  const P4 = mkDir148('p4');
  write148(path.join(P4, 'idx.ming'), IDX148);
  const cw4 = fs.realpathSync(P4);
  const C4 = path.join(cw4, '.ming-cache', 'check');
  const w0 = runMing(['check', 'idx.ming'], { cwd: cw4, env: E148() });
  const w1 = runMing(['check', 'idx.ming', '--warn-unproven-index'], { cwd: cw4, env: E148() });
  const w2 = runMing(['check', 'idx.ming', '--warn-unproven-index'], { cwd: cw4, env: E148() });
  const w3 = runMing(['check', 'idx.ming'], { cwd: cw4, env: E148() });
  check('v148.18:--warn-unproven-index 与默认不串用:默认 miss→hit(无 W3105);旗标首次 miss 且含 W3105、再 hit 输出(去日志)与首次相同;缓存 2 个键',
    w0.code === 0 && w3.code === 0 && logLines148(w0.stderr).join() === '[check-cache] miss' && logLines148(w3.stderr).join() === '[check-cache] hit'
      && !w0.stderr.includes('W3105') && !w3.stderr.includes('W3105')
      && w1.code === 0 && logLines148(w1.stderr).join() === '[check-cache] miss' && w1.stderr.includes('W3105')
      && w2.code === 0 && logLines148(w2.stderr).join() === '[check-cache] hit' && stripLog148(w1.stderr) === stripLog148(w2.stderr)
      && jsonFiles148(C4).length === 2,
    JSON.stringify({ c: [w0.code, w1.code, w2.code, w3.code], logs: [w0.stderr.trim(), w1.stderr.trim(), w2.stderr.trim(), w3.stderr.trim()], files: jsonFiles148(C4).length }));

  // ---- CLI:--no-cache / MING_CHECK_CACHE=0 ----
  const P5 = mkProj148('p5', LIB148, MAIN148);
  const r5a148 = runMing(['check', 'main.ming', '--json'], { cwd: P5.p, env: E148() });
  const r5b148 = runMing(['check', 'main.ming', '--json'], { cwd: P5.p, env: E148() });
  const p5FilesBefore = jsonFiles148(P5.cache);
  const p5RecBefore = p5FilesBefore.length ? fs.readFileSync(path.join(P5.cache, p5FilesBefore[0]), 'utf8') : '';
  const r5nc148 = runMing(['check', 'main.ming', '--json', '--no-cache'], { cwd: P5.p, env: E148() });
  const p5RecAfter = p5FilesBefore.length > 0 && JSON.stringify(jsonFiles148(P5.cache)) === JSON.stringify(p5FilesBefore)
    && fs.readFileSync(path.join(P5.cache, p5FilesBefore[0]), 'utf8') === p5RecBefore;
  check('v148.19:--no-cache 禁止读写缓存:即使已有记录也不 hit/miss 日志、不触碰记录文件;输出/退出码与命中一致',
    r5a148.code === 0 && r5b148.code === 0 && r5a148.stderr === '[check-cache] miss\n' && r5b148.stderr === '[check-cache] hit\n'
      && r5nc148.code === 0 && r5nc148.stdout === r5a148.stdout && !r5nc148.stderr.includes('[check-cache]') && p5RecAfter
      && jsonFiles148(P5.cache).length === 1,
    JSON.stringify({ code: r5nc148.code, err: r5nc148.stderr.slice(0, 120), same: r5nc148.stdout === r5a148.stdout, untouched: p5RecAfter }));

  const r5env0 = runMing(['check', 'main.ming', '--json'], { cwd: P5.p, env: E148({ MING_CHECK_CACHE: '0' }) });
  const p5AfterEnv0 = p5FilesBefore.length > 0 && JSON.stringify(jsonFiles148(P5.cache)) === JSON.stringify(p5FilesBefore)
    && fs.readFileSync(path.join(P5.cache, p5FilesBefore[0]), 'utf8') === p5RecBefore;
  check('v148.20:MING_CHECK_CACHE=0 等价禁用:无 [check-cache] 日志、不读写已有缓存、输出/退出码不变',
    r5env0.code === 0 && r5env0.stdout === r5a148.stdout && !r5env0.stderr.includes('[check-cache]') && p5AfterEnv0,
    JSON.stringify({ code: r5env0.code, err: r5env0.stderr.slice(0, 120), same: r5env0.stdout === r5a148.stdout, untouched: p5AfterEnv0 }));

  const P5F = mkProj148('p5fresh', LIB148, MAIN148);
  const r5ncf = runMing(['check', 'main.ming', '--json', '--no-cache'], { cwd: P5F.p, env: E148() });
  const r5env0f = runMing(['check', 'main.ming', '--json'], { cwd: P5F.p, env: E148({ MING_CHECK_CACHE: '0' }) });
  check('v148.21:全新目录 + --no-cache / MING_CHECK_CACHE=0:不创建 .ming-cache/check、无日志,输出与已缓存命中输出逐字相同',
    r5ncf.code === 0 && r5env0f.code === 0 && !fs.existsSync(P5F.cache) && !r5ncf.stderr.includes('[check-cache]') && !r5env0f.stderr.includes('[check-cache]')
      && r5ncf.stdout === r5a148.stdout && r5env0f.stdout === r5a148.stdout,
    JSON.stringify({ codes: [r5ncf.code, r5env0f.code], exists: fs.existsSync(P5F.cache), same: [r5ncf.stdout === r5a148.stdout, r5env0f.stdout === r5a148.stdout] }));

  // ---- CLI:缓存损坏 → 静默回退 miss ----
  const P6 = mkProj148('p6', LIB148, MAIN148);
  const r6a = runMing(['check', 'main.ming', '--json'], { cwd: P6.p, env: E148() });
  const p6File = path.join(P6.cache, jsonFiles148(P6.cache)[0] ?? 'missing.json');
  fs.writeFileSync(p6File, '{"schema":1, broken', 'utf8');
  const r6b = runMing(['check', 'main.ming', '--json'], { cwd: P6.p, env: E148() });
  let p6Rec = null; try { p6Rec = JSON.parse(fs.readFileSync(p6File, 'utf8')); } catch { /* 断言报错 */ }
  check('v148.22:缓存文件被写坏(坏 JSON)→ 不崩、静默按 miss 重检并输出正确结果(与首次逐字相同),结果重写回有效记录',
    r6a.code === 0 && r6b.code === 0 && r6b.stderr === '[check-cache] miss\n' && r6b.stdout === r6a.stdout
      && !!p6Rec && p6Rec.schema === 1 && p6Rec.result.stdout === r6a.stdout,
    JSON.stringify({ b: r6b.stderr.trim(), same: r6b.stdout === r6a.stdout, rewritten: !!p6Rec }));
  if (p6Rec) fs.writeFileSync(p6File, JSON.stringify({ ...p6Rec, schema: 99 }), 'utf8');
  const r6c = runMing(['check', 'main.ming', '--json'], { cwd: P6.p, env: E148() });
  const r6d = runMing(['check', 'main.ming', '--json'], { cwd: P6.p, env: E148() });
  check('v148.23:合法 JSON 但 schema 不符 → 按 miss 回退重检并覆盖写回;随后恢复可 hit,输出一致',
    r6c.code === 0 && r6c.stderr === '[check-cache] miss\n' && r6c.stdout === r6a.stdout
      && r6d.code === 0 && r6d.stderr === '[check-cache] hit\n' && r6d.stdout === r6a.stdout,
    JSON.stringify({ c: r6c.stderr.trim(), d: r6d.stderr.trim(), same: r6c.stdout === r6a.stdout }));

  // ---- CLI:缺失模块(M3022)结果不缓存,补建后不误命中 ----
  const P7 = mkDir148('p7');
  write148(path.join(P7, 'main.ming'), 'use nope;\nfn main() with io { print(str(nope.z())); }\n');
  const cw7 = fs.realpathSync(P7);
  const C7 = path.join(cw7, '.ming-cache', 'check');
  const r7a = runMing(['check', 'main.ming', '--json'], { cwd: cw7, env: E148() });
  const r7b = runMing(['check', 'main.ming', '--json'], { cwd: cw7, env: E148() });
  let j7a = null; try { j7a = JSON.parse(r7a.stdout); } catch { /* 断言报错 */ }
  check('v148.24:缺失模块(M3022)结果不写缓存:连续两次均 miss、exit 1、diagnostics 含 M3022;目录下无 .json 记录',
    r7a.code === 1 && r7b.code === 1 && r7a.stderr === '[check-cache] miss\n' && r7b.stderr === '[check-cache] miss\n'
      && r7a.stdout === r7b.stdout && !!j7a && j7a.ok === false && j7a.diagnostics.some((d) => d.code === 'M3022') && jsonFiles148(C7).length === 0,
    JSON.stringify({ codes: [r7a.code, r7b.code], logs: [r7a.stderr.trim(), r7b.stderr.trim()], codesDiag: j7a && j7a.diagnostics && j7a.diagnostics.map((d) => d.code) }));
  write148(path.join(cw7, 'nope.ming'), 'pub fn z() -> i64 { return 7; }\n');
  const r7c = runMing(['check', 'main.ming', '--json'], { cwd: cw7, env: E148() });
  let j7c = null; try { j7c = JSON.parse(r7c.stdout); } catch { /* 断言报错 */ }
  const r7d = runMing(['check', 'main.ming', '--json'], { cwd: cw7, env: E148() });
  check('v148.25:补建被 use 的模块文件后前一次 miss 不会误命中:新检查 miss 并成功 ok:true(exit 0);再检 hit 且输出相同',
    r7c.code === 0 && r7c.stderr === '[check-cache] miss\n' && r7c.stdout !== r7a.stdout && !!j7c && j7c.ok === true
      && r7d.code === 0 && r7d.stderr === '[check-cache] hit\n' && r7d.stdout === r7c.stdout && jsonFiles148(C7).length === 1,
    JSON.stringify({ c: r7c.stderr.trim(), d: r7d.stderr.trim(), ok: j7c && j7c.ok }));

  // ---- CLI:保守范围 bypass(proof/stub/strict-wasm/目录/项目/--mem-report/其它旗标) ----
  const P8 = mkProj148('p8', LIB148, MAIN148);
  const stubs8 = mkDir148('p8/stubs');
  const r8pr = runMing(['check', 'main.ming', '--proof-report'], { cwd: P8.p, env: E148() });
  const r8pf = runMing(['check', 'main.ming', '--proof-format', 'smt-lib'], { cwd: P8.p, env: E148() });
  const r8pm = runMing(['check', 'main.ming', '--proof-format', 'smt-lib', '--proof-manifest', 'manifest.json'], { cwd: P8.p, env: E148() });
  const r8st = runMing(['check', 'main.ming', '--stub', stubs8], { cwd: P8.p, env: E148() });
  const bypassLogs148 = [r8pr, r8pf, r8pm, r8st].filter((r) => r.stderr.includes('[check-cache]')).length;
  check('v148.26:--proof-report/--proof-format/--proof-manifest/--stub 全部绕过缓存(不写不读、无 [check-cache] 日志、不建缓存目录);proof 命令仍正常执行',
    bypassLogs148 === 0 && !fs.existsSync(P8.cache) && r8pr.code === 0 && r8pf.code === 0 && r8pm.code === 0 && fs.existsSync(path.join(P8.p, 'manifest.json')),
    JSON.stringify({ bypassLogs148, codes: [r8pr.code, r8pf.code, r8pm.code, r8st.code], cache: fs.existsSync(P8.cache), errs: [r8pr.stderr.slice(0, 80), r8st.stderr.slice(0, 80)] }));

  const r8sw = runMing(['check', 'main.ming', '--strict-wasm'], { cwd: P8.p, env: E148() });
  const r8se = runMing(['check', 'main.ming'], { cwd: P8.p, env: E148({ MING_WASM_STRICT: '1' }) });
  check('v148.27:--strict-wasm 及其 env 等价 MING_WASM_STRICT=1 均绕过缓存:无 [check-cache] 日志、不建缓存目录',
    !r8sw.stderr.includes('[check-cache]') && !r8se.stderr.includes('[check-cache]') && !fs.existsSync(P8.cache),
    JSON.stringify({ codes: [r8sw.code, r8se.code], logs: [r8sw.stderr.slice(0, 100), r8se.stderr.slice(0, 100)], cache: fs.existsSync(P8.cache) }));

  const P8D = mkProj148('p8dir', LIB148, MAIN148);
  const r8dir = runMing(['check', '.'], { cwd: P8D.p, env: E148() });
  check('v148.28:目录参数模式绕过缓存:正常输出汇总、无 [check-cache] 日志、不建缓存目录',
    r8dir.code === 0 && !r8dir.stderr.includes('[check-cache]') && !fs.existsSync(P8D.cache) && /已检查 2 个文件/.test(r8dir.stdout),
    JSON.stringify({ code: r8dir.code, err: r8dir.stderr.slice(0, 120), out: r8dir.stdout.slice(-100) }));

  const P8P = mkDir148('p8proj');
  write148(path.join(P8P, 'ming.toml'), '[project]\nname = "p148"\nversion = "0.1.0"\nentry = "main.ming"\n');
  write148(path.join(P8P, 'main.ming'), 'fn main() with io { print("p"); }\n');
  const cw8p = fs.realpathSync(P8P);
  const r8proj = runMing(['check'], { cwd: cw8p, env: E148() });
  check('v148.29:项目模式(无文件参数,入口来自 ming.toml)绕过缓存:exit 0、正常检查输出、无 [check-cache] 日志、不建缓存目录',
    r8proj.code === 0 && !r8proj.stderr.includes('[check-cache]') && !fs.existsSync(path.join(cw8p, '.ming-cache', 'check')),
    JSON.stringify({ code: r8proj.code, err: r8proj.stderr.slice(0, 120), out: r8proj.stdout.slice(0, 120) }));

  const r8mr = runMing(['check', 'main.ming', '--mem-report'], { cwd: P8.p, env: E148() });
  const r8nw = runMing(['check', 'main.ming', '--no-wasm'], { cwd: P8.p, env: E148() });
  check('v148.30:--mem-report 仍被 check 具名拒绝(exit 1,不缓存);其它未允许旗标(--no-wasm)绕过缓存(无日志、不建缓存目录)',
    r8mr.code === 1 && r8mr.stderr.includes('--mem-report 只用于执行程序') && !r8mr.stderr.includes('[check-cache]')
      && r8nw.code === 0 && !r8nw.stderr.includes('[check-cache]') && !fs.existsSync(P8.cache),
    JSON.stringify({ mr: [r8mr.code, r8mr.stderr.slice(0, 100)], nw: [r8nw.code, r8nw.stderr.slice(0, 100)], cache: fs.existsSync(P8.cache) }));

  // ---- CLI:缓存写失败不崩(尽力而为) ----
  const P9 = mkProj148('p9', LIB148, MAIN148);
  write148(path.join(P9.p, '.ming-cache'), 'blocker-file');
  const r9a = runMing(['check', 'main.ming', '--json'], { cwd: P9.p, env: E148() });
  const r9b = runMing(['check', 'main.ming', '--json'], { cwd: P9.p, env: E148() });
  let j9a = null; try { j9a = JSON.parse(r9a.stdout); } catch { /* 断言报错 */ }
  check('v148.31:缓存写失败(.ming-cache 被普通文件占用,目录无法创建):check 仍 exit 0、stdout 正确、连续两次均 miss 不崩,不产记录',
    r9a.code === 0 && r9b.code === 0 && !!j9a && j9a.ok === true && r9a.stdout === r9b.stdout
      && r9a.stderr === '[check-cache] miss\n' && r9b.stderr === '[check-cache] miss\n'
      && fs.statSync(path.join(P9.p, '.ming-cache')).isFile(),
    JSON.stringify({ codes: [r9a.code, r9b.code], logs: [r9a.stderr.trim(), r9b.stderr.trim()], ok: j9a && j9a.ok }));

  // ---- CLI:run/test 不受影响 ----
  const P10 = mkDir148('p10');
  write148(path.join(P10, 'app.ming'), 'fn main() with io { print(str(2 + 1)); }\ntest t { assert_eq(1, 1); }\n');
  const cw10 = fs.realpathSync(P10);
  const r10run = runMing(['run', 'app.ming'], { cwd: cw10, env: E148() });
  const r10test = runMing(['test', 'app.ming'], { cwd: cw10, env: E148() });
  const r10runNC = runMing(['run', 'app.ming', '--no-cache'], { cwd: cw10, env: E148() });
  const r10testNC = runMing(['test', 'app.ming', '--no-cache'], { cwd: cw10, env: E148() });
  check('v148.32:run/test 不受影响:输出与退出码正常;env MING_CHECK_CACHE_LOG=1 下无 [check-cache] 日志;带 --no-cache 也照常工作;不建缓存目录',
    r10run.code === 0 && r10run.stdout === '3\n' && !r10run.stderr.includes('[check-cache]')
      && r10test.code === 0 && r10test.stdout.includes('1 通过') && !r10test.stderr.includes('[check-cache]')
      && r10runNC.code === 0 && r10runNC.stdout === '3\n' && !r10runNC.stderr.includes('[check-cache]')
      && r10testNC.code === 0 && r10testNC.stdout === r10test.stdout && !r10testNC.stderr.includes('[check-cache]')
      && !fs.existsSync(path.join(cw10, '.ming-cache', 'check')),
    JSON.stringify({ run: [r10run.code, r10run.stdout, r10run.stderr.slice(0, 100)], test: [r10test.code, r10test.stdout.slice(-80)], runNC: [r10runNC.code, r10runNC.stdout], testNC: r10testNC.code }));

  // ---- CLI:50k 行 fixture 命中耗时(仅报告,不做硬时间断言) ----
  const perf148 = await import('../src/perf.js');
  const P11 = mkDir148('p11');
  const { file: fixture148 } = perf148.writePerfFixture(P11, 50000);
  const cw11 = fs.realpathSync(P11);
  const t148a = process.hrtime.bigint();
  const r11miss = runMing(['check', 'perf50k.ming'], { cwd: cw11, env: E148() });
  const missMs148 = Number(process.hrtime.bigint() - t148a) / 1e6;
  const t148b = process.hrtime.bigint();
  const r11hit = runMing(['check', 'perf50k.ming'], { cwd: cw11, env: E148() });
  const hitMs148 = Number(process.hrtime.bigint() - t148b) / 1e6;
  const C11 = path.join(cw11, '.ming-cache', 'check');
  const p11Files = jsonFiles148(C11);
  let p11Rec = null; try { p11Rec = JSON.parse(fs.readFileSync(path.join(C11, p11Files[0] ?? 'missing.json'), 'utf8')); } catch { /* 断言报错 */ }
  check(`v148.33:50k 行 fixture:miss→hit 均 exit 0、输出一致(去日志)、记录 deps 只含入口;耗时仅报告(不设硬阈值):miss=${missMs148.toFixed(0)}ms hit=${hitMs148.toFixed(0)}ms`,
    r11miss.code === 0 && r11hit.code === 0 && r11miss.stderr === '[check-cache] miss\n' && r11hit.stderr === '[check-cache] hit\n'
      && r11miss.stdout === r11hit.stdout && stripLog148(r11miss.stderr) === stripLog148(r11hit.stderr)
      && p11Files.length === 1 && !!p11Rec && p11Rec.deps.length === 1 && p11Rec.deps[0].path === path.resolve(cw11, 'perf50k.ming')
      && p11Rec.deps[0].sha256 === cc148.hashFile(fixture148),
    `miss=${missMs148.toFixed(1)}ms hit=${hitMs148.toFixed(1)}ms files=${p11Files.length}`);

  try { fs.rmSync(D148, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

