// tests/known_defects.mjs — 已知缺陷机器可读台账校验器（docs/known-defects.json; §159）。
//
// 导出 validateKnownDefects(repoRoot) -> { ok, errors: [{code, id?, message}], counts: {total, open, fixed, 'documented-limit', deferred, wontfix} }
//   - 读取 <repoRoot>/docs/known-defects.json（schema ming-known-defects/1）与分节源码
//     （<repoRoot>/tests/run.mjs 含列 0 secBegin 时直接用——兼容夹具/旧布局；否则按
//     <repoRoot>/tests/sections/manifest.json 拼接 sec-*.mjs）；
//   - 校验 schema/日期/必填字段/id 唯一/status 与 severity 枚举/fixed 至少 1 测试引用且 §N 存在于
//     分节源码的 secBegin('N')/documented-limit 至少 1 docs/open·deferred 非空 ruling；
//   - 错误码：schema、duplicate-id、bad-status、bad-severity、missing-field、fixed-no-test、
//     test-ref-missing、documented-limit-no-doc、open-no-ruling。
// CLI: node tests/known_defects.mjs
//   成功 → stdout `known-defects: <N> items (open=… fixed=… documented-limit=… deferred=… wontfix=…) ✓`，exit 0；
//   有错 → stderr 逐条 `code [id]: message`（无 id 时 `code: message`），exit 1。
//   环境变量 MING_KNOWN_DEFECTS_ROOT=<dir> 可覆盖仓库根（负例夹具/外部台账校验；不触碰仓库文件）。
// 本模块同时被 tests/docs_check.mjs 第 10 项复用（docs_check 30 项断言）。
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const KNOWN_DEFECTS_SCHEMA = 'ming-known-defects/1';
export const KNOWN_DEFECTS_STATUSES = ['open', 'fixed', 'documented-limit', 'deferred', 'wontfix'];
export const KNOWN_DEFECTS_SEVERITIES = ['P0', 'P1', 'P2', 'P3'];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// §N 引用：N 为分节号（纯数字 + 可选小写字母后缀，如 §36b）；其它 § 形态视为畸形引用。
const SECTION_REF_RE = /^§(\d+[a-z]?)$/;

// 从 tests/run.mjs 源码抽取列 0 的 secBegin('N'); 行（与并行切分守卫同口径）。
export function listSectionLabels(runSource) {
  const labels = new Set();
  for (const line of String(runSource == null ? '' : runSource).split('\n')) {
    const m = line.match(/^secBegin\('([^']+)'\);\s*$/);
    if (m) labels.add(m[1]);
  }
  return labels;
}

// 读取仓库分节源码：优先 tests/run.mjs 本身（兼容夹具/旧布局——含列 0 secBegin('N'); 行），
// 否则按 tests/sections/manifest.json 顺序拼接分节文件（P1-1a 拆分后的仓库布局）。
export function readRunSourceForRoot(root) {
  const runSrc = fs.readFileSync(path.join(root, 'tests', 'run.mjs'), 'utf8');
  if (listSectionLabels(runSrc).size > 0) return runSrc;
  const sectionsDir = path.join(root, 'tests', 'sections');
  const manifestPath = path.join(sectionsDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) return runSrc;
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const sections = manifest && Array.isArray(manifest.sections) ? manifest.sections : [];
  return sections.map((s) => fs.readFileSync(path.join(sectionsDir, String(s.file)), 'utf8')).join('');
}

export function validateKnownDefects(repoRoot) {
  const root = repoRoot ? path.resolve(repoRoot) : ROOT;
  const errors = [];
  const counts = { total: 0, open: 0, fixed: 0, 'documented-limit': 0, deferred: 0, wontfix: 0 };
  const add = (code, id, message) => {
    if (id === undefined || id === null) errors.push({ code, message });
    else errors.push({ code, id, message });
  };
  const done = () => ({ ok: errors.length === 0, errors, counts });

  let text;
  try {
    text = fs.readFileSync(path.join(root, 'docs', 'known-defects.json'), 'utf8');
  } catch (e) {
    add('schema', undefined, `无法读取 docs/known-defects.json: ${e && e.message ? e.message : String(e)}`);
    return done();
  }
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    add('schema', undefined, `docs/known-defects.json 不是合法 JSON: ${e && e.message ? e.message : String(e)}`);
    return done();
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    add('schema', undefined, '顶层必须是 JSON 对象');
    return done();
  }
  if (doc.schema !== KNOWN_DEFECTS_SCHEMA) {
    add('schema', undefined, `schema 必须为 "${KNOWN_DEFECTS_SCHEMA}"（实际 ${JSON.stringify(doc.schema)}）`);
  }
  if (typeof doc.updated !== 'string' || !DATE_RE.test(doc.updated)
      || Number.isNaN(Date.parse(doc.updated + 'T00:00:00Z'))) {
    add('schema', undefined, `updated 必须为 YYYY-MM-DD（实际 ${JSON.stringify(doc.updated)}）`);
  }
  if (!Array.isArray(doc.items)) {
    add('schema', undefined, 'items 必须是数组');
    return done();
  }

  // §N 引用的存在性来源：<root>/tests/run.mjs（或拆分后的 tests/sections/manifest.json 清单）
  // 的 secBegin('N');（缺失时记录 schema 错误）。
  let labels = new Set();
  try {
    labels = listSectionLabels(readRunSourceForRoot(root));
  } catch (e) {
    add('schema', undefined, `无法读取 tests/run.mjs: ${e && e.message ? e.message : String(e)}`);
  }

  const items = doc.items;
  counts.total = items.length;
  const seen = new Set();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it || typeof it !== 'object' || Array.isArray(it)) {
      add('missing-field', undefined, `items[${i}] 必须是对象`);
      continue;
    }
    const id = typeof it.id === 'string' && it.id.trim() ? it.id : undefined;
    const missing = [];
    if (!id) missing.push('id');
    if (typeof it.title !== 'string' || !it.title.trim()) missing.push('title');
    if (typeof it.severity !== 'string' || !it.severity.trim()) missing.push('severity');
    if (typeof it.status !== 'string' || !it.status.trim()) missing.push('status');
    if (!Array.isArray(it.engines) || it.engines.length === 0) missing.push('engines');
    if (typeof it.observable !== 'string' || !it.observable.trim()) missing.push('observable');
    if (!Array.isArray(it.docs)) missing.push('docs');
    if (!Array.isArray(it.tests)) missing.push('tests');
    if (typeof it.ruling !== 'string') missing.push('ruling');
    if (missing.length > 0) add('missing-field', id, `缺少/类型错误字段: ${missing.join(', ')}`);

    if (id !== undefined) {
      if (seen.has(id)) add('duplicate-id', id, `id 重复: ${id}`);
      else seen.add(id);
    }
    if (typeof it.status === 'string' && it.status.trim()) {
      if (!KNOWN_DEFECTS_STATUSES.includes(it.status)) {
        add('bad-status', id, `status 必须 ∈ {${KNOWN_DEFECTS_STATUSES.join(', ')}}（实际 ${JSON.stringify(it.status)}）`);
      } else {
        counts[it.status]++;
      }
    }
    if (typeof it.severity === 'string' && it.severity.trim() && !KNOWN_DEFECTS_SEVERITIES.includes(it.severity)) {
      add('bad-severity', id, `severity 必须 ∈ {${KNOWN_DEFECTS_SEVERITIES.join(', ')}}（实际 ${JSON.stringify(it.severity)}）`);
    }
    if (Array.isArray(it.engines) && it.engines.length > 0
        && !it.engines.every((e) => typeof e === 'string' && e.trim())) {
      add('missing-field', id, 'engines 必须是非空字符串数组');
    }
    if (Array.isArray(it.tests)) {
      const nonEmpty = it.tests.filter((t) => typeof t === 'string' && t.trim());
      if (it.status === 'fixed' && nonEmpty.length === 0) {
        add('fixed-no-test', id, 'status=fixed 必须至少 1 个测试引用（§N 或路径）');
      }
      for (const t of it.tests) {
        if (typeof t !== 'string' || !t.trim()) continue;
        if (!t.startsWith('§')) continue; // 非 § 引用按路径测试引用处理（不要求 §N 存在性）
        const m = t.match(SECTION_REF_RE);
        if (!m || !labels.has(m[1])) {
          add('test-ref-missing', id, m
            ? `测试引用 ${JSON.stringify(t)} 在 tests/run.mjs 中找不到 secBegin('${m[1]}')`
            : `测试引用 ${JSON.stringify(t)} 不是合法 §N 形态（应形如 §158）`);
        }
      }
    }
    if (it.status === 'documented-limit') {
      const docs = Array.isArray(it.docs) ? it.docs.filter((d) => typeof d === 'string' && d.trim()) : [];
      if (docs.length === 0) add('documented-limit-no-doc', id, 'status=documented-limit 必须至少 1 个 docs 引用');
    }
    if ((it.status === 'open' || it.status === 'deferred')
        && (typeof it.ruling !== 'string' || !it.ruling.trim())) {
      add('open-no-ruling', id, `status=${it.status} 必须非空 ruling`);
    }
  }
  return done();
}

function formatError(e) {
  return e.id ? `${e.code} [${e.id}]: ${e.message}` : `${e.code}: ${e.message}`;
}

function main() {
  const override = process.env.MING_KNOWN_DEFECTS_ROOT;
  const root = override && override.trim() ? path.resolve(override) : ROOT;
  const r = validateKnownDefects(root);
  const c = r.counts;
  if (r.ok) {
    process.stdout.write(`known-defects: ${c.total} items (open=${c.open} fixed=${c.fixed} documented-limit=${c['documented-limit']} deferred=${c.deferred} wontfix=${c.wontfix}) ✓\n`);
    return 0;
  }
  for (const e of r.errors) process.stderr.write(`${formatError(e)}\n`);
  process.stderr.write(`known-defects: ${r.errors.length} errors ✗\n`);
  return 1;
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    const a = path.resolve(process.argv[1]);
    const b = fileURLToPath(import.meta.url);
    return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  process.exit(main());
}
