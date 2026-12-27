secBegin('158');
// ============================================================================
// §158 — R2:Map 整数键类型保真(键标签 __keyTy;docs/adr-036-std-expansion.md §8)
// 覆盖(一次性 CLI 子进程 + 临时目录,无端口/无监听 → PAR_GROUPS 组3):
//   v158.1 Map[u8,str] keys/items/for-in/debugStr 显示整型(1/200 而非 1.0/200.0)三腿逐字
//   v158.2 Map[f64,str] 整值键仍显示浮点(1.0/200.0)——防误转 int
//   v158.3 Map[i64,str] >2^53 大整数键保持精确 bigint 路径
//   v158.4 Set-on-Map[i64,bool] 声明空 Map 经 set/has/delete 后整数键显示;三腿一致
//   v158.5 __keyTy 经 clone / 标注重绑定 / 无标注重绑定保留
//   v158.6 推断字面量 {1:..} → 整型 / {1.0:..} → 浮点显示
//   v158.7 json.as_obj 键(str)显示仍为带引号字符串,不受 __keyTy 影响
//   v158.8 AOT const Map(ming build dist 字节码产物)键标签经 wire kt 往返,与 run/tree 逐字一致
//   v158.9 窄整数键宽/符号保真——Map[u8] for-in/keys 键算术 M4002;Map[u64] 大整数键算术不误溢
//   v158.10 wire kt 往返/旧 wire 缺省兼容/产物 validateArtifact 非法 kt 拒绝与旧产物可载
//   v158.11 std.sync.spawn 跨任务 argWire/返回 wire 保留 __keyTy(Map[u8,str] 往返显示逐字)
//   (既有 v99.4 黄金预期同步由 {1.0:..} 改为 {1:..}——R2 修复前为预存口径)
// ============================================================================
{
  const D158 = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-v158-'));
  const m158 = (name, lines) => {
    const p = path.join(D158, name);
    fs.writeFileSync(p, lines.join('\n'), 'utf8');
    return p;
  };
  const runAll158 = (p) => [runMing(['run', p]), runMing(['run', p, '--tree']), runMing(['run', p, '--no-wasm'])];
  const fmtRuns158 = (runs) => runs.map((r, i) => `${['默认', 'tree', 'nowasm'][i]}:${r.code}:${JSON.stringify(r.stdout)}${r.stderr ? ' err=' + JSON.stringify(r.stderr.slice(0, 160)) : ''}`).join(' | ');
  const ok158 = (runs, out) => runs.every((r) => r.code === 0 && r.stdout === out);

  // ---- v158.1 Map[u8,str]:keys()/items()/for-in/debugStr 整型显示 ----
  {
    const p = m158('v158_1_u8.ming', [
      'fn main() with io {',
      '    let m: Map[u8, str] = {1u8: "a", 200u8: "b"};',
      '    print(str(debug(m)));',
      '    print(str(debug(m.keys())));',
      '    print(str(debug(m.items())));',
      '    let mut s = "";',
      '    for (k, v) in m { s = s + str(k) + "=" + v + ";"; }',
      '    print(s);',
      '}',
    ]);
    const runs = runAll158(p);
    check('v158.1:Map[u8,str] 整数键显示保真——debug/keys/items/for-in 三腿逐字 {1: "a", 200: "b"} / [1, 200] / [(1, "a"), (200, "b")] / 1=a;200=b;',
      ok158(runs, '{1: "a", 200: "b"}\n[1, 200]\n[(1, "a"), (200, "b")]\n1=a;200=b;\n'), fmtRuns158(runs));
  }

  // ---- v158.2 Map[f64,str]:整值浮点键仍显示浮点(不得误转 int) ----
  {
    const p = m158('v158_2_f64.ming', [
      'fn main() with io {',
      '    let m: Map[f64, str] = {1.0: "a", 200.0: "b"};',
      '    print(str(debug(m)));',
      '    print(str(debug(m.keys())));',
      '    print(str(debug(m.items())));',
      '}',
    ]);
    const runs = runAll158(p);
    check('v158.2:Map[f64,str] 整值键仍显示浮点——debug/keys/items 三腿逐字 {1.0: "a", 200.0: "b"} / [1.0, 200.0] / [(1.0, "a"), (200.0, "b")]',
      ok158(runs, '{1.0: "a", 200.0: "b"}\n[1.0, 200.0]\n[(1.0, "a"), (200.0, "b")]\n'), fmtRuns158(runs));
  }

  // ---- v158.3 Map[i64,str]:>2^53 大整数键保持 bigint 精确显示 ----
  {
    const p = m158('v158_3_big.ming', [
      'fn main() with io {',
      '    let m: Map[i64, str] = {9007199254740993: "x"};',
      '    print(str(debug(m)));',
      '    print(str(debug(m.keys())));',
      '    print(str(debug(m.items())));',
      '}',
    ]);
    const runs = runAll158(p);
    check('v158.3:Map[i64,str] >2^53 大整数键——debug/keys/items 三腿逐字 {9007199254740993: "x"} / [9007199254740993] / [(9007199254740993, "x")]',
      ok158(runs, '{9007199254740993: "x"}\n[9007199254740993]\n[(9007199254740993, "x")]\n'), fmtRuns158(runs));
  }

  // ---- v158.4 Set-on-Map[i64,bool]:声明空 Map → set/has/delete 后整数键显示 ----
  {
    const p = m158('v158_4_i64set.ming', [
      'fn main() with io {',
      '    let mut s: Map[i64, bool] = {};',
      '    s.set(1, true);',
      '    s.set(200, true);',
      '    s.set(1, false);',
      '    print(str(debug(s)));',
      '    print(str(s.has(1)));',
      '    print(str(s.has(200)));',
      '    print(str(s.delete(1)));',
      '    print(str(debug(s)));',
      '    print(str(debug(s.keys())));',
      '}',
    ]);
    const runs = runAll158(p);
    check('v158.4:Set-on-Map[i64,bool] 整数键保真——声明空 Map 经 set/has/delete 后 {1: false, 200: true} → 删 1 后 {200: true} / keys [200],三腿逐字且 has/delete 语义不变',
      ok158(runs, '{1: false, 200: true}\ntrue\ntrue\ntrue\n{200: true}\n[200]\n'), fmtRuns158(runs));
  }

  // ---- v158.5 __keyTy 经 clone/标注重绑定/无标注重绑定保留 ----
  {
    const p = m158('v158_5_propagate.ming', [
      'fn main() with io {',
      '    let m: Map[u8, str] = {1u8: "a", 200u8: "b"};',
      '    let m2 = m.clone();',
      '    let m3: Map[u8, str] = m;',
      '    let m4 = m;',
      '    print(str(debug(m2)));',
      '    print(str(debug(m3)));',
      '    print(str(debug(m4)));',
      '}',
    ]);
    const runs = runAll158(p);
    check('v158.5:__keyTy 标签跨 clone/标注重绑定/无标注重绑定保留——三腿逐字三行均为 {1: "a", 200: "b"}',
      ok158(runs, '{1: "a", 200: "b"}\n{1: "a", 200: "b"}\n{1: "a", 200: "b"}\n'), fmtRuns158(runs));
  }

  // ---- v158.6 推断字面量:整数键/浮点键各自保型 ----
  {
    const p = m158('v158_6_infer.ming', [
      'fn main() with io {',
      '    let a = {1: "a", 2: "b"};',
      '    let b = {1.0: "a"};',
      '    print(str(debug(a)));',
      '    print(str(debug(b)));',
      '    print(str(debug(a.keys())));',
      '    print(str(debug(b.keys())));',
      '}',
    ]);
    const runs = runAll158(p);
    check('v158.6:推断字面量键类型——{1:.., 2:..} 显示整型 {1: "a", 2: "b"} / keys [1, 2];{1.0:..} 保持浮点 {1.0: "a"} / [1.0],三腿逐字',
      ok158(runs, '{1: "a", 2: "b"}\n{1.0: "a"}\n[1, 2]\n[1.0]\n'), fmtRuns158(runs));
  }

  // ---- v158.7 json.as_obj 键(str)显示仍为字符串,不受 __keyTy 影响 ----
  {
    const p = m158('v158_7_asobj.ming', [
      'use std.json;',
      'fn main() with io {',
      '    let j = std.json.parse("{\\"k\\": 1}").unwrap();',
      '    let o = j.as_obj().unwrap();',
      '    print(str(debug(o)));',
      '    print(str(debug(o.keys())));',
      '    print(str(debug(o.items())));',
      '}',
    ]);
    const runs = runAll158(p);
    check('v158.7:json.as_obj 键(str)显示仍为带引号字符串,不受 __keyTy 影响——三腿逐字 {"k": 1} / ["k"] / [("k", 1)](v99.4 黄金预期已随 R2 更新为 {1: "a", 200: "b"})',
      ok158(runs, '{"k": 1}\n["k"]\n[("k", 1)]\n'), fmtRuns158(runs));
  }

  // ---- v158.8 AOT const Map:ming build 字节码产物经 wire kt 往返,与 run/tree 逐字一致 ----
  {
    const proj = path.join(D158, 'aot158');
    fs.mkdirSync(proj, { recursive: true });
    fs.writeFileSync(path.join(proj, 'ming.toml'), '[project]\nname = "v158aot"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
    const src = [
      'const M: Map[i64, bool] = {1: true, 200: true};',
      'const U: Map[u8, str] = {1u8: "a", 200u8: "b"};',
      'const W: Map[f64, str] = {1.0: "x"};',
      'fn main() with io {',
      '    print(str(debug(M)));',
      '    print(str(debug(M.keys())));',
      '    print(str(debug(U)));',
      '    print(str(debug(U.keys())));',
      '    print(str(debug(W)));',
      '}',
    ].join('\n');
    fs.writeFileSync(path.join(proj, 'main.ming'), src, 'utf8');
    const want = '{1: true, 200: true}\n[1, 200]\n{1: "a", 200: "b"}\n[1, 200]\n{1.0: "x"}\n';
    const rRun = runMing(['run', path.join(proj, 'main.ming')]);
    const rTree = runMing(['run', path.join(proj, 'main.ming'), '--tree']);
    const rBuild = runMing(['build'], { cwd: proj, timeout: 120000 });
    const distFile = path.join(proj, 'dist', 'ming-app.mjs');
    const hasBytecode = fs.existsSync(path.join(proj, 'dist', 'app.bytecode.json'));
    const rDist = (rBuild.code === 0 && fs.existsSync(distFile))
      ? spawnT(process.execPath, [distFile], { cwd: proj, timeout: 60000 })
      : { code: -1, stdout: '', stderr: rBuild.stderr };
    check('v158.8:AOT const Map 键标签 wire 往返——ming build 真字节码产物(dist)与 run/tree 逐字一致 {1: true, 200: true}/[1, 200]/{1: "a", 200: "b"}/{1.0: "x"}(map.kt 不丢 __keyTy)',
      rRun.code === 0 && rRun.stdout === want && rTree.code === 0 && rTree.stdout === want
        && rBuild.code === 0 && hasBytecode && rDist.code === 0 && rDist.stdout === want,
      `run=${rRun.code}:${JSON.stringify(rRun.stdout)} tree=${rTree.code}:${JSON.stringify(rTree.stdout)} build=${rBuild.code} bc=${hasBytecode} dist=${rDist.code}:${JSON.stringify(rDist.stdout)}${rDist.stderr ? ' err=' + JSON.stringify(rDist.stderr.slice(0, 120)) : ''}`);
  }

  // ---- v158.9 窄整数键宽/符号保真:u8 键算术溢出 M4002(u8 for-in/keys);u64 键算术不误溢 ----
  {
    const pFor = m158('v158_9_u8_for.ming', [
      'fn main() with io {',
      '    let m: Map[u8, str] = {250u8: "a"};',
      '    for (k, v) in m { print(str(k + 10u8)); }',
      '}',
    ]);
    const pKeys = m158('v158_9_u8_keys.ming', [
      'fn main() with io {',
      '    let m: Map[u8, str] = {250u8: "a"};',
      '    let ks = m.keys();',
      '    print(str(ks[0] + 10u8));',
      '}',
    ]);
    const pU64 = m158('v158_9_u64.ming', [
      'fn u64_ok() -> i64 {',
      '    let m: Map[u64, str] = {9223372036854775808u64: "a"};',
      '    let mut ok: i64 = 0;',
      '    for (k, v) in m {',
      '        let x = k + 1u64;',
      '        if (x == 9223372036854775809u64) { ok = ok + 1; }',
      '    }',
      '    let ks = m.keys();',
      '    if (ks[0] + 1u64 == 9223372036854775809u64) { ok = ok + 1; }',
      '    return ok;',
      '}',
      'fn main() with io {',
      '    print(str(u64_ok()));',
      '}',
    ]);
    const rFor = runAll158(pFor);
    const rKeys = runAll158(pKeys);
    const rU64 = runAll158(pU64);
    const msg = '整数+溢出:250 + 10 超出 i8u 范围';
    const overOk = (runs) => runs.every((r) => r.code === 101 && r.stderr.includes('M4002') && r.stderr.includes(msg));
    check('v158.9:窄整数键宽/符号保真——Map[u8,str] 键 for-in 与 keys() 算术均按 u8 触发 M4002「整数+溢出:250 + 10 超出 i8u 范围」exit 101(三腿);Map[u64,str] 键 9223372036854775808u64+1u64 三腿输出 2 不误溢(若键退化为 64 有符则误 M4002)',
      overOk(rFor) && overOk(rKeys) && ok158(rU64, '2\n'),
      `for=${fmtRuns158(rFor)} | keys=${fmtRuns158(rKeys)} | u64=${fmtRuns158(rU64)}`);
  }

  // ---- v158.10 wire kt 往返 + 旧 wire 缺省兼容 + 产物 validateArtifact 非法 kt 拒绝 ----
  {
    const { vToWire, wireToV, debugStr } = await import('../src/interp.js');
    const { serializeArtifact, deserializeArtifact } = await import('../src/artifact.js');
    const tag = { kind: 'int', bits: 8, signed: false };
    const srcMap = { t: 'map', m: new Map([[250, { t: 'str', v: 'a' }]]), __keyTy: tag };
    const wire = vToWire(srcMap);
    const wJson = JSON.parse(JSON.stringify(wire));
    const back = wireToV(wJson);
    const newOk = !!wJson.kt && JSON.stringify(wJson.kt) === JSON.stringify(tag)
      && back.__keyTy && back.__keyTy.kind === 'int' && back.__keyTy.bits === 8 && back.__keyTy.signed === false
      && debugStr(back) === '{250: "a"}';
    const legacyJson = JSON.parse(JSON.stringify(wire));
    delete legacyJson.kt;
    const legacyBack = wireToV(legacyJson);
    const oldOk = legacyBack.__keyTy === undefined && debugStr(legacyBack) === '{250.0: "a"}';
    const artSrc = m158('v158_10_art.ming', [
      'const M: Map[i64, bool] = {1: true, 200: true};',
      'fn main() with io { print(str(debug(M))); }',
    ]);
    const built = compile(new Checker(artSrc).run());
    const art = JSON.parse(JSON.stringify(serializeArtifact(built, { baseDir: ROOT })));
    const idx = art.pool.findIndex((p) => p && p.w === 'map');
    const artNewOk = idx >= 0 && !!art.pool[idx].kt && art.pool[idx].kt.kind === 'int'
      && art.pool[idx].kt.bits === 64 && art.pool[idx].kt.signed === true;
    let invalidMsg = '';
    const bad = JSON.parse(JSON.stringify(art));
    bad.pool[idx].kt = { kind: 'int', bits: 7, signed: true };
    try { deserializeArtifact(bad); } catch (e) { invalidMsg = String((e && e.message) || e); }
    const badRejected = invalidMsg.startsWith('不是 Ming 字节码产物:') && invalidMsg.includes('非法 map 键标签');
    let legacyArtOk = false;
    const oldArt = JSON.parse(JSON.stringify(art));
    delete oldArt.pool[idx].kt;
    try { deserializeArtifact(oldArt); legacyArtOk = true; } catch (e) { legacyArtOk = false; }
    check('v158.10:wire kt 往返与兼容——map wire 带 kt 往返恢复 __keyTy(窄 u8)显示 {250: "a"};旧 wire 缺 kt 保持旧启发式 {250.0: "a"};AOT 池 wire 携带 int64 标签,非法 kt(bits 7)被 validateArtifact 稳定族拒绝,删除 kt 的旧产物仍可加载',
      newOk && oldOk && artNewOk && badRejected && legacyArtOk,
      `new=${newOk} old=${oldOk} artNew=${artNewOk} bad=${badRejected}/${JSON.stringify(invalidMsg.slice(0, 100))} legacyArt=${legacyArtOk}`);
  }

  // ---- v158.11 std.sync.spawn 跨任务 argWire/返回 wire 保留 __keyTy ----
  {
    const p = m158('v158_11_spawn.ming', [
      'use std.sync;',
      'fn idmap(m: Map[u8, str]) -> Map[u8, str] { return m; }',
      'fn main() with io, sync {',
      '    let m: Map[u8, str] = {1u8: "a", 200u8: "b"};',
      '    let back = std.sync.join(std.sync.spawn(idmap, m)).unwrap();',
      '    print(str(debug(back)));',
      '    print(str(debug(back.keys())));',
      '}',
    ]);
    const runs = runAll158(p);
    check('v158.11:spawn 跨任务 argWire/返回 wire 保留 __keyTy——Map[u8,str] 经 std.sync.spawn(idmap, m) 往返后打印 {1: "a", 200: "b"} / [1, 200],三腿逐字',
      ok158(runs, '{1: "a", 200: "b"}\n[1, 200]\n'), fmtRuns158(runs));
  }

  try { fs.rmSync(D158, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

