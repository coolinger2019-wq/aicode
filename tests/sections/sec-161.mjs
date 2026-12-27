// ===================== 161. 性质测试（P1-5）：语料 fmt 幂等 / 诊断保留 / 解析往返 / 运行确定性 =====================
secBegin('161');
// 覆盖（独立 mkdtemp + 一次性 CLI 子进程 + 进程内导入 fmt/parser/lexer,无端口/无监听 → PAR_GROUPS 组3）:
//   v161.1 语料 fmt 幂等/固定点：examples/*.ming + tools/*.ming（仓库语料本身已是规范格式，批量 --check
//          断言）→ 临时副本首尾加空行构造非规范输入（不增删任何 token/注释）→ 逐文件 CLI `fmt` 输出写回
//          → `--check` exit 0“已是规范格式” → 再 `fmt` 无输出、文件逐字节不变；格式化结果 == 仓库原文件。
//   v161.2 诊断保留：同一语料格式化前后 `check <dir> --json --no-cache` 退出码相等、诊断
//          {severity,code,message} 多重集合与顺序稳定（忽略 file/line/col/span）；另有 4 个含诊断的非规范
//          夹具逐文件 `check --json` 前后同集合（覆盖 M3002/W3101、W3102+W3101、M3029；exit 0/1 均有）。
//   v161.3 解析往返：全语料 verifyRoundTrip(非规范原文→格式化结果 + 原文件→格式化结果) 不抛 FmtError、
//          进程内 formatProgram 与 CLI 输出逐字节一致（== 仓库原文件）、格式化输出再 lex/parse 零诊断且再格式化固定点。
//   v161.4 运行确定性：6 个确定性示例（hello/fib/closures/generics/shapes/traits；仅 with io，静态守卫确认
//          无 time/rand/net/host/fs/proc/browser/serve/listen）三腿（--tree/--no-wasm/默认）各跑两次，
//          stdout/stderr/exit 逐字节相同且跨腿一致；hello 与 traits 的 `check --json --no-cache` 两次逐字节相同。
// 注：P1-5 路线中“新 std 函数注册到差分生成器资产表”本轮延后（tests/fuzz.mjs 现无资产表，本任务不改 fuzz）。
{
  const D161 = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-v161-'));
  try {
    const { verifyRoundTrip, formatProgram, FmtError } = await import('../src/fmt.js');
    const { parse } = await import('../src/parser.js');
    const { lex } = await import('../src/lexer.js');
    const deform161 = (src) => '\n\n' + src + '\n\n\n';
    const parseJson161 = (s) => { try { return JSON.parse(s); } catch { return null; } };
    const diagKey161 = (d) => [String(d.severity), String(d.code), String(d.message)].join('\u0000');
    const diagKeys161 = (j) => (j && Array.isArray(j.diagnostics) ? j.diagnostics.map(diagKey161) : null);
    const sameDiag161 = (a, b) => {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; // 顺序稳定（位置字段已忽略）
      const sa = [...a].sort(), sb = [...b].sort();
      for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return false; // 多重集合相等
      return true;
    };

    // ---- 语料枚举：examples/*.ming + tools/*.ming（顶层，按子目录+文件名排序） ----
    const corpus = [];
    for (const sub of ['examples', 'tools']) {
      const dir = path.join(ROOT, sub);
      for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.ming')).sort()) {
        corpus.push({ sub, name, rel: `${sub}/${name}`, src: fs.readFileSync(path.join(dir, name), 'utf8') });
      }
    }
    const corpusN = corpus.length;
    const corpusShapeOk = corpusN >= 2
      && corpus.some((c) => c.sub === 'examples') && corpus.some((c) => c.sub === 'tools');
    const origRoot = path.join(D161, 'orig');
    const preRoot = path.join(D161, 'pre');
    const workRoot = path.join(D161, 'work');
    const cPath161 = (root, item) => path.join(root, item.sub, item.name);
    for (const item of corpus) {
      for (const [root, content] of [
        [origRoot, item.src],
        [preRoot, deform161(item.src)],
        [workRoot, deform161(item.src)],
      ]) {
        const fp = cPath161(root, item);
        fs.mkdirSync(path.dirname(fp), { recursive: true });
        fs.writeFileSync(fp, content, 'utf8');
      }
    }

    // ---- v161.1 语料 fmt 幂等/固定点（逐文件 CLI：fmt dry-run → 写回 → --check → 再 fmt） ----
    {
      const fail1 = [];
      let normalized1 = 0;
      const pristineList = corpus.map((it) => cPath161(origRoot, it));
      const rPristine = corpusN > 0
        ? runMing(['fmt', ...pristineList, '--check'])
        : { code: -1, stdout: '', stderr: 'empty corpus' };
      const pristineLines = String(rPristine.stdout || '').split(/\r?\n/)
        .filter((l) => l.includes('已是规范格式'));
      const pristineOk = rPristine.code === 0 && rPristine.stderr === '' && pristineLines.length === corpusN;
      if (!pristineOk) {
        fail1.push(`pristine-batch(exit=${rPristine.code},canonical=${pristineLines.length}/${corpusN},err=${String(rPristine.stderr).slice(0, 100)})`);
      }
      for (const item of corpus) {
        const wp = cPath161(workRoot, item);
        const def = deform161(item.src);
        const f1 = runMing(['fmt', wp]);
        if (f1.code !== 0 || f1.stderr !== '' || f1.stdout === '' || f1.stdout === def) {
          fail1.push(`${item.rel}:fmt1(code=${f1.code},out=${f1.stdout.length},err=${String(f1.stderr).slice(0, 80)})`);
          continue;
        }
        if (f1.stdout !== item.src) fail1.push(`${item.rel}:fmt1!=canonical`);
        fs.writeFileSync(wp, f1.stdout, 'utf8');
        const fcheck = runMing(['fmt', wp, '--check']);
        if (fcheck.code !== 0 || fcheck.stderr !== '' || !fcheck.stdout.includes('已是规范格式')) {
          fail1.push(`${item.rel}:check(code=${fcheck.code},out=${JSON.stringify(fcheck.stdout.slice(0, 60))})`);
        }
        const afterCheck = fs.readFileSync(wp, 'utf8');
        const f2 = runMing(['fmt', wp]);
        const afterFmt2 = fs.readFileSync(wp, 'utf8');
        if (f2.code !== 0 || f2.stderr !== '' || f2.stdout !== '' || afterCheck !== f1.stdout || afterFmt2 !== f1.stdout) {
          fail1.push(`${item.rel}:fixed(code=${f2.code},out=${f2.stdout.length},checkStable=${afterCheck === f1.stdout},fmtStable=${afterFmt2 === f1.stdout})`);
        }
        if (afterFmt2 === item.src) normalized1++;
      }
      check('v161.1:全语料 fmt 幂等/固定点——仓库原文件批量 --check exit 0 全“已是规范格式”；非规范副本逐文件 CLI fmt exit 0 且输出==仓库原文件、写回后 --check exit 0、再 fmt 无输出且文件不变',
        corpusShapeOk && fail1.length === 0 && normalized1 === corpusN && pristineOk,
        `corpus=${corpusN} normalized=${normalized1} pristine=${pristineOk} fails=${fail1.length}: ${fail1.slice(0, 8).join(' | ')}`);
    }

    // ---- v161.2 诊断保留（格式化前后 check --json：语料目录级 + 含诊断非规范夹具逐文件） ----
    {
      const fail2 = [];
      const cBefore = runMing(['check', preRoot, '--json', '--no-cache']);
      const cAfter = runMing(['check', workRoot, '--json', '--no-cache']);
      const jb = parseJson161(cBefore.stdout);
      const ja = parseJson161(cAfter.stdout);
      const kb = diagKeys161(jb);
      const ka = diagKeys161(ja);
      const filesB = jb && Array.isArray(jb.files) ? jb.files.length : -1;
      const filesA = ja && Array.isArray(ja.files) ? ja.files.length : -1;
      const corpusDiagOk = cBefore.code === cAfter.code && !!jb && !!ja && jb.ok === ja.ok
        && filesB === corpusN && filesA === corpusN && sameDiag161(kb, ka);
      if (!corpusDiagOk) {
        fail2.push(`corpus(exit=${cBefore.code}/${cAfter.code},files=${filesB}/${filesA},diags=${kb ? kb.length : 'null'}/${ka ? ka.length : 'null'},err=${String(cAfter.stderr).slice(0, 80)})`);
      }
      const corpusDiagInfo = kb && ka ? `corpusExit=${cBefore.code}/${cAfter.code} corpusDiags=${kb.length}/${ka.length}` : 'corpusDiags=parse-fail';

      const diagFixtures = [
        ['err_type_unused', 'fn main() {\nlet x: i64 = true;\n}\n'],
        ['warn_unused', 'fn main() with io {let unused = 1;print("ok");}\n'],
        ['err_effect', 'fn f() with io {print("x");}\nfn main() {f();}\n'],
        ['warn_float_eq_unused', 'fn main() with io {let a=1.0;let b=2.0;if a==b {print("eq");} let mut dead: i64 = 5; return;}\n'],
      ];
      let sawErr = false, sawWarn = false, sawExit1 = false, sawExit0 = false, fixtureOk = 0;
      for (const [name, src] of diagFixtures) {
        const fp = path.join(D161, 'diag', name + '.ming');
        fs.mkdirSync(path.dirname(fp), { recursive: true });
        fs.writeFileSync(fp, src, 'utf8');
        const b1 = runMing(['check', fp, '--json', '--no-cache']);
        const j1 = parseJson161(b1.stdout);
        const k1 = diagKeys161(j1);
        if (!k1 || k1.length === 0) { fail2.push(`${name}:before-empty-or-bad`); continue; }
        const f = runMing(['fmt', fp]);
        if (f.code !== 0 || f.stderr !== '' || f.stdout === '' || f.stdout === src) {
          fail2.push(`${name}:fmt(code=${f.code},changed=${f.stdout !== src})`);
          continue;
        }
        fs.writeFileSync(fp, f.stdout, 'utf8');
        const a1 = runMing(['check', fp, '--json', '--no-cache']);
        const j2 = parseJson161(a1.stdout);
        const k2 = diagKeys161(j2);
        if (!(b1.code === a1.code && !!j1 && !!j2 && j1.ok === j2.ok && sameDiag161(k1, k2))) {
          fail2.push(`${name}:diag-drift(exit=${b1.code}/${a1.code},before=${k1.join('|')},after=${k2 ? k2.join('|') : 'null'})`);
        } else {
          fixtureOk++;
        }
        for (const d of j1.diagnostics) {
          if (d.severity === 'error') sawErr = true;
          if (d.severity === 'warning') sawWarn = true;
        }
        if (b1.code === 1) sawExit1 = true;
        if (b1.code === 0) sawExit0 = true;
      }
      check('v161.2:fmt 保留诊断——语料目录级 check --json --no-cache 格式化前后 exit 相等、诊断 {severity,code,message} 多重集合与顺序一致（忽略 file/line/col/span）；4 个含诊断非规范夹具（error M3002/M3029 + warning W3101/W3102；exit 0/1 均有）逐文件前后同集合',
        corpusShapeOk && corpusDiagOk && fail2.length === 0
          && fixtureOk === diagFixtures.length && sawErr && sawWarn && sawExit1 && sawExit0,
        `${corpusDiagInfo} fixtures=${fixtureOk}/${diagFixtures.length} sawErr=${sawErr} sawWarn=${sawWarn} sawExit1=${sawExit1} sawExit0=${sawExit0} fails=${fail2.length}: ${fail2.slice(0, 6).join(' | ')}`);
    }

    // ---- v161.3 解析往返（全语料 verifyRoundTrip + 再 lex/parse 零诊断 + 固定点） ----
    {
      const rtFail = [];
      const lexFail = [];
      let rtOk = 0, lexOk = 0;
      for (const item of corpus) {
        const rel = item.rel;
        const originalSrc = deform161(item.src);
        const formattedSrc = fs.readFileSync(cPath161(workRoot, item), 'utf8');
        try {
          const p = parse(rel, originalSrc);
          if (p.diags.length !== 0) {
            rtFail.push(`${rel}:parse-orig-diags=${p.diags.length}`);
          } else {
            const out = formatProgram(p.program.items, p.comments);
            if (out !== item.src) rtFail.push(`${rel}:formatProgram!=corpus-canonical`);
            if (out !== formattedSrc) rtFail.push(`${rel}:formatProgram!=CLI`);
            if (verifyRoundTrip(rel, originalSrc, out) !== true) rtFail.push(`${rel}:verify!=true`);
            if (verifyRoundTrip(rel, item.src, formattedSrc) !== true) rtFail.push(`${rel}:verify-pristine!=true`);
            rtOk++;
          }
        } catch (e) {
          rtFail.push(`${rel}:${e instanceof FmtError ? 'FmtError' : 'Error'}:${String(e && e.message).slice(0, 100)}`);
        }
        try {
          const lx = lex(rel, formattedSrc);
          if (!lx || !Array.isArray(lx.tokens) || lx.tokens.length < 2
            || lx.tokens[lx.tokens.length - 1].kind !== 'eof') {
            lexFail.push(`${rel}:lex-bad`);
            continue;
          }
          const p2 = parse(rel, formattedSrc);
          if (p2.diags.length !== 0) {
            lexFail.push(`${rel}:parse-diags=${p2.diags.length}`);
          } else {
            const out2 = formatProgram(p2.program.items, p2.comments);
            if (out2 !== formattedSrc) lexFail.push(`${rel}:refmt-drift`);
            else lexOk++;
          }
        } catch (e) {
          lexFail.push(`${rel}:${String(e && e.message).slice(0, 100)}`);
        }
      }
      check('v161.3:全语料解析往返——verifyRoundTrip(非规范原文→格式化结果 与 原文件→格式化结果)不抛 FmtError；进程内 formatProgram 与 CLI 输出逐字节一致(==仓库原文件)；格式化输出再 lex/parse 零诊断且再格式化固定点',
        corpusShapeOk && rtFail.length === 0 && lexFail.length === 0 && rtOk === corpusN && lexOk === corpusN,
        `corpus=${corpusN} rtOk=${rtOk} lexOk=${lexOk} rtFail=${rtFail.length}: ${rtFail.slice(0, 6).join(' | ')} lexFail=${lexFail.length}: ${lexFail.slice(0, 6).join(' | ')}`);
    }

    // ---- v161.4 运行确定性（6 个仅 io 示例 × 三腿 × 两次；2 个 check --json × 两次） ----
    {
      const DET161 = ['hello.ming', 'fib.ming', 'closures.ming', 'generics.ming', 'shapes.ming', 'traits.ming'];
      const detGuard = /\bstd\.(?:time|net|proc|rand|fs)\b|\bwith\s+[^{]*\b(?:time|net|proc|rand|host|fs|sync|async)\b|\bbrowser_auto\b|\bserve\s*\(|\blisten\s*\(/;
      const srcFail = [];
      for (const name of DET161) {
        const fp = path.join(ROOT, 'examples', name);
        if (!fs.existsSync(fp)) { srcFail.push(`${name}:missing`); continue; }
        const m = fs.readFileSync(fp, 'utf8').match(detGuard);
        if (m) srcFail.push(`${name}:nondet-token:${m[0]}`);
      }
      const legs161 = [['tree', ['--tree']], ['nowasm', ['--no-wasm']], ['default', []]];
      const runFail = [];
      let runs161 = 0, legRunsOk = 0;
      for (const name of DET161) {
        const fp = path.join(ROOT, 'examples', name);
        if (!fs.existsSync(fp)) continue;
        const legResults = [];
        for (const [leg, flags] of legs161) {
          const r1 = runMing(['run', fp, ...flags]);
          const r2 = runMing(['run', fp, ...flags]);
          runs161 += 2;
          if (r1.code === 0 && r2.code === 0 && r1.stdout.length > 0
            && r1.stdout === r2.stdout && r1.stderr === r2.stderr) {
            legRunsOk++;
          } else {
            runFail.push(`${name}/${leg}:code=${r1.code}/${r2.code},outSame=${r1.stdout === r2.stdout},errSame=${r1.stderr === r2.stderr},err=${String(r1.stderr).slice(0, 60)}`);
          }
          legResults.push([leg, r1]);
        }
        const [baseLeg, base] = legResults[0];
        for (const [leg, r] of legResults.slice(1)) {
          if (r.code !== base.code || r.stdout !== base.stdout || r.stderr !== base.stderr) {
            runFail.push(`${name}:leg-diff(${baseLeg} vs ${leg})`);
          }
        }
      }
      const checkDet = [];
      for (const name of ['hello.ming', 'traits.ming']) {
        const fp = path.join(ROOT, 'examples', name);
        const c1 = runMing(['check', fp, '--json', '--no-cache']);
        const c2 = runMing(['check', fp, '--json', '--no-cache']);
        const j = parseJson161(c1.stdout);
        if (c1.code === 0 && c2.code === 0 && c1.stdout === c2.stdout && c1.stderr === c2.stderr
          && c1.stderr === '' && !!j && j.ok === true && Array.isArray(j.diagnostics)) {
          checkDet.push(name);
        } else {
          runFail.push(`check/${name}:code=${c1.code}/${c2.code},outSame=${c1.stdout === c2.stdout},errSame=${c1.stderr === c2.stderr}`);
        }
      }
      check('v161.4:运行确定性——6 个仅 io 示例(hello/fib/closures/generics/shapes/traits；静态守卫无 time/rand/net/host/fs/proc/browser/serve/listen)三腿(--tree/--no-wasm/默认)各跑两次 stdout/stderr/exit 逐字节相同且跨腿一致；hello 与 traits 的 check --json --no-cache 两次 stdout/stderr/exit 逐字节相同',
        srcFail.length === 0 && runFail.length === 0
          && legRunsOk === DET161.length * 3 && runs161 === DET161.length * 3 * 2 && checkDet.length === 2,
        `legsOk=${legRunsOk}/${DET161.length * 3} runs=${runs161} checkDet=${checkDet.join(',')} srcFail=${srcFail.join('|')} fails=${runFail.length}: ${runFail.slice(0, 8).join(' | ')}`);
    }
  } finally {
    try { fs.rmSync(D161, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
  }
}

