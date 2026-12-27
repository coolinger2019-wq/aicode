// ===================== 165. P2-4a:Map.add/remove(Set-on-Map 便利 mut 方法) =====================
secBegin('165');
// 覆盖(独立 mkdtemp + 一次性 CLI 子进程 + 进程内导入 checker;无端口/无监听 → 分组见 manifest group 1):
//   v165.1 Set-on-Map 核心语义:Map[str,bool] 的 add/remove(重复 add 无操作、remove 缺键无操作、
//          删除后重加移入插入序末尾、已存在 false 上 add 不改值、has/len/is_empty/debug/keys/values/
//          items/for-in);tree/VM(默认)/--no-wasm 三腿逐字一致。
//   v165.2 值语义/深拷贝:赋值副本隔离、mut 形参只改形参副本(调用方 Map 不变)、clone 独立。
//   v165.3 mut 接收者要求:非 mut Map 上 add/remove → 既有 M3004 逐字(消息/hint/行列)。
//   v165.4 值类型限制与诊断复用:非 Map[K,bool](Map[str,i64]/Map[str,str])→ 既有 M3008 逐字;
//          键类型不符 M3002、arity 错 M3005(逐条精确);不新增 M 码。
//   v165.5 R2 整数/浮点/布尔键:Map[i64,bool]/Map[u8,bool]/Map[bool,bool]/Map[f64,bool] 的
//          add/remove 与键显示/插入序/删除后重加;三腿逐字。
//   v165.6 计费:--mem-report 仅新键 add 计 1(调用点 span;重复 add/remove 不计),VM/tree 一致;
//          --max-alloc 1 在第二个新键 add 处 M4011(逐字/位置),--max-alloc 2 通过(remove 计 0)。
//   v165.7 引擎状态:--strict-wasm 下 Map[str,bool] 不资格 → wasm_status:"none" exit 0 输出一致;
//          ming cc --emit-c 既有 C1 fail-closed(exit 1、stderr 含 C1 不支持、stdout 空)。
//   v165.8 登记与无碰撞:MUT_METHODS 含 add/remove、METHOD_NAMES.map 登记、Vec 不获 add;
//          用户 trait 方法 add(非 mut self)不受按名 MUT_METHODS 影响(三腿输出一致)。
//   v165.9 Vec 回归:Vec.remove 仍 mut(非 mut → M3004)且正常移除;Vec.add 仍 M3015(未泄漏)。

{
  const d165 = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-v165-'));
  const w165 = (name, lines) => {
    const p = path.join(d165, name);
    fs.writeFileSync(p, lines.join('\n') + '\n', 'utf8');
    return p;
  };
  const runs3_165 = (p) => [
    runMing(['run', p]),
    runMing(['run', p, '--tree']),
    runMing(['run', p, '--no-wasm']),
  ];
  const same3_165 = (runs, want) => runs.every((r) => r.code === 0 && r.stdout === want && r.stderr === '');
  const fmt3_165 = (runs) => runs.map((r, i) => `${['默认', 'tree', 'nowasm'][i]}:${r.code}:${JSON.stringify(r.stdout)}${r.stderr ? ' err=' + JSON.stringify(r.stderr.slice(0, 160)) : ''}`).join(' | ');
  const parseJ165 = (s) => { try { return JSON.parse(s); } catch { return null; } };
  const site165 = (rep, line, col) => (rep?.sites ?? []).find((s) => s.line === line && s.col === col);

  // ---- v165.1 Set-on-Map 核心语义(重复 add/缺键 remove/插入序/显示/迭代)----
  const fCore165 = w165('core.ming', [
    'fn main() with io {',
    '    let mut s: Map[str, bool] = [:];',
    '    print(str(s.is_empty()) + "," + str(s.len()));',
    '    s.add("b");',
    '    s.add("a");',
    '    s.add("b");',
    '    print(str(debug(s)) + "|" + str(s.len()) + "|" + str(s.has("a")) + "|" + str(s.has("z")) + "|" + str(s.is_empty()));',
    '    s.remove("z");',
    '    print(str(debug(s)) + "|" + str(s.len()));',
    '    s.remove("b");',
    '    print(str(debug(s)) + "|" + str(s.has("b")) + "|" + str(s.len()));',
    '    s.add("b");',
    '    print(str(debug(s)) + "|" + str(debug(s.keys())) + "|" + str(debug(s.values())) + "|" + str(debug(s.items())));',
    '    s.set("f", false);',
    '    s.add("f");',
    '    print(str(debug(s)));',
    '    let mut out = "";',
    '    for (k, v) in s { out = out + k + "=" + str(v) + ";"; }',
    '    print(out);',
    '}',
  ]);
  const wantCore165 = [
    'true,0',
    '{"b": true, "a": true}|2|true|false|false',
    '{"b": true, "a": true}|2',
    '{"a": true}|false|1',
    '{"a": true, "b": true}|["a", "b"]|[true, true]|[("a", true), ("b", true)]',
    '{"a": true, "b": true, "f": false}',
    'a=true;b=true;f=false;',
  ].join('\n') + '\n';
  const coreRuns165 = runs3_165(fCore165);
  check('v165.1:Set-on-Map 核心语义(默认/tree/--no-wasm 三腿逐字):Map[str,bool] add/remove——重复 add 无操作(len 2)、remove 缺键无操作、删后重加移入插入序末尾、已存在 false 上 add 不改值(保持 false)、has/len/is_empty/debug/keys/values/items/for-in 正确',
    same3_165(coreRuns165, wantCore165), fmt3_165(coreRuns165));

  // ---- v165.2 值语义/深拷贝(mut 形参只改副本)----
  const fVal165 = w165('val.ming', [
    'fn mutate(mut m: Map[str, bool]) -> i64 {',
    '    m.add("fn");',
    '    m.remove("orig");',
    '    return m.len();',
    '}',
    'fn main() with io {',
    '    let mut s: Map[str, bool] = [:];',
    '    s.add("orig");',
    '    s.add("keep");',
    '    let mut copy = s;',
    '    copy.add("copyonly");',
    '    print(str(debug(s)) + "|" + str(debug(copy)));',
    '    let n = mutate(copy);',
    '    print(str(n) + "|" + str(debug(copy)) + "|" + str(debug(s)));',
    '    let n2 = mutate(s);',
    '    print(str(n2) + "|" + str(debug(s)));',
    '    let cl = s.clone();',
    '    print(str(debug(cl)));',
    '}',
  ]);
  const wantVal165 = [
    '{"orig": true, "keep": true}|{"orig": true, "keep": true, "copyonly": true}',
    '3|{"orig": true, "keep": true, "copyonly": true}|{"orig": true, "keep": true}',
    '2|{"orig": true, "keep": true}',
    '{"orig": true, "keep": true}',
  ].join('\n') + '\n';
  const valRuns165 = runs3_165(fVal165);
  check('v165.2:值语义/深拷贝:赋值副本 copy.add 不写穿 s;mut 形参函数内 add/remove 只改形参副本(copy 与 s 调用后均不变、返回副本 len 3/2);clone 各自独立;三腿逐字一致',
    same3_165(valRuns165, wantVal165), fmt3_165(valRuns165));

  // ---- v165.3 非 mut 接收者拒绝(M3004 逐字)----
  const fMut165 = w165('nonmut.ming', [
    'fn main() with io {',
    '    let m: Map[str, bool] = [:];',
    '    m.add("a");',
    '    m.remove("a");',
    '}',
  ]);
  const mutR165 = runMing(['check', fMut165, '--json']);
  const mutJ165 = parseJ165(mutR165.stdout);
  const mutD165 = mutJ165?.diagnostics ?? [];
  const mutOk165 = mutR165.code === 1 && mutJ165?.ok === false && mutD165.length === 2
    && mutD165[0].code === 'M3004' && mutD165[0].name === 'assignment-to-immutable'
    && mutD165[0].message === '.add() 会修改接收者,"m" 不是 mut' && mutD165[0].line === 3 && mutD165[0].col === 6
    && mutD165[0].hint === '声明时写 let mut m = ...'
    && mutD165[1].code === 'M3004' && mutD165[1].name === 'assignment-to-immutable'
    && mutD165[1].message === '.remove() 会修改接收者,"m" 不是 mut' && mutD165[1].line === 4 && mutD165[1].col === 6
    && mutD165[1].hint === '声明时写 let mut m = ...';
  check('v165.3:mut 接收者要求:非 mut Map[str,bool] 上 add/remove → 既有 M3004[assignment-to-immutable] exit 1,恰 2 条且消息逐字 .add()/.remove() 会修改接收者,"m" 不是 mut,位置 3:6/4:6,hint 既有 let mut m',
    mutOk165, `code=${mutR165.code} json=${JSON.stringify(mutJ165?.diagnostics?.map((d) => [d.code, d.message, d.line, d.col, d.hint]))}`);

  // ---- v165.4 非 bool 值 Map 拒绝(M3008)+ 实参类型/arity(M3002/M3005)----
  const fNonBool165 = w165('nonbool.ming', [
    'fn main() with io {',
    '    let mut a: Map[str, i64] = [:];',
    '    a.add("k");',
    '    a.remove("k");',
    '    let mut b: Map[str, str] = [:];',
    '    b.add("k");',
    '}',
  ]);
  const nbR165 = runMing(['check', fNonBool165, '--json']);
  const nbJ165 = parseJ165(nbR165.stdout);
  const nbD165 = nbJ165?.diagnostics ?? [];
  const nbOk165 = nbR165.code === 1 && nbJ165?.ok === false && nbD165.length === 3
    && nbD165[0].code === 'M3008' && nbD165[0].message === '.add() 只支持 Map[K, bool](值类型必须为 bool);其他值类型不支持' && nbD165[0].line === 3
    && nbD165[1].code === 'M3008' && nbD165[1].message === '.remove() 只支持 Map[K, bool](值类型必须为 bool);其他值类型不支持' && nbD165[1].line === 4
    && nbD165[2].code === 'M3008' && nbD165[2].message === '.add() 只支持 Map[K, bool](值类型必须为 bool);其他值类型不支持' && nbD165[2].line === 6;
  const fArg165 = w165('args.ming', [
    'fn main() with io {',
    '    let mut m: Map[str, bool] = [:];',
    '    m.add(1);',
    '    m.remove(1);',
    '    m.add();',
    '    m.add("a", "b");',
    '    m.remove("a", "b");',
    '}',
  ]);
  const argR165 = runMing(['check', fArg165, '--json']);
  const argJ165 = parseJ165(argR165.stdout);
  const argD165 = argJ165?.diagnostics ?? [];
  const argSig165 = argD165.map((d) => `${d.code}:${d.line}:${d.message}`).join('|');
  const argOk165 = argR165.code === 1 && argJ165?.ok === false && argD165.length === 5
    && argSig165 === [
      'M3002:3:map 键类型是 str,实际 i64',
      'M3002:4:map 键类型是 str,实际 i64',
      'M3005:5:.add() 需要 1 个参数,得到 0',
      'M3005:6:.add() 需要 1 个参数,得到 2',
      'M3005:7:.remove() 需要 1 个参数,得到 2',
    ].join('|');
  check('v165.4:非 Map[K,bool] 拒绝(M3008 逐字:Map[str,i64] add/remove + Map[str,str] add;无新 M 码);键类型不符 M3002(map 键类型是 str,实际 i64)×2;arity 错 M3005(.add() 1 参 0/2、.remove() 1 参 2)逐条精确',
    nbOk165 && argOk165,
    `nonbool=${JSON.stringify(nbD165.map((d) => [d.code, d.line, d.message]))} | args=${JSON.stringify(argSig165)}`);

  // ---- v165.5 R2 整数/窄整数/布尔/浮点键 ----
  const fKeys165 = w165('keys.ming', [
    'fn main() with io {',
    '    let mut s: Map[i64, bool] = [:];',
    '    s.add(1); s.add(200); s.add(1);',
    '    print(str(debug(s)) + "|" + str(debug(s.keys())) + "|" + str(s.len()));',
    '    s.remove(1); s.remove(999);',
    '    print(str(debug(s)) + "|" + str(s.has(200)) + "|" + str(s.has(1)));',
    '    s.add(1);',
    '    print(str(debug(s)));',
    '    let mut u: Map[u8, bool] = [:];',
    '    u.add(1u8); u.add(200u8); u.remove(1u8);',
    '    print(str(debug(u)) + "|" + str(debug(u.keys())));',
    '    let mut b: Map[bool, bool] = [:];',
    '    b.add(true); b.add(false); b.add(true);',
    '    print(str(debug(b)) + "|" + str(debug(b.keys())));',
    '    b.remove(false);',
    '    print(str(debug(b)));',
    '    let mut f: Map[f64, bool] = [:];',
    '    f.add(1.0); f.add(1.5); f.add(1.0);',
    '    print(str(debug(f)) + "|" + str(debug(f.keys())));',
    '    f.remove(1.0);',
    '    print(str(debug(f)));',
    '}',
  ]);
  const wantKeys165 = [
    '{1: true, 200: true}|[1, 200]|2',
    '{200: true}|true|false',
    '{200: true, 1: true}',
    '{200: true}|[200]',
    '{true: true, false: true}|[true, false]',
    '{true: true}',
    '{1.0: true, 1.5: true}|[1.0, 1.5]',
    '{1.5: true}',
  ].join('\n') + '\n';
  const keysRuns165 = runs3_165(fKeys165);
  check('v165.5:R2 键类型交互:Map[i64,bool] add/remove 保整数显示与插入序(删 1 后重加为 {200: true, 1: true})、Map[u8,bool] 窄整数键显示/移除、Map[bool,bool] true/false 键、Map[f64,bool] 整值键仍 1.0 显示;三腿逐字一致',
    same3_165(keysRuns165, wantKeys165), fmt3_165(keysRuns165));

  // ---- v165.6 计费:--mem-report 新键 add 计 1(重复 add/remove 0)+ --max-alloc 边界 ----
  const fMem165 = w165('mem.ming', [
    'fn main() with io {',
    '    let mut s: Map[str, bool] = [:];',
    '    s.add("a");',
    '    s.add("a");',
    '    s.add("b");',
    '    s.remove("a");',
    '    s.remove("zz");',
    '    print(str(s.len()));',
    '}',
  ]);
  const memRuns165 = [
    runMing(['run', fMem165, '--mem-report', '--json']),
    runMing(['run', fMem165, '--mem-report', '--json', '--tree']),
  ];
  const memOk165 = memRuns165.every((r) => {
    const env = parseJ165(r.stdout), rep = parseJ165(r.stderr);
    if (r.code !== 0 || !env || env.ok !== true || env.stdout !== '1\n' || !rep) return false;
    const s3 = site165(rep, 3, 10), s5 = site165(rep, 5, 10);
    return rep.total === 2 && rep.events === 2 && rep.total_sites === 2 && rep.peak === 2
      && rep.sites.length === 2
      && !!s3 && s3.alloc === 1 && s3.count === 1 && s3.max_single === 1
      && !!s5 && s5.alloc === 1 && s5.count === 1 && s5.max_single === 1
      && !rep.sites.some((s) => s.line === 4 || s.line === 6 || s.line === 7);
  });
  const lim1Runs165 = [
    runMing(['run', fMem165, '--max-alloc', '1', '--json']),
    runMing(['run', fMem165, '--max-alloc', '1', '--json', '--tree']),
  ];
  const lim1Ok165 = lim1Runs165.every((r) => {
    const env = parseJ165(r.stdout), d = env?.diagnostics?.[0];
    return r.code === 101 && !!env && env.ok === false && env.exit_code === 101
      && !!d && d.code === 'M4011' && d.line === 5 && d.col === 10
      && d.message === '内存配额超限:累计分配 2 超过上限 1(用 --max-alloc 调整)';
  });
  const lim2Runs165 = [
    runMing(['run', fMem165, '--max-alloc', '2', '--json']),
    runMing(['run', fMem165, '--max-alloc', '2', '--json', '--tree']),
  ];
  const lim2Ok165 = lim2Runs165.every((r) => {
    const env = parseJ165(r.stdout);
    return r.code === 0 && !!env && env.ok === true && env.exit_code === 0 && env.stdout === '1\n';
  });
  check('v165.6:计费:--mem-report(VM/tree)total=2/events=2/sites=2,仅新键 add 的 3:10 与 5:10 各计 1(重复 add 行4、remove 行6/7 不计);--max-alloc 1 在第二个新键 add(M4011 exit 101 5:10 消息逐字,VM/tree 同);--max-alloc 2 通过(remove 计 0,输出 1)',
    memOk165 && lim1Ok165 && lim2Ok165,
    `mem=${memOk165} lim1=${lim1Ok165}/${lim1Runs165.map((r) => r.code + ':' + JSON.stringify(r.stdout.slice(0, 160))).join(',')} lim2=${lim2Ok165}`);

  // ---- v165.7 引擎状态:strict-wasm none exit 0;cc --emit-c C1 fail-closed ----
  const strictR165 = runMing(['run', fCore165, '--strict-wasm', '--json']);
  const strictJ165 = parseJ165(strictR165.stdout);
  const strictOk165 = strictR165.code === 0 && !!strictJ165 && strictJ165.ok === true
    && strictJ165.wasm_status === 'none' && strictJ165.stdout === wantCore165 && strictR165.stderr === '';
  const fCc165 = w165('cc.ming', [
    'fn main() with io {',
    '    let mut s: Map[str, bool] = [:];',
    '    s.add("a");',
    '    s.remove("a");',
    '    print(str(s.len()));',
    '}',
  ]);
  const ccR165 = runMing(['cc', fCc165, '--emit-c']);
  const ccOk165 = ccR165.code === 1 && ccR165.stdout === '' && ccR165.stderr.includes('C1 不支持');
  check('v165.7:引擎状态:--strict-wasm 下 Map[str,bool] 形状不资格 → wasm_status:"none" exit 0 且 stdout 与三腿一致(非回落错误);ming cc --emit-c 既有 C1 fail-closed exit 1、stdout 空、stderr 含 "C1 不支持"(Map[str,bool] 不在 C 子集,拒绝于声明/发射期,无静默错译)',
    strictOk165 && ccOk165,
    `strict=${strictR165.code}:status=${strictJ165?.wasm_status}:outEq=${strictJ165?.stdout === wantCore165}:err=${JSON.stringify(strictR165.stderr.slice(0, 100))} cc=${ccR165.code}:stdout=${JSON.stringify(ccR165.stdout)}:stderr=${JSON.stringify(ccR165.stderr.slice(0, 120))}`);

  // ---- v165.8 登记 + 按名 MUT_METHODS 无碰撞(用户 trait 方法 add)----
  const { MUT_METHODS: MM165, METHOD_NAMES: MN165 } = await import('../src/checker.js');
  const regOk165 = MM165.has('add') && MM165.has('remove') && MN165.map.includes('add') && MN165.map.includes('remove')
    && !MN165.vec.includes('add') && MN165.vec.includes('remove')
    && ['heap_push', 'heap_pop', 'heapify', 'bit_set', 'bit_clear', 'set', 'delete', 'insert'].every((m) => MM165.has(m));
  const fUser165 = w165('useradd.ming', [
    'trait Addable {',
    '    fn add(self, x: i64) -> i64;',
    '}',
    'struct B { n: i64 }',
    'impl Addable for B {',
    '    fn add(self, x: i64) -> i64 { return self.n + x; }',
    '}',
    'fn main() with io {',
    '    let b = B { n: 2 };',
    '    print(str(b.add(3)));',
    '}',
  ]);
  const userRuns165 = runs3_165(fUser165);
  check('v165.8:登记与无碰撞:MUT_METHODS 含 add/remove(既有 set/delete/insert/heap_push/heap_pop/heapify/bit_set/bit_clear 保留)、METHOD_NAMES.map 含 add/remove、Vec 方法表不含 add 且仍含 remove;用户 trait 方法 add(非 mut self)三腿正常输出 5(按名 MUT_METHODS 不误伤其他接收者)',
    regOk165 && same3_165(userRuns165, '5\n') && !MM165.has('len') && !MM165.has('has'),
    `reg=${regOk165} user=${fmt3_165(userRuns165)}`);

  // ---- v165.9 Vec 回归:Vec.remove 仍 mut;Vec.add 仍未知方法 ----
  const fVec165 = w165('vecremove.ming', [
    'fn main() with io {',
    '    let mut v: Vec[i64] = [1, 2, 3];',
    '    v.remove(1);',
    '    print(str(debug(v)));',
    '}',
  ]);
  const vecRuns165 = runs3_165(fVec165);
  const fVecAdd165 = w165('vecadd.ming', [
    'fn main() with io {',
    '    let mut v: Vec[i64] = [1];',
    '    v.add(2);',
    '    print(str(v.len()));',
    '}',
  ]);
  const vaR165 = runMing(['check', fVecAdd165, '--json']);
  const vaJ165 = parseJ165(vaR165.stdout);
  const vaD165 = vaJ165?.diagnostics ?? [];
  const vaOk165 = vaR165.code === 1 && !!vaJ165 && vaJ165.ok === false && vaD165.length === 1
    && vaD165[0].code === 'M3015' && vaD165[0].message.includes('Vec[i64] 没有方法 ".add"');
  const fVecNonMut165 = w165('vecnonmut.ming', [
    'fn main() with io {',
    '    let v: Vec[i64] = [1, 2];',
    '    v.remove(0);',
    '}',
  ]);
  const vnR165 = runMing(['check', fVecNonMut165, '--json']);
  const vnJ165 = parseJ165(vnR165.stdout);
  const vnD165 = vnJ165?.diagnostics ?? [];
  const vnOk165 = vnR165.code === 1 && !!vnJ165 && vnJ165.ok === false && vnD165.length === 1
    && vnD165[0].code === 'M3004' && vnD165[0].message === '.remove() 会修改接收者,"v" 不是 mut';
  check('v165.9:既有接收者回归:Vec.remove 仍 mut 且移除正确(三腿 [1, 3]);Vec.add 未被 MUT_METHODS 误放行(仍 M3015 未知方法,消息含 Vec[i64] 没有方法 ".add");非 mut Vec.remove 仍 M3004 逐字',
    same3_165(vecRuns165, '[1, 3]\n') && vaOk165 && vnOk165,
    `vec=${fmt3_165(vecRuns165)} vecAdd=${vaR165.code}/${JSON.stringify(vaD165.map((d) => [d.code, d.message.slice(0, 80)]))} vecNonmut=${vnR165.code}/${JSON.stringify(vnD165.map((d) => [d.code, d.message]))}`);
}
