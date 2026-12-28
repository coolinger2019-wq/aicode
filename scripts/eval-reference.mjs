#!/usr/bin/env node
// scripts/eval-reference.mjs — Ming 参考评测报告生成器（P3-C，零第三方依赖，离线）。
//
// 用途：对 tests/eval-corpus/tasks 的 6 个参考任务调用既有评测入口 scripts/eval.mjs 两次，
// 断言两次报告字节完全相同，校验 ming-eval-report/1 结构与参考期望（6/6 task_success），
// 再按需原子写出或打印该确定性报告（docs/eval-reference-report.json 的生成命令）。
//
// 协议：docs/eval-protocol.md §4（ming-eval-report/1 确定性报告）；
//       说明与边界：docs/eval-reference.md。
//
// 诚实边界：
//   - 仅语料内参考候选自检（provenance: reference），不是外部模型/agent 评测，不构成排行榜；
//   - 不调用外部 LLM/网络，不读凭据，不内置 tokenizer；候选与 usage 均由语料/外部提供；
//   - 报告不含 wall_ms/时间戳/绝对路径（manifest 才有 wall_ms，本脚本不写 manifest）；
//   - 报告内嵌 tool.version 与候选/裁决哈希：版本、语料或工具行为变化后须重新生成快照。

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EVAL_SCRIPT = path.join(ROOT, 'scripts', 'eval.mjs');
const DEFAULT_SUITE = 'tests/eval-corpus/tasks';
const REPORT_SCHEMA = 'ming-eval-report/1';
const TASK_SCHEMA = 'ming-eval-task/1';
const MAX_BUFFER = 64 * 1024 * 1024;
const EVAL_TIMEOUT_MS = 20 * 60 * 1000;

// 参考语料（tests/eval-corpus/tasks）的固定 6 个任务（按 task_id 字节序）。
const EXPECTED_TASK_IDS = [
  'contracts_clamp',
  'logic_add_pair',
  'proof_vec_sum',
  'repair_test_fix',
  'text_join_words',
  'types_enum_shape',
];
const EXPECTED_TASK_SET = new Set(EXPECTED_TASK_IDS);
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
// 与 tests/eval-corpus/README.md 的参考期望一致：仅 proof_vec_sum 有 1 条已证 QF_LIA 边界义务。
const EXPECTED_PROVEN_RATIO = {
  contracts_clamp: '0/0',
  logic_add_pair: '0/0',
  proof_vec_sum: '1/1',
  repair_test_fix: '0/0',
  text_join_words: '0/0',
  types_enum_shape: '0/0',
};
const REPORT_KEYS = ['schema', 'tool', 'tasks', 'summary', 'exit_code'];
const TASK_KEYS = [
  'task_id', 'category', 'round', 'candidate_sha256', 'status', 'effect_violation',
  'check', 'verdict', 'test', 'run', 'token_usage', 'reward',
];
const HEX64_RE = /^[0-9a-f]{64}$/;

const HELP = `eval-reference — Ming 参考评测报告生成器（P3-C；零依赖/离线/确定性）

用法:
  node scripts/eval-reference.mjs [--out <report.json>] [--json] [--suite <dir>] [--help]

说明:
  对参考语料（默认 tests/eval-corpus/tasks 的 6 个任务）调用 scripts/eval.mjs 两次，
  断言两次报告字节完全相同、schema 为 ming-eval-report/1、参考期望 6/6 task_success，
  再按需原子写出或打印报告。语料候选是仓库原创参考实现，不调用外部 LLM/模型。

选项:
  --out <path>     原子写报告（内容与 eval.mjs --json 输出逐字节相同；父目录须存在）
  --json           stdout 输出报告 JSON（2 空格缩进 + 换行；与 --out 内容逐字节相同）
  --suite <dir>    套件目录（默认 tests/eval-corpus/tasks；参考任务集必须完整）
  --help           显示本帮助并退出 0

退出码:
  0 = 参考报告已生成并校验通过
  1 = 用法错误、套件/任务/候选缺失或损坏、eval.mjs 失败、两次运行不一致、
      参考期望不符、写出失败

边界:
  仅参考语料自检（corpus reference solutions），不是外部模型/agent 评测、不是排行榜；
  真实外部 agent 运行 playbook 见 docs/eval-protocol.md §11 与 docs/eval-reference.md。`;

let tmpSeq = 0;

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function sha256hex(data) {
  const h = crypto.createHash('sha256');
  if (typeof data === 'string') h.update(data, 'utf8');
  else h.update(data);
  return h.digest('hex');
}

function isRegularFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function atomicWriteAbs(absPath, content) {
  const dir = path.dirname(absPath);
  const base = path.basename(absPath);
  const data = Buffer.from(content, 'utf8');
  let tmpPath = null;
  let fd = null;
  try {
    for (let attempt = 0; attempt < 100; attempt++) {
      tmpPath = path.join(dir, `.${base}.${process.pid}.${++tmpSeq}.tmp`);
      try {
        fd = fs.openSync(tmpPath, 'wx');
        break;
      } catch (e) {
        if (e && e.code === 'EEXIST') {
          tmpPath = null;
          continue;
        }
        throw e;
      }
    }
    if (fd === null) throw new Error('无法创建临时文件');
    let off = 0;
    while (off < data.length) {
      off += fs.writeSync(fd, data, off, data.length - off);
    }
    try { fs.fsyncSync(fd); } catch { /* 某些文件系统不支持 fsync */ }
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, absPath);
    tmpPath = null;
  } catch (e) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* 忽略清理失败 */ }
    }
    if (tmpPath !== null) {
      try { fs.unlinkSync(tmpPath); } catch { /* 忽略清理失败 */ }
    }
    throw new Error(`无法写入 "${absPath}": ${e?.message ?? String(e)}`);
  }
}

function precheckOutPath(outPath) {
  const abs = path.resolve(process.cwd(), outPath);
  const dir = path.dirname(abs);
  let dstDir;
  try {
    dstDir = fs.statSync(dir);
  } catch (e) {
    throw new Error(`无法写入 "${outPath}": 父目录不可用 (${e?.code ?? e?.message ?? e})`);
  }
  if (!dstDir.isDirectory()) throw new Error(`无法写入 "${outPath}": 父路径不是目录`);
  let target = null;
  try {
    target = fs.statSync(abs);
  } catch (e) {
    if (!e || e.code !== 'ENOENT') {
      throw new Error(`无法写入 "${outPath}": ${e?.message ?? String(e)}`);
    }
  }
  if (target !== null && target.isDirectory()) {
    throw new Error(`无法写入 "${outPath}": 目标是目录`);
  }
  return abs;
}

function parseCli(argv) {
  const opts = { out: null, suite: null, json: false, help: false };
  const seen = new Set();
  const fail = (msg) => ({ error: msg });
  let i = 0;
  while (i < argv.length) {
    const a = argv[i];
    if (typeof a !== 'string' || !a.startsWith('--')) {
      return fail(`未知参数 "${a}"`);
    }
    if (seen.has(a)) return fail(`重复旗标 ${a}`);
    seen.add(a);
    if (a === '--json') {
      opts.json = true;
      i += 1;
      continue;
    }
    if (a === '--help') {
      opts.help = true;
      i += 1;
      continue;
    }
    if (a === '--out' || a === '--suite') {
      const val = argv[i + 1];
      if (val === undefined || val === '' || val.startsWith('--')) {
        return fail(`${a} 需要一个值`);
      }
      opts[a === '--out' ? 'out' : 'suite'] = val;
      i += 2;
      continue;
    }
    return fail(`未知旗标 ${a}`);
  }
  return { opts };
}

function readPackageVersion() {
  const pkgPath = path.join(ROOT, 'package.json');
  let raw;
  try {
    raw = fs.readFileSync(pkgPath, 'utf8');
  } catch (e) {
    throw new Error(`无法读取 package.json: ${e?.code ?? e?.message ?? e}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new Error(`package.json JSON 非法: ${e?.message ?? String(e)}`);
  }
  if (!isPlainObject(parsed) || typeof parsed.version !== 'string' || parsed.version.length === 0) {
    throw new Error('package.json 缺少 version');
  }
  return parsed.version;
}

function validateCandidateRel(v, taskPath) {
  if (typeof v !== 'string' || v.length === 0) {
    throw new Error(`任务清单非法 "${taskPath}": candidate 必须是非空相对路径`);
  }
  if (v.includes('\0')) throw new Error(`任务清单非法 "${taskPath}": candidate 不得包含 NUL`);
  if (path.posix.isAbsolute(v) || path.win32.isAbsolute(v) || /^[A-Za-z]:/.test(v)) {
    throw new Error(`任务清单非法 "${taskPath}": candidate 不得为绝对路径或含盘符`);
  }
  if (v.split(/[\\/]+/).some((s) => s === '..')) {
    throw new Error(`任务清单非法 "${taskPath}": candidate 不得包含 ".." 段`);
  }
  return v;
}

// 预检语料：缺失/损坏/缺候选/任务集不符一律在运行 eval.mjs 之前清晰报错（不写半成品）。
function preflightSuite(suiteDir) {
  let st;
  try {
    st = fs.statSync(suiteDir);
  } catch (e) {
    if (e && e.code === 'ENOENT') throw new Error(`套件目录不存在: ${suiteDir}`);
    throw new Error(`无法读取套件目录 "${suiteDir}": ${e?.message ?? String(e)}`);
  }
  if (!st.isDirectory()) throw new Error(`套件路径不是目录: ${suiteDir}`);

  let entries;
  try {
    entries = fs.readdirSync(suiteDir, { withFileTypes: true });
  } catch (e) {
    throw new Error(`无法读取套件目录 "${suiteDir}": ${e?.message ?? String(e)}`);
  }
  const dirs = entries
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const tasks = [];
  for (const name of dirs) {
    const taskDir = path.join(suiteDir, name);
    const taskPath = path.join(taskDir, 'task.json');
    if (!isRegularFile(taskPath)) continue;
    let text;
    try {
      text = fs.readFileSync(taskPath, 'utf8').replace(/^\uFEFF/, '');
    } catch (e) {
      throw new Error(`任务清单无法读取 "${taskPath}": ${e?.message ?? String(e)}`);
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      throw new Error(`任务清单 JSON 非法 "${taskPath}": ${e?.message ?? String(e)}`);
    }
    if (!isPlainObject(parsed)) {
      throw new Error(`任务清单非法 "${taskPath}": 顶层必须是 JSON 对象`);
    }
    if (parsed.schema !== TASK_SCHEMA) {
      throw new Error(`任务清单非法 "${taskPath}": schema 必须为 "${TASK_SCHEMA}"`);
    }
    if (typeof parsed.task_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(parsed.task_id)) {
      throw new Error(`任务清单非法 "${taskPath}": task_id 必须匹配 [A-Za-z0-9][A-Za-z0-9_.-]*`);
    }
    const candidateRel = Object.prototype.hasOwnProperty.call(parsed, 'candidate')
      ? validateCandidateRel(parsed.candidate, taskPath)
      : 'candidate.ming';
    const candidatePath = path.resolve(taskDir, candidateRel);
    if (!isRegularFile(candidatePath)) {
      throw new Error(`候选文件不存在: ${candidatePath}`);
    }
    tasks.push({ taskId: parsed.task_id, taskPath });
  }
  if (tasks.length === 0) throw new Error(`套件中未发现任务: ${suiteDir}`);

  const ids = tasks.map((t) => t.taskId);
  for (let i = 1; i < ids.length; i++) {
    if (ids[i] === ids[i - 1]) throw new Error(`套件中 task_id 重复: "${ids[i]}"`);
  }
  const idSet = new Set(ids);
  const missing = EXPECTED_TASK_IDS.filter((id) => !idSet.has(id));
  const extra = ids.filter((id) => !EXPECTED_TASK_SET.has(id));
  if (missing.length > 0 || extra.length > 0) {
    const parts = [];
    if (missing.length > 0) parts.push(`缺少 ${missing.join(', ')}`);
    if (extra.length > 0) parts.push(`多余 ${extra.join(', ')}`);
    throw new Error(
      `参考语料任务集不符（期望 6 个参考任务 ${EXPECTED_TASK_IDS.join(', ')}）: ${parts.join('；')}`,
    );
  }
  return tasks.length;
}

function runEvalOnce(suiteDir) {
  let r;
  try {
    r = spawnSync(process.execPath, [EVAL_SCRIPT, '--suite', suiteDir, '--json'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: EVAL_TIMEOUT_MS,
      maxBuffer: MAX_BUFFER,
      windowsHide: true,
    });
  } catch (e) {
    throw new Error(`eval.mjs 执行失败: ${e?.message ?? String(e)}`);
  }
  if (r.error) throw new Error(`eval.mjs 执行失败: ${r.error.message}`);
  if (r.status !== 0) {
    const lines = String(r.stderr ?? '').trim().split(/\r?\n/).filter((l) => l.length > 0);
    const why = lines[0] ?? `exit ${r.status}`;
    throw new Error(`eval.mjs exit ${r.status}: ${why}`);
  }
  return r.stdout;
}

function checkKeyOrder(obj, expectedKeys, label) {
  if (!isPlainObject(obj)) throw new Error(`${label} 必须是对象`);
  const actual = Object.keys(obj);
  if (actual.length !== expectedKeys.length || actual.some((k, i) => k !== expectedKeys[i])) {
    throw new Error(`${label} 键序/键集不符（期望 ${expectedKeys.join(',')}）`);
  }
}

function validateReferenceReport(text, pkgVersion) {
  if (typeof text !== 'string' || text.length === 0) {
    throw new Error('参考报告为空');
  }
  if (!text.endsWith('\n')) throw new Error('参考报告缺少末尾换行（非协议格式）');
  if (text.includes('\r')) throw new Error('参考报告含 CR（非协议 LF 格式）');
  if (/"wall_ms"\s*:/.test(text)) throw new Error('参考报告不得包含 wall_ms（仅 manifest 记录）');
  let report;
  try {
    report = JSON.parse(text);
  } catch (e) {
    throw new Error(`参考报告 JSON 非法: ${e?.message ?? String(e)}`);
  }
  checkKeyOrder(report, REPORT_KEYS, '参考报告顶层');
  if (report.schema !== REPORT_SCHEMA) {
    throw new Error(`参考报告 schema 必须为 "${REPORT_SCHEMA}"（实际 ${JSON.stringify(report.schema)}）`);
  }
  checkKeyOrder(report.tool, ['name', 'version'], '参考报告 tool');
  if (report.tool.name !== 'ming') throw new Error(`参考报告 tool.name 必须为 "ming"（实际 ${JSON.stringify(report.tool.name)}）`);
  if (report.tool.version !== pkgVersion) {
    throw new Error(`参考报告 tool.version ${JSON.stringify(report.tool.version)} ≠ package.json ${pkgVersion}`);
  }
  if (!Array.isArray(report.tasks)) throw new Error('参考报告 tasks 必须是数组');
  if (report.tasks.length !== EXPECTED_TASK_IDS.length) {
    throw new Error(`参考报告任务数 ${report.tasks.length} ≠ ${EXPECTED_TASK_IDS.length}`);
  }
  const seenIds = [];
  for (const t of report.tasks) {
    checkKeyOrder(t, TASK_KEYS, `参考报告任务 ${JSON.stringify(t.task_id)}`);
    if (typeof t.task_id !== 'string' || !EXPECTED_TASK_SET.has(t.task_id)) {
      throw new Error(`参考报告含未知 task_id ${JSON.stringify(t.task_id)}`);
    }
    seenIds.push(t.task_id);
    if (t.status !== 'ok') throw new Error(`参考任务 ${t.task_id} status 应为 ok（实际 ${JSON.stringify(t.status)}）`);
    if (t.effect_violation !== false) throw new Error(`参考任务 ${t.task_id} effect_violation 应为 false`);
    if (t.round !== 1) throw new Error(`参考任务 ${t.task_id} round 应为 1`);
    if (typeof t.candidate_sha256 !== 'string' || !HEX64_RE.test(t.candidate_sha256)) {
      throw new Error(`参考任务 ${t.task_id} candidate_sha256 非 64 位小写 hex`);
    }
    if (!isPlainObject(t.check) || t.check.exit_code !== 0 || t.check.errors !== 0 || t.check.warnings !== 0
      || !Array.isArray(t.check.error_codes) || t.check.error_codes.length !== 0) {
      throw new Error(`参考任务 ${t.task_id} check 应为 exit 0 / 0 errors / 0 warnings`);
    }
    const v = t.verdict;
    if (!isPlainObject(v) || v.schema !== 'ming-verdict/1' || v.exit_code !== 0
      || typeof v.sha256 !== 'string' || !HEX64_RE.test(v.sha256)) {
      throw new Error(`参考任务 ${t.task_id} verdict 非法（schema/exit_code/sha256）`);
    }
    if (!isPlainObject(v.summary) || v.summary.errors !== 0 || v.summary.diagnostics !== 0) {
      throw new Error(`参考任务 ${t.task_id} verdict.summary 应无错误/诊断`);
    }
    if (!isPlainObject(v.proof_summary) || v.proof_summary.violated !== 0 || v.proof_summary.unproven !== 0
      || v.proof_summary.unknown !== 0 || v.proof_summary.collected !== true) {
      throw new Error(`参考任务 ${t.task_id} verdict.proof_summary 参考期望不符`);
    }
    if (!isPlainObject(t.test) || t.test.exit_code !== 0 || t.test.failed !== 0 || !(t.test.passed >= 1)) {
      throw new Error(`参考任务 ${t.task_id} test 应全部通过且 passed >= 1`);
    }
    if (!isPlainObject(t.run) || t.run.exit_code !== 0 || t.run.panic !== null) {
      throw new Error(`参考任务 ${t.task_id} run 应 exit 0 且无 panic`);
    }
    if (t.token_usage !== null) throw new Error(`参考任务 ${t.task_id} token_usage 应为 null（无外部 usage）`);
    if (!isPlainObject(t.reward) || t.reward.task_success !== true || t.reward.compile_ok !== true) {
      throw new Error(`参考任务 ${t.task_id} reward.task_success/compile_ok 应为 true`);
    }
    if (t.reward.proven_ratio !== EXPECTED_PROVEN_RATIO[t.task_id]) {
      throw new Error(
        `参考任务 ${t.task_id} proven_ratio ${JSON.stringify(t.reward.proven_ratio)} ≠ 参考期望 ${EXPECTED_PROVEN_RATIO[t.task_id]}`,
      );
    }
    if (t.task_id === 'proof_vec_sum') {
      const ps = v.proof_summary;
      if (ps.total !== 1 || ps.proven !== 1 || ps.functions !== 1) {
        throw new Error('参考任务 proof_vec_sum 的 proof_summary 应为 total=1/proven=1/functions=1');
      }
    }
  }
  if (seenIds.join(',') !== EXPECTED_TASK_IDS.join(',')) {
    throw new Error(`参考报告任务序不符（期望 ${EXPECTED_TASK_IDS.join(',')}；实际 ${seenIds.join(',')}）`);
  }
  checkKeyOrder(report.summary, Object.keys(EXPECTED_SUMMARY), '参考报告 summary');
  for (const [k, want] of Object.entries(EXPECTED_SUMMARY)) {
    if (report.summary[k] !== want) {
      throw new Error(`参考报告 summary.${k} 期望 ${JSON.stringify(want)}，实际 ${JSON.stringify(report.summary[k])}`);
    }
  }
  if (report.exit_code !== 0) throw new Error(`参考报告 exit_code 应为 0（实际 ${JSON.stringify(report.exit_code)}）`);
  return report;
}

function main(argv) {
  try {
    const parsed = parseCli(argv);
    if (parsed.error) return fail(parsed.error);
    const { opts } = parsed;
    if (opts.help) {
      process.stdout.write(HELP + '\n');
      return 0;
    }
    const suiteDir = opts.suite === null
      ? path.join(ROOT, DEFAULT_SUITE)
      : path.resolve(process.cwd(), opts.suite);
    const outAbs = opts.out === null ? null : precheckOutPath(opts.out);
    preflightSuite(suiteDir);

    const text1 = runEvalOnce(suiteDir);
    const text2 = runEvalOnce(suiteDir);
    if (text1 !== text2) {
      throw new Error('非确定性: 两次 eval.mjs 运行的报告字节不一致（同输入应逐字节相同）');
    }
    const pkgVersion = readPackageVersion();
    validateReferenceReport(text1, pkgVersion);
    const reportSha = sha256hex(text1);

    if (outAbs !== null) atomicWriteAbs(outAbs, text1);
    if (opts.json) {
      process.stdout.write(text1);
    } else {
      process.stdout.write(`eval-reference: ok report_sha256=${reportSha} task_success=6/6\n`);
    }
    return 0;
  } catch (e) {
    process.stderr.write(`eval-reference: ${e?.message ?? String(e)}\n`);
    return 1;
  }
}

function fail(msg) {
  process.stderr.write(`eval-reference: ${msg}\n`);
  return 1;
}

process.exitCode = main(process.argv.slice(2));
