// ===================== 42. v0.46:契约阶段 2 第一步(invariant 封装 + 调用点静态校验)=====================
secBegin('42');
{
  const dir = path.join(TMP, 'v46');
  fs.mkdirSync(dir, { recursive: true });

  // P0 回归:invariant struct + 缺 for 的 impl(解析恢复产物)——不得崩溃检查器
  const p0 = path.join(dir, 'p0.ming');
  fs.writeFileSync(p0, ['struct S { x: i64, invariant x >= 0 }', 'impl S {', '    fn break_it(mut self) {', '        self.x = -5;', '    }', '}', 'fn main() with io { }', ''].join('\n'));
  const rp0 = runMing(['check', p0]);
  check('v46:P0 恢复产物不崩溃检查器', rp0.code === 1 && (rp0.stderr ?? '').includes('M2002') && !(rp0.stderr ?? '').includes('TypeError'), 'code=' + rp0.code + ' stderr=' + (rp0.stderr ?? '').slice(0, 120));

  // M3040:带 invariant 的 struct 外部字段写被封装;impl 方法内写放行
  const encSrc = [
    'trait AccountOps {',
    '    fn withdraw(mut self, amount: i64) -> i64;',
    '}',
    'struct Account { balance: i64, invariant balance >= 0 }',
    'impl AccountOps for Account {',
    '    fn withdraw(mut self, amount: i64) -> i64 {',
    '        self.balance = self.balance - amount;',
    '        return self.balance;',
    '    }',
    '}',
    'fn main() with io {',
    '    let mut acct = Account { balance: 100 };',
    '    acct.balance = -50;',
    '    print(str(acct.withdraw(30)));',
    '}',
  ].join('\n');
  const encFile = path.join(dir, 'enc.ming');
  fs.writeFileSync(encFile, encSrc);
  const renc = runMing(['check', encFile]);
  check('v46:M3040 invariant 字段封装', renc.code === 1 && (renc.stderr ?? '').includes('M3040') && (renc.stderr ?? '').includes('只能在它的 impl 方法内修改'), 'stderr=' + (renc.stderr ?? '').slice(0, 140));

  // 同程序去掉外部写 → 编译干净(impl 内写放行 + 无误报)
  const encOkFile = path.join(dir, 'encok.ming');
  fs.writeFileSync(encOkFile, encSrc.replace('    acct.balance = -50;\n', ''));
  const rok2 = runMing(['check', encOkFile]);
  check('v46:M3040 impl 内写放行且无误报', rok2.code === 0, 'code=' + rok2.code + ' stderr=' + (rok2.stderr ?? '').slice(0, 140));

  // M3041:字面量实参违反 requires → 编译期反例(含 else 消息)
  const csSrc = [
    'fn pay(amount: i64) -> i64 requires amount > 0 else "金额必须为正" {',
    '    return amount * 2;',
    '}',
    'fn main() with io {',
    '    print(str(pay(-5)));',
    '    print(str(pay(3)));',
    '}',
  ].join('\n');
  const csFile = path.join(dir, 'callsite.ming');
  fs.writeFileSync(csFile, csSrc);
  const rcs = runMing(['check', csFile]);
  check('v46:M3041 调用点静态违反(反例 + else 消息)', rcs.code === 1 && (rcs.stderr ?? '').includes('M3041') && (rcs.stderr ?? '').includes('amount = -5') && (rcs.stderr ?? '').includes('金额必须为正'), 'stderr=' + (rcs.stderr ?? '').slice(0, 160));

  // M3041 非线性变量实参不误报(交给运行时 M4015;v0.55 起线性实参会在编译期证明)
  const csOkFile = path.join(dir, 'callsiteok.ming');
  fs.writeFileSync(csOkFile, csSrc.replace('print(str(pay(-5)));', 'let v = 0 - 10;\n    let w = v / 2;\n    print(str(pay(w)));'));
  const rcsOk = runMing(['check', csOkFile]);
  check('v46:M3041 非线性变量实参不误报', rcsOk.code === 0 && !(rcsOk.stderr ?? '').includes('M3041'), 'code=' + rcsOk.code + ' stderr=' + (rcsOk.stderr ?? '').slice(0, 120));

  // v0.47:mut 方法退出时的 invariant 重查(双引擎一致;非法变异拦截,合法变异放行)
  const invSrc = [
    'trait SOps {',
    '    fn break_it(mut self);',
    '    fn fix(mut self);',
    '}',
    'struct S { x: i64, invariant x >= 0 }',
    'impl SOps for S {',
    '    fn break_it(mut self) {',
    '        self.x = -5;',
    '    }',
    '    fn fix(mut self) {',
    '        self.x = 5;',
    '    }',
    '}',
    'fn main() with io {',
    '    let mut s = S { x: 1 };',
    '    print(str(s.x));',
    '    s.fix();',
    '    print(str(s.x));',
    '    s.break_it();',
    '    print(str(s.x));',
    '}',
  ].join('\n');
  const invFile = path.join(dir, 'inv47.ming');
  fs.writeFileSync(invFile, invSrc);
  const rinv = runMing(['run', invFile]);
  const rinvt = runMing(['run', invFile, '--tree']);
  check('v47:mut 方法退出重查 M4015(VM)', rinv.code === 101 && (rinv.stdout ?? '') === '1\n5\n' && /M4015/.test(rinv.stderr), 'code=' + rinv.code + ' stdout=' + JSON.stringify(rinv.stdout) + ' stderr=' + (rinv.stderr ?? '').slice(0, 100));
  check('v47:mut 方法退出重查 M4015(tree)', rinvt.code === 101 && rinvt.stdout === rinv.stdout && rinvt.stderr.split('\n')[0] === rinv.stderr.split('\n')[0], 'tree=' + JSON.stringify(rinvt.stdout) + ' stderr=' + (rinvt.stderr ?? '').slice(0, 100));
  const invOkFile = path.join(dir, 'inv47ok.ming');
  fs.writeFileSync(invOkFile, invSrc.replace('    s.break_it();\n    print(str(s.x));\n', ''));
  const rinvOk = runMing(['run', invOkFile]);
  check('v47:合法变异不误报', rinvOk.code === 0 && (rinvOk.stdout ?? '') === '1\n5\n', 'code=' + rinvOk.code + ' stdout=' + JSON.stringify(rinvOk.stdout));
}

