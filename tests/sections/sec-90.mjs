// ===================== 90. v0.83:panic 消息面收尾(M4004 四引擎统一 + #58 cc 残留 + N-61.2 卫生件) =====================
secBegin('90');
// 文件所有权:§90 = 本区全部用例(v0.83 Agent A)。实现面:src/wasm.js(导入表尾部追加 TI+18
// panic_m4004_op;emitCheckedOp/emitCheckedOpU 共 4 个 M4004 调用点切换,emitPanic 泛化发射
// 随之移除)+ src/vm.js(宿主导入 panic_m4004_op;泛化 panic_m4004 保留旧 AOT 兼容)+
// src/cbackend.js(emitCheckedS/U 的 PZ 位去 ctx.specific 门——除零/取模零 main/eligible 同模板,
// specific 旗标废除;#58:ming_vec_set 调用点 span 改 target.span + 运行时消息去读后缀)+
// src/compiler.js(N-61.2:tryWasm 解包前 clone entry/sig,checker 原始签名结构不再被原地改写;
// 任务书归属笔误为 wasm.js——实际解包点在 BytecodeCompiler.tryWasm,已按实际位置落刀并报告)。
// 消息模板单一事实参考 = interp.js(386/392/423/429 四处 M4004 + 889 写 flavor/1044 读 flavor);
// tree/VM 消息逐字不变,既有测试零校准(§87 M4002 矩阵在本区抽 2 条重断言作零回归锚点)。
// panic_m4004_op 签名 (a:i64, kind:i32, spanIdx:i32),kind 0/1 = i64 除零/取模零,2/3 = u64
// 同款(宿主 BigInt.asUintN 无符号重解释——tree 存 u64 为非负值,display 同形;合同原文 kind
// 0/1 未含 u64 编码,按 panic_m4002_op kind 编码 signedness 的先例扩 2/3,见 vm.js 注释)。
// u64 main 内联语料用 if 条件形态(a / 0u64 进比较)——u64 除法结果跨型消费形态存在
// 具名 REJECT 守护("局部类型不符"配方经独立审查 M2 复测未锚定,真实最近邻为 c as i64
// 的"表达式 As";pre-existing 守护,回落 VM 输出不变,不入本矩阵)。
// fuzz 实测:seed 44044 ×25 分歧 0(wasm 真实执行 14;fuzz norm 只比码不含消息文本,fuzz.mjs:373
// ——消息面回归由本分节矩阵守护)。
{
  const dir90 = path.join(TMP, 'v83');
  fs.mkdirSync(dir90, { recursive: true });
  const m90 = (name, src) => { const f = path.join(dir90, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const flags90 = ['', '--no-wasm', '--tree'];
  const runAll90 = (p) => flags90.map(f => runMing(f ? ['run', p, f] : ['run', p]));
  const fl90 = (r) => {
    // panic 首行 = 含 ": error M4004" 的第一行(stderr 首行在 MING_WASM_DEBUG=1 下是 [wasm] 探测行)
    const ls = (r.stderr ?? '').split('\n');
    return ls.find(l => l.includes(': error M4004')) ?? ls[0] ?? '';
  };
  const msg90 = (r) => {
    const m = /^(.*? error M4004\[division-by-zero\]: )(.*)$/.exec(fl90(r));
    return m ? m[2] : '(no-m4004:' + fl90(r).slice(0, 90) + ')';
  };
  const cc90 = (p) => runMing(['cc', p]);
  const ccAvail90 = (() => {
    if (process.env.MING_CC && fs.existsSync(process.env.MING_CC)) return true;
    for (const c of ['C:/w64devkit/bin/gcc.exe', 'C:/mingw64/bin/gcc.exe', 'C:/msys64/mingw64/bin/gcc.exe', 'C:/TDM-GCC-64/bin/gcc.exe']) {
      if (fs.existsSync(c)) return true;
    }
    return spawnSync('gcc', ['--version'], { encoding: 'utf8', timeout: 15000 }).status === 0;
  })();

  // ---- M4004 形态矩阵 × 引擎腿(v90.1–v90.9) ----
  // 每形态:tree/--no-wasm/默认(wasm) 三腿 exit 101 + M4004 + 消息文本逐字一致;
  // posKind='std' 断言三腿**首行**(位置+消息)逐字一致;cc 腿(有编译器时)首行全等。
  const forms90 = [
    // -- i64 main 内联(无 io → main eligible,wasm 腿真实经 panic_m4004_op)--
    ['f90_div_main.ming', 'fn main() -> i64 {\n  let a: i64 = -7;\n  let b: i64 = 0;\n  let c: i64 = a / b;\n  return c;\n}\n', '整数除零:-7 / 0', 'std'],
    ['f90_mod_main.ming', 'fn main() -> i64 {\n  let a: i64 = -7;\n  let b: i64 = 0;\n  let c: i64 = a % b;\n  return c;\n}\n', '整数取模零:-7 % 0', 'std'],
    // -- i64 eligible 函数(§87 std 形态同款;main with io)--
    ['f90_div_elig.ming', 'fn hit(a: i64, b: i64) -> i64 {\n  return a / b;\n}\nfn main() with io {\n  print(str(hit(-7, 0)));\n}\n', '整数除零:-7 / 0', 'std'],
    ['f90_mod_elig.ming', 'fn hit(a: i64, b: i64) -> i64 {\n  return a % b;\n}\nfn main() with io {\n  print(str(hit(-7, 0)));\n}\n', '整数取模零:-7 % 0', 'std'],
    // -- u64 main 内联 if 条件形态(2^63 位型 i64 负 → 宿主 asUintN 重解释;无 io → main eligible)--
    ['f90_udiv_main.ming', 'fn main() -> i64 {\n  let a: u64 = 1u64 << 63u64;\n  if a / 0u64 > 18446744073709551615u64 { return 1; }\n  return 0;\n}\n', '整数除零:9223372036854775808 / 0', 'std'],
    ['f90_umod_main.ming', 'fn main() -> i64 {\n  let a: u64 = 1u64 << 63u64;\n  if a % 0u64 > 18446744073709551615u64 { return 1; }\n  return 0;\n}\n', '整数取模零:9223372036854775808 % 0', 'std'],
    // -- u64 eligible 函数(U64_MAX 形参穿越导入边界)--
    ['f90_udiv_elig.ming', 'fn hit(a: u64, b: u64) -> u64 {\n  return a / b;\n}\nfn main() with io {\n  print(str(hit(18446744073709551615u64, 0u64)));\n}\n', '整数除零:18446744073709551615 / 0', 'std'],
    ['f90_umod_elig.ming', 'fn hit(a: u64, b: u64) -> u64 {\n  return a % b;\n}\nfn main() with io {\n  print(str(hit(18446744073709551615u64, 0u64)));\n}\n', '整数取模零:18446744073709551615 % 0', 'std'],
    // -- Vec 下标复合赋值 v[0] /= 0(Assign Index 复合路径内联 emitCheckedOp,span = target.span;
    //    tree 与 wasm 首行相等,VM 1 列差预存不锁;cc C1 发射期拒绝该形态 → 不进 cc 断言)--
    ['f90_veccomp.ming', 'fn h(mut v: Vec[i64]) -> i64 {\n  v[0] /= 0;\n  return v[0];\n}\nfn main() with io {\n  let w: Vec[i64] = [10];\n  print(str(h(w)));\n}\n', '整数除零:10 / 0', 'vec'],
  ];
  forms90.forEach(([name, src, want, posKind], fi) => {
    const p = m90(name, src);
    const runs = runAll90(p);
    const ccR = ccAvail90 && posKind !== 'vec' ? cc90(p) : null;
    let ok = runs.every(r => r.code === 101 && (r.stderr ?? '').includes('M4004') && msg90(r) === want);
    if (posKind === 'std') {
      // 首行逐字一致(位置 + 消息;三腿 span 同源:tree e.span / VM 指令 span / wasm spanId)
      ok = ok && fl90(runs[0]) === fl90(runs[1]) && fl90(runs[0]) === fl90(runs[2])
        && fl90(runs[0]).startsWith(p + ':');
    } else if (posKind === 'vec') {
      // 消息已统一;tree 与 wasm 首行相等(同 target.span),VM 1 列差预存不锁
      ok = ok && fl90(runs[0]) === fl90(runs[2]);
    }
    // cc 腿(v0.83 PZ 门拆除后):M4004 四引擎消息逐字——std 形态首行(位置+消息)与 js 腿全等
    ok = ok && (!ccR || (ccR.code === 101 && (ccR.stderr ?? '').includes('M4004')));
    if (ccR && posKind === 'std') ok = ok && fl90(ccR) === fl90(runs[0]);
    check(`v90.${fi + 1}:M4004 消息四引擎逐字一致(${name.replace(/^f90_/, '').replace(/\.ming$/, '')}${posKind === 'vec' ? ',消息文本+tree/wasm 首行' : ',首行含位置'})` + (posKind === 'vec' ? '(cc C1 拒绝该形态,跳过)' : ' + cc 腿 101'),
      ok, `runs=${runs.map(r => `${r.code}:${JSON.stringify(fl90(r))}`).join(' | ')} cc=${ccR ? ccR.code + ':' + JSON.stringify(fl90(ccR)) : 'skip'}`);
  });

  // ---- v90.10:strict-wasm 零回归——除零 fn 仍 eligible 真实执行(新导入不破坏资格/实例化) ----
  {
    const p = m90('f90_strict.ming', 'fn hit(a: i64, b: i64) -> i64 {\n  return a / b;\n}\nfn main() with io {\n  print(str(hit(-7, 0)));\n}\n');
    const r = runMing(['run', p, '--strict-wasm'], { env: { MING_WASM_DEBUG: '1' } });
    check('v90.10:strict wasm M4004 fn 仍 eligible 真实执行(exit 101;无 REJECT/实例化失败,新导入不破坏资格)',
      r.code === 101 && (r.stderr ?? '').includes('[wasm] fn hit OK')
      && !(r.stderr ?? '').includes('REJECT') && !(r.stderr ?? '').includes('实例化失败')
      && msg90(r) === '整数除零:-7 / 0',
      `code=${r.code}:${JSON.stringify(fl90(r))} err=${JSON.stringify((r.stderr ?? '').split('\n').filter(l => l.includes('wasm')).join(' | ').slice(0, 160))}`);
  }

  // ---- #58 cc 残留收口(v90.11–v90.12):下标赋值越界写——四引擎首行逐字(target.span + 无读后缀) ----
  {
    const fl403 = (r) => {
      const ls = (r.stderr ?? '').split('\n');
      return ls.find(l => l.includes(': error M4003')) ?? ls[0] ?? '';
    };
    // main 内联(main with io → js 腿走 interp 写 flavor;cc 走 ming_vec_set)——
    // 修复前 cc = 语句首列(4:3 vs tree/VM/wasm 4:4)+ 消息带 "(用 .get(i) 返回 Option)" 读后缀
    const p1 = m90('f90_oob_main.ming', 'fn main() with io {\n  let mut v: Vec[i64] = [1, 2, 3];\n  let i: i64 = 5;\n  v[i] = 9;\n}\n');
    const runs1 = runAll90(p1);
    const ccR1 = ccAvail90 ? cc90(p1) : null;
    const ok1 = runs1.every(r => r.code === 101 && (r.stderr ?? '').includes('M4003')
      && (r.stderr ?? '').includes('索引越界:长度 3,访问 5')
      && !(r.stderr ?? '').includes('(用 .get(i) 返回 Option)')
      && fl403(runs1[0]) === fl403(runs1[1]) && fl403(runs1[0]) === fl403(runs1[2]))
      && (!ccR1 || (ccR1.code === 101 && fl403(ccR1) === fl403(runs1[0])));
    check('v90.11:#58 下标赋值越界写(main 内联)——四引擎首行逐字(位置=target.span + 消息无读后缀),cc 旧语句列/读后缀消除',
      ok1, `runs=${runs1.map(r => `${r.code}:${JSON.stringify(fl403(r))}`).join(' | ')} cc=${ccR1 ? ccR1.code + ':' + JSON.stringify(fl403(ccR1)) : 'skip'}`);

    // eligible 函数(mut Vec[i64] 形参)——wasm 腿真实经 panic_m4003w(写 flavor 无后缀),cc 走 ming_vec_set;
    // 附加 C 产物白盒:ming_vec_set 写消息无读后缀,ming_vec_get 读 flavor 后缀保留(interp.js:889/1044 口径)
    const p2 = m90('f90_oob_elig.ming', 'fn h(mut v: Vec[i64]) -> i64 {\n  v[5] = 9;\n  return 0;\n}\nfn main() with io {\n  let w: Vec[i64] = [1, 2];\n  print(str(h(w)));\n}\n');
    const runs2 = runAll90(p2);
    const ccR2 = ccAvail90 ? cc90(p2) : null;
    const ok2 = runs2.every(r => r.code === 101 && (r.stderr ?? '').includes('M4003')
      && (r.stderr ?? '').includes('索引越界:长度 2,访问 5')
      && !(r.stderr ?? '').includes('(用 .get(i) 返回 Option)')
      && fl403(runs2[0]) === fl403(runs2[1]) && fl403(runs2[0]) === fl403(runs2[2]))
      && (!ccR2 || (ccR2.code === 101 && fl403(ccR2) === fl403(runs2[0])));
    let wbDetail = '';
    let wbOk = true;
    if (ccAvail90) {
      const ccDir = path.join(dir90, 'ccout');
      fs.rmSync(ccDir, { recursive: true, force: true });
      const rc = runMing(['cc', p2, '--emit-c', '--out', ccDir]);
      const code = (() => { try { return fs.readFileSync(path.join(ccDir, 'f90_oob_elig.c'), 'utf8'); } catch { return ''; } })();
      const m4003 = code.split('\n').filter(l => l.includes('error M4003'));
      const setMsg = m4003.filter(l => l.includes('v->n, i)'));
      const getMsg = m4003.filter(l => l.includes('v.n, i)'));
      wbOk = rc.code === 0 && code !== '' && m4003.length === 3
        && setMsg.length === 1 && !setMsg[0].includes('(用 .get(i) 返回 Option)')
        && getMsg.length === 1 && getMsg[0].includes('(用 .get(i) 返回 Option)');
      wbDetail = ` emit=${rc.code} setMsg=${JSON.stringify((setMsg[0] ?? '').slice(0, 140))}`;
      fs.rmSync(ccDir, { recursive: true, force: true });
    }
    check('v90.12:#58 下标赋值越界写(eligible fn)——wasm panic_m4003w 写 flavor + cc ming_vec_set 同口径,四引擎首行逐字 + C 产物白盒(vec_set 无读后缀/vec_get 保留)',
      ok2 && wbOk, `runs=${runs2.map(r => `${r.code}:${JSON.stringify(fl403(r))}`).join(' | ')} cc=${ccR2 ? ccR2.code + ':' + JSON.stringify(fl403(ccR2)) : 'skip'}${wbDetail}`);
  }

  // ---- N-61.2 卫生件(v90.13–v90.14):tryWasm 解包前 clone——checker 原始 sig 零污染 ----
  {
    const { Checker } = await import('../src/checker.js');
    const { compile } = await import('../src/compiler.js');
    const sigShape90 = (name, src) => {
      const p = m90(name, src);
      const c = new Checker(p, () => src);
      const result = c.run();
      const errs = result.diags.filter(d => d.severity === 'error');
      if (errs.length) return { err: errs[0].code };
      // 编译前快照 checker 原始 sig(deep-equal 口径 = JSON 序列化全等)
      const snap = new Map();
      for (const mod of c.modules) for (const [n, e] of mod.items) if (e.sig) snap.set(n, JSON.stringify(e.sig));
      const compiled = compile(result);
      const polluted = [];
      for (const mod of c.modules) for (const [n, e] of mod.items) if (e.sig && snap.get(n) !== JSON.stringify(e.sig)) polluted.push(n);
      const probe = compiled.functions.find(f => f.name === 'probe');
      return { polluted, probeSig: JSON.stringify(probe?.entry?.sig?.params?.[0]?.type ?? null), wasm: compiled.wasm ? 1 : 0 };
    };
    // v88.11a 同款语料(零校准锚点):compiled.functions 侧 sig 形状与 v0.61–v0.82 原地解包逐字相同
    const a1 = sigShape90('f90_sig_map.ming', 'fn probe(m: Untrusted[Map[str, str]]) -> i64 { return m.len(); }\nfn main() -> i64 with io { print(0); return 0; }\n');
    const a2 = sigShape90('f90_sig_vec.ming', 'fn probe(v: Vec[Untrusted[str]]) -> i64 { return v.len(); }\nfn main() -> i64 with io { print(0); return 0; }\n');
    check('v90.13:N-61.2 clone 零行为变化——v88.11a sig 形状白盒零校准存活(Untrusted[Map] → 裸 Map;Vec[Untrusted[str]] 保持 vec<untrusted>)+ checker 原始 sig 零污染(成功路径)',
      a1.polluted?.length === 0 && a2.polluted?.length === 0
      && a1.probeSig === '{"k":"map","kt":{"k":"str"},"vt":{"k":"str"}}'
      && a2.probeSig === '{"k":"vec","el":{"k":"untrusted","el":{"k":"str"}}}',
      `a1=${a1.err ?? JSON.stringify({ p: a1.polluted, s: a1.probeSig })} a2=${a2.err ?? JSON.stringify({ p: a2.polluted, s: a2.probeSig })}`);
    // 失败路径(wasm 整体回落,unwrap 循环照跑):clone 语义同款——checker 原始 sig 仍零污染
    const b1 = sigShape90('f90_sig_fail.ming', 'fn probe(m: Untrusted[Map[str, str]]) -> i64 { return m.len(); }\nfn main() -> i64 with io { let s = "x"; print(s + "!"); return 0; }\n');
    check('v90.14:N-61.2 clone 失败路径——wasm 回落(无产物)时 checker 原始 sig 仍与调用前 deep-equal',
      b1.polluted?.length === 0 && b1.wasm === 0,
      `b1=${b1.err ?? JSON.stringify({ p: b1.polluted, wasm: b1.wasm })}`);
  }

  // ---- 零回归锚点(v90.15):v0.81 M4002 矩阵(§87)抽 2 条重断言——panic_m4002_op 通道逐字存活 ----
  {
    const fl402 = (r) => {
      const ls = (r.stderr ?? '').split('\n');
      return ls.find(l => l.includes(': error M4002')) ?? ls[0] ?? '';
    };
    const anchors90 = [
      ['f90_m2_add.ming', 'fn f(a: i64, b: i64) -> i64 { return a + b; }\nfn main() with io { print(str(f(9223372036854775807, 1))); }\n', '整数+溢出:9223372036854775807 + 1 超出 i64 范围'],
      ['f90_m2_divovf.ming', 'fn f(a: i64, b: i64) -> i64 { return a / b; }\nfn main() with io { print(str(f(-9223372036854775808, -1))); }\n', '整数除法溢出:-9223372036854775808 / -1'],
    ];
    const results = anchors90.map(([name, src, want]) => {
      const p = m90(name, src);
      const runs = runAll90(p);
      const ccR = ccAvail90 ? cc90(p) : null;
      const ok = runs.every(r => r.code === 101 && (r.stderr ?? '').includes('M4002')
        && /^.* error M4002\[integer-overflow\]: (.*)$/.exec(fl402(r))?.[1] === want)
        && fl402(runs[0]) === fl402(runs[1]) && fl402(runs[0]) === fl402(runs[2])
        && (!ccR || (ccR.code === 101 && fl402(ccR) === fl402(runs[0])));
      return { ok, detail: `${path.basename(p)} runs=${runs.map(r => `${r.code}:${JSON.stringify(fl402(r))}`).join(' | ')} cc=${ccR ? ccR.code + ':' + JSON.stringify(fl402(ccR)) : 'skip'}` };
    });
    check('v90.15:零回归锚点——§87 M4002 形态重断言四腿逐字×2(add 溢出 + 除法溢出;panic_m4002_op 通道不受 M4004 扩面影响)',
      results.every(r => r.ok), results.map((r, i) => `[${i + 1}] ${r.detail}`).join('\n'));
  }

  // ---- v90.16(白盒):导入表尾部追加正确(TI+18)+ 泛化导入保留(AOT 兼容) ----
  {
    const { Checker } = await import('../src/checker.js');
    const { compile } = await import('../src/compiler.js');
    const src = 'fn f(a: i64, b: i64) -> i64 { return a / b; }\nfn main() with io { print(str(f(1, 2))); }\n';
    const p = m90('f90_imports.ming', src);
    const c = new Checker(p, () => src);
    const result = c.run();
    const compiled = compile(result);
    const bytes = compiled?.wasm?.bytes ?? null;
    let imports = null;
    if (bytes) {
      const mod = new WebAssembly.Module(bytes); // 构造成功 = 模块校验通过(新导入签名合法)
      imports = WebAssembly.Module.imports(mod);
    }
    const last = imports ? imports[imports.length - 1] : null;
    check('v90.16(白盒):导入表尾部追加——末位 = ming/panic_m4004_op;panic_m4004 保留索引 2;panic_m4004* 恰 2 个;panic_m4002 保留索引 1;模块校验通过',
      !!bytes && !!imports && last?.module === 'ming' && last?.name === 'panic_m4004_op'
      && imports[2]?.module === 'ming' && imports[2]?.name === 'panic_m4004'
      && imports.filter(i => i.name.startsWith('panic_m4004')).length === 2
      && imports[1]?.module === 'ming' && imports[1]?.name === 'panic_m4002'
      && imports.filter(i => i.name.startsWith('panic_m4002')).length === 2,
      `nImport=${imports ? imports.length : 'null'} last=${JSON.stringify(last ?? null)} idx1=${imports ? JSON.stringify(imports[1] ?? null) : 'null'} idx2=${imports ? JSON.stringify(imports[2] ?? null) : 'null'}`);
  }
  // ---- §90-END
}

