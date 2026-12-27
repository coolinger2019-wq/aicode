// ===================== 141. ADR-036 Wave 2 B3 T3:std.compress(gzip/gunzip 有界封装) ====================
secBegin('141');
{
  const v141 = path.join(TMP, 'v141');
  fs.mkdirSync(v141, { recursive: true });
  const W141 = (name, src) => {
    const f = path.join(v141, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, src, 'utf8');
    return f;
  };
  const run3_141 = (p, extra = []) => {
    const runs = [];
    for (const fl of ['', '--no-wasm', '--tree']) {
      runs.push(runMing(fl ? ['run', p, ...extra, fl] : ['run', p, ...extra]));
    }
    return runs;
  };
  const same3_141 = (runs, want) => runs.every((r) => r.code === 0 && r.stdout === want);
  const fmt3_141 = (runs) => runs.map((r) => `${r.code}:${JSON.stringify(r.stdout)}/${JSON.stringify((r.stderr ?? '').slice(0, 100))}`).join(' | ');
  const zlib141 = await import('node:zlib');
  const site141 = (rep, line, col) => (rep?.sites ?? []).find((s) => s.line === line && s.col === col);

  // 确定性数据(固定种子):0..255 全字节 + 40 字节伪随机小数据。压缩串不钉黄金(ADR §4.3),
  // 只钉同 Node 的往返/头字段/确定性。
  const bigBytes141 = Array.from({ length: 256 }, (_, i) => i);
  const randBytes141 = (() => {
    let x = 20261217;
    const a = [];
    for (let i = 0; i < 40; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; a.push(x & 0xff); }
    return a;
  })();

  // ---- 往返(空/多字节/全字节/伪随机)+ 头归一(MTIME=0/OS=255)+ 同进程确定性 ----
  const fRt141 = W141('roundtrip.ming', [
    'use std.compress;',
    '',
    'fn main() with io {',
    '    match compress.gzip([]) {',
    '        Ok(g) => {',
    '            match compress.gunzip(g, 1) {',
    '                Ok(b) => { print("e:" + str(b.len())); }',
    '                Err(e) => { print("E:" + e); }',
    '            }',
    '            print(str(g[0]) + "," + str(g[1]) + "," + str(g[2]) + "," + str(g[4]) + "," + str(g[5]) + "," + str(g[6]) + "," + str(g[7]) + "," + str(g[9]));',
    '            let g2 = compress.gzip([]).unwrap();',
    '            print(str(g.to_hex() == g2.to_hex()));',
    '        }',
    '        Err(e) => { print(e); }',
    '    }',
    '    let d: Vec[u8] = [104, 101, 108, 108, 111];',
    '    let g3 = compress.gzip(d).unwrap();',
    '    let g4 = compress.gzip(d).unwrap();',
    '    print(str(g3.to_hex() == g4.to_hex()));',
    '    match compress.gunzip(g3, 100) {',
    '        Ok(b) => { print(b.to_hex()); print(str(b.len())); }',
    '        Err(e) => { print("GE:" + e); }',
    '    }',
    `    let big: Vec[u8] = [${bigBytes141.join(', ')}];`,
    '    match compress.gzip(big) {',
    '        Ok(g) => {',
    '            match compress.gunzip(g, 1000) {',
    '                Ok(b) => { print("big:" + str(b.to_hex() == big.to_hex())); }',
    '                Err(e) => { print("BE:" + e); }',
    '            }',
    '        }',
    '        Err(e) => { print("GE:" + e); }',
    '    }',
    `    let rnd: Vec[u8] = [${randBytes141.join(', ')}];`,
    '    match compress.gzip(rnd) {',
    '        Ok(g) => {',
    '            match compress.gunzip(g, 1000) {',
    '                Ok(b) => { print("rnd:" + str(b.to_hex() == rnd.to_hex())); }',
    '                Err(e) => { print("RE:" + e); }',
    '            }',
    '        }',
    '        Err(e) => { print("GE:" + e); }',
    '    }',
    '}',
    '',
  ].join('\n'));
  const rtExpected141 = [
    'e:0',
    '31,139,8,0,0,0,0,255',
    'true',
    'true',
    '68656c6c6f',
    '5',
    'big:true',
    'rnd:true',
  ].join('\n') + '\n';
  const rtRuns141 = run3_141(fRt141);
  check('v141.1:gzip/gunzip 往返:空输入(Ok 0 字节)/"hello"/0..255 全字节/40 字节伪随机小数据;gzip 单成员头归一 MTIME(4..7)=0、OS(9)=255(按偏移断言,不钉压缩串任意字节);同 Node 重复调用逐字节确定;tree/VM/--no-wasm 逐字一致',
    same3_141(rtRuns141, rtExpected141), fmt3_141(rtRuns141));

  // ---- 多成员拼接 + 尾随非 gzip 字节(255)/尾随 0 填充/截断/空/坏 CRC → Err ----
  const fMulti141 = W141('multi_invalid.ming', [
    'use std.compress;',
    '',
    'fn main() with io {',
    '    let mut m = compress.gzip([97]).unwrap();',
    '    m.extend(compress.gzip([98]).unwrap());',
    '    match compress.gunzip(m, 100) {',
    '        Ok(b) => { print("M:" + b.to_hex()); }',
    '        Err(e) => { print("ME:" + e); }',
    '    }',
    '    let mut trail = compress.gzip([97]).unwrap();',
    '    trail.push(255u8);',
    '    match compress.gunzip(trail, 100) {',
    '        Ok(b) => { print("unexpected"); }',
    '        Err(e) => { print("T:" + e); }',
    '    }',
    '    let mut pad = compress.gzip([97]).unwrap();',
    '    pad.push(0u8);',
    '    match compress.gunzip(pad, 100) {',
    '        Ok(b) => { print("unexpected"); }',
    '        Err(e) => { print("P:" + e); }',
    '    }',
    '    let mut z1 = compress.gzip([97]).unwrap();',
    '    z1.push(0u8);',
    '    z1.push(88u8);',
    '    match compress.gunzip(z1, 100) {',
    '        Ok(b) => { print("Z1OK:" + b.to_hex()); }',
    '        Err(e) => { print("Z1:" + e); }',
    '    }',
    '    let mut z2 = compress.gzip([97]).unwrap();',
    '    z2.push(0u8);',
    '    z2.push(0u8);',
    '    z2.push(88u8);',
    '    match compress.gunzip(z2, 100) {',
    '        Ok(b) => { print("Z2OK:" + b.to_hex()); }',
    '        Err(e) => { print("Z2:" + e); }',
    '    }',
    '    let mut z3 = compress.gzip([97]).unwrap();',
    '    z3.push(0u8);',
    '    z3.push(1u8);',
    '    z3.push(2u8);',
    '    match compress.gunzip(z3, 100) {',
    '        Ok(b) => { print("Z3OK:" + b.to_hex()); }',
    '        Err(e) => { print("Z3:" + e); }',
    '    }',
    '    let mut z4 = compress.gzip([97]).unwrap();',
    '    z4.push(0u8);',
    '    z4.push(88u8);',
    '    z4.push(88u8);',
    '    match compress.gunzip(z4, 100) {',
    '        Ok(b) => { print("Z4OK:" + b.to_hex()); }',
    '        Err(e) => { print("Z4:" + e); }',
    '    }',
    '    let mut zm = compress.gzip([97]).unwrap();',
    '    zm.extend(compress.gzip([98]).unwrap());',
    '    zm.push(0u8);',
    '    zm.push(88u8);',
    '    match compress.gunzip(zm, 100) {',
    '        Ok(b) => { print("ZMOK:" + b.to_hex()); }',
    '        Err(e) => { print("ZM:" + e); }',
    '    }',
    '    match compress.gunzip([31, 139, 8, 0], 100) {',
    '        Ok(b) => { print("unexpected"); }',
    '        Err(e) => { print("S:" + e); }',
    '    }',
    '    match compress.gunzip([], 100) {',
    '        Ok(b) => { print("unexpected"); }',
    '        Err(e) => { print("Z:" + e); }',
    '    }',
    '    let mut crc = compress.gzip([97]).unwrap();',
    '    let ci = crc.len() - 8;',
    '    crc[ci] = 0u8;',
    '    match compress.gunzip(crc, 100) {',
    '        Ok(b) => { print("unexpected"); }',
    '        Err(e) => { print("C:" + e); }',
    '    }',
    '    print("end");',
    '}',
    '',
  ].join('\n'));
  const multiExpected141 = [
    'M:6162',
    'T:compress:非法 gzip 数据',
    'P:compress:非法 gzip 数据',
    'Z1:compress:非法 gzip 数据',
    'Z2:compress:非法 gzip 数据',
    'Z3:compress:非法 gzip 数据',
    'Z4:compress:非法 gzip 数据',
    'ZM:compress:非法 gzip 数据',
    'S:compress:非法 gzip 数据',
    'Z:compress:非法 gzip 数据',
    'C:compress:非法 gzip 数据',
    'end',
  ].join('\n') + '\n';
  const multiRuns141 = run3_141(fMulti141);
  check('v141.2:gunzip 多成员拼接(Node 默认语义)解出 6162;尾随非零垃圾(255)/尾随 0 填充/0 填充后接垃圾([0,88]/[0,0,88]/[0,1,2]/[0,88,88])/多成员+尾随([0,88])/截断/空输入/坏 CRC 均 Err = 固定文本 "compress:非法 gzip 数据"(不透传 zlib 英文消息、不回显输入;用 engine.bytesWritten != len 检出 zlib 默认忽略的 0 填充后垃圾);tree/VM/--no-wasm 逐字一致',
    same3_141(multiRuns141, multiExpected141), fmt3_141(multiRuns141));

  // ---- max_out 边界:0/-1/>256MiB → Err;1/4 超限 Err;5/6/100/256MiB 正常;5 字节数据 max=5 Ok ----
  const fMax141 = W141('maxout.ming', [
    'use std.compress;',
    '',
    'fn main() with io {',
    '    let g = compress.gzip([104, 101, 108, 108, 111]).unwrap();',
    '    match compress.gunzip(g, 0) { Ok(b) => { print("unexpected"); } Err(e) => { print("0:" + e); } }',
    '    match compress.gunzip(g, -1) { Ok(b) => { print("unexpected"); } Err(e) => { print("-1:" + e); } }',
    '    match compress.gunzip(g, 1) { Ok(b) => { print("unexpected"); } Err(e) => { print("1:" + e); } }',
    '    match compress.gunzip(g, 4) { Ok(b) => { print("unexpected"); } Err(e) => { print("4:" + e); } }',
    '    match compress.gunzip(g, 5) { Ok(b) => { print("5:" + str(b.len())); } Err(e) => { print("5E:" + e); } }',
    '    match compress.gunzip(g, 6) { Ok(b) => { print("6:" + str(b.len())); } Err(e) => { print("6E:" + e); } }',
    '    match compress.gunzip(g, 100) { Ok(b) => { print("100:" + str(b.len())); } Err(e) => { print("100E:" + e); } }',
    '    match compress.gunzip(g, 268435456) { Ok(b) => { print("max:" + str(b.len())); } Err(e) => { print("maxE:" + e); } }',
    '    match compress.gunzip(g, 268435457) { Ok(b) => { print("unexpected"); } Err(e) => { print("over:" + e); } }',
    '}',
    '',
  ].join('\n'));
  const rangeErr141 = 'compress:max_out 超出范围(须 1..268435456)';
  const maxExpected141 = [
    '0:' + rangeErr141,
    '-1:' + rangeErr141,
    '1:compress:解压输出超过上限',
    '4:compress:解压输出超过上限',
    '5:5',
    '6:5',
    '100:5',
    'max:5',
    'over:' + rangeErr141,
  ].join('\n') + '\n';
  const maxRuns141 = run3_141(fMax141);
  check('v141.3:gunzip max_out 边界:0 必须 Err(不把 0 传给 zlib,Node maxOutputLength 要求 ≥1)/负数/>268435456 → "max_out 超出范围(须 1..268435456)";1/4 < 5 字节输出 → "解压输出超过上限";5(恰等于输出)/6/100/268435456 → Ok 且长度 5;tree/VM/--no-wasm 逐字一致',
    same3_141(maxRuns141, maxExpected141), fmt3_141(maxRuns141));

  // ---- Err 不回显输入(凭证字节 SECRET 不出现在输出) ----
  const fEcho141 = W141('echo.ming', [
    'use std.compress;',
    '',
    'fn main() with io {',
    '    let secret: Vec[u8] = [83, 69, 67, 82, 69, 84];',
    '    match compress.gunzip(secret, 100) { Ok(b) => { print("ok"); } Err(e) => { print(e); } }',
    '    match compress.gunzip(secret, 0) { Ok(b) => { print("ok"); } Err(e) => { print(e); } }',
    '    let mut bad = compress.gzip(secret).unwrap();',
    '    bad.push(255u8);',
    '    match compress.gunzip(bad, 100) { Ok(b) => { print("ok"); } Err(e) => { print(e); } }',
    '}',
    '',
  ].join('\n'));
  const echoExpected141 = ['compress:非法 gzip 数据', rangeErr141, 'compress:非法 gzip 数据'].join('\n') + '\n';
  const echoRuns141 = run3_141(fEcho141);
  check('v141.4:compress Err 不回显输入内容(秘密字节序列 "SECRET" 的十六进制/ASCII 均不出现),固定中文文本只含原因;tree/VM/--no-wasm 逐字一致',
    same3_141(echoRuns141, echoExpected141) && echoRuns141.every((r) => !r.stdout.includes('SECRET')),
    fmt3_141(echoRuns141));

  // ---- 污点:污入污出(运行时可观测)+ Err 恒净 ----
  const fTaint141 = W141('taint.ming', [
    'use std.compress;',
    '',
    'fn main() with io {',
    '    let t = std.unstr.mark("hi").to_bytes();',
    '    match compress.gzip(t) {',
    '        Ok(g) => {',
    '            print("gz:" + str(g.len() > 0));',
    '            match compress.gunzip(g, 10) {',
    '                Ok(b) => { print(b.to_hex()); }',
    '                Err(e) => { print("GE:" + e); }',
    '            }',
    '            match compress.gunzip(g, 0) { Ok(b) => { print("unexpected"); } Err(e) => { print(e); } }',
    '        }',
    '        Err(e) => { print(e); }',
    '    }',
    '    match compress.gunzip(t, 10) { Ok(b) => { print("unexpected"); } Err(e) => { print("clean:" + e); } }',
    '    let cg = compress.gzip([104, 105]).unwrap();',
    '    let cb = compress.gunzip(cg, 10).unwrap();',
    '    print(cb.to_hex());',
    '    print(str(compress.gzip([104, 105]).is_ok()));',
    '}',
    '',
  ].join('\n'));
  const taintExpected141 = [
    'gz:true',
    '6869',
    rangeErr141,
    'clean:compress:非法 gzip 数据',
    '6869',
    'true',
  ].join('\n') + '\n';
  const taintRuns141 = run3_141(fTaint141);
  check('v141.5:载体污入污出(运行时):unstr.mark 污字节 → gzip → 污 Vec(继续 gunzip 往返得 6869);污入非法数据 Err 恒净("clean:" 前缀后仍可作净 str);净入净出;tree/VM/--no-wasm 逐字一致',
    same3_141(taintRuns141, taintExpected141), fmt3_141(taintRuns141));

  // ---- 实参不可变(§6.7):成功与失败路径(tree/VM/--no-wasm) ----
  const fImm141 = W141('imm.ming', [
    'use std.compress;',
    '',
    'fn main() with io {',
    '    let v: Vec[u8] = [65, 66, 67];',
    '    let vh = v.to_hex();',
    '    let tb = std.unstr.mark("hi").to_bytes();',
    '    let th = tb.to_hex();',
    '    let _g1 = compress.gzip(v);',
    '    let g = compress.gzip(v).unwrap();',
    '    let gh = g.to_hex();',
    '    let gl = g.len();',
    '    let _r1 = compress.gunzip(g, 10);',
    '    let _r2 = compress.gunzip(g, 0);',
    '    let _r3 = compress.gunzip([31, 139, 8], 10);',
    '    let _r4 = compress.gzip(tb);',
    '    let _r5 = compress.gunzip(tb, 10);',
    '    print(str(v.to_hex() == vh) + "," + str(tb.to_hex() == th) + "," + str(g.to_hex() == gh) + "," + str(g.len() == gl));',
    '    print(str(v.len()) + "," + str(tb.len()));',
    '}',
    '',
  ].join('\n'));
  const immRuns141 = run3_141(fImm141);
  check('v141.6:实参不可变(§6.7):clean/污 Vec[u8] 经 gzip、gzip 输出经 gunzip 成功/失败路径(max_out=0、非法数据)前后内容/长度/元素不变(tree/VM/--no-wasm);结果 Vec 为新值',
    same3_141(immRuns141, 'true,true,true,true\n3,2\n'), fmt3_141(immRuns141));

  // ---- 计费 §6.5:--mem-report(gzip 输出字节数 / gunzip 输出字节数 / Err 路径 0) ----
  const gzHiLen141 = zlib141.gzipSync(Buffer.from('hi'), { level: 6 }).length;
  const gzHiBytes141 = [...zlib141.gzipSync(Buffer.from('hi'), { level: 6 })];
  const fChgGz141 = W141('chg_gz.ming', [
    'use std.compress;',
    'fn main() with io {',
    '    let _r = compress.gzip([104, 105]);',
    '    print("ok");',
    '}',
    '',
  ].join('\n'));
  const rChgGz141 = runMing(['run', fChgGz141, '--mem-report', '--json']);
  let repGz141 = null; try { repGz141 = JSON.parse(rChgGz141.stderr); } catch { /* 断言报错 */ }
  const fChgGun141 = W141('chg_gun.ming', [
    'use std.compress;',
    'fn main() with io {',
    `    let g: Vec[u8] = [${gzHiBytes141.join(', ')}];`,
    '    let _r = compress.gunzip(g, 10);',
    '    print("ok");',
    '}',
    '',
  ].join('\n'));
  const rChgGun141 = runMing(['run', fChgGun141, '--mem-report', '--json']);
  let repGun141 = null; try { repGun141 = JSON.parse(rChgGun141.stderr); } catch { /* 断言报错 */ }
  const fChgErr141 = W141('chg_err.ming', [
    'use std.compress;',
    'fn main() with io {',
    `    let g: Vec[u8] = [${gzHiBytes141.join(', ')}];`,
    '    let _r = compress.gunzip(g, 0);',
    '    print("ok");',
    '}',
    '',
  ].join('\n'));
  const rChgErr141 = runMing(['run', fChgErr141, '--mem-report', '--json']);
  let repErr141 = null; try { repErr141 = JSON.parse(rChgErr141.stderr); } catch { /* 断言报错 */ }
  check('v141.7:计费 --mem-report:gzip 按输出字节数计(成功创建后,调用点 span 3:27;输入字面量 2 另计)、gunzip 按输出字节数计(输出 2,调用点 span 4:29;输入字面量 N 另计);max_out=0 Err 路径不计费(仅输入字面量计);同 Node zlib 输出长度动态核对,不钉压缩串',
    rChgGz141.code === 0 && !!repGz141 && repGz141.total === 2 + gzHiLen141 && repGz141.events === 2
    && site141(repGz141, 3, 27)?.alloc === gzHiLen141 && site141(repGz141, 3, 28)?.alloc === 2
    && rChgGun141.code === 0 && !!repGun141 && repGun141.total === gzHiBytes141.length + 2 && repGun141.events === 2
    && site141(repGun141, 3, 22)?.alloc === gzHiBytes141.length && site141(repGun141, 4, 29)?.alloc === 2
    && rChgErr141.code === 0 && !!repErr141 && repErr141.total === gzHiBytes141.length && repErr141.events === 1
    && site141(repErr141, 4, 29) === undefined,
    `gz=${JSON.stringify(repGz141 && { total: repGz141.total, events: repGz141.events, sites: repGz141.sites.map((s) => `${s.line}:${s.col}=${s.alloc}`) })} gun=${JSON.stringify(repGun141 && { total: repGun141.total, events: repGun141.events, sites: repGun141.sites.map((s) => `${s.line}:${s.col}=${s.alloc}`) })} err=${JSON.stringify(repErr141 && { total: repErr141.total, events: repErr141.events })}`);

  // ---- --max-alloc 超限 M4011,位置 = 调用点 span(tree/VM 同口径) ----
  const fLimGz141 = W141('lim_gz.ming', [
    'use std.compress;',
    'fn main() with io {',
    '    let _r = compress.gzip([]);',
    '    print("ok");',
    '}',
    '',
  ].join('\n'));
  const limGzRuns141 = [
    runMing(['run', fLimGz141, '--max-alloc', '1', '--json']),
    runMing(['run', fLimGz141, '--max-alloc', '1', '--json', '--tree']),
  ];
  const limGzOk141 = limGzRuns141.every((r) => {
    let j = null; try { j = JSON.parse(r.stdout); } catch { /* 断言报错 */ }
    const d = j?.diagnostics?.[0];
    return r.code === 101 && !!j && j.ok === false && !!d && d.code === 'M4011'
      && d.line === 3 && d.col === 27 && d.message.includes('超过上限 1');
  });
  const fLimGun141 = W141('lim_gun.ming', [
    'use std.compress;',
    'fn main() with io {',
    `    let g: Vec[u8] = [${gzHiBytes141.join(', ')}];`,
    '    let _r = compress.gunzip(g, 10);',
    '    print("ok");',
    '}',
    '',
  ].join('\n'));
  const limGunMax141 = String(gzHiBytes141.length + 1);
  const limGunRuns141 = [
    runMing(['run', fLimGun141, '--max-alloc', limGunMax141, '--json']),
    runMing(['run', fLimGun141, '--max-alloc', limGunMax141, '--json', '--tree']),
  ];
  const limGunOk141 = limGunRuns141.every((r) => {
    let j = null; try { j = JSON.parse(r.stdout); } catch { /* 断言报错 */ }
    const d = j?.diagnostics?.[0];
    return r.code === 101 && !!j && j.ok === false && !!d && d.code === 'M4011'
      && d.line === 4 && d.col === 29 && d.message.includes(`累计分配 ${gzHiBytes141.length + 2} 超过上限 ${limGunMax141}`);
  });
  check('v141.8:计费超限 --max-alloc → M4011 exit 101,位置 = 调用点 span:gzip([]) 上限 1 时在 3:27(空 Vec 字面量 0 计费);gunzip 输出 2 字节,上限 N+1 时在 4:29;VM 与 tree 消息/位置逐字一致',
    limGzOk141 && limGunOk141,
    `gz=${limGzRuns141.map((r) => `${r.code}:${JSON.stringify(r.stdout.slice(0, 160))}`).join(' | ')} gun=${limGunRuns141.map((r) => `${r.code}:${JSON.stringify(r.stdout.slice(0, 160))}`).join(' | ')}`);

  // ---- --strict-wasm:两种 helper 形态 + main(带 io)直调 ----
  const fStrictA141 = W141('strict_a.ming', [
    'use std.compress;',
    'fn probe(a: i64) -> i64 {',
    '    let r = compress.gzip([1, 2, 3]);',
    '    if r.is_err() { return a; }',
    '    return a + 1;',
    '}',
    'fn main() with io { print(str(probe(1))); }',
    '',
  ].join('\n'));
  const strictA141 = runMing(['run', fStrictA141, '--strict-wasm']);
  const plainA141 = runMing(['run', fStrictA141]);
  const plainATree141 = runMing(['run', fStrictA141, '--tree']);
  const plainANoWasm141 = runMing(['run', fStrictA141, '--no-wasm']);
  check('v141.9:--strict-wasm 形态 a(可资格数值签名 fn probe(i64)->i64 内含 compress.gzip)→ emit 期非直接调用回落 exit 2、stderr 点名 probe;非 strict/tree/--no-wasm 正常一致(输出 2)',
    strictA141.code === 2 && strictA141.stderr.includes('strict-wasm:')
    && strictA141.stderr.includes('非直接调用') && strictA141.stderr.includes('probe')
    && plainA141.code === 0 && plainA141.stdout === '2\n'
    && plainATree141.code === 0 && plainATree141.stdout === '2\n'
    && plainANoWasm141.code === 0 && plainANoWasm141.stdout === '2\n',
    `strict=${strictA141.code}/${JSON.stringify(strictA141.stderr.slice(0, 140))} plain=${plainA141.code}:${JSON.stringify(plainA141.stdout)}`);
  const fStrictB141 = W141('strict_b.ming', [
    'use std.compress;',
    'fn probe_bytes(b: Vec[u8]) -> i64 {',
    '    let r = compress.gzip(b);',
    '    if r.is_err() { return -1; }',
    '    return 1;',
    '}',
    'fn main() with io { print(str(probe_bytes([65, 66]))); }',
    '',
  ].join('\n'));
  const strictB141 = runMing(['run', fStrictB141, '--strict-wasm', '--json']);
  let jB141 = null; try { jB141 = JSON.parse(strictB141.stdout); } catch { /* 断言报错 */ }
  check('v141.10:--strict-wasm 形态 b(shape 级不资格 fn probe_bytes(Vec[u8])->i64;Vec[u8] 不在 wasm numOkElem)→ wasm_status:"none"、strict exit 0(不是回落),输出 1',
    strictB141.code === 0 && !!jB141 && jB141.ok === true && jB141.wasm_status === 'none' && jB141.stdout === '1\n',
    `code=${strictB141.code} status=${jB141?.wasm_status} out=${JSON.stringify(jB141?.stdout)} err=${JSON.stringify(strictB141.stderr.slice(0, 120))}`);
  const fStrictC141 = W141('strict_c.ming', [
    'use std.compress;',
    'fn main() with io {',
    '    print(str(compress.gzip([1, 2, 3]).is_ok()));',
    '}',
    '',
  ].join('\n'));
  const strictC141 = runMing(['run', fStrictC141, '--strict-wasm', '--json']);
  let jC141 = null; try { jC141 = JSON.parse(strictC141.stdout); } catch { /* 断言报错 */ }
  check('v141.11:main 带 io 直接调用 compress:--strict-wasm exit 0、wasm_status:"none"(不因新函数报错),输出 true',
    strictC141.code === 0 && !!jC141 && jC141.ok === true && jC141.wasm_status === 'none' && jC141.stdout === 'true\n',
    `code=${strictC141.code} status=${jC141?.wasm_status} out=${JSON.stringify(jC141?.stdout)} err=${JSON.stringify(strictC141.stderr.slice(0, 120))}`);

  // ---- ming cc --emit-c:C1 fail-closed ----
  const ccSrc141 = [
    ['gzip', ['use std.compress;', 'fn main() with io {', '    let _r = compress.gzip([1, 2, 3]);', '    print("x");', '}', ''].join('\n')],
    ['gunzip', ['use std.compress;', 'fn main() with io {', '    let _r = compress.gunzip([31, 139, 8, 0], 100);', '    print("x");', '}', ''].join('\n')],
  ].map(([name, src]) => {
    const p = W141(`cc_${name}.ming`, src);
    const r = runMing(['cc', p, '--emit-c']);
    return `${name}:${r.code}:${r.stderr.includes('C1 不支持')}`;
  });
  check('v141.12:ming cc --emit-c 对 compress.gzip/gunzip 均 exit 1 且 stderr 含 "C1 不支持"(不写 C 发射,fail-closed)',
    ccSrc141.every((s) => s.endsWith(':1:true')), ccSrc141.join(' | '));

  // ---- AOT:ming build + node dist/ming-app.mjs 输出与 tree 逐字一致 ----
  const proj141 = path.join(v141, 'aot');
  fs.mkdirSync(proj141, { recursive: true });
  fs.writeFileSync(path.join(proj141, 'ming.toml'), '[project]\nname = "t3aot"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
  const aotSrc141 = [
    'use std.compress;',
    '',
    'fn main() with io {',
    '    match compress.gzip([104, 105]) {',
    '        Ok(g) => {',
    '            match compress.gunzip(g, 100) {',
    '                Ok(b) => { print(b.to_hex()); }',
    '                Err(e) => { print(e); }',
    '            }',
    '            print(str(g[4]) + "," + str(g[9]));',
    '        }',
    '        Err(e) => { print(e); }',
    '    }',
    '    match compress.gunzip([31, 139, 8, 0], 100) {',
    '        Ok(b) => { print("unexpected"); }',
    '        Err(e) => { print(e); }',
    '    }',
    '}',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(proj141, 'main.ming'), aotSrc141, 'utf8');
  const b141 = spawnT(process.execPath, [MING, 'build'], { cwd: proj141, timeout: 60000 });
  const dist141 = path.join(proj141, 'dist', 'ming-app.mjs');
  const rDist141 = (b141.code === 0 && fs.existsSync(dist141))
    ? spawnT(process.execPath, [dist141], { cwd: proj141, timeout: 60000 })
    : { code: -1, stdout: '', stderr: (b141.stderr ?? '') + '(build failed)' };
  const aotTree141 = runMing(['run', path.join(proj141, 'main.ming'), '--tree']);
  const aotWant141 = '6869\n0,255\ncompress:非法 gzip 数据\n';
  check('v141.13:AOT:ming build 成功 + node dist/ming-app.mjs 输出与 tree 逐字一致(gzip 头归一 0,255/gunzip 往返 6869/非法数据固定 Err;纯函数走 VM callStd 落产物)',
    b141.code === 0 && rDist141.code === 0 && rDist141.stdout === aotWant141
    && aotTree141.code === 0 && aotTree141.stdout === aotWant141,
    `build=${b141.code}/${JSON.stringify(b141.stderr.slice(0, 120))} dist=${rDist141.code}:${JSON.stringify(rDist141.stdout)} tree=${aotTree141.code}:${JSON.stringify(aotTree141.stdout)}`);

  // ---- api:2 函数签名(override)/effects/panics/cost ----
  const { STD_META: SMT141 } = await import('../src/stdmeta.js');
  const sig141 = {
    gzip: 'fn gzip(a: Vec[u8] | Untrusted[Vec[u8]]) -> Result[Vec[u8], str] | Result[Untrusted[Vec[u8]], str]',
    gunzip: 'fn gunzip(a: Vec[u8] | Untrusted[Vec[u8]], b: i64) -> Result[Vec[u8], str] | Result[Untrusted[Vec[u8]], str]',
  };
  const a141 = runMing(['api', 'std.compress', '--json']);
  let jA141 = null; try { jA141 = JSON.parse(a141.stdout); } catch { /* 断言报错 */ }
  const fns141 = (jA141 && Array.isArray(jA141.functions)) ? jA141.functions : [];
  let apiOk141 = a141.code === 0 && !!jA141 && jA141.ok === true && jA141.module === 'std.compress' && fns141.length === 2;
  for (const [n, sig] of Object.entries(sig141)) {
    const fn = fns141.find((x) => x.name === n);
    const meta = SMT141.compress?.[n];
    if (!fn || fn.signature !== sig || !Array.isArray(fn.effects) || fn.effects.length !== 0
      || !meta || fn.panics !== meta.panics || fn.cost !== meta.cost || fn.panics !== 'M4011(内存配额)' || !fn.cost) apiOk141 = false;
  }
  check('v141.14:ming api std.compress:2 函数(2 条 override 含净/污双分支)/effects [](纯函数)/panics "M4011(内存配额)"/cost 与 STD_META 一致',
    apiOk141, JSON.stringify(jA141).slice(0, 500));

  // ---- explain:调用点命中 std 规范化 + 签名/effects/panics/cost ----
  const fExp141 = W141('explain.ming', [
    'use std.compress;',
    'fn main() with io {',
    '    let a = compress.gzip([1, 2, 3]);',
    '    let b = compress.gunzip([1, 2, 3], 10);',
    '    print("x");',
    '}',
    '',
  ].join('\n'));
  const expCases141 = [
    [3, 'std.compress.gzip', sig141.gzip, 'O(n)(宽松上界;输入字节数)'],
    [4, 'std.compress.gunzip', sig141.gunzip, 'O(n + 输出)(宽松上界;数据错/超限返回 Err)'],
  ].map(([ln, callee, sig, cost]) => {
    const r = runMing(['explain', `${fExp141}:${ln}`, '--json']);
    let j = null; try { j = JSON.parse(r.stdout); } catch { /* 断言报错 */ }
    const ok = r.code === 0 && !!j && j.ok === true && j.found === true && j.kind === 'std'
      && j.callee === callee && j.signature === sig
      && Array.isArray(j.effects) && j.effects.length === 0
      && j.panics === 'M4011(内存配额)' && j.cost === cost;
    return `${ln}:${ok}:${JSON.stringify(j).slice(0, 140)}`;
  });
  check('v141.15:ming explain --json 对 compress.gzip/gunzip 调用点命中 kind=std/callee 规范化/override 签名/effects []/panics/cost',
    expCases141.every((s) => s.split(':')[1] === 'true'), expCases141.join(' | ').slice(0, 600));

  // ---- 净/污编译期约束:M3049 拒绝把污输出洗成净;净入净出可检查/运行 ----
  const fTaintTy141 = W141('taint_ty.ming', [
    'use std.compress;',
    'fn main() with io {',
    '    let t = std.unstr.mark("hi").to_bytes();',
    '    let _x: Vec[u8] = compress.gzip(t).unwrap();',
    '    let _z: Vec[u8] = compress.gunzip(t, 10).unwrap();',
    '    print("x");',
    '}',
    '',
  ].join('\n'));
  const ty141 = runMing(['check', fTaintTy141]);
  const m3049_141 = (ty141.stderr.match(/M3049/g) || []).length;
  check('v141.16:污点门禁正反例:污 Vec 入 gzip/gunzip 的输出类型为 Untrusted[Vec[u8]],赋给净 Vec[u8] 槽 → M3049 恰 2 处(不洗白)',
    ty141.code === 1 && m3049_141 === 2
    && ty141.stderr.includes('期望 Vec[u8],实际 Untrusted[Vec[u8]]'),
    `code=${ty141.code} m3049=${m3049_141} err=${ty141.stderr.slice(0, 300)}`);
  const fCleanTy141 = W141('taint_clean_ty.ming', [
    'use std.compress;',
    'fn main() with io {',
    '    let v: Vec[u8] = [65, 66];',
    '    let x: Vec[u8] = compress.gzip(v).unwrap();',
    '    let y: Vec[u8] = compress.gunzip(x, 10).unwrap();',
    '    let t = std.unstr.mark("hi").to_bytes();',
    '    match compress.gunzip(t, 10) {',
    '        Ok(_b) => { print("unexpected"); }',
    '        Err(e) => { let clean: str = e; print(clean); }',
    '    }',
    '    print(y.to_hex());',
    '}',
    '',
  ].join('\n'));
  const cleanCk141 = runMing(['check', fCleanTy141]);
  const cleanRun141 = runMing(['run', fCleanTy141]);
  check('v141.17:净入净出 + 污输入 Err 恒净:净 Vec → gzip/gunzip → 净 Vec 可赋净槽;污输入 gunzip 的 Err 可赋净 str;check exit 0 且运行输出固定 Err 文本 + 6869',
    cleanCk141.code === 0 && cleanCk141.stderr === '' && cleanRun141.code === 0
    && cleanRun141.stdout === 'compress:非法 gzip 数据\n4142\n',
    `check=${cleanCk141.code}/${cleanCk141.stderr.slice(0, 200)} run=${cleanRun141.code}:${JSON.stringify(cleanRun141.stdout)}`);

  // ---- 既有诊断码:arity M3005 / 类型 M3002 ----
  const errFiles141 = [
    ['arity1', ['use std.compress;', 'fn main() with io {', '    let _r = compress.gzip();', '}', ''].join('\n'), 'M3005'],
    ['arity2', ['use std.compress;', 'fn main() with io {', '    let _r = compress.gunzip([]);', '}', ''].join('\n'), 'M3005'],
    ['type1', ['use std.compress;', 'fn main() with io {', '    let _r = compress.gzip("x");', '}', ''].join('\n'), 'M3002'],
    ['type2', ['use std.compress;', 'fn main() with io {', '    let _r = compress.gunzip([], "x");', '}', ''].join('\n'), 'M3002'],
  ].map(([name, src, code]) => {
    const p = W141(`err_${name}.ming`, src);
    const r = runMing(['check', p]);
    return `${name}:${r.code}:${r.stderr.includes(code)}`;
  });
  check('v141.18:compress 既有诊断码:arity 错 M3005、参数类型错 M3002(不新增码)',
    errFiles141.every((s) => s.endsWith(':1:true')), errFiles141.join(' | '));

  // ---- 运行时污标记直接断言(进程内 Interp.callStd;防漏打 __taint / 元素 i64 标签) ----
  const { Interp: I141, V: V141, taintBytesOf: tbf141 } = await import('../src/interp.js');
  const it141 = new I141({ entry: {} }, {});
  const tvec141 = (bytes) => { const v = V141.vec(tbf141(Buffer.from(bytes))); v.__taint = true; return v; };
  const cvec141 = (bytes) => V141.vec([...Buffer.from(bytes)].map((b) => V141.int(BigInt(b), 8, false)));
  const okVal141 = (r) => (r && r.tag === 'Ok' ? r.vals[0] : null);
  const vecIsTainted141 = (v, bytes) => !!v && v.t === 'vec' && v.__taint === true && v.a.length === bytes.length
    && v.a.every((x, i) => x.t === 'int' && x.bits === 64 && Number(x.v) === bytes[i]);
  const vecIsClean141 = (v, bytes) => !!v && v.t === 'vec' && v.__taint === undefined && v.a.length === bytes.length
    && v.a.every((x, i) => x.t === 'int' && x.bits === 8 && x.signed === false && Number(x.v) === bytes[i]);
  const errIsCleanStr141 = (r) => !!r && r.tag === 'Err' && r.vals[0].t === 'str' && r.vals[0].__taint === undefined;
  const gzT141 = okVal141(it141.callStd('compress', 'gzip', [tvec141('hi')], null));
  const gzC141 = okVal141(it141.callStd('compress', 'gzip', [cvec141('hi')], null));
  const gunT141 = okVal141(it141.callStd('compress', 'gunzip', [gzT141, V141.int(10)], null));
  const gunC141 = okVal141(it141.callStd('compress', 'gunzip', [gzC141, V141.int(10)], null));
  const errInvT141 = it141.callStd('compress', 'gunzip', [tvec141('SECRET'), V141.int(100)], null);
  const errZeroT141 = it141.callStd('compress', 'gunzip', [gzT141, V141.int(0)], null);
  check('v141.19:运行时污标记(进程内 Interp.callStd 直接断言):污入 gzip → Ok Vec __taint===true + 元素 i64(bits=64)且头归一(31,139,8,...,255);污入 gunzip → 污 Vec 6869;净入 → 无 __taint + 元素 u8(bits=8);污输入的 Err(非法数据/max_out=0)→ 净 str 无 __taint',
    vecIsTainted141(gzT141, [...gzT141.a.map((x) => Number(x.v))]) && gzT141.a.length >= 10
    && Number(gzT141.a[0].v) === 31 && Number(gzT141.a[1].v) === 139 && Number(gzT141.a[2].v) === 8 && Number(gzT141.a[9].v) === 255
    && vecIsTainted141(gunT141, [104, 105])
    && vecIsClean141(gzC141, [...gzC141.a.map((x) => Number(x.v))]) && vecIsClean141(gunC141, [104, 105])
    && errIsCleanStr141(errInvT141) && errIsCleanStr141(errZeroT141),
    `gzT=${JSON.stringify(gzT141 && { taint: gzT141.__taint, bits: gzT141.a?.[0]?.bits, len: gzT141.a?.length })} gzC=${JSON.stringify(gzC141 && { taint: gzC141.__taint, bits: gzC141.a?.[0]?.bits })} gunT=${JSON.stringify(gunT141 && { taint: gunT141.__taint, bits: gunT141.a?.[0]?.bits, len: gunT141.a?.length })} errs=${[errInvT141, errZeroT141].map((e) => `${e?.tag}:${e?.vals?.[0]?.__taint}`).join(',')}`);

  // ---- 合法 gzip 末字节非 0(未压缩 16 MiB → ISIZE 高字节 1):engine.bytesWritten 判定不能误拒 ----
  // 生成一个真实合法 gzip:解压 0x1000000 个 0,压缩体 16KB、末字节 = ISIZE 高字节 = 1;写入临时文件,
  // 由 Ming 经 fs.read_bytes(污字节载体)→ compress.gunzip 解压,验证合法流仍 Ok(输出 16777216)。
  const gzBigBytes141 = zlib141.gzipSync(Buffer.alloc(0x1000000), { level: 6 });
  const gzBigFile141 = path.join(v141, 'big_last_nonzero.gz');
  fs.writeFileSync(gzBigFile141, gzBigBytes141);
  const fBigEnd141 = W141('big_last_nonzero.ming', [
    'use std.compress;',
    'fn main() with io, fs {',
    `    match std.fs.read_bytes("${gzBigFile141.replace(/\\/g, '/')}") {`,
    '        Ok(bytes) => {',
    '            match compress.gunzip(bytes, 20000000) {',
    '                Ok(b) => { print(str(b.len())); }',
    '                Err(e) => { print(e); }',
    '            }',
    '        }',
    '        Err(e) => { print(e); }',
    '    }',
    '}',
    '',
  ].join('\n'));
  const bigEndRuns141 = run3_141(fBigEnd141);
  check('v141.20:合法 gzip 末字节非 0(0x1000000 字节全 0 → gzip 末字节 = ISIZE 高字节 = 1;经 fs.read_bytes 污字节载体)仍 Ok 且输出长度 16777216;证明 engine.bytesWritten 尾随检查不误拒合法流(末字节 0 的合法流另在 v141.1/v141.2 覆盖);tree/VM/--no-wasm 逐字一致',
    gzBigBytes141[gzBigBytes141.length - 1] !== 0
    && bigEndRuns141.every((r) => r.code === 0 && r.stdout === '16777216\n' && r.stderr === ''),
    `lastByte=${gzBigBytes141[gzBigBytes141.length - 1]} runs=${fmt3_141(bigEndRuns141)}`);

  try { fs.rmSync(v141, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

