# ADR-039: 原生 `mingrt` 运行时 + Ming 子集工件编译器（Phase B M1 实验原型）

> **状态**：**实验原型 / 提案（2026-12-29）· opt-in、默认关闭 · 仅 `runtime/mingrt/` 实验轨与独立测试 `tests/native_runtime_test.mjs`** —— M1 原型已实现并本地双编译器（gcc canonical + FTLC 0.5.0 实验）验证；**零 `src/`/`bin/`/既有 `tests/` 改动、零版本/诊断码/语言语义变更、未进入 2926 套件、未 push/tag**。任何「默认启用 / 替代 tree/VM/wasm/C / 发布原生分发资产 / 全面 parity」都须另经维护者裁决与独立计划。
> **决策日期**：2026-12-29 · **基线**：`main` @ `4d2571f`（v1.27.3；回归套件 **2926 项**/§1..§166，165 节；`known-defects` 18；`docs_check` 30/30；`AGENTS.md` 160 行；`docs/quickref.md` 400 行）。
> **授权来源**：[`docs/plan-perf-native.md`](plan-perf-native.md) §B0–§B4 与 §B0.1（FTLC 实验轨）；维护者 2026-12-29「既然是尝试，我们就做新的，做强的」。
> **相关先例**：[`docs/adr-037-loop-invariants.md`](adr-037-loop-invariants.md)、[`docs/adr-038-fs-symlink-policy.md`](adr-038-fs-symlink-policy.md)（提案/裁决文档风格）；[`docs/threat-model.md`](threat-model.md)（承诺面/可信基——本原型尚未写入，启用前必须补）。

---

## 决策摘要（先看）

| # | 决定 | 说明 |
|---|---|---|
| D1 | **定位 = 部署/执行运行时，不是新编译器/检查器** | 源码解析、类型检查、诊断仍在 Node 工具链（`src/parser.js` + `src/checker.js` 只读复用，保证语法/类型口径不漂移）；`mingrt` 只加载并执行版本化原生工件。**不替代 tree / VM / wasm / C 四引擎合同**；默认关闭、opt-in、实验性。 |
| D2 | **M1 子集小而严（fail-closed）** | `main with io` + 纯函数；值类型仅 `i64`/`bool`/`str`/`unit`；`let/mut`、`if/else`、`while`、range-`for`（含 `break`/`continue`）、检查溢出的 i64 算术/比较/逻辑、函数调用/递归、`print`、`str()`、字符串 `+` 拼接/插值、`== != < <= > >=`（str 按 UTF-16 码元与 JS/Ming 一致）。子集外（async/host/net/serve/fs/exec/ffi/unsafe/asm/eval/sync/闭包/HOF/Json/struct/enum/Option/Result/契约/Vec/Map/方法/泛型/trait/match/test/use/const/浮点/其他整数宽度…）在**编译期**与**加载期**双向具名拒绝；绝不静默回退 JS 引擎。 |
| D3 | **独立版本化工件 `ming-native-artifact/1`** | 小端二进制：52 字节头（magic `MNGA`/版本/标志/FNV-1a 校验和/总长/四段 offset+len）+ 源路径段 + 字符串表 + 函数表 + 20 字节定长指令；加载器严格校验 magic/版本/标志/长度/校验和/段边界/函数分区/操作码/操作数（含未知操作码/越界具名拒绝）。**不改也不复用现有 `ming build` AOT 字节码产物**。 |
| D4 | **M1 parity 合同（实测部分）** | 支持子集内 stdout/退出码逐字节一致；panic 仅承诺**首行** `<file>:<line>:<col>: error <code>[<name>]: <message>` + exit 101 与 tree/VM（可达面）一致：M4002（`+ - *` 溢出、除法溢出、取负溢出）、M4004（除/模零）、M4005（>250 层递归，调用点 span）。**不承诺**完整 panic 渲染（源码摘录/调用栈）、编译期警告（W3xxx）或 `--json` 协议。 |
| D5 | **C + libc 零第三方依赖；FTLC 为可选实验构建编译器** | `runtime/mingrt/mingrt.c` 仅标准 C 头文件；gcc/clang 是 canonical 参考编译器；FTLC 仅作为外部手动安装的可选构建编译器（`MING_FTLC`/PATH 探测，**不 vendor、不自动下载、不依赖其 stdlib/数学/rand 语义**），所有构建产物必须与 gcc 腿双编译对比一致。 |
| D6 | **可信基与安全边界** | 运行时不是 OS 沙箱；M1 无 host fn/文件/网络/exec/ffi；效果门禁由既有 checker 在编译期验证，`compile-proto` 只放行 `io`。工件加载器 fail-closed，但工件本身不是可信边界（手工构造工件可触发运行时类型错误 → M4001 exit 101，不崩溃/不越界）。无 GC：运行时串分配走 arena、进程退出统一释放；M1 无 `--max-steps`/`--max-alloc` 口径。 |
| D7 | **阶段化** | M1 = 本文原型与双编译验证（已达成，实验）；M2 = 按差分 parity 逐形态扩集（Vec/Map/struct/enum/Option/Result/契约/限额）；M3 = 打包/发布/指标。任一阶段 parity 成本过高、覆盖面过窄或 FTLC 稳定性不达标 → 停止在实验轨并记录，不启动全原生工具链重写。 |

**明确非目标（显式）**：不替换 Node 编译器/检查器/开发体验；不改语言语法/诊断码/冻结协议；不把 `mingrt` 当沙箱或安全承诺；不把 FTLC 标准库语义当 Ming 语义；不默认启用、不自动下载二进制、不承诺性能数字。

---

## 1. 背景与目标

Ming 已有四执行引擎/后端（tree、VM+wasm、C 静态子集 `ming cc`/`build --target native`、AOT 字节码）；它们共享「Node 工具链 + 生成 C/字节码」的部署路径。Phase B 的问题是：当用户需要**无 Node 依赖、小体积、可预测低内存**的部署形态时，是否值得维护一个独立的原生 C 运行时 `mingrt`，只执行版本化的 Ming 子集工件。

本 ADR 记录 M1 的最小可行答案与实验边界：先把「子集冻结 + 工件格式 + 编译期/加载期双向 fail-closed + 首行 panic/退出码 parity + gcc/FTLC 双编译一致」做成可复跑的独立原型与测试，再根据实测决定是否继续 M2/M3。**M1 的目标不是覆盖率，而是证明语义合同、工件可验证性与双编译器一致性是可控的。**

---

## 2. M1 原型范围（已实现）

### 2.1 文件与入口（全部为实验轨）

| 文件 | 作用 |
|---|---|
| `runtime/mingrt/mingrt.c` | C23 单文件运行时（标准 C 头文件 + Windows 二进制 stdio 模式；约 1,000 行）：工件加载/校验 + 栈式字节码解释器 + CLI。 |
| `runtime/mingrt/compile-proto.mjs` | 零依赖 Node ESM 编译器：只读导入 `src/checker.js`（内部经 `src/parser.js` 解析），先跑完整 checker（既有 M 码诊断原样输出），再对 AST 做 fail-closed 白名单编译 → `ming-native-artifact/1`。**不调用/不修改 `bin/ming.js`，不导入 `compiler.js`/AOT 产物代码。** |
| `runtime/mingrt/build.mjs` | 零依赖 Node 构建脚本：编译 `mingrt.c` → `--out` 目录（默认 `runtime/mingrt/out`，gitignored）；探测 gcc/clang（`MING_CC`/PATH/已知位置）与 FTLC（`MING_FTLC`/PATH）；写 `build.json`（编译器路径/版本/命令/source sha256/产物字节数，无时间戳）；无网络下载。 |
| `runtime/mingrt/README.md` | 用法、子集/限制、构建/测试命令、FTLC 外部安装说明、工件格式摘要。 |
| `tests/native_runtime_test.mjs` | 独立零依赖测试（不并入 `tests/run.mjs`/2926 项）：端到端 parity、fail-closed 编译/加载、损坏工件、CLI 错误路径、双编译一致性、确定性、尺寸/启动度量（信息性）。 |
| `docs/adr-039-native-runtime.md` | 本 ADR。 |

### 2.2 支持子集（冻结于 M1；其余一律具名拒绝）

- **顶层**：一个或多个 `fn` 声明；必须存在唯一 `fn main`。`main` 不接受参数（`args` 不支持）；返回类型缺省（unit）或 `-> i64`。
- **函数**：`fn name(p: T, ...) -> T`；参数 `mut` 可选（值语义副本）；返回类型仅 `i64`/`bool`/`str` 或缺省 unit；支持递归与前向引用/任意调用顺序；最多 64 参数、256 局部槽、1024 函数（原型限制，超限具名拒绝）。
- **效果**：无效果或 `with io`（允许多个 fn 声明 `io`）；其他任何效果名（`fs`/`net`/`exec`/`proc`/`env`/`rand`/`crypto`/`ffi`/`unsafe`/`eval`/`asm`/`sync`/`async`/`host`）编译期具名拒绝。
- **类型**：`i64`、`bool`、`str`，以及 unit（无返回值/语句值）。无泛型/参数化类型/结构体/枚举/Vec/Map/浮点/窄整数/`Json`/`Untrusted`/`Future`/`Option`/`Result`/`Ptr`。
- **字面量**：默认 i64 整数字面量（须在 `[-2^63, 2^63-1]`；`-9223372036854775808` 作为一元负号+字面量特判编译为 i64::MIN；其他宽度后缀如 `1u8` 拒绝；超出 i64 的正字面量拒绝）；`true`/`false`；字符串字面量与插值 `"a \{expr} b"`（按 `displayStr` 转换：int 十进制、bool `true/false`、str 原样、unit `()`）。
- **语句**：`let`（仅 `PIdent` 或 `_`，可带 `i64`/`bool`/`str` 类型标注，允许块级遮蔽）、赋值 `=` 与复合赋值 `+= -= *= /= %=`（目标仅局部变量；符合 Ming 口径：复合赋值 panic 位置取目标标识符 span）、表达式语句、`return`、`while`、`for i in lo..hi`（**lo/hi 在循环外层作用域从左到右各求值一次后再绑定循环变量**——循环变量遮蔽外层同名变量时端点仍解析外层绑定，空区间零次迭代，循环结束后循环变量不泄漏；支持 `break`/`continue`；循环变量不可变）、嵌套块（`{ ... }` 为块表达式）。
- **表达式**：标识符、字面量、字符串插值、对用户函数/内建的直接调用、`if ... { } else if ... { } else { }`（语句或表达式；块尾表达式为值，无尾为 unit）、块表达式、一元 `-`/`!`、二元 `+ - * / % == != < <= > >= && ||`（`&&`/`||` 短路）。
  - `+` 对 `i64+i64` 为检查溢出加；对 `str+str` 为拼接（其他组合由 checker 拒绝）。
  - `==`/`!=`：`i64`/`bool`/`str`；`< <= > >=`：`i64` 数值比较、`str` 按 **UTF-16 码元**字典序（与 JS/Ming 字符串比较一致，含辅助平面代理对）。
  - i64 运算全部检查：`+`/`-`/`*` 溢出 M4002；`/`、`%` 除零 M4004；`i64::MIN / -1` 除法溢出 M4002；`i64::MIN % -1` 得 `0`（对齐 tree/VM）；一元 `-i64::MIN` 取负溢出 M4002。
- **内建**：`print(v)`（`displayStr(v)` + `\n` 到 stdout）、`str(v)`（转字符串值）；各恰 1 参数。用户函数不得重名 `print`/`str`。
- **控制/调用限额**：调用深度（含 `main` 帧）上限 250，超过在调用点 span 报 M4005（与 tree 引擎逐字一致；见 §5.3 的既有引擎分歧说明）。
- **退出码**：`main` 返回 unit → 0；`main` 返回 `i64` → `(v % 256 + 256) % 256`（与 Ming 一致，含负数/取模）；任何 panic → 101；CLI/工件加载错误 → 1。

### 2.3 明确排除（M1 不半支持，编译期具名拒绝；加载期未知操作码亦拒绝）

`async`/`await`/`Future`、`host fn`/`extern fn`、`net`/`serve`、`fs`/`exec`/`proc`、`ffi`/`unsafe`/`Ptr`/`std.mem`、`asm`、`eval`、`sync`、闭包/lambda/HOF/fn 值、`Json`、`struct`/`enum`/`trait`/`impl`/方法调用/字段访问、`Option`/`Result`/`?`/模式匹配、`Vec`/`Map`/元组/Vec·Map 字面量/索引、`for-in` 非 range、契约 `requires`/`ensures`、`test` 块、`use`/模块/常量 `const`/`pub` 语义（`pub fn` 也不在子集）、泛型、`as` 转换、`float`/f64 与窄整数、位运算 `<< >> & | ^`、局部 `fn`、`assert`/`panic()`/`debug()`/`eprint()` 等其他内建。

编译期失败形态（`compile-proto.mjs`）：
- 语法/类型/名字/效果等既有 checker 错误：原样打印既有 `Mxxxx` 诊断（含源码摘录）并 exit 1，不生成工件；checker 仍是单一语义事实来源。
- 子集外节点/类型/效果：`mingrt-unsupported: <具体原因> (at <file>:<line>:<col>)` 到 stderr，exit 1，不生成工件；消息含节点名/特性名与源位置。已审计文档拒绝面与实现一致（含 `pub fn` 显式具名拒绝、`with` 仅 `io`、显式 `unit` 类型标注不支持——unit 仅隐式用于无返回/语句值）。
- **失败不留下陈旧/半成品目标**：`compile-proto.mjs` 仅在完整编译+编码成功后经同目录临时文件 + `rename` 原子写入；任何失败（checker 错误、`mingrt-unsupported`、内部错误、写失败）会删除 `-o` 已有目标（若 `-o` 与输入同路径则保留输入不删）；成功编译覆盖已有目标。

---

## 3. 工件格式 `ming-native-artifact/1`（独立版本化 schema）

**独立于现有 `ming build` AOT 产物**：字节布局、magic、校验、段结构均为新定义；不改动现有 `src/artifact.js`/AOT wire/`ming build` 默认输出。全部多字节整数为**小端**；指令/记录定长，便于加载器 O(n) 校验与确定性编码。

### 3.1 头部（52 字节）

| 偏移 | 大小 | 字段 | 说明/加载器校验 |
|---|---|---|---|
| 0 | 4 | magic | ASCII `MNGA`；不符 → `bad magic` |
| 4 | 2 | version.major | 必须 `1`，否则 `unsupported artifact version X.Y (runtime supports 1.0)` |
| 6 | 2 | version.minor | 必须 `0` |
| 8 | 4 | flags | 必须 `0`，否则 `unsupported artifact flags 0x........`（为未来特性位保留；未知位 fail-closed） |
| 12 | 4 | checksum | **FNV-1a 32-bit**（offset basis `2166136261`，prime `16777619`），覆盖字节 `[16, total_size)`（即除 magic/version/flags/checksum 外的全部内容：头部其余字段+四段）；不符 → `checksum mismatch` |
| 16 | 4 | total_size | 必须等于文件字节数 |
| 20 | 4 | src_off | 必须 `= 52`（段紧邻无空洞） |
| 24 | 4 | src_len | 源显示路径字节数（UTF-8，编译时传入的输入路径原样记录；用于 panic 首行 `<file>`，测试中与 `ming run <file>` 使用同一路径字符串以保证首行逐字一致） |
| 28 | 4 | str_off | 必须 `= src_off + src_len` |
| 32 | 4 | str_len | 字符串表字节数 |
| 36 | 4 | fn_off | 必须 `= str_off + str_len` |
| 40 | 4 | fn_len | 函数表字节数 |
| 44 | 4 | code_off | 必须 `= fn_off + fn_len` |
| 48 | 4 | code_len | 必须 `= 20 × 指令数`；且 `code_off + code_len == total_size` |

### 3.2 段格式

- **字符串表**（`str_len >= 4`）：`u32 count`（上限 1,000,000），随后 `count` 项 `[u32 len][len 字节 UTF-8]`；须恰好消费整个段。函数名与字符串字面量都驻留于此（编译期按确定性插入序去重：函数名按源码顺序先入，随后按编译遍历遇到的字面量顺序）。
- **函数表**（`fn_len = 4 + 24 × fn_count`）：`u32 count`（1..1024），随后每项 24 字节：`u32 name_idx`（< 字符串数）、`u32 arity`（≤64）、`u32 nlocals`（≤256 且 ≥ arity）、`u32 entry_pc`、`u32 end_pc`（`entry < end ≤ 指令数`）、`u32 reserved`（必须 0）。函数代码区间按表序**不重叠且恰好铺满 `[0, 指令数)`**；必须恰有一个名为 `main` 的函数且 `arity == 0`；函数名必须唯一（重复主名/普通名均拒绝）。**每个函数的最后一条指令必须是 `RETURN`**（`code[end-1].op == OP_RETURN`），否则加载失败——禁止执行从函数尾部落入下一函数或越出代码段。
- **代码段**（每条指令 20 字节）：`u8 opcode`、`u8 reserved=0`、`u16 reserved=0`、`u32 line`、`u32 col`（源码 1 基行列，指令级 span）、`i64 operand`（小端补码两字节串，未使用操作数的指令必须为 0）。加载器逐指令校验操作码白名单与操作数范围（`PUSH_STR < 字符串数`、`PUSH_BOOL ∈ {0,1}`、`GET/SET_LOCAL < 所属函数 nlocals`、`JMP/JMP_IF_FALSE` 目标落在所属函数 `[entry,end)`、`CALL < 函数数`；其他指令 operand 必须 0）；任何一项不符 → `mingrt: artifact error: ...` exit 1。

### 3.3 操作码表（`OP_*`，u8；其余值 → `unknown opcode`）

| 值 | 助记符 | 语义（栈式；操作数） |
|---|---|---|
| 1 | `PUSH_I64` | 压入 i64 字面量（operand 即值） |
| 2 | `PUSH_BOOL` | 压入 bool（operand 0/1） |
| 3 | `PUSH_STR` | 压入字符串表索引（operand = 索引） |
| 4 | `PUSH_UNIT` | 压入 unit |
| 5 | `POP` | 弹出丢弃 |
| 10 | `GET_LOCAL` | 压入局部槽副本（operand = slot） |
| 11 | `SET_LOCAL` | 弹出并写入局部槽（operand = slot） |
| 20–24 | `ADD SUB MUL DIV MOD` | i64 检查运算（`ADD` 也处理 str+str 拼接）；panic M4002/M4004 带指令 span |
| 25 / 26 | `NEG` / `NOT` | 一元 `-`（i64::MIN 溢出 M4002）/ `!`（bool） |
| 27–32 | `EQ NE LT LE GT GE` | i64/bool/str 相等；i64 数值序 / str UTF-16 序 |
| 40 / 41 | `JMP` / `JMP_IF_FALSE` | 绝对指令下标跳转；条件弹出 bool、假时跳转 |
| 50 | `CALL` | 调用函数 operand；实参按序压栈；深度 >250 → M4005 |
| 51 / 52 | `PRINT` / `STR` | 内建 `print`/`str`（弹出实参，压 unit/str） |
| 53 | `RETURN` | 弹出返回值并返回（main 返回即进程退出码） |

解释器帧：每帧局部槽数组（上限 256）+ 共享操作数栈（动态增长，上限 65536 值）+ 调用栈（深度 ≤250，超限 M4005）。字符串不可变；运行时新建字符串（`str()`/拼接/插值）从 arena 分配，进程退出统一释放。**运行时纵深防御**：取指前复核当前帧号、`fn->entry ≤ pc < fn->end` 且 `pc < code_count`；`PUSH_STR` 复核字符串索引、`JMP/JMP_IF_FALSE` 复核目标范围、`CALL` 复核函数索引与实参栈下界；违反时走 `M4001[panic]` 首行 exit 101（不读越界内存/不崩溃）。正常编译器产物不会触发这些防御分支（加载器已拒绝非法工件）。

---

## 4. Parity 合同（M1 实际承诺）

1. **成功路径**：支持子集内 stdout 逐字节一致、退出码一致、stderr 为空（前提：源码无 checker 警告；`mingrt` 不打印编译期警告，warnings 仍由既有 Node 工具链负责）。
2. **panic 首行**：支持子集内的溢出/除零/取负溢出/递归深度超限，输出首行 `<file>:<line>:<col>: error M4002[integer-overflow|M4004[division-by-zero]|M4005[stack-overflow]: <message>` 与 tree/VM 可达面逐字一致，退出码 101；stdout 在 panic 前已写出内容保持一致（运行时在写 panic 前 flush stdout）。**不承诺** panic 的后续源码摘录/调用栈行（Ming 会打印，`mingrt` 只打印首行）；测试对 panic 只比较首行+退出码+stdout。
3. **消息模板对齐**（与 `src/interp.js` 逐字）：
   - `整数+溢出:<a> + <b> 超出 i64 范围` / `整数-溢出:...` / `整数*溢出:...`（M4002）
   - `整数除零:<a> / 0` / `整数取模零:<a> % 0`（M4004）
   - `整数除法溢出:<a> / <b>`（仅 i64::MIN / -1；M4002）
   - `整数取负溢出:-<a> 超出范围`（i64::MIN 取负时按 Ming 实际字符串为 `整数取负溢出:--9223372036854775808 超出范围`；M4002）
   - `调用栈过深(>250 层递归);如需更深递归请改写为循环`（M4005，span = 触发超限的调用表达式）
   - 复合赋值 `x += e` 的算术 panic 位置与 Ming 一致取**目标标识符** span（非整条赋值）。
4. **确定性**：同一源码路径+内容 → 编译产物逐字节相同；运行不依赖时间/随机/哈希遍历顺序/线程；stdout 在 Windows 以二进制模式写出（仅 `\n`，不产生 CRLF 翻译）。
5. **值语义**：整数/bool 值拷贝；字符串不可变（赋值/传参/返回共享只读视图无别名可观察差异；`str+str`/`str()` 产生新缓冲区）；参数/`mut` 参数按值传递（递归/修改形参不影响调用方）。
6. **无静默回退**：编译期子集外具名 `mingrt-unsupported:`；加载期未知版本/标志/操作码/越界具名 `mingrt: artifact error:`；不存在「回落 Node/VM」路径。
7. **已知不承诺/限制（诚实登记）**：
   - 未实现任何 M4001（`panic()` 内建不在子集）、M4003（无 Vec/索引）、M4006/M4007、M4008（`assert` 不在子集）、M4015（契约不在子集）等。
   - 运行时内部类型不匹配/栈下溢等**不可由编译器产物触发**的防御性错误输出 `M4001[panic]` 首行 exit 101；工件不是安全边界。
   - 无 GC/无配额/无 `--max-steps`/`--max-alloc`/`--mem-report`：循环内大量字符串拼接会单调增长 arena 直到进程退出；不承诺内存上界。
   - 无源码摘录/调用栈/`--json`/`-e`/REPL/多模块/`use`；单文件输入；工件内嵌单一显示路径。
   - 字符串字面量/`str()` 的 UTF-8 字节均来自合法源；字符串长度/索引 API 不在子集，故不存在 UTF-16 `.len()` 口径面。
   - **既有引擎分歧观察（不改 `src/`；登记为 known-defect candidate）**：递归深度边界在现有引擎间本就不一致——实测 `f(249)` 在 `--tree` 报 M4005 而 `--no-wasm` 成功；`f(250)`/`f(251)`/`f(1000)` 在 `--tree` 与 `--no-wasm` 报 M4005 但默认（VM+wasm）成功返回（exit 0）。`mingrt` 采用与 tree 相同的「含 main 帧、>250」口径；M4005 差分测试只与 `--tree`/`--no-wasm` 比较，未比较 default。该分歧属既有引擎行为，**登记为 known-defect candidate**；本任务未修、未改 `src/`、未改 `docs/known-defects.json`（留待独立缺陷/裁决流程）。

---

## 5. 信任、依赖与构建

- **源码依赖**：`mingrt.c` 只用 `stdio.h/stdlib.h/stdint.h/string.h`（Windows 另加 `io.h/fcntl.h` 设二进制 stdio）；无第三方库、无网络、无 `src/*.js` 新增/改动。构建期 `compile-proto.mjs` 只读导入仓库既有 `src/checker.js`/`src/parser.js`/`src/diag.js`（不复制解析器逻辑，避免逃逸语法漂移）。
- **构建期零依赖**：`build.mjs`/`compile-proto.mjs` 仅用 Node 内置模块；无自动下载；FTLC 仅从 `MING_FTLC` 或 PATH 探测，缺失时明确 `skipped`（gcc 腿照常）。
- **受信基座**：`mingrt` 进程以用户权限运行，无能力声明、无沙箱承诺；加载器对工件做结构性 fail-closed 校验，但**不**防恶意工件耗尽 CPU（无限循环）/内存（无配额；arena/字符串可增长）。启用/分发前须把此边界写入 `docs/threat-model.md`。
- **gcc 为 canonical**：`-std=c23 -O2 -Wall -Wextra -Werror` 严格干净编译；clang 同参（本机未安装 clang，未实测，仅探测跳过）；FTLC 见 §6。
- **产物**：本地实测（win32 x64 / gcc 16.2.0）：gcc `70,802 B`；FTLC 0.5.0 `75,264 B`。无构建缓存；`out/` gitignored。

---

## 6. FTLC 评估摘要（M0 spike + M1 实测）

**事实（本地验证）**
- 版本：FTLC **0.5.0**（`ftlc 0.5.0 (x64-windows, experimental)`，自述 Windows x64 未达 x86-64 Linux 同等测试）；二进制位于本地临时目录（**不入库、不硬编码进仓库脚本**；测试通过 `MING_FTLC` 传入），sha256 `0e2406e44de958ac436d576a3140c5f845f7d0355f3431c5883d1c74a9378794`。
- 许可证：MIT + runtime exception（编译产物归用户；FTLC 名称/logo 为商标）。
- 平台：x86-64 Linux 稳定；arm64 Linux / macOS Apple silicon / x86-64 Windows 实验；WASI 需源码构建。
- 使用方式：`ftlc -march=x86-64 -o out.exe src.c`（x86-64 基线下限避免 Haswell 默认；支持 `-O0/-O3/-Wall/-Werror/-std=gnu23` 等，默认 `-O3`/`gnu23`）。无预编译库链接（`-lm`/`-lpthread` 为 no-op，`-lws2_32` 被拒绝）——`mingrt` 仅用 libc，不触及该限制。
- 已知差异（`docs/differences.md`）：自带 C/C++ 库导致部分数学函数末位舍入、`rand()`/哈希/容器顺序/`std::sort` 等与 GCC/Clang 不同。**政策**：不把 FTLC 的 stdlib/数学/格式/哈希语义作为 Ming 运行时语义；`mingrt` 不用浮点数学/rand/`printf` 格式化数字（自实现 i64→十进制、`fwrite` 原始字节），因此不受这些差异影响；双编译器对比是发布/宣传前硬门槛。

**M0 spike 实测（既有控制器数据）**
- 最小 C hello：FTLC 产物 `17,920 B` vs gcc `87,313 B`。
- `ming cc --emit-c examples/hello.ming` 生成的 C：FTLC 产物 `46,592 B` 且输出正确（有 unused variable 警告）vs gcc `89,288 B`。说明 FTLC 能编译真实 Ming C 发射形态，体积显著更小；但不改变 gcc 仍是 canonical 的判断。

**M1 原型实测（`tests/native_runtime_test.mjs`，本机 win32 x64）**
- `runtime/mingrt/mingrt.c` 双编译（评审修复后）：gcc `70,802 B`（`-std=c23 -O2 -Wall -Wextra -Werror` 零警告，一次编译约 0.78–0.99 s）；FTLC `75,264 B`（`-march=x86-64 -o ...`，约 100–108 ms）。FTLC 构建更快但本原型产物略大。
- 双编译产物对同一 **18 个正常夹具 + 9 个 panic 夹具**（含 range-for 端点遮蔽/求值顺序、stale 目标清理、21 类损坏/畸形工件、18 个 fail-closed 编译负例、CLI 错误路径）stdout/退出码/首行 panic **逐字节一致**；有 FTLC 时总检查 **260 通过 / 0 失败 / 0 跳过**；无 FTLC 时 **206 通过 / 0 失败 / 1 跳过**（FTLC 腿显式跳过并打印原因）。
- 粗测启动（`process.hrtime` 包裹 spawn，含进程创建，噪声大、仅信息性）：gcc `--version` 约 7.6–18.6 ms（多次运行受机器负载波动），hello 运行约 8.4–19.4 ms；FTLC `--version`/hello 约 9.4–20.4 ms；`node bin/ming.js run hello --tree` 约 131–170 ms（含 Node 启动）。**未测 RSS**（Windows PowerShell 5.1 `Start-Process` 不返回峰值工作集，本报告不编造数字）。
- 风险：FTLC 极新（0.4.22 于 2026-12-25 才首个版本）、社区独立反馈仍有正确性坑、Windows x64 自述 experimental、无预编译库链接。故 FTLC 只能作为**实验性可选构建编译器**：不进 CI 必测、不进默认发布资产、不 vendor/不自动下载；任何对外发布须同时给 gcc/clang 与 FTLC 双编译一致的证据，以 gcc/clang 为准。
- **决定**：保留 FTLC 为可选实验后端（`--compiler ftlc|all` + `MING_FTLC`），gcc/clang 为 canonical；M1 验收通过（本机范围），是否继续 Phase B M2/M3 由维护者根据下列停止条件裁决。

---

## 7. 阶段路线与停止条件

| 阶段 | 目标 | 验收/停止 |
|---|---|---|
| **M1（本次，已完成原型；含评审修复）** | 子集工件编译器 + C 运行时 + 双编译验证 + 独立测试 | 本机 **260/0**（含 FTLC）/**206/0+1 skip**（无 FTLC）；18 正常 + 9 panic 夹具 parity；18 子集外具名拒绝；21 类损坏/畸形工件 exit 1 不崩且无 stdout；stale 目标清理/原子覆盖；range-for 端点外层作用域；首行 panic parity。**已完成，仅实验轨**。 |
| **M2（未开始，需独立批准）** | 按顺序扩集并每形态先写正/负/panic/边界差分 + fuzz：`Vec[i64]`/`Vec[str]`（值语义深拷贝、越界 M4003）、`Map`（插入序）、`struct`/`enum`/`Option`/`Result`、字符串方法（UTF-16 长度/切片口径）、契约运行时检查（M4015）、`--max-steps`/`--max-alloc`/arena/GC 与分配计费口径、`print` 更多形态/内建 panic/assert 等 | 每形态三引擎（tree/VM/wasm 可达面）逐字节 stdout/exit/panic 首行一致；随机子集 fuzz 0 分歧；不支持形态持续 fail-closed；CI Linux/macOS/Windows 三平台 gcc 必测 + 可选 FTLC 矩阵。任一形态 parity 成本高或破坏简洁性 → 停在 M1 并记录。 |
| **M3（未开始，需独立批准）** | 打包/发布/度量：跨平台构建（复用 `crosstarget` 7 triple 策略）、Release 可选资产（不替代 zip/SEA）、`perf` 指标（`native_runtime_exe_kb`/`native_runtime_startup_ms` 等）、支持矩阵/威胁模型/文档诚实标注 | 不自动 npm 发布；无新承诺前不宣传性能；资产带 sha256；gcc/clang canonical；FTLC 不进入默认资产。 |

**全局停止条件**：parity 成本高（panic 文本/UTF-16/值语义/GC 复杂度失控）、覆盖面长期停在玩具子集、维护两套执行器成本超过收益、FTLC 双编译对比无法稳定通过、或没有真实的「无 Node 部署」第三方需求 → 停止 Phase B 实验，保留实验轨与报告，退回 Phase A；**不启动全原生工具链重写**。

---

## 8. 开放问题

1. **产物形态**：继续字节码工件（`mingrt` 解释执行）还是未来 AOT 生成 C 再经 gcc/FTLC 编译？M1 选择字节码以先锁定语义/格式/双编译，性能/体积并非 M1 目标。
2. **内存模型**：M2 引入 Vec/Map 后需要值语义深拷贝与回收策略（arena/引用计数/受控 GC/配额口径）；M1 的 arena 只够原型。
3. **panic 完整文本**：是否以及如何做到 stderr 全文（源码摘录/调用栈）与 tree/VM 逐字一致？M1 仅首行。
4. **CLI/构建集成**：是否/何时把 `compile-proto` 提升为 `ming build --target native-runtime` 或独立 `ming-native` 命令？本任务明确不改 `bin/ming.js`，保持实验轨独立脚本。
5. **字符串口径**：M2 加入字符串方法前需冻结 UTF-16 长度/索引/切片与 UTF-8 存储之间的一致性方案（或拒绝相关形态）。
6. **既有引擎分歧**：递归深度上限在 tree/no-wasm/default 间不一致（§4.7，已登记为 known-defect candidate）；是否/何时进入 `docs/known-defects.json` 独立缺陷流程并修复，再扩大 `mingrt` M4005 测试面？
7. **FTLC 定位**：是否长期保留为可选构建后端、是否纳入 CI 可选 job、是否需要独立分发/校验和策略（当前：仅本地实验，不 vendor/不下载/不进 CI）。
8. **威胁模型/支持矩阵**：把 `mingrt` 作为非沙箱、无默认能力、无配额的原生执行单元写入 `docs/threat-model.md` 与支持矩阵的时机（启用前必须）；是否需要在 README/版本发布中露出。
9. **确定性编译与源路径**：工件嵌入输入路径以满足 panic 首行 parity；是否在 M2 提供 `--display-path` 覆盖或相对路径规范化？

---

## 9. 本次落盘范围与诚实边界

- **新增**：`docs/adr-039-native-runtime.md`、`runtime/mingrt/{mingrt.c,compile-proto.mjs,build.mjs,README.md,.gitignore}`、`tests/native_runtime_test.mjs`；同步 `docs/plan-perf-native.md`（FTLC spike 结果 + Phase B M1 状态）、`docs/plan.md`（实验轨登记）、`GUIDE.md` 修订记录未发布条目、`CHANGELOG.md [Unreleased]`、`AGENTS.md` §3 行内（保持 160 行）；报告 `.superpowers/sdd/improvement-plan/p4-b-m1-runtime-report.md`。
- **评审修复（二轮，同一实验轨）**：Critical 1 range-for 端点改为外层作用域先求值（lo 左→hi 右，各一次，再绑定循环变量）+ 3 个新夹具（双向遮蔽/求值顺序与空区间）；Critical 2 加载器要求每个函数末指令为 `RETURN`、校验函数名唯一/重复 main/缺 main/main arity/局部槽/跳转/字符串索引/保留字段/填充/尾随字节等，解释器取指前复核 `pc`/帧函数边界并在 `PUSH_STR`/`JMP*`/`CALL` 复核索引（纵深防御，越界走 `M4001[panic]` exit 101 不崩）+ 21 类畸形工件 × gcc/FTLC 双编译测试；Important 3 `pub fn` 具名拒绝 + 负例；Minor stale 目标：失败编译删除陈旧目标（`-o` 与输入同路径除外）、仅成功后临时文件+rename 原子写入 + 测试；文档/测试计数同步（**260 / 206+1 skip**）。
- **未改**：`src/`、`bin/`、既有 `tests/run.mjs` 与 2926 套件/`tests/sections`、`package.json`/版本号、`tests/perf.baseline.json`、`tests/coverage.baseline.json`、`docs/known-defects.json`、语言语法/诊断码/运行时行为/四引擎、CI 工作流；未 push/tag。
- **诚实边界**：本 ADR 是**实验原型**记录，不是默认功能、不是新承诺面、不是完整 Ming 支持；仅支持 §2.2 冻结子集；未承诺性能/RSS 数字（仅信息性粗测）；未测 clang 与 Linux/macOS；FTLC 仅本地 Windows x64 0.5.0 实验验证；未测恶意工件资源耗尽防护（无限循环/无界内存；结构畸形工件已 fail-closed 测试）；未测 fuzz。任何超出 §4 的 parity 宣称都不被本原型支持。
