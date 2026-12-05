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

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';

// ---------------------------------------------------------------------------
// 0. 通用小工具 / helpers
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 闭区间随机整数 / random int in [min, max] */
const randInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

/** 解析 "--key value" / "--key=value" / 布尔开关 */
function parseArgs(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    let key = a.slice(2);
    let val;
    const eq = key.indexOf('=');
    if (eq >= 0) {
      val = key.slice(eq + 1);
      key = key.slice(0, eq);
    } else {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        val = true; // 纯开关 / bare flag
      } else {
        val = next;
        i++;
      }
    }
    out[key] = val;
  }
  return out;
}

/** 字符串 → 布尔 / "false" 也要被正确识别 */
function toBool(v, dflt = false) {
  if (v === undefined || v === null) return dflt;
  if (typeof v === 'boolean') return v;
  const s = String(v).toLowerCase();
  return !(s === 'false' || s === '0' || s === 'no' || s === 'off');
}

function toInt(v, dflt) {
  // 空串必须回落到默认值:Number('') === 0,会把"没给超时"变成"超时 0 毫秒"
  // Empty string must fall back: Number('') === 0 would turn "no timeout given"
  // into a zero-millisecond timeout.
  if (v === undefined || v === null || v === '') return dflt;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : dflt;
}

/** 本地路径 → file:// URL(Windows 反斜杠转正斜杠) */
function toFileUrl(p) {
  const abs = path.resolve(p);
  let u = abs.replace(/\\/g, '/');
  if (!u.startsWith('/')) u = '/' + u;
  return 'file://' + encodeURI(u);
}

/** 多行消息压成一行(取根因用)/ flatten a message to a single readable line */
function oneLine(msg, max = 400) {
  const s = String(msg ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max) + '…' : s;
}

// ---------------------------------------------------------------------------
// 0.5 stderr / 告警通道 / stderr + warning channel
//   根因行必须在 process.exit 之前**同步**落盘:process.stderr.write 在
//   Windows 管道上是异步的,process.exit 会把它截断,上层就又看到"无输出"。
//   The root-cause line must hit the pipe synchronously before process.exit;
//   process.stderr.write is async on Windows pipes and gets truncated.
// ---------------------------------------------------------------------------

/** 本进程所有告警(未知 --block 值、拦截未生效等),退出前统一刷出 */
const WARNINGS = [];
/** 已经落过盘的告警行(避免流式刷出后又重复一遍)*/
const WARNINGS_FLUSHED = new Set();
/**
 * 一旦有失败尝试,告警改成"立刻落盘"。
 * 否则告警攒到最后 finish() 才刷,而进程被上层 55s 超时 SIGTERM 杀掉时 finish
 * 根本不执行 —— "不静默丢"在最需要看见的那一刻失效。
 * After the first failed attempt, warnings are streamed immediately: if the caller
 * SIGTERMs us at its 55s budget, finish() never runs and buffered warnings vanish.
 */
let warnStreaming = false;

/** 记录一条告警到 stderr(去重;脱离 opts,便于退出路径统一刷) */
function warn(msg) {
  const line = oneLine(msg, 600);
  if (!WARNINGS.includes(line)) WARNINGS.push(line);
  // 失败尝试之后:立即写(已在缓冲里但还没落盘的行也补上),顺序天然排在尝试根因行之后
  // After a failed attempt, emit right away — including lines buffered earlier.
  if (warnStreaming) flushWarning(line);
}

/** 把一条告警同步写到 stderr(每行最多一次)/ emit one warning line once */
function flushWarning(line) {
  if (WARNINGS_FLUSHED.has(line)) return;
  WARNINGS_FLUSHED.add(line);
  writeStderrSync('[browser_auto_cdp] 警告 / warning: ' + line);
}

/** 刷出所有尚未落盘的告警 / flush every warning not yet emitted */
function flushWarnings() {
  for (const w of WARNINGS) flushWarning(w);
}

/** 同步写 fd / write to a file descriptor synchronously */
function writeFdSync(fd, text) {
  const s = text.endsWith('\n') ? text : text + '\n';
  try { fs.writeSync(fd, s); } catch {
    try {
      if (fd === 1) process.stdout.write(s); else process.stderr.write(s);
    } catch { /* 实在写不进去就放弃 / give up */ }
  }
}

/** stderr 同步写出(process.stderr.write 的同步形态)/ synchronous stderr line */
const writeStderrSync = (line) => writeFdSync(2, line);

// ---------------------------------------------------------------------------
// 0.6 --block 资源类型归一化 / normalize --block resource types
//   CDP 的 ResourceType 枚举是 PascalCase(Image/Font/Media/...)。把 "image"
//   这种小写值直接塞进 Fetch.enable 的 patterns,协议层会拒绝整条 patterns,
//   而调用处的 catch 又把它吞了 —— 表现就是"拦截 0 个请求",静默无害。
//   这里做大小写不敏感映射:小写/大写/混合都落到 CDP 枚举;未知值告警后跳过。
//
//   注意:枚举本身合法 ≠ 本机 Chrome 的 Fetch 过滤器实现了它。TextTrack /
//   Prefetch / WebSocket / Manifest / SignedExchange / Preflight 在部分 Chrome
//   版本里会被协议层以 "Unknown resource type in fetch filter" 拒绝,而
//   Fetch.enable 是**整条** patterns 一起拒 —— 一个坏值就能让整组拦截失效。
//   所以归一化只做名字映射,协议支持性交给 enableFetchBlocking() 逐个剔除重试。
//   CDP's ResourceType enum is PascalCase. Lowercase "image" makes the protocol
//   reject the whole pattern list, which looks exactly like "zero requests
//   blocked". Map case-insensitively, and warn (never silently drop) unknown
//   values. A valid enum value may still be unimplemented by the local Chrome's
//   fetch filter, and Fetch.enable rejects the WHOLE list — enableFetchBlocking()
//   drops such values one by one and retries, so the rest keeps blocking.
// ---------------------------------------------------------------------------

const BLOCK_TYPE_MAP = new Map([
  ['document', 'Document'],
  ['stylesheet', 'Stylesheet'],
  ['image', 'Image'],
  ['media', 'Media'],
  ['font', 'Font'],
  ['script', 'Script'],
  ['texttrack', 'TextTrack'],
  ['xhr', 'XHR'],
  ['fetch', 'Fetch'],
  ['prefetch', 'Prefetch'],
  ['eventsource', 'EventSource'],
  ['websocket', 'WebSocket'],
  ['manifest', 'Manifest'],
  ['signedexchange', 'SignedExchange'],
  ['ping', 'Ping'],
  ['cspviolationreport', 'CSPViolationReport'],
  ['preflight', 'Preflight'],
  ['other', 'Other'],
]);

/**
 * "--block image,Font,MEDIA" → ["Image", "Font", "Media"]
 * 未知值:warn 一条(列可用值)后跳过,绝不静默丢。
 * 合法枚举但本机 Chrome 不认的值不在这里拦 —— 由 enableFetchBlocking() 处理。
 */
function normalizeBlockTypes(tokens) {
  const out = [];
  for (const raw of tokens) {
    const token = String(raw).trim();
    if (!token) continue;
    const cdp = BLOCK_TYPE_MAP.get(token.toLowerCase());
    if (!cdp) {
      warn(
        `未知 --block 类型已跳过 / unknown --block type skipped: "${token}" ` +
        `(可用 / valid: ${[...BLOCK_TYPE_MAP.values()].join(', ')})`
      );
      continue;
    }
    if (!out.includes(cdp)) out.push(cdp); // 去重:同一类型写两次没意义
  }
  return out;
}

/**
 * 装上资源拦截,把本机 Chrome 协议不认的 resourceType 逐个剔除后重装。
 * Fetch.enable 对单个坏值会拒绝**整条** patterns(code -32602),于是"合法 CDP
 * 枚举但该 Chrome 版本没实现"的值会让整组拦截静默失效(exit 0、0 个请求被拦)。
 * 这里从协议错误里解析出被拒的类型名,剔除、告警、重试,最多 len 轮 —— 与 Chrome
 * 版本无关,上游映射表不必跟着 CDP 文档改。
 * Returns { active, error }: active = 真正装上的类型;error = 非类型原因导致的失败。
 *
 * Enable resource blocking, dropping types this Chrome's fetch filter rejects and
 * retrying. Fetch.enable rejects the WHOLE pattern list for one unknown
 * resourceType, so one unimplemented (but spec-valid) enum value silently
 * disables all blocking. Parse the rejected name out of the protocol error,
 * remove it, warn, retry — at most len rounds, independent of Chrome version.
 */
async function enableFetchBlocking(cdp, types) {
  let active = types.slice();
  for (let round = 0; round <= types.length; round++) {
    try {
      await cdp.send('Fetch.enable', {
        patterns: active.map((t) => ({ urlPattern: '*', resourceType: t })),
      });
      return { active, error: null };
    } catch (err) {
      const msg = oneLine(err?.message || err);
      const hit = /Unknown resource type in fetch filter:\s*'([^']*)'/.exec(msg);
      const bad = hit ? hit[1] : '';
      const rest = bad ? active.filter((t) => t.toLowerCase() !== bad.toLowerCase()) : active;
      if (!bad || rest.length === active.length) {
        // 不是"某个类型不认"的问题(权限/参数/会话已关),剔不出东西,别空转。
        // Fetch.enable 是整条 patterns 原子拒绝:这次失败 = 一个类型都没装上。
        // 若照原样返回 active,payload 会报 blockActive:true 而 stderr 说未生效 ——
        // 两边必须一致,所以这里连同 active 一起清空。
        // Not a per-type rejection: Fetch.enable rejected the whole list atomically,
        // so nothing is actually installed. Returning the request list here would
        // make payload report blockActive:true while stderr says inactive.
        return { active: [], error: msg };
      }
      warn(
        `本机 Chrome 不支持该 --block 类型,已跳过 / --block type not supported by this Chrome, skipped: "${bad}" ` +
        `(协议原文 / protocol: ${msg})`
      );
      active = rest;
      if (!active.length) return { active, error: null }; // 全被拒,交给调用处判失败
    }
  }
  return { active, error: null };
}

// ---------------------------------------------------------------------------
// 1. 反爬基础件 / basic anti-bot primitives
//    说明:这些只处理"一眼就是自动化"的低阶特征。真正的强风控(Cloudflare
//    Turnstile / Akamai / 设备指纹)需要住宅代理 + 真实指纹库,不在本文件范围。
//    These only hide low-grade automation tells; serious bot management needs
//    residential proxies and real fingerprint sets, which are out of scope here.
// ---------------------------------------------------------------------------

/** 一组常见桌面 UA,随机挑一个 / a small pool of realistic desktop UAs */
const UA_POOL = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
];

const pickUA = (spec) => {
  if (!spec || spec === true || spec === 'random') return UA_POOL[randInt(0, UA_POOL.length - 1)];
  return String(spec);
};

/** 解析 http://user:pass@host:port → Playwright proxy 对象 */
function parseProxy(spec) {
  if (!spec) return null;
  try {
    const u = new URL(String(spec));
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
const STEALTH_SCRIPT = () => {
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
  if (!window.chrome) {
    // eslint-disable-next-line no-undef
    window.chrome = { runtime: {} };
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
// 2.5 内置静态服务器 / built-in static server
//   演示页要跑在 http:// 上才能验证 cookie 与 XHR;file:// 下 cookie 不落地。
//   The demo needs real http:// so cookies and XHR behave like production.
// ---------------------------------------------------------------------------

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
};

function startStaticServer(root, port = 0) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      let pathname = '/';
      let search = '';
      try {
        const u = new URL(req.url, 'http://x');
        pathname = decodeURIComponent(u.pathname);
        search = u.search;
      } catch { /* 畸形 URL 当根路径 / malformed url falls back to root */ }

      // 演示用分页接口:默认 4 页 × 3 条,可用 &max=N 改总页数。
      // Demo paging API: 4 pages x 3 items by default; &max=N overrides.
      if (pathname === '/api/items') {
        const qs = new URLSearchParams(search);
        const page = Math.max(1, parseInt(qs.get('page') || '1', 10) || 1);
        const maxPage = Math.max(1, parseInt(qs.get('max') || '4', 10) || 4);
        const items = Array.from({ length: 3 }, (_, i) => {
          const id = (page - 1) * 3 + i + 1;
          return { id, name: `item-${id}`, page };
        });
        res.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        });
        res.end(JSON.stringify({ page, hasNext: page < maxPage, items }));
        return;
      }

      const target = path.join(root, pathname === '/' ? 'index.html' : pathname);
      // 目录穿越防护 / path traversal guard
      if (!path.resolve(target).startsWith(path.resolve(root))) {
        res.writeHead(403).end('forbidden');
        return;
      }
      fs.readFile(target, (err, buf) => {
        if (err) { res.writeHead(404).end('not found'); return; }
        res.writeHead(200, { 'content-type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream' });
        res.end(buf);
      });
    });
    const absRoot = path.resolve(root);
    srv.on('error', (err) => {
      // 启动失败必须具名:把端口与目录带进错误里,否则上层只看到
      // "listen EADDRINUSE" 这类无上下文的消息,重试也难定位。
      // Name the failure and carry port + root, otherwise the caller only sees
      // a bare "listen EADDRINUSE" with no context.
      const named = new Error(
        'StaticServerError: 内置静态服务器启动失败 / static server failed to start: ' +
        `port=${port} root=${absRoot} (${err.code || err.message})`
      );
      named.name = 'StaticServerError';
      named.code = err.code || 'ESTATICSERVER';
      named.port = port;
      named.root = absRoot;
      named.cause = err;
      reject(named);
    });
    srv.listen(port, '127.0.0.1', () => {
      resolve({ server: srv, port: srv.address().port, base: `http://127.0.0.1:${srv.address().port}` });
    });
  });
}

// ---------------------------------------------------------------------------
// 3. 启动浏览器 / launch
// ---------------------------------------------------------------------------

function findBrowser(kind, explicit) {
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

async function launchChrome({ browserPath, width, height, headless, ua, proxy, locale, timezone, profileDir }) {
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

  const child = spawn(browserPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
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
        const lines = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
        if (lines.length >= 2) { port = Number(lines[0]); break; }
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

/** 拿到页面目标的 WebSocket 调试地址 / resolve the page target's ws url */
async function pageWsUrl(port) {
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

// ---------------------------------------------------------------------------
// 3. CDP 客户端 / minimal CDP client
// ---------------------------------------------------------------------------

class CDP {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 0;
    this.pending = new Map();
    this.listeners = new Map(); // method -> Set<fn>
    this.ws = null;
  }

  async connect() {
    if (typeof WebSocket !== 'function') {
      throw new Error('需要 Node >= 22(全局 WebSocket)/ Node >= 22 required');
    }
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WebSocket 连接超时 / connect timeout')), 15000);
      this.ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      this.ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('WebSocket 连接失败 / connect failed'));
      }, { once: true });
    });

    this.ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id != null) {
        const slot = this.pending.get(msg.id);
        if (!slot) return;
        this.pending.delete(msg.id);
        if (msg.error) slot.reject(new Error(`${msg.error.message} (code ${msg.error.code})`));
        else slot.resolve(msg.result);
        return;
      }
      // 事件帧:分发给订阅者(本文件只用来收 Page.javascriptDialogOpening)
      const subs = this.listeners.get(msg.method);
      if (subs) for (const fn of subs) { try { fn(msg.params); } catch { /* ignore */ } }
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
    return () => this.listeners.get(method)?.delete(fn);
  }

  send(method, params = {}, timeoutMs = 30000) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP 超时 / timeout ${timeoutMs}ms: ${method}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  /** 页面内求值,返回 JSON 值 / evaluate in the page, return plain JSON */
  async evalJson(expression, timeoutMs = 30000, contextId) {
    const params = {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true, // click() 带用户手势,绕过部分合成事件检测
    };
    if (contextId) params.contextId = contextId;
    const res = await this.send('Runtime.evaluate', params, timeoutMs);
    if (res.exceptionDetails) {
      const d = res.exceptionDetails;
      throw new Error('页面脚本异常 / page exception: ' + (d.exception?.description || d.text));
    }
    return res.result?.value;
  }

  close() { try { this.ws?.close(); } catch { /* ignore */ } }
}

// ---------------------------------------------------------------------------
// 4. 动作脚本解析 / parse the action script
// ---------------------------------------------------------------------------

/** 把一行拆成 [op, rest] / split one line into op and the remainder */
function parseLine(raw) {
  const line = raw.trim();
  if (!line || line.startsWith('//')) return null; // 空行 / 注释
  const m = line.match(/^([A-Za-z_][\w-]*)\s*(.*)$/);
  if (!m) return null;
  return { op: m[1], rest: m[2] };
}

/** rest 按空白切;但 fill/type 的文本要保留空格,所以单独处理 */
function splitOnce(rest) {
  const i = rest.indexOf(' ');
  if (i < 0) return [rest, ''];
  return [rest.slice(0, i), rest.slice(i + 1).trim()];
}

function loadScript(file) {
  const text = fs.readFileSync(file, 'utf8');
  return text.split(/\r?\n/).map(parseLine).filter(Boolean);
}

// ---------------------------------------------------------------------------
// 5. 页面动作执行器 / action executor
// ---------------------------------------------------------------------------

class Runner {
  constructor(cdp, opts) {
    this.cdp = cdp;
    this.opts = opts;
    this.pageId = null;
    this.sessionId = null;      // attach 之后的 sessionId(用扁平会话)
    this.mainFrameId = null;
    this.currentFrameId = null; // 当前操作所在的 frame(iframe 支持)
    this.dialogMode = 'accept'; // 默认接受弹窗
    this.dialogPromptText = '';
    this.steps = [];
    this.pageErrors = [];
    this.dialogs = [];
    // XHR / API 捕获:模式列表 + 已捕获响应 / API capture state
    this.apiPatterns = [];
    this.apiCaptures = [];
  }

  /** 初始化:attach 到页面目标、启用域、装事件钩子 */
  async init() {
    await this.cdp.send('Target.setAutoAttach', {
      autoAttach: true,
      waitForDebuggerOnStart: false,
      flatten: true,
    }).catch(() => { /* 老版本不支持就跳过 */ });

    await this.cdp.send('Page.enable');
    await this.cdp.send('Runtime.enable');
    await this.cdp.send('Log.enable').catch(() => {});
    await this.cdp.send('Network.enable').catch(() => {});

    // 记录页面异常,失败时一起返回 / collect page errors for diagnostics
    this.cdp.on('Runtime.exceptionThrown', (p) => {
      const d = p.exceptionDetails;
      this.pageErrors.push(d?.exception?.description || d?.text || 'unknown');
    });

    // JS 弹窗:默认自动接受,避免卡住后续动作
    // JS dialogs: auto-handle so the pipeline never blocks on alert/confirm.
    this.cdp.on('Page.javascriptDialogOpening', async (p) => {
      try {
        if (this.dialogMode === 'dismiss') {
          await this.cdp.send('Page.handleJavaScriptDialog', { accept: false });
        } else {
          await this.cdp.send('Page.handleJavaScriptDialog', {
            accept: true,
            promptText: this.dialogPromptText || undefined,
          });
        }
        this.dialogs.push({ type: p.type, message: p.message || '', handled: this.dialogMode });
      } catch { /* 弹窗可能已被自动关闭 / already gone */ }
    });

    // XHR / API 捕获:命中 listen 模式的响应,立刻把 body 取回来存住。
    // 为什么要立刻取:响应体可能很快被浏览器回收,事后 getResponseBody 会失败。
    // Capture matching responses and pull the body immediately — bodies get
    // evicted quickly, so a later fetch would fail.
    this.cdp.on('Network.responseReceived', async (p) => {
      const url = p.response?.url || '';
      if (!this.apiPatterns.some((pat) => url.includes(pat))) return;

      const rec = {
        url,
        status: p.response?.status ?? 0,
        mime: p.response?.mimeType || '',
        requestId: p.requestId,
        body: null,
        consumed: false, // 被 waitApi / paginate 取用过 / already handed out
      };
      this.apiCaptures.push(rec);

      try {
        const r = await this.cdp.send('Network.getResponseBody', { requestId: p.requestId }, 10000);
        let text = r.base64Encoded ? Buffer.from(r.body, 'base64').toString('utf8') : r.body;
        if (text.length > 2_000_000) text = text.slice(0, 2_000_000); // 2MB 上限
        rec.body = text;
        try { rec.json = JSON.parse(text); } catch { /* 不是 JSON,保留原文 / keep raw text */ }
      } catch (err) {
        rec.error = String(err.message || err);
      }
    });

    // 主 frame id
    const tree = await this.cdp.send('Page.getFrameTree');
    this.mainFrameId = tree.frameTree.frame.id;
    this.currentFrameId = this.mainFrameId;
    this.pageId = tree.frameTree.frame.id;

    // 主 frame 的隔离世界执行上下文(iframe 支持的基础)
    // Isolated-world execution context for the main frame; iframes get their own.
    this.contextId = await this.ensureContext(this.mainFrameId);
  }

  /**
   * 为某个 frame 建一个隔离世界,拿到 executionContextId。
   * 隔离世界共享 DOM,但看不到页面自己的 JS 变量——正好适合"选元素/点/读文本"。
   * An isolated world shares the DOM but not the page's JS globals, which is
   * exactly what selector-driven automation needs.
   */
  async ensureContext(frameId) {
    const res = await this.cdp.send('Page.createIsolatedWorld', {
      frameId,
      worldName: 'ming-browser',
      grantUniveralAccess: true, // CDP 字段名本身就这么拼(历史拼写错误)/ CDP's own typo
    });
    return res.executionContextId;
  }

  /**
   * 在当前 frame 里求值 —— iframe 支持的核心。
   * Evaluate inside the active frame's execution context (this is what makes
   * iframe support real rather than cosmetic).
   */
  async evalInFrame(expression, timeoutMs = 30000) {
    const res = await this.cdp.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true,
      contextId: this.contextId,
    }, timeoutMs);
    if (res.exceptionDetails) {
      const d = res.exceptionDetails;
      throw new Error('页面脚本异常 / page exception: ' + (d.exception?.description || d.text));
    }
    return res.result?.value;
  }

  /** 随机延时(反爬节奏)/ jittered delay */
  async jitter() {
    const [lo, hi] = this.opts.jitter;
    await sleep(randInt(lo, hi));
  }

  /**
   * 等一条**尚未被消费**的匹配响应,并把它标记为已消费。
   * 翻页场景里同一个 URL 模式会重复出现,不消费就会永远拿到第一页。
   * Waits for an *unconsumed* match and marks it consumed — otherwise
   * pagination would keep re-reading page 1.
   */
  async waitForApi(pattern, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const hit = this.apiCaptures.find(
        (c) => !c.consumed && c.url.includes(pattern) && (c.body !== null || c.error)
      );
      if (hit) {
        hit.consumed = true;
        if (hit.error) throw new Error('取响应体失败 / getResponseBody failed: ' + hit.error);
        return hit;
      }
      await sleep(100);
    }
    throw new Error(`接口超时 / API timeout: ${pattern}`);
  }

  /** 某个接口模式已捕获的响应总数(含已消费)/ captures seen for one pattern */
  countCaptures(pat) {
    return this.apiCaptures.filter((c) => c.url.includes(pat)).length;
  }

  /**
   * 无限滚动:滚到底 → 等新一批接口 → 收集。
   * 判停只看**接口计数**:连续 idleRounds 轮"该模式捕获数没有增加"即停。
   * scrollHeight 只写进明细日志,不再是停止的必要条件——虚拟滚动 / 高度不变的
   * 列表(卡片换内容但容器高度固定)以前会被误判成"到底了"。
   * Stop rule is API-count only: N consecutive rounds with no new capture for
   * the pattern. scrollHeight is logged, not required — virtualised lists keep a
   * constant container height and used to be mistaken for "end of feed".
   *
   * 返回值 rounds 仍是"有数据的轮数"(数字,向后兼容),每轮明细在
   * roundDetails: [{ round, captures, newApi, height }, ...]。
   */
  async infiniteScroll(pat, maxRounds, idleMs, idleRounds = 2) {
    if (!this.apiPatterns.includes(pat)) this.apiPatterns.push(pat);

    const idleTarget = Math.max(1, toInt(idleRounds, 2));
    const items = [];
    const roundDetails = [];
    let rounds = 0;
    let lastCaptures = this.countCaptures(pat);
    let idleStreak = 0;
    let stopReason = 'max-rounds';

    for (let r = 0; r < maxRounds; r++) {
      const height = await this.evalInFrame('document.body.scrollHeight').catch(() => -1);

      // 先往回退一段再滚到底:位置没变化时浏览器不发 scroll 事件,
      // 而无限滚动页面正是靠 scroll 事件触发下一页的。
      // Nudge upward first: scrolling to the position you are already at fires
      // no scroll event, and feed pages listen for exactly that event.
      await this.evalInFrame(
        'window.scrollTo({ top: Math.max(0, window.scrollY - 600), behavior: "instant" })'
      ).catch(() => {});
      await sleep(60);
      await this.scroll('bottom', null, 1);

      let hit = null;
      try {
        hit = await this.waitForApi(pat, idleMs);
      } catch {
        hit = null; // 这一轮没有新数据 / nothing new this round
      }

      if (hit) {
        rounds += 1;
        const payload = hit.json;
        const arr = Array.isArray(payload?.items)
          ? payload.items
          : Array.isArray(payload)
            ? payload
            : [payload];
        for (const it of arr) items.push(it);
      }

      // 接口计数是判停唯一依据;height 只记录,不参与判断。
      // API count drives the stop; height is recorded only.
      const captures = this.countCaptures(pat);
      const newApi = captures - lastCaptures;
      lastCaptures = captures;

      // 消费到既有捕获(命中)也算进展:拿到数据就不算空轮。
      // A consumed hit still counts as progress even if the raw count did not move.
      if (hit || newApi > 0) {
        idleStreak = 0;
      } else {
        idleStreak += 1;
      }

      roundDetails.push({ round: r + 1, captures, newApi, height });

      if (idleStreak >= idleTarget) {
        stopReason = 'no-new-api';
        break;
      }
    }

    return {
      rounds,
      itemCount: items.length,
      items,
      roundDetails,
      idleRounds: idleTarget,
      stopReason,
    };
  }

  /** 元素当前是否可见(不等待)/ is the element visible right now */
  async isVisible(sel) {
    try {
      return await this.evalInFrame(
        `(() => {
          const el = document.querySelector(${JSON.stringify(sel)});
          if (!el) return false;
          const r = el.getBoundingClientRect();
          const st = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
        })()`,
        5000
      );
    } catch {
      return false;
    }
  }

  /** 等到网络空闲:资源数在 idleMs 内不再增长 / wait until resource count settles */
  async waitNetworkIdle(timeoutMs, idleMs = 700) {
    const deadline = Date.now() + timeoutMs;
    let last = -1;
    let stableSince = 0;
    while (Date.now() < deadline) {
      let n = 0;
      let state = 'loading';
      try {
        n = await this.evalInFrame(
          `(performance.getEntriesByType('resource').length)|0`
        );
        state = await this.evalInFrame('document.readyState');
      } catch { /* 导航中上下文可能短暂失效 / context may vanish mid-navigation */ }
      if (n === last && state === 'complete') {
        if (!stableSince) stableSince = Date.now();
        if (Date.now() - stableSince >= idleMs) return true;
      } else {
        stableSince = 0;
        last = n;
      }
      await sleep(150);
    }
    return false; // 超时:交给上层决定是否算失败
  }

  /** 等元素出现/可见/消失 / wait for a selector state */
  async waitForSelector(sel, state = 'visible', timeoutMs = this.opts.timeout) {
    const deadline = Date.now() + timeoutMs;
    const q = JSON.stringify(sel);
    while (Date.now() < deadline) {
      let probe;
      if (state === 'hidden' || state === 'detached') {
        probe = `(() => { const el = document.querySelector(${q}); return !el || !el.isConnected || el.offsetParent === null; })()`;
      } else if (state === 'attached') {
        probe = `!!document.querySelector(${q})`;
      } else {
        // visible:存在 + 有尺寸 + 没被 display/visibility 藏起来
        probe = `(() => {
          const el = document.querySelector(${q});
          if (!el) return false;
          const r = el.getBoundingClientRect();
          const st = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
        })()`;
      }
      try {
        if (await this.evalInFrame(probe, 5000)) return true;
      } catch { /* 上下文失效,继续轮询 / retry */ }
      await sleep(120);
    }
    return false;
  }

  /** 把元素滚到视口中间 / scroll element into view */
  async scrollIntoView(sel) {
    const q = JSON.stringify(sel);
    return this.evalInFrame(`(() => {
      const el = document.querySelector(${q});
      if (!el) return false;
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      return true;
    })()`);
  }

  /** 点击:先滚入视口,再派发真实鼠标事件(比 el.click() 更像人) */
  async click(sel, timeoutMs) {
    const ok = await this.waitForSelector(sel, 'visible', timeoutMs);
    if (!ok) throw new Error(`点击失败:元素不可见 / not visible: ${sel}`);
    await this.scrollIntoView(sel);

    // 用 CDP 的真实输入事件,触发 mousedown/mouseup/click 完整序列
    const box = await this.evalInFrame(`(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);

    const base = { x: Math.round(box.x), y: Math.round(box.y), button: 'left', clickCount: 1 };
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: base.x, y: base.y });
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base });
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base });
    return { x: base.x, y: base.y };
  }

  /** 清空并填值(走真实输入,触发 input/change 事件) */
  async fill(sel, text) {
    await this.waitForSelector(sel, 'visible');
    await this.scrollIntoView(sel);
    await this.evalInFrame(`(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      el.focus();
      el.select && el.select();
      return true;
    })()`);
    // 全选后输入,等价于"清空再填"
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', modifiers: 2 });
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', modifiers: 2 });
    await this.cdp.send('Input.insertText', { text });
    return text.length;
  }

  /** 逐字符输入(带间隔,更像真人) */
  async type(sel, text, delayMs = 60) {
    await this.waitForSelector(sel, 'visible');
    await this.scrollIntoView(sel);
    await this.evalInFrame(`(() => { document.querySelector(${JSON.stringify(sel)}).focus(); return true; })()`);
    for (const ch of text) {
      await this.cdp.send('Input.insertText', { text: ch });
      await sleep(delayMs);
    }
    return text.length;
  }

  /** 按键,如 Enter / Tab / Control+A */
  async press(key, sel) {
    if (sel) await this.evalInFrame(`(() => { document.querySelector(${JSON.stringify(sel)}).focus(); return true; })()`);
    const parts = key.split('+');
    const main = parts.pop();
    let modifiers = 0;
    for (const p of parts) {
      const lp = p.toLowerCase();
      if (lp === 'control' || lp === 'ctrl') modifiers |= 2;
      if (lp === 'alt') modifiers |= 1;
      if (lp === 'shift') modifiers |= 8;
      if (lp === 'meta') modifiers |= 4;
    }
    const codeMap = { Enter: 'Enter', Tab: 'Tab', Escape: 'Escape', Backspace: 'Backspace', ArrowDown: 'ArrowDown', ArrowUp: 'ArrowUp' };
    const code = codeMap[main] || (main.length === 1 ? 'Key' + main.toUpperCase() : main);
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: main, code, modifiers, text: main.length === 1 ? main : undefined });
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: main, code, modifiers });
    return key;
  }

  /** 滚动:bottom / top / by px / to 元素 */
  async scroll(mode, arg, times = 1) {
    for (let i = 0; i < times; i++) {
      if (mode === 'bottom') {
        await this.evalInFrame(`(() => { window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }); return true; })()`);
      } else if (mode === 'top') {
        await this.evalInFrame(`(() => { window.scrollTo({ top: 0, behavior: 'instant' }); return true; })()`);
      } else if (mode === 'by') {
        const px = toInt(arg, 800);
        await this.evalInFrame(`(() => { window.scrollBy({ top: ${px}, behavior: 'instant' }); return true; })()`);
      } else if (mode === 'to') {
        await this.scrollIntoView(String(arg));
      }
      if (times > 1) await sleep(400); // 多段滚动留出懒加载时间
    }
    const pos = await this.evalInFrame('({ x: window.scrollX, y: window.scrollY, h: document.body.scrollHeight })');
    return pos;
  }

  /** 提取:文本 / HTML / 属性 / 链接 / 表格行 */
  async extract(sel, want, attr) {
    const fn = `(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      if (!el) return { found: false };
      const want = ${JSON.stringify(want)};
      const out = { found: true, childCount: el.children.length };
      if (want.includes('text')) out.text = (el.innerText || '').trim().slice(0, 20000);
      if (want.includes('html')) out.html = (el.innerHTML || '').slice(0, 20000);
      if (want.includes('attrs')) {
        out.attrs = {};
        for (const a of el.attributes) out.attrs[a.name] = a.value;
      }
      if (want.includes('links')) {
        out.links = Array.from(el.querySelectorAll('a[href]')).slice(0, 100).map((a) => ({
          text: (a.innerText || '').trim().slice(0, 150),
          href: a.href,
        }));
      }
      if (want.includes('rows')) {
        out.rows = Array.from(el.querySelectorAll('tr')).slice(0, 300)
          .map((tr) => Array.from(tr.children).map((td) => (td.innerText || '').trim()));
      }
      ${attr ? `out.attrValue = el.getAttribute(${JSON.stringify(attr)});` : ''}
      return out;
    })()`;
    return this.evalInFrame(fn);
  }

  /** 截图(整页或视口)/ screenshot */
  async screenshot(file, fullPage) {
    const shot = await this.cdp.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: !!fullPage,
    }, 40000);
    const abs = path.resolve(file);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const buf = Buffer.from(shot.data, 'base64');
    fs.writeFileSync(abs, buf);
    return { path: abs, bytes: buf.length };
  }

  /** 导出 PDF(仅 Chromium 支持)/ print to PDF, Chromium only */
  async pdf(file, format = 'A4', landscape = false) {
    const res = await this.cdp.send('Page.printToPDF', {
      printBackground: true,
      landscape: !!landscape,
      paperWidth: format === 'Letter' ? 8.5 : 8.27,
      paperHeight: format === 'Letter' ? 11 : 11.69,
      marginTop: 0.4, marginBottom: 0.4, marginLeft: 0.4, marginRight: 0.4,
    }, 60000);
    const abs = path.resolve(file);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const buf = Buffer.from(res.data, 'base64');
    fs.writeFileSync(abs, buf);
    return { path: abs, bytes: buf.length };
  }

  /** 进入 iframe:找到 iframe 的 frameId,并为它建执行上下文 / switch into an iframe */
  async enterFrame(sel) {
    const ok = await this.waitForSelector(sel, 'attached');
    if (!ok) throw new Error('iframe 不存在 / iframe missing: ' + sel);

    // 反查:根节点 → iframe 节点 → 该节点承载的 frameId
    // root node -> iframe node -> the frameId that node hosts
    const doc = await this.cdp.send('DOM.getDocument', { depth: 0 });
    const q = await this.cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: sel });
    if (!q.nodeId) throw new Error('iframe 节点未找到 / iframe node not found: ' + sel);
    const desc = await this.cdp.send('DOM.describeNode', { nodeId: q.nodeId });
    const frameId = desc.node.frameId;
    if (!frameId) throw new Error('iframe 尚未加载 / iframe has no frame yet: ' + sel);

    this.currentFrameId = frameId;
    this.contextId = await this.ensureContext(frameId);
    return { frameId, contextId: this.contextId };
  }

  /** 回到主文档 / back to the main frame */
  async exitFrame() {
    this.currentFrameId = this.mainFrameId;
    this.contextId = await this.ensureContext(this.mainFrameId);
    return true;
  }

  /** 执行单个动作 / execute one action */
  async runAction(step) {
    const { op, rest } = step;
    const t0 = Date.now();
    let result;

    // 调试用:每步人为放慢,方便肉眼看(无头时用于观察日志节奏)
    // Debug aid: artificially slow each step down.
    if (this.opts.slowMo > 0) await sleep(this.opts.slowMo);

    switch (op) {
      case 'goto': {
        const [rawUrl, waitUntil] = splitOnce(rest);
        // {{BASE}} 由内置静态服务器替换成 http://127.0.0.1:PORT
        // {{BASE}} is replaced with the built-in server's origin.
        const url = rawUrl.startsWith('{{BASE}}')
          ? (this.baseUrl || '') + rawUrl.slice('{{BASE}}'.length)
          : rawUrl;
        const target = url.startsWith('file:') || url.includes('://') ? url : toFileUrl(url);
        const nav = await this.cdp.send('Page.navigate', { url: target }, this.opts.navTimeout);
        if (nav.errorText) throw new Error('导航失败 / navigation failed: ' + nav.errorText);

        // 导航会销毁旧的执行上下文,必须重建 —— 重建成功 = 新文档已就位
        // Navigation destroys the old execution context; rebuilding it is the
        // signal that the new document is live.
        this.currentFrameId = this.mainFrameId;
        const readyDeadline = Date.now() + this.opts.navTimeout;
        let ready = false;
        while (Date.now() < readyDeadline) {
          try {
            this.contextId = await this.ensureContext(this.mainFrameId);
            if (await this.evalInFrame('document.readyState') === 'complete') { ready = true; break; }
          } catch { /* 文档还在切换 / document still swapping */ }
          await sleep(200);
        }
        if (!ready) throw new Error('页面加载超时 / page load timeout: ' + target);

        // 动态 JS 渲染:再等资源数稳定,避免只拿到骨架屏
        // Dynamic rendering: also wait until the resource count stops growing.
        const idle = waitUntil === 'load' ? true : await this.waitNetworkIdle(this.opts.navTimeout);
        result = { url: target, ready, networkIdle: idle };
        break;
      }

      case 'waitFor':
      case 'sleepUntilSelector': {
        // 解析: <选择器> [visible|attached|hidden|detached] [超时毫秒]
        // 顺序无关,靠 token 形态判定 —— 否则 "waitFor #list li visible" 会把
        // 选择器后缀当成 state。 / order-independent token parsing.
        const parts = rest.split(/\s+/).filter(Boolean);
        const sel = parts[0];
        let state = 'visible';
        let to = this.opts.timeout;
        for (const p of parts.slice(1)) {
          if (['visible', 'attached', 'hidden', 'detached'].includes(p)) state = p;
          else if (/^\d+$/.test(p)) to = Number(p);
        }
        const ok = await this.waitForSelector(sel, state, to);
        if (!ok) throw new Error(`等待超时 / wait timeout: ${sel} (${state})`);
        result = { selector: sel, state };
        break;
      }

      case 'waitGone': {
        const parts = rest.split(/\s+/).filter(Boolean);
        const sel = parts[0];
        const to = toInt(parts.find((p) => /^\d+$/.test(p)), this.opts.timeout);
        const ok = await this.waitForSelector(sel, 'hidden', to);
        if (!ok) throw new Error(`元素未消失 / still present: ${sel}`);
        result = { selector: sel };
        break;
      }

      case 'click':
      case 'dblclick': {
        const [sel, to] = splitOnce(rest);
        await this.jitter(); // 点击前抖一下
        result = await this.click(sel, toInt(to, this.opts.timeout));
        break;
      }

      case 'fill': {
        const [sel, text] = splitOnce(rest);
        await this.jitter();
        result = { selector: sel, chars: await this.fill(sel, text) };
        break;
      }

      case 'type': {
        // type <sel> <text...> [delayMs] —— delayMs 是行尾纯数字
        const [sel, restText] = splitOnce(rest);
        const m = restText.match(/^(.*?)\s+(\d+)$/);
        const text = m ? m[1] : restText;
        const delay = m ? Number(m[2]) : 60;
        await this.jitter();
        result = { selector: sel, chars: await this.type(sel, text, delay) };
        break;
      }

      case 'press': {
        const [key, sel] = splitOnce(rest);
        result = { key: await this.press(key, sel || null) };
        break;
      }

      case 'hover': {
        const [sel] = splitOnce(rest);
        await this.scrollIntoView(sel);
        const box = await this.evalInFrame(`(() => {
          const el = document.querySelector(${JSON.stringify(sel)});
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        })()`);
        await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(box.x), y: Math.round(box.y) });
        result = { selector: sel };
        break;
      }

      case 'select': {
        const [sel, value] = splitOnce(rest);
        result = await this.evalInFrame(`(() => {
          const el = document.querySelector(${JSON.stringify(sel)});
          if (!el) return { ok: false };
          el.value = ${JSON.stringify(value)};
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return { ok: true, value: el.value };
        })()`);
        break;
      }

      case 'scroll': {
        const parts = rest.split(/\s+/);
        const mode = parts[0];
        if (mode === 'by') result = await this.scroll('by', parts[1], toInt(parts[2], 1));
        else if (mode === 'to') result = await this.scroll('to', parts[1], 1);
        else result = await this.scroll(mode, null, toInt(parts[1], 1));
        break;
      }

      case 'wait': {
        const ms = toInt(rest, 500);
        await sleep(ms);
        result = { ms };
        break;
      }

      case 'jitter': {
        await this.jitter();
        result = { range: this.opts.jitter };
        break;
      }

      case 'dialog': {
        const [mode, ...txt] = rest.split(/\s+/);
        this.dialogMode = mode === 'dismiss' ? 'dismiss' : 'accept';
        this.dialogPromptText = txt.join(' ');
        result = { mode: this.dialogMode, promptText: this.dialogPromptText };
        break;
      }

      case 'listen': {
        // 注册 URL 子串模式;命中该模式的响应会被自动捕获。
        // Register a URL substring; matching responses get captured automatically.
        const pat = rest.trim();
        if (!pat) throw new Error('listen 需要 URL 子串 / listen needs a URL substring');
        this.apiPatterns.push(pat);
        result = { patterns: this.apiPatterns };
        break;
      }

      case 'waitApi': {
        // 等一条命中的响应,直接拿解析后的 JSON —— "等接口"而不是"等元素"
        // Wait for a matching response and return its parsed JSON.
        const parts = rest.split(/\s+/).filter(Boolean);
        const pat = parts[0];
        const to = toInt(parts[1], this.opts.timeout);
        if (pat && !this.apiPatterns.includes(pat)) this.apiPatterns.push(pat);

        const hit = await this.waitForApi(pat, to);
        result = {
          url: hit.url,
          status: hit.status,
          mime: hit.mime,
          json: hit.json === undefined ? null : hit.json,
        };
        break;
      }

      case 'scrollLoad': {
        // 无限滚动:滚到底 + 等接口 + 按接口计数判停
        // Infinite scroll: scroll to bottom, await the API, stop on API-count idle.
        const parts = rest.split(/\s+/).filter(Boolean);
        const pat = parts[0];
        const maxRounds = toInt(parts[1], 20);
        const idle = toInt(parts[2], 4000);
        if (!pat) throw new Error('scrollLoad 需要 <apiPattern> [maxRounds] [idleMs]');
        result = await this.infiniteScroll(pat, maxRounds, idle, this.opts.scrollIdleRounds);
        break;
      }

      case 'paginate': {
        // 翻页:只要"下一页"按钮还可见 → 点它 → 等新一页的接口 → 收集
        // 按钮消失即停,所以不需要预先知道总页数(仍有 maxPages 兜底)。
        // Loop while the "next" button is visible: click, await the API, collect.
        // Stops when the button disappears; maxPages is only a safety net.
        const parts = rest.split(/\s+/).filter(Boolean);
        const nextSel = parts[0];
        const pat = parts[1];
        const maxPages = toInt(parts[2], 10);
        if (!nextSel || !pat) {
          throw new Error('paginate 需要 <nextSel> <apiPattern> [maxPages]');
        }
        if (!this.apiPatterns.includes(pat)) this.apiPatterns.push(pat);

        const items = [];
        let pages = 0;
        for (let p = 0; p < maxPages; p++) {
          if (!(await this.isVisible(nextSel))) break;
          await this.jitter();
          await this.click(nextSel);
          await sleep(250);
          const hit = await this.waitForApi(pat, this.opts.timeout);
          pages += 1;
          const payload = hit.json;
          const arr = Array.isArray(payload?.items)
            ? payload.items
            : Array.isArray(payload)
              ? payload
              : [payload];
          for (const it of arr) items.push(it);
        }
        result = { pages, itemCount: items.length, items };
        break;
      }

      case 'dumpApi': {
        result = {
          count: this.apiCaptures.length,
          items: this.apiCaptures.map((c) => ({
            url: c.url,
            status: c.status,
            mime: c.mime,
            json: c.json === undefined ? null : c.json,
            bodyLength: c.body ? c.body.length : 0,
          })),
        };
        break;
      }

      case 'cookies': {
        // cookies save <file> —— 导出全部 cookie(登录态复用)
        // cookies load <file> —— 注入 cookie 到新会话
        const [sub, file] = rest.split(/\s+/);
        if (sub === 'save') {
          const all = await this.cdp.send('Network.getAllCookies');
          const abs = path.resolve(file);
          fs.mkdirSync(path.dirname(abs), { recursive: true });
          fs.writeFileSync(abs, JSON.stringify(all.cookies, null, 2));
          result = { saved: abs, count: all.cookies.length };
        } else if (sub === 'load') {
          const abs = path.resolve(file);
          const cookies = JSON.parse(fs.readFileSync(abs, 'utf8'));
          await this.cdp.send('Network.setCookies', { cookies });
          result = { loaded: abs, count: cookies.length };
        } else {
          throw new Error('cookies 子命令必须是 save 或 load / must be save|load');
        }
        break;
      }

      case 'frame': {
        if (rest.trim() === '--main' || rest.trim() === '') {
          result = await this.exitFrame();
        } else {
          result = await this.enterFrame(rest.trim());
        }
        break;
      }

      case 'extract': {
        const parts = rest.split(/\s+/);
        const sel = parts[0];
        const flags = parts.slice(1);
        const attr = flags.find((f) => f.startsWith('attr:'))?.slice(5) || null;
        const want = flags.filter((f) => !f.startsWith('attr:'));
        if (want.length === 0) want.push('text');
        const data = await this.extract(sel, want, attr);
        if (!data?.found) throw new Error(`提取失败:选择器没命中 / selector not found: ${sel}`);
        result = data;
        break;
      }

      case 'screenshot': {
        const [file, mode] = splitOnce(rest);
        result = await this.screenshot(file, mode !== 'viewport');
        break;
      }

      case 'pdf': {
        const parts = rest.split(/\s+/);
        const file = parts[0];
        const format = parts[1] || 'A4';
        const landscape = parts.includes('landscape');
        result = await this.pdf(file, format, landscape);
        break;
      }

      case 'eval': {
        result = await this.evalInFrame(rest, this.opts.timeout);
        break;
      }

      case 'expectText': {
        const [sel, ...needle] = rest.split(/\s+/);
        const text = String(needle.join(' '));
        const got = await this.evalInFrame(`(() => {
          const el = document.querySelector(${JSON.stringify(sel)});
          return el ? (el.innerText || '') : null;
        })()`);
        if (got === null) throw new Error('断言失败:元素不存在 / element missing: ' + sel);
        if (!got.includes(text)) throw new Error(`断言失败:文本不含 "${text}" / assertion failed`);
        result = { selector: sel, contains: text };
        break;
      }

      default:
        throw new Error('未知动作 / unknown op: ' + op);
    }

    return { result, ms: Date.now() - t0 };
  }
}

// ---------------------------------------------------------------------------
// 6. 主流程:启动 → 执行脚本 → 重试 → 收尾 / main: launch, run, retry, cleanup
// ---------------------------------------------------------------------------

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

  let chrome = null;
  let cdp = null;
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

    const runner = new Runner(cdp, opts);
    runner.baseUrl = staticSrv ? staticSrv.base : '';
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

    // 资源拦截:挡掉图片/字体/媒体,显著加快加载
    // opts.blockTypes 已在 parse 阶段归一化成 CDP 的 PascalCase 枚举(Image/Font/…),
    // 小写原样送进 patterns 会被协议层整条拒绝 → 看起来"拦截 0 个请求"。
    // 本机 Chrome 不认的枚举值由 enableFetchBlocking() 逐个剔除后重试。
    // opts.blockTypes is already normalized to CDP's PascalCase enum; passing raw
    // lowercase values makes the protocol reject the whole pattern list. Values the
    // local Chrome does not implement are dropped one by one by enableFetchBlocking().
    if (opts.blockTypes.length) {
      // 先挂 handler 再开拦截:反过来的话,enable 与 handler 之间到达的暂停请求
      // 没人处理,页面就会卡在 pending 上。
      // Register the handler before enabling; requests paused in between would
      // otherwise sit unanswered and stall the page.
      cdp.on('Fetch.requestPaused', async (p) => {
        try { await cdp.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }); }
        catch { /* 已取消 / already gone */ }
      });
      await cdp.send('Network.setBlockedURLs', { urls: [] }).catch(() => {});
      const enabled = await enableFetchBlocking(cdp, opts.blockTypes);
      opts.blockTypesActive = enabled.active;
      if (enabled.error) {
        // 不静默丢:拦截没装上必须让调用方看得见
        // Never swallow this: if blocking is not active, say so.
        warn(`资源拦截未生效 / resource blocking inactive (Fetch.enable rejected: ${enabled.error})`);
      } else if (!enabled.active.length) {
        // 请求拦截却一个类型都装不上 → 不能 exit 0 假装拦住了
        // Blocking was requested but nothing is active: never exit 0 pretending it worked.
        throw Object.assign(
          new Error(
            `--block 列出的类型全部被本机 Chrome 协议拒绝,拦截未生效 / ` +
            `no --block type accepted by this Chrome (requested: ${opts.blockTypes.join(', ')})`
          ),
          { noRetry: true } // 配置类错误,重试不会变好
        );
      }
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

    const payload = {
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
    if (staticSrv) {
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
  }
}

/** 从步骤结果里收集产物路径与字节数 / gather artifact paths and sizes */
function collectArtifacts(steps) {
  const out = {};
  for (const s of steps) {
    if (!s.ok) continue;
    if (s.op === 'screenshot' || s.op === 'pdf') {
      out[s.op] = s.result;
    }
  }
  return out;
}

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
  };

  if (!args.script) throw new Error('缺少 --script / need --script <plan.txt>');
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
      // From here on warnings stream immediately; finish() is skipped on SIGTERM.
      warnStreaming = true;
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
