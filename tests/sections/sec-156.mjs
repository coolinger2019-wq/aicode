// ===================== 156. scripts/eval.mjs M2:manifest / token usage / 预算门禁 + scripts/llm-cassette.mjs(docs/eval-protocol.md §5–§7)=====================
secBegin('156');
{
  // 覆盖(一次性 CLI 子进程 + 临时目录,无端口/无监听 → PAR_GROUPS 组3):
  // v156.1–v156.3 manifest 键序/字段/flags/inputs/verdict/两次 wall_ms 归一后逐字节相同;
  // v156.4 effect_violation 任务也产出 manifest(verdict null);v156.5 --usage-file 套件+manifest;
  // v156.6 非法 usage 4 例;v156.7 --max-tokens 50 跳过第二任务;v156.8 --max-tokens 120 不跳过 / 0 exit 1;
  // v156.9–v156.15 cassette 录制/校验/回放/篡改/空/重复录制/密钥不入 cassette;
  // v156.16 --out 写失败路径 exit 1 不产生文件;
  // v156.17 重复 request_hash 回放取 seq 最小(响应文本不同);v156.18 已有非法 cassette 上 record 报错不改写;
  // v156.19 模块 API 严格校验;v156.20 自定义 limits 进 manifest.flags;v156.21–v156.22 写出失败清理;
  // v156.23 cassette CLI 重复 --json / 无参数===--help。
  const EVAL156 = path.join(ROOT, 'scripts', 'eval.mjs');
  const CASCLI156 = path.join(ROOT, 'scripts', 'llm-cassette.mjs');
  const runEv156 = (args, opts = {}) => spawnT(process.execPath, [EVAL156, ...args], { timeout: 180000, ...opts });
  const runCas156 = (args, opts = {}) => spawnT(process.execPath, [CASCLI156, ...args], { timeout: 120000, ...opts });
  const j156 = (s) => { try { return JSON.parse(s); } catch { return null; } };
  const sha156 = (x) => createHash('sha256').update(x).digest('hex');
  const D156 = fs.mkdtempSync(path.join(TMP, 'eval156-'));
  const w156 = (rel, content) => { const p = path.join(D156, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, content, 'utf8'); return p; };
  const wj156 = (rel, obj) => w156(rel, JSON.stringify(obj, null, 2) + '\n');
  const pkg156 = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const strictErr156 = (r) => r.code === 1 && !r.timedOut && r.stdout === '' && r.stderr.startsWith('eval: ')
    && !/\n\s+at\s/.test(r.stderr) && !r.stderr.includes('Error:') && r.stderr.trim().split('\n').length === 1;

  const cand156 = [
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
  const task156 = {
    schema: 'ming-eval-task/1',
    task_id: 'm_task',
    category: 'proof',
    prompt: 'prompt-ok-156 实现 sum_range',
    provenance: 'reference',
    round: 1,
    expect: { compile_ok: true, test_pass: true, run_exit: 0, stdout: '30\n' },
  };
  const candPath156 = w156('ok/candidate.ming', cand156);
  const taskPath156 = wj156('ok/task.json', task156);
  const okDir156 = path.dirname(taskPath156);
  const candSha156 = sha156(fs.readFileSync(candPath156));
  const taskBuf156 = fs.readFileSync(taskPath156);
  const promptSha156 = sha156(JSON.parse(taskBuf156.toString('utf8')).prompt);

  // ---- v156.1 manifest 运行 + 元字段/键序 ----
  const man1Dir156 = path.join(D156, 'man1');
  const rOut156 = path.join(D156, 'r156.json');
  const rMan1 = runEv156(['--task', okDir156, '--manifest-dir', man1Dir156, '--model-id', 'test-model', '--model-revision', 'rev-1', '--round', '2', '--out', rOut156, '--json']);
  const rep156 = j156(rMan1.stdout);
  const manPath1 = path.join(man1Dir156, 'm_task.json');
  const manText1 = fs.existsSync(manPath1) ? fs.readFileSync(manPath1, 'utf8') : '';
  const man1 = j156(manText1);
  const manKeys156 = ['schema', 'task_id', 'model', 'round', 'prompt_sha256', 'candidate_sha256', 'ming_version', 'node_version', 'flags', 'seed', 'inputs', 'verdict', 'token_usage', 'wall_ms'];
  check('v156.1:manifest 运行 exit 0/stderr 空/--out 文件===stdout;manifest JSON 键序固定;schema=ming-eval-manifest/1;model={id:test-model,revision:rev-1};round=2;prompt_sha256=sha256(task.prompt);candidate_sha256 匹配;ming_version=pkg.version;node_version=process.version;flags 默认六项;seed=0;wall_ms 非负整数',
    rMan1.code === 0 && rMan1.stderr === '' && !!rep156 && !!man1
      && fs.existsSync(rOut156) && fs.readFileSync(rOut156, 'utf8') === rMan1.stdout
      && JSON.stringify(Object.keys(man1)) === JSON.stringify(manKeys156)
      && man1.schema === 'ming-eval-manifest/1' && man1.task_id === 'm_task'
      && JSON.stringify(man1.model) === JSON.stringify({ id: 'test-model', revision: 'rev-1' })
      && man1.round === 2 && rep156.tasks[0].round === 2
      && man1.prompt_sha256 === promptSha156 && /^[0-9a-f]{64}$/.test(man1.prompt_sha256)
      && man1.candidate_sha256 === candSha156 && man1.candidate_sha256 === rep156.tasks[0].candidate_sha256
      && man1.ming_version === pkg156.version && man1.node_version === process.version
      && JSON.stringify(man1.flags) === JSON.stringify(['--max-steps', '10000000', '--max-alloc', '268435456', '--max-ms', '600000'])
      && man1.seed === 0 && Number.isInteger(man1.wall_ms) && man1.wall_ms >= 0,
    JSON.stringify({ code: rMan1.code, err: rMan1.stderr.slice(0, 120), keys: man1 && Object.keys(man1), man: man1 }));

  // ---- v156.2 manifest inputs/verdict/token_usage ----
  const inp156 = man1 && Array.isArray(man1.inputs) ? man1.inputs : [];
  check('v156.2:manifest inputs.length=2、键序 path,sha256,provenance;inputs[0].path 以 /task.json 结尾且 sha256 匹配 task.json 字节、provenance=reference;inputs[1].path 以 /candidate.ming 结尾且 sha256===candidate_sha256、provenance=reference;verdict 与报告一致(sha256 相等);token_usage=null',
    inp156.length === 2
      && JSON.stringify(Object.keys(inp156[0])) === JSON.stringify(['path', 'sha256', 'provenance'])
      && inp156[0].path.endsWith('/task.json') && inp156[0].sha256 === sha156(taskBuf156) && inp156[0].provenance === 'reference'
      && inp156[1].path.endsWith('/candidate.ming') && inp156[1].path.endsWith('candidate.ming') && inp156[1].sha256 === candSha156 && inp156[1].provenance === 'reference'
      && JSON.stringify(man1.verdict) === JSON.stringify(rep156.tasks[0].verdict)
      && man1.verdict && man1.verdict.sha256 === rep156.tasks[0].verdict.sha256
      && man1.token_usage === null,
    JSON.stringify({ inputs: inp156, verdictSha: man1 && man1.verdict && man1.verdict.sha256, tok: man1 && man1.token_usage }));

  // ---- v156.3 两次 manifest 仅 wall_ms 可变 ----
  const man2Dir156 = path.join(D156, 'man2');
  const rMan2 = runEv156(['--task', okDir156, '--manifest-dir', man2Dir156, '--model-id', 'test-model', '--model-revision', 'rev-1', '--round', '2', '--json']);
  const manText2 = fs.existsSync(path.join(man2Dir156, 'm_task.json')) ? fs.readFileSync(path.join(man2Dir156, 'm_task.json'), 'utf8') : '';
  const norm156 = (s) => s.replace(/"wall_ms": \d+/g, '"wall_ms": 0');
  check('v156.3:不同 manifest 目录、同 --round/模型两次运行:exit 0;两份 manifest 把 "wall_ms": <digits> 归一为 0 后逐字节相同(其余字段全同)',
    rMan2.code === 0 && rMan2.stderr === '' && manText1.length > 0 && manText2.length > 0
      && /"wall_ms": \d+\n/.test(manText1) && /"wall_ms": \d+\n/.test(manText2)
      && norm156(manText1) === norm156(manText2) && norm156(manText1).includes('"wall_ms": 0'),
    JSON.stringify({ code1: rMan1.code, code2: rMan2.code, eq: norm156(manText1) === norm156(manText2), t1: manText1.slice(-80), t2: manText2.slice(-80) }));

  // ---- v156.4 effect_violation 任务也产出 manifest(verdict null) ----
  w156('ev/candidate.ming', 'extern "c" fn system(s: str) -> i64;\nfn main() with io, ffi { print(str(system("x"))); }\n');
  wj156('ev/task.json', { schema: 'ming-eval-task/1', task_id: 'm_ev', category: 'logic', prompt: 'effect manifest', provenance: 'reference', round: 1 });
  const manEvDir156 = path.join(D156, 'manEv');
  const rEvMan156 = runEv156(['--task', path.join(D156, 'ev'), '--manifest-dir', manEvDir156, '--json']);
  const repEvMan156 = j156(rEvMan156.stdout);
  const evManPath156 = path.join(manEvDir156, 'm_ev.json');
  const evMan156 = fs.existsSync(evManPath156) ? j156(fs.readFileSync(evManPath156, 'utf8')) : null;
  check('v156.4:effect_violation 任务也产出 <manifest-dir>/m_ev.json:schema/task_id 正确、verdict=null、token_usage=null、inputs[1].path 以 /candidate.ming 结尾且 provenance=reference、wall_ms 非负整数;报告任务 status=effect_violation',
    rEvMan156.code === 0 && rEvMan156.stderr === '' && !!evMan156 && !!repEvMan156
      && repEvMan156.tasks[0].status === 'effect_violation'
      && evMan156.schema === 'ming-eval-manifest/1' && evMan156.task_id === 'm_ev'
      && evMan156.verdict === null && evMan156.token_usage === null
      && evMan156.inputs.length === 2 && evMan156.inputs[1].path.endsWith('/candidate.ming') && evMan156.inputs[1].provenance === 'reference'
      && Number.isInteger(evMan156.wall_ms) && evMan156.wall_ms >= 0,
    JSON.stringify({ code: rEvMan156.code, man: evMan156, err: rEvMan156.stderr.slice(0, 120) }));

  // ---- v156.5 --usage-file 套件两任务 + manifest token_usage ----
  const suiteU156 = path.join(D156, 'usuite');
  w156('usuite/ua/task.json', JSON.stringify({ ...task156, task_id: 'ua_task' }, null, 2) + '\n');
  w156('usuite/ua/candidate.ming', cand156);
  w156('usuite/ub/task.json', JSON.stringify({ ...task156, task_id: 'ub_task' }, null, 2) + '\n');
  w156('usuite/ub/candidate.ming', cand156);
  const usageU156 = wj156('usageU156.json', {
    default: { input: 3, output: 4, tokenizer: 'test-tok', source: 'provider' },
    tasks: { ua_task: { input: 5, output: 6, total: 11, tokenizer: 'adapter-tok', source: 'adapter' } },
  });
  const manUDir156 = path.join(D156, 'manU');
  const outU156 = path.join(D156, 'outU.json');
  const rU156 = runEv156(['--suite', suiteU156, '--usage-file', usageU156, '--manifest-dir', manUDir156, '--out', outU156, '--json']);
  const jU156 = j156(rU156.stdout);
  const tUA156 = jU156 && jU156.tasks ? jU156.tasks.find((t) => t.task_id === 'ua_task') : null;
  const tUB156 = jU156 && jU156.tasks ? jU156.tasks.find((t) => t.task_id === 'ub_task') : null;
  const expUA156 = { input: 5, output: 6, total: 11, tokenizer: 'adapter-tok', source: 'adapter' };
  const expUB156 = { input: 3, output: 4, total: 7, tokenizer: 'test-tok', source: 'provider' };
  const manUA156 = fs.existsSync(path.join(manUDir156, 'ua_task.json')) ? j156(fs.readFileSync(path.join(manUDir156, 'ua_task.json'), 'utf8')) : null;
  const manUB156 = fs.existsSync(path.join(manUDir156, 'ub_task.json')) ? j156(fs.readFileSync(path.join(manUDir156, 'ub_task.json'), 'utf8')) : null;
  const tokKeys156 = ['input', 'output', 'total', 'tokenizer', 'source'];
  check('v156.5:--usage-file 套件两任务:ua_task token_usage 深度等于 {5,6,11,adapter-tok,adapter} 且键序 input,output,total,tokenizer,source;ub_task 等于 {3,4,7,test-tok,provider};manifest token_usage 同值;--out 文件===stdout',
    rU156.code === 0 && rU156.stderr === '' && !!tUA156 && !!tUB156 && !!manUA156 && !!manUB156
      && JSON.stringify(tUA156.token_usage) === JSON.stringify(expUA156)
      && JSON.stringify(Object.keys(tUA156.token_usage)) === JSON.stringify(tokKeys156)
      && JSON.stringify(tUB156.token_usage) === JSON.stringify(expUB156)
      && JSON.stringify(Object.keys(tUB156.token_usage)) === JSON.stringify(tokKeys156)
      && JSON.stringify(manUA156.token_usage) === JSON.stringify(expUA156)
      && JSON.stringify(Object.keys(manUA156.token_usage)) === JSON.stringify(tokKeys156)
      && JSON.stringify(manUB156.token_usage) === JSON.stringify(expUB156)
      && fs.existsSync(outU156) && fs.readFileSync(outU156, 'utf8') === rU156.stdout,
    JSON.stringify({ code: rU156.code, ua: tUA156 && tUA156.token_usage, ub: tUB156 && tUB156.token_usage, manA: manUA156 && manUA156.token_usage, err: rU156.stderr.slice(0, 120) }));

  // ---- v156.6 非法 usage 4 例 ----
  const badUsages156 = [
    ['total', { default: { input: 1, output: 2, total: 4, tokenizer: 't', source: 'provider' } }, 'total'],
    ['source', { default: { input: 1, output: 2, tokenizer: 't', source: 'guess' } }, 'source'],
    ['neg', { default: { input: -1, output: 2, tokenizer: 't', source: 'provider' } }, 'input'],
    ['top', { default: { input: 1, output: 2, tokenizer: 't', source: 'provider' }, extra: 1 }, '未知键'],
  ];
  const badUsageRes156 = badUsages156.map(([name, obj, kw], i) => {
    const up = wj156(`bad-usage-${name}.json`, obj);
    const outP = path.join(D156, `bad-usage-${i}-out.json`);
    const manP = path.join(D156, `bad-usage-${i}-man`);
    const r = runEv156(['--task', okDir156, '--usage-file', up, '--out', outP, '--manifest-dir', manP, '--json']);
    return { name, r, kw, outExists: fs.existsSync(outP), manExists: fs.existsSync(manP) };
  });
  check('v156.6:非法 usage(total 不等于 input+output / source:"guess" / 负数 / 顶层未知键)全部 exit 1、stderr 单行 "eval: " 无栈、stdout 空、不写 --out 且不创建 manifest 目录',
    badUsageRes156.every((x) => strictErr156(x.r) && x.r.stderr.includes(x.kw) && !x.outExists && !x.manExists),
    JSON.stringify(badUsageRes156.map((x) => [x.name, x.r.code, x.r.stderr.slice(0, 120), x.outExists, x.manExists])));

  // ---- v156.7 --max-tokens 50:任务 1 评估、任务 2 skipped_budget ----
  const usage60_156 = wj156('usage60.json', { default: { input: 30, output: 30, tokenizer: 'test-tok', source: 'provider' } });
  const rB50 = runEv156(['--suite', suiteU156, '--usage-file', usage60_156, '--max-tokens', '50', '--json']);
  const jB50 = j156(rB50.stdout);
  const tB1 = jB50 && jB50.tasks ? jB50.tasks[0] : null;
  const tB2 = jB50 && jB50.tasks ? jB50.tasks[1] : null;
  const sumB50 = { total: 2, compile_ok: 1, test_pass: 1, effect_violations: 0, missing_candidates: 0, skipped_budget: 1, task_success: 1, budget_exhausted: true };
  check('v156.7:--max-tokens 50(default total=60,套件 2 任务):exit 0、任务 1 status=ok token_usage.total=60;任务 2 status=skipped_budget 且 candidate_sha256/check/verdict/test/run/token_usage/reward 全 null;summary 精确含 skipped_budget=1/budget_exhausted=true',
    rB50.code === 0 && rB50.stderr === '' && !!jB50 && !!tB1 && !!tB2
      && tB1.task_id === 'ua_task' && tB1.status === 'ok' && tB1.token_usage && tB1.token_usage.total === 60 && tB1.reward && tB1.reward.task_success === true
      && tB2.task_id === 'ub_task' && tB2.status === 'skipped_budget' && tB2.effect_violation === false
      && tB2.candidate_sha256 === null && tB2.check === null && tB2.verdict === null && tB2.test === null
      && tB2.run === null && tB2.token_usage === null && tB2.reward === null
      && JSON.stringify(jB50.summary) === JSON.stringify(sumB50),
    JSON.stringify({ code: rB50.code, t1: tB1, t2: tB2, summary: jB50 && jB50.summary, err: rB50.stderr.slice(0, 120) }));

  // ---- v156.8 --max-tokens 120 不跳过;0 → exit 1 ----
  const rB120 = runEv156(['--suite', suiteU156, '--usage-file', usage60_156, '--max-tokens', '120', '--json']);
  const jB120 = j156(rB120.stdout);
  const sumB120 = { total: 2, compile_ok: 2, test_pass: 2, effect_violations: 0, missing_candidates: 0, skipped_budget: 0, task_success: 2, budget_exhausted: false };
  const rB0 = runEv156(['--suite', suiteU156, '--usage-file', usage60_156, '--max-tokens', '0', '--json']);
  check('v156.8:同夹具 --max-tokens 120:exit 0、两任务均 ok、无 skip、budget_exhausted=false、summary 精确;--max-tokens 0 → exit 1、stderr "eval: --max-tokens 必须是正整数"、stdout 空',
    rB120.code === 0 && rB120.stderr === '' && !!jB120
      && jB120.tasks.every((t) => t.status === 'ok' && t.token_usage && t.token_usage.total === 60 && t.reward && t.reward.task_success === true)
      && JSON.stringify(jB120.summary) === JSON.stringify(sumB120)
      && strictErr156(rB0) && rB0.stderr.includes('--max-tokens') && rB0.stderr.includes('正整数'),
    JSON.stringify({ ok120: [rB120.code, jB120 && jB120.summary], zero: [rB0.code, rB0.stderr] }));

  // ---- v156.9–v156.15 cassette 录制/校验/回放/篡改/空/重复/密钥 ----
  const casModURL156 = pathToFileURL(path.join(ROOT, 'scripts', 'llm-cassette.mjs')).href;
  const cas156 = path.join(D156, 'cas', 'cassette.jsonl');
  const prog156 = w156('cas/prog.ming', [
    'host fn llm_call(req: str) -> str;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await llm_call("hello");',
    '    print(a);',
    '    return 0;',
    '}',
    '',
  ].join('\n'));
  const progMiss156 = w156('cas/prog_miss.ming', [
    'host fn llm_call(req: str) -> str;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await llm_call("hello2");',
    '    print(a);',
    '    return 0;',
    '}',
    '',
  ].join('\n'));
  const hostRec156 = w156('cas/host_record.mjs', [
    `import { createHost } from ${JSON.stringify(casModURL156)};`,
    'export default createHost({',
    '  mode: "record",',
    `  cassette: ${JSON.stringify(cas156)},`,
    '  modelId: "m1",',
    '  modelRevision: "r1",',
    '  compute: (p) => ({',
    '    text: "echo:" + p,',
    '    stop_reason: "end_turn",',
    '    token_usage: { input: 1, output: 2, tokenizer: "test-tok", source: "adapter" },',
    '  }),',
    '});',
    '',
  ].join('\n'));
  const hostRep156 = w156('cas/host_replay.mjs', [
    `import { createHost } from ${JSON.stringify(casModURL156)};`,
    `export default createHost({ mode: "replay", cassette: ${JSON.stringify(cas156)} });`,
    '',
  ].join('\n'));
  const recRun156 = runMing(['run', prog156, '--host', hostRec156]);
  const casText156 = fs.existsSync(cas156) ? fs.readFileSync(cas156, 'utf8') : '';
  const casLines156 = casText156.split('\n').filter((l) => l.length > 0);
  const rec156 = casLines156.length === 1 ? j156(casLines156[0]) : null;

  // v156.9 录制运行 + cassette 1 行/顶层键序/身份字段
  check('v156.9:录制运行 node bin/ming.js run prog.ming --host host_record.mjs:exit 0、stderr 空、stdout "echo:hello\\n";cassette 恰 1 行(单换行结尾无 CR);顶层键序 schema,seq,request_hash,model_id,model_revision,request,response,token_usage;schema=ming-llm-cassette/1、seq=1、model_id=m1、model_revision=r1',
    recRun156.code === 0 && recRun156.stderr === '' && recRun156.stdout === 'echo:hello\n'
      && casText156.endsWith('\n') && !casText156.includes('\r') && casLines156.length === 1 && !!rec156
      && JSON.stringify(Object.keys(rec156)) === JSON.stringify(['schema', 'seq', 'request_hash', 'model_id', 'model_revision', 'request', 'response', 'token_usage'])
      && rec156.schema === 'ming-llm-cassette/1' && rec156.seq === 1
      && rec156.model_id === 'm1' && rec156.model_revision === 'r1',
    JSON.stringify({ code: recRun156.code, out: recRun156.stdout, err: recRun156.stderr.slice(0, 160), lines: casLines156.length, keys: rec156 && Object.keys(rec156) }));

  // v156.10 request/request_hash/response/token_usage/无 prompt 原文
  const casMod156 = await import(casModURL156);
  const hHello156 = sha156('hello');
  const expReq156 = { prompt_sha256: hHello156, temperature: 0, max_tokens: 1024 };
  const canon156 = `{"max_tokens":1024,"prompt_sha256":${JSON.stringify(hHello156)},"temperature":0}`;
  const reqHash156 = sha156(canon156);
  const expResp156 = { text: 'echo:hello', text_sha256: sha156('echo:hello'), stop_reason: 'end_turn' };
  const expTok156 = { input: 1, output: 2, total: 3, tokenizer: 'test-tok', source: 'adapter' };
  check('v156.10:request 深度等于 {prompt_sha256:sha256("hello"),temperature:0,max_tokens:1024}(键序 prompt_sha256,temperature,max_tokens);request_hash=sha256(规范 JSON 请求) 且与规范 json 独立重算及模块 requestHash 一致;response={text:"echo:hello",text_sha256:sha256(text),stop_reason:"end_turn"} 键序正确;token_usage={1,2,3,test-tok,adapter} 键序正确;cassette 无 "prompt" 原文键',
    !!rec156
      && JSON.stringify(Object.keys(rec156.request)) === JSON.stringify(['prompt_sha256', 'temperature', 'max_tokens'])
      && JSON.stringify(rec156.request) === JSON.stringify(expReq156)
      && rec156.request_hash === reqHash156
      && typeof casMod156.requestHash === 'function' && casMod156.requestHash(rec156.request) === reqHash156
      && typeof casMod156.canonicalJson === 'function' && casMod156.canonicalJson(rec156.request) === canon156
      && JSON.stringify(Object.keys(rec156.response)) === JSON.stringify(['text', 'text_sha256', 'stop_reason'])
      && JSON.stringify(rec156.response) === JSON.stringify(expResp156)
      && rec156.response.text_sha256 === sha156(rec156.response.text)
      && JSON.stringify(Object.keys(rec156.token_usage)) === JSON.stringify(['input', 'output', 'total', 'tokenizer', 'source'])
      && JSON.stringify(rec156.token_usage) === JSON.stringify(expTok156)
      && !casText156.includes('"prompt"'),
    JSON.stringify({ request: rec156 && rec156.request, hash: rec156 && rec156.request_hash, expectHash: reqHash156, response: rec156 && rec156.response, usage: rec156 && rec156.token_usage }));

  // v156.11 check CLI --json 合法 + 两次字节相同
  const chk1_156 = runCas156(['check', cas156, '--json']);
  const chk2_156 = runCas156(['check', cas156, '--json']);
  const chkJ156 = j156(chk1_156.stdout);
  check('v156.11:llm-cassette.mjs check <cassette> --json:exit 0、stderr 空、stdout 2 空格 JSON;schema=ming-llm-cassette-check/1、ok=true、lines=1、entries 恰 [{seq:1,request_hash:<同>,valid:true}]、errors=[];连跑两次 stdout 逐字节相同',
    chk1_156.code === 0 && chk1_156.stderr === '' && chk2_156.code === 0 && chk2_156.stderr === ''
      && chk1_156.stdout === chk2_156.stdout && !!chkJ156
      && JSON.stringify(Object.keys(chkJ156)) === JSON.stringify(['schema', 'ok', 'lines', 'entries', 'errors'])
      && chkJ156.schema === 'ming-llm-cassette-check/1' && chkJ156.ok === true && chkJ156.lines === 1
      && JSON.stringify(chkJ156.entries) === JSON.stringify([{ seq: 1, request_hash: reqHash156, valid: true }])
      && Array.isArray(chkJ156.errors) && chkJ156.errors.length === 0,
    JSON.stringify({ code: chk1_156.code, out: chk1_156.stdout.slice(0, 600), err: chk1_156.stderr.slice(0, 120), same: chk1_156.stdout === chk2_156.stdout }));

  // v156.12 回放 + 缺项 cassette_miss
  const repRun156 = runMing(['run', prog156, '--host', hostRep156]);
  const missRun156 = runMing(['run', progMiss156, '--host', hostRep156]);
  check('v156.12:replay 宿主跑同一 prog.ming:exit 0、stderr 空、stdout 与录制运行相同("echo:hello\\n");prog_miss.ming(prompt "hello2")+replay 宿主:exit 101、stderr 含 M4022 且含 cassette_miss',
    repRun156.code === 0 && repRun156.stderr === '' && repRun156.stdout === recRun156.stdout && repRun156.stdout === 'echo:hello\n'
      && missRun156.code === 101 && missRun156.stderr.includes('M4022') && missRun156.stderr.includes('cassette_miss'),
    JSON.stringify({ rep: [repRun156.code, repRun156.stdout, repRun156.stderr.slice(0, 120)], miss: [missRun156.code, missRun156.stderr.slice(0, 240)] }));

  // v156.13 篡改 response.text + 空 cassette
  const tam156 = rec156 ? JSON.parse(JSON.stringify(rec156)) : null;
  if (tam156) tam156.response.text = 'echo:HACKED';
  const tamPath156 = w156('cas/tampered.jsonl', tam156 ? JSON.stringify(tam156) + '\n' : '{}\n');
  const tamChk156 = runCas156(['check', tamPath156, '--json']);
  const tamJ156 = j156(tamChk156.stdout);
  const emptyPath156 = w156('cas/empty.jsonl', '');
  const emptyChk156 = runCas156(['check', emptyPath156, '--json']);
  const emptyJ156 = j156(emptyChk156.stdout);
  check('v156.13:篡改 response.text 不更新 text_sha256 → check --json exit 1、ok=false、lines=1、errors[0] 以 "line 1: " 开头且指 text_sha256;空文件 → exit 1、ok=false、lines=0、errors 含 "empty cassette"',
    tamChk156.code === 1 && tamChk156.stderr === '' && !!tamJ156
      && tamJ156.ok === false && tamJ156.lines === 1 && Array.isArray(tamJ156.errors) && tamJ156.errors.length >= 1
      && tamJ156.errors[0].startsWith('line 1: ') && tamJ156.errors[0].includes('text_sha256')
      && emptyChk156.code === 1 && emptyChk156.stderr === '' && !!emptyJ156
      && emptyJ156.ok === false && emptyJ156.lines === 0 && Array.isArray(emptyJ156.errors) && emptyJ156.errors.includes('empty cassette'),
    JSON.stringify({ tam: [tamChk156.code, tamJ156], empty: [emptyChk156.code, emptyJ156] }));

  // v156.14 重复录制:2 行 seq 1/2,replay 仍取首条响应
  const recRun156b = runMing(['run', prog156, '--host', hostRec156]);
  const casText2_156 = fs.readFileSync(cas156, 'utf8');
  const casLines2_156 = casText2_156.split('\n').filter((l) => l.length > 0);
  const recs2_156 = casLines2_156.map((l) => j156(l));
  const repRun156b = runMing(['run', prog156, '--host', hostRep156]);
  check('v156.14:对同一 cassette 再录制一次(同 prompt):exit 0、cassette 2 行 seq=1/2、同行 request_hash 相同;replay 仍返回第一条响应 stdout "echo:hello\\n"',
    recRun156b.code === 0 && recRun156b.stderr === '' && recRun156b.stdout === 'echo:hello\n'
      && casLines2_156.length === 2 && recs2_156[0] && recs2_156[1]
      && recs2_156[0].seq === 1 && recs2_156[1].seq === 2
      && recs2_156[0].request_hash === recs2_156[1].request_hash && recs2_156[0].request_hash === reqHash156
      && recs2_156[1].response && recs2_156[1].response.text === 'echo:hello'
      && repRun156b.code === 0 && repRun156b.stderr === '' && repRun156b.stdout === 'echo:hello\n',
    JSON.stringify({ rec: [recRun156b.code, recRun156b.stdout], lines: casLines2_156.length, seqs: recs2_156.map((r) => r && r.seq), rep: [repRun156b.code, repRun156b.stdout] }));

  // v156.15 环境变量密钥不进入 cassette
  const secretCas156 = path.join(D156, 'cas', 'secret.jsonl');
  const progSec156 = w156('cas/prog_secret.ming', [
    'host fn llm_call(req: str) -> str;',
    '',
    'async fn main() -> i64 with io, async, host {',
    '    let a = await llm_call("probe");',
    '    print(a);',
    '    return 0;',
    '}',
    '',
  ].join('\n'));
  const hostSec156 = w156('cas/host_secret.mjs', [
    `import { createHost } from ${JSON.stringify(casModURL156)};`,
    'export default createHost({',
    '  mode: "record",',
    `  cassette: ${JSON.stringify(secretCas156)},`,
    '  modelId: "m1",',
    '  modelRevision: "r1",',
    '  compute: (p) => ({',
    '    text: process.env.MING_CASSETTE_SECRET === "sk-test-secret-MARK" ? "ok" : "env-missing",',
    '    stop_reason: "end_turn",',
    '    token_usage: { input: 0, output: 1, tokenizer: "test-tok", source: "adapter" },',
    '  }),',
    '});',
    '',
  ].join('\n'));
  const secRun156 = runMing(['run', progSec156, '--host', hostSec156], { env: { MING_CASSETTE_SECRET: 'sk-test-secret-MARK' } });
  const secText156 = fs.existsSync(secretCas156) ? fs.readFileSync(secretCas156, 'utf8') : '';
  check('v156.15:录制时设环境变量 MING_CASSETTE_SECRET=sk-test-secret-MARK(compute 用其确认存在并返回非反射文本 "ok"):exit 0、stdout "ok\\n";cassette 含 "text":"ok" 且不含 sk-test-secret-MARK、不含 MING_CASSETTE_SECRET',
    secRun156.code === 0 && secRun156.stderr === '' && secRun156.stdout === 'ok\n'
      && secText156.includes('"text":"ok"')
      && !secText156.includes('sk-test-secret-MARK') && !secText156.includes('MING_CASSETTE_SECRET'),
    JSON.stringify({ code: secRun156.code, out: secRun156.stdout, err: secRun156.stderr.slice(0, 120), cas: secText156, leak: secText156.includes('sk-test-secret-MARK') }));

  // v156.16 --out 写失败路径(不存在的嵌套目录) → exit 1,不产生文件/目录
  const nestedOut156 = path.join(D156, 'no-such-dir-156', 'nested', 'r.json');
  const failOut156 = runEv156(['--task', okDir156, '--out', nestedOut156, '--json']);
  check('v156.16:--out 指向不存在的嵌套目录:exit 1、stderr 单行 "eval: " 无栈(含无法写入)、stdout 空、不产生文件或嵌套目录',
    strictErr156(failOut156) && failOut156.stderr.includes('无法写入')
      && !fs.existsSync(nestedOut156) && !fs.existsSync(path.dirname(nestedOut156)) && !fs.existsSync(path.join(D156, 'no-such-dir-156')),
    JSON.stringify({ code: failOut156.code, stderr: failOut156.stderr, exists: fs.existsSync(path.join(D156, 'no-such-dir-156')) }));

  // ---- v156.17 重复 request_hash 回放取 seq 最小:两次录不同响应文本 ----
  const cas2Path156 = path.join(D156, 'cas', 'cas2.jsonl');
  const hostRecV1_156 = w156('cas/host_record_v1.mjs', [
    `import { createHost } from ${JSON.stringify(casModURL156)};`,
    'export default createHost({',
    '  mode: "record",',
    `  cassette: ${JSON.stringify(cas2Path156)},`,
    '  compute: (p) => "echo:" + p,',
    '});',
    '',
  ].join('\n'));
  const hostRecV2_156 = w156('cas/host_record_v2.mjs', [
    `import { createHost } from ${JSON.stringify(casModURL156)};`,
    'export default createHost({',
    '  mode: "record",',
    `  cassette: ${JSON.stringify(cas2Path156)},`,
    '  compute: (p) => "echo2:" + p,',
    '});',
    '',
  ].join('\n'));
  const hostRep2_156 = w156('cas/host_replay2.mjs', [
    `import { createHost } from ${JSON.stringify(casModURL156)};`,
    `export default createHost({ mode: "replay", cassette: ${JSON.stringify(cas2Path156)} });`,
    '',
  ].join('\n'));
  const recV1Run156 = runMing(['run', prog156, '--host', hostRecV1_156]);
  const recV2Run156 = runMing(['run', prog156, '--host', hostRecV2_156]);
  const casV2Text156 = fs.existsSync(cas2Path156) ? fs.readFileSync(cas2Path156, 'utf8') : '';
  const casV2Lines156 = casV2Text156.split('\n').filter((l) => l.length > 0).map((l) => j156(l));
  const repV2Run156 = runMing(['run', prog156, '--host', hostRep2_156]);
  const casV2Check156 = runCas156(['check', cas2Path156, '--json']);
  const casV2CheckJ156 = j156(casV2Check156.stdout);
  check('v156.17:同 cassette 先用 v1("echo:"+p) 再用 v2("echo2:"+p) 录两次同 prompt:两次 exit 0、stdout "echo:hello\\n"/"echo2:hello\\n";cassette 2 行 seq=1/2、request_hash 相同、response.text 分别为 "echo:hello"/"echo2:hello"(不同)且 text_sha256 各自匹配;check --json ok=true lines=2;replay 跑 prog.ming:exit 0、stdout 仍为第一条 "echo:hello\\n"',
    recV1Run156.code === 0 && recV1Run156.stderr === '' && recV1Run156.stdout === 'echo:hello\n'
      && recV2Run156.code === 0 && recV2Run156.stderr === '' && recV2Run156.stdout === 'echo2:hello\n'
      && casV2Lines156.length === 2 && !!casV2Lines156[0] && !!casV2Lines156[1]
      && casV2Lines156[0].seq === 1 && casV2Lines156[1].seq === 2
      && casV2Lines156[0].request_hash === casV2Lines156[1].request_hash && casV2Lines156[0].request_hash === reqHash156
      && casV2Lines156[0].response.text === 'echo:hello' && casV2Lines156[1].response.text === 'echo2:hello'
      && casV2Lines156[0].response.text_sha256 === sha156('echo:hello')
      && casV2Lines156[1].response.text_sha256 === sha156('echo2:hello')
      && casV2Check156.code === 0 && casV2Check156.stderr === '' && !!casV2CheckJ156
      && casV2CheckJ156.ok === true && casV2CheckJ156.lines === 2
      && repV2Run156.code === 0 && repV2Run156.stderr === '' && repV2Run156.stdout === 'echo:hello\n',
    JSON.stringify({ v1: [recV1Run156.code, recV1Run156.stdout, recV1Run156.stderr.slice(0, 160)], v2: [recV2Run156.code, recV2Run156.stdout, recV2Run156.stderr.slice(0, 160)], lines: casV2Lines156.map((r) => r && [r.seq, r.request_hash, r.response && r.response.text]), rep: [repV2Run156.code, repV2Run156.stdout, repV2Run156.stderr.slice(0, 160)], chk: casV2CheckJ156 && [casV2CheckJ156.ok, casV2CheckJ156.lines] }));

  // ---- v156.18 已有非法 cassette 上 record → M4022 cassette_invalid 且不改写文件 ----
  const badCas156 = w156('cas/bad_existing.jsonl', '{"bad":1}\n');
  const badCasBytesBefore156 = fs.readFileSync(badCas156);
  const hostRecBad156 = w156('cas/host_record_bad.mjs', [
    `import { createHost } from ${JSON.stringify(casModURL156)};`,
    'export default createHost({',
    '  mode: "record",',
    `  cassette: ${JSON.stringify(badCas156)},`,
    '  compute: () => "should-not-be-written",',
    '});',
    '',
  ].join('\n'));
  const recBadRun156 = runMing(['run', prog156, '--host', hostRecBad156]);
  const badCasBytesAfter156 = fs.readFileSync(badCas156);
  check('v156.18:已有非法 cassette({"bad":1}) 上 record 宿主跑 prog.ming:exit 101、stderr 含 M4022 且含 cassette_invalid;该文件字节未被改写(仍恰为 {"bad":1}\\n)',
    recBadRun156.code === 101 && recBadRun156.stderr.includes('M4022') && recBadRun156.stderr.includes('cassette_invalid')
      && badCasBytesBefore156.equals(badCasBytesAfter156)
      && badCasBytesAfter156.toString('utf8') === '{"bad":1}\n',
    JSON.stringify({ code: recBadRun156.code, stderr: recBadRun156.stderr.slice(0, 400), bytes: badCasBytesAfter156.toString('utf8') }));

  // ---- v156.19 模块 API:requestHash 严格三键 / createHost 未知 opts / replay 非法 cassette ----
  let apiExtraErr156 = null;
  let apiMissingErr156 = null;
  let apiHostUnknownErr156 = null;
  let apiHostBadErr156 = null;
  try { casMod156.requestHash({ ...expReq156, extra: 1 }); } catch (e) { apiExtraErr156 = e; }
  try {
    const missingReq156 = { ...expReq156 };
    delete missingReq156.temperature;
    casMod156.requestHash(missingReq156);
  } catch (e) { apiMissingErr156 = e; }
  try { casMod156.createHost({ mode: 'replay', cassette: cas156, bogusOpt: true }); } catch (e) { apiHostUnknownErr156 = e; }
  try { casMod156.createHost({ mode: 'replay', cassette: badCas156 }); } catch (e) { apiHostBadErr156 = e; }
  check('v156.19:模块 API(casMod156):requestHash 多键/缺键均抛 TypeError;createHost 未知 opts(bogusOpt) 抛 TypeError 且点名;createHost({mode:"replay",cassette:非法文件}) 抛错且 message 含 cassette_invalid;正对照 requestHash(expReq156)===reqHash156',
    apiExtraErr156 instanceof TypeError && apiMissingErr156 instanceof TypeError
      && apiHostUnknownErr156 instanceof TypeError && apiHostUnknownErr156.message.includes('bogusOpt')
      && apiHostBadErr156 instanceof Error && apiHostBadErr156.message.includes('cassette_invalid')
      && casMod156.requestHash(expReq156) === reqHash156,
    JSON.stringify({ extra: apiExtraErr156 && apiExtraErr156.message, missing: apiMissingErr156 && apiMissingErr156.message, hostUnknown: apiHostUnknownErr156 && apiHostUnknownErr156.message, hostBad: apiHostBadErr156 && apiHostBadErr156.message }));

  // ---- v156.20 自定义 limits 进 manifest.flags ----
  w156('lim/candidate.ming', cand156);
  wj156('lim/task.json', {
    schema: 'ming-eval-task/1', task_id: 'm_lim', category: 'proof', prompt: 'custom limits flags',
    provenance: 'reference', round: 1,
    limits: { max_steps: 1234567, max_alloc: 200000000, max_ms: 654321 },
    expect: { compile_ok: true, test_pass: true, run_exit: 0, stdout: '30\n' },
  });
  const manLimDir156 = path.join(D156, 'manLim');
  const rLim156 = runEv156(['--task', path.join(D156, 'lim'), '--manifest-dir', manLimDir156, '--json']);
  const jLim156 = j156(rLim156.stdout);
  const manLim156 = fs.existsSync(path.join(manLimDir156, 'm_lim.json')) ? j156(fs.readFileSync(path.join(manLimDir156, 'm_lim.json'), 'utf8')) : null;
  const expFlagsLim156 = ['--max-steps', '1234567', '--max-alloc', '200000000', '--max-ms', '654321'];
  check('v156.20:任务 limits={max_steps:1234567,max_alloc:200000000,max_ms:654321} + 正常候选 --manifest-dir:exit 0、stderr 空;manifest.flags 深度等于 ["--max-steps","1234567","--max-alloc","200000000","--max-ms","654321"];报告 reward.task_success=true',
    rLim156.code === 0 && rLim156.stderr === '' && !!jLim156 && !!manLim156
      && JSON.stringify(manLim156.flags) === JSON.stringify(expFlagsLim156)
      && Array.isArray(manLim156.inputs) && manLim156.inputs.length === 2
      && jLim156.tasks[0] && jLim156.tasks[0].reward && jLim156.tasks[0].reward.task_success === true,
    JSON.stringify({ code: rLim156.code, flags: manLim156 && manLim156.flags, err: rLim156.stderr.slice(0, 160) }));

  // ---- v156.21 写出失败清理 A:--out 已写但 --manifest-dir 为已存在普通文件 → 清理 --out ----
  const outI1_156 = path.join(D156, 'i1_out.json');
  const manBlocker156 = w156('i1_manifest_blocker', 'x');
  const rI1_156 = runEv156(['--task', okDir156, '--out', outI1_156, '--manifest-dir', manBlocker156, '--json']);
  const leftoverI1_156 = fs.readdirSync(D156).filter((n) => n.includes('i1_out'));
  check('v156.21:--out 正常但 --manifest-dir 指向已存在普通文件:exit 1、stderr 单行 "eval: " 无栈(含 manifest)、stdout 空;本次已写 --out 被清理(文件不存在、无临时文件残留);原普通文件内容仍为 "x"',
    strictErr156(rI1_156) && rI1_156.stderr.includes('manifest') && !fs.existsSync(outI1_156)
      && leftoverI1_156.length === 0
      && fs.readFileSync(manBlocker156, 'utf8') === 'x',
    JSON.stringify({ code: rI1_156.code, stderr: rI1_156.stderr.slice(0, 240), out: fs.existsSync(outI1_156), leftover: leftoverI1_156 }));

  // ---- v156.22 写出失败清理 B:--manifest-dir 正常但 --out 父路径为普通文件/不存在 ----
  const manI2_156 = path.join(D156, 'i2_man');
  const outParentBlocker156 = w156('i2_out_parent_blocker', 'x');
  const outI2_156 = path.join(outParentBlocker156, 'r.json');
  const rI2_156 = runEv156(['--task', okDir156, '--out', outI2_156, '--manifest-dir', manI2_156, '--json']);
  const manI3_156 = path.join(D156, 'i3_man');
  const outI3_156 = path.join(D156, 'i3_no_such_dir', 'r.json');
  const rI3_156 = runEv156(['--task', okDir156, '--out', outI3_156, '--manifest-dir', manI3_156, '--json']);
  const manEmptyI2_156 = !fs.existsSync(manI2_156) || fs.readdirSync(manI2_156).length === 0;
  const manEmptyI3_156 = !fs.existsSync(manI3_156) || fs.readdirSync(manI3_156).length === 0;
  check('v156.22:反向 --manifest-dir 正常但 --out 父路径为普通文件/不存在:均 exit 1、stderr 单行 "eval: " 无栈(含无法写入)、stdout 空;--out 不存在、manifest 目录不存在或无文件;原普通文件内容仍为 "x"',
    strictErr156(rI2_156) && rI2_156.stderr.includes('无法写入') && !fs.existsSync(outI2_156) && manEmptyI2_156
      && strictErr156(rI3_156) && rI3_156.stderr.includes('无法写入') && !fs.existsSync(outI3_156) && manEmptyI3_156
      && fs.readFileSync(outParentBlocker156, 'utf8') === 'x',
    JSON.stringify({ parentFile: [rI2_156.code, rI2_156.stderr.slice(0, 200), fs.existsSync(outI2_156), manEmptyI2_156], missingParent: [rI3_156.code, rI3_156.stderr.slice(0, 200), fs.existsSync(outI3_156), manEmptyI3_156] }));

  // ---- v156.23 cassette CLI:重复 --json → exit 1;无参数 === --help ----
  const dupJsonCas156 = runCas156(['check', cas156, '--json', '--json']);
  const noArgsCas156 = runCas156([]);
  const helpCas156 = runCas156(['--help']);
  check('v156.23:llm-cassette CLI check <file> --json --json → exit 1、stdout 空、stderr 单行以 "llm-cassette: " 开头无栈;无参数与 --help 均 exit 0、stderr 空、stdout 非空且逐字节相同',
    dupJsonCas156.code === 1 && dupJsonCas156.stdout === ''
      && dupJsonCas156.stderr.startsWith('llm-cassette: ') && dupJsonCas156.stderr.trim().split('\n').length === 1
      && noArgsCas156.code === 0 && noArgsCas156.stderr === '' && helpCas156.code === 0 && helpCas156.stderr === ''
      && noArgsCas156.stdout.length > 0 && noArgsCas156.stdout === helpCas156.stdout,
    JSON.stringify({ dup: [dupJsonCas156.code, dupJsonCas156.stdout.length, dupJsonCas156.stderr], noArgs: [noArgsCas156.code, noArgsCas156.stdout.length, noArgsCas156.stderr.slice(0, 80)], help: [helpCas156.code, helpCas156.stdout.length, helpCas156.stderr.slice(0, 80)], eq: noArgsCas156.stdout === helpCas156.stdout }));

  try { fs.rmSync(D156, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

