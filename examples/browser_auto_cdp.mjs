#!/usr/bin/env node
// ============================================================================
// browser_auto_cdp.mjs —— 可脚本化的 Chrome DevTools Protocol 驱动
//                          Scriptable CDP driver
//
// 定位 / Role:
//   Ming 没有 WebSocket / DOM / 异步语法,所以"浏览器那一半"放在这里。
//   Ming 用 proc.exec 拉起本文件,传给它一份**动作脚本**(逐行 DSL)+ 一组启动参数,
//   本文件按脚本一步步驱动 Chrome,最后把每步结果打成一行 JSON 返回。
//
//   Ming has no WebSocket, DOM or async syntax, so the browser half lives here.
//   Ming writes a line-based action script, launches this file through proc.exec,
//   and gets one JSON line back describing every step.
//
// 依赖 / Dependencies:
//   零第三方依赖。Node >= 22(全局 WebSocket / fetch)+ 本机 Chrome 或 Edge。
//   Zero third-party deps: Node >= 22 for global WebSocket/fetch, plus Chrome/Edge.
//
// 用法 / Usage:
//   node browser_auto_cdp.mjs --script plan.txt [--headless true]
//        [--browser chrome|edge] [--width 1440] [--height 900]
//        [--timeout 30000] [--nav-timeout 45000] [--retries 3] [--backoff 2000]
//        [--ua random|"Mozilla/..." ] [--locale zh-CN] [--timezone Asia/Shanghai]
//        [--proxy http://user:pass@host:port] [--slow-mo 0]
//        [--block image,font,media] [--jitter 200,900]
//                                     资源类型大小写不敏感,归一化为 CDP 枚举
//                                     (Image/Font/Media/Script/XHR/...);未知值
//                                     stderr 告警并跳过。本机 Chrome 的 fetch
//                                     过滤器没实现的枚举值(如 TextTrack /
//                                     WebSocket / Prefetch)逐个告警剔除后重装,
//                                     其余类型照常拦截;全部被拒 → exit 1。
//                                     --block values are case-insensitive and get
//                                     normalized to CDP's ResourceType enum; unknown
//                                     values warn on stderr and are skipped. Enum
//                                     values this Chrome's fetch filter does not
//                                     implement are dropped one by one (warning each)
//                                     and the rest stays blocking; if none survive,
//                                     the run fails with exit 1.
//                                     退出码是唯一成功判据:重试中途成功时 exit 0,
//                                     但 stderr 仍留有更早的 attempt 行(不是失败)。
//                                     The exit code is the sole success signal: a
//                                     successful retry exits 0 while stderr still
//                                     carries earlier attempt lines.
//        [--profile <dir>]            持久 user-data-dir(复用会话;不删)
//        [--out <path>]               完整结果 JSON 落盘(批量时每 URL 一份)
//        [--serve <dir>]              内置静态服务器根目录(演示页跑在 http://)
//        [--serve-port <n>]           服务器端口,0 = 随机
//        [--scroll-idle-rounds <n>]   无限滚动判停:连续 N 轮无新接口即停(默认 2)
//                                     scrollLoad stop rule: N idle rounds (default 2)
//
//        ---- 常驻池模式 / resident pool mode(一次进程跑多个 plan)----
//        [--plans <a.txt,b.txt,...>]  逗号分隔的 plan 列表
//        [--plan-dir <DIR>]           DIR 下 *.txt 按文件名排序执行
//        [--pool-size N]             常驻 Chrome 数,默认 1,上限 8
//        [--out-dir DIR]              每个 plan 的完整结果写 DIR/<planBaseName>.json
//        池模式与 --script 互斥(同时给出直接报错,绝不静默忽略其中一边)。
//        --plans 与 --plan-dir 互斥。无 --out-dir 时结果只留在 stdout 的一行摘要里。
//        stdout 一行 JSON:
//          { ok, poolSize, plans:[{plan,ok,title,url,stepCount,errorCount,outPath,ms}],
//            totalMs }
//        失败时顶层额外带 error(只增字段)。单个 plan 的完整结果(含 steps/summary)
//        只写 --out-dir 下的文件,避免 stdout 爆炸。
//        同一个 worker 内的多个 plan 共享 profile 的 cookie/localStorage —— 这是
//        本设计的已知取舍,详见 browser_auto_lib/pool.mjs 文件头。
//        Pool mode is mutually exclusive with --script; per-plan full results go to
//        --out-dir files, stdout carries only the summary line. Plans sharing one
//        worker share that worker's profile storage (documented trade-off).
//        MING_CDP_POOL_TRACE=1 时 stderr 打印每个 worker 的端口与任务区间。
//        Set MING_CDP_POOL_TRACE=1 for per-worker port / task-interval trace lines.
//
// 动作脚本语法 / Action script grammar(每行一个动作, `//` 开头是注释):
//   goto <url> [waitUntil]              打开网址,默认等到网络空闲
//   waitFor <sel> [visible|attached|hidden|detached] [timeoutMs]
//   waitGone <sel> [timeoutMs]          等元素消失(常见于 loading 遮罩)
//   click <sel> [timeoutMs]             点击(自动等待可交互)
//   dblclick <sel>
//   fill <sel> <text...>                清空后填值
//   type <sel> <text...> [delayMs]      逐字符输入(更像真人)
//   press <key> [sel]                   按键,如 Enter / Control+A
//   hover <sel>
//   select <sel> <value>
//   scroll bottom|top [times]           滚到底/顶
//   scroll by <px> [times]
//   scroll to <sel>
//   wait <ms>                           固定等待
//   jitter                              随机延时(反爬用,范围由 --jitter 给)
//   dialog accept|dismiss [promptText]  JS 弹窗策略(alert/confirm/prompt)
//   frame <sel>                         进入 iframe,后续动作都在里面
//   frame --main                        回到主文档
//   extract <sel> [text] [html] [attrs] [links] [rows] [attr:NAME]
//   screenshot <path> [full|viewport]
//   pdf <path> [A4|Letter] [landscape]
//   eval <js表达式>                      在页面里求值,返回 JSON
//   expectText <sel> <substr>           断言元素文本包含子串
//   sleepUntilSelector ...              同 waitFor(别名)
//
//   --- 接口直取 / API capture ---
//   listen <url子串>                     注册要捕获的响应(必须在触发它的动作之前)
//   waitApi <url子串> [timeoutMs]        等一条未消费的命中响应,返回解析后的 JSON
//   dumpApi                             返回全部已捕获响应(含 json / bodyLength)
//   paginate <nextSel> <apiPattern> [n] 翻页:按钮可见就点,等新接口,收集 items;
//                                       按钮消失即停(n 只是兜底上限)
//
//   --- 登录态 / login state ---
//   cookies save <file>                 导出全部 cookie 为 JSON
//   cookies load <file>                 把 JSON 里的 cookie 注入当前会话
//
//   `goto {{BASE}}/x.html` 会被替换成内置服务器的 http://127.0.0.1:PORT/x.html
// ============================================================================

//
// 实现布局 / Implementation layout(ADR-026):
//   本入口只做装配与编排(main / runOnce / drivePage / finish);实现按职责拆到
//   browser_auto_lib/{args,cdp,browser,server,script,runner,pool}.mjs(池编排在 pool)。
//   分发时必须「入口文件 + browser_auto_lib/ 目录」一起复制(C-1)。
//   This entry keeps orchestration only; the implementation lives in
//   browser_auto_lib/. Ship the entry together with that directory.
//
import fs from 'node:fs';
import path from 'node:path';

import {
  parseArgs, toBool, toInt, oneLine, warn, flushWarnings,
  writeFdSync, writeStderrSync, setWarnStreaming, sleep, randInt,
} from './browser_auto_lib/args.mjs';
import { CDP, normalizeBlockTypes, installResourceBlocking } from './browser_auto_lib/cdp.mjs';
import {
  findBrowser, pickUA, parseProxy, launchChrome, pageWsUrl, STEALTH_SCRIPT,
} from './browser_auto_lib/browser.mjs';
import { startStaticServer } from './browser_auto_lib/server.mjs';
import { loadScript } from './browser_auto_lib/script.mjs';
import { Runner, collectArtifacts } from './browser_auto_lib/runner.mjs';
import { runPool, MAX_POOL_SIZE } from './browser_auto_lib/pool.mjs';

// ---------------------------------------------------------------------------
// 6. 执行一个已连接的页面 / run one plan on an already-attached page
//    单 plan 模式与池模式共用:cdp 是**页面级**连接(单 plan = 启动时的页面,
//    池模式 = Target.createTarget 新建的页面)。本函数不管浏览器生命周期,
//    也从不关闭连接 —— 由调用方决定页面之后怎么处理。
//    Shared by single-plan and pool mode. The CDP handle is a page-level connection;
//    this function never closes it and never touches browser lifecycle.
// ---------------------------------------------------------------------------

/**
 * @param {Record<string, any>} opts
 * @param {import('./browser_auto_lib/script.mjs').Action[]} actions
 * @param {import('./browser_auto_lib/cdp.mjs').CDP} cdp
 * @param {string} baseUrl
 * @param {string} ua
 * @returns {Promise<any>}
 */
async function drivePage(opts, actions, cdp, baseUrl, ua) {
  const runner = new Runner(cdp, opts);
  runner.baseUrl = baseUrl || '';
  await runner.init();

  // 反爬注入:改 UA / 语言 / 时区(在导航前设置)
  await cdp.send('Network.setUserAgentOverride', {
    userAgent: ua,
    acceptLanguage: opts.locale,
    platform: 'Win32',
  }).catch(() => {});
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: opts.timezone }).catch(() => {});
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: '(' + STEALTH_SCRIPT.toString() + ')()',
  }).catch(() => {});

  // 资源拦截:挡掉图片/字体/媒体,显著加快加载。协议的归一化/逐类型剔除在
  // cdp.installResourceBlocking 内(入口只负责把结果写回 payload)。
  // Resource blocking lives in cdp.installResourceBlocking; the entry only records
  // the installed types into the payload.
  if (opts.blockTypes.length) {
    const enabled = await installResourceBlocking(cdp, opts.blockTypes);
    opts.blockTypesActive = enabled.active;
  }

  const steps = [];
  for (let i = 0; i < actions.length; i++) {
    const step = actions[i];
    try {
      const { result, ms } = await runner.runAction(step);
      steps.push({ i: i + 1, op: step.op, ok: true, ms, result });
    } catch (err) {
      steps.push({ i: i + 1, op: step.op, ok: false, error: String(err.message || err) });
      throw Object.assign(new Error(`第 ${i + 1} 步失败 / step ${i + 1} (${step.op}): ${err.message}`), { steps });
    }
  }

  // 收尾读页面信息前先回主文档,否则可能读到 iframe 的 title
  // Return to the main frame before reading page-level info.
  await runner.exitFrame().catch(() => {});
  const title = await runner.evalInFrame('document.title').catch(() => '');
  const finalUrl = await runner.evalInFrame('location.href').catch(() => '');
  const uaSeen = await runner.evalInFrame('navigator.userAgent').catch(() => '');

  const artifacts = collectArtifacts(steps);
  // 扁平摘要:给 Ming 侧拼 CSV 用,免得它钻嵌套数组
  // Flat summary so the Ming side can build CSV rows without walking nested arrays.
  const textLen = steps.reduce(
    (n, s) => n + (typeof s.result?.text === 'string' ? s.result.text.length : 0),
    0
  );
  // 翻页 / 滚动加载统计
  const paged = steps.filter((s) => s.ok && s.op === 'paginate');
  const pages = paged.reduce((n, s) => n + (s.result?.pages || 0), 0);
  const pageItems = paged.reduce((n, s) => n + (s.result?.itemCount || 0), 0);
  const scrolled = steps.filter((s) => s.ok && s.op === 'scrollLoad');
  const scrollRounds = scrolled.reduce((n, s) => n + (s.result?.rounds || 0), 0);
  const scrollItems = scrolled.reduce((n, s) => n + (s.result?.itemCount || 0), 0);

  const summary = {
    url: finalUrl,
    title,
    ok: true,
    steps: steps.length,
    errors: runner.pageErrors.length,
    textLen,
    apiCount: runner.apiCaptures.length,
    pages,
    pageItems,
    scrollRounds,
    scrollItems,
    shotBytes: artifacts.screenshot?.bytes || 0,
    pdfBytes: artifacts.pdf?.bytes || 0,
    cookieFile: opts.cookieFile || '',
  };

  return {
    ok: true,
    title,
    url: finalUrl,
    userAgent: uaSeen,
    headless: opts.headless,
    browser: opts.browser,
    blockTypes: opts.blockTypes, // 归一化后的 CDP 枚举(只增字段,不改既有)
    blockTypesActive: opts.blockTypesActive, // 实际装上的(协议不认的已剔除)
    blockActive: opts.blockTypesActive.length > 0, // 拦截到底有没有生效
    stepCount: steps.length,
    summary,
    steps,
    dialogs: runner.dialogs,
    pageErrors: runner.pageErrors.slice(0, 20),
    errorCount: runner.pageErrors.length,
    artifacts,
  };
}

/**
 * 静态服务器收尾(单 plan 的 finally 与池模式共用)/ close the shared static server
 * @param {{ server: import('node:http').Server } | null} staticSrv
 * @returns {Promise<void>}
 */
async function closeStaticServer(staticSrv) {
  if (!staticSrv) return;
  // 残留 keep-alive 连接会让 close 的回调永远不来 —— 进程悬挂,上层超时。
  // 先掐掉连接,再给 close 留一个上限,绝不无限等。
  // Leftover keep-alive sockets can keep close() from ever calling back, hanging
  // the whole process; drop the connections and bound the wait.
  await new Promise((resolve) => {
    try { staticSrv.server.closeAllConnections?.(); } catch { /* ignore */ }
    const timer = setTimeout(resolve, 1500);
    timer.unref?.();
    try { staticSrv.server.close(() => { clearTimeout(timer); resolve(); }); }
    catch { clearTimeout(timer); resolve(); }
  });
}

// ---------------------------------------------------------------------------
// 6.1 单 plan:启动 → 执行脚本 → 重试 × 收尾 / single-plan orchestration
// ---------------------------------------------------------------------------

/**
 * @param {Record<string, any>} opts
 * @param {import('./browser_auto_lib/script.mjs').Action[]} actions
 * @returns {Promise<any>}
 */
async function runOnce(opts, actions) {
  // 每次尝试都从"没装上任何拦截"开始:opts 在重试之间是同一个对象,若上一轮装上了
  // 拦截、这一轮在装配前就失败(启动/attach 失败),残留列表会让失败 payload 报
  // blockActive:true —— 本轮根本没装。
  // Reset per attempt: opts is shared across retries, so a list left over from a
  // previous attempt would make a pre-install failure report blockActive:true.
  opts.blockTypesActive = [];

  const browserPath = findBrowser(opts.browser, opts.chrome);
  const ua = pickUA(opts.ua);
  const proxy = parseProxy(opts.proxy);

  /** @type {import('./browser_auto_lib/browser.mjs').ChromeHandle | null} */
  let chrome = null;
  /** @type {import('./browser_auto_lib/cdp.mjs').CDP | null} */
  let cdp = null;
  /** @type {{ server: import('node:http').Server, port: number, base: string } | null} */
  let staticSrv = null;

  try {
    // 可选的本地静态服务器:让演示页跑在 http:// 上(cookie / XHR 才真实)
    // Optional local static server so the demo runs on real http://.
    if (opts.serve) {
      staticSrv = await startStaticServer(path.resolve(opts.serve), opts.servePort || 0);
    }

    chrome = await launchChrome({
      browserPath,
      width: opts.width,
      height: opts.height,
      headless: opts.headless,
      ua, proxy,
      locale: opts.locale,
      timezone: opts.timezone,
      profileDir: opts.profile,
    });

    const wsUrl = await pageWsUrl(chrome.port);
    cdp = new CDP(wsUrl);
    await cdp.connect();

    const payload = await drivePage(opts, actions, cdp, staticSrv ? staticSrv.base : '', ua);

    // --out:把完整结果落一个文件(批量采集时每个 URL 一份,便于事后取用)
    // --out drops the full result to a file (one per URL when batched).
    if (opts.out) {
      const abs = path.resolve(opts.out);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, JSON.stringify(payload));
    }

    return payload;
  } finally {
    // 先优雅关闭:Browser.close 会让 Chrome 把 cookie / storage 刷到磁盘,
    // 直接 kill 会丢掉这些落盘动作,持久 profile 就存不住登录态。
    // Close gracefully first: Browser.close flushes cookies/storage to disk;
    // a hard kill loses that, which would break persistent login state.
    try { await cdp?.send('Browser.close', {}, 5000); } catch { /* 已经退了 / already gone */ }
    await sleep(400);
    try { cdp?.close(); } catch { /* ignore */ }
    if (chrome) {
      try { chrome.child.kill(); } catch { /* ignore */ }
      await sleep(300);
      // 管道句柄必须显式释放:子进程若没立刻退干净,父进程的事件循环会一直挂着
      // 等这个 fd,结果是"结果已经算出来了但进程不退",上层只能超时 kill 拿 SIGTERM。
      // Release the pipe handles explicitly: a Chrome that has not fully exited keeps
      // the parent's event loop alive on this fd, so the process never ends by itself
      // and the caller can only time out and SIGTERM it.
      try { chrome.child.stdout?.destroy(); } catch { /* ignore */ }
      try { chrome.child.stderr?.destroy(); } catch { /* ignore */ }
      try { chrome.child.unref?.(); } catch { /* ignore */ }
      // 持久 profile 不删(下次还要复用登录态)/ keep a persistent profile
      if (chrome.ephemeral) {
        try { fs.rmSync(chrome.userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
      }
    }
    await closeStaticServer(staticSrv);
  }
}

/** @returns {Promise<any>} */
async function main() {
  const args = parseArgs(process.argv);

  const opts = {
    headless: toBool(args.headless, true),
    browser: String(args.browser || 'chrome').toLowerCase(),
    chrome: args.chrome ? String(args.chrome) : null,
    profile: args.profile ? String(args.profile) : null,   // 持久 profile 目录
    out: args.out ? String(args.out) : null,               // 结果 JSON 落盘路径
    cookieFile: args['cookie-file'] ? String(args['cookie-file']) : null,
    serve: args.serve ? String(args.serve) : null,         // 内置静态服务器根目录
    servePort: toInt(args['serve-port'], 0),               // 0 = 随机端口
    scrollIdleRounds: Math.max(1, toInt(args['scroll-idle-rounds'], 2)), // 连续空轮判停
    width: toInt(args.width, 1440),
    height: toInt(args.height, 900),
    timeout: toInt(args.timeout, 30000),
    navTimeout: toInt(args['nav-timeout'], 45000),
    retries: toInt(args.retries, 3),
    backoff: toInt(args.backoff, 2000),
    ua: args.ua || 'random',
    locale: String(args.locale || 'zh-CN'),
    timezone: String(args.timezone || 'Asia/Shanghai'),
    proxy: args.proxy ? String(args.proxy) : null,
    slowMo: toInt(args['slow-mo'], 0),
    // --block 的原始值可能是小写/大写/混合;先归一化成 CDP 枚举,未知值告警后跳过。
    // Raw --block values may be any case; normalize to the CDP enum first and warn
    // (never silently drop) on unknown ones.
    blockTypes: normalizeBlockTypes(args.block ? String(args.block).split(',') : []),
    blockTypesActive: [], // runOnce 装拦截时回填(协议拒绝的值不在其中)
    jitter: (() => {
      const raw = String(args.jitter || '200,900').split(',');
      const lo = toInt(raw[0], 200);
      const hi = toInt(raw[1], 900);
      return [Math.min(lo, hi), Math.max(lo, hi)];
    })(),
    // ---- 常驻池 / resident pool ----
    outDir: args['out-dir'] ? String(args['out-dir']) : null,
    poolSize: (() => {
      let n = toInt(args['pool-size'], 1);
      if (!Number.isFinite(n) || n < 1) n = 1;
      if (n > MAX_POOL_SIZE) {
        warn(`--pool-size ${n} 超过上限,按 ${MAX_POOL_SIZE} 运行 / clamped to ${MAX_POOL_SIZE}`);
        n = MAX_POOL_SIZE; // 上限 8(硬约束)
      }
      return n;
    })(),
    poolTrace: process.env.MING_CDP_POOL_TRACE === '1',
  };

  const poolFlags = args.plans !== undefined || args['plan-dir'] !== undefined ||
    args['pool-size'] !== undefined || args['out-dir'] !== undefined;

  // --out 是单 plan 的结果落盘路径;池模式每个 plan 的结果走 --out-dir,
  // 同时给 --out 会让人误以为它生效 —— 直接拒绝,不静默忽略。
  if (poolFlags && args.out !== undefined) {
    throw new Error(
      '池模式下 --out 不适用,请用 --out-dir / --out is single-plan only; use --out-dir in pool mode'
    );
  }

  // --script(单 plan 模式)保持原行为;与池旗标同时出现时报错,不静默择一。
  // --script keeps its exact legacy behavior; combining it with pool flags is an error.
  if (args.script) {
    if (poolFlags) {
      throw new Error(
        '--script 与 --plans/--plan-dir/--pool-size/--out-dir 互斥 / ' +
        '--script is mutually exclusive with the pool flags'
      );
    }
    const actions = loadScript(String(args.script));
    if (!actions.length) throw new Error('动作脚本为空 / empty action script');

    // ---- 重试:整段脚本重跑,指数退避 + 抖动 ----
    // Retry the whole script with exponential backoff plus jitter.
    const totalAttempts = Math.max(1, opts.retries);
    let lastErr = null;
    for (let attempt = 1; attempt <= totalAttempts; attempt++) {
      try {
        const result = await runOnce(opts, actions);
        return { ...result, attempts: attempt };
      } catch (err) {
        lastErr = err;
        // 每次失败立刻把根因写进 stderr:Ming 侧 proc.exec 只有 55s,重试途中就可能
        // 把我们杀掉;等到"最终那次"再写,一个字都拿不到,上层只剩"无输出(exit=-1)"。
        // Write the root cause on every failed attempt: the caller's 55s exec budget may
        // kill us mid-retry, and then a single end-of-run write would never be seen.
        writeStderrSync(
          `[browser_auto_cdp] 第 ${attempt}/${totalAttempts} 次尝试失败 / attempt failed: ` +
          oneLine(err?.message || err)
        );
        // 从这里起告警立即落盘:上层 55s 超时杀进程时 finish() 不会执行
        // (args.mjs 的 import 绑定只读,经 setWarnStreaming 置位)
        // From here on warnings stream immediately; finish() is skipped on SIGTERM.
        setWarnStreaming(true);
        // 置位后必须补刷一遍:解析阶段的 --block 告警是在流式打开**之前**缓冲的,
        // warn() 只刷"当前这一条",不补刷就永远等不到 finish()。
        // Stream the backlog too: --block warnings were buffered before streaming was
        // enabled, and warn() only emits the line it is given.
        flushWarnings();
        if (err?.noRetry) break; // 配置类错误,重试无意义 / config error, retry won't help
        if (attempt >= totalAttempts) break;
        const wait = opts.backoff * attempt + randInt(0, 500);
        await sleep(wait);
      }
    }

    return {
      ok: false,
      attempts: totalAttempts,
      error: String(lastErr?.message || lastErr),
      blockTypes: opts.blockTypes,
      blockTypesActive: opts.blockTypesActive,
      blockActive: opts.blockTypesActive.length > 0,
      steps: lastErr?.steps || [],
    };
  }

  // 没有 --script:要么是池模式,要么保持原来的"缺参数"错误(向后兼容)。
  // Without --script: pool mode, or the exact legacy "missing argument" error.
  if (!poolFlags) throw new Error('缺少 --script / need --script <plan.txt>');
  return runPool(opts, args, { drivePage, closeStaticServer });
}

// ---------------------------------------------------------------------------
// 7. 入口 / entry point
// ---------------------------------------------------------------------------

/**
 * 收尾:先落结果 JSON,再落根因 stderr,最后**显式退出**。
 * 不依赖事件循环自然退出——只要还有任何一个句柄(Chrome 管道、静态服务器 socket)
 * 没释放,进程就会一直挂着,上层只能超时 kill,拿到的是"无输出"而不是根因。
 * Finish: result JSON first, root cause on stderr second, then an explicit exit.
 * Never rely on the event loop draining — one leaked handle (Chrome pipe, server
 * socket) keeps the process alive until the caller times out and kills it.
 */
/**
 * @param {{ ok?: boolean, error?: string, steps?: any[] }} payload
 * @param {any} capturedErr
 * @returns {void}
 */
function finish(payload, capturedErr) {
  writeFdSync(1, JSON.stringify(payload) + '\n');

  const code = payload.ok ? 0 : 1;
  if (!payload.ok) {
    // 可读根因行:形如 `[browser_auto_cdp] <message>`,必须排在告警之前,
    // 上层取 stderr 首行当失败原因(clean_reason)。
    writeStderrSync('[browser_auto_cdp] 失败 / failed: ' + oneLine(payload.error || 'no error message'));
    // 栈是补充信息,进 stderr 但排在根因行之后。
    if (capturedErr?.stack) writeStderrSync(String(capturedErr.stack));
  }
  // 已流式刷过的行不会重复(见 flushWarning)
  flushWarnings();

  // 显式退出:不让任何残留句柄把进程挂到超时。
  process.exit(code);
}

main().then(
  (r) => finish(r, null),
  (err) => finish({ ok: false, error: String(err?.message || err), steps: err?.steps || [] }, err)
);
