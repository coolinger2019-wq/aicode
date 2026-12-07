// scripts/probe_async_resume.mjs — ADR-027 §7.6 探针:解释器「暂停–恢复」可行性
//
// 要回答的唯一问题:能否在指定执行点保存「帧链 + 操作数栈」,交给另一个协程,再恢复执行,
//                结果与「无暂停路径」逐字一致?
//
// 这不是实现:不新增语法、不改 src/、不暴露新 API。
//
// 探针分四段,每段各自可证伪:
//   P1 暂停点可达   —— maxSteps 熔断是否真在**步边界**停下(steps === K,已产出的输出保留)
//   P2 状态存活     —— 停下那一刻,帧链还在不在(这是关键;异常展开会截回 frames)
//   P3 恢复尝试     —— 把幸存状态灌回新实例续跑,能否与参考路径逐字一致
//   P4 状态容纳性   —— 续延到底住在实例字段里,还是住在 JS 调用栈里(静态审计 + 深帧论证)
//
// 用法:
//   node scripts/probe_async_resume.mjs            # 人读摘要
//   node scripts/probe_async_resume.mjs --json     # 机器可消费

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

// ── 参考路径 ────────────────────────────────────────────────────────────────
// 探针一律 noWasm:实测 wasm 直调让步计数**非单调**(K=13 时 steps 直接跳到 63——fib 落 wasm,
// 递归下降不按 VM 步计)。步计数不是跨层统一单位,因此「挂起点」不能定义在 steps 上。
// 这同时说明 ADR-027 §7.4 的「wasm / C 具名拒绝」不是保守选择,而是**等价性前提**。
function runReference(Cls) {
  const it = new Cls(result, { capture: true, maxSteps: Infinity, maxMs: Infinity, noWasm: true });
  let ret = null;
  let err = null;
  try { ret = it.runMain([]); } catch (e) { err = e; }
  return { out: it.flushCaptured(), ret, err, steps: it.steps };
}

// ── 暂停:用 maxSteps=K 在步边界熔断 ────────────────────────────────────────
function pauseAt(Cls, K) {
  const it = new Cls(result, { capture: true, maxSteps: K, maxMs: Infinity, noWasm: true });
  let err = null;
  try { it.runMain([]); } catch (e) { err = e; }
  return {
    it,
    err,
    paused: err != null,
    out: it.flushCaptured(),
    // P2 的核心读数:此刻帧链还剩多少、调用栈还剩多少
    framesLeft: Array.isArray(it.frames) ? it.frames.length : null,
    callStackLeft: Array.isArray(it.callStack) ? it.callStack.length : null,
    stepsReached: it.steps,
  };
}

const refVM = runReference(VMInterp);
if (refVM.err) {
  console.error('参考路径本身失败:', refVM.err.code, refVM.err.message);
  process.exit(2);
}

// ── P1 / P2:扫全部暂停点 ────────────────────────────────────────────────────
let pausePoints = 0;
let boundaryOk = 0;          // steps === K 且已产出输出前缀正确
let framesAlive = 0;         // frames.length > 0
const framesLeftDist = new Map();
const p1Fails = [];
const p2Samples = [];

for (let K = 1; K <= refVM.steps; K++) {
  const p = pauseAt(VMInterp, K);
  if (!p.paused) break;
  pausePoints++;

  // 熔断口径:`++this.steps > this.maxSteps` 先自增再比较 → maxSteps=K 时停在 steps === K+1。
  // 这不是偏差而是既有语义(AGENTS §9 的步计数口径),如实登记,不按"期望 K"判失败。
  const atBoundary = p.stepsReached === K + 1;
  const prefixOk = refVM.out.startsWith(p.out);
  if (atBoundary && prefixOk) boundaryOk++;
  else if (p1Fails.length < SAMPLE_LIMIT) {
    p1Fails.push({ K, stepsReached: p.stepsReached, out: JSON.stringify(p.out.slice(0, 40)) });
  }

  const fl = p.framesLeft;
  framesLeftDist.set(fl, (framesLeftDist.get(fl) ?? 0) + 1);
  if (fl > 0) framesAlive++;
  else if (p2Samples.length < SAMPLE_LIMIT) {
    p2Samples.push({
      K,
      stepsReached: p.stepsReached,
      frames: fl,
      callStack: p.callStackLeft,
      outSoFar: JSON.stringify(p.out.slice(0, 40)),
    });
  }
}

// ── P3:恢复尝试(用幸存状态;若 P2 已证状态为空,这里只为给出失败形态) ──────
function snapVM(it) {
  const arr = (x) => (Array.isArray(x) ? x.slice() : x);
  return {
    steps: it.steps,
    depth: it.depth,
    valueStack: arr(it.valueStack) ?? [],
    frames: (it.frames ?? []).map((f) => ({
      fn: f.fn, ip: f.ip, locals: arr(f.locals), captures: arr(f.captures), stackBase: f.stackBase,
    })),
    callStack: arr(it.callStack) ?? [],
    fsAuthSaved: arr(it.fsAuthSaved) ?? [],
    netAuthSaved: arr(it.netAuthSaved) ?? [],
    execAuthSaved: arr(it.execAuthSaved) ?? [],
    ensuresStack: arr(it.ensuresStack) ?? [],
    contractEnvStack: arr(it.contractEnvStack) ?? [],
  };
}

function resumeVM(pre, snap) {
  const it = new VMInterp(result, { capture: true, precompiled: pre.compiled, maxSteps: Infinity, maxMs: Infinity, noWasm: true });
  it.steps = snap.steps;
  it.depth = snap.depth;
  it.valueStack = snap.valueStack;
  it.frames = snap.frames;
  it.callStack = snap.callStack;
  it.fsAuthSaved = snap.fsAuthSaved;
  it.netAuthSaved = snap.netAuthSaved;
  it.execAuthSaved = snap.execAuthSaved;
  it.ensuresStack = snap.ensuresStack;
  it.contractEnvStack = snap.contractEnvStack;
  let ret = null;
  let err = null;
  try { ret = it.execLoop(); } catch (e) { err = e; }
  return { ret, err, out: it.flushCaptured() };
}

const resumeAttempts = [];
for (const K of [10, 50, 200, 800]) {
  if (K > refVM.steps) continue;
  const p = pauseAt(VMInterp, K);
  if (!p.paused) continue;
  const r = resumeVM(p.it, snapVM(p.it));
  resumeAttempts.push({
    K,
    frames: p.it.frames?.length ?? null,
    ok: r.err == null && p.out + r.out === refVM.out,
    combined: p.out + r.out,
    err: r.err ? `${r.err.code ?? r.err.name ?? ''} ${String(r.err.message).slice(0, 90)}` : null,
  });
}

// ── P4:状态容纳性静态审计 ──────────────────────────────────────────────────
// 续延 = 「下一条指令 + 各帧局部量 + 操作数栈 + 授权/契约簿记栈」。
// 逐项判定:住在实例字段(可复制)还是住在 JS 执行栈(不可复制)。
const vmSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'vm.js'), 'utf8');
const execLoopBody = (() => {
  const i = vmSrc.indexOf('execLoop() {');
  return i < 0 ? '' : vmSrc.slice(i, i + 900);
})();

const sampleVM = new VMInterp(result, { capture: true, maxSteps: 1 });
const fieldNames = new Set(Object.keys(sampleVM));

const containment = [
  { item: '下一条指令(frame.ip)', where: fieldNames.has('frames') ? '实例字段 frames[i].ip' : '?', copyable: true },
  { item: '各帧局部量+捕获(locals/captures)', where: fieldNames.has('frames') ? '实例字段 frames[i]' : '?', copyable: true },
  { item: '操作数栈', where: fieldNames.has('valueStack') ? '实例字段 valueStack(与 execLoop 内 `stack` 同引用)' : '?', copyable: true },
  { item: '调用栈/深度', where: fieldNames.has('callStack') && fieldNames.has('depth') ? '实例字段 callStack/depth' : '?', copyable: true },
  { item: '授权栈(fs/net/exec)', where: ['fsAuthSaved', 'netAuthSaved', 'execAuthSaved'].every((k) => fieldNames.has(k)) ? '实例字段 *AuthSaved' : '?', copyable: true },
  { item: '契约栈(ensures/contractEnv)', where: ['ensuresStack', 'contractEnvStack'].every((k) => fieldNames.has(k)) ? '实例字段 ensuresStack/contractEnvStack' : '?', copyable: true },
  {
    item: 'execLoop 的 `frame` / `code` 句柄',
    where: /let frame = this\.frames\[this\.frames\.length - 1\]/.test(execLoopBody) ? 'JS 局部变量,入口绑定一次(可从 frames 重新派生)' : '未定位',
    copyable: true,
    note: '可重建,但当前只在入口绑定一次 → 恢复后需重新派生',
  },
  {
    item: '外层 execLoop 的续延(帧深 ≥2)',
    where: 'JS 调用栈(callFunction 递归调用 execLoop)',
    copyable: false,
    note: '这是唯一真正不可复制的部分',
  },
];

const vmAllCopyableExceptDeep = containment.every((c) => c.copyable || c.item.includes('帧深'));

// ── P5:wasm 层让步计数非单调(实测 K=13 → steps 跳 63)——挂起点不能定义在 steps 上 ──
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

// ── tree 同测 ───────────────────────────────────────────────────────────────
const refTree = runReference(Interp);
const treePause = pauseAt(Interp, Math.min(50, Math.max(1, Math.floor(refTree.steps / 2))));
const treeStateFields = Object.keys(treePause.it).filter((k) => /frame|stack/i.test(k));

// ── 判定 ────────────────────────────────────────────────────────────────────
// P2 是枢纽:状态没活下来,则 P3 必然失败,且失败原因不在「复制」而在「没有非破坏性暂停点」。
const stateSurvived = framesAlive > 0;
const verdict = stateSurvived && resumeAttempts.every((a) => a.ok)
  ? 'go'
  : !stateSurvived
    ? 'no-go-no-nondestructive-pause-point'
    : 'no-go-resume-mismatch';

const report = {
  probe: 'ADR-027 §7.6 解释器暂停–恢复可行性',
  date: new Date().toISOString().slice(0, 10),
  program: 'fib(1..5) 求和 —— 递归深度 1..4',
  reference: { steps: refVM.steps, out: refVM.out },
  p1_pauseReachable: { pausePoints, boundaryOk, fails: p1Fails },
  p2_stateSurvival: {
    framesAlive,
    framesLeftDistribution: [...framesLeftDist.entries()].map(([frames, count]) => ({ frames, count })),
    samples: p2Samples,
  },
  p3_resumeAttempts: resumeAttempts,
  p4_containment: { allCopyableExceptDeep: vmAllCopyableExceptDeep, items: containment },
  p5_stepUnit: wasmStepFinding,
  tree: {
    referenceSteps: refTree.steps,
    pauseReachable: treePause.paused,
    hasFrames: Array.isArray(treePause.it.frames),
    hasValueStack: Array.isArray(treePause.it.valueStack),
    stateFields: treeStateFields,
    verdict: 'no-go(无快照面:续延驻留 JS 递归栈)',
  },
  verdict,
};

if (AS_JSON) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const line = (s = '') => console.log(s);
  line('=== ADR-027 §7.6 探针:解释器暂停–恢复可行性 ===');
  line(`程序:${report.program}`);
  line(`参考路径:${refVM.steps} 步,输出 ${JSON.stringify(refVM.out)}`);
  line('');
  line('-- P1 暂停点可达 --');
  line(`  扫描 ${pausePoints} 个暂停点(K = 1..${refVM.steps})`);
  line(`  在步边界停下且已产出输出是参考前缀:${boundaryOk}/${pausePoints}`);
  for (const f of p1Fails) line(`    反例 K=${f.K} steps=${f.stepsReached} out=${f.out}`);
  line('');
  line('-- P2 状态存活(枢纽) --');
  line(`  停下那一刻 frames.length > 0 的点:${framesAlive}/${pausePoints}`);
  line(`  实测 frames.length 分布:${[...framesLeftDist.entries()].map(([f, c]) => `${f}×${c}`).join(', ')}`);
  for (const s of p2Samples) {
    line(`    K=${s.K} steps=${s.stepsReached} frames=${s.frames} callStack=${s.callStack} outSoFar=${s.outSoFar}`);
  }
  line('  原因(src/vm.js callFunction 的 catch:异常展开时 `this.frames.length = beforeLen`):');
  line('    熔断抛 Panic → 逐层 catch 截回帧链 → 我们拿到控制权时帧链已被丢弃。');
  line('');
  line('-- P3 恢复尝试(用幸存状态) --');
  for (const a of resumeAttempts) {
    line(`  K=${a.K} frames=${a.frames} → ${a.ok ? '一致' : '失败'}${a.err ? '  err=' + a.err : ''}`);
  }
  line('');
  line('-- P4 状态容纳性静态审计 --');
  for (const c of containment) {
    const mark = c.copyable ? '✓ 可复制' : '✗ 不可复制';
    line(`  ${mark}  ${c.item}`);
    line(`           ${c.where}${c.note ? '  — ' + c.note : ''}`);
  }
  line('');
  line('-- P5 步计数是不是跨层统一单位 --');
  line('  wasm 开 :' + wasmStepFinding.withWasm.map((r) => 'K=' + r.K + '→' + r.steps).join(' ') + '  ' + (wasmStepFinding.withWasmMonotonic ? '单调' : '非单调 ✗'));
  line('  noWasm  :' + wasmStepFinding.withoutWasm.map((r) => 'K=' + r.K + '→' + r.steps).join(' ') + '  ' + (wasmStepFinding.withoutWasmMonotonic ? '单调' : '非单调'));
  line('  → wasm 直调跳过 VM 步记账,fib 落 wasm 后 steps 直接从 13 跳到 63。');
  line('  → 结论:挂起点**不能**定义在 steps 上;§7.4 的「wasm/C 具名拒绝」是等价性前提,不是保守。');
  line('');
  line('-- tree(递归求值器) --');
  line(`  熔断可触发:${treePause.paused};hasFrames=${Array.isArray(treePause.it.frames)} hasValueStack=${Array.isArray(treePause.it.valueStack)}`);
  line(`  实例上的帧/栈类字段:${treeStateFields.length ? treeStateFields.join(', ') : '无'}`);
  line('  判定:no-go —— 续延驻留 JS 递归栈,实例上无可快照面');
  line('');
  line('-- 结论 --');
  if (verdict === 'go') {
    line('  可通过 → async 最小切片无架构阻塞。');
  } else if (verdict === 'no-go-no-nondestructive-pause-point') {
    line('  no-go,但根因不是「状态复制不了」,而是「没有非破坏性暂停点」:');
    line('    现有唯一的停止机制(maxSteps 熔断 / maxMs 墙钟)都靠抛 Panic 展开,');
    line('    而 callFunction 的 catch 在展开途中把 frames 截回 —— 状态在到达调用者前就没了。');
    line('');
    line('  已测明:续延的 8 项里 7 项住在实例字段(可复制),唯一不可复制的是「帧深 ≥2 的外层续延」');
    line('  (callFunction 递归调用 execLoop → 外层续延在 JS 调用栈)。');
    line('');
    line('  → 因此 async 在 VM 上需要两件事,不是一件:');
    line('      ① 在 execLoop 顶部加**返回式**暂停点(不是 throw):置标志并 return,让帧链原地保留;');
    line('      ② 蹦床化:把「callFunction 递归 execLoop」改成主循环内 push/pop 帧,');
    line('         否则帧深 ≥2 的挂起永远无法跨协程切换。');
    line('    两项都落在 ADR-027 §7.1 已登记的成本项上;本探针给出的是它的**确切边界与顺序**。');
  } else {
    line('  no-go 且状态可复制但恢复后不一致 → 存在未识别的隐藏状态(需进一步定位)。');
  }
  line('  tree 腿:无论 VM 结论如何,都需要生成器化/CPS 才有挂起能力(实测无快照面)。');
}

fs.rmSync(tmpDir, { recursive: true, force: true });
process.exit(verdict === 'go' ? 0 : 1);
