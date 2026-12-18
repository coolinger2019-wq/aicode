// src/perf.js — ming perf:性能/内存预算基线门禁(plan.md §26.1 C1 性能/内存预算)。
// 纯函数 + 可注入 runner,零第三方依赖。指标:
//   node_boot_ms           node -e 0 中位(本机 Node 启动硬底)
//   startup_ms             bin/ming.js version 中位
//   startup_overhead_ms    max(0, startup_ms − node_boot_ms)
//   check_50k_ms           bin/ming.js check <50,000 条赋值语句 fixture> 中位
//   run_hello_ms           bin/ming.js run examples/hello.ming 中位
//   peak_rss_mb            check 50k 子进程 stderr 的 MING_PERF_RSS_KB=maxRSS(KB→MB);缺失为 null
// 口径:数字是实测墙钟/最大常驻集,不是承诺;跨机器比较只认同机同 Node 主版本。
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';

export const PERF_KEYS = ['node_boot_ms', 'startup_ms', 'startup_overhead_ms', 'check_50k_ms', 'run_hello_ms', 'peak_rss_mb'];
export const PERF_ASSIGN_LINES = 50000; // 50,000 条 `x = x + k;` 赋值语句
export const PERF_BASELINE_SCHEMA = 'ming-perf-baseline-v1';
// gate 核对面:三项核心预算恒核对;完整模式追加 run_hello_ms / startup_overhead_ms(若基线提供阈值)。
// quick 模式只核对核心三项(单次取样噪声大;CI 用 --quick --gate + 宽松 --limit-* 注入)。
export const PERF_GATE_CORE = ['startup_ms', 'check_50k_ms', 'peak_rss_mb'];
export const PERF_GATE_EXTRA = ['run_hello_ms', 'startup_overhead_ms'];
const LIMIT_MARGIN = {
  startup_ms: 1.5,
  check_50k_ms: 1.5,
  peak_rss_mb: 1.3,
  run_hello_ms: 1.5,
  startup_overhead_ms: 1.5,
};

const round1 = (x) => Math.round(x * 10) / 10;
const round2 = (x) => Math.round(x * 100) / 100;
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

export function median(xs) {
  const a = xs.filter(isNum).slice().sort((x, y) => x - y);
  if (!a.length) return null;
  const mid = a.length >> 1;
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

// 确定性 50,000 条赋值语句 fixture(约 50,004 行;结果绝不溢出 i64:每行 +0..96)。
export function makePerfFixture(lines = PERF_ASSIGN_LINES) {
  const n = Math.max(0, Math.floor(Number(lines) || 0));
  const parts = ['fn main() with io {\n', '    let mut x = 0;\n'];
  for (let i = 0; i < n; i++) parts.push(`    x = x + ${i % 97};\n`);
  parts.push('    print(str(x));\n', '}\n');
  return parts.join('');
}

// 写入 dir(缺省调用方给临时目录);返回 { dir, file }。不负责清理。
export function writePerfFixture(dir, lines = PERF_ASSIGN_LINES) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'perf50k.ming');
  fs.writeFileSync(file, makePerfFixture(lines), 'utf8');
  return { dir, file };
}

function parseRssKb(stderr) {
  if (typeof stderr !== 'string' || !stderr) return null;
  const re = /MING_PERF_RSS_KB=(\d+)/g;
  let m, last = null;
  while ((m = re.exec(stderr)) !== null) last = m[1];
  return last === null ? null : Number(last);
}

// 实测全部指标。同步 runner(默认 spawnSync)可注入便于单测。
// 失败(check 50k / run hello 子进程非 0 或启动错误)→ throw Error(具名);临时目录 finally 清理。
export function measurePerf(opts = {}) {
  const {
    mingPath,
    cwd = process.cwd(),
    quick = false,
    count,
    runner = spawnSync,
    nodePath = process.execPath,
    timeoutMs = 120000,
  } = opts;
  if (typeof mingPath !== 'string' || !mingPath) throw new Error('measurePerf 需要 mingPath');
  if (typeof runner !== 'function') throw new Error('measurePerf:runner 必须是函数');
  const runs = count ?? (quick ? 1 : 3);
  if (!Number.isInteger(runs) || runs < 1) throw new Error(`measurePerf:count 需为正整数(得到 ${count})`);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-perf-'));
  try {
    const { file: fixture } = writePerfFixture(tmpDir, PERF_ASSIGN_LINES);
    const once = (args, extra = {}) => {
      const t0 = process.hrtime.bigint();
      const r = runner(nodePath, args, { cwd, encoding: 'utf8', timeout: timeoutMs, ...extra });
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      return { ms, r };
    };
    const mustOk = (r, label) => {
      if (r && r.error) throw new Error(`${label} 启动失败:${r.error.message ?? r.error}`);
      if (!r || r.status !== 0) {
        const why = r?.signal ? `signal ${r.signal}` : `exit ${r?.status}`;
        const tail = String(r?.stderr ?? '').replace(/MING_PERF_RSS_KB=\d+\s*$/m, '').trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' | ');
        throw new Error(`${label} 失败(${why})${tail ? ': ' + tail.slice(0, 300) : ''}`);
      }
    };

    const nodeBoot = [];
    for (let i = 0; i < runs; i++) {
      const { ms, r } = once(['-e', '0']);
      mustOk(r, 'node -e 0');
      nodeBoot.push(ms);
    }
    const startup = [];
    for (let i = 0; i < runs; i++) {
      const { ms, r } = once([mingPath, 'version']);
      mustOk(r, 'ming version');
      startup.push(ms);
    }
    const runHello = [];
    for (let i = 0; i < runs; i++) {
      const { ms, r } = once([mingPath, 'run', 'examples/hello.ming']);
      mustOk(r, 'run examples/hello.ming');
      runHello.push(ms);
    }
    const check = [];
    const rssKb = [];
    for (let i = 0; i < runs; i++) {
      // v1.27.0: 50k check 取样必须关闭检查缓存——同一 fixture 的 3 次取样若第 2/3 次命中
      // <cwd>/.ming-cache/check,中位数会变成缓存回放耗时(~147ms / RSS 48MB 而非 ~470ms / 248MB),基线失真。
      // perf 的目标是检查本身的耗时/内存,不是缓存命中;所以显式 MING_CHECK_CACHE=0(不读不写缓存)。
      const { ms, r } = once([mingPath, 'check', fixture], { env: { ...process.env, MING_PERF_RSS: '1', MING_CHECK_CACHE: '0' } });
      mustOk(r, 'check 50k fixture');
      check.push(ms);
      const kb = parseRssKb(r.stderr);
      if (kb !== null && kb > 0) rssKb.push(kb);
    }
    const node_boot_ms = round1(median(nodeBoot));
    const startup_ms = round1(median(startup));
    return {
      node_boot_ms,
      startup_ms,
      startup_overhead_ms: Math.max(0, round1(startup_ms - node_boot_ms)),
      check_50k_ms: round1(median(check)),
      run_hello_ms: round1(median(runHello)),
      peak_rss_mb: rssKb.length ? round1(median(rssKb) / 1024) : null,
    };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* 尽力清理 */ }
  }
}

// 计算门禁阈值 = 实测×余量(ceil;最小 1,避免 0 阈值)。
export function computeLimits(metrics) {
  const out = {};
  for (const k of PERF_KEYS) {
    const v = metrics?.[k];
    if (!isNum(v)) continue;
    const m = LIMIT_MARGIN[k] ?? 1.5;
    out[k] = Math.max(1, Math.ceil(v * m));
  }
  return out;
}

// 对比阈值:value > limit 即 breach(等号不越界)。缺指标/非有限值 → skipped(不崩、不误报)。
// opts.quick=true 时只核对核心三项(startup_ms/check_50k_ms/peak_rss_mb)。
export function evaluatePerf(metrics, limits, opts = {}) {
  const quick = opts.quick === true;
  const names = quick ? PERF_GATE_CORE : [...PERF_GATE_CORE, ...PERF_GATE_EXTRA];
  const breaches = [];
  const checked = [];
  const skipped = [];
  for (const metric of names) {
    const limit = limits?.[metric];
    if (!isNum(limit)) continue;
    const value = metrics?.[metric];
    if (!isNum(value)) { skipped.push({ metric, limit, reason: 'metric-unavailable' }); continue; }
    checked.push(metric);
    if (value > limit) {
      breaches.push({ metric, value, limit, ratio: limit > 0 ? round2(value / limit) : null });
    }
  }
  return { ok: breaches.length === 0, breaches, checked, skipped };
}

export function baselinePayload(report) {
  const reportLimits = report?.limits && typeof report.limits === 'object' && Object.keys(report.limits).length
    ? { ...report.limits } : computeLimits(report?.metrics);
  const limits = {};
  for (const k of PERF_KEYS) if (isNum(reportLimits[k])) limits[k] = reportLimits[k];
  return {
    schema: PERF_BASELINE_SCHEMA,
    date: report?.date ?? perfDate(),
    node: report?.node ?? process.version,
    ming: report?.ming ?? '?',
    quick: !!report?.quick,
    metrics: { ...(report?.metrics ?? {}) },
    budgets: { ...limits },
    limits,
  };
}

// 写基线 JSON(pretty + 末尾换行;确定性键序)。返回写入的 payload。
export function saveBaseline(file, report) {
  const payload = baselinePayload(report);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return payload;
}

// 读基线;文件缺失/不可解析/无合法 limits → null(调用方具名失败)。
export function loadBaseline(file) {
  let j;
  try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  const raw = j.limits ?? j.budgets;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const limits = {};
  for (const k of PERF_KEYS) if (isNum(raw[k]) && raw[k] >= 0) limits[k] = raw[k];
  if (!Object.keys(limits).length) return null;
  return { ...j, limits };
}

export function perfDate(env = process.env) {
  if (typeof env?.MING_PERF_DATE === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(env.MING_PERF_DATE)) return env.MING_PERF_DATE;
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function formatPerfText(report) {
  const m = report?.metrics ?? {};
  const fm = (v, unit) => (isNum(v) ? `${v.toFixed(1)} ${unit}` : 'N/A');
  const lines = [];
  lines.push(`Ming perf — Ming v${report?.ming ?? '?'} · Node ${report?.node ?? '?'} · ${report?.quick ? 'quick(单次取样)' : 'full(中位取样)'} · ${report?.date ?? '?'}`);
  const row = (label, text, note) => lines.push(`  ${label.padEnd(22)}${text.padStart(12)}  ${note}`);
  row('node_boot_ms', fm(m.node_boot_ms, 'ms'), '(node -e 0,本机 Node 启动硬底)');
  row('startup_ms', fm(m.startup_ms, 'ms'), '(ming version)');
  row('startup_overhead_ms', fm(m.startup_overhead_ms, 'ms'), '(startup − node_boot)');
  row('check_50k_ms', fm(m.check_50k_ms, 'ms'), '(50,000 条赋值语句 fixture,ming check)');
  row('run_hello_ms', fm(m.run_hello_ms, 'ms'), '(ming run examples/hello.ming)');
  row('peak_rss_mb', fm(m.peak_rss_mb, 'MB'), '(check 50k 子进程 maxRSS,KB→MB)');
  const g = report?.gate;
  if (!g) {
    lines.push('gate: 未启用(加 --gate 对比基线阈值;基线见 tests/perf.baseline.json)');
  } else if (g.ok) {
    lines.push(`gate: ✓ 通过(已核对 ${g.checked.length} 项:${g.checked.join(', ') || '无'})`);
  } else {
    lines.push(`gate: ✗ 失败(${g.breaches.length} 项超阈值)`);
    for (const b of g.breaches) {
      lines.push(`  ✗ ${b.metric}: ${b.value} > ${b.limit} (ratio ${b.ratio ?? 'N/A'})`);
    }
  }
  if (Array.isArray(g?.skipped) && g.skipped.length) {
    lines.push(`  跳过 ${g.skipped.length} 项(指标缺失):${g.skipped.map(s => s.metric).join(', ')}`);
  }
  return lines.join('\n') + '\n';
}
