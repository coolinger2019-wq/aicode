#!/usr/bin/env node
// tests/coverage_gate_test.mjs — P1-C 覆盖率棘轮门禁自检(独立脚本,零依赖;不进 tests/run.mjs)。
// 用法:node tests/coverage_gate_test.mjs
// 覆盖:compareCoverage 纯函数(通过/行退化/函数退化/缺文件/新文件/新 src 文件/坏 schema/
// 坏 current/环境不匹配/精确有理数比较/分母 0 边界)+ CLI 正负例(exit 0/1、--json、
// --write-baseline、坏输入、环境不匹配;期望版本读自 package.json,不硬编码版本)。

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  BASELINE_SCHEMA,
  GATE_SCHEMA,
  compareCoverage,
  makeBaseline,
  validateBaselinePayload,
  validateCurrentPayload,
} from './coverage_gate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GATE = path.join(HERE, 'coverage_gate.mjs');
const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'package.json'), 'utf8')).version;
const TEST_VER = '0.0.0-test';

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}
const pct = (c, t) => (t === 0 ? 0 : Math.round((c / t) * 1000) / 10);
const metric = (covered, total) => ({ covered, total, pct: pct(covered, total) });
const entry = (file, lc, lt, fc, ft) => ({
  file,
  lines: metric(lc, lt),
  functions: metric(fc, ft),
});
function current(files, metaOver = {}) {
  return {
    meta: {
      tool: 'tests/coverage.mjs (v0.57,信息性)',
      date: '2026-12-27',
      node: 'v24.11.0',
      platform: 'win32',
      scope: 'src/*.js',
      caliber: 'test',
      runMs: 1234,
      runMode: 'parallel',
      runExitCode: 0,
      runTimedOut: false,
      runSummary: '2844 通过,0 失败',
      coverageJsonFiles: 100,
      parseFailures: 0,
      entrySkips: 0,
      error: null,
      ...metaOver,
    },
    files,
    summary: { files: files.length },
  };
}
const clone = (o) => JSON.parse(JSON.stringify(o));
const codes = (r) => r.failures.map((f) => f.code);

const baseCur = current([
  entry('a.js', 90, 100, 8, 10),
  entry('b.js', 50, 100, 4, 8),
]);
const baseline = makeBaseline(baseCur, { version: TEST_VER });

console.log('[1] 纯函数:makeBaseline / validate');
check('baseline schema 与字段', baseline.schema === BASELINE_SCHEMA && baseline.version === TEST_VER
  && baseline.date === '2026-12-27' && baseline.platform === 'win32' && baseline.node === 'v24.11.0' && baseline.files.length === 2
  && baseline.files[0].file === 'a.js' && baseline.files[0].line.covered === 90
  && baseline.files[1].func.covered === 4 && baseline.summary.line.covered === 140, JSON.stringify(baseline.summary));
check('baseline 扁平字段 line/func 可再校验(往返)', validateBaselinePayload(baseline).ok);
check('current 校验通过', validateCurrentPayload(baseCur).ok);
check('makeBaseline 缺 version 抛错', (() => { try { makeBaseline(baseCur, {}); return false; } catch { return true; } })());
check('makeBaseline 拒绝坏 current', (() => { try { makeBaseline(current([], { runExitCode: 1 }), { version: 'x' }); return false; } catch { return true; } })());

console.log('[2] 纯函数:compareCoverage 正负例');
const same = compareCoverage(baseCur, baseline);
check('同结果 → ok + 汇总', same.ok && same.schema === GATE_SCHEMA && same.failures.length === 0
  && same.summary.baselineFiles === 2 && same.summary.lowestLine.file === 'b.js' && same.summary.lowestFunc.file === 'b.js',
  JSON.stringify(same.failures));

const bLineCur = clone(baseCur);
bLineCur.files[0].lines = metric(89, 100);
const rLine = compareCoverage(bLineCur, baseline);
check('行覆盖降 1 → LINE_DROP 且指向 a.js', !rLine.ok && codes(rLine).includes('LINE_DROP') && rLine.failures.some((f) => f.file === 'a.js' && f.metric === 'line'), JSON.stringify(rLine.failures));

const bFuncCur = clone(baseCur);
bFuncCur.files[1].functions = metric(3, 8);
const rFunc = compareCoverage(bFuncCur, baseline);
check('函数覆盖降 → FUNC_DROP 且指向 b.js', !rFunc.ok && codes(rFunc).includes('FUNC_DROP') && rFunc.failures.some((f) => f.file === 'b.js' && f.metric === 'func'), JSON.stringify(rFunc.failures));

const missingCur = clone(baseCur);
missingCur.files = missingCur.files.filter((f) => f.file !== 'b.js');
const rMiss = compareCoverage(missingCur, baseline);
check('基线文件缺失 → MISSING_IN_CURRENT', !rMiss.ok && codes(rMiss).includes('MISSING_IN_CURRENT'), JSON.stringify(rMiss.failures));

const newCur = clone(baseCur);
newCur.files.push(entry('c.js', 10, 10, 1, 1));
const rNew = compareCoverage(newCur, baseline);
check('当前新增未登记文件 → NEW_FILE', !rNew.ok && codes(rNew).includes('NEW_FILE') && rNew.failures.some((f) => f.file === 'c.js'), JSON.stringify(rNew.failures));

const rNewSrc = compareCoverage(baseCur, baseline, { srcFiles: ['a.js', 'b.js', 'd.js'] });
check('src/ 新文件未入基线也未在当前 → NEW_SRC_FILE', !rNewSrc.ok && codes(rNewSrc).includes('NEW_SRC_FILE') && rNewSrc.failures.some((f) => f.file === 'd.js'), JSON.stringify(rNewSrc.failures));

const upCur = clone(baseCur);
upCur.files[0].lines = metric(95, 100);
upCur.files[0].functions = metric(9, 10);
check('覆盖率上升 → 通过(棘轮只拦退化)', compareCoverage(upCur, baseline).ok);

const badSchemaBase = clone(baseline);
badSchemaBase.schema = 'ming-coverage-baseline/999';
const rBadBase = compareCoverage(baseCur, badSchemaBase);
check('基线 schema 不符 → BASELINE_INVALID', !rBadBase.ok && codes(rBadBase).includes('BASELINE_INVALID'), JSON.stringify(rBadBase.failures));

const badMetricBase = clone(baseline);
badMetricBase.files[0].line = { covered: 101, total: 100 };
const rBadMetric = compareCoverage(baseCur, badMetricBase);
check('基线 covered>total → BASELINE_INVALID', !rBadMetric.ok && codes(rBadMetric).includes('BASELINE_INVALID'), JSON.stringify(rBadMetric.failures));

for (const [label, over] of [
  ['runExitCode=1', { runExitCode: 1 }],
  ['runTimedOut=true', { runTimedOut: true }],
  ['error 非 null', { error: 'boom' }],
  ['date 格式坏', { date: '20261227' }],
]) {
  const bad = clone(baseCur);
  Object.assign(bad.meta, over);
  const r = compareCoverage(bad, baseline);
  check(`坏 current(${label}) → CURRENT_INVALID`, !r.ok && codes(r).includes('CURRENT_INVALID'), JSON.stringify(r.failures));
}

const noFiles = compareCoverage(current([]), baseline);
check('current 无 files → CURRENT_INVALID', !noFiles.ok && codes(noFiles).includes('CURRENT_INVALID'), JSON.stringify(noFiles.failures));

// parseFailures 仅信息字段(被测试终止的子进程可能留下截断 JSON);不据此判无效
const pfCur = clone(baseCur);
pfCur.meta.parseFailures = 1;
check('current parseFailures=1(截断 JSON 跳过)不单独判无效', compareCoverage(pfCur, baseline).ok);

// 环境身份校验(不设容差):platform 必须一致、Node 主版本必须一致;信息字段 surfaced
check('environment 汇总 surfaced(baseline/current/coverageJsonFiles/parseFailures)',
  same.environment && same.environment.baseline.platform === 'win32' && same.environment.current.platform === 'win32'
  && same.environment.baseline.node === 'v24.11.0' && same.environment.coverageJsonFiles === 100
  && same.environment.parseFailures === 0 && same.environment.entrySkips === 0, JSON.stringify(same.environment));
const platCur = clone(baseCur);
platCur.meta.platform = 'linux';
const rPlat = compareCoverage(platCur, baseline);
check('platform 不一致 → ENV_MISMATCH', !rPlat.ok && codes(rPlat).includes('ENV_MISMATCH')
  && /baseline=win32/.test(rPlat.failures.find((f) => f.code === 'ENV_MISMATCH').message)
  && /current=linux/.test(rPlat.failures.find((f) => f.code === 'ENV_MISMATCH').message)
  && /--write-baseline/.test(rPlat.failures.find((f) => f.code === 'ENV_MISMATCH').message), JSON.stringify(rPlat.failures));
const nodeMajCur = clone(baseCur);
nodeMajCur.meta.node = 'v22.20.0';
const rMaj = compareCoverage(nodeMajCur, baseline);
check('Node 主版本不一致(v24→v22) → ENV_MISMATCH', !rMaj.ok && codes(rMaj).includes('ENV_MISMATCH'), JSON.stringify(rMaj.failures));
const nodePatchCur = clone(baseCur);
nodePatchCur.meta.node = 'v24.1.0';
check('Node 同主版本不同次版本(v24.11→v24.1) → 通过', compareCoverage(nodePatchCur, baseline).ok);
const noPlatCur = clone(baseCur);
delete noPlatCur.meta.platform;
const rNoPlat = compareCoverage(noPlatCur, baseline);
check('current 缺 platform → CURRENT_INVALID', !rNoPlat.ok && codes(rNoPlat).includes('CURRENT_INVALID'), JSON.stringify(rNoPlat.failures));
const noPlatBase = clone(baseline);
delete noPlatBase.platform;
const rNoPlatB = compareCoverage(baseCur, noPlatBase);
check('baseline 缺 platform → BASELINE_INVALID', !rNoPlatB.ok && codes(rNoPlatB).includes('BASELINE_INVALID'), JSON.stringify(rNoPlatB.failures));

// 精确有理数比较:不受 pct 四舍五入影响
const fracBase = makeBaseline(current([entry('f.js', 2, 3, 2, 3)]), { version: TEST_VER });
const slightlyLower = current([entry('f.js', 666, 1000, 666, 1000)]); // pct 都 66.7%,实际比率更低
const rLower = compareCoverage(slightlyLower, fracBase);
check('2/3 → 666/1000 同 pct(66.7%)但真实下降 → 仍判退化', !rLower.ok && codes(rLower).includes('LINE_DROP') && codes(rLower).includes('FUNC_DROP'), JSON.stringify(rLower.failures));
const slightlyHigher = current([entry('f.js', 667, 1000, 667, 1000)]); // pct 都 66.7%,实际比率更高
check('2/3 → 667/1000 同 pct(66.7%)但真实上升 → 通过', compareCoverage(slightlyHigher, fracBase).ok);
const equalScale = current([entry('f.js', 4, 6, 4, 6)]);
check('2/3 → 4/6 等比 → 通过', compareCoverage(equalScale, fracBase).ok);

// 分母 0 边界
const zeroCur = current([entry('f.js', 0, 0, 0, 0)]);
const rZero = compareCoverage(zeroCur, fracBase);
check('current total=0 对 baseline 2/3 → 判退化(不被交叉相乘漏掉)', !rZero.ok && codes(rZero).includes('LINE_DROP') && codes(rZero).includes('FUNC_DROP'), JSON.stringify(rZero.failures));
const zeroBase = makeBaseline(current([entry('z.js', 0, 0, 0, 0)]), { version: TEST_VER });
const zeroCurZ = current([entry('z.js', 0, 0, 0, 0)]);
check('baseline total=0,current total=0 → 通过', compareCoverage(zeroCurZ, zeroBase).ok);

console.log('[3] CLI 正负例');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-cov-gate-test-'));
try {
  const curPath = path.join(tmp, 'current.json');
  const basePath = path.join(tmp, 'baseline.json');
  // CLI 会扫描仓库真实 src/*.js 拦截未登记新文件,因此合成 current 补齐全部真实 src 文件
  const realSrc = fs.readdirSync(path.join(HERE, '..', 'src')).filter((f) => f.endsWith('.js')).sort();
  const withRealSrc = (files) => {
    const have = new Set(files.map((f) => f.file));
    return [...files, ...realSrc.filter((f) => !have.has(f)).map((f) => entry(f, 100, 100, 10, 10))];
  };
  const cliCur = current(withRealSrc(clone(baseCur.files)));
  cliCur.meta.parseFailures = 1; // 信息字段:CLI 应仍 PASS 并在输出中展示
  fs.writeFileSync(curPath, JSON.stringify(cliCur, null, 2));
  const run = (...args) => spawnSync(process.execPath, [GATE, ...args], { encoding: 'utf8', timeout: 60000 });

  const w = run(curPath, basePath, '--write-baseline');
  check('--write-baseline exit 0 并写文件', w.status === 0 && fs.existsSync(basePath) && /基线已写入/.test(w.stdout), `status=${w.status} out=${w.stdout} err=${w.stderr}`);
  const written = JSON.parse(fs.readFileSync(basePath, 'utf8'));
  check('写入基线 schema/version(package.json)/platform/node/files(含真实 src)',
    written.schema === BASELINE_SCHEMA && written.version === PKG_VERSION && written.platform === 'win32'
    && written.node === 'v24.11.0' && written.files.length === cliCur.files.length
    && cliCur.files.every((f) => written.files.some((b) => b.file === f.file)),
    `version=${written.version} pkg=${PKG_VERSION} platform=${written.platform} written=${written.files.length} cur=${cliCur.files.length}`);

  const ok = run(curPath, basePath);
  check('当前对基线 exit 0 + PASS 汇总 + 环境/解析失败信息 surfaced',
    ok.status === 0 && /coverage gate: PASS/.test(ok.stdout) && /最低行覆盖/.test(ok.stdout)
    && /最低函数覆盖/.test(ok.stdout) && /环境: 基线 win32\/v24\.11\.0 · 当前 win32\/v24\.11\.0/.test(ok.stdout)
    && /解析失败 1/.test(ok.stdout) && /coverage JSON \d+ 个/.test(ok.stdout),
    `status=${ok.status} out=${ok.stdout} err=${ok.stderr}`);

  const okJson = run(curPath, basePath, '--json');
  let parsed = null; try { parsed = JSON.parse(okJson.stdout); } catch { /* 断言失败 */ }
  check('--json 输出结构化 PASS', okJson.status === 0 && !!parsed && parsed.ok === true && parsed.schema === GATE_SCHEMA);

  const dropPath = path.join(tmp, 'drop.json');
  const dropCur = clone(cliCur);
  dropCur.files[0].lines = metric(80, 100);
  fs.writeFileSync(dropPath, JSON.stringify(dropCur));
  const drop = run(dropPath, basePath);
  check('line 退化 exit 1 + 可读原因', drop.status === 1 && /coverage gate: FAIL/.test(drop.stderr) && /LINE_DROP/.test(drop.stderr) && /a\.js/.test(drop.stderr), `status=${drop.status} err=${drop.stderr}`);

  const dropJson = run(dropPath, basePath, '--json');
  let dropParsed = null; try { dropParsed = JSON.parse(dropJson.stdout); } catch { /* 断言失败 */ }
  check('退化 --json exit 1 + ok:false', dropJson.status === 1 && !!dropParsed && dropParsed.ok === false && dropParsed.failures.some((f) => f.code === 'LINE_DROP'));

  const missPath = path.join(tmp, 'missing.json');
  const missCur = clone(cliCur);
  missCur.files = missCur.files.filter((f) => f.file !== 'b.js');
  fs.writeFileSync(missPath, JSON.stringify(missCur));
  const miss = run(missPath, basePath);
  check('缺文件 exit 1 + MISSING_IN_CURRENT', miss.status === 1 && /MISSING_IN_CURRENT/.test(miss.stderr) && /b\.js/.test(miss.stderr), `status=${miss.status} err=${miss.stderr}`);

  const newPath = path.join(tmp, 'newfile.json');
  const newCur = clone(cliCur);
  newCur.files.push(entry('new.js', 1, 1, 1, 1));
  fs.writeFileSync(newPath, JSON.stringify(newCur));
  const newR = run(newPath, basePath);
  check('新文件 exit 1 + NEW_FILE', newR.status === 1 && /NEW_FILE/.test(newR.stderr) && /new\.js/.test(newR.stderr), `status=${newR.status} err=${newR.stderr}`);

  const noBase = run(curPath, path.join(tmp, 'nope.json'));
  check('基线缺失 exit 1 + BASELINE_READ', noBase.status === 1 && /BASELINE_READ/.test(noBase.stderr), `status=${noBase.status} err=${noBase.stderr}`);

  const corruptBase = path.join(tmp, 'corrupt.json');
  fs.writeFileSync(corruptBase, '{not json');
  const corrupt = run(curPath, corruptBase);
  check('基线损坏 exit 1 + BASELINE_READ', corrupt.status === 1 && /BASELINE_READ/.test(corrupt.stderr) && /JSON 解析失败/.test(corrupt.stderr), `status=${corrupt.status} err=${corrupt.stderr}`);

  const badCurPath = path.join(tmp, 'bad-current.json');
  const badCurPayload = clone(cliCur);
  badCurPayload.meta.runExitCode = 1;
  // 注:parseFailures 非门禁失败条件(见 [2] 纯函数断言)
  fs.writeFileSync(badCurPath, JSON.stringify(badCurPayload));
  const badCur = run(badCurPath, basePath);
  check('坏 current(runExitCode=1) exit 1 + CURRENT_INVALID', badCur.status === 1 && /CURRENT_INVALID/.test(badCur.stderr), `status=${badCur.status} err=${badCur.stderr}`);

  const badSchemaPath = path.join(tmp, 'bad-schema.json');
  fs.writeFileSync(badSchemaPath, JSON.stringify({ ...written, schema: 'wrong/1' }));
  const badSchema = run(curPath, badSchemaPath);
  check('坏 baseline schema exit 1 + BASELINE_INVALID', badSchema.status === 1 && /BASELINE_INVALID/.test(badSchema.stderr), `status=${badSchema.status} err=${badSchema.stderr}`);

  const envPath = path.join(tmp, 'env-mismatch.json');
  const envPayload = clone(cliCur);
  envPayload.meta.platform = 'linux';
  fs.writeFileSync(envPath, JSON.stringify(envPayload));
  const envR = run(envPath, basePath);
  check('环境不匹配(platform linux vs win32) exit 1 + ENV_MISMATCH + 刷新提示',
    envR.status === 1 && /ENV_MISMATCH/.test(envR.stderr) && /baseline=win32/.test(envR.stderr)
    && /current=linux/.test(envR.stderr) && /--write-baseline/.test(envR.stderr), `status=${envR.status} err=${envR.stderr}`);

  const envNodePath = path.join(tmp, 'env-node-mismatch.json');
  const envNodePayload = clone(cliCur);
  envNodePayload.meta.node = 'v22.20.0';
  fs.writeFileSync(envNodePath, JSON.stringify(envNodePayload));
  const envNodeR = run(envNodePath, basePath);
  check('环境不匹配(Node v22 vs v24) exit 1 + ENV_MISMATCH',
    envNodeR.status === 1 && /ENV_MISMATCH/.test(envNodeR.stderr) && /Node 大版本不一致/.test(envNodeR.stderr), `status=${envNodeR.status} err=${envNodeR.stderr}`);

  // src/ 新文件未入基线(当前结果也未包含):从写入基线删掉一个真实 src 文件
  const srcDropPath = path.join(tmp, 'baseline-src-drop.json');
  const srcDropBase = clone(written);
  const dropped = realSrc[0];
  srcDropBase.files = srcDropBase.files.filter((f) => f.file !== dropped);
  fs.writeFileSync(srcDropPath, JSON.stringify(srcDropBase));
  const srcDropCurPath = path.join(tmp, 'current-src-drop.json');
  const srcDropCur = clone(cliCur);
  srcDropCur.files = srcDropCur.files.filter((f) => f.file !== dropped);
  fs.writeFileSync(srcDropCurPath, JSON.stringify(srcDropCur));
  const srcDrop = run(srcDropCurPath, srcDropPath);
  check('src/ 未登记新文件(基线/当前均缺 dropped) exit 1 + NEW_SRC_FILE', srcDrop.status === 1 && /NEW_SRC_FILE/.test(srcDrop.stderr) && srcDrop.stderr.includes(dropped), `status=${srcDrop.status} err=${srcDrop.stderr}`);

  const usage = run();
  check('缺参数 exit 1 + USAGE', usage.status === 1 && /USAGE/.test(usage.stderr), `status=${usage.status} err=${usage.stderr}`);
  const unknown = run('--bogus', '--json');
  let unknownParsed = null; try { unknownParsed = JSON.parse(unknown.stdout); } catch { /* 断言失败 */ }
  check('未知旗标 exit 1(--json 结构化)', unknown.status === 1 && !!unknownParsed && unknownParsed.failures[0].code === 'USAGE');
  const help = run('--help');
  check('--help exit 0 + 用法', help.status === 0 && /用法: node tests\/coverage_gate\.mjs/.test(help.stdout), `status=${help.status}`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`\ncoverage_gate_test: ${pass}/${pass + fail} 通过${fail > 0 ? `,${fail} 失败` : ' ✓'}`);
process.exitCode = fail > 0 ? 1 : 0;
