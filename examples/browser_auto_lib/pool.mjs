// ============================================================================
// browser_auto_lib/pool.mjs —— 常驻 Chrome 池(一次进程跑多 plan,N 个 worker 复用)
// a resident Chrome pool: one driver process, N reusable browsers
//
// 定位 / Role:
//   单 plan 模式(browser_auto_cdp.mjs --script)每次调用起一个 Chrome、跑完就杀。
//   proc.exec 是「一次调用一个进程」的模型,跨调用保活不可能,所以复用只能发生在
//   **一次调用内部** —— 驱动必须支持一次跑多个 plan。本文件就是那个「一次调用」的
//   浏览器底座:
//
//     init()     启动 N 个常驻 Chrome(各自独立 user-data-dir),各开一条浏览器级
//                CDP 连接(只用来建/关 target)
//     acquire()  取一个空闲 worker(忙则等)
//     openPlan() 在该 worker 的 Chrome 里 Target.createTarget 开一个新 page,
//                并连一条**页面级** WebSocket 返回给 Runner 用
//     closePlan()只关这个 page(target),浏览器进程继续常驻
//     release()  归还 worker
//     destroy()  统一收尾(关浏览器、杀子进程、释放管道、删临时 profile)
//     runPool()  池模式入口:解析 plan → 起池/静态服务器 → 按车道调度(入口调用)
//
//   一个 plan = 一个页面;任务之间浏览器进程复用。这是本文件唯一的目标。
//   One plan = one page target; the browser process is reused across plans.
//
// ---------------------------------------------------------------------------
// 隔离与污染 / isolation and cross-task contamination(**必须知情,不是 bug**)
// ---------------------------------------------------------------------------
//   同一 worker 里先后跑的 plan 共用一个 Chrome 进程与一个 user-data-dir:
//   cookie、localStorage、sessionStorage(跨 page 不共享,但同 origin 的持久层共享)、
//   IndexedDB、HTTP 缓存都是 **profile 级**而不是 page 级的。所以后一个 plan 会看到
//   前一个 plan 留下的登录态/存储 —— page 隔离只隔离 DOM 与 JS 全局,不隔离存储。
//   本设计的已知取舍:
//     * --profile 未指定:每次进程用临时 profile(launchChrome 建、destroy 删),
//       污染面仅限本次进程内,进程结束即消失。
//     * --profile 指定 + pool-size 1:沿用该 profile(跨进程持久;与单 plan 模式一致),
//       污染同样跨进程持久。
//     * --profile 指定 + pool-size > 1:每个 worker 用 <profile>/pool-worker-<i>
//       子目录(同一个 user-data-dir 不能被两个 Chrome 进程同时占用),各 worker
//       的存储互不相通,但同一 worker 内的任务仍互相可见;且单 plan 模式在
//       <profile> 根目录攒下的登录态**不会**被池模式继承(除非把该目录作为某
//       worker 的目录)。
//   需要绝对干净的任务请用旧路径:USE_POOL=false / 每个 plan 一个进程。浏览器级
//   incognito browser context(Target.createBrowserContext)能真正隔离 cookie,
//   但那会改变「登录态复用」这一核心语义,本次不做,如实登记为未来选项。
//
//   Plans sharing one worker share one profile: cookies/localStorage/IndexedDB survive
//   between plans. Page-per-plan isolates the DOM, **not** storage. Without --profile
//   the profile is throw-away per process; with --profile it persists across runs.
//   Use one process per plan (USE_POOL=false) when a plan must start from a clean
//   profile. Browser-context isolation via Target.createBrowserContext is a future
//   option, deliberately not implemented here because it changes login reuse.
//
// ---------------------------------------------------------------------------
// CDP 连接形态 / connection layout(选型理由 / why this shape)
// ---------------------------------------------------------------------------
//   每个 worker:
//     1) 一条**浏览器级** WebSocket(/json/version 的 webSocketDebuggerUrl),
//        只用于 Target.createTarget / Target.closeTarget。
//     2) 每个 plan 一条**页面级** WebSocket(/devtools/page/<targetId>)。
//   为什么不用 Target.attachToTarget + sessionId 的多路复用:
//     Runner 与 CDP 客户端都是按「一条连接 = 一个页面」写的(事件监听、Runtime.evaluate
//     的 contextId、Page.addScriptToEvaluateOnNewDocument 等),直接复用现有页面级
//     连接 = 零改动、零会话路由 bug;会话多路复用需要在 CDP 层做 sessionId 分发,
//     而 worker 同一时刻只跑一个 plan,多路复用没有收益。Target 生命周期走浏览器级
//     连接,动作走页面级连接 —— 两层职责清晰,且 Runner 一行不用改。
//
//   A worker owns one browser-level connection for target lifecycle and one page-level
//   connection per plan. Runner/CDP already assume "one connection = one page", so
//   reusing them untouched is simpler and safer than sessionId multiplexing; a worker
//   runs one plan at a time, so multiplexing buys nothing.
//
// 依赖方向 / Dependency: pool → args / browser / cdp / server / script
//   动作执行(drivePage)与静态服务器收尾(closeStaticServer)由入口以 hooks 注入,
//   pool 不 import 入口(避免循环依赖);页面动作实现仍在 runner.mjs。
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';

import {
  sleep, oneLine, writeStderrSync, setWarnStreaming, flushWarnings, randInt,
} from './args.mjs';
import { launchChrome, pickUA, findBrowser, parseProxy } from './browser.mjs';
import { CDP } from './cdp.mjs';
import { startStaticServer } from './server.mjs';
import { loadScript } from './script.mjs';

/** 池大小硬上限 / hard cap on pool size */
export const MAX_POOL_SIZE = 8;

/** 把任意输入夹到 [1, MAX_POOL_SIZE];非数字回落 1 / clamp to [1, 8] */
export function clampPoolSize(n) {
  let size = Number(n);
  if (!Number.isFinite(size) || size < 1) size = 1;
  size = Math.trunc(size);
  if (size > MAX_POOL_SIZE) size = MAX_POOL_SIZE;
  return size;
}

/** 浏览器级调试地址 / browser-level websocket endpoint */
async function browserWsUrl(port) {
  const deadline = Date.now() + 15000;
  let last = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      const info = await res.json();
      if (info && info.webSocketDebuggerUrl) return info.webSocketDebuggerUrl;
    } catch (err) {
      last = err; // 端口还没起来 / endpoint not ready yet
    }
    await sleep(120);
  }
  throw new Error(
    '拿不到浏览器调试地址 / no browser websocket endpoint' +
    (last ? ': ' + oneLine(last?.message || last) : '')
  );
}

/** 兜底:从 /json/list 找指定 target 的页面地址 / authoritative page url by target id */
async function targetWsUrl(port, targetId) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`);
    const list = await res.json();
    const hit = list.find((t) => t.id === targetId && t.webSocketDebuggerUrl);
    return hit ? hit.webSocketDebuggerUrl : null;
  } catch {
    return null;
  }
}

/**
 * 一个常驻 worker(浏览器进程 + 浏览器级 CDP 连接 + 调度状态)。
 * One resident worker: browser process + browser-level CDP + scheduling state.
 * @typedef {object} PoolWorker
 * @property {number} index
 * @property {import('node:child_process').ChildProcess} child
 * @property {number} port
 * @property {string} userDataDir
 * @property {boolean} ephemeral
 * @property {string} browserWsUrl
 * @property {import('./cdp.mjs').CDP} cdp
 * @property {boolean} busy
 * @property {Array<{ plan: string, targetId: string, startedAt: number, endedAt: number | null, ok: boolean }>} tasks
 */

export class ChromePool {
  /**
   * @param {object} opts
   *   size        常驻 Chrome 数量(1..8)
   *   browserPath 浏览器可执行文件
   *   width/height/headless/proxy/locale/timezone  启动参数
   *   uaSpec      pickUA 的输入("random" / 固定串)
   *   profile     持久 profile 根目录(可选)
   */
  constructor(opts = {}) {
    this.size = clampPoolSize(opts.size);
    this.browserPath = opts.browserPath;
    this.width = opts.width;
    this.height = opts.height;
    this.headless = opts.headless;
    this.proxy = opts.proxy || null;
    this.locale = opts.locale;
    this.timezone = opts.timezone;
    this.uaSpec = opts.uaSpec;
    this.profile = opts.profile || null;
    /** @type {PoolWorker[]} */
    this.workers = [];
    this.destroyed = false;
  }

  /** 启动全部 worker;失败时把已启动的收干净再抛 / launch all, clean partials on error */
  async init() {
    try {
      for (let i = 0; i < this.size; i++) {
        this.workers.push(await this.launchWorker(i));
        writeStderrSync(
          `[browser_auto_cdp] pool worker ${i} ready / 就绪: port=${this.workers[i].port}` +
          (this.workers[i].userDataDir ? ` profile=${this.workers[i].userDataDir}` : '')
        );
      }
      return this;
    } catch (err) {
      await this.destroy();
      throw err;
    }
  }

  /** @param {number} index @returns {Promise<PoolWorker>} */
  async launchWorker(index) {
    // 一个 user-data-dir 只能被一个 Chrome 进程占用:持久 profile + 多 worker 时
    // 每个 worker 落到独立子目录。
    // One Chrome per user-data-dir: persistent profile + N workers -> per-worker dirs.
    let profileDir = this.profile;
    if (profileDir && this.size > 1) profileDir = path.join(profileDir, 'pool-worker-' + index);

    const chrome = await launchChrome({
      browserPath: this.browserPath,
      width: this.width,
      height: this.height,
      headless: this.headless,
      ua: pickUA(this.uaSpec),
      proxy: this.proxy,
      locale: this.locale,
      timezone: this.timezone,
      profileDir,
    });

    let cdp = null;
    try {
      const ws = await browserWsUrl(chrome.port);
      cdp = new CDP(ws);
      await cdp.connect();
    } catch (err) {
      // 起了一半的 worker 自己收拾:不能把半启的 Chrome 留给 destroy(它还没进数组)
      try { chrome.child.kill(); } catch { /* ignore */ }
      try { chrome.child.stdout?.destroy(); } catch { /* ignore */ }
      try { chrome.child.stderr?.destroy(); } catch { /* ignore */ }
      try { chrome.child.unref?.(); } catch { /* ignore */ }
      if (chrome.ephemeral) {
        try { fs.rmSync(chrome.userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
      }
      throw err;
    }

    return {
      index,
      child: chrome.child,
      port: chrome.port,
      userDataDir: chrome.userDataDir,
      ephemeral: chrome.ephemeral,
      browserWsUrl: cdp.wsUrl,
      cdp,              // 浏览器级连接:只用于 target 生命周期
      busy: false,
      tasks: [],        // { plan, targetId, startedAt, endedAt, ok } —— 观测用
    };
  }

  /**
   * 取空闲 worker(忙则轮询等待;全部死亡则具名失败)
   * @returns {Promise<PoolWorker>}
   */
  async acquire() {
    const deadline = Date.now() + 10 * 60 * 1000; // 兜底,防止调用方泄漏 worker 后永久挂住
    for (;;) {
      if (this.destroyed) throw new Error('池已销毁 / pool destroyed');
      const free = this.workers.find((w) => !w.busy && w.child.exitCode === null);
      if (free) {
        free.busy = true;
        return free;
      }
      if (this.workers.length > 0 && this.workers.every((w) => w.child.exitCode !== null)) {
        throw new Error('池内所有 Chrome 已退出 / all pool workers exited');
      }
      if (Date.now() > deadline) throw new Error('等待空闲 worker 超时 / acquire timeout');
      await sleep(50);
    }
  }

  /**
   * 归还 worker(页面已由 closePlan 关掉)/ return a worker after its page is closed
   * @param {PoolWorker | null} worker
   * @returns {void}
   */
  release(worker) {
    if (worker) worker.busy = false;
  }

  /**
   * 在指定 worker 的浏览器里新开一个 page,并连上它的页面级 WebSocket。
   * 返回 { targetId, cdp }。失败时尽量把刚建的 target 关掉。
   */
  /**
   * @param {PoolWorker} worker
   * @returns {Promise<{ targetId: string, cdp: import('./cdp.mjs').CDP }>}
   */
  async openPlan(worker) {
    const created = await worker.cdp.send('Target.createTarget', { url: 'about:blank' }, 15000);
    const targetId = created.targetId;
    let cdp = null;
    try {
      // Chrome 的 page target 调试入口是固定形态,不必再查 /json/list
      cdp = new CDP(`ws://127.0.0.1:${worker.port}/devtools/page/${targetId}`);
      try {
        await cdp.connect();
      } catch (firstErr) {
        // 少数版本/代理形态下直连失败:回到 /json/list 取官方地址再试一次
        cdp.close();
        const alt = await targetWsUrl(worker.port, targetId);
        if (!alt) throw firstErr;
        cdp = new CDP(alt);
        await cdp.connect();
      }
      return { targetId, cdp };
    } catch (err) {
      try { cdp?.close(); } catch { /* ignore */ }
      try { await worker.cdp.send('Target.closeTarget', { targetId }, 5000); } catch { /* ignore */ }
      throw err;
    }
  }

  /**
   * 只关页面 target;浏览器进程保持常驻 / close the page target only
   * @param {PoolWorker} worker
   * @param {{ targetId: string, cdp?: import('./cdp.mjs').CDP } | null} page
   * @returns {Promise<void>}
   */
  async closePlan(worker, page) {
    if (!page) return;
    try { page.cdp?.close(); } catch { /* already gone */ }
    try { await worker.cdp.send('Target.closeTarget', { targetId: page.targetId }, 5000); }
    catch { /* target 已随页面崩溃消失 / target already gone */ }
  }

  /** 全量收尾:优雅关浏览器 → 杀进程 → 释放管道 → 删临时 profile */
  async destroy() {
    if (this.destroyed && this.workers.length === 0) return;
    this.destroyed = true;
    const workers = this.workers;
    this.workers = [];
    for (const w of workers) {
      // Browser.close 会先把 cookie/storage 刷盘;直接 kill 会丢持久态
      try { await w.cdp?.send('Browser.close', {}, 5000); } catch { /* already gone */ }
    }
    await sleep(300);
    for (const w of workers) {
      try { w.cdp?.close(); } catch { /* ignore */ }
      try { w.child.kill(); } catch { /* ignore */ }
    }
    await sleep(300);
    for (const w of workers) {
      // 管道句柄必须显式释放,否则父进程事件循环会一直挂着等 fd
      try { w.child.stdout?.destroy(); } catch { /* ignore */ }
      try { w.child.stderr?.destroy(); } catch { /* ignore */ }
      try { w.child.unref?.(); } catch { /* ignore */ }
      if (w.ephemeral) {
        try { fs.rmSync(w.userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 池编排 / pool orchestration:一次进程跑多个 plan
//
//   入口只负责装配:把「页面执行原语」(drivePage)与「静态服务器收尾」
//   (closeStaticServer)作为 hooks 注入。pool 不 import 入口(避免循环依赖),
//   也不重复实现页面动作与服务器收尾。
//   The entry injects the page-execution primitive and the static-server teardown
//   as hooks; this module keeps pool lifecycle, plan resolution and scheduling.
// ---------------------------------------------------------------------------

/** 观测用日志:只在 MING_CDP_POOL_TRACE=1 时输出(含 worker 端口与任务区间) */
function poolTrace(opts, msg) {
  if (!opts.poolTrace) return;
  writeStderrSync(`[browser_auto_cdp] pool: ${msg} at=${Date.now() - opts.poolT0}ms`);
}

function planBaseName(planPath) {
  return path.basename(planPath, path.extname(planPath));
}

function outPathFor(planPath, outDir) {
  if (!outDir) return '';
  const joined = path.join(outDir, planBaseName(planPath) + '.json');
  // 与 plan 路径同口径:输出也用 /,JSON 在 Windows/Linux 上可移植
  return path.sep === '\\' ? joined.split('\\').join('/') : joined;
}

/**
 * 解析 --plans / --plan-dir。--plan-dir 只取 *.txt,按文件名排序(确定性)。
 * Resolve the plan list; --plan-dir keeps *.txt sorted by filename.
 */
function resolvePlans(args) {
  if (args.plans !== undefined && args['plan-dir'] !== undefined) {
    throw new Error('--plans 与 --plan-dir 互斥 / --plans and --plan-dir are mutually exclusive');
  }

  let plans = [];
  if (args.plans !== undefined) {
    if (typeof args.plans !== 'string') {
      throw new Error('--plans 需要逗号分隔的 plan 列表 / --plans needs a comma-separated list');
    }
    plans = String(args.plans).split(',').map((s) => s.trim()).filter(Boolean);
    if (!plans.length) throw new Error('--plans 为空 / empty --plans list');
  } else if (args['plan-dir'] !== undefined) {
    const dir = String(args['plan-dir']);
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      throw new Error(
        `--plan-dir 读取失败 / cannot read --plan-dir "${dir}": ${oneLine(err?.message || err)}`
      );
    }
    const names = entries
      .filter((e) => e.isFile() && /\.txt$/i.test(e.name))
      .map((e) => e.name)
      .sort();
    // 统一用 / 连接:Windows 的 path.join 会给反斜杠,而调用方(Ming)按
    // "plans/→out/" 映射结果文件;统一分隔符让 plan 路径在 JSON 里可移植。
    // Join with "/" so the plan path stays portable and "plans/ -> out/" mapping
    // works on Windows too (Node accepts "/" everywhere).
    plans = names.map((n) => {
      const joined = path.join(dir, n);
      return path.sep === '\\' ? joined.split('\\').join('/') : joined;
    });
    if (!plans.length) throw new Error(`--plan-dir 下没有 *.txt / no *.txt in --plan-dir "${dir}"`);
  } else {
    throw new Error('缺少 --plans 或 --plan-dir / need --plans <a.txt,b.txt> or --plan-dir <DIR>');
  }

  // --out-dir 按 basename 命名;重名会互相覆盖 —— 直接拒绝,绝不静默丢结果。
  // Out files are named by basename; reject duplicates instead of silently clobbering.
  const seen = new Map();
  for (const p of plans) {
    const b = planBaseName(p);
    if (seen.has(b) && seen.get(b) !== p) {
      throw new Error(`plan basename 重复 / duplicate plan basename "${b}": ${seen.get(b)} vs ${p}`);
    }
    seen.set(b, p);
  }
  return plans;
}

/**
 * 跑一个 plan:每个 attempt 新开一个 page(浏览器进程不动),失败按 --retries 重试。
 * 单个 plan 的任何失败都不会抛出到调用方 —— 只体现在返回值里,保证其它 plan 继续。
 * Run one plan: a fresh page per attempt, retries per --retries. A plan failure never
 * escapes to the caller, so the other plans keep going.
 */
async function runPoolPlan(pool, planPath, opts, baseUrl, outPath, drivePage) {
  const started = Date.now();
  const label = path.basename(planPath);
  const totalAttempts = Math.max(1, opts.retries);

  let actions = null;
  let loadErr = null;
  try {
    actions = loadScript(planPath);
    if (!actions.length) loadErr = new Error('动作脚本为空 / empty action script');
  } catch (err) {
    loadErr = err;
  }

  let payload = null;
  let lastErr = loadErr;
  let lastTaskOpts = null;
  let worker = null;

  if (!loadErr) {
    // acquire 放在 try 外:池级故障(无存活 worker)应当让整次调用失败,而不是
    // 被当成某个 plan 的失败静默吞掉。
    worker = await pool.acquire();
    poolTrace(opts, `worker ${worker.index} port=${worker.port} plan=${label} acquired`);
    try {
      for (let attempt = 1; attempt <= totalAttempts; attempt++) {
        // 每次尝试一份浅拷贝:blockTypesActive 是逐页状态,并发任务不能共用
        const taskOpts = { ...opts, blockTypesActive: [], out: null };
        lastTaskOpts = taskOpts;
        const ua = pickUA(opts.ua);
        let page = null;
        try {
          page = await pool.openPlan(worker);
          poolTrace(opts, `worker ${worker.index} port=${worker.port} plan=${label} page-start target=${page.targetId}`);
          payload = await drivePage(taskOpts, actions, page.cdp, baseUrl, ua);
          payload.attempts = attempt;
          break;
        } catch (err) {
          lastErr = err;
          // 与单 plan 模式同款:每次失败立刻把根因写进 stderr,上层超时杀进程时也拿得到
          writeStderrSync(
            `[browser_auto_cdp] ${planPath} 第 ${attempt}/${totalAttempts} 次尝试失败 / attempt failed: ` +
            oneLine(err?.message || err)
          );
          setWarnStreaming(true);
          flushWarnings();
          if (err?.noRetry) break; // 配置类错误,重试无意义 / config error, retry won't help
          if (attempt >= totalAttempts) break;
          await sleep(opts.backoff * attempt + randInt(0, 500));
        } finally {
          if (page) {
            poolTrace(opts, `worker ${worker.index} port=${worker.port} plan=${label} page-end target=${page.targetId}`);
            await pool.closePlan(worker, page);
          }
        }
      }
    } finally {
      // worker.tasks 只用于事后观察(page 区间与成功与否)
      worker.tasks.push({ plan: planPath, startedAt: started, endedAt: Date.now(), ok: !!payload?.ok });
      pool.release(worker);
    }
  }

  if (!payload) {
    payload = {
      ok: false,
      attempts: loadErr ? 0 : totalAttempts,
      error: String(lastErr?.message || lastErr || 'no error message'),
      blockTypes: opts.blockTypes,
      blockTypesActive: lastTaskOpts ? lastTaskOpts.blockTypesActive : [],
      blockActive: !!(lastTaskOpts && lastTaskOpts.blockTypesActive.length > 0),
      steps: lastErr?.steps || [],
    };
  }

  // 单个 plan 的完整结果只落盘(成功/失败都写:失败 payload 也有 error/steps,
  // 且能覆盖上一轮的旧成功文件,避免把旧结果误读成这次成功)。
  // 写盘失败只让**这个** plan 标记失败:异常不能逃出 Promise.all,否则一条车道
  // 的磁盘错误会终止整次池调用(其它车道的结果全部丢失)。
  // Full result goes to disk for both success and failure; a write failure fails only
  // this plan (never rejects Promise.all, which would kill every other lane).
  if (outPath) {
    try {
      const abs = path.resolve(outPath);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, JSON.stringify(payload));
    } catch (err) {
      const why = oneLine(err?.message || err);
      payload = {
        ...payload,
        ok: false,
        error: '写结果文件失败 / cannot write out file: ' + why,
      };
      writeStderrSync(
        `[browser_auto_cdp] ${planPath} 写结果文件失败 / out-file write failed: ${why}`
      );
    }
  }

  return {
    plan: planPath,
    ok: !!payload.ok,
    title: payload.title || '',
    url: payload.url || '',
    stepCount: Number.isFinite(payload.stepCount) ? payload.stepCount : (payload.steps?.length || 0),
    errorCount: Number.isFinite(payload.errorCount) ? payload.errorCount : 0,
    outPath,
    ms: Date.now() - started,
  };
}

/**
 * 池模式主流程:解析 plan → 起 min(poolSize, planCount) 个 worker(一次一个静态
 * 服务器)→ 按车道跑完。输出 poolSize 报请求值,实际启动数写 stderr。
 * hooks: { drivePage, closeStaticServer } 由入口注入。
 * Pool entry point; the entry injects page execution and server teardown.
 */
export async function runPool(opts, args, hooks) {
  const { drivePage, closeStaticServer } = hooks;
  const t0 = Date.now();
  opts.poolT0 = t0;
  const plans = resolvePlans(args);

  // 实际启动数 = min(poolSize, planCount):plan 少时不为空位起 Chrome。
  // 输出里的 poolSize 仍报**请求值**(clamp 后的既有权语义不变),实际启动数写 stderr。
  // Launch min(poolSize, plans); keep reporting the requested poolSize unchanged and
  // state the actual launched count on stderr.
  const requestedPoolSize = clampPoolSize(opts.poolSize);
  const launchedPoolSize = Math.min(requestedPoolSize, plans.length);

  // 没有 plan 就一个 Chrome 都不起 / no plans -> launch no Chrome at all.
  if (plans.length === 0) {
    writeStderrSync('[browser_auto_cdp] pool: 没有 plan,不启动 Chrome / no plans, no Chrome launched');
    return { ok: true, poolSize: requestedPoolSize, plans: [], totalMs: Date.now() - t0 };
  }

  const outPaths = plans.map((p) => outPathFor(p, opts.outDir));
  const browserPath = findBrowser(opts.browser, opts.chrome);
  const proxy = parseProxy(opts.proxy);

  const pool = new ChromePool({
    size: launchedPoolSize,
    browserPath,
    width: opts.width,
    height: opts.height,
    headless: opts.headless,
    uaSpec: opts.ua,
    proxy,
    locale: opts.locale,
    timezone: opts.timezone,
    profile: opts.profile,
  });

  let staticSrv = null;
  const results = new Array(plans.length);

  writeStderrSync(
    `[browser_auto_cdp] pool: poolSize=${requestedPoolSize} planCount=${plans.length} ` +
    `→ launching ${launchedPoolSize} worker(s) / 实际启动数 = min(pool-size, plan 数)`
  );

  try {
    // 整个进程共享一个静态服务器实例;{{BASE}} 对所有 plan 生效
    // One static server for the whole process; {{BASE}} is shared by every plan.
    if (opts.serve) {
      staticSrv = await startStaticServer(path.resolve(opts.serve), opts.servePort || 0);
    }

    await pool.init();
    poolTrace(opts, `ready size=${pool.size} ports=${pool.workers.map((w) => w.port).join(',')}`);

    // 调度:min(poolSize, plans) 条"车道",每条车道反复 acquire → 跑一个 plan → 归还。
    // 一个 plan 失败只影响它自己的结果,车道继续取下一个。
    // min(poolSize, plans) lanes; each lane acquires a worker, runs one plan, releases.
    let next = 0;
    const lane = async () => {
      for (;;) {
        const i = next++;
        if (i >= plans.length) return;
        results[i] = await runPoolPlan(pool, plans[i], opts, staticSrv ? staticSrv.base : '', outPaths[i], drivePage);
      }
    };
    const lanes = [];
    for (let i = 0; i < Math.min(pool.size, plans.length); i++) lanes.push(lane());
    await Promise.all(lanes);
  } finally {
    await pool.destroy();
    await closeStaticServer(staticSrv);
  }

  const failures = results.filter((r) => r && !r.ok);
  const payload = {
    ok: failures.length === 0,
    // 报请求值(调用方配置口径);实际启动数见上面的 stderr 行。
    poolSize: requestedPoolSize,
    plans: results,
    totalMs: Date.now() - t0,
  };
  // 只增字段:顶层失败摘要(stderr 根因行要用),逐 plan 的根因在各自结果文件里
  if (failures.length) {
    payload.error = `${failures.length}/${plans.length} 个 plan 失败 / plan(s) failed: ` +
      failures.map((r) => r.plan).join(', ');
  }
  return payload;
}
