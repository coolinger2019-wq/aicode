// vm.js — Ming 栈式字节码虚拟机(v0.3)。
// 继承树遍历引擎(Interp)以复用:输出/stdin/内置方法表/std 调用/panic 语义;
// 覆盖:runMain(走字节码)、callUser/callClosure(执行编译函数帧)。
// --tree 可切换回树引擎对照(两引擎必须通过同一黄金测试)。
//
// 栈布局:操作数在 valueStack;每帧 {fn, ip, locals[], captures[]}。
// 值语义:ST/SET/BIND/调用实参/集合构造全部 deepCopy;mut self 的 self 不拷贝。

import { Interp, BUILTIN_IMPLS, V, deepCopy, DEEP_COPY_STATS, UNIT, displayStr, debugStr, valueEquals, normKey, keyValue, Panic, RetSig, normInt, fits, normBindValue, declaredSpecOfTy, uniformNarrowSpec, uniformKeyTag, fsFrameAuth, netFrameAuth, execFrameAuth, ASYNC_FRAME_LIMIT, M4018_MSG, M4024_MSG, M4020_MSG, hostArgToJs, hostRejectMessage, driveTreeGen, genOfValue } from './interp.js';
import { compile, OP, BIN } from './compiler.js';
import { tint, tfloat, T_STR, T_BOOL, INT_TYPES, typeStr, resolveT } from './checker.js';
import { MATH_IMPORTS } from './wasm.js';
import * as artifactMod from './artifact.js';

// 暂停哨兵(ADR-027 §7.6.1 spike,opt-in):execLoop 以**返回**方式挂起,不抛异常。
// 与 throw 的区别就是全部要点——抛会经 callCompiled 的 catch 执行
// `this.frames.length = beforeLen`,把帧链截掉;返回则原地保留。
const PROBE_PAUSE = Symbol('ming.probe.pause');

// B2 修复(v1.9.0 复核)辅助:本地函数的最小 entry 只带效果名名单(sig.effects,
// checker checkedSig 的名字 Set;effectParams 不进编译产物)。判定"该本地函数声明了
// 指定效果"——无论裸名还是带参;用于查表 miss 时的 fail-closed 分流(见 callCompiled
// 注)。Set/数组两形态都认(防御面)。v1.11(ADR-022):按域参数化(fs/net/exec 同构)。
function localEntryDeclaresEffect(entry, domain) {
  const fx = entry?.sig?.effects;
  if (!fx) return false;
  if (typeof fx.has === 'function') return fx.has(domain);
  if (Array.isArray(fx)) return fx.some((e) => e === domain || e?.name === domain);
  return false;
}

// v1.25.1(plan §22.3 P1-1):M4022「宿主 Promise reject」的消息模板已**下沉**到 src/interp.js
// (模块级 export function hostRejectMessage) —— tree 与 VM 两条腿共用一份文本(ADR-028 §5 R9:
// 双路径必漂移),而 interp.js → vm.js 的反向 import 会造 ESM 循环(ADR-005 §9)。此处改为 import。

export function resolveConst(c) {
  if (c && c.__tag === 'str') {
    if (c.v.startsWith('__builtin:')) return { t: 'builtin', name: c.v.slice(10) };
    if (c.v.startsWith('__stdmod:')) return { t: 'stdmod', name: c.v.slice(9) };
    return V.str(c.v);
  }
  // v0.88(§4.13.7 四边界):归一规格池条目解包——'spec' = 规格树(纯数据);
  // 'specarr' = 规格池下标数组(BIND 逐槽规格;元素仍经 resolvedPool 二次解析)。
  if (c && c.__tag === 'spec') return c.v;
  if (c && c.__tag === 'specarr') return c.v;
  if (c && c.__tag === 'typeobj') return { t: 'typeobj', prim: c.v };
  if (c && c.__tag === 'stdmod') return { t: 'stdmod', name: c.v };
  if (c && c.__tag === 'enumspec') return { t: 'ctor', enumName: typeof c.v.def === 'string' ? (c.v.def === 'builtin-opt' ? 'Option' : 'Result') : undefined, def: typeof c.v.def === 'string' ? c.v.def : c.v.def, variant: c.v.tag };
  return c;
}

const BIN2OP = Object.entries(BIN).reduce((m, [k, v]) => (m[v] = k, m), {});
const TRACE = process.env.MING_TRACE === '1';
// O0.1(plan §4.16,MING_STATS=1):CONCAT/CALLMETHOD opcode case 计数开关。
// 启动时读一次 env(同 TRACE 口径,不在执行循环里碰 process.env);未开启时 case 臂
// 仅一次布尔判断。口径:wasm 真实执行段不计入(eligible 函数在 wasm 内原生执行,
// 不经过这些 JS case 臂)——统计只反映 JS-VM 字节码执行面。
const STATS_ON = process.env.MING_STATS === '1';
const ITER_VAL = { done: false, value: null }; // 迭代器复用的结果对象(同步执行安全)
const ITER_DONE = { done: true }; // 启动时读一次:每指令访问 process.env 是性能陷阱

// v0.87(§4.13.7)/v0.88(规格树):编译函数的归一规格。lambda(编译函数无 entry.sig)
// 由编译器以 narrowSpecs 附加;模块函数回退 entry.sig(checker 内存编译 / AOT wire
// 反序列化均携带类型)。v0.88 规格树化:窄型叶沿用;Vec[窄]/元组形参/返回逐元素/逐
// 分量归一。wire 类型(AOT)vec/tuple 完整回传 → 树化无碍;struct wire 无 def → null
//(冗余面:struct 值恒在 ctor 归一,见报告)。返回 null 形参/返回均不归一(旧产物)。
function narrowSpecsOfFn(fn) {
  if (fn.narrowSpecs) return fn.narrowSpecs;
  // 归一规格只由函数记录本身决定（编译期定型），按 fn 记录缓存一次；
  // 此前每次 CALL/递归调用都会重建参数/返回规格数组并重走 declaredSpecOfTy。
  const cached = NARROW_SPECS_CACHE.get(fn);
  if (cached !== undefined) return cached;
  const sig = fn.entry?.sig;
  const built = sig
    ? { params: (sig.params ?? []).map((p) => declaredSpecOfTy(p.type)), ret: declaredSpecOfTy(sig.ret) }
    : null;
  NARROW_SPECS_CACHE.set(fn, built);
  return built;
}
const NARROW_SPECS_CACHE = new WeakMap();
// 空 hostPendings 的只读哨兵：unwindBase 快照只在表非空时复制（unwindTo 始终再复制
// 一层后才写回，绝不原地改快照）。普通同步调用热路径因此免去每 driver 一次 Map 分配。
const EMPTY_HOST_PENDINGS = new Map();

// v1.20.0(plan §16.1.3 / ADR-029 §5.3,R2):该编译函数是否是 async 帧(M4018 的计数面)。
//   · 模块 fn:entry.decl 是 checker 原始声明(源码模式)→ decl.async;tryWasm 的 clone
//     保留 decl,故 wasm 资格解包不影响本判定。
//   · 本地 fn:compileLocalFn 的 entry.decl 只有最小 {name, span},故编译器在记录上
//     单独携带 fn.async(仅 async 本地函数写该键,非 async 产物零字节变化)。
//   · AOT 产物:decl 被 artifact 剥离成 {name, span},两处均缺 → 本判定为 false。
//     这是本版**如实登记的遗留**(async 的 AOT wire 归后续批;验收面 = 源码模式 tree/VM),
//     不是"已支持"的承诺;AOT 下深 async 链仍由 250 层 M4005 fail-closed 兜住。
function isAsyncFn(fn) {
  if (!fn) return false;
  if (fn.async === true) return true;
  return fn.entry?.decl?.async === true;
}

export class VMInterp extends Interp {
  // v0.39 真 AOT:从字节码产物加载,跳过 Checker 与编译器(树引擎不可用:需要完整 AST)
  static fromArtifact(artifact, opts = {}) {
    const { deserializeArtifact, makeCheckLike } = artifactMod;
    const compiled = deserializeArtifact(artifact);
    return new VMInterp(makeCheckLike(compiled), { ...opts, precompiled: compiled });
  }

  constructor(checkResult, opts = {}) {
    super(checkResult, opts);
    this.tree = opts.tree ?? false; // 对照模式:仍用树引擎
    this.noWasm = opts.noWasm ?? false;
    // O0.1(MING_STATS=1):CONCAT/CALLMETHOD opcode 计数器(见模块头 STATS_ON 注)。
    // tree 对照模式不进 execLoop,恒 0;初始化在 tree 早退之前,保证字段恒存在。
    this.statsConcat = 0;
    this.statsCallMethod = 0;
    this.fnAuthCache = new WeakMap();
    if (this.tree) { this.compiled = null; return; }
    this.compiled = opts.precompiled ?? compile(checkResult);
    // 预解析常量池:避免每条 CONST 都做 __tag 解包
    this.resolvedPool = this.compiled.pool.map(resolveConst);
    // #77(v1.27.2):运行时 const 物化计费 — compiled.constBilling(compiler.js 编译期捕获的
    // 分配事件序列,owner=const 身份)按 pool 下标索引;首次执行 OP.CONST 读取时重放,
    // 已计费的 owner 全局只计一次(重复/循环读取、const→const 依赖不再重复)。旧产物/无
    // const 分配的程序无此字段 → 零行为变化。charged 集合是**每 VMInterp 实例**独立
    // (runTests 子实例/AOT 加载各自一份)。
    this.constBillingByPool = null;
    this.constBillingCharged = new Set();
    const cb = this.compiled.constBilling;
    if (cb && Array.isArray(cb.byPool) && cb.byPool.length > 0) {
      const m = new Map();
      for (const ent of cb.byPool) {
        if (ent && Array.isArray(ent.events) && ent.events.length > 0) m.set(ent.pool, ent.events);
      }
      if (m.size > 0) this.constBillingByPool = m;
    }
    this.valueStack = [];
    this.frames = [];
    // ── 暂停点 spike(ADR-027 §7.6.1)────────────────────────────────────────
    // 全 opt-in:pauseAtStep 默认 null → pauseArmed 恒 false → 三处检查全部短路,
    // 非 async 程序的字节码与执行路径逐字节不变(§7.4 门第 3 条的硬前提)。
    // 这是**探针**,不是 async 实现:只验证「暂停–恢复」这一件事,不含协程调度/配额/交错。
    this.pauseAtStep = opts.pauseAtStep ?? null;
    this.pauseArmed = this.pauseAtStep != null;
    this.paused = false;
    // ── v1.21 宿主 Future 桥(plan §17 / ADR-030 §5–§6)────────────────────────
    // 本 ADR 是「蹦床化(ADR-028)首次真正投入使用」:v1.20 的暂停只有探针能触发,
    // 宿主端口未就绪是**第一个真实的暂停请求源**。
    // hostPorts = 驱动(bin/ming.js --host)装载的端口表 name → (args:any[]) => value|Promise。
    // **装载在驱动、查找在调用点**(plan §17.2 R6):缺端口 → M4019 带 span 与 Ming 调用栈,
    // 与有 span 的 M4022 诊断质量一致。
    this.hostPorts = opts.hostPorts ?? null;
    // R8:挂起次数上限**可注入**(默认 100000,§5.7)。注入是测试面,不是用户旗标 ——
    // 「宿主永不 resolve」不可达(挂起后不再执行,没有第二次挂起可计数),M4020 只能靠
    // "每次都 resolve 的小上限"构造(§10.2)。
    this.maxHostSuspends = opts.maxHostSuspends ?? 100000;
    this.hostSuspendCount = 0;   // 累计挂起次数(H2 量纲 = 累计,不是并发数)
    // v1.25.1(plan §22.3 P1-2):hostPendings / maxHostPendings / pauseReason / pendingPromise
    // 的初始化已**下沉**到基类构造器(src/interp.js 的 class Interp,与 hostPorts 相邻)——
    // tree 腿要用同一份机制与同一套默认值,两处各写一份 = 静默默认分歧(M4025 消息里的
    // 生效值就取自 maxHostPendings)。此处不再重复初始化;super(checkResult, opts) 已就位。
    this.hostReqSeq = 0;         // reqId 单调递增(§5.3「同一 reqId 只出现一次」判据源)
    // ADR-028 §5 R4:暂停时记录 driver 的 baseFrame,resumePause 用它续跑。
    // 不记则 `frames.length > undefined` 恒 false → 弹一帧就返回,外层帧永久悬空。
    this.driverBase = undefined;
    // ADR-028 §5 R4 / §3.3:**承诺面 = 单层 driver**(main 起始的连续字节码调用链)。
    // execLoop 入口把 baseFrame 压入本栈(return / throw 一律 pop);暂停时把当时
    // 的栈深记进 pausedDriverDepth。嵌套 driver(wasm 编组失败回落、内建 HOF 回调、
    // tree 方法体回调等——见 execLoop/resumePause 头注)里暂停时栈深 > 1,那是
    // §3.3 B1/B3 禁区:resumePause 检测到即拒绝恢复(nested:true),不静默错值。
    this.driverBaseStack = [];
    this.pausedDriverDepth = 0;
    // X2:driver 的**入口展开基准**与 driverBaseStack 平行(每层 driver 一个快照:
    // callCompiled 在 enterFrame 前构造、execLoop 之前压入;resumePause 用暂停 driver
    // 的入口快照做 panic 展开)。pausedDriverEntry = 暂停那一刻栈顶快照。
    // 为什么不能用 resume 时的"当前值":暂停态本身含 N 帧的 depth/callStack/授权栈,
    // 用当前值截断等于不展开(depth/callStack 仍停在 N);展开目标必须是 driver 真正
    // 入口的簿记(§5 R3 的 base 语义)。
    this.driverEntryStack = [];
    this.pausedDriverEntry = null;
    // v0.65 §4.5.2 #59:wasm→wasm 直调的调用点帧栈(frame_push/frame_pop 维护)——
    // 直调不经 callCompiled,帧不进 callStack;panic 穿透时帧留在本栈,由外层
    // callCompiled catch 合并进 e.stack(与 tree/VM 三帧逐字),catch 边界清空。
    this.wasmCallFrames = [];
    // WASM 分层(v0.11):纯整数函数编译为 wasm i64;失败静默回落 JS VM
    this.wasmExports = null;
    this.wasmEligible = null;
    if (!this.noWasm && this.compiled.wasm && typeof WebAssembly !== 'undefined') {
      try {
        const module_ = new WebAssembly.Module(this.compiled.wasm.bytes);
        const spans = this.compiled.spans;
        const callStack = this.callStack;
        // 字符串句柄表(v0.15):wasm 内 str = i32 句柄;JS 侧持真实串
        this.wasmStrTable = [];
        if (this.compiled.wasm?.strConsts) {
          for (const text of this.compiled.wasm.strConsts) this.wasmStrTable.push(text);
        }
        const strTable = this.wasmStrTable;
        const floatStrOf = (x) => (Number.isNaN(x) ? 'NaN' : x === Infinity ? 'Infinity' : x === -Infinity ? '-Infinity' : (Number.isInteger(x) && Math.abs(x) < 1e21 ? x.toFixed(1) : String(x)));
        // 容器句柄表(v0.18):wasm 内 Vec/Map = i32 句柄;JS 侧持 V 对象
        // v0.65 slice 3:Result 值同走 objTable(枚举 V 对象,只读共享安全——Result 无变异方法)
        this.wasmObjTable = [];
        const objTable = this.wasmObjTable;
        // #59:直调帧栈(见构造函数注释)
        const wasmFrames = this.wasmCallFrames;
        // v0.32:线性内存引用与 bump 堆顶(ming_alloc/grow/copy_vec/参数写入共用)
        // v0.60(#51):wasmParamTopStack 已删——参数堆顶改由 callCompiled 内
        // paramTopSaved 局部保存/恢复(finally 口径,panic 路径同样复位)。
        this.wasmParamTop = 0;
        const keyStr = (kh) => strTable[kh] ?? '';
        const imports = {
          ming: {
            tick: () => {
              this.steps += 50; // v0.32:每次 wasm 调用/循环头计 50 步(原 500 会把 fib(30) 这类合法深递归误判超限)
              if (this.steps > this.maxSteps) {
                throw new Panic('M4001', `执行步数超过上限 ${this.maxSteps}(可能是死循环;用 --max-steps 调整)`, callStack[callStack.length - 1]?.span ?? null);
              }
              if ((this.steps & 16383) < 50) this.checkTimeQuota(null); // v0.32 墙钟熔断
            },
            panic_m4002: (spanIdx) => {
              // v0.81(N-65.4):泛化文案导入保留——旧 AOT 产物(dist 内容寻址缓存)按名解析
              // 导入,仍需宿主提供;新生成的模块一律改走 panic_m4002_op(携带操作数)。
              throw new Panic('M4002', '整数运算溢出/移位越界', spans[spanIdx] ?? null);
            },
            panic_m4004: (spanIdx) => {
              // v0.83:泛化文案导入保留——旧 AOT 产物(dist 内容寻址缓存)按名解析导入,
              // 仍需宿主提供;新生成的模块一律改走 panic_m4004_op(携带操作数)。
              throw new Panic('M4004', '整数除零', spans[spanIdx] ?? null);
            },
            // v0.83(§4.13.4 P1.1):M4004 消息口径统一——wasm 除零/取模零检查携带操作数
            // 穿越导入边界,宿主按 tree/VM 同款模板组消息(interp.js:386/392/423/429
            // 单一事实参考);统一后 tree/VM/wasm/cc 四引擎 M4004 消息文本逐字一致。
            // 签名:panic_m4004_op(a:i64, kind:i32, spanIdx:i32)
            //   a    = 操作数(wasm i64 位型 BigInt;i64 形态按有符号 display,u64 形态按
            //         无符号重解释(BigInt.asUintN)——tree 存 u64 为非负值,display 同形)
            //   kind = 0 i64 除零(整数除零:<a> / 0——interp.js:386/423 口径)
            //          1 i64 取模零(整数取模零:<a> % 0——interp.js:392/429 口径)
            //          2 u64 除零(同除零模板,a 无符号重解释)
            //          3 u64 取模零(同取模零模板,a 无符号重解释)
            panic_m4004_op: (a, kind, spanIdx) => {
              const u = (x) => BigInt.asUintN(64, x);
              let msg;
              if (kind === 0) msg = `整数除零:${a} / 0`;
              else if (kind === 1) msg = `整数取模零:${a} % 0`;
              else if (kind === 2) msg = `整数除零:${u(a)} / 0`;
              else msg = `整数取模零:${u(a)} % 0`;
              throw new Panic('M4004', msg, spans[spanIdx] ?? null);
            },
            // v0.81(N-65.4):M4002 消息口径统一——wasm 溢出检查携带操作数穿越导入边界,
            // 宿主按 tree/VM 同款模板组消息(interp.js panicOverflow/intBinSlow/negSlow
            // 单一事实参考);统一后 tree/VM/wasm 三引擎 M4002 消息文本逐字一致。
            // 签名:panic_m4002_op(a:i64, b:i64, op:i32, kind:i32, spanIdx:i32)
            //   a/b = 操作数(wasm i64 位型 BigInt;u64 形态按无符号重解释,与 tree 的
            //         u64 display 一致——tree 存 u64 为非负值)
            //   op  = 运算符首字符 ASCII 码(42 *、43 +、45 -、47 /、60 <<、62 >>;kind 0/1/2 使用)
            //   kind = 0 有符号双目溢出(整数${op}溢出:a op b 超出 i64 范围)
            //          1 无符号双目溢出(同模板,i64u 范围 + 无符号重解释)
            //          2 除法溢出(i64.min / -1;整数除法溢出:a / b——interp.js intBinSlow
            //            除法分支口径,无"超出范围"后缀)
            //          3 有符号移位位数越界(移位位数 b 越界(必须在 0..63)——intBinSlow
            //            移位分支口径,wasm 资格恒 bits=64)
            //          4 无符号移位位数越界(同模板,b 无符号重解释)
            //          5 取负溢出(整数取负溢出:-a 超出范围——interp.js negSlow 口径;不读 b)
            panic_m4002_op: (a, b, op, kind, spanIdx) => {
              const opStr = { 42: '*', 43: '+', 45: '-', 47: '/', 60: '<<', 62: '>>' }[op] ?? '?';
              const u = (x) => BigInt.asUintN(64, x);
              let msg;
              if (kind === 0) msg = `整数${opStr}溢出:${a} ${opStr} ${b} 超出 i64 范围`;
              else if (kind === 1) msg = `整数${opStr}溢出:${u(a)} ${opStr} ${u(b)} 超出 i64u 范围`;
              else if (kind === 2) msg = `整数除法溢出:${a} / ${b}`;
              else if (kind === 3) msg = `移位位数 ${b} 越界(必须在 0..63)`;
              else if (kind === 4) msg = `移位位数 ${u(b)} 越界(必须在 0..63)`;
              else msg = `整数取负溢出:-${a} 超出范围`;
              throw new Panic('M4002', msg, spans[spanIdx] ?? null);
            },
            str_const: (off) => {
              const h = strTable.length;
              strTable.push(strTable[off] ?? '');
              return h;
            },
            str_cat: (a, b) => {
              const h = strTable.length;
              strTable.push((strTable[a] ?? '') + (strTable[b] ?? ''));
              return h;
            },
            str_eq: (a, b) => (strTable[a] === strTable[b] ? 1 : 0),
            str_len: (h) => BigInt([...(strTable[h] ?? '')].length),
            vec_new: () => { const h = objTable.length; objTable.push(V.vec([])); return h; },
            vec_len: (h) => BigInt((objTable[h]?.a ?? []).length),
            vec_get_i64: (h, i) => {
              const a = objTable[h]?.a ?? [];
              const idx = Number(i);
              if (!Number.isInteger(idx) || idx < 0 || idx >= a.length) throw new Panic('M4003', `索引越界:长度 \${a.length},访问 \${idx}(用 .get(i) 返回 Option)`);
              const el = a[idx];
              if (el.t !== 'int') throw new Panic('M4001', '内部错误:vec 元素类型', null);
              // v0.59(P1 宿主补丁):wasm i64 结果边界要求 BigInt;V.int 的 v 对小整数
              // 归一化为 Number → 直接返回会抛 "Cannot convert 1 to a BigInt"。
              return BigInt(el.v);
            },
            vec_get_f64: (h, i) => {
              const a = objTable[h]?.a ?? [];
              const idx = Number(i);
              if (!Number.isInteger(idx) || idx < 0 || idx >= a.length) throw new Panic('M4003', `索引越界:长度 \${a.length},访问 \${idx}`);
              const el = a[idx];
              if (el.t !== 'float') throw new Panic('M4001', '内部错误:vec 元素类型', null);
              return el.v;
            },
            vec_get_str: (h, i) => {
              const a = objTable[h]?.a ?? [];
              const idx = Number(i);
              if (!Number.isInteger(idx) || idx < 0 || idx >= a.length) throw new Panic('M4003', `索引越界:长度 \${a.length},访问 \${idx}`);
              const el = a[idx];
              if (el.t !== 'str') throw new Panic('M4001', '内部错误:vec 元素类型', null);
              strTable.push(el.v);
              return strTable.length - 1;
            },
            vec_push_i64: (h, v) => { objTable[h]?.a.push(V.int(v, 64, true)); },
            vec_push_f64: (h, v) => { objTable[h]?.a.push(V.float(v, 64)); },
            vec_push_str: (h, sh) => { objTable[h]?.a.push(V.str(strTable[sh] ?? '')); },
            map_new: () => { const h = objTable.length; objTable.push(V.map(new Map())); return h; },
            map_len: (h) => BigInt((objTable[h]?.m ?? new Map()).size),
            map_get_i64: (h, kh, spanIdx) => {
              const m = objTable[h]?.m ?? new Map();
              const k = keyStr(kh);
              // v0.59 P1 审查阻塞 2:消息/位置与 tree/VM 逐字对齐——引号(debugStr)+
              // 后缀 + 带 span 的 Panic(wasm.js 第三参传 spanId;此前 <unknown>:0:0)。
              if (!m.has(k)) throw new Panic('M4007', `map 中不存在键 ${debugStr(V.str(k))}(用 .get(k) 返回 Option)`, spans[spanIdx] ?? null);
              const el = m.get(k);
              // v0.59(P1 宿主补丁):同 vec_get_i64——wasm i64 结果必须是 BigInt。
              return BigInt(el.v);
            },
            map_get_f64: (h, kh, spanIdx) => {
              const m = objTable[h]?.m ?? new Map();
              const k = keyStr(kh);
              if (!m.has(k)) throw new Panic('M4007', `map 中不存在键 ${debugStr(V.str(k))}(用 .get(k) 返回 Option)`, spans[spanIdx] ?? null);
              return m.get(k).v;
            },
            map_get_str: (h, kh, spanIdx) => {
              const m = objTable[h]?.m ?? new Map();
              const k = keyStr(kh);
              if (!m.has(k)) throw new Panic('M4007', `map 中不存在键 ${debugStr(V.str(k))}(用 .get(k) 返回 Option)`, spans[spanIdx] ?? null);
              strTable.push(m.get(k).v);
              return strTable.length - 1;
            },
            map_set_i64: (h, kh, v) => { objTable[h]?.m.set(keyStr(kh), V.int(v, 64, true)); },
            map_set_f64: (h, kh, v) => { objTable[h]?.m.set(keyStr(kh), V.float(v, 64)); },
            map_set_str: (h, kh, sh) => { objTable[h]?.m.set(keyStr(kh), V.str(strTable[sh] ?? '')); },
            str_from_i64: (v) => { strTable.push(v.toString()); return strTable.length - 1; },
            str_from_f64: (v) => { strTable.push(floatStrOf(v)); return strTable.length - 1; },
            str_from_bool: (v) => { strTable.push(v ? 'true' : 'false'); return strTable.length - 1; },
            str_lt: (a, b) => ((strTable[a] ?? '') < (strTable[b] ?? '') ? 1 : 0),
            str_le: (a, b) => ((strTable[a] ?? '') <= (strTable[b] ?? '') ? 1 : 0),
            str_gt: (a, b) => ((strTable[a] ?? '') > (strTable[b] ?? '') ? 1 : 0),
            str_ge: (a, b) => ((strTable[a] ?? '') >= (strTable[b] ?? '') ? 1 : 0),
            str_trim: (h) => { strTable.push((strTable[h] ?? '').trim()); return strTable.length - 1; },
            str_trim_start: (h) => { strTable.push((strTable[h] ?? '').replace(/^\s+/, '')); return strTable.length - 1; },
            str_trim_end: (h) => { strTable.push((strTable[h] ?? '').replace(/\s+$/, '')); return strTable.length - 1; },
            str_upper: (h) => { strTable.push((strTable[h] ?? '').toUpperCase()); return strTable.length - 1; },
            str_lower: (h) => { strTable.push((strTable[h] ?? '').toLowerCase()); return strTable.length - 1; },
            str_replace: (h, a, b) => { strTable.push((strTable[h] ?? '').split(strTable[a] ?? '').join(strTable[b] ?? '')); return strTable.length - 1; },
            str_contains: (h, a) => ((strTable[h] ?? '').includes(strTable[a] ?? '') ? 1 : 0),
            str_starts: (h, a) => ((strTable[h] ?? '').startsWith(strTable[a] ?? '') ? 1 : 0),
            str_ends: (h, a) => ((strTable[h] ?? '').endsWith(strTable[a] ?? '') ? 1 : 0),
            // v0.32 补齐:map for-in 键枚举(插入序;此前未实现,map 迭代 eligible 必失败)
            map_key_at: (h, i) => {
              const m = objTable[h]?.m ?? new Map();
              const keys = [...m.keys()];
              const idx = Number(i);
              if (!Number.isInteger(idx) || idx < 0 || idx >= keys.length) throw new Panic('M4003', `map 迭代越界:长度 ${keys.length},访问 ${idx}`);
              strTable.push(keys[idx]);
              return strTable.length - 1;
            },
            // v0.32 补齐:线性内存 bump 分配(发布期门禁:计入 maxAlloc 配额,超限 M4011)
            ming_alloc: (nBytes, spanIdx) => {
              const n = Number(nBytes);
              // v0.59 P1 审查阻塞 2/3:记账点 span 由 wasm 侧传入(M4011 位置对齐
              // tree/VM,此前 `<unknown>:0:0`);VecLit/MapLit 经本导入计费。
              this.chargeAllocBytes(n, spans[spanIdx] ?? null);
              const top = (this.wasmParamTop + 7) & ~7;
              this.ensureWasmMem(top + n);
              this.wasmParamTop = top + n;
              return top;
            },
            // v0.32 补齐:[len][cap][elems] 搬迁;newBytes 为新块字节数
            ming_grow: (ptr, newBytes) => {
              const p = Number(ptr);
              const dv0 = new DataView(this.wasmMemory.buffer);
              const len = Number(dv0.getBigInt64(p, true));
              const block = Number(newBytes);
              const newTop = this.mingAllocRaw(block);
              this.ensureWasmMem(newTop + block);
              const dv = new DataView(this.wasmMemory.buffer);
              const capElems = Math.floor((block - 16) / 8);
              dv.setBigInt64(newTop, BigInt(len), true);
              dv.setBigInt64(newTop + 8, BigInt(capElems), true);
              if (len > 0) {
                new Uint8Array(this.wasmMemory.buffer)
                  .set(new Uint8Array(this.wasmMemory.buffer).slice(p + 16, p + 16 + len * 8), newTop + 16);
              }
              return newTop;
            },
            // v0.32 补齐:值语义快照——按 len 紧凑拷贝(新块 cap=len)
            // v0.63 审查 M1:搬运不计费(charge=false,与 wasmWriteVecNum #51 同口径,
            // "派生拷贝不计费")。此前 charge=true 按 16+8n 字节计费,而 tree/VM 的
            // deepCopy 不计费 → VecLit 局部化后 let w = v / w = v / mut 实参三处可达,
            // --max-alloc 下 wasm 多算 16+8n 字节先触 M4011(wasm 43 vs tree/VM 3)。
            ming_copy_vec: (ptr) => {
              const p = Number(ptr);
              const dv0 = new DataView(this.wasmMemory.buffer);
              const len = Number(dv0.getBigInt64(p, true));
              const block = 16 + len * 8;
              const newTop = this.mingAllocRaw(block, false);
              this.ensureWasmMem(newTop + block);
              const dv = new DataView(this.wasmMemory.buffer);
              dv.setBigInt64(newTop, BigInt(len), true);
              dv.setBigInt64(newTop + 8, BigInt(len), true);
              if (len > 0) {
                new Uint8Array(this.wasmMemory.buffer)
                  .set(new Uint8Array(this.wasmMemory.buffer).slice(p + 16, p + 16 + len * 8), newTop + 16);
              }
              return newTop;
            },
            // v0.63 G2(计费口径裁决,plan §4.4.6b):数值 VecLit 专用导入——
            // 按 **n 元素**计费(interp.js:1102 chargeAllocBytes(e.elems.length) 同口径,
            // n<=0 早退) + 按 16+8n 字节 bump 分配(经 mingAllocRaw(charge=false),
            // 字节口径不重复计费)。此前 wasm 经 ming_alloc 按 16+8n 字节计费,
            // --max-alloc 下与 tree/VM(计 n)分歧(len3:wasm 累计 40 vs 3)。
            // n/spanIdx 为 i32(Number);span 用于 M4011 定位(与 ming_alloc 同口径)。
            ming_alloc_elem: (nElems, spanIdx) => {
              const n = Number(nElems);
              this.chargeAllocBytes(n, spans[spanIdx] ?? null);
              return this.mingAllocRaw(16 + n * 8, false);
            },
            // v0.63 §4.4.6b slice 2:wasm 守护收口——下标读/写与 Option unwrap 的越界 panic。
            // 消息与 interp 逐字同源:下标**读**路径(interp.js:1009)带 "(用 .get(i) 返回 Option)"
            // 后缀,元素**写**赋值路径(interp.js:856)不带 → 两个导入分 flavor;
            // unwrap 的 None 分支是 M4006(interp.js:3246)。idx/len 为 i64(BigInt),
            // 模板串渲染与 tree/VM 的 Number 口径逐字一致(非负整数/负号)。
            panic_m4003: (spanIdx, idx, len) => {
              throw new Panic('M4003', `索引越界:长度 ${len},访问 ${idx}(用 .get(i) 返回 Option)`, spans[spanIdx] ?? null);
            },
            panic_m4003w: (spanIdx, idx, len) => {
              throw new Panic('M4003', `索引越界:长度 ${len},访问 ${idx}`, spans[spanIdx] ?? null);
            },
            panic_m4006: (spanIdx) => {
              throw new Panic('M4006', '对 None 调用 unwrap()', spans[spanIdx] ?? null);
            },
            // v0.65 §4.5.2 slice 3:守护收口五形态宿主导入(消息与 interp 逐字同源;
            // 签名与 wasm.js 导入段尾部追加序逐项对齐,索引 TI+6..TI+16)。
            // expect(字面量 msg)失败(interp.js:3246 口径:`expect 失败: ${args[0].v}`);
            // strIdx = strConsts 偏移(wasmStrTable 预填区直读,同 str_const 机制)。
            panic_expect: (spanIdx, strIdx) => {
              throw new Panic('M4006', `expect 失败: ${strTable[Number(strIdx)] ?? ''}`, spans[Number(spanIdx)] ?? null);
            },
            // Map get 消费链缺键判定(map_get 语义拆分:先 has 后 get;键句柄经 keyStr 同 map_set 口径)
            map_has: (h, kh) => {
              const m = objTable[Number(h)]?.m ?? new Map();
              return m.has(keyStr(kh)) ? 1 : 0;
            },
            // Vec[str] 下标读(interp.js:1009 读 flavor:消息带 "(用 .get(i) 返回 Option)" 后缀
            // + span;界内返回 str 句柄——同 vec_get_str + span 补齐)
            vecstr_get: (h, i, spanIdx) => {
              const a = objTable[Number(h)]?.a ?? [];
              const idx = Number(i);
              if (!Number.isInteger(idx) || idx < 0 || idx >= a.length) {
                throw new Panic('M4003', `索引越界:长度 ${a.length},访问 ${idx}(用 .get(i) 返回 Option)`, spans[Number(spanIdx)] ?? null);
              }
              const el = a[idx];
              if (el.t !== 'str') throw new Panic('M4001', '内部错误:vec 元素类型', null);
              strTable.push(el.v);
              return strTable.length - 1;
            },
            // Ok/Err 构造(interp.js:1222 口径 V.enumv('builtin-res', tag, [载荷]);
            // 构造不计费,与 interp 无 chargeAllocBytes 一致)。isU64:u64 载荷位型还原
            // (wasm i64 有符号出栈 → asUintN 后 display 与 tree/VM 逐字)。
            res_new_i64: (isErr, isU64, v) => {
              const pv = Number(isU64) ? V.int(BigInt.asUintN(64, v), 64, false) : V.int(v, 64, true);
              objTable.push(V.enumv('builtin-res', Number(isErr) ? 'Err' : 'Ok', [pv]));
              return objTable.length - 1;
            },
            res_new_f64: (isErr, v) => {
              objTable.push(V.enumv('builtin-res', Number(isErr) ? 'Err' : 'Ok', [V.float(v, 64)]));
              return objTable.length - 1;
            },
            res_new_str: (isErr, sh) => {
              objTable.push(V.enumv('builtin-res', Number(isErr) ? 'Err' : 'Ok', [V.str(strTable[Number(sh)] ?? '')]));
              return objTable.length - 1;
            },
            // Result unwrap/expect(interp.js:3258 口径):Ok → 载荷直通;Err → panic_m4006,
            // unwrap 消息 = `对 Err(<displayStr>) 调用 unwrap()`,expect 消息 = `expect 失败: <载荷.v>`
            // (interp 对 expect 用原始 .v 模板插值,非 displayStr——逐字对齐)。
            res_unwrap_i64: (h, spanIdx, isExpect) => {
              const v = objTable[Number(h)];
              if (!v || v.def !== 'builtin-res') throw new Panic('M4001', '内部错误:Result 句柄', null);
              if (v.tag === 'Ok') return BigInt(v.vals[0].v);
              throw new Panic('M4006', Number(isExpect) ? `expect 失败: ${v.vals[0].v}` : `对 Err(${displayStr(v.vals[0])}) 调用 unwrap()`, spans[Number(spanIdx)] ?? null);
            },
            res_unwrap_f64: (h, spanIdx, isExpect) => {
              const v = objTable[Number(h)];
              if (!v || v.def !== 'builtin-res') throw new Panic('M4001', '内部错误:Result 句柄', null);
              if (v.tag === 'Ok') return Number(v.vals[0].v);
              throw new Panic('M4006', Number(isExpect) ? `expect 失败: ${v.vals[0].v}` : `对 Err(${displayStr(v.vals[0])}) 调用 unwrap()`, spans[Number(spanIdx)] ?? null);
            },
            res_unwrap_str: (h, spanIdx, isExpect) => {
              const v = objTable[Number(h)];
              if (!v || v.def !== 'builtin-res') throw new Panic('M4001', '内部错误:Result 句柄', null);
              if (v.tag === 'Ok') { strTable.push(v.vals[0].v); return strTable.length - 1; }
              throw new Panic('M4006', Number(isExpect) ? `expect 失败: ${v.vals[0].v}` : `对 Err(${displayStr(v.vals[0])}) 调用 unwrap()`, spans[Number(spanIdx)] ?? null);
            },
            // #59:wasm→wasm 直调调用点帧透传——帧名/调用点 span 与 interp callUser
            // (interp.js:593 callStack.push({name, span: callSpan}))同口径;panic 穿透时
            // 帧留在栈上,由 callCompiled catch 合并进 e.stack,catch 边界清空。
            frame_push: (fnIdx, spanIdx) => {
              const fn = this.compiled.functions[Number(fnIdx)];
              wasmFrames.push({ name: fn?.name ?? ('m' + fnIdx), span: spans[Number(spanIdx)] ?? null });
            },
            frame_pop: () => { wasmFrames.pop(); },
          },
        };
        // v0.32 修复:math 导入此前从未提供(v0.12 起 wasm 实例化必败的根源之一);导入名带 math_ 前缀
        for (const [mn, impl] of MATH_IMPORTS) imports.ming['math_' + mn] = impl;
        const inst = new WebAssembly.Instance(module_, imports);
        this.wasmExports = inst.exports;
        this.wasmMemory = inst.exports.mem;
        this.wasmEligible = this.compiled.wasm.eligible;
      } catch (e) {
        if (process.env.MING_WASM_DEBUG) console.error('[wasm 实例化失败]', e?.message ?? e);
        this.wasmExports = null;
      }
    }
  }

  runMain(argv = []) {
    if (this.tree) return super.runMain(argv);
    const bc = this.compiled;
    if (bc.mainFnIdx < 0) {
      throw new Panic('M3023', `入口文件 ${this.entry.file} 缺少 main 函数`);
    }
    const mainFn = bc.functions[bc.mainFnIdx];
    const args = [];
    if (mainFn.nParams >= 1) args.push(V.vec(argv.map(a => V.str(a))));
    if (mainFn.nParams > 1) {
      // v0.82(ADR-008):消息随 main 合法带参形态翻转,与 interp.js runMain 逐字一致。
      throw new Panic('M3023', 'main 最多接受一个参数:args: Vec[Untrusted[str]]');
    }
    const retV = this.callCompiled(bc.mainFnIdx, args, mainFn.entry?.decl?.span ?? null, false);
    // 挂起:main 帧已暂停,返回码尚未产生(不是 0,也不是错误)——单列 paused。
    // v1.21(plan §17.1.5 H1 / §17.5 #1):挂起态必须**跨 runMain 返回存活** ——
    // 帧/操作数栈/深度/调用栈/授权栈全部原样保留(暂停返回路径在展开之前),
    // 宿主拿到的是**可恢复的活实例**。reason 让驱动分流宿主挂起与探针暂停。
    if (this.paused) return { value: PROBE_PAUSE, exitCode: 0, paused: true, reason: this.pauseReason };
    // v1.23(plan §19.3 R6 / §19.5):main 正常返回后仍有宿主句柄 = 宿主调用已发出、结果
    // 被丢弃。判定在**非 paused 返回路径**上;句柄在值被消费时已从表里删除,所以正常
    // await 过的请求不会误报。resumeDriver 的正常完成路径同口径(见那里)。
    this.checkAbandonedHostFutures();
    let code = 0;
    const sig = this.check.entry.items.get('main')?.sig;
    // v1.20.0(R1 运行时擦除,与 tree runMain 逐字同口径):async fn main 的 sig.ret 是
    // Future[i64],运行时值仍是 i64 —— 退出码按**载荷**类型判定(否则 async main 的
    // 返回值被静默吞成 0)。非 async main 的 sig.ret 不是 future ⇒ 既有程序零影响。
    const retTy = sig?.ret?.k === 'future' ? sig.ret.el : sig?.ret;
    if (retTy?.k === 'int' && retV?.t === 'int') {
      code = Number((BigInt(retV.v) % 256n + 256n) % 256n);
    }
    return { value: retV, exitCode: code };
  }

  // ── 暂停点 spike(ADR-027 §7.6.1):恢复入口 ──────────────────────────────
  // 只做一件事:清挂起标志,重新进入 execLoop。它信任 frames/valueStack 原封不动
  // (挂起路径没弹帧、没弹授权栈、没退深度)。
  //
  // **承诺面 = 单层 driver**(main 起始的**连续字节码调用链**,ADR-028 §3.1)。暂停时
  // driver 的 baseFrame 记在 this.driverBase(§5 R4),恢复用它续跑,弹帧/leaveFrame
  // (含授权还原)由 RET/QMARK 正常完成;恢复期 panic 由 unwindTo(base) 一次性展开后
  // 如实上报(§5 R3,与 callCompiled 同一条展开路径)。
  //
  // **不在承诺面 = 嵌套 driver**:wasm 编组失败回落、内建 HOF 回调、tree 方法体回调
  // 等路径会在一个 execLoop 内部再同步调用 callCompiled → 第二个 driver。暂停落在这里
  // 时单标量 driverBase 已被内层覆盖,恢复会把内层返回值当 main 的返回值(静默错值)。
  // 这是 §3.3 **B1/B3 禁区**:v1 选择**检测并拒绝**(pausedDriverDepth > 1 → nested
  // 错误),不伪装成可恢复。
  resumePause() {
    return this.resumeDriver(null, false, false);
  }

  // ── v1.21 宿主 Future 桥:恢复 + **值注入**(plan §17 / ADR-030 §5.1)────────────
  // 与 resumePause 共用同一份续跑主体(resumeDriver)——**不复制第二份实现**
  // (ADR-028 §5 R9「双路径分裂」明确禁止)。差别两处:
  //   ① resumeWith 在续跑前把宿主解析值归一后**注入操作数栈**(AWAIT 已 pop 句柄,
  //      栈深正好回到"该推一个值");
  //   ② 恢复期 panic **必须上抛**(ADR-030 §6.5:引擎抛、驱动不捕获不改写)——探针面
  //      resumePause 的"吞进 error 字段"是 §16.4 的统计口径,不能套到宿主桥
  //      (套上去 M4020/M4022 会变成静默 exit 0)。
  //
  // v1.23(plan §19.3 R2 / §19.5):**恢复协议按 reqId 注入**。多挂起点下"往挂起帧推
  // 一个值"不再充分——注入的值属于某一个**具体请求**,推错栈位就是静默错值。因此:
  //   · 第二参 reqId 必填,且必须 === 当前 pauseReason.reqId;否则 M4001 内部错误
  //     (驱动与解释器不一致 = 驱动 bug,必须响,不能静默错值);
  //   · **不兼容旧单参调用**(内部调用方只有驱动 bin/ming.js,随 §19.6 W1-B 一并改)。
  resumeWith(value, reqId) {
    if (this.paused) {
      const want = this.pauseReason?.reqId;
      if (reqId === undefined || reqId !== want) {
        throw new Panic('M4001',
          '内部错误:恢复的请求不是当前被等待的那个(驱动与解释器不一致)',
          this.pauseReason?.span ?? null);
      }
    }
    return this.resumeDriver(value, true, true, reqId);
  }

  // v1.23.1(独立审查 MINOR-3):原 `pendingPromises()` 已**删除** —— 它是死代码:
  // 驱动要的是「(reqId, promise) 成对」(race 赢了要按 id 落盘),只给 promise 数组不够,
  // 所以驱动一直自建 `[...hostPendings.entries()].filter(state === `pending`)`;
  // 测试与 bin 均无调用。保留两份「同一事实的两个实现」只会漂移,故删。
  // (ADR-032 与 capabilities 的相应描述已同步删除。)

  // 宿主 promise reject:驱动(bin/ming.js driveHostLoop)按 ADR-030 §6.3 的同一模板
  // 自行发 M4022(它手上有端口名与 reason.span/stack)。引擎侧不复制第二份消息 ——
  // 双路径会让两个 M4022 的文本漂移(ADR-028 §5 R9)。

  resumeDriver(injected, hasInjection, rethrow = false, reqId = null) {
    if (!this.paused) return { value: undefined, exitCode: 0, paused: false, resumed: false };
    // X7:嵌套 driver 内暂停 = B1/B3 禁区。不尝试静默恢复,也不吞状态——frames/depth
    // 原样保留供诊断,this.paused 保持 true。
    // v1.21:探针面(resumePause)按原口径返回 nested 标记;宿主桥(resumeWith)必须
    // **具名失败**——返回 nested 会让驱动看到 `paused:true` 但 reason 为空 → 循环退出 →
    // 静默 exit 0(fail-open)。宿主桥的嵌套暂停用 M4001 fail-closed 收口。
    if (this.pausedDriverDepth > 1) {
      if (rethrow) {
        // v1.26.0(ADR-033 §7.1 细节 2):文本改为引 `interp.js` 的 `M4024_MSG`(单一来源)——
        // tree 的 dispatchDepth 守卫与 driveTreeGen 也发同一条,三处各写一份 = 措辞漂移。
        // 字面量与改前**逐字相同**(`M4024_MSG` 即由本条抽出)。
        throw new Panic('M4024', M4024_MSG, this.pauseReason?.span ?? null);
      }
      return {
        value: undefined, exitCode: 0, paused: true, resumed: false, nested: true,
        error: new Error('嵌套 driver 内暂停:属 ADR-028 §3.3 B3 禁区'),
      };
    }
    // X2:恢复期 panic 的展开基准 = 暂停 driver 的**入口快照**(pausedDriverEntry;
    // 与 callCompiled 的 base 同源 = frames 取 this.driverBase、depth/callStack/
    // 三个 Saved 长度/三个活指针/scopeBase 取 driver 入口时的值)。
    // **fail-closed**:暂停只可能发生在 execLoopCore 内,彼时 driverEntryStack 必非空
    // (callCompiled / resumePause 续跑均已压入入口快照),所以快照缺失 = 内部不变量
    // 被破坏。此时**不得**按"当前值"构造 base——暂停态本身含 N 帧的 depth/callStack/
    // 授权栈,拿当前值截断等于不展开(§5 R3 的展开目标必须是 driver 真正入口)。
    if (!this.pausedDriverEntry) {
      this.paused = false;
      throw new Panic('M4001', '内部错误:恢复时缺少 driver 入口快照');
    }
    const base = this.pausedDriverEntry;
    // 值注入(§5.1 步骤 1–4):两层归一 → 推栈。顺序在 resumeDriver 内固定,不变量:
    // 注入完成后栈深 = 挂起时栈深 + 1(AWAIT 挂起前已 pop 句柄)。
    // v1.23(plan §19.3 R2):注入按 **reqId** 定位句柄(不再是"那个唯一的未决句柄");
    // 且注入 = 该请求的值被消费 → 句柄从 hostPendings 删除(见 injectHostValue)。
    if (hasInjection) {
      const v = this.injectHostValue(injected, reqId);
      this.valueStack.push(v);
    }
    this.paused = false;
    let ret;
    // 与 callCompiled 同款:续跑期也有 driver 入口快照(二次暂停时 pausedDriverEntry
    // 仍指向它),panic 时 unwindTo 走同一份实现。
    this.driverEntryStack.push(base);
    try {
      ret = this.execLoop(this.driverBase);
    } catch (e) {
      // 恢复期 panic:先 unwindTo(base) 把状态展开干净,再如实上报异常。
      // 两条消费面的口径不同(同一份实现,不是双路径):
      //   · resumePause(探针面,ADR-027 §7.6.1):吞进 error 字段,让探针按帧深分组统计;
      //   · resumeWith(宿主桥,ADR-030 §6.5):**上抛**——引擎抛、驱动不捕获不改写,
      //     否则 M4020/M4022 会变成静默 exit 0(实测过的假绿形态)。
      this.unwindTo(base, e);
      if (rethrow) throw e;
      return { value: undefined, exitCode: 0, paused: false, resumed: false, error: e };
    } finally {
      this.driverEntryStack.pop();
    }
    if (this.paused) return { value: PROBE_PAUSE, exitCode: 0, paused: true, resumed: false, reason: this.pauseReason };
    // v1.23(plan §19.3 R6 / §19.5):本路径同样是**main 的正常返回**(挂起经 resumeWith
    // 续跑后 main 回到调用方)——抛弃判定与 runMain 同口径,不能只查 runMain 那条腿:
    // `let f = port(); let x = await g(); return 0;` 正是经本路径结束的(漏查 = 静默丢失)。
    this.checkAbandonedHostFutures();
    let code = 0;
    const sig = this.check.entry.items.get('main')?.sig;
    const retTy = sig?.ret?.k === 'future' ? sig.ret.el : sig?.ret; // v1.20.0(R1):载荷类型
    if (retTy?.k === 'int' && ret?.t === 'int') {
      code = Number((BigInt(ret.v) % 256n + 256n) % 256n);
    }
    return { value: ret, exitCode: code, paused: false, resumed: true };
  }

  // ── v1.21 宿主分派(plan §17.2 / ADR-030 §5.6 / §6.3 / §6.4)──────────────────
  // 一次 host fn 调用 = 一次宿主函数调用(**恰好一次**,§17.5 #4 的计数判据锚在这里)。
  // 三个失败面都在**派发之前或之内** fail-closed,不把 undefined 当值推栈(plan H3)。
  hostDispatch(name, argVals, span, hr) {
    // ① 在飞上限(plan §19.3 R5,原 M4023 单挂起点限制已退役):**派发之前**判定。
    //    超限时宿主不得收到第 N+1 个请求 —— 否则宿主已执行、语言层丢弃结果 = 副作用
    //    泄漏且无法撤销(与 v1.21 M4023 同一纪律)。上限可注入;消息里的数字用生效值:
    //    "第 <size+1> 个 future" 即本次被拒调用。
    //    v1.25.1(plan §22.3 P1-5):判定体与消息**下沉**到基类 hostPendingLimit(单一事实来源,
    //    tree 的挂起点将用同一份);这里的调用位置不变 = 仍是**派发之前**。
    this.hostPendingLimit(name, span);
    // ② 端口查找**在调用点**(plan §17.2 R6:装载在驱动、查找在调用点——否则 M4019
    //    没有 span 与 Ming 调用栈,与有 span 的 M4022 诊断质量不一致)。
    // W3(审查):**必须用 own property 判定** —— 直接下标会沿原型链命中
    // Object.prototype.toString/constructor 等,把"宿主没提供这个端口"变成
    // "调到了 JS 内置方法"并接受其返回值 = 信任边界 fail-open(§6.3 的 M4019 判据失效)。
    // 与驱动侧 bin/ming.js 的 hasOwnProperty 口径对齐。
    const fn = (this.hostPorts && Object.prototype.hasOwnProperty.call(this.hostPorts, name))
      ? this.hostPorts[name] : undefined;
    if (typeof fn !== 'function') {
      throw new Panic('M4019',
        `宿主未提供端口 ${name}:--host 模块未导出该函数(宿主端口必须在宿主侧实现)`, span);
    }
    // ③ 出向编组(§6.4:整型通道原样 / f64·bool·str 零转换 / Json 深拷贝)
    const args = argVals.map((v) => hostArgToJs(v));
    let r;
    try {
      r = fn(args);
    } catch (e) {
      // 宿主同步抛错 = 违约(§6.3 throw 行)
      throw new Panic('M4022',
        `宿主端口 ${name} 违反宿主协议:throw ${e?.message ?? String(e)}(宿主实现必须在 --host 模块内按协议返回值)`, span);
    }
    const reqId = ++this.hostReqSeq;
    // ④ 就绪判定(§6.2):thenable 与否。**不**内省 Promise 的已决状态(不可移植,
    //    会同时破零依赖与确定性);`Promise.resolve(x)` 与直接返回 x 输出逐字一致,
    //    差异只有多一次挂起/恢复。
    // v1.22.1(独立审查 MINOR-6):读 `.then` 可能抛(畸形宿主的 getter) → 宿主违约 M4022。
    // 与 tree 腿(callHostPortTree 同款)同码同文:否则两引擎在该形态上分歧(一处内部错误、一处 M4022)。
    let isThenable = false;
    try {
      isThenable = r !== null && typeof r === 'object' && typeof r.then === 'function';
    } catch (err) {
      throw new Panic('M4022',
        `宿主端口 ${name} 违反宿主协议:读取 .then 时抛出 ${err?.message ?? String(err)}(宿主实现必须在 --host 模块内按协议返回值)`, span);
    }
    if (isThenable) {
      // v1.25.1(plan §22.3 P1-5):句柄构造 + 入表下沉到基类(VM 与 tree 共用一份字段序)。
      // reqId 仍在**此处**领取(上一行,派发后、thenable 判定前)—— 领号位是 §5.3 的顺序判据,
      // 不随下沉移动;hostReservePending 只负责入表,故 reqId 显式传入。
      // v1.26.1(独立审查 MAJOR-1):kind/spec 的默认值**不在本调用点算** —— `hr` 原样传入,
      // 默认只在基类内部取一份(否则同一机制出现两套约定,漏传 spec = 静默丢窄型归一)。
      return this.hostReservePending(name, args, r, span, reqId, hr);
    }
    return this.hostReadyValue(r, name, span, hr);
  }

  // 就绪值 / 抛弃判定 / 在飞上限:已下沉基类 `Interp`(plan §22.3 P1-3/P1-4/P1-5,见
  // src/interp.js 的 hostReadyValue / hostPendingLimit / hostReservePending /
  // checkAbandonedHostFutures)。VM 侧调用点一行不变(继承解析到基类实现),不再重复定义。

  // 注入(§5.1 步骤 1–4):把宿主解析值落成 Ming 值并清未决态。
  // v1.23(plan §19.3 R2 / §19.5):按 **reqId** 定位句柄;注入 = 该请求的值被消费 →
  // 从 hostPendings **删除**(否则正常 await 过的句柄留在表里 → main 返回时假 M4026)。
  injectHostValue(value, reqId) {
    const h = reqId === null ? undefined : this.hostPendings.get(reqId);
    if (!h) throw new Panic('M4001', '内部错误:恢复注入时缺少未决宿主句柄');
    // ① 表示归一(JS number/BigInt → V.int)② 窄型归一(越界 → M4002,span = await 表达式)
    const v = this.hostReadyValue(value, h.name, h.span, { kind: h.kind, spec: h.spec });
    // 同一句柄二次 await:记下已决值(不再挂起、不再注入 —— 注入口只服务第一次)
    h.state = `value`;
    h.value = v;
    h.valueIsMing = true; // 引擎已归一:后续 await 直取不再二次编组
    this.hostPendings.delete(reqId);
    this.pauseReason = null;
    this.pendingPromise = null;
    return v;
  }

  // v1.23.1(自审):被 await 的句柄已是 `error` 态(宿主 Promise reject)→ **由引擎**按
  // 统一模板发 M4022。驱动不拼这份文本(双路径必漂移,ADR-028 §5 R9),它只调本方法让它抛。
  // 与 AWAIT 的 `error` 分支共用 hostRejectMessage —— 消息模板单一来源。
  raiseHostReject(reqId) {
    const h = this.hostPendings.get(reqId);
    const span = h?.span ?? this.pauseReason?.span ?? null;
    const name = h?.name ?? this.pauseReason?.fn ?? `?`;
    const err = h?.error ?? null;
    // 诊断面与 v1.21 驱动侧 M4022 同级:span = await 表达式,Ming 调用栈取挂起时快照
    // (pauseReason.stack)。本方法在 execLoop 之外抛出,unwindTo 不会代填 stack —— 不显式
    // 拷一份就是"M4022 无 Ming 调用栈"(ADR-030 §6.3 要求两码诊断质量一致)。
    const stack = Array.isArray(this.pauseReason?.stack) ? this.pauseReason.stack.slice() : [];
    if (h) this.hostPendings.delete(reqId);
    this.pauseReason = null;
    this.pendingPromise = null;
    const p = new Panic('M4022', hostRejectMessage(name, err), span);
    p.stack = stack;
    throw p;
  }

  // v1.23(plan §19.5 驱动侧协议):驱动对 Promise.race 的赢家**只标记、不注入**——
  // `winner.state = `value`; winner.value = <Promise 解析值>`。注入必须发生在"该 reqId
  // 正被 await"的时刻(否则会推到错误的栈位)。所以被缓存的值是**宿主原值**;等它
  // 真被 await 时,这里按与注入口**同一套**两层归一收口(① V.int ② normBindValue,
  // 顺序不变 —— 顺序是判据),再用 valueIsMing 记住已归一,二次 await 直取。
  settledHostValue(h) {
    if (h.valueIsMing) return h.value;
    const v = this.hostReadyValue(h.value, h.name, h.span, { kind: h.kind, spec: h.spec });
    h.value = v;
    h.valueIsMing = true;
    return v;
  }

  // v1.25.1(plan §22.3 P1-4):checkAbandonedHostFutures 已下沉基类 —— 本类不再定义;
  // 两条 main 返回路径(vm.js 的 runMain 与 resumeWith 收口)仍调 `this.checkAbandonedHostFutures()`,
  // 继承解析到 src/interp.js 的同一实现(M4026 措辞单一事实来源)。

  // 挂起记录(单一实现:探针暂停与宿主挂起共用,ADR-028 §5 R4/X2 的四件簿记)。
  suspendHere(baseFrame) {
    this.paused = true;
    this.driverBase = baseFrame;   // R4:恢复侧据此续跑
    // X7:记录暂停时 driver 栈深(含当前 driver)——1 = 单层(承诺面,可恢复);
    // >1 = 嵌套(§3.3 B1/B3 禁区,resumePause 拒绝恢复)。
    this.pausedDriverDepth = this.driverBaseStack.length;
    // X2:记录暂停 driver 的入口展开基准(栈顶 = 本 driver 的 callCompiled 入口
    // 快照,或 resumePause 续跑时压入的同款快照)。
    this.pausedDriverEntry = this.driverEntryStack[this.driverEntryStack.length - 1] ?? null;
  }

  runTests(filter = null) {
    if (this.tree) return super.runTests(filter);
    const results = [];
    const tests = [...this.entry.items.entries()].filter(([n, e]) => e.kind === 'test');
    for (const [name, entry] of tests) {
      const testName = name.slice(5);
      if (filter && !testName.includes(filter)) continue;
      // v0.60(#54 一半):资源门禁旗标透传到测试子实例——此前只传 maxSteps,
      // `ming test --max-alloc/--max-ms/--no-wasm` 对 test 块不生效。
      const sub = new VMInterp(this.check, { out: this.out, errOut: this.errOut, capture: true, stdin: this.stdin, noWasm: this.noWasm, maxSteps: this.maxSteps, maxAlloc: this.maxAlloc, maxMs: this.maxMs, hostPorts: this.hostPorts, maxHostSuspends: this.maxHostSuspends });
      const r = { name: testName, ok: false, output: '', error: null, span: entry.decl.span };
      try {
        const idx = sub.compiled.fnIndexOfGet ? sub.compiled.fnIndexOfGet(entry) : sub.indexOfEntry(entry);
        if (idx === undefined || idx < 0) throw new Panic('M4001', `内部错误:测试函数未编译 ${testName}`);
        // #61(v0.71 任务 4):callSpan 传测试块声明位置——与基类 Interp.runTests 同款接线
        // (#54 先例:双路径漏一条即门禁口径漂移);此前传 null,失败栈行
        // 显示 `at test <名> (undefined:undefined:undefined)`。只影响失败栈行位置。
        sub.callCompiled(idx, [], entry.decl.span ?? null, false);
        r.ok = true;
      } catch (e) {
        if (e instanceof Panic) {
          r.error = `${e.code}[${e.message}]` + (e.stack.length ? '\n' + e.stack.map(f => `  at ${f.name} (${f.span?.file}:${f.span?.line}:${f.span?.col})`).join('\n') : '');
          r.span = e.span ?? entry.decl.span;
        } else { r.error = String(e?.message ?? e); }
      }
      r.output = sub.flushCaptured();
      results.push(r);
    }
    return results;
  }

  // checker entry → 编译函数下标
  indexOfEntry(entry) {
    // 编译时以 entry 对象为键;compiled 里保存映射
    return this.compiled.entryFnIdx?.get(entry) ?? -1;
  }

  // ---------- 字节码执行 ----------

  // 调用编译函数:返回返回值;参数按值语义深拷贝(noCopySelf 时首参除外)
  // ---------- v0.32 wasm 线性内存助手 ----------
  ensureWasmMem(need) {
    const cur = this.wasmMemory.buffer.byteLength;
    if (need > cur) this.wasmMemory.grow(Math.ceil((need - cur) / 65536));
  }

  // bump 分配(8 字节对齐);配额计入 maxAlloc
  // v0.60(#51)计费原则(plan §4.4.4 任务 2 口径):值创建 + 外部输入边界计费;
  // 派生值(deepCopy、json.parse、re.*、wasm 参数搬运)不重复计费——
  // 参数搬运只是既有值的派生拷贝,tree/VM 均不计费,wasm 侧同口径。
  // charge=false 供派生拷贝调用(ming_copy_vec v0.63 审查 M1 已改;ming_grow 仍
  // charge=true,其字节口径与 tree/VM 不计费的差异为已登记 latent——plan §5.1)。
  mingAllocRaw(n, charge = true) {
    const top = (this.wasmParamTop + 7) & ~7;
    if (charge) this.chargeAllocBytes(n, null);
    this.ensureWasmMem(top + n);
    this.wasmParamTop = top + n;
    return top;
  }

  // Vec[i64]/Vec[f64] 实参 → 线性内存 [len][cap][elems](值语义:总是拷贝)
  // v0.59(P1 宿主补丁):调用方传的是 pt.el.k('int'/'float'),此前这里只认 'f64'
  // → f64 元素落入 BigInt(1.5) 分支抛 RangeError。统一按 'float' 识别(兼容 'f64')。
  // v0.60(#51):搬运不计费(charge=false)——派生拷贝与 tree/VM 口径对齐,
  // 此前实参搬运计入 maxAlloc 导致 wasm 路径多出 16+8n 字节(如 [1,2,3] 多 40)。
  wasmWriteVecNum(v, kind) {
    const a = v.a ?? [];
    const bytes = 16 + a.length * 8;
    const ptr = this.mingAllocRaw(bytes, false);
    this.ensureWasmMem(ptr + bytes);
    const dv = new DataView(this.wasmMemory.buffer);
    dv.setBigInt64(ptr, BigInt(a.length), true);
    dv.setBigInt64(ptr + 8, BigInt(a.length), true);
    for (let i = 0; i < a.length; i++) {
      if (kind === 'float' || kind === 'f64') dv.setFloat64(ptr + 16 + 8 * i, Number(a[i].v), true);
      else dv.setBigInt64(ptr + 16 + 8 * i, BigInt(a[i].v), true);
    }
    return ptr;
  }

  // ── 帧进出场(ADR-028 §3.1;第 3b 步起含授权栈「数据配对」§5 R5)──────────
  // 250 层判定(§5 R8)搬入本方法、必须**在 push 之前**,判据是 `this.frames.length`
  // (**不是 `this.depth`** —— depth 含 callCompiled wasm 快路径的 depth++,用 depth
  // 会让纯 wasm 递归误报)。字节码路径的判定在本方法(push 之前);`callCompiled` 入口
  // 保留同一判定,专覆盖 wasm 快路径(它在 enterFrame 之前 return)。两处判据/消息/span
  // 相同,先到者抛即终止,故不双报。
  enterFrame(fn, args, span, noCopySelf, captures, fnSpecs) {
    if (this.frames.length > 250) {
      throw new Panic('M4005', `调用栈过深(>250 层递归);如需更深递归请改写为循环`, span);
    }
    // v1.20.0(plan §16.1.3 / ADR-029 §5.3,R2):M4018 协程上限——判据 = 活跃 async 帧数
    // > 64,检查点 = async 帧入口(push 之前,与上方 250 层递归判定同一位置纪律:先增后比)。
    // 65 < 250 ⇒ 同一递归形态下 M4018 必先于 M4005 触发,两者不互相遮蔽。
    // 计数随**帧对象**记 asyncFrame,由 leaveFrame 递减(RET/QMARK 两条弹帧路径同源);
    // panic 展开由 unwindTo 从 base 一次性复位(base.asyncFrames,见 unwindBase)。
    // 抛出处撤回本次自增,不留残值。
    const asyncFrame = isAsyncFn(fn);
    if (asyncFrame) {
      this.asyncFrames++;
      if (this.asyncFrames > ASYNC_FRAME_LIMIT) {
        this.asyncFrames--;
        throw new Panic('M4018', M4018_MSG, span);
      }
    }
    const pspecs = fnSpecs?.params ?? [];
    const locals = new Array(fn.nLocals);
    for (let i = 0; i < fn.nParams; i++) {
      let a;
      if (noCopySelf && i === 0) a = args[i];
      else {
        // 叶子值（不可变）深拷贝恒等；免逐参函数调用（MING_STATS 开启时仍走 deepCopy 计数）。
        const av = args[i], at = av && av.t;
        a = (!DEEP_COPY_STATS && (at === 'int' || at === 'float' || at === 'bool' || at === 'str' || at === 'unit' || at === 'range' || at === 'json' || at === 'handle' || at === 'fnref' || at === 'hostfuture'))
          ? av : deepCopy(av);
      }
      if (pspecs[i]) a = normBindValue(a, pspecs[i], span);
      locals[i] = a;
    }
    // ADR-021(P1 6.2)+ ADR-028 §5 R5:字节码帧授权集入栈/出栈——与 tree callUser 同口径
    //(被调方声明的 fs 参数集;fn.entry 来自 checker,源码模式带 decl.effects;AOT wire
    // 形态降级见 fsAuthOfSigEffects)。wasm 快路径在 callCompiled 内**先于**本方法返回,
    // 不受影响。
    // 本地函数(fn.local)的编译 entry 只存最小 decl(无 effects)——先查 AST 副表
    //(collectLocalAuthTable,与 tree callLocalFn 的 decl.effects 同源;v1.11 起值 =
    // {fs?, net?, exec?} 分域三值)。B2 修复(v1.9.0 复核):查表 miss 且 entry 名单里
    // 声明了该效果时,绝不能回落 *FrameAuth——本地函数 sig 只有效果名名单(effectParams
    // 不进编译产物),*AuthOfSig 会把名单里的名字误读为裸效果 = 无界(null)→ 透明继承
    // 调用方更宽授权(fail-open)。改 fail-closed:空集 = 全拒,与副表"同名歧义置空集"
    // 守卫同口径(具名,见 frameAuth)。副表 miss 且未声明该效果的本地函数(透明继承,
    // 既有语义)与一切非本地函数路径不变。
    // 分域分支序(fs 域逐字保留 v1.9/v1.10 口径;net/exec 域同构无 artifact 字段——
    // 产物 wire 的本地函数 net/exec 授权 = 登记缺口,compiler/artifact 归静态面 agent
    // 与 wire 收口批,源码模式副表恒命中不受影响)。
    const auth = this.frameAuth(fn);
    this.depth++;
    this.callStack.push({ name: fn.name, span });
    // §5 R5「数据配对」:把「推了哪些域 + 各域 prev 活指针」记在**帧对象**上,
    // leaveFrame 按记录还原——配对由数据保证,不再靠同一函数的局部变量。
    // 值 undefined = 该域透明继承调用方(不推);空集 [] = 全拒(fail-closed,照推)。
    let authPushed = null;
    if (auth.fs !== undefined) {
      authPushed = {};
      authPushed.fs = { prev: this.fsAuth };
      this.fsAuthSaved.push(this.fsAuth);
      this.fsAuth = auth.fs;
    }
    if (auth.net !== undefined) {
      if (!authPushed) authPushed = {};
      authPushed.net = { prev: this.netAuth };
      this.netAuthSaved.push(this.netAuth);
      this.netAuth = auth.net;
    }
    if (auth.exec !== undefined) {
      if (!authPushed) authPushed = {};
      authPushed.exec = { prev: this.execAuth };
      this.execAuthSaved.push(this.execAuth);
      this.execAuth = auth.exec;
    }
    // v0.44 修复:帧记录操作数栈基址——RET/? 提前返回时截断本帧残留
    //(match 降级的 DUP/SWAP/POP 清栈会被 return 跳过)
    // ADR-028 §3.2:返回边界归一所需的两个量**存在帧上**——RET/QMARK 在帧弹出处做归一,
    // 那里拿不到 callCompiled 的局部变量。callSpan 必须是**调用点** span(与搬移前
    // callCompiled 的 `span` 实参同源),否则 M4002 的报错位置会漂移(v97.3 锁 3:19)。
    this.frames.push({
      fn, ip: 0, locals, captures, stackBase: this.valueStack.length,
      retSpec: fnSpecs?.ret ?? null, callSpan: span, authPushed,
      // v1.20.0(R2):async 帧标记——leaveFrame 据此递减 this.asyncFrames(数据配对,
      // 与 authPushed 同款;不从栈顶推断)
      asyncFrame,
    });
  }

  // 与 enterFrame 配对:退深度 + 弹调用栈 + **按帧内记录**弹 *AuthSaved 并还原活指针。
  // frame 必须由调用方传入——RET/QMARK 先 `frames.pop()` 再调本方法,不能从栈顶推断。
  leaveFrame(frame) {
    this.depth--;
    // v1.20.0(R2):退出路径① RET / ② QMARK(蹦床化的两条弹帧同源)——async 帧计数递减。
    // 必须在 authPushed 早退**之前**,否则无授权记录的帧会漏减(计数永久泄漏)。
    if (frame?.asyncFrame) this.asyncFrames--;
    this.callStack.pop();
    const pushed = frame?.authPushed;
    if (!pushed) return;
    if (pushed.fs) { this.fsAuthSaved.pop(); this.fsAuth = pushed.fs.prev; }
    if (pushed.net) { this.netAuthSaved.pop(); this.netAuth = pushed.net.prev; }
    if (pushed.exec) { this.execAuthSaved.pop(); this.execAuth = pushed.exec.prev; }
  }

  // ── 逐帧授权集计算(从 callCompiled 抽出,ADR-028 §5 R5 的前置步骤)──────────
  // 纯提取,零行为变化。返回 { fs, net, exec }:值 undefined = 该域**不推栈**
  //(透明继承调用方授权);空集 [] = 全拒(fail-closed)。
  // 分域口径的全部理由(本地函数副表优先 / artifact wire 字段 / fail-closed 守卫)
  // 见 enterFrame 内的授权栈注(ADR-028 §5 R5 后仅 enterFrame 调用本方法)。
  frameAuth(fn) {
    const cached = this.fnAuthCache.get(fn);
    if (cached !== undefined) return cached;
    const fsLocalKey = fn.local ? fn.modFile + '\u0000' + fn.name : null;
    const localEntry = (fn.local && this.localAuth && this.localAuth.has(fsLocalKey))
      ? this.localAuth.get(fsLocalKey) : undefined;
    let fsAuth;
    if (fn.local && localEntry !== undefined && localEntry.fs !== undefined) {
      fsAuth = localEntry.fs;
    } else if (fn.local && fn.fsAuth !== undefined) {
      // v1.9.x batch 2(ADR-021 §5 wire 收口):产物函数记录携带 fsAuth(编译器
      // compileLocalFn 经 fsFrameAuth({decl}) 提取,artifact 序列化/还原同字段)——
      // null = 裸 fs(无界)/string[] = 参数化模式集。源码模式副表(上一分支)优先命中
      //(同名歧义 fail-closed 守卫在其内),本分支仅副表 miss 时可达 = 产物模式(无 AST,
      // 副表恒空)或副表漏采形态;值与副表同源提取,双模式一致。旧产物缺字段 → 落入
      // 下方 fail-closed/透明继承分支(既有语义不变)。
      fsAuth = fn.fsAuth;
    } else if (fn.local && localEntryDeclaresEffect(fn.entry, 'fs')) {
      fsAuth = [];
    } else {
      fsAuth = fsFrameAuth(fn.entry);
    }
    // v1.11.0(ADR-022 batch 3):net/exec 域 wire 分支同 fsAuth 形态(三态同源,
    // 编译器记录级 netAuth/execAuth;缺失 = 旧产物,落既有分支)。
    let netAuthWire;
    if (fn.local && fn.netAuth !== undefined) netAuthWire = fn.netAuth;
    let execAuthWire;
    if (fn.local && fn.execAuth !== undefined) execAuthWire = fn.execAuth;
    let netAuth;
    if (fn.local && localEntry !== undefined && localEntry.net !== undefined) {
      netAuth = localEntry.net;
    } else if (fn.local && netAuthWire !== undefined) {
      netAuth = netAuthWire;
    } else if (fn.local && localEntryDeclaresEffect(fn.entry, 'net')) {
      netAuth = [];
    } else {
      netAuth = netFrameAuth(fn.entry);
    }
    let execAuth;
    if (fn.local && localEntry !== undefined && localEntry.exec !== undefined) {
      execAuth = localEntry.exec;
    } else if (fn.local && execAuthWire !== undefined) {
      execAuth = execAuthWire;
    } else if (fn.local && localEntryDeclaresEffect(fn.entry, 'exec')) {
      execAuth = [];
    } else {
      execAuth = execFrameAuth(fn.entry);
    }
    const auth = { fs: fsAuth, net: netAuth, exec: execAuth };
    this.fnAuthCache.set(fn, auth);
    return auth;
  }

  // ── 异常展开(ADR-028 §5 R3;X2 将 callCompiled 的快照与五步展开抽出)──────────
  // unwindBase:构造 driver 入口的**簿记快照**。frames 由调用方给(入口帧深),其余取
  // 当前值。正常路径由 callCompiled 在 enterFrame 之前以 frames.length 构造;恢复路径
  // resumePause 直接用暂停 driver 的入口快照(pausedDriverEntry,与正常路径同源)。
  // 恢复路径**不回退到本方法**:快照缺失即内部不变量破坏,resumePause 以 M4001
  // fail-closed 具名报错(按当前值构造 = 不展开暂停态含的 N 帧,旧语义)。
  unwindBase(frames) {
    return {
      frames,
      depth: this.depth,
      callStack: this.callStack.length,
      fsSaved: this.fsAuthSaved.length,
      netSaved: this.netAuthSaved.length,
      execSaved: this.execAuthSaved.length,
      fsAuth: this.fsAuth,
      netAuth: this.netAuth,
      execAuth: this.execAuth,
      scopeBase: this.syncScopeStack?.length ?? 0,
      // v1.20.0(plan §16.4.1 C2 / ADR-029 §5.3,R2):活跃 async 帧计数也进展开快照(第 12
      // 字段)。不进则一次 panic 展开后计数永久泄漏 → 后续程序被**假 M4018** 打死
      //(fail-closed 变 fail-spurious)。
      asyncFrames: this.asyncFrames,
      // v1.21(plan R9 / ADR-030 §5.4):挂起态是一种**合法状态**,不是错误状态 ——
      // 恢复期 panic 的展开基准必须把宿主簿记一起回滚(未决句柄表/挂起原因/待 await 的
      // promise),否则展开后 hostPendings 泄漏 → 后续每次宿主调用都撞假的 M4025/M4026。
      // v1.23(plan §19.3 R1):**复制**一张表 —— 快照是 driver 入口状态,后续执行路径
      // 会 add/delete 原表;存引用等于快照跟着变(展开回滚不到入口)。
      // hostSuspendCount **不**回滚:它是累计量(H2 量纲),回滚等于放宽活锁护栏。
      hostPendings: this.hostPendings.size ? new Map(this.hostPendings) : EMPTY_HOST_PENDINGS,
      pauseReason: this.pauseReason,
      pendingPromise: this.pendingPromise,
    };
  }

  // unwindTo:一次性展开到 base。顺序不可交换:
  //  ① panic 调用栈必须在截断**之前**快照,否则吃掉整条 Ming 层调用链(v0.30 口径:
  //     与树引擎一致,最老在前);
  //  ② 帧 / 深度 / 调用栈截断到 driver 入口(一个 driver 承载 N 帧,逐帧 leaveFrame
  //     不可达);
  //  ③ 授权栈保存栈截断 + **活指针**还原(只截保存栈 = 静默 fail-open 安全回归);
  //  ④ 异常展开:drain 本 driver(及更深)未退出的 scoped 块,吞掉子任务错误。
  // callCompiled(正常路径 panic)与 resumePause(恢复期 panic,X2)共用本方法——
  // **不得各写一份**(双路径分裂,ADR §5 R9)。
  unwindTo(base, e) {
    if (e instanceof Panic && !e.stack.length) {
      e.stack = this.callStack.slice();
    }
    // ② 帧 / 深度 / 调用栈截断到 driver 入口
    this.frames.length = base.frames;
    this.depth = base.depth;
    this.callStack.length = base.callStack;
    // ③ 授权栈保存栈截断 + 活指针还原
    this.fsAuthSaved.length = base.fsSaved;
    this.netAuthSaved.length = base.netSaved;
    this.execAuthSaved.length = base.execSaved;
    this.fsAuth = base.fsAuth;
    this.netAuth = base.netAuth;
    this.execAuth = base.execAuth;
    // v1.20.0(R2 / ADR-029 §5.3):退出路径③ panic 展开 / 蹦床化整体弹帧——async 帧计数
    // 复位到 driver 入口快照(与 frames/depth/callStack 同一份 base 语义)。
    this.asyncFrames = base.asyncFrames;
    // v1.21(plan R9 / ADR-030 §5.4):宿主簿记随展开复位(见 unwindBase 注)。
    // v1.23(plan §19.3 R1):整表替换(再从入口快照复制一层,避免展开后继续执行时
    // delete/set 改写快照本体)。
    this.hostPendings = new Map(base.hostPendings ?? []);
    this.pauseReason = base.pauseReason ?? null;
    this.pendingPromise = base.pendingPromise ?? null;
    // ④ 异常展开:drain 本 driver(及更深)未退出的 scoped 块,吞掉子任务错误
    while ((this.syncScopeStack?.length ?? 0) > base.scopeBase) {
      try { this.exitSyncScope(true, null); } catch { break; }
    }
  }

  callCompiled(fnIdx, args, span, noCopySelf = false, captures = null) {
    const bc = this.compiled;
    const fn = bc.functions[fnIdx];
    if (!fn) throw new Panic('M4001', `内部错误:函数未编译 #${fnIdx}`, span);
    // 250 层判定:字节码路径由 enterFrame 负责(R8:push 之前、frames.length 判据)。
    // **此处这一处专为 wasm 快路径保留** —— wasm 在 enterFrame 之前就 return 了,
    // 判定搬走后 wasm 路径会失去该门禁,导致「已在 251 个字节码帧深处再调用 wasm-eligible
    // 纯函数」从 M4005 变成真正执行(ADR-028 §4.2 要求判定点与可观察行为逐字不变)。
    // 不双报:两处判据与消息、span 完全相同,先到者抛即终止。
    if (this.frames.length > 250) {
      throw new Panic('M4005', `调用栈过深(>250 层递归);如需更深递归请改写为循环`, span);
    }
    // WASM 分层:纯数值函数走 wasm(参数/结果 i64 位型,i64/u64/f64;panic 经导入边界还原为 Ming Panic)
    // captures:模块函数经 LDFN 是 captures=[] 的 vclose(空捕获,无需封送)——
    // v0.39 修复:条件此前是 === null,而 OP.CALL 路径永远传 [],wasm 快路径
    // 对字节码直接调用从未生效(只有 runMain/spawn/测试直调进过 wasm)。
    if (this.wasmExports && this.wasmEligible?.has(fnIdx) && (captures === null || captures.length === 0)) {
      const info = this.wasmEligible.get(fnIdx);
      const sig = fn.entry.sig;
      const isVoid = sig.ret.k === 'unit';
      const retSigned = sig.ret.k === 'int' ? sig.ret.signed : true;
      const wasmArgs = [];
      // v0.60(#51):参数堆顶保存——首次 vec 搬运前记住 bump 顶,调用后复位,
      // 线性内存随调用复用(此前 push 的是搬运后的顶 → 永不复用,单调增长)。
      let paramTopSaved = null;
      let ok = true;
      for (let i = 0; i < info.nParams; i++) {
        const a = args[i];
        const pt = sig.params[i]?.type;
        if (process.env.MING_WASM_DEBUG) console.error('[wasm 参数]', i, 'pt=', pt ? pt.k + '/b' + (pt.bits ?? '-') : 'undefined', 'a=', a?.t);
        if (!a) { ok = false; break; }
        if (pt?.k === 'float') {
          if (a.t !== 'float' || a.bits !== 64) { ok = false; break; }
          wasmArgs.push(a.v);
          continue;
        }
        if (pt?.k === 'str') {
          if (a.t !== 'str') { ok = false; break; }
          this.wasmStrTable.push(a.v);
          wasmArgs.push(this.wasmStrTable.length - 1);
          continue;
        }
        if (pt?.k === 'vec' && (pt.el?.k === 'int' || pt.el?.k === 'float') && pt.el?.bits === 64) {
          // 线性内存 ptr 路径(v0.19):批量拷贝,零句柄;mut 参数预留容量(v0.20 push)
          if (a.t !== 'vec') {
            if (process.env.MING_WASM_DEBUG) console.error('[wasm 参数回落] vec 形参收到', a?.t);
            ok = false; break;
          }
          if (paramTopSaved === null) paramTopSaved = this.wasmParamTop;
          const ptr = this.wasmWriteVecNum(a, pt.el.k, !!sig.params[i]?.mut);
          wasmArgs.push(ptr);
          continue;
        }
        if (pt?.k === 'vec' || pt?.k === 'map') {
          if (a.t !== pt.k) { ok = false; break; }
          this.wasmObjTable.push(a);
          wasmArgs.push(this.wasmObjTable.length - 1);
          continue;
        }
        if (a.t !== 'int' || a.bits !== 64) { ok = false; break; }
        wasmArgs.push(BigInt(a.v));
      }
      if (ok) {
        this.depth++;
        this.callStack.push({ name: fn.name, span });
        try {
          const exported = this.wasmExports['m' + fnIdx];
          const raw = exported(...wasmArgs);
          this.depth--;
          this.callStack.pop();
          if (isVoid) return UNIT;
          if (sig.ret.k === 'str') return V.str(this.wasmStrTable[raw] ?? '');
          if (sig.ret.k === 'vec') {
            const el = sig.ret.el;
            if (el?.k === 'str') return deepCopy(this.wasmObjTable[raw] ?? V.vec([]));
            // 线性内存读回(v0.23):[len][cap][elems]
            const dv = new DataView(this.wasmMemory.buffer);
            const len = Number(dv.getBigInt64(raw, true));
            const out = [];
            for (let i = 0; i < len; i++) {
              if (el?.k === 'float') out.push(V.float(dv.getFloat64(raw + 16 + 8 * i, true), 64));
              else out.push(V.int(dv.getBigInt64(raw + 16 + 8 * i, true), 64, true));
            }
            return V.vec(out);
          }
          if (sig.ret.k === 'map') return deepCopy(this.wasmObjTable[raw] ?? V.map(new Map()));
          // v0.39 修复:u64 返回需 asUintN 还原位型——wasm i64 以有符号 BigInt 出栈,
          // u64 位型(如 -1n = 2^64-1)此前原样入 V → str 打印 -1
          return sig.ret.k === 'float'
            ? V.float(raw, 64)
            : V.int(retSigned ? raw : BigInt.asUintN(64, raw), 64, retSigned);
        } catch (e) {
          // v0.63 G2(候选修复,plan §4.4.6b):wasm panic 的调用栈尾帧对齐——此前先 pop
          // 再抛,boom 帧丢失(仅剩 main);interp callUser(interp.js:615)与字节码路径
          // (vm.js:488)都是**先填 e.stack 再 pop**(含最深帧,展示层反转"最新在前")。
          // !e.stack.length 防重:嵌套更深帧已填链时外层不覆盖(同既有口径)。
          // 逐字对照验证:wasm 与 --no-wasm 的 panic stderr(含栈)完全一致后保留;
          // 不一致则回退(纪律见 §67 测试注释)。
          // v0.65 §4.5.2 #59(修复 v0.63 已知残留):wasm→wasm 直调(main→f→g)的深层帧
          // 经调用点 frame_push 存 wasmCallFrames(不经 callCompiled,callStack 只有字节码
          // 层帧)——panic 穿透时按调用序追加(callStack 最老在前 + 直调帧最深在尾),
          // 与 tree/VM 三帧逐字。无论 panic/trap 都清空(帧栈随本次调用终结,防止
          // 上层捕获后续帧;wasm 只直调 eligible 纯函数,帧栈不会跨越本边界存续)。
          if (e instanceof Panic && !e.stack.length) {
            e.stack = this.callStack.concat(this.wasmCallFrames);
          }
          this.wasmCallFrames.length = 0;
          this.depth--;
          this.callStack.pop();
          if (e instanceof Panic) throw e;
          // wasm trap(RuntimeError:栈耗尽等)
          throw new Panic('M4005', `wasm 执行异常:${e?.message ?? e}`, span);
        } finally {
          // v0.60(#51):finally 复位——panic/trap 路径同样归还参数区,
          // 线性内存随调用复用(返回值读回不依赖堆顶,只读 raw 处字节)。
          if (paramTopSaved !== null) this.wasmParamTop = paramTopSaved;
        }
      } else if (paramTopSaved !== null) {
        // v0.60(#51):编组中途失败回落字节码——搬运块已无人引用,同样复位
        this.wasmParamTop = paramTopSaved;
      }
    }
    // ADR-028 §5 R3:driver 入口记录展开基准(trampoline 后**一个 driver 承载 N 帧**,
    // 异常不是逐层配平,而是 catch 里一次性截断到这里)。快照构造与五步展开见
    // unwindBase/unwindTo——正常路径与恢复路径(resumePause)共用同一份实现。
    const base = this.unwindBase(this.frames.length);
    // v0.87(§4.13.7):传参边界归一(与 tree callUser 同口径)——形参声明窄型 → 实参
    // 值重标。模块函数 sig 来自 checker(内存编译)/wire(AOT;typeToWire 保留
    // bits/signed),lambda 由编译器 narrowSpecs 附加。窄型形参函数本就不 wasm
    // eligible(shape 阶段 numOk 拒绝),故此路径只服务字节码帧。
    // 授权栈(fs/net/exec)推入已随 ADR-028 §5 R5 迁入 enterFrame(数据配对)。
    const fnSpecs = narrowSpecsOfFn(fn);
    this.enterFrame(fn, args, span, noCopySelf, captures, fnSpecs);
    // X2:driver 入口快照压栈(与 execLoop 的 driverBaseStack 平行,供暂停时记录)。
    this.driverEntryStack.push(base);
    try {
      const ret = this.execLoop(base.frames);
      // 挂起:直接返回哨兵,**不**执行深度/调用栈/授权栈退栈——
      // 这些簿记必须与帧链一起保留,否则恢复后语义错位。
      if (this.paused) return PROBE_PAUSE;
      // depth--/callStack.pop/授权栈还原与**返回边界归一**已移入帧弹出处
      // (ADR-028 §3.2:OP.RET/QMARK 的 leaveFrame)——此处只剩返回值透传。
      return ret;
    } catch (e) {
      // ADR-028 §5 R3:一次性展开(unwindTo 的五步,顺序不可交换),再原样抛出。
      this.unwindTo(base, e);
      throw e;
    } finally {
      this.driverEntryStack.pop();
    }
  }

  // 核心执行循环(ADR-028 §3.1 driver):执行到「弹出 baseFrame 之上那一帧」为止。
  // baseFrame = 进入本 driver 时的 frames.length;弹帧后 frames.length > baseFrame 表示
  // 还有本 driver 承载的外层帧,应继续而非返回。
  //
  // 外壳 execLoop = driver 栈簿记(X7);循环本体在 execLoopCore。
  // 单层 driver 是承诺面;嵌套 driver(wasm 编组失败回落、内建 HOF 回调、tree 方法体
  // 回调等——在一个 execLoop 内再同步 callCompiled)属 §3.3 B1/B3 禁区。暂停时记下
  // driverBaseStack 栈深,pausedDriverDepth > 1 即拒绝恢复(见 resumePause)。
  // push/pop 由 try/finally 覆盖全部退出路径(return 与 throw),否则栈随 panic 泄漏。
  // **不是双路径**(ADR §5 R9):execLoopCore 是唯一实现,execLoop 只是簿记外壳。
  execLoop(baseFrame) {
    this.driverBaseStack.push(baseFrame);
    try {
      return this.execLoopCore(baseFrame);
    } finally {
      this.driverBaseStack.pop();
    }
  }

  execLoopCore(baseFrame) {
    const bc = this.compiled;
    const stack = this.valueStack;
    let frame = this.frames[this.frames.length - 1];
    const pool = bc.pool;
    const resolvedPool = this.resolvedPool;
    const spans = bc.spans;
    const maxSteps = this.maxSteps;
    const pauseAtStep = this.pauseAtStep;
    let code = frame.fn.code;
    for (;;) {
      // 挂起传播:本帧(或更深帧)已被暂停时,外层帧立刻退出,不再执行任何指令。
      // 放在循环顶 = 所有 opcode 统一覆盖,不需要在每处 CALL 后补检查。
      if (this.paused) return PROBE_PAUSE;
      if (this.pauseArmed && this.steps >= pauseAtStep) {
        this.pauseArmed = false;   // 单次触发;恢复后不再重复命中
        this.suspendHere(baseFrame); // R4/X7/X2 四件簿记(与宿主挂起共用同一份实现)
        return PROBE_PAUSE;
      }
      if (++this.steps > maxSteps) {
        throw new Panic('M4001', `执行步数超过上限 ${maxSteps}(可能是死循环;用 --max-steps 调整)`);
      }
      // v0.32:墙钟熔断(每 16384 步轮询一次)
      if ((this.steps & 16383) === 0) this.checkTimeQuota(null);
      const ins = code[frame.ip++];
      const op = ins[0];
      if (TRACE) {
        console.error(`[trace] ${frame.fn.name} ip=${frame.ip - 1} op=${op} a=${ins[1]} b=${ins[2]} stack=${stack.length} frames=${this.frames.length}`);
      }
      switch (op) {
        case OP.CONST: {
          const pi = ins[1];
          const billing = this.constBillingByPool;
          if (billing !== null) {
            const evs = billing.get(pi);
            if (evs !== undefined) {
              const charged = this.constBillingCharged;
              let newly = null;
              for (const ev of evs) {
                if (charged.has(ev.owner)) continue;
                // 同一 owner 的多事件(如嵌套拼接内/外两层)在本序列内全部重放:
                // charged 只在整条序列成功重放后更新。
                this.chargeAllocBytes(ev.n, ev.span);
                if (newly === null) newly = new Set();
                newly.add(ev.owner);
              }
              if (newly !== null) for (const o of newly) charged.add(o);
            }
          }
          stack.push(resolvedPool[pi]);
          break;
        }
        case OP.POP: stack.pop(); break;
        case OP.DUP: stack.push(stack[stack.length - 1]); break;
        case OP.SWAP: {
          const n = stack.length;
          const t = stack[n - 1]; stack[n - 1] = stack[n - 2]; stack[n - 2] = t;
          break;
        }
        case OP.JUMP: frame.ip = ins[1]; break;
        case OP.JUMPFALSE: { if (!stack.pop().v) frame.ip = ins[1]; break; }
        case OP.LD: {
          if (ins[1] === 0) stack.push(frame.locals[ins[2]]);
          else stack.push(frame.captures[ins[2]]);
          break;
        }
        case OP.ST: {
          // v0.87(§4.13.7):c 操作数 = 窄型规格池下标(编译器仅对带窄型标注的 let 目标
          // 发射;0 = 无规格)。归一 = 按声明类型重标 V.int——上下文窄化字面量的 i64 标签
          // 在绑定处收窄,后续算术(fits 门/ADDI/BINSETI)据此在溢出时 panic。旧产物
          // c=0 → 不归一(旧语义照跑)。
          const sv = stack.pop(), st = sv && sv.t;
          const v = (!DEEP_COPY_STATS && (st === 'int' || st === 'float' || st === 'bool' || st === 'str' || st === 'unit' || st === 'range' || st === 'json' || st === 'handle' || st === 'fnref' || st === 'hostfuture')) ? sv : deepCopy(sv);
          const nv = ins[3] ? normBindValue(v, resolvedPool[ins[3]], this.spanOf(frame, ins)) : v;
          if (ins[1] === 0) frame.locals[ins[2]] = nv;
          else frame.captures[ins[2]] = nv;
          break;
        }
        case OP.SET: {
          // v0.87(§4.13.7):同 ST——重赋值到窄型槽(编译器按 narrowSlots 登记发射规格)。
          // 复合赋值(ADDI/BINSETI/BINSET2)不经此处:结果沿左操作数已归一的窄 bits,
          // fits 门在算术处收口,写入自带窄标签。
          // v0.89(§4.13.7 M1a):c=0 时按目标槽现值的窄标签归一(值标签驱动,与 tree
          // bindPattern 值标签登记 + declaredNarrowTy 重赋值同口径)——`let mut a = 5u8;
          // a = 250;` 写入值是 i64 标签(上下文窄化字面量),不归一则后续窄型算术静默。
          // 现值非窄 int(宽槽/容器槽)→ 原路径,零变化。
          const sv = stack.pop(), st = sv && sv.t;
          const v = (!DEEP_COPY_STATS && (st === 'int' || st === 'float' || st === 'bool' || st === 'str' || st === 'unit' || st === 'range' || st === 'json' || st === 'handle' || st === 'fnref' || st === 'hostfuture')) ? sv : deepCopy(sv);
          let nv;
          if (ins[3]) nv = normBindValue(v, resolvedPool[ins[3]], this.spanOf(frame, ins));
          else if (v && v.t === 'int' && typeof v.bits === 'number' && v.bits >= 64) nv = this.normBySlotTag(frame, ins, v);
          else nv = v;
          if (ins[1] === 0) frame.locals[ins[2]] = nv;
          else frame.captures[ins[2]] = nv;
          break;
        }
        case OP.LDFN: {
          stack.push({ t: 'vclose', fnIdx: ins[1], captures: [] });
          break;
        }
        case OP.CLOSURE: {
          const plan = pool[ins[2]].v;
          const captures = plan.map(p => deepCopy('local' in p ? frame.locals[p.local] : frame.captures[p.cap]));
          stack.push({ t: 'vclose', fnIdx: ins[1], captures });
          break;
        }
        case OP.BIN: {
          const r = stack.pop(), l = stack.pop();
          const code = ins[1];
          // 整数比较/加减乘快路径（等价 intBin/binopValues 的 bothNum 分支）：
          // 只在两边均为 number 表示且结果安全且 fits 时直出（与 intBin 的
          // `!Number.isSafeInteger(r) || !fits(...)` 回落条件逐条相同）；其余形态
          // 原样走 binOp 慢路径（BigInt/窄型溢出/浮点/字符串/跨类型诊断）。
          if (l.t === 'int' && r.t === 'int') {
            const lv = l.v, rv = r.v;
            if (code === 11) { stack.push(V.bool(lv === rv)); break; }
            if (code === 12) { stack.push(V.bool(lv !== rv)); break; }
            if (code === 13) { stack.push(V.bool(lv < rv)); break; }
            if (code === 14) { stack.push(V.bool(lv <= rv)); break; }
            if (code === 15) { stack.push(V.bool(lv > rv)); break; }
            if (code === 16) { stack.push(V.bool(lv >= rv)); break; }
            if (typeof lv === 'number' && typeof rv === 'number' && (code === 1 || code === 2 || code === 3)) {
              const res = code === 1 ? lv + rv : code === 2 ? lv - rv : lv * rv;
              if (Number.isSafeInteger(res) && ((l.bits === 64 && l.signed) || fits(res, l.bits, l.signed))) {
                stack.push(V.int(res, l.bits, l.signed));
                break;
              }
            }
          }
          stack.push(this.binOp(code, l, r, this.spanOf(frame, ins)));
          break;
        }
        case OP.UN: {
          const v = stack.pop();
          if (ins[1] === 1) {
            if (v.t === 'int') {
              if (typeof v.v === 'number') {
                const r = -v.v;
                if (Number.isSafeInteger(r) && fits(r, v.bits, v.signed)) {
                  stack.push(V.int(r, v.bits, v.signed));
                  break;
                }
                const fixed = this.negSlow(v, this.spanOf(frame, ins));
                stack.push(fixed);
              } else {
                const r = 0n - v.v;
                if (!(r >= -(1n << BigInt(v.bits - 1)) && r < (1n << BigInt(v.bits - 1)))) {
                  throw new Panic('M4002', `整数取负溢出:-${v.v} 超出范围`, this.spanOf(frame, ins));
                }
                stack.push(V.int(r, v.bits, v.signed));
              }
            } else stack.push(V.float(-v.v, v.bits));
          } else stack.push(V.bool(!v.v));
          break;
        }
        case OP.GETFIELD: {
          const name = pool[ins[1]].v;
          const base = stack.pop();
          stack.push(this.getFieldValue(base, name, this.spanOf(frame, ins)));
          break;
        }
        case OP.SETFIELD: {
          const name = pool[ins[1]].v;
          const val = stack.pop();
          const base = stack.pop();
          if (base.t !== 'struct') throw new Panic('M4001', '内部错误:字段赋值目标不是结构体', this.spanOf(frame, ins));
          // v0.88(§4.13.7 四边界):字段写归一——按值携带的 __spec 字段规格重标
          //(tree assignTo Field 同口径;ctor/绑定/传参归一时打标)。
          let nv = deepCopy(val);
          const fspec = base.__spec ? base.__spec.fields?.[name] : null;
          if (fspec) nv = normBindValue(nv, fspec, this.spanOf(frame, ins));
          base.fields.set(name, nv);
          break;
        }
        case OP.INDEX: {
          const idx = stack.pop(), base = stack.pop();
          stack.push(this.indexValue(base, idx, this.spanOf(frame, ins)));
          break;
        }
        case OP.SETINDEX: {
          const val = stack.pop(), idx = stack.pop(), base = stack.pop();
          this.setIndexValue(base, idx, deepCopy(val), this.spanOf(frame, ins));
          break;
        }
        case OP.HOSTCALL: {
          // v1.21(plan §17.2 / ADR-030 §6):宿主端口调用点。
          // a = 端口名池下标, b = argc, c = 返回编组规格池下标+1(0 = 无规格)。
          // 不 CALL 桩体(桩体是"引擎未接宿主驱动"的 fail-closed 兜底,真挂起走这里)。
          const argc = ins[2];
          const name = pool[ins[1]].v;
          const hr = ins[3] ? resolvedPool[ins[3] - 1]?.v ?? null : null;
          const args = argc ? stack.splice(stack.length - argc, argc) : [];
          stack.push(this.hostDispatch(name, args, this.spanOf(frame, ins), hr));
          break;
        }
        case OP.AWAIT: {
          // v1.21(plan §17.1.4 / ADR-030 §5.1):真挂起点。取指语义已让 `frame.ip`
          // 越过本指令(`code[frame.ip++]`),所以挂起时**不改 ip**、帧原样保留,
          // 恢复只推值 —— 零重放(§5.2)。
          const h = stack.pop();
          // 非未决句柄 = 已就绪(v1.20 的 await 恒等语义:用户 async fn 的 future
          // 运行期就是载荷值;宿主同步返回的值同形)→ 原样推回。
          if (!h || h.t !== 'hostfuture') { stack.push(h); break; }
          const span = this.spanOf(frame, ins);
          h.span = span; // M4002/M4022 的报错位置 = await 表达式(§5.5)
          // v1.23.1(自审):显式三态分流。`error` 也在此收口 —— 宿主 reject 是**宿主违约**,
          // 与其它 M4022 一样由引擎发射(消息模板单一来源),不再让驱动代发。
          if (h.state === `error`) {
            this.hostPendings.delete(h.reqId);
            throw new Panic(`M4022`,
              hostRejectMessage(h.name, h.error), span);
          }
          if (h.state === `value`) {
            // v1.23(plan §19.3 R3/R4):已 settled → **不挂起**,直接取值继续(不设
            // pauseReason、不返回 paused)。这是"值被消费"的时刻之一 —— 必须从
            // hostPendings 移除,否则 main 返回时被假 M4026 打死。
            // 值可能是驱动缓存的**宿主原值**(§19.5:驱动只标记不注入),故走与注入口
            // 同一套两层归一(settledHostValue)。
            this.hostPendings.delete(h.reqId);
            stack.push(this.settledHostValue(h));
            break;
          }
          // R8 / H2:累计挂起次数上限(活锁护栏)。上限可注入(测试面,非用户旗标)。
          if (++this.hostSuspendCount > this.maxHostSuspends) {
            // v1.26.2(审查 MAJOR-1):文本改引 `interp.js` 的 `M4020_MSG`(单一来源,
            // tree 的 `Await` 挂起点发同一条);字面量与改前**逐字相同**。
            throw new Panic('M4020', M4020_MSG(this.maxHostSuspends), span);
          }
          // R2 挂起原因:kind 是判别位(驱动读它分流),fn 供驱动定位端口,reqId 供
          // §5.3 的计数断言,args 是**已编组**的实参(供诊断)。span/stack 是诊断面
          // 附加字段(驱动在 fallback 派发/兜底 M4019 时透传 span 与 Ming 调用栈,
          // 与引擎自己发射的 M4022 保持同一诊断质量)。
          this.pauseReason = {
            kind: 'host-await', fn: h.name, reqId: h.reqId, args: h.args,
            span, stack: this.callStack.slice(),
          };
          this.pendingPromise = h.promise;
          this.suspendHere(baseFrame);
          return PROBE_PAUSE;
        }
        case OP.CALL: {
          const argc = ins[1];
          // 单参/零参高频形态免 splice 的通用路径分配（等价于从栈顶取 argc 个，保序）。
          const args = argc === 1 ? [stack.pop()] : argc === 0 ? [] : stack.splice(stack.length - argc, argc);
          const callee = stack.pop();
          const span = this.spanOf(frame, ins);
          // ADR-028 §3.2(第 3b 步):① 解析 callee → ② wasm eligible 仍同步 ③ 其余
          // **字节码用户函数压帧蹦床化** ④ 内建/std/ctor/typeobj 保持同步 callValue。
          // 判据逐条:B1(vclose)取 fnIdx/captures;B2(fnref)走 entryFnIdx,idx<0 时
          // 不压帧(保留 callUser 防御回落——方法体不进字节码,见 ADR §3.3);wasm
          // 前置判据见下(§5 R6:eligible 且捕获为空 → 仍由 callCompiled 同步执行,
          // 否则 wasm 腿的 M4005 消息/触发点会漂移)。
          let fnIdx = -1;
          let captures = null;
          if (callee.t === 'vclose') {
            fnIdx = callee.fnIdx;
            captures = callee.captures ?? [];
          } else if (callee.t === 'fnref') {
            fnIdx = this.indexOfEntry(callee.entry);
          }
          if (fnIdx >= 0) {
            const calleeFn = bc.functions[fnIdx];
            const wasmFast = !!this.wasmExports && !!this.wasmEligible?.has(fnIdx)
              && (captures === null || captures.length === 0);
            if (calleeFn && calleeFn.code && !wasmFast) {
              // §5 R8 的 250 层判定在 enterFrame 内(push 之前);
              // §5 R5 的授权栈推入也在 enterFrame 内(数据配对),此处不另做。
              this.enterFrame(calleeFn, args, span, false, captures, narrowSpecsOfFn(calleeFn));
              // R1:帧句柄必须重绑——漏了 = 用旧 code + 新 ip 静默执行错误指令流。
              frame = this.frames[this.frames.length - 1];
              code = frame.fn.code;
              continue;
            }
          }
          stack.push(this.callValue(callee, args, span));
          break;
        }
        case OP.CALLMETHOD: {
          if (STATS_ON) this.statsCallMethod++;
          const argc = ins[2];
          const name = pool[ins[1]].v;
          let args = argc === 1 ? [stack.pop()] : argc === 0 ? [] : stack.splice(stack.length - argc, argc);
          let recv = stack.pop();
          // 前置分派:模块/类型接收者(树引擎在 evalCall Field 分支处理,这里等价)
          if (recv && recv.t === 'stdmod') {
            stack.push(this.callStd(recv.name, name, args, this.spanOf(frame, ins)));
            break;
          }
          if (recv && recv.t === 'typeobj') {
            stack.push(this.typeLevelValue(recv.prim, name, this.spanOf(frame, ins)));
            break;
          }
          if (recv && recv.t === 'ctor') {
            // v0.90 审查 MAJOR-1:同 callValue ctor 分发——实参深拷贝(对齐 MAKEENUM 先例)。
            stack.push(this.constructVariant(recv, args.map(a => deepCopy(a)), this.spanOf(frame, ins)));
            break;
          }
          // v0.97(#79 P1 值语义):builtin 方法实参深拷贝——树引擎在调用点先做
          // args.map(deepCopy)(interp.js:1715 起 Field 分支),VM 曾把操作数栈实参原样
          // 交给内建实现:vec.push/insert/extend 与 map.set 直接存入接收者(调用方后续
          // 变异穿透容器,破坏"赋值/传参深拷贝"合同),树/VM 双引擎分歧。
          // 用户方法(命中 methodImpls 的 struct/enum)不在此拷贝——tree callUser 绑定拷贝(VM 方法分发当前回落 tree)
          // 形参绑定已逐参 deepCopy(vm.js:657),再拷即双重拷贝。接收者永不拷贝
          // (mut self 原地修改语义)。判定见 methodArgsNeedCopy。
          if (recv && args.length > 0 && this.methodArgsNeedCopy(recv, name)) {
            // v0.97 审查 m1:恒等类型跳过 deepCopy(int/float/bool/str/json/handle/fnref——
            // deepCopy 对这些本就原样返回,跳过使 MING_STATS 计数与修复前口径对齐
            // (1M push: 1,000,002→2);墙钟回收 ~1–2%,残余 +9% 来自 args.map 数组分配本身);
            // argc===0 短路避免空 map 分配。
            args = args.map(a => (a && (a.t === 'int' || a.t === 'float' || a.t === 'bool' || a.t === 'str' || a.t === 'json' || a.t === 'handle' || a.t === 'fnref')) ? a : deepCopy(a));
          }
          // v1.26.0(ADR-033 §7.1 S6b,落点①):基类 callMethod 已是**生成器**(树生成器化),
          // 而字节码面期望**值** ⇒ 必须经 driveTreeGen 驱动到完成;链上挂起 = 嵌套 driver 禁区
          // → M4024(同码同文,span 取挂起请求的调用点)。不许去掉这层包裹:
          // stack.push(generator) 会让操作数栈被污染(静默错值)。
          stack.push(driveTreeGen(this, this.callMethod(recv, name, args, null, { span: this.spanOf(frame, ins) }, null)));
          break;
        }
        case OP.RET: {
          // ADR-028 §3.2:弹帧 → 簿记 → **返回边界归一** → 视 baseFrame 决定继续或返回。
          // 四件义务缺一不可:① 截栈 ② 弹帧 ③ leaveFrame ④ normBindValue(R2:
          // v97.3/v97.4 靠这一行;漏了 f()+100u8 会从 M4002 变静默 300)。
          const v = stack.pop();
          // v0.44:截断本帧残留值(return 在表达式降级中途发生时,清栈指令被跳过)
          if (frame.stackBase !== undefined) stack.length = frame.stackBase;
          // §5 R5:leaveFrame 需要**被弹掉的帧**(授权记录在其上),不能从新栈顶推断。
          this.leaveFrame(this.frames.pop());
          const nv = normBindValue(v ?? UNIT, frame.retSpec, frame.callSpan);
          if (this.frames.length > baseFrame) {
            stack.push(nv);
            frame = this.frames[this.frames.length - 1];
            code = frame.fn.code;
            continue;
          }
          return nv;
        }
        case OP.QMARK: {
          const v = stack.pop();
          if (v.t === 'enum') {
            if (v.def === 'builtin-opt' && v.tag === 'None') {
              if (frame.stackBase !== undefined) stack.length = frame.stackBase; // v0.44:同 RET 截断
              this.leaveFrame(this.frames.pop());
              const nv = normBindValue(V.enumv('builtin-opt', 'None', []), frame.retSpec, frame.callSpan);
              if (this.frames.length > baseFrame) {
                stack.push(nv);
                frame = this.frames[this.frames.length - 1];
                code = frame.fn.code;
                continue;
              }
              return nv;
            }
            if (v.def === 'builtin-res' && v.tag === 'Err') {
              if (frame.stackBase !== undefined) stack.length = frame.stackBase;
              this.leaveFrame(this.frames.pop());
              const nv = normBindValue(V.enumv('builtin-res', 'Err', v.vals), frame.retSpec, frame.callSpan);
              if (this.frames.length > baseFrame) {
                stack.push(nv);
                frame = this.frames[this.frames.length - 1];
                code = frame.fn.code;
                continue;
              }
              return nv;
            }
            stack.push(v.vals[0]);
            break;
          }
          throw new Panic('M4001', '内部错误:"?" 目标不是 Option/Result', this.spanOf(frame, ins));
        }
        case OP.MAKEVEC: {
          const n = ins[1];
          const items = stack.splice(stack.length - n, n).map(deepCopy);
          this.chargeAllocBytes(n, this.spanOf(frame, ins));
          // v0.89(§4.13.7 M1b):推断容器值标签驱动打标(与 tree evalExpr VecLit 同判据,
          // uniformNarrowSpec 共享)——元素统一窄标签 → __elemTy,push/元素写归一生效。
          const vspec = uniformNarrowSpec(items);
          stack.push(vspec ? { t: 'vec', a: items, __elemTy: vspec } : V.vec(items));
          break;
        }
        case OP.MAKEMAP: {
          const n = ins[1];
          const flat = stack.splice(stack.length - 2 * n, 2 * n);
          this.chargeAllocBytes(n, this.spanOf(frame, ins));
          const m = new Map();
          const vals = [];
          const keys = [];
          for (let i = 0; i < n; i++) {
            const k = flat[i * 2], v = deepCopy(flat[i * 2 + 1]);
            vals.push(v);
            keys.push(k);
            m.set(normKey(k), v);
          }
          // v0.89(§4.13.7 M1b):推断 Map 值标签驱动打标(与 tree evalExpr MapLit 同判据)
          // ——值统一窄标签 → __valTy,set/下标写归一生效。
          // R2(v1.27.2):键全为同一标量类型 → __keyTy(与 tree MapLit 同判据)。
          const vspec = uniformNarrowSpec(vals);
          const kty = uniformKeyTag(keys);
          if (vspec || kty) {
            const o = { t: 'map', m };
            if (vspec) o.__valTy = vspec;
            if (kty) o.__keyTy = kty;
            stack.push(o);
          } else {
            stack.push(V.map(m));
          }
          break;
        }
        case OP.MAKETUPLE: {
          const n = ins[1];
          const items = stack.splice(stack.length - n, n).map(deepCopy);
          stack.push({ t: 'tuple', a: items });
          break;
        }
        case OP.MAKESTRUCT: {
          const spec = pool[ins[1]].v;
          const n = ins[2];
          const vals = stack.splice(stack.length - n, n);
          const fields = new Map();
          for (let i = 0; i < n; i++) fields.set(spec.names[i], deepCopy(vals[i]));
          // v0.88(§4.13.7 四边界):ctor 归一——按编译期字段规格树(normSpec)重标字段
          // 值并打 __spec(tree evalStructLit 同口径;后续 SETFIELD 归一的依据)。
          // 无窄型字段(normSpec null)→ 原路径,旧产物兼容。
          const sv = { t: 'struct', def: spec.def, name: spec.def.name, fields };
          stack.push(spec.normSpec ? normBindValue(sv, spec.normSpec, this.spanOf(frame, ins)) : sv);
          break;
        }
        case OP.MAKEENUM: {
          const spec = pool[ins[1]].v;
          const n = ins[2];
          let vals = n ? stack.splice(stack.length - n, n).map(deepCopy) : [];
          // v0.89(§4.13.7):enum payload 构造位归一——编译期随 enumspec 附带的逐 payload
          // 规格(normSpecs,decl.variants[tag] 逐位;无窄型 payload → null,旧产物兼容)
          // 逐位重标(tree constructVariant 同口径;match 绑定沿 vals 取值即带窄标签)。
          if (spec.normSpecs) vals = vals.map((x, i) => (spec.normSpecs[i] ? normBindValue(x, spec.normSpecs[i], this.spanOf(frame, ins)) : x));
          const def = spec.def === 'builtin-opt' || spec.def === 'builtin-res' ? spec.def : spec.def;
          stack.push(V.enumv(def, spec.tag, vals));
          break;
        }
        case OP.CAST: {
          const v = stack.pop();
          const tn = pool[ins[1]].v;
          stack.push(this.castValue(v, { nt: 'TName', name: tn }, this.spanOf(frame, ins)));
          break;
        }
        case OP.CONCAT: {
          if (STATS_ON) this.statsConcat++;
          const n = ins[1];
          const parts = stack.splice(stack.length - n, n);
          let s = '';
          for (let i = 0; i < n; i++) s += displayStr(parts[i]);
          stack.push(V.str(s));
          break;
        }
        case OP.RANGE: {
          const hi = stack.pop(), lo = stack.pop();
          stack.push(V.range(lo, hi));
          break;
        }
        case OP.PATMATCH: {
          const v = stack.pop();
          const binds = this.matchPatternOrdered(pool[ins[1]].v, v);
          stack.push(binds === null ? null : binds); // null 用 JS null
          break;
        }
        case OP.JUMPNONE: {
          if (stack[stack.length - 1] === null) { stack.pop(); frame.ip = ins[1]; }
          break;
        }
        case OP.BIND: {
          const slots = pool[ins[1]].v;
          const binds = stack.pop();
          // v0.88(§4.13.7 四边界):c = specarr 池下标(let 元组模式的逐绑定槽规格;
          // 0 = 无规格,形态与 v0.87 逐字节相同)——逐槽按规格归一(叶重标/容器树递归)。
          const specIdxs = ins[3] ? resolvedPool[ins[3]] : null;
          for (let i = 0; i < slots.length; i++) {
            let bv = deepCopy(binds[i]);
            if (specIdxs && specIdxs[i]) bv = normBindValue(bv, resolvedPool[specIdxs[i]], this.spanOf(frame, ins));
            frame.locals[slots[i]] = bv;
          }
          break;
        }
        case OP.ITERNEW: {
          const it = stack.pop();
          stack.push(this.makeIterator(it));
          break;
        }
        case OP.ITERNEXT: {
          const iter = stack[stack.length - 1];
          const nx = iter.next();
          if (nx.done) frame.ip = ins[1];
          else stack.push(nx.value);
          break;
        }
        case OP.SYNC_ENTER: {
          this.enterSyncScope();
          break;
        }
        case OP.SYNC_EXIT: {
          this.exitSyncScope(false, this.spanOf(frame, ins));
          break;
        }
        case OP.PANICX: {
          const msg = stack.pop();
          throw new Panic('M4001', msg.v, this.spanOf(frame, ins));
        }
        case OP.ASM: {
          // v0.74(ADR-006 §2):asm 块仅由 C 原生后端(ming cc)执行;VM 诚实拒绝——
          // 消息与 tree 引擎(execStmt AsmBlock)逐字一致,M4016 unsafe 先例句式。exit 101。
          throw new Panic('M4017', '内联汇编仅由 C 原生后端(ming cc)执行;tree/VM 不伪装机器语义', this.spanOf(frame, ins));
        }
        // ---- 融合指令(v0.9):局部槽上的算术直存,免栈操作与中间对象 ----
        case OP.ADDI: {
          // a=槽,b=±1(ins[2],审查 n3 更正预存标签):等价 intBin(sign, old, 1) 全语义(含溢出检查)。
          // v0.85 审查登记 ②:number 快路径失去安全整数精度 ≠ 溢出——如
          // 2^53-1 + 1 = 9007199254740992 仍是合法 i64;不能直接 panic,
          // 回落 BigInt 精确重算(interp.intBin '+' 同款策略:"可能仍在 i64 内:精确重算")。
          // v0.85 审查登记 ③:消息模板按增量符号选——`x -= 1` 走 '-' 模板
          // (整数-溢出:a - 1),与 tree(intBin('-', old, 1) → panicOverflow('-'))逐字一致。
          const old = frame.locals[ins[1]];
          const d = ins[2];
          let r;
          if (typeof old.v === 'number') {
            r = old.v + d;
            if (!Number.isSafeInteger(r)) r = BigInt(old.v) + BigInt(d);
          } else {
            r = BigInt(old.v) + BigInt(d);
          }
          if (!fits(r, old.bits, old.signed)) {
            const op = d < 0 ? '-' : '+';
            throw new Panic('M4002', `整数${op}溢出:${old.v} ${op} ${d < 0 ? -d : d} 超出 i${old.bits}${old.signed ? '' : 'u'} 范围`, this.spanOf(frame, ins));
          }
          frame.locals[ins[1]] = V.int(r, old.bits, old.signed);
          break;
        }
        case OP.BINSETI: {
          // a=槽,b=字面量池下标,c=BIN 码:等价 intBin/binopValues(local, lit)
          const old = frame.locals[ins[1]];
          const lit = resolvedPool[ins[2]];
          const code = ins[3];
          if (old.t === 'int' && lit.t === 'int' && typeof old.v === 'number' && typeof lit.v === 'number' && (code === 1 || code === 2 || code === 3)) {
            const res = code === 1 ? old.v + lit.v : code === 2 ? old.v - lit.v : old.v * lit.v;
            if (Number.isSafeInteger(res) && ((old.bits === 64 && old.signed) || fits(res, old.bits, old.signed))) {
              frame.locals[ins[1]] = V.int(res, old.bits, old.signed);
              break;
            }
          }
          frame.locals[ins[1]] = this.binOp(code, old, lit, this.spanOf(frame, ins));
          break;
        }
        case OP.BINSET2: {
          // a=dst 槽,b=打包(s1<<8|s2),c=BIN 码:先读后写(dst 可与 s1/s2 重合)
          const s1 = (ins[2] >> 8) & 0xFF;
          const s2 = ins[2] & 0xFF;
          const l = frame.locals[s1], r = frame.locals[s2];
          const code = ins[3];
          if (l.t === 'int' && r.t === 'int' && typeof l.v === 'number' && typeof r.v === 'number' && (code === 1 || code === 2 || code === 3)) {
            const res = code === 1 ? l.v + r.v : code === 2 ? l.v - r.v : l.v * r.v;
            if (Number.isSafeInteger(res) && ((l.bits === 64 && l.signed) || fits(res, l.bits, l.signed))) {
              frame.locals[ins[1]] = V.int(res, l.bits, l.signed);
              break;
            }
          }
          frame.locals[ins[1]] = this.binOp(code, l, r, this.spanOf(frame, ins));
          break;
        }
        default:
          throw new Panic('M4001', `内部错误:未知指令 ${op}`, this.spanOf(frame, ins));
      }
    }
  }

  spanOf(frame, ins) {
    const s = this.compiled.spans[ins[4]];
    return s ?? null;
  }

  binOp(code, l, r, span) {
    const op = BIN2OP[code];
    switch (op) {
      case '&&': case '||': return V.bool(op === '&&' ? (l.v && r.v) : (l.v || r.v));
      default: return this.binopValues(op, l, r, span);
    }
  }

  getFieldValue(base, name, span) {
    // 读取字段;非字段情况 = 方法接收者/类型对象等(检查器保证只读字段会到这里)
    if (base.t === 'struct' && base.fields.has(name)) return base.fields.get(name);
    // 其余(方法调用接收者等)不会以 GETFIELD 形式出现:CALLMETHOD 直接压 recv。
    // 唯一可能:Field 表达式作为值(枚举值字段?检查器禁止)。
    throw new Panic('M4001', `内部错误:字段 ${name} 未找到`, span);
  }

  indexValue(base, idx, span) {
    if (base.t === 'vec') {
      const i = Number(idx.v);
      if (!Number.isInteger(i) || i < 0 || i >= base.a.length) {
        throw new Panic('M4003', `索引越界:长度 ${base.a.length},访问 ${i}(用 .get(i) 返回 Option)`, span);
      }
      return base.a[i];
    }
    if (base.t === 'map') {
      const k = normKey(idx);
      if (!base.m.has(k)) {
        throw new Panic('M4007', `map 中不存在键 ${debugStr(idx)}(用 .get(k) 返回 Option)`, span);
      }
      return base.m.get(k);
    }
    throw new Panic('M4001', `内部错误:索引目标类型错误`, span);
  }

  setIndexValue(base, idx, val, span) {
    if (base.t === 'vec') {
      const i = Number(idx.v);
      if (!Number.isInteger(i) || i < 0 || i >= base.a.length) {
        throw new Panic('M4003', `索引越界:长度 ${base.a.length},访问 ${i}`, span);
      }
      // v0.88(§4.13.7 四边界):元素写归一——按值携带的 __elemTy(tree assignTo Index
      // 同口径)。
      const espec = base.__elemTy;
      base.a[i] = espec ? normBindValue(val, espec, span) : val;
      return;
    }
    if (base.t === 'map') {
      // v0.89(§4.13.7):Map 值写归一——按 map 值携带的值规格(__valTy;tree assignTo
      // Index map 分支同口径)。
      const vspec = base.__valTy;
      base.m.set(normKey(idx), vspec ? normBindValue(val, vspec, span) : val);
      return;
    }
    throw new Panic('M4001', '内部错误:索引赋值目标类型错误', span);
  }

  // v0.89(§4.13.7 M1a,推断型静默面——值标签驱动):c=0 重赋值的目标槽窄标签归一。
  // 判据与 tree 同源(初值绑定处的窄标签即事实类型):仅当写入值是 i64/u64 标签 int
  // 且目标槽现值携带窄型标签(bits<64)时按现值标签重标——上下文窄化字面量(检查器
  // 合法、运行时 i64 标签)在重赋值边界收窄;其余形态原样返回(宽槽零变化,旧产物
  // 兼容)。tree 侧登记在 env.tys(bindPattern 值标签驱动),VM 侧无槽级类型表,按
  // 现值标签即时判定——同一程序两引擎判据等价(值标签 = 确定性事实,无状态无漂移)。
  normBySlotTag(frame, ins, v) {
    if (!v || v.t !== 'int' || typeof v.bits !== 'number' || v.bits < 64) return v;
    const cur = ins[1] === 0 ? frame.locals[ins[2]] : frame.captures[ins[2]];
    if (cur && cur.t === 'int' && typeof cur.bits === 'number' && cur.bits < 64) {
      return normBindValue(v, { bits: cur.bits, signed: !!cur.signed }, this.spanOf(frame, ins));
    }
    return v;
  }

  // 调用值:vclose / fnref / builtin / stdfn / typeobj / ctor
  callValue(callee, args, span) {
    switch (callee.t) {
      case 'vclose':
        return this.callCompiled(callee.fnIdx, args, span, false, callee.captures ?? []);
      case 'fnref': {
        const idx = this.indexOfEntry(callee.entry);
        if (idx >= 0) return this.callCompiled(idx, args, span, false);
        // v1.26.0(ADR-033 §7.1 S6b,落点②):同 OP.CALLMETHOD —— 基类 callUser 是生成器,
        // 本点位(字节码面)期望值,必须驱动;链上挂起 → M4024。
        return driveTreeGen(this, this.callUser(callee.mod, callee.entry, null, args, span, false)); // 防御
      }
      case 'builtin': {
        const impl = this.builtinImpl(callee.name);
        return impl(this, args, span);
      }
      case 'stdfn':
        return this.callStd(callee.mod, callee.name, args, span);
      case 'typeobj':
        return this.typeLevelValue(callee.prim, callee.name ?? '', span);
      case 'ctor':
        // v0.90 审查 MAJOR-1:ctor 分发与 MAKEENUM/ST 等构造边界同口径——实参深拷贝,
        // 消除"构造点快照 vs 栈上别名"的双引擎值分歧(同表达式后置变异形态)。
        return this.constructVariant(callee, args.map(a => deepCopy(a)), span);
      default:
        throw new Panic('M4001', '内部错误:调用目标不是函数', span);
    }
  }

  builtinImpl(name) {
    return BUILTIN_IMPLS[name];
  }

  // v0.97(#79):CALLMETHOD 实参深拷贝判定(注见 OP.CALLMETHOD 分支)。
  // 树引擎对所有方法调用先 args.map(deepCopy) 再分派;VM 只为"内建实现"路径补拷贝。
  //   用户方法:struct/enum 且 methodImpls 命中 → callUser 形参绑定已 deepCopy → false
  //   内建实现:vec/slice/map/str/json/bool/int/float → true;
  //            enum 无用户实现(Option/Result)→ true(对齐 tree 调用点拷贝);
  //            struct 无用户实现 → callMethod 抛 M4001,实参不被保留 → false。
  methodArgsNeedCopy(recv, name) {
    if (recv.t === 'struct' || recv.t === 'enum') {
      if (this.methodImpls?.get(recv.def)?.get(name)) return false;
      return recv.t === 'enum';
    }
    return true;
  }

  makeIterator(it) {
    switch (it.t) {
      case 'vec': {
        let i = 0;
        return { next() { if (i < it.a.length) { ITER_VAL.value = it.a[i++]; return ITER_VAL; } return ITER_DONE; } };
      }
      case 'tuple': {
        let i = 0;
        return { next() { if (i < it.a.length) { ITER_VAL.value = it.a[i++]; return ITER_VAL; } return ITER_DONE; } };
      }
      case 'str': {
        const chars = [...it.v].map(c => V.str(c));
        let i = 0;
        return { next() { if (i < chars.length) { ITER_VAL.value = chars[i++]; return ITER_VAL; } return ITER_DONE; } };
      }
      case 'range': {
        // 双型区间迭代:number 快路径 | BigInt 慢路径
        const useNum = typeof it.lo.v === 'number' && typeof it.hi.v === 'number';
        let cur = it.lo.v;
        const hi = useNum ? it.hi.v : BigInt(it.hi.v);
        return {
          next: () => {
            this.step();
            if (useNum) {
              // 与 vec/tuple/str/map 迭代器同口径复用 ITER_VAL（ITERNEXT 立即消费）。
              if (cur < hi) { ITER_VAL.value = V.int(cur, it.lo.bits, it.lo.signed); cur = cur + 1; return ITER_VAL; }
              return ITER_DONE;
            }
            let c = BigInt(cur);
            if (c < hi) { ITER_VAL.value = V.int(c, it.lo.bits, it.lo.signed); cur = c + 1n; return ITER_VAL; }
            return ITER_DONE;
          },
        };
      }
      case 'map': {
        const entries = [...it.m.entries()].map(([k, v]) => V.tuple([keyValue(k, it.__keyTy ?? null), v]));
        let i = 0;
        return { next() { if (i < entries.length) { ITER_VAL.value = entries[i++]; return ITER_VAL; } return ITER_DONE; } };
      }
      default:
        throw new Panic('M3026', `${it.t} 不可迭代`);
    }
  }

  // 顺序模式匹配(与树引擎 tryPattern 同语义;绑定按遍历序成数组)
  matchPatternOrdered(pat, v) {
    const binds = [];
    if (this.tryPatternO(pat, v, binds)) return binds;
    return null;
  }

  tryPatternO(pat, v, binds) {
    switch (pat.nt) {
      case 'PWild': return true;
      case 'PIdent': binds.push(v); return true;
      case 'PLit': {
        const lit = pat.lit;
        if (lit.kind === 'int') {
          if (v.t !== 'int') return false;
          const lv = normInt(BigInt(lit.val) * (pat.neg ? -1n : 1n));
          return typeof v.v === typeof lv ? v.v === lv : BigInt(v.v) === BigInt(lv);
        }
        if (lit.kind === 'str') return v.t === 'str' && v.v === lit.val;
        return v.t === 'bool' && v.v === (lit.val === 'true');
      }
      case 'PEnum': {
        if (v.t === 'enum') {
          if (v.def === 'builtin-opt' || v.def === 'builtin-res') {
            if (pat.variant !== v.tag) return false;
          } else {
            if (pat.enumName !== null && pat.enumName !== v.def.name) return false;
            if (pat.variant !== v.tag) return false;
          }
          if (pat.args.length !== v.vals.length) return false;
          return pat.args.every((a, i) => this.tryPatternO(a, v.vals[i], binds));
        }
        return false;
      }
      case 'PTuple': {
        if (v.t !== 'tuple' || v.a.length !== pat.pats.length) return false;
        return pat.pats.every((p, i) => this.tryPatternO(p, v.a[i], binds));
      }
      default: return false;
    }
  }

  // ---------- 引擎统一入口:树引擎的调用点在 VM 模式下走字节码 ----------
  // v1.26.0(ADR-033 §7 / §7.1 S6b):基类 `callUser`/`callClosure` 已是**生成器**(树生成器化)。
  // 本类两个覆写**保持普通函数(驱动器形状)**——一个方法不能既是生成器又是普通函数:
  //   · 树链上的消费面(`yield*`)必须拿到**生成器** ⇒ 字节码侧的结果用 `genOfValue` 包成
  //     一次性生成器(落点③/④),`next()` 时才真正执行 callCompiled;
  //   · 字节码面的消费面(OP.CALLMETHOD / callValue·fnref)必须拿到**值** ⇒ 那两处用
  //     `driveTreeGen` 驱动(落点①/②);被驱动的树链里挂起 = 嵌套 driver → M4024。
  // 这两条正是 ADR §7 的「tree 腿委派路径挂起 → M4024」:不是崩溃,也不是半生成器。
  callUser(mod, entry, env, args, callSpan, noCopySelf = false) {
    if (this.tree) return super.callUser(mod, entry, env, args, callSpan, noCopySelf);
    const idx = this.indexOfEntry(entry);
    if (idx >= 0) return genOfValue(() => this.callCompiled(idx, args, callSpan, noCopySelf));
    return super.callUser(mod, entry, env, args, callSpan, noCopySelf);
  }

  callClosure(clo, args, callSpan) {
    if (this.tree) return super.callClosure(clo, args, callSpan);
    // v0.56(#24):HOF(vecMethodImpl 等)经此处调用闭包;必须像 OP.CALL→callValue 一样
    // 把闭包的捕获环境传给帧。此前漏传 → 帧 captures=null,闭包体 OP.LD(cap) 崩溃
    // (TypeError: Cannot read properties of null)。仅修运行时帧解析,字节码/编译器不变。
    if (clo.t === 'vclose') return genOfValue(() => this.callCompiled(clo.fnIdx, args, callSpan, false, clo.captures ?? []));
    return super.callClosure(clo, args, callSpan);
  }
}
