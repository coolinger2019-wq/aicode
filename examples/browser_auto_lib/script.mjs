// ============================================================================
// browser_auto_lib/script.mjs —— 动作脚本解析(parseLine / splitOnce / loadScript)
// action-script parsing
//
// 职责 / Owns:
//   parseLine / splitOnce / loadScript
//
// 禁止 / Must not:
//   不执行动作;不做 opts 装配;不碰浏览器。
//
// 依赖方向 / Dependency: 叶模块,script → ∅
// ============================================================================

import fs from 'node:fs';

// ---------------------------------------------------------------------------
// 4. 动作脚本解析 / parse the action script
// ---------------------------------------------------------------------------

/** 把一行拆成 [op, rest] / split one line into op and the remainder */
export function parseLine(raw) {
  const line = raw.trim();
  if (!line || line.startsWith('//')) return null; // 空行 / 注释
  const m = line.match(/^([A-Za-z_][\w-]*)\s*(.*)$/);
  if (!m) return null;
  return { op: m[1], rest: m[2] };
}

/** rest 按空白切;但 fill/type 的文本要保留空格,所以单独处理 */
export function splitOnce(rest) {
  const i = rest.indexOf(' ');
  if (i < 0) return [rest, ''];
  return [rest.slice(0, i), rest.slice(i + 1).trim()];
}

export function loadScript(file) {
  const text = fs.readFileSync(file, 'utf8');
  return text.split(/\r?\n/).map(parseLine).filter(Boolean);
}
