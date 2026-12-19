# Rattle 后续 4–6 项评估：验证深度、性能路线、线性资源（2026-12-19）

> **基线**：HEAD `9d63008`（v1.27.0 + N-1 修复），2026-12-19 · Node v24.11.0 / Windows（`win32-x64`）· 契约见 `plan.md` §30.3。
> **范围**：只落盘评估。**本评估不改语义、性能或资源代码，不新增诊断码/关键字/协议字段**；第 4 项的两件定向交付（`--contract-coverage`、`scripts/verify-proof.mjs`）由同批实现，本文只引用与评估。
> **一句话**：4 = 做契约覆盖率 + 外部验证脚本，不做证明助手化；5 = 评估校准路线，不改性能代码；6 = 维持 ADR-035 `Defer`，不默认线性化、不新增关键字。

---

## 摘要（先看裁决）

| # | 议题 | 裁决 | 理由（详见对应节） |
|---|---|---|---|
| 4 | 验证深度 | **做定向交付，不做证明助手化** | 现有 QF_LIA 边界证明面窄但诚实；数组内容性质（排序/去重）与循环不变量自动推断缺理论/量词/归纳与不变式推断，且协议冻结面不可静默扩展。本批补「覆盖率指标 + 外部复核入口」，不扩证明器。 |
| 5 | 性能路线 | **只评估，不改性能代码** | 语义等价 JS VM 微优化核心 5 项几何平均 ≈1.26x、CLI 端到端（5 个核心基准）1.03–1.29x（字符串 1.02x 属噪声，不计入），离 10x 远；数量级路线是 ①扩大 wasm/C 资格面 ②`--target native` 静态类型子集 AOT ③tree/VM 保持语义 oracle/回退；SEA 不解决热路径。 |
| 6 | 线性/资源 | **维持 ADR-035 `Defer`** | Rattle 式「linear 默认 + 显式 Drop/Copy」与 Ming 值语义深拷贝 P7、既有示例/测试、运行时机理不兼容；不默认线性化、不新增关键字。若未来重启，仍是 opt-in 不透明句柄 + 显式 `close`/`detach`、不引入 RAII/借用检查器。 |

---

## 4. 验证深度（第 4 项）

### 4.1 现有 QF_LIA 边界证明能做什么、不能做什么

证明器是**限定子集**：线性整数算术的差分约束求解（`src/prover.js`），不是通用 SMT 前端。义务模型见 [`docs/proof-protocol.md`](proof-protocol.md) §1：

- **采集门槛**：函数带 `requires`、有非 `mut` 的 `Vec[i64]` 参数、索引点位于直线体或干净的范围 `for` 循环体内。
- **义务内容**：对线性索引 `i` 证明两方向 `0 <= i`（low）与 `i < len$<基名>`（high）；假设集 `H` = `requires` 的线性叶子合取（⊕ 范围 for 的 `lo <= i$<n> < hi`）。
- **三态**：两向 proven → `proven`；任一方向 refuted → `violated`（M3045）；其余 → `unproven`（默认静默，`--warn-unproven-index` 下 W3105）。

**边界（`docs/proof-protocol.md` §7，如实、不夸大）**：`while`/`loop`、分支之后的义务、嵌套 for、脏循环一律静默放弃；for 的 iter 非 Range / 区间不可线性化、`||`/`!=`/非线性叶子、索引表达式不可线性化、`mut` Vec 参数、非 `Vec[i64]`、别名重绑定、本地函数都不在证明面；requires 自相矛盾或变量总数 > 12 时整函数放弃。**「义务未采集 ≠ 已证明」**；`proven` 只报告，不消除运行时 `M4003` 边界检查。

[`docs/verdict.md`](verdict.md) §1 把同一口径写进裁决协议：`proven` **只表示 checker 已采集的 QF_LIA Vec 索引边界义务**，不消除运行时检查，也不代表终止性、资源上界、一般功能正确性、运行时内存安全、外部实现正确性或硬件/JS 运行时正确性；`requires`/`ensures`/`invariant` 等其它性质不进入 `obligations`（`docs/verdict.md`:150）。

**可独立复核的证书**（`docs/proof-protocol.md` §10）：`--proof-format cert` 给出整数算术（负环/Farkas 型）证书——存在非负整数 λ 使 `Σ λ_i c_i = 0`（逐变量恒等）且 `Σ λ_i K_i < 0` ⇒ 编码后的约束集在整数域不可满足。覆盖**不承诺**：只覆盖已采集义务中「判定来源为单一负环」的 `proven` 方向，其余 `proven` 形态具名 `; 无证书:<原因>`。有效性按 §10.7 只证「编码后约束集不可满足」，**不证** AST→线性形式的忠实性、线性形式→文本渲染、约束→引用、源码→义务、运行时安全。

**测试证据（现有）**：

| 脚本 | 角色 | 关键事实 |
|---|---|---|
| `tests/proof_fuzz.mjs` | 静态证明模糊器：proven 时运行时必须安全；violated 时反例须真实成立（独立线性求值器，不 import `src/prover.js`）。模式 1/2 + `summaries` + `loops`（范围 for 内 `buf[i]`，含「while → 放弃」等静默语料） | 是差分/反例证据，**不是**语义证明；fuzz 绿 ≠ 证明器覆盖全。 |
| `tests/z3_check.mjs` | 三层：A 生成 + 结构断言；B 9 语料 SMT-LIB fixture 逐字节比对（先于 z3 探测）；C z3 逐块消费对照 | z3 不可用打印跳过行 exit 0；fixture 通过只证明输出确定性，不证明内部判定正确。 |
| `tests/cert_check.mjs` | 证书独立参考检查器：A 结构/负例；B 7 语料 `cert_fixtures/` 黄金；C 从 SMT 脚本**重算**归一与恒等式、`uses_goal` 机械对应 | 与实现同仓、共享语料；**不重算 `vacuous`**、不核文件节路径、不覆盖源码→约束。 |

### 4.2 为什么数组内容性质（排序/去重）与循环不变量自动推断不在本批

1. **理论面缺口**：排序/去重是**序列/数组内容**上的性质（元素多重集、相对顺序），需要 theory of arrays / sequences（或等价的带量词编码）；Ming 的 SMT 面固定 `(set-logic QF_LIA)`、无量词、无数组/位运算/浮点（`docs/proof-protocol.md` §3.2）。当前内部差分编码只接受系数 ±1、双变量一正一负（x−y 形态）的约束（§6.3），更无法表达「对所有下标 j<k 有 a[j] <= a[k]」或「不存在重复元素」。
2. **循环不变量缺口**：即使有数组理论，还需要**归纳**与**不变式推断**：从「循环体保持某不变量、初值满足、终止时导出后置条件」推出排序/去重结论。当前证明面只对干净范围 for 的区间做线性边界，没有循环 invariant 义务类型；今天语言里的 `invariant` 只是 **struct 字段**的运行时契约（构造后与 mut 方法退出后检查，M3040/M4015），**不是**循环不变式注解。
3. **协议是冻结面**：SMT 结构不变式与 `solver_status` 值域冻结（§5）、证书判据与引用规则冻结（§10.2–§10.4）。扩理论、扩 `set-logic`、扩证书判据都是**破坏外部消费者假设**的变更，必须走版本化（协议/`manifest_format` 升版 + 文档 + 测试），不能在评估批里静默扩展。
4. **自动推断是研究性工作、有 soundness 风险**：不变式自动推断会产生误报（把不成立的性质当不变量）与漏报/不终止，需要健全性论证与反例独立验证；在缺少理论支撑时直接做，会把「保守放弃」变成「可能误证」，违背「只承诺测过的 / 不夸大」的仓库纪律。
5. **更现实的替代路径**（未来候选，本批不做）：**显式循环 invariant 注解**（用户写、检查器只验证，而非自动推断）+ 新 obligation 种类 + 外部 SMT/Why3 级验证（可先以旁路工具消费注解、不改变冻结的 QF_LIA 脚本）；前提是先把覆盖率指标与外部复核入口补齐。这个顺序是「先量覆盖面、先让外部可复核，再谈扩理论」，避免在没有度量与独立检查的情况下扩大证明器承诺。

### 4.3 本批已交付的定向能力（不把覆盖率当证明）

- **`ming check --contract-coverage`**（规范见 [`docs/contract-coverage.md`](contract-coverage.md)）：统计本次 check 实际解析出的模块中有函数体的 `FnDecl`（顶层/impl 方法/本地函数）是否声明了 `requires`/`ensures`；`extern fn`/`host fn`/trait 无体签名不计入；不完整检查时 `complete:false` 且仍列已加载 AST（可能遗漏）。**覆盖率只统计源码中 `requires`/`ensures` 的声明，不代表契约充分、正确、被证明或运行时正确**；`not_claimed` 恒含该声明与未加载模块提示。这是「度量盲区」的指标，不是新的验证器。
- **`scripts/verify-proof.mjs`**（见 [`docs/proof-protocol.md`](proof-protocol.md) §11）：零依赖的外部 SMT/证书检查可复现入口——依次跑 `tests/cert_check.mjs`（必须）、`tests/z3_check.mjs`（fixture 黄金必须，Z3 可选）、Python `examples/consumers/verify_cert.py`（7 个证书自洽 + `proven`/`loop` 两对同源脚本对照）。可选工具缺失记为 `skipped` 不失败。配对陷阱见 [`examples/consumers/README.md`](../examples/consumers/README.md)：`multifile.cert` 与 `multifile.smt2` **不是同一语料**，不得硬配。

---

## 5. 性能路线校准（第 5 项）

### 5.1 已测数字（仓库证据；本批未重跑全量 bench）

| 证据 | 日期/环境 | 数字（照录） |
|---|---|---|
| [`docs/vm-optimization.md`](vm-optimization.md) §4.1 | 2026-12-18，Windows / Node v24.11.0，同机交替 A/B，进程内 `--no-wasm` | fib 1.40x、循环 1M 1.07x、循环 5M 1.09x、拷贝密集 1.25x、HOF 链 1.37x、闭包 1.24x；**5 个核心基准中位加速几何平均 ≈1.26x**；字符串构造约 1.0x（噪声/非本批收益） |
| 同上 §4.2 | 同日，CLI 端到端（含启动/解析/检查/编译，高负载） | fib 1.03x、循环 1M 1.03x、拷贝 1.13x、HOF 1.29x、闭包 1.23x → **5 个核心基准 1.03–1.29x**（字符串 1.02x 属噪声，不计入） |
| 同上 §5 | 同一 profile | 剩余成本 30–67% 在 `execLoopCore` 逐指令分派，8–21% 在 GC；结论：**语义等价 JS VM 微优化不可达 10x** |
| 同上 §6 bench 表 | 同机共享负载单次运行（信息性） | fib(24)：tree 895ms / vm 272ms / cc 32.27ms；循环 100 万：932 / 389 / 31.08ms；多数矢量/HOF/拷贝项 cc 列为「—」（不达资格） |
| [`docs/sea.md`](sea.md) §8 | 2026-12-18，Node v24.11.0 win32-x64，15 次交替采样中位 | `version` 356.1 vs 357.3ms（−0.3%，基本持平/噪声）；`check` 小型 343.0 vs 352.3ms（−2.6%）；`run hello` 423.8 vs 466.8ms（−9.2%）；**SEA 仍是 Node 运行时**，无 code cache 时 `version` 慢 18.0%；冷解包多约 0.7–1.0s；SEA 下 `perf` 不支持 |
| `tests/perf.baseline.json`（**实际文件读数**） | date 2026-12-19，node v24.11.0，ming 1.27.0，`quick:false` | `node_boot_ms` 109.7、`startup_ms` 128.8、`startup_overhead_ms` 19.1、`check_50k_ms` 470、`run_hello_ms` 189.3、`peak_rss_mb` 248；预算/上限：165 / 194 / 29 / 705 / 284 / 323 |
| `tests/bench.baseline.json`（实际文件读数；回归锚，信息性） | 2026-11-19（v0.91.0，2026-11-20 刷新版；整进程墙钟 min-of-3） | fib(24)：tree 235 / vm 100 / cc 10.67ms（`ccPerVm` 9.3）；循环 100 万：288 / 197 / 14.62ms（`ccPerVm` 13.5）；高阶方法/词频/HOF 链等 `ccMs:null`（不达 cc 资格） |
| 本评估实跑 `node bin/ming.js perf --quick --json` | 2026-12-19，Node v24.11.0，`quick:true`（单次取样，噪声大，非门禁） | `node_boot_ms` 168.8、`startup_ms` 162.5、`startup_overhead_ms` 0、`check_50k_ms` 563.9、`run_hello_ms` 226.8、`peak_rss_mb` 247.9；`date` 2026-12-19，`gate:null` |

> 说明：`plan.md` §30.3 正文里的「startup≈133.8ms、check 50k≈464.2ms、run hello≈212ms、RSS≈247.5MB、node boot≈134.9ms」是旧快照的近似值；**当前 `tests/perf.baseline.json` 实际内容以本表为准**（上面的数字是逐字段读文件所得）。快速单次测值与 baseline 的 full 口径（3 次取样）不可直接比较，仅示意本机当前量级。
> `docs/bench-vs-baselines.md` 的跨语言表采集于 2026-11-20（v0.92 数据口径，报告注明是快照非承诺）：如 HOF 链慢 Node 21–31×、json 项与引擎档位无关；它与 `tests/bench.baseline.json`（2026-11-19，v0.91.0，tree/vm 整进程墙钟 + cc 腿）口径不同，不能与 `perf.baseline.json` 混用。

### 5.2 校准：固定开销 vs 热路径

- **固定开销**：CLI 端到端被 Node 启动、模块加载、lexer/parser/checker/compiler 支配（`perf.baseline.json` 里 `startup_ms` 128.8ms、`run_hello_ms` 189.3ms、`check_50k_ms` 470ms、`peak_rss_mb` 248 就是这条路径的现行基线）；`docs/vm-optimization.md` §5 明确「CLI 端到端还受固定开销支配，10x 端到端需要检查缓存、AOT/SEA 等，而非 VM 单点」。
- **热路径**：剩下的 `execLoopCore` 逐指令分派 + 每次值对象/帧分配 + GC，是 JS 解释器结构成本。VM 微优化已经把局部收益拿到 1.26x 几何平均，继续微调只能换来噪声级增量；要数量级必须**减少执行的指令数/消除分派**（wasm/C 下沉或 JIT/AOT）。
- **结论**：**停止堆语义等价 JS VM 微优化**；现有 VM 保持为语义参考实现与回退路径，不把工程预算继续投在 JS switch 分派的小修小补上。SEA 只改善启动/加载的固定开销（且 `run hello` 仅约 9%），**不解决热路径**。

### 5.3 数量级路线（优先顺序、前置、门禁、回退）

1. **① 扩大 wasm/C 资格面（先做）**
   - 现状：资格分析**单一事实来源**是 `src/wasm.js` 的 `WasmCompiler.analyze()` / `isEligibleShape`（导出 `analyzeEligibility`，`src/cbackend.js:46` 复用；wasm 路径不传扩展旗标=严格，C 后端按 C1/C2/C3 旗标放行）。
   - 证据与缺口：`docs/support-matrix.md` 的表头是 **2026-11-30 用 v1.14.0 生成的文档快照**（21 形态 × 5 列 = 105 格：✅ 57 / ⛔ 23 / ☠️ 25 / ↩️ 6 / – 0），**早于 v1.15–v1.27**；本评估于 2026-12-19 以 v1.27.0 只读重跑 `node tests/support_matrix/run.mjs --json`（不 `--write`）：**105 格全部与 EXP 相符**（`pass:true` / `failCount:0`，格数统计相同），说明这 21 个探针的当前行为未漂移，但矩阵只覆盖这 21 形态、未纳入 v1.15–v1.27 新面。`AGENTS.md` §9 的「剩余守护」也是历史记录，以 `src/wasm.js` 实际代码与 `--strict-wasm` 实测为准，不照抄。`tests/bench.baseline.json` 显示多数 Vec/HOF/拷贝项 cc 不达资格，是最大一片待扩面。
   - 前置：先刷新支持矩阵与 `EXP`（任何行为变化必须显式重测同步）；新增形态或资格规则要有正/负例与 `--strict-wasm` 不回落断言；保持资格单源（不要出现 wasm 与 cbackend 两份规则）；差分 fuzz 0 分歧、`tests/bench.mjs` 信息性基线不倒退（cc/vm 加速比回退 >20% 会 WARN）。
2. **② `--target native` 静态类型子集 AOT（第二步，需单独立项）**
   - 命题：对可静态确定的类型子集，复用 `src/cbackend.js` 的 C 代码生成，调用 gcc/clang 产出真实原生可执行文件；入口为 `ming build --target native`（**当前不存在**——`ming build --target` 今天只接受 `web`，现有 `ming cc` 是「C 后端编译单文件」而非项目级 AOT 目标）。
   - 前置：①资格分析单源与静态子集定义明确（哪些形态进子集、其余具名拒绝或回退）；ABI 与 panic 对齐（C 侧只复刻 panic 首行是既有登记口径，子集内须与 tree/VM 首行/退出码对齐）；支持矩阵与 bench 门禁覆盖；**可回退**（未覆盖形态回退字节码/VM，不静默降级）；跨平台工具链探测沿用 `ming cc --target` 的既有优先级与具名错误。
   - 收益预期：`docs/vm-optimization.md` 的 bench 表已显示同一批程序 cc 比 vm 快约一个数量级（如 fib 272→32.27ms、循环 389→31.08ms，但该表是共享负载单次运行、cc 仅对有资格项有效），这是数量级路线的现实依据；**本批未实现任何 `--target native` 代码**。
3. **③ tree / VM 保持语义 oracle 与回退（始终）**
   - 三/四引擎差分合同不变：tree 是参考实现，VM 是默认回退与语义 oracle；wasm/C 扩面与 AOT 不得改变可观察行为（诊断、panic 首行、退出码）。

**优先顺序与触发条件**：先 ①，待资格面/支持矩阵/bench 与差分门禁稳定后，再评估 ②（需独立立项）；若某个具体用户场景的固定开销/热路径被量化证明是采用障碍（带最小复现与 profile），再优先对应一项；③ 始终保留。

**本批未做（评估批基线 7c6bd58）**：未改 `src/vm.js`/`src/interp.js`/`src/wasm.js`/`src/cbackend.js`/`src/perf.js` 等任何性能代码；未实现 `--target native`；未新增基准或刷新 baseline；除上表 `perf --quick` 单次实测外未重测，其余数字均引自仓库既有文档/文件。

> **后续更新（同日晚些，`plan.md` §31）**：`ming build --target native` 初始版本已交付（[`docs/native-target.md`](native-target.md)；C 静态子集、不支持具名拒绝、非全语言 JIT）；`src/cbackend.js` 同时扩面：空 `Vec` 字面量（动态 `Vec[i64]` push 循环进入 C 子集，§153/§154）；`Vec[u8]` let 标注曾尝试扩面，但独立审查实测 u8 元素算术在 C/native 按 i64 静默执行（`[200,100]` 加法输出 300 vs tree/VM M4002），**已回退为 C1 拒绝**并加负例；容器 `==`/`!=` 改为具名 C1 拒绝（此前 `--emit-c` 输出非法 C）。五个 O0.2 bench 程序此前实测 `--strict-wasm` 已全过（`src/wasm.js` 未改）。本评估中「当前不存在 / 本批未实现」的表述均指评估批基线；交付状态以 `plan.md` §31 与 `docs/native-target.md` 为准。

---

## 6. 线性/资源：Rattle 对照（第 6 项）

### 6.1 Rattle 的设计要点（二手对照，不编造细节）

按维护者对照口径，Rattle 的设计取向是「**linear 默认 + Drop/Copy 显式**」（线性约束默认生效，`Drop`/`Copy` 需显式声明）。本评估只引用这一取向做对比，**未对 Rattle 做源码级复核**，不对其规则细节（何时可 `Copy`、`Drop` 的具体形式等）作断言；实现细节以原项目为准（与 ADR-035 对 Pomar 的二手对照口径一致）。

### 6.2 Ming 的现状：值语义深拷贝 + 三种相邻先例

- **P7 值语义**（[`docs/stability-contract.md`](stability-contract.md) P7）：赋值/传参/返回/闭包捕获/集合元素存入一律深拷贝，程序不存在两个名字共享同一可变结构；并伴随确定性（求值顺序、Map 插入序）与 panic 首行合同。这是 1.0 承诺面，不能静默改变。
- **既有先例**（[`docs/adr-035-linear-resources.md`](adr-035-linear-resources.md) §1.2）：
  - `Join[T]`：只做**存储禁入**（M3034），不检查路径完整（可丢弃句柄、可复制别名、二次 join 运行时 `Err`）；`sync scope` 是自动 join 的作用域语义，不是通用析构。
  - `Slice[u8]`：块内线性只读视图（M3051 禁逃逸），没有「消费所有权」概念。
  - 宿主 `Future`：`main` 返回时未消费 → 运行时 M4026，只覆盖宿主 Future 的未消费。
  - 结论：**没有**一种同时具备「路径完整 + 使用恰好一次 + 显式泄漏」的通用合同；当前标准库也没有需要显式 close 的长生命周期句柄（`std.fs` 17 个一次性内建、`std.net` 无 `Conn` 类型/句柄）。`own` 今天是合法标识符；`Join[T]` 已在用，改造成「必须消耗」会破坏 P1 已接受程序。
- **ADR-035 裁决**：`Defer`（推迟，不是永久否决）；若做，目标形态是**不透明句柄类型本身是线性**（不新增 `own` 关键字）、`Option`/`Result` 是唯一允许承载的包装、显式 `close`/`detach`（`detach` 是唯一被认可的泄漏）、**不做 RAII/defer/借用检查器/生命周期**、panic 路径豁免、解析/检查/运行时/引擎边界按 §3–§6 合同。

### 6.3 为什么不能照搬 Rattle

1. **move 语义破坏 P7**：P7 承诺赋值/传参/返回/闭包捕获/集合存入全部深拷贝，大量示例、自举工具与测试依赖「复制后仍可独立使用」。把默认语义改成「移动后原名字失效」或「必须显式 Copy」会缩小 P1 接受集、改变既有合法程序的可观察行为，属于承诺面破坏性变更（须走 §4 弃用流程，且不是本批预算）。
2. **深拷贝模型下「线性」不自然**：深拷贝下每个绑定天然拥有独立副本，资源句柄若遵循深拷贝会复制出两个 fd/连接（双 close/use-after-close），所以资源必须是显式的值语义例外（ADR-035 §3.2 的 move-only 身份值）；这只适合作为少数 std 句柄的 opt-in 例外，不适合作为全语言默认。
3. **保证的机理不同**：Rattle 的保证依赖其 MIR 层的证明/硬件模型；Ming 的保证是**类型检查 + 运行时状态机 + 三/四引擎差分 + 验证工件**。照搬语法而没有同等级的证明/运行时支撑会得到「看起来线性、实际可泄漏/可双 close」的假保证；ADR-035 选择把规则写进 checker、运行时状态机只做防御（双 close/已关后使用返回 `Result` 的 `Err`），并保留具名拒绝/回退而非静默错译。
4. **现有兼容性代价**：新增关键字（如 `own`）会与合法标识符冲突（`let own = 41` 今天可运行）；把 `Join` 改成必须消耗或改 M3034 码义都违反 P1/P4；这些在 ADR-035 §3.1/§3.5/§8 Q5/Q6 已有裁决。

### 6.4 结论与重新评估触发条件

**维持 ADR-035 `Defer`：不默认线性化、不新增关键字、不改 Join/Slice/宿主 Future 既有行为。** 若未来重启，仍按 ADR-035 的 opt-in 路径：**不透明句柄类型线性 + 显式 `close`/`detach` + 不引入 RAII/借用检查器**，并且「需求 → API 设计 → 同一版本内交付线性合同与实现」，不能先发布无静态关闭保证的句柄 API（之后收紧是破坏性变更）。

**重新评估的触发条件**（对齐 ADR-035 §2.4，需同时满足）：

1. **具体需求证据**：至少一项标准库/用户场景需要**长生命周期**句柄且 `read_bytes_range` 类分段一次性 API 不够（最可能是 `std.fs.File` 的流式读/写、随机 seek、长连接 `Conn`），并记录最小用例与现有替代方案的缺口。
2. **API 范围获独立批准**：针对该句柄的 std API ADR/设计接受「构造返回 `Result[File, str]`、操作借用、`close`/`detach` 显式消耗、类型获取路径」，并明确 `Option`/`Result` 线性载荷例外与 P7 注记。
3. **维护者裁决** ADR-035 §8 的关键问题（Q3/Q4/Q5/Q7/Q9/Q10 等）。
4. **验收资源就绪**：路径敏感检查、正/负例、tree/VM 差分、C/AOT 边界、独立审查与回归预算可承担。

**本批未改**：任何线性/资源代码、`src/checker.js`/`src/interp.js`/`src/diag.js`/`std` 签名、`Join`/`Slice`/宿主 Future 行为、诊断码、语言关键字/语法均未改动。

---

## 7. 边界声明

- 本评估**只新增/修改文档**：`docs/rattle-followup-eval.md`（本文件）、`docs/adr-035-linear-resources.md` 末尾补充小节、`docs/proof-protocol.md` 追加 §11；**不改任何代码、测试、运行时/编译器/证明器实现，不改语义、性能、资源行为**，不 commit。
- 本文的「做/不做」是**评估与路线建议**，不构成已交付能力；`--contract-coverage` 与 `scripts/verify-proof.mjs` 的交付以同批实现与 `docs/contract-coverage.md`、`docs/proof-protocol.md` §11 为准。
- 数字均为仓库既有实测/文件读数或本评估明确标注的轻量实测（`perf --quick` 单次、`support_matrix --json` 只读复跑）；`docs/support-matrix.md` 的版本/日期是过期文档快照（内容经本评估复跑核对）；所有「证明/验证」措辞按 `docs/threat-model.md` 与 `docs/proof-protocol.md` §7/§10.7 的诚实边界理解——**不是形式化证明，不覆盖编码忠实性、运行时安全或程序整体正确性**。

---

## 参考列表（仓库文件 / 章节 / 命令）

- 计划与协议：`plan.md` §30（§30.1–§30.4）· [`docs/proof-protocol.md`](proof-protocol.md) §1、§3、§5、§7、§10（§10.2–§10.7）、§11 · [`docs/verdict.md`](verdict.md) §1 · [`docs/contract-coverage.md`](contract-coverage.md)
- 证明/契约实现与测试：`src/prover.js`、`src/proofsmt.js`、`src/proofcert.js`、`src/checker.js`（`checkIndexBoundsStatically`）· `tests/proof_fuzz.mjs` · `tests/z3_check.mjs` · `tests/cert_check.mjs` · `tests/proof_fixtures/`（9 语料）· `tests/cert_fixtures/`（7 语料）· `examples/consumers/verify_cert.py` · `examples/consumers/README.md` · `scripts/verify-proof.mjs`
- 性能证据：[`docs/vm-optimization.md`](vm-optimization.md) §2–§6 · [`docs/sea.md`](sea.md) §3、§6–§8 · `tests/perf.baseline.json` · `tests/bench.baseline.json` · [`docs/bench-vs-baselines.md`](bench-vs-baselines.md) §6–§9 · [`docs/support-matrix.md`](support-matrix.md) · `tests/support_matrix/run.mjs` · `src/wasm.js`（`analyze`/`analyzeEligibility`）· `src/cbackend.js`（`:46` 复用 `analyzeEligibility`）· `tests/bench.mjs` · `tests/perf.baseline.json`
- 线性/资源：[`docs/adr-035-linear-resources.md`](adr-035-linear-resources.md) §1.2、§2.4、§3.1–§3.3、§8 · [`docs/stability-contract.md`](stability-contract.md) P7 · [`docs/bench-vs-baselines.md`](bench-vs-baselines.md) §8 · [`docs/threat-model.md`](threat-model.md)
- 命令：`node bin/ming.js check <file> --contract-coverage [--json]` · `node scripts/verify-proof.mjs [--json] [--no-python] [--no-z3]` · `node tests/cert_check.mjs` · `node tests/z3_check.mjs` · `python examples/consumers/verify_cert.py <cert> [--smt <script>]` · `node tests/proof_fuzz.mjs --mode loops` · `node bin/ming.js perf --quick --json` · `node tests/support_matrix/run.mjs --write` · `node tests/bench.mjs`
- 日期/环境：2026-12-19，Node v24.11.0，Python 3.10.11，Windows；本机 `z3` 不在 PATH（外部求解器可选）。
