secBegin('147');
{
  // C2(plan §26.4):ming build --target web = CLI 文件/项目模式 + 产物 schema/确定性/无外链 +
  // Node import 产物 ming-web.js 实例化 wasm 与 ming run --tree 对照 + 错误路径 + 非 build --target 拒绝 + AOT build 回归。
  // 无端口/无监听 → PAR_GROUPS 组3。
  const web147 = await import('../src/webtarget.js');
  const D147 = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-sec147-'));
  const prog147 = path.join(D147, 'prog.ming');
  const src147 = [
    'fn fib(n: i64) -> i64 { if n <= 1 { return n; } return fib(n - 1) + fib(n - 2); }',
    'fn gcd(a: i64, b: i64) -> i64 { let mut x: i64 = a; let mut y: i64 = b; while y != 0 { let t: i64 = x % y; x = y; y = t; } return x; }',
    'fn addf(a: f64, b: f64) -> f64 { return a + b; }',
    'fn greet(name: str) -> str { return "hi " + name; }',
    'fn main() with io {',
    '    print(str(fib(10)));',
    '    print(str(fib(20)));',
    '    print(str(gcd(48, 18)));',
    '    print(str(addf(0.5, 0.25)));',
    '    print(greet("ming"));',
    '}',
    '',
  ].join('\n');
  fs.writeFileSync(prog147, src147, 'utf8');
  const TITLE147 = 'Sec147 <b>&"q"';
  const FILES147 = ['index.html', 'ming-web.js', 'program.json', 'app.wasm'];

  check('v147.1:webtarget 模块协议版本与 API(WEB_TARGET_VERSION=1 / buildWebTarget / renderWebTarget / webExportList)',
    web147.WEB_TARGET_VERSION === 1 && typeof web147.buildWebTarget === 'function' && typeof web147.renderWebTarget === 'function' && typeof web147.webExportList === 'function');

  // ---- CLI 文件模式 + --out + --title ----
  const out1 = path.join(D147, 'out1');
  const r1 = runMing(['build', '--target', 'web', prog147, '--out', out1, '--title', TITLE147]);
  check('v147.2:CLI build --target web <file> --out <dir> --title 产出四件套(exit 0,人读清单含 index.html)',
    r1.code === 0 && FILES147.every((n) => fs.existsSync(path.join(out1, n))) && r1.stdout.includes('web 目标构建通过')
      && r1.stdout.includes('index.html') && r1.stdout.includes(path.join(out1, 'index.html')),
    JSON.stringify({ code: r1.code, out: r1.stdout.slice(0, 200), err: r1.stderr.slice(0, 200) }));

  const pj1 = JSON.parse(fs.readFileSync(path.join(out1, 'program.json'), 'utf8'));
  const fn147 = (n) => pj1.functions.find((f) => f.name === n);
  check('v147.3:program.json schema target/version/ming/title + 声明序 fib,gcd,addf,greet,main',
    pj1.target === 'web' && pj1.version === 1 && pj1.ming === JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version
      && pj1.title === TITLE147 && pj1.functions.map((f) => f.name).join(',') === 'fib,gcd,addf,greet,main',
    JSON.stringify({ target: pj1.target, title: pj1.title, names: pj1.functions.map((f) => f.name) }));
  check('v147.4:program.json 中 fib/gcd/addf/greet wasm:true(exportName/nParams/类型),main wasm:false',
    fn147('fib')?.wasm === true && /^m\d+$/.test(fn147('fib').exportName) && fn147('fib').nParams === 1 && fn147('fib').params.join(',') === 'i64' && fn147('fib').ret === 'i64'
      && fn147('gcd')?.wasm === true && fn147('gcd').nParams === 2 && fn147('gcd').params.join(',') === 'i64,i64'
      && fn147('addf')?.wasm === true && fn147('addf').params.join(',') === 'f64,f64' && fn147('addf').ret === 'f64'
      && fn147('greet')?.wasm === true && fn147('greet').params.join(',') === 'str' && fn147('greet').ret === 'str'
      && fn147('main')?.wasm === false && fn147('main').reason === '不在 wasm 机会集合',
    JSON.stringify(pj1.functions));

  const html147 = fs.readFileSync(path.join(out1, 'index.html'), 'utf8');
  const wasmB64_147 = Buffer.from(fs.readFileSync(path.join(out1, 'app.wasm'))).toString('base64');
  check('v147.5:index.html 无外链/CDN、含 4 张函数卡片/按钮/输入与内联 app.wasm base64',
    !/https?:\/\//i.test(html147) && !/<script[^>]*\bsrc=/i.test(html147) && !/<link[^>]*\bhref=/i.test(html147)
      && (html147.match(/data-ming-fn="/g) || []).length === 4 && (html147.match(/<button type="submit">调用<\/button>/g) || []).length === 4
      && (html147.match(/type="number"/g) || []).length === 5 && (html147.match(/type="text"/g) || []).length === 1
      && html147.includes(`const WASM_BASE64 = "${wasmB64_147}";`),
    JSON.stringify({ cards: (html147.match(/data-ming-fn="/g) || []).length, nNum: (html147.match(/type="number"/g) || []).length }));
  check('v147.6:--title 自定义并 HTML 转义(< > & " 不原样进入标记;program.json 保留原值)',
    html147.includes('Sec147 &lt;b&gt;&amp;&quot;q&quot;') && !html147.split('<script>')[0].includes('Sec147 <b>&"q"')
      && pj1.title === TITLE147,
    html147.slice(html147.indexOf('<h1>'), html147.indexOf('<h1>') + 120));

  // ---- 确定性 + 忽略不适用旗标 ----
  const out2 = path.join(D147, 'out2');
  const r2 = runMing(['build', '--target', 'web', prog147, '--out', out2, '--title', TITLE147, '--with-source', '--no-opt', '--no-dist']);
  const diff147 = r2.code === 0 ? FILES147.filter((n) => Buffer.compare(fs.readFileSync(path.join(out1, n)), fs.readFileSync(path.join(out2, n))) !== 0) : FILES147.slice();
  check('v147.7:两次构建四件逐字节相同;--with-source/--no-opt/--no-dist 在 web 目标下忽略(stderr 注明,不崩)',
    r2.code === 0 && diff147.length === 0 && r2.stderr.includes('[web] 忽略') && r2.stderr.includes('--with-source') && r2.stderr.includes('--no-opt') && r2.stderr.includes('--no-dist'),
    JSON.stringify({ code: r2.code, diff: diff147, err: r2.stderr.slice(0, 160) }));

  // ---- --json 协议 ----
  const out3 = path.join(D147, 'out3');
  const rJson147 = runMing(['build', '--target', 'web', prog147, '--out', out3, '--title', 'Json147', '--json']);
  let j147 = null; try { j147 = JSON.parse(rJson147.stdout); } catch { /* 断言报错 */ }
  check('v147.8:--json stdout 合法 JSON(ok:true/target:web/out/files 四件/manifest 概要含 wasm_functions:4),stderr 为空',
    rJson147.code === 0 && j147 && j147.ok === true && j147.target === 'web' && path.resolve(j147.out) === path.resolve(out3) && Array.isArray(j147.files) && j147.files.length === 4
      && j147.files.every((p) => fs.existsSync(p)) && j147.manifest && j147.manifest.title === 'Json147' && j147.manifest.wasm_functions === 4
      && j147.manifest.total_functions === 5 && j147.manifest.functions.find((f) => f.name === 'fib')?.exportName && j147.manifest.functions.find((f) => f.name === 'main')?.wasm === false
      && rJson147.stderr === '',
    JSON.stringify({ code: rJson147.code, j: j147 && { ok: j147.ok, out: j147.out, files: j147.files?.length, manifest: j147.manifest && { title: j147.manifest.title, wf: j147.manifest.wasm_functions } }, err: rJson147.stderr.slice(0, 120) }));

  // ---- Node import 产物运行时 ----
  const glue147 = await import(pathToFileURL(path.join(out1, 'ming-web.js')).href + '?sec147=1');
  const rt147 = glue147.createRuntime(fs.readFileSync(path.join(out1, 'app.wasm')));
  const wmod147 = new WebAssembly.Module(fs.readFileSync(path.join(out1, 'app.wasm')));
  const imp147 = WebAssembly.Module.imports(wmod147);
  check('v147.9:Node import 产物 ming-web.js → createRuntime 实例化,全部 wasm imports(module=ming)由 glue 覆盖',
    glue147.program && glue147.program.target === 'web' && rt147 && rt147.exports && rt147.memory instanceof WebAssembly.Memory
      && imp147.length === 86 && imp147.every((i) => i.module === 'ming' && typeof rt147.imports[i.name] === 'function'),
    JSON.stringify({ imports: imp147.length, missing: imp147.filter((i) => typeof rt147.imports[i.name] !== 'function').map((i) => i.name) }));
  check('v147.10:web runtime fib(10)=55、fib(20)=6765、gcd(48,18)=6、addf(0.5,0.25)=0.75、greet("ming")="hi ming"',
    rt147.call('fib', [10]) === '55' && rt147.call('fib', [20]) === '6765' && rt147.call('gcd', [48, 18]) === '6'
      && rt147.call('addf', [0.5, 0.25]) === '0.75' && rt147.call('greet', ['ming']) === 'hi ming' && rt147.callRaw('fib', [10]) === 55n,
    JSON.stringify({ fib: rt147.call('fib', [10]), gcd: rt147.call('gcd', [48, 18]), addf: rt147.call('addf', [0.5, 0.25]), greet: rt147.call('greet', ['ming']) }));

  // ---- 端到端对比:web runtime vs ming run --tree / --no-wasm / 默认 ----
  const rTree147 = runMing(['run', prog147, '--tree']);
  const rNoWasm147 = runMing(['run', prog147, '--no-wasm']);
  const rDef147 = runMing(['run', prog147]);
  const treeLines147 = rTree147.stdout.replace(/\n$/, '').split('\n');
  const rtLines147 = [rt147.call('fib', [10]), rt147.call('fib', [20]), rt147.call('gcd', [48, 18]), rt147.call('addf', [0.5, 0.25]), rt147.call('greet', ['ming'])];
  check('v147.11:web runtime 输出逐行 = ming run --tree 输出(55/6765/6/0.75/hi ming)',
    rTree147.code === 0 && JSON.stringify(treeLines147) === JSON.stringify(rtLines147) && JSON.stringify(treeLines147) === JSON.stringify(['55', '6765', '6', '0.75', 'hi ming']),
    JSON.stringify({ tree: treeLines147, rt: rtLines147 }));
  check('v147.12:--no-wasm 与默认 VM+wasm 输出均与 --tree 逐字一致(三引擎一致)',
    rNoWasm147.code === 0 && rDef147.code === 0 && rNoWasm147.stdout === rTree147.stdout && rDef147.stdout === rTree147.stdout,
    JSON.stringify({ tree: rTree147.stdout, nowasm: rNoWasm147.stdout, def: rDef147.stdout }));

  // ---- 无 eligible 函数 ----
  const noel147 = path.join(D147, 'noel.ming');
  fs.writeFileSync(noel147, 'fn main() with io { print("hi"); }\n', 'utf8');
  const noelOut = path.join(D147, 'noel-out');
  const rNoel147 = runMing(['build', '--target', 'web', noel147, '--out', noelOut]);
  const rNoelJ147 = runMing(['build', '--target', 'web', noel147, '--out', noelOut, '--json']);
  let jNoel147 = null; try { jNoel147 = JSON.parse(rNoelJ147.stdout); } catch { /* 断言报错 */ }
  check('v147.13:无 eligible 程序 → exit 1 具名"没有 wasm 可资格函数",JSON {ok:false,error},不产生输出目录/半成品',
    rNoel147.code === 1 && rNoel147.stderr.includes('web 目标:') && rNoel147.stderr.includes('没有 wasm 可资格函数')
      && rNoelJ147.code === 1 && jNoel147 && jNoel147.ok === false && jNoel147.error.includes('没有 wasm 可资格函数')
      && !fs.existsSync(noelOut),
    JSON.stringify({ code: rNoel147.code, err: rNoel147.stderr.slice(0, 160), j: jNoel147, exists: fs.existsSync(noelOut) }));

  // ---- checker 诊断 error 前置 ----
  const bad147 = path.join(D147, 'bad.ming');
  fs.writeFileSync(bad147, 'fn f(x: i64) -> i64 { return "s"; }\nfn main() with io { print(str(f(1))); }\n', 'utf8');
  const badOut147 = path.join(D147, 'bad-out');
  const rBad147 = runMing(['build', '--target', 'web', bad147, '--out', badOut147]);
  const rBadJ147 = runMing(['build', '--target', 'web', bad147, '--out', badOut147, '--json']);
  let jBad147 = null; try { jBad147 = JSON.parse(rBadJ147.stdout); } catch { /* 断言报错 */ }
  check('v147.14:类型错程序 → 诊断 M3002 exit 1(人读 stderr / --json {ok:false,diagnostics}),不产 web 产物/目录',
    rBad147.code === 1 && rBad147.stderr.includes('M3002') && rBadJ147.code === 1 && jBad147 && jBad147.ok === false
      && Array.isArray(jBad147.diagnostics) && jBad147.diagnostics.some((d) => d.code === 'M3002')
      && !fs.existsSync(badOut147),
    JSON.stringify({ code: rBad147.code, err: rBad147.stderr.slice(0, 120), j: jBad147 && { ok: jBad147.ok, codes: jBad147.diagnostics?.map((d) => d.code) }, exists: fs.existsSync(badOut147) }));

  // ---- 未知 target / 缺值 / 旗标冲突 ----
  const nopeOut147 = path.join(D147, 'nope-out');
  const rNope147 = runMing(['build', '--target', 'nope', prog147, '--out', nopeOut147]);
  const rNopeJ147 = runMing(['build', '--target', 'nope', prog147, '--out', nopeOut147, '--json']);
  let jNope147 = null; try { jNope147 = JSON.parse(rNopeJ147.stdout); } catch { /* 断言报错 */ }
  check('v147.15:--target nope → exit 1 具名"未知目标 "nope"(可用: web)";--json {ok:false,error};不产输出目录',
    rNope147.code === 1 && rNope147.stderr.includes('未知目标 "nope"') && rNope147.stderr.includes('可用: web')
      && rNopeJ147.code === 1 && jNope147 && jNope147.ok === false && jNope147.error.includes('未知目标')
      && !fs.existsSync(nopeOut147),
    JSON.stringify({ code: rNope147.code, err: rNope147.stderr.slice(0, 120), j: jNope147, exists: fs.existsSync(nopeOut147) }));
  const rMiss147 = runMing(['build', '--target']);
  const rMissJ147 = runMing(['build', '--target', '--json']);
  const rEmpty147 = runMing(['build', '--target', 'web', '--out', path.join(D147, 'x'), '--title']);
  check('v147.16:--target/--title 缺值 → exit 1 具名"需要一个值"(不吞后续 --json 旗标)',
    rMiss147.code === 1 && rMiss147.stderr.includes('--target 需要一个值')
      && rMissJ147.code === 1 && rMissJ147.stderr.includes('--target 需要一个值')
      && rEmpty147.code === 1 && rEmpty147.stderr.includes('--title 需要一个值'),
    JSON.stringify({ a: [rMiss147.code, rMiss147.stderr.slice(0, 80)], b: [rMissJ147.code, rMissJ147.stderr.slice(0, 80)], c: [rEmpty147.code, rEmpty147.stderr.slice(0, 80)] }));
  const rCC147 = runMing(['build', '--target', 'web', prog147, '--out', path.join(D147, 'cc-out'), '--clean-cache']);
  check('v147.17:--clean-cache 与 --target web 互斥 → exit 1 具名且不产目录',
    rCC147.code === 1 && rCC147.stderr.includes('--clean-cache') && rCC147.stderr.includes('不适用') && !fs.existsSync(path.join(D147, 'cc-out')),
    JSON.stringify({ code: rCC147.code, err: rCC147.stderr.slice(0, 140) }));
  const rExF147 = runMing(['build', '--target', 'web', prog147, noel147, '--out', path.join(D147, 'extra-out')]);
  check('v147.18:build --target web 多个位置参数 → exit 1 具名"最多接受一个入口文件",不产目录',
    rExF147.code === 1 && rExF147.stderr.includes('最多接受一个入口文件') && !fs.existsSync(path.join(D147, 'extra-out')),
    JSON.stringify({ code: rExF147.code, err: rExF147.stderr.slice(0, 120) }));

  // ---- 项目模式(ming.toml 入口) ----
  const P147 = path.join(D147, 'proj');
  fs.mkdirSync(P147, { recursive: true });
  fs.writeFileSync(path.join(P147, 'ming.toml'), '[project]\nname = "webproj147"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
  fs.writeFileSync(path.join(P147, 'main.ming'), 'fn sq(x: i64) -> i64 { return x * x; }\nfn main() with io { print(str(sq(7))); }\n', 'utf8');
  const rProj147 = runMing(['build', '--target', 'web', '--title', 'Proj147'], { cwd: P147 });
  const projWeb147 = path.join(P147, 'dist', 'web');
  let pjProj147 = null; try { pjProj147 = JSON.parse(fs.readFileSync(path.join(projWeb147, 'program.json'), 'utf8')); } catch { /* 断言报错 */ }
  check('v147.19:项目模式(build --target web 无位置参数 + ming.toml)→ 默认输出 <项目根>/dist/web 四件,sq wasm:true/main false',
    rProj147.code === 0 && FILES147.every((n) => fs.existsSync(path.join(projWeb147, n)))
      && pjProj147 && pjProj147.title === 'Proj147' && pjProj147.functions.find((f) => f.name === 'sq')?.wasm === true
      && pjProj147.functions.find((f) => f.name === 'main')?.wasm === false,
    JSON.stringify({ code: rProj147.code, out: rProj147.stdout.slice(0, 120), err: rProj147.stderr.slice(0, 160), exists: fs.existsSync(projWeb147) }));

  // ---- 非 build/cc 命令带 --target 拒绝 ----
  const rRunT147 = runMing(['run', prog147, '--target', 'web']);
  const rChkT147 = runMing(['check', prog147, '--target', 'web']);
  const rTestT147 = runMing(['test', prog147, '--target', 'web']);
  check('v147.20:非 build/cc 命令带 --target → exit 1 具名拒绝(run/check/test 均不静默忽略)',
    [rRunT147, rChkT147, rTestT147].every((r) => r.code === 1 && r.stderr.includes('--target 只用于') && r.stderr.includes('不支持 --target')),
    JSON.stringify([rRunT147.stderr.slice(0, 80), rChkT147.stderr.slice(0, 80), rTestT147.stderr.slice(0, 80)]));

  // ---- 既有 ming build(无 --target)回归 ----
  const P147b = path.join(D147, 'proj-aot');
  fs.mkdirSync(P147b, { recursive: true });
  fs.writeFileSync(path.join(P147b, 'ming.toml'), '[project]\nname = "aot147"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
  fs.writeFileSync(path.join(P147b, 'main.ming'), 'fn main() with io { print("aot"); }\n', 'utf8');
  const rOld147 = runMing(['build'], { cwd: P147b });
  const rOldJ147 = runMing(['build', '--json'], { cwd: P147b });
  let jOld147 = null; try { jOld147 = JSON.parse(rOldJ147.stdout); } catch { /* 断言报错 */ }
  check('v147.21:既有 ming build(无 --target)行为不变:dist AOT 产物 + 退出码 0 + 文本/JSON 口径(cache_hit)',
    rOld147.code === 0 && rOld147.stdout.includes('构建通过') && fs.existsSync(path.join(P147b, 'dist', 'app.bytecode.json'))
      && fs.existsSync(path.join(P147b, 'dist', 'ming-app.mjs')) && fs.existsSync(path.join(P147b, 'dist', '.ming-dist.json'))
      && rOldJ147.code === 0 && jOld147 && jOld147.ok === true && jOld147.cache === 'hit' && jOld147.cache_hit === true,
    JSON.stringify({ code: rOld147.code, out: rOld147.stdout.slice(0, 120), j: jOld147 && { ok: jOld147.ok, cache: jOld147.cache }, err: rOld147.stderr.slice(0, 120) }));

  // ---- 示例文件存在性与快速检查(§78 清单已由 C3 纳入) ----
  const ex147 = path.join(ROOT, 'examples', 'web_fib.ming');
  check('v147.22:examples/web_fib.ming 可 ming check 且示例 run --tree 输出 55',
    fs.existsSync(ex147) && runMing(['check', ex147]).code === 0 && runMing(['run', ex147, '--tree']).stdout === '55\n',
    JSON.stringify({ exists: fs.existsSync(ex147) }));

  try { fs.rmSync(D147, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

