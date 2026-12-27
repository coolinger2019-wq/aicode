secBegin('140');
{
  const v140 = path.join(TMP, 'v140');
  fs.mkdirSync(v140, { recursive: true });
  const W140 = (name, src) => {
    const f = path.join(v140, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, src, 'utf8');
    return f;
  };
  const run3_140 = (p, extra = []) => {
    const runs = [];
    for (const fl of ['', '--no-wasm', '--tree']) {
      runs.push(runMing(fl ? ['run', p, ...extra, fl] : ['run', p, ...extra]));
    }
    return runs;
  };
  const same3_140 = (runs, want) => runs.every((r) => r.code === 0 && r.stdout === want);
  const fmt3_140 = (runs) => runs.map((r) => `${r.code}:${JSON.stringify(r.stdout)}/${JSON.stringify((r.stderr ?? '').slice(0, 100))}`).join(' | ');

  // ---- base64:正/反例(严格规则)三引擎逐字 ----
  const fB64_140 = W140('b64.ming', [
    'use std.base64;',
    '',
    'fn show(r: Result[Vec[u8], str]) -> str {',
    '    match r {',
    '        Ok(b) => { return "ok:" + str(b.len()); }',
    '        Err(e) => { return "err:" + e; }',
    '    }',
    '}',
    '',
    'fn roundtrip(s: str) -> str {',
    '    match base64.decode(s) {',
    '        Ok(b) => { return base64.encode(b); }',
    '        Err(e) => { return "ERR"; }',
    '    }',
    '}',
    '',
    'fn main() with io {',
    '    let ab: Vec[u8] = [65, 66, 67];',
    '    print(base64.encode(ab));',
    '    print(base64.encode([]));',
    '    print(base64.encode([251, 255, 254]));',
    '    print(show(base64.decode("")));',
    '    print(show(base64.decode("QUJD")));',
    '    print(show(base64.decode("QUI=")));',
    '    print(show(base64.decode("AA==")));',
    '    print(show(base64.decode("AB==")));',
    '    print(show(base64.decode("QUI")));',
    '    print(show(base64.decode("!!!!")));',
    '    print(show(base64.decode("QU JD")));',
    '    print(show(base64.decode("QU\\nJD")));',
    '    print(show(base64.decode("-_8=")));',
    '    print(show(base64.decode("A===")));',
    '    print(show(base64.decode("====")));',
    '    print(show(base64.decode("AB=C")));',
    '    print(show(base64.decode("QQ==QQ==")));',
    '    print(show(base64.decode("éééé")));',
    '    print(show(base64.decode("Q")));',
    '    print(show(base64.decode("TOP!Q")));',
    '    print("RT:" + roundtrip(""));',
    '    print("RT:" + roundtrip("QUJD"));',
    '    print("RT:" + roundtrip("QUI="));',
    '    print("RT:" + roundtrip("AA=="));',
    '    print("RT:" + roundtrip("+//+"));',
    '    print("RT:" + roundtrip("////"));',
    '    print("RT:" + roundtrip("AAAA"));',
    '    print("RT:" + roundtrip("AB=="));',
    '    match base64.decode("QUJD") {',
    '        Ok(b) => { print(b.to_hex()); }',
    '        Err(e) => { print(e); }',
    '    }',
    '    match base64.decode("QUI=") {',
    '        Ok(b) => { print(b.to_hex()); }',
    '        Err(e) => { print(e); }',
    '    }',
    '    match base64.decode("AA==") {',
    '        Ok(b) => { print(b.to_hex()); }',
    '        Err(e) => { print(e); }',
    '    }',
    '    match base64.decode("+//+") {',
    '        Ok(b) => { print(b.to_hex()); }',
    '        Err(e) => { print(e); }',
    '    }',
    '}',
    '',
  ].join('\n'));
  const b64Expected_140 = [
    'QUJD',
    '',
    '+//+',
    'ok:0',
    'ok:3',
    'ok:2',
    'ok:1',
    'err:base64:非零尾随位(0 基位置 1)',
    'err:base64:长度 3 不是 4 的倍数',
    'err:base64:第 0 个字符非法(仅接受 ASCII 标准字母表与 = 填充)',
    'err:base64:长度 5 不是 4 的倍数',
    'err:base64:长度 5 不是 4 的倍数',
    'err:base64:第 0 个字符非法(仅接受 ASCII 标准字母表与 = 填充)',
    "err:base64:填充 '=' 只能出现在末 2 位(0 基位置 1)",
    "err:base64:填充 '=' 只能出现在末 2 位(0 基位置 0)",
    'err:base64:填充非法(0 基位置 0)',
    "err:base64:填充 '=' 只能出现在末 2 位(0 基位置 2)",
    'err:base64:第 0 个字符非法(仅接受 ASCII 标准字母表与 = 填充)',
    'err:base64:长度 1 不是 4 的倍数',
    'err:base64:长度 5 不是 4 的倍数',
    'RT:',
    'RT:QUJD',
    'RT:QUI=',
    'RT:AA==',
    'RT:+//+',
    'RT:////',
    'RT:AAAA',
    'RT:ERR',
    '414243',
    '4142',
    '00',
    'fbfffe',
  ].join('\n') + '\n';
  const b64Runs_140 = run3_140(fB64_140);
  check('v140.1:base64 encode/decode 严格规则正/反例:空串/固定填充/非零尾随位(AB== Err、AA== Ok)/长度非 4 倍数/非字母表(!!!!/空格/换行/-_ URL-safe)/内部 =/====/A===/AB=C/非 ASCII 码元/解码字节值往返;tree/VM/--no-wasm 逐字一致',
    same3_140(b64Runs_140, b64Expected_140), fmt3_140(b64Runs_140));
  check('v140.2:base64 Err 文本不含输入内容(TOP!Q / !!!! / QU JD 均不出现在输出),只含 0 基位置与固定原因',
    b64Runs_140.every((r) => r.code === 0
      && !r.stdout.includes('TOP!Q') && !r.stdout.includes('!!!!') && !r.stdout.includes('QU JD')
      && r.stdout.includes('err:base64:长度 5 不是 4 的倍数')
      && r.stdout.includes('err:base64:非零尾随位(0 基位置 1)')),
    fmt3_140(b64Runs_140));

  // ---- utf8:正/反例(严格校验、BOM 保留、encode 严格 vs to_bytes 宽松)三引擎逐字 ----
  const fUtf8_140 = W140('utf8.ming', [
    'use std.utf8;',
    '',
    'fn show_s(r: Result[str, str]) -> str {',
    '    match r {',
    '        Ok(s) => { return "ok:" + s; }',
    '        Err(e) => { return "err:" + e; }',
    '    }',
    '}',
    '',
    'fn show_b(r: Result[Vec[u8], str]) -> str {',
    '    match r {',
    '        Ok(b) => { return "ok:" + str(b.len()); }',
    '        Err(e) => { return "err:" + e; }',
    '    }',
    '}',
    '',
    'fn show_i(r: Result[i64, str]) -> str {',
    '    match r {',
    '        Ok(n) => { return "ok:" + str(n); }',
    '        Err(e) => { return "err:" + e; }',
    '    }',
    '}',
    '',
    'fn main() with io {',
    '    print(str(utf8.is_valid([])));',
    '    print(str(utf8.is_valid([102, 111, 111])));',
    '    print(str(utf8.is_valid([239, 187, 191, 65])));',
    '    print(str(utf8.is_valid([194, 128])));',
    '    print(str(utf8.is_valid([224, 160, 128])));',
    '    print(str(utf8.is_valid([240, 144, 128, 128])));',
    '    print(str(utf8.is_valid([192, 128])));',
    '    print(str(utf8.is_valid([193, 191])));',
    '    print(str(utf8.is_valid([237, 160, 128])));',
    '    print(str(utf8.is_valid([244, 144, 128, 128])));',
    '    print(str(utf8.is_valid([245, 128, 128, 128])));',
    '    print(str(utf8.is_valid([226, 130])));',
    '    print(str(utf8.is_valid([128])));',
    '    print(str(utf8.is_valid([226, 40, 172])));',
    '    print(str(utf8.is_valid([224, 128, 128])));',
    '    print(str(utf8.is_valid([240, 128, 128, 128])));',
    '    print(str(utf8.is_valid([240, 159, 152])));',
    '    print(show_s(utf8.decode([])));',
    '    print(show_s(utf8.decode([239, 187, 191, 65])));',
    '    print(show_s(utf8.decode([192, 128])));',
    '    print(show_s(utf8.decode([237, 160, 128])));',
    '    print(show_s(utf8.decode([226, 130])));',
    '    print(show_s(utf8.decode([128])));',
    '    print(show_s(utf8.decode([65, 226, 130, 172])));',
    '    print(show_s(utf8.decode([226, 40, 172])));',
    '    print(show_s(utf8.decode([226, 130, 65])));',
    '    print(show_s(utf8.decode([65, 192, 128])));',
    '    print(show_s(utf8.decode([224, 128, 128])));',
    '    print(show_s(utf8.decode([240, 128, 128, 128])));',
    '    print(show_s(utf8.decode([240, 159, 152])));',
    '    print(show_b(utf8.encode("")));',
    '    print(show_b(utf8.encode("AB")));',
    '    print(show_b(utf8.encode("é")));',
    '    print(show_b(utf8.encode("\\u{1F600}")));',
    '    print(show_b(utf8.encode("\\u{D800}")));',
    '    print(show_b(utf8.encode("A\\u{DC00}B")));',
    '    print(show_b(utf8.encode("\\u{1F600}\\u{D800}")));',
    '    print(show_b(utf8.encode("\\u{1F600}a\\u{DC00}")));',
    '    print(show_i(utf8.char_count([])));',
    '    print(show_i(utf8.char_count([65, 66])));',
    '    print(show_i(utf8.char_count([226, 130, 172])));',
    '    print(show_i(utf8.char_count([240, 159, 152, 128])));',
    '    print(show_i(utf8.char_count([239, 187, 191])));',
    '    print(show_i(utf8.char_count([192, 128])));',
    '    print(show_i(utf8.char_count([65, 192, 128])));',
    '    let bnd: Vec[u8] = [65, 128, 66];',
    '    print(str(utf8.char_boundary(bnd, 0)));',
    '    print(str(utf8.char_boundary(bnd, 1)));',
    '    print(str(utf8.char_boundary(bnd, 2)));',
    '    print(str(utf8.char_boundary(bnd, 3)));',
    '    print(str(utf8.char_boundary(bnd, 4)));',
    '    print(str(utf8.char_boundary(bnd, -1)));',
    '    print(str(utf8.char_boundary([], 0)));',
    '    match utf8.encode("é") {',
    '        Ok(b) => { print(b.to_hex()); }',
    '        Err(e) => { print(e); }',
    '    }',
    '    match utf8.encode("\\u{D800}") {',
    '        Ok(b) => { print(b.to_hex()); }',
    '        Err(e) => { print(e); }',
    '    }',
    '    print(str("\\u{D800}".to_bytes().len()));',
    '    print(str("\\u{D800}".byte_len()));',
    '    print(str("\\u{D800}".to_bytes()[0]));',
    '    print(str("\\u{D800}".to_bytes()[1]));',
    '    print(str("\\u{D800}".to_bytes()[2]));',
    '}',
    '',
  ].join('\n'));
  const utf8Expected_140 = [
    'true', 'true', 'true', 'true', 'true', 'true',
    'false', 'false', 'false', 'false', 'false', 'false', 'false', 'false',
    'false', 'false', 'false',
    'ok:', 'ok:\uFEFFA',
    'err:utf8:字节偏移 0: 过长编码',
    'err:utf8:字节偏移 0: 编码了代理项',
    'err:utf8:字节偏移 0: 序列被截断',
    'err:utf8:字节偏移 0: 游离续字节',
    'ok:A€',
    'err:utf8:字节偏移 1: 非法续字节',
    'err:utf8:字节偏移 2: 非法续字节',
    'err:utf8:字节偏移 1: 过长编码',
    'err:utf8:字节偏移 0: 过长编码',
    'err:utf8:字节偏移 0: 过长编码',
    'err:utf8:字节偏移 0: 序列被截断',
    'ok:0', 'ok:2', 'ok:2', 'ok:4',
    'err:utf8:孤立代理项(0 基 UTF-16 位置 0)',
    'err:utf8:孤立代理项(0 基 UTF-16 位置 1)',
    'err:utf8:孤立代理项(0 基 UTF-16 位置 2)',
    'err:utf8:孤立代理项(0 基 UTF-16 位置 3)',
    'ok:0', 'ok:2', 'ok:1', 'ok:1', 'ok:1',
    'err:utf8:字节偏移 0: 过长编码',
    'err:utf8:字节偏移 1: 过长编码',
    'true', 'false', 'true', 'true', 'false', 'false', 'true',
    'c3a9',
    'utf8:孤立代理项(0 基 UTF-16 位置 0)',
    '3', '3', '239', '191', '189',
  ].join('\n') + '\n';
  const utf8Runs_140 = run3_140(fUtf8_140);
  check('v140.3:utf8 is_valid 严格校验(过长 C0 80/C1 BF/E0 80 80/F0 80 80 80、代理项 ED A0 80、超范围 F4 90 80 80/F5、截断 E2 82/F0 9F 98、游离续字节、BOM 作内容允许)+ BOM 保留解码 + 非零字节偏移 Err(偏移 1/2)+ 非法续字节(期望续字节处取到非续字节)与游离续字节区分 + encode 严格拒孤立代理项(UTF-16 位置:0/1 及非 BMP 前缀后 2/3)+ char_count/char_boundary + utf8.encode 严格 Err 与 to_bytes 宽松 U+FFFD 替换的差异;tree/VM/--no-wasm 逐字一致',
    same3_140(utf8Runs_140, utf8Expected_140), fmt3_140(utf8Runs_140));

  // ---- unicode:码点/标量/孤立代理项三引擎逐字 ----
  const fUni_140 = W140('unicode.ming', [
    'use std.unicode;',
    '',
    'fn show_len(r: Result[str, str]) -> str {',
    '    match r {',
    '        Ok(s) => { return "ok:" + str(s.char_len()) + ":" + str(s.byte_len()); }',
    '        Err(e) => { return "err:" + e; }',
    '    }',
    '}',
    '',
    'fn main() with io {',
    '    print(str(unicode.char_len("")));',
    '    print(str(unicode.char_len("abc")));',
    '    print(str(unicode.char_len("é")));',
    '    print(str(unicode.char_len("\\u{1F600}")));',
    '    print(str(unicode.char_len("\\u{D800}")));',
    '    print(str(unicode.char_len("a\\u{D800}b")));',
    '    let s = "\\u{1F600}";',
    '    print(str(s.char_len()));',
    '    print(str(unicode.char_len(s)));',
    '    print(str(unicode.is_scalar(0)));',
    '    print(str(unicode.is_scalar(65)));',
    '    print(str(unicode.is_scalar(55295)));',
    '    print(str(unicode.is_scalar(55296)));',
    '    print(str(unicode.is_scalar(57343)));',
    '    print(str(unicode.is_scalar(57344)));',
    '    print(str(unicode.is_scalar(1114111)));',
    '    print(str(unicode.is_scalar(1114112)));',
    '    print(str(unicode.is_scalar(-1)));',
    '    print(show_len(unicode.from_codepoint(65)));',
    '    print(show_len(unicode.from_codepoint(1114111)));',
    '    print(show_len(unicode.from_codepoint(128512)));',
    '    print(show_len(unicode.from_codepoint(55296)));',
    '    print(show_len(unicode.from_codepoint(57343)));',
    '    print(show_len(unicode.from_codepoint(1114112)));',
    '    print(show_len(unicode.from_codepoint(-1)));',
    '    let cps = unicode.codepoints("A\\u{1F600}\\u{D800}");',
    '    print(str(cps.len()));',
    '    print(str(cps[0]));',
    '    print(str(cps[1]));',
    '    print(str(cps[2]));',
    '    let cps2 = unicode.codepoints("");',
    '    print(str(cps2.len()));',
    '    let s2 = "A\\u{1F600}";',
    '    print(str(unicode.char_len(s2) == s2.char_len()));',
    '    print(str(unicode.char_len("\\u{D800}") == "\\u{D800}".char_len()));',
    '}',
    '',
  ].join('\n'));
  const uniErr_140 = 'err:unicode:码点不是标量值(须 0..0x10FFFF 且非 0xD800..0xDFFF)';
  const uniExpected_140 = [
    '0', '3', '1', '1', '1', '3', '1', '1',
    'true', 'true', 'true', 'false', 'false', 'true', 'true', 'false', 'false',
    'ok:1:1', 'ok:1:4', 'ok:1:4', uniErr_140, uniErr_140, uniErr_140, uniErr_140,
    '3', '65', '128512', '55296', '0', 'true', 'true',
  ].join('\n') + '\n';
  const uniRuns_140 = run3_140(fUni_140);
  check('v140.4:unicode char_len(与 str.char_len 共用 helper,emoji=1/孤立代理项=1/混合串)与 codepoints(含孤立代理项 UTF-16 码元值 0xD800 出现)值序 + is_scalar 边界(0/0xD7FF/0xD800/0xDFFF/0xE000/0x10FFFF/0x110000/-1)+ from_codepoint 非标量 Err 不回显输入;tree/VM/--no-wasm 逐字一致',
    same3_140(uniRuns_140, uniExpected_140), fmt3_140(uniRuns_140));

  // ---- Err 不回显输入:utf8/unicode 的 Err 文本只含位置/固定原因 ----
  const fEcho_140 = W140('echo.ming', [
    'use std.base64;',
    'use std.utf8;',
    'use std.unicode;',
    '',
    'fn main() with io {',
    '    match base64.decode("TOP!") {',
    '        Ok(b) => { print("unexpected"); }',
    '        Err(e) => { print(e); }',
    '    }',
    '    match utf8.encode("A\\u{D800}SECRET") {',
    '        Ok(b) => { print("unexpected"); }',
    '        Err(e) => { print(e); }',
    '    }',
    '    match unicode.from_codepoint(55296) {',
    '        Ok(s) => { print("unexpected"); }',
    '        Err(e) => { print(e); }',
    '    }',
    '    match unicode.from_codepoint(1114112) {',
    '        Ok(s) => { print("unexpected"); }',
    '        Err(e) => { print(e); }',
    '    }',
    '}',
    '',
  ].join('\n'));
  const echoRuns_140 = run3_140(fEcho_140);
  check('v140.5:utf8/unicode Err 不回显输入内容(TOP!/SECRET/55296/1114112 均不出现在输出),只含 0 基位置/固定原因',
    echoRuns_140.every((r) => r.code === 0
      && !r.stdout.includes('TOP') && !r.stdout.includes('SECRET')
      && !r.stdout.includes('55296') && !r.stdout.includes('1114112')
      && r.stdout.includes('base64:第 3 个字符非法')
      && r.stdout.includes('utf8:孤立代理项(0 基 UTF-16 位置 1)')
      && r.stdout.includes('unicode:码点不是标量值')),
    fmt3_140(echoRuns_140));

  // ---- --strict-wasm:两种 helper 形态 + main(带 io)直调 ----
  const fStrictA_140 = W140('strict_a.ming', [
    'use std.base64;',
    'fn probe(a: i64) -> i64 {',
    '    let s = base64.encode([1, 2, 3]);',
    '    if s == "AQID" { return a + 1; }',
    '    return a;',
    '}',
    'fn main() with io { print(str(probe(1))); }',
    '',
  ].join('\n'));
  const strictA_140 = runMing(['run', fStrictA_140, '--strict-wasm']);
  const plainA_140 = runMing(['run', fStrictA_140]);
  const plainATree_140 = runMing(['run', fStrictA_140, '--tree']);
  const plainANoWasm_140 = runMing(['run', fStrictA_140, '--no-wasm']);
  check('v140.6:--strict-wasm 形态 a(可资格数值签名 fn probe(i64)->i64 内含 base64.encode)→ emit 期非直接调用回落 exit 2、stderr 点名 probe;非 strict/tree/--no-wasm 正常一致',
    strictA_140.code === 2 && strictA_140.stderr.includes('strict-wasm:')
    && strictA_140.stderr.includes('非直接调用') && strictA_140.stderr.includes('probe')
    && plainA_140.code === 0 && plainA_140.stdout === '2\n'
    && plainATree_140.code === 0 && plainATree_140.stdout === '2\n'
    && plainANoWasm_140.code === 0 && plainANoWasm_140.stdout === '2\n',
    `strict=${strictA_140.code}/${JSON.stringify(strictA_140.stderr.slice(0, 140))} plain=${plainA_140.code}:${JSON.stringify(plainA_140.stdout)} tree=${plainATree_140.code}:${JSON.stringify(plainATree_140.stdout)}`);
  const fStrictB_140 = W140('strict_b.ming', [
    'use std.utf8;',
    'fn probe_bytes(b: Vec[u8]) -> i64 {',
    '    match utf8.char_count(b) {',
    '        Ok(n) => { return n; }',
    '        Err(e) => { return -1; }',
    '    }',
    '}',
    'fn main() with io {',
    '    let b: Vec[u8] = [65, 66];',
    '    print(str(probe_bytes(b)));',
    '}',
    '',
  ].join('\n'));
  const strictB_140 = runMing(['run', fStrictB_140, '--strict-wasm']);
  const jsonB_140 = runMing(['run', fStrictB_140, '--json']);
  let jB_140 = null; try { jB_140 = JSON.parse(jsonB_140.stdout); } catch { /* 断言报错 */ }
  check('v140.7:--strict-wasm 形态 b(shape 级不资格 fn probe_bytes(Vec[u8])->i64;u8 不在 wasm numOkElem)→ wasm_status:"none"、strict exit 0(不是回落),输出正常',
    strictB_140.code === 0 && strictB_140.stdout === '2\n'
    && jsonB_140.code === 0 && !!jB_140 && jB_140.ok === true && jB_140.wasm_status === 'none'
    && jB_140.stdout === '2\n',
    `strict=${strictB_140.code}/${JSON.stringify(strictB_140.stdout)} status=${jB_140?.wasm_status} err=${JSON.stringify(strictB_140.stderr.slice(0, 120))}`);
  const fStrictC_140 = W140('strict_c.ming', [
    'use std.base64;',
    'fn main() with io {',
    '    print(base64.encode([1, 2, 3]));',
    '}',
    '',
  ].join('\n'));
  const strictC_140 = runMing(['run', fStrictC_140, '--strict-wasm', '--json']);
  let jC_140 = null; try { jC_140 = JSON.parse(strictC_140.stdout); } catch { /* 断言报错 */ }
  check('v140.8:main 带 io 直接调用新 std:--strict-wasm exit 0、wasm_status:"none"(不因新函数报错)',
    strictC_140.code === 0 && !!jC_140 && jC_140.ok === true
    && jC_140.wasm_status === 'none' && jC_140.stdout === 'AQID\n',
    `code=${strictC_140.code} status=${jC_140?.wasm_status} err=${JSON.stringify(strictC_140.stderr.slice(0, 120))}`);

  // ---- ming cc --emit-c:C1 fail-closed ----
  const ccSrc140 = [
    ['base64', ['use std.base64;', 'fn main() with io {', '    print(base64.encode([1, 2, 3]));', '}', ''].join('\n')],
    ['utf8', ['use std.utf8;', 'fn main() with io {', '    print(str(utf8.is_valid([65])));', '}', ''].join('\n')],
    ['unicode', ['use std.unicode;', 'fn main() with io {', '    print(str(unicode.char_len("hi")));', '}', ''].join('\n')],
  ].map(([name, src]) => {
    const p = W140(`cc_${name}.ming`, src);
    const r = runMing(['cc', p, '--emit-c']);
    return `${name}:${r.code}:${r.stderr.includes('C1 不支持')}`;
  });
  check('v140.9:ming cc --emit-c 对三个新模块均 exit 1 且 stderr 含 "C1 不支持"(不写 C 发射,fail-closed)',
    ccSrc140.every((s) => s.endsWith(':1:true')), ccSrc140.join(' | '));

  // ---- AOT:ming build + node dist/ming-app.mjs 输出一致 ----
  const proj140 = path.join(v140, 'aot');
  fs.mkdirSync(proj140, { recursive: true });
  fs.writeFileSync(path.join(proj140, 'ming.toml'), '[project]\nname = "t1aot"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
  const aotSrc_140 = [
    'use std.base64;',
    'use std.utf8;',
    'use std.unicode;',
    '',
    'fn main() with io {',
    '    let enc = base64.encode([72, 105]);',
    '    print(enc);',
    '    match base64.decode("SGk=") {',
    '        Ok(b) => { print(str(b.len())); }',
    '        Err(e) => { print(e); }',
    '    }',
    '    match utf8.encode("hé") {',
    '        Ok(b) => { print(str(b.len())); }',
    '        Err(e) => { print(e); }',
    '    }',
    '    print(str(unicode.char_len("hi")));',
    '}',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(proj140, 'main.ming'), aotSrc_140, 'utf8');
  const b140 = spawnT(process.execPath, [MING, 'build'], { cwd: proj140, timeout: 60000 });
  const dist140 = path.join(proj140, 'dist', 'ming-app.mjs');
  const rDist140 = (b140.code === 0 && fs.existsSync(dist140))
    ? spawnT(process.execPath, [dist140], { cwd: proj140, timeout: 60000 })
    : { code: -1, stdout: '', stderr: (b140.stderr ?? '') + '(build failed)' };
  const aotRun140 = runMing(['run', path.join(proj140, 'main.ming'), '--tree']);
  const aotWant_140 = 'SGk=\n2\n3\n2\n';
  check('v140.10:AOT:ming build 成功 + node dist/ming-app.mjs 输出与 tree 逐字一致(AQID/解码/utf8.encode/unicode 纯函数走 VM callStd 落产物)',
    b140.code === 0 && rDist140.code === 0 && rDist140.stdout === aotWant_140
    && aotRun140.code === 0 && aotRun140.stdout === aotWant_140,
    `build=${b140.code}/${JSON.stringify(b140.stderr.slice(0, 120))} dist=${rDist140.code}:${JSON.stringify(rDist140.stdout)} tree=${aotRun140.code}:${JSON.stringify(aotRun140.stdout)}`);

  // ---- 参数个数/类型错误的既有诊断码(M3005/M3002) ----
  const arityFiles140 = [
    ['arity', ['use std.base64;', 'fn main() with io {', '    print(base64.encode());', '}', ''].join('\n'), 'M3005'],
    ['type1', ['use std.base64;', 'fn main() with io {', '    let _x = base64.encode("x");', '}', ''].join('\n'), 'M3002'],
    ['type2', ['use std.utf8;', 'fn main() with io {', '    let _x = utf8.encode(1);', '}', ''].join('\n'), 'M3002'],
    ['type3', ['use std.unicode;', 'fn main() with io {', '    let _x = unicode.from_codepoint("x");', '}', ''].join('\n'), 'M3002'],
  ].map(([name, src, code]) => {
    const p = W140(`err_${name}.ming`, src);
    const r = runMing(['check', p]);
    return `${name}:${r.code}:${r.stderr.includes(code)}`;
  });
  check('v140.11:新 std 调用的既有诊断码:arity 错 M3005、参数类型错 M3002(不新增码)',
    arityFiles140.every((s) => s.endsWith(':1:true')), arityFiles140.join(' | '));

  // ---- api:动态计数 + 11 函数签名/effects/panics/cost ----
  const { STD_MODULES: SM140 } = await import('../src/checker.js');
  const { STD_META: SMT140 } = await import('../src/stdmeta.js');
  const modCount140 = Object.keys(SM140).length;
  const fnCount140 = Object.values(SM140).reduce((a, m) => a + m.fns.length, 0);
  const aAll140 = runMing(['api', '--json']);
  let jAll140 = null; try { jAll140 = JSON.parse(aAll140.stdout); } catch { /* 断言报错 */ }
  const aHuman140 = runMing(['api']);
  // 同步锚:24 模块 / 142 函数(后续切片加模块时此处随之更新;§135 为动态推导)
  check('v140.12:ming api 动态计数 = 24 模块 / 142 函数(与 STD_MODULES 同源),含 base64(2)/utf8(5)/unicode(4)/compress(2)/flag(1);人读总数与 --json 一致',
    aAll140.code === 0 && !!jAll140 && jAll140.ok === true
    && modCount140 === 24 && fnCount140 === 142
    && jAll140.modules.length === modCount140
    && jAll140.modules.reduce((a, m) => a + m.functions, 0) === fnCount140
    && ['base64', 'utf8', 'unicode', 'compress', 'flag'].every((m) => jAll140.modules.some((x) => x.name === m && x.module === 'std.' + m && x.functions === SM140[m].fns.length))
    && SM140.base64.fns.length === 2 && SM140.utf8.fns.length === 5 && SM140.unicode.fns.length === 4
    && SM140.compress.fns.length === 2 && SM140.flag.fns.length === 1
    && aHuman140.code === 0 && aHuman140.stdout.includes(`std 模块(${modCount140} 个,共 ${fnCount140} 个函数)`),
    `mod=${modCount140} fn=${fnCount140} json=${jAll140?.modules?.length} human=${JSON.stringify(aHuman140.stdout.slice(0, 80))}`);
  const sig140 = {
    base64: {
      encode: 'fn encode(a: Vec[u8] | Untrusted[Vec[u8]]) -> str | Untrusted[str]',
      decode: 'fn decode(a: str | Untrusted[str]) -> Result[Vec[u8], str] | Result[Untrusted[Vec[u8]], str]',
    },
    utf8: {
      is_valid: 'fn is_valid(a: Vec[u8]) -> bool',
      decode: 'fn decode(a: Vec[u8] | Untrusted[Vec[u8]]) -> Result[str, str] | Result[Untrusted[str], str]',
      encode: 'fn encode(a: str | Untrusted[str]) -> Result[Vec[u8], str] | Result[Untrusted[Vec[u8]], str]',
      char_count: 'fn char_count(a: Vec[u8]) -> Result[i64, str]',
      char_boundary: 'fn char_boundary(a: Vec[u8], b: i64) -> bool',
    },
    unicode: {
      char_len: 'fn char_len(a: str) -> i64',
      codepoints: 'fn codepoints(a: str) -> Vec[i64]',
      is_scalar: 'fn is_scalar(a: i64) -> bool',
      from_codepoint: 'fn from_codepoint(a: i64) -> Result[str, str]',
    },
  };
  const apiDetail140 = [];
  let apiOk140 = true;
  for (const m of ['base64', 'utf8', 'unicode']) {
    const r = runMing(['api', `std.${m}`, '--json']);
    let j = null; try { j = JSON.parse(r.stdout); } catch { /* 断言报错 */ }
    const fns = (j && Array.isArray(j.functions)) ? j.functions : [];
    let ok = r.code === 0 && !!j && j.ok === true && j.module === `std.${m}` && fns.length === Object.keys(sig140[m]).length;
    for (const [n, sig] of Object.entries(sig140[m])) {
      const fn = fns.find((x) => x.name === n);
      const meta = SMT140[m]?.[n];
      if (!fn || fn.signature !== sig || !Array.isArray(fn.effects) || fn.effects.length !== 0
        || !meta || fn.panics !== meta.panics || fn.cost !== meta.cost || !fn.panics || !fn.cost) {
        ok = false;
        apiDetail140.push(`${m}.${n}:${JSON.stringify(fn)}`);
      }
    }
    if (!ok) { apiOk140 = false; apiDetail140.push(`${m}:code=${r.code}:${r.stdout.slice(0, 160)}:${r.stderr.slice(0, 100)}`); }
  }
  check('v140.13:ming api 新模块 11 函数:签名(4 载体分派 override + 7 常规渲染)/effects 为 [](纯函数)/panics/cost 与 STD_META 一致',
    apiOk140, apiDetail140.join(' | ').slice(0, 900));

  // ---- explain:3 个新模块调用点(std 自动解析) ----
  const fExplain140 = W140('explain.ming', [
    'use std.base64;',
    'use std.utf8;',
    'use std.unicode;',
    'fn main() with io {',
    '    let a = base64.decode("QUJD");',
    '    let b = utf8.is_valid([65]);',
    '    let c = unicode.from_codepoint(65);',
    '    print("x");',
    '}',
    '',
  ].join('\n'));
  const expCases140 = [
    [5, 'std.base64.decode', sig140.base64.decode, 'M4011', 'O(n)(输入字符数;数据错返回 Err)'],
    [6, 'std.utf8.is_valid', sig140.utf8.is_valid, '无', 'O(n)(字节数)'],
    [7, 'std.unicode.from_codepoint', sig140.unicode.from_codepoint, 'M4011', 'O(1)'],
  ].map(([ln, callee, sig, panics, cost]) => {
    const r = runMing(['explain', `${fExplain140}:${ln}`, '--json']);
    let j = null; try { j = JSON.parse(r.stdout); } catch { /* 断言报错 */ }
    const ok = r.code === 0 && !!j && j.ok === true && j.found === true && j.kind === 'std'
      && j.callee === callee && j.signature === sig
      && Array.isArray(j.effects) && j.effects.length === 0
      && typeof j.panics === 'string' && j.panics.includes(panics)
      && j.cost === cost;
    return `${ln}:${ok}:${JSON.stringify(j).slice(0, 160)}`;
  });
  check('v140.14:ming explain --json 对三个新模块调用点命中 kind=std/callee 规范化/override 签名/effects 空/panics/cost',
    expCases140.every((s) => s.split(':')[1] === 'true'), expCases140.join(' | ').slice(0, 700));

  // ---- LSP:use std. 补全 + 成员补全 + hover 新函数 + 既有 hover 回归 ----
  const useSrc140 = 'use std.\n';
  const pUse140 = W140('lsp_use.ming', useSrc140);
  const rUse140 = completionFor(pUse140, useSrc140, 0, 8);
  const labelsUse140 = rUse140 ? rUse140.items.map((i) => i.label) : [];
  const expectMembers140 = { base64: ['encode', 'decode'], utf8: ['is_valid', 'decode', 'encode', 'char_count', 'char_boundary'], unicode: ['char_len', 'codepoints', 'is_scalar', 'from_codepoint'] };
  const memberDetail140 = [];
  let membersOk140 = true;
  for (const [m, names] of Object.entries(expectMembers140)) {
    const src = [`use std.${m};`, 'fn main() with io {', `    ${m}.`, '}', ''].join('\n');
    const p = W140(`lsp_${m}.ming`, src);
    const r = completionFor(p, src, 2, 4 + m.length + 1);
    const got = r ? r.items.map((i) => i.label) : null;
    if (!got || JSON.stringify(got) !== JSON.stringify(names)) { membersOk140 = false; memberDetail140.push(`${m}:${JSON.stringify(got)}`); }
  }
  check('v140.15:LSP 补全:use std. 列出新模块(base64/utf8/unicode,kind 9)+ use std.<mod> 后成员补全恰好列出各函数(2/5/4)',
    rUse140 !== null && ['base64', 'utf8', 'unicode'].every((x) => labelsUse140.includes(x))
    && labelsUse140.includes('math') && labelsUse140.includes('mem')
    && rUse140.items.every((i) => i.kind === 9)
    && membersOk140,
    `use=${JSON.stringify(labelsUse140)} members=${memberDetail140.join(' | ')}`);
  const lspSrc140 = ['use std.base64;', 'fn main() with io {', '    let e = base64.encode([1, 2, 3]);', '    print(e);', '}', ''].join('\n');
  const lspFile140 = W140('hover140.ming', lspSrc140);
  const lspUri140 = 'file:///' + lspFile140.split(path.sep).join('/');
  const lspSrcB140 = ['use std.str;', 'fn main() with io {', '    let v = ["a", "b"];', '    print(str.join(v));', '}', ''].join('\n');
  const lspFileB140 = W140('hover140b.ming', lspSrcB140);
  const lspUriB140 = 'file:///' + lspFileB140.split(path.sep).join('/');
  const frame140 = (m) => { const b = JSON.stringify(m); return `Content-Length: ${Buffer.byteLength(b)}\r\n\r\n${b}`; };
  const parseLsp140 = (out) => {
    const rs = [];
    let buf = Buffer.from(out ?? '', 'utf8');
    for (;;) {
      const sep = buf.indexOf('\r\n\r\n');
      if (sep === -1) break;
      const head = buf.slice(0, sep).toString('utf8');
      const mm = head.match(/Content-Length:\s*(\d+)/i);
      if (!mm) { buf = buf.slice(sep + 4); continue; }
      const len = Number(mm[1]);
      if (buf.length < sep + 4 + len) break;
      const body = buf.slice(sep + 4, sep + 4 + len).toString('utf8');
      buf = buf.slice(sep + 4 + len);
      try { rs.push(JSON.parse(body)); } catch { /* 坏体不计数 */ }
    }
    return rs;
  };
  const msgs140 = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    { jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: lspUri140, languageId: 'ming', version: 1, text: lspSrc140 } } },
    { jsonrpc: '2.0', id: 2, method: 'textDocument/hover', params: { textDocument: { uri: lspUri140 }, position: { line: 2, character: 20 } } },
    { jsonrpc: '2.0', id: 3, method: 'textDocument/hover', params: { textDocument: { uri: lspUri140 }, position: { line: 1, character: 4 } } },
    { jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: lspUriB140, languageId: 'ming', version: 1, text: lspSrcB140 } } },
    { jsonrpc: '2.0', id: 4, method: 'textDocument/hover', params: { textDocument: { uri: lspUriB140 }, position: { line: 3, character: 15 } } },
    { jsonrpc: '2.0', id: 5, method: 'shutdown', params: null },
    { jsonrpc: '2.0', method: 'exit', params: null },
  ];
  const rLsp140 = runMing(['lsp'], { stdin: msgs140.map(frame140).join('') });
  const rsLsp140 = parseLsp140(rLsp140.stdout);
  const byId140 = (i) => rsLsp140.find((x) => x.id === i);
  const hoverNew140 = byId140(2)?.result?.contents?.value ?? '';
  const hoverLocal140 = byId140(3)?.result?.contents?.value ?? '';
  const hoverOldStd140 = byId140(4)?.result?.contents?.value ?? '';
  check('v140.16:LSP hover:新函数显示 override 签名 + effects/panics/cost;本地声明 hover 逐字不变(回归);既有 std.str.join hover 不回归',
    rLsp140.code === 0
    && hoverNew140.includes(sig140.base64.encode)
    && hoverNew140.includes('effects: 无')
    && hoverNew140.includes('panics: M4011(内存配额)')
    && hoverNew140.includes('cost: O(n)(输入字节数)')
    && hoverLocal140 === '```ming\nfn main() with io\n```'
    && hoverOldStd140.includes('fn join(a: Vec[str]) -> str')
    && hoverOldStd140.includes('panics: M4011(内存配额)')
    && hoverOldStd140.includes('cost: O(总字符数)(单次拼接)'),
    `code=${rLsp140.code} new=${JSON.stringify(hoverNew140.slice(0, 220))} local=${JSON.stringify(hoverLocal140)} old=${JSON.stringify(hoverOldStd140.slice(0, 160))} err=${rLsp140.stderr.slice(0, 120)}`);

  // ---- 实参不可变(§6.7):clean + 污(Unstr.mark().to_bytes() 污字节)tree/VM/--no-wasm ----
  const fImm140 = W140('imm.ming', [
    'use std.base64;',
    'use std.utf8;',
    'use std.unicode;',
    '',
    'fn main() with io {',
    '    let v: Vec[u8] = [65, 66, 67];',
    '    let s = "abc";',
    '    let vh = v.to_hex();',
    '    let tb = std.unstr.mark("QUJD").to_bytes();',
    '    let th = tb.to_hex();',
    '    let _a1 = base64.encode(v);',
    '    let _a2 = base64.decode("QUJD");',
    '    let _a3 = utf8.is_valid(v);',
    '    let _a4 = utf8.decode(v);',
    '    let _a5 = utf8.encode(s);',
    '    let _a6 = utf8.char_count(v);',
    '    let _a7 = utf8.char_boundary(v, 1);',
    '    let _a8 = unicode.char_len(s);',
    '    let _a9 = unicode.codepoints(s);',
    '    let _b1 = base64.encode(tb);',
    '    let _b2 = utf8.is_valid(tb);',
    '    let _b3 = utf8.decode(tb);',
    '    let _b4 = utf8.char_count(tb);',
    '    let _b5 = utf8.char_boundary(tb, 2);',
    '    let _b6 = unicode.char_len(std.unstr.mark("abc"));',
    '    let badv: Vec[u8] = [192, 128];',
    '    let badh = badv.to_hex();',
    '    let bads = "A\\u{D800}B";',
    '    let badlen = bads.byte_len();',
    '    let _f1 = utf8.decode(badv);',
    '    let _f2 = utf8.char_count(badv);',
    '    let _f3 = utf8.encode(bads);',
    '    print(str(v.to_hex() == vh) + "," + str(s == "abc") + "," + str(tb.to_hex() == th));',
    '    print(str(v.len()) + "," + str(s.char_len()) + "," + str(tb.len()));',
    '    print(str(badv.to_hex() == badh) + "," + str(bads.byte_len() == badlen) + "," + str(bads.char_len() == 3));',
    '}',
    '',
  ].join('\n'));
  const immRuns140 = run3_140(fImm140);
  check('v140.17:实参不可变(§6.7):clean Vec[u8]/str 与污 Vec[u8](unstr.mark().to_bytes()) 经全部新函数调用前后内容/长度/元素不变,并含失败路径(utf8.decode/char_count Vec Err、utf8.encode 孤立代理项 Err)前后快照不变(tree/VM/--no-wasm)',
    same3_140(immRuns140, 'true,true,true\n3,3,4\ntrue,true,true\n') && immRuns140.every((r) => r.stderr === ''),
    fmt3_140(immRuns140));

  // ---- 载体污点:污进污出 + outbytes/outstr 接受污载体返回净标量 ----
  const fTaint140 = W140('taint.ming', [
    'use std.base64;',
    'use std.utf8;',
    'use std.unicode;',
    '',
    'fn main() with io {',
    '    let tb = std.unstr.mark("QUJD").to_bytes();',
    '    let enc = base64.encode(tb);',
    '    print(enc);',
    '    match base64.decode(enc) {',
    '        Ok(b) => { print(b.to_hex()); }',
    '        Err(e) => { print(e); }',
    '    }',
    '    print(str(utf8.is_valid(tb)));',
    '    match utf8.char_count(tb) {',
    '        Ok(n) => { print(str(n)); }',
    '        Err(e) => { print(e); }',
    '    }',
    '    let cs = std.unstr.mark("héllo");',
    '    match utf8.encode(cs) {',
    '        Ok(b) => { print(b.to_hex()); }',
    '        Err(e) => { print(e); }',
    '    }',
    '    print(str(unicode.char_len(cs)));',
    '    match utf8.decode(tb) {',
    '        Ok(s) => { print(s); }',
    '        Err(e) => { print(e); }',
    '    }',
    '}',
    '',
  ].join('\n'));
  const taintExpected140 = 'UVVKRA==\n51554a44\ntrue\n4\n68c3a96c6c6f\n5\nQUJD\n';
  const taintRuns140 = run3_140(fTaint140);
  check('v140.18:载体污进污出(运行时):unstr.mark 污字节 → base64.encode → 污 str → base64.decode → 污 Vec(元素 i64 标签/to_hex 保污);utf8.encode 污 str → 污 Vec;utf8.decode 污 Vec → 污 str;outbytes/outstr(is_valid/char_count/char_len)接受污载体返净标量;tree/VM/--no-wasm 逐字一致',
    same3_140(taintRuns140, taintExpected140), fmt3_140(taintRuns140));

  // ---- 污点门禁正例(净标量赋值/净槽)与反例(M3049) ----
  const fTaintPos140 = W140('taint_pos.ming', [
    'use std.utf8;',
    'use std.unicode;',
    '',
    'fn main() with io {',
    '    let tb = std.unstr.mark("hi").to_bytes();',
    '    let n: i64 = unicode.char_len(std.unstr.mark("hi"));',
    '    let ok: bool = utf8.is_valid(tb);',
    '    let bnd: bool = utf8.char_boundary(tb, 1);',
    '    let _cc = utf8.char_count(tb);',
    '    print(str(n) + "," + str(ok) + "," + str(bnd));',
    '}',
    '',
  ].join('\n'));
  const posCk140 = runMing(['check', fTaintPos140]);
  const posRun140 = runMing(['run', fTaintPos140]);
  check('v140.19:outstr/outbytes 参数位接受污载体并返回净标量(unicode.char_len(Untrusted[str]) → i64、utf8.is_valid/char_boundary(Untrusted[Vec[u8]]) → bool、char_count → Result[i64,str]):check exit 0 且运行 2,true,true',
    posCk140.code === 0 && posCk140.stderr === '' && posRun140.code === 0 && posRun140.stdout === '2,true,true\n',
    `check=${posCk140.code}/${posCk140.stderr.slice(0, 160)} run=${posRun140.code}:${JSON.stringify(posRun140.stdout)}`);
  const fTaintNeg140 = W140('taint_neg.ming', [
    'use std.base64;',
    'use std.utf8;',
    '',
    'fn main() with io {',
    '    let t = std.unstr.mark("QUJD");',
    '    let _a = base64.encode(t);',
    '    let _b = base64.decode(t.to_bytes());',
    '    let _c = utf8.is_valid(t);',
    '    let _v: Vec[u8] = std.unstr.mark("x").to_bytes();',
    '}',
    '',
  ].join('\n'));
  const negCk140 = runMing(['check', fTaintNeg140]);
  const m3049Count140 = (negCk140.stderr.match(/M3049/g) || []).length;
  check('v140.20:载体错配/净槽门禁 M3049(正反例):Untrusted[str]→base64.encode、Untrusted[Vec[u8]]→base64.decode、Untrusted[str]→utf8.is_valid、Untrusted[Vec[u8]]→净 Vec[u8] 槽均报 M3049(共 4 处),不洗白',
    negCk140.code === 1 && m3049Count140 === 4
    && negCk140.stderr.includes('期望 Vec[u8],实际 Untrusted[str]')
    && negCk140.stderr.includes('期望 str,实际 Untrusted[Vec[u8]]'),
    `code=${negCk140.code} m3049=${m3049Count140} err=${negCk140.stderr.slice(0, 300)}`);

  // ---- 计费:--mem-report 总量/事件(§6.5) + --max-alloc M4011 span ----
  const fChg140 = W140('charge.ming', [
    'use std.base64;',
    'use std.utf8;',
    'use std.unicode;',
    '',
    'fn main() with io {',
    '    let _a = base64.encode([1, 2, 3]);',
    '    let _b = base64.decode("QUJD");',
    '    let _c = utf8.decode([65, 66]);',
    '    let _d = utf8.encode("AB");',
    '    let _e = utf8.is_valid([65]);',
    '    let _f = utf8.char_count([65]);',
    '    let _g = utf8.char_boundary([65], 1);',
    '    let _h = unicode.char_len("AB");',
    '    let _i = unicode.codepoints("AB");',
    '    let _j = unicode.from_codepoint(65);',
    '    let _k = unicode.is_scalar(65);',
    '    print("done");',
    '}',
    '',
  ].join('\n'));
  const chgR140 = runMing(['run', fChg140, '--mem-report', '--json']);
  let chgRep140 = null; try { chgRep140 = JSON.parse(chgR140.stderr); } catch { /* 断言报错 */ }
  const fQ140 = W140('charge_q.ming', [
    'use std.utf8;',
    '',
    'fn main() with io {',
    '    let _x = utf8.encode("é");',
    '    let _y = utf8.decode([195, 169]);',
    '    print("ok");',
    '}',
    '',
  ].join('\n'));
  const qR140 = runMing(['run', fQ140, '--mem-report', '--json']);
  let qRep140 = null; try { qRep140 = JSON.parse(qR140.stderr); } catch { /* 断言报错 */ }
  const chgSite = (rep, line, col) => (rep?.sites ?? []).find((s) => s.line === line && s.col === col);
  const chgSitesOk140 = !!chgRep140
    && chgSite(chgRep140, 6, 27)?.alloc === 4 && chgSite(chgRep140, 6, 28)?.alloc === 3
    && chgSite(chgRep140, 7, 27)?.alloc === 3
    && chgSite(chgRep140, 8, 25)?.alloc === 2 && chgSite(chgRep140, 8, 26)?.alloc === 2
    && chgSite(chgRep140, 9, 25)?.alloc === 2
    && chgSite(chgRep140, 14, 32)?.alloc === 2
    && chgSite(chgRep140, 15, 36)?.alloc === 1;
  check('v140.21:计费 §6.5 --mem-report:encode 按输出 UTF-16 长度(4)、decode 按输出字节数(3)、utf8.decode 按输出 UTF-16 长度(2)/utf8.encode 按字节数(2)、codepoints 按元素数(2)、from_codepoint 按 str 长度(1);谓词/计数 0;span = 调用点(含既有 Vec 字面量计费);utf8.encode("é")=2 字节 vs utf8.decode 输出 1 码元',
    chgR140.code === 0 && !!chgRep140 && chgRep140.total === 22 && chgRep140.events === 11 && chgRep140.peak === 22
    && chgSitesOk140
    && qR140.code === 0 && !!qRep140 && qRep140.total === 5 && qRep140.events === 3,
    `chg=${JSON.stringify(chgRep140 && { total: chgRep140.total, events: chgRep140.events, sites: chgRep140.sites.map((s) => `${s.line}:${s.col}=${s.alloc}`) })} q=${JSON.stringify(qRep140 && { total: qRep140.total, events: qRep140.events })}`);
  const fLimit140 = W140('limit.ming', [
    'use std.base64;',
    'fn main() with io {',
    '    let r = base64.decode("QUJD");',
    '    match r {',
    '        Ok(b) => { print(str(b.len())); }',
    '        Err(e) => { print(e); }',
    '    }',
    '}',
    '',
  ].join('\n'));
  const limRuns140 = [runMing(['run', fLimit140, '--max-alloc', '2', '--json']), runMing(['run', fLimit140, '--max-alloc', '2', '--json', '--tree'])];
  const limOk140 = limRuns140.every((r) => {
    let j = null; try { j = JSON.parse(r.stdout); } catch { /* 断言报错 */ }
    const d = j?.diagnostics?.[0];
    return r.code === 101 && !!j && j.ok === false && !!d && d.code === 'M4011'
      && d.line === 3 && d.col === 26 && d.message.includes('累计分配 3 超过上限 2');
  });
  check('v140.22:计费超限 --max-alloc 2:base64.decode("QUJD") 输出 3 字节 → M4011 exit 101,span = 调用点(3:26),VM 与 tree 同口径(消息/位置逐字一致)',
    limOk140, limRuns140.map((r) => `${r.code}:${JSON.stringify(r.stdout.slice(0, 160))}`).join(' | '));

  // ---- 运行时污标记直接断言(进程内 Interp.callStd;防漏打 __taint / 元素 i64 标签) ----
  const { Interp: I140, V: V140, taintStr: ts140, taintBytesOf: tbf140 } = await import('../src/interp.js');
  const it140 = new I140({ entry: {} }, {});
  const tstr140 = (s) => ts140(V140.str(s));
  const tvec140 = (bytes) => { const v = V140.vec(tbf140(Buffer.from(bytes))); v.__taint = true; return v; };
  const cvec140 = (bytes) => V140.vec([...Buffer.from(bytes)].map((b) => V140.int(BigInt(b), 8, false)));
  const okVal140 = (r) => (r && r.tag === 'Ok' ? r.vals[0] : null);
  const vecIsTainted140 = (v, n, bytes) => !!v && v.t === 'vec' && v.__taint === true && v.a.length === n
    && v.a.every((x, i) => x.t === 'int' && x.bits === 64 && Number(x.v) === bytes[i]);
  const vecIsClean140 = (v, n, bytes) => !!v && v.t === 'vec' && v.__taint === undefined && v.a.length === n
    && v.a.every((x, i) => x.t === 'int' && x.bits === 8 && x.signed === false && Number(x.v) === bytes[i]);
  const strIsClean140 = (v) => !!v && v.t === 'str' && v.__taint === undefined;
  const errIsCleanStr140 = (r) => !!r && r.tag === 'Err' && r.vals[0].t === 'str' && r.vals[0].__taint === undefined;
  const b64decT140 = okVal140(it140.callStd('base64', 'decode', [tstr140('QUJD')], null));
  const b64decC140 = okVal140(it140.callStd('base64', 'decode', [V140.str('QUJD')], null));
  const b64encT140 = it140.callStd('base64', 'encode', [tvec140('QUJD')], null);
  const b64encC140 = it140.callStd('base64', 'encode', [cvec140('QUJD')], null);
  const u8encT140 = okVal140(it140.callStd('utf8', 'encode', [tstr140('é')], null));
  const u8encC140 = okVal140(it140.callStd('utf8', 'encode', [V140.str('é')], null));
  const u8decT140 = okVal140(it140.callStd('utf8', 'decode', [tvec140('QUJD')], null));
  const u8decC140 = okVal140(it140.callStd('utf8', 'decode', [cvec140('QUJD')], null));
  const errB64140 = it140.callStd('base64', 'decode', [tstr140('AB==')], null);
  const errU8enc140 = it140.callStd('utf8', 'encode', [tstr140('\uD800')], null);
  const errU8dec140 = it140.callStd('utf8', 'decode', [tvec140([192, 128])], null);
  check('v140.23:运行时污标记(进程内 Interp.callStd 直接断言):base64.decode/utf8.decode 污入 → Ok vec __taint===true + 元素 i64(bits=64)、净入 → 无 __taint + 元素 u8(bits=8);utf8.encode 污入 → 污 Vec、base64.encode 污入 → 污 str;三类 Err(污输入)→ 净 str 无 __taint',
    vecIsTainted140(b64decT140, 3, [65, 66, 67]) && vecIsClean140(b64decC140, 3, [65, 66, 67])
    && vecIsTainted140(u8encT140, 2, [195, 169]) && vecIsClean140(u8encC140, 2, [195, 169])
    && b64encT140 && b64encT140.t === 'str' && b64encT140.__taint === true && b64encT140.v === 'UVVKRA=='
    && strIsClean140(b64encC140) && b64encC140.v === 'UVVKRA=='
    && u8decT140 && u8decT140.t === 'str' && u8decT140.__taint === true && u8decT140.v === 'QUJD'
    && strIsClean140(u8decC140) && u8decC140.v === 'QUJD'
    && errIsCleanStr140(errB64140) && errIsCleanStr140(errU8enc140) && errIsCleanStr140(errU8dec140),
    `decT=${JSON.stringify(b64decT140 && { taint: b64decT140.__taint, bits: b64decT140.a?.[0]?.bits })} decC=${JSON.stringify(b64decC140 && { taint: b64decC140.__taint, bits: b64decC140.a?.[0]?.bits })} encT=${JSON.stringify(u8encT140 && { taint: u8encT140.__taint, bits: u8encT140.a?.[0]?.bits })} encC=${JSON.stringify(u8encC140 && { taint: u8encC140.__taint, bits: u8encC140.a?.[0]?.bits })} errs=${[errB64140, errU8enc140, errU8dec140].map((e) => `${e?.tag}:${e?.vals?.[0]?.__taint}`).join(',')}`);

  // ---- 净/污类型约束(编译期):Err 恒净、净进净出 ----
  const fCleanTy140 = W140('taint_clean_ty.ming', [
    'use std.base64;',
    '',
    'fn main() with io {',
    '    let t = std.unstr.mark("AB==");',
    '    match base64.decode(t) {',
    '        Ok(_b) => { print("unexpected"); }',
    '        Err(e) => { let clean: str = e; print(clean); }',
    '    }',
    '    let s: str = base64.encode([1, 2, 3]);',
    '    print(s);',
    '}',
    '',
  ].join('\n'));
  const cleanCk140 = runMing(['check', fCleanTy140]);
  const cleanRun140 = runMing(['run', fCleanTy140]);
  check('v140.24:净/污输出类型约束:污输入 base64.decode 的 Err 可赋净 str(Err 恒净)、净 Vec 入 base64.encode 结果为净 str;check exit 0 且运行输出固定 Err 文本 + AQID',
    cleanCk140.code === 0 && cleanCk140.stderr === '' && cleanRun140.code === 0
    && cleanRun140.stdout === 'base64:非零尾随位(0 基位置 1)\nAQID\n',
    `check=${cleanCk140.code}/${cleanCk140.stderr.slice(0, 200)} run=${cleanRun140.code}:${JSON.stringify(cleanRun140.stdout)}`);

  try { fs.rmSync(v140, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

