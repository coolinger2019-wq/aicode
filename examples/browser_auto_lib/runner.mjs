// ============================================================================
// browser_auto_lib/runner.mjs —— Runner 类 + 全部动作 + 步骤产物归并(collectArtifacts)
// the Runner (every action) plus artifact collection
//
// 职责 / Owns:
//   Runner(init / ensureContext / 帧切换 / dialog 钩子 / API 捕获 / 25 分支 27 op)
//   collectArtifacts
//
// 禁止 / Must not:
//   不启动浏览器、不建 CDP、不建服务器、不 parse argv;
//   不写 stdout/stderr(结果只经 steps 返回)。
//
// 依赖方向 / Dependency: runner → args(:toInt / :toFileUrl / :sleep / :randInt)+ script(:splitOnce)
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';

import { toInt, toFileUrl, sleep, randInt } from './args.mjs';
import { splitOnce } from './script.mjs';

// ---------------------------------------------------------------------------
// 5. 页面动作执行器 / action executor
// ---------------------------------------------------------------------------

export class Runner {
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

/** 从步骤结果里收集产物路径与字节数 / gather artifact paths and sizes */
export function collectArtifacts(steps) {
  const out = {};
  for (const s of steps) {
    if (!s.ok) continue;
    if (s.op === 'screenshot' || s.op === 'pdf') {
      out[s.op] = s.result;
    }
  }
  return out;
}
