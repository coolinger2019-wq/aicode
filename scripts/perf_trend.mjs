#!/usr/bin/env node
// scripts/perf_trend.mjs — P1-D(P1-6) 性能趋势相对阈值检查(零依赖;node >=18)。
//
// 用法:
//   node scripts/perf_trend.mjs <current.json> [baseline.json]
//        [--threshold <pct=20>] [--warn-only] [--json]
//   node scripts/perf_trend.mjs --self-test
//   node scripts/perf_trend.mjs --help
//
// 输入形状(两份 JSON 均可):
//   - `node bin/ming.js perf --json` 输出:{date,node,ming,quick,metrics:{...},limits,gate}
//     (无 schema 字段;metrics 在顶层);
//   - `tests/perf.baseline.json`:{schema:"ming-perf-baseline-v1",...,metrics:{...},budgets,limits};
//   - 兼容 `{current:{metrics:{...}}}` / `{baseline:{metrics:{...}}}` 包装与扁平的顶层数值 metric 对象。
//   `schema` 字段若存在,必须是 `ming-perf-baseline-v1`(其它值 → exit 2)。
//
// 规则(确定性,无时间/随机依赖):
//   - 对两份输入 metric 键的并集排序逐个比较;共有有限数值且 baseline > 0 时
//     deltaPct = (current - baseline) / baseline * 100(展示保留两位小数,比较用原始值);
//     P4-0 新增 10 项(缓存命中/MCP warm/web·AOT·native 体积/RSS)自动纳入同一比较;
//     null/缺失指标(如无编译器时 native_*_kb 为 null)→ skip 并带 reason;
//   - deltaPct > --threshold(默认 20,严格大于;等于阈值不算退化)→ status "regress";
//     否则 "ok";
//   - baseline 缺失/非数值/<=0,或 current 缺失/非有限数值 → status "skip" 并带 reason;
//   - 默认存在任一 regress → exit 1;--warn-only 仍输出 WARN/status "regress" 但 exit 0;
//   - 输入缺失/JSON 损坏/schema 不符/无可比较 metric/参数错误 → stderr 具名错误,exit 2;
//     --json 模式下成功时 stdout 仅一个 JSON 文档(schema "ming-perf-trend-v1"),错误只走 stderr。
//
// 退出码:0 = 无退化(--warn-only 下恒为 0);1 = 存在退化且非 --warn-only;2 = 输入/参数错误。
// 说明:跨机/跨 Node 版本比较仅适合作趋势 WARN(CI 用 --warn-only 不阻断);真实阈值由同机使用
//       (默认 FAIL 模式)或同 runner 类历史基线承担。

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SCRIPT), '..');
const DEFAULT_BASELINE = path.join(ROOT, 'tests', 'perf.baseline.json');
const DEFAULT_THRESHOLD = 20;
const BASELINE_SCHEMA = 'ming-perf-baseline-v1';
const TREND_SCHEMA = 'ming-perf-trend-v1';
const KNOWN_FLAGS = new Set(['--warn-only', '--json', '--help', '--self-test']);
const META_KEYS = new Set(['schema', 'date', 'node', 'ming', 'quick', 'budgets', 'limits', 'gate']);

const HELP = `perf_trend — Ming 性能 JSON 相对基线趋势检查(零依赖)

用法:
  node scripts/perf_trend.mjs <current.json> [baseline.json] [--threshold <pct=20>] [--warn-only] [--json]
  node scripts/perf_trend.mjs --self-test
  node scripts/perf_trend.mjs --help

参数:
  <current.json>       当前性能 JSON(如 node bin/ming.js perf --quick --json > perf-current.json)
  [baseline.json]      基线 JSON(缺省 <仓库根>/tests/perf.baseline.json)
  --threshold <pct>    相对退化阈值百分比(默认 ${DEFAULT_THRESHOLD},须为有限非负数;delta% 严格大于才算退化)
  --warn-only          存在退化仍打印 WARN/JSON status "regress",但 exit 0(供跨机 CI 使用)
  --json               stdout 仅输出确定性 JSON(schema "${TREND_SCHEMA}")
  --self-test          运行内置正/负例自检(临时文件;不改仓库)
  --help               显示本帮助

输入形状(两份均可):
  - ming perf --json 输出:{date,node,ming,quick,metrics:{...},limits,gate}(无 schema)
  - 基线文件:{schema:"${BASELINE_SCHEMA}",...,metrics:{...},budgets,limits}
  - 兼容 {current:{metrics:{...}}} / {baseline:{metrics:{...}}} 包装,以及扁平的顶层数值 metric 对象
  - schema 字段若存在必须为 "${BASELINE_SCHEMA}";否则报错

判定:
  对两份 metric 键并集(按名排序)比较(P4-0 新增指标自动纳入;null/缺失 → skip);
  deltaPct = (current - baseline) / baseline * 100;
  baseline 缺失/非数值/<=0 或 current 缺失/非有限数值 → skip(带 reason);
  deltaPct > threshold → regress;否则 ok。

退出码:
  0 = 无退化(或 --warn-only 下有退化)
  1 = 存在退化且未指定 --warn-only
  2 = 参数错误/文件缺失/JSON 损坏/schema 不符/无可用 metric

边界:性能数字是特定机器/版本的一次测量(stability N1);跨机/跨 Node 比较仅作趋势 WARN,
不构成性能承诺。CI perf-trend job 使用 --warn-only 并上传 artifact。`;

class InputError extends Error {}

function parseArgv(argv) {
  const opts = { current: null, baseline: null, threshold: DEFAULT_THRESHOLD, warnOnly: false, json: false, help: false, selfTest: false };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { opts.help = true; continue; }
    if (a === '--self-test') { opts.selfTest = true; continue; }
    if (KNOWN_FLAGS.has(a)) {
      if (a === '--warn-only') opts.warnOnly = true;
      else if (a === '--json') opts.json = true;
      continue;
    }
    if (a === '--threshold' || a.startsWith('--threshold=')) {
      let raw;
      if (a === '--threshold') {
        if (i + 1 >= argv.length) throw new InputError('--threshold 需要一个数值参数');
        raw = argv[++i];
      } else {
        raw = a.slice('--threshold='.length);
      }
      if (raw === '' || !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(raw)) {
        throw new InputError(`--threshold 不是合法数值: "${raw}"`);
      }
      const t = Number(raw);
      if (!Number.isFinite(t) || t < 0) throw new InputError(`--threshold 须为有限非负数: "${raw}"`);
      opts.threshold = t;
      continue;
    }
    if (a.startsWith('-')) throw new InputError(`未知参数: "${a}"(用 --help 查看用法)`);
    positional.push(a);
  }
  if (positional.length > 2) throw new InputError(`多余的位置参数: ${positional.slice(2).join(' ')}`);
  if (positional.length >= 1) opts.current = positional[0];
  if (positional.length === 2) opts.baseline = positional[1];
  return opts;
}

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

// 从文档中规范化出 metrics 对象。显式兼容:
//   顶层 metrics / current.metrics / baseline.metrics / 扁平顶层数值 metric 对象。
function extractMetrics(doc, label) {
  if (!isPlainObject(doc)) throw new InputError(`${label}: 顶层必须是 JSON 对象`);
  if (doc.schema !== undefined && doc.schema !== BASELINE_SCHEMA) {
    throw new InputError(`${label}: schema 不符(期望 "${BASELINE_SCHEMA}",实际 ${JSON.stringify(doc.schema)})`);
  }
  if (doc.metrics !== undefined) {
    if (!isPlainObject(doc.metrics)) throw new InputError(`${label}: "metrics" 必须是对象`);
    if (!Object.keys(doc.metrics).length) throw new InputError(`${label}: "metrics" 为空`);
    return { metrics: doc.metrics, meta: metaOf(doc) };
  }
  for (const wrapKey of ['current', 'baseline']) {
    const wrap = doc[wrapKey];
    if (isPlainObject(wrap)) {
      if (wrap.schema !== undefined && wrap.schema !== BASELINE_SCHEMA) {
        throw new InputError(`${label}: ${wrapKey}.schema 不符(期望 "${BASELINE_SCHEMA}",实际 ${JSON.stringify(wrap.schema)})`);
      }
      if (wrap.metrics !== undefined) {
        if (!isPlainObject(wrap.metrics)) throw new InputError(`${label}: "${wrapKey}.metrics" 必须是对象`);
        if (!Object.keys(wrap.metrics).length) throw new InputError(`${label}: "${wrapKey}.metrics" 为空`);
        return { metrics: wrap.metrics, meta: metaOf({ ...doc, ...wrap }) };
      }
    }
  }
  // 扁平顶层数值 metric 对象(如 {"check_50k_ms": 420, "startup_ms": 100})。
  const flat = {};
  for (const [k, v] of Object.entries(doc)) {
    if (META_KEYS.has(k)) continue;
    if (isNum(v)) flat[k] = v;
  }
  if (!Object.keys(flat).length) {
    throw new InputError(`${label}: 无可识别 metrics(需顶层 metrics / current.metrics / baseline.metrics 或顶层数值 metric)`);
  }
  return { metrics: flat, meta: metaOf(doc) };
}

function metaOf(doc) {
  const out = {};
  for (const k of ['date', 'node', 'ming', 'quick']) {
    if (doc[k] !== undefined) out[k] = doc[k];
  }
  return out;
}

function readJsonFile(file, label) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    throw new InputError(`${label}: 无法读取文件 "${file}" (${e && e.code ? e.code : e.message})`);
  }
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    throw new InputError(`${label}: JSON 解析失败 "${file}": ${e.message}`);
  }
  return extractMetrics(doc, label);
}

function round2(x) {
  return Math.round(x * 100) / 100;
}

// 纯比较函数(供 CLI 与 --self-test 复用)。
export function compareMetrics(baseMetrics, curMetrics, thresholdPct) {
  const names = [...new Set([...Object.keys(baseMetrics), ...Object.keys(curMetrics)])].sort();
  const rows = [];
  const summary = { total: names.length, ok: 0, regress: 0, skip: 0 };
  const regressions = [];
  for (const metric of names) {
    const hasBase = Object.prototype.hasOwnProperty.call(baseMetrics, metric);
    const hasCur = Object.prototype.hasOwnProperty.call(curMetrics, metric);
    const base = hasBase ? baseMetrics[metric] : undefined;
    const cur = hasCur ? curMetrics[metric] : undefined;
    let status;
    let reason;
    let deltaPct = null;
    if (!hasBase) { status = 'skip'; reason = 'baseline-missing'; }
    else if (!isNum(base)) { status = 'skip'; reason = 'baseline-non-numeric'; }
    else if (base <= 0) { status = 'skip'; reason = 'baseline-non-positive'; }
    else if (!hasCur) { status = 'skip'; reason = 'current-missing'; }
    else if (!isNum(cur)) { status = 'skip'; reason = 'current-non-numeric'; }
    else {
      const rawDelta = ((cur - base) / base) * 100;
      deltaPct = round2(rawDelta);
      if (rawDelta > thresholdPct) { status = 'regress'; regressions.push(metric); }
      else status = 'ok';
    }
    summary[status]++;
    const row = { metric, base: hasBase ? base : null, current: hasCur ? cur : null, deltaPct, status };
    if (reason) row.reason = reason;
    rows.push(row);
  }
  return { rows, summary, regressions };
}

function fmtNum(v) {
  return isNum(v) ? String(v) : (v === null || v === undefined ? '-' : String(v));
}

function fmtDelta(v) {
  if (!isNum(v)) return '-';
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function renderHuman(report) {
  const lines = [];
  lines.push(`perf_trend — 当前 vs 基线(阈值 +${report.thresholdPct}%${report.warnOnly ? ';--warn-only' : ''})`);
  lines.push(`  基线: ${report.baseline.file}${report.baseline.ming ? ` (ming ${report.baseline.ming}, node ${report.baseline.node ?? '?'})` : ''}`);
  lines.push(`  当前: ${report.current.file}${report.current.ming ? ` (ming ${report.current.ming}, node ${report.current.node ?? '?'})` : ''}`);
  const cols = ['metric', 'baseline', 'current', 'delta%', 'status'];
  const rows = report.metrics.map((r) => {
    let st;
    if (r.status === 'regress') st = report.warnOnly ? 'WARN' : 'REGRESS';
    else if (r.status === 'skip') st = `skip (${r.reason})`;
    else st = 'ok';
    return [r.metric, fmtNum(r.base), fmtNum(r.current), fmtDelta(r.deltaPct), st];
  });
  const widths = cols.map((c, i) => Math.max(c.length, ...rows.map((r) => r[i].length)));
  const fmtRow = (r) => r.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  ');
  lines.push(fmtRow(cols));
  lines.push(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const r of rows) lines.push(fmtRow(r));
  const s = report.summary;
  lines.push(`摘要: ${s.ok} ok, ${s.regress} regress, ${s.skip} skip(共 ${s.total} 项;阈值 ${report.thresholdPct}%)`);
  if (s.regress > 0) {
    if (report.warnOnly) lines.push(`结果: WARN(退化: ${report.regressions.join(', ')};--warn-only 仍 exit 0)`);
    else lines.push(`结果: FAIL(退化: ${report.regressions.join(', ')};exit 1)`);
  } else {
    lines.push('结果: PASS(exit 0)');
  }
  return lines.join('\n') + '\n';
}

function run(argv) {
  const opts = parseArgv(argv);
  if (opts.help) {
    process.stdout.write(HELP + '\n');
    return 0;
  }
  if (opts.selfTest) return selfTest();
  if (!opts.current) throw new InputError('缺少 <current.json> 参数(用 --help 查看用法)');

  const baselineFile = opts.baseline ?? DEFAULT_BASELINE;
  const baselineFileDisplay = opts.baseline ?? 'tests/perf.baseline.json';
  const base = readJsonFile(baselineFile, 'baseline');
  const cur = readJsonFile(opts.current, 'current');
  const cmp = compareMetrics(base.metrics, cur.metrics, opts.threshold);

  const regressCount = cmp.summary.regress;
  const exitCode = regressCount > 0 && !opts.warnOnly ? 1 : 0;
  const report = {
    schema: TREND_SCHEMA,
    thresholdPct: opts.threshold,
    warnOnly: opts.warnOnly,
    baseline: { file: baselineFileDisplay, ...base.meta },
    current: { file: opts.current, ...cur.meta },
    metrics: cmp.rows,
    summary: cmp.summary,
    regressions: cmp.regressions,
    ok: regressCount === 0,
    exitCode,
  };
  if (opts.json) process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  else process.stdout.write(renderHuman(report));
  return exitCode;
}

// --self-test:用临时文件驱动本脚本子进程,覆盖默认 FAIL / --warn-only / 阈值 / 坏输入 / 形状兼容。
function selfTest() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-perf-trend-'));
  let pass = 0;
  let fail = 0;
  const check = (name, cond, detail) => {
    if (cond) { pass++; console.log(`ok   ${name}`); }
    else { fail++; console.log(`FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
  };
  const write = (name, obj) => {
    const p = path.join(tmp, name);
    fs.writeFileSync(p, typeof obj === 'string' ? obj : JSON.stringify(obj), 'utf8');
    return p;
  };
  const runCli = (args, cwd = tmp) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', cwd });
  const baseMetrics = { node_boot_ms: 100, startup_ms: 120, check_50k_ms: 400, peak_rss_mb: 200 };
  const baseDoc = { schema: BASELINE_SCHEMA, date: '2026-01-01', node: 'v24.0.0', ming: '1.27.2', quick: true, metrics: baseMetrics, limits: {} };
  const curDoc = (over, omit) => {
    const m = { ...baseMetrics, ...over };
    if (omit) for (const k of omit) delete m[k];
    return { date: '2026-01-02', node: 'v24.0.0', ming: '1.27.2', quick: true, metrics: m, limits: {}, gate: null };
  };
  try {
    const basePath = write('perf.baseline.json', baseDoc);

    // 1) 缺省阈值 20%:check_50k_ms ×1.25 → 默认 exit 1 + JSON 纯 stdout。
    const cur25 = write('cur-125.json', curDoc({ check_50k_ms: 500 }));
    let r = runCli([cur25, basePath, '--json']);
    let j = null;
    try { j = JSON.parse(r.stdout); } catch { /* 留给检查 */ }
    check('×1.25 默认 exit 1', r.status === 1, `status=${r.status}`);
    check('×1.25 --json stdout 仅 JSON', !!j && j.schema === TREND_SCHEMA && r.stdout.trim().startsWith('{'), r.stdout.slice(0, 80));
    const row25 = j && j.metrics.find((x) => x.metric === 'check_50k_ms');
    check('×1.25 check_50k_ms=regress delta=+25', !!row25 && row25.status === 'regress' && row25.deltaPct === 25, JSON.stringify(row25));
    check('×1.25 汇总 summary.regress=1 / ok=false / exitCode=1', !!j && j.summary.regress === 1 && j.ok === false && j.exitCode === 1, j && JSON.stringify(j.summary));

    // 2) 同一退化 + --warn-only → 仍报 regress/WARN 但 exit 0。
    r = runCli([cur25, basePath, '--warn-only', '--json']);
    j = null; try { j = JSON.parse(r.stdout); } catch { /* */ }
    check('×1.25 --warn-only exit 0', r.status === 0, `status=${r.status}`);
    check('×1.25 --warn-only 仍标 regress/warnOnly/exitCode=0',
      !!j && j.warnOnly === true && j.summary.regress === 1 && j.exitCode === 0 && j.metrics.find((x) => x.metric === 'check_50k_ms').status === 'regress',
      j && JSON.stringify(j.summary));
    r = runCli([cur25, basePath, '--warn-only']);
    check('×1.25 --warn-only 人读输出含 WARN 且 exit 0', r.status === 0 && /WARN/.test(r.stdout) && !/FAIL/.test(r.stdout), r.stdout.split('\n').slice(-2).join('|'));

    // 3) +10% → exit 0(默认阈值 20%)。
    const cur10 = write('cur-110.json', curDoc({ check_50k_ms: 440 }));
    r = runCli([cur10, basePath, '--json']);
    j = null; try { j = JSON.parse(r.stdout); } catch { /* */ }
    check('×1.10 默认阈值 exit 0 且 ok', r.status === 0 && !!j && j.ok === true && j.summary.regress === 0, `status=${r.status}`);

    // 4) --threshold 生效(且严格大于:等于阈值不算退化)。
    r = runCli([cur10, basePath, '--threshold', '5']);
    check('×1.10 --threshold 5 → exit 1', r.status === 1, `status=${r.status}`);
    r = runCli([cur10, basePath, '--threshold', '15']);
    check('×1.10 --threshold 15 → exit 0', r.status === 0, `status=${r.status}`);
    r = runCli([cur10, basePath, '--threshold=10']);
    check('×1.10 --threshold=10(等于阈值)→ exit 0', r.status === 0, `status=${r.status}`);
    r = runCli([cur10, basePath, '--threshold', '9.9999']);
    check('×1.10 --threshold 9.9999 → exit 1', r.status === 1, `status=${r.status}`);
    check('×1.00(无变化)--threshold 0 → exit 0', runCli([write('cur-100.json', curDoc({})), basePath, '--threshold', '0']).status === 0);

    // 5) 坏输入:坏 JSON / 缺文件 / schema 不符 / 无 metrics / 坏参数 → exit 2, --json 时 stdout 为空,stderr 非空。
    const badJson = write('bad.json', '{not json');
    const badSchema = write('bad-schema.json', { ...baseDoc, schema: 'something-else' });
    const noMetrics = write('no-metrics.json', { date: '2026-01-02', node: 'v24.0.0' });
    for (const [name, args] of [
      ['坏 JSON → exit 2', [badJson, basePath, '--json']],
      ['缺 current 文件 → exit 2', [path.join(tmp, 'missing.json'), basePath, '--json']],
      ['缺 baseline 文件 → exit 2', [cur10, path.join(tmp, 'missing-base.json'), '--json']],
      ['schema 不符 → exit 2', [cur10, badSchema, '--json']],
      ['无 metrics → exit 2', [noMetrics, basePath, '--json']],
      ['坏 threshold → exit 2', [cur10, basePath, '--threshold', 'abc']],
      ['负 threshold → exit 2', [cur10, basePath, '--threshold=-1']],
      ['未知参数 → exit 2', [cur10, basePath, '--bogus']],
      ['缺参数 → exit 2', []],
    ]) {
      r = runCli(args);
      check(name, r.status === 2 && r.stderr.trim().length > 0 && r.stdout === '', `status=${r.status} stdout=${JSON.stringify(r.stdout.slice(0, 40))} stderr=${r.stderr.trim().split('\n')[0]}`);
    }

    // 6) 缺指标 / baseline<=0 → skip 并标注 reason,不误报退化。
    const curOmit = write('cur-omit.json', curDoc({}, ['peak_rss_mb']));
    r = runCli([curOmit, basePath, '--json']);
    j = null; try { j = JSON.parse(r.stdout); } catch { /* */ }
    const om = j && j.metrics.find((x) => x.metric === 'peak_rss_mb');
    check('current 缺 metric → skip(current-missing) 且 exit 0',
      r.status === 0 && !!om && om.status === 'skip' && om.reason === 'current-missing' && j.summary.skip === 1,
      JSON.stringify(om));
    const baseZero = write('base-zero.json', { ...baseDoc, metrics: { ...baseMetrics, node_boot_ms: 0, startup_ms: -5 } });
    r = runCli([cur10, baseZero, '--json']);
    j = null; try { j = JSON.parse(r.stdout); } catch { /* */ }
    const bz = j && j.metrics.find((x) => x.metric === 'node_boot_ms');
    const bs = j && j.metrics.find((x) => x.metric === 'startup_ms');
    check('baseline<=0 → skip(baseline-non-positive) 不崩',
      r.status === 0 && !!bz && bz.status === 'skip' && bz.reason === 'baseline-non-positive' && !!bs && bs.status === 'skip' && bs.reason === 'baseline-non-positive',
      JSON.stringify([bz, bs]));
    const curExtra = write('cur-extra.json', curDoc({ brand_new_ms: 5 }));
    r = runCli([curExtra, basePath, '--json']);
    j = null; try { j = JSON.parse(r.stdout); } catch { /* */ }
    const ex = j && j.metrics.find((x) => x.metric === 'brand_new_ms');
    check('仅 current 有 metric → skip(baseline-missing)',
      r.status === 0 && !!ex && ex.status === 'skip' && ex.reason === 'baseline-missing', JSON.stringify(ex));

    // 6b) P4-0 新指标自动比较 + null 指标 skip(不误报)。
    const curNewMetric = write('cur-newmetric.json', curDoc({ web_fib_kb: 65 }));
    const baseNewMetric = write('base-newmetric.json', { ...baseDoc, metrics: { ...baseMetrics, web_fib_kb: 50 } });
    r = runCli([curNewMetric, baseNewMetric, '--json']);
    j = null; try { j = JSON.parse(r.stdout); } catch { /* */ }
    const nm = j && j.metrics.find((x) => x.metric === 'web_fib_kb');
    check('P4-0 新指标 web_fib_kb ×1.3 → regress +30%',
      r.status === 1 && !!nm && nm.status === 'regress' && nm.deltaPct === 30, JSON.stringify(nm));
    const curNullMetric = write('cur-nullmetric.json', curDoc({ native_c_kb: null }));
    const baseNullMetric = write('base-nullmetric.json', { ...baseDoc, metrics: { ...baseMetrics, native_c_kb: 20 } });
    r = runCli([curNullMetric, baseNullMetric, '--json']);
    j = null; try { j = JSON.parse(r.stdout); } catch { /* */ }
    const nu = j && j.metrics.find((x) => x.metric === 'native_c_kb');
    check('P4-0 nullable 新指标 current=null → skip(current-non-numeric) 且 exit 0',
      r.status === 0 && !!nu && nu.status === 'skip' && nu.reason === 'current-non-numeric', JSON.stringify(nu));

    // 7) 形状兼容:嵌套 current.metrics / baseline.metrics、扁平顶层数值对象、默认基线与 cwd 无关。
    const curNested = write('cur-nested.json', { current: { metrics: { check_50k_ms: 500 } } });
    const baseNested = write('base-nested.json', { baseline: { schema: BASELINE_SCHEMA, metrics: { check_50k_ms: 400 } } });
    r = runCli([curNested, baseNested, '--json']);
    j = null; try { j = JSON.parse(r.stdout); } catch { /* */ }
    check('嵌套 current.metrics / baseline.metrics 兼容 → regress exit 1',
      r.status === 1 && !!j && j.metrics.length === 1 && j.metrics[0].status === 'regress' && j.metrics[0].deltaPct === 25,
      `status=${r.status} ${r.stdout.slice(0, 120)}`);
    const curFlat = write('cur-flat.json', { check_50k_ms: 420, startup_ms: 120 });
    const baseFlat = write('base-flat.json', { check_50k_ms: 400, startup_ms: 120 });
    r = runCli([curFlat, baseFlat, '--json']);
    j = null; try { j = JSON.parse(r.stdout); } catch { /* */ }
    check('扁平顶层数值 metric 兼容 → exit 0',
      r.status === 0 && !!j && j.metrics.length === 2 && j.metrics.every((x) => x.status === 'ok'), `status=${r.status}`);
    // 省略 baseline:使用仓库 tests/perf.baseline.json(与 cwd 无关;取极小值只会是大幅改善 → exit 0)。
    const curTiny = write('cur-tiny.json', { metrics: { check_50k_ms: 0.001 } });
    r = runCli([curTiny, '--json'], tmp);
    j = null; try { j = JSON.parse(r.stdout); } catch { /* */ }
    check('省略 baseline 读仓库默认 tests/perf.baseline.json → exit 0',
      r.status === 0 && !!j && j.baseline.file === 'tests/perf.baseline.json' && j.metrics.some((x) => x.metric === 'check_50k_ms' && x.status === 'ok'),
      `status=${r.status} ${r.stdout.slice(0, 120)}`);

    // 8) --help exit 0 且含用法;人读表格输出可读。
    r = runCli(['--help']);
    check('--help exit 0 且含用法/退出码', r.status === 0 && /用法/.test(r.stdout) && /退出码/.test(r.stdout), `status=${r.status}`);
    r = runCli([cur10, basePath]);
    check('人读表格输出含表头/摘要/PASS 且 exit 0',
      r.status === 0 && /metric/.test(r.stdout) && /摘要:/.test(r.stdout) && /PASS/.test(r.stdout), r.stdout.split('\n').slice(-1)[0]);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* 尽力清理 */ }
  }
  console.log(`perf_trend self-test: ${pass}/${pass + fail} passed`);
  return fail === 0 ? 0 : 1;
}

const invokedDirectly = (() => {
  if (!process.argv[1]) return false;
  let invoked = path.resolve(process.argv[1]);
  let self = SCRIPT;
  try { invoked = fs.realpathSync(invoked); } catch { /* 保留 resolve 结果 */ }
  try { self = fs.realpathSync(self); } catch { /* 保留字面路径 */ }
  return process.platform === 'win32' ? invoked.toLowerCase() === self.toLowerCase() : invoked === self;
})();
if (invokedDirectly) {
  try {
    process.exitCode = run(process.argv.slice(2));
  } catch (e) {
    const msg = e instanceof InputError ? e.message : `内部错误: ${e && e.stack ? e.stack : e}`;
    process.stderr.write(`perf_trend: error: ${msg}\n`);
    process.exitCode = 2;
  }
}
