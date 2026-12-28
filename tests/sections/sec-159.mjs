secBegin('159');
// ============================================================================
// §159 — 已知缺陷机器可读台账（docs/known-defects.json + tests/known_defects.mjs 校验器）
// 覆盖（临时目录 + 一次性 CLI 子进程 + 进程内导入 tests/known_defects.mjs，无端口/无监听 → PAR_GROUPS 组3）:
//   v159.1 真实台账 validateKnownDefects(ROOT).ok === true 且 counts.total === items.length、五状态计数之和 === total
//   v159.2 负例夹具（独立临时根）:schema/duplicate-id/bad-status/bad-severity/missing-field/
//           fixed-no-test/test-ref-missing/documented-limit-no-doc/open-no-ruling + 正例 ok
//   v159.3 真实台账每个 fixed 条目的 §N 引用都能在 tests/run.mjs 找到 secBegin('N')（通用校验，不硬编码具体节号）
//   v159.4 CLI 正例 exit 0（known-defects: 前缀 + ✓）；MING_KNOWN_DEFECTS_ROOT 指向损坏根 → exit 1 + code [id]: message
//   v159.5 JSON 可解析/updated YYYY-MM-DD/engines 非空数组/当前 18 项（初始 15 + ADR 裁决新增 3）状态与文档引用
// ============================================================================
{
  const D159 = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-v159-'));
  const { validateKnownDefects } = await import(pathToFileURL(path.join(ROOT, 'tests', 'known_defects.mjs')).href);
  const rawLedger159 = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'known-defects.json'), 'utf8'));
  const res159 = validateKnownDefects(ROOT);
  const cnt159 = res159 && res159.counts ? res159.counts : {};
  const sum159 = ['open', 'fixed', 'documented-limit', 'deferred', 'wontfix'].reduce((a, k) => a + (cnt159[k] || 0), 0);
  check('v159.1:真实台账 validateKnownDefects(ROOT).ok === true；counts.total === items.length 且五状态计数之和 === total',
    !!res159 && res159.ok === true && Array.isArray(res159.errors) && res159.errors.length === 0
      && Array.isArray(rawLedger159.items) && cnt159.total === rawLedger159.items.length && sum159 === cnt159.total,
    JSON.stringify({ ok: res159 && res159.ok, errors: res159 && res159.errors, counts: cnt159, items: rawLedger159.items && rawLedger159.items.length }));

  // ---- v159.2 负例夹具（独立临时根：docs/known-defects.json + 最小 tests/run.mjs） ----
  const fxRoot159 = (name, ledger, runSrc = "secBegin('90');\nsecBegin('115');\n") => {
    const root = path.join(D159, name);
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
    fs.mkdirSync(path.join(root, 'tests'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs', 'known-defects.json'), typeof ledger === 'string' ? ledger : JSON.stringify(ledger, null, 2), 'utf8');
    fs.writeFileSync(path.join(root, 'tests', 'run.mjs'), runSrc, 'utf8');
    return root;
  };
  const baseItem159 = (over = {}) => Object.assign({
    id: 'X1', title: '夹具缺陷', severity: 'P2', status: 'open', engines: ['tree'],
    observable: '夹具可观察行为', docs: [], tests: [], ruling: '夹具裁决',
  }, over);
  const ledgerOf159 = (items) => ({ schema: 'ming-known-defects/1', updated: '2026-12-26', items });
  const codesOf159 = (root) => {
    const r = validateKnownDefects(root);
    return { ok: r.ok, codes: (r.errors || []).map((e) => e.code) };
  };
  const pos159 = codesOf159(fxRoot159('valid', ledgerOf159([
    baseItem159({ id: 'O1', status: 'open', ruling: '待复核' }),
    baseItem159({ id: 'F1', status: 'fixed', tests: ['§90'] }),
    baseItem159({ id: 'D1', status: 'documented-limit', docs: ['GUIDE.md'] }),
    baseItem159({ id: 'W1', status: 'wontfix', ruling: '不修' }),
  ])));
  const dup159 = codesOf159(fxRoot159('dup', ledgerOf159([baseItem159({ id: 'DUP' }), baseItem159({ id: 'DUP' })])));
  const badStatus159 = codesOf159(fxRoot159('bad-status', ledgerOf159([baseItem159({ status: 'resolved' })])));
  const badSev159 = codesOf159(fxRoot159('bad-sev', ledgerOf159([baseItem159({ severity: 'P9' })])));
  const missing159 = codesOf159(fxRoot159('missing', ledgerOf159([(() => { const o = baseItem159(); delete o.title; return o; })()])));
  const fixedNoTest159 = codesOf159(fxRoot159('fixed-notest', ledgerOf159([baseItem159({ status: 'fixed', tests: [] })])));
  const testRef159 = codesOf159(fxRoot159('test-ref', ledgerOf159([baseItem159({ status: 'fixed', tests: ['§999'] })])));
  const dlNoDoc159 = codesOf159(fxRoot159('dl-nodoc', ledgerOf159([baseItem159({ status: 'documented-limit', docs: [] })])));
  const openNoRuling159 = codesOf159(fxRoot159('open-noruling', ledgerOf159([baseItem159({ status: 'open', ruling: '   ' })])));
  const badSchema159 = codesOf159(fxRoot159('bad-schema', { schema: 'ming-known-defects/999', updated: '2026-12-26', items: [] }));
  const has159 = (r, code) => r.ok === false && r.codes.includes(code);
  check('v159.2:负例夹具 — 正例 ok；重复 id→duplicate-id；非法 status→bad-status；非法 severity→bad-severity；缺字段→missing-field；fixed 无 tests→fixed-no-test；fixed 引用 §999→test-ref-missing；documented-limit 无 docs→documented-limit-no-doc；open 无 ruling→open-no-ruling；schema 错→schema',
    pos159.ok === true && pos159.codes.length === 0
      && has159(dup159, 'duplicate-id') && has159(badStatus159, 'bad-status') && has159(badSev159, 'bad-severity')
      && has159(missing159, 'missing-field') && has159(fixedNoTest159, 'fixed-no-test') && has159(testRef159, 'test-ref-missing')
      && has159(dlNoDoc159, 'documented-limit-no-doc') && has159(openNoRuling159, 'open-no-ruling') && has159(badSchema159, 'schema'),
    JSON.stringify({ pos: pos159, dup: dup159, badStatus: badStatus159, badSev: badSev159, missing: missing159, fixedNoTest: fixedNoTest159, testRef: testRef159, dlNoDoc: dlNoDoc159, openNoRuling: openNoRuling159, badSchema: badSchema159 }));

  // ---- v159.3 真实台账 fixed 条目的 §N 引用通用存在于 tests/run.mjs secBegin('N') ----
  const runSrc159 = readCombinedRunSource();
  const secLabels159 = new Set();
  for (const line of runSrc159.split('\n')) {
    const m = line.match(/^secBegin\('([^']+)'\);\s*$/);
    if (m) secLabels159.add(m[1]);
  }
  const fixedItems159 = (rawLedger159.items || []).filter((it) => it && it.status === 'fixed');
  const refs159 = [];
  for (const it of fixedItems159) {
    for (const t of (Array.isArray(it.tests) ? it.tests : [])) {
      if (typeof t === 'string' && t.startsWith('§')) refs159.push({ id: it.id, ref: t, found: secLabels159.has(t.slice(1)) });
    }
  }
  check("v159.3:真实台账每个 fixed 条目的每个 §N 测试引用都能在 tests/run.mjs 找到 secBegin('N')（通用校验，不硬编码具体节号）",
    fixedItems159.length >= 1 && fixedItems159.every((it) => Array.isArray(it.tests) && it.tests.length >= 1)
      && refs159.length >= 1 && refs159.every((x) => x.found),
    JSON.stringify({ fixed: fixedItems159.map((x) => x.id), refs: refs159 }));

  // ---- v159.4 CLI 正例 + 损坏临时根(MING_KNOWN_DEFECTS_ROOT) ----
  const cliArgs159 = [path.join(ROOT, 'tests', 'known_defects.mjs')];
  const cli159 = spawnT(process.execPath, cliArgs159, { cwd: ROOT, timeout: 30000 });
  const brokenRoot159 = fxRoot159('cli-broken', ledgerOf159([baseItem159({ id: 'B1', status: 'bogus' })]));
  const cliBad159 = spawnT(process.execPath, cliArgs159, { cwd: ROOT, env: { ...process.env, MING_KNOWN_DEFECTS_ROOT: brokenRoot159 }, timeout: 30000 });
  const firstLine159 = (cli159.stdout || '').split('\n')[0] || '';
  check("v159.4:CLI node tests/known_defects.mjs → exit 0、stdout 以 known-defects: 开头且含 ✓；MING_KNOWN_DEFECTS_ROOT 指向损坏根 → exit 1、stderr 含 bad-status [B1]: message",
    cli159.code === 0 && cli159.stdout.startsWith('known-defects:') && cli159.stdout.includes('✓')
      && /^known-defects: \d+ items \(open=\d+ fixed=\d+ documented-limit=\d+ deferred=\d+ wontfix=\d+\) ✓/.test(firstLine159)
      && cliBad159.code === 1 && /bad-status \[B1\]: /.test(cliBad159.stderr),
    JSON.stringify({ ok: [cli159.code, cli159.stdout.slice(0, 200), cli159.stderr.slice(0, 200)], bad: [cliBad159.code, cliBad159.stderr.slice(0, 240)] }));

  // ---- v159.5 JSON 可解析/updated/engines/初始条目状态与引用 ----
  const dateOk159 = /^\d{4}-\d{2}-\d{2}$/.test(rawLedger159.updated || '') && !Number.isNaN(Date.parse(rawLedger159.updated + 'T00:00:00Z'));
  const items159 = Array.isArray(rawLedger159.items) ? rawLedger159.items : [];
  const enginesOk159 = items159.length > 0 && items159.every((it) => Array.isArray(it.engines) && it.engines.length > 0
    && it.engines.every((e) => typeof e === 'string' && e.length > 0));
  const ids159 = items159.map((it) => it && it.id);
  const uniqIds159 = new Set(ids159);
  const byId159 = {};
  for (const it of items159) if (it && typeof it.id === 'string') byId159[it.id] = it;
  const expStatus159 = {
    'R2': 'fixed', '80': 'documented-limit', '74': 'documented-limit', '76': 'documented-limit', '77': 'fixed',
    '75': 'open', '78': 'fixed', '58': 'fixed', '93': 'fixed', '94': 'fixed',
    '48-bmp': 'documented-limit', '48-bump-heap': 'documented-limit', 'host-port-width': 'open',
    'm4022-texts': 'wontfix', 'hostports-default': 'wontfix',
    'loop-invariant-unimplemented': 'deferred', 'fs-symlink-lexical-gap': 'documented-limit',
    'fs-rm-rf-symlink-lstat': 'deferred',
  };
  const statusOk159 = Object.keys(expStatus159).every((id) => byId159[id] && byId159[id].status === expStatus159[id]);
  const r2Ok159 = !!byId159.R2 && Array.isArray(byId159.R2.docs)
    && byId159.R2.docs.includes('GUIDE.md') && byId159.R2.docs.includes('docs/adr-036-std-expansion.md')
    && Array.isArray(byId159.R2.tests) && byId159.R2.tests.includes('§158');
  const p77Ok159 = !!byId159['77'] && Array.isArray(byId159['77'].docs) && byId159['77'].docs.includes('GUIDE.md')
    && Array.isArray(byId159['77'].tests) && byId159['77'].tests.includes('§160');
  const p78Ok159 = !!byId159['78'] && byId159['78'].status === 'fixed'
    && Array.isArray(byId159['78'].tests) && byId159['78'].tests.includes('§104')
    && Array.isArray(byId159['78'].docs) && byId159['78'].docs.includes('docs/plan.md') && byId159['78'].docs.includes('GUIDE.md');
  const adr037Ok159 = !!byId159['loop-invariant-unimplemented'] && Array.isArray(byId159['loop-invariant-unimplemented'].docs)
    && byId159['loop-invariant-unimplemented'].docs.includes('docs/adr-037-loop-invariants.md')
    && byId159['loop-invariant-unimplemented'].docs.includes('docs/proof-protocol.md')
    && byId159['loop-invariant-unimplemented'].docs.includes('docs/threat-model.md');
  const adr038Ok159 = !!byId159['fs-symlink-lexical-gap'] && Array.isArray(byId159['fs-symlink-lexical-gap'].docs)
    && byId159['fs-symlink-lexical-gap'].docs.includes('docs/adr-038-fs-symlink-policy.md')
    && byId159['fs-symlink-lexical-gap'].docs.includes('docs/threat-model.md')
    && byId159['fs-symlink-lexical-gap'].docs.includes('GUIDE.md')
    && !!byId159['fs-rm-rf-symlink-lstat'] && Array.isArray(byId159['fs-rm-rf-symlink-lstat'].docs)
    && byId159['fs-rm-rf-symlink-lstat'].docs.includes('docs/adr-038-fs-symlink-policy.md')
    && byId159['fs-rm-rf-symlink-lstat'].docs.includes('docs/threat-model.md')
    && byId159['fs-rm-rf-symlink-lstat'].docs.includes('GUIDE.md');
  check('v159.5:docs/known-defects.json 可 JSON.parse；updated 为 YYYY-MM-DD；每个 item 的 engines 为非空字符串数组；当前 18 项 = 初始 15 + ADR 裁决新增 3（唯一 id 且状态/文档引用符合当前登记：R2 fixed/§158/ADR-036；#77 fixed/§160/GUIDE.md；#78 fixed/§104；ADR-037 / ADR-038 新增 3 项含 adr-037 / adr-038 / threat-model 文档引用）',
    dateOk159 && enginesOk159 && items159.length === 18 && uniqIds159.size === ids159.length && statusOk159 && r2Ok159 && p77Ok159 && p78Ok159 && adr037Ok159 && adr038Ok159,
    JSON.stringify({ updated: rawLedger159.updated, dateOk: dateOk159, items: items159.length, unique: uniqIds159.size, enginesOk: enginesOk159, statusOk: statusOk159, r2Ok: r2Ok159, p77Ok: p77Ok159, p78Ok: p78Ok159, adr037Ok: adr037Ok159, adr038Ok: adr038Ok159 }));

  try { fs.rmSync(D159, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}

