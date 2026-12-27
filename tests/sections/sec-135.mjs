// ===================== 135. plan §23 Wave 1 A5:ming api(std API 查询:签名/效果/panics:/cost:) ====================
secBegin('135');
{
  // 覆盖断言与模块/函数计数一律从 STD_MODULES 动态推导(新增 std 函数时不漂移)。
  const { STD_MODULES } = await import('../src/checker.js');
  const { STD_META, renderSignature, renderType, effectsOf } = await import('../src/stdmeta.js');
  const mods = Object.keys(STD_MODULES);
  const MOD_COUNT = mods.length;
  const FN_COUNT = mods.reduce((a, m) => a + STD_MODULES[m].fns.length, 0);

  // ---- 模块列表 ----
  const aList = runMing(['api']);
  check('v135.1:api 无参人读:模块列表含 std 模块数/函数总数/std.net/std.math(动态计数)',
    aList.code === 0 && new RegExp(`std 模块\\(${MOD_COUNT} 个,共 ${FN_COUNT} 个函数\\)`).test(aList.stdout)
    && aList.stdout.includes('std.net') && aList.stdout.includes('std.math')
    && aList.stdout.includes('用法:ming api'),
    `code=${aList.code} out=${aList.stdout.slice(0, 300)} err=${aList.stderr.slice(0, 200)}`);
  const aListJ = runMing(['api', '--json']);
  let jList = null; try { jList = JSON.parse(aListJ.stdout); } catch { /* 断言报错 */ }
  check('v135.2:api --json:ok:true,modules 项数/函数总数与 STD_MODULES 一致,含 std.net',
    aListJ.code === 0 && !!jList && jList.ok === true && Array.isArray(jList.modules)
    && jList.modules.length === MOD_COUNT
    && jList.modules.every(m => typeof m.name === 'string' && m.module === 'std.' + m.name && Number.isInteger(m.functions) && m.functions > 0)
    && jList.modules.some(m => m.name === 'net' && m.module === 'std.net' && m.functions === STD_MODULES.net.fns.length)
    && jList.modules.reduce((a, m) => a + m.functions, 0) === FN_COUNT,
    JSON.stringify(jList).slice(0, 300));

  // ---- 模块详情(人读 + 等价写法) ----
  const aNet = runMing(['api', 'std.net']);
  const aNetShort = runMing(['api', 'net']);
  check('v135.3:api std.net:4 函数齐备,签名/效果/panics:/cost: 行都在(http_get 含 M3056)',
    aNet.code === 0 && ['http_get', 'http_request', 'http_request_opts', 'serve'].every(n => aNet.stdout.includes('fn ' + n + '('))
    && aNet.stdout.includes('fn http_get(a: str) -> Result[(i64, Untrusted[str]), str]')
    && aNet.stdout.includes('[effect: net]') && /panics: .*M3056/.test(aNet.stdout)
    && /cost:\s+\S+/.test(aNet.stdout),
    `code=${aNet.code} out=${aNet.stdout.slice(0, 400)} err=${aNet.stderr.slice(0, 200)}`);
  check('v135.4:api net 与 api std.net 输出逐字等价(std. 前缀可省)',
    aNet.code === 0 && aNetShort.code === 0 && aNet.stdout === aNetShort.stdout,
    `eq=${aNet.stdout === aNetShort.stdout}`);

  // ---- 单函数 ----
  const aOne = runMing(['api', 'std.net', 'http_get']);
  check('v135.5:api std.net http_get 单函数:标题/签名/panics(:M3056)/cost 齐备',
    aOne.code === 0 && aOne.stdout.includes('std.net.http_get')
    && aOne.stdout.includes('fn http_get(a: str) -> Result[(i64, Untrusted[str]), str]')
    && /panics:.*M3056/.test(aOne.stdout) && /cost:\s+\S+/.test(aOne.stdout),
    `code=${aOne.code} out=${aOne.stdout.slice(0, 300)} err=${aOne.stderr.slice(0, 200)}`);
  const aOneJ = runMing(['api', 'net', 'http_get', '--json']);
  let jOne = null; try { jOne = JSON.parse(aOneJ.stdout); } catch { /* 断言报错 */ }
  check('v135.6:api net http_get --json:ok:true,module=std.net,functions 长度 1,字段齐全',
    aOneJ.code === 0 && !!jOne && jOne.ok === true && jOne.module === 'std.net'
    && Array.isArray(jOne.functions) && jOne.functions.length === 1
    && jOne.functions[0].name === 'http_get'
    && typeof jOne.functions[0].signature === 'string' && jOne.functions[0].signature.startsWith('fn http_get(')
    && Array.isArray(jOne.functions[0].effects) && jOne.functions[0].effects.join(',') === 'net'
    && typeof jOne.functions[0].panics === 'string' && jOne.functions[0].panics.length > 0
    && typeof jOne.functions[0].cost === 'string' && jOne.functions[0].cost.length > 0,
    JSON.stringify(jOne).slice(0, 300));
  const aNetJ = runMing(['api', 'std.net', '--json']);
  let jNet = null; try { jNet = JSON.parse(aNetJ.stdout); } catch { /* 断言报错 */ }
  check('v135.7:api std.net --json:4 函数字段齐备;http_request 带 min=3/max=4',
    aNetJ.code === 0 && !!jNet && jNet.ok === true && jNet.module === 'std.net' && jNet.functions.length === 4
    && jNet.functions.every(f => f.name && typeof f.signature === 'string' && Array.isArray(f.effects) && f.panics && f.cost)
    && jNet.functions.every(f => f.effects.join(',') === 'net')
    && jNet.functions.find(f => f.name === 'http_request')?.min === 3
    && jNet.functions.find(f => f.name === 'http_request')?.max === 4,
    JSON.stringify(jNet).slice(0, 400));

  // ---- sync 覆盖签名(STD_MODULES 占位形状 → GUIDE §18 权威签名) ----
  const aSync = runMing(['api', 'sync']);
  check('v135.8:api sync 使用覆盖签名(spawn_all/join 含 Join[R]/Vec[Result[R, str]])',
    aSync.code === 0 && aSync.stdout.includes('fn spawn_all(f: (T) -> R, xs: Vec[T]) -> Vec[Result[R, str]]')
    && aSync.stdout.includes('fn join(h: Join[R]) -> Result[R, str]')
    && aSync.stdout.includes('fn spawn(f: (T1..Tn) -> R, args...) -> Join[R]'),
    `code=${aSync.code} out=${aSync.stdout.slice(0, 400)} err=${aSync.stderr.slice(0, 200)}`);

  // ---- 错误路径 ----
  const aBadMod = runMing(['api', 'std.nope']);
  const aBadModJ = runMing(['api', 'std.nope', '--json']);
  let jBadMod = null; try { jBadMod = JSON.parse(aBadModJ.stdout); } catch { /* 断言报错 */ }
  check('v135.9:未知模块 exit 1(人读具名+可用列表;JSON {ok:false,error})',
    aBadMod.code === 1 && /未知标准库模块 "std\.nope"/.test(aBadMod.stderr) && /可用:math/.test(aBadMod.stderr)
    && aBadModJ.code === 1 && !!jBadMod && jBadMod.ok === false && /未知标准库模块/.test(jBadMod.error),
    `code=${aBadMod.code}/${aBadModJ.code} err=${aBadMod.stderr.slice(0, 150)} json=${JSON.stringify(jBadMod).slice(0, 150)}`);
  const aBadFn = runMing(['api', 'net', 'http_ge']);
  const aBadFnJ = runMing(['api', 'net', 'http_ge', '--json']);
  let jBadFn = null; try { jBadFn = JSON.parse(aBadFnJ.stdout); } catch { /* 断言报错 */ }
  check('v135.10:未知函数 exit 1 + 最接近建议 http_get(人读与 JSON 均含)',
    aBadFn.code === 1 && /未知函数 std\.net\.http_ge/.test(aBadFn.stderr) && /最接近:http_get/.test(aBadFn.stderr)
    && aBadFnJ.code === 1 && !!jBadFn && jBadFn.ok === false && /最接近:http_get/.test(jBadFn.error),
    `code=${aBadFn.code}/${aBadFnJ.code} err=${aBadFn.stderr.slice(0, 200)} json=${JSON.stringify(jBadFn).slice(0, 200)}`);

  // ---- 参数纪律 ----
  const aFlag = runMing(['api', '--foo']);
  const aHost = runMing(['api', '--host', 'x']);
  const aExtra = runMing(['api', 'net', 'http_get', 'extra']);
  check('v135.11:api 参数纪律:未知旗标/--host/过多位置参数 均 exit 1 且具名',
    aFlag.code === 1 && /api 不识别旗标:--foo/.test(aFlag.stderr)
    && aHost.code === 1 && /--host 只用于 ming run/.test(aHost.stderr)
    && aExtra.code === 1 && /最多接受两个位置参数/.test(aExtra.stderr),
    `flag=${aFlag.code}:${aFlag.stderr.slice(0, 80)} host=${aHost.code}:${aHost.stderr.slice(0, 80)} extra=${aExtra.code}:${aExtra.stderr.slice(0, 80)}`);

  // ---- 覆盖断言(进程内:STD_MODULES ↔ STD_META 一一对应 + 所有函数可渲染) ----
  const metaMods = Object.keys(STD_META);
  const missing = mods.filter(m => !STD_META[m]);
  const extra = metaMods.filter(m => !STD_MODULES[m]);
  const fnMissing = [], fnExtra = [], badFields = [], badSig = [];
  for (const m of mods) {
    if (!STD_META[m]) continue;
    const sFns = new Set(STD_MODULES[m].fns.map(f => f.name));
    const mFns = new Set(Object.keys(STD_META[m]));
    for (const n of sFns) if (!mFns.has(n)) fnMissing.push(m + '.' + n);
    for (const n of mFns) if (!sFns.has(n)) fnExtra.push(m + '.' + n);
    for (const f of STD_MODULES[m].fns) {
      const e = STD_META[m]?.[f.name];
      if (!e || typeof e.panics !== 'string' || !e.panics || typeof e.cost !== 'string' || !e.cost) badFields.push(m + '.' + f.name);
      const sig = renderSignature(m, f);
      if (typeof sig !== 'string' || !sig.startsWith('fn ' + f.name + '(')) badSig.push(m + '.' + f.name + ':' + sig);
    }
  }
  check(`v135.12:stdmeta 与 STD_MODULES 完全对应(${MOD_COUNT} 模块/${FN_COUNT} 函数,缺/多均 0)`,
    missing.length === 0 && extra.length === 0 && fnMissing.length === 0 && fnExtra.length === 0,
    `missingMod=${missing.join(',')} extraMod=${extra.join(',')} missingFn=${fnMissing.slice(0, 8).join(',')} extraFn=${fnExtra.slice(0, 8).join(',')}`);
  check(`v135.13:全部 ${FN_COUNT} 个函数 panics/cost 非空字符串,且 renderSignature 均以 fn <name>( 开头`,
    badFields.length === 0 && badSig.length === 0,
    `badFields=${badFields.slice(0, 8).join(',')} badSig=${badSig.slice(0, 8).join(',')}`);
  check('v135.14:effectsOf 与 STD_MODULES.effect 一致(有 effect 的模块抽样:fs/net/time/sync/mem)',
    (() => {
      for (const [m, n] of [['fs', 'read_file'], ['net', 'http_get'], ['time', 'sleep'], ['sync', 'spawn'], ['mem', 'alloc']]) {
        const f = STD_MODULES[m].fns.find(x => x.name === n);
        const eff = effectsOf(f);
        if (eff.join(',') !== f.effect) return false;
      }
      const pure = STD_MODULES.math.fns[0];
      return effectsOf(pure).length === 0;
    })(),
    'effectsOf 与 STD_MODULES.effect 不一致');

  // ---- CLI 全模块覆盖:每个模块逐个 api <mod> --json,全部函数字段齐备 ----
  let allOk = true; const badMods = [];
  for (const m of mods) {
    const r = runMing(['api', 'std.' + m, '--json']);
    let j = null; try { j = JSON.parse(r.stdout); } catch { /* 断言报错 */ }
    const ok = r.code === 0 && !!j && j.ok === true && j.module === 'std.' + m
      && Array.isArray(j.functions) && j.functions.length === STD_MODULES[m].fns.length
      && j.functions.every(f => f.name && typeof f.signature === 'string' && Array.isArray(f.effects)
        && typeof f.panics === 'string' && f.panics.length > 0 && typeof f.cost === 'string' && f.cost.length > 0);
    if (!ok) { allOk = false; badMods.push(m); }
  }
  check(`v135.15:${MOD_COUNT} 个模块逐一 api std.<m> --json 全部 ok、函数数匹配且每函数字段非空`,
    allOk, `badMods=${badMods.join(',')}`);

  // ---- help/usage 列出 api ----
  const aHelp = runMing(['help']);
  check('v135.16:ming help 用法含 ming api 行与 panics:/cost: 说明',
    aHelp.code === 0 && /ming api\s+\[std\.<模块>\|<模块>\] \[函数名\] \[--json\]/.test(aHelp.stdout)
    && aHelp.stdout.includes('panics:') && aHelp.stdout.includes('cost:'),
    `code=${aHelp.code} out=${aHelp.stdout.slice(0, 200)}`);

  // ---- review 修复回归(MAJOR-2:typeStr 对齐;MINOR:json 载体分派/未知模块建议/spawn_all M4012) ----
  const aTime = runMing(['api', 'time']);
  check('v135.17:api time 使用 checker.typeStr 口径:unit 渲染为 () 而非 unit',
    aTime.code === 0 && aTime.stdout.includes('fn sleep(a: i64) -> ()')
    && !aTime.stdout.includes('-> unit'),
    `code=${aTime.code} out=${aTime.stdout.slice(0, 250)}`);
  const aServe = runMing(['api', 'net', 'serve']);
  check('v135.18:api net serve 函数类型渲染为 (Untrusted[Json]) -> Json(无 fn 前缀)',
    aServe.code === 0 && aServe.stdout.includes('b: (Untrusted[Json]) -> Json')
    && !aServe.stdout.includes('fn(Untrusted'),
    `code=${aServe.code} out=${aServe.stdout.slice(0, 250)}`);
  const aJsonMod = runMing(['api', 'json']);
  const aJsonParse = runMing(['api', 'json', 'parse']);
  const aJsonSU = runMing(['api', 'json', 'stringify_untrusted']);
  check('v135.19:api json:jsonval 显示 (JSON 兼容);parse/stringify_untrusted 载体分派签名覆盖',
    aJsonMod.code === 0 && aJsonMod.stdout.includes('fn stringify(a: (JSON 兼容)) -> str')
    && aJsonParse.code === 0 && aJsonParse.stdout.includes('Untrusted[Json]') && aJsonParse.stdout.includes('Result[Json, str]')
    && aJsonSU.code === 0 && aJsonSU.stdout.includes('Untrusted[str]')
    && aJsonSU.stdout.includes('v: (JSON 兼容) | Untrusted[Json]'),
    `json=${aJsonMod.stdout.slice(0, 200)} parse=${aJsonParse.stdout.slice(0, 200)} su=${aJsonSU.stdout.slice(0, 200)}`);
  const aNeet = runMing(['api', 'neet']);
  check('v135.20:未知模块 exit 1 且给最接近名建议(api neet → 最接近:net)',
    aNeet.code === 1 && /未知标准库模块 "neet"/.test(aNeet.stderr) && /最接近:net/.test(aNeet.stderr),
    `code=${aNeet.code} err=${aNeet.stderr.slice(0, 200)}`);
  const aBadMod2 = runMing(['api', 'std.neet', '--json']);
  let jBadMod2 = null; try { jBadMod2 = JSON.parse(aBadMod2.stdout); } catch { /* 断言报错 */ }
  check('v135.21:未知模块 --json 同样带最接近名建议(错误形状 {ok:false,error})',
    aBadMod2.code === 1 && !!jBadMod2 && jBadMod2.ok === false && /最接近:net/.test(jBadMod2.error),
    `code=${aBadMod2.code} json=${JSON.stringify(jBadMod2).slice(0, 200)}`);

  // 全部函数签名质量:非覆盖签名无 ? 与 fn( 前缀;覆盖签名存在且以 fn <name>( 开头
  const { STD_SIG_OVERRIDES } = await import('../src/stdmeta.js');
  const badTypes = [], overrideBad = [];
  for (const m of mods) {
    for (const f of STD_MODULES[m].fns) {
      const sig = renderSignature(m, f);
      if (STD_SIG_OVERRIDES[m]?.[f.name]) {
        if (!sig.startsWith('fn ' + f.name + '(')) overrideBad.push(m + '.' + f.name + ':' + sig);
      } else if (sig.includes('?') || sig.includes('fn(')) {
        badTypes.push(m + '.' + f.name + ':' + sig);
      }
    }
  }
  check('v135.22:全部非覆盖签名不含 "?" 或 "fn(" 前缀;覆盖签名均以 fn <name>( 开头',
    badTypes.length === 0 && overrideBad.length === 0,
    `badTypes=${badTypes.slice(0, 5).join(' ; ')} overrideBad=${overrideBad.slice(0, 5).join(' ; ')}`);

  // 签名类型串可被 parser 解析(全量:排除 override 与 (JSON 兼容) 特殊文本;当前 120 个函数)
  const { parse: parseProbe } = await import('../src/parser.js');
  let parsedCount = 0; const parseBad = [];
  for (const m of mods) {
    for (const f of STD_MODULES[m].fns) {
      if (STD_SIG_OVERRIDES[m]?.[f.name]) continue;
      let skip = false;
      const ptypes = [];
      for (const p of f.params) {
        if (typeof p === 'string' && p === 'jsonval') { skip = true; break; }
        ptypes.push(renderType(p));
      }
      if (skip) continue;
      const ret = renderType(f.ret);
      const src = `fn probe(${ptypes.map((t, i) => `p${i}: ${t}`).join(', ')}) -> ${ret} {\n}\n`;
      const r = parseProbe('probe.ming', src);
      parsedCount++;
      if (r.diags.length) parseBad.push(m + '.' + f.name + ' :: ' + src.trim().replace(/\n/g, ' ') + ' :: ' + r.diags[0].message);
    }
  }
  check('v135.23:全部可表达签名类型串可被 parser 解析(排除 override 与 jsonval 特殊文本;≥100 个)',
    parseBad.length === 0 && parsedCount >= 100,
    `parsed=${parsedCount} bad=${parseBad.slice(0, 5).join(' ; ')}`);

  // MAJOR-1 回归:sync.spawn_all panics 含 M4012;spawn/spawn_all cost 提及序列化
  check('v135.24:sync.spawn_all panics 含 M4012(墙钟配额);spawn/spawn_all cost 提及序列化',
    STD_META.sync.spawn_all.panics.includes('M4012')
    && STD_META.sync.spawn.cost.includes('序列化')
    && STD_META.sync.spawn_all.cost.includes('序列化'),
    `spawn_all.panics=${STD_META.sync.spawn_all.panics} spawn.cost=${STD_META.sync.spawn.cost}`);

  // MAJOR(review 第 2 轮):bin.unpack_* 6 函数载体分派签名 + override 总数口径
  const aBin = runMing(['api', 'bin']);
  const binUnpacks = ['unpack_u16_le', 'unpack_u16_be', 'unpack_u32_le', 'unpack_u32_be', 'unpack_u64_le', 'unpack_u64_be'];
  check('v135.25:api bin:6 个 unpack_* 载体分派签名含 Vec[u8] | Untrusted[Vec[u8]] 与 Result[Untrusted[i64], str]',
    aBin.code === 0 && binUnpacks.every(n => aBin.stdout.includes(
      `fn ${n}(a: Vec[u8] | Untrusted[Vec[u8]], b: i64) -> Result[i64, str] | Result[Untrusted[i64], str]`)),
    `code=${aBin.code} out=${aBin.stdout.slice(0, 600)}`);
  const ovCount = Object.values(STD_SIG_OVERRIDES).reduce((a, o) => a + Object.keys(o).length, 0);
  check('v135.26:STD_SIG_OVERRIDES 共 19 项(sync 5 + json 2 + bin 6 + base64 2 + utf8 2 + compress 2),覆盖函数均在 STD_MODULES 中存在',
    ovCount === 19
    && Object.entries(STD_SIG_OVERRIDES).every(([m, o]) => Object.keys(o).every(n => STD_MODULES[m]?.fns.some(f => f.name === n))),
    `ovCount=${ovCount}`);
}

