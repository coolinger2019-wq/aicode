// tests/coverage.mjs — v0.57 覆盖率观测(§4.3.8;信息性指标,不设门槛,始终 exit 0)。
// 零依赖:用 NODE_V8_COVERAGE 让 Node/V8 原生写覆盖 JSON,再离线聚合 src/*.js 的行/函数覆盖。
// 用法:node tests/coverage.mjs [--json] [--serial] [--jobs N]
//   --json   结构化输出(meta/files/summary;进度信息一律走 stderr)
//   --serial 插桩运行走串行 tests/run.mjs(默认走 --parallel:并行子进程继承 NODE_V8_COVERAGE,
//            聚合按并集/最大计数合并,口径与串行一致;P1-2 起默认并行,全量实测 21.8 分钟(win32 Node v24.11))
//   --jobs N 并行模式并发组数上限(1..4;也可用环境变量 COVERAGE_JOBS,命令行优先;仅 --parallel 实际生效,
//            校验始终执行:--serial 下合法值被忽略,非法值/超上限仍具名 exit 2)
//            默认 = min(4, 可用 CPU 数),并始终向 tests/run.mjs 传 `--parallel --jobs <N>`。
//            **为何封顶 4**:NODE_V8_COVERAGE 插桩下 >4 组并发时 §61/§63 的 tests/bench.mjs 在 16 逻辑 CPU
//            主机上会撞 600s 超时(2 失败);≤4 并发(4 核亲和性 r1/r2/r3)稳定 2878 通过/0 失败且逐文件
//            行/函数覆盖数字完全一致(阶段 2 按并集/最大计数合并,并发度不改变口径)。非法值/超上限 exit 2 具名。
//   门禁:node tests/coverage_gate.mjs <current.json> [baseline.json](tests/coverage.baseline.json)
//
// 口径(重要):
// - 行覆盖为 range 近似口径,非精确语句覆盖:一行被覆盖 = 存在 count>0 的函数 range 覆盖该行。
//   range 以函数体为单位,已执行函数体内未走到的分支行同样被计入(range 粒度所限);
//   模块顶层代码不属于任何真实函数,不计入。两者方向相反,相抵后仍是近似值——只用于同口径纵向趋势对比,
//   不要与其他工具(istanbul/nyc/c8 的语句覆盖)横向比较。
// - 行覆盖分母为"可覆盖行":trim 后非空、且非纯注释行(trim 后以 //、/*、* 开头),空行与纯注释行不计入。
// - 函数覆盖 = ranges[0].count > 0 的真实函数;排除 V8 顶层包装条目(functionName === '' 且
//   ranges[0].startOffset === 0——其 range 覆盖整个文件,纳入会把整文件误标为已覆盖)。
// - 同一脚本被主进程与多个子进程重复加载:行覆盖取并集,函数按首 range startOffset 合并、计数取最大。
// - 单个 coverage JSON 解析失败(进程被杀/写入中断)跳过并计数,不影响其余聚合。
// - 首个基线数字见 docs/coverage-baseline.md;先有基线,再谈阈值(plan §4.3.8)。

import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'src');
const RUN_TIMEOUT_MS = 40 * 60 * 1000; // 全量插桩运行上限(本地 win32 Node v24.11 实测 21.8 分钟;低于 CI coverage job 50m,保留聚合/上传余量);超时则按已写文件聚合并注明

// ---------- 阶段 1:插桩跑全量回归(spawnSync;子进程经 env 继承 NODE_V8_COVERAGE) ----------
// 默认 --parallel(tests/run.mjs 的分节分组子进程):spawn 时 env 传 {...process.env, MING_PAR_CHILD:'1'},
// NODE_V8_COVERAGE 原样继承,每个子进程退出时各自写一份 coverage JSON;阶段 2 按同一脚本并集/最大计数合并。
// 并行模式并发封顶 4 组(默认 min(4, availableParallelism);显式 --jobs/COVERAGE_JOBS 仅允许 1..4):
// tests/run.mjs 自身默认 min(8, CPU),在 >4 核主机上会起 8 组;NODE_V8_COVERAGE 下 §61/§63 bench 会 600s 超时,
// 所以这里总是显式传 `--parallel --jobs <N>`(run.mjs 只接受空格形式 --jobs N,顺序无关,--jobs 在其 argv 解析)。
// --serial 保留旧口径(单进程跑完整套件;v0.96 串行 23.2 分钟,2844 项可能逼近/超过 30 分钟超时)。
const COVERAGE_MAX_JOBS = 4;
const availableCpus = () => (typeof os.availableParallelism === 'function'
  ? os.availableParallelism()
  : (typeof os.cpus === 'function' ? os.cpus().length : 1));

// 解析并行并发数:命令行 --jobs N > 环境变量 COVERAGE_JOBS > 默认 min(4, 可用 CPU 数)。
// 非法(等号形式/缺值/非正整数/超过上限 4)返回具名错误(由 main 打到 stderr 并 exit 2),不静默回退。
export function resolveCoverageJobs(argv, env) {
  const eq = argv.find((a) => a.startsWith('--jobs='));
  if (eq !== undefined) {
    return { error: `不支持 '${eq}' 等号形式\n  Fix: 用空格形式 --jobs <N>(N 为 1..${COVERAGE_MAX_JOBS} 的整数)。` };
  }
  const i = argv.indexOf('--jobs');
  let raw;
  let source;
  if (i >= 0) {
    source = '--jobs';
    raw = argv[i + 1];
    if (raw === undefined || raw.startsWith('--')) raw = undefined;
  } else if (env && env.COVERAGE_JOBS !== undefined) {
    source = 'COVERAGE_JOBS';
    raw = env.COVERAGE_JOBS;
  } else {
    return { jobs: Math.min(COVERAGE_MAX_JOBS, Math.max(1, availableCpus())), source: 'default' };
  }
  if (raw === undefined || !/^[1-9]\d*$/.test(String(raw).trim())) {
    return { error: `${source} 的值无效(收到 ${raw === undefined ? '(缺值)' : `'${raw}'`})\n  Fix: 用 1..${COVERAGE_MAX_JOBS} 的整数(覆盖默认上限 ${COVERAGE_MAX_JOBS};例如 --jobs 4)。` };
  }
  const n = Number(String(raw).trim());
  if (n > COVERAGE_MAX_JOBS) {
    return { error: `${source} 的值 ${n} 超过插桩并发上限 ${COVERAGE_MAX_JOBS}\n  Fix: 用 1..${COVERAGE_MAX_JOBS};>4 组并发在 NODE_V8_COVERAGE 下会让 §61/§63 tests/bench.mjs 600s 超时(2 失败)。` };
  }
  return { jobs: n, source };
}

// 子进程 argv 单点构造(可独立验证):并行模式必须同时带 --parallel 与空格形式 --jobs N;串行不带并发旗标。
export function coverageRunArgs(parallel, jobs) {
  return [path.join(ROOT, 'tests', 'run.mjs'), ...(parallel ? ['--parallel', '--jobs', String(jobs)] : [])];
}

function instrumentedRun(covDir, parallel, jobs) {
  const t0 = Date.now();
  const runArgs = coverageRunArgs(parallel, jobs);
  const r = spawnSync(process.execPath, runArgs, {
    cwd: ROOT,
    env: { ...process.env, NODE_V8_COVERAGE: covDir },
    timeout: RUN_TIMEOUT_MS,
    maxBuffer: 64 * 1024 * 1024,
    encoding: 'utf8',
  });
  // 并行编排 stdout 末尾先有各组 `组N: ... 655 通过,0 失败`,最后才是总计行 `2844 通过,0 失败`。
  // 只匹配 stdout 的整行总计(^...$),取最后一个匹配;不扫 stderr,避免组状态行/其它文本误匹配。
  const summaries = [...(r.stdout ?? '').matchAll(/^(\d+) 通过,(\d+) 失败$/gm)];
  return {
    ms: Date.now() - t0,
    mode: parallel ? 'parallel' : 'serial',
    jobs: parallel ? jobs : null,
    exitCode: r.status,
    timedOut: (r.error && r.error.code === 'ETIMEDOUT') || r.signal === 'SIGTERM',
    summary: summaries.length > 0 ? summaries[summaries.length - 1][0] : null,
    tailOut: (r.stdout ?? '').split('\n').filter((l) => l.trim() !== '').slice(-25),
    tailErr: (r.stderr ?? '').split('\n').filter((l) => l.trim() !== '').slice(-60),
  };
}

// ---------- 阶段 2:聚合 V8 coverage JSON ----------
function isCoverableLine(line) {
  const t = line.trim();
  if (t === '') return false;
  if (t.startsWith('//') || t.startsWith('/*') || t.startsWith('*')) return false;
  return true;
}

function srcInfo(abs, cache) {
  if (cache.has(abs)) return cache.get(abs);
  let info = null;
  try {
    const text = fs.readFileSync(abs, 'utf8');
    const lineStarts = [0];
    for (let i = 0; i < text.length; i++) {
      if (text.charCodeAt(i) === 10) lineStarts.push(i + 1);
    }
    const lines = text.split('\n'); // lines.length === lineStarts.length
    const coverable = lines.map(isCoverableLine);
    let coverableCount = 0;
    for (const c of coverable) if (c) coverableCount++;
    info = { lineStarts, coverable, coverableCount };
  } catch { /* 源文件读不到(瞬时改动)→ 该条目跳过 */ }
  cache.set(abs, info);
  return info;
}

function lineOf(info, off) {
  let lo = 0, hi = info.lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (info.lineStarts[mid] <= off) lo = mid; else hi = mid - 1;
  }
  return lo;
}

export function aggregateCoverage(covDir) {
  const files = new Map(); // absPath -> { abs, covered: Uint8Array, fns: Map<startOffset, maxCount> }
  const srcCache = new Map();
  let jsonCount = 0, parseFailures = 0, entrySkips = 0;

  for (const name of fs.readdirSync(covDir).sort()) {
    if (!/^coverage-.*\.json$/.test(name)) continue;
    jsonCount++;
    let obj;
    try {
      obj = JSON.parse(fs.readFileSync(path.join(covDir, name), 'utf8'));
    } catch {
      parseFailures++;
      continue;
    }
    for (const entry of Array.isArray(obj?.result) ? obj.result : []) {
      if (typeof entry.url !== 'string' || !entry.url.startsWith('file://')) continue;
      let abs;
      try { abs = fileURLToPath(entry.url); } catch { entrySkips++; continue; }
      if (!abs.startsWith(SRC_DIR + path.sep) || !abs.endsWith('.js')) continue;
      const info = srcInfo(abs, srcCache);
      if (!info) { entrySkips++; continue; }
      let rec = files.get(abs);
      if (!rec) {
        rec = { abs, covered: new Uint8Array(info.lineStarts.length), fns: new Map() };
        files.set(abs, rec);
      }
      for (const fn of Array.isArray(entry.functions) ? entry.functions : []) {
        const rs = Array.isArray(fn.ranges) ? fn.ranges : [];
        if (rs.length === 0) continue;
        // 顶层包装条目:整体排除(行覆盖会误标全文件;函数覆盖会虚增 1 个必中函数)
        if (fn.functionName === '' && rs[0].startOffset === 0) continue;
        const prev = rec.fns.get(rs[0].startOffset);
        if (prev === undefined || rs[0].count > prev) rec.fns.set(rs[0].startOffset, rs[0].count);
        for (const rg of rs) {
          if (!(rg.count > 0)) continue;
          const s = lineOf(info, rg.startOffset);
          const e = lineOf(info, Math.max(rg.startOffset, rg.endOffset - 1));
          for (let l = s; l <= e && l < rec.covered.length; l++) rec.covered[l] = 1;
        }
      }
    }
  }

  const rows = [...files.values()]
    .map((rec) => {
      const info = srcInfo(rec.abs, srcCache);
      let lineCovered = 0, fnCovered = 0;
      for (let i = 0; i < rec.covered.length; i++) {
        if (rec.covered[i] && info.coverable[i]) lineCovered++;
      }
      for (const c of rec.fns.values()) if (c > 0) fnCovered++;
      const fnTotal = rec.fns.size;
      const pct = (cov, tot) => (tot === 0 ? 0 : Math.round((cov / tot) * 1000) / 10);
      return {
        file: path.basename(rec.abs),
        lines: { covered: lineCovered, total: info.coverableCount, pct: pct(lineCovered, info.coverableCount) },
        functions: { covered: fnCovered, total: fnTotal, pct: pct(fnCovered, fnTotal) },
      };
    })
    .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));

  const sum = (key) => rows.reduce(
    (acc, r) => ({ covered: acc.covered + r[key].covered, total: acc.total + r[key].total }),
    { covered: 0, total: 0 },
  );
  const lineSum = sum('lines'), fnSum = sum('functions');
  const summary = {
    files: rows.length,
    lines: { ...lineSum, pct: lineSum.total === 0 ? 0 : Math.round((lineSum.covered / lineSum.total) * 1000) / 10 },
    functions: { ...fnSum, pct: fnSum.total === 0 ? 0 : Math.round((fnSum.covered / fnSum.total) * 1000) / 10 },
  };
  return { rows, summary, jsonCount, parseFailures, entrySkips };
}

// ---------- 主流程 ----------
async function main() {
  const wantJson = process.argv.includes('--json');
  const serial = process.argv.includes('--serial');
  const note = (s) => process.stderr.write(s + '\n');

  const jobsRes = resolveCoverageJobs(process.argv.slice(2), process.env);
  if (jobsRes.error) {
    process.stderr.write(`coverage: ${jobsRes.error}\n`);
    process.exitCode = 2;
    return;
  }
  const jobs = jobsRes.jobs;
  if (!serial && jobsRes.source !== 'default') note(`      并发组数:${jobs}(${jobsRes.source};默认上限 ${COVERAGE_MAX_JOBS},≤4 避免 V8 插桩下 bench 超时)`);
  note(`[1/2] 插桩运行 tests/run.mjs${serial ? '(串行)' : ` --parallel --jobs ${jobs}(分节分组并行,并发上限 ${COVERAGE_MAX_JOBS})`}(NODE_V8_COVERAGE;全量套件)…`);
  const covDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-coverage-'));
  let run = null, agg = null, aggErr = null;
  try {
    run = instrumentedRun(covDir, !serial, jobs);
    note(`      插桩运行完成:用时 ${(run.ms / 60000).toFixed(1)} 分钟,模式 ${run.mode}${run.jobs ? `(--jobs ${run.jobs})` : ''},退出码 ${run.exitCode}${run.timedOut ? '(超时被杀,按已写文件聚合)' : ''}${run.summary ? `,回归:${run.summary}` : ''}`);
    // 失败 tail 诊断保留完整 `✗` 明细（code/ok/stepCount/stderr；截断原为 400/800，CI #258 曾截掉详情）。
    if (run.tailErr.length > 0) note(`      stderr 末尾: ${run.tailErr.join(' | ').slice(0, 2000)}`);
    if (run.exitCode !== 0 && run.tailOut.length > 0) note(`      stdout 末尾: ${run.tailOut.join(' | ').slice(0, 4000)}`);
    note('[2/2] 聚合 coverage JSON…');
    agg = aggregateCoverage(covDir);
  } catch (e) {
    aggErr = e;
  } finally {
    try { fs.rmSync(covDir, { recursive: true, force: true }); } catch { /* 清理失败不影响报告 */ }
  }

  const payload = {
    meta: {
      tool: 'tests/coverage.mjs (v0.57,信息性)',
      date: new Date().toISOString().slice(0, 10),
      node: process.version,
      platform: process.platform,
      scope: 'src/*.js',
      caliber: '行覆盖为 range 近似口径,非精确语句覆盖;分母为可覆盖行(非空且非纯注释);详见文件头注释',
      runMs: run ? run.ms : null,
      runMode: run ? run.mode : null,
      runJobs: run ? run.jobs : null,
      runExitCode: run ? run.exitCode : null,
      runTimedOut: run ? run.timedOut : null,
      runSummary: run ? run.summary : null,
      ...(agg
        ? { coverageJsonFiles: agg.jsonCount, parseFailures: agg.parseFailures, entrySkips: agg.entrySkips }
        : { coverageJsonFiles: 0, parseFailures: 0, entrySkips: 0 }),
      error: aggErr ? String(aggErr && aggErr.stack ? aggErr.stack : aggErr).slice(0, 500) : null,
    },
    ...(agg ? { files: agg.rows, summary: agg.summary } : {}),
  };

  if (wantJson) {
    console.log(JSON.stringify(payload, null, 2));
  } else if (agg) {
    note('');
    console.log('== Ming 覆盖率观测 v0.57(信息性,不设门槛)==');
    console.log(`coverage JSON: ${agg.jsonCount} 个(解析失败 ${agg.parseFailures},条目跳过 ${agg.entrySkips})`);
    console.log('');
    console.log(`${'文件'.padEnd(14)} ${'行覆盖(可覆盖行)'.padEnd(18)} ${'函数覆盖'.padEnd(18)}`);
    for (const r of agg.rows) {
      console.log(
        `${r.file.padEnd(14)} ${`${r.lines.pct.toFixed(1)}%`.padStart(6)} ${`${r.lines.covered}/${r.lines.total}`.padStart(11)}   ${`${r.functions.pct.toFixed(1)}%`.padStart(6)} ${`${r.functions.covered}/${r.functions.total}`.padStart(11)}`,
      );
    }
    console.log('-'.repeat(64));
    console.log(
      `合计(${agg.summary.files} 文件)  ${`${agg.summary.lines.pct.toFixed(1)}%`.padStart(6)} ${`${agg.summary.lines.covered}/${agg.summary.lines.total}`.padStart(11)}   ${`${agg.summary.functions.pct.toFixed(1)}%`.padStart(6)} ${`${agg.summary.functions.covered}/${agg.summary.functions.total}`.padStart(11)}`,
    );
    console.log('');
    console.log('口径:行覆盖为 range 近似口径,非精确语句覆盖(详见 tests/coverage.mjs 头注释与 docs/coverage-baseline.md)。');
  } else {
    console.log(JSON.stringify(payload, null, 2));
  }
  // 信息性:聚合成功与否都 exit 0;错误已在 payload.error 注明
  process.exitCode = 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
