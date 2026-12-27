// ===================== 157. M3:语料库 tests/eval-corpus + --compare 对比报告(docs/eval-protocol.md §6.3/§8)=====================
secBegin('157');
{
  // 覆盖(临时目录 + 只读 tests/eval-corpus + 一次性 CLI 子进程,无端口/无监听 → PAR_GROUPS 组3):
  // v157.1–v157.4 语料套件 ref 报告/summary/task_id 序/类别/proof_vec_sum/manifest;
  // v157.5 语料元数据直接读取;v157.6 README 边界声明;v157.7 多候选 bad 报告;
  // v157.8–v157.9 --compare 报告字节/指标/not_reported/notes/--out/stdout 确定性;
  // v157.10 重名 label#2;v157.11 非法对比输入与混用旗标;
  // v157.12 全 missing_candidate 报告 compare:first_pass_rate "0/6"、repair_rounds_mean/tokens_total/proven=null。
  const EVAL157 = path.join(ROOT, 'scripts', 'eval.mjs');
  const runEv157 = (args, opts = {}) => spawnT(process.execPath, [EVAL157, ...args], { timeout: 300000, ...opts });
  const j157 = (s) => { try { return JSON.parse(s); } catch { return null; } };
  const sha157 = (x) => createHash('sha256').update(x).digest('hex');
  const D157 = fs.mkdtempSync(path.join(TMP, 'eval157-'));
  const w157 = (rel, content) => { const p = path.join(D157, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, content, 'utf8'); return p; };
  const wj157 = (rel, obj) => w157(rel, JSON.stringify(obj, null, 2) + '\n');
  const pkg157 = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const strictErr157 = (r) => r.code === 1 && !r.timedOut && r.stdout === '' && r.stderr.startsWith('eval: ')
    && !/\n\s+at\s/.test(r.stderr) && !r.stderr.includes('Error:') && r.stderr.trim().split('\n').length === 1;
  const ids157 = ['contracts_clamp', 'logic_add_pair', 'proof_vec_sum', 'repair_test_fix', 'text_join_words', 'types_enum_shape'];
  const corpus157 = 'tests/eval-corpus/tasks';

  // ---- v157.1 语料套件 ref 报告 ----
  const refOut157 = path.join(D157, 'ref.json');
  const manDir157 = path.join(D157, 'man');
  const rRef157 = runEv157(['--suite', corpus157, '--out', refOut157, '--manifest-dir', manDir157, '--model-id', 'reference', '--model-revision', 'repo', '--json']);
  const refDoc157 = j157(rRef157.stdout);
  const sumRef157 = { total: 6, compile_ok: 6, test_pass: 6, effect_violations: 0, missing_candidates: 0, skipped_budget: 0, task_success: 6, budget_exhausted: false };
  check('v157.1:语料套件 --suite tests/eval-corpus/tasks --out ref.json --manifest-dir man --model-id reference --model-revision repo --json:exit 0、stderr 空、schema=ming-eval-report/1、tool.version=pkg.version、tasks.length=6、summary 精确 {total:6,compile_ok:6,test_pass:6,effect_violations:0,missing_candidates:0,skipped_budget:0,task_success:6,budget_exhausted:false}、--out 文件===stdout',
    rRef157.code === 0 && rRef157.stderr === '' && !!refDoc157
      && refDoc157.schema === 'ming-eval-report/1'
      && JSON.stringify(refDoc157.tool) === JSON.stringify({ name: 'ming', version: pkg157.version })
      && Array.isArray(refDoc157.tasks) && refDoc157.tasks.length === 6
      && JSON.stringify(refDoc157.summary) === JSON.stringify(sumRef157) && refDoc157.exit_code === 0
      && fs.existsSync(refOut157) && fs.readFileSync(refOut157, 'utf8') === rRef157.stdout,
    JSON.stringify({ code: rRef157.code, err: rRef157.stderr.slice(0, 160), summary: refDoc157 && refDoc157.summary, outEq: fs.existsSync(refOut157) && fs.readFileSync(refOut157, 'utf8') === rRef157.stdout }));

  // ---- v157.2 task_id 排序/类别/每任务状态 ----
  const idsOut157 = refDoc157 && Array.isArray(refDoc157.tasks) ? refDoc157.tasks.map((t) => t.task_id) : [];
  const cats157 = new Set(refDoc157 && Array.isArray(refDoc157.tasks) ? refDoc157.tasks.map((t) => t.category) : []);
  const allOk157 = refDoc157 && Array.isArray(refDoc157.tasks) && refDoc157.tasks.every((t) => t.status === 'ok' && t.effect_violation === false && t.round === 1
    && t.reward && t.reward.task_success === true && t.reward.compile_ok === true && t.check && t.check.exit_code === 0 && t.check.errors === 0 && t.check.warnings === 0
    && t.verdict && t.verdict.schema === 'ming-verdict/1' && t.verdict.exit_code === 0
    && t.test && t.test.exit_code === 0 && t.test.passed >= 1 && t.test.failed === 0
    && t.run && t.run.exit_code === 0 && t.run.panic === null);
  check('v157.2:tasks.map(task_id) 恰为码元序排序的 6 个 id;类别集合覆盖 logic/types/contracts/proof/text/repair;每任务 status=ok、reward.task_success=true、reward.compile_ok=true、round=1 且 check/test/run/verdict 均成功',
    JSON.stringify(idsOut157) === JSON.stringify(ids157)
      && JSON.stringify(idsOut157) === JSON.stringify([...idsOut157].sort())
      && ['logic', 'types', 'contracts', 'proof', 'text', 'repair'].every((c) => cats157.has(c)) && cats157.size === 6
      && allOk157 === true,
    JSON.stringify({ ids: idsOut157, cats: [...cats157], allOk: allOk157, tasks: refDoc157 && refDoc157.tasks.map((t) => [t.task_id, t.status, t.reward]) }));

  // ---- v157.3 proof_vec_sum 证明摘要与 reward.proven_ratio ----
  const pvTask157 = refDoc157 && Array.isArray(refDoc157.tasks) ? refDoc157.tasks.find((t) => t.task_id === 'proof_vec_sum') : null;
  const pvPs157 = pvTask157 && pvTask157.verdict ? pvTask157.verdict.proof_summary : null;
  check('v157.3:proof_vec_sum.verdict.proof_summary.proven>=1、violated=0、collected=true;reward.proven_ratio === `${proven}/${total}`',
    !!pvPs157 && pvPs157.proven >= 1 && pvPs157.total >= 1 && pvPs157.violated === 0 && pvPs157.collected === true
      && pvTask157.reward && pvTask157.reward.proven_ratio === `${pvPs157.proven}/${pvPs157.total}`,
    JSON.stringify({ ps: pvPs157, reward: pvTask157 && pvTask157.reward }));

  // ---- v157.4 manifest 目录 6 个文件 + 每份 inputs/provenance/token_usage ----
  const manFiles157 = fs.existsSync(manDir157) ? fs.readdirSync(manDir157).sort() : [];
  const manRes157 = ids157.map((id) => {
    const p = path.join(manDir157, `${id}.json`);
    const m = fs.existsSync(p) ? j157(fs.readFileSync(p, 'utf8')) : null;
    const rt = refDoc157 && Array.isArray(refDoc157.tasks) ? refDoc157.tasks.find((t) => t.task_id === id) : null;
    return { id, m, rt };
  });
  check('v157.4:man 目录恰有 6 个 <task_id>.json;每份 manifest schema/task_id/model{reference,repo} 正确;inputs[0].path==="tests/eval-corpus/tasks/<id>/task.json"、inputs[1].path==="tests/eval-corpus/tasks/<id>/candidate.ming"、两者 provenance==="reference";token_usage===null;verdict 与报告同 sha256;wall_ms 非负整数',
    JSON.stringify(manFiles157) === JSON.stringify([...ids157].map((id) => `${id}.json`).sort())
      && manRes157.every(({ id, m, rt }) => !!m && !!rt
        && m.schema === 'ming-eval-manifest/1' && m.task_id === id
        && JSON.stringify(m.model) === JSON.stringify({ id: 'reference', revision: 'repo' })
        && Array.isArray(m.inputs) && m.inputs.length === 2
        && m.inputs[0].path === `${corpus157}/${id}/task.json`
        && m.inputs[1].path === `${corpus157}/${id}/candidate.ming`
        && m.inputs[0].provenance === 'reference' && m.inputs[1].provenance === 'reference'
        && m.token_usage === null
        && m.verdict && rt.verdict && m.verdict.sha256 === rt.verdict.sha256
        && Number.isInteger(m.wall_ms) && m.wall_ms >= 0),
    JSON.stringify({ files: manFiles157, bad: manRes157.filter(({ id, m, rt }) => !(m && rt && m.inputs && m.inputs[0] && m.inputs[1] && m.inputs[0].path === `${corpus157}/${id}/task.json` && m.inputs[1].path === `${corpus157}/${id}/candidate.ming` && m.token_usage === null && m.verdict && rt.verdict && m.verdict.sha256 === rt.verdict.sha256)).map(({ id, m }) => [id, m && m.inputs, m && m.token_usage]) }));

  // ---- v157.5 语料元数据直接读取 ----
  const metaRes157 = ids157.map((id) => {
    const tp = path.join(ROOT, 'tests', 'eval-corpus', 'tasks', id, 'task.json');
    const raw = fs.readFileSync(tp, 'utf8');
    const t = JSON.parse(raw);
    const candExists = fs.existsSync(path.join(ROOT, 'tests', 'eval-corpus', 'tasks', id, 'candidate.ming'));
    return { id, t, candExists };
  });
  check('v157.5:直接读 6 个 tasks/<id>/task.json:schema==="ming-eval-task/1"、provenance==="reference"、license==="MITNC-1.0"、task_id===目录名;每目录 candidate.ming 存在',
    metaRes157.every(({ id, t, candExists }) => t.schema === 'ming-eval-task/1' && t.provenance === 'reference' && t.license === 'MITNC-1.0' && t.task_id === id && candExists),
    JSON.stringify(metaRes157.map(({ id, t }) => [id, t.schema, t.provenance, t.license, t.task_id])));

  // ---- v157.6 README 边界声明 ----
  const readmePath157 = path.join(ROOT, 'tests', 'eval-corpus', 'README.md');
  const readme157 = fs.existsSync(readmePath157) ? fs.readFileSync(readmePath157, 'utf8') : '';
  check('v157.6:tests/eval-corpus/README.md 存在且含 MITNC-1.0、reference、非模型生成("不是模型生成")、非排行榜("不是排行榜")',
    readme157.length > 0 && readme157.includes('MITNC-1.0') && readme157.includes('reference')
      && readme157.includes('不是模型生成') && readme157.includes('不是排行榜'),
    JSON.stringify({ len: readme157.length, hasLicense: readme157.includes('MITNC-1.0'), hasRef: readme157.includes('reference'), hasNotModel: readme157.includes('不是模型生成'), hasNotBoard: readme157.includes('不是排行榜') }));

  // ---- v157.7 多候选对比:bad 报告(logic_add_pair 类型错误) ----
  const candDir157 = path.join(D157, 'cand');
  fs.mkdirSync(candDir157, { recursive: true });
  for (const id of ids157) {
    fs.copyFileSync(path.join(ROOT, 'tests', 'eval-corpus', 'tasks', id, 'candidate.ming'), path.join(candDir157, `${id}.ming`));
  }
  fs.writeFileSync(path.join(candDir157, 'logic_add_pair.ming'), 'fn main() with io {\n    let x: i64 = "a";\n    print(str(x));\n}\n', 'utf8');
  const usage157 = wj157('usage157.json', { default: { input: 4, output: 6, tokenizer: 'test-tok', source: 'estimate' } });
  const ref2Out157 = path.join(D157, 'ref2.json');
  const badOut157 = path.join(D157, 'bad.json');
  const rRef2 = runEv157(['--suite', corpus157, '--out', ref2Out157, '--usage-file', usage157, '--json']);
  const rBad = runEv157(['--suite', corpus157, '--candidates', candDir157, '--out', badOut157, '--usage-file', usage157, '--json']);
  const ref2Doc157 = j157(rRef2.stdout);
  const badDoc157 = j157(rBad.stdout);
  const badLogic157 = badDoc157 && Array.isArray(badDoc157.tasks) ? badDoc157.tasks.find((t) => t.task_id === 'logic_add_pair') : null;
  const allTok10_157 = [ref2Doc157, badDoc157].every((d) => d && Array.isArray(d.tasks) && d.tasks.length === 6
    && d.tasks.every((t) => t.token_usage && t.token_usage.total === 10 && t.token_usage.source === 'estimate' && t.token_usage.tokenizer === 'test-tok'));
  check('v157.7:ref2(语料自带候选+usage)与 bad(--candidates 拷 6 个候选,logic_add_pair 覆盖为类型错误):均 exit 0/stderr 空;每任务 token_usage.total=10;bad.summary.task_success=5;logic_add_pair check.exit_code=1、reward.task_success=false、reward.proven_ratio=null、verdict/test/run=null',
    rRef2.code === 0 && rRef2.stderr === '' && rBad.code === 0 && rBad.stderr === '' && !!ref2Doc157 && !!badDoc157 && !!badLogic157
      && fs.readFileSync(ref2Out157, 'utf8') === rRef2.stdout && fs.readFileSync(badOut157, 'utf8') === rBad.stdout
      && ref2Doc157.summary.task_success === 6 && badDoc157.summary.task_success === 5 && badDoc157.summary.compile_ok === 5 && badDoc157.summary.total === 6
      && allTok10_157
      && badLogic157.status === 'ok' && badLogic157.check && badLogic157.check.exit_code === 1 && badLogic157.check.errors === 1 && badLogic157.check.error_codes.includes('M3002')
      && badLogic157.verdict === null && badLogic157.test === null && badLogic157.run === null
      && JSON.stringify(badLogic157.reward) === JSON.stringify({ task_success: false, compile_ok: false, proven_ratio: null }),
    JSON.stringify({ ref2: ref2Doc157 && ref2Doc157.summary, bad: badDoc157 && badDoc157.summary, logic: badLogic157, errRef2: rRef2.stderr.slice(0, 120), errBad: rBad.stderr.slice(0, 120) }));

  // ---- v157.8 --compare 报告结构/指标/notes/not_reported ----
  const cmpOut157 = path.join(D157, 'cmp.json');
  const rCmp157 = runEv157(['--compare', ref2Out157, badOut157, '--out', cmpOut157, '--json']);
  const cmpDoc157 = j157(rCmp157.stdout);
  const labRef157 = path.basename(ref2Out157, '.json');
  const labBad157 = path.basename(badOut157, '.json');
  const expRefMetrics157 = { first_pass_rate: '6/6', task_success: 6, defects_total: 0, repair_rounds_mean: '6/6', tokens_total: 60, proven: '1/1' };
  const expBadMetrics157 = { first_pass_rate: '5/6', task_success: 5, defects_total: 1, repair_rounds_mean: '6/6', tokens_total: 60, proven: '1/1' };
  check('v157.8:--compare ref2.json bad.json --out cmp.json --json:exit 0、stderr 空;键序 schema,reports,not_reported,notes;reports label=basename 去 .json;report_sha256=文件 sha256;tasks_total=6;metrics ref={6/6,6,0,6/6,60,1/1} bad={5/6,5,1,6/6,60,1/1};not_reported=["wall_ms"];notes 长度 2 且含 T1/reference',
    rCmp157.code === 0 && rCmp157.stderr === '' && !!cmpDoc157
      && JSON.stringify(Object.keys(cmpDoc157)) === JSON.stringify(['schema', 'reports', 'not_reported', 'notes'])
      && cmpDoc157.schema === 'ming-eval-compare/1'
      && Array.isArray(cmpDoc157.reports) && cmpDoc157.reports.length === 2
      && cmpDoc157.reports[0].label === labRef157 && cmpDoc157.reports[1].label === labBad157
      && cmpDoc157.reports[0].report_sha256 === sha157(fs.readFileSync(ref2Out157)) && cmpDoc157.reports[1].report_sha256 === sha157(fs.readFileSync(badOut157))
      && cmpDoc157.reports[0].tasks_total === 6 && cmpDoc157.reports[1].tasks_total === 6
      && JSON.stringify(cmpDoc157.reports[0].metrics) === JSON.stringify(expRefMetrics157)
      && JSON.stringify(cmpDoc157.reports[1].metrics) === JSON.stringify(expBadMetrics157)
      && JSON.stringify(cmpDoc157.not_reported) === JSON.stringify(['wall_ms'])
      && Array.isArray(cmpDoc157.notes) && cmpDoc157.notes.length === 2
      && cmpDoc157.notes.some((n) => n.includes('T1')) && cmpDoc157.notes.some((n) => n.includes('reference')),
    JSON.stringify({ code: rCmp157.code, err: rCmp157.stderr.slice(0, 160), doc: cmpDoc157 }));

  // ---- v157.9 cmp.json 字节===stdout + 再跑 compare stdout 相同 ----
  const rCmp157b = runEv157(['--compare', ref2Out157, badOut157, '--json']);
  check('v157.9:cmp.json 文件字节 === 该次 stdout;不带 --out 再跑一次 --compare:exit 0、stderr 空、stdout 逐字节相同',
    rCmp157.code === 0 && fs.existsSync(cmpOut157) && fs.readFileSync(cmpOut157, 'utf8') === rCmp157.stdout
      && rCmp157b.code === 0 && rCmp157b.stderr === '' && rCmp157b.stdout === rCmp157.stdout,
    JSON.stringify({ exists: fs.existsSync(cmpOut157), eqOut: fs.existsSync(cmpOut157) && fs.readFileSync(cmpOut157, 'utf8') === rCmp157.stdout, eqRun: rCmp157b.stdout === rCmp157.stdout, codeB: rCmp157b.code }));

  // ---- v157.10 重名 label#2 ----
  const rDupCmp157 = runEv157(['--compare', ref2Out157, ref2Out157, '--json']);
  const dupCmpDoc157 = j157(rDupCmp157.stdout);
  check('v157.10:--compare ref2.json ref2.json --json:exit 0、labels=[ref2, ref2#2](第二个 label = <label>#2)、两份 report_sha256 相同且 metrics 相同',
    rDupCmp157.code === 0 && rDupCmp157.stderr === '' && !!dupCmpDoc157
      && dupCmpDoc157.reports.length === 2
      && dupCmpDoc157.reports[0].label === labRef157 && dupCmpDoc157.reports[1].label === `${labRef157}#2`
      && dupCmpDoc157.reports[0].report_sha256 === dupCmpDoc157.reports[1].report_sha256
      && JSON.stringify(dupCmpDoc157.reports[0].metrics) === JSON.stringify(dupCmpDoc157.reports[1].metrics),
    JSON.stringify({ code: rDupCmp157.code, labels: dupCmpDoc157 && dupCmpDoc157.reports.map((x) => x.label), err: rDupCmp157.stderr.slice(0, 160) }));

  // ---- v157.11 非法对比输入 + --compare 与 --task 混用 ----
  const nonReport157 = wj157('nonreport.json', {});
  const cmpBad1Out157 = path.join(D157, 'cmp-bad1.json');
  const rCmpBad1 = runEv157(['--compare', nonReport157, '--out', cmpBad1Out157, '--json']);
  const cmpBad2Out157 = path.join(D157, 'cmp-bad2.json');
  const rCmpBad2 = runEv157(['--compare', path.join(D157, 'no-such-report.json'), '--out', cmpBad2Out157, '--json']);
  const cmpBad3Out157 = path.join(D157, 'cmp-bad3.json');
  const rCmpBad3 = runEv157(['--compare', ref2Out157, '--task', 'tests/eval-corpus/tasks/logic_add_pair', '--out', cmpBad3Out157, '--json']);
  check('v157.11:--compare 非报告 JSON({})/不存在的文件 → exit 1、stderr 单行 "eval: " 无栈、stdout 空、不写 --out;--compare 与 --task 同用 → exit 1、stderr "eval: " 无栈、不写 --out',
    strictErr157(rCmpBad1) && !fs.existsSync(cmpBad1Out157)
      && strictErr157(rCmpBad2) && !fs.existsSync(cmpBad2Out157)
      && strictErr157(rCmpBad3) && rCmpBad3.stderr.includes('互斥') && !fs.existsSync(cmpBad3Out157),
    JSON.stringify({ nonReport: [rCmpBad1.code, rCmpBad1.stderr, fs.existsSync(cmpBad1Out157)], missing: [rCmpBad2.code, rCmpBad2.stderr, fs.existsSync(cmpBad2Out157)], mixed: [rCmpBad3.code, rCmpBad3.stderr, fs.existsSync(cmpBad3Out157)] }));

  // ---- v157.12 全 missing_candidate 报告 compare:0/6 + null 指标 ----
  const emptyCand157 = path.join(D157, 'empty-cand');
  fs.mkdirSync(emptyCand157, { recursive: true });
  const missOut157 = path.join(D157, 'allmiss.json');
  const rMiss157 = runEv157(['--suite', corpus157, '--candidates', emptyCand157, '--out', missOut157, '--json']);
  const missDoc157 = j157(rMiss157.stdout);
  const sumMiss157 = { total: 6, compile_ok: 0, test_pass: 0, effect_violations: 0, missing_candidates: 6, skipped_budget: 0, task_success: 0, budget_exhausted: false };
  const rMissCmp157 = runEv157(['--compare', missOut157, '--json']);
  const missCmpDoc157 = j157(rMissCmp157.stdout);
  const missCmpRep157 = missCmpDoc157 && Array.isArray(missCmpDoc157.reports) ? missCmpDoc157.reports[0] : null;
  const expMissMetrics157 = { first_pass_rate: '0/6', task_success: 0, defects_total: 0, repair_rounds_mean: null, tokens_total: null, proven: null };
  check('v157.12:语料 --suite + 空 --candidates 目录 → 6 任务全 missing_candidate、summary 精确(compile_ok/test_pass/task_success=0,missing_candidates=6);--compare 该报告 → tasks_total=6、metrics 精确 {first_pass_rate:"0/6",task_success:0,defects_total:0,repair_rounds_mean:null,tokens_total:null,proven:null}',
    rMiss157.code === 0 && rMiss157.stderr === '' && !!missDoc157
      && Array.isArray(missDoc157.tasks) && missDoc157.tasks.length === 6
      && missDoc157.tasks.every((t) => t.status === 'missing_candidate' && t.reward === null && t.verdict === null && t.test === null && t.run === null && t.check === null)
      && JSON.stringify(missDoc157.summary) === JSON.stringify(sumMiss157)
      && fs.existsSync(missOut157) && fs.readFileSync(missOut157, 'utf8') === rMiss157.stdout
      && rMissCmp157.code === 0 && rMissCmp157.stderr === '' && !!missCmpRep157
      && missCmpRep157.tasks_total === 6
      && JSON.stringify(missCmpRep157.metrics) === JSON.stringify(expMissMetrics157),
    JSON.stringify({ miss: [rMiss157.code, missDoc157 && missDoc157.summary, rMiss157.stderr.slice(0, 160)], cmp: [rMissCmp157.code, missCmpRep157 && missCmpRep157.metrics, rMissCmp157.stderr.slice(0, 160)] }));

  try { fs.rmSync(D157, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

