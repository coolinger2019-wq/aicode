secBegin('123');
{
  // 覆盖:P1 6.2 第一片 = 参数化效果 fs 静态面(ADR-021,裁决先行)。
  //   parser:with 混列带参效果(`with io, fs("/data/**")`)/单字符串字面量强制(禁插值,注入卫生
  //     同 asm expectStrLit 先例)/模式文法三形态(精确路径·目录前缀尾 `/`·尾 `/*` 或 `/**`),
  //     校验单点在 parser(validateEffectParam;选定理由:纯词法判定 + span 精确 + 非法模式不流入
  //     AST 下游);具名拒绝 M2008(非 fs 带参/中段通配/?/空串),非字面量走 M2001。
  //   checker:效果有无判定不变(裸名 M3029 面零改动,零破坏锚);新增参数包含面
  //     M3055[fs-effect-param-containment] ——调用方裸 fs = 覆盖一切;被调方裸 fs = 无界要求
  //     不可证明覆盖;双方参数化 → ∀q∈Q ∃p∈P: covers(p,q)。覆盖公式(逐字符前缀,按字面,
  //     不做 `..`/符号链接解析):精确相等;p 尾 `/**` 归一为目录前缀;q 尾 `/**` 递归去尾;
  //     p 目录前缀(尾 `/`)→ q.startsWith(p);p 尾 `/*`(直接子项)→ q 在其目录下且恰多一段
  //     (深路径/目录本身不覆盖)。std 内建(std.fs.*)不经本判定(裸名面,路径级授权归运行时)。
  //   三处登记:src/diag.js(CODES/CODE_HINTS)+ docs/diagnostics.md + 本节。
  //   fmt 零数据丢失锚:带参效果原样回写(丢参 = 静默扩权为无界裸 fs,v0.56 #36/v0.74 asm 同族)。
  //   消费链:模块 fn/impl 方法/本地函数三调用点;fn 值路径不携带参数信息(诚实缺口,本节锁定
  //     现行为,运行时 M3054 兜底);闭包继承所在 fn 授权集;test 块全效果口径(unbounded)。
  //   **运行时面占位(联调时序)**:M3054[fs-path-denied] panic(exit 101)/裸帧零检查零开销锚
  //     由 B(interp.js 强制)提供断言口径后由本节补写,预留编号 v123.23 起——静态面先行自绿,
  //     不写会红的占位断言。
  const dir123 = path.join(TMP, 'v123');
  fs.mkdirSync(dir123, { recursive: true });
  const mk123 = (name, src) => { const f = path.join(dir123, name); fs.writeFileSync(f, src.endsWith('\n') ? src : src + '\n', 'utf8'); return f; };
  const codes123 = (f) => {
    const r = runMing(['check', f, '--json']);
    let ds = [];
    try { ds = JSON.parse(r.stdout).diagnostics ?? []; } catch { /* JSON 失败 = 空(断言侧具名失败) */ }
    return { r, ds };
  };
  const mOf = (ds, code) => ds.filter((d) => d.code === code);
  const msgOf = (ds, code) => mOf(ds, code).map((d) => d.message).join(' | ');

  // ---- v123.1:parser 正例——混列声明 + 调用链一致(check exit 0) ----
  {
    const f = mk123('pos_mixed.ming', [
      'use std.fs;',
      'fn probe() -> bool with fs("/data/**"), io { return fs.exists("/data/a.txt"); }',
      'fn main() with io, fs("/data/") { print(str(probe())); }',
    ].join('\n'));
    const { r, ds } = codes123(f);
    check('v123.1:parser 正例混列——with io, fs("/data/**") 与裸名自由混列,调用链(裸名 M3029 面 + 参数包含)双绿 check exit 0 零诊断',
      r.code === 0 && ds.length === 0,
      `code=${r.code} ds=${JSON.stringify(ds)}`);
  }

  // ---- v123.2:parser 正例——模式文法三形态(精确/目录前缀//*//**)各自合法 ----
  {
    const f = mk123('pos_forms.ming', [
      'use std.fs;',
      'fn f_exact() -> bool with fs("/data/x.csv") { return true; }',
      'fn f_dir() -> bool with fs("/data/") { return true; }',
      'fn f_star() -> bool with fs("/data/*") { return true; }',
      'fn f_gstar() -> bool with fs("/data/**") { return true; }',
      'fn main() with fs, io { print(str(f_exact()) + str(f_dir()) + str(f_star()) + str(f_gstar())); }',
    ].join('\n'));
    const { r, ds } = codes123(f);
    check('v123.2:parser 正例三形态——精确路径/目录前缀(尾 /)//* (直接子项)/** (≡ 目录前缀)四声明全合法,裸 fs main 调用 exit 0',
      r.code === 0 && ds.length === 0,
      `code=${r.code} ds=${JSON.stringify(ds)}`);
  }

  // ---- v123.3:parser 正例——同一声明多个 fs(模式) = 授权集并集 ----
  {
    const f = mk123('pos_union.ming', [
      'use std.fs;',
      'fn fa() -> bool with fs("/a/x.csv") { return true; }',
      'fn fb() -> bool with fs("/b/f.txt") { return true; }',
      'fn main() with fs("/a/"), fs("/b/*"), io { print(str(fa()) + str(fb())); }',
    ].join('\n'));
    const { r, ds } = codes123(f);
    check('v123.3:parser 正例并集——同一 fn 多个 fs(模式) = 并集授权(裁决),caller fs("/a/")+fs("/b/*") 覆盖两被调方 exit 0',
      r.code === 0 && ds.length === 0,
      `code=${r.code} ds=${JSON.stringify(ds)}`);
  }

  // ---- v123.4:fmt 零数据丢失锚——带参效果原样回写 + 幂等定点 ----
  {
    const f = mk123('fmt_param.ming', [
      'fn probe() -> bool with fs("/data/**"), io {',
      '    return true;',
      '}',
      'fn main() with fs("/a/"), fs("/b/*"), io { print(str(probe())); }',
      '',
    ].join('\n'));
    const w = runMing(['fmt', f, '--write']);
    const after = fs.readFileSync(f, 'utf8');
    const c1 = runMing(['fmt', f, '--check']);
    const c2 = runMing(['fmt', f, '--check']);
    check('v123.4:fmt 带参回写零丢失——--write 后源码保留 fs("/data/**") 与 fs("/a/"), fs("/b/*")(丢参 = 静默扩权,数据丢失锚);--check 两连跑均 exit 0(幂等定点)',
      w.code === 0 && after.includes('with fs("/data/**"), io') && after.includes('with fs("/a/"), fs("/b/*"), io')
      && c1.code === 0 && c2.code === 0,
      `w=${w.code} c1=${c1.code} c2=${c2.code} src=${JSON.stringify(after)}`);
  }

  // ---- v123.5:parser 具名拒绝——非 fs 位置带参(net/exec;M2008,消息锚 ADR-021/ADR-022 §1) ----
  // v1.11.0(ADR-022)修订:net/exec 键名形态落地后,位置字符串形态仍是具名拒绝——消息从
  // "仅 fs 支持参数…登记候选" 更新为 "不支持位置参数:参数化效果仅 fs/net(host=)/exec(allow=[])"。
  {
    const f = mk123('neg_netexec.ming', [
      'fn a() with net("x") { }',
      'fn b() with exec("ls") { }',
    ].join('\n'));
    const { r, ds } = codes123(f);
    const m = mOf(ds, 'M2008');
    check('v123.5:parser 拒绝非 fs 位置带参——net("x")/exec("ls") 各 1 条 M2008(恰 2),消息含 "不支持位置参数:参数化效果仅 fs/net(host=)/exec(allow=)"',
      r.code === 1 && m.length === 2
      && m.every((d) => d.message.includes('不支持位置参数:参数化效果仅 fs("路径模式")/net(host = "...")/exec(allow = [...])')),
      `code=${r.code} m=${msgOf(ds, 'M2008')}`);
  }

  // ---- v123.6:parser 具名拒绝——中段通配与 "?"(M2008,消息锚 ADR-021 §2) ----
  {
    const fMid = mk123('neg_mid.ming', [
      'fn a() with fs("/a/*/b") { }',
      'fn b() with fs("/x**y") { }',
    ].join('\n'));
    const fQ = mk123('neg_q.ming', 'fn main() with fs("/a?") { }');
    const r1 = codes123(fMid);
    const r2 = codes123(fQ);
    check('v123.6:parser 拒绝中段通配与 ?——"/a/*/b" 与 "/x**y" 各 1 条 M2008 含 "中段通配";"/a?" 1 条 M2008 含 通配符 "?"(通配仅允许尾段 /* 与 /**)',
      r1.r.code === 1 && mOf(r1.ds, 'M2008').length === 2 && msgOf(r1.ds, 'M2008').includes('中段通配 "*"')
      && r2.r.code === 1 && mOf(r2.ds, 'M2008').length === 1 && msgOf(r2.ds, 'M2008').includes('通配符 "?"'),
      `mid=${msgOf(r1.ds, 'M2008')} q=${msgOf(r2.ds, 'M2008')}`);
  }

  // ---- v123.7:parser 具名拒绝——空串参数 ----
  {
    const f = mk123('neg_empty.ming', 'fn main() with fs("") { }');
    const { r, ds } = codes123(f);
    check('v123.7:parser 拒绝空串参数——fs("") 1 条 M2008 含 "空字符串"',
      r.code === 1 && mOf(ds, 'M2008').length === 1 && msgOf(ds, 'M2008').includes('空字符串'),
      `code=${r.code} m=${msgOf(ds, 'M2008')}`);
  }

  // ---- v123.8:parser 注入卫生——非字面量参数(标识符/插值)M2001(asm expectStrLit 先例) ----
  {
    const fId = mk123('neg_nonlit.ming', 'fn a(x: i64) with fs(x) { }');
    const fIp = mk123('neg_interp.ming', 'fn main() with fs("\\{p}") { }');
    const r1 = codes123(fId);
    const r2 = codes123(fIp);
    check('v123.8:parser 注入卫生——fs(x)(标识符)M2001 "必须是字符串字面量";fs("\\{p}")(插值)M2001 "必须是纯字符串字面量,不允许插值"(与 asm 同款,只允许引号字面量)',
      r1.r.code === 1 && mOf(r1.ds, 'M2001').some((d) => d.message.includes('必须是字符串字面量'))
      && r2.r.code === 1 && mOf(r2.ds, 'M2001').some((d) => d.message.includes('必须是纯字符串字面量,不允许插值')),
      `id=${msgOf(r1.ds, 'M2001')} ip=${msgOf(r2.ds, 'M2001')}`);
  }

  // ---- v123.9:M3055 正向根——调用方裸 fs = 覆盖一切(零破坏锚) ----
  {
    const f = mk123('m_bare_caller.ming', [
      'use std.fs;',
      'fn probe() -> bool with fs("/data/**") { return fs.exists("/data/a.txt"); }',
      'fn main() with io, fs { print(str(probe())); }',
    ].join('\n'));
    const { r, ds } = codes123(f);
    check('v123.9:包含正向根——调用方裸 fs(无界)覆盖参数化被调方 fs("/data/**"),exit 0 零诊断(向后兼容根,零破坏锚)',
      r.code === 0 && ds.length === 0,
      `code=${r.code} ds=${JSON.stringify(ds)}`);
  }

  // ---- v123.10:M3055 反例——参数化调用方 × 裸被调方(无界要求不可证明) ----
  {
    const f = mk123('m_param_vs_bare.ming', [
      'use std.fs;',
      'fn bare_callee() -> bool with fs { return fs.exists("/data/a.txt"); }',
      'fn main() with fs("/data/"), io { print(str(bare_callee())); }',
    ].join('\n'));
    const { r, ds } = codes123(f);
    const m = mOf(ds, 'M3055');
    check('v123.10:包含反例无界被调方——fs("/data/") 调裸 fs 被调方 → M3055 恰 1,message 含 "无界(裸)" 与调用方授予列表 fs("/data/")',
      r.code === 1 && m.length === 1
      && m[0].message.includes('无界(裸)') && m[0].message.includes('fs("/data/")')
      && m[0].message.includes('"bare_callee"'),
      `code=${r.code} m=${msgOf(ds, 'M3055')}`);
  }

  // ---- v123.11:M3055 双参数化覆盖三形态(目录前缀 ⊇ 精确 / /** 归一相等 / /*) ----
  {
    const f = mk123('m_both_cover.ming', [
      'use std.fs;',
      'fn e1() -> bool with fs("/data/x.csv") { return true; }',
      'fn e2() -> bool with fs("/data/**") { return true; }',
      'fn e3() -> bool with fs("/data/*") { return true; }',
      'fn main() with fs("/data/"), io { print(str(e1()) + str(e2()) + str(e3())); }',
    ].join('\n'));
    const { r, ds } = codes123(f);
    check('v123.11:包含覆盖三形态——目录前缀 fs("/data/") ⊇ 精确文件、⊇ fs("/data/**")(归一相等)、⊇ fs("/data/*")(直接子项),exit 0 零诊断',
      r.code === 0 && ds.length === 0,
      `code=${r.code} ds=${JSON.stringify(ds)}`);
  }

  // ---- v123.12:M3055 双参数化不覆盖——恰 1 条/调用点,列出 q 与 P ----
  {
    const f = mk123('m_both_uncover.ming', [
      'use std.fs;',
      'fn other() -> bool with fs("/other/**") { return true; }',
      'fn ycsv() -> bool with fs("/data/y.csv") { return true; }',
      'fn main() with fs("/data/x.csv"), io { print(str(other()) + str(ycsv())); }',
    ].join('\n'));
    const { r, ds } = codes123(f);
    const m = mOf(ds, 'M3055');
    const mOther = m.find((d) => d.message.includes('"other"'));
    const mY = m.find((d) => d.message.includes('"ycsv"'));
    check('v123.12:包含不覆盖——精确授权 fs("/data/x.csv") 对两个异模式被调方各 1 条 M3055(共 2),消息列出被调方模式("/other/**"/"/data/y.csv")与调用方 P fs("/data/x.csv")(精确模式只授该路径,前缀不含即不覆盖)',
      r.code === 1 && m.length === 2
      && !!mOther && mOther.message.includes('"/other/**"') && mOther.message.includes('fs("/data/x.csv")')
      && !!mY && mY.message.includes('"/data/y.csv"') && mY.message.includes('fs("/data/x.csv")'),
      `code=${r.code} m=${msgOf(ds, 'M3055')}`);
  }

  // ---- v123.13:M3055 "/*" 直接子项边界(直接子项 ✓ / 深路径 × / 目录本身 ×) ----
  {
    const fOk = mk123('m_star_ok.ming', [
      'use std.fs;',
      'fn direct() -> bool with fs("/data/a.txt") { return true; }',
      'fn main() with fs("/data/*"), io { print(str(direct())); }',
    ].join('\n'));
    const fDeep = mk123('m_star_deep.ming', [
      'use std.fs;',
      'fn deep() -> bool with fs("/data/sub/x.txt") { return true; }',
      'fn main() with fs("/data/*"), io { print(str(deep())); }',
    ].join('\n'));
    const fSelf = mk123('m_star_self.ming', [
      'use std.fs;',
      'fn selfdir() -> bool with fs("/data") { return true; }',
      'fn main() with fs("/data/*"), io { print(str(selfdir())); }',
    ].join('\n'));
    const rOk = codes123(fOk);
    const rDeep = codes123(fDeep);
    const rSelf = codes123(fSelf);
    check('v123.13:"/*" 直接子项边界——直接子项 /data/a.txt 覆盖 exit 0;深路径 /data/sub/x.txt → M3055 恰 1(裁决:/* 授直接子项,不含更深);目录本身 /data → M3055 恰 1(仅多一段,目录本身非直接子项)',
      rOk.r.code === 0 && rOk.ds.length === 0
      && rDeep.r.code === 1 && mOf(rDeep.ds, 'M3055').length === 1 && msgOf(rDeep.ds, 'M3055').includes('"/data/sub/x.txt"')
      && rSelf.r.code === 1 && mOf(rSelf.ds, 'M3055').length === 1 && msgOf(rSelf.ds, 'M3055').includes('"/data"'),
      `ok=${rOk.r.code}/${JSON.stringify(rOk.ds)} deep=${msgOf(rDeep.ds, 'M3055')} self=${msgOf(rSelf.ds, 'M3055')}`);
  }

  // ---- v123.14:M3055 多模式被调方部分覆盖——只列缺失项 ----
  {
    const f = mk123('m_multi_partial.ming', [
      'use std.fs;',
      'fn both() -> bool with fs("/a/f.csv"), fs("/b/g.csv") { return true; }',
      'fn main() with fs("/a/"), io { print(str(both())); }',
    ].join('\n'));
    const { r, ds } = codes123(f);
    const m = mOf(ds, 'M3055');
    check('v123.14:包含部分覆盖——被调方并集 {"/a/f.csv","/b/g.csv"} 对调用方 fs("/a/"):M3055 恰 1,"不可证明覆盖" 列表只含 "/b/g.csv"(已覆盖项 /a/f.csv 不入该列表,Q 全列如实)',
      r.code === 1 && m.length === 1
      && m[0].message.includes('以下模式不可证明覆盖: "/b/g.csv"') && !m[0].message.includes('以下模式不可证明覆盖: "/b/g.csv", "/a/f.csv"'),
      `code=${r.code} m=${msgOf(ds, 'M3055')}`);
  }

  // ---- v123.15:消费链——impl 方法与本地函数调用点(覆盖 ✓ / 不覆盖 M3055) ----
  {
    const fPos = mk123('m_impl_local_pos.ming', [
      'use std.fs;',
      'struct Box { v: i64, }',
      'trait Probe { fn go(self) -> bool; }',
      'impl Probe for Box {',
      '    fn go(self) -> bool with fs("/data/*") { return fs.exists("/data/a.txt"); }',
      '}',
      'fn main() with fs("/data/"), io {',
      '    let b = Box { v: 1, };',
      '    let ok = b.go();',
      '    fn inner() -> bool with fs("/data/x.csv") { return true; }',
      '    let i = inner();',
      '    print(str(ok) + str(i));',
      '}',
    ].join('\n'));
    const fNeg = mk123('m_impl_local_neg.ming', [
      'use std.fs;',
      'struct Box { v: i64, }',
      'trait Probe { fn go(self) -> bool; }',
      'impl Probe for Box {',
      '    fn go(self) -> bool with fs("/data/*") { return true; }',
      '}',
      'fn main() with fs("/other/"), io {',
      '    let b = Box { v: 1, };',
      '    let ok = b.go();',
      '    fn inner() -> bool with fs("/data/x.csv") { return true; }',
      '    let i = inner();',
      '    print(str(ok) + str(i));',
      '}',
    ].join('\n'));
    const rPos = codes123(fPos);
    const rNeg = codes123(fNeg);
    const mNeg = mOf(rNeg.ds, 'M3055');
    check('v123.15:消费链三调用点——impl 方法(fs("/data/*")⊆fs("/data/"))与本地函数(精确⊆目录前缀)覆盖 exit 0;调用方 fs("/other/") 时方法与本地函数各 1 条 M3055(共 2,消息点名 go/inner)',
      rPos.r.code === 0 && rPos.ds.length === 0
      && rNeg.r.code === 1 && mNeg.length === 2
      && mNeg.some((d) => d.message.includes('"go"')) && mNeg.some((d) => d.message.includes('"inner"')),
      `pos=${rPos.r.code}/${JSON.stringify(rPos.ds)} neg=${msgOf(rNeg.ds, 'M3055')}`);
  }

  // ---- v123.16:fn 值路径(诚实缺口锁定)——经 fn 值调用不触发 M3055(裸名面照旧) ----
  // 登记缺口:fn 类型(chk k:'fn')只携带效果名集合,不携带参数模式(MVP 范围外,架构师报告
  // 已登记)——静态面放行,运行时 M3054(被调方声明集为活跃集)兜底;本条锁定现行为,
  // 后续批次若给 fn 类型补参数面,此处改为期望 M3055。
  {
    const f = mk123('m_fnval.ming', [
      'use std.fs;',
      'fn probe() -> bool with fs("/data/**") { return fs.exists("/data/a.txt"); }',
      'fn main() with fs("/data/"), io {',
      '    let g = probe;',
      '    print(str(g()));',
      '}',
    ].join('\n'));
    const { r, ds } = codes123(f);
    check('v123.16:fn 值路径诚实缺口——let g = probe; g() 无 M3055(裸名 M3029 面照旧;fn 类型不携带参数模式,登记缺口,运行时 M3054 兜底)exit 0',
      r.code === 0 && mOf(ds, 'M3055').length === 0,
      `code=${r.code} ds=${JSON.stringify(ds)}`);
  }

  // ---- v123.17:闭包继承所在 fn 授权集——包含判定在 lambda 体内照常生效 ----
  {
    const f = mk123('m_lambda.ming', [
      'use std.fs;',
      'fn probe() -> bool with fs("/data/**") { return true; }',
      'fn caller() -> bool with fs("/other/") {',
      '    let g = () => probe();',
      '    return g();',
      '}',
      'fn main() with io { print(str(caller())); }',
    ].join('\n'));
    const { r, ds } = codes123(f);
    check('v123.17:闭包继承授权集——lambda 体内调用带参 fn 沿 {...ctx} 继承调用方 fs("/other/"),M3055 恰 1(继承=静态面保守口径,登记)',
      r.code === 1 && mOf(ds, 'M3055').length === 1 && msgOf(ds, 'M3055').includes('"caller"'),
      `code=${r.code} m=${msgOf(ds, 'M3055')}`);
  }

  // ---- v123.18:test 块全效果口径(unbounded)调用带参 fn 零 M3055 ----
  {
    const f = mk123('m_test.ming', [
      'use std.fs;',
      'fn probe() -> bool with fs("/data/**") { return true; }',
      'test smoke { print(str(probe())); }',
      'fn main() with io { }',
    ].join('\n'));
    const { r, ds } = codes123(f);
    check('v123.18:test 块 unbounded——test 块 ctx 全效果无参数(效应验证脚手架口径),调用带参 fn 零 M3055 exit 0',
      r.code === 0 && ds.length === 0,
      `code=${r.code} ds=${JSON.stringify(ds)}`);
  }

  // ---- v123.19:--json 协议面——M3055 诊断对象 code/name/severity/hint 齐(修复处方) ----
  {
    const f = path.join(dir123, 'm_param_vs_bare.ming');
    const { r, ds } = codes123(f);
    const m = mOf(ds, 'M3055')[0];
    check('v123.19:--json 协议面——M3055 诊断对象 name=fs-effect-param-containment·severity=error·hint 含修复处方(扩调用方模式/收窄被调方/裸 fs 无界)',
      r.code === 1 && !!m && m.name === 'fs-effect-param-containment' && m.severity === 'error'
      && typeof m.line === 'number' && typeof m.hint === 'string'
      && m.hint.includes('无界授权'),
      `m=${JSON.stringify(m)}`);
  }

  // ---- v123.20:agent 冒烟——带参 fn 的 queryTypeContext 不崩,effects 含 fs ----
  // 登记适配需求(报告):hover/sigType/agentQueryTypeContext 的 with 渲染与 effects 数组当前
  // 只回效果名(参数形态不进字符串)——架构师适配后本条断言仍应成立(includes 口径留余地)。
  {
    const fAgent = mk123('agent_param.ming', [
      'fn probe() -> bool with fs("/data/**") {',
      '    return true;',
      '}',
      '',
    ].join('\n'));
    const lsp123 = await import('../src/lsp.js');
    const q = await lsp123.agentQueryTypeContext(fAgent, 1, 5);
    check('v123.20:agent 冒烟——带参 fn 声明行 queryTypeContext ok:true·effects 数组含 "fs"(带参不崩;参数化渲染为 lsp 适配需求,报告登记)',
      q.ok === true && Array.isArray(q.effects) && q.effects.includes('fs'),
      `q=${JSON.stringify(q)}`);
  }

  // ---- v123.21:零破坏锚——裸效果既有程序输出逐字节不变(旧语法 io/fs 混列 + hello) ----
  {
    const fBare = mk123('zero_bare.ming', [
      'use std.fs;',
      'fn main() with io, fs { print(str(fs.exists("no_such_file_xyz.txt"))); }',
    ].join('\n'));
    const rBare = runMing(['run', fBare]);
    const rHello = runMing(['run', path.join(ROOT, 'examples', 'hello.ming')]);
    const helloOut = rHello.stdout.split('\n')[0];
    check('v123.21:零破坏锚——裸 with io, fs 旧语法 run exit 0 输出 "false"(裸 fs 帧 = 现行为,零检查);examples/hello.ming 首行 "你好, \\{name}!" 逐字节不变',
      rBare.code === 0 && rBare.stdout === 'false\n'
      && rHello.code === 0 && helloOut === '你好, 世界!',
      `bare=${rBare.code}/${JSON.stringify(rBare.stdout)} hello=${rHello.code}/${JSON.stringify(rHello.stdout.split('\n')[0])}`);
  }

  // ---- v123.22:lambda panic 调用栈三帧锚(复核 M2;§24 v1.09.0 顺带修复的回归锁) ----
  // 语料形态:main → 闭包 wrap → 本地 fn boom 内 panic——三帧 at boom / at <闭包> / at main。
  // 修复前 tree 的 callClosure lambda 帧 catch 不填 e.stack → 缺 <闭包> 帧(HEAD 基线实测);
  // 修复后 interp 的 lambda catch 在弹栈前填全链(与 callUser/callLocalFn/callCompiled 同序,
  // !e.stack.length 防重)——本锚固化双引擎逐字一致。
  {
    const f = mk123('lam_stack.ming', [
      'fn main() with io {',
      '    fn boom() with io { panic("x"); }',
      '    let wrap = () => { boom(); };',
      '    print("before");',
      '    let _ = wrap();',
      '}',
    ].join('\n'));
    const rVm = runMing(['run', f]);
    const rTree = runMing(['run', f, '--tree']);
    check('v123.22:lambda panic 调用栈三帧——lambda 内 panic 的 stderr 含 "at boom"/"at <闭包>"/"at main" 三帧逐字(修复前 tree 缺 <闭包> 帧)+ 调用栈头行逐字 + M4001 消息;双引擎 stdout/stderr 逐字节一致,均 exit 101',
      rVm.code === 101 && rTree.code === 101
      && rVm.stdout === 'before\n' && rTree.stdout === rVm.stdout
      && rVm.stderr === rTree.stderr
      && rVm.stderr.includes('error M4001[panic]: x')
      && rVm.stderr.includes('调用栈(Ming 层,最新在前):')
      && rVm.stderr.includes('  at boom (')
      && rVm.stderr.includes('  at <闭包> (')
      && rVm.stderr.includes('  at main ('),
      `vm=${rVm.code} tree=${rTree.code} vmErr=${JSON.stringify(rVm.stderr)}`);
  }

  // ---- v123.23–v123.33:运行时面(复核 B1 收口;口径出处 = B 的 .zcode/b21-e2e/e2e.mjs
  //   15 场景 × 双引擎 84 断言,复核者逐条独立重演通过——本块按场景族迁移为 11 check) ----
  // 断言口径(ADR-021 §4):
  //   · M3054[fs-path-denied] panic 消息逐字 + exit 101(v123.23/24;语料 = examples/
  //     fs_effect_demo_denied.ming 实测输出为准,模板 = fs 路径未授权: 函数 {fn} 请求
  //     "{path}",活跃授权集 [fs("…")];提示:四形态处方);
  //   · 裸帧零检查零开销锚:引用 v123.21(裸效果程序输出逐字节 + hello 首行)——不重写;
  //   · 模式三形态运行时语义/子帧授权 = 被调方声明集/返回后根集恢复/lambda 透明继承/
  //     本地函数带参帧/copy_file 双路径位/spawn worker join Err+ok(v123.25–32);
  //   · tree/VM 双引擎一致 = 同文件同 cwd 下 stdout/stderr 逐字节全等(spawn cwd 传参,
  //     不用 process.chdir——并行子进程隔离纪律)。
  //   v123.33 = B2 修复回归锚:interp walkStmts 深遍历(if 分支/match 臂块内 FnStmt 全收)+
  //   vm 查表 miss fail-closed——src 修复 agent 并行落地(修复期间 VM 曾静默放行 exit 0
  //   vs tree M3054 exit 101 双引擎分歧,实测),落地后本节 33 check 全绿,锚即回归锁。
  fs.mkdirSync(path.join(dir123, 'data', 'sub'), { recursive: true });
  fs.mkdirSync(path.join(dir123, 'data', 'inner'), { recursive: true });
  fs.writeFileSync(path.join(dir123, 'data', 'a.txt'), 'A');
  fs.writeFileSync(path.join(dir123, 'data', 'x.csv'), 'X');
  fs.writeFileSync(path.join(dir123, 'data', 'sub', 'b.txt'), 'B');
  fs.writeFileSync(path.join(dir123, 'data', 'inner', 'i.txt'), 'I');
  fs.writeFileSync(path.join(dir123, 'secret.txt'), 'S');
  fs.writeFileSync(path.join(dir123, 'other.txt'), 'O');

  // ---- v123.23:M3054 panic 逐字 + exit 101(VM 腿;语料 = examples/fs_effect_demo_denied.ming) ----
  // cwd 用隔离子目录:示例自举 make_dir demo_data/(授权内),重复跑不误断(每腿独立 fresh cwd)。
  {
    const cwdDemo = path.join(dir123, 'demo_vm');
    fs.mkdirSync(cwdDemo, { recursive: true });
    const r = runMing(['run', path.join(ROOT, 'examples', 'fs_effect_demo_denied.ming')], { cwd: cwdDemo });
    check('v123.23:M3054 panic 逐字(VM)——授权内建目录/写入两行 stdout 后越权 secret.txt → stderr 消息模板逐字(函数 main 请求 "secret.txt"/活跃授权集 [fs("demo_data/")]/提示:四形态处方)+ 调用栈头行 + at main 帧;exit 101',
      r.code === 101
      && r.stdout.includes('授权内建目录 demo_data/ 正常')
      && r.stdout.includes('授权内写入 demo_data/hello.txt 正常')
      && r.stderr.includes('error M3054[fs-path-denied]: fs 路径未授权: 函数 main 请求 "secret.txt",活跃授权集 [fs("demo_data/")];提示:在 with fs(...) 声明中加入覆盖该路径的模式(精确 "f.ext"/目录前缀 "dir/"/显式通配 "dir/**"/直接子项 "dir/*")')
      && r.stderr.includes('调用栈(Ming 层,最新在前):')
      && r.stderr.includes('  at main ('),
      `code=${r.code} out=${JSON.stringify(r.stdout)} err1=${JSON.stringify(r.stderr.split('\n')[0])}`);
  }

  // ---- v123.24:M3054 panic 逐字 + exit 101(tree 腿)+ 双引擎逐字节一致 ----
  {
    const cwdDemo = path.join(dir123, 'demo_tree');
    fs.mkdirSync(cwdDemo, { recursive: true });
    const rTree = runMing(['run', path.join(ROOT, 'examples', 'fs_effect_demo_denied.ming'), '--tree'], { cwd: cwdDemo });
    const cwdDemo2 = path.join(dir123, 'demo_vm2');
    fs.mkdirSync(cwdDemo2, { recursive: true });
    const rVm = runMing(['run', path.join(ROOT, 'examples', 'fs_effect_demo_denied.ming')], { cwd: cwdDemo2 });
    check('v123.24:M3054 panic 逐字(tree)+ 双引擎逐字——--tree 腿 exit 101 且 stdout/stderr 与 VM 腿(fresh cwd 重跑)逐字节全等(同文件同诊断渲染,panic 首行对齐口径全量版)',
      rTree.code === 101 && rVm.code === 101
      && rTree.stdout === rVm.stdout && rTree.stderr === rVm.stderr
      && rTree.stderr.includes('error M3054[fs-path-denied]: fs 路径未授权: 函数 main 请求 "secret.txt"'),
      `tree=${rTree.code} vm=${rVm.code} eq=${rTree.stdout === rVm.stdout}/${rTree.stderr === rVm.stderr}`);
  }

  // ---- v123.25:运行时模式语义正例——目录前缀 fs("data/") 与 /** 均授深层路径 ----
  {
    const f1 = mk123('rt_dirprefix.ming', [
      'use std.fs;',
      'fn main() with io, fs("data/") {',
      '    match std.fs.read_file("data/sub/b.txt") { Ok(_) => print("sub:ok"), Err(_) => print("sub:err") }',
      '}',
    ].join('\n'));
    const f2 = mk123('rt_gstar.ming', [
      'use std.fs;',
      'fn main() with io, fs("data/**") {',
      '    match std.fs.read_file("data/inner/i.txt") { Ok(_) => print("deep:ok"), Err(_) => print("deep:err") }',
      '}',
    ].join('\n'));
    const a1 = runMing(['run', f1], { cwd: dir123 });
    const b1 = runMing(['run', f1, '--tree'], { cwd: dir123 });
    const a2 = runMing(['run', f2], { cwd: dir123 });
    const b2 = runMing(['run', f2, '--tree'], { cwd: dir123 });
    check('v123.25:运行时模式正例——目录前缀 fs("data/") 授子目录深路径(sub:ok)、/** 授深层(deep:ok),各双引擎 stdout 逐字节一致,exit 0(读真实 fixture,非仅门禁通过)',
      a1.code === 0 && a1.stdout === 'sub:ok\n' && b1.stdout === a1.stdout && b1.code === 0
      && a2.code === 0 && a2.stdout === 'deep:ok\n' && b2.stdout === a2.stdout && b2.code === 0,
      `a1=${a1.code}/${JSON.stringify(a1.stdout)} a2=${a2.code}/${JSON.stringify(a2.stdout)}`);
  }

  // ---- v123.26:运行时模式语义边界——/* 直接子项(深路径拒)与多模式并集(第三项拒) ----
  {
    const f1 = mk123('rt_star.ming', [
      'use std.fs;',
      'fn main() with io, fs("data/*") {',
      '    match std.fs.read_file("data/a.txt") { Ok(_) => print("a:ok"), Err(_) => print("a:err") }',
      '    let _ = std.fs.read_file("data/sub/b.txt");',
      '}',
    ].join('\n'));
    const f2 = mk123('rt_union.ming', [
      'use std.fs;',
      'fn main() with io, fs("data/"), fs("secret.txt") {',
      '    match std.fs.read_file("data/a.txt") { Ok(_) => print("d:ok"), Err(_) => print("d:err") }',
      '    match std.fs.read_file("secret.txt") { Ok(_) => print("s:ok"), Err(_) => print("s:err") }',
      '    let _ = std.fs.read_file("other.txt");',
      '}',
    ].join('\n'));
    const a1 = runMing(['run', f1], { cwd: dir123 });
    const b1 = runMing(['run', f1, '--tree'], { cwd: dir123 });
    const a2 = runMing(['run', f2], { cwd: dir123 });
    const b2 = runMing(['run', f2, '--tree'], { cwd: dir123 });
    check('v123.26:运行时模式边界——/* 授直接子项 a:ok、深路径 data/sub/b.txt → M3054(请求路径逐字);并集授两项 d:ok/s:ok、第三项 other.txt → M3054 且活跃授权集两模式逗号并列 [fs("data/"), fs("secret.txt")];均 exit 101 双引擎 stderr 逐字节一致',
      a1.code === 101 && b1.code === 101 && a1.stderr === b1.stderr
      && a1.stdout === 'a:ok\n' && a1.stderr.includes('函数 main 请求 "data/sub/b.txt",活跃授权集 [fs("data/*")]')
      && a2.code === 101 && b2.code === 101 && a2.stderr === b2.stderr
      && a2.stdout === 'd:ok\ns:ok\n'
      && a2.stderr.includes('函数 main 请求 "other.txt",活跃授权集 [fs("data/"), fs("secret.txt")]'),
      `a1=${a1.code} a2=${a2.code} e1=${JSON.stringify(a1.stderr.split('\n')[0])} e2=${JSON.stringify(a2.stderr.split('\n')[0])}`);
  }

  // ---- v123.27:子帧授权 = 被调方声明集 + 返回后根集恢复 ----
  {
    const f1 = mk123('rt_callee_set.ming', [
      'use std.fs;',
      'fn main() with io, fs("data/**") {',
      '    match std.fs.read_file("data/a.txt") { Ok(_) => print("main-in:ok"), Err(_) => print("main-in:err") }',
      '    f();',
      '}',
      'fn f() with io, fs("data/inner/") {',
      '    let _ = std.fs.read_file("data/other.txt");',
      '}',
    ].join('\n'));
    const f2 = mk123('rt_restore.ming', [
      'use std.fs;',
      'fn main() with io, fs("data/**") {',
      '    f();',
      '    match std.fs.read_file("data/a.txt") { Ok(_) => print("root:ok"), Err(_) => print("root:err") }',
      '}',
      'fn f() with io, fs("data/inner/") {',
      '    match std.fs.read_file("data/inner/i.txt") { Ok(_) => print("f-in:ok"), Err(_) => print("f-in:err") }',
      '}',
    ].join('\n'));
    const a1 = runMing(['run', f1], { cwd: dir123 });
    const b1 = runMing(['run', f1, '--tree'], { cwd: dir123 });
    const a2 = runMing(['run', f2], { cwd: dir123 });
    const b2 = runMing(['run', f2, '--tree'], { cwd: dir123 });
    check('v123.27:子帧授权 = 被调方声明集——main fs("data/**") 内 main-in:ok,f() 帧内 data/other.txt → M3054 报被调方(函数 f 请求 "data/other.txt",活跃授权集 [fs("data/inner/")],含调用栈 at f/at main);返回后根集恢复全程 f-in:ok/root:ok exit 0;双引擎逐字节',
      a1.code === 101 && b1.code === 101 && a1.stderr === b1.stderr
      && a1.stdout === 'main-in:ok\n'
      && a1.stderr.includes('函数 f 请求 "data/other.txt",活跃授权集 [fs("data/inner/")]')
      && a1.stderr.includes('  at f (') && a1.stderr.includes('  at main (')
      && a2.code === 0 && b2.code === 0 && a2.stdout === 'f-in:ok\nroot:ok\n' && b2.stdout === a2.stdout,
      `a1=${a1.code} a2=${a2.code} e=${JSON.stringify(a1.stderr.split('\n')[0])}`);
  }

  // ---- v123.28:裸根 + 参数化被调方——被调方自身边界强制(裸 fs 帧 = 无界,现行为) ----
  {
    const f = mk123('rt_bare_root.ming', [
      'use std.fs;',
      'fn main() with io, fs {',
      '    match std.fs.read_file("data/a.txt") { Ok(_) => print("root:ok"), Err(_) => print("root:err") }',
      '    h();',
      '}',
      'fn h() with io, fs("data/inner/") {',
      '    match std.fs.read_file("data/inner/i.txt") { Ok(_) => print("h-in:ok"), Err(_) => print("h-in:err") }',
      '    let _ = std.fs.read_file("secret.txt");',
      '}',
    ].join('\n'));
    const a = runMing(['run', f], { cwd: dir123 });
    const b = runMing(['run', f, '--tree'], { cwd: dir123 });
    check('v123.28:裸根 + 参数化被调方——main 裸 fs 无界(root:ok),被调方 h 自声明集强制:h-in:ok 后 secret.txt → M3054 报 h(函数 h 请求 "secret.txt",活跃授权集 [fs("data/inner/")]);exit 101 双引擎 stderr 逐字节',
      a.code === 101 && b.code === 101 && a.stderr === b.stderr
      && a.stdout === 'root:ok\nh-in:ok\n'
      && a.stderr.includes('函数 h 请求 "secret.txt",活跃授权集 [fs("data/inner/")]'),
      `a=${a.code} e=${JSON.stringify(a.stderr.split('\n')[0])}`);
  }

  // ---- v123.29:lambda 透明继承——继承所在函数活跃集,消息报 函数 <闭包> ----
  {
    const f = mk123('rt_lambda.ming', [
      'use std.fs;',
      'fn main() with io, fs("data/**") {',
      '    let rd = (p: str) => std.fs.read_file(p);',
      '    match rd("data/a.txt") { Ok(_) => print("lam:ok"), Err(_) => print("lam:err") }',
      '    let _ = rd("secret.txt");',
      '}',
    ].join('\n'));
    const a = runMing(['run', f], { cwd: dir123 });
    const b = runMing(['run', f, '--tree'], { cwd: dir123 });
    check('v123.29:lambda 透明继承——闭包读 data/a.txt ok(lam:ok,继承根集 [fs("data/**")]),secret.txt → M3054 报 函数 <闭包>(lambda 帧名渲染)+ 活跃授权集 [fs("data/**")];exit 101 双引擎 stderr 逐字节',
      a.code === 101 && b.code === 101 && a.stderr === b.stderr
      && a.stdout === 'lam:ok\n'
      && a.stderr.includes('函数 <闭包> 请求 "secret.txt",活跃授权集 [fs("data/**")]'),
      `a=${a.code} e=${JSON.stringify(a.stderr.split('\n')[0])}`);
  }

  // ---- v123.30:本地函数带参帧——真实语法 fn lf() with io, fs("data/inner/") ----
  {
    const f = mk123('rt_localfn.ming', [
      'use std.fs;',
      'fn main() with io, fs("data/**") {',
      '    fn lf() with io, fs("data/inner/") {',
      '        match std.fs.read_file("data/inner/i.txt") { Ok(_) => print("lf-in:ok"), Err(_) => print("lf-in:err") }',
      '        let _ = std.fs.read_file("data/a.txt");',
      '    }',
      '    lf();',
      '}',
    ].join('\n'));
    const a = runMing(['run', f], { cwd: dir123 });
    const b = runMing(['run', f, '--tree'], { cwd: dir123 });
    check('v123.30:本地函数带参帧——main 体内外地 fn lf 自声明集强制:lf-in:ok 后 data/a.txt → M3054 报 函数 lf(活跃授权集 [fs("data/inner/")]);exit 101 双引擎 stderr 逐字节(VM 字节码帧经 fsLocalAuth 副表与 tree decl.effects 同源)',
      a.code === 101 && b.code === 101 && a.stderr === b.stderr
      && a.stdout === 'lf-in:ok\n'
      && a.stderr.includes('函数 lf 请求 "data/a.txt",活跃授权集 [fs("data/inner/")]'),
      `a=${a.code} e=${JSON.stringify(a.stderr.split('\n')[0])}`);
  }

  // ---- v123.31:copy_file 双路径位——src 授权内 / dst 越界 → M3054 报 dst ----
  {
    const f = mk123('rt_copy.ming', [
      'use std.fs;',
      'fn main() with io, fs("data/**") {',
      '    match std.fs.read_file("data/a.txt") { Ok(_) => print("in:ok"), Err(_) => print("in:err") }',
      '    let _ = std.fs.copy_file("data/a.txt", "out/a2.txt");',
      '}',
    ].join('\n'));
    const a = runMing(['run', f], { cwd: dir123 });
    const b = runMing(['run', f, '--tree'], { cwd: dir123 });
    check('v123.31:copy_file 双路径位——src data/a.txt 在授权集内(in:ok),dst out/a2.txt 越界 → M3054 报 dst 路径(函数 main 请求 "out/a2.txt",活跃授权集 [fs("data/**")]);exit 101 双引擎 stderr 逐字节',
      a.code === 101 && b.code === 101 && a.stderr === b.stderr
      && a.stdout === 'in:ok\n'
      && a.stderr.includes('函数 main 请求 "out/a2.txt",活跃授权集 [fs("data/**")]'),
      `a=${a.code} e=${JSON.stringify(a.stderr.split('\n')[0])}`);
  }

  // ---- v123.32:spawn worker——join Ok(授权内)与 join Err(M3054 消息进 Err 逐字)各 1 ----
  {
    const f = mk123('rt_spawn.ming', [
      'use std.fs;',
      'use std.sync;',
      '',
      'fn wok() -> i64 with fs("data/inner/"), io {',
      '    let _ = std.fs.read_file("data/inner/i.txt");',
      '    return 7;',
      '}',
      '',
      'fn wdenied() -> i64 with fs("data/inner/"), io {',
      '    let _ = std.fs.read_file("data/a.txt");',
      '    return 9;',
      '}',
      '',
      'fn main() with io, sync, fs("data/**") {',
      '    let h1 = std.sync.spawn(wok);',
      '    let r1 = std.sync.join(h1);',
      '    print("j1:" + str(r1.unwrap()));',
      '    let h2 = std.sync.spawn(wdenied);',
      '    match std.sync.join(h2) { Ok(_) => print("j2:ok"), Err(e) => print("j2:err:" + e) }',
      '}',
    ].join('\n'));
    const a = runMing(['run', f], { cwd: dir123 });
    const b = runMing(['run', f, '--tree'], { cwd: dir123 });
    check('v123.32:spawn worker——wok 授权内 join Ok(j1:7),wdenied 读 data/a.txt → 子任务 M3054 panic 经 join Err 回传(消息逐字:函数 wdenied 请求 "data/a.txt",活跃授权集 [fs("data/inner/")]),外层存活 exit 0;双引擎 stdout 逐字节',
      a.code === 0 && b.code === 0 && a.stdout === b.stdout
      && a.stdout.startsWith('j1:7\nj2:err:fs 路径未授权: 函数 wdenied 请求 "data/a.txt",活跃授权集 [fs("data/inner/")];提示:'),
      `a=${a.code} out=${JSON.stringify(a.stdout)}`);
  }

  // ---- v123.33:B2 修复回归锚——if/match 臂内参数化本地函数,VM 与 tree 一致 M3054 ----
  // 依赖 src 修复 agent 的 B2(interp walkStmts 深遍历收集 if 分支/match 臂块内 FnStmt +
  //   vm 查表 miss 无 entry → fail-closed 拒绝)——落地前 VM 腿暂红(实测 exit 0 静默放行,
  //   tree 正确 M3054 exit 101;双引擎分歧),联调时间线以最终全量绿为准。
  {
    const f1 = mk123('rt_b2_if.ming', [
      'use std.fs;',
      'fn main() with io, fs("data/**") {',
      '    if true {',
      '        fn lf() with io, fs("data/inner/") {',
      '            let _ = std.fs.read_file("data/a.txt");',
      '        }',
      '        lf();',
      '    }',
      '}',
    ].join('\n'));
    const f2 = mk123('rt_b2_match.ming', [
      'use std.fs;',
      'fn main() with io, fs("data/**") {',
      '    match 1 {',
      '        1 => {',
      '            fn lm() with io, fs("data/inner/") {',
      '                let _ = std.fs.read_file("data/a.txt");',
      '            }',
      '            lm();',
      '        },',
      '        _ => print("no"),',
      '    }',
      '}',
    ].join('\n'));
    const a1 = runMing(['run', f1], { cwd: dir123 });
    const b1 = runMing(['run', f1, '--tree'], { cwd: dir123 });
    const a2 = runMing(['run', f2], { cwd: dir123 });
    const b2 = runMing(['run', f2, '--tree'], { cwd: dir123 });
    check('v123.33:B2 回归锚(if/match 臂内参数化本地函数)——if 分支内 lf 与 match 臂块内 lm 各自声明集强制:双引擎一致 M3054 exit 101(函数 lf/lm 请求 "data/a.txt",活跃授权集 [fs("data/inner/")]),stderr 逐字节(依赖 F1 修复落地,联调校准)',
      a1.code === 101 && b1.code === 101 && a1.stderr === b1.stderr
      && a1.stderr.includes('函数 lf 请求 "data/a.txt",活跃授权集 [fs("data/inner/")]')
      && a2.code === 101 && b2.code === 101 && a2.stderr === b2.stderr
      && a2.stderr.includes('函数 lm 请求 "data/a.txt",活跃授权集 [fs("data/inner/")]'),
      `a1=${a1.code} b1=${b1.code} a2=${a2.code} b2=${b2.code} e1=${JSON.stringify(a1.stderr.split('\n')[0])}`);
  }

  // ---- v123.34:fmt 转义参数保真锚(复核 M1 收口)——含转义引号与控制字符的模式经 --write 无损回写 + 幂等 ----
  {
    const q123 = String.fromCharCode(34), bs123 = String.fromCharCode(92);
    const f = mk123('fmt_escape.ming', 'fn probe() -> bool with fs(' + q123 + 'q' + bs123 + q123 + 'b/' + q123 + '), io { return true; }' + '\n');
    const w1 = runMing(['fmt', f, '--write']);
    const w2 = runMing(['fmt', f, '--check']);
    const r3 = runMing(['check', f, '--json']);
    let n34 = null;
    try { n34 = JSON.parse(r3.stdout); } catch { /* 下条具名失败 */ }
    const src34 = fs.readFileSync(f, 'utf8');
    check('v123.34:fmt 转义参数保真——含转义引号的模式经 --write 重转义回写(escapeStrLit 同集,复核 M1:旧实现裸内插产损坏文件),check exit 0 零诊断,--check 幂等',
      w1.code === 0 && w2.code === 0 && r3.code === 0 && (n34?.diagnostics ?? []).length === 0
      && src34.includes('fs(' + q123 + 'q' + bs123 + q123 + 'b/' + q123 + ')') && !src34.includes('q' + q123 + 'b/'),
      `w1=${w1.code} w2=${w2.code} r3=${r3.code} diag=${JSON.stringify((n34?.diagnostics ?? []).map((d) => d.code))} src=${JSON.stringify(src34.slice(0, 90))}`);
  }

  // ---- v123.35–v123.39:AOT wire 收口(P1 6.2 batch 2 之一;ADR-021 §5,plan §4.30 诚实登记) ----
  //   effectParams 进产物:模块 fn 经 sig.effectParams({fs:["模式",...]},仅参数化且无裸 fs
  //     混列时写入——产物字节对既有无参/裸效果程序零变化);本地函数经记录级 fsAuth
  //     (null = 裸 fs 无界/模式数组 = 参数化,编译器 fsFrameAuth({decl}) 与运行时副表
  //     同源提取)。validateArtifact 新字段可选(缺失 = 旧产物照常加载,零破坏),非法
  //     形态 → "不是 Ming 字节码产物"稳定诊断族。语义目标:越权程序 build → 产物 run
  //     → M3054 exit 101,与源码模式一致(v1.09.0 产物模式 exit 0 的诚实缺口收口)。
  //   stderr 首行口径(实测):panic 消息体(函数/请求路径/活跃授权集)双模式逐字一致;
  //   前缀格式各按既定渲染——源码模式 `file:line:col: error M3054[fs-path-denied]:`,
  //   产物模式恒 `M3054: `(AOT panic 渲染 = v0.56 #29 既有格式,全 panic 码同款,非本批引入)。
  const runDist123 = (proj) => spawnT(process.execPath, [path.join(proj, 'dist', 'ming-app.mjs')], { cwd: proj, encoding: 'utf8', timeout: 60000 });
  const buildProj123 = (proj) => runMing(['build'], { cwd: proj });
  const mkProj123 = (name, src) => {
    const proj = path.join(dir123, name);
    fs.mkdirSync(proj, { recursive: true });
    fs.writeFileSync(path.join(proj, 'ming.toml'), '[project]\nname = "' + name + '"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
    fs.writeFileSync(path.join(proj, 'main.ming'), src.endsWith('\n') ? src : src + '\n', 'utf8');
    return proj;
  };
  const M3054_MSG_MAIN = 'fs 路径未授权: 函数 main 请求 "secret.txt",活跃授权集 [fs("demo_data/")];提示:在 with fs(...) 声明中加入覆盖该路径的模式(精确 "f.ext"/目录前缀 "dir/"/显式通配 "dir/**"/直接子项 "dir/*")';

  // ---- v123.35:产物模式 M3054 强制(模块 fn sig.effectParams 路径)——越权程序源码/产物双模式 exit 101 ----
  {
    const proj = mkProj123('v123proj_aot', [
      'use std.fs;',
      '',
      'fn main() with io, fs("demo_data/") {',
      '    let _ = std.fs.read_file("secret.txt");',
      '}',
    ].join('\n'));
    const src = runMing(['run', path.join(proj, 'main.ming')], { cwd: proj });
    const b = buildProj123(proj);
    const art = runDist123(proj);
    const srcFirst = src.stderr.split('\n')[0] ?? '';
    const artFirst = art.stderr.split('\n')[0] ?? '';
    let ep35 = null;
    try { ep35 = JSON.parse(fs.readFileSync(path.join(proj, 'dist', 'app.bytecode.json'), 'utf8')).functions.find((f) => f.name === 'main').sig.effectParams; } catch { /* 下条具名失败 */ }
    check('v123.35:产物模式 M3054 强制(模块 fn)——越权程序源码模式 exit 101 + 产物 run exit 101;panic 消息体双模式逐字(函数 main 请求 "secret.txt",活跃授权集 [fs("demo_data/")],前缀各按既定渲染:源码 file:line:col: error M3054[..] / 产物恒 M3054: v0.56 #29);产物 main.sig.effectParams == {fs:["demo_data/"]}',
      src.code === 101 && art.code === 101
      && srcFirst.includes('M3054[fs-path-denied]: ') && srcFirst.includes(M3054_MSG_MAIN)
      && artFirst.startsWith('M3054: ') && artFirst.slice('M3054: '.length) === M3054_MSG_MAIN
      && JSON.stringify(ep35) === JSON.stringify({ fs: ['demo_data/'] }),
      `src=${src.code} art=${art.code} srcFirst=${JSON.stringify(srcFirst.slice(0, 120))} artFirst=${JSON.stringify(artFirst.slice(0, 120))} ep=${JSON.stringify(ep35)}`);
  }

  // ---- v123.36:产物模式本地函数强制(fsAuth wire 路径)——参数化本地函数产物 run M3054 exit 101 ----
  {
    const proj = mkProj123('v123proj_aot_lf', [
      'use std.fs;',
      '',
      'fn main() with io, fs {',
      '    let r = lf();',
      '    print(r);',
      '    fn lf() -> i64 with io, fs("data/inner/") {',
      '        let _ = std.fs.read_file("data/a.txt");',
      '        return 1;',
      '    }',
      '}',
    ].join('\n'));
    const src = runMing(['run', path.join(proj, 'main.ming')], { cwd: proj });
    const b = buildProj123(proj);
    const art = runDist123(proj);
    let artJson = null;
    try { artJson = JSON.parse(fs.readFileSync(path.join(proj, 'dist', 'app.bytecode.json'), 'utf8')); } catch { /* 下条具名失败 */ }
    const lfRec = artJson?.functions.find((f) => f.name === 'lf');
    const mainRec = artJson?.functions.find((f) => f.name === 'main');
    const srcFirst = src.stderr.split('\n')[0] ?? '';
    const artFirst = art.stderr.split('\n')[0] ?? '';
    const msgLf = 'fs 路径未授权: 函数 lf 请求 "data/a.txt",活跃授权集 [fs("data/inner/")];提示:在 with fs(...) 声明中加入覆盖该路径的模式(精确 "f.ext"/目录前缀 "dir/"/显式通配 "dir/**"/直接子项 "dir/*")';
    check('v123.36:产物模式本地函数强制(fsAuth)——参数化本地 fn 产物 run exit 101,消息体与源码模式逐字(函数 lf 请求 "data/a.txt");产物 lf.fsAuth == ["data/inner/"](编译器 fsFrameAuth({decl}) 同源提取);main 裸 fs 零新字段(fsAuth/effectParams 均缺省 = 无界名单语义)',
      src.code === 101 && art.code === 101
      && srcFirst.includes(msgLf) && artFirst === 'M3054: ' + msgLf
      && JSON.stringify(lfRec?.fsAuth) === JSON.stringify(['data/inner/'])
      && mainRec?.fsAuth === undefined && mainRec?.sig?.effectParams === undefined,
      `src=${src.code} art=${art.code} srcFirst=${JSON.stringify(srcFirst.slice(0, 120))} artFirst=${JSON.stringify(artFirst.slice(0, 120))} lfAuth=${JSON.stringify(lfRec?.fsAuth)}`);
  }

  // ---- v123.37:裸 fs 本地函数产物语义对齐——fsAuth null(无界)编码,修复 v1.09.0 产物 fail-closed 偏差 ----
  {
    const proj = mkProj123('v123proj_aot_bare', [
      'use std.fs;',
      '',
      'fn main() with io, fs {',
      '    print(lf());',
      '    fn lf() -> i64 with io, fs {',
      '        let _ = std.fs.read_file("data/a.txt");',
      '        return 7;',
      '    }',
      '}',
    ].join('\n'));
    fs.mkdirSync(path.join(proj, 'data'), { recursive: true });
    fs.writeFileSync(path.join(proj, 'data', 'a.txt'), 'hello', 'utf8');
    const src = runMing(['run', path.join(proj, 'main.ming')], { cwd: proj });
    const b = buildProj123(proj);
    const art = runDist123(proj);
    let lfAuth = '?';
    try { lfAuth = JSON.parse(fs.readFileSync(path.join(proj, 'dist', 'app.bytecode.json'), 'utf8')).functions.find((f) => f.name === 'lf').fsAuth; } catch { /* 下条具名失败 */ }
    check('v123.37:裸 fs 本地函数产物语义对齐——fsAuth null 编码(裸 fs = 无界);双模式 exit 0 stdout 逐字("7";v1.09.0 产物模式经 fail-closed 空集曾拒一切 fs = 双模式偏差,wire 收口后与源码模式一致)',
      src.code === 0 && art.code === 0 && src.stdout === art.stdout && art.stdout === '7\n' && lfAuth === null,
      `src=${src.code} art=${art.code} out=${JSON.stringify(src.stdout)}/${JSON.stringify(art.stdout)} lfAuth=${JSON.stringify(lfAuth)}`);
  }

  // ---- v123.38:无参程序产物字节零变化锚——两次全量重建字节全等 + 零新字段 ----
  {
    const proj = mkProj123('v123proj_aot_noparam', [
      'fn helper() -> i64 with io {',
      '    return 42;',
      '}',
      '',
      'fn main() with io {',
      '    print(helper());',
      '}',
    ].join('\n'));
    const b1 = runMing(['build', '--clean-cache'], { cwd: proj });
    const bytes1 = fs.existsSync(path.join(proj, 'dist', 'app.bytecode.json')) ? fs.readFileSync(path.join(proj, 'dist', 'app.bytecode.json')) : null;
    const b2 = runMing(['build', '--clean-cache'], { cwd: proj });
    const bytes2 = fs.existsSync(path.join(proj, 'dist', 'app.bytecode.json')) ? fs.readFileSync(path.join(proj, 'dist', 'app.bytecode.json')) : null;
    const art = runDist123(proj);
    const txt = bytes2 ? bytes2.toString('utf8') : '';
    check('v123.38:无参程序产物字节零变化锚——无参数化效果程序两次 --clean-cache 全量重建 app.bytecode.json 逐字节全等(确定性);产物全文不含 effectParams/fsAuth(新字段仅参数化 fs fn 写入,既有无参/裸效果程序产物零变化);产物 run exit 0 输出 "42"',
      b1.code === 0 && b2.code === 0 && bytes1 !== null && bytes2 !== null && bytes1.equals(bytes2)
      && !txt.includes('effectParams') && !txt.includes('fsAuth')
      && art.code === 0 && art.stdout === '42\n',
      `b1=${b1.code} b2=${b2.code} byteEq=${bytes1 !== null && bytes2 !== null && bytes1.equals(bytes2)} hasEp=${txt.includes('effectParams')} hasFa=${txt.includes('fsAuth')} art=${art.code}/${JSON.stringify(art.stdout)}`);
  }

  // ---- v123.39:旧产物兼容 + 非法形态白盒(deserializeArtifact 单一入口) ----
  {
    const { deserializeArtifact } = await import('../src/artifact.js');
    const proj = mkProj123('v123proj_wb', [
      'use std.fs;',
      '',
      'fn main() with io, fs("demo_data/") {',
      '    let _ = std.fs.read_file("secret.txt");',
      '}',
    ].join('\n'));
    const b39 = buildProj123(proj);
    const a39 = JSON.parse(fs.readFileSync(path.join(proj, 'dist', 'app.bytecode.json'), 'utf8'));
    // 旧产物形态:剥离全部新字段(v1.09.0 及更早产物不含 effectParams/fsAuth)
    const legacy = JSON.parse(JSON.stringify(a39));
    for (const f of legacy.functions) { delete f.fsAuth; if (f.sig) delete f.sig.effectParams; }
    let legacyOk = false, legacyExit = null;
    try {
      const vm39 = (await import('../src/vm.js')).VMInterp.fromArtifact(legacy, {});
      const r39 = vm39.runMain([]);
      legacyOk = true; legacyExit = r39.exitCode;
    } catch (e) { legacyExit = 'throw:' + String(e?.message ?? e).slice(0, 80); }
    // 非法形态:validateArtifact 稳定诊断族("不是 Ming 字节码产物: ..."具名原因)
    const mkBad = (mut) => { const a = JSON.parse(JSON.stringify(a39)); mut(a); return a; };
    const bads = [
      ['effectParams 非对象', mkBad((a) => { a.functions[0].sig.effectParams = 42; }), 'effectParams 必须是对象'],
      ['effectParams 模式非字符串', mkBad((a) => { a.functions[0].sig.effectParams = { fs: [42] }; }), 'effectParams.fs 必须是非空字符串数组'],
      ['fsAuth 非法形态', mkBad((a) => { a.functions[0].fsAuth = 42; }), 'fsAuth 必须是 null(裸 fs)或非空字符串数组'],
    ];
    const rejects = bads.map(([_, art, reason]) => {
      try { deserializeArtifact(art); return false; } catch (e) { return String(e?.message ?? e).startsWith('不是 Ming 字节码产物:') && String(e?.message ?? e).includes(reason); }
    });
    check('v123.39:旧产物兼容 + 非法形态白盒——剥离新字段产物照常加载并按旧(降级)语义运行 exit 0(零破坏锚);effectParams 非对象/模式非字符串数组/fsAuth 非法三种损坏统一 "不是 Ming 字节码产物" 稳定诊断族且原因具名',
      b39.code === 0 && legacyOk && legacyExit === 0 && rejects.every(Boolean),
      `b39=${b39.code} legacyOk=${legacyOk} legacyExit=${JSON.stringify(legacyExit)} rejects=${JSON.stringify(rejects)}`);
  }

  // ---- C 腿接口预留(P1 6.2 batch 2,B 并行:cbackend 参数化声明编译 + M3054 强制) ----
  //   B 的语料 .zcode/b22-c/probe_fs_cc.ming 已出,断言口径(cc 腿 exit 101/消息渲染/首行
  //   对齐基准)待 B 交付后按其口径在本节顺延编号写入;cc 测试无 gcc 自动跳过机制照旧
  //   (AGENTS §5:探测顺序 MING_CC → PATH → 已知便携位置)。

  // ---- v123.40–45:C 后端 fs 真实发射(batch 4,ADR-023 §2;v1.12.0 batch 4 校准——原 fail-closed
  //   具名门断言按"五内建真实发射"重校准;--emit-c 面平台无关,编译运行段门控 gcc)----
  //   v1.11(batch 2)口径:cc 无 fs 发射,含 fs 调用程序发射期具名拒绝(C1 不支持该程序形态:fs.<名>(C 面无 fs 发射))。
  //   v1.12(batch 4)实测定案:五内建 read_file/write_file/append_file/exists/is_dir 真实发射——ming_fs_*
  //   运行时 + 每带参 fn 的 fs_auth_N 授权表 + ming_fs_authorize 前置强制(M3054 首行与 interp 逐字 +
  //   exit 101);资格面经 opts.fsEffects/sigExt4(仅 cbackend 路径设定,wasm 不传 → fs 永不 wasm eligible
  //   不变)。非 MVP fs 内建维持发射期具名拒绝(cbackend emitFsCall 未知内建分支 call 位与 let 推导
  //   具名兜底位两发射点,消息原文分别锚定)。C 腿运行面测试在 v123.80+(紧接本块新增)。
  //   v1.13(batch 5,ADR-024)校准:载体批 11 内建(list_dir/make_dir/remove_*/copy_file/rename/
  //   read_bytes 系列/write_bytes 系列)真实发射——原"非 MVP 门"语料 list_dir/copy_file 换为
  //   metadata(唯一剩余 fs 内建,Untrusted[Json] 载体批登记;消息 = 架构师钉死模板逐字,
  //   call 位与 let 推导兜底位同模板)。载体批运行面测试在 v123.97+(紧接 batch 4 运行面块新增)。
  {
    const ccDir123 = path.join(dir123, 'cc');
    fs.mkdirSync(ccDir123, { recursive: true });
    const w123f = (name, arr) => { const f = path.join(ccDir123, name); fs.writeFileSync(f, arr.join('\n'), 'utf8'); return f; };
    // v1.13.0 batch 5 校准:唯一剩余 fs 内建 metadata 具名拒绝消息原文(架构师钉死模板;
    // cbackend emitFsCall call 位 / let 推导兜底位同模板)
    const gateCall123 = 'C1 不支持该程序形态:fs.metadata(C 面 fs 发射 = ADR-023 §2 五内建 + ADR-024 §1 十一内建;metadata 登记载体泛化批,ADR-024 §4)';
    const gateLet123 = 'C1 不支持该程序形态:fs.metadata(C 面 fs 发射 = ADR-023 §2 五内建 + ADR-024 §1 十一内建;metadata 登记载体泛化批,ADR-024 §4)';
    const readC123 = (sub, base) => { const p = path.join(ccDir123, sub, base + '.c'); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : ''; };
    // v123.40 裸形式(v1.12.0 batch 4 校准:原"--emit-c exit 1 + 具名拒绝"→ 五内建真实发射 exit 0 + 产物三标记)
    const f40 = w123f('cc_bare.ming', ['use std.fs;', '', 'fn main() with io, fs("d/") {', '    fs.read_file("d/a.txt");', '}']);
    const r40 = runMing(['cc', f40, '--emit-c', '--out', path.join(ccDir123, 'out40')]);
    const c40 = readC123('out40', 'cc_bare');
    check('v123.40:cc fs 真实发射(裸形式;v1.12.0 batch 4 校准:ADR-023 §2 真实发射取代 ADR-021 batch 2 fail-closed 门)——裸 fs.read_file --emit-c exit 0,产物 .c 含 ming_fs_read_file 运行时 + fs_auth_ 授权表 + ming_fs_authorize 前置强制(原"未来真实 fs 发射+授权表的插入点"兑现)',
      r40.code === 0 && c40.includes('ming_fs_read_file') && c40.includes('fs_auth_') && c40.includes('ming_fs_authorize'),
      `code=${r40.code} err=${JSON.stringify((r40.stderr || '').split('\n')[0])} marks=${[c40.includes('ming_fs_read_file'), c40.includes('fs_auth_'), c40.includes('ming_fs_authorize')].join('/')}`);
    // v123.41(v1.13.0 batch 5 校准):全限定/use 别名两形式同票真实发射(exit 0 + 三标记);具名门仍在——
    // 唯一剩余 fs 内建(metadata)裸/全限定/别名三形式发射期具名拒绝逐字(call 位消息,ADR-024 §4;
    // 原语料 fs.list_dir 已入载体批真实发射——v123.100/101 运行面)
    const f41a = w123f('cc_qual.ming', ['use std.fs;', '', 'fn main() with io, fs("d/") {', '    std.fs.read_file("d/a.txt");', '}']);
    const f41b = w123f('cc_alias.ming', ['use std.fs as f;', '', 'fn main() with io, fs("d/") {', '    f.read_file("d/a.txt");', '}']);
    const r41a = runMing(['cc', f41a, '--emit-c', '--out', path.join(ccDir123, 'out41a')]);
    const r41b = runMing(['cc', f41b, '--emit-c', '--out', path.join(ccDir123, 'out41b')]);
    const c41a = readC123('out41a', 'cc_qual');
    const c41b = readC123('out41b', 'cc_alias');
    const f41g1 = w123f('cc_gate_bare.ming', ['use std.fs;', '', 'fn main() with io, fs("d/") {', '    fs.metadata("d/");', '}']);
    const f41g2 = w123f('cc_gate_qual.ming', ['use std.fs;', '', 'fn main() with io, fs("d/") {', '    std.fs.metadata("d/");', '}']);
    const f41g3 = w123f('cc_gate_alias.ming', ['use std.fs as f;', '', 'fn main() with io, fs("d/") {', '    f.metadata("d/");', '}']);
    const r41g = [f41g1, f41g2, f41g3].map((fp) => runMing(['cc', fp, '--emit-c']));
    check('v123.41:cc fs 全限定/use 别名(v1.13.0 batch 5 校准)——两形式同票真实发射(--emit-c exit 0,产物含 ming_fs_authorize/fs_auth_,B spec A2/A3 形态不变);唯一剩余 fs 内建具名门仍在:fs.metadata 裸/全限定/别名三形式 --emit-c exit 1 + 同一具名拒绝逐字(架构师钉死模板,ADR-024 §4 登记批)',
      r41a.code === 0 && r41b.code === 0 && c41a.includes('ming_fs_authorize') && c41b.includes('ming_fs_authorize')
      && r41g.every((rr) => rr.code === 1) && r41g.every((rr) => (rr.stderr || '').includes(gateCall123)),
      `a=${r41a.code} b=${r41b.code} marks=${[c41a.includes('ming_fs_authorize'), c41b.includes('ming_fs_authorize')].join('/')} gates=${JSON.stringify(r41g.map((rr) => [rr.code, (rr.stderr || '').split('\n')[0].slice(0, 60)]))}`);
    // v123.42 decl-only 参数化声明:--emit-c exit 0 + 两次产物逐字节(自洽零校准锚,取代外部 golden);gcc 可用则编译运行 42
    const f42 = w123f('cc_decl.ming', ['fn helper(n: i64) -> i64 {', '    return n * 2;', '}', '', 'fn main() -> i64 with io, fs("d/**") {', '    let x = helper(21);', '    print(x);', '    return 0;', '}']);
    const r42 = runMing(['cc', f42, '--emit-c', '--out', path.join(ccDir123, 'out1')]);
    const r42b = runMing(['cc', f42, '--emit-c', '--out', path.join(ccDir123, 'out2')]);
    const out1 = fs.existsSync(path.join(ccDir123, 'out1', 'cc_decl.c')) ? fs.readFileSync(path.join(ccDir123, 'out1', 'cc_decl.c'), 'utf8') : '';
    const out2p = path.join(ccDir123, 'out2', 'cc_decl.c');
    const out2 = fs.existsSync(out2p) ? fs.readFileSync(out2p, 'utf8') : '';
    const det123 = (() => { const cands = []; if (process.env.MING_CC) cands.push(process.env.MING_CC); cands.push('gcc', 'clang', 'cc'); for (const pp of ['C:/w64devkit/bin/gcc.exe', 'C:/mingw64/bin/gcc.exe']) { if (fs.existsSync(pp)) cands.push(pp); } for (const c of cands) { try { const rr = spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 15000 }); if (rr.status === 0) return c; } catch { /* 次优 */ } } return null; })();
    let run42 = null;
    if (det123 && r42.code === 0) {
      const cbase = path.join(ccDir123, 'out1', 'cc_decl');
      // v1.12.0:补 '-lm'(ming_float_str→floor,libm;Linux gcc 不自动链——CI 红转真因修复)
      // v1.14.0(ADR-025):win32 追加 '-lws2_32'(winsock2;该点编译非 net 程序,旗标无害)
      const rc = spawnSync(det123, [cbase + '.c', '-o', cbase + '.exe', '-lm', ...(process.platform === 'win32' ? ['-lws2_32'] : [])], { encoding: 'utf8', timeout: 60000 });
      if (rc.status === 0) { const re = spawnSync(cbase + '.exe', [], { encoding: 'utf8', timeout: 30000, cwd: ccDir123 }); run42 = (re.stdout || '').trim(); }
    }
    check('v123.42:decl-only 参数化声明——声明是元数据不产 C 代码:--emit-c exit 0、两次产物逐字节(自洽零校准锚,B spec A4)、gcc 可用则运行 42',
      r42.code === 0 && out1.length > 0 && out1 === out2 && (run42 === null || run42 === '42'),
      `code=${r42.code} bytes=${out1.length} eq=${out1 === out2} run=${JSON.stringify(run42)}`);
    // v123.43 死码 fs 函数(v1.12.0 batch 4 校准:措辞按真实发射语境更新——原"fs 执行面在 C
    // 不可达,fail-closed 成立"→ 死码不进产物,其 fs 声明不产授权表/强制,授权面不虚设)
    const f43 = w123f('cc_dead.ming', ['use std.fs;', '', 'fn dead() -> i64 with fs("x/") {', '    return 1;', '}', '', 'fn main() -> i64 with io {', '    print(str(42));', '    return 0;', '}']);
    const r43 = runMing(['cc', f43, '--emit-c', '--out', path.join(ccDir123, 'out43')]);
    const c43 = readC123('out43', 'cc_dead');
    check('v123.43:死码 fs 函数——编译缺席不可达,--emit-c exit 0(v1.12.0 batch 4 校准:真实发射语境——死码不进产物,产物不含 fs_auth_ 授权表与 ming_fs_authorize 强制,fs("x/") 声明零授权面虚设,B spec A5 保留)',
      r43.code === 0 && !c43.includes('fs_auth_') && !c43.includes('ming_fs_authorize'),
      `code=${r43.code} err=${JSON.stringify((r43.stderr || '').slice(0, 80))} hasAuth=${c43.includes('fs_auth_') || c43.includes('ming_fs_authorize')}`);
    // v123.44 遮蔽守卫不误伤:局部同名 fs 的方法调用合法
    const f44 = w123f('cc_shadow.ming', ['fn main() -> i64 with io {', '    let fs: Vec[i64] = [1, 2];', '    print(str(fs.len()));', '    return 0;', '}']);
    const r44 = runMing(['cc', f44, '--emit-c']);
    check('v123.44:遮蔽守卫不误伤——局部同名 fs 的方法调用合法,--emit-c exit 0(零误伤,B spec A6)',
      r44.code === 0, `code=${r44.code} err=${JSON.stringify((r44.stderr || '').slice(0, 80))}`);
    // v123.45(v1.13.0 batch 5 校准)exit code 与 --json 协议面(B spec A7/A7b 形态保留)——
    // 触发语料由五内建 read_file(batch 4 换入的 copy_file,本批已真实发射)换为唯一剩余
    // metadata(let 推导具名兜底位消息,与 call 位同模板);--emit-c --json → {ok:false,error:具名消息}
    // exit 1(既有 fail() 形态;--emit-c 面平台无关)
    const f45 = w123f('cc_gate_let.ming', ['use std.fs;', '', 'fn main() with io, fs("d/") {', '    let _ = std.fs.metadata("d/");', '}']);
    const r45a = runMing(['cc', f45, '--emit-c', '--json']);
    check('v123.45:cc fs 具名门 exit code 与 --json(v1.13.0 batch 5 校准)——唯一剩余 metadata(let 位) --emit-c --json → {ok:false,error:具名消息} exit 1(既有 fail() 形态,B spec A7b;--emit-c 面平台无关)',
      r45a.code === 1 && (r45a.stdout || '').includes('"ok":false') && (r45a.stdout || '').includes(gateLet123),
      `code=${r45a.code} out=${JSON.stringify((r45a.stdout || '').slice(0, 140))}`);
  }

  // ===================== v1.12.0 batch 4:C 腿 fs 真实发射运行面(ADR-023 §4)=====================
  //   承 v123.40–45 发射面(五内建 ming_fs_* + fs_auth_N 授权表 + ming_fs_authorize 前置 M3054
  //   强制);本块测运行面:双引擎对照(tree 参考实现 ≡ C 编译运行,不硬编码期望值)。--emit-c
  //   面平台无关恒跑;编译+运行段门控 gcc(无 gcc → run=null 优雅跳过,v123.42 det123 同惯例)。
  //   语料目录 = 分节 mkdtemp 内相对路径(write/append 有真实文件系统副作用,每次引擎运行前
  //   rmSync+mkdir 重置 fixture,保证两腿同一初始状态);越权消息 = 首行比对口径(AGENTS §9:
  //   C 侧只复刻首行,tree 首行 == C 首行逐字)。
  //   实测发现(登记不修,交架构师裁决):① 一点式方法链 std.fs.read_file(..).unwrap()(Call 型
  //   rstr 接收者)C 发射出 ming_res_s_unwrap(null,..)(cbackend 方法 base 物化白名单缺
  //   'rstr'/'rbool')→ gcc 失败——本块语料一律两步式(let r = ..; r.unwrap());② ming_fs_read_file
  //   运行时随 usesFs 恒发射但其 ming_res_s typedef 仅 usesResS||usesFsRead 发射——不含 read_file
  //   的 fs 程序产物不可编译,涉及 exists/is_dir/write_file-only 的语料一律补一条 read_file;
  //   ③ std.unstr.* 无 C 发射路径(let 推导 null 具名)——ADR-023 §4 "sanitize_cli_path 净化后
  //   路径实参过 read_file"的净化链在 C 腿暂不可表达,以可达面等价覆盖(read_file 的
  //   Result[Untrusted[str],str] 载体 + unwrap + print 出向透传 + write_file 内容槽污值合法写盘,
  //   v123.84)。
  {
    const cc4Dir = path.join(dir123, 'cc4');
    fs.mkdirSync(cc4Dir, { recursive: true });
    const w4 = (name, arr) => { const f = path.join(cc4Dir, name); fs.writeFileSync(f, arr.join('\n'), 'utf8'); return f; };
    const det4 = (() => { const cands = []; if (process.env.MING_CC) cands.push(process.env.MING_CC); cands.push('gcc', 'clang', 'cc'); for (const pp of ['C:/w64devkit/bin/gcc.exe', 'C:/mingw64/bin/gcc.exe']) { if (fs.existsSync(pp)) cands.push(pp); } for (const c of cands) { try { const rr = spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 15000 }); if (rr.status === 0) return c; } catch { /* 次优 */ } } return null; })();
    // fixture 重置:每次引擎运行前调用(write/append 副作用确定性;d/sub 供 /** 深读与 /* 深路径越权)
    const mkFix4 = (rel) => {
      const base = path.join(cc4Dir, rel);
      fs.rmSync(base, { recursive: true, force: true });
      fs.mkdirSync(path.join(base, 'd', 'sub'), { recursive: true });
      fs.writeFileSync(path.join(base, 'a.txt'), 'hit-exact', 'utf8');
      fs.writeFileSync(path.join(base, 'd', 'a.txt'), 'b4-fs-fixture', 'utf8');
      fs.writeFileSync(path.join(base, 'd', 'x.txt'), 'hit-prefix', 'utf8');
      fs.writeFileSync(path.join(base, 'd', 'z.txt'), 'hit-child', 'utf8');
      fs.writeFileSync(path.join(base, 'd', 'sub', 'y.txt'), 'hit-deep', 'utf8');
      return base;
    };
    // C 腿编译+运行辅助:--emit-c 产物 → gcc → 以 cwd=fix 运行 .exe(reset 在运行前重置副作用)。
    // 无 gcc / 发射失败 → run=null(断言由 emit/标记位具名失败);gcc 编译失败 → run={code:'gcc-fail'}
    // (有编译器而产物不可编译 = 真失败,不跳过)。
    const ccRun4 = (f, base, outSub, fix, reset) => {
      const outDir = path.join(cc4Dir, outSub);
      const emit = runMing(['cc', f, '--emit-c', '--out', outDir]);
      const csrc = fs.existsSync(path.join(outDir, base + '.c')) ? fs.readFileSync(path.join(outDir, base + '.c'), 'utf8') : '';
      if (!det4 || emit.code !== 0 || !csrc) return { emit, csrc, run: null };
      const exe = path.join(outDir, base + '.exe');
      // v1.12.0:补 '-lm'(ming_float_str→floor,libm;Linux gcc 不自动链——CI 红转真因修复)
      // v1.14.0(ADR-025):win32 追加 '-lws2_32'(net 程序 ming_net_get 用 winsock2;非 net 程序旗标无害)
      const rc = spawnSync(det4, [path.join(outDir, base + '.c'), '-o', exe, '-lm', ...(process.platform === 'win32' ? ['-lws2_32'] : [])], { encoding: 'utf8', timeout: 60000 });
      if (rc.status !== 0) return { emit, csrc, run: { code: 'gcc-fail', stdout: '', stderr: (rc.stderr || '').split('\n')[0] } };
      if (reset) reset();
      const re = spawnSync(exe, [], { encoding: 'utf8', timeout: 30000, cwd: fix });
      return { emit, csrc, run: { code: re.status, stdout: re.stdout ?? '', stderr: re.stderr ?? '' } };
    };
    const first4 = (rr) => (rr ? String(rr.stderr || '').split('\n')[0] : '');
    const M3054_TAIL = ';提示:在 with fs(...) 声明中加入覆盖该路径的模式(精确 "f.ext"/目录前缀 "dir/"/显式通配 "dir/**"/直接子项 "dir/*")';

    // ---- v123.80:五内建 allow 路径——write/append/exists/is_dir/read_file 于 fs("d/") 下双引擎逐字节 ----
    {
      const f = w4('b4_five.ming', [
        'use std.fs;',
        '',
        'fn main() -> i64 with io, fs("d/") {',
        '    let w = std.fs.write_file("d/a.txt", "written by C");',
        '    let a = std.fs.append_file("d/a.txt", "+appended");',
        '    let e = std.fs.exists("d/a.txt");',
        '    let d = std.fs.is_dir("d/");',
        '    print(str(w.unwrap()));',
        '    print(str(a.unwrap()));',
        '    print(str(e));',
        '    print(str(d));',
        '    let r = std.fs.read_file("d/a.txt");',
        '    print(r.unwrap());',
        '    return 0;',
        '}']);
      const fix = mkFix4('fix80');
      const t = runMing(['run', f, '--tree'], { cwd: fix });
      const cr = ccRun4(f, 'b4_five', 'out80', fix, () => mkFix4('fix80'));
      check('v123.80:五内建 allow 路径(ADR-023 §2)——write/append/exists/is_dir/read_file 于 fs("d/") 下 C 腿编译运行 stdout 与 tree 引擎逐字节一致(双腿 exit 0;write/append 真实副作用,两腿运行前 fixture 重置;产物含 ming_fs_read_file/fs_auth_/ming_fs_authorize;无 gcc 优雅跳过)',
        cr.emit.code === 0 && cr.csrc.includes('ming_fs_read_file') && cr.csrc.includes('fs_auth_') && cr.csrc.includes('ming_fs_authorize')
        && t.code === 0 && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)),
        `emit=${cr.emit.code} t=${t.code}/${JSON.stringify(t.stdout.slice(0, 60))} run=${JSON.stringify(cr.run)} terr=${JSON.stringify((t.stderr || '').split('\n')[0])}`);
    }

    // ---- v123.81:越权 M3054——C 腿 stderr 首行与 tree 腿逐字相等 + 双引擎 exit 101 ----
    {
      const f = w4('b4_deny.ming', [
        'use std.fs;',
        '',
        'fn main() -> i64 with io, fs("d/") {',
        '    let r = std.fs.read_file("e/secret.txt");',
        '    let c = r.unwrap();',
        '    print(c);',
        '    return 0;',
        '}']);
      const fix = mkFix4('fix81');
      const t = runMing(['run', f, '--tree'], { cwd: fix });
      const cr = ccRun4(f, 'b4_deny', 'out81', fix);
      const tFirst = (t.stderr || '').split('\n')[0];
      const tail81 = ': error M3054[fs-path-denied]: fs 路径未授权: 函数 main 请求 "e/secret.txt",活跃授权集 [fs("d/")]' + M3054_TAIL;
      check('v123.81:越权 M3054(ADR-023 §2.3)——fs("d/") 下 read_file("e/secret.txt") C 腿 exit 101 且 stderr 首行与 tree 腿逐字相等(首行比对口径:函数 main 请求 "e/secret.txt"/活跃授权集 [fs("d/")]/四形态提示逐字);无 gcc 优雅跳过',
        t.code === 101 && (cr.run === null || (cr.run.code === 101 && first4(cr.run) === tFirst))
        && tFirst.endsWith(tail81),
        `t=${t.code}/${JSON.stringify(tFirst)} run=${JSON.stringify(cr.run)} cFirst=${JSON.stringify(cr.run ? first4(cr.run) : null)}`);
    }

    // ---- v123.82:裸 fs 零校准锚——裸 with fs(无参 = 无界授权)产物零检查零表 + 双引擎运行一致 ----
    {
      const f = w4('b4_bare.ming', [
        'use std.fs;',
        '',
        'fn main() -> i64 with io, fs {',
        '    let r = std.fs.read_file("d/a.txt");',
        '    print(r.unwrap());',
        '    return 0;',
        '}']);
      const fix = mkFix4('fix82');
      const t = runMing(['run', f, '--tree'], { cwd: fix });
      const cr = ccRun4(f, 'b4_bare', 'out82', fix, () => mkFix4('fix82'));
      check('v123.82:裸 fs 零校准锚(ADR-023 §2.3)——裸 with fs(无参 = 无界授权)程序 --emit-c exit 0,产物含 ming_fs_read_file 调用但不含 ming_fs_authorize 与 fs_auth_ 授权表(零检查零表);C 腿编译运行 exit 0 且 stdout 与 tree 引擎逐字节一致;无 gcc 优雅跳过',
        cr.emit.code === 0 && cr.csrc.includes('ming_fs_read_file')
        && !cr.csrc.includes('ming_fs_authorize') && !cr.csrc.includes('fs_auth_')
        && t.code === 0 && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)),
        `emit=${cr.emit.code} hasAuth=${cr.csrc.includes('ming_fs_authorize') || cr.csrc.includes('fs_auth_')} t=${t.code}/${JSON.stringify(t.stdout.slice(0, 40))} run=${JSON.stringify(cr.run)}`);
    }

    // ---- v123.83:Result 两路径——unwrap 正路径 + let _ 丢弃路径,双引擎一致(含写盘副作用字节) ----
    {
      const f = w4('b4_res.ming', [
        'use std.fs;',
        '',
        'fn main() -> i64 with io, fs("d/") {',
        '    let _ = std.fs.write_file("d/w.txt", "discard-ok");',
        '    let r = std.fs.read_file("d/w.txt");',
        '    print(r.unwrap());',
        '    return 0;',
        '}']);
      const fix = mkFix4('fix83');
      const t = runMing(['run', f, '--tree'], { cwd: fix });
      const wTree = fs.readFileSync(path.join(fix, 'd', 'w.txt'), 'utf8');
      const cr = ccRun4(f, 'b4_res', 'out83', fix, () => mkFix4('fix83'));
      const wC = cr.run ? fs.readFileSync(path.join(fix, 'd', 'w.txt'), 'utf8') : null;
      check('v123.83:Result 两路径(ADR-023 §2.5)——unwrap 正路径(read_file→unwrap→print)与 let _ 丢弃路径(write_file 结果绑定即弃,ming_res 值绑定后弃)双引擎 stdout 逐字节;write_file 真实写盘副作用两腿逐字节(d/w.txt == 语料字面量);无 gcc 优雅跳过',
        cr.emit.code === 0 && t.code === 0 && wTree === 'discard-ok'
        && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout && wC === 'discard-ok')),
        `emit=${cr.emit.code} t=${t.code}/${JSON.stringify(t.stdout.slice(0, 40))} wTree=${JSON.stringify(wTree)} wC=${JSON.stringify(wC)} run=${JSON.stringify(cr.run)}`);
    }

    // ---- v123.84:Untrusted[str] 穿透(可达面)——read_file 污载荷 unwrap→print 出向透传→write_file 内容槽污值写盘→回读 ----
    {
      const f = w4('b4_unstr.ming', [
        'use std.fs;',
        '',
        'fn main() -> i64 with io, fs("d/") {',
        '    let r1 = std.fs.read_file("d/a.txt");',
        '    let raw = r1.unwrap();',
        '    print(raw);',
        '    let _ = std.fs.write_file("d/b.txt", raw);',
        '    let r2 = std.fs.read_file("d/b.txt");',
        '    print(r2.unwrap());',
        '    return 0;',
        '}']);
      const fix = mkFix4('fix84');
      const t = runMing(['run', f, '--tree'], { cwd: fix });
      const bTree = fs.existsSync(path.join(fix, 'd', 'b.txt')) ? fs.readFileSync(path.join(fix, 'd', 'b.txt'), 'utf8') : null;
      const cr = ccRun4(f, 'b4_unstr', 'out84', fix, () => mkFix4('fix84'));
      const bC = cr.run ? fs.readFileSync(path.join(fix, 'd', 'b.txt'), 'utf8') : null;
      check('v123.84:Untrusted[str] 穿透·可达面(ADR-023 §2.4;登记:sanitize_cli_path 净化链在 C 腿暂不可表达——std.unstr 无 C 发射路径,见块头发现③)——read_file 的 Result[Untrusted[str],str] 载体 unwrap→print 出向透传→write_file 内容槽污值合法写盘→回读,双引擎 stdout 逐字节 + 污载荷写盘字节一致;Untrusted 运行时擦除 ≡ str(annoTarget 既有穿透);无 gcc 优雅跳过',
        cr.emit.code === 0 && t.code === 0 && bTree === 'b4-fs-fixture'
        && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout && bC === bTree)),
        `emit=${cr.emit.code} t=${t.code}/${JSON.stringify(t.stdout.slice(0, 50))} bTree=${JSON.stringify(bTree)} bC=${JSON.stringify(bC)} run=${JSON.stringify(cr.run)}`);
    }

    // ---- v123.85–88:模式矩阵等价抽查(ADR-023 §2.3 ming_fs_match ≡ interp fsPatternMatch)——
    //      四形态 × 命中/未命中:授权内命中读双引擎 stdout 一致;越权未命中读 M3054 双引擎同发
    //      (exit 101 + stderr 首行逐字相等)。等价性由双引擎行为一致体现,JS 侧不复刻匹配逻辑。
    {
      const matrix4 = [
        ['85', '精确 "a.txt"(命中/未命中)', 'a.txt', 'a.txt', 'b.txt'],
        ['86', '目录前缀 "d/"(命中/未命中)', 'd/', 'd/x.txt', 'e/x.txt'],
        ['87', '显式通配 "d/**"(深读命中/未命中)', 'd/**', 'd/sub/y.txt', 'other.txt'],
        ['88', '直接子项 "d/*"(直接子项命中/深路径未命中)', 'd/*', 'd/z.txt', 'd/sub/z.txt'],
      ];
      for (const [id, desc, pat, hit, miss] of matrix4) {
        const f = w4('b4_mat_' + id + '.ming', [
          'use std.fs;',
          '',
          'fn main() -> i64 with io, fs("' + pat + '") {',
          '    let r = std.fs.read_file("' + hit + '");',
          '    print(r.unwrap());',
          '    std.fs.read_file("' + miss + '");',
          '    return 0;',
          '}']);
        const fix = mkFix4('fixmat_' + id);
        const t = runMing(['run', f, '--tree'], { cwd: fix });
        const cr = ccRun4(f, 'b4_mat_' + id, 'outmat_' + id, fix, () => mkFix4('fixmat_' + id));
        const tFirst = (t.stderr || '').split('\n')[0];
        const tailM = ': error M3054[fs-path-denied]: fs 路径未授权: 函数 main 请求 "' + miss + '",活跃授权集 [fs("' + pat + '")]' + M3054_TAIL;
        check('v123.' + id + ':模式矩阵等价·' + desc + '(ming_fs_match ≡ interp fsPatternMatch)——授权内 ' + hit + ' 命中读双引擎 stdout 逐字节;越权 ' + miss + ' → M3054 双引擎同发(exit 101 + stderr 首行逐字相等,含请求路径/活跃授权集 [fs("' + pat + '")]/四形态提示);等价性由双引擎行为一致体现;无 gcc 优雅跳过',
          t.code === 101 && (cr.run === null || (cr.run.code === 101 && cr.run.stdout === t.stdout && first4(cr.run) === tFirst))
          && tFirst.endsWith(tailM),
          `t=${t.code}/${JSON.stringify(tFirst)} run=${JSON.stringify(cr.run)} cFirst=${JSON.stringify(cr.run ? first4(cr.run) : null)}`);
      }
    }

    // ---- v123.89:(P2-3a 重校准)is_dir/exists 目录自匹配 —— 原断言"d" 在 fs("d/") 下 M3054
    //      锁定的是字面前缀旧语义;P2-3a 词法规范化后目录模式 `dir/` 含目录自身(安全放宽,见 §164、
    //      GUIDE §14.3、stability §4.2 安全修复例外登记)——is_dir("d")/exists("d") 授权读命中
    //      后 exit 0,stdout 双腿逐字节一致;实测检查双引擎(含 C)同为新语义 ----
    {
      const fIs = w4('b4_self_isdir.ming', [
        'use std.fs;',
        '',
        'fn main() -> i64 with io, fs("d/") {',
        '    let r = std.fs.read_file("d/a.txt");',
        '    print(r.unwrap());',
        '    let b = std.fs.is_dir("d");',
        '    print(str(b));',
        '    return 0;',
        '}']);
      const fEx = w4('b4_self_exists.ming', [
        'use std.fs;',
        '',
        'fn main() -> i64 with io, fs("d/") {',
        '    let r = std.fs.read_file("d/a.txt");',
        '    print(r.unwrap());',
        '    let b = std.fs.exists("d");',
        '    print(str(b));',
        '    return 0;',
        '}']);
      const fix = mkFix4('fix89');
      const tIs = runMing(['run', fIs, '--tree'], { cwd: fix });
      const tEx = runMing(['run', fEx, '--tree'], { cwd: fix });
      const crIs = ccRun4(fIs, 'b4_self_isdir', 'out89a', fix, () => mkFix4('fix89'));
      const crEx = ccRun4(fEx, 'b4_self_exists', 'out89b', fix, () => mkFix4('fix89'));
      check('v123.89:(P2-3a 重校准)目录自匹配——fs("d/") 下 is_dir("d")/exists("d") 由旧 M3054 改为允许(词法规范化后 dir/ 含自身;零校准审计:P2-3a 安全修复例外登记,行为变化显式);授权读命中 stdout 双腿逐字节一致,exit 0;无 gcc 优雅跳过',
        tIs.code === 0 && tEx.code === 0
        && tIs.stdout === 'b4-fs-fixture\ntrue\n' && tEx.stdout === tIs.stdout
        && (crIs.run === null || (crIs.run.code === 0 && crIs.run.stdout === tIs.stdout))
        && (crEx.run === null || (crEx.run.code === 0 && crEx.run.stdout === tEx.stdout)),
        `tIs=${tIs.code}/${JSON.stringify(tIs.stdout)}/${JSON.stringify((tIs.stderr || '').split('\n')[0])} tEx=${tEx.code}/${JSON.stringify(tEx.stdout)} runIs=${JSON.stringify(crIs.run)} runEx=${JSON.stringify(crEx.run)}`);
    }

    // ---- v123.90:ming cc 默认模式(发射+编译+运行一体)冒烟——产物 ming-cc-out/<名>.c+.exe 于调用
    //      cwd,exe 以调用 cwd 运行(bin/ming.js spawnSync stdio inherit),stdout 与 tree 引擎一致 ----
    {
      const f = w4('b4_default.ming', [
        'use std.fs;',
        '',
        'fn main() -> i64 with io, fs("d/") {',
        '    let r = std.fs.read_file("d/a.txt");',
        '    print(r.unwrap());',
        '    return 0;',
        '}']);
      const mkFix90 = () => {
        const d90 = path.join(cc4Dir, 'd');
        fs.rmSync(d90, { recursive: true, force: true });
        fs.mkdirSync(d90, { recursive: true });
        fs.writeFileSync(path.join(d90, 'a.txt'), 'b4-fs-fixture', 'utf8');
      };
      mkFix90();
      const t = runMing(['run', f, '--tree'], { cwd: cc4Dir });
      let c90 = null;
      if (det4) {
        const cc = runMing(['cc', f], { cwd: cc4Dir });
        // v1.12.0 联调批:exe 命名与 bin/ming.js 单一事实同源——平台条件式后缀(win32 才
        // .exe;Linux 产物为裸名,硬编码 .exe 曾使 existsSync 失败走 else 分支 → 空输出假失败)
        const exe = path.join(cc4Dir, 'ming-cc-out', 'b4_default' + (process.platform === 'win32' ? '.exe' : ''));
        if (cc.code === 0 && fs.existsSync(exe)) {
          mkFix90();
          const re = spawnSync(exe, [], { encoding: 'utf8', timeout: 30000, cwd: cc4Dir });
          c90 = { code: re.status, stdout: re.stdout ?? '' };
        } else {
          c90 = { code: cc.code, stdout: '' };
        }
      }
      check('v123.90:ming cc 默认模式冒烟(发射+编译+运行一体)——exit 0 且可执行产物 ming-cc-out/<名>.exe 输出与 tree 引擎逐字节一致(exe 以调用 cwd 运行,fixture 置于 cc4Dir/d;.exe 后缀执行);无 gcc 优雅跳过',
        t.code === 0 && (c90 === null || (c90.code === 0 && c90.stdout === t.stdout)),
        `t=${t.code}/${JSON.stringify(t.stdout.slice(0, 40))} c90=${JSON.stringify(c90)}`);
    }

    // ---- v123.91–92:架构师联调批修复回归(测试 agent RED FLAG #1/#2,src/cbackend.js)----
    // #1 = 方法 base 物化白名单补 rstr/rbool:一点式方法链 std.fs.read_file(..).unwrap()(Call 型
    //      Result 接收者)此前发射 ming_res_s_unwrap(null,..) gcc 不可编译;#2 = ming_fs_read_file
    //      是 fsRuntime 唯一 ming_res_s 引用者,自 fsRuntime 按 usesFsRead 拆出单独门控——不含
    //      read_file 的 fs 程序(write-only)此前产物引用 ming_res_s 但 typedef 缺失不可编译。
    // ---- v123.91:一点式方法链——read_file(..).unwrap() 直接作 print 实参 ----
    {
      const f = w4('b4_oneshot.ming', [
        'use std.fs;',
        '',
        'fn main() -> i64 with io, fs("d/") {',
        '    print(std.fs.read_file("d/a.txt").unwrap());',
        '    return 0;',
        '}']);
      const fix = mkFix4('fix91');
      const t = runMing(['run', f, '--tree'], { cwd: fix });
      const cr = ccRun4(f, 'b4_oneshot', 'out91', fix, () => mkFix4('fix91'));
      check('v123.91:一点式方法链(RED FLAG #1 回归)——read_file(..).unwrap() 直接作实参:C 产物无 null base(_unwrap(null) 禁现)、gcc 编译运行 stdout 与 tree 逐字节一致;无 gcc 优雅跳过',
        t.code === 0 && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)) && !cr.csrc.includes('_unwrap(null'),
        `t=${t.code}/${JSON.stringify(t.stdout.slice(0, 40))} run=${JSON.stringify(cr.run)} nullBase=${cr.csrc.includes('_unwrap(null')}`);
    }
    // ---- v123.92:write-only 程序载体门(RED FLAG #2 回归)——无 read_file 的 fs 程序可编译 ----
    {
      const f = w4('b4_writeonly.ming', [
        'use std.fs;',
        '',
        'fn main() -> i64 with io, fs("d/") {',
        '    let w = std.fs.write_file("d/c.txt", "wo");',
        '    print(str(w.unwrap()));',
        '    return 0;',
        '}']);
      const fix = mkFix4('fix92');
      const t = runMing(['run', f, '--tree'], { cwd: fix });
      const cr = ccRun4(f, 'b4_writeonly', 'out92', fix, () => mkFix4('fix92'));
      check('v123.92:write-only 程序载体门(RED FLAG #2 回归)——产物不虚设 ming_fs_read_file(唯一 ming_res_s 引用者,usesFsRead 门控)、gcc 编译运行 stdout 与 tree 逐字节一致(unwrap 走既有 ming_res 面);无 gcc 优雅跳过',
        t.code === 0 && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)) && !cr.csrc.includes('static ming_res_s ming_fs_read_file'),
        `t=${t.code}/${JSON.stringify(t.stdout.slice(0, 40))} run=${JSON.stringify(cr.run)} deadRead=${cr.csrc.includes('static ming_res_s ming_fs_read_file')}`);
    }

    // ---- v123.93–96:独立审查修复回归(B1/M2/M1;架构师联调批二轮)----
    // B1 = rbool unwrap_err 专用助手 ming_res_b_unwrap_err——此前复用 ri64 助手对 Ok 载荷
    //      %lld 打印("Ok(1)"),tree/VM 走 displayStr bool 口径("Ok(true)"),M4006 首行
    //      三引擎分歧(硬规则 1;实测复现)。M2 = Err 构造补 rbool 载体(CTYPE.rbool 本就是
    //      ming_res)——此前缺省恒 ri64 使 `let r: Result[bool,str] = Err("x")` check 绿但
    //      cc 以"返回类型不符"具名拒绝(承诺面 Result[bool,str] 载体失真)。M1 = checker
    //      纯 scheme-only 声明登记空 host 集 [](option ②,与 exec(allow = []) 空集先例同构)
    //      ——此前 effectParams 无 'net' 键被包含判定误读为"调用方裸 = 无界"(check 绿/
    //      运行时恒拒反向失准;运行时 netAuthOfEffects 本就产出空集全拒,实测 M3056
    //      活跃授权集 [] fail-closed)。
    // ---- v123.93:B1——rbool unwrap_err-on-Ok 的 M4006 首行三引擎对齐 ----
    {
      const f = w4('b4_rbe.ming', [
        'use std.fs;',
        '',
        'fn main() -> i64 with io, fs("d/") {',
        '    let w = fs.write_file("d/e.txt", "x");',
        '    print(w.unwrap_err());',
        '    return 0;',
        '}']);
      const fix = mkFix4('fix93');
      const t = runMing(['run', f, '--tree'], { cwd: fix });
      const cr = ccRun4(f, 'b4_rbe', 'out93', fix, () => mkFix4('fix93'));
      check('v123.93:B1 回归(审查)——write_file 成功后 unwrap_err:M4006 首行 "对 Ok(true) 调用 unwrap_err()"(bool 口径,非 ri64 的 Ok(1))双引擎 stderr 首行逐字相等 + 双 exit 101;无 gcc 优雅跳过',
        t.code === 101 && first4(t).includes('对 Ok(true) 调用 unwrap_err()') && (cr.run === null || (cr.run.code === 101 && first4(cr.run) === first4(t))),
        `t=${t.code}/${JSON.stringify(first4(t))} run=${JSON.stringify(cr.run ? { code: cr.run.code, e: first4(cr.run) } : null)}`);
    }
    // ---- v123.94:M2——Result[bool,str] 的 Err 构造(cc 曾具名拒绝"返回类型不符") ----
    {
      const f = w4('b4_rbe2.ming', [
        'use std.fs;',
        'use std.str;',
        '',
        'fn main() -> i64 with io, fs("d/") {',
        '    let r: Result[bool, str] = Err("nope");',
        '    print(r.unwrap_err());',
        '    return 0;',
        '}']);
      const fix = mkFix4('fix94');
      const t = runMing(['run', f, '--tree'], { cwd: fix });
      const cr = ccRun4(f, 'b4_rbe2', 'out94', fix, () => mkFix4('fix94'));
      check('v123.94:M2 回归(审查)——let r: Result[bool,str] = Err("nope") check 绿且 cc 真实发射(exit 0 非"返回类型不符"拒绝)、gcc 编译运行 stdout "nope" 与 tree 逐字节一致;无 gcc 优雅跳过',
        t.code === 0 && t.stdout === 'nope\n' && (cr.run === null || (cr.emit.code === 0 && cr.run.code === 0 && cr.run.stdout === t.stdout)),
        `t=${t.code}/${JSON.stringify(t.stdout)} emit=${cr.emit.code} run=${JSON.stringify(cr.run)}`);
    }
    // ---- v123.95:M1 运行时面——纯 scheme-only main = 空 host 集(全拒,M3056 fail-closed) ----
    {
      const f = w4('b4_schonly.ming', [
        'fn main() with io, net(scheme = "https") {',
        '    let r = std.net.http_get("http://x.com/a");',
        '    print(str(r.is_err()));',
        '}']);
      const chk = codes123(f);
      const t = runMing(['run', f, '--tree'], { cwd: cc4Dir });
      check('v123.95:M1 运行时回归(审查)——纯 scheme-only 声明:check exit 0(空 host 集 = 合法全拒形态,exec(allow = []) 先例同构)且运行 M3056 连接前 panic exit 101,消息含活跃授权集 [](空集)与活跃 scheme 授权集(门在连接前,不真连网络)',
        chk.r.code === 0 && t.code === 101 && (t.stderr || '').includes('M3056') && (t.stderr || '').includes('活跃授权集 []') && (t.stderr || '').includes('活跃 scheme 授权集 [net(scheme = "https")]'),
        `chk=${chk.r.code}/${JSON.stringify(chk.r.stderr || '')} t=${t.code}/${JSON.stringify((t.stderr || '').split('\n')[0])}`);
    }
    // ---- v123.96:M1 静态面——scheme-only 包含判定双形态(双域拒绝/vacuous 通过) ----
    {
      const fDeny = w4('b4_so_deny.ming', [
        'fn probe() -> bool with net(host = "a.com") { return true; }',
        '',
        'fn main() -> i64 with io, net(scheme = "https") {',
        '    print(str(probe()));',
        '    return 0;',
        '}']);
      const fVac = w4('b4_so_vac.ming', [
        'fn probe() -> bool with net(scheme = "https") { return true; }',
        '',
        'fn main() -> i64 with io, net(host = "a.com", scheme = "https") {',
        '    print(str(probe()));',
        '    return 0;',
        '}']);
      const deny = codes123(fDeny);
      const vac = codes123(fVac);
      const vacRun = runMing(['run', fVac, '--tree'], { cwd: cc4Dir });
      check('v123.96:M1 静态回归(审查)——scheme-only 调用方 + host 被调方 → M3055 双域具名(host 消息含"仅授予 net()"空集显示 + scheme 域不可覆盖)恰 2 条;host+scheme 调用方 + scheme-only 被调方 → 空 host 集 vacuous 覆盖 check exit 0 零诊断且运行输出 true(三面一致:check/运行时/wire)',
        deny.r.code === 1 && mOf(deny.ds, 'M3055').length === 2 && msgOf(deny.ds, 'M3055').includes('仅授予 net()')
        && vac.r.code === 0 && mOf(vac.ds, 'M3055').length === 0 && vacRun.code === 0 && vacRun.stdout === 'true\n',
        `deny=${deny.r.code}/${JSON.stringify(msgOf(deny.ds, 'M3055'))} vac=${vac.r.code}/${mOf(vac.ds, 'M3055').length} run=${vacRun.code}/${JSON.stringify(vacRun.stdout)}`);
    }

    // ===================== v1.13.0 batch 5:C 腿 fs 载体批运行面(ADR-024 §3)=====================
    //   承 batch 4 运行面(同一 cc4Dir/w4/mkFix4/ccRun4/det4/first4 辅助):11 内建全量发射。
    //   载体面:write_bytes/append_bytes 实参 Vec[u8](ming_vec 复用,VecLit[u8] 无后缀字面量
    //   自然容纳)/read_bytes(+_range) → Result[Untrusted[Vec[u8]],str](擦除 ≡ Vec[u8],元素读
    //   i64 拓宽)/list_dir → Result[Vec[Untrusted[str]],str](新 ming_vecs;MVP 消费 = len/
    //   is_empty/下标读 + unwrap/print 透传)。copy_file/rename 双路径位 = 两次 authorize 前置
    //   (源、目标,实参源码序——恰一路径越权时 M3054 首行与 interp 逐字;双越权 interp 收集
    //   两路径单次抛出,C 首条即 panic——差异如实登记,ADR-024 §2.3)。fixture 每腿运行前重置;
    //   目录序不确定性规避:单条目精确断言 + 多条目仅 len 相等。Err 载荷 Node 形态尽力对齐不
    //   承诺逐字;interp 自产确定消息(负参/8MB len/start 越界)逐字复刻。
    {
      // fixture 重置:每腿运行前调用(write/append/mkdir/rm 有真实文件系统副作用)
      const mkFix5 = (rel) => {
        const base = path.join(cc4Dir, rel);
        fs.rmSync(base, { recursive: true, force: true });
        fs.mkdirSync(path.join(base, 'd'), { recursive: true });
        fs.mkdirSync(path.join(base, 'one'), { recursive: true });
        fs.mkdirSync(path.join(base, 'empty'), { recursive: true });
        fs.mkdirSync(path.join(base, 'multi'), { recursive: true });
        fs.mkdirSync(path.join(base, 'nest', 'inner'), { recursive: true });
        fs.writeFileSync(path.join(base, 'd', 'a.txt'), 'b5-anchor', 'utf8');
        fs.writeFileSync(path.join(base, 'one', 'only.txt'), 'only-entry', 'utf8');
        fs.writeFileSync(path.join(base, 'multi', 'a.txt'), 'a', 'utf8');
        fs.writeFileSync(path.join(base, 'multi', 'b.txt'), 'b', 'utf8');
        fs.writeFileSync(path.join(base, 'multi', 'c.txt'), 'c', 'utf8');
        fs.writeFileSync(path.join(base, 'nest', 'inner', 'x.txt'), 'deep', 'utf8');
        return base;
      };
      const m3054Tail = (req, pats) => ': error M3054[fs-path-denied]: fs 路径未授权: 函数 main 请求 "' + req + '",活跃授权集 [' + pats + ']' + M3054_TAIL;

      // ---- v123.97:bytes 回环——write_bytes(VecLit[u8])→read_bytes→len/元素读→回写→read_file 逐字节 ----
      {
        const f = w4('b5_round.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("d/") {',
          '    let w = std.fs.write_bytes("d/raw.bin", [77, 105, 110, 103, 33]);',
          '    print(str(w.unwrap()));',
          '    let r = std.fs.read_bytes("d/raw.bin");',
          '    let v = r.unwrap();',
          '    print(str(v.len()));',
          '    let b0 = v[0];',
          '    if b0 == 77 { print("first-m"); }',
          '    let b4 = v[4];',
          '    if b4 == 33 { print("last-bang"); }',
          '    let g = v.get(1);',
          '    print(str(g.is_some()));',
          '    if g.unwrap() == 105 { print("mid-i"); }',
          '    let _ = std.fs.write_bytes("d/copy.bin", v);',
          '    let t = std.fs.read_file("d/copy.bin");',
          '    print(t.unwrap());',
          '    return 0;',
          '}']);
        const fix = mkFix5('fix97');
        const t = runMing(['run', f, '--tree'], { cwd: fix });
        const rawTree = fs.existsSync(path.join(fix, 'd', 'copy.bin')) ? fs.readFileSync(path.join(fix, 'd', 'copy.bin')).toString('latin1') : null;
        const cr = ccRun4(f, 'b5_round', 'out97', fix, () => mkFix5('fix97'));
        const rawC = cr.run ? fs.readFileSync(path.join(fix, 'd', 'copy.bin')).toString('latin1') : null;
        check('v123.97:bytes 回环(ADR-024 §2.1)——write_bytes(VecLit[u8] 无后缀字面量 ≡ ming_vec)→read_bytes→len=5/首尾元素读(get Option 形态)/Untrusted[Vec[u8]] 出向透传回写→read_file 打印:双引擎 stdout 逐字节 + 回写文件字节逐字节("Ming!");载体 ming_fs_write_bytes/ming_fs_read_bytes 发射;无 gcc 优雅跳过',
          cr.emit.code === 0 && cr.csrc.includes('ming_fs_write_bytes') && cr.csrc.includes('ming_fs_read_bytes')
          && t.code === 0 && t.stdout === 'true\n5\nfirst-m\nlast-bang\ntrue\nmid-i\nMing!\n' && rawTree === 'Ming!'
          && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout && rawC === rawTree)),
          `emit=${cr.emit.code} t=${t.code}/${JSON.stringify(t.stdout.slice(0, 60))} rawTree=${JSON.stringify(rawTree)} rawC=${JSON.stringify(rawC)} run=${JSON.stringify(cr.run)} terr=${JSON.stringify((t.stderr || '').split('\n')[0])}`);
      }

      // ---- v123.98:read_bytes_range——短读/len=0/负参 Err 逐字/8MB len 形态/start 越界/缺文件 Err 形态 ----
      {
        const f = w4('b5_range.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("d/") {',
          '    let s = std.fs.read_bytes_range("d/a.txt", 2, 100);',
          '    let sv = s.unwrap();',
          '    print(str(sv.len()));',
          '    let b0 = sv[0];',
          '    if b0 == 45 { print("b2-dash"); }',
          '    let z = std.fs.read_bytes_range("d/a.txt", 0, 0);',
          '    print(str(z.unwrap().len()));',
          '    let sh = std.fs.read_bytes_range("d/a.txt", 3, 100);',
          '    let shv = sh.unwrap();',
          '    print(str(shv.len()));',
          '    let a0 = shv[3];',
          '    if a0 == 104 { print("b3-h"); }',
          '    let n1 = std.fs.read_bytes_range("d/a.txt", -1, 10);',
          '    print(n1.unwrap_err());',
          '    let n2 = std.fs.read_bytes_range("d/a.txt", 0, -5);',
          '    print(n2.unwrap_err());',
          '    let big = std.fs.read_bytes_range("d/a.txt", 0, 8388609);',
          '    print(str(big.is_err()));',
          '    print(big.unwrap_err());',
          '    let miss = std.fs.read_bytes("d/nope.bin");',
          '    print(str(miss.is_err()));',
          '    let oob = std.fs.read_bytes_range("d/a.txt", 100, 10);',
          '    print(str(oob.is_err()));',
          '    print(oob.unwrap_err());',
          '    return 0;',
          '}']);
        const fix = mkFix5('fix98');
        const t = runMing(['run', f, '--tree'], { cwd: fix });
        const cr = ccRun4(f, 'b5_range', 'out98', fix, () => mkFix5('fix98'));
        check('v123.98:read_bytes_range(ADR-009 §2.1 边界顺序,C 腿镜像)——range(2,100)→"-anchor" 7 字节 + 首元素 45(短读合法)/len=0 Ok 空/range(3,100)→"anchor" 6 字节 + 第 4 元素 104(短读合法)/负参双 Err 消息逐字("start/len 不能为负: -1/10" 与 "0/-5")/8MB 形态(len = 8388609 → Err 消息逐字,不建大文件)/缺文件 read_bytes Err 形态/start 越界 Err 消息逐字("100 >= 9");双引擎 stdout 逐字节;无 gcc 优雅跳过',
          cr.emit.code === 0 && t.code === 0
          && t.stdout === '7\nb2-dash\n0\n6\nb3-h\nread_bytes_range: start/len 不能为负: -1/10\nread_bytes_range: start/len 不能为负: 0/-5\ntrue\nread_bytes_range: 单次读取上限 8MB(len = 8388609)\ntrue\ntrue\nread_bytes_range: start 超出文件大小: 100 >= 9\n'
          && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)),
          `emit=${cr.emit.code} t=${t.code}/${JSON.stringify(t.stdout.slice(0, 120))} run=${JSON.stringify(cr.run)} terr=${JSON.stringify((t.stderr || '').split('\n')[0])}`);
      }

      // ---- v123.99:write_bytes + append_bytes 串接(覆盖写 + 追加,经 read_file 通道逐字节) ----
      {
        const f = w4('b5_wapp.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("d/") {',
          '    let w = std.fs.write_bytes("d/app.bin", [65, 66]);',
          '    print(str(w.unwrap()));',
          '    let a = std.fs.append_bytes("d/app.bin", [67, 68]);',
          '    print(str(a.unwrap()));',
          '    let t = std.fs.read_file("d/app.bin");',
          '    print(t.unwrap());',
          '    return 0;',
          '}']);
        const fix = mkFix5('fix99');
        const t = runMing(['run', f, '--tree'], { cwd: fix });
        const cr = ccRun4(f, 'b5_wapp', 'out99', fix, () => mkFix5('fix99'));
        check('v123.99:write_bytes/append_bytes 串接(ADR-024 §1)——覆盖写 [65,66] + 追加 [67,68] → read_file 通道逐字节 "ABCD"(append "ab" 缺省创建/覆盖 "wb" 截断);双引擎 stdout 逐字节 + 磁盘字节一致;无 gcc 优雅跳过',
          cr.emit.code === 0 && cr.csrc.includes('ming_fs_append_bytes')
          && t.code === 0 && t.stdout === 'true\ntrue\nABCD\n'
          && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout && fs.readFileSync(path.join(fix, 'd', 'app.bin')).toString('latin1') === 'ABCD')),
          `emit=${cr.emit.code} t=${t.code}/${JSON.stringify(t.stdout.slice(0, 40))} run=${JSON.stringify(cr.run)} terr=${JSON.stringify((t.stderr || '').split('\n')[0])}`);
      }

      // ---- v123.100:list_dir 单条目精确 + 空目录 len==0 + 缺目录 Err 形态(目录序规避:单条目) ----
      {
        const f = w4('b5_list1.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("one/"), fs("empty/") {',
          '    let one = std.fs.list_dir("one/").unwrap();',
          '    print(str(one.len()));',
          '    print(one[0]);',
          '    print(str(std.fs.list_dir("empty/").unwrap().len()));',
          '    let miss = std.fs.list_dir("one/nope-dir");',
          '    print(str(miss.is_err()));',
          '    return 0;',
          '}']);
        const fix = mkFix5('fix100');
        const t = runMing(['run', f, '--tree'], { cwd: fix });
        const cr = ccRun4(f, 'b5_list1', 'out100', fix, () => mkFix5('fix100'));
        check('v123.100:list_dir 单条目 + 空目录(ADR-024 §2.2)——单条目目录 len==1 且 at(0) 精确 "only.txt"(目录序确定性语料)、空目录 len==0、缺目录 Err 形态(is_err);ming_vecs/ming_res_vs 载体发射;Untrusted[str] 元素经下标读→print 透传;双引擎 stdout 逐字节;无 gcc 优雅跳过',
          cr.emit.code === 0 && cr.csrc.includes('ming_fs_list_dir') && cr.csrc.includes('ming_vecs') && cr.csrc.includes('ming_res_vs')
          && t.code === 0 && t.stdout === '1\nonly.txt\n0\ntrue\n'
          && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)),
          `emit=${cr.emit.code} t=${t.code}/${JSON.stringify(t.stdout.slice(0, 40))} run=${JSON.stringify(cr.run)} terr=${JSON.stringify((t.stderr || '').split('\n')[0])}`);
      }

      // ---- v123.101:list_dir 多条目 len 相等(目录序不确定性:仅断言计数,不断言元素/顺序) ----
      {
        const f = w4('b5_listn.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("multi/") {',
          '    let l = std.fs.list_dir("multi/").unwrap();',
          '    print(str(l.len()));',
          '    return 0;',
          '}']);
        const fix = mkFix5('fix101');
        const t = runMing(['run', f, '--tree'], { cwd: fix });
        const cr = ccRun4(f, 'b5_listn', 'out101', fix, () => mkFix5('fix101'));
        check('v123.101:list_dir 多条目(目录序不确定性如实登记:Node readdirSync 与 C readdir 枚举 API 不同,顺序不承诺)——三文件目录 len==3 双引擎相等(仅计数断言);无 gcc 优雅跳过',
          cr.emit.code === 0 && t.code === 0 && t.stdout === '3\n'
          && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)),
          `emit=${cr.emit.code} t=${t.code}/${JSON.stringify(t.stdout.slice(0, 20))} run=${JSON.stringify(cr.run)} terr=${JSON.stringify((t.stderr || '').split('\n')[0])}`);
      }

      // ---- v123.102:make_dir 副作用链(含父级递归 + exists/is_dir 前后翻转 + 已存在目录容忍) ----
      {
        const f = w4('b5_mkdir.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("nd/") {',
          '    print(str(std.fs.exists("nd/sub")));',
          '    let m = std.fs.make_dir("nd/sub");',
          '    print(str(m.unwrap()));',
          '    print(str(std.fs.exists("nd/sub")));',
          '    print(str(std.fs.is_dir("nd/sub")));',
          '    let again = std.fs.make_dir("nd/sub");',
          '    print(str(again.unwrap()));',
          '    return 0;',
          '}']);
        const fix = mkFix5('fix102');
        const t = runMing(['run', f, '--tree'], { cwd: fix });
        const cr = ccRun4(f, 'b5_mkdir', 'out102', fix, () => mkFix5('fix102'));
        check('v123.102:make_dir 副作用链(ADR-024 §1)——exists 前置 false → make_dir("nd/sub")(含父级,Node mkdirSync recursive 语义)→ exists/is_dir 翻转 true → 重复 make_dir 已存在目录容忍 Ok(对齐 recursive 语义);双引擎 stdout 逐字节(false,true,true,true,true);无 gcc 优雅跳过',
          cr.emit.code === 0 && cr.csrc.includes('ming_fs_make_dir')
          && t.code === 0 && t.stdout === 'false\ntrue\ntrue\ntrue\ntrue\n'
          && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)),
          `emit=${cr.emit.code} t=${t.code}/${JSON.stringify(t.stdout.slice(0, 40))} run=${JSON.stringify(cr.run)} terr=${JSON.stringify((t.stderr || '').split('\n')[0])}`);
      }

      // ---- v123.103:remove_dir 两态(空目录 Ok / 非空 Err——Err 消息平台形态不承诺,只断言形状) ----
      {
        const f = w4('b5_rmdir.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("empty/"), fs("nest/") {',
          '    let ok = std.fs.remove_dir("empty/");',
          '    print(str(ok.unwrap()));',
          '    let busy = std.fs.remove_dir("nest/");',
          '    print(str(busy.is_err()));',
          '    print(str(std.fs.exists("empty/")));',
          '    return 0;',
          '}']);
        const fix = mkFix5('fix103');
        const t = runMing(['run', f, '--tree'], { cwd: fix });
        const cr = ccRun4(f, 'b5_rmdir', 'out103', fix, () => mkFix5('fix103'));
        check('v123.103:remove_dir 两态(ADR-024 §1;非递归)——空目录 Ok true + exists 翻转 false、非空目录(nest/inner/x.txt)Err 形态 true(rmdirSync recursive:false 同语义;Err 消息平台形态——win32 EACCES/POSIX ENOTEMPTY,只断言 is_err 不承诺文本);双引擎 stdout 逐字节(true,true,false);无 gcc 优雅跳过',
          cr.emit.code === 0 && cr.csrc.includes('ming_fs_remove_dir')
          && t.code === 0 && t.stdout === 'true\ntrue\nfalse\n'
          && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)),
          `emit=${cr.emit.code} t=${t.code}/${JSON.stringify(t.stdout.slice(0, 30))} run=${JSON.stringify(cr.run)} terr=${JSON.stringify((t.stderr || '').split('\n')[0])}`);
      }

      // ---- v123.104:remove_dir_recursive 嵌套树清空 + force 不存在 = Ok ----
      {
        const f = w4('b5_rmrf.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("nest/") {',
          '    let rr = std.fs.remove_dir_recursive("nest/");',
          '    print(str(rr.unwrap()));',
          '    print(str(std.fs.exists("nest/")));',
          '    print(str(std.fs.is_dir("nest/")));',
          '    let ghost = std.fs.remove_dir_recursive("nest/ghost");',
          '    print(str(ghost.unwrap()));',
          '    return 0;',
          '}']);
        const fix = mkFix5('fix104');
        const t = runMing(['run', f, '--tree'], { cwd: fix });
        const cr = ccRun4(f, 'b5_rmrf', 'out104', fix, () => mkFix5('fix104'));
        check('v123.104:remove_dir_recursive(ADR-024 §1)——嵌套树(nest/inner/x.txt)整树清空 Ok + exists/is_dir 双翻转 false + force 语义(不存在路径 → Ok,rmSync force:true 同语义);双引擎 stdout 逐字节(true,false,false,true);无 gcc 优雅跳过',
          cr.emit.code === 0 && cr.csrc.includes('ming_fs_remove_dir_recursive')
          && t.code === 0 && t.stdout === 'true\nfalse\nfalse\ntrue\n'
          && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)),
          `emit=${cr.emit.code} t=${t.code}/${JSON.stringify(t.stdout.slice(0, 30))} run=${JSON.stringify(cr.run)} terr=${JSON.stringify((t.stderr || '').split('\n')[0])}`);
      }

      // ---- v123.105:remove_file 副作用链(写→删→exists 翻转) ----
      {
        const f = w4('b5_rmfile.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("d/") {',
          '    let w = std.fs.write_bytes("d/gone.bin", [1, 2, 3]);',
          '    print(str(w.unwrap()));',
          '    print(str(std.fs.exists("d/gone.bin")));',
          '    let rf = std.fs.remove_file("d/gone.bin");',
          '    print(str(rf.unwrap()));',
          '    print(str(std.fs.exists("d/gone.bin")));',
          '    return 0;',
          '}']);
        const fix = mkFix5('fix105');
        const t = runMing(['run', f, '--tree'], { cwd: fix });
        const cr = ccRun4(f, 'b5_rmfile', 'out105', fix, () => mkFix5('fix105'));
        check('v123.105:remove_file 副作用链(ADR-024 §1)——write_bytes 创建 → exists true → remove_file Ok → exists false(unlinkSync 同语义);双引擎 stdout 逐字节(true,true,true,false);无 gcc 优雅跳过',
          cr.emit.code === 0 && cr.csrc.includes('ming_fs_remove_file')
          && t.code === 0 && t.stdout === 'true\ntrue\ntrue\nfalse\n'
          && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)),
          `emit=${cr.emit.code} t=${t.code}/${JSON.stringify(t.stdout.slice(0, 30))} run=${JSON.stringify(cr.run)} terr=${JSON.stringify((t.stderr || '').split('\n')[0])}`);
      }

      // ---- v123.106:copy_file 授权内(双路径位两 authorize 皆过;磁盘字节一致) ----
      {
        const f = w4('b5_copy.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("d/") {',
          '    let cp = std.fs.copy_file("d/a.txt", "d/copy.txt");',
          '    print(str(cp.unwrap()));',
          '    let t = std.fs.read_file("d/copy.txt");',
          '    print(t.unwrap());',
          '    return 0;',
          '}']);
        const fix = mkFix5('fix106');
        const t = runMing(['run', f, '--tree'], { cwd: fix });
        const cr = ccRun4(f, 'b5_copy', 'out106', fix, () => mkFix5('fix106'));
        check('v123.106:copy_file 授权内(ADR-024 §1 双路径位)——fs("d/") 覆盖源与目标两路径位 → Ok true + read_file 通道内容逐字节("b5-anchor");双引擎 stdout 逐字节 + 磁盘字节一致;无 gcc 优雅跳过',
          cr.emit.code === 0 && cr.csrc.includes('ming_fs_copy_file')
          && t.code === 0 && t.stdout === 'true\nb5-anchor\n'
          && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout && fs.readFileSync(path.join(fix, 'd', 'copy.txt')).toString('latin1') === 'b5-anchor')),
          `emit=${cr.emit.code} t=${t.code}/${JSON.stringify(t.stdout.slice(0, 30))} run=${JSON.stringify(cr.run)} terr=${JSON.stringify((t.stderr || '').split('\n')[0])}`);
      }

      // ---- v123.107:rename 授权内 + 目标已存在文件覆盖(Node MOVEFILE_REPLACE_EXISTING 语义) ----
      {
        const f = w4('b5_rename.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("d/") {',
          '    let w = std.fs.write_bytes("d/ren.txt", [82, 1]);',
          '    print(str(w.unwrap()));',
          '    let cp = std.fs.copy_file("d/ren.txt", "d/dst.txt");',
          '    print(str(cp.unwrap()));',
          '    let rn = std.fs.rename("d/ren.txt", "d/dst.txt");',
          '    print(str(rn.unwrap()));',
          '    print(str(std.fs.exists("d/ren.txt")));',
          '    print(str(std.fs.exists("d/dst.txt")));',
          '    return 0;',
          '}']);
        const fix = mkFix5('fix107');
        const t = runMing(['run', f, '--tree'], { cwd: fix });
        const cr = ccRun4(f, 'b5_rename', 'out107', fix, () => mkFix5('fix107'));
        check('v123.107:rename 授权内 + 目标已存在覆盖(ADR-024 §1;Windows C rename 对已存在目标失败 → C 侧先摘除已存在目标文件对齐 Node MOVEFILE_REPLACE_EXISTING,非原子如实登记)——rename Ok + 源 exists 翻转 false + 目标 exists true;双引擎 stdout 逐字节(true,true,true,false,true);无 gcc 优雅跳过',
          cr.emit.code === 0 && cr.csrc.includes('ming_fs_rename')
          && t.code === 0 && t.stdout === 'true\ntrue\ntrue\nfalse\ntrue\n'
          && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)),
          `emit=${cr.emit.code} t=${t.code}/${JSON.stringify(t.stdout.slice(0, 30))} run=${JSON.stringify(cr.run)} terr=${JSON.stringify((t.stderr || '').split('\n')[0])}`);
      }

      // ---- v123.108:copy_file 双路径位越权——源越权/目标越权 M3054 首行逐字 + 双引擎 exit 101 ----
      {
        const fSrc = w4('b5_cpsrc.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("d/") {',
          '    let r = std.fs.copy_file("e/secret.txt", "d/out.txt");',
          '    print(str(r.unwrap()));',
          '    return 0;',
          '}']);
        const fDst = w4('b5_cpdst.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("d/") {',
          '    let r = std.fs.copy_file("d/a.txt", "e/out.txt");',
          '    print(str(r.unwrap()));',
          '    return 0;',
          '}']);
        const fix = mkFix5('fix108');
        const tSrc = runMing(['run', fSrc, '--tree'], { cwd: fix });
        const tDst = runMing(['run', fDst, '--tree'], { cwd: fix });
        const crSrc = ccRun4(fSrc, 'b5_cpsrc', 'out108a', fix, () => mkFix5('fix108'));
        const crDst = ccRun4(fDst, 'b5_cpdst', 'out108b', fix, () => mkFix5('fix108'));
        check('v123.108:copy_file 双路径位越权(ADR-024 §2.3 两次 authorize,源码序)——源越权("e/secret.txt")/目标越权("e/out.txt")各 M3054 双引擎同发(exit 101 + stderr 首行逐字相等,含请求路径/活跃授权集 [fs("d/")]/四形态提示;恰一路径越权时首行逐字——双越权 interp 收集两路径单次抛出 vs C 首条即 panic,差异登记);无 gcc 优雅跳过',
          tSrc.code === 101 && tDst.code === 101
          && (tSrc.stderr || '').split('\n')[0].endsWith(m3054Tail('e/secret.txt', 'fs("d/")'))
          && (tDst.stderr || '').split('\n')[0].endsWith(m3054Tail('e/out.txt', 'fs("d/")'))
          && (crSrc.run === null || (crSrc.run.code === 101 && crSrc.run.stdout === tSrc.stdout && first4(crSrc.run) === (tSrc.stderr || '').split('\n')[0]))
          && (crDst.run === null || (crDst.run.code === 101 && crDst.run.stdout === tDst.stdout && first4(crDst.run) === (tDst.stderr || '').split('\n')[0])),
          `tSrc=${tSrc.code}/${JSON.stringify((tSrc.stderr || '').split('\n')[0])} tDst=${tDst.code}/${JSON.stringify((tDst.stderr || '').split('\n')[0])} runSrc=${JSON.stringify(crSrc.run)} runDst=${JSON.stringify(crDst.run)}`);
      }

      // ---- v123.109:rename 双路径位越权(同 v123.108 口径) ----
      {
        const fSrc = w4('b5_rnsrc.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("d/") {',
          '    let r = std.fs.rename("e/secret.txt", "d/out.txt");',
          '    print(str(r.unwrap()));',
          '    return 0;',
          '}']);
        const fDst = w4('b5_rndst.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("d/") {',
          '    let r = std.fs.rename("d/a.txt", "e/out.txt");',
          '    print(str(r.unwrap()));',
          '    return 0;',
          '}']);
        const fix = mkFix5('fix109');
        const tSrc = runMing(['run', fSrc, '--tree'], { cwd: fix });
        const tDst = runMing(['run', fDst, '--tree'], { cwd: fix });
        const crSrc = ccRun4(fSrc, 'b5_rnsrc', 'out109a', fix, () => mkFix5('fix109'));
        const crDst = ccRun4(fDst, 'b5_rndst', 'out109b', fix, () => mkFix5('fix109'));
        check('v123.109:rename 双路径位越权(ADR-024 §2.3,同 copy_file 口径)——源越权/目标越权各 M3054 双引擎同发(exit 101 + stderr 首行逐字相等);无 gcc 优雅跳过',
          tSrc.code === 101 && tDst.code === 101
          && (tSrc.stderr || '').split('\n')[0].endsWith(m3054Tail('e/secret.txt', 'fs("d/")'))
          && (tDst.stderr || '').split('\n')[0].endsWith(m3054Tail('e/out.txt', 'fs("d/")'))
          && (crSrc.run === null || (crSrc.run.code === 101 && crSrc.run.stdout === tSrc.stdout && first4(crSrc.run) === (tSrc.stderr || '').split('\n')[0]))
          && (crDst.run === null || (crDst.run.code === 101 && crDst.run.stdout === tDst.stdout && first4(crDst.run) === (tDst.stderr || '').split('\n')[0])),
          `tSrc=${tSrc.code}/${JSON.stringify((tSrc.stderr || '').split('\n')[0])} tDst=${tDst.code}/${JSON.stringify((tDst.stderr || '').split('\n')[0])} runSrc=${JSON.stringify(crSrc.run)} runDst=${JSON.stringify(crDst.run)}`);
      }

      // ---- v123.110:Vec[str] 下标越界 M4003 首行双引擎逐字(exit 101,读 flavor 消息同族) ----
      {
        const f = w4('b5_vsoob.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("one/") {',
          '    let ls = std.fs.list_dir("one/").unwrap();',
          '    let _ = ls[5];',
          '    return 0;',
          '}']);
        const fix = mkFix5('fix110');
        const t = runMing(['run', f, '--tree'], { cwd: fix });
        const cr = ccRun4(f, 'b5_vsoob', 'out110', fix, () => mkFix5('fix110'));
        const tFirst = (t.stderr || '').split('\n')[0];
        check('v123.110:Vec[str] 下标越界 M4003(ADR-024 §2.2)——单条目目录 ls[5] 双引擎同发 exit 101 + stderr 首行逐字相等("索引越界:长度 1,访问 5(用 .get(i) 返回 Option)"——与 interp Vec 下标读同族逐字,ming_vecs_get);无 gcc 优雅跳过',
          t.code === 101 && tFirst.includes('error M4003[index-out-of-bounds]: 索引越界:长度 1,访问 5(用 .get(i) 返回 Option)')
          && (cr.run === null || (cr.run.code === 101 && first4(cr.run) === tFirst)),
          `t=${t.code}/${JSON.stringify(tFirst)} run=${JSON.stringify(cr.run)} cFirst=${JSON.stringify(cr.run ? first4(cr.run) : null)}`);
      }

      // ---- v123.111:按需发射锚(usesFsBytesW/usesFsDir 旗标面)——write_bytes-only/list_dir-only 产物标记 ----
      {
        const fW = w4('b5_wonly.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("d/") {',
          '    let w = std.fs.write_bytes("d/wo.bin", [1, 2]);',
          '    print(str(w.unwrap()));',
          '    return 0;',
          '}']);
        const fL = w4('b5_lonly.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("one/") {',
          '    let l = std.fs.list_dir("one/");',
          '    print(str(l.unwrap().len()));',
          '    return 0;',
          '}']);
        const crW = ccRun4(fW, 'b5_wonly', 'out111a', mkFix5('fix111a'));
        const crL = ccRun4(fL, 'b5_lonly', 'out111b', mkFix5('fix111b'));
        check('v123.111:按需发射锚(ADR-024 §2.5 usesFsRead 先例)——write_bytes-only 程序产物含 ming_fs_write_bytes 且不含 ming_fs_read_bytes/ming_fs_list_dir/ming_fs_make_dir/ming_fs_copy_file(不虚设读取与目录面);list_dir-only 程序产物含 ming_fs_list_dir/ming_vecs/ming_res_vs 且不含 ming_fs_read_bytes(载体类型随用随发);--emit-c 面平台无关',
          crW.emit.code === 0 && crW.csrc.includes('static ming_res ming_fs_write_bytes')
          && !crW.csrc.includes('ming_fs_read_bytes') && !crW.csrc.includes('ming_fs_list_dir') && !crW.csrc.includes('ming_fs_make_dir') && !crW.csrc.includes('ming_fs_copy_file')
          && crL.emit.code === 0 && crL.csrc.includes('static ming_res_vs ming_fs_list_dir') && crL.csrc.includes('ming_vecs') && crL.csrc.includes('ming_res_vs')
          && !crL.csrc.includes('ming_fs_read_bytes'),
          `emitW=${crW.emit.code} hasW=${crW.csrc.includes('ming_fs_write_bytes')} leakW=${['ming_fs_read_bytes', 'ming_fs_list_dir', 'ming_fs_make_dir', 'ming_fs_copy_file'].filter((s) => crW.csrc.includes(s))} emitL=${crL.emit.code} hasL=${crL.csrc.includes('ming_fs_list_dir')} leakL=${crL.csrc.includes('ming_fs_read_bytes')}`);
      }

      // ---- v123.112:Vec[str] push 已支持(P2-2b);P4-A1a 起 for-in Vec[str] 也进入 C 子集(活迭代) ----
      {
        const fFor = w4('b5_vsfor.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("one/") {',
          '    let ls = std.fs.list_dir("one/").unwrap();',
          '    for x in ls { print(x); }',
          '    return 0;',
          '}']);
        const fPush = w4('b5_vspush.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("one/") {',
          '    let mut ls = std.fs.list_dir("one/").unwrap();',
          '    ls.push(ls[0]);',
          '    print(str(ls.len()));',
          '    return 0;',
          '}']);
        const outPush112 = path.join(cc4Dir, 'out112-push');
        const rFor = runMing(['cc', fFor, '--emit-c', '--out', path.join(cc4Dir, 'out112-for')]);
        const rPush = runMing(['cc', fPush, '--emit-c', '--out', outPush112]);
        const csrcPush112 = fs.existsSync(path.join(outPush112, 'b5_vspush.c')) ? fs.readFileSync(path.join(outPush112, 'b5_vspush.c'), 'utf8') : '';
        const outFor112 = path.join(cc4Dir, 'out112-for');
        const csrcFor112 = fs.existsSync(path.join(outFor112, 'b5_vsfor.c')) ? fs.readFileSync(path.join(outFor112, 'b5_vsfor.c'), 'utf8') : '';
        check('v123.112:Vec[str] P2-2b 后 push 已支持;P4-A1a 起 for-in over Vec[Untrusted[str]] 进入 C 子集(cc --emit-c exit 0 且 C 源含 ming_vecs 载体与活长度 for 循环,不再拒绝);mut push(ls.push(ls[0])) --emit-c exit 0 且 C 源含 ming_vecs_push/ming_vecs_get/ming_vecs_copy(自引用实参先物化;不产拒绝消息);对照:for-in over Untrusted[Vec[u8]] 由 checker M3026 上游拒绝,不达 C 面;--emit-c 面平台无关',
          rFor.code === 0 && csrcFor112.includes('ming_vecs') && /for \(long long __ivs\d+ = 0; __ivs\d+ < v_ls\.n; __ivs\d+\+\+\)/.test(csrcFor112)
          && rPush.code === 0 && csrcPush112.includes('ming_vecs_push') && csrcPush112.includes('ming_vecs_get') && csrcPush112.includes('ming_vecs_copy'),
          `rFor=${rFor.code}/${JSON.stringify((rFor.stderr || '').split('\n')[0])} hasFor=${/for \(long long __ivs/.test(csrcFor112)} rPush=${rPush.code}/${JSON.stringify((rPush.stderr || '').split('\n')[0])} hasPush=${csrcPush112.includes('ming_vecs_push')} hasGet=${csrcPush112.includes('ming_vecs_get')} hasCopy=${csrcPush112.includes('ming_vecs_copy')}`);
      }

      // ---- v123.113:unwrap_err-on-Ok 的 M4006 首行(Vec 载荷 display = interp debugStr(vec) "[a, b]") ----
      {
        const f = w4('b5_vok.ming', [
          'use std.fs;',
          'use std.io;',
          '',
          'fn main() -> i64 with io, fs("d/") {',
          '    let ok = std.fs.read_bytes("d/a.txt");',
          '    print(ok.unwrap_err());',
          '    return 0;',
          '}']);
        const fix = mkFix5('fix113');
        const t = runMing(['run', f, '--tree'], { cwd: fix });
        const cr = ccRun4(f, 'b5_vok', 'out113', fix, () => mkFix5('fix113'));
        const tFirst = (t.stderr || '').split('\n')[0];
        check('v123.113:rvec unwrap_err-on-Ok M4006 首行(ADR-024 §2.2)——read_bytes Ok 后 unwrap_err 双引擎同发 exit 101 + stderr 首行逐字相等("对 Ok([98, 53, 45, 97, 110, 99, 104, 111, 114]) 调用 unwrap_err()"——Ok 载荷 display = interp debugStr(vec) 十进制逐段,ming_res_v_unwrap_err);无 gcc 优雅跳过',
          t.code === 101 && tFirst.includes('error M4006[unwrap-failed]: 对 Ok([98, 53, 45, 97, 110, 99, 104, 111, 114]) 调用 unwrap_err()')
          && (cr.run === null || (cr.run.code === 101 && first4(cr.run) === tFirst)),
          `t=${t.code}/${JSON.stringify(tFirst)} run=${JSON.stringify(cr.run)} cFirst=${JSON.stringify(cr.run ? first4(cr.run) : null)}`);
      }

      // ===================== v1.14.0 batch 6:C 腿 net 发射运行面(ADR-025 §3)=====================
      //   承 v123.80–113 运行面辅助(同一 cc4Dir/w4/ccRun4/det4/first4);本块测 net.http_get
      //   C 腿真实发射:本地回环 node:http echo 服务(listen(0) 动态端口,零外网/零固定端口——
      //   OS 分配空闲端口,不与既有端口段冲突)。响应显式 Content-Length(node:http 缺
      //   Content-Length 时走 chunked 编码,fetch 透明解、C 腿 MVP 不解 chunked——引擎能力差
      //   如实登记);服务无状态 = 每腿天然同一状态。M3056 越权语料一律 :1 保留端口(门在
      //   连接前——即使判定翻转也不产生真实流量);双引擎对照 = tree 参考实现 ≡ C 编译运行;
      //   Err 载荷不承诺逐字(平台形态,家族口径),M3056 门禁消息承诺逐字(interp netGate
      //   单一事实;C 侧只复刻首行,AGENTS §9 首行纪律)。
      //   【实测教训】回环服务必须跑在 worker 线程(独立事件循环):主线程 spawnSync 阻塞
      //   等待 ming 子进程时,同进程主线程的 server 事件循环被冻结 → 子进程连接永悬挂
      //   (fetch 35s abort);worker 线程不受主线程阻塞影响(§66 先例 = 独立进程,worker
      //   同效且免进程清理/taskkill 兜底)。
      {
        const { Worker: netWorker6 } = await import('node:worker_threads');
        const netSrvCode6 = [
          "const http = require('node:http');",
          "const { parentPort } = require('node:worker_threads');",
          'const srv = http.createServer((req, res) => {',
          "  const u = req.url || '/';",
          "  const isStatus = u.startsWith('/status/');",
          "  const code = isStatus ? Number(u.slice('/status/'.length)) : (u === '/ok' ? 200 : 404);",
          "  const body = isStatus ? 's' + u.slice('/status/'.length) + '-body' : (u === '/ok' ? 'b6-body' : 'nope');",
          "  res.writeHead(Number.isFinite(code) && code >= 100 ? code : 500, { 'Content-Type': 'text/plain', 'Content-Length': String(Buffer.byteLength(body)) });",
          '  res.end(body);',
          '});',
          "srv.listen(0, '127.0.0.1', () => parentPort.postMessage({ up: srv.address().port }));",
        ].join('\n');
        const netW6 = new netWorker6(netSrvCode6, { eval: true });
        const nport6 = await new Promise((res6, rej6) => {
          netW6.on('message', (m6) => { if (m6 && m6.up) res6(m6.up); });
          netW6.on('error', rej6);
        });
        const nb6 = (p) => 'http://127.0.0.1:' + nport6 + p;
        const m3056Tail6v = ';提示:在 with net(host = "...") 声明中加入该 host';

        // ---- v123.114:GET 命中 200——(status, body) 元组双引擎 stdout 逐字节 ----
        {
          const f = w4('b6_get.ming', [
            'use std.net;',
            'use std.io;',
            '',
            'fn main() -> i64 with io, net(host = "127.0.0.1") {',
            '    let r = std.net.http_get("' + nb6('/ok') + '");',
            '    let (s, b) = r.unwrap();',
            '    print(str(s));',
            '    print(b);',
            '    return 0;',
            '}']);
          const t = runMing(['run', f, '--tree'], { cwd: cc4Dir });
          const cr = ccRun4(f, 'b6_get', 'out114', cc4Dir);
          check('v123.114:net.http_get GET 命中(ADR-025 §2)——回环 200 元组 (status, body) 双引擎 stdout 逐字节(200/b6-body;let (s, b) 解构消费 + print 污载荷透传,v0.77 出向透传先例);产物含 ming_net_get 与 net_auth_ 授权表;无 gcc 优雅跳过',
            cr.emit.code === 0 && cr.csrc.includes('ming_net_get') && cr.csrc.includes('static const char* net_auth_')
            && t.code === 0 && t.stdout === '200\nb6-body\n'
            && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)),
            `emit=${cr.emit.code} t=${t.code}/${JSON.stringify(t.stdout)} run=${JSON.stringify(cr.run)}`);
        }

        // ---- v123.115:非 200 状态码——Ok(status, body) 双引擎一致(404 与 500) ----
        {
          const f = w4('b6_n200.ming', [
            'use std.net;',
            'use std.io;',
            '',
            'fn main() -> i64 with io, net(host = "127.0.0.1") {',
            '    let r4 = std.net.http_get("' + nb6('/status/404') + '");',
            '    let (s4, b4) = r4.unwrap();',
            '    let r5 = std.net.http_get("' + nb6('/status/500') + '");',
            '    let (s5, b5) = r5.unwrap();',
            '    print(str(s4));',
            '    print(b4);',
            '    print(str(s5));',
            '    print(b5);',
            '    return 0;',
            '}']);
          const t = runMing(['run', f, '--tree'], { cwd: cc4Dir });
          const cr = ccRun4(f, 'b6_n200', 'out115', cc4Dir);
          check('v123.115:非 200 状态码(ADR-025 §2.3)——404/500 回环响应 Ok((status, body)) 双引擎 stdout 逐字节(404/s404-body/500/s500-body;状态码原样进 Ok 元组,3xx 也同形——无重定向跟随,引擎能力差登记);无 gcc 优雅跳过',
            cr.emit.code === 0 && t.code === 0 && t.stdout === '404\ns404-body\n500\ns500-body\n'
            && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)),
            `emit=${cr.emit.code} t=${t.code}/${JSON.stringify(t.stdout)} run=${JSON.stringify(cr.run)}`);
        }

        // ---- v123.116:连接拒绝——Err 双引擎形态(保留端口 1;Err 载荷不承诺逐字) ----
        {
          const f = w4('b6_refused.ming', [
            'use std.net;',
            'use std.io;',
            '',
            'fn main() -> i64 with io, net(host = "127.0.0.1") {',
            '    let r = std.net.http_get("http://127.0.0.1:1/x");',
            '    print(str(r.is_err()));',
            '    return 0;',
            '}']);
          const t = runMing(['run', f, '--tree'], { cwd: cc4Dir });
          const cr = ccRun4(f, 'b6_refused', 'out116', cc4Dir);
          check('v123.116:连接拒绝(ADR-025 §2.3)——保留端口 1 无监听,双引擎 is_err true exit 0(Err 形态一致;Err 载荷平台形态不承诺逐字——C "连接失败" vs Node "fetch failed",登记);无 gcc 优雅跳过',
            t.code === 0 && t.stdout === 'true\n'
            && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)),
            `t=${t.code}/${JSON.stringify(t.stdout)} run=${JSON.stringify(cr.run)}`);
        }

        // ---- v123.117:越权 M3056 host 拒绝——首行逐字 + exit 101 双引擎(无 scheme 声明形态) ----
        {
          const f = w4('b6_deny.ming', [
            'use std.net;',
            'use std.io;',
            '',
            'fn main() -> i64 with io, net(host = "127.0.0.1") {',
            '    let r = std.net.http_get("http://evil.example:1/x");',
            '    print(str(r.is_err()));',
            '    return 0;',
            '}']);
          const t = runMing(['run', f, '--tree'], { cwd: cc4Dir });
          const cr = ccRun4(f, 'b6_deny', 'out117', cc4Dir);
          const tFirst = (t.stderr || '').split('\n')[0];
          const tail = ': error M3056[net-host-denied]: net host 未授权: 函数 main 请求 host "evil.example"(URL "http://evil.example:1/x"),活跃授权集 [net(host = "127.0.0.1")]' + m3056Tail6v;
          check('v123.117:越权 M3056 host 拒绝(ADR-025 §2.2)——evil.example ∉ 授权集,门在连接前 panic(实测不发起真实请求,:1 保留端口兜底),C 腿 stderr 首行与 tree 腿逐字相等 + 双引擎 exit 101;无 gcc 优雅跳过',
            t.code === 101 && tFirst.endsWith(tail)
            && (cr.run === null || (cr.run.code === 101 && first4(cr.run) === tFirst)),
            `t=${t.code}/${JSON.stringify(tFirst)} run=${JSON.stringify(cr.run)} cFirst=${JSON.stringify(cr.run ? first4(cr.run) : null)}`);
        }

        // ---- v123.118:scheme 活跃时 host 拒绝消息追加 scheme 信息段——首行逐字 + exit 101 ----
        {
          const f = w4('b6_denyseg.ming', [
            'use std.net;',
            'use std.io;',
            '',
            'fn main() -> i64 with io, net(host = "api.example.com", scheme = "https") {',
            '    let r = std.net.http_get("http://evil.example:1/x");',
            '    print(str(r.is_err()));',
            '    return 0;',
            '}']);
          const t = runMing(['run', f, '--tree'], { cwd: cc4Dir });
          const cr = ccRun4(f, 'b6_denyseg', 'out118', cc4Dir);
          const tFirst = (t.stderr || '').split('\n')[0];
          const tail = ': error M3056[net-host-denied]: net host 未授权: 函数 main 请求 host "evil.example"(URL "http://evil.example:1/x"),活跃授权集 [net(host = "api.example.com")],请求 scheme "http",活跃 scheme 授权集 [net(scheme = "https")]' + m3056Tail6v;
          check('v123.118:越权 M3056 host 拒绝 + scheme 信息段(ADR-025 §2.2;interp netGate 三消息形态之二)——scheme 活跃帧内 host 拒绝消息含 ",请求 scheme \\"http\\",活跃 scheme 授权集 [net(scheme = \\"https\\")]" 段,C 腿首行逐字 + exit 101 双引擎;无 gcc 优雅跳过',
            t.code === 101 && tFirst.endsWith(tail)
            && (cr.run === null || (cr.run.code === 101 && first4(cr.run) === tFirst)),
            `t=${t.code}/${JSON.stringify(tFirst)} run=${JSON.stringify(cr.run)} cFirst=${JSON.stringify(cr.run ? first4(cr.run) : null)}`);
        }

        // ---- v123.119:scheme 越权 M3056——首行逐字 + exit 101 双引擎 + scheme 表发射 ----
        {
          const f = w4('b6_schemedeny.ming', [
            'use std.net;',
            'use std.io;',
            '',
            'fn main() -> i64 with io, net(host = "127.0.0.1", scheme = "https") {',
            '    let r = std.net.http_get("http://127.0.0.1:1/x");',
            '    print(str(r.is_err()));',
            '    return 0;',
            '}']);
          const t = runMing(['run', f, '--tree'], { cwd: cc4Dir });
          const cr = ccRun4(f, 'b6_schemedeny', 'out119', cc4Dir);
          const tFirst = (t.stderr || '').split('\n')[0];
          const tail = ': error M3056[net-host-denied]: net scheme 未授权: 函数 main 请求 URL "http://127.0.0.1:1/x",活跃授权集 [net(host = "127.0.0.1")],请求 scheme "http",活跃 scheme 授权集 [net(scheme = "https")];提示:在 with net(scheme = "...") 声明中加入该 scheme(不声明 scheme 键 = 任意 scheme 授权)';
          check('v123.119:越权 M3056 scheme 拒绝(ADR-025 §2.2;interp netGate 三消息形态之三)——http ∉ ["https"],host 门通过后 scheme 门连接前 panic,C 腿首行逐字 + exit 101 双引擎;产物含 net_scheme_ 表(声明 scheme 键 → 表可选发射);无 gcc 优雅跳过',
            t.code === 101 && tFirst.endsWith(tail) && cr.csrc.includes('static const char* net_scheme_')
            && (cr.run === null || (cr.run.code === 101 && first4(cr.run) === tFirst)),
            `t=${t.code}/${JSON.stringify(tFirst)} run=${JSON.stringify(cr.run)} cFirst=${JSON.stringify(cr.run ? first4(cr.run) : null)} scheme=${cr.csrc.includes('static const char* net_scheme_')}`);
        }

        // ---- v123.120:URL 解析失败 fail-closed——M3056 首行逐字 + exit 101 双引擎 ----
        {
          const f = w4('b6_parsefail.ming', [
            'use std.net;',
            'use std.io;',
            '',
            'fn main() -> i64 with io, net(host = "api.example.com") {',
            '    let r = std.net.http_get("http:///x");',
            '    print(str(r.is_err()));',
            '    return 0;',
            '}']);
          const t = runMing(['run', f, '--tree'], { cwd: cc4Dir });
          const cr = ccRun4(f, 'b6_parsefail', 'out120', cc4Dir);
          const tFirst = (t.stderr || '').split('\n')[0];
          const tail = ': error M3056[net-host-denied]: net host 解析失败: 函数 main 请求 URL "http:///x"(fail-closed),活跃授权集 [net(host = "api.example.com")];提示:URL 须形如 scheme://host/...,在 with net(host = "...") 声明中加入该 host';
          check('v123.120:URL 解析失败 fail-closed(ADR-025 §2.2)——"http:///x" host 段空,门在连接前 M3056 fail-closed panic(urlHostOf 切片镜像,C 侧同码),C 腿首行逐字 + exit 101 双引擎;无 gcc 优雅跳过',
            t.code === 101 && tFirst.endsWith(tail)
            && (cr.run === null || (cr.run.code === 101 && first4(cr.run) === tFirst)),
            `t=${t.code}/${JSON.stringify(tFirst)} run=${JSON.stringify(cr.run)} cFirst=${JSON.stringify(cr.run ? first4(cr.run) : null)}`);
        }

        // ---- v123.121:https → Err 具名(弱断言:双引擎都 Err + exit 0;Err 载荷不逐字) ----
        {
          const f = w4('b6_https.ming', [
            'use std.net;',
            'use std.io;',
            '',
            'fn main() -> i64 with io, net(host = "127.0.0.1") {',
            '    let r = std.net.http_get("https://127.0.0.1:' + nport6 + '/x");',
            '    print(str(r.is_err()));',
            '    return 0;',
            '}']);
          const t = runMing(['run', f, '--tree'], { cwd: cc4Dir });
          const cr = ccRun4(f, 'b6_https', 'out121', cc4Dir);
          check('v123.121:https → Err(ADR-025 §2.3)——https://127.0.0.1:<回环 http 端口> 双引擎都 Err + exit 0(tree/VM:Node 拒绝 TLS 到明文端口 → fetch Err;C 腿:scheme 判定先于 socket → "C 腿无 TLS" 具名 Err);Err 载荷内容不逐字(引擎能力差,如实登记);无 gcc 优雅跳过',
            t.code === 0 && t.stdout === 'true\n'
            && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)),
            `t=${t.code}/${JSON.stringify(t.stdout)} run=${JSON.stringify(cr.run)} tErr=${JSON.stringify((t.stderr || '').split('\n')[0])} cErr=${JSON.stringify(cr.run ? first4(cr.run) : null)}`);
        }

        // ---- v123.122:let _ 丢弃 + 一点式链 net.http_get(..).unwrap() + PTuple 消费 ----
        {
          const f = w4('b6_chain.ming', [
            'use std.net;',
            'use std.io;',
            '',
            'fn main() -> i64 with io, net(host = "127.0.0.1") {',
            '    let _ = std.net.http_get("' + nb6('/ok') + '");',
            '    let (s, b) = std.net.http_get("' + nb6('/ok') + '").unwrap();',
            '    print(str(s));',
            '    print(b);',
            '    return 0;',
            '}']);
          const t = runMing(['run', f, '--tree'], { cwd: cc4Dir });
          const cr = ccRun4(f, 'b6_chain', 'out122', cc4Dir);
          check('v123.122:消费面三形态(ADR-025 §2)——let _ 丢弃 Result(rh 载体绑定即弃)/一点式链 net.http_get(..).unwrap()(base = Call,载体物化白名单含 rhs)/let (s, b) 解构,双引擎 stdout 逐字节(200/b6-body ×2);无 gcc 优雅跳过',
            cr.emit.code === 0 && t.code === 0 && t.stdout === '200\nb6-body\n'
            && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)),
            `emit=${cr.emit.code} t=${t.code}/${JSON.stringify(t.stdout)} run=${JSON.stringify(cr.run)}`);
        }

        // ---- v123.123:rhs unwrap_err-on-Ok 的 M4006 首行(Ok 载荷 display = debugStr(tuple)) ----
        {
          const f = w4('b6_uerr.ming', [
            'use std.net;',
            'use std.io;',
            '',
            'fn main() -> i64 with io, net(host = "127.0.0.1") {',
            '    let r = std.net.http_get("' + nb6('/ok') + '");',
            '    print(r.unwrap_err());',
            '    return 0;',
            '}']);
          const t = runMing(['run', f, '--tree'], { cwd: cc4Dir });
          const cr = ccRun4(f, 'b6_uerr', 'out123', cc4Dir);
          const tFirst = (t.stderr || '').split('\n')[0];
          check('v123.123:rhs unwrap_err-on-Ok M4006 首行(ADR-025 §2)——http_get Ok 后 unwrap_err 双引擎同发 exit 101 + stderr 首行逐字相等(\'对 Ok((200, "b6-body")) 调用 unwrap_err()\'——Ok 元组载荷 display = interp debugStr(tuple) 形态,str 段转义同族,ming_res_hs_unwrap_err);无 gcc 优雅跳过',
            t.code === 101 && tFirst.includes('error M4006[unwrap-failed]: 对 Ok((200, "b6-body")) 调用 unwrap_err()')
            && (cr.run === null || (cr.run.code === 101 && first4(cr.run) === tFirst)),
            `t=${t.code}/${JSON.stringify(tFirst)} run=${JSON.stringify(cr.run)} cFirst=${JSON.stringify(cr.run ? first4(cr.run) : null)}`);
        }

        // ---- v123.124:裸 net 零校准锚——零表零检查 + 双引擎运行一致 ----
        {
          const f = w4('b6_bare.ming', [
            'use std.net;',
            'use std.io;',
            '',
            'fn main() -> i64 with io, net {',
            '    let r = std.net.http_get("' + nb6('/ok') + '");',
            '    let (s, b) = r.unwrap();',
            '    print(str(s));',
            '    print(b);',
            '    return 0;',
            '}']);
          const t = runMing(['run', f, '--tree'], { cwd: cc4Dir });
          const cr = ccRun4(f, 'b6_bare', 'out124', cc4Dir);
          check('v123.124:裸 net 零校准锚(ADR-025 §2.2)——裸 with net(无参 = 无界授权)程序 --emit-c exit 0,产物含 ming_net_get 但不含 ming_net_authorize 函数与 net_auth_ 授权表(零检查零表,fs v123.82 同构);C 腿编译运行 exit 0 stdout 与 tree 逐字节;无 gcc 优雅跳过',
            cr.emit.code === 0 && cr.csrc.includes('ming_net_get')
            && !cr.csrc.includes('static void ming_net_authorize') && !cr.csrc.includes('static const char* net_auth_')
            && t.code === 0 && t.stdout === '200\nb6-body\n'
            && (cr.run === null || (cr.run.code === 0 && cr.run.stdout === t.stdout)),
            `emit=${cr.emit.code} hasAuth=${cr.csrc.includes('static void ming_net_authorize') || cr.csrc.includes('static const char* net_auth_')} t=${t.code}/${JSON.stringify(t.stdout)} run=${JSON.stringify(cr.run)}`);
        }

        // ---- v123.125:http_request 具名拒绝——C 面 net 发射仅 http_get(不静默) ----
        {
          const f = w4('b6_hreq.ming', [
            'use std.net;',
            'use std.io;',
            '',
            'fn main() -> i64 with io, net {',
            '    let r = std.net.http_request("GET", "http://127.0.0.1:1/x", [:]);',
            '    print(str(r.is_err()));',
            '    return 0;',
            '}']);
          const r = runMing(['cc', f, '--emit-c']);
          check('v123.125:http_request 具名拒绝(ADR-025 §1/§4 登记批)——C 面 net 发射 MVP 仅 http_get,http_request(需 Map 载体 = 载体泛化批)check 可过但 cc 发射期具名拒绝("C1 不支持该程序形态:net.http_request(C 面 net 发射 = ADR-025 §1 仅 http_get;...)"),exit 1 不静默;--emit-c 面平台无关',
            r.code === 1 && (r.stderr || '').includes('C1 不支持该程序形态:net.http_request(C 面 net 发射 = ADR-025 §1 仅 http_get'),
            `r=${r.code}/${JSON.stringify((r.stderr || '').split('\n')[0])}`);
        }

        // ---- v123.126:发射标记面——载体/授权表/按需旗标/winsock2 先于 windows.h(平台无关 emit 面) ----
        {
          const fHost = w4('b6_mark_host.ming', [
            'use std.net;',
            'use std.io;',
            '',
            'fn main() -> i64 with io, net(host = "127.0.0.1") {',
            '    let r = std.net.http_get("' + nb6('/ok') + '");',
            '    let _ = r;',
            '    return 0;',
            '}']);
          const fPlain = w4('b6_mark_plain.ming', [
            'fn main() -> i64 with io {',
            '    print("plain");',
            '    return 0;',
            '}']);
          const crHost = ccRun4(fHost, 'b6_mark_host', 'out126a', cc4Dir);
          const rPlain = runMing(['cc', fPlain, '--emit-c', '--out', path.join(cc4Dir, 'out126b')]);
          const cPlain = fs.existsSync(path.join(cc4Dir, 'out126b', 'b6_mark_plain.c')) ? fs.readFileSync(path.join(cc4Dir, 'out126b', 'b6_mark_plain.c'), 'utf8') : '';
          const wIdx = crHost.csrc.indexOf('winsock2.h');
          const wIdx2 = crHost.csrc.indexOf('windows.h');
          check('v123.126:发射标记面(ADR-025 §2.6)——host-only net 程序产物含 ming_net_get/ming_hs/ming_res_hs typedef/ming_net_authorize/net_auth_0 且不含 net_scheme_ 表(host-only 零 scheme 表);winsock2.h 先于 windows.h(规避 winsock.h 先入重定义);plain io 程序产物不含 winsock2 与 ming_net_get(非 net 程序按需旗标,逐字节不变锚);--emit-c 面平台无关',
            crHost.emit.code === 0 && crHost.csrc.includes('typedef struct { long long status; ming_str body; } ming_hs;')
            && crHost.csrc.includes('typedef struct { long long ok; long long status; ming_str body; ming_str e; } ming_res_hs;')
            && crHost.csrc.includes('static void ming_net_authorize') && crHost.csrc.includes('static const char* net_auth_0')
            && !crHost.csrc.includes('static const char* net_scheme_')
            && wIdx >= 0 && wIdx < wIdx2
            && rPlain.code === 0 && !cPlain.includes('winsock2') && !cPlain.includes('ming_net_get'),
            `emitHost=${crHost.emit.code} hasTypedef=${crHost.csrc.includes('ming_hs;')} hasScheme=${crHost.csrc.includes('static const char* net_scheme_')} wOrder=${wIdx}/${wIdx2} emitPlain=${rPlain.code} leakPlain=${cPlain.includes('winsock2') || cPlain.includes('ming_net_get')}`);
        }

        netW6.terminate();
      }

    // ---- v123.127–128:联调批(独立审查 M-1/M-3)修复回归 ----
    // M-1 = hs/rhs 载体上的 ==/!= 曾落到裸 struct 比较(gcc 硬错 invalid operands;emitCond
    //      与 emitExpr 双位具名化)。M-3 = URL 含 CR/LF/NUL 曾原样内插进请求行/头(注入面;
      //      tree/VM 的 Node fetch 剥除)——ming_net_get 入口具名 Err;tree Ok 与 C Err 的
      //      输出差 = 登记的引擎能力分歧(安全方向),断言按两腿各自形态锚定。
    {
      const f = w4('b6_heq.ming', [
        'use std.net;',
        '',
        'fn main() -> i64 with io, net {',
        '    let t = net.http_get("http://127.0.0.1:1/x");',
        '    let u = t;',
        '    if t == u { print(1); } else { print(0); }',
        '    return 0;',
        '}']);
      const t = runMing(['run', f, '--tree'], { cwd: cc4Dir });
      const cr = ccRun4(f, 'b6_heq', 'out127', cc4Dir, null);
      check('v123.127:hs 元组 ==/!= 具名拒绝(独立审查 M-1 回归)——tree 合法(结构相等,输出 1);cc 发射期具名拒绝 "元组相等/不等(C 面载体仅经 net.http_get 产生;字段比较登记载体泛化批,ADR-025)" exit 1 不产 C(emitCond/emitExpr 双位同拒);无 gcc 优雅跳过',
        t.code === 0 && t.stdout === '1\n' && cr.emit.code === 1 && (cr.emit.stderr || '').includes('元组相等/不等') && (cr.emit.stderr || '').includes('ADR-025'),
        `t=${t.code}/${JSON.stringify(t.stdout)} emit=${cr.emit.code}/${JSON.stringify((cr.emit.stderr || '').split('\n')[0].slice(0, 120))}`);
    }
    {
      const f = w4('b6_ctl.ming', [
        'use std.net;',
        '',
        'fn main() -> i64 with io, net {',
        '    let r = net.http_get("http://127.0.0.1:1/a\\rb");',
        '    if r.is_err() { print("named-err"); } else { let (s, b) = r.unwrap(); print(s); }',
        '    return 0;',
        '}']);
      const t = runMing(['run', f, '--tree'], { cwd: cc4Dir });
      const cr = ccRun4(f, 'b6_ctl', 'out128', cc4Dir, null);
      check('v123.128:URL 控制字符分歧锚(独立审查 M-3 回归)——tree(剥除 CR 后请求 :1 端口,连接拒绝 → Err 形态,输出不确定但 exit 0)与 cc(入口具名 Err "URL 含控制字符" → 输出 named-err)双引擎各自形态 + 双 exit 0;C 腿产物请求行零 CR/LF 注入(具名 Err 在 socket 前);无 gcc 优雅跳过',
        t.code === 0 && cr.run !== null && cr.run.code === 0 && cr.run.stdout === 'named-err\n' && (cr.run.stderr || '') === '',
        `t=${t.code}/${JSON.stringify(t.stdout)} run=${JSON.stringify(cr.run)}`);
    }
    }
  }

  // ===================== v1.11.0 batch 3:参数化效果 net(host=)/exec(allow=)(ADR-022)=====================
  // 覆盖:parser 两新形态(命名参数 net(host = "...")/数组参数 exec(allow = [...]);键名形态
  // 仅 net/exec,其他效果键名形态 M2008 具名拒绝;注入卫生同 fs expectStrLit 先例——非字面量/
  // 插值 M2001,exec 元素非字符串 M2008;并集口径:同节点重复键/混列多节点 = 并集,声明序去重,
  // 空数组 = 允许集为空 = 全拒合法)。AST 形态终稿:fs 节点 {name, span, param?} 不动;net/exec
  // 节点 {name, span, params?: { host?: string[], allow?: string[] }}(键 → 值数组)。
  // checker:effectParams Map 键 = 效果名('net'/'exec'),值 = string[](与 artifact.js 按键展开
  // 的通用 wire 序列化对齐);M3055 同码扩展——net = host 精确相等集合包含,exec = allow 子集,
  // 消息/hint 按效果名分域;exec 是 proc 域的参数化拼写(域别名:required proc ← with exec 满足,
  // required exec ← with proc 满足;参数级包含仍按拼写分域)。运行时面(M3056/M3057,interp
  // netGate/execGate 已落地,消息模板以 src/interp.js 为单一事实来源):net 门在连接前(fail-closed
  // 形态测试,不真连),exec 门按 argv 首参基名精确相等。
  {
    // ---- v123.50:parser 正例——net(host=)/exec(allow=[]) 混列声明 + 调用链双绿 ----
    {
      const f = mk123('pos_netexec.ming', [
        'fn probe() -> bool with net(host = "api.example.com"), exec(allow = ["git", "make"]) { return true; }',
        'fn main() with io, net(host = "api.example.com"), exec(allow = ["git", "make"]) { print(str(probe())); }',
      ].join('\n'));
      const { r, ds } = codes123(f);
      check('v123.50:parser 正例 net/exec 键名形态——with io, net(host = "..."), exec(allow = ["git", "make"]) 混列声明 + 调用链(check exit 0 零诊断;M3030 不再报 exec 未知效果)',
        r.code === 0 && ds.length === 0,
        `code=${r.code} ds=${JSON.stringify(ds)}`);
    }

    // ---- v123.51:parser 正例——并集形态(同节点重复键/混列多节点 = 并集;空数组 = 全拒合法) ----
    {
      const f = mk123('pos_union23.ming', [
        'fn fa() -> bool with net(host = "a.com"), net(host = "b.com") { return true; }',
        'fn fb() -> bool with net(host = "a.com", host = "b.com") { return true; }',
        'fn fc() -> bool with exec(allow = []) { return true; }',
        'fn main() with io, net(host = "b.com"), net(host = "a.com"), exec(allow = []) { print(str(fa()) + str(fb()) + str(fc())); }',
      ].join('\n'));
      const { r, ds } = codes123(f);
      check('v123.51:parser 并集形态——同节点重复键 host = "a", host = "b" ≡ 混列 net(host="a"), net(host="b")(并集,声明序去重,ADR-022 §1 多参数 = 并集);exec(allow = []) 空数组 = 允许集为空 = 全拒(合法);调用链包含判定全绿 exit 0',
        r.code === 0 && ds.length === 0,
        `code=${r.code} ds=${JSON.stringify(ds)}`);
    }

    // ---- v123.52:parser——net scheme 键(batch 4 放行,ADR-023 §3;原"M2008 登记候选拒绝"
    // 断言已按 batch 4 校准:scheme 键合法 exit 0)与未知键(M2008 不静默)----
    {
      const f1 = mk123('neg_scheme.ming', 'fn a() with net(host = "a.com", scheme = "https") { }');
      const f2 = mk123('neg_unkkey.ming', 'fn a() with net(unknown = "x") { }');
      const r1 = codes123(f1);
      const r2 = codes123(f2);
      check('v123.52:parser net scheme/未知键——v1.12.0(batch 4)校准:net(host = ..., scheme = "https") 合法 exit 0 零诊断(原 v1.11 登记候选拒绝面按 ADR-023 §3 放行);未知键仍具名拒绝恰 1 条 M2008 新消息 "仅支持 host 与 scheme 键"(ADR-022 §1:拒绝未知键具名,不静默)',
        r1.r.code === 0 && r1.ds.length === 0
        && r2.r.code === 1 && mOf(r2.ds, 'M2008').length === 1 && msgOf(r2.ds, 'M2008').includes('效果 "net" 仅支持 host 与 scheme 键(ADR-022 §1/ADR-023 §3),得到 "unknown"'),
        `r1=${r1.r.code}/${JSON.stringify(r1.ds)} r2=${r2.r.code} m2=${msgOf(r2.ds, 'M2008')}`);
    }

    // ---- v123.53:parser 具名拒绝——exec 未知键/值非数组/元素非字符串(M2008 三形态) ----
    {
      const f1 = mk123('neg_exec_key.ming', 'fn a() with exec(permit = ["git"]) { }');
      const f2 = mk123('neg_exec_scalar.ming', 'fn a() with exec(allow = "git") { }');
      const f3 = mk123('neg_exec_elem.ming', 'fn a() with exec(allow = ["git", 42]) { }');
      const r1 = codes123(f1);
      const r2 = codes123(f2);
      const r3 = codes123(f3);
      check('v123.53:parser 拒绝 exec 三非法形态——未知键 permit → M2008 "仅支持 allow 键";值非数组 "git" → M2008 "allow 参数必须是字符串数组字面量";元素 42 → M2008 "allow 数组元素必须是字符串字面量"(各恰 1;ADR-022 §1)',
        r1.r.code === 1 && mOf(r1.ds, 'M2008').length === 1 && msgOf(r1.ds, 'M2008').includes('效果 "exec" 仅支持 allow 键(ADR-022 §1),得到 "permit"')
        && r2.r.code === 1 && mOf(r2.ds, 'M2008').length === 1 && msgOf(r2.ds, 'M2008').includes('效果 "exec" 的 allow 参数必须是字符串数组字面量(ADR-022 §1),实际是')
        && r3.r.code === 1 && mOf(r3.ds, 'M2008').length === 1 && msgOf(r3.ds, 'M2008').includes('效果 "exec" 的 allow 数组元素必须是字符串字面量(ADR-022 §1),实际是'),
        `r1=${r1.r.code}/${msgOf(r1.ds, 'M2008')} r2=${r2.r.code}/${msgOf(r2.ds, 'M2008')} r3=${r3.r.code}/${msgOf(r3.ds, 'M2008')}`);
    }

    // ---- v123.54:parser 注入卫生——非字面量值/插值(net 标量 + exec 元素)→ M2001 ----
    {
      const f1 = mk123('neg_inj_id.ming', 'fn a() with net(host = someVar) { }');
      const f2 = mk123('neg_inj_num.ming', 'fn a() with net(host = 42) { }');
      const f3 = mk123('neg_inj_interp.ming', 'fn a(x: str) with net(host = "api.\\{x}example.com") { }');
      const f4 = mk123('neg_inj_elem.ming', 'fn a(x: str) with exec(allow = ["gi\\{x}t"]) { }');
      const rs = [f1, f2, f3, f4].map((f) => codes123(f));
      check('v123.54:parser 注入卫生——net(host = someVar)/net(host = 42) → M2001 必须是字符串字面量;插值 host/allow 元素("api.\\{x}..."/["gi\\{x}t"]) → M2001 不允许插值(expectStrLit 同款,asm/fs 先例;exit 1,消息具名)',
        rs[0].r.code === 1 && mOf(rs[0].ds, 'M2001').some((d) => d.message.includes('必须是字符串字面量'))
        && rs[1].r.code === 1 && mOf(rs[1].ds, 'M2001').some((d) => d.message.includes('必须是字符串字面量'))
        && rs[2].r.code === 1 && mOf(rs[2].ds, 'M2001').some((d) => d.message.includes('必须是纯字符串字面量,不允许插值'))
        && rs[3].r.code === 1 && mOf(rs[3].ds, 'M2001').some((d) => d.message.includes('allow 数组元素必须是纯字符串字面量,不允许插值')),
        `codes=${JSON.stringify(rs.map(({ r, ds }) => [r.code, mOf(ds, 'M2001').length, msgOf(ds, 'M2001').slice(0, 60)]))}`);
    }

    // ---- v123.55:parser 具名拒绝——其他效果键名形态(M2008;fs 仅位置形态) ----
    {
      const f1 = mk123('neg_fskey.ming', 'fn a() with fs(host = "x") { }');
      const f2 = mk123('neg_iokey.ming', 'fn a() with io(host = "x") { }');
      const r1 = codes123(f1);
      const r2 = codes123(f2);
      const want = '不支持键名参数(键名形态仅 net(host = "...") / exec(allow = [...]);fs 仅支持位置形态 fs("路径模式"))';
      check('v123.55:parser 拒绝其他效果键名形态——fs(host = "x")/io(host = "x") 各 1 条 M2008 含 "不支持键名参数"(键名形态仅 net/exec;ADR-022 §1)',
        r1.r.code === 1 && mOf(r1.ds, 'M2008').length === 1 && msgOf(r1.ds, 'M2008').includes(want)
        && r2.r.code === 1 && mOf(r2.ds, 'M2008').length === 1 && msgOf(r2.ds, 'M2008').includes('效果 "io" 不支持键名参数'),
        `r1=${r1.r.code}/${msgOf(r1.ds, 'M2008')} r2=${r2.r.code}/${msgOf(r2.ds, 'M2008')}`);
    }

    // ---- v123.57:M3055 net 矩阵——host 覆盖 ✓ / 不覆盖 → M3055(域消息 + 源码语法显示) ----
    {
      const okF = mk123('m3055_net_ok.ming', [
        'fn probe() -> bool with net(host = "api.example.com") { return true; }',
        'fn main() with net(host = "api.example.com"), io { print(str(probe())); }',
      ].join('\n'));
      const badF = mk123('m3055_net_bad.ming', [
        'fn probe() -> bool with net(host = "api.example.com") { return true; }',
        'fn main() with net(host = "other.com"), io { print(str(probe())); }',
      ].join('\n'));
      const ok = codes123(okF);
      const bad = codes123(badF);
      check('v123.57:M3055 net host 包含——host 精确相等覆盖 ✓ exit 0;不覆盖 → 恰 1 条 M3055,消息域具名(效果 net 参数包含失败/需要 net(host = "api.example.com")/仅授予 net(host = "other.com")/以下 host 不可证明覆盖;MVP 不做通配/子域)',
        ok.r.code === 0 && ok.ds.length === 0
        && bad.r.code === 1 && mOf(bad.ds, 'M3055').length === 1
        && msgOf(bad.ds, 'M3055').includes('效果 net 参数包含失败:被调方 "probe" 需要 net(host = "api.example.com"),调用方 "main" 仅授予 net(host = "other.com")——以下 host 不可证明覆盖: "api.example.com"'),
        `ok=${ok.r.code}/${JSON.stringify(ok.ds)} bad=${bad.r.code} m=${msgOf(bad.ds, 'M3055')}`);
    }

    // ---- v123.58:M3055 net 裸名双向——裸调用方 = 无界 ✓ / 裸被调方 = 无界要求 → M3055 ----
    {
      const bareCaller = mk123('m3055_net_bc.ming', [
        'fn probe() -> bool with net(host = "api.example.com") { return true; }',
        'fn main() with net, io { print(str(probe())); }',
      ].join('\n'));
      const bareCallee = mk123('m3055_net_be.ming', [
        'fn probe() -> bool with net { return true; }',
        'fn main() with net(host = "api.example.com"), io { print(str(probe())); }',
      ].join('\n'));
      const bc = codes123(bareCaller);
      const be = codes123(bareCallee);
      check('v123.58:M3055 net 裸名双向——调用方裸 net = 无界覆盖一切(零破坏锚)exit 0;被调方裸 net = 无界要求不可证明覆盖 → 恰 1 条 M3055(消息含 的 net 为无界(裸) 与 仅授予 net(host = "api.example.com"))',
        bc.r.code === 0 && bc.ds.length === 0
        && be.r.code === 1 && mOf(be.ds, 'M3055').length === 1
        && msgOf(be.ds, 'M3055').includes('被调方 "probe" 的 net 为无界(裸),调用方 "main" 仅授予 net(host = "api.example.com")——不可证明覆盖'),
        `bc=${bc.r.code}/${JSON.stringify(bc.ds)} be=${be.r.code} m=${msgOf(be.ds, 'M3055')}`);
    }

    // ---- v123.59:M3055 exec 矩阵——子集 ✓ / 超集 → M3055(列缺失命令)/ 裸被调方 → M3055 ----
    {
      const okF = mk123('m3055_exec_ok.ming', [
        'fn probe() -> bool with exec(allow = ["git", "make"]) { return true; }',
        'fn main() with exec(allow = ["make", "git"]), io { print(str(probe())); }',
      ].join('\n'));
      const badF = mk123('m3055_exec_bad.ming', [
        'fn probe() -> bool with exec(allow = ["git", "make"]) { return true; }',
        'fn main() with exec(allow = ["git"]), io { print(str(probe())); }',
      ].join('\n'));
      const bareF = mk123('m3055_exec_bare.ming', [
        'fn probe() -> bool with exec { return true; }',
        'fn main() with exec(allow = ["git"]), io { print(str(probe())); }',
      ].join('\n'));
      const ok = codes123(okF);
      const bad = codes123(badF);
      const bare = codes123(bareF);
      check('v123.59:M3055 exec allow 子集——caller ⊇ callee(乱序)✓ exit 0;超集 → 恰 1 条 M3055(消息 exec(allow = ["git", "make"]) 数组字面量形态 + 以下命令不可证明覆盖: "make");被调方裸 exec → M3055 无界(裸)',
        ok.r.code === 0 && ok.ds.length === 0
        && bad.r.code === 1 && mOf(bad.ds, 'M3055').length === 1
        && msgOf(bad.ds, 'M3055').includes('效果 exec 参数包含失败:被调方 "probe" 需要 exec(allow = ["git", "make"]),调用方 "main" 仅授予 exec(allow = ["git"])——以下命令不可证明覆盖: "make"')
        && bare.r.code === 1 && mOf(bare.ds, 'M3055').length === 1
        && msgOf(bare.ds, 'M3055').includes('被调方 "probe" 的 exec 为无界(裸)'),
        `ok=${ok.r.code} bad=${bad.r.code}/${msgOf(bad.ds, 'M3055')} bare=${bare.r.code}/${msgOf(bare.ds, 'M3055')}`);
    }

    // ---- v123.60:M3055 消费链——impl 方法(net)+ 本地函数(exec)双域 ----
    {
      const f = mk123('m3055_chain.ming', [
        'trait P { fn go(self) -> bool; }',
        'struct S { v: i64, }',
        'impl P for S { fn go(self) -> bool with net(host = "a.com") { return true; } }',
        'fn main() with io, net(host = "b.com"), exec(allow = ["git"]) {',
        '    let s = S { v: 1 };',
        '    let ok1 = s.go();',
        '    fn lf() with exec(allow = ["make"]) { return 1; }',
        '    let ok2 = lf();',
        '    print(str(ok1) + str(ok2));',
        '}',
      ].join('\n'));
      const { r, ds } = codes123(f);
      const m = mOf(ds, 'M3055');
      check('v123.60:M3055 消费链双域——impl 方法 net(host = "a.com") vs caller b.com → M3055(net 域消息);本地函数 exec(allow = ["make"]) vs caller ["git"] → M3055(exec 域消息);恰 2 条,域各 1(方法/本地函数调用点同口径)',
        r.code === 1 && m.length === 2
        && m.some((d) => d.message.includes('效果 net 参数包含失败') && d.message.includes('需要 net(host = "a.com")'))
        && m.some((d) => d.message.includes('效果 exec 参数包含失败') && d.message.includes('需要 exec(allow = ["make"])')),
        `code=${r.code} m=${msgOf(ds, 'M3055')}`);
    }

    // ---- v123.61:proc 域别名——with exec(allow=...) 单独授权 proc.exec;with proc = 裸名无界 ----
    {
      const f1 = mk123('alias_standalone.ming', 'fn main() with io, exec(allow = ["git"]) { print("x"); }');
      const f2 = mk123('alias_bareproc.ming', [
        'fn probe() -> bool with exec(allow = ["git"]) { return true; }',
        'fn main() with proc, io { print(str(probe())); }',
      ].join('\n'));
      const r1 = codes123(f1);
      const r2 = codes123(f2);
      check('v123.61:proc 域别名(ADR-022 §2;roadmap §6.2 原文语法)——with exec(allow = ["git"]) 单独声明即授权 proc 域内建(域别名:required proc ← with exec 满足)exit 0;with proc 调用 exec 参数化 fn = 裸名无界(M3029 面别名 + 包含判定跳过)exit 0',
        r1.r.code === 0 && r1.ds.length === 0 && r2.r.code === 0 && r2.ds.length === 0,
        `r1=${r1.r.code}/${JSON.stringify(r1.ds)} r2=${r2.r.code}/${JSON.stringify(r2.ds)}`);
    }

    // ---- v123.62:零破坏锚——裸 net/exec 程序双引擎 run 输出逐字节 ----
    {
      const f = mk123('bare_netexec.ming', 'fn main() with io, net, exec { print("bare-ok"); }');
      const a = runMing(['run', f], { cwd: dir123 });
      const b = runMing(['run', f, '--tree'], { cwd: dir123 });
      const j = runMing(['check', f, '--json']);
      check('v123.62:零破坏锚——裸 net/exec(无参)程序双引擎 run 输出逐字节("bare-ok")且 check --json 零诊断(裸名 = 无界授权,AST 节点无 params 键,既有程序零变化;ADR-022 §1)',
        a.code === 0 && b.code === 0 && a.stdout === b.stdout && a.stdout === 'bare-ok\n' && j.code === 0,
        `a=${a.code}/${JSON.stringify(a.stdout)} b=${b.code} j=${j.code}`);
    }

    // ---- v123.63:运行时 M3056——URL 解析失败 fail-closed(消息逐字 + exit 101 + 双引擎) ----
    {
      const f = mk123('rt_net_pf.ming', 'fn main() with io, net(host = "api.example.com") { let r = std.net.http_get("http:///x"); print(str(r.is_err())); }');
      const a = runMing(['run', f], { cwd: dir123 });
      const b = runMing(['run', f, '--tree'], { cwd: dir123 });
      const msg = 'error M3056[net-host-denied]: net host 解析失败: 函数 main 请求 URL "http:///x"(fail-closed),活跃授权集 [net(host = "api.example.com")];提示:URL 须形如 scheme://host/...,在 with net(host = "...") 声明中加入该 host';
      check('v123.63:M3056 URL 解析失败 fail-closed——http:///x(空 host)在连接前具名 panic,消息逐字(解析失败/fail-closed/活跃授权集/提示)+ exit 101 + 双引擎 stderr 逐字节一致(不真连网络)',
        a.code === 101 && b.code === 101 && a.stderr === b.stderr
        && a.stderr.includes(msg)
        && a.stderr.includes('调用栈(Ming 层,最新在前):') && a.stderr.includes('  at main ('),
        `a=${a.code} b=${b.code} err1=${JSON.stringify(a.stderr.split('\n')[0])}`);
    }

    // ---- v123.64:运行时 M3056——host 越权(连接前拒绝,不真连) ----
    {
      const f = mk123('rt_net_evil.ming', 'fn main() with io, net(host = "api.example.com") { let r = std.net.http_get("http://evil.example/x"); print(str(r.is_err())); }');
      const a = runMing(['run', f], { cwd: dir123 });
      const b = runMing(['run', f, '--tree'], { cwd: dir123 });
      const msg = 'error M3056[net-host-denied]: net host 未授权: 函数 main 请求 host "evil.example"(URL "http://evil.example/x"),活跃授权集 [net(host = "api.example.com")];提示:在 with net(host = "...") 声明中加入该 host';
      check('v123.64:M3056 host 越权——evil.example ∉ 授权集,门在连接前 panic(实测不发起真实请求),消息逐字(URL host 段提取:":" 之后至首个 /)+ exit 101 + 双引擎逐字节',
        a.code === 101 && b.code === 101 && a.stderr === b.stderr && a.stderr.includes(msg),
        `a=${a.code} b=${b.code} err1=${JSON.stringify(a.stderr.split('\n')[0])}`);
    }

    // ---- v123.65:运行时 M3057——正例(真实 exec)/ 基名剥离 / 越权拒(消息逐字 + 双引擎) ----
    {
      const okF = mk123('rt_exec_ok.ming', 'fn main() with io, exec(allow = ["git"]) { let r = std.proc.exec("git", ["--version"]); print(str(r.is_ok())); }');
      const stripF = mk123('rt_exec_strip.ming', 'fn main() with io, exec(allow = ["git"]) { let r = std.proc.exec("/nonexistent-b23/git", ["--version"]); print(str(r.is_err())); }');
      const badF = mk123('rt_exec_bad.ming', 'fn main() with io, exec(allow = ["git"]) { let r = std.proc.exec("make", ["--version"]); print(str(r.is_ok())); }');
      const okA = runMing(['run', okF], { cwd: dir123 });
      const okB = runMing(['run', okF, '--tree'], { cwd: dir123 });
      const strip = runMing(['run', stripF], { cwd: dir123 });
      const badA = runMing(['run', badF], { cwd: dir123 });
      const badB = runMing(['run', badF, '--tree'], { cwd: dir123 });
      const msg = 'error M3057[exec-cmd-denied]: exec 命令未授权: 函数 main 请求 "make",活跃授权集 [exec(allow = ["git"])];提示:在 with exec(allow = ["..."]) 声明中加入该命令(按 argv 首参基名匹配:"git" 与 "/usr/bin/git" 皆匹配 "git")';
      check('v123.65:M3057 运行时——正例 exec("git", ["--version"]) with allow ["git"] 双引擎 exit 0 输出 true;基名剥离("/nonexistent-b23/git" → 基名 "git" 过门不 panic;命令不存在经既有 procExec 渲染 Ok(exit -1) → is_err false,门通过即剥离成立);越权 make → 消息逐字 + exit 101 + 双引擎逐字节',
        okA.code === 0 && okB.code === 0 && okA.stdout === okB.stdout && okA.stdout === 'true\n'
        && strip.code === 0 && strip.stdout === 'false\n' && !strip.stderr.includes('M3057')
        && badA.code === 101 && badB.code === 101 && badA.stderr === badB.stderr && badA.stderr.includes(msg),
        `ok=${okA.code}/${JSON.stringify(okA.stdout)} strip=${strip.code}/${JSON.stringify(strip.stdout)} bad=${badA.code} err1=${JSON.stringify(badA.stderr.split('\n')[0])}`);
    }

    // ---- v123.66:spawn 底层穿透——子任务 exec 授权域经 join Err 回传(消息逐字,双引擎) ----
    {
      const f = mk123('rt_spawn_exec.ming', [
        'fn wdenied() -> i64 with io, exec(allow = ["git"]) {',
        '    let _ = std.proc.exec("make", ["--version"]);',
        '    return 9;',
        '}',
        'fn main() with io, sync {',
        '    let h = std.sync.spawn(wdenied);',
        '    match std.sync.join(h) { Ok(_) => print("j:ok"), Err(e) => print("j:err:" + e) }',
        '}',
      ].join('\n'));
      const a = runMing(['run', f], { cwd: dir123 });
      const b = runMing(['run', f, '--tree'], { cwd: dir123 });
      check('v123.66:spawn 底层穿透(ADR-022 §2)——子任务帧 = 被孵化函数自己的声明集,proc.exec 在 worker 内经同一 callStd 强制点 → M3057 panic 消息经 join Err 回传逐字(exec 命令未授权: 函数 wdenied 请求 "make"),外层存活 exit 0;双引擎 stdout 逐字节',
        a.code === 0 && b.code === 0 && a.stdout === b.stdout
        && a.stdout.startsWith('j:err:exec 命令未授权: 函数 wdenied 请求 "make",活跃授权集 [exec(allow = ["git"])];提示:'),
        `a=${a.code} out=${JSON.stringify(a.stdout)}`);
    }

    // ---- v123.67:AOT wire——exec 参数化进产物 effectParams(按键展开通用);net 程序 build 回退源码 ----
    {
      const proj = mkProj123('v123proj_b3', 'fn main() with io, exec(allow = ["git"]) { let r = std.proc.exec("git", ["--version"]); print(str(r.is_ok())); }');
      const b1 = buildProj123(proj);
      const art = path.join(proj, 'dist', 'app.bytecode.json');
      const txt = fs.existsSync(art) ? fs.readFileSync(art, 'utf8') : '';
      const okRun = runDist123(proj);
      fs.writeFileSync(path.join(proj, 'main.ming'), 'fn main() with io, exec(allow = ["make"]) { let r = std.proc.exec("git", ["--version"]); print(str(r.is_ok())); }\n', 'utf8');
      const b2 = buildProj123(proj);
      const denyRun = runDist123(proj);
      const projNet = mkProj123('v123proj_b3net', 'fn main() with io, net(host = "a.com") { print("x"); }');
      const bNet = buildProj123(projNet);
      check('v123.67:AOT wire(按键展开通用性,artifact.js 零改动)——exec 参数化程序 build 产物 sig.effectParams = {"exec":["git"]}(模块 fn 授权随产物);产物 run 授权内 exit 0 true;重建越权产物(allow ["make"])run → M3057 exit 101(产物渲染 M3057: 前缀,v123.35 口径);net 程序 build 一律回退源码模式(既有保守规则,usesNet 先例)',
        b1.code === 0 && txt.includes('"effectParams":{"exec":["git"]}')
        && okRun.code === 0 && okRun.stdout === 'true\n'
        && b2.code === 0 && denyRun.code === 101 && (denyRun.stderr || '').includes('M3057')
        && bNet.code === 0 && (bNet.stderr || '').includes('源码模式'),
        `b1=${b1.code} wire=${txt.includes('"effectParams":{"exec":["git"]}') ? 'hit' : 'miss'} ok=${okRun.code}/${JSON.stringify(okRun.stdout)} deny=${denyRun.code}/${JSON.stringify((denyRun.stderr || '').split('\n')[0])} bNet=${bNet.code}/${JSON.stringify((bNet.stderr || '').split('\n')[0])}`);
    }
  }

  // ---- v123.68–69:三域收口锚(架构师收口:fmt 三域回显/产物三域 wire)----
  {
    // v123.68 fmt 三域回显(net/exec 参数此前被静默剥除 = 越权扩为无界,fmt 数据丢失同族)
    const f68 = mk123('fmt_tri.ming', [
      'fn probe() -> i64 with fs("demo_data/"), net(host = "api.example.com"), exec(allow = ["git", "make"]) {',
      '    return 0;',
      '}',
    ].join('\n'));
    const w68a = runMing(['fmt', f68, '--write']);
    const w68b = runMing(['fmt', f68, '--check']);
    const src68 = fs.readFileSync(f68, 'utf8');
    check('v123.68:fmt 三域回显——fs 位置参数/net(host = ...)/exec(allow = [...]) --write 无损 + --check 幂等(此前 net/exec 参数静默剥除 = 越权扩为无界,数据丢失锚)',
      w68a.code === 0 && w68b.code === 0 && src68.includes('net(host = "api.example.com")')
      && src68.includes('exec(allow = ["git", "make"])') && src68.includes('fs("demo_data/")'),
      `a=${w68a.code} b=${w68b.code} src=${JSON.stringify(src68.slice(0, 120))}`);
    // ---- v123.69:产物三域 wire(项目模式 build;模块 fn sig 双域 + 本地 fn 记录 execAuth)----
      const chrRep123 = () => String.fromCharCode(92) + 'n'; // JS 源内换行转义(零反斜杠字面量构造)
  {
    const proj69 = path.join(dir123, 'tri_proj');
    fs.mkdirSync(proj69, { recursive: true });
    fs.writeFileSync(path.join(proj69, 'ming.toml'), ['[project]', 'name = "tri"', 'version = "0.1.0"', 'entry = "main.ming"', ''].join(String.fromCharCode(10)), 'utf8');
    fs.writeFileSync(path.join(proj69, 'main.ming'), ['use std.fs;', '', 'fn helper() -> i64 with io, exec(allow = ["git"]) {', '    return 1;', '}', '', 'fn main() -> i64 with io, fs("demo_data/"), exec(allow = ["git"]) {', '    let _ = std.fs.read_file("demo_data/hello.txt");', '    print(str(helper()));', '    return 0;', '}'].join(String.fromCharCode(10)), 'utf8');
    const b69 = runMing(['build'], { cwd: proj69 });
    let j69 = null;
    try { j69 = JSON.parse(fs.readFileSync(path.join(proj69, 'dist', 'app.bytecode.json'), 'utf8')); } catch { /* 下条具名失败 */ }
    const mainSig69 = (j69?.functions ?? []).find((f) => f.name === 'main');
    const helperFn69 = (j69?.functions ?? []).find((f) => f.name === 'helper');
    const r69src = spawnT(process.execPath, [path.join(proj69, 'dist', 'ming-app.mjs')], { cwd: proj69, encoding: 'utf8', timeout: 60000 });
    check('v123.69:产物三域 wire——模块 fn sig.effectParams 含 fs+exec 双域(helper 亦经 sig 携 exec;本地 fn 记录三域 wire 同 compiler 机制,fs 域已由 v123.36 锚定,net 程序恒源码回退无产物锚——v0.62 惯例如实登记);产物运行 exit 0 输出 1',
      b69.code === 0 && j69 !== null && mainSig69 && helperFn69
      && mainSig69.sig && mainSig69.sig.effectParams && mainSig69.sig.effectParams.fs && mainSig69.sig.effectParams.exec
      && helperFn69.sig && helperFn69.sig.effectParams && helperFn69.sig.effectParams.exec && helperFn69.sig.effectParams.exec.includes('git')
      && (j69?.functions ?? []).every((f) => f.name !== '<闭包>')
      && r69src.code === 0 && (r69src.stdout || '').includes('1'),
      `b=${b69.code} mainEp=${JSON.stringify(mainSig69?.sig?.effectParams)} helperEp=${JSON.stringify(helperFn69?.sig?.effectParams)} run=${r69src.code}/${JSON.stringify((r69src.stdout || '').slice(0, 40))}`);
  }
  }

  // ---- v123.70–78:net scheme 参数(P1 6.2 batch 4,ADR-023 §3;v1.12.0)----
  // 语法:with net(host = "h", scheme = "https")——scheme 键放行(值 = 纯字符串字面量,
  //   注入卫生同 host;多 scheme = 并集声明序去重);仅 net 接受 scheme 键(fs/exec 具名 M2008)。
  // checker:M3055 扩 net-scheme 域(effectParams Map 键 'net-scheme')——集合包含精确相等;
  //   裁决口径:调用方未声明 scheme 键 = 任意 scheme 授权(覆盖一切,向后兼容零破坏);
  //   被调方参数化 net 未声明 scheme = 任意 scheme 请求(无界要求,窄授权调用方 M3055);
  //   被调方裸 net 由 host 域 M3055 具名,scheme 域不双报。
  // interp:netGate host 检查后追加 scheme 检查(URL scheme 段 = "://" 之前,大小写不敏感
  //   比较;N-1 修复时与 WHATWG 规范化统一,消息仍展示原文;初始门在连接前;重定向逐跳
  //   复核见 §150/plan §29);无 scheme 声明 = 任意 scheme 放行(零破坏锚——既有
  //   M3056 三消息形态逐字节不变);scheme 活跃时 host 拒绝消息追加 scheme 信息段。
  // 承载:scheme 授权随 netAuth host 数组非枚举 schemes 属性入帧授权栈(vm.js 盲推零改动;
  //   VM 本地 fn 帧经 collectLocalAuthTable 副表,scheme 参与同名冲突检测)。AOT:net 程序
  //   build 恒源码回退(v0.62 惯例),产物面无 scheme(v123.67 锚同源)。
  {
    // v123.70 parser 正例 + fmt 回显——net(host+scheme) 混列/多 scheme 并集/fmt 无损幂等
    {
      const f = mk123('sch_pos.ming', [
        'fn probe() -> bool with net(host = "api.example.com", scheme = "https") { return true; }',
        'fn probe2() -> bool with net(scheme = "http"), net(host = "a.com", scheme = "https"), net(scheme = "https") { return true; }',
        'fn main() -> i64 with io, net(host = "api.example.com", scheme = "https"), net(host = "a.com", scheme = "http", scheme = "https") { print(str(probe()) + str(probe2())); return 0; }',
      ].join('\n'));
      const { r, ds } = codes123(f);
      const w = runMing(['fmt', f, '--write']);
      const wc = runMing(['fmt', f, '--check']);
      const src = fs.readFileSync(f, 'utf8');
      check('v123.70:parser 正例 scheme——net(host+scheme) 混列 exit 0;多 scheme 并集(跨节点 scheme = "http"+"https" 声明序去重 + 重复 scheme 键去重)exit 0;fmt --write 无损(scheme = "..." 自然回显)+ --check 幂等',
        r.code === 0 && ds.length === 0 && w.code === 0 && wc.code === 0
        && src.includes('net(host = "api.example.com", scheme = "https")')
        && src.includes('net(scheme = "http")') && src.includes('net(scheme = "https")')
        && src.includes('net(host = "a.com", scheme = "http", scheme = "https")'),
        `code=${r.code} ds=${JSON.stringify(ds)} w=${w.code}/${wc.code} src=${JSON.stringify(src.slice(0, 200))}`);
    }

    // v123.71 parser 具名拒绝矩阵——scheme 键仅 net 接受 + 非字面量/插值 M2001
    {
      const f1 = mk123('sch_neg_unknown.ming', 'fn a() with net(unknown = "x") { }');
      const f2 = mk123('sch_neg_fs.ming', 'fn a() with fs(scheme = "x") { }');
      const f3 = mk123('sch_neg_exec.ming', 'fn a() with exec(scheme = ["x"]) { }');
      const f4 = mk123('sch_neg_nonlit.ming', 'fn a() with net(scheme = 42) { }');
      const f5 = mk123('sch_neg_interp.ming', 'fn a() with net(scheme = "\\{x}") { }');
      const r1 = codes123(f1);
      const r2 = codes123(f2);
      const r3 = codes123(f3);
      const r4 = codes123(f4);
      const r5 = codes123(f5);
      check('v123.71:parser 具名拒绝 scheme——net(unknown = "x") → 恰 1 条 M2008 "仅支持 host 与 scheme 键";fs(scheme = "x") → M2008 "不支持键名参数";exec(scheme = ["x"]) → M2008 "仅支持 allow 键";net(scheme = 42) → M2001 "scheme 参数必须是字符串字面量";net(scheme = "\\{x}") → M2001 "不允许插值"(注入卫生同 host;各 form 非法键不入 params)',
        r1.r.code === 1 && mOf(r1.ds, 'M2008').length === 1 && msgOf(r1.ds, 'M2008').includes('效果 "net" 仅支持 host 与 scheme 键(ADR-022 §1/ADR-023 §3),得到 "unknown"')
        && r2.r.code === 1 && mOf(r2.ds, 'M2008').length === 1 && msgOf(r2.ds, 'M2008').includes('不支持键名参数')
        && r3.r.code === 1 && mOf(r3.ds, 'M2008').length === 1 && msgOf(r3.ds, 'M2008').includes('效果 "exec" 仅支持 allow 键(ADR-022 §1),得到 "scheme"')
        && r4.r.code === 1 && mOf(r4.ds, 'M2001').some((d) => d.message.includes('效果 "net" 的 scheme 参数必须是字符串字面量'))
        && r5.r.code === 1 && mOf(r5.ds, 'M2001').some((d) => d.message.includes('必须是纯字符串字面量,不允许插值')),
        `r1=${msgOf(r1.ds, 'M2008')} r2=${msgOf(r2.ds, 'M2008')} r3=${msgOf(r3.ds, 'M2008')} r4=${JSON.stringify(mOf(r4.ds, 'M2001').map((d) => d.message))} r5=${JSON.stringify(mOf(r5.ds, 'M2001').map((d) => d.message))}`);
    }

    // v123.72:M3055 scheme 域矩阵——包含 ✓ / 不覆盖 → M3055(域消息 + scheme 显示)/ host 不覆盖仍拒
    {
      const okF = mk123('sch_m3055_ok.ming', [
        'fn probe() -> bool with net(host = "api.example.com", scheme = "https") { return true; }',
        'fn main() -> i64 with io, net(host = "api.example.com", scheme = "https") { print(str(probe())); return 0; }',
      ].join('\n'));
      const badF = mk123('sch_m3055_bad.ming', [
        'fn probe() -> bool with net(host = "api.example.com", scheme = "http") { return true; }',
        'fn main() -> i64 with io, net(host = "api.example.com", scheme = "https") { print(str(probe())); return 0; }',
      ].join('\n'));
      const hostF = mk123('sch_m3055_host.ming', [
        'fn probe() -> bool with net(host = "other.com", scheme = "https") { return true; }',
        'fn main() -> i64 with io, net(host = "api.example.com", scheme = "https") { print(str(probe())); return 0; }',
      ].join('\n'));
      const ok = codes123(okF);
      const bad = codes123(badF);
      const host = codes123(hostF);
      check('v123.72:M3055 net scheme 包含——双方 scheme = "https" 覆盖 ✓ exit 0 零诊断;被调方 scheme = "http" → 恰 1 条 M3055 scheme 域消息(效果 net scheme 参数包含失败/需要 net(scheme = "http")/仅授予 net(scheme = "https")/以下 scheme 不可证明覆盖);host 不覆盖仍拒(host 域消息,scheme 域不代偿)',
        ok.r.code === 0 && ok.ds.length === 0
        && bad.r.code === 1 && mOf(bad.ds, 'M3055').length === 1
        && msgOf(bad.ds, 'M3055').includes('效果 net scheme 参数包含失败:被调方 "probe" 需要 net(scheme = "http"),调用方 "main" 仅授予 net(scheme = "https")——以下 scheme 不可证明覆盖: "http"')
        && host.r.code === 1 && mOf(host.ds, 'M3055').length === 1
        && msgOf(host.ds, 'M3055').includes('效果 net 参数包含失败:被调方 "probe" 需要 net(host = "other.com")'),
        `ok=${ok.r.code}/${JSON.stringify(ok.ds)} bad=${bad.r.code}/${msgOf(bad.ds, 'M3055')} host=${host.r.code}/${msgOf(host.ds, 'M3055')}`);
    }

    // v123.73:M3055 裁决口径双向——调用方未声明 scheme = 任意 scheme 授权(覆盖一切);
    // 被调方参数化未声明 scheme = 任意 scheme 请求(窄授权 M3055);被调方裸 net 不双报。
    {
      const coverF = mk123('sch_m3055_cover.ming', [
        'fn probe() -> bool with net(host = "api.example.com", scheme = "https") { return true; }',
        'fn main() -> i64 with io, net(host = "api.example.com") { print(str(probe())); return 0; }',
      ].join('\n'));
      const unboundF = mk123('sch_m3055_unbound.ming', [
        'fn probe() -> bool with net(host = "api.example.com") { return true; }',
        'fn main() -> i64 with io, net(host = "api.example.com", scheme = "https") { print(str(probe())); return 0; }',
      ].join('\n'));
      const bareF = mk123('sch_m3055_bare.ming', [
        'fn probe() -> bool with net { return true; }',
        'fn main() -> i64 with io, net(host = "api.example.com", scheme = "https") { print(str(probe())); return 0; }',
      ].join('\n'));
      const cover = codes123(coverF);
      const unbound = codes123(unboundF);
      const bare = codes123(bareF);
      check('v123.73:M3055 scheme 裁决口径——被调方声明 scheme 而调用方未声明 → 覆盖成立 exit 0 零诊断(向后兼容锚);被调方参数化 net 未声明 scheme → 恰 1 条 M3055(任意 scheme 请求不可证明覆盖);被调方裸 net → 恰 1 条 M3055 总数(host 域具名,scheme 域不双报)',
        cover.r.code === 0 && cover.ds.length === 0
        && unbound.r.code === 1 && mOf(unbound.ds, 'M3055').length === 1
        && msgOf(unbound.ds, 'M3055').includes('效果 net scheme 参数包含失败:被调方 "probe" 的 net 未声明 scheme 授权(任意 scheme 请求),调用方 "main" 仅授予 net(scheme = "https")——不可证明覆盖')
        && bare.r.code === 1 && mOf(bare.ds, 'M3055').length === 1
        && msgOf(bare.ds, 'M3055').includes('被调方 "probe" 的 net 为无界(裸)'),
        `cover=${cover.r.code}/${JSON.stringify(cover.ds)} unbound=${unbound.r.code}/${msgOf(unbound.ds, 'M3055')} bare=${bare.r.code}/${msgOf(bare.ds, 'M3055')}`);
    }

    // v123.74:interp scheme 放行形态——scheme 授权命中,门通过不 panic;连接对 127.0.0.1:1
    // (保留端口,无监听)快速失败 → Result Err(is_err true)——放行路径成立且不依赖外网。
    {
      const f = mk123('sch_rt_ok.ming', [
        'fn main() -> i64 with io, net(host = "127.0.0.1", scheme = "http") {',
        '    let r = std.net.http_get("http://127.0.0.1:1/x");',
        '    print(str(r.is_err()));',
        '    return 0;',
        '}',
      ].join('\n'));
      const a = runMing(['run', f], { cwd: dir123 });
      const b = runMing(['run', f, '--tree'], { cwd: dir123 });
      check('v123.74:interp scheme 放行——scheme = "http" 授权命中 http://127.0.0.1:1/x(URL scheme 段 "http" ∈ 授权集),门通过不 panic;连接保留端口 1 快速失败 → is_err true exit 0(真实执行面但无外网依赖);双引擎 stdout 逐字节',
        a.code === 0 && b.code === 0 && a.stdout === b.stdout && a.stdout === 'true\n' && !a.stderr.includes('M3056'),
        `a=${a.code}/${JSON.stringify(a.stdout)} b=${b.code}/${JSON.stringify(b.stdout)} err=${JSON.stringify(a.stderr.split('\n')[0])}`);
    }

    // v123.75:interp scheme 越权 → M3056(消息逐字 + exit 101 + 双引擎;门在连接前,
    // 127.0.0.1:1 保留端口保证即使判定翻转也不产生真实流量)。
    {
      const f = mk123('sch_rt_deny.ming', [
        'fn main() -> i64 with io, net(host = "127.0.0.1", scheme = "https") {',
        '    let r = std.net.http_get("http://127.0.0.1:1/x");',
        '    print(str(r.is_err()));',
        '    return 0;',
        '}',
      ].join('\n'));
      const a = runMing(['run', f], { cwd: dir123 });
      const b = runMing(['run', f, '--tree'], { cwd: dir123 });
      const msg = 'error M3056[net-host-denied]: net scheme 未授权: 函数 main 请求 URL "http://127.0.0.1:1/x",活跃授权集 [net(host = "127.0.0.1")],请求 scheme "http",活跃 scheme 授权集 [net(scheme = "https")];提示:在 with net(scheme = "...") 声明中加入该 scheme(不声明 scheme 键 = 任意 scheme 授权)';
      check('v123.75:interp scheme 越权——请求 scheme "http" ∉ scheme 授权集 ["https"],host 门通过后 scheme 门连接前 panic(消息含 请求 scheme/活跃 scheme 授权集/提示),exit 101 + 双引擎 stderr 逐字节(不真连网络)',
        a.code === 101 && b.code === 101 && a.stderr === b.stderr && a.stderr.includes(msg),
        `a=${a.code} b=${b.code} err1=${JSON.stringify(a.stderr.split('\n')[0])}`);
    }

    // v123.76:scheme 活跃时 host 越权消息追加 scheme 信息段(模板:,请求 scheme "<s>",
    // 活跃 scheme 授权集 [net(scheme = "..."), ...])——一段式模板,host 信息在前不丢失。
    {
      const f = mk123('sch_rt_hostseg.ming', [
        'fn main() -> i64 with io, net(host = "api.example.com", scheme = "https") {',
        '    let r = std.net.http_get("http://evil.example:1/x");',
        '    print(str(r.is_err()));',
        '    return 0;',
        '}',
      ].join('\n'));
      const a = runMing(['run', f], { cwd: dir123 });
      const b = runMing(['run', f, '--tree'], { cwd: dir123 });
      const msg = 'error M3056[net-host-denied]: net host 未授权: 函数 main 请求 host "evil.example"(URL "http://evil.example:1/x"),活跃授权集 [net(host = "api.example.com")],请求 scheme "http",活跃 scheme 授权集 [net(scheme = "https")];提示:在 with net(host = "...") 声明中加入该 host';
      check('v123.76:M3056 host 越权 + scheme 段追加——scheme 活跃帧内 host 拒绝消息逐字含追加段(,请求 scheme "http",活跃 scheme 授权集 [net(scheme = "https")]),host 信息段形态与 v123.64 同构;exit 101 + 双引擎逐字节(连接前,不真连)',
        a.code === 101 && b.code === 101 && a.stderr === b.stderr && a.stderr.includes(msg),
        `a=${a.code} b=${b.code} err1=${JSON.stringify(a.stderr.split('\n')[0])}`);
    }

    // v123.77:零破坏锚 + 无 scheme 授权放行——既有 net(host = ...) 程序 M3056 消息逐字节
    // 不变(不含 scheme 段);未声明 scheme 键 = 任意 scheme(http/https 皆放行形态)。
    {
      const zl = mk123('sch_zero.ming', 'fn main() with io, net(host = "api.example.com") { let r = std.net.http_get("http://evil.example/x"); print(str(r.is_err())); }');
      const a = runMing(['run', zl], { cwd: dir123 });
      const b = runMing(['run', zl, '--tree'], { cwd: dir123 });
      const msg64 = 'error M3056[net-host-denied]: net host 未授权: 函数 main 请求 host "evil.example"(URL "http://evil.example/x"),活跃授权集 [net(host = "api.example.com")];提示:在 with net(host = "...") 声明中加入该 host';
      const httpF = mk123('sch_any_http.ming', [
        'fn main() -> i64 with io, net(host = "127.0.0.1") {',
        '    let r1 = std.net.http_get("http://127.0.0.1:1/x");',
        '    let r2 = std.net.http_get("https://127.0.0.1:1/x");',
        '    print(str(r1.is_err()) + str(r2.is_err()));',
        '    return 0;',
        '}',
      ].join('\n'));
      const c = runMing(['run', httpF], { cwd: dir123 });
      const d = runMing(['run', httpF, '--tree'], { cwd: dir123 });
      check('v123.77:零破坏锚 + 任意 scheme 放行——无 scheme 声明帧的 M3056 消息与 v123.64 逐字节(不含 "请求 scheme" 段);未声明 scheme 键 → http 与 https 皆过门(连接保留端口 1 快速失败 is_err,放行面成立),双引擎 stdout 逐字节',
        a.code === 101 && b.code === 101 && a.stderr === b.stderr && a.stderr.includes(msg64) && !a.stderr.includes('请求 scheme')
        && c.code === 0 && d.code === 0 && c.stdout === d.stdout && c.stdout === 'truetrue\n' && !c.stderr.includes('M3056'),
        `a=${a.code}/${JSON.stringify(a.stderr.split('\n')[0])} c=${c.code}/${JSON.stringify(c.stdout)} d=${d.code}/${JSON.stringify(d.stdout)}`);
    }

    // v123.78:本地函数 scheme 帧(VM collectLocalAuthTable 副表路径)——静态包含 ✓ 后,
    // lf 内 http 请求 scheme 越权 → M3056 报 函数 lf(帧 = 被调方声明集),双引擎逐字节。
    {
      const f = mk123('sch_lf.ming', [
        'fn main() -> i64 with io, net(host = "127.0.0.1", scheme = "https") {',
        '    fn lf() -> i64 with net(host = "127.0.0.1", scheme = "https") {',
        '        let r = std.net.http_get("http://127.0.0.1:1/x");',
        '        let _ = r;',
        '        return 1;',
        '    }',
        '    let r2 = lf();',
        '    let _ = r2;',
        '    return 0;',
        '}',
      ].join('\n'));
      const j = runMing(['check', f, '--json']);
      const a = runMing(['run', f], { cwd: dir123 });
      const b = runMing(['run', f, '--tree'], { cwd: dir123 });
      const msg = 'error M3056[net-host-denied]: net scheme 未授权: 函数 lf 请求 URL "http://127.0.0.1:1/x",活跃授权集 [net(host = "127.0.0.1")],请求 scheme "http",活跃 scheme 授权集 [net(scheme = "https")];提示:在 with net(scheme = "...") 声明中加入该 scheme(不声明 scheme 键 = 任意 scheme 授权)';
      check('v123.78:本地函数 scheme 帧——静态 M3055 绿(host+scheme 双覆盖,check exit 0);VM 字节码本地 fn 帧经 collectLocalAuthTable 副表携 scheme 授权(与 tree decl.effects 同源)→ lf 内 scheme 越权 M3056 消息逐字(函数 lf),exit 101 + 双引擎 stderr 逐字节',
        j.code === 0 && a.code === 101 && b.code === 101 && a.stderr === b.stderr && a.stderr.includes(msg),
        `j=${j.code} a=${a.code} b=${b.code} err1=${JSON.stringify(a.stderr.split('\n')[0])}`);
    }
  }
}

