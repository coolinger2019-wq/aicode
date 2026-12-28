// tests/run.mjs — Ming 工具链回归测试(零依赖)。
// 覆盖:示例黄金输出、诊断码回归、运行时 panic 行为、fmt 幂等性、JSON 协议、值语义。
// 分节索引(v0.56 #34):分节号唯一、不复用。历史 v0.39–v0.43 块与更早的 v0.34–v0.38
// 曾共用 34–38,现以 34b–38b 区分;§39 = v0.44,§40 = v0.45 契约系统(文档引用沿用)。
// 后续新分节从 §60 起按序分配;`§N` 与 `N.` 是同一编号的两种写法,不另设第二套编号。
// v0.91 T4.1(挂起加固):spawnT 统一超时(默认 120s)+ 超时杀进程树 + timedOut 具名标记;
// secBegin 分节计时(每节一行 `§N x.xs pass=P fail=F` + 末尾总耗时);§101 机制自测(超时探针 + 未超时对照)。
//
// T2.4 分节并行(plan §4.18.4,2026-11-22):
//   node tests/run.mjs --parallel [--jobs N]   分节分组并行(默认并发 = min(组数, 可用 CPU 数)(现行 8 组);N 上限并发组数)
//   node tests/run.mjs --groups                布局自检:生成各组子文件 + node --check 校验,不执行测试
//   无旗标 = 全量串行,行为与并行机制引入前一致(CI 与默认调用不受影响)。
// 机制(P1-1a 拆分 + P1-1b 重均衡):分节正文位于 tests/sections/sec-<节>.mjs,顺序与分组的单一事实来源 =
// tests/sections/manifest.json(8 组 / 165 节;组内执行顺序 = 清单顺序 = 原文件顺序);
// 编排器按清单拼装子文件(tests/.par-child-<pid>-<i>.mjs,临时文件,与 run.mjs 同目录以保持
// '../src/...' 相对导入与 import.meta 语义;node --check 校验后 spawn,退出即删);串行模式
// 拼装 tests/.par-child-<pid>-serial.mjs 并以 --serial-child 标记运行(stdio 继承,退出即删)。
// 子进程注入 MING_PAR_CHILD=1(MING_PAR_CHILD 为编排器内部注入,勿手动设置),
// 在分节边界发 `@@SEC <节> <P> <F>` 行供编排器聚合;
// 切分守卫口径:清单校验 + 每分节文件恰含 1 行列 0 secBegin('<节>'); + 逐子文件 node --check
// 语法预检——切片错误不会静默(--check 失败/超时 → 该组具名失败 → 套件 exit 1);
// 不做全文括号深度分析(顶层性由一次性审计核验,运行期不重复付出该成本)。
// 每个子进程有独立 mkdtemp TMP。组内分节按文件顺序串行执行;末尾总计口径与串行一致
// (`${passed} 通过,${failed} 失败`,失败 > 0 → exit 1;编排配置错误 → exit 2)。
// 分节计时行两种模式统一为 `§N x.xs pass=P fail=F`,P/F 为**本节自身**通过/失败数(串行为增量输出,断言零改动)。
// 组布局(8 组 / 165 节,覆盖全部分节;现行成员 = tests/sections/manifest.json 每节 group 字段;组内顺序 = 文件顺序;定稿依据 = 2026-12-27 --parallel 实测逐节耗时 LPT 均衡(基线 1112.9s / 161 节总和 2725.5s;8 组基线负载 324.9–347.9s/组;约束:缓存串行 lane=组2、固定端口 lane=组3、§1+§6=组5) + 依赖审计;§162/§164/§165/§166 追加至实测最轻的组1):
//   组0:7 15 22 38 73 84 88 90 100 109 113 121 122 123 127 130 149 155 157 159 160
//   组1(§5 载体):5 55 94 110 114 126 156 162 164 165 166
//   组2(缓存串行 lane: §61/§76 清/删 .ming-cache/tools;§77/§104/§138 命中连续性):3 8 19 24 27 32 34 48 51 52 54 59 61 72 76 77 85 95 98 103 104 108 117 124 131 138
//   组3(固定端口组):11 13 18 26 30 39 40 42 53 57 62 66 68 78 79 91 92 93 97 101 111 137 148 154 158 161
//   组4:16 17 35 36 34b 35b 37b 46 49 50 65 70 89 96 105 106 112 116 132 139 143 146
//   组5(§1+§6 同组):1 2 6 12 20 21 29 37 43 44 47 67 74 87 115 118 128 142 144
//   组6:4 9 10 23 25 31 45 58 63 69 99 120 125 135 140 145 150 151 152 153
//   组7:14 28 33 36b 38b 41 56 60 64 71 75 86 107 119 129 133 134 136 141 147
//      (§129 = 宿主 Future 桥:进程内 + 临时目录 + 一次性 CLI 子进程,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§130 = tree 同步宿主 / 未决 M4021:一次性 CLI 子进程 + 临时目录,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§131 = v1.23 多挂起点:进程内 + 临时目录 + 一次性 CLI 子进程,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§132 = tree 生成器化等价性骨架:子进程跑判据脚本 + 临时副本,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§133 = tree 生成器化验收:一次性 CLI 子进程 + 进程内解释器,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§134 = plan §23 Wave 1 A1–A4:临时目录 + 一次性 CLI 子进程,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§135 = plan §23 Wave 1 A5:ming api 查询 + 进程内导入 checker/stdmeta 覆盖断言,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§136 = plan §23 Wave 1 A7:fmt 往返守卫 = 临时目录 + 一次性 CLI 子进程 + 进程内导入 fmt/parser,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§137 = plan §24 Wave 2 B1:explain/effects/LSP hover = 临时目录 + 一次性 CLI 子进程 + 进程内导入 explain + LSP stdio 会话,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§138 = ADR-034 Wave 2 B2:分配可观测 = 临时目录 + 一次性 CLI 子进程 + 进程内导入 allocreport/interp,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§139 = plan §25 Wave 2 B5:check --watch = 临时目录 + 常驻 CLI 子进程监听文件变更(不占 TCP 端口;结束杀进程)→ 非固定端口组(清单 LPT 分配))
//      (§140 = ADR-036 Wave 2 B3 T1:std.base64/std.utf8/std.unicode = 临时目录 + 一次性 CLI 子进程 + 进程内导入 checker/stdmeta/explain + LSP 会话,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§141 = ADR-036 Wave 2 B3 T3:std.compress(gzip/gunzip)= 临时目录 + 一次性 CLI 子进程 + 进程内导入 checker/stdmeta/explain/interp,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§142 = ADR-036 Wave 2 B3 T4:std.flag(parse)= 临时目录 + 一次性 CLI 子进程 + 进程内导入 checker/stdmeta/explain/interp,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§143 = ADR-036 Wave 2 B3 T5:Vec.take/skip/enumerate/zip 急切适配器 = 临时目录 + 一次性 CLI 子进程 + 进程内导入 lsp/completionFor,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§144 = ADR-036 Wave 2 B3 T2 Option C:Vec heap_*/bit_* 方法族 + Set-on-Map 文档化 = 临时目录 + 一次性 CLI 子进程 + 进程内导入 checker/interp/lsp,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§145 = plan §26.1 C1:ming perf + 实测优化回归 = 临时目录 + 一次性 CLI 子进程 + 进程内导入 src/perf.js,无端口/无监听 → 非固定端口组(清单 LPT 分配);P4-0 扩展 16 指标(25→33 check))
//      (§146 = plan §26.3 C3:ming cc --target/--target-list = 临时目录 + 一次性 CLI 子进程 + 进程内导入 src/crosstarget.js,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§147 = plan §26.4 C2:ming build --target web = 临时目录 + 一次性 CLI 子进程 + 进程内导入 src/webtarget.js/产物 ming-web.js,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§148 = plan §27.1 C1 后续:ming check 增量结果缓存 = 临时目录 + 一次性 CLI 子进程 + 进程内导入 src/checkcache.js,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§149 = plan §28.3:ming check --verdict [--verdict-out] 统一裁决/假设工件 = 临时目录 + 一次性 CLI 子进程 + 进程内导入 src/verdict.js,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§151 = plan §30.1:ming check --contract-coverage 契约覆盖率 = 临时目录 + 一次性 CLI 子进程 + 进程内导入 src/contractcoverage.js/verdict.js,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§152 = plan §30.2:scripts/verify-proof.mjs 外部 SMT/证书检查入口 = 一次性 CLI 子进程跑既有 tests/cert_check、tests/z3_check、verify_cert.py,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§153 = plan §31.1:C 后端空 Vec 字面量/Vec[u8] let 标注 = 临时目录 + 一次性 CLI 子进程(cc --emit-c/--no-run)+ 有 gcc 才编译运行,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§154 = plan §31.2:ming build --target native 静态子集 AOT = 临时目录 + 一次性 CLI 子进程 + 运行产物 exe,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§155 = docs/eval-protocol.md M1:scripts/eval.mjs 沙箱/奖励入口最小切片 = 临时目录 + 一次性 CLI 子进程,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§156 = docs/eval-protocol.md M2:manifest/token usage/预算门禁 + scripts/llm-cassette.mjs 录制回放 = 临时目录 + 一次性 CLI 子进程,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§157 = docs/eval-protocol.md M3:tests/eval-corpus 语料库 + --compare 对比报告 = 临时目录(含语料只读)+ 一次性 CLI 子进程,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§158 = R2 Map 整数键类型保真:临时目录 + 一次性 CLI 子进程,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§159 = 已知缺陷台账 docs/known-defects.json + 校验器 tests/known_defects.mjs:临时目录 + 一次性 CLI 子进程 + 进程内导入,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§160 = #77 模块 const 分配计费三腿对齐:临时目录 + 一次性 CLI 子进程 + 进程内导入 artifact/vm,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§161 = P1-5 性质测试:fmt 幂等/诊断保留/解析往返/运行确定性 + P4-2 lexer/惰性源码行缓存/resolveT 回归 = 独立 mkdtemp + 一次性 CLI 子进程 + 进程内导入 fmt/parser/lexer/diag/checker/typestr,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§162 = P2-1a std 表面元数据单源化:进程内导入 checker/stdmeta/interp/wasm/cbackend/explain + 独立 mkdtemp + 一次性 CLI 子进程,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§164 = P2-3a fs 授权路径词法规范化:独立 mkdtemp + 显式 cwd + 一次性 CLI 子进程 + gcc 门控 C 腿 + 进程内导入 checker,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§165 = P2-4a Map.add/remove(Set-on-Map 便利 mut 方法):独立 mkdtemp + 一次性 CLI 子进程 + 进程内导入 checker,无端口/无监听 → 非固定端口组(清单 LPT 分配))
//      (§166 = P2-2b 局部 Vec[str] 进入 C 静态子集(标注/字面量/push/join + bench 形态矩阵/native/AOT) + P4-3a wasm 修复 + P4-A1a Vec[str] 完整形态(get/pop/Option[str]/for-in/下标赋值/签名/native):独立 mkdtemp + 一次性 CLI 子进程(cc --emit-c/--no-run/build --target native)+ gcc 门控编译运行,无端口/无监听 → 非固定端口组(清单 LPT 分配))
// 依赖审计结论(分组依据,详见报告):
//   1) 标识符跨节依赖唯一:§1 GOLDEN → §6 使用,必须同组(本布局组5)。
//   2) 固定端口(非 0 listen/绑定)的分节仅 §66(serve,26000 段漂移)/§68(serve,28100–28199 段)
//      /§111(21031–21060 段探测/持有),三者同组(组3)串行,端口段互不冲突,不新增机制。
//      §26/§79/§88/§89(net_e2e 子服务)/§119/§123/§124/§125/§129(host LSP stdio)/§150 等动态
//      listen(0) 分节由 OS 临时端口分配,可自由分散至各组(当前已跨组);§139 watch 不占 TCP 端口。
//      §70/§71/§72/§77 的 serve 形态为 ming check 静态检查,不起服务(无端口占用),不在固定端口组。
//   3) TMP:每子进程独立 mkdtemp;跨节静态名重叠(v81/v82/v89 目录)均为 mkdirSync recursive 幂等,
//      无跨节读-后-写文件依赖。
//   4) 仓库树写入:通常仅 .ming-cache/tools(临时文件 + rename 原子落盘,同键并发写内容一致、损坏自愈,
//      bin/ming.js 注释明示)与 Node 编译缓存 .ming-cache/compile(多进程设计)、check 增量缓存
//      .ming-cache/check(key 含 cwd/输入/旗标,记录原子 rename;命中需全部 dep 的 sha256 一致;
//      prune 只删最旧 .json)——但该原子写保证不覆盖"整目录删除":
//      §61 定义 clearToolCache=rmSync(TOOLS_CACHE,{recursive,force}) 并多次清空/覆写共享 wc 坏缓存,
//      §76 也会删除整个 .ming-cache/tools;§77/§104/§138 则断言热缓存 hit/连续性。因此
//      §61/§76/§77/§104/§138 必须同组串行(本布局组2,组内顺序=源文件顺序;其余组不得并发触碰
//      tools 缓存),否则全目录删除/坏缓存会与命中断言交错 → 间歇失败(审查 P1-1b 修复)。
//   5) process.env 写:全部"保存→设置→恢复"配对在单节内完成,组内顺序 = 串行顺序,无泄漏。
//   6) git:§56 只读(git show/ls-tree);§109 worktree add/remove 用独立临时目录(含 pid+时间戳)。
//   7) chunk 内动态 import('../src/...')要求子文件与 run.mjs 同目录(见上)。
//   8) §149 verdict:全部夹具、--verdict-out 输出与原子写临时文件都限制在本节 mkdtemp 目录内
//      (不写仓库树/缓存目录);仅一次性 CLI 子进程 + 进程内导入 src/verdict.js,无跨节标识符 → 非固定端口组(清单 LPT 分配)。
//   9) §150 N-1 net 重定向逐跳复核:独立 helper 子进程在 127.0.0.1 listen(0) 动态端口
//      (target/other/proxy 三服务,全离线),测试期间由 helper 打印 PORTS 并 kill;仅一次性 CLI
//      子进程 + 本节临时夹具,无跨节标识符依赖(动态 listen(0) 可分散;本布局在组6,与固定端口组分离)。
//   10) §151 contract-coverage:全部夹具/缓存目录与 --help 等都在本节 mkdtemp 目录内(不写
//      仓库树);仅一次性 CLI 子进程 + 进程内导入 src/contractcoverage.js/verdict.js,无跨节
//      标识符 → 非固定端口组(清单 LPT 分配)。§152 verify-proof:只读运行既有 tests/cert_check.mjs、tests/z3_check.mjs、
//      examples/consumers/verify_cert.py(临时产物由 cert_check 自管),不写仓库树,无端口/无跨节
//      标识符 → 非固定端口组(清单 LPT 分配)。§153:全部夹具/产物在独立 mkdtemp 内,仅一次性 CLI 子进程(cc --emit-c/--no-run 与
//      可选 exe 运行),gcc 缺失优雅跳过,无跨节标识符 → 非固定端口组(清单 LPT 分配)。§154:全部夹具/产物在独立 mkdtemp 内,
//      仅一次性 CLI 子进程(build --target native 与可选 exe 运行),gcc 缺失优雅跳过,无跨节标识符 → 非固定端口组(清单 LPT 分配)。
//      §155–§157:评测协议 M1–M3 夹具/报告/manifest/cassette 全部在各自独立 mkdtemp 内(只读
//      tests/eval-corpus 语料),仅一次性 CLI 子进程,无端口/无跨节标识符 → 非固定端口组(清单 LPT 分配)。
//      §158:R2 Map 整数键夹具/输出全部在独立 mkdtemp 内,仅一次性 CLI 子进程,无端口/无跨节标识符 → 非固定端口组(清单 LPT 分配)。
//      §159:known-defects 负例夹具在独立 mkdtemp 内 + 进程内导入 tests/known_defects.mjs + 一次性 CLI 子进程,无端口/无跨节标识符 → 非固定端口组(清单 LPT 分配)。
//      §160:#77 const 计费夹具/构建 dist 在独立 mkdtemp 内 + 一次性 CLI 子进程 + 进程内导入 artifact/vm,无端口/无跨节标识符 → 非固定端口组(清单 LPT 分配)。
//      §161:性质测试语料副本/诊断夹具/临时格式化输出全部在独立 mkdtemp 内(仓库 examples/tools 只读)+ 一次性 CLI 子进程 + 进程内导入 fmt/parser/lexer/diag/checker/typestr,无端口/无跨节标识符 → 非固定端口组(清单 LPT 分配)。
//      §162:std 表面元数据一致性守卫全部在进程内导入 checker/stdmeta/interp/wasm/cbackend/explain(只读 src)+ 独立 mkdtemp 运行时探针夹具 + 一次性 CLI 子进程,无端口/无跨节标识符 → 非固定端口组(清单 LPT 分配)。
//      §164:P2-3a fs 授权路径词法规范化全部夹具/C 产物/AOT 项目在独立 mkdtemp 内 + 显式 cwd + 一次性 CLI 子进程(cc 编译运行 gcc 缺失优雅跳过)+ 进程内导入 checker,无端口/无跨节标识符 → 非固定端口组(清单 LPT 分配)。
//      §165:P2-4a Map.add/remove 夹具全部在独立 mkdtemp 内 + 一次性 CLI 子进程(含 cc --emit-c 拒绝探针)+ 进程内导入 checker,无端口/无跨节标识符 → 非固定端口组(清单 LPT 分配)。
//      §166:P2-2b 局部 Vec[str] + P4-3a wasm 修复 + P4-A1a Vec[str] 完整形态夹具/C 产物/native/AOT 项目全部在独立 mkdtemp 内 + 一次性 CLI 子进程(含 cc --emit-c/--no-run/build --target native,gcc 缺失优雅跳过),无端口/无跨节标识符 → 非固定端口组(清单 LPT 分配)。

import { execFileSync, spawnSync, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { computeSummaries } from '../src/prover.js';
import { completionFor, definitionFor, documentSymbolsFor } from '../src/lsp.js';
import { VMInterp } from '../src/vm.js';
import { fits } from '../src/interp.js';
import { Checker, collectSuspendPoints } from '../src/checker.js';
import { compile, CompileError, OP } from '../src/compiler.js';
import { readManifest, readCombinedRunSource, SECTIONS_SCHEMA } from './sections/source.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MING = path.join(ROOT, 'bin', 'ming.js');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ming-tests-'));
// T2.4 并行:子进程标记(编排器 spawn 时注入 MING_PAR_CHILD=1;串行/编排器进程未设 → 恒 false)。
// 子文件由 tests/sections/manifest.json + 分节文件拼装,本常量随序言进入子文件,仅用于分节边界 @@SEC 行发射。
const PAR_CHILD = process.env.MING_PAR_CHILD === '1';

let passed = 0, failed = 0;
const failures = [];

function check(name, cond, detail = '') {
  if (cond) { passed++; }
  else { failed++; failures.push({ name, detail }); process.stderr.write(`✗ ${name}\n${detail ? '    ' + detail.split('\n').join('\n    ') + '\n' : ''}`); }
}

// v0.91 T4.1(挂起加固):杀进程树——Windows taskkill /T /F;POSIX 先试进程组再兜底单杀。
// 超时路径专用:spawnSync 的 timeout 只终止直接子进程,孙进程尽力而为回收。
function killTree(pid) {
  if (process.platform === 'win32') {
    try { spawnSync('taskkill', ['/F', '/T', '/PID', String(pid)], { encoding: 'utf8', timeout: 10000 }); } catch { /* 尽力而为 */ }
  } else {
    try { process.kill(-pid, 'SIGKILL'); } catch { /* 组不存在或已退出 */ }
    try { process.kill(pid, 'SIGKILL'); } catch { /* 已退出 */ }
  }
}

// v0.91 T4.1:套件统一 spawn 出口——timeout 默认 120s(v0.90 前硬编码 30s;可用 opts.timeout
// 收紧或放宽,网络类长用例传更长)。超时 = killTree 杀进程树 + stderr 尾部追加具名标记
// `[spawnT] timeout after Ns`(既有断言不依赖超时路径,绿色运行零行为变化)+ timedOut 标记
// 供 §101 机制自测断言。目标:任何子进程等待都有界,"挂起"在机制上不可能。
function spawnT(cmd, args, opts = {}) {
  const tmo = opts.timeout ?? 120000;
  const r = spawnSync(cmd, args, {
    encoding: 'utf8',
    input: opts.stdin ?? '',
    cwd: opts.cwd ?? ROOT,
    env: opts.env ?? process.env,
    timeout: tmo,
    killSignal: 'SIGKILL', // v0.91 审查 NOTE-1:超时即 SIGKILL,防子进程捕获 SIGTERM 后 spawnSync 仍无限等
  });
  const timedOut = !!(r.error && r.error.code === 'ETIMEDOUT');
  if (timedOut && r.pid) killTree(r.pid);
  return {
    code: r.status,
    stdout: r.stdout ?? '',
    stderr: (r.stderr ?? '') + (timedOut ? `\n[spawnT] timeout after ${Math.round(tmo / 1000)}s(已杀进程树)` : ''),
    timedOut,
  };
}

function runMing(args, opts = {}) {
  // v0.53 审查修复:默认剥掉 MING_WASM_STRICT——开发者 shell 导出该变量后整套用例
  // 会被当成 strict 模式(回落 exit 2)而大面积假失败。需要注入的用例显式传 env。
  const env = { ...process.env, ...(opts.env ?? {}) };
  if (!opts.env || !Object.prototype.hasOwnProperty.call(opts.env, 'MING_WASM_STRICT')) delete env.MING_WASM_STRICT;
  // v0.94(O1 审查 m3):MING_NO_OPT 同款剥离——开发者 shell 导出时默认腿会误跑
  // 未优化字节码,§104 的 on 腿断言(折叠/裁剪生效)全部失真。需要 off 态显式传 env。
  if (!opts.env || !Object.prototype.hasOwnProperty.call(opts.env, 'MING_NO_OPT')) delete env.MING_NO_OPT;
  // v1.26.x(B2 审查 NOTE):MING_ALLOC_TRACE 同款剥离——开发者 shell 导出时其它 run 用例会多出 stderr 报告。
  if (!opts.env || !Object.prototype.hasOwnProperty.call(opts.env, 'MING_ALLOC_TRACE')) delete env.MING_ALLOC_TRACE;
  // v1.17(§123 连线用例可复现性):代理环境变量同款剥离——开发者 shell 导出
  // HTTP_PROXY/ALL_PROXY 后,对 127.0.0.1:1 的「连接拒绝」会被代理接走并回包,
  // is_err 从 true 翻成 false,v123.74/77/116 三条假失败(实测:仅 ALL_PROXY 存在即可触发)。
  // 需要代理的用例(§125)显式传 env,行为不变。与 AGENTS §6.7「测试输出必须可复现」同口径。
  const PROXY_KEYS = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy'];
  for (const k of PROXY_KEYS) {
    if (!opts.env || !Object.prototype.hasOwnProperty.call(opts.env, k)) delete env[k];
  }
  const r = spawnT(process.execPath, [MING, ...args], { ...opts, env });
  return { code: r.code, stdout: r.stdout, stderr: r.stderr, timedOut: r.timedOut };
}

// v0.91 T4.1:分节计时——每个分节头后调用 secBegin('N');下一分节开始时打印上一节耗时
// (一行:`§N x.xs`);套件末尾 secEndAll() 打印末节耗时与总耗时。只增输出,不改断言。
const suiteT0 = Date.now();
let secT0 = suiteT0, secCur = null;
let secP0 = 0, secF0 = 0; // T2.4:分节起点的累计计数基线——计时行/@@SEC 输出"本节自身"通过/失败数
function secBegin(label) {
  const now = Date.now();
  if (secCur !== null) {
    // T2.4 并行:计时行统一附本节通过/失败计数(串行为增量输出;并行子进程另发 @@SEC 行供聚合)
    process.stdout.write(`§${secCur} ${((now - secT0) / 1000).toFixed(1)}s pass=${passed - secP0} fail=${failed - secF0}\n`);
    if (PAR_CHILD) process.stdout.write(`@@SEC ${secCur} ${passed - secP0} ${failed - secF0}\n`);
  }
  secCur = label; secT0 = now; secP0 = passed; secF0 = failed;
}
function secEndAll() {
  const now = Date.now();
  if (secCur !== null) process.stdout.write(`§${secCur} ${((now - secT0) / 1000).toFixed(1)}s pass=${passed - secP0} fail=${failed - secF0}\n`);
  process.stdout.write(`总耗时 ${((now - suiteT0) / 1000).toFixed(1)}s\n`);
}

function mingFile(name, src) {
  const p = path.join(TMP, name);
  fs.writeFileSync(p, src, 'utf8');
  return p;
}

// ==================== T2.4 并行编排(分节清单 + 子进程;plan §4.18.4;P1-1a/P1-1b)====================
// 分节正文在 tests/sections/sec-<节>.mjs;顺序/分组单一事实来源 = tests/sections/manifest.json。
// 本块位于 §1 之前——生成的子文件同样包含本块(子进程 IS_CHILD 为真,守卫使之为惰性死代码,零行为影响)。
const PAR_ARGV = process.argv.slice(2);
const PARALLEL = PAR_ARGV.includes('--parallel');
const PAR_DRY = PAR_ARGV.includes('--groups');
const SERIAL_CHILD = PAR_ARGV.includes('--serial-child');
const IS_CHILD = PAR_CHILD || SERIAL_CHILD;
// 编排器自身输出走 fs.writeSync(1/2)(同步落盘,process.exit 前不丢字节;串行路径不经此处)。
const parOut = (s) => { try { fs.writeSync(1, s); } catch { /* EAGAIN 尽力而为 */ } };
const parErr = (s) => { try { fs.writeSync(2, s); } catch { /* 尽力而为 */ } };
// 子文件语法预检(v100.1 审查 MINOR-2):node --check 超时(进程被杀,status=null)单独具名,
// 不与真实语法失败混报;ok=true 时 msg 为空串。dry 自检与并行 spawn 共用同一判定。
const parCheckChild = (p) => {
  const chk = spawnSync(process.execPath, ['--check', p], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
  if (chk.status === 0) return { ok: true, timeout: false, msg: '' };
  if (chk.status === null) return { ok: false, timeout: true, msg: `子文件语法校验超时(60s,进程已终止): ${p}\n${chk.stderr || chk.stdout || ''}` };
  return { ok: false, timeout: false, msg: `子文件语法校验失败(node --check, exit ${chk.status}):\n${chk.stderr || chk.stdout || ''}` };
};
// --jobs 解析(v100.1 审查 MINOR-1):存在即必须有效——等号形式/缺值/非正整数一律 parFail exit 2,
// 不再静默回退默认并发(与布局错误同口径:配置错误必须具名,不许吞)。
// 默认并发(runner default;P1-1b):无 --jobs 时 = min(组数, 可用 CPU 数),避免在 2–4 vCPU 的
// CI/小机上把 8 组一次性全并发造成的过订阅(组内子进程是串行 spawn);显式 --jobs N 口径不变。
const PAR_DEFAULT_JOBS = (n) => Math.min(n, typeof os.availableParallelism === 'function'
  ? os.availableParallelism() : (typeof os.cpus === 'function' ? os.cpus().length : n));
const PAR_JOBS = (() => {
  const eq = PAR_ARGV.find((a) => a.startsWith('--jobs='));
  if (eq !== undefined) {
    parFail(2, `并行编排:不支持 '${eq}' 等号形式\n  Fix: 用空格形式 --jobs <N>(N 为 ≥1 的整数)。`, false);
  }
  const i = PAR_ARGV.indexOf('--jobs');
  if (i < 0) return null;
  const raw = PAR_ARGV[i + 1];
  const v = Number(raw);
  if (raw === undefined || !Number.isInteger(v) || v < 1) {
    parFail(2, `并行编排:--jobs 的值无效(收到 ${raw === undefined ? '(缺值)' : `'${raw}'`})\n  Fix: 用 --jobs <N>,N 为 ≥1 的整数;省略 --jobs 则默认并发 = min(组数, 可用 CPU 数)。`, false);
  }
  return v;
})();

if (!IS_CHILD) {
  // ---- 分节清单(tests/sections/manifest.json)= 唯一来源:顺序 = 源文件顺序;每节 group 即组归属。
  // 切分守卫口径 = 清单结构/重复/文件存在校验 + 每文件恰含 1 行列 0 secBegin('<节>'); + 逐子文件
  // node --check 语法预检(文件头注释"切分守卫口径");不做全文括号深度分析(顶层性一次性审计核验)。 ----
  let manifest = null;
  let sectionsDir = '';
  try {
    const loaded = readManifest(ROOT);
    manifest = loaded.manifest;
    sectionsDir = loaded.dir;
  } catch (e) {
    parFail(2, `并行编排:无法读取分节清单 tests/sections/manifest.json: ${e && e.message ? e.message : String(e)}`);
  }
  if (!manifest || typeof manifest !== 'object' || manifest.schema !== SECTIONS_SCHEMA
      || !Array.isArray(manifest.sections) || manifest.sections.length === 0) {
    parFail(2, `并行编排:分节清单 tests/sections/manifest.json 非法(schema 必须为 '${SECTIONS_SCHEMA}' 且 sections 非空)`);
  }
  const secIdx = [];
  const chunkOf = new Map();
  const chunkText = new Map();
  const parSeenLabels = new Set();
  const parSeenFiles = new Set();
  for (let i = 0; i < manifest.sections.length; i++) {
    const s = manifest.sections[i];
    if (!s || typeof s !== 'object') parFail(2, `并行布局错误: 清单 sections[${i}] 必须是对象`);
    const lb = s.label;
    const file = s.file;
    if (typeof lb !== 'string' || lb.length === 0 || /['\s]/.test(lb)) parFail(2, `并行布局错误: 清单 sections[${i}].label 非法(${JSON.stringify(lb)})`);
    if (typeof file !== 'string' || file.length === 0 || path.basename(file) !== file || !file.endsWith('.mjs')) {
      parFail(2, `并行布局错误: 分节 '${lb}' 的 file 非法(${JSON.stringify(file)})`);
    }
    if (!Number.isInteger(s.group) || s.group < 0) parFail(2, `并行布局错误: 分节 '${lb}' 的 group 必须为非负整数(${JSON.stringify(s.group)})`);
    if (parSeenLabels.has(lb)) parFail(2, `并行布局错误: 分节 '${lb}' 重复出现在清单`);
    if (parSeenFiles.has(file)) parFail(2, `并行布局错误: 分节 '${lb}' 的文件 '${file}' 重复出现在清单`);
    parSeenLabels.add(lb);
    parSeenFiles.add(file);
    let src;
    try { src = fs.readFileSync(path.join(sectionsDir, file), 'utf8'); }
    catch (e) { parFail(2, `并行布局错误: 无法读取分节文件 tests/sections/${file}(分节 '${lb}'): ${e && e.message ? e.message : String(e)}`); }
    const secLines = src.split('\n');
    const found = [];
    for (let li = 0; li < secLines.length; li++) {
      const m = secLines[li].match(/^secBegin\('([^']+)'\);\s*$/);
      if (m) found.push(m[1]);
    }
    if (found.length !== 1 || found[0] !== lb) {
      parFail(2, `并行布局错误: 分节文件 tests/sections/${file} 必须恰好含 1 行 secBegin('${lb}');(实际 ${found.length} 行: ${found.join(' ') || '(无)'})`);
    }
    secIdx.push({ label: lb, line: i, file });
    chunkOf.set(lb, { from: i, to: i + 1, file });
    chunkText.set(lb, src.replace(/\n$/, ''));
  }
  // 组映射:按清单顺序派生各组成员(组内执行顺序 = 清单顺序 = 原文件顺序;原布局组内顺序仅作 LPT 记录,
  // --groups/并行子文件均按源文件顺序排序,输出不变)。
  const maxGroup = Math.max(...manifest.sections.map((s) => s.group));
  const PAR_GROUPS = Array.from({ length: maxGroup + 1 }, () => []);
  for (const s of manifest.sections) PAR_GROUPS[s.group].push(s.label);
  for (let gi = 0; gi < PAR_GROUPS.length; gi++) {
    if (PAR_GROUPS[gi].length === 0) parFail(2, `并行布局错误: 组${gi} 为空(清单 group 不连续,共 ${PAR_GROUPS.length} 组)`);
  }
  // 未登记分节文件守卫:tests/sections/sec-*.mjs 必须全部在清单中(防止新增文件漏登记)。
  let diskSecFiles = [];
  try { diskSecFiles = fs.readdirSync(sectionsDir).filter((f) => /^sec-.*\.mjs$/.test(f)); } catch { /* 尽力而为 */ }
  const extraFiles = diskSecFiles.filter((f) => !parSeenFiles.has(f));
  if (extraFiles.length > 0) parFail(2, `并行布局错误: tests/sections/ 存在未登记分节文件 ${extraFiles.sort().join(' ')}`);

  // ---- 入口自身边界:prologue = secEndAll 之前的入口源码(含本块);tail = secEndAll 起(汇总输出)。----
  const selfLines = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n');
  const tailStart = selfLines.findIndex((l) => /^secEndAll\(\);\s*$/.test(l));
  if (tailStart < 0) parFail(2, '并行编排:无法在自身源码定位尾段边界(secEndAll)');
  const prologueLines = selfLines.slice(0, tailStart);
  const tailLines = selfLines.slice(tailStart);
  // 子文件拼装:prologue(含惰性编排块)+ 选中分节(清单顺序 = 源文件顺序)+ tail。
  const buildChild = (labels) => {
    const ordered = [...labels].sort((a, b) => chunkOf.get(a).from - chunkOf.get(b).from);
    const parts = [prologueLines.join('\n')];
    for (const lb of ordered) parts.push(chunkText.get(lb));
    parts.push(tailLines.join('\n'));
    return parts.join('\n');
  };
  if (PAR_DRY) {
    parOut(`并行布局自检:${PAR_GROUPS.length} 组 / 分节 ${secIdx.length} 节 / --jobs ${PAR_JOBS ?? PAR_DEFAULT_JOBS(PAR_GROUPS.length)}\n`);
    for (let gi = 0; gi < PAR_GROUPS.length; gi++) {
      const ordered = [...PAR_GROUPS[gi]].sort((a, b) => chunkOf.get(a).from - chunkOf.get(b).from);
      const p = path.join(ROOT, 'tests', `.par-child-dry-${gi}.mjs`);
      fs.writeFileSync(p, buildChild(PAR_GROUPS[gi]));
      const c = parCheckChild(p);
      parOut(`  组${gi}: node --check ${c.ok ? 'OK' : (c.timeout ? 'TIMEOUT' : 'FAIL')} ${String(ordered.length).padStart(2)} 节 [${ordered.join(' ')}]\n`);
      if (!c.ok) parOut(c.msg + '\n');
      try { fs.rmSync(p, { force: true }); } catch { /* 尽力而为 */ }
    }
    process.exit(0);
  }
  if (PARALLEL) process.exit(await parRunSuite(PAR_GROUPS, buildChild, secIdx));
  // ---- 串行模式(默认无旗标):拼装完整子文件并以继承 stdio 运行(参数 --serial-child 使子进程
  // IS_CHILD 为真、直接内联跑分节;不设 MING_PAR_CHILD → PAR_CHILD=false,不发射 @@SEC)。
  // 输出/计时/退出码与拆分前串行路径一致;退出前清理子文件。 ----
  const serialChildPath = path.join(ROOT, 'tests', `.par-child-${process.pid}-serial.mjs`);
  let serialCode = 1;
  try {
    fs.writeFileSync(serialChildPath, buildChild(secIdx.map((s) => s.label)));
    const c = parCheckChild(serialChildPath);
    if (!c.ok) {
      parErr(c.msg + '\n');
      serialCode = 1;
    } else {
      const r = spawnSync(process.execPath, [serialChildPath, '--serial-child'], { cwd: ROOT, stdio: 'inherit', env: process.env });
      if (r.error) {
        parErr(`串行模式子进程启动失败: ${String(r.error)}\n`);
        serialCode = 1;
      } else {
        serialCode = r.status === null ? 1 : r.status;
      }
    }
  } catch (e) {
    parErr(`串行模式子文件写入/spawn 失败(编排层异常): ${String(e)}\n`);
    serialCode = 1;
  } finally {
    try { fs.rmSync(serialChildPath, { force: true }); } catch { /* 尽力而为 */ }
  }
  process.exit(serialCode);
}

async function parRunSuite(groups, buildChild, secIdx) {
  const t0 = Date.now();
  const CHILD_TIMEOUT_MS = 30 * 60 * 1000; // 组级看门狗(串行全量实测 ~17.5 分钟;最重组预算 5 倍余量)
  const jobs = Math.min(PAR_JOBS ?? PAR_DEFAULT_JOBS(groups.length), groups.length);
  parOut(`并行模式:${groups.length} 组 / 并发 ${jobs}(子文件 = run.mjs 分节切片;组内分节按文件顺序串行)\n`);
  const secRes = new Map(); // label -> { passed, failed, dur, group }
  const groupStats = [];
  let nextGroup = 0;
  const collect = (out) => {
    const secs = [...out.matchAll(/^@@SEC (\S+) (\d+) (\d+)$/gm)];
    const durs = new Map();
    for (const m of out.matchAll(/^§(\S+) ([0-9.]+)s pass=\d+ fail=\d+$/gm)) durs.set(m[1], Number(m[2]));
    return { secs, durs, tot: out.match(/^@@TOT (\d+) (\d+)$/m) };
  };
  const runOne = (gi) => new Promise((resolve) => {
    const childPath = path.join(ROOT, 'tests', `.par-child-${process.pid}-${gi}.mjs`);
    const tg = Date.now();
    let syntaxFail = false, timedOutG = false, out = '', err = '';
    let child = null;
    // v100.1 审查 NOTE-1:写入/语法预检/spawn 全程 try 包裹——任何同步异常都删子文件并具名 resolve,
    // 不让编排器自身裸抛(异常路径子文件必须清理,不留 tests/ 残骸)。
    try {
      fs.writeFileSync(childPath, buildChild(groups[gi]));
      const c = parCheckChild(childPath);
      if (!c.ok) {
        try { fs.rmSync(childPath, { force: true }); } catch { /* 尽力而为 */ }
        resolve({ gi, code: -1, dur: 0, err: c.msg, out: '', timedOut: false, syntaxFail: true });
        return;
      }
      child = spawn(process.execPath, [childPath], {
        cwd: ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, MING_PAR_CHILD: '1' },
      });
    } catch (e) {
      try { fs.rmSync(childPath, { force: true }); } catch { /* 尽力而为 */ }
      resolve({ gi, code: -1, dur: 0, err: '子文件写入/spawn 失败(编排层异常): ' + String(e), out: '', timedOut: false, syntaxFail: true });
      return;
    }
    const watchdog = setTimeout(() => { timedOutG = true; killTree(child.pid); }, CHILD_TIMEOUT_MS);
    child.stdout.on('data', (d) => { out += d; if (out.length > 64 * 1024 * 1024) out = out.slice(-32 * 1024 * 1024); });
    child.stderr.on('data', (d) => { err += d; if (err.length > 64 * 1024 * 1024) err = err.slice(-32 * 1024 * 1024); });
    child.on('error', (e) => { err += `\n[orch] spawn error: ${String(e)}`; });
    child.on('close', (c) => {
      clearTimeout(watchdog);
      try { fs.rmSync(childPath, { force: true }); } catch { /* 尽力而为 */ }
      resolve({ gi, code: c, dur: (Date.now() - tg) / 1000, err, out, timedOut: timedOutG, syntaxFail: false });
    });
  });
  const workers = Array.from({ length: jobs }, () => (async () => {
    while (true) {
      const gi = nextGroup++;
      if (gi >= groups.length) break;
      const r = await runOne(gi);
      const { secs, durs, tot } = collect(r.out);
      const anomalies = [];
      const groupLabels = new Set(groups[r.gi]);
      for (const m of secs) {
        const lb = m[1];
        if (!groupLabels.has(lb)) { anomalies.push(`组${r.gi} 发出未知分节 @@SEC ${lb}`); continue; }
        if (secRes.has(lb)) anomalies.push(`分节 ${lb} 在组${r.gi} 重复上报`);
        secRes.set(lb, { passed: Number(m[2]), failed: Number(m[3]), dur: durs.get(lb) ?? null, group: r.gi });
      }
      if (r.timedOut) anomalies.push(`组${r.gi} 触发组级看门狗(30 分钟)已杀进程树`);
      // syntaxFail(写入/语法预检失败)时 code=-1 为编排层标记而非子进程真实退出码,细节已入 err 具名,不打泛化消息
      if (r.code !== 0 && !r.timedOut && !r.syntaxFail) anomalies.push(`组${r.gi} 子进程退出码 ${r.code}`);
      if (!tot) anomalies.push(`组${r.gi} 缺 @@TOT 总计行(子进程未跑完或崩溃)`);
      const missing = groups[r.gi].filter((lb) => !secRes.has(lb));
      if (missing.length) anomalies.push(`组${r.gi} 未上报分节: ${missing.join(' ')}`);
      groupStats.push({
        gi: r.gi, code: r.code, dur: r.dur, timedOut: r.timedOut, syntaxFail: r.syntaxFail,
        tot: tot ? { passed: Number(tot[1]), failed: Number(tot[2]) } : null,
        anomalies, err: r.err, nSections: groups[r.gi].length,
      });
    }
  })());
  await Promise.all(workers);
  // ---- 汇总:逐分节行(文件顺序,可 grep)+ 组状态 + 总计(口径与串行一致) ----
  const ordered = secIdx.map((s) => s.label);
  let tPassed = 0, tFailed = 0, anomalies = 0;
  parOut(`\n== 分节结果(${groups.length} 组并发 ${jobs};逐节行 = §<节> <耗时>s pass=<P> fail=<F> [组N]) ==\n`);
  for (const lb of ordered) {
    const r = secRes.get(lb);
    if (!r) { parOut(`§${lb} (未执行) pass=0 fail=1 [?]\n`); tFailed++; anomalies++; continue; }
    parOut(`§${lb} ${r.dur !== null ? r.dur.toFixed(1) + 's' : '(无计时)'} pass=${r.passed} fail=${r.failed} [组${r.group}]\n`);
    tPassed += r.passed; tFailed += r.failed;
  }
  parOut('== 组状态 ==\n');
  for (const g of groupStats.sort((a, b) => a.gi - b.gi)) {
    const totS = g.tot ? `${g.tot.passed} 通过,${g.tot.failed} 失败` : '(无总计)';
    parOut(`  组${g.gi}: exit=${g.code}${g.timedOut ? '(看门狗击杀)' : ''} ${g.dur.toFixed(1)}s ${g.nSections} 节 子进程总计 ${totS}${g.anomalies.length ? ' 异常:' + g.anomalies.join('; ') : ''}\n`);
    anomalies += g.anomalies.length;
  }
  // 子进程总计与逐节合计交叉校验(编排正确性自检;不一致 = 聚合异常)
  const gTot = groupStats.reduce((a, g) => g.tot ? { p: a.p + g.tot.passed, f: a.f + g.tot.failed } : a, { p: 0, f: 0 });
  if (gTot.p !== tPassed || gTot.f !== tFailed) {
    parErr(`[orch] 聚合交叉校验不一致: 逐节合计 ${tPassed}/${tFailed} vs 子进程总计 ${gTot.p}/${gTot.f}\n`);
    anomalies++;
  }
  const wall = (Date.now() - t0) / 1000;
  parOut(`\n并行总耗时 ${wall.toFixed(1)}s(墙钟)\n${tPassed} 通过,${tFailed} 失败\n`);
  if (tFailed > 0) {
    parOut('\n失败清单:\n');
    for (const lb of ordered) {
      const r = secRes.get(lb);
      if (r && r.failed > 0) parOut(`  - §${lb}(fail=${r.failed},组${r.group};子进程 stderr 见下)\n`);
      if (!r) parOut(`  - §${lb}(未执行)\n`);
    }
    for (const g of groupStats.sort((a, b) => a.gi - b.gi)) {
      if ((g.tot && g.tot.failed > 0) || g.anomalies.length) {
        parOut(`\n---- 组${g.gi} stderr(${g.err.split('\n').length} 行)----\n`);
        parOut(g.err.length > 20000 ? g.err.slice(-20000) + '\n(已截断,仅尾部 20000 字符)\n' : g.err);
      }
    }
  }
  if (anomalies > 0) parErr(`[orch] 编排异常 ${anomalies} 项(见上方组状态);编排失败按失败处理 → exit 1\n`);
  return (tFailed > 0 || anomalies > 0) ? 1 : 0;
}

function parFail(code, msg, hint = true) {
  parErr(`Error: ${msg}\n`);
  if (hint) parErr(`  Fix: 检查 tests/sections/manifest.json 的分节清单与 group 映射(以及 tests/run.mjs 文件头的组布局说明),使清单恰好覆盖全部分节。\n`);
  process.exit(code);
}

// v1.26.0(ADR-033 §12 A1):tree 的 14 个求值方法**已是生成器**(`*evalExpr` / `*callUser` /
// `*vecMethodImpl` …)。**白盒直调**必须先驱动 —— 直接把它当返回值用,拿到的是 generator。
// 本助手只服务测试写法(不挂起形态):驱动到完成取值;意外挂起即报错(该形态本不该挂起)。
const driveOnce = (gen) => {
  const r = gen.next();
  if (!r || r.done !== true) throw new Error('白盒直调意外挂起(该形态不应挂起;ADR-033 §4 生成器化)');
  return r.value;
};

secEndAll();
// T2.4 并行:子进程末尾补发末节 @@SEC 与总计行(编排器聚合依据;串行模式 PAR_CHILD=false 零输出)。
// @@SEC 为本节自身计数(passed-secP0);@@TOT 为子进程累计(与串行总计同口径)。
if (PAR_CHILD && secCur !== null) process.stdout.write(`@@SEC ${secCur} ${passed - secP0} ${failed - secF0}\n`);
if (PAR_CHILD) process.stdout.write(`@@TOT ${passed} ${failed}\n`);
process.stdout.write(`\n${passed} 通过,${failed} 失败\n`);
if (failed > 0) {
  process.stdout.write('\n失败清单:\n');
  for (const f of failures) process.stdout.write(`  - ${f.name}\n`);
  process.exit(1);
}


  // ---- §76-END
