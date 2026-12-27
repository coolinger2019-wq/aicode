// tests/sections/source.mjs — 分节清单/合并源码读取助手（P1-1a；零依赖、无副作用）。
// 布局：tests/sections/manifest.json 按源文件顺序列出分节 { label, file, group }；
// 每个分节文件 tests/sections/sec-<label>.mjs 含原 tests/run.mjs 的分节正文
// （以列 0 secBegin('<label>'); 为锚点）；按清单顺序拼接即 = 拆分前的 §1..§161 源码。
// tests/run.mjs 编排器据此拼装子进程文件；§60.38/§159.3 等源码自检用 readCombinedRunSource()。
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SECTIONS_SCHEMA = 'ming-sections/1';
export const SECTIONS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(SECTIONS_DIR, '..', '..');

export function sectionsDirFor(root) {
  return root ? path.join(path.resolve(root), 'tests', 'sections') : SECTIONS_DIR;
}

// 读取并解析清单；不校验 schema/分组（调用方负责具名报错）。
export function readManifest(root) {
  const dir = sectionsDirFor(root);
  const manifestPath = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  return { dir, manifest, manifestPath };
}

export function readSectionSource(dir, file) {
  return fs.readFileSync(path.join(dir, file), 'utf8');
}

// 按清单顺序拼接全部分节文件原文（各分节文件自带结尾换行）。
export function readCombinedRunSource(root) {
  const { dir, manifest } = readManifest(root);
  const sections = manifest && Array.isArray(manifest.sections) ? manifest.sections : [];
  return sections.map((s) => readSectionSource(dir, s.file)).join('');
}
