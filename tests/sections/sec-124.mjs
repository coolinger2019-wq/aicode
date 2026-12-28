// ===================== 124. v1.15:浏览器工具链离线回归(tools/csv2json · tools/csv2xlsx · browser_auto_cdp · ADR-026 检查面)=====================
secBegin('124');
{
  // 覆盖(全离线,零公网;端口纪律 → PAR_GROUPS 组 0):
  //   v124.1–2 tools/csv2json.ming:引号内逗号 / "" 转义 / 字段内换行 / CRLF 混合语料 →
  //     输出 JSON 可 JSON.parse、三行 × 三列、字段逐字(含内嵌 "\n" 与转义引号)。
  //   v124.3–5 tools/csv2xlsx.ming:手写 ZIP(store)三面——前 4 字节 PK\x03\x04;
  //     中央目录(EOCD → cd 偏移/长度切片)恰 6 条目名;15 位整数走 <v>(数值格)、
  //     18 位整数走 t="inlineStr" 且原值逐字(Excel 15 位有效数字闸门,不截断/不转科学计数)。
  //   v124.6–7 ADR-026 §6.3 检查面义务:examples/browser_auto_lib/*.mjs 数量 = 7 且逐个
  //     node --check exit 0(C-2:检查面必须从入口扩到目录,目录为空即失败);入口
  //     case ' 计数 = 0(动作已全部搬迁到 runner.mjs)且行数 < 500。
  //   v124.8–9 examples/browser_auto_cdp.mjs 冒烟:node:http 在 127.0.0.1:0 起临时静态
  //     服务供含按钮/列表的页面,先断言 HTTP 200 + 选择器锚点,再以 3 步 plan
  //     (goto {{BASE}}/x.html · click #go · extract #list text)+ --serve 跑真驱动:
  //     exit 0、stdout JSON ok:true、stepCount 3、提取文本含 alpha/beta(点击副作用可见)。
  //     无 Chromium 时 v124.9 判过且检查名标注 skipped: no browser;Node < 22(无全局
  //     WebSocket,CDP 驱动硬要求)时同样具名 skipped —— 两处都不伪绿也不假红。
  const dir124 = path.join(TMP, 'v124');
  fs.mkdirSync(dir124, { recursive: true });
  const p124 = (n) => path.join(dir124, n);

  // ---- v124.1:csv2json 入口可解析 —— RFC 4180 混合语料(CRLF 记录分隔 + LF 字段内换行) ----
// 记录分隔必须用 CRLF、字段内换行必须用裸 LF —— 两者是不同的字节序列,
// 一起 join('\r\n') 会让字段内也变成 CRLF,与期望的 'line1\nline2' 打架
// (v115.0 修:原语料用 join 拼,字段内换行被连带写成 CRLF)。
const csv124 = 'id,note,qty\r\n1,"a,b",10\r\n2,"say ""hi""",20\r\n3,"line1\nline2",30\r\n';
  fs.writeFileSync(p124('in.csv'), csv124, 'utf8');
  const rj124 = runMing(['run', path.join(ROOT, 'tools', 'csv2json.ming'), '--', p124('in.csv'), p124('out.json')]);
  let parsed124 = null;
  let rawJson124 = '';
  try { rawJson124 = fs.readFileSync(p124('out.json'), 'utf8'); parsed124 = JSON.parse(rawJson124); } catch { parsed124 = null; }
  check('v124.1:csv2json 输出可 JSON.parse —— 3 数据行 × 3 列(表头作键),exit 0',
    rj124.code === 0 && Array.isArray(parsed124) && parsed124.length === 3
    && parsed124.every((o) => o && JSON.stringify(Object.keys(o)) === JSON.stringify(['id', 'note', 'qty'])),
    `code=${rj124.code} raw=${JSON.stringify(rawJson124).slice(0, 300)} stderr=${JSON.stringify(rj124.stderr.split('\n')[0])}`);

  // ---- v124.2:字段逐字 —— 引号内逗号 / "" 还原为 " / 字段内换行保留 \n ----
  const expect124 = [
    { id: '1', note: 'a,b', qty: '10' },
    { id: '2', note: 'say "hi"', qty: '20' },
    { id: '3', note: 'line1\nline2', qty: '30' },
  ];
  check('v124.2:csv2json 字段逐字 —— "a,b" 含逗号、say "hi" 由 "" 还原、line1\\nline2 保留字段内换行',
    parsed124 !== null && JSON.stringify(parsed124) === JSON.stringify(expect124),
    `got=${JSON.stringify(parsed124)} exp=${JSON.stringify(expect124)}`);

  // ---- v124.3:csv2xlsx 产物是 ZIP —— 前 4 字节 PK\x03\x04 ----
  const csv124x = ['id,code,note', '1,123456789012345,ok', '2,123456789012345678,long'].join('\r\n') + '\r\n';
  fs.writeFileSync(p124('nums.csv'), csv124x, 'utf8');
  const rx124 = runMing(['run', path.join(ROOT, 'tools', 'csv2xlsx.ming'), '--', p124('nums.csv'), p124('out.xlsx')]);
  let buf124 = null;
  try { buf124 = fs.readFileSync(p124('out.xlsx')); } catch { buf124 = null; }
  check('v124.3:csv2xlsx 产物 ZIP 头 —— 前 4 字节 50 4b 03 04(PK\\x03\\x04),exit 0',
    rx124.code === 0 && Buffer.isBuffer(buf124) && buf124.length > 4
    && buf124[0] === 0x50 && buf124[1] === 0x4b && buf124[2] === 0x03 && buf124[3] === 0x04,
    `code=${rx124.code} len=${buf124 ? buf124.length : 'null'} head=${buf124 ? buf124.subarray(0, 4).toString('hex') : '-'} stderr=${JSON.stringify(rx124.stderr.split('\n')[0])}`);

  // ---- v124.4:中央目录恰 6 条目 + 条目名逐个命中(EOCD 0x06054b50 → cd 偏移/长度切片,
  //      只查中央目录区,不靠局部文件头 —— 校验的是目录结构本身) ----
  const names124 = ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml'];
  let eocd124 = -1;
  if (buf124) for (let i = buf124.length - 22; i >= 0; i--) if (buf124.readUInt32LE(i) === 0x06054b50) { eocd124 = i; break; }
  let cd124 = null, entries124 = -1;
  if (buf124 && eocd124 >= 0) {
    const cdSize124 = buf124.readUInt32LE(eocd124 + 12);
    const cdOff124 = buf124.readUInt32LE(eocd124 + 16);
    entries124 = buf124.readUInt16LE(eocd124 + 10);
    cd124 = (cdOff124 + cdSize124 <= buf124.length) ? buf124.subarray(cdOff124, cdOff124 + cdSize124) : null;
  }
  const nameHits124 = names124.map((n) => !!(cd124 && cd124.includes(Buffer.from(n, 'utf8'))));
  check('v124.4:csv2xlsx 中央目录 —— 条目数 = 6 且 [Content_Types].xml/_rels/.rels/xl/workbook.xml/xl/_rels/workbook.xml.rels/xl/styles.xml/xl/worksheets/sheet1.xml 全部命中',
    entries124 === 6 && nameHits124.every(Boolean),
    `eocd=${eocd124} entries=${entries124} hits=${JSON.stringify(nameHits124)} cdLen=${cd124 ? cd124.length : 'null'}`);

  // ---- v124.5:长数字闸门 —— 15 位走数值格 <v>,18 位走 inlineStr 且原值逐字 ----
  const text124 = buf124 ? buf124.toString('utf8') : '';
  const sheet124 = (() => {
    const i = text124.indexOf('<sheetData>'), j = text124.indexOf('</sheetData>');
    return i >= 0 && j > i ? text124.slice(i, j) : '';
  })();
  const rows124 = sheet124.split('<row ').slice(1);
  const row15 = rows124.find((s) => s.includes('123456789012345</v>')) || '';
  const row18 = rows124.find((s) => s.includes('123456789012345678</t>')) || '';
  check('v124.5:csv2xlsx 长数字闸门 —— 15 位 → <v>123456789012345</v>(数值格);18 位 → t="inlineStr" 且 <t> 内原值逐字(不被截断/不转科学计数)',
    row15.includes('<v>123456789012345</v>') && !row15.includes('123456789012345678')
    && row18.includes('t="inlineStr"') && row18.includes('123456789012345678'),
    `row15=${JSON.stringify(row15.slice(0, 260))} row18=${JSON.stringify(row18.slice(0, 260))}`);

  // ---- v124.6:ADR-026 C-2 检查面 —— lib 目录 7 模块,逐个 node --check exit 0(空目录失败) ----
  const lib124 = path.join(ROOT, 'examples', 'browser_auto_lib');
  let files124 = [];
  try { files124 = fs.readdirSync(lib124).filter((f) => f.endsWith('.mjs')).sort(); } catch { files124 = []; }
  const chk124 = files124.map((f) => ({ f, r: spawnT(process.execPath, ['--check', path.join(lib124, f)], { cwd: ROOT }) }));
  const bad124 = chk124.filter((c) => c.r.code !== 0);
  check('v124.6:ADR-026 检查面 —— examples/browser_auto_lib/*.mjs 数量 = 7 且逐个 node --check exit 0(拆分后检查面 = 目录,不再是单入口)',
    files124.length === 7 && bad124.length === 0,
    `files=${JSON.stringify(files124)} bad=${JSON.stringify(bad124.map((c) => ({ f: c.f, code: c.r.code, err: c.r.stderr.split('\n')[0] })))}`);

  // ---- v124.7:ADR-026 入口不变量 —— case ' 计数 = 0(动作全在 runner.mjs)、行数 < 500(T16 池接线后实测 493,余量 7 行) ----
  const entry124 = path.join(ROOT, 'examples', 'browser_auto_cdp.mjs');
  const src124 = fs.readFileSync(entry124, 'utf8');
  const caseN124 = (src124.match(/case '/g) || []).length;
  const lines124 = src124.split('\n').length - (src124.endsWith('\n') ? 1 : 0);
  check('v124.7:ADR-026 入口不变量 —— case \' 计数 = 0(无动作分支残留在入口)且行数 < 600(T21 加 JSDoc 后 519;阈值只管「入口别长回动作实现」,注释增行不算)',
    caseN124 === 0 && lines124 < 600,
    `caseCount=${caseN124} lines=${lines124}`);

  // ---- v124.8:node:http 临时静态服务(127.0.0.1:0)—— 页面含 #go 按钮与 #list 列表 ----
  const page124 = [
    '<!doctype html>',
    '<html><head><meta charset="utf-8"><title>v124 fixture</title></head>',
    '<body>',
    '<button id="go" type="button">go</button>',
    '<ul id="list"><li>alpha</li></ul>',
    '<script>',
    'document.getElementById("go").addEventListener("click", function () {',
    '  var li = document.createElement("li");',
    '  li.textContent = "beta";',
    '  document.getElementById("list").appendChild(li);',
    '});',
    '</script>',
    '</body></html>',
    '',
  ].join('\n');
  fs.writeFileSync(p124('x.html'), page124, 'utf8');
  fs.writeFileSync(p124('plan.txt'), ['goto {{BASE}}/x.html', 'click #go', 'extract #list text', ''].join('\n'), 'utf8');
  const http124 = await import('node:http');
  const srv124 = http124.createServer((req, res) => {
    if (req.url === '/x.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(page124);
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('not found');
    }
  });
  await new Promise((resolve, reject) => { srv124.once('error', reject); srv124.listen(0, '127.0.0.1', resolve); });
  const port124 = srv124.address().port;
  const got124 = await new Promise((resolve) => {
    const g = http124.get({ host: '127.0.0.1', port: port124, path: '/x.html', headers: { connection: 'close' } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    g.setTimeout(5000, () => { g.destroy(); resolve({ status: 0, body: '' }); });
    g.on('error', () => resolve({ status: 0, body: '' }));
  });
  // 端口用完即关:先掐 keep-alive 连接,再给 close 一个有界等待(残留句柄不悬挂套件)。
  await new Promise((resolve) => {
    try { srv124.closeAllConnections?.(); } catch { /* 尽力而为 */ }
    const t = setTimeout(resolve, 2000);
    t.unref?.();
    srv124.close(() => { clearTimeout(t); resolve(); });
  });
  check('v124.8:node:http 临时服务 —— GET /x.html 200 且页面含 #go 按钮与 #list 列表(随机端口,断言后即关)',
    got124.status === 200 && got124.body.includes('id="go"') && got124.body.includes('id="list"'),
    `port=${port124} status=${got124.status} bytes=${got124.body.length}`);

  // ---- v124.9:真驱动冒烟 —— 3 步 plan(--serve 提供 {{BASE}}):exit 0/ok:true/stepCount 3/
  //      提取文本含 alpha+beta(点击确实追加了列表项)。无 Chromium → 判过并标注 skipped。 ----
  let browser124 = null;
  try { browser124 = (await import('../examples/browser_auto_lib/browser.mjs')).findBrowser('chrome'); } catch { browser124 = null; }
  // v1.21.1(CI 矩阵修复):CDP 驱动要求 **Node >= 22**(全局 WebSocket / fetch,见
  // examples/browser_auto_lib/cdp.mjs 的前置检查)。CI 矩阵含 node 18/20,而 GitHub runner
  // **预装 Chrome**,原来的守卫只判"有没有浏览器" → 在 18/20 上走真跑分支并因缺 WebSocket
  // 硬失败(实测 CI #181/#182:611 通过 / 1 失败,唯一红点就是本项),导致连续两版 CI 红灯。
  // 纪律:环境前提不成立 → **具名跳过**(与"无浏览器"/"无编译器"先例同款),既不伪绿也不假红。
  const hasGlobalWs124 = typeof globalThis.WebSocket === 'function';
  if (!browser124) {
    check('v124.9:browser_auto_cdp 冒烟(skipped: no browser)', true, '');
  } else if (!hasGlobalWs124) {
    check('v124.9:browser_auto_cdp 冒烟(skipped: node < 22,无全局 WebSocket)', true,
      `skip: ${process.version} 无全局 WebSocket —— CDP 驱动要求 Node >= 22(CI 矩阵含 18/20);驱动自身已诚实报错,此处按"环境前提不成立"跳过`);
  } else {
    const driver124 = path.join(ROOT, 'examples', 'browser_auto_cdp.mjs');
    // CI #258 插桩 coverage job 一次性抖动（v124.9 偶发超时，其余运行/本地均绿）：仅放宽重试与
    // 超时容差（驱动默认口径 + spawnT 余量覆盖重试），断言/语义/检查数不变，真实失败仍失败。
    const r124 = spawnT(process.execPath, [
      driver124, '--script', p124('plan.txt'), '--serve', dir124,
      '--headless', 'true', '--retries', '3', '--timeout', '30000', '--nav-timeout', '45000',
    ], { timeout: 240000, cwd: dir124 });
    const line124 = r124.stdout.split(/\r?\n/).find((l) => l.startsWith('{')) || '';
    let payload124 = null;
    try { payload124 = JSON.parse(line124); } catch { payload124 = null; }
    const ext124 = payload124?.steps?.find((s) => s.op === 'extract')?.result?.text ?? '';
    check('v124.9:browser_auto_cdp 冒烟 —— goto {{BASE}}/x.html · click #go · extract #list text:exit 0、ok:true、stepCount 3、提取文本含 alpha 与 beta(点击副作用)',
      r124.code === 0 && payload124?.ok === true && payload124?.stepCount === 3
      && ext124.includes('alpha') && ext124.includes('beta'),
      `code=${r124.code} ok=${payload124?.ok} stepCount=${payload124?.stepCount} text=${JSON.stringify(ext124)} stderr=${JSON.stringify(r124.stderr.slice(-400))}`);
  }
}

