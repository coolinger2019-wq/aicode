// tests/docs_check.mjs — 文档数字漂移防护(plan §4.15 T4.4;零依赖,轻量一致性,不跑套件)。
//
// 目的:文档里的数字与"单一事实来源"一致——说的和写的一样。任一不符 → exit 1,
// 输出"哪个文件哪个数字错了"(file:line + 期望值 + 实际值)。CI 每次推送都跑。
//
// 校验项(单一事实来源):
// 1. 版本三处一致:package.json version == bin/ming.js VERSION == GUIDE.md 头部 **版本:vX.Y.Z**;
// 2. README 三语版"最新版本号"一致(单一事实来源 = package.json):
//    a) 状态表"当前版本/Current version"行(2026-11-20 首跑即抓到 v0.89.0 预存漂移三处——
//       本检查存在的理由,架构师裁决维持强制);
//    b) 版本历史表首条 vN(README.md / README.en.md;README.plain.md 无历史表,如实跳过);
// 3. 自举工具数:tools/*.ming 实际文件数 vs README 状态表"**N 个**"断言
//    (README.md / README.plain.md;README.en.md 无工具计数行、GUIDE.md 只载历史修订
//    条目——历史条目如"共 12 个"是版本快照不是当前断言,校验会误报,故不纳入);
// 4. 能力矩阵计数:docs/capabilities.md 判定列 ✅/🟡/❌ 行数 == 42/14/3
//    (数字来源:2026-11-19 架构师复核,capabilities.md 尾注 2026-11-18 复算同口径;v1.2 契约桥行使 🟡 10→11;v1.9 参数化效果行使 🟡 11→12;矩阵行变更必须同步此处);
// 5. README 版本历史表首行版本 == package.json version(README.md / README.en.md);
// 6. AGENTS.md 头部锚定(ADR-017 §5 配套;plan §4.26 观察四"人工提醒"机制化,维护者指令 2026-11-28):
//    a) §1 头部版本行「（当前 vX.Y.Z，1.0 已正式发布）」↔ package.json version;
//    b) §3 套件行「回归套件（N 项，含各版本分节 §1..§M；…）」的 N 与 §M ↔ README.md 回归测试行
//       「| 回归测试 | **N 项全绿**(§1–§M;每次全量运行) |」(两文件措辞不同——全角叙述 vs 表格、§1..§ vs §1–§,
//       数字必须一致)。窄范围纪律:只校验这三处数字,不扩展到整个头部(维护者明示"范围窄、误报低");
//       README.en.md/README.plain.md 的同义行不纳入。
// 7. 版本链头锚定(维护者指令 2026-12-11;防"版本行升了、修订链首没升"的头部漂移):
//    a) AGENTS.md §10 状态链首「v1.00.0 GA → vY」的 Y ↔ package.json version;
//    b) GUIDE.md 头部「**版本:vX** · **vY …」链首第一段 Y ↔ 版本行 X ↔ package.json version
//       (X 由第 1 项独立校验;本项锁定 X == Y == package.json,失败即头部链首未同步)。
// 8. 文档预算门禁(plan.md §23 Wave 1 A6):docs/quickref.md ≤400 行且必含语言骨架关键词
//    (效果系统/match/Result/Option/std./Untrusted/诊断码/test);AGENTS.md ≤160 行。
//    行数口径与 wc -l 一致(换行符计数);超限 fail 给出行数与上限,文件缺失单独具名。
// 9. std API 元数据覆盖(plan.md §23 Wave 1 A5):src/stdmeta.js 的 STD_META 与
//    src/checker.js 的 STD_MODULES 模块/函数集合一一对应(无缺无多),且每个函数
//    panics/cost 为非空字符串(ming api 的元数据来源;缺一条则「ming api」输出不完整)。
// 10. 已知缺陷台账(docs/known-defects.json;§159):validateKnownDefects(ROOT)(tests/known_defects.mjs)
//     校验 schema/id 唯一/状态与严重度/必填字段/fixed 的 §N 引用存在于 tests/run.mjs/
//     documented-limit 有 docs/open·deferred 有 ruling;失败逐条报码。
// 11. 支持矩阵新鲜度(docs/support-matrix.md 头部版本/生成时间):前 40 行 **Ming**:vX 的 X
//     ↔ package.json version;**生成时间**:YYYY-MM-DD 格式存在(只校验格式,不与挂钟比新旧)。
// 12. 计划归位与快照状态:docs/plan.md 前 20 行 当前版本：**vX** 的 X ↔ package.json version +
//     分工注记(docs/plan.md = 计划台账;根 plan.md = 执行弧线记录);docs/plan.md 含
//     [improvement-plan.md](improvement-plan.md) 链接且 docs/improvement-plan.md 存在非空;
//     docs/coverage-baseline.md 前 20 行含“状态：当前全量基线（v<pkgVersion>…”或“状态：历史快照”
//     二态之一(P1-2 起刷新为当前基线时锚定 package.json version,未重测时可显式标历史;旧“历史快照”
//     字样不算);docs/bench-vs-baselines.md 前 20 行仍必须含“状态：历史快照”。成功仅计一次 pass。
// 13. 治理文件与包元数据:SECURITY.md/CONTRIBUTING.md/CHANGELOG.md 存在且非空;
//     CHANGELOG.md 含 v<pkgVersion>;SECURITY.md 含 docs/threat-model.md;README.md 含
//     SECURITY.md 与 CONTRIBUTING.md;package.json.repository.url === 仓库 URL 且 files 含
//     'bin/'、'src/';所有读取先 existsSync 守卫,失败走 fail 不崩溃,成功仅计一次 pass。
//
// 明确不校验(轻量一致性边界):文档数字与实际套件数的一致(需 6 分钟套件,CI 全量回归另行保证——
// 第 6 项只保证 AGENTS/README 两处文档互一致)、coverage/bench 数字(随复测漂移,属 T5.1 口径)、
// 诊断码总数(随版本增长,无稳定断言)。

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateKnownDefects } from './known_defects.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const errors = [];
let passCount = 0;

function pass(msg) {
  passCount++;
  console.log(`  ✓ ${msg}`);
}

// 失败:输出"哪个文件哪个数字错了"
function fail(file, line, what, expected, actual) {
  const at = line ? `${file}:${line}` : file;
  errors.push(`${at} ${what}:期望 ${expected},实际 ${actual}`);
  console.error(`  ✗ ${at} ${what}:期望 ${expected},实际 ${actual}`);
}

// 失败(自定义整句):链头类断言要求消息本身承载"链首 vY ≠ 版本行 vX/pkg vZ"三值对照
function failRaw(msg) {
  errors.push(msg);
  console.error(`  ✗ ${msg}`);
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

// 在文本中按行找第一个匹配,返回 { line(1 起), match } 或 null
function firstMatch(text, re) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (m) return { line: i + 1, match: m };
  }
  return null;
}

// ---------- 1. 版本三处一致 ----------
function checkVersions(pkgVersion) {
  console.log('[1] 版本三处一致(package.json == bin/ming.js VERSION == GUIDE 头部)');
  // bin/ming.js VERSION
  const bin = read(path.join('bin', 'ming.js'));
  const binM = bin.match(/^export const VERSION = '(\d+\.\d+\.\d+(?:-[0-9A-Za-z.\-]+)?)';$/m);
  if (!binM) {
    fail('bin/ming.js', null, 'VERSION 声明', `export const VERSION = '${pkgVersion}';`, '未找到 VERSION 声明(或格式漂移)');
  } else if (binM[1] !== pkgVersion) {
    fail('bin/ming.js', firstMatch(bin, /^export const VERSION = /m).line, 'VERSION', pkgVersion, binM[1]);
  } else {
    pass(`bin/ming.js VERSION = ${binM[1]}`);
  }
  // GUIDE 头部 **版本:vX.Y.Z**
  const guide = read('GUIDE.md');
  const guideM = firstMatch(guide, /^\*\*版本:v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.\-]+)?)\*\*/);
  if (!guideM) {
    fail('GUIDE.md', 1, '头部版本标注', `**版本:v${pkgVersion}**`, '未找到 `**版本:v…**`');
  } else if (guideM.match[1] !== pkgVersion) {
    fail('GUIDE.md', guideM.line, '头部版本标注', `v${pkgVersion}`, `v${guideM.match[1]}`);
  } else {
    pass(`GUIDE.md 头部 = v${guideM.match[1]}`);
  }
  // GUIDE 头部链首第一段「**版本:vX** · **vY …」——修订记录"最新在上"约定,链首 Y 与版本行 X、
  // package.json 三方一致(2026-12-11 维护者指令:版本行升了而修订链首没升 = 头部漂移)
  const guideChain = firstMatch(guide, /^\*\*版本:v([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.\-]+)?)\*\* · \*\*v([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.\-]+)?) /);
  if (!guideChain) {
    fail('GUIDE.md', guideM ? guideM.line : 1, '头部链首未找到(**版本:vX** · **vY …)', `**版本:v${pkgVersion}** · **v${pkgVersion} `, '行缺失或格式漂移');
  } else {
    const [, gx, gy] = guideChain.match;
    if (gx !== pkgVersion || gy !== pkgVersion) {
      failRaw(`GUIDE.md:${guideChain.line} 头部链首 v${gy} ≠ 版本行 v${gx}/package.json v${pkgVersion}`);
    } else {
      pass(`GUIDE.md:${guideChain.line} 头部链首 = v${gy}(版本行 v${gx},package.json 锚定)`);
    }
  }
}

// ---------- 2 + 5. README 版本号一致性(状态表当前版本 + 历史表首条) ----------
function checkReadmeVersions(pkgVersion) {
  console.log('[2] README 三语版最新版本号一致(状态表当前版本 + 历史表首条 vs package.json)');
  const files = ['README.md', 'README.en.md', 'README.plain.md'];
  for (const f of files) {
    const text = read(f);
    // a) 状态表"当前版本/Current version"行
    const cur = firstMatch(text, /^\|\s*(?:当前版本|Current version)\s*\|\s*\*\*v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.\-]+)?)\*\*/);
    if (!cur) {
      fail(f, null, '状态表当前版本行', `**v${pkgVersion}**`, '未找到(表格行缺失或格式漂移)');
    } else if (cur.match[1] !== pkgVersion) {
      fail(f, cur.line, '状态表当前版本', `v${pkgVersion}`, `v${cur.match[1]}`);
    } else {
      pass(`${f}:${cur.line} 当前版本 = v${cur.match[1]}`);
    }
    // b) 版本历史表首条 vN(plain 版无历史表,如实跳过)
    const hist = firstMatch(text, /^\|\s*v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.\-]+)?)\s*\|/);
    if (hist) {
      if (hist.match[1] !== pkgVersion) {
        fail(f, hist.line, '版本历史表首条', `v${pkgVersion}`, `v${hist.match[1]}`);
      } else {
        pass(`${f}:${hist.line} 历史表首条 = v${hist.match[1]}`);
      }
    } else if (f === 'README.plain.md') {
      pass(`${f} 无版本历史表(人话版口径,跳过首条校验)`);
    } else {
      fail(f, null, '版本历史表首条', `| v${pkgVersion} | …`, '未找到版本历史表行');
    }
  }
}

// ---------- 3. 自举工具数 ----------
function checkToolCount() {
  console.log('[3] 自举工具数(tools/*.ming 实际文件数 vs README 断言)');
  const toolsDir = path.join(ROOT, 'tools');
  const count = fs.readdirSync(toolsDir).filter((f) => f.endsWith('.ming')).length;
  pass(`tools/*.ming 实际 ${count} 个`);
  // README.md 状态表:| 自举工具 | **18 个**(Ming 自写;…) |
  const readme = read('README.md');
  const rm = firstMatch(readme, /^\|\s*自举工具\s*\|\s*\*\*(\d+)\s*个\*\*/);
  if (!rm) {
    fail('README.md', null, '状态表自举工具计数断言', `**${count} 个**`, '未找到(行缺失或格式漂移)');
  } else if (Number(rm.match[1]) !== count) {
    fail('README.md', rm.line, '自举工具数', count, rm.match[1]);
  } else {
    pass(`README.md:${rm.line} 断言 = ${rm.match[1]} 个`);
  }
  // README.plain.md:| 自举工具 | 18 个工具是用 Ming 自己写的… |
  const plain = read('README.plain.md');
  const pm = firstMatch(plain, /^\|\s*自举工具\s*\|\s*(\d+)\s*个工具/);
  if (!pm) {
    fail('README.plain.md', null, '状态表自举工具计数断言', `${count} 个工具`, '未找到(行缺失或格式漂移)');
  } else if (Number(pm.match[1]) !== count) {
    fail('README.plain.md', pm.line, '自举工具数', count, pm.match[1]);
  } else {
    pass(`README.plain.md:${pm.line} 断言 = ${pm.match[1]} 个`);
  }
  // README.en.md / GUIDE.md 无当前计数断言(见文件头注)——如实登记,不校验
  console.log('  · README.en.md / GUIDE.md 无"当前工具数"断言(载于文件头注):不校验');
}

// ---------- 4. 能力矩阵计数 ----------
const CAP_EXPECT = { ok: 42, partial: 14, missing: 3 }; // 来源:2026-11-19 架构师复核(capabilities 尾注 2026-11-18 复算同口径)+ v1.2 契约桥行(🟡,56 行口径)+ v1.9 参数化效果行(🟡,ADR-021)+ v1.20 async 行(🟡,ADR-029)+ v1.21 宿主 Future 桥行(🟡,ADR-030;矩阵行变更必须同步此处)

function checkCapabilityCounts() {
  console.log(`[4] 能力矩阵判定列计数(docs/capabilities.md == ${CAP_EXPECT.ok}✅ ${CAP_EXPECT.partial}🟡 ${CAP_EXPECT.missing}❌)`);
  const text = read(path.join('docs', 'capabilities.md'));
  const counts = { '✅': 0, '🟡': 0, '❌': 0 };
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('|')) continue;
    const fields = lines[i].split('|');
    if (fields.length < 4) continue;
    const verdict = fields[2].trim();
    if (verdict === '判定' || /^-+$/.test(verdict)) continue; // 表头/分隔行
    if (verdict in counts) counts[verdict]++;
  }
  const pairs = [['✅', CAP_EXPECT.ok, counts['✅']], ['🟡', CAP_EXPECT.partial, counts['🟡']], ['❌', CAP_EXPECT.missing, counts['❌']]];
  for (const [sym, want, got] of pairs) {
    if (got !== want) {
      fail('docs/capabilities.md', null, `判定列 ${sym} 行数`, want, got);
    } else {
      pass(`${sym} = ${got}`);
    }
  }
}

// ---------- 6. AGENTS.md 头部锚定(ADR-017 §5;plan §4.26 观察四机制化) ----------
// 一条窄检查,三个子断言(a 版本 / b1 套件数 N / b2 分节上限 §M)。真值:package.json + README.md 回归测试行。
function checkAgentsHeader(pkgVersion) {
  console.log('[6] AGENTS.md 头部锚定(§1 版本行 ↔ package.json;§3 套件行 N/§M ↔ README.md 回归测试行;README.plain 测试数)');
  const readmePlain = read("README.plain.md");
  const SYNC = '版本发布时 AGENTS §1/§3 需同步(plan §4.26 观察四;ADR-017 §5)';
  const agents = read('AGENTS.md');
  // a) §1 头部版本行「（当前 vX.Y.Z，1.0 已正式发布）」——真值 = package.json version
  const vm = firstMatch(agents, /（当前 v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.\-]+)?)，/);
  if (!vm) {
    fail('AGENTS.md', null, `§1 头部版本行未找到(${SYNC})`, `（当前 v${pkgVersion}，1.0 已正式发布）`, '行缺失或措辞漂移');
  } else if (vm.match[1] !== pkgVersion) {
    fail('AGENTS.md', vm.line, `头部版本 v${vm.match[1]} ≠ package.json v${pkgVersion}——${SYNC}`, `v${pkgVersion}`, `v${vm.match[1]}`);
  } else {
    pass(`AGENTS.md:${vm.line} §1 头部版本 = v${vm.match[1]}(package.json 锚定)`);
  }
  // b) §3 套件行「回归套件（N 项，含各版本分节 §1..§M；…）」——真值 = README.md 回归测试行(锚定源先取)
  const readme = read('README.md');
  const rm = firstMatch(readme, /^\|\s*回归测试\s*\|\s*\*\*(\d+) 项全绿\*\*\(§1[–—-]§?(\d+)/);
  if (!rm) {
    fail('README.md', null, '回归测试行未找到(AGENTS §3 套件行的锚定源;ADR-017 §5)', '| 回归测试 | **N 项全绿**(§1–§M;…) |', '行缺失或措辞漂移');
    return;
  }
  const am = firstMatch(agents, /回归套件（(\d+) 项，含各版本分节 §1\.\.§(\d+)/);
  if (!am) {
    fail('AGENTS.md', null, `§3 套件行未找到(锚定 README.md:${rm.line} 回归测试行;${SYNC})`, `回归套件（${rm.match[1]} 项，含各版本分节 §1..§${rm.match[2]}；…）`, '行缺失或措辞漂移');
    return;
  }
  // b1) 套件数 N
  if (Number(am.match[1]) !== Number(rm.match[1])) {
    fail('AGENTS.md', am.line, `套件数 N ${am.match[1]} ≠ README.md:${rm.line} 回归行 ${rm.match[1]}——套件扩容时 AGENTS §3 需同步(ADR-017 §5;plan §4.26 观察四)`, `${rm.match[1]} 项`, `${am.match[1]} 项`);
  } else {
    pass(`AGENTS.md:${am.line} §3 套件数 N = ${am.match[1]}(README.md:${rm.line} 回归测试行锚定)`);
  }
  // b2) 分节上限 §M
  if (Number(am.match[2]) !== Number(rm.match[2])) {
    fail('AGENTS.md', am.line, `分节上限 §${am.match[2]} ≠ README.md:${rm.line} 回归行 §${rm.match[2]}——新增分节时 AGENTS §3 需同步(ADR-017 §5;plan §4.26 观察四)`, `§1..§${rm.match[2]}`, `§1..§${am.match[2]}`);
  } else {
    pass(`AGENTS.md:${am.line} §3 分节上限 = §${am.match[2]}(README.md:${rm.line} 回归测试行锚定)`);

  // b3) README.plain.md「自动测试 | **N 项全部通过**」↔ README.md 回归测试行 N(复核 MINOR-2 盲区收口)
  const pm = firstMatch(readmePlain || '', /^\|\s*自动测试\s*\|\s*\*\*(\d+) 项全部通过\*\*/);
  if (!pm) {
    fail('README.plain.md', null, '自动测试行未找到(锚定 README.md 回归测试行)', '| 自动测试 | **N 项全部通过** |', '行缺失或措辞漂移');
  } else if (pm.match[1] !== rm.match[1]) {
    fail('README.plain.md', pm.line, `自动测试 ${pm.match[1]} ≠ README.md:${rm.line} 回归测试行 ${rm.match[1]}(${SYNC})`, `| 自动测试 | **${rm.match[1]} 项全部通过** |`, `实际 ${pm.match[1]}`);
  } else {
    pass(`README.plain.md:${pm.line} 自动测试 N = ${pm.match[1]}(README.md:${rm.line} 锚定)`);
  }
  }
}

// ---------- 7. AGENTS.md §10 状态链头(维护者指令 2026-12-11) ----------
// §10 当前状态链「v1.00.0 GA → vX」的最新段即当前版本;真值 = package.json。
function checkAgentsStatusChain(pkgVersion) {
  console.log('[7] AGENTS.md §10 状态链头锚定(链首「v1.00.0 GA → vX」↔ package.json)');
  const agents = read('AGENTS.md');
  const m = firstMatch(agents, /^- \*\*v1\.00\.0 GA → v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.\-]+)?)\*\*/m);
  if (!m) {
    fail('AGENTS.md', null, '§10 状态链头未找到(v1.00.0 GA → vX)', `v1.00.0 GA → v${pkgVersion}`, '行缺失或格式漂移');
  } else if (m.match[1] !== pkgVersion) {
    failRaw(`AGENTS.md:${m.line} §10 状态链头 v${m.match[1]} ≠ package.json v${pkgVersion}(§10 未同步)`);
  } else {
    pass(`AGENTS.md:${m.line} §10 状态链头 = v${m.match[1]}(package.json 锚定)`);
  }
}

// ---------- 8. 文档预算门禁(plan.md §23 Wave 1 A6) ----------
// 速查单文件 ≤400 行、AGENTS.md ≤160 行;速查必须覆盖语言骨架关键词(缺一节即失败)。
const DOC_BUDGETS = [
  { file: 'docs/quickref.md', max: 400 },
  { file: 'AGENTS.md', max: 160 },
];
const QUICKREF_KEYS = ['效果系统', 'match', 'Result', 'Option', 'std.', 'Untrusted', '诊断码', 'test'];

// 与 wc -l 同口径(换行符个数;无尾换行的最后一行也计 1 行)
function lineCount(text) {
  if (text === '') return 0;
  const nl = (text.match(/\n/g) || []).length;
  return text.endsWith('\n') ? nl : nl + 1;
}

function checkDocBudgets() {
  console.log('[8] 文档预算门禁(plan.md §23 Wave 1 A6:速查 ≤400 行 / AGENTS ≤160 行 / 速查关键词)');
  for (const { file, max } of DOC_BUDGETS) {
    const abs = path.join(ROOT, file);
    if (!fs.existsSync(abs)) {
      fail(file, null, '文档预算门禁', `文件存在且 ≤${max} 行`, '文件不存在');
      continue;
    }
    const text = read(file);
    const n = lineCount(text);
    if (n > max) {
      fail(file, null, '行数预算', `≤ ${max} 行`, `${n} 行(超出 ${n - max} 行)`);
    } else {
      pass(`${file} 行数 = ${n}(≤ ${max})`);
    }
    if (file === 'docs/quickref.md') {
      const missing = QUICKREF_KEYS.filter((k) => !text.includes(k));
      if (missing.length > 0) {
        fail(file, null, '速查关键词覆盖', `包含 ${QUICKREF_KEYS.join(' / ')}`, `缺少 ${missing.join(' / ')}`);
      } else {
        pass(`${file} 关键词覆盖 = ${QUICKREF_KEYS.length}/${QUICKREF_KEYS.length}`);
      }
    }
  }
}

async function checkStdMeta() {
  console.log('[9] std API 元数据覆盖(plan.md §23 Wave 1 A5:stdmeta ↔ STD_MODULES;panics/cost 非空)');
  const { STD_MODULES } = await import('../src/checker.js');
  const { STD_META } = await import('../src/stdmeta.js');
  const mods = Object.keys(STD_MODULES);
  const metaMods = Object.keys(STD_META);
  const missMod = mods.filter((m) => !STD_META[m]);
  const extraMod = metaMods.filter((m) => !STD_MODULES[m]);
  if (missMod.length || extraMod.length) {
    fail('src/stdmeta.js', null, 'STD_META 模块集合 ↔ STD_MODULES',
      `模块集合一致(${mods.length} 个)`,
      `缺 ${missMod.join(',') || '无'};多 ${extraMod.join(',') || '无'}`);
  } else {
    pass(`src/stdmeta.js 模块覆盖 = ${mods.length}/${mods.length}(与 STD_MODULES 一致)`);
  }
  const miss = [], extra = [], empty = [];
  for (const m of mods) {
    if (!STD_META[m] || !STD_MODULES[m]) continue;
    const sf = STD_MODULES[m].fns.map((f) => f.name);
    const mf = Object.keys(STD_META[m]);
    for (const n of sf) if (!mf.includes(n)) miss.push(m + '.' + n);
    for (const n of mf) if (!sf.includes(n)) extra.push(m + '.' + n);
    for (const n of sf) {
      const e = STD_META[m][n];
      if (!e || typeof e.panics !== 'string' || !e.panics.trim()
        || typeof e.cost !== 'string' || !e.cost.trim()) empty.push(m + '.' + n);
    }
  }
  const total = mods.reduce((a, m) => a + STD_MODULES[m].fns.length, 0);
  if (miss.length || extra.length) {
    fail('src/stdmeta.js', null, 'STD_META 函数集合 ↔ STD_MODULES',
      '函数集合一一对应(无缺无多)',
      `缺 ${miss.length} 个(${miss.slice(0, 5).join(',')}${miss.length > 5 ? '…' : ''});多 ${extra.length} 个(${extra.slice(0, 5).join(',')}${extra.length > 5 ? '…' : ''})`);
  } else {
    pass(`src/stdmeta.js 函数覆盖 = ${total}/${total}(无缺无多)`);
  }
  if (empty.length) {
    fail('src/stdmeta.js', null, 'STD_META panics/cost 非空',
      `全部 ${total} 个函数 panics/cost 为非空字符串`,
      `${empty.length} 个为空/缺失:${empty.slice(0, 5).join(',')}`);
  } else {
    pass(`src/stdmeta.js panics/cost 非空 = ${total}/${total}`);
  }
}

// ---------- 10. 已知缺陷台账(docs/known-defects.json;§159) ----------
function checkKnownDefects() {
  console.log('[10] 已知缺陷台账(docs/known-defects.json ↔ tests/known_defects.mjs 校验器;§159)');
  const r = validateKnownDefects(ROOT);
  if (!r.ok) {
    const detail = r.errors.slice(0, 5).map((e) => `${e.code}${e.id ? ' [' + e.id + ']' : ''}: ${e.message}`).join('; ');
    fail('docs/known-defects.json', null, '台账校验', 'ok', `${r.errors.length} 条错误:${detail}`);
  } else {
    const c = r.counts;
    pass(`docs/known-defects.json 台账校验 = ${c.total} items(open=${c.open} fixed=${c.fixed} documented-limit=${c['documented-limit']} deferred=${c.deferred} wontfix=${c.wontfix};§N 引用存在于 tests/run.mjs)`);
  }
}

// ---------- 11. 支持矩阵新鲜度(docs/support-matrix.md 头部版本/生成时间) ----------
// 矩阵由 tests/support_matrix/run.mjs --write 生成;头部 **Ming**:vX 必须等于 package.json version,
// **生成时间**:YYYY-MM-DD 必须存在(只校验格式,不与挂钟比新旧——确定性)。
function checkSupportMatrixFreshness(pkgVersion) {
  console.log('[11] 支持矩阵新鲜度(docs/support-matrix.md 头部版本/生成时间)');
  const file = 'docs/support-matrix.md';
  if (!fs.existsSync(path.join(ROOT, file))) {
    fail(file, null, '支持矩阵新鲜度', `文件存在且头部含 **Ming**:v${pkgVersion} + **生成时间**:YYYY-MM-DD`, '文件不存在');
    return;
  }
  const head = read(file).split('\n').slice(0, 40).join('\n');
  const verM = firstMatch(head, /^\*\*Ming\*\*:v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.\-]+)?)(?=\s|$)/);
  const dateM = firstMatch(head, /^\*\*生成时间\*\*:(\d{4}-\d{2}-\d{2})/);
  let ok = true;
  if (!verM) {
    fail(file, null, '矩阵版本行(**Ming**:v…)', `**Ming**:v${pkgVersion} …`, '前 40 行未找到(缺失或格式漂移)');
    ok = false;
  } else if (verM.match[1] !== pkgVersion) {
    fail(file, verM.line, '矩阵版本', `v${pkgVersion}`, `v${verM.match[1]}`);
    ok = false;
  }
  if (!dateM) {
    fail(file, null, '矩阵生成时间行(**生成时间**:YYYY-MM-DD)', '**生成时间**:YYYY-MM-DD', '前 40 行未找到(缺失或格式漂移)');
    ok = false;
  }
  if (ok) {
    pass(`${file}:${verM.line} Ming v${verM.match[1]} + ${file}:${dateM.line} 生成时间 ${dateM.match[1]}(package.json 锚定)`);
  }
}

// ---------- 12. 计划归位与快照状态(docs/plan.md 头部版本/分工/改进计划链接;快照状态标记) ----------
// 覆盖率基线二态(P1-2):当前全量基线须标“状态：当前全量基线（v<pkgVersion>…”且版本 ↔ package.json,
// 未重测时显式标“状态：历史快照”;bench 快照仍必须标“状态：历史快照”,避免与当前版本混用。
function checkPlanAndSnapshotStatus(pkgVersion) {
  console.log('[12] 计划归位与快照状态(docs/plan.md 头部版本/分工/改进计划链接;覆盖率基线当前/历史二态 + 基准快照历史标注)');
  let ok = true;
  const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

  // (a) docs/plan.md 前 20 行 当前版本：**vX** ↔ package.json version + 分工注记
  const planFile = 'docs/plan.md';
  if (!exists(planFile)) {
    fail(planFile, null, '计划台账头部', `存在且前 20 行含 当前版本：**v${pkgVersion}** + 分工注记`, '文件不存在');
    ok = false;
  } else {
    const planText = read(planFile);
    const planHead = planText.split('\n').slice(0, 20).join('\n');
    const verRe = /当前版本：\*\*v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.\-]+)?)\*\*/;
    const vm = firstMatch(planHead, verRe);
    if (!vm) {
      fail(planFile, null, '头部当前版本', `当前版本：**v${pkgVersion}**`, '前 20 行未找到(缺失或格式漂移)');
      ok = false;
    } else if (vm.match[1] !== pkgVersion) {
      fail(planFile, vm.line, '头部当前版本', `**v${pkgVersion}**`, `**v${vm.match[1]}**`);
      ok = false;
    }
    const div = firstMatch(planHead, /分工[^：\n]*：docs\/plan\.md = 计划台账/);
    if (!div) {
      fail(planFile, null, '头部分工注记', '分工：docs/plan.md = 计划台账；根 plan.md = 执行弧线记录', '前 20 行未找到');
      ok = false;
    }
    // (b) docs/plan.md 含 improvement-plan.md 链接
    const link = firstMatch(planText, /\[(?:docs\/)?improvement-plan\.md\]\(improvement-plan\.md\)/);
    if (!link) {
      fail(planFile, null, '改进计划链接', '[improvement-plan.md](improvement-plan.md)', '未找到链接');
      ok = false;
    }
  }

  // (b) docs/improvement-plan.md 存在且非空
  const planDoc = 'docs/improvement-plan.md';
  if (!exists(planDoc)) {
    fail(planDoc, null, '改进计划文档', '存在且非空', '文件不存在');
    ok = false;
  } else {
    const t = read(planDoc);
    if (!t.trim()) {
      fail(planDoc, null, '改进计划文档', '存在且非空', '文件为空');
      ok = false;
    }
  }

  // (c) 覆盖率基线二态(P1-2):前 20 行含“状态：当前全量基线（v<pkgVersion>，…”或“状态：历史快照”
  //     (旧“历史快照”字样不算);bench 快照仍只接受“状态：历史快照”。
  const coverageFile = 'docs/coverage-baseline.md';
  const benchFile = 'docs/bench-vs-baselines.md';
  const escVer = pkgVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const curStatusRe = new RegExp(`状态：当前全量基线（v${escVer}(?=[，,）)])`);
  const curExpect = `前 20 行含「状态：当前全量基线（v${pkgVersion}，…」或「状态：历史快照」`;
  if (!exists(coverageFile)) {
    fail(coverageFile, null, '快照状态标注', `文件存在且${curExpect}`, '文件不存在');
    ok = false;
  } else {
    const head = read(coverageFile).split('\n').slice(0, 20).join('\n');
    if (!curStatusRe.test(head) && !head.includes('状态：历史快照')) {
      fail(coverageFile, null, '快照状态标注', curExpect, '两者均未找到（旧「历史快照」字样不算）');
      ok = false;
    }
  }
  if (!exists(benchFile)) {
    fail(benchFile, null, '快照状态标注', '文件存在且前 20 行含「状态：历史快照」', '文件不存在');
    ok = false;
  } else {
    const head = read(benchFile).split('\n').slice(0, 20).join('\n');
    if (!head.includes('状态：历史快照')) {
      fail(benchFile, null, '快照状态标注', '前 20 行含「状态：历史快照」', '未找到（旧「历史快照」字样不算）');
      ok = false;
    }
  }

  if (ok) {
    pass(`docs/plan.md 头部版本 = v${pkgVersion} + 分工注记 + improvement-plan 链接(文档非空)+ 覆盖率基线状态(当前 v${pkgVersion} 或历史快照)+ 基准快照历史标记`);
  }
}

// ---------- 13. 治理文件与包元数据(SECURITY/CONTRIBUTING/CHANGELOG + package.json) ----------
// 三文件存在且非空;CHANGELOG 含 v<pkgVersion>;SECURITY 指向 docs/threat-model.md;
// README.md 链接 SECURITY.md 与 CONTRIBUTING.md;package.json repository.url 与 files 含 bin//src/。
function checkGovernanceArtifacts(pkgVersion) {
  console.log('[13] 治理文件与包元数据(SECURITY/CONTRIBUTING/CHANGELOG + package.json repository/files)');
  let ok = true;
  const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

  // (a) 三文件存在且非空
  for (const f of ['SECURITY.md', 'CONTRIBUTING.md', 'CHANGELOG.md']) {
    if (!exists(f)) {
      fail(f, null, '治理文件', '存在且非空', '文件不存在');
      ok = false;
    } else if (!read(f).trim()) {
      fail(f, null, '治理文件', '存在且非空', '文件为空');
      ok = false;
    }
  }

  // (b) CHANGELOG.md 含当前版本号
  if (exists('CHANGELOG.md')) {
    const cl = read('CHANGELOG.md');
    if (!cl.includes(`v${pkgVersion}`)) {
      fail('CHANGELOG.md', null, '当前版本条目', `含 v${pkgVersion}`, '未找到当前版本号');
      ok = false;
    }
  }

  // (c) SECURITY.md 指向威胁模型
  if (exists('SECURITY.md')) {
    const sec = read('SECURITY.md');
    if (!sec.includes('docs/threat-model.md')) {
      fail('SECURITY.md', null, '威胁模型链接', '含 docs/threat-model.md', '未找到');
      ok = false;
    }
  }

  // (d) README.md 链接 SECURITY.md 与 CONTRIBUTING.md
  if (!exists('README.md')) {
    fail('README.md', null, '治理文件链接', '含 SECURITY.md 与 CONTRIBUTING.md', '文件不存在');
    ok = false;
  } else {
    const rm = read('README.md');
    for (const f of ['SECURITY.md', 'CONTRIBUTING.md']) {
      if (!rm.includes(f)) {
        fail('README.md', null, '治理文件链接', `含 ${f}`, '未找到');
        ok = false;
      }
    }
  }

  // (e) package.json 元数据
  if (!exists('package.json')) {
    fail('package.json', null, '包元数据', 'repository.url 与 files 含 bin//src/', '文件不存在');
    ok = false;
  } else {
    let p = null;
    try {
      p = JSON.parse(read('package.json'));
    } catch (e) {
      fail('package.json', null, 'JSON 解析', '合法 JSON', String((e && e.message) || e));
      ok = false;
    }
    if (p) {
      const wantUrl = 'https://github.com/coolinger2019-wq/aicode.git';
      if (!p.repository || p.repository.url !== wantUrl) {
        fail('package.json', null, 'repository.url', wantUrl, (p.repository && p.repository.url) || '缺失');
        ok = false;
      }
      if (!Array.isArray(p.files) || !p.files.includes('bin/') || !p.files.includes('src/')) {
        fail('package.json', null, 'files', "数组含 'bin/' 与 'src/'",
          !Array.isArray(p.files) ? '缺失/非数组' : `[${p.files.join(', ')}]`);
        ok = false;
      }
    }
  }

  if (ok) {
    pass(`治理文件 3/3(SECURITY/CONTRIBUTING/CHANGELOG 含 v${pkgVersion})+ SECURITY→docs/threat-model.md + README.md 链接 + package.json repository/files`);
  }
}

// ---------- 主流程 ----------
const pkg = JSON.parse(read('package.json'));
const pkgVersion = pkg.version;
console.log(`docs_check — 文档数字漂移防护(单一事实来源:package.json v${pkgVersion})`);
console.log('');
checkVersions(pkgVersion);
console.log('');
checkReadmeVersions(pkgVersion);
console.log('');
checkToolCount();
console.log('');
checkCapabilityCounts();
console.log('');
checkAgentsHeader(pkgVersion);
console.log('');
checkAgentsStatusChain(pkgVersion);
console.log('');
checkDocBudgets();
console.log('');
await checkStdMeta();
console.log('');
checkKnownDefects();
console.log('');
checkSupportMatrixFreshness(pkgVersion);
console.log('');
checkPlanAndSnapshotStatus(pkgVersion);
console.log('');
checkGovernanceArtifacts(pkgVersion);
console.log('');
if (errors.length > 0) {
  console.log(`docs_check: ${errors.length} 处数字漂移 ✗(见上;文档数字以脚本输出为唯一事实来源,修文档而不是改脚本)`);
  process.exitCode = 1;
} else {
  console.log(`docs_check: ${passCount} 项断言全部一致 ✓`);
}
