# 变更记录（Changelog）

本文件记录 Ming 的版本变更摘要；语言面细节以 [GUIDE.md](GUIDE.md) 修订记录为准。
更早版本的逐版主题与测试数见 [README.md](README.md) 的“版本历史”表（[README.en.md](README.en.md) 为英文对应表）。

## [Unreleased]

- **P4-2 · 首个内存切片（未发布）**：`src/lexer.js` 运算符首/次字符分派表（去每 token slice 与死三字符 slice）+ per-Lexer 标识符/整数字符串驻留 + 仅含下划线才 `replace` + 冻结共享 `DEFAULT_INT_EXTRA`/`DEFAULT_FLOAT_EXTRA`（显式后缀独立对象）；`src/diag.js` 源码行缓存惰性化（缓存只存 raw `src`，首次文本诊断才切行并替换条目，JSON 不读缓存；覆盖语义修正原 first-write-wins：同名再 `cacheSourceLines` 现覆盖旧行缓存，利于 REPL/eval 重查同一路径新源码，`clearSourceCache` 同步清空/watch 失效保持）；`src/typestr.js` `resolveT` 容忍 null/undefined binds + `src/checker.js` `checkExprInner` 去每表达式 Map、105 行/109 处只读 `resolveT(..., new Map())` 省略 binds（unify/checkBinaryOp/typeStr 与写绑定路径保持真实 Map）。§161 追加 v161.5–v161.7（§161 4→7，套件 **2918→2921**，无新 §）；行为/诊断/AST/span/输出逐字节不变，零新诊断码/依赖，不改 `src/perf.js`/`tests/perf.baseline.json`；语料 check/fmt/lex+AST hash 一致、fuzz 0 分歧、parse 峰值 157.4–160.2→151.3–152.4 MB、1k Map 11,038→3,046；文档同步（GUIDE/docs/plan.md/plan.md/improvement-plan/README 三语/AGENTS §3）。
- **P4-0 · 性能/内存/体积基线 Stage 0（未发布）**：`ming perf` 6→16 指标（追加 `run_hello_rss_mb`/`check_cache_hit_ms`/`check_cache_hit_rss_mb`/`mcp_warm_ms`/`web_fib_kb`/`web_math_kb`/`aot_total_kb`/`aot_bytecode_kb`/`native_c_kb`/`native_exe_kb`；新 10 项仅趋势不入门禁，`PERF_GATE_CORE`/`PERF_GATE_EXTRA` 与 `ming-perf-baseline-v1` schema/顶层 7 键不变）；新增零依赖 `scripts/perf-mcp-driver.mjs`（MCP warm 计时）；缓存命中校验/构建类尺寸一次测量/native best-effort null/子进程 env 剥离；§145 25→33（套件 2910→2918）、`perf_trend` 自检 30→32；基线重生成 date 2026-12-28/ming 1.27.3（旧 6 项沿用上一基线值/阈值，未在本次重测；仅 peak_rss 248MB/限 323 为保守高态，新 10 项当次实测）；文档同步（GUIDE/docs/README/AGENTS/CHANGELOG）。

## [v1.27.3] - 2026-12-28

**P1–P3 批次 + 真实 CI 修复**（零新增诊断码，零第三方运行时依赖）：

- **P1 · CI 与测试基建**：CI 矩阵扩为 Node 18/20/22/24（Node 18 仅冒烟级兼容信号，已 EOL）；新增 `typecheck` job（固定 TypeScript 5.9.3，仅开发工具）、nightly 随机种子 job、`coverage` job（windows-latest + Node 24 插桩全量 + `tests/coverage_gate.mjs` 逐文件行/函数棘轮，不设容差）、`perf-trend` job（相对阈值 20% WARN + artifact）；`tests/run.mjs` 按 `tests/sections/manifest.json` 拆为 165 节/8 组 LPT 均衡（行为/编号/检查数不变）；新增 §161 性质测试（fmt 幂等/诊断保留/解析往返/运行确定性）；覆盖率基线按完整插桩实测刷新为 31 文件 91.5% 行 (27947/30536) / 93.3% 函数 (1807/1937)。
- **P2 · 元数据单源与安全边界**：`src/stdmeta.js` `STD_SURFACE`/`stdFunctionInfo` 单源视图 + `src/typestr.js` 叶子解环（§162 表面一致性守卫；`ming api` 输出逐字节不变）；fs 授权路径词法规范化（`\`≡`/`、`.`/`..` 折叠、目录自匹配、win32 ASCII 大小写、前导 `..` 不向上逃逸、C 显式长度防 NUL 截断；§164 interp/checker/C 三腿对齐；符号链接/junction/8.3 仍登记，ADR-038）；C net 授权门 parity（userinfo fail-closed / host+scheme 大小写不敏感）；exec allow 精确 argv 模板（兼容旧 legacy 基名）；非参数化效果「无界设计」明文 + M2008 锁定；MCP 加固旗标 `--timeout`/`--root`/`--no-exec`（`--root` 仅工具参数路径围栏非 OS 沙箱；`tests/mcp_test.mjs` 103 项）。
- **P2 · 标准库与多引擎扩面**：`Map[K,bool].add(k)`/`remove(k)` 便利 mut 方法（§165）；wasm `std.math` 补全 `min`/`max`/`pi`/`e`（22→26 imports，`--strict-wasm` 无回落）；C 后端 C 面发射表由 `STD_SURFACE.c` 派生（输出/C1 不变）；C 静态子集新增局部 `Vec[str]`（标注/空与非空字面量/push/join + 值位 `str(x)`，§166；get/for-in/下标赋值/其他 mut/函数签名仍具名 C1 拒绝）；支持矩阵扩至 25 形态 × 5 列 = 125 格。
- **P3 · 产品化与裁决**：P3-A 静态 playground 生成器（`scripts/build-playground.mjs`，`--target web` 预编译 4 个策划示例，自包含离线；`tests/playground_test.mjs` 88 项）；P3-C 参考评测报告可复现（`scripts/eval-reference.mjs` + `docs/eval-reference-report.json`，6 个参考任务确定性自检，**非外部模型评测**；`tests/eval_reference_test.mjs` 47 项）+ `docs/eval-protocol.md` §11 外部 agent 运行 playbook；P3-B 发布包完整性/`SHA256SUMS`/npm 未发布状态/跨编译与 SEA 分发限制文档；P3-D 极简零依赖 VS Code 扩展脚手架（离线协议桥 + mock 宿主，`tests/vscode_ext_test.mjs` 61 项；**真实宿主未验证、未打包 `.vsix`、未上架 Marketplace**）；P3-E ADR-037 M0 裁决（方向批准、语法暂缓 sidecar-first、**M1 未开始**）+ ADR-038 符号链接策略裁决（保持词法授权 + 文档化残余；**P2-3a2a lstat parity 待做**）；`docs/known-defects.json` 15→18 项（open=2 fixed=6 documented-limit=6 deferred=2 wontfix=2）。
- **真实 CI 修复**：`bin/ming.js` 退出前 `__flushAndExit` 排空异步管道 stdout/stderr（macOS 管道截断）；§154 `fs.realpathSync` 规范化（macOS `/var`→`/private/var`）；覆盖率基线刷新；§124 v124.9 浏览器冒烟放宽重试/超时（`--retries 3 --timeout 30000 --nav-timeout 45000`）与 `coverage.mjs` 失败 tail 诊断放大。
- **发布同步**：`package.json` / `bin/ming.js` VERSION / `GUIDE.md` 头部 → 1.27.3；README 三版当前版本/更新摘要/版本历史/覆盖行（2910 项，§1–§166）；`AGENTS.md` §1/§3/§10（160 行）；`docs/plan.md` §33 发布记录；`docs/threat-model.md` 范围与 §7 修订行；`docs/improvement-plan.md` 发布状态；`docs/coverage-baseline.md` 状态行（覆盖率基线口径：commit `6701334` 全量实测，已含本版 P1–P3 `src/` 改动，baseline JSON `version: 1.27.2` 作实测标记保留；发布准备提交未改 `src/`，数字对 v1.27.3 HEAD 有效，不伪造新覆盖率数字）；`docs/support-matrix.md` 重生成（v1.27.3）；`docs/eval-reference-report.json` 重生（tool.version 1.27.3）与 `docs/eval-reference.md`；`docs/mcp.md` 版本示例 1.27.3；`tests/perf.baseline.json` `ming` 元数据 1.27.3；`tests/eval-corpus/README.md` 工具链版本；`docs/known-defects.json` `updated` 2026-12-28。
- **验证（本发布准备阶段）**：`node bin/ming.js version` = `Ming v1.27.3`；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 18 items ✓；`node tests/coverage_gate_test.mjs` 49/49；`node tests/eval_reference_test.mjs` 47/47；支持矩阵 25×5=125 格 `pass:true/failCount:0` 且 `--write` 幂等；`node --check` 触碰 JS 通过；`git diff --check` 干净；`AGENTS.md` 160 行 / `docs/quickref.md` 400 行。全量回归 `tests/run.mjs --parallel` **2910 项**/§1..§166 由控制器在发布门禁中重跑；本发布准备提交不改 `src/` 语义、不新增测试/诊断码、不 tag/push。
- **诚实边界（未实现/外部推进）**：ADR-037 M1 未开始；P2-3a2a lstat parity 未实现（仍为 known-defects `fs-rm-rf-symlink-lstat` P1 deferred）；外部 LLM/agent 评测、R-21 第三方采用、npm 实际发布、Marketplace 上架、托管 playground 部署与真实 VS Code Extension Host 验收均未执行/待外部推进。

## [v1.27.2] - 2026-12-27

**P0 批次（patch）：正确性修复 + 已知缺陷台账 + 文档/治理门禁**（零新增诊断码，零第三方依赖）：

- **R2 · Map 整数键类型保真**：Map 值携带键类型标签 `__keyTy`，`keys`/`values`/`items`/`debugStr`/`for-in` 的整数键显示为整型并保留窄键位宽/符号（`Map[u8,str]` → `{1: "a", 200: "b"}`；`Map[u8,str]` 键算术按 u8 溢出 M4002、`Map[u64,str]` 不误溢）；`Map[f64,*]` 整值键仍为浮点 `{1.0: "a"}`；>2^53 大 i64 键保持精确；wire/AOT 产物携带可选 `kt` 字段使 `ming build` 常量 Map 与 `spawn`/`serve` 跨任务保型，旧 wire/旧产物缺省保持旧启发式；`Set-on-Map[i64,bool]` 纳入承诺（裁决见 `docs/adr-036-std-expansion.md` §8；§158 11 条）。
- **#77 · 模块 const 分配计费与 tree 对齐**：编译期按 const 所有者捕获 `constBilling` 事件序列，VM 在首次 `OP.CONST` 物化时按序重放到同一 `chargeAllocBytes` sink（每 owner 一次，未用 const 不计费）；覆盖字符串拼接/嵌套拼接/`const→const` 依赖/Vec 等通用 const 分配；`--max-alloc` 与 `--mem-report` 在 tree / `--no-wasm` / 默认（VM+wasm）三腿同判；优化器对带计费池下标跳过折叠/裁剪/窥孔/传播；AOT artifact additive `constBilling`（旧产物兼容）（§160 12 条）。
- **已知缺陷机器可读台账**：新增 `docs/known-defects.json`（schema `ming-known-defects/1`，15 项）与校验器 `tests/known_defects.mjs`（`node tests/known_defects.mjs`；`docs_check` 第 10 项复用；§159 5 条）；过期"未修"条目 #58（§90 v90.11/v90.12；JS 引擎 v0.64 已修，cc 侧残留 v0.83 收口）与 #93/#94（§115 v115.34–v115.40；v1.02.5）订正为已修回归锚；`docs/threat-model.md` §4.1 与 `docs/plan.md` §5.1 状态注记同步。
- **支持矩阵与文档门禁**：`docs/support-matrix.md` 重生成到当前版本（105 格与 EXP 一致）；`docs_check` 新增支持矩阵新鲜度断言（第 11 项）；`docs/coverage-baseline.md` / `docs/bench-vs-baselines.md` 加 `状态：历史快照` 标注、`docs/plan.md` 头部版本与计划归位（第 12 项）；`docs/improvement-plan.md` 入库；`docs_check` 26 → 30 项断言。
- **开源治理与包元数据**：新增 [SECURITY.md](SECURITY.md)、[CONTRIBUTING.md](CONTRIBUTING.md)、本文件；`package.json` 增加 `files`（含治理文件）、`repository`、`homepage`、`bugs`、`keywords`（不新增依赖）；README 三版补充治理链接与 `docs/improvement-plan.md` 链接；`docs_check` 第 13 项断言。
- **发布同步**：`package.json` / `bin/ming.js` VERSION / `GUIDE.md` 头部 → 1.27.2；README 三版当前版本/版本历史/测试计数（2840 项，§1–§160）；`AGENTS.md` §1/§3/§10（160 行）；`docs/threat-model.md` 修订行；`tests/perf.baseline.json` `ming` 元数据 1.27.2；`docs/known-defects.json` `updated: 2026-12-27`。
- **验证**：`node tests/run.mjs --parallel` **2840 通过 / 0 失败**（4 组 exit 0，160 节，§158 11/11、§159 5/5、§160 12/12）；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 items ✓；`node tests/support_matrix/run.mjs` 全格与 EXP 一致；fuzz 三种子（44044/777/20261）×40 0 分歧；`proof_fuzz --count 100` 0 误报；`scripts/verify-proof.mjs --json` ok:true；`node bin/ming.js version` = `Ming v1.27.2`。

## [v1.27.1] - 2026-12-19

**v1.27.0 后累积发布（安全修复 + 验证基建 + 热点下沉）**：

- **N-1 安全修复**：`net(host=...)`/scheme 重定向逐跳复核（直连手动跟随 ≤20 跳 / 代理 ≤6 跳；userinfo fail-closed；跨 origin 剥离 Authorization/Cookie/Proxy-Authorization；§150 43 条回环回归；v1.27.0 已知边界关闭）。
- **验证深度定向交付**：`ming check --contract-coverage` 契约覆盖率（§151 24 条；只统计 requires/ensures 声明，非证明）；`scripts/verify-proof.mjs` 外部证明验证入口（§152 7 条；cert_check + z3_check + Python verify_cert，z3/python 缺失时 skipped）；`docs/rattle-followup-eval.md`（4–6 评估）。
- **热点下沉**：C 资格扩面（空 `Vec[i64]` 字面量 → 动态 push 循环可 AOT，§153 10 条）；`ming build --target native` 静态子集 AOT（§154 22 条；与 `ming cc` 同一 C 发射单源；不支持形态具名 `C1`，非全语言 JIT；`docs/native-target.md`）。
- **同版本追加 · LLM 研究支持 M1–M3**：`scripts/eval.mjs`（§155 22 条；`--task/--suite/--compare`，确定性报告 `ming-eval-report/1`，`effects --json` 门禁、预算门禁）、`scripts/llm-cassette.mjs`（§156 23 条；`host fn` 录制/回放，`ming-llm-cassette/1`）、`tests/eval-corpus/` 6 任务与 `--compare`（§157 12 条；`ming-eval-compare/1`）；协议 `docs/eval-protocol.md`（§155–§157 共 57 条；发布时总 2812 项/§1–§157）。
- **文档**：`docs/threat-model.md`、`skills/ming/SKILL.md`、`docs/contract-coverage.md`、`docs/rattle-followup-eval.md`、`docs/native-target.md` 等同步。
- 诚实边界：VM 微优化仍 1.26x（未达 10×）；native 仅 C 静态子集（单机微基准非泛化承诺）；SEA 下 `perf` 不支持；威胁模型非形式化证明。

更早版本（v1.27.0 及之前）见 [README.md](README.md) 版本历史与 [GUIDE.md](GUIDE.md) 修订记录。
