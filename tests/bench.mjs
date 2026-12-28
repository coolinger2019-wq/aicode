// tests/bench.mjs — Ming 引擎性能基准(信息性,不作为 CI 门槛)。
// 对比:树遍历解释器(--tree)vs 字节码 VM(默认,eligible 数值函数经 wasm)
//      vs C 后端原生(ming cc,需 gcc/clang;缺失时自动跳过 C 腿)。
//
// v0.57 基线对比(plan §4.3.8;仍信息性,不阻断):
// - tests/bench.baseline.json 存在时,每项输出 Δ 列(当前/基线倍率,>1 即比基线慢);
// - cc/vm 加速比回退 >20%(当前 < 基线 × 0.8)时打印 WARN,仍 exit 0;
// - `node tests/bench.mjs --write-baseline` 以本次结果重写基线(记录日期/Node 版本/Ming 版本);
// - 口径:同机 + 同 Node 主版本对比;跨机不承诺。基线数字必须可复现:同一命令重跑即可复核,
//   单次运行取 3 次最小值以降噪;数字有正常波动,只有越过阈值才告警。
//
// v0.59-P3(plan §4.4.4 任务 4;回应 Moltbook Starfish 的"mut-self 高频循环 invariant 重查"):
// - 第 5 项"契约 invariant 循环":实验组 struct 带 `invariant v >= 0`,对照组同形态无 invariant,
//   两者都是 trait impl 的 `mut self` set 方法;每轮 10,000 次 set,30 轮 = 300,000 次 mut-self
//   退出(单轮 N 即任务要求的 10,000 量级;放大轮数只为让 µs 级差异脱离进程启动噪声;
//   每退出开销是线性量,与放大倍数无关)。
// - 指标:每次 mut-self 退出的重查开销 µs = (T_on - T_off) / 300000;占比 = 差值 / T_on(含进程
//   启动的分母,故是热路径占比的保守下界)。headline 用 5 次取样中位差(抗单次噪声);
//   min 差同时记录(字段名不变,向后兼容),并注明 min 是单次取样敏感量、仅作参照。
// - cc 腿:资格分析在 trait 派发之前就拒绝结构体局部变量——`let c = Cell {...}` 实测为
//   `C1 不支持该程序形态:let 推导 null`;显式标注类型则 `C2 仅数值/str/Vec[i64]` 拒绝。
//   与 trait 方法派发无关;自动尝试后跳过并把真实原因记入基线 invariant.cc。
//
// v0.84(plan §4.13.5 观测复批;moltbook Starfish 开放测量缺口):
// - 第 6 项"契约 invariant 字段遍历":struct 带 4 个 i64 字段,invariant 为 `a + b + c + d >= 0`
//   (遍历全部字段的和式);对照组同形态无 invariant。10,000 次/轮 × 30 轮 = 300,000 次
//   mut-self 退出,5 次交错取样中位——与第 5 项(单字段 `v >= 0`)同口径,直接回答
//   "字段遍历形态成本是否随表达式线性放大"。
//
// O0.2(plan §4.16,2026-11-20):优化观测扩面——新增第 7–11 项(拷贝密集/Map 更新/
// HOF 链/字符串构造/闭包调用),为后续优化 pass 提供"优化前"耗时锚点;全部确定性
// 程序,3 次取最小。P2-2b 起 Vec[str] 局部构造/push/join 进入 C 子集:#8 Map 更新与
// #10 字符串构造 cc 可资格(三腿 cc/vm/tree);P4-A1b 起 #4 词频(split + for-in 调用
// + Map)也 cc 可资格;#7 拷贝密集(struct)/#9 HOF(闭包回调)/#11 闭包调用仍不达
// C1/C2 资格(原因见各项注释),维持两腿口径。
// 与 tests/opt_gate.mjs(MING_STATS=1 统计面)互为对照。

import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MING = path.join(ROOT, 'bin', 'ming.js');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-bench-'));
const BASELINE_PATH = path.join(ROOT, 'tests', 'bench.baseline.json');
const WRITE_BASELINE = process.argv.includes('--write-baseline');
const WARN_RATIO = 0.8; // cc/vm 加速比回退阈值:当前 < 基线 × 0.8(即回退 >20%)

function loadBaseline() {
  if (WRITE_BASELINE || !fs.existsSync(BASELINE_PATH)) return null;
  try {
    const j = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
    return j && j.items && typeof j.items === 'object' ? j : null;
  } catch (e) {
    console.error(`✗ 基线文件解析失败,忽略对比(${e.message})`);
    return null;
  }
}
const BASELINE = loadBaseline();
const RESULTS = [];
let cmpCount = 0, warnCount = 0;

const round1 = (x) => Math.round(x * 10) / 10;
const round2 = (x) => Math.round(x * 100) / 100;

function mingVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version ?? '?';
  } catch { return '?'; }
}

function detectCC() {
  const candidates = [];
  if (process.env.MING_CC) candidates.push(process.env.MING_CC);
  candidates.push('gcc', 'clang', 'cc');
  for (const p of ['C:/w64devkit/bin/gcc.exe', 'C:/mingw64/bin/gcc.exe', 'C:/msys64/mingw64/bin/gcc.exe', 'C:/TDM-GCC-64/bin/gcc.exe']) {
    if (fs.existsSync(p)) candidates.push(p);
  }
  for (const c of candidates) {
    try { const r = spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 15000 }); if (r.status === 0) return c; } catch { /* 试下一个 */ }
  }
  return null;
}
const CC = detectCC();

function benchFile(name, src) {
  const p = path.join(TMP, name);
  fs.writeFileSync(p, src, 'utf8');
  return p;
}

function runOnce(file, engine) {
  const args = ['run', file];
  if (engine === 'tree') args.push('--tree');
  const t0 = process.hrtime.bigint();
  const r = spawnSync(process.execPath, [MING, ...args], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { ms, ok: r.status === 0, out: r.stdout };
}

// C 腿:ming cc 编译一次,直接跑原生 exe(不含 ming 启动开销,纯产物时间)
function ccBuild(file, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const r = spawnSync(process.execPath, [MING, 'cc', file, '--out', outDir], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
  if (r.status !== 0) return null;
  const exe = path.join(outDir, path.basename(file).replace(/\.ming$/, '') + (process.platform === 'win32' ? '.exe' : ''));
  return fs.existsSync(exe) ? exe : null;
}

// 同 ccBuild,但失败时带回首行原因(用于 invariant 项的"资格不支持则注明").
function ccBuildDetail(file, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const r = spawnSync(process.execPath, [MING, 'cc', file, '--out', outDir], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
  if (r.status !== 0) {
    const line = (r.stderr || r.stdout || '').split('\n').find((l) => l.trim() !== '') ?? '未知原因';
    return { exe: null, reason: line.trim().slice(0, 100) };
  }
  const exe = path.join(outDir, path.basename(file).replace(/\.ming$/, '') + (process.platform === 'win32' ? '.exe' : ''));
  return fs.existsSync(exe) ? { exe, reason: '' } : { exe: null, reason: '产物缺失' };
}

function ccRunOnce(exe) {
  const t0 = process.hrtime.bigint();
  const r = spawnSync(exe, [], { encoding: 'utf8', timeout: 120000 });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { ms, ok: r.status === 0, out: r.stdout };
}

function bench(name, src, check, ccAble = false) {
  const p = benchFile(name.replace(/\s+/g, '-') + '.ming', src);
  const warm = runOnce(p, 'vm');
  if (!warm.ok || !warm.out.includes(check)) {
    console.log(`✗ ${name}:VM 输出异常 ${JSON.stringify(warm.out.slice(0, 60))}`);
    return;
  }
  const warmT = runOnce(p, 'tree');
  if (!warmT.ok || !warmT.out.includes(check)) {
    console.log(`✗ ${name}:tree 输出异常 ${JSON.stringify(warmT.out.slice(0, 60))}`);
    return;
  }
  // 取 3 次最小值(减少噪声)
  const vmTimes = [], treeTimes = [];
  for (let i = 0; i < 3; i++) vmTimes.push(runOnce(p, 'vm').ms);
  for (let i = 0; i < 3; i++) treeTimes.push(runOnce(p, 'tree').ms);
  const vm = Math.min(...vmTimes), tree = Math.min(...treeTimes);
  const speedup = tree / vm;
  let cc = null, ccPerVm = null, ccNote = '';
  if (ccAble && CC) {
    const exe = ccBuild(p, path.join(TMP, 'ccout-' + name.replace(/\s+/g, '-')));
    if (exe) {
      const warmC = ccRunOnce(exe);
      if (warmC.ok && warmC.out.includes(check)) {
        const ccTimes = [];
        for (let i = 0; i < 3; i++) ccTimes.push(ccRunOnce(exe).ms);
        cc = Math.min(...ccTimes);
        ccPerVm = vm / cc;
        ccNote = `  cc=${cc.toFixed(2).padStart(8)}ms  cc/vm ${ccPerVm.toFixed(1)}x`;
      } else {
        ccNote = '  cc=输出异常';
      }
    } else {
      ccNote = '  cc=编译失败';
    }
  } else if (ccAble) {
    ccNote = '  cc=跳过(无编译器)';
  }
  console.log(`${name.padEnd(22)} tree=${tree.toFixed(0).padStart(6)}ms  vm=${vm.toFixed(0).padStart(6)}ms  提速 ${speedup.toFixed(1)}x${ccNote}`);
  RESULTS.push({ name, tree, vm, speedup: round1(speedup), cc: cc === null ? null : round2(cc), ccPerVm: ccPerVm === null ? null : round1(ccPerVm) });
  reportBaseline(name, tree, vm, speedup, ccPerVm);
}

// v0.57 基线对比:Δ 列(当前/基线倍率)+ cc/vm 加速比回退告警(信息性)。
// extraMetrics(可选,invariant 记录)用于 invariant 专项:min 与中位两套 µs 倍率(附加列)。
function reportBaseline(name, tree, vm, speedup, ccPerVm, extraMetrics = null) {
  const base = BASELINE ? BASELINE.items[name] : null;
  if (!base) return;
  cmpCount++;
  const parts = [];
  if (base.treeMs > 0) parts.push(`tree ${round2(tree / base.treeMs)}x`);
  if (base.vmMs > 0) parts.push(`vm ${round2(vm / base.vmMs)}x`);
  if (base.speedup > 0) parts.push(`提速 ${round2(speedup / base.speedup)}x`);
  let warned = false;   // cc/vm 加速比回退(v0.94)
  let warnedAbs = false; // vm/tree 绝对耗时回退(v0.95 修复:v0.94 误复用 warned——cc 腿 N/A 时收尾 WARN 解引用 null 崩溃)
  // v0.94 审查 m4:vm/tree 绝对耗时回退 >20% 也告警(WARN_RATIO 对称:当前 > 基线 / WARN_RATIO)
  if (base.treeMs > 0 && tree > base.treeMs / WARN_RATIO) { warnedAbs = true; warnCount++; parts.push(`WARN tree 回退 ${round2(tree / base.treeMs)}x`); }
  if (base.vmMs > 0 && vm > base.vmMs / WARN_RATIO) { warnedAbs = true; warnCount++; parts.push(`WARN vm 回退 ${round2(vm / base.vmMs)}x`); }
  if (ccPerVm !== null && base.ccPerVm > 0) {
    parts.push(`cc/vm ${round2(ccPerVm / base.ccPerVm)}x`);
    if (ccPerVm < base.ccPerVm * WARN_RATIO) {
      warned = true;
      warnCount++;
    }
  }
  if (extraMetrics && base.invariant) {
    if (base.invariant.vmUs > 0) parts.push(`invariant vm ${round2(extraMetrics.vmUs / base.invariant.vmUs)}x`);
    if (base.invariant.treeUs > 0) parts.push(`invariant tree ${round2(extraMetrics.treeUs / base.invariant.treeUs)}x`);
    if (extraMetrics.vmUsMedian !== undefined && base.invariant.vmUsMedian > 0) {
      parts.push(`invariant vm 中位 ${round2(extraMetrics.vmUsMedian / base.invariant.vmUsMedian)}x`);
    }
    if (extraMetrics.treeUsMedian !== undefined && base.invariant.treeUsMedian > 0) {
      parts.push(`invariant tree 中位 ${round2(extraMetrics.treeUsMedian / base.invariant.treeUsMedian)}x`);
    }
  }
  if (parts.length > 0) console.log(`    Δ基线(${BASELINE.meta?.date ?? '?'}): ${parts.join('  ')}`);
  if (warned) {
    console.log(`    ⚠ WARN: cc/vm 加速比回退 >20%(基线 ${base.ccPerVm}x → 当前 ${ccPerVm.toFixed(1)}x);信息性,不阻断`);
  }
  if (warnedAbs) {
    console.log(`    ⚠ WARN: vm/tree 绝对耗时回退 >20%(基线 tree ${base.treeMs}ms/vm ${base.vmMs}ms → 当前 tree ${tree.toFixed(0)}ms/vm ${vm.toFixed(0)}ms);信息性,不阻断`);
  }
}

// v0.59-P3:契约 invariant 成本(mut-self 退出重查)。实验组/对照组同形态,
// 唯一差异是 struct 字段上的 `invariant ...`;方法派发与循环完全一致。
// v0.84(plan §4.13.5 观测复批):第二形态「字段遍历」——invariant 表达式遍历 4 个 i64 字段
// (和式),对照组同形态无 invariant;回答 moltbook Starfish 的"字段遍历形态未测,
// 成本随表达式线性放大"假设:单字段 vs 4 字段的每次退出成本直接可比。
function benchInvariant(name, fields = false) {
  const N = 10000;      // 单轮 mut-self 退出次数(任务要求 10,000 量级)
  const ROUNDS = 30;    // 放大轮数:µs 级差异 × 300,000 次退出才脱离 ~50ms 启动噪声
  const EXITS = N * ROUNDS;
  const src = (withInv) => (fields ? [
    'trait WideOps {',
    '    fn set_all(mut self, a: i64, b: i64, c: i64, d: i64);',
    '    fn get(self) -> i64;',
    '}',
    'struct Wide {',
    '    a: i64,',
    '    b: i64,',
    '    c: i64,',
    '    d: i64,',
    withInv ? '    invariant a + b + c + d >= 0,' : '',
    '}',
    'impl WideOps for Wide {',
    '    fn set_all(mut self, a: i64, b: i64, c: i64, d: i64) {',
    '        self.a = a;',
    '        self.b = b;',
    '        self.c = c;',
    '        self.d = d;',
    '    }',
    '    fn get(self) -> i64 {',
    '        return self.a + self.b + self.c + self.d;',
    '    }',
    '}',
    'fn main() with io {',
    '    let mut w = Wide { a: 0, b: 0, c: 0, d: 0 };',
    '    let mut r = 0;',
    '    while r < ' + ROUNDS + ' {',
    '        let mut i = 0;',
    '        while i < ' + N + ' {',
    '            w.set_all(i, i, i, i);',
    '            i += 1;',
    '        }',
    '        r += 1;',
    '    }',
    '    print(str(w.get()));',
    '}',
    '',
  ] : [
    'trait CellOps {',
    '    fn set(mut self, v: i64);',
    '    fn get(self) -> i64;',
    '}',
    'struct Cell {',
    '    v: i64,',
    withInv ? '    invariant v >= 0,' : '',
    '}',
    'impl CellOps for Cell {',
    '    fn set(mut self, v: i64) {',
    '        self.v = v;',
    '    }',
    '    fn get(self) -> i64 {',
    '        return self.v;',
    '    }',
    '}',
    'fn main() with io {',
    '    let mut c = Cell { v: 0 };',
    '    let mut r = 0;',
    '    while r < ' + ROUNDS + ' {',
    '        let mut i = 0;',
    '        while i < ' + N + ' {',
    '            c.set(i);',
    '            i += 1;',
    '        }',
    '        r += 1;',
    '    }',
    '    print(str(c.get()));',
    '}',
    '',
  ]).filter((l) => l !== '').join('\n');
  const tag = fields ? 'invariant-fields' : 'invariant';
  const pOn = benchFile(tag + '-on.ming', src(true));
  const pOff = benchFile(tag + '-off.ming', src(false));
  const CHECK = fields ? String(4 * (N - 1)) : String(N - 1);

  // 预热 + 输出校验(两腿、两程序都必须是同一结果;相等比较,避免 '9999' 子串误匹配)
  for (const [tag, p] of [['invariant', pOn], ['对照', pOff]]) {
    for (const engine of ['vm', 'tree']) {
      const w = runOnce(p, engine);
      if (!w.ok || w.out.trim() !== CHECK) {
        console.log(`✗ ${name}:${tag} ${engine} 输出异常 ${JSON.stringify(w.out.slice(0, 60))}`);
        return;
      }
    }
  }

  // 交错取样 5 次(on/off 相邻,降低机器漂移影响);headline 用中位差,min 差保留作参照
  const sample = { on: { vm: [], tree: [] }, off: { vm: [], tree: [] } };
  for (let i = 0; i < 5; i++) {
    for (const engine of ['vm', 'tree']) {
      sample.on[engine].push(runOnce(pOn, engine).ms);
      sample.off[engine].push(runOnce(pOff, engine).ms);
    }
  }
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const min = (a) => Math.min(...a);
  const treeOn = min(sample.on.tree), treeOff = min(sample.off.tree);
  const vmOn = min(sample.on.vm), vmOff = min(sample.off.vm);
  const vmUs = (vmOn - vmOff) * 1000 / EXITS;
  const treeUs = (treeOn - treeOff) * 1000 / EXITS;
  const vmPct = (vmOn - vmOff) / vmOn * 100;
  const treePct = (treeOn - treeOff) / treeOn * 100;
  const vmOnMed = med(sample.on.vm), vmOffMed = med(sample.off.vm);
  const treeOnMed = med(sample.on.tree), treeOffMed = med(sample.off.tree);
  const vmUsMed = (vmOnMed - vmOffMed) * 1000 / EXITS;
  const treeUsMed = (treeOnMed - treeOffMed) * 1000 / EXITS;
  const vmPctMed = (vmOnMed - vmOffMed) / vmOnMed * 100;
  const treePctMed = (treeOnMed - treeOffMed) / treeOnMed * 100;
  const speedup = treeOn / vmOn;

  // cc 腿:资格分析先于 trait 派发拒绝结构体局部变量(let 推导 null / 显式标注 C2);
  // 自动尝试,失败则跳过并把真实原因存入基线 invariant.cc
  let cc = null, ccPerVm = null, ccNote, ccStatus;
  if (!CC) {
    ccNote = '  cc=跳过(无编译器)';
    ccStatus = 'skipped:no-cc';
  } else {
    const built = ccBuildDetail(pOn, path.join(TMP, 'ccout-' + tag));
    const exe = built.exe;
    if (!exe) {
      ccNote = `  cc=跳过(${built.reason})`;
      ccStatus = /^C[123]\b/.test(built.reason) ? `skipped:${built.reason}` : 'skipped:compile-failed';
    } else {
      const warmC = ccRunOnce(exe);
      if (!warmC.ok || warmC.out.trim() !== CHECK) {
        ccNote = '  cc=输出异常';
        ccStatus = 'failed:output';
      } else {
        const ccTimes = [];
        for (let i = 0; i < 3; i++) ccTimes.push(ccRunOnce(exe).ms);
        cc = Math.min(...ccTimes);
        ccPerVm = vmOn / cc;
        ccStatus = 'ok';
        ccNote = `  cc=${cc.toFixed(2).padStart(8)}ms  cc/vm ${ccPerVm.toFixed(1)}x`;
      }
    }
  }

  // headline 用中位差(主口径);min 差为单次取样敏感量,降为参照行
  console.log(`${name.padEnd(22)} tree=${treeOn.toFixed(0).padStart(6)}ms  vm=${vmOn.toFixed(0).padStart(6)}ms  提速 ${speedup.toFixed(1)}x  `
    + `invariant 重查(中位): vm ${vmUsMed.toFixed(2)}µs/次(占 ${vmPctMed.toFixed(1)}%)  tree ${treeUsMed.toFixed(2)}µs/次(占 ${treePctMed.toFixed(1)}%)${ccNote}`);
  console.log(`    对照 无 invariant: vm=${vmOff.toFixed(0)}ms  tree=${treeOff.toFixed(0)}ms;`
    + `N=${N}/轮 × ${ROUNDS} 轮 = ${EXITS} 次 mut-self 退出;5 次取样中位为主;min 口径(单次取样敏感,仅参照): vm ${vmUs.toFixed(2)}/tree ${treeUs.toFixed(2)}µs/次`);
  const record = {
    name, tree: treeOn, vm: vmOn, speedup: round1(speedup), cc: cc === null ? null : round2(cc), ccPerVm: ccPerVm === null ? null : round1(ccPerVm),
    invariant: {
      loopN: N, rounds: ROUNDS, exits: EXITS,
      shape: fields ? 'fields4' : 'single',
      vmUs: round2(vmUs), treeUs: round2(treeUs),
      vmPct: round1(vmPct), treePct: round1(treePct),
      vmUsMedian: round2(vmUsMed), treeUsMedian: round2(treeUsMed),
      vmPctMedian: round1(vmPctMed), treePctMedian: round1(treePctMed),
      controlVmMs: Math.round(vmOff), controlTreeMs: Math.round(treeOff),
      samples: 5,
      cc: ccStatus,
    },
  };
  RESULTS.push(record);
  reportBaseline(name, treeOn, vmOn, speedup, ccPerVm, record.invariant);
}

// 1) 递归:fib(24)
bench('fib(24) 递归', `
fn fib(n: i64) -> i64 {
    if n < 2 { return n; }
    return fib(n - 1) + fib(n - 2);
}
fn main() with io {
    print(str(fib(24)));
}
`, '46368', true);

// 2) 循环累加:1..100万
bench('循环累加 100 万', `
fn main() with io {
    let mut total = 0;
    for i in 1..1000001 {
        total += i;
    }
    print(str(total));
}
`, '500000500000', true);

// 3) 集合操作:map/filter/fold
bench('高阶方法 10 万元素', `
fn main() with io {
    let mut v: Vec[i64] = [];
    let mut i = 0;
    while i < 100000 {
        v.push(i);
        i += 1;
    }
    let sum = v.map((x) => x * 2).filter((x) => x % 3 == 0).fold(0, (acc, x) => acc + x);
    print(str(sum));
}
`, '3333366666');

// 4) 字符串与 Map:词频(cc 资格:P4-A1b split + for-in 调用 + Map[str,i64] 均在 C 子集)
bench('词频统计 2 万词', `
fn count_words(text: str) -> Map[str, i64] {
    let mut counts: Map[str, i64] = [:];
    for word in text.split(" ") {
        if word == "" { continue; }
        counts.set(word, counts.get(word).unwrap_or(0) + 1);
    }
    counts
}
fn main() with io {
    let mut text = "";
    let mut i = 0;
    while i < 2000 {
        text += "the quick brown fox jumps over the lazy dog ";
        i += 1;
    }
    let c = count_words(text);
    print(str(c.get("fox").unwrap_or(0)));
}
`, '2000', true);

// 5) 契约 invariant 成本(v0.59-P3;Starfish 回应):mut-self 退出重查的每次开销
benchInvariant('契约 invariant 循环');

// 6) 契约 invariant 字段遍历(v0.84,plan §4.13.5;moltbook Starfish 开放测量缺口):
//    4 字段和式 invariant vs 同形态无 invariant 对照,与第 5 项(单字段)同口径直接对比。
benchInvariant('契约 invariant 字段遍历', true);

// ─── O0.2(plan §4.16,2026-11-20):优化观测扩面 5 项 ───
// 目标:为后续优化 pass 提供"优化前"的耗时锚点(与 MING_STATS=1 计数面/opt_gate 互为对照)。
// 全部确定性(无时间/随机依赖);每项 3 次取最小,沿用 bench() 现有口径。
// cc 腿:资格与否逐项标注(见各项注释);ccAble=false 不尝试,与"cc 资格则三腿"口径一致。
// P2-2b(局部 Vec[str] 构造/push/join 进入 C 子集)解锁 #8/#10 的 cc 腿;#7/#9/#11 仍不资格。
//
// 7) 拷贝密集循环:struct 3×i64 + Vec[i64]×8,10 万次 let 绑定/重赋值(值语义深拷贝热点)。
//    cc 不资格:C1 let 推导 null(struct 局部变量,与 invariant 项同形态)。
bench('拷贝密集 10 万绑定', `
struct Rec {
    a: i64,
    b: i64,
    c: i64,
    tag: Vec[i64],
}
fn main() with io {
    let mut r = Rec { a: 1, b: 2, c: 3, tag: [1, 2, 3, 4, 5, 6, 7, 8] };
    let mut acc = 0;
    let mut i = 0;
    while i < 100000 {
        let copy = r;
        r = copy;
        acc += copy.a + copy.tag[7];
        i += 1;
    }
    print(str(acc));
}
`, '900000', false);

// 8) Map 更新循环:64 个键,2 万次 set/get 混合(每次 set 后立即 get)。
//    cc 资格(P2-2b 起):局部 Vec[str] 构造/push/下标读 + Map[str,i64] set/get/unwrap_or 均在 C 子集。
bench('Map 更新 2 万混合', `
fn main() with io {
    let mut keys: Vec[str] = [];
    let mut j = 0;
    while j < 64 {
        keys.push("k" + str(j));
        j += 1;
    }
    let mut m: Map[str, i64] = [:];
    let mut acc = 0;
    let mut i = 0;
    while i < 20000 {
        let key = keys[i % 64];
        m.set(key, i);
        acc += m.get(key).unwrap_or(0);
        i += 1;
    }
    print(str(acc));
}
`, '199990000', true);

// 9) 方法调用密集 HOF:10 万元素 map→filter→map→filter→fold 五段链(每段一次 CALLMETHOD)。
//    cc 不资格:C1 空 Vec 字面量(需标注,先赋非空再用;push 循环形态不可达,未深究)。
bench('HOF 链 10 万元素', `
fn main() with io {
    let mut v: Vec[i64] = [];
    let mut i = 0;
    while i < 100000 {
        v.push(i);
        i += 1;
    }
    let sum = v.map((x) => x + 1).filter((x) => x % 2 == 0).map((x) => x * 3).filter((x) => x % 5 == 0).fold(0, (acc, x) => acc + x);
    print(str(sum));
}
`, '1500150000', false);

// 10) 字符串构造循环:1 万次 `+=` 拼接(每次 O(n) 拷贝的热点形态)+ Vec[str].join。
//     cc 资格(P2-2b 起):let 标注/非空字面量 Vec[str] + join + 值位 str(i64) 均在 C 子集。
bench('字符串构造 1 万次', `
fn main() with io {
    let mut s = "";
    let mut i = 0;
    while i < 10000 {
        s += "ab";
        i += 1;
    }
    let parts: Vec[str] = ["a", "b", "c"];
    let joined = parts.join("-");
    print(str(s.byte_len()) + ":" + joined);
}
`, '20000:a-b-c', true);

// 11) 闭包调用循环:单参数闭包(捕获外层局部)10 万次直调(调用开销热点)。
//     cc 不资格:C1 let 推导 null(闭包值局部变量,未深究)。
bench('闭包调用 10 万次', `
fn main() with io {
    let d = 7;
    let f = (x: i64) => x + d;
    let mut acc = 0;
    let mut i = 0;
    while i < 100000 {
        acc += f(i);
        i += 1;
    }
    print(str(acc));
}
`, '5000650000', false);

const invSingle = RESULTS.find((r) => r.name === '契约 invariant 循环')?.invariant;
const invFields = RESULTS.find((r) => r.name === '契约 invariant 字段遍历')?.invariant;
if (invSingle && invFields) {
  const ratio = (a, b) => (b > 0 ? (a / b).toFixed(2) + 'x' : 'n/a');
  console.log(`invariant 形态对比(4 字段 / 单字段,5 次取样中位): vm ${invFields.vmUsMedian}µs/次 / ${invSingle.vmUsMedian}µs/次 = ${ratio(invFields.vmUsMedian, invSingle.vmUsMedian)};`
    + ` tree ${invFields.treeUsMedian}µs/次 / ${invSingle.treeUsMedian}µs/次 = ${ratio(invFields.treeUsMedian, invSingle.treeUsMedian)}`);
}

fs.rmSync(TMP, { recursive: true, force: true });

if (WRITE_BASELINE) {
  const items = {};
  for (const rec of RESULTS) {
    items[rec.name] = {
      treeMs: Math.round(rec.tree),
      vmMs: Math.round(rec.vm),
      speedup: rec.speedup,
      ccMs: rec.cc,
      ccPerVm: rec.ccPerVm,
      ...(rec.invariant ? { invariant: rec.invariant } : {}),
    };
  }
  const payload = {
    meta: {
      date: new Date().toISOString().slice(0, 10),
      node: process.version,
      platform: `${process.platform}-${process.arch}`,
      ming: mingVersion(),
      note: '同机 + 同 Node 主版本对比口径;跨机不承诺。信息性基线,不阻断 CI;每项为 3 次运行最小值(ms)'
        + '(两项契约 invariant 均为 5 次交错取样:headline 用中位差 vmUsMedian/treeUsMedian,min 口径 vmUs/treeUs 保留作单次取样敏感参照;'
        + 'invariant.shape 记录形态 single/fields4;invariant.cc 记录 cc 腿跳过/失败的真实原因,如 skipped:C1 不支持该程序形态:let 推导 null);'
        + 'cc/vm 加速比回退 >20% 时 tests/bench.mjs 运行打印 WARN(仍 exit 0)。重写基线:node tests/bench.mjs --write-baseline。'
        + '2026-11-20 刷新,含 O0.2 新项(plan §4.16 第 7–11 项:拷贝密集/Map 更新/HOF 链/字符串构造/闭包调用;5 项均不达 cc 资格,原因见 bench.mjs 各项注释)。',
    },
    items,
  };
  try {
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    console.log(`基线已写入 tests/bench.baseline.json(${Object.keys(items).length} 项,${payload.meta.date},Node ${payload.meta.node},Ming v${payload.meta.ming})`);
  } catch (e) {
    console.error(`✗ 基线写入失败:${e.message}`);
    process.exitCode = 1;
  }
} else if (BASELINE) {
  console.log(`基线对比(${BASELINE.meta?.date ?? '?'}):对比 ${cmpCount} 项,WARN ${warnCount};口径:同机 + 同 Node 主版本,跨机不承诺;信息性,不阻断。`);
} else {
  console.log('(无基线 tests/bench.baseline.json;`node tests/bench.mjs --write-baseline` 可生成基线)');
}
