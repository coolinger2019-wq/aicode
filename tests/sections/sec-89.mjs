// ===================== 89. v0.82:污点 v1.3 迁移面锁定(tools/*.ming ×14 + 迁移语料 + net_e2e;ADR-008)=====================
secBegin('89');
// 文件所有权:§89 = 本区全部用例。迁移形态(Agent F,§88 迁移完成记录):14 个工具 main
// 签名 Vec[str] → Vec[Untrusted[str]],args 头部逐元素过 std.unstr.sanitize_cli_path
// (校验不改写:拒控制字符,Ok 原样)取净值——路径位/CLI 匹配比较串统一净化,空串参数
// 原样保留(迁移前语义:env 回退/解析失败路径);parse_i64 位沿污值代数标量终结;回显/
// 打印位走出向透传。本分节黄金期望逐字节来自迁移前 HEAD 工具基线实测(43 例对照,
// 42 例逐字节一致;唯一差异例 = todo_scan 无参自扫描仓库本体的语料行号漂移,非工具行为)。
{
  const dir89 = path.join(TMP, 'v89');
  fs.mkdirSync(dir89, { recursive: true });
  const tool89 = (n) => path.join(ROOT, 'tools', n);
  const run89 = (argv, opts = {}) => runMing(argv, opts);

  // ---- v89.1:wc 冒烟逐字节(单文件 + 多文件 total;HEAD 黄金) ----
  {
    const p1 = path.join(dir89, 'wc1.txt');
    const p2 = path.join(dir89, 'wc2.log');
    fs.writeFileSync(p1, 'alpha\nbeta\n', 'utf8');
    fs.writeFileSync(p2, 'one two\nthree\n', 'utf8');
    const r1 = run89(['run', tool89('wc.ming'), '--', p1]);
    const r2 = run89(['run', tool89('wc.ming'), '--', p1, p2]);
    check('v89.1:wc 冒烟逐字节——单文件(2 2 11)+ 多文件 total(4 5 25),与迁移前 HEAD 基线逐字一致',
      r1.code === 0 && r1.stdout === `2 2 11 ${p1}\n`
      && r2.code === 0 && r2.stdout === `2 2 11 ${p1}\n2 3 14 ${p2}\n4 5 25 total\n`,
      `r1=${r1.code}:${JSON.stringify(r1.stdout.slice(0, 80))} r2=${r2.code}:${JSON.stringify(r2.stdout.slice(0, 100))}`);
  }

  // ---- v89.2:tree 冒烟逐字节(全列/深度 1/空 arg → env 回退语义保持) ----
  {
    const td = path.join(dir89, 'treeD');
    fs.mkdirSync(path.join(td, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(td, 'a.txt'), 'a', 'utf8');
    fs.writeFileSync(path.join(td, 'sub', 'b.txt'), 'b', 'utf8');
    const full = `${td}\n├── a.txt\n└── sub\n    └── b.txt\n\n共 3 个条目\n`;
    const d1 = `${td}\n├── a.txt\n└── sub\n\n共 2 个条目\n`;
    const r1 = run89(['run', tool89('tree.ming'), '--', td]);
    // v65.19 先例:空串参数原样保留 → root="" → TREE_ROOT 回退(迁移前语义逐字节)
    const r2 = run89(['run', tool89('tree.ming'), '--', ''], { env: { TREE_ROOT: td } });
    const r3 = run89(['run', tool89('tree.ming'), '--', td, '1']);
    check('v89.2a:tree 冒烟逐字节——目录树全列(3 条目)与迁移前 HEAD 基线逐字一致',
      r1.code === 0 && r1.stdout === full, `code=${r1.code} out=${JSON.stringify(r1.stdout.slice(0, 120))}`);
    check('v89.2b:tree 空 arg 语义保持——空串原样保留 → TREE_ROOT 回退,输出与显式目录逐字一致',
      r2.code === 0 && r2.stdout === full && r2.stderr === '', `code=${r2.code} out=${JSON.stringify(r2.stdout.slice(0, 80))}`);
    check('v89.2c:tree 深度 1 逐字节(2 条目,不下钻)', r3.code === 0 && r3.stdout === d1, `code=${r3.code} out=${JSON.stringify(r3.stdout.slice(0, 80))}`);
  }

  // ---- v89.3:todo_scan + find_files 冒烟逐字节 ----
  {
    const sd = path.join(dir89, 'scanD');
    fs.mkdirSync(sd, { recursive: true });
    fs.writeFileSync(path.join(sd, 'code.ming'), '// TODO: 实现缓存\nfn f() { return 1; }\n// FIXME: 边界\n', 'utf8');
    const codeP = path.join(sd, 'code.ming');
    const r1 = run89(['run', tool89('todo_scan.ming'), '--', sd]);
    check('v89.3a:todo_scan 冒烟逐字节——命中行带行号回显(2 处,整行 trim 原样含 // 前缀)与迁移前 HEAD 基线逐字一致',
      r1.code === 0 && r1.stdout === `扫描目录: ${sd}\n${codeP}:1: // TODO: 实现缓存\n${codeP}:3: // FIXME: 边界\n共发现 2 处待办标记\n`,
      `code=${r1.code} out=${JSON.stringify(r1.stdout.slice(0, 160))}`);
    const fd = path.join(dir89, 'findD');
    fs.mkdirSync(path.join(fd, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(fd, 'a.txt'), 'a', 'utf8');
    fs.writeFileSync(path.join(fd, 'sub', 'b.txt'), 'b', 'utf8');
    const r2 = run89(['run', tool89('find_files.ming'), '--', fd, 'txt']);
    check('v89.3b:find_files 冒烟逐字节——递归命中 2 个(名称匹配串过净化不改写)',
      r2.code === 0 && r2.stdout === `在 ${fd} 中查找包含 "txt" 的文件名:\n${path.join(fd, 'a.txt')}\n${path.join(fd, 'sub', 'b.txt')}\n共找到 2 个\n`,
      `code=${r2.code} out=${JSON.stringify(r2.stdout.slice(0, 160))}`);
  }

  // ---- v89.4:batch_rename + file_organizer 冒烟逐字节(破坏性,独立夹具) ----
  {
    const rd = path.join(dir89, 'ren89');
    fs.mkdirSync(rd, { recursive: true });
    fs.writeFileSync(path.join(rd, '1.txt'), 'a', 'utf8');
    fs.writeFileSync(path.join(rd, '2.log'), 'b', 'utf8');
    const r1 = run89(['run', tool89('batch_rename.ming'), '--', rd, 'pre_']);
    check('v89.4a:batch_rename 冒烟逐字节——加前缀输出与磁盘效应,与迁移前 HEAD 基线逐字一致',
      r1.code === 0 && r1.stdout === `目录: ${rd}, 前缀: pre_, 扩展名过滤: \n重命名: 1.txt -> pre_1.txt\n重命名: 2.log -> pre_2.log\n共重命名 2 个文件\n`
      && fs.existsSync(path.join(rd, 'pre_1.txt')) && fs.existsSync(path.join(rd, 'pre_2.log')) && !fs.existsSync(path.join(rd, '1.txt')),
      `code=${r1.code} out=${JSON.stringify(r1.stdout.slice(0, 160))}`);
    const od = path.join(dir89, 'org89');
    fs.mkdirSync(od, { recursive: true });
    fs.writeFileSync(path.join(od, 'x.txt'), 'a', 'utf8');
    fs.writeFileSync(path.join(od, 'y.md'), 'b', 'utf8');
    const r2 = run89(['run', tool89('file_organizer.ming'), '--', od]);
    check('v89.4b:file_organizer 冒烟逐字节——按扩展名归档输出与磁盘效应',
      r2.code === 0 && r2.stdout === `整理目录: ${od}\n移动: ${path.join(od, 'x.txt')} -> ${path.join(od, 'txt', 'x.txt')}\n移动: ${path.join(od, 'y.md')} -> ${path.join(od, 'md', 'y.md')}\n共移动 2 个文件\n`
      && fs.existsSync(path.join(od, 'txt', 'x.txt')) && fs.existsSync(path.join(od, 'md', 'y.md')),
      `code=${r2.code} out=${JSON.stringify(r2.stdout.slice(0, 160))}`);
  }

  // ---- v89.5:log_analyzer + json_query 冒烟逐字节 ----
  {
    const la = path.join(dir89, 'a.log');
    fs.writeFileSync(la, 'line1\nline2 ERROR x\nline3 WARN y\nline4 INFO z\n', 'utf8');
    const r1 = run89(['run', tool89('log_analyzer.ming'), '--', la]);
    check('v89.5a:log_analyzer 冒烟逐字节——分类计数 6 行与迁移前 HEAD 基线逐字一致',
      r1.code === 0 && r1.stdout === `文件: ${la}\n总行数: 4\nERROR: 1\nWARN:  1\nINFO:  1\n其他:  1\n`,
      `code=${r1.code} out=${JSON.stringify(r1.stdout.slice(0, 140))}`);
    const jf = path.join(dir89, 'cfg.json');
    fs.writeFileSync(jf, '{"name": "ming", "v": 44, "servers": [{"host": "h1"}]}', 'utf8');
    const r2 = run89(['run', tool89('json_query.ming'), '--', jf, 'name']);
    const r3 = run89(['run', tool89('json_query.ming'), '--', jf, 'servers.0.host']);
    check('v89.5b:json_query 冒烟逐字节——裸字符串叶子 + 点路径下钻,与迁移前 HEAD 基线逐字一致',
      r2.code === 0 && r2.stdout === 'ming\n' && r3.code === 0 && r3.stdout === 'h1\n',
      `r2=${r2.code}:${JSON.stringify(r2.stdout)} r3=${r3.code}:${JSON.stringify(r3.stdout)}`);
  }

  // ---- v89.6:mingkit + edit 冒烟逐字节 ----
  {
    const kf = path.join(dir89, 'kit89.txt');
    const w = run89(['run', tool89('mingkit.ming'), '--', 'write', kf], { stdin: 'alpha\nbeta\ngamma\n' });
    const r1 = run89(['run', tool89('mingkit.ming'), '--', 'read', kf]);
    const r2 = run89(['run', tool89('mingkit.ming'), '--', 'count', kf]);
    check('v89.6a:mingkit 冒烟逐字节——write/read 往返 + count 行/字符/字节,与迁移前 HEAD 基线逐字一致',
      w.code === 0 && r1.code === 0 && r1.stdout === 'alpha\nbeta\ngamma\n'
      && r2.code === 0 && r2.stdout === '行 3\n字符 17\n字节 17\n',
      `w=${w.code} r1=${r1.code}:${JSON.stringify(r1.stdout.slice(0, 60))} r2=${r2.code}:${JSON.stringify(r2.stdout)}`);
    const ef = path.join(dir89, 'edit89.txt');
    fs.writeFileSync(ef, 'alpha\nbeta\ngamma\n', 'utf8');
    const r3 = run89(['run', tool89('edit.ming'), '--', 'show', ef, '1', '3']);
    const r4 = run89(['run', tool89('edit.ming'), '--', 'count', ef]);
    check('v89.6b:edit 冒烟逐字节——show 带行号区间 + count,与迁移前 HEAD 基线逐字一致',
      r3.code === 0 && r3.stdout === '1|alpha\n2|beta\n3|gamma\n' && r4.code === 0 && r4.stdout === '3\n',
      `r3=${r3.code}:${JSON.stringify(r3.stdout)} r4=${r4.code}:${JSON.stringify(r4.stdout)}`);
  }

  // ---- v89.7:diaghot + engdiff 冒烟逐字节 ----
  {
    const dh = path.join(dir89, 'code89.ming');
    fs.writeFileSync(dh, 'fn main() with io { print(str(nope)); }\n', 'utf8');
    const r1 = run89(['run', tool89('diaghot.ming'), '--', dh, '--top', '3']);
    check('v89.7a:diaghot 冒烟逐字节——聚合 2 条诊断(M3001/M3002)含首条消息回显,与迁移前 HEAD 基线逐字一致',
      r1.code === 0 && r1.stdout === '诊断热力图:1 个文件,2 条诊断,2 种码\n  1. M3001  x1  (1 个文件)\n     找不到值 "nope"\n  2. M3002  x1  (1 个文件)\n     str 的参数 #1 必须是 int/float/bool/str,实际是 ?\n',
      `code=${r1.code} out=${JSON.stringify(r1.stdout.slice(0, 200))}`);
    const r2 = run89(['run', tool89('engdiff.ming'), '--', path.join(ROOT, 'examples', 'fib.ming')]);
    check('v89.7b:engdiff 冒烟逐字节——三引擎一致 + fib 全输出,与迁移前 HEAD 基线逐字一致',
      r2.code === 0 && r2.stdout === 'engdiff: 一致(退出码 0)\nfib(0) = 0\nfib(1) = 1\nfib(2) = 1\nfib(3) = 2\nfib(4) = 3\nfib(5) = 5\nfib(6) = 8\nfib(7) = 13\nfib(8) = 21\nfib(9) = 34\nfib(10) = 55\n\n',
      `code=${r2.code} out=${JSON.stringify(r2.stdout.slice(0, 160))}`);
  }

  // ---- v89.8:xnsni + xnopen 冒烟逐字节(论文向量/http 形态/离线探测) ----
  {
    const r1 = run89(['tools', 'xnsni', 'https://cloudflare.com/ping']);
    const note = 'note:   论文 CCS 2026 §4.3——SNI 改写 + --connect-to 映射真实主机 + Host 头;服务器宽容性依赖,失败请对照原 URL 行为\n';
    check('v89.8a:xnsni 冒烟逐字节——论文示例向量(cloudflare.com → xn--636c…)7 行与迁移前 HEAD 基线逐字一致',
      r1.code === 0 && r1.stdout === 'scheme: https\nhost:   cloudflare.com\nport:   443\nsni:    xn--636c6f7564666c6172652e636f6d\nurl:    https://xn--636c6f7564666c6172652e636f6d/ping\ncurl:   curl --connect-to \'xn--636c6f7564666c6172652e636f6d:443:cloudflare.com:443\' -H \'Host: cloudflare.com\' \'https://xn--636c6f7564666c6172652e636f6d/ping\'\n' + note,
      `code=${r1.code} out=${JSON.stringify(r1.stdout.slice(0, 160))}`);
    const r2 = run89(['tools', 'xnsni', 'http://example.com:8080/a/b?x=1']);
    check('v89.8b:xnsni http+端口形态逐字节(端口透传/路径与查询串保留)',
      r2.code === 0 && r2.stdout === 'scheme: http\nhost:   example.com\nport:   8080\nsni:    xn--6578616d706c652e636f6d\nurl:    http://xn--6578616d706c652e636f6d/a/b?x=1\ncurl:   curl --connect-to \'xn--6578616d706c652e636f6d:8080:example.com:8080\' -H \'Host: example.com\' \'http://xn--6578616d706c652e636f6d/a/b?x=1\'\n' + note,
      `code=${r2.code} out=${JSON.stringify(r2.stdout.slice(0, 160))}`);
    const r3 = run89(['tools', 'xnopen', 'http://127.0.0.1:1/', '--', '--no-chrome']);
    check('v89.8c:xnopen 离线探测逐字节——原/改写均 0 + 改写不可达判定 + --no-chrome skipped',
      r3.code === 0 && r3.stdout === '== 改写 ==\nsni:  xn--3132372e302e302e31\nurl:  http://xn--3132372e302e302e31/\n== 探测(curl 全配方) ==\n原 URL:  0\n改写后:  0\n判定: 改写不可达——服务器不宽容伪 IDN SNI,或站点属 DNS/IP 层封锁(本方法无效)\n== Chrome ==\nskipped(--no-chrome)\n',
      `code=${r3.code} out=${JSON.stringify(r3.stdout.slice(0, 200))}`);
  }

  // ---- v89.9:工具错误纪律(stderr + exit 1;错误文本经迁移逐字保持) ----
  {
    const r1 = run89(['run', tool89('wc.ming'), '--', path.join(dir89, 'nope89.txt')]);
    check('v89.9a:wc 缺文件纪律——exit 1 + stderr 具名(wc: 无法读取)+ stdout 空',
      r1.code === 1 && (r1.stderr ?? '').includes('wc: 无法读取') && (r1.stderr ?? '').includes('nope89.txt') && r1.stdout === '',
      `code=${r1.code} err=${JSON.stringify((r1.stderr ?? '').slice(0, 100))}`);
    const r2 = run89(['run', tool89('wc.ming'), '--', 'a\tb']);
    check('v89.9b:wc argv 控制字符 → sanitize_cli_path 拒绝(exit 1;v65.19 env 侧同款纪律的 argv 侧)',
      r2.code === 1 && (r2.stderr ?? '').includes('sanitize_cli_path') && r2.stdout === '',
      `code=${r2.code} err=${JSON.stringify((r2.stderr ?? '').slice(0, 110))}`);
    const td = path.join(dir89, 'treeD');
    const r3 = run89(['run', tool89('tree.ming'), '--', td, 'x']);
    const r4 = run89(['run', tool89('tree.ming'), '--', td, '0']);
    check('v89.9c:tree 深度错误文本逐字——"深度不是整数: x"/"深度必须是正整数,得到 0"(嵌参回显经净化不改写)',
      r3.code === 1 && r3.stderr === 'tree: 深度不是整数: x\n'
      && r4.code === 1 && r4.stderr === 'tree: 深度必须是正整数,得到 0\n',
      `r3=${r3.code}:${JSON.stringify(r3.stderr)} r4=${r4.code}:${JSON.stringify(r4.stderr)}`);
    const jf = path.join(dir89, 'cfg.json');
    const r5 = run89(['run', tool89('json_query.ming'), '--', jf, 'nope']);
    const kf = path.join(dir89, 'kit89.txt');
    const r6 = run89(['run', tool89('mingkit.ming'), '--', 'replace', kf, 'nope', 'X']);
    const ef = path.join(dir89, 'edit89.txt');
    const r7 = run89(['run', tool89('edit.ming'), '--', 'set', ef, '99', 'x']);
    check('v89.9d:json_query/mingkit/edit 错误文本逐字——键不存在(含该层实际键提示,v1.04.2 审计)/未找到目标串(0 处)/行号超出范围(嵌参回显)',
      r5.code === 1 && r5.stderr === 'json_query: 键不存在: nope(路径 nope;该层实际键: name, v, servers)\n'
      && r6.code === 1 && r6.stderr === 'mingkit: 未找到目标串(0 处): nope\n'
      && r7.code === 1 && r7.stderr === 'edit: 行号超出范围(99,实际 3 行)\n',
      `r5=${r5.code}:${JSON.stringify(r5.stderr)} r6=${r6.code}:${JSON.stringify(r6.stderr)} r7=${r7.code}:${JSON.stringify(r7.stderr)}`);
  }

  // ---- v89.10:迁移语料代理位(v38 build 形态逐字 + net_e2e.mjs 实跑) ----
  {
    const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-v89-dist-'));
    fs.writeFileSync(path.join(proj, 'ming.toml'), '[project]\nname = "v89dist"\nversion = "0.1.0"\nentry = "main.ming"\n');
    fs.writeFileSync(path.join(proj, 'main.ming'), [
      'fn greet(name: str) -> str {',
      '    return "hi, " + name;',
      '}',
      '',
      'use std.unstr;',
      'fn main(args: Vec[Untrusted[str]]) with io {',
      '    let mut who = "ming";',
      '    if args.len() > 0 { match std.unstr.sanitize_cli_path(args[0]) { Ok(p) => { who = p; }, Err(_) => { who = who; } } }',
      '    print(greet(who));',
      '    print(str(args.len()));',
      '}',
    ].join('\n'));
    const build = spawnSync(process.execPath, [MING, 'build'], { encoding: 'utf8', cwd: proj, timeout: 120000 });
    const run = (a) => spawnSync(process.execPath, [path.join(proj, 'dist', 'ming-app.mjs'), ...a], { encoding: 'utf8', cwd: proj, timeout: 60000 });
    const r1 = run(['--', 'alice']);
    const r2 = run([]);
    check('v89.10a:v38 形态迁移语料——Vec[Untrusted[str]] main 经 sanitize_cli_path 进 greet(净 str),AOT build + launcher stdout 逐字(hi, alice/ming)',
      build.status === 0 && r1.status === 0 && r1.stdout === 'hi, alice\n1\n' && r2.status === 0 && r2.stdout === 'hi, ming\n0\n',
      `build=${build.status} r1=${r1.status}:${JSON.stringify(r1.stdout)} r2=${r2.status}:${JSON.stringify(r2.stdout)} err=${(r1.stderr ?? '').slice(0, 120)}`);
    fs.rmSync(proj, { recursive: true, force: true });
    const e2e = spawnSync(process.execPath, [path.join(ROOT, 'tests', 'net_e2e.mjs')], { encoding: 'utf8', cwd: ROOT, timeout: 180000 });
    check('v89.10b:net_e2e.mjs 实跑——parse_i64 端口惯用法(URL 净部件重组)双引擎 4 通过 0 失败',
      e2e.status === 0 && (e2e.stderr ?? '').includes('4 通过,0 失败'),
      `code=${e2e.status} err=${JSON.stringify((e2e.stderr ?? '').slice(0, 200))} out=${JSON.stringify((e2e.stdout ?? '').slice(0, 200))}`);
  }
  // ---- §89-END
}

