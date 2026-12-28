'use strict';

// kindMap.js — LSP kind（1 基）→ VS Code kind（0 基）显式映射（纯 Node CJS，零依赖、不 require vscode）。
// 背景：LSP CompletionItemKind 为 1..25、SymbolKind 为 1..26；VS Code 的对应枚举从 0 开始，
// 直接透传会整体错一位（图标/符号类型错误）。这里按 VS Code 官方枚举成员名做显式表查找，
// 再由调用方传入宿主提供的枚举对象（如 vscode.CompletionItemKind / vscode.SymbolKind），
// 对两端枚举的数值都保持单一事实来源；表外的未知/缺失 kind 有明确回落。

// LSP CompletionItemKind（1 基）→ VS Code CompletionItemKind 成员名（0 基，Text=0…TypeParameter=24）
const COMPLETION_KIND_NAMES = Object.freeze({
  1: 'Text',
  2: 'Method',
  3: 'Function',
  4: 'Constructor',
  5: 'Field',
  6: 'Variable',
  7: 'Class',
  8: 'Interface',
  9: 'Module',
  10: 'Property',
  11: 'Unit',
  12: 'Value',
  13: 'Enum',
  14: 'Keyword',
  15: 'Snippet',
  16: 'Color',
  17: 'File',
  18: 'Reference',
  19: 'Folder',
  20: 'EnumMember',
  21: 'Constant',
  22: 'Struct',
  23: 'Event',
  24: 'Operator',
  25: 'TypeParameter',
});

// LSP SymbolKind（1 基）→ VS Code SymbolKind 成员名（0 基，File=0…TypeParameter=25）
const SYMBOL_KIND_NAMES = Object.freeze({
  1: 'File',
  2: 'Module',
  3: 'Namespace',
  4: 'Package',
  5: 'Class',
  6: 'Method',
  7: 'Property',
  8: 'Field',
  9: 'Constructor',
  10: 'Enum',
  11: 'Interface',
  12: 'Function',
  13: 'Variable',
  14: 'Constant',
  15: 'String',
  16: 'Number',
  17: 'Boolean',
  18: 'Array',
  19: 'Object',
  20: 'Key',
  21: 'Null',
  22: 'EnumMember',
  23: 'Struct',
  24: 'Event',
  25: 'Operator',
  26: 'TypeParameter',
});

// 未知/非整数 LSP kind → undefined（CompletionItem 由 VS Code 用默认图标；Symbol 用 Object 回落）。
function mapCompletionKind(lspKind, vscodeCompletionItemKind) {
  if (!Number.isInteger(lspKind)) return undefined;
  const name = COMPLETION_KIND_NAMES[lspKind];
  if (!name || !vscodeCompletionItemKind || typeof vscodeCompletionItemKind[name] !== 'number') return undefined;
  return vscodeCompletionItemKind[name];
}

function mapSymbolKind(lspKind, vscodeSymbolKind) {
  const fallback = vscodeSymbolKind && typeof vscodeSymbolKind.Object === 'number'
    ? vscodeSymbolKind.Object
    : 18; // VS Code SymbolKind.Object（0 基）
  if (!Number.isInteger(lspKind)) return fallback;
  const name = SYMBOL_KIND_NAMES[lspKind];
  if (!name || !vscodeSymbolKind || typeof vscodeSymbolKind[name] !== 'number') return fallback;
  return vscodeSymbolKind[name];
}

module.exports = {
  COMPLETION_KIND_NAMES,
  SYMBOL_KIND_NAMES,
  mapCompletionKind,
  mapSymbolKind,
};
