// ===================== 36b. v0.41:C3(Map/Option/f64 打印)+ cc 全形态差分 =====================
secBegin('36b');
// (#34 去重,v0.56:原编号 36,与 v0.36 段重复。)
{
  const cdir = path.join(TMP, 'cc41');
  fs.mkdirSync(cdir, { recursive: true });

  // C3 综合程序:Map(插入序/set 覆盖/index/has/get/for-in(k,v))+ Option(pop/get/unwrap/
  // unwrap_or/is_none)+ str(trim 族/starts/ends)+ f64 打印(floatStr 对齐)+ mut 传参值语义
  const c3src = [
    'fn tally(mut counts: Map[str, i64], key: str, by: i64) -> i64 {',
    '    let cur = counts.get(key).unwrap_or(0);',
    '    counts.set(key, cur + by);',
    '    return counts.len() as i64;',
    '}',
    'fn main() with io {',
    '    let mut m: Map[str, i64] = {"alpha": 1, "beta": 2};',
    '    print(str(tally(m, "gamma", 9)));',
    '    print(str(m.len()));',
    '    m["alpha"] = 100;',
    '    m["delta"] = 4;',
    '    print(str(m["alpha"] + m["delta"]));',
    '    for (k, v) in m {',
    '        print(k);',
    '        print(str(v));',
    '    }',
    '    print(str(m.get("beta").unwrap()));',
    '    print(str(m.get("nope").unwrap_or(77)));',
    '    if m.has("beta") { print(str(1)); }',
    '    let mut vv: Vec[i64] = [5, 6, 7];',
    '    print(str(vv.pop().unwrap_or(0)));',
    '    print(str(vv.get(0).unwrap()));',
    '    let empty: Option[i64] = None;',
    '    if empty.is_none() { print(str(-1)); }',
    '    let s = "  hello  ";',
    '    print("[" + s.trim() + "]");',
    '    print(str(if s.trim_start().starts_with("hello") { 1 } else { 0 }));',
    '    print(str(if "abc".ends_with("bc") { 1 } else { 0 }));',
    '    let f = 2.25;',
    '    print(f);',
    '    print(str(2.0));',
    '    print(str(1.5));',
    '    print(str(0.0015));',
    '    print(str(1.0e21));',
    '    print(str(1.0e-7));',
    '    print(str(123456.78));',
    '}',
  ].join('\n');
  const c3file = path.join(cdir, 'c3full.ming');
  fs.writeFileSync(c3file, c3src);
  const build41 = spawnSync(process.execPath, [MING, 'cc', c3file, '--out', path.join(cdir, 'out')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
  const exe41 = path.join(cdir, 'out', 'c3full' + (process.platform === 'win32' ? '.exe' : ''));
  const rcc41 = spawnSync(exe41, [], { encoding: 'utf8', timeout: 60000 });
  const rj41 = runMing(['run', c3file]);
  check('v41:C3 综合 四方一致(Map/Option/f64/trim)', build41.status === 0 && rcc41.status === 0 && rcc41.stdout === rj41.stdout,
    'build=' + build41.status + ' cc=' + JSON.stringify(rcc41.stdout).slice(0, 100) + ' js=' + JSON.stringify(rj41.stdout).slice(0, 100));

  // panic 对齐:unwrap None(M4006)与 map 缺键(M4007)
  const panic41 = [
    ['unwrap-none', 'fn main() with io { let mut m: Map[str, i64] = {"a": 1}; print(str(m.get("zz").unwrap())); }'],
    ['map-missing', 'fn main() with io { let m: Map[str, i64] = {"a": 1}; print(str(m["zz"])); }'],
  ];
  for (const [k, src] of panic41) {
    const pf = path.join(cdir, 'p41-' + k + '.ming');
    fs.writeFileSync(pf, src);
    const rj = runMing(['run', pf]);
    spawnSync(process.execPath, [MING, 'cc', pf, '--no-run', '--out', path.join(cdir, 'out')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
    const pe = path.join(cdir, 'out', 'p41-' + k + (process.platform === 'win32' ? '.exe' : ''));
    const rc = spawnSync(pe, [], { encoding: 'utf8', timeout: 60000 });
    const fl = (s) => (s ?? '').split('\n')[0];
    check('v41:panic 首行对齐(' + k + ')', rj.code === 101 && rc.status === 101 && fl(rj.stderr) === fl(rc.stderr),
      'js=' + JSON.stringify(fl(rj.stderr)) + ' cc=' + JSON.stringify(fl(rc.stderr)));
  }

  // 模糊器 v0.41 快速档(cc 族 = wide 全形态)
  const fuzz41 = spawnSync(process.execPath, [path.join(ROOT, 'tests', 'fuzz.mjs'), '--count', '40', '--seed', '40041'], { encoding: 'utf8', cwd: ROOT, timeout: 300000 });
  check('v41:模糊器 C3 全形态(40 程序多后端一致)', fuzz41.status === 0 && /分歧 0/.test(fuzz41.stdout ?? ''), 'code=' + fuzz41.status + ' tail=' + (fuzz41.stdout ?? '').slice(-150));
}

