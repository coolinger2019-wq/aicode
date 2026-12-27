// ===================== 134. plan §23 Wave 1 A1–A4:--deny-warnings / 目录 check·test / ming doctor ====================
secBegin('134');
{
  const v134 = fs.mkdtempSync(path.join(TMP, 'v134-'));
  const W = (rel, src) => { const p = path.join(v134, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, src, 'utf8'); return p; };
  const warnSrc = 'fn main() with io {\n    let x: i64 = 1;\n    print("hi");\n}\n'; // W3101 unused-variable,无 error
  const cleanSrc = 'fn main() with io {\n    print("ok");\n}\n';
  const badSrc = 'fn main() -> i64 {\n    let x: i64 = true;\n    return x;\n}\n'; // M3002

  // ---- A1:check --deny-warnings ----
  const warnF = W('warn.ming', warnSrc);
  const cleanF = W('clean.ming', cleanSrc);
  const r1a = runMing(['check', warnF]);
  const r1b = runMing(['check', warnF, '--deny-warnings']);
  check('v134.1:check 警告文件默认 exit 0(W3101 不阻断)', r1a.code === 0 && /W3101/.test(r1a.stderr), `code=${r1a.code} err=${r1a.stderr.slice(0, 200)}`);
  check('v134.2:check --deny-warnings 仅警告 → exit 1,stderr 含警告数提示', r1b.code === 1 && /W3101/.test(r1b.stderr) && /--deny-warnings/.test(r1b.stderr) && /1 条警告/.test(r1b.stderr), `code=${r1b.code} err=${r1b.stderr.slice(0, 300)}`);
  const r1c = runMing(['check', cleanF, '--deny-warnings']);
  check('v134.3:check 无警告文件带 --deny-warnings exit 0', r1c.code === 0 && r1c.stderr === '', `code=${r1c.code} err=${r1c.stderr.slice(0, 200)}`);
  const r1j = runMing(['check', warnF, '--deny-warnings', '--json']);
  let j1 = null; try { j1 = JSON.parse(r1j.stdout); } catch { /* 断言报错 */ }
  check('v134.4:check --deny-warnings --json:ok=false + deny_warnings/warnings + diagnostics 保留', r1j.code === 1 && !!j1 && j1.ok === false && j1.deny_warnings === true && j1.warnings === 1 && Array.isArray(j1.diagnostics) && j1.diagnostics[0].code === 'W3101', JSON.stringify(j1).slice(0, 300));
  const r1p = runMing(['check', warnF, '--json']);
  let j1p = null; try { j1p = JSON.parse(r1p.stdout); } catch { /* 断言报错 */ }
  check('v134.5:check 无 --deny-warnings 的 --json 结构不变(ok:true,无新字段)', r1p.code === 0 && !!j1p && j1p.ok === true && !('deny_warnings' in j1p) && !('warnings' in j1p) && j1p.diagnostics.length === 1 && JSON.stringify(Object.keys(j1p).sort()) === JSON.stringify(['diagnostics', 'ok']), JSON.stringify(j1p).slice(0, 200));

  // ---- A2:ming check <目录> ----
  const dirMixed = path.join(v134, 'proj-mixed');
  W('proj-mixed/good.ming', cleanSrc);
  W('proj-mixed/sub/bad.ming', badSrc);
  const r2a = runMing(['check', dirMixed]);
  check('v134.6:check 目录(合法+错误) exit 1,输出含两文件与汇总', r2a.code === 1 && r2a.stderr.includes('bad.ming') && r2a.stdout.includes('good.ming') && r2a.stdout.includes('bad.ming') && /已检查 2 个文件:1 个错误,0 个警告/.test(r2a.stdout), `code=${r2a.code} out=${r2a.stdout.slice(0, 300)} err=${r2a.stderr.slice(0, 300)}`);
  const dirGood = path.join(v134, 'proj-good');
  W('proj-good/a.ming', cleanSrc);
  W('proj-good/nested/b.ming', cleanSrc);
  const r2b = runMing(['check', dirGood]);
  check('v134.7:check 全合法目录 exit 0,汇总 2 文件 0 错误 0 警告', r2b.code === 0 && /已检查 2 个文件:0 个错误,0 个警告/.test(r2b.stdout) && r2b.stderr === '', `code=${r2b.code} out=${r2b.stdout.slice(0, 200)} err=${r2b.stderr.slice(0, 200)}`);
  const dirSkip = path.join(v134, 'proj-skip');
  W('proj-skip/ok.ming', cleanSrc);
  for (const d of ['.hidden', '_skip', 'testdata', 'node_modules', 'dist']) W(`proj-skip/${d}/bad.ming`, badSrc);
  const r2c = runMing(['check', dirSkip]);
  check('v134.8:check 目录跳过 .hidden/_skip/testdata/node_modules/dist', r2c.code === 0 && /已检查 1 个文件:0 个错误/.test(r2c.stdout) && !r2c.stderr.includes('bad.ming'), `code=${r2c.code} out=${r2c.stdout.slice(0, 200)} err=${r2c.stderr.slice(0, 200)}`);
  const r2j = runMing(['check', dirMixed, '--json']);
  let j2 = null; try { j2 = JSON.parse(r2j.stdout); } catch { /* 断言报错 */ }
  check('v134.9:check 目录 --json:文件/诊断兼容 + files/results/summary{files,errors,warnings}', r2j.code === 1 && !!j2 && j2.ok === false && Array.isArray(j2.diagnostics) && j2.diagnostics.some(d => d.code === 'M3002') && Array.isArray(j2.files) && j2.files.length === 2 && Array.isArray(j2.results) && j2.results.length === 2 && j2.summary && j2.summary.files === 2 && j2.summary.errors === 1 && j2.summary.warnings === 0, JSON.stringify(j2).slice(0, 300));
  const dirEmpty = path.join(v134, 'empty-dir');
  fs.mkdirSync(dirEmpty, { recursive: true });
  const r2d = runMing(['check', dirEmpty]);
  check('v134.10:check 空目录 exit 1 且具名「目录中未发现 .ming 文件」', r2d.code === 1 && /目录中未发现 \.ming 文件/.test(r2d.stderr), `code=${r2d.code} err=${r2d.stderr.slice(0, 200)}`);
  const r2e = runMing(['check', warnF, '--deny-warnings', '--json']);
  let j2e = null; try { j2e = JSON.parse(r2e.stdout); } catch { /* 断言报错 */ }
  check('v134.11:check 单文件 + --deny-warnings --json:ok=false 且无目录附加字段(files/summary 不出现)', r2e.code === 1 && !!j2e && j2e.ok === false && j2e.deny_warnings === true && !('files' in j2e) && !('summary' in j2e), JSON.stringify(j2e).slice(0, 200));

  // ---- A3:ming test <目录> ----
  const dirTest = path.join(v134, 'proj-test');
  W('proj-test/t-pass.ming', 'fn add(a: i64, b: i64) -> i64 { a + b }\ntest add_ok {\n    assert_eq(add(1, 2), 3);\n}\n');
  W('proj-test/sub/t-fail.ming', 'test bad_one {\n    assert_eq(1, 2);\n}\n');
  const r3a = runMing(['test', dirTest]);
  check('v134.12:ming test 目录(一过一败):exit 1 + 按文件汇总 + 总计 1 通过 1 失败', r3a.code === 1 && /1 通过,1 失败/.test(r3a.stdout) && /按文件:/.test(r3a.stdout) && r3a.stdout.includes('t-pass.ming') && r3a.stdout.includes('t-fail.ming') && r3a.stdout.includes('add_ok') && r3a.stdout.includes('bad_one'), `code=${r3a.code} out=${r3a.stdout.slice(0, 400)} err=${r3a.stderr.slice(0, 200)}`);
  const r3b = runMing(['test', dirTest, '--filter', 'add']);
  check('v134.13:ming test 目录 --filter add 生效:只跑 add_ok → exit 0、1 通过 0 失败(顺带修复空格形式 --filter)', r3b.code === 0 && /1 通过,0 失败/.test(r3b.stdout) && r3b.stdout.includes('add_ok') && !r3b.stdout.includes('bad_one'), `code=${r3b.code} out=${r3b.stdout.slice(0, 300)} err=${r3b.stderr.slice(0, 200)}`);
  const dirTestOk = path.join(v134, 'proj-test-ok');
  W('proj-test-ok/ok.ming', 'test ok_one {\n    assert(true);\n}\n');
  const r3c = runMing(['test', dirTestOk]);
  check('v134.14:ming test 全通过目录 exit 0', r3c.code === 0 && /1 通过,0 失败/.test(r3c.stdout), `code=${r3c.code} out=${r3c.stdout.slice(0, 200)}`);
  const dirNoTest = path.join(v134, 'proj-notest');
  W('proj-notest/lib.ming', 'fn f() -> i64 { 1 }\n');
  const r3d = runMing(['test', dirNoTest]);
  check('v134.15:ming test 目录无 test 块:exit 0 + 明确提示「未发现任何 test 块」', r3d.code === 0 && /未发现任何 test 块/.test(r3d.stderr) && /0 通过,0 失败/.test(r3d.stdout), `code=${r3d.code} out=${r3d.stdout.slice(0, 200)} err=${r3d.stderr.slice(0, 200)}`);
  const r3j = runMing(['test', dirTest, '--json']);
  let j3 = null; try { j3 = JSON.parse(r3j.stdout); } catch { /* 断言报错 */ }
  check('v134.16:ming test 目录 --json:ok=false/passed=1/failed=1 + summary/per_file', r3j.code === 1 && !!j3 && j3.ok === false && j3.passed === 1 && j3.failed === 1 && Array.isArray(j3.results) && j3.results.length === 2 && j3.summary && j3.summary.files === 2 && j3.summary.passed === 1 && j3.summary.failed === 1 && Array.isArray(j3.per_file) && j3.per_file.length === 2, JSON.stringify(j3).slice(0, 300));
  const warnTestF = W('warn-test.ming', 'fn main() with io {\n    let x: i64 = 1;\n    print("hi");\n}\n\ntest ok_w {\n    assert(true);\n}\n');
  const r1t = runMing(['test', warnTestF]);
  const r1td = runMing(['test', warnTestF, '--deny-warnings']);
  const r1tj = runMing(['test', warnTestF, '--deny-warnings', '--json']);
  let j1t = null; try { j1t = JSON.parse(r1tj.stdout); } catch { /* 断言报错 */ }
  check('v134.17:ming test 警告文件默认 exit 0;--deny-warnings → exit 1 + stderr 提示;--json ok=false/warnings=1', r1t.code === 0 && r1td.code === 1 && /--deny-warnings: 1 条警告/.test(r1td.stderr) && r1tj.code === 1 && !!j1t && j1t.ok === false && j1t.deny_warnings === true && j1t.warnings === 1 && j1t.passed === 1 && j1t.failed === 0, `plain=${r1t.code} deny=${r1td.code} err=${r1td.stderr.slice(0, 250)} json=${JSON.stringify(j1t).slice(0, 200)}`);

  // ---- A4:ming doctor ----
  const pkgVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const r4 = runMing(['doctor']);
  const r4j = runMing(['doctor', '--json']);
  let j4 = null; try { j4 = JSON.parse(r4j.stdout); } catch { /* 断言报错 */ }
  check('v134.18:ming doctor 输出结构(header/node/ming/core/wasm/结果行;退出码与 ✗ 数一致)',
    /Ming doctor —/.test(r4.stdout) && /✓ node/.test(r4.stdout) && /✓ ming/.test(r4.stdout)
    && /✓ core/.test(r4.stdout) && /✓ wasm/.test(r4.stdout) && /结果:\d+ ✓,\d+ ⚠,\d+ ✗/.test(r4.stdout)
    && !!j4 && r4.code === (j4.summary.fail === 0 ? 0 : 1)
    && r4j.code === (j4.summary.fail === 0 ? 0 : 1),
    `code=${r4.code}/${r4j.code} out=${r4.stdout.slice(0, 400)} err=${r4.stderr.slice(0, 200)}`);
  check('v134.19:ming doctor --json 结构:version 取自 package.json,checks[] 项齐备且状态合法,node/core/wasm=ok,summary 自洽',
    !!j4 && j4.version === pkgVersion && Array.isArray(j4.checks)
    && ['node', 'ming', 'core', 'wasm', 'cc', 'docs_check', 'manifest'].every(id => j4.checks.some(c => c.id === id && ['ok', 'warn', 'fail'].includes(c.status)))
    && ['node', 'core', 'wasm'].every(id => j4.checks.find(c => c.id === id)?.status === 'ok')
    && j4.summary && j4.summary.ok + j4.summary.warn + j4.summary.fail === j4.checks.length,
    JSON.stringify(j4).slice(0, 300));

  // ---- MAJOR 修复:目录模式诊断去重/归属(被 use 的模块不重复报、不记在导入者名下) ----
  const dirDup = path.join(v134, 'proj-dup');
  W('proj-dup/lib.ming', 'pub fn f() -> i64 {\n    let x: i64 = 1;\n    return 1;\n}\n'); // lib 1 条 W3101
  W('proj-dup/main.ming', 'use lib;\nfn main() -> i64 {\n    return lib.f();\n}\n');
  const rDup = runMing(['check', dirDup]);
  const wDup = (rDup.stderr.match(/W3101/g) || []).length;
  check('v134.20:check 目录去重/归属(被 use 模块 W3101 只输出 1 次;汇总 warnings=1;lib 记 1/main 记 0)',
    rDup.code === 0 && wDup === 1 && /已检查 2 个文件:0 个错误,1 个警告/.test(rDup.stdout)
    && /lib\.ming: 0 个错误,1 个警告/.test(rDup.stdout) && /main\.ming: 0 个错误,0 个警告/.test(rDup.stdout),
    `code=${rDup.code} w=${wDup} out=${rDup.stdout.slice(0, 300)} err=${rDup.stderr.slice(0, 200)}`);
  const rDupJ = runMing(['check', dirDup, '--json']);
  let jDup = null; try { jDup = JSON.parse(rDupJ.stdout); } catch { /* 断言报错 */ }
  check('v134.21:check 目录去重 JSON:diagnostics 恰 1 条 W3101,summary.warnings=1,results 归属正确(均绝对路径)',
    !!jDup && jDup.diagnostics.length === 1 && jDup.diagnostics[0].code === 'W3101' && jDup.summary.warnings === 1
    && jDup.results.find(r => r.file.endsWith('lib.ming'))?.warnings === 1
    && jDup.results.find(r => r.file.endsWith('main.ming'))?.warnings === 0
    && path.isAbsolute(jDup.diagnostics[0].file),
    JSON.stringify(jDup).slice(0, 400));
  const dirDupErr = path.join(v134, 'proj-dup-err');
  W('proj-dup-err/lib.ming', 'pub fn f() -> i64 {\n    let x: i64 = true;\n    return x;\n}\n'); // lib 1 条 M3002
  W('proj-dup-err/main.ming', 'use lib;\nfn main() -> i64 {\n    return lib.f();\n}\n');
  const rDupE = runMing(['check', dirDupErr, '--json']);
  let jDupE = null; try { jDupE = JSON.parse(rDupE.stdout); } catch { /* 断言报错 */ }
  check('v134.22:check 目录 error 去重/归属:diagnostics 1 条 M3002,summary.errors=1,main 不记 error',
    rDupE.code === 1 && !!jDupE && jDupE.diagnostics.filter(d => d.code === 'M3002').length === 1
    && jDupE.summary.errors === 1
    && jDupE.results.find(r => r.file.endsWith('lib.ming'))?.errors === 1
    && jDupE.results.find(r => r.file.endsWith('main.ming'))?.errors === 0,
    JSON.stringify(jDupE).slice(0, 400));
  const dirTestDup = path.join(v134, 'proj-test-dup');
  W('proj-test-dup/lib.ming', 'pub fn f() -> i64 {\n    let x: i64 = 1;\n    return 1;\n}\n');
  W('proj-test-dup/main.ming', 'use lib;\ntest t1 {\n    assert_eq(lib.f(), 1);\n}\n');
  const rTDt = runMing(['test', dirTestDup, '--deny-warnings']);
  const rTDj = runMing(['test', dirTestDup, '--json', '--deny-warnings']);
  let jTD = null; try { jTD = JSON.parse(rTDj.stdout); } catch { /* 断言报错 */ }
  const wTD = (rTDt.stderr.match(/W3101/g) || []).length;
  check('v134.23:test 目录去重/归属:stderr W3101 只 1 次;--deny-warnings warnings=1;per_file 记在 lib 名下(main=0)',
    rTDt.code === 1 && wTD === 1 && /--deny-warnings: 1 条警告/.test(rTDt.stderr)
    && rTDj.code === 1 && !!jTD && jTD.deny_warnings === true && jTD.warnings === 1 && jTD.summary.warnings === 1
    && jTD.per_file.find(p => p.file.endsWith('lib.ming'))?.warnings === 1
    && jTD.per_file.find(p => p.file.endsWith('main.ming'))?.warnings === 0,
    `code=${rTDt.code}/${rTDj.code} w=${wTD} json=${JSON.stringify(jTD).slice(0, 300)} err=${rTDt.stderr.slice(0, 200)}`);

  // ---- review 补缺口用例 ----
  const rFmiss = runMing(['test', dirTestOk, '--filter']);
  check('v134.24:test --filter 缺值报错(exit 1;错误信息「--filter 需要一个值」)',
    rFmiss.code === 1 && /--filter 需要一个值/.test(rFmiss.stderr), `code=${rFmiss.code} err=${rFmiss.stderr.slice(0, 200)}`);
  const rFeq = runMing(['test', dirTest, '--filter=add']);
  check('v134.25:test --filter=名 等号形式生效(只跑 add_ok → exit 0)',
    rFeq.code === 0 && /1 通过,0 失败/.test(rFeq.stdout) && rFeq.stdout.includes('add_ok') && !rFeq.stdout.includes('bad_one'),
    `code=${rFeq.code} out=${rFeq.stdout.slice(0, 250)} err=${rFeq.stderr.slice(0, 200)}`);
  const rFnm = runMing(['test', dirTestOk, '--filter', 'zzz']);
  check('v134.26:test 目录 --filter 无匹配:提示「无匹配 --filter」而非「未发现任何 test 块」',
    rFnm.code === 0 && /无匹配 --filter "zzz" 的 test/.test(rFnm.stderr) && !/未发现任何 test 块/.test(rFnm.stderr),
    `code=${rFnm.code} err=${rFnm.stderr.slice(0, 200)}`);
  const rMix = runMing(['check', cleanF, dirGood]);
  check('v134.27:check file+dir 混合输入:两文件+目录内 2 文件都检查(已检查 3 个文件 exit 0)',
    rMix.code === 0 && /已检查 3 个文件:0 个错误,0 个警告/.test(rMix.stdout),
    `code=${rMix.code} out=${rMix.stdout.slice(0, 250)} err=${rMix.stderr.slice(0, 200)}`);
  const rDedup = runMing(['check', dirGood, dirGood, path.join(dirGood, 'a.ming')]);
  check('v134.28:check 重复目录/重复文件参数去重(已检查 2 个文件)',
    rDedup.code === 0 && /已检查 2 个文件:0 个错误,0 个警告/.test(rDedup.stdout),
    `code=${rDedup.code} out=${rDedup.stdout.slice(0, 250)} err=${rDedup.stderr.slice(0, 200)}`);
  const rMixEmpty = runMing(['check', cleanF, dirEmpty]);
  check('v134.29:check 有合法输入时空目录仅告警并照常检查(exit 0 + 忽略空目录提示)',
    rMixEmpty.code === 0 && /已检查 1 个文件:0 个错误/.test(rMixEmpty.stdout) && /忽略空目录/.test(rMixEmpty.stderr),
    `code=${rMixEmpty.code} out=${rMixEmpty.stdout.slice(0, 200)} err=${rMixEmpty.stderr.slice(0, 200)}`);
  const rEmptyJ = runMing(['check', dirEmpty, '--json']);
  let jEmpty = null; try { jEmpty = JSON.parse(rEmptyJ.stdout); } catch { /* 断言报错 */ }
  check('v134.30:check 空目录 --json:ok:false,error 具名,diagnostics:[] + files/summary/results 空',
    rEmptyJ.code === 1 && !!jEmpty && jEmpty.ok === false && typeof jEmpty.error === 'string'
    && Array.isArray(jEmpty.diagnostics) && jEmpty.diagnostics.length === 0
    && Array.isArray(jEmpty.files) && jEmpty.files.length === 0
    && jEmpty.summary && jEmpty.summary.files === 0 && Array.isArray(jEmpty.results) && jEmpty.results.length === 0,
    JSON.stringify(jEmpty).slice(0, 300));
  const rTE = runMing(['test', dirEmpty]);
  check('v134.31:test 空目录(文本):exit 1 + 具名提示(与 check 统一口径)',
    rTE.code === 1 && /test: 目录中未发现 \.ming 文件/.test(rTE.stderr),
    `code=${rTE.code} err=${rTE.stderr.slice(0, 200)}`);
  const rTEj = runMing(['test', dirEmpty, '--json']);
  let jTE = null; try { jTE = JSON.parse(rTEj.stdout); } catch { /* 断言报错 */ }
  check('v134.32:test 空目录 --json:ok:false,diagnostics:[],passed/failed=0,results:[],summary,per_file:[]',
    rTEj.code === 1 && !!jTE && jTE.ok === false && Array.isArray(jTE.diagnostics) && jTE.diagnostics.length === 0
    && jTE.passed === 0 && jTE.failed === 0 && Array.isArray(jTE.results) && jTE.results.length === 0
    && jTE.summary && jTE.summary.files === 0 && Array.isArray(jTE.per_file) && jTE.per_file.length === 0,
    JSON.stringify(jTE).slice(0, 300));
  const rTEjd = runMing(['test', dirEmpty, '--json', '--deny-warnings']);
  let jTEd = null; try { jTEd = JSON.parse(rTEjd.stdout); } catch { /* 断言报错 */ }
  check('v134.33:test 空目录 --json --deny-warnings 含 deny_warnings/warnings=0',
    rTEjd.code === 1 && !!jTEd && jTEd.deny_warnings === true && jTEd.warnings === 0,
    JSON.stringify(jTEd).slice(0, 200));
  const singleTestF = W('single-test.ming', 'test ok_s {\n    assert(true);\n}\n');
  const rSingleJ = runMing(['test', singleTestF, '--json']);
  let jSingle = null; try { jSingle = JSON.parse(rSingleJ.stdout); } catch { /* 断言报错 */ }
  check('v134.34:test 单文件无旗标 --json 结构不变(键恰为 failed/ok/passed/results)',
    rSingleJ.code === 0 && !!jSingle && JSON.stringify(Object.keys(jSingle).sort()) === JSON.stringify(['failed', 'ok', 'passed', 'results'])
    && jSingle.ok === true && jSingle.passed === 1 && jSingle.failed === 0,
    `code=${rSingleJ.code} json=${JSON.stringify(jSingle).slice(0, 200)}`);
  const ewF = W('ew.ming', 'fn main() with io {\n    let x: i64 = 1;\n    print("hi");\n    let y: i64 = true;\n    print(str(y));\n}\n');
  const rEW = runMing(['check', ewF, '--deny-warnings']);
  const rEWj = runMing(['check', ewF, '--deny-warnings', '--json']);
  let jEW = null; try { jEW = JSON.parse(rEWj.stdout); } catch { /* 断言报错 */ }
  check('v134.35:error+warning 并存 --deny-warnings:exit 1 + 提示;JSON ok:false/deny_warnings:true/warnings:1 且含 M3002+W3101',
    rEW.code === 1 && /--deny-warnings: 1 条警告导致失败/.test(rEW.stderr)
    && rEWj.code === 1 && !!jEW && jEW.ok === false && jEW.deny_warnings === true && jEW.warnings === 1
    && jEW.diagnostics.some(d => d.code === 'M3002') && jEW.diagnostics.some(d => d.code === 'W3101'),
    `code=${rEW.code} json=${JSON.stringify(jEW).slice(0, 300)} err=${rEW.stderr.slice(0, 250)}`);
  const rSWa = runMing(['check', warnF, '--strict-wasm', '--deny-warnings']);
  const rSWaj = runMing(['check', warnF, '--strict-wasm', '--deny-warnings', '--json']);
  let jSWa = null; try { jSWa = JSON.parse(rSWaj.stdout); } catch { /* 断言报错 */ }
  check('v134.36:--deny-warnings --strict-wasm 非回落(wasm_status=none):exit 1(warnings),JSON ok:false/deny_warnings:true/wasm_status=none',
    rSWa.code === 1 && /--deny-warnings: 1 条警告/.test(rSWa.stderr)
    && !!jSWa && jSWa.ok === false && jSWa.deny_warnings === true && jSWa.wasm_status === 'none',
    `code=${rSWa.code} json=${JSON.stringify(jSWa).slice(0, 250)} err=${rSWa.stderr.slice(0, 200)}`);
  const fbWarnF = W('fb-warn.ming', 'fn g(v: Vec[i64]) -> i64 {\n    let msg = "need";\n    let z: i64 = 1;\n    return v.get(0).expect(msg);\n}\nfn main() with io {\n    print(str(g([1, 2])));\n}\n');
  const rSWf = runMing(['check', fbWarnF, '--strict-wasm', '--deny-warnings']);
  check('v134.37:--deny-warnings --strict-wasm 回落语料:strict fallback exit 2 优先,stderr 含 strict-wasm 原因与 --deny-warnings 提示',
    rSWf.code === 2 && /strict-wasm:/.test(rSWf.stderr) && /--deny-warnings: 1 条警告/.test(rSWf.stderr),
    `code=${rSWf.code} err=${rSWf.stderr.slice(0, 300)}`);
  const rDarg = runMing(['doctor', 'extraarg']);
  const rDflag = runMing(['doctor', '--foo']);
  const rDhost = runMing(['doctor', '--host', 'x']);
  const rDmix = runMing(['doctor', 'extraarg', '--foo', '--host', 'x']);
  check('v134.38:doctor 参数纪律:位置参数/未知旗标/--host/混合 均具名拒绝 exit 1',
    rDarg.code === 1 && /不接受位置参数/.test(rDarg.stderr)
    && rDflag.code === 1 && /不识别旗标:--foo/.test(rDflag.stderr)
    && rDhost.code === 1 && /--host 只用于 ming run/.test(rDhost.stderr)
    && rDmix.code === 1 && /--host 只用于 ming run/.test(rDmix.stderr),
    `arg=${rDarg.code}:${rDarg.stderr.slice(0, 80)} flag=${rDflag.code}:${rDflag.stderr.slice(0, 80)} host=${rDhost.code}:${rDhost.stderr.slice(0, 80)} mix=${rDmix.code}:${rDmix.stderr.slice(0, 80)}`);
  const dtNoToml = path.join(v134, 'doctor-notoml');
  fs.mkdirSync(dtNoToml, { recursive: true });
  const rDnt = runMing(['doctor'], { cwd: dtNoToml });
  check('v134.39:doctor 无 ming.toml 目录:exit 0(依赖 docs_check 通过)+ ⚠ manifest 提示',
    rDnt.code === 0 && /⚠ manifest/.test(rDnt.stdout) && /当前目录无 ming\.toml/.test(rDnt.stdout),
    `code=${rDnt.code} out=${rDnt.stdout.slice(0, 300)} err=${rDnt.stderr.slice(0, 150)}`);
  const dBad = path.join(v134, 'doctor-badtoml');
  W('doctor-badtoml/ming.toml', '[project\nname = "x"\n');
  const rDbad = runMing(['doctor'], { cwd: dBad });
  check('v134.40:doctor 坏 ming.toml 目录:✗ manifest + exit 1',
    rDbad.code === 1 && /✗ manifest/.test(rDbad.stdout) && /ming\.toml 解析错误/.test(rDbad.stdout),
    `code=${rDbad.code} out=${rDbad.stdout.slice(0, 300)} err=${rDbad.stderr.slice(0, 150)}`);

  fs.rmSync(v134, { recursive: true, force: true });
}

