// ============================================================================
// browser_auto_lib/server.mjs —— 内置静态服务器 + /api/items 演示分页接口
// built-in static server with the demo /api/items paging endpoint
//
// 职责 / Owns:
//   MIME / startStaticServer(含 /api/items 分页接口、路径穿越防护、StaticServerError)
//
// 禁止 / Must not:
//   不 import 浏览器 / CDP / runner;不做动作。
//
// 依赖方向 / Dependency: 叶模块,server → ∅
// ============================================================================

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------------------
// 2.5 内置静态服务器 / built-in static server
//   演示页要跑在 http:// 上才能验证 cookie 与 XHR;file:// 下 cookie 不落地。
//   The demo needs real http:// so cookies and XHR behave like production.
// ---------------------------------------------------------------------------

export const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
};

export function startStaticServer(root, port = 0) {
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
