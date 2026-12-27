secBegin('149');
{
  // plan §28.3(v1.27.0):ming check --verdict [--verdict-out <path>] 统一裁决/假设工件。
  // 模块协议 + CLI:JSON/schema/键、ok/error/strict-wasm、proof 同源、assumptions(stub/extern/
  // host/unsafe/asm)、确定性、--verdict-out 原子落盘与失败、互斥/参数错误、缓存绕过、--help。
  // 无端口/无监听 → PAR_GROUPS 组3;全部夹具与输出在独立临时目录(不写仓库树/缓存)。
  const D149 = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-sec149-'));
  const E0_149 = { MING_CHECK_CACHE: '0', MING_CHECK_CACHE_LOG: '0' };
  const E149c = (extra = {}) => ({ MING_CHECK_CACHE: '1', MING_CHECK_CACHE_LOG: '1', ...extra });
  const write149 = (rel, src) => { const p = path.join(D149, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, src, 'utf8'); return p; };
  const mkDir149 = (rel) => { const p = path.join(D149, rel); fs.mkdirSync(p, { recursive: true }); return p; };
  const j149 = (s) => { try { return JSON.parse(s); } catch { return null; } };
  const logs149 = (s) => (s.match(/^\[check-cache\] (?:hit|miss)$/gm) || []);
  const tmpLeft149 = (dir, needle) => fs.readdirSync(dir).filter((f) => f.includes(needle) && f.endsWith('.tmp'));
  const run149 = (args, env = E0_149) => runMing(args, { cwd: D149, env });
  const mv149 = await import('../src/verdict.js');
  const pkgVer149 = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

  const OK149 = [
    'fn add(a: i64, b: i64) -> i64 { a + b }',
    'fn main() -> i64 { add(1, 2) }',
    '',
  ].join('\n');
  const ERR149 = 'fn main() -> i64 { let x: i64 = "oops"; x }\n';
  const WARN149 = 'fn main() -> i64 { let unused = 1; 0 }\n';
  const FALLBACK149 = [
    'fn g(v: Vec[i64]) -> i64 { let msg = "need"; return v.get(0).expect(msg); }',
    'fn main() with io { print(str(g([1, 2]))); }',
    '',
  ].join('\n');
  const PROOF149 = [
    'fn get(buf: Vec[i64], i: i64) -> i64 requires i >= 0 && i < buf.len() { return buf[i]; }',
    'fn loose(buf: Vec[i64], n: i64) -> i64 requires n >= 0 && n <= buf.len() { return buf[n]; }',
    'fn main() -> i64 { get([1, 2], 1) + loose([1, 2], 1) }',
    '',
  ].join('\n');
  const PROOFBAD149 = [
    'fn bad(buf: Vec[i64], n: i64) -> i64 requires n >= 0 { return buf[buf.len()]; }',
    'fn main() -> i64 { bad([1], 0) }',
    '',
  ].join('\n');
  const ASSUME149 = [
    'extern "libdemo" fn ext_probe(a: i64, b: i64) -> i64;',
    'host fn host_probe(x: i64) -> i64;',
    'fn unsafe_probe() with unsafe {',
    '    unsafe {',
    '        let p = std.mem.alloc(1);',
    '        p.store(1u8);',
    '        std.mem.free(p);',
    '    }',
    '}',
    'fn asm_probe() with asm { asm { "nop" } }',
    'fn main() -> i64 { 0 }',
    '',
  ].join('\n');
  const STUBMING149 = 'extern "libdemo" fn ext_probe(a: i64, b: i64) -> i64;\nfn main() -> i64 { 0 }\n';
  const STUBTEXT149 = '// mingi 1\nfn ext_probe(a: i64, b: i64) -> i64\n';
  const FAKE149 = [
    '// extern "libx" fn fake_ext(a: i64) -> i64; unsafe { asm { "nop" } } host fn fake_host(x: i64) -> i64;',
    '/* extern fn block_fake() -> i64; unsafe { } asm { "nop" } host fn block_host(); */',
    'fn main() -> i64 {',
    '    let s = "extern fn fake_str() -> i64; unsafe { } asm { nop } host fn fake_host2();";',
    '    s.byte_len()',
    '}',
    '',
  ].join('\n');
  write149('ok.ming', OK149);
  write149('ok2.ming', 'fn main() -> i64 { 7 }\n');
  write149('err.ming', ERR149);
  write149('warn.ming', WARN149);
  write149('fallback.ming', FALLBACK149);
  write149('proof.ming', PROOF149);
  write149('proofbad.ming', PROOFBAD149);
  write149('assume.ming', ASSUME149);
  write149('stub.ming', STUBMING149);
  write149('stubs/api.mingi', STUBTEXT149);
  // ---- 审查回归夹具(M3022/部分入口失败、跨目录同名模块、假构造、覆盖守卫、项目/空目录)----
  write149('missing_import.ming', 'use nothere;\nfn main() -> i64 { 0 }\n');
  write149('use_dir.ming', 'use depdir;\nfn main() -> i64 { 0 }\n');
  mkDir149('depdir.ming'); // 目录冒充模块:use depdir → depdir.ming 是目录 → M3022
  write149('fake149.ming', FAKE149);
  write149('selfout149.ming', 'fn main() -> i64 { 42 }\n');
  write149('lib149.ming', 'pub fn f() -> i64 { 1 }\n');
  write149('use_lib149.ming', 'use lib149;\nfn main() -> i64 { lib149.f() }\n');
  mkDir149('emptydir149');
  write149('dm2/x/lib.ming', 'extern "libx" fn ext_same(a: i64) -> i64;\npub fn get(buf: Vec[i64], i: i64) -> i64 requires i >= 0 && i < buf.len() { return buf[i]; }\n');
  write149('dm2/y/lib.ming', 'extern "liby" fn ext_same(a: i64) -> i64;\npub fn get(buf: Vec[i64], i: i64) -> i64 requires i >= 0 && i < buf.len() { return buf[i]; }\n');
  write149('dm2/x/main.ming', 'use lib;\nfn main() -> i64 { lib.get([1, 2], 1) }\n');
  write149('dm2/y/main.ming', 'use lib;\nfn main() -> i64 { lib.get([1, 2], 1) }\n');
  write149('proj149/ming.toml', '[project]\nname = "p149"\nversion = "0.1.0"\nentry = "main.ming"\n');
  write149('proj149/main.ming', 'fn main() -> i64 { 5 }\n');
  write149('projbad149/ming.toml', '[project]\nname = "p"\nversion = "0.1.0"\nentry = "absent.ming"\n');
  write149('projbad2_149/ming.toml', 'name = "p"\n');

  // ---- 模块协议:常量/静态边界数组/纯构建与序列化导出 ----
  const ncJoin149 = mv149.NOT_CLAIMED.join('|');
  const nchkJoin149 = mv149.NOT_CHECKED.join('|');
  check('v149.1:verdict 模块协议:VERDICT_SCHEMA=ming-verdict/1;静态 NOT_CLAIMED/NOT_CHECKED 覆盖诚实边界;构建/序列化/原子写导出齐全',
    mv149.VERDICT_SCHEMA === 'ming-verdict/1'
      && Array.isArray(mv149.NOT_CLAIMED) && mv149.NOT_CLAIMED.length >= 6 && mv149.NOT_CLAIMED.every((x) => typeof x === 'string')
      && Array.isArray(mv149.NOT_CHECKED) && mv149.NOT_CHECKED.length >= 3 && mv149.NOT_CHECKED.every((x) => typeof x === 'string')
      && ['scanModules', 'collectObligations', 'buildProofSummary', 'buildAssumptions', 'buildEngines', 'buildVerdict', 'serializeVerdict', 'writeVerdictAtomic', 'normalizeDiagnostics'].every((n) => typeof mv149[n] === 'function')
      && ['终止', '资源', '功能正确', '内存安全', '外部实现', '硬件', 'QF_LIA'].every((k) => ncJoin149.includes(k))
      && ['wasm', 'C 后端', '运行结果', 'unsafe/asm'].every((k) => nchkJoin149.includes(k)),
    JSON.stringify({ schema: mv149.VERDICT_SCHEMA, nc: mv149.NOT_CLAIMED?.length, nchk: mv149.NOT_CHECKED?.length }));

  // ---- 基本形态:ok 文件 exit 0、schema/键序/单 JSON/LF ----
  const vok149b = run149(['check', 'ok.ming', '--verdict']);
  const vok149 = j149(vok149b.stdout);
  const topKeys149 = ['schema', 'tool', 'ok', 'exit_code', 'inputs', 'files', 'diagnostics', 'summary', 'obligations', 'proof_summary', 'not_collected', 'notes', 'assumptions', 'engines'];
  check('v149.2:ok 文件 --verdict exit 0:stdout 仅单个裁决 JSON(schema/tool/ok/exit_code/inputs/files/固定键序/LF 结尾);stderr 无诊断文本',
    vok149b.code === 0 && vok149b.stderr === '' && !!vok149
      && vok149.schema === 'ming-verdict/1' && JSON.stringify(vok149.tool) === JSON.stringify({ name: 'ming', version: pkgVer149 })
      && vok149.ok === true && vok149.exit_code === 0
      && JSON.stringify(vok149.inputs) === JSON.stringify(['ok.ming']) && JSON.stringify(vok149.files) === JSON.stringify(['ok.ming'])
      && JSON.stringify(Object.keys(vok149)) === JSON.stringify(topKeys149)
      && JSON.stringify(Object.keys(vok149.tool)) === JSON.stringify(['name', 'version'])
      && JSON.stringify(vok149.summary) === JSON.stringify({ files: 1, diagnostics: 0, errors: 0, warnings: 0 })
      && Array.isArray(vok149.diagnostics) && vok149.diagnostics.length === 0
      && vok149b.stdout === JSON.stringify(vok149, null, 2) + '\n'
      && vok149b.stdout.endsWith('\n') && !vok149b.stdout.includes('\r'),
    JSON.stringify({ code: vok149b.code, keys: vok149 ? Object.keys(vok149) : null, stderr: vok149b.stderr.slice(0, 100) }));

  // ---- 多输入:inputs/files 按命令行顺序 ----
  const vord149b = run149(['check', 'ok2.ming', 'ok.ming', '--verdict']);
  const vord149 = j149(vord149b.stdout);
  check('v149.3:多输入 --verdict:inputs/files 保持命令行顺序;summary 由实际数据计数(files=2/diagnostics=0)',
    vord149b.code === 0 && !!vord149 && JSON.stringify(vord149.inputs) === JSON.stringify(['ok2.ming', 'ok.ming'])
      && JSON.stringify(vord149.files) === JSON.stringify(['ok2.ming', 'ok.ming'])
      && JSON.stringify(vord149.summary) === JSON.stringify({ files: 2, diagnostics: 0, errors: 0, warnings: 0 })
      && vord149.ok === true && vord149.exit_code === 0,
    JSON.stringify({ code: vord149b.code, inputs: vord149?.inputs, files: vord149?.files, summary: vord149?.summary }));

  // ---- 诊断错误:exit 1/ok:false/exit_code:1;诊断字段与 check --json 同源 ----
  const verr149b = run149(['check', 'err.ming', '--verdict']);
  const verr149 = j149(verr149b.stdout);
  const verrCheck149 = j149(run149(['check', 'err.ming', '--json']).stdout);
  const vd0_149 = verr149?.diagnostics?.[0] ?? {};
  check('v149.4:诊断错误 --verdict exit 1/ok:false/exit_code:1;diagnostics 与 check --json 同源(code/severity/message/file/line/column);summary 计数一致',
    verr149b.code === 1 && verr149b.stderr === '' && !!verr149 && verr149.ok === false && verr149.exit_code === 1
      && verr149.diagnostics.length === 1 && vd0_149.code === 'M3002' && vd0_149.severity === 'error'
      && typeof vd0_149.message === 'string' && vd0_149.message.length > 0 && vd0_149.file === 'err.ming'
      && vd0_149.line === 1 && vd0_149.col === 20 && vd0_149.column === 20
      && !!verrCheck149 && verrCheck149.diagnostics?.[0]?.code === vd0_149.code && verrCheck149.diagnostics[0].message === vd0_149.message
      && verrCheck149.diagnostics[0].line === vd0_149.line && verrCheck149.diagnostics[0].col === vd0_149.col
      && JSON.stringify(verr149.summary) === JSON.stringify({ files: 1, diagnostics: 1, errors: 1, warnings: 0 }),
    JSON.stringify({ code: verr149b.code, d: vd0_149, summary: verr149?.summary }));

  // ---- --strict-wasm 回落:exit 2/ok:false/exit_code:2;wasm 状态与原因如实 ----
  const vfb149b = run149(['check', 'fallback.ming', '--strict-wasm', '--verdict']);
  const vfb149 = j149(vfb149b.stdout);
  const wfb149 = vfb149?.engines?.wasm;
  check('v149.5:--strict-wasm 回落 --verdict exit 2/stderr 空/ok:false/exit_code:2;engines.wasm 如实记 fallback 与逐入口点名原因(g)',
    vfb149b.code === 2 && vfb149b.stderr === '' && !!vfb149 && vfb149.ok === false && vfb149.exit_code === 2
      && vfb149.summary.errors === 0 && vfb149.summary.warnings === 0 && vfb149.assumptions.flags.strict_wasm === true
      && wfb149?.requested === true && wfb149?.checked === true && wfb149?.status === 'fallback'
      && Array.isArray(wfb149?.files) && wfb149.files.length === 1 && wfb149.files[0].file === 'fallback.ming'
      && wfb149.files[0].status === 'fallback' && wfb149.files[0].eligible === 1
      && typeof wfb149.files[0].reason === 'string' && wfb149.files[0].reason.includes('wasm 编译回落(g)'),
    JSON.stringify({ code: vfb149b.code, stderr: vfb149b.stderr.slice(0, 100), wasm: wfb149 }));

  // ---- wasm 状态:strict 通过=ok;非 strict=not_checked(不伪造);C 后端恒 not_run/unknown ----
  const vstok149b = run149(['check', 'ok.ming', '--strict-wasm', '--verdict']);
  const vstok149 = j149(vstok149b.stdout);
  const vnon149 = j149(run149(['check', 'fallback.ming', '--verdict']).stdout);
  check('v149.6:engines.wasm:strict 通过记 ok(ok.ming);未带 --strict-wasm 记 not_checked(不伪造结论);C 后端恒 not_run/eligible:unknown/run:false',
    vstok149b.code === 0 && vstok149?.ok === true && vstok149.engines?.wasm?.status === 'ok'
      && vstok149.engines.wasm.requested === true && vstok149.engines.wasm.checked === true
      && vstok149.engines.wasm.files?.[0]?.status === 'ok' && vstok149.engines.wasm.files[0].eligible === 2
      && vnon149?.ok === true && vnon149.exit_code === 0 && vnon149.engines?.wasm?.requested === false && vnon149.engines?.wasm?.checked === false
      && vnon149.engines?.wasm?.status === 'not_checked' && Array.isArray(vnon149.engines?.wasm?.files) && vnon149.engines.wasm.files.length === 0
      && typeof vnon149.engines?.wasm?.note === 'string' && vnon149.engines.wasm.note.includes('--strict-wasm')
      && vnon149.engines?.c?.run === false && vnon149.engines?.c?.eligible === 'unknown' && vnon149.engines?.c?.status === 'not_run'
      && typeof vnon149.engines?.c?.note === 'string' && vnon149.engines.c.note.includes('C 后端')
      && vstok149.engines?.c?.run === false,
    JSON.stringify({ strict: vstok149?.engines?.wasm, non: vnon149?.engines }));

  // ---- proven/unproven 与 --proof-report 同源互推 ----
  const pr149 = j149(run149(['check', 'proof.ming', '--json', '--proof-report']).stdout);
  const vpr149b = run149(['check', 'proof.ming', '--verdict']);
  const vpr149 = j149(vpr149b.stdout);
  const po149 = pr149?.proofs?.summary ?? {};
  const obs149 = vpr149?.obligations ?? [];
  const pget149 = pr149?.proofs?.functions?.find((f) => f.fn === 'get')?.obligations?.[0];
  const ploose149 = pr149?.proofs?.functions?.find((f) => f.fn === 'loose')?.obligations?.[0];
  const oget149 = obs149.find((o) => o.fn === 'get');
  const oloose149 = obs149.find((o) => o.fn === 'loose');
  check('v149.7:proven/unproven 义务与 --proof-report 同源互推:proof_summary 逐值相等;义务 id/kind/status/solver_status/index/obligation/line/col/column/counterexample/scope 对应',
    vpr149b.code === 0 && !!vpr149 && !!pr149
      && vpr149.proof_summary.functions === po149.functions && vpr149.proof_summary.total === po149.obligations
      && vpr149.proof_summary.proven === po149.proven && vpr149.proof_summary.unproven === po149.unproven
      && vpr149.proof_summary.violated === po149.violated && vpr149.proof_summary.unknown === 0 && vpr149.proof_summary.collected === true
      && vpr149.proof_summary.proven === 1 && vpr149.proof_summary.unproven === 1 && vpr149.proof_summary.total === 2
      && obs149.length === 2 && Array.isArray(vpr149.not_collected) && vpr149.not_collected.length === 0
      && !!oget149 && !!oloose149 && !!pget149 && !!ploose149
      && oget149.id === 'vc:get:1' && oget149.kind === 'proven' && oget149.status === 'proven' && oget149.solver_status === 'unsat'
      && oget149.index === pget149.index && oget149.obligation === pget149.obligation
      && oget149.line === pget149.line && oget149.col === pget149.col && oget149.column === pget149.col
      && oget149.counterexample === null && oget149.scope === pget149.scope
      && oloose149.id === 'vc:loose:1' && oloose149.kind === 'unproven' && oloose149.status === 'unproven' && oloose149.solver_status === 'unknown'
      && oloose149.obligation === ploose149.obligation && oloose149.col === ploose149.col && oloose149.column === ploose149.col,
    JSON.stringify({ ps: vpr149?.proof_summary, po: po149, ids: obs149.map((o) => o.id) }));

  // ---- violated(静态已证越界)同源;不能混入 unknown/unproven ----
  const pbad149 = j149(run149(['check', 'proofbad.ming', '--json', '--proof-report']).stdout);
  const vbad149b = run149(['check', 'proofbad.ming', '--verdict']);
  const vbad149 = j149(vbad149b.stdout);
  const obad149 = vbad149?.obligations?.[0] ?? {};
  const pbadOb149 = pbad149?.proofs?.functions?.[0]?.obligations?.[0] ?? {};
  check('v149.8:violated(静态已证越界)同源:M3045/exit 1/ok:false;proof_summary.violated 与 proof-report 相等;status=violated/solver_status=sat',
    vbad149b.code === 1 && vbad149?.ok === false && vbad149.exit_code === 1
      && vbad149.diagnostics.some((d) => d.code === 'M3045')
      && vbad149.proof_summary.violated === pbad149?.proofs?.summary?.violated && vbad149.proof_summary.violated === 1
      && vbad149.proof_summary.proven === 0 && vbad149.proof_summary.unproven === 0 && vbad149.proof_summary.unknown === 0
      && obad149.kind === 'violated' && obad149.status === 'violated' && obad149.solver_status === 'sat'
      && obad149.counterexample === pbadOb149.counterexample && obad149.obligation === pbadOb149.obligation,
    JSON.stringify({ code: vbad149b.code, ps: vbad149?.proof_summary, ob: obad149 }));

  // ---- 数据不可得的诚实标注:零义务语料 vs 入口读取失败 ----
  const vmiss149b = run149(['check', 'nope.ming', '--verdict']);
  const vmiss149 = j149(vmiss149b.stdout);
  check('v149.9:数据不可得诚实标注:零义务语料 collected:true + notes 说明;入口读取失败(M3022)collected:false/not_collected=[obligations]/全 0/scan.complete:false+note',
    vok149?.proof_summary?.collected === true && vok149.proof_summary.total === 0
      && Array.isArray(vok149.notes) && vok149.notes.some((n) => n.includes('索引边界义务'))
      && Array.isArray(vok149.not_collected) && vok149.not_collected.length === 0
      && vmiss149b.code === 1 && vmiss149?.ok === false && vmiss149.exit_code === 1
      && vmiss149.diagnostics.some((d) => d.code === 'M3022')
      && vmiss149.proof_summary.collected === false && vmiss149.proof_summary.total === 0 && vmiss149.proof_summary.proven === 0
      && vmiss149.obligations.length === 0 && vmiss149.not_collected.includes('obligations') && vmiss149.notes.length > 0
      && vmiss149.assumptions.scan.complete === false && typeof vmiss149.assumptions.scan.note === 'string'
      && vmiss149.assumptions.scan.note.includes('不可得')
      && vmiss149.assumptions.extern_fns.length === 0 && vmiss149.assumptions.unsafe.length === 0,
    JSON.stringify({ miss: vmiss149 ? { code: vmiss149b.code, ps: vmiss149.proof_summary, nc: vmiss149.not_collected, scan: vmiss149.assumptions.scan } : null }));

  // ---- --stub 假设:实际加载的桩契约 ----
  const vstub149b = run149(['check', 'stub.ming', '--stub', 'stubs', '--verdict']);
  const vstub149 = j149(vstub149b.stdout);
  const st149 = vstub149?.assumptions?.stubs ?? [];
  const ext149 = vstub149?.assumptions?.extern_fns ?? [];
  check('v149.10:--stub 假设列出实际加载的桩契约(stubs file/fn/line;flags.stub=true)且 extern_fns 列名与 lib',
    vstub149b.code === 0 && !!vstub149 && vstub149.ok === true && vstub149.exit_code === 0
      && vstub149.assumptions.flags.stub === true && st149.length === 1
      && String(st149[0].file).replace(/\\/g, '/').endsWith('stubs/api.mingi') && st149[0].fn === 'ext_probe' && st149[0].line === 2
      && ext149.length === 1 && ext149[0].fn === 'ext_probe' && ext149[0].file === 'stub.ming'
      && ext149[0].line === 1 && ext149[0].column === 1 && ext149[0].lib === 'libdemo',
    JSON.stringify({ code: vstub149b.code, stubs: st149, ext: ext149 }));

  // ---- extern/host_fn/unsafe/asm 假设来自实际解析 AST ----
  const vass149b = run149(['check', 'assume.ming', '--verdict']);
  const vass149 = j149(vass149b.stdout);
  const as149 = vass149?.assumptions ?? {};
  check('v149.11:extern/host_fn/unsafe/asm 假设来自实际解析 AST:列名/位置/所在函数;scan.complete:true;无这些构造时为空数组不编造',
    vass149b.code === 0 && vass149?.ok === true
      && as149.extern_fns?.length === 1 && as149.extern_fns[0].fn === 'ext_probe' && as149.extern_fns[0].lib === 'libdemo'
      && as149.extern_fns[0].file === 'assume.ming' && as149.extern_fns[0].line === 1 && as149.extern_fns[0].column === 1
      && as149.host_fns?.length === 1 && as149.host_fns[0].fn === 'host_probe' && as149.host_fns[0].line === 2
      && as149.unsafe?.length === 1 && as149.unsafe[0].fn === 'unsafe_probe' && as149.unsafe[0].line === 4 && as149.unsafe[0].column === 5
      && as149.asm?.length === 1 && as149.asm[0].fn === 'asm_probe' && as149.asm[0].line === 10
      && as149.scan?.modules === 1 && as149.scan.complete === true && as149.scan.note === null
      && vok149.assumptions.extern_fns.length === 0 && vok149.assumptions.host_fns.length === 0
      && vok149.assumptions.unsafe.length === 0 && vok149.assumptions.asm.length === 0 && vok149.assumptions.scan.complete === true,
    JSON.stringify({ code: vass149b.code, a: as149 }));

  // ---- 恒有静态 not_claimed/not_checked;flags 如实记录;--deny-warnings 语义 ----
  const vflag149b = run149(['check', 'warn.ming', '--deny-warnings', '--warn-unproven-index', '--no-cache', '--verdict']);
  const vflag149 = j149(vflag149b.stdout);
  const fl149 = vflag149?.assumptions?.flags ?? {};
  check('v149.12:assumptions 恒有静态 not_claimed/not_checked;flags 如实记录 deny-warnings/warn-unproven-index/no-cache;--deny-warnings 使 exit 1/ok:false(summary.warnings=1)',
    vflag149b.code === 1 && vflag149?.ok === false && vflag149.exit_code === 1
      && vflag149.diagnostics.some((d) => d.code === 'W3101' && d.severity === 'warning')
      && vflag149.summary.warnings === 1 && vflag149.summary.errors === 0
      && fl149.deny_warnings === true && fl149.warn_unproven_index === true && fl149.no_cache === true
      && fl149.strict_wasm === false && fl149.json === false && fl149.stub === false
      && JSON.stringify(vflag149.assumptions.not_claimed) === JSON.stringify(mv149.NOT_CLAIMED)
      && JSON.stringify(vflag149.assumptions.not_checked) === JSON.stringify(mv149.NOT_CHECKED)
      && JSON.stringify(vok149.assumptions.not_claimed) === JSON.stringify(vflag149.assumptions.not_claimed),
    JSON.stringify({ code: vflag149b.code, flags: fl149, summary: vflag149?.summary }));

  // ---- --warn-unproven-index 同用:W3105 进 diagnostics,义务仍 unproven,exit 0 ----
  const vw149b = run149(['check', 'proof.ming', '--warn-unproven-index', '--verdict']);
  const vw149 = j149(vw149b.stdout);
  check('v149.13:--warn-unproven-index 与 --verdict 同用:W3105 进入 diagnostics(severity warning)且义务仍为 unproven;exit 0/ok:true;flags 记录',
    vw149b.code === 0 && vw149?.ok === true && vw149.exit_code === 0
      && vw149.diagnostics.some((d) => d.code === 'W3105' && d.severity === 'warning' && d.file === 'proof.ming')
      && vw149.summary.warnings >= 1 && vw149.summary.errors === 0
      && vw149.proof_summary.unproven === 1 && vw149.obligations.some((o) => o.fn === 'loose' && o.status === 'unproven')
      && vw149.assumptions.flags.warn_unproven_index === true,
    JSON.stringify({ code: vw149b.code, diags: vw149?.diagnostics?.map((d) => [d.code, d.severity, d.file]), ps: vw149?.proof_summary }));

  // ---- 确定性:两次逐字节相同;无时间戳/随机/绝对临时路径 ----
  const det1 = run149(['check', 'proof.ming', '--verdict']);
  const det2 = run149(['check', 'proof.ming', '--verdict']);
  const detJ = j149(det1.stdout);
  // 解析后的字符串字段里检查绝对临时路径/时间戳(Windows 上 JSON 把 \ 转义成 \\,
  // 直接对 stdout 做 includes(含反斜杠的 D149) 基本无效——v149.14 审查修正)。
  const strs149 = (o) => {
    const out = [];
    const go = (x) => {
      if (typeof x === 'string') out.push(x);
      else if (Array.isArray(x)) { for (const v of x) go(v); }
      else if (x && typeof x === 'object') { for (const v of Object.values(x)) go(v); }
    };
    go(o);
    return out;
  };
  const detStrs149 = detJ ? strs149(detJ) : [];
  const detEsc149 = JSON.stringify(D149).slice(1, -1);
  check('v149.14:同输入+同旗标两次运行逐字节相同;无时间戳/随机/绝对临时路径;stderr 空',
    det1.code === 0 && det2.code === 0 && det1.stdout === det2.stdout && det1.stderr === '' && det2.stderr === ''
      && det1.stdout.endsWith('\n') && !det1.stdout.includes('\r')
      && !/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(det1.stdout)
      && !det1.stdout.includes(detEsc149) && !det1.stdout.includes('.tmp')
      && !!detJ && !Object.keys(detJ).some((k) => /time|date|nonce|random|uuid|seed/i.test(k))
      && !detStrs149.some((s) => s.includes(D149) || s.includes(os.tmpdir()) || s.includes('.tmp') || /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)),
    JSON.stringify({ eq: det1.stdout === det2.stdout, len: det1.stdout.length, hasDir: detStrs149.some((s) => s.includes(D149) || s.includes(os.tmpdir())), sample: detStrs149.slice(0, 4) }));

  // ---- --verdict-out:与 --verdict 同字节;普通 check 文本输出/退出逐字不变 ----
  const out149 = path.join(D149, 'v-ok.json');
  const vout149b = run149(['check', 'ok.ming', '--verdict-out', out149]);
  const plain149 = run149(['check', 'ok.ming']);
  const vref149 = run149(['check', 'ok.ming', '--verdict']);
  const outText149 = fs.existsSync(out149) ? fs.readFileSync(out149, 'utf8') : '';
  check('v149.15:--verdict-out 落盘:同一 JSON 与 --verdict stdout 逐字节相同;普通 check 文本 stdout/stderr/exit 逐字不变;无 .tmp 残留',
    vout149b.code === 0 && vout149b.stdout === plain149.stdout && vout149b.stderr === plain149.stderr && plain149.code === 0
      && outText149 === vref149.stdout && outText149.endsWith('\n') && j149(outText149)?.schema === 'ming-verdict/1'
      && j149(outText149)?.assumptions?.flags?.json === false && j149(outText149)?.inputs?.[0] === 'ok.ming'
      && tmpLeft149(D149, 'v-ok').length === 0,
    JSON.stringify({ code: vout149b.code, eqPlain: vout149b.stdout === plain149.stdout, eqVerdict: outText149 === vref149.stdout, tmp: tmpLeft149(D149, 'v-ok') }));

  // ---- --verdict-out + 文本 check 诊断 error:输出逐字不变;文件如实 ok:false/exit_code:1 ----
  const outErr149 = path.join(D149, 'v-err.json');
  const plainErr149 = run149(['check', 'err.ming']);
  const voutErr149b = run149(['check', 'err.ming', '--verdict-out', outErr149]);
  const outErrText149 = fs.existsSync(outErr149) ? fs.readFileSync(outErr149, 'utf8') : '';
  const outErrJ149 = j149(outErrText149);
  check('v149.16:--verdict-out 不改变普通 check(诊断 error:stdout/stderr/exit 逐字相同);文件为 ok:false/exit_code:1/M3002;无 .tmp 残留',
    plainErr149.code === 1 && voutErr149b.code === 1 && voutErr149b.stdout === plainErr149.stdout && voutErr149b.stderr === plainErr149.stderr
      && plainErr149.stderr.includes('M3002')
      && outErrJ149?.ok === false && outErrJ149.exit_code === 1 && outErrJ149.diagnostics?.[0]?.code === 'M3002'
      && outErrJ149.summary?.errors === 1 && outErrJ149.summary?.warnings === 0 && tmpLeft149(D149, 'v-err').length === 0,
    JSON.stringify({ eqOut: voutErr149b.stdout === plainErr149.stdout, eqErr: voutErr149b.stderr === plainErr149.stderr, f: outErrJ149 && { ok: outErrJ149.ok, exit: outErrJ149.exit_code } }));

  // ---- --verdict-out 与 --json 同用:stdout 仍是普通 check JSON;文件是裁决文档 ----
  const outJ149 = path.join(D149, 'v-json.json');
  const plainJ149 = run149(['check', 'err.ming', '--json']);
  const voutJ149b = run149(['check', 'err.ming', '--json', '--verdict-out', outJ149]);
  const vrefJ149b = run149(['check', 'err.ming', '--json', '--verdict']);
  const outJText149 = fs.existsSync(outJ149) ? fs.readFileSync(outJ149, 'utf8') : '';
  const outJJ149 = j149(outJText149);
  check('v149.17:--verdict-out 与 --json 同用:stdout/exit 与普通 check --json 逐字相同;落盘文件与 --json --verdict stdout 相同且 flags.json=true',
    plainJ149.code === 1 && voutJ149b.code === 1 && voutJ149b.stdout === plainJ149.stdout && voutJ149b.stderr === ''
      && plainJ149.stdout.includes('"diagnostics"') && !plainJ149.stdout.includes('ming-verdict/1')
      && outJText149 === vrefJ149b.stdout && outJJ149?.schema === 'ming-verdict/1' && outJJ149.assumptions.flags.json === true
      && outJJ149.diagnostics?.[0]?.code === 'M3002' && tmpLeft149(D149, 'v-json').length === 0,
    JSON.stringify({ eqOut: voutJ149b.stdout === plainJ149.stdout, eqFile: outJText149 === vrefJ149b.stdout, f: outJJ149 && { schema: outJJ149.schema, json: outJJ149.assumptions.flags.json } }));

  // ---- --json 与 --verdict 同用:stdout 仍是单个裁决文档 ----
  const vjv149b = run149(['check', 'ok.ming', '--json', '--verdict']);
  const vjv149 = j149(vjv149b.stdout);
  const plainOkJ149 = j149(run149(['check', 'ok.ming', '--json']).stdout);
  check('v149.18:--json 与 --verdict 同用允许:stdout 仍为单个裁决文档(schema=ming-verdict/1,flags.json=true),不是普通 check JSON;exit/stderr 不变',
    vjv149b.code === 0 && vjv149b.stderr === '' && vjv149?.schema === 'ming-verdict/1' && vjv149.ok === true && vjv149.exit_code === 0
      && vjv149.assumptions.flags.json === true && vjv149b.stdout === JSON.stringify(vjv149, null, 2) + '\n'
      && !!plainOkJ149 && !('schema' in plainOkJ149) && plainOkJ149.ok === true,
    JSON.stringify({ code: vjv149b.code, schema: vjv149?.schema, flags: vjv149?.assumptions?.flags }));

  // ---- 互斥组合:全部具名 exit 1、不静默忽略、stdout 干净、不产输出文件 ----
  const mx149 = [
    ['check', 'ok.ming', '--verdict', '--watch'],
    ['check', 'ok.ming', '--verdict-out', path.join(D149, 'mx-w.json'), '--watch'],
    ['check', 'ok.ming', '--verdict', '--proof-report'],
    ['check', 'ok.ming', '--verdict', '--proof-format', 'smt-lib'],
    ['check', 'ok.ming', '--verdict', '--proof-manifest', path.join(D149, 'mx-m.json')],
    ['check', 'ok.ming', '--verdict-out', path.join(D149, 'mx-p.json'), '--proof-report'],
    ['check', 'ok.ming', '--verdict-out', path.join(D149, 'mx-f.json'), '--proof-format', 'cert'],
  ];
  const mxR149 = mx149.map((a) => run149(a));
  check('v149.19:互斥组合全部具名 exit 1(不静默忽略、stdout 干净、不产输出文件):--verdict/--verdict-out × --watch;× --proof-report/--proof-format/--proof-manifest',
    mxR149.every((r) => r.code === 1 && r.stdout === '' && r.stderr.includes('互斥') && r.stderr.includes('--verdict'))
      && !fs.existsSync(path.join(D149, 'mx-w.json')) && !fs.existsSync(path.join(D149, 'mx-p.json'))
      && !fs.existsSync(path.join(D149, 'mx-f.json')) && !fs.existsSync(path.join(D149, 'mx-m.json')),
    JSON.stringify(mxR149.map((r) => [r.code, r.stderr.slice(0, 80)])));

  // ---- --verdict-out "-" 拒绝;缺值走既有参数错误 ----
  const minus149 = run149(['check', 'ok.ming', '--verdict-out', '-']);
  const missV149 = run149(['check', 'ok.ming', '--verdict-out']);
  const missV2_149 = run149(['check', 'ok.ming', '--verdict-out', '--json']);
  const missV3_149 = run149(['check', 'ok.ming', '--verdict-out=']);
  check('v149.20:--verdict-out "-" 拒绝(具名 exit 1、不建 "-" 文件);缺值走既有参数错误(--verdict-out 需要一个值,含后接 --json/空串等号形式)',
    minus149.code === 1 && minus149.stdout === '' && minus149.stderr.includes('--verdict-out')
      && minus149.stderr.includes('"-"') && !fs.existsSync(path.join(D149, '-'))
      && missV149.code === 1 && missV149.stderr.includes('--verdict-out 需要一个值')
      && missV2_149.code === 1 && missV2_149.stderr.includes('--verdict-out 需要一个值')
      && missV3_149.code === 1 && missV3_149.stderr.includes('--verdict-out 需要一个值'),
    JSON.stringify({ minus: [minus149.code, minus149.stderr.slice(0, 100)], miss: [missV149.code, missV149.stderr.slice(0, 60)], miss2: [missV2_149.code, missV2_149.stderr.slice(0, 60)], miss3: [missV3_149.code, missV3_149.stderr.slice(0, 80)] }));

  // ---- --verdict-out 写失败:具名 stderr/exit 1/不崩/不留半文件 ----
  const dirTarget149 = mkDir149('v-out-dir');
  const failDir149 = run149(['check', 'ok.ming', '--verdict-out', dirTarget149]);
  const missingDir149 = path.join(D149, 'no-such-dir', 'v.json');
  const failMissing149 = run149(['check', 'ok.ming', '--verdict-out', missingDir149]);
  const failCombo149 = run149(['check', 'ok.ming', '--verdict', '--verdict-out', missingDir149]);
  const failComboJ149 = j149(failCombo149.stdout);
  check('v149.21:--verdict-out 写失败具名 stderr/exit 1/不崩/不留半文件(目标是目录或父目录不存在);--verdict 时 stdout 仍为完整裁决 JSON',
    failDir149.code === 1 && failDir149.stderr.includes('--verdict-out 无法写入') && fs.statSync(dirTarget149).isDirectory()
      && tmpLeft149(D149, 'v-out-dir').length === 0
      && failMissing149.code === 1 && failMissing149.stderr.includes('--verdict-out 无法写入')
      && !fs.existsSync(missingDir149) && !fs.existsSync(path.dirname(missingDir149))
      && failCombo149.code === 1 && failCombo149.stderr.includes('--verdict-out 无法写入')
      && failComboJ149?.schema === 'ming-verdict/1' && failComboJ149.ok === true && failComboJ149.exit_code === 0
      && tmpLeft149(D149, 'v.json').length === 0,
    JSON.stringify({ dir: [failDir149.code, failDir149.stderr.slice(0, 100)], miss: [failMissing149.code, failMissing149.stderr.slice(0, 100)], combo: failCombo149.code }));

  // ---- 缓存绕过:含 --verdict/--verdict-out 的调用不读不写、无 hit/miss 日志 ----
  fs.rmSync(path.join(D149, '.ming-cache'), { recursive: true, force: true });
  const cacheDir149 = path.join(D149, '.ming-cache', 'check');
  const cv149 = [
    run149(['check', 'ok.ming', '--verdict'], E149c()),
    run149(['check', 'ok.ming', '--verdict'], E149c()),
    run149(['check', 'ok.ming', '--verdict-out', path.join(D149, 'cv.json')], E149c()),
    run149(['check', 'ok.ming', '--verdict-out', path.join(D149, 'cv.json')], E149c()),
    run149(['check', 'ok.ming', '--json', '--verdict'], E149c()),
    run149(['check', 'ok.ming', '--json', '--verdict'], E149c()),
  ];
  check('v149.22:含 --verdict/--verdict-out 的调用绕过增量缓存:MING_CHECK_CACHE_LOG=1 下无 hit/miss 日志、不建 .ming-cache/check;两次 stdout 逐字节相同',
    cv149.every((r) => r.code === 0 && logs149(r.stderr).length === 0 && !r.stderr.includes('[check-cache]'))
      && cv149[0].stdout === cv149[1].stdout && cv149[4].stdout === cv149[5].stdout
      && cv149[2].stdout === '' && cv149[3].stdout === '' && !fs.existsSync(cacheDir149),
    JSON.stringify(cv149.map((r) => ({ c: r.code, logs: logs149(r.stderr) }))));

  // ---- 普通 check 缓存行为零变化:随后 --json 首次 miss 建缓存、第二次 hit ----
  const cp1 = run149(['check', 'ok.ming', '--json'], E149c());
  const cp2 = run149(['check', 'ok.ming', '--json'], E149c());
  check('v149.23:普通 check 缓存行为零变化(紧随 verdict 调用后):--json 首次 miss 建缓存、第二次 hit,stdout 逐字相同;verdict 未污染缓存',
    cp1.code === 0 && cp2.code === 0 && logs149(cp1.stderr).join() === '[check-cache] miss' && logs149(cp2.stderr).join() === '[check-cache] hit'
      && cp1.stdout === cp2.stdout && fs.existsSync(cacheDir149)
      && fs.readdirSync(cacheDir149).filter((f) => f.endsWith('.json')).length === 1,
    JSON.stringify({ c: [cp1.code, cp2.code], logs: [logs149(cp1.stderr), logs149(cp2.stderr)], hasCache: fs.existsSync(cacheDir149) }));

  // ---- 仅 check 接受 --verdict/--verdict-out:其他命令具名拒绝 ----
  const vrun149 = run149(['run', 'ok.ming', '--verdict']);
  const vver149 = run149(['version', '--verdict-out', path.join(D149, 'x.json')]);
  check('v149.24:--verdict/--verdict-out 只用于 ming check:run/version 具名 exit 1(不静默忽略、不写文件)',
    vrun149.code === 1 && vrun149.stderr.includes('--verdict 只用于 ming check')
      && vver149.code === 1 && vver149.stderr.includes('--verdict-out 只用于 ming check')
      && !fs.existsSync(path.join(D149, 'x.json')),
    JSON.stringify({ run: [vrun149.code, vrun149.stderr.slice(0, 80)], ver: [vver149.code, vver149.stderr.slice(0, 80)] }));

  // ---- 顶层 usage/--help 含两旗标 ----
  const help149 = run149(['--help']);
  check('v149.25:顶层 --help/usage 的 check 行与说明含 --verdict / --verdict-out 两旗标',
    help149.code === 0
      && help149.stdout.split('\n').some((l) => l.includes('ming check') && l.includes('--verdict') && l.includes('--verdict-out <path>'))
      && help149.stdout.includes('ming-verdict/1') && help149.stdout.includes('docs/verdict.md'),
    JSON.stringify({ code: help149.code, len: help149.stdout.length }));

  // ================= 审查回归(MAJOR-1/2/3 + MINOR-1/2/3/4/6)=================

  // ---- MAJOR-1:M3022 模块加载失败 / 目录冒充模块 / 多入口部分失败 ----
  const vmi149b = run149(['check', 'missing_import.ming', '--verdict']);
  const vmi149 = j149(vmi149b.stdout);
  const vdu149b = run149(['check', 'use_dir.ming', '--verdict']);
  const vdu149 = j149(vdu149b.stdout);
  const vmp149b = run149(['check', 'ok.ming', 'nope.ming', '--verdict']);
  const vmp149 = j149(vmp149b.stdout);
  check('v149.26:M3022 模块加载失败/部分入口失败:scan.complete=false+note 含 M3022/可能遗漏;多入口部分失败 collected=false/not_collected 含 obligations/notes 说明部分采集',
    vmi149b.code === 1 && vmi149?.ok === false && vmi149.exit_code === 1 && vmi149.diagnostics.some((d) => d.code === 'M3022')
      && vmi149.assumptions.scan.complete === false && vmi149.assumptions.scan.modules === 1
      && typeof vmi149.assumptions.scan.note === 'string' && vmi149.assumptions.scan.note.includes('M3022')
      && vmi149.assumptions.scan.note.includes('可能遗漏')
      && vmi149.proof_summary.collected === false && vmi149.not_collected.includes('obligations')
      && vmi149.notes.some((n) => n.includes('未完整采集'))
      && vdu149b.code === 1 && vdu149?.diagnostics.some((d) => d.code === 'M3022')
      && vdu149.assumptions.scan.complete === false && vdu149.assumptions.scan.note.includes('M3022')
      && vdu149.proof_summary.collected === false && vdu149.not_collected.includes('obligations')
      && vmp149b.code === 1 && vmp149?.diagnostics.some((d) => d.code === 'M3022')
      && vmp149.assumptions.scan.complete === false
      && vmp149.assumptions.scan.note.includes('部分入口未完成检查') && vmp149.assumptions.scan.note.includes('可能遗漏')
      && vmp149.proof_summary.collected === false && vmp149.not_collected.includes('obligations')
      && vmp149.notes.some((n) => n.includes('未完整采集')) && vmp149.obligations.length === 0,
    JSON.stringify({
      mi: vmi149 && { scan: vmi149.assumptions.scan, ps: vmi149.proof_summary, nc: vmi149.not_collected, notes: vmi149.notes },
      du: vdu149 && { code: vdu149b.code, scan: vdu149.assumptions.scan, ps: vdu149.proof_summary },
      mp: vmp149 && { scan: vmp149.assumptions.scan, ps: vmp149.proof_summary, nc: vmp149.not_collected },
    }));

  // ---- MAJOR-2:目录模式跨目录同名模块可区分(obligations + assumptions 带 module)----
  const vdm149b = run149(['check', 'dm2', '--verdict']);
  const vdm149 = j149(vdm149b.stdout);
  const dmObs149 = vdm149?.obligations ?? [];
  const dmExt149 = vdm149?.assumptions?.extern_fns ?? [];
  const dmX149 = dmObs149.find((o) => o.module === 'dm2/x/lib.ming');
  const dmY149 = dmObs149.find((o) => o.module === 'dm2/y/lib.ming');
  const dmEX149 = dmExt149.find((e) => e.module === 'dm2/x/lib.ming');
  const dmEY149 = dmExt149.find((e) => e.module === 'dm2/y/lib.ming');
  check('v149.27:目录模式跨目录同名模块:obligations/assumptions 带 module(dm2/x/lib.ming vs dm2/y/lib.ming)+file 绝对归一;id 可同(module 区分);scan.modules=4',
    vdm149b.code === 0 && vdm149?.ok === true && JSON.stringify(vdm149.inputs) === JSON.stringify(['dm2'])
      && vdm149.files.length === 4 && vdm149.files.every((f) => path.isAbsolute(f)) && vdm149.summary.files === 4
      && dmObs149.length === 2 && JSON.stringify(dmObs149.map((o) => o.module).sort()) === JSON.stringify(['dm2/x/lib.ming', 'dm2/y/lib.ming'])
      && dmObs149.every((o) => o.fn === 'get' && o.status === 'proven' && o.id === 'vc:get:1' && path.isAbsolute(o.file))
      && !!dmX149 && !!dmY149 && dmX149.id === dmY149.id && dmX149.module !== dmY149.module
      && fs.realpathSync(dmX149.file) === fs.realpathSync(path.join(D149, 'dm2', 'x', 'lib.ming'))
      && fs.realpathSync(dmY149.file) === fs.realpathSync(path.join(D149, 'dm2', 'y', 'lib.ming'))
      && dmExt149.length === 2 && JSON.stringify(dmExt149.map((e) => e.module).sort()) === JSON.stringify(['dm2/x/lib.ming', 'dm2/y/lib.ming'])
      && dmExt149.every((e) => e.fn === 'ext_same' && path.isAbsolute(e.file))
      && !!dmEX149 && !!dmEY149 && dmEX149.lib === 'libx' && dmEY149.lib === 'liby'
      && fs.realpathSync(dmEX149.file) === fs.realpathSync(path.join(D149, 'dm2', 'x', 'lib.ming'))
      && fs.realpathSync(dmEY149.file) === fs.realpathSync(path.join(D149, 'dm2', 'y', 'lib.ming'))
      && vdm149.assumptions.scan.modules === 4 && vdm149.assumptions.scan.complete === true,
    JSON.stringify({
      code: vdm149b.code,
      obs: dmObs149.map((o) => ({ id: o.id, module: o.module, file: o.file })),
      ext: dmExt149.map((e) => ({ module: e.module, file: e.file, lib: e.lib })),
      scan: vdm149?.assumptions?.scan,
    }));

  // ---- MAJOR-2:多入口(非目录)跨目录同名模块:file 可同为 lib.ming,module 区分 ----
  const vdmM149b = run149(['check', 'dm2/x/main.ming', 'dm2/y/main.ming', '--verdict']);
  const vdmM149 = j149(vdmM149b.stdout);
  const dmMObs149 = vdmM149?.obligations ?? [];
  const dmMExt149 = vdmM149?.assumptions?.extern_fns ?? [];
  check('v149.28:多入口(非目录)跨目录同名模块:file 均为 lib.ming 但 module 区分(dm2/x/lib.ming vs dm2/y/lib.ming);assumptions 同样带 module',
    vdmM149b.code === 0 && vdmM149?.ok === true
      && JSON.stringify(vdmM149.inputs) === JSON.stringify(['dm2/x/main.ming', 'dm2/y/main.ming'])
      && dmMObs149.length === 2
      && JSON.stringify(dmMObs149.map((o) => o.module).sort()) === JSON.stringify(['dm2/x/lib.ming', 'dm2/y/lib.ming'])
      && dmMObs149.every((o) => o.file === 'lib.ming' && o.fn === 'get' && o.id === 'vc:get:1')
      && dmMExt149.length === 2
      && JSON.stringify(dmMExt149.map((e) => e.module).sort()) === JSON.stringify(['dm2/x/lib.ming', 'dm2/y/lib.ming'])
      && dmMExt149.every((e) => e.file === 'lib.ming' && e.fn === 'ext_same')
      && dmMExt149.find((e) => e.module === 'dm2/x/lib.ming')?.lib === 'libx'
      && dmMExt149.find((e) => e.module === 'dm2/y/lib.ming')?.lib === 'liby'
      && vdmM149.assumptions.scan.modules === 4 && vdmM149.assumptions.scan.complete === true,
    JSON.stringify({
      code: vdmM149b.code,
      obs: dmMObs149.map((o) => ({ id: o.id, module: o.module, file: o.file })),
      ext: dmMExt149.map((e) => ({ module: e.module, file: e.file, lib: e.lib })),
    }));

  // ---- 导入模块的 assumptions(单入口非目录:file 为 lib.ming,module 为真实相对路径)----
  const vimp149b = run149(['check', 'dm2/x/main.ming', '--verdict']);
  const vimp149 = j149(vimp149b.stdout);
  const impExt149 = vimp149?.assumptions?.extern_fns ?? [];
  const impObs149 = vimp149?.obligations ?? [];
  check('v149.29:导入模块的 assumptions/obligations 带模块标识:单入口 check dm2/x/main.ming → module=dm2/x/lib.ming,file=lib.ming;scan.modules=2/complete:true',
    vimp149b.code === 0 && vimp149?.ok === true
      && vimp149.assumptions.scan.modules === 2 && vimp149.assumptions.scan.complete === true
      && impExt149.length === 1 && impExt149[0].module === 'dm2/x/lib.ming' && impExt149[0].file === 'lib.ming'
      && impExt149[0].fn === 'ext_same' && impExt149[0].lib === 'libx' && impExt149[0].line === 1 && impExt149[0].column === 1
      && impObs149.length === 1 && impObs149[0].module === 'dm2/x/lib.ming' && impObs149[0].file === 'lib.ming'
      && impObs149[0].fn === 'get' && impObs149[0].id === 'vc:get:1' && impObs149[0].status === 'proven',
    JSON.stringify({ code: vimp149b.code, scan: vimp149?.assumptions?.scan, ext: impExt149, obs: impObs149 }));

  // ---- 注释/字符串里的假 extern/unsafe/asm/host 不误报(AST 扫描不是正则)----
  const vfake149b = run149(['check', 'fake149.ming', '--verdict']);
  const vfake149 = j149(vfake149b.stdout);
  check('v149.30:注释/字符串里的假 extern/unsafe/asm/host 不进入 assumptions(AST 扫描):四清单均空、scan.complete:true',
    vfake149b.code === 0 && vfake149?.ok === true && vfake149.assumptions.scan.modules === 1
      && vfake149.assumptions.scan.complete === true && vfake149.assumptions.scan.note === null
      && vfake149.assumptions.extern_fns.length === 0 && vfake149.assumptions.host_fns.length === 0
      && vfake149.assumptions.unsafe.length === 0 && vfake149.assumptions.asm.length === 0,
    JSON.stringify({ code: vfake149b.code, a: vfake149?.assumptions && { scan: vfake149.assumptions.scan, ext: vfake149.assumptions.extern_fns, host: vfake149.assumptions.host_fns, unsafe: vfake149.assumptions.unsafe, asm: vfake149.assumptions.asm } }));

  // ---- 项目模式 --verdict:inputs/files 为解析后的入口绝对路径 ----
  const projDir149 = fs.realpathSync(mkDir149('proj149'));
  const vproj149b = runMing(['check', '--verdict'], { cwd: projDir149, env: E0_149 });
  const vproj149 = j149(vproj149b.stdout);
  const projEntry149 = path.join(projDir149, 'main.ming');
  check('v149.31:项目模式 --verdict(无文件参数):exit 0/stderr 空/inputs=files=清单入口绝对路径/summary.files=1/scan.complete:true',
    vproj149b.code === 0 && vproj149b.stderr === '' && vproj149?.ok === true && vproj149.exit_code === 0
      && JSON.stringify(vproj149.inputs) === JSON.stringify([projEntry149])
      && JSON.stringify(vproj149.files) === JSON.stringify([projEntry149])
      && vproj149.summary.files === 1 && vproj149.assumptions.scan.modules === 1 && vproj149.assumptions.scan.complete === true,
    JSON.stringify({ code: vproj149b.code, stderr: vproj149b.stderr.slice(0, 100), inputs: vproj149?.inputs, files: vproj149?.files }));

  // ---- MINOR-1:--verdict 抑制空目录告警(stderr 空);仅 --verdict-out 保留普通 check stderr ----
  const vempty149b = run149(['check', 'ok.ming', 'emptydir149', '--verdict']);
  const vempty149 = j149(vempty149b.stdout);
  const vemptyPlain149 = run149(['check', 'ok.ming', 'emptydir149']);
  const vemptyOutPath149 = path.join(D149, 'v-empty.json');
  const vemptyOut149 = run149(['check', 'ok.ming', 'emptydir149', '--verdict-out', vemptyOutPath149]);
  const vemptyOutJ149 = fs.existsSync(vemptyOutPath149) ? j149(fs.readFileSync(vemptyOutPath149, 'utf8')) : null;
  check('v149.32:--verdict 下空目录告警被抑制(stderr 空,数据进 JSON:files 仅 ok.ming/scan.complete:true);仅 --verdict-out 时普通 check 的 stdout/stderr/exit 逐字保留(含告警)',
    vempty149b.code === 0 && vempty149b.stderr === '' && vempty149?.ok === true
      && JSON.stringify(vempty149.inputs) === JSON.stringify(['ok.ming', 'emptydir149'])
      && vempty149.files.length === 1 && fs.realpathSync(vempty149.files[0]) === fs.realpathSync(path.join(D149, 'ok.ming'))
      && vempty149.summary.files === 1 && vempty149.assumptions.scan.modules === 1 && vempty149.assumptions.scan.complete === true
      && vemptyPlain149.code === 0 && vemptyPlain149.stderr.includes('忽略空目录') && vemptyPlain149.stdout.includes('已检查 1 个文件')
      && vemptyOut149.code === 0 && vemptyOut149.stdout === vemptyPlain149.stdout && vemptyOut149.stderr === vemptyPlain149.stderr
      && vemptyOutJ149?.schema === 'ming-verdict/1' && vemptyOutJ149.ok === true,
    JSON.stringify({
      verdict: [vempty149b.code, vempty149b.stderr.slice(0, 100), vempty149?.files],
      plain: [vemptyPlain149.code, vemptyPlain149.stderr.slice(0, 80)],
      out: [vemptyOut149.code, vemptyOut149.stderr.slice(0, 80)],
    }));

  // ---- MINOR-2:--verdict-out 不得覆盖输入/已加载模块源文件 ----
  const refSelf149 = fs.readFileSync(path.join(D149, 'selfout149.ming'), 'utf8');
  const refLib149 = fs.readFileSync(path.join(D149, 'lib149.ming'), 'utf8');
  const vself149 = run149(['check', 'selfout149.ming', '--verdict-out', 'selfout149.ming']);
  const vselfJson149 = run149(['check', 'selfout149.ming', '--json', '--verdict-out', 'selfout149.ming']);
  const vselfMod149 = run149(['check', 'use_lib149.ming', '--verdict-out', 'lib149.ming']);
  check('v149.33:--verdict-out 不得覆盖输入/已加载模块源文件(具名 stderr exit1、stdout 空、不写、源文件内容不变;含 --json 同用)',
    vself149.code === 1 && vself149.stdout === '' && vself149.stderr.includes('--verdict-out') && vself149.stderr.includes('不能覆盖')
      && vselfJson149.code === 1 && vselfJson149.stdout === '' && vselfJson149.stderr.includes('不能覆盖')
      && vselfMod149.code === 1 && vselfMod149.stdout === '' && vselfMod149.stderr.includes('不能覆盖') && vselfMod149.stderr.includes('lib149.ming')
      && fs.readFileSync(path.join(D149, 'selfout149.ming'), 'utf8') === refSelf149
      && fs.readFileSync(path.join(D149, 'lib149.ming'), 'utf8') === refLib149
      && tmpLeft149(D149, 'selfout149').length === 0 && tmpLeft149(D149, 'lib149').length === 0,
    JSON.stringify({
      self: [vself149.code, vself149.stderr.slice(0, 120)],
      selfJson: [vselfJson149.code, vselfJson149.stdout.slice(0, 40), vselfJson149.stderr.slice(0, 80)],
      mod: [vselfMod149.code, vselfMod149.stderr.slice(0, 140)],
    }));

  // ---- MINOR-3:--verdict-out= 只按第一个 = 切分 ----
  const eqR149 = run149(['check', 'ok.ming', '--verdict-out=a=b.json']);
  const eqP149 = path.join(D149, 'a=b.json');
  const eqText149 = fs.existsSync(eqP149) ? fs.readFileSync(eqP149, 'utf8') : '';
  check('v149.34:--verdict-out=<含 => 只按第一个 = 切分:--verdict-out=a=b.json 写入 a=b.json(不是 a);内容为合法裁决 JSON',
    eqR149.code === 0 && eqR149.stdout === '' && eqR149.stderr === ''
      && fs.existsSync(eqP149) && !fs.existsSync(path.join(D149, 'a'))
      && j149(eqText149)?.schema === 'ming-verdict/1' && eqText149.endsWith('\n'),
    JSON.stringify({ code: eqR149.code, stderr: eqR149.stderr.slice(0, 80), files: fs.readdirSync(D149).filter((f) => f.includes('=') || f === 'a') }));

  // ---- MAJOR-3:--json 与 --verdict-out/--verdict 的错误路径统一 stderr、stdout 空 ----
  const wvJ149 = run149(['check', 'ok.ming', '--json', '--verdict-out', 'wj.json', '--watch']);
  const wvJ2_149 = run149(['check', 'ok.ming', '--watch', '--json', '--verdict']);
  const runJV149 = run149(['run', 'ok.ming', '--json', '--verdict-out', 'xj.json']);
  const runWV149 = run149(['run', 'ok.ming', '--watch', '--json', '--verdict']);
  const runJV2_149 = run149(['run', 'ok.ming', '--json', '--verdict']);
  const verJV149 = run149(['version', '--json', '--verdict-out', 'xv.json']);
  check('v149.35:--json 与 --verdict-out/--verdict 的错误路径统一 stderr 具名 exit1、stdout 空;--watch --json --verdict 报 verdict×watch 互斥(不是 JSON、不是 --watch×--json)',
    wvJ149.code === 1 && wvJ149.stdout === '' && wvJ149.stderr.includes('互斥') && wvJ149.stderr.includes('--watch') && wvJ149.stderr.includes('--verdict-out')
      && !fs.existsSync(path.join(D149, 'wj.json'))
      && wvJ2_149.code === 1 && wvJ2_149.stdout === '' && wvJ2_149.stderr.includes('互斥') && wvJ2_149.stderr.includes('--verdict')
      && !wvJ2_149.stderr.includes('与 --json 互斥')
      && runJV149.code === 1 && runJV149.stdout === '' && runJV149.stderr.includes('--verdict-out 只用于 ming check')
      && runWV149.code === 1 && runWV149.stdout === '' && runWV149.stderr.includes('--watch 只用于 ming check')
      && runJV2_149.code === 1 && runJV2_149.stdout === '' && runJV2_149.stderr.includes('--verdict 只用于 ming check')
      && verJV149.code === 1 && verJV149.stdout === '' && verJV149.stderr.includes('--verdict-out 只用于 ming check')
      && !fs.existsSync(path.join(D149, 'xj.json')) && !fs.existsSync(path.join(D149, 'xv.json')),
    JSON.stringify([wvJ149, wvJ2_149, runJV149, runWV149, runJV2_149, verJV149].map((r) => [r.code, r.stdout.slice(0, 30), r.stderr.slice(0, 100)])));

  // ---- MAJOR-3 + MINOR-4:项目清单/入口错误 + --json --verdict-out;无命令 --verdict/--verdict-out ----
  const projBad149 = fs.realpathSync(mkDir149('projbad149'));
  const projBadOut149 = path.join(D149, 'pjbad.json');
  const pb149 = runMing(['check', '--json', '--verdict-out', projBadOut149], { cwd: projBad149, env: E0_149 });
  const projBad2_149 = fs.realpathSync(mkDir149('projbad2_149'));
  const projBad2Out149 = path.join(D149, 'pjbad2.json');
  const pb2_149 = runMing(['check', '--json', '--verdict-out', projBad2Out149], { cwd: projBad2_149, env: E0_149 });
  const ncv149 = run149(['--verdict']);
  const ncv2_149 = run149(['--verdict-out', 'x_nc.json']);
  const ncv3_149 = run149(['--verdict', '--json']);
  check('v149.36:项目清单/入口错误 + --json --verdict-out:stderr 具名 exit1、stdout 空、不写文件;无命令 ming --verdict/--verdict-out 走「只用于 ming check/缺少 check 命令」(非未知命令)',
    pb149.code === 1 && pb149.stdout === '' && pb149.stderr.includes('入口文件不存在') && !fs.existsSync(projBadOut149)
      && pb2_149.code === 1 && pb2_149.stdout === '' && pb2_149.stderr.includes('M5001') && !fs.existsSync(projBad2Out149)
      && ncv149.code === 1 && ncv149.stdout === '' && ncv149.stderr.includes('--verdict 只用于 ming check') && ncv149.stderr.includes('缺少 check 命令')
      && ncv2_149.code === 1 && ncv2_149.stdout === '' && ncv2_149.stderr.includes('--verdict-out 只用于 ming check') && ncv2_149.stderr.includes('缺少 check 命令')
      && ncv3_149.code === 1 && ncv3_149.stdout === '' && ncv3_149.stderr.includes('缺少 check 命令')
      && !fs.existsSync(path.join(D149, 'x_nc.json')),
    JSON.stringify({
      pb: [pb149.code, pb149.stdout.slice(0, 40), pb149.stderr.slice(0, 100)],
      pb2: [pb2_149.code, pb2_149.stdout.slice(0, 40), pb2_149.stderr.slice(0, 100)],
      ncv: [ncv149.code, ncv149.stdout.slice(0, 40), ncv149.stderr.slice(0, 100)],
      ncv2: [ncv2_149.code, ncv2_149.stdout.slice(0, 40), ncv2_149.stderr.slice(0, 100)],
      ncv3: [ncv3_149.code, ncv3_149.stdout.slice(0, 40), ncv3_149.stderr.slice(0, 100)],
    }));

  try { fs.rmSync(D149, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

