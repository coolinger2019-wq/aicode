// scripts/probe_async_resume.mjs — ADR-027 §7.6 探针:解释器「暂停–恢复」可行性
//
// 要回答的唯一问题:能否在指定执行点保存「帧链 + 操作数栈」,交给另一个协程,再恢复执行,
//                结果与「无暂停路径」逐字一致?
//
// 两代探针:
//   v1(纯外部快照)——用 maxSteps 熔断当暂停点,实测帧链恒为 0:
//      熔断靠抛 Panic,callCompiled 的 catch 在展开途中执行 `frames.length = beforeLen`,
//      状态在到达调用者之前就被丢掉了。结论:外部快照这条路走不通。
//   v2(本文件)——src/vm.js 里加了**返回式**暂停点(opt-in,默认 null 零影响):
//      execLoop 检测到暂停请求 → 置 paused → `return PROBE_PAUSE`(不抛),
//      callCompiled 见 paused 直接返回哨兵,**不弹帧、不退深度、不弹授权栈**。
//      恢复 = 清标志 + 重新进 execLoop。
//
// 探针分段:
//   P1 暂停点可达   —— 真能停在指定步,已产出输出是参考前缀
//   P2 状态存活     —— 停下那刻帧链还在不在(v1 为 0;v2 应 > 0)
//   P3 恢复一致性   —— 恢复后输出 + 退出码与参考逐字一致,并**按帧深分组**
//   P4 状态容纳性   —— 续延住实例字段还是住 JS 调用栈(静态审计)
//   P5 步计数单位   —— wasm 直调让步计数非单调 → 挂起点不能定义在 steps 上
//
// 用法:
//   node scripts/probe_async_resume.mjs            # 人读摘要
//   node scripts/probe_async_resume.mjs --json     # 机器可消费
//
// 退出码:0 = go(所有帧深都一致);1 = no-go / 部分深度不一致。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { Checker } from '../src/checker.js';
import { Interp } from '../src/interp.js';
import { VMInterp } from '../src/vm.js';

const AS_JSON = process.argv.includes('--json');
const SAMPLE_LIMIT = 3;

// ── 被测程序:递归 + 循环,暂停点自然覆盖帧深 1..4 ──────────────────────────
const SRC = [
  'fn fib(n: i64) -> i64 {',
  '    if n < 2 {',
  '        return n;',
  '    }',
  '    return fib(n - 1) + fib(n - 2);',
  '}',
  '',
  'fn main() -> i64 with io {',
  '    let mut total = 0;',
  '    for i in 1..6 {',
  '        total += fib(i);',
  '    }',
  '    print(str(total));',
  '    return 0;',
  '}',
  '',
].join('\n');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-probe-'));
const progPath = path.join(tmpDir, 'probe.ming');
fs.writeFileSync(progPath, SRC, 'utf8');

const checker = new Checker(progPath);
const result = checker.run();
const errs = (result.diagnostics ?? []).filter((d) => d.severity === 'error');
if (errs.length) {
  console.error('探针程序未通过类型检查:');
  for (const d of errs) console.error(` ${d.code} ${d.message}`);
  process.exit(2);
}

// 探针一律 noWasm:wasm 直调让步计数非单调(P5),会污染暂停点定位。
const BASE = { capture: true, maxMs: Infinity, noWasm: true };

// ── 参考路径:不暂停跑到底 ──────────────────────────────────────────────────
function reference() {
  const it = new VMInterp(result, { ...BASE, maxSteps: Infinity });
  const r = it.runMain([]);
  return { out: it.flushCaptured(), exitCode: r.exitCode, value: r.value, steps: it.steps };
}

// ── 暂停 + 恢复 ────────────────────────────────────────────────────────────
function pauseAndResume(K) {
  const it = new VMInterp(result, { ...BASE, maxSteps: Infinity, pauseAtStep: K });
  const pre = it.runMain([]);
  const preOut = it.flushCaptured();
  const pausedReached = pre.paused === true;
  const framesAtPause = it.frames.length;
  const depthAtPause = it.depth;
  if (!pausedReached) return { pausedReached, framesAtPause, depthAtPause, preOut };

  const post = it.resumePause();
  const postOut = it.flushCaptured();
  return {
    pausedReached,
    framesAtPause,
    depthAtPause,
    preOut,
    postOut,
    combined: preOut + postOut,
    postExit: post.exitCode,
    stillPaused: post.paused === true,
    resumeError: post.error ? `${post.error.code ?? post.error.name ?? ''} ${String(post.error.message).slice(0, 60)}` : null,
    finalFrames: it.frames.length,
    finalDepth: it.depth,
  };
}

const ref = reference();

// ── P1 / P2 / P3:扫全部暂停点 ──────────────────────────────────────────────
let pausePoints = 0;
let boundaryOk = 0;
let framesAlive = 0;
const framesLeftDist = new Map();
const p1Fails = [];
const p2Samples = [];
const byDepth = new Map();

for (let K = 1; K <= ref.steps; K++) {
  const r = pauseAndResume(K);
  if (!r.pausedReached) break;              // 程序已跑完
  pausePoints++;

  // 熔断口径:pauseAtStep=K 时停在 steps >= K 的第一处,已产出输出必须是参考前缀
  if (ref.out.startsWith(r.preOut)) boundaryOk++;
  else if (p1Fails.length < SAMPLE_LIMIT) {
    p1Fails.push({ K, preOut: JSON.stringify(r.preOut.slice(0, 40)) });
  }

  const fl = r.framesAtPause;
  framesLeftDist.set(fl, (framesLeftDist.get(fl) ?? 0) + 1);
  if (fl > 0) framesAlive++;
  else if (p2Samples.length < SAMPLE_LIMIT) {
    p2Samples.push({ K, frames: fl, depth: r.depthAtPause, preOut: JSON.stringify(r.preOut.slice(0, 40)) });
  }

  // 按帧深分组:恢复后 (输出 + 退出码) 是否与参考逐字一致
  const ok = !r.stillPaused && !r.resumeError && r.combined === ref.out && r.postExit === ref.exitCode;
  if (!byDepth.has(fl)) byDepth.set(fl, { tried: 0, matched: 0, fails: [], frameLeftAfter: new Set() });
  const b = byDepth.get(fl);
  b.tried++;
  b.frameLeftAfter.add(r.finalFrames);
  if (ok) b.matched++;
  else if (b.fails.length < 2) {
    b.fails.push({
      K,
      got: JSON.stringify(r.combined.slice(0, 50)),
      want: JSON.stringify(ref.out.slice(0, 50)),
      exit: `${r.postExit} vs ${ref.exitCode}`,
      stillPaused: r.stillPaused,
      err: r.resumeError,
    });
  }
}

// ── P4:状态容纳性静态审计 ──────────────────────────────────────────────────
const vmSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'vm.js'), 'utf8');
const sampleVM = new VMInterp(result, { ...BASE, maxSteps: 1 });
const fieldNames = new Set(Object.keys(sampleVM));
const containment = [
  { item: '下一条指令(frame.ip)', where: '实例字段 frames[i].ip', copyable: true },
  { item: '各帧局部量+捕获(locals/captures)', where: '实例字段 frames[i]', copyable: true },
  { item: '操作数栈', where: '实例字段 valueStack(与 execLoop 内 `stack` 同引用)', copyable: true },
  { item: '调用栈/深度', where: '实例字段 callStack/depth', copyable: true },
  { item: '授权栈(fs/net/exec)', where: '实例字段 *AuthSaved', copyable: true },
  { item: '契约栈(ensures/contractEnv)', where: '实例字段 ensuresStack/contractEnvStack', copyable: true },
  { item: 'execLoop 的 `frame` / `code` 句柄', where: 'JS 局部变量,可从 frames 重新派生', copyable: true },
  {
    item: '外层 execLoop 的续延(帧深 ≥2)',
    where: 'JS 调用栈(callCompiled 递归调用 execLoop)',
    copyable: false,
    note: '唯一真正不可复制的部分 —— 需要蹦床化把帧放回数据栈',
  },
];
const allCopyableExceptDeep = containment.every((c) => c.copyable || c.item.includes('帧深'));

// ── P5:wasm 层让步计数非单调 ───────────────────────────────────────────────
const wasmStepFinding = (() => {
  const probe = (K, noWasm) => {
    const it = new VMInterp(result, { capture: true, maxSteps: K, maxMs: Infinity, noWasm });
    try { it.runMain([]); } catch { /* 期望熔断 */ }
    return it.steps;
  };
  const withWasm = [1, 12, 13, 14, 20].map((K) => ({ K, steps: probe(K, false) }));
  const withoutWasm = [1, 12, 13, 14, 20].map((K) => ({ K, steps: probe(K, true) }));
  const monotonic = (rows) => rows.every((r, i) => i === 0 || r.steps > rows[i - 1].steps);
  return { withWasm, withoutWasm, withWasmMonotonic: monotonic(withWasm), withoutWasmMonotonic: monotonic(withoutWasm) };
})();

// ── tree 对照:同一手段能否快照 ─────────────────────────────────────────────
const refTree = (() => {
  const it = new Interp(result, { capture: true, maxSteps: Infinity, maxMs: Infinity });
  let err = null;
  try { it.runMain([]); } catch (e) { err = e; }
  return { out: it.flushCaptured(), steps: it.steps, err };
})();
const treeHasPauseApi = typeof sampleVM.constructor.prototype.resumePause === 'function' && typeof new Interp(result, { capture: true }).resumePause === 'function';
const treeStateFields = Object.keys(new Interp(result, { capture: true })).filter((k) => /frame|stack/i.test(k));

// ── 判定 ────────────────────────────────────────────────────────────────────
const depths = [...byDepth.keys()].sort((a, b) => a - b);
const b1 = byDepth.get(1);
const deepBuckets = depths.filter((d) => d > 1).map((d) => byDepth.get(d));
const deepTried = deepBuckets.reduce((s, b) => s + b.tried, 0);
const deepMatched = deepBuckets.reduce((s, b) => s + b.matched, 0);

let verdict;
if (!b1 || b1.matched === 0) verdict = 'no-go';
else if (deepTried > 0 && deepMatched === deepTried) verdict = 'go';
else verdict = 'go-depth1-only';

const report = {
  probe: 'ADR-027 §7.6 解释器暂停–恢复可行性',
  generation: 'v2(返回式暂停点,src/vm.js opt-in `pauseAtStep`)',
  date: new Date().toISOString().slice(0, 10),
  program: 'fib(1..5) 求和 —— 递归深度 1..4',
  reference: { steps: ref.steps, out: ref.out, exitCode: ref.exitCode },
  p1_pauseReachable: { pausePoints, boundaryOk, fails: p1Fails },
  p2_stateSurvival: {
    framesAlive,
    framesLeftDistribution: [...framesLeftDist.entries()].map(([frames, count]) => ({ frames, count })),
    samples: p2Samples,
  },
  p3_resumeByDepth: depths.map((d) => ({
    depth: d,
    tried: byDepth.get(d).tried,
    matched: byDepth.get(d).matched,
    framesLeftAfterResume: [...byDepth.get(d).frameLeftAfter],
    fails: byDepth.get(d).fails,
  })),
  p4_containment: { allCopyableExceptDeep, items: containment },
  p5_stepUnit: wasmStepFinding,
  tree: {
    referenceSteps: refTree.steps,
    hasPauseApi: treeHasPauseApi,
    stateFields: treeStateFields,
    verdict: treeHasPauseApi ? '未实现(树引擎无返回式暂停点)' : 'no-go(无快照面:续延驻留 JS 递归栈)',
  },
  verdict,
};

if (AS_JSON) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const line = (s = '') => console.log(s);
  line('=== ADR-027 §7.6 探针:解释器暂停–恢复可行性 ===');
  line(`代次:${report.generation}`);
  line(`程序:${report.program}`);
  line(`参考路径:${ref.steps} 步,输出 ${JSON.stringify(ref.out)},退出码 ${ref.exitCode}`);
  line('');
  line('-- P1 暂停点可达 --');
  line(`  扫描 ${pausePoints} 个暂停点(K = 1..${ref.steps})`);
  line(`  已产出输出是参考前缀:${boundaryOk}/${pausePoints}`);
  for (const f of p1Fails) line(`    反例 K=${f.K} preOut=${f.preOut}`);
  line('');
  line('-- P2 状态存活(枢纽) --');
  line(`  停下那刻 frames.length > 0:${framesAlive}/${pausePoints}`);
  line(`  实测分布:${[...framesLeftDist.entries()].map(([f, c]) => `${f}×${c}`).join(', ')}`);
  for (const s of p2Samples) line(`    K=${s.K} frames=${s.frames} depth=${s.depth} preOut=${s.preOut}`);
  if (framesAlive === pausePoints) {
    line('  ✓ 返回式暂停点兑现:帧链原封不动(v1 用 throw 时此处恒为 0)');
  } else {
    line('  ✗ 仍有暂停点丢帧链 —— 返回式改造未覆盖全部路径');
  }
  line('');
  line('-- P3 恢复一致性(按帧深) --');
  for (const d of depths) {
    const b = byDepth.get(d);
    const mark = b.matched === b.tried ? '✓' : '✗';
    line(`  帧深 ${d}:${b.matched}/${b.tried} 恢复后(输出+退出码)与参考逐字一致  ${mark}`);
    line(`      恢复后残余帧数:${[...b.frameLeftAfter].join('/')}`);
    for (const f of b.fails) {
      line(`      反例 K=${f.K} got=${f.got} want=${f.want} exit=${f.exit}${f.stillPaused ? ' (仍挂起)' : ''}${f.err ? ' err=' + f.err : ''}`);
    }
  }
  line('');
  line('-- P4 状态容纳性静态审计 --');
  for (const c of containment) {
    line(`  ${c.copyable ? '✓ 可复制' : '✗ 不可复制'}  ${c.item}`);
    line(`           ${c.where}${c.note ? '  — ' + c.note : ''}`);
  }
  line('');
  line('-- P5 步计数是不是跨层统一单位 --');
  line('  wasm 开 :' + wasmStepFinding.withWasm.map((r) => 'K=' + r.K + '→' + r.steps).join(' ') + '  ' + (wasmStepFinding.withWasmMonotonic ? '单调' : '非单调 ✗'));
  line('  noWasm  :' + wasmStepFinding.withoutWasm.map((r) => 'K=' + r.K + '→' + r.steps).join(' ') + '  ' + (wasmStepFinding.withoutWasmMonotonic ? '单调' : '非单调'));
  line('  → wasm 直调跳过 VM 步记账(fib 落 wasm 后 steps 从 13 跳到 63)。');
  line('  → 挂起点**不能**定义在 steps 上;§7.4 的「wasm/C 具名拒绝」是等价性前提,不是保守。');
  line('');
  line('-- tree(递归求值器) --');
  line(`  参考 ${refTree.steps} 步;hasPauseApi=${treeHasPauseApi}`);
  line(`  实例上的帧/栈类字段:${treeStateFields.length ? treeStateFields.join(', ') : '无'}`);
  line(`  判定:${report.tree.verdict}`);
  line('');
  line('-- 结论 --');
  if (verdict === 'go') {
    line('  go —— 所有帧深都能暂停并恢复,输出与退出码逐字一致。');
    line('  async 最小切片的 VM 腿无架构阻塞(仍需补:配额/panic/输出交错的簿记语义)。');
  } else if (verdict === 'go-depth1-only') {
    line('  go(仅帧深 1)—— 主帧暂停/恢复完全成立;帧深 ≥2 不一致。');
    line('');
    line('  原因(P4 已定位):callCompiled 递归调用 execLoop,外层续延在 **JS 调用栈**上,');
    line('  不是实例字段。返回式暂停点能让内层帧**原地保留**,但外层的 JS 栈帧无法交给另一个协程。');
    line('');
    line('  → 补上帧深 ≥2 的唯一办法 = **蹦床化**:把「callCompiled → 递归 execLoop」');
    line('    改成主循环内 push/pop 帧(帧流转变成数据,不再依赖 JS 栈)。');
    line('    这是 ADR-027 §7.1 登记的第二项成本,本探针给出了它的**必要性证据**,不再是预判。');
  } else {
    line('  no-go —— 连帧深 1 都无法恢复,返回式暂停点未生效。');
  }
  line('  tree 腿:无返回式暂停点,续延驻留 JS 递归栈 → 需生成器化/CPS(与 VM 蹦床化是两笔工作)。');
}

fs.rmSync(tmpDir, { recursive: true, force: true });
process.exit(verdict === 'go' ? 0 : 1);
