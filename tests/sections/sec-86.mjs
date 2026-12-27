// ===================== 86. v0.81:tree ContSig 硬化 + json_query C0 序列化收敛 =====================
secBegin('86');
// 文件所有权:§86 = 本区全部用例。两项引擎一致性清账(plan §4.12.5):
//   ① tree 引擎 ContSig/BrkSig 纵深防御(v0.79 独立审查 NOTE-1)——src/interp.js 新增
//     brkContGuard:callClosure(闭包分支)/callLocalFn 的 catch 在 RetSig 之后检查
//     BrkSig/ContSig,到达函数边界即抛具名 Panic M4001(与 compiler.js compileStmt
//     Break/Continue 防御分支 v0.79 ② 同模式同口径;M4001 = 既有内部不变量码,零新增
//     M 码)。checker 已在函数边界拒绝裸 continue/break(M3010/M3011),循环内合法信号
//     由循环 execStmt catch 就地消化——守卫正常程序不可达,白盒经合成闭包/本地函数
//     直连内部方法验证(v82.7 同做法;信号由 body AST {nt:'Continue'/'Break'} 经
//     execStmt 抛出真实 BrkSig/ContSig,不经导出面)。
//   ② json_query C0 序列化收敛(v0.77 迁移期登记 → 本版修复)——tools/json_query.ming
//     重建路径 json_escape/json_escape_u 补 27 条 C0 replace(0x00–0x07/0x0B/0x0E–0x1F;
//     \b \t \n \f \r 短形态既有),与引擎 jsonWrite(debug(Json))逐字节一致。黄金锚
//     实测:\u0001 → \u0001(小写四位补零),DEL U+007F 引擎不转义 → 工具同口径原样
//     透出(v0.77"语言面无码点数值途径"登记以 replace 字面量枚举修正收敛——无需码点
//     算术)。良性路径(不含 C0)输出与 HEAD 版本逐字节不变(黄金期望锁定)。
{
  const dir86 = path.join(TMP, 'v86');
  fs.mkdirSync(dir86, { recursive: true });
  const m86 = (name, src) => { const f = path.join(dir86, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const flags86 = ['', '--no-wasm', '--tree'];
  const runAll86 = (p) => flags86.map(fl => runMing(fl ? ['run', p, fl] : ['run', p]));
  const same86 = (runs, want) => runs.every(r => r.code === 0 && r.stdout === want);
  const fmtRuns86 = (runs) => runs.map(r => `${r.code}:${JSON.stringify(r.stdout)}`).join(' | ');
  const GUARD_MSG_86 = '内部错误(树引擎):lambda/本地函数体内的 break/continue 穿透了函数调用帧(checker 已拦截,不应到达)';

  // 白盒助手:真实 Checker 管线取 checkResult;VMInterp tree 模式 = 纯树引擎实例
  // (callClosure/callLocalFn 走 Interp 原型链,不含 VM 编译路径)
  const wb86 = () => {
    const f = m86('v86_wb.ming', 'fn main() -> i64 with io { let g = (a: i64) => a + 1; print(g(1)); return 0; }\n');
    return new VMInterp(new Checker(f).run(), { capture: true, tree: true });
  };
  const callClo86 = (bodyNode) => {
    const interp = wb86();
    const clo = {
      t: 'closure', params: [{ name: 'a' }],
      body: { nt: 'BlockExpr', block: { stmts: [bodyNode] } },
      env: { vars: new Map(), parent: null, mod: null }, fnType: null,
    };
    try { driveOnce(interp.callClosure(clo, [{ t: 'int', v: 1n }], null)); return null; } catch (e) { return e; }
  };
  const callLocalFn86 = (bodyNode) => {
    const interp = wb86();
    const sig = { decl: { params: [], body: { stmts: [bodyNode] }, ensures: null, requires: null, name: 'lf' }, env: null, mod: null, name: 'lf' };
    try { driveOnce(interp.callLocalFn(sig, [], { span: null })); return null; } catch (e) { return e; }
  };

  // v86.1–v86.3 ContSig/BrkSig 白盒:守卫具名 M4001,消息逐字
  {
    const eC = callClo86({ nt: 'Continue', span: { file: 'wb', line: 1, col: 1 } });
    check('v86.1:ContSig 白盒(callClosure·tree)——合成闭包体裸 continue 具名 Panic M4001 消息逐字(不再穿透)',
      eC != null && eC.code === 'M4001' && eC.message === GUARD_MSG_86,
      `e=${eC ? eC.constructor.name + ':' + eC.code + ':' + eC.message : 'null(信号穿透——守卫缺失)'}`);
    const eB = callClo86({ nt: 'Break', span: { file: 'wb', line: 1, col: 1 } });
    check('v86.2:BrkSig 白盒(callClosure·tree)——合成闭包体裸 break 同消息逐字',
      eB != null && eB.code === 'M4001' && eB.message === GUARD_MSG_86,
      `e=${eB ? eB.constructor.name + ':' + eB.code + ':' + eB.message : 'null(信号穿透——守卫缺失)'}`);
    const eL = callLocalFn86({ nt: 'Continue', span: { file: 'wb', line: 1, col: 1 } });
    check('v86.3:ContSig 白盒(callLocalFn·tree)——本地函数体裸 continue 同消息逐字',
      eL != null && eL.code === 'M4001' && eL.message === GUARD_MSG_86,
      `e=${eL ? eL.constructor.name + ':' + eL.code + ':' + eL.message : 'null(信号穿透——守卫缺失)'}`);
  }

  // v86.4/v86.5 正常形态零回归(§82 v82.3/v82.4 同款语料,三引擎逐字):
  // lambda 自带 for+continue / while+break 仍合法——守卫只拦信号跨帧,不碰合法循环。
  {
    const f = m86('v86_4_own_loop.ming', [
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
    const runs = runAll86(f);
    check('v86.4:lambda 自带 for+continue + 外层 map(HOF 通道)三引擎逐字 1:0\\n2:0\\n3:0\\n',
      same86(runs, '1:0\n2:0\n3:0\n'), fmtRuns86(runs));
    const f2 = m86('v86_5_own_while.ming', [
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
    const runs2 = runAll86(f2);
    check('v86.5:lambda 自带 while+break 合法三引擎逐字 4\\n1\\n',
      same86(runs2, '4\n1\n'), fmtRuns86(runs2));
  }

  // v86.6–v86.11 json_query C0 收敛:夹具含 \u0000/\u0001/\u0007/\u000b/\u001f/DEL
  // (引擎不转义,原样透出)/多字节(emoji/中文)+ C0 键;引擎黄金 = 真实 Ming 管线
  // debug(Json)(--tree),另以 JSON.stringify(jsonWrite 的单一事实来源)双锚逐字节。
  {
    const c0obj = {
      name: 'x\u0001y', tab: 'a\tb', bell: '\u0007', del: '\u007f',
      nl: 'g\nh', cr: 'i\rj', bs: 'c\\d', esc: 'e"f',
      nul: '\u0000', vt: '\u000b', us: '\u001f',
      emoji: '😀', zh: '中文',
      arr: ['p\u0007q', 'plain', 'tab\there'],
      deep: { 'k\u0002v': 'x\u0001y', bell: '\u0007', vt: '\u000b', us: '\u001f', del: 'a\u007fb', inner: ['p\u0007q'] },
      empty: {}, emptyarr: [], num: 3.5, boolv: true, nullv: null,
    };
    const c0json = JSON.stringify(c0obj);
    const c0file = path.join(dir86, 'v86_c0.json');
    fs.writeFileSync(c0file, c0json, 'utf8');
    const paths86 = ['arr', 'deep', 'empty', 'emptyarr', 'num', 'boolv', 'nullv'];
    // 引擎黄金程序:同一 JSON 文本作净字面量(Ming 转义 = 先反斜杠后引号,逐字复原)
    const esc86 = (s) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const goldSrc = [
      'use std.json;',
      'fn main() -> i64 with io {',
      '    let s = "' + esc86(c0json) + '";',
      '    let doc = match std.json.parse(s) { Ok(j) => j, Err(e) => { eprint(e); return 1; } };',
      ...paths86.map(q => '    print(debug(doc.get("' + q + '").unwrap()));'),
      '    return 0;',
      '}',
    ].join('\n');
    const goldFile = m86('v86_gold.ming', goldSrc);
    const gold = runMing(['run', goldFile, '--tree']);
    check('v86.6:引擎 debug(Json) 黄金锚(--tree)——C0 语料 7 子树逐行解析输出 exit 0 且 stderr 空',
      gold.code === 0 && gold.stdout.length > 0 && gold.stderr === '',
      `code=${gold.code} out=${JSON.stringify(gold.stdout.slice(0, 120))} err=${JSON.stringify(gold.stderr.slice(0, 120))}`);
    const jsGold = paths86.map(q => JSON.stringify(c0obj[q]) + '\n').join('');
    check('v86.7:黄金锚出处(jsonWrite = JSON.stringify 单一事实)——引擎输出与 JS 重构逐字节一致',
      gold.stdout === jsGold,
      `got=${JSON.stringify(gold.stdout.slice(0, 120))} want=${JSON.stringify(jsGold.slice(0, 120))}`);
    // 工具输出 vs 引擎黄金:重建路径(非字符串叶子)逐字节一致(C0 已收敛)
    const tool = runMing(['tools', 'json', c0file, ...paths86]);
    check('v86.8:json_query C0 收敛——工具多路径输出与引擎 debug(Json) 逐字节一致(含 \\u0001/\\u0007/\\u000b/\\u001f/\\u0000 与 C0 键 \\u0002)',
      tool.code === 0 && tool.stdout === gold.stdout && tool.stderr === '',
      `code=${tool.code} out=${JSON.stringify(tool.stdout.slice(0, 120))} want=${JSON.stringify(gold.stdout.slice(0, 120))} err=${JSON.stringify(tool.stderr.slice(0, 80))}`);
    // 良性路径零回归:8 条常规查询黄金期望(与 HEAD 版本行为逐字节——对照实测锁定)
    const benign = ['zh', 'emoji', 'arr.1', 'num', 'boolv', 'nullv', 'empty', 'emptyarr'];
    const toolB = runMing(['tools', 'json', c0file, ...benign]);
    const benignGold = '中文\n😀\nplain\n3.5\ntrue\nnull\n{}\n[]\n';
    check('v86.9:良性路径零回归——不含 C0 的 8 条常规查询输出逐字节不变(HEAD 黄金期望)',
      toolB.code === 0 && toolB.stdout === benignGold && toolB.stderr === '',
      `code=${toolB.code} out=${JSON.stringify(toolB.stdout)} want=${JSON.stringify(benignGold)}`);
    // 工具三引擎一致:C0 deep 查询 tree/default/no-wasm 输出逐字节相同
    const deepLine = JSON.stringify(c0obj.deep) + '\n';
    const rT = runMing(['run', '--tree', 'tools/json_query.ming', '--', c0file, 'deep']);
    const rD = runMing(['run', 'tools/json_query.ming', '--', c0file, 'deep']);
    const rN = runMing(['run', '--no-wasm', 'tools/json_query.ming', '--', c0file, 'deep']);
    check('v86.10:工具三引擎一致(tree/default/no-wasm)——C0 deep 查询输出逐字节相同',
      rT.code === 0 && rD.code === 0 && rN.code === 0
      && rT.stdout === deepLine && rD.stdout === deepLine && rN.stdout === deepLine,
      `tree=${rT.code}:${JSON.stringify(rT.stdout.slice(0, 80))} def=${rD.code}:${JSON.stringify(rD.stdout.slice(0, 80))} nowasm=${rN.code}:${JSON.stringify(rN.stdout.slice(0, 80))}`);
    // 工具纪律:缺文件/键不存在/缺参一律 exit 1 + stderr 具名 + stdout 空
    const e1 = runMing(['tools', 'json', path.join(dir86, 'v86_missing.json'), 'a']);
    const e2 = runMing(['tools', 'json', c0file, 'nope']);
    const e3 = runMing(['tools', 'json']);
    check('v86.11:工具纪律——缺文件/键不存在/缺参一律 exit 1 + stderr 具名 + stdout 空',
      e1.code === 1 && (e1.stderr || '').includes('无法读取文件') && e1.stdout === ''
      && e2.code === 1 && (e2.stderr || '').includes('键不存在') && e2.stdout === ''
      && e3.code === 1 && (e3.stderr || '').includes('用法') && e3.stdout === '',
      `e1=${e1.code}:${JSON.stringify((e1.stderr || '').slice(0, 60))} e2=${e2.code}:${JSON.stringify((e2.stderr || '').slice(0, 60))} e3=${e3.code}:${JSON.stringify((e3.stderr || '').slice(0, 60))}`);
  }

  // ---- §86-END
}

