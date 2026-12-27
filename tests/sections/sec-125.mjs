// ===================== 125. v1.17:net 出站代理(env 驱动;HTTP_PROXY/HTTPS_PROXY/NO_PROXY)=====================
secBegin('125');
{
  // 覆盖(全离线,零公网;端口纪律 → PAR_GROUPS 组 0):
  //   v125.1–2 HTTP_PROXY:本地目标 + 本地代理 —— 请求成功、且**经代理的请求带 via=proxy 标记**
  //     (代理改写 URL 追加标记,目标回显 req.url;标记出现恰好 1 次 = 代理被走通且只走一次)。
  //   v125.3 NO_PROXY 命中 → 无标记(旁路代理)且直连成功。
  //   v125.4 无代理变量 → 无标记且直连成功(零回归锚:未设变量时行为与引入前一致)。
  //   v125.5 只设 HTTPS_PROXY 时 http:// 请求不走代理(按 scheme 选变量,非"有代理就用")。
  //
  // **服务器必须放独立进程**(v0.27 教训的同族):本套件用 spawnSync 跑子进程,父进程事件循环
  // 在 spawnSync 期间被阻塞 —— 若目标/代理服务器在父进程内,它无法 accept,子进程 fetch 必然
  // 超时 abort(实测:全部用例报 "This operation was aborted")。§79 的 echo 服务器同款模式。
  const dir125 = path.join(TMP, 'v125');
  fs.mkdirSync(dir125, { recursive: true });
  const p125 = (n) => path.join(dir125, n);

  const srvCode125 = [
    'import * as http from "node:http";',
    'const target = http.createServer((req, res) => {',
    '  res.writeHead(200, { "content-type": "text/plain" });',
    '  res.end("target-ok" + req.url);',
    '});',
    'const proxy = http.createServer((req, res) => {',
    '  let u;',
    '  try { u = new URL(req.url); } catch { res.writeHead(400); res.end("bad-target"); return; }',
    '  const pathq = u.pathname + (u.search ? u.search + "&via=proxy" : "?via=proxy");',
    '  const preq = http.request({ host: u.hostname, port: u.port, path: pathq, method: req.method, headers: req.headers }, (pres) => {',
    '    res.writeHead(pres.statusCode, pres.headers);',
    '    pres.pipe(res);',
    '  });',
    '  preq.on("error", () => { try { res.writeHead(502); res.end("upstream-err"); } catch (e) {} });',
    '  req.pipe(preq);',
    '});',
    'target.listen(0, "127.0.0.1", () => {',
    '  proxy.listen(0, "127.0.0.1", () => {',
    '    console.log("PORTS:" + target.address().port + ":" + proxy.address().port);',
    '  });',
    '});',
    'process.stdin.resume();',
    'process.stdin.on("end", () => process.exit(0));',
  ].join('\n');

  const helper125 = spawn(process.execPath, ['-e', srvCode125], { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] });
  let tport125 = 0;
  let pport125 = 0;
  try {
    const ports125 = await new Promise((resolve, reject) => {
      let buf = '';
      const onData = (c) => {
        buf += c;
        const m = buf.match(/PORTS:(\d+):(\d+)/);
        if (m) { helper125.stdout.off('data', onData); resolve([Number(m[1]), Number(m[2])]); }
      };
      helper125.stdout.on('data', onData);
      helper125.on('exit', () => reject(new Error('helper exited')));
      setTimeout(() => reject(new Error('helper timeout')), 10000);
    });
    tport125 = ports125[0];
    pport125 = ports125[1];

    const prog125 = [
      'use std.net;',
      '',
      'fn main() -> i64 with io, net {',
      '    match net.http_get("http://127.0.0.1:' + tport125 + '/probe") {',
      '        Ok((st, body)) => {',
      '            print("S=" + str(st) + " B=" + body);',
      '            return 0;',
      '        },',
      '        Err(e) => {',
      '            print("E=" + e);',
      '            return 1;',
      '        },',
      '    }',
      '}',
      '',
    ].join('\n');
    fs.writeFileSync(p125('prog.ming'), prog125, 'utf8');

    // 注意:runMing 的 env 是 {...process.env, ...opts.env} —— **删除键无效**(process.env 里的会补回来)。
    // 本机系统级 NO_PROXY 含 127.0.0.1,若不显式覆盖,所有本地请求都会被旁路,代理用例假失败。
    const envBase125 = {
      ...process.env,
      HTTP_PROXY: '', HTTPS_PROXY: '', http_proxy: '', https_proxy: '', ALL_PROXY: '', all_proxy: '',
      NO_PROXY: 'example.invalid', no_proxy: 'example.invalid',
    };

    // ---- v125.1–2:HTTP_PROXY 生效,且走的是绝对 URI 形态 ----
    const r1_125 = runMing(['run', p125('prog.ming')], {
      env: { ...envBase125, HTTP_PROXY: 'http://127.0.0.1:' + pport125 },
    });
    const viaCount125 = (r1_125.stdout.match(/via=proxy/g) || []).length;
    check('v125.1:HTTP_PROXY 生效 —— 请求成功、目标内容回传、且 URL 带 via=proxy 标记(证明经代理)',
      r1_125.code === 0 && r1_125.stdout.includes('S=200') && r1_125.stdout.includes('B=target-ok/probe') && viaCount125 === 1,
      'code=' + r1_125.code + ' via=' + viaCount125 + ' out=' + JSON.stringify(r1_125.stdout.slice(0, 160)));

    check('v125.2:http 经代理是绝对 URI 形态 —— 标记恰出现 1 次(代理被走通且只走一次,非重复转发)',
      viaCount125 === 1,
      'via=' + viaCount125 + ' out=' + JSON.stringify(r1_125.stdout.slice(0, 160)));

    // ---- v125.3:NO_PROXY 旁路 ----
    const r3_125 = runMing(['run', p125('prog.ming')], {
      env: { ...envBase125, HTTP_PROXY: 'http://127.0.0.1:' + pport125, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' },
    });
    check('v125.3:NO_PROXY 命中 → 旁路代理(无 via=proxy 标记)且直连成功',
      r3_125.code === 0 && r3_125.stdout.includes('B=target-ok/probe') && !r3_125.stdout.includes('via=proxy'),
      'code=' + r3_125.code + ' out=' + JSON.stringify(r3_125.stdout.slice(0, 160)));

    // ---- v125.4:无代理变量 = 直连(零回归锚) ----
    const r4_125 = runMing(['run', p125('prog.ming')], { env: { ...envBase125 } });
    check('v125.4:无代理变量 → 直连成功且无 via=proxy 标记(引入代理支持后未设变量行为不变)',
      r4_125.code === 0 && r4_125.stdout.includes('B=target-ok/probe') && !r4_125.stdout.includes('via=proxy'),
      'code=' + r4_125.code + ' out=' + JSON.stringify(r4_125.stdout.slice(0, 160)));

    // ---- v125.5:按 scheme 选变量 —— 只设 HTTPS_PROXY 时 http:// 不走代理 ----
    const r5_125 = runMing(['run', p125('prog.ming')], {
      env: { ...envBase125, HTTPS_PROXY: 'http://127.0.0.1:' + pport125 },
    });
    check('v125.5:只设 HTTPS_PROXY 时 http:// 请求不走代理(按 scheme 选变量,非"有代理就用")',
      r5_125.code === 0 && r5_125.stdout.includes('B=target-ok/probe') && !r5_125.stdout.includes('via=proxy'),
      'code=' + r5_125.code + ' out=' + JSON.stringify(r5_125.stdout.slice(0, 160)));
  } finally {
    helper125.kill();
  }
}
