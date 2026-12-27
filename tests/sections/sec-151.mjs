// ===================== 151. ming check --contract-coverage(plan §30.1)=====================
secBegin('151');
{
  // 覆盖(无端口/无监听 → PAR_GROUPS 组3;全部夹具与缓存目录在本节 mkdtemp 目录内):
  //   v151.1 模块协议/常量/not_claimed/导出;v151.2 纯函数收集:跳过无体 FnDecl/extern、local 类、
  //     absPath 去重、moduleIdOf 复用(相对化/跨 cwd 保留绝对);
  //   v151.3–5 cov151.ming:JSON schema/summary/键序/complete:true、逐函数 kind/line/column/契约真值
  //     (impl 方法 method、本地函数 local、extern/host 不计入)、确定性文本块;
  //   v151.6–7 无旗标 JSON/文本逐字不变(无 contract_coverage 键/块),有旗标 additive;
  //   v151.8 零函数(struct+extern、空文件)→ functions=[]、percent null、文本 n/a;
  //   v151.9 语法错误 M2002 → complete:false+note 含原因/可能遗漏,仍列已加载 good;
  //   v151.10 M3022 未加载依赖与入口缺失 → complete:false+note;已加载/空函数如实;
  //   v151.11 诊断 error 仍 exit 1 且 JSON/文本仍输出 coverage;v151.12 --deny-warnings 语义不变;
  //   v151.13 目录模式 module 相对唯一/file 绝对;v151.14 多入口跨目录同名模块区分;
  //   v151.15 多入口共享模块去重(common.c 只计一次);v151.16 --proof-report/--no-cache/
  //     --warn-unproven-index 共存;v151.17 互斥(--verdict/--verdict-out/--proof-format/
  //     --proof-manifest/--watch)具名 exit 1、stdout 空、不写文件、先于 proof-format 取值校验;
  //   v151.18 非 check(run/version/无命令)具名 exit 1;v151.19 --help 增补;
  //   v151.20 缓存绕过(无 hit/miss、不建 .ming-cache/check);v151.21 普通 check 缓存仍 miss→hit;
  //   v151.22 JSON 确定性/无临时绝对路径/无时间戳。
  const D151 = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-sec151-'));
  const E0_151 = { MING_CHECK_CACHE: '0', MING_CHECK_CACHE_LOG: '0' };
  const E151c = { MING_CHECK_CACHE: '1', MING_CHECK_CACHE_LOG: '1' };
  const write151 = (rel, src) => { const p = path.join(D151, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, src, 'utf8'); return p; };
  const j151 = (s) => { try { return JSON.parse(s); } catch { return null; } };
  const logs151 = (s) => (s.match(/^\[check-cache\] (?:hit|miss)$/gm) || []);
  const run151 = (args, env = E0_151, opts = {}) => runMing(args, { cwd: D151, env, ...opts });
  const cc151 = await import('../src/contractcoverage.js');
  const mv151 = await import('../src/verdict.js');
  const strs151 = (o) => {
    const out = [];
    const go = (x) => {
      if (typeof x === 'string') out.push(x);
      else if (Array.isArray(x)) { for (const v of x) go(v); }
      else if (x && typeof x === 'object') { for (const v of Object.values(x)) go(v); }
    };
    go(o);
    return out;
  };

  const COV151 = [
    'trait T { fn m(self) -> i64; }',                          // 1
    'struct S { x: i64 }',                                     // 2
    '',                                                        // 3
    'impl T for S {',                                          // 4
    '    fn m(self) -> i64 ensures result >= 0 { self.x }',    // 5
    '}',                                                       // 6
    '',                                                        // 7
    'fn both(a: i64) -> i64 requires a >= 0 ensures result >= 0 { a }', // 8
    'fn reqonly(a: i64) -> i64 requires a >= 0 { a }',         // 9
    'fn none() -> i64 { 1 }',                                  // 10
    'fn withlocal(a: i64) -> i64 {',                           // 11
    '    fn f(b: i64) -> i64 requires b >= 0 { b }',           // 12
    '    f(a)',                                                // 13
    '}',                                                       // 14
    'extern "libx" fn ext(x: i64) -> i64;',                    // 15
    'host fn hostp(x: i64) -> i64;',                           // 16
    '',
  ].join('\n');
  const SYNTAX151 = 'fn good(a: i64) -> i64 requires a >= 0 { a }\nfn broken( -> i64 {\n';
  const ERR151 = 'fn main() -> i64 { let x: i64 = "oops"; x }\n';
  const WARN151 = 'fn main() -> i64 { let unused = 1; 0 }\n';
  write151('cov151.ming', COV151);
  write151('zero151.ming', 'struct E { x: i64 }\nextern "libx" fn only_ext(a: i64) -> i64;\n');
  write151('blank151.ming', '');
  write151('syntax151.ming', SYNTAX151);
  write151('missing151.ming', 'use nothere;\nfn main() -> i64 { 0 }\n');
  write151('err151.ming', ERR151);
  write151('warn151.ming', WARN151);
  write151('dm151/x/lib.ming', 'pub fn get(a: i64) -> i64 requires a >= 0 { a }\n');
  write151('dm151/y/lib.ming', 'pub fn get(a: i64) -> i64 requires a >= 0 { a }\n');
  write151('dm151/x/main.ming', 'use lib;\nfn main() -> i64 { lib.get(1) }\n');
  write151('dm151/y/main.ming', 'use lib;\nfn main() -> i64 { lib.get(1) }\n');
  write151('shared151/common.ming', 'pub fn c(a: i64) -> i64 requires a >= 0 { a }\n');
  write151('shared151/a.ming', 'use common;\npub fn fa(a: i64) -> i64 { common.c(a) }\n');
  write151('shared151/b.ming', 'use common;\npub fn fb(a: i64) -> i64 requires a >= 0 { a }\n');
  write151('shared151/main.ming', 'use a;\nuse b;\nfn main() -> i64 { a.fa(1) + b.fb(2) }\n');

  // ---- v151.1 模块协议:常量/静态诚实边界/导出 ----
  const nc151 = cc151.NOT_CLAIMED.join('|');
  check('v151.1:contract-coverage 模块协议:CONTRACT_COVERAGE_SCHEMA=ming-contract-coverage/1;NOT_CLAIMED 静态边界;纯函数导出齐全;verdict 导出 moduleIdOf',
    cc151.CONTRACT_COVERAGE_SCHEMA === 'ming-contract-coverage/1'
      && Array.isArray(cc151.NOT_CLAIMED) && cc151.NOT_CLAIMED.length >= 3 && cc151.NOT_CLAIMED.every((x) => typeof x === 'string')
      && ['不代表契约充分', '被证明', '运行时正确', 'extern', 'host', 'trait', '未加载'].every((k) => nc151.includes(k))
      && ['collectContractCoverage', 'buildContractCoverage', 'summarizeContractCoverage', 'serializeContractCoverage', 'renderContractCoverageText'].every((n) => typeof cc151[n] === 'function')
      && typeof mv151.moduleIdOf === 'function',
    JSON.stringify({ schema: cc151.CONTRACT_COVERAGE_SCHEMA, nc: cc151.NOT_CLAIMED?.length, version: typeof mv151.moduleIdOf }));

  // ---- v151.2 纯函数:合成 AST 跳过无体 FnDecl/extern、local 类、absPath 去重、moduleIdOf 复用 ----
  const mkSynFn151 = (name, line, col, local, req, ens, body) => ({
    nt: 'FnDecl', name, local, requires: req ? { expr: { nt: 'Lit' } } : null, ensures: ens ? { expr: { nt: 'Lit' } } : null,
    body, span: { line, col, file: 'syn.ming' },
  });
  const synMod151 = {
    absPath: path.join(D151, 'syn.ming'), file: 'syn.ming',
    program: { items: [
      mkSynFn151('bodyless', 1, 1, false, true, false, null),
      { nt: 'ExternFnDecl', name: 'ext', span: { line: 2, col: 1 } },
      { nt: 'Block', stmts: [mkSynFn151('loc', 3, 5, true, false, true, { nt: 'Block' })] },
    ] },
  };
  const synCov151 = cc151.collectContractCoverage([synMod151, synMod151, null, { absPath: 'x', file: 'x', program: null }], { cwd: D151 });
  const outside151 = path.resolve(ROOT, '..', 'outside-cov.ming');
  const outsideId151 = mv151.moduleIdOf(outside151, 'outside-cov.ming', ROOT);
  // moduleIdOf 沿用 verdict 现有行为(不改):cwd 内相对归一化;同盘 cwd 外为 ../ 相对路径,
  // 跨盘时 path.relative 返回绝对路径并保留(归一化分隔符)。此处按当前平台实际口径断言。
  const outsideRel151 = path.relative(ROOT, outside151) || path.basename(outside151);
  const outsideExp151 = outsideRel151.split(path.sep).join('/').replace(/\\/g, '/');
  check('v151.2:纯函数收集:无体 FnDecl/extern 不计入、local 类正确、按 absPath 去重;moduleIdOf 相对 cwd 归一(保留 verdict 既有口径,分隔符归一)',
    synCov151.schema === 'ming-contract-coverage/1' && synCov151.complete === true && synCov151.note === null
      && JSON.stringify(synCov151.summary) === JSON.stringify({ functions: 1, with_requires: 0, with_ensures: 1, with_both: 0, with_any: 1, without_any: 0, percent_with_any: 100 })
      && synCov151.functions.length === 1
      && JSON.stringify(synCov151.functions[0]) === JSON.stringify({ module: 'syn.ming', file: 'syn.ming', fn: 'loc', kind: 'local', line: 3, column: 5, requires: false, ensures: true, has_contract: true })
      && mv151.moduleIdOf(path.join(ROOT, 'sub', 'x.ming'), 'x.ming', ROOT) === 'sub/x.ming'
      && outsideId151 === outsideExp151
      && !outsideId151.includes('\\'),
    JSON.stringify({ syn: synCov151, out: outsideId151 }));

  // ---- v151.3 基本 JSON:schema/summary/键序/complete:true ----
  const covJb151 = run151(['check', 'cov151.ming', '--contract-coverage', '--json']);
  const covJ151 = j151(covJb151.stdout);
  const cov151 = covJ151?.contract_coverage;
  check('v151.3:cov151.ming --contract-coverage --json exit 0/stderr 空:contract_coverage additive 存在;schema/键序固定;summary(6/3/2/1/4/2/66.7);complete:true/note:null',
    covJb151.code === 0 && covJb151.stderr === '' && !!covJ151 && covJ151.ok === true
      && JSON.stringify(covJ151.diagnostics) === '[]'
      && JSON.stringify(Object.keys(covJ151)) === JSON.stringify(['ok', 'diagnostics', 'contract_coverage'])
      && !!cov151 && cov151.schema === 'ming-contract-coverage/1'
      && JSON.stringify(Object.keys(cov151)) === JSON.stringify(['schema', 'summary', 'functions', 'complete', 'note', 'not_claimed'])
      && JSON.stringify(Object.keys(cov151.summary)) === JSON.stringify(['functions', 'with_requires', 'with_ensures', 'with_both', 'with_any', 'without_any', 'percent_with_any'])
      && JSON.stringify(cov151.summary) === JSON.stringify({ functions: 6, with_requires: 3, with_ensures: 2, with_both: 1, with_any: 4, without_any: 2, percent_with_any: 66.7 })
      && cov151.complete === true && cov151.note === null
      && JSON.stringify(cov151.not_claimed) === JSON.stringify(cc151.NOT_CLAIMED)
      && covJb151.stdout === JSON.stringify(covJ151, null, 2) + '\n' && covJb151.stdout.endsWith('\n') && !covJb151.stdout.includes('\r'),
    JSON.stringify({ code: covJb151.code, summary: cov151?.summary, keys: cov151 ? Object.keys(cov151) : null, stderr: covJb151.stderr.slice(0, 100) }));

  // ---- v151.4 逐函数真值:method/top/local、行/列、requires/ensures/has_contract;extern/host 不计入 ----
  const fnJ151 = (name) => (cov151?.functions ?? []).find((f) => f.fn === name);
  const fnKeys151 = ['module', 'file', 'fn', 'kind', 'line', 'column', 'requires', 'ensures', 'has_contract'];
  const expFnOrder151 = ['m', 'both', 'reqonly', 'none', 'withlocal', 'f'];
  check('v151.4:函数记录:impl 方法=method(行5列5,ensures only)、both(行8列1,双契约)、reqonly(行9,requires only)、none(行10,无)、withlocal(行11)、本地 f=local(行12列5);排序 module,line,column,fn;extern/host/trait 无体不计入',
    Array.isArray(cov151?.functions) && cov151.functions.length === 6
      && JSON.stringify(cov151.functions.map((f) => f.fn)) === JSON.stringify(expFnOrder151)
      && cov151.functions.every((f) => JSON.stringify(Object.keys(f)) === JSON.stringify(fnKeys151))
      && cov151.functions.every((f) => f.module === 'cov151.ming' && f.file === 'cov151.ming' && f.kind !== 'extern' && f.kind !== 'host')
      && JSON.stringify(fnJ151('m')) === JSON.stringify({ module: 'cov151.ming', file: 'cov151.ming', fn: 'm', kind: 'method', line: 5, column: 5, requires: false, ensures: true, has_contract: true })
      && JSON.stringify(fnJ151('both')) === JSON.stringify({ module: 'cov151.ming', file: 'cov151.ming', fn: 'both', kind: 'top', line: 8, column: 1, requires: true, ensures: true, has_contract: true })
      && JSON.stringify(fnJ151('reqonly')) === JSON.stringify({ module: 'cov151.ming', file: 'cov151.ming', fn: 'reqonly', kind: 'top', line: 9, column: 1, requires: true, ensures: false, has_contract: true })
      && JSON.stringify(fnJ151('none')) === JSON.stringify({ module: 'cov151.ming', file: 'cov151.ming', fn: 'none', kind: 'top', line: 10, column: 1, requires: false, ensures: false, has_contract: false })
      && JSON.stringify(fnJ151('withlocal')) === JSON.stringify({ module: 'cov151.ming', file: 'cov151.ming', fn: 'withlocal', kind: 'top', line: 11, column: 1, requires: false, ensures: false, has_contract: false })
      && JSON.stringify(fnJ151('f')) === JSON.stringify({ module: 'cov151.ming', file: 'cov151.ming', fn: 'f', kind: 'local', line: 12, column: 5, requires: true, ensures: false, has_contract: true }),
    JSON.stringify(cov151?.functions));

  // ---- v151.5 文本块:固定摘要 + 每函数一行,确定性 ----
  const expText151 = [
    'contract-coverage: 函数 6, 有 requires 3, 有 ensures 2, 任一契约 4 (66.7%), 无契约 2',
    '  [method] cov151.ming:5 fn m: requires=no ensures=yes',
    '  [top] cov151.ming:8 fn both: requires=yes ensures=yes',
    '  [top] cov151.ming:9 fn reqonly: requires=yes ensures=no',
    '  [top] cov151.ming:10 fn none: requires=no ensures=no',
    '  [top] cov151.ming:11 fn withlocal: requires=no ensures=no',
    '  [local] cov151.ming:12 fn f: requires=yes ensures=no',
    '',
  ].join('\n');
  const covText151 = run151(['check', 'cov151.ming', '--contract-coverage']);
  const covText151b = run151(['check', 'cov151.ming', '--contract-coverage']);
  check('v151.5:文本模式输出确定性块(摘要+每函数 [kind] module:line fn name: requires=yes/no ensures=yes/no),按 module,line,column,fn 排序;stderr 空;两次逐字节相同',
    covText151.code === 0 && covText151.stderr === '' && covText151.stdout === expText151
      && covText151b.code === 0 && covText151b.stdout === covText151.stdout && covText151b.stderr === '',
    JSON.stringify({ code: covText151.code, out: covText151.stdout, err: covText151.stderr, eq: covText151.stdout === covText151b.stdout }));

  // ---- v151.6 无旗标 JSON 逐字不变;带旗标才 additive ----
  const plainJ151 = run151(['check', 'cov151.ming', '--json']);
  const plainJ151b = run151(['check', 'cov151.ming', '--json']);
  const plainJO151 = j151(plainJ151.stdout);
  check('v151.6:无旗标 --json 与基线逐字相同(两次相同、无 contract_coverage 键/文本);带旗标 JSON 合法且 schema/contract_coverage 键存在',
    plainJ151.code === 0 && plainJ151.stdout === plainJ151b.stdout && plainJ151.stderr === '' && plainJ151b.stderr === ''
      && !!plainJO151 && plainJO151.ok === true && !('contract_coverage' in plainJO151)
      && !plainJ151.stdout.includes('contract_coverage')
      && !!covJ151 && covJ151.contract_coverage?.schema === 'ming-contract-coverage/1',
    JSON.stringify({ eq: plainJ151.stdout === plainJ151b.stdout, has: plainJ151.stdout.includes('contract_coverage'), keys: plainJO151 ? Object.keys(plainJO151) : null }));

  // ---- v151.7 无旗标文本逐字不变;带旗标在既有输出后追加块 ----
  const plainText151 = run151(['check', 'cov151.ming']);
  const plainText151b = run151(['check', 'cov151.ming']);
  check('v151.7:无旗标文本与基线逐字相同(无 contract-coverage 块);带旗标文本仅追加确定性块(既有输出前缀不变)',
    plainText151.code === 0 && plainText151.stdout === '' && plainText151.stderr === ''
      && plainText151b.stdout === plainText151.stdout && plainText151b.stderr === plainText151.stderr
      && !plainText151.stdout.includes('contract-coverage')
      && covText151.stdout.startsWith(plainText151.stdout) && covText151.stdout.includes('contract-coverage:')
      && covText151.stdout.includes('fn both') && covText151.stdout.includes('fn m'),
    JSON.stringify({ plain: plainText151, withLen: covText151.stdout.length }));

  // ---- v151.8 零函数:struct+extern、空文件 → functions=[], percent null, 文本 n/a ----
  const zeroJb151 = run151(['check', 'zero151.ming', '--contract-coverage', '--json']);
  const zeroJ151 = j151(zeroJb151.stdout)?.contract_coverage;
  const zeroText151 = run151(['check', 'zero151.ming', '--contract-coverage']);
  const blankJb151 = run151(['check', 'blank151.ming', '--contract-coverage', '--json']);
  const blankJ151 = j151(blankJb151.stdout)?.contract_coverage;
  const zeroSum151 = { functions: 0, with_requires: 0, with_ensures: 0, with_both: 0, with_any: 0, without_any: 0, percent_with_any: null };
  check('v151.8:零函数(仅 struct+extern 或空文件):functions=[]、summary 全 0、percent_with_any=null、complete:true/note:null;文本显示 n/a 且无函数行',
    zeroJb151.code === 0 && zeroJb151.stderr === '' && !!zeroJ151
      && JSON.stringify(zeroJ151.summary) === JSON.stringify(zeroSum151)
      && Array.isArray(zeroJ151.functions) && zeroJ151.functions.length === 0
      && zeroJ151.complete === true && zeroJ151.note === null
      && zeroText151.code === 0 && zeroText151.stdout === 'contract-coverage: 函数 0, 有 requires 0, 有 ensures 0, 任一契约 0 (n/a), 无契约 0\n'
      && blankJb151.code === 0 && !!blankJ151
      && JSON.stringify(blankJ151.summary) === JSON.stringify(zeroSum151)
      && Array.isArray(blankJ151.functions) && blankJ151.functions.length === 0 && blankJ151.complete === true,
    JSON.stringify({ zero: zeroJ151 && { s: zeroJ151.summary, c: zeroJ151.complete }, text: zeroText151.stdout, blank: blankJ151 && { s: blankJ151.summary, c: blankJ151.complete, code: blankJb151.code } }));

  // ---- v151.9 语法错误:complete:false + note 含原因/可能遗漏;仍列已加载 good ----
  const synErrJb151 = run151(['check', 'syntax151.ming', '--contract-coverage', '--json']);
  const synErrJ151 = j151(synErrJb151.stdout);
  const synErrC151 = synErrJ151?.contract_coverage;
  check('v151.9:语法错误 M2002 → exit 1/ok:false,contract_coverage 仍在:complete:false、note 含词法/语法错误原因与「可能遗漏」,仍列出已加载的 good(requires only)',
    synErrJb151.code === 1 && synErrJ151?.ok === false
      && synErrJ151.diagnostics?.some((d) => d.code === 'M2002' && d.severity === 'error')
      && !!synErrC151 && synErrC151.complete === false
      && typeof synErrC151.note === 'string' && synErrC151.note.includes('M1xxx/M2xxx') && synErrC151.note.includes('语法错误') && synErrC151.note.includes('可能遗漏')
      && synErrC151.functions.length === 1 && synErrC151.functions[0].fn === 'good' && synErrC151.functions[0].module === 'syntax151.ming'
      && synErrC151.functions[0].requires === true && synErrC151.functions[0].ensures === false && synErrC151.functions[0].has_contract === true
      && JSON.stringify(synErrC151.summary) === JSON.stringify({ functions: 1, with_requires: 1, with_ensures: 0, with_both: 0, with_any: 1, without_any: 0, percent_with_any: 100 }),
    JSON.stringify({ code: synErrJb151.code, cov: synErrC151 && { c: synErrC151.complete, n: synErrC151.note, f: synErrC151.functions } }));

  // ---- v151.10 M3022 未加载依赖 / 入口缺失:complete:false + note;已加载函数仍统计/空函数如实 ----
  const miJb151 = run151(['check', 'missing151.ming', '--contract-coverage', '--json']);
  const miC151 = j151(miJb151.stdout)?.contract_coverage;
  const noEntryJb151 = run151(['check', 'nope151.ming', '--contract-coverage', '--json']);
  const noEntryJ151 = j151(noEntryJb151.stdout);
  const noEntryC151 = noEntryJ151?.contract_coverage;
  check('v151.10:M3022 未加载依赖与入口缺失:exit 1、complete:false、note 含 M3022 与「可能遗漏」;missing151 仍列 main(1 函数),缺失入口 functions=[]/percent null',
    miJb151.code === 1 && !!miC151 && miC151.complete === false
      && typeof miC151.note === 'string' && miC151.note.includes('M3022') && miC151.note.includes('可能遗漏')
      && miC151.functions.length === 1 && miC151.functions[0].fn === 'main' && miC151.functions[0].module === 'missing151.ming'
      && miC151.functions[0].requires === false && miC151.functions[0].ensures === false && miC151.functions[0].has_contract === false
      && JSON.stringify(miC151.summary) === JSON.stringify({ functions: 1, with_requires: 0, with_ensures: 0, with_both: 0, with_any: 0, without_any: 1, percent_with_any: 0 })
      && noEntryJb151.code === 1 && noEntryJ151?.ok === false
      && noEntryJ151.diagnostics?.some((d) => d.code === 'M3022')
      && !!noEntryC151 && noEntryC151.complete === false
      && typeof noEntryC151.note === 'string' && noEntryC151.note.includes('M3022') && noEntryC151.note.includes('可能遗漏')
      && Array.isArray(noEntryC151.functions) && noEntryC151.functions.length === 0
      && noEntryC151.summary.functions === 0 && noEntryC151.summary.percent_with_any === null,
    JSON.stringify({ mi: miC151 && { c: miC151.complete, note: miC151.note, s: miC151.summary }, noEntry: noEntryC151 && { c: noEntryC151.complete, note: noEntryC151.note, s: noEntryC151.summary } }));

  // ---- v151.11 诊断 error:退出码仍 1,JSON/文本仍输出 coverage ----
  const errCovJb151 = run151(['check', 'err151.ming', '--contract-coverage', '--json']);
  const errCovJ151 = j151(errCovJb151.stdout);
  const errCovText151 = run151(['check', 'err151.ming', '--contract-coverage']);
  check('v151.11:错误诊断(M3002)下退出码不变(exit 1/ok:false):--json 仍输出 contract_coverage(main 计入);文本模式 stdout 含 coverage 块、stderr 含 M3002',
    errCovJb151.code === 1 && errCovJ151?.ok === false
      && errCovJ151.diagnostics?.some((d) => d.code === 'M3002')
      && errCovJ151.contract_coverage?.schema === 'ming-contract-coverage/1'
      && errCovJ151.contract_coverage.functions.length === 1 && errCovJ151.contract_coverage.functions[0].fn === 'main'
      && errCovJ151.contract_coverage.complete === true
      && errCovText151.code === 1 && errCovText151.stdout.includes('contract-coverage:') && errCovText151.stdout.includes('fn main')
      && errCovText151.stderr.includes('M3002'),
    JSON.stringify({ j: [errCovJb151.code, errCovJ151?.diagnostics?.map((d) => d.code), errCovJ151?.contract_coverage?.summary], t: [errCovText151.code, errCovText151.stdout.slice(0, 120), errCovText151.stderr.slice(0, 100)] }));

  // ---- v151.12 --deny-warnings 允许同用且语义不变 ----
  const dwJb151 = run151(['check', 'warn151.ming', '--deny-warnings', '--contract-coverage', '--json']);
  const dwJ151 = j151(dwJb151.stdout);
  check('v151.12:--deny-warnings 与 --contract-coverage 同用允许;W3101 使 exit 1/ok:false/warnings=1,contract_coverage 仍输出且函数计入',
    dwJb151.code === 1 && dwJ151?.ok === false && dwJ151.warnings === 1
      && dwJ151.diagnostics?.some((d) => d.code === 'W3101' && d.severity === 'warning')
      && dwJ151.contract_coverage?.schema === 'ming-contract-coverage/1'
      && dwJ151.contract_coverage.functions.length === 1 && dwJ151.contract_coverage.functions[0].fn === 'main',
    JSON.stringify({ code: dwJb151.code, ok: dwJ151?.ok, warnings: dwJ151?.warnings, cov: dwJ151?.contract_coverage?.summary }));

  // ---- v151.13 目录模式:module 相对唯一、file 绝对(既有口径)、无临时路径泄漏到 module ----
  const dmJb151 = run151(['check', 'dm151', '--contract-coverage', '--json']);
  const dmJ151 = j151(dmJb151.stdout);
  const dmC151 = dmJ151?.contract_coverage;
  const dmMods151 = (dmC151?.functions ?? []).map((f) => f.module);
  const expDmMods151 = ['dm151/x/lib.ming', 'dm151/x/main.ming', 'dm151/y/lib.ming', 'dm151/y/main.ming'];
  check('v151.13:目录模式 check dm151:functions=4、module 唯一且相对(cwd 外无、无临时绝对路径)、file 为模块绝对路径(realpath 对应);complete:true',
    dmJb151.code === 0 && !!dmC151 && dmC151.complete === true
      && dmC151.functions.length === 4
      && JSON.stringify(dmMods151) === JSON.stringify(expDmMods151)
      && dmC151.functions.every((f) => typeof f.module === 'string' && !path.isAbsolute(f.module) && !f.module.includes(D151) && !f.module.includes(os.tmpdir()) && !f.module.includes('\\'))
      && !JSON.stringify(dmMods151).includes(JSON.stringify(D151).slice(1, -1))
      && dmC151.functions.every((f) => typeof f.file === 'string' && path.isAbsolute(f.file))
      && dmC151.functions.every((f) => {
        const rel = f.module.split('/').join(path.sep);
        return fs.realpathSync(f.file) === fs.realpathSync(path.join(path.resolve(D151), rel));
      }),
    JSON.stringify({ code: dmJb151.code, mods: dmMods151, files: (dmC151?.functions ?? []).map((f) => f.file), c: dmC151?.complete }));

  // ---- v151.14 多入口(非目录)跨目录同名模块:module 区分,file 保持展示路径 ----
  const dmMjb151 = run151(['check', 'dm151/x/main.ming', 'dm151/y/main.ming', '--contract-coverage', '--json']);
  const dmMC151 = j151(dmMjb151.stdout)?.contract_coverage;
  const dmMLibs151 = (dmMC151?.functions ?? []).filter((f) => f.fn === 'get');
  check('v151.14:多入口 dm151/x/main.ming+dm151/y/main.ming:跨目录同名 lib 的 module 区分(dm151/x/lib.ming vs dm151/y/lib.ming),file 同为 lib.ming;入口 main file 为给定展示路径;无绝对 module',
    dmMjb151.code === 0 && !!dmMC151 && dmMC151.complete === true
      && dmMC151.functions.length === 4
      && JSON.stringify(dmMC151.functions.map((f) => f.module)) === JSON.stringify(expDmMods151)
      && dmMLibs151.length === 2
      && JSON.stringify(dmMLibs151.map((f) => f.module).sort()) === JSON.stringify(['dm151/x/lib.ming', 'dm151/y/lib.ming'])
      && dmMLibs151.every((f) => f.file === 'lib.ming' && f.kind === 'top')
      && dmMC151.functions.filter((f) => f.fn === 'main').every((f) => f.file === f.module)
      && dmMC151.functions.every((f) => !path.isAbsolute(f.module) && !f.module.includes(D151)),
    JSON.stringify({ code: dmMjb151.code, fns: dmMC151?.functions }));

  // ---- v151.15 多入口共享模块去重:common 只计一次 ----
  const shJb151 = run151(['check', 'shared151/a.ming', 'shared151/b.ming', '--contract-coverage', '--json']);
  const shC151 = j151(shJb151.stdout)?.contract_coverage;
  const shCommon151 = (shC151?.functions ?? []).filter((f) => f.fn === 'c');
  check('v151.15:多入口共享模块去重(shared151/a+b 同载 common):common.c 只计一次,functions=3(fa/fb/c),module 唯一;summary 3/2/0/0/2/1/66.7',
    shJb151.code === 0 && !!shC151 && shC151.complete === true
      && shC151.functions.length === 3
      && JSON.stringify(shC151.functions.map((f) => f.fn)) === JSON.stringify(['fa', 'fb', 'c'])
      && JSON.stringify(shC151.functions.map((f) => f.module)) === JSON.stringify(['shared151/a.ming', 'shared151/b.ming', 'shared151/common.ming'])
      && shCommon151.length === 1 && shCommon151[0].module === 'shared151/common.ming' && shCommon151[0].requires === true && shCommon151[0].ensures === false
      && new Set(shC151.functions.map((f) => `${f.module}|${f.fn}`)).size === 3
      && JSON.stringify(shC151.summary) === JSON.stringify({ functions: 3, with_requires: 2, with_ensures: 0, with_both: 0, with_any: 2, without_any: 1, percent_with_any: 66.7 }),
    JSON.stringify({ code: shJb151.code, fns: shC151?.functions, sum: shC151?.summary }));

  // ---- v151.16 --proof-report --contract-coverage --json 共存(允许 --no-cache/--warn-unproven-index)----
  const prCovb151 = run151(['check', 'cov151.ming', '--proof-report', '--contract-coverage', '--json', '--no-cache', '--warn-unproven-index']);
  const prCov151 = j151(prCovb151.stdout);
  check('v151.16:--proof-report --contract-coverage --json 同用允许(附 --no-cache/--warn-unproven-index):exit 0,proofs 与 contract_coverage 两字段共存且可解析',
    prCovb151.code === 0 && prCovb151.stderr === '' && !!prCov151
      && typeof prCov151.proofs === 'object' && prCov151.proofs !== null
      && typeof prCov151.proofs.summary === 'object' && prCov151.proofs.summary !== null
      && prCov151.contract_coverage?.schema === 'ming-contract-coverage/1'
      && prCov151.contract_coverage.functions.length === 6
      && JSON.stringify(prCov151.contract_coverage.summary) === JSON.stringify(cov151.summary)
      && JSON.stringify(Object.keys(prCov151)) === JSON.stringify(['ok', 'diagnostics', 'proofs', 'contract_coverage']),
    JSON.stringify({ code: prCovb151.code, keys: prCov151 ? Object.keys(prCov151) : null, proofs: prCov151?.proofs?.summary }));

  // ---- v151.17 互斥全部具名 exit 1、stdout 空、不写文件;先于 proof-format 取值校验 ----
  const mx151 = [
    [['check', 'cov151.ming', '--contract-coverage', '--verdict'], ['--verdict']],
    [['check', 'cov151.ming', '--contract-coverage', '--verdict-out', path.join(D151, 'mx-v.json')], ['--verdict-out']],
    [['check', 'cov151.ming', '--contract-coverage', '--proof-format', 'smt-lib'], ['--proof-format']],
    [['check', 'cov151.ming', '--contract-coverage', '--proof-manifest', path.join(D151, 'mx-m.json')], ['--proof-manifest']],
    [['check', 'cov151.ming', '--contract-coverage', '--proof-format', 'smt-lib', '--proof-manifest', path.join(D151, 'mx-m.json')], ['--proof-format', '--proof-manifest']],
    [['check', 'cov151.ming', '--contract-coverage', '--watch'], ['--watch']],
    [['check', 'cov151.ming', '--json', '--contract-coverage', '--proof-format', 'smt-lib'], ['--proof-format']],
    [['check', 'cov151.ming', '--json', '--contract-coverage', '--watch'], ['--watch']],
    [['check', 'cov151.ming', '--contract-coverage', '--proof-format', 'bogus'], ['--proof-format']],
  ];
  const mxR151 = mx151.map(([a]) => run151(a, E0_151, { timeout: 15000 }));
  check('v151.17:互斥组合(--verdict/--verdict-out/--proof-format/--proof-manifest/--watch,含 --json 变体)全部具名 stderr exit 1、stdout 空、不写文件;互斥先于 proof-format 取值校验(bogus 报互斥而非"仅支持")',
    mxR151.every((r, i) => r.code === 1 && r.stdout === '' && r.stderr.includes('互斥') && r.stderr.includes('--contract-coverage')
      && mx151[i][1].every((tok) => r.stderr.includes(tok)))
      && mxR151[8].stderr.includes('互斥') && !mxR151[8].stderr.includes('仅支持')
      && !fs.existsSync(path.join(D151, 'mx-v.json')) && !fs.existsSync(path.join(D151, 'mx-m.json')),
    JSON.stringify(mxR151.map((r, i) => [i, r.code, r.stdout.length, r.stderr.slice(0, 120)])));

  // ---- v151.18 非 check(run/version/无命令)具名 exit 1 ----
  const ncRun151 = run151(['run', 'cov151.ming', '--contract-coverage']);
  const ncVer151 = run151(['version', '--contract-coverage']);
  const ncNone151 = run151(['--contract-coverage']);
  const ncRunJ151 = run151(['run', 'cov151.ming', '--json', '--contract-coverage']);
  check('v151.18:--contract-coverage 只用于 check:run/version 具名 exit 1(stderr 含命令与只用于 ming check),无命令报缺少 check 命令;含 --json 时 stdout 仍空',
    ncRun151.code === 1 && ncRun151.stdout === '' && ncRun151.stderr.includes('--contract-coverage 只用于 ming check') && ncRun151.stderr.includes('run 不支持 --contract-coverage')
      && ncVer151.code === 1 && ncVer151.stdout === '' && ncVer151.stderr.includes('--contract-coverage 只用于 ming check') && ncVer151.stderr.includes('version 不支持 --contract-coverage')
      && ncNone151.code === 1 && ncNone151.stdout === '' && ncNone151.stderr.includes('--contract-coverage 只用于 ming check') && ncNone151.stderr.includes('缺少 check 命令')
      && ncRunJ151.code === 1 && ncRunJ151.stdout === '',
    JSON.stringify([ncRun151, ncVer151, ncNone151, ncRunJ151].map((r) => [r.code, r.stdout.length, r.stderr.slice(0, 120)])));

  // ---- v151.19 --help 含旗标与说明 ----
  const help151 = run151(['--help']);
  check('v151.19:顶层 --help 的 check 行与说明含 --contract-coverage、schema 与 docs/contract-coverage.md',
    help151.code === 0
      && help151.stdout.split('\n').some((l) => l.includes('ming check') && l.includes('--contract-coverage'))
      && help151.stdout.includes('ming-contract-coverage/1') && help151.stdout.includes('docs/contract-coverage.md'),
    JSON.stringify({ code: help151.code, len: help151.stdout.length }));

  // ---- v151.20 缓存绕过:带旗标两次无 [check-cache] 日志、不建 .ming-cache/check ----
  fs.rmSync(path.join(D151, '.ming-cache'), { recursive: true, force: true });
  const cacheDir151 = path.join(D151, '.ming-cache', 'check');
  const ccCacheA151 = run151(['check', 'cov151.ming', '--json', '--contract-coverage'], E151c);
  const ccCacheB151 = run151(['check', 'cov151.ming', '--json', '--contract-coverage'], E151c);
  check('v151.20:含 --contract-coverage 自动绕过增量缓存:MING_CHECK_CACHE=1/MING_CHECK_CACHE_LOG=1 下两次无 [check-cache] 日志、不建 .ming-cache/check;两次 stdout 逐字节相同且含 contract_coverage',
    ccCacheA151.code === 0 && ccCacheB151.code === 0
      && ccCacheA151.stdout === ccCacheB151.stdout && ccCacheA151.stdout.includes('"contract_coverage"')
      && logs151(ccCacheA151.stderr).length === 0 && logs151(ccCacheB151.stderr).length === 0
      && !ccCacheA151.stderr.includes('[check-cache]') && !ccCacheB151.stderr.includes('[check-cache]')
      && !fs.existsSync(cacheDir151),
    JSON.stringify({ a: logs151(ccCacheA151.stderr), b: logs151(ccCacheB151.stderr), dir: fs.existsSync(cacheDir151) }));

  // ---- v151.21 普通 check 缓存行为零变化:随后 --json 首次 miss 建缓存、第二次 hit ----
  const pcA151 = run151(['check', 'cov151.ming', '--json'], E151c);
  const pcB151 = run151(['check', 'cov151.ming', '--json'], E151c);
  check('v151.21:普通 check 缓存行为零变化(紧随 coverage 调用后):--json 首次 miss 建缓存、第二次 hit,stdout 相同且不含 contract_coverage',
    pcA151.code === 0 && pcB151.code === 0
      && logs151(pcA151.stderr).join() === '[check-cache] miss' && logs151(pcB151.stderr).join() === '[check-cache] hit'
      && pcA151.stdout === pcB151.stdout && !pcA151.stdout.includes('contract_coverage')
      && fs.existsSync(cacheDir151) && fs.readdirSync(cacheDir151).filter((f) => f.endsWith('.json')).length === 1,
    JSON.stringify({ code: [pcA151.code, pcB151.code], logs: [logs151(pcA151.stderr), logs151(pcB151.stderr)], dir: fs.existsSync(cacheDir151) }));

  // ---- v151.22 JSON 确定性/无临时绝对路径/无时间戳 ----
  const det151a = run151(['check', 'cov151.ming', '--contract-coverage', '--json']);
  const det151b = run151(['check', 'cov151.ming', '--contract-coverage', '--json']);
  const det151J = j151(det151a.stdout);
  const detStrs151 = det151J ? strs151(det151J) : [];
  check('v151.22:同输入+同旗标两次 JSON 逐字相同;无时间戳/随机字段/绝对临时路径(os.tmpdir/D151/.tmp);LF 结尾无 CR;stderr 空',
    det151a.code === 0 && det151b.code === 0 && det151a.stdout === det151b.stdout && det151a.stderr === '' && det151b.stderr === ''
      && det151a.stdout.endsWith('\n') && !det151a.stdout.includes('\r')
      && !/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(det151a.stdout)
      && !!det151J && !Object.keys(det151J).some((k) => /time|date|nonce|random|uuid|seed/i.test(k))
      && !detStrs151.some((s) => s.includes(D151) || s.includes(os.tmpdir()) || s.includes('.tmp') || /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)),
    JSON.stringify({ eq: det151a.stdout === det151b.stdout, len: det151a.stdout.length, bad: detStrs151.filter((s) => s.includes(D151) || s.includes(os.tmpdir()) || s.includes('.tmp')) }));

  // ---- v151.23 文本顺序:--proof-report 证明报告之后才是 coverage 块 ----
  const prText151 = run151(['check', 'cov151.ming', '--proof-report', '--contract-coverage']);
  const idxProof151 = prText151.stdout.indexOf('cov151.ming:both: 契约摘要');
  const idxCovBlock151 = prText151.stdout.indexOf('contract-coverage:');
  check('v151.23:文本模式 --proof-report 同用:证明报告行在前、contract-coverage 块在后(既有输出后追加),退出码 0',
    prText151.code === 0 && prText151.stderr === ''
      && idxProof151 >= 0 && idxCovBlock151 > idxProof151
      && prText151.stdout.includes('  [top] cov151.ming:8 fn both: requires=yes ensures=yes\n'),
    JSON.stringify({ code: prText151.code, idxProof: idxProof151, idxCov: idxCovBlock151, out: prText151.stdout.slice(0, 220) }));

  // ---- v151.24 文本顺序(目录模式):coverage 块在逐文件汇总/总计之前 ----
  const dmText151 = run151(['check', 'dm151', '--contract-coverage']);
  const idxDmCov151 = dmText151.stdout.indexOf('contract-coverage:');
  const idxDmSum151 = dmText151.stdout.indexOf('已检查 4 个文件:');
  check('v151.24:目录模式文本顺序:先 coverage 块(含相对 module 行),再既有逐文件汇总与总计行,退出码 0',
    dmText151.code === 0 && dmText151.stderr === ''
      && idxDmCov151 >= 0 && idxDmSum151 > idxDmCov151
      && dmText151.stdout.includes('[top] dm151/x/lib.ming:1 fn get: requires=yes ensures=no')
      && dmText151.stdout.indexOf('  ') >= 0,
    JSON.stringify({ code: dmText151.code, idxCov: idxDmCov151, idxSum: idxDmSum151, tail: dmText151.stdout.slice(-260) }));

  try { fs.rmSync(D151, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

