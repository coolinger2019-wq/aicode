// ============================================================================
// browser_auto_lib/browser.mjs —— 浏览器定位 / 启动 / 反爬(UA、代理、STEALTH)/ 调试地址
// browser discovery, launch, anti-bot primitives and the debugger URL
//
// 职责 / Owns:
//   UA_POOL / pickUA / parseProxy / STEALTH_SCRIPT
//   findBrowser / launchChrome / pageWsUrl
//
// 禁止 / Must not:
//   不发业务 CDP 消息;不含静态服务器;不含动作。
//
// 依赖方向 / Dependency: browser → args(:sleep / :randInt / :oneLine)
// ============================================================================

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

import { sleep, randInt, oneLine } from './args.mjs';

// ---------------------------------------------------------------------------
// 1. 反爬基础件 / basic anti-bot primitives
//    说明:这些只处理"一眼就是自动化"的低阶特征。真正的强风控(Cloudflare
//    Turnstile / Akamai / 设备指纹)需要住宅代理 + 真实指纹库,不在本文件范围。
//    These only hide low-grade automation tells; serious bot management needs
//    residential proxies and real fingerprint sets, which are out of scope here.
// ---------------------------------------------------------------------------

/** 一组常见桌面 UA,随机挑一个 / a small pool of realistic desktop UAs */
export const UA_POOL = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
];

/**
 * @param {string | boolean | null | undefined} spec
 * @returns {string}
 */
export const pickUA = (spec) => {
  if (!spec || spec === true || spec === 'random') return UA_POOL[randInt(0, UA_POOL.length - 1)];
  return String(spec);
};

/**
 * 解析 http://user:pass@host:port → Playwright proxy 对象
 * @param {string | null | undefined} spec
 * @returns {{ server: string, username?: string, password?: string } | null}
 */
export function parseProxy(spec) {
  if (!spec) return null;
  try {
    const u = new URL(String(spec));
    /** @type {{ server: string, username?: string, password?: string }} */
    const proxy = { server: `${u.protocol}//${u.host}` };
    if (u.username) proxy.username = decodeURIComponent(u.username);
    if (u.password) proxy.password = decodeURIComponent(u.password);
    return proxy;
  } catch {
    return { server: String(spec) }; // 裸 host:port 也能用 / bare host:port
  }
}

/**
 * 注入到每个页面:抹掉最显眼的自动化标记。
 * Injected into every page: removes the most obvious automation tells.
 */
export const STEALTH_SCRIPT = () => {
  // 1) navigator.webdriver —— 最常被检测的一个
  try {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  } catch { /* 只读时忽略 / ignore when non-configurable */ }

  // 2) 无头 Chrome 的 plugins / languages 缺口
  try {
    Object.defineProperty(navigator, 'languages', { get: () => ['zh-CN', 'zh', 'en'] });
  } catch { /* ignore */ }
  try {
    Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
  } catch { /* ignore */ }

  // 3) 某些检测会看 window.chrome 是否存在
  //    本函数整体 toString() 后注入页面执行,`chrome` 只存在于浏览器上下文;
  //    Node 侧类型库(Window)没有这个字段。局部 JSDoc cast 只影响类型检查,
  //    不改注入逻辑。
  //    This function is stringified and injected into the page; `chrome` only
  //    exists in the browser context, so the Node type libs do not model it.
  //    The local JSDoc cast is type-only and does not change the injection.
  const win = /** @type {typeof window & { chrome?: unknown }} */ (window);
  if (!win.chrome) {
    win.chrome = { runtime: {} };
  }

  // 4) 权限查询在无头下的怪异返回
  const origQuery = window.navigator.permissions?.query?.bind(window.navigator.permissions);
  if (origQuery) {
    window.navigator.permissions.query = (params) =>
      params && params.name === 'notifications'
        ? Promise.resolve({ state: Notification.permission })
        : origQuery(params);
  }
};

// ---------------------------------------------------------------------------
// 3. 启动浏览器 / launch
// ---------------------------------------------------------------------------

/**
 * @param {string} kind
 * @param {string | null | undefined} explicit
 * @returns {string}
 */
export function findBrowser(kind, explicit) {
  if (explicit) return explicit;
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;

  const candidates = kind === 'edge'
    ? [
        'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
        'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        '/usr/bin/microsoft-edge',
      ]
    : [
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
        path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      ];

  for (const c of candidates) if (c && fs.existsSync(c)) return c;
  throw new Error(
    `找不到 ${kind === 'edge' ? 'Edge' : 'Chrome'};用 --chrome 指定或设 CHROME_PATH / ` +
      `no Chromium-based browser found for "${kind}"`
  );
}

/**
 * launchChrome 的启动参数 / launch options.
 * @typedef {object} LaunchOptions
 * @property {string} browserPath
 * @property {number} width
 * @property {number} height
 * @property {boolean} headless
 * @property {string} ua
 * @property {{ server: string, username?: string, password?: string } | null} [proxy]
 * @property {string} locale
 * @property {string} timezone
 * @property {string | null} [profileDir]
 */

/**
 * 一次成功启动的浏览器句柄 / a launched browser handle.
 * `child` 故意按通用的 ChildProcess 标注(stdout/stderr 可空),而不是按
 * spawn 的 stdio 元组推断:stdio 是 ['ignore','ignore','pipe'],运行时
 * stdout 恒为 null。标注成通用形态后,所有 `?.` 释放管道的地方类型才诚实
 * (见下文 spawn 处注释)。/ `child` is deliberately the general ChildProcess
 * (nullable streams) instead of the spawn tuple inference: stdout is always
 * null with ['ignore','ignore','pipe'], and the generic shape keeps the
 * defensive `?.` calls truthful.
 * @typedef {object} ChromeHandle
 * @property {import('node:child_process').ChildProcess} child
 * @property {string} userDataDir
 * @property {boolean} ephemeral
 * @property {number} port
 * @property {() => string} stderr
 */

/**
 * @param {LaunchOptions} options
 * @returns {Promise<ChromeHandle>}
 */
export async function launchChrome({ browserPath, width, height, headless, ua, proxy, locale, timezone, profileDir }) {
  // profileDir 给了就用它(登录态持久化),否则每次开一个临时 profile 用完即删。
  // With profileDir we reuse a persistent profile (login state survives);
  // otherwise a throw-away profile is created and deleted.
  const userDataDir = profileDir
    ? (fs.mkdirSync(profileDir, { recursive: true }), path.resolve(profileDir))
    : fs.mkdtempSync(path.join(os.tmpdir(), 'ming-cdp-'));
  const ephemeral = !profileDir;

  const args = [
    headless ? '--headless=new' : '--start-maximized',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--disable-blink-features=AutomationControlled', // 去掉 navigator.webdriver 的来源之一
    '--disable-features=IsolateOrigins,site-per-process',
    // 允许 file:// 页面 fetch 同目录文件 —— 离线演示页抓 XHR 用得上
    // Lets file:// pages fetch sibling files, which the offline demo relies on.
    '--allow-file-access-from-files',
    `--window-size=${width},${height}`,
    'about:blank',
  ];
  if (proxy && proxy.server) {
    // Chrome 命令行代理(带认证时 Playwright 侧还会再设一次,见 newContext)
    args.push(`--proxy-server=${proxy.server}`);
  }

  const portFile = path.join(userDataDir, 'DevToolsActivePort');
  // 复用持久 profile 时,上次运行留下的端口文件会让我们连到已死的端口。
  // 先删掉,只认本次启动写出的新文件。
  // A reused profile leaves a stale port file behind; drop it so we only accept
  // the file this launch writes.
  try { fs.rmSync(portFile, { force: true }); } catch { /* ignore */ }

  // stdio = [ignore, ignore, pipe]:stdout 恒为 null,stderr 才是我们读的管道。
  // 按通用 ChildProcess 标注(而不是 spawn 的 stdio 元组推断),让下面所有
  // `child.stdout?.destroy()` 的判空成为类型可见的事实,而不是噪音。
  // stdio = [ignore, ignore, pipe]: stdout is always null, only stderr is piped.
  // Typing as the general ChildProcess makes the defensive `?.` on stdout
  // truthful to the checker (no runtime change).
  /** @type {import('node:child_process').ChildProcess} */
  const child = spawn(browserPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  /** @type {Error | null} 记录 spawn 的 'error'(回调赋值不可被控制流追踪) */
  let spawnErr = null;
  // 没有 error 监听时 ENOENT 会变成未捕获异常(裸栈),根因反而读不出来。
  // Without an 'error' listener a bad --chrome path throws an uncaught stack instead
  // of a readable root cause.
  child.on('error', (e) => { spawnErr = e; });
  child.stderr.on('data', (d) => { stderr += d.toString(); });

  /** 启动失败时自己收拾子进程:孤儿浏览器会攥着 stderr 管道,把父进程挂死 */
  const abortLaunch = (err) => {
    try { child.kill(); } catch { /* ignore */ }
    try { child.stdout?.destroy(); } catch { /* ignore */ }
    try { child.stderr?.destroy(); } catch { /* ignore */ }
    try { child.unref?.(); } catch { /* ignore */ }
    // 临时 profile 和进程一起收拾;持久 profile 留着(登录态)
    if (ephemeral) {
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
    return err;
  };

  try {
    const deadline = Date.now() + 30000;
    let port = 0;
    while (Date.now() < deadline) {
      if (spawnErr) throw new Error('浏览器进程无法启动 / failed to spawn browser: ' + oneLine(spawnErr.message));
      if (fs.existsSync(portFile)) {
        // Windows 上 Chrome 写完 DevToolsActivePort 前会短暂持有文件锁,此刻 readFileSync
        // 抛 EBUSY(也可能撞上 EPERM/EACCES,或文件刚被替换成 ENOENT)。它们都只表示
        // "还没就绪",继续轮询;其余读取错误仍是致命错误。
        // On Windows Chrome briefly holds the file while writing; EBUSY/EPERM/EACCES/ENOENT
        // just mean "not ready yet" and must not fail the whole launch.
        let text = null;
        try {
          text = fs.readFileSync(portFile, 'utf8');
        } catch (e) {
          const code = e && e.code;
          if (code !== 'EBUSY' && code !== 'EPERM' && code !== 'EACCES' && code !== 'ENOENT') throw e;
        }
        if (text !== null) {
          const lines = text.trim().split(/\r?\n/);
          if (lines.length >= 2) { port = Number(lines[0]); break; }
        }
      }
      if (child.exitCode !== null) throw new Error('浏览器提前退出 / browser exited early: ' + stderr.slice(-600));
      await sleep(120);
    }
    if (!port) throw new Error('浏览器启动超时 / launch timeout: ' + stderr.slice(-600));

    return { child, userDataDir, ephemeral, port, stderr: () => stderr };
  } catch (err) {
    throw abortLaunch(err);
  }
}

/**
 * 拿到页面目标的 WebSocket 调试地址 / resolve the page target's ws url
 * @param {number} port
 * @returns {Promise<string>}
 */
export async function pageWsUrl(port) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* 还没起来 / not ready */ }
    await sleep(120);
  }
  throw new Error('拿不到页面调试地址 / no page target exposed');
}
