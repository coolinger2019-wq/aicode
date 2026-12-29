# Ming(明)编程语言 · 人话版

> 一句话:**Ming 想让你(和 AI 助手)写出来的代码,"是什么意思"就"只能是什么意思"——机器能检查,人也能看懂,不容易悄悄出错。**

**换语言:** [普通中文版](README.md) · [English](README.en.md) · **中文 · 人话版**

---

## 这是什么

Ming 是一门新的编程语言,专门为"AI 写代码 + 人来把关"这件事设计。

现在的 AI 写代码很快,但有一类错误特别多:类型悄悄转来转去、null 到处漏、数字溢出不出声、改了 A 结果 B 也变了……这些坑,人类语言背了几十年的包袱。Ming 的做法是:**把这些坑在语言层面直接挖掉**,而不是靠程序员自觉。

## 它把哪些坑挖掉了

- **不做偷偷的类型转换。** 是 `i32` 就是 `i32`,想变就得明说。
- **没有 null。** "可能没有值"必须写成 `Option[T]`,漏处理编译器会拦。
- **数字溢出、除以零、数组越界、Map 里没有这个键——全部当场报错**,带文件名、行号、列号和错误码,不会算出一个错的结果继续跑。
- **碰硬盘、碰网络,必须在函数签名里写清楚**(比如 `with io, fs`)。没写明就编译不过——"偷偷读文件"这种代码在 Ming 里写不出来。
- **赋值和传参都是拷贝。** 改一个变量不会连带改掉另一个,不会出现"我明明没动它"的怪事。
- **同样的代码,永远同样的结果。** 遍历顺序固定、求值顺序固定,测试可以放心复现。
- **AI 友好。** 所有工具都能输出 `--json`,报错带固定的错误码和修改建议,AI 可以"生成 → 检查 → 修改"自动循环。

## 看个例子

```ming
fn main() with io {
    let name = "世界";
    let mut total = 0;
    for i in 1..11 {
        total += i;
    }
    print("你好, \{name}! 1..11 的和是 \{total}");
}
```

跑起来:

```bash
$ node bin/ming.js run examples/hello.ming
你好, 世界! 1..11 的和是 55
```

让机器检查它:

```bash
$ node bin/ming.js check examples/hello.ming --json
{ "ok": true, "diagnostics": [] }
```

## 怎么试一试

只需要 Node.js 18 或更新版本,不用装任何第三方包:

```bash
node bin/ming.js run   examples/fizzbuzz.ming   # 运行
node bin/ming.js check 你的文件.ming --json      # 检查(给 AI 看的 JSON 版)
node bin/ming.js fmt   你的文件.ming --write     # 自动排版成唯一风格
node bin/ming.js cc    你的文件.ming             # 编译成原生程序(需要 gcc/clang)
```

## 现在的进度(实话实说)

Ming 已经 **1.0 正式发布**(2026-11-23),语义和工具会继续变,但"说过的话"都有测试撑着,1.0 之后的兼容承诺见 `docs/stability-contract.md`:

| 项目 | 现状 |
|------|------|
| 当前版本 | **v1.27.4**(2026-12-29) |
| 自动测试 | **2938 项全部通过** |
| 多引擎一致性 | 同一个程序会在好几套引擎上跑(解释器 / 字节码虚拟机 / WASM / C 原生),输出必须一字不差——每版都用差分模糊测试(随机生成程序对跑)验证 |
| 覆盖率 | **91.8% 行 / 91.1% 函数**(31 文件当前基线) |
| 自举工具 | 20 个工具是**用 Ming 自己写的**(写文件补丁、目录树、JSON 查询、证书校验、目录指纹、版本号管理……),工具即语言验证 |

## 最近做成了什么(挑重点)

- **v1.27.4**：① 性能/内存/体积——网页版产物按实际用到的功能裁剪（更小，仍守 30KB/40KB 体积线）；`ming perf` 从 6 项扩到 16 项（含 MCP 热态检查、Web/AOT/native 体积等，新指标只观察不卡门禁）；词法/诊断/类型检查少做无用分配；wasm 修好字符串比较、`str(x)`、区间 for、空 `Vec[str]`+len/is_empty 与 `str(...)` 资格；② AI 协作更快——LSP 解析/诊断/查询做缓存（改文件/外部模块变化会正确失效，`lsp_flow` 15→29）；MCP 静态工具（check/api/explain/effects）走常驻 worker，热态检查约 2ms（原来每次 ~148ms 进程启动），并逐旗标白名单/超时重启/崩溃回退；③ C 原生子集更强——`Vec[str]` 支持 get/pop/Option[str]/for-in/下标赋值/函数签名/值语义；字符串方法支持 `split`/`chars`/`parse_i64`/ASCII `to_upper/to_lower` 与 `for-in <call>`，词频 bench #4 可用 cc/native 跑（cc ~41ms）；Web 渲染期导入规划抽纯函数并补 tree-shake/valtype 直接测试（web_test 121→140）；④ Phase B 实验原型——新增原生 `mingrt` 运行时 + Ming 子集字节码工件编译器（默认关闭、不并入主套件/CI；gcc/clang 为基准，FTLC 0.5.0 可选实验双编译对照；独立测试 260/206+1 skip；仅实验，不支持完整语言/无沙箱/无配额，M2/M3 未开始）；⑤ 回归 2938 项/§1–§166，零新增诊断码、零第三方依赖。
- **v1.27.3**：① 工程和测试更稳了——CI 跑 Node 18/20/22/24、类型检查、随机种子夜间模糊测试、覆盖率棘轮门禁（31 个源文件 91.5% 行 / 93.3% 函数）和性能趋势；庞大的测试套件拆成 165 个小节分 8 组并行跑（检查项一个不少）；新增性质测试（格式化幂等、诊断保留、解析往返、运行确定性）；② 安全加固——文件授权路径会先规范化（`../`、`\`/`/`、大小写混用绕不过去，C 侧也防 NUL 截断），C 侧网络授权门对齐（带 `user:pass@` 一律拒绝、host/scheme 不分大小写），`exec(allow = [...])` 支持精确参数模板，非参数化效果明确写成"无界能力"；MCP 多了 `--timeout`、`--root`（只是路径围栏，不是系统沙箱）、`--no-exec`；③ 语言和引擎——`Map[K,bool]` 可以 `.add(k)`/`.remove(k)`；wasm 的 `std.math` 补上 `min/max/pi/e`；C 后端支持局部 `Vec[str]` 的构造/push/join 和 `str(x)`（P4-A1a 未发布补齐 get/pop、`Option[str]`、for-in、下标赋值、函数签名与值语义，§166 16→22；P4-A1b 未发布补齐 split/chars/parse_i64/to_upper/to_lower(ASCII 字面量)与 for-in 调用表达式，bench #4 词频通路，§166 22→28；contains/reverse/parse_f64 等其余方法仍明确报不支持）；标准库元数据改成单一来源、不再拷贝多份；支持矩阵扩到 26 种写法 × 5 个后端 = 130 格；④ 产品化——离线静态 playground 生成器（P4-A2 未发布补齐 Web 运行时 tree-shake fallback/未知导入/valtype 直接测试，web_test 121→140；perf_trend 已自动观察 Web/AOT 体积四项指标）、可复现的参考评测报告（只是参考语料自检，**不是外部模型评测**）、发布包补齐文档并带校验和、VS Code 扩展脚手架（只过了离线协议桥和模拟宿主，**没在真实 VS Code 里验证、没打包、没上架**）；⑤ 设计裁决落盘——循环不变量 ADR-037 决定先用外部 sidecar（**M1 还没开始写**），符号链接 ADR-038 保持只看路径字面的授权方式（**lstat 对齐 P2-3a2a 还没做**）；已知缺陷台账 18 项；⑥ 修复真实 CI 暴露的问题（macOS 管道输出被截断、路径 realpath、覆盖率基线、浏览器冒烟超时/重试）。
- **v1.27.2**：① Map 的整数键不再被显示成 `1.0` 这种浮点样子——`keys`/`values`/`items`/`debugStr`/`for-in` 都按整数显示，还保留小整数位宽和符号（`Map[u8,str]` 的键涨过头照样报溢出）；`Map[f64,*]` 的整数值键仍是浮点；大整数键精确保留；打包/跨任务也带着键类型标签；② 模块 `const`（含字符串拼接）的分配计入 `--max-alloc` / `--mem-report`，和 tree 引擎口径对齐，不再有"同一个程序换引擎结果不一样"；③ 新增一份机器可读的"已知缺陷台账"(`docs/known-defects.json`)+校验器，顺手把 #58/#93/#94 三条过期"未修"记录订正为已修；④ 文档门禁：支持矩阵刷新、历史快照标注、开源治理文件（安全披露/贡献指南/变更记录）与包元数据；`docs_check` 从 26 项增到 30 项断言。
- **v1.27.1**：`ming build --target native` 可以把 C 后端静态子集直接编译成本机可执行文件（默认 `dist/native/<名字>.exe`；空 `Vec[i64]` 字面量也能进 C 后端了，动态 push 循环可 AOT；不支持的程序会明确报错，不会偷偷降级——不是全语言 JIT）；`ming check --contract-coverage` —— 告诉你哪些函数写了契约（`requires`/`ensures`，覆盖率只是"写了没有"，不等于契约正确或被证明）；`scripts/verify-proof.mjs` —— 一条命令跑外部证书/SMT 复核（`cert_check` + Z3 可选 + Python 独立验证器）；4–6 项的评估（验证深度/性能路线/线性资源）见 [docs/rattle-followup-eval.md](docs/rattle-followup-eval.md)。

- **v1.27.0 三件新东西**:① 说清 Ming 到底"敢保证什么、不保证什么"的[威胁模型](docs/threat-model.md)(不是形式化证明);② 让 AI 助手按 Ming 工作流干活的 [Agent Skill](skills/ming/SKILL.md);③ `ming check --verdict` 裁决报告——一次检查说清楚**检查了什么、证了什么、没证什么、信任了什么**(`--verdict-out` 可写文件)。

> **安全修复（N-1，2026-12-19 后续提交）**：`net(host = "...")`/scheme 授权现在会在重定向的**每一跳**重新检查目标 host 与 scheme（直连手动跟随 ≤20 跳，代理 ≤6 跳）；跨 origin 跳转剥离 Authorization/Cookie/Proxy-Authorization；URL 里出现 userinfo（`user:pass@host`）一律拒绝。v1.27.1 起包含本修复（v1.27.0 仍含旧缺口）。回环回归见 `tests/run.mjs` §150（43 条）；详情见 [docs/threat-model.md](docs/threat-model.md) §4.5 与 [plan.md](plan.md) §29。

- **窄类型归一(v0.85–v0.89)**:小整数(比如 `i8`、`u16`)在注解、容器、闭包、枚举里再也不会"悄悄绕回去",越界一律报 M4002。
- **流式读文件(v0.86)**:`read_bytes_range` 可以只读文件的一段,8MB 一块,机器人同学提的"深度帧太大"场景有了起点。
- **只读切片(v0.87)**:`Slice[u8]` 零拷贝查看一段字节,不能越界逃逸(M3051)。
- **防注入标注(v0.61–v0.82)**:来自命令行、环境变量、文件、网络的内容会被标成"不可信"(`Untrusted`),拿去当路径、拼命令、进 eval 会被类型系统拦下,必须显式净化。
- **内联汇编(v0.74)**:要贴机器指令可以,但必须显式声明 `with asm`,而且只有 C 原生后端真正执行,其他引擎明确报错不假装。

## 接下来打算做什么

1.0 发布后的主线是**可复核性基础设施**,已经交付的:证明义务导出成 SMT-LIB(第三方求解器可直接吃)、自产线性证书(负环即 Farkas 证书,数十行第三方代码可复核)、出处清单(记录每个结论怎么来的)、TS 契约桥(从 TypeScript 注释生成签名桩并核对)、Z3 外部验证进了 CI。

接下来都**带门槛、不预支**:

- **外部真实消费者**:消费指南和独立验证器都已就位,等有第三方真的用起来,再决定下一步投入。
- **重开验证器独立实现(Alethe)**:等证明工件格式在 CI 稳定几轮后再评。
- **契约桥深化**(非字面量实参的满足性证明)与**零星语言出口**(如 treehash 想要的内容级 sha256):等真实用例/维护者裁决,不提前做。

完整的计划和"为什么先做这个",都写在 [docs/plan.md](docs/plan.md) 里。

## 想深入看

- 想学语法 → [GUIDE.md](GUIDE.md)(最全,带修订记录)
- 想看设计哲学 → [docs/design.md](docs/design.md)
- 想查错误码 → [docs/diagnostics.md](docs/diagnostics.md)
- 想看例子 → [examples/](examples/)
- 想知道"做到哪了、还差什么" → [docs/plan.md](docs/plan.md)、[docs/capabilities.md](docs/capabilities.md)
- 想知道 Ming 到底"敢保证什么、不保证什么" → [docs/threat-model.md](docs/threat-model.md)
- 想看循环 invariant 注解和外部 SMT/Why3 旁路的设计与维护者裁决 → [docs/adr-037-loop-invariants.md](docs/adr-037-loop-invariants.md)（M0 已裁决：方向批准、语法暂缓 sidecar-first、实现未开始；零代码）
- 想看文件授权为什么只做词法匹配、符号链接怎么处理 → [docs/adr-038-fs-symlink-policy.md](docs/adr-038-fs-symlink-policy.md)（2026-12-28 已裁决：保持词法授权+文档化残余；P2-3a2a lstat parity 待做；实现未开始）
- 想看"怎么支持大语言模型研究"的设计稿 → [docs/llm-research.md](docs/llm-research.md)（设计稿/提案，未实现：不把 Ming 做成训练框架；主张做评测/沙箱/可验证奖励）
- 想看"LLM 评测/奖励协议"（实验性 v1） → [docs/eval-protocol.md](docs/eval-protocol.md)：`scripts/eval.mjs` 沙箱/奖励入口 + manifest + 对比、`scripts/llm-cassette.mjs` 录制/回放、`tests/eval-corpus/` 语料（不是操作系统级沙箱，不内置模型适配器/分词器）
- 让 AI 助手按 Ming 工作流干活 → [skills/ming/SKILL.md](skills/ming/SKILL.md)
- 想看怎么打包、npm 发没发、怎么交叉编译 → [docs/release.md](docs/release.md)（npm 未发布，仅本地 dry-run）、[docs/cross-compile.md](docs/cross-compile.md)（7 个 C 交叉目标；SEA 仅宿主平台；仓库无预编译二进制）
- 想看完整版本历史 → [README.md 版本历史](README.md#版本历史)

## 设计上坚持的六句话

1. 明确比简洁重要——写出来的就是全部含义。
2. 安全是默认,不是选项——危险操作要么被检查,要么当场报错,绝不悄悄发生。
3. 副作用必须看得见——没标 `io` 的函数不可能打印,编译器保证。
4. 确定性——同样的代码永远同样的行为。
5. 为"生成 → 检查 → 修正"的循环优化——这正是 AI 写代码的方式。
6. 一种写法——`ming fmt` 就是唯一风格。

## 协议

这个仓库里我们自己写的软件、文档、示例和工具（包括 Ming 本身）都用 **MIT + NO CLAUDE（MITNC-1.0）**：对 Anthropic 和 Claude 以外的所有人按 MIT 授权；Anthropic 及其关联方、Claude 等排除方不获授权。完整条款看 [LICENSE](LICENSE)，SPDX 标识 `LicenseRef-MITNC-1.0`。第三方依赖或素材如有单独许可证，从其规定。
