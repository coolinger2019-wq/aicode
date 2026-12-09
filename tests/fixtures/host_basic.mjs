// tests/fixtures/host_basic.mjs — §129 宿主 Future 桥测试宿主模块。
// 纯 Node 内置模块(零依赖、零第三方、不写死任何绝对路径)。
//
// 用法(进程内,最精确):`const host = await import('./fixtures/host_basic.mjs')`
//   → host.default 直接当 VMInterp 的 hostPorts;host.reset()/callCount()/takePending() 观测。
// 用法(CLI 端到端):`node bin/ming.js run prog.ming --host tests/fixtures/host_basic.mjs`
//   → 默认导出对象的键 = 端口名(ADR-030 §6.1:一个模块多端口,扁平、不分组)。
//
// 行为按**端口名**区分(测试用不同端口名选不同形态):
//   tick        未决 Promise —— resolve 由测试侧经 takePending('tick') 手动驱动
//               (CLI 下会一直挂着,只在进程内用;v129.1/.2/.3/.5/.10)
//   slow        setTimeout(20ms) 后 resolve(args[0] * 10) —— CLI 真跑用(v129.11)
//   sync_now    同步返回 args[0] * 10(就绪 = 不挂起;v129.2 的"同步返回"对照可另建局部表)
//   fast        微任务级未决:`Promise.resolve(args[0])` —— 每次 await 都真挂起/恢复一次
//               (v129.5b 用默认上限 100000 的 CLI M4020 形态;100001 次 await 实测 <0.5s)
//   boom        同步 throw → M4022 throw(v129.6a)
//   bad_return  返回 undefined → M4022 bad-return(v129.6c)
//   bad_int     返回 1.5(给 -> i64)→ M4022 bad-int(v129.6d)
//   reject_port 返回 Promise.reject → 驱动侧 M4022(v129.6b)
//   hang        永不 resolve(单挂起点用:不 await 它,进程不会挂住;v129.7)
//   status300   -> u8 注入越界:300 → M4002(v129.9a)
//   status200   -> u8 合法注入:200(v129.9b 的 200 + 100u8 溢出)
//   ping        原样回传 args(出向编组观察面;非 §129 必需,复用友好)
//
// 跨进程观测面(CLI 断言"宿主真被调用"):设环境变量 MING_TEST_HOST_LEDGER=<文件路径>,
// 每次端口调用追加一行 `<端口>\t<args JSON>\n`;未设 = 零开销、零文件 I/O。
// 路径完全由环境变量给出 —— fixture 自身不认识任何项目/临时目录布局。
import * as fs from 'node:fs';

const LEDGER_ENV = 'MING_TEST_HOST_LEDGER';
const calls = Object.create(null);
const pending = [];

function record(port, args) {
  (calls[port] ??= []).push(args);
  const ledger = process.env[LEDGER_ENV];
  if (!ledger) return;
  try {
    fs.appendFileSync(ledger, port + '\t' + JSON.stringify(args) + '\n');
  } catch { /* 观测面尽力而为:文件不可写不改变宿主行为 */ }
}

export default {
  tick(args) {
    record('tick', args);
    return new Promise((resolve) => { pending.push({ port: 'tick', args, resolve }); });
  },
  slow(args) {
    record('slow', args);
    return new Promise((resolve) => { setTimeout(() => resolve(Number(args[0]) * 10), 20); });
  },
  sync_now(args) {
    record('sync_now', args);
    return Number(args[0]) * 10;
  },
  fast(args) {
    record('fast', args);
    // thenable ⇒ 即便已 resolve 也走一次挂起/恢复(ADR-030 §6.2:判定面 = thenable 与否)
    return Promise.resolve(Number(args[0]));
  },
  boom(args) {
    record('boom', args);
    throw new Error('boom from host');
  },
  bad_return(args) {
    record('bad_return', args);
    return undefined;
  },
  bad_int(args) {
    record('bad_int', args);
    return 1.5;
  },
  reject_port(args) {
    record('reject_port', args);
    return Promise.reject(new Error('reject from host'));
  },
  hang(args) {
    record('hang', args);
    return new Promise(() => { /* 永不 resolve */ });
  },
  status300() {
    record('status300', []);
    return 300;
  },
  status200() {
    record('status200', []);
    return 200;
  },
  ping(args) {
    record('ping', args);
    return args;
  },
};

// ---- 进程内观测面(CLI 子进程各持一份模块实例,互不影响)----
export function reset() {
  for (const k of Object.keys(calls)) delete calls[k];
  pending.length = 0;
}
export function callCount(port) { return calls[port]?.length ?? 0; }
export function callArgs(port) { return (calls[port] ?? []).map((a) => a.slice()); }
export function takePending(port) {
  const i = pending.findIndex((p) => p.port === port);
  return i < 0 ? null : pending.splice(i, 1)[0];
}
