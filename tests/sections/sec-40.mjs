// ===================== 40. 契约系统(v0.45 阶段 1)=====================
secBegin('40');
// (v0.56 #34:原写作 "§40";统一为 "40." 以消除编号断档。GUIDE/plan 的 §40 引用不变。)
{
  const okSrc = ['fn f(a: i64) -> i64 requires a > 0 ensures result == a + 1 {', '  return a + 1;', '}', 'fn main() with io { print(str(f(3))); }'].join('\n');
  const okFile = mingFile('contract_ok.ming', okSrc);
  const rok = runMing(['run', okFile]);
  const rokt = runMing(['run', okFile, '--tree']);
  check('v45:契约正例运行成功', rok.code === 0 && rok.stdout === '4\n' && rok.stdout === rokt.stdout,
    'vm=' + JSON.stringify(rok.stdout) + ' tree=' + JSON.stringify(rokt.stdout) + ' stderr=' + (rok.stderr ?? '').slice(0, 120));

  const reqSrc = ['fn f(a: i64) -> i64 requires a > 0 { return a + 1; }', 'fn main() with io { print(str(f(0))); }'].join('\n');
  const reqFile = mingFile('contract_req.ming', reqSrc);
  // v0.46:字面量实参违反 → 编译期 M3041(不再到运行时)
  const rreqLit = runMing(['run', reqFile]);
  check('v45:requires 字面量违反编译期 M3041', rreqLit.code === 1 && /M3041/.test(rreqLit.stderr), 'code=' + rreqLit.code + ' stderr=' + (rreqLit.stderr ?? '').slice(0, 120));
  // 运行时 M4015 路径:非线性表达式实参(静态不可判定;v0.55 线性实参已能在编译期证明,
  // 故此处用 `/` 形式保持"静态不可判定"的原意)
  const reqVarFile = mingFile('contract_reqvar.ming', ['fn f(a: i64) -> i64 requires a > 0 { return a + 1; }', 'fn main() with io { let a = 0; let b = a / 2; print(str(f(b))); }'].join('\n'));
  const rreq = runMing(['run', reqVarFile]);
  const rreqt = runMing(['run', reqVarFile, '--tree']);
  check('v45:requires 违反 M4015(VM)', rreq.code === 101 && /M4015/.test(rreq.stderr));
  check('v45:requires 违反 M4015(tree)', rreqt.code === 101 && /M4015/.test(rreqt.stderr));
  check('v45:requires 违反消息双引擎一致', rreq.stderr.split('\n')[0] === rreqt.stderr.split('\n')[0],
    'vm=' + JSON.stringify(rreq.stderr.split('\n')[0]) + ' tree=' + JSON.stringify(rreqt.stderr.split('\n')[0]));

  const ensSrc = ['fn f(a: i64) -> i64 ensures result > a else "结果必须大于输入" { return a; }', 'fn main() with io { print(str(f(3))); }'].join('\n');
  const ensFile = mingFile('contract_ens.ming', ensSrc);
  // v0.48:直线体 ensures 恒假 → 编译期 M3042(不再到运行时)
  const rens = runMing(['run', ensFile]);
  const renst = runMing(['run', ensFile, '--tree']);
  check('v45:ensures 恒假编译期 M3042', rens.code === 1 && /M3042/.test(rens.stderr) && (rens.stderr ?? '').includes('结果必须大于输入'));
  check('v45:ensures 静态证伪双引擎一致', rens.stderr.split('\n')[0] === renst.stderr.split('\n')[0],
    'vm=' + JSON.stringify(rens.stderr.split('\n')[0]) + ' tree=' + JSON.stringify(renst.stderr.split('\n')[0]));

  // invariant 违反
  const invSrc = ['struct S { x: i64, invariant x >= 0 }', 'fn main() with io { let s = S { x: -1 }; print(str(s.x)); }'].join('\n');
  const invFile = mingFile('contract_inv.ming', invSrc);
  const rinv = runMing(['run', invFile]);
  const rinvl = runMing(['run', invFile, '--tree']);
  check('v45:invariant 违反 M4015(VM)', rinv.code === 101 && /M4015/.test(rinv.stderr));
  check('v45:invariant 违反消息双引擎一致', rinv.stderr.split('\n')[0] === rinvl.stderr.split('\n')[0]);
}

