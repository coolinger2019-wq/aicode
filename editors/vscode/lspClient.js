'use strict';

// lspClient.js — P3-D 极简零依赖 LSP 客户端与字节级分帧（纯 Node CJS，不依赖 `vscode`）。
// 设计要点：
//   - Content-Length 一律按 UTF-8 字节计（与 src/lsp.js LspServer 同口径），中文/emoji 不截断；
//   - MessageParser 增量解析 split/coalesced chunk、多字节 UTF-8 边界、额外头部、坏帧跳过；
//   - LspClient 用 child_process.spawn 启动 `ming lsp`（stdio JSON-RPC），支持 initialize、
//     didOpen/didChange/didSave/didClose、hover/completion/definition/documentSymbol、
//     publishDiagnostics 事件、stderr 捕获、shutdown/exit 与超时清理；
//   - 所有协议逻辑集中在此模块，供离线测试直接驱动真实 `ming lsp` 子进程；
//     editors/vscode/extension.js 只做薄薄的 vscode API 适配。

const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');

const HEADER_SEP = Buffer.from('\r\n\r\n', 'ascii');
const DEFAULT_MAX_MESSAGE_BYTES = 16 * 1024 * 1024; // 16 MiB：防异常对端声明超大 Content-Length 导致无界等待/缓存

// 编码一条 JSON-RPC 消息：Content-Length 为 UTF-8 字节数（非字符数）。
function encodeMessage(obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'ascii');
  return Buffer.concat([header, body]);
}

// 增量解析器：push(chunk) 返回本次可解出的完整消息数组（Buffer 或 string 入参）。
class MessageParser {
  constructor(options = {}) {
    this.buffer = Buffer.alloc(0);
    this.invalidFrames = 0;
    this.maxHeaderBytes = Number.isInteger(options.maxHeaderBytes) && options.maxHeaderBytes > 0
      ? options.maxHeaderBytes : 65536;
    this.maxMessageBytes = Number.isInteger(options.maxMessageBytes) && options.maxMessageBytes > 0
      ? options.maxMessageBytes : DEFAULT_MAX_MESSAGE_BYTES;
  }

  get pendingBytes() {
    return this.buffer.length;
  }

  push(chunk) {
    if (chunk === undefined || chunk === null) return [];
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    if (bytes.length > 0) {
      this.buffer = this.buffer.length > 0 ? Buffer.concat([this.buffer, bytes]) : bytes;
    }
    const out = [];
    for (;;) {
      const sep = this.buffer.indexOf(HEADER_SEP);
      if (sep === -1) {
        // 头部长期不完整（异常对端）：丢弃缓冲防止无限增长；计为坏帧。
        if (this.buffer.length > this.maxHeaderBytes) {
          this.buffer = Buffer.alloc(0);
          this.invalidFrames += 1;
        }
        break;
      }
      if (sep > this.maxHeaderBytes) {
        this.invalidFrames += 1;
        this.buffer = this.buffer.slice(sep + HEADER_SEP.length);
        continue;
      }
      const head = this.buffer.subarray(0, sep).toString('ascii');
      let len = -1;
      for (const line of head.split('\r\n')) {
        const m = /^content-length\s*:\s*(\d+)\s*$/i.exec(line);
        if (m) { len = Number(m[1]); break; }
      }
      if (!Number.isSafeInteger(len) || len < 0 || len > this.maxMessageBytes) {
        // 非法/超大 Content-Length：丢弃该头部块并计坏帧，不等待/缓存声称的超大体。
        this.invalidFrames += 1;
        this.buffer = this.buffer.slice(sep + HEADER_SEP.length);
        continue;
      }
      const bodyStart = sep + HEADER_SEP.length;
      const total = bodyStart + len;
      if (this.buffer.length < total) break; // 等待剩余字节
      const body = this.buffer.subarray(bodyStart, total).toString('utf8');
      this.buffer = this.buffer.slice(total);
      let msg;
      try {
        msg = JSON.parse(body);
      } catch {
        this.invalidFrames += 1;
        continue;
      }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
        this.invalidFrames += 1;
        continue;
      }
      out.push(msg);
    }
    return out;
  }
}

class LspResponseError extends Error {
  constructor(error, method) {
    const message = error && typeof error.message === 'string' ? error.message : 'LSP request failed';
    super(`${method}: ${message}`);
    this.name = 'LspResponseError';
    this.code = error ? error.code : undefined;
    this.data = error ? error.data : undefined;
    this.method = method;
  }
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`timeout after ${ms}ms`));
    }, ms);
    if (typeof timer.unref === 'function') timer.unref();
    promise.then(
      (value) => { if (settled) return; settled = true; clearTimeout(timer); resolve(value); },
      (err) => { if (settled) return; settled = true; clearTimeout(timer); reject(err); },
    );
  });
}

class LspClient extends EventEmitter {
  constructor(options = {}) {
    super();
    this.command = typeof options.command === 'string' && options.command ? options.command : 'ming';
    this.args = Array.isArray(options.args) ? options.args.map(String) : [];
    this.cwd = options.cwd;
    this.env = options.env && typeof options.env === 'object' ? options.env : process.env;
    this.child = null;
    this.parser = new MessageParser();
    this.nextId = 1;
    this.pending = new Map();
    this.serverCapabilities = null;
    this.serverInfo = null;
    this._exited = false;
    this._exitInfo = null;
    this._exitEmitted = false;
    this._stderr = '';
    this._stderrLimit = 16384;
    this._closeWaiters = [];
  }

  get isRunning() {
    return !!this.child && !this._exited
      && !!this.child.stdin && !this.child.stdin.destroyed && !this.child.stdin.writableEnded;
  }

  get pendingCount() {
    return this.pending.size;
  }

  get stderrText() {
    return this._stderr;
  }

  get exitInfo() {
    return this._exitInfo;
  }

  start() {
    if (this.child) throw new Error('LspClient already started');
    const child = spawn(this.command, this.args, {
      cwd: this.cwd,
      env: this.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.child = child;

    child.stdout.on('data', (chunk) => {
      let msgs;
      try {
        msgs = this.parser.push(chunk);
      } catch (err) {
        this._emitClientError(err);
        return;
      }
      for (const msg of msgs) this._handleMessage(msg);
    });
    child.stdout.on('error', (err) => this._emitClientError(err));

    child.stderr.on('data', (chunk) => {
      const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      this._stderr = (this._stderr + text).slice(-this._stderrLimit);
      this.emit('stderr', text);
    });
    child.stderr.on('error', () => {});

    if (child.stdin) {
      child.stdin.on('error', (err) => {
        this._emitClientError(err);
        this._rejectAll(err);
      });
    }

    child.on('error', (err) => {
      this._exited = true;
      this._exitInfo = { code: null, signal: null, error: err.message };
      this._rejectAll(err);
      this._emitClientError(err);
      this._finishExit();
    });

    child.on('close', (code, signal) => {
      this._exited = true;
      this._exitInfo = { code, signal };
      const err = new Error(`Ming language server exited (code=${code}${signal ? `, signal=${signal}` : ''})`);
      err.code = code;
      err.signal = signal;
      err.exited = true;
      this._rejectAll(err);
      this._finishExit();
    });

    return this;
  }

  _emitClientError(err) {
    if (this.listenerCount('clientError') > 0) this.emit('clientError', err);
  }

  _finishExit() {
    const info = this._exitInfo;
    for (const resolve of this._closeWaiters.splice(0)) resolve(info);
    if (!this._exitEmitted) {
      this._exitEmitted = true;
      this.emit('exit', info);
    }
  }

  _rejectAll(err) {
    if (this.pending.size === 0) return;
    const entries = [...this.pending.values()];
    this.pending.clear();
    for (const p of entries) p.reject(err);
  }

  _sendRaw(msg) {
    if (!this.isRunning) throw new Error('Ming language server is not running');
    this.child.stdin.write(encodeMessage(msg));
  }

  sendNotification(method, params) {
    const msg = { jsonrpc: '2.0', method };
    if (params !== undefined) msg.params = params;
    this._sendRaw(msg);
  }

  sendRequest(method, params) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      const msg = { jsonrpc: '2.0', id, method };
      if (params !== undefined) msg.params = params;
      try {
        this._sendRaw(msg);
      } catch (err) {
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  _handleMessage(msg) {
    if (msg.id !== undefined && msg.id !== null && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new LspResponseError(msg.error, p.method));
      else p.resolve(msg.result);
      return;
    }
    if (typeof msg.method === 'string') {
      if (msg.id !== undefined && msg.id !== null) {
        // 语言服务器当前不向客户端发请求；最小客户端回应 MethodNotFound 并广播事件。
        try {
          this._sendRaw({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `client does not support: ${msg.method}` } });
        } catch { /* 已退出时忽略 */ }
        this.emit('serverRequest', msg);
        return;
      }
      if (msg.method === 'textDocument/publishDiagnostics') this.emit('diagnostics', msg.params || { uri: '', diagnostics: [] });
      this.emit('notification', msg.method, msg.params);
      return;
    }
    this.emit('message', msg);
  }

  async initialize(params) {
    const initParams = params && typeof params === 'object' ? params : {};
    const result = await this.sendRequest('initialize', initParams);
    this.serverCapabilities = (result && result.capabilities) || {};
    this.serverInfo = (result && result.serverInfo) || null;
    this.sendNotification('initialized', {});
    this.emit('initialized', result);
    return result;
  }

  didOpen(uri, text, options = {}) {
    this.sendNotification('textDocument/didOpen', {
      textDocument: {
        uri,
        languageId: options.languageId || 'ming',
        version: options.version === undefined ? 1 : options.version,
        text,
      },
    });
  }

  didChange(uri, text, version) {
    this.sendNotification('textDocument/didChange', {
      textDocument: { uri, version: version === undefined ? 2 : version },
      contentChanges: [{ text }],
    });
  }

  didSave(uri, text) {
    const params = { textDocument: { uri } };
    if (text !== undefined) params.text = text;
    this.sendNotification('textDocument/didSave', params);
  }

  didClose(uri) {
    this.sendNotification('textDocument/didClose', { textDocument: { uri } });
  }

  _positionParams(uri, position) {
    return {
      textDocument: { uri },
      position: { line: position.line, character: position.character },
    };
  }

  hover(uri, position) {
    return this.sendRequest('textDocument/hover', this._positionParams(uri, position));
  }

  completion(uri, position) {
    return this.sendRequest('textDocument/completion', this._positionParams(uri, position));
  }

  definition(uri, position) {
    return this.sendRequest('textDocument/definition', this._positionParams(uri, position));
  }

  documentSymbol(uri) {
    return this.sendRequest('textDocument/documentSymbol', { textDocument: { uri } });
  }

  shutdown() {
    if (!this.isRunning) return Promise.resolve(null);
    return this.sendRequest('shutdown', null);
  }

  exit() {
    if (!this.isRunning) return;
    this.sendNotification('exit');
  }

  waitForExit() {
    if (this._exited || !this.child) return Promise.resolve(this._exitInfo);
    return new Promise((resolve) => this._closeWaiters.push(resolve));
  }

  kill(signal = 'SIGTERM') {
    if (this.child && !this._exited) {
      try { this.child.kill(signal); } catch { /* 已退出 */ }
    }
    this._rejectAll(new Error('Ming language server killed'));
  }

  // 优雅关闭：shutdown 请求 → exit 通知 → 等子进程退出；超时/失败则 kill。
  async close(timeoutMs = 1500) {
    if (!this.child) {
      this._rejectAll(new Error('LspClient closed'));
      return;
    }
    if (!this._exited) {
      if (this.isRunning) {
        try {
          await withTimeout(this.sendRequest('shutdown', null), Math.max(100, Math.floor(timeoutMs / 2)));
          this.sendNotification('exit');
        } catch {
          // fall through to wait/kill
        }
      }
      try {
        await withTimeout(this.waitForExit(), Math.max(200, timeoutMs));
      } catch {
        try { this.kill(); } catch { /* ignore */ }
      }
      if (!this._exited) {
        try { await withTimeout(this.waitForExit(), 500); } catch { /* ignore */ }
      }
    }
    this._rejectAll(new Error('LspClient closed'));
  }

  async dispose(timeoutMs = 1500) {
    await this.close(timeoutMs);
  }
}

// 解析 `ming.path` 配置为可 spawn 的命令：
//   - 以 .js/.mjs/.cjs 结尾 → `node <file> lsp`（开发模式直接指向 bin/ming.js）；
//   - 其余（默认 `ming`）→ `<path> lsp`（PATH 中的 ming 可执行，或本机构建产物）。
function resolveServerCommand(options = {}) {
  const raw = typeof options.mingPath === 'string' && options.mingPath.trim() !== ''
    ? options.mingPath.trim()
    : 'ming';
  const lower = raw.toLowerCase();
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    const nodePath = typeof options.nodePath === 'string' && options.nodePath ? options.nodePath : process.execPath;
    // 真实 VS Code Extension Host 中 process.execPath 是 Electron 可执行文件：显式设置
    // ELECTRON_RUN_AS_NODE=1 让其以 Node 模式运行 .js（普通 Node 可执行会忽略该变量）。
    return { command: nodePath, args: [raw, 'lsp'], env: { ELECTRON_RUN_AS_NODE: '1' } };
  }
  return { command: raw, args: ['lsp'] };
}

module.exports = {
  encodeMessage,
  MessageParser,
  LspClient,
  LspResponseError,
  resolveServerCommand,
};
