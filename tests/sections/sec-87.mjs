// ===================== 87. v0.81:wasm M4002 消息口径统一(N-65.4) =====================
secBegin('87');
// 文件所有权:§87 = 本区全部用例。实现面仅 src/vm.js(宿主导入 panic_m4002_op)+ src/wasm.js
// (导入表尾部追加 TI+17;emitCheckedOp/emitCheckedOpU/Unary 共 13 个 M4002 调用点切换);
// tree/VM(interp.js/compiler.js)零改动——消息模板单一事实参考在 interp.js
// (panicOverflow/intBinSlow/negSlow),tree/VM 消息逐字不变,既有测试除 v63.37 的
// wasm 泛化文案锁定行(分支 a 统一后必然翻转)外零校准。
// 分支裁决(架构师合同 plan §4.12.5):**分支 a**。成本评估证据:每个 M4002 检查点的
// 操作数都已在 scratch0(a)/scratch1(b) 槽(emitCheckedOp/emitCheckedOpU 头注槽位合同;
// 检查点处 s0/s1 未被冲掉——+/-/* 先落回绕值到 scratch2 再检查,除法/移位检查先于结果写入)
// ——携带穿越导入边界 = 尾部追加 1 条导入 + 实参压栈,
// 零二进制布局改动、零计费改动、零资格语义改动(§v87.20 锁定),不触碰 wasm 签名/槽位/
// locals(未触发 plan §4.3.8/§5.1 前置条件)。旧 AOT 产物(dist 内容寻址缓存)按名解析导入,
// 泛化导入 panic_m4002 保留(索引 1 不删,新生成模块不再调用)——v87.22 白盒锁定。
// 残留(如实登记,不预支):① N-65.4 同族 **cc eligible 函数**泛化口径——**已于本版
// 架构师收口**(cbackend.js ctx.specific 门拆除,M4002 四引擎逐字;v39 fullLine 翻回
// true + v63.40 断言翻转同步落盘);② **M4004 除零/取模零**同族分歧——**已于 v0.83
// 收口**(§4.13.4 P1.1:panic_m4004_op TI+18 尾部追加 + cc PZ 门拆除,除零/取模零
// × i64/u64 四引擎逐字;v87.22 "末位"断言随追加位移已理由化校准,白盒承接见 §90 v90.16);
// ③ 取负溢出 tree 位置 <unknown>:0:0
// (interp.js negSlow 不带 span,VM/wasm/cc 带位置)——**已于 v0.83 修复**(negSlow 补 span
// 参数,调用点接 e.span;§87 'neg' 分支断言同步解锁为四腿位置一致,零消息校准)。
// fuzz 实测:norm 只比对诊断码不含消息文本(fuzz.mjs:373),双种子(44044/777)×25 全绿。
{
  const dir87 = path.join(TMP, 'v81');
  fs.mkdirSync(dir87, { recursive: true });
  const m87 = (name, src) => { const f = path.join(dir87, name); fs.writeFileSync(f, src, 'utf8'); return f; };
  const flags87 = ['', '--no-wasm', '--tree'];
  const runAll87 = (p) => flags87.map(f => runMing(f ? ['run', p, f] : ['run', p]));
  const fl87 = (r) => {
    // panic 首行 = 含 ": error M4002" 的第一行(stderr 首行在 MING_WASM_DEBUG=1 下是 [wasm] 探测行)
    const ls = (r.stderr ?? '').split('\n');
    return ls.find(l => l.includes(': error M4002')) ?? ls[0] ?? '';
  };
  // 消息文本 = 首行去掉 "<file>:<line>:<col>: error M4002[integer-overflow]: " 头
  const msg87 = (r) => {
    const m = /^(.*? error M4002\[integer-overflow\]: )(.*)$/.exec(fl87(r));
    return m ? m[2] : '(no-m4002:' + fl87(r).slice(0, 90) + ')';
  };
  const fmt87 = (runs) => runs.map(r => `${r.code}:${JSON.stringify(fl87(r))}`).join(' | ');
  const strict87 = (p) => runMing(['run', p, '--strict-wasm'], { env: { MING_WASM_DEBUG: '1' } });
  const cc87 = (p) => runMing(['cc', p]);
  const ccAvail87 = (() => {
    if (process.env.MING_CC && fs.existsSync(process.env.MING_CC)) return true;
    for (const c of ['C:/w64devkit/bin/gcc.exe', 'C:/mingw64/bin/gcc.exe', 'C:/msys64/mingw64/bin/gcc.exe', 'C:/TDM-GCC-64/bin/gcc.exe']) {
      if (fs.existsSync(c)) return true;
    }
    return spawnSync('gcc', ['--version'], { encoding: 'utf8', timeout: 15000 }).status === 0;
  })();

  // ---- 溢出形态矩阵 × 引擎腿(v87.1–v87.18) ----
  // 每形态:tree/--no-wasm/默认(wasm) 三腿 exit 101 + M4002 + 消息文本逐字一致;
  // posKind='std'/'neg' 断言三腿**首行**(位置+消息)逐字一致(neg 的 tree 位置缺口
  // 已于 v0.83 由 negSlow span 修复,四腿解锁;'vec' 仍有 vec 的 VM 1 列差预存缺口
  // 只锁消息文本,位置不锁——将来修复零校准)。
  // cc 腿(有编译器时):v0.81 N-65.4 架构师收口后 M4002 四引擎逐字——std 形态首行全等,
  // neg 形态消息同锁(位置与 tree 同源缺口)。
  const forms87 = [
    // -- 有符号 i64(emitCheckedOp;eligible 函数内溢出,wasm 腿经 panic_m4002_op)--
    ['f87_add_p.ming', ['fn f(a: i64, b: i64) -> i64 { return a + b; }', 'fn main() with io { print(str(f(9223372036854775807, 1))); }'], '整数+溢出:9223372036854775807 + 1 超出 i64 范围', 'std'],
    ['f87_add_n.ming', ['fn f(a: i64, b: i64) -> i64 { return a + b; }', 'fn main() with io { print(str(f(-9223372036854775807, -2))); }'], '整数+溢出:-9223372036854775807 + -2 超出 i64 范围', 'std'],
    ['f87_sub.ming', ['fn f(a: i64, b: i64) -> i64 { return a - b; }', 'fn main() with io { print(str(f(-9223372036854775807, 2))); }'], '整数-溢出:-9223372036854775807 - 2 超出 i64 范围', 'std'],
    ['f87_mul.ming', ['fn f(a: i64, b: i64) -> i64 { return a * b; }', 'fn main() with io { print(str(f(9223372036854775807, 2))); }'], '整数*溢出:9223372036854775807 * 2 超出 i64 范围', 'std'],
    ['f87_mul_min.ming', ['fn f(a: i64, b: i64) -> i64 { return a * b; }', 'fn main() with io { print(str(f(-9223372036854775808, -1))); }'], '整数*溢出:-9223372036854775808 * -1 超出 i64 范围', 'std'],
    ['f87_div.ming', ['fn f(a: i64, b: i64) -> i64 { return a / b; }', 'fn main() with io { print(str(f(-9223372036854775808, -1))); }'], '整数除法溢出:-9223372036854775808 / -1', 'std'],
    ['f87_shl_rng.ming', ['fn f(a: i64, b: i64) -> i64 { return a << b; }', 'fn main() with io { print(str(f(1, 64))); }'], '移位位数 64 越界(必须在 0..63)', 'std'],
    ['f87_shl_ng.ming', ['fn f(a: i64, b: i64) -> i64 { return a << b; }', 'fn main() with io { print(str(f(1, -1))); }'], '移位位数 -1 越界(必须在 0..63)', 'std'],
    ['f87_shr_rng.ming', ['fn f(a: i64, b: i64) -> i64 { return a >> b; }', 'fn main() with io { print(str(f(1, 64))); }'], '移位位数 64 越界(必须在 0..63)', 'std'],
    ['f87_shl_bits.ming', ['fn f(a: i64, b: i64) -> i64 { return a << b; }', 'fn main() with io { print(str(f(3, 62))); }'], '整数<<溢出:3 << 62 超出 i64 范围', 'std'],
    // 取负 i64::MIN(kind 5)。v0.83 negSlow 补 span 后 tree 位置与 wasm/VM/cc 同源一致
    // (一元负号 e.span,compiler UN 指令同 span),四腿位置断言解锁。
    ['f87_neg.ming', ['fn f(a: i64) -> i64 { return -a; }', 'fn main() with io { print(str(f(-9223372036854775808))); }'], '整数取负溢出:--9223372036854775808 超出范围', 'neg'],
    // eligible 函数内复合赋值 x += 1(Assign → emitCheckedOp 路径,VM ADDI 同消息模板)
    ['f87_incr.ming', ['fn g(a: i64) -> i64 { let mut x = a; x += 1; return x; }', 'fn main() with io { print(str(g(9223372036854775807))); }'], '整数+溢出:9223372036854775807 + 1 超出 i64 范围', 'std'],
    // -- u64(emitCheckedOpU;宿主 BigInt.asUintN 重解释,与 tree 的 u64 display 一致)--
    ['f87_uadd.ming', ['fn f(a: u64, b: u64) -> u64 { return a + b; }', 'fn main() with io { print(str(f(18446744073709551615u64, 1u64))); }'], '整数+溢出:18446744073709551615 + 1 超出 i64u 范围', 'std'],
    ['f87_usub.ming', ['fn f(a: u64, b: u64) -> u64 { return a - b; }', 'fn main() with io { print(str(f(0u64, 1u64))); }'], '整数-溢出:0 - 1 超出 i64u 范围', 'std'],
    ['f87_umul.ming', ['fn f(a: u64, b: u64) -> u64 { return a * b; }', 'fn main() with io { print(str(f(9223372036854775808u64, 2u64))); }'], '整数*溢出:9223372036854775808 * 2 超出 i64u 范围', 'std'],
    ['f87_ushl.ming', ['fn f(a: u64, b: u64) -> u64 { return a << b; }', 'fn main() with io { print(str(f(3u64, 63u64))); }'], '整数<<溢出:3 << 63 超出 i64u 范围', 'std'],
    ['f87_ushr.ming', ['fn f(a: u64, b: u64) -> u64 { return a >> b; }', 'fn main() with io { print(str(f(1u64, 64u64))); }'], '移位位数 64 越界(必须在 0..63)', 'std'],
    // -- Vec 下标复合赋值 v[0] += 1(Assign Index 复合路径内联 emitCheckedOp,span = target.span;
    //    tree 与 wasm 同位,VM 直译路径预存 1 列差——只锁消息文本与 tree/wasm 首行相等)--
    ['f87_veccomp.ming', ['fn h(mut v: Vec[i64]) -> i64 { v[0] = 9223372036854775807; v[0] += 1; return v[0]; }', 'fn main() with io { let w: Vec[i64] = [0]; print(str(h(w))); }'], '整数+溢出:9223372036854775807 + 1 超出 i64 范围', 'vec'],
  ];
  forms87.forEach(([name, lines, want, posKind], fi) => {
    const p = m87(name, lines.join('\n') + '\n');
    const runs = runAll87(p);
    // cc 腿:vec 下标复合赋值形态 cc C1 发射期拒绝(exit 1,登记形态)→ 不进 cc 断言
    const ccR = ccAvail87 && posKind !== 'vec' ? cc87(p) : null;
    let ok = runs.every(r => r.code === 101 && (r.stderr ?? '').includes('M4002') && msg87(r) === want);
    if (posKind === 'std') {
      // 首行逐字一致(位置 + 消息;三腿 span 同源:tree e.span / VM 指令 span / wasm spanId)
      // 腿序 runs[0]=默认(wasm) runs[1]=--no-wasm(VM) runs[2]=--tree
      ok = ok && fl87(runs[0]) === fl87(runs[1]) && fl87(runs[0]) === fl87(runs[2])
        && fl87(runs[0]).startsWith(p + ':1:');
    } else if (posKind === 'neg') {
      // v0.83 解锁:tree negSlow 带 span(一元负号 e.span)→ 四腿位置一致(原 wasm/VM
      // 相等 + tree <unknown> 预存缺口已闭合;消息文本逐字不变零校准)
      ok = ok && fl87(runs[0]) === fl87(runs[1]) && fl87(runs[0]) === fl87(runs[2])
        && fl87(runs[0]).startsWith(p + ':1:30:');
    } else if (posKind === 'vec') {
      // 消息已统一;tree 与 wasm 首行相等(同 target.span),VM 1 列差预存不锁
      ok = ok && fl87(runs[0]) === fl87(runs[2]) && fl87(runs[0]).startsWith(p + ':1:');
    }
    // cc 腿(v0.81 N-65.4 架构师收口 cbackend 后):M4002 四引擎消息逐字——std/neg 形态
    // 首行(位置+消息)与 js 腿全等(neg 位置 v0.83 tree 补 span 后四腿同源一致)
    ok = ok && (!ccR || (ccR.code === 101 && (ccR.stderr ?? '').includes('M4002')));
    if (ccR) {
      if (posKind === 'std' || posKind === 'neg') ok = ok && fl87(ccR) === fl87(runs[0]);
      else ok = ok && msg87(ccR) === want;
    }
    check(`v87.${fi + 1}:M4002 消息三引擎逐字一致(${name.replace(/^f87_/, '').replace(/\.ming$/, '')}${posKind === 'vec' ? ',消息文本' : ',首行含位置'})` + (posKind === 'vec' ? '(cc C1 拒绝该形态,跳过)' : ' + cc 腿 101'),
      ok, `runs=${fmt87(runs)} cc=${ccR ? ccR.code + ':' + JSON.stringify(fl87(ccR)) : 'skip'}`);
  });

  // ---- v87.19:main 内联溢出——四腿(tree/VM/wasm-main 兜底/cc main)首行逐字一致 ----
  // main 带 io 不 eligible → 默认腿走 VM 兜底(本就具体口径);cc main = specific(specific=true)。
  {
    const p = m87('f87_main_inline.ming', 'fn main() with io { let m = i64.max_value(); print(str(m + 1)); }\n');
    const runs = runAll87(p);
    const ccR = ccAvail87 ? cc87(p) : null;
    const want = '整数+溢出:9223372036854775807 + 1 超出 i64 范围';
    const ok = runs.every(r => r.code === 101 && msg87(r) === want)
      && fl87(runs[0]) === fl87(runs[1]) && fl87(runs[0]) === fl87(runs[2])
      && (!ccR || (ccR.code === 101 && msg87(ccR) === want && fl87(ccR) === fl87(runs[0])));
    check('v87.19:main 内联 +1 溢出——三腿首行逐字 + cc main 具体口径同位同文(四腿一致)',
      ok, `runs=${fmt87(runs)} cc=${ccR ? ccR.code + ':' + JSON.stringify(fl87(ccR)) : 'skip'}`);
  }

  // ---- v87.20/v87.21:strict-wasm 语义零回归(资格/实例化不受新导入影响) ----
  {
    const pok = m87('f87_strict_ok.ming', 'fn f(a: i64, b: i64) -> i64 { return a * 2 + (b << 1); }\nfn main() with io { print(str(f(3, 4))); }\n');
    const sok = strict87(pok);
    check('v87.20:strict wasm 资格零回归——算术 fn 仍 eligible([wasm] fn f OK,无 REJECT/实例化失败),exit 0 输出 14',
      sok.code === 0 && sok.stdout === '14\n' && (sok.stderr ?? '').includes('[wasm] fn f OK')
      && !(sok.stderr ?? '').includes('REJECT') && !(sok.stderr ?? '').includes('实例化失败'),
      `code=${sok.code} out=${JSON.stringify(sok.stdout)} err=${JSON.stringify((sok.stderr ?? '').split('\n').filter(l => l.includes('wasm')).join(' | ').slice(0, 160))}`);
    const povf = m87('f87_strict_ovf.ming', 'fn f(a: i64) -> i64 { return a + 1; }\nfn main() with io { print(str(f(9223372036854775807))); }\n');
    const sovf = strict87(povf);
    // strict 下 eligible>0 且模块健康 → 程序真实执行 panic exit 101;若导入扩展破坏
    // 编码/实例化 → wasm 回落 → exit 2(本断言同时证明溢出检查仍在 wasm 腿内执行)
    check('v87.21:strict wasm 溢出 fn 仍 eligible 真实执行(exit 101 + 具体文案;非 exit 2 回落)',
      sovf.code === 101 && (sovf.stderr ?? '').includes('M4002') && msg87(sovf) === '整数+溢出:9223372036854775807 + 1 超出 i64 范围',
      `code=${sovf.code}:${JSON.stringify(fl87(sovf))}`);
  }

  // ---- v87.22(白盒):导入表尾部追加正确(TI+17)+ 旧导入保留(AOT 兼容) ----
  // §32 同款单次编译白盒:Checker → compile → compiled.wasm.bytes → WebAssembly.Module.imports
  // (按导入节序返回)。尾部追加 = panic_m4002_op;panic_m4002 仍在索引 1
  // (v0.63 G1 教训:只追加不插删,tick/panic×2/math 基址算式零漂移);panic_m4002* 恰 2 个。
  // 旧 AOT 产物兼容 = 泛化导入保留 + 宿主 vm.js 同名条目保留(按名解析,新产物多 1 条导入
  // 对旧宿主不可见;旧产物在新宿主实例化所需的 panic_m4002 仍提供)。
  // v0.83 校准(理由化,§4.13.4 P1.1):M4004 同族统一按同款形态尾部追加 panic_m4004_op
  // (TI+18)——"末位 = panic_m4002_op" 的锁定随追加自然位移为"倒数第二位",末位易主
  // panic_m4004_op(其白盒锁定由 §90 v90.16 承接:末位/索引 2/计数逐项)。本行只校准
  // 位移,不改保护强度(panic_m4002_op 位置 + 两个泛化导入的保留语义逐字保留)。
  {
    const { Checker } = await import('../src/checker.js');
    const { compile } = await import('../src/compiler.js');
    const src = 'fn f(a: i64, b: i64) -> i64 { return a + b; }\nfn main() with io { print(str(f(1, 2))); }\n';
    const p = m87('f87_imports.ming', src);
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
    const prev = imports ? imports[imports.length - 2] : null;
    check('v87.22(白盒):导入表尾部追加——panic_m4002_op 在末位前列(v0.83 后倒数第二,末位 = panic_m4004_op);panic_m4002 保留索引 1;panic_m4002* 恰 2 个;模块校验通过',
      !!bytes && !!imports && prev?.module === 'ming' && prev?.name === 'panic_m4002_op'
      && last?.module === 'ming' && last?.name === 'panic_m4004_op'
      && imports[1]?.module === 'ming' && imports[1]?.name === 'panic_m4002'
      && imports.filter(i => i.name.startsWith('panic_m4002')).length === 2,
      `nImport=${imports ? imports.length : 'null'} last=${JSON.stringify(last ?? null)} prev=${JSON.stringify(prev ?? null)} idx1=${imports ? JSON.stringify(imports[1] ?? null) : 'null'}`);
  }
  // ---- §87-END
}

