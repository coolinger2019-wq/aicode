// ===================== 85. v0.80:LSP 多文件符号补全第一切片 =====================
secBegin('85');
// 文件所有权:§85 = 本区全部用例。实现面仅 src/lsp.js(补全面 additive,既有单文件路径逐字未动)。
// 切片三件(架构师合同 plan §4.12.5;保守原则:宁可空列表不可错补;check-ID 前缀 v85.*——
// §83 号与 v83 前缀已被 xnsni/xnopen 工具提交占用,避让):
//   ① 本地 use 导入成员补全(v0.58 既有 machinery:membersOfBase/useImportsOf/parseModuleFile
//     ——本切片补测 as 别名正例 + 保守负例锚定)——`use geom as g;` 后 `g.` 列目标文件顶层
//     pub 项(fn/struct/enum/const + 签名摘要);trait 不能 pub(语法面:`pub` 后只允许
//     fn/struct/enum/const,M2002)→ 与 checker 口径一致不出现在跨模块成员列表(如实锁定);
//     目标缺失/解析失败 → 空列表不崩(不 null、不猜)。
//   ② `use ` 关键字上下文(本版新收口)——此前该上下文回落通用列表(关键字/内置在 use 行是
//     错补);现只给 std.X 全名(STD_MODULES)+ 本地同目录 .ming 模块名(checker.load 同口径)。
//     裸 'std' 不给(`use std;` = M3022)、裸模块名不给(单段按本地文件解析);目录不可枚举
//     → 仅 std 面;自文件名不候选(自导入 = M3025 循环);子目录首段不列(下一跳 `D.` 无成员
//     支撑,登记不预支)。
//   ③ std 模块成员补全 as 别名走通(v0.58 既有面补测):`use std.str as s;` → `s.` =
//     std.str 函数集;裸 bind 形态 `use std.str;` → `str.` 同列表。
//   另:§62 既有补全形态四类各抽 1 条重断言(单文件零回归锚)+ 管道协议抽查(UTF-8 字节分帧)。
{
  const dir85 = path.join(TMP, 'v85');
  fs.mkdirSync(dir85, { recursive: true });
  const mk85 = (name, src) => { const f = path.join(dir85, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const labels85 = (r) => (r === null || r === undefined ? null : r.items.map((i) => i.label));
  const kinds85 = (r) => (r === null ? null : r.items.map((i) => i.kind));
  const details85 = (r) => (r === null ? null : r.items.map((i) => i.detail));
  const uri85 = (p) => 'file:///' + p.split(path.sep).join('/');
  // 管道会话(§62 同款字节分帧,本区自持副本:§62 助手在其块作用域内)
  const frame85 = (m) => { const b = JSON.stringify(m); return `Content-Length: ${Buffer.byteLength(b)}\r\n\r\n${b}`; };
  const parse85 = (out) => {
    const responses = [];
    let buf = Buffer.from(out, 'utf8');
    for (;;) {
      const sep = buf.indexOf('\r\n\r\n');
      if (sep === -1) break;
      const head = buf.slice(0, sep).toString('utf8');
      const m = head.match(/Content-Length:\s*(\d+)/i);
      if (!m) { buf = buf.slice(sep + 4); continue; }
      const len = Number(m[1]);
      if (buf.length < sep + 4 + len) break;
      try { responses.push(JSON.parse(buf.slice(sep + 4, sep + 4 + len).toString('utf8'))); } catch { /* 坏体不计数 */ }
      buf = buf.slice(sep + 4 + len);
    }
    return responses;
  };

  // 公用夹具:被 use 的目标模块(pub fn/struct/enum/const + 非 pub trait 与 fn)
  mk85('geom.ming', [
    'pub fn add(a: i64, b: i64) -> i64 { return a + b; }',
    'pub struct Pt { x: i64, y: i64 }',
    'pub enum Shape { Circle, Square }',
    'pub const MAX: i64 = 100;',
    'trait Drawable { fn draw(self) -> i64; }',
    'fn hidden() -> i64 { return 0; }',
    '',
  ].join('\n'));
  mk85('brokenmod.ming', 'fn f( {\n'); // 解析失败的目标(切片①负例)

  // ---- v85.1(切片① 正例):`use geom as g;` 后 `g.` → 目标文件顶层 pub 项全列(签名摘要)----
  {
    const p = mk85('a85_alias.ming', 'use geom as g;\nfn main() {\n  let x = g.\n}\n');
    const r = completionFor(p, fs.readFileSync(p, 'utf8'), 2, 12);
    check('v85.1:mf_alias_members —— `g.`(as 别名)→ add/Pt/Shape/MAX 恰四项(kinds 3/22/13/21 + 签名摘要);非 pub 的 hidden 与 trait Drawable 不列,局部变量不混入',
      r !== null && JSON.stringify(labels85(r)) === JSON.stringify(['add', 'Pt', 'Shape', 'MAX'])
      && JSON.stringify(kinds85(r)) === JSON.stringify([3, 22, 13, 21])
      && JSON.stringify(details85(r)) === JSON.stringify([
        'fn add(a: i64, b: i64) -> i64', 'struct Pt { x: i64, y: i64 }',
        'enum Shape { Circle, Square }', 'const MAX: i64',
      ]),
      `r=${JSON.stringify(r)}`);
  }

  // ---- v85.2(切片① 前缀过滤):`g.a` → [add](穿透 as 别名)----
  {
    const p = mk85('a85_prefix.ming', 'use geom as g;\nfn main() {\n  let y = g.a\n}\n');
    const r = completionFor(p, fs.readFileSync(p, 'utf8'), 2, 13);
    check('v85.2:mf_alias_prefix —— `g.a` → [add](前缀过滤穿透 as 别名)',
      r !== null && JSON.stringify(labels85(r)) === JSON.stringify(['add']),
      `r=${JSON.stringify(r)}`);
  }

  // ---- v85.3(切片① 负例):目标解析失败 / 不存在 → 空列表不崩(不 null、不猜)----
  {
    const p1 = mk85('a85_neg1.ming', 'use brokenmod as bm;\nfn main() {\n  let a = bm.\n}\n');
    const r1 = completionFor(p1, fs.readFileSync(p1, 'utf8'), 2, 14);
    const p2 = mk85('a85_neg2.ming', 'use nothere as m2;\nfn main() {\n  let b = m2.\n}\n');
    const r2 = completionFor(p2, fs.readFileSync(p2, 'utf8'), 2, 15);
    check('v85.3:mf_neg_broken_missing —— brokenmod(语法坏)→ [];nothere(不存在)→ [];均 isIncomplete:false 空列表不崩',
      r1 !== null && r1.isIncomplete === false && Array.isArray(r1.items) && r1.items.length === 0
      && r2 !== null && r2.isIncomplete === false && Array.isArray(r2.items) && r2.items.length === 0,
      `broken=${JSON.stringify(r1)} missing=${JSON.stringify(r2)}`);
  }

  // ---- v85.4(切片① 失效绑定):目标文件删除前可补、删除后 → [];通用列表不含失效绑定 ----
  {
    mk85('gone.ming', 'pub fn ghost() -> i64 { return 0; }\n');
    const p = mk85('a85_gone.ming', 'use gone;\nfn main() {\n  gone.\n}\n');
    const src = fs.readFileSync(p, 'utf8');
    const rActive = completionFor(p, src, 2, 7);
    fs.unlinkSync(path.join(dir85, 'gone.ming'));
    const rStale = completionFor(p, src, 2, 7);
    // 通用空前缀用完整可解析源(失效绑定断言不依赖占位修复)
    const pGen = mk85('a85_gonegen.ming', 'use gone;\nfn main() {\n  \n}\n');
    const rGeneric = completionFor(pGen, fs.readFileSync(pGen, 'utf8'), 2, 2);
    check('v85.4:mf_stale_binding —— gone.ming 在盘 → [ghost];删除后 → [];通用列表不含 gone(无失效绑定)',
      rActive !== null && JSON.stringify(labels85(rActive)) === JSON.stringify(['ghost'])
      && rStale !== null && rStale.isIncomplete === false && rStale.items.length === 0
      && rGeneric !== null && !labels85(rGeneric).includes('gone'),
      `active=${JSON.stringify(labels85(rActive))} stale=${JSON.stringify(rStale)} generic=${JSON.stringify(rGeneric && labels85(rGeneric).includes('gone'))}`);
  }

  // ---- v85.5(切片② 正例):`use ` → std.X 全名 + 本地同目录模块名;错补面收口 ----
  {
    const up = path.join(dir85, 'useproj');
    fs.mkdirSync(path.join(up, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(up, 'geom.ming'), [
      'pub fn add(a: i64, b: i64) -> i64 { return a + b; }',
      'pub struct Pt { x: i64, y: i64 }',
      'pub enum Shape { Circle, Square }',
      'pub const MAX: i64 = 100;',
      'trait Drawable { fn draw(self) -> i64; }',
      'fn hidden() -> i64 { return 0; }',
      '',
    ].join('\n'), 'utf8');
    fs.writeFileSync(path.join(up, 'sub', 'inner.ming'), 'pub fn deep() -> i64 { return 1; }\n', 'utf8');
    const pUse = path.join(up, 'main.ming');
    fs.writeFileSync(pUse, 'use \nuse geom as g;\nfn main() {\n}\n', 'utf8');
    const r = completionFor(pUse, fs.readFileSync(pUse, 'utf8'), 0, 4);
    check('v85.5:mf_use_context —— `use ` → std.X 全名 + 本地 geom(kind 全 9);无裸 std/自文件 main/子目录 sub/关键字/内置(错补面收口)',
      r !== null
      && labels85(r).includes('std.str') && labels85(r).includes('std.math') && labels85(r).includes('geom')
      && kinds85(r).every((k) => k === 9)
      && !labels85(r).includes('std') && !labels85(r).includes('main') && !labels85(r).includes('sub')
      && !labels85(r).includes('let') && !labels85(r).includes('fn') && !labels85(r).includes('print'),
      `n=${r && r.items.length} labels=${JSON.stringify(labels85(r))}`);
  }

  // ---- v85.6(切片② 前缀 + 保守回退):`use ge` → [geom];目录不可枚举 → 仅 std 面 ----
  {
    const up = path.join(dir85, 'useproj');
    const pUse = path.join(up, 'main.ming');
    const rGe = completionFor(pUse, 'use ge\nfn main() {\n}\n', 0, 6);
    const pGhost = path.join(dir85, 'no-such-dir', 'ghost.ming'); // 目录不存在 → readdir 失败
    const rGhost = completionFor(pGhost, 'use \nfn main() {\n}\n', 0, 4);
    check('v85.6:mf_use_prefix_and_nodir —— `use ge` → [geom] 恰一项;目录不可枚举 → 仅 std 面(全 std.* 前缀,含 std.str,无本地/关键字)',
      rGe !== null && JSON.stringify(labels85(rGe)) === JSON.stringify(['geom'])
      && rGhost !== null && rGhost.items.length >= 15 && labels85(rGhost).every((l) => l.startsWith('std.'))
      && labels85(rGhost).includes('std.str'),
      `ge=${JSON.stringify(labels85(rGe))} ghost=${JSON.stringify(labels85(rGhost))}`);
  }

  // ---- v85.7(切片③):std 模块 as 别名成员补全走通;裸 bind 形态同列表 ----
  {
    const p1 = mk85('a85_stdalias.ming', 'use std.str as s;\nfn main() {\n  let j = s.\n}\n');
    const r1 = completionFor(p1, fs.readFileSync(p1, 'utf8'), 2, 12);
    const p2 = mk85('a85_stdbare.ming', 'use std.str;\nfn main() {\n  let k = str.\n}\n');
    const r2 = completionFor(p2, fs.readFileSync(p2, 'utf8'), 2, 14);
    check('v85.7:mf_std_alias —— `s.`(std.str as s)→ join/index_of(kind 3,detail std.str.*);`str.`(裸 bind)同列表',
      r1 !== null && labels85(r1).includes('join') && labels85(r1).includes('index_of')
      && kinds85(r1).every((k) => k === 3) && details85(r1).every((d) => typeof d === 'string' && d.startsWith('std.str.'))
      && r2 !== null && JSON.stringify(labels85(r2)) === JSON.stringify(labels85(r1))
      && JSON.stringify(kinds85(r2)) === JSON.stringify(kinds85(r1)),
      `alias=${JSON.stringify(r1)} bare=${JSON.stringify(r2)}`);
  }

  // ---- v85.8(单文件零回归锚):§62 既有补全形态四类各抽 1 条逐字重断言 ----
  {
    mk85('helper.ming', [
      'pub fn shout(s: str) -> str { return s + "!"; }',
      'fn hidden() -> i64 { return 1; }',
      'pub const LIMIT: i64 = 3;',
      '',
    ].join('\n'));
    const pF = mk85('a85_reg_field.ming', [
      'struct Point { x: i64, y: i64, }',
      'trait Geo { fn len2(self) -> i64; }',
      'impl Geo for Point { fn len2(self) -> i64 { return self.x * self.x + self.y * self.y; } }',
      'fn main() with io {',
      '  let p = Point { x: 1, y: 2 };',
      '  p.',
      '}',
      '',
    ].join('\n'));
    const rF = completionFor(pF, fs.readFileSync(pF, 'utf8'), 5, 4);
    const pH = mk85('a85_reg_helper.ming', ['use helper;', 'fn main() with io {', '  helper.', '}', ''].join('\n'));
    const rH = completionFor(pH, fs.readFileSync(pH, 'utf8'), 2, 9);
    const pO = mk85('a85_reg_prefix.ming', [
      'struct Opt { v: i64, }',
      'fn main() with io {',
      '  let o2 = 1;',
      '  o',
      '}',
      '',
    ].join('\n'));
    const rO = completionFor(pO, fs.readFileSync(pO, 'utf8'), 3, 3);
    const pE = mk85('a85_reg_empty.ming', ['fn main() with io {', '  ', '}', ''].join('\n'));
    const rE = completionFor(pE, fs.readFileSync(pE, 'utf8'), 1, 2);
    check('v85.8:mf_singlefile_zero_reg —— 字段方法 `p.` = [x,y,len2](5/5/2);模块成员 `helper.` = [shout,LIMIT];标识符前缀 `o` = [o2];空前缀含 let/print/std',
      rF !== null && JSON.stringify(labels85(rF)) === JSON.stringify(['x', 'y', 'len2']) && JSON.stringify(kinds85(rF)) === JSON.stringify([5, 5, 2])
      && rH !== null && JSON.stringify(labels85(rH)) === JSON.stringify(['shout', 'LIMIT'])
      && rO !== null && JSON.stringify(labels85(rO)) === JSON.stringify(['o2'])
      && rE !== null && labels85(rE).includes('let') && labels85(rE).includes('print') && labels85(rE).includes('std'),
      `field=${JSON.stringify(labels85(rF))} helper=${JSON.stringify(labels85(rH))} o=${JSON.stringify(labels85(rO))} empty=${rE && rE.items.length}`);
  }

  // ---- v85.9(管道协议抽查):多文件 stdio JSON-RPC 会话(Content-Length 按 UTF-8 字节分帧)----
  {
    const up = path.join(dir85, 'useproj');
    const uriA = uri85(path.join(up, 'main.ming'));
    const textA = '// 多文件补全(中文注释练 UTF-8 字节分帧)\nuse \nfn main() {\n}\n';
    const uriB = uri85(path.join(up, 'b_alias.ming')); // 主文件本体不必在盘:成员补全只依赖目标 geom.ming 在盘
    const textB = 'use geom as g;\nfn main() {\n  g.\n}\n';
    const msgs = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
      { jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: uriA, languageId: 'ming', version: 1, text: textA } } },
      { jsonrpc: '2.0', id: 2, method: 'textDocument/completion', params: { textDocument: { uri: uriA }, position: { line: 1, character: 4 } } },
      { jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: uriB, languageId: 'ming', version: 1, text: textB } } },
      { jsonrpc: '2.0', id: 3, method: 'textDocument/completion', params: { textDocument: { uri: uriB }, position: { line: 2, character: 4 } } },
      { jsonrpc: '2.0', id: 4, method: 'shutdown', params: null },
      { jsonrpc: '2.0', method: 'exit', params: null },
    ];
    const r = runMing(['lsp'], { stdin: msgs.map(frame85).join('') });
    const rs = parse85(r.stdout);
    const byId = (i) => rs.find((x) => x.id === i);
    const useLabels = (byId(2)?.result?.items ?? []).map((i) => i.label);
    const gLabels = (byId(3)?.result?.items ?? []).map((i) => i.label);
    check('v85.9:mf_pipe_session —— stdio 会话:`use ` 位置补全含 geom/std.str(无自文件 main);`g.` 位置补全含 add/Pt/Shape/MAX(无 hidden);exit 0',
      r.code === 0
      && useLabels.includes('geom') && useLabels.includes('std.str') && !useLabels.includes('main')
      && gLabels.includes('add') && gLabels.includes('Pt') && gLabels.includes('Shape') && gLabels.includes('MAX')
      && !gLabels.includes('hidden'),
      `code=${r.code} ids=${JSON.stringify(rs.map((x) => x.id))} use=${JSON.stringify(useLabels)} g=${JSON.stringify(gLabels)}`);
  }
  // ---- §85-END
}

