// ===================== 137. plan §24 Wave 2 B1:explain / effects / LSP hover(std 调用点可见性) =====================
secBegin('137');
{
  const v137 = path.join(TMP, 'v137');
  fs.mkdirSync(v137, { recursive: true });
  const W137 = (name, src) => {
    const f = path.join(v137, name);
    fs.writeFileSync(f, src, 'utf8');
    return f;
  };
  const src137 = [
    'use std.net;',
    'fn add(a: i64, b: i64) -> i64 {',
    '    return a + b;',
    '}',
    'fn pure(x: i64) -> i64 {',
    '    return x + 1;',
    '}',
    'fn fetch() with net {',
    '    let r = net.http_get("http://example.com/x");',
    '    return add(1, pure(2));',
    '}',
    '',
  ].join('\n');
  const f137 = W137('calls.ming', src137);
  const { explainAt, effectsOfFile } = await import('../src/explain.js');

  // ---- CLI explain:std 调用(行模式)----
  const eStd = runMing(['explain', `${f137}:9`]);
  check('v137.1:explain 行模式命中 std 调用 net.http_get(文本含 kind/callee/signature/effects/panics/cost)',
    eStd.code === 0
    && eStd.stdout.includes('  std std.net.http_get')
    && eStd.stdout.includes('signature: fn http_get(a: str) -> Result[(i64, Untrusted[str]), str]')
    && /effects:\s+net/.test(eStd.stdout)
    && /panics:\s+.*M3056/.test(eStd.stdout)
    && /cost:\s+\S+/.test(eStd.stdout),
    `code=${eStd.code} out=${eStd.stdout.slice(0, 400)} err=${eStd.stderr.slice(0, 200)}`);
  const eStdJ = runMing(['explain', `${f137}:9`, '--json']);
  let jStd = null; try { jStd = JSON.parse(eStdJ.stdout); } catch { /* 断言报错 */ }
  check('v137.2:explain --json:纯 JSON、ok/found/kind/callee/signature/effects/panics/cost 齐备',
    eStdJ.code === 0 && !!jStd && jStd.ok === true && jStd.found === true
    && jStd.kind === 'std' && jStd.callee === 'std.net.http_get'
    && jStd.signature === 'fn http_get(a: str) -> Result[(i64, Untrusted[str]), str]'
    && Array.isArray(jStd.effects) && jStd.effects.join(',') === 'net'
    && typeof jStd.panics === 'string' && jStd.panics.includes('M3056')
    && typeof jStd.cost === 'string' && jStd.cost.length > 0
    && eStdJ.stderr === '',
    `code=${eStdJ.code} json=${JSON.stringify(jStd).slice(0, 400)} err=${eStdJ.stderr.slice(0, 200)}`);

  // ---- CLI explain:本地函数调用(行:列)----
  const eLocal = runMing(['explain', `${f137}:10:12`]);
  check('v137.3:explain 本地函数调用(行:列)→ kind fn、签名、effects 无、panics/cost 无静态元数据 + note',
    eLocal.code === 0 && eLocal.stdout.includes('  fn add')
    && eLocal.stdout.includes('signature: fn add(a: i64, b: i64) -> i64')
    && /effects:\s+无/.test(eLocal.stdout)
    && /panics:\s+\(无静态元数据\)/.test(eLocal.stdout)
    && /cost:\s+\(无静态元数据\)/.test(eLocal.stdout)
    && eLocal.stdout.includes('用户函数无静态元数据'),
    `code=${eLocal.code} out=${eLocal.stdout.slice(0, 400)} err=${eLocal.stderr.slice(0, 200)}`);
  const eLine = runMing(['explain', `${f137}:10`]);
  check('v137.4:explain 行模式(列省略)取最内层调用 → add(1, pure(2)) 选中 pure',
    eLine.code === 0 && eLine.stdout.includes(':10:19  fn pure')
    && eLine.stdout.includes('signature: fn pure(x: i64) -> i64'),
    `code=${eLine.code} out=${eLine.stdout.slice(0, 300)} err=${eLine.stderr.slice(0, 160)}`);

  // ---- 无调用位置 / 格式 / 文件不存在 / 语法错误 ----
  const eNone = runMing(['explain', `${f137}:3`]);
  const eNoneJ = runMing(['explain', `${f137}:3`, '--json']);
  let jNone = null; try { jNone = JSON.parse(eNoneJ.stdout); } catch { /* 断言报错 */ }
  check('v137.5:无调用位置 exit 1 具名(人读 stderr / JSON {ok:false,error})',
    eNone.code === 1 && eNone.stdout === '' && eNone.stderr.includes('该位置没有函数调用')
    && eNoneJ.code === 1 && !!jNone && jNone.ok === false && /该位置没有函数调用/.test(jNone.error),
    `code=${eNone.code}/${eNoneJ.code} err=${eNone.stderr.slice(0, 160)} json=${JSON.stringify(jNone).slice(0, 160)}`);
  const badSpecs = ['', `${f137}`, `${f137}:abc`, `${f137}:0`, `${f137}:9:0`];
  const badRes = badSpecs.map((s) => runMing(['explain', s]));
  check('v137.6:坏 <file>:<line> 格式(缺行/非数字/0 行/0 列)全部 exit 1 且具名"位置格式错误"',
    badRes.every((r) => r.code === 1 && /位置格式错误/.test(r.stderr)),
    badRes.map((r, i) => `${i}:${r.code}:${r.stderr.slice(0, 70)}`).join(' | '));
  const eBadJ = runMing(['explain', `${f137}:abc`, '--json']);
  let jBadSpec = null; try { jBadSpec = JSON.parse(eBadJ.stdout); } catch { /* 断言报错 */ }
  check('v137.7:坏格式 --json → exit 1 且 stdout 纯 JSON {ok:false,error}',
    eBadJ.code === 1 && !!jBadSpec && jBadSpec.ok === false && /位置格式错误/.test(jBadSpec.error),
    `code=${eBadJ.code} json=${JSON.stringify(jBadSpec).slice(0, 200)}`);
  const missing137 = path.join(v137, 'nope.ming');
  const eMiss = runMing(['explain', `${missing137}:1`]);
  const eMissJ = runMing(['explain', `${missing137}:1`, '--json']);
  let jMiss = null; try { jMiss = JSON.parse(eMissJ.stdout); } catch { /* 断言报错 */ }
  check('v137.8:文件不存在 explain exit 1 具名(人读 stderr "文件不存在" / JSON {ok:false,error})',
    eMiss.code === 1 && /文件不存在/.test(eMiss.stderr)
    && eMissJ.code === 1 && !!jMiss && jMiss.ok === false && /文件不存在/.test(jMiss.error),
    `code=${eMiss.code}/${eMissJ.code} err=${eMiss.stderr.slice(0, 160)} json=${JSON.stringify(jMiss).slice(0, 160)}`);
  const fBad = W137('bad.ming', 'fn main( {\n');
  const eBad = runMing(['explain', `${fBad}:1`]);
  const eBadJson = runMing(['explain', `${fBad}:1`, '--json']);
  let jParseErr = null; try { jParseErr = JSON.parse(eBadJson.stdout); } catch { /* 断言报错 */ }
  check('v137.9:语法错误文件 explain exit 1、错误含 语法错误 + M 码;JSON {ok:false,error}',
    eBad.code === 1 && /语法错误/.test(eBad.stderr) && /M\d{4}/.test(eBad.stderr)
    && eBadJson.code === 1 && !!jParseErr && jParseErr.ok === false
    && /语法错误/.test(jParseErr.error) && /M\d{4}/.test(jParseErr.error),
    `code=${eBad.code}/${eBadJson.code} err=${eBad.stderr.slice(0, 200)} json=${JSON.stringify(jParseErr).slice(0, 200)}`);

  // ---- CLI effects:文本 / JSON / 无效果函数 / 无顶层 fn / 错误路径 ----
  const fx = runMing(['effects', f137]);
  check('v137.10:effects 文本按函数列出(声明序、行号、签名、effects;无效果函数显示 无)',
    fx.code === 0
    && fx.stdout.includes('fn add(a: i64, b: i64) -> i64  effects: 无')
    && fx.stdout.includes('fn pure(x: i64) -> i64  effects: 无')
    && fx.stdout.includes('fn fetch() with net  effects: net')
    && /^\s+2\s+/m.test(fx.stdout) && /^\s+5\s+/m.test(fx.stdout) && /^\s+8\s+/m.test(fx.stdout),
    `code=${fx.code} out=${fx.stdout.slice(0, 400)} err=${fx.stderr.slice(0, 160)}`);
  const fxJ = runMing(['effects', f137, '--json']);
  let jFx = null; try { jFx = JSON.parse(fxJ.stdout); } catch { /* 断言报错 */ }
  check('v137.11:effects --json:{ok:true,file,functions:[{name,line,signature,effects}]};3 函数声明序、无效果为 []',
    fxJ.code === 0 && !!jFx && jFx.ok === true && jFx.file === f137
    && Array.isArray(jFx.functions) && jFx.functions.map((f) => f.name).join(',') === 'add,pure,fetch'
    && jFx.functions.map((f) => f.line).join(',') === '2,5,8'
    && jFx.functions[0].signature === 'fn add(a: i64, b: i64) -> i64'
    && Array.isArray(jFx.functions[0].effects) && jFx.functions[0].effects.length === 0
    && jFx.functions[2].effects.join(',') === 'net'
    && fxJ.stderr === '',
    `code=${fxJ.code} json=${JSON.stringify(jFx).slice(0, 400)} err=${fxJ.stderr.slice(0, 160)}`);
  const fNoFn = W137('nofn.ming', 'use std.math;\n');
  const fxEmpty = runMing(['effects', fNoFn]);
  const fxEmptyJ = runMing(['effects', fNoFn, '--json']);
  let jFxEmpty = null; try { jFxEmpty = JSON.parse(fxEmptyJ.stdout); } catch { /* 断言报错 */ }
  check('v137.12:effects 无顶层 fn 文件 exit 0(文本提示 / JSON functions:[])',
    fxEmpty.code === 0 && fxEmpty.stdout.includes('没有顶层 fn')
    && fxEmptyJ.code === 0 && !!jFxEmpty && jFxEmpty.ok === true
    && Array.isArray(jFxEmpty.functions) && jFxEmpty.functions.length === 0,
    `text=${fxEmpty.code}:${JSON.stringify(fxEmpty.stdout.slice(0, 80))} json=${fxEmptyJ.code}:${JSON.stringify(jFxEmpty).slice(0, 120)}`);
  const fxMiss = runMing(['effects', missing137]);
  const fxBad = runMing(['effects', fBad]);
  const fxMissJ = runMing(['effects', missing137, '--json']);
  let jFxMiss = null; try { jFxMiss = JSON.parse(fxMissJ.stdout); } catch { /* 断言报错 */ }
  check('v137.13:effects 文件不存在/语法错误 exit 1 具名(JSON {ok:false,error})',
    fxMiss.code === 1 && /文件不存在/.test(fxMiss.stderr)
    && fxBad.code === 1 && /语法错误/.test(fxBad.stderr)
    && fxMissJ.code === 1 && !!jFxMiss && jFxMiss.ok === false && /文件不存在/.test(jFxMiss.error),
    `miss=${fxMiss.code}:${fxMiss.stderr.slice(0, 80)} bad=${fxBad.code}:${fxBad.stderr.slice(0, 80)} json=${JSON.stringify(jFxMiss).slice(0, 140)}`);

  // ---- 参数纪律 ----
  const pFlag = runMing(['explain', `${f137}:9`, '--foo']);
  const pExtra = runMing(['explain', `${f137}:9`, 'extra']);
  const pHost = runMing(['explain', `${f137}:9`, '--host', 'x']);
  const pEflag = runMing(['effects', f137, '--foo']);
  const pEextra = runMing(['effects', f137, 'extra']);
  const pEhost = runMing(['effects', f137, '--host', 'x']);
  check('v137.14:参数纪律 explain/effects:未知旗标/多余位置参数/--host 均 exit 1 具名',
    pFlag.code === 1 && /explain 不识别旗标:--foo/.test(pFlag.stderr)
    && pExtra.code === 1 && /explain 只接受一个位置参数/.test(pExtra.stderr)
    && pHost.code === 1 && /--host 只用于 ming run/.test(pHost.stderr)
    && pEflag.code === 1 && /effects 不识别旗标:--foo/.test(pEflag.stderr)
    && pEextra.code === 1 && /effects 只接受一个/.test(pEextra.stderr)
    && pEhost.code === 1 && /--host 只用于 ming run/.test(pEhost.stderr),
    `explain=${pFlag.code}:${pFlag.stderr.slice(0, 60)}|${pExtra.code}:${pExtra.stderr.slice(0, 60)}|${pHost.code}:${pHost.stderr.slice(0, 60)} effects=${pEflag.code}:${pEflag.stderr.slice(0, 60)}|${pEextra.code}:${pEextra.stderr.slice(0, 60)}|${pEhost.code}:${pEhost.stderr.slice(0, 60)}`);
  const pFlagJ = runMing(['explain', `${f137}:9`, '--foo', '--json']);
  let jFlag = null; try { jFlag = JSON.parse(pFlagJ.stdout); } catch { /* 断言报错 */ }
  check('v137.15:参数错误 --json 也是纯 JSON({ok:false,error})',
    pFlagJ.code === 1 && !!jFlag && jFlag.ok === false && /不识别旗标/.test(jFlag.error),
    `code=${pFlagJ.code} json=${JSON.stringify(jFlag).slice(0, 160)}`);

  // ---- 直接 import src/explain.js 的单测 ----
  const aNone = explainAt('m.ming', src137, 3);
  check('v137.16:explainAt 无调用 → {ok:true,found:false}',
    aNone.ok === true && aNone.found === false && Object.keys(aNone).length === 2,
    JSON.stringify(aNone));
  const aLine = explainAt('m.ming', src137, 10);
  const aAdd = explainAt('m.ming', src137, 10, 12);
  const aPure = explainAt('m.ming', src137, 10, 19);
  check('v137.17:explainAt 最内层定位:行模式 → pure;col 12 → add;col 19 → pure;本地函数字段形态',
    aLine.kind === 'fn' && aLine.callee === 'pure'
    && aAdd.kind === 'fn' && aAdd.callee === 'add'
    && aAdd.signature === 'fn add(a: i64, b: i64) -> i64'
    && Array.isArray(aAdd.effects) && aAdd.effects.length === 0
    && aAdd.panics === null && aAdd.cost === null
    && typeof aAdd.note === 'string' && aAdd.note.includes('用户函数无静态元数据')
    && aPure.kind === 'fn' && aPure.callee === 'pure',
    `line=${aLine.callee} add=${aAdd.kind}/${aAdd.callee} pure=${aPure.callee}`);
  const srcAlias = ['use std.net as nt;', 'fn main() with net {', '    nt.http_get("u");', '}', ''].join('\n');
  const aAlias = explainAt('a.ming', srcAlias, 3);
  const srcStdFull = ['fn main() with net {', '    std.net.http_get("u");', '}', ''].join('\n');
  const aStdFull = explainAt('a.ming', srcStdFull, 2);
  const srcModShort = ['use std.net;', 'fn main() with net {', '    net.http_get("u");', '}', ''].join('\n');
  const aModShort = explainAt('a.ming', srcModShort, 3);
  check('v137.18:explainAt std 解析:use 别名 / std.<mod>.<fn> / use std.<mod> 后 <mod>.<fn> 均 → kind std、callee 规范化 std.net.http_get',
    aAlias.kind === 'std' && aAlias.callee === 'std.net.http_get'
    && aAlias.signature === 'fn http_get(a: str) -> Result[(i64, Untrusted[str]), str]'
    && Array.isArray(aAlias.effects) && aAlias.effects.join(',') === 'net'
    && typeof aAlias.panics === 'string' && aAlias.panics.includes('M3056')
    && typeof aAlias.cost === 'string' && aAlias.cost.length > 0
    && aStdFull.kind === 'std' && aStdFull.callee === 'std.net.http_get'
    && aModShort.kind === 'std' && aModShort.callee === 'std.net.http_get',
    `alias=${aAlias.kind}/${aAlias.callee} full=${aStdFull.kind}/${aStdFull.callee} short=${aModShort.kind}/${aModShort.callee}`);
  const aBuiltin = explainAt('b.ming', 'fn main() with io { print("x"); }\n', 1);
  const aMethod = explainAt('u.ming', 'fn main() with io { let v = [1, 2]; v.push(3); }\n', 1);
  check('v137.19:explainAt 内建 print → kind builtin(effects io);方法调用 v.push → unresolved + note、signature/panics/cost null',
    aBuiltin.kind === 'builtin' && aBuiltin.callee === 'print'
    && Array.isArray(aBuiltin.effects) && aBuiltin.effects.join(',') === 'io'
    && aMethod.kind === 'unresolved' && aMethod.callee === 'v.push'
    && aMethod.signature === null && Array.isArray(aMethod.effects) && aMethod.effects.length === 0
    && aMethod.panics === null && aMethod.cost === null
    && typeof aMethod.note === 'string' && aMethod.note.length > 0,
    `builtin=${aBuiltin.kind}/${aBuiltin.callee}/${aBuiltin.effects} method=${aMethod.kind}/${aMethod.callee}/${aMethod.signature}/${aMethod.note}`);
  const aParseErr = explainAt('e.ming', 'fn main( {\n', 1);
  const aLexErr = explainAt('e.ming', 'fn main() with io { print("oops); }\n', 1);
  const fxParseErr = effectsOfFile('e.ming', 'fn main( {\n');
  check('v137.20:explainAt/effectsOfFile 错误形态 → {ok:false,error}(语法错误含 M 码;词法错误亦捕获不抛)',
    aParseErr.ok === false && typeof aParseErr.error === 'string' && /语法错误/.test(aParseErr.error) && /M\d{4}/.test(aParseErr.error)
    && aLexErr.ok === false && typeof aLexErr.error === 'string' && aLexErr.error.length > 0
    && fxParseErr.ok === false && typeof fxParseErr.error === 'string',
    `parse=${JSON.stringify(aParseErr).slice(0, 160)} lex=${JSON.stringify(aLexErr).slice(0, 160)} fx=${JSON.stringify(fxParseErr).slice(0, 120)}`);
  const fxDirect = effectsOfFile('m.ming', src137);
  check('v137.21:effectsOfFile 直接调用 → {ok:true,functions:[{name,line,signature,effects}]}(3 顶层 fn、声明序、无效果为 [])',
    fxDirect.ok === true && Array.isArray(fxDirect.functions) && fxDirect.functions.length === 3
    && fxDirect.functions.map((f) => f.name).join(',') === 'add,pure,fetch'
    && fxDirect.functions.map((f) => f.line).join(',') === '2,5,8'
    && fxDirect.functions[0].signature === 'fn add(a: i64, b: i64) -> i64'
    && fxDirect.functions[0].effects.length === 0
    && fxDirect.functions[2].effects.join(',') === 'net',
    JSON.stringify(fxDirect).slice(0, 400));
  const srcEff = ['fn work() with io, net {', '    print("x");', '}', 'fn main() with io, net {', '    work();', '}', ''].join('\n');
  const aWork = explainAt('w.ming', srcEff, 5);
  const fxWork = effectsOfFile('w.ming', srcEff);
  check('v137.22:本地函数 effects 按声明序保留(io, net),签名含 with io, net',
    aWork.kind === 'fn' && aWork.callee === 'work'
    && Array.isArray(aWork.effects) && aWork.effects.join(',') === 'io,net'
    && aWork.signature.includes('with io, net')
    && fxWork.ok === true && fxWork.functions[0].effects.join(',') === 'io,net',
    `work=${JSON.stringify(aWork.effects)} sig=${aWork.signature}`);

  // ---- LSP hover:std 调用命中 / 本地声明 hover 逐字不变 / 语法错误回退 null ----
  const lspSrc137 = ['use std.net;', 'fn main() with net {', '    net.http_get("http://example.com/x");', '}', ''].join('\n');
  const lspFile137 = W137('hover.ming', lspSrc137);
  const lspUri137 = 'file:///' + lspFile137.split(path.sep).join('/');
  const hoverBad137 = W137('hover_bad.ming', 'fn main( {\n');
  const hoverBadUri137 = 'file:///' + hoverBad137.split(path.sep).join('/');
  const frame137 = (m) => { const b = JSON.stringify(m); return `Content-Length: ${Buffer.byteLength(b)}\r\n\r\n${b}`; };
  const parseLsp137 = (out) => {
    const rs = [];
    let buf = Buffer.from(out ?? '', 'utf8');
    for (;;) {
      const sep = buf.indexOf('\r\n\r\n');
      if (sep === -1) break;
      const head = buf.slice(0, sep).toString('utf8');
      const mm = head.match(/Content-Length:\s*(\d+)/i);
      if (!mm) { buf = buf.slice(sep + 4); continue; }
      const len = Number(mm[1]);
      if (buf.length < sep + 4 + len) break;
      const body = buf.slice(sep + 4, sep + 4 + len).toString('utf8');
      buf = buf.slice(sep + 4 + len);
      try { rs.push(JSON.parse(body)); } catch { /* 坏体不计数 */ }
    }
    return rs;
  };
  const msgs137 = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    { jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: lspUri137, languageId: 'ming', version: 1, text: lspSrc137 } } },
    { jsonrpc: '2.0', id: 2, method: 'textDocument/hover', params: { textDocument: { uri: lspUri137 }, position: { line: 2, character: 6 } } },
    { jsonrpc: '2.0', id: 3, method: 'textDocument/hover', params: { textDocument: { uri: lspUri137 }, position: { line: 1, character: 3 } } },
    { jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: hoverBadUri137, languageId: 'ming', version: 1, text: 'fn main( {\n' } } },
    { jsonrpc: '2.0', id: 4, method: 'textDocument/hover', params: { textDocument: { uri: hoverBadUri137 }, position: { line: 0, character: 1 } } },
    { jsonrpc: '2.0', id: 5, method: 'shutdown', params: null },
    { jsonrpc: '2.0', method: 'exit', params: null },
  ];
  const rLsp137 = runMing(['lsp'], { stdin: msgs137.map(frame137).join('') });
  const rsLsp137 = parseLsp137(rLsp137.stdout);
  const byId137 = (i) => rsLsp137.find((x) => x.id === i);
  const stdHover137 = byId137(2)?.result?.contents?.value ?? '';
  const localHover137 = byId137(3)?.result?.contents?.value ?? '';
  check('v137.23:LSP hover std 调用 → signature + effects + panics + cost;本地声明 hover 逐字不变(旧路径)',
    rLsp137.code === 0
    && stdHover137.includes('fn http_get(a: str) -> Result[(i64, Untrusted[str]), str]')
    && stdHover137.includes('effects: net')
    && stdHover137.includes('panics: ') && stdHover137.includes('M3056')
    && stdHover137.includes('cost: ')
    && localHover137 === '```ming\nfn main() with net\n```',
    `code=${rLsp137.code} std=${JSON.stringify(stdHover137.slice(0, 220))} local=${JSON.stringify(localHover137)} err=${rLsp137.stderr.slice(0, 160)}`);
  check('v137.24:LSP hover std 路径在语法错误文件静默回退 null(旧路径行为不变)',
    rLsp137.code === 0 && byId137(4)?.result === null,
    `code=${rLsp137.code} badHover=${JSON.stringify(byId137(4)?.result)}`);

  // ---- B1 审查修复:导入语义 / 词法遮蔽 / 排他端边界 / host fn / 重复声明 / 位置校验 ----
  const srcNoUse = ['fn main() with net {', '    net.http_get("u");', '}', ''].join('\n');
  const aNoUse = explainAt('n.ming', srcNoUse, 2);
  check('v137.25:未 use 的 net.http_get(...) → unresolved + note("未导入"),不再隐式兜底',
    aNoUse.ok === true && aNoUse.found === true && aNoUse.kind === 'unresolved'
    && aNoUse.callee === 'net.http_get' && aNoUse.signature === null
    && typeof aNoUse.note === 'string' && /未导入/.test(aNoUse.note),
    JSON.stringify(aNoUse).slice(0, 240));

  const srcShadowA = [
    'use std.math;',
    'struct M { x: i64 }',
    'trait T { fn sqrt(self) -> i64; }',
    'impl T for M { fn sqrt(self) -> i64 { return self.x; } }',
    'fn main() with io {',
    '    let math = M { x: 4 };',
    '    let y = math.sqrt();',
    '}',
    '',
  ].join('\n');
  const aShadowA = explainAt('sa.ming', srcShadowA, 7);
  check('v137.26:局部变量 math 遮蔽 use std.math(形如 trait 方法 math.sqrt())→ unresolved + 遮蔽 note,不误报 std',
    aShadowA.ok === true && aShadowA.kind === 'unresolved' && aShadowA.callee === 'math.sqrt'
    && aShadowA.signature === null && aShadowA.effects.length === 0
    && typeof aShadowA.note === 'string' && /遮蔽/.test(aShadowA.note),
    JSON.stringify(aShadowA).slice(0, 240));

  const srcShadowB = [
    'use std.str;',
    'fn main() with io {',
    '    let str: Vec[str] = ["a", "b"];',
    '    let s = str.join(",");',
    '    print(s);',
    '}',
    '',
  ].join('\n');
  const aShadowB = explainAt('sb.ming', srcShadowB, 4);
  check('v137.27:局部变量 str 遮蔽 use std.str(Vec 方法 str.join)→ unresolved + 遮蔽 note,不误报 std',
    aShadowB.ok === true && aShadowB.kind === 'unresolved' && aShadowB.callee === 'str.join'
    && aShadowB.signature === null
    && typeof aShadowB.note === 'string' && /遮蔽/.test(aShadowB.note),
    JSON.stringify(aShadowB).slice(0, 240));

  const srcShadowC = [
    'fn main() with io {',
    '    fn print(x: i64) -> i64 { return x; }',
    '    let y = print(1);',
    '}',
    '',
  ].join('\n');
  const aShadowC = explainAt('sc.ming', srcShadowC, 3);
  check('v137.28:块级本地 fn print 遮蔽内建 print → kind fn(本地签名),不误报 builtin',
    aShadowC.ok === true && aShadowC.kind === 'fn' && aShadowC.callee === 'print'
    && aShadowC.signature === 'fn print(x: i64) -> i64'
    && Array.isArray(aShadowC.effects) && aShadowC.effects.length === 0
    && aShadowC.panics === null && aShadowC.cost === null,
    JSON.stringify(aShadowC).slice(0, 240));

  const srcShadowD = [
    'struct S { x: i64 }',
    'fn main() with io {',
    '    let std = S { x: 1 };',
    '    std.math.sqrt(2.0);',
    '}',
    '',
  ].join('\n');
  const aShadowD = explainAt('sd.ming', srcShadowD, 4);
  const srcShadowD2 = [
    'use std.math;',
    'fn main() with io {',
    '    fn math(x: i64) -> i64 { return x; }',
    '    math.sqrt(2.0);',
    '}',
    '',
  ].join('\n');
  const aShadowD2 = explainAt('sd2.ming', srcShadowD2, 4);
  check('v137.29:局部绑定 std 遮蔽根命名空间 / 局部 fn math 遮蔽 use std.math → 均 unresolved + 遮蔽 note',
    aShadowD.ok === true && aShadowD.kind === 'unresolved' && aShadowD.callee === 'std.math.sqrt'
    && typeof aShadowD.note === 'string' && /遮蔽/.test(aShadowD.note)
    && aShadowD2.ok === true && aShadowD2.kind === 'unresolved' && aShadowD2.callee === 'math.sqrt'
    && typeof aShadowD2.note === 'string' && /遮蔽/.test(aShadowD2.note) && /M3015/.test(aShadowD2.note),
    `D=${JSON.stringify(aShadowD).slice(0, 180)} D2=${JSON.stringify(aShadowD2).slice(0, 180)}`);

  const srcShadowParam = [
    'use std.math;',
    'fn f(math: i64) -> i64 {',
    '    return math.sqrt(2.0);',
    '}',
    '',
  ].join('\n');
  const aShadowParam = explainAt('sp.ming', srcShadowParam, 3);
  const srcShadowFor = [
    'use std.math;',
    'fn main() with io {',
    '    for math in [1, 2] {',
    '        math.sqrt(2.0);',
    '    }',
    '}',
    '',
  ].join('\n');
  const aShadowFor = explainAt('sf.ming', srcShadowFor, 4);
  const srcShadowBlock = [
    'use std.math;',
    'fn main() with io {',
    '    { let math = 1; }',
    '    math.sqrt(2.0);',
    '}',
    '',
  ].join('\n');
  const aShadowBlockEnded = explainAt('sbe.ming', srcShadowBlock, 4);
  check('v137.30:参数 / for 变量遮蔽 → unresolved;块内 let 离开块后不再遮蔽(外层 math.sqrt → std)',
    aShadowParam.kind === 'unresolved' && aShadowParam.callee === 'math.sqrt'
    && aShadowFor.kind === 'unresolved' && aShadowFor.callee === 'math.sqrt'
    && aShadowBlockEnded.kind === 'std' && aShadowBlockEnded.callee === 'std.math.sqrt',
    `param=${aShadowParam.kind}/${aShadowParam.callee} for=${aShadowFor.kind}/${aShadowFor.callee} blockEnded=${aShadowBlockEnded.kind}/${aShadowBlockEnded.callee}`);

  const lineNest = 'fn main() -> i64 { let a = outer(inner(1)); return a; }';
  const srcNest = [
    'fn outer(x: i64) -> i64 { return x; }',
    'fn inner(x: i64) -> i64 { return x; }',
    lineNest,
    '',
  ].join('\n');
  const pairAt = lineNest.indexOf('))');
  const colInnerClose = pairAt + 1;
  const colOuterClose = pairAt + 2;
  const colAfterParens = lineNest.indexOf(';', pairAt) + 1;
  const aNestInnerClose = explainAt('b.ming', srcNest, 3, colInnerClose);
  const aNestOuterClose = explainAt('b.ming', srcNest, 3, colOuterClose);
  const aNestSemi = explainAt('b.ming', srcNest, 3, colAfterParens);
  const aNestLine = explainAt('b.ming', srcNest, 3);
  check('v137.31:排他端边界 outer(inner(1)):inner 的 `)` → inner;外层 `)` → outer;`)` 后一列 `;` → found:false;行模式 → inner',
    aNestInnerClose.found === true && aNestInnerClose.callee === 'inner'
    && aNestOuterClose.found === true && aNestOuterClose.callee === 'outer'
    && aNestSemi.ok === true && aNestSemi.found === false
    && aNestLine.found === true && aNestLine.callee === 'inner',
    `inner=${aNestInnerClose.callee} outer=${aNestOuterClose.callee} semi=${JSON.stringify(aNestSemi)} line=${aNestLine.callee}`);

  const lineArgs = 'fn main() -> i64 { let a = f(g(1), 2); return a; }';
  const srcArgs = [
    'fn f(a: i64, b: i64) -> i64 { return a + b; }',
    'fn g(a: i64) -> i64 { return a; }',
    lineArgs,
    '',
  ].join('\n');
  const gAt = lineArgs.indexOf('g(1)');
  const commaAt = lineArgs.indexOf(', 2');
  const colGArg = gAt + 3;
  const colGClose = gAt + 4;
  const colComma = commaAt + 1;
  const colFClose = lineArgs.indexOf(')', commaAt) + 1;
  const aArgsComma = explainAt('b.ming', srcArgs, 3, colComma);
  const aArgsInnerArg = explainAt('b.ming', srcArgs, 3, colGArg);
  const aArgsGClose = explainAt('b.ming', srcArgs, 3, colGClose);
  const aArgsFClose = explainAt('b.ming', srcArgs, 3, colFClose);
  const aArgsLine = explainAt('b.ming', srcArgs, 3);
  check('v137.32:排他端边界 f(g(1), 2):逗号归 outer f、inner 实参 `1` 归 g、g 的 `)` 归 g、外层 `)` 归 f;行模式 → 最内层 g',
    aArgsComma.found === true && aArgsComma.callee === 'f'
    && aArgsInnerArg.found === true && aArgsInnerArg.callee === 'g'
    && aArgsGClose.found === true && aArgsGClose.callee === 'g'
    && aArgsFClose.found === true && aArgsFClose.callee === 'f'
    && aArgsLine.found === true && aArgsLine.callee === 'g',
    `comma=${aArgsComma.callee} arg=${aArgsInnerArg.callee} gClose=${aArgsGClose.callee} fClose=${aArgsFClose.callee} line=${aArgsLine.callee}`);

  const lineStdNest = 'fn main() with io { let x = std.math.abs(std.math.sqrt(4.0)); }';
  const srcStdNest = ['use std.math;', lineStdNest, ''].join('\n');
  const sqrtAt = lineStdNest.indexOf('std.math.sqrt');
  const sqrtOpenAt = lineStdNest.indexOf('(', sqrtAt);
  const stdInnerClose0 = lineStdNest.indexOf(')', sqrtOpenAt);
  const aStdNestInner = explainAt('sn.ming', srcStdNest, 2, stdInnerClose0 + 1);
  const aStdNestOuter = explainAt('sn.ming', srcStdNest, 2, stdInnerClose0 + 2);
  const aStdNestSemi = explainAt('sn.ming', srcStdNest, 2, lineStdNest.indexOf(';', stdInnerClose0) + 1);
  const aStdNestLine = explainAt('sn.ming', srcStdNest, 2);
  check('v137.33:std 嵌套边界 std.math.abs(std.math.sqrt(4.0)):inner `)` → sqrt、外层 `)` → abs、`;` → found:false、行模式 → sqrt',
    aStdNestInner.kind === 'std' && aStdNestInner.callee === 'std.math.sqrt'
    && aStdNestOuter.kind === 'std' && aStdNestOuter.callee === 'std.math.abs'
    && aStdNestSemi.ok === true && aStdNestSemi.found === false
    && aStdNestLine.kind === 'std' && aStdNestLine.callee === 'std.math.sqrt',
    `inner=${aStdNestInner.callee} outer=${aStdNestOuter.callee} semi=${JSON.stringify(aStdNestSemi)} line=${aStdNestLine.callee}`);

  const linePar = 'fn main() -> i64 { let x = foo(1, 2, 3, 4); let y = bar(); return x; }';
  const srcPar = [
    'fn foo(a: i64, b: i64, c: i64, d: i64) -> i64 { return a; }',
    'fn bar() -> i64 { return 2; }',
    linePar,
    '',
  ].join('\n');
  const aPar = explainAt('p.ming', srcPar, 3);
  check('v137.34:同行并列调用(行模式)按深度+源码序取第一个:foo(1,2,3,4); bar() → foo(不按 span 大小)',
    aPar.found === true && aPar.kind === 'fn' && aPar.callee === 'foo',
    JSON.stringify(aPar).slice(0, 200));

  const srcHost = [
    'host fn fetch(x: i64) -> str;',
    'fn main() with io, async, host {',
    '    let s = await fetch(1);',
    '    print(s);',
    '}',
    '',
  ].join('\n');
  const aHost = explainAt('h.ming', srcHost, 3);
  const fxHost = effectsOfFile('h.ming', srcHost);
  check('v137.35:host fn 纳入 effectsOfFile(signature host fn…,effects [host, async]);explainAt → kind hostfn + note(with host, async)',
    aHost.kind === 'hostfn' && aHost.callee === 'fetch'
    && aHost.signature === 'host fn fetch(x: i64) -> str'
    && Array.isArray(aHost.effects) && aHost.effects.join(',') === 'host,async'
    && aHost.panics === null && aHost.cost === null
    && typeof aHost.note === 'string' && aHost.note.includes('with host, async')
    && fxHost.ok === true && fxHost.functions.length === 2
    && fxHost.functions[0].name === 'fetch' && fxHost.functions[0].line === 1
    && fxHost.functions[0].signature === 'host fn fetch(x: i64) -> str'
    && fxHost.functions[0].effects.join(',') === 'host,async',
    `a=${JSON.stringify(aHost).slice(0, 220)} fx=${JSON.stringify(fxHost).slice(0, 220)}`);

  const srcDup = [
    'fn dup() -> i64 { return 1; }',
    'fn dup() -> i64 { return 2; }',
    'fn main() -> i64 { return dup(); }',
    '',
  ].join('\n');
  const aDup = explainAt('d.ming', srcDup, 3);
  check('v137.36:同名顶层 fn 重复声明 → unresolved + note(同名顶层声明重复,见 M3009)',
    aDup.ok === true && aDup.kind === 'unresolved' && aDup.callee === 'dup'
    && typeof aDup.note === 'string' && /同名顶层声明重复/.test(aDup.note) && /M3009/.test(aDup.note),
    JSON.stringify(aDup).slice(0, 200));

  const srcPos = 'fn main() -> i64 { return 1; }\n';
  const badPos = [
    explainAt('p.ming', srcPos, 0),
    explainAt('p.ming', srcPos, -1),
    explainAt('p.ming', srcPos, 1, 0),
    explainAt('p.ming', srcPos, 1, -2),
    explainAt('p.ming', srcPos, 1.5),
  ];
  const okPos = explainAt('p.ming', srcPos, 1);
  check('v137.37:explainAt 库层位置校验:line<1 / col<1 / 非整数 → {ok:false,error}(含"位置非法");合法位置无调用 → found:false',
    badPos.every((r) => r.ok === false && typeof r.error === 'string' && /位置非法/.test(r.error))
    && okPos.ok === true && okPos.found === false,
    `bad=${JSON.stringify(badPos).slice(0, 220)} ok=${JSON.stringify(okPos)}`);

  // LSP nested std 边界 + 非 std 位置旧路径(外层 FnDecl hover)不变
  const lspNestSrc = [
    'use std.math;',
    'fn main() with io {',
    '    let x = std.math.abs(std.math.sqrt(4.0));',
    '}',
    '',
  ].join('\n');
  const lspNestFile = W137('hover_nested.ming', lspNestSrc);
  const lspNestUri = 'file:///' + lspNestFile.split(path.sep).join('/');
  const lspNestLine2 = lspNestSrc.split('\n')[2];
  const lspSqrtAt = lspNestLine2.indexOf('std.math.sqrt');
  const lspSqrtOpen = lspNestLine2.indexOf('(', lspSqrtAt);
  const lspInnerClose0 = lspNestLine2.indexOf(')', lspSqrtOpen);
  const msgsNest = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    { jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: lspNestUri, languageId: 'ming', version: 1, text: lspNestSrc } } },
    { jsonrpc: '2.0', id: 2, method: 'textDocument/hover', params: { textDocument: { uri: lspNestUri }, position: { line: 2, character: lspInnerClose0 } } },
    { jsonrpc: '2.0', id: 3, method: 'textDocument/hover', params: { textDocument: { uri: lspNestUri }, position: { line: 2, character: lspInnerClose0 + 1 } } },
    { jsonrpc: '2.0', id: 4, method: 'textDocument/hover', params: { textDocument: { uri: lspNestUri }, position: { line: 2, character: 4 } } },
    { jsonrpc: '2.0', id: 5, method: 'textDocument/hover', params: { textDocument: { uri: lspNestUri }, position: { line: 1, character: 3 } } },
    { jsonrpc: '2.0', id: 6, method: 'shutdown', params: null },
    { jsonrpc: '2.0', method: 'exit', params: null },
  ];
  const rLspNest = runMing(['lsp'], { stdin: msgsNest.map(frame137).join('') });
  const rsLspNest = parseLsp137(rLspNest.stdout);
  const nestById = (i) => rsLspNest.find((x) => x.id === i);
  const nestInnerHover = nestById(2)?.result?.contents?.value ?? '';
  const nestOuterHover = nestById(3)?.result?.contents?.value ?? '';
  const nestNonCallHover = nestById(4)?.result?.contents?.value ?? '';
  const nestDeclHover = nestById(5)?.result?.contents?.value ?? '';
  check('v137.38:LSP 嵌套 std 边界:inner `)` hover sqrt、外层 `)` hover abs;调用外位置/声明位置仍走旧声明 hover(外层 FnDecl 逐字不变)',
    rLspNest.code === 0
    && nestInnerHover.includes('fn sqrt(a: f64) -> f64') && nestInnerHover.includes('effects: 无')
    && !nestInnerHover.includes('fn abs(')
    && nestOuterHover.includes('fn abs(a: f64) -> f64') && !nestOuterHover.includes('fn sqrt(')
    && nestNonCallHover === '```ming\nfn main() with io\n```'
    && nestDeclHover === '```ming\nfn main() with io\n```',
    `code=${rLspNest.code} inner=${JSON.stringify(nestInnerHover.slice(0, 140))} outer=${JSON.stringify(nestOuterHover.slice(0, 140))} nonCall=${JSON.stringify(nestNonCallHover)} decl=${JSON.stringify(nestDeclHover)} err=${rLspNest.stderr.slice(0, 120)}`);

  // ---- B1 第二轮审查修复:无 nt 包装节点(StructLit 字段 / MapLit 条目 / StrLit 插值)、
  //      use std.<mod> as std 别名、while-let/match/lambda 遮蔽与捕获 ----
  const srcStructShadow = [
    'struct B { v: i64 }',
    'fn main() with io {',
    '    fn print(x: i64) -> i64 { return x; }',
    '    let b = B { v: print(1) };',
    '}',
    '',
  ].join('\n');
  const aStructShadow = explainAt('st.ming', srcStructShadow, 4);
  check('v137.39:struct 字面量字段内的本地 fn print 遮蔽内建 → kind fn(无 nt 字段包装不丢作用域)',
    aStructShadow.ok === true && aStructShadow.kind === 'fn' && aStructShadow.callee === 'print'
    && aStructShadow.signature === 'fn print(x: i64) -> i64',
    JSON.stringify(aStructShadow).slice(0, 220));

  const srcMapShadow = [
    'use std.math;',
    'struct M { x: i64 }',
    'trait T { fn sqrt(self) -> i64; }',
    'impl T for M { fn sqrt(self) -> i64 { return self.x; } }',
    'fn main() with io {',
    '    let math = M { x: 4 };',
    '    let m = { "k": math.sqrt() };',
    '}',
    '',
  ].join('\n');
  const aMapShadow = explainAt('mp.ming', srcMapShadow, 7);
  check('v137.40:map 字面量值内的 math.sqrt 受局部变量遮蔽 → unresolved + 遮蔽 note,不误报 std',
    aMapShadow.ok === true && aMapShadow.kind === 'unresolved' && aMapShadow.callee === 'math.sqrt'
    && typeof aMapShadow.note === 'string' && /遮蔽/.test(aMapShadow.note),
    JSON.stringify(aMapShadow).slice(0, 220));

  const bs137 = String.fromCharCode(92);
  const srcInterp = [
    'use std.math;',
    'struct M { x: i64 }',
    'trait T { fn sqrt(self) -> i64; }',
    'impl T for M { fn sqrt(self) -> i64 { return self.x; } }',
    'fn main() with io {',
    '    let math = M { x: 4 };',
    '    let s = "v=' + bs137 + '{math.sqrt()}";',
    '    print(s);',
    '}',
    '',
  ].join('\n');
  const aInterp = explainAt('ip.ming', srcInterp, 7);
  check('v137.41:字符串插值里的 math.sqrt 调用受局部变量遮蔽 → unresolved + 遮蔽 note(无 nt 插值包装不丢作用域)',
    aInterp.ok === true && aInterp.kind === 'unresolved' && aInterp.callee === 'math.sqrt'
    && typeof aInterp.note === 'string' && /遮蔽/.test(aInterp.note),
    JSON.stringify(aInterp).slice(0, 220));

  const srcAliasStd = ['use std.net as std;', 'fn main() with net {', '    std.http_get("u");', '}', ''].join('\n');
  const aAliasStd = explainAt('as.ming', srcAliasStd, 3);
  check('v137.42:use std.net as std 后二段 std.http_get(...) 按导入别名解析为 std(不误判根命名空间形态)',
    aAliasStd.ok === true && aAliasStd.kind === 'std' && aAliasStd.callee === 'std.net.http_get'
    && Array.isArray(aAliasStd.effects) && aAliasStd.effects.join(',') === 'net',
    JSON.stringify(aAliasStd).slice(0, 240));

  const srcWhileLet = [
    'use std.math;',
    'fn main() with io {',
    '    while let Some(math) = Some(1) {',
    '        math.sqrt();',
    '    }',
    '}',
    '',
  ].join('\n');
  const aWhileLet = explainAt('wl.ming', srcWhileLet, 4);
  const srcMatchPat = [
    'use std.math;',
    'fn main() with io {',
    '    let r = match Some(1) {',
    '        Some(math) => math.sqrt(),',
    '        None => false,',
    '    };',
    '}',
    '',
  ].join('\n');
  const aMatchPat = explainAt('mt.ming', srcMatchPat, 4);
  check('v137.43:while-let 模式变量 / match 分支模式变量遮蔽 use std.math → unresolved + 遮蔽 note',
    aWhileLet.ok === true && aWhileLet.kind === 'unresolved' && aWhileLet.callee === 'math.sqrt'
    && typeof aWhileLet.note === 'string' && /遮蔽/.test(aWhileLet.note)
    && aMatchPat.ok === true && aMatchPat.kind === 'unresolved' && aMatchPat.callee === 'math.sqrt'
    && typeof aMatchPat.note === 'string' && /遮蔽/.test(aMatchPat.note),
    `whileLet=${JSON.stringify(aWhileLet).slice(0, 160)} match=${JSON.stringify(aMatchPat).slice(0, 160)}`);

  const srcLambdaParam = [
    'use std.math;',
    'fn main() with io {',
    '    let f = (math: i64) => math.sqrt();',
    '}',
    '',
  ].join('\n');
  const aLambdaParam = explainAt('lp.ming', srcLambdaParam, 3);
  const srcLambdaCap = [
    'use std.math;',
    'fn main() with io {',
    '    let math = 1;',
    '    let f = () => math.sqrt();',
    '}',
    '',
  ].join('\n');
  const aLambdaCap = explainAt('lc.ming', srcLambdaCap, 4);
  check('v137.44:lambda 形参遮蔽 / lambda 捕获外层局部绑定(use std.math 均不误报为 std)',
    aLambdaParam.ok === true && aLambdaParam.kind === 'unresolved' && aLambdaParam.callee === 'math.sqrt'
    && typeof aLambdaParam.note === 'string' && /遮蔽/.test(aLambdaParam.note)
    && aLambdaCap.ok === true && aLambdaCap.kind === 'unresolved' && aLambdaCap.callee === 'math.sqrt'
    && typeof aLambdaCap.note === 'string' && /遮蔽/.test(aLambdaCap.note),
    `param=${JSON.stringify(aLambdaParam).slice(0, 160)} capture=${JSON.stringify(aLambdaCap).slice(0, 160)}`);

  const srcNoUseShadow = [
    'struct M { x: i64 }',
    'fn main() with io {',
    '    let math = M { x: 4 };',
    '    math.sqrt(4.0);',
    '}',
    '',
  ].join('\n');
  const aNoUseShadow = explainAt('nu.ming', srcNoUseShadow, 4);
  check('v137.45:未 use 时局部绑定遮蔽 std 模块名的 note 用「遮蔽了 std 模块名」措辞(不写模块导入)',
    aNoUseShadow.ok === true && aNoUseShadow.kind === 'unresolved'
    && typeof aNoUseShadow.note === 'string'
    && /遮蔽了 std 模块名/.test(aNoUseShadow.note) && !/模块导入/.test(aNoUseShadow.note),
    JSON.stringify(aNoUseShadow).slice(0, 200));

  // LSP hover:插值内被局部变量遮蔽的调用不误报 std,回退既有外层 FnDecl hover
  const lspInterpFile = W137('hover_interp.ming', srcInterp);
  const lspInterpUri = 'file:///' + lspInterpFile.split(path.sep).join('/');
  const interpLine = srcInterp.split('\n')[6];
  const interpChar = interpLine.indexOf('math.sqrt');
  const msgsInterp = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    { jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: lspInterpUri, languageId: 'ming', version: 1, text: srcInterp } } },
    { jsonrpc: '2.0', id: 2, method: 'textDocument/hover', params: { textDocument: { uri: lspInterpUri }, position: { line: 6, character: interpChar } } },
    { jsonrpc: '2.0', id: 3, method: 'shutdown', params: null },
    { jsonrpc: '2.0', method: 'exit', params: null },
  ];
  const rLspInterp = runMing(['lsp'], { stdin: msgsInterp.map(frame137).join('') });
  const rsLspInterp = parseLsp137(rLspInterp.stdout);
  const interpHover = rsLspInterp.find((x) => x.id === 2)?.result?.contents?.value ?? '';
  check('v137.46:LSP hover 在插值内被遮蔽调用位置不误报 std,回退既有外层 FnDecl hover(fn main with io)',
    rLspInterp.code === 0 && interpHover === '```ming\nfn main() with io\n```',
    `code=${rLspInterp.code} hover=${JSON.stringify(interpHover.slice(0, 160))} err=${rLspInterp.stderr.slice(0, 120)}`);

  fs.rmSync(v137, { recursive: true, force: true });
}

// ===================== 138. ADR-034(plan §23 Wave 2 B2):分配可观测(--mem-report / MING_ALLOC_TRACE=1)=====================
// 覆盖(ADR-034 §5.4 / §6.2 #1–#20;无端口/无监听 → PAR_GROUPS 组3):
//   human 格式/确定性 · 默认关闭零变化 · 与 --max-alloc 同源同失败位置 · total 与 MING_STATS 交叉 ·
//   --json 键集不变 · 退出码/诊断首行 · 失败类型(M4011/M4001/M4004/M4012/eval/worker) · top-N/全序/未知桶 ·
//   引擎字段 · env 等价(只认精确 '1') · tools prebuilt 缓存 miss/hit · 正允许表拒绝(文本/--json) · 项目模式 ·
//   build/dist(launcher env 提示 + --mem-report 按程序参数透传) · 已知跨引擎 strcat 分歧登记 ·
//   发射四路径(成功/Panic/RangeError/内部错误,后两者白盒) · 不发射路径 · env 继承(登记行为).
