// ============================================================================
// browser_auto_lib/cdp.mjs —— CDP 客户端 + Fetch 域资源拦截(--block)
// minimal CDP client plus Fetch-domain resource blocking
//
// 职责 / Owns:
//   CDP 类(connect / on / send / evalJson / close)
//   BLOCK_TYPE_MAP / normalizeBlockTypes / enableFetchBlocking
//
// 禁止 / Must not:
//   不含动作语义、选择器、页面断言;不启动浏览器。
//
// 依赖方向 / Dependency: cdp → args(:oneLine / :warn)
// ============================================================================

import { oneLine, warn } from './args.mjs';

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

export const BLOCK_TYPE_MAP = new Map([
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
/**
 * @param {string[]} tokens
 * @returns {string[]}
 */
export function normalizeBlockTypes(tokens) {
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
/**
 * 资源拦截安装结果 / resource-blocking install result.
 * @typedef {object} BlockResult
 * @property {string[]} active
 * @property {string | null} error
 */

/**
 * @param {CDP} cdp
 * @param {string[]} types
 * @returns {Promise<BlockResult>}
 */
export async function enableFetchBlocking(cdp, types) {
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

/**
 * 在页面会话上装好资源拦截(--block):先挂暂停请求处理器、清空 URL 黑名单,
 * 再调 enableFetchBlocking 逐个剔除本机不认的枚举值。
 * 返回 { active, error };error 时只告警(不静默);一个类型都装不上 → 抛配置类
 * 错误(noRetry),调用方重试无意义。
 * Install --block on a page session: register the pause handler first, then enable
 * fetch blocking. Returns { active, error }; throws a noRetry config error when no
 * type could be installed (retrying cannot fix it).
 */
/**
 * @param {CDP} cdp
 * @param {string[]} types
 * @returns {Promise<BlockResult>}
 */
export async function installResourceBlocking(cdp, types) {
  // 先挂 handler 再开拦截:反过来的话,enable 与 handler 之间到达的暂停请求
  // 没人处理,页面就会卡在 pending 上。
  // Register the handler before enabling; requests paused in between would
  // otherwise sit unanswered and stall the page.
  cdp.on('Fetch.requestPaused', async (p) => {
    try { await cdp.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }); }
    catch { /* 已取消 / already gone */ }
  });
  await cdp.send('Network.setBlockedURLs', { urls: [] }).catch(() => {});
  const enabled = await enableFetchBlocking(cdp, types);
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
        `no --block type accepted by this Chrome (requested: ${types.join(', ')})`
      ),
      { noRetry: true } // 配置类错误,重试不会变好
    );
  }
  return enabled;
}

// ---------------------------------------------------------------------------
// 3. CDP 客户端 / minimal CDP client
// ---------------------------------------------------------------------------
export class CDP {
  /** @param {string} wsUrl */
  constructor(wsUrl) {
    /** @type {string} */
    this.wsUrl = wsUrl;
    /** @type {number} */
    this.nextId = 0;
    /** @type {Map<number, { resolve: (value: any) => void, reject: (err: any) => void }>} */
    this.pending = new Map();
    /** @type {Map<string, Set<(params: any) => void>>} method -> Set<fn> */
    this.listeners = new Map();
    /** @type {WebSocket | null} */
    this.ws = null;
  }

  /** @returns {Promise<void>} */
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

  /**
   * @param {string} method
   * @param {(params: any) => void} fn
   * @returns {() => void}
   */
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
    return () => this.listeners.get(method)?.delete(fn);
  }

  /**
   * @param {string} method
   * @param {Record<string, any>} [params]
   * @param {number} [timeoutMs]
   * @returns {Promise<any>}
   */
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

  /**
   * 页面内求值,返回 JSON 值 / evaluate in the page, return plain JSON
   * @param {string} expression
   * @param {number} [timeoutMs]
   * @param {string} [contextId]
   * @returns {Promise<any>}
   */
  async evalJson(expression, timeoutMs = 30000, contextId) {
    /** @type {Record<string, any>} */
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

  /** @returns {void} */
  close() { try { this.ws?.close(); } catch { /* ignore */ } }
}
