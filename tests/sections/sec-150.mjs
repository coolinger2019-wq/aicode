// ===================== 150. N-1:net 参数化授权重定向逐跳复核(plan §29.2)=====================
secBegin('150');
{
  // 覆盖(全离线,零公网;端口纪律 → PAR_GROUPS 组 0;编号 = 最终断言序列 v150.1–43):
  //   v150.1 基线:允许 net(host = "127.0.0.1") 的 /redir-same → exit 0 "200\nOK\n"(默认引擎)。
  //   v150.2 同 host 跨 port /redir-crossport → exit 0 "200\nSAME\n"(端口不在授权维度;--tree)。
  //   v150.3–5 核心回归:允许 host 的 /redir-evil(302 → http://localhost:<T>/secret)→ exit 101、
  //     stdout 空、stderr M3056/host "localhost"/失败 URL(含 /secret)/活跃授权集/函数 main;
  //     默认、--tree、--no-wasm 三腿各一次。
  //   v150.6 302 目标未被实际请求:helper /count secretHits == 0(门在下一跳 fetch 之前)。
  //   v150.7 scheme 逐跳:net(host = "127.0.0.1", scheme = "http") 遇 https Location → exit 101
  //     "net scheme 未授权"/请求 scheme "https"/scheme 授权集,且无 TLS/fetch 报错(先拒绝)。
  //   v150.8 scheme 允许时 http→http /redir-same 仍 exit 0 "200\nOK\n"。
  //   v150.9–10 http_request / http_request_opts 两入口(URL 实参位 1,函数名 main)同样 M3056。
  //   v150.11–13 代理路径(HTTP_PROXY):/redir-evil → M3056 host "localhost" 且 proxyHits 增加
  //     (确走代理);secretHits == 0。
  //   v150.14 代理路径允许 /redir-same → exit 0 "200\nOK\n" 且 proxyHits 再增。
  //   v150.15 裸 net(无参数)/redir-crossport → exit 0 "200\nSAME\n"(--no-wasm;无 auth 行为不变)。
  //   v150.16–17 跨 origin(跨 port)剥离 Authorization(other /same 无 SAME-AUTH);同 origin 保留
  //     (target /ok 回显 OK-AUTH:Bearer X)。
  //   v150.18 /badloc(Location "http://[bad" 不可解析)→ fail-closed M3056 具名拒绝、不崩栈。
  //   v150.19 /loop(无限重定向,直连)→ Err(exit 0、is_err true),≤ 数秒不挂死(20 跳上限)。
  //   v150.20–22 BLOCKER userinfo 初始 URL(带端口 127.0.0.1:80@localhost)→ 主线程 M3056
  //     net host 解析失败;默认/--tree/--no-wasm 三腿。
  //   v150.23–25 BLOCKER 302 Location userinfo(/redir-userinfo)同形态 → worker "@" fail-closed,
  //     主线程 M3056 解析失败;默认/--tree/--no-wasm 三腿。
  //   v150.26 BLOCKER 无冒号 userinfo 初始 URL(127.0.0.1@localhost)→ 同 M3056 解析失败。
  //   v150.27–28 BLOCKER 代理路径 userinfo 初始 URL → 主线程 netGate 即拒 M3056 解析失败,
  //     且 proxyHits 不增(不创建 worker/未发代理请求)。
  //   v150.29 BLOCKER 代理路径 302 Location userinfo → 首跳经代理,次跳前拒绝 M3056 解析失败。
  //   v150.30 BLOCKER userinfo 攻击面 secretHits == 0。
  //   v150.31–32 MINOR-1 大小写规范化:net(host = "LOCALHOST") 的 http://LOCALHOST:<T>/redir-same
  //     成功;net(host = "LOCALHOST", scheme = "HTTP") 的 http→http 重定向成功(均 "200\nOK\n")。
  //   v150.33–35 MINOR-4 method/body:302 POST→GET;307 保持 POST+body;303 DELETE→GET(/echo 回 METHOD|BODY)。
  //   v150.36 MINOR-4 代理路径 307 保持 POST+body(且 proxyHits 增加)。
  //   v150.37 MINOR-4 同 origin 保留 Authorization+Cookie+Proxy-Authorization(/hdr 回显全 1)。
  //   v150.38 MINOR-4 跨 origin(跨 port)剥离三类敏感头(other /hdr 回显全 0)。
  //   v150.39–40 MINOR-4 302 缺 Location / 空 Location → fail-closed M3056 解析失败。
  //   v150.41–42 MINOR-4 允许→拒绝多跳链(/redir-chain → /redir-evil)→ M3056 且 secretHits == 0。
  //   v150.43 MINOR-4 代理路径 ≤6 跳循环边界(/loop via HTTP_PROXY)→ Err 不挂死。
  //
  // **服务器必须放独立进程**(§125 同款教训):runMing 用 spawnSync 阻塞父进程事件循环,helper 若在父
  // 进程内则无法 accept。helper listen(0) 127.0.0.1(target/other/proxy)打印 PORTS:T:B:P;结束 stdin end + kill。
  const dir150 = path.join(TMP, 'v150');
  fs.mkdirSync(dir150, { recursive: true });
  const p150 = (n) => path.join(dir150, n);

  const srvCode150 = [
    'import * as http from "node:http";',
    'let secretHits = 0;',
    'let proxyHits = 0;',
    'const hdrSummary = (req) => "auth=" + (req.headers["authorization"] ? "1" : "0") + ",cookie=" + (req.headers["cookie"] ? "1" : "0") + ",proxy=" + (req.headers["proxy-authorization"] ? "1" : "0");',
    'const target = http.createServer((req, res) => {',
    '  const p = String(req.url || "/").split("?")[0];',
    '  const auth = req.headers["authorization"];',
    '  if (p === "/echo") { let b = ""; req.on("data", (c) => { b += c; }); req.on("end", () => { res.writeHead(200, { "content-type": "text/plain" }); res.end(req.method + "|" + b); }); return; }',
    '  if (p === "/hdr") { res.writeHead(200, { "content-type": "text/plain" }); res.end(hdrSummary(req)); return; }',
    '  if (p === "/ok") { res.writeHead(200, { "content-type": "text/plain" }); res.end(auth ? "OK-AUTH:" + auth : "OK"); return; }',
    '  if (p === "/secret") { secretHits++; res.writeHead(200, { "content-type": "text/plain" }); res.end("SECRET"); return; }',
    '  if (p === "/redir-same") { res.writeHead(302, { "location": "/ok" }); res.end(""); return; }',
    '  if (p === "/redir-post302") { res.writeHead(302, { "location": "/echo" }); res.end(""); return; }',
    '  if (p === "/redir-post307") { res.writeHead(307, { "location": "/echo" }); res.end(""); return; }',
    '  if (p === "/redir-del303") { res.writeHead(303, { "location": "/echo" }); res.end(""); return; }',
    '  if (p === "/redir-userinfo") { res.writeHead(302, { "location": "http://127.0.0.1:80@localhost:" + target.address().port + "/secret" }); res.end(""); return; }',
    '  if (p === "/redir-cross-hdr") { res.writeHead(302, { "location": "http://127.0.0.1:" + other.address().port + "/hdr" }); res.end(""); return; }',
    '  if (p === "/redir-same-hdr") { res.writeHead(302, { "location": "/hdr" }); res.end(""); return; }',
    '  if (p === "/noloc") { res.writeHead(302, { "content-type": "text/plain" }); res.end(""); return; }',
    '  if (p === "/emptyloc") { res.writeHead(302, { "content-type": "text/plain", "location": "" }); res.end(""); return; }',
    '  if (p === "/redir-chain") { res.writeHead(302, { "location": "/redir-evil" }); res.end(""); return; }',
    '  if (p === "/redir-evil") { res.writeHead(302, { "location": "http://localhost:" + target.address().port + "/secret" }); res.end(""); return; }',
    '  if (p === "/redir-https") { res.writeHead(302, { "location": "https://127.0.0.1:" + target.address().port + "/x" }); res.end(""); return; }',
    '  if (p === "/redir-crossport") { res.writeHead(302, { "location": "http://127.0.0.1:" + other.address().port + "/same" }); res.end(""); return; }',
    '  if (p === "/badloc") { res.writeHead(302, { "location": "http://[bad" }); res.end(""); return; }',
    '  if (p === "/loop") { res.writeHead(302, { "location": "/loop" }); res.end(""); return; }',
    '  if (p === "/count") { res.writeHead(200, { "content-type": "text/plain" }); res.end(String(secretHits)); return; }',
    '  if (p === "/proxycount") { res.writeHead(200, { "content-type": "text/plain" }); res.end(String(proxyHits)); return; }',
    '  res.writeHead(404, { "content-type": "text/plain" }); res.end("nope");',
    '});',
    'const other = http.createServer((req, res) => {',
    '  const p = String(req.url || "/").split("?")[0];',
    '  const auth = req.headers["authorization"];',
    '  if (p === "/same") { res.writeHead(200, { "content-type": "text/plain" }); res.end(auth ? "SAME-AUTH:" + auth : "SAME"); return; }',
    '  if (p === "/hdr") { res.writeHead(200, { "content-type": "text/plain" }); res.end(hdrSummary(req)); return; }',
    '  res.writeHead(404, { "content-type": "text/plain" }); res.end("nope");',
    '});',
    'const proxy = http.createServer((req, res) => {',
    '  proxyHits++;',
    '  let u;',
    '  try { u = new URL(req.url); } catch { res.writeHead(400); res.end("bad-target"); return; }',
    '  const preq = http.request({ host: u.hostname, port: Number(u.port || 80), path: u.pathname + u.search, method: req.method, headers: req.headers }, (pres) => {',
    '    res.writeHead(pres.statusCode, pres.headers);',
    '    pres.pipe(res);',
    '  });',
    '  preq.on("error", () => { try { res.writeHead(502); res.end("upstream-err"); } catch (e) {} });',
    '  req.pipe(preq);',
    '});',
    // P1-1b: 并行负载下父进程 fetch 间隔可 > Node http 默认 keepAliveTimeout(5s),undici 复用
    // 已关闭空闲连接会 ECONNRESET(§150 首个 /proxycount 偶发崩溃)。仅测试夹具关闭空闲回收计时;
    // 断言/请求语义不变(keep-alive 仍启用,helper 随进程结束退出)。
    'target.keepAliveTimeout = 0; other.keepAliveTimeout = 0; proxy.keepAliveTimeout = 0;',
    'target.listen(0, "127.0.0.1", () => {',
    '  other.listen(0, "127.0.0.1", () => {',
    '    proxy.listen(0, "127.0.0.1", () => {',
    '      console.log("PORTS:" + target.address().port + ":" + other.address().port + ":" + proxy.address().port);',
    '    });',
    '  });',
    '});',
    'process.stdin.resume();',
    'process.stdin.on("end", () => process.exit(0));',
  ].join('\n');

  const helper150 = spawn(process.execPath, ['-e', srvCode150], { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] });
  let tport150 = 0, oport150 = 0, pport150 = 0;
  try {
    const ports150 = await new Promise((resolve, reject) => {
      let buf = '';
      let settled = false;
      let timer = null;
      const cleanup = () => {
        if (timer !== null) { clearTimeout(timer); timer = null; }
        helper150.stdout.off('data', onData);
        helper150.off('exit', onExit);
      };
      const onData = (c) => {
        if (settled) return;
        buf += c;
        const m = buf.match(/PORTS:(\d+):(\d+):(\d+)/);
        if (m) {
          settled = true;
          cleanup();
          resolve([Number(m[1]), Number(m[2]), Number(m[3])]);
        }
      };
      const onExit = () => { if (settled) return; settled = true; cleanup(); reject(new Error('helper150 exited')); };
      timer = setTimeout(() => { if (settled) return; settled = true; cleanup(); reject(new Error('helper150 timeout')); }, 10000);
      helper150.stdout.on('data', onData);
      helper150.on('exit', onExit);
    });
    tport150 = ports150[0];
    oport150 = ports150[1];
    pport150 = ports150[2];

    const tbase150 = 'http://127.0.0.1:' + tport150;
    const tbase150Host = 'http://localhost:' + tport150;
    // 注意(§125 先例):runMing 的 env 是 {...process.env, ...opts.env} —— 删除键无效,
    // 本机系统级代理/NO_PROXY 会从 process.env 补回,必须显式清空全部代理变量并覆盖 NO_PROXY。
    const envBase150 = {
      ...process.env,
      HTTP_PROXY: '', HTTPS_PROXY: '', http_proxy: '', https_proxy: '', ALL_PROXY: '', all_proxy: '',
      NO_PROXY: 'example.invalid', no_proxy: 'example.invalid',
    };
    const envProxy150 = { ...envBase150, HTTP_PROXY: 'http://127.0.0.1:' + pport150 };

    const brief150 = (r) => 'code=' + r.code + ' stdout=' + JSON.stringify(r.stdout) + ' stderr=' + JSON.stringify((r.stderr || '').slice(0, 420)) + (r.timedOut ? ' TIMED_OUT' : '');
    const writeProg150 = (name, src) => { const p = p150(name); fs.writeFileSync(p, src, 'utf8'); return p; };
    const mkGet150 = (name, authSpec, url) => writeProg150(name, [
      'use std.net;',
      'use std.io;',
      '',
      'fn main() -> i64 with io, ' + authSpec + ' {',
      '    match std.net.http_get("' + url + '") {',
      '        Ok((st, body)) => {',
      '            print(str(st));',
      '            print(body);',
      '            return 0;',
      '        },',
      '        Err(e) => {',
      '            print("ERR:" + e);',
      '            return 1;',
      '        },',
      '    }',
      '}',
      '',
    ].join('\n'));
    const mkAuthReq150 = (name, authSpec, url, withAuth) => writeProg150(name, [
      'use std.net;',
      'use std.io;',
      '',
      'fn main() -> i64 with io, ' + authSpec + ' {',
      '    let mut h: Map[str, str] = [:];',
      ...(withAuth ? ['    h.set("Authorization", "Bearer X");'] : []),
      '    match std.net.http_request("GET", "' + url + '", h) {',
      '        Ok((st, body)) => {',
      '            print(str(st));',
      '            print(body);',
      '            return 0;',
      '        },',
      '        Err(e) => {',
      '            print("ERR:" + e);',
      '            return 1;',
      '        },',
      '    }',
      '}',
      '',
    ].join('\n'));
    const mkOptsReq150 = (name, authSpec, url) => writeProg150(name, [
      'use std.net;',
      'use std.io;',
      '',
      'fn main() -> i64 with io, ' + authSpec + ' {',
      '    let mut h: Map[str, str] = [:];',
      '    match std.net.http_request_opts("GET", "' + url + '", h, "", 5000) {',
      '        Ok((st, hdrs, body)) => {',
      '            print(str(st));',
      '            print(body);',
      '            return 0;',
      '        },',
      '        Err(e) => {',
      '            print("ERR:" + e);',
      '            return 1;',
      '        },',
      '    }',
      '}',
      '',
    ].join('\n'));
    const mkErrProbe150 = (name, authSpec, url) => writeProg150(name, [
      'use std.net;',
      'use std.io;',
      '',
      'fn main() -> i64 with io, ' + authSpec + ' {',
      '    let r = std.net.http_get("' + url + '");',
      '    print(str(r.is_err()));',
      '    return 0;',
      '}',
      '',
    ].join('\n'));
    const mkMethodReq150 = (name, authSpec, method, url, bodyArg) => writeProg150(name, [
      'use std.net;',
      'use std.io;',
      '',
      'fn main() -> i64 with io, ' + authSpec + ' {',
      '    let mut h: Map[str, str] = [:];',
      '    match std.net.http_request("' + method + '", "' + url + '", h, "' + bodyArg + '") {',
      '        Ok((st, body)) => {',
      '            print(str(st));',
      '            print(body);',
      '            return 0;',
      '        },',
      '        Err(e) => {',
      '            print("ERR:" + e);',
      '            return 1;',
      '        },',
      '    }',
      '}',
      '',
    ].join('\n'));
    const mkHdrReq150 = (name, authSpec, url) => writeProg150(name, [
      'use std.net;',
      'use std.io;',
      '',
      'fn main() -> i64 with io, ' + authSpec + ' {',
      '    let mut h: Map[str, str] = [:];',
      '    h.set("Authorization", "Bearer X");',
      '    h.set("Cookie", "sid=secret");',
      '    h.set("Proxy-Authorization", "Basic c2lk");',
      '    match std.net.http_request("GET", "' + url + '", h) {',
      '        Ok((st, body)) => {',
      '            print(str(st));',
      '            print(body);',
      '            return 0;',
      '        },',
      '        Err(e) => {',
      '            print("ERR:" + e);',
      '            return 1;',
      '        },',
      '    }',
      '}',
      '',
    ].join('\n'));

    // 跨 origin 拒绝的逐字关键段(M3056 三形态之 host 未授权;message 与初始调用门同源)。
    const hostDenyOk150 = (r, badUrl) => r.code === 101 && r.stdout === '' && !r.timedOut
      && (r.stderr || '').includes('error M3056[net-host-denied]')
      && (r.stderr || '').includes('net host 未授权')
      && (r.stderr || '').includes('函数 main')
      && (r.stderr || '').includes('host "localhost"')
      && (r.stderr || '').includes('URL "' + badUrl + '"')
      && (r.stderr || '').includes('活跃授权集 [net(host = "127.0.0.1")]');
    const parseDenyOk150 = (r, badUrl) => r.code === 101 && r.stdout === '' && !r.timedOut
      && (r.stderr || '').includes('error M3056[net-host-denied]')
      && (r.stderr || '').includes('net host 解析失败')
      && (r.stderr || '').includes('函数 main')
      && (r.stderr || '').includes('URL "' + badUrl + '"')
      && (r.stderr || '').includes('活跃授权集 [net(host = "127.0.0.1")]')
      && !(r.stderr || '').includes('TypeError');
    const evilUrl150 = tbase150Host + '/secret';
    const count150 = async () => Number((await (await fetch(tbase150 + '/count')).text()).trim());
    const proxyCount150 = async () => Number((await (await fetch(tbase150 + '/proxycount')).text()).trim());

    // ---- v150.1:基线——允许的同 host 相对 Location 仍跟随 ----
    const pSame150 = mkGet150('same_get.ming', 'net(host = "127.0.0.1")', tbase150 + '/redir-same');
    const rSame150 = runMing(['run', pSame150], { env: envBase150 });
    check('v150.1:基线——允许 net(host = "127.0.0.1") 的 /redir-same(302 Location /ok)仍跟随,exit 0 stdout 逐字 "200\\nOK\\n"(默认引擎;manual 循环返回形状与原生 fetch 一致)',
      rSame150.code === 0 && rSame150.stdout === '200\nOK\n', brief150(rSame150));

    // ---- v150.2:同 host 跨 port 允许(端口不在授权维度)----
    const pCross150 = mkGet150('cross_get.ming', 'net(host = "127.0.0.1")', tbase150 + '/redir-crossport');
    const rCross150 = runMing(['run', pCross150, '--tree'], { env: envBase150 });
    check('v150.2:同 host 跨 port /redir-crossport → http://127.0.0.1:<other>/same 允许,exit 0 stdout 逐字 "200\\nSAME\\n"(--tree;端口不在授权维度)',
      rCross150.code === 0 && rCross150.stdout === '200\nSAME\n', brief150(rCross150));

    // ---- v150.3–5:核心回归——302 到未授权 host 必须 M3056,三腿各一次 ----
    const pEvil150 = mkGet150('evil_get.ming', 'net(host = "127.0.0.1")', tbase150 + '/redir-evil');
    const rEvilDef150 = runMing(['run', pEvil150], { env: envBase150 });
    check('v150.3:核心回归(默认引擎)——允许 host 302 → http://localhost:<T>/secret:exit 101、stdout 空、stderr 含 M3056/net host 未授权/函数 main/host "localhost"/失败 URL(含 /secret)/活跃授权集 [net(host = "127.0.0.1")]',
      hostDenyOk150(rEvilDef150, evilUrl150), brief150(rEvilDef150));
    const rEvilTree150 = runMing(['run', pEvil150, '--tree'], { env: envBase150 });
    check('v150.4:核心回归(--tree)——同一 /redir-evil 同样 exit 101、stdout 空、M3056 关键段(host "localhost"/URL 含 /secret/活跃授权集)逐字同源',
      hostDenyOk150(rEvilTree150, evilUrl150), brief150(rEvilTree150));
    const rEvilNoWasm150 = runMing(['run', pEvil150, '--no-wasm'], { env: envBase150 });
    check('v150.5:核心回归(--no-wasm)——同一 /redir-evil 同样 exit 101、stdout 空、M3056 关键段(host "localhost"/URL 含 /secret/活跃授权集)逐字同源',
      hostDenyOk150(rEvilNoWasm150, evilUrl150), brief150(rEvilNoWasm150));

    // ---- v150.6:门在下一跳前——/secret 命中计数必须为 0 ----
    const hitsAfterEvil150 = await count150();
    check('v150.6:302 目标未被实际请求——三腿拒绝后 helper /count secretHits == 0(证明复核发生在下一跳 fetch 之前,不靠事后丢弃 body)',
      hitsAfterEvil150 === 0, 'secretHits=' + hitsAfterEvil150);

    // ---- v150.7:scheme 逐跳——http 授权遇 https Location 必须 M3056 scheme 形态 ----
    const pScheme150 = mkGet150('scheme_https.ming', 'net(host = "127.0.0.1", scheme = "http")', tbase150 + '/redir-https');
    const rScheme150 = runMing(['run', pScheme150], { env: envBase150 });
    const schemeUrl150 = 'https://127.0.0.1:' + tport150 + '/x';
    const st150 = rScheme150.stderr || '';
    check('v150.7:scheme 逐跳——允许 net(host = "127.0.0.1", scheme = "http") 的 /redir-https(Location https://127.0.0.1:<T>/x):exit 101、stdout 空、stderr 含 net scheme 未授权/函数 main/URL "' + schemeUrl150 + '"/请求 scheme "https"/活跃 scheme 授权集 [net(scheme = "http")]/活跃授权集 [net(host = "127.0.0.1")],且无 TLS/fetch 报错(先拒绝,未尝试连接)',
      rScheme150.code === 101 && rScheme150.stdout === '' && !rScheme150.timedOut
        && st150.includes('error M3056[net-host-denied]') && st150.includes('net scheme 未授权')
        && st150.includes('函数 main') && st150.includes('URL "' + schemeUrl150 + '"')
        && st150.includes('请求 scheme "https"') && st150.includes('活跃 scheme 授权集 [net(scheme = "http")]')
        && st150.includes('活跃授权集 [net(host = "127.0.0.1")]')
        && !st150.includes('TLS') && !st150.includes('fetch failed') && !st150.includes('EPROTO'),
      brief150(rScheme150));

    // ---- v150.8:scheme 允许时 http→http 仍成功 ----
    const pSchemeOk150 = mkGet150('scheme_ok.ming', 'net(host = "127.0.0.1", scheme = "http")', tbase150 + '/redir-same');
    const rSchemeOk150 = runMing(['run', pSchemeOk150], { env: envBase150 });
    check('v150.8:scheme 允许(http→http)——net(host = "127.0.0.1", scheme = "http") 的 /redir-same 仍成功 exit 0 stdout "200\\nOK\\n"',
      rSchemeOk150.code === 0 && rSchemeOk150.stdout === '200\nOK\n', brief150(rSchemeOk150));

    // ---- v150.9–10:http_request / http_request_opts 两入口同样逐跳复核 ----
    const pReq150 = mkAuthReq150('req_evil.ming', 'net(host = "127.0.0.1")', tbase150 + '/redir-evil', false);
    const rReq150 = runMing(['run', pReq150], { env: envBase150 });
    check('v150.9:http_request 入口(GET、空 headers)走 /redir-evil → exit 101、stdout 空、stderr 含 M3056[net-host-denied]/函数 main/host "localhost"/URL 含 /secret/活跃授权集(URL 实参位 1)',
      hostDenyOk150(rReq150, evilUrl150), brief150(rReq150));
    const pOpts150 = mkOptsReq150('opts_evil.ming', 'net(host = "127.0.0.1")', tbase150 + '/redir-evil');
    const rOpts150 = runMing(['run', pOpts150], { env: envBase150 });
    check('v150.10:http_request_opts 入口(GET、空 headers、timeout 5000)走 /redir-evil → exit 101、stdout 空、stderr 含 M3056[net-host-denied]/函数 main/host "localhost"/URL 含 /secret/活跃授权集(第三入口)',
      hostDenyOk150(rOpts150, evilUrl150), brief150(rOpts150));

    // ---- v150.11–13:代理路径(HTTP_PROXY)逐跳复核 ----
    const proxyHits0_150 = await proxyCount150();
    const rProxyEvil150 = runMing(['run', pEvil150], { env: envProxy150 });
    const proxyHits1_150 = await proxyCount150();
    check('v150.11:代理路径核心(HTTP_PROXY)→ 允许 host 的 /redir-evil 同样 exit 101、stdout 空、stderr 含 M3056[net-host-denied]/函数 main/host "localhost"/URL "' + evilUrl150 + '"/活跃授权集(默认引擎)',
      hostDenyOk150(rProxyEvil150, evilUrl150), brief150(rProxyEvil150));
    check('v150.12:代理路径确经代理——/redir-evil 拒绝后 helper proxyHits 增加(> 前值),证明走的是 proxyOnce 手工 ≤6 跳循环且首跳后被门拒绝(未发第二跳)',
      proxyHits1_150 > proxyHits0_150, 'proxyHits ' + proxyHits0_150 + ' -> ' + proxyHits1_150);
    const hitsAfterProxyEvil150 = await count150();
    check('v150.13:代理路径拒绝后 /secret 命中计数 secretHits == 0(目标未被实际请求,门在下一跳 proxyOnce 之前)',
      hitsAfterProxyEvil150 === 0, 'secretHits=' + hitsAfterProxyEvil150 + ' proxyHits=' + proxyHits1_150);
    const rProxySame150 = runMing(['run', pSame150], { env: envProxy150 });
    const proxyHits2_150 = await proxyCount150();
    check('v150.14:代理路径允许同 host /redir-same → exit 0、stdout 逐字 "200\\nOK\\n",且 proxyHits 再增(代理跟随允许重定向走通)',
      rProxySame150.code === 0 && rProxySame150.stdout === '200\nOK\n' && proxyHits2_150 > proxyHits1_150,
      brief150(rProxySame150) + ' proxyHits ' + proxyHits1_150 + ' -> ' + proxyHits2_150);

    // ---- v150.15:裸 net(无参数)行为不变 ----
    const pBare150 = mkGet150('bare_cross.ming', 'net', tbase150 + '/redir-crossport');
    const rBare150 = runMing(['run', pBare150, '--no-wasm'], { env: envBase150 });
    check('v150.15:裸 net(无参数)/redir-crossport → exit 0、stdout 逐字 "200\\nSAME\\n"(--no-wasm;无 auth 仍原生 fetch 自动跟随,行为不变)',
      rBare150.code === 0 && rBare150.stdout === '200\nSAME\n', brief150(rBare150));

    // ---- v150.16–17:跨 origin 剥离 Authorization;同 origin 保留 ----
    const pCredCross150 = mkAuthReq150('cred_cross.ming', 'net(host = "127.0.0.1")', tbase150 + '/redir-crossport', true);
    const rCredCross150 = runMing(['run', pCredCross150], { env: envBase150 });
    check('v150.16:跨 origin(跨 port)不泄凭据——初始带 Authorization: Bearer X 到 /redir-crossport,other /same 回显无 authorization:exit 0、stdout 逐字 "200\\nSAME\\n"(不含 SAME-AUTH/Bearer X)',
      rCredCross150.code === 0 && rCredCross150.stdout === '200\nSAME\n'
        && !rCredCross150.stdout.includes('SAME-AUTH') && !rCredCross150.stdout.includes('Bearer'),
      brief150(rCredCross150));
    const pCredSame150 = mkAuthReq150('cred_same.ming', 'net(host = "127.0.0.1")', tbase150 + '/redir-same', true);
    const rCredSame150 = runMing(['run', pCredSame150], { env: envBase150 });
    check('v150.17:同 origin 保留凭据——带 Authorization: Bearer X 到 /redir-same(相对 Location /ok 同 scheme/host/port),/ok 回显 OK-AUTH:Bearer X:exit 0、stdout 逐字 "200\\nOK-AUTH:Bearer X\\n"',
      rCredSame150.code === 0 && rCredSame150.stdout === '200\nOK-AUTH:Bearer X\n', brief150(rCredSame150));

    // ---- v150.18:Location 不可解析 → fail-closed 具名拒绝,不崩栈 ----
    const pBad150 = mkGet150('badloc.ming', 'net(host = "127.0.0.1")', tbase150 + '/badloc');
    const rBad150 = runMing(['run', pBad150], { env: envBase150 });
    const badSt150 = rBad150.stderr || '';
    check('v150.18:边界 Location 不可解析(/badloc → "http://[bad")→ fail-closed:exit 101、stdout 空、stderr 含 M3056[net-host-denied]/net host 未授权/host "[bad"/URL "http://[bad"/函数 main,无 TypeError/内部错误/未捕获栈',
      rBad150.code === 101 && rBad150.stdout === '' && !rBad150.timedOut
        && badSt150.includes('error M3056[net-host-denied]') && badSt150.includes('net host 未授权')
        && badSt150.includes('函数 main') && badSt150.includes('host "[bad"') && badSt150.includes('URL "http://[bad"')
        && badSt150.includes('活跃授权集 [net(host = "127.0.0.1")]')
        && !badSt150.includes('TypeError') && !badSt150.includes('M4001') && !badSt150.includes('Uncaught'),
      brief150(rBad150));

    // ---- v150.19:无限重定向 → Err,不挂死 ----
    const pLoop150 = mkErrProbe150('loop.ming', 'net(host = "127.0.0.1")', tbase150 + '/loop');
    const loopT0_150 = Date.now();
    const rLoop150 = runMing(['run', pLoop150], { env: envBase150 });
    const loopDur150 = Date.now() - loopT0_150;
    check('v150.19:边界 /loop(Location /loop 无限重定向)→ 直连手动跟随 20 跳上限后 Err:exit 0、stdout 逐字 "true\\n"(is_err)、未超时且 ≤ 15s(不挂死)',
      rLoop150.code === 0 && rLoop150.stdout === 'true\n' && !rLoop150.timedOut && loopDur150 < 15000,
      brief150(rLoop150) + ' dur=' + loopDur150 + 'ms');

    // ---- v150.20–30:BLOCKER userinfo(@) fail-closed——初始 URL 与 302 Location 同形态;
    //      直连三腿 + 代理;秘密目标未被请求(secretHits == 0);代理初始 URL 主线程即拒,不创建 worker。----
    const userinfoUrl150 = 'http://127.0.0.1:80@localhost:' + tport150 + '/secret';
    const pUserinfoInit150 = mkGet150('userinfo_init.ming', 'net(host = "127.0.0.1")', userinfoUrl150);
    const rUIInitDef150 = runMing(['run', pUserinfoInit150], { env: envBase150 });
    check('v150.20:BLOCKER userinfo 初始 URL(带端口 userinfo:http://127.0.0.1:80@localhost:<T>/secret)直连默认引擎 → 主线程 netGate 即 M3056 net host 解析失败(userinfo "@" fail-closed),exit 101、stdout 空、URL 原文/函数 main/活跃授权集齐备,非 Err/非 200',
      parseDenyOk150(rUIInitDef150, userinfoUrl150), brief150(rUIInitDef150));
    const rUIInitTree150 = runMing(['run', pUserinfoInit150, '--tree'], { env: envBase150 });
    check('v150.21:BLOCKER userinfo 初始 URL(--tree)→ 同 M3056 net host 解析失败,exit 101、stdout 空(三腿核心之一)',
      parseDenyOk150(rUIInitTree150, userinfoUrl150), brief150(rUIInitTree150));
    const rUIInitNoWasm150 = runMing(['run', pUserinfoInit150, '--no-wasm'], { env: envBase150 });
    check('v150.22:BLOCKER userinfo 初始 URL(--no-wasm)→ 同 M3056 net host 解析失败,exit 101、stdout 空(三腿核心之一)',
      parseDenyOk150(rUIInitNoWasm150, userinfoUrl150), brief150(rUIInitNoWasm150));

    const pUserinfoRedir150 = mkGet150('userinfo_redir.ming', 'net(host = "127.0.0.1")', tbase150 + '/redir-userinfo');
    const rUIRedirDef150 = runMing(['run', pUserinfoRedir150], { env: envBase150 });
    check('v150.23:BLOCKER 302 Location 同形态 userinfo(/redir-userinfo → http://127.0.0.1:80@localhost:<T>/secret)直连默认 → worker urlHostW "@" 返 null 拒绝,主线程 netGate 生成 M3056 net host 解析失败(URL 含 userinfo 原文),exit 101、stdout 空',
      parseDenyOk150(rUIRedirDef150, userinfoUrl150), brief150(rUIRedirDef150));
    const rUIRedirTree150 = runMing(['run', pUserinfoRedir150, '--tree'], { env: envBase150 });
    check('v150.24:BLOCKER 302 Location 同形态 userinfo(--tree)→ 同 M3056 解析失败拒绝,exit 101、stdout 空',
      parseDenyOk150(rUIRedirTree150, userinfoUrl150), brief150(rUIRedirTree150));
    const rUIRedirNoWasm150 = runMing(['run', pUserinfoRedir150, '--no-wasm'], { env: envBase150 });
    check('v150.25:BLOCKER 302 Location 同形态 userinfo(--no-wasm)→ 同 M3056 解析失败拒绝,exit 101、stdout 空',
      parseDenyOk150(rUIRedirNoWasm150, userinfoUrl150), brief150(rUIRedirNoWasm150));

    const userinfoNoColon150 = 'http://127.0.0.1@localhost:' + tport150 + '/secret';
    const pUserinfoNoColon150 = mkGet150('userinfo_nocolon.ming', 'net(host = "127.0.0.1")', userinfoNoColon150);
    const rUINoColon150 = runMing(['run', pUserinfoNoColon150], { env: envBase150 });
    check('v150.26:BLOCKER 无冒号 userinfo 初始 URL(http://127.0.0.1@localhost:<T>/secret)直连默认 → 同样 "@" fail-closed M3056 net host 解析失败,exit 101、stdout 空',
      parseDenyOk150(rUINoColon150, userinfoNoColon150), brief150(rUINoColon150));

    const proxyHitsBeforeUI150 = await proxyCount150();
    const rUIInitProxy150 = runMing(['run', pUserinfoInit150], { env: envProxy150 });
    const proxyHitsAfterUI150 = await proxyCount150();
    check('v150.27:BLOCKER 代理路径 userinfo 初始 URL(HTTP_PROXY)→ 主线程 netGate 即拒:M3056 net host 解析失败,exit 101、stdout 空',
      parseDenyOk150(rUIInitProxy150, userinfoUrl150), brief150(rUIInitProxy150));
    check('v150.28:BLOCKER 代理初始 userinfo 在主线程 netGate 即拒——helper proxyHits 未增加(未创建 worker/未发代理请求)',
      proxyHitsAfterUI150 === proxyHitsBeforeUI150, 'proxyHits ' + proxyHitsBeforeUI150 + ' -> ' + proxyHitsAfterUI150);

    const uiProxyHitsBefore150 = await proxyCount150();
    const rUIRedirProxy150 = runMing(['run', pUserinfoRedir150], { env: envProxy150 });
    const uiProxyHitsAfter150 = await proxyCount150();
    check('v150.29:BLOCKER 代理路径 302 Location userinfo(/redir-userinfo)→ 首跳经代理后 worker 复核拒绝:主线程 M3056 net host 解析失败,exit 101、stdout 空,且 proxyHits 增加(证明确走代理人工循环)',
      parseDenyOk150(rUIRedirProxy150, userinfoUrl150) && uiProxyHitsAfter150 > uiProxyHitsBefore150,
      brief150(rUIRedirProxy150) + ' proxyHits ' + uiProxyHitsBefore150 + ' -> ' + uiProxyHitsAfter150);

    const hitsAfterUI150 = await count150();
    check('v150.30:BLOCKER userinfo 攻击面 secretHits == 0——初始/重定向、直连/代理全部拒绝后 /secret 从未被实际请求',
      hitsAfterUI150 === 0, 'secretHits=' + hitsAfterUI150);

    // ---- v150.31–32:MINOR-1 授权 host/scheme 大小写规范化(worker 小写匹配;主线程 netGate 同口径)----
    const pCaseHost150 = mkGet150('case_host.ming', 'net(host = "LOCALHOST")', 'http://LOCALHOST:' + tport150 + '/redir-same');
    const rCaseHost150 = runMing(['run', pCaseHost150], { env: envBase150 });
    check('v150.31:MINOR-1 大小写规范化——net(host = "LOCALHOST") 的 http://LOCALHOST:<T>/redir-same(Location /ok 被 WHATWG 小写为 localhost)仍允许:exit 0、stdout 逐字 "200\\nOK\\n"(不因规范化大小写差假 M3056)',
      rCaseHost150.code === 0 && rCaseHost150.stdout === '200\nOK\n', brief150(rCaseHost150));
    const pCaseScheme150 = mkGet150('case_scheme.ming', 'net(host = "LOCALHOST", scheme = "HTTP")', 'http://LOCALHOST:' + tport150 + '/redir-same');
    const rCaseScheme150 = runMing(['run', pCaseScheme150], { env: envBase150 });
    check('v150.32:MINOR-1 大小写规范化(scheme)——net(host = "LOCALHOST", scheme = "HTTP") 的 http→http 重定向成功:exit 0、stdout 逐字 "200\\nOK\\n"(主线程初始门 + worker 逐跳门均大小写不敏感)',
      rCaseScheme150.code === 0 && rCaseScheme150.stdout === '200\nOK\n', brief150(rCaseScheme150));

    // ---- v150.33–36:MINOR-4 重定向 method/body 规则(302 POST→GET、307 保 POST+body、303 DELETE→GET;代理同测一条)----
    const pPost302_150 = mkMethodReq150('method_302.ming', 'net(host = "127.0.0.1")', 'POST', tbase150 + '/redir-post302', 'abc');
    const rPost302_150 = runMing(['run', pPost302_150], { env: envBase150 });
    check('v150.33:MINOR-4 302 POST→GET——POST /redir-post302(body "abc")→ Location /echo 收到 GET 且无 body:exit 0、stdout 逐字 "200\\nGET|\\n"',
      rPost302_150.code === 0 && rPost302_150.stdout === '200\nGET|\n', brief150(rPost302_150));
    const pPost307_150 = mkMethodReq150('method_307.ming', 'net(host = "127.0.0.1")', 'POST', tbase150 + '/redir-post307', 'abc');
    const rPost307_150 = runMing(['run', pPost307_150], { env: envBase150 });
    check('v150.34:MINOR-4 307 保持 method/body——POST /redir-post307(body "abc")→ Location /echo 仍收到 POST + body "abc":exit 0、stdout 逐字 "200\\nPOST|abc\\n"',
      rPost307_150.code === 0 && rPost307_150.stdout === '200\nPOST|abc\n', brief150(rPost307_150));
    const pDel303_150 = mkMethodReq150('method_303.ming', 'net(host = "127.0.0.1")', 'DELETE', tbase150 + '/redir-del303', 'abc');
    const rDel303_150 = runMing(['run', pDel303_150], { env: envBase150 });
    check('v150.35:MINOR-4 303 改 GET——DELETE /redir-del303(body "abc")→ Location /echo 收到 GET 且无 body:exit 0、stdout 逐字 "200\\nGET|\\n"',
      rDel303_150.code === 0 && rDel303_150.stdout === '200\nGET|\n', brief150(rDel303_150));
    const proxyHitsBefore307_150 = await proxyCount150();
    const rPost307Proxy150 = runMing(['run', pPost307_150], { env: envProxy150 });
    const proxyHitsAfter307_150 = await proxyCount150();
    check('v150.36:MINOR-4 代理路径 307 保持 POST+body——HTTP_PROXY 下 POST /redir-post307(body "abc")→ /echo 收到 POST|abc:exit 0、stdout 逐字 "200\\nPOST|abc\\n",且 proxyHits 增加',
      rPost307Proxy150.code === 0 && rPost307Proxy150.stdout === '200\nPOST|abc\n' && proxyHitsAfter307_150 > proxyHitsBefore307_150,
      brief150(rPost307Proxy150) + ' proxyHits ' + proxyHitsBefore307_150 + ' -> ' + proxyHitsAfter307_150);

    // ---- v150.37–38:MINOR-4 跨 origin 剥离 Cookie/Proxy-Authorization(连同 Authorization);同 origin 三者保留 ----
    const pSameHdr150 = mkHdrReq150('hdr_same.ming', 'net(host = "127.0.0.1")', tbase150 + '/redir-same-hdr');
    const rSameHdr150 = runMing(['run', pSameHdr150], { env: envBase150 });
    check('v150.37:MINOR-4 同 origin 保留三类敏感头——带 Authorization+Cookie+Proxy-Authorization 到 /redir-same-hdr(相对 Location /hdr 同 origin):/hdr 回显 auth=1,cookie=1,proxy=1,exit 0、stdout 逐字 "200\\nauth=1,cookie=1,proxy=1\\n"',
      rSameHdr150.code === 0 && rSameHdr150.stdout === '200\nauth=1,cookie=1,proxy=1\n', brief150(rSameHdr150));
    const pCrossHdr150 = mkHdrReq150('hdr_cross.ming', 'net(host = "127.0.0.1")', tbase150 + '/redir-cross-hdr');
    const rCrossHdr150 = runMing(['run', pCrossHdr150], { env: envBase150 });
    check('v150.38:MINOR-4 跨 origin 剥离三类敏感头——带 Authorization+Cookie+Proxy-Authorization 到 /redir-cross-hdr(跨 port 到 other /hdr):other 回显 auth=0,cookie=0,proxy=0,exit 0、stdout 逐字 "200\\nauth=0,cookie=0,proxy=0\\n"',
      rCrossHdr150.code === 0 && rCrossHdr150.stdout === '200\nauth=0,cookie=0,proxy=0\n', brief150(rCrossHdr150));

    // ---- v150.39–40:MINOR-4 302 缺少 Location / Location 空串 → 参数化 net fail-closed M3056 ----
    const pNoLoc150 = mkGet150('noloc.ming', 'net(host = "127.0.0.1")', tbase150 + '/noloc');
    const rNoLoc150 = runMing(['run', pNoLoc150], { env: envBase150 });
    check('v150.39:MINOR-4 302 缺少 Location(/noloc)→ 参数化 net fail-closed:exit 101、stdout 空、stderr M3056 net host 解析失败(URL ""/函数 main/活跃授权集),不把 3xx 当正常响应',
      parseDenyOk150(rNoLoc150, ''), brief150(rNoLoc150));
    const pEmptyLoc150 = mkGet150('emptyloc.ming', 'net(host = "127.0.0.1")', tbase150 + '/emptyloc');
    const rEmptyLoc150 = runMing(['run', pEmptyLoc150], { env: envBase150 });
    check('v150.40:MINOR-4 Location 空串(/emptyloc)→ 参数化 net fail-closed:exit 101、stdout 空、stderr M3056 net host 解析失败(URL ""/函数 main/活跃授权集)',
      parseDenyOk150(rEmptyLoc150, ''), brief150(rEmptyLoc150));

    // ---- v150.41–42:MINOR-4 允许→拒绝多跳链(/redir-chain → /redir-evil)----
    const pChain150 = mkGet150('chain.ming', 'net(host = "127.0.0.1")', tbase150 + '/redir-chain');
    const rChain150 = runMing(['run', pChain150], { env: envBase150 });
    check('v150.41:MINOR-4 允许→拒绝多跳链——允许 host 的 /redir-chain(302 → /redir-evil,允许第一跳)再 302 → http://localhost:<T>/secret:第二跳复核拒绝,exit 101、stdout 空、stderr 含 M3056/函数 main/host "localhost"/URL "' + evilUrl150 + '"/活跃授权集',
      hostDenyOk150(rChain150, evilUrl150), brief150(rChain150));
    const hitsAfterChain150 = await count150();
    check('v150.42:MINOR-4 多跳链拒绝后 secretHits == 0(允许跳被跟随,但未授权目标从未被请求)',
      hitsAfterChain150 === 0, 'secretHits=' + hitsAfterChain150);

    // ---- v150.43:MINOR-4 代理 ≤6 跳循环边界(/loop via HTTP_PROXY → Err 不挂死)----
    const loopProxyHitsBefore150 = await proxyCount150();
    const loopProxyT0_150 = Date.now();
    const rLoopProxy150 = runMing(['run', pLoop150], { env: envProxy150 });
    const loopProxyDur150 = Date.now() - loopProxyT0_150;
    const loopProxyHitsAfter150 = await proxyCount150();
    check('v150.43:MINOR-4 代理路径 ≤6 跳循环边界——HTTP_PROXY 下 /loop(无限 302)达 6 跳上限后 Err:exit 0、stdout 逐字 "true\\n"(is_err)、未超时且 ≤ 15s(不挂死),proxyHits 增加',
      rLoopProxy150.code === 0 && rLoopProxy150.stdout === 'true\n' && !rLoopProxy150.timedOut
        && loopProxyDur150 < 15000 && loopProxyHitsAfter150 > loopProxyHitsBefore150,
      brief150(rLoopProxy150) + ' dur=' + loopProxyDur150 + 'ms proxyHits ' + loopProxyHitsBefore150 + ' -> ' + loopProxyHitsAfter150);
  } finally {
    await new Promise((resolve) => {
      if (helper150.exitCode !== null) { resolve(); return; }
      let done = false;
      let kt = null;
      const fin = () => { if (done) return; done = true; if (kt !== null) clearTimeout(kt); resolve(); };
      helper150.once('exit', fin);
      try { helper150.stdin.end(); } catch { fin(); }
      kt = setTimeout(() => { try { helper150.kill(); } catch { /* 尽力而为 */ } fin(); }, 2000);
      if (typeof kt.unref === 'function') kt.unref();
    });
    try { helper150.kill(); } catch { /* 尽力而为 */ }
  }
}

