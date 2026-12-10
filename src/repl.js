// repl.js — Ming 交互式会话(v0.8)。
// 模型:声明(use/fn/struct/…)持久追加到会话源;表达式包进临时函数求值并打印 repr;
// let 行同包临时函数但不持久(绑定仅当前输入生效,成功后回显提示——v0.67 #60)。
// 每次输入全量重编译(会话源很小,毫秒级);失败的输入自动回滚,不污染会话。

import * as readline from 'node:readline';
import * as nodeFs from 'node:fs';
import * as nodePath from 'node:path';
import { fileURLToPath } from 'node:url';
import { Checker } from './checker.js';
import { VMInterp } from './vm.js';
import { Panic, debugStr, driveTreeGen } from './interp.js';
import { formatDiag, cacheSourceLines } from './diag.js';

const ALL_EFFECTS = 'io, time, fs, net';

// v0.67(#64):横幅版本单一事实来源 = package.json(读 src/ 上一级;曾硬编码漂移 v0.8.0→v0.63.0 两版)。
// 不 import bin/ming.js——动态导入会造 src→bin 环,故直接读清单文件。
const REPL_VERSION = JSON.parse(
  nodeFs.readFileSync(nodePath.join(nodePath.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')
).version;

function bracketBalance(text) {
  let depth = 0;
  let inStr = false;
  let inLineComment = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inLineComment) { if (ch === '\n') inLineComment = false; continue; }
    if (inStr) {
      if (ch === '\\') { i++; continue; }
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') { inLineComment = true; continue; }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{' || ch === '(' || ch === '[') depth++;
    if (ch === '}' || ch === ')' || ch === ']') depth--;
  }
  return depth;
}

export function startRepl() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: 'ming> ' });
  let decls = '';
  let counter = 0;
  let pending = '';

  // 横幅版本经 REPL_VERSION 从 package.json 读取(单一事实来源;曾硬编码漂移两版)
  process.stdout.write(`Ming v${REPL_VERSION} REPL — 输入表达式或声明;:help 帮助,:quit 退出\n`);
  rl.prompt();

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (pending === '' && trimmed === '') { rl.prompt(); return; }
    if (pending === '' && (trimmed === ':quit' || trimmed === ':exit' || trimmed === ':q')) {
      rl.close();
      return;
    }
    if (pending === '' && (trimmed === ':clear' || trimmed === ':reset')) {
      decls = '';
      counter = 0;
      process.stdout.write('(会话已清空)\n');
      rl.prompt();
      return;
    }
    if (pending === '' && trimmed === ':help') {
      process.stdout.write('输入 Ming 表达式(回显 = repr)或顶层声明(持久保留)。\n:clear 重置会话;:quit 退出。多行输入:括号未平衡时自动继续(提示 ....> )。\n');
      rl.prompt();
      return;
    }

    pending += (pending ? '\n' : '') + line;
    if (bracketBalance(pending) > 0) {
      rl.setPrompt('....> ');
      rl.prompt();
      return;
    }

    const input0 = pending;
    pending = '';
    rl.setPrompt('ming> ');
    counter++;

    const isDecl = /^(pub\s+)?(fn|struct|enum|trait|impl|use|const)\b/.test(input0);
    // let 输入自动补分号(表达式不补——块尾值即回显内容)
    const input = (!isDecl && /^let\b/.test(input0) && !input0.endsWith(';') && !input0.endsWith('}')) ? input0 + ';' : input0;
    const fnName = '__repl_' + counter;
    // v1.20.0(async v1,T5-B1 F5):REPL 不支持 async —— 表达式被包进
    // `fn __repl_N() with io, time, fs, net`(上方 ALL_EFFECTS),包装函数**没有 async 效果位**,
    // 故 `await` 必然在效果门禁/名字解析处失败;且 `async fn` 不匹配 isDecl 白名单
    // (^(pub\s+)?(fn|struct|…)),会被当表达式包进包装函数而**不持久化**。
    // 该形态的真实失败消息(M3001/M3029)会让人误判为缺陷,故加**具名提示**指向语言面边界;
    // 不改 REPL 架构(ADR-029 §8「不做什么」的边界,REPL 不在 v1 async 支持面内)。
    const probe = input0.replace(/"(?:\\.|[^"\\\n])*"/g, '""'); // 跳过字符串字面量,避免误报
    if (/(^|[^A-Za-z0-9_])await([^A-Za-z0-9_]|$)/.test(probe) || /^(pub\s+)?async\s+fn\b/.test(probe)) {
      process.stderr.write('提示: v1 REPL 不支持 await / async fn(REPL 包装函数没有 async 效果位;async 语言面见 ADR-029 §4,REPL 边界见 §8)\n');
    }
    const src = isDecl
      ? decls + (decls ? '\n' : '') + input + '\n'
      : decls + (decls ? '\n' : '') + `fn ${fnName}() with ${ALL_EFFECTS} {\n${input}\n}\n`;

    try {
      const checker = new Checker('<repl>.ming', () => src);
      const result = checker.run();
      cacheSourceLines('<repl>.ming', src);
      const errors = result.diags.filter(d => d.severity === 'error');
      if (errors.length) {
        for (const d of errors) process.stderr.write(formatDiag(d, process.stderr.isTTY) + '\n');
        counter--; // 回滚:失败的输入不进入会话
        rl.prompt();
        return;
      }
      if (isDecl) {
        decls = src;
        rl.prompt();
        return;
      }
      // 求值表达式
      const entry = result.entry.items.get(fnName);
      const interp = new VMInterp(result, { capture: false, maxSteps: 50_000_000 });
      // v1.26.0(ADR-033 §7.1 落点⑥):基类 callUser 已是**生成器** —— REPL 的求值行是普通函数,
      // 拿 generator 当值会让 `v.t` 变 undefined ⇒ **静默不打印结果**(比崩更坏)。故驱动到完成:
      // REPL 不装 hostPorts → 挂起不可达,driveTreeGen 只会正常返回;真挂起 = M4024 具名抛出。
      const v = driveTreeGen(interp, interp.callUser(result.entry, entry, null, [], null));
      decls = src;
      if (v && v.t !== 'unit') process.stdout.write('= ' + (v.t === 'str' ? debugRepr(v.v) : debugValue(v)) + '\n');
      // v0.67(#60,plan §4.6.7 方案 a):let 被包进临时函数执行,不入持久声明集(isDecl 白名单无 let)——
      // 绑定仅当前输入生效。曾静默成功,下一行引用报 M3001(hint 建议到 "Ok")令人困惑;成功后回显口径提示。
      if (/^let\b/.test(input0)) {
        const m = input0.replace(/^let\s+/, '').match(/^(?:mut\s+)?([A-Za-z_][A-Za-z0-9_]*)/);
        const who = m ? `绑定 ${m[1]} ` : 'let 绑定';
        process.stdout.write(`${who}仅当前输入生效(REPL let 不跨输入;用 fn/const 定义持久项)\n`);
      }
    } catch (e) {
      if (e instanceof Panic) process.stderr.write(`panic ${e.code}: ${e.message}\n`);
      else process.stderr.write('内部错误: ' + (e?.message ?? e) + '\n');
      counter--; // 回滚
    }
    rl.prompt();
  });

  rl.on('close', () => {
    process.stdout.write('再见\n');
    process.exit(0);
  });
}

function debugRepr(s) {
  return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"';
}

function debugValue(v) {
  // 复用 interp 的 debugStr(经 builtin debug 语义)
  return debugStr(v);
}
