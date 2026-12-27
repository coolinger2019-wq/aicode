// ===================== 136. plan §23 Wave 1 A7:fmt 写前往返守卫(重解析 + token/注释流比对,不一致拒绝落盘) =====================
secBegin('136');
{
  const v136 = path.join(TMP, 'v136');
  fs.mkdirSync(v136, { recursive: true });
  const W136 = (name, src) => {
    const f = path.join(v136, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, src, 'utf8');
    return f;
  };

  // ---- 正常文件:fmt --check / --write 既有行为不变 + 幂等 ----
  const fGood = W136('good.ming', 'fn main() -> i64 {return 1;}\n');
  const rCheck1 = runMing(['fmt', fGood, '--check']);
  check('v136.1:正常文件 fmt --check 非规范 → exit 1 且提示"需要格式化"(既有行为不变)',
    rCheck1.code === 1 && rCheck1.stdout.includes('需要格式化'),
    `code=${rCheck1.code} out=${JSON.stringify(rCheck1.stdout.slice(0, 120))} err=${rCheck1.stderr.slice(0, 160)}`);
  const rWrite1 = runMing(['fmt', fGood, '--write']);
  const after1 = fs.readFileSync(fGood, 'utf8');
  check('v136.2:正常文件 fmt --write → exit 0、规范化落盘、回执"已格式化"',
    rWrite1.code === 0 && rWrite1.stdout.includes('已格式化')
    && after1 === 'fn main() -> i64 {\n    return 1;\n}\n',
    `code=${rWrite1.code} after=${JSON.stringify(after1)} out=${JSON.stringify(rWrite1.stdout.slice(0, 80))}`);
  const rCheck2 = runMing(['fmt', fGood, '--check']);
  const rWrite2 = runMing(['fmt', fGood, '--write']);
  const after2 = fs.readFileSync(fGood, 'utf8');
  check('v136.3:fmt --check 规范文件 exit 0"已是规范格式";二次 --write 幂等(逐字节不变)',
    rCheck2.code === 0 && rCheck2.stdout.includes('已是规范格式')
    && rWrite2.code === 0 && after2 === after1,
    `check=${rCheck2.code}:${JSON.stringify(rCheck2.stdout.slice(0, 80))} write2=${rWrite2.code} idem=${after2 === after1}`);

  // ---- 含块注释:守卫拒绝落盘(此前静默删注释 → 防回归) ----
  const blockSrc = '/* keep me */\nfn main() -> i64 { return 1; }\n';
  const fBlock = W136('block.ming', blockSrc);
  const rBw = runMing(['fmt', fBlock, '--write']);
  const afterBlock = fs.readFileSync(fBlock, 'utf8');
  check('v136.4:含块注释 fmt --write → exit 1、stderr 具名(块注释被丢弃)、文件逐字节不变(防回归:此前静默删)',
    rBw.code === 1 && /fmt 往返校验失败/.test(rBw.stderr) && /块注释/.test(rBw.stderr)
    && afterBlock === blockSrc,
    `code=${rBw.code} unchanged=${afterBlock === blockSrc} err=${rBw.stderr.slice(0, 220)}`);
  const rBc = runMing(['fmt', fBlock, '--check']);
  const rBd = runMing(['fmt', fBlock]);
  check('v136.5:含块注释 fmt --check / 无旗标 dry-run → exit 1、stderr 同名错误、stdout 不输出格式化结果',
    rBc.code === 1 && /fmt 往返校验失败/.test(rBc.stderr) && !rBc.stdout.includes('已是规范格式')
    && rBd.code === 1 && rBd.stdout === '' && /fmt 往返校验失败/.test(rBd.stderr),
    `check=${rBc.code}:${rBc.stderr.slice(0, 120)} dry=${rBd.code}:stdoutLen=${rBd.stdout.length}:${rBd.stderr.slice(0, 120)}`);

  // ---- 直接单测 verifyRoundTrip(正常 true;篡改 formatted 必抛 FmtError) ----
  const { verifyRoundTrip, formatProgram, FmtError } = await import('../src/fmt.js');
  const { parse } = await import('../src/parser.js');
  const srcGood = [
    'fn add(a: i64, b: i64) -> i64 { return a + b; }',
    '',
    '// top comment',
    'fn main() with io {',
    '  let x = add(1, 2);',
    '  print(str(x));',
    '}',
    '',
  ].join('\n');
  const p0 = parse('roundtrip.ming', srcGood);
  const formatted0 = formatProgram(p0.program.items, p0.comments);
  let normalOk = false;
  try { normalOk = verifyRoundTrip('roundtrip.ming', srcGood, formatted0) === true; } catch (e) { normalOk = false; }
  check('v136.6:verifyRoundTrip 正常程序(parse→formatProgram)返回 true',
    p0.diags.length === 0 && normalOk,
    `diags=${p0.diags.length} normalOk=${normalOk}`);
  const tamper = [
    ['删 token', formatted0.replace('return a + b;', 'return a + ;')],
    ['改标识符', formatted0.replace('add(1, 2)', 'adx(1, 2)')],
    ['改注释文本', formatted0.replace('// top comment', '// changed comment')],
    ['删注释', formatted0.replace('// top comment\n', '')],
  ];
  const tamperBad = [];
  for (const [name, bad] of tamper) {
    if (bad === formatted0) { tamperBad.push(name + ':变异未命中原串'); continue; }
    try { verifyRoundTrip('roundtrip.ming', srcGood, bad); tamperBad.push(name + ':未抛'); }
    catch (e) { if (!(e instanceof FmtError) || e.name !== 'FmtError') tamperBad.push(name + ':非FmtError:' + e?.name); }
  }
  check('v136.7:verifyRoundTrip 篡改(删 token/改标识符/改注释文本/删注释)全部抛 FmtError',
    tamperBad.length === 0, tamperBad.join(' | '));

  // ---- 多文件:好文件照常格式化、坏文件不动、exit 1 ----
  const fMultiGood = W136('multi_good.ming', 'fn main() -> i64 {return 3;}\n');
  const fMultiBad = W136('multi_bad.ming', blockSrc);
  const rMulti = runMing(['fmt', fMultiGood, fMultiBad, '--write']);
  const mg = fs.readFileSync(fMultiGood, 'utf8');
  const mb = fs.readFileSync(fMultiBad, 'utf8');
  check('v136.8:多文件一好一坏:好文件正常格式化、坏文件不动、exit 1、stderr 具名',
    rMulti.code === 1 && mg === 'fn main() -> i64 {\n    return 3;\n}\n' && mb === blockSrc
    && /块注释/.test(rMulti.stderr) && rMulti.stdout.includes('已格式化'),
    `code=${rMulti.code} good=${JSON.stringify(mg)} badUnchanged=${mb === blockSrc} err=${rMulti.stderr.slice(0, 160)}`);

  // ---- 字符串字面量里的 /* 与 // 不误判块注释 ----
  const trickySrc = 'fn main() with io {\n    print("http://x /* not a comment */");\n}\n';
  const fTricky = W136('tricky.ming', trickySrc);
  const rTricky = runMing(['fmt', fTricky, '--write']);
  const trickyAfter = fs.readFileSync(fTricky, 'utf8');
  check('v136.9:字符串字面量含 /* 与 // 不误判为块注释(fmt --write exit 0)',
    rTricky.code === 0 && trickyAfter.includes('"http://x /* not a comment */"'),
    `code=${rTricky.code} after=${JSON.stringify(trickyAfter.slice(0, 120))} err=${rTricky.stderr.slice(0, 160)}`);

  // ---- A7 审查修复 MAJOR-1:守卫必须无条件重解析 + 语义 AST 等价(不得 fail-open) ----
  {
    let threwTc = false;
    try { verifyRoundTrip('rt_tc.ming', 'fn main() -> i64 { return 1; }\n', 'fn main() -> i64 { return 1; , }\n'); }
    catch (e) { threwTc = e instanceof FmtError; }
    check('v136.10:【MAJOR-1】格式化结果含非法尾逗号(`{ return 1; , }`)→ FmtError(不再 fail-open)',
      threwTc, 'did not throw');
  }
  {
    let threwAs = false;
    try { verifyRoundTrip('rt_as.ming', 'fn f() -> str { return "ab"; }\n', 'fn f() -> str { return "a" "b"; }\n'); }
    catch (e) { threwAs = e instanceof FmtError; }
    check('v136.11:【MAJOR-1】asm 外相邻字符串(`"a" "b"`)→ FmtError(parse 诊断)',
      threwAs, 'did not throw');
  }
  {
    const srcBase = [
      'fn add(a: i64, b: i64) -> i64 { return a + b; }',
      '',
      '/// doc line',
      'fn main() with io {',
      '  let mut x = add(1, 2);',
      '  print(str(x));',
      '  let s = "v=\\{x}";',
      '  print(s);',
      '}',
      '',
    ].join('\n');
    const pBase = parse('rt_base.ming', srcBase);
    const fBase = formatProgram(pBase.program.items, pBase.comments);
    const mustThrow = (name, orig, bad) => {
      if (bad === orig) return name + ':变异未命中';
      try { verifyRoundTrip('rt_base.ming', orig, bad); return name + ':未抛'; }
      catch (e) { return (e instanceof FmtError) ? null : name + ':非FmtError:' + e?.name; }
    };
    const bads = [
      ['语句交换', srcBase, fBase.replace('    print(str(x));\n    let s = "v=\\{x}";', '    let s = "v=\\{x}";\n    print(str(x));')],
      ['let mut -> let', srcBase, fBase.replace('let mut x =', 'let x =')],
      ['let -> let mut', 'fn main() with io {\n  let x = 1;\n  print(str(x));\n}\n', 'fn main() with io {\n  let mut x = 1;\n  print(str(x));\n}\n'],
      ['效果变化', srcBase, fBase.replace('fn main() with io {', 'fn main() with io, time {')],
      ['requires 变化', 'fn f(n: i64) -> i64 requires n > 0 { return n; }\n', 'fn f(n: i64) -> i64 requires n > 1 { return n; }\n'],
      ['ensures 变化', 'fn f(n: i64) -> i64 ensures result > 0 { return n; }\n', 'fn f(n: i64) -> i64 ensures result > 1 { return n; }\n'],
      ['asm 模板文本变化', 'fn f() with asm { asm { "nop" } }\n', 'fn f() with asm { asm { "nop\\n" } }\n'],
      ['数字字面量变化', srcBase, fBase.replace('add(1, 2)', 'add(1, 3)')],
      ['字符串字面量变化', srcBase, fBase.replace('let s = "v=\\{x}";', 'let s = "w=\\{x}";')],
      ['插值变化', srcBase, fBase.replace('"v=\\{x}"', '"v=\\{x + 1}"')],
      ['doc 标记变化', srcBase, fBase.replace('/// doc line', '// doc line')],
      ['raw 字符串值变化', 'fn f() -> str { return r"\\d+"; }\n', 'fn f() -> str { return "\\\\e+"; }\n'],
    ];
    const badsOut = bads.map(([n, o, b]) => mustThrow(n, o, b)).filter(Boolean);
    check('v136.12:【MAJOR-1】直接 import 语义篡改全拒(语句交换/let mut/效果/requires/ensures/asm 模板/数字/字符串/插值/doc 标记/raw 值)',
      badsOut.length === 0, badsOut.join(' | '));
  }

  // ---- A7 审查修复 MAJOR-2:字符串插值表达式内的块注释不再被静默删除 ----
  {
    const interpBlockSrc = 'fn main() with io { print("v=\\{1 /* c */ + 2}"); }\n';
    const pIB = parse('rt_interp.ming', interpBlockSrc);
    const fIB = formatProgram(pIB.program.items, pIB.comments);
    let threwIB = false;
    try { verifyRoundTrip('rt_interp.ming', interpBlockSrc, fIB); }
    catch (e) { threwIB = e instanceof FmtError && /块注释/.test(e.message); }
    const fIBfile = W136('interp_block.ming', interpBlockSrc);
    const wIB = runMing(['fmt', fIBfile, '--write']);
    const afterIB = fs.readFileSync(fIBfile, 'utf8');
    check('v136.13:【MAJOR-2】插值内块注释 `"v=\\{1 /* c */ + 2}"`:verifyRoundTrip 抛 FmtError(块注释);fmt --write exit 1 且文件逐字节不变',
      threwIB && wIB.code === 1 && afterIB === interpBlockSrc && /块注释/.test(wIB.stderr),
      `verify=${threwIB} code=${wIB.code} unchanged=${afterIB === interpBlockSrc} err=${wIB.stderr.slice(0, 180)}`);
  }

  // ---- 已登记行为锚点:fmt 对 raw 前缀的规范化(r"..." → 普通字符串,运行时值不变)按 AST 语义等价放行 ----
  {
    const rawSrc = 'fn f() -> str { return r"\\d+"; }\n';
    const pRaw = parse('rt_raw.ming', rawSrc);
    const fRaw = formatProgram(pRaw.program.items, pRaw.comments);
    let rawOk = false;
    try { rawOk = verifyRoundTrip('rt_raw.ming', rawSrc, fRaw) === true; } catch { rawOk = false; }
  check('v136.14:fmt 既有行为锚定:raw 字符串 r"\\d+" 规范化为普通字符串(值不变),守卫按 AST 语义等价放行',
    fRaw.includes('"\\\\d+"') && !fRaw.includes('r"') && rawOk,
    `out=${JSON.stringify(fRaw)} rawOk=${rawOk}`);
  }

  // ---- A7 二轮复核:全源扫描器 raw 前缀 r" 的 token 边界(前字符不得为标识符字符) ----
  {
    const rA = 'fn main() -> i64 {\n    for"a\\"b" /* real */ in [1, 2] { }\n    return 0;\n}\n';
    const fA = W136('rbound_a.ming', rA);
    const wA = runMing(['fmt', fA, '--write']);
    const afterA = fs.readFileSync(fA, 'utf8');
    check('v136.15:【r" 边界 A】`for"a\\"b" /* real */` 的 r 不误判 raw:fmt --write exit 1、stderr 含块注释与 line:col、文件逐字节不变',
      wA.code === 1 && afterA === rA && /块注释/.test(wA.stderr) && /:2:15: error: fmt 失败/.test(wA.stderr),
      `code=${wA.code} unchanged=${afterA === rA} err=${wA.stderr.slice(0, 220)}`);
  }
  {
    const rB = 'fn main() -> i64 {\n    for"a\\"/*x*/" in [1, 2] { }\n    return 0;\n}\n';
    const fB = W136('rbound_b.ming', rB);
    const dB = runMing(['fmt', fB]);
    const wB = runMing(['fmt', fB, '--write']);
    const cB = runMing(['fmt', fB, '--check']);
    check('v136.16:【r" 边界 B】字符串内的 /*x*/ 不被误判块注释:fmt dry-run exit 0 无块注释报错;--write exit 0 后 --check exit 0',
      dB.code === 0 && !/块注释/.test(dB.stderr) && dB.stdout.includes('for "a\\"/*x*/"')
      && wB.code === 0 && !/块注释/.test(wB.stderr) && cB.code === 0,
      `dry=${dB.code}:${dB.stderr.slice(0, 140)} write=${wB.code} check=${cB.code}`);
  }

  fs.rmSync(v136, { recursive: true, force: true });
}

