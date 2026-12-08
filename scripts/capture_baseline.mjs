#!/usr/bin/env node
// scripts/capture_baseline.mjs — ADR-028 蹦床化「改造前后」基线采集与对照(plan §15.2 W1-B / W3-A)
//
// 记录三类基线,并提供一键对照:
//   ① probe —— 暂停/恢复探针(scripts/probe_async_resume.mjs --json)
//        判据:帧深 1 的 matched/tried 不得下降(当前 66/66);帧深 ≥2 允许由 0 翻转为全一致;
//              pausePoints 不得减少。来源:ADR-028 §7.1 门槛 2/3、ADR-027 §7.6。
//   ② bench —— 性能基准(tests/bench.mjs,VM 腿/tree 腿耗时)
//        判据:VM 腿墙钟退化 > +5% 即 FAIL。来源:ADR-028 §5 R7、plan §15.2 W3-A。
//   ③ aot —— 固定样本 AOT 产物指纹(`node bin/ming.js build --json --clean-cache`)
//        判据:字节码产物文件 sha256 前后逐一相同;任一新增加/缺失 → FAIL。
//        `dist/runtime/**`(src/*.js 副本)的**内容变化**默认只作 INFO(蹦床化必然改变),
//        但其**缺失/新增**计入 FAIL,且 runtime 集合整体消失(基线 >0 → 改造后 0)单独 FAIL。
//        来源:ADR-028 §4.1、§7.1 门槛 8。
//
// 用法:
//   node scripts/capture_baseline.mjs --out <path.json> [--label <文本>]
//   node scripts/capture_baseline.mjs --compare <before.json> <after.json> [--include-runtime]
//
// 退出码:
//   0 = 采集成功 / 对照无 FAIL
//   1 = 对照存在 FAIL(任一 FAIL)
//   2 = 用法错误 / 采集失败(probe/build 不可用)
//
// 判据总则(X5):**零证据即 FAIL** —— 空集合(byDepth/items/files)、字段缺失、形状非法、
// 项集合不一致都不是"没有差异",一律 FAIL;绝不用 SKIP/PASS 掩盖未采集到证据。
// 仅「基线 aot.mode=source,本轮不适用」保留 SKIP,并在汇总行逐个点名 SKIP 块。
//
// 设计约束:
//   - 零第三方依赖,只用 Node 内置模块(node:fs/path/os/crypto/child_process);
//   - 输出 JSON 确定性:键序固定、数组序固定,不含时间戳/主机名/绝对路径;耗时字段是唯一波动项;
//   - 不改 tests/bench.mjs(它没有 --json,本工具只做文本正则提取);
//   - 不改 scripts/probe_async_resume.mjs(只以子进程消费其 --json 输出)。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PROBE = path.join(HERE, 'probe_async_resume.mjs');
const BENCH = path.join(ROOT, 'tests', 'bench.mjs');
const MING = path.join(ROOT, 'bin', 'ming.js');

// JSON 格式版本:字段只增不改;对照端据此拒绝不认识的格式。
const FORMAT = 1;
// bench VM 腿退化阈值(百分点)。ADR-028 §5 R7:VM 腿墙钟退化 > 5% 即 REJECT。
const BENCH_FAIL_PCT = 5;
// 子进程超时:bench 在慢机上可跑数分钟;probe 扫描 400+ 暂停点约数秒;build 约数百毫秒。
const TIMEOUT_PROBE_MS = 5 * 60 * 1000;
const TIMEOUT_BENCH_MS = 15 * 60 * 1000;
const TIMEOUT_BUILD_MS = 5 * 60 * 1000;
const MAX_BUFFER = 64 * 1024 * 1024;

const USAGE = [
  '用法:',
  '  node scripts/capture_baseline.mjs --out <path.json> [--label <文本>]',
  '  node scripts/capture_baseline.mjs --compare <before.json> <after.json> [--include-runtime]',
  '',
  '  --out              采集 probe/bench/aot 三块基线并写 JSON',
  '  --label            可选标签(调用方传入版本/分支等信息;本工具不自动采时间/主机名)',
  '  --compare          对照两份基线并按判据打印 PASS/FAIL/SKIP 汇总',
  '  --include-runtime  把 dist/runtime/** 的 sha256 内容差异也计入 aot FAIL',
  '                     (runtime 文件缺失/新增默认已计入 FAIL;此项只影响"内容变化")',
].join('\n');

// ── 参数解析 ────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const out = { mode: null, outPath: null, compare: [], label: null, includeRuntime: false };
  const setMode = (m) => {
    if (out.mode !== null && out.mode !== m) throw new Error(`--out 与 --compare 不能同时使用`);
    out.mode = m;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      console.log(USAGE);
      process.exit(0);
    } else if (a === '--out') {
      if (i + 1 >= argv.length) throw new Error('--out 缺少路径');
      setMode('capture');
      out.outPath = argv[++i];
    } else if (a === '--compare') {
      if (i + 2 >= argv.length) throw new Error('--compare 需要两个文件路径');
      setMode('compare');
      out.compare = [argv[++i], argv[++i]];
    } else if (a === '--label') {
      if (i + 1 >= argv.length) throw new Error('--label 缺少文本');
      out.label = argv[++i];
    } else if (a === '--include-runtime') {
      out.includeRuntime = true;
    } else {
      throw new Error(`未知参数:${a}`);
    }
  }
  if (out.mode === null) throw new Error('需要 --out 或 --compare 之一');
  return out;
}

// ── 子进程执行 ──────────────────────────────────────────────────────────────
// 统一用 process.execPath(当前 Node)启动,保证与调用方同一个运行时。
// 返回 spawnSync 结果;启动失败/超时以异常抛出(附带可读原因)。
function runNode(script, args, { cwd = ROOT, timeoutMs }) {
  const r = spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: MAX_BUFFER,
    windowsHide: true,
  });
  if (r.error) {
    const reason = r.error.code === 'ETIMEDOUT' ? `超时(>${timeoutMs}ms)` : r.error.message;
    throw new Error(`启动 ${path.basename(script)} 失败:${reason}`);
  }
  return r;
}

// 取 stderr 末尾若干字符用于错误信息(避免把整段日志塞进 JSON/终端)。
function tail(text, n = 400) {
  const s = String(text ?? '').trim();
  return s.length > n ? s.slice(-n) : s;
}

// ── ① probe:暂停/恢复探针 ─────────────────────────────────────────────────
// probe 的退出码约定:verdict === 'go' 时 0,否则 1 —— 非 0 是**正常**的,不能当失败。
function captureProbe() {
  const r = runNode(PROBE, ['--json'], { timeoutMs: TIMEOUT_PROBE_MS });
  if (r.status !== 0 && r.status !== 1) {
    throw new Error(`probe 异常退出(exit ${r.status}):${tail(r.stderr)}`);
  }
  let report;
  try {
    report = JSON.parse(r.stdout);
  } catch {
    // 防御:若 stdout 混入非 JSON 前后缀,截取首个 '{' 到最后一个 '}' 再试一次。
    const s = r.stdout ?? '';
    const start = s.indexOf('{');
    const end = s.lastIndexOf('}');
    if (start === -1 || end <= start) {
      throw new Error(`probe stdout 不是 JSON:${tail(s)}`);
    }
    try {
      report = JSON.parse(s.slice(start, end + 1));
    } catch (e) {
      throw new Error(`probe JSON 解析失败:${e.message}`);
    }
  }

  // 数字字段硬校验:probe 契约变化时宁可采集中断,也不要写出一份缺字段的"假基线"。
  const num = (v, what) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`probe 字段缺失/非数字:${what}`);
    return v;
  };
  const str = (v, what) => {
    if (typeof v !== 'string') throw new Error(`probe 字段缺失/非字符串:${what}`);
    return v;
  };
  const p1 = report.p1_pauseReachable ?? {};
  const p2 = report.p2_stateSurvival ?? {};
  const p3 = Array.isArray(report.p3_resumeByDepth) ? report.p3_resumeByDepth : null;
  if (!p3) throw new Error('probe 字段缺失:p3_resumeByDepth');
  // X5:空集合不写进基线(否则对照端拿到的就是"零证据")。
  if (p3.length === 0) throw new Error('probe p3_resumeByDepth 为空(零证据),拒绝写出基线');

  return {
    // 数据来源与退出码:exitCode 1 = verdict 非 go(预期状态之一)
    source: 'scripts/probe_async_resume.mjs --json',
    exitCode: r.status,
    verdict: str(report.verdict, 'verdict'),
    // 参考路径(不暂停跑到底)的步数/输出/退出码;改造前后 steps 变化只作 INFO,不作为判据。
    reference: {
      steps: num(report.reference?.steps, 'reference.steps'),
      out: str(report.reference?.out, 'reference.out'),
      exitCode: num(report.reference?.exitCode, 'reference.exitCode'),
    },
    // P1 暂停点可达:扫描到的暂停点数 / 已产出输出是参考前缀的点数(判据:pausePoints 不得减少)
    pausePoints: num(p1.pausePoints, 'p1_pauseReachable.pausePoints'),
    boundaryOk: num(p1.boundaryOk, 'p1_pauseReachable.boundaryOk'),
    // P2 状态存活:停下那刻 frames.length > 0 的暂停点数(改造前 432/432)
    framesAlive: num(p2.framesAlive, 'p2_stateSurvival.framesAlive'),
    // P3 按帧深分组:每层 {depth, tried, matched}
    // 判据:帧深 1 matched/tried 不得下降;帧深 ≥2 允许由 0 翻转为全一致(见 compareProbe)。
    byDepth: p3.map((d, i) => ({
      depth: num(d.depth, `p3_resumeByDepth[${i}].depth`),
      tried: num(d.tried, `p3_resumeByDepth[${i}].tried`),
      matched: num(d.matched, `p3_resumeByDepth[${i}].matched`),
    })),
  };
}

// ── ② bench:性能基准(文本解析) ───────────────────────────────────────────
// tests/bench.mjs 没有 --json(且本任务禁止改它),只有文本行:
//   `<名称补齐22列> tree=<N>ms  vm=<N>ms  提速 <X>x[  cc=<N>ms  cc/vm <X>x][ invariant 重查(中位): ...]`
// 这里只按行正则提取稳定字段;解析不到任何一项时记 error,对照端如实 SKIP。
const BENCH_LINE = /^(.+?)\s+tree=\s*([\d.]+)ms\s+vm=\s*([\d.]+)ms\s+提速\s+([\d.]+)x(.*)$/;
const BENCH_INVARIANT = /invariant 重查\(中位\):\s*vm\s+([\d.]+)\s*µs\/次.*?tree\s+([\d.]+)\s*µs\/次/;
const BENCH_CC = /cc=\s*([\d.]+)ms\s+cc\/vm\s+([\d.]+)x/;

function captureBench() {
  const r = runNode(BENCH, [], { timeoutMs: TIMEOUT_BENCH_MS });
  const items = [];
  const invariant = [];
  for (const raw of String(r.stdout ?? '').split(/\r?\n/)) {
    const m = BENCH_LINE.exec(raw);
    if (!m) continue;
    const name = m[1].trim();
    const extra = m[5] ?? '';
    const inv = BENCH_INVARIANT.exec(extra);
    if (inv) {
      invariant.push({
        name, // 契约 invariant 成本项的 µs/次 中位数(信息性;不参与 >5% 判据,噪声远大于 µs 级差异)
        vmUsMedian: Number(inv[1]),
        treeUsMedian: Number(inv[2]),
      });
    }
    const cc = BENCH_CC.exec(extra);
    items.push({
      name,                                  // bench 项名(对照主键;bench.mjs 改名 → 对照 SKIP 并列出)
      treeMs: Number(m[2]),                  // tree 腿最小耗时(ms)
      vmMs: Number(m[3]),                    // VM 腿最小耗时(ms)—— 判据字段
      speedup: Number(m[4]),                 // tree/vm 提速比(信息性)
      ccMs: cc ? Number(cc[1]) : null,       // C 腿最小耗时(ms;无编译器/不资格时 null)
      ccPerVm: cc ? Number(cc[2]) : null,    // cc/vm 加速比(信息性)
    });
  }
  // 汇总(耗时合计;对照只用于展示,不单独判 FAIL)
  const total = {
    treeMs: items.reduce((s, x) => s + x.treeMs, 0),
    vmMs: items.reduce((s, x) => s + x.vmMs, 0),
  };
  let error = null;
  if (r.status !== 0) {
    error = `bench 退出码 ${r.status}:${tail(r.stderr)}`;
  } else if (items.length === 0) {
    error = `bench 输出未解析出任何基准项(stdout ${String(r.stdout ?? '').split(/\r?\n/).length} 行)`;
  }
  return {
    source: 'tests/bench.mjs',
    exitCode: r.status,
    parse: 'text-regex',                    // bench 无 --json,只能文本提取
    fields: ['treeMs', 'vmMs', 'speedup', 'ccMs', 'ccPerVm'],
    // benchRaw 摘要:只放确定性计数(行数会因 WARN 行随耗时变化,故不记录,保 JSON 确定性)
    benchRaw: {
      itemCount: items.length,
      invariantCount: invariant.length,
    },
    items,
    invariant,
    total,
    error,
  };
}

// ── ③ aot:固定样本构建 + 产物指纹 ─────────────────────────────────────────
// 样本 = 临时项目目录(不污染仓库根):ming.toml + main.ming,纯字节码函数,
// 不含 sync/trait/unsafe/net/eval/asm(任一都会让 build 回退源码模式)。
const AOT_MANIFEST = [
  '[project]',
  'name = "capture-baseline-sample"',
  'version = "0.1.0"',
  'entry = "main.ming"',
  '',
].join('\n');
const AOT_ENTRY = 'main.ming';
const AOT_PROGRAM = [
  'fn fib(n: i64) -> i64 {',
  '    if n < 2 {',
  '        return n;',
  '    }',
  '    return fib(n - 1) + fib(n - 2);',
  '}',
  '',
  'fn sum_loop(n: i64) -> i64 {',
  '    let mut total = 0;',
  '    let mut i = 1;',
  '    while i <= n {',
  '        total += i;',
  '        i += 1;',
  '    }',
  '    return total;',
  '}',
  '',
  'fn pick(a: i64, b: i64) -> i64 {',
  '    if a > b {',
  '        return a;',
  '    }',
  '    return b;',
  '}',
  '',
  'fn main() with io {',
  '    let s = fib(10) + sum_loop(10);',
  '    print(str(pick(s, 42)));',
  '}',
  '',
].join('\n');

// 递归收集目录下全部文件(返回绝对路径)。排序由调用端统一做,避免依赖 readdir 顺序。
function walkFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, out);
    else out.push(p);
  }
  return out;
}

function sha256File(p) {
  return createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

function captureAot() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-baseline-aot-'));
  try {
    fs.writeFileSync(path.join(tmp, 'ming.toml'), AOT_MANIFEST, 'utf8');
    fs.writeFileSync(path.join(tmp, AOT_ENTRY), AOT_PROGRAM, 'utf8');
    // --clean-cache:强制全量重建(临时目录本是空缓存,加上它避免未来复用残留);
    // cwd 指向临时项目:build 的项目模式从 cwd 向上找 ming.toml,产物落 <tmp>/dist。
    const r = runNode(MING, ['build', '--json', '--clean-cache'], { cwd: tmp, timeoutMs: TIMEOUT_BUILD_MS });
    if (r.status !== 0) {
      throw new Error(`aot 样本 build 失败(exit ${r.status}):${tail(r.stderr)}`);
    }
    const dist = path.join(tmp, 'dist');
    if (!fs.existsSync(dist)) throw new Error('aot 样本 build 未产出 dist/(检查 bin/ming.js build 用法是否变化)');
    // 只对 dist/** 取指纹:.ming-cache/build-cache.json 含 builtAt 时间戳(非确定性),且它是缓存不是产物。
    // 路径统一用项目相对、正斜杠形式(跨平台 JSON 稳定)。
    const files = {};
    for (const abs of walkFiles(dist)) {
      const rel = path.relative(tmp, abs).split(path.sep).join('/');
      files[rel] = sha256File(abs);
    }
    const sortedFiles = {};
    for (const k of Object.keys(files).sort()) sortedFiles[k] = files[k];
    // X5:空指纹集 = 零证据,采集端就拒绝(否则对照端只能拿空集合"全 PASS")。
    if (Object.keys(sortedFiles).length === 0) {
      throw new Error('aot 样本 build 未产出任何文件(零证据),拒绝写出基线');
    }
    // 产物形态:app.bytecode.json 存在 = 字节码模式;否则 build 回退源码模式(样本不该出现)。
    const mode = Object.prototype.hasOwnProperty.call(sortedFiles, 'dist/app.bytecode.json') ? 'bytecode' : 'source';
    return {
      source: 'bin/ming.js build --json --clean-cache(临时项目目录)',
      sample: {
        name: 'capture-baseline-sample',
        entry: AOT_ENTRY,
        // 程序文本随基线一起落盘,便于审计"这个指纹对应哪份输入"(固定常量,确定性)。
        program: AOT_PROGRAM,
      },
      mode,
      // {相对路径: sha256};含 dist/runtime/** 全量文件(满足"对产出的每个文件算 sha256")。
      files: sortedFiles,
      fileCount: Object.keys(sortedFiles).length,
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ── 采集入口 ────────────────────────────────────────────────────────────────
function runCapture(args) {
  const label = args.label;
  process.stdout.write(`采集基线:probe ... `);
  const probe = captureProbe();
  process.stdout.write('ok\n');
  process.stdout.write(`采集基线:bench(tests/bench.mjs,可能需数分钟)... `);
  const bench = captureBench();
  process.stdout.write(bench.items.length ? `ok(${bench.items.length} 项)\n` : `未解析(${bench.error ?? '无输出'})\n`);
  process.stdout.write(`采集基线:aot(build 固定样本)... `);
  const aot = captureAot();
  process.stdout.write(`ok(${aot.mode},${aot.fileCount} 文件)\n`);

  const baseline = {
    tool: 'capture_baseline',
    format: FORMAT,
    label,               // 由调用方传入;本工具不自动写时间戳/主机名,保证确定性
    probe,
    bench,
    aot,
  };

  const outAbs = path.resolve(args.outPath);
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  fs.writeFileSync(outAbs, JSON.stringify(baseline, null, 2) + '\n', 'utf8');

  // 人读摘要(不进入 JSON)
  const d1 = probe.byDepth.find((d) => d.depth === 1);
  const deep = probe.byDepth.filter((d) => d.depth > 1);
  const deepTried = deep.reduce((s, d) => s + d.tried, 0);
  const deepMatched = deep.reduce((s, d) => s + d.matched, 0);
  console.log('');
  console.log(`已写入 ${outAbs}${label ? `(label: ${label})` : ''}`);
  console.log(`  probe: verdict=${probe.verdict}, pausePoints=${probe.pausePoints}, 帧深1=${d1 ? `${d1.matched}/${d1.tried}` : '缺失'}, 帧深≥2=${deepMatched}/${deepTried}`);
  console.log(`  bench: ${bench.items.length} 项,VM 合计 ${bench.total.vmMs}ms`);
  console.log(`  aot: mode=${aot.mode}, ${aot.fileCount} 个文件 sha256`);
  return 0;
}

// ── 对照:probe ─────────────────────────────────────────────────────────────
// 判据(ADR-028 §7.1 门槛 2/3):
//   - pausePoints 不得减少;
//   - 帧深 1 的 matched/tried 不得下降(改造前 66/66);
//   - 帧深 ≥2 允许变好(0 → 全一致),但不得变差(缺层/匹配数下降 → FAIL)。
// X5:零证据不得 PASS —— byDepth 为空 / 层集合不一致都必须 FAIL。
// 审查实测:`byDepth: []` 曾三块全 PASS、exit 0(空集合被当成"没有差异")。
function compareProbe(before, after) {
  const lines = [];
  const issues = [];
  const badDepthRow = (d) => !d
    || typeof d.depth !== 'number' || !Number.isFinite(d.depth)
    || typeof d.tried !== 'number' || !Number.isFinite(d.tried)
    || typeof d.matched !== 'number' || !Number.isFinite(d.matched);
  const badBlock = (x) => !x || !Array.isArray(x.byDepth) || x.byDepth.some(badDepthRow)
    || typeof x.pausePoints !== 'number' || !Number.isFinite(x.pausePoints);
  if (!before || !after || badBlock(before) || badBlock(after)) {
    return {
      status: 'FAIL',
      lines: ['  (缺少 probe 块/字段或形状非法:零证据,FAIL)'],
      issues: ['probe 块缺失/字段非法(零证据)'],
    };
  }
  if (before.byDepth.length === 0 || after.byDepth.length === 0) {
    const which = [before.byDepth.length === 0 ? 'before' : '', after.byDepth.length === 0 ? 'after' : '']
      .filter(Boolean).join('/');
    return {
      status: 'FAIL',
      lines: [`  (byDepth 为空(${which}):零证据,FAIL)`],
      issues: [`probe byDepth 为空(零证据:${which})`],
    };
  }
  const bMap = new Map(before.byDepth.map((d) => [d.depth, d]));
  const aMap = new Map(after.byDepth.map((d) => [d.depth, d]));
  if (bMap.size !== before.byDepth.length || aMap.size !== after.byDepth.length) {
    return {
      status: 'FAIL',
      lines: ['  (byDepth 存在重复 depth:形状非法,FAIL)'],
      issues: ['probe byDepth 存在重复 depth'],
    };
  }
  const missingDepths = [...bMap.keys()].filter((d) => !aMap.has(d)).sort((x, y) => x - y);
  const extraDepths = [...aMap.keys()].filter((d) => !bMap.has(d)).sort((x, y) => x - y);
  if (missingDepths.length || extraDepths.length) {
    // 层集合必须与基线一致:改造后凭空少一层/多一层都说明帧深口径变了,无法逐层对照。
    if (missingDepths.length) {
      const detail = missingDepths.map((d) => `帧深 ${d}(基线 ${bMap.get(d).matched}/${bMap.get(d).tried})`).join('、');
      issues.push(`改造后缺少基线层:${missingDepths.join(',')}`);
      lines.push(`  [FAIL] 改造后缺少基线层:${detail}`);
    }
    if (extraDepths.length) {
      const detail = extraDepths.map((d) => `帧深 ${d}(${aMap.get(d).matched}/${aMap.get(d).tried})`).join('、');
      issues.push(`改造后出现基线不存在的层:${extraDepths.join(',')}`);
      lines.push(`  [FAIL] 改造后出现基线不存在的层:${detail}(层集合须与基线一致)`);
    }
  }

  if (after.pausePoints < before.pausePoints) {
    issues.push(`pausePoints 减少:${before.pausePoints} → ${after.pausePoints}`);
  }
  lines.push(`  verdict:        ${before.verdict ?? '?'} → ${after.verdict ?? '?'}`);
  lines.push(`  pausePoints:    ${before.pausePoints} → ${after.pausePoints}  ${after.pausePoints >= before.pausePoints ? 'PASS' : 'FAIL'}`);
  if (before.reference && after.reference && before.reference.steps !== after.reference.steps) {
    // steps 变化不是判据(只是执行轨迹的信号),如实提示人工核查。
    lines.push(`  reference.steps:${before.reference.steps} → ${after.reference.steps}(INFO:执行轨迹变化,非判据)`);
  }
  for (const d of [...bMap.keys()].sort((x, y) => x - y)) {
    const b = bMap.get(d);
    const a = aMap.get(d);
    if (!a) {
      // 层集合不一致已在上面登记 issue 与行,这里只补逐层明细。
      lines.push(`  帧深 ${String(d).padEnd(2)}:        ${b.matched}/${b.tried} → 缺失  FAIL`);
      continue;
    }
    const regressed = a.matched < b.matched || a.tried < b.tried;
    const improved = a.matched > b.matched;
    const mark = regressed ? 'FAIL' : improved ? 'PASS(改善)' : 'PASS';
    if (regressed) issues.push(`帧深 ${d} 退化:${b.matched}/${b.tried} → ${a.matched}/${a.tried}`);
    lines.push(`  帧深 ${String(d).padEnd(2)}:        ${b.matched}/${b.tried} → ${a.matched}/${a.tried}  ${mark}`);
  }
  for (const d of extraDepths) {
    const a = aMap.get(d);
    lines.push(`  帧深 ${String(d).padEnd(2)}:        新增 ${a.matched}/${a.tried}(FAIL:层集合须与基线一致)`);
  }
  if (typeof before.boundaryOk === 'number' && typeof after.boundaryOk === 'number'
      && after.boundaryOk < before.boundaryOk) {
    // boundaryOk 不在 ADR 判据内,但下降说明暂停点语义有漂移,如实提示。
    lines.push(`  boundaryOk:     ${before.boundaryOk} → ${after.boundaryOk}(INFO:下降,人工核查)`);
  }
  return { status: issues.length ? 'FAIL' : 'PASS', lines, issues };
}

// ── 对照:bench(VM 腿 > +5% 即 FAIL)───────────────────────────────────────
// X5:vmMs 必须是有限正数——两侧都校验。null/NaN/0 不得被当成"改善 -100%"或"基线耗时 0,SKIP"。
// items 为空或项集合两侧不一致也是 FAIL(零证据/不可比),不再用 SKIP 掩盖。
function compareBench(before, after) {
  const lines = [];
  const issues = [];
  const badItem = (x) => !x || typeof x.name !== 'string' || x.name === ''
    || typeof x.vmMs !== 'number' || !Number.isFinite(x.vmMs) || x.vmMs <= 0;
  const fmtBad = (x) => `${x && typeof x.name === 'string' && x.name ? x.name : '(无名)'}=${x ? String(x.vmMs) : 'null'}`;
  if (!before || !after || !Array.isArray(before.items) || !Array.isArray(after.items)) {
    return {
      status: 'FAIL',
      lines: ['  (缺少 bench 块/字段:零证据,FAIL)'],
      issues: ['bench 块缺失/字段非法(零证据)'],
    };
  }
  if (before.items.length === 0 || after.items.length === 0) {
    const which = [before.items.length === 0 ? 'before' : '', after.items.length === 0 ? 'after' : '']
      .filter(Boolean).join('/');
    const reason = before.error || after.error || 'bench 未解析出基准项';
    return {
      status: 'FAIL',
      lines: [`  (bench 项为空(${which}):零证据,FAIL;${reason})`],
      issues: [`bench 项为空(零证据:${which})`],
    };
  }
  const bBad = before.items.filter(badItem);
  const aBad = after.items.filter(badItem);
  if (bBad.length || aBad.length) {
    if (bBad.length) {
      lines.push(`  [FAIL] 基线项 vmMs 非有限正数:${bBad.map(fmtBad).join('、')}`);
      issues.push(`基线 ${bBad.length} 项 vmMs 非有限正数`);
    }
    if (aBad.length) {
      lines.push(`  [FAIL] 改造后项 vmMs 非有限正数:${aBad.map(fmtBad).join('、')}`);
      issues.push(`改造后 ${aBad.length} 项 vmMs 非有限正数`);
    }
    return { status: 'FAIL', lines, issues };
  }
  const bMap = new Map(before.items.map((x) => [x.name, x]));
  const aMap = new Map(after.items.map((x) => [x.name, x]));
  if (bMap.size !== before.items.length || aMap.size !== after.items.length) {
    return {
      status: 'FAIL',
      lines: ['  (bench 项名重复:形状非法,FAIL)'],
      issues: ['bench 项名重复'],
    };
  }
  const missing = before.items.filter((x) => !aMap.has(x.name)).map((x) => x.name);
  const extra = after.items.filter((x) => !bMap.has(x.name)).map((x) => x.name);
  if (missing.length || extra.length) {
    // 项集合不同 → 不可逐项对照。X5:这不是"无法判定",而是证据缺口 → FAIL 并逐项列出。
    if (missing.length) {
      lines.push(`  [FAIL] after 中不存在:${missing.join('、')}`);
      issues.push(`改造后缺少 bench 项:${missing.join('、')}`);
    }
    if (extra.length) {
      lines.push(`  [FAIL] before 中不存在:${extra.join('、')}`);
      issues.push(`改造后新增 bench 项:${extra.join('、')}`);
    }
    return { status: 'FAIL', lines, issues };
  }

  let fails = 0;
  let maxDelta = null;
  let maxName = null;
  lines.push('  项                         before VM   after VM     ΔVM     判定');
  for (const b of before.items) {
    const a = aMap.get(b.name);
    const delta = ((a.vmMs - b.vmMs) / b.vmMs) * 100;
    if (maxDelta === null || delta > maxDelta) {
      maxDelta = delta;
      maxName = b.name;
    }
    const fail = delta > BENCH_FAIL_PCT;
    if (fail) fails++;
    const mark = fail ? 'FAIL' : 'PASS';
    const deltaText = `${delta >= 0 ? '+' : ''}${delta.toFixed(2)}%`;
    lines.push(`  ${b.name.padEnd(24)} ${String(b.vmMs).padStart(8)}ms ${String(a.vmMs).padStart(8)}ms   ${deltaText.padStart(7)}   ${mark}`);
  }
  const totalDelta = before.total && after.total && before.total.vmMs > 0
    ? ((after.total.vmMs - before.total.vmMs) / before.total.vmMs) * 100
    : null;
  if (totalDelta !== null) {
    lines.push(`  合计(参考,不计判据)      ${String(before.total.vmMs).padStart(8)}ms ${String(after.total.vmMs).padStart(8)}ms   ${`${totalDelta >= 0 ? '+' : ''}${totalDelta.toFixed(2)}%`.padStart(7)}`);
  }
  lines.push(`  阈值:VM 腿单次/单项变化 > +${BENCH_FAIL_PCT}% → FAIL(ADR-028 §5 R7);最大变化 ${maxName ?? 'n/a'} ${maxDelta === null ? 'n/a' : `${maxDelta >= 0 ? '+' : ''}${maxDelta.toFixed(2)}%`}`);
  return { status: fails ? 'FAIL' : 'PASS', lines, issues: fails ? [`${fails} 项 VM 腿退化 > ${BENCH_FAIL_PCT}%`] : [] };
}

// ── 对照:aot(字节码产物 sha256 逐一相同)─────────────────────────────────
// 判据分两层:
//   - 非 dist/runtime/** 的产物文件:内容/新增/缺失任一不同 → FAIL;
//   - dist/runtime/**(工具链源码副本,不是字节码产物):**只有「内容变化」**默认 INFO
//     (蹦床化必然改变 src/*.js 的副本);**missing/extra 计入 FAIL** —— 否则删掉
//     dist/runtime/src/vm.js、甚至整个 dist/runtime/ 都会被当成「没有差异」而 PASS,
//     而 dist/ming-app.mjs 依赖该目录。
//   - runtime 集合整体消失(before >0 且 after == 0)单独 FAIL,给出具名原因。
// --include-runtime 把 runtime 的内容差异也计入 FAIL(字面「所有文件逐一相同」口径)。
function compareAot(before, after, includeRuntime) {
  const lines = [];
  const issues = [];
  const badFiles = (m) => !m || typeof m !== 'object' || Array.isArray(m)
    || Object.values(m).some((v) => typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v));
  if (!before || !after || badFiles(before.files) || badFiles(after.files)) {
    return {
      status: 'FAIL',
      lines: ['  (缺少 aot 块/字段或 sha256 形状非法:零证据,FAIL)'],
      issues: ['aot 块缺失/字段非法(零证据)'],
    };
  }
  const bCount = Object.keys(before.files).length;
  const aCount = Object.keys(after.files).length;
  // X5:files 为空 = 零证据,必须 FAIL(审查实测 `aot.files:{}` 曾 PASS)。
  if (bCount === 0 || aCount === 0) {
    const which = [bCount === 0 ? 'before' : '', aCount === 0 ? 'after' : ''].filter(Boolean).join('/');
    return {
      status: 'FAIL',
      lines: [`  (aot.files 为空(${which}):零证据,FAIL)`],
      issues: [`aot files 为空(零证据:${which})`],
    };
  }
  // fileCount 必须存在且与 files 键数一致(参与校验,防止字段漂移后静默失配)。
  const badCount = (x, n) => typeof x.fileCount !== 'number' || !Number.isFinite(x.fileCount) || x.fileCount !== n;
  if (badCount(before, bCount) || badCount(after, aCount)) {
    const detail = [
      badCount(before, bCount) ? `before fileCount=${String(before.fileCount)}≠files ${bCount}` : '',
      badCount(after, aCount) ? `after fileCount=${String(after.fileCount)}≠files ${aCount}` : '',
    ].filter(Boolean).join(';');
    return {
      status: 'FAIL',
      lines: [`  [FAIL] aot.fileCount 与 files 键数不一致:${detail}`],
      issues: [`aot.fileCount 不一致(${detail})`],
    };
  }
  if (before.mode !== 'bytecode') {
    // 'source' 是明确的"本轮不适用"(基线本来就不是字节码产物);其余非法值一律 FAIL。
    if (before.mode === 'source') {
      return { status: 'SKIP', lines: [`  (基线 aot.mode=source,不是字节码产物,SKIP)`], reason: '基线不是字节码产物' };
    }
    return {
      status: 'FAIL',
      lines: [`  [FAIL] 基线 aot.mode 非法:${String(before.mode)}(应为 bytecode/source)`],
      issues: ['基线 aot.mode 非法'],
    };
  }
  if (after.mode !== 'bytecode') {
    return {
      status: 'FAIL',
      lines: [`  [FAIL] 改造后 AOT 回退为 ${after.mode} 模式(基线为 bytecode):产物形态改变`],
      issues: ['AOT 回退源码模式'],
    };
  }

  const bFiles = before.files;
  const aFiles = after.files;
  const keys = [...new Set([...Object.keys(bFiles), ...Object.keys(aFiles)])].sort();
  const isRuntime = (k) => k.startsWith('dist/runtime/');
  const diffs = [];      // {key, isRuntime, kind: 'changed'|'missing'|'extra'}
  for (const key of keys) {
    const b = bFiles[key];
    const a = aFiles[key];
    if (b === undefined) diffs.push({ key, isRuntime: isRuntime(key), kind: 'extra' });      // after 新增
    else if (a === undefined) diffs.push({ key, isRuntime: isRuntime(key), kind: 'missing' }); // after 缺失
    else if (b !== a) diffs.push({ key, isRuntime: isRuntime(key), kind: 'changed' });
  }
  const judged = includeRuntime
    ? diffs
    : diffs.filter((d) => !d.isRuntime || d.kind !== 'changed');
  const runtimeDiffs = diffs.filter((d) => d.isRuntime);
  const bRuntimeCount = Object.keys(bFiles).filter(isRuntime).length;
  const aRuntimeCount = Object.keys(aFiles).filter(isRuntime).length;

  const productKeys = keys.filter((k) => !isRuntime(k));
  for (const key of productKeys) {
    const b = bFiles[key];
    const a = aFiles[key];
    if (b !== undefined && a !== undefined && b === a) {
      lines.push(`  [相同] ${key}`);
    } else if (b === undefined) {
      lines.push(`  [新增] ${key}  after=${a.slice(0, 16)}…`);
    } else if (a === undefined) {
      lines.push(`  [缺失] ${key}  before=${b.slice(0, 16)}…`);
    } else {
      lines.push(`  [不同] ${key}`);
      lines.push(`         before=${b}`);
      lines.push(`         after =${a}`);
    }
  }
  // runtime 副本:汇总 + 差异逐条(内容变化默认 INFO;缺失/新增计入 FAIL)
  const runtimeKeys = keys.filter(isRuntime);
  const runtimeSame = runtimeKeys.filter((k) => bFiles[k] !== undefined && aFiles[k] !== undefined && bFiles[k] === aFiles[k]).length;
  const runtimeChangedCount = runtimeDiffs.filter((d) => d.kind === 'changed').length;
  const runtimeStructCount = runtimeDiffs.length - runtimeChangedCount;
  const runtimeBits = [];
  if (runtimeChangedCount) {
    runtimeBits.push(`${runtimeChangedCount} 个内容不同${includeRuntime ? '(计入 FAIL)' : '(INFO:工具链源码副本,非字节码产物)'}`);
  }
  if (runtimeStructCount) runtimeBits.push(`${runtimeStructCount} 个缺失/新增(计入 FAIL)`);
  lines.push(`  dist/runtime/**: ${runtimeSame}/${runtimeKeys.length} 相同${runtimeBits.length ? `,${runtimeBits.join(',')}` : ''}(基线 ${bRuntimeCount} 个 → 改造后 ${aRuntimeCount} 个)`);
  // 结构级断言:runtime 集合整体消失 = 产物结构崩塌(dist/ming-app.mjs 依赖它)。
  if (bRuntimeCount > 0 && aRuntimeCount === 0) {
    lines.push(`  [FAIL] dist/runtime/** 整体消失:基线 ${bRuntimeCount} 个文件 → 改造后 0 个(dist/ming-app.mjs 依赖该目录)`);
    issues.push(`dist/runtime/** 整体消失(${bRuntimeCount} → 0)`);
  }
  for (const d of runtimeDiffs) {
    const b = bFiles[d.key];
    const a = aFiles[d.key];
    const kind = d.kind === 'changed' ? '不同' : d.kind === 'missing' ? '缺失' : '新增';
    // 内容变化且未 --include-runtime 才是 INFO;缺失/新增永远是 FAIL。
    const mark = d.kind === 'changed' && !includeRuntime ? 'INFO' : 'FAIL';
    const detail = d.kind === 'changed'
      ? `  before=${b.slice(0, 12)}… after=${a.slice(0, 12)}…`
      : d.kind === 'missing' ? `  before=${b.slice(0, 12)}…` : `  after=${a.slice(0, 12)}…`;
    lines.push(`    [${kind}] ${d.key}${detail}  ${mark}`);
  }
  if (!includeRuntime && runtimeChangedCount) {
    lines.push('  提示:dist/runtime/** 内容差异 = src/*.js 副本随解释器改动(蹦床化必变),默认 INFO;缺失/新增已计入 FAIL。');
    lines.push('        如要按字面"所有文件 sha256 相同"判定(内容差异也算),加 --include-runtime。');
  }
  return {
    status: judged.length ? 'FAIL' : 'PASS',
    lines,
    issues: judged.length ? [`${judged.length} 个产物文件 sha256 不同/缺失/新增`] : [],
  };
}

// ── 对照入口 ────────────────────────────────────────────────────────────────
function loadBaseline(file) {
  const abs = path.resolve(file);
  let text;
  try {
    text = fs.readFileSync(abs, 'utf8');
  } catch (e) {
    throw new Error(`读取基线失败 ${abs}:${e.message}`);
  }
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Error(`基线不是合法 JSON ${abs}:${e.message}`);
  }
  if (!json || json.tool !== 'capture_baseline') {
    throw new Error(`不是 capture_baseline 基线文件:${abs}(tool=${json?.tool ?? '缺失'})`);
  }
  if (json.format !== FORMAT) {
    throw new Error(`基线格式版本不匹配:${abs}(format=${json.format},本工具支持 ${FORMAT})`);
  }
  return { abs, json };
}

function runCompare(args) {
  const [beforeFile, afterFile] = args.compare;
  const before = loadBaseline(beforeFile);
  const after = loadBaseline(afterFile);
  const b = before.json;
  const a = after.json;

  console.log('=== capture_baseline 对照 ===');
  console.log(`before: ${before.abs}${b.label ? `(label: ${b.label})` : ''}`);
  console.log(`after:  ${after.abs}${a.label ? `(label: ${a.label})` : ''}`);
  console.log('');

  const probe = compareProbe(b.probe, a.probe);
  const bench = compareBench(b.bench, a.bench);
  const aot = compareAot(b.aot, a.aot, args.includeRuntime);

  const section = (title, r) => {
    console.log(`-- ${title} --`);
    for (const line of r.lines) console.log(line);
    console.log(`  ${title}: ${r.status}${r.reason ? `(${r.reason})` : ''}`);
    console.log('');
  };
  section('probe', probe);
  section('bench', bench);
  section('aot', aot);

  const results = [['probe', probe.status], ['bench', bench.status], ['aot', aot.status]];
  console.log('=== 汇总 ===');
  for (const [k, v] of results) console.log(`${k}: ${v}`);
  const failNames = results.filter(([, v]) => v === 'FAIL').map(([k]) => k);
  const skipNames = results.filter(([, v]) => v === 'SKIP').map(([k]) => k);
  // X5:SKIP 的块必须逐个点名,不能用一句「PASS(含 SKIP)」把不可判定的块藏起来。
  if (skipNames.length) {
    console.log(`SKIP 块:${skipNames.join('、')}(不可判定,原因见上;不计 FAIL)`);
  }
  const conclusion = failNames.length
    ? `FAIL(${failNames.join('、')})`
    : skipNames.length
      ? `PASS(含 SKIP:${skipNames.join('、')})`
      : 'PASS';
  console.log(`结论: ${conclusion}`);
  return failNames.length ? 1 : 0;
}

// ── main ────────────────────────────────────────────────────────────────────
function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`✗ ${e.message}`);
    console.error(USAGE);
    process.exit(2);
  }
  try {
    const code = args.mode === 'capture' ? runCapture(args) : runCompare(args);
    process.exit(code);
  } catch (e) {
    // 采集/读取失败:退出码 2,与对照 FAIL(1)区分
    console.error(`✗ ${e.message}`);
    process.exit(2);
  }
}

main();
