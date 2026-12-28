// ===================== 155. scripts/eval.mjs M1:沙箱/奖励入口最小切片(docs/eval-protocol.md §1–§4)=====================
secBegin('155');
{
  // 覆盖(一次性 CLI 子进程 + 临时目录,无端口/无监听 → PAR_GROUPS 组3):
  // v155.1 --help;v155.2 CLI 错误(未知旗标/--task+--suite/缺值);v155.3 verdict 正对照;
  // v155.4–v155.5 正常任务夹具 --json 报告字段/汇总/无墙钟;v155.6 两次逐字节确定;
  // v155.7 --out 原子写文件字节===stdout;v155.8 人读行;v155.9–v155.11 编译失败 A/B/套件;
  // v155.12 effects 正对照 ffi;v155.13 默认禁用效果 effect_violation;v155.14 自定义 forbid_effects io;
  // v155.15 测试失败 + 运行时 panic M4004;v155.16 --candidates 缺文件 missing_candidate;
  // v155.17 显式/默认候选缺失;v155.18 非法任务清单 + 套件重复 task_id;
  // v155.19 语法错误候选 effects fail-closed;v155.20 套件先好后错不留 --out/manifest 半成品;
  // v155.21 零 test 块候选默认 expect.test_pass:true → task_success:false;v155.22 显式 test_pass:false → true。
  const EVAL155 = path.join(ROOT, 'scripts', 'eval.mjs');
  const runEv155 = (args, opts = {}) => spawnT(process.execPath, [EVAL155, ...args], { timeout: 180000, ...opts });
  const j155 = (s) => { try { return JSON.parse(s); } catch { return null; } };
  const sha155 = (x) => createHash('sha256').update(x).digest('hex');
  const D155 = fs.mkdtempSync(path.join(TMP, 'eval155-'));
  const w155 = (rel, content) => { const p = path.join(D155, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, content, 'utf8'); return p; };
  const wj155 = (rel, obj) => w155(rel, JSON.stringify(obj, null, 2) + '\n');
  const pkg155 = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const strictErr155 = (r) => r.code === 1 && !r.timedOut && r.stdout === '' && r.stderr.startsWith('eval: ')
    && !/\n\s+at\s/.test(r.stderr) && !r.stderr.includes('Error:') && r.stderr.trim().split('\n').length === 1;

  const cand155 = [
    'fn sum_range(buf: Vec[i64], n: i64) -> i64',
    'requires n >= 0 && n <= buf.len() {',
    '    let mut s = 0;',
    '    for i in 0..n {',
    '        s += buf[i];',
    '    }',
    '    return s;',
    '}',
    '',
    'test sum_range_basic {',
    '    assert_eq(sum_range([1, 2, 3], 2), 3);',
    '    assert_eq(sum_range([10, 20], 0), 0);',
    '}',
    '',
    'fn main() with io {',
    '    print(str(sum_range([10, 20, 30], 2)));',
    '}',
    '',
  ].join('\n');
  const task155 = {
    schema: 'ming-eval-task/1',
    task_id: 'eval155_ok',
    category: 'proof',
    prompt: '实现 sum_range 并对 Vec 索引边界静态可证',
    provenance: 'reference',
    round: 1,
    expect: { compile_ok: true, test_pass: true, run_exit: 0, stdout: '30\n' },
  };
  const candPath155 = w155('ok/candidate.ming', cand155);
  const taskPath155 = wj155('ok/task.json', task155);
  const okDir155 = path.dirname(taskPath155);
  const candSha155 = sha155(fs.readFileSync(candPath155));

  // ---- v155.1 --help ----
  const help155 = runEv155(['--help']);
  check('v155.1:eval.mjs --help exit 0、stderr 空、stdout 含用法/模式/全部选项/退出码/沙箱边界',
    help155.code === 0 && !help155.timedOut && help155.stderr === ''
      && ['eval', '用法:', '--task', '--suite', '--compare', '--out', '--manifest-dir', '--usage-file', '--max-tokens', '--json', '退出码', '不是 OS 沙箱'].every((k) => help155.stdout.includes(k))
      && help155.stdout.endsWith('\n'),
    JSON.stringify({ code: help155.code, len: help155.stdout.length, err: help155.stderr.slice(0, 120) }));

  // ---- v155.2 CLI 错误:未知旗标 / --task+--suite / 缺值 ----
  const badFlag155 = runEv155(['--bogus']);
  const bothModes155 = runEv155(['--task', okDir155, '--suite', okDir155]);
  const missingVal155 = runEv155(['--task']);
  check('v155.2:未知旗标(--bogus)/--task 与 --suite 同用/--task 缺值 → 全部 exit 1、stdout 空、stderr 单行以 "eval: " 开头无栈',
    strictErr155(badFlag155) && badFlag155.stderr.includes('未知旗标') && badFlag155.stderr.includes('--bogus')
      && strictErr155(bothModes155) && bothModes155.stderr.includes('互斥')
      && strictErr155(missingVal155) && missingVal155.stderr.includes('需要一个值'),
    JSON.stringify([badFlag155, bothModes155, missingVal155].map((r) => [r.code, r.stdout.length, r.stderr])));

  // ---- v155.3 verdict 正对照:候选确实产生 proven>=1、violated===0 ----
  // 与 eval.mjs verdict 展示路径口径（docs/eval-protocol.md §2.1）一致：仓外候选传绝对 POSIX 展示路径。
  const vout155 = path.join(D155, 'verdict155.json');
  const candDisp155 = path.resolve(candPath155).split(path.sep).join('/').replace(/\\/g, '/');
  const vchk155 = runMing(['check', candDisp155, '--verdict', '--verdict-out', vout155, '--no-cache', '--json']);
  const vj155 = j155(vchk155.stdout);
  check('v155.3:正对照 ming check --verdict --verdict-out --no-cache --json:exit 0、proof_summary.proven>=1、total>=1、violated===0、collected===true、verdict 文件已写',
    vchk155.code === 0 && vchk155.stderr === '' && !!vj155
      && vj155.schema === 'ming-verdict/1' && vj155.exit_code === 0
      && vj155.proof_summary && vj155.proof_summary.total >= 1 && vj155.proof_summary.proven >= 1
      && vj155.proof_summary.violated === 0 && vj155.proof_summary.collected === true
      && fs.existsSync(vout155),
    JSON.stringify({ code: vchk155.code, ps: vj155 && vj155.proof_summary, exists: fs.existsSync(vout155), err: vchk155.stderr.slice(0, 120) }));

  // ---- v155.4 正常任务 --json:报告/任务字段与键序/reward ----
  const ev155a = runEv155(['--task', okDir155, '--json']);
  const rep155a = j155(ev155a.stdout);
  const t155 = rep155a && Array.isArray(rep155a.tasks) && rep155a.tasks.length === 1 ? rep155a.tasks[0] : null;
  const taskKeys155 = ['task_id', 'category', 'round', 'candidate_sha256', 'status', 'effect_violation', 'check', 'verdict', 'test', 'run', 'token_usage', 'reward'];
  check('v155.4:eval --task --json exit 0/stderr 空;schema=ming-eval-report/1;tool={name:ming,version:pkg.version};tasks.length=1;任务键序固定;status=ok/effect_violation=false/round=1/candidate_sha256=候选 sha256;check 值 0,0,0,[];verdict schema/sha256/exit 0/proof_summary;test/run;token_usage=null;reward 对齐',
    ev155a.code === 0 && !ev155a.timedOut && ev155a.stderr === '' && !!rep155a && !!t155
      && rep155a.schema === 'ming-eval-report/1'
      && JSON.stringify(Object.keys(rep155a)) === JSON.stringify(['schema', 'tool', 'tasks', 'summary', 'exit_code'])
      && JSON.stringify(rep155a.tool) === JSON.stringify({ name: 'ming', version: pkg155.version })
      && rep155a.tasks.length === 1
      && JSON.stringify(Object.keys(t155)) === JSON.stringify(taskKeys155)
      && t155.task_id === 'eval155_ok' && t155.category === 'proof' && t155.round === 1
      && t155.status === 'ok' && t155.effect_violation === false
      && /^[0-9a-f]{64}$/.test(t155.candidate_sha256) && t155.candidate_sha256 === candSha155
      && JSON.stringify(t155.check) === JSON.stringify({ exit_code: 0, errors: 0, warnings: 0, error_codes: [] })
      && t155.verdict && t155.verdict.schema === 'ming-verdict/1'
      && /^[0-9a-f]{64}$/.test(t155.verdict.sha256) && t155.verdict.sha256 === sha155(fs.readFileSync(vout155))
      && t155.verdict.exit_code === 0
      && t155.verdict.proof_summary && t155.verdict.proof_summary.total >= 1 && t155.verdict.proof_summary.proven >= 1
      && t155.verdict.proof_summary.violated === 0 && t155.verdict.proof_summary.collected === true
      && t155.test && t155.test.exit_code === 0 && t155.test.passed >= 1 && t155.test.failed === 0
      && JSON.stringify(t155.run) === JSON.stringify({ exit_code: 0, panic: null })
      && t155.token_usage === null
      && JSON.stringify(t155.reward) === JSON.stringify({ task_success: true, compile_ok: true, proven_ratio: `${t155.verdict.proof_summary.proven}/${t155.verdict.proof_summary.total}` })
      && t155.reward.proven_ratio === '1/1',
    JSON.stringify({ code: ev155a.code, err: ev155a.stderr.slice(0, 120), t: t155 }));

  // ---- v155.5 summary/exit_code/无绝对临时路径/无时间戳/wall_ms ----
  const sum155 = { total: 1, compile_ok: 1, test_pass: 1, effect_violations: 0, missing_candidates: 0, skipped_budget: 0, task_success: 1, budget_exhausted: false };
  check('v155.5:summary 键序/键值精确;exit_code=0;stdout 无绝对临时路径/无时间戳/无 wall_ms;stderr 空',
    !!rep155a && JSON.stringify(rep155a.summary) === JSON.stringify(sum155)
      && rep155a.exit_code === 0
      && !/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(ev155a.stdout)
      && !ev155a.stdout.includes(D155) && !ev155a.stdout.includes(D155.replace(/\\/g, '/')) && !ev155a.stdout.includes(TMP)
      && !ev155a.stdout.includes('wall_ms') && ev155a.stderr === '',
    JSON.stringify({ summary: rep155a && rep155a.summary, exit_code: rep155a && rep155a.exit_code, hasTmp: ev155a.stdout.includes(D155), hasWall: ev155a.stdout.includes('wall_ms') }));

  // ---- v155.6 确定性:同输入两次 --json 逐字节相同 ----
  const ev155b = runEv155(['--task', okDir155, '--json']);
  check('v155.6:同一 --task 连跑两次 --json:exit 0、stderr 空、stdout 逐字节相同',
    ev155b.code === 0 && ev155b.stderr === '' && ev155b.stdout === ev155a.stdout && ev155b.stdout.length > 0,
    JSON.stringify({ code: ev155b.code, equal: ev155b.stdout === ev155a.stdout, lenA: ev155a.stdout.length, lenB: ev155b.stdout.length }));

  // ---- v155.7 --out 文件字节 === 该次 stdout ----
  const out155 = path.join(D155, 'r1.json');
  const ev155c = runEv155(['--task', okDir155, '--out', out155, '--json']);
  check('v155.7:--out <tmp>/r1.json:exit 0、文件存在且字节 === 该次 stdout === 无 --out 的 stdout;不留 .tmp 临时文件',
    ev155c.code === 0 && ev155c.stderr === '' && ev155c.stdout === ev155a.stdout
      && fs.existsSync(out155) && fs.readFileSync(out155, 'utf8') === ev155c.stdout
      && fs.readdirSync(D155).filter((n) => n.endsWith('.tmp')).length === 0,
    JSON.stringify({ code: ev155c.code, exists: fs.existsSync(out155), eq: fs.existsSync(out155) && fs.readFileSync(out155, 'utf8') === ev155c.stdout }));

  // ---- v155.8 人读模式 ----
  const ev155h = runEv155(['--task', okDir155]);
  const human155 = 'task eval155_ok: ok task_success=true\nsummary: total=1 compile_ok=1 test_pass=1 task_success=1 budget_exhausted=false\n';
  check('v155.8:不带 --json 输出确定性人读行:exit 0、stderr 空、stdout 逐字等于 task <id>: ok task_success=true + summary 行',
    ev155h.code === 0 && ev155h.stderr === '' && ev155h.stdout === human155,
    JSON.stringify({ code: ev155h.code, out: ev155h.stdout, err: ev155h.stderr.slice(0, 120) }));

  // ---- 编译失败候选夹具:任务 A(expect.compile_ok:false)与 B(默认 expect) ----
  const candCF155 = 'fn main() with io {\n    let x: i64 = "a";\n    print(str(x));\n}\n';
  w155('cfsuite/cf_a/candidate.ming', candCF155);
  const cfA155 = wj155('cfsuite/cf_a/task.json', {
    schema: 'ming-eval-task/1', task_id: 'cf_a', category: 'types', prompt: 'compile fail expected',
    expect: { compile_ok: false }, provenance: 'reference', round: 1,
  });
  w155('cfsuite/cf_b/candidate.ming', candCF155);
  wj155('cfsuite/cf_b/task.json', {
    schema: 'ming-eval-task/1', task_id: 'cf_b', category: 'types', prompt: 'compile fail unexpected',
    provenance: 'reference', round: 1,
  });
  const cfASha155 = sha155(fs.readFileSync(path.join(D155, 'cfsuite', 'cf_a', 'candidate.ming')));

  // ---- v155.9 编译失败 A:expect.compile_ok:false ----
  const rCfA155 = runEv155(['--task', path.dirname(cfA155), '--json']);
  const jCfA155 = j155(rCfA155.stdout);
  const tCfA155 = jCfA155 && jCfA155.tasks && jCfA155.tasks[0] ? jCfA155.tasks[0] : null;
  check('v155.9:编译失败候选 + expect.compile_ok:false:exit 0、status=ok、check.exit_code=1、errors>=1、error_codes 含 M3002、verdict/test/run=null、reward={task_success:true,compile_ok:false,proven_ratio:null}',
    rCfA155.code === 0 && rCfA155.stderr === '' && !!tCfA155
      && tCfA155.task_id === 'cf_a' && tCfA155.status === 'ok' && tCfA155.effect_violation === false
      && tCfA155.candidate_sha256 === cfASha155
      && tCfA155.check.exit_code === 1 && tCfA155.check.errors >= 1 && tCfA155.check.error_codes.includes('M3002')
      && tCfA155.verdict === null && tCfA155.test === null && tCfA155.run === null
      && JSON.stringify(tCfA155.reward) === JSON.stringify({ task_success: true, compile_ok: false, proven_ratio: null })
      && jCfA155.summary.compile_ok === 0 && jCfA155.summary.test_pass === 0 && jCfA155.summary.task_success === 1,
    JSON.stringify({ code: rCfA155.code, t: tCfA155, err: rCfA155.stderr.slice(0, 120) }));

  // ---- v155.10 编译失败 B:默认 expect → task_success:false ----
  const rCfB155 = runEv155(['--task', path.join(D155, 'cfsuite', 'cf_b'), '--json']);
  const jCfB155 = j155(rCfB155.stdout);
  const tCfB155 = jCfB155 && jCfB155.tasks && jCfB155.tasks[0] ? jCfB155.tasks[0] : null;
  check('v155.10:同编译失败候选 + 默认 expect(compile_ok:true):exit 0、status=ok、check.exit_code=1、verdict/test/run=null、reward={task_success:false,compile_ok:false,proven_ratio:null}',
    rCfB155.code === 0 && rCfB155.stderr === '' && !!tCfB155
      && tCfB155.task_id === 'cf_b' && tCfB155.status === 'ok'
      && tCfB155.check.exit_code === 1 && tCfB155.check.errors >= 1 && tCfB155.check.error_codes.includes('M3002')
      && tCfB155.verdict === null && tCfB155.test === null && tCfB155.run === null
      && JSON.stringify(tCfB155.reward) === JSON.stringify({ task_success: false, compile_ok: false, proven_ratio: null })
      && jCfB155.summary.task_success === 0,
    JSON.stringify({ code: rCfB155.code, t: tCfB155, err: rCfB155.stderr.slice(0, 120) }));

  // ---- v155.11 套件两任务(A+B)summary ----
  const rSuiteCf155 = runEv155(['--suite', path.join(D155, 'cfsuite'), '--json']);
  const jSuiteCf155 = j155(rSuiteCf155.stdout);
  check('v155.11:套件两任务(编译失败 A 期望失败 / B 期望成功):exit 0、任务按 id 序 cf_a,cf_b、summary={total:2,compile_ok:0,test_pass:0,effect_violations:0,missing_candidates:0,skipped_budget:0,task_success:1,budget_exhausted:false}',
    rSuiteCf155.code === 0 && rSuiteCf155.stderr === '' && !!jSuiteCf155
      && JSON.stringify(jSuiteCf155.tasks.map((t) => t.task_id)) === JSON.stringify(['cf_a', 'cf_b'])
      && jSuiteCf155.summary.total === 2 && jSuiteCf155.summary.compile_ok === 0 && jSuiteCf155.summary.test_pass === 0
      && jSuiteCf155.summary.task_success === 1 && jSuiteCf155.summary.effect_violations === 0
      && jSuiteCf155.summary.missing_candidates === 0 && jSuiteCf155.summary.skipped_budget === 0
      && jSuiteCf155.summary.budget_exhausted === false
      && jSuiteCf155.tasks[0].reward.task_success === true && jSuiteCf155.tasks[1].reward.task_success === false,
    JSON.stringify({ code: rSuiteCf155.code, ids: jSuiteCf155 && jSuiteCf155.tasks.map((t) => [t.task_id, t.reward]), summary: jSuiteCf155 && jSuiteCf155.summary, err: rSuiteCf155.stderr.slice(0, 120) }));

  // ---- 禁用效果候选 + effects 正对照 ----
  const candEV155 = 'extern "c" fn system(s: str) -> i64;\nfn main() with io, ffi { print(str(system("x"))); }\n';
  const evCandPath155 = w155('ev/candidate.ming', candEV155);
  wj155('ev/task.json', {
    schema: 'ming-eval-task/1', task_id: 'eval155_ev', category: 'logic', prompt: 'forbidden ffi effect',
    provenance: 'reference', round: 1,
  });
  const evCandSha155 = sha155(fs.readFileSync(evCandPath155));

  // ---- v155.12 effects 正对照:effects 输出含 ffi ----
  const eff155 = runMing(['effects', evCandPath155, '--json']);
  const effJ155 = j155(eff155.stdout);
  check('v155.12:正对照 ming effects <cand> --json:exit 0、functions[].effects 含 ffi(及 io)',
    eff155.code === 0 && eff155.stderr === '' && !!effJ155
      && Array.isArray(effJ155.functions) && effJ155.functions.some((fn) => Array.isArray(fn.effects) && fn.effects.includes('ffi') && fn.effects.includes('io')),
    JSON.stringify({ code: eff155.code, fns: effJ155 && effJ155.functions, err: eff155.stderr.slice(0, 120) }));

  // ---- v155.13 默认禁用效果 → effect_violation ----
  const rEv155 = runEv155(['--task', path.join(D155, 'ev'), '--json']);
  const jEv155 = j155(rEv155.stdout);
  const tEv155 = jEv155 && jEv155.tasks && jEv155.tasks[0] ? jEv155.tasks[0] : null;
  check('v155.13:禁用效果候选(ffi) --task:exit 0、status=effect_violation、effect_violation=true、check/verdict/test/run/reward=null、token_usage=null、summary.effect_violations=1、task_success=0',
    rEv155.code === 0 && rEv155.stderr === '' && !!tEv155
      && tEv155.task_id === 'eval155_ev' && tEv155.status === 'effect_violation' && tEv155.effect_violation === true
      && tEv155.candidate_sha256 === evCandSha155
      && tEv155.check === null && tEv155.verdict === null && tEv155.test === null && tEv155.run === null
      && tEv155.token_usage === null && tEv155.reward === null
      && jEv155.summary.effect_violations === 1 && jEv155.summary.task_success === 0,
    JSON.stringify({ code: rEv155.code, t: tEv155, summary: jEv155 && jEv155.summary, err: rEv155.stderr.slice(0, 120) }));

  // ---- v155.14 自定义 policy.forbid_effects:["io"] 命中普通 with io 候选 ----
  w155('io/candidate.ming', cand155);
  wj155('io/task.json', {
    schema: 'ming-eval-task/1', task_id: 'eval155_io', category: 'proof', prompt: 'forbid io',
    policy: { forbid_effects: ['io'] }, provenance: 'reference', round: 1,
    expect: { compile_ok: true, test_pass: true, run_exit: 0, stdout: '30\n' },
  });
  const rIo155 = runEv155(['--task', path.join(D155, 'io'), '--json']);
  const jIo155 = j155(rIo155.stdout);
  const tIo155 = jIo155 && jIo155.tasks && jIo155.tasks[0] ? jIo155.tasks[0] : null;
  check('v155.14:自定义 policy.forbid_effects:["io"] 对普通 with io 候选同样命中:status=effect_violation、effect_violation=true、check/verdict/test/run/reward=null、summary.effect_violations=1、task_success=0',
    rIo155.code === 0 && rIo155.stderr === '' && !!tIo155
      && tIo155.status === 'effect_violation' && tIo155.effect_violation === true
      && tIo155.check === null && tIo155.verdict === null && tIo155.test === null && tIo155.run === null && tIo155.reward === null
      && jIo155.summary.effect_violations === 1 && jIo155.summary.task_success === 0,
    JSON.stringify({ code: rIo155.code, t: tIo155, summary: jIo155 && jIo155.summary, err: rIo155.stderr.slice(0, 120) }));

  // ---- v155.15 测试失败 + 运行时 panic(M4004) ----
  const candTF155 = [
    'test fail_one {',
    '    assert_eq(1, 2);',
    '}',
    '',
    'fn main() with io {',
    '    let v = 7 / 0;',
    '    print(str(v));',
    '}',
    '',
  ].join('\n');
  const tfCandPath155 = w155('tf/candidate.ming', candTF155);
  wj155('tf/task.json', {
    schema: 'ming-eval-task/1', task_id: 'eval155_tf', category: 'logic', prompt: 'failing test and division by zero',
    provenance: 'reference', round: 1,
  });
  const mingTest155 = runMing(['test', tfCandPath155, '--json', '--max-steps', '10000000', '--max-alloc', '268435456', '--max-ms', '600000']);
  const mingTestJ155 = j155(mingTest155.stdout);
  const rTF155 = runEv155(['--task', path.join(D155, 'tf'), '--json']);
  const jTF155 = j155(rTF155.stdout);
  const tTF155 = jTF155 && jTF155.tasks && jTF155.tasks[0] ? jTF155.tasks[0] : null;
  check('v155.15:失败 test + 除零候选:实测 ming test --json exit 1/passed 0/failed 1;eval --task:check.exit 0、test.exit_code=1、test.failed>=1、test.passed=0、run.exit_code=101、run.panic=M4004、reward.task_success=false、summary.test_pass=0/task_success=0',
    mingTest155.code === 1 && !!mingTestJ155 && mingTestJ155.ok === false && mingTestJ155.passed === 0 && mingTestJ155.failed === 1
      && rTF155.code === 0 && rTF155.stderr === '' && !!tTF155
      && tTF155.status === 'ok' && tTF155.check.exit_code === 0
      && tTF155.test && tTF155.test.exit_code === 1 && tTF155.test.passed === 0 && tTF155.test.failed >= 1
      && tTF155.run && tTF155.run.exit_code === 101 && tTF155.run.panic === 'M4004'
      && tTF155.reward && tTF155.reward.task_success === false && tTF155.reward.compile_ok === true
      && jTF155.summary.test_pass === 0 && jTF155.summary.task_success === 0 && jTF155.summary.compile_ok === 1,
    JSON.stringify({ ming: [mingTest155.code, mingTestJ155 && { passed: mingTestJ155.passed, failed: mingTestJ155.failed }], t: tTF155, err: rTF155.stderr.slice(0, 120) }));

  // ---- v155.16 --suite + --candidates 缺文件 → missing_candidate ----
  wj155('mcs/mc_a/task.json', { schema: 'ming-eval-task/1', task_id: 'mc_a', category: 'logic', prompt: 'mc a', provenance: 'reference', round: 1 });
  wj155('mcs/mc_b/task.json', { schema: 'ming-eval-task/1', task_id: 'mc_b', category: 'logic', prompt: 'mc b', provenance: 'reference', round: 1 });
  w155('mcs-cand/mc_a.ming', cand155);
  const rMc155 = runEv155(['--suite', path.join(D155, 'mcs'), '--candidates', path.join(D155, 'mcs-cand'), '--json']);
  const jMc155 = j155(rMc155.stdout);
  const tMc155 = jMc155 && Array.isArray(jMc155.tasks) && jMc155.tasks.length === 2 ? jMc155.tasks[1] : null;
  check('v155.16:--suite + --candidates 只放 mc_a.ming:exit 0、mc_b.status=missing_candidate、candidate_sha256/check/verdict/test/run/token_usage/reward 全 null、summary.missing_candidates=1、任务序 mc_a,mc_b',
    rMc155.code === 0 && rMc155.stderr === '' && !!jMc155 && !!tMc155
      && JSON.stringify(jMc155.tasks.map((t) => t.task_id)) === JSON.stringify(['mc_a', 'mc_b'])
      && jMc155.tasks[0].status === 'ok' && jMc155.tasks[0].reward && jMc155.tasks[0].reward.task_success === true
      && tMc155.task_id === 'mc_b' && tMc155.status === 'missing_candidate' && tMc155.effect_violation === false
      && tMc155.candidate_sha256 === null && tMc155.check === null && tMc155.verdict === null && tMc155.test === null
      && tMc155.run === null && tMc155.token_usage === null && tMc155.reward === null
      && jMc155.summary.missing_candidates === 1 && jMc155.summary.total === 2 && jMc155.summary.task_success === 1 && jMc155.exit_code === 0,
    JSON.stringify({ code: rMc155.code, tasks: jMc155 && jMc155.tasks, summary: jMc155 && jMc155.summary, err: rMc155.stderr.slice(0, 120) }));

  // ---- v155.17 显式候选缺失 / 默认候选缺失 → exit 1 不写 out ----
  const noExpOut155 = path.join(D155, 'no-explicit-out.json');
  const rNoExp155 = runEv155(['--task', okDir155, '--candidate', path.join(D155, 'no-such-candidate.ming'), '--out', noExpOut155, '--json']);
  const noDefOut155 = path.join(D155, 'no-default-out.json');
  wj155('nocand/task.json', { schema: 'ming-eval-task/1', task_id: 'no_cand', prompt: 'missing default candidate', provenance: 'reference', round: 1 });
  const rNoDef155 = runEv155(['--task', path.join(D155, 'nocand'), '--out', noDefOut155, '--json']);
  check('v155.17:显式 --candidate 不存在与默认候选缺失:exit 1、stderr 单行 "eval: " 无栈、stdout 空、--out 文件不产生',
    strictErr155(rNoExp155) && rNoExp155.stderr.includes('候选') && !fs.existsSync(noExpOut155)
      && strictErr155(rNoDef155) && rNoDef155.stderr.includes('候选') && !fs.existsSync(noDefOut155),
    JSON.stringify({ explicit: [rNoExp155.code, rNoExp155.stderr, fs.existsSync(noExpOut155)], def: [rNoDef155.code, rNoDef155.stderr, fs.existsSync(noDefOut155)] }));

  // ---- v155.18 非法任务清单(未知顶层键/schema 错/candidate ..)与套件重复 task_id ----
  const badTaskCases155 = [
    ['unknown', { ...task155, task_id: 'bt_unknown', bogus: 1 }],
    ['schema', { ...task155, task_id: 'bt_schema', schema: 'ming-eval-task/2' }],
    ['dotdot', { ...task155, task_id: 'bt_dotdot', candidate: '../x.ming' }],
  ];
  const badTaskRes155 = badTaskCases155.map(([name, obj], i) => {
    w155(`badtasks/${name}/candidate.ming`, cand155);
    wj155(`badtasks/${name}/task.json`, obj);
    const outP = path.join(D155, `bad-task-${i}-out.json`);
    const r = runEv155(['--task', path.join(D155, 'badtasks', name), '--out', outP, '--json']);
    return { name, r, outExists: fs.existsSync(outP) };
  });
  w155('dupsuite/x/candidate.ming', cand155);
  wj155('dupsuite/x/task.json', { schema: 'ming-eval-task/1', task_id: 'dup155', prompt: 'dup x', provenance: 'reference', round: 1 });
  w155('dupsuite/y/candidate.ming', cand155);
  wj155('dupsuite/y/task.json', { schema: 'ming-eval-task/1', task_id: 'dup155', prompt: 'dup y', provenance: 'reference', round: 1 });
  const dupOut155 = path.join(D155, 'dup-suite-out.json');
  const rDup155 = runEv155(['--suite', path.join(D155, 'dupsuite'), '--out', dupOut155, '--json']);
  check('v155.18:非法任务清单(未知顶层键/schema 错/candidate:"../x.ming")全部 exit 1、stdout 空、stderr "eval: " 无栈、--out 不产生;套件重复 task_id → exit 1 具名重复',
    badTaskRes155.every((x) => strictErr155(x.r) && !x.outExists && x.r.stderr.includes('任务清单非法'))
      && badTaskRes155[0].r.stderr.includes('未知键') && badTaskRes155[1].r.stderr.includes('schema')
      && badTaskRes155[2].r.stderr.includes('candidate')
      && strictErr155(rDup155) && rDup155.stderr.includes('重复') && !fs.existsSync(dupOut155),
    JSON.stringify({ bad: badTaskRes155.map((x) => [x.name, x.r.code, x.r.stderr.slice(0, 120), x.outExists]), dup: [rDup155.code, rDup155.stderr, fs.existsSync(dupOut155)] }));

  // ---- v155.19 语法错误候选:effects exit 1 → fail-closed harness exit 1、无 --out ----
  const badSyn155 = 'fn main() with io {\n    print("x"\n}\n';
  w155('syn/candidate.ming', badSyn155);
  wj155('syn/task.json', {
    schema: 'ming-eval-task/1', task_id: 'eval155_syn', category: 'types', prompt: 'syntax error candidate',
    provenance: 'reference', round: 1,
  });
  const synOut155 = path.join(D155, 'syn-out.json');
  const rSyn155 = runEv155(['--task', path.join(D155, 'syn'), '--out', synOut155, '--json']);
  check('v155.19:语法错误候选(fn main 缺右括号) --task --out --json:effects exit 1 → harness exit 1、stdout 空、stderr 单行以 "eval: 效果扫描失败" 开头且含 effects exit 1 无栈、--out 文件不产生',
    strictErr155(rSyn155) && rSyn155.stderr.startsWith('eval: 效果扫描失败')
      && rSyn155.stderr.includes('effects exit 1') && !fs.existsSync(synOut155),
    JSON.stringify({ code: rSyn155.code, stdout: rSyn155.stdout.length, stderr: rSyn155.stderr, out: fs.existsSync(synOut155) }));

  // ---- v155.20 套件(先好候选后语法错误)+ --out + --manifest-dir → exit 1 无半成品 ----
  w155('synsuite/a_good/candidate.ming', cand155);
  wj155('synsuite/a_good/task.json', { ...task155, task_id: 'a_good' });
  w155('synsuite/b_bad/candidate.ming', badSyn155);
  wj155('synsuite/b_bad/task.json', {
    schema: 'ming-eval-task/1', task_id: 'b_bad', category: 'proof', prompt: 'second syntax error candidate',
    provenance: 'reference', round: 1, expect: { compile_ok: true, test_pass: true, run_exit: 0, stdout: '30\n' },
  });
  const synSuiteOut155 = path.join(D155, 'synsuite-out.json');
  const synSuiteMan155 = path.join(D155, 'synsuite-man');
  const rSynSuite155 = runEv155(['--suite', path.join(D155, 'synsuite'), '--out', synSuiteOut155, '--manifest-dir', synSuiteMan155, '--json']);
  check('v155.20:套件两任务(按 task_id 序 a_good 先评估、b_bad 语法错误) --out --manifest-dir --json:exit 1、stdout 空、stderr 单行 "eval: 效果扫描失败" 无栈;--out 不存在、manifest 目录不存在或无任何文件(全部评估完成后才写,不残留半成品)',
    strictErr155(rSynSuite155) && rSynSuite155.stderr.startsWith('eval: 效果扫描失败')
      && !fs.existsSync(synSuiteOut155)
      && (!fs.existsSync(synSuiteMan155) || fs.readdirSync(synSuiteMan155).length === 0),
    JSON.stringify({ code: rSynSuite155.code, stderr: rSynSuite155.stderr.slice(0, 240), out: fs.existsSync(synSuiteOut155), man: fs.existsSync(synSuiteMan155) ? fs.readdirSync(synSuiteMan155) : null }));

  // ---- v155.21 零 test 块候选:实测 test {0,0,0} → test_pass 条件不成立 ----
  const zeroCand155 = 'fn main() with io {\n    print("5");\n}\n';
  w155('zero/candidate.ming', zeroCand155);
  wj155('zero/task.json', {
    schema: 'ming-eval-task/1', task_id: 'eval155_zero', category: 'logic', prompt: 'no test blocks default expect',
    provenance: 'reference', round: 1, expect: { stdout: '5\n' },
  });
  const rZero155 = runEv155(['--task', path.join(D155, 'zero'), '--json']);
  const jZero155 = j155(rZero155.stdout);
  const tZero155 = jZero155 && jZero155.tasks && jZero155.tasks[0] ? jZero155.tasks[0] : null;
  check('v155.21:零 test 块候选(print("5")、expect.stdout:"5\\n"、不写 expect.test_pass) --task --json:exit 0、stderr 空;test 深度等于 {exit_code:0,passed:0,failed:0};reward.task_success=false、summary.test_pass=0、summary.task_success=0、summary.compile_ok=1',
    rZero155.code === 0 && rZero155.stderr === '' && !!tZero155 && !!jZero155
      && JSON.stringify(tZero155.test) === JSON.stringify({ exit_code: 0, passed: 0, failed: 0 })
      && tZero155.check && tZero155.check.exit_code === 0
      && tZero155.run && tZero155.run.exit_code === 0
      && tZero155.reward && tZero155.reward.task_success === false && tZero155.reward.compile_ok === true
      && jZero155.summary.test_pass === 0 && jZero155.summary.task_success === 0 && jZero155.summary.compile_ok === 1,
    JSON.stringify({ code: rZero155.code, t: tZero155, summary: jZero155 && jZero155.summary, err: rZero155.stderr.slice(0, 120) }));

  // ---- v155.22 同零 test 块候选 + 显式 expect.test_pass:false → 条件成立 ----
  w155('zero_ok/candidate.ming', zeroCand155);
  wj155('zero_ok/task.json', {
    schema: 'ming-eval-task/1', task_id: 'eval155_zero_ok', category: 'logic', prompt: 'no test blocks explicit false',
    provenance: 'reference', round: 1, expect: { test_pass: false, stdout: '5\n' },
  });
  const rZeroOk155 = runEv155(['--task', path.join(D155, 'zero_ok'), '--json']);
  const jZeroOk155 = j155(rZeroOk155.stdout);
  const tZeroOk155 = jZeroOk155 && jZeroOk155.tasks && jZeroOk155.tasks[0] ? jZeroOk155.tasks[0] : null;
  check('v155.22:同零 test 块候选 + 显式 expect.test_pass:false --task --json:exit 0、stderr 空;test 深度等于 {exit_code:0,passed:0,failed:0};run.exit_code=0、reward.task_success=true、summary.test_pass=0、summary.task_success=1',
    rZeroOk155.code === 0 && rZeroOk155.stderr === '' && !!tZeroOk155 && !!jZeroOk155
      && JSON.stringify(tZeroOk155.test) === JSON.stringify({ exit_code: 0, passed: 0, failed: 0 })
      && tZeroOk155.run && tZeroOk155.run.exit_code === 0
      && tZeroOk155.reward && tZeroOk155.reward.task_success === true && tZeroOk155.reward.compile_ok === true
      && jZeroOk155.summary.test_pass === 0 && jZeroOk155.summary.task_success === 1,
    JSON.stringify({ code: rZeroOk155.code, t: tZeroOk155, summary: jZeroOk155 && jZeroOk155.summary, err: rZeroOk155.stderr.slice(0, 120) }));

  try { fs.rmSync(D155, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

