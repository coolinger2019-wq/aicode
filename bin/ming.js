#!/usr/bin/env node
// ming.js — Ming 工具链命令行入口。
// 子命令:run / check / test / doctor / fmt / doc
// 所有命令支持 --json:结构化输出,供 AI / 工具消费。

import * as path from 'node:path';
import * as fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as nodeModule from 'node:module';
import { createHash } from 'node:crypto';
// A3b(plan-perf-native Phase A):可调用 CLI 入口钩子。
// 直接 fd 写入(fs.writeSync(1/2,...))默认逐字走 fs.writeSync;runCli(argv, hooks) 可传入
// hooks.writeFd(fd, data) 捕获(fd 1=stdout, 2=stderr),供 bin/ming-worker.js 复用 CLI 而不落盘。
let __cliHooks = null;
function __writeFd(fd, data) {
  if (__cliHooks && typeof __cliHooks.writeFd === 'function') {
    __cliHooks.writeFd(fd, data);
    return;
  }
  fs.writeSync(fd, data);
}
// C1(plan §26.1):perf 测量钩子——仅 MING_PERF_RSS=1 时在退出时向 stderr 同步写一行
// `MING_PERF_RSS_KB=<maxRSS>`(KB)。默认零输出、零行为变化;fs.writeSync 保证 process.exit
// 前落盘,不污染 check 的 stdout/JSON(perf 只对 check 50k 子进程设置该 env)。
if (process.env.MING_PERF_RSS === '1') {
  process.on('exit', () => {
    try {
      // v1.26.x CI 归因:maxRSS 单位跨平台/Node 版本不一致——macOS(实测 node 18)getrusage 的
      // ru_maxrss 是字节,Linux/Windows(及 node 20+ macOS)是 KB;本 env 合同 = 恒 KB(perf.js
      // 除以 1024 得 MB)。用 memoryUsage().rss(恒字节)自校准:峰值 ≥ 当前 rss → 若 maxRSS
      // 是字节则量级 ≥ rssBytes;若是 KB 则比 rssBytes 小约 1024 倍(阈值 /4 两侧余量充足)。
      const raw = process.resourceUsage().maxRSS;
      const rssBytes = process.memoryUsage().rss;
      const kb = raw >= rssBytes / 4 ? Math.round(raw / 1024) : raw;
      __writeFd(2, `MING_PERF_RSS_KB=${kb}\n`);
    } catch { /* 尽力而为 */ }
  });
}
// ADR-034:分配可观测纯模块(仅 --mem-report / MING_ALLOC_TRACE=1 路径使用;零副作用)。
// C1:改为按需惰性导入——version/api/check 等绝大多数命令不需要它,避免顶层额外模块解析。
let _allocReportMod = null;
async function lazyAllocReport() {
  if (!_allocReportMod) _allocReportMod = await import('../src/allocreport.js');
  return _allocReportMod;
}
// child_process 仅 cc 用:实测内建导入 ~1.6ms,对 tools/version 是纯开销 → 按命令惰性加载。
let _spawnSync = null;
async function lazySpawnSync() {
  if (!_spawnSync) _spawnSync = (await import('node:child_process')).spawnSync;
  return _spawnSync;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const VERSION = '1.27.4';

// v0.57 tools AOT(usage-audit §4 行动1)配套:Node 编译缓存 + 全惰性模块加载。
// 实测(同窗口 A/B):全图 ESM 解析+编译 ≈ 28ms,占 ming tools 命中路径开销的大头;
// enableCompileCache 让 V8 跨进程复用代码缓存,second-run 起整个 CLI 提速 ~28ms。
// 必须在任何 src 模块加载前调用 —— 因此 bin 的 src 导入全部惰性化(loadCore/lazy*),
// 首个 await 之前模块体只有 builtin 导入。Node < 22.8 无此 API:跳过,行为不变。
// 尊重用户显式配置:已设 NODE_COMPILE_CACHE 时不覆盖。缓存目录在 .ming-cache(gitignored)。
try {
  if (typeof nodeModule.enableCompileCache === 'function' && !process.env.NODE_COMPILE_CACHE) {
    nodeModule.enableCompileCache(path.join(__dirname, '..', '.ming-cache', 'compile'));
  }
} catch { /* 编译缓存启用失败不影响任何功能(纯性能优化) */ }

// C1(plan §26.1)按命令惰性加载核心模块图(旧实现 loadCore 一次 import 9 个模块:
// checker + interp + vm + compiler + artifact + wasm + proofsmt…):
//   loadDiagCore    仅 diag(projectEntry 坏清单渲染)
//   loadParseCore   parser + diag(fmt/doc)
//   loadCheckCore   checker + parser + diag(check / loadAndCheck;不加载 interp/vm/compiler/wasm)
//   loadCompileCore 追加 interp + compiler + wasm(cc / check --strict-wasm)
//   loadBuildCore   追加 artifact(build;不需要 vm)
//   loadRunCore     追加 vm + artifact(run/test/tools)
//   loadProofSmtCore proofsmt(仅 check --proof-format smt-lib;cert 经 lazyProofcert 自带)
//   loadCore()      = loadRunCore + loadProofSmtCore(doctor/外部导出兼容,保持全量语义)
// 绑定全部走这些 let,调用面在使用前必然已 await 对应 loader。
let Checker, Interp, Panic, VMInterp, parse, attachDocsImpl;
let getDeepCopyCount, resetDeepCopyCount; // O0.1:MING_STATS deepCopy 计数(interp.js 导出)
let Diagnostic, MingError, formatDiag, cacheSourceLines, clearSourceCache, SEVERITY, diagJson, CODES;
let compile, CompileError, serializeArtifact, deserializeArtifact, makeCheckLike;
let Unsupported, wasmLayerStatus;
let renderProofScript; // v1.1 S-1:src/proofsmt.js — 证明义务 → SMT-LIB 文本(纯函数,check --proof-format smt-lib)
let buildCerts, renderCertScript; // v1.3.0 S-3a:src/proofcert.js — 证书数据构造 + 文本渲染(check --proof-format cert)
let _diagCore = false, _parseCore = false, _checkCore = false, _compileCore = false, _runCore = false, _proofSmtCore = false;
let _core = null;
async function loadDiagCore() {
  if (_diagCore) return;
  const mDiag = await import('../src/diag.js');
  ({ Diagnostic, MingError, formatDiag, cacheSourceLines, clearSourceCache, SEVERITY, diagJson, CODES } = mDiag);
  _diagCore = true;
}
async function loadParseCore() {
  if (_parseCore) return;
  await loadDiagCore();
  const mParser = await import('../src/parser.js');
  parse = mParser.parse;
  attachDocsImpl = mParser.attachDocs;
  _parseCore = true;
}
async function loadCheckCore() {
  if (_checkCore) return;
  await loadParseCore();
  const mChecker = await import('../src/checker.js');
  Checker = mChecker.Checker;
  _checkCore = true;
}
async function loadCompileCore() {
  if (_compileCore) return;
  await loadCheckCore();
  const [mInterp, mCompiler, mWasm] = await Promise.all([
    import('../src/interp.js'),
    import('../src/compiler.js'),
    import('../src/wasm.js'),
  ]);
  ({ Interp, Panic, getDeepCopyCount, resetDeepCopyCount } = mInterp);
  ({ compile, CompileError } = mCompiler);
  ({ Unsupported, wasmLayerStatus } = mWasm);
  _compileCore = true;
}
async function loadArtifactBindings() {
  const mArtifact = await import('../src/artifact.js');
  ({ serializeArtifact, deserializeArtifact, makeCheckLike } = mArtifact);
}
async function loadRunCore() {
  if (_runCore) return;
  await loadCompileCore();
  const [mVm] = await Promise.all([import('../src/vm.js'), loadArtifactBindings()]);
  VMInterp = mVm.VMInterp;
  _runCore = true;
}
async function loadBuildCore() {
  if (_runCore) return;
  await loadCompileCore();
  await loadArtifactBindings();
}
async function loadProofSmtCore() {
  if (_proofSmtCore) return;
  const mProofSmt = await import('../src/proofsmt.js');
  renderProofScript = mProofSmt.renderProofScript;
  _proofSmtCore = true;
}
// v1.21(W2-B):导出供驱动验证代码直调(与 driveHostLoop/loadHostModule 配套)——
// 它同时把 Panic/Diagnostic/CODES 等绑定就绪,驱动抛 M4022/M4019 依赖这些绑定。
export async function loadCore() {
  if (_core) return _core;
  await loadRunCore();
  await loadProofSmtCore();
  _core = true;
  return _core;
}

// 命令特有模块按命令加载(fmt/cbackend/lsp/repl/manifest 对 tools/version/run/check/test
// 是纯开销;emitC/lsp/repl 另需自身模块)。
let _fmtMod = null, _manifestMod = null, _lspMod = null, _replMod = null, _cbackendMod = null, _bridgeMod = null, _proofcertMod = null, _docMod = null;
async function lazyFmt() { if (!_fmtMod) _fmtMod = await import('../src/fmt.js'); return _fmtMod; }
let _stdmetaMod = null;
async function lazyStdmeta() { if (!_stdmetaMod) _stdmetaMod = await import('../src/stdmeta.js'); return _stdmetaMod; }
let _explainMod = null;
async function lazyExplain() { if (!_explainMod) _explainMod = await import('../src/explain.js'); return _explainMod; }
async function lazyManifest() { if (!_manifestMod) _manifestMod = await import('../src/manifest.js'); return _manifestMod; }
async function lazyLsp() { if (!_lspMod) _lspMod = await import('../src/lsp.js'); return _lspMod; }
async function lazyRepl() { if (!_replMod) _replMod = await import('../src/repl.js'); return _replMod; }
async function lazyCbackend() { if (!_cbackendMod) _cbackendMod = await import('../src/cbackend.js'); return _cbackendMod; }
async function lazyBridge() { if (!_bridgeMod) _bridgeMod = await import('../src/bridge.js'); return _bridgeMod; }
// async v1(ADR-029 §4):文档项构建模块按命令惰性加载(仅 doc 命令消费)。
// 原先 collectDocItems / sigType 内联在 bin;抽出到 src/doc.js 以承载 async 位
// (隐式 async 效果补齐 + doc --json 的 is_async;非 async 函数输出逐字不变)。
async function lazyDoc() {
  if (!_docMod) {
    _docMod = await import('../src/doc.js');
  }
  return _docMod;
}
// v1.3.0 S-3a:证书渲染模块按命令惰性加载(仅 check --proof-format cert 消费)。
async function lazyProofcert() {
  if (!_proofcertMod) {
    _proofcertMod = await import('../src/proofcert.js');
    ({ buildCerts, renderCertScript } = _proofcertMod);
  }
  return _proofcertMod;
}
// plan §27.1(C1 后续):增量检查缓存模块按需加载——仅 check 的缓存范围路径才 import;
// 缓存命中时 bin 全程不加载 parser/checker(checkcache 自身只依赖 fs/path/crypto)。
let _checkCacheMod = null;
async function lazyCheckCache() {
  if (!_checkCacheMod) _checkCacheMod = await import('../src/checkcache.js');
  return _checkCacheMod;
}
// plan §28.3(v1.27.0):--verdict / --verdict-out 裁决工件构建模块按需加载——仅带这两个
// 旗标的 check 才 import;普通 check 不加载(零额外模块解析开销)。
let _verdictMod = null;
async function lazyVerdict() {
  if (!_verdictMod) _verdictMod = await import('../src/verdict.js');
  return _verdictMod;
}
// plan §30.1(v1.27.x):--contract-coverage 契约覆盖率模块按需加载——仅带该旗标的 check
// 才 import;普通 check/--verdict 不加载(行为与模块解析开销零变化)。
let _contractCoverageMod = null;
async function lazyContractCoverage() {
  if (!_contractCoverageMod) _contractCoverageMod = await import('../src/contractcoverage.js');
  return _contractCoverageMod;
}

const usage = `
Ming(明)v${VERSION} — 为 AI 与人类协作设计的编程语言

用法:
  ming run   [file.ming] [--json] [--tree] [--no-wasm] [--no-opt] [--strict-wasm] [--max-steps N] [--max-alloc N] [--max-ms N] [--mem-report] [--host <宿主模块.mjs>] [-- args...]
  ming check [file.ming|目录...] [--json] [--watch] [--no-cache] [--deny-warnings] [--proof-report] [--warn-unproven-index] [--proof-format smt-lib|cert] [--proof-manifest <path>] [--stub <目录|文件>] [--verdict] [--verdict-out <path>] [--contract-coverage] [--strict-wasm]
  ming test  [file.ming|目录...] [--json] [--deny-warnings] [--filter 名称] [--tree] [--no-wasm] [--no-opt] [--max-steps N] [--max-alloc N] [--max-ms N]  (--strict-wasm 仅做互斥仲裁)
  ming doctor [--json]   (环境自检:Node 版本/Ming 版本/核心模块/WebAssembly/C 编译器/docs_check/ming.toml)
  ming api   [std.<模块>|<模块>] [函数名] [--json]   (std API 查询:签名/效果/panics:/cost:)
  ming explain <file>:<line>[:<col>] [--json]   (调用点可见性:该位置调用的签名/效果/panics/cost)
  ming effects <file> [--json]   (文件顶层 fn 列表:签名 + 声明的 effects)
  ming perf  [--json] [--quick] [--gate] [--write-baseline [path]] [--baseline <path>] [--count N] [--limit-startup-ms N] [--limit-check-ms N] [--limit-rss-mb N]   (性能/内存/体积预算:启动/check 50k/run hello/RSS/缓存命中/MCP warm/web·AOT·native 体积 16 指标实测 + --gate 阈值门禁)
  ming build [--json] [--clean-cache] [--with-source] [--no-dist] [--no-opt] [--target web|native] [file.ming] [--out <目录>] [--title <文本>]
  ming cc    <file.ming> [--emit-c] [--no-run] [--static] [--out 目录|-o 目录] [--target <triple>] [--json] [-- args...]
  ming cc    --target-list [--json]   (列出支持的交叉编译目标与宿主目标)
  ming tools [--list] [--mem-report] <命令> [参数...]   (自举工具统一入口:patch/edit/diff/diag/wc/...)
  ming bridge extract --from ts <file.ts|目录> --out <目录> [--json]   (TS JSDoc → .mingi 契约桩)
  ming bridge extract --from py <file.py|目录> --out <目录> [--json]   (Python 注解+docstring → .mingi 契约桩;ADR-018)
  ming bridge extract --from rust <file.rs|目录> --out <目录> [--json]   (Rust 顶层 fn+/// doc → .mingi 契约桩;ADR-019)
  ming init  [项目名]
  ming fmt   <file.ming...> [--write | --check]
  ming doc   <file.ming...> [--json] [--index]
  ming lsp   (stdio JSON-RPC 语言服务:诊断推送/hover)
  ming repl  (交互式会话:表达式回显、声明持久化)
  ming version

说明:
  * 诊断同时输出人类可读格式与 --json 结构化格式,错误码稳定(见 docs/diagnostics.md)
  * doc --json schema:{ok,file,items:[{kind:fn|struct|enum|trait|const|impl,name,line,doc,signature}]};doc 为 /// 行去前缀原文(无文档为 []),signature 为 AST 重建(impl 方法含 with 效果与 requires/ensures);impl 的 name 为 "impl <trait> for <类型>"(v0.58)
  * doc --index:多文件聚合 {ok,files:N,items:[{file,...同上}]};单文件也可用;错误路径与 --json 协议一致(v0.58)
  * bridge:--from 支持 ts(JSDoc)、py(PEP 484 注解 + docstring 数学不等式,Google Args:/Returns: 分节优先、散行兜底;ADR-018)与 rust(顶层 fn/pub fn 类型映射 + /// doc 注释数学不等式,散行兜底;ADR-019);生成物确定性(无时间戳);规范见 docs/bridge-protocol.md;check --stub 对同名 extern fn 做签名核对(失配 M3052),并对调用点字面量实参做桩 requires 满足性检查(违反 M3053;不可判只计数 contracts)
  * 副作用必须显式声明:fn main() with io { ... };v0.4 无文件系统/网络能力(io/time 之外)
  * 顶层声明:fn / struct / enum / use / test / const / trait / impl
  * host fn(宿主端口,v1.21):声明 "host fn 名(...) -> T;",实现由 run --host <模块.mjs> 的默认导出对象按键提供(键 = 端口名);调用方须 with host 并 await。VM 与 tree **均真挂起/恢复**(树引擎 v1.26.0 起;调用处只建句柄、await 处挂起);M4021 已退役,嵌套 driver 内挂起(HOF 回调/方法体/wasm 编组回落)→ M4024,挂起次数超上限 → M4020
 * --host 只对 run 有效(check/test/build/cc/doctor/api/explain/effects/perf 具名拒绝);宿主模块加载失败 exit 1,默认导出不是对象 = M4022 宿主违约 exit 101
  * 分配可观测(ADR-034):仅 run 与 tools <tool> 执行路径支持 --mem-report(等价 env MING_ALLOC_TRACE=1,只认精确 '1');运行结束向 stderr 输出分配报告(人读多行文本;--json 时 stderr 一行紧凑 JSON,run 的 stdout JSON 不变),单位=配额单位(非字节/非 RSS),与所选引擎自身 --max-alloc 同源同失败位置,不承诺跨引擎数值相等;test/worker/eval/C 后端/build 产物不计入;其余命令(含 help/version/tools --list)显式带该旗标具名拒绝 exit 1;MING_ALLOC_TRACE 会被 proc.exec 子进程继承,建议优先用旗标
  * 项目模式:run/check/test/build 不带文件参数时,自动向上查找 ming.toml
  * check/test 接受目录参数:递归扫描 .ming 文件(跳过 . 与 _ 开头目录、node_modules、dist、.ming-cache、testdata);check 目录模式末尾输出每文件与汇总(文件数/错误数/警告数);目录模式诊断归一/去重(被导入模块诊断只输出一次,per-file 计数按归属文件);全部输入展开后 0 文件 → exit 1,有其它有效输入时空目录仅告警
  * --watch(check 专用,开发期便利):先走一次与普通 check 相同的检查路径,随后监听变更并重新检查(每次先打印含 [watch] 的变更头);监听文件参数所在目录与目录参数(递归;项目模式监听 ming.toml 所在项目根并每次重读清单),只响应 .ming/ming.toml/已检查文件,忽略 ./_ 开头目录、node_modules、dist、.ming-cache、testdata;约 100ms 去抖;源诊断 error 不退出,SIGINT/SIGTERM 清理监听后退出 0(--strict-wasm 回落 exit 2 继续监听);只监听已存在输入路径(要监听新建文件请用已存在目录参数);前置参数/配置/输入错误(--proof-format/--proof-manifest/--stub/--strict-wasm 冲突等)进入监听前具名 exit 1;仅 check 接受 --watch 且与 --json 互斥(其他命令/help/version/无命令带 --watch 具名拒绝 exit 1);平台不支持递归监听时退化为该目录的非递归监听(不承诺跨平台完整递归);输出不承诺确定性
  * --deny-warnings(check/test):出现任意 W3xxx 警告即 exit 1(无 error 也算失败);人读模式在 stderr 给一句含警告数的提示;check --json 下 ok 反映"无 error 且无 warning",并附加 deny_warnings/warnings(目录模式另附 files/results/summary:{files,errors,warnings})
  * 增量检查缓存(check,plan §27.1):仅显式普通文件输入且 flags 仅含 --json/--deny-warnings/--warn-unproven-index 时默认启用(键=schema+版本+cwd+输入展示路径列表+影响输出的旗标(含 stderr 是否 TTY);目录/项目模式/--watch/--proof-*/--stub/--strict-wasm/--mem-report 等一律绕过,行为与现状一致);缓存目录 <cwd>/.ming-cache/check,记录 {schema,key,deps:[{path,sha256}],result:{exitCode,stdout,stderr}};deps=入口文件+全部已加载模块(use 的直接/间接依赖)的源 sha256,任一变化/缺失或坏记录 → 未命中重检并覆盖写回(原子 rename,最多保留 200 条);命中直接回放记录的 stdout/stderr/exit(code),不加载 parser/checker,输出与未命中逐字一致(含 --json);缓存写失败/损坏静默回退不影响输出与退出码;--no-cache 或 MING_CHECK_CACHE=0 禁用(不读不写);MING_CHECK_CACHE_LOG=1 → stderr 打一行 [check-cache] hit|miss(默认零输出,不污染 --json stdout);模块/包缺文件等 M3022 结果不写缓存;GUIDE §19 / src/checkcache.js
  * --verdict / --verdict-out(check,plan §28.3/v1.27.0):统一裁决/假设工件(确定性 JSON,协议见 docs/verdict.md):--verdict 让 stdout 只输出单个裁决 JSON(schema "ming-verdict/1";ok/exit_code 仍按 check 语义 0/1,--strict-wasm 回落 2),stderr 默认空(人读诊断/proofs/strict-wasm 提示/空目录与读取告警/缓存日志均抑制,数据进 JSON);--verdict-out <path> 把同一 JSON 原子写文件(失败具名 stderr、exit 1、不留半文件;单独 "-"/空串拒绝;不能与任一输入或已加载模块源文件重合,否则具名 stderr exit 1 不写),对能完成检查的普通 check(文本/--json)stdout/stderr/exit 逐字不变(前置错误走 stderr、exit 1、stdout 空;写失败在正常输出后追加 stderr 行并 exit 1);等号形式只按第一个 "=" 切分(--verdict-out=a=b.json → a=b.json);两者互斥 --watch 与 --proof-report/--proof-format/--proof-manifest(--watch+--json+verdict 报 verdict×watch 互斥),仅在 check 接受(其他命令/无命令 ming --verdict 具名 stderr exit 1,含 --json 时不写 JSON 到 stdout);允许 --stub/--strict-wasm/--deny-warnings/--warn-unproven-index/--no-cache/--json(--verdict 同用时仍输出裁决文档);含这两个旗标的调用绕过增量缓存(不读不写、无 [check-cache] 日志);裁决含 diagnostics/summary、与 collectProofs 同源的 obligations/proof_summary(id=vc:<fn>:<n>,module 模块标识;目录模式 file 归一绝对路径;M3022/M3025/M1/M2/部分入口失败时 scan.complete=false 且 proof_summary.collected=false+not_collected/notes 说明不完整,部分成功的 obligations 仍保留)、assumptions(stubs/extern_fns/host_fns/unsafe/asm/flags/scan/not_claimed/not_checked;extern/host/unsafe/asm 带 file/module,unsafe/asm 只列实际块)与 engines(wasm 状态/C 未运行);proven 仅指已采集的 QF_LIA Vec 索引边界义务
  * --contract-coverage(check,plan §30.1/v1.27.x):契约覆盖率指标(协议见 docs/contract-coverage.md):统计本次 check 实际解析出的模块中有函数体的 FnDecl(顶层/impl 方法/本地函数)是否声明 requires/ensures;--json 时 additive 输出 contract_coverage(schema "ming-contract-coverage/1":summary/functions/complete/note/not_claimed),文本模式在既有诊断与 --proof-report 证明报告之后、目录模式逐文件汇总之前输出确定性块(contract-coverage: ... + 每函数一行);退出码/诊断/证明语义不变,零新诊断码;仅 check 接受(其他命令/无命令具名 stderr exit 1);互斥 --verdict/--verdict-out/--proof-format/--proof-manifest/--watch(具名 stderr exit 1、stdout 空、不写文件;先于 proof-format 取值校验);允许 --json/--proof-report/--deny-warnings/--warn-unproven-index/--stub/--strict-wasm/--no-cache;含该旗标的调用绕过增量缓存(不读不写、无 [check-cache] 日志);覆盖率只统计源码 requires/ensures 声明,不等于契约充分/正确/被证明/运行时正确,未计入 extern/host/trait 无体签名/未加载模块;M3022/M3025/M1/M2/部分入口失败时 complete=false+note 说明原因及可能遗漏,仍统计已加载 AST;空函数列表 functions=[]、percent_with_any=null(文本显示 n/a)
  * ming doctor [--json]:逐项 ✓/⚠/✗;任一 ✗ → exit 1,C 编译器缺失/无 ming.toml 只告警;只接受 --json(未知旗标/位置参数/--host 具名拒绝)
  * ming api [模块] [函数名] [--json]:std 模块/函数 API 查询——模块名接受 std.net 或 net;std 表/签名由 src/stdmeta.js 定义(STD_MODULES,checker 重导出同一对象引用),panics:/cost: 来自 src/stdmeta.js;--json 输出 {ok,module(s),functions:[{name,signature,effects,panics,cost}]};未知模块/函数 exit 1(具名+最接近函数建议)
  * ming explain <file>:<line>[:<col>] [--json](位置 1 基):静态定位该位置最内层函数调用并给出 kind/callee/signature/effects/panics/cost;建模词法作用域(局部绑定遮蔽同名 std 模块/内建时不误报,返回 unresolved+note);解析同文件顶层 fn(同名重复 → unresolved)、host fn(→ hostfn,effects [host, async])、仅显式 use std.<mod> 绑定(含 as 别名)或 std.<mod>.<fn> 的 std 函数、块级本地 fn 与内建(未 use 的 <mod>.<fn> → unresolved + 未导入 note);无调用/位置格式错/文件不存在/语法错误 exit 1 具名错误;--json 输出同一结构(错误为 {ok:false,error});仅接受 --json
  * ming effects <file> [--json]:列出文件顶层 fn 与 host fn(声明序):line/signature/effects(声明序;host fn 为 [host, async];无效果函数为 []);--json 输出 {ok,file,functions:[{name,line,signature,effects}]};仅接受 --json
  * ming perf(C1,plan §26.1):实测 node_boot_ms(node -e 0)/startup_ms(ming version)/startup_overhead_ms(=startup−node_boot)/check_50k_ms(50,000 条赋值语句 fixture,ming check)/run_hello_ms(ming run examples/hello.ming)/peak_rss_mb(check 50k 子进程 maxRSS);P4-0 追加 10 项趋势指标(不入门禁):run_hello_rss_mb/check_cache_hit_ms/check_cache_hit_rss_mb(临时 cwd 缓存 miss→hit 校验;含 Node 启动)/mcp_warm_ms(scripts/perf-mcp-driver.mjs 单进程 initialize+initialized+runs 次 tools/call ming_check,不含 driver/server 启动)/web_fib_kb/web_math_kb(web 目标 4 文件合计字节/1024,一次构建)/aot_total_kb/aot_bytecode_kb(临时 ming.toml 项目 dist/ 递归合计与 dist/app.bytecode.json)/native_c_kb/native_exe_kb(best-effort native hello.c/hello[.exe],失败或缺编译器为 null);子进程环境剥离 ambient 12 旗标 MING_NO_OPT/MING_WASM_STRICT/MING_ALLOC_TRACE/MING_PERF_RSS/MING_CHECK_CACHE_LOG/MING_STATS/MING_CHECK_CACHE/MING_TRACE/MING_WASM_DEBUG/MING_TOOLS_DEBUG/MING_HOST_TRACE/MING_LSP_TRACE 后按步设置(保留 MING_CC 等工具链/代理;MCP driver 子服务器同样剥离;外层 spawnSync 超时=内部 --timeout+10s,driver 先自行超时/信号树杀清理);人读多行;--json 输出 {date,node,ming,quick,metrics,limits,gate}(顶层键不变);--gate 对比基线阈值(tests/perf.baseline.json;quick 模式只核对 startup/check_50k/peak_rss 三项,超限 exit 1 且 stderr 具名 FAIL;通过 exit 0);--baseline <path> 指定基线;--write-baseline [path] 写基线(阈值=实测×余量:startup/check/run/overhead 与新增 2 项延迟 ×1.5,peak_rss/run_hello_rss/缓存命中 RSS 与新增 8 项体积 ×1.3;缺省 tests/perf.baseline.json);--limit-startup-ms/--limit-check-ms/--limit-rss-mb 覆盖阈值(非负数字,可小数);--count N 取样次数;--quick 单次取样;只接受上述旗标
  * ming cc --target <triple> / --target-list(C3,plan §26.3):交叉编译目标解析(零依赖);支持 x86_64-windows-gnu/i686-windows-gnu/x86_64-linux-gnu/aarch64-linux-gnu/x86_64-linux-musl/x86_64-macos/aarch64-macos;选择优先级 MING_CROSS_CC(最高,任意目标,强制使用;MING_CROSS_CC_FLAGS 空格分隔附加参数)→ 同宿主目标(MING_CC → gcc/clang/cc → 已知便携位置)→ 交叉目标(zig cc -target <triple> → <triple>-gcc 含 mingw 别名 → <triple>-clang);MING_CC 仅用于同宿主目标;未知目标/无可用工具链 → exit 1 具名错误且不产半成品(--json 为 {ok:false,error});--emit-c 只发射 C 源并忽略 --target(不要求工具链);--target-list 打印目标列表(含宿主)exit 0;输出后缀按 target(windows → .exe);仅 C 后端,不自动下载工具链
  * ming build --target web [file.ming] [--out <目录>] [--title <文本>] [--json](C2,plan §26.4):把 wasm-eligible 纯函数打包为离线自包含静态站点(默认输出 <项目根或 cwd>/dist/web:index.html / ming-web.js / program.json / app.wasm);无 eligible 函数 → exit 1 具名错误且不产半成品;未知 target → exit 1(可用: web, native);--clean-cache 与 --target web 互斥(exit 1);--with-source/--no-opt/--no-dist 在 web 目标下忽略(人读模式 stderr 注明);文档 docs/web-target.md;示例 examples/web_fib.ming
  * ming build --target native [file.ming] [--out <目录>] [--json](plan §31.2):C 后端静态类型子集 AOT——经与 ming cc 同一资格分析/C 发射源编译为本机可执行(默认输出 <项目根或 cwd>/dist/native/<base>.c + <base><exe后缀>;win32 为 .exe);不支持形态具名 C1 拒绝(不写 .c/exe);未知 target → exit 1(可用: web, native);--clean-cache 与 native 互斥(exit 1);--with-source/--no-opt/--no-dist/--title 在 native 目标下忽略(人读模式 stderr 注明);无构建缓存/无交叉编译/无 --static;需 gcc 或 clang(探测顺序同 ming cc/MING_CC);文档 docs/native-target.md
`.trim();

function parseArgs(argv) {
  const flags = new Set();
  const opts = {};
  const rest = [];
  const dashRest = []; // v0.52:'--' 之后的程序参数,不再混入文件位置参数
  const errors = [];
  let afterDoubleDash = false;
  // C1:perf 的取值旗标(--baseline/--count/--limit-*)登记于此;--write-baseline 的值可选,由 cmdPerf 从 rest 解析。
  const VALUE_FLAGS = new Set(['max-steps', 'max-alloc', 'max-ms', 'out', 'proof-format', 'proof-manifest', 'from', 'stub', 'host', 'filter', 'baseline', 'count', 'limit-startup-ms', 'limit-check-ms', 'limit-rss-mb', 'target', 'title', 'verdict-out']); // 空格分隔取值的参数
  const NUMERIC_FLAGS = new Set(['max-steps', 'max-alloc', 'max-ms', 'count']);
  const FLOAT_FLAGS = new Set(['limit-startup-ms', 'limit-check-ms', 'limit-rss-mb']); // 非负数字(整数或小数,如 0.001)
  const takeValue = (name, i) => {
    const nxt = argv[i + 1];
    if (nxt === undefined || nxt === '--' || /^--/.test(nxt) || /^-[A-Za-z]/.test(nxt)) {
      errors.push(`--${name} 需要一个值`);
      return null;
    }
    if (NUMERIC_FLAGS.has(name) && !/^\d+$/.test(nxt)) {
      errors.push(`--${name} 需要非负整数,得到 "${nxt}"`);
      return null;
    }
    if (FLOAT_FLAGS.has(name) && !/^\d+(?:\.\d+)?$/.test(nxt)) {
      errors.push(`--${name} 需要非负数字,得到 "${nxt}"`);
      return null;
    }
    return nxt;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (afterDoubleDash) { dashRest.push(a); continue; }
    if (a === '--') { afterDoubleDash = true; continue; }
    if (a.startsWith('--')) {
      // 只按第一个 '=' 切分:取值旗标(如 --verdict-out=a=b.json)的值原样保留后续 '='。
      const rawFlag = a.slice(2);
      const eqIdx = rawFlag.indexOf('=');
      const k = eqIdx < 0 ? rawFlag : rawFlag.slice(0, eqIdx);
      const v = eqIdx < 0 ? undefined : rawFlag.slice(eqIdx + 1);
      flags.add(k);
      if (v !== undefined) {
        if (NUMERIC_FLAGS.has(k) && !/^\d+$/.test(v)) errors.push(`--${k} 需要非负整数,得到 "${v}"`);
        else if (FLOAT_FLAGS.has(k) && !/^\d+(?:\.\d+)?$/.test(v)) errors.push(`--${k} 需要非负数字,得到 "${v}"`);
        else opts[k] = v;
      } else if (VALUE_FLAGS.has(k)) {
        const val = takeValue(k, i);
        if (val !== null) { i += 1; opts[k] = val; }
      }
    } else if (a === '-o') {
      const nxt = argv[i + 1];
      if (nxt === undefined || nxt === '--' || nxt.startsWith('-')) errors.push('-o 需要一个目录');
      else { i += 1; opts.out = nxt; }
    } else if (a.startsWith('-') && a.length > 1 && !/^-\d/.test(a)) {
      flags.add(a.slice(1));
    } else {
      rest.push(a);
    }
  }
  return { flags, opts, rest, dashRest, errors };
}

function printDiags(diags, json) {
  if (json) return;
  for (const d of diags) {
    process.stderr.write(formatDiag(d, process.stderr.isTTY) + '\n');
  }
}

// diagJson 自 v0.69 起由 src/diag.js 导出(单一事实来源,与 eval Err 载荷共用同一映射);
// 此处经 loadCore 解构绑定,全部调用点行为逐字不变。

function sortDiags(diags) {
  return diags.slice().sort((a, b) =>
    (a.span?.file ?? '').localeCompare(b.span?.file ?? '') ||
    (a.span?.line ?? 0) - (b.span?.line ?? 0) ||
    (a.span?.col ?? 0) - (b.span?.col ?? 0));
}

async function loadAndCheck(file, { json, silent = false } = {}) {
  await loadCheckCore();
  const checker = new Checker(file);
  // 审查修复:返回该次检查的 (展示路径 → 绝对路径) 映射,供目录模式诊断归一/去重/归属
  // (被 use 的模块 span.file 可能是相对展示路径,如 "lib.ming",不能单靠 path.resolve)。
  const fileMap = new Map();
  const collectFileMap = () => {
    fileMap.clear();
    for (const m of checker.modules) if (m && m.absPath) fileMap.set(m.file, m.absPath);
    fileMap.set(file, path.resolve(file));
  };
  let result;
  try {
    result = checker.run();
  } catch (e) {
    if (e instanceof MingError) {
      printDiags(e.diags, json);
      if (json && !silent) process.stdout.write(JSON.stringify({ ok: false, diagnostics: diagJson(e.diags) }, null, 2) + '\n');
      collectFileMap();
      return { ok: false, result: null, diags: e.diags, fileMap };
    }
    throw e;
  }
  for (const m of result.modules) cacheSourceLines(m.file, m.src);
  const diags = sortDiags(result.diags);
  const errors = diags.filter(d => d.severity === SEVERITY.ERROR);
  printDiags(diags, json);
  if (json && !silent) {
    process.stdout.write(JSON.stringify({
      ok: errors.length === 0,
      files: result.modules.map(m => m.file),
      diagnostics: diagJson(diags),
    }, null, 2) + '\n');
  }
  collectFileMap();
  return { ok: errors.length === 0, result, diags, fileMap };
}

// ---------- v0.53 阶段1:strict wasm(--strict-wasm / MING_WASM_STRICT=1)----------
// strict 模式把"静默回落"变成可见失败:eligible>0 但编译/实例化回落 → 退出码 2 并点名原因。
// 判定本体在 src/wasm.js 的 wasmLayerStatus(纯函数);此处只做旗标仲裁与输出。
function strictWasmOn(flags) {
  return flags.has('strict-wasm') || process.env.MING_WASM_STRICT === '1';
}
function strictWasmConflict(flags) {
  return strictWasmOn(flags) && (flags.has('tree') || flags.has('no-wasm'));
}
const STRICT_WASM_CONFLICT_MSG = '--strict-wasm 与 --tree/--no-wasm 互斥(strict 模式观测的正是 wasm 分层本身;先去掉 --tree/--no-wasm)';

// ---------- run ----------
// O0.1(plan §4.16,MING_STATS=1):run 结束后的观测出口——向 stderr 打一行 JSON。
// 不带 MING_STATS=1 时零输出;stdout 与退出码不受影响(逐字一致)。
// 字段口径:
//   instr      = 编译器函数表指令总数(compileResult 汇总;tree 引擎无字节码 → null)
//   steps      = 引擎既有 this.steps(tree 与 VM 同口径;wasm 循环头/调用按 +50 计)
//   deepCopy   = interp.js deepCopy 入口计数(双引擎共用同一实现;含容器递归内层调用)
//   alloc      = 引擎累计分配(allocBytes 终值,Vec/Map 按元素、str 按字符;tree 引擎 N/A → null)
//   concat     = VM CONCAT opcode case 计数;callMethod = CALLMETHOD 同(tree 恒 0)
// wasm 真实执行段不计入(eligible 函数在 wasm 内原生执行,不经过 JS 执行循环)。
// 范围:走 cmdRun 的执行(= `ming run`,以及共用该入口的 `ming tools` 工具执行——strict-wasm 回落路径(exit 2,未运行)不发射,审查 NOTE-1 登记;
// 工具是真实工作负载,同为优化观测对象);test/fmt/doc/check 等不输出。
function emitRunStats(interp) {
  if (process.env.MING_STATS !== '1') return;
  let instr = null;
  const fns = interp?.compiled?.functions;
  if (Array.isArray(fns)) {
    instr = 0;
    for (const f of fns) instr += f?.code?.length ?? 0;
  }
  const isTree = !interp?.compiled; // tree 引擎(纯 Interp 或 VMInterp tree 对照)无字节码
  const line = JSON.stringify({
    instr,
    steps: interp?.steps ?? 0,
    deepCopy: getDeepCopyCount(),
    alloc: isTree ? null : (interp?.allocBytes ?? 0),
    concat: interp?.statsConcat ?? 0,
    callMethod: interp?.statsCallMethod ?? 0,
  });
  process.stderr.write(line + '\n');
}

// ---------- ADR-034(plan §23 Wave 2 B2):分配可观测(--mem-report / MING_ALLOC_TRACE=1)----------
// 判定谓词(唯一):环境量只认精确 '1'(与 MING_STATS 同款)。**只在 cmdRun 入口求值一次**,
// 构造(allocTrace / prebuilt enableAllocTrace)与发射判断共用同一布尔,不各读一次 env。
function allocReportOn(flags) {
  return flags.has('mem-report') || process.env.MING_ALLOC_TRACE === '1';
}

// 报告只走 stderr;构建 + 格式化 + 写入全程 try/catch:失败只在嵌套 try 里写一行具名提示,
// 绝不抛给 cmdRun 的 catch、绝不改退出码/诊断/程序输出。与 MING_STATS 同开时报告在前。
async function emitAllocReport(interp, flags, memReport, json) {
  if (!memReport) return;
  try {
    const { finalizeAllocReport, formatAllocReportText } = await lazyAllocReport();
    const engine = flags.has('tree') ? 'tree' : 'vm';
    const wasm = !flags.has('tree') && !flags.has('no-wasm');
    const report = finalizeAllocReport(interp.allocTrace, {
      total: interp.allocBytes,
      limit: interp.maxAlloc,
      engine,
      wasm,
    });
    const text = json ? JSON.stringify(report) : formatAllocReportText(report);
    process.stderr.write(text + '\n');
  } catch (e) {
    try {
      process.stderr.write('内存报告生成失败: ' + String(e?.message ?? e) + '\n');
    } catch { /* 尽力而为 */ }
  }
}

// ---------- v1.21 宿主 Future 桥驱动(plan §17.2/§17.4 W2-B;ADR-030 §6)----------
// v1.23 多挂起点(plan §19.5):hostPendings: Map<reqId, handle> + resumeWith(value, reqId);
// 驱动 race 所有在飞 promise,**只标记不注入**,只在被 await 的那个 reqId 上注入。
// `ming run prog.ming --host hostmod.mjs`
//
// 分工(逐条对应 ADR-030 §6.1/§6.3/§6.5 与 plan §17.2 的"装载在驱动、查找在调用点"):
//   · 装载 + 端口表构造 = **本驱动**(一次;默认导出必须是对象);
//   · 端口查找 / M4019 / 参数与返回白名单 / 注入值归一 / M4020 / M4025 / M4026 = **引擎**
//     (在调用点,带 span 与 Ming 调用栈 —— 驱动不另造这些消息);
//   · 派发与等待 / reject → M4022 = **驱动**:引擎同步返回 { paused:true, reason:{kind:'host-await',...} },
//     驱动 race 宿主 Promise,在被 await 的那个 reqId 上 interp.resumeWith(value, reqId) 续跑。
//
// **为什么"真挂起"在这里成立**:引擎是同步的(ADR-028 的 432/432 全部依赖这一点),
// 它遇到未决宿主句柄只记录挂起原因并返回哨兵,**帧原样保留**;等待发生在驱动的
// `await` 上。于是 runMain 在 Promise 未决期间**已经返回**,VM 已让出(不是忙等到底)。

// 码名兜底(降级路径):M4022 现已登记进 src/diag.js 的 CODES,正常路径由 CODES 命名。
// 本兜底只在**极端降级**时生效(CODES 被裁剪 / 产物内 diag 版本不匹配),保证码本身与消息
// 意义上不丢失,绝不渲染成 `M4022[unknown]`。
// v1.23.1(独立审查 MINOR-4):M4023 已退役,故从兜底表删除 —— 给永不再发的码留降级命名路径,
// 只会误导后来者把它当成活码。
const HOST_CODE_NAME_FALLBACK = { M4022: 'host-protocol-error' };

// `--host` 的适用面(旗标纪律,plan §17.4 W2-B):只有 run(以及与 run 共用 cmdRun 的
// tools)执行宿主端口。这四个命令对 `--host` **具名拒绝**(不静默忽略——静默会让
// "为什么 check 说没问题但 run 报 M4019"变成无从查起的差异)。
const HOST_IRRELEVANT_CMDS = new Set(['check', 'test', 'build', 'cc', 'doctor', 'api', 'explain', 'effects', 'perf']);

function hostProtocolMessage(portName, reason) {
  // ADR-030 §6.3 的模板逐字:`宿主端口 <名> 违反宿主协议:<原因>(宿主实现必须在
  // --host 模块内按协议返回值)`。原因标签取 §6.3 表格的左列(throw / not-object /
  // bad-return / bad-int / bad-str / bad-bool)。
  return `宿主端口 ${portName} 违反宿主协议:${reason}(宿主实现必须在 --host 模块内按协议返回值)`;
}

// M4022 的 Panic 构造:codeName 供 panicDiag 兜底命名;span/栈若引擎挂在挂起原因上
// (reason.span / reason.stack)则透传 —— 否则驱动侧诊断没有 Ming 调用栈可比。
function hostProtocolPanic(portName, reason, pauseReason = null) {
  const p = new Panic('M4022', hostProtocolMessage(portName, reason), pauseReason?.span ?? null);
  p.codeName = HOST_CODE_NAME_FALLBACK.M4022;
  if (Array.isArray(pauseReason?.stack)) p.stack = pauseReason.stack.slice();
  return p;
}

// 挂起原因的形状(ADR-030 §5.4):{ kind:'host-await', fn, reqId, args }。
// 只认 kind==='host-await';其它 kind(探针面暂停)不归本驱动管,原样上报(§6.5)。
function isHostAwait(res) {
  return res?.paused === true && res.reason?.kind === 'host-await';
}

// 装载宿主模块。返回 { ok:true, ports, path } | { ok:false, error } | { ok:false, protocol }。
// 两类别混在一起是刻意的:
//   · **加载失败**(路径不存在/语法错误)→ CLI 输入错误,具名 + exit 1(用户拼错路径
//     不是宿主实现违约,不该拿到 panic 码);
//   · **默认导出不是对象** → 宿主违约 M4022 + exit 101(ADR-030 §6.1:不静默当成
//     "没有端口",否则每个端口都变 M4019,诊断指错方向)。
export async function loadHostModule(spec) {
  const abs = path.resolve(spec);
  let st = null;
  try { st = fs.statSync(abs); } catch { st = null; }
  if (!st) return { ok: false, error: `--host 无法加载宿主模块 "${abs}": 文件不存在` };
  if (!st.isFile()) return { ok: false, error: `--host 需要宿主模块文件(得到目录 "${abs}")` };
  let mod;
  try {
    mod = await import(pathToFileURL(abs).href);
  } catch (e) {
    return { ok: false, error: `--host 无法加载宿主模块 "${abs}": ${e?.message ?? e}` };
  }
  const ports = mod?.default;
  if (ports === null || typeof ports !== 'object' || Array.isArray(ports)) {
    const got = ports === null ? 'null' : Array.isArray(ports) ? 'array' : typeof ports;
    return { ok: false, protocol: `not-object: --host 模块的默认导出必须是对象(得到 ${got})` };
  }
  return { ok: true, ports, path: abs };
}

// 驱动循环(v1.23.0 多挂起点恢复协议,plan §19.5)。语义(不是伪码):
//   1. 引擎返回 paused && reason.kind==='host-await' → want = reason.reqId
//      (**当前正被 await 的那一个**挂起点,不是"最近 settle 的"那个)
//   2. hostPendings.get(want):
//        · 已 settled → resumeWith(value, want) 直接注入(注入只发生在"它正被 await"时)
//        · 未 settled → Promise.race 所有在飞 promise(**零忙等**,不轮询)
//   3. race winner **只标记不注入**:winner 的 settled/value 落盘后继续循环;
//      若 winner 不是 want,它的值就缓存着,等它自己被 await 时由 2 注入。
//      —— 这是本协议唯一不会把值推到错误栈位的写法(注入必须匹配当前挂起帧的栈深)。
// 宿主 Promise reject:同样**先缓存**(state = `error` + error,由引擎在 AWAIT 侧收口 M4022),
// 等该句柄被 await 时才按 ADR-030 §6.3 的模板发 M4022 —— 消息与 v1.21 逐字一致,
// 不在 race 处直接抛。
// 驱动与解释器协议不一致(hostPendings 缺失 / reqId 查无此句柄)一律 M4001 具名失败,
// 绝不静默续跑(把 undefined 当值推栈 = plan H3 的失败形态)。
// 端口查找/派发是**引擎**的职责(调用点才能带 span 与 Ming 调用栈):驱动不重放派发,
// 也不清理句柄(状态归引擎)。`ports` 保留在签名里只为既有直调方零改动。
// 观测面(MING_HOST_TRACE=1):每次暂停/恢复向 stderr 打一行时间戳,格式与 v1.21 相同。
// 用途只有一个 —— **证明"真挂起"**:suspend 行的时刻 = runMain/上一个 resumeWith
// 返回之后、本次 `await`(race)之前;它早于宿主 Promise 的 resolve 时刻即证明 VM 已
// 让出(不是忙等到底)。默认关闭,零输出、零耗时面变化(与 MING_STATS 同款观测纪律)。
function hostTraceOn() { return process.env.MING_HOST_TRACE === '1'; }

function hostDriverMismatchPanic(detail, pauseReason = null) {
  const p = new Panic('M4001',
    `内部错误:驱动与解释器不一致:${detail}(宿主驱动要求 v1.23 多挂起点协议:hostPendings: Map<reqId, handle> + resumeWith(value, reqId))`,
    pauseReason?.span ?? null);
  if (Array.isArray(pauseReason?.stack)) p.stack = pauseReason.stack.slice();
  return p;
}

export async function driveHostLoop(interp, ports, res) {
  let cur = res;
  // 本轮暂停的观测起点(trace 关闭时为 null,零开销)。
  let trace = null;
  while (cur?.paused) {
    if (!isHostAwait(cur)) return cur; // 探针面/其它暂停:原样上报
    const reason = cur.reason;
    const name = reason.fn;
    const want = reason.reqId;
    if (typeof interp.resumeWith !== 'function') {
      // 引擎返回了宿主挂起却没有 resumeWith = 引擎未接宿主驱动(plan §17.4 W2-A 的
      // 交付面)。fail-closed,不静默 exit 0 —— 否则"程序没跑完却报成功"。
      process.stderr.write('宿主驱动:引擎返回 host-await 挂起但未提供 resumeWith(宿主驱动接入不完整,plan §17.4 W2-A)\n');
      return { value: undefined, exitCode: 2, paused: false, driverError: true };
    }
    const pendings = interp.hostPendings;
    if (!(pendings instanceof Map)) {
      // v1.22 及以前的单句柄形态(hostPending/pendingPromise)无法按 reqId 恢复:
      // 具名失败(不静默降级成"等待最近一个 promise"——那是错值恢复)。
      throw hostDriverMismatchPanic(
        `引擎未提供 hostPendings Map${interp.hostPending ? '(当前仍是 v1.22 单句柄 hostPending 形态)' : ''}`,
        reason);
    }
    const h = pendings.get(want);
    if (!h) {
      // 驱动与解释器不一致(句柄已被清理 / reqId 不匹配):不静默,不拿别的句柄顶替。
      throw hostDriverMismatchPanic(
        `挂起请求 reqId=${want}(端口 ${name})在 hostPendings 中不存在`, reason);
    }

    // v1.23.1(自审):显式三态(pending / value / error)取代 settled + settledByReject。
    // ① error → 引擎已在 AWAIT 侧收口(消息单一来源);驱动若到这里说明协议不一致,
    //    具名 fail-closed 而不是自己再拼一份 M4022 文本(双路径必漂移)。
    if (h.state === `error`) {
      // 宿主 Promise reject → 引擎按统一模板发 M4022(消息单一来源);本调用必抛,不返回。
      interp.raiseHostReject(want);
      throw hostDriverMismatchPanic(`引擎未因 reject 抛出(raiseHostReject 缺失)`, reason);
    }
    // ② value → 此刻才是注入时机(winner 缓存的值在这里才落到正确的栈位)。
    if (h.state === `value`) {
      if (trace) {
        process.stderr.write(`[host] resumed fn=${name} reqId=${want} waitedMs=${(performance.now() - trace.at).toFixed(3)}\n`);
        trace = null;
      }
      cur = interp.resumeWith(h.value, want);
      // 恢复期 panic(注入越界 M4002、挂起次数上限 M4020、嵌套 driver 禁区等)由引擎以
      // `{ error }` **返回**而非抛出(ADR-028 §5 R3 的展开路径)。这里必须如实上报:
      // 否则 cmdRun 会按 exitCode 0 收尾,把失败伪装成成功。
      if (cur && cur.error) throw cur.error;
      continue;
    }

    // ③ 未 settled → race 所有在飞 promise。只等待,不注入。已缓存 reject 的句柄不再入 race
    //   (其 promise 已 reject,再 race 会立刻重复赢出 → 空转;它的错误等被 await 时报)。
    const entries = [...pendings.entries()].filter(([, x]) => x && x.state === `pending`);
    if (entries.length === 0) {
      // 当前挂起点未 settled 却没有任何可等待的 promise = 簿记破坏;别 await 空 race
      // (Promise.race([]) 永不 resolve → 假挂起/超时),具名失败。
      throw hostDriverMismatchPanic(
        `挂起请求 reqId=${want}(端口 ${name})未 settled,但 hostPendings 中没有可等待的 promise`, reason);
    }
    const traceOn = hostTraceOn();
    const tSuspend = traceOn ? performance.now() : 0;
    if (traceOn) {
      trace = { at: tSuspend };
      process.stderr.write(`[host] suspend fn=${name} reqId=${want} t=${tSuspend.toFixed(3)}\n`);
    }
    const raced = await Promise.race(entries.map(([id, x]) =>
      Promise.resolve(x.promise).then(
        (v) => ({ id, ok: true, v }),
        (e) => ({ id, ok: false, e }),
      )));
    const tgt = pendings.get(raced.id);
    if (!tgt) continue; // 已被判失败/清理:继续等(不注入、不改值)
    // **只标记,不注入** —— 注入发生在下一轮 if (h.state === `value`) 分支,且只对 want 发生。
    // **只标记,不注入**:state 是唯一事实来源,注入/报错都留到"该 reqId 正被 await"的那一轮。
    if (raced.ok) {
      tgt.state = `value`;
      tgt.value = raced.v;
    } else {
      tgt.state = `error`;
      tgt.error = raced.e;
    }
    if (traceOn && raced.id !== want) {
      // 新增观测行(不改既有行字段):winner 不是被 await 的那个 → 值只是缓存。
      process.stderr.write(`[host] settled fn=${tgt.name ?? name} reqId=${raced.id} ok=${raced.ok ? 1 : 0} t=${performance.now().toFixed(3)}\n`);
    }
  }
  return cur;
}

// v0.57 tools AOT:prebuilt 非空(缓存命中)时跳过 loadAndCheck 与 interp 构造,
// 直接用调用方装配好的 VMInterp 运行;其余 runMain/panic/RangeError/内部错误路径
// 与原逻辑完全共用 —— 输出与退出码逐字一致。
async function cmdRun(file, flags, opts, programArgs, prebuilt = null) {
  await loadRunCore();
  const json = flags.has('json');
  // ADR-034:分配可观测谓词只在入口算一次(非 prebuilt 的 interpOpts、prebuilt 的
  // enableAllocTrace、四处发射共用这一布尔)。
  const memReport = allocReportOn(flags);
  // O1(plan §4.16.3):--no-opt 关闭字节码优化管线(默认开)。经 env 传入 compile()
  // 单点钩子(VMInterp 内部编译 / strict 预编译 / build / tools 全部 compile() 调用点
  // 统一生效);env 被子进程继承(spawn worker 从源码编译,保持同一优化口径)。
  if (flags.has('no-opt')) process.env.MING_NO_OPT = '1';
  if (!file) return fail('run 需要一个 .ming 文件', json);
  if (strictWasmConflict(flags)) return fail(STRICT_WASM_CONFLICT_MSG, json);
  const c = prebuilt ? { ok: true, result: prebuilt.result, diags: [] } : await loadAndCheck(file, { json, silent: true });
  if (!c.ok) {
    if (json) {
      process.stdout.write(JSON.stringify({ ok: false, exit_code: 1, diagnostics: diagJson(c.diags) }, null, 2) + '\n');
    }
    return 1;
  }
  const result = c.result;
  // O0.1:MING_STATS=1 时清零 deepCopy 计数(统计本次 run 的编译+执行;loadCore 此刻已完成,
  // 绑定可用;未开启 MING_STATS=1 时零开销)
  if (process.env.MING_STATS === '1') resetDeepCopyCount();

  // v1.21 宿主驱动(plan §17.2 / ADR-030 §6.1):装载 `--host` 模块,构造端口表。
  // 装载期失败分两类(见 loadHostModule 注释):加载失败 = CLI 输入错误 exit 1;
  // 默认导出不是对象 = 宿主违约 M4022 exit 101。不带 --host 时本段零开销、零行为变化
  // (hostPorts 保持 null,interp 选项与实例属性都不多一个键)。
  let hostPorts = null;
  const hostSpec = typeof opts.host === 'string' ? opts.host : null;
  if (hostSpec) {
    const loaded = await loadHostModule(hostSpec);
    if (!loaded.ok) {
      if (loaded.protocol) {
        // 宿主违约:走与运行时 M4022 同一条 panic 渲染(exit 101 + 命名诊断)
        const p = hostProtocolPanic('--host', loaded.protocol, null);
        const d = panicDiag(p, result);
        if (json) {
          process.stdout.write(JSON.stringify({ ok: false, exit_code: 101, diagnostics: [d.toJson()] }, null, 2) + '\n');
        } else {
          process.stderr.write(formatDiag(d, process.stderr.isTTY) + '\n');
        }
        return 101;
      }
      return fail(loaded.error, json);
    }
    hostPorts = loaded.ports;
  }

  // v0.53 strict:先判定 wasm 分层,回落 → 退出码 2(不运行);预编译产物传给 VM 避免双份 compile。
  // 非 strict 不进入此分支 —— 现状静默回落行为逐字不变。
  // (prebuilt 仅来自 tools 缓存路径,strict 旗标下缓存路径整体回退,此分支不会进入。)
  let strictStatus = null;
  let strictCompiled = null;
  if (strictWasmOn(flags) && !flags.has('tree') && !prebuilt) {
    strictCompiled = compile(result);
    strictStatus = wasmLayerStatus(result, strictCompiled);
    if (strictStatus.status === 'fallback') {
      const why = strictStatus.reason ?? '未知原因';
      if (json) {
        process.stdout.write(JSON.stringify({ ok: false, exit_code: 2, wasm_status: 'fallback', error: why }, null, 2) + '\n');
      } else {
        process.stderr.write(`strict-wasm: ${why}\n`);
      }
      return 2;
    }
  }

  let interp;
  if (prebuilt) {
    interp = prebuilt.interp;
    // ADR-034 §5.4 选项 (b):prebuilt 不经 interpOpts;构造期不执行程序(不产生计费),
    // 执行前 enableAllocTrace(幂等)使 trace 就绪,与源码路径同口径。
    if (memReport) interp.enableAllocTrace();
  } else {
    const interpOpts = {
      capture: json,
      noWasm: flags.has('no-wasm'),
      maxSteps: opts['max-steps'] ? Number(opts['max-steps']) : Infinity,
      maxAlloc: opts['max-alloc'] ? Number(opts['max-alloc']) : 268_435_456,
      maxMs: opts['max-ms'] ? Number(opts['max-ms']) : 600_000,
      allocTrace: memReport,
    };
    if (strictStatus) interpOpts.precompiled = strictCompiled;
    // v1.21:端口表随实例交给引擎 —— 端口**查找**必须发生在调用点(引擎发 M4019 时
    // 才有 span 与 Ming 调用栈;ADR-030 §6.3 的实施注)。两个落点都设:构造选项(引擎
    // 在构造期读取)与实例属性(引擎在调用期读取),不给引擎实现挑落点制造缺口。
    if (hostPorts) interpOpts.hostPorts = hostPorts;
    interp = flags.has('tree') ? new Interp(result, interpOpts) : new VMInterp(result, interpOpts);
  }
  if (hostPorts) interp.hostPorts = hostPorts; // prebuilt 路径同样装配(缓存命中不跳驱动)
  // v0.53 additive:run --json 的 wasm_status(vm 模式;tree 无 wasm 分层,键集保持不变)。
  // 非 strict 时仅 --json 输出才判定(惰性);strict 时复用运行前的判定(字符串化)。
  // --no-wasm:wasm 层未参与执行,不输出该字段(否则会被误读为"wasm 已跑过")。
  let statusCache = strictStatus ? strictStatus.status : null;
  const wasmStatusField = () => {
    if (flags.has('tree') || flags.has('no-wasm')) return undefined;
    if (statusCache === null) statusCache = wasmLayerStatus(result, interp.compiled).status;
    return statusCache;
  };
  const t0 = Date.now();
  try {
    // v1.21 宿主驱动(v1.23 多挂起点):引擎同步返回挂起哨兵,驱动 race 在飞 Promise 后
    // resumeWith(value, reqId) 续跑,直到不再 paused。不带 --host 时这就是原来那一行
    // `interp.runMain(programArgs)` 单次调用(paused 也不可能发生:无宿主端口可挂起)。
    let runRes = interp.runMain(programArgs);
    if (hostPorts && runRes?.paused) runRes = await driveHostLoop(interp, hostPorts, runRes);
    const exitCode = runRes.exitCode ?? 0;
    if (json) {
      const out = {
        ok: true, engine: flags.has('tree') ? 'tree' : 'vm', wasm: !flags.has('tree') && !flags.has('no-wasm'), exit_code: exitCode, ms: Date.now() - t0,
        stdout: interp.flushCaptured(), stderr: '',
      };
      const ws = wasmStatusField();
      if (ws) out.wasm_status = ws;
      process.stdout.write(JSON.stringify(out, null, 2) + '\n');
    }
    await emitAllocReport(interp, flags, memReport, json);
    emitRunStats(interp);
    return exitCode;
  } catch (e) {
    if (e instanceof Panic) {
      const d = panicDiag(e, result);
      if (json) {
        const dj = d.toJson();
        if (e.cause) {
          dj.cause = {
            code: e.cause.code, message: e.cause.message,
            stack: (e.cause.stack ?? []).map(f => `at ${f.name} (${f.file}:${f.line}:${f.col})`),
          };
        }
        const pout = {
          ok: false, engine: flags.has('tree') ? 'tree' : 'vm', wasm: !flags.has('tree') && !flags.has('no-wasm'), exit_code: 101, ms: Date.now() - t0,
          stdout: interp.flushCaptured(), stderr: '',
          diagnostics: [dj],
        };
        const pws = wasmStatusField();
        if (pws) pout.wasm_status = pws;
        process.stdout.write(JSON.stringify(pout, null, 2) + '\n');
      } else {
        process.stderr.write(formatDiag(d, process.stderr.isTTY) + '\n');
        if (e.stack.length) {
          process.stderr.write('调用栈(Ming 层,最新在前):\n');
          for (const f of e.stack.slice().reverse()) {
            process.stderr.write(`  at ${f.name} (${f.span?.file ?? '?'}:${f.span?.line ?? 0}:${f.span?.col ?? 0})\n`);
          }
        }
        // v0.30 错误链:panic 携带的下级错误(scoped 子任务的真实码与栈)
        if (e.cause) {
          process.stderr.write(`Caused by ${e.cause.code}[${e.cause.message}]\n`);
          for (const f of e.cause.stack ?? []) {
            process.stderr.write(`  at ${f.name} (${f.file}:${f.line}:${f.col})\n`);
          }
        }
      }
      await emitAllocReport(interp, flags, memReport, json);
      emitRunStats(interp);
      return 101;
    }
    if (e instanceof RangeError) {
      // JS 栈溢出兜底(深嵌套表达式等),按 M4005 报告而不是内部错误
      if (json) {
        const rout = {
          ok: false, engine: flags.has('tree') ? 'tree' : 'vm', wasm: !flags.has('tree') && !flags.has('no-wasm'), exit_code: 101, ms: Date.now() - t0,
          stdout: interp.flushCaptured(), stderr: '',
          diagnostics: [{ code: 'M4005', name: 'stack-overflow', severity: 'error', message: '调用栈过深(递归或嵌套过深)' }],
        };
        const rws = wasmStatusField();
        if (rws) rout.wasm_status = rws;
        process.stdout.write(JSON.stringify(rout, null, 2) + '\n');
      } else {
        process.stderr.write('M4005[stack-overflow]: 调用栈过深(递归或嵌套过深);提示:改写为循环\n');
      }
      await emitAllocReport(interp, flags, memReport, json);
      emitRunStats(interp);
      return 101;
    }
    if (json) {
      process.stdout.write(JSON.stringify({
        ok: false, exit_code: 2, ms: Date.now() - t0,
        stdout: interp.flushCaptured(), stderr: '',
        internal_error: String(e?.stack ?? e),
      }, null, 2) + '\n');
    } else {
      process.stderr.write(`内部错误(这是 Ming 工具链的 bug,请报告):${e?.stack ?? e}\n`);
    }
    await emitAllocReport(interp, flags, memReport, json);
    emitRunStats(interp);
    return 2;
  }
}

function panicDiag(p, result) {
  const mod = result.modules.find(m => m.file === p.span?.file) ?? result.entry;
  if (mod) cacheSourceLines(mod.file, mod.src);
  const d = new Diagnostic(p.code, SEVERITY.ERROR, p.message, p.span ?? null);
  // v1.21(plan §17.2 / ADR-030 §6.3):驱动侧新增码(M4022[host-protocol-error];
  // v1.23 起 M4023 已退役,不存在该码的构造路径)
// 的码名以 src/diag.js CODES 为单一事实来源;CODES 未登记时用 Panic.codeName 兜底命名,
  // 绝不渲染成 `M4022[unknown]`(码本身不变,CODES 优先、本分支是降级路径)。
  // 实例自有属性遮蔽原型上的 name getter,toJson 走同一条读取,文本/JSON 两侧一致。
  if (p.codeName && CODES[p.code] === undefined) {
    Object.defineProperty(d, 'name', { value: p.codeName, enumerable: true, configurable: true });
  }
  return d;
}

// ---------- check ----------
// projectDir(可选,v1.2.6 R-20):项目模式(main 无文件参数、entry 来自 ming.toml)下由
// projectEntry 传入 ming.toml 所在目录 —— provenance manifest 的 sources 用它做项目相对化
// (否则 entry 的解析后绝对路径会进入 manifest,违背协议 §4.5 "无绝对路径"承诺)。
async function cmdCheck(files, flags, opts = {}, projectDir = null, status = null, cacheOut = null) {
  await loadCheckCore();
  // plan §27.1:可选内部收集器(仅 cmdCheckCached 的未命中路径传入)——收集全部已加载模块
  // 的 absPath+源文本供记录 deps;非缓存调用传 null,行为逐字不变。
  const collectCacheModules = (checker) => {
    if (!cacheOut) return;
    for (const m of checker.modules) {
      if (m && typeof m.absPath === 'string' && typeof m.src === 'string') {
        cacheOut.modules.push({ absPath: m.absPath, src: m.src });
      }
    }
  };
  const json = flags.has('json');
  // plan §28.3(v1.27.0):--verdict / --verdict-out 统一裁决/假设工件(仅 check 消费)。
  // --verdict:stdout 只输出单个裁决 JSON;--verdict-out <path>:同一 JSON 原子写文件,
  // 不改变普通 check 的 stdout/exit。两者都让本调用绕过增量缓存(不读不写不日志)。
  const verdict = flags.has('verdict');
  const verdictOut = opts['verdict-out'];
  const verdictActive = verdict || verdictOut !== undefined;
  // plan §30.1(v1.27.x):--contract-coverage 契约覆盖率指标(仅 check 消费的纯观测旗标:
  // 不改诊断/退出码/证明;构建模块按需加载,非旗标路径零开销/零行为变化)。
  const contractCoverageOn = flags.has('contract-coverage');
  // plan §25 B5 watch:可选 status 收集器区分「前置参数/配置/输入错误」(fatal → watch 不建监听)
  // 与「源诊断 error」(非 fatal → watch 继续监听)。非 watch 调用不传 status,行为逐字不变。
  // verdict 模式的前置错误保持 stdout 干净(不混入 check --json 的 {ok:false,error}):只走 stderr 具名 exit 1。
  const failFatal = (msg) => { if (status) status.fatal = true; return fail(msg, json && !verdictActive && !contractCoverageOn); };
  // 互斥(具名 exit 1,不得静默忽略;先于 --proof-format/--proof-manifest 取值校验)。
  if (verdictActive) {
    const conflicts = [];
    if (flags.has('proof-report')) conflicts.push('--proof-report');
    if (flags.has('proof-format') || opts['proof-format'] !== undefined) conflicts.push('--proof-format');
    if (flags.has('proof-manifest') || opts['proof-manifest'] !== undefined) conflicts.push('--proof-manifest');
    if (flags.has('watch')) conflicts.push('--watch');
    if (contractCoverageOn) conflicts.push('--contract-coverage');
    if (conflicts.length) {
      return failFatal(`--verdict/--verdict-out 与 ${conflicts.join('、')} 互斥(证明工件模式与裁决模式分开;裁决自身已含义务摘要;先去掉其中一方)`);
    }
    if (verdictOut === '-') {
      return failFatal('--verdict-out 不支持 "-":裁决文档必须写成文件(与 --proof-manifest 同理由:stdout 只承载一个工件);请给出文件路径(如 --verdict-out verdict.json)');
    }
    if (verdictOut === '') {
      return failFatal('--verdict-out 需要一个值(得到空串;请给出文件路径,如 --verdict-out verdict.json)');
    }
  }
  // plan §30.1:--contract-coverage 互斥具名 exit 1(先于 --proof-format/--proof-manifest
  // 取值校验与任何输出/写盘);failFatal 已让本模式的前置错误只走 stderr、stdout 保持干净。
  if (contractCoverageOn) {
    const conflicts = [];
    if (flags.has('verdict') || opts['verdict-out'] !== undefined) {
      conflicts.push(flags.has('verdict') ? '--verdict' : '--verdict-out');
    }
    if (flags.has('proof-format') || opts['proof-format'] !== undefined) conflicts.push('--proof-format');
    if (flags.has('proof-manifest') || opts['proof-manifest'] !== undefined) conflicts.push('--proof-manifest');
    if (flags.has('watch')) conflicts.push('--watch');
    if (conflicts.length) {
      return failFatal(`--contract-coverage 与 ${conflicts.join('、')} 互斥(契约覆盖率只读本次 check 的已解析 AST,不与裁决/证明工件/监听模式同用;先去掉其中一方)`);
    }
  }
  // v0.52 阶段 3:--proof-report 证明报告 + --warn-unproven-index W3105 观测旗标。
  // 两旗标仅 check 消费;其他命令按既有风格忽略未知旗标(命令只读取自己认识的旗标)。
  const proofReport = flags.has('proof-report');
  const warnUnprovenIndex = flags.has('warn-unproven-index');
  // v1.1 S-1(plan §4.21):--proof-format smt-lib —— 把 checker 采集的证明义务 VC 导出为
  // SMT-LIB 2.0 文本(纯输出选项;退出码口径零变化)。未知取值不静默:显式报错 exit 1。
  // v1.3.0 S-3a(ADR-014 §6.2):新增取值 cert —— 自产线性(负环/Farkas 型)证书文本
  // (规范 docs/proof-protocol.md §10;判据与 SMT 导出同源,均为纯输出选项)。
  const proofFormat = opts['proof-format'];
  if (proofFormat !== undefined && proofFormat !== 'smt-lib' && proofFormat !== 'cert') {
    return failFatal(`--proof-format 仅支持 "smt-lib" 或 "cert"(得到 "${proofFormat}")`, json);
  }
  const proofSmt = proofFormat === 'smt-lib';
  const proofCert = proofFormat === 'cert';
  // v1.2.6 R-20(ADR-013):--proof-manifest <path> —— 证明工件 provenance manifest 旁车。
  // v1.3.1(manifest v2):放开到 cert 模式——manifest 描述本次导出实际产出的那个工件
  // (SMT-LIB 脚本或线性证书),`artifacts` 绑定该工件文本的 sha256(闭环单次导出的 TOCTOU 面)。
  // `-`(stdout)拒绝:同一 stdout 同时承载工件与 manifest 会互相污染,具名指向文件路径。
  const proofManifestPath = opts['proof-manifest'];
  if (proofManifestPath !== undefined) {
    if (!proofSmt && !proofCert) {
      return failFatal('--proof-manifest 需要与 --proof-format smt-lib 或 cert 同用(manifest 描述的就是该证明工件)', json);
    }
    if (proofManifestPath === '-') {
      return failFatal('--proof-manifest 不支持 "-":manifest 与证明工件同时写 stdout 会互相污染;请给出文件路径(如 --proof-manifest f.manifest.json)', json);
    }
  }
  // v0.53:--strict-wasm 仅在 check 通过后做 wasm 分层存活验证(fallback → 退出码 2);
  // 与 --tree/--no-wasm 互斥;非 strict 时 check 不编译,JSON 也不带 wasm_status。
  if (strictWasmConflict(flags)) return failFatal(STRICT_WASM_CONFLICT_MSG, json);
  if (!files.length) return failFatal('check 需要至少一个 .ming 文件', json);
  // §23 Wave 1 A1/A2:--deny-warnings 与目录参数递归扫描(跳过规则见 discoverMingFiles)。
  const denyWarnings = flags.has('deny-warnings');
  const expanded = expandDirArgs(files);
  const checkFiles = expanded.files;
  const dirMode = expanded.dirMode;
  // 审查修复:空目录仅当「全部输入展开后 0 文件」才失败;有其它有效输入时忽略并告警。
  if (checkFiles.length === 0 && expanded.emptyDirs.length) {
    if (status) status.fatal = true;
    const msg = `check: 目录中未发现 .ming 文件:${expanded.emptyDirs.join(', ')}`;
    // verdict 模式:前置输入错误不产出裁决文档(stdout 保持为空,stderr 具名 exit 1)。
    if (verdictActive) return failFatal(msg);
    if (json) {
      const out = { ok: false, error: msg, diagnostics: [] };
      if (denyWarnings) { out.deny_warnings = true; out.warnings = 0; }
      if (dirMode) {
        out.files = [];
        out.summary = { files: 0, errors: 0, warnings: 0 };
        out.results = [];
        if (expanded.issues.length) out.read_errors = expanded.issues;
      }
      process.stdout.write(JSON.stringify(out, null, 2) + '\n');
    } else {
      process.stderr.write(msg + '\n');
    }
    return 1;
  }
  if (expanded.emptyDirs.length) {
    // --verdict 模式 stderr 保持干净(数据进裁决 JSON;空目录告警被抑制);--verdict-out 单独
    // 使用时仍保持普通 check 的 stderr 逐字不变(告警照常输出)。
    if (!verdict) for (const d of expanded.emptyDirs) process.stderr.write(`check: 忽略空目录(未发现 .ming 文件):${d}\n`);
  }
  for (const it of expanded.issues) {
    if (!verdict) process.stderr.write(`check: 无法读取${it.file ? '文件' : '目录'} ${it.file ?? it.dir}: ${it.message}\n`);
  }
  let allOk = true;
  const rawDiagEntries = []; // [{ diag, fileMap }] —— 目录模式统一归一/去重
  const checked = [];
  // plan §28.3/§30.1:仅 verdict 或 --contract-coverage 模式收集本次实际解析/加载出的模块
  // (含抛 MingError 的 checker),供 assumptions 扫描 / 契约覆盖率统计;其余路径零额外开销/行为变化。
  const verdictModules = [];
  for (const f of checkFiles) {
    // proofAnnotate:仅 --proof-format smt-lib 生效时让 M3045/W3105 挂 proof_obligation_id/solver_status
    // (additive;不带新旗标时诊断对象零额外字段,既有 --json 逐字节不变)。
    // v1.3.0 S-3a:proofCert 只在 --proof-format cert 时为 true(VC 附证书数据 + vacuous 第二次求解;
    // 诊断注解面不扩展 —— 协议 §4.1 的字段口径仍只属 smt-lib)。
    const checker = new Checker(f, null, { warnUnprovenIndex, proofAnnotate: proofSmt, proofCert });
    const collectMap = () => {
      const fm = new Map();
      for (const m of checker.modules) if (m && m.absPath) fm.set(m.file, m.absPath);
      fm.set(f, path.resolve(f));
      return fm;
    };
    try {
      const result = checker.run();
      collectCacheModules(checker);
      if (verdictActive || contractCoverageOn) for (const m of checker.modules) verdictModules.push(m);
      for (const m of result.modules) cacheSourceLines(m.file, m.src);
      checked.push(result);
      const fm = collectMap();
      for (const d of result.diags) rawDiagEntries.push({ diag: d, fileMap: fm });
    } catch (e) {
      if (e instanceof MingError) {
        collectCacheModules(checker);
        if (verdictActive || contractCoverageOn) for (const m of checker.modules) verdictModules.push(m);
        allOk = false;
        const fm = collectMap();
        for (const d of e.diags) rawDiagEntries.push({ diag: d, fileMap: fm });
        continue;
      }
      throw e;
    }
  }
  // v1.2 S-4(plan §4.21/R-16):--stub <目录|文件> —— 契约桥消费侧:同名 extern fn 的
  // 参数个数/映射类型逐位核对,失配发 M3052[bridge-signature-mismatch]。MVP 只核对有桩的
  // extern(无桩零报告);不带本旗标时输出逐字节不变。桩格式见 docs/bridge-protocol.md;
  // 桩本身不可解析 = 工具输入错误(exit 1 具名,不静默跳过)。
  let bridgeSummary = null;
  // plan §28.3:verdict 的 assumptions.stubs 取自实际装载成功的桩索引(loaded.index 首个生效条目)。
  let verdictStubEntries = null;
  // 桥/契约诊断的归属映射(来自已检查结果的全部模块)
  const checkedFileMap = new Map();
  for (const r of checked) for (const m of r.modules ?? []) if (m && m.absPath) checkedFileMap.set(m.file, m.absPath);
  if (opts.stub !== undefined) {
    const bridge = await lazyBridge();
    let loaded;
    try {
      loaded = bridge.loadStubs(opts.stub);
    } catch (e) {
      return failFatal(`--stub 无法读取 "${opts.stub}": ${e.message}`, json);
    }
    if (loaded.errors.length) {
      const first = loaded.errors[0];
      return failFatal(`契约桩格式错误:${first.file}:${first.line}: ${first.message}(共 ${loaded.errors.length} 处)`, json);
    }
    if (verdictActive) {
      verdictStubEntries = [];
      for (const e of loaded.index.values()) {
        verdictStubEntries.push({ file: e.stub, fn: e.name, line: e.line ?? null });
      }
    }
    const bridgeCheck = bridge.checkExternsAgainstStubs(checked, loaded.index, opts.stub);
    for (const d of bridgeCheck.diags) rawDiagEntries.push({ diag: d, fileMap: checkedFileMap });
    bridgeSummary = bridgeCheck.summary;
    // v1.4 S-5(ADR-015,MVP = b-lite):调用点契约满足性检查——纯报告,不改语义。
    // 实参全字面量时机械求值同名桩 requires → 违反 M3053;不可判只计数(contracts)。
    // additive:stub_contract.contracts = {checked, violated, unchecked}(键序固定)。
    const contractCheck = bridge.checkContractSatisfaction(checked, loaded.index);
    for (const d of contractCheck.diags) rawDiagEntries.push({ diag: d, fileMap: checkedFileMap });
    bridgeSummary.contracts = contractCheck.contracts;
  }
  // plan §28.3(审查 MAJOR-2/MINOR-2):--verdict-out 不得覆盖任一输入或已加载模块源文件
  // (含目录模式/多入口下 use 进来的模块;参照 --proof-manifest 的路径碰撞拒绝)。
  // 在输出与写盘之前判定:具名 stderr、exit 1、stdout 为空、不写任何文件。
  if (verdictOut !== undefined) {
    const canonOut = (p) => {
      const abs = path.resolve(p);
      return process.platform === 'win32' ? abs.toLowerCase() : abs;
    };
    const targetKey = canonOut(verdictOut);
    const clashes = [];
    const addClash = (p, display) => {
      if (!p || canonOut(p) !== targetKey) return;
      const label = display ?? p;
      if (!clashes.includes(label)) clashes.push(label);
    };
    for (const f of checkFiles) addClash(f, f);
    for (const m of verdictModules) {
      if (m && typeof m.absPath === 'string') addClash(m.absPath, m.file ?? m.absPath);
    }
    if (clashes.length) {
      return failFatal(`--verdict-out 不能覆盖输入/已加载模块源文件 "${verdictOut}"(与 ${clashes.join(', ')} 重合;请给出独立的输出路径,如 --verdict-out verdict.json)`);
    }
  }
  // 审查修复:目录模式对全部诊断归一(span.file → 绝对路径)并按
  // (absPath + code + line + col + endCol + message) 去重;非目录模式逐字节保持既有排序输出。
  let diags;
  if (dirMode) diags = dedupeDiagsWithFileMap(rawDiagEntries);
  else diags = sortDiags(rawDiagEntries.map(e => e.diag));
  // §27.1 保守失效:M3022 含「找不到模块文件」「无法读取模块文件」等依赖文件系统现状的
  // 错误——记录 deps 只覆盖已加载模块,缺失模块无法进入 deps;若把这类结果写进缓存,
  // 之后补建/修复模块文件时入口源未变会被错误命中。故含 M3022 的结果一律不写缓存。
  if (cacheOut && diags.some(d => d.code === 'M3022')) cacheOut.unreliable = true;
  const hasError = diags.some(d => d.severity === SEVERITY.ERROR);
  if (hasError) allOk = false;
  // §23 Wave 1 A1:--deny-warnings —— 任意 W3xxx(severity warning)即失败(exit 1)。
  const errorCount = diags.filter(d => d.severity === SEVERITY.ERROR).length;
  const warningCount = diags.filter(d => d.severity === SEVERITY.WARNING).length;
  const warningsFail = denyWarnings && warningCount > 0;
  // 审查修复:目录模式 per-file counts 只统计「归属该文件」的诊断(absPath === path.resolve(f));
  // 汇总(summary)计数基于去重后的集合(即上面的 errorCount/warningCount)。
  let fileSummaries = [];
  if (dirMode) {
    const ownerCounts = new Map();
    for (const d of diags) {
      const raw = d?.span?.file;
      if (typeof raw !== 'string' || raw.startsWith('<')) continue;
      const k = path.resolve(raw);
      let c = ownerCounts.get(k);
      if (!c) { c = { errors: 0, warnings: 0 }; ownerCounts.set(k, c); }
      if (d.severity === SEVERITY.ERROR) c.errors++;
      else if (d.severity === SEVERITY.WARNING) c.warnings++;
    }
    fileSummaries = checkFiles.map(f => {
      const c = ownerCounts.get(path.resolve(f)) ?? { errors: 0, warnings: 0 };
      return { file: f, ok: c.errors === 0, errors: c.errors, warnings: c.warnings };
    });
  }
  // --proof-report:证明摘要(additive;不带旗标时 JSON 与文本输出逐字不变)。
  // 违反诊断(M3045)仍走既有诊断通道,proofs 字段与之共存不冲突。
  // v1.1 S-1:--proof-format smt-lib 生效时,义务条目额外携带 proof_obligation_id/solver_status
  // (additive;映射口径见 docs/proof-protocol.md —— proven→unsat/有反例→sat/未证明→unknown)。
  const proofs = proofReport ? collectProofs(checked, proofSmt) : null;
  // plan §28.3:verdict 始终从同一 collectProofs 入口取证明数据(与 --proof-report 同源:
  // 同样的 abs+fn 去重、同样的逐义务字段;annotateSolver=false,不额外跑 SMT 注解)。
  const verdictProofs = verdictActive ? collectProofs(checked, false) : null;
  // 裁决完整性条件(assumptions.scan.complete 与 proof_summary.collected 共用):
  // 词法/语法错误(M1/M2)、模块加载失败诊断(M3022/M3025)、部分入口未完成检查
  // (checked.length < checkFiles.length,如读取抛 MingError)或输入读取告警,均可能让
  // AST 扫描/证明记录不完整——如实标 complete/collected=false + note,不假装完整。
  const verdictParseErrors = diags.some((d) => /^M[12]\d{3}$/.test(d.code));
  const verdictLoadErrors = diags.some((d) => d.code === 'M3022' || d.code === 'M3025');
  const verdictEntriesIncomplete = checked.length !== checkFiles.length || expanded.issues.length > 0;
  const verdictIncompleteDetail = checked.length !== checkFiles.length
    ? `部分入口未完成检查(已完成 ${checked.length}/${checkFiles.length})`
    : (expanded.issues.length ? `部分输入读取告警(共 ${expanded.issues.length} 条)` : null);
  const verdictCollected = checked.length > 0 && !verdictParseErrors && !verdictLoadErrors && !verdictEntriesIncomplete;
  // plan §30.1:--contract-coverage 契约覆盖率(仅在带旗标时构建;与 verdict 共用本次 check
  // 的真实完整性条件与已加载模块;不新增解析/检查,不影响退出码/诊断/证明)。
  let contractCoverage = null;
  let contractCoverageText = null;
  if (contractCoverageOn) {
    const ccm = await lazyContractCoverage();
    contractCoverage = ccm.collectContractCoverage(verdictModules, {
      cwd: process.cwd(),
      dirMode,
      parseErrors: verdictParseErrors,
      loadErrors: verdictLoadErrors,
      incomplete: verdictEntriesIncomplete,
      incompleteDetail: verdictIncompleteDetail,
    });
    contractCoverageText = ccm.renderContractCoverageText(contractCoverage);
  }
  // v1.1 S-1:SMT-LIB 导出 —— 义务 VC(线性约束 + 逐方向内部判定)经 src/proofsmt.js 渲染;
  // 文本模式 stdout 承载脚本(诊断/摘要在 stderr 与既有行);JSON 模式 additive `proof_smt` 字段。
  const vcs = (proofSmt || proofCert) ? collectVcs(checked) : null;
  if (proofSmt) await loadProofSmtCore();
  const smtScript = proofSmt ? renderProofScript(vcs) : null;
  // v1.3.0 S-3a:证书导出 —— 证书数据由 checker 在同一次求解中附上;这里与 SMT 导出吃
  // **同一份** collectVcs 结果(单源去重,避免两处键口径分叉),经 src/proofcert.js 渲染;
  // JSON 模式 additive `proof_cert`。与 proof_smt 互斥(一个 --proof-format 值)。
  // v1.3.1:certViews 保留下来供 manifest v2 的 obligations[].cert 使用(与证书文本同源)。
  let certText = null;
  let certViews = null;
  if (proofCert) {
    await lazyProofcert();
    certViews = buildCerts(vcs);
    certText = renderCertScript(certViews);
  }
  // v1.2.6 R-20(ADR-013):provenance manifest 旁车 —— 同一份 VC 集合 + 源文件集合构造
  // (纯函数,src/manifest.js);写盘失败 = 命令行输入错误(exit 1 具名),不改任何判定。
  // v1.3.1(manifest v2):把本次导出的工件文本(smtScript/certText)交给 manifest 做
  // `artifacts` 指纹绑定——哈希对象与文本模式 stdout / --json proof_smt·proof_cert 同一对象。
  // 审查修复(2026-11-27):① 项目模式传 projectDir 做 sources 项目相对化;
  // ② 输出路径与源/工具链文件重合 → ProvenancePathCollision 具名拒绝(防静默覆盖);
  // ③ 除碰撞与 fs 输入错误外不 catch —— 内部错误按内部错误口径暴露,不伪装成用户输入错误。
  let proofManifest = null;
  if (proofManifestPath !== undefined) {
    const manifestMod = await lazyManifest();
    try {
      proofManifest = manifestMod.buildProofManifest({
        toolVersion: VERSION,
        inputs: checkFiles,
        checked,
        vcs,
        baseDir: projectDir,
        manifestPath: proofManifestPath,
        artifacts: { smtLibText: smtScript, certText },
        certs: proofCert ? certViews : null,
      });
    } catch (e) {
      if (e instanceof manifestMod.ProvenancePathCollision) return failFatal(e.message, json);
      if (e && typeof e.code === 'string' && e.code.startsWith('E')) {
        return failFatal(`--proof-manifest 无法计算 pass_hash(工具链源文件不可读): ${e.message}`, json);
      }
      throw e;
    }
    try {
      fs.writeFileSync(proofManifestPath, manifestMod.serializeProofManifest(proofManifest), 'utf8');
    } catch (e) {
      return failFatal(`--proof-manifest 无法写入 "${proofManifestPath}": ${e.message}`, json);
    }
  }
  // v0.53:strict wasm —— check 通过后逐文件验证分层存活;任一 fallback → 退出码 2 并点名原因。
  // 聚合语义:有 fallback → 'fallback';否则有 ok → 'ok';否则 'none'。仅 strict 时计算与输出。
  // 审查修复:fallback 不再走独立输出路径——与正常路径共用同一 out 构造(ok/diagnostics/proofs/
  // wasm_status),否则 --proof-report 的 proofs 与 warnings 会被吞掉;fallback 时 ok:false(与 run 一致)。
  let wasmAgg = null;
  let wasmFallback = false;
  let wasmChecked = false;
  const wasmFiles = []; // plan §28.3:verdict 的 engines.wasm.files(逐入口 wasmLayerStatus 明细)
  const strictReasons = [];
  if (strictWasmOn(flags) && allOk) {
    await loadCompileCore(); // C1:compile + wasmLayerStatus 仅 --strict-wasm 路径需要
    wasmChecked = true;
    let anyFallback = false, anyOk = false;
    for (const r of checked) {
      const st = wasmLayerStatus(r, compile(r));
      if (verdictActive) {
        wasmFiles.push({ file: r.entry?.file ?? null, status: st.status, eligible: st.eligible, reason: st.reason ?? null });
      }
      if (st.status === 'fallback') {
        anyFallback = true;
        strictReasons.push(`${r.entry?.file ?? '?'}: ${st.reason ?? '未知原因'}`);
      }
      if (st.status === 'ok') anyOk = true;
    }
    wasmAgg = anyFallback ? 'fallback' : (anyOk ? 'ok' : 'none');
    wasmFallback = anyFallback;
  }
  const exitCode = wasmFallback ? 2 : ((allOk && !warningsFail) ? 0 : 1);
  // plan §28.3(v1.27.0):裁决文档在输出前一次性构建(与普通 check 共用同一批已算出的数据:
  // diags / verdictProofs=collectProofs / verdictModules=实际解析出的模块 / wasmFiles /
  // verdictStubEntries=实际装载的桩)。文本与 --json 的既有输出路径逐字保持。
  let verdictText = null;
  if (verdictActive) {
    const rv = await lazyVerdict();
    const vdoc = rv.buildVerdict({
      version: VERSION,
      exitCode,
      inputs: files,
      files: checkFiles,
      diagnostics: diagJson(diags),
      proofs: verdictProofs,
      collected: verdictCollected,
      checkedAny: checked.length > 0,
      modules: verdictModules,
      parseErrors: verdictParseErrors,
      loadErrors: verdictLoadErrors,
      incomplete: verdictEntriesIncomplete,
      incompleteDetail: verdictIncompleteDetail,
      cwd: process.cwd(),
      dirMode,
      stubEntries: verdictStubEntries,
      flags: {
        strictWasm: strictWasmOn(flags),
        denyWarnings,
        warnUnprovenIndex,
        noCache: flags.has('no-cache'),
        json,
        stub: opts.stub !== undefined,
      },
      engines: {
        wasmRequested: strictWasmOn(flags),
        wasmChecked,
        wasmStatus: wasmAgg,
        wasmFiles,
      },
    });
    verdictText = rv.serializeVerdict(vdoc);
  }
  // 单一输出出口(正常路径与 strict fallback 共用;文本模式先 printDiags/proofs,再报 strict 原因)
  if (verdict) {
    // --verdict:stdout 只输出单个裁决 JSON(不混人读诊断/proofs 文本;--json 同用时同样输出裁决文档)。
    process.stdout.write(verdictText);
  } else if (json) {
    // §23 Wave 1 A1/A2:不带新旗标/非目录模式时,JSON 与既有 golden 逐字节相同(只有 ok/diagnostics)。
    // 带 --deny-warnings 时 ok 反映"无 error 且无 warning",并附加 deny_warnings/warnings;
    // 目录模式附加 files/results/summary:{files,errors,warnings}(additive)。
    const out = { ok: (wasmFallback ? false : allOk) && !warningsFail, diagnostics: diagJson(diags) };
    if (denyWarnings) { out.deny_warnings = true; out.warnings = warningCount; }
    if (dirMode) {
      out.files = checkFiles;
      out.summary = { files: checkFiles.length, errors: errorCount, warnings: warningCount };
      out.results = fileSummaries;
      if (expanded.issues.length) out.read_errors = expanded.issues;
    }
    if (proofs) out.proofs = proofs;
    if (smtScript !== null) out.proof_smt = smtScript;
    if (certText !== null) out.proof_cert = certText;
    if (proofManifest) out.proof_manifest = proofManifest;
    if (bridgeSummary) out.stub_contract = bridgeSummary;
    if (wasmAgg) out.wasm_status = wasmAgg;
    if (contractCoverage) out.contract_coverage = contractCoverage;
    process.stdout.write(JSON.stringify(out, null, 2) + '\n');
  } else {
    printDiags(diags, false);
    if (proofs) printProofs(proofs);
    // plan §30.1:文本块固定在既有诊断与 --proof-report 证明报告之后、目录模式汇总之前;
    // 与 --proof-format/--proof-manifest 互斥,故不会与脚本/回执文本交错。
    if (contractCoverage) process.stdout.write(contractCoverageText);
    if (smtScript !== null) process.stdout.write(smtScript);
    if (certText !== null) process.stdout.write(certText);
    // v1.2.6 审查 n4:回执在诊断之后(诊断先于回执;stdout 仍为纯脚本)。
    if (proofManifest) process.stderr.write(`provenance manifest 已写入 ${proofManifestPath}\n`);
    // §23 Wave 1 A2:目录模式逐文件汇总 + 总计(文件数/错误数/警告数)。
    if (dirMode) {
      for (const s of fileSummaries) process.stdout.write(`  ${s.file}: ${s.errors} 个错误,${s.warnings} 个警告\n`);
      process.stdout.write(`已检查 ${checkFiles.length} 个文件:${errorCount} 个错误,${warningCount} 个警告\n`);
    }
  }
  if (!verdict) {
    for (const why of strictReasons) process.stderr.write(`strict-wasm: ${why}\n`);
    // §23 Wave 1 A1:人读模式的明确提示(含警告数);JSON 模式由 ok/deny_warnings/warnings 承载。
    if (!json && warningsFail) process.stderr.write(`--deny-warnings: ${warningCount} 条警告导致失败(exit 1)\n`);
  }
  // --verdict-out:与 --verdict 同一 JSON 文本;原子写(tmp+rename)。写失败具名 stderr、exit 1、
  // 不留半文件(前述普通 check 的 stdout 已按原样输出,不因写失败回滚)。
  if (verdictOut !== undefined) {
    const rv = await lazyVerdict();
    const wr = rv.writeVerdictAtomic(verdictOut, verdictText);
    if (!wr.ok) {
      process.stderr.write(`--verdict-out 无法写入 "${verdictOut}": ${wr.message}\n`);
      return 1;
    }
  }
  return exitCode;
}

// ---------- plan §27.1(C1 后续):ming check 增量结果缓存集成 ----------
// 保守范围(见 GUIDE §19 / plan §27.1):只服务「显式普通文件输入 + 非项目模式」且
// flags 仅含 {json, deny-warnings, warn-unproven-index, no-cache} 的普通 check。
// 目录/项目/--watch/--proof-*/--stub/--strict-wasm/--mem-report 以及任何其它旗标
// (含取值旗标 --stub/--proof-format/--proof-manifest 等进入 opts 的情形)一律绕过,
// 直接走原 cmdCheck,输出/退出码逐字不变;禁用或绕过时不读不写缓存、不打日志。
// plan §28.3:含 --verdict 或 --verdict-out 的调用一律绕过(不 import 缓存模块、不读不写、
// MING_CHECK_CACHE_LOG 不打 hit/miss);普通 check 的缓存行为零变化。
// plan §30.1:--contract-coverage 同样不在允许表内 → 自动绕过(不读不写、无 [check-cache] 日志)。
const CHECK_CACHE_ALLOWED_FLAGS = new Set(['json', 'deny-warnings', 'warn-unproven-index', 'no-cache']);

function checkCacheEligible(files, flags, opts, projectDir) {
  try {
    if (flags.has('verdict') || (opts && opts['verdict-out'] !== undefined)) return false;
    if (projectDir) return false; // 项目模式(无文件参数,入口来自 ming.toml)
    if (!Array.isArray(files) || files.length === 0) return false;
    if (flags.has('watch')) return false;
    if (flags.has('no-cache') || process.env.MING_CHECK_CACHE === '0') return false;
    // --strict-wasm 与其 env 等价形式都绕过(strict 需要编译 wasm 分层,不属于纯检查输出)。
    if (strictWasmOn(flags)) return false;
    for (const f of flags) if (!CHECK_CACHE_ALLOWED_FLAGS.has(f)) return false;
    if (opts && Object.keys(opts).length > 0) return false;
    // 必须是全部已存在、可读的普通文件(目录参数/不存在/不可读 → 交既有错误路径)。
    for (const f of files) {
      let st;
      try { st = fs.statSync(f); } catch { return false; }
      if (!st.isFile()) return false;
      try { fs.accessSync(f, fs.constants.R_OK); } catch { return false; }
    }
    return true;
  } catch {
    return false;
  }
}

// 捕获期替换 process.stdout.write / process.stderr.write 的 sink:仅接受 check 路径实际
// 使用的字符串写入;Buffer/Uint8Array 按 UTF-8 解码以不丢字节;回调异步触发与流语义一致。
function makeCaptureWrite(buf) {
  return function write(chunk, encoding, cb) {
    let s;
    if (typeof chunk === 'string') s = chunk;
    else if (chunk instanceof Uint8Array) s = Buffer.from(chunk).toString('utf8');
    else s = String(chunk);
    buf.value += s;
    const callback = typeof encoding === 'function' ? encoding : cb;
    if (typeof callback === 'function') queueMicrotask(callback);
    return true;
  };
}

// 普通 check 的缓存包装:命中 → 校验全部 deps 当前 sha256 → 回放 stdout/stderr/exit(不加载
// parser/checker);未命中 → 捕获 cmdCheck 的 stdout/stderr 正常运行 → 以「入口 + 全部已加载
// 模块」的源 sha256 为 deps 原子写回(写失败/异常静默回退,不影响输出与退出码)。
async function cmdCheckCached(files, flags, opts, projectDir) {
  if (!checkCacheEligible(files, flags, opts, projectDir)) {
    return cmdCheck(files, flags, opts, projectDir);
  }
  const cc = await lazyCheckCache();
  const cwd = process.cwd();
  const dir = cc.cacheDir(cwd);
  // 影响输出的归一旗标:允许的 3 个旗标 + stderr 是否 TTY(formatDiag 的颜色分支也影响输出,
  // 纳入键以免 TTY 下的彩色诊断被回放到管道/文件,反之亦然)。
  const keyFlags = {
    json: flags.has('json'),
    denyWarnings: flags.has('deny-warnings'),
    warnUnprovenIndex: flags.has('warn-unproven-index'),
    stderrTty: !!process.stderr.isTTY,
  };
  let key;
  try {
    key = cc.computeKey({ version: VERSION, cwd, inputs: files.slice(), flags: keyFlags });
  } catch {
    return cmdCheck(files, flags, opts, projectDir);
  }
  const log = process.env.MING_CHECK_CACHE_LOG === '1';
  let record = null;
  try {
    record = cc.loadCache(dir, key);
    if (record && !cc.verifyRecord(record, cc.hashFile)) record = null;
  } catch {
    record = null;
  }
  if (record) {
    if (log) process.stderr.write('[check-cache] hit\n');
    const res = record.result;
    if (res.stdout) process.stdout.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    return res.exitCode;
  }

  // 未命中:捕获期间不调用任何缓存代码(避免递归/污染记录);try/finally 保证恢复原 write。
  const capOut = { value: '' };
  const capErr = { value: '' };
  const cacheOut = { modules: [], unreliable: false };
  const origOut = process.stdout.write;
  const origErr = process.stderr.write;
  let code;
  let failure = null;
  process.stdout.write = makeCaptureWrite(capOut);
  process.stderr.write = makeCaptureWrite(capErr);
  try {
    code = await cmdCheck(files, flags, opts, projectDir, null, cacheOut);
  } catch (e) {
    failure = e;
  } finally {
    process.stdout.write = origOut;
    process.stderr.write = origErr;
  }
  if (failure) {
    // 保持异常路径的既有可见输出(先恢复 write,再回放已捕获部分,然后原样抛出)。
    try {
      if (capOut.value) origOut.call(process.stdout, capOut.value);
      if (capErr.value) origErr.call(process.stderr, capErr.value);
    } catch { /* 尽力而为 */ }
    throw failure;
  }

  // 写回记录:任何异常吞掉,输出/退出码已由捕获内容决定。
  try {
    if (!cacheOut.unreliable) {
      const srcByAbs = new Map();
      for (const m of cacheOut.modules) {
        const abs = path.resolve(m.absPath);
        if (!srcByAbs.has(abs)) srcByAbs.set(abs, m.src);
      }
      const deps = [];
      const seen = new Set();
      const shaOfSrc = (src) => createHash('sha256').update(src, 'utf8').digest('hex');
      // 入口文件:展示路径 → 绝对路径;源优先取已加载模块的 src(避免重复 IO),缺失时回退读文件。
      for (const f of files) {
        const abs = path.resolve(f);
        if (seen.has(abs)) continue;
        seen.add(abs);
        const src = srcByAbs.get(abs);
        deps.push({
          path: abs,
          sha256: typeof src === 'string' ? shaOfSrc(src) : cc.hashFile(abs),
        });
      }
      // 全部已加载模块(use 的直接/间接依赖,含被导入模块):其 src 即 checker 实际读取内容。
      for (const [abs, src] of srcByAbs) {
        if (seen.has(abs)) continue;
        seen.add(abs);
        deps.push({ path: abs, sha256: shaOfSrc(src) });
      }
      const rec = {
        schema: cc.CHECK_CACHE_SCHEMA,
        key,
        deps,
        result: { exitCode: code, stdout: capOut.value, stderr: capErr.value },
      };
      if (cc.saveCache(dir, key, rec)) {
        try { cc.pruneCache(dir, 200); } catch { /* 尽力而为 */ }
      }
    }
  } catch { /* 缓存写回失败静默回退,不影响输出/退出码 */ }

  if (log) process.stderr.write('[check-cache] miss\n');
  if (capOut.value) process.stdout.write(capOut.value);
  if (capErr.value) process.stderr.write(capErr.value);
  return code;
}

// ---------- plan §25 Wave 2 B5:ming check --watch(开发期文件监听)----------
// 仅开发期便利:watch 输出不承诺确定性(不进测试确定性口径)。
// 关键取舍:不复制检查逻辑——每次重检查都调用 cmdCheck(去掉 watch 旗标后与普通 check
// 同一入口/同一渲染/同一诊断),监听层只负责发现变更、去抖、排序输出与生命周期清理。
// 注意诊断源码行缓存(sourceLineCache)跨检查不失效,重检查前必须 clearSourceCache(),
// 否则诊断摘录会显示上一次的文件内容。
const WATCH_DEBOUNCE_MS = 100;
const WATCH_IGNORE_DIRS = new Set(['node_modules', 'dist', '.ming-cache', 'testdata']);

function watchRelPath(watchRoot, absPath) {
  const rel = path.relative(watchRoot, absPath);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel;
}
// 忽略 . 开头目录、_ 开头目录(与 discoverMingFiles 的目录跳过口径对齐)与
// node_modules/dist/.ming-cache/testdata(只看目录段;文件名不在此列)。
function watchPathIgnored(watchRoot, absPath) {
  const rel = watchRelPath(watchRoot, absPath);
  if (rel === null) return false;
  const segs = rel.split(path.sep);
  for (let i = 0; i < segs.length - 1; i++) {
    const s = segs[i];
    if (s.startsWith('.') || s.startsWith('_') || WATCH_IGNORE_DIRS.has(s)) return true;
  }
  return false;
}
function watchDisplayPath(p) {
  const rel = path.relative(process.cwd(), p);
  return (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) ? rel : p;
}

async function cmdCheckWatch(rest, flags, opts) {
  // 主分发已做 --watch/--json 互斥与命令归属守卫;此处兜底(防直接调用绕过)。
  if (flags.has('json')) return fail('--watch 与 --json 互斥(--watch 是持续输出的人读监听模式;先去掉其中一个)', true);
  const checkFlags = new Set(flags);
  checkFlags.delete('watch');
  const projectMode = rest.length === 0;

  // 初始输入解析:与 main 的 check 分发同口径(无文件参数 → projectEntry 向上找 ming.toml)。
  // 清单诊断/入口缺失都是前置输入错误(fatal):已由 projectEntry 输出或此处具名,exit 1 不建监听。
  let resolved = await projectEntry('check', rest, false);
  if (resolved.error) return fail(resolved.error, false);
  if (!Array.isArray(resolved.files)) return 1;
  let files = resolved.files;
  let projectDir = resolved.proj?.dir ?? null;

  // MAJOR-2:watch 只监听已存在的显式输入路径;不存在 → 具名 exit 1,不隐式监听"未来创建的文件"
  // (要监听新文件请用已存在的目录参数)。项目模式入口存在性由 projectEntry 的 error 分支检查。
  if (!projectMode) {
    for (const inp of rest) {
      if (!fs.existsSync(inp)) {
        return fail(`check --watch: 输入路径不存在: ${inp}(watch 只监听已存在的输入路径;要监听新建文件请改用已存在的目录参数)`, false);
      }
    }
  }
  // 空输入/空目录/无 .ming → 交普通 check 的具名错误并返回,不进入监听。
  const preview = expandDirArgs(files);
  if (preview.files.length === 0) return await cmdCheck(files, checkFlags, opts, projectDir);

  // 监听目标:文件参数所在目录(非递归)+ 目录参数自身(递归);项目模式 = 项目根(递归,
  // 覆盖 ming.toml 与 imported 子目录)+ 当前入口所在目录;同目录去重,递归优先。
  const dirTargets = new Map(); // absDir -> recursive
  const checked = new Set();
  const addDir = (absDir, recursive) => {
    const prev = dirTargets.get(absDir);
    dirTargets.set(absDir, prev === true ? true : recursive);
  };
  const addEntryTargets = (entryFiles) => {
    for (const f of entryFiles) {
      const abs = path.resolve(f);
      checked.add(abs);
      addDir(path.dirname(abs), false);
    }
  };
  if (projectMode) {
    if (projectDir) addDir(path.resolve(projectDir), true);
    addEntryTargets(files);
  } else {
    for (const inp of files) {
      let st = null;
      try { st = fs.statSync(inp); } catch { st = null; }
      if (st && st.isDirectory()) addDir(path.resolve(inp), true);
      else addEntryTargets([inp]);
    }
  }
  for (const f of preview.files) checked.add(path.resolve(f));

  await loadCheckCore();

  let closed = false;
  let timer = null;
  let checking = false;
  let queued = false;
  const pending = new Set();
  const watchers = [];

  const relevant = (root, abs) => {
    if (watchPathIgnored(root, abs)) return false;
    const norm = path.resolve(abs);
    if (checked.has(norm)) return true;
    const base = path.basename(norm);
    return base === 'ming.toml' || base.endsWith('.ming');
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (timer) { clearTimeout(timer); timer = null; }
    for (const w of watchers) { try { w.close(); } catch { /* 尽力而为 */ } }
  };
  const onSignal = () => { cleanup(); process.exit(0); };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  const schedule = () => {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; void runRecheck(); }, WATCH_DEBOUNCE_MS);
  };
  // 项目模式每次重检查前重读清单(entry 改变生效);清单缺失/非法/入口缺失只报错并继续监听,
  // 等用户修复后由 ming.toml/文件变更事件再次触发。返回 false 表示本次不调用 cmdCheck。
  const resolveForRecheck = async () => {
    if (!projectMode) return true;
    const next = await projectEntry('check', rest, false);
    if (next.error) { fail(next.error, false); return false; }
    if (!Array.isArray(next.files)) return false; // 清单诊断已由 projectEntry 输出
    if (next.files.length > 0) addEntryTargets(next.files);
    files = next.files;
    projectDir = next.proj?.dir ?? null;
    return true;
  };
  const runRecheck = async () => {
    if (closed) return;
    if (checking) { queued = true; return; }
    const changed = [...pending];
    pending.clear();
    if (!changed.length) return;
    process.stderr.write(`[watch] 文件变更: ${changed.map(watchDisplayPath).join(', ')}\n`);
    checking = true;
    try {
      if (await resolveForRecheck()) {
        clearSourceCache();
        await cmdCheck(files, checkFlags, opts, projectDir);
      }
    } catch (e) {
      process.stderr.write(`[watch] 检查异常: ${e?.message ?? e}\n`);
    } finally {
      checking = false;
    }
    if (!closed && (queued || pending.size > 0)) {
      queued = false;
      schedule();
    }
  };

  const makeListener = (root) => (eventType, filename) => {
    if (closed) return;
    let abs;
    if (typeof filename === 'string' && filename.length > 0) abs = path.resolve(root, filename);
    else abs = root;
    if (!relevant(root, abs)) return;
    pending.add(abs);
    schedule();
  };

  for (const [dir, recursive] of dirTargets) {
    let watcher = null;
    if (recursive) {
      try {
        watcher = fs.watch(dir, { recursive: true }, makeListener(dir));
      } catch (e) {
        process.stderr.write(`[watch] 递归监听不可用(${e?.code ?? e?.message ?? e});退化为目录非递归监听: ${dir}\n`);
      }
    }
    if (!watcher) {
      try {
        watcher = fs.watch(dir, { recursive: false }, makeListener(dir));
      } catch (e) {
        process.stderr.write(`[watch] 无法监听目录 ${dir}: ${e?.message ?? e}\n`);
        continue;
      }
    }
    watcher.on('error', (e) => {
      process.stderr.write(`[watch] 监听错误 ${dir}: ${e?.message ?? e}\n`);
    });
    watchers.push(watcher);
  }

  // 首次检查:watcher 已先建立 → 首检期间的文件事件全部进入 pending(由 checking/queued 聚合),
  // 消除「首检完成到 watcher 建立之间」的事件丢失窗口(见 §139 v139.13 注释与 GUIDE)。
  // 与普通 check 同一路径/输出;fatal(前置参数/配置/输入错误) → cleanup 关闭 watcher 后 exit 1。
  // 非 fatal 的源诊断 error(exit 1)与 --strict-wasm 回落(exit 2)继续进入监听。
  const firstStatus = { fatal: false };
  let firstCode = 0;
  checking = true;
  try {
    clearSourceCache();
    firstCode = await cmdCheck(files, checkFlags, opts, projectDir, firstStatus);
  } catch (e) {
    process.stderr.write(`[watch] 检查异常: ${e?.message ?? e}\n`);
    cleanup();
    return 2;
  } finally {
    checking = false;
  }
  if (firstStatus.fatal) {
    cleanup();
    return firstCode;
  }
  if (watchers.length === 0) {
    process.stderr.write('[watch] 无法建立任何目录监听;退出(请检查输入路径是否存在)\n');
    cleanup();
    return 1;
  }
  const dirList = [...dirTargets.keys()].map(watchDisplayPath).join(', ');
  process.stderr.write(`[watch] 监听中: ${dirList};已检查 ${preview.files.length} 个文件(Ctrl+C 退出;变更后自动重新检查)\n`);
  // 首检期间(或 watcher 建立瞬间)已到达的事件:立即安排一次重检查(追赶)。
  if (!closed && (queued || pending.size > 0)) {
    queued = false;
    schedule();
  }
  return null; // 常驻:不退出进程(与 lsp/repl 同口径)
}

function printProofs(proofs) {
  for (const fn of proofs.functions) {
    process.stdout.write(`${fn.file}:${fn.fn}: 义务 ${fn.total},proven ${fn.proven},violated ${fn.violated},unproven ${fn.unproven}\n`);
  }
  // v0.55 阶段 3:契约摘要行(additive;仅 --proof-report)。requires=无 只在没有
  // requires 子句时出现;有子句但含不可线性编码叶子 → 不完整;ensures 同理。
  // v0.56(#31):输出已去重的 proofs.summaries,多入口共享模块不再重复成行。
  for (const s of proofs.summaries) {
    const req = !s.requires_present ? '无' : s.requires_complete ? '完整' : '不完整';
    const ens = !s.ensures_present ? '无' : s.ensures_proven ? '已证' : '未证';
    process.stdout.write(`${s.file}:${s.fn}: 契约摘要 requires=${req} ensures=${ens} 调用点=${s.calls_proven} 可证, ${s.calls_violated} 违反\n`);
  }
}

// v0.52 --proof-report:聚合 checker 的逐义务证明记录(有 Vec 索引义务的函数;零义务语料为空)。
// v0.55:同份报告 additive 增加契约摘要(summaries)——数据来自 checker 阶段 1/2 已建立的摘要表
// 与调用点统计,不重复计算;无旗标时不构造、不输出。
// v0.56(#31):多入口共享模块按"解析后绝对路径 + 函数名"去重——同一模块被 N 个入口加载时
// 证明记录与摘要只报首次出现的一份(per-entry 调用点计数不再保留;可读性优先)。
// v0.56(B1):去重键直接取记录自带的 abs(checker 的 Module.absPath),不再用展示路径反查:
// 不同目录的 util.ming 在各自入口下展示路径同为 "util.ming",反查会跨目录误合并。
// v1.1 S-1(--proof-format smt-lib):annotateSolver=true 时义务条目 additive 携带
// proof_obligation_id(vc:<fn>:<序号>,序号 = 采集顺序 1 起,与 checker VC 采集同序)与
// solver_status(Ming 内部 QF_LIA 证明器口径:proven→unsat / violated→sat / unproven→unknown;
// 不是外部求解器结论)。false(默认)时逐字保持既有输出。
function collectProofs(checked, annotateSolver = false) {
  const functions = [];
  const summaries = [];
  const seenProof = new Set();
  const seenSummary = new Set();
  const summary = { functions: 0, obligations: 0, proven: 0, violated: 0, unproven: 0 };
  const keyOf = (rec) => (rec.abs ?? path.resolve(rec.file)) + '\u0000' + rec.fn;
  for (const r of checked) {
    for (const rec of r.proofs ?? []) {
      const key = keyOf(rec);
      if (seenProof.has(key)) continue;
      seenProof.add(key);
      functions.push(annotateSolver ? {
        ...rec,
        obligations: rec.obligations.map((o, i) => ({
          ...o,
          proof_obligation_id: `vc:${rec.fn}:${i + 1}`,
          solver_status: o.kind === 'proven' ? 'unsat' : o.kind === 'violated' ? 'sat' : 'unknown',
        })),
      } : rec);
      summary.functions += 1;
      summary.obligations += rec.total;
      summary.proven += rec.proven;
      summary.violated += rec.violated;
      summary.unproven += rec.unproven;
    }
    for (const s of r.summaries ?? []) {
      const key = keyOf(s);
      if (seenSummary.has(key)) continue;
      seenSummary.add(key);
      summaries.push({
        file: s.file, abs: s.abs, fn: s.fn,
        requires_present: s.requires_present,
        requires_complete: s.requires_complete,
        ensures_present: s.ensures_present,
        ensures_proven: s.ensures_proven,
        calls_proven: s.calls_proven,
        calls_violated: s.calls_violated,
      });
    }
  }
  return { summary, functions, summaries };
}

// v1.1 S-1(--proof-format smt-lib):聚合各 checker 结果的义务 VC(proofVcs;含 BigInt 线性形式,
// 只进 SMT 渲染、严禁进 JSON)。去重口径与 collectProofs 同源(abs+fn),义务级再按采集序号区分;
// 多入口共享模块只取首次出现的一份(展示路径不变,不向输出引入绝对路径)。
function collectVcs(checked) {
  const out = [];
  const seen = new Set();
  for (const r of checked) {
    for (const vc of r.vcs ?? []) {
      const key = (vc.abs ?? path.resolve(vc.file)) + '\u0000' + vc.fn + '\u0000' + vc.index;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(vc);
    }
  }
  return out;
}

// ---------- test ----------
async function cmdTest(files, flags, opts) {
  await loadRunCore();
  // O1(plan §4.16.3):--no-opt 关闭字节码优化管线(与 run 同口径,env 传入 compile() 单点钩子)
  if (flags.has('no-opt')) process.env.MING_NO_OPT = '1';
  const json = flags.has('json');
  const filter = opts.filter ?? null;
  if (!files.length) return fail('test 需要至少一个 .ming 文件', json);
  // v0.60(#54):strict-wasm 冲突仲裁与 run 同口径 —— strict 观测的正是 wasm 分层本身,
  // 与 --tree/--no-wasm 同时出现是命令行矛盾,exit 1(复用 run 的消息与 fail 协议)。
  if (strictWasmConflict(flags)) return fail(STRICT_WASM_CONFLICT_MSG, json);
  // v0.60 审查修复:strict 单独出现在 test 时无分层验证语义 —— 显式提示后忽略(退出码不变),
  // 不静默吞旗标(Ming 显式立场:旗标要么生效,要么说明为何不生效)。
  if (strictWasmOn(flags)) {
    process.stderr.write('ming test: --strict-wasm 无分层验证语义,已忽略(仅保留与 --tree/--no-wasm 的互斥仲裁)\n');
  }
  // §23 Wave 1 A1/A3:--deny-warnings 与目录参数递归扫描(发现所有 .ming 并逐个跑其中的 test 块)。
  const denyWarnings = flags.has('deny-warnings');
  const expanded = expandDirArgs(files);
  const dirMode = expanded.dirMode;
  const testFiles = expanded.files;
  // 审查修复:空目录仅当全部输入展开后 0 文件才失败(与 check 统一口径:exit 1;JSON 带 diagnostics:[])。
  if (testFiles.length === 0 && expanded.emptyDirs.length) {
    const msg = `test: 目录中未发现 .ming 文件:${expanded.emptyDirs.join(', ')}`;
    if (json) {
      const out = { ok: false, error: msg, passed: 0, failed: 0, results: [], diagnostics: [] };
      if (denyWarnings) { out.deny_warnings = true; out.warnings = 0; }
      if (dirMode) {
        out.summary = { files: 0, passed: 0, failed: 0, warnings: 0 };
        out.per_file = [];
        if (expanded.issues.length) out.read_errors = expanded.issues;
      }
      process.stdout.write(JSON.stringify(out, null, 2) + '\n');
    } else {
      process.stderr.write(msg + '\n');
    }
    return 1;
  }
  if (expanded.emptyDirs.length) {
    for (const d of expanded.emptyDirs) process.stderr.write(`test: 忽略空目录(未发现 .ming 文件):${d}\n`);
  }
  for (const it of expanded.issues) {
    process.stderr.write(`test: 无法读取${it.file ? '文件' : '目录'} ${it.file ?? it.dir}: ${it.message}\n`);
  }
  let totalPassed = 0, totalFailed = 0, totalWarnings = 0;
  const allResults = [];
  const fileStats = [];
  const rawDiagEntries = []; // 目录模式: [{ diag, fileMap }]
  for (const f of testFiles) {
    const st = { file: f, passed: 0, failed: 0 };
    fileStats.push(st);
    // 目录模式:静默收集诊断(不让 loadAndCheck 逐文件直接打印),最后统一归一/去重/每诊断只输出一次。
    const c = dirMode
      ? await loadAndCheck(f, { json: true, silent: true })
      : await loadAndCheck(f, { json: false });
    const cdiags = c.diags ?? [];
    if (dirMode) {
      for (const d of cdiags) rawDiagEntries.push({ diag: d, fileMap: c.fileMap });
    } else {
      totalWarnings += cdiags.filter(d => d.severity === SEVERITY.WARNING).length;
    }
    if (!c.ok) {
      totalFailed++; st.failed++;
      continue;
    }
    // v0.60(#54):资源门禁旗标透传到 test 子实例(默认与 run 相同:Infinity / 268_435_456 / 600_000);
    // 子实例消费由 interp/vm 的 runTests 承接(同批 §64-A/B),此前 --max-alloc/--max-ms 对 test 不生效。
    const testOpts = {
      capture: true,
      noWasm: flags.has('no-wasm'),
      maxSteps: opts['max-steps'] ? Number(opts['max-steps']) : Infinity,
      maxAlloc: opts['max-alloc'] ? Number(opts['max-alloc']) : 268_435_456,
      maxMs: opts['max-ms'] ? Number(opts['max-ms']) : 600_000,
    };
    const interp = flags.has('tree') ? new Interp(c.result, testOpts) : new VMInterp(c.result, testOpts);
    const results = interp.runTests(filter);
    for (const r of results) {
      r.file = f;
      allResults.push(r);
      if (r.ok) { totalPassed++; st.passed++; } else { totalFailed++; st.failed++; }
    }
  }
  let perFile = [];
  if (dirMode) {
    // 审查修复:去重 + 归一(显示路径 = 绝对路径);被导入模块的诊断/警告归属其自身文件。
    const diags = dedupeDiagsWithFileMap(rawDiagEntries);
    printDiags(diags, false); // stderr 每个诊断只输出一次(与单文件诊断输出口径一致)
    totalWarnings = diags.filter(d => d.severity === SEVERITY.WARNING).length;
    const ownerCounts = new Map();
    for (const d of diags) {
      const raw = d?.span?.file;
      if (typeof raw !== 'string' || raw.startsWith('<')) continue;
      const k = path.resolve(raw);
      let c = ownerCounts.get(k);
      if (!c) { c = { errors: 0, warnings: 0 }; ownerCounts.set(k, c); }
      if (d.severity === SEVERITY.ERROR) c.errors++;
      else if (d.severity === SEVERITY.WARNING) c.warnings++;
    }
    perFile = fileStats.map(st => {
      const c = ownerCounts.get(path.resolve(st.file)) ?? { errors: 0, warnings: 0 };
      return { file: st.file, passed: st.passed, failed: st.failed, errors: c.errors, warnings: c.warnings };
    });
  } else {
    perFile = fileStats.map(st => ({ file: st.file, passed: st.passed, failed: st.failed, errors: 0, warnings: 0 }));
  }
  const warningsFail = denyWarnings && totalWarnings > 0;
  if (json) {
    // §23 Wave 1 A1/A3:无新旗标/非目录时既有 JSON 结构不变;带旗标/目录时附加 additive 字段。
    const out = {
      ok: totalFailed === 0 && !warningsFail,
      passed: totalPassed, failed: totalFailed,
      results: allResults.map(r => ({
        file: r.file, name: r.name, ok: r.ok,
        error: r.error ?? undefined,
        output: r.output || undefined,
        line: r.span?.line,
      })),
    };
    if (denyWarnings) { out.deny_warnings = true; out.warnings = totalWarnings; }
    if (dirMode) {
      out.summary = { files: testFiles.length, passed: totalPassed, failed: totalFailed, warnings: totalWarnings };
      out.per_file = perFile;
      if (expanded.issues.length) out.read_errors = expanded.issues;
    }
    process.stdout.write(JSON.stringify(out, null, 2) + '\n');
  } else {
    for (const r of allResults) {
      const mark = r.ok ? '✓' : '✗';
      process.stdout.write(`${mark} ${r.file}::${r.name}\n`);
      if (!r.ok) {
        if (r.error) process.stderr.write('    ' + r.error.split('\n').join('\n    ') + '\n');
        if (r.output) process.stderr.write('    输出: ' + JSON.stringify(r.output) + '\n');
      } else if (r.output) {
        process.stdout.write('    输出: ' + JSON.stringify(r.output) + '\n');
      }
    }
    if (dirMode) {
      process.stdout.write('按文件:\n');
      for (const s of perFile) process.stdout.write(`  ${s.file}: ${s.passed} 通过,${s.failed} 失败\n`);
      if (totalPassed + totalFailed === 0) {
        // 审查修复:有 --filter 但无匹配时,不误报"未发现任何 test 块"。
        if (filter === null) process.stderr.write(`未发现任何 test 块(共检查 ${testFiles.length} 个 .ming 文件)\n`);
        else process.stderr.write(`无匹配 --filter "${filter}" 的 test(共检查 ${testFiles.length} 个 .ming 文件)\n`);
      }
    }
    process.stdout.write(`\n${totalPassed} 通过,${totalFailed} 失败\n`);
    // §23 Wave 1 A1:人读模式的明确提示(含警告数);JSON 模式由 ok/deny_warnings/warnings 承载。
    if (warningsFail) process.stderr.write(`--deny-warnings: ${totalWarnings} 条警告导致失败(exit 1)\n`);
  }
  return (totalFailed === 0 && !warningsFail) ? 0 : 1;
}

// ---------- fmt ----------
async function cmdFmt(files, flags) {
  await loadParseCore();
  const write = flags.has('write');
  const check = flags.has('check');
  if (!files.length) return fail('fmt 需要至少一个 .ming 文件', false);
  let changed = 0, failed = 0;
  for (const f of files) {
    let src;
    try { src = fs.readFileSync(f, 'utf8'); } catch (e) {
      process.stderr.write(`无法读取 ${f}: ${e.message}\n`);
      failed++;
      continue;
    }
    const { program, comments, diags } = parse(f, src);
    if (diags.length) {
      for (const d of diags) process.stderr.write(formatDiag(d, process.stderr.isTTY) + '\n');
      failed++;
      continue;
    }
    // v0.56(A3):格式化失败必须显式报错并跳过落盘——先完整产出字符串,成功后才写文件
    // (绝不输出占位符丢代码,也不会 --write 半写)。
    const { formatProgram, FmtError, verifyRoundTrip } = await lazyFmt();
    let formatted;
    try {
      formatted = formatProgram(program.items, comments);
      // A7(plan §23 Wave 1):fmt 写前往返守卫 —— 重新词法分析格式化结果并比对 token 流与
      // 注释流(含块注释),不一致抛 FmtError → 下面 catch 打印并 failed++; continue:
      // --write 不落盘、--check 返回 1;绝不静默丢 token/注释或改语义。
      verifyRoundTrip(f, src, formatted);
    } catch (e) {
      if (e instanceof FmtError) {
        const sp = e.span;
        const loc = sp ? `${sp.file ?? f}:${sp.line}:${sp.col}: ` : `${f}: `;
        process.stderr.write(`${loc}error: fmt 失败: ${e.message}\n`);
        failed++;
        continue;
      }
      throw e;
    }
    if (formatted !== src) {
      changed++;
      if (write) {
        fs.writeFileSync(f, formatted, 'utf8');
        // N-68(v0.71 DX 裁量):--write 实际写入时补一行回执——此前写路径完全静默,
        // 批量格式化时无法确认哪些文件被改。与 --check 的"<f>: 已是规范格式"文案对称。
        // 不动 dry-run 路径(其 stdout 是格式化内容,tests/run.mjs 直接消费写回文件)。
        process.stdout.write(`${f}: 已格式化\n`);
      }
      else if (!check) process.stdout.write(formatted);
      else process.stdout.write(`${f}: 需要格式化\n`);
    } else if (check) {
      process.stdout.write(`${f}: 已是规范格式\n`);
    }
  }
  if (check) return changed === 0 && failed === 0 ? 0 : 1;
  return failed === 0 ? 0 : 1;
}

// ---------- doc ----------
async function cmdDoc(files, flags) {
  await loadParseCore();
  const json = flags.has('json');
  const index = flags.has('index');
  if (!files.length || !files[0]) return fail('doc 需要一个 .ming 文件', json || index);
  // v0.58(C 审查 MINOR / plan §4.3.5 任务 3 另一半):--index 多文件聚合;
  // 无 --index 保持既有行为(单文件命令,只处理第一个文件)。
  if (index) return docIndex(files);
  const file = files[0];
  let src;
  try { src = fs.readFileSync(file, 'utf8'); } catch (e) {
    // v0.58:--json 错误路径走既有 fail 协议(stdout {ok:false,error});文本模式 stderr 逐字不变
    if (json) return fail(`无法读取 ${file}: ${e.message}`, json);
    process.stderr.write(`无法读取 ${file}: ${e.message}\n`);
    return 1;
  }
  const { program, comments, diags } = parse(file, src);
  if (diags.length) {
    // v0.58:--json 下解析诊断结构化输出(与 reportCompileError 的 {ok:false,diagnostics} 同形)
    if (json) {
      process.stdout.write(JSON.stringify({ ok: false, exit_code: 1, diagnostics: diags.map(d => d.toJson()) }, null, 2) + '\n');
      return 1;
    }
    for (const d of diags) process.stderr.write(formatDiag(d, process.stderr.isTTY) + '\n');
    return 1;
  }
  attachDocsImpl(program.items, comments);

  // v0.58(任务 3):--json 稳定 schema(additive;默认文本输出逐字不变):
  //   { "ok": true, "file": "<路径>", "items": [ { "kind": "fn|struct|enum|trait|const|impl",
  //     "name": "...", "line": N, "doc": ["/// 行原文(去前缀)"], "signature": "..." } ] }
  // 口径:
  //   - kind/name/line 以 AST 为准;默认单文件命令(多文件无 --index 只处理第一个);
  //   - doc:每个 /// 行去掉 `///` 前缀后的原文(保留其余字符;无 /// 文档时为 []);test/use/extern fn 不列入 items;
  //   - signature:AST 重建(规范化空白),非源码逐字摘录;trait/impl 方法只重建签名(不列方法体);
  //   - impl 方法签名补 effects 与 requires/ensures(C 审查 MINOR,与顶层 fn/fmt 口径一致:
  //     `fn n(...) -> ret with eff requires ... ensures ...`);trait 方法语法无 effects/契约,渲染不变;
  //   - impl 的 name 为 `impl <trait> for <类型>`(与 LSP 文档符号口径一致);kind trait/impl 仅 --json 新增,
  //     文本输出仍只含 fn/struct/enum/const(逐字不变)。
  const { expr: exprSrc } = await lazyFmt(); // 契约表达式规范化重建(fmt expr 与 contractSuffix 同口径)
  // async v1:collectDocItems 已抽到 src/doc.js(承载隐式 async 效果与 is_async;非 async 输出逐字不变)
  const { collectDocItems } = await lazyDoc();
  const items = collectDocItems(program.items, exprSrc);
  if (json) {
    process.stdout.write(JSON.stringify({ ok: true, file, items }, null, 2) + '\n');
  } else {
    const textItems = items.filter(i => i.kind === 'fn' || i.kind === 'struct' || i.kind === 'enum' || i.kind === 'const');
    for (const it of textItems) {
      process.stdout.write(`## ${it.signature}\n`);
      if (it.doc.length) process.stdout.write(it.doc.map(d => d.replace(/^\/?\//, '').trim()).join('\n') + '\n');
      process.stdout.write(`    (${path.basename(file)}:${it.line})\n\n`);
    }
    if (!textItems.length) process.stdout.write('(没有可文档化的项;给声明加 /// 文档注释)\n');
  }
  return 0;
}

// v0.58(C 审查 MINOR / plan §4.3.5 任务 3):ming doc --index 多文件聚合。
//   { "ok": true, "files": N, "items": [ { "file": "<路径>", ...单文件 item 同形 } ] }
// 每项前置 file 字段(additive);单文件加 --index 输出同 schema(天然兼容);
// 文件顺序 = 命令行顺序,先到先停;错误路径与 --json 协议一致:
// 读失败 → fail 的 {ok:false,error}(exit 1);解析诊断 → {ok:false,exit_code,diagnostics}(exit 1)。
async function docIndex(files) {
  const { expr: exprSrc } = await lazyFmt();
  const { collectDocItems } = await lazyDoc();
  const items = [];
  for (const file of files) {
    let src;
    try { src = fs.readFileSync(file, 'utf8'); } catch (e) {
      return fail(`无法读取 ${file}: ${e.message}`, true);
    }
    const { program, comments, diags } = parse(file, src);
    if (diags.length) {
      process.stdout.write(JSON.stringify({ ok: false, exit_code: 1, diagnostics: diags.map(d => d.toJson()) }, null, 2) + '\n');
      return 1;
    }
    attachDocsImpl(program.items, comments);
    for (const it of collectDocItems(program.items, exprSrc)) items.push({ file, ...it });
  }
  process.stdout.write(JSON.stringify({ ok: true, files: files.length, items }, null, 2) + '\n');
  return 0;
}


// ---------- bridge(S-4 契约桥 MVP,v1.2;plan §4.21/R-16;v1.6 ADR-018 --from py;v1.7 ADR-019 --from rust)----------
// `ming bridge extract --from ts <file.ts|目录> --out <目录> [--json]`
// `ming bridge extract --from py <file.py|目录> --out <目录> [--json]`
// `ming bridge extract --from rust <file.rs|目录> --out <目录> [--json]`
// CLI 工具域(Node fs 直用,与 ming doc/build 同类):逐源文件生成同名 .mingi 契约桩。
// 确定性:输出无时间戳/无随机序;目录输入按相对路径码元序扫描,输出目录内保留子目录结构。
// 未知 --from 取值显式报错 exit 1(不静默);表外类型 → 该函数跳过并在桩头具名注记。
// py/rust 侧(ADR-018/ADR-019):提取是行扫描、按设计不抛错;防御性兜底——若提取器
// 意外抛错,该文件整体跳过并 stderr 警告一行,不中断其余文件(与"函数被跳过不算失败"同纪律)。
const bridgeUsage = `
ming bridge — 契约桥(把外部语言的导出函数签名与契约候选提取为 .mingi 桩;规范见 docs/bridge-protocol.md)

用法:
  ming bridge extract --from ts <file.ts|目录> --out <目录> [--json]
      TS JSDoc(@param/@returns/@effects/@taint)→ .mingi 契约桩
  ming bridge extract --from py <file.py|目录> --out <目录> [--json]
      Python PEP 484 注解(类型映射)+ docstring 数学不等式(Google Args:/Returns: 分节优先、散行兜底)→ .mingi 契约桩(ADR-018)
  ming bridge extract --from rust <file.rs|目录> --out <目录> [--json]
      Rust 顶层 fn/pub fn 类型映射 + /// doc 注释数学不等式(散行兜底)→ .mingi 契约桩(ADR-019)
  ming check <file.ming...> --stub <目录|文件> [--json]
      对同名 extern fn 做签名核对(失配 M3052);对调用点字面量实参做桩 requires 满足性检查(违反 M3053;不可判只计数)
`.trim();

async function cmdBridge(rest, flags, opts) {
  const json = flags.has('json');
  if (flags.has('help')) { process.stdout.write(bridgeUsage + '\n'); return 0; }
  const sub = rest[0];
  if (sub !== 'extract') return fail(`bridge 仅支持 extract 子命令(得到 "${sub ?? ''}")`, json);
  const from = opts.from;
  if (from === undefined) return fail('bridge extract 需要 --from ts(或 --from py/rust)', json);
  if (from !== 'ts' && from !== 'py' && from !== 'rust') return fail(`--from 仅支持 "ts"、"py" 或 "rust"(得到 "${from}")`, json);
  const extName = from === 'rust' ? 'rs' : from; // 'ts' | 'py' | 'rs'(文件扩展名;--from 取值 rust ≠ 扩展名)
  const input = rest[1];
  if (!input) return fail(`bridge extract 需要 <file.${extName}|目录>`, json);
  if (rest.length > 2) return fail(`bridge extract 只接受一个输入 <file.${extName}|目录>(多余参数:"${rest.slice(2).join(' ')}")`, json);
  const outDir = opts.out;
  if (!outDir) return fail('bridge extract 需要 --out <目录>', json);
  // 输入校验:文件必须带对应扩展名;目录递归收集(隐藏项与生态目录跳过)且不得为空。
  let st;
  try {
    st = fs.statSync(input);
  } catch (e) {
    return fail(`bridge extract 无法读取输入 "${input}": ${e.message}`, json);
  }
  if (st.isFile() && !input.endsWith(`.${extName}`)) {
    return fail(`bridge extract 的输入文件必须是 .${extName}(得到 "${input}")`, json);
  }
  const bridge = await lazyBridge();
  let inputs;
  try {
    inputs = from === 'ts' ? bridge.collectTsFiles(input)
      : from === 'py' ? bridge.collectPyFiles(input)
        : bridge.collectRustFiles(input);
  } catch (e) {
    return fail(`bridge extract 无法读取输入 "${input}": ${e.message}`, json);
  }
  if (!inputs.length) return fail(`目录中没有 .${extName} 文件:${input}`, json);
  try {
    fs.mkdirSync(outDir, { recursive: true });
  } catch (e) {
    return fail(`bridge extract 无法创建输出目录 "${outDir}": ${e.message}`, json);
  }
  const reports = [];
  for (const it of inputs) {
    let src;
    try {
      src = fs.readFileSync(it.abs, 'utf8');
    } catch (e) {
      return fail(`bridge extract 无法读取 "${it.abs}": ${e.message}`, json);
    }
    let extracted;
    if (from === 'ts') {
      extracted = bridge.extractTs(src, it.source);
    } else {
      try {
        extracted = from === 'py' ? bridge.extractPy(src, it.source) : bridge.extractRust(src, it.source);
      } catch (e) {
        // 防御性兜底(提取器按设计不抛错;走到这里 = 意外形态):整文件跳过 + 一行警告,
        // 不中断其余文件,exit 0(与"函数被跳过不算失败"同纪律)。
        process.stderr.write(`bridge extract 警告:跳过无法解析的文件 "${it.abs}": ${e.message}\n`);
        continue;
      }
    }
    const generator = from === 'ts'
      ? '// generated by: ming bridge extract --from ts(MVP;格式规范见 docs/bridge-protocol.md)'
      : from === 'py'
        ? '// generated by: ming bridge extract --from py(MVP;格式规范见 docs/bridge-protocol.md;ADR-018)'
        : '// generated by: ming bridge extract --from rust(MVP;格式规范见 docs/bridge-protocol.md;ADR-019)';
    const outPath = path.join(outDir, it.source.replace(new RegExp(`\\.${extName}$`), '.mingi'));
    try {
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, bridge.renderMingi(extracted, generator), 'utf8');
    } catch (e) {
      return fail(`bridge extract 无法写入 "${outPath}": ${e.message}`, json);
    }
    reports.push({
      source: it.source,
      input: it.abs,
      output: outPath,
      functions: extracted.entries.map((e) => e.name),
      skipped: extracted.skipped,
      // v1.2.3(R-18)additive:桥接元数据——按函数名的效果声明与污点标注,外加
      // "函数保留但某标注被丢弃"的具名注记(notes;与 skipped 区分)。
      // py 侧(ADR-018)effects 恒为 []、taint 恒为无标注(无对应物,桩不带 effects 行)。
      effects: Object.fromEntries(extracted.entries.map((e) => [e.name, e.effects])),
      taint: Object.fromEntries(extracted.entries.map((e) => [e.name, e.taint])),
      notes: extracted.notes,
    });
    if (!json) {
      process.stdout.write(`${it.source} -> ${outPath} (fn ${extracted.entries.length}, skip ${extracted.skipped.length})\n`);
    }
  }
  if (json) {
    // v1.7.0 归因:macOS+node20 上 12KB+ 的 pretty JSON 走 process.stdout.write(异步管道写)在 process.exit 时尾部未冲刷即丢——JSON.parse 截断失败(v121.12 CI 五轮复现)。改为同步写(fs.writeSync(1))。
    __writeFd(1, JSON.stringify({ ok: true, from, out: outDir, files: reports }, null, 2) + '\n');
  }
  return 0;
}

function fail(msg, json) {
  if (json) __writeFd(1, JSON.stringify({ ok: false, error: msg }) + '\n');
  else process.stderr.write(msg + '\n');
  return 1;
}

// v0.54 审查 B5:字节码编译器内部可预期错误(名字/结构体未解析)渲染为带位置的诊断,
// 而不是 Node 裸栈。M4001 是既有 panic 码(内部错误),这里只补位置与处理建议。
function compileErrorDiag(e) {
  return new Diagnostic('M4001', SEVERITY.ERROR,
    '内部错误(字节码编译器):' + e.message,
    e.span, '这是编译器缺陷(检查器已通过但字节码编译器无法降级);请附最小复现报告。');
}

// 输出编译错误诊断;返回 1(供 cc/build/run 的 catch 分支直接 return)。
function reportCompileError(e, json) {
  const d = compileErrorDiag(e);
  if (json) process.stdout.write(JSON.stringify({ ok: false, exit_code: 1, diagnostics: [d.toJson()] }, null, 2) + '\n');
  else process.stderr.write(formatDiag(d, process.stderr.isTTY) + '\n');
  return 1;
}

// ---------- 项目模式:无文件参数时,从 cwd 向上找 ming.toml ----------
async function projectEntry(cmd, rest, json) {
  if (rest.length > 0) return { files: rest, proj: null };
  const { findManifest } = await lazyManifest();
  const found = findManifest(process.cwd());
  if (!found) return { files: [], proj: null };
  if (found.diags.length) {
    // 清单诊断要经 formatDiag 渲染;projectEntry 在 loadCore 之前被调用,先惰性加载核心绑定,
    // 否则坏清单会抛 TypeError: formatDiag is not a function(而非具名 M5001 exit 1)。
    await loadDiagCore();
    for (const d of found.diags) process.stderr.write(formatDiag(d, process.stderr.isTTY) + '\n');
    if (json) process.stdout.write(JSON.stringify({ ok: false, diagnostics: found.diags.map(d => d.toJson()) }, null, 2) + '\n');
    return { files: null, proj: found };
  }
  const entry = path.resolve(found.dir, found.project.entry || "main.ming");
  if (!fs.existsSync(entry)) {
    return { files: null, proj: found, error: `清单的入口文件不存在:${found.project.entry}(清单:${found.path})` };
  }
  return { files: [entry], proj: found };
}

// ---------- init ----------
async function cmdInit(name, flags) {
  const json = flags.has('json');
  const { initProject } = await lazyManifest();
  const r = initProject(process.cwd(), name);
  if (json) {
    process.stdout.write(JSON.stringify({ ok: r.ok, ...(r.ok ? { manifest: r.manifestPath, entry: r.entryPath } : { error: r.message }) }, null, 2) + '\n');
  } else if (r.ok) {
    process.stdout.write(`已创建 ${r.manifestPath}\n已创建 ${r.entryPath}\n运行:ming run\n`);
  } else {
    return fail(r.message, json);
  }
  return 0;
}

// ---------- build:项目级全量检查 ----------

// v0.49:decl 的规范化接口对象(排除函数体/位置信息;含契约与字段默认值——
// 它们属于 ABI:下游行为与 M3042/M4015 检查依赖它们)
function stripAst(node) {
  if (Array.isArray(node)) return node.map(stripAst);
  if (node && typeof node === 'object') {
    const out = {};
    for (const k of Object.keys(node)) {
      if (k === 'span' || k === 'docs' || k === 'nameSpan') continue;
      // v0.56(A3):msgRaw 只是 fmt 用的原始文本(语义等价于 msg),不属于 ABI
      if (k === 'msgRaw') continue;
      out[k] = stripAst(node[k]);
    }
    return out;
  }
  return node;
}

function fnIface(d) {
  return {
    nt: 'fn', name: d.name, tparams: d.tparams ?? [], bounds: (d.bounds ?? []).map(b => b.name + ':' + b.trait), pub: !!d.pub, local: !!d.local,
    params: (d.params ?? []).map(p => ({ name: p.name, mut: !!p.mut, self: !!p.self, type: p.type ? stripAst(p.type) : null })),
    ret: d.ret ? stripAst(d.ret) : null,
    effects: (d.effects ?? []).map(x => x.name),
    requires: d.requires ? stripAst(d.requires) : null,
    ensures: d.ensures ? stripAst(d.ensures) : null,
  };
}

// 模块接口哈希:decl 的规范化序列化(排除函数体),sha256 前 16 位
function moduleIfaceHash(mod) {
  const canon = [];
  for (const [name, entry] of mod.items) {
    const d = entry.decl;
    switch (entry.kind) {
      case 'fn': canon.push(['fn', name, fnIface(d)]); break;
      case 'struct': canon.push(['struct', name, {
        tparams: d.tparams ?? [],
        fields: (d.fields ?? []).map(f => ({ name: f.name, type: f.type ? stripAst(f.type) : null, dflt: f.dflt ? stripAst(f.dflt) : null, mut: !!f.mut, pub: !!f.pub })),
        invariants: (d.invariants ?? []).map(i => stripAst(i.expr)),
        pub: !!entry.pub,
      }]); break;
      case 'enum': canon.push(['enum', name, { variants: (d.variants ?? []).map(v => ({ name: v.name, types: (v.types ?? []).map(t => stripAst(t)) })), pub: !!entry.pub }]); break;
      case 'const': canon.push(['const', name, { type: d.type ? stripAst(d.type) : null, value: stripAst(d.value ?? null), pub: !!entry.pub }]); break;
      case 'trait': canon.push(['trait', name, {
        tparams: d.tparams ?? [],
        methods: (d.methods ?? []).map(m => fnIface(m)),
        pub: !!entry.pub,
      }]); break;
      case 'impl': canon.push(['impl', d.trait, d.typeName, { tparams: d.tparams ?? [], bounds: (d.bounds ?? []).map(b => b.name + ':' + b.trait), typeArgs: (d.typeArgs ?? []).map(t => stripAst(t)), methods: (d.methods ?? []).map(m => fnIface(m)) }]); break;
      default: break;
    }
  }
  canon.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return createHash('sha256').update(JSON.stringify(canon)).digest('hex').slice(0, 16);
}

// v0.51.2:目录内容哈希(相对路径 + 文件 sha256),用于缓存命中的 dist 完整性校验
function hashTree(dir) {
  if (!fs.existsSync(dir)) return null;
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else files.push(path.relative(dir, p).split(path.sep).join('/') + '|' + createHash('sha256').update(fs.readFileSync(p)).digest('hex'));
    }
  };
  walk(dir);
  files.sort();
  return createHash('sha256').update(files.join(String.fromCharCode(10))).digest('hex');
}

// v0.56(#26):编译器源码指纹 = 构建缓存键的组成部分。
// 版本号未变但编译器源码改动时,旧键必须失效(否则脏命中缓存继续用旧编译器产物)。
// v0.56(B2):范围含 src/*.js 与 bin/*.js——bin/ming.js 的 launcher/build 逻辑同样影响产物
// (本版 #29 正是它);只含 src 时改 bin 仍会脏命中。
// 实现:相对路径排序后拼 "name\0content\0" 流式喂给 sha256(不逐文件进 JSON 对象,避免键序问题),
// 取前 32 hex 与 build_key 风格一致。
function compilerSourceHash() {
  const root = path.join(__dirname, '..');
  const files = [];
  for (const dirName of ['bin', 'src']) {
    const dir = path.join(root, dirName);
    for (const n of fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort()) {
      files.push(dirName + '/' + n);
    }
  }
  files.sort();
  const hash = createHash('sha256');
  for (const rel of files) {
    hash.update(rel + '\u0000');
    hash.update(fs.readFileSync(path.join(root, rel)));
    hash.update('\u0000');
  }
  return hash.digest('hex').slice(0, 32);
}

// 项目根目录下全部 .ming 与 ming.toml(排除隐藏/dist/.ming-cache/node_modules)。
// v0.53 修复:旧实现目录分支 `out.push(...walk(p))` 把共享闭包数组 push 进自身 ——
// 嵌套目录条目成倍重复(两层项目 4 文件收出 11 条),且条目只用 basename,
// 同名不同目录交换内容构建键不变(漏检)。修复:每层返回本次新增条目,
// 条目 = 项目相对路径(unix 斜杠)+ \0 + 文件内容;调用方拿到排序后的列表。
function collectProjectSources(root) {
  const walk = (d, prefix) => {
    const out = [];
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'dist' || e.name === '.ming-cache') continue;
      const p = path.join(d, e.name);
      const rel = prefix ? prefix + '/' + e.name : e.name;
      if (e.isDirectory()) out.push(...walk(p, rel));
      else if (e.name.endsWith('.ming') || e.name === 'ming.toml') out.push(rel + '\u0000' + fs.readFileSync(p, 'utf8'));
    }
    return out;
  };
  return walk(root, '').sort();
}

// ---------- §23 Wave 1 A2/A3:目录扫描(plan §23.5)----------
// 递归发现 .ming 文件,确定性排序(字典序)。跳过:
//   · 任意 . 开头的条目(隐藏文件/目录,.ming-cache 等)
//   · 目录名以 _ 开头(或不含隐藏前缀的 _tmp 之类)
//   · node_modules / dist / .ming-cache / testdata 目录
// 文件级的 `_` 不跳过(为未来 _test.ming 约定留出空间)。
// 符号链接语义(审查修复,GUIDE 同文):指向普通文件的 .ming 符号链接会被收录(按链接路径显示);
// 目录符号链接/junction 不递归(避免环);断链/不可读目录/文件记入 issues(由 cmdCheck/cmdTest 上报)。
const SCAN_SKIP_DIRS = new Set(['node_modules', 'dist', '.ming-cache', 'testdata']);
function discoverMingFiles(rootDir, issues = []) {
  const out = [];
  const walk = (d) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); }
    catch (e) { issues.push({ dir: d, message: e?.message ?? String(e) }); return; }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name.startsWith('_') || SCAN_SKIP_DIRS.has(e.name)) continue;
        walk(p);
      } else if (e.name.endsWith('.ming')) {
        if (e.isFile()) out.push(p);
        else if (e.isSymbolicLink()) {
          // 链接到普通文件 → 收录;断链/其它目标 → issues 上报(不静默丢)
          try { if (fs.statSync(p).isFile()) out.push(p); }
          catch (err) { issues.push({ dir: d, file: p, message: `符号链接无法解析: ${err?.message ?? err}` }); }
        }
      }
      // 目录符号链接/junction: dirent.isDirectory() 对链接为 false(不递归,避免环)
    }
  };
  walk(rootDir);
  return out;
}

// 把命令行参数(file | 目录…)展开为文件列表:目录参数递归发现 .ming;
// 不存在/非目录参数原样保留(交给既有检查路径报具名诊断,行为不变)。
// 目录模式下按 path.resolve 去重,并把显示路径统一为绝对路径(与诊断归一一致)。
function expandDirArgs(inputs) {
  const dirs = [];
  const emptyDirs = [];
  const files = [];
  const issues = [];
  let dirMode = false;
  const seen = new Set();
  for (const inp of inputs) {
    let st = null;
    try { st = fs.statSync(inp); } catch { st = null; }
    if (st && st.isDirectory()) {
      dirMode = true;
      dirs.push(inp);
      const found = discoverMingFiles(inp, issues);
      if (found.length === 0) emptyDirs.push(inp);
      for (const f of found) files.push(f);
    } else {
      files.push(inp);
    }
  }
  if (dirMode) {
    // 去重(保留首次出现的显示路径;目录模式统一为绝对路径)
    const dedup = [];
    for (const f of files) {
      const k = path.resolve(f);
      if (seen.has(k)) continue;
      seen.add(k);
      dedup.push(k);
    }
    return { files: dedup, dirs, dirMode, emptyDirs, issues };
  }
  return { files, dirs, dirMode, emptyDirs, issues };
}

// ---------- §23 Wave 1 审查修复:目录模式诊断归一/去重/归属 ----------
// 同一模块可能被多个入口 use:Checker.run() 返回的 diags 会带上被导入模块的诊断,
// 且 span.file 可能是导入上下文里的相对展示路径("lib.ming")或入口路径("p/lib.ming")。
// 用该次 checker.modules 的 (file → absPath) 映射把 span.file 归一为绝对路径;
// 目录模式再按 (absPath + code + line + col + endCol + message) 去重,归属计数按 absPath 归属。
function normalizeDiagFile(d, fileMap) {
  const raw = d?.span?.file;
  if (raw == null) return d;
  let abs = fileMap && fileMap.get(raw);
  if (abs == null && typeof raw === 'string' && !raw.startsWith('<')) abs = path.resolve(raw);
  if (abs == null || abs === raw) return d;
  const clone = Object.assign(Object.create(Object.getPrototypeOf(d)), d);
  clone.span = { ...d.span, file: abs };
  return clone;
}
function diagDedupeKey(d) {
  return [d?.span?.file ?? '', d?.code ?? '', d?.span?.line ?? 0, d?.span?.col ?? 0, d?.span?.endCol ?? 0, d?.message ?? ''].join('\u0000');
}
// entries: [{ diag, fileMap }] → 归一 + 去重 + sortDiags 后的诊断列表
function dedupeDiagsWithFileMap(entries) {
  const seen = new Set();
  const uniq = [];
  for (const { diag, fileMap } of entries) {
    const d = normalizeDiagFile(diag, fileMap);
    const key = diagDedupeKey(d);
    if (seen.has(key)) continue;
    seen.add(key);
    uniq.push(d);
  }
  return sortDiags(uniq);
}

// ---------- tools:自举工具统一入口(v0.50;工具本体仍是 tools/*.ming,Ming 自写) ----------
// 目的:去掉 `node bin/ming.js run tools/xxx.ming -- ...` 的长命令行摩擦。
const TOOL_CMDS = {
  patch: { file: 'mingkit.ming', prefix: ['replace'] },
  'patch-all': { file: 'mingkit.ming', prefix: ['replace-all'] },
  read: { file: 'mingkit.ming', prefix: ['read'] },
  write: { file: 'mingkit.ming', prefix: ['write'] },
  append: { file: 'mingkit.ming', prefix: ['append'] },
  insert: { file: 'mingkit.ming', prefix: ['insert-after'] },
  'insert-before': { file: 'mingkit.ming', prefix: ['insert-before'] },
  del: { file: 'mingkit.ming', prefix: ['delete-lines'] },
  count: { file: 'mingkit.ming', prefix: ['count'] },
  edit: { file: 'edit.ming', prefix: [] },
  diff: { file: 'engdiff.ming', prefix: [] },
  diag: { file: 'diaghot.ming', prefix: [] },
  xnopen: { file: 'xnopen.ming', prefix: [] },
  xnsni: { file: 'xnsni.ming', prefix: [] },
  wc: { file: 'wc.ming', prefix: [] },
  tree: { file: 'tree.ming', prefix: [] },
  find: { file: 'find_files.ming', prefix: [] },
  json: { file: 'json_query.ming', prefix: [] },
  todo: { file: 'todo_scan.ming', prefix: [] },
  log: { file: 'log_analyzer.ming', prefix: [] },
  rename: { file: 'batch_rename.ming', prefix: [] },
  organize: { file: 'file_organizer.ming', prefix: [] },
  certverify: { file: 'certverify.ming', prefix: [] },
  treehash: { file: 'treehash.ming', prefix: [] },
  semver: { file: 'semver.ming', prefix: [] },
  csv2json: { file: 'csv2json.ming', prefix: [] },
  csv2xlsx: { file: 'csv2xlsx.ming', prefix: [] },
  moltbook: { file: 'moltbook.ming', prefix: [] },
};

const toolsUsage = `
ming tools — 自举工具统一入口(工具均为 tools/*.ming,用 Ming 自写)

用法: ming tools <命令> [参数...] [-- <工具自有选项...>]
  patch <file> <old> <new>        精确替换恰好 1 处(0/多处拒绝)
  patch-all <file> <old> <new>    替换全部
  read <file> [start] [end]       读文件/行区间(1-based 含端点)
  write <file>                    用 stdin 全量覆盖写入
  append <file>                   用 stdin 全量追加
  insert <file> <pat> <text>      在第一个含 pat 的行后插入
  insert-before <file> <pat> <text>
  del <file> <start> [end]        删行区间(缺 end = 删到文件尾)
  count <file>                    行/字符/字节统计
  edit <子命令> ...               行级编辑(show/get/set/ins/del/sub/append/count)
  diff <file.ming>                多引擎差分(engdiff)
  diag <文件或目录...> [--top N]  诊断热力图(diaghot;目录递归收 .ming,默认 Top-10)
  wc <file...>                    行/词/字节(多文件附 total 行)
  json <file> <点路径>            取字段,支持 a.b.0.c;字符串裸输出,其余 JSON 原貌
  tree <目录> [深度]              目录树(深度缺省不限)
  find <目录> <子串>              按名查找文件(递归)
  todo <目录>                     扫描 TODO/FIXME/XXX/HACK
  log <文件>                      ERROR/WARN/INFO 行计数
  rename <目录> <前缀> [扩展名]   批量改名(幂等:已带前缀的跳过)
  organize <目录>                 按扩展名移动进子目录
  certverify <证书>               线性不可满足证书自洽校验(§10 判据;仅自洽模式)
  treehash <目录>                 目录确定性指纹(逐文件行 + 末行 TREEHASH 根哈希)
  semver <A> <B> | bump ...       语义化版本比较(-1/0/1)/bump(major|minor|patch)/check
  csv2json <in.csv> [out]         CSV → JSON(.json)或 Excel SpreadsheetML(.xml)
  csv2xlsx <in.csv> [out]         CSV → 真 .xlsx(OOXML,手写 store 法 ZIP)
  moltbook <子命令> ...           moltbook 社区集成(register/login/me/post/comment/read/feed/notifications;ADR-016)
  任意已有文件也可直接: ming tools <名> [参数...](对应 tools/<名>.ming)
纪律:所有工具错误走 stderr,失败退出码 1;破坏性操作(rename/organize)目录必须显式给出。
示例: ming tools patch src/x.js "旧串" "新串"
      ming tools diag examples -- --top 5
`.trim();

function resolveTool(cmd) {
  if (TOOL_CMDS[cmd]) return TOOL_CMDS[cmd];
  const f = path.join(__dirname, '..', 'tools', cmd + '.ming');
  if (/^[a-z0-9_-]+$/i.test(cmd) && fs.existsSync(f)) return { file: cmd + '.ming', prefix: [] };
  return null;
}

// ---------- v0.57 tools AOT 缓存(docs/usage-audit.md §4 行动1;plan §4.3.8)----------
// 动机:每次 ming tools 调用都重新 check+编译工具本体,超出 Node 启动基线约 57ms
// (audit 快照:107ms vs 基线 49.8ms)。把"版本 + Node 主版本 + 编译器源码指纹 +
// 工具文件名 + 工具源文本"寻址的字节码产物落盘到 .ming-cache/tools/<sha256>.json,
// 命中直接 VMInterp.fromArtifact 执行,跳过 Checker/字节码编译/wasm 编译。
// 行为合同(与未缓存路径逐字一致):
//   * stdout/stderr/退出码完全一致 —— panic 对齐靠 span 文件重写 + 预填源码行缓存;
//   * 任何不确定形态(受限旗标 / 读源失败 / check 失败或有诊断 / 多模块 / sync/unsafe /
//     缓存缺失或损坏 / AOT 序列化失败)一律回退原路径且不写缓存,绝不吞错误;
//   * 缓存键含 compilerSourceHash(编译器源码指纹)与 Node 主版本:工具链或运行时升级
//     → 键变化 → 旧缓存自然失效,不会脏命中。
// 并发说明:写缓存用临时文件 + rename 原子落盘,读端只会看到完整旧文件或完整新文件;
// 同键并发写竞态下双方产物内容一致(同键同源),最后 rename 者胜出,均可完整读取
// (单代理场景可接受)。缓存目录无淘汰:工具链升级产生新键,旧条目留待手工清理
// (.ming-cache/ 已 gitignore,体积为每工具数百 KB 量级)。
const TOOLS_CACHE_DIR = path.join(__dirname, '..', '.ming-cache', 'tools');
// 观测旗标:MING_TOOLS_DEBUG=1 时把每次缓存决策(命中/未命中/回退原因)打到 stderr。
// 默认关闭 —— 不影响任何命令的 stdout/stderr/退出码。
const TOOLS_DEBUG = process.env.MING_TOOLS_DEBUG === '1';
const toolsDbg = (msg) => { if (TOOLS_DEBUG) process.stderr.write(`[tools-cache] ${msg}\n`); };

// 缓存键 = sha256(JSON.stringify({v, node, compiler, tool, src}))。
// tool 取工具文件名(basename)而非命令别名:patch/patch-all/read/... 同源于 mingkit.ming,
// 别名间共享同一产物条目,键义更稳定(命令别名表可增删而不影响键)。
function toolCacheKey(toolFile, src) {
  return createHash('sha256').update(JSON.stringify({
    v: VERSION,
    node: process.versions.node.split('.')[0],
    compiler: compilerSourceHash(),
    // v0.94(O1 审查 m2):优化开关进键——MING_NO_OPT=1 时编译产物与默认不同,
    // 两态必须各自寻址,避免 --no-opt 命中优化产物(或反之)。
    noOpt: process.env.MING_NO_OPT === '1',
    tool: path.basename(toolFile),
    src,
  })).digest('hex');
}

function writeToolCache(cacheFile, artifact) {
  try {
    fs.mkdirSync(TOOLS_CACHE_DIR, { recursive: true });
    const tmp = `${cacheFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(artifact));
    fs.renameSync(tmp, cacheFile);
  } catch { /* 缓存写失败不影响本次运行(下次未命中重试) */ }
}

// 产物 → { interp, result }:反序列化后做三件事 ——
//   1) 把 span 文件名(basename,序列化时剥离绝对路径)重写回工具绝对路径;
//   2) 回填 decl.span(serializeArtifact 只存 {nt,name},vm runMain 初始帧取
//      entry.decl.span 作 panic 调用栈首帧;declSpans 由探测期 checker 结果免费提取,
//      additive 存入缓存 JSON,键含 src+编译器指纹 → 命中必同源,不会有陈旧 span);
//   3) 预填源码行缓存 —— panic 诊断(文件:行:列 + 源码摘录 + 调用栈)与原路径逐字一致
//      (spanOf 返回 compiled.spans 元素引用,就地重写即覆盖全部出口)。
// result 是与 checker 结果同构的最小 panicDiag 依赖面(modules[{file,src}])。
function toolArtifactToPrebuilt(artifact, toolFile, src, flags, opts) {
  const compiled = deserializeArtifact(artifact);
  const relName = path.basename(toolFile);
  for (const sp of compiled.spans) {
    if (sp && sp.file === relName) sp.file = toolFile;
  }
  if (Array.isArray(artifact.declSpans)) {
    const byName = new Map(artifact.declSpans.map(d => [d.name, d.span]));
    for (const fn of compiled.functions) {
      const sp = byName.get(fn.name);
      if (sp) fn.entry.decl.span = { ...sp };
    }
  }
  cacheSourceLines(toolFile, src);
  const interp = new VMInterp(makeCheckLike(compiled), {
    capture: false, // json 旗标下缓存路径整体回退,此处恒非捕获
    noWasm: flags.has('no-wasm'),
    maxSteps: opts['max-steps'] ? Number(opts['max-steps']) : Infinity,
    maxAlloc: opts['max-alloc'] ? Number(opts['max-alloc']) : 268_435_456,
    maxMs: opts['max-ms'] ? Number(opts['max-ms']) : 600_000,
    precompiled: compiled,
  });
  const result = {
    entry: { file: toolFile, absPath: null, items: new Map() },
    modules: [{ file: toolFile, src }],
    diags: [],
    methodImpls: null,
  };
  return { interp, result };
}

// 探测期从 checker 结果提取全部声明的 span(vm 初始帧的 panic 调用栈首帧用它;
// serializeArtifact 不携带 decl,故 additive 存入缓存 JSON 由加载端回填)。
function toolDeclSpans(checkResult) {
  const out = [];
  for (const m of checkResult.modules) {
    for (const [name, e] of m.items) {
      const sp = e?.decl?.span;
      if (sp) out.push({ name, span: { file: sp.file, line: sp.line, col: sp.col, endLine: sp.endLine, endCol: sp.endCol } });
    }
  }
  return out;
}

// 未命中探测:check + 资格判定 + 编译。返回 null = 不可缓存(交回原路径,输出由
// 原路径逐字产生且不写缓存);返回 { compiled, checkResult } = 可缓存。
function toolCacheProbe(file, flags) {
  const checker = new Checker(file);
  let checkResult;
  try {
    checkResult = checker.run();
  } catch (e) {
    if (e instanceof MingError) return null; // check 失败:原路径输出诊断(逐字)
    throw e;
  }
  const diags = sortDiags(checkResult.diags);
  // 有任何诊断(含警告)即不缓存:原路径每次调用都会经 loadAndCheck 打印诊断,
  // 缓存路径无诊断可印 —— 为保逐字一致,只缓存零诊断工具。
  if (diags.length) return null;
  // 与 cmdBuild 相同的 AOT 资格判定:sync 子任务 worker 需源码编译;unsafe 仅 C 原生;
  // eval 需运行时编译(工具程序不用 eval,conservative 同步排除,v0.69 ADR-005);
  // asm 仅 C 原生(v0.74 ADR-006,conservative 同步排除);
  // net 并入同一条效果回退检测(v1.5 ADR-016,tools 首个 net 工具 moltbook 落地——
  // 与 cmdBuild 的 usesNet 同口径:serve 的 accept/worker 运行面由源码编译,http 纯
  // 客户端工具也回退,conservative;失去明文源 AOT = 诚实代价)。
  const hasEff = (eff) => checkResult.modules.some(m => [...m.items.values()].some(e => {
    const s = e.sig?.effects ?? e.effects;
    return s instanceof Set && s.has(eff);
  }));
  // async v1(ADR-029 §6.1):AOT 产物**不能**兑现 M4018 —— artifact.js 剥离 decl、不序列化 fn.async,
  // 产物跑在 VM 上时 65 帧 async 链会 exit 0(实测 fail-open)。在 async 的 AOT wire 字段落地前
  // 一律回退源码模式(与 eval/asm 同纪律:失去 AOT = 诚实代价,fail-closed 优于静默漏判)。
  if (hasEff('sync') || hasEff('unsafe') || hasEff('eval') || hasEff('asm') || hasEff('net') || hasEff('async')) return null;
  // 单模块假设:工具均为单文件(无本地 use)。产物 span 只保留 basename,
  // 多模块会有同名歧义 → 多模块工具一律回退原路径。
  if (checkResult.modules.length !== 1) return null;
  try {
    return { compiled: compile(checkResult), checkResult };
  } catch {
    return null; // 编译器拒绝:原路径按既有语义处理(含顶层 CompileError 报告)
  }
}

// ming tools 实际运行分支的缓存入口。返回 null = 回退原路径(cmdRun 全量逻辑)。
// 调用方(cmdTools)已 await loadCore():本函数与其下游同步函数可直接使用核心绑定。
async function tryToolRun(file, flags, opts, programArgs) {
  // 受限旗标回退原路径:--json(输出协议与计时在 cmdRun)、--tree(树引擎无产物形态)、
  // strict-wasm(strict 观测的正是源码编译的 wasm 分层本身)。
  if (flags.has('json') || flags.has('tree') || strictWasmOn(flags)) return null;
  let src;
  try { src = fs.readFileSync(file, 'utf8'); } catch { return null; } // 读不到:原路径报诊断
  const cacheFile = path.join(TOOLS_CACHE_DIR, toolCacheKey(file, src) + '.json');
  // 命中:产物加载 + 直接运行。任何加载失败(损坏 JSON / 版本不符 / 反序列化拒绝)
  // 落入未命中自愈:重新 check+compile 并重写缓存。
  try {
    const artifact = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    toolsDbg(`hit ${path.basename(file)}`);
    return await cmdRun(file, flags, opts, programArgs, toolArtifactToPrebuilt(artifact, file, src, flags, opts));
  } catch (e) { toolsDbg(`miss ${path.basename(file)}: ${e?.message ?? e}`); }
  const probe = toolCacheProbe(file, flags);
  if (!probe) { toolsDbg(`fallback ${path.basename(file)}: probe 不可缓存(check 诊断/多模块/sync/unsafe)`); return null; }
  try {
    const artifact = serializeArtifact(probe.compiled, {}); // 无 baseDir:span 文件取 basename
    artifact.builtBy = VERSION;
    artifact.declSpans = toolDeclSpans(probe.checkResult); // panic 调用栈首帧对齐(见 toolArtifactToPrebuilt)
    writeToolCache(cacheFile, artifact);
    toolsDbg(`stored ${path.basename(file)} → ${path.basename(cacheFile)}`);
    return await cmdRun(file, flags, opts, programArgs, toolArtifactToPrebuilt(artifact, file, src, flags, opts));
  } catch (e) {
    toolsDbg(`fallback ${path.basename(file)}: AOT 序列化失败 ${e?.message ?? e}`);
    return null; // AOT 序列化失败:原路径运行,不缓存(与 build 的受限形态回退语义一致)
  }
}

async function cmdTools(rest, flags, opts, dashRest) {
  // C1 审查 MINOR:--list/用法早退无需加载运行核心图;实际执行路径在 cmdRun/缓存加载处再惰性加载。
  // O1(v0.94 审查 m2):--no-opt 与 run/test 同口径(env 传入 compile() 单点钩子),
  // 且进 tools 缓存键(见 toolCacheKey)——命中/写入的产物与优化口径一一对应。
  if (flags.has('no-opt')) process.env.MING_NO_OPT = '1';
  // ADR-034:列表/用法模式不执行程序 → 显式 --mem-report 具名拒绝(主入口守卫已覆盖;
  // 这里兜住直接经命令行同路径到达的情形,不给空报告)。
  if (flags.has('mem-report') && (!rest.length || rest[0] === 'list' || flags.has('list'))) {
    return fail('--mem-report 只用于执行程序:ming run <file> 或 ming tools <tool>(tools 列表模式不执行程序,请去掉该旗标)', flags.has('json'));
  }
  if (!rest.length || rest[0] === 'list' || flags.has('list')) {
    process.stdout.write(toolsUsage + '\n');
    return (flags.has('list') || rest.length) ? 0 : 1;
  }
  const cmd = rest[0];
  const hit = resolveTool(cmd);
  if (!hit) {
    process.stderr.write(`未知工具 "${cmd}"\n\n${toolsUsage}\n`);
    return 1;
  }
  await loadRunCore();
  const file = path.join(__dirname, '..', 'tools', hit.file);
  // v0.51.6:`--` 之后的参数透传给工具(与 run/cc 一致),工具才能收到 --top 等自有选项
  const programArgs = [...hit.prefix, ...rest.slice(1), ...(dashRest ?? [])];
  // v0.57 tools AOT:命中走产物加载(目标:超出 Node 基线额外开销 <20ms);
  // 未命中/不可缓存回退原路径,行为逐字一致(见 tryToolRun 注释)。
  const cached = await tryToolRun(file, flags, opts, programArgs);
  if (cached !== null) return cached;
  return cmdRun(file, flags, opts, programArgs);
}

// C2(plan §26.4):`ming build --target web [file.ming] [--out <dir>] [--title <text>] [--json]`
// 独立于既有 AOT build:走 wasm-eligible 纯函数 → 静态站点(index.html/ming-web.js/program.json/app.wasm)。
// 资格/产物/运行时的单一事实来源 = src/webtarget.js(analyzeEligibility + tryCompileWasm)。
async function cmdBuildWeb(flags, opts, rest) {
  const json = flags.has('json');
  if (flags.has('clean-cache')) {
    return fail('--clean-cache 不适用于 --target web(web 目标只产出静态文件,不读写 AOT 构建缓存)', json);
  }
  if (rest.length > 1) return fail('build --target web 最多接受一个入口文件', json);
  const ignored = ['with-source', 'no-opt', 'no-dist'].filter((f) => flags.has(f));
  if (ignored.length && !json) {
    process.stderr.write(`[web] 忽略不适用于 web 目标的旗标:${ignored.map((f) => '--' + f).join(' ')}\n`);
  }
  const { files, proj, error } = await projectEntry('build', rest, json);
  if (error) return fail(error, json);
  if (!files) return 1; // 清单诊断已由 projectEntry 输出(exit 1)
  if (!files.length) {
    return fail('build --target web 需要入口文件(用法:ming build --target web <file.ming>,或在含 ming.toml 的项目目录运行)', json);
  }
  const entry = files[0];
  if (!fs.existsSync(entry)) return fail(`web 目标: 入口文件不存在:${entry}`, json);
  await loadCompileCore();
  const checker = new Checker(entry);
  let result = null;
  const diags = [];
  try {
    result = checker.run();
    for (const m of result.modules) cacheSourceLines(m.file, m.src);
    diags.push(...result.diags);
  } catch (e) {
    if (e instanceof MingError) diags.push(...e.diags);
    else throw e;
  }
  const sorted = sortDiags(diags);
  if (sorted.some((d) => d.severity === SEVERITY.ERROR)) {
    if (json) process.stdout.write(JSON.stringify({ ok: false, exit_code: 1, diagnostics: diagJson(sorted) }, null, 2) + '\n');
    else printDiags(sorted, false);
    return 1;
  }
  if (!json) printDiags(sorted, false); // 仅警告
  let compiled;
  try {
    compiled = compile(result);
  } catch (e) {
    if (e instanceof CompileError) return reportCompileError(e, json);
    throw e;
  }
  let built;
  try {
    const webMod = await import('../src/webtarget.js');
    const baseDir = proj && proj.dir ? proj.dir : process.cwd();
    const outDir = opts.out ? path.resolve(opts.out) : path.join(baseDir, 'dist', 'web');
    const title = opts.title !== undefined ? opts.title : webMod.WEB_DEFAULT_TITLE;
    built = webMod.buildWebTarget({ check: result, compiled, outDir, title });
  } catch (e) {
    if (e && e.name === 'WebTargetError') return fail(e.message, json);
    throw e;
  }
  const wasmFns = built.manifest.functions.filter((f) => f.wasm);
  if (json) {
    __writeFd(1, JSON.stringify({
      ok: true,
      target: 'web',
      out: built.outDir,
      files: built.files,
      diagnostics: diagJson(sorted),
      manifest: {
        target: built.manifest.target,
        version: built.manifest.version,
        ming: built.manifest.ming,
        title: built.manifest.title,
        wasm_functions: wasmFns.length,
        total_functions: built.manifest.functions.length,
        functions: built.manifest.functions.map((f) => (f.wasm
          ? { name: f.name, wasm: true, exportName: f.exportName, nParams: f.nParams, ret: f.ret }
          : { name: f.name, wasm: false, reason: f.reason })),
      },
    }, null, 2) + '\n');
  } else {
    process.stdout.write(`web 目标构建通过:${built.manifest.title}(${wasmFns.length} 个 wasm 函数 / 共 ${built.manifest.functions.length} 个函数)\n`);
    for (const f of built.files) process.stdout.write(`  ${f}\n`);
    process.stdout.write(`打开:${path.join(built.outDir, 'index.html')}\n`);
  }
  return 0;
}

// plan §31.2:`ming build --target native [file.ming] [--out <dir>] [--json]`
// C 后端静态类型子集 AOT:资格/C 发射与 ming cc 同源(emitC + {unsafe,asm}),产出 .c +
// 本机可执行。不做构建缓存/交叉编译/--static;不支持形态在写盘前具名 C1 拒绝。
async function cmdBuildNative(flags, opts = {}, rest = []) {
  const json = flags.has('json');
  if (flags.has('clean-cache')) {
    return fail('--clean-cache 不适用于 --target native(native 目标不做构建缓存,直接编译 C 源码;请去掉 --clean-cache)', json);
  }
  // v1.27.x(审查 MINOR-1):cc 专用旗标在 native 目标下不得静默忽略——具名拒绝、不产产物。
  for (const f of ['static', 'emit-c', 'no-run', 'target-list']) {
    if (flags.has(f)) return fail(`native 目标不支持 --${f}(该旗标仅用于 ming cc;请去掉 --${f} 或改用 ming cc)`, json);
  }
  if (rest.length > 1) return fail('build --target native 最多接受一个入口文件', json);
  const ignored = ['with-source', 'no-opt', 'no-dist', 'title'].filter((f) => flags.has(f));
  if (ignored.length && !json) {
    process.stderr.write(`[native] 忽略不适用于 native 目标的旗标:${ignored.map((f) => '--' + f).join(' ')}\n`);
  }
  const { files, proj, error } = await projectEntry('build', rest, json);
  if (error) return fail(error, json);
  if (!files) return 1; // 清单诊断已由 projectEntry 输出(exit 1)
  if (!files.length) {
    return fail('build --target native 需要入口文件(用法:ming build --target native <file.ming>,或在含 ming.toml 的项目目录运行)', json);
  }
  // 入口路径原样传给 Checker(与 ming cc / ming run 同口径:诊断与运行时 panic 首行的
  // 文件路径按用户给出的路径记录,不做绝对化以免相对路径下双引擎首行失配)。
  const entry = files[0];
  if (!fs.existsSync(entry)) return fail(`native 目标: 入口文件不存在:${entry}`, json);
  await loadCompileCore();
  const checker = new Checker(entry);
  let result = null;
  const diags = [];
  try {
    result = checker.run();
    for (const m of result.modules) cacheSourceLines(m.file, m.src);
    diags.push(...result.diags);
  } catch (e) {
    if (e instanceof MingError) diags.push(...e.diags);
    else throw e;
  }
  const sorted = sortDiags(diags);
  if (sorted.some((d) => d.severity === SEVERITY.ERROR)) {
    if (json) process.stdout.write(JSON.stringify({ ok: false, exit_code: 1, diagnostics: diagJson(sorted) }, null, 2) + '\n');
    else printDiags(sorted, false);
    return 1;
  }
  if (!json) printDiags(sorted, false); // 仅警告
  let compiled;
  let emitted;
  try {
    compiled = compile(result);
    // 与 ming cc 同一 C 静态子集/资格单源(unsafe/asm 旗标仅 C 原生路径传入)
    const { emitC } = await lazyCbackend();
    emitted = emitC(result, compiled, { unsafe: true, asm: true });
  } catch (e) {
    if (e instanceof Unsupported) {
      return fail(`native 目标: 程序不在 C 后端静态类型子集内: C1 不支持该程序形态:${e.message}（完整语义请用 ming run 或 ming build 字节码 AOT）`, json);
    }
    if (e instanceof CompileError) return reportCompileError(e, json);
    throw e;
  }
  const spawnSync = await lazySpawnSync();
  const ccPath = detectCCompiler(json, spawnSync);
  if (!ccPath) return fail('native 目标: 未找到 C 编译器(需要 gcc 或 clang;可设 MING_CC 指向编译器路径)', json);
  const baseDir = proj && proj.dir ? proj.dir : process.cwd();
  const outDir = opts.out ? path.resolve(opts.out) : path.join(baseDir, 'dist', 'native');
  const base = path.basename(entry).replace(/\.ming$/i, '');
  const cFile = path.join(outDir, base + '.c');
  const exeSuffix = process.platform === 'win32' ? '.exe' : '';
  const exeFile = path.join(outDir, base + exeSuffix);
  const tmpExe = exeFile + '.tmp-' + process.pid;
  // v1.27.x(审查 MAJOR-1):输出目录/文件系统错误(如 --out 指向已存在普通文件、权限失败)
  // 必须走具名 fail(JSON {ok:false,error} 单行 / 文本 stderr),不得抛裸 Node 栈。
  try {
    fs.mkdirSync(outDir, { recursive: true });
  } catch (e) {
    return fail(`native 目标: 无法写入输出目录/文件 "${outDir}": ${e.message}`, json);
  }
  try {
    fs.writeFileSync(cFile, emitted.code, 'utf8');
  } catch (e) {
    try { fs.rmSync(cFile, { force: true }); } catch { /* 尽力而为 */ }
    return fail(`native 目标: 无法写入输出目录/文件 "${cFile}": ${e.message}`, json);
  }
  const ccArgs = ['-O2', cFile, '-o', tmpExe, '-lm', ...(process.platform === 'win32' ? ['-lws2_32'] : [])];
  const build = spawnSync(ccPath, ccArgs, { encoding: 'utf8', timeout: 120000 });
  if (build.error || build.status !== 0) {
    try { fs.rmSync(tmpExe, { force: true }); } catch { /* 尽力而为 */ }
    const detail = build.error ? String(build.error.message ?? build.error) : (build.stderr || build.stdout || 'C 编译失败');
    process.stderr.write(detail + (detail.endsWith('\n') ? '' : '\n'));
    return fail(`native 目标: C 编译失败(编译器 exit ${build.status ?? 'null'})`, json);
  }
  if (!fs.existsSync(tmpExe)) {
    try { fs.rmSync(tmpExe, { force: true }); } catch { /* 尽力而为 */ }
    return fail(`native 目标: C 编译声称成功但未生成产物:${tmpExe}(编译器异常?)`, json);
  }
  try {
    if (fs.existsSync(exeFile)) fs.rmSync(exeFile, { force: true });
    fs.renameSync(tmpExe, exeFile);
  } catch (e) {
    try { fs.rmSync(tmpExe, { force: true }); } catch { /* 尽力而为 */ }
    return fail(`native 目标: 无法写入输出目录/文件 "${exeFile}": ${e.message}`, json);
  }
  if (json) {
    __writeFd(1, JSON.stringify({
      ok: true,
      target: 'native',
      entry,
      out_dir: outDir,
      c_file: cFile,
      exe: exeFile,
      eligible: emitted.eligible.size,
      compiler: ccPath,
      diagnostics: diagJson(sorted),
    }, null, 2) + '\n');
  } else {
    process.stdout.write(`native 目标构建通过:${exeFile}(${emitted.eligible.size} 个 eligible 函数)\n`);
    process.stdout.write(`  ${cFile}\n`);
    process.stdout.write(`  ${exeFile}\n`);
    process.stdout.write(`运行:${exeFile}\n`);
  }
  return 0;
}

async function cmdBuild(flags, opts = {}, rest = []) {
  if (flags.has('target')) {
    const target = opts.target;
    if (target === 'web') return cmdBuildWeb(flags, opts, rest);
    if (target === 'native') return cmdBuildNative(flags, opts, rest);
    return fail(`未知目标 "${target ?? ''}"(可用: web, native)`, flags.has('json'));
  }
  await loadBuildCore();
  // O1(v0.94 审查 m2):--no-opt 关闭字节码优化管线(与 run/test/tools 同口径;
  // env 传入 compile() 单点钩子),并进入构建键——优化/未优化 dist 不互相假命中。
  if (flags.has('no-opt')) process.env.MING_NO_OPT = '1';
  const json = flags.has('json');
  const { files, proj, error } = await projectEntry('build', [], json);
  if (error) return fail(error, json);
  if (!files) return 1;
  if (!proj) return fail('build 需要 ming.toml(在项目目录运行,或 ming init)', json);
  const t0 = Date.now();
  const projectRoot = path.dirname(files[0]);
  const distDir = path.join(projectRoot, 'dist');
  const cacheDir = path.join(projectRoot, '.ming-cache');
  const cacheFile = path.join(cacheDir, 'build-cache.json');
  // v0.49:--clean-cache 删除缓存与 dist,强制全量重建
  if (flags.has('clean-cache')) {
    fs.rmSync(cacheFile, { force: true });
    if (fs.existsSync(distDir)) {
      const marker = path.join(distDir, '.ming-dist.json');
      if (fs.existsSync(marker) || fs.existsSync(path.join(distDir, 'ming-app.mjs'))) {
        fs.rmSync(distDir, { recursive: true, force: true });
      } else if (!json) {
        process.stderr.write('dist/ 不是 Ming 产物(缺少 .ming-dist.json),已跳过删除' + String.fromCharCode(10));
      }
    }
    if (!json) process.stdout.write('已清理构建缓存与 dist\n');
  }
  // v0.51.2:拒绝覆盖非产物 dist(避免递归删除用户源码目录)
  if (fs.existsSync(distDir)) {
    const marker = path.join(distDir, '.ming-dist.json');
    if (!fs.existsSync(marker) && !fs.existsSync(path.join(distDir, 'ming-app.mjs'))) {
      return fail('dist 目录已存在且不是 Ming 产物(缺少 .ming-dist.json);拒绝覆盖', json);
    }
  }
  // v0.49:构建缓存——键 = 规范化哈希(编译器版本 + 项目全部 .ming 源 + ming.toml)
  // 过包含保健全:任何源变化 → 键变化 → 重建;命中 → 跳过 check+compile(dist 已有效)
  // v0.53:注入 Node 主版本(同内容跨 Node 大版本不再假命中);sources 由修复后的
  // collectProjectSources 提供(相对路径 + 内容,无重复)
  // v0.56(#26/B2):加入编译器源码指纹 src/*.js + bin/*.js——版本号未变而编译器/launcher 改动时键必须变化。
  // 旧缓存键不含该字段 → 自然不命中并重建(不迁移旧缓存)。
  const sources = collectProjectSources(projectRoot);
  const compilerHash = compilerSourceHash();
  const buildKey = createHash('sha256').update(JSON.stringify({
    v: VERSION, node: process.versions.node.split('.')[0], compiler: compilerHash, manifest: proj.project ?? null, withSource: !!flags.has('with-source'),
    // v0.94(O1 审查 m2):优化开关进构建键——同一源在优化开/关下产出不同字节码,
    // 缓存命中必须同口径(dist 内容不同,键不同)。
    noOpt: process.env.MING_NO_OPT === '1', sources,
  })).digest('hex').slice(0, 32);
  let prevCache = null;
  try { prevCache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { prevCache = null; }
  const distIntact = !!prevCache?.distHash && hashTree(distDir) === prevCache.distHash;
  if (!flags.has('no-dist') && !flags.has('clean-cache') && prevCache && prevCache.key === buildKey && distIntact) {
    // v0.53 --json additive:build_key/dist_hash/cache_hit/source_count/interface_hashes
    if (json) process.stdout.write(JSON.stringify({
      ok: true, project: proj.project.name, cache: 'hit', ms: Date.now() - t0,
      build_key: buildKey, compiler_hash: compilerHash, dist_hash: prevCache.distHash, cache_hit: true,
      source_count: sources.length, interface_hashes: Array.isArray(prevCache.modules) ? prevCache.modules : [],
    }, null, 2) + '\n');
    else process.stdout.write('缓存命中(键未变,跳过检查与编译;--clean-cache 清除)\n');
    return 0;
  }
  const checker = new Checker(files[0]);
  let ok = true;
  let checkResult = null;
  const diags = [];
  try {
    checkResult = checker.run();
    for (const m of checkResult.modules) cacheSourceLines(m.file, m.src);
    diags.push(...checkResult.diags);
  } catch (e) {
    if (e instanceof MingError) { diags.push(...e.diags); ok = false; }
    else throw e;
  }
  const sorted = sortDiags(diags);
  const hasError = sorted.some(d => d.severity === SEVERITY.ERROR);
  if (hasError) ok = false;
  // v0.53 --json:JSON 块延后到 dist 产出之后打印 —— dist_hash/interface_hashes 需要产物落地;
  // ms 保持与 HEAD 相同的计时点(检查+诊断,不含产物生成)。文本模式逐字不变。
  const msElapsed = Date.now() - t0;
  // v0.53:接口哈希在 check 通过后即可计算(no-dist/构建失败路径也要进 JSON;文本报告仍在 dist 块)
  const moduleHashes = ok ? checkResult.modules.map(m => ({ file: path.basename(m.file), interfaceHash: moduleIfaceHash(m) })) : [];
  let distHashOut = null; // dist 产出后由 hashTree 填充;未产 dist(null)进 JSON
  if (!json) {
    printDiags(sorted, false);
    const errs = sorted.filter(d => d.severity === SEVERITY.ERROR).length;
    const warns = sorted.filter(d => d.severity === SEVERITY.WARNING).length;
    process.stdout.write(`${proj.project.name} v${proj.project.version}:${ok ? '构建通过' : '构建失败'}(${errs} 错误,${warns} 警告,${Date.now() - t0}ms)\n`);
  }
  // v0.39 真 AOT:字节码 JSON 产物(加载端跳过 Checker 与编译器);受限形态回退源码模式
  if (ok && !flags.has('no-dist')) {
    fs.rmSync(distDir, { recursive: true, force: true });
    fs.mkdirSync(path.join(distDir, 'runtime'), { recursive: true });
    fs.writeFileSync(path.join(distDir, '.ming-dist.json'), JSON.stringify({ tool: 'ming', version: VERSION }) + String.fromCharCode(10));
    // O1(plan §4.16.3):opt.js 随 compiler.js 进 dist runtime(compiler.js 已 import 它);
    // v0.98 ADR-011 P0:freenames.js 同款登记(自由变量分析单源化新叶模块,compiler.js 已 import 它)
    // ADR-034:allocreport.js 随 interp.js 进 dist runtime(interp.js 已 import 它)。
    // P2-1b-2:stdmeta.js 随 interp.js 进 dist runtime(interp.js 已 import 它)。
    // P2-1b-1:typestr.js 随 checker.js/stdmeta.js 进 dist runtime(两者均 import 它;stdmeta 不再依赖 checker)。
    for (const m of ['allocreport.js', 'checker.js', 'compiler.js', 'freenames.js', 'interp.js', 'stdmeta.js', 'typestr.js', 'vm.js', 'wasm.js', 'lexer.js', 'parser.js', 'diag.js', 'artifact.js', 'prover.js', 'opt.js']) {
      fs.copyFileSync(path.join(__dirname, '..', 'src', m), path.join(distDir, 'runtime', m));
    }
    // AOT 资格:无 sync(spawn 子任务需源码编译)、无用户 trait/impl 方法分发
    let aotErr = null;
    let aotCompileErr = null; // v0.54 审查 B5:字节码编译器的内部错误不再静默回退
    try {
      // v0.43 修复:效果在 entry.sig.effects(entry 本身无 effects 字段)——此前恒 false,
      // spawn 程序误进 AOT,运行期 worker 读 '<artifact>' 源路径 → ENOENT
      const usesSync = checkResult.modules.some(m => [...m.items.values()].some(e => {
        const eff = e.sig?.effects ?? e.effects;
        return eff instanceof Set && eff.has('sync');
      }));
      if (usesSync) throw new Error('程序使用 sync 并发(spawn 子任务由源码编译)');
      // v0.54/C5:with unsafe 是 C 原生限定(tree/VM 以 M4016 拒绝)——AOT 字节码产物
      // 基于 VM,不能兑现指针语义,故显式回退源码模式并说明原因
      const usesUnsafe = checkResult.modules.some(m => [...m.items.values()].some(e => {
        const eff = e.sig?.effects ?? e.effects;
        return eff instanceof Set && eff.has('unsafe');
      }));
      if (usesUnsafe) throw new Error('程序使用 with unsafe 指针操作(C 原生限定,tree/VM 以 M4016 拒绝)');
      // v0.62(ADR-001 §5.2 任务 6):net 并入同一条效果回退检测——serve 的 accept 线程/
      // 请求 worker 需要源码编译,与 v0.43 修 spawn"worker 读 '<artifact>' 源路径 →
      // ENOENT"同款机制;运行时行为不变,net 程序 dist 一律源码模式(http_get 纯客户端
      // 程序也回退,conservative——失去无明文源 AOT)
      const usesNet = checkResult.modules.some(m => [...m.items.values()].some(e => {
        const eff = e.sig?.effects ?? e.effects;
        return eff instanceof Set && eff.has('net');
      }));
      if (usesNet) throw new Error('程序使用 net(serve 的 accept/worker 运行面由源码编译)');
      // v0.69(ADR-005):with eval 是运行时编译执行(内层走解释器管线)——AOT 字节码产物
      // 不能兑现动态编译,显式回退源码模式并说明原因(design §6.10 unsafe 先例同款)。
      // eval 程序的部署形态 = 源码 + Node,诚实声明。
      const usesEval = checkResult.modules.some(m => [...m.items.values()].some(e => {
        const eff = e.sig?.effects ?? e.effects;
        return eff instanceof Set && eff.has('eval');
      }));
      if (usesEval) throw new Error('程序使用 with eval 动态执行(运行时编译,部署形态 = 源码 + Node)');
      // v0.74(ADR-006):with asm 是 C 原生限定(tree/VM 以 M4017 拒绝)——AOT 字节码产物
      // 基于 VM,不能兑现机器语义,显式回退源码模式并说明原因(unsafe/eval 先例同款)。
      // asm 程序的部署形态 = 源码 + Node 或 ming cc,诚实声明。
      const usesAsm = checkResult.modules.some(m => [...m.items.values()].some(e => {
        const eff = e.sig?.effects ?? e.effects;
        return eff instanceof Set && eff.has('asm');
      }));
      if (usesAsm) throw new Error('程序使用 with asm 内联汇编(仅 C 原生后端,部署形态 = 源码 + Node 或 ming cc)');
      // async v1(ADR-029 §6.1):AOT 字节码产物跑在 VM 上,而 artifact.js 剥离 decl 且不序列化
      // fn.async → 产物中的 async 函数无法被识别,M4018 协程上限**失效**(实测 65 帧 async 链 exit 0)。
      // 在 async AOT wire 字段落地前一律回退源码模式:fail-closed 优于静默漏判(unsafe/eval/asm 先例同款)。
      // async 程序的部署形态 = 源码 + Node,诚实声明。
      const usesAsync = checkResult.modules.some(m => [...m.items.values()].some(e => {
        if (e.async === true || e.decl?.async === true) return true;
        const eff = e.sig?.effects ?? e.effects;
        return eff instanceof Set && eff.has('async');
      }));
      if (usesAsync) throw new Error('程序使用 async(async v1 的 AOT wire 字段未落地,M4018 在产物中无法生效;部署形态 = 源码 + Node)');
      const compiled = compile(checkResult);
      const artifact = serializeArtifact(compiled, { baseDir: projectRoot });
      artifact.builtBy = VERSION;
      fs.writeFileSync(path.join(distDir, 'app.bytecode.json'), JSON.stringify(artifact));
    } catch (e) {
      // v0.54 审查 B5:Unsupported/已知形态 → 回退源码模式;CompileError 是编译器缺陷,
      // 用带文件/行的诊断显式失败,避免产出"看起来成功"的坏 dist。
      if (e instanceof CompileError) aotCompileErr = e;
      else aotErr = e.message;
    }
    if (aotCompileErr) return reportCompileError(aotCompileErr, json);
    const launcher = [
      '#!/usr/bin/env node',
      '// Ming 可移植产物(v0.39):Node >= 18,零依赖;用法:node ming-app.mjs [-- args]',
      "import { VMInterp } from './runtime/vm.js';",
      "import { Diagnostic, formatDiag, cacheSourceLines } from './runtime/diag.js';",
      "import * as fs from 'node:fs';",
      "import * as path from 'node:path';",
      "import { fileURLToPath } from 'node:url';",
      '',
      'const here = path.dirname(fileURLToPath(import.meta.url));',
      "const bjson = path.join(here, 'app.bytecode.json');",
      "const mingFile = path.join(here, 'app.ming');",
      // ADR-034:launcher 不生成分配报告、不识别 --mem-report(按既有 argv 透传为程序参数);
      // 仅对 MING_ALLOC_TRACE=1 给具名 stderr 提示,不改变退出码/程序输出。
      "if (process.env.MING_ALLOC_TRACE === '1') process.stderr.write('MING_ALLOC_TRACE 不适用于 ming build 产物:launcher 不生成分配报告\\n');",
      'let vm;',
      'let srcResult = null;',
      'if (fs.existsSync(bjson)) {',
      '  const artifact = JSON.parse(fs.readFileSync(bjson, "utf8"));',
      '  vm = VMInterp.fromArtifact(artifact, {});',
      '} else {',
      "  const { Checker } = await import('./runtime/checker.js');",
      '  const checker = new Checker(mingFile);',
      '  const result = checker.run();',
      "  const errs = result.diags.filter(d => d.severity === 'error');",
      '  if (errs.length) {',
      "    process.stderr.write(errs.map(d => d.code + ': ' + d.message).join('\\n') + '\\n');",
      '    process.exit(1);',
      '  }',
      '  srcResult = result;',
      '  vm = new VMInterp(result, {});',
      '}',
      'try {',
      "  const pargs = process.argv.slice(2);",
      "  if (pargs[0] === '--') pargs.shift();",
      '  const { exitCode } = vm.runMain(pargs);',
      '  process.exit(exitCode);',
      '} catch (e) {',
      "  if (e && typeof e.code === 'string') {",
      '    // v0.56(#29):源码回退模式的 panic 与 ming run 同款诊断(file:line:col + 码 +',
      '    // 源码摘录);AOT 字节码模式的输出保持既有 `CODE: 消息` 逐字不变。',
      '    if (srcResult && e.span) {',
      '      const m = srcResult.modules.find(m => m.file === e.span.file) ?? srcResult.entry;',
      '      if (m) cacheSourceLines(m.file, m.src);',
      "      process.stderr.write(formatDiag(new Diagnostic(e.code, 'error', e.message, e.span), false) + '\\n');",
      '    } else {',
      "      process.stderr.write(e.code + ': ' + e.message + '\\n');",
      '    }',
      '    process.exit(101);',
      '  }',
      '  throw e;',
      '}',
    ].join('\n');
    fs.writeFileSync(path.join(distDir, 'ming-app.mjs'), launcher);
    if (aotErr) {
      fs.copyFileSync(files[0], path.join(distDir, 'app.ming'));
      // v0.51.2:回退时复制全部已加载模块(保留相对路径),否则多模块 dist 不可运行
      const entryAbs = path.resolve(files[0]);
      for (const m of checkResult.modules) {
        const mAbs = path.resolve(m.file);
        if (mAbs === entryAbs) continue;
        const rel = path.relative(path.dirname(entryAbs), mAbs);
        if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
        if (!fs.existsSync(mAbs)) continue;
        const dest = path.join(distDir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(mAbs, dest);
      }
      process.stderr.write(`AOT 不可用:${aotErr};已回退源码模式(产物含明文源)\n`);
      // --json:人读行改走 stderr,stdout 只留 JSON(可被 JSON.parse 直接消费)
      (json ? process.stderr : process.stdout).write('产物:dist/(app.ming 源码模式 + runtime + ming-app.mjs)\n');
    } else {
      if (flags.has('with-source')) {
        fs.copyFileSync(files[0], path.join(distDir, 'app.ming'));
        (json ? process.stderr : process.stdout).write('产物:dist/(app.bytecode.json 字节码 + runtime + ming-app.mjs;--with-source 附源码)\n');
      } else {
        (json ? process.stderr : process.stdout).write('产物:dist/(app.bytecode.json 字节码,无明文源 + runtime + ming-app.mjs;用法:node dist/ming-app.mjs)\n');
      }
    }
    // v0.49:写构建缓存(键 + 每模块接口哈希)并报告接口变更(ABI 防火墙可观测)
    // v0.53:distHash 提取为 distHashOut(--json 的 dist_hash 复用同一值)
    distHashOut = hashTree(distDir);
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify({
      key: buildKey, builtAt: new Date().toISOString(), compilerVersion: VERSION, distHash: distHashOut, modules: moduleHashes,
    }, null, 1));
    if (prevCache && Array.isArray(prevCache.modules)) {
      const prevByFile = new Map(prevCache.modules.map(x => [x.file, x.interfaceHash]));
      const unchanged = moduleHashes.filter(x => prevByFile.get(x.file) === x.interfaceHash);
      const changed = moduleHashes.filter(x => prevByFile.get(x.file) !== x.interfaceHash);
      if (!json) {
        process.stdout.write(`接口哈希:未变 ${unchanged.length} 个${changed.length ? ',变更 ' + changed.map(x => x.file).join(', ') : ''}\n`);
      }
    }
  }
  // v0.53 --json:块尾打印(既有字段与 HEAD 逐字一致;新增字段全部 additive)
  if (json) {
    process.stdout.write(JSON.stringify({
      ok, project: proj.project.name, version: proj.project.version,
      entry: proj.project.entry, ms: msElapsed,
      diagnostics: diagJson(sorted),
      build_key: buildKey, compiler_hash: compilerHash, cache_hit: false, source_count: sources.length,
      dist_hash: distHashOut, interface_hashes: moduleHashes,
    }, null, 2) + '\n');
  }
  return ok ? 0 : 1;
}

// ---------- cc:C 后端 C1(eligible 数值函数 → C + GCC/Clang -O2)----------
// 探测顺序:MING_CC 环境变量 → PATH(gcc/clang/cc)→ 已知便携位置(w64devkit 等)
function detectCCompiler(json, spawnSync) {
  const candidates = [];
  if (process.env.MING_CC) candidates.push(process.env.MING_CC);
  candidates.push('gcc', 'clang', 'cc');
  for (const p of ['C:/w64devkit/bin/gcc.exe', 'C:/mingw64/bin/gcc.exe', 'C:/msys64/mingw64/bin/gcc.exe', 'C:/TDM-GCC-64/bin/gcc.exe']) {
    if (fs.existsSync(p)) candidates.push(p);
  }
  for (const c of candidates) {
    try {
      const r = spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 15000 });
      if (r.status === 0) return c;
    } catch { /* ENOENT 等:试下一个 */ }
  }
  return null;
}

async function cmdCC(file, flags, opts, programArgs) {
  await loadCompileCore();
  const spawnSync = await lazySpawnSync();
  const json = flags.has('json');
  // C3 审查 MINOR:单横线 -target 会被 parseArgs 当布尔旗标 → 显式拒绝,不静默回落本机编译。
  if (flags.has('target') && opts.target === undefined) {
    return fail('--target 需要一个值(请使用 --target <triple> 双横线形式;单横线 -target 不被支持)', json);
  }
  if (!file) return fail('cc 需要一个 .ming 文件', json);
  const c = await loadAndCheck(file, { json, silent: true });
  if (!c.ok) {
    if (json) process.stdout.write(JSON.stringify({ ok: false, exit_code: 1, diagnostics: diagJson(c.diags) }, null, 2) + '\n');
    return 1;
  }
  const result = c.result;
  let emitted;
  try {
    const compiled = compile(result);
    // v0.54/C5:cc 路径显式开启 C 专用 unsafe 资格扩展(效果 ⊆ {ffi, unsafe};wasm 不传)
    // v0.74/C6(ADR-006):asm 同款——内联汇编仅由 ming cc 真实执行(效果 ⊆ {ffi, unsafe, asm})
    const { emitC } = await lazyCbackend();
    emitted = emitC(result, compiled, { unsafe: true, asm: true });
  } catch (e) {
    if (e instanceof Unsupported) {
      return fail('C1 不支持该程序形态:' + e.message, json);
    }
    if (e instanceof CompileError) return reportCompileError(e, json); // v0.54 审查 B5
    throw e;
  }
  const outDir = opts['out'] ?? 'ming-cc-out';
  const base = path.basename(file).replace(/\.ming$/i, '');
  const cFile = path.join(outDir, base + '.c');
  // C3(plan §26.3):--target <triple> 交叉编译目标;无 --target 保持既有本机行为。
  // --emit-c 只发射 C 源、不调用编译器 → 忽略 --target(不要求交叉工具链)。
  const target = opts['target'];
  let crosstarget = null;
  if (target !== undefined) crosstarget = await import('../src/crosstarget.js');
  const exeSuffix = target !== undefined && crosstarget
    ? crosstarget.targetExeSuffix(target)
    : (process.platform === 'win32' ? '.exe' : '');
  const exeFile = path.join(outDir, base + exeSuffix);
  if (flags.has('emit-c')) {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(cFile, emitted.code, 'utf8');
    if (json) process.stdout.write(JSON.stringify({ ok: true, c_file: cFile, eligible: emitted.eligible.size }, null, 2) + '\n');
    else process.stdout.write(`已发射 C 源:${cFile}(eligible ${emitted.eligible.size} 个函数;--emit-c 不编译)\n`);
    return 0;
  }
  // 先解析工具链:未知目标/无可用工具链 → 具名错误 exit 1,不创建输出目录/不写 .c/不产半成品 exe。
  let ccPath;
  let resolved = null;
  if (target !== undefined) {
    resolved = crosstarget.resolveCrossCC(target, {});
    if (!resolved.ok) return fail(resolved.error, json);
    ccPath = resolved.cc;
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(cFile, emitted.code, 'utf8');
  } else {
    // 无 --target:保持既有本机路径顺序(cFile 先落盘,再探测编译器)。
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(cFile, emitted.code, 'utf8');
    ccPath = detectCCompiler(json, spawnSync);
    if (!ccPath) return fail('未找到 C 编译器(需要 gcc 或 clang;可设 MING_CC 指向编译器路径)', json);
  }
  // v0.42:--static 静态链接(部署形态;工具链不支持时 gcc 报错透传)
  // v1.12.0(联调批,CI 红转真因):补 '-lm'——ming_float_str 调 floor(libm;v0.41 起),
  // Linux gcc 不自动链 libm,float-printing 程序 ming cc 曾链接失败(-O2 死码消除掩盖
  // 非 float 程序);mingw-w64 libm.a 为 stub 加旗标无害,macos clang 同接受。
  // v1.14.0(ADR-025 联调批,RED FLAG-2 收口):win32 条件追加 '-lws2_32'——net 程序的
  // ming_net_get 用 winsock2(WSAStartup/socket);仅 net 程序有未解析符号,旗标对非 net
  // 程序无害(linker 只拉被引用的导入库);POSIX 无此旗标。
  // C3:目标平台决定链接旗标(compilerArgs 按 target os 判定;无 --target 走既有本机口径)。
  const ccArgs = target !== undefined
    ? crosstarget.compilerArgs(target, resolved, { cfile: cFile, out: exeFile, staticLink: flags.has('static') })
    : ['-O2', ...(flags.has('static') ? ['-static'] : []), cFile, '-o', exeFile, '-lm', ...(process.platform === 'win32' ? ['-lws2_32'] : [])];
  const build = spawnSync(ccPath, ccArgs, { encoding: 'utf8', timeout: 120000 });
  if (build.status !== 0) {
    process.stderr.write((build.stderr || build.stdout || 'C 编译失败') + '\n');
    return 1;
  }
  // C3 审查 MINOR:编译器退出 0 但产物不存在(交叉工具链/包装器异常)→ 具名失败,不谎报成功。
  if (!fs.existsSync(exeFile)) {
    return fail(`C 编译声称成功但未生成产物:${exeFile}(交叉编译器或包装器异常?)`, json);
  }
  if (flags.has('no-run')) {
    // v0.41:只构建不运行 —— cc 的运行退出码 = 程序退出码(panic → 101),差分工具据此分离构建与运行
    if (json) {
      const out = { ok: true, c_file: cFile, exe: exeFile, eligible: emitted.eligible.size };
      if (target !== undefined) { out.target = target; out.cc = ccPath; out.kind = resolved.kind; }
      process.stdout.write(JSON.stringify(out, null, 2) + '\n');
    }
    else process.stdout.write(`已构建:${exeFile}(--no-run 不运行)\n`);
    return 0;
  }
  const run = spawnSync(exeFile, programArgs, { stdio: 'inherit', timeout: 600000 });
  // C3 审查 MINOR:产物无法在宿主执行(如交叉编出其它平台二进制)时不再静默 exit 1。
  if (run.error) {
    process.stderr.write(`无法运行产物 ${exeFile}:${run.error.message ?? run.error}(交叉目标产物无法在宿主直接运行;请用 --no-run 仅构建)\n`);
    return 1;
  }
  return run.status ?? 1;
}

// ---------- perf(C1 性能/内存预算,plan.md §26.1)----------
// 测量本体在 src/perf.js(纯函数 + 可注入 runner);这里只做旗标纪律/基线读写/输出接线。
// 门禁口径:--gate 对比基线 limits(quick 只核对 startup/check_50k/peak_rss 三项;full 追加
// run_hello/startup_overhead 若基线给出阈值);breach → stdout 仍完整输出(JSON 合法)+ stderr
// 逐条具名 FAIL + exit 1。缺指标(如 peak_rss 解析失败 → null)记 skipped,不崩不误报。
async function cmdPerf(rest, flags, opts) {
  const json = flags.has('json');
  const perf = await import('../src/perf.js');
  const ALLOWED = new Set(['json', 'quick', 'gate', 'write-baseline', 'baseline', 'count', 'limit-startup-ms', 'limit-check-ms', 'limit-rss-mb']);
  const unknownFlags = [...flags].filter(f => !ALLOWED.has(f));
  if (unknownFlags.length) {
    return fail(`perf 不识别旗标:${unknownFlags.map(f => '--' + f).join(' ')}(可用:--json --quick --gate --write-baseline [path] --baseline <path> --count N --limit-startup-ms N --limit-check-ms N --limit-rss-mb N)`, json);
  }
  const quick = flags.has('quick');
  const writeBaseline = flags.has('write-baseline');
  let baselineOutPath = null;
  let baselineOutIsDefault = false;
  if (writeBaseline) {
    if (opts['write-baseline'] !== undefined) {
      if (rest.length) return fail(`perf --write-baseline 已带路径,不再接受位置参数(收到 ${rest.length} 个)`, json);
      baselineOutPath = String(opts['write-baseline']);
    } else if (rest.length === 1) {
      baselineOutPath = rest[0];
    } else if (rest.length > 1) {
      return fail(`perf --write-baseline 最多接受一个路径参数(收到 ${rest.length} 个)`, json);
    } else {
      baselineOutPath = path.join(__dirname, '..', 'tests', 'perf.baseline.json');
      baselineOutIsDefault = true;
    }
  } else if (rest.length) {
    return fail(`perf 不接受位置参数(收到:${rest.join(' ')})`, json);
  }
  let count;
  // C1 审查 MINOR:quick 单次取样不得覆盖仓库默认基线(显式临时路径允许,stderr 提示)。
  if (quick && writeBaseline && baselineOutIsDefault) {
    return fail('perf --quick 不能覆盖仓库默认基线(tests/perf.baseline.json;单次取样噪声大);用完整模式或 --write-baseline <路径> 写到临时文件', json);
  }
  if (opts.count !== undefined) {
    const n = Number(opts.count);
    if (!Number.isInteger(n) || n < 1 || n > 50) return fail(`--count 需要 1..50 的整数(得到 "${opts.count}")`, json);
    count = n;
  }
  const overrides = {};
  for (const [optName, metric] of [['limit-startup-ms', 'startup_ms'], ['limit-check-ms', 'check_50k_ms'], ['limit-rss-mb', 'peak_rss_mb']]) {
    if (opts[optName] !== undefined) {
      const v = Number(opts[optName]);
      if (!Number.isFinite(v) || v < 0) return fail(`--${optName} 需要非负数字(得到 "${opts[optName]}")`, json);
      overrides[metric] = v;
    }
  }
  const ROOT = path.join(__dirname, '..');
  const mingPath = path.join(__dirname, 'ming.js');
  let metrics;
  try {
    metrics = await perf.measurePerf({ mingPath, cwd: ROOT, quick, count });
  } catch (e) {
    return fail(`perf 测量失败:${e?.message ?? e}`, json);
  }
  const report = { date: perf.perfDate(), node: process.version, ming: VERSION, quick, metrics, limits: {}, gate: null };
  let limits = { ...overrides };
  if (writeBaseline) {
    limits = { ...perf.computeLimits(metrics), ...overrides };
  } else if (flags.has('baseline') || flags.has('gate')) {
    const hasExplicitBaseline = opts.baseline !== undefined;
    const bp = hasExplicitBaseline ? opts.baseline : path.join(ROOT, 'tests', 'perf.baseline.json');
    const b = perf.loadBaseline(bp);
    if (b) {
      limits = { ...b.limits, ...overrides };
    } else {
      const allCoreOverridden = ['startup_ms', 'check_50k_ms', 'peak_rss_mb'].every(k => k in overrides);
      if (hasExplicitBaseline || !allCoreOverridden) {
        return fail(`perf: 无法读取基线 "${bp}"(${hasExplicitBaseline ? '--baseline 指定路径不存在或格式无效' : '不存在或格式无效;先运行 ming perf --write-baseline 或用 --limit-* 覆盖全部三项'})`, json);
      }
    }
  }
  report.limits = limits;
  if (flags.has('gate')) report.gate = perf.evaluatePerf(metrics, limits, { quick });
  if (writeBaseline) {
    try {
      perf.saveBaseline(baselineOutPath, report);
    } catch (e) {
      return fail(`perf: 无法写入基线 "${baselineOutPath}": ${e.message}`, json);
    }
  }
  if (json) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    if (writeBaseline) process.stderr.write(`基线已写入 ${baselineOutPath}${quick ? '(quick 单次取样;发布基线建议 full 模式)' : ''}\n`);
  } else {
    process.stdout.write(perf.formatPerfText(report));
    if (writeBaseline) {
      process.stdout.write(`基线已写入 ${baselineOutPath}${quick ? '(quick 单次取样;发布基线建议 full 模式)' : ''}\n`);
    }
  }
  if (report.gate && !report.gate.ok) {
    for (const b of report.gate.breaches) {
      process.stderr.write(`FAIL ${b.metric}: ${b.value} > ${b.limit} (ratio ${b.ratio ?? 'N/A'})\n`);
    }
    return 1;
  }
  return 0;
}

// ---------- doctor(Wave 1 A4,plan §23.5)----------
// 环境自检:Node 版本(按 package.json engines,最低 >=18)、Ming 版本与 package.json 一致、
// 核心模块可加载、WebAssembly 可用、C 编译器探测(找不到只告警)、tests/docs_check.mjs、
// 当前目录 ming.toml(有则解析显示,无则告警说明)。状态:ok(✓)/warn(⚠)/fail(✗)。
// 任一 fail → exit 1,否则 exit 0。--json 输出纯 JSON(stdout)。
async function cmdDoctor(rest, flags) {
  const json = flags.has('json');
  // 审查修复:doctor 只接受 --json;未知旗标/位置参数/--host(--host 由 main 的
  // HOST_IRRELEVANT_CMDS 具名拒绝)不再静默忽略。
  const unknownFlags = [...flags].filter(f => f !== 'json');
  if (rest.length) return fail(`doctor 不接受位置参数(收到 ${rest.join(' ')});doctor 只支持 --json`, json);
  if (unknownFlags.length) return fail(`doctor 不识别旗标:${unknownFlags.map(f => '--' + f).join(' ')}(doctor 只支持 --json)`, json);
  const ROOT = path.join(__dirname, '..');
  const checks = [];
  const add = (id, label, status, detail) => checks.push({ id, label, status, detail });

  let pkg = null;
  try { pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')); } catch { pkg = null; }

  // 1) Node 版本(package.json engines.node 的最低主版本;缺省 >=18)
  const needRaw = pkg?.engines?.node ?? '>=18';
  const needMatch = String(needRaw).match(/(\d+)/);
  const minMajor = needMatch ? Number(needMatch[1]) : 18;
  const nodeMajor = Number(String(process.versions.node).split('.')[0]);
  add('node', 'node', nodeMajor >= minMajor ? 'ok' : 'fail', `v${process.versions.node}(要求 ${needRaw})`);

  // 2) Ming 版本(与 package.json 比对;不一致只告警)
  if (pkg && typeof pkg.version === 'string') {
    const same = pkg.version === VERSION;
    add('ming', 'ming', same ? 'ok' : 'warn', `v${VERSION}(${same ? '与 package.json 一致' : `package.json 为 v${pkg.version},不一致`})`);
  } else {
    add('ming', 'ming', 'warn', `v${VERSION}(未读到 package.json,无法比对)`);
  }

  // 3) 核心模块加载(loadCore)
  try {
    await loadCore();
    add('core', 'core', 'ok', '核心模块加载成功');
  } catch (e) {
    add('core', 'core', 'fail', `核心模块加载失败:${e?.message ?? e}`);
  }

  // 4) WebAssembly 可用性(存在且能编译/校验最小空模块)
  try {
    const ok = typeof WebAssembly === 'object' && WebAssembly !== null && typeof WebAssembly.Module === 'function'
      && new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])) instanceof WebAssembly.Module;
    add('wasm', 'wasm', ok ? 'ok' : 'fail', ok ? 'WebAssembly 可用(空模块校验通过)' : 'WebAssembly 不可用');
  } catch (e) {
    add('wasm', 'wasm', 'fail', `WebAssembly 不可用:${e?.message ?? e}`);
  }

  // 5) C 编译器探测(复用 cc 的探测逻辑;找不到只告警,不算失败)
  try {
    const spawnSync = await lazySpawnSync();
    const cc = detectCCompiler(json, spawnSync);
    add('cc', 'cc', cc ? 'ok' : 'warn', cc ? `C 编译器:${cc}` : '未找到 C 编译器(gcc/clang;仅 ming cc 需要,可设 MING_CC)');
  } catch (e) {
    add('cc', 'cc', 'warn', `C 编译器探测失败:${e?.message ?? e}`);
  }

  // 6) docs_check(tests/docs_check.mjs 存在时运行,只显示末行结果)
  const docsCheck = path.join(ROOT, 'tests', 'docs_check.mjs');
  if (fs.existsSync(docsCheck)) {
    try {
      const spawnSync = await lazySpawnSync();
      const r = spawnSync(process.execPath, [docsCheck], {
        encoding: 'utf8', cwd: ROOT, timeout: 30000, maxBuffer: 16 * 1024 * 1024,
      });
      const out = ((r.stdout ?? '') + (r.stderr ?? '')).trim();
      const last = out.split(/\r?\n/).filter(Boolean).slice(-1)[0] ?? '';
      if (r.status === 0) {
        add('docs_check', 'docs_check', 'ok', last || '通过');
      } else {
        // 审查修复:status === null(超时/ENOBUFS/signal 被杀)时补 r.error 具名,不只显示 "exit null"。
        const errCode = r.error?.code ?? r.signal ?? null;
        const errMsg = r.error?.message ?? null;
        const suffix = [errCode, errMsg].filter(Boolean).join(': ');
        add('docs_check', 'docs_check', 'fail', `exit ${r.status}${suffix ? ` (${suffix})` : ''}${last ? ':' + last : ''}`);
      }
    } catch (e) {
      add('docs_check', 'docs_check', 'fail', `无法运行:${e?.message ?? e}`);
    }
  } else {
    add('docs_check', 'docs_check', 'warn', 'tests/docs_check.mjs 不存在(跳过)');
  }

  // 7) 当前目录 ming.toml(有则解析显示;无则告警说明)
  const manifestPath = path.join(process.cwd(), 'ming.toml');
  if (fs.existsSync(manifestPath)) {
    try {
      const man = await lazyManifest();
      const parsed = man.parseManifest(fs.readFileSync(manifestPath, 'utf8'), manifestPath);
      if (parsed.diags.length) {
        const d0 = parsed.diags[0];
        add('manifest', 'manifest', 'fail', `ming.toml 解析错误 ${parsed.diags.length} 处(第 ${d0.span?.line ?? '?'} 行:${d0.message})`);
      } else {
        add('manifest', 'manifest', 'ok', `ming.toml:${parsed.project.name} v${parsed.project.version} entry=${parsed.project.entry}`);
      }
    } catch (e) {
      add('manifest', 'manifest', 'fail', `ming.toml 读取失败:${e?.message ?? e}`);
    }
  } else {
    add('manifest', 'manifest', 'warn', '当前目录无 ming.toml(非项目目录,将按单文件模式运行)');
  }

  const cnt = (s) => checks.filter(c => c.status === s).length;
  const okAll = cnt('fail') === 0;
  if (json) {
    process.stdout.write(JSON.stringify({
      ok: okAll,
      version: VERSION,
      node: process.version,
      platform: `${process.platform}-${process.arch}`,
      checks: checks.map(c => ({ id: c.id, status: c.status, detail: c.detail })),
      summary: { ok: cnt('ok'), warn: cnt('warn'), fail: cnt('fail') },
    }, null, 2) + '\n');
  } else {
    process.stdout.write(`Ming doctor — Ming v${VERSION} · Node ${process.version} · ${process.platform}-${process.arch}\n`);
    const w = Math.max(...checks.map(c => c.label.length), 4);
    for (const c of checks) {
      const mark = c.status === 'ok' ? '✓' : c.status === 'warn' ? '⚠' : '✗';
      process.stdout.write(`${mark} ${c.label.padEnd(w)}  ${c.detail}\n`);
    }
    process.stdout.write(`结果:${cnt('ok')} ✓,${cnt('warn')} ⚠,${cnt('fail')} ✗\n`);
  }
  return okAll ? 0 : 1;
}

// ---------- api(std API 查询,plan §23 Wave 1 A5)----------
// std 表/元数据经 src/stdmeta.js 取(STD_MODULES 由 src/stdmeta.js 定义;src/checker.js 重导出同一对象引用);
// 签名/效果 = STD_MODULES,panics/cost = STD_META。
function editDistance(a, b) {
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

function nearestName(name, names) {
  let best = null, bd = Infinity;
  for (const n of names) {
    const d = editDistance(name.toLowerCase(), n.toLowerCase());
    if (d < bd) { bd = d; best = n; }
  }
  if (best === null) return null;
  return bd <= Math.max(2, Math.floor(name.length / 2)) ? best : null;
}

function formatApiFunction(it, prefix = '  ') {
  const eff = it.effects.length ? `  [effect: ${it.effects.join(', ')}]` : '';
  let out = `${prefix}${it.signature}${eff}\n`;
  if (it.min !== undefined && it.max !== undefined && it.min !== it.max) {
    out += `${prefix}(可选参数:${it.min}–${it.max} 个)\n`;
  }
  out += `${prefix}panics: ${it.panics}\n`;
  out += `${prefix}cost:   ${it.cost}\n`;
  return out;
}

async function cmdApi(rest, flags) {
  const json = flags.has('json');
  const unknownFlags = [...flags].filter(f => f !== 'json');
  if (unknownFlags.length) return fail(`api 不识别旗标:${unknownFlags.map(f => '--' + f).join(' ')}(api 只支持 --json)`, json);
  if (rest.length > 2) return fail(`api 最多接受两个位置参数:模块名 [函数名](收到 ${rest.length} 个:${rest.join(' ')})`, json);
  const stdmeta = await lazyStdmeta();
  const { STD_MODULES } = stdmeta;
  const mods = Object.keys(STD_MODULES);

  if (rest.length === 0) {
    const list = mods.map((m) => ({
      name: m,
      module: 'std.' + m,
      functions: STD_MODULES[m].fns.length,
      summary: stdmeta.STD_MODULE_DESC[m] ?? '',
    }));
    if (json) {
      __writeFd(1, JSON.stringify({ ok: true, modules: list }, null, 2) + '\n');
      return 0;
    }
    const total = list.reduce((a, m) => a + m.functions, 0);
    process.stdout.write(`std 模块(${mods.length} 个,共 ${total} 个函数)\n`);
    const w = Math.max(...mods.map((m) => m.length));
    for (const m of list) {
      process.stdout.write(`  std.${m.name.padEnd(w)}  ${String(m.functions).padStart(3)} 个函数  ${m.summary}\n`);
    }
    process.stdout.write('用法:ming api <模块> [函数名] [--json]   (模块名接受 std.net 或 net)\n');
    return 0;
  }

  const rawMod = rest[0];
  const mod = rawMod.startsWith('std.') ? rawMod.slice(4) : rawMod;
  if (!Object.prototype.hasOwnProperty.call(STD_MODULES, mod)) {
    const nearMod = nearestName(mod, mods);
    const tail = nearMod ? `;最接近:${nearMod}` : '';
    return fail(`未知标准库模块 "${rawMod}"(可用:${mods.join(', ')}${tail})`, json);
  }
  const fns = STD_MODULES[mod].fns;
  const build = (f) => {
    const meta = stdmeta.STD_META[mod]?.[f.name] ?? { panics: '(未登记)', cost: '(未登记)' };
    const item = {
      name: f.name,
      signature: stdmeta.renderSignature(mod, f),
      effects: stdmeta.effectsOf(f),
      panics: meta.panics,
      cost: meta.cost,
    };
    if (f.min !== undefined) item.min = f.min;
    if (f.max !== undefined) item.max = f.max;
    return item;
  };

  if (rest.length === 1) {
    const items = fns.map(build);
    if (json) {
      __writeFd(1, JSON.stringify({ ok: true, module: 'std.' + mod, functions: items }, null, 2) + '\n');
      return 0;
    }
    process.stdout.write(`std.${mod} (${fns.length} 个函数) — ${stdmeta.STD_MODULE_DESC[mod] ?? ''}\n`);
    for (const it of items) process.stdout.write(formatApiFunction(it, '  '));
    return 0;
  }

  const fnName = rest[1];
  const f = fns.find((x) => x.name === fnName);
  if (!f) {
    const near = nearestName(fnName, fns.map((x) => x.name));
    const tail = near ? `;最接近:${near}` : '';
    return fail(`未知函数 std.${mod}.${fnName}(可用:${fns.map((x) => x.name).join(', ')}${tail})`, json);
  }
  const it = build(f);
  if (json) {
    __writeFd(1, JSON.stringify({ ok: true, module: 'std.' + mod, functions: [it] }, null, 2) + '\n');
    return 0;
  }
  process.stdout.write(`std.${mod}.${fnName}\n`);
  process.stdout.write(formatApiFunction(it, '  '));
  return 0;
}

// ---------- explain / effects(调用点可见性,plan §24 Wave 2 B1)----------
// 静态分析本体在 src/explain.js;这里只做参数/位置格式/文件读取/输出接线。
// <file>:<line>[:<col>] 从右解析,兼容 Windows 盘符与路径中的冒号。
function parseExplainLocation(spec) {
  let m = /^(.*):(\d+):(\d+)$/.exec(spec);
  let file, lineText, colText = null;
  if (m) {
    file = m[1]; lineText = m[2]; colText = m[3];
  } else {
    m = /^(.*):(\d+)$/.exec(spec);
    if (!m) return { error: `explain 位置格式错误:需要 <file>:<line>[:<col>](行/列 1 基),得到 "${spec}"` };
    file = m[1]; lineText = m[2];
  }
  if (!file) return { error: `explain 位置格式错误:缺少文件路径(得到 "${spec}")` };
  const line = Number(lineText);
  if (!/^\d+$/.test(lineText) || line < 1) {
    return { error: `explain 位置格式错误:行号必须是正整数(1 基),得到 "${lineText}"` };
  }
  let col = null;
  if (colText !== null) {
    col = Number(colText);
    if (!/^\d+$/.test(colText) || col < 1) {
      return { error: `explain 位置格式错误:列号必须是正整数(1 基),得到 "${colText}"` };
    }
  }
  return { file, line, col };
}

async function cmdExplain(rest, flags) {
  const json = flags.has('json');
  const unknownFlags = [...flags].filter(f => f !== 'json');
  if (unknownFlags.length) return fail(`explain 不识别旗标:${unknownFlags.map(f => '--' + f).join(' ')}(explain 只支持 --json)`, json);
  if (rest.length === 0) return fail('explain 需要位置参数 <file>:<line>[:<col>](行/列 1 基)', json);
  if (rest.length > 1) return fail(`explain 只接受一个位置参数 <file>:<line>[:<col>](收到 ${rest.length} 个:${rest.join(' ')})`, json);
  const loc = parseExplainLocation(rest[0]);
  if (loc.error) return fail(loc.error, json);
  let src;
  try {
    src = fs.readFileSync(loc.file, 'utf8');
  } catch (e) {
    return fail(e?.code === 'ENOENT' ? `文件不存在: ${loc.file}` : `无法读取文件 "${loc.file}": ${e?.message ?? e}`, json);
  }
  const explain = await lazyExplain();
  const r = explain.explainAt(loc.file, src, loc.line, loc.col);
  if (!r.ok) return fail(r.error, json);
  if (!r.found) {
    const at = loc.col === null ? `${loc.file}:${loc.line}` : `${loc.file}:${loc.line}:${loc.col}`;
    return fail(`该位置没有函数调用: ${at}`, json);
  }
  if (json) {
    process.stdout.write(JSON.stringify(r, null, 2) + '\n');
    return 0;
  }
  const at = explain.locateCallAt(loc.file, src, loc.line, loc.col);
  const hl = at.ok && at.found ? at.line : loc.line;
  const hc = at.ok && at.found ? at.col : (loc.col ?? 1);
  process.stdout.write(`${loc.file}:${hl}:${hc}  ${r.kind} ${r.callee}\n`);
  process.stdout.write(`  signature: ${r.signature ?? '(无静态元数据)'}\n`);
  process.stdout.write(`  effects:   ${r.effects.length ? r.effects.join(', ') : '无'}\n`);
  process.stdout.write(`  panics:    ${r.panics ?? '(无静态元数据)'}\n`);
  process.stdout.write(`  cost:      ${r.cost ?? '(无静态元数据)'}\n`);
  if (r.note) process.stdout.write(`  note:      ${r.note}\n`);
  return 0;
}

async function cmdEffects(rest, flags) {
  const json = flags.has('json');
  const unknownFlags = [...flags].filter(f => f !== 'json');
  if (unknownFlags.length) return fail(`effects 不识别旗标:${unknownFlags.map(f => '--' + f).join(' ')}(effects 只支持 --json)`, json);
  if (rest.length === 0) return fail('effects 需要一个 <file.ming>', json);
  if (rest.length > 1) return fail(`effects 只接受一个 <file.ming>(收到 ${rest.length} 个:${rest.join(' ')})`, json);
  const file = rest[0];
  let src;
  try {
    src = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return fail(e?.code === 'ENOENT' ? `文件不存在: ${file}` : `无法读取文件 "${file}": ${e?.message ?? e}`, json);
  }
  const explain = await lazyExplain();
  const r = explain.effectsOfFile(file, src);
  if (!r.ok) return fail(r.error, json);
  if (json) {
    process.stdout.write(JSON.stringify({ ok: true, file, functions: r.functions }, null, 2) + '\n');
    return 0;
  }
  if (!r.functions.length) {
    process.stdout.write('(没有顶层 fn)\n');
    return 0;
  }
  process.stdout.write(`${file} — ${r.functions.length} 个顶层函数\n`);
  for (const f of r.functions) {
    process.stdout.write(`  ${f.line}  ${f.signature}  effects: ${f.effects.length ? f.effects.join(', ') : '无'}\n`);
  }
  return 0;
}

// ---------- main / callable CLI runner ----------
// A3b:export async function runCli(argv, hooks = {}) 把原 main() 包装为可调用入口(argv 数组,
// 不再隐式读取 process.argv);CLI 入口 main() 仍传 process.argv.slice(2)。
// CompileError 统一在 runCli 内渲染,worker 与 CLI 输出/退出码逐字节一致;其他异常原样抛出。
export async function runCli(argv, hooks = {}) {
  const prevHooks = __cliHooks;
  __cliHooks = hooks && typeof hooks === 'object' ? hooks : null;
  const args = Array.isArray(argv) ? argv : [];
  try {
    try {
      return await mainWithArgs(args);
    } catch (e) {
      if (CompileError && e instanceof CompileError) {
        return reportCompileError(e, args.includes('--json'));
      }
      throw e;
    }
  } finally {
    __cliHooks = prevHooks;
  }
}

async function main() {
  return runCli(process.argv.slice(2));
}

async function mainWithArgs(argv) {
  const cmd = argv[0];
  const { flags, opts, rest, dashRest, errors } = parseArgs(argv.slice(1));
  if (errors.length) {
    for (const e of errors) process.stderr.write(e + String.fromCharCode(10));
    return 1;
  }
  // plan §28.3:统一判定「调用带 --verdict/--verdict-out」——包含无命令形态
  // `ming --verdict` / `ming --verdict-out x`(此时 argv[0] 就是旗标,parseArgs 看不到它)。
  // verdictActive 下所有前置 fail 走 stderr 具名(不把 check --json 的 {ok:false,error} 写 stdout)。
  const cmdVerdictFlag = cmd === '--verdict' || cmd === '--verdict-out'
    || (typeof cmd === 'string' && cmd.startsWith('--verdict-out='));
  const verdictActive = flags.has('verdict') || opts['verdict-out'] !== undefined || cmdVerdictFlag;
  // plan §30.1:统一判定「调用带 --contract-coverage」——含无命令形态 `ming --contract-coverage`
  // (argv[0] 即旗标,parseArgs 看不到);非 check 命令具名 stderr exit 1(镜像 verdict 守卫)。
  const cmdCoverageFlag = cmd === '--contract-coverage';
  const contractCoverageActive = flags.has('contract-coverage') || cmdCoverageFlag;

  // ADR-034 §5.1:--mem-report 正允许表拒绝守卫(必须在 help/version 早退之前判定,
  // 否则 `ming version --mem-report` 会静默吞旗标)。接受:run(有无文件参数均可,
  // 项目模式交给 projectEntry)与 tools <工具>(未知工具交既有错误;列表模式拒绝)。
  if (flags.has('mem-report')) {
    const allowed = cmd === 'run'
      || (cmd === 'tools' && rest.length > 0 && rest[0] !== 'list' && !flags.has('list'));
    if (!allowed) {
      return fail(`--mem-report 只用于执行程序:ming run <file> 或 ming tools <tool>(${cmd} 不执行程序,请去掉该旗标)`, flags.has('json') && !verdictActive && !contractCoverageActive);
    }
  }

  // plan §25 Wave 2 B5:--watch 只服务 check(与 --json 互斥;其他命令具名拒绝,不静默忽略)。
  // `ming --watch`(无命令)也在此具名拒绝(而非落入未知命令 usage)。
  if (flags.has('watch') || cmd === '--watch') {
    if (cmd !== 'check') {
      const where = cmd === '--watch' ? '缺少 check 命令(用法:ming check <inputs...> --watch)' : `${cmd} 不支持 --watch`;
      return fail(`--watch 只用于 ming check(开发期文件监听);${where}`, flags.has('json') && !verdictActive && !contractCoverageActive);
    }
    // plan §30.1:--contract-coverage 与 --watch 互斥(先于 --watch × --verdict/--json 仲裁)。
    if (contractCoverageActive) {
      return fail('--contract-coverage 与 --watch 互斥(契约覆盖率是单次检查的静态指标,--watch 是持续监听模式;先去掉其中一方)', false);
    }
    // --watch × --verdict/--verdict-out 互斥优先于 --watch × --json(具名 stderr,stdout 不写 JSON)。
    if (verdictActive) {
      const vf = [];
      if (flags.has('verdict')) vf.push('--verdict');
      if (opts['verdict-out'] !== undefined) vf.push('--verdict-out');
      if (!vf.length) vf.push('--verdict');
      return fail(`${vf.join(' / ')} 与 --watch 互斥(--watch 是持续监听模式,裁决工件是单次检查快照;先去掉其中一方)`, false);
    }
    if (flags.has('json')) {
      return fail('--watch 与 --json 互斥(--watch 是持续输出的人读监听模式;先去掉其中一个)', true);
    }
  }
  // plan §28.3:--verdict / --verdict-out 只服务 ming check(裁决工件描述一次静态检查);
  // 其他命令/无命令具名拒绝 exit 1,不静默忽略(与 --watch/--mem-report 的正允许表同口径)。
  if (verdictActive && cmd !== 'check') {
    const which = cmdVerdictFlag
      ? (cmd === '--verdict' ? '--verdict' : '--verdict-out')
      : (flags.has('verdict') ? '--verdict' : '--verdict-out');
    const where = cmd && !cmdVerdictFlag ? `${cmd} 不支持 ${which}` : `缺少 check 命令(用法:ming check <inputs...> ${which})`;
    return fail(`${which} 只用于 ming check(统一裁决/假设工件);${where}`, false);
  }
  // plan §30.1:--contract-coverage 只服务 ming check(契约覆盖率是 check 的纯观测指标);
  // 其他命令/无命令具名拒绝 exit 1,不静默忽略(与 --verdict/--watch 的正允许表同口径)。
  if (contractCoverageActive && cmd !== 'check') {
    const where = cmd && !cmdCoverageFlag
      ? `${cmd} 不支持 --contract-coverage`
      : '缺少 check 命令(用法:ming check <inputs...> --contract-coverage)';
    return fail(`--contract-coverage 只用于 ming check(契约覆盖率统计);${where}`, false);
  }

  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
    process.stdout.write(usage + '\n');
    return cmd ? 0 : 1;
  }
  if (cmd === 'version' || cmd === '--version') {
    process.stdout.write(`Ming v${VERSION}\n`);
    return 0;
  }
  // v1.21 旗标纪律:`--host` 只服务 run/tools(见 HOST_IRRELEVANT_CMDS),具名拒绝。
  if (opts.host !== undefined && HOST_IRRELEVANT_CMDS.has(cmd)) {
    return fail(`--host 只用于 ming run(宿主端口由 run 的宿主驱动装配);${cmd} 不执行宿主端口,请去掉 --host`, flags.has('json') && !verdictActive && !contractCoverageActive);
  }
  // C2(plan §26.4):--target 只用于 build(--target web|native)与 cc(--target <triple>,C3);
  // 其余命令具名拒绝(不静默忽略,保持未知旗标口径)。
  if (flags.has('target') && cmd !== 'build' && cmd !== 'cc') {
    return fail(`--target 只用于 ming build --target web|native 与 ming cc --target <triple>;${cmd} 不支持 --target`, flags.has('json') && !verdictActive && !contractCoverageActive);
  }

  switch (cmd) {
    case 'run': {
      const { files, error } = await projectEntry('run', rest, flags.has('json'));
      if (error) return fail(error, flags.has('json'));
      if (!files) return 1; // 清单诊断已由 projectEntry 输出(exit 1)
      const programArgs = [...(files.length > 1 ? files.slice(1) : []), ...dashRest];
      const file = files[0];
      return cmdRun(file, flags, opts, programArgs);
    }
    case 'check': {
      if (flags.has('watch')) {
        // plan §28.3:--watch 与 --verdict/--verdict-out 互斥(具名 exit 1,不建监听)。
        const watchVerdictFlags = [];
        if (flags.has('verdict')) watchVerdictFlags.push('--verdict');
        if (opts['verdict-out'] !== undefined) watchVerdictFlags.push('--verdict-out');
        if (watchVerdictFlags.length) {
          return fail(`${watchVerdictFlags.join(' / ')} 与 --watch 互斥(--watch 是持续监听模式,裁决工件是单次检查快照;先去掉其中一方)`, false);
        }
        return await cmdCheckWatch(rest, flags, opts);
      }
      // --verdict 模式下前置清单/入口错误不混入 check --json 的 {ok:false,...}(stdout 保持干净)。
      const checkEntryJson = flags.has('json') && !verdictActive && !contractCoverageActive;
      const { files, error, proj } = await projectEntry('check', rest, checkEntryJson);
      if (error) return fail(error, checkEntryJson);
      if (!files) return 1; // 清单诊断已由 projectEntry 输出(exit 1)
      // plan §27.1:仅在保守范围内启用增量检查缓存(内部自行判断;不满足时直调 cmdCheck)。
      return cmdCheckCached(files, flags, opts, proj?.dir ?? null);
    }
    case 'test': {
      const { files, error } = await projectEntry('test', rest, flags.has('json'));
      if (error) return fail(error, flags.has('json'));
      if (!files) return 1; // 清单诊断已由 projectEntry 输出(exit 1)
      return cmdTest(files, flags, opts);
    }
    case 'build': return cmdBuild(flags, opts, rest);
    case 'doctor': return await cmdDoctor(rest, flags);
    case 'api': return await cmdApi(rest, flags);
    case 'explain': return await cmdExplain(rest, flags);
    case 'effects': return await cmdEffects(rest, flags);
    case 'perf': return await cmdPerf(rest, flags, opts);
    case 'tools': return await cmdTools(rest, flags, opts, dashRest);
    case 'cc': {
      if (flags.has('help') || flags.has('h')) {
        process.stdout.write(usage + '\n');
        return 0;
      }
      // C3(plan §26.3):--target-list 单独列出支持目标与宿主(不要求文件参数;忽略其余位置参数)。
      if (flags.has('target-list')) {
        const ct = await import('../src/crosstarget.js');
        const host = ct.hostTarget();
        if (flags.has('json')) {
          const targets = ct.targetList().map((t) => ({ target: t, ...ct.TARGET_INFO[t], host: t === host }));
          process.stdout.write(JSON.stringify({ ok: true, host, targets }, null, 2) + '\n');
        } else {
          process.stdout.write(ct.describeTargetList({ host }) + '\n');
        }
        return 0;
      }
      const { files, error } = await projectEntry('cc', rest, flags.has('json'));
      if (error) return fail(error, flags.has('json'));
      if (!files) return 1; // 清单诊断已由 projectEntry 输出(exit 1)
      const programArgs = [...(files.length > 1 ? files.slice(1) : []), ...dashRest];
      return cmdCC(files[0], flags, opts, programArgs);
    }
    case 'init': return cmdInit(rest[0], flags);
    case 'lsp': (await lazyLsp()).startLsp(); return null; // 常驻:不退出进程
    case 'repl': (await lazyRepl()).startRepl(); return null; // 常驻:不退出进程
    case 'fmt': return cmdFmt(rest, flags);
    case 'doc': return cmdDoc(rest, flags);
    case 'bridge': return await cmdBridge(rest, flags, opts);
    default:
      process.stderr.write(`未知命令 "${cmd}"\n\n${usage}\n`);
      return 1;
  }
}

// lsp 常驻:main 返回 null 时不退出进程
// v0.54 审查 B5:编译器内部错误(run/test/check 路径)也按诊断格式输出,不裸栈。
// (CompileError 在核心模块加载前不可能发生;绑定未就绪时短路判定,避免 ReferenceError。)
//
// v1.21(W2-B):**入口守卫** —— 只有被当成脚本直接执行时才跑 main()。
// 理由:宿主驱动(driveHostLoop/loadHostModule)必须能被验证代码 `import` 直调,
// 而本文件尾部的 `await main()` 会在 import 时抢先执行 CLI 并 `process.exit`。
// 判定纪律:任何不确定(无 argv[1] / realpath 失败 / 符号链接解析异常)一律**按入口
// 处理** —— 默认行为 = 现在的行为,CLI 语义与退出码零变化。
function __isCliEntry() {
  try {
    if (!process.argv[1]) return true;
    const a = fs.realpathSync(path.resolve(process.argv[1]));
    const b = fs.realpathSync(fileURLToPath(import.meta.url));
    return a === b;
  } catch { return true; }
}
// v1.27.2(P3 CI,macOS):Node 文档规定 process.stdout/stderr 指向管道时,macOS/POSIX 上
// 写入是**异步**的(Linux/Windows 管道同步)。main() 返回后立即 process.exit(code) 会丢弃
// 仍在排队的管道写入 → `--help`/大 fmt 输出/`check --json` 目录输出在 macOS 上被截断
// (CI #254/#255 复现)。退出前在 stdout 与 stderr 各排一个空串写入:Writable 按序回调,
// 回调触发即表示之前所有写入已完成;任一流不可用/已销毁/已结束则视为完成。
// 定时器保持 ref(约 3s)兜底"回调永不触发"(例如管道读端不消费)时强制以同码退出,
// 避免挂起或带着错误退出码结束;完成后清定时器。lsp/repl 返回 null 不调用本函数。
function __flushAndExit(code) {
  let pending = 2;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    process.exit(code);
  };
  const timer = setTimeout(finish, 3000);
  const settle = () => { if (--pending === 0) finish(); };
  for (const s of [process.stdout, process.stderr]) {
    if (!s || s.destroyed || s.writableEnded || !s.writable) { settle(); continue; }
    let settled = false;
    const cb = () => { if (settled) return; settled = true; settle(); };
    try {
      s.once('error', cb);
      s.write('', cb);
    } catch {
      cb();
    }
  }
}
if (__isCliEntry()) {
  let __code = null;
  try {
    __code = await main();
  } catch (e) {
    if (CompileError && e instanceof CompileError) {
      __code = reportCompileError(e, process.argv.includes('--json'));
    } else {
      throw e;
    }
  }
  // lsp/repl 常驻返回 null:不调用退出;其余(含 CompileError 归一的 1)只在此单点冲刷退出。
  if (__code !== null) __flushAndExit(__code);
}
