// ===================== 54. v0.51.6:VM 复合赋值窥孔修复(x += N / -= N,N≠1 被误融 ±1)=====================
secBegin('54');
// 自举工具 diaghot 的 `i += 2` 在 VM 下静默算错暴露:窥孔融合只判 IntLit 不判值,
// x += 2 被编成 ADDI +1(树引擎正确 → 双引擎分歧)。修复后三引擎一致。
{
  const caFile = mingFile('v516-compound-addi.ming', [
    'fn main() -> i64 with io {',
    '    let mut i = 0;',
    '    i += 2;',
    '    i += 2;',
    '    print(str(i));',
    '    let mut j = 10;',
    '    j -= 3;',
    '    print(str(j));',
    '    let mut k = 5;',
    '    while k > 0 { k -= 2; }',
    '    print(str(k));',
    '    let mut m = 0;',
    '    m += 1;',
    '    print(str(m));',
    '    return 0;',
    '}',
  ].join('\n'));
  // 期望:4 / 7 / 1(5-2-2)/ 1;误融版本会输出 2 / 9 / 0 / 1
  const caWant = '4\n7\n-1\n1\n';
  const caVm = runMing(['run', caFile]);
  const caTree = runMing(['run', caFile, '--tree']);
  const caOnly = runMing(['run', caFile, '--no-wasm']);
  check('v51.6:x += N(N≠1)VM 正确(不再融成 +1)', caVm.code === 0 && caVm.stdout === caWant, 'code=' + caVm.code + ' stdout=' + JSON.stringify(caVm.stdout));
  check('v51.6:复合赋值树引擎一致', caTree.code === 0 && caTree.stdout === caWant, 'stdout=' + JSON.stringify(caTree.stdout));
  check('v51.6:复合赋值 vm-only 一致', caOnly.code === 0 && caOnly.stdout === caWant, 'stdout=' + JSON.stringify(caOnly.stdout));
  check('v51.6:x += 1 窥孔融合保持有效', caVm.stdout.endsWith('1\n'), 'tail=' + JSON.stringify(caVm.stdout.slice(-2)));
}

