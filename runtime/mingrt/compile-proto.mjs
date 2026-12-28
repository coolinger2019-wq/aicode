#!/usr/bin/env node
// compile-proto.mjs — experimental Ming-subset → `ming-native-artifact/1` compiler (Phase B M1).
//
// Zero third-party dependencies. Reuses the repository's own parser/checker
// (`src/parser.js` via `src/checker.js`, read-only imports) so syntax, types and
// diagnostics never diverge from the reference toolchain. The tree-walk below
// is a strict fail-closed whitelist: any AST node / effect / type outside the
// documented M1 subset is rejected with a named `mingrt-unsupported:` error that
// carries the source span (file:line:col). There is no silent fallback.
//
// Usage: node runtime/mingrt/compile-proto.mjs <input.ming> [-o <output.mingc>]
// Deterministic: same input path + source → byte-identical artifact.

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Checker } from '../../src/checker.js';
import { formatDiag, cacheSourceLines } from '../../src/diag.js';

const ART_MAGIC = 'MNGA';
const ART_MAJOR = 1;
const ART_MINOR = 0;
const HDR_SIZE = 52;
const REC_SIZE = 20;
const FN_REC_SIZE = 24;

const MAX_FUNCS = 1024;
const MAX_LOCALS = 256;
const MAX_ARITY = 64;
const MAX_STRINGS = 1000000;

const OP = {
  PUSH_I64: 1, PUSH_BOOL: 2, PUSH_STR: 3, PUSH_UNIT: 4, POP: 5,
  GET_LOCAL: 10, SET_LOCAL: 11,
  ADD: 20, SUB: 21, MUL: 22, DIV: 23, MOD: 24, NEG: 25, NOT: 26,
  EQ: 27, NE: 28, LT: 29, LE: 30, GT: 31, GE: 32,
  JMP: 40, JMP_IF_FALSE: 41,
  CALL: 50, PRINT: 51, STR: 52, RETURN: 53,
};

const I64_MIN = -(1n << 63n);
const I64_MAX = (1n << 63n) - 1n;
const TYPES = new Set(['i64', 'bool', 'str']);
const ASSIGN_BIN = { '+=': 'ADD', '-=': 'SUB', '*=': 'MUL', '/=': 'DIV', '%=': 'MOD' };
const BIN_OP = {
  '+': 'ADD', '-': 'SUB', '*': 'MUL', '/': 'DIV', '%': 'MOD',
  '==': 'EQ', '!=': 'NE', '<': 'LT', '<=': 'LE', '>': 'GT', '>=': 'GE',
};

class Unsupported extends Error {
  constructor(message, span) {
    const f = span?.file ?? '<unknown>';
    const l = span?.line ?? 0;
    const c = span?.col ?? 0;
    super(`mingrt-unsupported: ${message} (at ${f}:${l}:${c})`);
    this.span = span;
  }
}

function spanOf(n, fallback) {
  return n?.span ?? fallback ?? { file: '<unknown>', line: 0, col: 0 };
}

function lineCol(n, fallback) {
  const s = spanOf(n, fallback);
  return { line: s.line ?? 0, col: s.col ?? 0 };
}

function fnv1a32(buf, start) {
  let h = 0x811c9dc5;
  for (let i = start; i < buf.length; i++) {
    h ^= buf[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

class ProtoCompiler {
  constructor(program, inputPath) {
    this.program = program;
    this.inputPath = inputPath;
    this.code = [];
    this.strings = [];
    this.stringIndex = new Map();
    this.fnNames = [];
    this.fnIndex = new Map();
    this.fns = [];
    this.scopes = [];
    this.loopStack = [];
    this.nextSlot = 0;
    this.curFn = null;
  }

  unsupported(msg, node) {
    throw new Unsupported(msg, spanOf(node));
  }

  intern(str) {
    if (this.stringIndex.has(str)) return this.stringIndex.get(str);
    const idx = this.strings.length;
    if (idx >= MAX_STRINGS) throw new Unsupported('too many string constants (prototype limit 1000000)', { file: this.inputPath, line: 1, col: 1 });
    this.strings.push(str);
    this.stringIndex.set(str, idx);
    return idx;
  }

  emit(op, node, operand = 0n) {
    const { line, col } = lineCol(node, this.curFn?.decl);
    this.code.push({ op, line, col, operand: BigInt(operand) });
    return this.code.length - 1;
  }

  patch(idx, target) {
    this.code[idx].operand = BigInt(target);
  }

  // ---- type/effect validation helpers ----
  checkType(typeAst, what, node) {
    if (!typeAst) this.unsupported(`${what} requires an explicit type annotation`, node);
    if (typeAst.nt !== 'TName' || (typeAst.args && typeAst.args.length > 0)) {
      this.unsupported(`${what} type is not supported in M1 (only i64/bool/str)`, typeAst);
    }
    if (!TYPES.has(typeAst.name)) {
      this.unsupported(`${what} type "${typeAst.name}" is not supported in M1 (only i64/bool/str)`, typeAst);
    }
    return typeAst.name;
  }

  validateFnDecl(decl) {
    if (decl.name === 'print' || decl.name === 'str') {
      this.unsupported(`redefining builtin "${decl.name}" is not supported in M1`, decl);
    }
    if (decl.pub === true) this.unsupported('pub functions are not supported in M1', decl);
    if (decl.async === true) this.unsupported('async fn is not supported in M1', decl);
    if (decl.local === true) this.unsupported('local fn is not supported in M1', decl);
    if ((decl.tparams && decl.tparams.length) || (decl.bounds && decl.bounds.length)) {
      this.unsupported('generic functions are not supported in M1', decl);
    }
    if (decl.requires) this.unsupported('requires contract clause is not supported in M1', decl.requires);
    if (decl.ensures) this.unsupported('ensures contract clause is not supported in M1', decl.ensures);
    for (const eff of decl.effects ?? []) {
      const nm = eff?.name ?? String(eff);
      if (nm !== 'io') this.unsupported(`effect "${nm}" is not supported in M1 (only io)`, eff);
    }
    if (decl.params.length > MAX_ARITY) this.unsupported(`too many parameters (prototype limit ${MAX_ARITY})`, decl);
    for (const p of decl.params) {
      if (p.type) this.checkType(p.type, `parameter "${p.name}"`, p);
      else this.unsupported(`parameter "${p.name}" requires an explicit i64/bool/str type`, p);
    }
    if (decl.ret) {
      this.checkType(decl.ret, `return type of "${decl.name}"`, decl.ret);
      if (decl.name === 'main' && decl.ret.name !== 'i64') {
        this.unsupported(`main return type "${decl.ret.name}" is not supported in M1 (omit or i64)`, decl.ret);
      }
    }
    if (decl.name === 'main' && decl.params.length > 0) {
      this.unsupported('main parameters (args) are not supported in M1', decl);
    }
  }

  // ---- scopes ----
  pushScope() { this.scopes.push(new Map()); }
  popScope() { this.scopes.pop(); }
  declare(name, span) {
    if (this.nextSlot >= MAX_LOCALS) {
      throw new Unsupported(`too many local variables in function (prototype limit ${MAX_LOCALS})`, span);
    }
    const slot = this.nextSlot++;
    this.scopes[this.scopes.length - 1].set(name, slot);
    return slot;
  }
  allocHidden(span) {
    if (this.nextSlot >= MAX_LOCALS) {
      throw new Unsupported(`too many local variables in function (prototype limit ${MAX_LOCALS})`, span);
    }
    return this.nextSlot++;
  }
  lookup(name, node) {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const s = this.scopes[i];
      if (s.has(name)) return s.get(name);
    }
    this.unsupported(`unresolved value "${name}" in M1 subset`, node);
  }

  // ---- program ----
  compile() {
    for (const item of this.program.items) {
      if (item.nt !== 'FnDecl') {
        this.unsupported(`program item ${item.nt} is not supported in M1 (functions only)`, item);
      }
      this.validateFnDecl(item);
      if (this.fnIndex.has(item.name)) this.unsupported(`duplicate function "${item.name}"`, item);
      this.fnIndex.set(item.name, this.fnNames.length);
      this.fnNames.push(item.name);
    }
    if (!this.fnIndex.has('main')) this.unsupported('missing main function', this.program);
    if (this.fnNames.length > MAX_FUNCS) this.unsupported(`too many functions (prototype limit ${MAX_FUNCS})`, this.program);

    // intern function names deterministically in source order
    const nameIdxs = this.fnNames.map((n) => this.intern(n));
    this.fns = new Array(this.fnNames.length);

    for (let fi = 0; fi < this.program.items.length; fi++) {
      this.compileFn(fi, this.program.items[fi], nameIdxs[fi]);
    }
    return this.encode();
  }

  compileFn(fi, decl, nameIdx) {
    const entry = this.code.length;
    this.curFn = { decl, name: decl.name, ret: decl.ret ? decl.ret.name : 'unit' };
    this.scopes = [];
    this.loopStack = [];
    this.nextSlot = 0;
    this.pushScope();
    // params occupy local slots 0..arity-1 in declaration order
    for (const p of decl.params) this.declare(p.name, p);
    this.compileBlockValue(decl.body);
    this.emit(OP.RETURN, decl.body);
    this.popScope();
    const end = this.code.length;
    const nlocals = this.nextSlot;
    if (nlocals > MAX_LOCALS) this.unsupported(`too many local variables in function (prototype limit ${MAX_LOCALS})`, decl);
    this.fns[fi] = {
      nameIdx,
      arity: decl.params.length,
      nlocals,
      entry,
      end,
    };
    this.curFn = null;
  }

  // Compiles a block, leaving exactly one value on the operand stack (its tail
  // expression value, or unit when there is no tail).
  compileBlockValue(block) {
    if (!block || block.nt !== 'Block') this.unsupported('expected block', block);
    this.pushScope();
    for (const st of block.stmts ?? []) this.compileStmt(st);
    if (block.tail) this.compileExpr(block.tail);
    else this.emit(OP.PUSH_UNIT, block);
    this.popScope();
  }

  compileLoopBody(block) {
    this.compileBlockValue(block);
    this.emit(OP.POP, block);
  }

  compileStmt(st) {
    switch (st.nt) {
      case 'Let': {
        if (st.type) this.checkType(st.type, 'let binding', st.type);
        if (!st.pat || (st.pat.nt !== 'PIdent' && st.pat.nt !== 'PWild')) {
          this.unsupported(`let pattern ${st.pat?.nt ?? '?'} is not supported in M1 (identifier or _ only)`, st);
        }
        if (st.pat.nt === 'PWild') {
          this.compileExpr(st.init);
          this.emit(OP.POP, st);
        } else {
          this.compileExpr(st.init);
          const slot = this.declare(st.pat.name, st.pat);
          this.emit(OP.SET_LOCAL, st, slot);
        }
        return;
      }
      case 'Assign': {
        if (!st.target || st.target.nt !== 'Ident') {
          this.unsupported('assignment target must be a plain local variable in M1', st);
        }
        const slot = this.lookup(st.target.name, st.target);
        if (st.op === '=') {
          this.compileExpr(st.value);
          this.emit(OP.SET_LOCAL, st, slot);
        } else if (Object.prototype.hasOwnProperty.call(ASSIGN_BIN, st.op)) {
          // Ming compound assignment reports binary-op panics at the target ident span.
          this.emit(OP.GET_LOCAL, st.target, slot);
          this.compileExpr(st.value);
          this.emit(OP[ASSIGN_BIN[st.op]], st.target);
          this.emit(OP.SET_LOCAL, st, slot);
        } else {
          this.unsupported(`assignment operator "${st.op}" is not supported in M1`, st);
        }
        return;
      }
      case 'ExprStmt': {
        this.compileExpr(st.expr);
        this.emit(OP.POP, st);
        return;
      }
      case 'Return': {
        if (st.value) this.compileExpr(st.value);
        else this.emit(OP.PUSH_UNIT, st);
        this.emit(OP.RETURN, st);
        return;
      }
      case 'While': {
        const start = this.code.length;
        const ctx = { breaks: [], continues: [], continueTarget: start };
        this.compileExpr(st.cond);
        const jf = this.emit(OP.JMP_IF_FALSE, st, 0);
        this.loopStack.push(ctx);
        this.compileLoopBody(st.body);
        this.loopStack.pop();
        for (const c of ctx.continues) this.patch(c, start);
        this.emit(OP.JMP, st, start);
        const end = this.code.length;
        this.patch(jf, end);
        for (const b of ctx.breaks) this.patch(b, end);
        return;
      }
      case 'For': {
        if (!st.iter || st.iter.nt !== 'Range') {
          this.unsupported(`for-loop iterator ${st.iter?.nt ?? '?'} is not supported in M1 (range lo..hi only)`, st);
        }
        if (!st.pat || (st.pat.nt !== 'PIdent' && st.pat.nt !== 'PWild')) {
          this.unsupported(`for-loop pattern ${st.pat?.nt ?? '?'} is not supported in M1 (identifier or _ only)`, st);
        }
        // Evaluate lo/hi in the ENCLOSING scope, left-to-right, once each,
        // before binding the loop variable (matches src/interp.js: eval iter
        // in env, then bind loop var per iteration). This matters when the
        // loop variable shadows an outer variable used in lo/hi.
        this.compileExpr(st.iter.lo);
        const loSlot = this.allocHidden(st.iter.lo);
        this.emit(OP.SET_LOCAL, st.iter.lo, loSlot);
        this.compileExpr(st.iter.hi);
        const hiSlot = this.allocHidden(st.iter.hi);
        this.emit(OP.SET_LOCAL, st.iter.hi, hiSlot);
        this.pushScope();
        const varSlot = (st.pat.nt === 'PIdent') ? this.declare(st.pat.name, st.pat) : this.allocHidden(st.pat);
        this.emit(OP.GET_LOCAL, st.iter, loSlot);
        this.emit(OP.SET_LOCAL, st.iter, varSlot);
        const start = this.code.length;
        this.emit(OP.GET_LOCAL, st.iter, varSlot);
        this.emit(OP.GET_LOCAL, st.iter, hiSlot);
        this.emit(OP.LT, st.iter);
        const jf = this.emit(OP.JMP_IF_FALSE, st, 0);
        const ctx = { breaks: [], continues: [], continueTarget: 0 };
        this.loopStack.push(ctx);
        this.compileLoopBody(st.body);
        this.loopStack.pop();
        const cont = this.code.length;
        ctx.continueTarget = cont;
        for (const c of ctx.continues) this.patch(c, cont);
        this.emit(OP.GET_LOCAL, st.iter, varSlot);
        this.emit(OP.PUSH_I64, st.iter, 1n);
        this.emit(OP.ADD, st.iter);
        this.emit(OP.SET_LOCAL, st.iter, varSlot);
        this.emit(OP.JMP, st, start);
        const end = this.code.length;
        this.patch(jf, end);
        for (const b of ctx.breaks) this.patch(b, end);
        this.popScope();
        return;
      }
      case 'Break': {
        const ctx = this.loopStack[this.loopStack.length - 1];
        if (!ctx) this.unsupported('break outside loop (should have been rejected by checker)', st);
        ctx.breaks.push(this.emit(OP.JMP, st, 0));
        return;
      }
      case 'Continue': {
        const ctx = this.loopStack[this.loopStack.length - 1];
        if (!ctx) this.unsupported('continue outside loop (should have been rejected by checker)', st);
        ctx.continues.push(this.emit(OP.JMP, st, 0));
        return;
      }
      default:
        this.unsupported(`statement ${st.nt} is not supported in M1`, st);
    }
  }

  compileExpr(e) {
    switch (e.nt) {
      case 'IntLit': {
        if (e.bits !== 64 || e.signed !== true) {
          this.unsupported(`integer literal type i${e.bits ?? '?'}${e.signed === false ? 'u' : ''} is not supported in M1 (i64 only)`, e);
        }
        if (e.v < I64_MIN || e.v > I64_MAX) {
          this.unsupported(`integer literal ${e.v} is outside i64 range`, e);
        }
        this.emit(OP.PUSH_I64, e, e.v);
        return;
      }
      case 'BoolLit':
        this.emit(OP.PUSH_BOOL, e, e.v ? 1n : 0n);
        return;
      case 'StrLit': {
        const parts = e.parts ?? [];
        if (parts.length === 1 && Object.prototype.hasOwnProperty.call(parts[0], 'lit')) {
          this.emit(OP.PUSH_STR, e, this.intern(parts[0].lit));
          return;
        }
        // interpolation: build "" + part... using str() display conversion
        this.emit(OP.PUSH_STR, e, this.intern(''));
        for (const part of parts) {
          if (Object.prototype.hasOwnProperty.call(part, 'lit')) {
            if (part.lit === '') continue;
            this.emit(OP.PUSH_STR, e, this.intern(part.lit));
            this.emit(OP.ADD, e);
          } else {
            this.compileExpr(part.expr);
            this.emit(OP.STR, part.expr);
            this.emit(OP.ADD, e);
          }
        }
        return;
      }
      case 'Ident': {
        const slot = this.lookup(e.name, e);
        this.emit(OP.GET_LOCAL, e, slot);
        return;
      }
      case 'Unary': {
        if (e.op === '-') {
          if (e.expr.nt === 'IntLit') {
            const lit = e.expr;
            if (lit.bits !== 64 || lit.signed !== true) {
              this.unsupported(`integer literal type is not supported in M1 (i64 only)`, e);
            }
            if (lit.v > (1n << 63n)) this.unsupported(`integer literal -${lit.v} is outside i64 range`, e);
            this.emit(OP.PUSH_I64, e, -lit.v);
            return;
          }
          this.compileExpr(e.expr);
          this.emit(OP.NEG, e);
          return;
        }
        if (e.op === '!') {
          this.compileExpr(e.expr);
          this.emit(OP.NOT, e);
          return;
        }
        this.unsupported(`unary operator "${e.op}" is not supported in M1`, e);
        return;
      }
      case 'Binary': {
        if (e.op === '&&' || e.op === '||') {
          if (e.op === '&&') {
            this.compileExpr(e.l);
            const jf = this.emit(OP.JMP_IF_FALSE, e, 0);
            this.compileExpr(e.r);
            const jend = this.emit(OP.JMP, e, 0);
            this.patch(jf, this.code.length);
            this.emit(OP.PUSH_BOOL, e, 0n);
            this.patch(jend, this.code.length);
          } else {
            this.compileExpr(e.l);
            const jf = this.emit(OP.JMP_IF_FALSE, e, 0);
            this.emit(OP.PUSH_BOOL, e, 1n);
            const jend = this.emit(OP.JMP, e, 0);
            this.patch(jf, this.code.length);
            this.compileExpr(e.r);
            this.patch(jend, this.code.length);
          }
          return;
        }
        const opName = BIN_OP[e.op];
        if (!opName) this.unsupported(`binary operator "${e.op}" is not supported in M1`, e);
        this.compileExpr(e.l);
        this.compileExpr(e.r);
        this.emit(OP[opName], e);
        return;
      }
      case 'Call': {
        if (!e.callee || e.callee.nt !== 'Ident') {
          this.unsupported('only direct calls to named functions/builtins are supported in M1', e);
        }
        const name = e.callee.name;
        const args = e.args ?? [];
        if (name === 'print' || name === 'str') {
          if (args.length !== 1) this.unsupported(`${name}() expects exactly 1 argument in M1`, e);
          this.compileExpr(args[0]);
          this.emit(name === 'print' ? OP.PRINT : OP.STR, e);
          return;
        }
        const fi = this.fnIndex.get(name);
        if (fi === undefined) this.unsupported(`call to unknown/unsupported callee "${name}"`, e);
        const calleeDecl = this.program.items[fi];
        if (args.length !== calleeDecl.params.length) {
          this.unsupported(`call to "${name}" has ${args.length} args, expected ${calleeDecl.params.length}`, e);
        }
        for (const a of args) this.compileExpr(a);
        this.emit(OP.CALL, e, BigInt(fi));
        return;
      }
      case 'If': {
        this.compileExpr(e.cond);
        const jf = this.emit(OP.JMP_IF_FALSE, e, 0);
        this.compileBlockValue(e.then);
        const jend = this.emit(OP.JMP, e, 0);
        this.patch(jf, this.code.length);
        if (e.els) {
          if (e.els.nt === 'Block') this.compileBlockValue(e.els);
          else if (e.els.nt === 'If') this.compileExpr(e.els);
          else this.unsupported(`if-else branch ${e.els.nt} is not supported in M1`, e.els);
        } else {
          this.emit(OP.PUSH_UNIT, e);
        }
        this.patch(jend, this.code.length);
        return;
      }
      case 'BlockExpr':
        this.compileBlockValue(e.block);
        return;
      default:
        this.unsupported(`expression ${e.nt} is not supported in M1`, e);
    }
  }

  encode() {
    const src = Buffer.from(this.inputPath, 'utf8');
    const strParts = [];
    const strCount = Buffer.alloc(4);
    strCount.writeUInt32LE(this.strings.length, 0);
    strParts.push(strCount);
    for (const s of this.strings) {
      const b = Buffer.from(s, 'utf8');
      const len = Buffer.alloc(4);
      len.writeUInt32LE(b.length, 0);
      strParts.push(len, b);
    }
    const strSec = Buffer.concat(strParts);

    const fnSec = Buffer.alloc(4 + this.fns.length * FN_REC_SIZE);
    fnSec.writeUInt32LE(this.fns.length, 0);
    for (let i = 0; i < this.fns.length; i++) {
      const f = this.fns[i];
      const off = 4 + i * FN_REC_SIZE;
      fnSec.writeUInt32LE(f.nameIdx, off);
      fnSec.writeUInt32LE(f.arity, off + 4);
      fnSec.writeUInt32LE(f.nlocals, off + 8);
      fnSec.writeUInt32LE(f.entry, off + 12);
      fnSec.writeUInt32LE(f.end, off + 16);
      fnSec.writeUInt32LE(0, off + 20);
    }

    const codeSec = Buffer.alloc(this.code.length * REC_SIZE);
    for (let i = 0; i < this.code.length; i++) {
      const ins = this.code[i];
      const off = i * REC_SIZE;
      codeSec.writeUInt8(ins.op, off);
      codeSec.writeUInt8(0, off + 1);
      codeSec.writeUInt16LE(0, off + 2);
      codeSec.writeUInt32LE(ins.line >>> 0, off + 4);
      codeSec.writeUInt32LE(ins.col >>> 0, off + 8);
      const u = BigInt.asUintN(64, ins.operand);
      codeSec.writeBigUInt64LE(u, off + 12);
    }

    const srcOff = HDR_SIZE;
    const strOff = srcOff + src.length;
    const fnOff = strOff + strSec.length;
    const codeOff = fnOff + fnSec.length;
    const total = codeOff + codeSec.length;

    const hdr = Buffer.alloc(HDR_SIZE);
    hdr.write(ART_MAGIC, 0, 4, 'ascii');
    hdr.writeUInt16LE(ART_MAJOR, 4);
    hdr.writeUInt16LE(ART_MINOR, 6);
    hdr.writeUInt32LE(0, 8); // flags
    hdr.writeUInt32LE(0, 12); // checksum placeholder
    hdr.writeUInt32LE(total, 16);
    hdr.writeUInt32LE(srcOff, 20);
    hdr.writeUInt32LE(src.length, 24);
    hdr.writeUInt32LE(strOff, 28);
    hdr.writeUInt32LE(strSec.length, 32);
    hdr.writeUInt32LE(fnOff, 36);
    hdr.writeUInt32LE(fnSec.length, 40);
    hdr.writeUInt32LE(codeOff, 44);
    hdr.writeUInt32LE(codeSec.length, 48);

    const out = Buffer.concat([hdr, src, strSec, fnSec, codeSec]);
    out.writeUInt32LE(fnv1a32(out, 16), 12);
    return { bytes: out, stats: { functions: this.fns.length, instructions: this.code.length, strings: this.strings.length } };
  }
}

function usage() {
  process.stderr.write('usage: node runtime/mingrt/compile-proto.mjs <input.ming> [-o <output.mingc>]\n');
}

// On any compile failure the target must not be left stale/partial (a failed
// compile deletes a pre-existing output file, unless output === input).
function removeStaleOutput(outputPath, inputPath) {
  try {
    if (path.resolve(outputPath) !== path.resolve(inputPath)) {
      fs.rmSync(outputPath, { force: true });
    }
  } catch {
    /* best-effort cleanup; never mask the compile error */
  }
}

// Write only after the artifact has been fully built: temp file + rename.
function writeArtifactAtomic(outputPath, bytes) {
  const absOut = path.resolve(outputPath);
  const dir = path.dirname(absOut);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(absOut)}.tmp-${process.pid}`);
  try {
    fs.writeFileSync(tmp, bytes);
    fs.renameSync(tmp, absOut);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    throw e;
  }
}

function main(argv) {
  let input = null;
  let output = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o' || a === '--out') {
      if (i + 1 >= argv.length) { usage(); return 1; }
      output = argv[++i];
    } else if (a === '-h' || a === '--help') {
      usage();
      return 0;
    } else if (a.startsWith('-')) {
      process.stderr.write(`compile-proto: unknown option ${a}\n`);
      usage();
      return 1;
    } else if (input === null) {
      input = a;
    } else {
      process.stderr.write('compile-proto: unexpected extra argument\n');
      usage();
      return 1;
    }
  }
  if (!input) { usage(); return 1; }
  if (!output) output = input.endsWith('.ming') ? input.slice(0, -5) + '.mingc' : input + '.mingc';

  let result;
  try {
    const checker = new Checker(input);
    result = checker.run();
  } catch (e) {
    if (e && Array.isArray(e.diags)) {
      for (const d of e.diags) process.stderr.write(formatDiag(d, false) + '\n');
    } else {
      process.stderr.write(`compile-proto: ${e?.message ?? String(e)}\n`);
    }
    removeStaleOutput(output, input);
    return 1;
  }
  const errors = result.diags.filter((d) => d.severity === 'error');
  if (errors.length) {
    for (const m of result.modules) cacheSourceLines(m.file, m.src);
    const sorted = errors.slice().sort((a, b) =>
      (a.span?.file ?? '').localeCompare(b.span?.file ?? '') ||
      (a.span?.line ?? 0) - (b.span?.line ?? 0) ||
      (a.span?.col ?? 0) - (b.span?.col ?? 0));
    for (const d of sorted) process.stderr.write(formatDiag(d, false) + '\n');
    removeStaleOutput(output, input);
    return 1;
  }
  try {
    const compiler = new ProtoCompiler(result.entry.program, input);
    const { bytes } = compiler.compile();
    writeArtifactAtomic(output, bytes);
    return 0;
  } catch (e) {
    removeStaleOutput(output, input);
    if (e instanceof Unsupported) {
      process.stderr.write(e.message + '\n');
      return 1;
    }
    process.stderr.write(`compile-proto: internal error: ${e?.stack ?? e}\n`);
    return 1;
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  process.exitCode = main(process.argv.slice(2));
}

export { ProtoCompiler };
