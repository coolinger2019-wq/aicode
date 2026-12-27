secBegin('139');
{
  const v139 = path.join(TMP, 'v139');
  fs.mkdirSync(v139, { recursive: true });
  const W139 = (name, src) => {
    const f = path.join(v139, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, src, 'utf8');
    return f;
  };
  const STRIP139 = ['MING_WASM_STRICT', 'MING_NO_OPT', 'MING_ALLOC_TRACE', 'MING_STATS',
    'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy'];
  const env139 = (extra = {}) => {
    const e = { ...process.env };
    for (const k of STRIP139) delete e[k];
    return { ...e, ...extra };
  };
  const run139 = (args) => runMing(args, { env: env139() });
  const sleep139 = (ms) => new Promise((res) => setTimeout(res, ms));
  // 快速退出断言用:15s 超时(若 bug 导致挂起,spawnT 杀树并返回 timedOut=true,不会拖满 120s)。
  const quickWatch139 = (args, opts = {}) => spawnT(process.execPath, [MING, ...args], {
    cwd: opts.cwd ?? ROOT, env: env139(), timeout: 15000,
  });
  const spawnW139 = (args, cwd = ROOT) => {
    const st = { proc: null, stdout: '', stderr: '', exited: false, code: null, signal: null, error: null };
    st.proc = spawn(process.execPath, [MING, ...args], { cwd, env: env139(), stdio: ['ignore', 'pipe', 'pipe'] });
    st.proc.stdout.on('data', (d) => { st.stdout += String(d); });
    st.proc.stderr.on('data', (d) => { st.stderr += String(d); });
    st.proc.once('exit', (code, signal) => { st.exited = true; st.code = code; st.signal = signal; });
    st.proc.once('error', (e) => { st.error = e; });
    return st;
  };
  const waitW139 = async (st, pred, timeoutMs = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      if (pred()) return { ok: true, elapsed: Date.now() - t0 };
      if (st.exited) break;
      await sleep139(50);
    }
    return { ok: pred(), elapsed: Date.now() - t0 };
  };
  const killW139 = async (st) => {
    if (!st.proc || st.exited) return true;
    try { st.proc.kill(); } catch { /* 尽力而为 */ }
    const t0 = Date.now();
    while (!st.exited && Date.now() - t0 < 4000) await sleep139(50);
    if (!st.exited) {
      try { killTree(st.proc.pid); } catch { /* 尽力而为 */ }
      const t1 = Date.now();
      while (!st.exited && Date.now() - t1 < 4000) await sleep139(50);
    }
    return st.exited;
  };

  // 夹具:初始 W3101 警告(退出 0);错误版 M3002 + W3101(退出 1);干净版(零输出)。
  const liveWarn = ['fn main() with io {', '    let unused = 1;', '    print("v139");', '}', ''].join('\n');
  const liveErr = ['fn main() with io {', '    let x: i64 = "not i64";', '    print("v139");', '}', ''].join('\n');
  const cleanSrc = ['fn main() with io {', '    print("v139");', '}', ''].join('\n');
  const fLive = W139('live.ming', liveWarn);
  const fErr = W139('err.ming', liveErr);
  const fClean = W139('clean.ming', cleanSrc);

  // ---- 参数拒绝面 ----
  const wj = run139(['check', fClean, '--watch', '--json']);
  const wjText = wj.stderr + wj.stdout;
  check('v139.1:check --watch --json 互斥 → exit 1 具名错误(含 --watch/--json/互斥)',
    wj.code === 1 && /--watch 与 --json 互斥/.test(wjText),
    `code=${wj.code} stderr=${JSON.stringify(wj.stderr.slice(0, 160))} stdout=${JSON.stringify(wj.stdout.slice(0, 160))}`);
  const rej139 = [
    ['test', ['test', fClean, '--watch']],
    ['run', ['run', fClean, '--watch']],
    ['fmt', ['fmt', fClean, '--watch']],
    ['doctor', ['doctor', '--watch']],
    ['version', ['version', '--watch']],
  ];
  const rejRes139 = rej139.map(([name, args]) => ({ name, r: run139(args) }));
  check('v139.2:其他命令带 --watch 具名拒绝 exit 1(test/run/fmt/doctor/version 均不静默吞)',
    rejRes139.every(({ name, r }) => r.code === 1 && r.stdout === ''
      && r.stderr.includes('--watch 只用于 ming check') && r.stderr.includes(`${name} 不支持 --watch`)),
    rejRes139.map(({ name, r }) => `${name}:${r.code}:${JSON.stringify(r.stderr.slice(0, 80))}`).join(' | '));

  // ---- 非 watch 路径锚点(输出/退出码不变)----
  const nWarn = run139(['check', fLive]);
  const nErr = run139(['check', fErr]);
  const nClean = run139(['check', fClean]);
  check('v139.3:非 watch check 输出/退出码不变(警告 exit 0 + W3101 文本;错误 exit 1 + M3002 文本;干净 exit 0 且零输出)',
    nWarn.code === 0 && nWarn.stdout === '' && nWarn.stderr.includes('warning W3101[unused-variable]')
    && nErr.code === 1 && nErr.stdout === '' && nErr.stderr.includes('error M3002[mismatched-types]')
    && nClean.code === 0 && nClean.stdout === '' && nClean.stderr === '',
    `warn=${nWarn.code}/${JSON.stringify(nWarn.stderr.slice(0, 80))} err=${nErr.code}/${JSON.stringify(nErr.stderr.slice(0, 80))} clean=${nClean.code}/${JSON.stringify(nClean.stderr.slice(0, 80))}`);

  // ---- 子进程 watch:启动 → 初始检查 → 存活 → 写入触发重检查 → error 不退出 → 杀进程 ----
  const wst = { proc: null, stdout: '', stderr: '', exited: false, code: null, signal: null, error: null };
  const wait139 = async (pred, timeoutMs, label) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      if (pred()) return { ok: true, elapsed: Date.now() - t0, label };
      if (wst.exited) break;
      await sleep139(50);
    }
    return { ok: pred(), elapsed: Date.now() - t0, label };
  };
  const kill139 = async () => {
    if (!wst.proc || wst.exited) return true;
    try { wst.proc.kill(); } catch { /* 尽力而为 */ }
    const t0 = Date.now();
    while (!wst.exited && Date.now() - t0 < 4000) await sleep139(50);
    if (!wst.exited) {
      try { killTree(wst.proc.pid); } catch { /* 尽力而为 */ }
      const t1 = Date.now();
      while (!wst.exited && Date.now() - t1 < 4000) await sleep139(50);
    }
    return wst.exited;
  };
  let watchOk139 = false;
  let initialStderr139 = '';
  const detailParts139 = [];
  try {
    wst.proc = spawn(process.execPath, [MING, 'check', fLive, '--watch'], {
      cwd: ROOT,
      env: env139(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    wst.proc.stdout.on('data', (d) => { wst.stdout += String(d); });
    wst.proc.stderr.on('data', (d) => { wst.stderr += String(d); });
    wst.proc.once('exit', (code, signal) => { wst.exited = true; wst.code = code; wst.signal = signal; });
    wst.proc.once('error', (e) => { wst.error = e; });
    // 初始:启动头 + 初始检查结果(与普通 check 同一 W3101 渲染;轮询而非固定 sleep)
    const gotInitial = await wait139(() => wst.stderr.includes('[watch] 监听中:')
      && wst.stderr.includes('warning W3101[unused-variable]'), 15000, 'initial');
    if (gotInitial.ok) initialStderr139 = wst.stderr;
    detailParts139.push(`initial=${gotInitial.ok}/${gotInitial.elapsed}ms exited=${wst.exited}`);
    // 无变更时进程保持存活(1.2s)
    if (gotInitial.ok && !wst.exited) await sleep139(1200);
    const aliveNoChange = !wst.exited;
    detailParts139.push(`aliveNoChange=${aliveNoChange}`);
    // 写入触发诊断变化:W3101 → M3002(源码内容同时改变,验证摘录刷新)
    let writeErr = null;
    try { fs.writeFileSync(fLive, liveErr, 'utf8'); } catch (e) { writeErr = e; }
    const gotRecheck = await wait139(() => wst.stderr.includes('[watch] 文件变更:')
      && wst.stderr.includes('error M3002[mismatched-types]'), 15000, 'recheck');
    detailParts139.push(`recheck=${gotRecheck.ok}/${gotRecheck.elapsed}ms writeErr=${writeErr ? writeErr.message : '-'}`);
    // 错误诊断后仍存活(不因 error 退出)
    if (gotRecheck.ok && !wst.exited) await sleep139(800);
    const aliveAfterError = !wst.exited;
    detailParts139.push(`aliveAfterError=${aliveAfterError}`);
    // 变更头条目包含被改文件(路径或基名);重检查输出含新源码摘录
    const headerOk = /\[watch\] 文件变更: [^\n]*live\.ming/.test(wst.stderr);
    const recheckTextOk = wst.stderr.includes('error M3002[mismatched-types]')
      && wst.stderr.includes('let x: i64 = "not i64"');
    const killed = await kill139();
    watchOk139 = gotInitial.ok && aliveNoChange && gotRecheck.ok && aliveAfterError
      && headerOk && recheckTextOk && killed;
    detailParts139.push(`header=${headerOk} recheckText=${recheckTextOk} killed=${killed}`);
  } catch (e) {
    detailParts139.push(`exception=${e?.message ?? e}`);
    await kill139();
  } finally {
    try { await kill139(); } catch { /* 尽力而为 */ }
  }
  check('v139.4:check --watch 子进程:初始 [watch] 启动头 + 既有 W3101 渲染;无变更 1.2s 存活;写文件后打印 [watch] 文件变更并重新检查为 M3002(新源码摘录);error 后仍存活;结束已杀进程',
    watchOk139, detailParts139.join(' '));
  check('v139.5:watch 子进程已终止(无残留进程)',
    !wst.proc || wst.exited, `exited=${wst.exited} code=${wst.code} signal=${wst.signal} err=${wst.error?.message ?? '-'}`);

  // ---- MAJOR-1:前置参数/配置错误在 --watch 下必须快速 exit 1,不挂起、不建监听 ----
  const fatalCases139 = [
    ['proof-format', ['check', fClean, '--watch', '--proof-format', 'nope'], '--proof-format 仅支持'],
    ['proof-manifest-no-format', ['check', fClean, '--watch', '--proof-manifest', path.join(v139, 'm139.json')], '--proof-manifest 需要与 --proof-format'],
    ['proof-manifest-stdout', ['check', fClean, '--watch', '--proof-format', 'smt-lib', '--proof-manifest', '-'], '--proof-manifest 不支持 "-"'],
    ['stub-missing', ['check', fClean, '--watch', '--stub', path.join(v139, 'no_such_stub139')], '--stub 无法读取'],
    ['strict-conflict', ['check', fClean, '--watch', '--strict-wasm', '--tree'], '--strict-wasm 与 --tree/--no-wasm 互斥'],
  ];
  const fatalRes139 = fatalCases139.map(([name, args, needle]) => ({ name, needle, r: quickWatch139(args) }));
  check('v139.6:--watch + 前置参数/配置错误(proof-format/proof-manifest 缺 format 或 -/stub 不可读/strict-wasm 冲突)快速 exit 1,不挂起、不建监听(无 [watch] 监听中/文件变更)',
    fatalRes139.every(({ r, needle }) => !r.timedOut && r.code === 1 && r.stderr.includes(needle)
      && !r.stderr.includes('[watch] 监听中') && !r.stderr.includes('[watch] 文件变更')),
    fatalRes139.map(({ name, r, needle }) => `${name}:code=${r.code},timeout=${r.timedOut},needle=${r.stderr.includes(needle)},watchHdr=${r.stderr.includes('[watch] 监听中')},err=${JSON.stringify(r.stderr.slice(0, 120))}`).join(' | '));

  // ---- MAJOR-2:不存在的输入路径在 --watch 下必须快速 exit 1,不隐式监听未来创建的文件 ----
  const missFile139 = path.join(v139, 'missing_139.ming');
  const missDir139 = path.join(v139, 'nosuchdir_139');
  const missRes139 = [
    ['missing-file', quickWatch139(['check', missFile139, '--watch'])],
    ['missing-dir', quickWatch139(['check', missDir139, '--watch'])],
    ['mixed-existing-missing', quickWatch139(['check', fClean, missFile139, '--watch'])],
  ];
  check('v139.7:--watch 不存在输入路径(missing.ming / 不存在目录 / 混合输入)快速 exit 1 具名,无 [watch] 监听中(不隐式监听未来文件;新建监听请用已存在目录参数)',
    missRes139.every(([, r]) => !r.timedOut && r.code === 1 && r.stderr.includes('输入路径不存在')
      && !r.stderr.includes('[watch] 监听中')),
    missRes139.map(([name, r]) => `${name}:code=${r.code},timeout=${r.timedOut},err=${JSON.stringify(r.stderr.slice(0, 120))}`).join(' | '));

  // ---- MINOR-5:help/--help/无命令/坏参数/空输入 + --watch:早退前具名拒绝或普通 check 空输入错误 ----
  const argRes139 = [
    ['help', quickWatch139(['help', '--watch']), 'help 不支持 --watch'],
    ['--help', quickWatch139(['--help', '--watch']), '--help 不支持 --watch'],
    ['badcmd', quickWatch139(['nosuchcmd_139', '--watch']), 'nosuchcmd_139 不支持 --watch'],
    ['nocmd', quickWatch139(['--watch']), '缺少 check 命令'],
    ['no-inputs', quickWatch139(['check', '--watch'], { cwd: v139 }), 'check 需要至少一个 .ming 文件'],
  ];
  check('v139.8:help/--help/坏命令/无命令/空输入 + --watch:快速 exit 1 具名,无命令/坏参数不静默,none 进入监听(无 [watch] 监听中)',
    argRes139.every(([, r, needle]) => !r.timedOut && r.code === 1 && r.stderr.includes(needle)
      && !r.stderr.includes('[watch] 监听中')),
    argRes139.map(([name, r, needle]) => `${name}:code=${r.code},timeout=${r.timedOut},needle=${r.stderr.includes(needle)},err=${JSON.stringify(r.stderr.slice(0, 100))}`).join(' | '));

  // ---- MAJOR-3:项目模式(ming.toml)watch:监听项目根递归 + 每次重读清单 ----
  const proj139 = path.join(v139, 'proj139');
  fs.mkdirSync(path.join(proj139, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(proj139, 'ming.toml'),
    '[project]\nname = "wp139"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
  fs.writeFileSync(path.join(proj139, 'main.ming'),
    'use sub.lib;\nfn main() with io { print(str(lib.f())); }\n', 'utf8');
  fs.writeFileSync(path.join(proj139, 'sub', 'lib.ming'),
    'pub fn f() -> i64 { return 1; }\n', 'utf8');
  fs.writeFileSync(path.join(proj139, 'main2.ming'),
    ['fn main() with io {', '    let unused2 = 1;', '    print("main2");', '}', ''].join('\n'), 'utf8');
  const pst = spawnW139(['check', '--watch'], proj139);
  let projectOk139 = false;
  const pDetails139 = [];
  try {
    const pInit = await waitW139(pst, () => pst.stderr.includes('[watch] 监听中:')
      && !pst.stderr.includes('warning ') && !pst.stderr.includes('error '), 15000);
    pDetails139.push(`init=${pInit.ok}/${pInit.elapsed}ms`);
    let libOk = false, libMs = null;
    if (pInit.ok && !pst.exited) {
      fs.writeFileSync(path.join(proj139, 'sub', 'lib.ming'),
        'pub fn f() -> i64 { let unused3 = 1; return 1; }\n', 'utf8');
      const pLib = await waitW139(pst, () => pst.stderr.includes('[watch] 文件变更:')
        && pst.stderr.includes('W3101') && pst.stderr.includes('lib.ming'), 15000);
      libOk = pLib.ok;
      libMs = pLib.elapsed;
    }
    pDetails139.push(`libChange=${libOk}/${libMs}ms`);
    const beforeManifest = pst.stderr.length;
    let entryOk = false;
    let segInfo = '';
    if (libOk && !pst.exited) {
      fs.writeFileSync(path.join(proj139, 'ming.toml'),
        '[project]\nname = "wp139"\nversion = "0.1.0"\nentry = "main2.ming"\n', 'utf8');
      const pEntry = await waitW139(pst, () => {
        const tail = pst.stderr.slice(beforeManifest);
        return tail.includes('[watch] 文件变更:') && tail.includes('ming.toml')
          && tail.includes('main2.ming') && tail.includes('W3101');
      }, 15000);
      const tail = pst.stderr.slice(beforeManifest);
      const li = tail.lastIndexOf('[watch] 文件变更:');
      const seg = li >= 0 ? tail.slice(li) : tail;
      entryOk = pEntry.ok && seg.includes('ming.toml') && seg.includes('main2.ming')
        && seg.includes('W3101') && !seg.includes('lib.ming');
      segInfo = JSON.stringify(seg.slice(0, 220));
    }
    pDetails139.push(`entryReread=${entryOk} seg=${segInfo}`);
    const pKilled = await killW139(pst);
    projectOk139 = pInit.ok && libOk && entryOk && pKilled;
    pDetails139.push(`killed=${pKilled} exited=${pst.exited}`);
  } catch (e) {
    pDetails139.push(`exception=${e?.message ?? e}`);
    await killW139(pst);
  } finally {
    try { await killW139(pst); } catch { /* 尽力而为 */ }
  }
  check('v139.9:项目模式 --watch(无文件参数):监听项目根递归(imported 子目录 sub/lib.ming 变更触发重检查)且改 ming.toml entry 后重读清单(检查 main2.ming、不再报旧入口 lib.ming 警告)',
    projectOk139, pDetails139.join(' '));

  // ---- MINOR-5:初始输出去掉 [watch] 启动头后与普通 check 逐字一致 ----
  const strippedInitial139 = initialStderr139.replace(/^\[watch\] 监听中:[^\n]*\n/m, '');
  check('v139.10:watch 初始输出去掉 [watch] 启动头后与普通 check 逐字一致(W3101 诊断摘录/提示不差一字)',
    initialStderr139.includes('[watch] 监听中:') && strippedInitial139 === nWarn.stderr,
    `init=${JSON.stringify(initialStderr139.slice(0, 220))} normal=${JSON.stringify(nWarn.stderr.slice(0, 220))}`);

  // ---- MINOR-4:目录参数递归监听 + `_` 开头目录/node_modules/. 开头目录 忽略 ----
  const dwatch139 = path.join(v139, 'dwatch139');
  W139('dwatch139/a.ming', cleanSrc);
  W139('dwatch139/sub/b.ming', cleanSrc);
  W139('dwatch139/_skip/c.ming', cleanSrc);
  W139('dwatch139/node_modules/d.ming', cleanSrc);
  W139('dwatch139/.hidden/e.ming', cleanSrc);
  const dst = spawnW139(['check', dwatch139, '--watch']);
  let dirWatchOk139 = false;
  const dDetails139 = [];
  try {
    const dInit = await waitW139(dst, () => dst.stderr.includes('[watch] 监听中:'), 15000);
    dDetails139.push(`init=${dInit.ok}/${dInit.elapsed}ms`);
    if (dInit.ok && !dst.exited) {
      // 忽略目录内的 .ming 变更不应触发重检查(等待 > 去抖 100ms 的数倍)
      fs.writeFileSync(path.join(dwatch139, '_skip', 'c.ming'), liveWarn, 'utf8');
      fs.writeFileSync(path.join(dwatch139, 'node_modules', 'd.ming'), liveWarn, 'utf8');
      fs.writeFileSync(path.join(dwatch139, '.hidden', 'e.ming'), liveWarn, 'utf8');
      W139('dwatch139/sub/_nested/f.ming', liveWarn);
      await sleep139(900);
      const ignoredQuiet = !dst.stderr.includes('[watch] 文件变更:');
      // 触发:递归子目录 sub/b.ming 变更
      fs.writeFileSync(path.join(dwatch139, 'sub', 'b.ming'), liveWarn, 'utf8');
      const dRecheck = await waitW139(dst, () => dst.stderr.includes('[watch] 文件变更:')
        && /\[watch\] 文件变更: [^\n]*b\.ming/.test(dst.stderr) && dst.stderr.includes('W3101'), 15000);
      dirWatchOk139 = ignoredQuiet && dRecheck.ok;
      dDetails139.push(`ignoredQuiet=${ignoredQuiet} recheck=${dRecheck.ok}/${dRecheck.elapsed}ms`);
    }
    const dKilled = await killW139(dst);
    dirWatchOk139 = dirWatchOk139 && dKilled;
    dDetails139.push(`killed=${dKilled} exited=${dst.exited}`);
  } catch (e) {
    dDetails139.push(`exception=${e?.message ?? e}`);
    await killW139(dst);
  } finally {
    try { await killW139(dst); } catch { /* 尽力而为 */ }
  }
  check('v139.11:目录参数 --watch 递归监听 sub/b.ming 变更触发重检查;写 `_` 开头/_nested/node_modules/. 开头目录内的 .ming 不触发(与 discoverMingFiles 忽略口径对齐)',
    dirWatchOk139, dDetails139.join(' '));

  // ---- MINOR 修复:坏 ming.toml 清单诊断必须具名 M5001(projectEntry 打印诊断前先 loadCore) ----
  const badProj139 = path.join(v139, 'badproj139');
  fs.mkdirSync(badProj139, { recursive: true });
  fs.writeFileSync(path.join(badProj139, 'ming.toml'),
    '[project]\nname = ""\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
  fs.writeFileSync(path.join(badProj139, 'main.ming'), cleanSrc, 'utf8');
  const badPlain139 = runMing(['check'], { cwd: badProj139, env: env139() });
  const badWatch139 = quickWatch139(['check', '--watch'], { cwd: badProj139 });
  const namedM5001 = (r) => !r.timedOut && r.code === 1
    && r.stderr.includes('error M5001[invalid-manifest]')
    && !r.stderr.includes('TypeError') && !r.stderr.includes('formatDiag is not a function');
  check('v139.12:坏 ming.toml(name=""):普通 check 与 check --watch 均具名 M5001 exit 1、无 TypeError 栈、watch 无 [watch] 监听头',
    namedM5001(badPlain139) && namedM5001(badWatch139) && !badWatch139.stderr.includes('[watch] 监听中'),
    `plain=${badPlain139.code}/${JSON.stringify(badPlain139.stderr.slice(0, 160))} watch=${badWatch139.code}/${badWatch139.timedOut}/${JSON.stringify(badWatch139.stderr.slice(0, 160))}`);

  // ---- MINOR 修复:启动窗口追赶(watcher 先于首检建立) ----
  // spawn 后立即写入 liveWarn:写入若早于子进程启动 → 首检直接读到 W3101;若落在首检期间 →
  // 事件进入 pending/queued,首检后安排一次追赶重检查。两种路径最终都必须出现 W3101 与启动头。
  const fEarly139 = W139('early139.ming', cleanSrc);
  const est = spawnW139(['check', fEarly139, '--watch']);
  let earlyOk139 = false;
  const eDetails139 = [];
  try {
    fs.writeFileSync(fEarly139, liveWarn, 'utf8');
    const eRes = await waitW139(est, () => est.stderr.includes('[watch] 监听中:')
      && est.stderr.includes('warning W3101[unused-variable]'), 15000);
    earlyOk139 = eRes.ok && !est.exited;
    eDetails139.push(`caught=${eRes.ok}/${eRes.elapsed}ms exited=${est.exited}`);
    const eKilled = await killW139(est);
    earlyOk139 = earlyOk139 && eKilled;
    eDetails139.push(`killed=${eKilled}`);
  } catch (e) {
    eDetails139.push(`exception=${e?.message ?? e}`);
    await killW139(est);
  } finally {
    try { await killW139(est); } catch { /* 尽力而为 */ }
  }
  check('v139.13:启动窗口追赶:spawn 后立即写入的新内容最终被检查(W3101 出现;watcher 先于首检建立,首检期间事件经 pending/queued 追加重检查)',
    earlyOk139, eDetails139.join(' '));

  try { fs.rmSync(v139, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

// ===================== 140. ADR-036 Wave 2 B3 T1:std.base64 / std.utf8 / std.unicode(2026-12-17) =====================
// 覆盖:严格 base64 规则(长度/字母表/填充位置/非零尾随位/ASCII 码元)、严格 UTF-8(过长/代理项/
// 超范围/截断/游离续字节/BOM 保留)与码点/标量算法;Err 只含 0 基位置/长度/固定原因、不回显输入;
// tree/VM/--no-wasm 逐字一致;--strict-wasm 两种 helper 形态(可资格数值签名 → 非直接调用 exit 2 /
// shape 级不资格 Vec[u8] → wasm_status none exit 0)与 main 带 io 直调;cc C1 拒绝;AOT build + dist;
// api/explain/LSP 自动发现;实参不可变(clean + 污,tree+VM);载体污点(污进污出 + outbytes/outstr
// 净标量 + M3049 门禁);--max-alloc/--mem-report 计费(span = 调用点)。纯函数零效果、无新 M 码。
