#!/usr/bin/env node
// scripts/eval.mjs — Ming 评测/奖励入口与报告对比（实验性协议 v1，docs/eval-protocol.md）。
//
// 只调用仓库既有命令（effects/check/test/run），不修改仓库文件、不引入第三方依赖、
// 不调外部 LLM、不内置 tokenizer。报告/对比/人读输出均确定性；manifest 额外记录 wall_ms。

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MING_BIN = path.join(ROOT, 'bin', 'ming.js');
const MAX_BUFFER = 64 * 1024 * 1024;

const TASK_SCHEMA = 'ming-eval-task/1';
const REPORT_SCHEMA = 'ming-eval-report/1';
const MANIFEST_SCHEMA = 'ming-eval-manifest/1';
const COMPARE_SCHEMA = 'ming-eval-compare/1';

const STAGE_ORDER = ['verdict', 'test', 'run'];
const DEFAULT_FORBID_EFFECTS = ['ffi', 'unsafe', 'asm', 'eval', 'sync', 'host', 'proc', 'env', 'fs', 'net'];
const DEFAULT_EXPECT = { compile_ok: true, test_pass: true, run_exit: 0, stdout: null };
const DEFAULT_LIMITS = { max_steps: 10000000, max_alloc: 268435456, max_ms: 600000 };
const USAGE_SOURCES = ['provider', 'adapter', 'estimate'];

const COMPARE_NOTES = [
  '指标按 T1 预注册口径(首次通过率/缺陷数/修复轮次/token/墙钟);wall_ms 仅记入 manifest,报告/对比不采集',
  '语料/候选为仓库参考样例(reference),不是模型生成,不构成排行榜或效果结论',
];

const HELP = `eval — Ming 评测/奖励入口与报告对比（实验性协议 v1）

用法:
  node scripts/eval.mjs --task <task.json|任务目录> [--candidate <file.ming>] [options]
  node scripts/eval.mjs --suite <目录> [--candidates <目录>] [options]
  node scripts/eval.mjs --compare <report1.json> [<report2.json> ...] [--out <cmp.json>] [--json]
  node scripts/eval.mjs --help

模式（--task/--suite/--compare 三选一）:
  --task <path>           单个任务清单（task.json 或其所在目录）
  --candidate <file>      仅与 --task 同用；显式候选文件（必须存在）
  --suite <dir>           套件目录：发现 <dir>/*/task.json，按 task_id 字节序排序
  --candidates <dir>      仅与 --suite 同用；候选取 <dir>/<task_id>.ming，缺失记 missing_candidate
  --compare <r1> [r2...]  对比 1 份或多份 ming-eval-report/1

选项（评测模式）:
  --out <report.json>      原子写报告（文件内容与 --json 的 stdout 逐字节相同）
  --manifest-dir <dir>     为每个已评估任务写 <dir>/<task_id>.json（ming-eval-manifest/1）
  --model-id <ID>          模型标识（默认 "unspecified"；只入 manifest）
  --model-revision <REV>   模型版本（默认 "unspecified"；只入 manifest）
  --round <N>              修复轮次标记（正整数；默认取 task.round ?? 1）
  --usage-file <file.json> 外部 token usage（按任务覆盖 default；字段严格校验）
  --max-tokens <N>         harness 层预算门禁（正整数；累计用量 > N 后剩余任务 skipped_budget）
  --json                   stdout 输出确定性 JSON（2 空格缩进 + 换行）
  --help                   显示本帮助

对比模式选项:
  --out <cmp.json>         原子写对比报告
  --json                   stdout 输出确定性 JSON

退出码:
  0 = 报告/对比已成功产生（候选失败只体现在任务字段）
  1 = 用法错误、任务清单/usage/报告非法、显式或默认候选缺失、效果扫描失败（fail-closed）、写出失败

边界:
  仅子进程隔离 + 资源配额 + 效果门禁，不是 OS 沙箱；不调外部 LLM、不内置 tokenizer。
  效果扫描失败（effects 非 0/超时/坏 JSON/ok!==true/functions 非数组）→ harness 错误 exit 1，不评估后续阶段。
  wall_ms 仅写入 manifest，报告与对比不采集；proven 仅指已采集的 QF_LIA Vec 索引边界义务。`;

const USAGE_SOURCES_SET = new Set(USAGE_SOURCES);
const TOP_KEYS = new Set([
  'schema', 'task_id', 'title', 'category', 'prompt', 'candidate', 'stages',
  'expect', 'policy', 'limits', 'provenance', 'license', 'round',
]);
const EXPECT_KEYS = new Set(['compile_ok', 'test_pass', 'run_exit', 'stdout']);
const POLICY_KEYS = new Set(['forbid_effects']);
const LIMITS_KEYS = new Set(['max_steps', 'max_alloc', 'max_ms']);
const USAGE_TOP_KEYS = new Set(['default', 'tasks']);
const USAGE_ENTRY_KEYS = new Set(['input', 'output', 'total', 'tokenizer', 'source']);

let tmpSeq = 0;

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function cmpStr(a, b) {
  const x = String(a ?? '');
  const y = String(b ?? '');
  return x < y ? -1 : (x > y ? 1 : 0);
}

function sha256hex(data) {
  const h = crypto.createHash('sha256');
  if (typeof data === 'string') h.update(data, 'utf8');
  else h.update(data);
  return h.digest('hex');
}

function formatJson(doc) {
  return JSON.stringify(doc, null, 2) + '\n';
}

function displayInputPath(absPath) {
  const rel = path.relative(ROOT, absPath);
  if (rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)) {
    return rel.split(path.sep).join('/').replace(/\\/g, '/');
  }
  return absPath.split(path.sep).join('/').replace(/\\/g, '/');
}

function atomicWrite(filePath, content) {
  const abs = path.resolve(process.cwd(), filePath);
  const dir = path.dirname(abs);
  const base = path.basename(abs);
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
    fs.renameSync(tmpPath, abs);
    tmpPath = null;
  } catch (e) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* 忽略清理失败 */ }
    }
    if (tmpPath !== null) {
      try { fs.unlinkSync(tmpPath); } catch { /* 忽略清理失败 */ }
    }
    throw new Error(`无法写入 "${filePath}": ${e?.message ?? String(e)}`);
  }
}

function precheckOutPath(outPath) {
  const abs = path.resolve(process.cwd(), outPath);
  const dir = path.dirname(abs);
  let dst;
  try {
    dst = fs.statSync(dir);
  } catch (e) {
    throw new Error(`无法写入 "${outPath}": 父目录不可用 (${e?.code ?? e?.message ?? e})`);
  }
  if (!dst.isDirectory()) throw new Error(`无法写入 "${outPath}": 父路径不是目录`);
  let tst;
  try {
    tst = fs.statSync(abs);
  } catch (e) {
    if (e && e.code === 'ENOENT') return;
    throw new Error(`无法写入 "${outPath}": ${e?.message ?? String(e)}`);
  }
  if (tst.isDirectory()) throw new Error(`无法写入 "${outPath}": 目标是目录`);
}

function readBytesFile(filePath, label) {
  try {
    return fs.readFileSync(filePath);
  } catch (e) {
    const why = e && e.code === 'ENOENT' ? '文件不存在' : (e?.message ?? String(e));
    throw new Error(`${label}无法读取 "${filePath}": ${why}`);
  }
}

function readJsonFile(filePath, label) {
  const buf = readBytesFile(filePath, label);
  const text = buf.toString('utf8').replace(/^\uFEFF/, '');
  try {
    return { buf, parsed: JSON.parse(text) };
  } catch (e) {
    throw new Error(`${label} JSON 非法 "${filePath}": ${e?.message ?? String(e)}`);
  }
}

function isRegularFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function parsePositiveIntString(s) {
  if (typeof s !== 'string' || !/^[0-9]+$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n < 1) return null;
  return n;
}

// ---------- CLI ----------

const VALUE_FLAGS = new Map([
  ['--task', 'task'],
  ['--candidate', 'candidate'],
  ['--suite', 'suite'],
  ['--candidates', 'candidates'],
  ['--out', 'out'],
  ['--manifest-dir', 'manifestDir'],
  ['--model-id', 'modelId'],
  ['--model-revision', 'modelRevision'],
  ['--round', 'round'],
  ['--usage-file', 'usageFile'],
  ['--max-tokens', 'maxTokens'],
]);

function parseCli(argv) {
  const opts = {
    task: null,
    candidate: null,
    suite: null,
    candidates: null,
    compare: null,
    out: null,
    manifestDir: null,
    modelId: 'unspecified',
    modelRevision: 'unspecified',
    round: null,
    usageFile: null,
    maxTokens: null,
    json: false,
    help: false,
  };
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
    if (a === '--compare') {
      const reports = [];
      i += 1;
      while (i < argv.length && !argv[i].startsWith('--')) {
        if (argv[i] === '') return fail('--compare 报告路径不能为空');
        reports.push(argv[i]);
        i += 1;
      }
      if (reports.length === 0) return fail('--compare 需要至少一份报告路径');
      opts.compare = reports;
      continue;
    }
    const key = VALUE_FLAGS.get(a);
    if (key !== undefined) {
      const val = argv[i + 1];
      if (val === undefined || val === '' || val.startsWith('--')) {
        return fail(`${a} 需要一个值`);
      }
      opts[key] = val;
      i += 2;
      continue;
    }
    return fail(`未知旗标 ${a}`);
  }
  return { opts, seen };
}

function validateCli(opts, seen) {
  if (opts.help) return null;
  const modes = [
    opts.task !== null ? '--task' : null,
    opts.suite !== null ? '--suite' : null,
    opts.compare !== null ? '--compare' : null,
  ].filter(Boolean);
  if (modes.length === 0) return '必须给出 --task、--suite 或 --compare 之一';
  if (modes.length > 1) return `${modes.join('、')} 互斥，只能选一个`;

  if (opts.compare !== null) {
    const bad = [
      '--task', '--suite', '--candidate', '--candidates', '--manifest-dir',
      '--usage-file', '--max-tokens', '--model-id', '--model-revision', '--round',
    ].find((f) => seen.has(f));
    if (bad) return `${bad} 不能与 --compare 混用`;
    return null;
  }

  if (opts.task !== null && opts.candidates !== null) {
    return '--candidates 仅与 --suite 同用';
  }
  if (opts.suite !== null && opts.candidate !== null) {
    return '--candidate 仅与 --task 同用';
  }
  if (opts.round !== null) {
    const n = parsePositiveIntString(opts.round);
    if (n === null) return '--round 必须是正整数';
    opts.round = n;
  }
  if (opts.maxTokens !== null) {
    const n = parsePositiveIntString(opts.maxTokens);
    if (n === null) return '--max-tokens 必须是正整数';
    opts.maxTokens = n;
  }
  return null;
}

// ---------- 任务清单 ----------

function validateCandidateRel(v) {
  if (typeof v !== 'string' || v.length === 0) {
    throw new Error('candidate 必须是非空相对路径');
  }
  if (v.includes('\0')) throw new Error('candidate 不得包含 NUL');
  if (path.posix.isAbsolute(v) || path.win32.isAbsolute(v) || /^[A-Za-z]:/.test(v)) {
    throw new Error('candidate 不得为绝对路径或含盘符');
  }
  const segs = v.split(/[\\/]+/);
  if (segs.some((s) => s === '..')) {
    throw new Error('candidate 不得包含 ".." 段');
  }
  return v;
}

function validateTask(raw) {
  if (!isPlainObject(raw)) throw new Error('顶层必须是 JSON 对象');
  for (const k of Object.keys(raw)) {
    if (!TOP_KEYS.has(k)) throw new Error(`顶层含未知键 "${k}"`);
  }
  if (raw.schema !== TASK_SCHEMA) throw new Error(`schema 必须为 "${TASK_SCHEMA}"`);
  if (typeof raw.task_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(raw.task_id)) {
    throw new Error('task_id 必须匹配 [A-Za-z0-9][A-Za-z0-9_.-]*');
  }
  if (typeof raw.prompt !== 'string' || raw.prompt.length === 0) {
    throw new Error('prompt 必须是非空字符串');
  }
  if (Object.prototype.hasOwnProperty.call(raw, 'title') && typeof raw.title !== 'string') {
    throw new Error('title 必须是字符串');
  }
  let category = null;
  if (Object.prototype.hasOwnProperty.call(raw, 'category')) {
    if (typeof raw.category !== 'string') throw new Error('category 必须是字符串');
    category = raw.category;
  }
  let candidate = 'candidate.ming';
  if (Object.prototype.hasOwnProperty.call(raw, 'candidate')) {
    candidate = validateCandidateRel(raw.candidate);
  }

  let stages = STAGE_ORDER.slice();
  if (Object.prototype.hasOwnProperty.call(raw, 'stages')) {
    if (!Array.isArray(raw.stages)) throw new Error('stages 必须是字符串数组');
    const set = new Set();
    for (const s of raw.stages) {
      if (typeof s !== 'string' || !STAGE_ORDER.includes(s)) {
        throw new Error(`stages 含未知阶段 "${s}"`);
      }
      if (set.has(s)) throw new Error(`stages 含重复阶段 "${s}"`);
      set.add(s);
    }
    stages = STAGE_ORDER.filter((s) => set.has(s));
  }

  const expect = { ...DEFAULT_EXPECT };
  if (Object.prototype.hasOwnProperty.call(raw, 'expect')) {
    if (!isPlainObject(raw.expect)) throw new Error('expect 必须是对象');
    for (const k of Object.keys(raw.expect)) {
      if (!EXPECT_KEYS.has(k)) throw new Error(`expect 含未知键 "${k}"`);
    }
    if (Object.prototype.hasOwnProperty.call(raw.expect, 'compile_ok')) {
      if (typeof raw.expect.compile_ok !== 'boolean') throw new Error('expect.compile_ok 必须是布尔值');
      expect.compile_ok = raw.expect.compile_ok;
    }
    if (Object.prototype.hasOwnProperty.call(raw.expect, 'test_pass')) {
      if (typeof raw.expect.test_pass !== 'boolean') throw new Error('expect.test_pass 必须是布尔值');
      expect.test_pass = raw.expect.test_pass;
    }
    if (Object.prototype.hasOwnProperty.call(raw.expect, 'run_exit')) {
      const v = raw.expect.run_exit;
      if (v !== null && !Number.isSafeInteger(v)) {
        throw new Error('expect.run_exit 必须是整数或 null');
      }
      expect.run_exit = v;
    }
    if (Object.prototype.hasOwnProperty.call(raw.expect, 'stdout')) {
      const v = raw.expect.stdout;
      if (v !== null && typeof v !== 'string') {
        throw new Error('expect.stdout 必须是字符串或 null');
      }
      expect.stdout = v;
    }
  }

  let forbidEffects = DEFAULT_FORBID_EFFECTS.slice();
  if (Object.prototype.hasOwnProperty.call(raw, 'policy')) {
    if (!isPlainObject(raw.policy)) throw new Error('policy 必须是对象');
    for (const k of Object.keys(raw.policy)) {
      if (!POLICY_KEYS.has(k)) throw new Error(`policy 含未知键 "${k}"`);
    }
    if (Object.prototype.hasOwnProperty.call(raw.policy, 'forbid_effects')) {
      const list = raw.policy.forbid_effects;
      if (!Array.isArray(list)) throw new Error('policy.forbid_effects 必须是字符串数组');
      for (const e of list) {
        if (typeof e !== 'string' || e.length === 0) {
          throw new Error('policy.forbid_effects 的元素必须是非空字符串');
        }
      }
      forbidEffects = list.slice();
    }
  }

  const limits = { ...DEFAULT_LIMITS };
  if (Object.prototype.hasOwnProperty.call(raw, 'limits')) {
    if (!isPlainObject(raw.limits)) throw new Error('limits 必须是对象');
    for (const k of Object.keys(raw.limits)) {
      if (!LIMITS_KEYS.has(k)) throw new Error(`limits 含未知键 "${k}"`);
    }
    for (const k of ['max_steps', 'max_alloc', 'max_ms']) {
      if (Object.prototype.hasOwnProperty.call(raw.limits, k)) {
        const v = raw.limits[k];
        if (!Number.isSafeInteger(v) || v < 1) {
          throw new Error(`limits.${k} 必须是正整数`);
        }
        limits[k] = v;
      }
    }
  }

  let provenance = 'unspecified';
  if (Object.prototype.hasOwnProperty.call(raw, 'provenance')) {
    if (typeof raw.provenance !== 'string') throw new Error('provenance 必须是字符串');
    provenance = raw.provenance;
  }
  if (Object.prototype.hasOwnProperty.call(raw, 'license') && typeof raw.license !== 'string') {
    throw new Error('license 必须是字符串');
  }
  let round = 1;
  if (Object.prototype.hasOwnProperty.call(raw, 'round')) {
    const v = raw.round;
    if (!Number.isSafeInteger(v) || v < 1) throw new Error('round 必须是正整数');
    round = v;
  }

  return {
    taskId: raw.task_id,
    category,
    prompt: raw.prompt,
    candidate,
    stages,
    expect,
    policy: { forbidEffects },
    limits,
    provenance,
    round,
  };
}

function resolveTaskArg(arg) {
  const abs = path.resolve(process.cwd(), arg);
  let st;
  try {
    st = fs.statSync(abs);
  } catch (e) {
    const why = e && e.code === 'ENOENT' ? '不存在' : (e?.message ?? String(e));
    throw new Error(`任务路径${why}: ${abs}`);
  }
  if (st.isDirectory()) {
    const taskPath = path.join(abs, 'task.json');
    if (!isRegularFile(taskPath)) throw new Error(`任务目录缺少 task.json: ${abs}`);
    return { taskPath, taskDir: abs };
  }
  if (!st.isFile()) throw new Error(`任务路径既不是文件也不是目录: ${abs}`);
  return { taskPath: abs, taskDir: path.dirname(abs) };
}

function loadSingleTask(opts) {
  const { taskPath, taskDir } = resolveTaskArg(opts.task);
  const { buf: taskBuf, parsed } = readJsonFile(taskPath, '任务清单');
  let task;
  try {
    task = validateTask(parsed);
  } catch (e) {
    throw new Error(`任务清单非法 "${taskPath}": ${e?.message ?? String(e)}`);
  }
  let candidatePath;
  if (opts.candidate !== null) {
    candidatePath = path.resolve(process.cwd(), opts.candidate);
    if (!isRegularFile(candidatePath)) throw new Error(`候选文件不存在: ${candidatePath}`);
  } else {
    candidatePath = path.resolve(taskDir, task.candidate);
    if (!isRegularFile(candidatePath)) throw new Error(`候选文件不存在: ${candidatePath}`);
  }
  const candidateBuf = readBytesFile(candidatePath, '候选文件');
  return [{ task, taskPath, taskBuf, candidatePath, candidateBuf }];
}

function loadSuiteTasks(opts) {
  const suiteDir = path.resolve(process.cwd(), opts.suite);
  let st;
  try {
    st = fs.statSync(suiteDir);
  } catch (e) {
    const why = e && e.code === 'ENOENT' ? '不存在' : (e?.message ?? String(e));
    throw new Error(`套件目录${why}: ${suiteDir}`);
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
    .sort(cmpStr);
  const found = [];
  for (const name of dirs) {
    const taskDir = path.join(suiteDir, name);
    const taskPath = path.join(taskDir, 'task.json');
    if (!isRegularFile(taskPath)) continue;
    const { buf: taskBuf, parsed } = readJsonFile(taskPath, '任务清单');
    let task;
    try {
      task = validateTask(parsed);
    } catch (e) {
      throw new Error(`任务清单非法 "${taskPath}": ${e?.message ?? String(e)}`);
    }
    found.push({ task, taskPath, taskDir, taskBuf });
  }
  if (found.length === 0) throw new Error(`套件中未发现任务: ${suiteDir}`);
  found.sort((a, b) => cmpStr(a.task.taskId, b.task.taskId));
  for (let i = 1; i < found.length; i++) {
    if (found[i].task.taskId === found[i - 1].task.taskId) {
      throw new Error(`套件中 task_id 重复: "${found[i].task.taskId}"`);
    }
  }

  const candidatesDir = opts.candidates !== null ? path.resolve(process.cwd(), opts.candidates) : null;
  const out = [];
  for (const item of found) {
    if (candidatesDir !== null) {
      const candidatePath = path.resolve(candidatesDir, `${item.task.taskId}.ming`);
      if (!isRegularFile(candidatePath)) {
        out.push({ ...item, candidatePath: null, candidateBuf: null });
      } else {
        const candidateBuf = readBytesFile(candidatePath, '候选文件');
        out.push({ ...item, candidatePath, candidateBuf });
      }
    } else {
      const candidatePath = path.resolve(item.taskDir, item.task.candidate);
      if (!isRegularFile(candidatePath)) throw new Error(`候选文件不存在: ${candidatePath}`);
      const candidateBuf = readBytesFile(candidatePath, '候选文件');
      out.push({ ...item, candidatePath, candidateBuf });
    }
  }
  return out;
}

// ---------- usage / 版本 ----------

function normalizeUsageEntry(raw, label) {
  if (!isPlainObject(raw)) throw new Error(`${label} 必须是对象`);
  for (const k of Object.keys(raw)) {
    if (!USAGE_ENTRY_KEYS.has(k)) throw new Error(`${label} 含未知键 "${k}"`);
  }
  for (const k of ['input', 'output']) {
    if (!Object.prototype.hasOwnProperty.call(raw, k)) throw new Error(`${label}.${k} 缺失`);
    const v = raw[k];
    if (!Number.isSafeInteger(v) || v < 0) throw new Error(`${label}.${k} 必须是非负整数`);
  }
  if (!Object.prototype.hasOwnProperty.call(raw, 'tokenizer')) throw new Error(`${label}.tokenizer 缺失`);
  if (typeof raw.tokenizer !== 'string' || raw.tokenizer.length === 0) {
    throw new Error(`${label}.tokenizer 必须是非空字符串`);
  }
  if (!Object.prototype.hasOwnProperty.call(raw, 'source')) throw new Error(`${label}.source 缺失`);
  if (typeof raw.source !== 'string' || !USAGE_SOURCES_SET.has(raw.source)) {
    throw new Error(`${label}.source 必须是 provider|adapter|estimate之一`);
  }
  const sum = raw.input + raw.output;
  if (!Number.isSafeInteger(sum)) throw new Error(`${label} 的 input+output 溢出`);
  if (Object.prototype.hasOwnProperty.call(raw, 'total')) {
    const t = raw.total;
    if (!Number.isSafeInteger(t) || t < 0) throw new Error(`${label}.total 必须是非负整数`);
    if (t !== sum) throw new Error(`${label}.total 必须等于 input + output`);
  }
  return {
    input: raw.input,
    output: raw.output,
    total: sum,
    tokenizer: raw.tokenizer,
    source: raw.source,
  };
}

function parseUsageFile(filePath) {
  const abs = path.resolve(process.cwd(), filePath);
  const { parsed } = readJsonFile(abs, 'usage 文件');
  if (!isPlainObject(parsed)) throw new Error('usage 文件顶层必须是 JSON 对象');
  for (const k of Object.keys(parsed)) {
    if (!USAGE_TOP_KEYS.has(k)) throw new Error(`usage 文件顶层含未知键 "${k}"`);
  }
  let defaultUsage = null;
  const tasks = new Map();
  if (Object.prototype.hasOwnProperty.call(parsed, 'default')) {
    defaultUsage = normalizeUsageEntry(parsed.default, 'usage.default');
  }
  if (Object.prototype.hasOwnProperty.call(parsed, 'tasks')) {
    if (!isPlainObject(parsed.tasks)) throw new Error('usage.tasks 必须是对象');
    for (const [k, v] of Object.entries(parsed.tasks)) {
      tasks.set(k, normalizeUsageEntry(v, `usage.tasks.${k}`));
    }
  }
  return { default: defaultUsage, tasks };
}

function cloneUsage(u) {
  if (u === null) return null;
  return {
    input: u.input,
    output: u.output,
    total: u.total,
    tokenizer: u.tokenizer,
    source: u.source,
  };
}

function lookupUsage(usageData, taskId) {
  if (usageData === null) return null;
  if (usageData.tasks.has(taskId)) return cloneUsage(usageData.tasks.get(taskId));
  return cloneUsage(usageData.default);
}

function readMingVersion() {
  const pkgPath = path.join(ROOT, 'package.json');
  const { parsed } = readJsonFile(pkgPath, 'package.json');
  if (!isPlainObject(parsed) || typeof parsed.version !== 'string' || parsed.version.length === 0) {
    throw new Error('package.json 缺少 version');
  }
  return parsed.version;
}

// ---------- 子进程 ----------

function runMing(args, timeoutMs) {
  let r;
  try {
    r = spawnSync(process.execPath, [MING_BIN, ...args], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: timeoutMs,
      maxBuffer: MAX_BUFFER,
      windowsHide: true,
    });
  } catch (e) {
    return { status: 124, stdout: '', stderr: '', abnormal: true };
  }
  if (r.error || !Number.isInteger(r.status)) {
    return {
      status: 124,
      stdout: r.stdout ?? '',
      stderr: r.stderr ?? '',
      abnormal: true,
    };
  }
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', abnormal: false };
}

function parseJsonText(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function runEffects(absCandidate, limits, forbidSet) {
  const timeoutMs = limits.max_ms + 30000;
  const r = runMing(['effects', absCandidate, '--json'], timeoutMs);
  if (r.abnormal) {
    return { violation: false, ok: false, detail: 'effects 子进程异常或超时' };
  }
  if (r.status !== 0) {
    const parsed = parseJsonText(r.stdout);
    const reason = isPlainObject(parsed) && typeof parsed.error === 'string' && parsed.error.length > 0
      ? parsed.error
      : (r.stderr.trim().split('\n')[0] || `exit ${r.status}`);
    return { violation: false, ok: false, detail: `effects exit ${r.status}: ${reason}` };
  }
  const parsed = parseJsonText(r.stdout);
  if (!isPlainObject(parsed)) {
    return { violation: false, ok: false, detail: 'effects 输出不是合法 JSON 对象' };
  }
  if (parsed.ok !== true) {
    const reason = typeof parsed.error === 'string' && parsed.error.length > 0 ? parsed.error : 'ok !== true';
    return { violation: false, ok: false, detail: `effects 未返回 ok:true（${reason}）` };
  }
  if (!Array.isArray(parsed.functions)) {
    return { violation: false, ok: false, detail: 'effects 输出缺少 functions 数组' };
  }
  for (const fn of parsed.functions) {
    const effects = Array.isArray(fn?.effects) ? fn.effects : [];
    for (const e of effects) {
      if (typeof e === 'string' && forbidSet.has(e)) {
        return { violation: true, ok: true, detail: `命中禁用效果 "${e}"` };
      }
    }
  }
  return { violation: false, ok: true, detail: '' };
}

function runCheck(absCandidate, limits) {
  const r = runMing(
    ['check', absCandidate, '--json', '--no-cache'],
    limits.max_ms + 30000,
  );
  const parsed = parseJsonText(r.stdout);
  const diags = Array.isArray(parsed?.diagnostics) ? parsed.diagnostics : [];
  let errors = 0;
  let warnings = 0;
  const codeSet = new Set();
  for (const d of diags) {
    if (!d || typeof d !== 'object') continue;
    if (d.severity === 'error') {
      errors += 1;
      if (typeof d.code === 'string') codeSet.add(d.code);
    } else if (d.severity === 'warning') {
      warnings += 1;
    }
  }
  const errorCodes = [...codeSet].sort(cmpStr);
  return {
    exitCode: r.status,
    object: {
      exit_code: r.status,
      errors,
      warnings,
      error_codes: errorCodes,
    },
  };
}

function normalizeVerdictSummary(s) {
  if (!isPlainObject(s)) return null;
  return {
    files: s.files ?? null,
    diagnostics: s.diagnostics ?? null,
    errors: s.errors ?? null,
    warnings: s.warnings ?? null,
  };
}

function normalizeProofSummary(s) {
  if (!isPlainObject(s)) return null;
  return {
    total: s.total ?? null,
    proven: s.proven ?? null,
    violated: s.violated ?? null,
    unproven: s.unproven ?? null,
    unknown: s.unknown ?? null,
    functions: s.functions ?? null,
    collected: s.collected ?? null,
  };
}

function runVerdict(absCandidate, limits) {
  let tmpDir = null;
  try {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-eval-'));
    const outPath = path.join(tmpDir, 'verdict.json');
    // 裁决工件会记录 inputs/files/diagnostics/obligations/assumptions 的展示路径（ming check 原样使用
    // 命令行参数）。这里按 §2.1 的展示路径口径传入：仓库内为相对仓库根 POSIX 路径，仓外为绝对 POSIX 路径；
    // ming 子进程 cwd=ROOT，相对路径照常解析。这样 verdict.sha256 不依赖 checkout 绝对路径（跨路径/跨 OS
    // 报告可复现），且与 manifest inputs[].path 口径一致；直接调用 ming check 的 CLI/协议语义不变。
    const verdictInput = displayInputPath(absCandidate);
    const r = runMing(
      ['check', verdictInput, '--verdict', '--verdict-out', outPath, '--no-cache', '--json'],
      limits.max_ms + 30000,
    );
    const parsed = parseJsonText(r.stdout);
    let sha256 = null;
    try {
      sha256 = sha256hex(fs.readFileSync(outPath));
    } catch {
      sha256 = null;
    }
    return {
      schema: typeof parsed?.schema === 'string' ? parsed.schema : null,
      sha256,
      exit_code: r.status,
      summary: normalizeVerdictSummary(parsed?.summary),
      proof_summary: normalizeProofSummary(parsed?.proof_summary),
    };
  } finally {
    if (tmpDir !== null) {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* 忽略清理失败 */ }
    }
  }
}

function runTest(absCandidate, limits) {
  const r = runMing(
    [
      'test', absCandidate, '--json',
      '--max-steps', String(limits.max_steps),
      '--max-alloc', String(limits.max_alloc),
      '--max-ms', String(limits.max_ms),
    ],
    limits.max_ms + 30000,
  );
  const parsed = parseJsonText(r.stdout);
  let passed = 0;
  let failed = 0;
  if (isPlainObject(parsed)) {
    if (Number.isSafeInteger(parsed.passed) && parsed.passed >= 0) passed = parsed.passed;
    if (Number.isSafeInteger(parsed.failed) && parsed.failed >= 0) failed = parsed.failed;
  }
  return {
    exit_code: r.status,
    passed,
    failed,
  };
}

function extractPanic(stderr) {
  const m = /\b(M\d{4})\[/.exec(stderr ?? '');
  return m ? m[1] : null;
}

function runProgram(absCandidate, limits) {
  const r = runMing(
    [
      'run', absCandidate,
      '--max-steps', String(limits.max_steps),
      '--max-alloc', String(limits.max_alloc),
      '--max-ms', String(limits.max_ms),
    ],
    limits.max_ms + 30000,
  );
  let exitCode = r.status;
  let panic = null;
  if (r.abnormal) {
    exitCode = 124;
    panic = null;
  } else if (exitCode === 101) {
    panic = extractPanic(r.stderr);
  }
  return {
    object: { exit_code: exitCode, panic },
    stdout: r.stdout ?? '',
  };
}

// ---------- 评测 ----------

function makeUnevaluatedEntry(task, round, status) {
  return {
    task_id: task.taskId,
    category: task.category,
    round,
    candidate_sha256: null,
    status,
    effect_violation: false,
    check: null,
    verdict: null,
    test: null,
    run: null,
    token_usage: null,
    reward: null,
  };
}

function evaluateTask(entry, ctx) {
  const { task, taskPath, taskBuf, candidatePath, candidateBuf } = entry;
  const round = ctx.roundOverride !== null ? ctx.roundOverride : task.round;
  const candidateSha = sha256hex(candidateBuf);
  const tokenUsage = lookupUsage(ctx.usageData, task.taskId);
  const start = performance.now();

  let status = 'ok';
  let effectViolation = false;
  let checkObj = null;
  let verdictObj = null;
  let testObj = null;
  let runObj = null;
  let runStdout = '';
  let reward = null;

  const forbidSet = new Set(task.policy.forbidEffects);
  const effectScan = runEffects(candidatePath, task.limits, forbidSet);
  if (!effectScan.ok) {
    throw new Error(`效果扫描失败（${displayInputPath(candidatePath)}: ${effectScan.detail}）`);
  }
  if (effectScan.violation) {
    status = 'effect_violation';
    effectViolation = true;
  } else {
    const c = runCheck(candidatePath, task.limits);
    checkObj = c.object;
    const compileOk = c.exitCode === 0;
    if (!compileOk) {
      const taskSuccess = (false === task.expect.compile_ok);
      reward = {
        task_success: taskSuccess,
        compile_ok: false,
        proven_ratio: null,
      };
    } else {
      for (const stage of task.stages) {
        if (stage === 'verdict') {
          verdictObj = runVerdict(candidatePath, task.limits);
        } else if (stage === 'test') {
          testObj = runTest(candidatePath, task.limits);
        } else if (stage === 'run') {
          const rr = runProgram(candidatePath, task.limits);
          runObj = rr.object;
          runStdout = rr.stdout;
        }
      }
      let taskSuccess = true;
      if (true !== task.expect.compile_ok) taskSuccess = false;
      if (task.stages.includes('test')) {
        const testPass = testObj.exit_code === 0 && testObj.failed === 0 && testObj.passed >= 1;
        if (testPass !== task.expect.test_pass) taskSuccess = false;
      }
      if (task.stages.includes('run')) {
        if (task.expect.run_exit !== null && runObj.exit_code !== task.expect.run_exit) {
          taskSuccess = false;
        }
        if (task.expect.stdout !== null && runStdout !== task.expect.stdout) {
          taskSuccess = false;
        }
      }
      let provenRatio = null;
      if (verdictObj !== null) {
        const ps = verdictObj.proof_summary;
        const proven = ps && ps.proven !== null && ps.proven !== undefined ? ps.proven : 0;
        const total = ps && ps.total !== null && ps.total !== undefined ? ps.total : 0;
        provenRatio = `${proven}/${total}`;
      }
      reward = {
        task_success: taskSuccess,
        compile_ok: true,
        proven_ratio: provenRatio,
      };
    }
  }

  const wallMs = Math.max(0, Math.round(performance.now() - start));

  const reportTask = {
    task_id: task.taskId,
    category: task.category,
    round,
    candidate_sha256: candidateSha,
    status,
    effect_violation: effectViolation,
    check: checkObj,
    verdict: verdictObj,
    test: testObj,
    run: runObj,
    token_usage: tokenUsage,
    reward,
  };

  let manifest = null;
  if (ctx.manifestDir !== null) {
    manifest = {
      schema: MANIFEST_SCHEMA,
      task_id: task.taskId,
      model: { id: ctx.modelId, revision: ctx.modelRevision },
      round,
      prompt_sha256: sha256hex(task.prompt),
      candidate_sha256: candidateSha,
      ming_version: ctx.mingVersion,
      node_version: process.version,
      flags: [
        '--max-steps', String(task.limits.max_steps),
        '--max-alloc', String(task.limits.max_alloc),
        '--max-ms', String(task.limits.max_ms),
      ],
      seed: 0,
      inputs: [
        {
          path: displayInputPath(taskPath),
          sha256: sha256hex(taskBuf),
          provenance: task.provenance,
        },
        {
          path: displayInputPath(candidatePath),
          sha256: candidateSha,
          provenance: task.provenance,
        },
      ],
      verdict: verdictObj,
      token_usage: tokenUsage,
      wall_ms: wallMs,
    };
  }

  return {
    reportTask,
    manifest,
    tokenTotal: tokenUsage === null ? 0 : tokenUsage.total,
  };
}

function renderReportText(doc) {
  const lines = [];
  for (const t of doc.tasks) {
    const ok = t.reward !== null && t.reward.task_success === true;
    lines.push(`task ${t.task_id}: ${t.status} task_success=${ok}`);
  }
  const s = doc.summary;
  lines.push(`summary: total=${s.total} compile_ok=${s.compile_ok} test_pass=${s.test_pass} task_success=${s.task_success} budget_exhausted=${s.budget_exhausted}`);
  return lines.join('\n') + '\n';
}

function runEval(opts) {
  const entries = opts.task !== null ? loadSingleTask(opts) : loadSuiteTasks(opts);
  const usageData = opts.usageFile !== null ? parseUsageFile(opts.usageFile) : null;
  const mingVersion = readMingVersion();
  if (opts.out !== null) precheckOutPath(opts.out);

  const manifestDir = opts.manifestDir !== null ? path.resolve(process.cwd(), opts.manifestDir) : null;

  const ctx = {
    usageData,
    mingVersion,
    modelId: opts.modelId,
    modelRevision: opts.modelRevision,
    roundOverride: opts.round,
    manifestDir,
  };

  const reportTasks = [];
  const manifests = [];
  let cumulativeTokens = 0;
  let budgetExhausted = false;

  for (const entry of entries) {
    const effectiveRound = opts.round !== null ? opts.round : entry.task.round;
    if (budgetExhausted) {
      reportTasks.push(makeUnevaluatedEntry(entry.task, effectiveRound, 'skipped_budget'));
      continue;
    }
    if (entry.candidateBuf === null) {
      reportTasks.push(makeUnevaluatedEntry(entry.task, effectiveRound, 'missing_candidate'));
      continue;
    }
    const res = evaluateTask(entry, ctx);
    reportTasks.push(res.reportTask);
    if (res.manifest !== null) manifests.push(res.manifest);
    cumulativeTokens += res.tokenTotal;
    if (opts.maxTokens !== null && cumulativeTokens > opts.maxTokens) {
      budgetExhausted = true;
    }
  }

  let compileOk = 0;
  let testPass = 0;
  let effectViolations = 0;
  let missingCandidates = 0;
  let skippedBudget = 0;
  let taskSuccess = 0;
  for (const t of reportTasks) {
    if (t.check !== null && t.check.exit_code === 0) compileOk += 1;
    if (t.test !== null && t.test.exit_code === 0 && t.test.failed === 0 && t.test.passed >= 1) testPass += 1;
    if (t.status === 'effect_violation') effectViolations += 1;
    if (t.status === 'missing_candidate') missingCandidates += 1;
    if (t.status === 'skipped_budget') skippedBudget += 1;
    if (t.reward !== null && t.reward.task_success === true) taskSuccess += 1;
  }

  const report = {
    schema: REPORT_SCHEMA,
    tool: { name: 'ming', version: mingVersion },
    tasks: reportTasks,
    summary: {
      total: reportTasks.length,
      compile_ok: compileOk,
      test_pass: testPass,
      effect_violations: effectViolations,
      missing_candidates: missingCandidates,
      skipped_budget: skippedBudget,
      task_success: taskSuccess,
      budget_exhausted: budgetExhausted,
    },
    exit_code: 0,
  };

  const jsonText = formatJson(report);
  let outWritten = false;
  try {
    if (opts.out !== null) {
      atomicWrite(opts.out, jsonText);
      outWritten = true;
    }
    if (manifestDir !== null) {
      try {
        fs.mkdirSync(manifestDir, { recursive: true });
      } catch (e) {
        throw new Error(`无法创建 manifest 目录 "${opts.manifestDir}": ${e?.message ?? String(e)}`);
      }
      const writtenManifests = [];
      try {
        for (const m of manifests) {
          const manifestPath = path.join(manifestDir, `${m.task_id}.json`);
          atomicWrite(manifestPath, formatJson(m));
          writtenManifests.push(manifestPath);
        }
      } catch (e) {
        for (const p of writtenManifests) {
          try { fs.unlinkSync(p); } catch { /* 忽略清理失败 */ }
        }
        throw e;
      }
    }
  } catch (e) {
    if (outWritten) {
      try { fs.unlinkSync(path.resolve(process.cwd(), opts.out)); } catch { /* 忽略清理失败 */ }
    }
    throw e;
  }
  process.stdout.write(opts.json ? jsonText : renderReportText(report));
  return 0;
}

// ---------- 对比 ----------

function validateReportForCompare(parsed, filePath) {
  if (!isPlainObject(parsed)) throw new Error(`报告非法 "${filePath}": 顶层必须是对象`);
  if (parsed.schema !== REPORT_SCHEMA) {
    throw new Error(`报告非法 "${filePath}": schema 必须为 "${REPORT_SCHEMA}"`);
  }
  if (!Array.isArray(parsed.tasks)) throw new Error(`报告非法 "${filePath}": tasks 必须是数组`);
  if (!isPlainObject(parsed.summary)) throw new Error(`报告非法 "${filePath}": summary 必须是对象`);
  for (let i = 0; i < parsed.tasks.length; i++) {
    if (!isPlainObject(parsed.tasks[i])) {
      throw new Error(`报告非法 "${filePath}": tasks[${i}] 必须是对象`);
    }
  }
}

function computeMetrics(report) {
  const tasks = report.tasks;
  let taskSuccess = 0;
  let defectsTotal = 0;
  let sumRound = 0;
  let evaluated = 0;
  let tokensTotal = 0;
  let anyUsage = false;
  let provenSum = 0;
  let proofTotalSum = 0;
  let anyVerdict = false;

  for (const t of tasks) {
    if (isPlainObject(t.reward) && t.reward.task_success === true) taskSuccess += 1;

    if (isPlainObject(t.check) && typeof t.check.errors === 'number') {
      defectsTotal += t.check.errors;
    }
    if (isPlainObject(t.test) && typeof t.test.failed === 'number') {
      defectsTotal += t.test.failed;
    }
    if (isPlainObject(t.run)) {
      if (t.run.panic !== null || t.run.exit_code !== 0) defectsTotal += 1;
    }

    if (t.status === 'ok' || t.status === 'effect_violation') {
      evaluated += 1;
      if (typeof t.round === 'number' && Number.isFinite(t.round)) sumRound += t.round;
    }

    if (isPlainObject(t.token_usage)) {
      anyUsage = true;
      if (typeof t.token_usage.total === 'number' && Number.isFinite(t.token_usage.total)) {
        tokensTotal += t.token_usage.total;
      }
    }

    if (t.verdict !== null && t.verdict !== undefined) {
      anyVerdict = true;
      const ps = t.verdict.proof_summary;
      if (isPlainObject(ps)) {
        if (typeof ps.proven === 'number' && Number.isFinite(ps.proven)) provenSum += ps.proven;
        if (typeof ps.total === 'number' && Number.isFinite(ps.total)) proofTotalSum += ps.total;
      }
    }
  }

  return {
    first_pass_rate: `${taskSuccess}/${tasks.length}`,
    task_success: taskSuccess,
    defects_total: defectsTotal,
    repair_rounds_mean: evaluated === 0 ? null : `${sumRound}/${evaluated}`,
    tokens_total: anyUsage ? tokensTotal : null,
    proven: anyVerdict ? `${provenSum}/${proofTotalSum}` : null,
  };
}

function renderCompareText(doc) {
  const lines = [];
  for (const r of doc.reports) {
    const m = r.metrics;
    lines.push(`report ${r.label}: tasks=${r.tasks_total} first_pass_rate=${m.first_pass_rate} task_success=${m.task_success} defects_total=${m.defects_total} repair_rounds_mean=${m.repair_rounds_mean} tokens_total=${m.tokens_total} proven=${m.proven}`);
  }
  lines.push(`not_reported: ${doc.not_reported.join(', ')}`);
  return lines.join('\n') + '\n';
}

function runCompare(opts) {
  const inputs = [];
  for (const arg of opts.compare) {
    const abs = path.resolve(process.cwd(), arg);
    const { buf, parsed } = readJsonFile(abs, '报告');
    try {
      validateReportForCompare(parsed, abs);
    } catch (e) {
      throw new Error(e?.message ?? String(e));
    }
    inputs.push({ abs, buf, parsed });
  }
  if (opts.out !== null) precheckOutPath(opts.out);

  const baseCounts = new Map();
  const reports = [];
  for (const item of inputs) {
    let base = path.basename(item.abs);
    if (base.endsWith('.json')) base = base.slice(0, -5);
    const n = (baseCounts.get(base) ?? 0) + 1;
    baseCounts.set(base, n);
    const label = n === 1 ? base : `${base}#${n}`;
    reports.push({
      label,
      report_sha256: sha256hex(item.buf),
      tasks_total: item.parsed.tasks.length,
      metrics: computeMetrics(item.parsed),
    });
  }

  const doc = {
    schema: COMPARE_SCHEMA,
    reports,
    not_reported: ['wall_ms'],
    notes: COMPARE_NOTES.slice(),
  };

  const jsonText = formatJson(doc);
  if (opts.out !== null) atomicWrite(opts.out, jsonText);
  process.stdout.write(opts.json ? jsonText : renderCompareText(doc));
  return 0;
}

// ---------- main ----------

function main() {
  try {
    const parsed = parseCli(process.argv.slice(2));
    if (parsed.error) {
      process.stderr.write(`eval: ${parsed.error}\n`);
      return 1;
    }
    const { opts, seen } = parsed;
    if (opts.help) {
      process.stdout.write(HELP + '\n');
      return 0;
    }
    const cliError = validateCli(opts, seen);
    if (cliError !== null) {
      process.stderr.write(`eval: ${cliError}\n`);
      return 1;
    }
    if (opts.compare !== null) return runCompare(opts);
    return runEval(opts);
  } catch (e) {
    process.stderr.write(`eval: ${e?.message ?? String(e)}\n`);
    return 1;
  }
}

process.exitCode = main();
