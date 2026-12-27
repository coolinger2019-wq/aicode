// ===================== 84. v0.80:fix 结构化处方扩面(AI 协作面第二波)=====================
secBegin('84');
// 文件所有权:§84 = 本区全部用例。v0.80 fix 结构化处方扩面(AI 协作面第二波,plan §4.12.5):
// 既有 4 族(M2002/M3029/M3001/M3002)之外,按快照(docs/ai-loop-snapshot.md)数据驱动新增
// 5 个高频 fix 族——M3015(方法名 nearest 改写,v0.67 切口 3 消息建议的结构化同源)/
// M3006(Json 点字段 → x.get("f"),快照 e15 serve 载荷高频缺口)/M3004(声明处补 mut,
// 快照 e09)/M3008(str 拼接标量包 str(...))/M3012(插值包 debug(...),快照 e19 hint 的
// 机械形态)。纪律(v44 先例):应用处方后必消除该错误——每族带 f-probe(程序化应用 →
// 复检 0 error,快照 §0.6 方法学);守卫排除面负例宁缺毋滥(v0.76 两 MAJOR 先例——误伤面
// 是最大风险);既有 4 族 fix 形状逐字零回归锚点;无 fix 诊断席位不变。协议 additive:
// fix 对象 schema 与 v0.44 完全同形({start,end,replacement}),零新诊断码,零消息文案改动。
{
  const dir84 = path.join(TMP, 'v84');
  fs.mkdirSync(dir84, { recursive: true });
  const m84 = (name, src) => { const f = path.join(dir84, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const j84 = (p) => { const r = runMing(['check', p, '--json']); try { return { r, j: JSON.parse(r.stdout) }; } catch { return { r, j: null }; } };
  const find84 = (j, code) => (j?.diagnostics ?? []).find(d => d.code === code);
  // fix 形状规范化(键序归一后逐字比较)——shape84 与既有 toJson 序列化键序一致
  const shape84 = (d) => d && d.fix ? JSON.stringify({ start: d.fix.start, end: d.fix.end, replacement: d.fix.replacement }) : 'null';
  // f-probe(快照 §0.6 方法学):fix 处方程序化应用到语料(机械改写,不手抄)→ 复检,
  // 断言 0 error——"应用处方后必消除该错误"的机器证明。
  const applyFix84 = (src, fix) => {
    const lines = src.split('\n');
    const off = (p) => { let o = 0; for (let i = 0; i < p.line - 1; i++) o += lines[i].length + 1; return o + p.col - 1; };
    return src.slice(0, off(fix.start)) + fix.replacement + src.slice(off(fix.end));
  };
  const probe84 = (key, code, src) => {
    const f = m84(key + '.ming', src);
    const { j } = j84(f);
    const d = (j?.diagnostics ?? []).find(x => x.code === code && x.fix);
    if (!d) return { ok: false, why: '未找到带 fix 的 ' + code + ' codes=' + JSON.stringify((j?.diagnostics ?? []).map(x => x.code)) };
    const f2 = m84(key + '-fixed.ming', applyFix84(src, d.fix));
    const { j: j2 } = j84(f2);
    const errs = (j2?.diagnostics ?? []).filter(x => x.severity === 'error');
    return { ok: j2?.ok === true && errs.length === 0, why: `recheck ok=${j2?.ok} errs=${errs.map(e => e.code + '@' + e.line).join(',') || 'CLEAN'}` };
  };

  // 语料(五族正例)
  const c8415 = ['fn main() -> i64 with io {', '    let v: Vec[i64] = [1, 2];', '    let n = v.lenx();', '    print(str(n));', '    return 0;', '}', ''].join('\n');
  const c8415s = ['fn main() -> i64 with io {', '    let s = "abc";', '    let _ = s.to_uppr();', '    return 0;', '}', ''].join('\n');
  const c84imp = ['struct Greet { name: str }', 'trait Desc { fn describe(self) -> str; }', 'impl Desc for Greet { fn describe(self) -> str { return self.name; } }', 'fn main() -> i64 {', '    let g = Greet { name: "a" };', '    let _ = g.describ();', '    return 0;', '}', ''].join('\n');
  const c8406 = ['fn main() -> i64 {', '    let r = std.json.parse("{}");', '    let p = r.unwrap();', '    let v = p.name;', '    if v.is_some() { return 1; }', '    return 0;', '}', ''].join('\n');
  const c8404 = ['fn main() -> i64 {', '    let x = 1;', '    x = 2;', '    return x;', '}', ''].join('\n');
  const c8408 = ['fn main() -> i64 with io {', '    let n = 42;', '    print("n=" + n);', '    return 0;', '}', ''].join('\n');
  const c84lit = ['fn main() -> i64 with io {', '    let a = "a" + 42;', '    let b = "b" + true;', '    let c = "c" + 1.5;', '    return 0;', '}', ''].join('\n');
  const c8412 = ['fn main() -> i64 with io {', '    let items: Vec[i64] = [1, 2];', '    print("items=\\{items}");', '    return 0;', '}', ''].join('\n');

  // ---- v84.1–v84.3 M3015 nearest fix(候选取自接收者真实方法集;消息 suffix 与 fix 同源)----
  {
    const { j } = j84(m84('v84_15vec.ming', c8415));
    const d = find84(j, 'M3015');
    check('v84.1:M3015 Vec nearest fix——lenx→len(替换域=方法名 token;消息含同源 suffix";最接近的方法是 \"len\"")',
      !!d && d.fix != null && shape84(d) === '{"start":{"line":3,"col":15},"end":{"line":3,"col":19},"replacement":"len"}'
        && d.message.endsWith(';最接近的方法是 "len"'),
      `diag=${JSON.stringify(d)}`);
  }
  {
    const { j } = j84(m84('v84_15str.ming', c8415s));
    const d = find84(j, 'M3015');
    check('v84.2:M3015 str nearest fix——to_uppr→to_upper(替换域=方法名 token,col 15–22)',
      !!d && d.fix != null && shape84(d) === '{"start":{"line":3,"col":15},"end":{"line":3,"col":22},"replacement":"to_upper"}',
      `diag=${JSON.stringify(d)}`);
  }
  {
    const { j } = j84(m84('v84_15impl.ming', c84imp));
    const d = find84(j, 'M3015');
    check('v84.3:M3015 用户类型 nearest fix——候选取自 impl 方法集(describ→describe),非全局名字表(内置构造器不在方法表,结构性不可能命中)',
      !!d && d.fix != null && shape84(d) === '{"start":{"line":6,"col":15},"end":{"line":6,"col":22},"replacement":"describe"}'
        && d.message.endsWith(';最接近的方法是 "describe"'),
      `diag=${JSON.stringify(d)}`);
  }

  // ---- v84.4–v84.8 M3006/M3004/M3008/M3012 正例(fix 形状)----
  {
    const { j } = j84(m84('v84_06json.ming', c8406));
    const d = find84(j, 'M3006');
    check('v84.4:M3006 Json 点字段 fix——p.name → p.get("name")(替换域=字段名 token;接收者 Json + 字段名简单标识符)',
      !!d && d.fix != null && shape84(d) === '{"start":{"line":4,"col":15},"end":{"line":4,"col":19},"replacement":"get(\\"name\\")"}',
      `diag=${JSON.stringify(d)}`);
  }
  {
    const { j } = j84(m84('v84_04mut.ming', c8404));
    const d = find84(j, 'M3004');
    check('v84.5:M3004 mut 插入 fix——零宽插入(start==end=声明绑定名 2:9),替换域不吞原文',
      !!d && d.fix != null && shape84(d) === '{"start":{"line":2,"col":9},"end":{"line":2,"col":9},"replacement":"mut "}',
      `diag=${JSON.stringify(d)}`);
  }
  {
    const { j } = j84(m84('v84_08id.ming', c8408));
    const d = find84(j, 'M3008');
    check('v84.6:M3008 str 拼接 fix——非 str 标量(标识符 i64)包 str(n)(替换域=操作数 3:18–19)',
      !!d && d.fix != null && shape84(d) === '{"start":{"line":3,"col":18},"end":{"line":3,"col":19},"replacement":"str(n)"}',
      `diag=${JSON.stringify(d)}`);
  }
  {
    const f = m84('v84_08lit.ming', c84lit);
    const { j } = j84(f);
    const ds = (j?.diagnostics ?? []).filter(d => d.code === 'M3008');
    check('v84.7:M3008 str 拼接字面量 fix——整型/布尔/浮点三形态各包 str(42)/str(true)/str(1.5)',
      ds.length === 3 && ds.every(d => d.fix != null)
        && ds[0].fix.replacement === 'str(42)' && ds[0].fix.start.line === 2
        && ds[1].fix.replacement === 'str(true)' && ds[1].fix.start.line === 3
        && ds[2].fix.replacement === 'str(1.5)' && ds[2].fix.start.line === 4,
      `diags=${JSON.stringify(ds.map(d => ({ line: d.line, fix: d.fix })))}`);
  }
  {
    const { j } = j84(m84('v84_12dbg.ming', c8412));
    const d = find84(j, 'M3012');
    check('v84.8:M3012 插值 debug 包装 fix——items → debug(items)(替换域=插值表达式 3:20–25)',
      !!d && d.fix != null && shape84(d) === '{"start":{"line":3,"col":20},"end":{"line":3,"col":25},"replacement":"debug(items)"}',
      `diag=${JSON.stringify(d)}`);
  }

  // ---- v84.9–v84.13 f-probe(应用处方后必消除——五族各 1 条机器证明)----
  {
    const p = probe84('v84p15', 'M3015', c8415);
    check('v84.9:f-probe M3015——lenx→len 应用后复检 0 error', p.ok, p.why);
  }
  {
    const p = probe84('v84p06', 'M3006', c8406);
    check('v84.10:f-probe M3006——p.name→p.get("name") 应用后复检 0 error(毒化级联一并消除)', p.ok, p.why);
  }
  {
    const p = probe84('v84p04', 'M3004', c8404);
    check('v84.11:f-probe M3004——声明处补 mut 应用后复检 0 error', p.ok, p.why);
  }
  {
    const p = probe84('v84p08', 'M3008', c8408);
    check('v84.12:f-probe M3008——"n="+n → "n="+str(n) 应用后复检 0 error', p.ok, p.why);
  }
  {
    const p = probe84('v84p12', 'M3012', c8412);
    check('v84.13:f-probe M3012——\\{items} → \\{debug(items)} 应用后复检 0 error', p.ok, p.why);
  }

  // ---- v84.14–v84.19 守卫排除面负例(宁缺毋滥——误伤面是最大风险)----
  {
    const { j: jv } = j84(m84('v84n_vec.ming', ['fn main() -> i64 with io {', '    let v: Vec[i64] = [1];', '    let _ = "a" + v;', '    return 0;', '}', ''].join('\n')));
    const { j: jj } = j84(m84('v84n_json.ming', ['fn main() -> i64 {', '    let j = std.json.parse("{}").unwrap();', '    let _ = "a" + j;', '    return 0;', '}', ''].join('\n')));
    const dv = find84(jv, 'M3008'), dj = find84(jj, 'M3008');
    check('v84.14:M3008 负例——非 ToStr 类型(Vec/Json)不发 fix(包 str(...) 必产生新 M3002,违反"应用后必消除")',
      !!dv && dv.fix == null && !!dj && dj.fix == null,
      `vec=${JSON.stringify(dv?.fix)} json=${JSON.stringify(dj?.fix)}`);
  }
  {
    const { j } = j84(m84('v84n_untr.ming', ['fn main() -> i64 with io {', '    let u = std.io.read_line();', '    let _ = u + 42;', '    return 0;', '}', ''].join('\n')));
    const d = find84(j, 'M3008');
    check('v84.15:M3008 负例——任一侧含 Untrusted 不发 fix(str(u) 是洗白通道 M3049,污值禁入)',
      !!d && d.fix == null && !find84(j, 'M3029'),
      `diag=${JSON.stringify(d)}`);
  }
  {
    const { j: jp } = j84(m84('v84n_param.ming', ['fn f(x: i64) -> i64 {', '    x = 2;', '    return x;', '}', 'fn main() -> i64 { return f(1); }', ''].join('\n')));
    const { j: jl } = j84(m84('v84n_lcap.ming', ['fn main() -> i64 {', '    let x = 1;', '    let g = () => { x = 2; return x; };', '    return g();', '}', ''].join('\n')));
    const dp = find84(jp, 'M3004'), dl = find84(jl, 'M3004');
    check('v84.16:M3004 负例——形参赋值/lambda 捕获外层变量不发 fix(声明与赋值跨函数边界,fnId 判定)',
      !!dp && dp.fix == null && !!dl && dl.fix == null,
      `param=${JSON.stringify(dp?.fix)} lambda=${JSON.stringify(dl?.fix)}`);
  }
  {
    const { j } = j84(m84('v84n_near.ming', ['fn main() -> i64 {', '    let v: Vec[i64] = [1];', '    let _ = v.zzzzzz();', '    return 0;', '}', ''].join('\n')));
    const d = find84(j, 'M3015');
    check('v84.17:M3015 负例——nearest 距离 >2 无建议:消息无";最接近的方法是"后缀且不发 fix(方法表候选不含内置构造器,结构性排除)',
      !!d && d.fix == null && !d.message.includes(';最接近的方法是'),
      `diag=${JSON.stringify(d)}`);
  }
  {
    const { j: js } = j84(m84('v84n_struct.ming', ['struct Point { x: i64, y: i64 }', 'fn main() -> i64 {', '    let p = Point { x: 1, y: 2 };', '    let _ = p.z;', '    return 0;', '}', ''].join('\n')));
    const { j: jt } = j84(m84('v84n_str.ming', ['fn main() -> i64 {', '    let s = "abc";', '    let _ = s.foo;', '    return 0;', '}', ''].join('\n')));
    const ds = find84(js, 'M3006'), dt = find84(jt, 'M3006');
    check('v84.18:M3006 负例——接收者非 Json(结构体缺字段无机械改名/str 无字段)不发 fix',
      !!ds && ds.fix == null && !!dt && dt.fix == null,
      `struct=${JSON.stringify(ds?.fix)} str=${JSON.stringify(dt?.fix)}`);
  }
  {
    const { j: jf } = j84(m84('v84n_fn.ming', ['fn main() -> i64 with io {', '    let f = (a: i64) => a + 1;', '    print("\\{f}");', '    return 0;', '}', ''].join('\n')));
    const { j: ju } = j84(m84('v84n_unres.ming', ['fn main() -> i64 with io {', '    print("\\{nope}");', '    return 0;', '}', ''].join('\n')));
    const df = find84(jf, 'M3012'), du = find84(ju, 'M3012');
    check('v84.19:M3012 负例——函数值插值(debug 拒绝 fn)与根因未解析名(debug(同名) 仍错)不发 fix',
      !!df && df.fix == null && !!du && du.fix == null && !!find84(ju, 'M3001'),
      `fn=${JSON.stringify(df?.fix)} unres=${JSON.stringify(du?.fix)}`);
  }

  // ---- v84.20–v84.22 零回归锚点(既有 4 族 fix 形状逐字不变 + 无 fix 席位不变)----
  {
    const f1 = m84('v84r_2002.ming', ['fn main() with io {', '    let x = 1', '    print(str(x));', '}', ''].join('\n'));
    const f2 = m84('v84r_3029.ming', ['fn f() {', '    print("hi");', '}', 'fn main() with io { f(); }', ''].join('\n'));
    const f3 = m84('v84r_3001.ming', ['fn main() with io {', '    let total = 1;', '    print(str(totl));', '}', ''].join('\n'));
    const f4 = m84('v84r_3002.ming', ['fn main() {', '    let x: i64 = "s";', '}', ''].join('\n'));
    const j1 = j84(f1).j, j2 = j84(f2).j, j3 = j84(f3).j, j4 = j84(f4).j;
    const d2002 = find84(j1, 'M2002'), d3029 = find84(j2, 'M3029'), d3001 = find84(j3, 'M3001'), d3002 = find84(j4, 'M3002');
    const w3101 = find84(j4, 'W3101');
    check('v84.20:零回归锚点——既有 4 族 fix 形状逐字不变(M2002 插入";"/M3029 补" with io "/M3001 名字替换/M3002 标注改写)',
      d2002 != null && d2002.fix != null && shape84(d2002) === '{"start":{"line":3,"col":5},"end":{"line":3,"col":5},"replacement":";"}'
        && d3029 != null && d3029.fix != null && shape84(d3029) === '{"start":{"line":1,"col":8},"end":{"line":1,"col":8},"replacement":" with io "}'
        && d3001 != null && d3001.fix != null && shape84(d3001) === '{"start":{"line":3,"col":15},"end":{"line":3,"col":19},"replacement":"total"}'
        && d3002 != null && d3002.fix != null && shape84(d3002) === '{"start":{"line":2,"col":12},"end":{"line":2,"col":18},"replacement":"str = "}',
      `M2002=${shape84(d2002)} M3029=${shape84(d3029)} M3001=${shape84(d3001)} M3002=${shape84(d3002)}`);
    check('v84.21:零回归锚点——无 fix 旗标诊断席位不变(W3101 未使用变量无 fix 键)',
      w3101 != null && w3101.fix == null,
      `W3101=${JSON.stringify(w3101?.fix)}`);
  }
  {
    // v0.85 理由化重校准(v0.76/v0.80 同型):v0.84 时 M3013 是"新 5 族守卫域之外→无 fix"
    // 的零回归锚点;v0.85(§93)按 AI 快照 §6.4 数据新增 M3013 无损拓宽 fix 族——同一语料
    // (i32 + i64,窄侧 Ident)现在发射 `(a as i64)`(应用后复检 0 error,§93 f-probe 机器
    // 证明;替换域 = 窄侧操作数 token,4:14–15 恰 "a")。"M3013 无 fix"承诺随数据驱动扩面
    // 按理由化退场,锚点转为该族形状锚定(消息字段与诊断席位不变)。
    const { j } = j84(m84('v84n_3013.ming', ['fn main() -> i64 {', '    let a: i32 = 1;', '    let b: i64 = 2;', '    let _c = a + b;', '    return 0;', '}', ''].join('\n')));
    const d = find84(j, 'M3013');
    check('v84.22:M3013 无损拓宽 fix 族(v0.85 理由化重校准)——i32+i64 窄侧 Ident 发射 (a as i64)(替换域 4:14–15)',
      !!d && d.fix != null && d.fix.replacement === '(a as i64)'
        && d.fix.start?.line === 4 && d.fix.start?.col === 14 && d.fix.end?.col === 15,
      `diag=${JSON.stringify(d?.fix)}`);
  }
  // ---- v84.23–v84.25 守卫排除面负例补全(独立审查 MINOR-2:循环绑定、Json 赋值位、
  //      Ptr 插值——合同禁面的测试锚定;while-let 与 for 绑定同走 checkPattern 默认参
  //      letFix=false,取语法确定的 for 形态锚定)----
  {
    const { j } = j84(m84('v84n_forbind.ming', ['fn main() -> i64 {', '    let v: Vec[i64] = [1, 2];', '    for x in v {', '        x = 5;', '    }', '    return 0;', '}', ''].join('\n')));
    const d = find84(j, 'M3004');
    check('v84.23:M3004 负例——for-in 循环变量重赋值不发 fix(循环绑定非 let 声明,mut 关键字无处可插)',
      !!d && d.fix == null,
      `diag=${JSON.stringify(d?.fix)}`);
  }
  {
    const { j } = j84(m84('v84n_jassign.ming', ['fn main() -> i64 {', '    let j = std.json.parse("{}").unwrap();', '    j.name = 1;', '    return 0;', '}', ''].join('\n')));
    const d = find84(j, 'M3006');
    check('v84.24:M3006 负例——Json 字段赋值位(独立消息路径)不发 fix(get("f") 是读投影,对赋值位不成立)',
      !!d && d.fix == null,
      `diag=${JSON.stringify(d?.fix)}`);
  }
  {
    const { j } = j84(m84('v84n_ptr.ming', ['fn f(p: Ptr[u8]) -> i64 with unsafe {', '    let s = "x\\{p}";', '    return 0;', '}', 'fn main() -> i64 { return 0; }', ''].join('\n')));
    const d = find84(j, 'M3012');
    check('v84.25:M3012 负例——Ptr 插值不发 fix(debug 拒绝 Ptr,包 debug(...) 必产生新错误)',
      !!d && d.fix == null,
      `diag=${JSON.stringify(d?.fix)}`);
  }
  {
    // v0.80 审查 MAJOR-1 锁定:整值浮点 String() 渲染无小数点,替换文本必须补 ".0"——
    // 否则 str(100) 输出 "100" 与源程序 "100.0" 值不等价。替换文本 + 应用后复检双锚定。
    const src = ['fn main() -> i64 with io {', '    let _ = "c" + 100.0;', '    return 0;', '}', ''].join('\n');
    const f = m84('v84f_intfloat.ming', src);
    const { j } = j84(f);
    const d = find84(j, 'M3008');
    const f2 = m84('v84f_intfloat-fixed.ming', applyFix84(src, d.fix));
    const { j: j2 } = j84(f2);
    check('v84.26:M3008 整值浮点——替换文本 str(100.0) 值忠实(非 str(100))+f-probe 应用后 0 error',
      !!d && d.fix != null && d.fix.replacement === 'str(100.0)' && j2?.ok === true,
      `fix=${JSON.stringify(d?.fix)} re_ok=${j2?.ok} re_diag=${JSON.stringify((j2?.diagnostics ?? []).map((x) => x.code))}`);
  }
  // ---- §84-END
}

