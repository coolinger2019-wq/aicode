// ===================== 5. fmt 幂等性与可编译性 =====================
secBegin('5');
{
  // 复制 examples 到临时目录(保持多文件模块的相对引用),原位格式化
  const fmtDir = path.join(TMP, 'fmt');
  fs.mkdirSync(fmtDir, { recursive: true });
  for (const file of fs.readdirSync(path.join(ROOT, 'examples'))) {
    if (file.endsWith('.ming')) fs.copyFileSync(path.join(ROOT, 'examples', file), path.join(fmtDir, file));
  }
  for (const file of fs.readdirSync(fmtDir)) {
    const fp = path.join(fmtDir, file);
    const f1 = runMing(['fmt', fp]);
    check(`fmt:${file} 解析成功`, f1.code === 0, f1.stderr);
    if (f1.stdout !== '') fs.writeFileSync(fp, f1.stdout, 'utf8');
    // 幂等:对已格式化文件再次 fmt,应当报告"已是规范格式"
    const f2 = runMing(['fmt', fp, '--check']);
    check(`fmt:${file} 幂等`, f2.code === 0, f2.stderr + f2.stdout);
    const rr = runMing(['check', fp]);
    check(`fmt:${file} 格式化后可编译`, rr.code === 0, rr.stderr);
    // v115.0:浏览器自动化示例(browser_auto*.ming)的 run 输出天然不确定——
    // 含随机端口 / 随机 UA / 时间戳 / CDP 耗时,两次跑必然不同。它们的
    // 行为正确性由 §124 的离线冒烟覆盖(临时 http 服务 + 固定 plan),
    // 这里只保留 fmt 解析 / 幂等 / 可编译三项确定性断言。
    if (/^browser_auto.*\.ming$/.test(file)) continue;
    // 格式化后行为不变(run 输出一致)
    // v0.54 审查 M6:同时断言退出码与 stderr 首行(unsafe_demo 在 tree/VM 是 M4016 panic,
    // stdout 恒为空;只比 stdout 会空转)。
    const origRun = runMing(['run', path.join(ROOT, 'examples', file)]);
    const fmtRun = runMing(['run', fp]);
    const normHead = (s, f) => (s ?? '').split('\n')[0].split(path.resolve(f)).join('<file>').split(f).join('<file>');
    const sameExit = origRun.code === fmtRun.code;
    const sameOut = origRun.stdout === fmtRun.stdout;
    const sameErrHead = normHead(origRun.stderr, path.join(ROOT, 'examples', file)) === normHead(fmtRun.stderr, fp);
    check(`fmt:${file} 运行结果不变`, sameOut && sameExit && sameErrHead,
      `orig=${JSON.stringify(origRun.stdout)} fmt=${JSON.stringify(fmtRun.stdout)} code=${origRun.code}/${fmtRun.code}`
      + ` errHead=${JSON.stringify((origRun.stderr ?? '').split('\n')[0])}/${JSON.stringify((fmtRun.stderr ?? '').split('\n')[0])}`);
  }
}

