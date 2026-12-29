<h1 align="center">Ming（明）编程语言</h1>

<p align="center">
  <strong>简体中文</strong> · <a href="README.en.md">English</a> · <a href="README.plain.md">中文 · 人话版</a> · <a href="GUIDE.md">使用指南</a> · <a href="#version-updates">版本更新</a>
</p>

<p align="center">
  <a href="https://github.com/coolinger2019-wq/aicode/releases/latest"><img alt="Ming 版本" src="https://img.shields.io/github/v/release/coolinger2019-wq/aicode?label=Ming&amp;color=18181b" /></a>
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-%E2%89%A518-339933" />
  <img alt="Zero dependencies" src="https://img.shields.io/badge/dependencies-0-18181b" />
  <img alt="Rust" src="https://img.shields.io/badge/Rust-2024-3776ab" />
  <img alt="C backend" src="https://img.shields.io/badge/backend-C%20%2B%20WASM%20%2B%20VM-18181b" />
  <a href="LICENSE"><img alt="许可" src="https://img.shields.io/badge/license-MITNC--1.0-18181b" /></a>
</p>

<p align="center"><strong>程序的含义，必须和它写出来的一模一样。</strong></p>

<p align="center">
  Ming（明）是一门面向 <strong>AI 与人类协作</strong> 设计的编程语言：没有隐式转换，没有 null，没有静默溢出，没有隐藏的控制流；检测、验证与修复反馈都做成机器可消费的协议。
</p>

## v1.27.4 更新 · P4 性能/内存/体积 + Phase A（LSP/MCP/C 子集/Web 守卫）+ Phase B M1 实验原型

- **P4 · 性能、内存与体积** — Web 目标运行时按实际 wasm imports 裁剪（`ming-web.js` 27.0–28.4KB、`index.html` 36.6–38.5KB；`web_test` 121、`playground_test` 96 含 ≤30000B/≤40000B 守卫）；`ming perf` 6→16 指标 + MCP warm 驱动（§145 33 check）；内存切片（lexer 操作符表/驻留、惰性源码行缓存、checker 去空 Map；§161 7 check）；wasm 正确性与资格修复（str 比较导入索引、`str(x)`、区间 for、空 `Vec[str]`+len/is_empty、`str(...)` 资格；§166 +5）。
- **Phase A · 反馈延迟与 C 子集** — A3a LSP 解析/诊断/查询 memoization + 加固（bigint stat+sha256 依赖校验、嵌套缺失导入、LRU；`lsp_flow` 15→29）；A3b MCP 常驻静态工具 worker + 加固（`bin/ming-worker.js`、逐旗标 allowlist、超时树杀/重启、崩溃回退、12 项 env 剥离；`mcp_test` 103、`mcp_worker_test` 79；热态 `ming_check` ~2ms 档）；A1a C 静态子集 `Vec[str]` 完整形态（get/pop/`Option[str]`/for-in/下标赋值/函数签名/mut 深拷贝）；A1b C 字符串方法（`split`/`chars`/`parse_i64`/ASCII 大小写）+ `for-in <call expr>`，bench #4 词频 cc 腿解锁；A2 Web/AOT 体积守卫收尾（`planWebRuntimeImports`、valtype 0x63/0x64 拒绝、`web_test` 121→140、perf_trend 体积观察）。
- **Phase B M1（实验轨道）** — 原生 `mingrt` 运行时 + Ming 子集工件编译器原型（`runtime/mingrt/`、独立 `ming-native-artifact/1`、ADR-039；默认关闭/opt-in，不并入主套件/CI；gcc/clang canonical + FTLC 0.5.0 可选实验双编译、逐字节 parity；独立 `tests/native_runtime_test.mjs` 260/0（含 FTLC）/206+1 skip（无 FTLC）；M2/M3 未开始）。
- **验证与诚实边界** — 回归测试 **2938 项**（§1–§166，165 节，§163 保留；P4-A1a/P4-A1b 使 §166 16→28）；`docs_check` 30/30、`known_defects` 18、`coverage_gate_test` 49/49；支持矩阵 26 形态×5 列=130 格；零新增诊断码、零第三方运行时依赖；ADR-037 M1、P2-3a2a lstat parity、npm 发布、Marketplace、托管 playground、真实 VS Code 宿主验收与外部 LLM/agent 评测仍未执行/待外部推进。

[查看完整版本更新 →](#version-updates)

## v1.27.3 更新 · P1–P3 批次：CI 基建、安全与元数据加固、C 扩面、分发/编辑器与 ADR 裁决

- **P1 · CI 与测试基建** — CI 矩阵扩为 Node 18/20/22/24（Node 18 仅冒烟级兼容信号）+ `typecheck` job（固定 TypeScript 5.9.3，仅开发工具、运行时零依赖）+ nightly 随机种子 job + `coverage` job（windows-latest + Node 24 全量插桩 + 逐文件行/函数棘轮，31 文件 **91.5% 行 / 93.3% 函数**）+ `perf-trend` job；测试套件按 `tests/sections/manifest.json` 拆为 165 节/8 组并行（检查数/编号不变）；新增 §161 性质测试（fmt 幂等 / 诊断保留 / 解析往返 / 运行确定性）。
- **P2 · 元数据单源与安全边界** — `src/stdmeta.js` `STD_SURFACE` 单源视图 + `src/typestr.js` 叶子解环（§162 守卫，`ming api` 输出逐字节不变）；fs 授权路径词法规范化（`\`≡`/`、`.`/`..` 折叠、目录自匹配、win32 ASCII 大小写、前导 `..` 不向上逃逸、C 显式长度防 NUL 截断；§164 三腿对齐）；C net 授权门 parity（userinfo fail-closed / host+scheme 大小写不敏感）；exec allow 精确 argv 模板；非参数化效果「无界设计」明文 + M2008 锁定；MCP 加固旗标 `--timeout`/`--root`/`--no-exec`（`--root` 仅工具参数路径围栏，**非 OS 沙箱**；`tests/mcp_test.mjs` 103 项）。
- **P2 · 标准库与多引擎扩面** — `Map[K,bool].add(k)`/`remove(k)` 便利 mut 方法（§165）；wasm `std.math` 补全 `min`/`max`/`pi`/`e`（22→26 imports，`--strict-wasm` 无回落）；C 静态子集新增局部 `Vec[str]`（标注/字面量/push/join + 值位 `str(x)`，§166；P4-A1a 未发布补齐 get/pop、`Option[str]`、for-in、下标赋值、函数签名与 mut 深拷贝，§166 16→22；P4-A1b 未发布补齐 `str.split/chars/parse_i64/to_upper/to_lower`(ASCII 字面量)与 `for-in` 调用表达式，bench #4 词频 cc/native 通路，§166 22→28；contains/reverse 等其余方法、循环体重赋值迭代变量、parse_f64 等仍 C1 具名拒绝）；支持矩阵扩至 **26 形态 × 5 列 = 130 格**。
- **P3 · 产品化与裁决** — 静态 playground 生成器（`--target web` 预编译 4 个策划示例，自包含离线；`tests/playground_test.mjs` 96 项，含 P4-4 产物体积基线；P4-A2 未发布补齐 `web_test` tree-shake fallback/未知导入/valtype 直接测试 121→140 与 `perf_trend` 体积观察）；参考评测报告可复现 + 外部 agent 运行 playbook（`docs/eval-reference-report.json`；**仅参考语料自检，非外部模型评测**）；发布包完整性/`SHA256SUMS`/npm 未发布状态/跨编译与 SEA 分发限制文档；VS Code 扩展脚手架（离线协议桥 + mock 宿主；**真实宿主未验证、未打包/未上架 Marketplace**）；ADR-037 M0 裁决（方向批准、语法暂缓 sidecar-first、**M1 未开始**）+ ADR-038 符号链接策略裁决（保持词法授权 + 文档化残余；**P2-3a2a lstat parity 待做**）；已知缺陷台账 15→**18** 项。
- **真实 CI 修复** — 退出前 `__flushAndExit` 排空异步管道 stdout/stderr（macOS 截断）；§154 realpath 规范化；覆盖率基线按完整插桩实测刷新；§124 v124.9 浏览器冒烟放宽重试/超时并放大覆盖率失败 tail 诊断。
- **诚实边界** — 外部 LLM/agent 评测、R-21 第三方采用、npm 实际发布、Marketplace 上架、托管 playground 与真实 VS Code 宿主验收均未执行/待外部推进；零新增诊断码、零第三方运行时依赖；回归测试 **2938 项**（§1–§166，165 节，§163 保留；P4-A1a/P4-A1b 未发布 §166 16→28）。

[查看完整版本更新 →](#version-updates)

## v1.27.2 更新 · P0 批次：正确性修复与治理门禁

- **R2 · Map 整数键类型保真** — `keys` / `values` / `items` / `debugStr` / `for-in` 的整数键显示为整型并保留窄键位宽/符号（`Map[u8,str]` → `{1: "a", 200: "b"}`；`Map[f64,*]` 整值键仍浮点 `{1.0: "a"}`；>2^53 大 i64 键精确）；wire/AOT `kt` 标签跨任务保型、旧 wire/旧产物缺省保持旧行为（§158 11 条；裁决见 `docs/adr-036-std-expansion.md` §8）。
- **#77 · 模块 const 分配计费对齐** — 编译期捕获 `constBilling` + VM 首次 `OP.CONST` 物化重放到同一 `chargeAllocBytes` sink；`--max-alloc` 与 `--mem-report` 在 tree / `--no-wasm` / 默认（VM+wasm）三腿同判；优化器守卫 + AOT artifact additive `constBilling`（§160 12 条）。
- **已知缺陷机器可读台账** — 新增 `docs/known-defects.json` + 校验器 `tests/known_defects.mjs`（§159 5 条；`docs_check` 第 10 项）；过期"未修"条目 #58（§90 v90.11/v90.12，v0.83 cc 残留收口）与 #93/#94（§115 v115.34–v115.40，v1.02.5）订正为已修回归锚。
- **文档与治理门禁** — 支持矩阵刷新 + 新鲜度断言（`docs_check` 第 11 项）、覆盖率/基准快照历史标注与 `docs/plan.md` 归位（第 12 项）、`SECURITY.md` / `CONTRIBUTING.md` / `CHANGELOG.md` + 包元数据（第 13 项）、`docs/improvement-plan.md` 入库；`docs_check` 26 → 30 项断言；回归测试 **2840 项**（§1–§160）。

## v1.27.1 更新 · 安全修复、验证基建与热点下沉

- **N-1 安全修复** — `net(host=...)`/scheme 授权在重定向每一跳重新校验 host + scheme（直连手动跟随 ≤20 跳 / 代理 ≤6 跳；userinfo fail-closed；跨 origin 剥离 `Authorization` / `Cookie` / `Proxy-Authorization`；§150 43 条回环回归）。
- **验证深度定向交付** — `ming check --contract-coverage` 契约覆盖率（只统计 `requires`/`ensures` 声明，不等于证明）、`scripts/verify-proof.mjs` 外部证明验证入口、Rattle 后续 4–6 项评估文档。
- **热点下沉** — C 后端资格扩面（空 `Vec[i64]` 字面量进入 AOT 子集）+ `ming build --target native` 静态子集 AOT 本机可执行（与 `ming cc` 同 C 发射单源；非全语言 JIT）。
- **同版本追加 · LLM 研究支持 M1–M3** — `scripts/eval.mjs`、`scripts/llm-cassette.mjs`、`tests/eval-corpus/`、`docs/eval-protocol.md`（§155–§157 57 条；发布时总 2812 项/§1–§157；后续 §158–§160 扩至 2840 项/§1–§160）。

[查看完整版本更新 →](#version-updates)

## 目录

<p align="center">
  <a href="#project">项目介绍</a> ·
  <a href="#technology">技术原理</a> ·
  <a href="#features">核心特性</a> ·
  <a href="#quick-start">快速开始</a> ·
  <a href="#agent">AI 协作</a> ·
  <a href="#docs">文档</a> ·
  <a href="#status">状态</a> ·
  <a href="#version-updates">版本更新</a> ·
  <a href="#community">社区与许可</a>
</p>

---

<a id="project"></a>

## 一分钟了解 Ming

[快速上手](#quick-start) · [语言速查](docs/quickref.md) · [完整使用指南](GUIDE.md) · [示例程序](examples/) · [在线/发布版本](https://github.com/coolinger2019-wq/aicode/releases/latest)

> **能力边界三分**（详见 [docs/design.md §4.1](docs/design.md)）：**语言内核**（语法 / 类型 / 效果 / 确定性，多引擎逐字一致）· **标准库**（`std.*`，签名即权限）· **官方宿主驱动**（边界窄、可门禁、可测；**Ming 只编排，不实现**）。
> 无头浏览器属第三层——对外固定表述为「**Ming 编排 + 宿主浏览器驱动**」，不称「纯 Ming 无头浏览器」；驱动本体是独立 Node 进程（`examples/browser_auto_cdp.mjs`），编排层是 Ming（`examples/browser_auto*.ming`）。

Ming 的每一个设计决定都在回答同一问题：*怎样让生成式 AI 更难写出错的代码，更容易被验证？*

- **明确** — 无隐式类型转换，无 null（用 `Option[T]`），无 truthiness，无操作符重载，`mut` 显式声明。
- **安全** — 整数溢出 / 除零 / 越界 / 缺键全部可预期地 panic，带位置与稳定错误码；磁盘 / 网络 / 进程等能力必须在签名上声明 `fs` / `net` / `exec` 效果；污点 `Untrusted[T]` 追踪到 sink。
- **确定** — Map 保持插入序、从左到右求值、溢出行为有定义、`ming fmt` 唯一风格；同一程序在 tree / VM / WASM / C 后端上按契约逐字一致。
- **可验证** — `requires` / `ensures` / `invariant` 运行时检查 + 静态验证 + QF_LIA 证明子集；`--proof-report`、`--proof-format smt-lib|cert`、`--verdict` 输出可独立复核的工件。
- **机器友好** — 所有工具支持 `--json`；稳定诊断码（`M1xxx–M4xxx` / `W3xxx`）带 hint 与结构化修复处方；`ming doc` 提取 `///` 文档；LSP / Agent 协议 / Skill 原生协作。
- **多后端** — 默认字节码 VM（含 WASM 分层）、引用语义 tree 遍历器、`ming cc` C 原生后端、`ming build --target native` 静态子集 AOT、离线 Web 目标。

---

<a id="technology"></a>

## 技术原理

```text
  .ming 源文件
     │
     ├─ lexer → parser → checker ── 类型 / 效果 / 契约 / 污点 / 穷尽性
     │                              │
     │        ┌─────────────────────┼─────────────────────────┐
     │        ▼                     ▼                         ▼
     │   tree 遍历解释器       字节码 VM + WASM 分层       C 后端 (ming cc)
     │   （语义参考）          （默认运行引擎）             └─ native 静态子集 AOT / Web 目标
     │        └──────────── 差分测试 × fuzz：语义一致性合同 ──────────┘
     ▼
  诊断(M1xxx–M4xxx / W3xxx) · 证明/裁决工件 · LSP · Agent 协议 · REPL · 自举工具
```

Ming 把「语言语义」和「验证反馈」当作同一个产品的两面：

- **多引擎一致性是合同，不只是实现细节**：tree 解释器作为可读参考，字节码 VM 提供默认执行，WASM 分层覆盖高频数值/容器形态，C 后端在明确资格子集内发射原生代码；每个引擎差异必须具名登记并用差分测试锁定。
- **效果与能力默认最小**：`with io`、`with fs(...)`、`with net(...)`、`with exec(...)`、`with unsafe`、`with ffi` 等效果逐层传播；危险能力不声明就到不了。
- **契约与证明分层**：运行时契约（M4015）永远保留；静态检查（M3040–M3042）给出可证反例；有限范围的线性算术证明（M3045 / W3105）只证明它能证明的，未证明绝不假设。
- **污点从语言层出发**：`Untrusted[T]` 标记 argv / env / 文件 / 网络 / 进程等外部输入，`std.unstr` 提供显式净化器，在 sink 处以 M3049 拦截。
- **诚实边界**：威胁模型与验证结论不是形式化证明；C / native / WASM 只覆盖资格子集，不支持处具名拒绝或回落；`eval` 载荷不是 OS 沙箱；VM 微优化约 1.26×，未达 10×。

更多细节：[docs/design.md](docs/design.md) · [docs/threat-model.md](docs/threat-model.md) · [docs/proof-protocol.md](docs/proof-protocol.md) · [docs/verdict.md](docs/verdict.md) · [GUIDE.md](GUIDE.md)。

---

<a id="features"></a>

## 核心特性

| 特性 | 说明 |
|---|---|
| **明确** | 无隐式转换、无 null（`Option[T]`）、无 truthiness、无操作符重载、`mut` 显式声明 |
| **效果系统** | 副作用必须显式声明并逐层传播：`fn f() with io, time { ... }`；纯函数是编译期可证明的 |
| **契约与静态验证** | `requires` / `ensures` / `invariant`：运行时 M4015 + 静态反例 M3040–M3042 + 有限范围证明 M3045/W3105；跨函数摘要与循环/守卫敏感边界证明 |
| **安全** | 溢出 / 除零 / 越界 / 缺键可预期 panic，带位置与错误码；能力默认不可达 |
| **值语义** | 赋值、传参、捕获都是深拷贝；结构共享不可能发生，没有别名 bug，没有数据竞争 |
| **trait + impl** | 用户类型方法定义在 trait 中；prelude 内置 `Eq` / `ToStr`；泛型 bound `[T: Eq]` 调用处校验 |
| **确定性** | Map 保持插入序、从左到右求值、溢出行为有定义、`ming fmt` 唯一风格 |
| **多引擎** | 默认字节码 VM（含 WASM 分层）、`--tree` 树遍历对照、`--no-wasm` 纯 VM、`ming cc` C 后端、`ming build --target native` / `web` 目标 |
| **FFI** | `extern "库" fn 符号(...) -> T;` 声明；调用方必须声明 `ffi` 效果（M3029）；C 后端 dlopen/dlsym 真实调用，`ming cc --static` 静态链接 |
| **受控不安全** | `with unsafe` 双门禁：签名声明 `with unsafe` + 指针读写/实参/容器载荷必须在 `unsafe { ... }` 块内（M3046）；仅 C 原生后端执行 |
| **并发** | `spawn` / `spawn_all` / `join` / `sync scope`：确定性并行；Join 句柄禁入集合/struct（M3034） |
| **污点** | `Untrusted[T]` 标记外部输入；`std.unstr` 净化器；sink 处 M3049；`Untrusted[Json]` / 响应头 / `argv` 等载体 |
| **机器友好** | 全工具 `--json`；稳定诊断码 + hint + 结构化修复处方；`ming doc` 提取文档 |
| **工程化** | `ming.toml` 项目模式、LSP 诊断/hover/补全/跳转定义/文档符号、REPL、自举工具 `ming tools`、Agent Skill 与 `ming-mcp` |
| **可验证工件** | QF_LIA 证明协议、SMT-LIB 2.0 输出、自产线性证书、provenance manifest、`--verdict` 统一裁决 JSON |

---

<a id="quick-start"></a>

## 快速开始

需要 **Node.js ≥ 18**（Windows / macOS / Linux），零第三方依赖；C 后端需要 `gcc` / `clang`。

```bash
node bin/ming.js run examples/fizzbuzz.ming   # 运行
node bin/ming.js check your.ming --json       # 类型检查（JSON 协议）
node bin/ming.js test your.ming               # 运行 test 块
node bin/ming.js fmt your.ming --write        # 规范格式化
node bin/ming.js doc your.ming                # 提取 /// 文档
node bin/ming.js cc your.ming                 # C 后端：编译为原生可执行
node bin/ming.js build --target web examples/web_fib.ming --out dist/web   # Web 目标：离线静态站点
```

Windows 下也可以用 `bin\ming.cmd`。

一个最小程序：

```ming
fn main() with io {
    let name = "世界";
    let mut total = 0;
    for i in 1..11 {
        total += i;
    }
    print("你好，\{name}！1..11 的和是 \{total}");
}
```

```bash
$ node bin/ming.js run examples/hello.ming
你好，世界！1..11 的和是 55

$ node bin/ming.js check examples/hello.ming --json
{ "ok": true, "diagnostics": [] }
```

编辑器集成：

```bash
node bin/ming.js lsp    # stdio JSON-RPC；诊断 / hover / 补全 / 跳转定义 / 文档符号
```

VS Code 扩展脚手架（预览，零第三方依赖）见 [docs/vscode.md](docs/vscode.md)：离线协议桥与 mock 宿主测试已通过，**未在真实 VS Code 宿主验证、未打包 `.vsix`、未上架 Marketplace**。

常用项目命令：`ming init` / `ming run` / `ming check` / `ming test` / `ming build` / `ming fmt` / `ming doc` / `ming repl` / `ming cc` / `ming tools`。语言速查见 [docs/quickref.md](docs/quickref.md)，完整语法见 [GUIDE.md](GUIDE.md)。

---

<a id="agent"></a>

## AI 协作与工具链

Ming 把 AI 的「生成 → 检查 → 修正」循环当作一等公民：

- **Agent 指南与 Skill** — [AGENTS.md](AGENTS.md) 记录仓库硬规则、命令、提交规范与陷阱；[skills/ming/SKILL.md](skills/ming/SKILL.md) 是可按 Agent Skills 规范加载的 Ming 工作流 SOP；[docs/quickref.md](docs/quickref.md) 是给 AI 代理与人类先读的单文件语言速查。
- **机器可消费反馈** — `check --json`、稳定诊断码 + hint + fix 处方；`--proof-report` 输出契约义务状态；`--verdict` 输出确定性 `ming-verdict/1` 裁决 JSON（诊断 / 义务 / 假设 / 引擎状态 / not_claimed）。
- **Agent 原生协议** — LSP（`ming/agent/*` 四方法）、`ming-mcp`（`bin/ming-mcp.js` 暴露 check/run/test/api/explain/effects/doctor）、`ming bridge extract --from ts|py|rust` 外部契约桥、`ming check --stub` 契约满足性检查。
- **无头浏览器与宿主驱动** — Ming 编排 + 独立 Node 驱动（`examples/browser_auto_cdp.mjs` + `examples/browser_auto*.ming`）；宿主边界与驱动实现见 [docs/design.md §4.1](docs/design.md)。
- **LLM 研究支持（实验性）** — `scripts/eval.mjs`、`scripts/llm-cassette.mjs`、`tests/eval-corpus/`、[docs/eval-protocol.md](docs/eval-protocol.md)；这是验证/评测/可验证奖励协议，**不是 OS 沙箱**，不内置适配器/tokenizer。

---

<a id="docs"></a>

## 文档

- **[GUIDE.md](GUIDE.md)** — 使用指南（语法、类型、标准库、工具链、AI 使用建议与修订记录）
- **[docs/quickref.md](docs/quickref.md)** — 单文件完整语言速查（AI 代理与人类先读）
- **[docs/design.md](docs/design.md)** — 设计哲学与语言规范要点
- **[docs/diagnostics.md](docs/diagnostics.md)** — 稳定诊断码表（M1xxx–M4xxx / W3xxx）
- **[docs/plan.md](docs/plan.md)** — 实施计划与当前候选/Backlog/已知缺陷跟踪
- **[docs/improvement-plan.md](docs/improvement-plan.md)** — v1.27.1 改进计划（P0 已随 v1.27.2 发布；P1–P3 已完成切片随 v1.27.3 发布，余项 P2-3a2a / ADR-037 M1 等待做）
- **[docs/adr-037-loop-invariants.md](docs/adr-037-loop-invariants.md)** — 显式循环 invariant 注解与外部 SMT/Why3 旁路设计 ADR（P3-E；**M0 已裁决 2026-12-28：方向批准、语法暂缓 sidecar-first、实现未开始**；零代码/冻结协议零变更）
- **[docs/adr-038-fs-symlink-policy.md](docs/adr-038-fs-symlink-policy.md)** — fs 符号链接与 Windows 路径边界裁决（**ADR-038，2026-12-28 已裁决：保持词法授权 + 文档化残余；P2-3a2a lstat parity 待做；实现未开始**）
- **[docs/capabilities.md](docs/capabilities.md)** — 能力矩阵（55 行口径 ≈85%）
- **[docs/threat-model.md](docs/threat-model.md)** — 威胁模型：承诺/不承诺、可信基、已知洞、AI 生成代码威胁（并非形式化证明）
- **[docs/contract-coverage.md](docs/contract-coverage.md)** — 契约覆盖率指标（只统计声明，不等于证明）
- **[docs/native-target.md](docs/native-target.md)** — `ming build --target native` 静态子集 AOT 说明
- **[docs/cross-compile.md](docs/cross-compile.md)** — 跨编译目标（`ming cc --target`）与 SEA/native 分发限制（无预编译二进制；npm 未发布）
- **[docs/release.md](docs/release.md)** — Release 打包流程、包内容物与校验和、npm 发布状态（未发布，仅本地 dry-run）
- **[docs/vscode.md](docs/vscode.md)** — VS Code 扩展脚手架（预览）：离线协议桥与 mock 宿主测试已过；真实宿主未验证、未打包/未上架
- **[docs/llm-research.md](docs/llm-research.md)** — LLM 研究支持设计稿（M0–M3）
- **[docs/eval-protocol.md](docs/eval-protocol.md)** — 评测/奖励协议（实验性 v1；§11 外部 agent 运行 playbook）
- **[docs/eval-reference.md](docs/eval-reference.md)** — 参考评测报告快照与边界（参考语料自检，非外部模型评测）
- **[docs/proof-protocol.md](docs/proof-protocol.md)** — 证明协议与工件格式
- **[docs/moltbook.md](docs/moltbook.md)** — 社区接入与讨论记录
- **[docs/references.md](docs/references.md)** — 参考语言跟踪（Jenny / Blood）
- **[skills/ming/SKILL.md](skills/ming/SKILL.md)** — Agent Skill：Ming 工作法
- **[examples/](examples/)** — 可运行的示例程序
- **[README.en.md](README.en.md) / [README.plain.md](README.plain.md)** — 英文版 / 中文人话版
- **[SECURITY.md](SECURITY.md)** — 安全披露渠道与支持版本 · **[CONTRIBUTING.md](CONTRIBUTING.md)** — 贡献指南 · **[CHANGELOG.md](CHANGELOG.md)** — 变更记录

---

<a id="status"></a>

## 状态

| 项 | 值 |
|----|----|
| 当前版本 | **v1.27.4**(2026-12-29) |
| 回归测试 | **2938 项全绿**(§1–§166;165 节,§163 保留;每次全量运行) |
| 差分模糊 | fuzz 三种子(44044/777/20261)×40——0 分歧;proof_fuzz 100 例 0 误报 |
| 覆盖率 | **91.8% 行 / 91.1% 函数**(31 文件当前基线;v1.27.4 发布树完整插桩实测 29054/31644 行、1859/2040 函数;详见 docs/coverage-baseline.md) |
| 自举工具 | **20 个**(Ming 自写;`ming tools` 统一入口) |
| 能力矩阵 | 55 行 ≈85%([docs/capabilities.md](docs/capabilities.md)) |
| 运行要求 | Node.js ≥ 18,零第三方依赖;C 后端需 gcc/clang |
| 构建产物 | `ming build` AOT 字节码(内容寻址缓存);`ming build --target web` 离线自包含 Web 静态站点(`src/webtarget.js`,§147);`ming cc` C 原生可执行 |

下一步：v1.27.4 已发布（2026-12-29：P4 性能/内存/体积 + Phase A A1a/A1b/A2/A3a/A3b + Phase B M1 实验原型；2938 项/§1–§166）。后续候选：N-2（check 缓存键纳入 compilerSourceHash）、裁决工件消费、C 资格面扩展（Vec[str] 余项/闭包/struct）、native 构建缓存/交叉编译、改进计划余项 P2-3a2a lstat parity / ADR-037 M1（[docs/improvement-plan.md](docs/improvement-plan.md)）；外部推进项：外部 LLM/agent 评测、R-21 第三方采用、npm 发布、Marketplace 上架、托管 playground、真实 VS Code 宿主验收。按 [docs/plan.md](docs/plan.md) §31–§33 与 [plan.md](plan.md) §33–§34 推进。

---

<a id="version-updates"></a>

<a id="版本历史"></a>

## 版本历史（各版本更新内容）

> 严格按版本号倒序(最新在前),与 [GUIDE.md](GUIDE.md) 修订记录互为详略:GUIDE 记语言面变化,本表记版本主题。
> 逐版详情默认折叠;完整语言面变更见 GUIDE 修订记录。

| 版本 | 日期 | 主题 | 测试 |
|------|------|------|------|
| v1.27.4 | 2026-12-29 | **P4 性能/内存/体积 + Phase A + Phase B M1 实验原型**:① **P4** Web tree-shake（ming-web.js 27.0–28.4KB / index.html 36.6–38.5KB，web_test 121/playground 96 体积守卫）；`ming perf` 6→16 指标（§145 33）；内存切片 lexer/diag/checker（§161 7）；wasm 正确性/资格修复（§166 +5）② **Phase A** A3a LSP memoization+加固（lsp_flow 15→29）；A3b MCP 常驻静态工具 worker+加固（mcp_test 103、mcp_worker_test 79，热态 check ~2ms）；A1a C `Vec[str]` 完整形态（§166 16→22）；A1b C 字符串方法+bench #4 词频 cc 腿（§166 22→28）；A2 Web/AOT 守卫收尾（planWebRuntimeImports/valtype 0x63|0x64，web_test 121→140）③ **Phase B M1（实验）** `runtime/mingrt` 原生运行时 + `ming-native-artifact/1` 工件编译器 + ADR-039，gcc/clang canonical + FTLC 0.5.0 可选双编译 parity，默认关闭/不并入主套件（独立 native_runtime_test 260/206+1 skip）④ 修正 CI 偶发抖动（lsp_flow UTF-8 分块/超时、§66 v66.8 413 RST 竞态）。零新增诊断码、零第三方依赖 | 2938 |
| v1.27.3 | 2026-12-28 | **P1–P3 批次 + 真实 CI 修复**:① **P1 CI/测试基建** Node 18/20/22/24 矩阵（18 冒烟）、`typecheck`/nightly 随机种子/`coverage`（逐文件行/函数棘轮，31 文件 91.5% 行 / 93.3% 函数）/`perf-trend` job；test 套件拆 `tests/sections/manifest.json`（165 节/8 组，检查数不变）；§161 性质测试（fmt 幂等/诊断保留/解析往返/运行确定性） ② **P2 元数据/安全/多引擎** `stdmeta` `STD_SURFACE` 单源 + `typestr.js` 叶子（§162）；fs 授权路径词法规范化（§164）；C net 授权门 parity；exec allow 精确 argv 模板；非参数化效果无界设计+M2008 锁定；MCP `--timeout`/`--root`/`--no-exec`（103 项）；`Map.add/remove`（§165）；wasm math min/max/pi/e（22→26）；C 局部 `Vec[str]`（§166）；支持矩阵 25×5=125 格 ③ **P3** 静态 playground 生成器（88 项）；参考评测报告 + 外部 agent playbook（47 项，非外部模型评测）；发布包完整性/SHA256SUMS/npm 未发布/跨编译文档；VS Code 脚手架（61 项，mock 宿主非真实宿主）；ADR-037 M0 sidecar-first（M1 未开始）+ ADR-038（P2-3a2a lstat parity 待做）；known-defects 18 项 ④ **真实 CI 修复** macOS 管道冲刷 `__flushAndExit`、§154 realpath、覆盖率基线刷新、§124 v124.9 重试/超时与 coverage tail。零新增诊断码、零第三方依赖 | 2910 |
| v1.27.2 | 2026-12-27 | **P0 批次（正确性修复 + 台账 + 文档/治理门禁）**:① **R2** Map 整数键类型保真（`__keyTy` 标签：`keys`/`values`/`items`/`debugStr`/`for-in` 整数键显示为整型并保留窄键位宽/符号；`Map[f64,*]` 整值键仍浮点；>2^53 大 i64 键精确；wire/AOT `kt` 跨任务保型、旧 wire 缺省保持旧行为；§158 11 条） ② **#77** 模块 const 初始化分配计费与 tree 对齐（编译期 owner 标记 `constBilling` + VM 首次 `OP.CONST` 物化重放同一 `chargeAllocBytes` sink；`--max-alloc`/`--mem-report` 三腿同判；优化器守卫 + AOT artifact additive；§160 12 条） ③ **已知缺陷台账** `docs/known-defects.json` + 校验器 `tests/known_defects.mjs`（§159 5 条；`docs_check` 第 10 项）；#58（§90 v90.11/v90.12，v0.83 cc 残留收口）与 #93/#94（§115 v115.34–v115.40，v1.02.5）订正为已修回归锚 ④ **文档/治理**：支持矩阵刷新 + 新鲜度断言（第 11 项）、快照历史标注 + `docs/plan.md` 归位（第 12 项）、`SECURITY.md`/`CONTRIBUTING.md`/`CHANGELOG.md` + 包元数据（第 13 项）、`docs/improvement-plan.md` 入库；`docs_check` 26→30。零新增诊断码 | 2840 |
| v1.27.1 | 2026-12-19 | **v1.27.0 后累积发布(安全修复 + 验证基建 + 热点下沉)**:① **N-1 安全修复** `net(host=...)`/scheme 重定向逐跳复核(直连手动跟随 ≤20 跳/代理 ≤6 跳;userinfo fail-closed;跨 origin 剥离 Authorization/Cookie/Proxy-Authorization;§150 43 条回环回归;v1.27.0 已知边界关闭) ② **验证深度定向交付**:`ming check --contract-coverage` 契约覆盖率(§151 24 条;只统计 requires/ensures 声明非证明)+ `scripts/verify-proof.mjs` 外部证明验证入口(§152 7 条;cert_check + z3_check + Python verify_cert:7 自洽 + proven/loop 配对;z3/python 缺失 skipped)+ [docs/rattle-followup-eval.md](docs/rattle-followup-eval.md)(4–6 评估:不做证明助手化/性能路线/维持 ADR-035 Defer) ③ **热点下沉**:C 资格扩面(空 `Vec[i64]` 字面量 → 动态 push 循环可 AOT;§153 10 条;审查回退 `Vec[u8]` let 标注、容器相等/比较改具名 C1 拒绝;wasm 已覆盖五个 O0.2 bench)+ **`ming build --target native`** 静态子集 AOT(§154 22 条;与 `ming cc` 同 C 发射单源;默认 `<cwd 或项目根>/dist/native/<base>.c + <.exe>`;不支持形态具名 C1 不写产物;非全语言 JIT;`docs/native-target.md`) ④ 文档:`docs/threat-model.md`/`skills/ming/SKILL.md`/`docs/contract-coverage.md`/`docs/rattle-followup-eval.md`/`docs/native-target.md` 等同步。诚实边界:VM 微优化仍 1.26x(未达 10×);native 仅 C 静态子集(native 3M 循环微基准 16.2ms vs VM 557.8ms ≈34.5×,单机微基准非泛化承诺);SEA 下 perf 不支持;威胁模型非形式化证明 | 2755 |
| v1.27.0 | 2026-12-19 | **Rattle 借鉴三项 + 1.27 发布**:① **威胁模型** [docs/threat-model.md](docs/threat-model.md)(承诺/不承诺、可信基 14 项、已知洞、AI 生成代码威胁;不是形式化证明) ② **Agent Skill** [skills/ming/SKILL.md](skills/ming/SKILL.md)(368 行工作流 SOP + skills/README.md,Agent Skills frontmatter) ③ **统一裁决工件** `ming check --verdict [--verdict-out <path>]`(`src/verdict.js` 474 行,`ming-verdict/1` 确定性 JSON:诊断 / 义务 proven·violated·unproven / 假设 stubs·extern_fns·host_fns·unsafe·asm·flags / engines wasm 状态 / not_claimed·not_checked;绕 check 缓存;§149 36 条)。**同时回顾 v1.26.x 期间已交付**:Wave 2 B1/B2/B3/B5(explain/effects/LSP hover、--mem-report/MING_ALLOC_TRACE、std 补齐 T1–T5、check --watch)、Wave 3 C1–C4(ming perf、build --target web、cc --target、ming-mcp)、C1 后续(check 增量缓存 §148、VM 优化 1.26x、Node SEA)。诚实边界:VM 微优化未达 10×;SEA 下 perf 不支持;威胁模型非形式化证明;**已知安全边界 N-1**:`net(host=...)`/scheme 授权只校验初始 URL,3xx 重定向不重审(`docs/plan.md` §25 P1、登记未修、发布后优先修;`docs/threat-model.md` §4.5) | 2649 |
| v1.26.0 | 2026-12-11 | **tree 真挂起 = 求值器生成器化**(ADR-033 第二步,`M4021` 终点)。**14 方法 → `function*`** · **97 个 `yield*`** · **14 处箭头回调改写为显式 `for`**(`yield*` 写不进回调体)· `runMain` 改**驱动器**(`#pump`;主求值体生成器 = 它里面那一个 `callUser`)。**挂起形状 = ADR-032 模型**:`callHostPortTree` 遇 thenable **只建句柄并返回句柄本身**,挂起点在 **`Await`**;`deepCopy` 对 `hostfuture` **按身份放行**(复制会让变量停在 pending 而表里那个已 value → 静默挂死)。因此 `let f = port(); let x = await g();` 在 tree 上**也有 M4026**(此前结构性不可达,且永不 settle 的端口会**挂死**)。**边界适配器 S6b**:字节码直接调 `callMethod`/`callUser` 期望值、树链期望生成器 —— `genOfValue` + `driveTreeGen`(挂起即 M4024 且**先 `gen.return()`** 清理 `finally`),**落点穷举 6 处跨 3 文件**(vm 4 + **compiler.js 编译期常量求值** + **repl.js REPL 求值**,后两处证明"架构师穷举不全",故 A11 锁**扫全仓库**)。**禁区 `dispatchDepth` 唯一守卫位 = `callMethod`**(边界 = 方法派发 + HOF,**不是所有闭包**;VM 唯一 driver 入栈点是 `execLoop`,字节码 `OP.CALL` 蹦床化,故普通函数链不是边界 —— 原稿 `callbackDepth` 会把 `await_chain_three_deep` 判**假 M4024**)。**审查 MAJOR-1 修掉一条 fail-open**:tree 缺 `M4020` ⇒ 同一程序 VM exit 101 / tree exit 0;已下沉 `hostSuspendCount`/`maxHostSuspends` + `M4020_MSG` 单一来源 + 证伪锁。`M4021` **退役**(码号保留不复用)。`sort_by` 改**稳定归并**(元素序等价,比较次数/次序不同;非一致比较器元素序相对 v1.25 会变,已登记)。用户可见变化**两处**:`--tree --host` 真挂起 · 方法体直接 `await` 由 M4021 → **M4024** | 2224 |
| v1.25.1 | 2026-12-10 | **宿主 Future 核心下沉 + §133 语料 + 判据两轮校准**(行为中性,`2192 → 2194`)。把 `hostRejectMessage`/`hostPendings` 初始化/`hostReadyValue`/`checkAbandonedHostFutures`/`hostPendingLimit`/`hostReservePending` 从 `vm.js` 下沉到基类 `Interp`(`vm.js` 净 −99 行):第二步 tree 生成器化要用同一份机制,反向 import = ESM 循环,复制 = 两份文本。**最关键不变量**:`reqId` 领取位不能搬 —— 同步端口也吃号,实测 `now(1)+await later(2)` ⇒ `reqId=2`(若搬进 reserve 则变 1,而 v129.1/v131.1/v129.4 以该数字为锚)。**两轮独立审查推翻两条设计**:① 禁区机制 `callbackDepth`(所有闭包)→ **`dispatchDepth`(唯一守卫位 `callMethod`)** —— VM 唯一 driver 入栈点是 `execLoop`,字节码 `OP.CALL` 是**蹦床化**,故普通函数链**不是**边界(原稿会把 `await_chain_three_deep` 判假 M4024);② **§7 委派源是四处不是三处**(`main → 方法体 → await` 在 VM 腿也走 tree 委派,今天报 `M4021`,第二步后变 `M4024` —— 码变化已登记 ADR §8.1 并由 `a5_method_direct_await.ming` 钉住)。实测:HOF 回调内 `await` 在 **check 期即 M3002**,语言面不可达。新增 **v132.8/v132.9 两条源码级静态锁**(`driverBaseStack.push` 恰 1 处 / `execLoopCore` 体内 `this.callCompiled(` = 0) | 2194 |
| v1.25.0 | 2026-12-10 | **ADR-033:tree 生成器化的挂起形状与驱动器契约**(纯设计,`src/` 零改动,2192 项不变)。三处必须先裁决:① `yield` 出的对象形状 ② 谁 pump(`runMain` 直接返回生成器会裂五个调用面)③ 禁区口径(生成器化技术上让 tree 能在 HOF 回调挂起,VM 不能 —— **能力扩张,单向门**)。裁决 S1–S8:**挂起请求 = VM `pauseReason` 逐字同构**(驱动零改动;`Interp.callStack` 本就存在且同形)· 归一化留引擎侧(生成器只见 Ming 值)· `runMain` 保持**普通函数 + 内部 pump**(R1–R7)· **禁区口径不变**(`M4024` 同码同文,`callbackDepth` 守卫)· 14 处回调**分两类**(11 参数求值非禁区 / 3 真 HOF 禁区)· `VMInterp` 四覆写**保持驱动器**· **`M4021` 退役**(唯一用户可见变化)· 面 2 单臂→**双臂**。**ADR 的数字被自己的清单纠错**:第一稿 15/98 → 实为 **14 生成器 + 97 键**(`runMain` 是驱动器);清单 schema 拆出 `interpDrivers`/`vmOverrideDrivers`/`roles`。**原子性结论**:没有可运行的中间点 → 一次原子 diff,故判据必须先建 | 2192 |
| v1.24.0 | 2026-12-10 | **tree 生成器化第一步 = 等价性骨架**(判据先行,`src/interp.js` **零改动**):生成器化的失败模式是**静默错值**(漏一个 `yield*` → 调用点把 generator 当值,`if(x)` 恒真),故先把「漏改」变成结构性红灯。实测:携带续延方法 **15**、必须 `yield*` 的调用点 **98**(其中 **14** 在箭头回调内、必须改写为循环)、叶子 **65**、别名引用 **0**。判据三面:① 静态清单锁(`tests/tree_gen_inventory.json`,键=`method|callee|ordinal`);② 运行时泄漏探针(wrap 15 方法 + `VMInterp` 4 覆写面,15 语料,**0** generator 返回、非侵入);③ 差分/挂起序列等价=接口预留。**4 条证伪全实证红**(漏改/误生成器化/集合漂移/值位置 generator)。§132 新 7 条;**2192 项全绿** | 2192 |
| v1.23.0 | 2026-12-09 | **多挂起点**(ADR-032):解除 v1.21 的单未决限制(`M4023` **退役**,码号保留不复用)。`hostPending`(单句柄)→ **`hostPendings: Map<reqId, handle>`** + 句柄**显式三态** `pending/value/error`(取代 `settled`/`settledByReject` 两布尔),恢复契约改 **`resumeWith(value, reqId)`**;驱动 `Promise.race` 所有在飞 promise,**只标记不注入** —— 注入只发生在"该 reqId 正被 await"时刻,否则会推到错误栈位(错值)。**收益是延迟重叠,不是并发**(同一时刻仍只有一个 driver)。新增 **M4025**[host-pending-limit](上限 256,可注入)/ **M4026**[host-future-abandoned](`main` 返回时仍有未消费 future)。§131 新 11 条 + v129.7 按退役改写;**2185 项全绿** | 2185 |
| v1.22.0 | 2026-12-09 | **tree 支持同步宿主**(ADR-031):tree 的拒绝面从「声明位」窄化为「真正的挂起点」——`await` 自 v1.20 起在 tree 就是**恒等**,故端口返回**已就绪值**时 tree 根本不需要挂起,只是缺调用点派发。现 tree 对同步宿主程序**真实执行**,与 VM **整段 stderr 逐字相同**(M4019/M4022/M4002);只有端口返回**未决 Promise** 才 `M4021`(新文本,span=**调用点**)。**这是能力线性质变更:静态判据 → 动态判据**(代价:同一程序能否在 tree 跑取决于宿主是否同步,已登记)。§130 新 15 条 + v129.14 按新语义更新;**2171 项全绿** | 2171 |
| v1.21.1 | 2026-12-09 | **CI 矩阵修复**:`v124.9 browser_auto_cdp 冒烟` 补 Node ≥ 22 守卫 —— CDP 驱动要求全局 `WebSocket`(Node 22+),而 CI 矩阵含 node 18/20 且 GitHub runner **预装 Chrome**,原守卫只判"有没有浏览器" → 在 18/20 上走真跑分支并因缺 `WebSocket` 硬失败(CI #181/#182:**611 通过 / 1 失败**,唯一红点即本项,连续两版 CI 红灯)。现改为按环境前提**具名跳过**(与"无浏览器"/"无编译器"先例同款,不伪绿也不假红)。验证:**删掉全局 WebSocket 跑全量 = 2153 通过 / 0 失败**(等价 CI 18/20 环境,§124 9/9),且驱动在有 WS 时仍 `exit 0 / ok:true` | 2153 |
| v1.21.0 | 2026-12-09 | **宿主 Future 桥(ADR-027 §7.3 第 4 项 = 选 B)**:`host fn` 声明 + `--host` 驱动 + `OP.AWAIT` → **v1 第一次真实挂起/恢复**(`runMain` 1ms 返回、宿主 Promise 40ms 后才 resolve);**零重放**(`ip` 越过 AWAIT,每挂起点宿主恰调用 1 次、`reqId` 唯一);值注入两层归一(`V.int` → `normBindValue` 窄型,`300` 注入 `u8` → M4002);单挂起点(M4023 派发前判定)、上限 100000(M4020,实测 100001 轮);六条码 `M4019`/`M4020`/`M4021`/`M4022`/`M4023`/`M4024`;**tree 从「真实执行 async」降级为「拒绝 host fn」**(M4021 —— 引擎矩阵第一个 async 相关树/VM 能力差,如实登记);wasm/C 具名拒绝(host 判据在 async 之前,否则"含 host 但无 await"会静默 exit 0);AOT 源码模式;修 fmt 的 P1(**曾整行删除 `host fn` 声明**);§129 26 条 check(含可证伪自检) | 2153 |
| v1.20.0 | 2026-12-09 | **async v1 语言面最小切片**:`async fn` / `await` / `with async`(第 15 效果)+ `Future[T]`(运行期擦除,`await` 恒等,零新 opcode);**tree 与 VM 都真实执行**(v1 无真实挂起 → 输出 ≡ 同构同步程序);wasm `--strict-wasm` exit 2 具名 / C 发射期 `C1 不支持该程序形态: async fn` / **AOT 回退源码模式**(M4018 在产物中无法生效,如实 fail-closed);三条码 `M3058`(async 调 sync)/`M3059`(async 内阻塞 net)/`M4018`(活跃 async 帧 > 64,63/64 通过 65 失败,VM 与 tree 逐字);§128 26 条 check;**实施期修掉两个双引擎分歧**(`?` 未穿透 `Future`:`41` vs `141`;struct 字段位漏判:`Outer{i:1}` 曾 VM exit 101 / tree exit 0)与 fmt 的 P1 静默丢 `async` | 2124 |
| v1.19.0 | 2026-12-09 | **ADR-028 VM 蹦床化落地**:帧流从 JS 调用栈搬进数据栈 → **帧深 1..6 全部可暂停/恢复(432/432,原 0/366)**;授权栈迁入帧记录(R5,压帧即推授权,杜绝 fail-open);异常展开一次性截断到 driver 入口 base(R3);嵌套 driver(HOF/方法体/wasm 回落)具名拒绝;§126 6 条 + §127 3 条护栏(含可证伪反证);AOT 字节码产物逐字节不变;调用开销实测 **−5.0%/−6.0%**(JS 递归消除) | 2098 |
| v1.18.0 | 2026-12-07 | **VM 返回式暂停点 spike**(ADR-027 §7.6.2):`pauseAtStep` opt-in,`execLoop` 返回哨兵而非抛异常 → 状态存活 432/432(v1 为 0)。**帧深 1 暂停/恢复 66/66 逐字一致**;帧深 ≥2 全不一致 → 蹦床化为已证必要项。§126 分节 5 条(opt-in 零影响 / 帧深 1 闭环 / 步边界 / 深帧已知失败面护栏 / 空恢复) | 2094 |
| v1.17.1 | 2026-12-07 | `ALL_PROXY` 兜底(修正两路径不同口径)+ runMing 剥离代理变量(测试可复现)+ ADR-027 §7.2 四条裁决入库 + §7.6.1 暂停–恢复探针(当前架构 no-go:需返回式暂停点 + 蹦床化)+ design.md §4.1 能力边界三分 + plan §12 轨道划分(零语言面改动) | 2094 |
| v1.17.0 | 2026-12-07 | net 出站代理(HTTPS_PROXY/HTTP_PROXY/NO_PROXY,CONNECT 隧道;无代理时原生 fetch 逐字节不变)+ §125 回归分节(5 条,独立进程本地代理)+ GUIDE §14.3.5(零语言面改动,零新增 M 码) | 2094 |
| v1.16.0 | 2026-12-06 | 无头浏览器能力增强:actionability 自动等待(存在/可见/稳定/可点击四层)+ dblclick 真双击 + 常驻 Chrome 池(--plans/--pool-size,同 worker 存储共享已登记)+ JSDoc+tsc 类型检查(0 错误)+ xlsx 有效数字合计闸门与 XML 非法码点过滤 + DevToolsActivePort EBUSY 竞态修复(零语言面改动,零新增 M 码) | 2094 |
| v1.15.1 | 2026-12-05 | 无头浏览器工具链收口:ADR-026 驱动模块化(入口 445 行 + 6 模块,行为零变化)+ §124 回归分节(套装 2094 项)+ xlsx 15 位有效数字闸门与 CJK 显示宽度(零语言面改动,零新增 M 码) | 2094 |
| v1.15.0 | 2026-12-05 | 无头浏览器工具链:CDP 驱动(28 动作)+ 单页/批量编排 + 分批并发/翻页/无限滚动/增量续采/失败队列 + 自举工具 csv2json(#19)/csv2xlsx(#20)+ docs/browser-automation.md(零语言面改动,零新增 M 码) | 2094 |
| v1.14.0 | 2026-11-30 | P1 6.2 batch 6 = C 后端 net 发射 MVP = net.http_get(ADR-025:仅 net.http_get 真实发射——返回 Result[(i64, Untrusted[str]), str] = (status, body) 元组;载体 ming_hs/ming_res_hs 扁平特化(无指针),消费 MVP = let 二元解构;http:// 明文 = POSIX socket + winsock2(#ifdef 分派)+ HTTP/1.1 GET 手写解析,win32 编译旗标条件追加 -lws2_32;M3056 C 面前置强制——net_auth 授权表 + ming_net_authorize(url) 连接前强制,消息与 interp 逐字、exit 101,裸 net = 零表零检查;8MB 响应上限/35s 默认超时尽力对齐不承诺逐字;引擎能力差如实登记——无重定向跟随/无代理/https 无 TLS = Err 具名;serve 与 http_request 仍具名拒绝;零新增 M 码) | 2094 |
| v1.13.0 | 2026-11-30 | P1 6.2 batch 5 = C 后端 fs 发射第二批 = 载体批(ADR-024:11 内建 write_bytes/append_bytes/read_bytes/read_bytes_range/list_dir/make_dir/remove_file/remove_dir/remove_dir_recursive/copy_file/rename 真实发射;载体面 Vec[u8] ≡ ming_vec 复用 + Vec[str] 新 ming_vecs 结构;消费面 len+下标读(M4003 首行逐字)+unwrap/print 透传,Vec[str] mut·for-in 具名拒绝;copy_file/rename 双 authorize 源/目标两路径位,越权 M3054 首行逐字;Err 尽力对齐不承诺逐字;metadata 仍具名拒绝——载体泛化批;match-on-Result 仍不做;零新增 M 码) | 2054 |
| v1.12.0 | 2026-11-30 | P1 6.2 batch 4 = C 后端 fs 真实发射 MVP(五内建 read_file/write_file/append_file/exists/is_dir 直包 C stdio:ming_fs_* 运行时 + 逐函数授权表 + ming_fs_match 复刻 interp 模式匹配 + ming_fs_authorize 前置 M3054 强制——stderr 首行与 interp 逐字、exit 101;非五内建 fs 内建与 net/proc 仍具名拒绝 fail-closed;ADR-023)+ net scheme 参数(`with net(host = "h", scheme = "https")`;scheme 键仅 net 接受 M2008;未声明 scheme 键 = 任意 scheme 授权向后兼容零破坏;M3055 扩 net-scheme 域;M3056 连接前强制 scheme 精确相等;C 后端不发射 net,scheme 仅 interp 面生效) | 2037 |
| v1.11.0 | 2026-11-29 | P1 6.2 batch 3 = net(host=)/exec(allow=) 参数化(ADR-022:命名/数组两新形态;M3056[net-host-denied] 连接前强制/M3057[exec-cmd-denied] 基名匹配;spawn_all 穿透;M3055 三域扩展;fmt 三域回显收口 + 产物三域 wire;net 程序恒源码回退如实登记) | 2011 |
| v1.10.0 | 2026-11-29 | P1 6.2 batch 2 = AOT wire 收口(effectParams 进产物,越权程序产物模式 M3054 exit 101 与源码一致;无参程序产物字节零变化) + C 后端 fs fail-closed 显式门(前提修正:cc 无 fs 发射,绕过面本不存在;golden 34 语料零校准) | 1992 |
| v1.09.0 | 2026-11-29 | P1 6.2 第一片 = 参数化效果 fs(ADR-021:`with fs("/data/**")` 混列 + 模式文法三形态 + M3055 静态包含 + M3054 运行时强制——17 个 fs 内建 callStd 单点门禁,动态路径越权 panic)+ 顺带修复预存双引擎分歧(lambda panic 调用栈 tree 缺 <闭包> 帧) | 1981 |
| v1.08.0 | 2026-11-28 | P1 6.1 = Ming Agent 原生协议(LSP 四方法 ming/agent/*:类型上下文/契约摘要+证明状态/候选提交结构化反例/义务工件导出;ADR-020 安全边界 = 只读候选路径走既有 check)+ 参考 agent-client 独立仓库(纯标准库客户端,demo 修正循环 M3045 反例→修正→proven) | 1939 |
| v1.07.0 | 2026-11-28 | 桥 2 = Rust 契约桥(`ming bridge extract --from rust`:顶层 fn + /// doc 数学不等式,窄型同名忠实映射,isize/usize/f32 近似 note,Result·元组具名 skip;ADR-019)+ 第三个外部消费者 rustuserlib(真实 Rust crate 的 cargo test 对照签名基准,中性目录 4/4 exit 0) | 1927 |
| v1.06.0 | 2026-11-28 | 桥 1 = Python 契约桥(`ming bridge extract --from py`:PEP 484 注解 + docstring 数学不等式行,八型映射,确定性输出;ADR-018)+ 第二个外部消费者 pyuserlib(ADR-017 路径 2:独立仓库纯标准库核对 .mingi 桩,中性目录 4/4 exit 0)+ M3053 hint 对端中性化 | 1909 |
| v1.05.1 | 2026-11-28 | 首个外部消费者落地(ming-proof-consumer 独立仓库:独立证明复核器,三形态工件中性目录证据运行 exit 0)+ ADR-017 外部消费者三条件钉死(P1 准入达成;诚实边界:自建桥head ≠ 第三方采用)+ docs_check AGENTS 头部锚定 | docs_check 17 |
| v1.05.0 | 2026-11-27 | moltbook 集成工具 #18(register/login/me/post/comment/read/feed/notifications;污点全链,凭证永不打印)+ ADR-016 两项语言出口(http 请求 body 槽位出向透传——url/method/headers sink 不变;json.stringify_untrusted 落地)——真实 API 端到端烟测通过 | 1894 |
| v1.04.2 | 2026-11-27 | 自举工具 14→17(certverify 证书自洽校验/treehash 目录确定性指纹/semver 语义化版本)+ 既有工具五项审计修复(batch_rename/file_organizer 同名目标拒绝覆盖、wc 空文件计 0 行、mingkit read start<1 与三参区间具名拒绝、json_query 错误提示附实际键/实际长度)+ 合并审查(REQUEST_CHANGES)与独立复核全部收口 | 1863 |
| v1.04.1 | 2026-11-27 | CI 平台修复:v114.47 语料平台确定化(纯长链触发 depthBailed 防御;macOS 解析器栈平台差异——AGENTS §9 口径实锤)+ v114.48 平台容忍版 | 1837 |
| v1.04.0 | 2026-11-27 | 契约满足性检查(S-5/ADR-015):`check --stub` 调用点 requires 满足性(MVP=b-lite:全字面量实参机械求值,违反发 M3053[bridge-contract-violated];不可判 `stub_contract.contracts` 计数;不注入任何推导)+ 消费套件(`examples/consumers/verify_cert.py` Python 独立实现证书判据 + 消费指南) | 1836 |
| v1.03.2 | 2026-11-27 | R-19 覆盖扩面:SMT fixture 九语料(保留字重写/不可线性化/多文件分节——分节按命令行顺序具判别性守卫)+ 零命令允许列表 + 矩阵断言强化 | 1818 |
| v1.03.1 | 2026-11-27 | manifest v2:证书指纹绑定(`artifacts` = 该次导出的确切工件字节哈希,TOCTOU 单次导出闭环;`--proof-manifest` 放开到 cert 模式;cert 模式义务条目 `{has_cert,uses_goal,vacuous,reason}`;v1→v2 纯追加) | 1818 |
| v1.03.0 | 2026-11-27 | 自产线性证书(S-3a/ADR-014):`ming check --proof-format cert`——判定阶段负环即系数为 1 的 Farkas 证书,判据自包含(整数算术,第三方数十行可复核);`uses_goal`/`vacuous` 双字段;覆盖率不承诺、无证书 proven 具名;`tests/cert_check.mjs` 参考检查器(独立重算+三负例)+ 7 语料黄金 | 1809 |
| v1.02.6 | 2026-11-27 | provenance manifest(R-20/ADR-013):`--proof-manifest <path>` 出处清单(采集 pass 指纹/源 sha256/integer_model/engine_contract/义务判定表/solver:null 回填位;项目相对路径、覆盖源拒绝、8 键确定性；`--json` additive `proof_manifest`) | 1786 |
| v1.02.5 | 2026-11-27 | 操作数求值序收口(#93:比较/f64/位运算按源码序物化,条件位双面)+ 死分支处置(#94:`<<=`/`>>=` 三站点删除/防御断言)+ ADR-013/014 裁决(provenance manifest go;S-3 重定义为可独立复核证明工件——自产负环/线性证书,Alethe 降为文档旁路) | 1776 |
| v1.02.4 | 2026-11-27 | 守卫求值序(#92:`/ % << >>` 与 `+ - *` 操作数按源码序物化,panic 首行对齐、消息零漂移,顺带关闭 #91 算术/移位面)+ SMT-LIB golden fixtures(R-19:六语料逐字节黄金,fixture 比对无 z3 也执行,§116 本地门槛) | 1767 |
| v1.02.3 | 2026-11-26 | 契约桥 S-4.1(.mingi 桩携带效果/污点签名:@effects/@taint、格式 v2 双版本读)+ fuzz 强制短路副作用形态(R-17:纯净 v1.02.0 反向验证命中 #85 族;退出码参与 norm) | 1755 |
| v1.02.2 | 2026-11-26 | 实参求值序修复(#90:全调用面实参按序物化,panic 首行三腿逐字)+ Z3 外部消费验证接入 CI(tests/z3_check.mjs 六语料逐块断言 + z3-verify job;R-15 收口) | 1748 |
| v1.02.1 | 2026-11-23 | cc 短路求值序修复:`&&`/`||` 守卫块物化 + match guard 惰性 + while 条件语句化(同族一并修复 #88 通配臂源序 / #89 unwrap_or 急切求值);四引擎求值序对齐,种子 39039 恢复验收 | 1742 |
| v1.02.0 | 2026-11-23 | 契约桥 MVP:`ming bridge extract --from ts`(JSDoc→.mingi 确定性契约桩)+ `ming check --stub`(M3052 签名核对/载体双侧等价/毒化跳过)+ 规范文档 + 端到端示例;顺带修复 fmt 两处数据丢失(extern 声明静默删除 / `///` 注释翻倍复制);独立审查 1 MAJOR+5 MINOR 全修 | 1726 |
| v1.01.0 | 2026-11-23 | 证明协议首批:`ming check --proof-format smt-lib`(QF_LIA 义务→SMT-LIB 2.0 纯输出,零语义改动)+ docs/proof-protocol.md 规范 + --json 义务追溯字段(additive;独立审查 3 MAJOR 修复;Z3 消费验证待外部环境) | 1704 |
| v1.00.0 | 2026-11-23 | 1.0 正式发布(rc.1 准入批 + rc.2 G8/场景 5/5) | 1685 |
| v1.00.0-rc.2 | 2026-11-23 | R-6 G8 污字节消费通道(ADR-012)+R-5 两场景实现(T3 5/5) | 1685 |
| v1.00.0-rc.1 | 2026-11-22 | 1.0-rc 准入批(T2.4 清单 8 项全绿;契约生效/并行化/T1 实验/场景×3/英文 GUIDE) | 1650 |
| v0.100.0 | 2026-11-21 | ADR-011 P2 复制点过滤(#82 关闭;O1/O2 设计线全交付) | 1644 |
| v0.99.0 | 2026-11-20 | ADR-011 P1 创建点过滤(captureEnvFor) | 1627 |
| v0.98.0 | 2026-11-20 | ADR-011 P0 分析单源化(freenames.js) | 1612 |
| v0.97.0 | 2026-11-20 | P1 #79 修复 + O2.1 设计预研(ADR-010) | 1603 |
| v0.96.0 | 2026-11-20 | O1c 常量传播(pass 4/4;O1 完成) | 1586 |
| v0.95.0 | 2026-11-20 | O1b 通用窥孔(pass 2/4) | 1575 |
| v0.94.0 | 2026-11-20 | O1 字节码优化首批(折叠/裁剪/线程/DCE) | 1566 |
| v0.93.0 | 2026-11-20 | T5.1 跨语言基准对比报告 | 1551 |
| v0.92.0 | 2026-11-20 | C 后端 I/O 面 + O0 优化观测基线 | 1551 |
| v0.91.0 | 2026-11-20 | 工程收口:套件超时隔离 + 支持矩阵 + 文档校验 | 1541 |
| v0.90.0 | 2026-11-19 | 引擎一致性第三波 | 1539 |
| v0.89.0 | 2026-11-19 | 窄型归一同族收口 | 1524 |
| v0.88.0 | 2026-11-19 | 窄型注解遗留边界四项归一扩展 | 1506 |
| v0.87.0 | 2026-11-19 | ADR-009 S2:Slice[u8] 只读视图 + 窄型注解宽度归一 | 1488 |
| v0.86.0 | 2026-11-19 | ADR-009 S1:read_bytes_range 最小流式 | 1456 |
| v0.85.0 | 2026-11-18 | 窄型算术一致性收口 + AI 协作面第三波裁量 | 1441 |
| v0.84.0 | 2026-11-18 | 观测与诚实性复批 | 1405 |
| v0.83.0 | 2026-11-18 | 引擎一致性收尾 | 1398 |
| v0.82.0 | 2026-11-18 | 污点 v1.3 窗口:argv/响应头/metadata 三族翻转 | 1373 |
| v0.81.0 | 2026-11-18 | 引擎一致性小项清账 | 1333 |
| v0.80.0 | 2026-11-18 | AI 协作面第二波:fix 结构化处方扩面 + LSP 多文件补全第一切片 | 1300 |
| v0.79.0 | 2026-11-17 | 健壮性补刀第三刀:缺陷 #71 修复 | 1260 |
| v0.78.0 | 2026-11-17 | 健壮性补刀第二刀:缺陷 #70 修复 | 1251 |
| v0.77.0 | 2026-11-17 | v1.2 内容源扩面 | 1231 |
| v0.76.0 | 2026-11-17 | 健壮性补刀 + fix 处方扩面 | 1186 |
| v0.75.0 | 2026-11-16 | 健壮性收尾:残留裸栈崩溃面全面清零 | 1173 |
| v0.74.0 | 2026-11-16 | 内联汇编 | 1164 |
| v0.73.0 | 2026-11-15 | 技术债与观测收口 | 1141 |
| v0.72.0 | 2026-11-15 | 诊断质量补刀小批 | 1132 |
| v0.71.0 | 2026-11-15 | 诊断残留收口 | 1124 |
| v0.70.0 | 2026-11-15 | 诊断校准二期:#63 parser 级联雪崩抑制 | 1103 |
| v0.69.0 | 2026-11-15 | eval 运行时编译执行 | 1091 |
| v0.68.0 | 2026-11-15 | Untrusted[Json] 载体扩面 | 1066 |
| v0.67.0 | 2026-11-15 | 诊断协议校准/AI 修正回路"自信但错误"收口 | 1049 |
| v0.66.0 | 2026-11-14 | 观测与反馈纯校准版 | 1035 |
| v0.65.0 | 2026-11-14 | wasm 守护收口 slice 3 终章 | 1035 |
| v0.64.0 | 2026-11-14 | 信任边界与诚实失败收口 | 1016 |
| v0.63.0 | 2026-11-14 | wasm 剩余守护收口 slice 2 | 995 |
| v0.62.0 | 2026-11-14 | 服务端 v1 | 967 |
| v0.61.0 | 2026-11-14 | 污点最小片 | 945 |
| v0.60.0 | 2026-11-14 | 资源门禁一致性 | 905 |
| v0.59.0 | 2026-11-13 | 默认引擎全面性:wasm 覆盖收口 + 本地函数恢复 + 记账统一 | 881 |
| v0.58.0 | 2026-11-13 | AI 协作体验与文本工程 | 825 |
| v0.57.0 | 2026-11-13 | 循环/守卫敏感边界证明 | 791 |
| v0.56.0 | 2026-11-12 | 引擎一致性与缺陷清零 | 764 |
| v0.55.0 | 2026-11-12 | 跨函数契约摘要 | — |
| v0.54.0 | 2026-11-12 | `with unsafe` 最小实现 | — |
| v0.53.0 | 2026-11-12 | 可信构建与跨平台验证基线 | — |
| v0.52.0 | 2026-11-12 | QF_LIA 第二片:越界包含静态验证 | — |
| v0.51.6 | 2026-11-12 | 自举工具优化 + 两个语言/工具链 P0 | — |
| v0.51.5 | 2026-11-11 | CLI 边界 | — |
| v0.51.4 | 2026-11-11 | 检查器小缺陷 | — |
| v0.51.3 | 2026-11-11 | C 后端 UB 修复 | — |
| v0.51.2 | 2026-11-11 | 构建可信性 | — |
| v0.51.1 | 2026-11-11 | 契约纯性 + ensures 全路径 | — |
| v0.51 | 2026-11-11 | 效果门禁闭合 | — |
| v0.50.1 | 2026-11-11 | wasm 比较操作码修复 | — |
| v0.50 | 2026-11-11 | 自举工具统一入口 `ming tools` | — |
| v0.49.1 | 2026-11-11 | GCM 最小帧修复 | — |
| v0.49 | 2026-11-11 | ABI 哈希构建缓存 | — |
| v0.48 | 2026-11-11 | QF_LIA 证明子集第一片:M3042 ensures 直线体静态验证 | — |
| v0.47 | 2026-11-11 | 契约阶段 2 完成:mut 方法退出时的 invariant 重查 | — |
| v0.46 | 2026-11-11 | 契约阶段 2 第一步 | — |
| v0.45.1 | 2026-11-11 | tools 检视 | — |
| v0.45 | 2026-11-10 | 契约系统阶段 1 | — |
| v0.44.1 | 2026-11-10 | AI 协作指南 AGENTS.md + 实施计划 + 参考语言跟踪 | — |
| v0.44 | 2026-11-10 | AI 协作护栏 | — |
| v0.43 | 2026-11-10 | ffi 字符串桥 | — |

<details>
<summary><b>展开:逐版详细修订记录(v0.91 → v0.43)</b></summary>

- **v0.98.0** — **ADR-011 P0 分析单源化(零行为;#82 修复第一期)**:collectFreeNames/collectLambdaLocals/addPatNames → src/freenames.js 叶模块(VM plan 与 tree captureEnvFor 单一事实来源);字节码 10 程序×两态逐字节等价;M1 禁令合规(死代码承重勿修,sha256 机械证明);§109 9 check;独立验证 PASS。
- **v0.99.0** — **ADR-011 P1 创建点过滤(captureEnvFor)**:闭包创建只快照 body 自由变量可达的绑定(过滤重建,替代全链 snapshotEnv);**92/92 探针·腿零行为漂移**;性能门槛全达成(p_chain_22 deepCopy 435→181/p_big_parent −10,003/p_bind_closure_hot 不变);f8a 深链×pad 创建级联消除 −88%;变异实验 (i)(ii) 抓住/(iii) 定案。**§110 15 check;1627 项 0 失败**。
- **v0.97.0** — **P1 修复 #79(VM builtin 方法实参不深拷贝;双引擎值语义分歧,HEAD 预存)**+ **O2.1 设计预研**:`v.push(w); w.push(2)` tree 1/2 vs VM 2/2 → 修复=builtin 分派 args.map(deepCopy)(用户方法零双重拷贝);独立验证 21 探针×四腿全绿。ADR-010 拷贝消除设计(freshness 格/O2a·b·c)+ 调研(**270 万 deepCopy 几乎全为标量 no-op;O2 热路径收益≈0;deepCopy 不计 --max-alloc**)——O2 降级待真实 workload;新登记 #80(Vec.slice/filter 返回值浅拷贝)与 #82(树引擎闭包复制 parent 链不完整——递归快照 2^n OOM,审查回退后登记开放 P1;同源 p_flat_80 在 HEAD 亦 OOM)。**并修复第二个 P1 #81**(deepCopy 缺 vclose 分支——闭包绑定/传参别名:tree 1/2/1/0 vs VM 1/2/3/0;修=captures 逐项深拷贝+__retSpec 保真;§108 8 check:绑定/HOF/传参/工厂/容器捕获/__retSpec 窄型/AOT)。**§107 9 + §108 8 check;1603 项 0 失败;fuzz 三种子 ×40 0 分歧**。
- **v1.00.0-rc.1** — **1.0-rc 准入批(T2.4 清单 8 项全绿;非语言面;零新增 M 码)**:**T2.2 冻结令确认(2026-11-22)+ T2.3 稳定性契约生效**(复核位 #1/#2 子项/#4 裁决落盘;AGENTS §6 硬规则联动)+ **T2.4 套件并行化**(tests/run.mjs 分节并行 --parallel/--jobs/--groups,默认串行不变;串行 1078.3s → 并行 **320.5s = 3.36×**,1644 项逐节一致/端口零冲突;审查 APPROVE)+ **T1.2-c 对照实验全量采集**(126/126 run = 14 任务×3 语言×3;协议 v2.2 两次作废留痕;矩阵 42 格复算零差异;数据审查 PASS)+ **T1.3 分析报告**(docs/experiment-report.md——**H1/H2 均判不确定**:天花板效应 97.6–100% 使预注册 >20% 判据失去区分力;M4 token 方向不利 ming 如实登记)+ **T3 场景试点 3/3**(log_forensics/file_integrity/protocol_parser——gen_fixtures 确定性 fixture + 三语言 solutions + verify 全绿 + 不 panic 专项;gap log 5+3+8 条)+ **缺口 4 env_blocked 并入采集器**(b3/b4 端口预检,36 腿零误拦)+ **英文 GUIDE 关键章节**(docs/guide-en.md 四章忠实转述;审查 40+ 主张零发明)+ **§5.1 缺陷四项具名降级为文档限制**(#74/#76/#77/#80;#75/#78 维持登记)+ **§111 补 env_blocked 回归 6 check(套件 1650)** + **T3-pre 两场景 spec + AGENTS PAR_GROUPS 登记纪律**。**验证:fuzz 三种子×3 轮 0 分歧/proof_fuzz 100 例 0 误报;docs_check 14/14;全套件 1650 项 0 失败**。
- **v0.100.0** — **ADR-011 P2 复制点过滤(#82 关闭)**:deepCopy closure → captureEnvFor 过滤重建(创建点同款);**23 文件×4 腿全矩阵恰 7 槽翻绿=全部分歧锚至 VM 值**;间接引用链(g→h→c 三层)对抗实测——复制沿自由变量边单路径传递整链值快照,**无 v0.97 双路 2^n**;过近似边界实测(可观察通道全闭);snapshotEnv/__snapSeq 消亡;零自由快路径(1M 复制 810ms ≤850,计数逐字节恒等)。**§111 17 check;1644 项 0 失败;fuzz 三种子 ×40 0 分歧;opt_gate 374**。ADR-011 三期全交付。
- **v0.96.0** — **O1c 常量传播(constPropPass;零新语言面;O1 四 pass 全部交付)**:不可变 let 标量/str 常量 LD→CONST(spanIdx 继承)使下游折叠成链;六放弃锚(SET/ADDI·复合赋值/闭包捕获/形参/窄型归一 ST/容器——`x[0]=99` 不发射 SET 的陷阱靠类型白名单拦截);ST 支配 CFG BFS 证明;实测 cp1 −16.7%/cp2 −27.3%/hello −10.7%(传播后触发全字面量 CONCAT 折叠);§105 两处校准理由化。**§106 11 check;1586 项 0 失败;opt_gate 374 断言;fuzz 三种子 ×40 0 分歧**。
- **v0.95.0** — **O1b 通用窥孔(peepholePass;零新语言面)**:纯值语句 `[CONST|LD][POP]` 双删(跳转目标守卫防 `a && b;` 假标签漏弹)+ 全字面量 CONCAT 折叠(插值不计 --max-alloc 已核实);LD+ST/DUP+ST/`!`反转/相邻 CONST 四项裁决不做并登记;实测纯值语句 −22.2%/全字面量 CONCAT −42.9%/§104 死分支形态 −22.2%;panic 值语句 `1/0;` 两态逐字保留。**§105 9 check;1575 项 0 失败;opt_gate 291 断言;fuzz 三种子 ×40 0 分歧**。
- **v0.94.0** — **O1 字节码优化首批(常量折叠/分支裁剪/跳转线程/DCE;语义保持;默认开,--no-opt/MING_NO_OPT 关)**:编译器在字节码上做常量折叠(不溢出才折:溢出/除零/模零/移位越界保留运行时 panic 逐字)、常量分支裁剪+跳转线程、DCE(JUMP terminal 后死代码真删);**审查 REQUEST_CHANGES 修复后通过**——B1 浮点常量 AOT wire 无损编码(-0.0/NaN/±Inf/1.0e400/const 浮点表达式 dist 与源码逐字;顺带治愈 HEAD 预存 AOT 缺陷)+ M1 str `+` 不折叠(保 --max-alloc 三腿一致)+ m1/m2(构建/工具缓存键含 opt 状态、build --no-opt);opt_gate 187 断言;instr 实测 fib −8.0%/fib_cc −11.8%/filescan −5.2%。**§104 15 check;1566 项 0 失败;fuzz 三种子 ×40 0 分歧**。
- **v0.93.0** — **T5.1 跨语言基准对比(纯测量)**:tests/bench_vs/ 采集 harness(7 任务 × Node 24/Python 3.10.11/C -O2/Ming tree·VM·cc,语义等价四语言实证)+ docs/bench-vs-baselines.md(诚实含输项:HOF/词频慢 Node 21–31×;循环累加快 Python 6.5×;wasm 数值热点与 CPython 同档;启动 ≈ Node;cc 资格面 5/7 N/A 如实)。零语义改动;1551 项 0 失败不变。
- **v0.92.0** — **C 后端 I/O 面 + O0 优化观测**:**T5.2**(print 插值串放行——段类型 str/i64/u64/f64/bool 与 displayStr 逐字节、先求值后输出保序;函数体块尾表达式放行;契约+块尾具名拒绝;C 指纹零变化;hello/fib 三腿逐字;wordcount 三缺口如实具名拒绝)+ **O0 优化观测**(MING_STATS 统计面/bench 扩 5 项基线刷新/opt_gate 44 断言/opt-baseline 优化前基线——拷贝密集 deepCopy 270 万次/10 万迭代实证 O2 靶点)。独立审查 REQUEST_CHANGES(1 MAJOR——f64 负零 -0.0 三腿分歧,ming_float_str 空体死代码已修归一 +0.0;m2 main→i64 块尾退出码 wrapper 丢弃已修;#76 登记)修复后通过。**§103 10 check;1551 项 0 失败;fuzz 三种子 ×40 0 分歧**。
- **v0.91.0** — **工程收口(纯工具/文档面;零语义改动)**:**T4.1 套件超时/隔离**(spawnT 统一出口默认 120s 超时杀树/唯一无界 spawn 补界/102 处分节计时/挂起未复现如实记录;§101 机制自测)+ **T4.3 支持矩阵**(21 形态×5 后端=105 格机器可验证表,harness 即真相源,期望≠实际 exit 1;cc 腿参与)+ **T4.4 docs_check**(5 项 14 断言,首跑即抓三语 README 当前版本漂移并修复)+ **CI docs-and-matrix job**(v53.20 校准理由化:uses 计数→官方白名单)。**§101 2 check;1541 项 0 失败;fuzz 三种子 ×40 0 分歧**。
- **v0.90.0** — **引擎一致性第三波(预存分歧清账;零新增 M 码;无新语言面)**:**#73 AOT struct 相等分歧修复**(valueEquals 同类型判定;wire 不变)+ **tree ctor 作值对齐 VM**(p1_ctor 形态三腿一致)+ **BIND 归一 panic 位置列统一**(tree 向 VM 对齐 3:5→3:9;PIdent 口径;i32/u8 同族)+ **u64 字面量消息未达活复现登记关闭**(架构师 15 探针 + 实现 q1–q24 四腿统一,§100 v100.9–v100.13 锁定)。独立基线审计:纯净副本 31 探针 × 三腿(+AOT)逐字基线(审计脚本一键复跑,集成后对照零漂移)。独立审查 REQUEST_CHANGES（1 MAJOR——VM ctor 分发缺深拷贝：callValue/CALLMETHOD 两处裸引用传 constructVariant，同表达式后置变异形态静默双引擎值分歧——修复 = vm.js 两处 args.map(deepCopy) 对齐 MAKEENUM 先例 + §100 v100.14/15 回归锚（构造点快照 1/2/2、2/3 三腿逐字）；NOTE-1/2 登记 #74/#75、NOTE-3 v100.9 措辞收窄）修复后通过。**§100 15 check;1539 项 0 失败;fuzz 三种子 ×40 0 分歧;proof_fuzz 0 误报**。
- **v0.89.0** — **窄型归一同族收口(零新增 M 码;双引擎对称)**:**Map 值位**(第五同族缺口:规格树 `{kt,vt}`/MapLit 递归/`__valTy` 打标/set·下标写归一;键位守门在 checker,kt-only 资格排除取舍登记)+ **lambda 返回位**(双通道正交:checker 统一回写 `narrowRetSpec`/`narrowParamTypes` + 值标签 `__retSpec` 打标——通道①独立面 checker 合法程序内不可达,纵深防御口径如实)+ **enum payload**(def 驱动构造位归一,VM MAKEENUM 全 6 发射点 normSpecs,artifact wire 兼容)+ **推断型静默面 M1a/M1b**(值标签驱动:bindPattern 窄标签登记/uniformNarrowSpec 统一打标——**fuzz 对该面结构性失明,以定向断言补覆盖**)。审查 APPROVE-with-minor(2 MAJOR 预存登记级:tree ctor 作值 M4001 分歧/绑定归一位置列分歧;5 MINOR 全落实)。**§99 18 check;1524 项 0 失败;fuzz 三种子 ×40 0 分歧;proof_fuzz 0 误报**。
- **v0.88.0** — **窄型注解遗留边界四项归一扩展(规格树声明驱动;零新增 M 码)**:**规格树**(declaredSpecOfTyAst/PatAst/Ty/StructDef + normBindValue 递归 + `__elemTy`/`__spec` 打标)——① struct ctor+字段写 ② Vec 标注初始化/push/元素写 ③ 无标注 lambda 形参(checkLambda 统一回写 `narrowParamTypes`)④ 元组模式绑定——四边界静默回绕收敛 M4002 双引擎对称;**AOT 兼容方案 a**(wire normSpec 序列化 + validateArtifact BIND/ST/SET 界检查);**wasm 资格面扩展**(declHasNarrowLet 匹配 Vec[窄]/元组标注);**独立基线审计**(16 探针纯净副本三腿逐字 0 分歧——标签位驱动异质面) + **fuzz 5 窄型 shape 差分探测器**(突变实验实证抓分歧)。审查 APPROVE-with-minor(放行条件:M1a/M1b 推断型静默面登记 + **#73 预存 AOT struct 相等分歧登记**——poolAdd structspec 不去重→跨构造点 dist 恒 false,worktree 实锤归属 HEAD,均落实)。**§98 18 check;1506 项 0 失败;fuzz 三种子 ×40 0 分歧;proof_fuzz 0 误报**。
- **v0.87.0** — **ADR-009 S2:Slice[u8] 只读视图 + 窄型注解宽度归一(零破坏窗口;零新增 M 码——M3051 新登记)**:**`Slice[u8]`**(ADR-009 §2.2:`v.view(start, len)` 仅非 mut Vec[u8] 绑定;越界 M4003 视图变体三引擎逐字;方法面 len/get/at;**块内线性**——return/容器/传参/再绑定/lambda 块尾与捕获 → M3051[slice-escape] 编译期拒绝;运行时零拷贝 base 同一性白盒;wasm 具名不资格/cc C1;证明面接入延后)+ **窄型注解宽度归一**(let/重赋值/传参/返回四边界按声明类型重标 V.int,tree/VM 双引擎对称——M1 预存语义缺口收口:`let a: i32 = 2147483647; a + 1i32` 从静默收敛为 M4002;wasm 窄型 let 门禁 analyze 具名条款 + clone 纵深防御;**闭包捕获归一三层断裂闭合**——snapshotEnv/deepCopy closure/compileLambda 透传,审查 MAJOR-2 追踪修复)。审查 REQUEST_CHANGES(2 MAJOR 定向修复;事故复核通过)后通过。**§96 18 check + §97 14 check;1488 项 0 失败;fuzz 双种子 0 分歧;proof_fuzz 0 误报**。
- **v0.86.0** — **ADR-009 S1:read_bytes_range 最小流式(零新增 M 码)**:**`std.fs.read_bytes_range(path, start, len) -> Result[Untrusted[Vec[u8]], str]`**——范围读(短读截断合法/负参与越界 Err/`len=0` 短路 Ok 空/校验优先级锁定)、**单次 8MB 上限保留、总量用户循环分段**(rossum 30 帧形态)、计费按实读、同源同污第三载体、仅普通文件;tree/VM 一致、wasm strict none、cc C1 不变;**>8MB 机器证明**(v95.13:12MB+123 两段拼接逐字节;v95.15 短读计费);文档诚实性修正(read_file 无 8MB 上限/write_bytes 单次写入量/内存 780MB 诚实注记/来源全景 9→12 源)。**ADR-009 已落盘**(维护者复核位 §7;S2 Slice v0.87+)。审查 REQUEST_CHANGES(1 MAJOR——补 >8MB 证明;实现零缺陷)修复后通过。**§95 15 check;1456 项 0 失败;fuzz 双种子 0 分歧;proof_fuzz 0 误报**。
- **v0.85.0** — **窄型算术一致性收口 + AI 协作面第三波裁量(零新增 M 码)**:**intBin 窄型 fits 门**(运行时携带窄 bits 值的 `+`/`*`/`/` 快路径补 fits——`127i8+1i8`/`i32::MIN/-1`/u32 溢出从静默回绕收敛为 M4002 三腿逐字;零校准;表述边界=注解不产生窄型运行时值,预存缺口登记 v0.86+)+ **M3013 无损拓宽 fix 族**(快照数据唯一有据族:窄侧 Ident/字面量包 `(x as i64)`,f-probe 0 error,镜像分支锁定,窄结果位边界记录)+ **VM ADDI 两件**(>2^53 合法和 BigInt 回落 / `-=` 消息模板按符号选择,与 tree 逐字)。审查 APPROVE-with-minor(0 BLOCKER;1 预存 MAJOR 登记+表述收窄;3 MINOR/5 NOTE 全落实)。**§93 23 check + §94 13 check;1441 项 0 失败;fuzz 双种子 0 分歧;proof_fuzz 0 误报**。
- **v0.84.0** — **观测与诚实性复批(纯测量/文档为主;零新增 M 码)**:**coverage 复测** 95.0% 行/90.3% 函数(纯净副本插桩 1398 项全绿;vm.js 99.0%/76.2%;死导入裁决不删登记)+ **bench 第 6 项「契约 invariant 字段遍历」**(4 字段/单字段 vm 1.65x、tree 2.08x——亚线性,基线刷新 WARN 0)+ **AI 修正回路快照复测**(24 形态重建,语料入库 tests/ai_loop_corpus/;捕获 91.3% 不变/级联 1.75→1.29/误导 7→0——v0.85 数据链可复跑)+ **fits bits=32 修复**(`1<<(bits-1)`→`2**(bits-1)`:to_i32 恒 None 修复、VM i32 ±1 假 M4002 双引擎分歧同宗收口)+ 文档诚实性批(references 5 处/capabilities 复算/N-66 口径)。审查 REQUEST_CHANGES(2 MAJOR 表述面)修复后通过;新登记 3 项窄型算术预存分歧转 v0.85。**§92 7 check;1405 项 0 失败;fuzz 双种子 0 分歧;proof_fuzz 0 误报**。
- **v0.83.0** — **引擎一致性收尾(无新语言面;零新增 M 码)**:**M4004 消息四引擎统一**(wasm panic_m4004_op TI+18 尾部追加/泛化导入保留;kind 0/1=i64、2/3=u64;cc PZ 去 ctx.specific 门——除零/取模零 × i64/u64 × main/eligible 四引擎首行逐字)+ **#58 cc 残留**(vec_set 表达式级 span + 写 flavor 去读后缀,零校准)+ **#72 缺陷收口**(i32::MIN 取负 tree 曾静默回绕 vs VM M4002——interp number 路径补 signed fits 门覆盖 i8/i16/i32 + vm UN 补 span;v91.9 三腿锁定)+ **取负 tree 位置缺口**(negSlow 补 span,§87 承诺兑现)+ **LSP 占位符过滤**(use x as 回落泄漏 mingLspPlaceholder → 出口过滤)+ **N-60.1/N-61.2 卫生件**(terminate 先于熔断 finally 收割;tryWasm clone 保护 checker sig)。校准:v87.22/v87 neg 解锁/v58.11 三校(c18cc21f…→d60e3c89…)/v91.9 行号(审查 B1)。**§90 16 check + §91 9 check;1398 项 0 失败;fuzz 双种子 ×40 0 分歧;proof_fuzz 0 误报;独立审查 REQUEST_CHANGES(1 BLOCKER——测试断言行号,实现面零问题)修复后通过**。
- **v0.82.0** — **污点 v1.3 窗口:argv/响应头/metadata 三族翻转(ADR-008 清单 12 项;破坏性 minor 一次到位;零新增 M 码)**:**argv = `Vec[Untrusted[str]]`**(元素级;main 净声明 → M3049,不留 clean 旁路;消费 = sanitize_cli_path/parse_i64/内容位保污透传;REPL/test 空参)/ **响应头第四载体 `Untrusted[Map[str,str]]`**(键值同污;投影表 len/is_empty/get/has/keys/values,mut 面 M3050 只读;contains_key→has 偏差登记)/ **fs.metadata = `Untrusted[Json]`**;引擎面零新机制(v80.17(a) 形态保持——元素级解包实测会翻 strict 语义已回滚);**迁移 20 位**(14 工具 + 4 tests + 2 net_e2e parse_i64 端口惯用法;良性路径冒烟逐字节;edit.ming 内容位真实换行缺陷集成期实测修复——esc 污进污出);M3049 remedy 载体感知扩 Map + M3050 白名单第四载体 + M3023 消息翻转。**§88 17 check + §89 23 check;1373 项 0 失败;fuzz 双种子 ×40 0 分歧;proof_fuzz 0 误报;独立审查 APPROVE-with-minor(2 MINOR 全落实 + 8 项架构师登记全收口)**。
- **v0.81.0** — **引擎一致性小项清账(无新语言面;零新增 M 码)**:**M4002 消息四引擎统一(N-65.4 收口,分支 a)**——wasm 溢出检查经新导入 `panic_m4002_op`(TI+17 尾部追加,泛化导入保留旧 AOT 兼容)携带操作数,宿主按 tree/VM 同款模板组消息;架构师顺带收口 cc eligible 泛化残留(cbackend ctx.specific 门拆除)+ 修正 cc main 除法溢出预存偏差(tree 专属模板 `整数除法溢出:a / b`);**tree ContSig/BrkSig 纵深防御**(interp.js brkContGuard → 具名 M4001,v0.79 审查 NOTE-1);**json_query C0 序列化收敛**(27 条 C0 replace 与引擎 jsonWrite 逐字节对齐,良性路径零回归;孤立代理对分歧登记)。校准理由化:v63.37/v39 fn-ovf/v58.11 C 指纹(c62b5c0d…→c18cc21f…);登记不预支:M4004 eligible 泛化分叉/取负 tree 位置缺口/Vec 复合赋值 VM 1 列差。**§86 11 条 + §87 22 条;1333 项 0 失败;fuzz 双种子 ×40 0 分歧;proof_fuzz 0 误报;独立审查 APPROVE-with-minor(4 MINOR 全落实)**。
- **v0.80.0** — **AI 协作面第二波:fix 结构化处方扩面 + LSP 多文件补全第一切片(无新语言面;零新增 M 码——复用既有码面;快照数据驱动 docs/ai-loop-snapshot.md)**:fix 发射族 **4 → 9**(M3015 方法名 nearest 改写——与消息后缀单一来源 methodNearFix/M3006 Json 点字段 → `x.get("f")`/M3004 声明处补 `mut `/M3008 str 拼接标量包 `str(...)`——整值浮点补 `.0` 保值等价/M3012 插值包 `debug(...)`;守卫 = Untrusted 一律拒发(洗白禁令)+ 每族替换域与排除面锚定 + f-probe"应用后必消除"机器证明);LSP 多文件补全第一切片(本地 use 导入成员补全/`use ` 行上下文补全——此前回落通用列表系错补,现仅 `std.<mod>` 全名 + 本地同目录模块名/std as 别名成员验证;保守原则不变,宁可空列表不可错补)。**§84 26 条 + §85 9 条;1300 项 0 失败;fuzz seed 44044×40 0 分歧;proof_fuzz 100 例 0 误报**。独立审查 REQUEST_CHANGES(1 MAJOR + 3 MINOR)修复后通过(MAJOR-1 M3008 整值浮点 fix 值不等价,修复 + v84.26 锁定)。
- **v0.79.0** — **健壮性补刀第三刀:缺陷 #71 修复——lambda 体内 continue/break checker 漏洞(无新语言面;零新增 M 码——M3010/M3011 复用)**:checkLambda 重置 inLoop(lambda 体 = 新函数边界,循环外 continue/break → M3010/M3011;体内自带循环合法)+ compiler 防御分支裸 POP 改具名 CompileError(纵深防御);修复前三态(过拦/tree 吞迭代/VM 崩溃)全部消除。**§82 8 条目 9 check;1260 项 0 失败;fuzz 0 分歧**。
- **v0.78.0** — **健壮性补刀第二刀:缺陷 #70 修复——VM for 内 match 臂 continue 双引擎分歧崩溃(无新语言面)**:for 循环体内 match 臂 `continue` 曾致 VM 引擎 TypeError 进程崩溃(tree 正常——双引擎分歧 P1;plan §5.1 缺陷 #70,v0.77 迁移期发现并登记 v0.78 候选首位;v0.77 自举工具迁移已避开该形态);根因实测定案——match 宗量贯穿臂体留在操作数栈上、Break/Continue 的 JUMP 不清理栈上活临时（for 崩溃/while 每轮泄漏/break 静默泄漏三形态）；修复 = 纯编译器层 matchTemps 词法计数 + 四循环点 breakCtx 快照 + 前置 POP × popN（无 match 形态字节码与 v0.77 逐字节相同）；§81 16 条目 18 check；**1251 项全绿**；fuzz 双种子 0 分歧。**独立审查 APPROVE-with-minor（0 BLOCKER/0 MAJOR——纯净副本逐指令字节码对照：无 match break/continue 逐字节相同）**。
- **v0.77.0** — **v1.2 内容源扩面(fs/net/proc 污点来源 + 污值代数 + 两域接缝;ADR-007 清单 14 项;零新增 M 码——M3049/M3050 复用)**:**来源必污一次到位(签名翻转不留 clean 变体)**——`fs.read_file → Untrusted[str]`、`fs.read_bytes → Untrusted[Vec[u8]]`(**第三载体**,操作面 len/is_empty)、`fs.list_dir → Vec[Untrusted[str]]`、`proc.exec` stdout/stderr → 污 + **cmd/args 命令注入 sink**、`net.http_*` body → 污 + headers sink;env/stdin/extern/serve 不动;**argv 载体 defer v1.3**、assume_clean 不做、`io.read_to_end` 审查 M1 补裁翻转 → Untrusted[str](与 read_line 同源同污)。**污值代数(ADR-007 清单 4,THE CRUX)**:`Untrusted[str]` 操作面 5 → **28 方法**(clean 13 标量/布尔净 + keep 10 保污 + keepVec 2/keepOpt 1 载荷保污 + keepBytes 2;逐函数裁决表 checker `UNTRUSTED_STR_ALGEBRA`)+ `+` 拼接传播(污+净→污)+ 净目标 `+=` 污值 → M3049。**两域接缝闭合(清单 5)**:`json.parse` 载体感知——污 str → `Untrusted[Json]` 污进污出,净 str → 净 Json 逐字不变;污内容直入 eval 的窗口机械关闭(清单 11 零新机制)。**出向透传(清单 6 + 实现期裁决)**:write 家族内容/数据、print/print_raw/eprint 内容参数——污值合法写盘/回显(存储非边界穿越;debug/插值/as/str() 维持禁面);**`std.str.index_of(hay, needle) -> Option[i64]` 新函数**(字符下标含增补平面)。**净化器族不扩**(清单 10)、wasm/C 零新机制(清单 11)。**迁移面**:12 自举工具 23 源/汇位(tools agent:污值代数保污链/路径条目 sanitize_cli_path/回显与落盘透传/engdiff 污 stderr Err 保污)+ examples fs_demo;**验收 = 良性路径逐字节不变**(v0.61 口径):12 工具 52 命令冒烟基线对照 155/156 文件逐字节一致 + 1(ENOENT 系统消息根路径绝对路径差,消息同构);tests §80 21 条 37 check（逐源标污/代数逐类别/接缝双向/透传/exec 双向/eval 关闭/资格中性）；全量 1231 项 0 失败；fuzz 双种子 0 分歧；审查 REQUEST_CHANGES（1 BLOCKER + 2 MAJOR）修复后通过。
- **v0.76.0** — **健壮性补刀 + fix 处方扩面(无新语言面;零新增 M 码——复用既有码面)**:第五崩面收口——**call-arg(调用实参)嵌套纳入深度守卫**(v0.75 RED FLAG 登记项兑现;此前不在 v0.73 表达式深度守卫覆盖内,超限报稳定 M2001"表达式嵌套过深(>120 层)"口径——parsePostfix 三重入点(实参/下标/postfix 字面量链)计入 exprDepth,阈值 120 复用,崩点实测 call/index 253、postfix 链 243,合法边界 118 层存活/119 触发);**fix 结构化处方扩面**——M3002(类型不匹配)族新增 fix 处方(沿 M3049 remedy 先例措辞纪律;污点摘标注旁路守卫),79 码中发射 fix 的族数从 3 → 4(新增 M3002;M2002 另增 eof 收尾发射点)。**1186 项全绿**(§79 13 条);fuzz seed 44044×25 0 分歧、proof_fuzz 0 误报。
- **v0.75.0** — **健壮性收尾:残留裸栈崩溃面全面清零(无新语言面;零新增 M 码,复用 M4005[stack-overflow] 作 check-time 诊断变体——"栈溢出"语义本名,消息分层;plan §4.10)**:四残留崩面收口为稳定诊断——**checker 递归守卫**(checkExpr 单点 try/finally 配对,先例 v0.73 exprDepth;二元/调用/成员/下标链全覆盖,消息"表达式嵌套过深(>N 层);提示:拆分嵌套结构或引入中间绑定")、**lexer 插值嵌套守卫**(scanString 深度计数,超限稳定诊断)、**parseType/parsePattern 深嵌套守卫**(挂点模式同 v0.73 exprDepth，复用 M4005；崩点深一个量级,阈值相应更高)——阈值全部二分实测校准,合法深嵌套不误伤、恢复路径零残留(finally 配对);**深度守卫五域总述**(parser 表达式 120/lexer 插值/checker 递归/parseType/parsePattern;跨机不承诺守卫先于裸崩——GUIDE §22 一处总述)**——健壮性弧线彻底关闭**;顺带 asm 表达式位 hint(v0.74 审查 NOTE-2:`let x = asm {…}` 诊断加专用提示,不再回落 struct 字面量路径误导)。**1173 项全绿(§78 健壮性 9 条——六挂点阈值 450/950/1450/2000/1200 实测二分校准+合法面 32 文件+零残留+asm hint);fuzz 双种子(44044/777)0 分歧。
- **v0.74.0** — **内联汇编——显式能力 `with asm`(北星支柱 2 兑现;ADR-006 12/12 go,维护者需求在案;新码 M4017)**:语法 `asm { 模板字面量+ out/in/clobber }` 仅语句位、全 i64 操作数、out 必须 mut(类型化操作数 GCC 约束模型——不暴露裸寄存器直写);**注入卫生=模板/约束/clobber 字面量强制**(解析层拒绝拼接,值走 gcc 约束机制);**仅 ming cc 真实执行**(C6 旗标)——tree/VM/wasm → M4017[asm-cc-only] panic exit 101 消息逐字(号段复用登记);build 具名回退 + tools probe 排除;syscall 桩形态限 Linux x86-64;可执行内存/ROP/块外跳转明确不做(范围边界);fmt/lsp AsmBlock 配套收口(修复前 fmt --write 静默删块——P1);fuzz 合同不含 asm(§77 专项锁定)。**1164 项全绿**(§77 asm 专项 28 位点 + §76 9 条 + …);fuzz 双种子 0 分歧;proof_fuzz 60 例 0 误报。
- **v0.73.0** — **技术债与观测收口(§4.9 三任务;无新语言面;零新增 M 码)**:解析深嵌套守卫(表达式递归计数器 + 四挂点 try/finally——裸栈 RangeError → 稳定 M2001"表达式嵌套过深(>120 层)",阈值二分实测校准,合法面 10 倍余量)/coverage 基线复测刷新(**94.8% 行 / 89.7% 函数**,vm.js 74.2% 短板分析 + 补测 3 项落地)/GUIDE 交叉引用 15 行 29 引用 + 3 处历史漂移修正。checker 拆分维持 defer、ADR-006 不做(理由 §4.9.2)。**1141 项全绿**(§76 9 条);fuzz 三种子 0 分歧;proof_fuzz 0 误报。
- **v0.72.0** — **诊断质量补刀小批(v0.71 审查 2 MINOR 收口;无新语言面;零新增 M 码)**:if 分支混型 M3049 对称化(checkIf 仿 match 双向接入——混型位接 untrustedMismatchDiag,不再维持 M3002 与 match 不对称,统一净化 hint;直传/双侧污逐字不变)/M3049 remedy 分流(直传位文案逐字不变;复合载体位中性措辞,去"整体改声明"误导)。诊断校准弧线彻底关闭(v0.67→v0.70→v0.71→v0.72);**1132 项全绿**(§75 补刀 8 项);fuzz 双种子 0 分歧。
- **v0.71.0** — **诊断残留收口(§4.8 五任务;无新语言面;零新增 M 码)**:salvage 精化(深度 0 `id(` 停机启发式——被吞区域疑似调用行救回,真实错误恢复报出;锚定语料仍恰 1 条)/valBrace 构造级登记所有权(块入口快照 + 种子层同步递减——伪诊断→真实诊断,s1 伪清零)/嵌套污点 M3049 化五形态(判定翻转 typeContainsUntrusted + callCtor 前置——统一净化 hint;直传/双侧污逐字不变;§65/§66/§71 零校准)/#61 ming test 失败栈位置接线(callSpan 双路径透传 + tree 帧名 `test <名>` 对齐——undefined → file:line:col 三引擎逐字,N-60.4 一并解决)/DX 顺带(N-68 fmt --write 回执、N-67 元组行如实登记无 t.0 下标、N-64 examples/unstr_demo.ming)。独立审查通过(2 MINOR 登记 → v0.72 候选);独立验证 7 项判定零 RED FLAG;**1124 项全绿**(§74 17 项);fuzz 双种子 0 分歧。
- **v0.70.0** — **诊断校准二期:#63 parser 级联雪崩抑制(无新语言面;零新增 M 码)**:语句层 `recover(false)` 改**深度感知 panic-mode 恢复**(`{}` 深度跟踪——失败语句的 `{...}` 区域整体吞掉;`;` 仅深度 0 停机;`}` 深度 0 返回不消费、交还块循环;语句停机表**移除 `test`**——它不是语句关键字而是顶层项关键字,原停机导致同位停住 → 强进 1 token → `ident {` 误解析为结构体字面量引发级联);parseBlock/parseProgram 的 catch 强进路径修复(recover 未前进时强进后继续 recover 到下一语句边界);**1 根因 → 1 条诊断**——锚定语料实测基线 4 条 → 目标 1 条、级联比 11x → 1x,错误 fix"建议加冒号"与顶层级联("顶层不能写 let…"误导)随结构体字面量误解析路径消失;**诚实边界**:失败语句之后到下一语句边界的合法语句一并吞掉(诊断正确性优先于语句 salvage),顶层 recover 行为不变,M2001/M2002 码与消息文本不变、首条 M2001 指向性保留;与 v0.67 的关系——v0.67 收 checker 层毒化收敛,本版收 parser 层级联,诊断校准二期收口;测试 §73(计数收口回填)。
- **v0.69.0** — **eval 运行时编译执行(显式能力 `with eval`,第 12 个效果门禁面;ADR-005 12/12 裁决 go,2026-11-15)+ #65 serve 退出码惯用法文档化**:裸 builtin `eval(src: str) -> Result[str, str]`(效果 `eval`,M3029 逐层传播;零新增 M 码);内层 = 独立编译单元恒 tree 参考实现,全部 M 检查零降级(诊断 `file='<eval>'`,内层缺 main → Err 含 M3023),编译失败/内层 panic/熔断一律 Err 化(`{"ok":false,"diagnostics":[...]}` `--json` 协议同构载荷,外层存活);eval 实参 = 污点 sink(M3049,v1 无授权净化器——"外部输入永不动态执行"由类型系统机械保证);serve handler 内 eval → M3002、契约内 → M3029;配额全量继承按调用重置(循环内 eval 总预算按调用次数放大,GUIDE 窗口登记);per-call 编译无缓存;内层永不 wasm/cc,`ming build` 显式回退源码模式、`ming cc` 发射期拒绝;嵌套 eval 允许;fuzz 合同不含 eval(专项测试 §72)。#65:行为变更否决、采文档化方案——serve 绑定失败返回 Err,是否致命由调用方决定,main 返回 i64 即进程退出码(GUIDE std.net 节运维惯用法 + examples/serve_demo.ming 示范)。
- **v0.68.0** — **Untrusted[Json] 载体扩面(serve 载荷污点保护;ADR-004 14/14 裁决 go;零新增 M 码)**:serve 签名翻转(`handler: fn(Untrusted[Json]) -> Json`)/投影表 14 方法(get·at→Option[Untrusted[Json]] 递归污、as_str→Option[Untrusted[str]]、as_num·as_bool·is_*·eq 净值、as_arr·as_obj 载荷保污)/stringify 拒绝(M3049)/mark_json 标脏入口(净化器族不扩)/hint 载体感知;顺带修复 pre-existing as_obj 键缺陷(#66,双包装——§71.17 三形态回归);迁移 31 处;wasm/C 零改动。审查通过(1 MAJOR 已修 + §71.18 锁定)。
- **v0.67.0** — **诊断协议校准/AI 修正回路"自信但错误"收口(无新语言面;零新增 M 码)**:三切口——毒化收敛双路径(let 初始化器/match 臂绑定值含未解析名→never 收敛,不吞诊断)、M3012 语境化(插值含未解析名时 hint 中性化,探针栈不串味)、M3015 nearest(levenshtein ≤2 建议,排除内置构造器);REPL let 回显 + 横幅版本读 package.json 单一事实来源;顺带修复基线双崩溃(`let x;` 与 patternBrief)。快照复测三判据全达标(误导 7→1/fix 错误 4→0/级联 3.8→1.4)。
- **v0.66.0** — **观测与反馈纯校准版(src 零语义改动;回归 1035 项不变)**:基线刷新 + AI 修正回路快照(docs/ai-loop-snapshot.md)+ serve v1.1 真实服务观察(no-go 推迟)+ Untrusted[Json] ADR 起草——纯测量/文档版本。
- **v0.65.0** — **wasm 守护收口 slice 3 终章(无新语言面;plan §4.5.2)**:五形态真实经 wasm——**expect(字面量 msg)**(msg 经 strConsts 索引穿越导入边界,变量/插值 msg 仍具名守护)、**Map unwrap**(map_has 导入先判定,缺键 → panic_m4006)、**Err unwrap/expect**(objTable 句柄表示 + res_new/res_unwrap 导入族;Err(str/数值标量) display 逐字 `对 Err(...) 调用 unwrap()`/expect 用载荷 .v 插值;容器/结构体/bool 载荷仍具名守护)、**Vec[str] 下标读**(vecstr_get 宿主界检查,越界 M4003 带后缀;元素写登记不做)、**下标复合赋值**(interp assignTo 双重求值口径;标量 &= |= ^= 顺带);**#59 嵌套直调栈帧兑现**(Route E 调用点帧透传 frame_push/pop——main→f→g 三引擎完整 stderr 逐字含 at g 帧回归;代价 wasm 直调 +18% 信息性);**strict 自造语料 18 程序残留 0**(守护具名清单清零,余项 unwrap_or/is_some/is_none shape-eligible 具名回落等全部 strict 具名);新导入 11 条(69→80 尾部追加零错位);**§69 19 项 check、1035 项全绿**;fuzz 双种子 0 分歧;独立审查通过(遮蔽/求值序两 MAJOR 修复:M1 无标注 Result let ReferenceError、M2 expect 求值序 span 差分)。
- **v0.64.0** — **信任边界与诚实失败收口(质量/安全版;plan §4.5.1;零新增 M 码)**:**#56 AOT artifact 结构校验**(validateArtifact:函数/索引/池/跳转面全验——mainFnIdx 越界/functions=[]/负值/坏 opcode 四损坏形态统一稳定诊断"不是 Ming 字节码产物",raw TypeError 消除;33 opcode 全特性探针 + 21 损坏变体 + 工具 AOT 缓存自愈兼容);**S9 嵌套 serve 编译期拒绝**(handler 体内 serve → M3002,两遍式——serveCallNodes 以 checker 真实解析为单一事实来源,遮蔽误伤审查修复);**S12 sanitize_cli_path 闸门扩展**(+DEL/C1/双向控制符,实测关闭 RTL 显示欺骗,代理对不误拒);**#57 安全回归批兑现**(§68 21 项:M4013 专项**首破 0 次记录**/NUL 返回黄金 byte_len=2/四损坏形态/S11 兜底/S13 慢连接);**#58 mut 写 panic 位置三引擎逐字**(compiler SETINDEX span 对齐;cc 侧残留登记);**M5001 补登记**(diag.js 单一事实来源缺口);M3012 hint 现行 ToStr 口径;REPL 横幅对齐;S10"handler 载荷全部不可信"/S11 响应兜底/S15 strlen 截断语义写入 GUIDE;**§68 21 项、1016 项全绿**;fuzz 双种子 0 分歧;独立审查通过(遮蔽误伤 M1 两遍式修复 + S12 向量补齐)。
- **v0.63.0** — **wasm 剩余守护收口 slice 2(五形态真实经 wasm;计费对齐;无新语言面/零新增 M 码)**:Vec 下标读(线性内存 [len][cap][elems],越界→宿主 panic_m4003)/mut Vec 元素写/数值 Vec `get(i).unwrap()` 的 None 分支(panic_m4006)/VecLit 数值元素(与 v0.23 表示统一)/f64 复合赋值(IEEE ±Inf/NaN 不 panic);ming_alloc_elem 计费对齐元素数;panic 栈单层补齐;审查 1 BLOCKER(iscratch 跨表达式复用→五处语句级 tempSlot)修复。
- **v0.62.0** — **服务端 v1(条件交付兑现;ADR-001 16/16 裁决)**:**`std.net.serve(port, handler) -> Result[i64, str]`**(net 效果;worker-per-connection——accept 线程 node:http + 每请求隔离子 worker 复用 syncWorkerCode 管线,连接只是传输;固定 **127.0.0.1** 回环;并发 **16**/FIFO 队列 **256**/体 **8MB**/超时 **30s** terminate 硬杀;请求/响应 Json 载荷 `{method,path,headers,body}`/`{status,headers,body}`;错误体统一 `Json{code,message}`:413 body_too_large/503 queue_full/500 handler_panic·worker_start_failed·response_too_large·internal_error/504 timeout;**accept 线程三层异常护栏**——uncaughtException + safeWrite 写路径包 try + header 键值白名单,杜绝"死服务 = 悬挂");**handler 效果白名单 8**(sync/unsafe/ffi 编译期拒绝;闭包/本地函数/跨模块引用拒绝 M3002;零新增 M 码 = spawn 先例 M3029/M3002/M3005);**三段式拒绝**:tree/VM 真实执行一致、wasm 永不 eligible(strict 具名)、`ming cc` 发射期拒绝;`ming build` net 程序一律源码模式;`--max-ms` 照常生效(长驻服务须显式调大);**顺带修复 wire 顶层 Json 多包外壳潜伏 bug**(spawn 顶层 Json 载荷曾 `j.v.has is not a function`);**§66 22 项 check、967 项全绿**;fuzz 双种子 0 分歧;独立审查 1 BLOCKER(僵尸服务) + 4 MAJOR 全部修复。
- **v0.61.0** — **污点最小片(窄源 v1,安全能力版;ADR-002)**:`Untrusted[str]` 编译期标签/运行时擦除(载体仅 str,四引擎输出与标注无关);来源 = `env.get -> Option[Untrusted[str]]`、`read_line -> Untrusted[str]`、extern 返回强制(裸 `-> str` 声明处 M3049;fs/net/proc 内容源 v1 不标,泄漏窗口如实登记);**sink 门禁免费**(M3049 统一机制 21 槽位 + struct 字段前置);**操作面白名单 5 方法**(parse_i64/parse_f64/char_len/byte_len/is_empty),其余 M3050;**`debug`/插值/`as` 洗白禁面 M3050**;**`std.unstr` 净化族**(`mark`/`sanitize_path`——拒绝绝对路径含 `C:x` 盘符相对、`..` 段、空段,Ok 规范化相对路径/`sanitize_cli_path`——校验不改写:拒 NUL/C0 控制字符,授权位 = 路径实参位 + CLI 匹配串,2026-11-14 裁决);wasm 资格按载体解包(`wasm.js analyze()` 零改动)、C 后端载体穿透(`mingTyNum`/`annoTarget`);**12 自举工具迁移**(8 工具 12 处 env.get 解包位包净化,良性 env 行为与迁移前逐字一致);顺带修复变体构造器 tvar 绑定缺口(`Some(脏)` 曾逃过禁面);新码 **M3049/M3050** 三处登记;**§65 40 条 check、945 项全绿**;fuzz 40 程序 0 分歧、proof_fuzz 0 误报;独立审查 2 MAJOR(C 后端载体穿透缺失、`C:x` 漏判)+ MINOR 全部修复。
- **v0.60.0** — **资源门禁一致性(质量/安全版,无新语言面;2026-11-13 三方评估后范围)**:**#51** wasm 参数搬运计费分歧(`mingAllocRaw` 计费开关;`wasmParamTop` 调用前保存/finally 复位,panic/trap/回落三路径,线性内存随调用复用)、**#52** 外部输入边界计费(read_file 先 stat 按 size 预记账/read_bytes/read_line/read_to_end/list_dir 条目/proc.exec stdout+stderr/http body;**计费 = 值创建 + 外部输入边界,派生值(deepCopy/json.parse/re.*/wasm 搬运)不重复计费**)、**#53** `--max-ms` 阻塞内建钳制(`remainingMs()` + sleep/join/join_detailed/spawn_all/sync scope/exec/http 等待钳制,预算已尽直接 M4012;**read_line/RegExp 进程内不可抢占边界具名**;checkTimeQuota 边界 `>`→`>=`)、**#47** tree 契约求值重入(`execBlock` 仅函数体块尾检查 ensures,ctx `bodyBlock`;`ensures if a>0 {true} else {true}` 三引擎输出 5)、**#54** `ming test` 旗标传播(--tree/--no-wasm/--max-* 与 run 同默认值,双 runTests 路径透传;--strict-wasm 仅互斥仲裁并提示忽略)+ `ming init` CLI 回归。**§64 共 24 项、905 项全绿**;fuzz 40 程序 0 分歧(wasm 真实执行 20)、proof_fuzz 100 例 0 误报;无新诊断码(复用 M4011/M4012);3 名 fresh code-reviewer 独立审查,阻塞项(基类 runTests 漏透传)修复 + v64.B9 锁定,MINOR 5 项落实,latent N-60.1–4 登记。
- **v0.59.0** — **默认引擎全面性:wasm 覆盖收口 + 本地函数恢复 + 记账统一(无新语言面)**:wasm 修复 **#40 locals 索引偏移、#41 Map 形参槽类型、#42 Vec 多形参组合、#43 str 返回 retTy、#45 值型 if blocktype、#46 块尾 unit if**,并收口 **6 个潜伏 bug**(strConsts 空串 / VECMAP VOID 导入 / alloc 导入索引 / map_get 实参顺序 / 移位 64 边界 / 守护回落口径);**宿主补丁**(`map_get_i64`/`vec_get_i64` 返回 BigInt、`wasmWriteVecNum` 认 float)解锁 `Map[str,i64]` 与 `Vec[f64]` 形参;strict 120 语料 **fallback=0**,剩余守护(VecLit/下标/mut/Option)显式回落具名。**本地函数恢复 #44**(M3047 移除):块级条目 + 递归/互递归 + 契约同模块函数口径(M4015)+ 作值 HOF + AOT 产物;三条限制(不捕获外层局部/块级可见/泛型与 cc 不支持)如实写入 GUIDE。**记账统一**:wasm `str_cat` 与 `std.str.join`(#49)按结果长度计费(嵌套 11+15;BMP 口径差异与 `--max-alloc` 内存风险如实登记),插值与 tree/VM 一致不计费。**P3 invariant bench**:`tests/bench.mjs` 新项"契约 invariant 循环"(300,000 次 mut-self 退出 vs 无 invariant 对照)——VM 0.19–0.28µs/次、tree 0.20–0.28µs/次(占循环墙钟 20–27%,高于 5% free 阈值,如实报告),基线含 `invariant.vmUs/treeUs`。**独立审查修复**:P1(`<<` 结果溢出 wasm/C 四引擎 M4002、M4007 消息+位置三引擎逐字、VecLit/MapLit 计费、u64 字面量编码回归)、P2(B1 兄弟 ensures/B2 lambda 引用本地 fn/B3 遮蔽语义定案/B4 导入遮蔽 M3015 + M3009/M3048)、P3(invariant 结论按 5% 判据如实、bench 中位口径)。**§63 共 56 项、881 项全绿**;fuzz 三种子 0 分歧、proof_fuzz 0 误报。
- **v0.58.0** — **AI 协作体验与文本工程(开发者体验版)**:**LSP 三新查询**(补全:标识符/字段方法/模块成员/枚举变体/关键字,保守策略——类型推不出 → 空列表、语法不可修复 → null、注释与字符串内不补全,打字中间态占位修复;跳转定义:模块项/局部绑定/跨文件 use,std 与内置保守 null;文档符号:fn/struct/enum/trait/const + impl 层级;**非 ASCII 消息体按 Content-Length 字节分帧**,坏 JSON 体/空体帧存活不杀会话,块注释内不补全——审查修复回归锁定);**`std.str.join`**(`use std.str;` 纯函数,单次 O(n) 拼接,Builder 方案的最小替代如实记录;`use std.str` 下内建/模块/别名/模块级遮蔽四形态名字解析三引擎逐字 + 遮蔽守卫;**API 不对称与 #49 分配记账差异如实登记**:Vec 方法 join 计费、std join 不计费);**`ming doc --json` 稳定 schema**(六种 kind 含 trait/impl,impl 方法签名含 `with` 效果与 requires/ensures)+ **`--index`** 多文件聚合(默认文本输出逐字不变);**Release 打包**(release.yml:tags `v*` + workflow_dispatch,官方 action,零 npm 依赖校验,artifact `ming-<tag>`,维护者手动创建 Release + docs/release.md);审查修复:坏 JSON 存活/块注释补全/第三式中间态/遮蔽守卫/impl 方法签名契约;§62 共 34 项、**825 项全绿**
- **v0.57.0** — **循环/守卫敏感边界证明(QF_LIA 第四片)+ tools AOT 缓存 + 覆盖率/bench 观测**:范围 for(`for i in lo..hi`)体内 `buf[i]` 义务两向证明——循环变量绑定确定性符号 `i$<n>`,半开区间假设 `lo <= i$<n> < hi` 并入义务假设集(`0 <= i` 由 lo 推出;`buf[i+k]` 位移同口径;空洞区间按假言成立);脏循环(体内重赋值循环变量/改写外层变量/藏分支)、嵌套 for、`while`/`loop`、区间不可线性化一律**保守放弃**;break/continue 不破坏不变式;反例枚举含循环符号(`i$0 = -1`);义务记录 additive `scope: body|loop`;M3045/W3105 码与消息不变,**proven 不消除运行时 M4003**;proof_fuzz 新增 `--mode loops`(200 例 0 误报:可证 100/静默 50/违反 50,反例独立求值器三重验证);**ming tools 工具 AOT 缓存**(12 工具全缓存零回退;键 = VERSION + Node 主版本 + 编译器源指纹 + 工具 basename + 源文本,原子写;span/declSpans 回填 panic 首行/摘录/栈帧逐字对齐;`--json`/`--tree`/strict-wasm 旁路不缓存;损坏自愈;`MING_TOOLS_DEBUG=1` 观测;bin 惰性导入 + enableCompileCache;**热缓存净 ~25–30ms/次——目标 <20ms 未完全达标如实注明**,对无缓存净改进 12–19ms/次);**观测基线**(tests/coverage.mjs 零依赖覆盖率:首个基线 93.0% 行/86.1% 函数 + docs/coverage-baseline.md;bench 基线 tests/bench.baseline.json + Δ基线列 + cc/vm 比值回退 >20% WARN 仍 exit 0 + `--write-baseline`);§61 共 27 项、**791 项全绿**;prover.js 求解器与 codegen 零改动
- **v0.56.0** — **引擎一致性与缺陷清零(质量版,无新语言面)**:tree 作用域模型统一(#23 for-in 遮蔽泄漏 / #28 块作用域泄漏:execBlock 子环境 + for-in/while-let 每迭代内层绑定,tree/VM 逐字一致;tree bench +5–32%,循环项最大——语义修复代价);**VM 捕获闭包 + HOF**(#24 `callClosure` 漏传 `captures` 一行修复);**契约尾部裸标识歧义**(#33 专用解析模式 + struct literal 前瞻);**fmt 契约保真**(#36 P1 数据丢失:requires/ensures/invariant 不再被格式化丢弃,幂等,既有文件零改写;else 插值消息经 `msgRaw` 逐字保留,#39 已修);**wasm 四个严格模式语义修复**(W1 一元负号栈序 / W2 循环内 if 的 break/continue br 深度 / F1 for 体内 continue 跳过自增 / F2 `inferNumType` 重复 case;均 `--strict-wasm` 存活);**fuzz 真实 wasm 腿**(#25 eligible helper + `[wasm] fn OK` 断言,wasm 真实执行计数 20/16/18);**buildKey 编译器源指纹**(#26 `compilerSourceHash` 含 src+bin;敏感性回归覆盖改 `bin/ming.js` → 键变 → 恢复;additive `compiler_hash`);**v0.56 独立审查修复**:契约作用域(B3:body 遮蔽/`result` 绑定/嵌套块)、u64 一元负号 M3008、u64 减法四引擎 M4002、fmt 契约破坏三修(lambda callee 括号/内联块失败不落盘/else 插值消息/空结构体与转义)、#31 按模块身份(abs)去重、**M3047 本地函数显式拒绝**(VM 不再 TypeError);**复审阻塞回归 C1/C2**(ensures 自身作用域基线:match 臂变量/if 块 let 可解析、臂变量词法遮蔽形参;闭包/本地函数 return 不再编译外层 ensures);工具链 #22/#29/#30/#31/#32/#34;§60 共 70 项、**764 项全绿**
- **v0.55.0** — **跨函数契约摘要(QF_LIA 第三片)**:摘要引擎(`src/prover.js` `computeSummaries`:Tarjan SCC 环检测 + 被调方优先拓扑序 + 硬门控——requires 不完整或函数在环上则 ensures 不采用);**调用点线性前置证明**(实参线性形式代入被调 requires,可证违反 → M3041 + 小值反例;反例按调用方 requires 上下文枚举;字面量路径逐字不变);**调用后置条件假设**(被调 requires 完整且当前路径可证才采用其已证 ensures,`result` 绑定每次调用独有 `res$N` 符号;未证明前置条件绝不假设);**M3042 假设集扩展**(本函数 requires + 已验证调用后置,可证假 → M3042 + 反例须满足假设集;不可判定静默,运行时 M4015 保留);`--proof-report` 新增契约摘要(文本 `requires=<完整|不完整|无> ensures=<已证|未证|无> 调用点=<N 可证, M 违反>` + additive `proofs.summaries`(含 `requires_present/ensures_present`);无旗标输出与 v0.54.0 逐字一致);**无新诊断码、codegen 零改动**;`proof_fuzz --mode summaries --count 300` 0 误报/0 假反例;**v0.55.0 独立审查修复 B1–B4/M5–M7/N10**(直线体共享判定阻断分支穿透、短路右侧不作无条件调用点、反例调用方上下文、复合赋值线性转移、摘要 JSON present 字段、下界 requires 反例形态、注入 op 校验)
- **v0.54.0** — **`with unsafe` 最小实现(C5):受控不安全**。效果名 `unsafe` + 双门禁(签名 `with unsafe` → M3029 逐层传播;指针读写/`std.mem`/Ptr 实参/含 Ptr 的容器载荷必须在 `unsafe { ... }` 块内 → M3046);**Ptr[mut u8]/Ptr[u8]**(元素仅 u8、mut 精确匹配、无隐式转换;load/store/offset/is_null 四方法;索引/算术/==/插值/打印/debug/JSON/Map 键/as 全部静态拒绝);**std.mem.alloc/free**(malloc 失败 **M4011** 不伪装 null);**C5 后端**(Ptr → `unsigned char*`/`const unsigned char*`、alloc/free → malloc/free、extern 槽接受/返回 Ptr、非 unsafe 程序 C 输出逐字不变);tree/VM 在 std.mem/Ptr 面以 **M4016** panic(消息"unsafe 指针操作仅在 C 原生后端可用",exit 101;wasm 回落 VM 同码);`ming build` 遇 `with unsafe` 显式回退源码模式;Ptr 值语义例外(拷贝地址本身,别名可见)与悬垂/越界 UB 不捕获(GUIDE §14.1 诚实声明);§58 共 20 项(含独立审查 B1–B5 回归:unsafe 控制流、C 作用域、载荷逃逸、闭包效果、`use std.x` 短名)
- **v0.53.0** — **可信构建与跨平台验证基线**:GitHub Actions CI 矩阵(Linux/macOS/Windows × Node 18/20/22 九组合 + C 腿 ubuntu/macos + nightly 三种子深模糊;只用官方 action,零 npm 依赖);**strict-wasm 三态**(`--strict-wasm` / `MING_WASM_STRICT=1`;`run --json` additive `wasm_status: none|ok|fallback`;fallback → exit 2 并点名原因,与 `--tree`/`--no-wasm` 互斥);**构建键修复**(`collectProjectSources` 项目相对路径 + 内容 + Node 主版本;`build --json` 带 `build_key/dist_hash/cache_hit/source_count/interface_hashes`;承诺同 OS + 同 Node 主版本可复现 dist_hash);**env -i launcher 验收**(最小环境/异地 dist/参数与 panic 首行逐字一致);**C 后端 `str` for-in 按 UTF-8 码点迭代**(ASCII/CJK/emoji:tree / VM / VM-only / cc 一致;该形态 wasm 回落);**修复尾表达式函数的 wasm 模块校验回落**(strict 暴露:函数级补零多压栈导致整模块无效);**独立审查修复**(check strict fallback 保留 diagnostics/proofs 且 ok:false、C 后端 for-in 遮蔽作用域、wasm `/` 守卫 opcode、`--no-wasm` 不报 wasm_status、回落点名函数、`build --json` stdout 纯 JSON、CI 示例 fib strict 步)
- **v0.52.0** — **QF_LIA 第二片:越界包含静态验证(只证明,不改 codegen)**:prover.js 抽出(线性形式代数 + 差分约束 Bellman-Ford 负环求解);requires 线性边界下对每个 `buf[i]` 义务两向证明 `0 <= i && i < len$buf`——可证违反 → **M3045**(含小值反例),未证明默认静默(`--warn-unproven-index` 下 W3105);`--proof-report` 逐函数证明统计(文本/additive proofs JSON);循环/别名/非线性/mut Vec/无 requires 一律静默;**proven 不消除运行时 M4003**;tests/proof_fuzz.mjs(0 误报 + 反例独立求值器验证)
- **v0.51.6** — **自举工具优化 + 两个语言/工具链 P0**:9 个工具错误走 stderr、失败退出 1;wc 多文件、json_query 点路径、diaghot 目录展开+`--top`、batch_rename 幂等、tree 深度、`ming tools --` 透传;修复 VM 复合赋值窥孔(`x += N`(N≠1)误融 ±1,自举工具暴露)与 fmt 两处缺陷(if 表达式崩溃、else-if 悬挂非幂等),12 个工具全部 fmt 规范
- **v0.51.5** — **CLI 边界**:项目模式 `--` 参数透传、`-o` 短旗标、值旗标缺值/非整数硬报错——代码审查 16 项全部修复
- **v0.51.4** — **检查器小缺陷**:访问器返回值语义副本、while let 恢复、元组穷尽性、泛型 arity 的 ReferenceError、Map 键类型 M3044
- **v0.51.3** — **C 后端 UB 修复**:f64 大整数打印(%.1f)、符号扩展窄截断(ming_sext)、空模式 replace/pad 码点语义、trim 移除 ZWSP
- **v0.51.2** — **构建可信性**:AOT 产物纯 wire 化(无 AST/绝对路径泄漏)+ 源码回退复制全部模块 + 缓存内容哈希校验 + 接口哈希修正 + 非产物 dist 守卫
- **v0.51.1** — **契约纯性 + ensures 全路径**:M3043 禁止契约内 mut 方法;`?` 早退/嵌套 return 双引擎都执行 ensures;`--json` 增加 engine/wasm 字段
- **v0.51** — **效果门禁闭合**:函数类型携带 effects,`let g = noisy; g()` / 传参 / lambda 不再绕过 M3029(M3002 显示 `with io`)
- **v0.50.1** — **wasm 比较操作码修复(P0)**:i64/f64 的 `<=`/`>=` 静默算错与 f64 模块整体回落修复;`--no-wasm` 恢复真 VM 路由——代码审查触发
- **v0.50** — **自举工具统一入口 `ming tools`**:patch/edit/diff/diag/wc/tree/... 缩短为一条命令(进程内路由,工具本体仍是 Ming);`--list` 命令表——把自举工具从"验证用"变成日用
- **v0.49.1** — **GCM 最小帧修复**(28B 而非 44B:短/空明文往返恢复;27B/12B 截断拒绝)+ nonce 唯一性回归 + nonce 管理指引——社区反馈(diviner)触发的边界测试
- **v0.49** — **ABI 哈希构建缓存**:`ming build` 内容寻址缓存(键未变且 dist 完整 → 跳过检查+编译)+ 每模块**接口哈希**报告(改实现不改接口 → 哈希稳定,ABI 防火墙可观测)+ `--clean-cache`——CI 与 AI 自愈循环提速(plan.md §4b 兑现)
- **v0.48** — **QF_LIA 证明子集第一片:M3042 ensures 直线体静态验证**(可证假 → 编译期反例;不可判定静默,运行时 M4015 保留)——决策依据 bench 实测(plan.md §4.1)
- **v0.47** — **契约阶段 2 完成:mut 方法退出时的 invariant 重查**(树/VM 一致)——invariant 在每个可观测状态变更点都被检查(构造/外部写/方法退出)
- **v0.46** — **契约阶段 2 第一步**:M3040 invariant 字段封装 + M3041 调用点静态契约校验(字面量实参编译期反例)+ 修复 invariant struct + impl 的检查器崩溃;AGENTS.md 协作指南 + 12 个自举工具
- **v0.45.1** — **tools 检视(工具全实测 + edit 新工具)+ 修复 v0.45.0 交付缺陷**
- **v0.45** — **契约系统阶段 1**(requires/ensures 运行时检查,VM+树引擎一致,M4015;invariant 语法支持)
- **v0.44.1** — **AI 协作指南 AGENTS.md + 实施计划 + 参考语言跟踪**
- **v0.44** — **AI 协作护栏**(W3104 测试字面量过拟合检查 + `--json` 结构化修复处方 fix + tools/diaghot.ming 诊断热力图)+ **mask 效果屏蔽设计定稿**(design.md §6.11)——受 Jenny/Blood 调研启发;连带修复 unify 缺 json 分支、VM match-return 栈残留两项真实 bug
- **v0.43** — **ffi 字符串桥(str ↔ C 串)+ Result[i64,str] 进 C 面 + ffi 效果函数参与 C 编译**(资格基线修正:opt/res 形参入形状面;prelude 构造器不再误降级不动点)+ `with unsafe` 受限指针块设计定稿(design.md §6.10)
*（本版同时并入另一窗口成果:真 AOT 字节码产物——ming build 默认纯字节码 dist,无明文源;--with-source 附源码;spawn/trait 自动回退源码模式。**源码回退面如实登记**:含 `test` 块的程序也回退源码模式(dist 含明文源),AOT test 块支持待评估——plan §5.1 N-66）*

</details>

---

<a id="community"></a>

## 社区与许可

- **Issue / Pull Request**：[GitHub Issues](https://github.com/coolinger2019-wq/aicode/issues) · [Pull Requests](https://github.com/coolinger2019-wq/aicode/pulls)。
- **协作指南**：[AGENTS.md](AGENTS.md)（仓库硬规则、命令、提交规范与陷阱）· [skills/ming/SKILL.md](skills/ming/SKILL.md)（Agent 工作流 SOP）· [CONTRIBUTING.md](CONTRIBUTING.md)（贡献指南）。
- **安全披露 / 变更记录**：[SECURITY.md](SECURITY.md)（私密披露渠道与支持版本）· [CHANGELOG.md](CHANGELOG.md)（版本变更摘要）。
- **许可证**：本项目及仓库内所有自主研发的软件、文档、示例与工具（包括 Ming）采用 **MIT + NO CLAUDE License（MITNC-1.0）**：对 Anthropic, PBC 及其关联方，以及为 Anthropic 及其关联方运营或按其指示运行的 Claude 等系统以外的任何人与实体按 MIT 条款授权；对上述排除方不授予任何权利（详见许可证 Section 2）。完整条款见 [LICENSE](LICENSE)；SPDX 标识：`LicenseRef-MITNC-1.0`。第三方依赖或第三方素材如有单独许可证，从其规定。
- **设计原则**：明确优于简洁 · 安全是默认，不是选项 · 副作用可见 · 确定性 · 为验证循环优化 · 没有第二种写法。
