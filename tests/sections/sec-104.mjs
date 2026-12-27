secBegin('104');
{
  const dir104 = path.join(TMP, 'v104');
  fs.mkdirSync(dir104, { recursive: true });
  const mk104 = (name, src) => { const f = path.join(dir104, name); fs.writeFileSync(f, src); return f; };
  const runOpt104 = (f, extra = []) => runMing(['run', f, ...extra]);
  const runNoOpt104 = (f, extra = []) => runMing(['run', f, '--no-opt', ...extra]);
  const runStats104 = (f, extra = []) => runMing(['run', f, ...extra], { env: { MING_STATS: '1' } });
  const statsOf104 = (r) => {
    const lines = (r.stderr ?? '').split('\n').filter((l) => l.trim() !== '');
    const last = lines[lines.length - 1];
    if (last && last.startsWith('{')) { try { return JSON.parse(last); } catch { return null; } }
    return null;
  };
  const mkProj104 = (name, src) => {
    const d = path.join(dir104, name);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'ming.toml'), `[project]\nname = "${name}"\nversion = "0.1.0"\nentry = "main.ming"\n`);
    fs.writeFileSync(path.join(d, 'main.ming'), src);
    return d;
  };
  // build/dist 直连 spawn 的洁净 env(v0.94 审查 m3 同款剥离;需要注入的用例显式传)
  const baseEnv104 = { ...process.env };
  delete baseEnv104.MING_NO_OPT;
  delete baseEnv104.MING_WASM_STRICT;

  // 1) 折叠矩阵:整数/f64/字符串/比较/一元/&&与|| 字面量/跨 Call 不折叠 × 12 形态,
  //    默认(优化开)/--no-opt/--tree 三腿 stdout 逐字一致且等于黄金期望。
  {
    const f = mk104('v104_fold.ming', [
      'fn main() with io {',
      '    print(1 + 2 * 3);',
      '    print(10 - 4 / 2);',
      '    print(1.5 + 2.5);',
      '    print(2.0 * 3.5);',
      '    print("a" + "b");',
      '    print(1 < 2);',
      '    print(3 == 3);',
      '    print(-(5));',
      '    print(!true);',
      '    print(true && false);',
      '    print(false || true);',
      '    print(str(2 * 21) + "!");',
      '}',
    ].join('\n'));
    const on = runOpt104(f);
    const off = runNoOpt104(f);
    const tree = runOpt104(f, ['--tree']);
    const golden = '7\n8\n4.0\n7.0\nab\ntrue\ntrue\n-5\nfalse\nfalse\ntrue\n42!\n';
    check('v104.1:折叠矩阵 12 形态三腿逐字(int 算术/f64/str 拼接/比较/一元/&&|| 字面量/跨 Call 不折叠;on=off=tree=黄金)',
      on.code === 0 && off.code === 0 && tree.code === 0 && on.stdout === golden && off.stdout === golden && tree.stdout === golden,
      `on=${on.code}/${JSON.stringify(on.stdout.slice(0, 40))} offEq=${off.stdout === on.stdout} treeEq=${tree.stdout === on.stdout}`);
  }

  // 2) 溢出不折叠:2147483647i32 + 1i32 仍 M4002,on/off stderr(位置+消息)逐字一致。
  {
    const f = mk104('v104_ovf.ming', [
      'fn main() with io {',
      '    let a = 2147483647i32 + 1i32;',
      '    print(str(a));',
      '}',
    ].join('\n'));
    const on = runOpt104(f);
    const off = runNoOpt104(f);
    check('v104.2:溢出不折叠——2147483647i32+1i32 两态均 exit 101 M4002 且 stderr 逐字(位置 2:27 含消息)',
      on.code === 101 && off.code === 101 && on.stderr === off.stderr && on.stderr.includes('M4002') && on.stderr.includes('整数+溢出:2147483647 + 1 超出 i32 范围'),
      `on=${on.code}/${JSON.stringify(on.stderr.split('\n')[0])} offEq=${off.stderr === on.stderr}`);
  }

  // 3) 除零不折叠(两形态):1 / 0 与 7 % 0 仍 M4004,位置逐字。
  {
    const f = mk104('v104_div0.ming', 'fn main() with io { let a = 1 / 0; print(str(a)); }');
    const f2 = mk104('v104_mod0.ming', 'fn main() with io { let a = 7 % 0; print(str(a)); }');
    const on = runOpt104(f);
    const off = runNoOpt104(f);
    const on2 = runOpt104(f2);
    const off2 = runNoOpt104(f2);
    check('v104.3:除零/模零不折叠——两态均 exit 101 M4004 且 stderr 逐字(整数除零:1 / 0;整数取模零:7 % 0)',
      on.code === 101 && off.code === 101 && on.stderr === off.stderr && on.stderr.includes('整数除零:1 / 0')
      && on2.code === 101 && off2.code === 101 && on2.stderr === off2.stderr && on2.stderr.includes('整数取模零:7 % 0'),
      `div=${on.code}/${JSON.stringify(on.stderr.split('\n')[0])} mod=${on2.code}/${JSON.stringify(on2.stderr.split('\n')[0])}`);
  }

  // 4) 移位越界不折叠:1i64 << 100 仍 M4002(移位位数 100 越界),位置逐字。
  {
    const f = mk104('v104_shift.ming', 'fn main() with io { let a = 1i64 << 100; print(str(a)); }');
    const on = runOpt104(f);
    const off = runNoOpt104(f);
    check('v104.4:移位越界不折叠——两态均 exit 101 M4002 且 stderr 逐字(移位位数 100 越界(必须在 0..63))',
      on.code === 101 && off.code === 101 && on.stderr === off.stderr && on.stderr.includes('移位位数 100 越界(必须在 0..63)'),
      `on=${on.code}/${JSON.stringify(on.stderr.split('\n')[0])}`);
  }

  // 5) 分支裁剪:if false/true 两分支 + while false,on/off/tree 输出逐字一致
  //    且 MING_STATS instr 减少(死分支指令被 P2/P3 删除)。
  {
    const f = mk104('v104_prune.ming', [
      'fn main() with io {',
      '    if false { print("dead"); } else { print(1); }',
      '    if true { print(2); } else { print("dead2"); }',
      '    while false { print("dead3"); }',
      '    print("end");',
      '}',
    ].join('\n'));
    const on = runOpt104(f);
    const off = runNoOpt104(f);
    const tree = runOpt104(f, ['--tree']);
    const sOn = statsOf104(runStats104(f));
    const sOff = statsOf104(runStats104(f, ['--no-opt']));
    check('v104.5:分支裁剪——输出三腿逐字(1\\n2\\nend\\n)且 instr(on) < instr(off)(P2 裁剪 + P3 死分支删除:JUMP 终结可达性使恒假分支体真被删)',
      on.code === 0 && off.code === 0 && tree.code === 0 && on.stdout === '1\n2\nend\n' && off.stdout === on.stdout && tree.stdout === on.stdout
      && sOn !== null && sOff !== null && sOn.instr < sOff.instr,
      `on=${on.code}/${JSON.stringify(on.stdout)} instr=${sOn?.instr}/${sOff?.instr}`);
  }

  // 6) DCE:return/break 之后(及 JUMP 终结可达性)、while false 体的死代码删除,输出与 panic 面
  //    逐字,instr 减少(v0.94 审查 m1:JUMP 终结;m3:补 return 形态;NOTE-1:panic 是 builtin
  //    CALL 非 PANICX——panic 调用后的死代码保守保留,不在本测试断言内)。
  {
    const f = mk104('v104_dce.ming', [
      'fn early(n: i64) -> i64 with io {',
      '    if n > 0 {',
      '        return 1;',
      '        print("dead-after-return");',
      '    }',
      '    2',
      '}',
      'fn main() with io {',
      '    while false { print("dead"); }',
      '    let mut i = 0;',
      '    while true {',
      '        i += 1;',
      '        break;',
      '        print("dead-after-break");',
      '    }',
      '    print("a" + str(i));',
      '    print(str(early(1)));',
      '    print(str(early(0)));',
      '    panic("boom");',
      '    print("dead2");',
      '}',
    ].join('\n'));
    const on = runOpt104(f);
    const off = runNoOpt104(f);
    const sOn = statsOf104(runStats104(f));
    const sOff = statsOf104(runStats104(f, ['--no-opt']));
    check('v104.6:DCE——return/break/panic 后三个死打印零输出(stdout a1/1/2;M4001 boom 两态逐字)且 instr(on) < instr(off)',
      on.code === 101 && off.code === 101 && on.stdout === 'a1\n1\n2\n' && off.stdout === on.stdout && on.stderr === off.stderr
      && sOn !== null && sOff !== null && sOn.instr < sOff.instr,
      `on=${on.code}/out=${JSON.stringify(on.stdout)} instr=${sOn?.instr}/${sOff?.instr}`);
  }

  // 7) 短路保真:常量左操作数裁剪(P2.b)不得丢失右段副作用——false && f() 不调用、
  //    true || f() 不调用、true && f() 与 false || f() 必调用,三腿逐字。
  {
    const f = mk104('v104_shortcircuit.ming', [
      'fn bump() -> bool with io {',
      '    print("side");',
      '    true',
      '}',
      'fn main() with io {',
      '    let r1 = false && bump();',
      '    let r2 = true || bump();',
      '    print(str(r1) + str(r2));',
      '    let r3 = true && bump();',
      '    let r4 = false || bump();',
      '    print(str(r3) + str(r4));',
      '}',
    ].join('\n'));
    const on = runOpt104(f);
    const off = runNoOpt104(f);
    const tree = runOpt104(f, ['--tree']);
    const golden = 'falsetrue\nside\nside\ntruetrue\n';
    check('v104.7:短路保真——常量左操作数裁剪四形态副作用零丢失(跳过面不打印 side/执行面打印两次;falsetrue/side/side/truetrue 三腿逐字)',
      on.code === 0 && off.code === 0 && tree.code === 0 && on.stdout === golden && off.stdout === golden && tree.stdout === golden,
      `on=${on.code}/${JSON.stringify(on.stdout)} offEq=${off.stdout === on.stdout} treeEq=${tree.stdout === on.stdout}`);
  }

  // 8) 循环控制流保真:while true/loop/for-continue/while 1<2(on/off/tree 逐字;
  //    回边指向被删条件起点等重映射形态全覆盖)。
  {
    const f = mk104('v104_loop.ming', [
      'fn main() with io {',
      '    let mut i = 0;',
      '    while true {',
      '        i += 1;',
      '        if i >= 3 { break; }',
      '    }',
      '    print(str(i));',
      '    let mut j = 0;',
      '    loop {',
      '        j += 1;',
      '        if j >= 4 { break; }',
      '    }',
      '    print(str(j));',
      '    let mut acc = 0;',
      '    for x in 1..5 {',
      '        if x % 2 == 0 { continue; }',
      '        acc += x;',
      '    }',
      '    print(str(acc));',
      '    while 1 < 2 { break; }',
      '    print("done");',
      '}',
    ].join('\n'));
    const on = runOpt104(f);
    const off = runNoOpt104(f);
    const tree = runOpt104(f, ['--tree']);
    const golden = '3\n4\n4\ndone\n';
    check('v104.8:循环控制流保真——while true/loop/for-continue/while 1<2 三腿逐字(3\\n4\\n4\\ndone\\n;回边重映射形态)',
      on.code === 0 && off.code === 0 && tree.code === 0 && on.stdout === golden && off.stdout === golden && tree.stdout === golden,
      `on=${on.code}/${JSON.stringify(on.stdout)} offEq=${off.stdout === on.stdout} treeEq=${tree.stdout === on.stdout}`);
  }

  // 9) 开关等价与全关回归:MING_NO_OPT=1(env)与 --no-opt(旗标)输出逐字一致;
  //    off 腿即"全关回归"(未优化字节码 = 原语义)。
  {
    const f = mk104('v104_flag.ming', 'fn main() with io { print(str(2 * 21) + "!" ); print(str(1 < 2)); }');
    const envRun = runMing(['run', f], { env: { MING_NO_OPT: '1' } });
    const flagRun = runNoOpt104(f);
    check('v104.9:开关等价——MING_NO_OPT=1 与 --no-opt stdout 逐字一致(42!\\ntrue\\n;--no-opt 全关回归面由 v104.1–v104.8 off 腿覆盖)',
      envRun.code === 0 && flagRun.code === 0 && envRun.stdout === flagRun.stdout && envRun.stdout === '42!\ntrue\n',
      `env=${envRun.code}/${JSON.stringify(envRun.stdout)} flagEq=${flagRun.stdout === envRun.stdout}`);
  }

  // 10) 确定性:同程序两次优化运行 stdout 与 MING_STATS instr 一致。
  {
    const f = mk104('v104_det.ming', 'fn main() with io { print(str(1 + 2 * 3)); print(str(true && false)); print(str("a" + "b")); }');
    const d1 = runStats104(f);
    const d2 = runStats104(f);
    const s1 = statsOf104(d1);
    const s2 = statsOf104(d2);
    check('v104.10:确定性——两次优化运行 stdout 与 instr 逐字一致(无时间/随机/哈希序依赖)',
      d1.code === 0 && d2.code === 0 && d1.stdout === d2.stdout && s1 !== null && s2 !== null && s1.instr === s2.instr,
      `out=${JSON.stringify(d1.stdout)} instr=${s1?.instr}/${s2?.instr}`);
  }

  // 11) AOT 产物合同:优化后字节码 serialize→deserialize(validateArtifact 全界检查:
  //     跳转目标/池下标/span 下标/opcode)→ fromArtifact 进程内执行,输出与直跑逐字一致。
  {
    const f = mk104('v104_aot.ming', [
      'fn add(a: i64, b: i64) -> i64 { a + b }',
      'fn main() with io {',
      '    print(str(add(1 + 1, 2 * 2)));',
      '    if false { print("dead"); }',
      '    print("ok");',
      '}',
    ].join('\n'));
    let aotOut = null, aotErr = '';
    try {
      const art104 = await import('../src/artifact.js');
      const chk = new Checker(f).run();
      const built = compile(chk);
      const wire = JSON.parse(JSON.stringify(art104.serializeArtifact(built, { baseDir: ROOT })));
      const vm = VMInterp.fromArtifact(wire, { capture: true });
      const r = vm.runMain([]);
      aotOut = vm.flushCaptured();
      aotErr = 'exit=' + r.exitCode;
    } catch (e) { aotErr = String((e && e.message) || e); }
    const direct = runOpt104(f);
    check('v104.11:AOT 产物合同——优化后字节码 serialize/deserialize(validateArtifact 界检查全绿)→ fromArtifact 执行输出与直跑逐字(6\\nok\\n)',
      aotErr === 'exit=0' && aotOut === '6\nok\n' && direct.code === 0 && direct.stdout === aotOut,
      `aot=${aotErr}/${JSON.stringify(aotOut ?? '')} direct=${direct.code}/${JSON.stringify(direct.stdout)}`);
  }

  // 12) ming test 两态一致:test 块经优化 VM 子实例执行,通过/失败计数与输出逐字一致。
  {
    const f = mk104('v104_test.ming', [
      'fn add(a: i64, b: i64) -> i64 { a + b }',
      'test add_basic { assert_eq(add(2, 3), 5); }',
      'test add_fold { assert_eq(add(1 + 1, 2 * 2), 6); }',
      'fn main() with io { print(str(add(1 + 1, 2))); }',
    ].join('\n'));
    const on = runMing(['test', f]);
    const off = runMing(['test', f, '--no-opt']);
    check('v104.12:ming test 两态一致——2 通过 0 失败,输出逐字(优化作用于 test 子实例编译)',
      on.code === 0 && off.code === 0 && on.stdout === off.stdout && on.stdout.includes('2 通过,0 失败'),
      `on=${on.code}/${JSON.stringify(on.stdout.slice(0, 60))} offEq=${off.stdout === on.stdout}`);
  }

  // 13) str 拼接不折叠(v0.94 审查 M1):运行时字符串 `+`(OP.BIN/binopValues)计入 --max-alloc(M4011;OP.CONCAT 插值不计费),
  //     折叠会把计费抹掉 → 默认腿 exit 0 而 tree/wasm/--no-opt 腿 exit 101。
  //     断言四腿配额行为逐字一致 + 两态 instr/alloc 相等(该程序无可折叠点)。
  {
    const f = mk104('v104_strfold.ming', [
      'fn main() with io {',
      '    let s = "aaaa" + "bbbb";',
      '    print(s);',
      '}',
    ].join('\n'));
    const legs = [
      ['default', []],
      ['tree', ['--tree']],
      ['vm-only', ['--no-wasm']],
      ['no-opt', ['--no-opt']],
    ];
    const runs = legs.map(([n, extra]) => [n, runMing(['run', f, '--max-alloc', '4', ...extra])]);
    const allQuota = runs.every(([, r]) => r.code === 101 && r.stderr.includes('M4011') && r.stderr.includes('累计分配 8 超过上限 4'));
    const sameErr = runs.every(([, r]) => r.stderr === runs[0][1].stderr);
    const sOn = statsOf104(runStats104(f));
    const sOff = statsOf104(runStats104(f, ['--no-opt']));
    check('v104.13:str + 不折叠——--max-alloc 4 四腿(default/tree/vm-only/no-opt)全部 exit 101 M4011 且 stderr 逐字;instr/alloc 两态相等(折叠不抹掉分配计费)',
      allQuota && sameErr && sOn !== null && sOff !== null && sOn.instr === sOff.instr && sOn.alloc === sOff.alloc && sOn.alloc === 8,
      `legs=${runs.map(([n, r]) => n + ':' + r.code).join(',')} sameErr=${sameErr} instr=${sOn?.instr}/${sOff?.instr} alloc=${sOn?.alloc}/${sOff?.alloc}`);
  }

  // 14) O1 审查 B1:浮点常量 AOT wire 无损——真实 ming build + dist 执行覆盖
  //     -0.0/±Inf/NaN/1.0e308*10/模块级 const 浮点表达式/1.0e400 字面量/f32 位宽。
  //     产物内四种字符串标记在位、无 float null;负例:wire 值 null 被 validateArtifact 拒。
  {
    const proj = mkProj104('v104_float_aot', [
      'const BIG: f64 = 1.0e308 * 10.0;',
      'const NEG: f64 = -0.0;',
      '',
      'fn main() with io {',
      '    let z = -0.0;',
      '    print(1.0 / z);',
      '    print(1.0e308 * 10.0);',
      '    print(-(1.0e308 * 10.0));',
      '    print(0.0 / 0.0);',
      '    print(BIG);',
      '    print(1.0 / NEG);',
      '    print(1.0e400);',
      '    print(1.0e308 * 10.0 - 1.0e308 * 10.0);',
      '    print(1.5f32 + 2.5f32);',
      '}',
    ].join('\n'));
    const main = path.join(proj, 'main.ming');
    const golden = '-Infinity\nInfinity\n-Infinity\nNaN\nInfinity\n-Infinity\nInfinity\nNaN\n4.0\n';
    const direct = runMing(['run', main]);
    const tree = runMing(['run', main, '--tree']);
    const bld = spawnSync(process.execPath, [MING, 'build', '--clean-cache'], { encoding: 'utf8', cwd: proj, timeout: 120000, env: baseEnv104 });
    const dist = spawnSync(process.execPath, [path.join(proj, 'dist', 'ming-app.mjs')], { encoding: 'utf8', cwd: proj, timeout: 60000, env: baseEnv104 });
    let wireOk = false;
    let rejectOk = false;
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(proj, 'dist', 'app.bytecode.json'), 'utf8'));
      const floats = raw.pool.filter((p) => p && p.w === 'float');
      const marks = new Set(floats.map((p) => p.v).filter((x) => typeof x === 'string'));
      wireOk = floats.every((p) => typeof p.v === 'number' || ['NaN', 'Infinity', '-Infinity', '-0'].includes(p.v))
        && !floats.some((p) => p.v === null)
        && ['NaN', 'Infinity', '-Infinity', '-0'].every((m) => marks.has(m))
        && floats.some((p) => p.bits === 32);
      const art = await import('../src/artifact.js');
      const bad = JSON.parse(JSON.stringify(raw));
      bad.pool[bad.pool.findIndex((p) => p && p.w === 'float')].v = null;
      try { art.deserializeArtifact(bad); } catch (e) { rejectOk = String(e.message).includes('非法 float wire 值 null'); }
    } catch { wireOk = false; }
    check('v104.14:浮点 AOT wire 无损——build+dist 覆盖 -0.0/±Inf/NaN/1.0e308*10/const 浮点/1.0e400/f32;三腿=黄金、产物含四标记无 null、null wire 被拒',
      bld.status === 0 && direct.code === 0 && tree.code === 0 && dist.status === 0
      && direct.stdout === golden && tree.stdout === golden && dist.stdout === golden && wireOk && rejectOk,
      `bld=${bld.status} direct=${direct.code} tree=${tree.code} dist=${dist.status} out=${JSON.stringify(dist.stdout.slice(0, 60))} wire=${wireOk} reject=${rejectOk}`);
  }

  // 15) O1 审查 m2:ming build --no-opt + 构建键/tools 键纳入 MING_NO_OPT。
  //     优化开/关的构建键不同(不互相假命中);--no-opt 产物指令更多但输出一致;
  //     env 形态与旗标同键;tools --no-opt 行为逐字。
  {
    const proj = mkProj104('v104_build_noopt', [
      'fn main() with io {',
      '    print(1 + 2 * 3);',
      '    if false { print("dead"); }',
      '    print("ok");',
      '}',
    ].join('\n'));
    const main = path.join(proj, 'main.ming');
    const bj = (extra = [], env = {}) => spawnSync(process.execPath, [MING, 'build', '--json', ...extra], { encoding: 'utf8', cwd: proj, timeout: 120000, env: { ...baseEnv104, ...env } });
    const parseJ = (r) => { try { return JSON.parse(r.stdout); } catch { return null; } };
    const codeLen = () => {
      const a = JSON.parse(fs.readFileSync(path.join(proj, 'dist', 'app.bytecode.json'), 'utf8'));
      return a.functions.reduce((s, f) => s + f.code.length / 5, 0);
    };
    const runDist = () => spawnSync(process.execPath, [path.join(proj, 'dist', 'ming-app.mjs')], { encoding: 'utf8', cwd: proj, timeout: 60000, env: baseEnv104 });
    const b1 = bj();
    const j1 = parseJ(b1);
    const l1 = codeLen();
    const d1 = runDist();
    const b1b = bj();
    const j1b = parseJ(b1b);
    const b2 = bj(['--no-opt']);
    const j2 = parseJ(b2);
    const l2 = codeLen();
    const d2 = runDist();
    const b2e = bj([], { MING_NO_OPT: '1' });
    const j2e = parseJ(b2e);
    const d3 = runDist();
    const direct = runMing(['run', main]);
    const toolOn = runMing(['tools', 'wc', main]);
    const toolOff = runMing(['tools', 'wc', main, '--no-opt']);
    check('v104.15:build --no-opt/键分离——两次构建键不同且不假命中、env 同键命中、未优化产物指令更多、dist 输出三态一致、tools --no-opt 逐字',
      b1.status === 0 && b1b.status === 0 && b2.status === 0 && b2e.status === 0
      && j1 && j1b && j2 && j2e
      && j1.cache_hit === false && j1b.cache_hit === true && j1b.build_key === j1.build_key
      && j2.cache_hit === false && j2.build_key !== j1.build_key
      && j2e.cache_hit === true && j2e.build_key === j2.build_key
      && l2 > l1
      && d1.status === 0 && d2.status === 0 && d3.status === 0 && d1.stdout === '7\nok\n' && d2.stdout === d1.stdout && d3.stdout === d1.stdout
      && direct.code === 0 && direct.stdout === d1.stdout
      && toolOn.code === 0 && toolOff.code === 0 && toolOn.stdout === toolOff.stdout && toolOn.stdout.length > 0,
      `keys=${j1?.build_key}/${j2?.build_key} hit=${j1?.cache_hit}/${j1b?.cache_hit}/${j2?.cache_hit}/${j2e?.cache_hit} instr=${l1}/${l2} out=${JSON.stringify(d2.stdout)} tools=${toolOn.code}/${toolOff.code} eq=${toolOn.stdout === toolOff.stdout}`);
  }

  // 16) plan §4.20 R-2(§5.1 #78):float wire spawn/join/spawn_all 通道——子任务实参与返回值
  //     经 vToWire/wireToV 往返(interp.js 单一事实来源,与 AOT 池同源 floatToWire)。
  //     载荷:Vec[f64] 顶层(含 -0.0/±Inf/NaN)与 Map[str,f64] 顶层;spawn_all 元素 = float
  //     标量。程序内先直跑同函数同载荷(无 wire)作"对照 interp 直跑"锚——spawn 往返输出
  //     == 直跑输出 == 黄金(逐段可判别:-0.0→1.0/x=-Infinity,Inf→Infinity,NaN→NaN)。
  //     三腿(默认/tree/--no-wasm)stdout 与黄金逐字。spawn 程序 build 走源码回退
  //     (artifact.js 边界:无 spawn/spawn_all),故无 dist 腿。
  {
    const f = mk104('v104_spawn_float.ming', [
      'use std.sync;',
      '',
      'fn probe_vec(v: Vec[f64]) -> Vec[f64] {',
      '    let negz = 1.0 / v.get(1).unwrap();',
      '    let inf = v.get(2).unwrap();',
      '    let nan = v.get(3).unwrap();',
      '    return [negz, inf, nan, v.get(0).unwrap()];',
      '}',
      '',
      'fn probe_map(m: Map[str, f64]) -> Vec[f64] {',
      '    return [1.0 / m.get("negz").unwrap(), m.get("big").unwrap(), m.get("nan").unwrap()];',
      '}',
      '',
      'fn half(x: f64) -> f64 {',
      '    return x / 2.0;',
      '}',
      '',
      'fn main() with io, sync {',
      '    let v: Vec[f64] = [1.5, -0.0, 1.0e308 * 10.0, 0.0 / 0.0];',
      '    let mut m: Map[str, f64] = [:];',
      '    m.set("negz", -0.0);',
      '    m.set("big", 1.0e308 * 10.0);',
      '    m.set("nan", 0.0 / 0.0);',
      '    let d1 = probe_vec(v);',
      '    print(str(d1.get(0).unwrap()));',
      '    print(str(d1.get(1).unwrap()));',
      '    print(str(d1.get(2).unwrap()));',
      '    print(str(d1.get(3).unwrap()));',
      '    let d2 = probe_map(m);',
      '    print(str(d2.get(0).unwrap()));',
      '    print(str(d2.get(1).unwrap()));',
      '    print(str(d2.get(2).unwrap()));',
      '    let r1 = std.sync.join(std.sync.spawn(probe_vec, v)).unwrap();',
      '    print(str(r1.get(0).unwrap()));',
      '    print(str(r1.get(1).unwrap()));',
      '    print(str(r1.get(2).unwrap()));',
      '    print(str(r1.get(3).unwrap()));',
      '    let r2 = std.sync.join(std.sync.spawn(probe_map, m)).unwrap();',
      '    print(str(r2.get(0).unwrap()));',
      '    print(str(r2.get(1).unwrap()));',
      '    print(str(r2.get(2).unwrap()));',
      '    let all = std.sync.spawn_all(half, [1.0, -0.0, 1.0e308 * 10.0, 0.0 / 0.0]);',
      '    for res in all {',
      '        print(str(res.unwrap()));',
      '    }',
      '}',
      '',
    ].join('\n'));
    // 黄金 = 直跑段(d1 4 行 + d2 3 行)与 spawn/join 段(r1 4 行 + r2 3 行)与 spawn_all 段(4 行)同序逐段;
    // 直跑段与 spawn 段输出相同 = wire 往返对 interp 直跑零漂移。
    const golden = '-Infinity\nInfinity\nNaN\n1.5\n-Infinity\nInfinity\nNaN\n'
      + '-Infinity\nInfinity\nNaN\n1.5\n-Infinity\nInfinity\nNaN\n'
      + '0.5\n0.0\nInfinity\nNaN\n';
    const legs = [
      ['default', []],
      ['tree', ['--tree']],
      ['vm-only', ['--no-wasm']],
    ];
    const runs = legs.map(([n, extra]) => [n, runMing(['run', f, ...extra])]);
    check('v104.16:float wire spawn/join/spawn_all——Vec[f64](含 -0.0/±Inf/NaN)与 Map[str,f64] 顶层载荷 wire 往返 + spawn_all float 元素,三腿 stdout 黄金逐字且 spawn 段 == 程序内直跑锚段',
      runs.every(([, r]) => r.code === 0 && r.stdout === golden),
      `legs=${runs.map(([n, r]) => n + ':' + r.code + '/' + JSON.stringify(r.stdout.slice(0, 24))).join(',')} wantHead=${JSON.stringify(golden.slice(0, 24))}`);
  }

  // 17) R-2(#78):Map 浮点键 AOT——Map[f64,i64](构造字面量/set/get/-0.0 与 0.0 同键/
  //     插入序遍历)与 Map[str,f64](值含 0.1+0.2/1.25e-7/±Inf/NaN);build 产物执行 vs
  //     源码执行 vs tree 三方黄金逐字;产物池 float 无 null 且 specials('-0'/'Infinity')在位
  //     (wire 面沿 v104.14 口径扩到 Map 载体)。
  {
    const proj = mkProj104('v104_map_fkey', [
      'fn sum_keys(m: Map[f64, i64]) -> i64 {',
      '    let mut s = 0;',
      '    for (k, v) in m { s += v; }',
      '    return s;',
      '}',
      '',
      'fn main() with io {',
      '    let mut m: Map[f64, i64] = {1.5: 10, 2.5: 30};',
      '    m.set(-0.0, 20);',
      '    m.set(1.5, 11);',
      '    print(str(m.len()));',
      '    print(str(m.get(-0.0).unwrap()));',
      '    print(str(m.get(0.0).unwrap()));',
      '    for (k, v) in m { print(str(k)); }',
      '    print(str(sum_keys(m)));',
      '    let mut ms: Map[str, f64] = {"a": 0.1 + 0.2, "b": 1.25e-7};',
      '    ms.set("c", 1.0e308 * 10.0);',
      '    ms.set("d", 0.0 / 0.0);',
      '    print(str(ms.get("a").unwrap()));',
      '    print(str(ms.get("b").unwrap()));',
      '    print(str(ms.get("c").unwrap()));',
      '    print(str(ms.get("d").unwrap()));',
      '    for (k, v) in ms { print(k); }',
      '}',
      '',
    ].join('\n'));
    const main = path.join(proj, 'main.ming');
    const golden = '3\n20\n20\n1.5\n2.5\n0.0\n61\n0.30000000000000004\n1.25e-7\nInfinity\nNaN\na\nb\nc\nd\n';
    const direct = runMing(['run', main]);
    const tree = runMing(['run', main, '--tree']);
    const bld = spawnSync(process.execPath, [MING, 'build', '--clean-cache'], { encoding: 'utf8', cwd: proj, timeout: 120000, env: baseEnv104 });
    const dist = spawnSync(process.execPath, [path.join(proj, 'dist', 'ming-app.mjs')], { encoding: 'utf8', cwd: proj, timeout: 60000, env: baseEnv104 });
    let poolOk = false;
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(proj, 'dist', 'app.bytecode.json'), 'utf8'));
      const floats = raw.pool.filter((p) => p && p.w === 'float');
      const marks = new Set(floats.map((p) => p.v).filter((x) => typeof x === 'string'));
      poolOk = floats.length > 0
        && floats.every((p) => typeof p.v === 'number' || ['NaN', 'Infinity', '-Infinity', '-0'].includes(p.v))
        && !floats.some((p) => p.v === null)
        && marks.has('-0') && marks.has('Infinity');
    } catch { poolOk = false; }
    check('v104.17:Map 浮点键 AOT——Map[f64,i64](set/get/-0.0≡0.0 同键/插入序遍历/跨函数传参)+ Map[str,f64](0.1+0.2/1.25e-7/±Inf/NaN),源码/tree/dist 三方黄金逐字,产物池 float 无 null 且 -0/Infinity 在位',
      bld.status === 0 && direct.code === 0 && tree.code === 0 && dist.status === 0
      && direct.stdout === golden && tree.stdout === golden && dist.stdout === golden && poolOk,
      `bld=${bld.status} direct=${direct.code}/${JSON.stringify(direct.stdout.slice(0, 30))} treeEq=${tree.stdout === golden} dist=${dist.status}/${JSON.stringify(dist.stdout.slice(0, 30))} pool=${poolOk}`);
  }

  // 18) R-2(#78):Vec/Map 嵌套 float AOT——Vec[Vec[f64]] 与 Map[str,Vec[f64]](载荷含
  //     ±Inf/NaN)经 build wire 的读回,值语义深拷贝隔离(副本元素写不穿透源;-0.0 符号
  //     经深拷贝存活:1.0/源元素 = -Infinity)。源码/tree/dist 三方逐字。
  {
    const proj = mkProj104('v104_nested_float', [
      'fn nested_sum(m: Map[str, Vec[f64]]) -> f64 {',
      '    let mut s = 0.0;',
      '    for (k, v) in m {',
      '        for x in v { s += x; }',
      '    }',
      '    return s;',
      '}',
      '',
      'fn main() with io {',
      '    let nv: Vec[Vec[f64]] = [[1.5, -0.0], [1.0e308 * 10.0, 0.0 / 0.0]];',
      '    print(str(nv[0][0]));',
      '    print(str(1.0 / nv[0][1]));',
      '    print(str(nv[1][0]));',
      '    print(str(nv[1][1]));',
      '    let mut nm: Map[str, Vec[f64]] = {"row": [1.5, 2.5]};',
      '    nm.set("sp", [1.0e308 * 10.0, 0.0 / 0.0]);',
      '    print(str(nested_sum(nm)));',
      '    for (k, v) in nm { print(str(v[0])); }',
      '    let mut w = nv;',
      '    w[0][1] = 7.5;',
      '    print(str(w[0][1]));',
      '    print(str(1.0 / nv[0][1]));',
      '    let mut w2 = nm;',
      '    w2["row"][0] = 9.5;',
      '    print(str(w2["row"][0]));',
      '    print(str(nm["row"][0]));',
      '}',
      '',
    ].join('\n'));
    const main = path.join(proj, 'main.ming');
    const golden = '1.5\n-Infinity\nInfinity\nNaN\nNaN\n1.5\nInfinity\n7.5\n-Infinity\n9.5\n1.5\n';
    const direct = runMing(['run', main]);
    const tree = runMing(['run', main, '--tree']);
    const bld = spawnSync(process.execPath, [MING, 'build', '--clean-cache'], { encoding: 'utf8', cwd: proj, timeout: 120000, env: baseEnv104 });
    const dist = spawnSync(process.execPath, [path.join(proj, 'dist', 'ming-app.mjs')], { encoding: 'utf8', cwd: proj, timeout: 60000, env: baseEnv104 });
    check('v104.18:Vec/Map 嵌套 float AOT——Vec[Vec[f64]]/Map[str,Vec[f64]] 跨 AOT wire 读回逐字(±Inf/NaN 在位)+ 值语义深拷贝隔离(副本写 7.5/9.5 不穿透源,-0.0 符号存活 = 1.0/源元素 -Infinity);源码/tree/dist 三方黄金逐字',
      bld.status === 0 && direct.code === 0 && tree.code === 0 && dist.status === 0
      && direct.stdout === golden && tree.stdout === golden && dist.stdout === golden,
      `bld=${bld.status} direct=${direct.code}/${JSON.stringify(direct.stdout.slice(0, 30))} treeEq=${tree.stdout === golden} dist=${dist.status}/${JSON.stringify(dist.stdout.slice(0, 30))} want=${JSON.stringify(golden.slice(0, 30))}`);
  }

  // 19) R-2(#78):旧 v2 artifact 兼容(正例)——ARTIFACT_VERSION=3 起,float wire 带白名单
  //     specials 与 bits;deserializeArtifact 版本检查接受 2(3 为现行)。手工构造 v2 产物
  //     (version=2 + 纯数字 float 去掉 bits = 旧写入器形态;断言池内确无 specials)经
  //     fromArtifact 执行,输出与 v3 逐字。
  {
    const f19 = mk104('v104_v2art.ming', 'fn main() with io {\n    print(1.5);\n    print(2.5);\n}\n');
    let v2Out = null, v3Out = null, err19 = '';
    try {
      const art19 = await import('../src/artifact.js');
      const wire = JSON.parse(JSON.stringify(art19.serializeArtifact(compile(new Checker(f19).run()), { baseDir: ROOT })));
      const vm3 = VMInterp.fromArtifact(wire, { capture: true });
      vm3.runMain([]);
      v3Out = vm3.flushCaptured();
      const hasSpecial = wire.pool.some((p) => p && p.w === 'float' && typeof p.v === 'string');
      const v2 = JSON.parse(JSON.stringify(wire));
      v2.version = 2;
      for (const p of v2.pool) if (p && p.w === 'float') delete p.bits;
      const vm2 = VMInterp.fromArtifact(v2, { capture: true });
      vm2.runMain([]);
      v2Out = vm2.flushCaptured();
      err19 = 'exit=0 special=' + hasSpecial;
    } catch (e) { err19 = String((e && e.message) || e); }
    check('v104.19:旧 v2 artifact 兼容——version=2 + 纯数字 float(去 bits,旧写入器形态,池内无 specials)fromArtifact 执行输出与 v3 逐字(1.5\\n2.5\\n)',
      err19 === 'exit=0 special=false' && v2Out === '1.5\n2.5\n' && v3Out === v2Out,
      `err=${err19} v2=${JSON.stringify(v2Out ?? '')} v3=${JSON.stringify(v3Out ?? '')}`);
  }

  // 20) R-2(#78):format/version 字段校验面——format 错 → '不是 Ming 字节码产物'(稳定
  //     诊断通道,v0.64 #56 口径);version 1/4/缺失 → '产物版本不支持: N(本工具链支持 2..3)'
  //     逐字;v2 产物损坏结构仍被 validateArtifact 拒(mainFnIdx 越界——版本兼容不放松结构
  //     校验);v2 wire 携带 float specials(新写入器旧版本号形态)读端宽容(白名单校验版本无关)。
  {
    const f20 = mk104('v104_verface.ming', 'const I: f64 = 1.0e308 * 10.0;\nfn main() with io {\n    print(I);\n}\n');
    let fmtMsg = '', v1Msg = '', v4Msg = '', vUMsg = '', v2cMsg = '', v2sOut = null;
    try {
      const art20 = await import('../src/artifact.js');
      const wire = JSON.parse(JSON.stringify(art20.serializeArtifact(compile(new Checker(f20).run()), { baseDir: ROOT })));
      const tryD = (a) => { try { art20.deserializeArtifact(a); return '未拒绝'; } catch (e) { return String((e && e.message) || e); } };
      fmtMsg = tryD({ ...wire, format: 'nope' });
      v1Msg = tryD({ ...wire, version: 1 });
      v4Msg = tryD({ ...wire, version: 4 });
      const vU = JSON.parse(JSON.stringify(wire));
      delete vU.version;
      vUMsg = tryD(vU);
      v2cMsg = tryD({ ...wire, version: 2, mainFnIdx: 99 });
      const v2s = JSON.parse(JSON.stringify(wire));
      v2s.version = 2;
      const vm2s = VMInterp.fromArtifact(v2s, { capture: true });
      vm2s.runMain([]);
      v2sOut = vm2s.flushCaptured();
    } catch (e) { if (fmtMsg === '') fmtMsg = String((e && e.message) || e); }
    check('v104.20:format/version 校验面——format 错→"不是 Ming 字节码产物";version 1/4/缺失→"产物版本不支持: N(本工具链支持 2..3)"逐字;v2 损坏结构(mainFnIdx 越界)仍被 validateArtifact 拒;v2 wire 含 float specials 读端宽容(Infinity 输出逐字)',
      fmtMsg === '不是 Ming 字节码产物'
      && v1Msg === '产物版本不支持: 1(本工具链支持 2..3)'
      && v4Msg === '产物版本不支持: 4(本工具链支持 2..3)'
      && vUMsg === '产物版本不支持: undefined(本工具链支持 2..3)'
      && v2cMsg === '不是 Ming 字节码产物: mainFnIdx 越界(99,functions=1)'
      && v2sOut === 'Infinity\n',
      `fmt=${JSON.stringify(fmtMsg)} v1=${JSON.stringify(v1Msg)} v4=${JSON.stringify(v4Msg)} vU=${JSON.stringify(vUMsg)} v2c=${JSON.stringify(v2cMsg)} v2s=${JSON.stringify(v2sOut ?? '')}`);
  }

  // 21) R-2(#78):tools 缓存键 opt/no-opt 门禁成对——toolCacheKey(bin/ming.js)含 noOpt
  //     (v0.94 审查 m2;产品探针已过、缺门禁断言)。本用例按 bin/ming.js 同配方在测试侧
  //     复算两态键(sha256({v,node,compiler 32hex,noOpt,tool,src})),断言:
  //     ① default 与 --no-opt 各自写到**自己的键文件**(k1≠k2 且两文件都存在 = 实现键含
  //       noOpt 且配方未漂移;若 --no-opt 假命中 default 键,复算 k2 文件缺失 → 红);
  //     ② MING_TOOLS_DEBUG=1 决策行:stored 时哈希 == 复算键(测试侧键与实现键恒等);
  //     ③ 两态热跑均 '[tools-cache] hit'(不回落原路径、不假命中对方键);
  //     ④ 四跑 stdout 逐字(缓存命中行为零输出漂移)。
  //     并行安全:clearToolCache/全量删目录只存在于 §61/§76(同组 3,组内串行先于本节);
  //     本用例只新增同键写入(原子 rename,内容一致),无删除。
  {
    const wTxt21 = mk104('v104_toolkey_input.txt', 'alpha beta\nalpha\n');
    const toolSrc21 = fs.readFileSync(path.join(ROOT, 'tools', 'wc.ming'), 'utf8');
    const files21 = [];
    for (const dn of ['bin', 'src']) {
      for (const n of fs.readdirSync(path.join(ROOT, dn)).filter((x) => x.endsWith('.js')).sort()) files21.push(dn + '/' + n);
    }
    files21.sort();
    const ch21 = createHash('sha256');
    for (const rel of files21) {
      ch21.update(rel + '\u0000');
      ch21.update(fs.readFileSync(path.join(ROOT, rel)));
      ch21.update('\u0000');
    }
    const pkgV21 = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
    const compilerHex21 = ch21.digest('hex').slice(0, 32);
    const key21 = (noOpt) => createHash('sha256').update(JSON.stringify({
      v: pkgV21,
      node: process.versions.node.split('.')[0],
      compiler: compilerHex21,
      noOpt,
      tool: 'wc.ming',
      src: toolSrc21,
    })).digest('hex');
    const TOOLS_CACHE_DIR21 = path.join(ROOT, '.ming-cache', 'tools');
    const k1 = key21(false);
    const k2 = key21(true);
    const exists21 = (k) => { try { return fs.existsSync(path.join(TOOLS_CACHE_DIR21, k + '.json')); } catch { return false; } };
    const envD21 = { ...baseEnv104, MING_TOOLS_DEBUG: '1' };
    const runTool21 = (extra) => spawnSync(process.execPath, [MING, 'tools', 'wc', wTxt21, ...extra], {
      encoding: 'utf8', cwd: ROOT, timeout: 120000, env: envD21,
    });
    const decisions21 = (r) => (r.stderr ?? '').split('\n').filter((l) => l.includes('[tools-cache]'));
    // 决策行哈希==复算键(配方漂移硬断言):miss 行(ENOENT 内嵌实现键)与 stored 行均携带完整键;
    // 缓存状态前置不可控(组内 §61/§77/§79 可能已热)——miss/stored 任一存在即断言恒等,全 hit 时
    // 由 exists21(复算键文件在位)兜底,配方漂移 → 实现写出的键文件名变 → exists21 假 → 红。
    const lineHash21 = (r, kind) => (decisions21(r).find((l) => kind.test(l))?.match(/([0-9a-f]{64})\.json/) ?? [])[1] ?? null;
    const missHash21 = (r) => lineHash21(r, /miss/);
    const storedHash21 = (r) => lineHash21(r, /stored .*→ /);
    const isHit21 = (r) => decisions21(r).some((l) => l.includes('hit'));
    const keyLineOk21 = (r, k) => { const m = missHash21(r), s = storedHash21(r); return (m === null || m === k) && (s === null || s === k); };
    const r1 = runTool21([]);
    const r2 = runTool21(['--no-opt']);
    const r3 = runTool21([]);
    const r4 = runTool21(['--no-opt']);
    check('v104.21:tools 缓存键 opt/no-opt 成对——k1≠k2 且两键文件都存在(实现按配方命名键文件,漂移→exists21 假→红;--no-opt 假命中 default 键 → k2 缺失即红),决策行出现 miss/stored 时内嵌键==复算键(缓存前置状态不可控:全 hit 则无行可比对,由 exists21 兜底),两态热跑 hit,四跑 stdout 逐字',
      r1.status === 0 && r2.status === 0 && r3.status === 0 && r4.status === 0
      && (r1.stdout ?? '').length > 0 && r1.stdout === r2.stdout && r1.stdout === r3.stdout && r1.stdout === r4.stdout
      && k1 !== k2 && exists21(k1) && exists21(k2)
      && keyLineOk21(r1, k1) && keyLineOk21(r2, k2)
      && isHit21(r3) && isHit21(r4),
      `r=${r1.status}/${r2.status}/${r3.status}/${r4.status} k1=${k1.slice(0, 8)} k2=${k2.slice(0, 8)} ex=${exists21(k1)}/${exists21(k2)} m1=${JSON.stringify((missHash21(r1) ?? '').slice(0, 8))} s1=${JSON.stringify((storedHash21(r1) ?? '').slice(0, 8))} d1=${JSON.stringify(decisions21(r1).join('|').slice(0, 70))}`);
  }
}

// 文件所有权:§105 = 本区全部用例(Agent A2,v0.95 O1b 通用窥孔 peepholePass)。口径:
//   * 语义保真 = 默认腿(优化开)/--no-opt/--tree(/--no-wasm)stdout 逐字一致;
//   * pass 生效面 = MING_STATS=1 instr 字段(peephole 只减不增)与 in-process 字节码形状
//     (无可删 [CONST|LD];POP 对、无全字面量 CONCAT、跳转目标 POP 与自赋值 LD;SET 保留);
//   * 跳过候选锚 = LD+SET 自赋值**不消除**(窄型绑定归一可 throw M4002 + deepCopy 观测,
//     见 src/opt.js P4 头注):同程序 instr 两态相等;
//   * fixpoint 链 = 语句位 `"x\{1 + 2}y";` 需 fold(BIN)→peephole(CONCAT)→peephole(POP)
//     三轮收敛,no-opt 9 条 → 优化态 2 条(CONST unit;RET);
//   * AOT 合同 = peephole 产出的新池串/删除指令经 serialize→validateArtifact→fromArtifact
//     执行,输出与直跑逐字。
