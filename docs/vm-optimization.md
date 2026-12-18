# VM 执行引擎优化报告（plan §27.2）

> 日期：2026-12-18 · 环境：Windows / Node v24.11.0（同机有并发负载波动）
> 范围：`src/vm.js`、`src/interp.js`（只改运行时热路径；`compiler.js` / `checker.js` 未改，未新增 opcode、未改字节码形状与步数计数语义）。
> 回归：`tests/vmopt_test.mjs`（独立脚本，40 条断言，不改 `tests/run.mjs`）。

## 1. 方法

1. 从 `tests/bench.mjs` 抽取 6 个代表程序（临时目录，不污染仓库）：
   - `fib(24)`、`循环累加 100 万`、`拷贝密集 10 万绑定`、`HOF 链 10 万元素`、`闭包调用 10 万次`、`字符串构造 1 万次`。
2. `node --cpu-prof` 采样时使用放大版负载（`fib(27)`、循环 500 万、拷贝 50 万、HOF 30 万元素、闭包 50 万次；均 `--no-wasm` 纯 VM 执行），用自写解析器按 `cpuprofile.samples` 统计 self 采样占比。
3. 优化前后用**同机进程内交替 A/B**（同一 Node 进程加载前后两份 `src`，各自 `Checker` 后 `runMain([])` 只计执行时间；先预热一次，再交替 A→B/B→A，取中位数与最小值）。另附 CLI 端到端交替 A/B（`--no-wasm`，5 轮，含 Node 启动、解析、检查、编译）。
4. CLI 端到端 absolute ms 受同机并发负载影响明显（负载高时整体慢 2–4 倍），因此以进程内 A/B 比值判断优化是否成立；回归噪声内无效的改动已回退。

## 2. 优化前 profile 热点（self 采样占比）

| 程序（放大版） | 热点（优化前） |
|---|---|
| 循环累加 5M | `execLoopCore` 68.4%、`intBin` 5.9%、`binopValues` 4.0%、GC 1.9%、`int` 1.2% |
| fib(27) | `execLoopCore` 47.8%、`enterFrame` 8.0%、GC 4.8%、`execLoop` 3.6%、`frameAuth` 3.6%、`declaredSpecOfTy` 2.8%、`binopValues` 2.4% |
| 拷贝密集 50 万 | `execLoopCore` 33.6%、`deepCopy` 33.9%、GC 7.6%、`getFieldValue` 2.9% |
| HOF 链 30 万 | `execLoopCore` 29.6%、`vecMethodImpl` 14.0%、`unwindBase` 10.3%、GC 6.7%、`enterFrame` 5.2%、`callCompiled` 4.4%、`execLoop` 3.0%、`intBin` 2.7%、`callMethod` 2.5% |
| 闭包 50 万 | `execLoopCore` 55.3%、`enterFrame` 5.9%、GC 4.6%、`binopValues` 2.3%、`intBin` 1.8%、`int` 1.4%、`deepCopy` 1.4% |

结论：
- 每条指令的循环顶检查（`paused` / `pauseArmed` / `steps` / 墙钟模）/ switch 分派 + 内联到 `execLoopCore` 的算术/拷贝/调用开销占主导；
- 递归/闭包调用帧的规格与授权计算重复（`declaredSpecOfTy`、`frameAuth`）；
- 拷贝密集受 `deepCopy` 的逐元素函数调用与容器遍历支配；
- HOF 链除 `execLoopCore` 外，还有 `callClosure → genOfValue 生成器 → callCompiled` 的嵌套驱动与 `unwindBase` 快照开销。

## 3. 保留的优化（默认开启，语义等价）

| # | 改动 | 等价性依据 | 结果 |
|---|---|---|---|
| 1 | `VMInterp.frameAuth` 按函数记录缓存授权集（`WeakMap`，每实例）；`narrowSpecsOfFn` 按函数缓存 `{params,ret}` 规格数组（模块级 `WeakMap`） | 授权/规格只由编译后的 `fn`（以及每实例固定的 `localAuth`）决定，纯函数、无状态；返回值只读（授权数组从不原地修改）。 | fib 的 `frameAuth`/`declaredSpecOfTy`/`netAuthOfSig` 热点消失（profile 中不再出现）。 |
| 2 | `BIN` 整数比较/加减乘、`BINSETI` / `BINSET2` 整数加减乘内联快路径；`ADDI` 的 `spanOf` 延迟到报错分支 | 逐条镜像 `intBin`/`binopValues` 的 `bothNum` 判定与 `!Number.isSafeInteger(r) || !fits(...)` 回落条件（64 位有符号时 `Number.isSafeInteger` 已蕴含 fits，仍等价）；不满足条件（BigInt、窄型溢出、浮点、str、跨类型诊断、/ % 与位运算）原样走 `binOp` 慢路径，错误消息/位置/退出码不变。 | 循环 5M 中 `intBin`/`binopValues` 从 9.9% 热点中消失；循环 1M 中位 1.07x、5M 1.09x。 |
| 3 | `V.bool` 真/假对象驻留（只对严格 `true`/`false` 生效，其他实参保留原对象回退） | bool 值不可变，运行时无任何原地修改 bool 的路径；语言层无法观测 JS 对象身份。 | 比较/条件不再每次分配 bool；fib 等比较密集路径受益。 |
| 4 | `deepCopy` 叶子快路径：`vec` 手写循环内联叶子类型判定（叶子元素直接复用，容器元素递归）；`struct` 字段同理 | 叶子类型（int/float/bool/str/unit/range/json/handle/fnref/hostfuture）原 `deepCopy` 分支就是 `return v`，结果完全一致；`slice`/vec/map/tuple/struct/enum/closure/vclose 仍走递归深拷贝。`MING_STATS=1` 时保留原 `map(deepCopy)` 逐次计数路径，`deepCopy` 统计口径逐项不变（见 `vmopt_test.mjs`）。 | 拷贝密集中 `deepCopy` 微基准（struct 3×i64 + Vec[8]）中位 1.30–1.33x；整体 copy 中位 1.25x。 |
| 5 | VM 字节码 `ST`/`SET` 叶子值跳过 `deepCopy` 调用；`SET` 的 `normBySlotTag` 仅在写入值为窄 bits int 时调用；`enterFrame` 形参叶子值跳过 `deepCopy` 调用 | 同上：叶子深拷贝恒等；`normBySlotTag` 首行对非“bits<64 的 int”恒等返回；`MING_STATS=1` 时仍走 `deepCopy` 保持计数。 | 减少每指令/每实参函数调用；配合 #2、#7 降低循环与调用开销。 |
| 6 | `enterFrame` 无效果函数不再分配空 `authPushed = {}`（需要推授权栈时才惰性创建 `null→{}`）；`leaveFrame` 已对 falsy 早退 | 原对象无任何域被推时等价于空对象；`leaveFrame` 的 `if (!pushed) return;` 早已覆盖。 | 每次无效果函数调用少一个对象分配。 |
| 7 | `OP.CALL` / `OP.CALLMETHOD` 的 0/1 实参免 `splice`（`[]` / `[stack.pop()]`，多参仍 `splice`） | 栈顶取 argc 个并保序，与 `splice(stack.length-argc, argc)` 结果一致。 | 闭包/fib/HOF 每次调用少一次 splice 通用路径。 |
| 8 | `makeIterator('range')` 复用 `ITER_VAL` 结果对象（与 vec/tuple/str/map 迭代器同口径），结束复用 `ITER_DONE` | `ITERNEXT` 立即消费 `nx.done/nx.value`；共享哨兵早被其他迭代器使用，同步执行下无保留/嵌套污染。 | 每轮 for-range 少一次结果对象分配。 |
| 9 | `vecMethodImpl` 的 `map`/`filter`/`fold` 对 VM `vclose` 闭包直接循环调用 `this.callCompiled(f.fnIdx, args, span, false, caps)`，跳过 `genOfValue`/`yield*` 包装；tree/非 vclose 仍走原 `yield* this.callClosure` 路径 | 与 `VMInterp.callClosure` 的 `vclose` 分支逐参同义（同 `fnIdx`/`args`/`span`/`captures`）；`callCompiled` 抛错/挂起（返回哨兵）行为相同；不改变 `Interp` class 方法/调用点清单（未新增/删除方法，不触发 §132 skeleton 清单变化）。 | HOF 链中位 1.37x；`genOfValue`/`driveTreeGen` 从热点前列消失。 |
| 10 | `unwindBase` 在 `hostPendings` 为空时共享只读空 Map 哨兵 `EMPTY_HOST_PENDINGS`（非空仍 `new Map` 拷贝；`unwindTo` 总是再 `new Map(base...)` 后才写回） | 快照只在表为空时共享且从不被原地修改；后续对当前 `this.hostPendings` 的增删不会触及哨兵（构造函数/`unwindTo` 均为独立 `new Map`）。 | HOF 每个回调少一次空 Map 分配；`unwindBase` 自 10.3% 热点降到前列之外。 |
| 11 | 循环顶 `maxSteps`/`pauseAtStep` 提到局部常量（不改变 `this.steps` 每指令自增与所有调用/暂停/超时检查位置） | 两值构造后不再变化；`steps`/`maxSteps` 判定与墙钟 `&16383` 轮询保持逐指令原样。 | 省少量每指令属性访问。 |

> 未保留（已实测并回退，记录以防重试）：
> - **局部步数计数器 + 主循环 try/finally**：为省 `this.steps` 字段读写，尝试把 steps 放局部并在所有可重入调用点同步；实测 `loop.big` 相对基线仅约 1.02–1.03x（噪声内），且需要处理 `iter.next()`/树回调抛错时步数回写与墙钟轮询一致，复杂度和回归风险高 → 回退。当前 `this.steps` 逐指令语义与原实现一致（`vmopt_test.mjs` 锁定精确 steps=32 及 `--max-steps 31/32` 边界）。
> - **帧对象复用为 callStack 条目**：把 `{name, span}` 调用栈条目合并进帧对象以省一次分配；进程内 A/B 方向不稳定（中位 0.96–1.15x，噪声内），未证明收益 → 回退。

## 4. 量化结果（同机、交替 A/B）

### 4.1 进程内纯执行（`--no-wasm`，只计 `runMain`，前/后交替，单位 ms）

| 程序 | before 中位 / 最小 | after 中位 / 最小 | 中位加速 | 最小加速 |
|---|---|---|---|---|
| `fib(24)`（11 轮） | 195.7 / 160.6 | 139.7 / 111.8 | **1.40x** | 1.44x |
| 循环累加 100 万（25 轮） | 282.4 / 232.6 | 264.0 / 200.6 | **1.07x** | 1.16x |
| 循环累加 500 万（9 轮） | 1417.5 / 1206.6 | 1299.9 / 1161.5 | **1.09x** | 1.04x |
| 拷贝密集 10 万绑定（11 轮） | 205.6 / 190.3 | 164.9 / 150.0 | **1.25x** | 1.27x |
| HOF 链 10 万元素（9 轮） | 469.2 / 425.2 | 341.9 / 304.0 | **1.37x** | 1.40x |
| 闭包调用 10 万次（11 轮） | 130.7 / 116.7 | 105.3 / 91.6 | **1.24x** | 1.27x |
| 字符串构造 1 万次（15 轮） | 5.5 / 2.4 | 4.9 / 2.8 | 噪声（~1.0x，无可靠收益） | — |

- 5 个核心计算基准（fib/loop/copy/hof/closure）中位加速的几何平均 ≈ **1.26x**。
- 字符串构造：`s += "ab"` 的成本在 V8 字符串拼接/累计分配（O(n²) 字符拷贝与 `chargeAllocBytes`）及 CLI 启动/检查，纯 VM 循环微优化几乎没有份额；不将其算作收益。

### 4.2 CLI 端到端（`node bin/ming.js run <prog> --no-wasm`，5 轮交替，含启动/解析/检查/编译，单位 ms）

| 程序 | before 中位 | after 中位 | 端到端加速 |
|---|---|---|---|
| `fib(24)` | 699.7 | 680.4 | 1.03x |
| 循环累加 100 万 | 777.2 | 756.4 | 1.03x |
| 拷贝密集 10 万绑定 | 868.7 | 770.2 | 1.13x |
| HOF 链 10 万元素 | 1292.9 | 1001.1 | 1.29x |
| 闭包调用 10 万次 | 750.9 | 611.9 | 1.23x |
| 字符串构造 1 万次 | 517.3 | 507.6 | 1.02x |

> 表中 CLI 绝对值是在同机并发高负载下测得（Node 启动/加载/检查/编译本身被拉长到数百 ms），端到端比值被固定开销稀释；进程内比值才是本批 VM 改动的真实贡献。`fib` 默认运行还会走 wasm 分层（`--no-wasm` 才是上述 VM 口径）。

### 4.3 优化后 profile（同一批放大负载）

| 程序 | 优化后热点（self） |
|---|---|
| 循环 5M | `execLoopCore` 67.3%、GC 8.1%、`execLoop` 0.8%、`int` 0.8%（`intBin`/`binopValues` 已不在前列） |
| fib(27) | `execLoopCore` 46.7%、GC 9.5%、`enterFrame` 5.6%、`execLoop` 3.5%、`callCompiled` 1.2%（`frameAuth`/`declaredSpecOfTy` 已不在前列） |
| 拷贝 50 万 | `execLoopCore` 31.0%、`deepCopy` 23.7%、GC 18.2%、`getFieldValue` 2.5% |
| HOF 30 万 | `execLoopCore` 29.2%、GC 18.0%、`vecMethodImpl` 10.2%、`enterFrame` 7.9%、`callCompiled` 4.9%、`execLoop` 4.2%、`callMethod` 2.7%（`unwindBase`/`genOfValue`/`driveTreeGen` 不在前列） |
| 闭包 50 万 | `execLoopCore` 46.5%、GC 21.1%、`enterFrame` 3.6%（原 `binopValues`/`intBin` 热点下降） |

## 5. 差距分析：离 10x 有多远

1. **剩余成本是 JS 解释器固有结构**：profile 显示 30–67% 仍在 `execLoopCore` 的逐指令取指/switch 分派/栈操作/调用帧创建；另有 8–21% GC 来自每指令值对象（每次 `V.int` 对 >127 值仍分配新对象；每次调用分配 `locals` 数组、帧对象、`args` 数组与调用栈条目）。不改值表示/帧分配模型，仅靠微优化无法再拿一个数量级。
2. **单靠 VM 半成品特化上限约 1.2–1.5x**：本批 5 个核心基准几何平均 ≈ 1.26x；HOF 链 1.37x、fib 1.40x 已接近这类局部优化的收益上限。要达到 10x，需要减少执行的指令数/消除分派本身：
   - 现有 wasm 分层已把纯数值 eligible 函数（如 `fib`）原生执行；默认 `fib(24)` 走的不是我们的 JS 循环，要更快需要扩大 wasm/C 资格面（Vec/Map/闭包/HOF 等当前常不达 C1/C2 资格）。
   - 其余路径（Vec 方法、Map、struct 拷贝、闭包、HOF）若要达到数量级提升，需要把 HOF/容器/分配也下沉到 wasm 或 C，或引入真正的 JIT/字节码到原生编译；JS 解释器内做指令融合还需同时保持精确步数/暂停/诊断语义，且收益受每步语义账本约束。
   - CLI 端到端还受 Node 启动 + lexer/parser/checker/compiler 固定开销支配（本次高负载下短程序可达数百 ms）；VM 微优化只改善其中解释执行段，10x 端到端还需要检查缓存（另一 C1 项 `checkcache`）、AOT/SEA 等，而非 VM 单点。
3. **诚实的结论**：本批优化在 VM 纯执行上取得约 1.07–1.40x（核心 5 项几何平均 ≈1.26x），没有达到 10x，也远未接近；收益主要来自算术/比较快路径、调用元数据缓存、深拷贝叶子快路径与 HOF 直调。进一步的量级提升需要 wasm/C 下沉或 JIT，不属于本批“语义等价 JS VM 微优化”的可达范围。

## 6. 回归与门禁（最终实跑结果，2026-12-18）

> 开发期回归记录：首轮全量回归在 §99 暴露 4 条 `v99.10/.11/.16/.18` 失败——`OP.SET` 为省去 `normBySlotTag` 调用而加的守卫方向写反（应为“写入值为宽标签 `bits>=64` 时归一”，误写成 `bits<64`），使无标注窄槽重赋值（`a = 250; a + 10u8`）在 VM 下静默回退 i64。修复为 `bits>=64` 守卫，保持 `normBySlotTag` 原有 `bits<64` 提前返回语义；并在 `tests/vmopt_test.mjs` 增补 `vmopt38–40`（元组解构 / plain / lambda 捕获窄槽重赋值）锁死。修复后复跑全量：§99 18/0、总计 2613/0。

- `node --check src/vm.js src/interp.js src/compiler.js src/checker.js tests/vmopt_test.mjs`：全部通过（exit 0）。
- `node tests/vmopt_test.mjs` ×2：**40 通过 / 0 失败，exit 0**（两次均 40/0）。
- `node tests/run.mjs --groups`：并行布局自检通过——4 组 / 148 节 / `node --check` 全 OK。
- `node tests/run.mjs --parallel`：**2613 通过 / 0 失败，exit 0**；4 组全部 exit 0（组0 612 通过、组1 242 通过、组2 574 通过、组3 1185 通过），148 节全部执行（§141–§148 本次均执行通过）；并行总耗时 1501.7s（墙钟，期间同机有其它测试负载）。
- `node tests/fuzz.mjs`（三腿 + C 腿，均 0 分歧 / 0 跳过）：
  - `--seed 44044 --count 40`：一致 40（其中 C 腿 7；wasm 真实执行 24；强制短路形态 12）；
  - `--seed 20261109 --count 120`：一致 120（C 腿 21；wasm 真实执行 62；强制短路 42）；
  - `--seed 44044 --count 120`：一致 120（C 腿 21；wasm 真实执行 69；强制短路 36）。
- `node tests/tree_gen_skeleton.mjs --check`：**PASS**（携带续延 15 方法 · 调用点 98 · yield* 97 · declaredGenerators 15；`Interp` class 方法集合与调用点清单未变——仅在 `vecMethodImpl`/`evalExpr` 等既有方法体内改逻辑，新增的 `this.callCompiled` 调用不属于 skeleton 跟踪的生成器方法，`vm.js` 非生成器方法不在清单扫描面）。全量 §132 的 `--all` 双臂探针亦通过（非侵入、被调方法 13≥12、generator 返回仅属于 14 个生成器方法，VM 驱动器零 generator 返回）。
- `node tests/docs_check.mjs`：**26 项断言全部一致 ✓**。
- `node tests/opt_gate.mjs`：**全部通过，失败 0**——7 程序 44 项；O1 106 项；B1/M1/m2/m1 修复回归锚 43 项；O1b 窥孔 104 项；O1c 常量传播 83 项。
- `node tests/bench.mjs`（全量，exit 0，墙钟 117.8s；信息性，`WARN 22` 均为相对 2026-11-19 旧基线的环境性绝对耗时回退，不阻断）：

| 基准 | tree | vm | cc |
|---|---|---|---|
| fib(24) 递归 | 895ms | 272ms | 32.27ms |
| 循环累加 100 万 | 932ms | 389ms | 31.08ms |
| 高阶方法 10 万元素 | 815ms | 546ms | — |
| 词频统计 2 万词 | 367ms | 287ms | — |
| 契约 invariant 循环 | 1608ms | 959ms | 跳过 |
| 契约 invariant 字段遍历 | 2573ms | 1797ms | 跳过 |
| 拷贝密集 10 万绑定 | 668ms | 350ms | — |
| Map 更新 2 万混合 | 394ms | 308ms | — |
| HOF 链 10 万元素 | 885ms | 529ms | — |
| 字符串构造 1 万次 | 251ms | 236ms | — |
| 闭包调用 10 万次 | 541ms | 323ms | — |

> 说明：bench 的 vm 列是当前实现（含本批优化）在同机共享负载下的单次运行结果；与 2026-11-19 基线相比的 WARN 是环境整体变慢（旧基线记录的本机环境比当前空闲时快 2–4x），非本次改动回退。本批改动的同机前/后对照以 §4 的交替 A/B 为准。

## 7. 改动文件与 diff

- `src/vm.js`（+96 / −26）：上述热路径。
- `src/interp.js`（+55 / −3）：bool 驻留、deepCopy 叶子快路径（`MING_STATS` 计数回退路径）、`vecMethodImpl` 的 VM vclose HOF 直调快路径、导出 `DEEP_COPY_STATS`。
- `tests/vmopt_test.mjs`（新建，606 行，40 条断言）。
- `docs/vm-optimization.md`（本文件）。
- `src/compiler.js`、`src/checker.js` 未改；未改 `plan.md` / `bin/ming.js` / `tests/run.mjs` / `tests/tree_gen_inventory.json`。

`git diff --stat -- src/vm.js src/interp.js`：2 files changed, 151 insertions(+), 29 deletions(-)（另有两个新建未跟踪文件 `tests/vmopt_test.mjs`、`docs/vm-optimization.md`）。
