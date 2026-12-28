// lexer.js — Ming 词法分析器。
// 设计要点:显式分隔(`;` 与 `{}` 必需)、字符串插值 `\{expr}`、嵌套块注释、
// 数字字面量带宽度后缀(i64/u8/f32...)、`..` 与浮点数消歧。

import { err, MingError } from './diag.js';

export const KEYWORDS = new Set([
  'let', 'mut', 'fn', 'return', 'if', 'else', 'while', 'for', 'in', 'loop',
  'break', 'continue', 'match', 'use', 'pub', 'struct', 'enum', 'test',
  'true', 'false', 'as', 'const', 'with', 'trait', 'impl', 'self', 'extern',
  'requires', 'ensures', 'invariant', 'unsafe', // v0.54:unsafe 从保留字升为关键字(块语句)
  // v1.20.0(plan §16.3,ADR-027 §7.2):async / await 从保留字升为硬关键字——
  // 取证(2026-12-09):全语料 `.ming` 命中 3 处且全在注释里(examples/browser_auto.ming:16,20、
  // examples/browser_auto_batch.ming:41),作为标识符零占用(此前在 RESERVED 中本就是
  // M1006 错误,升关键字不新增任何"原本合法"程序的破坏面)。硬关键字依据:async 的后随
  // fn 形态与 with async 效果名两处都要靠 token 种类(而非上下文回看)判定,上下文关键字
  // 只会把同一判定拆成两份。
  'async', 'await',
]);

// v1.21(plan §17.2/§17.3,ADR-030 宿主 Future 桥):`host` **故意不进 KEYWORDS**——它是
// 上下文形态,不是硬关键字。取证(2026-12-09,`git grep -nE "\bhost\b" -- "*.ming"`):
// 19 行命中,其中 tools/xnsni.ming 与 tools/xnopen.ming 把 `host` 用作局部变量名
//(`let mut host = hostport;` / `host = hp.get(0).unwrap_or("")`),升硬关键字会把这两个
// 工具从"check 零诊断"变成语法错误(45 文件 check 逐字门禁直接破)。故:
//   · 声明形态 `host fn` —— parser 侧回看(parser.atHostFnStart:仅「id 'host' + kw 'fn'」
//     才按声明前缀解释,见 parseHostFn);
//   · 效果名 `with host` —— 效果位本来就收 id token(parser.parseFn 的 expectId('效果名'),
//     只有 unsafe/async 是关键字特例),`host` 作为 id 直接进效果名,零额外解析。
// 对照:async/await 语料零占用,故 v1.20 直接升硬关键字。

// 保留字:v0.2 不使用,但禁止作为标识符,避免 AI 生成与未来版本冲突的代码。
export const RESERVED = new Set([
  'super', 'static', 'where',
  // v1.20.0:async / await 已升为硬关键字(见 KEYWORDS),从保留字表移除。
  'yield', 'defer', 'null', 'nil', 'var', 'class', 'interface',
  'try', 'catch', 'throw', 'switch', 'case', 'default', 'do', 'type', 'new',
  'macro', 'then', 'elif', 'foreach',
]);

export const INT_SUFFIXES = new Set(['i8', 'i16', 'i32', 'i64', 'u8', 'u16', 'u32', 'u64', 'f32', 'f64']);

// 按 token 种类:'id' 'kw' 'int' 'float' 'str' 'op' 'eof'
// str token 的 parts: [{lit: "..."} | {tokens: [Token]}](插值表达式)
export class Token {
  constructor(kind, val, span, extra = null) {
    this.kind = kind; this.val = val; this.span = span; this.extra = extra;
  }
}

const OPS2 = ['->', '=>', '==', '!=', '<=', '>=', '&&', '||', '<<', '>>',
  '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '..'];
const OPS1 = '+-*/%<>=!&|^?:;,(){}[].';

// P4-2(内存切片):运算符按首字符/次字符查表匹配——取代每 token 的 slice+includes
// (旧实现还保留一个从未使用的三字符 slice 死分配)。表值即规范两字符 op 字符串常量,
// 命中时直接复用,只有未命中两字符时单字符 `ch` 原样入 token;输入字符分类结果逐字节不变。
// 表构建放进函数体惰性执行一次(首次 Lexer 构造):模块顶层代码不计入行覆盖口径,
// 放进函数体让常规 lex 路径覆盖这些行;缓存挂函数对象单例只构建一次,不按 Lexer 重复分配。
function initOpsTables() {
  if (initOpsTables.byFirst) return;
  const byFirst = new Map();
  for (const op of OPS2) {
    let bySecond = byFirst.get(op[0]);
    if (!bySecond) { bySecond = new Map(); byFirst.set(op[0], bySecond); }
    bySecond.set(op[1], op);
  }
  initOpsTables.byFirst = byFirst;
  initOpsTables.ops1 = new Set(OPS1);
}

// P4-2(内存切片):无后缀 int/float 字面量共享冻结的默认 extra 对象(只读)。
// 全仓读取点(parser.signed/bits/suffix、fmt、checker IntLit 范围检查)只读不写;显式
// 后缀仍各建独立对象(不共享)。冻结把"共享对象被未来代码原地改写"变成显式失败。
export const DEFAULT_INT_EXTRA = Object.freeze({ bits: 64, signed: true, suffix: null }), DEFAULT_FLOAT_EXTRA = Object.freeze({ bits: 64, suffix: null });

// v0.75(plan §4.10 残留裸栈崩溃面清零):插值嵌套递归深度上限——裸栈 RangeError →
// 稳定 M4005[stack-overflow] 诊断("栈溢出"语义本名,复用零新增码;先例 = v0.73 parser
// exprDepth 复用 M2001 的变体模式)。递归链:scanString → lexInterpExpr → lexToken →
// scanString → …,每层插值嵌套约 3 帧。scanString 里既有的局部 depth 计数只管单个插值
// 表达式内部的 {}/{} 配对,与跨层递归无关——本守卫另用实例字段计数嵌套层数。
// 阈值依据(2026-11-16 本机实测,Node v24/win32-x64,直连 parse API 最浅入口二分):
// 插值嵌套最低崩点 1762(1761 存活)。950 层 ≈ 崩点的 54%,留跨机余量(V8 帧大小随版本
// 浮动 ±30% 量级)。合法程序受 parser 侧 exprDepth=120 约束(嵌套插值经跨实例传递),
// 远低于阈值——正常程序绝不触发(§78 v78.6 锁定)。
const INTERP_DEPTH_LIMIT = 950;

function isIdentStart(ch) { return /[A-Za-z_]/.test(ch); }
function isIdentChar(ch) { return /[A-Za-z0-9_]/.test(ch); }
function isDigit(ch) { return ch >= '0' && ch <= '9'; }

export class Lexer {
  constructor(file, src) {
    initOpsTables();
    this.file = file; this.src = src;
    this.i = 0; this.line = 1; this.col = 1;
    this.tokens = [];
    this.comments = []; // {span, text, doc}
    this.interpDepth = 0; // v0.75:插值嵌套递归层数(scanString 进入插值表达式前计数)
    // P4-2:每次 lex 调用独立的字符串驻留表(重复标识符/整数字面量复用同一 string 值;
    // 按 Lexer 实例隔离 → 无跨调用状态增长/确定性问题;值相等语义不变)。
    this.identCache = new Map();
    this.intStrCache = new Map();
  }

  peek(o = 0) { return this.src[this.i + o] ?? ''; }
  mark() { return { i: this.i, line: this.line, col: this.col }; }
  resetTo(m) { this.i = m.i; this.line = m.line; this.col = m.col; }

  adv() {
    const ch = this.src[this.i];
    this.i++;
    if (ch === '\n') { this.line++; this.col = 1; } else { this.col++; }
    return ch;
  }

  spanFrom(m) {
    return { file: this.file, line: m.line, col: m.col, endLine: this.line, endCol: this.col };
  }

  internInt(s) {
    const cached = this.intStrCache.get(s);
    if (cached !== undefined) return cached;
    this.intStrCache.set(s, s);
    return s;
  }

  error(code, msg, m) { throw new MingError([err(code, msg, this.spanFrom(m ?? this.mark()))]); }

  skipWsAndComments() {
    for (;;) {
      const ch = this.peek();
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') { this.adv(); continue; }
      if (ch === '/' && this.peek(1) === '/') {
        const m = this.mark();
        let doc = false;
        this.adv(); this.adv();
        if (this.peek() === '/') { doc = true; this.adv(); }
        let text = '';
        while (this.i < this.src.length && this.peek() !== '\n') text += this.adv();
        // 去掉尾部 \r
        text = text.replace(/\r$/, '');
        this.comments.push({ span: this.spanFrom(m), text, doc });
        continue;
      }
      if (ch === '/' && this.peek(1) === '*') {
        const m = this.mark();
        this.adv(); this.adv();
        let depth = 1;
        while (depth > 0) {
          if (this.i >= this.src.length) this.error('M1005', '块注释未闭合', m);
          if (this.peek() === '/' && this.peek(1) === '*') { this.adv(); this.adv(); depth++; continue; }
          if (this.peek() === '*' && this.peek(1) === '/') { this.adv(); this.adv(); depth--; continue; }
          this.adv();
        }
        continue;
      }
      break;
    }
  }

  run() {
    for (;;) {
      this.skipWsAndComments();
      if (this.i >= this.src.length) { this.tokens.push(new Token('eof', '', this.spanFrom(this.mark()))); break; }
      this.lexToken();
    }
    return this;
  }

  lexToken() {
    const m = this.mark();
    const ch = this.peek();

    if (ch === 'r' && this.peek(1) === '"') {
      // 原始字符串 r"...":无转义、无插值(正则 pattern 用;v0.26)
      this.adv();
      this.lexString(m, true);
      const tok = this.tokens[this.tokens.length - 1];
      tok.raw = true;
      return;
    }
    if (isIdentStart(ch)) { this.lexIdent(m); return; }
    if (isDigit(ch)) { this.lexNumber(m); return; }
    if (ch === '"') { this.lexString(m, false); return; }

    // 运算符:首字符分派 → 次字符查两字符表 → 否则单字符(P4-2:无投递切片分配)
    const bySecond = initOpsTables.byFirst.get(ch);
    if (bySecond) {
      const op2 = bySecond.get(this.peek(1));
      if (op2 !== undefined) { this.adv(); this.adv(); this.tokens.push(new Token('op', op2, this.spanFrom(m))); return; }
    }
    if (initOpsTables.ops1.has(ch)) { this.adv(); this.tokens.push(new Token('op', ch, this.spanFrom(m))); return; }

    this.error('M1001', `无法识别的字符 ${JSON.stringify(ch)}`, m);
  }

  lexIdent(m) {
    let name = '';
    while (isIdentChar(this.peek())) name += this.adv();
    if (KEYWORDS.has(name)) { this.tokens.push(new Token('kw', name, this.spanFrom(m))); return; }
    if (RESERVED.has(name)) {
      this.error('M1006', `"${name}" 是 Ming 的保留字(v0.1 未使用,为未来版本预留),不能作为标识符`, m);
    }
    const interned = this.identCache.get(name);
    if (interned !== undefined) name = interned;
    else this.identCache.set(name, name);
    this.tokens.push(new Token('id', name, this.spanFrom(m)));
  }

  lexNumber(m) {
    let text = '';
    let isFloat = false;
    if (this.peek() === '0' && 'xob'.includes(this.peek(1))) {
      const baseCh = this.peek(1);
      this.adv(); this.adv();
      const digits = baseCh === 'x' ? /[0-9a-fA-F_]/ : /[0-9_]/;
      let body = '';
      while (digits.test(this.peek()) && this.peek() !== '') body += this.adv();
      if (body.replace(/_/g, '') === '') this.error('M1003', `${baseCh} 进制数字缺少有效位`, m);
      text = '0' + baseCh + body;
    } else {
      while (isDigit(this.peek()) || this.peek() === '_') text += this.adv();
      // 浮点:. 后必须是数字,且不能是 `..`(区间运算符)
      if (this.peek() === '.' && isDigit(this.peek(1))) {
        isFloat = true;
        text += this.adv(); // '.'
        while (isDigit(this.peek()) || this.peek() === '_') text += this.adv();
        if (this.peek() === 'e' || this.peek() === 'E') {
          isFloat = true;
          text += this.adv();
          if (this.peek() === '+' || this.peek() === '-') text += this.adv();
          if (!isDigit(this.peek())) this.error('M1003', '指数缺少数字', m);
          while (isDigit(this.peek())) text += this.adv();
        }
      }
      if (!isFloat && (this.peek() === '.' && isIdentStart(this.peek(1) || ''))) {
        // `1.foo` 之类:数字后面的点不是合法组成
        this.error('M1003', `数字字面量 "${text}" 后紧跟 ".":浮点数小数点后必须有数字;若是方法调用请先加括号`, m);
      }
    }
    // 宽度后缀
    let suffix = null;
    const sm = this.mark();
    let suf = '';
    while (isIdentChar(this.peek())) suf += this.adv();
    if (suf !== '') {
      if (!INT_SUFFIXES.has(suf)) this.error('M1003', `未知的数字后缀 "${suf}"(可用:${[...INT_SUFFIXES].join(' ')})`, sm);
      suffix = suf;
    }
    // P4-2:仅当确有下划线时才做 replace 去下划线(常见无下划线字面量零替换分配)
    const clean = text.includes('_') ? text.replace(/_/g, '') : text;
    if (suffix && suffix[0] === 'f') {
      const v = Number(clean);
      if (!Number.isFinite(v) && !/e/i.test(clean)) this.error('M1003', `浮点字面量 "${text}" 无效`, m);
      this.tokens.push(new Token('float', v, this.spanFrom(m), { bits: suffix === 'f32' ? 32 : 64, suffix }));
    } else if (suffix) {
      const bits = Number(suffix.slice(1));
      this.tokens.push(new Token('int', this.internInt(clean), this.spanFrom(m), { bits, signed: suffix[0] === 'i', suffix }));
    } else if (isFloat) {
      this.tokens.push(new Token('float', Number(clean), this.spanFrom(m), DEFAULT_FLOAT_EXTRA));
    } else {
      this.tokens.push(new Token('int', this.internInt(clean), this.spanFrom(m), DEFAULT_INT_EXTRA));
    }
  }

  lexString(m, raw) {
    this.adv(); // 开头引号
    const parts = [];
    let buf = '';
    const flush = () => { if (buf !== '') { parts.push({ lit: buf }); buf = ''; } };

    for (;;) {
      if (this.i >= this.src.length) this.error('M1002', '字符串未闭合(缺少收尾的 ")', m);
      const ch = this.peek();
      if (ch === '"') { this.adv(); break; }
      if (ch === '\n' && !raw) this.error('M1002', '字符串中不能直接换行;用 \\n 或多段拼接', m);
      if (raw) { buf += this.adv(); continue; }
      if (ch === '\\') {
        this.adv();
        const e = this.peek();
        if (e === '{') { // 插值 \{expr}
          this.adv();
          flush();
          // v0.75:插值嵌套递归守卫——递归链 scanString → lexInterpExpr → lexToken →
          // scanString → …,嵌套层数超过 INTERP_DEPTH_LIMIT 时稳定诊断替代裸栈
          // RangeError。词法错误即抛 MingError(本类 error 既有语义,lex 中止,诊断唯一)
          // ——栈已回卷到浅层,安全;计数 try/finally 配对,抛出路径必然递减。
          if (this.interpDepth >= INTERP_DEPTH_LIMIT) {
            this.error('M4005', `插值嵌套过深(>${INTERP_DEPTH_LIMIT} 层);提示:拆分嵌套结构或引入中间绑定`, m);
          }
          this.interpDepth++;
          let toks;
          try {
            toks = this.lexInterpExpr();
          } finally {
            this.interpDepth--;
          }
          parts.push({ tokens: toks });
          continue;
        }
        this.adv();
        switch (e) {
          case 'n': buf += '\n'; break;
          case 't': buf += '\t'; break;
          case 'r': buf += '\r'; break;
          case '0': buf += '\0'; break;
          case '\\': buf += '\\'; break;
          case '"': buf += '"'; break;
          case 'u': {
            if (this.peek() !== '{') this.error('M1004', '\\u 后必须是 {码位},例如 \\u{1F600}', m);
            this.adv();
            let hex = '';
            while (this.peek() !== '}') {
              if (this.i >= this.src.length) this.error('M1004', '\\u{...} 未闭合', m);
              hex += this.adv();
            }
            this.adv();
            const cp = Number.parseInt(hex, 16);
            if (!hex || Number.isNaN(cp) || cp > 0x10FFFF) this.error('M1004', `无效的 Unicode 码位 "\\u{${hex}}"`, m);
            buf += String.fromCodePoint(cp);
            break;
          }
          default:
            this.error('M1004', `未知的转义 "\\${e}"(可用:\\n \\t \\r \\0 \\\\ \\" \\u{...} \\{插值})`, m);
        }
        continue;
      }
      buf += this.adv();
    }
    flush(); // 冲刷插值之后的尾部字面量
    // v0.56(A3):保存原始源文本(含引号;raw 字符串含 r 前缀),供 fmt 契约 else
    // 消息逐字回写(插值消息不会因解码失败而被丢弃)。
    const rawText = this.src.slice(m.i, this.i);
    if (parts.length === 0 || (parts.length === 1 && 'lit' in parts[0])) {
      this.tokens.push(new Token('str', parts.map(p => p.lit ?? '').join(''), this.spanFrom(m), { raw: rawText }));
    } else {
      this.tokens.push(new Token('str', null, this.spanFrom(m), { parts, raw: rawText }));
    }
  }

  // 已消费 `\{`,读取插值表达式直到配对的 `}`(深度计数;字符串/注释内的括号由正常 token 流处理)
  lexInterpExpr() {
    const toks = [];
    let depth = 0;
    for (;;) {
      this.skipWsAndComments();
      if (this.i >= this.src.length) this.error('M1002', '插值表达式 \\{...} 未闭合', this.mark());
      const ch = this.peek();
      if (depth === 0 && ch === '}') { this.adv(); toks.push(new Token('eof', '', this.spanFrom(this.mark()))); return toks; }
      this.lexToken();
      const t = this.tokens.pop();
      if (t.kind === 'op') {
        if (t.val === '{') depth++;
        else if (t.val === '}') depth--;
      }
      toks.push(t);
    }
  }
}

export function lex(file, src) {
  return new Lexer(file, src).run();
}
