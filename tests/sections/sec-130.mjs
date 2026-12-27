// ===================== 130. v1.22:tree 同步宿主(ADR-031;plan §18)=====================
secBegin('130');
{
  // 覆盖(一次性 CLI 子进程 + 临时目录,无端口/无监听 → PAR_GROUPS 组3):
  //   v1.22 的语义变更 = tree 的宿主端口判据从**声明位**(有 host fn 就拒绝)窄化为
  //   **动态挂起点**(端口真的返回未决 Promise 才拒绝)。能力面因此扩张:同步宿主程序
  //   第一次进入 tree/VM 差分射程(plan §18.1)。语义顺序的单一事实来源 =
  //   src/interp.js callHostPortTree ①–⑥(与 src/vm.js hostDispatch / hostReadyValue
  //   逐步对齐):实参编组 → own-property 查找(M4019)→ 派发(throw = M4022)→ thenable =
  //   M4021 → hostResultToMing 入向编组(rangeFail = M4002)→ 载荷规格归一。
  //   v130.1 三腿逐字 | v130.2a–d 类型面(BigInt/f64/u8/Json)| v130.3 M4021 新文本 + 调用点 span
  //   v130.4a–c M4019/M4022/M4002 与 VM 同码同文同 span | v130.5 归一收口 | v130.6 own-property
  //   v130.7 无 --host = M4019(不是 M4021)| v130.8a/b ming test --tree 呈现 | v130.9 零回归黄金
  //
  // ⚠ 反恒真假检查纪律(每条都锚「取值 / 失败方式」两侧,ADR-031 §10 判据注):
  //   · v130.3 同时断言 exit 101 + 新文本逐字 + 调用点 span(≠ 声明行)—— 只断言"失败"区分不了
  //     "诚实的新语义"与"回退成声明位拒绝"(后者 span 在声明行、文本是旧文案)。
  //   · v130.4a–c 逐字比较 tree 与 VM 的**整段 stderr**(仅路径前缀归一为 <prog>),并要求
  //     码名/正文/span 行列一致 —— 只比 exit 会让 M4019/M4022/M4002 互相冒充。
  //   · v130.9 用**黄金值**而非 HEAD 副本:无 host 程序的 tree 输出不得因本能力落地而漂移。
  const dir130 = path.join(TMP, 'v130');
  fs.mkdirSync(dir130, { recursive: true });
  const p130 = (n) => path.join(dir130, n);
  // UTF8 无 BOM:临时 .ming / 宿主模块全部落在 TMP 下,本节末尾删除(用完删,不留工件)。
  const w130 = (n, lines) => { const f = p130(n); fs.writeFileSync(f, lines.join('\n'), 'utf8'); return f; };
  const hw130 = (n, src) => { const f = p130(n); fs.writeFileSync(f, src, 'utf8'); return f; };
  const errLines130 = (r) => (r.stderr || '').split('\n').filter((l) => l.trim());
  // v1.26.0(ADR-033 §8):tree 腿的宿主管腔现在**真挂起** —— 不可恢复的形态(永不 settle)
  // 只能用引擎内断言观测(CLI 会挂到超时),故本节要能直建树引擎实例。
  const { Interp: Interp130 } = await import('../src/interp.js');
  const head130 = (r) => {
    const m = /^(.+):(\d+):(\d+): error (M\d+)\[([^\]]+)\]: (.*)$/.exec(errLines130(r)[0] ?? '');
    return m ? { file: m[1], line: Number(m[2]), col: Number(m[3]), code: m[4], name: m[5], message: m[6] } : null;
  };
  // 路径前缀归一(ADR-031 §10 判据注允许的差异面):同一临时文件跑两腿 → 实际逐字相同;
  // 归一只是把"未来若换相对路径"的差异面挡在比较之外,正文/码名/span 行列一律不归一。
  const normErr130 = (r, prog) => (r.stderr || '').split(prog).join('<prog>').split('\r\n').join('\n').trimEnd();
  // 调用点 span:行 = 含 needle 的行;列 = 该调用的 '(' 记号(parser 的 Call.span = spanFrom('('))。
  const spanOf130 = (prog, needle) => {
    const lines = fs.readFileSync(prog, 'utf8').split(/\r?\n/);
    const i = lines.findIndex((l) => l.includes(needle));
    if (i < 0) return null;
    return { line: i + 1, col: lines[i].indexOf('(', lines[i].indexOf(needle)) + 1 };
  };
  const declLineOf130 = (prog, needle) => {
    const lines = fs.readFileSync(prog, 'utf8').split(/\r?\n/);
    const i = lines.findIndex((l) => l.includes(needle));
    return i < 0 ? -1 : i + 1;
  };

  // ---- v130.1 tree 真跑同步宿主:--tree / 默认 / --no-wasm 三腿逐字 ----
  const pBasic130 = w130('sync_basic.ming', [
    'host fn num(n: i64) -> i64;',
    'host fn text(s: str) -> str;',
    'host fn flag(b: bool) -> bool;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await num(2);',
    '    let t = await text("ok");',
    '    let f = await flag(true);',
    '    print(str(a));',
    '    print(t);',
    '    print(str(f));',
    '    return 0;',
    '}',
    '',
  ]);
  const hBasic130 = hw130('host_sync_basic.mjs', [
    'export default {',
    '  num: (a) => Number(a[0]) + 3,',
    '  text: (a) => String(a[0]),',
    '  flag: (a) => Boolean(a[0]),',
    '};',
    '',
  ].join('\n'));
  const bTree130 = runMing(['run', pBasic130, '--tree', '--host', hBasic130]);
  const bDef130 = runMing(['run', pBasic130, '--host', hBasic130]);
  const bNoWasm130 = runMing(['run', pBasic130, '--no-wasm', '--host', hBasic130]);
  check('v130.1:tree 真跑同步宿主(三腿逐字)—— i64/str/bool 三端口的 async main:`--tree` / 默认 / `--no-wasm` 的 stdout 与 exit **逐字一致**("5\\nok\\ntrue\\n" / 0),三腿 stderr 均为空;证明 tree 不再 blanket 拒绝、且与 VM 腿同值(端口真的被调用并收到宿主返回)',
    bTree130.code === 0 && bDef130.code === 0 && bNoWasm130.code === 0
    && bTree130.stdout === '5\nok\ntrue\n'
    && bTree130.stdout === bDef130.stdout && bDef130.stdout === bNoWasm130.stdout
    && bTree130.code === bDef130.code && bDef130.code === bNoWasm130.code
    && bTree130.stderr === '' && bDef130.stderr === '' && bNoWasm130.stderr === '',
    'tree=' + JSON.stringify(bTree130.stdout) + '/exit' + bTree130.code
    + ' def=' + JSON.stringify(bDef130.stdout) + '/exit' + bDef130.code
    + ' nowasm=' + JSON.stringify(bNoWasm130.stdout) + '/exit' + bNoWasm130.code
    + ' err=' + JSON.stringify(errLines130(bTree130)[0] ?? ''));

  // ---- v130.2 类型面全覆盖:BigInt 大整数 / f64 / u8 / Json(tree 与 --no-wasm 一致)----
  const pTypes130 = w130('sync_types.ming', [
    'host fn big() -> i64;',
    'host fn ratio() -> f64;',
    'host fn byte() -> u8;',
    'host fn doc() -> Json;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let b = await big();',
    '    let r = await ratio();',
    '    let u = await byte();',
    '    let j = await doc();',
    '    print(str(b));',
    '    print(str(r));',
    '    print(str(u));',
    '    print(debug(j));',
    '    return 0;',
    '}',
    '',
  ]);
  const hTypes130 = hw130('host_types.mjs', [
    'export default {',
    '  big: () => 1152921504606846976n,',
    '  ratio: () => 2.5,',
    '  byte: () => 255,',
    '  doc: () => ({ ok: true, n: 7, s: "x", arr: [1, 2] }),',
    '};',
    '',
  ].join('\n'));
  const tTypes130 = runMing(['run', pTypes130, '--tree', '--host', hTypes130]);
  const nTypes130 = runMing(['run', pTypes130, '--no-wasm', '--host', hTypes130]);
  const dTypes130 = runMing(['run', pTypes130, '--host', hTypes130]);
  const typeLine130 = (i) => (tTypes130.stdout.split('\n')[i] ?? '');
  const typesSame130 = tTypes130.code === 0 && nTypes130.code === 0 && dTypes130.code === 0
    && tTypes130.stdout === nTypes130.stdout && nTypes130.stdout === dTypes130.stdout
    && tTypes130.stderr === '' && nTypes130.stderr === '' && dTypes130.stderr === '';
  check('v130.2a:类型面 BigInt(i64 2^60)—— 宿主返回 1152921504606846976n:tree 输出 "1152921504606846976",且与 --no-wasm 逐字一致(> 2^53,证明整型通道 BigInt 编组不丢精度;按 number 通道会被截断)',
    typesSame130 && typeLine130(0) === '1152921504606846976',
    'tree="' + typeLine130(0) + '" same=' + typesSame130 + ' exit=' + tTypes130.code + '/' + nTypes130.code);
  check('v130.2b:类型面 f64 —— 宿主返回 2.5:tree 输出 "2.5",与 --no-wasm 逐字一致(f64 通道零转换)',
    typesSame130 && typeLine130(1) === '2.5',
    'tree="' + typeLine130(1) + '" same=' + typesSame130);
  check('v130.2c:类型面 u8 —— 宿主返回 255(声明 `-> u8`):tree 输出 "255"(合法上界必须收下,不得因窄型归一误报 M4002),与 --no-wasm 逐字一致',
    typesSame130 && typeLine130(2) === '255',
    'tree="' + typeLine130(2) + '" same=' + typesSame130);
  check('v130.2d:类型面 Json —— 宿主返回 {ok:true,n:7,s:"x",arr:[1,2]}:tree 经 debug() 输出逐字 {"ok":true,"n":7,"s":"x","arr":[1,2]}(深拷贝入向、对象键序 = 插入序),与 --no-wasm 逐字一致',
    typesSame130 && typeLine130(3) === '{"ok":true,"n":7,"s":"x","arr":[1,2]}',
    'tree="' + typeLine130(3) + '" same=' + typesSame130);

  const pPending130 = w130('pending.mjs', [
    'host fn tick(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await tick(1);',
    '    print(str(a));',
    '    return 0;',
    '}',
    '',
  ]);
  // ---- v130.3 thenable → **真挂起**(v1.26.0:ADR-033 §8,M4021 退役;挂起 span = await 表达式)----
  // 旧断言(M4021 新文本逐字 + span = 调用括号)随 M4021 退役作废,但**同一条判据**必须仍被钉住:
  //   ① thenable(Promise)是**挂起点**(不是"同步取值失败");② span 指向 `await`,不是 `host fn` 声明行。
  // 口径换成**引擎内**:永不 resolve 的端口跑 CLI 在 tree 上等于"无诊断挂起"(与 VM 同一语义 ——
  // `--max-ms` 在挂起期不推进),子进程只会挂到超时;直调 `new Interp` 才能看见 reason 的形状。
  {
    const chk130p = new Checker(pPending130).run();
    const it130p = new Interp130(chk130p, {
      capture: true, maxMs: Infinity, maxSteps: Infinity,
      hostPorts: { tick: () => new Promise(() => {}) },
    });
    const r130p = it130p.runMain([]);
    const reason130p = r130p?.reason ?? null;
    const linesPend130 = fs.readFileSync(pPending130, 'utf8').split(/\r?\n/);
    const callLine130 = linesPend130.findIndex((l) => l.includes('await tick(')) + 1;
    const awaitCol130 = callLine130 > 0 ? linesPend130[callLine130 - 1].indexOf('await ') + 1 : -1;
    const spanPend130 = spanOf130(pPending130, 'await tick(');
    const declPend130b = declLineOf130(pPending130, 'host fn tick');
    check('v130.3:thenable(Promise)→ tree **真挂起**(M4021 退役)—— 宿主返回 `new Promise(() => {})`:tree 引擎 runMain 返回 paused=true、reason.kind=host-await、fn=tick、reqId≥1、args=[1]、**span 指向 `await` 关键字**(行 = 调用行、列 = await 列,**≠ `host fn tick` 声明行**)、stack 含 main 帧;全程不抛 Panic。⚠ 若有人把 thenable 又当"同步取值失败"拒绝(恢复 M4021),本断言必红',
      r130p && r130p.paused === true && reason130p
      && reason130p.kind === 'host-await' && reason130p.fn === 'tick'
      && typeof reason130p.reqId === 'number' && reason130p.reqId >= 1
      && JSON.stringify(reason130p.args) === '[1]'
      && reason130p.span && reason130p.span.line === callLine130 && reason130p.span.col === awaitCol130
      && reason130p.span.line !== declPend130b
      && Array.isArray(reason130p.stack) && reason130p.stack.some((f) => f.name === 'main'),
      'paused=' + JSON.stringify(r130p?.paused)
      + ' reason=' + JSON.stringify(reason130p && {
        kind: reason130p.kind, fn: reason130p.fn, reqId: reason130p.reqId, args: reason130p.args,
        span: reason130p.span && (reason130p.span.line + ':' + reason130p.span.col),
        stack: (reason130p.stack ?? []).map((f) => f.name),
      })
      + ' expect=' + callLine130 + ':' + awaitCol130
      + ' callParen=' + (spanPend130 ? spanPend130.line + ':' + spanPend130.col : 'n/a')
      + ' declLine=' + declPend130b);
  }


  // ---- v130.4 M4019 / M4022 / M4002:tree 与 VM 整段 stderr 逐字同(路径前缀归一)----
  const pMissing130 = w130('missing.mjs', [
    'host fn missing_port(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let v = await missing_port(1);',
    '    print(str(v));',
    '    return 0;',
    '}',
    '',
  ]);
  const hEmpty130 = hw130('host_empty.mjs', 'export default {};\n');
  const tMiss130 = runMing(['run', pMissing130, '--tree', '--host', hEmpty130]);
  const vMiss130 = runMing(['run', pMissing130, '--host', hEmpty130]);
  const hMissT130 = head130(tMiss130);
  const hMissV130 = head130(vMiss130);
  const spanMiss130 = spanOf130(pMissing130, 'await missing_port(');
  check('v130.4a:M4019(缺端口)tree == VM —— 声明 host fn missing_port、宿主 {}(未导出该端口)、程序调用它:两腿 exit 均 101、**整段 stderr 逐字相同**(含 span 与调用栈,仅文件路径归一为 <prog>)、M4019[host-port-missing]、正文逐字「宿主未提供端口 missing_port:…」、span = 调用点;无 stdout',
    tMiss130.code === 101 && tMiss130.code === vMiss130.code
    && normErr130(tMiss130, pMissing130) === normErr130(vMiss130, pMissing130)
    && hMissT130 && hMissV130
    && hMissT130.code === 'M4019' && hMissV130.code === 'M4019'
    && hMissT130.name === 'host-port-missing' && hMissV130.name === 'host-port-missing'
    && hMissT130.message === '宿主未提供端口 missing_port:--host 模块未导出该函数(宿主端口必须在宿主侧实现)'
    && spanMiss130
    && hMissT130.line === spanMiss130.line && hMissT130.col === spanMiss130.col
    && hMissV130.line === spanMiss130.line && hMissV130.col === spanMiss130.col
    && tMiss130.stdout === '' && vMiss130.stdout === '',
    'exit=' + tMiss130.code + '/' + vMiss130.code
    + ' same=' + (normErr130(tMiss130, pMissing130) === normErr130(vMiss130, pMissing130))
    + ' span=' + (hMissT130 ? hMissT130.line + ':' + hMissT130.col : 'n/a')
    + ' expect=' + (spanMiss130 ? spanMiss130.line + ':' + spanMiss130.col : 'n/a'));

  const pThrow130 = w130('throwing.ming', [
    'host fn boom(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let v = await boom(1);',
    '    print(str(v));',
    '    return 0;',
    '}',
    '',
  ]);
  const hBoom130 = hw130('host_boom.mjs', 'export default { boom: () => { throw new Error("boom from host"); } };\n');
  const tThrow130 = runMing(['run', pThrow130, '--tree', '--host', hBoom130]);
  const vThrow130 = runMing(['run', pThrow130, '--host', hBoom130]);
  const hThrowT130 = head130(tThrow130);
  const hThrowV130 = head130(vThrow130);
  const spanThrow130 = spanOf130(pThrow130, 'await boom(');
  check('v130.4b:M4022(宿主同步 throw)tree == VM —— 端口 boom 同步抛 Error("boom from host"):两腿 exit 均 101、**整段 stderr 逐字相同**(仅路径归一)、M4022[host-protocol-error]、正文逐字「宿主端口 boom 违反宿主协议:throw boom from host(宿主实现必须在 --host 模块内按协议返回值)」、span = 调用点',
    tThrow130.code === 101 && tThrow130.code === vThrow130.code
    && normErr130(tThrow130, pThrow130) === normErr130(vThrow130, pThrow130)
    && hThrowT130 && hThrowV130
    && hThrowT130.code === 'M4022' && hThrowV130.code === 'M4022'
    && hThrowT130.name === 'host-protocol-error' && hThrowV130.name === 'host-protocol-error'
    && hThrowT130.message === '宿主端口 boom 违反宿主协议:throw boom from host(宿主实现必须在 --host 模块内按协议返回值)'
    && spanThrow130
    && hThrowT130.line === spanThrow130.line && hThrowT130.col === spanThrow130.col
    && hThrowV130.line === spanThrow130.line && hThrowV130.col === spanThrow130.col
    && tThrow130.stdout === '' && vThrow130.stdout === '',
    'exit=' + tThrow130.code + '/' + vThrow130.code
    + ' same=' + (normErr130(tThrow130, pThrow130) === normErr130(vThrow130, pThrow130))
    + ' span=' + (hThrowT130 ? hThrowT130.line + ':' + hThrowT130.col : 'n/a')
    + ' expect=' + (spanThrow130 ? spanThrow130.line + ':' + spanThrow130.col : 'n/a'));

  const pRange130 = w130('range_inject.ming', [
    'host fn status() -> u8;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let s = await status();',
    '    print(str(s));',
    '    return 0;',
    '}',
    '',
  ]);
  const hRange130 = hw130('host_u8_300.mjs', 'export default { status: () => 300 };\n');
  const tRange130 = runMing(['run', pRange130, '--tree', '--host', hRange130]);
  const vRange130 = runMing(['run', pRange130, '--host', hRange130]);
  const hRangeT130 = head130(tRange130);
  const hRangeV130 = head130(vRange130);
  const spanRange130 = spanOf130(pRange130, 'await status(');
  check('v130.4c:M4002(`-> u8` 收 300)tree == VM —— 宿主返回 300 超出声明 u8 范围:两腿 exit 均 101、**整段 stderr 逐字相同**(仅路径归一)、M4002[integer-overflow]、正文逐字「整数溢出:300 超出 i8u 范围(宿主端口返回)」、span = 调用点(越界注入不得被当作 M4022 宿主违约)',
    tRange130.code === 101 && tRange130.code === vRange130.code
    && normErr130(tRange130, pRange130) === normErr130(vRange130, pRange130)
    && hRangeT130 && hRangeV130
    && hRangeT130.code === 'M4002' && hRangeV130.code === 'M4002'
    && hRangeT130.name === 'integer-overflow' && hRangeV130.name === 'integer-overflow'
    && hRangeT130.message === '整数溢出:300 超出 i8u 范围(宿主端口返回)'
    && spanRange130
    && hRangeT130.line === spanRange130.line && hRangeT130.col === spanRange130.col
    && hRangeV130.line === spanRange130.line && hRangeV130.col === spanRange130.col
    && tRange130.stdout === '' && vRange130.stdout === '',
    'exit=' + tRange130.code + '/' + vRange130.code
    + ' same=' + (normErr130(tRange130, pRange130) === normErr130(vRange130, pRange130))
    + ' span=' + (hRangeT130 ? hRangeT130.line + ':' + hRangeT130.col : 'n/a')
    + ' expect=' + (spanRange130 ? spanRange130.line + ':' + spanRange130.col : 'n/a'));

  // ---- v130.5 归一收口真执行(可证伪纪律 + 实测边界如实登记)----
  const pNorm130 = w130('normclose.ming', [
    'host fn f() -> u8;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let v = await f() + 100u8;',
    '    print(str(v));',
    '    return 0;',
    '}',
    '',
  ]);
  const hNorm130 = hw130('host_u8_255.mjs', 'export default { f: () => 255 };\n');
  const rNorm130 = runMing(['run', pNorm130, '--tree', '--host', hNorm130]);
  const hNorm130b = head130(rNorm130);
  check('v130.5:归一收口真执行(可证伪)—— `host fn f() -> u8` 同步返回 255,`await f() + 100u8`:tree exit 101、stdout 空、M4002[integer-overflow],消息含「255 + 100」与「超出 i8u 范围」;**不得静默输出 355**(355 会让 fits 门按 64 位判定)。实测边界见紧随其后的注',
    rNorm130.code === 101 && rNorm130.stdout === ''
    && hNorm130b && hNorm130b.code === 'M4002' && hNorm130b.name === 'integer-overflow'
    && hNorm130b.message.includes('255 + 100') && hNorm130b.message.includes('超出 i8u 范围'),
    'exit=' + rNorm130.code + ' out=' + JSON.stringify(rNorm130.stdout)
    + ' msg=' + JSON.stringify(hNorm130b?.message ?? errLines130(rNorm130)[0] ?? ''));
  // ⚠ 可证伪性实测更正(不写假的可证伪注):plan §18 声称「移除 callHostPortTree 第⑥步的
  //   normBindValue → 本断言必须变红(静默 355)」,**实测不成立**,原因是**两层归一互为冗余**:
  //   第①层 hostResultToMing 已按 decl(bits=8,signed=false;ADR-030 W1)把 255 标成 u8 ——
  //   单独注释第⑥步,行为逐字不变(tree 仍 exit 101 / M4002);单独把 hostResultToMing 的
  //   bits 硬编码 64,也不变(第⑥步又补上 u8 标签)。**只有同时移除两层**才静默 355 / exit 0
  //   (实测:tree 打印 355 / exit 0,VM 腿仍 M4002 —— VM 的注入路径另走 hostReadyValue 的
  //   spec 归一)。本检查因此锁「两层归一至少一层生效」的端到端性质;真实可证伪演练 =
  //   同时禁用 decl 宽度归一 + 第⑥步 → 本断言必须变红(已实测,复原 sha 见实现报告)。

  // ---- v130.6 own-property 守卫(原型链 fail-open 的信任边界)----
  const pProto130 = w130('ownprop.mjs', [
    'host fn toString() -> str;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let v = await toString();',
    '    print(v);',
    '    return 0;',
    '}',
    '',
  ]);
  const rProto130 = runMing(['run', pProto130, '--tree', '--host', hEmpty130]);
  const hProto130 = head130(rProto130);
  check('v130.6:own-property 守卫 —— `host fn toString()` 而宿主默认导出 {}(未提供该端口):tree 必须 M4019[host-port-missing]「宿主未提供端口 toString」,**不得沿原型链命中 Object.prototype.toString** 并接受其返回值(信任边界 fail-open);exit 101,输出不得出现 [object 一类',
    rProto130.code === 101 && hProto130 && hProto130.code === 'M4019'
    && hProto130.name === 'host-port-missing'
    && hProto130.message === '宿主未提供端口 toString:--host 模块未导出该函数(宿主端口必须在宿主侧实现)'
    && !rProto130.stderr.includes('[object ') && !rProto130.stdout.includes('[object'),
    'exit=' + rProto130.code + ' msg=' + JSON.stringify(hProto130?.message ?? errLines130(rProto130)[0] ?? '')
    + ' out=' + JSON.stringify(rProto130.stdout));

  // ---- v130.7 无 --host:调用点是 M4019(不是 M4021)----
  const tNoHost130 = runMing(['run', pPending130, '--tree']);
  const vNoHost130 = runMing(['run', pPending130]);
  const hNoHostT130 = head130(tNoHost130);
  const hNoHostV130 = head130(vNoHost130);
  check('v130.7:无 `--host` 调端口 = M4019(**不是 M4021**)—— 同一 pending 程序不带 --host:tree 与 VM 都 exit 101、M4019[host-port-missing]「宿主未提供端口 tick」,两腿整段 stderr 逐字相同;两腿均不得出现 M4021(证明能力边界在**调用点**动态判定:端口表缺失在此先行命中,而不是回到声明位 blanket 拒绝)',
    tNoHost130.code === 101 && vNoHost130.code === 101
    && hNoHostT130 && hNoHostV130
    && hNoHostT130.code === 'M4019' && hNoHostV130.code === 'M4019'
    && hNoHostT130.name === 'host-port-missing' && hNoHostV130.name === 'host-port-missing'
    && hNoHostT130.message === hNoHostV130.message
    && normErr130(tNoHost130, pPending130) === normErr130(vNoHost130, pPending130)
    && !tNoHost130.stderr.includes('M4021') && !vNoHost130.stderr.includes('M4021'),
    'exit=' + tNoHost130.code + '/' + vNoHost130.code
    + ' code=' + (hNoHostT130?.code ?? 'n/a') + '/' + (hNoHostV130?.code ?? 'n/a')
    + ' same=' + (normErr130(tNoHost130, pPending130) === normErr130(vNoHost130, pPending130)));

  // ---- v130.8 `ming test --tree` 的 tree 呈现(HEAD 是声明位具名失败,现在真跑)----
  const pTestSync130 = w130('test_sync.ming', [
    'host fn tick(n: i64) -> i64;',
    '',
    'test plain {',
    '    let a = 1 + 1;',
    '    if a == 2 { print("plain-ok"); } else { print("plain-bad"); }',
    '}',
    '',
    'fn main() -> i64 with io {',
    '    return 0;',
    '}',
    '',
  ]);
  const rTestSync130 = runMing(['test', pTestSync130, '--tree']);
  check('v130.8a:`ming test --tree` —— 「host 声明 + 普通 test(不调端口)」现在**通过**:exit 0、stdout 含「1 通过,0 失败」与 "plain-ok"、stderr 空;**不得**再出现 M4021 具名失败(v1.21 的声明位拒绝已删除)',
    rTestSync130.code === 0 && rTestSync130.stdout.includes('1 通过,0 失败')
    && rTestSync130.stdout.includes('plain-ok') && rTestSync130.stderr === ''
    && !rTestSync130.stderr.includes('M4021') && !rTestSync130.stdout.includes('M4021'),
    'exit=' + rTestSync130.code + ' out=' + JSON.stringify(rTestSync130.stdout)
    + ' err=' + JSON.stringify(errLines130(rTestSync130)[0] ?? ''));

  const pTestCall130 = w130('test_call.ming', [
    'host fn tick(n: i64) -> i64;',
    '',
    'test calls_port {',
    '    let a = await tick(1);',
    '    print(str(a));',
    '}',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    return 0;',
    '}',
    '',
  ]);
  const rTestCall130 = runMing(['test', pTestCall130, '--tree']);
  check('v130.8b:test 内调端口 → M4019(具名,不是崩溃)—— `ming test` 不装宿主端口表(--host 只服务 run):test 体内 `await tick(1)` 得到 **M4019[宿主未提供端口 tick]**,stdout「0 通过,1 失败」、exit 1(test 失败通道,不是 exit 101 / 内部错误);stderr 无「内部错误」与 TypeError 崩溃',
    rTestCall130.code === 1 && rTestCall130.stdout.includes('0 通过,1 失败')
    && rTestCall130.stderr.includes('M4019')
    && rTestCall130.stderr.includes('宿主未提供端口 tick')
    && !rTestCall130.stderr.includes('内部错误')
    && !/TypeError/.test(rTestCall130.stderr),
    'exit=' + rTestCall130.code + ' out=' + JSON.stringify(rTestCall130.stdout)
    + ' err=' + JSON.stringify(errLines130(rTestCall130)[0] ?? ''));

  // ---- v130.9 零回归:无 host 程序 tree 输出逐字不变(黄金值)----
  const golden130 = [
    ['plain_print.ming', ['fn main() -> i64 with io {', '    let a = 1 + 2;', '    print(str(a));', '    return 0;', '}', ''], '3\n'],
    ['plain_loop.ming', ['fn main() -> i64 with io {', '    let v = [1, 2, 3];', '    let mut s = 0;', '    for x in v {', '        s += x;', '    }', '    print(str(s));', '    return 0;', '}', ''], '6\n'],
    ['plain_struct.ming', ['struct P { x: i64 }', '', 'fn main() -> i64 with io {', '    let p = P { x: 7 };', '    if p.x == 7 { print("seven"); } else { print("other"); }', '    return 0;', '}', ''], 'seven\n'],
  ];
  let goldenOk130 = true;
  const goldenDetail130 = [];
  for (const [n, lines, want] of golden130) {
    const r = runMing(['run', w130(n, lines), '--tree']);
    const ok = r.code === 0 && r.stdout === want && r.stderr === '';
    if (!ok) goldenOk130 = false;
    goldenDetail130.push(n + ':exit=' + r.code + ',out=' + JSON.stringify(r.stdout));
  }
  check('v130.9:零回归(无 host 程序 tree 逐字不变)—— 3 个不含 host fn 的程序(print 算术 / Vec 循环 / struct+if)在 `--tree` 下输出 = 黄金值("3\\n" / "6\\n" / "seven\\n")、exit 0、stderr 空(黄金值写死在断言里,不依赖 HEAD 副本)',
    goldenOk130, goldenDetail130.join(' | '));

  // ---- v130.11 独立审查 MINOR-1:**thenable ≠ 未决** ----
  // 判据是「宿主返回了 thenable」,与对象是否已决**无关** —— tree 无法把 Promise 表示为 Ming 值,
  // 所以**已 resolve 的 Promise 同样不可执行**。旧文本一律称"未决 Promise" = 对已决对象说假话。
  const pResolved130 = w130('resolved.mjs', [
    'host fn tick(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await tick(1);',
    '    print(str(a));',
    '    return 0;',
    '}',
    '',
  ]);
  const hResolved130 = hw130('host_resolved.mjs', 'export default { tick: () => Promise.resolve(42) };\n');
  const rResTree130 = runMing(['run', pResolved130, '--tree', '--host', hResolved130]);
  const rResVm130 = runMing(['run', pResolved130, '--host', hResolved130]);
  const hResTree130 = head130(rResTree130);
  check('v130.11:thenable ≠ 未决 —— 宿主返回**已 resolve** 的 Promise.resolve(42):tree 也**真挂起并恢复**,输出 "42\\n"、exit 0,与 VM **逐字相同**(v1.26.0 前这里是 M4021 exit 101)。本条锁死两件事:① 判据仍是「thenable」而非"未决"(已 resolve 的 Promise 同样走挂起/恢复);② M4021 确实退役 —— 若有人把 thenable 当"同步取值失败"拒绝,本断言必红',
    rResTree130.code === 0 && rResTree130.stdout === '42\n' && rResTree130.stderr === ''
    && !rResTree130.stderr.includes('M4021')
    && rResVm130.code === 0 && rResVm130.stdout === '42\n'
    && rResTree130.stdout === rResVm130.stdout,
    'tree=' + rResTree130.code + '/out=' + JSON.stringify(rResTree130.stdout)
    + ' msg=' + JSON.stringify(hResTree130?.message ?? '')
    + ' vm=' + rResVm130.code + '/out=' + JSON.stringify(rResVm130.stdout));

  // ---- v130.12 独立审查 MINOR-6:读 '.then' 抛异常 = 宿主违约 M4022(不是内部错误) ----
  // 畸形宿主可用 getter 在**属性读取**时抛错;那不是 Ming 工具链的 bug,归责方是宿主。
  // 两腿必须**同码同文**(VM 侧有同一预存漏洞,本次一并收口),否则新造双引擎分歧。
  const pThrowThen130 = w130('throw_then.mjs', [
    'host fn tick(n: i64) -> i64;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await tick(1);',
    '    print(str(a));',
    '    return 0;',
    '}',
    '',
  ]);
  const hThrowThen130 = hw130('host_throw_then.mjs',
    'const bad = {};\nObject.defineProperty(bad, "then", { get() { throw new Error("then-getter-exploded"); } });\nexport default { tick: () => bad };\n');
  const rThrowTree130 = runMing(['run', pThrowThen130, '--tree', '--host', hThrowThen130]);
  const rThrowVm130 = runMing(['run', pThrowThen130, '--host', hThrowThen130]);
  const hThrowTree130 = head130(rThrowTree130);
  const hThrowVm130 = head130(rThrowVm130);
  check('v130.12:宿主在 .then 的 **getter 里抛错** → M4022(宿主违约),**不是**「内部错误(Ming 工具链的 bug)」exit 2 —— tree 与 VM 必须**同码同文**(否则该形态成为新的双引擎分歧):两腿 exit 101、M4022[host-protocol-error]、消息含「读取 .then 时抛出」与原始原因 then-getter-exploded,且两腿消息逐字相同',
    rThrowTree130.code === 101 && rThrowVm130.code === 101
    && hThrowTree130 && hThrowVm130
    && hThrowTree130.code === 'M4022' && hThrowVm130.code === 'M4022'
    && hThrowTree130.name === 'host-protocol-error' && hThrowVm130.name === 'host-protocol-error'
    && hThrowTree130.message.includes('读取 .then 时抛出')
    && hThrowTree130.message.includes('then-getter-exploded')
    && hThrowTree130.message === hThrowVm130.message
    && !rThrowTree130.stderr.includes('内部错误')
    && !rThrowVm130.stderr.includes('内部错误'),
    'tree=' + rThrowTree130.code + '/' + (hThrowTree130?.code ?? 'n/a')
    + ' vm=' + rThrowVm130.code + '/' + (hThrowVm130?.code ?? 'n/a')
    + ' sameMsg=' + (hThrowTree130?.message === hThrowVm130?.message)
    + ' tMsg=' + JSON.stringify(hThrowTree130?.message ?? ''));



  // 用完删:本节临时 .ming / 宿主模块全部清理(不遗留工件)。
  try { fs.rmSync(dir130, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}


