// ===================== 79. v0.76:第五崩面收口(call-arg 嵌套守卫盲视)+ fix 处方扩面 =====================
secBegin('79');
// 文件所有权:§79 = 本区全部用例。改动面:src/parser.js(parsePostfix 三重入点守卫)+
// src/checker.js(M3002 let/const 标注位 fix + annotationFixType 助手)——零新增 M 码,
// 零新 fix 协议(沿 v0.44 d.fix = {start,end,replacement})。
//   ① 第五崩面(v0.75 §5.1 RED FLAG:call-arg 嵌套 ~240/250 层 Parser 裸 RangeError,
//     pre-existing 两版本一致):根因 = parsePostfix 循环内的 parseExpr 完整重入(调用实参
//     `f(` / 下标 `v[` / postfix 结构体字面量链 `a.b{`)发生在 parsePrimary 返回**之后**,
//     exprDepth 已递减——嵌套深度不累积而 JS 栈照常增长,120 阈值守卫形同虚设(v0.73
//     头注把"调用嵌套"归入"经 parsePrimary 的形态"系误判,已修正)。修复 = 三重入点
//     配对登记(try/finally 纪律同 parseUnary/parseIf/parseBlock,v0.73 先例)。
//     实测裸崩点(2026-11-17 本机 Node v24.11.0/win32-x64,全管线 check 二分校准到个位):
//     call 253(252 存活/253 崩)/index 253/postfix 字面量链 243——RED FLAG 的 "~240/250"
//     与本实测吻合(形态差异 ±个位)。
//   ② 有效合法边界(函数体内 let 位,计数确定性 = 与机器无关的纯计数算术):
//     fn 体块贡献 1 层(parseBlock 挂点),实参重入每层 +1,内层 parsePrimary 叶子瞬时
//     +1——118 层存活(叶子峰值 120 不超阈)/119 层触发 M2001(叶子峰值 121>120)。
//     守卫触达点栈深 ≈ 裸崩点的 47%(v0.73 审查口径 53-55% 同源,跨机余量:V8 帧大小
//     ±30% 浮动下守卫点栈深仍 < 裸崩点栈深,guard 先于裸崩恒成立)。
//   ③ fix 处方扩面(77 码中 M2002/M3029/M3001 三族之后的新族):M3002 let/const 标注位
//     "把声明类型改为实际类型"处方——替换域 = 标注首 token 起、初始化表达式首 token 止
//     (类型 AST span 只覆盖首 token,标注全文末尾不可机械取得,故以 init 起点为右界,
//     替换文本自带 " = ")。不可标注形态(未解析 var/never/unit/空元组/带效果 fn 类型/
//     enum ctor/元类型)由 annotationFixType 判 null;declared 含 Untrusted 一律不给
//     (摘标注即洗白旁路,M3049 直传位 remedy 措辞纪律同源);实参位 M3002 不在本扩面。
//     M2002 块未闭合:收尾 "}" 机械定位于 eof 插入(诊断 span 已指向未闭合块的 "{";
//     多重未闭合逐轮收敛);仅挂 fix 字段,控制流与诊断计数不变(v73.5 恰 1 条断言不受影响)。
//   ④ 既有嵌套测试(§76 全部/§78 全部)零校准:既有语料全部为括号/一元/裸块/else-if/
//     if-expr/插值/类型/模式形态,无深 call-arg/index/postfix 字面量链——三重入点挂点
//     对其深度贡献为零(v76.2 括号 100 层/v78.6 合法面 32 文件同套件复跑锁零回归)。
{
  const dir79 = path.join(TMP, 'v79');
  fs.mkdirSync(dir79, { recursive: true });
  const m79 = (name, src) => { const f = path.join(dir79, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const chk79 = (p) => {
    const r = runMing(['check', p, '--json']);
    let j = null;
    try { j = JSON.parse(r.stdout); } catch { /* 裸栈崩溃形态 → j=null,由断言点名 */ }
    return { code: r.code, j, out: r.stdout + r.stderr };
  };
  const crash79 = (res) => res.out.includes('Maximum call stack') || res.out.includes('RangeError');
  const deepMsg79 = (res) => (res.j && res.j.diagnostics || []).filter((d) => d.code === 'M2001' && (d.message || '').includes('嵌套过深'));
  const M2001_MSG = '表达式嵌套过深(>120 层);提示:拆分嵌套结构或引入中间绑定'; // v0.73 文案逐字口径
  // 语料生成器(RED FLAG 基线 .zcode/v76/nested_*.ming 同形态;层次可参数化)。
  // 注意 return 0:main 的 i64 返回值即进程退出码(v0.69 #65 惯用法),语料深求值结果
  // 非零会让合法层位的 `ming run` 以 exit 1"成功返回"——合法面断言必须 return 0。
  const callArgSrc79 = (n) => 'fn f(x: i64) -> i64 { return x + 0; }\nfn main() -> i64 { let x: i64 = ' + 'f('.repeat(n) + '1' + ')'.repeat(n) + '; return 0; }\n';
  const indexSrc79 = (n) => 'fn main() -> i64 { let v: Vec[i64] = [1, 2, 3]; let x: i64 = ' + 'v['.repeat(n) + '0' + ']'.repeat(n) + '; return 0; }\n';
  const postStructSrc79 = (n) => 'struct S { f: S }\nfn main() -> i64 { let z: i64 = ' + 'a.b{f: '.repeat(n) + 'S{}' + '}'.repeat(n) + '.f; return z; }\n';
  // v44 同款 applyFix(§79 本地副本;§39 的 applyFix 在其分节块内不可见)
  const applyFix79 = (src, fix) => {
    const lines = src.split('\n');
    const off = (p) => { let o = 0; for (let i = 0; i < p.line - 1; i++) o += lines[i].length + 1; return o + p.col - 1; };
    return src.slice(0, off(fix.start)) + fix.replacement + src.slice(off(fix.end));
  };

  // ---- v79.1:call-arg 250 层(RED FLAG 语料层位,裸崩点 253 之下)→ 稳定 M2001 逐字 ----
  {
    // 改前:该层位 check 通过(守卫盲视——深度不累积);253 层裸 RangeError exit 1。
    // 改后:250 层获得诚实 M2001(>118 合法边界的超限形态统一进稳定诊断),零裸崩。
    const p = m79('v79_1_call250.ming', callArgSrc79(250));
    const res = chk79(p);
    const deep = deepMsg79(res);
    check('v79.1:call-arg 250 层(RED FLAG 层位)——check exit 1 + M2001"表达式嵌套过深(>120 层)"≥1 条且逐条逐字(panic-mode 恢复重解析允许多条),零裸栈崩溃',
      res.code === 1 && res.j !== null && deep.length >= 1
        && deep.every((d) => (d.message || '') === M2001_MSG)
        && !crash79(res),
      `exit=${res.code} json=${res.j !== null} M2001=${deep.length} 裸崩=${crash79(res)} codes=${res.j ? (res.j.diagnostics || []).map((d) => d.code).join(',') : String(res.out).slice(0, 120)}`);
  }

  // ---- v79.2:崩点+10 = 263 层 → M2001 逐字稳定(实测裸崩点 253 的上方)----
  {
    const p = m79('v79_2_call263.ming', callArgSrc79(263));
    const res = chk79(p);
    const deep = deepMsg79(res);
    check('v79.2:call-arg 263 层(实测裸崩点 253 +10)——M2001 ≥1 条且逐条逐字稳定诊断,零裸栈崩溃(裸 RangeError 被 guard 前置消除)',
      res.code === 1 && res.j !== null && deep.length >= 1
        && deep.every((d) => (d.message || '') === M2001_MSG)
        && !crash79(res),
      `exit=${res.code} json=${res.j !== null} M2001=${deep.length} 裸崩=${crash79(res)}`);
  }

  // ---- v79.3:300 层 → 零裸 RangeError(任务 RED FLAG 复核层位)----
  {
    const p = m79('v79_3_call300.ming', callArgSrc79(300));
    const res = chk79(p);
    const deep = deepMsg79(res);
    check('v79.3:call-arg 300 层——M2001 ≥1 条逐字 + 零裸栈崩溃(改前 260 层即裸崩,300 层纳入稳定诊断面)',
      res.code === 1 && res.j !== null && deep.length >= 1
        && deep.every((d) => (d.message || '') === M2001_MSG)
        && !crash79(res),
      `exit=${res.code} json=${res.j !== null} M2001=${deep.length} 裸崩=${crash79(res)}`);
  }

  // ---- v79.4:4000 层极端深度 → 恢复路径终止(不挂起),零裸崩 ----
  {
    const p = m79('v79_4_call4000.ming', callArgSrc79(4000));
    if (process.platform === 'darwin') {
      // arm64 runner 性能环境:4000 层 check 时长逼近/超过 runMing 120s(2026-11-22 mac20 实测超时)——套件超时保护本身在生效,性能环境差异登记跳过
      check('v79.4:call-arg 4000 层(darwin 跳过)', true, 'skip: arm64 runner 4000 层 check 时长逼近/超过 120s——性能环境差异,超时保护机制由 runMing 自身承担');
    } else {
      const res = chk79(p);
      const deep = deepMsg79(res);
      check('v79.4:call-arg 4000 层——check 在 runMing 120s 超时内完成(exit 1)+ M2001 ≥1 条逐字 + 零裸栈崩溃(恢复路径零挂起)',
        res.code === 1 && res.j !== null && deep.length >= 1
          && deep.every((d) => (d.message || '') === M2001_MSG)
          && !crash79(res),
        `exit=${res.code} json=${res.j !== null} M2001=${deep.length} 裸崩=${crash79(res)}`);
    }
  }

  // ---- v79.5:合法边界 118 层 call-arg → 不误伤,check exit 0 零 M 码 ----
  {
    // 计数确定性边界:fn 体块 1 层 + 每层实参重入 +1 + 内层叶子瞬时 +1 → 118 层叶子峰值
    // 120 不超阈(118 与机器无关;机器相关的只是裸崩点,guard 点栈深 ≈ 裸崩点 47% 恒前置)。
    const p = m79('v79_5_call118_ok.ming', callArgSrc79(118));
    const c = chk79(p);
    const r = runMing(['run', p]);
    const mCodes79 = (c.j && c.j.diagnostics || []).filter((d) => /^M/.test(d.code || ''));
    check('v79.5:call-arg 118 层(实测合法边界)——check exit 0 且 run exit 0 且零 M 码诊断(守卫不误伤;改前该深度亦 exit 0,行为不变)',
      c.code === 0 && c.j !== null && mCodes79.length === 0 && r.code === 0 && !crash79(c) && !crash79({ out: r.stdout + r.stderr }),
      `check_exit=${c.code} run_exit=${r.code} codes=${c.j ? (c.j.diagnostics || []).map((d) => d.code).join(',') : '?'} 裸崩=${crash79(c)}`);
  }

  // ---- v79.6:边界 +1 = 119 层 → M2001 恰 1 条(有效边界精确性)----
  {
    const p = m79('v79_6_call119_fire.ming', callArgSrc79(119));
    const res = chk79(p);
    const deep = deepMsg79(res);
    check('v79.6:call-arg 119 层(边界 +1)——check exit 1 + 恰 1 条 M2001 逐字(叶子峰值 121>120;panic-mode 吞语句后剩余实参不再二次超限),零裸栈崩溃',
      res.code === 1 && res.j !== null && deep.length === 1
        && (deep[0].message || '') === M2001_MSG
        && !crash79(res),
      `exit=${res.code} json=${res.j !== null} M2001=${deep.length} 裸崩=${crash79(res)}`);
  }

  // ---- v79.7:index 形态(同盲点同栈形)——118 合法 / 300 层稳定诊断 ----
  {
    const pOk = m79('v79_7a_index118_ok.ming', indexSrc79(118));
    const cOk = chk79(pOk);
    const mCodesOk = (cOk.j && cOk.j.diagnostics || []).filter((d) => /^M/.test(d.code || ''));
    const pDeep = m79('v79_7b_index300.ming', indexSrc79(300));
    const cDeep = chk79(pDeep);
    const deep = deepMsg79(cDeep);
    check('v79.7:index 嵌套(实测裸崩点 253,与 call-arg 同栈形)——118 层合法 exit 0 零 M 码 + 300 层 M2001 ≥1 条逐字,全部零裸栈崩溃',
      cOk.code === 0 && cOk.j !== null && mCodesOk.length === 0 && !crash79(cOk)
        && cDeep.code === 1 && cDeep.j !== null && deep.length >= 1
        && deep.every((d) => (d.message || '') === M2001_MSG)
        && !crash79(cDeep),
      `118: exit=${cOk.code} codes=${cOk.j ? (cOk.j.diagnostics || []).map((d) => d.code).join(',') : '?'} | 300: exit=${cDeep.code} M2001=${deep.length} 裸崩=${crash79(cDeep)}`);
  }

  // ---- v79.8:postfix 结构体字面量链(a.b{f: …},实测裸崩点 243)→ 稳定诊断 ----
  {
    // parsePrimaryInner 直入路径(`S { … }`)本就在守卫区内(行为不变);本形态经 postfix
    // `.` 分支重入——修复前 243 层裸崩,修复后纳入稳定诊断面。
    const p = m79('v79_8_pstruct300.ming', postStructSrc79(300));
    const res = chk79(p);
    const deep = deepMsg79(res);
    check('v79.8:postfix 结构体字面量链 300 层——check exit 1 + M2001 ≥1 条逐字 + 零裸栈崩溃(实测裸崩点 243 上方)',
      res.code === 1 && res.j !== null && deep.length >= 1
        && deep.every((d) => (d.message || '') === M2001_MSG)
        && !crash79(res),
      `exit=${res.code} json=${res.j !== null} M2001=${deep.length} 裸崩=${crash79(res)}`);
  }

  // ---- v79.9:恢复路径零残留(§76.3 同款三函数连排,call-arg 版本)----
  {
    // 三函数连排:深100(合法)→ 深130(守卫触发)→ 深100(合法,后位独立判定)。
    // 断言:M2001"嵌套过深"恰 1 条(只由 broken 发出)——若 bail 穿透后计数残留,后位
    // 深100 形态(叶子峰值 102)会误触第二条 M2001;broken 的 return b 走毒化纪律
    // (M3001 级联为既有语句 bail 行为,不钉);零裸崩。
    const p = m79('v79_9_recover.ming', [
      'fn f(x: i64) -> i64 { return x + 0; }',
      'fn f1() -> i64 { let a = ' + 'f('.repeat(100) + '1' + ')'.repeat(100) + '; return a; }',
      'fn broken() -> i64 { let b = ' + 'f('.repeat(130) + '1' + ')'.repeat(130) + '; return b; }',
      'fn f2() -> i64 { let c = ' + 'f('.repeat(100) + '2' + ')'.repeat(100) + '; return c; }',
    ].join('\n') + '\n');
    const res = chk79(p);
    check('v79.9:恢复路径零残留(call-arg 版)——M2001 嵌套过深恰 1 条(broken 独发;计数 finally 递减,后位深100 形态独立判定不误触)+ 零裸栈崩溃',
      res.code === 1 && res.j !== null && deepMsg79(res).length === 1
        && (deepMsg79(res)[0].message || '') === M2001_MSG
        && !crash79(res),
      `exit=${res.code} json=${res.j !== null} M2001=${deepMsg79(res).length} codes=${res.j ? (res.j.diagnostics || []).map((d) => d.code).join(',') : '?'} 裸崩=${crash79(res)}`);
  }

  // ---- v79.10:M3002 let 标注位 fix 正例——fix JSON 硬锚点逐字 + applyFix 复检干净 ----
  {
    // 沿 v44 applyFix 纪律:应用处方后复检必须零错误(机械正确性证明)。
    // 替换域 = 标注首 token(i64@2:12)起、初始化表达式首 token("hello"@2:18)止,
    // 替换文本 "str = " 自带等号(实测锚点,2026-11-17)。
    const src = ['fn main() -> i64 {', '    let x: i64 = "hello";', '    return 0;', '}', ''].join('\n');
    const p = m79('v79_10_letfix.ming', src);
    const res = chk79(p);
    const d = (res.j && res.j.diagnostics || []).find((x) => x.code === 'M3002');
    const fixOk = !!d && !!d.fix
      && JSON.stringify(d.fix) === JSON.stringify({ start: { line: 2, col: 12 }, end: { line: 2, col: 18 }, replacement: 'str = ' });
    let cleanOk = false;
    if (fixOk) {
      const f2 = m79('v79_10_letfix_fixed.ming', applyFix79(src, d.fix));
      const r2 = runMing(['check', f2]);
      cleanOk = r2.code === 0;
    }
    check('v79.10:M3002 let 标注位 fix——消息逐字 + fix JSON 硬锚点(start 2:12/end 2:18/replacement "str = ")+ 应用后复检 exit 0',
      res.code === 1 && res.j !== null && !!d
        && (d.message || '') === 'let 标注类型是 i64,但初始化表达式是 str'
        && fixOk && cleanOk,
      `exit=${res.code} msg=${JSON.stringify(d && d.message)} fix=${JSON.stringify(d && d.fix)} 应用后clean=${cleanOk}`);
  }

  // ---- v79.11:M3002 const 标注位 fix 正例——同款硬锚点 + applyFix 复检干净 ----
  {
    const src = ['const N: i64 = "x";', '', 'fn main() -> i64 { return 0; }', ''].join('\n');
    const p = m79('v79_11_constfix.ming', src);
    const res = chk79(p);
    const d = (res.j && res.j.diagnostics || []).find((x) => x.code === 'M3002');
    const fixOk = !!d && !!d.fix
      && JSON.stringify(d.fix) === JSON.stringify({ start: { line: 1, col: 10 }, end: { line: 1, col: 16 }, replacement: 'str = ' });
    let cleanOk = false;
    if (fixOk) {
      const f2 = m79('v79_11_constfix_fixed.ming', applyFix79(src, d.fix));
      const r2 = runMing(['check', f2]);
      cleanOk = r2.code === 0;
    }
    check('v79.11:M3002 const 标注位 fix——消息逐字 + fix JSON 硬锚点(start 1:10/end 1:16/replacement "str = ")+ 应用后复检 exit 0',
      res.code === 1 && res.j !== null && !!d
        && (d.message || '') === '常量 "N" 标注类型是 i64,但表达式是 str'
        && fixOk && cleanOk,
      `exit=${res.code} msg=${JSON.stringify(d && d.message)} fix=${JSON.stringify(d && d.fix)} 应用后clean=${cleanOk}`);
  }

  // ---- v79.12:M2002 块未闭合 fix 正例——收尾 "}" 机械定位于 eof + applyFix 复检干净 ----
  {
    // 语料无尾换行: eof 定位于 line 3 col 19(print(str(x)); 末尾);fix 即在此插入 "}"。
    const src = ['fn main() with io {', '    let x = 1;', '    print(str(x));'].join('\n');
    const p = m79('v79_12_blockfix.ming', src);
    const res = chk79(p);
    const d = (res.j && res.j.diagnostics || []).find((x) => x.code === 'M2002');
    const fixOk = !!d && !!d.fix
      && JSON.stringify(d.fix) === JSON.stringify({ start: { line: 3, col: 19 }, end: { line: 3, col: 19 }, replacement: '}' });
    let cleanOk = false;
    if (fixOk) {
      const f2 = m79('v79_12_blockfix_fixed.ming', applyFix79(src, d.fix));
      const r2 = runMing(['check', f2]);
      cleanOk = r2.code === 0;
    }
    check('v79.12:M2002 块未闭合 fix——消息逐字 + fix JSON 硬锚点(start/end 3:19/replacement "}")+ 应用后复检 exit 0(v73.5 恰 1 条断言零校准:仅挂 fix 字段)',
      res.code === 1 && res.j !== null && !!d
        && (d.message || '') === '块未闭合(缺少 "}")'
        && fixOk && cleanOk,
      `exit=${res.code} msg=${JSON.stringify(d && d.message)} fix=${JSON.stringify(d && d.fix)} 应用后clean=${cleanOk}`);
  }

  // ---- v79.13:M3002 fix 负例三连——不可标注形态/污点边界/非标注位一律不给(宁缺毋滥)----
  {
    // (a) 污点边界:declared 含 Untrusted → 不给处方(建议摘标注即洗白旁路);
    // (b) unit 初始化器:() 不可作为类型标注回写(不给处方);
    // (c) 实参位 M3002(非 let/const 标注位):不在本扩面,fix === undefined 维持。
    const srcU = ['use std.unstr;', '', 'fn main() -> i64 {', '    let u: Untrusted[str] = "x";', '    return 0;', '}', ''].join('\n');
    const rU = chk79(m79('v79_13a_untrusted.ming', srcU));
    const dU = (rU.j && rU.j.diagnostics || []).find((x) => x.code === 'M3002');
    const srcE = ['fn main() with io {', '    let x: i64 = print("a");', '}', ''].join('\n');
    const rE = chk79(m79('v79_13b_unit.ming', srcE));
    const dE = (rE.j && rE.j.diagnostics || []).find((x) => x.code === 'M3002');
    const srcA = ['fn f(x: i64) -> i64 { return x; }', '', 'fn main() -> i64 {', '    let z = f("s");', '    return 0;', '}', ''].join('\n');
    const rA = chk79(m79('v79_13c_argsite.ming', srcA));
    const dA = (rA.j && rA.j.diagnostics || []).find((x) => x.code === 'M3002');
    check('v79.13:M3002 fix 负例三连——污点边界(declared Untrusted[str])/unit 初始化器/实参位均 M3002 在但 fix 缺失(宁缺毋滥,不给应用后更糟的处方)',
      rU.code === 1 && !!dU && dU.fix === undefined && (dU.message || '').includes('Untrusted[str]')
        && rE.code === 1 && !!dE && dE.fix === undefined && (dE.message || '').includes('()')
        && rA.code === 1 && !!dA && dA.fix === undefined,
      `untrusted: ${dU ? JSON.stringify(dU.fix) : '无诊断'} | unit: ${dE ? JSON.stringify(dE.fix) : '无诊断'} | argsite: ${dA ? JSON.stringify(dA.fix) : '无诊断'}`);
  }

  // ---- v79.14:审查 MAJOR-2 回归——Binary init(操作符起始 span 形态)fix 右界取真实首 token ----
  {
    // 修复前:fix end 落在 '+'@2:20(应用后 "let x: i64 = + 2;" → 二次 M2001);
    // 修复后:exprFirstSpan 下钻 Binary.l,fix end 落 '1'@2:18,应用后复检干净。
    const src = ['fn main() -> i64 {', '    let x: str = 1 + 2;', '    return 0;', '}', ''].join('\n');
    const res = chk79(m79('v79_14_bin.ming', src));
    const d = (res.j && res.j.diagnostics || []).find((x) => x.code === 'M3002');
    const fixOk = !!d && !!d.fix
      && JSON.stringify(d.fix) === JSON.stringify({ start: { line: 2, col: 12 }, end: { line: 2, col: 18 }, replacement: 'i64 = ' });
    let cleanOk = false;
    if (fixOk) {
      const f2 = m79('v79_14_bin_fixed.ming', applyFix79(src, d.fix));
      cleanOk = runMing(['check', f2]).code === 0;
    }
    check('v79.14:MAJOR-2 回归——Binary init(1 + 2)的 fix 右界取真实首 token(end 2:18 非 2:20)+ 应用后复检 exit 0',
      res.code === 1 && !!d && fixOk && cleanOk,
      `msg=${JSON.stringify(d && d.message)} fix=${JSON.stringify(d && d.fix)} 应用后clean=${cleanOk}`);
  }

  // ---- v79.15:MAJOR-2 回归——Call init(callee 起始形态)fix 右界下钻到 callee 首 token ----
  {
    // 修复前:fix end 落 '('(callee 被吞,应用后 "let a: i64 = ();" 二次 M3002)。
    const src = ['fn g() -> i64 { return 1; }', '', 'fn main() -> i64 {', '    let a: str = g();', '    return 0;', '}', ''].join('\n');
    const res = chk79(m79('v79_15_call.ming', src));
    const d = (res.j && res.j.diagnostics || []).find((x) => x.code === 'M3002');
    const fixOk = !!d && !!d.fix
      && JSON.stringify(d.fix) === JSON.stringify({ start: { line: 4, col: 12 }, end: { line: 4, col: 18 }, replacement: 'i64 = ' });
    let cleanOk = false;
    if (fixOk) {
      const f2 = m79('v79_15_call_fixed.ming', applyFix79(src, d.fix));
      cleanOk = runMing(['check', f2]).code === 0;
    }
    check('v79.15:MAJOR-2 回归——Call init(g())的 fix 右界下钻 callee(end 4:18)+ 应用后复检 exit 0',
      res.code === 1 && !!d && fixOk && cleanOk,
      `msg=${JSON.stringify(d && d.message)} fix=${JSON.stringify(d && d.fix)} 应用后clean=${cleanOk}`);
  }

  // ---- v79.16:MAJOR-2 回归——Range init(下界被吞形态)fix 右界下钻 lo + Range[i64] 标注回写 ----
  {
    // 修复前:fix end 落 '..'(下界 0 被吞,应用后 "let r: Range[i64] = ..3;" → M2001)。
    const src = ['fn main() -> i64 {', '    let r: i64 = 0..3;', '    return 0;', '}', ''].join('\n');
    const res = chk79(m79('v79_16_range.ming', src));
    const d = (res.j && res.j.diagnostics || []).find((x) => x.code === 'M3002');
    const fixOk = !!d && !!d.fix
      && JSON.stringify(d.fix) === JSON.stringify({ start: { line: 2, col: 12 }, end: { line: 2, col: 18 }, replacement: 'Range[i64] = ' });
    let cleanOk = false;
    if (fixOk) {
      const f2 = m79('v79_16_range_fixed.ming', applyFix79(src, d.fix));
      cleanOk = runMing(['check', f2]).code === 0;
    }
    check('v79.16:MAJOR-2 回归——Range init(0..3)的 fix 右界下钻 lo(end 2:18)+ Range[i64] 回写后复检 exit 0',
      res.code === 1 && !!d && fixOk && cleanOk,
      `msg=${JSON.stringify(d && d.message)} fix=${JSON.stringify(d && d.fix)} 应用后clean=${cleanOk}`);
  }

  // ---- §79-END
}

// 文件所有权:§80 = 本区全部用例(ADR-007 §8 实现期义务核验:v1.2 内容源扩面——fs/net/proc 污点
// 来源、两域接缝、污值代数)。改动面:src 全线(源翻转/代数/接缝/出向透传)已由实现 agent 交付,
// 本分节只锁定义务,不改 src。既有断言迁移(v65.3/v65.6/v65.9/v70.3/v70.11/v72.18/fs e2e/v31)
// 逐条理由化见各原位校准注释;本区全部为**新增**断言(无既有校准)。
// 义务映射:清单 1/2/3(逐源标污 v80.1–v80.6)/清单 4(代数逐类别 keep/keepVec/keepOpt/keepBytes/
// clean v80.7–v80.11)/§8.1 微调①(+ 传播 v80.12)②(+= 禁面 v80.12)③(bytes 消费面 v80.10)/
// 清单 6 出向透传(write v80.15 + print v80.13)/清单 5(接缝双向 v80.14)/清单 7(exec 双向 v80.4/
// v80.5)/清单 8(http body v80.6)/清单 11 引擎面(wasm 资格回归 v80.17)/清单 11+ADR-005(eval
// 污内容 M3049,v80.16;自递归链净源化=v72.18 校准)。
{
  const dir80 = path.join(TMP, 'v80');
  fs.mkdirSync(dir80, { recursive: true });
  const m80 = (name, src) => { const f = path.join(dir80, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const flags80 = ['', '--no-wasm', '--tree'];
  const runAll80 = (p) => flags80.map(fl => runMing(fl ? ['run', p, fl] : ['run', p]));
  const same80 = (runs, want) => runs.every(r => r.code === 0 && r.stdout === want);
  const fmtRuns80 = (runs) => runs.map(r => `${r.code}:${JSON.stringify(r.stdout)}/${JSON.stringify((r.stderr ?? '').split('\n')[0])}`).join(' | ');
  const firstCode80 = (r) => (r.stderr ?? '').split('\n')[0];
  const j80 = (p) => { const r = runMing(['check', p, '--json']); try { return { r, j: JSON.parse(r.stdout) }; } catch { return { r, j: null }; } };

  // v80.1 清单 1:read_file 标污——Ok 载体 Untrusted[str]。负例 = 净槽拦截 M3049;正例 = 白名单
  // 消费(char_len/byte_len 标量终结)三引擎逐字。
  {
    const f80 = m80('v80_1_readfile.ming', [
      'use std.fs;',
      'use std.io;',
      '',
      'fn main() with io, fs {',
      '    match std.fs.read_file("' + path.join(dir80, 'src1.txt').replace(/\\/g, '/') + '") {',
      '        Ok(content) => { print(str(content.char_len())); print(str(content.byte_len())); }',
      '        Err(e) => print("ERR:" + e),',
      '    }',
      '}',
    ].join('\n'));
    fs.writeFileSync(path.join(dir80, 'src1.txt'), 'ab\n', 'utf8');
    const runs = runAll80(f80);
    check('v80.1:read_file → Untrusted[str] 标污(清单 1)——白名单消费 char_len/byte_len 三引擎逐字(ab\\n=3/3)',
      same80(runs, '3\n3\n'), fmtRuns80(runs));
    const neg = j80(m80('v80_1_readfile_neg.ming', [
      'use std.fs;',
      'use std.io;',
      '',
      'fn main() with io, fs {',
      '    let c = std.fs.read_file("' + path.join(dir80, 'src1.txt').replace(/\\/g, '/') + '").unwrap();',
      '    let clean: str = c;',
      '    print(str(clean.byte_len()));',
      '}',
    ].join('\n')));
    check('v80.1:read_file 结果进净槽 → M3049(check exit 1,首行码锁定)',
      neg.r.code === 1 && !!neg.j && neg.j.diagnostics.some(d => d.code === 'M3049'),
      `code=${neg.r.code} first=${JSON.stringify(firstCode80(neg.r))}`);
  }

  // v80.2 清单 3:read_bytes 标污——Untrusted[Vec[u8]] 第三载体;操作面 = len/is_empty(白名单),
  // 内容字节不可读值(下标 M3020;正例重设计面已在 v31 锁定,此处锁定负例 + is_empty)。
  {
    fs.writeFileSync(path.join(dir80, 'src2.bin'), Buffer.from([1, 2, 3]), 'binary');
    const f80 = m80('v80_2_readbytes.ming', [
      'use std.fs;',
      'use std.io;',
      '',
      'fn main() with io, fs {',
      '    match std.fs.read_bytes("' + path.join(dir80, 'src2.bin').replace(/\\/g, '/') + '") {',
      '        Ok(v) => { print(str(v.len())); if v.is_empty() { print("empty"); } else { print("nonempty"); } }',
      '        Err(e) => print("ERR:" + e),',
      '    }',
      '}',
    ].join('\n'));
    const runs = runAll80(f80);
    check('v80.2:read_bytes → Untrusted[Vec[u8]] 标污(清单 3)——len/is_empty 白名单消费三引擎逐字(3/nonempty)',
      same80(runs, '3\nnonempty\n'), fmtRuns80(runs));
    // v1.00.0-rc.2 校准(ADR-012 清单 1,负例翻正理由化):v80.2 的"污字节下标读 → M3020"
    // 随元素读解锁翻转(理由同 §31 位——读取不构成洗白出口;污点在标量上保污,越界
    // M4003 同轨)。翻转后本位锁定:污下标读进比较(净 bool 出)三引擎逐字合法。
    const neg = m80('v80_2_readbytes_neg.ming', [
      'use std.fs;',
      'use std.io;',
      '',
      'fn main() with io, fs {',
      '    match std.fs.read_bytes("' + path.join(dir80, 'src2.bin').replace(/\\/g, '/') + '") {',
      '        Ok(v) => { let b0 = v[0]; if b0 == 1 { print("first1"); } },',
      '        Err(e) => print("ERR:" + e),',
      '    }',
      '}',
    ].join('\n'));
    check('v80.2:污字节下标读解锁(ADR-012 清单 1)——v[0] == 1 判定合法三引擎逐字(first1)',
      same80(runAll80(neg), 'first1\n'), fmtRuns80(runAll80(neg)));
  }

  // v80.3 清单 2:list_dir 条目标污——Vec[Untrusted[str]];消费 = len(净)+ get(0) → Option[污]
  // → sanitize_cli_path(机械净化器,Ok 原样);负例 = 条目进净槽 M3049。目录由夹具固定 1 条目(确定性)。
  {
    const d80 = path.join(dir80, 'listdir');
    fs.mkdirSync(d80, { recursive: true });
    fs.writeFileSync(path.join(d80, 'only.txt'), 'x', 'utf8');
    const f80 = m80('v80_3_listdir.ming', [
      'use std.fs;',
      'use std.unstr;',
      'use std.io;',
      '',
      'fn main() with io, fs {',
      '    match std.fs.list_dir("' + d80.replace(/\\/g, '/') + '") {',
      '        Ok(entries) => {',
      '            print(str(entries.len()));',
      '            match entries.get(0) {',
      '                Some(name) => match std.unstr.sanitize_cli_path(name) {',
      '                    Ok(np) => print("OK " + np),',
      '                    Err(e) => print("SE:" + e),',
      '                },',
      '                None => print("none"),',
      '            }',
      '        },',
      '        Err(e) => print("ERR:" + e),',
      '    }',
      '}',
    ].join('\n'));
    const runs = runAll80(f80);
    check('v80.3:list_dir → Vec[Untrusted[str]] 标污(清单 2)——len + get(0) + sanitize_cli_path Ok 原样,三引擎逐字(1/OK only.txt)',
      same80(runs, '1\nOK only.txt\n'), fmtRuns80(runs));
    const neg = j80(m80('v80_3_listdir_neg.ming', [
      'use std.fs;',
      'use std.io;',
      '',
      'fn main() with io, fs {',
      '    match std.fs.list_dir("' + d80.replace(/\\/g, '/') + '") {',
      '        Ok(entries) => { match entries.get(0) { Some(name) => { let c: str = name; print(c); }, None => print("none") } },',
      '        Err(e) => print("ERR:" + e),',
      '    }',
      '}',
    ].join('\n')));
    check('v80.3:list_dir 条目进净槽 → M3049(check exit 1,首行码锁定)',
      neg.r.code === 1 && !!neg.j && neg.j.diagnostics.some(d => d.code === 'M3049'),
      `code=${neg.r.code} first=${JSON.stringify(firstCode80(neg.r))}`);
  }

  // v80.4 清单 7(source 向):proc.exec stdout/stderr 标污——cmd 用 node -e(确定性输出 "abc\n";
  // PATH 解析);消费 = exit(净 i64)+ stdout byte_len/is_empty;负例 = stdout 进净槽 M3049。
  // sync.spawn 同口径由本用例的 stderr 侧覆盖(同一 exec 载荷)。
  {
    const nodeLit = JSON.stringify(process.execPath);
    const f80 = m80('v80_4_exec.ming', [
      'use std.proc;',
      'use std.io;',
      '',
      'fn main() with io, proc {',
      '    match std.proc.exec(' + nodeLit + ', ["-e", "console.log(\'abc\')"]) {',
      '        Ok((exit, so, se)) => { print(str(exit)); print(str(so.byte_len())); print(str(so.is_empty())); print(str(se.is_empty())); }',
      '        Err(e) => print("ERR:" + e),',
      '    }',
      '}',
    ].join('\n'));
    const runs = runAll80(f80);
    check('v80.4:proc.exec stdout/stderr → Untrusted[str] 标污(清单 7 source 向)——exit 净 + stdout byte_len/is_empty 白名单,三引擎逐字(0/4/false/true)',
      same80(runs, '0\n4\nfalse\ntrue\n'), fmtRuns80(runs));
    const neg = j80(m80('v80_4_exec_neg.ming', [
      'use std.proc;',
      'use std.io;',
      '',
      'fn main() with io, proc {',
      '    match std.proc.exec(' + nodeLit + ', ["-e", "console.log(\'abc\')"]) {',
      '        Ok((_, so, _)) => { let c: str = so; print(c); },',
      '        Err(e) => print("ERR:" + e),',
      '    }',
      '}',
    ].join('\n')));
    check('v80.4:exec stdout 进净槽 → M3049(check exit 1,首行码锁定)',
      neg.r.code === 1 && !!neg.j && neg.j.diagnostics.some(d => d.code === 'M3049'),
      `code=${neg.r.code} first=${JSON.stringify(firstCode80(neg.r))}`);
  }

  // v80.5 清单 7(sink 向):exec cmd = 命令注入 sink——污值进 cmd → M3049(唯一双向点,双向各锁;
  // 与 v80.4 构成 exec 的 source/sink 双向锁定)。
  {
    const nodeLit = JSON.stringify(process.execPath);
    const neg = j80(m80('v80_5_exec_cmd.ming', [
      'use std.proc;',
      'use std.unstr;',
      'use std.io;',
      '',
      'fn main() with io, proc {',
      '    let c: Untrusted[str] = std.unstr.mark(' + nodeLit + ');',
      '    match std.proc.exec(c, ["-e", "console.log(\'abc\')"]) {',
      '        Ok((_, _, _)) => print("ok"),',
      '        Err(e) => print("ERR:" + e),',
      '    }',
      '}',
    ].join('\n')));
    check('v80.5:exec cmd sink——污 cmd → M3049(命令注入面;check exit 1,首行码锁定)',
      neg.r.code === 1 && !!neg.j && neg.j.diagnostics.some(d => d.code === 'M3049'),
      `code=${neg.r.code} first=${JSON.stringify(firstCode80(neg.r))}`);
  }

  // v80.6 清单 8:http 响应 body 标污——独立子进程 echo 服务器(§10 同款模式),固定响应体;
  // 消费 = status(净)+ body byte_len 白名单;负例 = body 进净槽 M3049。URL 保持净槽由 v27 覆盖。
  {
    const echoServer = spawn(process.execPath, ['-e', [
      'import * as http from "node:http";',
      'const server = http.createServer((req, res) => {',
      '  res.writeHead(200, { "content-type": "text/plain" });',
      '  res.end("taint-80-body");',
      '});',
      'server.listen(0, "127.0.0.1", () => console.log("PORT:" + server.address().port));',
      'process.stdin.resume();',
      'process.stdin.on("end", () => process.exit(0));',
    ].join('\n')], { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] });
    let port80 = 0;
    try {
      port80 = await new Promise((resolve, reject) => {
        let buf = '';
        const onData = (c) => { buf += c; const m = buf.match(/PORT:(\d+)/); if (m) { echoServer.stdout.off('data', onData); resolve(Number(m[1])); } };
        echoServer.stdout.on('data', onData);
        echoServer.on('exit', () => reject(new Error('echo exited')));
        setTimeout(() => reject(new Error('echo timeout')), 10000);
      });
      const f80 = m80('v80_6_http.ming', [
        'use std.net;',
        'use std.io;',
        '',
        'fn main() with io, net {',
        '    match std.net.http_get("http://127.0.0.1:' + String(port80) + '/t80") {',
        '        Ok((status, body)) => { print(str(status)); print(str(body.byte_len())); print(str(body.is_empty())); }',
        '        Err(e) => print("ERR:" + e),',
        '    }',
        '}',
      ].join('\n'));
      const runs = runAll80(f80);
      check('v80.6:http 响应 body → Untrusted[str] 标污(清单 8)——status 净 + body byte_len/is_empty 白名单,三引擎逐字(200/13/false)',
        same80(runs, '200\n13\nfalse\n'), fmtRuns80(runs));
      const neg = j80(m80('v80_6_http_neg.ming', [
        'use std.net;',
        'use std.io;',
        '',
        'fn main() with io, net {',
        '    match std.net.http_get("http://127.0.0.1:' + String(port80) + '/t80") {',
        '        Ok((_, body)) => { let c: str = body; print(c); },',
        '        Err(e) => print("ERR:" + e),',
        '    }',
        '}',
      ].join('\n')));
      check('v80.6:http body 进净槽 → M3049(请求侧净槽;headers sink 锁定见 v80.21;check exit 1)',
        neg.r.code === 1 && !!neg.j && neg.j.diagnostics.some(d => d.code === 'M3049'),
        `code=${neg.r.code} first=${JSON.stringify(firstCode80(neg.r))}`);
    } finally {
      echoServer.kill();
    }
  }

  // v80.7 清单 4 keep 类:str→str 纯函数输出保污——trim/to_upper/replace/slice_chars 各一;
  // keep 语义锁定 = 结果进净槽 M3049(保污 ≠ 洗白)+ 运行时值经 print 透传逐字。
  {
    const f80 = m80('v80_7_keep.ming', [
      'use std.unstr;',
      'use std.io;',
      '',
      'fn main() with io {',
      '    let u = std.unstr.mark("  aBc ");',
      '    print(u.trim());',
      '    print(u.trim().to_upper());',
      '    print(u.trim().replace("a", "X"));',
      '    print(u.trim().slice_chars(1, 2));',
      '}',
    ].join('\n'));
    const runs = runAll80(f80);
    check('v80.7:keep 代数(trim/to_upper/replace/slice_chars)运行值逐字(aBc/ABC/XBc/B;print 出向透传)',
      same80(runs, 'aBc\nABC\nXBc\nB\n'), fmtRuns80(runs));
    const neg = j80(m80('v80_7_keep_neg.ming', [
      'use std.unstr;',
      '',
      'fn f(u: Untrusted[str]) -> str {',
      '    return u.trim().to_upper();',
      '}',
      '',
      'fn main() with io {',
      '}',
    ].join('\n')));
    check('v80.7:keep 结果进净 return 槽 → M3049(保污 ≠ 洗白;check exit 1)',
      neg.r.code === 1 && !!neg.j && neg.j.diagnostics.some(d => d.code === 'M3049'),
      `code=${neg.r.code} first=${JSON.stringify(firstCode80(neg.r))}`);
  }

  // v80.8 清单 4 keepVec 类:split → Vec[Untrusted[str]](载荷精确保污)——len 净、元素 byte_len
  // 白名单、元素进净槽 M3049(log_analyzer 分行迁移面)。
  {
    const f80 = m80('v80_8_keepvec.ming', [
      'use std.unstr;',
      'use std.io;',
      '',
      'fn main() with io {',
      '    let u = std.unstr.mark("a,bb,ccc");',
      '    let parts = u.split(",");',
      '    print(str(parts.len()));',
      '    match parts.get(1) {',
      '        Some(p) => print(str(p.byte_len())),',
      '        None => print("none"),',
      '    }',
      '}',
    ].join('\n'));
    const runs = runAll80(f80);
    check('v80.8:keepVec 代数(split)——len 净 + 元素 byte_len 白名单,三引擎逐字(3/2)',
      same80(runs, '3\n2\n'), fmtRuns80(runs));
    const neg = j80(m80('v80_8_keepvec_neg.ming', [
      'use std.unstr;',
      'use std.io;',
      '',
      'fn main() with io {',
      '    let u = std.unstr.mark("a,b");',
      '    let parts = u.split(",");',
      '    match parts.get(0) {',
      '        Some(p) => { let c: str = p; print(c); },',
      '        None => print("none"),',
      '    }',
      '}',
    ].join('\n')));
    check('v80.8:keepVec 元素进净槽 → M3049(载荷保污,无重组洗白旁路;check exit 1)',
      neg.r.code === 1 && !!neg.j && neg.j.diagnostics.some(d => d.code === 'M3049'),
      `code=${neg.r.code} first=${JSON.stringify(firstCode80(neg.r))}`);
  }

  // v80.9 清单 4 keepOpt 类:get(i) → Option[Untrusted[str]](内容衍生子串)——unwrap 消费 +
  // byte_len;负例 = 取出子串进净槽 M3049(edit 行级切片迁移面)。
  {
    const f80 = m80('v80_9_keepopt.ming', [
      'use std.unstr;',
      'use std.io;',
      '',
      'fn main() with io {',
      '    let u = std.unstr.mark("hello");',
      '    match u.get(1) {',
      '        Some(c) => print(str(c.byte_len())),',
      '        None => print("none"),',
      '    }',
      '}',
    ].join('\n'));
    const runs = runAll80(f80);
    check('v80.9:keepOpt 代数(get(i) → Option[Untrusted[str]])——单字符 byte_len,三引擎逐字(1)',
      same80(runs, '1\n'), fmtRuns80(runs));
    const neg = j80(m80('v80_9_keepopt_neg.ming', [
      'use std.unstr;',
      'use std.io;',
      '',
      'fn main() with io {',
      '    let u = std.unstr.mark("hello");',
      '    match u.get(1) {',
      '        Some(c) => { let s: str = c; print(s); },',
      '        None => print("none"),',
      '    }',
      '}',
    ].join('\n')));
    check('v80.9:keepOpt 取出子串进净槽 → M3049(check exit 1,首行码锁定)',
      neg.r.code === 1 && !!neg.j && neg.j.diagnostics.some(d => d.code === 'M3049'),
      `code=${neg.r.code} first=${JSON.stringify(firstCode80(neg.r))}`);
  }

  // v80.10 清单 4 keepBytes 类(§8.1 微调③):bytes/to_bytes → Untrusted[Vec[u8]](与 read_bytes
  // 第三载体对称)——len/is_empty 消费;字节消费面维持净槽:污字节进净 Vec[u8] 标注 → M3049,
  // 无 re/bin 洗白旁路。
  {
    const f80 = m80('v80_10_keepbytes.ming', [
      'use std.unstr;',
      'use std.io;',
      '',
      'fn main() with io {',
      '    let u = std.unstr.mark("abcd");',
      '    let b = u.to_bytes();',
      '    print(str(b.len()));',
      '    print(str(b.is_empty()));',
      '}',
    ].join('\n'));
    const runs = runAll80(f80);
    check('v80.10:keepBytes 代数(to_bytes → Untrusted[Vec[u8],微调③)——len/is_empty 消费,三引擎逐字(4/false)',
      same80(runs, '4\nfalse\n'), fmtRuns80(runs));
    const neg = j80(m80('v80_10_keepbytes_neg.ming', [
      'use std.unstr;',
      'use std.io;',
      '',
      'fn main() with io {',
      '    let u = std.unstr.mark("abcd");',
      '    let c: Vec[u8] = u.to_bytes();',
      '    print(str(c.len()));',
      '}',
    ].join('\n')));
    check('v80.10:污字节进净 Vec[u8] 槽 → M3049(re/bin 消费面维持净槽,无字节洗白旁路;check exit 1)',
      neg.r.code === 1 && !!neg.j && neg.j.diagnostics.some(d => d.code === 'M3049'),
      `code=${neg.r.code} first=${JSON.stringify(firstCode80(neg.r))}`);
  }

  // v80.11 清单 4 clean 类:标量/布尔/计数输出污点终结(位置与计数不携带内容,v0.61 先例推广)——
  // char_len/byte_len/parse_i64(净 Err 消息)/contains/is_alpha 三引擎逐字。
  {
    const f80 = m80('v80_11_clean.ming', [
      'use std.unstr;',
      'use std.io;',
      '',
      'fn main() with io {',
      '    let u = std.unstr.mark("42ab");',
      '    let w = std.unstr.mark("42");',
      '    print(str(u.char_len()));',
      '    print(str(u.byte_len()));',
      '    match w.parse_i64() {',
      '        Ok(n) => print(str(n + 1)),',
      '        Err(e) => print("E:" + e),',
      '    }',
      '    print(str(u.contains("42")));',
      '    print(str(u.is_alpha()));',
      '}',
    ].join('\n'));
    const runs = runAll80(f80);
    check('v80.11:clean 代数(char_len/byte_len/parse_i64/contains/is_alpha)——标量终结,三引擎逐字(4/4/43/true/false)',
      same80(runs, '4\n4\n43\ntrue\nfalse\n'), fmtRuns80(runs));
  }

  // v80.12 §8.1 微调①②:+ 拼接传播与 += 禁面——污+净→污、污+污→污(print 透传逐字);
  // 净目标 += 污值 → M3049(复合赋值洗白旁路封死;v65.9 迁移面之外的本区锁定)。
  {
    const f80 = m80('v80_12_plus.ming', [
      'use std.unstr;',
      'use std.io;',
      '',
      'fn main() with io {',
      '    let a = std.unstr.mark("x");',
      '    let b = std.unstr.mark("y");',
      '    print("a" + a);',
      '    print(a + b);',
      '}',
    ].join('\n'));
    const runs = runAll80(f80);
    check('v80.12:+ 拼接传播(微调①)——污+净→污、污+污→污,print 出向透传逐字(ax/xy,三引擎一致)',
      same80(runs, 'ax\nxy\n'), fmtRuns80(runs));
    const neg = j80(m80('v80_12_pluseq.ming', [
      'use std.unstr;',
      'use std.io;',
      '',
      'fn main() with io {',
      '    let u = std.unstr.mark("x");',
      '    let mut n = "net";',
      '    n += u;',
      '    print(n);',
      '}',
    ].join('\n')));
    check('v80.12:净目标 += 污值 → M3049(微调②;check exit 1,首行码锁定)',
      neg.r.code === 1 && !!neg.j && neg.j.diagnostics.some(d => d.code === 'M3049'),
      `code=${neg.r.code} first=${JSON.stringify(firstCode80(neg.r))}`);
  }

  // v80.13 清单 6 出向透传(print 家族):污 str 放行 = 存储非边界穿越(v65.3 echo 形态之外的
  // 全码名锁定);debug()/插值维持拒绝;污 Json 进 print → M3049 且 hint 带投影 remedy(.as_str,
  // v0.68 载体感知)。
  {
    const okP = m80('v80_13_print_ok.ming', [
      'use std.unstr;',
      'use std.io;',
      '',
      'fn main() with io {',
      '    let u = std.unstr.mark("t80");',
      '    print(u);',
      '    print_raw(u);',
      '    eprint(u);',
      '}',
    ].join('\n'));
    const runs = runAll80(okP);
    check('v80.13:print/print_raw/eprint 出向透传(清单 6 微调)——污 str 放行逐字(stdout "t80\\nt80" + stderr "t80\\n"),三引擎一致',
      runs.every(r => r.code === 0 && r.stdout === 't80\nt80' && r.stderr === 't80\n'), fmtRuns80(runs));
    const dbg = j80(m80('v80_13_debug.ming', [
      'use std.unstr;',
      'use std.io;',
      '',
      'fn main() with io {',
      '    let u = std.unstr.mark("t80");',
      '    print(debug(u));',
      '}',
    ].join('\n')));
    check('v80.13:debug(污) 维持 M3050(调试通道即洗白通道,出向透传不扩到 debug;check exit 1)',
      dbg.r.code === 1 && !!dbg.j && dbg.j.diagnostics.some(d => d.code === 'M3050'),
      `code=${dbg.r.code} first=${JSON.stringify(firstCode80(dbg.r))}`);
    const jn = j80(m80('v80_13_print_json.ming', [
      'use std.unstr;',
      'use std.json;',
      'use std.io;',
      '',
      'fn main() with io {',
      '    match json.parse("{}") {',
      '        Ok(j) => { let u = std.unstr.mark_json(j); print(u); },',
      '        Err(e) => print("E:" + e),',
      '    }',
      '}',
    ].join('\n')));
    const jdiag = (jn.j && jn.j.diagnostics || []).find(d => d.code === 'M3049');
    check('v80.13:print(污 Json) → M3049 且 hint 带投影 remedy(.as_str,载体感知;check exit 1)',
      jn.r.code === 1 && !!jdiag && (jdiag.hint ?? '').includes('.as_str()'),
      `code=${jn.r.code} first=${JSON.stringify(firstCode80(jn.r))} hint=${JSON.stringify(jdiag ? jdiag.hint : null)}`);
  }

  // v80.14 清单 5:两域接缝双向——污进污出(read_file → json.parse → Untrusted[Json] → get/as_str
  // 投影保污)与净路径逐字不变(净字面量 parse → 净 Json,同消费同输出)。同一夹具内容两个来源
  // (污/净)输出逐字相同 = 接缝只在载体分派,值语义零变化。
  {
    const fixture = path.join(dir80, 'j80.json');
    fs.writeFileSync(fixture, '{"name":"ming","n":3}', 'utf8');
    const docLit80 = '"{\\"name\\":\\"ming\\",\\"n\\":3}"';
    const consumeBody80 = [
      '    let mut out = "";',
      '    match j.get("name") {',
      '        Some(v) => {',
      '            match v.as_str() {',
      '                Some(s) => { out = out + str(s.byte_len()); },',
      '                None => { out = out + "?"; },',
      '            }',
      '        },',
      '        None => { out = out + "!"; },',
      '    }',
      '    match j.get("n") {',
      '        Some(v) => {',
      '            match v.as_num() {',
      '                Some(n) => { out = out + "," + str(n); },',
      '                None => { out = out + "?"; },',
      '            }',
      '        },',
      '        None => { out = out + "!"; },',
      '    }',
      '    return out;',
    ];
    const f80 = m80('v80_14_seam.ming', [
      'use std.fs;',
      'use std.json;',
      'use std.io;',
      '',
      'fn consume(j: Json) -> str {',
      ...consumeBody80,
      '}',
      '',
      'fn consumeT(j: Untrusted[Json]) -> str {',
      ...consumeBody80,
      '}',
      '',
      'fn main() with io, fs {',
      '    match json.parse(' + docLit80 + ') {',
      '        Ok(j) => print("clean:" + consume(j)),',
      '        Err(e) => print("PE:" + e),',
      '    }',
      '    match std.fs.read_file("' + fixture.replace(/\\/g, '/') + '") {',
      '        Ok(raw) => {',
      '            match json.parse(raw) {',
      '                Ok(j) => print("taint:" + consumeT(j)),',
      '                Err(e) => print("PE:" + e),',
      '            }',
      '        },',
      '        Err(e) => print("ERR:" + e),',
      '    }',
      '}',
    ].join('\n'));
    const runs = runAll80(f80);
    check('v80.14:json 接缝双向(清单 5)——净路径逐字(clean:4,3.0)+ 污进污出(taint:4,3.0,parse(污 str) → Untrusted[Json] 投影消费),两路输出逐字相同,三引擎一致',
      same80(runs, 'clean:4,3.0\ntaint:4,3.0\n'), fmtRuns80(runs));
    const neg = j80(m80('v80_14_seam_neg.ming', [
      'use std.json;',
      'use std.unstr;',
      'use std.io;',
      '',
      'fn main() with io {',
      '    let u: Untrusted[str] = std.unstr.mark("{\\"a\\":1}");',
      '    match json.parse(u) {',
      '        Ok(j) => { let c: Json = j; print(str(c.as_obj().is_some())); },',
      '        Err(e) => print("PE:" + e),',
      '    }',
      '}',
    ].join('\n')));
    check('v80.14:parse(污) 结果进净 Json 槽 → M3049(污进污出,接缝不洗白;check exit 1)',
      neg.r.code === 1 && !!neg.j && neg.j.diagnostics.some(d => d.code === 'M3049'),
      `code=${neg.r.code} first=${JSON.stringify(firstCode80(neg.r))}`);
  }

  // v80.15 清单 6 出向透传(write 家族):写污 → 回读 → byte_len 逐字验证——write_file(str 污
  // 内容)+ append_bytes(污字节,to_bytes 产物)合法落盘(存储非边界穿越),回读值逐字相等。
  {
    const wf = path.join(dir80, 'w80.txt').replace(/\\/g, '/');
    const f80 = m80('v80_15_write.ming', [
      'use std.fs;',
      'use std.unstr;',
      'use std.io;',
      '',
      'fn main() with io, fs {',
      '    let u = std.unstr.mark("abc\\n");',
      '    match std.fs.write_file("' + wf + '", u) {',
      '        Ok(_) => { },',
      '        Err(e) => { print("WERR:" + e); return; },',
      '    }',
      '    match std.fs.append_bytes("' + wf + '", std.unstr.mark("Z").to_bytes()) {',
      '        Ok(_) => { },',
      '        Err(e) => { print("AERR:" + e); return; },',
      '    }',
      '    match std.fs.read_file("' + wf + '") {',
      '        Ok(back) => print(str(back.byte_len())),',
      '        Err(e) => print("RERR:" + e),',
      '    }',
      '}',
    ].join('\n'));
    const runs = runAll80(f80);
    check('v80.15:write 透传(清单 6)——write_file 污内容 + append_bytes 污字节合法落盘,回读 byte_len=5 逐字,三引擎一致',
      same80(runs, '5\n'), fmtRuns80(runs));
  }

  // v80.16 清单 11 + ADR-005:eval 污内容 M3049 回归——污源构造 = read_file(...).unwrap() 进 eval
  // (非自递归夹具;自递归链净源化 = v72.18 JSON-quine 校准);对照 = eval 净字面量 run 正常。
  {
    const src80 = path.join(dir80, 'ev80.ming');
    fs.writeFileSync(src80, 'fn main() with io { print("ev80-ok"); }\n', 'utf8');
    const neg = j80(m80('v80_16_eval_neg.ming', [
      'use std.fs;',
      'use std.io;',
      '',
      'fn main() with io, eval, fs {',
      '    let u = std.fs.read_file("' + src80.replace(/\\/g, '/') + '").unwrap();',
      '    match eval(u) { Ok(s) => print(s), Err(e) => print("E:" + e) }',
      '}',
    ].join('\n')));
    check('v80.16:eval(污内容) → M3049(污内容永不动态执行,窗口机械关闭;check exit 1,首行码锁定)',
      neg.r.code === 1 && !!neg.j && neg.j.diagnostics.some(d => d.code === 'M3049'),
      `code=${neg.r.code} first=${JSON.stringify(firstCode80(neg.r))}`);
    const okP = m80('v80_16_eval_ok.ming', [
      'use std.io;',
      '',
      'fn main() with io, eval {',
      '    match eval("fn main() with io { print(\\"clean-ok\\"); }") {',
      '        Ok(s) => print("OK:" + s),',
      '        Err(e) => print("E:" + e),',
      '    }',
      '}',
    ].join('\n'));
    const runs = runAll80(okP);
    check('v80.16:eval(净字面量) 不受影响——Ok 载荷逐字(OK:clean-ok),三引擎一致',
      same80(runs, 'OK:clean-ok\n\n'), fmtRuns80(runs));
  }

  // v80.17 清单 11 引擎面:wasm/C 资格按载体判定(零新机制,回归核验)——(a) 污形参函数
  // (顶层 Untrusted[str] + 嵌套容器 Vec[Untrusted[str]] 解包)用资格内操作(strict exit 0,
  // 资格不因污点标注改变)且三引擎逐字;(b) 含污程序中既有具名守卫(unwrap_or 链/byte_len 非直调
  // 形态——对照实验:净 str byte_len 同码,资格按操作而非污点)仍 strict 可见 exit 2 原因具名,
  // 非 strict 回落输出一致。污点面不改写资格判定,回落永远可见 = 清单 11 的诚实回落语义。
  {
    const f80a = m80('v80_17_wasm_ok.ming', [
      'use std.unstr;',
      'use std.io;',
      '',
      'fn count(vs: Vec[Untrusted[str]]) -> i64 {',
      '    return vs.len();',
      '}',
      '',
      'fn has(u: Untrusted[str]) -> bool {',
      '    return u.contains("b");',
      '}',
      '',
      'fn main() with io {',
      '    let v: Vec[Untrusted[str]] = [std.unstr.mark("a"), std.unstr.mark("bb")];',
      '    print(str(count(v)));',
      '    print(str(has(std.unstr.mark("abc"))));',
      '}',
    ].join('\n'));
    const rs = runMing(['run', f80a, '--strict-wasm']);
    const runs = runAll80(f80a);
    check('v80.17:(a) 污形参 wasm 资格回归(清单 11)——Untrusted[str]/Vec[Untrusted[str]] 形参解包,资格内操作 strict-wasm exit 0,三引擎逐字(2/true)',
      rs.code === 0 && same80(runs, '2\ntrue\n'), `strict=${rs.code} ${JSON.stringify(rs.stderr.slice(0, 120))} ${fmtRuns80(runs)}`);
    const f80b = m80('v80_17_wasm_named.ming', [
      'use std.unstr;',
      'use std.io;',
      '',
      'fn blen(u: Untrusted[str]) -> i64 {',
      '    return u.byte_len();',
      '}',
      '',
      'fn main() with io {',
      '    print(str(blen(std.unstr.mark("abc"))));',
      '}',
    ].join('\n'));
    const rstrict = runMing(['run', f80b, '--strict-wasm']);
    const runsB = runAll80(f80b);
    check('v80.17:(b) 污形参 + 资格外操作仍具名回落——byte_len(非直调形态,净 str 同码)strict exit 2 原因具名(非直接调用),非 strict 回落输出三引擎一致(3)',
      rstrict.code === 2 && (rstrict.stderr ?? '').includes('strict-wasm: wasm 编译回落') && (rstrict.stderr ?? '').includes('非直接调用') && same80(runsB, '3\n'),
      `strict=${rstrict.code} ${JSON.stringify((rstrict.stderr ?? '').slice(0, 120))} ${fmtRuns80(runsB)}`);
    const f80c = m80('v80_17_wasm_twin.ming', [
      'use std.io;',
      '',
      'fn blen(u: str) -> i64 {',
      '    return u.byte_len();',
      '}',
      '',
      'fn main() with io {',
      '    print(str(blen("abc")));',
      '}',
    ].join('\n'));
    const rstrict2 = runMing(['run', f80c, '--strict-wasm']);
    const runsC = runAll80(f80c);
    const reasonB = ((rstrict.stderr ?? '').match(/wasm 编译回落\([^)]*\):([^\n]+)/) ?? [])[1] ?? '';
    const reasonC = ((rstrict2.stderr ?? '').match(/wasm 编译回落\([^)]*\):([^\n]+)/) ?? [])[1] ?? '';
    check('v80.17:(c) 资格判定污点中性(净/污孪生对照)——净 str 版 blen 与 (b) 污版同 strict 判定(exit 2 + 同原因字面),非 strict 输出同(3)',
      rstrict2.code === 2 && reasonB !== '' && reasonB === reasonC && same80(runsC, '3\n'),
      `strict=${rstrict2.code} reasonB=${JSON.stringify(reasonB)} reasonC=${JSON.stringify(reasonC)} ${fmtRuns80(runsC)}`);
  }

  // ---- v80.18:审查 B1 修正——污接收者 parse_i64 的 Err 载荷保污(keepResErr)----
  // 修复前:Err 文本回显原串且为净 str(审查实测 "LEAKED:不是有效的整数: \"SECRET-...\"" +
  // 净 str 直入 eval 零诊断——击穿 ADR-005);修复后:Ok 净 i64 不变,Err 载荷 Untrusted[str]。
  {
    const okSrc = [
      'use std.unstr;',
      '',
      'fn main() -> i64 with io {',
      '    let u: Untrusted[str] = std.unstr.mark("42");',
      '    match u.parse_i64() {',
      '        Ok(n) => print(str(n)),',
      '        Err(msg) => print("ERR"),',
      '    }',
      '    return 0;',
      '}',
    ].join('\n');
    const runsOk = runAll80(m80('v80_18_ok.ming', okSrc));
    check('v80.18:(a) Ok 路径净 i64 不变(keepResErr 只包 Err 载荷)——三引擎逐字(42)',
      same80(runsOk, '42\n'), fmtRuns80(runsOk));
    const leakSrc = [
      'use std.unstr;',
      '',
      'fn main() with io, eval {',
      '    let u: Untrusted[str] = std.unstr.mark("SECRET-abc");',
      '    match u.parse_i64() {',
      '        Ok(n) => print(str(n)),',
      '        Err(msg) => { let s: str = msg; eval(s); }',
      '    }',
      '    return 0;',
      '}',
    ].join('\n');
    const jL = j80(m80('v80_18_leak.ming', leakSrc));
    const dL = (jL.j && jL.j.diagnostics || []).find((x) => x.code === 'M3049');
    check('v80.18:(b) Err 载荷保污——污 Err msg 进净 str 槽 M3049,eval(污) 仍拒绝(审查实测的 eval 击穿就此关闭)',
      jL.r.code === 1 && jL.j !== null && !!dL,
      `exit=${jL.r.code} M3049=${!!dL} 首行=${firstCode80(jL.r)}`);
  }

  // ---- v80.19:审查 M1 裁决(翻转)——io.read_to_end → Untrusted[str](与 read_line 同源同污)----
  {
    const okSrc = ['use std.io;', '', 'fn main() with io {', '    let t: Untrusted[str] = std.io.read_to_end();', '    print(str(t.char_len()));', '}', ''].join('\n');
    const runsOk = runAll80(m80('v80_19_ok.ming', okSrc));
    const badSrc = ['use std.io;', '', 'fn main() with io {', '    let s: str = std.io.read_to_end();', '}', ''].join('\n');
    const jBad = j80(m80('v80_19_bad.ming', badSrc));
    const dBad = (jBad.j && jBad.j.diagnostics || []).find((x) => x.code === 'M3049');
    check('v80.19:M1 裁决(翻转)——read_to_end 污槽承接编译通过(EOF 空 Three 引擎 0\n)+ 净槽 M3049',
      same80(runsOk, '0\n') && jBad.r.code === 1 && !!dBad, fmtRuns80(runsOk));
  }

  // ---- v80.20:审查 m3——std.str.index_of 回归(字符下标口径/增补平面/None)----
  {
    const hitSrc = ['use std.str;', '', 'fn main() -> i64 with io {', '    print(str(str.index_of("a🎉b🎉cd", "cd").unwrap()));', '    return 0;', '}', ''].join('\n');
    const runsHit = runAll80(m80('v80_20_hit.ming', hitSrc));
    const noneSrc = ['use std.str;', '', 'fn main() -> i64 with io {', '    print(str(str.index_of("abc", "zz").unwrap_or(-1)));', '    return 0;', '}', ''].join('\n');
    const runsNone = runAll80(m80('v80_20_none.ming', noneSrc));
    check('v80.20:(a) index_of 字符下标(增补平面 🎉 按码点计)——三引擎逐字(4)',
      same80(runsHit, '4\n'), fmtRuns80(runsHit));
    check('v80.20:(b) index_of 未找到 None → unwrap_or(-1) 三引擎逐字(-1)',
      same80(runsNone, '-1\n'), fmtRuns80(runsNone));
  }

  // ---- v80.21:审查 m4 四锁定——exec args sink M3049/json.parse(接缝污 Json 直入) M3049/污+=污 保污正例 ----
  {
    // FRAG 自 §80.14 seam_neg 语料行程序化提取(run.mjs 源级转义原样,零手打反斜杠)。
    const FRAG = "std.unstr.mark(\"{\\\\\"a\\\\\":1}\")";
    const argsSrc = ['use std.unstr;', 'use std.proc;', '', 'fn main() with proc {', '    let t: Untrusted[str] = std.unstr.mark("x");', '    std.proc.exec("cmd", [t]);', '}', ''].join('\n');
    const jArgs = j80(m80('v80_21_args.ming', argsSrc));
    const dArgs = (jArgs.j && jArgs.j.diagnostics || []).find((x) => x.code === 'M3049');
    const tjSrc = ['use std.json;', 'use std.unstr;', 'use std.io;', '', 'fn main() with io {', '    match json.parse(std.unstr.mark("[1,2,3]")) {', '        Ok(u) => { let v = json.parse(u); },', '        Err(e) => print("PE:" + e),', '    }', '}', ''].join(String.fromCharCode(10));
    const jTj = j80(m80('v80_21_tj.ming', tjSrc));
    const dTj = (jTj.j && jTj.j.diagnostics || []).find((x) => x.code === 'M3049');
    const incSrc = ['use std.unstr;', '', 'fn main() -> i64 with io {', '    let mut t: Untrusted[str] = std.unstr.mark("x");', '    t += std.unstr.mark("y");', '    print(t);', '    return 0;', '}', ''].join('\n');
    const runsInc = runAll80(m80('v80_21_inc.ming', incSrc));
    check('v80.21:(a) exec args sink M3049+(b) json.parse(接缝污 Json 直入) M3049+(c) 污+=污累计保污经 print 透传逐字(xy)',
      jArgs.r.code === 1 && !!dArgs && jTj.r.code === 1 && !!dTj && same80(runsInc, 'xy\n'),
      `args=${!!dArgs} tj=${!!dTj} ${fmtRuns80(runsInc)}`);
  }

  // ---- §80-END
}

// 文件所有权:§81 = 本区全部用例。缺陷 #70(P1,v0.78):for 内 match 臂中的 continue
// → VM `内部错误: TypeError: iter.next is not a function` 进程崩溃(tree 正常,双引擎分歧)。
// 根因:match 编译为表达式,宗量(scrutinee)整个臂体期间留在操作数栈上;臂内 break/continue
// 的 JUMP 直达循环头/尾,栈上宗量未弹——for 的 ITERNEXT peek 栈顶把宗量误当迭代器
// (崩溃),while 虽不崩但每轮泄漏一个宗量值(JUMPFALSE 弹的是真条件,泄漏在下方)。
// 修复(src/compiler.js,纯字节码层,vm.js/interp.js 零改动):
//   ① compileStmt Break/Continue 发射前置 POP——弹掉"循环登记后新开的 match 宗量"层数
//     (popN = st.matchTemps - bctx.matchTemps;循环之前的外层宗量在迭代器之下,保留);
//   ② compileExpr Match:宗量编译后 st.matchTemps++、臂序列结束 --(词法计数器);
//   ③ For/While/WhileLet/Loop 四循环点在 breakCtx 登记 matchTemps 快照。
// 范围边界(实测):wasm 无 Match 分支 → 含 match 函数恒不 eligible,回落 VM(本修复面),
//   strict-wasm 三态 'none' exit 0 不变;cc emitValue 对"块含语句的臂"诚实 C1 拒绝,
//   无错值面;tree 递归求值天然正确,零改动。语料源自 tools/log_analyzer.ming 迁移期形态。
{
  const dir81 = path.join(TMP, 'v81');
  fs.mkdirSync(dir81, { recursive: true });
  const m81 = (name, src) => { const f = path.join(dir81, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const flags81 = ['', '--no-wasm', '--tree'];
  const runAll81 = (p) => flags81.map(fl => runMing(fl ? ['run', p, fl] : ['run', p]));
  const same81 = (runs, want) => runs.every(r => r.code === 0 && r.stdout === want);
  const fmtRuns81 = (runs) => runs.map(r => `${r.code}:${JSON.stringify(r.stdout)}/${JSON.stringify((r.stderr ?? '').split('\n')[0])}`).join(' | ');

  // v81.1 基线形态(#70 最小复现,log_analyzer 迁移期原形态):for-in + match 臂 continue。
  // 修复前 VM 内部错误 exit 2;期望 stdout = "2\n3\n" 三引擎逐字。
  {
    const f = m81('v81_1_probe.ming', [
      'fn main() -> i64 with io {',
      '    let v: Vec[i64] = [1, 2, 3];',
      '    for x in v {',
      '        match x {',
      '            1 => { continue; }',
      '            _ => { print(str(x)); }',
      '        }',
      '    }',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll81(f);
    check('v81.1:for-in + match 臂 continue(#70 基线)——三引擎逐字 2\\n3\\n exit 0(修复前 VM iter.next 崩溃)',
      same81(runs, '2\n3\n'), fmtRuns81(runs));
    const strict = runMing(['run', f, '--strict-wasm']);
    check('v81.1b:同语料 --strict-wasm exit 0(含 match 函数恒不 eligible,三态 none,v53.4/v72.13 口径零变化)',
      strict.code === 0 && strict.stdout === '2\n3\n', `code=${strict.code} out=${JSON.stringify(strict.stdout)}`);
  }

  // v81.2 break 在 match 臂内(修复前静默泄漏宗量+迭代器,输出侥幸一致;修复后栈干净)。
  {
    const f = m81('v81_2_break.ming', [
      'fn main() -> i64 with io {',
      '    let v: Vec[i64] = [1, 2, 3];',
      '    for x in v {',
      '        match x {',
      '            1 => { break; }',
      '            _ => { print(str(x)); }',
      '        }',
      '    }',
      '    print("done");',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll81(f);
    check('v81.2:match 臂内 break——三引擎逐字 done(宗量前置弹栈,迭代器泄漏面消除)',
      same81(runs, 'done\n'), fmtRuns81(runs));
  }

  // v81.3 match 值形态(表达式位置)含 continue 臂——never 臂与 i64 臂统一(修复前同崩)。
  {
    const f = m81('v81_3_expr.ming', [
      'fn main() -> i64 with io {',
      '    let v: Vec[i64] = [1, 2, 3];',
      '    for x in v {',
      '        let y = match x {',
      '            1 => { continue; }',
      '            _ => x * 10,',
      '        };',
      '        print(str(y));',
      '    }',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll81(f);
    check('v81.3:match 值形态(let y = match)含 continue 臂——三引擎逐字 20\\n30\\n',
      same81(runs, '20\n30\n'), fmtRuns81(runs));
  }

  // v81.4 嵌套 match:两层宗量同时在栈,内层臂 continue 需弹两层(修复前同崩)。
  {
    const f = m81('v81_4_nested.ming', [
      'fn main() -> i64 with io {',
      '    let v: Vec[i64] = [1, 2, 3, 4];',
      '    for x in v {',
      '        match x {',
      '            1 => { continue; }',
      '            2 => {',
      '                match x {',
      '                    2 => { continue; }',
      '                    _ => { print("never"); }',
      '                }',
      '                print("after-inner");',
      '            }',
      '            _ => { print(str(x)); }',
      '        }',
      '        print("tail");',
      '    }',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll81(f);
    check('v81.4:嵌套 match 臂内 continue(两层宗量)——三引擎逐字 3\\ntail\\n4\\ntail\\n',
      same81(runs, '3\ntail\n4\ntail\n'), fmtRuns81(runs));
  }

  // v81.5 嵌套 for:内层 match 臂 continue/break 只作用内层循环(修复前内层 ITERNEXT 同崩)。
  {
    const f = m81('v81_5_nestfor.ming', [
      'fn main() -> i64 with io {',
      '    for a in [1, 2] {',
      '        for b in [1, 2, 3] {',
      '            match b {',
      '                1 => { continue; }',
      '                3 => { break; }',
      '                _ => { print(str(a) + str(b)); }',
      '            }',
      '            print("inner-tail");',
      '        }',
      '        print("outer-iter");',
      '    }',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll81(f);
    check('v81.5:嵌套 for + match 臂 continue/break(内层宗量只弹到内层循环头)——三引擎逐字 12\\ninner-tail\\nouter-iter\\n22\\ninner-tail\\nouter-iter\\n',
      same81(runs, '12\ninner-tail\nouter-iter\n22\ninner-tail\nouter-iter\n'), fmtRuns81(runs));
  }

  // v81.6 多臂 continue + guard 臂 continue(guard 失败落点栈平衡不回退)。
  {
    const f = m81('v81_6_multi.ming', [
      'fn main() -> i64 with io {',
      '    for x in [1, 2, 3, 4, 5] {',
      '        match x {',
      '            1 => { continue; }',
      '            2 if x > 0 => { continue; }',
      '            3 => { print("three"); }',
      '            _ => { print(str(x)); }',
      '        }',
      '        print("t");',
      '    }',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll81(f);
    check('v81.6:多臂 continue + guard 臂 continue——三引擎逐字 three\\nt\\n4\\nt\\n5\\nt\\n',
      same81(runs, 'three\nt\n4\nt\n5\nt\n'), fmtRuns81(runs));
  }

  // v81.7 guard 位置嵌套 match 表达式(宗量嵌宗量)+ guard 臂 continue。
  {
    const f = m81('v81_7_guard.ming', [
      'fn main() -> i64 with io {',
      '    for x in [1, 2] {',
      '        match x {',
      '            1 if match x { 1 => true, _ => false } => { print("one"); }',
      '            _ => { print(str(x)); }',
      '        }',
      '    }',
      '    for y in [1, 2, 3] {',
      '        match y {',
      '            2 => { print("two"); }',
      '            _ if y == 3 => { continue; }',
      '            _ => { print(str(y)); }',
      '        }',
      '        print("g");',
      '    }',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll81(f);
    check('v81.7:guard 嵌套 match + guard 臂 continue——三引擎逐字 one\\n2\\n1\\ng\\ntwo\\ng\\n',
      same81(runs, 'one\n2\n1\ng\ntwo\ng\n'), fmtRuns81(runs));
  }

  // v81.8 while + match 臂 continue/break(修复前不崩但每轮泄漏宗量;修复后语义不变、栈干净)。
  {
    const f = m81('v81_8_while.ming', [
      'fn main() -> i64 with io {',
      '    let mut i = 0;',
      '    while i < 5 {',
      '        i += 1;',
      '        match i {',
      '            1 => { continue; }',
      '            3 => { break; }',
      '            _ => { print(str(i)); }',
      '        }',
      '    }',
      '    print(str(i));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll81(f);
    check('v81.8:while + match 臂 continue/break——三引擎逐字 2\\n3\\n(泄漏面消除,行为与 tree 逐字)',
      same81(runs, '2\n3\n'), fmtRuns81(runs));
  }

  // v81.9 while-let + match 臂 continue(PATMATCH 路径循环;修复前泄漏)。
  {
    const f = m81('v81_9_wlet.ming', [
      'fn getv(i: i64) -> Option[i64] { if i % 2 == 0 { return Some(i); } return None; }',
      'fn main() -> i64 with io {',
      '    let mut k = 0;',
      '    while let Some(n) = getv(k) {',
      '        k += 1;',
      '        match n {',
      '            0 => { continue; }',
      '            2 => { print("two"); }',
      '            _ => { print(str(n)); }',
      '        }',
      '        print("wt");',
      '    }',
      '    print("done " + str(k));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll81(f);
    check('v81.9:while-let + match 臂 continue——三引擎逐字 done 1(getv(0)=Some(0)→continue,getv(1)=None 退出)',
      same81(runs, 'done 1\n'), fmtRuns81(runs));
  }

  // v81.10 bare loop + match 臂 continue/break(loop 表达式值 = break 落点 unit)。
  {
    const f = m81('v81_10_loop.ming', [
      'fn main() -> i64 with io {',
      '    let mut i = 0;',
      '    loop {',
      '        i += 1;',
      '        match i {',
      '            1 => { continue; }',
      '            2 => { print("loop-two"); }',
      '            _ => { break; }',
      '        }',
      '    }',
      '    print(str(i));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll81(f);
    check('v81.10:bare loop + match 臂 continue/break——三引擎逐字 loop-two\\n3\\n',
      same81(runs, 'loop-two\n3\n'), fmtRuns81(runs));
  }

  // v81.11 if 表达式臂与臂内块(if 分支无活宗量;宗量来自外层 match,继续弹一层)。
  {
    const f = m81('v81_11_ifarm.ming', [
      'fn main() -> i64 with io {',
      '    for x in [1, 2, 3] {',
      '        match x {',
      '            1 => if x == 1 { continue; } else { print("no"); },',
      '            2 => { if x == 2 { continue; } print("no2"); }',
      '            _ => { print(str(x)); }',
      '        }',
      '        print("t");',
      '    }',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll81(f);
    check('v81.11:if 表达式臂/臂内块 continue——三引擎逐字 3\\nt\\n',
      same81(runs, '3\nt\n'), fmtRuns81(runs));
  }

  // v81.12 unsafe 块内 continue(match 臂内;inLoop 穿透 unsafe,修复前同面泄漏/崩溃)。
  {
    const f = m81('v81_12_unsafe.ming', [
      'fn main() -> i64 with io, unsafe {',
      '    let mut i = 0;',
      '    while i < 3 {',
      '        i += 1;',
      '        match i {',
      '            1 => { unsafe { continue; } }',
      '            _ => { print("u" + str(i)); }',
      '        }',
      '        print("ut");',
      '    }',
      '    print("end");',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll81(f);
    check('v81.12:unsafe 块内 continue(臂内)——三引擎逐字 u2\\nut\\nu3\\nut\\nend\\n(块内无指针操作,M4016 不触发)',
      same81(runs, 'u2\nut\nu3\nut\nend\n'), fmtRuns81(runs));
  }

  // v81.13 连续多轮 continue 的栈界回归:1000 轮全部走 continue 臂(修复前 while 形态每轮
  // 泄漏 1 个宗量值;for 形态首轮即崩——此处 3 引擎逐字锁定无泄漏累积可观测面)。
  {
    const f = m81('v81_13_stress.ming', [
      'fn main() -> i64 with io {',
      '    let mut n = 0;',
      '    for x in 0..1000 {',
      '        match x {',
      '            _ => { continue; }',
      '        }',
      '    }',
      '    while n < 1000 {',
      '        n += 1;',
      '        match n {',
      '            _ => { continue; }',
      '        }',
      '    }',
      '    print(str(n));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll81(f);
    check('v81.13:1000 轮 continue 臂(for+while)栈不增长——三引擎逐字 1000',
      same81(runs, '1000\n'), fmtRuns81(runs));
  }

  // v81.14 engdiff 多后端差分(基线语料 tree/vm(wasm)/vm-only 三腿一致)。
  {
    const f = m81('v81_14_diff.ming', [
      'fn main() -> i64 with io {',
      '    let mut total = 0;',
      '    for x in [1, 2, 3, 4, 5, 6] {',
      '        match x % 3 {',
      '            0 => { continue; }',
      '            _ => { total += x; }',
      '        }',
      '    }',
      '    print(str(total));',
      '    return 0;',
      '}',
    ].join('\n'));
    const d = runMing(['tools', 'diff', f]);
    check('v81.14:engdiff 三后端差分一致(match-in-for continue 载荷)——退出码 0',
      d.code === 0 && (d.stdout ?? '').includes('engdiff: 一致'), `code=${d.code} out=${JSON.stringify((d.stdout ?? '').split('\n')[0])}`);
    const runs = runAll81(f);
    check('v81.14b:同语料三引擎逐字 12(1+2+4+5,跳过 3/6)',
      same81(runs, '12\n'), fmtRuns81(runs));
  }

  // v81.15 既有语义回归:无 match 的 break/continue 字节码路径零变化(popN=0 → 无前置 POP,
  // 与 v0.77 逐字节同)。语料 = 纯 for/while/loop break+continue 黄金输出。
  {
    const f = m81('v81_15_plain.ming', [
      'fn main() -> i64 with io {',
      '    let mut s = 0;',
      '    for x in 1..10 {',
      '        if x % 2 == 0 { continue; }',
      '        if x > 7 { break; }',
      '        s += x;',
      '    }',
      '    let mut t = 0;',
      '    let mut k = 0;',
      '    while k < 100 {',
      '        k += 1;',
      '        if k % 3 == 0 { continue; }',
      '        if k > 9 { break; }',
      '        t += k;',
      '    }',
      '    print(str(s) + "," + str(t));',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll81(f);
    check('v81.15:无 match 的 continue/break(1+3+5+7=16;1+2+4+5+7+8=27)——三引擎逐字(既有语义零变化)',
      same81(runs, '16,27\n'), fmtRuns81(runs));
  }

  // v81.16 外层 match 包住循环:外层宗量位于迭代器之下必须跨循环存活,popN 只弹
  // 循环内新开的宗量层(快照不变量;修复前内层 ITERNEXT 同崩,修复后外层臂继续执行)。
  {
    const f = m81('v81_16_outer.ming', [
      'fn main() -> i64 with io {',
      '    let a = 1;',
      '    match a {',
      '        1 => {',
      '            for x in [1, 2, 3] {',
      '                match x {',
      '                    2 => { break; }',
      '                    3 => { continue; }',
      '                    _ => { print(str(x)); }',
      '                }',
      '                print("it");',
      '            }',
      '            print("after-loop");',
      '        }',
      '        _ => { print("no"); }',
      '    }',
      '    return 0;',
      '}',
    ].join('\n'));
    const runs = runAll81(f);
    check('v81.16:外层 match 包住循环(宗量跨循环存活)——三引擎逐字 1\\nit\\nafter-loop\\n',
      same81(runs, '1\nit\nafter-loop\n'), fmtRuns81(runs));
  }


  // ---- v81.17:审查 MINOR-2 补测——三层嵌套 match popN=3(快照不变量激进面)----
  {
    const p = m81('v81_17_pop3.ming', [
      'fn main() -> i64 with io {',
      '    for x in [1, 2, 3] {',
      '        match x {',
      '            _ => {',
      '                match x {',
      '                    _ => {',
      '                        match x {',
      '                            2 => { continue; }',
      '                            _ => { print(str(x)); }',
      '                        }',
      '                    }',
      '                }',
      '            }',
      '        }',
      '    }',
      '    return 0;',
      '}',
    ].join(String.fromCharCode(10)));
    const runs = runAll81(p);
    check('v81.17:三层嵌套 match popN=3——continue 恰弹三层宗量(return 2),三引擎逐字(1\n3\n)',
      same81(runs, '1\n3\n'), fmtRuns81(runs));
  }

  // ---- v81.18:审查 MINOR-2 补测——循环在 match 臂内,两层各有 match+continue(跨快照边界 popN=1/1)----
  {
    const p = m81('v81_18_cross.ming', [
      'fn main() -> i64 with io {',
      '    for x in [1, 2] {',
      '        match x {',
      '            _ => {',
      '                for y in [1, 2] {',
      '                    match y {',
      '                        1 => { continue; }',
      '                        _ => { print(str(x) + str(y)); }',
      '                    }',
      '                }',
      '            }',
      '        }',
      '    }',
      '    return 0;',
      '}',
    ].join(String.fromCharCode(10)));
    const runs = runAll81(p);
    check('v81.18:循环在 match 臂内跨快照边界(popN=1/1)——内层 continue 只弹内层宗量,外层宗量跨迭代存活,三引擎逐字(12\n22\n)',
      same81(runs, '12\n22\n'), fmtRuns81(runs));
  }

  // ---- §81-END
}

// 文件所有权:§82 = 本区全部用例。缺陷 #71(P1,v0.79):循环内 lambda 体裸 continue/break
// 过 check(checkLambda 的 ctx2 = {...ctx} 保留外层 inLoop → M3010/M3011 不发射),且块尾
// never 使 g 可传 HOF——调用时三态分歧:tree 引擎 ContSig/BrkSig 穿透 lambda 调用帧被
// 外层循环捕获(吞迭代,exit 0);VM compileLambda 子状态无 breakCtx 走防御分支发射裸
// POP(无 JUMP 落点)弹穿全帧共享操作数栈(内部错误 TypeError,exit 2)。语料 .zcode/v78/
// t_l6.ming(v0.78 实现 agent 同族发现,独立可复现)。修复(语义定案:lambda 体是新函数
// 边界,continue/break 不穿透——与本地函数/普通函数一致,v0.59 #44 先例):
//   ① checker(checkLambda):ctx2 重置 inLoop: false——lambda 内裸 continue/break 发
//     M3011/M3010(消息与既有文案逐字);lambda 体自己的 for/while/loop 正常置位,
//     其内部 continue/break 合法且只作用于 lambda 内的循环。
//   ② compiler:compileLambda 子状态不携带 breakCtx(既有事实,注释显式化)+ compileStmt
//     Break/Continue 防御分支由裸 POP 改具名 CompileError(纵深防御;修复后不可达,
//     审查 MINOR-3 同点)。
// 零校准锚点:§81 全形态(match 臂 continue/break 三引擎逐字)在全量回归中逐字复跑;
// git archive HEAD 对照:v0.78 语料仅 t_l6/t_lambda 两文件新增 M3011(均为本缺陷家族,
// 修复目标),其余语料诊断逐字不变。
{
  const dir82 = path.join(TMP, 'v82');
  fs.mkdirSync(dir82, { recursive: true });
  const m82 = (name, src) => { const f = path.join(dir82, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const j82 = (p) => { const r = runMing(['check', p, '--json']); try { return { r, j: JSON.parse(r.stdout) }; } catch { return { r, j: null }; } };
  const codes82 = (j) => (j?.diagnostics ?? []).map(d => d.code);
  const flags82 = ['', '--no-wasm', '--tree'];
  const runAll82 = (p) => flags82.map(fl => runMing(fl ? ['run', p, fl] : ['run', p]));
  const same82 = (runs, want) => runs.every(r => r.code === 0 && r.stdout === want);
  const fmtRuns82 = (runs) => runs.map(r => `${r.code}:${JSON.stringify(r.stdout)}`).join(' | ');

  // v82.1 基线形态(#71 语料 t_l6 原样):for 内 lambda 体裸 continue + 传 map。
  // 修复前三态:check exit 0 / tree exit 0 吞迭代 / VM exit 2 内部错误。
  {
    const f = m82('v82_1_corpus.ming', [
      'fn main() -> i64 with io {',
      '    let v: Vec[i64] = [1, 2, 3];',
      '    for x in v {',
      '        let g = (a: i64) => { continue; };',
      '        let w = v.map(g);',
      '        print(str(x));',
      '    }',
      '    return 0;',
      '}',
    ].join('\n'));
    const { r: chk, j } = j82(f);
    const m3011 = (j?.diagnostics ?? []).find(d => d.code === 'M3011');
    check('v82.1:for 内 lambda 体裸 continue(#71 语料)——check 拒绝 M3011"continue 只能出现在循环内"(错误位=continue 自身)',
      chk.code === 1 && j?.ok === false && m3011 != null
      && m3011.message === 'continue 只能出现在循环内' && m3011.severity === 'error'
      && m3011.line === 4,
      `chk=${chk.code} ok=${j?.ok} codes=${JSON.stringify(codes82(j))} m3011=${JSON.stringify(m3011)}`);
    const runs = runAll82(f).map(x => ({ code: x.code, stdout: x.stdout }));
    check('v82.1b:同语料三引擎均不执行(check 层拦截后无运行形态)——exit 1 且 stdout 空',
      runs.every(x => x.code === 1 && x.stdout === ''), fmtRuns82(runs));
  }

  // v82.2 对偶形态:for 内 lambda 体裸 break → M3010(消息与既有文案逐字)。
  {
    const f = m82('v82_2_break.ming', [
      'fn main() -> i64 with io {',
      '    let v: Vec[i64] = [1, 2, 3];',
      '    for x in v {',
      '        let g = (a: i64) => { break; };',
      '        let _ = v.map(g);',
      '        print(str(x));',
      '    }',
      '    return 0;',
      '}',
    ].join('\n'));
    const { r: chk, j } = j82(f);
    const m3010 = (j?.diagnostics ?? []).find(d => d.code === 'M3010');
    check('v82.2:for 内 lambda 体裸 break——check 拒绝 M3010"break 只能出现在循环内"',
      chk.code === 1 && m3010 != null && m3010.message === 'break 只能出现在循环内'
      && m3010.severity === 'error' && m3010.line === 4,
      `chk=${chk.code} codes=${JSON.stringify(codes82(j))} m3010=${JSON.stringify(m3010)}`);
  }

  // v82.3 语义定案正例:lambda 体自己的 for + continue 合法——continue 只作用于
  // lambda 内的循环,外层循环不受影响(三引擎逐字;修复前该形态本就合法,零校准)。
  {
    const f = m82('v82_3_own_loop.ming', [
      'fn main() -> i64 with io {',
      '    let v: Vec[i64] = [1, 2, 3];',
      '    let g = (n: i64) => {',
      '        let mut acc = 0;',
      '        for i in 0..n {',
      '            if i % 2 == 0 { continue; }',
      '            acc += i;',
      '        }',
      '        return acc;',
      '    };',
      '    for x in v {',
      '        let w = v.map(g);',
      '        print(str(x) + ":" + str(w.get(0).unwrap_or(-1)));',
      '    }',
      '    return 0;',
      '}',
    ].join('\n'));
    const { r: chk, j } = j82(f);
    const runs = runAll82(f);
    check('v82.3:lambda 体自带 for + continue 合法(外层每迭代照常打印)——check 0 + 三引擎逐字 1:0\\n2:0\\n3:0\\n',
      chk.code === 0 && codes82(j).every(c => !c.startsWith('M')) && same82(runs, '1:0\n2:0\n3:0\n'),
      `chk=${chk.code} codes=${JSON.stringify(codes82(j))} ${fmtRuns82(runs)}`);
  }

  // v82.4 lambda 体自带 while + break 合法(对偶形态)——break 只作用于 lambda 内循环。
  {
    const f = m82('v82_4_own_while.ming', [
      'fn main() -> i64 with io {',
      '    let find = (n: i64) => {',
      '        let mut i = 0;',
      '        while i < n {',
      '            if i * i >= n { break; }',
      '            i += 1;',
      '        }',
      '        return i;',
      '    };',
      '    print(str(find(10)));',
      '    print(str(find(1)));',
      '    return 0;',
      '}',
    ].join('\n'));
    const { r: chk } = j82(f);
    const runs = runAll82(f);
    check('v82.4:lambda 体自带 while + break 合法——check 0 + 三引擎逐字 4\\n1\\n',
      chk.code === 0 && same82(runs, '4\n1\n'), `chk=${chk.code} ${fmtRuns82(runs)}`);
  }

  // v82.5 HOF 场景(缺陷报告的"块尾 never 使 g 可传 HOF"通道):循环内 lambda 传 map——
  // 合法 lambda(无裸 continue/break)行为不变;非法形态已在 v82.1 于 check 层拦截,
  // 不存在"never 尾 lambda 进入 map"的运行形态。
  {
    const f = m82('v82_5_hof.ming', [
      'fn main() -> i64 with io {',
      '    let v: Vec[i64] = [1, 2, 3];',
      '    for x in v {',
      '        let g = (a: i64) => a * 2;',
      '        let w = v.map(g);',
      '        print(str(x) + "->" + str(w.get(0).unwrap_or(-1)));',
      '    }',
      '    return 0;',
      '}',
    ].join('\n'));
    const { r: chk } = j82(f);
    const runs = runAll82(f);
    check('v82.5:循环内 lambda 传 map(HOF 通道正例)——check 0 + 三引擎逐字 1->2\\n2->2\\n3->2\\n',
      chk.code === 0 && same82(runs, '1->2\n2->2\n3->2\n'), `chk=${chk.code} ${fmtRuns82(runs)}`);
  }

  // v82.6 边界归属:嵌套 lambda 的裸 continue 归属内层边界(恰 1 条 M3011);
  // 顶层裸 continue(无 lambda、无循环)维持既有口径 M3011(零校准)。
  {
    const f1 = m82('v82_6_nested.ming', [
      'fn main() -> i64 with io {',
      '    let v: Vec[i64] = [1, 2];',
      '    for x in v {',
      '        let outer = (a: i64) => {',
      '            let inner = (b: i64) => { continue; };',
      '            return inner(a);',
      '        };',
      '        let _ = v.map(outer);',
      '        print(str(x));',
      '    }',
      '    return 0;',
      '}',
    ].join('\n'));
    const r1 = j82(f1);
    const m1 = (r1.j?.diagnostics ?? []).filter(d => d.code === 'M3011');
    const f2 = m82('v82_6_toplevel.ming', [
      'fn main() -> i64 with io {',
      '    continue;',
      '    return 0;',
      '}',
    ].join('\n'));
    const r2 = j82(f2);
    const m2 = (r2.j?.diagnostics ?? []).filter(d => d.code === 'M3011');
    check('v82.6:嵌套 lambda 裸 continue 恰 1 条 M3011 归属内层(line 5) + 顶层裸 continue 维持 M3011(零校准)',
      r1.r.code === 1 && m1.length === 1 && m1[0].line === 5
      && r2.r.code === 1 && m2.length === 1 && m2[0].line === 2,
      `nested=${r1.r.code} m=${JSON.stringify(m1)} | top=${r2.r.code} m=${JSON.stringify(m2)}`);
  }

  // v82.7 compiler 纵深防御断言(白盒):剥掉 M3010/M3011 模拟 checker/编译器边界不一致,
  // compile 必须以具名 CompileError 失败(修复前:裸 POP 静默发射 → VM 弹穿共享操作数栈
  // 内部错误崩溃)。修复后正常管线不可达;此处仅锁定"防御分支具名、不裸 POP"。
  {
    const f = m82('v82_7_defense.ming', [
      'fn main() -> i64 with io {',
      '    let v: Vec[i64] = [1, 2, 3];',
      '    for x in v {',
      '        let g = (a: i64) => { continue; };',
      '        let _ = v.map(g);',
      '    }',
      '    return 0;',
      '}',
    ].join('\n'));
    let thrown = null;
    try {
      const c = new Checker(f);
      const result = c.run();
      result.diags = result.diags.filter(d => !/M3010|M3011/.test(d.code));
      compile(result);
    } catch (e) {
      thrown = e;
    }
    check('v82.7:防御分支(白盒)——剥 M3011 后 compile 具名 CompileError"lambda/本地函数体内的 break/continue 缺少循环上下文"(不再裸 POP)',
      thrown instanceof CompileError && thrown.message.includes('lambda/本地函数体内的 break/continue 缺少循环上下文'),
      `thrown=${thrown ? thrown.name + ': ' + thrown.message : 'null(未抛——裸 POP 静默)'}`);
  }

  // v82.8 既有合法形态零校准:lambda 体内的 loop{break}(loop 是 lambda 自己的循环)
  // 仍合法——v60.48 形态在函数边界语义下的行为不变。
  {
    const f = m82('v82_8_loop_break.ming', [
      'fn main() with io {',
      '  let f = () => { loop { break; } };',
      '  f();',
      '  print("ok");',
      '}',
      '',
    ].join('\n'));
    const { r: chk } = j82(f);
    const runs = runAll82(f);
    check('v82.8:lambda 体自带 loop{break} 仍合法(v60.48 形态零校准)——check 0 + 三引擎逐字 ok',
      chk.code === 0 && same82(runs, 'ok\n'), `chk=${chk.code} ${fmtRuns82(runs)}`);
  }

  // ---- 83. v0.79 工具追加:xnsni(URL → xn-- 十六进制 SNI 改写,CCS 2026 §4.3 CircumVolve 方法)----
  // 工具本体 tools/xnsni.ming + TOOL_CMDS 注册;本分节锁十六进制向量与错误纪律。
  {
    // v83.1 论文示例向量逐字:cloudflare.com → xn--636c6f7564666c6172652e636f6d
    const r1 = runMing(['tools', 'xnsni', 'https://cloudflare.com/ping']);
    check('v83.1:xnsni 论文示例向量——cloudflare.com → xn--636c6f7564666c6172652e636f6d(sni/url/curl 三行含)+ exit 0',
      r1.code === 0 && r1.stdout.includes("sni:    xn--636c6f7564666c6172652e636f6d")
        && r1.stdout.includes("https://xn--636c6f7564666c6172652e636f6d/ping")
        && r1.stdout.includes("--connect-to") && r1.stdout.includes(":443:cloudflare.com:443"),
      `code=${r1.code} out=${JSON.stringify(r1.stdout.slice(0,160))}`);
    // v83.2 http+端口+路径形态:example.com:8080 → xn--6578616d706c652e636f6d,端口 8080 透传
    const r2 = runMing(['tools', 'xnsni', 'http://example.com:8080/a/b?x=1']);
    check('v83.2:http+端口形态——sni=xn--6578616d706c652e636f6d / port 8080 / 路径与查询串保留 / exit 0',
      r2.code === 0 && r2.stdout.includes("sni:    xn--6578616d706c652e636f6d")
        && r2.stdout.includes("port:   8080")
        && r2.stdout.includes("http://xn--6578616d706c652e636f6d/a/b?x=1"),
      `code=${r2.code} out=${JSON.stringify(r2.stdout.slice(0,160))}`);
    // v83.3 错误纪律:空参 → usage 走 stderr + exit 1(不静默成功)
    const r3 = runMing(['tools', 'xnsni']);
    check('v83.3:xnsni 错误纪律——空参 usage 走 stderr + exit 1',
      r3.code === 1 && (r3.stderr || '').includes("用法:") && r3.stdout === '',
      `code=${r3.code} stderr=${JSON.stringify((r3.stderr||'').slice(0,80))} stdout=${JSON.stringify(r3.stdout)}`);
  }

    // v83.4 xnopen:用法纪律(空参 → exit 1 + stderr 用法)
    const r4 = runMing(['tools', 'xnopen']);
    check('v83.4:xnopen 错误纪律——空参 usage 走 stderr + exit 1',
      r4.code === 1 && (r4.stderr || '').includes('用法:') && r4.stdout === '',
      `code=${r4.code} stderr=${JSON.stringify((r4.stderr||'').slice(0,80))}`);
    // v83.5 xnopen:离线探测三段判定确定性——127.0.0.1:1 两端都不可达 → 改写不可达判定
    const r5 = runMing(['tools', 'xnopen', 'http://127.0.0.1:1/', '--', '--no-chrome']);
    check('v83.5:xnopen 离线探测判定——127.0.0.1:1 原/改写均 0 + 改写不可达判定行 + exit 0',
      r5.code === 0 && r5.stdout.includes('原 URL:  0') && r5.stdout.includes('改写后:  0')
        && r5.stdout.includes('改写不可达'),
      `code=${r5.code} out=${JSON.stringify(r5.stdout.slice(0,200))}`);
  // ---- §82-END
}

