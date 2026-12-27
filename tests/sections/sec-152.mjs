// ===================== 152. scripts/verify-proof.mjs 外部验证入口(plan §30.2)=====================
secBegin('152');
{
  // 覆盖(无端口/无监听 → PAR_GROUPS 组3;只读运行仓库既有 tests/cert_check.mjs、tests/z3_check.mjs、
  // examples/consumers/verify_cert.py;不写仓库树):v152.1 JSON schema/ok/键序/确定性字段且无
  // 时间戳/绝对路径;v152.2 cert passed+summary 含 pass、z3 passed|skipped(skipped 不算失败);
  // v152.3 python passed|skipped(本机有 python → self_checked=7/paired=2);v152.4 --no-python
  // --no-z3 → 两项 skipped 且 cert 仍 passed/ok:true;v152.5 文本模式逐项+总结论;
  // v152.6 --help 用法/边界;v152.7 未知旗标/等号形式/位置参数具名 exit 1、stdout 空。
  const VP152 = path.join(ROOT, 'scripts', 'verify-proof.mjs');
  const runVP152 = (args) => spawnT(process.execPath, [VP152, ...args], { timeout: 120000 });
  const j152 = (s) => { try { return JSON.parse(s); } catch { return null; } };
  const strs152 = (o) => {
    const out = [];
    const go = (x) => {
      if (typeof x === 'string') out.push(x);
      else if (Array.isArray(x)) { for (const v of x) go(v); }
      else if (x && typeof x === 'object') { for (const v of Object.values(x)) go(v); }
    };
    go(o);
    return out;
  };

  // ---- v152.1 完整 --json:schema/ok/键序/LF/无绝对路径/无时间戳 ----
  const vpFullb152 = runVP152(['--json']);
  const vpFull152 = j152(vpFullb152.stdout);
  const vpFullStrs152 = vpFull152 ? strs152(vpFull152) : [];
  check('v152.1:verify-proof --json exit 0、stdout 可解析且为 2 空格 JSON+LF;schema=ming-proof-verify/1;ok===true;checks 键序 cert/z3/python;无时间戳/随机/绝对仓库或临时路径',
    vpFullb152.code === 0 && !vpFullb152.timedOut && vpFullb152.stderr === '' && !!vpFull152
      && vpFull152.schema === 'ming-proof-verify/1' && vpFull152.ok === true
      && JSON.stringify(Object.keys(vpFull152)) === JSON.stringify(['schema', 'ok', 'checks', 'notes'])
      && JSON.stringify(Object.keys(vpFull152.checks)) === JSON.stringify(['cert', 'z3', 'python'])
      && typeof vpFull152.checks.cert === 'object' && typeof vpFull152.checks.z3 === 'object' && typeof vpFull152.checks.python === 'object'
      && Array.isArray(vpFull152.notes)
      && vpFullb152.stdout === JSON.stringify(vpFull152, null, 2) + '\n' && vpFullb152.stdout.endsWith('\n') && !vpFullb152.stdout.includes('\r')
      && !/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(vpFullb152.stdout)
      && !vpFullStrs152.some((s) => s.includes(ROOT) || s.includes(os.tmpdir()) || s.includes('.tmp')),
    JSON.stringify({ code: vpFullb152.code, keys: vpFull152 ? Object.keys(vpFull152) : null, err: vpFullb152.stderr.slice(0, 120), tail: vpFullb152.stdout.slice(-80) }));

  // ---- v152.2 cert 必须 passed;z3 passed|skipped(skipped 不算失败)----
  const z3s152 = vpFull152?.checks?.z3 ?? {};
  check('v152.2:cert.status=passed 且 summary 含 pass;z3.status ∈ {passed,skipped}(本机无 z3 → skipped、note/solver 如实)且 skipped 不使 ok 失败',
    vpFull152?.checks?.cert?.status === 'passed'
      && typeof vpFull152.checks.cert.summary === 'string' && vpFull152.checks.cert.summary.includes('pass')
      && ['passed', 'skipped'].includes(z3s152.status)
      && (z3s152.status !== 'skipped' || (z3s152.solver === 'unavailable' && typeof z3s152.note === 'string' && z3s152.note.includes('z3 不可用')))
      && (z3s152.status !== 'passed' || (typeof z3s152.summary === 'string' && z3s152.summary.includes('z3-check')))
      && vpFull152.ok === true,
    JSON.stringify({ cert: vpFull152?.checks?.cert, z3: z3s152, ok: vpFull152?.ok }));

  // ---- v152.3 python passed(7 self + 2 paired)|skipped ----
  const pys152 = vpFull152?.checks?.python ?? {};
  check('v152.3:python.status ∈ {passed,skipped};本机有 python 时为 passed、self_checked=7、paired=2、summary 含 "7 self + 2 paired passed";若 skipped 则 note 非空且 ok 仍为 true',
    ['passed', 'skipped'].includes(pys152.status)
      && (pys152.status !== 'passed' || (pys152.self_checked === 7 && pys152.paired === 2
        && typeof pys152.summary === 'string' && pys152.summary.includes('7 self + 2 paired passed')))
      && (pys152.status !== 'skipped' || (typeof pys152.note === 'string' && pys152.note.length > 0 && pys152.self_checked === 0 && pys152.paired === 0))
      && vpFull152.ok === true,
    JSON.stringify(pys152));

  // ---- v152.4 --no-python --no-z3:两项 skipped、cert 仍 passed、ok true ----
  const vpSkipb152 = runVP152(['--no-python', '--no-z3', '--json']);
  const vpSkip152 = j152(vpSkipb152.stdout);
  check('v152.4:--no-python --no-z3 --json:exit 0/ok:true;cert 仍 passed(summary 含 pass);z3/python 均 skipped 且 note 为 --no-z3/--no-python(self_checked=0,paired=0)',
    vpSkipb152.code === 0 && !vpSkipb152.timedOut && vpSkipb152.stderr === '' && !!vpSkip152
      && vpSkip152.ok === true
      && vpSkip152.checks?.cert?.status === 'passed' && vpSkip152.checks.cert.summary.includes('pass')
      && vpSkip152.checks?.z3?.status === 'skipped' && vpSkip152.checks.z3.note === '--no-z3'
      && vpSkip152.checks?.python?.status === 'skipped' && vpSkip152.checks.python.note === '--no-python'
      && vpSkip152.checks.python.self_checked === 0 && vpSkip152.checks.python.paired === 0,
    JSON.stringify({ code: vpSkipb152.code, doc: vpSkip152, err: vpSkipb152.stderr.slice(0, 120) }));

  // ---- v152.5 文本模式:每项一行 + 总结论 ----
  const vpTextb152 = runVP152(['--no-python', '--no-z3']);
  const vpLines152 = vpTextb152.stdout.split('\n');
  check('v152.5:文本模式(no-python/no-z3):exit 0、每项一行(cert: passed / z3: skipped / python: skipped)+ "verify-proof: 全部通过" 总结论,stderr 空',
    vpTextb152.code === 0 && vpTextb152.stderr === ''
      && vpLines152.some((l) => l.startsWith('cert: passed') && l.includes('cert-check:') && l.includes('pass'))
      && vpLines152.some((l) => l.startsWith('z3: skipped'))
      && vpLines152.some((l) => l.startsWith('python: skipped'))
      && vpLines152.some((l) => l.startsWith('verify-proof: 全部通过'))
      && vpTextb152.stdout.includes('cert=passed') && vpTextb152.stdout.includes('z3=skipped') && vpTextb152.stdout.includes('python=skipped')
      && !vpTextb152.stdout.includes('"schema"'),
    JSON.stringify({ code: vpTextb152.code, out: vpTextb152.stdout, err: vpTextb152.stderr }));

  // ---- v152.6 --help:用法+边界 ----
  const vpHelpb152 = runVP152(['--help']);
  check('v152.6:--help exit 0、stdout 含 verify-proof/--json/--no-python/--no-z3、退出码说明与边界(不证编码忠实/运行时安全;skipped≠通过),stderr 空',
    vpHelpb152.code === 0 && vpHelpb152.stderr === ''
      && ['verify-proof', '--json', '--no-python', '--no-z3', '--help', 'skipped'].every((k) => vpHelpb152.stdout.includes(k))
      && vpHelpb152.stdout.includes('编码忠实') && vpHelpb152.stdout.includes('运行时安全') && vpHelpb152.stdout.includes('不代表通过'),
    JSON.stringify({ code: vpHelpb152.code, len: vpHelpb152.stdout.length }));

  // ---- v152.7 未知旗标/等号形式/位置参数:具名 stderr exit 1、stdout 空 ----
  const vpBadA152 = runVP152(['--bogus']);
  const vpBadB152 = runVP152(['--json=1']);
  const vpBadC152 = runVP152(['foo']);
  check('v152.7:未知旗标(--bogus)/等号形式(--json=1)/位置参数(foo):全部 exit 1、stdout 空、stderr 具名(verify-proof: 未知参数 + 用法)',
    [vpBadA152, vpBadB152, vpBadC152].every((r) => r.code === 1 && r.stdout === '' && r.stderr.includes('verify-proof: 未知参数') && r.stderr.includes('用法:'))
      && vpBadA152.stderr.includes('--bogus') && vpBadB152.stderr.includes('--json=1') && vpBadC152.stderr.includes('foo'),
    JSON.stringify([vpBadA152, vpBadB152, vpBadC152].map((r) => [r.code, r.stdout.length, r.stderr.slice(0, 100)])));
}

