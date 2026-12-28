// ===================== 166. P2-2b:局部 Vec[str] 进入 C 静态子集(标注/字面量/push/join + 差分矩阵) =====================
secBegin('166');
// 覆盖(P2-2b;独立 mkdtemp + 一次性 CLI 子进程 + gcc 门控 C/native 腿;无端口/无监听 → 分组见 manifest group 1):
//   v166.1 基本操作与三引擎/CC 逐字一致:空/非空 Vec[str] 标注与字面量、push 循环、len/is_empty/下标读、
//          join(空向量/单元素/空分隔符/多字符/UTF-8 元素与分隔符/非 BMP emoji/重复与顺序/转义)、NUL 分隔符
//          的 join 字节长度(C 打印嵌入 NUL 的既有边界另见 docs/native-target.md)、按需发射锚(含 ming_vecs_*、
//          不含 ming_fs_list_dir/ming_res_vs/ming_vec_get);
//   v166.2 值语义/别名/复制:let 绑定深拷贝、赋值深拷贝、push(self 元素)先物化、副本互不写穿;
//   v166.3 类型化临时变量差分 + 无标注推导 + 值位 str(x) 转换(i64/u64/bool/str/f64):
//          let n: i64 = xs.len()/let s: str = xs[0]/let v: Vec[str] = xs/let j: str = xs.join 与
//          let v = ["m","n"] 推导;C 源 ming_vecs_get 而非 ming_vec_get(防 Vec[u8] 类载体错位);
//   v166.4 越界 panic M4003 首行与 tree/VM 逐字一致(读 flavor 后缀,exit 101);
//   v166.5 P4-A1a 后仍 fail-closed:Vec[str] 其他方法(contains/reverse)/for-in 循环体重赋值迭代变量/
//          Option[str].expect 具名 C1;Vec[str] 签名函数 vlen 转正例;非 str push 由 checker M3002 拒绝;
//   v166.6 负例不放宽:Vec[u8] 算术仍 tree M4002 / C1 let 标注拒绝;Vec[f64]/Vec[bool] 标注 C1 拒绝;
//          混合字面量 checker M3002;let v = [] M3003;纯 Vec[i64] 程序不发射 Vec[str]/str(x) 运行时(按需门);
//   v166.7 分配计费与配额(tree/VM/--no-wasm 一致):Vec[str] 字面量/push/join 的 --mem-report 同源,
//          --max-alloc 5 M4011 / --max-alloc 100 通过(仅 run 引擎;C 原生侧无配额旗标,既有设计);
//   v166.8 ming build --target native 对 Vec[str] 程序输出/退出码与 tree 一致(有 gcc 编译运行;无 gcc 优雅跳过);
//   v166.9 bench 形态矩阵负例(拷贝密集#7/HOF#9/闭包#11):tree/--no-wasm/默认逐字一致,cc --emit-c C1 具名拒绝不写盘;
//   v166.10 bench 形态矩阵正例(Map 更新#8/字符串构造#10):三引擎逐字 + cc 发射/编译运行 + native 构建运行 parity;
//   v166.11 AOT dist 字节码:Vec[str] 项目 ming build 产出 app.bytecode.json(非回退)且 dist 运行输出与 tree 一致;
//   v166.12–v166.16(P4-3a)wasm 正确性与资格修复:str 顺序比较导入索引 / 值位 str(x) /
//          区间 for 降级 / 空 Vec[str]+len/is_empty / 不支持内建具名 fail-closed(§166 11→16);
//   v166.17–v166.22(P4-A1a)C 静态子集 Vec[str] 完整形态:get/pop + Option[str] 载体
//          (Some/None/unwrap/unwrap_or/is_some/is_none/注解)、for-in Vec[str](活迭代/break/
//          continue/嵌套/遮蔽/空)、下标赋值(写 flavor M4003)、函数签名 Vec[str]/Option[str]
//          与 mut 参数深拷贝、M4006/M4003 首行 parity、native 目标 parity;
{
  const D166 = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-sec166-'));
  const w166 = (name, lines) => {
    const p = path.join(D166, name);
    fs.writeFileSync(p, lines.join('\n') + '\n', 'utf8');
    return p;
  };
  const det166 = (() => {
    const cands = [];
    if (process.env.MING_CC) cands.push(process.env.MING_CC);
    cands.push('gcc', 'clang', 'cc');
    for (const pp of ['C:/w64devkit/bin/gcc.exe', 'C:/mingw64/bin/gcc.exe', 'C:/msys64/mingw64/bin/gcc.exe', 'C:/TDM-GCC-64/bin/gcc.exe']) {
      if (fs.existsSync(pp)) cands.push(pp);
    }
    for (const c of cands) {
      try { const rr = spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 15000 }); if (rr.status === 0) return c; } catch { /* 次优 */ }
    }
    return null;
  })();
  const exeSuf166 = process.platform === 'win32' ? '.exe' : '';
  const first166 = (r) => String(r.stderr || '').split('\n')[0];
  const runs3_166 = (f) => [runMing(['run', f, '--tree']), runMing(['run', f, '--no-wasm']), runMing(['run', f])];
  const same3_166 = (runs, want) => runs.every((r) => r.code === 0 && r.stdout === want && r.stderr === '');
  const fmt3_166 = (runs) => runs.map((r, i) => `${['tree', 'nowasm', 'default'][i]}:${r.code}:${JSON.stringify(r.stdout)}${r.stderr ? ' err=' + JSON.stringify(r.stderr.slice(0, 120)) : ''}`).join(' | ');
  const ccRun166 = (f, base, sub) => {
    const outDir = path.join(D166, sub);
    const emit = runMing(['cc', f, '--emit-c', '--out', outDir]);
    const cFile = path.join(outDir, base + '.c');
    const csrc = fs.existsSync(cFile) ? fs.readFileSync(cFile, 'utf8') : '';
    let built = null, run = null;
    if (det166 && emit.code === 0 && csrc) {
      built = runMing(['cc', f, '--no-run', '--out', outDir]);
      const exe = path.join(outDir, base + exeSuf166);
      if (built.code === 0 && fs.existsSync(exe)) {
        const rr = spawnSync(exe, [], { encoding: 'utf8', timeout: 60000 });
        run = { code: rr.status, stdout: rr.stdout ?? '', stderr: rr.stderr ?? '' };
      }
    }
    return { emit, csrc, built, run, outDir };
  };
  const parseJ166 = (s) => { try { return JSON.parse(s); } catch { return null; } };

  // ---- v166.1 基本操作 + 值位 str() + UTF-8/转义/NUL join 字节 + 三引擎/CC 逐字 ----
  const fBasic166 = w166('basic166.ming', [
    'fn main() with io {',
    '    let mut xs: Vec[str] = [];',
    '    print(str(xs.len()) + ":" + str(xs.is_empty()));',
    '    let mut j: i64 = 0;',
    '    while j < 6 {',
    '        xs.push("k" + str(j));',
    '        j += 1;',
    '    }',
    '    let ys: Vec[str] = ["a", "b", "c"];',
    '    print(str(xs.len()) + ":" + str(xs.is_empty()) + ":" + xs[0] + ":" + xs[5]);',
    '    print(ys.join("-"));',
    '    print(ys.join(""));',
    '    print(ys.join(" / "));',
    '    print(xs.join("|"));',
    '    let empty: Vec[str] = [];',
    '    print("[" + empty.join(",") + "]" + "[" + empty.join("") + "]");',
    '    let one: Vec[str] = ["solo"];',
    '    print(one.join("-") + ":" + str(one.len()));',
    '    let uni: Vec[str] = ["héllo", "世界", "😀x", "héllo"];',
    '    print(uni.join("·"));',
    '    print(str(uni.join("·").byte_len()) + ":" + str(uni.join("·").char_len()));',
    '    let dup: Vec[str] = ["a", "b", "a", "b"];',
    '    print(dup.join(","));',
    '    let nested: Vec[str] = ["x", "y"];',
    '    print(["p", "q"].join("+") + ":" + nested.join("+"));',
    '    let esc: Vec[str] = ["a\\tb", "c\\\\d", "e\\"f"];',
    '    print(esc.join("|"));',
    '    let nul: Vec[str] = ["a", "b"];',
    '    let ns = nul.join("\\0");',
    '    print(str(ns.byte_len()));',
    '}',
  ]);
  const wantBasic166 = [
    '0:true',
    '6:false:k0:k5',
    'a-b-c',
    'abc',
    'a / b / c',
    'k0|k1|k2|k3|k4|k5',
    '[][]',
    'solo:1',
    'héllo·世界·😀x·héllo',
    '29:17',
    'a,b,a,b',
    'p+q:x+y',
    'a\tb|c\\d|e"f',
    '3',
  ].join('\n') + '\n';
  const basicRuns166 = runs3_166(fBasic166);
  const basicStrict166 = runMing(['run', fBasic166, '--strict-wasm', '--json']);
  const basicStrictJ166 = parseJ166(basicStrict166.stdout);
  const basicCc166 = ccRun166(fBasic166, 'basic166', 'out-basic');
  const basicCsrcOk166 = basicCc166.emit.code === 0
    && basicCc166.csrc.includes('ming_vecs_lit(0, 0)') && /ming_vecs_lit\(__a\d+, 3\)/.test(basicCc166.csrc)
    && basicCc166.csrc.includes('ming_vecs_push') && basicCc166.csrc.includes('ming_vecs_join')
    && basicCc166.csrc.includes('ming_vecs_copy') && basicCc166.csrc.includes('ming_vecs_get(v_xs')
    && !basicCc166.csrc.includes('ming_vec_get(v_xs') && !basicCc166.csrc.includes('ming_fs_list_dir') && !basicCc166.csrc.includes('ming_res_vs');
  check('v166.1:Vec[str] 局部构造/字面量/push/join 进入 C 子集——空/非空字面量、push 循环、len/is_empty/下标读、join(空向量/单元素/空分隔符/多字符/UTF-8 元素与分隔符/emoji/重复序/转义/NUL 分隔符 byte_len=3) tree/--no-wasm/默认逐字一致;--strict-wasm --json 显式断言 wasm_status:"none" exit 0 且 stdout 一致(main/io 形态不资格 wasm,非回落错误);cc --emit-c exit 0 且按需发射 ming_vecs_lit/push/join/copy/get(无 ming_vec_get/ming_fs_list_dir/ming_res_vs);有 gcc 时编译运行 stdout 与 tree 逐字节相同;无 gcc 优雅跳过',
    same3_166(basicRuns166, wantBasic166)
      && basicStrict166.code === 0 && !!basicStrictJ166 && basicStrictJ166.ok === true
      && basicStrictJ166.wasm_status === 'none' && basicStrictJ166.stdout === wantBasic166 && basicStrictJ166.stderr === ''
      && basicCc166.emit.code === 0 && basicCsrcOk166
      && (!det166 || (basicCc166.built?.code === 0 && basicCc166.run?.code === 0 && basicCc166.run.stdout === wantBasic166 && basicCc166.run.stderr === '')),
    JSON.stringify({ runs: fmt3_166(basicRuns166), strict: [basicStrict166.code, basicStrictJ166 && { ok: basicStrictJ166.ok, ws: basicStrictJ166.wasm_status, out: basicStrictJ166.stdout === wantBasic166, err: basicStrictJ166.stderr }], emit: [basicCc166.emit.code, basicCc166.emit.stderr.slice(0, 120)], csrcOk: basicCsrcOk166, built: basicCc166.built && basicCc166.built.code, run: basicCc166.run && { code: basicCc166.run.code, out: basicCc166.run.stdout.slice(0, 120), err: basicCc166.run.stderr.slice(0, 120) } }));

  // ---- v166.2 值语义/深拷贝/自引用 push ----
  const fValue166 = w166('value166.ming', [
    'fn main() with io {',
    '    let mut a: Vec[str] = ["x"];',
    '    let mut b = a;',
    '    b.push("y");',
    '    print(str(a.len()) + ":" + a.join("") + "|" + str(b.len()) + ":" + b.join(""));',
    '    a = b;',
    '    b.push("z");',
    '    print(str(a.len()) + ":" + a.join("") + "|" + str(b.len()) + ":" + b.join(""));',
    '    let mut c: Vec[str] = ["self"];',
    '    c.push(c[0]);',
    '    c.push(c[0]);',
    '    print(c.join("-"));',
    '    let mut d: Vec[str] = ["q"];',
    '    let mut e = d;',
    '    d.push("s");',
    '    e.push("r");',
    '    print(d.join("") + "/" + e.join(""));',
    '    let mut g: Vec[str] = ["seed"];',
    '    let mut h = g;',
    '    let mut i: i64 = 0;',
    '    while i < 100 {',
    '        h.push("v" + str(i));',
    '        i += 1;',
    '    }',
    '    print(str(g.len()) + ":" + g.join(","));',
    '    print(str(h.len()) + ":" + h[0] + ":" + h[1] + ":" + h[50] + ":" + h[64] + ":" + h[99]);',
    '}',
  ]);
  const wantValue166 = '1:x|2:xy\n2:xy|3:xyz\nself-self-self\nqs/qr\n1:seed\n101:seed:v0:v49:v63:v98\n';
  const valueRuns166 = runs3_166(fValue166);
  const valueCc166 = ccRun166(fValue166, 'value166', 'out-value');
  check('v166.2:值语义/深拷贝/自引用/扩容:let/赋值绑定 Vec[str] 深拷贝(副本 push 不写穿原变量,赋值后独立);c.push(c[0]) 自引用实参先物化再 push;拷贝后连续 push 100 次越过 cap 4 多次倍增(g 保持 1:seed、h 101 项且索引 0/1/50/64/99 正确);C 源含 ming_vecs_copy/ming_vecs_push;三引擎与 cc 运行输出逐字一致(无 gcc 优雅跳过)',
    same3_166(valueRuns166, wantValue166) && valueCc166.emit.code === 0
      && valueCc166.csrc.includes('ming_vecs_copy') && valueCc166.csrc.includes('ming_vecs_push')
      && (!det166 || (valueCc166.built?.code === 0 && valueCc166.run?.code === 0 && valueCc166.run.stdout === wantValue166)),
    JSON.stringify({ runs: fmt3_166(valueRuns166), emit: [valueCc166.emit.code, valueCc166.emit.stderr.slice(0, 120)], run: valueCc166.run && { code: valueCc166.run.code, out: valueCc166.run.stdout } }));

  // ---- v166.3 类型化临时变量差分 + 无标注推导 + 值位 str(x) ----
  const fTyped166 = w166('typed166.ming', [
    'fn helperLocalVecStr166() -> i64 {',
    '    let mut xs: Vec[str] = ["h"];',
    '    xs.push("i");',
    '    let j = xs.join("-");',
    '    if j == "h-i" { return xs.len(); }',
    '    return 0;',
    '}',
    'fn main() with io {',
    '    let mut xs: Vec[str] = [];',
    '    xs.push("a");',
    '    xs.push("bb");',
    '    let n: i64 = xs.len();',
    '    let e = xs.is_empty();',
    '    let s: str = xs[0];',
    '    let v: Vec[str] = xs;',
    '    let j: str = xs.join(",");',
    '    let k = xs.join(":");',
    '    let inf = ["m", "n"];',
    '    let mut w = ["m", "n"];',
    '    w.push("o");',
    '    print(str(n) + ":" + str(e) + ":" + s + ":" + v.join("/") + ":" + j + ":" + k);',
    '    print(inf.join(",") + "|" + w.join("-"));',
    '    print(str(-9223372036854775808));',
    '    print(str(9223372036854775807));',
    '    print(str(18446744073709551615u64));',
    '    print(str(true) + ":" + str(false) + ":" + str("raw"));',
    '    let fa: f64 = 1.5;',
    '    let fb: f64 = 2.0;',
    '    let fz: f64 = -0.0;',
    '    print(str(fa) + "/" + str(fb) + "/" + str(fz));',
    '    let fnan: f64 = f64.nan();',
    '    let finf: f64 = f64.infinity();',
    '    let fninf: f64 = f64.neg_infinity();',
    '    let fzero: f64 = 0.0;',
    '    let fneg: f64 = -0.0;',
    '    let fbig: f64 = 1.0e21;',
    '    let fsmall: f64 = 1.5e-7;',
    '    print("edge:" + str(fnan) + "|" + str(finf) + "|" + str(fninf) + "|" + str(fzero) + "|" + str(fneg) + "|" + str(fbig) + "|" + str(fsmall));',
    '    print("helper:" + str(helperLocalVecStr166()));',
    '}',
  ]);
  const wantTyped166 = [
    '2:false:a:a/bb:a,bb:a:bb',
    'm,n|m-n-o',
    '-9223372036854775808',
    '9223372036854775807',
    '18446744073709551615',
    'true:false:raw',
    '1.5/2.0/0.0',
    'edge:NaN|Infinity|-Infinity|0.0|0.0|1e+21|1.5e-7',
    'helper:2',
  ].join('\n') + '\n';
  const typedRuns166 = runs3_166(fTyped166);
  const typedCc166 = ccRun166(fTyped166, 'typed166', 'out-typed');
  const typedCsrcOk166 = typedCc166.emit.code === 0
    && typedCc166.csrc.includes('ming_vecs_get(v_xs') && !typedCc166.csrc.includes('ming_vec_get(v_xs')
    && !/ming_vec_lit\(__a/.test(typedCc166.csrc) && !typedCc166.csrc.includes('ming_vec_lit(0, 0)')
    && typedCc166.csrc.includes('ming_vecs_join') && typedCc166.csrc.includes('ming_vecs_lit')
    && ['ming_str_from_i64', 'ming_str_from_u64', 'ming_str_from_bool', 'ming_str_from_f64'].every((h) => typedCc166.csrc.includes(h));
  check('v166.3:类型化临时变量差分/推导/值位 str(x)/helper 局部 Vec[str]:let n: i64/let s: str/let v: Vec[str]/let j: str = join 与无标注 let e=is_empty、let k=join、let v=["m","n"]、let mut w=["m","n"] 均正确;值位 str(i64/u64/bool/str/f64) 按 tree/VM 口径,含 f64 边界 NaN/±Infinity/±0.0/1e21/1.5e-7 逐字一致(edge:NaN|Infinity|-Infinity|0.0|0.0|1e+21|1.5e-7);C-eligible helper 函数内局部 Vec[str](字面量/push/join/==) 可用并输出 helper:2;C 源用 ming_vecs_get 不用 ming_vec_get、不误用 ming_vec_lit(Vec[str] 不落 i64 载体)且四类 str 转换助手均按需发射;三引擎与 cc 运行逐字一致',
    same3_166(typedRuns166, wantTyped166) && typedCsrcOk166
      && (!det166 || (typedCc166.built?.code === 0 && typedCc166.run?.code === 0 && typedCc166.run.stdout === wantTyped166)),
    JSON.stringify({ runs: fmt3_166(typedRuns166), emit: [typedCc166.emit.code, typedCc166.emit.stderr.slice(0, 140)], csrcOk: typedCsrcOk166, run: typedCc166.run && { code: typedCc166.run.code, out: typedCc166.run.stdout } }));

  // ---- v166.4 越界 panic M4003 首行与 tree/VM 逐字 ----
  const fOob166 = w166('oob166.ming', [
    'fn main() with io {',
    '    let xs: Vec[str] = ["a"];',
    '    print(xs[5]);',
    '}',
  ]);
  const oobRuns166 = runs3_166(fOob166);
  const oobCc166 = ccRun166(fOob166, 'oob166', 'out-oob');
  const oobTreeFirst166 = first166(oobRuns166[0]);
  check('v166.4:Vec[str] 下标越界 M4003 读 flavor 首行与 tree/VM 逐字一致:三引擎 exit 101 且首行含 "索引越界:长度 1,访问 5(用 .get(i) 返回 Option)";cc --emit-c exit 0,有 gcc 时编译运行 exit 101 且 stderr 首行 == tree 首行(无 gcc 优雅跳过)',
    oobRuns166.every((r) => r.code === 101 && first166(r).includes('M4003[index-out-of-bounds]: 索引越界:长度 1,访问 5(用 .get(i) 返回 Option)'))
      && oobCc166.emit.code === 0
      && (!det166 || (oobCc166.built?.code === 0 && oobCc166.run?.code === 101 && first166(oobCc166.run) === oobTreeFirst166)),
    JSON.stringify({ tree: [oobRuns166[0].code, oobTreeFirst166], runs: oobRuns166.map((r) => [r.code, first166(r).slice(0, 80)]), emit: oobCc166.emit.code, run: oobCc166.run && [oobCc166.run.code, first166(oobCc166.run)] }));

  // ---- v166.5 C1 具名拒绝仍 fail-closed(未支持方法/循环体重赋值/Option[str].expect)+ Vec[str] 签名转正 ----
  const neg166 = [
    ['contains', ['let xs: Vec[str] = ["a"];', 'xs.contains("a");'], 'C1 不支持该程序形态:Vec[str].contains(C 面 = len/is_empty/下标读/push/join/get/pop;其余 mut 操作登记后续批,ADR-024 §4)'],
    ['reverse', ['let mut xs: Vec[str] = ["a"];', 'xs.reverse();', 'print(xs[0]);'], 'C1 不支持该程序形态:Vec[str].reverse(C 面 = len/is_empty/下标读/push/join/get/pop;其余 mut 操作登记后续批,ADR-024 §4)'],
    ['forin_rebind', ['let mut xs: Vec[str] = ["a"];', 'for x in xs { print(x); xs = ["z"]; }'], 'C1 不支持该程序形态:for-in Vec[str] 循环体内重赋值迭代变量(C 面迭代器对象身份跟踪未实现,登记后续批)'],
    ['opt_expect', ['let xs: Vec[str] = ["a"];', 'xs.get(0).expect("boom");'], 'C1 不支持该程序形态:Option[str].expect(C 面:unwrap/unwrap_or/is_some/is_none)'],
  ];
  const negRes166 = neg166.map(([name, body, msg]) => {
    const f = w166('neg_' + name + '.ming', ['fn main() with io {', ...body.map((l) => '    ' + l), '}']);
    const ck = runMing(['check', f, '--json']);
    const em = runMing(['cc', f, '--emit-c', '--out', path.join(D166, 'out-neg-' + name)]);
    return { name, msg, ckOk: ck.code === 0, em, exists: fs.existsSync(path.join(D166, 'out-neg-' + name)) };
  });
  const fSig166 = w166('neg_sig.ming', [
    'fn vlen(xs: Vec[str]) -> i64 { return xs.len(); }',
    'fn main() with io {',
    '    let xs: Vec[str] = ["a"];',
    '    print(str(vlen(xs)));',
    '}',
  ]);
  const sigCk166 = runMing(['check', fSig166, '--json']);
  const sigTree166 = runMing(['run', fSig166, '--tree']);
  const sigCc166 = ccRun166(fSig166, 'neg_sig', 'out-sig');
  const fBadPush166 = w166('neg_badpush.ming', [
    'fn main() with io {',
    '    let mut xs: Vec[str] = [];',
    '    xs.push(1);',
    '}',
  ]);
  const badPushCk166 = runMing(['check', fBadPush166]);
  const fHelperStrConv166 = w166('neg_helper_strconv.ming', [
    'fn count(n: i64) -> i64 {',
    '    let mut xs: Vec[str] = [];',
    '    let mut i: i64 = 0;',
    '    while i < n {',
    '        xs.push("k" + str(i));',
    '        i += 1;',
    '    }',
    '    return xs.len();',
    '}',
    'fn main() with io {',
    '    print(str(count(3)));',
    '}',
  ]);
  const helperStrCk166 = runMing(['check', fHelperStrConv166, '--json']);
  const helperStrTree166 = runMing(['run', fHelperStrConv166, '--tree']);
  const helperStrCc166 = ccRun166(fHelperStrConv166, 'neg_helper_strconv', 'out-helper-strconv');
  const helperStrStrict166 = runMing(['run', fHelperStrConv166, '--strict-wasm', '--json']);
  const helperStrStrictJ166 = parseJ166(helperStrStrict166.stdout);
  check('v166.5:P4-A1a 后仍具名 fail-closed:Vec[str].contains/reverse → C1 具名(其余 mut 操作登记后续批);for-in Vec[str] 循环体内重赋值迭代变量 → 具名;Option[str].expect → 具名;Vec[str] 签名 vlen 转正例(check exit 0/tree 输出 1/cc --emit-c exit 0 且 C 源含 ming_vecs_typedef/len,有 gcc 编译运行输出 1);P4-3a 后 helper 内值位 str(i) 不再被资格分析静默排除 → count 进入 C 子集(cc --emit-c exit 0,C 源含 ming_vecs_lit(0, 0)/ming_vecs_push/ming_str_from_i64,有 gcc 编译运行输出 3 与 tree 逐字一致);wasm 侧该 helper 因容器 push 未进入本切片仍具名回落(strict-wasm exit 2 点名 count 非直接调用,不静默);非 str push xs.push(1) 由 checker M3002 拒绝("push 的元素类型是 str,实际 i64",不进入误发射)',
    negRes166.every((x) => x.ckOk && x.em.code === 1 && x.em.stderr.includes(x.msg) && x.em.stdout === '' && !x.exists)
      && sigCk166.code === 0 && sigTree166.code === 0 && sigTree166.stdout === '1\n'
      && sigCc166.emit.code === 0 && sigCc166.csrc.includes('ming_vecs') && sigCc166.csrc.includes('.n')
      && (!det166 || (sigCc166.built?.code === 0 && sigCc166.run?.code === 0 && sigCc166.run.stdout === '1\n' && sigCc166.run.stderr === ''))
      && helperStrCk166.code === 0 && helperStrTree166.code === 0 && helperStrTree166.stdout === '3\n'
      && helperStrCc166.emit.code === 0
      && helperStrCc166.csrc.includes('ming_vecs_lit(0, 0)') && helperStrCc166.csrc.includes('ming_vecs_push') && helperStrCc166.csrc.includes('ming_str_from_i64')
      && (!det166 || (helperStrCc166.built?.code === 0 && helperStrCc166.run?.code === 0 && helperStrCc166.run.stdout === '3\n' && helperStrCc166.run.stderr === ''))
      && helperStrStrict166.code === 2 && !!helperStrStrictJ166 && helperStrStrictJ166.wasm_status === 'fallback'
      && helperStrStrictJ166.error.includes('wasm 编译回落(count):非直接调用')
      && badPushCk166.code === 1 && badPushCk166.stderr.includes('M3002') && badPushCk166.stderr.includes('push 的元素类型是 str,实际 i64'),
    JSON.stringify({ neg: negRes166.map((x) => [x.name, x.ckOk, x.em.code, x.em.stderr.slice(0, 100), x.exists]), sig: [sigCk166.code, sigTree166.stdout, sigCc166.emit.code, sigCc166.emit.stderr.slice(0, 100), sigCc166.built && sigCc166.built.code, sigCc166.run && sigCc166.run.stdout], helperStr: [helperStrCk166.code, helperStrTree166.stdout, helperStrCc166.emit.code, helperStrCc166.built && helperStrCc166.built.code, helperStrCc166.run && helperStrCc166.run.stdout, helperStrStrict166.code, helperStrStrictJ166 && helperStrStrictJ166.error], badPush: [badPushCk166.code, badPushCk166.stderr.slice(0, 120)] }));

  // ---- v166.6 负例不放宽 + 按需门(C 源不含 Vec[str]/str(x) 运行时) ----
  const fU8Arith166 = w166('neg_u8.ming', ['fn main() with io {', '    let v: Vec[u8] = [200, 100];', '    print(str(v[0] + v[1]));', '}']);
  const u8Tree166 = runMing(['run', fU8Arith166, '--tree']);
  const u8Em166 = runMing(['cc', fU8Arith166, '--emit-c', '--out', path.join(D166, 'out-neg-u8')]);
  const fF64Anno166 = w166('neg_f64anno.ming', ['fn main() with io {', '    let v: Vec[f64] = [];', '    print(str(v.len()));', '}']);
  const fBoolAnno166 = w166('neg_boolanno.ming', ['fn main() with io {', '    let v: Vec[bool] = [];', '    print(str(v.len()));', '}']);
  const f64Em166 = runMing(['cc', fF64Anno166, '--emit-c', '--out', path.join(D166, 'out-neg-f64')]);
  const boolEm166 = runMing(['cc', fBoolAnno166, '--emit-c', '--out', path.join(D166, 'out-neg-bool')]);
  const fMix166 = w166('neg_mix.ming', ['fn main() with io {', '    let v = ["a", 1];', '    print(str(v.len()));', '}']);
  const mixCk166 = runMing(['check', fMix166]);
  const fEmptyUn166 = w166('neg_emptyun.ming', ['fn main() with io {', '    let v = [];', '    print(str(v.len()));', '}']);
  const emptyUnCk166 = runMing(['check', fEmptyUn166]);
  const fGate166 = w166('gate_vi64.ming', ['fn main() with io {', '    let mut v: Vec[i64] = [];', '    v.push(7);', '    print(str(v[0]));', '}']);
  const gateCc166 = ccRun166(fGate166, 'gate_vi64', 'out-gate');
  const gateCsrcOk166 = gateCc166.emit.code === 0 && gateCc166.csrc.includes('ming_vec_push')
    && !gateCc166.csrc.includes('ming_vecs')
    && ['ming_str_from_i64', 'ming_str_from_u64', 'ming_str_from_bool', 'ming_str_from_f64'].every((h) => !gateCc166.csrc.includes(h));
  check('v166.6:负例不放宽 + 按需发射门:Vec[u8] 标注 tree 仍 M4002 exit 101 且 cc --emit-c C1 具名拒绝("let 标注 Vec(C2 仅数值/str/Vec[i64])");Vec[f64]/Vec[bool] 标注同拒;混合 ["a",1] checker M3002;无标注 let v=[] M3003;以上 C1 负例不产目录;纯 Vec[i64] 程序 C 源含 ming_vec_push 且不含 ming_vecs/ming_str_from_(既有程序产物不被 Vec[str]/str(x) 运行时污染)',
    u8Tree166.code === 101 && u8Tree166.stderr.includes('M4002')
      && u8Em166.code === 1 && u8Em166.stderr.includes('C1 不支持该程序形态:let 标注 Vec(C2 仅数值/str/Vec[i64])')
      && f64Em166.code === 1 && f64Em166.stderr.includes('C1 不支持该程序形态:let 标注 Vec(C2 仅数值/str/Vec[i64])')
      && boolEm166.code === 1 && boolEm166.stderr.includes('C1 不支持该程序形态:let 标注 Vec(C2 仅数值/str/Vec[i64])')
      && !fs.existsSync(path.join(D166, 'out-neg-u8')) && !fs.existsSync(path.join(D166, 'out-neg-f64')) && !fs.existsSync(path.join(D166, 'out-neg-bool'))
      && mixCk166.code === 1 && mixCk166.stderr.includes('M3002')
      && emptyUnCk166.code === 1 && emptyUnCk166.stderr.includes('M3003')
      && gateCsrcOk166,
    JSON.stringify({ u8: [u8Tree166.code, u8Em166.code, u8Em166.stderr.slice(0, 100)], f64: [f64Em166.code, f64Em166.stderr.slice(0, 80)], bool: [boolEm166.code, boolEm166.stderr.slice(0, 80)], mix: [mixCk166.code, mixCk166.stderr.slice(0, 80)], empty: [emptyUnCk166.code, emptyUnCk166.stderr.slice(0, 80)], gate: [gateCc166.emit.code, gateCsrcOk166] }));

  // ---- v166.7 分配计费树/VM/--no-wasm 同源 + --max-alloc 门 ----
  const fMem166 = w166('mem166.ming', [
    'fn main() with io {',
    '    let mut xs: Vec[str] = [];',
    '    xs.push("a");',
    '    xs.push("bb");',
    '    let ys: Vec[str] = ["x", "y", "z"];',
    '    let j = xs.join("-");',
    '    print(str(xs.len()) + ":" + j + ":" + ys.join(""));',
    '}',
  ]);
  const memTree166 = runMing(['run', fMem166, '--tree', '--mem-report']);
  const memVmOnly166 = runMing(['run', fMem166, '--no-wasm', '--mem-report']);
  const memVm166 = runMing(['run', fMem166, '--mem-report']);
  const memLim5Tree166 = runMing(['run', fMem166, '--tree', '--max-alloc', '5']);
  const memLim5Vm166 = runMing(['run', fMem166, '--max-alloc', '5']);
  const memLimOk166 = runMing(['run', fMem166, '--max-alloc', '100']);
  const memLimOkTree166 = runMing(['run', fMem166, '--tree', '--max-alloc', '100']);
  check('v166.7:分配计费 parity(仅 run 引擎):Vec[str] 字面量/push/join 在 tree/--no-wasm/默认(VM) --mem-report 的 stdout 与报告完全一致(合计 37/峰值 37/事件 9/分配点 9);--max-alloc 5 在 tree/VM 均 exit 101 M4011 且首行一致,--max-alloc 100 两者 exit 0 输出 2:a-bb:xyz(C 原生 exe 无配额旗标属既有设计,不在本断言面)',
    [memTree166, memVmOnly166, memVm166].every((r) => r.code === 0 && r.stdout === '2:a-bb:xyz\n')
      && memTree166.stderr === memVmOnly166.stderr && memTree166.stderr === memVm166.stderr
      && memTree166.stderr.includes('合计 37') && memTree166.stderr.includes('峰值 37') && memTree166.stderr.includes('事件 9') && memTree166.stderr.includes('分配点 9')
      && memLim5Tree166.code === 101 && memLim5Vm166.code === 101
      && first166(memLim5Tree166).includes('M4011') && first166(memLim5Tree166) === first166(memLim5Vm166)
      && memLimOk166.code === 0 && memLimOk166.stdout === '2:a-bb:xyz\n' && memLimOkTree166.code === 0 && memLimOkTree166.stdout === '2:a-bb:xyz\n',
    JSON.stringify({ tree: [memTree166.code, memTree166.stdout, memTree166.stderr.slice(0, 120)], vmOnly: [memVmOnly166.code, memVmOnly166.stderr === memTree166.stderr], vm: [memVm166.code, memVm166.stderr === memTree166.stderr], lim5: [memLim5Tree166.code, first166(memLim5Tree166), memLim5Vm166.code, first166(memLim5Vm166)], lim100: [memLimOk166.code, memLimOkTree166.code] }));

  // ---- v166.8 ming build --target native parity ----
  const fNat166 = w166('nat166.ming', [
    'fn main() with io {',
    '    let mut xs: Vec[str] = [];',
    '    xs.push("b");',
    '    let ys: Vec[str] = ["x", "y"];',
    '    print(str(xs.len()) + ":" + xs[0] + ":" + ys.join("-"));',
    '}',
  ]);
  const natTree166 = runMing(['run', fNat166, '--tree']);
  const outNat166 = path.join(D166, 'nat166-out');
  const natBuild166 = runMing(['build', '--target', 'native', fNat166, '--out', outNat166]);
  const natC166 = path.join(outNat166, 'nat166.c');
  const natExe166 = path.join(outNat166, 'nat166' + exeSuf166);
  const natCsrc166 = fs.existsSync(natC166) ? fs.readFileSync(natC166, 'utf8') : '';
  let natRun166 = null;
  if (det166 && fs.existsSync(natExe166)) {
    const rr = spawnSync(natExe166, [], { encoding: 'utf8', timeout: 60000 });
    natRun166 = { code: rr.status, stdout: rr.stdout ?? '', stderr: rr.stderr ?? '' };
  }
  check('v166.8:ming build --target native 对 Vec[str] 程序 parity:tree 输出 1:b:x-y;有 gcc 时 native 构建 exit 0、stderr 空且 stdout 含 "native 目标构建通过"、生成 .c/.exe、C 源含 ming_vecs_lit/push/join 且无 fs 符号、exe exit 0 输出与 tree 逐字一致(无 gcc 优雅跳过)',
    natTree166.code === 0 && natTree166.stdout === '1:b:x-y\n'
      && (!det166 || (natBuild166.code === 0 && natBuild166.stderr === ''
        && natBuild166.stdout.includes('native 目标构建通过')
        && fs.existsSync(natC166) && fs.existsSync(natExe166)
        && natCsrc166.includes('ming_vecs_lit') && natCsrc166.includes('ming_vecs_push') && natCsrc166.includes('ming_vecs_join')
        && !natCsrc166.includes('ming_fs_list_dir') && !natCsrc166.includes('ming_res_vs')
        && natRun166 && natRun166.code === 0 && natRun166.stdout === natTree166.stdout && natRun166.stderr === '')),
    JSON.stringify({ det: !!det166, tree: natTree166.stdout, build: [natBuild166.code, natBuild166.stdout.slice(0, 100), natBuild166.stderr.slice(0, 120)], c: natC166, exe: fs.existsSync(natExe166), run: natRun166 && { code: natRun166.code, out: natRun166.stdout } }));

  // ---- v166.9 bench 形态矩阵负例:拷贝密集#7 / HOF#9 / 闭包#11 仍 C1 具名拒绝 ----
  const benchNeg166 = [
    ['b7', '900000\n', [
      'struct Rec {',
      '    a: i64,',
      '    b: i64,',
      '    c: i64,',
      '    tag: Vec[i64],',
      '}',
      'fn main() with io {',
      '    let mut r = Rec { a: 1, b: 2, c: 3, tag: [1, 2, 3, 4, 5, 6, 7, 8] };',
      '    let mut acc = 0;',
      '    let mut i = 0;',
      '    while i < 100000 {',
      '        let copy = r;',
      '        r = copy;',
      '        acc += copy.a + copy.tag[7];',
      '        i += 1;',
      '    }',
      '    print(str(acc));',
      '}',
    ]],
    ['b9', '1500150000\n', [
      'fn main() with io {',
      '    let mut v: Vec[i64] = [];',
      '    let mut i = 0;',
      '    while i < 100000 {',
      '        v.push(i);',
      '        i += 1;',
      '    }',
      '    let sum = v.map((x) => x + 1).filter((x) => x % 2 == 0).map((x) => x * 3).filter((x) => x % 5 == 0).fold(0, (acc, x) => acc + x);',
      '    print(str(sum));',
      '}',
    ]],
    ['b11', '5000650000\n', [
      'fn main() with io {',
      '    let d = 7;',
      '    let f = (x: i64) => x + d;',
      '    let mut acc = 0;',
      '    let mut i = 0;',
      '    while i < 100000 {',
      '        acc += f(i);',
      '        i += 1;',
      '    }',
      '    print(str(acc));',
      '}',
    ]],
  ];
  const benchNegRes166 = benchNeg166.map(([name, want, lines]) => {
    const f = w166('bench_' + name + '.ming', lines);
    const runs = runs3_166(f);
    const outDir = path.join(D166, 'out-bench-' + name);
    const em = runMing(['cc', f, '--emit-c', '--out', outDir]);
    return { name, want, runs, em, exists: fs.existsSync(outDir) };
  });
  check('v166.9:bench 形态矩阵负例(拷贝密集 #7 / HOF #9 / 闭包 #11):tree/--no-wasm/默认三引擎输出分别 == 900000/1500150000/5000650000;cc --emit-c 均 exit 1 且具名 C1 "let 推导 null"(struct/闭包/HOF 仍排除,不静默错译/不写盘)',
    benchNegRes166.every((x) => same3_166(x.runs, x.want)
      && x.em.code === 1 && x.em.stderr.includes('C1 不支持该程序形态:let 推导 null') && !x.exists),
    JSON.stringify(benchNegRes166.map((x) => ({ n: x.name, runs: fmt3_166(x.runs), cc: [x.em.code, x.em.stderr.slice(0, 100)], exists: x.exists }))));

  // ---- v166.10 bench 形态矩阵正例:Map 更新#8 / 字符串构造#10 C 可执行 + native parity ----
  const benchPos166 = [
    ['b8', '199990000\n', [
      'fn main() with io {',
      '    let mut keys: Vec[str] = [];',
      '    let mut j = 0;',
      '    while j < 64 {',
      '        keys.push("k" + str(j));',
      '        j += 1;',
      '    }',
      '    let mut m: Map[str, i64] = [:];',
      '    let mut acc = 0;',
      '    let mut i = 0;',
      '    while i < 20000 {',
      '        let key = keys[i % 64];',
      '        m.set(key, i);',
      '        acc += m.get(key).unwrap_or(0);',
      '        i += 1;',
      '    }',
      '    print(str(acc));',
      '}',
    ], ['ming_vecs_lit(0, 0)', 'ming_vecs_push', 'ming_vecs_get', 'ming_vecs_copy', 'ming_str_from_i64'], ['ming_fs_list_dir', 'ming_res_vs']],
    ['b10', '20000:a-b-c\n', [
      'fn main() with io {',
      '    let mut s = "";',
      '    let mut i = 0;',
      '    while i < 10000 {',
      '        s += "ab";',
      '        i += 1;',
      '    }',
      '    let parts: Vec[str] = ["a", "b", "c"];',
      '    let joined = parts.join("-");',
      '    print(str(s.byte_len()) + ":" + joined);',
      '}',
    ], ['ming_vecs_lit(', 'ming_vecs_join', 'ming_vecs_copy', 'ming_str_from_i64'], ['ming_fs_list_dir', 'ming_res_vs']],
  ];
  const benchPosRes166 = benchPos166.map(([name, want, lines, must, mustNot]) => {
    const f = w166('bench_' + name + '.ming', lines);
    const runs = runs3_166(f);
    const outDir = path.join(D166, 'out-bench-' + name);
    const emit = runMing(['cc', f, '--emit-c', '--out', outDir]);
    const cFile = path.join(outDir, 'bench_' + name + '.c');
    const csrc = fs.existsSync(cFile) ? fs.readFileSync(cFile, 'utf8') : '';
    let built = null, run = null;
    if (det166 && emit.code === 0 && csrc) {
      built = runMing(['cc', f, '--no-run', '--out', outDir]);
      const exe = path.join(outDir, 'bench_' + name + exeSuf166);
      if (built.code === 0 && fs.existsSync(exe)) {
        const rr = spawnSync(exe, [], { encoding: 'utf8', timeout: 60000 });
        run = { code: rr.status, stdout: rr.stdout ?? '', stderr: rr.stderr ?? '' };
      }
    }
    const natOut = path.join(D166, 'nat-bench-' + name);
    const natBuild = det166 ? runMing(['build', '--target', 'native', f, '--out', natOut]) : null;
    const natExe = path.join(natOut, 'bench_' + name + exeSuf166);
    let natRun = null;
    if (det166 && natBuild?.code === 0 && fs.existsSync(natExe)) {
      const rr = spawnSync(natExe, [], { encoding: 'utf8', timeout: 60000 });
      natRun = { code: rr.status, stdout: rr.stdout ?? '', stderr: rr.stderr ?? '' };
    }
    const cOk = emit.code === 0 && must.every((m) => csrc.includes(m)) && mustNot.every((m) => !csrc.includes(m));
    return { name, want, runs, emit, cOk, built, run, natBuild, natRun, must };
  });
  check('v166.10:bench 形态矩阵正例(Map 更新 #8 199990000 / 字符串构造 #10 20000:a-b-c):三引擎逐字一致;cc --emit-c exit 0,C 源含 Vec[str] 运行时(ming_vecs_lit/push/get/join/copy、值位 str(i64))且 #8/#10 均无 ming_fs_list_dir/ming_res_vs;有 gcc 时 --no-run 编译运行输出逐字一致,且 ming build --target native 构建/运行输出与 tree 逐字一致;无 gcc 优雅跳过',
    benchPosRes166.every((x) => same3_166(x.runs, x.want) && x.cOk
      && (!det166 || (x.built?.code === 0 && x.run?.code === 0 && x.run.stdout === x.want
        && x.natBuild?.code === 0 && x.natRun?.code === 0 && x.natRun.stdout === x.want))),
    JSON.stringify(benchPosRes166.map((x) => ({ n: x.name, runs: fmt3_166(x.runs), emit: [x.emit.code, x.emit.stderr.slice(0, 100)], cOk: x.cOk, run: x.run && [x.run.code, x.run.stdout], nat: x.natBuild && [x.natBuild.code, x.natBuild.stderr.slice(0, 100), x.natRun && x.natRun.stdout] }))));

  // ---- v166.11 AOT dist 字节码 parity(Vec[str] 项目 build) ----
  const P166 = path.join(D166, 'aotproj166');
  fs.mkdirSync(P166, { recursive: true });
  fs.writeFileSync(path.join(P166, 'ming.toml'), '[project]\nname = "aot166"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
  const aotSrc166 = [
    'fn main() with io {',
    '    let mut xs: Vec[str] = ["a"];',
    '    xs.push("b");',
    '    let ys: Vec[str] = ["x", "y"];',
    '    print(str(xs.len()) + ":" + xs[0] + ":" + ys.join("-"));',
    '}',
  ].join('\n') + '\n';
  fs.writeFileSync(path.join(P166, 'main.ming'), aotSrc166, 'utf8');
  const aotTree166 = runMing(['run', path.join(P166, 'main.ming'), '--tree']);
  const aotBuild166 = runMing(['build'], { cwd: P166 });
  const aotBytecode166 = fs.existsSync(path.join(P166, 'dist', 'app.bytecode.json'));
  const aotFallback166 = /AOT 不可用/.test(aotBuild166.stderr || '');
  let aotRun166 = null;
  if (aotBuild166.code === 0 && fs.existsSync(path.join(P166, 'dist', 'ming-app.mjs'))) {
    const rr = spawnSync(process.execPath, [path.join(P166, 'dist', 'ming-app.mjs')], { encoding: 'utf8', cwd: P166, timeout: 60000 });
    aotRun166 = { code: rr.status, stdout: rr.stdout ?? '', stderr: rr.stderr ?? '' };
  }
  check('v166.11:AOT dist 字节码对 Vec[str] 项目可用:ming build(项目模式)exit 0、产出 dist/app.bytecode.json(字节码模式,stderr 无 "AOT 不可用")、dist/ming-app.mjs 运行 exit 0 输出与 tree 逐字一致(2:a:x-y);证明 Vec[str] 构造/push/join 在字节码 AOT 路径同样可用',
    aotTree166.code === 0 && aotTree166.stdout === '2:a:x-y\n'
      && aotBuild166.code === 0 && aotBytecode166 && !aotFallback166
      && aotRun166 && aotRun166.code === 0 && aotRun166.stdout === aotTree166.stdout,
    JSON.stringify({ tree: [aotTree166.code, aotTree166.stdout], build: [aotBuild166.code, aotBuild166.stderr.slice(0, 120)], bytecode: aotBytecode166, fallback: aotFallback166, run: aotRun166 && [aotRun166.code, aotRun166.stdout, aotRun166.stderr.slice(0, 100)] }));

  // ===================== P4-3a(2026-12-28,未发布):wasm 正确性与资格修复 =====================
  // 覆盖:str 顺序比较导入索引(str_lt/le/gt/ge 在 VECMAP 表)、值位 str(x) 真实发射 +
  // 内建调用资格分析(支持内建不静默移除/不支持内建 emit 期具名)、区间 for 降级、
  // 空 Vec[str] 标注 + len/is_empty(复用既有导入;不支持面与导入表不变)。
  const strictDbg166 = (p, extra = []) => runMing(['run', p, '--strict-wasm', ...extra], { env: { MING_WASM_DEBUG: '1' } });
  const wasmDbgOk166 = (r, names) => r.code === 0 && names.every((n) => (r.stderr ?? '').includes(`[wasm] fn ${n} OK`)) && !(r.stderr ?? '').includes('REJECT');

  // ---- v166.12:str 顺序比较(< <= > >=)导入索引修复,strict wasm 真实执行 ----
  const fStrCmp166 = w166('strcmp166.ming', [
    'fn le(a: str, b: str) -> i64 { if a <= b { return 1; } return 0; }',
    'fn lt(a: str, b: str) -> i64 { if a < b { return 1; } return 0; }',
    'fn gt(a: str, b: str) -> i64 { if a > b { return 1; } return 0; }',
    'fn ge(a: str, b: str) -> i64 { if a >= b { return 1; } return 0; }',
    'fn cmp(a: str, b: str) -> i64 {',
    '    let mut r: i64 = 0;',
    '    if a < b { r += 1; }',
    '    if a <= b { r += 2; }',
    '    if a > b { r += 4; }',
    '    if a >= b { r += 8; }',
    '    if a == b { r += 16; }',
    '    if a != b { r += 32; }',
    '    return r;',
    '}',
    'fn main() with io {',
    '    print(str(cmp("a", "b")) + ":" + str(lt("a", "b")) + ":" + str(le("a", "a")) + ":" + str(gt("b", "a")) + ":" + str(ge("a", "b")));',
    '    print(str(cmp("b", "a")) + ":" + str(cmp("x", "x")));',
    '    print(str(cmp("", "a")) + ":" + str(cmp("é", "z")) + ":" + str(cmp("aa", "a")));',
    '}',
  ]);
  const wantStrCmp166 = '35:1:1:1:0\n44:26\n35:44:44\n';
  const strCmpRuns166 = runs3_166(fStrCmp166);
  const strCmpStrict166 = runMing(['run', fStrCmp166, '--strict-wasm', '--json']);
  const strCmpJ166 = parseJ166(strCmpStrict166.stdout);
  const strCmpDbg166 = strictDbg166(fStrCmp166);
  check('v166.12:wasm str 顺序比较导入索引修复——纯函数 if a < / <= / > / >= b 与 ==/!= 组合(ASCII/空串/UTF-8/同值/前缀)经 --strict-wasm 真实执行(wasm_status ok,[wasm] fn le/lt/gt/ge/cmp OK 无 REJECT),输出 35:1:1:1:0 / 44:26 / 35:44:44;tree/--no-wasm/默认三引擎逐字一致',
    same3_166(strCmpRuns166, wantStrCmp166)
      && strCmpStrict166.code === 0 && !!strCmpJ166 && strCmpJ166.ok === true
      && strCmpJ166.wasm_status === 'ok' && strCmpJ166.stdout === wantStrCmp166 && strCmpJ166.stderr === ''
      && strCmpDbg166.code === 0 && strCmpDbg166.stdout === wantStrCmp166
      && wasmDbgOk166(strCmpDbg166, ['le', 'lt', 'gt', 'ge', 'cmp']),
    JSON.stringify({ runs: fmt3_166(strCmpRuns166), strict: strCmpStrict166.code, j: strCmpJ166 && [strCmpJ166.wasm_status, strCmpJ166.stdout === wantStrCmp166], dbg: [strCmpDbg166.code, wasmDbgOk166(strCmpDbg166, ['le', 'lt', 'gt', 'ge', 'cmp']), strCmpDbg166.stderr.slice(0, 200)] }));

  // ---- v166.13:值位内建 str(x) 真实发射(i64/f64/bool/str)+ 三引擎一致 ----
  const fStrConvWasm166 = w166('strconv_wasm166.ming', [
    'fn ci(n: i64) -> str { return str(n); }',
    'fn cf(x: f64) -> str { return str(x); }',
    'fn cb(a: i64, b: i64) -> str { return str(a < b) + ":" + str(a == b) + ":" + str(!(a == b)); }',
    'fn cs(s: str) -> str { return str(s); }',
    'fn nest(n: i64) -> i64 {',
    '    let s: str = str(n);',
    '    if s == "42" { if str(true) == "true" { return 1; } }',
    '    if n < 0 { if str(false) == "false" { return 2; } }',
    '    return 0;',
    '}',
    'fn main() with io {',
    '    print(ci(-9223372036854775808));',
    '    print(ci(9223372036854775807));',
    '    print(ci(0));',
    '    print(cf(1.5) + ":" + str(cf(2.0)) + ":" + str(cf(0.0)));',
    '    print(cf(f64.nan()) + ":" + cf(f64.infinity()) + ":" + cf(f64.neg_infinity()));',
    '    print(cf(1.0e21) + ":" + cf(1.5e-7));',
    '    print(cb(1, 2) + "|" + cb(2, 2) + "|" + cb(3, 2));',
    '    print(cs("raw") + ":" + str(cs("")));',
    '    print(str(nest(42)) + ":" + str(nest(7)) + ":" + str(nest(-1)));',
    '}',
  ]);
  const wantStrConvWasm166 = [
    '-9223372036854775808',
    '9223372036854775807',
    '0',
    '1.5:2.0:0.0',
    'NaN:Infinity:-Infinity',
    '1e+21:1.5e-7',
    'true:false:true|false:true:false|false:false:true',
    'raw:',
    '1:0:2',
  ].join('\n') + '\n';
  const strConvWasmRuns166 = runs3_166(fStrConvWasm166);
  const strConvWasmStrict166 = runMing(['run', fStrConvWasm166, '--strict-wasm', '--json']);
  const strConvWasmJ166 = parseJ166(strConvWasmStrict166.stdout);
  const strConvWasmDbg166 = strictDbg166(fStrConvWasm166);
  check('v166.13:值位内建 str(x) 进入 wasm 执行面——纯函数 str(i64 边界/0)、str(f64 含 NaN/±Infinity/0.0/1e21/1.5e-7)、str(bool 比较/!)、str(str 恒等/空串)、嵌套 str(cond) 与 let s = str(n) 条件;--strict-wasm --json wasm_status ok 且 [wasm] fn ci/cf/cb/cs/nest OK 无 REJECT;输出与 tree/--no-wasm/默认逐字一致',
    same3_166(strConvWasmRuns166, wantStrConvWasm166)
      && strConvWasmStrict166.code === 0 && !!strConvWasmJ166 && strConvWasmJ166.ok === true
      && strConvWasmJ166.wasm_status === 'ok' && strConvWasmJ166.stdout === wantStrConvWasm166 && strConvWasmJ166.stderr === ''
      && strConvWasmDbg166.code === 0 && strConvWasmDbg166.stdout === wantStrConvWasm166
      && wasmDbgOk166(strConvWasmDbg166, ['ci', 'cf', 'cb', 'cs', 'nest']),
    JSON.stringify({ runs: fmt3_166(strConvWasmRuns166), strict: strConvWasmStrict166.code, j: strConvWasmJ166 && [strConvWasmJ166.wasm_status, strConvWasmJ166.stdout === wantStrConvWasm166], dbg: [strConvWasmDbg166.code, wasmDbgOk166(strConvWasmDbg166, ['ci', 'cf', 'cb', 'cs', 'nest']), strConvWasmDbg166.stderr.slice(0, 240)] }));

  // ---- v166.14:不支持内建/负例具名 fail-closed(不再静默 none)+ 未扩面锁 ----
  const fDbgBuiltin166 = w166('neg_builtin_debug166.ming', [
    'fn dbg(n: i64) -> i64 { let s = debug(n); if s == "1" { return 1; } return 0; }',
    'fn main() with io { print(str(dbg(1))); }',
  ]);
  const dbgBuiltinStrict166 = runMing(['run', fDbgBuiltin166, '--strict-wasm', '--json']);
  const dbgBuiltinJ166 = parseJ166(dbgBuiltinStrict166.stdout);
  const dbgBuiltinRuns166 = runs3_166(fDbgBuiltin166);
  const fU64Str166 = w166('neg_u64str166.ming', [
    'fn us(n: u64) -> str { return str(n); }',
    'fn main() with io { print(us(5u64)); }',
  ]);
  const u64StrStrict166 = runMing(['run', fU64Str166, '--strict-wasm', '--json']);
  const u64StrJ166 = parseJ166(u64StrStrict166.stdout);
  const u64StrRuns166 = runs3_166(fU64Str166);
  const fPushWasm166 = w166('neg_push_wasm166.ming', [
    'fn addone(n: i64) -> i64 {',
    '    let mut xs: Vec[str] = [];',
    '    xs.push("a");',
    '    return xs.len();',
    '}',
    'fn main() with io { print(str(addone(0))); }',
  ]);
  const pushWasmStrict166 = runMing(['run', fPushWasm166, '--strict-wasm', '--json']);
  const pushWasmJ166 = parseJ166(pushWasmStrict166.stdout);
  const pushWasmRuns166 = runs3_166(fPushWasm166);
  const fVecILen166 = w166('neg_vecilen166.ming', [
    'fn viplen(n: i64) -> i64 { let xs: Vec[i64] = [1, 2]; return xs.len(); }',
    'fn main() with io { print(str(viplen(0))); }',
  ]);
  const vecILenStrict166 = runMing(['run', fVecILen166, '--strict-wasm', '--json']);
  const vecILenJ166 = parseJ166(vecILenStrict166.stdout);
  const vecILenRuns166 = runs3_166(fVecILen166);
  // 审查 MINOR:wasm.js BUILTIN_CALL_NAMES 是 checker BUILTIN_FNS 的自包含副本(保持零依赖叶子),
  // 键集一致性守卫防未来新增内建只改 checker 而漂移(停滞函数静默 none 或误走未解析回落)。
  const { BUILTIN_CALL_NAMES: WASM_BUILTIN_CALL_NAMES166 } = await import('../src/wasm.js');
  const { BUILTIN_FNS: CHECKER_BUILTIN_FNS166 } = await import('../src/checker.js');
  const builtinGuard166 = WASM_BUILTIN_CALL_NAMES166 instanceof Set
    && [...WASM_BUILTIN_CALL_NAMES166].sort().join(',') === Object.keys(CHECKER_BUILTIN_FNS166).sort().join(',');
  check('v166.14:不支持内建调用由资格分析留到 emit 期具名 fail-closed(strict-wasm exit 2 fallback,不再静默移除→none):dbg 调 debug → "wasm 编译回落(dbg):调用 debug";str(u64) → "str 转换参数类型 u64(待解锁)";Vec[str].push(仍不在本切片) → "wasm 编译回落(addone):非直接调用";Vec[i64].len 未被顺带放宽 → "非直接调用";以上三引擎 tree/--no-wasm/默认照常执行输出一致(1/5/1/2);另守卫 wasm.js BUILTIN_CALL_NAMES 键集 == checker BUILTIN_FNS 键集(防内建表漂移)',
    builtinGuard166
      && same3_166(dbgBuiltinRuns166, '1\n')
      && dbgBuiltinStrict166.code === 2 && !!dbgBuiltinJ166 && dbgBuiltinJ166.wasm_status === 'fallback'
      && dbgBuiltinJ166.error.includes('wasm 编译回落(dbg):调用 debug')
      && same3_166(u64StrRuns166, '5\n')
      && u64StrStrict166.code === 2 && !!u64StrJ166 && u64StrJ166.wasm_status === 'fallback'
      && u64StrJ166.error.includes('str 转换参数类型 u64')
      && same3_166(pushWasmRuns166, '1\n')
      && pushWasmStrict166.code === 2 && !!pushWasmJ166 && pushWasmJ166.wasm_status === 'fallback'
      && pushWasmJ166.error.includes('wasm 编译回落(addone):非直接调用')
      && same3_166(vecILenRuns166, '2\n')
      && vecILenStrict166.code === 2 && !!vecILenJ166 && vecILenJ166.wasm_status === 'fallback'
      && vecILenJ166.error.includes('wasm 编译回落(viplen):非直接调用'),
    JSON.stringify({ dbg: [dbgBuiltinStrict166.code, dbgBuiltinJ166 && dbgBuiltinJ166.error, dbgBuiltinRuns166[0].stdout], u64str: [u64StrStrict166.code, u64StrJ166 && u64StrJ166.error, u64StrRuns166[0].stdout], push: [pushWasmStrict166.code, pushWasmJ166 && pushWasmJ166.error, pushWasmRuns166[0].stdout], vecilen: [vecILenStrict166.code, vecILenJ166 && vecILenJ166.error, vecILenRuns166[0].stdout], builtinGuard: [builtinGuard166, [...WASM_BUILTIN_CALL_NAMES166], Object.keys(CHECKER_BUILTIN_FNS166)] }));

  // ---- v166.15:区间 for(lo..hi)降级为 i64 计数循环,strict wasm 真实执行 ----
  const fRange166 = w166('range166.ming', [
    'fn rsum(lo: i64, hi: i64) -> i64 { let mut s: i64 = 0; for i in lo..hi { s += i; } return s; }',
    'fn rbreak(n: i64) -> i64 {',
    '    let mut s: i64 = 0;',
    '    for i in 0..n {',
    '        if i == 3 { break; }',
    '        if i == 1 { continue; }',
    '        s += i;',
    '    }',
    '    return s;',
    '}',
    'fn rnest(n: i64) -> i64 {',
    '    let mut s: i64 = 0;',
    '    for i in 0..n {',
    '        for j in 0..n {',
    '            if j == 1 { continue; }',
    '            if j == 3 { break; }',
    '            s += i * 10 + j;',
    '        }',
    '        if i == 2 { break; }',
    '    }',
    '    return s;',
    '}',
    'fn rshadow() -> i64 {',
    '    let i: i64 = 100;',
    '    let mut s: i64 = 0;',
    '    for i in 0..4 { s += i; }',
    '    return s + i;',
    '}',
    'fn rhionce(n0: i64) -> i64 {',
    '    let mut n: i64 = n0;',
    '    let mut s: i64 = 0;',
    '    for i in 0..n { n = 0; s += i; }',
    '    return s;',
    '}',
    'fn rwild(n: i64) -> i64 {',
    '    let mut c: i64 = 0;',
    '    for _ in 0..n { c += 1; }',
    '    return c;',
    '}',
    'fn rshadowri() -> i64 {',
    '    let __ri: i64 = 100;',
    '    let mut s: i64 = 0;',
    '    for i in 0..3 { s += __ri; }',
    '    return s;',
    '}',
    'fn rparamri(__ri: i64) -> i64 {',
    '    let mut s: i64 = 0;',
    '    for i in 0..3 { s += __ri; }',
    '    return s;',
    '}',
    'fn rnestedri() -> i64 {',
    '    let __ri: i64 = 1;',
    '    let mut s: i64 = 0;',
    '    for i in 0..2 {',
    '        for j in 0..3 { s += __ri; }',
    '    }',
    '    return s;',
    '}',
    'fn main() with io {',
    '    print(str(rsum(0, 5)) + ":" + str(rsum(5, 5)) + ":" + str(rsum(5, 2)) + ":" + str(rsum(-3, 3)));',
    '    print(str(rsum(-9223372036854775808, -9223372036854775808)) + ":" + str(rsum(-9223372036854775808, -9223372036854775807)) + ":" + str(rsum(9223372036854775806, 9223372036854775807)));',
    '    print(str(rbreak(10)) + ":" + str(rnest(5)) + ":" + str(rshadow()) + ":" + str(rhionce(4)) + ":" + str(rwild(3)));',
    '    print(str(rshadowri()) + ":" + str(rparamri(7)) + ":" + str(rnestedri()));',
    '}',
  ]);
  const wantRange166 = '10:0:0:-3\n0:-9223372036854775808:9223372036854775806\n2:66:106:6:3\n300:21:6\n';
  const rangeRuns166 = runs3_166(fRange166);
  const rangeStrict166 = runMing(['run', fRange166, '--strict-wasm', '--json']);
  const rangeJ166 = parseJ166(rangeStrict166.stdout);
  const rangeDbg166 = strictDbg166(fRange166);
  const fRangeStep166 = w166('range_steps166.ming', [
    'fn spin(n: i64) -> i64 { let mut s: i64 = 0; for i in 0..n { s += i; } return s; }',
    'fn main() with io { print(str(spin(100000))); }',
  ]);
  const rangeStepRuns166 = [['--tree'], ['--no-wasm'], []].map((fl) => runMing(['run', fRangeStep166, ...fl, '--max-steps', '50', '--json']));
  const rangeStepJ166 = rangeStepRuns166.map((r) => parseJ166(r.stdout));
  const rangeStepOk166 = rangeStepRuns166.every((r, i) => r.code === 101 && !!rangeStepJ166[i]
    && rangeStepJ166[i].exit_code === 101 && rangeStepJ166[i].diagnostics?.[0]?.code === 'M4001'
    && rangeStepJ166[i].diagnostics?.[0]?.message.includes('执行步数超过上限 50')
    && (i !== 2 || rangeStepJ166[i].wasm_status === 'ok'));
  check('v166.15:区间 for 降级为 i64 计数循环——纯函数 for i in lo..hi(起止求值一次/start>end 零迭代/负区间/i64.min 边界/大值/循环体改写 hi 来源变量);嵌套区间 for + if 内 break/continue 深度;循环变量遮蔽外层不写穿;wildcard `_`;审查回归:外层局部/形参名为 `__ri` 不被内部计数器遮蔽(rshadowri=300、rparamri(7)=21、嵌套 rnestedri=6);全部 --strict-wasm wasm_status ok 且 [wasm] fn rsum/rbreak/rnest/rshadow/rhionce/rwild/rshadowri/rparamri/rnestedri OK 无 REJECT,输出 10:0:0:-3 / 0:-9223372036854775808:9223372036854775806 / 2:66:106:6:3 / 300:21:6 与 tree/--no-wasm/默认一致;--max-steps 50 下区间循环三引擎均 exit 101 M4001(默认腿 wasm_status ok,证明循环头 tick 生效)',
    same3_166(rangeRuns166, wantRange166)
      && rangeStrict166.code === 0 && !!rangeJ166 && rangeJ166.ok === true
      && rangeJ166.wasm_status === 'ok' && rangeJ166.stdout === wantRange166 && rangeJ166.stderr === ''
      && rangeDbg166.code === 0 && rangeDbg166.stdout === wantRange166
      && wasmDbgOk166(rangeDbg166, ['rsum', 'rbreak', 'rnest', 'rshadow', 'rhionce', 'rwild', 'rshadowri', 'rparamri', 'rnestedri'])
      && rangeStepOk166,
    JSON.stringify({ runs: fmt3_166(rangeRuns166), strict: rangeStrict166.code, j: rangeJ166 && [rangeJ166.wasm_status, rangeJ166.stdout === wantRange166], dbg: [rangeDbg166.code, wasmDbgOk166(rangeDbg166, ['rsum', 'rbreak', 'rnest', 'rshadow', 'rhionce', 'rwild', 'rshadowri', 'rparamri', 'rnestedri']), rangeDbg166.stderr.slice(0, 280)], steps: rangeStepRuns166.map((r, i) => [r.code, rangeStepJ166[i] && rangeStepJ166[i].wasm_status, rangeStepJ166[i]?.diagnostics?.[0]?.code]) }));

  // ---- v166.16:空 Vec[str] 标注 + .len()/.is_empty()(既有导入,无新增导入) ----
  const fVecStrEmpty166 = w166('vecstr_empty166.ming', [
    'fn ops(n: i64) -> i64 {',
    '    let xs: Vec[str] = [];',
    '    if !xs.is_empty() { return -1; }',
    '    if xs.len() != 0 { return -2; }',
    '    if n == 0 { return xs.len(); }',
    '    let ys: Vec[str] = ["a", "bb", "ccc"];',
    '    if ys.is_empty() { return -3; }',
    '    let m: i64 = ys.len();',
    '    if m == 3 { if !ys.is_empty() { return m + xs.len(); } }',
    '    return -4;',
    '}',
    'fn emptylen() -> i64 { let zs: Vec[str] = []; return zs.len() + 1; }',
    'fn litlen() -> i64 { return ["x", "y", "z"].len(); }',
    'fn main() with io {',
    '    print(str(ops(0)) + ":" + str(ops(1)) + ":" + str(emptylen()) + ":" + str(litlen()));',
    '}',
  ]);
  const wantVecStrEmpty166 = '0:3:1:3\n';
  const vecStrEmptyRuns166 = runs3_166(fVecStrEmpty166);
  const vecStrEmptyStrict166 = runMing(['run', fVecStrEmpty166, '--strict-wasm', '--json']);
  const vecStrEmptyJ166 = parseJ166(vecStrEmptyStrict166.stdout);
  const vecStrEmptyDbg166 = strictDbg166(fVecStrEmpty166);
  const fVecStrMem166 = w166('vecstr_mem166.ming', [
    'fn emptymem() -> i64 { let xs: Vec[str] = []; return xs.len(); }',
    'fn main() with io { print(str(emptymem())); }',
  ]);
  const vecStrMemRuns166 = [
    runMing(['run', fVecStrMem166, '--max-alloc', '0', '--tree']),
    runMing(['run', fVecStrMem166, '--max-alloc', '0', '--no-wasm']),
    runMing(['run', fVecStrMem166, '--max-alloc', '0', '--strict-wasm', '--json']),
  ];
  const vecStrMemJ166 = parseJ166(vecStrMemRuns166[2].stdout);
  check('v166.16:Vec[str] 空字面量标注(let xs: Vec[str] = [])与 .len()/.is_empty() 进入 wasm(复用 vec_new/vec_len 导入,无新增导入;非空字面量/下标读既有面保持);纯函数 ops/emptylen/litlen(含临时字面量接收者)strict-wasm wasm_status ok 且 [wasm] fn OK 无 REJECT,输出 0:3:1:3 与 tree/--no-wasm/默认一致;--max-alloc 0 下空 Vec[str] 构造不记账,三引擎 exit 0 输出 0(默认腿 strict json wasm_status ok)',
    same3_166(vecStrEmptyRuns166, wantVecStrEmpty166)
      && vecStrEmptyStrict166.code === 0 && !!vecStrEmptyJ166 && vecStrEmptyJ166.ok === true
      && vecStrEmptyJ166.wasm_status === 'ok' && vecStrEmptyJ166.stdout === wantVecStrEmpty166 && vecStrEmptyJ166.stderr === ''
      && vecStrEmptyDbg166.code === 0 && vecStrEmptyDbg166.stdout === wantVecStrEmpty166
      && wasmDbgOk166(vecStrEmptyDbg166, ['ops', 'emptylen', 'litlen'])
      && vecStrMemRuns166[0].code === 0 && vecStrMemRuns166[0].stdout === '0\n' && vecStrMemRuns166[0].stderr === ''
      && vecStrMemRuns166[1].code === 0 && vecStrMemRuns166[1].stdout === '0\n' && vecStrMemRuns166[1].stderr === ''
      && vecStrMemRuns166[2].code === 0 && !!vecStrMemJ166 && vecStrMemJ166.ok === true
      && vecStrMemJ166.wasm_status === 'ok' && vecStrMemJ166.stdout === '0\n' && vecStrMemJ166.stderr === '',
    JSON.stringify({ runs: fmt3_166(vecStrEmptyRuns166), strict: vecStrEmptyStrict166.code, j: vecStrEmptyJ166 && [vecStrEmptyJ166.wasm_status, vecStrEmptyJ166.stdout === wantVecStrEmpty166], dbg: [vecStrEmptyDbg166.code, wasmDbgOk166(vecStrEmptyDbg166, ['ops', 'emptylen', 'litlen']), vecStrEmptyDbg166.stderr.slice(0, 220)], mem: vecStrMemRuns166.map((r) => [r.code, r.stdout, r.stderr.slice(0, 80)]) }));

  // ===================== P4-A1a(2026-12-28,未发布):C 静态子集 Vec[str] 完整形态 =====================
  // ---- v166.17:Vec[str].get/pop → Option[str] 载体 + unwrap/unwrap_or/is_some/is_none/Some/None ----
  const fGetPop166 = w166('getpop166.ming', [
    'fn main() with io {',
    '    let mut xs: Vec[str] = ["a", "b", "c"];',
    '    print(xs.get(0).unwrap());',
    '    print(xs.get(5).unwrap_or("none"));',
    '    print(xs.get(-1).unwrap_or("neg"));',
    '    print(str(xs.get(-1).is_none()) + ":" + str(xs.get(2).is_some()));',
    '    print(str(xs.get(5).is_none()) + ":" + str(xs.get(0).is_some()));',
    '    let g = xs.get(1);',
    '    print(g.unwrap() + ":" + str(g.is_none()));',
    '    let p = xs.pop();',
    '    print(p.unwrap() + ":" + str(xs.len()) + ":" + xs.join(","));',
    '    let p2 = xs.pop();',
    '    let p3 = xs.pop();',
    '    let p4 = xs.pop();',
    '    print(str(p2.is_some()) + str(p3.is_some()) + ":" + p4.unwrap_or("empty") + ":" + str(p4.is_some()) + ":" + str(xs.len()));',
    '    let o: Option[str] = Some("s");',
    '    let n: Option[str] = None;',
    '    print(o.unwrap_or("x") + ":" + n.unwrap_or("y") + ":" + str(o.is_some()) + ":" + str(n.is_none()));',
    '    print(str(xs.get(0).unwrap_or("fallback")));',
    '    let u = xs.get(0);',
    '    print(u.unwrap_or("z"));',
    '}',
  ]);
  const wantGetPop166 = [
    'a',
    'none',
    'neg',
    'true:true',
    'true:true',
    'b:false',
    'c:2:a,b',
    'truetrue:empty:false:0',
    's:y:true:true',
    'fallback',
    'z',
  ].join('\n') + '\n';
  const getPopRuns166 = runs3_166(fGetPop166);
  const getPopCc166 = ccRun166(fGetPop166, 'getpop166', 'out-getpop');
  const getPopCsrcOk166 = getPopCc166.emit.code === 0
    && ['ming_opts', 'ming_opts_some', 'ming_opts_none', 'ming_opts_unwrap', 'ming_vecs_get_opt', 'ming_vecs_pop'].every((h) => getPopCc166.csrc.includes(h));
  check('v166.17:Vec[str].get/pop 与 Option[str] 最小载体——get(i) 越界/负索引返 None(不 panic)、pop 空返 None、unwrap/unwrap_or(回退急切求值)/is_some/is_none 与 Some(str)/None/Option[str] 注解 tree/--no-wasm/默认逐字一致;cc --emit-c exit 0 且按需发射 ming_opts 载体/助手与 ming_vecs_get_opt/pop(有 gcc 编译运行 stdout 逐字一致;无 gcc 跳过)',
    same3_166(getPopRuns166, wantGetPop166) && getPopCsrcOk166
      && (!det166 || (getPopCc166.built?.code === 0 && getPopCc166.run?.code === 0 && getPopCc166.run.stdout === wantGetPop166 && getPopCc166.run.stderr === '')),
    JSON.stringify({ runs: fmt3_166(getPopRuns166), emit: [getPopCc166.emit.code, getPopCc166.emit.stderr.slice(0, 120)], csrcOk: getPopCsrcOk166, run: getPopCc166.run && { code: getPopCc166.run.code, out: getPopCc166.run.stdout, err: getPopCc166.run.stderr.slice(0, 120) } }));

  // ---- v166.18:for-in Vec[str](活迭代/break/continue/嵌套/遮蔽/空向量) ----
  const fForVs166 = w166('forvs166.ming', [
    'fn main() with io {',
    '    let xs: Vec[str] = ["a", "b", "c"];',
    '    let mut out = "";',
    '    for s in xs { out = out + s; }',
    '    print(out);',
    '    let mut seen = "";',
    '    let mut i: i64 = 0;',
    '    for s in xs {',
    '        i += 1;',
    '        if i == 2 { continue; }',
    '        if s == "c" { break; }',
    '        seen = seen + s;',
    '    }',
    '    print(seen + ":" + str(i));',
    '    let mut ys: Vec[str] = ["x", "y"];',
    '    for s in ys {',
    '        print(s);',
    '        ys[1] = "B";',
    '    }',
    '    print(ys.join(","));',
    '    let mut zs: Vec[str] = ["p", "q", "r"];',
    '    for s in zs {',
    '        print(s);',
    '        zs.pop();',
    '    }',
    '    print("len:" + str(zs.len()));',
    '    let empty: Vec[str] = [];',
    '    for s in empty { print("never"); }',
    '    let x = "outer";',
    '    for x in xs { print("in:" + x); }',
    '    print(x);',
    '    let a: Vec[str] = ["1", "2"];',
    '    let b: Vec[str] = ["x", "y"];',
    '    let mut acc = "";',
    '    for p in a {',
    '        for q in b {',
    '            acc = acc + p + q + ",";',
    '        }',
    '    }',
    '    print(acc);',
    '    let w: Vec[str] = ["only"];',
    '    for s in w { print("w:" + s); }',
    '}',
  ]);
  const wantForVs166 = [
    'abc',
    'a:3',
    'x',
    'B',
    'x,B',
    'p',
    'q',
    'len:1',
    'in:a',
    'in:b',
    'in:c',
    'outer',
    '1x,1y,2x,2y,',
    'w:only',
  ].join('\n') + '\n';
  const forVsRuns166 = runs3_166(fForVs166);
  const forVsCc166 = ccRun166(fForVs166, 'forvs166', 'out-forvs');
  const forVsCsrcOk166 = forVsCc166.emit.code === 0
    && /for \(long long __ivs\d+ = 0; __ivs\d+ < v_xs\.n; __ivs\d+\+\+\)/.test(forVsCc166.csrc)
    && forVsCc166.csrc.includes('ming_vecs');
  check('v166.18:for-in Vec[str] 进入 C 子集——按 tree/VM 迭代器语义活读长度与元素(循环体内下标写 ys[1]="B" 下一轮可见、pop 缩短长度提前结束)、break/continue、空向量零迭代、循环变量遮蔽外层不外泄、嵌套 for-in;循环变量每轮新建 header(值语义);cc --emit-c exit 0 且发射活长度 for 循环(有 gcc 编译运行 stdout 逐字一致;无 gcc 跳过)',
    same3_166(forVsRuns166, wantForVs166) && forVsCsrcOk166
      && (!det166 || (forVsCc166.built?.code === 0 && forVsCc166.run?.code === 0 && forVsCc166.run.stdout === wantForVs166 && forVsCc166.run.stderr === '')),
    JSON.stringify({ runs: fmt3_166(forVsRuns166), emit: [forVsCc166.emit.code, forVsCc166.emit.stderr.slice(0, 120)], csrcOk: forVsCsrcOk166, run: forVsCc166.run && { code: forVsCc166.run.code, out: forVsCc166.run.stdout, err: forVsCc166.run.stderr.slice(0, 120) } }));

  // ---- v166.19:Vec[str] 下标赋值(值语义/自引用/写 flavor) ----
  const fSetVs166 = w166('setvs166.ming', [
    'fn main() with io {',
    '    let mut xs: Vec[str] = ["a", "b", "c"];',
    '    xs[0] = "z";',
    '    xs[2] = xs[0] + "!";',
    '    xs[1] = xs[2];',
    '    print(xs.join(","));',
    '    let ys = xs;',
    '    xs[0] = "q";',
    '    print(xs.join(",") + "|" + ys.join(","));',
    '    let mut zs: Vec[str] = ["m", "n"];',
    '    zs[1] = zs[0];',
    '    print(zs.join(""));',
    '    let mut ws = ["u", "v"];',
    '    ws[0] = "U";',
    '    print(ws.join(""));',
    '    let mut ps: Vec[str] = [];',
    '    ps.push("one");',
    '    ps[0] = ps[0] + "+";',
    '    print(ps[0]);',
    '}',
  ]);
  const wantSetVs166 = [
    'z,z!,z!',
    'q,z!,z!|z,z!,z!',
    'mm',
    'Uv',
    'one+',
  ].join('\n') + '\n';
  const setVsRuns166 = runs3_166(fSetVs166);
  const setVsCc166 = ccRun166(fSetVs166, 'setvs166', 'out-setvs');
  const setVsCsrcOk166 = setVsCc166.emit.code === 0
    && setVsCc166.csrc.includes('ming_vecs_set')
    && !setVsCc166.csrc.includes('ming_vec_set(&');
  check('v166.19:Vec[str] 下标赋值进入 C 子集——xs[i]=v 写位(含 RHS 读同向量/自引用拼接)、无标注 let mut ws=["u","v"] 推导、空向量 push 后写元素;赋值副本后修改互不写穿(值语义深拷贝);C 源发射 ming_vecs_set 而非 ming_vec_set(有 gcc 编译运行 stdout 逐字一致;无 gcc 跳过)',
    same3_166(setVsRuns166, wantSetVs166) && setVsCsrcOk166
      && (!det166 || (setVsCc166.built?.code === 0 && setVsCc166.run?.code === 0 && setVsCc166.run.stdout === wantSetVs166 && setVsCc166.run.stderr === '')),
    JSON.stringify({ runs: fmt3_166(setVsRuns166), emit: [setVsCc166.emit.code, setVsCc166.emit.stderr.slice(0, 120)], csrcOk: setVsCsrcOk166, run: setVsCc166.run && { code: setVsCc166.run.code, out: setVsCc166.run.stdout, err: setVsCc166.run.stderr.slice(0, 120) } }));

  // ---- v166.20:Vec[str]/Option[str] 函数签名 + mut 参数深拷贝 + helper 内 get/for-in ----
  const fSigVs166 = w166('sigvs166.ming', [
    'fn joinAll(xs: Vec[str], sep: str) -> str { return xs.join(sep); }',
    'fn firstOr(xs: Vec[str], d: str) -> str { return xs.get(0).unwrap_or(d); }',
    'fn appendOne(mut xs: Vec[str], x: str) -> Vec[str] { xs.push(x); return xs; }',
    'fn build() -> Vec[str] {',
    '    let mut v: Vec[str] = ["p", "q"];',
    '    v.push("r");',
    '    return v;',
    '}',
    'fn sumLens(vs: Vec[str]) -> i64 {',
    '    let mut n: i64 = 0;',
    '    for s in vs { n += s.byte_len(); }',
    '    return n;',
    '}',
    'fn find(vs: Vec[str], i: i64) -> Option[str] { return vs.get(i); }',
    'fn mutate(mut xs: Vec[str]) -> str {',
    '    xs[0] = "M";',
    '    let p = xs.pop();',
    '    return xs.join(",") + ":" + p.unwrap_or("none");',
    '}',
    'fn main() with io {',
    '    let mut a: Vec[str] = ["h", "i"];',
    '    let b = appendOne(a, "!");',
    '    print(a.join("-") + "|" + b.join("-"));',
    '    let c = build();',
    '    print(c.join(","));',
    '    let mut d: Vec[str] = ["u", "v", "w"];',
    '    let r = mutate(d);',
    '    print(r + "|" + d.join(""));',
    '    print(joinAll(b, "/") + ":" + firstOr(b, "d") + ":" + firstOr([], "d2"));',
    '    print(str(sumLens(b)) + ":" + str(sumLens(a)));',
    '    let f0 = find(a, 0);',
    '    let f9 = find(a, 9);',
    '    print(f0.unwrap_or("no") + ":" + f9.unwrap_or("no2"));',
    '}',
  ]);
  const wantSigVs166 = [
    'h-i|h-i-!',
    'p,q,r',
    'M,v:w|uvw',
    'h/i/!:h:d2',
    '3:2',
    'h:no2',
  ].join('\n') + '\n';
  const sigVsRuns166 = runs3_166(fSigVs166);
  const sigVsCc166 = ccRun166(fSigVs166, 'sigvs166', 'out-sigvs');
  const sigVsCsrcOk166 = sigVsCc166.emit.code === 0
    && ['ming_vecs_copy', 'ming_vecs_get_opt', 'ming_vecs_pop', 'ming_opts'].every((h) => sigVsCc166.csrc.includes(h))
    && /static (ming_vecs|ming_str|long long|ming_opts) m\d+\(/.test(sigVsCc166.csrc);
  check('v166.20:Vec[str]/Option[str] 函数参数与返回进入 C 子集——值与 mut 形参/返回(joinAll/firstOr/appendOne/build/sumLens/find/mutate);mut Vec[str] 实参按值语义深拷贝(a/d 不被被调方 push/下标写/pop 写穿)、返回 Vec[str] 经 let 绑定深拷贝独立;helper 内 get/unwrap_or/for-in/下标写/pop 均可用;cc --emit-c exit 0 且发射 ming_vecs_copy/get_opt/pop + ming_opts 载体(有 gcc 编译运行 stdout 逐字一致;无 gcc 跳过)',
    same3_166(sigVsRuns166, wantSigVs166) && sigVsCsrcOk166
      && (!det166 || (sigVsCc166.built?.code === 0 && sigVsCc166.run?.code === 0 && sigVsCc166.run.stdout === wantSigVs166 && sigVsCc166.run.stderr === '')),
    JSON.stringify({ runs: fmt3_166(sigVsRuns166), emit: [sigVsCc166.emit.code, sigVsCc166.emit.stderr.slice(0, 120)], csrcOk: sigVsCsrcOk166, run: sigVsCc166.run && { code: sigVsCc166.run.code, out: sigVsCc166.run.stdout, err: sigVsCc166.run.stderr.slice(0, 120) } }));

  // ---- v166.21:panic 首行 parity:get/pop None unwrap(M4006)+ 下标写越界(M4003 写 flavor) ----
  const panicCases166 = [
    ['unwrap_none', [
      'fn main() with io {',
      '    let xs: Vec[str] = ["a"];',
      '    print(xs.get(9).unwrap());',
      '}',
    ], 'M4006[unwrap-failed]: 对 None 调用 unwrap()', false],
    ['pop_none', [
      'fn main() with io {',
      '    let mut xs: Vec[str] = [];',
      '    let o = xs.pop();',
      '    print(o.unwrap());',
      '}',
    ], 'M4006[unwrap-failed]: 对 None 调用 unwrap()', false],
    ['write_oob', [
      'fn main() with io {',
      '    let mut xs: Vec[str] = ["a"];',
      '    xs[5] = "z";',
      '}',
    ], 'M4003[index-out-of-bounds]: 索引越界:长度 1,访问 5', true],
  ];
  const panicRes166 = panicCases166.map(([name, lines, msg, noReadSuffix]) => {
    const f = w166('panic_' + name + '.ming', lines);
    const runs = runs3_166(f);
    const cc = ccRun166(f, 'panic_' + name, 'out-panic-' + name);
    const treeFirst = first166(runs[0]);
    const ok = runs.every((r) => r.code === 101 && first166(r) === treeFirst && treeFirst.includes(msg)
        && (!noReadSuffix || !treeFirst.includes('用 .get(i)')))
      && cc.emit.code === 0
      && (!det166 || (cc.built?.code === 0 && cc.run?.code === 101 && first166(cc.run) === treeFirst));
    return { name, runs, cc, treeFirst, ok };
  });
  check('v166.21:panic 首行 parity——Option[str] unwrap None(get 越界/空 pop,含链式与变量)M4006 "对 None 调用 unwrap()"、Vec[str] 下标写越界 M4003 写 flavor(无 "(用 .get(i) 返回 Option)" 读后缀);tree/--no-wasm/默认三引擎 exit 101 且首行逐字相等(含 file:line:col);cc --emit-c exit 0,有 gcc 编译运行 exit 101 且 stderr 首行 == tree 首行(无 gcc 跳过)',
    panicRes166.every((x) => x.ok),
    JSON.stringify(panicRes166.map((x) => [x.name, x.treeFirst, x.runs.map((r) => [r.code, first166(r) === x.treeFirst]), x.cc.emit.code, x.cc.run && [x.cc.run.code, first166(x.cc.run) === x.treeFirst]])));

  // ---- v166.22:ming build --target native 对新形态 parity ----
  const fNatFull166 = w166('nat_full166.ming', [
    'fn joinAll(xs: Vec[str], sep: str) -> str { return xs.join(sep); }',
    'fn main() with io {',
    '    let mut xs: Vec[str] = ["a", "b"];',
    '    xs[1] = "B";',
    '    let first = xs.get(0).unwrap_or("d");',
    '    xs.push("c");',
    '    let last = xs.pop().unwrap_or("e");',
    '    let mut acc = "";',
    '    for s in xs { acc = acc + s; }',
    '    print(joinAll(xs, "-") + ":" + first + ":" + last + ":" + acc);',
    '}',
  ]);
  const natFullTree166 = runMing(['run', fNatFull166, '--tree']);
  const outNatFull166 = path.join(D166, 'nat_full166-out');
  const natFullBuild166 = runMing(['build', '--target', 'native', fNatFull166, '--out', outNatFull166]);
  const natFullC166 = path.join(outNatFull166, 'nat_full166.c');
  const natFullExe166 = path.join(outNatFull166, 'nat_full166' + exeSuf166);
  const natFullCsrc166 = fs.existsSync(natFullC166) ? fs.readFileSync(natFullC166, 'utf8') : '';
  let natFullRun166 = null;
  if (det166 && fs.existsSync(natFullExe166)) {
    const rr = spawnSync(natFullExe166, [], { encoding: 'utf8', timeout: 60000 });
    natFullRun166 = { code: rr.status, stdout: rr.stdout ?? '', stderr: rr.stderr ?? '' };
  }
  check('v166.22:ming build --target native 对 Vec[str] 完整形态 parity:tree 输出 a-B:a:c:aB;有 gcc 时 native 构建 exit 0、stderr 空、生成 .c/.exe、C 源含 ming_vecs_set/get_opt/pop 且无 fs 符号、exe exit 0 stdout 与 tree 逐字一致(无 gcc 优雅跳过)',
    natFullTree166.code === 0 && natFullTree166.stdout === 'a-B:a:c:aB\n'
      && (!det166 || (natFullBuild166.code === 0 && natFullBuild166.stderr === ''
        && natFullBuild166.stdout.includes('native 目标构建通过')
        && fs.existsSync(natFullC166) && fs.existsSync(natFullExe166)
        && natFullCsrc166.includes('ming_vecs_set') && natFullCsrc166.includes('ming_vecs_get_opt') && natFullCsrc166.includes('ming_vecs_pop')
        && !natFullCsrc166.includes('ming_fs_list_dir')
        && natFullRun166 && natFullRun166.code === 0 && natFullRun166.stdout === natFullTree166.stdout && natFullRun166.stderr === '')),
    JSON.stringify({ det: !!det166, tree: natFullTree166.stdout, build: [natFullBuild166.code, natFullBuild166.stdout.slice(0, 100), natFullBuild166.stderr.slice(0, 120)], run: natFullRun166 && { code: natFullRun166.code, out: natFullRun166.stdout, err: natFullRun166.stderr.slice(0, 80) } }));

  // ===================== P4-A1b(2026-12-29,未发布):C 静态子集 str 方法 + for-in 调用表达式(bench #4 词频通路) =====================
  // ---- v166.23:split(非空字面量)/chars/to_upper/to_lower(ASCII 字面量)+ 按需发射门 ----
  const fStrM166 = w166('strm166.ming', [
    'fn main() with io {',
    '    print("a,,b,".split(",").join("|"));',
    '    let e: Vec[str] = "".split(",");',
    '    print(str(e.len()) + ":[" + e.join("|") + "]");',
    '    print("aaa".split("aa").join("/"));',
    '    print("héllo 世界 😀 x".split(" ").join("/"));',
    '    print("a··b·".split("·").join("|"));',
    '    print("x😀y😀".split("😀").join("|"));',
    '    let nuls = "a\\0b\\0".split("\\0");',
    '    print(str(nuls.len()) + ":" + str(nuls[0].byte_len()) + ":" + str(nuls[1].byte_len()) + ":" + str(nuls[2].byte_len()));',
    '    let cs = "héllo 世界 😀".chars();',
    '    print(str(cs.len()) + ":" + cs.join("|"));',
    '    let ec = "".chars();',
    '    print(str(ec.len()));',
    '    print("aBc-123".to_upper() + ":" + "aBc-123".to_lower());',
    '    print("MiXeD\\tEnd".to_lower() + ":" + "MiXeD\\tEnd".to_upper());',
    '    let mut ans = "";',
    '    for c in "hé😀".chars() { ans += c + "."; }',
    '    print(ans);',
    '    let mut ws = "";',
    '    for w in "p  q".split(" ") { ws += "[" + w + "]"; }',
    '    print(ws);',
    '}',
  ]);
  const wantStrM166 = [
    'a||b|',
    '1:[]',
    '/a',
    'héllo/世界/😀/x',
    'a||b|',
    'x|y|',
    '3:1:1:0',
    '10:h|é|l|l|o| |世|界| |😀',
    '0',
    'ABC-123:abc-123',
    'mixed\tend:MIXED\tEND',
    'h.é.😀.',
    '[p][][q]',
  ].join('\n') + '\n';
  const strMRuns166 = runs3_166(fStrM166);
  const strMCc166 = ccRun166(fStrM166, 'strm166', 'out-strm');
  const fGateStr166 = w166('gate_str166.ming', ['fn main() with io {', '    print("plain");', '}']);
  const gateStrCc166 = ccRun166(fGateStr166, 'gate_str166', 'out-gate-str');
  const strMCsrcOk166 = strMCc166.emit.code === 0
    && ['ming_str_split', 'ming_str_chars_vec', 'ming_vecs_push'].every((h) => strMCc166.csrc.includes(h))
    && !strMCc166.csrc.includes('ming_str_parse_i64')
    && gateStrCc166.emit.code === 0
    && ['ming_str_split', 'ming_str_chars_vec', 'ming_str_parse_i64', 'ming_str_parse_msg'].every((h) => !gateStrCc166.csrc.includes(h));
  check('v166.23:str.split(非空字符串字面量)/chars/to_upper/to_lower(全 ASCII 字面量)进入 C 子集——split 空字符串返 [""]/首尾与连续分隔符保留空段/重叠消耗/多字符 UTF-8 与 emoji 分隔符/NUL 字节分隔符(byte_len 逐段正确);chars 按 UTF-8 码点切分(空串零元素/中文/emoji 单元素);to_upper/to_lower ASCII 字面量逐字一致;for-in 调用表达式遍历 split/chars;cc --emit-c 按需发射 ming_str_split/ming_str_chars_vec 且不发射 parse 助手,无关程序 C 源不含新助手(有 gcc 编译运行 stdout 与 tree/--no-wasm/默认逐字一致;无 gcc 跳过)',
    same3_166(strMRuns166, wantStrM166) && strMCsrcOk166
      && (!det166 || (strMCc166.built?.code === 0 && strMCc166.run?.code === 0 && strMCc166.run.stdout === wantStrM166 && strMCc166.run.stderr === '')),
    JSON.stringify({ runs: fmt3_166(strMRuns166), emit: [strMCc166.emit.code, strMCc166.emit.stderr.slice(0, 140)], csrcOk: strMCsrcOk166, run: strMCc166.run && { code: strMCc166.run.code, out: strMCc166.run.stdout.slice(0, 160), err: strMCc166.run.stderr.slice(0, 120) } }));

  // ---- v166.24:parse_i64(Result[i64,str] 载体/trim/BigInt 范围/错误文案逐字) ----
  const fParse166 = w166('parse166.ming', [
    'fn main() with io {',
    '    let r1 = "42".parse_i64();',
    '    print(str(r1.is_ok()) + ":" + str(r1.unwrap()));',
    '    let r2 = "  -17  ".parse_i64();',
    '    print(str(r2.is_ok()) + ":" + str(r2.unwrap()));',
    '    print(str("+0007".parse_i64().unwrap()));',
    '    print(str("-9223372036854775808".parse_i64().unwrap()));',
    '    print(str("9223372036854775807".parse_i64().unwrap()));',
    '    print(str("+9223372036854775807".parse_i64().unwrap()));',
    '    print(str("-0".parse_i64().unwrap()));',
    '    let big = "9223372036854775808".parse_i64();',
    '    print(str(big.is_ok()) + ":" + big.unwrap_err());',
    '    let small = "-9223372036854775809".parse_i64();',
    '    print(str(small.is_ok()) + ":" + small.unwrap_err());',
    '    let bad = "abc".parse_i64();',
    '    print(str(bad.is_ok()) + ":" + bad.unwrap_err());',
    '    print("".parse_i64().unwrap_err());',
    '    print("+".parse_i64().unwrap_err());',
    '    print("1 2".parse_i64().unwrap_err());',
    '    print("  abc  ".parse_i64().unwrap_err());',
    '    print(str("12".parse_i64().unwrap_or(0)) + ":" + str("x".parse_i64().unwrap_or(-1)));',
    '    print(str(" \\t\\n\\u{3000}\\u{00A0} 123 \\u{2028}".parse_i64().unwrap()));',
    '    print(str("00000000000000000000000000000000000042".parse_i64().unwrap()));',
    '    let e = bad;',
    '    print(str(e.is_err()) + ":" + str(r1.is_err()));',
    '}',
  ]);
  const wantParse166 = [
    'true:42',
    'true:-17',
    '7',
    '-9223372036854775808',
    '9223372036854775807',
    '9223372036854775807',
    '0',
    'false:超出 i64 范围: 9223372036854775808',
    'false:超出 i64 范围: -9223372036854775809',
    'false:不是有效的整数: "abc"',
    '不是有效的整数: ""',
    '不是有效的整数: "+"',
    '不是有效的整数: "1 2"',
    '不是有效的整数: "abc"',
    '12:-1',
    '123',
    '42',
    'true:false',
  ].join('\n') + '\n';
  const parseRuns166 = runs3_166(fParse166);
  const parseCc166 = ccRun166(fParse166, 'parse166', 'out-parse');
  const parseCsrcOk166 = parseCc166.emit.code === 0
    && ['ming_str_parse_i64', 'ming_str_parse_msg', 'ming_str_parse_trim'].every((h) => parseCc166.csrc.includes(h))
    && !parseCc166.csrc.includes('ming_str_split') && !parseCc166.csrc.includes('ming_str_chars_vec');
  check('v166.24:str.parse_i64 进入 C 子集——JS trim(含 U+3000/U+00A0/U+2028)+可选符号+全 ASCII 数字+BigInt i64 边界(允许 min、拒绝 2^63/-2^63-1 且错误文案含 trim 后原文)+非法/t 空/单符号/内空白逐字错误;Result[i64,str] 复用 ming_res 载体,is_ok/is_err/unwrap/unwrap_err/unwrap_or 全可用;树/--no-wasm/默认逐字一致;cc --emit-c 按需发射 parse 助手且不含 split/chars 助手,有 gcc 运行输出逐字一致(无 gcc 跳过)',
    same3_166(parseRuns166, wantParse166) && parseCsrcOk166
      && (!det166 || (parseCc166.built?.code === 0 && parseCc166.run?.code === 0 && parseCc166.run.stdout === wantParse166 && parseCc166.run.stderr === '')),
    JSON.stringify({ runs: fmt3_166(parseRuns166), emit: [parseCc166.emit.code, parseCc166.emit.stderr.slice(0, 140)], csrcOk: parseCsrcOk166, run: parseCc166.run && { code: parseCc166.run.code, out: parseCc166.run.stdout.slice(0, 200), err: parseCc166.run.stderr.slice(0, 120) } }));

  // ---- v166.25:for-in 调用表达式(临时局部求值一次;Vec[str]/str/Vec[i64]/Map[str,i64] 调用源) ----
  const fForCall166 = w166('forcall166.ming', [
    'fn words(s: str) -> Vec[str] { return s.split(" "); }',
    'fn chars_of(s: str) -> Vec[str] { return s.chars(); }',
    'fn text_of(s: str) -> str { return s.trim(); }',
    'fn nums() -> Vec[i64] { return [1, 2, 3]; }',
    'fn mkmap() -> Map[str, i64] {',
    '    let mut m: Map[str, i64] = [:];',
    '    m.set("a", 1);',
    '    m.set("b", 2);',
    '    return m;',
    '}',
    'fn main() with io {',
    '    let mut out = "";',
    '    for w in words("p q r") { out += w; }',
    '    print(out);',
    '    let mut cs = "";',
    '    for c in chars_of("aé😀") { cs += c + "|"; }',
    '    print(cs);',
    '    let mut ts = "";',
    '    for c in text_of("  hi  ") { ts += c; }',
    '    print(ts);',
    '    let mut n = 0;',
    '    for x in nums() { n += x; }',
    '    print(str(n));',
    '    let mut kv = "";',
    '    for (k, v) in mkmap() { kv += k + "=" + str(v) + ";"; }',
    '    print(kv);',
    '    let mut t = "a b c";',
    '    let mut res = "";',
    '    for w in t.split(" ") {',
    '        res += w;',
    '        t = "zz";',
    '    }',
    '    print(res + ":" + t);',
    '    let mut n2 = 0;',
    '    for c in "abc".to_upper() { n2 += 1; }',
    '    print(str(n2));',
    '}',
  ]);
  const wantForCall166 = 'pqr\na|é|😀|\nhi\n6\na=1;b=2;\nabc:zz\n3\n';
  const forCallRuns166 = runs3_166(fForCall166);
  const forCallCc166 = ccRun166(fForCall166, 'forcall166', 'out-forcall');
  const forCallCsrcOk166 = forCallCc166.emit.code === 0
    && forCallCc166.csrc.includes('ming_str_split') && forCallCc166.csrc.includes('ming_str_chars_vec')
    && /ming_vecs __t\d+ = ming_str_split/.test(forCallCc166.csrc)
    && !forCallCc166.csrc.includes('for 迭代 Call');
  check('v166.25:for-in <call expr> 经临时局部求值一次进入 C 子集——函数调用返回 Vec[str]/str/Vec[i64]/Map[str,i64] 均可迭代,split/chars/to_upper 内联调用接收者;循环体改写来源变量 t 不影响已求值 iterable(abc:zz);Map for-in 元组模式仍按插入序;cc --emit-c 退出 0 且 split 结果物化到临时局部,有 gcc 编译运行 stdout 与 tree/--no-wasm/默认逐字一致(无 gcc 跳过)',
    same3_166(forCallRuns166, wantForCall166) && forCallCsrcOk166
      && (!det166 || (forCallCc166.built?.code === 0 && forCallCc166.run?.code === 0 && forCallCc166.run.stdout === wantForCall166 && forCallCc166.run.stderr === '')),
    JSON.stringify({ runs: fmt3_166(forCallRuns166), emit: [forCallCc166.emit.code, forCallCc166.emit.stderr.slice(0, 140)], csrcOk: forCallCsrcOk166, run: forCallCc166.run && { code: forCallCc166.run.code, out: forCallCc166.run.stdout, err: forCallCc166.run.stderr.slice(0, 120) } }));

  // ---- v166.26:parse_i64 panic 首行 parity(Err unwrap / Ok unwrap_err) ----
  const parsePanicCases166 = [
    ['p_unwrap_err', ['fn main() with io {', '    print(str("x".parse_i64().unwrap()));', '}'], 'M4006[unwrap-failed]: 对 Err(不是有效的整数: "x") 调用 unwrap()'],
    ['p_unwrap_err_ok', ['fn main() with io {', '    print("12".parse_i64().unwrap_err());', '}'], 'M4006[unwrap-failed]: 对 Ok(12) 调用 unwrap_err()'],
  ];
  const parsePanicRes166 = parsePanicCases166.map(([name, lines, msg]) => {
    const f = w166(name + '.ming', lines);
    const runs = runs3_166(f);
    const cc = ccRun166(f, name, 'out-' + name);
    const treeFirst = first166(runs[0]);
    const ok = runs.every((r) => r.code === 101 && first166(r) === treeFirst && treeFirst.includes(msg))
      && cc.emit.code === 0
      && (!det166 || (cc.built?.code === 0 && cc.run?.code === 101 && first166(cc.run) === treeFirst));
    return { name, runs, cc, treeFirst, ok };
  });
  check('v166.26:parse_i64 Result panic 首行 parity——Err unwrap M4006 对 Err(不是有效的整数: "x") 调用 unwrap()、Ok unwrap_err M4006 对 Ok(12) 调用 unwrap_err();tree/--no-wasm/默认 exit 101 且首行逐字相等(含 file:line:col);cc --emit-c exit 0,有 gcc 编译运行 exit 101 且首行 == tree 首行(无 gcc 跳过)',
    parsePanicRes166.every((x) => x.ok),
    JSON.stringify(parsePanicRes166.map((x) => [x.name, x.treeFirst, x.runs.map((r) => [r.code, first166(r) === x.treeFirst]), x.cc.emit.code, x.cc.run && [x.cc.run.code, first166(x.cc.run) === x.treeFirst]])));

  // ---- v166.27:bench #4 词频通路(split + for-in 调用 + Map + Option[i64])cc/native parity ----
  const fB4_166 = w166('bench4_166.ming', [
    'fn count_words(text: str) -> Map[str, i64] {',
    '    let mut counts: Map[str, i64] = [:];',
    '    for word in text.split(" ") {',
    '        if word == "" { continue; }',
    '        counts.set(word, counts.get(word).unwrap_or(0) + 1);',
    '    }',
    '    counts',
    '}',
    'fn main() with io {',
    '    let mut text = "";',
    '    let mut i = 0;',
    '    while i < 2000 {',
    '        text += "the quick brown fox jumps over the lazy dog ";',
    '        i += 1;',
    '    }',
    '    let c = count_words(text);',
    '    print(str(c.get("fox").unwrap_or(0)));',
    '}',
  ]);
  const b4Runs166 = runs3_166(fB4_166);
  const b4Cc166 = ccRun166(fB4_166, 'bench4_166', 'out-b4');
  const b4CsrcOk166 = b4Cc166.emit.code === 0
    && ['ming_str_split', 'ming_map_set', 'ming_map_get', 'ming_map_copy'].every((h) => b4Cc166.csrc.includes(h))
    && !b4Cc166.csrc.includes('ming_fs_list_dir') && !b4Cc166.csrc.includes('ming_str_parse_i64');
  const b4NatOut166 = path.join(D166, 'b4nat-out');
  const b4NatBuild166 = det166 ? runMing(['build', '--target', 'native', fB4_166, '--out', b4NatOut166]) : null;
  const b4NatC166 = path.join(b4NatOut166, 'bench4_166.c');
  const b4NatExe166 = path.join(b4NatOut166, 'bench4_166' + exeSuf166);
  const b4NatCsrc166 = fs.existsSync(b4NatC166) ? fs.readFileSync(b4NatC166, 'utf8') : '';
  let b4NatRun166 = null;
  if (det166 && fs.existsSync(b4NatExe166)) {
    const rr = spawnSync(b4NatExe166, [], { encoding: 'utf8', timeout: 60000 });
    b4NatRun166 = { code: rr.status, stdout: rr.stdout ?? '', stderr: rr.stderr ?? '' };
  }
  check('v166.27:bench #4 词频路径(bench 形态 count_words:split(" ")+for-in 调用+Map.set/get+Option[i64].unwrap_or)进入 C 子集——tree/--no-wasm/默认输出 2000 逐字一致;cc --emit-c exit 0 且发射 ming_str_split/Map 运行时且无 fs/parse 助手,有 gcc 编译运行 stdout 逐字一致;ming build --target native 构建 exit 0 stderr 空、生成 .c/.exe、exe 输出与 tree 逐字一致(无 gcc 优雅跳过)',
    same3_166(b4Runs166, '2000\n') && b4CsrcOk166
      && (!det166 || (b4Cc166.built?.code === 0 && b4Cc166.run?.code === 0 && b4Cc166.run.stdout === '2000\n' && b4Cc166.run.stderr === ''
        && b4NatBuild166.code === 0 && b4NatBuild166.stderr === '' && b4NatBuild166.stdout.includes('native 目标构建通过')
        && fs.existsSync(b4NatC166) && fs.existsSync(b4NatExe166) && b4NatCsrc166.includes('ming_str_split')
        && b4NatRun166 && b4NatRun166.code === 0 && b4NatRun166.stdout === '2000\n' && b4NatRun166.stderr === '')),
    JSON.stringify({ runs: fmt3_166(b4Runs166), emit: [b4Cc166.emit.code, b4Cc166.emit.stderr.slice(0, 140)], csrcOk: b4CsrcOk166, run: b4Cc166.run && { code: b4Cc166.run.code, out: b4Cc166.run.stdout, err: b4Cc166.run.stderr.slice(0, 120) }, nat: det166 ? { build: [b4NatBuild166.code, b4NatBuild166.stdout.slice(0, 100), b4NatBuild166.stderr.slice(0, 120)], run: b4NatRun166 && { code: b4NatRun166.code, out: b4NatRun166.stdout, err: b4NatRun166.stderr.slice(0, 80) } } : null }));

  // ---- v166.28:P4-A1b 仍具名 fail-closed(split 空/动态分隔符、to_upper/to_lower 非 ASCII/非字面量、parse_f64) ----
  const splitMsg166 = 'C1 不支持该程序形态:str.split(C 面仅支持非空字符串字面量分隔符;空分隔符/动态分隔符登记后续批,避免 JS UTF-16/UTF-8 口径分歧)';
  const upperMsg166 = 'C1 不支持该程序形态:str.to_upper(C 面仅支持全 ASCII 字符串字面量接收者;Unicode 全量大小写映射未内置,登记后续批)';
  const lowerMsg166 = 'C1 不支持该程序形态:str.to_lower(C 面仅支持全 ASCII 字符串字面量接收者;Unicode 全量大小写映射未内置,登记后续批)';
  const pf64Msg166 = 'C1 不支持该程序形态:str.parse_f64(C 面未实现;C 面 Result[f64,str] 载体与 JS Number 全语法登记后续批)';
  const negA1b166 = [
    ['split_empty', ['let s = "a";', 'let p = s.split("");', 'print(str(p.len()));'], splitMsg166],
    ['split_dyn', ['let s = "a,b";', 'let d = ",";', 'let p = s.split(d);', 'print(p[0]);'], splitMsg166],
    ['upper_var', ['let s = "abc";', 'print(s.to_upper());'], upperMsg166],
    ['upper_uni', ['print("é".to_upper());'], upperMsg166],
    ['lower_var', ['let s = "AB";', 'print(s.to_lower());'], lowerMsg166],
    ['lower_uni', ['print("É".to_lower());'], lowerMsg166],
    ['parse_f64', ['let r = "1.5".parse_f64();', 'print(str(r.is_ok()));'], pf64Msg166],
    ['parse_f64_outer', ['let b = "1.5".parse_f64().is_ok();', 'print(str(b));'], pf64Msg166],
    ['str_bytes_still', ['let b = "ab".bytes();', 'print(str(b.len()));'], 'C1 不支持该程序形态:'],
  ];
  const negA1bRes166 = negA1b166.map(([name, lines, msg]) => {
    const f = w166('nega1b_' + name + '.ming', ['fn main() with io {', ...lines.map((l) => '    ' + l), '}']);
    const ck = runMing(['check', f, '--json']);
    const em = runMing(['cc', f, '--emit-c', '--out', path.join(D166, 'out-nega1b-' + name)]);
    return { name, msg, ck, em, exists: fs.existsSync(path.join(D166, 'out-nega1b-' + name)) };
  });
  check('v166.28:P4-A1b 边界仍具名 fail-closed(不静默错译/不写盘):split 空字面量分隔符与动态分隔符 → 具名 C1(JS UTF-16/UTF-8 口径);to_upper/to_lower 非字面量接收者与非 ASCII 字面量 → 具名 C1(Unicode 全量映射未内置);parse_f64(直接绑定与链式 .is_ok())→ 具名 C1(Result[f64,str]/JS Number 全语法未实现);既有未入方法 str.bytes 仍 C1 拒绝;以上 checker exit 0、cc --emit-c exit 1、stderr 含期望消息、stdout 空、不产生输出目录',
    negA1bRes166.every((x) => x.ck.code === 0 && x.em.code === 1 && x.em.stdout === '' && x.em.stderr.includes(x.msg) && !x.exists),
    JSON.stringify(negA1bRes166.map((x) => [x.name, x.ck.code, x.em.code, x.em.stdout, x.em.stderr.slice(0, 140), x.exists])));
}
