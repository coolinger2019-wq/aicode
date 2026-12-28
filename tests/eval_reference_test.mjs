// tests/eval_reference_test.mjs — P3-C 参考评测报告独立测试（零第三方依赖、离线、无外部 LLM）。
// 用法: node tests/eval_reference_test.mjs → 打印 ✓/✗ 与「Eval 参考测试: N 通过, M 失败」，exit 0/1。
//
// 覆盖:
//   - --help exit 0 与用法；未知/重复/缺值旗标/位置参数清晰报错
//   - --out 父目录缺失/目标是目录清晰报错且不落盘
//   - 缺失/非目录/空套件、坏 JSON task.json、缺候选、参考任务集不符均 exit 1 且不写报告
//   - 已提交 docs/eval-reference-report.json：ming-eval-report/1、6 任务 task_success、
//     summary/逐任务参考指标、proof_vec_sum proven 1/1、tool.version=package.json
//   - 工件不含 wall_ms/绝对路径/临时目录/prompt/title/凭据；token_usage 全 null
//   - 生成器运行两次报告逐字节相同（sha256 一致）并与已提交工件逐字节相同；
//     --json stdout 与 --out 文件相同；人读 stdout 为固定确定性单行；
//     失败详情打印快照重生提示命令
//   - 不同 checkout 路径回归：把 scripts/bin/src/语料复制到临时路径（不同 ROOT/cwd）重跑生成器，
//     报告逐字节/sha256 与已提交工件完全相同（防 verdict 绝对路径回归）
//   - 临时夹具/报告均在系统临时目录，用后清理；不写仓库文件。
//
// 诚实边界: 参考报告只用语料自带参考候选（非模型生成）；本测试不调用外部模型/网络。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GEN = path.join(ROOT, 'scripts', 'eval-reference.mjs');
const ARTIFACT = path.join(ROOT, 'docs', 'eval-reference-report.json');
const DEFAULT_SUITE = path.join(ROOT, 'tests', 'eval-corpus', 'tasks');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ming-eval-ref-test-')));

const EXPECTED_IDS = [
  'contracts_clamp',
  'logic_add_pair',
  'proof_vec_sum',
  'repair_test_fix',
  'text_join_words',
  'types_enum_shape',
];
const EXPECTED_TEST_PASSED = {
  contracts_clamp: 1,
  logic_add_pair: 2,
  proof_vec_sum: 1,
  repair_test_fix: 2,
  text_join_words: 2,
  types_enum_shape: 2,
};
const EXPECTED_PROVEN_RATIO = {
  contracts_clamp: '0/0',
  logic_add_pair: '0/0',
  proof_vec_sum: '1/1',
  repair_test_fix: '0/0',
  text_join_words: '0/0',
  types_enum_shape: '0/0',
};
const EXPECTED_SUMMARY = {
  total: 6,
  compile_ok: 6,
  test_pass: 6,
  effect_violations: 0,
  missing_candidates: 0,
  skipped_budget: 0,
  task_success: 6,
  budget_exhausted: false,
};
const REPORT_KEYS = ['schema', 'tool', 'tasks', 'summary', 'exit_code'];
const TASK_KEYS = [
  'task_id', 'category', 'round', 'candidate_sha256', 'status', 'effect_violation',
  'check', 'verdict', 'test', 'run', 'token_usage', 'reward',
];
const HEX64_RE = /^[0-9a-f]{64}$/;
const REFRESH_HINT = '若版本/语料/相关工具行为已变化，请重生快照并同步文档/常量: node scripts/eval-reference.mjs --out docs/eval-reference-report.json';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, detail = '') {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    const d = detail ? ` — ${String(detail).replace(/\s+/g, ' ').slice(0, 400)}` : '';
    failures.push(name + d);
    console.log(`  ✗ ${name}${d}`);
  }
}

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function runGen(args) {
  return spawnSync(process.execPath, [GEN, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 300000,
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
}

function copySuite(dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const name of fs.readdirSync(DEFAULT_SUITE, { withFileTypes: true })) {
    if (!name.isDirectory()) continue;
    const srcTask = path.join(DEFAULT_SUITE, name.name);
    if (!fs.existsSync(path.join(srcTask, 'task.json'))) continue;
    fs.cpSync(srcTask, path.join(dest, name.name), { recursive: true });
  }
}

function sameKeys(obj, keys) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const actual = Object.keys(obj);
  return actual.length === keys.length && actual.every((k, i) => k === keys[i]);
}

let artifactText = '';
let artifactBuf = null;
let artifactSha = '';

try {
  console.log('[1] --help 与 CLI 用法错误');
  {
    const h = runGen(['--help']);
    check('--help exit 0', h.status === 0, `status=${h.status} stderr=${h.stderr}`);
    check('--help 列出用法/选项/边界', h.status === 0
      && h.stdout.includes('eval-reference')
      && h.stdout.includes('--out')
      && h.stdout.includes('--json')
      && h.stdout.includes('--help')
      && h.stdout.includes('docs/eval-reference.md'), h.stdout.slice(0, 120));
    check('--help 不写 stderr', String(h.stderr || '') === '', h.stderr);

    const r1 = runGen(['--bogus']);
    check('未知旗标 exit 1 + 具名错误', r1.status === 1
      && /^eval-reference: .*未知旗标 --bogus/.test(String(r1.stderr)) && String(r1.stdout) === '',
      `status=${r1.status} stderr=${r1.stderr}`);

    const r2 = runGen(['--out']);
    check('--out 缺值 exit 1', r2.status === 1 && /需要一个值/.test(String(r2.stderr)),
      `status=${r2.status} stderr=${r2.stderr}`);

    const r3 = runGen(['--json', '--json']);
    check('重复旗标 exit 1', r3.status === 1 && /重复旗标 --json/.test(String(r3.stderr)),
      `status=${r3.status} stderr=${r3.stderr}`);

    const r4 = runGen(['positional']);
    check('位置参数 exit 1', r4.status === 1 && /未知参数 "positional"/.test(String(r4.stderr)),
      `status=${r4.status} stderr=${r4.stderr}`);

    const r5 = runGen(['--suite']);
    check('--suite 缺值 exit 1', r5.status === 1 && /需要一个值/.test(String(r5.stderr)),
      `status=${r5.status} stderr=${r5.stderr}`);
  }

  console.log('[2] --out 预检（不落半成品）');
  {
    const missingParent = path.join(TMP, 'no-such-parent', 'report.json');
    const r1 = runGen(['--out', missingParent]);
    check('--out 父目录缺失 exit 1 且不建目录', r1.status === 1
      && /^eval-reference: .*父目录不可用/.test(String(r1.stderr))
      && !fs.existsSync(path.dirname(missingParent)),
      `status=${r1.status} stderr=${r1.stderr}`);

    const r2 = runGen(['--out', TMP]);
    check('--out 目标是目录 exit 1', r2.status === 1
      && /^eval-reference: .*目标是目录/.test(String(r2.stderr)),
      `status=${r2.status} stderr=${r2.stderr}`);
  }

  console.log('[3] 语料缺失/损坏/任务集不符负例');
  {
    const missingSuite = path.join(TMP, 'missing-suite');
    const r1 = runGen(['--suite', missingSuite]);
    check('套件目录缺失 exit 1 具名', r1.status === 1
      && /^eval-reference: .*套件目录不存在/.test(String(r1.stderr)),
      `status=${r1.status} stderr=${r1.stderr}`);

    const notDir = path.join(TMP, 'not-a-dir.txt');
    fs.writeFileSync(notDir, 'x');
    const r2 = runGen(['--suite', notDir]);
    check('套件路径非目录 exit 1 具名', r2.status === 1
      && /^eval-reference: .*套件路径不是目录/.test(String(r2.stderr)),
      `status=${r2.status} stderr=${r2.stderr}`);

    const emptySuite = path.join(TMP, 'empty-suite');
    fs.mkdirSync(emptySuite);
    const r3 = runGen(['--suite', emptySuite]);
    check('空套件 exit 1 具名', r3.status === 1
      && /^eval-reference: .*套件中未发现任务/.test(String(r3.stderr)),
      `status=${r3.status} stderr=${r3.stderr}`);

    const corruptSuite = path.join(TMP, 'corrupt-suite');
    copySuite(corruptSuite);
    fs.writeFileSync(path.join(corruptSuite, 'contracts_clamp', 'task.json'), '{');
    const corruptOut = path.join(TMP, 'corrupt-report.json');
    const r4 = runGen(['--suite', corruptSuite, '--out', corruptOut]);
    check('坏 JSON task.json exit 1 具名且不写报告', r4.status === 1
      && /^eval-reference: .*任务清单 JSON 非法/.test(String(r4.stderr))
      && /contracts_clamp/.test(String(r4.stderr))
      && !fs.existsSync(corruptOut),
      `status=${r4.status} stderr=${r4.stderr} out=${fs.existsSync(corruptOut)}`);

    const badSchemaSuite = path.join(TMP, 'bad-schema-suite');
    copySuite(badSchemaSuite);
    const badTaskPath = path.join(badSchemaSuite, 'logic_add_pair', 'task.json');
    const badTask = JSON.parse(fs.readFileSync(badTaskPath, 'utf8'));
    badTask.schema = 'ming-eval-task/999';
    fs.writeFileSync(badTaskPath, JSON.stringify(badTask, null, 2) + '\n');
    const r5 = runGen(['--suite', badSchemaSuite]);
    check('错 schema task.json exit 1 具名', r5.status === 1
      && /^eval-reference: .*schema 必须为 "ming-eval-task\/1"/.test(String(r5.stderr)),
      `status=${r5.status} stderr=${r5.stderr}`);

    const missingCandSuite = path.join(TMP, 'missing-candidate-suite');
    copySuite(missingCandSuite);
    fs.rmSync(path.join(missingCandSuite, 'logic_add_pair', 'candidate.ming'));
    const missingCandOut = path.join(TMP, 'missing-candidate-report.json');
    const r6 = runGen(['--suite', missingCandSuite, '--out', missingCandOut]);
    check('候选文件缺失 exit 1 具名且不写报告', r6.status === 1
      && /^eval-reference: .*候选文件不存在/.test(String(r6.stderr))
      && /logic_add_pair/.test(String(r6.stderr))
      && !fs.existsSync(missingCandOut),
      `status=${r6.status} stderr=${r6.stderr} out=${fs.existsSync(missingCandOut)}`);

    const partialSuite = path.join(TMP, 'partial-suite');
    fs.mkdirSync(partialSuite);
    fs.cpSync(path.join(DEFAULT_SUITE, 'logic_add_pair'), path.join(partialSuite, 'logic_add_pair'), { recursive: true });
    const partialOut = path.join(TMP, 'partial-report.json');
    const r7 = runGen(['--suite', partialSuite, '--out', partialOut]);
    check('参考任务集不符 exit 1 具名且不写报告', r7.status === 1
      && /^eval-reference: .*参考语料任务集不符/.test(String(r7.stderr))
      && /缺少/.test(String(r7.stderr))
      && !fs.existsSync(partialOut),
      `status=${r7.status} stderr=${r7.stderr} out=${fs.existsSync(partialOut)}`);
  }

  console.log('[4] 已提交参考工件结构与指标');
  {
    check('工件 docs/eval-reference-report.json 存在且非空', fs.existsSync(ARTIFACT)
      && fs.statSync(ARTIFACT).isFile() && fs.statSync(ARTIFACT).size > 0, ARTIFACT);
    artifactBuf = fs.readFileSync(ARTIFACT);
    artifactText = artifactBuf.toString('utf8');
    artifactSha = sha256(artifactBuf);
    check('工件 UTF-8 LF、无 BOM、单尾换行', artifactText.endsWith('\n')
      && !artifactText.includes('\r')
      && artifactBuf[0] === 0x7b && artifactBuf[artifactBuf.length - 1] === 0x0a
      && artifactText.slice(-2) === '}\n' && artifactText.lastIndexOf('}\n') === artifactText.length - 2,
      `len=${artifactBuf.length}`);

    let report = null;
    try { report = JSON.parse(artifactText); } catch { report = null; }
    check('工件是合法 JSON', report !== null && typeof report === 'object');
    check('顶层键序固定 schema/tool/tasks/summary/exit_code', sameKeys(report, REPORT_KEYS),
      report ? Object.keys(report).join(',') : 'null');
    check('schema = ming-eval-report/1', report?.schema === 'ming-eval-report/1', report?.schema);
    check('tool = {name:"ming",version:package.json}', sameKeys(report?.tool, ['name', 'version'])
      && report.tool.name === 'ming' && report.tool.version === pkg.version,
      JSON.stringify(report?.tool));
    check('exit_code = 0', report?.exit_code === 0, String(report?.exit_code));
    check('summary 字段/值匹配参考期望', sameKeys(report?.summary, Object.keys(EXPECTED_SUMMARY))
      && Object.entries(EXPECTED_SUMMARY).every(([k, v]) => report.summary[k] === v),
      JSON.stringify(report?.summary));

    const tasks = Array.isArray(report?.tasks) ? report.tasks : [];
    check('tasks 数量 = 6', tasks.length === 6, String(tasks.length));
    check('task_id 序 = 固定 6 参考任务', tasks.map((t) => t.task_id).join(',') === EXPECTED_IDS.join(','),
      tasks.map((t) => t.task_id).join(','));

    let allShape = tasks.length === 6;
    let allKeys = true;
    let allOk = true;
    let allProof = true;
    let allMetrics = true;
    const detailProblems = [];
    for (const t of tasks) {
      if (!sameKeys(t, TASK_KEYS)) { allKeys = false; detailProblems.push(`${t?.task_id}: keys`); }
      const checkObj = t.check;
      const v = t.verdict;
      const testObj = t.test;
      const runObj = t.run;
      const reward = t.reward;
      const shapeOk = t.status === 'ok' && t.effect_violation === false && t.round === 1
        && typeof t.candidate_sha256 === 'string' && HEX64_RE.test(t.candidate_sha256)
        && checkObj && checkObj.exit_code === 0 && checkObj.errors === 0 && checkObj.warnings === 0
        && Array.isArray(checkObj.error_codes) && checkObj.error_codes.length === 0
        && v && v.schema === 'ming-verdict/1' && v.exit_code === 0
        && typeof v.sha256 === 'string' && HEX64_RE.test(v.sha256)
        && v.summary && v.summary.errors === 0 && v.summary.diagnostics === 0
        && testObj && testObj.exit_code === 0 && testObj.failed === 0
        && runObj && runObj.exit_code === 0 && runObj.panic === null
        && t.token_usage === null && reward && reward.task_success === true && reward.compile_ok === true;
      if (!shapeOk) { allShape = false; detailProblems.push(`${t?.task_id}: shape`); }
      if (reward?.task_success !== true) { allOk = false; detailProblems.push(`${t?.task_id}: reward`); }
      const ps = v?.proof_summary;
      const proofOk = ps && ps.violated === 0 && ps.unproven === 0 && ps.unknown === 0 && ps.collected === true
        && (t.task_id === 'proof_vec_sum'
          ? (ps.total === 1 && ps.proven === 1 && ps.functions === 1)
          : (ps.total === 0 && ps.proven === 0));
      if (!proofOk) { allProof = false; detailProblems.push(`${t?.task_id}: proof`); }
      const metricsOk = reward?.proven_ratio === EXPECTED_PROVEN_RATIO[t.task_id]
        && testObj?.passed === EXPECTED_TEST_PASSED[t.task_id];
      if (!metricsOk) { allMetrics = false; detailProblems.push(`${t?.task_id}: metrics`); }
    }
    check('任务键序固定', allKeys, detailProblems.join('; '));
    check('6 任务全部 status ok/无效果违规/check 0 错/test 全过/run exit 0 无 panic/token null/reward true',
      allShape, detailProblems.join('; '));
    check('全部 reward.task_success=true', allOk, detailProblems.join('; '));
    check('proof_summary：proof_vec_sum 1/1，其余 total=0', allProof, detailProblems.join('; '));
    check('逐任务 test passed 与 proven_ratio 匹配参考指标', allMetrics, detailProblems.join('; '));

    check('工件无 wall_ms 字段', !("wall_ms" in (report ?? {})) && !/"wall_ms"\s*:/.test(artifactText));
    check('工件无 prompt/title 字段', !/"prompt"\s*:/.test(artifactText) && !/"title"\s*:/.test(artifactText));
    check('工件 token_usage 全为 null（6 处）', (artifactText.match(/"token_usage": null/g) || []).length === 6);
    check('工件无仓库/临时绝对路径与盘符', !artifactText.includes(ROOT)
      && !artifactText.includes(ROOT.replace(/\\/g, '/'))
      && !artifactText.includes(TMP)
      && !artifactText.includes(os.tmpdir())
      && !/[A-Za-z]:[\\/]/.test(artifactText),
      `root=${ROOT}`);
    check('工件不含常见凭据字段名', !/(api[_-]?key|secret|password|authorization|bearer)/i.test(artifactText));
  }

  console.log('[5] 生成器确定性 + 与已提交工件逐字节一致');
  {
    const out1 = path.join(TMP, 'gen1.json');
    const r1 = runGen(['--out', out1, '--json']);
    check('生成器运行 #1 --out+--json exit 0 无 stderr', r1.status === 0
      && String(r1.stderr || '') === '' && fs.existsSync(out1),
      `status=${r1.status} stderr=${r1.stderr}`);
    const b1 = fs.existsSync(out1) ? fs.readFileSync(out1) : Buffer.alloc(0);
    const sha1 = sha256(b1);
    check('运行 #1 --out 与已提交工件逐字节相同', b1.equals(artifactBuf)
      && sha1 === artifactSha && sha256(String(r1.stdout || '')) === artifactSha,
      `out=${sha1} artifact=${artifactSha}；${REFRESH_HINT}`);
    check('运行 #1 --json stdout 即完整报告（LF、尾换行、无 CR）', String(r1.stdout || '') === artifactText
      && String(r1.stdout || '').endsWith('\n') && !String(r1.stdout || '').includes('\r'));

    const out2 = path.join(TMP, 'gen2.json');
    const r2 = runGen(['--out', out2]);
    const human = String(r2.stdout || '');
    const m = /^eval-reference: ok report_sha256=([0-9a-f]{64}) task_success=6\/6\n$/.exec(human);
    check('生成器运行 #2 人读输出 exit 0 + 确定性单行', r2.status === 0
      && String(r2.stderr || '') === '' && m !== null,
      `status=${r2.status} stdout=${JSON.stringify(human)} stderr=${r2.stderr}`);
    check('运行 #2 人读 sha256 = 已提交工件 sha256', m !== null && m[1] === artifactSha,
      m ? `${m[1]} vs ${artifactSha}` : 'no match');
    const b2 = fs.existsSync(out2) ? fs.readFileSync(out2) : Buffer.alloc(0);
    check('两次运行报告逐字节相同且文件 sha256 相同', b1.equals(b2) && sha256(b2) === sha1 && b2.equals(artifactBuf),
      `sha1=${sha1} sha2=${sha256(b2)} ${artifactSha}；${REFRESH_HINT}`);
  }

  console.log('[6] 不同 checkout 路径复现（防 verdict 绝对路径回归）');
  {
    const copyRoot = path.join(TMP, 'other-checkout-path', 'repo-copy');
    fs.mkdirSync(path.join(copyRoot, 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(copyRoot, 'tests', 'eval-corpus'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(copyRoot, 'package.json'));
    fs.cpSync(path.join(ROOT, 'bin'), path.join(copyRoot, 'bin'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'src'), path.join(copyRoot, 'src'), { recursive: true });
    for (const f of ['eval.mjs', 'eval-reference.mjs']) {
      fs.copyFileSync(path.join(ROOT, 'scripts', f), path.join(copyRoot, 'scripts', f));
    }
    fs.cpSync(path.join(ROOT, 'tests', 'eval-corpus', 'tasks'), path.join(copyRoot, 'tests', 'eval-corpus', 'tasks'), { recursive: true });
    const resolvedRoot = path.resolve(ROOT);
    const resolvedCopy = path.resolve(copyRoot);
    check('临时副本路径与仓库 ROOT 不同（真正不同 checkout 路径）',
      resolvedCopy !== resolvedRoot && !resolvedCopy.startsWith(resolvedRoot + path.sep),
      `root=${resolvedRoot} copy=${resolvedCopy}`);

    const rCopy = spawnSync(process.execPath, [path.join(copyRoot, 'scripts', 'eval-reference.mjs'), '--json'], {
      cwd: copyRoot,
      encoding: 'utf8',
      timeout: 300000,
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
    const copyOut = String(rCopy.stdout || '');
    check('不同路径副本运行生成器 exit 0/无 stderr/报告非空', rCopy.status === 0
      && String(rCopy.stderr || '') === '' && copyOut.length > 0,
      `status=${rCopy.status} stderr=${rCopy.stderr} len=${copyOut.length}`);
    check('不同路径副本生成的报告与已提交工件逐字节/sha256 相同（verdict 无 checkout 绝对路径依赖）',
      copyOut === artifactText && sha256(copyOut) === artifactSha && sha256(copyOut) === sha256(artifactBuf),
      `copySha=${sha256(copyOut)} artifactSha=${artifactSha} len=${copyOut.length}；${REFRESH_HINT}`);
    check('不同路径副本输出不含仓库/副本绝对路径',
      !copyOut.includes(resolvedRoot) && !copyOut.includes(resolvedRoot.replace(/\\/g, '/'))
        && !copyOut.includes(resolvedCopy) && !copyOut.includes(resolvedCopy.replace(/\\/g, '/'))
        && !copyOut.includes(TMP),
      `root=${resolvedRoot} copy=${resolvedCopy}`);
  }
} catch (e) {
  failed++;
  const msg = `未捕获异常: ${e?.stack ?? e?.message ?? String(e)}`;
  failures.push(msg);
  console.error(`  ✗ ${msg}`);
} finally {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* 忽略清理失败 */ }
}

console.log(`\nEval 参考测试: ${passed} 通过, ${failed} 失败`);
if (failed > 0) {
  for (const f of failures) console.log(`  - ${f}`);
  process.exitCode = 1;
}
