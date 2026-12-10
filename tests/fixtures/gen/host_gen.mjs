// tests/fixtures/gen/host_gen.mjs —— tree 生成器化语料(ADR-033 A1–A10)的宿主端口模块。
//
// 协议形态与 tests/fixtures/host_basic.mjs(§129/§130)一致:默认导出对象,键 = 端口名,
// 值 = (args) => value | Promise<value>(ADR-030 §6.1:一个模块多端口,扁平、不分组)。
// `protocol` 只是同一份端口表的元数据镜像(供测试侧/人读),CLI 只读默认导出。
//
// 端口表(每个语料只挑一个意图用):
//   now(n)          同步就绪值 → n * 10(不产生挂起)
//   later(n)        下一轮宏任务(setTimeout 0)后 resolve → n + 1
//   tick(n)         微任务(queueMicrotask)后 resolve → n * 2
//   count(n)        下一轮宏任务后 resolve → n,并累加调用计数(零重放计数断言面)
//   text(s)         同步就绪值 → s + "!"
//   reject_port(n)  永远 reject,错误消息固定为 REJECT_TEXT(逐字可比)
//   hold(n)         永不 resolve(只服务"未消费 future"语料;不 await 它进程不会停住)
//
// 确定性纪律:唯一的"晚一拍"用 setTimeout(fn, 0) / queueMicrotask;无真实延时、
// 无随机数、无网络、无文件系统时序。
//
// 跨进程计数观测面(CLI 断言"零重放"用):设 MING_GEN_HOST_COUNT=1 时,进程退出前向
// **stderr** 打印一行 `gen-host: calls <port>=<n> ...`(走 stderr 是为了不污染 stdout
// 的逐字比对)。不设该环境变量 = 零输出、零开销。进程内用 counts()/callCount()/reset()。
const COUNT_ENV = 'MING_GEN_HOST_COUNT';
const REJECT_TEXT = 'gen-host:reject:port-always-rejects';

const calls = Object.create(null);
const COUNTER_ORDER = ['now', 'later', 'tick', 'count', 'text', 'reject_port', 'hold'];

function record(port, args) {
  (calls[port] ??= []).push(args);
}

function afterMacrotask(value) {
  return new Promise((resolve) => { setTimeout(() => resolve(value), 0); });
}

function afterMicrotask(value) {
  return new Promise((resolve) => { queueMicrotask(() => resolve(value)); });
}

export default {
  now(args) {
    record('now', args);
    return Number(args[0]) * 10;
  },
  later(args) {
    record('later', args);
    return afterMacrotask(Number(args[0]) + 1);
  },
  tick(args) {
    record('tick', args);
    return afterMicrotask(Number(args[0]) * 2);
  },
  count(args) {
    record('count', args);
    return afterMacrotask(Number(args[0]));
  },
  text(args) {
    record('text', args);
    return String(args[0]) + '!';
  },
  reject_port(args) {
    record('reject_port', args);
    return Promise.reject(new Error(REJECT_TEXT));
  },
  hold(args) {
    record('hold', args);
    return new Promise(() => { /* 永不 resolve */ });
  },
};

export const protocol = Object.freeze({
  version: 1,
  kind: 'ming-host-ports',
  shape: 'default-export-object-keyed-by-port',
  ports: Object.freeze({
    now: { sig: '(i64) -> i64', readiness: 'sync-value' },
    later: { sig: '(i64) -> i64', readiness: 'macrotask(setTimeout 0)' },
    tick: { sig: '(i64) -> i64', readiness: 'microtask(queueMicrotask)' },
    count: { sig: '(i64) -> i64', readiness: 'macrotask(setTimeout 0)', counts: true },
    text: { sig: '(str) -> str', readiness: 'sync-value' },
    reject_port: { sig: '(i64) -> i64', readiness: 'always-reject', message: REJECT_TEXT },
    hold: { sig: '(i64) -> i64', readiness: 'never-settles' },
  }),
});

process.on('exit', () => {
  if (process.env[COUNT_ENV] !== '1') return;
  const parts = COUNTER_ORDER.map((p) => p + '=' + (calls[p]?.length ?? 0));
  process.stderr.write('gen-host: calls ' + parts.join(' ') + '\n');
});

// ---- 进程内观测面(CLI 子进程各持一份模块实例,互不影响)----
export function reset() {
  for (const k of Object.keys(calls)) delete calls[k];
}
export function callCount(port) { return calls[port]?.length ?? 0; }
export function callArgs(port) { return (calls[port] ?? []).map((a) => a.slice()); }
export function counts() {
  const out = {};
  for (const p of COUNTER_ORDER) out[p] = calls[p]?.length ?? 0;
  return out;
}
export const REJECT_MESSAGE = REJECT_TEXT;
