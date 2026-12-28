'use strict';

// extension.js — P3-D VS Code 扩展的薄宿主适配层（CommonJS，零第三方依赖）。
// 注意：本文件只能在 VS Code Extension Host 内运行（require('vscode')）；
// 协议逻辑全部在 ./lspClient.js（纯 Node，可离线测试）。仓库内测试用 mock vscode
// 驱动本文件（见 tests/vscode_ext_test.mjs），但**未在真实 VS Code GUI 宿主中验证**，
// 也未打包 .vsix / 上架 Marketplace；状态与限制见 docs/vscode.md。

const path = require('node:path');
const vscode = require('vscode');
const { LspClient, resolveServerCommand } = require('./lspClient.js');
const { mapCompletionKind, mapSymbolKind } = require('./kindMap.js');

let client = null;
let diagnostics = null;
let output = null;
let ownedDisposables = [];

function logLine(text) {
  if (output) {
    try { output.appendLine(String(text)); } catch { /* ignore */ }
  }
}

function logError(where, err) {
  logLine(`[${where}] ${err && err.stack ? err.stack : String(err)}`);
}

function getConfiguredMingPath() {
  const cfg = vscode.workspace.getConfiguration('ming');
  const value = cfg && typeof cfg.get === 'function' ? cfg.get('path', 'ming') : 'ming';
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : 'ming';
}

function isMingDocument(document) {
  return !!document && document.languageId === 'ming' && document.uri && typeof document.uri.toString === 'function';
}

function documentUriString(document) {
  return document.uri.toString();
}

function toRange(range) {
  const start = (range && range.start) || { line: 0, character: 0 };
  const end = (range && range.end) || start;
  return new vscode.Range(
    new vscode.Position(start.line || 0, start.character || 0),
    new vscode.Position(end.line || 0, end.character || 0),
  );
}

function toSeverity(severity) {
  const table = vscode.DiagnosticSeverity || { Error: 0, Warning: 1, Information: 2, Hint: 3 };
  if (severity === 2) return table.Warning;
  if (severity === 3) return table.Information;
  if (severity === 4) return table.Hint;
  return table.Error;
}

function toDiagnostic(d) {
  const message = d && d.message !== undefined && d.message !== null ? String(d.message) : '';
  const diagnostic = new vscode.Diagnostic(toRange(d && d.range), message, toSeverity(d && d.severity));
  if (d && d.code !== undefined && d.code !== null) diagnostic.code = d.code;
  if (d && d.source !== undefined && d.source !== null) diagnostic.source = d.source;
  return diagnostic;
}

function publishDiagnostics(sourceClient, params) {
  if (!diagnostics || sourceClient !== client || !params) return;
  const list = Array.isArray(params.diagnostics) ? params.diagnostics : [];
  let uri;
  try {
    uri = vscode.Uri.parse(params.uri);
  } catch (err) {
    logError('diagnostics-uri', err);
    return;
  }
  try {
    diagnostics.set(uri, list.map(toDiagnostic));
  } catch (err) {
    logError('diagnostics-set', err);
  }
}

function sendDidOpen(document) {
  if (!client || !client.isRunning || !isMingDocument(document)) return;
  try {
    client.didOpen(documentUriString(document), document.getText(), { languageId: 'ming', version: document.version });
  } catch (err) {
    logError('didOpen', err);
  }
}

function sendDidChange(document) {
  if (!client || !client.isRunning || !isMingDocument(document)) return;
  try {
    client.didChange(documentUriString(document), document.getText(), document.version);
  } catch (err) {
    logError('didChange', err);
  }
}

function sendDidSave(document) {
  if (!client || !client.isRunning || !isMingDocument(document)) return;
  try {
    client.didSave(documentUriString(document));
  } catch (err) {
    logError('didSave', err);
  }
}

function sendDidClose(document) {
  if (!isMingDocument(document)) return;
  const uriString = documentUriString(document);
  if (client && client.isRunning) {
    try {
      client.didClose(uriString);
    } catch (err) {
      logError('didClose', err);
    }
  }
  if (diagnostics) {
    try {
      const uri = vscode.Uri.parse(uriString);
      diagnostics.delete(uri);
    } catch { /* ignore */ }
  }
}

// 串行化启动/停止/重启：连续配置变更事件不会并发 stop/start 或遗留陈旧子进程。
let lifecycleQueue = Promise.resolve();
function enqueueLifecycle(task) {
  const run = lifecycleQueue.then(task, task);
  lifecycleQueue = run.then(() => undefined, () => undefined);
  return run;
}

function startClient() {
  return enqueueLifecycle(() => doStartClient());
}

async function doStartClient() {
  await stopClient();
  const mingPath = getConfiguredMingPath();
  const resolved = resolveServerCommand({ mingPath });
  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0
    ? vscode.workspace.workspaceFolders[0] : null;
  const folderUri = folder && folder.uri && typeof folder.uri.toString === 'function' ? folder.uri.toString() : null;
  const cwd = folder && folder.uri && typeof folder.uri.fsPath === 'string' && folder.uri.fsPath
    ? folder.uri.fsPath : undefined;
  // resolved.env 携带 ELECTRON_RUN_AS_NODE=1（.js 路径）：在真实 VS Code 宿主里让 Electron 以 Node 运行脚本。
  const childEnv = resolved.env ? { ...process.env, ...resolved.env } : process.env;
  const c = new LspClient({ command: resolved.command, args: resolved.args, cwd, env: childEnv });
  client = c;

  c.on('diagnostics', (params) => publishDiagnostics(c, params));
  c.on('stderr', (text) => logLine(`[stderr] ${String(text).replace(/\r?\n$/, '')}`));
  c.on('clientError', (err) => logLine(`[client] ${err && err.message ? err.message : String(err)}`));
  c.on('exit', (info) => logLine(`[server] exited code=${info && info.code}`));

  try {
    c.start();
    const params = {
      processId: process.pid,
      rootUri: folderUri,
      capabilities: {},
      workspaceFolders: folderUri ? [{ uri: folderUri, name: (folder && folder.name) || path.basename(cwd || '') }] : null,
    };
    const result = await c.initialize(params);
    const info = (result && result.serverInfo) || {};
    logLine(`[server] started ${info.name || 'ming-lsp'}${info.version ? ' ' + info.version : ''} (${mingPath})`);
    for (const doc of vscode.workspace.textDocuments || []) sendDidOpen(doc);
    return client;
  } catch (err) {
    logLine(`[startup] ${err && err.stack ? err.stack : String(err)}`);
    if (client === c) client = null;
    try { await c.dispose(300); } catch { /* ignore */ }
    if (vscode.window && typeof vscode.window.showWarningMessage === 'function') {
      const reason = err && err.message ? err.message : String(err);
      vscode.window.showWarningMessage(`Ming language server failed to start (${mingPath}): ${reason}`);
    }
    return null;
  }
}

async function stopClient() {
  const c = client;
  client = null;
  if (!c) return;
  try {
    await c.close(1500);
  } catch (err) {
    logError('stop', err);
  }
  try { c.removeAllListeners(); } catch { /* ignore */ }
  try { c.kill(); } catch { /* ignore */ }
}

function activeClient() {
  return client && client.isRunning ? client : null;
}

function registerProviders(context) {
  const add = (disposable) => {
    ownedDisposables.push(disposable);
    if (context && Array.isArray(context.subscriptions)) context.subscriptions.push(disposable);
  };

  add(vscode.languages.registerHoverProvider('ming', {
    provideHover(document, position) {
      const c = activeClient();
      if (!c || !isMingDocument(document)) return null;
      return Promise.resolve(c.hover(documentUriString(document), { line: position.line, character: position.character }))
        .then((result) => {
          if (!result) return null;
          const contents = result.contents;
          if (typeof contents === 'string') return new vscode.Hover(new vscode.MarkdownString(contents));
          if (contents && typeof contents === 'object' && !Array.isArray(contents)) {
            if (typeof contents.value === 'string') {
              const text = contents.language ? `\`\`\`${contents.language}\n${contents.value}\n\`\`\`` : contents.value;
              return new vscode.Hover(new vscode.MarkdownString(text));
            }
          }
          return null;
        })
        .catch((err) => { logError('hover', err); return null; });
    },
  }));

  add(vscode.languages.registerCompletionItemProvider('ming', {
    provideCompletionItems(document, position) {
      const c = activeClient();
      if (!c || !isMingDocument(document)) return null;
      return Promise.resolve(c.completion(documentUriString(document), { line: position.line, character: position.character }))
        .then((result) => {
          if (!result) return null;
          const rawItems = Array.isArray(result) ? result : (Array.isArray(result.items) ? result.items : []);
          const items = rawItems.map((raw) => {
            const item = new vscode.CompletionItem(raw.label, mapCompletionKind(raw.kind, vscode.CompletionItemKind));
            if (raw.detail !== undefined) item.detail = raw.detail;
            if (typeof raw.documentation === 'string') item.documentation = raw.documentation;
            else if (raw.documentation && typeof raw.documentation.value === 'string') {
              item.documentation = new vscode.MarkdownString(raw.documentation.value);
            }
            if (raw.insertText !== undefined) item.insertText = raw.insertText;
            if (raw.sortText !== undefined) item.sortText = raw.sortText;
            return item;
          });
          if (typeof vscode.CompletionList === 'function' && result && !Array.isArray(result)) {
            return new vscode.CompletionList(items, !!result.isIncomplete);
          }
          return items;
        })
        .catch((err) => { logError('completion', err); return null; });
    },
  }));

  add(vscode.languages.registerDefinitionProvider('ming', {
    provideDefinition(document, position) {
      const c = activeClient();
      if (!c || !isMingDocument(document)) return null;
      return Promise.resolve(c.definition(documentUriString(document), { line: position.line, character: position.character }))
        .then((result) => {
          if (!result) return null;
          const toLocation = (loc) => new vscode.Location(vscode.Uri.parse(loc.uri), toRange(loc.range));
          return Array.isArray(result) ? result.map(toLocation) : toLocation(result);
        })
        .catch((err) => { logError('definition', err); return null; });
    },
  }));

  add(vscode.languages.registerDocumentSymbolProvider('ming', {
    provideDocumentSymbols(document) {
      const c = activeClient();
      if (!c || !isMingDocument(document)) return null;
      return Promise.resolve(c.documentSymbol(documentUriString(document)))
        .then((result) => {
          if (!result || !Array.isArray(result)) return null;
          const toSymbol = (sym) => {
            const range = toRange(sym.range);
            const selectionRange = toRange(sym.selectionRange || sym.range);
            const symbol = new vscode.DocumentSymbol(sym.name, sym.detail || '', mapSymbolKind(sym.kind, vscode.SymbolKind), range, selectionRange);
            if (Array.isArray(sym.children)) symbol.children = sym.children.map(toSymbol);
            return symbol;
          };
          return result.map(toSymbol);
        })
        .catch((err) => { logError('documentSymbol', err); return null; });
    },
  }));
}

function registerDocumentListeners(context) {
  const add = (disposable) => {
    ownedDisposables.push(disposable);
    if (context && Array.isArray(context.subscriptions)) context.subscriptions.push(disposable);
  };
  add(vscode.workspace.onDidOpenTextDocument((document) => sendDidOpen(document)));
  add(vscode.workspace.onDidChangeTextDocument((event) => {
    if (event && event.document) sendDidChange(event.document);
  }));
  add(vscode.workspace.onDidSaveTextDocument((document) => sendDidSave(document)));
  add(vscode.workspace.onDidCloseTextDocument((document) => sendDidClose(document)));
}

function registerConfigurationListener(context) {
  if (typeof vscode.workspace.onDidChangeConfiguration !== 'function') return;
  const disposable = vscode.workspace.onDidChangeConfiguration((event) => {
    let affects = true;
    if (event && typeof event.affectsConfiguration === 'function') {
      try { affects = event.affectsConfiguration('ming.path'); } catch { affects = false; }
    }
    if (!affects) return;
    startClient().catch((err) => logError('restart', err));
  });
  ownedDisposables.push(disposable);
  if (context && Array.isArray(context.subscriptions)) context.subscriptions.push(disposable);
}

async function activate(context) {
  if (!output && vscode.window && typeof vscode.window.createOutputChannel === 'function') {
    output = vscode.window.createOutputChannel('Ming Language Server');
  }
  if (!diagnostics && vscode.languages && typeof vscode.languages.createDiagnosticCollection === 'function') {
    diagnostics = vscode.languages.createDiagnosticCollection('ming');
  }
  if (output && context && Array.isArray(context.subscriptions)) context.subscriptions.push(output);
  if (diagnostics && context && Array.isArray(context.subscriptions)) context.subscriptions.push(diagnostics);

  await startClient();
  // 即便启动失败也注册 provider/listener：配置修正（ming.path）后可经配置变更重启恢复。
  registerProviders(context);
  registerDocumentListeners(context);
  registerConfigurationListener(context);
}

async function deactivate() {
  for (const disposable of ownedDisposables.splice(0).reverse()) {
    try { if (disposable && typeof disposable.dispose === 'function') disposable.dispose(); } catch { /* ignore */ }
  }
  // 等待排队中的重启完成后再停止，确保不遗留任何子进程。
  await enqueueLifecycle(() => stopClient());
  if (diagnostics) {
    try { if (typeof diagnostics.clear === 'function') diagnostics.clear(); } catch { /* ignore */ }
    try { diagnostics.dispose(); } catch { /* ignore */ }
    diagnostics = null;
  }
  if (output) {
    try { output.dispose(); } catch { /* ignore */ }
    output = null;
  }
}

module.exports = { activate, deactivate };
