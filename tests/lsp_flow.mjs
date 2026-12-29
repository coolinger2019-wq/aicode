// 手动全流程测试:initialize + didOpen + didChange + hover + shutdown 一次送入
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { completionFor, definitionFor, documentSymbolsFor } from '../src/lsp.js';

// 跨平台:ROOT 由本文件位置推导(勿硬编码盘符路径);临时目录用 os.tmpdir()(TEMP 是 Windows 独有 env)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-lsp-'));
const FILE = path.join(TMP, 'sample.ming').replace(/\\/g, '/');
const URI = 'file:///' + FILE;

const msgs = [
  { jsonrpc: '2.0', id: 1, method: 'initialize', params: { capabilities: {} } },
  { jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: URI, languageId: 'ming', version: 1, text: 'fn main() with io {\n    let x: i64 = true;\n}\n' } } },
  { jsonrpc: '2.0', id: 2, method: 'textDocument/hover', params: { textDocument: { uri: URI }, position: { line: 0, character: 3 } } },
  { jsonrpc: '2.0', id: 4, method: 'textDocument/hover', params: { textDocument: { uri: URI }, position: { line: 1, character: 8 } } },
  { jsonrpc: '2.0', method: 'textDocument/didChange', params: { textDocument: { uri: URI, version: 2 }, contentChanges: [{ text: 'fn main() with io {\n    let x: i64 = 42;\n}\n' }] } },
  { jsonrpc: '2.0', id: 3, method: 'shutdown', params: null },
  { jsonrpc: '2.0', method: 'exit', params: null },
];

let payload = '';
for (const m of msgs) {
  const body = JSON.stringify(m);
  payload += `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`;
}
fs.writeFileSync(path.join(TMP, 'input.txt'), payload);

const r = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'ming.js'), 'lsp'], {
  input: payload, encoding: 'utf8', timeout: 60000, cwd: ROOT,
});

const out = r.stdout ?? '';
console.log('exit:', r.status, 'stdout bytes:', Buffer.byteLength(out));
// 按 Buffer 分帧(Content-Length 是字节数;字符串含中文时按字符切会截断)
function parseResponses(text) {
  const responses = [];
  let buf = Buffer.from(text, 'utf8');
  for (;;) {
    const sep = buf.indexOf('\r\n\r\n');
    if (sep === -1) break;
    const head = buf.slice(0, sep).toString('utf8');
    const m = head.match(/Content-Length:\s*(\d+)/i);
    if (!m) { buf = buf.slice(sep + 4); continue; }
    const len = Number(m[1]);
    if (buf.length < sep + 4 + len) break;
    const body = buf.slice(sep + 4, sep + 4 + len).toString('utf8');
    buf = buf.slice(sep + 4 + len);
    try { responses.push(JSON.parse(body)); } catch (e) { console.log('BAD BODY:', body.slice(0, 80)); }
  }
  return responses;
}
const frame = (m) => {
  const body = JSON.stringify(m);
  return `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`;
};
const runSession = (messages) => spawnSync(process.execPath, [path.join(ROOT, 'bin', 'ming.js'), 'lsp'], {
  input: messages.map(frame).join(''), encoding: 'utf8', timeout: 60000, cwd: ROOT,
});

// 交互式 LSP 会话辅助(按 Buffer 解码;用于需要在中途改盘上文件的失效测试)
const spawnLsp = () => {
  const child = spawn(process.execPath, [path.join(ROOT, 'bin', 'ming.js'), 'lsp'], { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] });
  const outChunks = [];
  const errChunks = [];
  let outBuf = '';
  let errText = '';
  child.stdout.on('data', (c) => { outChunks.push(c); outBuf = Buffer.concat(outChunks).toString('utf8'); });
  child.stderr.on('data', (c) => { errChunks.push(c); errText = Buffer.concat(errChunks).toString('utf8'); });
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  return {
    child, exited,
    send: (m) => child.stdin.write(frame(m)),
    err: () => errText,
    waitFor: (pred, ms = 60000) => new Promise((resolve, reject) => {
      const t0 = Date.now();
      const tick = () => {
        const rs = parseResponses(outBuf);
        if (pred(rs)) resolve(rs);
        else if (Date.now() - t0 > ms) reject(new Error('timeout; stderr=' + errText.slice(0, 200)));
        else setTimeout(tick, 20);
      };
      tick();
    }),
  };
};
const pubsOf = (rs) => rs.filter(x => x.method === 'textDocument/publishDiagnostics');
const diagMsgs = (rs, idx) => (pubsOf(rs)[idx]?.params?.diagnostics ?? []).map(d => `${d.code}:${d.message}`).join(' | ');

const responses = parseResponses(out);
console.log('responses:', responses.length);

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => {
  if (cond) { passed++; console.log('✓', name); }
  else { failed++; console.log('✗', name, detail.slice(0, 200)); }
};

const initR = responses.find(x => x.id === 1);
check('initialize', initR?.result?.capabilities?.hoverProvider === true);
const pubs = responses.filter(x => x.method === 'textDocument/publishDiagnostics');
const diagN = pubs[0];
check('诊断推送含 M3002', (diagN?.params?.diagnostics ?? []).some(d => d.code === 'M3002'), JSON.stringify(diagN).slice(0, 200));
check('didChange 后诊断更新(无陈旧 M3002 错误;可含未使用变量 W 警告)',
  pubs.length >= 2 && Array.isArray(pubs[1]?.params?.diagnostics)
  && !pubs[1].params.diagnostics.some(d => d.code === 'M3002'),
  JSON.stringify(pubs.map(p => p?.params?.diagnostics?.map(d => d.code))).slice(0, 240));
const hoverR = responses.find(x => x.id === 2);
const hv = hoverR?.result?.contents?.value ?? '';
check('hover main 签名', hv.includes('fn main() with io'), JSON.stringify(hoverR?.result).slice(0, 150));
const hoverVar = responses.find(x => x.id === 4);
check('hover 覆盖函数体内的行(返回外层声明)', (hoverVar?.result?.contents?.value ?? '').includes('fn main() with io'), JSON.stringify(hoverVar?.result).slice(0, 150));
const shutdownR = responses.find(x => x.id === 3);
check('shutdown 确认', shutdownR !== undefined);
check('exit 代码 0(shutdown 后)', r.status === 0, 'status=' + r.status);

// ---- 重复查询冷/热一致 + didChange/didClose/didOpen 失效(协议会话) ----
{
  const flowFile = path.join(TMP, 'flow.ming');
  const uriF = 'file:///' + flowFile.replace(/\\/g, '/');
  const T1 = [
    '/// top docs',
    'fn helper(a: i64) -> i64 { return a + 1; }',
    'fn main() with io {',
    '    let x: i64 = helper(1);',
    '    print(str(x));',
    '}',
    '',
  ].join('\n');
  const T2 = [
    '/// top docs',
    'fn helper(a: i64) -> i64 { return a + 1; }',
    'fn added() -> i64 { return 2; }',
    '',
  ].join('\n');
  const T3 = 'fn main( {\n';
  const T4 = 'fn reopened() with io {\n    print("ok");\n}\n';
  const calleeCol = T1.split('\n')[3].indexOf('helper');
  const m2 = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    { jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: uriF, languageId: 'ming', version: 1, text: T1 } } },
    { jsonrpc: '2.0', id: 10, method: 'textDocument/hover', params: { textDocument: { uri: uriF }, position: { line: 1, character: 5 } } },
    { jsonrpc: '2.0', id: 11, method: 'textDocument/hover', params: { textDocument: { uri: uriF }, position: { line: 1, character: 5 } } },
    { jsonrpc: '2.0', id: 12, method: 'textDocument/completion', params: { textDocument: { uri: uriF }, position: { line: 3, character: 4 } } },
    { jsonrpc: '2.0', id: 13, method: 'textDocument/completion', params: { textDocument: { uri: uriF }, position: { line: 3, character: 4 } } },
    { jsonrpc: '2.0', id: 14, method: 'textDocument/documentSymbol', params: { textDocument: { uri: uriF } } },
    { jsonrpc: '2.0', id: 15, method: 'textDocument/documentSymbol', params: { textDocument: { uri: uriF } } },
    { jsonrpc: '2.0', id: 16, method: 'textDocument/definition', params: { textDocument: { uri: uriF }, position: { line: 3, character: calleeCol } } },
    { jsonrpc: '2.0', id: 17, method: 'textDocument/definition', params: { textDocument: { uri: uriF }, position: { line: 3, character: calleeCol } } },
    { jsonrpc: '2.0', method: 'textDocument/didChange', params: { textDocument: { uri: uriF, version: 2 }, contentChanges: [{ text: T2 }] } },
    { jsonrpc: '2.0', id: 18, method: 'textDocument/documentSymbol', params: { textDocument: { uri: uriF } } },
    { jsonrpc: '2.0', id: 19, method: 'textDocument/hover', params: { textDocument: { uri: uriF }, position: { line: 2, character: 4 } } },
    { jsonrpc: '2.0', method: 'textDocument/didChange', params: { textDocument: { uri: uriF, version: 3 }, contentChanges: [{ text: T3 }] } },
    { jsonrpc: '2.0', id: 20, method: 'textDocument/hover', params: { textDocument: { uri: uriF }, position: { line: 0, character: 4 } } },
    { jsonrpc: '2.0', id: 21, method: 'textDocument/documentSymbol', params: { textDocument: { uri: uriF } } },
    { jsonrpc: '2.0', method: 'textDocument/didClose', params: { textDocument: { uri: uriF } } },
    { jsonrpc: '2.0', id: 22, method: 'textDocument/hover', params: { textDocument: { uri: uriF }, position: { line: 0, character: 4 } } },
    { jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: uriF, languageId: 'ming', version: 4, text: T4 } } },
    { jsonrpc: '2.0', id: 23, method: 'textDocument/hover', params: { textDocument: { uri: uriF }, position: { line: 0, character: 5 } } },
    { jsonrpc: '2.0', id: 24, method: 'textDocument/documentSymbol', params: { textDocument: { uri: uriF } } },
    { jsonrpc: '2.0', id: 2, method: 'shutdown', params: null },
    { jsonrpc: '2.0', method: 'exit', params: null },
  ];
  const s = runSession(m2);
  const rs = parseResponses(s.stdout ?? '');
  const byId = (i) => rs.find(x => x.id === i)?.result;
  const hv1 = byId(10)?.contents?.value ?? '';
  const compOk = Array.isArray(byId(12)?.items) && byId(12).items.length > 0;
  const syms = byId(14);
  const def = byId(16);
  check('重复 hover/completion/documentSymbol/definition 冷热一致',
    s.status === 0 && hv1.includes('fn helper(a: i64) -> i64') && hv1.includes('top docs')
    && JSON.stringify(byId(10)) === JSON.stringify(byId(11))
    && compOk && JSON.stringify(byId(12)) === JSON.stringify(byId(13))
    && Array.isArray(syms) && syms.some(x => x.name === 'helper') && JSON.stringify(byId(14)) === JSON.stringify(byId(15))
    && def?.range?.start?.line === 1 && JSON.stringify(byId(16)) === JSON.stringify(byId(17)),
    `status=${s.status} hv=${JSON.stringify(hv1.slice(0, 80))} comp=${compOk} def=${JSON.stringify(def)}`);
  const syms2 = byId(18);
  const hv2 = byId(19)?.contents?.value ?? '';
  check('didChange 同 URI 更新查询结果(无陈旧 main/新增 added 可见)',
    s.status === 0 && Array.isArray(syms2) && syms2.some(x => x.name === 'helper') && syms2.some(x => x.name === 'added')
    && !syms2.some(x => x.name === 'main') && hv2.includes('fn added() -> i64'),
    `syms2=${JSON.stringify(syms2?.map(x => x.name))} hv2=${JSON.stringify(hv2.slice(0, 80))}`);
  const pubs2 = rs.filter(x => x.method === 'textDocument/publishDiagnostics');
  const brokenDiagnostics = pubs2[2]?.params?.diagnostics ?? [];
  check('didChange 语法错误刷新诊断并清空悬停/符号(无陈旧缓存)',
    s.status === 0 && brokenDiagnostics.length >= 1 && String(brokenDiagnostics[0].code).startsWith('M')
    && byId(20) === null && byId(21) === null,
    `pubs=${JSON.stringify(pubs2.map(p => p?.params?.diagnostics?.map(d => d.code)))} hv20=${JSON.stringify(byId(20))} sym21=${JSON.stringify(byId(21))}`);
  const reDiag = pubs2[3]?.params?.diagnostics ?? [];
  const hv4 = byId(23)?.contents?.value ?? '';
  const syms4 = byId(24);
  check('didClose 清除后用 didOpen 重开可用(hover null 后恢复、诊断/符号无陈旧)',
    s.status === 0 && byId(22) === null && Array.isArray(reDiag) && reDiag.length === 0
    && hv4.includes('fn reopened() with io')
    && Array.isArray(syms4) && syms4.some(x => x.name === 'reopened') && !syms4.some(x => x.name === 'main'),
    `hv22=${JSON.stringify(byId(22))} reDiag=${JSON.stringify(reDiag)} hv4=${JSON.stringify(hv4.slice(0, 80))} syms4=${JSON.stringify(syms4?.map(x => x.name))}`);
}

// ---- 本地模块解析缓存:重复结果一致 + 外部模块文件改写后失效(直连补全) ----
{
  const mdir = path.join(TMP, 'mods');
  fs.mkdirSync(mdir, { recursive: true });
  const modFile = path.join(mdir, 'helper.ming');
  const useMain = path.join(mdir, 'main.ming');
  const useSrc = 'use helper;\nfn main() with io {\n  helper.\n}\n';
  const writeMod = (s) => fs.writeFileSync(modFile, s, 'utf8');
  writeMod('pub fn alpha() -> i64 { return 1; }\n');
  const c1 = completionFor(useMain, useSrc, 2, 9);
  const c2 = completionFor(useMain, useSrc, 2, 9);
  const labels1 = (c1?.items ?? []).map(x => x.label);
  writeMod('pub fn beta_longer() -> i64 { return 2; }\npub fn gamma() -> i64 { return 3; }\n');
  const c3 = completionFor(useMain, useSrc, 2, 9);
  const labels3 = (c3?.items ?? []).map(x => x.label);
  writeMod('pub fn alpha() -> i64 { return 1; }\n');
  const c4 = completionFor(useMain, useSrc, 2, 9);
  const labels4 = (c4?.items ?? []).map(x => x.label);
  check('本地模块解析缓存命中一致且外部文件改写后失效(并恢复)',
    JSON.stringify(labels1) === JSON.stringify(['alpha']) && JSON.stringify(c1) === JSON.stringify(c2)
    && JSON.stringify(labels3) === JSON.stringify(['beta_longer', 'gamma'])
    && JSON.stringify(labels4) === JSON.stringify(['alpha']),
    `l1=${JSON.stringify(labels1)} l3=${JSON.stringify(labels3)} l4=${JSON.stringify(labels4)}`);
}

// ---- 直连三查询重复调用(同文件同内容 parse 缓存热命中仍逐字一致) ----
{
  const warmFile = path.join(TMP, 'warm.ming');
  const warmSrc = [
    '/// doc',
    'fn helper(a: i64) -> i64 { return a + 1; }',
    'fn main() with io {',
    '    let x: i64 = helper(1);',
    '    print(str(x));',
    '}',
    '',
  ].join('\n');
  fs.writeFileSync(warmFile, warmSrc, 'utf8');
  const uriW = 'file:///' + warmFile.replace(/\\/g, '/');
  const col = warmSrc.split('\n')[3].indexOf('helper');
  const sym1 = documentSymbolsFor(warmFile, warmSrc);
  const sym2 = documentSymbolsFor(warmFile, warmSrc);
  const def1 = definitionFor(uriW, warmFile, warmSrc, 3, col);
  const def2 = definitionFor(uriW, warmFile, warmSrc, 3, col);
  const comp1 = completionFor(warmFile, warmSrc, 3, 4);
  const comp2 = completionFor(warmFile, warmSrc, 3, 4);
  check('直连 documentSymbol/definition/completion 重复调用一致(冷热逐字同)',
    JSON.stringify(sym1) === JSON.stringify(sym2) && Array.isArray(sym1) && sym1.some(x => x.name === 'helper')
    && JSON.stringify(def1) === JSON.stringify(def2) && def1?.range?.start?.line === 1
    && JSON.stringify(comp1) === JSON.stringify(comp2) && (comp1?.items ?? []).length > 0,
    `sym=${JSON.stringify(sym1?.map(x => x.name))} def=${JSON.stringify(def1)} compN=${comp1?.items?.length}`);
}

// ---- 外部模块改写使诊断缓存失效(活动会话 + 同文本 didChange 触发复核) ----
{
  const d3 = path.join(TMP, 'extmod');
  fs.mkdirSync(d3, { recursive: true });
  const extMod = path.join(d3, 'extmod.ming');
  const extMain = path.join(d3, 'main.ming');
  const extSrc = 'use extmod;\nfn main() with io {\n    print(str(extmod.alpha()));\n}\n';
  const extUri = 'file:///' + extMain.replace(/\\/g, '/');
  fs.writeFileSync(extMod, 'pub fn alpha() -> i64 { return 1; }\n', 'utf8');
  fs.writeFileSync(extMain, extSrc, 'utf8');
  const child = spawn(process.execPath, [path.join(ROOT, 'bin', 'ming.js'), 'lsp'], { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] });
  let outBuf = '';
  let errText = '';
  // 流式输出按 Buffer 收集再解码:UTF-8 多字节字符可能跨 chunk 边界,逐块 toString 会产生替换符
  const outChunks = [];
  const errChunks = [];
  child.stdout.on('data', (c) => { outChunks.push(c); outBuf = Buffer.concat(outChunks).toString('utf8'); });
  child.stderr.on('data', (c) => { errChunks.push(c); errText = Buffer.concat(errChunks).toString('utf8'); });
  const send = (m) => child.stdin.write(frame(m));
  const waitFor = (pred, ms = 60000) => new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => {
      const rs = parseResponses(outBuf);
      if (pred(rs)) resolve(rs);
      else if (Date.now() - t0 > ms) reject(new Error('timeout; stderr=' + errText.slice(0, 200)));
      else setTimeout(tick, 20);
    };
    tick();
  });
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  try {
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    await waitFor(rs => rs.some(x => x.id === 1));
    send({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: extUri, languageId: 'ming', version: 1, text: extSrc } } });
    let rs = await waitFor(rs => rs.filter(x => x.method === 'textDocument/publishDiagnostics').length >= 1);
    const diag1 = rs.filter(x => x.method === 'textDocument/publishDiagnostics')[0]?.params?.diagnostics ?? [];
    fs.writeFileSync(extMod, 'pub fn beta_only() -> i64 { return 2; }\n', 'utf8');
    send({ jsonrpc: '2.0', method: 'textDocument/didChange', params: { textDocument: { uri: extUri, version: 2 }, contentChanges: [{ text: extSrc }] } });
    rs = await waitFor(rs => rs.filter(x => x.method === 'textDocument/publishDiagnostics').length >= 2);
    const diags2 = rs.filter(x => x.method === 'textDocument/publishDiagnostics');
    const diag2 = diags2[1]?.params?.diagnostics ?? [];
    check('外部模块改写使诊断缓存失效(同文本 didChange 重算得新诊断)',
      diag1.length === 0 && diag2.length >= 1 && String(diag2[0].code).startsWith('M'),
      `d1=${JSON.stringify(diag1)} d2=${JSON.stringify(diag2).slice(0, 200)}`);
    send({ jsonrpc: '2.0', id: 2, method: 'shutdown', params: null });
    await waitFor(rs => rs.some(x => x.id === 2));
    send({ jsonrpc: '2.0', method: 'exit', params: null });
    const code = await exited;
    check('外部模块会话 exit 0', code === 0, `code=${code} err=${errText.slice(0, 120)}`);
  } catch (e) {
    check('外部模块改写使诊断缓存失效(同文本 didChange 重算得新诊断)', false, String(e?.message ?? e));
    check('外部模块会话 exit 0', false, String(e?.message ?? e));
    try { child.kill(); } catch { /* ignore */ }
  }
}

// ---- 嵌套(传递)缺失导入:创建/删除/改写嵌套模块使入口诊断缓存失效 ----
{
  const ndir = path.join(TMP, 'nested');
  fs.mkdirSync(ndir, { recursive: true });
  const nmain = path.join(ndir, 'main.ming');
  const nouter = path.join(ndir, 'outer.ming');
  const ninner = path.join(ndir, 'inner.ming');
  const nmainSrc = 'use outer;\nfn main() with io {\n    let x = outer.f();\n    print(str(x));\n}\n';
  const nouterSrc = 'use inner;\npub fn f() -> inner.T { return inner.make(); }\n';
  const ninnerSrc = 'pub struct T { v: i64 }\npub fn make() -> T { return T { v: 1 }; }\n';
  const ninnerAlt = 'pub struct U { v: i64 }\npub fn make() -> U { return U { v: 1 }; }\n';
  const nuri = 'file:///' + nmain.replace(/\\/g, '/');
  fs.writeFileSync(nmain, nmainSrc, 'utf8');
  fs.writeFileSync(nouter, nouterSrc, 'utf8'); // inner 初始缺失
  const s = spawnLsp();
  try {
    s.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    await s.waitFor(rs => rs.some(x => x.id === 1));
    s.send({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: nuri, languageId: 'ming', version: 1, text: nmainSrc } } });
    let rs = await s.waitFor(rs => pubsOf(rs).length >= 1);
    const m0 = diagMsgs(rs, 0);
    fs.writeFileSync(ninner, ninnerSrc, 'utf8');
    s.send({ jsonrpc: '2.0', method: 'textDocument/didChange', params: { textDocument: { uri: nuri, version: 2 }, contentChanges: [{ text: nmainSrc }] } });
    rs = await s.waitFor(rs => pubsOf(rs).length >= 2);
    const m1 = diagMsgs(rs, 1);
    check('嵌套缺失导入被创建后入口诊断缓存失效(返回类型从 () 变 T)',
      m0.includes('实际是 ()') && m1.includes('实际是 T'),
      `m0=${m0.slice(0, 160)} m1=${m1.slice(0, 160)}`);
    fs.unlinkSync(ninner);
    s.send({ jsonrpc: '2.0', method: 'textDocument/didChange', params: { textDocument: { uri: nuri, version: 3 }, contentChanges: [{ text: nmainSrc }] } });
    rs = await s.waitFor(rs => pubsOf(rs).length >= 3);
    const m2 = diagMsgs(rs, 2);
    check('嵌套导入被删除后入口诊断缓存失效(返回类型回 () )',
      m2.includes('实际是 ()') && !m2.includes('实际是 T'),
      `m2=${m2.slice(0, 160)}`);
    fs.writeFileSync(ninner, ninnerSrc, 'utf8');
    s.send({ jsonrpc: '2.0', method: 'textDocument/didChange', params: { textDocument: { uri: nuri, version: 4 }, contentChanges: [{ text: nmainSrc }] } });
    rs = await s.waitFor(rs => pubsOf(rs).length >= 4);
    const m3 = diagMsgs(rs, 3);
    check('嵌套导入重建后入口诊断缓存再次失效(返回类型回 T)',
      m3.includes('实际是 T'), `m3=${m3.slice(0, 160)}`);
    fs.writeFileSync(ninner, ninnerAlt, 'utf8');
    s.send({ jsonrpc: '2.0', method: 'textDocument/didChange', params: { textDocument: { uri: nuri, version: 5 }, contentChanges: [{ text: nmainSrc }] } });
    rs = await s.waitFor(rs => pubsOf(rs).length >= 5);
    const m4 = diagMsgs(rs, 4);
    check('传递已有模块改写使入口诊断缓存失效(inner T→U 回 () )',
      m4.includes('实际是 ()'), `m4=${m4.slice(0, 160)}`);
    s.send({ jsonrpc: '2.0', id: 2, method: 'shutdown', params: null });
    await s.waitFor(rs => rs.some(x => x.id === 2));
    s.send({ jsonrpc: '2.0', method: 'exit', params: null });
    const code = await s.exited;
    check('嵌套导入会话 exit 0', code === 0, `code=${code} err=${s.err().slice(0, 120)}`);
  } catch (e) {
    for (const name of [
      '嵌套缺失导入被创建后入口诊断缓存失效(返回类型从 () 变 T)',
      '嵌套导入被删除后入口诊断缓存失效(返回类型回 () )',
      '嵌套导入重建后入口诊断缓存再次失效(返回类型回 T)',
      '传递已有模块改写使入口诊断缓存失效(inner T→U 回 () )',
      '嵌套导入会话 exit 0',
    ]) check(name, false, String(e?.message ?? e));
    try { s.child.kill(); } catch { /* ignore */ }
  }
}

// ---- 同 mtime+size 原地改写:内容哈希使诊断缓存失效(强制指纹完全一致) ----
{
  const hdir = path.join(TMP, 'hashmod');
  fs.mkdirSync(hdir, { recursive: true });
  const hmod = path.join(hdir, 'mod.ming');
  const hmain = path.join(hdir, 'main.ming');
  const hsrc = 'use mod;\nfn main() with io {\n    print(str(mod.alpha()));\n}\n';
  const huri = 'file:///' + hmain.replace(/\\/g, '/');
  const modA = 'pub fn alpha() -> i64 { return 1; }\n';
  const modB = 'pub fn bravo() -> i64 { return 1; }\n'; // 与 modA 等长(alpha→bravo)
  fs.writeFileSync(hmod, modA, 'utf8');
  fs.utimesSync(hmod, new Date(1700000000000), new Date(1700000000000));
  fs.writeFileSync(hmain, hsrc, 'utf8');
  const s = spawnLsp();
  try {
    s.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    await s.waitFor(rs => rs.some(x => x.id === 1));
    s.send({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: huri, languageId: 'ming', version: 1, text: hsrc } } });
    let rs = await s.waitFor(rs => pubsOf(rs).length >= 1);
    const d0 = pubsOf(rs)[0]?.params?.diagnostics ?? [];
    const before = fs.statSync(hmod, { bigint: true });
    fs.writeFileSync(hmod, modB, 'utf8');
    fs.utimesSync(hmod, new Date(1700000000000), new Date(1700000000000));
    const after = fs.statSync(hmod, { bigint: true });
    const sameStat = before.mtimeNs === after.mtimeNs && before.size === after.size
      && before.ino === after.ino && before.dev === after.dev;
    s.send({ jsonrpc: '2.0', method: 'textDocument/didChange', params: { textDocument: { uri: huri, version: 2 }, contentChanges: [{ text: hsrc }] } });
    rs = await s.waitFor(rs => pubsOf(rs).length >= 2);
    const d1 = pubsOf(rs)[1]?.params?.diagnostics ?? [];
    check('同 mtimeNs+size+ino/dev 改写由内容哈希使诊断缓存失效',
      sameStat && d0.length === 0 && d1.length >= 1 && String(d1[0].code).startsWith('M'),
      `sameStat=${sameStat} d0=${JSON.stringify(d0)} d1=${JSON.stringify(d1).slice(0, 200)}`);
    s.send({ jsonrpc: '2.0', id: 2, method: 'shutdown', params: null });
    await s.waitFor(rs => rs.some(x => x.id === 2));
    s.send({ jsonrpc: '2.0', method: 'exit', params: null });
    const code = await s.exited;
    check('同 stat 改写会话 exit 0', code === 0, `code=${code} err=${s.err().slice(0, 120)}`);
  } catch (e) {
    check('同 mtimeNs+size+ino/dev 改写由内容哈希使诊断缓存失效', false, String(e?.message ?? e));
    check('同 stat 改写会话 exit 0', false, String(e?.message ?? e));
    try { s.child.kill(); } catch { /* ignore */ }
  }
}

// ---- parseModuleFile:高分辨率 mtimeNs 失效 + 词法错误 null 缓存/恢复 ----
{
  const pdir = path.join(TMP, 'parsems');
  fs.mkdirSync(pdir, { recursive: true });
  const pmod = path.join(pdir, 'helper.ming');
  const pmain = path.join(pdir, 'main.ming');
  const puse = 'use helper;\nfn main() with io {\n  helper.\n}\n';
  const labels = (r) => (r?.items ?? []).map(x => x.label);
  fs.writeFileSync(pmod, 'pub fn alpha() -> i64 { return 1; }\n', 'utf8');
  fs.utimesSync(pmod, 1700000000, 1700000000.1234);
  const st1 = fs.statSync(pmod, { bigint: true });
  const l1 = labels(completionFor(pmain, puse, 2, 9));
  fs.writeFileSync(pmod, 'pub fn bravo() -> i64 { return 1; }\n', 'utf8');
  fs.utimesSync(pmod, 1700000000, 1700000000.1239);
  const st2 = fs.statSync(pmod, { bigint: true });
  const l2 = labels(completionFor(pmain, puse, 2, 9));
  check('parseModuleFile 高分辨率 stat 失效(同 mtimeMs+size 但 mtimeNs 不同)',
    JSON.stringify(l1) === JSON.stringify(['alpha']) && JSON.stringify(l2) === JSON.stringify(['bravo'])
    && st1.size === st2.size && st1.mtimeMs === st2.mtimeMs && st1.mtimeNs !== st2.mtimeNs,
    `l1=${JSON.stringify(l1)} l2=${JSON.stringify(l2)} ms=${st1.mtimeMs}/${st2.mtimeMs} ns=${st1.mtimeNs}/${st2.mtimeNs}`);
  fs.writeFileSync(pmod, 'pub fn broken() -> i64 { return "x; }\n', 'utf8');
  fs.utimesSync(pmod, 1700000001, 1700000001.0001);
  const b1 = completionFor(pmain, puse, 2, 9);
  const b2 = completionFor(pmain, puse, 2, 9);
  fs.writeFileSync(pmod, 'pub fn alpha() -> i64 { return 1; }\n', 'utf8');
  fs.utimesSync(pmod, 1700000002, 1700000002.0002);
  const l3 = labels(completionFor(pmain, puse, 2, 9));
  check('parseModuleFile 词法错误 null 可重复命中并随文件改写恢复',
    (b1?.items ?? []).length === 0 && (b2?.items ?? []).length === 0
    && JSON.stringify(l3) === JSON.stringify(['alpha']),
    `b1=${JSON.stringify(b1)} b2=${JSON.stringify(b2)} l3=${JSON.stringify(l3)}`);
}

// ---- LRU 上界与逐出后重建(文档分析缓存 32 / parseModuleFile 64) ----
{
  const ldir = path.join(TMP, 'lru');
  fs.mkdirSync(ldir, { recursive: true });
  let docOk = true;
  const dfiles = [];
  for (let i = 0; i < 40; i++) {
    const f = path.join(ldir, `d${i}.ming`);
    const src = `fn f${i}() -> i64 { return ${i}; }\n`;
    fs.writeFileSync(f, src, 'utf8');
    dfiles.push({ f, src, name: `f${i}` });
  }
  for (let i = 0; i < 40; i++) {
    const syms = documentSymbolsFor(dfiles[i].f, dfiles[i].src);
    if (!Array.isArray(syms) || syms.length !== 1 || syms[0].name !== dfiles[i].name) docOk = false;
  }
  for (let i = 0; i < 5; i++) { // 早期条目已逐出,重查仍一致
    const syms = documentSymbolsFor(dfiles[i].f, dfiles[i].src);
    if (!Array.isArray(syms) || syms.length !== 1 || syms[0].name !== dfiles[i].name) docOk = false;
  }
  check('文档分析缓存超过 LRU 上界(32)逐出后重建结果一致', docOk);
  let modOk = true;
  const mbase = path.join(ldir, 'lru_main.ming');
  const mcount = 66;
  for (let i = 0; i < mcount; i++) {
    const mf = path.join(ldir, `m${i}.ming`);
    fs.writeFileSync(mf, `pub fn g${i}() -> i64 { return ${i}; }\n`, 'utf8');
    const line2 = `  m${i}.`;
    const src = `use m${i};\nfn main() with io {\n${line2}\n}\n`;
    const got = (completionFor(mbase, src, 2, line2.length)?.items ?? []).map(x => x.label);
    if (JSON.stringify(got) !== JSON.stringify([`g${i}`])) { modOk = false; break; }
  }
  // 第 0 个模块已被 64 上限逐出;重查(重建)与末尾命中均正确
  {
    const line0 = '  m0.';
    const src0 = `use m0;\nfn main() with io {\n${line0}\n}\n`;
    const got0 = (completionFor(mbase, src0, 2, line0.length)?.items ?? []).map(x => x.label);
    if (JSON.stringify(got0) !== JSON.stringify(['g0'])) modOk = false;
    const last = mcount - 1;
    const lineL = `  m${last}.`;
    const srcL = `use m${last};\nfn main() with io {\n${lineL}\n}\n`;
    const gotL = (completionFor(mbase, srcL, 2, lineL.length)?.items ?? []).map(x => x.label);
    if (JSON.stringify(gotL) !== JSON.stringify([`g${last}`])) modOk = false;
  }
  check('parseModuleFile 缓存超过 LRU 上界(64)逐出后重建结果一致', modOk);
}

// ---- 词法错误 hover:含 std 词不重复解析/无陈旧,改文后恢复 ----
{
  const xdir = path.join(TMP, 'lexerr');
  fs.mkdirSync(xdir, { recursive: true });
  const xfile = path.join(xdir, 'lex.ming');
  const xuri = 'file:///' + xfile.replace(/\\/g, '/');
  const badSrc = 'fn main() with io {\n    let s = "std;\n}\n';
  const goodSrc = '/// ok docs\nfn main() with io {}\n';
  fs.writeFileSync(xfile, badSrc, 'utf8');
  const s = spawnLsp();
  try {
    s.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    await s.waitFor(rs => rs.some(x => x.id === 1));
    s.send({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: xuri, languageId: 'ming', version: 1, text: badSrc } } });
    let rs = await s.waitFor(rs => pubsOf(rs).length >= 1);
    const badDiag = pubsOf(rs)[0]?.params?.diagnostics ?? [];
    s.send({ jsonrpc: '2.0', id: 10, method: 'textDocument/hover', params: { textDocument: { uri: xuri }, position: { line: 1, character: 12 } } });
    s.send({ jsonrpc: '2.0', id: 11, method: 'textDocument/hover', params: { textDocument: { uri: xuri }, position: { line: 0, character: 3 } } });
    s.send({ jsonrpc: '2.0', id: 12, method: 'textDocument/hover', params: { textDocument: { uri: xuri }, position: { line: 1, character: 16 } } });
    rs = await s.waitFor(rs => [10, 11, 12].every(id => rs.some(x => x.id === id)));
    const byId = (id) => rs.find(x => x.id === id)?.result;
    check('词法错误(含 std 词) hover 多次/多位置均为 null 且诊断已推送',
      badDiag.length >= 1 && String(badDiag[0].code).startsWith('M')
      && byId(10) === null && byId(11) === null && byId(12) === null,
      `diag=${JSON.stringify(badDiag).slice(0, 120)} h=${JSON.stringify([byId(10), byId(11), byId(12)])}`);
    s.send({ jsonrpc: '2.0', method: 'textDocument/didChange', params: { textDocument: { uri: xuri, version: 2 }, contentChanges: [{ text: goodSrc }] } });
    await s.waitFor(rs => pubsOf(rs).length >= 2);
    s.send({ jsonrpc: '2.0', id: 13, method: 'textDocument/hover', params: { textDocument: { uri: xuri }, position: { line: 1, character: 3 } } });
    rs = await s.waitFor(rs => rs.some(x => x.id === 13));
    const hv = rs.find(x => x.id === 13)?.result?.contents?.value ?? '';
    check('词法错误后 didChange 恢复 hover(无陈旧 parseError/null)',
      hv.includes('fn main() with io') && hv.includes('ok docs'), JSON.stringify(hv.slice(0, 120)));
    s.send({ jsonrpc: '2.0', id: 2, method: 'shutdown', params: null });
    await s.waitFor(rs => rs.some(x => x.id === 2));
    s.send({ jsonrpc: '2.0', method: 'exit', params: null });
    const code = await s.exited;
    check('词法错误 hover 会话 exit 0', code === 0, `code=${code} err=${s.err().slice(0, 120)}`);
  } catch (e) {
    check('词法错误(含 std 词) hover 多次/多位置均为 null 且诊断已推送', false, String(e?.message ?? e));
    check('词法错误后 didChange 恢复 hover(无陈旧 parseError/null)', false, String(e?.message ?? e));
    check('词法错误 hover 会话 exit 0', false, String(e?.message ?? e));
    try { s.child.kill(); } catch { /* ignore */ }
  }
}

fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${passed} 通过,${failed} 失败`);
process.exit(failed ? 1 : 0);
