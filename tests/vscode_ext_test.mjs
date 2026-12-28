// tests/vscode_ext_test.mjs — P3-D VS Code 扩展脚手架离线测试（零第三方依赖、离线、无端口/无网络）。
// 用法: node tests/vscode_ext_test.mjs → 打印 ✓/✗ 与「VS Code 扩展测试: N 通过, M 失败」，exit 0/1。
//
// 覆盖:
//   - 清单/语法/language-configuration 静态校验（JSON 有效、无依赖、路径存在、正则可编译）
//   - lspClient 纯 Node 模块：Content-Length 字节级分帧（UTF-8 中文/emoji、逐字节切分、合并帧、
//     额外头部、坏帧跳过、不完整帧等待）
//   - 真实 `bin/ming.js lsp` 子进程：initialize capabilities、诊断推送（语法/类型错 + 合法文档）、
//     hover/completion/definition/documentSymbol、didSave/didClose、JSON-RPC 错误、shutdown/exit 0
//   - 错误路径：缺失可执行、早退子进程、未启动请求、挂死服务 close/kill
//   - extension.js：无 vscode 时不可加载、静态依赖审计、mock vscode 宿主下 activate/诊断/四 provider/
//     配置重启/didClose/deactivate（**mock host，不是真实 VS Code GUI 宿主验证**）
// 临时文件 mkdtemp 于 os.tmpdir()，结束清理；不 require('vscode')。

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXT_DIR = path.join(ROOT, 'editors', 'vscode');
const MING = path.join(ROOT, 'bin', 'ming.js');
const { encodeMessage, MessageParser, LspClient, LspResponseError, resolveServerCommand } = require(path.join(EXT_DIR, 'lspClient.js'));
const kindMap = require(path.join(EXT_DIR, 'kindMap.js'));

// VS Code 真实枚举数值（0 基；与 LSP 1 基不同）。测试用同一份表定义 mock 宿主枚举与 kindMap 单元期望。
const VSCODE_COMPLETION_KINDS = Object.freeze({
  Text: 0, Method: 1, Function: 2, Constructor: 3, Field: 4, Variable: 5, Class: 6, Interface: 7,
  Module: 8, Property: 9, Unit: 10, Value: 11, Enum: 12, Keyword: 13, Snippet: 14, Color: 15,
  File: 16, Reference: 17, Folder: 18, EnumMember: 19, Constant: 20, Struct: 21, Event: 22,
  Operator: 23, TypeParameter: 24,
});
const VSCODE_SYMBOL_KINDS = Object.freeze({
  File: 0, Module: 1, Namespace: 2, Package: 3, Class: 4, Method: 5, Property: 6, Field: 7,
  Constructor: 8, Enum: 9, Interface: 10, Function: 11, Variable: 12, Constant: 13, String: 14,
  Number: 15, Boolean: 16, Array: 17, Object: 18, Key: 19, Null: 20, EnumMember: 21, Struct: 22,
  Event: 23, Operator: 24, TypeParameter: 25,
});

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-vscode-ext-'));
const liveClients = new Set();
let total = 0;
const failures = [];

function check(name, cond, detail = '') {
  total += 1;
  if (cond) {
    console.log(`✓ ${name}`);
  } else {
    failures.push(name);
    console.log(`✗ ${name}${detail ? ' — ' + detail : ''}`);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(fn, timeoutMs = 5000, intervalMs = 10) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    let value = false;
    try { value = fn(); } catch { value = false; }
    if (value) return value;
    if (Date.now() >= deadline) return null;
    await sleep(intervalMs);
  }
}

function uriFor(p) {
  return 'file:///' + p.replace(/\\/g, '/');
}

function spawnNodeCheck(file) {
  return spawnSync(process.execPath, ['--check', file], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
}

function track(client) {
  liveClients.add(client);
  return client;
}

// ===================== A. 清单 / 语法 / 配置静态校验 =====================

function makeGrammarRegexWalker() {
  const regexes = [];
  const walk = (node, trail) => {
    if (!node || typeof node !== 'object') return;
    for (const key of ['match', 'begin', 'end']) {
      if (typeof node[key] === 'string') regexes.push({ where: `${trail}.${key}`, source: node[key] });
    }
    for (const [key, value] of Object.entries(node)) {
      if (value && typeof value === 'object') walk(value, `${trail}.${key}`);
    }
  };
  return { regexes, walk };
}

{
  const pkgPath = path.join(EXT_DIR, 'package.json');
  const grammarPath = path.join(EXT_DIR, 'syntaxes', 'ming.tmLanguage.json');
  const langCfgPath = path.join(EXT_DIR, 'language-configuration.json');
  const extPath = path.join(EXT_DIR, 'extension.js');
  const clientPath = path.join(EXT_DIR, 'lspClient.js');

  const kindMapPath = path.join(EXT_DIR, 'kindMap.js');
  check('A1 清单文件集合存在（package.json/extension.js/lspClient.js/kindMap.js/syntaxes/ming.tmLanguage.json/language-configuration.json）',
    [pkgPath, extPath, clientPath, kindMapPath, grammarPath, langCfgPath].every((p) => fs.existsSync(p) && fs.statSync(p).isFile()));

  let pkg = null;
  try { pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')); } catch { pkg = null; }
  const lang = pkg && pkg.contributes && Array.isArray(pkg.contributes.languages) ? pkg.contributes.languages[0] : null;
  const grammars = pkg && pkg.contributes && Array.isArray(pkg.contributes.grammars) ? pkg.contributes.grammars : [];
  const mingPathProp = pkg && pkg.contributes && pkg.contributes.configuration
    && pkg.contributes.configuration.properties && pkg.contributes.configuration.properties['ming.path'];
  check('A2 package.json 有效且为 VS Code 扩展清单（name/publisher/version/engines.vscode ^1.82.0（内置 Node ≥18）/main/activationEvents onLanguage:ming）',
    !!pkg && pkg.name === 'ming-language' && typeof pkg.publisher === 'string' && pkg.publisher.length > 0
    && /^0\.0\.\d+-preview$/.test(pkg.version) && pkg.engines?.vscode === '^1.82.0'
    && pkg.main === './extension.js' && Array.isArray(pkg.activationEvents) && pkg.activationEvents.includes('onLanguage:ming'));

  check('A3 contributes.languages: id=ming / extensions 含 .ming / configuration 路径存在；grammars 指向存在的语法文件且 scopeName=source.ming',
    !!lang && lang.id === 'ming' && Array.isArray(lang.extensions) && lang.extensions.includes('.ming')
    && typeof lang.configuration === 'string' && fs.existsSync(path.resolve(EXT_DIR, lang.configuration))
    && grammars.length === 1 && grammars[0].language === 'ming' && grammars[0].scopeName === 'source.ming'
    && typeof grammars[0].path === 'string' && fs.existsSync(path.resolve(EXT_DIR, grammars[0].path)));

  check('A4 contributes.configuration ming.path 为 string 且 default=ming；零第三方依赖（无 dependencies/devDependencies/optionalDependencies）且 private=true',
    !!mingPathProp && mingPathProp.type === 'string' && mingPathProp.default === 'ming'
    && pkg.private === true && pkg.dependencies === undefined && pkg.devDependencies === undefined
    && pkg.optionalDependencies === undefined && !JSON.stringify(pkg).includes('vscode-languageclient'));

  let langCfg = null;
  try { langCfg = JSON.parse(fs.readFileSync(langCfgPath, 'utf8')); } catch { langCfg = null; }
  const langCfgOk = !!langCfg
    && langCfg.comments && langCfg.comments.lineComment === '//'
    && Array.isArray(langCfg.comments.blockComment) && langCfg.comments.blockComment[0] === '/*' && langCfg.comments.blockComment[1] === '*/'
    && Array.isArray(langCfg.brackets) && JSON.stringify(langCfg.brackets) === JSON.stringify([['{', '}'], ['[', ']'], ['(', ')']])
    && Array.isArray(langCfg.autoClosingPairs) && langCfg.autoClosingPairs.length >= 3
    && Array.isArray(langCfg.surroundingPairs) && langCfg.surroundingPairs.length >= 3
    && typeof langCfg.wordPattern === 'string' && (() => { try { new RegExp(langCfg.wordPattern); return true; } catch { return false; } })()
    && langCfg.indentationRules && (() => {
      try {
        new RegExp(langCfg.indentationRules.increaseIndentPattern);
        new RegExp(langCfg.indentationRules.decreaseIndentPattern);
        return true;
      } catch { return false; }
    })();
  check('A5 language-configuration.json 有效：// 与 /* */ 注释、括号/自动闭合/环绕对、可编译 wordPattern/缩进正则', langCfgOk);

  let grammar = null;
  try { grammar = JSON.parse(fs.readFileSync(grammarPath, 'utf8')); } catch { grammar = null; }
  const repo = grammar && grammar.repository ? grammar.repository : {};
  check('A6 ming.tmLanguage.json 有效：name=Ming / scopeName=source.ming / fileTypes 含 ming / patterns 含 comments,strings,numbers,declarations,keywords,constants,types,operators',
    !!grammar && grammar.name === 'Ming' && grammar.scopeName === 'source.ming'
    && Array.isArray(grammar.fileTypes) && grammar.fileTypes.includes('ming')
    && Array.isArray(grammar.patterns) && grammar.patterns.length >= 8
    && ['comments', 'strings', 'numbers', 'declarations', 'keywords', 'constants', 'types', 'operators'].every((k) => !!repo[k]));

  const walker = makeGrammarRegexWalker();
  walker.walk(grammar, 'grammar');
  let badRegex = null;
  for (const { where, source } of walker.regexes) {
    try { new RegExp(source); } catch (err) { badRegex = `${where}: ${source} (${err.message})`; break; }
  }
  check('A7 语法内全部 TextMate 正则可被 JS RegExp 编译（无 Oniguruma 专有语法；共 ' + walker.regexes.length + ' 条）',
    walker.regexes.length >= 20 && badRegex === null, badRegex || '');

  const kwTexts = (repo.keywords?.patterns || []).map((p) => p.match).filter(Boolean);
  const kwRe = new RegExp(kwTexts.map((s) => `(?:${s})`).join('|'));
  const keyWords = ['fn', 'let', 'mut', 'if', 'else', 'match', 'while', 'for', 'in', 'loop', 'break', 'continue', 'return',
    'struct', 'enum', 'trait', 'impl', 'use', 'with', 'async', 'await', 'pub', 'const', 'test', 'unsafe', 'extern', 'requires', 'ensures', 'invariant', 'as', 'host', 'self'];
  const missingKw = keyWords.filter((w) => !kwRe.test(w) || kwRe.test(`${w}x`));
  check('A8 关键字规则覆盖语言关键字（fn/let/mut/if/else/match/while/for/in/return/struct/enum/trait/impl/use/with/async/await/pub/const/test 等 32 词，整词匹配）',
    missingKw.length === 0, `missing=${missingKw.join(',')}`);

  const constTexts = (repo.constants?.patterns || []).map((p) => p.match).filter(Boolean);
  const constRe = new RegExp(constTexts.map((s) => `(?:${s})`).join('|'));
  const typeTexts = (repo.types?.patterns || []).map((p) => p.match).filter(Boolean);
  const typeRe = new RegExp(typeTexts.map((s) => `(?:${s})`).join('|'));
  check('A9 常量与类型规则：true/false/self/Some/None/Ok/Err 与 i64/u8/f64/str/bool/Vec/Map/Option/Result/Json 命中',
    ['true', 'false'].every((w) => constRe.test(w)) && ['self'].every((w) => kwRe.test(w))
    && ['Some', 'None', 'Ok', 'Err'].every((w) => constRe.test(w))
    && ['i64', 'u8', 'f64', 'str', 'bool', 'Vec', 'Map', 'Option', 'Result', 'Json'].every((w) => typeRe.test(w)));

  const declPatterns = repo.declarations?.patterns || [];
  const fnDecl = declPatterns[0] ? new RegExp(declPatterns[0].match).exec('fn add(a: i64) -> i64') : null;
  const structDecl = declPatterns[1] ? new RegExp(declPatterns[1].match).exec('struct Point { x: i64 }') : null;
  const implDecl = declPatterns[2] ? new RegExp(declPatterns[2].match).exec('impl Geo for Point {') : null;
  check('A10 声明规则捕获：fn add → function 名 add；struct Point → 类型名 Point；impl Geo for Point → impl/for 关键字与 trait/type 捕获',
    !!fnDecl && fnDecl[3] === 'add' && !!structDecl && structDecl[3] === 'Point'
    && !!implDecl && implDecl[1] === 'impl' && implDecl[3] === 'Geo' && implDecl[5] === 'for' && implDecl[7] === 'Point'
    && declPatterns[2].captures['1'].name === 'keyword.other.impl.ming'
    && declPatterns[2].captures['5'].name === 'keyword.control.for.ming'
    && fnDecl && fnDecl[1] === 'fn' && structDecl && structDecl[1] === 'struct');

  const strRule = repo.strings?.patterns?.[0];
  const escapeRe = strRule && strRule.patterns?.[0] ? new RegExp(strRule.patterns[0].match) : null;
  const interpRe = strRule && strRule.patterns?.[1] ? new RegExp(strRule.patterns[1].begin) : null;
  const lineCommentRe = repo.comments?.patterns?.[0] ? new RegExp(repo.comments.patterns[0].match) : null;
  const blockBeginRe = repo.comments?.patterns?.[1] ? new RegExp(repo.comments.patterns[1].begin) : null;
  const numRes = (repo.numbers?.patterns || []).map((p) => new RegExp(p.match));
  check('A11 字符串/插值/注释/数字模式行为：\\\\" 与 \\\\{ 命中、未转义 { 不命中插值、// 与 /* 命中、42i64/3.14f64/0xFF 命中',
    !!escapeRe && escapeRe.test('\\"') && escapeRe.test('\\\\') && !!interpRe && interpRe.test('\\{') && !interpRe.test('{')
    && !!lineCommentRe && lineCommentRe.test('// hi') && lineCommentRe.test('/// doc') && !lineCommentRe.test('let x = 1;')
    && !!blockBeginRe && blockBeginRe.test('/* x */')
    && numRes.some((re) => re.test('42i64')) && numRes.some((re) => re.test('3.14f64'))
    && numRes.some((re) => re.test('0xFF')) && !numRes.some((re) => re.test('foo')));

  const chkClient = spawnNodeCheck(clientPath);
  const chkExt = spawnNodeCheck(extPath);
  const chkKind = spawnNodeCheck(kindMapPath);
  check('A12 逐个 node --check lspClient.js / extension.js / kindMap.js 通过（每文件单独调用）',
    chkClient.status === 0 && chkExt.status === 0 && chkKind.status === 0,
    `${chkClient.stderr || ''} ${chkExt.stderr || ''} ${chkKind.stderr || ''}`.trim());

  const extSource = fs.readFileSync(extPath, 'utf8');
  const clientReq = spawnSync(process.execPath, ['-e', `const m=require(${JSON.stringify(clientPath)});process.stdout.write(Object.keys(m).sort().join(','))`],
    { encoding: 'utf8', timeout: 30000 });
  check('A13 lspClient.js 在无 vscode 的纯 Node 子进程可加载并导出 encodeMessage/MessageParser/LspClient/LspResponseError/resolveServerCommand',
    clientReq.status === 0 && clientReq.stdout === 'LspClient,LspResponseError,MessageParser,encodeMessage,resolveServerCommand',
    `status=${clientReq.status} out=${clientReq.stdout} err=${clientReq.stderr}`);

  const extNoHost = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(extPath)})`], { encoding: 'utf8', timeout: 30000 });
  check('A14 extension.js 在无宿主时因缺少 vscode 模块而失败（MODULE_NOT_FOUND 指向 vscode，证明宿主依赖边界）',
    extNoHost.status !== 0 && /MODULE_NOT_FOUND/.test(extNoHost.stderr) && extNoHost.stderr.includes('vscode'),
    `status=${extNoHost.status} err=${(extNoHost.stderr || '').slice(0, 200)}`);

  const extCodeOnly = extSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const requires = [...extCodeOnly.matchAll(/require\((['"])([^'"]+)\1\)/g)].map((m) => m[2]).sort();
  check('A15 extension.js 依赖审计：仅 vscode / node:path / ./lspClient.js / ./kindMap.js；注册四 provider 与 didOpen/didChange/didSave/didClose',
    JSON.stringify(requires) === JSON.stringify(['./kindMap.js', './lspClient.js', 'node:path', 'vscode'])
    && ['registerHoverProvider', 'registerCompletionItemProvider', 'registerDefinitionProvider', 'registerDocumentSymbolProvider',
      'onDidOpenTextDocument', 'onDidChangeTextDocument', 'onDidSaveTextDocument', 'onDidCloseTextDocument']
      .every((name) => extSource.includes(name))
    && extCodeOnly.includes('mapCompletionKind(raw.kind, vscode.CompletionItemKind)')
    && extCodeOnly.includes('mapSymbolKind(sym.kind, vscode.SymbolKind)')
    && /module\.exports\s*=\s*\{\s*activate\s*,\s*deactivate\s*\}/.test(extSource));

  // kindMap 单元断言：显式 LSP(1 基) → VS Code(0 基) 映射，覆盖 0 基枚举表与未知回落。
  const tableNamesOk = Object.keys(kindMap.COMPLETION_KIND_NAMES).length === 25
    && Object.keys(kindMap.SYMBOL_KIND_NAMES).length === 26
    && Object.values(kindMap.COMPLETION_KIND_NAMES).every((n) => typeof VSCODE_COMPLETION_KINDS[n] === 'number')
    && Object.values(kindMap.SYMBOL_KIND_NAMES).every((n) => typeof VSCODE_SYMBOL_KINDS[n] === 'number');
  const compMapCases = [
    ['Method', 2, 1], ['Function', 3, 2], ['Field', 5, 4], ['Variable', 6, 5], ['Module', 9, 8],
    ['Keyword', 14, 13], ['EnumMember', 20, 19], ['Struct', 22, 21], ['TypeParameter', 25, 24], ['Text', 1, 0],
  ];
  const compMapOk = compMapCases.every(([, lsp, vs]) => kindMap.mapCompletionKind(lsp, VSCODE_COMPLETION_KINDS) === vs);
  check('A16 mapCompletionKind 单元映射：LSP 2→VS Code Method(1) / 5→Field(4) / 14→Keyword(13) / 22→Struct(21) / 25→TypeParameter(24) 等；未知/缺失→undefined',
    tableNamesOk && compMapOk
    && [0, 26, 99, -1, 2.5, '2', null, undefined, NaN].every((bad) => kindMap.mapCompletionKind(bad, VSCODE_COMPLETION_KINDS) === undefined)
    && kindMap.mapCompletionKind(2, undefined) === undefined
    && kindMap.mapCompletionKind(2, {}) === undefined);

  const symMapCases = [
    ['Class', 5, 4], ['Method', 6, 5], ['Field', 8, 7], ['Enum', 10, 9], ['Interface', 11, 10],
    ['Function', 12, 11], ['Constant', 14, 13], ['EnumMember', 22, 21], ['Struct', 23, 22], ['TypeParameter', 26, 25],
  ];
  const symMapOk = symMapCases.every(([, lsp, vs]) => kindMap.mapSymbolKind(lsp, VSCODE_SYMBOL_KINDS) === vs);
  check('A17 mapSymbolKind 单元映射：LSP 12→VS Code Function(11) / 23→Struct(22) / 8→Field(7) / 6→Method(5) / 11→Interface(10) / 26→TypeParameter(25)；未知/缺失→Object(18)',
    symMapOk && [0, 27, 99, 1.5, '12', null, undefined, NaN].every((bad) => kindMap.mapSymbolKind(bad, VSCODE_SYMBOL_KINDS) === 18)
    && kindMap.mapSymbolKind(99, undefined) === 18 && kindMap.mapSymbolKind(12, {}) === 18);
}

// ===================== B. lspClient 帧协议单元 =====================

{
  const ascii = { jsonrpc: '2.0', id: 1, method: 'test', params: { ok: true } };
  const buf = encodeMessage(ascii);
  const headerEnd = buf.indexOf('\r\n\r\n');
  const header = headerEnd >= 0 ? buf.subarray(0, headerEnd).toString('ascii') : '';
  const bodyBuf = headerEnd >= 0 ? buf.subarray(headerEnd + 4) : Buffer.alloc(0);
  const expectLen = Buffer.byteLength(JSON.stringify(ascii), 'utf8');
  check('B1 encodeMessage 返回 Buffer：Content-Length 头 + CRLFCRLF + UTF-8 JSON 体（ASCII）',
    Buffer.isBuffer(buf) && header === `Content-Length: ${expectLen}` && bodyBuf.length === expectLen
    && JSON.stringify(JSON.parse(bodyBuf.toString('utf8'))) === JSON.stringify(ascii));

  const uni = { jsonrpc: '2.0', id: 2, method: 'textDocument/publishDiagnostics', params: { message: '中文 😀 é', n: '你好世界' } };
  const uniBuf = encodeMessage(uni);
  const uniEnd = uniBuf.indexOf('\r\n\r\n');
  const uniHead = uniBuf.subarray(0, uniEnd).toString('ascii');
  const uniBody = uniBuf.subarray(uniEnd + 4);
  const uniJson = JSON.stringify(uni);
  const uniBytes = Buffer.byteLength(uniJson, 'utf8');
  check('B2 UTF-8 字节口径：中文/emoji 消息 Content-Length = 字节数（> 字符数），体按字节切片后解码逐字一致',
    uniHead === `Content-Length: ${uniBytes}` && uniBytes > uniJson.length && uniBody.length === uniBytes
    && JSON.parse(uniBody.toString('utf8')).params.message === '中文 😀 é');

  const m1 = { jsonrpc: '2.0', id: 10, result: { a: 1 } };
  const m2 = { jsonrpc: '2.0', method: 'note', params: { text: '中文 😀' } };
  const m3 = { jsonrpc: '2.0', id: 11, result: null };
  const coalesced = Buffer.concat([encodeMessage(m1), encodeMessage(m2), encodeMessage(m3)]);
  const p1 = new MessageParser();
  const got1 = p1.push(coalesced);
  check('B3 合并帧：一次 push 解出 3 条消息且顺序/内容一致、无残留字节',
    JSON.stringify(got1) === JSON.stringify([m1, m2, m3]) && p1.pendingBytes === 0 && p1.invalidFrames === 0);

  const p2 = new MessageParser();
  const byteGot = [];
  for (let i = 0; i < coalesced.length; i += 1) {
    byteGot.push(...p2.push(coalesced.subarray(i, i + 1)));
  }
  check('B4 逐字节切分（含多字节 UTF-8 边界）：3 条消息完整还原、无解析错误',
    JSON.stringify(byteGot) === JSON.stringify([m1, m2, m3]) && p2.pendingBytes === 0 && p2.invalidFrames === 0);

  const splitTarget = encodeMessage(uni);
  let splitOk = true;
  for (let cut = 1; cut < splitTarget.length; cut += 1) {
    const p = new MessageParser();
    const a = p.push(splitTarget.subarray(0, cut));
    const b = p.push(splitTarget.subarray(cut));
    if (a.length !== 0 || b.length !== 1 || JSON.stringify(b[0]) !== JSON.stringify(uni) || p.pendingBytes !== 0) {
      splitOk = false;
      break;
    }
  }
  check('B5 任意单切点（全部 ' + (splitTarget.length - 1) + ' 个字节边界）均解出唯一消息且内容一致',
    splitOk);

  const p3 = new MessageParser();
  const partial = splitTarget.subarray(0, splitTarget.length - 5);
  const firstPart = p3.push(partial);
  const pendingBefore = p3.pendingBytes;
  const restPart = p3.push(splitTarget.subarray(splitTarget.length - 5));
  check('B6 不完整消息体：先返回 [] 且保留字节，补齐后返回消息并把 pendingBytes 归零',
    firstPart.length === 0 && pendingBefore > 0 && restPart.length === 1 && p3.pendingBytes === 0
    && JSON.stringify(restPart[0]) === JSON.stringify(uni));

  const withHeaders = Buffer.concat([
    Buffer.from('Content-Type: application/vscode-jsonrpc; charset=utf-8\r\ncontent-length: ', 'ascii'),
    Buffer.from(String(Buffer.byteLength(JSON.stringify(m1), 'utf8')), 'ascii'),
    Buffer.from('\r\nX-Extra: 1\r\n\r\n', 'ascii'),
    Buffer.from(JSON.stringify(m1), 'utf8'),
  ]);
  const p4 = new MessageParser();
  const got4 = p4.push(withHeaders);
  check('B7 额外头部/大小写不敏感 Content-Length/多余头：仍正确解析消息',
    got4.length === 1 && JSON.stringify(got4[0]) === JSON.stringify(m1) && p4.invalidFrames === 0);

  const badNoLength = Buffer.from('X-No-Length: 1\r\n\r\n', 'ascii');
  // 坏 JSON 体：Content-Length 指向 `{not json}` 非法 JSON
  const junkBody = Buffer.from('{not json}', 'utf8');
  const junkFrame = Buffer.concat([Buffer.from(`Content-Length: ${junkBody.length}\r\n\r\n`, 'ascii'), junkBody]);
  const arrayBody = Buffer.from('[]', 'utf8');
  const arrayFrame = Buffer.concat([Buffer.from(`Content-Length: ${arrayBody.length}\r\n\r\n`, 'ascii'), arrayBody]);
  const p5 = new MessageParser();
  const got5 = p5.push(Buffer.concat([badNoLength, junkFrame, arrayFrame, encodeMessage(m2)]));
  check('B8 坏帧容错：缺 Content-Length / 非法 JSON 体 / 非对象 JSON 均跳过并计 invalidFrames=3，后续有效帧照常解出',
    got5.length === 1 && JSON.stringify(got5[0]) === JSON.stringify(m2) && p5.invalidFrames === 3 && p5.pendingBytes === 0);

  const p6 = new MessageParser();
  const strGot = p6.push(encodeMessage(m3).toString('utf8'));
  check('B9 push 接受 string chunk（按 UTF-8 编码后解析）', strGot.length === 1 && strGot[0].id === 11 && strGot[0].result === null);

  const smallMsg = { jsonrpc: '2.0', id: 12, result: { ok: true } };
  const p7 = new MessageParser({ maxMessageBytes: 128 });
  const oversized = Buffer.from('Content-Length: 1000000\r\n\r\n', 'ascii');
  const notSafeInt = Buffer.from('Content-Length: 999999999999999999999999\r\n\r\n', 'ascii');
  const got7 = p7.push(Buffer.concat([oversized, notSafeInt, encodeMessage(smallMsg)]));
  const p8 = new MessageParser();
  const hugeDefault = Buffer.from('Content-Length: 999999999\r\n\r\n', 'ascii');
  const got8 = p8.push(Buffer.concat([hugeDefault, encodeMessage(m1)]));
  const p9 = new MessageParser({ maxMessageBytes: 4096 });
  const got9 = p9.push(encodeMessage(m2));
  check('B10 超大 Content-Length 防护：超 maxMessageBytes(自定义 1MB/默认 16MiB)或非安全整数 → invalidFrames++、不等待超大体，后续有效帧照常解析；限内消息正常',
    got7.length === 1 && got7[0].id === 12 && p7.invalidFrames === 2 && p7.pendingBytes === 0
    && got8.length === 1 && JSON.stringify(got8[0]) === JSON.stringify(m1) && p8.invalidFrames === 1 && p8.pendingBytes === 0
    && got9.length === 1 && JSON.stringify(got9[0]) === JSON.stringify(m2) && p9.invalidFrames === 0);
}

// ===================== C. 真实 `ming lsp` 子进程 =====================

async function main() {
  const RICH_URI = uriFor(path.join(TMP, 'rich.ming'));
  const RICH_TEXT = [
    '/// 加法 中文 😀',
    'fn add(a: i64, b: i64) -> i64 {',
    '    return a + b;',
    '}',
    'struct Point { x: i64, y: i64, }',
    'trait Geo { fn len2(self) -> i64; }',
    'impl Geo for Point { fn len2(self) -> i64 { return self.x * self.x + self.y * self.y; } }',
    'fn main() with io {',
    '    let n = add(1, 2);',
    '    let p = Point { x: 1, y: 2 };',
    '    print(str(n));',
    '    print(str(p.len2()));',
    '}',
    '',
  ].join('\n');
  const COMP_TEXT = [
    'struct Point { x: i64, y: i64, }',
    'trait Geo { fn len2(self) -> i64; }',
    'impl Geo for Point { fn len2(self) -> i64 { return self.x * self.x + self.y * self.y; } }',
    'fn main() with io {',
    '    let p = Point { x: 1, y: 2 };',
    '    p.',
    '}',
    '',
  ].join('\n');

  // ---- C 单元：resolveServerCommand ----
  {
    const def = resolveServerCommand();
    const def2 = resolveServerCommand({ mingPath: '   ' });
    const exe = resolveServerCommand({ mingPath: 'C:/Program Files/Ming/ming.exe' });
    const js = resolveServerCommand({ mingPath: MING });
    const jsNode = resolveServerCommand({ mingPath: MING, nodePath: '/custom/node' });
    check('C1 resolveServerCommand：默认 ming → {command:ming, args:["lsp"]}；空白回落默认；.exe 原样；.js → node <path> lsp（可覆盖 nodePath）且 env 含 ELECTRON_RUN_AS_NODE=1（仅 .js 路径）',
      def.command === 'ming' && JSON.stringify(def.args) === JSON.stringify(['lsp']) && def.env === undefined
      && def2.command === 'ming' && JSON.stringify(def2.args) === JSON.stringify(['lsp']) && def2.env === undefined
      && exe.command === 'C:/Program Files/Ming/ming.exe' && JSON.stringify(exe.args) === JSON.stringify(['lsp']) && exe.env === undefined
      && js.command === process.execPath && JSON.stringify(js.args) === JSON.stringify([MING, 'lsp'])
      && js.env && js.env.ELECTRON_RUN_AS_NODE === '1' && Object.keys(js.env).length === 1
      && jsNode.command === '/custom/node' && JSON.stringify(jsNode.args) === JSON.stringify([MING, 'lsp'])
      && jsNode.env && jsNode.env.ELECTRON_RUN_AS_NODE === '1');
  }

  // ---- C 主会话：真实 ming lsp 子进程 ----
  const events = [];
  const diagEvents = [];
  const stderrChunks = [];
  const clientErrors = [];
  const resolved = resolveServerCommand({ mingPath: MING });
  // 与 extension.js 相同的 env 合并：普通 Node 忽略 ELECTRON_RUN_AS_NODE，Electron 宿主据此以 Node 运行 .js。
  const client = track(new LspClient({
    command: resolved.command,
    args: resolved.args,
    cwd: TMP,
    env: { ...process.env, ...(resolved.env || {}) },
  }));
  client.on('diagnostics', (params) => { diagEvents.push(params); });
  client.on('stderr', (text) => { stderrChunks.push(text); });
  client.on('clientError', (err) => { clientErrors.push(err); });
  client.on('notification', (method) => { events.push(method); });

  try {
    client.start();
    const init = await client.initialize({ processId: process.pid, rootUri: null, capabilities: {} });
    const caps = init && init.capabilities;
    check('C2 initialize 握手 capability 实际值：textDocumentSync=1 / hoverProvider=true / completionProvider={resolveProvider:false,triggerCharacters:["."]} / definitionProvider=true / documentSymbolProvider=true',
      !!caps && caps.textDocumentSync === 1 && caps.hoverProvider === true
      && caps.completionProvider && caps.completionProvider.resolveProvider === false
      && JSON.stringify(caps.completionProvider.triggerCharacters) === JSON.stringify(['.'])
      && caps.definitionProvider === true && caps.documentSymbolProvider === true
      && init.serverInfo && init.serverInfo.name === 'ming-lsp' && typeof init.serverInfo.version === 'string'
      && client.serverCapabilities === caps && client.pendingCount === 0 && client.isRunning === true,
      JSON.stringify(init));

    // 合法 rich 文档：无诊断；UTF-8 文档注释经 hover 回传（服务端→客户端多字节体）
    client.didOpen(RICH_URI, RICH_TEXT, { version: 1 });
    const richDiag = await waitFor(() => diagEvents.find((p) => p.uri === RICH_URI && Array.isArray(p.diagnostics) && p.diagnostics.length === 0), 5000);
    check('C3 didOpen 合法文档（中文/emoji 文档注释）→ publishDiagnostics 空数组、uri 原样回显、UTF-8 帧可解',
      !!richDiag, JSON.stringify(diagEvents));

    // 无效文档：类型错误 M3002 + 未使用变量警告 W3101
    const BAD_URI = uriFor(path.join(TMP, 'bad.ming'));
    client.didOpen(BAD_URI, 'fn main() with io {\n    let x: i64 = "bad";\n}\n', { version: 1 });
    const badDiag = await waitFor(() => diagEvents.find((p) => p.uri === BAD_URI && p.diagnostics.length > 0), 5000);
    const m3002 = badDiag && badDiag.diagnostics.find((d) => d.code === 'M3002');
    const w3101 = badDiag && badDiag.diagnostics.find((d) => d.code === 'W3101');
    check('C4 didOpen 非法文档 → publishDiagnostics 含 M3002 severity=1 source=ming + hint，且含 W3101 severity=2',
      !!badDiag && !!m3002 && m3002.severity === 1 && m3002.source === 'ming'
      && typeof m3002.message === 'string' && m3002.message.includes('hint:')
      && !!m3002.range && m3002.range.start.line === 1 && m3002.range.start.character === 4
      && !!w3101 && w3101.severity === 2, JSON.stringify(badDiag));

    // didChange 非法 → 合法：新诊断为 []
    const CHANGE_URI = uriFor(path.join(TMP, 'change.ming'));
    client.didOpen(CHANGE_URI, 'fn f() -> i64 {\n    return "x";\n}\n', { version: 1 });
    const changeBad = await waitFor(() => diagEvents.find((p) => p.uri === CHANGE_URI && p.diagnostics.length > 0), 5000);
    client.didChange(CHANGE_URI, 'fn f() -> i64 {\n    return 1;\n}\n', 2);
    const changeGood = await waitFor(() => {
      const idx = diagEvents.findIndex((p) => p.uri === CHANGE_URI && p.diagnostics.length > 0);
      if (idx < 0) return null;
      return diagEvents.slice(idx + 1).find((p) => p.uri === CHANGE_URI && p.diagnostics.length === 0);
    }, 5000);
    check('C5 didChange 全量文本：非法文档先报诊断，改成合法后随后推送空诊断数组',
      !!changeBad && !!changeGood, JSON.stringify(diagEvents.filter((p) => p.uri === CHANGE_URI)));

    // hover
    const hover = await client.hover(RICH_URI, { line: 1, character: 4 });
    const hoverValue = hover && hover.contents && typeof hover.contents.value === 'string' ? hover.contents.value : '';
    check('C6 hover 声明 → markdown 含 fn add(a: i64, b: i64) -> i64 与中文/emoji 文档（服务端多字节响应体解析正确）',
      !!hover && hover.contents && hover.contents.kind === 'markdown'
      && hoverValue.includes('fn add(a: i64, b: i64) -> i64') && hoverValue.includes('加法 中文 😀'), hoverValue);
    const hoverNone = await client.hover(RICH_URI, { line: 20, character: 0 });
    check('C7 hover 空白越界位置 → result null', hoverNone === null);

    // completion
    const COMP_URI = uriFor(path.join(TMP, 'comp.ming'));
    client.didOpen(COMP_URI, COMP_TEXT, { version: 1 });
    const comp = await client.completion(COMP_URI, { line: 5, character: 6 });
    check('C8 completion 在 `p.` 处 → isIncomplete=false，items 依次 x(kind5)/y(kind5)/len2(kind2) 且带 detail',
      !!comp && comp.isIncomplete === false && Array.isArray(comp.items)
      && JSON.stringify(comp.items.map((i) => i.label)) === JSON.stringify(['x', 'y', 'len2'])
      && JSON.stringify(comp.items.map((i) => i.kind)) === JSON.stringify([5, 5, 2])
      && comp.items[0].detail === 'x: i64' && comp.items[2].detail === 'fn len2(self) -> i64', JSON.stringify(comp));

    // definition
    const def = await client.definition(RICH_URI, { line: 8, character: 13 });
    check('C9 definition 在调用 add 处 → uri 为当前文件、range 指向 fn add 名字（line 1, character 3..6）',
      !!def && def.uri === RICH_URI && def.range && def.range.start.line === 1 && def.range.start.character === 3
      && def.range.end.line === 1 && def.range.end.character === 6, JSON.stringify(def));
    const defNone = await client.definition(RICH_URI, { line: 11, character: 22 });
    check('C10 definition 非标识符位置 → null', defNone === null);

    // documentSymbol
    const syms = await client.documentSymbol(RICH_URI);
    const symAdd = Array.isArray(syms) ? syms.find((s) => s.name === 'add') : null;
    const symPoint = Array.isArray(syms) ? syms.find((s) => s.name === 'Point') : null;
    const symImpl = Array.isArray(syms) ? syms.find((s) => s.name === 'impl Geo for Point') : null;
    check('C11 documentSymbol → add(kind12) / Point(kind23, children x,y kind8) / impl Geo for Point(kind5, child len2 kind6) / main(kind12)',
      Array.isArray(syms) && !!symAdd && symAdd.kind === 12 && !!symPoint && symPoint.kind === 23
      && Array.isArray(symPoint.children) && JSON.stringify(symPoint.children.map((c) => c.name)) === JSON.stringify(['x', 'y'])
      && JSON.stringify(symPoint.children.map((c) => c.kind)) === JSON.stringify([8, 8])
      && !!symImpl && symImpl.kind === 5 && Array.isArray(symImpl.children) && symImpl.children[0].name === 'len2'
      && syms.some((s) => s.name === 'main' && s.kind === 12), JSON.stringify(syms && syms.map((s) => s.name)));

    // didSave / didClose
    client.didSave(RICH_URI);
    const afterSave = await client.hover(RICH_URI, { line: 1, character: 4 });
    check('C12 didSave 通知不破坏会话（随后 hover 仍返回 markdown）',
      !!afterSave && afterSave.contents && typeof afterSave.contents.value === 'string');
    client.didClose(COMP_URI);
    const hoverClosed = await client.hover(COMP_URI, { line: 1, character: 4 });
    check('C13 didClose 后服务端丢弃缓冲（对已关闭文档 hover → null）', hoverClosed === null);

    // 未知方法 → JSON-RPC -32601
    let rpcErr = null;
    try {
      await client.sendRequest('textDocument/rename', { textDocument: { uri: RICH_URI }, position: { line: 1, character: 4 }, newName: 'x' });
    } catch (err) {
      rpcErr = err;
    }
    check('C14 未知方法 textDocument/rename → 拒绝为 LspResponseError，code=-32601 且 method 记录正确，pending 清零',
      rpcErr instanceof LspResponseError && rpcErr.code === -32601 && rpcErr.method === 'textDocument/rename'
      && client.pendingCount === 0, String(rpcErr));

    // 优雅关闭：shutdown → null；exit → 子进程 code 0
    const sd = await client.shutdown();
    client.exit();
    const exited = await waitFor(() => (client._exited ? client.exitInfo : null), 5000);
    await client.dispose();
    check('C15 shutdown 返回 null；exit 后子进程干净退出 code=0，isRunning=false，pending=0；dispose 幂等',
      sd === null && !!exited && exited.code === 0 && !client.isRunning && client.pendingCount === 0 && (await client.dispose(), true),
      JSON.stringify(exited));
    check('C16 正常会话期间无 stderr / clientError', stderrChunks.length === 0 && clientErrors.length === 0,
      `stderr=${stderrChunks.join('')} err=${clientErrors.map((e) => e.message).join(',')}`);
    check('C17 收到 notification 事件（publishDiagnostics 通知经 EventEmitter 转发）', events.includes('textDocument/publishDiagnostics'));
  } finally {
    try { await client.close(500); } catch { /* ignore */ }
    liveClients.delete(client);
  }

  // ---- C 错误路径：缺失可执行 ----
  {
    const missing = track(new LspClient({ command: path.join(TMP, 'definitely-missing-ming-xyz'), args: ['lsp'] }));
    const errs = [];
    missing.on('clientError', (err) => errs.push(err));
    let initErr = null;
    try {
      missing.start();
      await missing.initialize({ capabilities: {} });
    } catch (err) {
      initErr = err;
    }
    check('C18 缺失可执行：initialize 拒绝（ENOENT 类错误），pending=0，clientError 已广播，不抛未捕获异常',
      !!initErr && (initErr.code === 'ENOENT' || /ENOENT|not found/i.test(initErr.message))
      && missing.pendingCount === 0 && errs.length >= 1 && !missing.isRunning, String(initErr));
    await missing.dispose();
    liveClients.delete(missing);
  }

  // ---- C 错误路径：子进程早退（写 stderr 后 exit 3）----
  {
    const early = track(new LspClient({ command: process.execPath, args: ['-e', 'process.stderr.write("boom");process.exit(3)'], cwd: TMP }));
    const errs = [];
    const stderrTexts = [];
    early.on('clientError', (err) => errs.push(err));
    early.on('stderr', (t) => stderrTexts.push(t));
    let initErr = null;
    try {
      early.start();
      await early.initialize({ capabilities: {} });
    } catch (err) {
      initErr = err;
    }
    const info = await early.waitForExit();
    check('C19 子进程早退(exit 3)：initialize 拒绝且消息含 exited/code=3，exitInfo.code=3，pending=0，stderr 已捕获 boom',
      !!initErr && /exited/.test(initErr.message) && /3/.test(initErr.message)
      && info && info.code === 3 && early.pendingCount === 0
      && (early.stderrText.includes('boom') || stderrTexts.join('').includes('boom'))
      && errs.length === 0, `err=${initErr} info=${JSON.stringify(info)} stderr=${early.stderrText}`);
    await early.dispose();
    liveClients.delete(early);
  }

  // ---- C 错误路径：未启动即请求 ----
  {
    const idle = new LspClient({ command: process.execPath, args: [MING, 'lsp'] });
    let err = null;
    try { await idle.initialize({}); } catch (e) { err = e; }
    let notifErr = null;
    try { idle.didOpen('file:///x.ming', 'fn f() {}'); } catch (e) { notifErr = e; }
    check('C20 未 start 的客户端：initialize 拒绝、通知抛错（not running），pending=0，不遗留子进程',
      !!err && /not running/i.test(err.message) && !!notifErr && /not running/i.test(notifErr.message)
      && idle.pendingCount === 0 && idle.child === null);
  }

  // ---- C 清理路径：挂死服务 close(300) 会 kill 并拒绝挂起请求 ----
  {
    const hung = track(new LspClient({ command: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'], cwd: TMP }));
    hung.start();
    let rejected = false;
    const pendingReq = hung.sendRequest('initialize', {}).catch(() => { rejected = true; return null; });
    await sleep(30);
    const startedAt = Date.now();
    await hung.dispose(300);
    await pendingReq;
    const elapsed = Date.now() - startedAt;
    const info = await waitFor(() => (hung._exited ? hung.exitInfo : null), 3000);
    check('C21 挂死服务 close(300)：超时后 kill 子进程、挂起请求被拒绝、dispose 在有限时间内返回',
      rejected && !!info && !hung.isRunning && hung.pendingCount === 0 && elapsed < 4000, `elapsed=${elapsed} info=${JSON.stringify(info)}`);
    liveClients.delete(hung);
  }

  // ===================== D. extension.js mock vscode 宿主 =====================

  await runMockHostTest();
}

async function runMockHostTest() {
  const Module = require('node:module');
  const extPath = path.join(EXT_DIR, 'extension.js');
  const origLoad = Module._load;

  const config = { path: MING };
  const events = { warnings: [], errors: [] };
  const diagMap = new Map();
  const diagEvents = [];
  const outputLines = [];
  const providers = {};
  const listeners = {};

  class Position { constructor(line, character) { this.line = line; this.character = character; } }
  class Range { constructor(start, end) { this.start = start; this.end = end; } }
  class Uri {
    constructor(value) { this._value = value; }
    toString() { return this._value; }
    static parse(value) { return new Uri(String(value)); }
    static file(value) { return new Uri('file:///' + String(value).replace(/\\/g, '/')); }
  }
  class MarkdownString { constructor(value) { this.value = String(value); this.isTrusted = false; } }
  class Hover { constructor(contents) { this.contents = contents; } }
  class CompletionItem { constructor(label, kind) { this.label = label; this.kind = kind; } }
  class CompletionList { constructor(items, isIncomplete) { this.items = items; this.isIncomplete = isIncomplete; } }
  class Location { constructor(uri, range) { this.uri = uri; this.range = range; } }
  class Diagnostic {
    constructor(range, message, severity) {
      this.range = range; this.message = message; this.severity = severity; this.code = undefined; this.source = undefined;
    }
  }
  class DocumentSymbol {
    constructor(name, detail, kind, range, selectionRange) {
      this.name = name; this.detail = detail; this.kind = kind;
      this.range = range; this.selectionRange = selectionRange; this.children = [];
    }
  }
  const DiagnosticSeverity = { Error: 0, Warning: 1, Information: 2, Hint: 3 };
  // mock 宿主使用真实 VS Code 的 0 基枚举数值（与 LSP 1 基不同），用于验证 kind 映射。
  const CompletionItemKind = { ...VSCODE_COMPLETION_KINDS };
  const SymbolKind = { ...VSCODE_SYMBOL_KINDS };

  const collection = {
    name: '',
    disposed: false,
    set(uri, list) {
      const key = typeof uri === 'string' ? uri : uri.toString();
      diagMap.set(key, list);
      diagEvents.push({ key, list });
    },
    delete(uri) {
      const key = typeof uri === 'string' ? uri : uri.toString();
      diagMap.delete(key);
    },
    clear() { diagMap.clear(); },
    dispose() { collection.disposed = true; },
  };
  const channel = {
    name: '',
    disposed: false,
    appendLine(line) { outputLines.push(String(line)); },
    show() {},
    dispose() { channel.disposed = true; },
  };

  const makeDisposable = (onDispose) => {
    let disposed = false;
    return {
      get disposed() { return disposed; },
      dispose() { if (disposed) return; disposed = true; if (onDispose) onDispose(); },
    };
  };
  const register = (kind) => (selector, provider) => {
    const record = { selector, provider, disposed: false };
    providers[kind] = record;
    return makeDisposable(() => { record.disposed = true; });
  };

  const fakeVscode = {
    Position, Range, Uri, MarkdownString, Hover, CompletionItem, CompletionList, Location, Diagnostic, DocumentSymbol,
    DiagnosticSeverity, CompletionItemKind, SymbolKind,
    workspace: {
      workspaceFolders: [],
      textDocuments: [],
      getConfiguration(section) {
        return {
          get(key, defaultValue) {
            if (section === 'ming' && key === 'path') return config.path;
            return defaultValue;
          },
        };
      },
      onDidOpenTextDocument(cb) { listeners.open = cb; return makeDisposable(() => { listeners.openDisposed = true; }); },
      onDidChangeTextDocument(cb) { listeners.change = cb; return makeDisposable(() => { listeners.changeDisposed = true; }); },
      onDidSaveTextDocument(cb) { listeners.save = cb; return makeDisposable(() => { listeners.saveDisposed = true; }); },
      onDidCloseTextDocument(cb) { listeners.close = cb; return makeDisposable(() => { listeners.closeDisposed = true; }); },
      onDidChangeConfiguration(cb) { listeners.config = cb; return makeDisposable(() => { listeners.configDisposed = true; }); },
    },
    languages: {
      createDiagnosticCollection(name) { collection.name = name; return collection; },
      registerHoverProvider: register('hover'),
      registerCompletionItemProvider: register('completion'),
      registerDefinitionProvider: register('definition'),
      registerDocumentSymbolProvider: register('symbols'),
    },
    window: {
      createOutputChannel(name) { channel.name = name; return channel; },
      showWarningMessage(message) { events.warnings.push(String(message)); return Promise.resolve(undefined); },
      showErrorMessage(message) { events.errors.push(String(message)); return Promise.resolve(undefined); },
    },
  };

  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'vscode') return fakeVscode;
    return origLoad.apply(this, arguments);
  };

  let ext = null;
  try {
    delete require.cache[require.resolve(extPath)];
    ext = require(extPath);
  } finally {
    Module._load = origLoad;
  }

  const RICH_URI = uriFor(path.join(TMP, 'mock-rich.ming'));
  const RICH_TEXT = [
    '/// 加法 中文 😀',
    'fn add(a: i64, b: i64) -> i64 {',
    '    return a + b;',
    '}',
    'struct Point { x: i64, y: i64, }',
    'trait Geo { fn len2(self) -> i64; }',
    'impl Geo for Point { fn len2(self) -> i64 { return self.x * self.x + self.y * self.y; } }',
    'fn main() with io {',
    '    let n = add(1, 2);',
    '    let p = Point { x: 1, y: 2 };',
    '    print(str(n));',
    '    print(str(p.len2()));',
    '}',
    '',
  ].join('\n');
  const COMP_URI = uriFor(path.join(TMP, 'mock-comp.ming'));
  const COMP_TEXT = [
    'struct Point { x: i64, y: i64, }',
    'trait Geo { fn len2(self) -> i64; }',
    'impl Geo for Point { fn len2(self) -> i64 { return self.x * self.x + self.y * self.y; } }',
    'fn main() with io {',
    '    let p = Point { x: 1, y: 2 };',
    '    p.',
    '}',
    '',
  ].join('\n');

  const makeDoc = (uriString, state) => ({
    uri: Uri.parse(uriString),
    languageId: 'ming',
    version: state.version,
    fileName: uriString,
    getText: () => state.text,
  });
  // 模拟 VS Code 宿主维护 workspace.textDocuments（激活/重启时扩展遍历已打开文档发 didOpen）。
  const hostOpen = (doc) => {
    if (!fakeVscode.workspace.textDocuments.includes(doc)) fakeVscode.workspace.textDocuments.push(doc);
    listeners.open(doc);
  };
  const hostClose = (doc) => {
    const idx = fakeVscode.workspace.textDocuments.indexOf(doc);
    if (idx >= 0) fakeVscode.workspace.textDocuments.splice(idx, 1);
    listeners.close(doc);
  };

  const ctx = { subscriptions: [] };
  try {
    await ext.activate(ctx);
    check('D1 mock host：activate 成功（输出通道/诊断集合创建、四 provider 以 selector="ming" 注册、无启动警告）',
      events.warnings.length === 0 && collection.name === 'ming' && channel.name === 'Ming Language Server'
      && ['hover', 'completion', 'definition', 'symbols'].every((k) => providers[k] && providers[k].selector === 'ming')
      && typeof listeners.open === 'function' && typeof listeners.change === 'function'
      && typeof listeners.save === 'function' && typeof listeners.close === 'function'
      && typeof listeners.config === 'function', `warnings=${events.warnings.join('; ')}`);

    // didOpen 非法文档 → 诊断集合
    const BAD_URI = uriFor(path.join(TMP, 'mock-bad.ming'));
    const badState = { version: 1, text: 'fn main() with io {\n    let x: i64 = "bad";\n}\n' };
    const badDoc = makeDoc(BAD_URI, badState);
    hostOpen(badDoc);
    const badSet = await waitFor(() => diagEvents.find((e) => e.key === BAD_URI && e.list.length > 0), 5000);
    const firstDiag = badSet && badSet.list[0];
    const hasM3002 = badSet && badSet.list.some((d) => d.code === 'M3002' && d.severity === DiagnosticSeverity.Error
      && d.source === 'ming' && typeof d.message === 'string' && d.message.includes('hint:')
      && d.range && d.range.start && d.range.start.line === 1 && d.range.start.character === 4);
    const hasW3101 = badSet && badSet.list.some((d) => d.code === 'W3101' && d.severity === DiagnosticSeverity.Warning);
    check('D2 mock host didOpen 非法文档 → DiagnosticCollection.set：M3002 Diagnostic(severity=Error, source=ming, hint, range 1:4) + W3101 Warning',
      !!badSet && firstDiag instanceof Diagnostic && hasM3002 && hasW3101 && diagMap.has(BAD_URI),
      JSON.stringify(badSet && badSet.list.map((d) => ({ code: d.code, severity: d.severity, source: d.source, msg: d.message }))));

    // didChange 合法文档 → 空诊断
    const mark = diagEvents.length;
    badState.text = 'fn f() -> i64 {\n    return 1;\n}\n';
    badState.version = 2;
    listeners.change({ document: badDoc });
    const goodSet = await waitFor(() => diagEvents.slice(mark).find((e) => e.key === BAD_URI && e.list.length === 0), 5000);
    check('D3 mock host didChange 合法文档 → 诊断集合更新为空数组', !!goodSet && Array.isArray(diagMap.get(BAD_URI)) && diagMap.get(BAD_URI).length === 0);

    // 打开 rich / comp 文档
    const richState = { version: 1, text: RICH_TEXT };
    const richDoc = makeDoc(RICH_URI, richState);
    const compState = { version: 1, text: COMP_TEXT };
    const compDoc = makeDoc(COMP_URI, compState);
    const richMark = diagEvents.length;
    hostOpen(richDoc);
    const richGood = await waitFor(() => diagEvents.slice(richMark).find((e) => e.key === RICH_URI && e.list.length === 0), 5000);
    check('D4 mock host didOpen rich 文档（无警告）→ 空诊断事件', !!richGood);

    // hover provider
    const hover = await providers.hover.provider.provideHover(richDoc, new Position(1, 4));
    check('D5 mock host hover provider → Hover(MarkdownString) 含 fn add 签名与中文/emoji 文档',
      !!hover && hover.contents instanceof MarkdownString
      && hover.contents.value.includes('fn add(a: i64, b: i64) -> i64') && hover.contents.value.includes('加法 中文 😀'),
      JSON.stringify(hover && hover.contents && hover.contents.value));

    // completion provider
    hostOpen(compDoc);
    await waitFor(() => diagEvents.some((e) => e.key === COMP_URI), 5000);
    const comp = await providers.completion.provider.provideCompletionItems(compDoc, new Position(5, 6));
    check('D6 mock host completion provider → CompletionList(isIncomplete=false)：LSP 5/5/2 映射为 VS Code Field(4)/Field(4)/Method(1)，item 为 CompletionItem，首项 detail="x: i64"',
      !!comp && comp instanceof CompletionList && comp.isIncomplete === false
      && JSON.stringify(comp.items.map((i) => i.label)) === JSON.stringify(['x', 'y', 'len2'])
      && comp.items.every((i) => i instanceof CompletionItem)
      && JSON.stringify(comp.items.map((i) => i.kind)) === JSON.stringify([4, 4, 1])
      && comp.items[2].kind === CompletionItemKind.Method && comp.items[1].kind === CompletionItemKind.Field
      && comp.items[0].detail === 'x: i64', JSON.stringify(comp && comp.items && comp.items.map((i) => [i.label, i.kind, i.detail])));

    // definition provider
    const def = await providers.definition.provider.provideDefinition(richDoc, new Position(8, 13));
    check('D7 mock host definition provider → Location(uri=richUri, range line1 char3..6 指向 fn add)',
      !!def && def instanceof Location && def.uri.toString() === RICH_URI
      && def.range.start.line === 1 && def.range.start.character === 3
      && def.range.end.line === 1 && def.range.end.character === 6, JSON.stringify(def));

    // documentSymbol provider
    const syms = await providers.symbols.provider.provideDocumentSymbols(richDoc);
    const sAdd = Array.isArray(syms) ? syms.find((s) => s.name === 'add') : null;
    const sPoint = Array.isArray(syms) ? syms.find((s) => s.name === 'Point') : null;
    const sImpl = Array.isArray(syms) ? syms.find((s) => s.name === 'impl Geo for Point') : null;
    const sLen2 = sImpl && Array.isArray(sImpl.children) ? sImpl.children.find((c) => c.name === 'len2') : null;
    check('D8 mock host documentSymbol provider → DocumentSymbol 数组：LSP 12/23/8/5/6 映射为 VS Code add Function(11, selection 1:3..6)、Point Struct(22, children Field(7))、impl Class(4)→len2 Method(5)',
      Array.isArray(syms) && syms.length >= 4 && !!sAdd && sAdd instanceof DocumentSymbol && sAdd.kind === 11
      && sAdd.kind === SymbolKind.Function
      && sAdd.selectionRange.start.line === 1 && sAdd.selectionRange.start.character === 3
      && !!sPoint && sPoint.kind === 22 && sPoint.kind === SymbolKind.Struct && Array.isArray(sPoint.children)
      && JSON.stringify(sPoint.children.map((c) => c.name)) === JSON.stringify(['x', 'y'])
      && JSON.stringify(sPoint.children.map((c) => c.kind)) === JSON.stringify([7, 7])
      && sPoint.children.every((c) => c instanceof DocumentSymbol && c.kind === SymbolKind.Field)
      && !!sImpl && sImpl.kind === 4 && sImpl.kind === SymbolKind.Class
      && !!sLen2 && sLen2.kind === 5 && sLen2.kind === SymbolKind.Method,
      JSON.stringify(syms && syms.map((s) => [s.name, s.kind])));

    // didSave 后 provider 仍工作
    listeners.save(richDoc);
    const afterSaveHover = await providers.hover.provider.provideHover(richDoc, new Position(1, 4));
    check('D9 mock host didSave 后 hover 仍返回 Hover', !!afterSaveHover && afterSaveHover instanceof Hover);

    // didClose 删除诊断
    hostClose(badDoc);
    check('D10 mock host didClose → DiagnosticCollection.delete 清除该 uri 诊断', diagMap.has(BAD_URI) === false);

    // 配置变更重启：输出出现第二次 started，随后 provider 仍工作
    const startedBefore = outputLines.filter((l) => l.includes('[server] started')).length;
    listeners.config({ affectsConfiguration: (section) => section === 'ming.path' });
    const restarted = await waitFor(() => {
      const n = outputLines.filter((l) => l.includes('[server] started')).length;
      return n > startedBefore ? n : null;
    }, 5000);
    let hoverAfterRestart = null;
    if (restarted) {
      for (let i = 0; i < 100 && !hoverAfterRestart; i += 1) {
        hoverAfterRestart = await providers.hover.provider.provideHover(richDoc, new Position(1, 4));
        if (!hoverAfterRestart) await sleep(10);
      }
    }
    check('D11 mock host 配置变更（ming.path）→ 重启客户端（第二次 [server] started），重开后 hover 仍有效',
      !!restarted && !!hoverAfterRestart && hoverAfterRestart instanceof Hover,
      `started=${outputLines.filter((l) => l.includes('[server] started')).length} lines=${outputLines.slice(-5).join(' | ')}`);

    // 连续两次配置变更（同一 tick）：重启串行化，不并发遗留子进程
    const startedBefore2 = outputLines.filter((l) => l.includes('[server] started')).length;
    const exitedBefore2 = outputLines.filter((l) => l.includes('[server] exited')).length;
    listeners.config({ affectsConfiguration: (section) => section === 'ming.path' });
    listeners.config({ affectsConfiguration: (section) => section === 'ming.path' });
    const doubleRestarted = await waitFor(() => {
      const started = outputLines.filter((l) => l.includes('[server] started')).length;
      const exited = outputLines.filter((l) => l.includes('[server] exited')).length;
      return started >= startedBefore2 + 2 && exited >= exitedBefore2 + 2 ? { started, exited } : null;
    }, 10000);
    const serverSeq = outputLines
      .filter((l) => l.includes('[server] started') || l.includes('[server] exited'))
      .map((l) => (l.includes('[server] started') ? 'S' : 'E'));
    const alternating = serverSeq.length >= 5 && serverSeq.every((v, i) => i === 0 || v !== serverSeq[i - 1]);
    let hoverAfterDoubleRestart = null;
    if (doubleRestarted) {
      for (let i = 0; i < 100 && !hoverAfterDoubleRestart; i += 1) {
        hoverAfterDoubleRestart = await providers.hover.provider.provideHover(richDoc, new Position(1, 4));
        if (!hoverAfterDoubleRestart) await sleep(10);
      }
    }
    const liveServers = outputLines.filter((l) => l.includes('[server] started')).length
      - outputLines.filter((l) => l.includes('[server] exited')).length;
    check('D12 mock host 连续两次配置变更 → 串行重启（started/exited 严格交替、仅 1 个存活子进程、无启动错误），最终 hover 仍有效',
      !!doubleRestarted && alternating && serverSeq[serverSeq.length - 1] === 'S' && liveServers === 1
      && !!hoverAfterDoubleRestart && hoverAfterDoubleRestart instanceof Hover
      && outputLines.every((l) => !l.startsWith('[startup]')) && events.warnings.length === 0,
      `seq=${serverSeq.join('')} live=${liveServers} lines=${outputLines.slice(-6).join(' | ')}`);

    // deactivate：释放资源、停 client、provider 返回 null
    await ext.deactivate();
    const hoverAfterDeactivate = await providers.hover.provider.provideHover(richDoc, new Position(1, 4));
    const liveAfterDeactivate = outputLines.filter((l) => l.includes('[server] started')).length
      - outputLines.filter((l) => l.includes('[server] exited')).length;
    check('D13 mock host deactivate → provider/output/diagnosticCollection/listener 均已释放，client 停止（无存活子进程）后 provider 返回 null，无错误/警告',
      collection.disposed === true && channel.disposed === true
      && ['hover', 'completion', 'definition', 'symbols'].every((k) => providers[k].disposed === true)
      && listeners.openDisposed === true && listeners.changeDisposed === true && listeners.saveDisposed === true
      && listeners.closeDisposed === true && listeners.configDisposed === true
      && hoverAfterDeactivate === null && liveAfterDeactivate === 0
      && events.warnings.length === 0 && events.errors.length === 0,
      `warnings=${events.warnings.join('; ')} live=${liveAfterDeactivate} lines=${outputLines.slice(-3).join(' | ')}`);
  } catch (err) {
    check('D* mock host 流程未抛异常', false, err && err.stack ? err.stack : String(err));
    try { await ext.deactivate(); } catch { /* ignore */ }
  }
}

let fatal = null;
try {
  await main();
} catch (err) {
  fatal = err;
  check('主流程未抛未捕获异常', false, err && err.stack ? err.stack : String(err));
} finally {
  for (const client of liveClients) {
    try { await client.dispose(300); } catch { /* ignore */ }
  }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* ignore */ }
}

const passed = total - failures.length;
console.log(`VS Code 扩展测试: ${passed} 通过, ${failures.length} 失败`);
if (failures.length > 0) {
  console.log('失败项: ' + failures.join('; '));
  process.exitCode = 1;
}
if (fatal) process.exitCode = 1;
