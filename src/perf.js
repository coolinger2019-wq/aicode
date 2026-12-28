// src/perf.js — ming perf:性能/内存预算基线门禁(plan.md §26.1 C1 性能/内存预算 + P4-0 基线扩展)。
// 纯函数 + 可注入 runner,零第三方依赖。指标(顺序固定,门禁仅核对旧 6 项中的 5 项):
//   node_boot_ms              node -e 0 中位(本机 Node 启动硬底)
//   startup_ms                bin/ming.js version 中位
//   startup_overhead_ms       max(0, startup_ms − node_boot_ms)
//   check_50k_ms              bin/ming.js check <50,000 条赋值语句 fixture> 中位(缓存关闭)
//   run_hello_ms              bin/ming.js run examples/hello.ming 中位
//   peak_rss_mb               check 50k 子进程 stderr 的 MING_PERF_RSS_KB=maxRSS(KB→MB);缺失为 null
//   run_hello_rss_mb          run hello 子进程 MING_PERF_RSS_KB(KB→MB)中位;缺失为 null
//   check_cache_hit_ms        临时 cwd 50k fixture check 缓存命中回放中位(含 Node 启动)
//   check_cache_hit_rss_mb    缓存命中子进程 MING_PERF_RSS_KB(KB→MB)中位;缺失为 null
//   mcp_warm_ms               scripts/perf-mcp-driver.mjs 的 tools/call ming_check 中位(不含启动)
//   web_fib_kb                examples/web_fib.ming web 目标 4 文件合计字节/1024(一次构建)
//   web_math_kb               examples/web_math.ming web 目标 4 文件合计字节/1024(一次构建)
//   aot_total_kb              临时项目 dist/ 递归合计字节/1024(一次构建)
//   aot_bytecode_kb           临时项目 dist/app.bytecode.json 字节/1024(规范主字节码产物)
//   native_c_kb               native hello.c 字节/1024;失败/缺编译器/C1 为 null
//   native_exe_kb             native hello(.exe)字节/1024;失败/缺编译器/C1 为 null
// P4-0:新增 10 项为趋势只读指标(不进 PERF_GATE_CORE/PERF_GATE_EXTRA;limits/budgets 仍按余量计算)。
// 口径:数字是实测墙钟/最大常驻集/产物体积,不是承诺;跨机器比较只认同机同 Node 主版本。
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const PERF_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MCP_DRIVER_PATH = path.join(PERF_ROOT, 'scripts', 'perf-mcp-driver.mjs');
const MCP_OUTER_TIMEOUT_MARGIN_MS = 10000; // 外层 spawnSync 超时 = driver 内部 timeoutMs + 10s(让 driver 先自行清理)

export const PERF_KEYS = ['node_boot_ms', 'startup_ms', 'startup_overhead_ms', 'check_50k_ms', 'run_hello_ms', 'peak_rss_mb', 'run_hello_rss_mb', 'check_cache_hit_ms', 'check_cache_hit_rss_mb', 'mcp_warm_ms', 'web_fib_kb', 'web_math_kb', 'aot_total_kb', 'aot_bytecode_kb', 'native_c_kb', 'native_exe_kb'];
export const PERF_ASSIGN_LINES = 50000; // 50,000 条 `x = x + k;` 赋值语句
export const PERF_BASELINE_SCHEMA = 'ming-perf-baseline-v1';
// gate 核对面:三项核心预算恒核对;完整模式追加 run_hello_ms / startup_overhead_ms(若基线提供阈值)。
// quick 模式只核对核心三项(单次取样噪声大;CI 用 --quick --gate + 宽松 --limit-* 注入)。
// P4-0 新增 10 项仅为趋势指标(limits/budgets 记录,不进门禁清单;evaluatePerf 不核对)。
export const PERF_GATE_CORE = ['startup_ms', 'check_50k_ms', 'peak_rss_mb'];
export const PERF_GATE_EXTRA = ['run_hello_ms', 'startup_overhead_ms'];
const LIMIT_MARGIN = {
  startup_ms: 1.5, check_50k_ms: 1.5, peak_rss_mb: 1.3, run_hello_ms: 1.5, startup_overhead_ms: 1.5,
  run_hello_rss_mb: 1.3, check_cache_hit_ms: 1.5, check_cache_hit_rss_mb: 1.3, mcp_warm_ms: 1.5,
  web_fib_kb: 1.3, web_math_kb: 1.3, aot_total_kb: 1.3, aot_bytecode_kb: 1.3, native_c_kb: 1.3, native_exe_kb: 1.3,
};
// web 目标固定 4 文件(src/webtarget.js WEB_FILES;此处内联避免 perf 冷路径加载 wasm.js)。
const PERF_WEB_FILES = ['index.html', 'ming-web.js', 'program.json', 'app.wasm'];
// 子进程环境剥离:ambient 观测/控制旗标不得改变 perf 口径或污染输出;按小写匹配(Windows env 大小写不敏感)。
const PERF_ENV_STRIP = new Set([
  'ming_no_opt', 'ming_wasm_strict', 'ming_alloc_trace', 'ming_perf_rss', 'ming_check_cache_log', 'ming_stats', 'ming_check_cache',
  'ming_trace', 'ming_wasm_debug', 'ming_tools_debug', 'ming_host_trace', 'ming_lsp_trace',
]);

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

// 清理 ambient env(保留 PATH/MING_CC/proxy 等其余条目)。
function cleanEnv(env = process.env) {
  const out = {};
  for (const [k, v] of Object.entries(env ?? {})) {
    if (v === undefined) continue;
    if (!PERF_ENV_STRIP.has(k.toLowerCase())) out[k] = v;
  }
  return out;
}

// 外层超时兜底杀进程树:spawnSync 只终止直接子进程;Windows taskkill /T /F;POSIX 先杀进程组(-pid,driver detached)再单杀。
export function killProcessTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (process.platform === 'win32') {
    try { spawnSync('taskkill', ['/F', '/T', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true, timeout: 5000 }); } catch { /* 尽力而为 */ }
    return true;
  }
  try { process.kill(-pid, 'SIGKILL'); } catch { /* 组不存在或已退出 */ }
  try { process.kill(pid, 'SIGKILL'); } catch { /* 已退出 */ }
  return true;
}

// 递归统计目录文件字节合计(仅普通文件;目录缺失由调用方先验证/抛错)。
function dirBytes(dir) {
  let total = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) total += dirBytes(p);
    else if (e.isFile()) total += fs.statSync(p).size;
  }
  return total;
}

// 实测全部指标。同步 runner(默认 spawnSync)可注入便于单测。
// 失败(check 50k / run hello / 缓存 miss-hit 校验 / web 或 AOT 构建 / MCP driver)→ throw Error(具名);
// native 为 best-effort(失败/缺编译器/C1 → null 不抛)。临时目录 finally 清理。
export function measurePerf(opts = {}) {
  const {
    mingPath,
    cwd = process.cwd(),
    quick = false,
    count,
    runner = spawnSync,
    nodePath = process.execPath,
    timeoutMs = 120000,
    treeKiller = killProcessTree,
  } = opts;
  if (typeof mingPath !== 'string' || !mingPath) throw new Error('measurePerf 需要 mingPath');
  if (typeof runner !== 'function') throw new Error('measurePerf:runner 必须是函数');
  const runs = count ?? (quick ? 1 : 3);
  if (!Number.isInteger(runs) || runs < 1) throw new Error(`measurePerf:count 需为正整数(得到 ${count})`);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-perf-'));
  const driverPath = MCP_DRIVER_PATH;
  try {
    const { file: fixture } = writePerfFixture(tmpDir, PERF_ASSIGN_LINES);
    const baseEnv = cleanEnv();
    const once = (args, extra = {}) => {
      const t0 = process.hrtime.bigint();
      const r = runner(nodePath, args, { cwd, encoding: 'utf8', timeout: timeoutMs, env: baseEnv, ...extra });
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
    const runHelloRssKb = [];
    for (let i = 0; i < runs; i++) {
      const { ms, r } = once([mingPath, 'run', 'examples/hello.ming'], { env: { ...baseEnv, MING_PERF_RSS: '1' } });
      mustOk(r, 'run examples/hello.ming');
      runHello.push(ms);
      const kb = parseRssKb(r.stderr);
      if (kb !== null && kb > 0) runHelloRssKb.push(kb);
    }
    const check = [];
    const rssKb = [];
    for (let i = 0; i < runs; i++) {
      // v1.27.0: 50k check 取样必须关闭检查缓存——同一 fixture 的 3 次取样若第 2/3 次命中
      // <cwd>/.ming-cache/check,中位数会变成缓存回放耗时(~147ms / RSS 48MB 而非 ~470ms / 248MB),基线失真。
      // perf 的目标是检查本身的耗时/内存,不是缓存命中;所以显式 MING_CHECK_CACHE=0(不读不写缓存)。
      const { ms, r } = once([mingPath, 'check', fixture], { env: { ...baseEnv, MING_PERF_RSS: '1', MING_CHECK_CACHE: '0' } });
      mustOk(r, 'check 50k fixture');
      check.push(ms);
      const kb = parseRssKb(r.stderr);
      if (kb !== null && kb > 0) rssKb.push(kb);
    }

    // P4-0: 检查缓存命中回放(临时 cwd 内同一 50k fixture;冷 miss 校验后 runs 次命中)。
    const cacheEnv = { ...baseEnv, MING_CHECK_CACHE: '1', MING_CHECK_CACHE_LOG: '1' };
    {
      const { r } = once([mingPath, 'check', 'perf50k.ming', '--json'], { cwd: tmpDir, env: cacheEnv });
      mustOk(r, 'check cache cold miss');
      if (!/^\[check-cache\] miss$/m.test(String(r?.stderr ?? ''))) {
        throw new Error('check cache cold miss 失败:缺少 [check-cache] miss 标记');
      }
    }
    const cacheHit = [];
    const cacheHitRssKb = [];
    for (let i = 0; i < runs; i++) {
      const { ms, r } = once([mingPath, 'check', 'perf50k.ming', '--json'], {
        cwd: tmpDir,
        env: { ...cacheEnv, MING_PERF_RSS: '1' },
      });
      mustOk(r, 'check cache hit');
      if (!/^\[check-cache\] hit$/m.test(String(r?.stderr ?? ''))) {
        throw new Error('check cache hit 失败:缺少 [check-cache] hit 标记');
      }
      cacheHit.push(ms);
      const kb = parseRssKb(r.stderr);
      if (kb !== null && kb > 0) cacheHitRssKb.push(kb);
    }

    // P4-0: MCP warm — 单个 driver 进程内 initialize + initialized + runs 次 tools/call ming_check。
    // 外层 spawnSync 超时必须严格大于 driver 内部 timeout(--timeout <timeoutMs>),留 10s 让 driver
    // 自行超时清理并 exit 非 0;外层仅在 driver 卡死时以 SIGKILL 兜底,并按 pid 尝试回收进程树(detached 组)。
    let mcpCalls = null;
    {
      const mcpPidFile = path.join(tmpDir, 'mcp-server.pid');
      const { r } = once([driverPath, '--runs', String(runs), '--timeout', String(timeoutMs), '--pid-file', mcpPidFile], {
        env: { ...baseEnv, MING_CHECK_CACHE: '0' },
        timeout: timeoutMs + MCP_OUTER_TIMEOUT_MARGIN_MS,
        detached: process.platform !== 'win32',
        killSignal: 'SIGKILL',
      });
      if (r && r.pid && (r.error || r.signal)) {
        // 外层兜底:杀 driver 树 + 读取 driver 写下的 MCP 服务器 pid(POSIX 新进程组/Windows taskkill /T)再杀。
        treeKiller(r.pid);
        try {
          const childPid = Number(fs.readFileSync(mcpPidFile, 'utf8').trim());
          if (Number.isInteger(childPid) && childPid > 0) treeKiller(childPid);
        } catch { /* pid 文件缺失/损坏时仅杀 driver */ }
      }
      mustOk(r, 'mcp warm driver');
      const rawOut = String(r?.stdout ?? '').trim();
      const lines = rawOut.split(/\r?\n/).filter(Boolean);
      let parsed = null;
      try { parsed = JSON.parse(rawOut); } catch { parsed = null; }
      if (!parsed || parsed.ok !== true || lines.length !== 1 || !Array.isArray(parsed.calls_ms)
        || parsed.calls_ms.length !== runs || !parsed.calls_ms.every((x) => isNum(x) && x >= 0)) {
        throw new Error(`mcp warm driver 输出无效:${JSON.stringify(parsed)}`);
      }
      mcpCalls = parsed.calls_ms;
    }

    // P4-0: 构建类指标(每个仅构建/计量一次,与 runs/quick 无关)。
    const exactBuild = (args, label, buildCwd) => {
      const { r } = once(args, buildCwd ? { cwd: buildCwd } : {});
      mustOk(r, label);
      return r;
    };
    const webKb = (example, outName) => {
      const outDir = path.join(tmpDir, outName);
      exactBuild([mingPath, 'build', '--target', 'web', example, '--out', outDir, '--json'], `build web ${example}`);
      let bytes = 0;
      for (const name of PERF_WEB_FILES) {
        const p = path.join(outDir, name);
        if (!fs.existsSync(p)) throw new Error(`web 产物缺失:${p}`);
        bytes += fs.statSync(p).size;
      }
      return round1(bytes / 1024);
    };
    const webFibKb = webKb('examples/web_fib.ming', 'web-fib');
    const webMathKb = webKb('examples/web_math.ming', 'web-math');

    const aotDir = path.join(tmpDir, 'aot-proj');
    fs.mkdirSync(aotDir, { recursive: true });
    fs.writeFileSync(path.join(aotDir, 'ming.toml'), '[project]\nname = "perf_aot"\nversion = "0.1.0"\nentry = "main.ming"\n', 'utf8');
    fs.writeFileSync(path.join(aotDir, 'main.ming'), 'fn main() with io {\n    print("hi");\n}\n', 'utf8');
    exactBuild([mingPath, 'build', '--json'], 'build aot project', aotDir);
    const aotDist = path.join(aotDir, 'dist');
    if (!fs.existsSync(aotDist)) throw new Error(`aot 产物缺失:${aotDist}`);
    const aotTotalKb = round1(dirBytes(aotDist) / 1024);
    const aotBytecodeFile = path.join(aotDist, 'app.bytecode.json');
    if (!fs.existsSync(aotBytecodeFile)) throw new Error(`aot 字节码产物缺失:${aotBytecodeFile}`);
    const aotBytecodeKb = round1(fs.statSync(aotBytecodeFile).size / 1024);

    // P4-0: native best-effort(失败/缺编译器/C1 → 两项均 null,从不抛错)。
    let nativeCKb = null;
    let nativeExeKb = null;
    try {
      const nativeOut = path.join(tmpDir, 'native');
      const { r } = once([mingPath, 'build', '--target', 'native', 'examples/hello.ming', '--out', nativeOut, '--json']);
      if (r && !r.error && r.status === 0) {
        const cFile = path.join(nativeOut, 'hello.c');
        const exeFile = path.join(nativeOut, process.platform === 'win32' ? 'hello.exe' : 'hello');
        if (fs.existsSync(cFile)) nativeCKb = round1(fs.statSync(cFile).size / 1024);
        if (fs.existsSync(exeFile)) nativeExeKb = round1(fs.statSync(exeFile).size / 1024);
      }
    } catch { /* best-effort: null */ }

    const node_boot_ms = round1(median(nodeBoot));
    const startup_ms = round1(median(startup));
    return {
      node_boot_ms,
      startup_ms,
      startup_overhead_ms: Math.max(0, round1(startup_ms - node_boot_ms)),
      check_50k_ms: round1(median(check)),
      run_hello_ms: round1(median(runHello)),
      peak_rss_mb: rssKb.length ? round1(median(rssKb) / 1024) : null,
      run_hello_rss_mb: runHelloRssKb.length ? round1(median(runHelloRssKb) / 1024) : null,
      check_cache_hit_ms: round1(median(cacheHit)),
      check_cache_hit_rss_mb: cacheHitRssKb.length ? round1(median(cacheHitRssKb) / 1024) : null,
      mcp_warm_ms: round1(median(mcpCalls)),
      web_fib_kb: webFibKb,
      web_math_kb: webMathKb,
      aot_total_kb: aotTotalKb,
      aot_bytecode_kb: aotBytecodeKb,
      native_c_kb: nativeCKb,
      native_exe_kb: nativeExeKb,
    };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* 尽力清理 */ }
  }
}

// 计算门禁阈值 = 实测×余量(ceil;最小 1,避免 0 阈值);null/缺失指标省略。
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
  row('run_hello_rss_mb', fm(m.run_hello_rss_mb, 'MB'), '(run hello 子进程 maxRSS,KB→MB)');
  row('check_cache_hit_ms', fm(m.check_cache_hit_ms, 'ms'), '(check 缓存命中回放,含 Node 启动)');
  row('check_cache_hit_rss_mb', fm(m.check_cache_hit_rss_mb, 'MB'), '(缓存命中子进程 maxRSS,KB→MB)');
  row('mcp_warm_ms', fm(m.mcp_warm_ms, 'ms'), '(MCP ming_check tools/call 中位,不含启动)');
  row('web_fib_kb', fm(m.web_fib_kb, 'KB'), '(examples/web_fib.ming web 目标 4 文件合计)');
  row('web_math_kb', fm(m.web_math_kb, 'KB'), '(examples/web_math.ming web 目标 4 文件合计)');
  row('aot_total_kb', fm(m.aot_total_kb, 'KB'), '(临时项目 dist/ 递归合计)');
  row('aot_bytecode_kb', fm(m.aot_bytecode_kb, 'KB'), '(临时项目 dist/app.bytecode.json)');
  row('native_c_kb', fm(m.native_c_kb, 'KB'), '(native hello.c;失败/缺编译器 → N/A)');
  row('native_exe_kb', fm(m.native_exe_kb, 'KB'), '(native hello 可执行;失败/缺编译器 → N/A)');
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
