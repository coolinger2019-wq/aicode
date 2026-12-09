# ADR-030: 宿主 Future 桥 —— v1 第一次真实挂起

> **状态**:**已实施**(v1.21.0,2026-12-09;语言面 + VM 真挂起 + 宿主驱动 + 六条码 M4019–M4024 全部落地,§11 已回填) · **决策日期**:2026-12-09 · **实施基线**:v1.20.0(2124 项回归全绿)
> **授权来源**:ADR-027 §7.3 第 4 项「另开 ADR:「可挂起 IO」(会话型 net 或宿主 Future 桥)」——用户裁决 = **选 B(宿主 Future 桥)**
> **前置**:ADR-027 §7.2 四条裁决(2026-12-07 入库)· ADR-028(VM 蹦床化,v1.19.0 交付)· ADR-029(async v1,v1.20.0 交付)
> **关联**:`plan.md` §17(预裁接口与消息 = 本 ADR 的合同)· `docs/diagnostics.md`(M4019 / M4020 / M4021 / M4022 / M4023 / M4024)· `docs/capabilities.md`(引擎矩阵)
> **立场**:本 ADR 定「宿主端口 → Future」的架构决定、协议与判据,不写实现代码。文中〔实测〕= 2026-12-09 在 HEAD `cce647c`(v1.20.0 + W1-A 工作树)上的真实执行结果,〔源码确认〕= 单一事实来源原文。不确定处一律进 §11 回填表,不猜。

---

## 1. 问题与授权

### 1.1 授权链(逐条引原文)

ADR-027 §7.3「实现顺序(前置关系写死)」第 4 项:

> 4. 另开 ADR:「可挂起 IO」(会话型 net 或宿主 Future 桥)

同节第 5 项把浏览器驱动的改造排在它之后:

> 5. 再评估浏览器驱动能否改为「Ming await 宿主端口」——**排在第 4 项之后,不得提前**

ADR-029 §2.2 后果 1 把第 4 项的债务显式转交:

> 第 4 项(可挂起 IO)落地时 tree 腿**必须**补生成器化(或显式续延栈),届时是本 ADR 的**未完成债务**,由第 4 项 ADR 显式继承(§7.2 代价 ③、§8 第 10 行)。

本 ADR 即第 4 项的落盘,**继承** ADR-029 §7.2 代价 ③ 与 §2.2 后果 1,并在 §2.2 后果 1 与 §8.2 代价 ① 写明它如何被关闭(关闭方式 = 具名拒绝,不是生成器化;生成器化仍是独立工作)。

### 1.2 为什么选 B,不选 A(会话型 net)

**裁决:选 B。只把宿主端口包成 future,语言侧不新增 IO 语义。**

不选 A 的理由(两条,都不是口味问题):

1. **A 会推翻 ADR-027 §7.2.4 的前提。** 该条裁决原文:「**裁决:v1 不做 async 版 net;async 上下文禁止调用现有阻塞 net。**」会话型 net 的实质就是把 `http_get` 这类调用变成可 `await` 的挂起源 —— 它直接取消这条裁决,并把 M3059[async-blocking-net] 的整个拒绝面(ADR-029 §5.2)改成"允许但异步"。那不是新增能力,是撤回一条已入库裁决。
2. **A 牵动 C 后端与差分面。** 现有 net 的 C 面只有 `net.http_get` 发射 MVP(ADR-025,含 `ming_net_authorize` 前置强制),`http_request` / `serve` 仍是具名拒绝。会话型 net 要重定义连接池、取消、超时、错误映射,并让 C 腿与 wasm 腿同步跟上 —— 四引擎一致性合同(AGENTS §6.1)的成本落在传输层重写上。

B 的成本落在**一处**:宿主边界。语言侧不新增 IO 语义,`net` 的阻塞语义与 M3059 一律不动。

### 1.3 决策时的起点(HEAD `cce647c` / v1.20.0,〔实测〕)

| 项 | 实测 |
|---|---|
| `async fn` / `await` | 已交付(ADR-029)。`await` 编译成**零 opcode**(`src/compiler.js:1084–1092`:求值操作数,不加指令),运行期是恒等(`src/interp.js:2157`) |
| tree 腿 async | 真实执行,输出与同构同步程序逐字一致(§1.4 实测行) |
| VM 蹦床化 | 已就绪(ADR-028 §11.1:帧深 1..6 暂停/恢复 432/432),但 v1 的 async **一次都不触发暂停** |
| `resumePause()` | **不接受值**(`src/vm.js:525`,签名无参)—— 返回式暂停点只恢复控制流,不注入数据 |
| `runMain` 遇暂停 | 返回 `{ value: PROBE_PAUSE, exitCode: 0, paused: true }`(`src/vm.js:497–498`),**不展开帧、不弹授权栈、不退深度** |
| `extern fn` | C-FFI 专属;tree/VM 恒 `M4001[panic]: ffi 调用需要 C 后端(ming cc);JS 引擎不执行 FFI`(exit 101) |
| `host` 标识符占用 | 全仓 `*.ming` 中 `\bhost\b` 命中 **19 行**,其中 `tools/xnopen.ming:122` 是 `let mut host = hostport;`(局部变量名) |
| `KNOWN_EFFECTS` | 15 名(`io time fs net sync proc env rand crypto ffi unsafe eval asm exec async`),`host` 是第 16 个 |
| 新码登记 | 〔决策时快照〕`M4019` / `M4020` / `M4021` / `M4022` / `M4023` 五条在 `src/` 全空号;实施期 W2-A 已按 plan 登记前三条(`src/diag.js:119–121`),`M4022` / `M4023` 待登记(本 ADR 追加的两条,§6.3 / §5.6) |

实测输出(基线,证明 v1 的 async 没有真实让出):

```
$ node bin/ming.js run  a.ming          →  2   (exit 0)
$ node bin/ming.js run  a.ming --tree   →  2   (exit 0)      # 两腿逐字一致
$ node bin/ming.js run  a.ming --strict-wasm
  strict-wasm: 程序含 async:wasm 不支持 async v1(ADR-027 §7.4 / ADR-029 §6)   (exit 2)
```

### 1.4 与 ADR-027 §7.2 四条裁决的逐条对照(不冲突证明)

| 裁决原文(逐字) | 本 ADR 的落地 | 判定 |
|---|---|---|
| §7.2.1「**裁决:不能。**」「`async fn` 体内不得调用带 `sync` 效果的函数(含 `spawn` / `spawn_all` / `join` / `join_detailed` / `sync` scope)。**编译期拒绝**——新码 **M3058[async-sync-mix]**」 | `host` 不是 `sync` 面:宿主端口调用不经 worker、不经 `spawn`、不建 `syncScopeStack`;M3058 判据与发射点零改动 | 不冲突:本 ADR 不新增任何 sync 组合面 |
| §7.2.2「**裁决:算——契约按静态挂起点。**」「源码中**每一处 `await`** 与 **`async fn` 的返回**均计入挂起点集合,与 future 是否已完成**无关**」「实现可将「已就绪」优化为同步取结果,但**不得从挂起点集合中删除该点**」 | `await host_fn(...)` 仍是 `Await` 节点,`collectSuspendPoints`(`src/checker.js:7600`)按节点计,**自动进集合**;端口返回普通值(就绪)时同样计入 | 不冲突,且本 ADR 是这条裁决的**第二个实现面**(ADR-029 §3.2 是第一面) |
| §7.2.3「**裁决:有硬上限。**」「默认同时存活协程上限 **64**(可配置,但**必须有有限默认值**)」「超限**必须失败**——新码 **M4018[coroutine-limit]**」「计数**不含** `spawn` 的 worker」 | 单挂起点(§5.6)使同时未决 ≤ 1,协程面零增量;M4018 判据(活跃 async 帧数 > 64)零改动;M4020 是**另一个量纲**(累计挂起次数,不是并发数),不替代 M4018 | 不冲突:两个计数器量纲不同、互不覆盖 |
| §7.2.4「**裁决:v1 不做 async 版 net;async 上下文禁止调用现有阻塞 net。**」「v1 可 `await` 的对象书面清单:**仅限用户 `async fn` 的 future**。本切片不新增任何内建原语——无 `sleep`、无 `yield`、无宿主 Future 桥。清单是封闭的」 | 见下 | 不冲突(作用域判定,见下) |

**§7.2.4 的作用域判定(这一条必须说清,否则看起来像冲突):**

- 该条末句的限定词是「**本切片**」。ADR-027 §7.3 第 4 项**正是**为"新增可挂起 IO"另开 ADR 的授权位,并把「宿主 Future 桥」写成它的两个候选之一。ADR-029 的切片(第 3 项)承诺"不新增宿主 Future 桥";本 ADR 是第 4 项的切片,其存在前提就是扩这一类。**同一份文档的两条若互相取消,ADR-027 §7.3 第 4 项就是死条文** —— 取"作用域 = 切片"是唯一自洽的读法。
- 逐条保持的部分:(a) **async net 仍不做** —— `host fn` 不是 net,语言侧不新增 IO 语义,`net` 内建签名与阻塞语义零改动;(b) **async 内调阻塞 net 仍 M3059** —— 本 ADR 不动该码;(c) **扩面只有一项** —— `host fn` 声明的 future,`sleep` / `yield` 仍不做(§9 第 1 行);(d) **封闭性保留** —— 扩面后清单是两类(`async fn` 的 future、`host fn` 的 future),仍是封闭枚举,不是"暂定"。
- 代价如实登记:ADR-029 §8 第 9 行「内建 future 原语(`sleep` / `yield` / 宿主 Future 桥)」这一行的**第三项**在本 ADR 落地后失效。ADR-029 正文不追改(其 §9 是决策时快照),以本 ADR §1.4 为准。

---

## 2. 核心决定:第一次让「静态契约」变成「运行时真的让出」

### 2.1 从 ADR-029 §2 到本 ADR 的翻转

ADR-029 §2 的定案是:

> **v1 async 程序的输出 ≡ 同构同步程序的输出。** `await` 处不存在"交出去"的动作。

它的证明链是:可 `await` 的对象只有用户 `async fn` 的 future → 用户 `async fn` 体内所有可调用面被 §7.2.1(禁 sync)与 §7.2.4(禁阻塞 net)堵死 → 归纳到叶子只剩纯代码 → **任何 `await` 的操作数求值时结果已经就绪**。

**B 在归纳链的叶子上开了一个洞。** `host fn` 的实现不在 Ming 侧,它是否就绪**不由 Ming 程序决定**。于是:

- 挂起点从「静态契约」变成「运行时真的让出」;
- 「执行到就绪」这件事不再能靠求值顺序保证,必须有**真的暂停 + 真的恢复**;
- ADR-029 §3.2 的"急切求值 = await 只是解包"不再全域成立。

### 2.2 三条后果(必须同时成立,缺一条本 ADR 就是假的)

**后果 1:tree 从「真实执行」降级为「具名拒绝」—— 这是能力线的重划,不是缺陷修补。**

tree 求值器是 **JS 递归**:`await` 的求值现场住在 JS 调用栈上,没有可让出的续延面(ADR-027 §7.6.2 的探针结论、ADR-029 §2.2 后果 1 的原文)。让 tree 真挂起 = 生成器化或显式续延栈 = 对语义心脏的大手术,ADR-027 §7.1 已把它列为"对语义心脏的大手术"。

**因此 v1.21 的 tree 对含 `host fn` 的程序给具名拒绝 `M4021[host-vm-only]`,不执行、不伪装。** 这是引擎矩阵里**第一个 async 相关的树/VM 能力差**:v1.20 两腿对 async 逐字一致(§1.3 实测),v1.21 起含 `host fn` 的程序只有 VM 能跑。

**后果 2:VM 的蹦床化(ADR-028)首次真正投入使用。**

ADR-028 把帧流搬进数据栈、把 `main` 起始的连续字节码链的 JS 栈深压到 1,让该链任意深度可暂停/恢复(432/432)。ADR-029 §2.2 后果 2 明说它在 v1 的 async 里"一次都不会用到 —— 没有暂停请求发生。它是第 4 项的门票"。

本 ADR 兑现这张门票:宿主端口未就绪 → `paused = true` → 帧保留 → `runMain` 返回 → 宿主 resolve → `resumeWith(v)` → `execLoop(driverBase)` 续跑。**ADR-028 的先行投入在这里第一次被消费者使用**;ADR-029 §7.2 代价 ① 的"沉没成本"风险随之关闭(关闭的是风险,不是成本本身 —— 成本已经花掉)。

**后果 3:ADR-029 §2.2 的债务从「文档债务」变成「用户可见限制」。**

ADR-029 §7.2 代价 ③ 写的是「tree 腿将来必须补生成器化 —— 本 ADR 的未完成债务」。在 v1.20 里这句话**没有用户可见后果**(tree 与 VM 对 async 逐字一致)。在本 ADR 落地后它有了:同一份源码,`ming run` 能跑,`ming run --tree` 报 `M4021`。

**如实登记,不粉饰:这是选 B 的代价。** tree 的生成器化仍是独立工作,本 ADR **不**承诺它,也不把 `M4021` 说成"临时限制"——它是 v1.21 的正式能力线。

### 2.3 语义收紧的落地(ADR-029 §3.4 的兑现)

ADR-029 §3.4 已预裁:

> **裁决:第 4 项(可挂起 IO)落地时,语义收紧为「调用 = 执行到首个真实挂起点为止;无真实挂起点则同步执行完毕」;`await` 从"解包"变为"驱动到完成"。**

本 ADR 按此落地,并给出可测形态:

- **调用 `host fn` = 派发到宿主**(宿主函数被调用**一次**),结果分两类(§6.2):普通值 → 调用结果就是该值(`Future` 运行期擦除,与 ADR-029 §9 第 5 行同形);thenable → 调用结果是一个**未决宿主句柄**。
- **`await` = 消费句柄**:句柄未决 → 真挂起;已决/普通值 → 取结果继续。
- 对**不含** `host fn` 的程序,收紧是恒等变换:ADR-029 §3.4 已证明 v1 语料零可观察差异,故不走 `docs/stability-contract.md` §4 弃用流程。本 ADR 不重复该证明,只继承结论。

---

## 3. 为什么不能用 `extern fn`(实测证据)

### 3.1 `extern` 的语义是"符号在 C 侧",不是"实现由宿主提供"

`extern fn` 从 v0.42 起是 **C-FFI 专属**:

- 语法带库名:`extern "libc" fn abs(x: i64) -> i64;`(`src/parser.js:400–422`);
- checker 只登记签名,不做体检查(体是合成桩,`src/checker.js:1985`);
- C 后端走 `dlopen` + `dlsym`(`src/cbackend.js:3924–3937`);
- JS 引擎**恒拒绝**。

### 3.2 实测三腿(2026-12-09,HEAD `cce647c`)

程序 `extern "libc" fn abs(x: i64) -> i64;` + `main` 调用:

```
$ node bin/ming.js run  e.ming            →  exit 101
  e.ming:1:1: error M4001[panic]: ffi 调用需要 C 后端(ming cc);JS 引擎不执行 FFI
  (调用栈: at abs / at main)

$ node bin/ming.js run  e.ming --tree     →  exit 101(消息逐字同上)

$ node bin/ming.js cc   e.ming            →  exit 101
  error M4013[ffi-load-failed]: ffi 库加载失败: libc
```

第三行证明 cc 走的是**动态加载**路径(库名解析失败 → M4013),不是"调用宿主提供的实现"。

### 3.3 结论:新开声明形态,不重载 `extern`

三条理由,逐条可验:

1. **语义不同**:`extern` = 符号在 C 侧(实现由 C 链接器在运行时解析);`host fn` = 实现由 `--host` 模块提供。重载会让 `M4001` 的消息("ffi 调用需要 C 后端")对 `host fn` 撒谎。
2. **引擎矩阵不同**:`extern` 的兑现者是 cc,JS 引擎恒拒绝;`host fn` 的兑现者是 **VM**(真挂起),cc 具名拒绝,方向**相反**。同一个声明形态带两套相反的引擎矩阵,诊断与资格分析(`src/wasm.js analyze()`)都会被迫分叉。
3. **失败面不同**:`extern` 的失败是 M4013(加载/符号);`host fn` 的失败是 M4019(端口缺失)/ M4022(宿主违约)—— 两组码不能混。

**定案:`host fn` 是独立声明形态(`nt:'HostFnDecl'`),与 `fn` / `extern fn` 同级并列,不复用 `extern`。**

---

## 4. `host fn` 语义

### 4.1 声明形态

```ming
host fn browser_click(sel: str) -> Json;
```

- 顶层项,`host` 在 `fn` 之前;**无体,以 `;` 结束**。
- `host` 是**上下文形态**,不是硬关键字:只在「紧接 `fn`」这一形态下按声明前缀解释。取证〔实测〕:全仓 `*.ming` 中 `\bhost\b` 命中 19 行,`tools/xnopen.ming:122` 是 `let mut host = hostport;` —— 升硬关键字会让两个自举工具从"check 零诊断"变成语法错误,破 45 文件的逐字门禁。对照:`async` / `await` 语料零占用,故可硬升(ADR-029 §9 第 2 行)。
- `pub` 不能修饰 `host fn` → `M2002`("宿主端口由 --host 模块提供,不是模块导出项")。
- 带 `{` 体 → `M2002` 具名拒绝,并吞掉整个体块(避免块内 token 回流顶层造成级联诊断,v0.70 纪律)。
- 参数不支持 `mut`(端口是值进值出的边界,没有"宿主改我的变量"语义)。
- **工具面**:`fmt` / `doc` / `lsp` 各自必须加 `HostFnDecl` 分支。`fmt` 缺分支会**整行丢掉声明**(`--write` 静默数据丢失;`extern fn` 在 v0.42 有过同款事故,`src/fmt.js:173` 的注释就是那次修复的留痕),`doc` 缺分支会漏项,`lsp` 缺分支会无符号。plan §17.4 W2-B 已把它登记为交付项。

### 4.2 效果:`host`(第 16 个)+ `async`(配套)

- `host fn` **隐含 `host` 效果**(`KNOWN_EFFECTS` 第 16 名,`src/checker.js:382`),调用方须 `with host`;缺失 → 既有 `M3029[undeclared-effect]`。
- 同时隐含 **`async`**。理由:调用类型是 `Future[T]`(§4.3),而 `Await` 分支对"操作数是调用点"的情形跳过自身 async 检查(避免与调用的效果传播双报,顺序见 `src/checker.js:3150–3153`)。若宿主端口不带 `async`,就会出现「非 async 函数 `await` 宿主端口」的口子,与 v1.20 的 async 效果承诺不一致。plan §17.2 的示例也正是 `with io, async, host`。

### 4.3 调用类型与消费面

- 调用类型 = **`fn(...) -> Future[T]`**,与 `async fn` 同口径(同一个 `mkFuture` 包装,`src/checker.js:1471`)。
- **可存储**:`let f = port(1);` 合法,`f` 的类型是 `Future[T]`(与 ADR-029 §3.1 一致)。
- **只能 `await` 取 `T`**:`Future[T]` 不与普通类型 `unify`,无方法、不可 `as`、不可用户构造 —— 全部 `M3002`(复用,不新增码)。
- 嵌套 `Future[Future[T]]` → `M3002`,消息带「Future 不能嵌套(await 的结果已经是值)」。

### 4.4 参数/返回白名单:整型族 + 四个载体

**定案(逐字同 plan §17.2):`i8` / `u8` / `i16` / `u16` / `i32` / `u32` / `i64` / `u64` / `f64` / `bool` / `str` / `Json`;其余一律 `M3002`。**

- **整型族全放行**,理由两条:(a) 宿主返回 `u8` 状态码是正常用法,限制它没有技术理由 —— 编组就是数字;(b) §10 第 11 条的归一判据正需要窄型(`await f() + 100u8` → `M4002`),把窄型挡在声明外会让那条判据不可构造。
- `f32` 不放行:语言面只有 `f64`(`float.bits === 64`),没有第二个浮点宽度可编组。
- 无返回类型(`host fn f();`)→ `M3002`("宿主端口必须返回值")。理由:宿主端口是值边界,`unit` 无编组面;要"无返回"语义请用 `-> bool` 或 `-> Json`。
- 容器类(`Vec` / `Map` / `struct` / `Option` / `Result` / `Untrusted`)全部 `M3002`:编组要深拷贝 + 键序 + 载体(污点)语义,宿主侧没有对应物;每加一个类型就多一条双向规则与一条失败面。窄是**可测**的:越界即 M3002。
- 〔实测〕`host fn status() -> u8;` 现在报 `M3002`,消息体「宿主端口只支持标量/str/Json 载体(允许 i64 f64 bool str Json)」—— 因为 W1-A 的 `hostPortTyOk` 只放行 `i64`(`src/checker.js:1357` 的 `bits === 64 && signed`)。这与本节白名单**不一致**,是 W1-A 的收尾项:不补齐,§10 第 11 条不可构造。

### 4.5 契约子句:`host fn` 不得有 `requires` / `ensures`

**裁决:拒绝,复用既有 `M3043[contract-not-pure]`("该契约在本位置不可接受"的最近语义位)。**

- 理由:宿主实现在 Ming 侧不存在,契约没有验证者 —— 接受一条永不检查的契约,等于让"契约即承诺"变成装饰。M3041(调用点违反 requires)/ M3042(ensures 可静态证伪)都要求有体可验,语义不成立;M3043 是三个既有契约码里唯一成立的。
- 消息点名责任方:`host fn "名" 不得声明 requires(宿主端口实现不在 Ming 侧,无法验契约)`。
- 契约子句**照常解析进 AST**(解析层不拒绝),拒绝点在 checker —— 这样 fmt / lsp / doc 不必各自处理一种"解析失败"形态。

### 4.6 与 `async fn` 的差异表(同口径的部分也列出)

| 项 | `async fn` | `host fn` |
|---|---|---|
| 体 | Ming 侧 | 宿主侧(`--host` 模块) |
| 隐含效果 | `async` | `host` + `async` |
| 调用类型 | `fn(..) -> Future[T]` | **同** |
| 可存储为 `Future[T]` | 是 | **是** |
| 真实挂起 | 否(v1 无挂起源) | **是**(宿主未就绪时) |
| 契约子句 | 允许 | **拒绝 `M3043`** |
| 参数/返回类型 | 任意 Ming 类型 | **整型族 + `f64` / `bool` / `str` / `Json`**(§4.4) |
| tree 腿 | 真实执行 | **具名拒绝 `M4021`** |

---

## 5. 挂起/恢复协议(本 ADR 的技术核心)

### 5.1 三个动作

```
eval 操作数 → push(Future 句柄)
OP.AWAIT    → pop 句柄
              · 已就绪  → push(值) 继续
              · 未就绪  → 记录挂起原因 → paused = true → 返回哨兵(帧保留,ip 已越过 AWAIT)
resumeWith(value) → push(value) → execLoop(driverBase) 继续
```

三个动作的落点(逐条给源码依据):

1. **`OP.AWAIT` 是新 opcode。** v1.20 的 `await` 编译成零指令(`src/compiler.js:1084–1092`);本 ADR 要求它为 `await` 发射一条 `OP.AWAIT`,操作数 = **payload 的窄型 spec 池下标**(`0` = 无 spec,与 `OP.ST` 的 spec 池先例同款,`src/vm.js:1083–1085`)。
2. **"ip 已越过 AWAIT" 是取指语义的直接结果**:`const ins = code[frame.ip++]`(`src/vm.js:1061`)—— 取指即自增,故 `OP.AWAIT` 执行时 `frame.ip` 已指向下一条指令。挂起时**不改 `ip`**,帧原样保留。
3. **`resumeWith(value)` 是与 `resumePause()` 并列的新入口,不是改它的语义。** `resumePause()` 现签名无参(`src/vm.js:525`),是 ADR-027 §7.6.1 探针面的既有入口(432/432 的锚)。本 ADR 保留它,新增 `resumeWith(value)`;两者共享同一份续跑主体(`driverBase` + `pausedDriverEntry` + `unwindTo`),**不复制第二份实现**(ADR-028 §5 R9「双路径分裂」明确禁止)。
4. **嵌套 driver 内挂起 → `M4024[host-nested-suspend]`(不是「内部错误」)。** 宿主挂起与探针暂停共用 `pausedDriverDepth` 判据:落在 ADR-028 §3.3 **B1(HOF 回调)/ B2(方法体)/ B3(wasm 编组回落)** 禁区时,续延不在数据栈上、蹦床化覆盖不到 → **具名拒绝**,不用 `M4001`(那是"内部不变量被破坏",会让人去查引擎 bug;本码是能力边界,责任在调用形态)。消息逐字:`宿主挂起发生在嵌套 driver 内:await 位于 HOF 回调/方法体/wasm 编组回落等 ADR-028 §3.3 禁区,v1 不可恢复;请把 await 移到普通调用链上`。v1.21.0 已按此落地。

`resumeWith(value)` 的内部顺序(顺序本身是判据):

```
1. 编组:value(JS 值) → Ming 值(§6.4 入向表)
2. 归一:V.int 归一(i64 通道)+ normBindValue(v, payloadSpec, span)   → 越界 = M4002(§5.5)
3. 门禁:pausedDriverDepth > 1 → 拒绝恢复(nested,ADR-028 §3.3 B1/B2/B3 禁区)
        pausedDriverEntry 缺失 → M4001 fail-closed(ADR-028 §5 R3/R4)
4. 注入:valueStack.push(归一后的值)(AWAIT 已 pop 句柄,栈深回到"该推一个值"的位置)
5. 续跑:paused = false → execLoop(this.driverBase) → 返回值形态与 resumePause 逐字同形
```

### 5.2 为什么不能靠"回退 ip 重执行 CALL"

**重执行会重放副作用。** `await port(x)` 若靠把 `ip` 回退到调用点、重跑 `CALL`,那么 `port(x)` 会被**再调一次** —— 宿主收到**重复请求**。这不是性能问题,是语义错误:宿主侧已经下过的单、已经点过的按钮、已经发出的邮件都会再来一遍。

三条更细的理由:

- **参数求值也会重放**:回退到调用点意味着重算实参,实参里任何一次调用都会跟着多跑一遍,副作用次数翻倍。
- **回退点不唯一**:`await f(g(x))` 的重执行粒度取决于回退到哪个 opcode;不同粒度的重放次数不同,语义会变成"取决于实现细节"。
- **与 §5.3 的判据不可分离**:一旦允许重执行,「每个挂起点宿主只被调用一次」就**无法**用计数断言验证 —— 而这个断言是本 ADR 唯一的"没有重放"证据。

**新 opcode 的收益正是这个:让 `ip` 越过 AWAIT,恢复只推值,零重放。**

### 5.3 可测判据:每个挂起点宿主只被调用一次

**判据(逐字段,不是"输出看起来对"):**

- 测试宿主模块给**每个端口**一个调用计数数组:`calls[reqId].push(args)`;
- 断言 `calls` 的**长度 = 该端口被 `await` 的次数**(不是"≥"、不是"程序跑完了");
- 断言**同一 `reqId` 只出现一次**(reqId 由运行时分配,单调递增,同一挂起点不重发)。

**反证(必须做,ADR-028 §11.4 的教训):** 把 `OP.AWAIT` 换成"回退 ip 重执行 CALL"的变体,该计数必须变成 2,测试必须变红。只断言"输出正确"的测试**无法**区分"零重放"与"重放但幂等" —— 那种断言是伪绿。

### 5.4 挂起原因结构

```
{ kind: 'host-await', fn: '<端口名>', reqId: <单调递增整数>, args: [<编组前的实参>] }
```

- 字段名由实现定,**形状**是合同:`kind` 是判别位(与 `{paused:true, reason}` 一起被 `runMain` 返回,§10 第 1 条判据直接读它);`fn` 供宿主驱动定位端口;`reqId` 供 §5.3 的计数断言;`args` 供诊断(回填表登记最终字段)。
- `reason` 挂在实例上(`this.pauseReason`),与 `this.paused` 同步生命周期:挂起时写入,`resumeWith` 成功注入后清空。
- 挂起态**不展开任何簿记**:帧、`valueStack`、`depth`、`callStack`、授权活指针、`asyncFrames`、`syncScopeStack`、`scopeBase` 全部原样保留(`runMain` 的暂停返回路径在展开之前,`src/vm.js:497–498`)。恢复期的 panic 由 `unwindTo(pausedDriverEntry)` 一次性展开(ADR-028 §5 R3,X2 修复后恢复路径与正常路径共用同一份实现)。

### 5.5 值注入归一(两层,缺一层就有越界面)

**定案:注入值必须过两层归一,顺序固定。**

1. **表示归一**:`V.int`(整型通道)—— 宿主给的 `BigInt` 落成 Ming 的整数表示(|v| ≤ 2^53−1 → JS number,否则 BigInt,`src/interp.js:26–35` 的单一创建口)。跳过这一层,后续算术的 `fits` 门与 BigInt 快慢路径会看到未归一的表示。
2. **窄型归一**:`normBindValue(v, payloadSpec, span)`(`src/interp.js` 的导出,与传参/返回同一条实现)。越界 → `M4002[panic]`("整数溢出:... 超出 i<位宽>[u] 范围(绑定归一)"),span = `await` 表达式。

**为什么必须有第 2 层**(这是 plan H4 的点):`await` 是唯一一个"值不是由 Ming 侧产生"的入口。传参与返回两侧都有 `normBindValue` 守着;注入点若不守,`await` 的结果就绕过了全语言的窄型归一承诺 —— 那是一条**新的越界通道**。

**与白名单的关系(这条是常规路径,不是防御性代码)**:白名单含整型族,`await` 的 payload spec 就是声明的整型宽度 —— `host fn f() -> u8` 的宿主返回 `300` → `normBindValue(300, {bits:8,signed:false}, span)` → `M4002`,消息「整数溢出:300 超出 i8u 范围(绑定归一)」。

§10 第 11 条的两种越界面都靠这条归一成立:注入越界 = `normBindValue`;`await f() + 100u8` 溢出 = 算术的 `fits` 门 —— 而 `fits` 门按值的**位宽标签**判定。注入不归一则 `await` 结果带着 i64 标签进入算术,`fits` 按 64 位判定,`255u8 + 100` 的溢出**不报**。这就是 plan H4「否则 `await` 结果可越界」的机制。

### 5.6 单挂起点:第二个未决 = 具名拒绝

**裁决:具名拒绝,码 = 新码 `M4023[host-multi-pending]`。不排队、不并发、不静默覆盖。**

理由(三条,第一条是硬约束):

1. **plan §17.1.5 H5 已排除排队**:「v1 只允许**单挂起点**(一次一个未决),不排队不并发」。"确定性串行"的实质就是排队 —— 它与 H5 逐字冲突。
2. **串行会改变宿主侧的调用时序**:排队意味着"第二个端口在第一个 resolve 之后才被派发",宿主的调用顺序/时间点变成语言实现的产物。拒绝则把这件事**留在源码里**:用户自己写 `await a; await b;`,顺序由源码决定(与 ADR-027 §4.1「轨迹集合由源码决定」同向)。
3. **拒绝必须在派发之前**:第二个宿主调用在"已有未决"时**不得先调宿主再报错** —— 否则宿主已经收到请求,而语言层把结果丢掉,副作用泄漏且无法撤销。判据:拒绝时宿主侧对第二个端口的计数 = **0**。

消息形态(逐字,实现按此发射):

```
M4023[host-multi-pending]
  同一时刻只能有一个未决宿主请求:端口 <名2> 在 <名1> 的 future 未决期间被调用(v1 单挂起点;先 await 前一个再调用下一个)
```

触发点 = `host fn` 调用点(span = 调用表达式)。判据:程序 `let f = a(); let g = b();` → 第二个调用即 M4023,exit 101,宿主对 `b` 的调用计数 0。

### 5.7 挂起次数上限 100000(`M4020`)及其真实触发面

- **计数口径**:程序运行期**累计**挂起次数(不是并发数、不是深度、不是帧数)。每次进入"未就绪 → `paused = true`"加 1。
- **上限**:常量 `100000`。超限 → `M4020[host-suspend-limit]`,exit 101,span = 触发的那处 `await`。消息逐字(plan §17.2 的合同):

```
M4020[host-suspend-limit]
  挂起次数超过上限(>100000):宿主端口未解析 future;请检查宿主实现是否总会 resolve
```
- **上限可注入,但不是用户旗标**:测试通过实例选项注入小上限(§10 第 6 条的"上限注入"),CLI 不提供"调大上限"的开关 —— 否则活锁防线变成一个参数。
- **真实触发面(必须说清)**:`M4020` 只在"程序反复挂起"时可达。**"宿主永不 resolve"不经过 M4020** —— 那次挂起之后程序不再执行,驱动停在 `await` 上,没有第二次挂起可计数。这一形态的落点是 §8.2 代价 ⑤(驱动原地等待,配额不推进),不是 M4020。
- plan §17.2 给 M4020 的消息文字逐字保留(它是给用户读的诊断指向:"请检查宿主实现是否总会 resolve"),但**触发判据以本节为准**;§10 第 6 条的验收形态据此收紧(§10.2)。

---

## 6. 宿主协议

### 6.1 命令行与模块形状

```
ming run prog.ming --host hostmod.mjs
```

`hostmod.mjs` **默认导出对象**,键 = 端口名,值 = 函数:

```js
// hostmod.mjs
export default {
  // 就绪:返回普通值(同步)
  tick: (args) => 42,
  // 未就绪:返回 Promise
  browser_click: async (args) => ({ ok: true, sel: args[0] }),
};
```

- 键名与 `host fn` 的端口名**逐字相同**(大小写敏感)。多端口一个模块,不分组(§9)。
- `args` 是**编组后**的 JS 数组(§6.4 出向表),长度 = 声明参数个数,顺序 = 声明序。
- **分层(架构师裁决,实施期校准)**:① `--host` 模块**加载失败**(路径不存在 / 导入期抛错)→ **exit 1** —— 这是 **CLI 输入错误**,用户拼错路径不该被说成"宿主违约";② 模块能加载但**默认导出不是对象**,或端口存在却抛错/返回类型不符 → `M4022`(宿主违约),exit 101。两者责任方不同(用户配置 vs 宿主实现),不合并。〔v1.21.0 实施确认〕按此落地:`loadHostModule` 路径不存在/导入抛错 → `--host 无法加载宿主模块 "…": …` + exit 1;默认导出非对象 → `M4022`(`not-object: --host 模块的默认导出必须是对象(得到 <类型>)`)+ exit 101;端口抛错/返回不符 → `M4022`(`throw <消息>` / `bad-return` / `bad-int` / `bad-str` / `bad-bool`)+ exit 101。
- `--host` 缺省 = 空宿主模块 → 任何端口调用都报 `M4019`(§6.3)。

### 6.2 就绪判定:普通值 vs thenable

**裁决:判定面 = thenable 与否(`typeof r?.then === 'function'`)。**

- **非 thenable** → 就绪:调用结果 = 该值的 Ming 编组(§6.4 入向),`await` 是恒等(与 v1.20 的 Future 运行期擦除同形)。
- **thenable**(含 `Promise.resolve(x)`)→ 未就绪:调用结果 = 未决宿主句柄,`await` 真挂起,驱动 `await` 该 promise 后 `resumeWith(v)`。

**为什么不是"已 resolve 的 Promise 也算就绪"**(对「已 resolve 的 Promise = 就绪 → 不挂起」这一常见写法的精确化,理由是实现事实):JS 对 thenable 的**已决状态没有同步观测面**。要区分"已 resolve 的 Promise"与"未决的 Promise",只能靠不可移植的实现内省,那会同时破零依赖(AGENTS §6.3)与确定性。

**可观察等价**:`Promise.resolve(x)` 与"直接返回 `x`"的输出**逐字一致**(§10 第 2 条判据),差异只有"经过一次 resume"这一个内部动作。因此:

- 端口契约写死:**结果已就绪就返回普通值,不要包 Promise**(包了也正确,只是多一次挂起/恢复);
- §10 第 4 条的计数断言锚在**端口调用次数**,不锚在"是否经过挂起" —— 两者解耦后,"已 resolve 的 Promise 也走挂起路径"不改变任何可测承诺。

### 6.3 失败面:端口缺失 `M4019` / 宿主违约 `M4022`

**`M4019[host-port-missing]` —— 端口缺失,判定在调用点。**

```
M4019[host-port-missing]
  宿主未提供端口 <名>:--host 模块未导出该函数(宿主端口必须在宿主侧实现)
```

- 判定时机 = **调用点**(首次调用时解析端口句柄并缓存,每端口最多查一次)。理由:早失败在"程序没调用该端口"时变成误报;调用点的 span 是最精确的修复指针。
- 〔实施注〕"装载"与"查找"分属两处:`--host` 模块的**装载与端口表构造**在驱动(`bin/ming.js`),**端口查找**必须在调用点(解释器持有驱动传入的端口表)。若把查找也放进驱动,`M4019` 就没有 span 与 Ming 调用栈 —— 同一族的 `M4022` 有 span,两个码的诊断质量会不一致。`src/diag.js:112` 的注释把两件事写在一起,落地时按本行收紧。
- 判据:声明 `host fn foo`、`--host` 模块不含 `foo`、程序调用 `foo` → M4019,exit 101,消息逐字。

**`M4022[host-protocol-error]` —— 宿主违约,新码。**

```
M4022[host-protocol-error]
  宿主端口 <名> 违反宿主协议:<原因>(宿主实现必须在 --host 模块内按协议返回值)
```

**为什么是新码而不是复用 M4019**(这是本 ADR 的一处裁决,理由与 plan §17.2 给 M4021 不复用 M4016 的理由同源):M4019 的码名(`host-port-missing`)与消息逐字都锚在"未提供端口 / 未导出该函数"上。把"宿主抛错 / 返回不可编组的值"塞进同一个码,会让诊断说假话 —— 而 Ming 的诊断码是稳定面(AGENTS §6.2),同一个码承担两种失败面后,用户无法按码分流"我漏写了端口"与"我的宿主实现有 bug"。

**与 plan 预裁的关系**:plan §17.2 只预裁三条(`M4019` / `M4020` / `M4021`),本 ADR 追加两条 —— `M4022`(宿主违约,本节)与 `M4023`(第二个未决,§5.6)。预裁三条的码名与消息**逐字不变**;追加两条按 AGENTS §6.2 三处登记(`src/diag.js` CODES、`docs/diagnostics.md`、测试)。

`M4022` 覆盖的形态(全部 fail-closed,exit 101,不静默把 `undefined` 当值推栈 —— plan H3):

| 原因 | 触发 |
|---|---|
| `throw` | 宿主函数抛异常(同步抛出,或在驱动 `await` 时 reject) |
| `not-object` | `--host` 模块默认导出不是对象 |
| `bad-return` | 返回 `undefined` / 函数 / symbol / 循环引用 / 非白名单载体的 JS 值 |
| `bad-int` | 返回 `number` 但非安全整数(如 `1.5`、`NaN`、`2**60`) |
| `bad-str` / `bad-bool` | 声明 `str` 却返回非 string;声明 `bool` 却返回非 boolean(**不做真值化**,语言立场) |

判据:宿主 `throw new Error('x')` → M4022,消息含 `throw`,exit 101;宿主返回 `undefined` 给 `-> i64` → M4022(`bad-return`);宿主返回 `1.5` 给 `-> i64` → M4022(`bad-int`)。

### 6.4 值编组(双向表,逐类型裁决)

| Ming 类型 | 出向(Ming → 宿主 JS) | 入向(宿主 JS → Ming) | 失败面 |
|---|---|---|---|
| 整型通道(`i8`/`u8`/`i16`/`u16`/`i32`/`u32`/`i64`/`u64`) | **原样**:安全范围内是 JS `number`,超出 2^53−1 是 `BigInt`(与 `V.int` 同一表示,不做二次转换) | 接受 `number`(须**安全整数**)与 `BigInt`;过 `V.int` 归一,再按声明宽度过 `normBindValue`(§5.5) | `number` 非安全整数 / 非整数 → `M4022 bad-int`;超出声明宽度 → `M4002`(归一) |
| `f64` | JS `number` | 须 `typeof === 'number'`;`±Infinity` / `NaN` 照收(IEEE,与语言内 f64 语义一致) | 非 number → `M4022 bad-return` |
| `bool` | JS `boolean` | 须 `typeof === 'boolean'` | 其余(含 `0/1`、`"true"`)→ `M4022 bad-bool` |
| `str` | JS `string`(Ming str 的运行期表示就是 JS string,**零转换**) | 须 `typeof === 'string'` | 其余 → `M4022 bad-str` |
| `Json` | 深拷贝成 JS 值:`null` / boolean / number / string / array / plain object;对象键序 = Ming `Map` 插入序(既有 `jsonWireOf` 同一条实现) | 深拷贝成 Ming `Json` 值(`{t:'json', kind, v}` 递归构造);对象键序 = JS 对象自有属性序(规范确定:整数样键升序优先,其余插入序),**不排序** | 函数 / symbol / `undefined` / 循环引用 / `BigInt` 元素 → `M4022 bad-return` |

**整型编组的裁决(为什么不是"一律 BigInt")**:Ming 的整数表示是"安全范围内 number,超出落 BigInt"(`src/interp.js:26–35` 的单一创建口),位宽是**值上的标签**(`bits` / `signed`)。若出向一律转 BigInt,宿主拿到的 `42n` 与 JS 生态的默认(number)不一致,每个端口都要写 `Number(x)`;若出向一律转 number,超过 2^53 的 `i64` / `u64` 会**静默丢精度**。原样透传 + 入向归一,是唯一既不丢精度又不制造生态摩擦的组合。判据:宿主收到 `2**60` 时是 `BigInt`;宿主返回 `BigInt(7)` 给 `-> i64` 时 Ming 侧拿到 `7`(number 表示),`await f() + 1` 与同步返回 `7` 逐字一致;宿主返回 `300` 给 `-> u8` → `M4002`。

### 6.5 驱动循环(`bin/ming.js` 的落点)

```
loadHostModule(--host)                        → 缺省 = {};加载失败 = exit 1(CLI 输入错误);非对象 = M4022
let res = interp.runMain(argv)
while (res.paused) {                          # 只对 reason.kind === 'host-await' 成立
  const v = await interp.pendingPromise       # 解释器只派发、不 await(它不能 await)
  res = interp.resumeWith(v)                  # 注入 → 归一 → 续跑;再次 paused 时循环继续
}
exit(res.exitCode)
```

- **解释器从不 `await`**:它同步派发、记录 `pendingPromise`、返回哨兵。等待发生在驱动里。这条分界让"解释器是同步的"这一既有性质保住(ADR-028 的 432/432 全部依赖它)。
- `res.paused` 且 `reason.kind !== 'host-await'` → 不归本驱动管(探针面暂停),驱动原样上报。
- `M4019` / `M4022` / `M4023` / `M4020` 都在解释器内抛出(带 span 与调用栈),驱动不捕获、不改写 —— panic 消息逐字由引擎负责(AGENTS §6.1)。

---

## 7. 引擎矩阵

### 7.1 矩阵(与 plan §17.2 逐字一致)

| 引擎 | 含 `host fn` 的程序 |
|---|---|
| VM | **真实执行**(真挂起/真恢复) |
| tree | **具名拒绝**:`M4021[host-vm-only]` `宿主端口需要真正的挂起/恢复:tree 引擎无法让出;请用 VM 引擎` |
| wasm | 具名拒绝(`--strict-wasm` exit 2)。**必须单独补 host reason**:实测「含 `host fn` 但无 `await` 调用方」的程序会走 async 前置分支失败、exit 0(与 v1.20 的 C1 同类陷阱),须在 `wasmLayerStatus` 加 host 判据 |
| C(`ming cc`) | 发射期 `C1 不支持该程序形态: host fn` |
| AOT(`ming build`) | 源码模式(沿用 async 回退) |
> **已被取代(v1.22,ADR-031 §5)**:本节的 tree 行与 §7.2 理由 1「能力线必须可由源码静态决定」自 v1.22 起被 ADR-031 §5 取代 —— 引擎资格改由「源码 + 宿主行为」共同决定:声明 `host fn` 在 tree 上合法,只有端口真的返回未决 Promise 时才拒绝(M4021,span = 调用点)。单读本文不得据本节判断 tree 的 host 能力线。

五行的落点与判据(逐行):

- **VM**:`OP.AWAIT` 未就绪 → 哨兵;`resumeWith` 续跑。判据 = §10 第 1/2/3 条。
- **tree**:`M4021` 是新码(不复用 `M4016[unsafe-only]`:后者的语义是"仅 C 原生",这里是"仅 VM",混用会让诊断撒谎)。判定在**执行前**(程序级前置),消息逐字如上。tree 腿的 `await` 仍走既有恒等路径 —— 不含 `host fn` 的程序在 tree 上行为零变化。
- **wasm**:沿用 ADR-029 §6.1 的程序级前置判定通道(`status: 'fallback'` + 具名 reason;`none` 在 strict 下不失败,那是既有缺口),但**不能只靠 async 前置分支**:〔实测〕「含 `host fn` 但无 `await` 调用方」的程序走 async 分支不命中、`--strict-wasm` exit 0,故必须在 `wasmLayerStatus` 里单独加 host 判据(声明位 = `HostFnDecl`,§7.2)。reason 形态:`程序含 host fn:wasm 不支持宿主端口挂起(ADR-030 §7)`。非 strict 静默回落 VM / exit 0。
- **C**:发射期具名拒绝,前缀逐字 `C1 不支持该程序形态: host fn`(沿用 async 的 `new Unsupported(' host fn')` 形态,`bin/ming.js:1761` 拼前缀)。
- **AOT**:`artifact.js` 剥离 `decl`,产物中的宿主端口无法被识别 → 一律回退源码模式(`bin/ming.js:1601–1606` 的 `usesAsync` 检查按 `sig.effects` 含 `async` 判定,`host fn` 的签名自带 `async` 效果,**声明位即命中**)。判据 = `ming build` 后 `dist/` 无 `app.bytecode.json`、有 `app.ming`。

### 7.2 判定位 = 声明位(不是"是否被调用")

**定案:判定依据是程序内存在 `HostFnDecl` 声明,与是否调用无关。**

- 理由 1:**能力线必须可由源码静态决定**。若判定依赖"是否调用",同一份源码在 cc 上"能跑"还是"拒绝"取决于调用图 —— 部署形态不可预测。
- 理由 2:**先例同款**:cc 对 async 的判定就是声明位(`f.async === true || f?.entry?.decl?.async === true`,`src/cbackend.js:2131`),wasm 的 async 前置判定也是程序级。
- 理由 3:**当前实现存在这个缺口**(〔实测〕,W1-A 之后):只声明不调用的程序在 cc 上**通过**并产出 exe、在 `--strict-wasm` 下 **exit 0**。W2-A / W2-B 必须补声明位判定,否则 §7.1 的两行是空承诺。

实测记录(HEAD `cce647c` + W1-A 工作树):

```
probe_host2.ming = "host fn tick(n: i64) -> i64;" + "fn main() -> i64 { return 0; }"
$ node bin/ming.js check  probe_host2.ming        →  exit 0
$ node bin/ming.js run    probe_host2.ming        →  exit 0
$ node bin/ming.js cc     probe_host2.ming --no-run
  已构建:ming-cc-out\probe_host2.exe(--no-run 不运行)      →  exit 0   ← 缺口
$ node bin/ming.js run    probe_host2.ming --strict-wasm   →  exit 0   ← 缺口
```

对照(调用形态,今日已由 async 面挡住):

```
probe_host.ming = host fn browser_click(sel: str) -> Json; + async main
$ node bin/ming.js run  probe_host.ming          →  exit 101
  M4001[panic]: 宿主端口 "browser_click" 的实现在宿主侧(ming run --host);当前引擎未接宿主驱动
$ node bin/ming.js run  probe_host.ming --tree   →  exit 101(同上)
$ node bin/ming.js cc   probe_host.ming --no-run →  exit 1
  C1 不支持该程序形态: async fn                  ← 由 async 面挡住,不是 host 面
```

**两条结论**:① W1-A 之后,宿主端口调用在 VM/tree 上给的是**过渡态** `M4001`(W2-A 会换成真挂起与 `M4021`);② cc 的拒绝今日来自 async 面,`host fn` 自己的声明位判定尚未落地 —— 两处都在 §11 回填表的"各引擎实测结果"行。

---

## 8. 代价与收益(诚实)

### 8.1 收益

| # | 收益 | 判据 |
|---|---|---|
| 1 | 第一个**真实可挂起**的能力:`await` 第一次真的让出与恢复 | §10 第 1/2/3 条 |
| 2 | VM 蹦床化(ADR-028)首次投入使用,先行投入兑现 | §10 第 3 条(≥3 轮挂起)+ ADR-028 §11.1 的 432/432 |
| 3 | 建立可复用的挂起/恢复协议(`OP.AWAIT` + 注入归一 + 单挂起点 + 计数上限),后续可挂起 IO 不必再改解释器骨架 | §5 全文 + §11 回填 |
| 4 | 语言侧零新增 IO 语义:`net` 阻塞语义与 M3059 一律不动(§1.2) | 无 net 相关码变更 |

### 8.2 代价

**① tree 从「真实执行 async」降级为「拒绝含 `host fn` 的程序」—— 引擎矩阵出现第一个 async 相关的树/VM 能力差。**

v1.20:含 async 的程序两腿逐字一致。v1.21:含 `host fn` 的程序只有 VM 能跑,tree 报 `M4021`。这是选 B 的直接代价,不粉饰:同一份源码在不同引擎上的可执行性首次由 async 面决定。tree 的生成器化仍是独立工作(ADR-027 §7.6.2 的两条路:生成器化或显式续延栈),本 ADR 不承诺。

**② 单挂起点 = 无法表达"等两个事件中任一"。**

`select` / `join` / `race` 都需要"同时推进多个 future"(ADR-029 §8 第 6 行已因"无真实挂起"否决;本 ADR 之后它们有了物理意义,但 v1 仍然不做)。用户只能写 `await a; await b;` 的串行。代价具体:并行等待两个宿主事件 = 不可表达,只能由宿主侧合并成一个端口。

**③ 宿主协议是单向的(语言 → 宿主)。**

宿主**不能**回调 Ming 函数:端口签名只接受白名单里的标量/载体(整型族 + `f64` / `bool` / `str` / `Json`),没有函数类型;`--host` 模块拿到的是数据,不是 Ming 的闭包。理由:回调会让"单挂起点"失去意义(宿主可以在任意时刻重新进入解释器),并把 panic 传播、配额记账、授权栈的作用域问题全部打开。代价:事件驱动的宿主(如浏览器事件流)必须被适配成"轮询式端口"。

**④ 挂起/恢复的语义首次进入运行时,后续每一处簿记都必须与挂起态共存。**

`resumePause` 时代的簿记(授权栈活指针、`asyncFrames`、`syncScopeStack`、`scopeBase`、`depth`、`callStack`)全部要新增一条不变量:**"挂起中"是一种合法状态,不是错误状态**。ADR-028 §5 R3 的展开基准(`unwindBase` / `unwindTo`)从此要覆盖"挂起中"这一新状态 —— 恢复期 panic 的展开基准是**暂停 driver 的入口快照**,不是当前值。这条代价落在每一次后续改动上,不是一次性成本。

**⑤ 挂起期间配额不推进(`--max-ms` / `--max-steps` 都不动)。**

挂起时解释器不 tick;驱动在 `await` 上等待。宿主永不 resolve 时:进程停在 `await`,**`M4012` 时间配额不会触发**(它只在解释器 tick 时轮询),`M4020` 也不会(没有第二次挂起)。用户看到的是"进程不动",不是具名诊断。这是 v1 的已知边界,落点:取消/超时在 §9 明列不做;用户的中断手段是 Ctrl-C。**如实登记,不假装有兜底。**

**⑥ "已 resolve 的 Promise"也经过一次 resume。**

§6.2 的判定面是 thenable 与否;`Promise.resolve(x)` 与直接返回 `x` 输出逐字一致,但内部多一次挂起/恢复。这是可移植性的代价(同步观测 thenable 的已决状态需要实现内省)。对用户的可观察影响:零(除非用户数挂起次数 —— 那不是承诺面)。

---

## 9. 不做什么(逐条点名)

| # | 不做 | 依据 / 后果 |
|---|---|---|
| 1 | **`host` 命名空间 / 对象**(`host.foo()`、`host { ... }` 分组) | §4.1:端口是顶层声明,扁平命名;分组会引入第二套名字解析 |
| 2 | **端口分组 / 多宿主模块** | 一个 `--host` 模块,键 = 端口名;多模块要定合并规则与冲突诊断,v1 不付这个成本 |
| 3 | **`select` / `join` / `race`** | §8.2 代价 ②:单挂起点下无物理意义;ADR-029 §8 第 6 行的否决继续有效 |
| 4 | **并发未决**(两个以上同时未决) | §5.6:具名拒绝 `M4023`,不排队不并发(plan H5) |
| 5 | **取消**(撤销一个未决请求) | 需要宿主侧协作协议 + 帧回滚语义;v1 的 `M4023` 让"第二个未决"根本不存在,取消失去主要场景 |
| 6 | **超时**(单次 `await` 的时限) | 同 5;`--max-ms` 在挂起期不推进(§8.2 代价 ⑤),本 ADR 不用"假超时"补这个洞 |
| 7 | **宿主回调 Ming 函数** | §8.2 代价 ③:协议单向 |
| 8 | **`host fn` 带 `requires` / `ensures`** | §4.5:`M3043` |
| 9 | **嵌套 `Future[Future[T]]`** | §4.3:`M3002`,消息带"Future 不能嵌套" |
| 10 | **tree 生成器化 / CPS** | §2.2 后果 1:独立工作,本 ADR 以 `M4021` 收口 |
| 11 | **`sleep` / `yield` 等内建 future 原语** | ADR-027 §7.2.4 的清单只扩 `host fn` 一类;`sleep`/`yield` 仍不做 |
| 12 | **端口的效果参数化**(`host("...")` 形式的授权域) | 参数化效果是 ADR-021/022 的独立面;宿主端口的信任边界由 `--host` 模块本身界定 |
| 13 | **REPL 中的 `await host fn(...)`** | 沿用 ADR-029 §8 第 11 行:REPL 顶层无 async 上下文,`await` 不可用 |
| 14 | **跨进程宿主**(端口实现在另一个进程) | 协议是**同进程**模块导入;跨进程要定 wire 编组与生命周期,属独立 ADR |

---

## 10. 验收门

### 10.1 plan §17.5 十二条(逐字抄录,判据列不改写)

| # | 断言 | 判据 |
|---|---|---|
| 1 | 真挂起 | 宿主返回未决 Promise → `runMain` 返回 `{paused:true, reason.kind:'host-await'}` 且**帧保留** |
| 2 | 真恢复 | 宿主 resolve 后 `resumeWith(v)` → 程序跑完,输出与"宿主同步返回 v"**逐字一致** |
| 3 | 多轮挂起 | 同一程序挂起 ≥3 次仍正确(证明不是一次性) |
| 4 | 无重放 | 宿主端口**每个挂起点只被调用一次**(计数断言) |
| 5 | `M4019` | `--host` 缺端口 → M4019 exit 101,消息逐字 |
| 6 | `M4020` | 宿主永不 resolve(测试用上限注入)→ M4020 exit 101,消息逐字 |
| 7 | `M4021` | `--tree` 跑含 `host fn` 的程序 → 具名拒绝,消息逐字 |
| 8 | wasm / cc / AOT | strict exit 2 + reason;cc `C1 不支持该程序形态: host fn`;build 无 bytecode |
| 9 | 零回归 | 无 `host fn` 的程序:全量 2124 全绿、字节码 sha 不变、6 程序 A/B 逐字 |
| 10 | 白名单 | 非法参数/返回类型 → M3002;`host fn` 带契约 → 拒绝 |
| 11 | 归一 | 窄型返回经 `await` 仍归一(`host fn f() -> u8` + `await f() + 100u8` → M4002) |
| 12 | 单挂起点 | 两个并发未决 → 第二个不得静默排队(须具名拒绝或确定性串行,二选一写进 ADR) |

### 10.2 第 6 条的形态变更(必须裁决,不能留成假绿)

**第 6 条(原:`宿主永不 resolve` → M4020)。** 该形态**不可达**:第一次挂起后程序不再执行,没有第二次挂起可计数;驱动停在 `await` 上,`--max-ms` 也不推进(§8.2 代价 ⑤)。替换判据:

> 注入小上限(如 3)+ 宿主端口**每次 resolve** → 程序第 4 次挂起时 `M4020` exit 101,消息逐字。

替换不改"必须具名、必须可测"这个要求,只换可达的形态。"永不 resolve" 的落点改为 §8.2 代价 ⑤ 的诚实登记(进程停住,无诊断)。plan §17.5 第 6 行的文字需同步一行(主笔裁决)。

> 第 11 条(窄型归一)**不需要**形态变更:白名单含整型族(§4.4),`host fn f() -> u8` + `await f() + 100u8` → `M4002` 按原判据可构造。

---

## 11. 实现回填

> 本节由实施完成后回填;§1–§10 保持决策时的原貌(仅 §5.1 补 `M4024`、§6.1 补实施确认两处同步),以下为最终字段与实测结果。

| 项 | 回填 |
|---|---|
| 挂起原因结构最终字段 | **已实施**:`{ kind:'host-await', fn, reqId, args, span, stack }` —— 比 §5.4 的合同形状多两个诊断字段(`span` = `await` 表达式,`stack` = 挂起时 `callStack` 快照;驱动在 fallback 派发/兜底 `M4019` 时透传,使驱动侧诊断与引擎自己发射的码同质量)。`reqId` 由 `hostReqSeq` 单调递增分配,同一挂起点不重发;`args` 是**已编组**的 JS 实参(出向表 §6.4)。挂起态簿记零展开(帧 / `valueStack` / `depth` / `callStack` / 授权活指针 / `asyncFrames` / `syncScopeStack` / `scopeBase` 全保留);`resumeWith` 成功后 `pauseReason` / `hostPending` / `pendingPromise` 同时清空。 |
| 第二个未决的处置(拒绝/串行) | **已按 §5.6 落地 = 具名拒绝 `M4023[host-multi-pending]`,派发前判定。** `hostDispatch` 第一步检查 `this.hostPending`,命中即抛(`span` = 调用表达式),**尚未调用宿主函数** → 第二个端口的宿主调用计数 = **0**(实测:`let f = a(1); let g = b(2);` 且两个端口都返回未决 Promise → `b` 触发 M4023 exit 101,消息逐字见 `docs/diagnostics.md`)。不排队、不并发、不静默覆盖。 |
| 宿主抛错的码(复用 M4019 / 新码) | **已按 §6.3 落地 = 新码 `M4022[host-protocol-error]`**。登记:`src/diag.js` CODES ✅、`docs/diagnostics.md` ✅、`tests/run.mjs` §129(测试波次 W3-A,本轮文档波次不改测试文件)。分层同 §6.1:**加载失败 exit 1**(`--host 无法加载宿主模块 "…": …`);**默认导出非对象** → `M4022`(`not-object: --host 模块的默认导出必须是对象(得到 <类型>)`);**端口抛错 / 返回不符** → `M4022`(`throw <消息>` / `bad-return` / `bad-int` / `bad-str` / `bad-bool`),exit 101。 |
| `i64` 编组(BigInt/Number) | **已按 §6.4 落地**:整型通道出向**原样**(安全范围内 JS `number`,超出 2^53−1 为 `BigInt`);入向接受安全整数 `number` 与 `BigInt` → `V.int` 归一 → 按声明宽度 `normBindValue`(越界 `M4002`)。实测:宿主收 `BigInt`、返回 `BigInt` 给 `-> i64` 往返一致;`host fn f() -> u8` 注入 `300` → `M4002`(`整数溢出:300 超出 i8u 范围(绑定归一)`);注入 `200` 后 `200u8 + 100u8` → `M4002`(算术 `fits` 门,证明窄型标签真的被注入值携带)。 |
| 各引擎实测结果 | **五腿(2026-12-09,v1.21.0 工作树)**:· **VM** = 真实执行,真挂起/真恢复(`runMain` **1ms** 返回、宿主 Promise **40ms** 后才 resolve,`MING_HOST_TRACE=1` 的 suspend 行早于 resume 行 = 真让出非忙等;挂起/恢复 **100001 轮**跑到真 `M4020`;零重放 `calls=[["tick",1],["tick",2],["tick",3]]`、`reqId` 唯一);· **tree** = `M4021[host-vm-only]: 宿主端口需要真正的挂起/恢复:tree 引擎无法让出;请用 VM 引擎`(exit 101,程序级前置);· **wasm** = `--strict-wasm` **exit 2** + `程序含 host fn:wasm 不支持宿主端口挂起(ADR-030 §7)`(host 判据在 async 之前);· **C(`ming cc`)** = 发射期 `C1 不支持该程序形态: host fn`(exit 1,不产 C 产物;同样在 async 之前);· **AOT(`ming build`)** = **源码模式**(无 `app.bytecode.json`;`host fn` 签名自带 async 效果,`usesAsync` 声明位命中)。零回归:6 程序 × 4 腿 **24/24** 逐字、字节码 sha **6/6** 同、AOT sha 同、`MING_TRACE` **151 行**同、`--groups` **4 组/128 节**。 |
