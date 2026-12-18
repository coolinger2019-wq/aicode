// src/checkcache.js — ming check 增量结果缓存(plan.md §27.1,C1 后续)。
// 纯 Node 内置模块(fs/path/crypto),零第三方依赖。本模块只负责缓存文件的
// 键计算 / 读写 / 校验 / 修剪;是否启用缓存、如何采集依赖与输出由 bin/ming.js 决定。
//
// 设计口径(保守正确优先):
//   · record = { schema, key, deps:[{path, sha256}], result:{ exitCode, stdout, stderr } };
//   · key = sha256(schema + VERSION + cwd + 输入展示路径列表 + 影响输出的 flags 归一 + 模式);
//   · 任何读取/解析/校验失败返回 null/false,绝不向调用方抛出;写失败返回 false;
//   · 写入走「同目录临时文件 + rename」原子替换,失败时清理临时文件;
//   · pruneCache 只按 mtime 保留最新 max 个 .json,全部尽力而为。

import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';

export const CHECK_CACHE_SCHEMA = 1;

// 键通常由 computeKey 产出(64 位十六进制 sha256);读写层只要求是安全的单段文件名,
// 以便调用方/单测使用短键,同时杜绝路径穿越。
const KEY_RE = /^[A-Za-z0-9._-]+$/;
const SHA_RE = /^[0-9a-f]{64}$/;

function isSafeKey(key) {
  return typeof key === 'string' && key.length > 0 && key.length <= 200
    && KEY_RE.test(key) && key !== '.' && key !== '..';
}

// 缓存目录固定相对 cwd 的 .ming-cache/check(仓库 .gitignore 已忽略 .ming-cache/)。
export function cacheDir(cwd) {
  return path.join(cwd, '.ming-cache', 'check');
}

// 递归归一:对象键按码元序排序、丢弃 undefined(JSON 不可表示);数组保持顺序。
function stableNormalize(v) {
  if (Array.isArray(v)) return v.map(stableNormalize);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) {
      if (v[k] === undefined) continue;
      out[k] = stableNormalize(v[k]);
    }
    return out;
  }
  return v;
}

// 计算缓存键(sha256 十六进制)。inputs 是命令行的展示路径列表(保持顺序);
// flags 是影响输出的归一排序对象(如 {json, denyWarnings, warnUnprovenIndex});cwd 参与,
// 因此不同工作目录绝不串用同一记录。对同一参数元组确定性输出同一个键。
export function computeKey({ version, cwd, inputs, flags } = {}) {
  const payload = {
    schema: CHECK_CACHE_SCHEMA,
    version: String(version ?? ''),
    cwd: typeof cwd === 'string' ? path.resolve(cwd) : '',
    mode: 'check-files',
    inputs: Array.isArray(inputs) ? inputs.map((x) => String(x)) : [],
    flags: stableNormalize(flags ?? {}),
  };
  return createHash('sha256').update(JSON.stringify(payload), 'utf8').digest('hex');
}

function isDep(d) {
  return !!d && typeof d === 'object' && !Array.isArray(d)
    && typeof d.path === 'string' && d.path.length > 0
    && typeof d.sha256 === 'string' && SHA_RE.test(d.sha256);
}

function isValidRecord(record, key = null) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
  if (record.schema !== CHECK_CACHE_SCHEMA) return false;
  if (typeof record.key !== 'string' || !isSafeKey(record.key)) return false;
  if (key !== null && record.key !== key) return false;
  if (!Array.isArray(record.deps) || record.deps.length === 0 || !record.deps.every(isDep)) return false;
  const r = record.result;
  if (!r || typeof r !== 'object' || Array.isArray(r)) return false;
  if (!Number.isInteger(r.exitCode) || typeof r.stdout !== 'string' || typeof r.stderr !== 'string') return false;
  return true;
}

// 读取记录:不存在 / 坏 JSON / 字段缺失或类型不对 / key 不匹配 / schema 不匹配 → null,不抛。
export function loadCache(dir, key) {
  try {
    if (typeof dir !== 'string' || !isSafeKey(key)) return null;
    const text = fs.readFileSync(path.join(dir, key + '.json'), 'utf8');
    const record = JSON.parse(text);
    return isValidRecord(record, key) ? record : null;
  } catch {
    return null;
  }
}

// 原子写记录:先写 <key>.<pid>.tmp,再 rename 到 <key>.json;目录不存在则创建。
// 任何失败(含非法记录/不可写目录/rename 失败)返回 false 并清理残留临时文件,不抛。
export function saveCache(dir, key, record) {
  let tmp = null;
  try {
    if (typeof dir !== 'string' || !isSafeKey(key)) return false;
    if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
    fs.mkdirSync(dir, { recursive: true });
    tmp = path.join(dir, `${key}.${process.pid}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(record), 'utf8');
    fs.renameSync(tmp, path.join(dir, key + '.json'));
    tmp = null;
    return true;
  } catch {
    if (tmp) {
      try { fs.unlinkSync(tmp); } catch { /* 尽力而为 */ }
    }
    return false;
  }
}

// 文件内容 sha256(原始字节;读失败自然抛出,由 verifyRecord 的 try/catch 兜住)。
export function hashFile(p) {
  const h = createHash('sha256');
  h.update(fs.readFileSync(p));
  return h.digest('hex');
}

// 校验记录的所有依赖当前仍与记录一致:每个 dep 的 path 必须存在且 sha256 匹配;
// 任一缺失/不匹配/读取失败/记录非法 → false。入口文件与全部模块都必须列入 deps(由调用方保证)。
export function verifyRecord(record, hashFileFn = hashFile) {
  try {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
    if (!Array.isArray(record.deps) || record.deps.length === 0) return false;
    if (typeof hashFileFn !== 'function') return false;
    for (const dep of record.deps) {
      if (!dep || typeof dep !== 'object' || typeof dep.path !== 'string') return false;
      let actual;
      try { actual = hashFileFn(dep.path); } catch { return false; }
      if (typeof actual !== 'string' || actual !== dep.sha256) return false;
    }
    return true;
  } catch {
    return false;
  }
}

// 按 mtime 保留最新 max 个 .json(同 mtime 时文件名码元序小者优先保留),删除其余。
// 返回实际删除数;目录不存在/不可读/单文件删除失败一律忽略(尽力而为)。
export function pruneCache(dir, max = 200) {
  let removed = 0;
  try {
    const limit = Math.max(0, Math.floor(Number(max)));
    if (!Number.isFinite(limit)) return 0;
    const names = fs.readdirSync(dir);
    const jsonNames = names.filter((name) => name.endsWith('.json'));
    // 未超上限时无需 stat/排序(每次 check 命中/未命中都会走这里,避免无谓的 200 次 stat)。
    if (jsonNames.length <= limit) return 0;
    const files = [];
    for (const name of jsonNames) {
      const p = path.join(dir, name);
      try {
        const st = fs.statSync(p);
        if (!st.isFile()) continue;
        files.push({ p, mtimeMs: st.mtimeMs, name });
      } catch { /* 并发删除等:忽略 */ }
    }
    if (files.length <= limit) return 0;
    files.sort((a, b) => (b.mtimeMs - a.mtimeMs)
      || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const f of files.slice(limit)) {
      try { fs.unlinkSync(f.p); removed++; } catch { /* 尽力而为 */ }
    }
  } catch { /* 尽力而为 */ }
  return removed;
}
