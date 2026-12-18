#!/usr/bin/env node
// tests/vmopt_test.mjs — plan §27.2 VM 执行引擎优化的独立语义边界回归。
// 覆盖本批改动触及的热路径：整数快路径(含窄型/溢出回落)、比较与 bool 驻留、
// 闭包捕获/深拷贝、Vec/Map/struct 值语义、污点载体、步数/分配配额计费、
// 三引擎(tree / VM-only / VM+wasm)输出与 panic 首行逐字一致。
// 独立脚本，不改 tests/run.mjs；临时文件全部位于 os.tmpdir 并在结束清理。
// 用法: node tests/vmopt_test.mjs   退出码 0=全过 / 1=有失败。

import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MING = path.join(ROOT, 'bin', 'ming.js');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-vmopt-'));
let passed = 0, failed = 0;
const failures = [];
function check(name, cond, detail = '') {
  if (cond) { passed++; return; }
  failed++;
  failures.push(name + (detail ? ': ' + detail : ''));
  console.error('✗ ' + name + (detail ? ' — ' + detail : ''));
}
function mk(name, lines) {
  const p = path.join(TMP, name);
  fs.writeFileSync(p, Array.isArray(lines) ? lines.join('\n') + '\n' : lines, 'utf8');
  return p;
}
function run(args, opts = {}) {
  const r = spawnSync(process.execPath, [MING, ...args], { encoding: 'utf8', cwd: ROOT, timeout: 120000, ...opts });
  const err = r.stderr ?? '';
  return { code: r.status, out: r.stdout ?? '', err, first: err.split('\n')[0] ?? '' };
}
const LEGS = [['vm', []], ['vm-no-wasm', ['--no-wasm']], ['tree', ['--tree']]];
function legs(file, extra = []) {
  return LEGS.map(([name, flags]) => ({ name, ...run(['run', file, ...flags, ...extra]) }));
}
function brief(rs) {
  return rs.map(r => `${r.name}=${r.code}:${JSON.stringify(r.out)}:${r.first}`).join(' | ');
}
function expectOut(name, file, want, extra = []) {
  const rs = legs(file, extra);
  check(name, rs.every(r => r.code === 0 && r.out === want), brief(rs));
  return rs;
}
function expectPanic(name, file, { code, msg, tag, extra = [] } = {}) {
  const rs = legs(file, extra);
  const same = rs.every(r => r.first === rs[0].first);
  const ok = rs.every(r => r.code === 101 && r.out === ''
    && r.first.includes('error ' + code + '[')
    && (!tag || r.first.includes('[' + tag + ']'))
    && (!msg || r.first.includes(msg)));
  check(name, ok && same, brief(rs));
  return rs;
}

try {
  // ---- 1. i64 边界合法值 / 界内运算 ----
  {
    const p = mk('i64_bounds.ming', [
      'fn main() with io {',
      '    let hi = 9223372036854775807;',
      '    let lo = -9223372036854775807 - 1;',
      '    print(str(hi));',
      '    print(str(lo));',
      '    print(str(hi - 1));',
      '    print(str(lo + 1));',
      '    print(str(hi / 2));',
      '}',
    ]);
    expectOut('vmopt01: i64 min/max 边界与界内 - + / 三引擎逐字', p,
      '9223372036854775807\n-9223372036854775808\n9223372036854775806\n-9223372036854775807\n4611686018427387903\n');
  }
  // ---- 2. i64 极大溢出(含完整首行逐字定位) ----
  {
    const p = mk('i64_add_ovf.ming', [
      'fn main() with io {',
      '    let x = 9223372036854775807;',
      '    print(str(x + 1));',
      '}',
    ]);
    const rs = expectPanic('vmopt02: i64::MAX + 1 → M4002[integer-overflow] 三引擎同首行', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '整数+溢出:9223372036854775807 + 1 超出 i64 范围' });
    const want = `${p}:3:17: error M4002[integer-overflow]: 整数+溢出:9223372036854775807 + 1 超出 i64 范围`;
    check('vmopt03: 溢出 panic 首行(含 file:line:col)逐字', rs.every(r => r.first === want), brief(rs));
  }
  // ---- 3. i64 极小溢出 / 乘法溢出 ----
  {
    const p = mk('i64_sub_ovf.ming', [
      'fn main() with io {',
      '    let x = -9223372036854775807 - 1;',
      '    print(str(x - 1));',
      '}',
    ]);
    expectPanic('vmopt04: i64::MIN - 1 → M4002 消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '整数-溢出:-9223372036854775808 - 1 超出 i64 范围' });
  }
  {
    const p = mk('i64_mul_ovf.ming', [
      'fn main() with io {',
      '    let x = 9223372036854775807;',
      '    print(str(x * 2));',
      '}',
    ]);
    expectPanic('vmopt05: i64::MAX * 2 → M4002 消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '整数*溢出:9223372036854775807 * 2 超出 i64 范围' });
  }
  // ---- 4. u64 边界/满值/等值 ----
  {
    const p = mk('u64_bound.ming', [
      'fn main() with io {',
      '    let x = u64.max_value();',
      '    print(str(x));',
      '    print(str(x - 1u64));',
      '    print(str(x == u64.max_value()));',
      '    print(str(0u64 < x));',
      '}',
    ]);
    expectOut('vmopt06: u64::MAX 边界、-1、== 与 < 三引擎逐字', p,
      '18446744073709551615\n18446744073709551614\ntrue\ntrue\n');
  }
  {
    const p = mk('u64_add_ovf.ming', [
      'fn main() with io {',
      '    let x = u64.max_value();',
      '    print(str(x + 1u64));',
      '}',
    ]);
    expectPanic('vmopt07: u64::MAX + 1 → M4002 消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '整数+溢出:18446744073709551615 + 1 超出 i64u 范围' });
  }
  {
    const p = mk('u64_sub_ovf.ming', [
      'fn main() with io {',
      '    print(str(0u64 - 1u64));',
      '}',
    ]);
    expectPanic('vmopt08: 0u64 - 1u64 下溢 → M4002 消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '整数-溢出:0 - 1 超出 i64u 范围' });
  }
  // ---- 5. 窄型 i8/i16/i32/u8 溢出(走 BIN 内联快路径的 fits 回落) ----
  {
    const p = mk('i8_add_ovf.ming', [
      'fn main() with io {',
      '    let a: i8 = 127i8;',
      '    let b: i8 = 1i8;',
      '    print(str(a + b));',
      '}',
    ]);
    const rs = expectPanic('vmopt09: i8 127+1 → M4002 消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '整数+溢出:127 + 1 超出 i8 范围' });
    const want = `${p}:4:17: error M4002[integer-overflow]: 整数+溢出:127 + 1 超出 i8 范围`;
    check('vmopt10: 窄型溢出 panic 首行 file:line:col 逐字', rs.every(r => r.first === want), brief(rs));
  }
  {
    const p = mk('i8_mul_ovf.ming', [
      'fn main() with io {',
      '    let a: i8 = -128i8;',
      '    let b: i8 = -1i8;',
      '    print(str(a * b));',
      '}',
    ]);
    expectPanic('vmopt11: i8 -128 * -1 → M4002 消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '整数*溢出:-128 * -1 超出 i8 范围' });
  }
  {
    const p = mk('i16_add_ovf.ming', [
      'fn main() with io {',
      '    let a: i16 = 32767i16;',
      '    let b: i16 = 1i16;',
      '    print(str(a + b));',
      '}',
    ]);
    expectPanic('vmopt12: i16 32767+1 → M4002 消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '整数+溢出:32767 + 1 超出 i16 范围' });
  }
  {
    const p = mk('i32_add_ovf.ming', [
      'fn main() with io {',
      '    let a: i32 = i32.max_value();',
      '    print(str(a + 1i32));',
      '}',
    ]);
    expectPanic('vmopt13: i32::MAX + 1 → M4002 消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '整数+溢出:2147483647 + 1 超出 i32 范围' });
  }
  {
    // `x += 1` 走 BINSETI/BINSET2 融合指令的溢出回落路径。
    const p = mk('u8_add_assign_ovf.ming', [
      'fn main() with io {',
      '    let mut x: u8 = 255u8;',
      '    x += 1;',
      '    print(str(x));',
      '}',
    ]);
    expectPanic('vmopt14: u8 `+=` 255+1 融合指令溢出回落 → M4002 消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '整数+溢出:255 + 1 超出 i8u 范围' });
  }
  {
    const p = mk('u8_sub_ovf.ming', [
      'fn main() with io {',
      '    print(str(0u8 - 1u8));',
      '}',
    ]);
    expectPanic('vmopt15: u8 0-1 下溢 → M4002 消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '整数-溢出:0 - 1 超出 i8u 范围' });
  }
  // ---- 6. 除零 / 取模零 / 除法溢出 ----
  {
    const p = mk('i32_div_zero.ming', [
      'fn main() with io {',
      '    let a: i32 = 1i32;',
      '    let b: i32 = 0i32;',
      '    print(str(a / b));',
      '}',
    ]);
    expectPanic('vmopt16: i32 除零 → M4004[division-by-zero] 消息逐字', p,
      { code: 'M4004', tag: 'division-by-zero', msg: '整数除零:1 / 0' });
  }
  {
    const p = mk('i64_mod_zero.ming', [
      'fn main() with io {',
      '    let a = 5;',
      '    let b = 0;',
      '    print(str(a % b));',
      '}',
    ]);
    expectPanic('vmopt17: i64 取模零 → M4004 消息逐字', p,
      { code: 'M4004', tag: 'division-by-zero', msg: '整数取模零:5 % 0' });
  }
  {
    const p = mk('i32_div_ovf.ming', [
      'fn main() with io {',
      '    let a: i32 = i32.min_value();',
      '    print(str(a / -1i32));',
      '}',
    ]);
    expectPanic('vmopt18: i32::MIN / -1 → M4002 除法溢出消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '整数除法溢出:-2147483648 / -1' });
  }
  {
    const p = mk('i64_div_ovf.ming', [
      'fn main() with io {',
      '    let a = -9223372036854775807 - 1;',
      '    print(str(a / -1));',
      '}',
    ]);
    expectPanic('vmopt19: i64::MIN / -1 → M4002 除法溢出消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '整数除法溢出:-9223372036854775808 / -1' });
  }
  // ---- 7. 取负溢出 / 移位越界 ----
  {
    const p = mk('neg64_ovf.ming', [
      'fn main() with io {',
      '    let a = -9223372036854775807 - 1;',
      '    print(str(-a));',
      '}',
    ]);
    expectPanic('vmopt20: i64::MIN 取负溢出 → M4002 消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '整数取负溢出:--9223372036854775808 超出范围' });
  }
  {
    const p = mk('neg32_ovf.ming', [
      'fn main() with io {',
      '    let a: i32 = i32.min_value();',
      '    print(str(-a));',
      '}',
    ]);
    expectPanic('vmopt21: i32::MIN 取负溢出 → M4002 消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '整数取负溢出:--2147483648 超出范围' });
  }
  {
    const p = mk('shl64_ovf.ming', [
      'fn main() with io {',
      '    let a = 1;',
      '    let b = 64;',
      '    print(str(a << b));',
      '}',
    ]);
    expectPanic('vmopt22: 左移 64 越界 → M4002 消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '移位位数 64 越界(必须在 0..63)' });
  }
  {
    const p = mk('shr_neg_ovf.ming', [
      'fn main() with io {',
      '    let a = 1;',
      '    let b = -1;',
      '    print(str(a >> b));',
      '}',
    ]);
    expectPanic('vmopt23: 右移 -1 越界 → M4002 消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '移位位数 -1 越界(必须在 0..63)' });
  }
  // ---- 8. 界内窄型算术(快路径 fits 门不误伤合法结果) ----
  {
    const p = mk('narrow_ok.ming', [
      'fn main() with io {',
      '    let a: i8 = -128i8;',
      '    let b: i8 = 127i8;',
      '    print(str(a + b));',
      '    print(str(b - b));',
      '    print(str(a / 2i8));',
      '    print(str(-64i8 * 2i8));',
      '    let c: i32 = 2147483647i32;',
      '    print(str(c - 1i32));',
      '    let d: i32 = -2147483648i32;',
      '    print(str(d / 2i32));',
      '    print(str(46340i32 * 46340i32));',
      '    let u: u32 = 4294967295u32;',
      '    print(str(u - u));',
      '    print(str(u / 5u32));',
      '    print(str(65536u32 * 65535u32));',
      '    print(str(255u8 / 255u8));',
      '}',
    ]);
    expectOut('vmopt24: i8/i32/u32/u8 界内 + - * / 三引擎逐字', p,
      '-1\n0\n-64\n-128\n2147483646\n-1073741824\n2147395600\n0\n858993459\n4294901760\n1\n');
  }
  // ---- 9. 比较/等值(含跨安全整数的大 i64、bool 驻留路径) ----
  {
    const p = mk('cmp_ops.ming', [
      'fn main() with io {',
      '    let a = 9223372036854775807;',
      '    let b = 9223372036854775806;',
      '    print(str(a > b));',
      '    print(str(a >= a));',
      '    print(str(a < b));',
      '    print(str(a <= b));',
      '    print(str(a == a));',
      '    print(str(a != b));',
      '    let c = 2;',
      '    print(str(c < 2));',
      '    print(str(c <= 2));',
      '    print(str(c == 2));',
      '    print(str(c != 2));',
      '}',
    ]);
    expectOut('vmopt25: 六种比较/等值在大 i64 与小数上三引擎逐字', p,
      'true\ntrue\nfalse\nfalse\ntrue\ntrue\nfalse\ntrue\ntrue\nfalse\n');
  }
  // ---- 10. bool / if / while / for / 嵌套 for / && || ! ----
  {
    const p = mk('bool_loops.ming', [
      'fn main() with io {',
      '    let mut n = 0;',
      '    let mut i = 0;',
      '    while i < 10 {',
      '        if i % 2 == 0 && !(i == 4) {',
      '            n += i;',
      '        } else {',
      '            n += 1;',
      '        }',
      '        i += 1;',
      '    }',
      '    for j in 0..5 {',
      '        n += j;',
      '    }',
      '    let mut c = 0;',
      '    for k in 0..3 {',
      '        c += 1;',
      '        if c == 2 { continue; }',
      '    }',
      '    let mut s = 0;',
      '    for a in 0..3 {',
      '        for b in 0..3 {',
      '            s += a * 3 + b;',
      '        }',
      '    }',
      '    print(str(n));',
      '    print(str(c));',
      '    print(str(s));',
      '    print(str(true && false || true));',
      '    print(str(!false));',
      '}',
    ]);
    expectOut('vmopt26: bool/if/while/for(含嵌套区间迭代器)三引擎逐字', p,
      '32\n3\n36\ntrue\ntrue\n');
  }
  // ---- 11. 闭包捕获快照 / 值语义 / HOF 快路径(Vec map/filter/fold) ----
  {
    const p = mk('closure_hof.ming', [
      'fn main() with io {',
      '    let mut d = 7;',
      '    let f = (x: i64) => x + d;',
      '    d = 100;',
      '    let g = (x: i64) => x + d;',
      '    print(str(f(1)));',
      '    print(str(g(1)));',
      '    let mut v: Vec[i64] = [1, 2];',
      '    let h = (x: i64) => x + v.len();',
      '    v.push(3);',
      '    print(str(h(10)));',
      '    let k = 10;',
      '    let sum = [1, 2, 3].map((x) => x + k).fold(0, (a, b) => a + b);',
      '    print(str(sum));',
      '    let f2 = f;',
      '    print(str(f2(2)));',
      '}',
    ]);
    expectOut('vmopt27: 闭包捕获快照/拷贝/HOF 链(map+fold)三引擎逐字', p,
      '8\n101\n12\n36\n9\n');
  }
  // ---- 12. Vec/Map/struct 深拷贝独立性 ----
  {
    const p = mk('deepcopy_indep.ming', [
      'struct Rec {',
      '    v: Vec[i64],',
      '    m: Map[str, i64],',
      '}',
      'fn main() with io {',
      '    let mut a: Vec[i64] = [1, 2, 3];',
      '    let mut b = a;',
      '    a.push(4);',
      '    b[0] = 99;',
      '    print(str(a.len()) + ":" + str(b.len()) + ":" + str(a[0]) + ":" + str(b[0]));',
      '    let mut m: Map[str, i64] = {"k": 1};',
      '    let mut n = m;',
      '    m.set("k", 2);',
      '    n.set("z", 5);',
      '    print(str(m.get("k").unwrap_or(0)) + ":" + str(n.get("k").unwrap_or(0)) + ":" + str(m.get("z").unwrap_or(0)) + ":" + str(n.get("z").unwrap_or(0)));',
      '    let mut r = Rec { v: [1, 2], m: {"a": 1} };',
      '    let mut s = r;',
      '    s.v[0] = 9;',
      '    s.m.set("a", 9);',
      '    print(str(r.v[0]) + ":" + str(r.m.get("a").unwrap_or(0)) + ":" + str(s.v[0]) + ":" + str(s.m.get("a").unwrap_or(0)));',
      '}',
    ]);
    expectOut('vmopt28: Vec/Map/struct 赋值深拷贝互不穿透三引擎逐字', p,
      '4:3:1:99\n2:1:0:5\n1:1:9:9\n');
  }
  // ---- 13. 污点载体(Untrusted[Vec[u8]] 字节读 → 污标量算术/位运算/取负) ----
  {
    const p = mk('taint_arith.ming', [
      'use std.unstr;',
      'use std.io;',
      'fn main() with io {',
      '    let tb = std.unstr.mark("ab").to_bytes();',
      '    let b0 = tb[0];',
      '    let r1 = b0 + 1;',
      '    let r2 = 1 + b0;',
      '    let r3 = b0 + tb[1];',
      '    let r4 = b0 - 1;',
      '    let r5 = 3 - b0;',
      '    let r6 = b0 * 2;',
      '    let r7 = b0 / 1;',
      '    let r8 = b0 % 10;',
      '    let r9 = b0 << 2;',
      '    let r10 = b0 >> 1;',
      '    let r11 = b0 & 15;',
      '    let r12 = -b0;',
      '    if r1 == 98 && r2 == 98 && r3 == 195 && r4 == 96 && r5 == -94 && r6 == 194 && r7 == 97 && r8 == 7 && r9 == 388 && r10 == 48 && r11 == 1 && r12 == -97 {',
      '        print("taint-ok");',
      '    }',
      '    print(str(std.unstr.mark("hi").byte_len()));',
      '    let u = std.unstr.mark("ab");',
      '    let u2 = u + "c";',
      '    print(str(u2.byte_len()));',
      '}',
    ]);
    expectOut('vmopt29: 污点载体 Untrusted 字节读/算术/位运算/取负/str 拼接三引擎逐字', p,
      'taint-ok\n2\n3\n');
  }
  // ---- 14. 综合程序(结构体函数调用 + 闭包 + HOF + 循环 + 比较) ----
  {
    const p = mk('composite.ming', [
      'struct Point { x: i64, y: i64 }',
      'fn addp(a: Point, b: Point) -> Point { return Point { x: a.x + b.x, y: a.y + b.y }; }',
      'fn main() with io {',
      '    let p = Point { x: 1, y: 2 };',
      '    let q = addp(p, Point { x: 3, y: 4 });',
      '    let base = 5;',
      '    let add = (z: i64) => z + base;',
      '    let v: Vec[i64] = [1, 2, 3, 4];',
      '    let mapped = v.map(add).filter((x) => x % 2 == 0);',
      '    let acc = mapped.fold(0, (a, x) => a + x);',
      '    let mut total = 0;',
      '    for i in 1..6 { total += i; }',
      '    print(str(q.x) + ":" + str(q.y) + ":" + str(acc) + ":" + str(total));',
      '}',
    ]);
    expectOut('vmopt30: 综合程序三引擎逐字', p, '4:6:14:15\n');
  }
  // ---- 15. MING_STATS 步数/深拷贝计数锁定(局部 steps + deepCopy 叶子快路径保持口径) ----
  {
    const p = mk('stats_lock.ming', [
      'fn main() with io {',
      '    let mut s = 0;',
      '    for i in 1..4 {',
      '        s += i;',
      '    }',
      '    print(str(s));',
      '}',
    ]);
    const env = { ...process.env, MING_STATS: '1' };
    const vmDefault = run(['run', p], { env });
    const vmNoWasm = run(['run', p, '--no-wasm'], { env });
    const tree = run(['run', p, '--tree'], { env });
    const parse = (r) => { try { return JSON.parse(r.err.trim().split('\n').pop()); } catch { return null; } };
    const a = parse(vmDefault), b = parse(vmNoWasm), t = parse(tree);
    check('vmopt31: VM 默认/--no-wasm MING_STATS 精确 steps=32 deepCopy=4(局部步数/叶子拷贝计数等价)',
      a && b && vmDefault.code === 0 && vmNoWasm.code === 0 && a.steps === 32 && b.steps === 32 && a.deepCopy === 4 && b.deepCopy === 4,
      JSON.stringify({ a, b }));
    check('vmopt32: tree MING_STATS 精确 steps=20 deepCopy=9(deepCopy stats 回退路径未改计数)',
      t && tree.code === 0 && t.steps === 20 && t.deepCopy === 9, JSON.stringify(t));
  }
  // ---- 16. --max-steps 边界与计费 ----
  {
    const prog = path.join(TMP, 'max_steps.ming');
    fs.writeFileSync(prog, [
      'fn main() with io {',
      '    let mut s = 0;',
      '    for i in 1..4 {',
      '        s += i;',
      '    }',
      '    print(str(s));',
      '}',
    ].join('\n') + '\n', 'utf8');
    const okVM = [
      run(['run', prog, '--max-steps', '32']),
      run(['run', prog, '--no-wasm', '--max-steps', '32']),
    ];
    check('vmopt33: --max-steps 32 恰好通过(VM 默认与 --no-wasm)',
      okVM.every(r => r.code === 0 && r.out === '6\n'), brief(okVM));
    const fail31 = [
      run(['run', prog, '--max-steps', '31']),
      run(['run', prog, '--no-wasm', '--max-steps', '31']),
    ];
    check('vmopt34: --max-steps 31 在末步前触发 M4001(VM 默认与 --no-wasm 同首行同 stdout)',
      fail31.every(r => r.code === 101 && r.out === '6\n' && r.first.includes('M4001')
        && r.first.includes('执行步数超过上限 31(可能是死循环;用 --max-steps 调整)'))
      && fail31[0].first === fail31[1].first, brief(fail31));
    const low = legs(prog, ['--max-steps', '2']);
    check('vmopt35: --max-steps 2 三引擎均 exit 101 M4001(消息逐字)',
      low.every(r => r.code === 101 && r.first.includes('M4001') && r.first.includes('执行步数超过上限 2(可能是死循环;用 --max-steps 调整)'))
      && low.every(r => r.first === low[0].first), brief(low));
  }
  // ---- 17. --max-alloc 计费边界(M4011) ----
  {
    const prog = path.join(TMP, 'max_alloc.ming');
    fs.writeFileSync(prog, [
      'fn main() with io {',
      '    let mut v: Vec[i64] = [];',
      '    let mut i = 0;',
      '    while i < 20 {',
      '        v.push(i);',
      '        i += 1;',
      '    }',
      '    print(str(v.len()));',
      '}',
    ].join('\n') + '\n', 'utf8');
    const fail = legs(prog, ['--max-alloc', '19']);
    check('vmopt36: --max-alloc 19 三引擎 M4011[alloc-quota-exceeded] 首行逐字(累计 20)',
      fail.every(r => r.code === 101 && r.out === '' && r.first.includes('M4011[alloc-quota-exceeded]')
        && r.first.includes('内存配额超限:累计分配 20 超过上限 19(用 --max-alloc 调整)'))
      && fail.every(r => r.first === fail[0].first), brief(fail));
    const ok = legs(prog, ['--max-alloc', '20']);
    check('vmopt37: --max-alloc 20 恰好通过(三引擎 stdout 20)', ok.every(r => r.code === 0 && r.out === '20\n'), brief(ok));
  }
  // ---- 18. 窄型槽重赋值归一(SET 快捷分支的 bits>=64 / bits<64 分界回归) ----
  {
    const p = mk('narrow_reassign_tuple.ming', [
      'fn main() with io {',
      '    let mut (a, _) = (5u8, 6u8);',
      '    a = 250;',
      '    let x = a + 10u8;',
      '    print(str(x));',
      '}',
    ]);
    expectPanic('vmopt38: 元组解构窄槽 a=250 重赋值后 a+10u8 → M4002 消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '整数+溢出:250 + 10 超出 i8u 范围' });
  }
  {
    const p = mk('narrow_reassign_plain.ming', [
      'fn main() with io {',
      '    let mut x = 5u8;',
      '    x = 250;',
      '    print(str(x));',
      '    x = 100;',
      '    print(str(x + 155u8));',
      '}',
    ]);
    expectOut('vmopt39: 窄槽 plain 重赋值界内 x=250 / x+155u8=255 三引擎逐字', p, '250\n255\n');
  }
  {
    const p = mk('narrow_reassign_capture.ming', [
      'fn main() with io {',
      '    let mut a = 5u8;',
      '    let bump = () => { a = 250; print(str(a + 10u8)); };',
      '    bump();',
      '}',
    ]);
    expectPanic('vmopt40: lambda 捕获窄槽重赋值 a=250 后 a+10u8 → M4002 消息逐字', p,
      { code: 'M4002', tag: 'integer-overflow', msg: '整数+溢出:250 + 10 超出 i8u 范围' });
  }
} finally {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* 尽力清理 */ }
}

console.log(`tests/vmopt_test.mjs: ${passed} 通过, ${failed} 失败`);
if (failed) {
  console.log('\n失败清单:');
  for (const f of failures) console.log('  - ' + f);
}
process.exit(failed === 0 ? 0 : 1);
