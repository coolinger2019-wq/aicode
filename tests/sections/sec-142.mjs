// ===================== 142. ADR-036 Wave 2 B3 T4:std.flag(CLI 长选项解析) ====================
secBegin('142');
{
  const v142 = path.join(TMP, 'v142');
  fs.mkdirSync(v142, { recursive: true });
  const W142 = (name, src) => {
    const f = path.join(v142, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, src, 'utf8');
    return f;
  };
  const run3argv142 = (p, argv) => {
    const runs = [];
    for (const fl of ['', '--no-wasm', '--tree']) {
      runs.push(runMing(fl ? ['run', fl, p, '--', ...argv] : ['run', p, '--', ...argv]));
    }
    return runs;
  };
  const same3_142 = (runs, want) => runs.every((r) => r.code === 0 && r.stdout === want);
  const fmt3_142 = (runs) => runs.map((r) => `${r.code}:${JSON.stringify(r.stdout)}/${JSON.stringify((r.stderr ?? '').slice(0, 100))}`).join(' | ');
  const site142 = (rep, line, col) => (rep?.sites ?? []).find((s) => s.line === line && s.col === col);

  const fFlag142 = W142('flag.ming', [
    'use std.flag;',
    '',
    'fn main(args: Vec[Untrusted[str]]) with io {',
    '    match flag.parse(args, ["verbose", "dry-run"], ["output", "count", "n"]) {',
    '        Ok(r) => {',
    '            let (flags, pos) = r;',
    '            print("F=" + str(flags.len()) + " P=" + str(pos.len()));',
    '            let ks = flags.keys();',
    '            for k in ks {',
    '                print("K:" + k);',
    '                match flags.get(k) {',
    '                    Some(v) => { print("V:" + v); }',
    '                    None => { print("V:NONE"); }',
    '                }',
    '            }',
    '            for p in pos { print("P:" + p); }',
    '        }',
    '        Err(e) => { print("ERR:" + e); }',
    '    }',
    '}',
    '',
  ].join('\n'));
  const expOk142 = (entries, pos) => [
    'F=' + entries.length + ' P=' + pos.length,
    ...entries.flatMap(([k, v]) => [`K:${k}`, `V:${v}`]),
    ...pos.map((x) => `P:${x}`),
  ].join('\n') + '\n';
  const expErr142 = (msg) => 'ERR:' + msg + '\n';
  const flagCases142 = [
    [['--verbose', '--output=out', '--count', '3', 'foo'], expOk142([['verbose', 'true'], ['output', 'out'], ['count', '3']], ['foo'])],
    [['--n', '-5'], expOk142([['n', '-5']], [])],
    [['--verbose', '--', '--output=x', '-'], expOk142([['verbose', 'true']], ['--output=x', '-'])],
    [['-', 'foo'], expOk142([], ['-', 'foo'])],
    [['--foo'], expErr142('flag:第 0 个参数:未知选项')],
    [['-v'], expErr142('flag:第 0 个参数:短选项不受支持')],
    [['--verbose=1'], expErr142('flag:第 0 个参数:bool 选项不接受值')],
    [['--output'], expErr142('flag:第 0 个参数:选项缺少值')],
    [['--verbose', '--output'], expErr142('flag:第 1 个参数:选项缺少值')],
    [['--output=a', '--output=b', '--verbose', '--output=c'], expOk142([['output', 'c'], ['verbose', 'true']], [])],
    [['--count', '--output'], expOk142([['count', '--output']], [])],
    [['--output='], expOk142([['output', '']], [])],
    [['foo', '--x'], expErr142('flag:第 1 个参数:未知选项')],
    [['--dry-run', '--n', '-5', '--output=o'], expOk142([['dry-run', 'true'], ['n', '-5'], ['output', 'o']], [])],
    [['--output=o', '--verbose', '--output=o2'], expOk142([['output', 'o2'], ['verbose', 'true']], [])],
    [['--n', '--'], expOk142([['n', '--']], [])],
    [['--verbose', 'x', '--', '--n', '5'], expOk142([['verbose', 'true']], ['x', '--n', '5'])],
    [['--n', '-5', '--count=2', '-'], expOk142([['n', '-5'], ['count', '2']], ['-'])],
    [[], expOk142([], [])],
  ];
  const caseDetails142 = flagCases142.map(([argv, want]) => {
    const runs = run3argv142(fFlag142, argv);
    const ok = same3_142(runs, want);
    return { argv, want, ok, detail: ok ? '' : `${JSON.stringify(argv)} => ${fmt3_142(runs)}` };
  });
  const failedCases142 = caseDetails142.filter((c) => !c.ok);
  check('v142.1:flag.parse 语法矩阵(19 组 argv,tree/VM/--no-wasm 逐字):--name=value/--name value(含值以 - 开头如 --n -5)/-- 后全位置参数/单 - 位置参数/空值 --output=/未知选项/短选项/-v 拒绝/bool 带 = 拒绝/缺值(位置 0 与 1)/重复同名最后胜出且 Map 插入序保持首次位置/位置参数原序/空 argv',
    failedCases142.length === 0, failedCases142.slice(0, 3).map((c) => c.detail).join(' | ').slice(0, 900));

  // ---- Err 不回显 token ----
  const echoCases142 = [
    [['--TOPSECRET'], expErr142('flag:第 0 个参数:未知选项')],
    [['--verbose=TOPSECRET'], expErr142('flag:第 0 个参数:bool 选项不接受值')],
    [['--TOPSECRET=1'], expErr142('flag:第 0 个参数:未知选项')],
    [['foo', '--output'], 'ERR:flag:第 1 个参数:选项缺少值\n'],
  ].map(([argv, want]) => {
    const r = runMing(['run', fFlag142, '--', ...argv]);
    const ok = r.code === 0 && r.stdout === want && !r.stdout.includes('TOPSECRET');
    return `${argv.join(' ')}:${ok}:${JSON.stringify(r.stdout)}`;
  });
  check('v142.2:flag Err 不回显 token(TOPSECRET 不出现在输出),文本只含 0 基位置与固定原因(未知选项/bool 不接受值/选项缺少值)',
    echoCases142.every((s) => s.split(':')[1] === 'true'), echoCases142.join(' | ').slice(0, 500));

  // ---- spec 非法 → M4001(4 类:空名/重复名/同时出现在 bools 与 values/名字含 = 或空白) ----
  const badSpecs142 = [
    ['empty_bool', '[""]', '[]', 'flag.parse:非法 spec:bools 第 0 项选项名为空'],
    ['empty_value', '[]', '[""]', 'flag.parse:非法 spec:values 第 0 项选项名为空'],
    ['dup_bool', '["a", "a"]', '[]', 'flag.parse:非法 spec:选项名 "a" 重复'],
    ['dup_value', '[]', '["x", "x"]', 'flag.parse:非法 spec:选项名 "x" 重复'],
    ['both', '["a"]', '["a"]', 'flag.parse:非法 spec:选项名 "a" 同时出现在 bools 与 values'],
    ['eq', '["a=b"]', '[]', "flag.parse:非法 spec:选项名 \"a=b\" 含 '=' 或空白"],
    ['space', '["a b"]', '[]', "flag.parse:非法 spec:选项名 \"a b\" 含 '=' 或空白"],
  ].map(([name, b, v, msg]) => {
    const p = W142(`spec_${name}.ming`, [
      'use std.flag;',
      'fn main(args: Vec[Untrusted[str]]) with io {',
      `    let _r = flag.parse(args, ${b}, ${v});`,
      '    print("x");',
      '}',
      '',
    ].join('\n'));
    const r = runMing(['run', p]);
    const ok = r.code === 101 && r.stderr.includes('M4001') && r.stderr.includes(msg);
    return `${name}:${ok}:${r.code}`;
  });
  check('v142.3:flag spec 非法 → M4001 panic exit 101(程序员错误,spec 是净值可进消息):空名(bool/values)/重复名(bool/values)/同时出现在 bools 与 values/名字含 =/名字含空白 共 7 例',
    badSpecs142.every((s) => s.split(':')[1] === 'true'), badSpecs142.join(' | '));

  // ---- 污点编译期:flag 值/位置参数保持 Untrusted[str] → 净槽 M3049;净槽正例(sanitize/parse_i64/fs 写入) ----
  const fNeg142 = W142('taint_neg.ming', [
    'use std.flag;',
    'fn main(args: Vec[Untrusted[str]]) with io {',
    '    match flag.parse(args, ["verbose"], ["output"]) {',
    '        Ok(r) => {',
    '            let (flags, pos) = r;',
    '            let _o: str = flags.get("output").unwrap();',
    '            let _p: str = pos[0];',
    '            print("x");',
    '        }',
    '        Err(e) => { print(e); }',
    '    }',
    '}',
    '',
  ].join('\n'));
  const neg142 = runMing(['check', fNeg142]);
  const m3049_142 = (neg142.stderr.match(/M3049/g) || []).length;
  check('v142.4:flag 输出值/位置参数保持 Untrusted[str]:flags.get(...).unwrap() 与 pos[0] 赋给净 str 槽 → M3049 恰 2 处(不洗白)',
    neg142.code === 1 && m3049_142 === 2
    && neg142.stderr.includes('期望 str,实际 Untrusted[str]'),
    `code=${neg142.code} m3049=${m3049_142} err=${neg142.stderr.slice(0, 300)}`);
  const fPos142 = W142('taint_pos.ming', [
    'use std.flag;',
    'fn main(args: Vec[Untrusted[str]]) with io, fs {',
    '    match flag.parse(args, ["verbose"], ["output", "count"]) {',
    '        Ok(r) => {',
    '            let (flags, _pos) = r;',
    '            let v = flags.get("output").unwrap();',
    '            let p: str = std.unstr.sanitize_cli_path(v).unwrap();',
    '            match std.fs.write_file(p, v) {',
    '                Ok(_) => { print("WROTE"); }',
    '                Err(e) => { print("WERR:" + e); }',
    '            }',
    '            let n: i64 = flags.get("count").unwrap().parse_i64().unwrap();',
    '            print("N=" + str(n + 1));',
    '            print(str(flags.has("verbose")));',
    '        }',
    '        Err(e) => { print("ERR:" + e); }',
    '    }',
    '}',
    '',
  ].join('\n'));
  const posCk142 = runMing(['check', fPos142]);
  const outFile142 = path.join(v142, 'flag_out.txt');
  const posRun142 = runMing(['run', fPos142, '--', '--verbose', `--output=${outFile142}`, '--count', '5']);
  const outContent142 = fs.existsSync(outFile142) ? fs.readFileSync(outFile142, 'utf8') : null;
  check('v142.5:净槽正例:flags 值经 sanitize_cli_path → 净路径 str 写文件(fs.write_file 内容位 outstr 接受 Untrusted[str])、parse_i64 → 净 i64;flags.has("verbose") 为 true;check exit 0 且运行写出文件内容 = 污值原串',
    posCk142.code === 0 && posCk142.stderr === '' && posRun142.code === 0
    && posRun142.stdout === 'WROTE\nN=6\ntrue\n' && outContent142 === outFile142,
    `check=${posCk142.code}/${posCk142.stderr.slice(0, 200)} run=${posRun142.code}:${JSON.stringify(posRun142.stdout)} file=${JSON.stringify(outContent142)}`);

  // ---- 计费:结果 Map 条目 + positional 元素各 1;值字符串复用 argv 不重复计费 ----
  const fChg142 = W142('chg.ming', [
    'use std.flag;',
    'fn main(args: Vec[Untrusted[str]]) with io {',
    '    let r = flag.parse(args, ["v"], ["o"]);',
    '    match r { Ok(t) => { print("ok"); } Err(e) => { print(e); } }',
    '}',
    '',
  ].join('\n'));
  const longVal142 = 'x'.repeat(50);
  const chgR142 = runMing(['run', fChg142, '--mem-report', '--json', '--', '--v', `--o=${longVal142}`, 'foo']);
  let chgRep142 = null; try { chgRep142 = JSON.parse(chgR142.stderr); } catch { /* 断言报错 */ }
  check('v142.6:计费 --mem-report:flag.parse 结果 Map 条目 2 + positional 1 = 3(调用点 span 3:23),值字符串(50 字符)复用 argv 不重复计费;spec 字面量各 1;total=2+3=5、events=3',
    chgR142.code === 0 && !!chgRep142 && chgRep142.total === 5 && chgRep142.events === 3
    && site142(chgRep142, 3, 23)?.alloc === 3 && site142(chgRep142, 3, 30)?.alloc === 1 && site142(chgRep142, 3, 37)?.alloc === 1,
    JSON.stringify(chgRep142 && { total: chgRep142.total, events: chgRep142.events, sites: chgRep142.sites.map((s) => `${s.line}:${s.col}=${s.alloc}`) }));
  const fLim142 = W142('lim.ming', [
    'use std.flag;',
    'fn main(args: Vec[Untrusted[str]]) with io {',
    '    let r = flag.parse(args, [], []);',
    '    match r { Ok(t) => { print("ok"); } Err(e) => { print(e); } }',
    '}',
    '',
  ].join('\n'));
  const limRuns142 = [
    runMing(['run', fLim142, '--max-alloc', '1', '--json', '--', 'foo', 'bar']),
    runMing(['run', fLim142, '--max-alloc', '1', '--json', '--tree', '--', 'foo', 'bar']),
  ];
  const limOk142 = limRuns142.every((r) => {
    let j = null; try { j = JSON.parse(r.stdout); } catch { /* 断言报错 */ }
    const d = j?.diagnostics?.[0];
    return r.code === 101 && !!j && j.ok === false && !!d && d.code === 'M4011'
      && d.line === 3 && d.col === 23 && d.message.includes('累计分配 2 超过上限 1');
  });
  check('v142.7:计费超限 --max-alloc 1:flag.parse(args, [], []) 计 positional 2 → M4011 exit 101,span = 调用点 3:23(VM 与 tree 消息/位置逐字一致)',
    limOk142, limRuns142.map((r) => `${r.code}:${JSON.stringify(r.stdout.slice(0, 160))}`).join(' | '));

  // ---- --strict-wasm:两种 helper 形态 + main(带 io)直调 ----
  const fStrictA142 = W142('strict_a.ming', [
    'use std.flag;',
    'fn probe(a: i64) -> i64 {',
    '    let r = flag.parse([std.unstr.mark("--v")], ["v"], []);',
    '    if r.is_err() { return a; }',
    '    return a + 1;',
    '}',
    'fn main() with io { print(str(probe(1))); }',
    '',
  ].join('\n'));
  const strictA142 = runMing(['run', fStrictA142, '--strict-wasm']);
  const plainA142 = runMing(['run', fStrictA142]);
  const plainATree142 = runMing(['run', fStrictA142, '--tree']);
  const plainANoWasm142 = runMing(['run', fStrictA142, '--no-wasm']);
  check('v142.8:--strict-wasm 形态 a(可资格数值签名 fn probe(i64)->i64 内含 flag.parse)→ emit 期非直接调用回落 exit 2、stderr 点名 probe;非 strict/tree/--no-wasm 正常一致(输出 2)',
    strictA142.code === 2 && strictA142.stderr.includes('strict-wasm:')
    && strictA142.stderr.includes('非直接调用') && strictA142.stderr.includes('probe')
    && plainA142.code === 0 && plainA142.stdout === '2\n'
    && plainATree142.code === 0 && plainATree142.stdout === '2\n'
    && plainANoWasm142.code === 0 && plainANoWasm142.stdout === '2\n',
    `strict=${strictA142.code}/${JSON.stringify(strictA142.stderr.slice(0, 140))} plain=${plainA142.code}:${JSON.stringify(plainA142.stdout)}`);
  const fStrictB142 = W142('strict_b.ming', [
    'use std.flag;',
    'fn probe_args(args: Vec[Untrusted[str]]) -> i64 {',
    '    match flag.parse(args, [], []) {',
    '        Ok(r) => { return 1; }',
    '        Err(e) => { return -1; }',
    '    }',
    '}',
    'fn main(args: Vec[Untrusted[str]]) with io { print(str(probe_args(args))); }',
    '',
  ].join('\n'));
  const strictB142 = runMing(['run', fStrictB142, '--strict-wasm', '--json']);
  let jB142 = null; try { jB142 = JSON.parse(strictB142.stdout); } catch { /* 断言报错 */ }
  check('v142.9:--strict-wasm 形态 b(shape 级不资格 fn probe_args(Vec[Untrusted[str]])->i64;嵌套 Untrusted 不在 wasm numOkElem)→ wasm_status:"none"、strict exit 0(不是回落),输出 1',
    strictB142.code === 0 && !!jB142 && jB142.ok === true && jB142.wasm_status === 'none' && jB142.stdout === '1\n',
    `code=${strictB142.code} status=${jB142?.wasm_status} out=${JSON.stringify(jB142?.stdout)} err=${JSON.stringify(strictB142.stderr.slice(0, 120))}`);
  const fStrictC142 = W142('strict_c.ming', [
    'use std.flag;',
    'fn main() with io {',
    '    let r = flag.parse([std.unstr.mark("--v")], ["v"], []);',
    '    print(str(r.is_ok()));',
    '}',
    '',
  ].join('\n'));
  const strictC142 = runMing(['run', fStrictC142, '--strict-wasm', '--json']);
  let jC142 = null; try { jC142 = JSON.parse(strictC142.stdout); } catch { /* 断言报错 */ }
  check('v142.10:main 带 io 直接调用 flag.parse:--strict-wasm exit 0、wasm_status:"none"(不因新函数报错),输出 true',
    strictC142.code === 0 && !!jC142 && jC142.ok === true && jC142.wasm_status === 'none' && jC142.stdout === 'true\n',
    `code=${strictC142.code} status=${jC142?.wasm_status} out=${JSON.stringify(jC142?.stdout)} err=${JSON.stringify(strictC142.stderr.slice(0, 120))}`);

  // ---- ming cc --emit-c:C1 fail-closed ----
  const ccSrc142 = [
    ['main', ['use std.flag;', 'fn main(args: Vec[Untrusted[str]]) with io {', '    let r = flag.parse(args, ["v"], []);', '    print("x");', '}', ''].join('\n')],
    ['helper', ['use std.flag;', 'fn probe(a: i64) -> i64 {', '    let r = flag.parse([std.unstr.mark("--v")], ["v"], []);', '    if r.is_err() { return a; }', '    return a + 1;', '}', 'fn main() with io { print(str(probe(1))); }', ''].join('\n')],
  ].map(([name, src]) => {
    const p = W142(`cc_${name}.ming`, src);
    const r = runMing(['cc', p, '--emit-c']);
    return `${name}:${r.code}:${r.stderr.includes('C1 不支持')}`;
  });
  check('v142.11:ming cc --emit-c 对 flag.parse(main 带 args 与数值 helper 两形态)均 exit 1 且 stderr 含 "C1 不支持"(不写 C 发射,fail-closed)',
    ccSrc142.every((s) => s.endsWith(':1:true')), ccSrc142.join(' | '));

  // ---- AOT:ming build + node dist/ming-app.mjs 带 argv 输出与 tree 一致 ----
  const proj142 = path.join(v142, 'aot');
  fs.mkdirSync(proj142, { recursive: true });
  fs.writeFileSync(path.join(proj142, 'ming.toml'), '[project]\nname = "t4aot"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
  const aotSrc142 = [
    'use std.flag;',
    '',
    'fn main(args: Vec[Untrusted[str]]) with io {',
    '    match flag.parse(args, ["verbose"], ["output"]) {',
    '        Ok(r) => {',
    '            let (flags, pos) = r;',
    '            print("F=" + str(flags.len()) + " P=" + str(pos.len()));',
    '            let ks = flags.keys();',
    '            for k in ks {',
    '                print(k);',
    '                match flags.get(k) {',
    '                    Some(v) => { print(v); }',
    '                    None => { print("NONE"); }',
    '                }',
    '            }',
    '            for p in pos { print(p); }',
    '        }',
    '        Err(e) => { print("ERR:" + e); }',
    '    }',
    '}',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(proj142, 'main.ming'), aotSrc142, 'utf8');
  const b142 = spawnT(process.execPath, [MING, 'build'], { cwd: proj142, timeout: 60000 });
  const dist142 = path.join(proj142, 'dist', 'ming-app.mjs');
  const aotArgs142 = ['--verbose', '--output=out', 'foo'];
  const rDist142 = (b142.code === 0 && fs.existsSync(dist142))
    ? spawnT(process.execPath, [dist142, ...aotArgs142], { cwd: proj142, timeout: 60000 })
    : { code: -1, stdout: '', stderr: (b142.stderr ?? '') + '(build failed)' };
  const aotTree142 = runMing(['run', path.join(proj142, 'main.ming'), '--', ...aotArgs142]);
  const aotWant142 = 'F=2 P=1\nverbose\ntrue\noutput\nout\nfoo\n';
  check('v142.12:AOT:ming build 成功 + node dist/ming-app.mjs 带 argv(--verbose --output=out foo)输出与 tree 逐字一致(flag.parse 纯函数走 VM callStd 落产物)',
    b142.code === 0 && rDist142.code === 0 && rDist142.stdout === aotWant142
    && aotTree142.code === 0 && aotTree142.stdout === aotWant142,
    `build=${b142.code}/${JSON.stringify(b142.stderr.slice(0, 120))} dist=${rDist142.code}:${JSON.stringify(rDist142.stdout)} tree=${aotTree142.code}:${JSON.stringify(aotTree142.stdout)}`);

  // ---- api/explain:签名(无 override)/effects/panics/cost ----
  const { STD_META: SMT142 } = await import('../src/stdmeta.js');
  const sig142 = 'fn parse(a: Vec[Untrusted[str]], b: Vec[str], c: Vec[str]) -> Result[(Map[str, Untrusted[str]], Vec[Untrusted[str]]), str]';
  const a142 = runMing(['api', 'std.flag', '--json']);
  let jA142 = null; try { jA142 = JSON.parse(a142.stdout); } catch { /* 断言报错 */ }
  const fns142 = (jA142 && Array.isArray(jA142.functions)) ? jA142.functions : [];
  const fnParse142 = fns142.find((x) => x.name === 'parse');
  const metaParse142 = SMT142.flag?.parse;
  check('v142.13:ming api std.flag:1 函数 parse 签名(常规渲染,Map[str, Untrusted[str]] 元组返回)/effects [](纯函数)/panics "M4001(非法 spec), M4011(内存配额)"/cost 与 STD_META 一致',
    a142.code === 0 && !!jA142 && jA142.ok === true && jA142.module === 'std.flag' && fns142.length === 1
    && !!fnParse142 && fnParse142.signature === sig142
    && Array.isArray(fnParse142.effects) && fnParse142.effects.length === 0
    && !!metaParse142 && fnParse142.panics === metaParse142.panics && fnParse142.cost === metaParse142.cost
    && fnParse142.panics === 'M4001(非法 spec), M4011(内存配额)',
    JSON.stringify(jA142).slice(0, 500));
  const fExp142 = W142('explain.ming', [
    'use std.flag;',
    'fn main(args: Vec[Untrusted[str]]) with io {',
    '    let r = flag.parse(args, ["v"], []);',
    '    print("x");',
    '}',
    '',
  ].join('\n'));
  const expR142 = runMing(['explain', `${fExp142}:3`, '--json']);
  let jExp142 = null; try { jExp142 = JSON.parse(expR142.stdout); } catch { /* 断言报错 */ }
  check('v142.14:ming explain --json 对 flag.parse 调用点命中 kind=std/callee std.flag.parse/常规签名/effects []/panics/cost',
    expR142.code === 0 && !!jExp142 && jExp142.ok === true && jExp142.found === true && jExp142.kind === 'std'
    && jExp142.callee === 'std.flag.parse' && jExp142.signature === sig142
    && Array.isArray(jExp142.effects) && jExp142.effects.length === 0
    && jExp142.panics === 'M4001(非法 spec), M4011(内存配额)'
    && jExp142.cost === 'O(总字符数 + 输出条目数)',
    JSON.stringify(jExp142).slice(0, 400));

  // ---- 实参不可变(§6.7):args/规格 Vec 成功与失败路径不变 ----
  const fImm142 = W142('imm.ming', [
    'use std.flag;',
    'fn main(args: Vec[Untrusted[str]]) with io {',
    '    let a0 = std.unstr.sanitize_cli_path(args[0]).unwrap();',
    '    let a1 = std.unstr.sanitize_cli_path(args[1]).unwrap();',
    '    let a2 = std.unstr.sanitize_cli_path(args[2]).unwrap();',
    '    let alen = args.len();',
    '    let bools: Vec[str] = ["v"];',
    '    let values: Vec[str] = ["o"];',
    '    let b0 = bools[0];',
    '    let v0 = values[0];',
    '    let _r1 = flag.parse(args, bools, values);',
    '    let _r2 = flag.parse(args, bools, values);',
    '    let _r3 = flag.parse(args, bools, []);',
    '    let _r4 = flag.parse(args, [], values);',
    '    let a0b = std.unstr.sanitize_cli_path(args[0]).unwrap();',
    '    let a1b = std.unstr.sanitize_cli_path(args[1]).unwrap();',
    '    let a2b = std.unstr.sanitize_cli_path(args[2]).unwrap();',
    '    print(str(args.len() == alen) + "," + str(a0 == a0b) + "," + str(a1 == a1b) + "," + str(a2 == a2b));',
    '    print(str(bools.len() == 1) + "," + str(values.len() == 1) + "," + str(bools[0] == b0) + "," + str(values[0] == v0));',
    '}',
    '',
  ].join('\n'));
  const immRuns142 = run3argv142(fImm142, ['--v', '--o=x', 'foo']);
  check('v142.15:实参不可变(§6.7):args(Vec[Untrusted[str]]) 与 bools/values(Vec[str]) 经 flag.parse 成功(两轮)与失败路径(未声明 --o=x / 未声明 --v)后长度/内容/元素不变(tree/VM/--no-wasm)',
    same3_142(immRuns142, 'true,true,true,true\ntrue,true,true,true\n'), fmt3_142(immRuns142));

  // ---- 运行时污标记直接断言(进程内 Interp.callStd;Map 插入序 + argv 污值复用) ----
  const { Interp: I142, V: V142, taintStr: ts142 } = await import('../src/interp.js');
  const it142 = new I142({ entry: {} }, {});
  const tstr142 = (s) => ts142(V142.str(s));
  const argsV142 = V142.vec([tstr142('--verbose'), tstr142('--output'), tstr142('SECRET'), tstr142('pos')]);
  const boolsV142 = V142.vec([V142.str('verbose')]);
  const valuesV142 = V142.vec([V142.str('output')]);
  const argsSnap142 = argsV142.a.map((x) => ({ v: x.v, taint: x.__taint }));
  const flagsRes142 = it142.callStd('flag', 'parse', [argsV142, boolsV142, valuesV142], null);
  const flagsTup142 = (flagsRes142 && flagsRes142.tag === 'Ok') ? flagsRes142.vals[0] : null;
  const fmap142 = flagsTup142 ? flagsTup142.a[0].m : null;
  const fpos142 = flagsTup142 ? flagsTup142.a[1].a : null;
  const keysOrder142 = fmap142 ? [...fmap142.keys()].join(',') : '';
  const verboseVal142 = fmap142 ? fmap142.get('verbose') : null;
  const outputVal142 = fmap142 ? fmap142.get('output') : null;
  const eqArgs142 = argsV142.a.length === argsSnap142.length
    && argsV142.a.every((x, i) => x.v === argsSnap142[i].v && !!x.__taint === !!argsSnap142[i].taint);
  const eqArgsT142 = V142.vec([tstr142('--output=VAL')]);
  const eqRes142 = it142.callStd('flag', 'parse', [eqArgsT142, V142.vec([]), V142.vec([V142.str('output')])], null);
  const eqVal142 = (eqRes142 && eqRes142.tag === 'Ok') ? eqRes142.vals[0].a[0].m.get('output') : null;
  check('v142.16:运行时污值(进程内 Interp.callStd 直接断言):tainted argv 的 value(--output 取下一 token)与 positional 复用原污 str(__taint===true)、bool 合成值 "true" 也统一 __taint===true、Map 插入序保持 verbose,output;--output=VAL 的切片值也保污(taintStr 派生);args 实参调用前后不变',
    !!flagsTup142 && keysOrder142 === 'verbose,output'
    && verboseVal142 && verboseVal142.v === 'true' && verboseVal142.__taint === true
    && outputVal142 && outputVal142.v === 'SECRET' && outputVal142.__taint === true
    && fpos142 && fpos142.length === 1 && fpos142[0].v === 'pos' && fpos142[0].__taint === true
    && eqArgs142
    && eqVal142 && eqVal142.v === 'VAL' && eqVal142.__taint === true,
    `keys=${keysOrder142} verbose=${JSON.stringify(verboseVal142 && { v: verboseVal142.v, taint: verboseVal142.__taint })} output=${JSON.stringify(outputVal142 && { v: outputVal142.v, taint: outputVal142.__taint })} pos=${JSON.stringify(fpos142 && { v: fpos142[0]?.v, taint: fpos142[0]?.__taint })} eq=${eqArgs142} eqVal=${JSON.stringify(eqVal142 && { v: eqVal142.v, taint: eqVal142.__taint })}`);

  // ---- 既有诊断码:arity M3005 / 类型 M3002 ----
  const errFiles142 = [
    ['arity', ['use std.flag;', 'fn main(args: Vec[Untrusted[str]]) with io {', '    let _r = flag.parse(args);', '}', ''].join('\n'), 'M3005'],
    ['type1', ['use std.flag;', 'fn main(args: Vec[Untrusted[str]]) with io {', '    let _r = flag.parse(args, ["v"], [1]);', '}', ''].join('\n'), 'M3002'],
    ['type2', ['use std.flag;', 'fn main(args: Vec[Untrusted[str]]) with io {', '    let _r = flag.parse([1], [], []);', '}', ''].join('\n'), 'M3002'],
  ].map(([name, src, code]) => {
    const p = W142(`err_${name}.ming`, src);
    const r = runMing(['check', p]);
    return `${name}:${r.code}:${r.stderr.includes(code)}`;
  });
  check('v142.17:flag 既有诊断码:arity 错 M3005、参数类型错 M3002(不新增码)',
    errFiles142.every((s) => s.endsWith(':1:true')), errFiles142.join(' | '));

  // ---- 运行时污标记回归(行为):bool/value/positional 的 to_bytes 字节元素必须是 i64 标签 ----
  // 旧实现 bool 合成值未打标 → to_bytes 产出 u8 元素 → +200 运期 M4002;value/positional 复用
  // 真实 argv(运行期无 __taint)同样触发。修复后 parse 对所有输出统一 taintStr → 污域 i64。
  const fTaintBehavior142 = W142('taint_behavior.ming', [
    'use std.flag;',
    'fn main(args: Vec[Untrusted[str]]) with io {',
    '    match flag.parse(args, ["verbose"], ["output"]) {',
    '        Ok(r) => {',
    '            let (flags, pos) = r;',
    '            let b = flags.get("verbose").unwrap().to_bytes();',
    '            print(str(b[0] + 200 == 316));',
    '            let v = flags.get("output").unwrap();',
    '            let vb = v.to_bytes();',
    '            print(str(vb[0] + 200 == 311));',
    '            let p = pos[0];',
    '            let pb = p.to_bytes();',
    '            print(str(pb[0] + 200 == 302));',
    '        }',
    '        Err(e) => { print("ERR:" + e); }',
    '    }',
    '}',
    '',
  ].join('\n'));
  const taintBehaviorRuns142 = run3argv142(fTaintBehavior142, ['--verbose', '--output=out', 'foo']);
  check('v142.18:flag 输出运行时污标记不变量(行为回归):bool 合成值/value/positional 的 to_bytes 字节元素均为污域 i64 标签(116+200==316 / 111+200==311 / 102+200==302 不触发 u8 M4002);真实 main argv 运行时无 __taint 由 parse 统一打标;tree/VM/--no-wasm 逐字一致',
    same3_142(taintBehaviorRuns142, 'true\ntrue\ntrue\n') && taintBehaviorRuns142.every((r) => r.stderr === ''),
    fmt3_142(taintBehaviorRuns142));

  try { fs.rmSync(v142, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

