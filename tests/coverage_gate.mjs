#!/usr/bin/env node
// tests/coverage_gate.mjs — P1-2 覆盖率棘轮门禁(零依赖;node >=18)。
//
// 用法:
//   node tests/coverage_gate.mjs <current-coverage.json> [baseline.json] [--json]
//   node tests/coverage_gate.mjs <current-coverage.json> [baseline.json] --write-baseline
//
// 输入:
//   current-coverage.json = `node tests/coverage.mjs --json` 的完整输出(meta/files/summary)。
//   baseline.json         = tests/coverage.baseline.json(schema ming-coverage-baseline/1;
//                           含 version/date/node/platform/files,由 --write-baseline 生成);
//                           省略时默认 tests/coverage.baseline.json(相对仓库根)。
//
// 规则(确定性,无时间/随机依赖):
//   - 逐文件比较行(line)与函数(func)覆盖率:用 covered/total 交叉相乘做精确有理数比较
//     (cur.covered * base.total < base.covered * cur.total 即退化),不受 pct 四舍五入影响;
//   - 环境身份校验(不设覆盖率容差): current.meta.platform ≠ baseline.platform,或 Node 主版本不同
//     → FAIL [ENV_MISMATCH],提示在匹配环境重测并 --write-baseline;
//   - 任一基线文件在当前结果中缺失 → FAIL;
//   - 任一文件 line 或 func 比率低于基线 → FAIL(列出 file / base / current / 差额);
//   - 当前结果出现基线未登记的文件,或仓库 src/*.js 出现基线未登记的新文件 → FAIL
//     (提示用 --write-baseline 刷新基线);
//   - 当前 coverage JSON 必须是成功完成的插桩运行(meta.runExitCode===0、runTimedOut===false、
//     error===null),否则按输入错误 FAIL;基线缺失/损坏/schema 不符 → FAIL;
//     meta.parseFailures 仅信息字段(测试主动终止的子进程可能留下截断 JSON,聚合跳过并计数);
//   - 通过时输出汇总(文件数、最低行覆盖文件、最低函数覆盖文件)。
//
// 退出码:0 通过(或 --write-baseline 成功);1 退化/输入错误/用法错误。
// 导出纯函数:compareCoverage / makeBaseline / validateCurrentPayload / validateBaselinePayload。
//
// 基线刷新(仅在确有全量实测后):
//   node tests/coverage_gate.mjs <fresh-coverage.json> --write-baseline
//   随后同步 docs/coverage-baseline.md 的全表与状态行(docs_check 第 12 项校验状态行)。

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_BASELINE = path.join(ROOT, 'tests', 'coverage.baseline.json');
const SRC_DIR = path.join(ROOT, 'src');

export const BASELINE_SCHEMA = 'ming-coverage-baseline/1';
export const GATE_SCHEMA = 'ming-coverage-gate/1';

const isNonNegInt = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isFileLabel = (f) => typeof f === 'string' && /^[A-Za-z0-9_.-]+\.js$/.test(f) && !f.includes('..');
const pctOf = (covered, total) => (total === 0 ? 0 : Math.round((covered / total) * 1000) / 10);
const ratioOf = (m) => (m.total === 0 ? 0 : m.covered / m.total);
const fmtPct = (m) => `${pctOf(m.covered, m.total).toFixed(1)}%(${m.covered}/${m.total})`;

function normMetric(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (isNonNegInt(raw.covered) && isNonNegInt(raw.total) && raw.covered <= raw.total) {
    return { covered: raw.covered, total: raw.total, pct: pctOf(raw.covered, raw.total) };
  }
  return null;
}

function metricNamesLine(entry) {
  return normMetric(entry?.lines) ?? normMetric(entry?.line);
}
function metricNamesFunc(entry) {
  return normMetric(entry?.functions) ?? normMetric(entry?.func);
}
// 精确退化判定:cur < base。ratio total=0 定义为 0(与 pctOf/ratioOf 一致),
// 因此 base>0 而 current.total=0 也算退化(不能只靠交叉相乘:0*total < covered*0 为假)。
function isDrop(bm, cm) {
  if (bm.total === 0) return false;
  if (cm.total === 0) return bm.covered > 0;
  return cm.covered * bm.total < bm.covered * cm.total;
}

// ---------- 校验 ----------
export function validateCurrentPayload(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, errors: ['current coverage 顶层必须是 JSON 对象'], files: null, meta: null };
  }
  const meta = obj.meta;
  if (!meta || typeof meta !== 'object') {
    errors.push('current coverage 缺少 meta 对象');
  } else {
    if (meta.runExitCode !== 0) errors.push(`current coverage 插桩运行未成功: meta.runExitCode=${JSON.stringify(meta.runExitCode)}(期望 0)`);
    if (meta.runTimedOut !== false) errors.push(`current coverage 插桩运行超时标记异常: meta.runTimedOut=${JSON.stringify(meta.runTimedOut)}(期望 false)`);
    if (meta.error !== null) errors.push(`current coverage 聚合错误: meta.error=${JSON.stringify(meta.error)}(期望 null)`);
    if (typeof meta.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(meta.date)) errors.push('current coverage meta.date 缺失或格式非 YYYY-MM-DD');
    if (typeof meta.node !== 'string' || meta.node === '') errors.push('current coverage meta.node 缺失');
    if (typeof meta.platform !== 'string' || meta.platform === '') errors.push('current coverage meta.platform 缺失(需 coverage.mjs 实测输出的 platform)');
    // 注:meta.parseFailures 仅作信息字段(被测试主动终止的子进程可能留下截断的 coverage JSON,
    // aggregateCoverage 跳过并计数,不影响其余完整数据的聚合;不据此判无效)。
  }
  if (!Array.isArray(obj.files) || obj.files.length === 0) {
    errors.push('current coverage 缺少非空 files 数组');
  }
  const files = new Map();
  if (Array.isArray(obj.files)) {
    for (let i = 0; i < obj.files.length; i++) {
      const e = obj.files[i];
      if (!e || typeof e !== 'object') { errors.push(`current files[${i}] 不是对象`); continue; }
      if (!isFileLabel(e.file)) { errors.push(`current files[${i}].file 非法: ${JSON.stringify(e.file)}`); continue; }
      if (files.has(e.file)) { errors.push(`current files 文件重复: ${e.file}`); continue; }
      const line = normMetric(e.lines);
      const func = normMetric(e.functions);
      if (!line) { errors.push(`current files[${e.file}].lines 缺失或非法(需 covered/total 非负整数且 covered<=total)`); continue; }
      if (!func) { errors.push(`current files[${e.file}].functions 缺失或非法(需 covered/total 非负整数且 covered<=total)`); continue; }
      files.set(e.file, { line, func });
    }
  }
  if (errors.length > 0) return { ok: false, errors, files: null, meta: null };
  return { ok: true, errors: [], files, meta };
}

export function validateBaselinePayload(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, errors: ['baseline 顶层必须是 JSON 对象'], files: null, meta: null };
  }
  if (obj.schema !== BASELINE_SCHEMA) {
    errors.push(`baseline schema 不符: 期望 ${BASELINE_SCHEMA}, 实际 ${JSON.stringify(obj.schema)}`);
  }
  if (typeof obj.version !== 'string' || obj.version === '') errors.push('baseline.version 缺失');
  if (typeof obj.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(obj.date)) errors.push('baseline.date 缺失或格式非 YYYY-MM-DD');
  if (typeof obj.node !== 'string' || obj.node === '') errors.push('baseline.node 缺失');
  if (typeof obj.platform !== 'string' || obj.platform === '') errors.push('baseline.platform 缺失(用 --write-baseline 生成/刷新基线)');
  if (!Array.isArray(obj.files) || obj.files.length === 0) {
    errors.push('baseline 缺少非空 files 数组');
  }
  const files = new Map();
  if (Array.isArray(obj.files)) {
    for (let i = 0; i < obj.files.length; i++) {
      const e = obj.files[i];
      if (!e || typeof e !== 'object') { errors.push(`baseline files[${i}] 不是对象`); continue; }
      if (!isFileLabel(e.file)) { errors.push(`baseline files[${i}].file 非法: ${JSON.stringify(e.file)}`); continue; }
      if (files.has(e.file)) { errors.push(`baseline files 文件重复: ${e.file}`); continue; }
      const line = metricNamesLine(e);
      const func = metricNamesFunc(e);
      if (!line) { errors.push(`baseline files[${e.file}].line 缺失或非法(需 covered/total 非负整数且 covered<=total)`); continue; }
      if (!func) { errors.push(`baseline files[${e.file}].func 缺失或非法(需 covered/total 非负整数且 covered<=total)`); continue; }
      files.set(e.file, { line, func });
    }
  }
  if (errors.length > 0) return { ok: false, errors, files: null, meta: null };
  return {
    ok: true,
    errors: [],
    files,
    meta: { version: obj.version, date: obj.date, node: obj.node, platform: obj.platform },
  };
}

// ---------- 比较(纯函数) ----------
// 返回 { schema, ok, failures, summary, environment, baseline:{version,date,node,platform,files}, current:{files} }。
// opts.srcFiles: 可选,仓库 src/*.js 实际文件列表(用于发现"新文件甚至未被当前运行加载"的情形)。
// 环境校验(不设覆盖率容差): current.platform 必须等于 baseline.platform 且 Node 主版本相同,
// 否则 ENV_MISMATCH(提示在匹配环境重测并 --write-baseline)。
export function compareCoverage(currentObj, baselineObj, opts = {}) {
  const cur = validateCurrentPayload(currentObj);
  const base = validateBaselinePayload(baselineObj);
  const failures = [];
  if (!base.ok) {
    for (const msg of base.errors) failures.push({ code: 'BASELINE_INVALID', message: `基线无效: ${msg}` });
  }
  if (!cur.ok) {
    for (const msg of cur.errors) failures.push({ code: 'CURRENT_INVALID', message: `当前结果无效: ${msg}` });
  }
  if (!cur.ok || !base.ok) {
    return {
      schema: GATE_SCHEMA,
      ok: false,
      failures,
      baseline: base.ok ? { version: base.meta.version, date: base.meta.date, node: base.meta.node, platform: base.meta.platform, files: base.files.size } : null,
      current: cur.ok ? { files: cur.files.size } : null,
      summary: null,
      environment: null,
    };
  }

  const HINT = '请用实测全量结果刷新基线: node tests/coverage_gate.mjs <current-coverage.json> --write-baseline';
  const nodeMajor = (v) => { const m = /^v?(\d+)/.exec(String(v)); return m ? m[1] : null; };
  const environment = {
    baseline: { platform: base.meta.platform, node: base.meta.node },
    current: { platform: cur.meta.platform, node: cur.meta.node },
    coverageJsonFiles: isNonNegInt(cur.meta.coverageJsonFiles) ? cur.meta.coverageJsonFiles : null,
    parseFailures: isNonNegInt(cur.meta.parseFailures) ? cur.meta.parseFailures : null,
    entrySkips: isNonNegInt(cur.meta.entrySkips) ? cur.meta.entrySkips : null,
  };
  const ENV_HINT = '覆盖率棘轮不设容差: 请在基线同平台/同 Node 大版本环境重测,再用 --write-baseline 刷新基线(见 docs/coverage-baseline.md 刷新流程)';
  if (base.meta.platform !== cur.meta.platform) {
    failures.push({
      code: 'ENV_MISMATCH',
      message: `运行平台不一致: baseline=${base.meta.platform} → current=${cur.meta.platform}。${ENV_HINT}`,
    });
  }
  const baseMajor = nodeMajor(base.meta.node), curMajor = nodeMajor(cur.meta.node);
  if (baseMajor === null || curMajor === null || baseMajor !== curMajor) {
    failures.push({
      code: 'ENV_MISMATCH',
      message: `Node 大版本不一致: baseline=${base.meta.node} → current=${cur.meta.node}(要求同主版本)。${ENV_HINT}`,
    });
  }
  const names = [...base.files.keys()].sort();
  for (const name of names) {
    const b = base.files.get(name);
    const c = cur.files.get(name);
    if (!c) {
      failures.push({
        code: 'MISSING_IN_CURRENT',
        file: name,
        message: `${name}: 基线文件在当前覆盖率结果中缺失(base line ${fmtPct(b.line)}, func ${fmtPct(b.func)})`,
      });
      continue;
    }
    for (const [kind, key, label] of [['LINE_DROP', 'line', '行覆盖'], ['FUNC_DROP', 'func', '函数覆盖']]) {
      const bm = b[key];
      const cm = c[key];
      if (isDrop(bm, cm)) {
        const deltaPp = Math.round((ratioOf(cm) - ratioOf(bm)) * 1000) / 10;
        failures.push({
          code: kind,
          file: name,
          metric: key,
          baseline: bm,
          current: cm,
          deltaPp,
          message: `${name}: ${label}低于基线 —— base ${fmtPct(bm)} → current ${fmtPct(cm)}(${deltaPp >= 0 ? '+' : ''}${deltaPp.toFixed(1)}pp)`,
        });
      }
    }
  }
  // 当前结果中基线未登记的文件(新文件/改名)
  const currentNames = [...cur.files.keys()].sort();
  for (const name of currentNames) {
    if (!base.files.has(name)) {
      failures.push({
        code: 'NEW_FILE',
        file: name,
        message: `${name}: 当前覆盖率结果包含基线未登记的文件(新增/改名未入基线)。${HINT}`,
      });
    }
  }
  // 仓库 src/*.js 中基线未登记的新文件(即使当前运行尚未加载到它也必须阻止)
  if (Array.isArray(opts.srcFiles)) {
    for (const name of [...new Set(opts.srcFiles)].sort()) {
      if (!base.files.has(name) && !cur.files.has(name)) {
        failures.push({
          code: 'NEW_SRC_FILE',
          file: name,
          message: `${name}: src/ 存在基线未登记的新文件(当前覆盖率结果也未包含它)。${HINT}`,
        });
      }
    }
  }

  // 汇总:通过时报告最低行/最低函数覆盖文件(按精确比率,平手按文件名)
  let lowLine = null, lowFunc = null;
  for (const name of currentNames) {
    const c = cur.files.get(name);
    if (!lowLine || ratioOf(c.line) < ratioOf(lowLine.metric)
      || (ratioOf(c.line) === ratioOf(lowLine.metric) && name < lowLine.file)) {
      lowLine = { file: name, metric: c.line };
    }
    if (!lowFunc || ratioOf(c.func) < ratioOf(lowFunc.metric)
      || (ratioOf(c.func) === ratioOf(lowFunc.metric) && name < lowFunc.file)) {
      lowFunc = { file: name, metric: c.func };
    }
  }
  const summary = {
    baselineFiles: base.files.size,
    currentFiles: cur.files.size,
    lowestLine: lowLine ? { file: lowLine.file, ...lowLine.metric } : null,
    lowestFunc: lowFunc ? { file: lowFunc.file, ...lowFunc.metric } : null,
  };
  return {
    schema: GATE_SCHEMA,
    ok: failures.length === 0,
    failures,
    baseline: { version: base.meta.version, date: base.meta.date, node: base.meta.node, platform: base.meta.platform, files: base.files.size },
    current: { files: cur.files.size },
    summary,
    environment,
  };
}

// ---------- 由当前实测结果生成基线(schema ming-coverage-baseline/1) ----------
export function makeBaseline(currentObj, opts = {}) {
  const cur = validateCurrentPayload(currentObj);
  if (!cur.ok) throw new Error(`无法写入基线: ${cur.errors.join('; ')}`);
  const version = opts.version;
  if (typeof version !== 'string' || version === '') throw new Error('无法写入基线: 缺少 version(package.json version)');
  const date = opts.date ?? currentObj.meta.date;
  const sorted = [...cur.files.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const files = sorted.map(([file, m]) => ({
    file,
    line: { covered: m.line.covered, total: m.line.total, pct: m.line.pct },
    func: { covered: m.func.covered, total: m.func.total, pct: m.func.pct },
  }));
  const sum = (key) => files.reduce((acc, f) => ({
    covered: acc.covered + f[key].covered,
    total: acc.total + f[key].total,
  }), { covered: 0, total: 0 });
  const lineSum = sum('line'), funcSum = sum('func');
  const m = currentObj.meta;
  return {
    schema: BASELINE_SCHEMA,
    version,
    date,
    node: m.node,
    platform: m.platform,
    tool: m.tool ?? null,
    caliber: m.caliber ?? null,
    run: {
      mode: m.runMode ?? null,
      exitCode: m.runExitCode,
      timedOut: m.runTimedOut,
      summary: m.runSummary ?? null,
      runMs: m.runMs ?? null,
    },
    summary: {
      files: files.length,
      line: { ...lineSum, pct: pctOf(lineSum.covered, lineSum.total) },
      func: { ...funcSum, pct: pctOf(funcSum.covered, funcSum.total) },
    },
    files,
  };
}

// ---------- 输出 ----------
function envLine(env) {
  if (!env || !env.baseline || !env.current) return null;
  const extra = [];
  if (env.coverageJsonFiles !== null) extra.push(`coverage JSON ${env.coverageJsonFiles} 个`);
  if (env.parseFailures !== null) extra.push(`解析失败 ${env.parseFailures}(被终止子进程截断 JSON,跳过并计数;信息性,不阻断)`);
  if (env.entrySkips !== null) extra.push(`条目跳过 ${env.entrySkips}`);
  return `  环境: 基线 ${env.baseline.platform}/${env.baseline.node} · 当前 ${env.current.platform}/${env.current.node}${extra.length > 0 ? ` · ${extra.join(', ')}` : ''}`;
}

function humanReport(result, paths) {
  const lines = [];
  if (result.ok) {
    lines.push('coverage gate: PASS');
    lines.push(`  基线: ${paths.baseline}${result.baseline ? `(v${result.baseline.version}, ${result.baseline.date}, ${result.baseline.platform}/${result.baseline.node}, ${result.baseline.files} 文件)` : ''}`);
    lines.push(`  当前: ${paths.current}(${result.current?.files ?? 0} 文件)`);
    const env = envLine(result.environment);
    if (env) lines.push(env);
    const s = result.summary;
    if (s) {
      lines.push(`  检查: ${s.baselineFiles} 个基线文件全部在位,行/函数覆盖率均不低于基线(无一退化)`);
      if (s.lowestLine) lines.push(`  最低行覆盖: ${s.lowestLine.file} ${fmtPct(s.lowestLine)}`);
      if (s.lowestFunc) lines.push(`  最低函数覆盖: ${s.lowestFunc.file} ${fmtPct(s.lowestFunc)}`);
    }
    return lines.join('\n');
  }
  lines.push('coverage gate: FAIL');
  const env = envLine(result.environment);
  if (env) lines.push(env);
  for (const f of result.failures) lines.push(`  ✗ [${f.code}] ${f.message}`);
  lines.push(`  失败项: ${result.failures.length}`);
  return lines.join('\n');
}

function failResult(code, message, extra = {}) {
  return { schema: GATE_SCHEMA, ok: false, failures: [{ code, message }], summary: null, ...extra };
}

function readJsonFile(file, label) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return { ok: false, error: `${label} 读取失败: ${file} (${e && e.code ? e.code : String(e)})` };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    return { ok: false, error: `${label} JSON 解析失败: ${file} (${String(e.message ?? e).slice(0, 200)})` };
  }
}

const USAGE = [
  '用法: node tests/coverage_gate.mjs <current-coverage.json> [baseline.json] [--json]',
  '      node tests/coverage_gate.mjs <current-coverage.json> [baseline.json] --write-baseline',
  '  baseline.json 省略时默认 tests/coverage.baseline.json',
  '  --json           输出结构化结果(ming-coverage-gate/1)',
  '  --write-baseline 由当前实测结果(须成功全量运行)生成基线 JSON',
  '  --help           显示本帮助',
].join('\n');

function main(argv) {
  const flags = new Set();
  const positional = [];
  const earlyJson = argv.includes('--json');
  for (const a of argv) {
    if (a === '--json' || a === '--write-baseline' || a === '--help' || a === '-h') flags.add(a === '-h' ? '--help' : a);
    else if (a.startsWith('--')) {
      const res = failResult('USAGE', `未知旗标: ${a}\n${USAGE}`);
      if (earlyJson) console.log(JSON.stringify(res, null, 2));
      else console.error(`coverage gate: FAIL\n  ✗ [USAGE] ${res.failures[0].message}`);
      process.exitCode = 1;
      return;
    } else positional.push(a);
  }
  if (flags.has('--help')) {
    console.log(USAGE);
    process.exitCode = 0;
    return;
  }
  const wantJson = flags.has('--json');
  const emit = (result, paths) => {
    if (wantJson) console.log(JSON.stringify(result, null, 2));
    else if (result.ok) console.log(humanReport(result, paths));
    else console.error(humanReport(result, paths));
    process.exitCode = result.ok ? 0 : 1;
  };

  if (positional.length < 1 || positional.length > 2) {
    const res = failResult('USAGE', `参数个数错误(需要 1–2 个位置参数,收到 ${positional.length})\n${USAGE}`);
    if (wantJson) console.log(JSON.stringify(res, null, 2));
    else console.error(`coverage gate: FAIL\n  ✗ [USAGE] ${res.failures[0].message}`);
    process.exitCode = 1;
    return;
  }
  const currentPath = path.resolve(positional[0]);
  const baselinePath = path.resolve(positional[1] ?? DEFAULT_BASELINE);
  const paths = { current: currentPath, baseline: baselinePath };

  const curRead = readJsonFile(currentPath, 'current coverage');
  if (!curRead.ok) {
    emit(failResult('INPUT_READ', curRead.error), paths);
    return;
  }

  if (flags.has('--write-baseline')) {
    let pkgVersion = null;
    try {
      pkgVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
    } catch { /* 下方 makeBaseline 报缺 version */ }
    let baseline;
    try {
      baseline = makeBaseline(curRead.value, { version: pkgVersion });
    } catch (e) {
      emit(failResult('CURRENT_INVALID', String(e.message ?? e)), paths);
      return;
    }
    try {
      fs.writeFileSync(baselinePath, JSON.stringify(baseline, null, 2) + '\n', 'utf8');
    } catch (e) {
      emit(failResult('BASELINE_WRITE', `基线写入失败: ${baselinePath} (${String(e.message ?? e).slice(0, 200)})`), paths);
      return;
    }
    const res = {
      schema: GATE_SCHEMA,
      ok: true,
      wrote: baselinePath,
      baseline: { version: baseline.version, date: baseline.date, node: baseline.node, platform: baseline.platform, files: baseline.files.length },
      summary: baseline.summary,
      failures: [],
    };
    if (wantJson) console.log(JSON.stringify(res, null, 2));
    else {
      console.log(`coverage gate: 基线已写入 ${baselinePath}`);
      console.log(`  schema ${BASELINE_SCHEMA} · v${baseline.version} · ${baseline.date} · ${baseline.platform}/${baseline.node} · ${baseline.files.length} 文件`);
      console.log(`  合计 行 ${fmtPct(baseline.summary.line)} / 函数 ${fmtPct(baseline.summary.func)}`);
    }
    process.exitCode = 0;
    return;
  }

  const baseRead = readJsonFile(baselinePath, 'baseline');
  if (!baseRead.ok) {
    emit(failResult('BASELINE_READ', baseRead.error, { baselinePath }), paths);
    return;
  }
  let srcFiles = [];
  try {
    srcFiles = fs.readdirSync(SRC_DIR).filter((f) => f.endsWith('.js'));
  } catch { /* src 目录不可读时跳过新增文件扫描;current/baseline 比较仍执行 */ }
  const result = compareCoverage(curRead.value, baseRead.value, { srcFiles });
  emit(result, paths);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    const res = failResult('INTERNAL', `门禁内部异常: ${String(e && e.stack ? e.stack : e).slice(0, 500)}`);
    if (process.argv.includes('--json')) console.log(JSON.stringify(res, null, 2));
    else console.error(`coverage gate: FAIL\n  ✗ [INTERNAL] ${res.failures[0].message}`);
    process.exitCode = 1;
  }
}
