// src/allocreport.js — 分配可观测纯模块(ADR-034,plan §23 Wave 2 B2)。
//
// 职责:聚合 chargeAllocBytes(唯一计费 sink)的观测事件(按源码位置合计/次数/单次最大),
// 按确定性全序取 top-N,渲染人读文本;JSON 由调用方序列化。零依赖、无副作用、确定性:
// 不含时间/随机/进程 id;排序用码元比较而非 localeCompare。
//
// 只读观测:本模块从不修改配额计数器,也不参与 allocBytes/maxAlloc 判定;报告里的
// 数字单位是既有"配额单位"(混合:Vec/Map 元素、str 字符、文件字节、目录条目),
// 不是字节、不是 RSS。

export const ALLOC_TOP_N = 20;

// trace 形状:{ sites: Map<key, {file,line,col,alloc,count,max_single}>, events, peak, failure }
export function createAllocTrace() {
  return { sites: new Map(), events: 0, peak: 0, failure: null };
}

// span 缺失/缺字段 → file:null, line:0, col:0(单独进 <unknown> 桶)。
function siteOf(span) {
  return {
    file: span?.file ?? null,
    line: span?.line ?? 0,
    col: span?.col ?? 0,
  };
}

// 记录一次计费事件。调用方(Interp.chargeAllocBytes)保证 n > 0,并在 allocBytes += n
// 之后、allocBytes > maxAlloc 抛 Panic 之前调用:因此越限时写下的 failure 与 M4011
// 诊断同源(同 span、同 attempted = 越限时累计分配值)。
export function recordAlloc(trace, n, span, allocBytesAfter, maxAlloc) {
  if (!trace || !(n > 0)) return;
  const { file, line, col } = siteOf(span);
  const key = JSON.stringify([file, line, col]);
  let site = trace.sites.get(key);
  if (!site) {
    site = { file, line, col, alloc: 0, count: 0, max_single: 0 };
    trace.sites.set(key, site);
  }
  site.alloc += n;
  site.count += 1;
  if (n > site.max_single) site.max_single = n;
  trace.events += 1;
  if (allocBytesAfter > trace.peak) trace.peak = allocBytesAfter;
  if (allocBytesAfter > maxAlloc) {
    trace.failure = {
      code: 'M4011',
      file,
      line,
      col,
      attempted: allocBytesAfter,
      limit: maxAlloc,
    };
  }
}

// file 码元升序,null 排最后(不用 localeCompare:locale 会漂移)。
function cmpFile(a, b) {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

// 全序:1) alloc 降序;2) count 降序;3) file 码元升序(null 最后);4) line 升序;5) col 升序。
function compareSites(a, b) {
  if (a.alloc !== b.alloc) return b.alloc - a.alloc;
  if (a.count !== b.count) return b.count - a.count;
  const fc = cmpFile(a.file, b.file);
  if (fc !== 0) return fc;
  if (a.line !== b.line) return a.line - b.line;
  return a.col - b.col;
}

// 只读快照:排序/切片,返回纯数据对象(ADR-034 §5.2 schema)。
// meta:{ total, limit, engine, wasm };limit 非有限值 → null(JSON 无 Infinity)。
export function finalizeAllocReport(trace, meta = {}) {
  const all = trace?.sites ? [...trace.sites.values()] : [];
  all.sort(compareSites);
  const listed = all.slice(0, ALLOC_TOP_N);
  const totalSites = all.length;
  const limit = Number.isFinite(meta.limit) ? meta.limit : null;
  const f = trace?.failure;
  const failure = f
    ? {
        code: f.code ?? 'M4011',
        file: f.file ?? null,
        line: f.line ?? 0,
        col: f.col ?? 0,
        attempted: f.attempted ?? 0,
        limit: Number.isFinite(f.limit) ? f.limit : null,
      }
    : null;
  return {
    version: 1,
    engine: meta.engine ?? 'vm',
    wasm: !!meta.wasm,
    unit: 'quota',
    total: meta.total ?? 0,
    limit,
    peak: trace?.peak ?? 0,
    events: trace?.events ?? 0,
    total_sites: totalSites,
    omitted_sites: Math.max(0, totalSites - listed.length),
    top_n: ALLOC_TOP_N,
    sites: listed.map((s) => ({
      file: s.file,
      line: s.line,
      col: s.col,
      alloc: s.alloc,
      count: s.count,
      max_single: s.max_single,
    })),
    failure,
  };
}

// 人读多行文本(ADR-034 §5.2;字段固定,列宽按本次列出的分配点对齐)。
export function formatAllocReportText(report) {
  const limitText = report.limit === null ? '无上限' : String(report.limit);
  const lines = [
    `内存报告(单位=配额单位,非字节/非 RSS):合计 ${report.total} / 上限 ${limitText};峰值 ${report.peak};事件 ${report.events};分配点 ${report.total_sites}(列出 ${report.sites.length})`,
  ];
  const locs = report.sites.map((s) => (s.file === null ? '<unknown>' : `${s.file}:${s.line}:${s.col}`));
  let allocW = 1;
  for (const s of report.sites) allocW = Math.max(allocW, String(s.alloc).length);
  let locW = 0;
  for (const l of locs) locW = Math.max(locW, l.length);
  for (let i = 0; i < report.sites.length; i++) {
    const s = report.sites[i];
    lines.push(`  ${String(s.alloc).padEnd(allocW)}  ${locs[i].padEnd(locW)}  (${s.count} 次,单次最大 ${s.max_single})`);
  }
  if (report.failure) {
    const f = report.failure;
    const floc = f.file === null ? '<unknown>' : `${f.file}:${f.line}:${f.col}`;
    const flimit = f.limit === null ? '无上限' : String(f.limit);
    lines.push(`失败位置: ${floc} (M4011;累计尝试 ${f.attempted} > 上限 ${flimit})。`);
  }
  return lines.join('\n');
}
