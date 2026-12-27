// ===================== 162. P2-1a:std 表面元数据单源视图 + 元数据↔引擎一致性守卫 =====================
secBegin('162');
// 覆盖（进程内导入 checker/stdmeta/interp/wasm/cbackend/explain + 临时目录 + 一次性 CLI 子进程,无端口/无监听 → 测试分组见 manifest）:
//   v162.1 STD_SURFACE/stdFunctionInfo 表面完备:24 模块/142 函数(STD_MODULES 动态推导)、
//          stdmeta.STD_MODULES === checker.STD_MODULES 同一对象引用(P2-1b-1 定义归位 stdmeta,checker 重导出)、
//          STD_MODULE_DESC/STD_META/STD_SIG_OVERRIDES 对应、每函数 {effects,mut,auth,wasm,c}
//          形状/effects 派生一致/mut=false、未知函数返回 null、STD_MODULES 函数项无 mut/mutParams 键
//          (mem.free 的 Ptr[mut u8] 是类型层指针可变性,不是函数 mut 项);
//          P2-1b-1 静态边/导入序:typestr.js 零 import 叶子、stdmeta 不导入 checker(导入 typestr)、
//          checker 导入 stdmeta+typestr 并重导出;stdmeta-first/checker-first/typestr-first/explain-first
//          子进程导入序无 TDZ,api 子进程可用。
//   v162.2 interp callStd switch 静态锁定:142 case 标签与 STD_MODULES 集合相等(缺=0 多=0 重=0)。
//   v162.3 参数化授权面:STD_SURFACE.auth.fs/net 深等于 interp FS_PATH_ARGS/NET_URL_ARGS;
//          P2-1b-2 起断言引用同一对象(单源派生)、interp 无字面表且导入 stdmeta、
//          stdmeta/checker 无回边 interp、stdmeta 不导入 checker / checker 导入 stdmeta(无环,
//          P2-1b-1)、interp-first/stdmeta-first 子进程导入序无环;
//          proc.exec=0;域键 ∈ checker {fs,net,net-scheme,exec};arg 位合法且 accessor auth 一致;
//          3 个运行时探针 copy_file 第 2 参 → M3054、http_request URL 第 1 参 → M3056、
//          proc.exec argv0 → M3057(exit 101,门禁先于实际 I/O/网络/子进程)。
//   v162.4 wasm 导入面:STD_SURFACE.wasm.imports 顺序/集合 == wasm.js MATH_IMPORTS(26 纯 f64 math,
//          含零参 pi/e;P2-2a 补齐 min/max/pi/e,无缺口);--strict-wasm 真实执行 wasm_status:"ok"
//          且 tree/no-wasm/默认输出逐字一致(NaN/±0/±Infinity/常量与普通值边界)。
//   v162.5 C 发射面:MATH_SAFE(6)/FS_SIGS(16)/NET_SIGS(1)/mem(2) 名称/arity 与 STD_MODULES 对齐;
//          accessor c 非 null 恰为 25 个且 requires 旗标正确(null/fsEffects/netEffects/unsafe);
//          C 排除 fs.metadata/net.serve/http_request/http_request_opts/proc.exec 记录为表面事实;
//          P2-1b-3 表派生:顺序/paths/ret 表形自 STD_SURFACE.c+auth 派生(非字面表/静态导入边)、
//          cbackend-first/stdmeta-first 导入序无环、math/fs/net 代表夹具 --emit-c 发射一致
//          (fs 授权调用数 = auth args 总长度 4:read 1 + write 1 + copy 2)。
//   v162.6 ming api 输出形状不变、无元数据字段泄漏:模块列表/模块详情 JSON 键集合精确,
//          每项 signature/effects/panics/cost 与 STD_MODULES/STD_META/accessor 一致;
//          人读输出无 wasm:/requires:/argKind/mut: 等新字段 token;
//          cmdApi 静态边:经 lazyStdmeta() 取 STD_MODULES,函数体内无 checker.js import(P2-1b-4)。
//   v162.7 explain 与元数据同源:explainAt std.net.http_get(std)与 std.json.parse(纯)的
//          signature/effects/panics/cost 与 stdmeta/accessor 一致、键集合不变;src/doc.js 不引用 stdmeta;
//          静态边:explain.js 从 stdmeta.js 导入 STD_MODULES、BUILTIN_FNS 仍来自 checker.js,
//          stdmeta.js 定义并导出 STD_MODULES、从 typestr.js 导入 typeStr、不导入 checker.js;
//          checker.js 从 stdmeta.js 导入并重导出 STD_MODULES,从 typestr.js 导入并重导出(P2-1b-1)。
{
  const eq162 = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const canon162 = (v) => {
    if (Array.isArray(v)) return '[' + v.map(canon162).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon162(v[k])).join(',') + '}';
    return JSON.stringify(v);
  };
  const deep162 = (a, b) => canon162(a) === canon162(b);
  const sortedKeys162 = (o) => Object.keys(o).sort();
  const sameKeySet162 = (a, b) => eq162(sortedKeys162(a), sortedKeys162(b));
  const hasKey162 = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  const { STD_MODULES: STD_MODULES_CHECKER } = await import('../src/checker.js');
  const { STD_MODULES, STD_META, STD_MODULE_DESC, STD_SIG_OVERRIDES, STD_SURFACE, stdFunctionInfo, effectsOf, renderSignature } = await import('../src/stdmeta.js');
  const identity162 = STD_MODULES === STD_MODULES_CHECKER;
  const mods162 = Object.keys(STD_MODULES);
  const all162 = [];
  for (const m of mods162) for (const f of STD_MODULES[m].fns) all162.push([m, f]);
  const modCount162 = mods162.length;
  const fnCount162 = all162.length;
  const byName162 = (mod, name) => STD_MODULES[mod]?.fns.find((f) => f.name === name);

  // ---- v162.1 表面完备 ----
  {
    const bad = [];
    const surfaceOk = !!STD_SURFACE && STD_SURFACE.schema === 'ming-std-surface/1'
      && eq162(sortedKeys162(STD_SURFACE.auth), ['fs', 'net', 'proc'])
      && eq162(sortedKeys162(STD_SURFACE.c), ['fs', 'mathSafe', 'mem', 'net'])
      && Array.isArray(STD_SURFACE.wasm?.imports) && STD_SURFACE.mut === false;
    if (!surfaceOk) bad.push('surface-shape');
    if (!sameKeySet162(STD_MODULE_DESC, STD_MODULES)) bad.push('desc-modules');
    for (const m of mods162) {
      const d = STD_MODULE_DESC[m];
      if (typeof d !== 'string' || !d.trim()) bad.push('desc:' + m);
    }
    if (!sameKeySet162(STD_META, STD_MODULES)) bad.push('meta-modules');
    const overrideMods = Object.keys(STD_SIG_OVERRIDES);
    for (const m of overrideMods) {
      if (!hasKey162(STD_MODULES, m)) { bad.push('override-mod:' + m); continue; }
      const names = new Set(STD_MODULES[m].fns.map((f) => f.name));
      for (const n of Object.keys(STD_SIG_OVERRIDES[m])) if (!names.has(n)) bad.push('override-fn:' + m + '.' + n);
    }
    for (const [m, f] of all162) {
      const key = m + '.' + f.name;
      const meta = STD_META[m]?.[f.name];
      if (!meta || typeof meta.panics !== 'string' || !meta.panics.trim() || typeof meta.cost !== 'string' || !meta.cost.trim()) bad.push('meta:' + key);
      if (hasKey162(f, 'mut') || hasKey162(f, 'mutParams')) bad.push('mut-key:' + key);
      const info = stdFunctionInfo(m, f.name);
      if (!info) { bad.push('info-null:' + key); continue; }
      if (!eq162(sortedKeys162(info), ['auth', 'c', 'effects', 'mut', 'wasm'])) bad.push('info-keys:' + key);
      const eff = f.effect ? [f.effect] : [];
      if (!eq162(info.effects, eff) || !eq162(info.effects, effectsOf(f))) bad.push('info-effects:' + key);
      if (info.mut !== false) bad.push('info-mut:' + key);
      const sig = renderSignature(m, f);
      if (typeof sig !== 'string' || !sig.startsWith('fn ' + f.name + '(')) bad.push('sig:' + key);
    }
    const unknownOk = stdFunctionInfo('__no_mod__', 'x') === null && stdFunctionInfo('math', '__no_fn__') === null;
    const checkerSrc162 = fs.readFileSync(path.join(ROOT, 'src', 'checker.js'), 'utf8');
    const stdmetaSrc162 = fs.readFileSync(path.join(ROOT, 'src', 'stdmeta.js'), 'utf8');
    const typestrSrc162 = fs.readFileSync(path.join(ROOT, 'src', 'typestr.js'), 'utf8');
    const typestrLeafOk = !/^\s*import\b/m.test(typestrSrc162)
      && !/\bfrom\s+['"]\.\//.test(typestrSrc162)
      && /export\s+function\s+typeStr\s*\(/.test(typestrSrc162)
      && /export\s+function\s+resolveT\s*\(/.test(typestrSrc162);
    const importEdgesOk = !/from\s+['"]\.\/checker\.js['"]/.test(stdmetaSrc162)
      && /import\s*\{[^}]*\btypeStr\b[^}]*\}\s*from\s*['"]\.\/typestr\.js['"]/.test(stdmetaSrc162)
      && /export\s+const\s+STD_MODULES\s*=\s*\{/.test(stdmetaSrc162)
      && /import\s*\{[^}]*\bSTD_MODULES\b[^}]*\}\s*from\s*['"]\.\/stdmeta\.js['"]/.test(checkerSrc162)
      && /export\s*\{[^}]*\bSTD_MODULES\b[^}]*\}\s*from\s*['"]\.\/stdmeta\.js['"]/.test(checkerSrc162)
      && /import\s*\{[^}]*\btypeStr\b[^}]*\}\s*from\s*['"]\.\/typestr\.js['"]/.test(checkerSrc162)
      && /export\s*\{[^}]*\btypeStr\b[^}]*\}\s*from\s*['"]\.\/typestr\.js['"]/.test(checkerSrc162);
    const { execFileSync: execFileSync162 } = await import('node:child_process');
    const { pathToFileURL: pathToFileURL162 } = await import('node:url');
    const u162 = (rel) => pathToFileURL162(path.join(ROOT, 'src', rel)).href;
    const probe162 = (expr) => {
      try {
        execFileSync162(process.execPath, ['--input-type=module', '-e', expr], { cwd: ROOT, stdio: 'pipe', timeout: 20000 });
        return true;
      } catch { return false; }
    };
    const identityProbe = (first, second) => probe162(
      `import(${JSON.stringify(first)}).then(async (a) => { const b = await import(${JSON.stringify(second)}); const c = await import(${JSON.stringify(u162('checker.js'))}); const t = await import(${JSON.stringify(u162('typestr.js'))}); if (!a.STD_MODULES || a.STD_MODULES !== b.STD_MODULES || c.STD_MODULES !== a.STD_MODULES || c.typeStr !== t.typeStr) process.exit(3); });`
    );
    const orderOk162 = identityProbe(u162('stdmeta.js'), u162('checker.js'))
      && identityProbe(u162('checker.js'), u162('stdmeta.js'))
      && probe162(`import(${JSON.stringify(u162('typestr.js'))}).then(async (t) => { const s = await import(${JSON.stringify(u162('stdmeta.js'))}); const c = await import(${JSON.stringify(u162('checker.js'))}); if (typeof t.typeStr !== 'function' || c.typeStr !== t.typeStr || s.STD_MODULES !== c.STD_MODULES || s.renderType({ k: 'int', bits: 64, signed: true }) !== 'i64') process.exit(3); });`)
      && probe162(`import(${JSON.stringify(u162('explain.js'))}).then(async (e) => { const s = await import(${JSON.stringify(u162('stdmeta.js'))}); const c = await import(${JSON.stringify(u162('checker.js'))}); if (typeof e.explainAt !== 'function' || s.STD_MODULES !== c.STD_MODULES) process.exit(3); });`);
    const apiOrderOk = runMing(['api', 'net', 'http_get', '--json']).code === 0;
    check(`v162.1:STD_SURFACE/stdFunctionInfo 表面完备(${modCount162} 模块/${fnCount162} 函数):schema/auth/c/mut/desc/meta/override/effects/mut 全一致,stdmeta/checker STD_MODULES 同引用,未知返回 null;typestr 叶子/stdmeta 无 checker 边/导入序 4 探针+api`,
      surfaceOk && identity162 && bad.length === 0 && unknownOk && typestrLeafOk && importEdgesOk && orderOk162 && apiOrderOk,
      `surface=${surfaceOk} identity=${identity162} unknown=${unknownOk} bad=${bad.slice(0, 10).join(',')} leaf=${typestrLeafOk} edges=${importEdgesOk} order=${orderOk162} api=${apiOrderOk}`);
  }

  // ---- v162.2 interp callStd 静态分派锁 ----
  {
    const interpSrc = fs.readFileSync(path.join(ROOT, 'src', 'interp.js'), 'utf8');
    const start = interpSrc.indexOf('  callStd(modName, fnName, args, span) {');
    const end = start >= 0 ? interpSrc.indexOf('\n  toMingJson(', start) : -1;
    const body = start >= 0 && end > start ? interpSrc.slice(start, end) : '';
    const cases = [...body.matchAll(/case '([a-z0-9_]+)\.([a-z0-9_]+)':/g)].map((mm) => mm[1] + '.' + mm[2]);
    const unique = [...new Set(cases)];
    const expected = all162.map(([m, f]) => m + '.' + f.name);
    const missing = expected.filter((x) => !unique.includes(x));
    const extra = unique.filter((x) => !expected.includes(x));
    const dupes = cases.length - unique.length;
    check(`v162.2:interp callStd switch 静态锁定(${unique.length} case 标签):与 STD_MODULES 集合相等,缺=0 多=0 重=0`,
      start >= 0 && end > start && body.includes('this.fsGate(') && body.includes('this.netGate(') && body.includes('this.execGate(')
      && cases.length === expected.length && dupes === 0 && missing.length === 0 && extra.length === 0,
      `start=${start} end=${end} cases=${cases.length} unique=${unique.length} dupes=${dupes} missing=${missing.slice(0, 8).join(',')} extra=${extra.slice(0, 8).join(',')}`);
  }

  // ---- v162.3 参数化授权面 + 3 运行时探针 ----
  {
    const { FS_PATH_ARGS, NET_URL_ARGS } = await import('../src/interp.js');
    const A = STD_SURFACE.auth;
    const checkerDomains = ['fs', 'net', 'net-scheme', 'exec'];
    const domainsOk = A.fs.domains.concat(A.net.domains, A.proc.domains).every((d) => checkerDomains.includes(d));
    const tablesOk = deep162(A.fs.args, FS_PATH_ARGS) && deep162(A.net.args, NET_URL_ARGS)
      && A.fs.effect === 'fs' && A.fs.argKind === 'path' && eq162(A.fs.domains, ['fs'])
      && A.net.effect === 'net' && A.net.argKind === 'url' && eq162(A.net.domains, ['net', 'net-scheme'])
      && A.proc.effect === 'proc' && A.proc.argKind === 'argv0' && eq162(A.proc.domains, ['exec'])
      && sameKeySet162(A.proc.args, { exec: 0 }) && A.proc.args.exec === 0;
    const interpSrc = fs.readFileSync(path.join(ROOT, 'src', 'interp.js'), 'utf8');
    const stdmetaSrc = fs.readFileSync(path.join(ROOT, 'src', 'stdmeta.js'), 'utf8');
    const checkerSrc = fs.readFileSync(path.join(ROOT, 'src', 'checker.js'), 'utf8');
    const deriveOk = FS_PATH_ARGS === A.fs.args && NET_URL_ARGS === A.net.args
      && interpSrc.includes("import { STD_SURFACE } from './stdmeta.js';")
      && !/export const FS_PATH_ARGS = \{/.test(interpSrc) && !/export const NET_URL_ARGS = \{/.test(interpSrc)
      && interpSrc.includes('args[STD_SURFACE.auth.proc.args.exec]')
      && !/^\s*import\b[^\n]*from ['"]\.\/interp\.js['"]/m.test(stdmetaSrc)
      && !/^\s*import\b[^\n]*from ['"]\.\/interp\.js['"]/m.test(checkerSrc)
      && !/\bfrom\s+['"]\.\/checker\.js['"]/.test(stdmetaSrc)
      && /^\s*import\s*\{[^}]*\bSTD_MODULES\b[^}]*\}\s*from\s*['"]\.\/stdmeta\.js['"]/m.test(checkerSrc);
    const { execFileSync } = await import('node:child_process');
    const { pathToFileURL } = await import('node:url');
    const uInterp = pathToFileURL(path.join(ROOT, 'src', 'interp.js')).href;
    const uStdmeta = pathToFileURL(path.join(ROOT, 'src', 'stdmeta.js')).href;
    const orderProbe = (expr) => {
      try {
        execFileSync(process.execPath, ['--input-type=module', '-e', expr], { cwd: ROOT, stdio: 'pipe', timeout: 20000 });
        return true;
      } catch { return false; }
    };
    const orderOk = orderProbe(
      `import(${JSON.stringify(uInterp)}).then(async (i) => { const s = await import(${JSON.stringify(uStdmeta)}); if (i.FS_PATH_ARGS !== s.STD_SURFACE.auth.fs.args || i.NET_URL_ARGS !== s.STD_SURFACE.auth.net.args) process.exit(3); });`
    ) && orderProbe(
      `import(${JSON.stringify(uStdmeta)}).then(async (s) => { const i = await import(${JSON.stringify(uInterp)}); if (i.FS_PATH_ARGS !== s.STD_SURFACE.auth.fs.args || i.NET_URL_ARGS !== s.STD_SURFACE.auth.net.args) process.exit(3); });`
    );
    const fsNames = STD_MODULES.fs.fns.map((f) => f.name);
    const netNames = STD_MODULES.net.fns.map((f) => f.name);
    const procNames = STD_MODULES.proc.fns.map((f) => f.name);
    const keySetsOk = eq162(sortedKeys162(A.fs.args), [...fsNames].sort())
      && Object.keys(A.net.args).every((n) => netNames.includes(n) && n !== 'serve')
      && deep162(A.net.args, { http_get: 0, http_request: 1, http_request_opts: 1 })
      && eq162(sortedKeys162(A.proc.args), [...procNames].sort());
    const idxOk = [];
    for (const n of Object.keys(A.fs.args)) {
      const f = byName162('fs', n);
      const idxs = A.fs.args[n];
      if (!f || !Array.isArray(idxs) || !idxs.every((i) => Number.isInteger(i) && i >= 0 && i < f.params.length)) idxOk.push('fs:' + n);
      if ((n === 'copy_file' || n === 'rename') ? !eq162(idxs, [0, 1]) : !eq162(idxs, [0])) idxOk.push('fs-idx:' + n);
    }
    for (const n of Object.keys(A.net.args)) {
      const f = byName162('net', n);
      const idx = A.net.args[n];
      if (!f || !Number.isInteger(idx) || idx < 0 || idx >= f.params.length) idxOk.push('net:' + n);
    }
    for (const n of Object.keys(A.proc.args)) {
      const f = byName162('proc', n);
      const idx = A.proc.args[n];
      if (!f || !Number.isInteger(idx) || idx < 0 || idx >= f.params.length) idxOk.push('proc:' + n);
    }
    const infoAuthOk = [];
    for (const [m, f] of all162) {
      const info = stdFunctionInfo(m, f.name);
      let want = null;
      if (m === 'fs' && hasKey162(A.fs.args, f.name)) want = { domain: 'fs', args: A.fs.args[f.name] };
      else if (m === 'net' && hasKey162(A.net.args, f.name)) want = { domain: 'net', args: [A.net.args[f.name]] };
      else if (m === 'proc' && hasKey162(A.proc.args, f.name)) want = { domain: 'exec', args: [A.proc.args[f.name]] };
      if (!deep162(info.auth, want)) infoAuthOk.push(m + '.' + f.name);
    }
    const fAuth = byName162('fs', 'copy_file');
    const fNet = byName162('net', 'http_request');
    const fExec = byName162('proc', 'exec');
    const effOk = fAuth.effect === 'fs' && fNet.effect === 'net' && fExec.effect === 'proc';
    const D162 = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-v162-'));
    let probesOk = false;
    let probeDetail = '';
    try {
      const W = (name, lines) => {
        const p = path.join(D162, name);
        fs.writeFileSync(p, lines.join('\n') + '\n', 'utf8');
        return p;
      };
      const pFs = W('auth_fs.ming', [
        'use std.fs;',
        'fn main() with io, fs("allowed/") {',
        '    let _ = std.fs.copy_file("allowed/a", "denied/b");',
        '}',
      ]);
      const pNet = W('auth_net.ming', [
        'use std.net;',
        'fn main() with io, net(host = "allowed.example") {',
        '    let mut h: Map[str, str] = [:];',
        '    let _ = std.net.http_request("GET", "http://denied.example/", h);',
        '}',
      ]);
      const pExec = W('auth_exec.ming', [
        'fn main() with io, exec(allow = ["git"]) {',
        '    let _ = std.proc.exec("make", ["--version"]);',
        '}',
      ]);
      const rFs = runMing(['run', pFs], { cwd: D162 });
      const rNet = runMing(['run', pNet], { cwd: D162 });
      const rExec = runMing(['run', pExec], { cwd: D162 });
      probesOk = rFs.code === 101 && rFs.stdout === '' && !rFs.timedOut
        && rFs.stderr.includes('error M3054[fs-path-denied]') && rFs.stderr.includes('请求 "denied/b"') && rFs.stderr.includes('fs("allowed/")')
        && rNet.code === 101 && rNet.stdout === '' && !rNet.timedOut
        && rNet.stderr.includes('error M3056[net-host-denied]') && rNet.stderr.includes('host "denied.example"') && rNet.stderr.includes('net(host = "allowed.example")')
        && rExec.code === 101 && rExec.stdout === '' && !rExec.timedOut
        && rExec.stderr.includes('error M3057[exec-cmd-denied]') && rExec.stderr.includes('请求 "make"') && rExec.stderr.includes('exec(allow = ["git"])');
      probeDetail = `fs=${rFs.code}:${JSON.stringify(rFs.stderr.split('\n')[0])} net=${rNet.code}:${JSON.stringify(rNet.stderr.split('\n')[0])} exec=${rExec.code}:${JSON.stringify(rExec.stderr.split('\n')[0])}`;
    } finally {
      try { fs.rmSync(D162, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
    }
    check(`v162.3:授权面元数据 ↔ interp FS_PATH_ARGS(${Object.keys(FS_PATH_ARGS).length})/NET_URL_ARGS(${Object.keys(NET_URL_ARGS).length})/proc.exec(0) 深等且同引用单源派生(无字面表/导入序无环);域键合法;3 运行时探针 M3054/M3056/M3057 exit 101`,
      tablesOk && deriveOk && orderOk && domainsOk && keySetsOk && idxOk.length === 0 && infoAuthOk.length === 0 && effOk && probesOk,
      `tables=${tablesOk} derive=${deriveOk} order=${orderOk} domains=${domainsOk} keySets=${keySetsOk} idx=${idxOk.slice(0, 6).join(',')} infoAuth=${infoAuthOk.slice(0, 6).join(',')} probes=${probesOk} ${probeDetail}`);
  }

  // ---- v162.4 wasm 导入面 ----
  {
    const { MATH_IMPORTS } = await import('../src/wasm.js');
    const importNames = MATH_IMPORTS.map(([n]) => n);
    const w = STD_SURFACE.wasm.imports;
    const pureF64Ok = w.every((n) => {
      const f = byName162('math', n);
      return !!f && !f.effect && f.params.every((p) => p.k === 'float' && p.bits === 64) && f.ret.k === 'float' && f.ret.bits === 64;
    });
    const arityOk = ['min', 'max', 'pi', 'e'].every((n) => w.includes(n))
      && byName162('math', 'min').params.length === 2 && byName162('math', 'max').params.length === 2
      && byName162('math', 'pi').params.length === 0 && byName162('math', 'e').params.length === 0;
    const flagsOk = all162.every(([m, f]) => stdFunctionInfo(m, f.name).wasm === (m === 'math' && w.includes(f.name)));
    const diff = STD_MODULES.math.fns.map((f) => f.name).filter((n) => !w.includes(n)).sort();
    const factOk = diff.length === 0 && w.length === 26 && STD_MODULES.math.fns.length === 26
      && STD_MODULES.math.fns.every((f) => stdFunctionInfo('math', f.name).wasm === true);
    let execOk = false;
    let execDetail = '';
    const D162m = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-v162m-'));
    try {
      const pM = path.join(D162m, 'math26.ming');
      const srcM = [
        'fn mmin(a: f64, b: f64) -> f64 { return std.math.min(a, b); }',
        'fn mmax(a: f64, b: f64) -> f64 { return std.math.max(a, b); }',
        'fn mpi() -> f64 { return std.math.pi(); }',
        'fn me() -> f64 { return std.math.e(); }',
        'fn inv(x: f64) -> f64 { return 1.0 / x; }',
        'fn main() with io {',
        '    print(str(mmin(1.5, 2.5)));',
        '    print(str(mmax(1.5, 2.5)));',
        '    print(str(mpi()));',
        '    print(str(me()));',
        '    print(str(mmin(0.0 / 0.0, 1.0)));',
        '    print(str(mmax(1.0, 0.0 / 0.0)));',
        '    print(str(inv(mmin(0.0, -0.0))));',
        '    print(str(inv(mmax(0.0, -0.0))));',
        '    print(str(mmin(1.0, 1.0 / 0.0)));',
        '    print(str(mmax(1.0, 1.0 / 0.0)));',
        '    print(str(mmin(-1.0 / 0.0, 3.0)));',
        '    print(str(mmax(-1.0 / 0.0, 3.0)));',
        '}',
      ].join('\n') + '\n';
      fs.writeFileSync(pM, srcM, 'utf8');
      const golden = '1.5\n2.5\n3.141592653589793\n2.718281828459045\nNaN\nNaN\n-Infinity\nInfinity\n1.0\nInfinity\n-Infinity\n3.0\n';
      const rTree = runMing(['run', pM, '--tree']);
      const rNo = runMing(['run', pM, '--no-wasm']);
      const rDef = runMing(['run', pM]);
      const rStrict = runMing(['run', pM, '--strict-wasm', '--json']);
      let jStrict = null;
      try { jStrict = JSON.parse(rStrict.stdout); } catch { /* 解析失败按不通过 */ }
      execOk = rTree.code === 0 && rTree.stdout === golden && rNo.code === 0 && rNo.stdout === golden
        && rDef.code === 0 && rDef.stdout === golden
        && rStrict.code === 0 && !!jStrict && jStrict.ok === true && jStrict.wasm_status === 'ok'
        && jStrict.stdout === golden && jStrict.stderr === '';
      execDetail = `tree=${rTree.code} no=${rNo.code} def=${rDef.code} strict=${rStrict.code}/${jStrict?.wasm_status} out=${JSON.stringify(jStrict?.stdout ?? rTree.stdout).slice(0, 100)}`;
    } finally {
      try { fs.rmSync(D162m, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
    }
    check(`v162.4:wasm 导入面一致性(${w.length} 个纯 f64 math):STD_SURFACE.wasm.imports == MATH_IMPORTS 顺序/集合(26/26 含 min/max/pi/e 无缺口);--strict-wasm 真实执行 wasm_status:ok 且 tree/no-wasm/默认逐字一致(NaN/±0/±Infinity/常量)`,
      eq162(w, importNames) && new Set(w).size === w.length && pureF64Ok && arityOk && flagsOk && factOk && execOk,
      `eqImports=${eq162(w, importNames)} uniq=${new Set(w).size} pureF64=${pureF64Ok} arity=${arityOk} flags=${flagsOk} diff=${diff.join(',')} fact=${factOk} exec=${execOk}(${execDetail})`);
  }

  // ---- v162.5 C 发射面 ----
  {
    const { MATH_SAFE, FS_SIGS, NET_SIGS } = await import('../src/cbackend.js');
    const C = STD_SURFACE.c;
    const mathSafe = [...MATH_SAFE];
    const fsNames = Object.keys(FS_SIGS);
    const netNames = Object.keys(NET_SIGS);
    const setMatchOk = deep162([...C.mathSafe].sort(), [...mathSafe].sort())
      && eq162(sortedKeys162(C.fs), [...fsNames].sort())
      && eq162(sortedKeys162(C.net), [...netNames].sort())
      && eq162(sortedKeys162(C.mem), ['alloc', 'free']);
    // P2-1b-3:表派生非仅集合相等——顺序、表形(paths 仅 auth.fs.args 长度 2 出现且值 2)、C 载体 ret 保持既有值。
    const orderOk = eq162(mathSafe, C.mathSafe)
      && eq162(fsNames, Object.keys(C.fs))
      && eq162(netNames, Object.keys(C.net));
    const wantFsRet = {
      read_file: 'rstr', write_file: 'rbool', append_file: 'rbool', exists: 'bool', is_dir: 'bool',
      read_bytes: 'rvec', read_bytes_range: 'rvec', write_bytes: 'rbool', append_bytes: 'rbool',
      list_dir: 'rvecs', make_dir: 'rbool', remove_file: 'rbool', remove_dir: 'rbool',
      remove_dir_recursive: 'rbool', copy_file: 'rbool', rename: 'rbool',
    };
    const sigShapeOk = fsNames.every((n) => {
      const sig = FS_SIGS[n];
      const A = STD_SURFACE.auth.fs.args[n];
      const twoPath = !!A && A.length === 2;
      const wantKeys = twoPath ? ['arity', 'ret', 'paths'] : ['arity', 'ret'];
      return hasKey162(wantFsRet, n) && eq162(Object.keys(sig), wantKeys) && sig.ret === wantFsRet[n]
        && (twoPath ? sig.paths === 2 : !hasKey162(sig, 'paths'));
    }) && netNames.every((n) => eq162(Object.keys(NET_SIGS[n]), ['arity', 'ret']) && NET_SIGS[n].ret === 'rhs');
    const arityOk = fsNames.every((n) => C.fs[n] === FS_SIGS[n].arity && byName162('fs', n)?.params.length === FS_SIGS[n].arity)
      && netNames.every((n) => C.net[n] === NET_SIGS[n].arity && byName162('net', n)?.params.length === NET_SIGS[n].arity)
      && C.mem.alloc === 1 && C.mem.free === 1 && byName162('mem', 'alloc')?.params.length === 1 && byName162('mem', 'free')?.params.length === 1;
    const existOk = C.mathSafe.every((n) => byName162('math', n) && !byName162('math', n).effect)
      && fsNames.every((n) => byName162('fs', n)?.effect === 'fs')
      && netNames.every((n) => byName162('net', n)?.effect === 'net')
      && Object.keys(C.mem).every((n) => byName162('mem', n)?.effect === 'unsafe');
    const exclusionsOk = !hasKey162(C.fs, 'metadata') && !hasKey162(C.net, 'serve')
      && !hasKey162(C.net, 'http_request') && !hasKey162(C.net, 'http_request_opts')
      && !C.mathSafe.includes('pi') && !C.mathSafe.includes('e');
    const wantC = (m, n) => {
      if (m === 'math' && C.mathSafe.includes(n)) return { kind: 'mathSafe', requires: null };
      if (m === 'fs' && hasKey162(C.fs, n)) return { kind: 'fs', requires: 'fsEffects' };
      if (m === 'net' && hasKey162(C.net, n)) return { kind: 'net', requires: 'netEffects' };
      if (m === 'mem' && hasKey162(C.mem, n)) return { kind: 'mem', requires: 'unsafe' };
      return null;
    };
    const flagsBad = [];
    let cCount = 0;
    for (const [m, f] of all162) {
      const info = stdFunctionInfo(m, f.name);
      if (info.c !== null) cCount++;
      if (!deep162(info.c, wantC(m, f.name))) flagsBad.push(m + '.' + f.name);
    }
    const cTotal = C.mathSafe.length + fsNames.length + netNames.length + Object.keys(C.mem).length;
    const cbackSrc = fs.readFileSync(path.join(ROOT, 'src', 'cbackend.js'), 'utf8');
    const staticEdgeOk = /import\s*\{[^}]*\bSTD_SURFACE\b[^}]*\}\s*from\s*['"]\.\/stdmeta\.js['"]/.test(cbackSrc)
      && /export\s+const\s+MATH_SAFE\s*=\s*new Set\(STD_SURFACE\.c\.mathSafe\)/.test(cbackSrc)
      && !/export\s+const\s+MATH_SAFE\s*=\s*new Set\(\[/.test(cbackSrc)
      && !/export\s+const\s+FS_SIGS\s*=\s*\{/.test(cbackSrc)
      && !/export\s+const\s+NET_SIGS\s*=\s*\{/.test(cbackSrc)
      && /Object\.entries\(STD_SURFACE\.c\.fs\)/.test(cbackSrc)
      && /Object\.entries\(STD_SURFACE\.c\.net\)/.test(cbackSrc)
      && /STD_SURFACE\.auth\.fs\.args\[name\]/.test(cbackSrc)
      && /STD_SURFACE\.c\.mem\.alloc/.test(cbackSrc)
      && /STD_SURFACE\.c\.mem\.free/.test(cbackSrc);
    const { execFileSync: execCb } = await import('node:child_process');
    const { pathToFileURL: urlCb } = await import('node:url');
    const uCb = urlCb(path.join(ROOT, 'src', 'cbackend.js')).href;
    const uSm = urlCb(path.join(ROOT, 'src', 'stdmeta.js')).href;
    const probeC = (expr) => {
      try {
        execCb(process.execPath, ['--input-type=module', '-e', expr], { cwd: ROOT, stdio: 'pipe', timeout: 20000 });
        return true;
      } catch { return false; }
    };
    const probeBody = `if (JSON.stringify([...c.MATH_SAFE]) !== JSON.stringify(s.STD_SURFACE.c.mathSafe) || JSON.stringify(Object.keys(c.FS_SIGS)) !== JSON.stringify(Object.keys(s.STD_SURFACE.c.fs)) || JSON.stringify(Object.keys(c.NET_SIGS)) !== JSON.stringify(Object.keys(s.STD_SURFACE.c.net))) process.exit(3);`;
    const importOrderOk = probeC(`import(${JSON.stringify(uCb)}).then(async (c) => { const s = await import(${JSON.stringify(uSm)}); ${probeBody} });`)
      && probeC(`import(${JSON.stringify(uSm)}).then(async (s) => { const c = await import(${JSON.stringify(uCb)}); ${probeBody} });`);
    // P2-1b-3:math/fs/net 代表夹具 --emit-c 输出仍按派生表发射(math 6 名 C 映射;fs 授权次数 = auth args 长度和 4;net 表+get)。
    let emitParityOk = false;
    let emitDetail = '';
    const Dc = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-v162c-'));
    try {
      const W = (name, lines) => {
        const p = path.join(Dc, name);
        fs.writeFileSync(p, lines.join('\n') + '\n', 'utf8');
        return p;
      };
      const pMath = W('m.ming', ['fn main() {', '    let a: f64 = 1.5;', '    let b: f64 = 2.5;', '    let _x: f64 = std.math.sqrt(a) + std.math.abs(a) + std.math.floor(a) + std.math.ceil(b) + std.math.min(a, b) + std.math.max(a, b);', '}']);
      const pFs = W('f.ming', ['use std.fs;', 'fn main() with io, fs("allowed/") {', '    let a = fs.read_file("allowed/a.txt");', '    let b = fs.write_file("allowed/b.txt", "hi");', '    let c = fs.copy_file("allowed/a.txt", "allowed/c.txt");', '}']);
      const pNet = W('n.ming', ['use std.net;', 'fn main() with net(host = "example.com") {', '    let _ = net.http_get("http://example.com/");', '}']);
      const rM = runMing(['cc', pMath, '--emit-c', '--out', path.join(Dc, 'om')]);
      const rF = runMing(['cc', pFs, '--emit-c', '--out', path.join(Dc, 'of')]);
      const rN = runMing(['cc', pNet, '--emit-c', '--out', path.join(Dc, 'on')]);
      const cM = rM.code === 0 ? fs.readFileSync(path.join(Dc, 'om', 'm.c'), 'utf8') : '';
      const cF = rF.code === 0 ? fs.readFileSync(path.join(Dc, 'of', 'f.c'), 'utf8') : '';
      const cN = rN.code === 0 ? fs.readFileSync(path.join(Dc, 'on', 'n.c'), 'utf8') : '';
      const mathEmitOk = rM.code === 0 && ['sqrt(', 'fabs(', 'floor(', 'ceil(', 'fmin(', 'fmax('].every((s) => cM.includes(s));
      const fsAuthCalls = (cF.match(/ming_fs_authorize\(fs_auth_/g) || []).length;
      const fsEmitOk = rF.code === 0 && cF.includes('ming_fs_read_file') && cF.includes('ming_fs_write_file') && cF.includes('ming_fs_copy_file') && fsAuthCalls === 4;
      const netEmitOk = rN.code === 0 && cN.includes('ming_net_authorize(net_auth_') && cN.includes('ming_net_get(');
      emitParityOk = mathEmitOk && fsEmitOk && netEmitOk;
      emitDetail = `math=${mathEmitOk} fs=${fsEmitOk}(${fsAuthCalls}) net=${netEmitOk}`;
    } finally {
      try { fs.rmSync(Dc, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
    }
    check(`v162.5:C 发射面一致性(mathSafe ${C.mathSafe.length}/fs ${fsNames.length}/net ${netNames.length}/mem ${Object.keys(C.mem).length} 共 ${cTotal}):名称/arity 对齐 STD_MODULES,accessor c 恰为 ${cCount} 个且 requires 旗标正确;排除项记录为事实;P2-1b-3 表自 STD_SURFACE.c/auth 派生(顺序/paths/ret/静态边/双导入序/发射 C 代表夹具)`,
      setMatchOk && orderOk && sigShapeOk && arityOk && existOk && exclusionsOk && flagsBad.length === 0 && cCount === cTotal && staticEdgeOk && importOrderOk && emitParityOk,
      `set=${setMatchOk} order=${orderOk} shape=${sigShapeOk} arity=${arityOk} exist=${existOk} excl=${exclusionsOk} cCount=${cCount}/${cTotal} bad=${flagsBad.slice(0, 8).join(',')} static=${staticEdgeOk} importOrder=${importOrderOk} emit=${emitParityOk}(${emitDetail})`);
  }

  // ---- v162.6 ming api 输出形状不变/无字段泄漏 ----
  {
    const parseJ = (s) => { try { return JSON.parse(s); } catch { return null; } };
    const rList = runMing(['api', '--json']);
    const jList = parseJ(rList.stdout);
    const listOk = rList.code === 0 && !!jList && eq162(sortedKeys162(jList), ['modules', 'ok']) && jList.ok === true
      && Array.isArray(jList.modules) && jList.modules.length === modCount162
      && jList.modules.every((it) => eq162(sortedKeys162(it), ['functions', 'module', 'name', 'summary'])
        && hasKey162(STD_MODULES, it.name) && it.module === 'std.' + it.name
        && it.functions === STD_MODULES[it.name].fns.length && it.summary === STD_MODULE_DESC[it.name]);
    const rNet = runMing(['api', 'std.net', '--json']);
    const jNet = parseJ(rNet.stdout);
    let netItemsOk = rNet.code === 0 && !!jNet && eq162(sortedKeys162(jNet), ['functions', 'module', 'ok'])
      && jNet.ok === true && jNet.module === 'std.net' && Array.isArray(jNet.functions)
      && jNet.functions.length === STD_MODULES.net.fns.length;
    const netBad = [];
    if (netItemsOk) {
      for (const it of jNet.functions) {
        const f = byName162('net', it.name);
        if (!f) { netBad.push('missing:' + it.name); continue; }
        const wantKeys = ['cost', 'effects', 'name', 'panics', 'signature'].concat(f.min !== undefined ? ['min'] : [], f.max !== undefined ? ['max'] : []).sort();
        if (!eq162(sortedKeys162(it), wantKeys)) netBad.push('keys:' + it.name);
        const meta = STD_META.net[it.name];
        const info = stdFunctionInfo('net', it.name);
        if (it.signature !== renderSignature('net', f)) netBad.push('sig:' + it.name);
        if (!eq162(it.effects, effectsOf(f)) || !eq162(it.effects, info.effects)) netBad.push('eff:' + it.name);
        if (it.panics !== meta.panics || it.cost !== meta.cost) netBad.push('meta:' + it.name);
        for (const leak of ['wasm', 'c', 'auth', 'mut', 'requires', 'kind', 'schema']) if (hasKey162(it, leak)) netBad.push('leak:' + leak + ':' + it.name);
      }
    } else netBad.push('net-shape');
    const rOne = runMing(['api', 'net', 'http_get', '--json']);
    const jOne = parseJ(rOne.stdout);
    const oneOk = rOne.code === 0 && !!jOne && eq162(sortedKeys162(jOne), ['functions', 'module', 'ok'])
      && jOne.ok === true && jOne.module === 'std.net' && jOne.functions.length === 1
      && eq162(sortedKeys162(jOne.functions[0]), ['cost', 'effects', 'name', 'panics', 'signature'])
      && jOne.functions[0].name === 'http_get';
    const rHuman = runMing(['api', 'net']);
    const humanOk = rHuman.code === 0 && rHuman.stdout.includes(`std.net (${STD_MODULES.net.fns.length} 个函数)`)
      && !rHuman.stdout.includes('wasm:') && !rHuman.stdout.includes('requires:')
      && !rHuman.stdout.includes('argKind') && !rHuman.stdout.includes('mut:');
    const binSrc = fs.readFileSync(path.join(ROOT, 'bin', 'ming.js'), 'utf8');
    const apiStart = binSrc.indexOf('async function cmdApi(');
    const apiEnd = apiStart >= 0 ? binSrc.indexOf('\n// ---------- explain / effects', apiStart) : -1;
    const apiBody = apiStart >= 0 && apiEnd > apiStart ? binSrc.slice(apiStart, apiEnd) : '';
    const apiEdgeOk = apiStart >= 0 && apiEnd > apiStart
      && apiBody.includes('await lazyStdmeta()')
      && /\bconst\s*\{[^}]*\bSTD_MODULES\b[^}]*\}\s*=\s*stdmeta\b/.test(apiBody)
      && !/import\(['"]\.\.\/src\/checker\.js['"]\)/.test(apiBody)
      && !/\bfrom\s+['"]\.\.\/src\/checker\.js['"]/.test(apiBody);
    check('v162.6:ming api 输出形状不变、无元数据字段泄漏:list/模块/单函数 JSON 键集合精确,signature/effects/panics/cost 一致;人读无新字段 token;cmdApi 经 lazyStdmeta 取表且无 checker 直接 import',
      listOk && netItemsOk && netBad.length === 0 && oneOk && humanOk && apiEdgeOk,
      `list=${listOk} net=${netItemsOk} bad=${netBad.slice(0, 8).join(',')} one=${oneOk} human=${humanOk} apiEdge=${apiEdgeOk}`);
  }

  // ---- v162.7 explain 与元数据同源 + doc 非耦合 ----
  {
    const { explainAt } = await import('../src/explain.js');
    const srcNet = ['use std.net;', 'fn main() with net {', '    net.http_get("http://example.com/x");', '}', ''].join('\n');
    const exNet = explainAt('p.ming', srcNet, 3);
    const fGet = byName162('net', 'http_get');
    const infoGet = stdFunctionInfo('net', 'http_get');
    const netOk = eq162(sortedKeys162(exNet), ['callee', 'cost', 'effects', 'found', 'kind', 'ok', 'panics', 'signature'])
      && exNet.ok === true && exNet.found === true && exNet.kind === 'std' && exNet.callee === 'std.net.http_get'
      && exNet.signature === renderSignature('net', fGet)
      && eq162(exNet.effects, effectsOf(fGet)) && eq162(exNet.effects, infoGet.effects)
      && exNet.panics === STD_META.net.http_get.panics && exNet.cost === STD_META.net.http_get.cost
      && deep162(infoGet.auth, { domain: 'net', args: [0] })
      && deep162(infoGet.c, { kind: 'net', requires: 'netEffects' });
    const srcJson = ['fn main() {', '    let _ = std.json.parse("{}");', '}', ''].join('\n');
    const exJson = explainAt('q.ming', srcJson, 2);
    const fParse = byName162('json', 'parse');
    const infoParse = stdFunctionInfo('json', 'parse');
    const jsonOk = eq162(sortedKeys162(exJson), ['callee', 'cost', 'effects', 'found', 'kind', 'ok', 'panics', 'signature'])
      && exJson.ok === true && exJson.found === true && exJson.kind === 'std' && exJson.callee === 'std.json.parse'
      && exJson.signature === renderSignature('json', fParse)
      && eq162(exJson.effects, []) && eq162(exJson.effects, effectsOf(fParse)) && eq162(exJson.effects, infoParse.effects)
      && exJson.panics === STD_META.json.parse.panics && exJson.cost === STD_META.json.parse.cost
      && infoParse.auth === null && infoParse.wasm === false && infoParse.c === null && infoParse.mut === false;
    const docSrc = fs.readFileSync(path.join(ROOT, 'src', 'doc.js'), 'utf8');
    const docOk = !docSrc.includes('stdmeta');
    const explainSrc = fs.readFileSync(path.join(ROOT, 'src', 'explain.js'), 'utf8');
    const stdmetaSrc = fs.readFileSync(path.join(ROOT, 'src', 'stdmeta.js'), 'utf8');
    const explainEdgeOk = /import\s*\{[^}]*\bSTD_MODULES\b[^}]*\}\s*from\s*['"]\.\/stdmeta\.js['"]/.test(explainSrc)
      && !/import\s*\{[^}]*\bSTD_MODULES\b[^}]*\}\s*from\s*['"]\.\/checker\.js['"]/.test(explainSrc)
      && /import\s*\{[^}]*\bBUILTIN_FNS\b[^}]*\}\s*from\s*['"]\.\/checker\.js['"]/.test(explainSrc);
    const checkerSrc7 = fs.readFileSync(path.join(ROOT, 'src', 'checker.js'), 'utf8');
    const typestrSrc7 = fs.readFileSync(path.join(ROOT, 'src', 'typestr.js'), 'utf8');
    const stdmetaEdgeOk = !/from\s+['"]\.\/checker\.js['"]/.test(stdmetaSrc)
      && /export\s+const\s+STD_MODULES\s*=\s*\{/.test(stdmetaSrc)
      && /import\s*\{[^}]*\btypeStr\b[^}]*\}\s*from\s*['"]\.\/typestr\.js['"]/.test(stdmetaSrc)
      && /import\s*\{[^}]*\bSTD_MODULES\b[^}]*\}\s*from\s*['"]\.\/stdmeta\.js['"]/.test(checkerSrc7)
      && /export\s*\{[^}]*\bSTD_MODULES\b[^}]*\}\s*from\s*['"]\.\/stdmeta\.js['"]/.test(checkerSrc7)
      && !/^\s*import\b/m.test(typestrSrc7);
    check('v162.7:explain 与元数据同源(std.net.http_get/std.json.parse):signature/effects/panics/cost 与 STD_MODULES/STD_META/accessor 一致且键集合不变;src/doc.js 不引用 stdmeta;explain/stdmeta/checker/typestr 静态导入边正确',
      netOk && jsonOk && docOk && explainEdgeOk && stdmetaEdgeOk,
      `net=${netOk} json=${jsonOk} doc=${docOk} explainEdge=${explainEdgeOk} stdmetaEdge=${stdmetaEdgeOk} exNet=${JSON.stringify(exNet).slice(0, 240)} exJson=${JSON.stringify(exJson).slice(0, 200)}`);
  }
}
