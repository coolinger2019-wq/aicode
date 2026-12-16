# ADR-034: 分配可观测(`--mem-report` / `MING_ALLOC_TRACE`)——只读观测既有配额计数

> **状态**:**提案(未实施,零实现改动)** —— 本 ADR 只定接口与计数口径,`src/`、`bin/` 保持基线原样。实现归后续版本。
> **决策日期**:2026-12-16 · **本版修订**:2026-12-16(按 `reviewer-adr034` REQUEST_CHANGES 修订:MAJOR-1 wasm 口径与跨引擎分歧、MAJOR-2 tools prebuilt 顺序 + 8 项 MINOR)
> **决策基线**:v1.26.0(基线 2306 项回归全绿)+ 已合入工作树的 B1(`explain`/`effects` / LSP hover)改动;B1 合入后当前全量 2330 项
> **授权来源**:`plan.md` §23.5 Wave 2 **B2**(`--mem-report` 或 `MING_ALLOC_TRACE=1`:按分配点 top-N、峰值、失败位置;与 `--max-alloc` 同一套计数口径;固定程序报告稳定、不影响正常输出)
> **对照**:`plan.md` §23.1–§23.3 pomarlang 对照(`#alloc` / `POMAR_MEMREPORT` / `--memtrace`)· 已有观测先例:`MING_STATS=1`(`bin/ming.js:255–290`,当前行号见下)
> **决策依赖的现存契约**:`src/interp.js:3972–3978`(`chargeAllocBytes`)· `docs/diagnostics.md:109–110`(M4011/M4012)· `GUIDE.md:1498–1499`(资源门禁口径与缺省值)· `docs/stability-contract.md` P5
> **立场**:**只读观测**。不新增语法(`#alloc`/arena 不引入,§23.4 已裁决不采纳)、不改变分配计费口径、不改变配额判定、不新增诊断码、不改变默认输出/退出码。**行号均以当前工作树为准**;〔实测〕= 在临时目录跑出的行为(夹具见 §8)。
> **行号基线(当前工作树;B1 合入后)**:`bin/ming.js` — usage `108`、`parseArgs` `146–192`(布尔旗标 `171–180`)、`emitRunStats` `272–290`(`alloc` 读 `285`)、`HOST_IRRELEVANT_CMDS` `318`、`--host` 守卫 `2713–2716`、`cmdRun` `492`、`interpOpts` `560–566`、发射点 `601/638/655/667`、`toolArtifactToPrebuilt` `1870`(VMInterp 选项 `1884–1891`)、`tryToolRun` `1955–1982`(调 `cmdRun` 于 `1967/1977`)、`cmdTools` `1984–2007`(`2004/2006`)、`main` 的 `run` 分支 `2724`、build 的 launcher 生成 `2172–2222`;`tests/run.mjs` 的 `PAR_GROUPS` `212`。实现时以**函数名/旗标锚点**定位,不依赖绝对行号。

---

## 1. 背景与问题

### 1.1 Pomar 的对照面(二手证据:`plan.md` §23.1/§23.2)

- Pomar 把分配做成**调用点可见的原语**:`#alloc` 在调用/写入点可 grep;热循环跑在固定 cap 的 arena/heap;提供 `POMAR_MEMREPORT` / `--memtrace`(`plan.md:1867–1869`)。
- 事实对照的结论(`plan.md:1888`):Ming 侧只有 `--max-alloc`/`--max-steps`/`--max-ms` 配额,**无分配点可见性**;Pomar 领先。
- 短板判断(`plan.md:1907`):"读一行调用不知道它会不会 IO/分配";应"以工具/文档补足"。B2 就是这条的工具面第一步。

### 1.2 Ming 现状:只有总量,没有"分配点"

| 现状 | 源码证据 | 缺口 |
|---|---|---|
| `--max-alloc N` 只比较**一个累计数字** | `src/interp.js:1478–1479`(`maxAlloc`/`allocBytes` 初值)`3972–3978`(累加 + `> maxAlloc` 抛 M4011) | 结束/失败后只有总量;不知道分配花在哪些源码位置 |
| 失败位置只出现在 M4011 诊断(单点) | `src/interp.js:3976`(`Panic('M4011', …, span)`) | 只知道**第一个越限点**;没有"总量 top-N"、没有各点计数 |
| `MING_STATS=1` 只打一行总量 | `bin/ming.js:272–290`(`{instr,steps,deepCopy,alloc,concat,callMethod}`;`alloc` 读 `285`) | 只有 `alloc` 终值;没有按点聚合;且 tree 引擎 `alloc:null` —— **实测该缺口存在**(§1.3) |
| 无"峰值"概念 | 计数器只增不减(`src/interp.js:3974` 唯一 `+=`) | 目前可诚实定义的"峰值"只有累计计费曲线的最大值(§5.3) |
| 无任何逐分配点数据结构 | 全仓 `allocBytes` 只出现在 `src/interp.js:1479/3974/3975/3976` 与 `bin/ming.js` 的 `emitRunStats`(`alloc` 读 `285`) | 需要新增可选采集器 |

### 1.3 实测(决策日,临时目录夹具,已清理)

夹具 = §8 的无警告版(3 个分配点 / 10 次计费事件:`make(5)` 的 5 次 `xs.push` + `make(3)` 的 3 次 `xs.push` + `"ab"+"cd"` + `s.repeat(3)`;空 `VecLit` 计 0 不计入;`len`/`char_len` 不分配):

| 命令 | 结果 |
|---|---|
| `MING_STATS=1 run fixture`(VM+wasm) | `{"instr":45,"steps":129,"deepCopy":18,"alloc":24,"concat":0,"callMethod":12}` |
| 同上 `--tree` | `{"instr":null,"steps":120,"deepCopy":38,"alloc":null,...}` —— tree 的 `alloc` 为 **null**,但计费真实存在(下行) |
| `run fixture --max-alloc 5`(VM) | exit 101;诊断 `fixture:5:16: error M4011[alloc-quota-exceeded]: 内存配额超限:累计分配 6 超过上限 5` |
| `run fixture --max-alloc 11` / `--max-alloc 23` | 分别 `14:18` 累计 12、`15:21` 累计 24 |
| `run fixture --tree --max-alloc 5` | 与 VM 同位置 `5:16`、同"累计分配 6"、同 exit 101(既有 `tests/run.mjs` 的 `v32:M4011 内存配额` 用例锁定双引擎 M4011) |
| `MING_STATS=1 run strcat`(VM+wasm) | `alloc:2`;输出 `😀😀` |
| 同上 `--no-wasm` | `alloc:4`(UTF-16 长度) |
| `run strcat --max-alloc 3`(VM+wasm / `--no-wasm`) | 默认 exit 0;`--no-wasm`(及 `--tree`)exit 101,M4011 `累计分配 4` @ `2:14` |
| `run --json --max-alloc 1`(小夹具) | stdout 为既有 JSON(诊断 `line/col` 齐备);**stderr 为空** |

结论:

1. 计费确实只有一个累计 sink(`chargeAllocBytes`),tree 与 VM 共用;报告可直接复用这一个数字,不需要第二套计数。
2. 手工相加 `5+3+4+12=24` 与 VM 的 `alloc` 终值一致;三个分配点位置由 `--max-alloc` 触发确认:5:16 / 14:18 / 15:21。
3. tree 的 `MING_STATS.alloc:null` 是**既有观测缺口**(不影响配额判定),本 ADR 不顺手改它(未决 Q4)。
4. **配额计数本身已有跨引擎输入面分歧**(非本 ADR 引入):wasm `str_cat` 按 Unicode 码点计费、interp 按 UTF-16;模块 `const` 编译期求值入 VM const 池不计费、tree 计费(§3.2.1)。所以"报告与各引擎自身 `--max-alloc` 同源"成立,但**不能承诺三引擎数值相同**——这与 `plan.md` §23.5 B2 验收语中的"三引擎计数口径要对齐"存在张力,必须显式交维护者裁决(§2.3、§7 Q1)。

---

## 2. 目标 / 非目标

### 2.1 目标

1. 运行结束后,按**分配点**报告:每个点的计费总量、事件次数、最大单次;按总量降序取 top-N;总分配、上限、峰值、事件数、分配点数。
2. 报告与**本引擎**的 `--max-alloc` **同一计数口径、同一计数器**(`allocBytes`)、**同一失败位置**(`span`);M4011 时给出越限点与尝试累计值。
3. **只读**:默认关闭时零输出、零行为变化;开启时 stdout、退出码、panic 消息/位置、既有诊断与 `--json` 输出逐字不变(只有 stderr 多出报告)。
4. **确定性**:同一程序、同一引擎、同一组输入与旗标(含 `--no-opt`)重复运行,报告逐字节相同;不含时间/随机/pid/`ms`。
5. 如实地登记口径与范围:计费单位(非字节、非 RSS)、**已知跨引擎数值分歧**、死代码边界、C 后端不支持、worker/test/eval 不计入、build 产物不支持。

### 2.2 非目标(本 ADR 明确不做)

| 不做 | 理由/去向 |
|---|---|
| `#alloc` 语法、arena、`own` | `plan.md` §23.4 已裁决不采纳/另立 ADR(B4) |
| 实时逐事件 trace(`--memtrace` 式流) | 输出量与耗时随事件数爆炸,且与 `--max-ms` 计时互相干扰;聚合报告已满足 B2(候选 D 被否,§4.1) |
| 真实 RSS / 存活堆峰值 / GC 统计 | 现行配额模型**没有 free 记账**,无法从 `allocBytes` 推出存活量;RSS 需独立采样机制(未决 Q5) |
| **修任何既有配额计数分歧**(wasm `str_cat` 码点 vs UTF-16、模块 `const` 池、其它) | 会移动 `--max-alloc`/M4011 边界 = 行为/语义面变更;切到 `plan.md` §23.5 B2 的"三引擎计数口径对齐"须维护者另裁(§2.3、§7 Q1) |
| C 后端(`ming cc`)计数 | C 后端没有累计分配计数器(全仓 `maxAlloc` 只出现在 interp/vm/bin,`cbackend.js` 只有 malloc 失败复用 M4011:`src/cbackend.js:2228–2233`) |
| `ming test` 报告 | 每个 test 是独立子 `Interp`(`src/interp.js:1974`、`src/vm.js:802`);v1 明确不支持并具名拒绝,另案(Q2) |
| worker 聚合(`proc`/`sync`/`serve`/`eval`) | 每个 worker/内层 Interp 有独立计数器且只回传值(`src/interp.js:4200–4201`);v1 报告只覆盖主线程 `Interp`,如实登记(§3.4) |
| `ming build` 产物(`dist/ming-app.mjs`)内报告 | launcher 是独立生成运行时(`bin/ming.js:2172–2222`):**不生成报告、不识别 `--mem-report`(该 token 按既有 argv 透传规则成为程序参数);仅对 `MING_ALLOC_TRACE=1` 做具名 stderr 提示**;v1 明确不支持(不假装、不静默吞,§5.1) |
| 新增诊断码 / 改 M4011/M4012 文本 | 不新增码;文案不变;报告只走 stderr |
| 改 `--json` stdout schema | 报告只走 stderr;不向 run `--json` 加字段(§5.5) |

### 2.3 需要维护者裁决的验收口径(显式摆出)

> `plan.md` §23.5 Wave 2 B2 的验收写的是 **"与 --max-alloc 同一套计数口径"** 且 **"三引擎计数口径要对齐(既有 chargeAllocBytes 已有)"**。
> 现实(**reviewer 复核 + 本 ADR 实测**,§3.2.1):既有配额计数本身存在已登记的输入面分歧——
> ① wasm `str_cat` 按 Unicode 码点计费 vs interp 按 UTF-16 长度(非 BMP 字符差 1/字符);
> ② 模块 `const` 编译期求值进 VM const 池不经运行时计费,而 tree 按求值路径计费(`GUIDE.md:1468` #77、`GUIDE.md:2359`)。
> 本 ADR 的范围是"**观测既有计数**",因此裁决为:报告与**所选引擎自身**的 `--max-alloc` 同源、同计数、同失败位置,**不承诺三引擎数值相同**;已知分歧原样反映在报告里(例如同一程序 `strcat` 的 `total`:默认引擎 2、`--no-wasm`/`--tree` 4)。
> **请维护者二选一**:(i) 接受"逐引擎观测 + 已登记分歧",把 B2 验收改为"报告与各引擎自身配额同源、确定性、不动语义";或 (ii) 把"计数口径对齐"作为 B2 前置单独立项(会移动配额边界,属行为变更,需另案与回归)。见 §7 Q1。

---

## 3. 现状勘察:计费口径与全部计费点

### 3.1 单一计费 sink(数据在哪里收集)

〔源码确认〕`src/interp.js:3972–3978`:

```js
chargeAllocBytes(n, span) {
  if (n <= 0) return;
  this.allocBytes += n;
  if (this.allocBytes > this.maxAlloc) {
    throw new Panic('M4011', `内存配额超限:累计分配 ${this.allocBytes} 超过上限 ${this.maxAlloc}(用 --max-alloc 调整)`, span);
  }
}
```

- 定义在基类 `Interp`;`VMInterp extends Interp`,tree 与 VM 都经过它。
- **`allocBytes` 的唯一修改点就是 3974 行**(全仓 `rg -n allocBytes src bin` 只命中 `interp.js:1479/3974/3975/3976` 与 `bin/ming.js` 的 `emitRunStats` 读取处)。因此"给 sink 加采集器"即可覆盖**全部**计费,不需要改各调用点,也不会出现报告与配额漂移。
- `M4011` 在 JS 运行时也只有这一个发射点(`interp.js:3976`);`cbackend.js:2228–2233` 的 `std.mem.alloc` malloc NULL 复用 M4011 是 C 后端独立路径,不在本报告范围。
- **不是单一调用点**:共有 **30 处调用**(`interp.js` 25 个调用 + 1 个定义 = 26 处匹配;`vm.js` 5 个调用 + 1 处注释 = 6 处匹配;`rg -c 'chargeAllocBytes\(' src/interp.js src/vm.js` → 26 / 6)。全部清单见下表——采集器只需挂在 sink 上,**不要**逐点埋。

### 3.2 全部计费点(行号证据)

**`src/interp.js` 25 个调用点(基类,双引擎共享):**

| 类别 | 行号 | 场景 | 计费额 n | span |
|---|---|---|---|---|
| 值创建 | 2741 | `VecLit` | 元素数 | 字面量 `e.span` |
| 值创建 | 2751 | `MapLit` | 条目数 | 字面量 `e.span` |
| 值创建 | 5087 | `Vec.push` | 1 | 调用 span |
| 值创建 | 5213 | `Vec.insert` | 1 | 调用 span |
| 值创建 | 5222 | `Vec.extend` | 实参元素数 | 调用 span |
| 值创建 | 5226 | `Vec.clone` | `a.length` | 调用 span |
| 值创建 | 5203 | `Vec.slice` | `e2 - s` | 调用 span |
| 值创建 | 5174 / 5184 | `Vec.map` / `Vec.filter` | 结果长度 | 调用 span |
| 值创建 | 5195 | `Vec.join` | 结果长度 | 调用 span |
| 值创建 | 5252 | `Map.set`(仅**新键**) | 1 | 调用 span |
| 值创建 | 5478 | `str + str`(`binopValues`;OP.CONCAT 插值不计费) | 左+右**UTF-16 长度** | 表达式 span |
| 值创建 | 5314 / 5320 / 5368 | `str.replace` / `str.repeat` / `str.to_bytes` | 结果长度 | 调用 span |
| 值创建 | 3537 | `std.str.join` | 结果长度 | 调用 span |
| 外部输入 | 3214 / 3487 | `io.read_line` / `io.read_to_end` | 字符数 | 调用 span |
| 外部输入 | 3236 | `fs.read_file` | stat `size` 预记账 | 调用 span |
| 外部输入 | 3256 | `fs.read_bytes` | `st.size` | 调用 span |
| 外部输入 | 3316 | `fs.read_bytes_range` | 实读字节数 | 调用 span |
| 外部输入 | 3363 | `fs.list_dir` | 条目数 | 调用 span |
| 外部输入 | 3958 | `proc.exec` | `stdout+stderr` 字符数 | 调用 span |
| 外部输入 | 4904 / 4977 | `net` http 响应体(`httpOpts`/`httpRequest`) | 响应体 UTF-16 长度 | 调用 span |

**`src/vm.js` 的 5 个调用点(2 个 wasm 导入 + 2 个 VM opcode + 1 个当前不可达 helper):**

| 行号 | 场景 | 计费额 | span | 当前可达性 |
|---|---|---|---|---|
| 349 | wasm 导入 `ming_alloc`:str/Map 字面量、`str_cat` 记账等 | wasm 传入的 n | `spans[spanIdx] ?? null` | ✅ 可达(实测 `str_cat` 走此路) |
| 402 | wasm 导入 `ming_alloc_elem`:数值 `VecLit` | 元素数 | `spans[spanIdx] ?? null` | ✅ 可达(v0.63 起) |
| 1590 / 1600 | VM opcode `MAKEVEC` / `MAKEMAP` | 元素/条目数 | `this.spanOf(frame, ins)` | ✅ 可达(VM/回落段) |
| 847 | `mingAllocRaw(n, charge=true)`;当前唯一 `charge=true` 调用方是 `ming_grow:361` | 字节数 | **`null`** | ❌ **当前不可达**(死代码,见下) |

**wasm `push`/`ming_grow` 是死代码,不是活跃计费点(MAJOR-1 更正):**

- `compilePtrPush`(`src/wasm.js:2407`)、`compileContainerMethod`(`2477`)、`compileContainerVoidStmt`(`2495`)、`growImportIdx`(`2467`)在 `wasm.js` **只有定义、无任何调用点**(`rg` 核实;`growImportIdx` 只被 `compilePtrPush` 内部引用,而后者无调用者)。
- `ming_grow` 只有:导入声明(`src/wasm.js:106`)、宿主 stub(`src/vm.js:356`)、死 emitter。覆盖基线登记 `ming_grow` 被资格门槛/发射期 REJECT 挡住(`docs/coverage-baseline.md:172`、`:183`、`:196`:"`vec_push_i64`/`vec_push_f64`/`ming_grow`…push/`.len()` 形态发射期 REJECT「非直接调用」")。
- 因此**不能**得出"默认引擎某些 push 路径数值与 tree 不同"的结论;本 ADR 撤回该说法。`mingAllocRaw(n,true)` 当前只会经死路径/未来代码直调到达;若将来接回 wasm push/grow,须同时裁决 span(现为 null)与字节口径(历史 latent 登记处:`docs/plan.md:508`,§4.4.4 第 1 项;`plan` 另有"计费不变"的复述,不是 latent 登记处)。
- 结论:**当前活跃的 wasm 计费点 = `vm.js:349/402` + VM opcode `1590/1600`**;`ming_grow` 及 `847` 登记为死路径,报告不会看到它们。

**不要漏掉的三个边界:**

1. `n <= 0` 直接返回(`interp.js:3973`)——**零长度分配不计费也不记事件**(如空 `VecLit`)。
2. `span` 可为 `null`/缺失(防御面):活跃路径(`vm.js:349/402` 的 `spans[spanIdx] ?? null`、`1590/1600` 的 `spanOf`)通常带位置,但不保证;宿主导入/未来代码可能无位置。报告保留 `<unknown>` 桶(`file:null,line:0,col:0`),**测试用进程内直接调用 `chargeAllocBytes(1, null)` 验证**(§6.2 #6),不依赖当前不可达的 wasm 路径。
3. **真实可达的跨引擎数值分歧(必须登记,见 §3.2.1)**。

#### 3.2.1 已知跨引擎数值分歧(报告如实反映,不补偿、不承诺跨引擎相等)

| 分歧 | wasm/VM+wasm 口径 | tree / VM(no-wasm)口径 | 登记处 | 实测 |
|---|---|---|---|---|
| `str + str` / wasm `str_cat` | 计 `str_len(l)+str_len(r)` — **Unicode 码点数**(`wasm.js:1886–1888` 注释;`1898–1904` 发射 `str_len` 求和 → `ming_alloc`) | `binopValues` 计 `l.v.length + r.v.length` — **UTF-16 长度**(`interp.js:5478`) | `docs/plan.md:2495`(#48)、`:485`;`GUIDE.md:2811`(BMP 差异登记) | `cat("😀","😀")`:默认 `MING_STATS.alloc=2`;`--no-wasm` `alloc=4`;`--max-alloc 3`:默认 exit 0,`--no-wasm`/`--tree` exit 101 M4011 累计 4 @2:14 |
| 模块 `const` 编译期求值(含字符串拼接) | 进 VM const 池,**不经运行时计费** → 严格配额下可 exit 0 | tree 按求值路径计费 → 可 M4011 | `GUIDE.md:1468`(#77)、`GUIDE.md:2359`(§19 已知口径) | 文档登记(既有已知口径) |

说明:
- `str_cat` 在 BMP 内(码点 = UTF-16 长度)一致;代理对/emoji 等星面字符每字符差 1。嵌套拼接中间结果与 tree/VM 一样逐笔计费。
- 这两项是**既有配额计数的口径差异**,不是本报告引入的;报告与"所选引擎自身的 `--max-alloc`"同源,因此报告忠实呈现该引擎的数值(例如 `strcat` 夹具:默认引擎报告 `total=2`,`--no-wasm`/`--tree` 报告 `total=4`)。语义合同(输出/退出码/panic,以及配额敏感程序的行为)不由本 ADR 改变。
- 除上述已登记项外,不排除还有其它输入面差异;**不承诺任何跨引擎数值相等**。是否对齐见 §2.3 / §7 Q1。

### 3.3 计数单位与口径(报告必须原样继承)

来自 `src/interp.js:3967–3971` 注释与 `GUIDE.md:1498`、`docs/diagnostics.md:109`:

- 计费 = **值创建**(Vec/Map 元素 + str 字符等)+ **外部输入边界**(fs/stdin/proc/net 结果);派生值(`deepCopy`/`json.parse`/`re.*`/wasm 参数搬运/插值)不重复计费。
- **单位是混合"配额单位"**:Vec/Map 按元素、str 按 UTF-16 字符(wasm `str_cat` 例外,见 §3.2.1)、文件按字节、目录按条目。报告写 `unit:"quota"`,**不是字节、不是 RSS**;不得在文档或输出里称 "memory bytes"。
- 现行 `allocBytes` 是单调累计值(无 free 记账);"峰值"只能是累计计费最大值(§5.3)。
- 报告数值还随优化/引擎旗标变化(如 `--no-opt` 可能改变计费边界;`GUIDE.md:1501`),所以"确定性"限于**同程序+同引擎+同组旗标/输入**。

### 3.4 采集范围边界(如实登记)

| 执行面 | 是否计入主报告 | 证据 |
|---|---|---|
| tree 引擎 | ✅ 同 sink | `interp.js:3972` 基类;实测 `--tree --max-alloc 5` 报 `累计分配 6` |
| VM(no-wasm) | ✅ | `MAKEVEC/MAKEMAP`(`vm.js:1590/1600`)+ 基类点 |
| VM+wasm 执行段 | ✅ 宿主侧导入计费(`vm.js:349/402`);**已知输入面分歧见 §3.2.1** | `vm.js:345–404`、`wasm.js:1545–1580`、`1883–1904` |
| wasm `push`/`ming_grow` | ❌ 不进报告(当前无调用点/资格 REJECT;非活跃计费点) | `wasm.js:106/2407/2467/2477/2495`;`vm.js:356/847`;`docs/coverage-baseline.md:172/183/196` |
| C 后端 `ming cc` | ❌ 不支持:无累计计数器 | `cbackend.js:2228–2233`;`maxAlloc` 不在 cbackend |
| `test` 子实例 | ❌ v1 不计入且具名拒绝 `--mem-report`;子 `Interp` 自带计数器 | `interp.js:1974`、`vm.js:802` |
| `sync.spawn` / `spawn_all` / `serve` worker | ❌ 不聚合:子 worker 各自 `new VMInterp` 并继承 `maxAlloc`,只回传 wire 值;worker 内 M4011 以错误链返回父层,但**不进主 `failure`** | `interp.js:4072/4122/4517`(传 `maxAlloc`)、`4195`(子 `VMInterp`)、`4200–4201`(只回 `{ok,value}`) |
| `std.eval` 内层解释器 | ❌ 不聚合:独立 `new Interp` 继承 `maxAlloc`;内层 M4011 转 Err,不进主 `failure` | `interp.js:5665–5670`、`5677–5680` |
| 宿主 `--host` 端口内部 JS 内存 | ❌ 不统计(仅宿主返回/外部输入边界按既有规则计费) | 计费口径 `GUIDE.md:1498` |
| 进程外(`proc.exec` 子进程) | ❌ 只计返回的 `stdout+stderr` 字符数(父侧边界);且 `cp.execFile` 未覆盖 `env` → **继承 `MING_ALLOC_TRACE`**(风险,§6.3) | `interp.js:3911`(cp.execFile 无 `env` 选项)、`3958` |
| `ming build` 产物 / `dist/ming-app.mjs` | ❌ 不生成报告:launcher 独立生成,不识别 `--mem-report`(当**程序参数**透传,`bin/ming.js:2202–2204`);仅对 `MING_ALLOC_TRACE=1` 给具名提示 | `bin/ming.js:2172–2222`、`2202–2204` |

> 结论:**报告是"主线程 `Interp` 实例的配额计数视图",且是该引擎自身口径的视图**。worker/test/eval/build 的分配不会出现在主报告里——v1 事实边界,不假装全进程覆盖。

---

## 4. 候选方案与裁决

### 4.1 对外接口候选

| 候选 | 形态 | 优点 | 缺点 | 裁决 |
|---|---|---|---|---|
| **A(入选)** | `ming run --mem-report` **加**等价环境别名 `MING_ALLOC_TRACE=1` | 显式旗标 + CI/工具无需改参即可开(MING_STATS 先例);报告只在结束打一次 | 多一个入口要登记;env 会被子进程继承(§6.3 风险) | ✅ **采纳** |
| B | 扩展 `MING_STATS=1` 的现有单行 JSON(加 `alloc_sites` 等) | 少一个旗标 | `MING_STATS` 是性能观测摘要,消费方/语义不同;大对象塞进一行会改变既有观测输出;无按需开关 | ❌ 否 |
| C | 只加 env `MING_ALLOC_TRACE=1`,不提供旗标 | 与 MING_STATS 对称 | 显式性差、`--help` 看不到 | ❌ 否(并作 A 的别名) |
| D | 实时逐事件 trace(`--memtrace`)写 stderr/文件 | 能看到时间序 | 输出量 O(events)、与 `--max-ms` 互相干扰、worker 时序不可控;非 B2 要求 | ❌ 否(留作未来) |

**A 的范围(正允许表)**:`run`,以及共用 `cmdRun` 的 **`tools <存在的工具>` 执行路径**(`bin/ming.js:2724` 与 `1967/1977/2004/2006`;与 MING_STATS 同一发射路径)。其余显式传 `--mem-report` **一律具名拒绝 exit 1**(不照抄只列 8 个命令的 `HOST_IRRELEVANT_CMDS:318`,否则会漏 `fmt/doc/lsp/repl/version/init/bridge/explain/effects` 等——见 §5.1)。

### 4.2 数据收集候选

| 候选 | 做法 | 裁决 |
|---|---|---|
| **sink 采集(入选)** | 在 `chargeAllocBytes` 内,`allocTrace` 开启时把 `n` 记入该 `file,line,col` 的聚合项(`alloc`/`count`/`max_single`),并更新 `events`/`peak`/越限 `failure` | ✅ 单点、与配额同源、永不漂移;代价只是开关判断 |
| 30 个调用点逐个埋点(带类别标签) | 每处传 `label` | ❌ 需改 30 处 + wasm 导入,遗漏即静默漏报;标签不是 B2 必需(未决 Q7) |
| V8 heap / inspector 采样 | 报告 RSS/存活堆 | ❌ 与 `--max-alloc` 计数口径无关、非确定性、Node 实现细节;非目标 |

**决策**:只改 sink。报告位置键 = `span.file` + `span.line` + `span.col`(同一展示路径,与诊断渲染的 `file:line:col` 一致);`span` 缺失 → `file:null,line:0,col:0`(文本 `<unknown>`,单独成桶)。

### 4.3 一句话裁决

**用新旗标 `--mem-report`(env `MING_ALLOC_TRACE=1` 等价),在唯一 sink `chargeAllocBytes` 上做可选聚合,运行结束向 stderr 输出确定性汇总;`--json` 时 stderr 为一行 JSON;stdout/退出码/既有 `--json` 字段零变化;tree/VM+wasm 支持(与各引擎自身配额同源,已知输入面分歧如实标注、不承诺跨引擎数值相同),C 后端/test/worker/build 产物不支持并登记。**

---

## 5. 提案接口规格

### 5.1 开关与作用域(正允许表)

```
ming run <file.ming> --mem-report
MING_ALLOC_TRACE=1 ming run <file.ming>
ming tools <tool> ... --mem-report        # 共用 cmdRun,同样支持
```

- 判定谓词(唯一):`allocReportOn(flags) = flags.has('mem-report') || process.env.MING_ALLOC_TRACE === '1'`(env 只认精确 `'1'`,与 MING_STATS 同款)。**只由 `cmdRun` 入口计算一次**(`const memReport = allocReportOn(flags)`),并用于:非 prebuilt 的 `interpOpts.allocTrace`、prebuilt 的 trace 初始化、以及发射判断——**不允许构造与发射各读一次 env**。
- `--mem-report` 是布尔旗标(自动进 `flags`,`bin/ming.js:146–192` 的解析无需改;用法块 `108` 增补)。
- **显式旗标的处理(正允许表;不是"黑名单式拒绝")**:
  - 接受:`cmd === 'run'`(**有无文件参数均可**)——无文件时 `main` 的 `projectEntry` 向上找 `ming.toml` 并取 `entry` 运行(`bin/ming.js:1483–1498`;`main:2720` 调 `projectEntry('run', rest, …)`、`2724` 调 `cmdRun`),仅当项目与文件都解析不到时才走既有 `run 需要一个 .ming 文件` 错误。**不要**写成 `cmd === 'run' && rest.length > 0`——那会错误拒绝项目模式 `ming run --mem-report`。另接受 `tools <存在的工具>` 且非列表模式。
  - 拒绝:**采用既有 `fail(msg, json)` 口径**(`bin/ming.js:1460–1464`):文本模式把消息写 stderr;`--json` 模式写 stdout 一行 `{"ok":false,"error":"…"}`;两者 exit 1。不新造协议(与 `--host` 守卫 `2713–2716`、doctor 未知旗标 `2366` 同款);守卫调用 `fail(msg, flags.has('json'))`。拒绝面:`check`/`test`/`build`/`cc`/`doctor`/`api`/`explain`/`effects`/`fmt`/`doc`/`lsp`/`repl`/`bridge`/`init`,以及 `help`/`--help`/`-h`/`version`/`--version`。**必须在 `main` 的 help/version 早退(`2705–2712`)之前判定**——否则 `ming version --mem-report` 会静默吞旗标。消息示例:`--mem-report 只用于执行程序:ming run <file> 或 ming tools <tool>(<cmd> 不执行程序,请去掉该旗标)`。
  - `ming tools --list` / `list` / 无参数:`cmdTools` 在列表/用法输出(`1989–1992`)前判定,显式旗标 → 具名拒绝 exit 1(不执行程序,不给空报告)。
  - `ming tools <未知工具>`:保持既有"未知工具"exit 1(不生成报告;旗标不使错误路径变成功)。
  - `MING_ALLOC_TRACE=1` 是环境量,无法按命令拒绝:只在 `cmdRun` 读取,故非 `run`/`tools` 路径静默无效(与 MING_STATS 同款);`tools --list` 也不读 env。文档写明:`MING_ALLOC_TRACE` 只影响实际执行程序的 `run`/`tools <tool>` 路径。
- `ming build` 与产物 launcher:显式 `ming build --mem-report` 走正允许表拒绝(`fail` 口径,exit 1)。**产物 launcher 不生成报告,也不把 `--mem-report` 当 CLI 旗标**:launcher 把 `process.argv.slice(2)` 去掉首个 `--` 后原样交给 `vm.runMain(pargs)`(`bin/ming.js:2202–2204`),因此 `--mem-report` 按既有规则作为**程序参数**透传(不是被静默吞掉的 CLI 选项,也不生成报告;与 launcher 无 CLI 旗标的既有设计一致)。为不静默吞**环境开关**:v1 在生成的 `ming-app.mjs`(`bin/ming.js:2172–2222`)加一行前置检查——`process.env.MING_ALLOC_TRACE === '1'` 时向 stderr 写具名提示(如 `MING_ALLOC_TRACE 不适用于 ming build 产物:launcher 不生成分配报告`),**不改变退出码/程序输出**;测试锁定该提示存在、`--mem-report` 按程序参数透传且产物行为不变。
- **环境别名通过子进程继承的风险**:`proc.exec` 的 `cp.execFile` 未传 `env`(`src/interp.js:3911`),`MING_ALLOC_TRACE=1` 会被子进程继承;若子进程是 `ming run`,其报告写入子进程 stderr,会进入父程序 `Result` 的 stderr 字符串,改变程序可见输出。缓解:v1 在 GUIDE 明确建议**用 `--mem-report` 旗标**而非全局 env,并登记该继承行为;是否在 `proc.exec` 子进程剥离该 env 属独立行为变更(未决 Q8)。

### 5.2 输出位置与形态

- **总是 stderr**;stdout 什么都不加;退出码不变。
- 不带 `--json`:人读多行文本(以源位置定位)。
- 带 `--json`:stderr 一行紧凑 JSON(与 MING_STATS 同款一行;报告对象本身即可,不包外层 `mem_report` 键,因为它在独立 stderr 流上);run 的 stdout JSON **完全不动**。
- 发射顺序:既有诊断(stderr)→ 分配报告(stderr)→ `MING_STATS` 行(若同时开,保持在最后)。成功路径无诊断,先报告后 MING_STATS。这样既有断言"诊断首行 = M4011 首行"与 MING_STATS 的既有位置都不动。**"stderr 恰好一行 JSON"只在未同时开 `MING_STATS` 时成立;同开时是两行(报告在前、MING_STATS 在后),各自可解析。**

**人读形式(以 §8 夹具为例;实现后应逐字匹配,字段固定、文案可微调并登记 GUIDE)**:

```
内存报告(单位=配额单位,非字节/非 RSS):合计 24 / 上限 268435456;峰值 24;事件 10;分配点 3(列出 3)
  12  <路径>/fixture.ming:15:21  (1 次,单次最大 12)
  8   <路径>/fixture.ming:5:16   (8 次,单次最大 1)
  4   <路径>/fixture.ming:14:18  (1 次,单次最大 4)
```

同上加 `--max-alloc 23` 时(失败位置 = 15:21,累计尝试 24):多一行
`失败位置: <路径>/fixture.ming:15:21 (M4011;累计尝试 24 > 上限 23)`。
(三个位置均已用 `--max-alloc` 实测确认:5:16 / 14:18 / 15:21;`<路径>` 为 `span.file` 原样。)

**JSON 字段(1 行;同一夹具的期望值)**:

```json
{
  "version": 1,
  "engine": "vm",
  "wasm": true,
  "unit": "quota",
  "total": 24,
  "limit": 268435456,
  "peak": 24,
  "events": 10,
  "total_sites": 3,
  "omitted_sites": 0,
  "top_n": 20,
  "sites": [
    {"file": "<路径>/fixture.ming", "line": 15, "col": 21, "alloc": 12, "count": 1, "max_single": 12},
    {"file": "<路径>/fixture.ming", "line": 5, "col": 16, "alloc": 8, "count": 8, "max_single": 1},
    {"file": "<路径>/fixture.ming", "line": 14, "col": 18, "alloc": 4, "count": 1, "max_single": 4}
  ],
  "failure": null
}
```

字段定义:

| 字段 | 类型 | 含义 |
|---|---|---|
| `version` | int | schema 版本,首版为 `1`;只增字段不改语义 |
| `engine` | `"tree"` \| `"vm"` | 与 run `--json` 的 `engine` 同口径(`flags.has('tree')`) |
| `wasm` | bool | 与 run `--json` 的 `wasm` 同口径(**层已启用**,非逐函数执行声明;`--tree`/`--no-wasm` 为 false) |
| `unit` | `"quota"` | 计费单位是既有配额单位(混合,非字节、非 RSS) |
| `total` | int | `allocBytes` 终值(完成时 = 本次计费总量;M4011 时为越限后的尝试累计值) |
| `limit` | int \| null | `maxAlloc`;非有限值 → `null`(JSON 无 Infinity) |
| `peak` | int | 累计计费最大观测值;现行模型单调 → 成功时等于 `total`、越限时等于 `total`(= 尝试值)。**不是 RSS/存活量** |
| `events` | int | 发生的计费事件数(`n>0` 且被记录的 `chargeAllocBytes` 调用次数) |
| `total_sites` | int | 不同分配点的总数 |
| `top_n` | int | **固定 20**(v1 规格的一部分;不是未决项) |
| `omitted_sites` | int | 未列出的分配点数 = `max(0, total_sites - sites.length)` |
| `sites[]` | array | 按 §5.3 全序取前 20;字段 `file`(str\|null)、`line`、`col`、`alloc`(该点累计 n)、`count`(次数)、`max_single`(该点单次最大 n) |
| `failure` | object\|null | **主 `Interp` 实例**的 M4011 越限:`{code:"M4011", file, line, col, attempted, limit}`;否则 `null`(含 M4012/其它 panic,以及 worker/eval 内层的 M4011) |

### 5.3 聚合、排序与"峰值/失败位置"定义

- 聚合键:`span.file ?? null` + `line ?? 0` + `col ?? 0`;只有 `n>0` 的计费事件进聚合(与 `allocBytes` 的 `n<=0` 早退同口径)。
- 排序全序(**不得用 localeCompare**——locale 会漂移):
  1. `alloc` 降序;2. `count` 降序;3. `file` 码元升序(`null` 排最后);4. `line` 升序;5. `col` 升序。
- **峰值**:`trace.peak = max(trace.peak, allocBytes)`(每次计费后);当前计数器单调,故 `peak == total`(成功完成的运行),越限时 `peak == attempted`。ADR 明说其局限;真正的存活峰值需要 free 记账(非目标 Q5)。
- **失败位置**:在 `chargeAllocBytes` 内、`allocBytes > maxAlloc` 判断为真时,把 `{file,line,col,attempted:this.allocBytes,limit:this.maxAlloc}` 记入 trace,**再**抛 `Panic('M4011', …, span)`。位置与 `Panic` 的 `span` 同源,因此 `failure.{file,line,col}` 逐字等于 M4011 诊断的 `file:line:col`,`attempted` 逐字等于消息里的"累计分配 N"(实测 `--max-alloc 5` → 6 与 `5:16`;`--max-alloc 23` → 24 与 `15:21`)。**只有主 `Interp` 的越限会写入 `failure`**;worker/eval 的 M4011 各自实例内部发生、不进入主报告(§3.4)。
- **报告是快照,不反向影响计数**:`allocReport()` 只读 trace 与 `allocBytes`、只做排序/切片;不得调用 `chargeAllocBytes`,不得抛给业务路径。
- **实现落点(可测试性)**:新增纯模块 `src/allocreport.js`(无副作用),导出 `ALLOC_TOP_N`(20)、`createAllocTrace()`、`recordAlloc(trace, n, span, allocBytesAfter, maxAlloc)`(聚合并更新 `events`/`peak`,越限时写 `failure`)、`finalizeAllocReport(trace, {total, limit, engine, wasm})`(排序/切片,返回纯数据对象)、`formatAllocReportText(report)`(人读渲染)。`src/interp.js` 的 `chargeAllocBytes` 只调用 `recordAlloc`;`bin/ming.js` 只做 I/O(调 `finalizeAllocReport`/`formatAllocReportText` 并写 stderr)。测试直接 `import` 该模块:**JSON 断言**用 `finalizeAllocReport(...)` 对象,**human 断言**用 `formatAllocReportText(...)` 字符串——两者分开;`<unknown>` 渲染由此可执行验证,不需要 CLI 可注入的 null-span 路径,也不需要 bin 导出内部函数。
- **发射健壮性**:`emitAllocReport` 的**构建 + 格式化 + `stderr.write` 全程**包在一个 `try/catch` 里(而不是只包构建);失败时在嵌套 try 中写一行 `内存报告生成失败: …` 到 stderr,**绝不抛给 `cmdRun` 的 catch、绝不改退出码/panic 诊断**。

### 5.4 发射点、prebuilt 初始化与退出码(精确对应当前工作树)

- **只在 `cmdRun` 的四个 `emitRunStats(interp)` 调用点之前**插入 `emitAllocReport(interp, flags, memReport, json)`(用入口算出的同一 `memReport`):

| 路径 | 行号(当前) | 报告 | 说明 |
|---|---|---|---|
| 成功返回 | `601` | ✅ | 先输出 run `--json` stdout(若 `--json`),再报告,再 MING_STATS |
| `Panic`(含 M4011/M4012) | `638` | ✅ | 先打印诊断/调用栈(或 JSON stdout),再报告;M4011 的 `failure` 已记录 |
| `RangeError`(M4005) | `655` | ✅ | 同 `emitRunStats` |
| 内部错误(exit 2) | `667` | ✅ | 同 |

- **不发射路径**(不进入执行/无可报告数据;与 MING_STATS 口径一致):`cmdRun` 入口的 `!file`(`498`)与 `--strict-wasm` 互斥失败(`499`)、check/load 失败(`501–506`)、host 加载失败/宿主违约(`518–534`)、`--strict-wasm` 回落(`542–554`)。`emitAllocReport` 不放在这些早退分支。
- **tools prebuilt 顺序(MAJOR-2 裁决,选 (b))**:
  - 核实:`toolArtifactToPrebuilt`(`bin/ming.js:1870`,VMInterp 选项 `1884–1891`)在 `tryToolRun`(`1955–1982`)里先构造;`cmdRun` 的 `prebuilt.interp` 分支(`557–558`)不经过 `interpOpts`(`560–566`)。因此"只算一次谓词"必须配合正确传递路径。
  - **采纳 (b)**:`cmdRun` 入口算一次 `memReport`;非 prebuilt 把它放进 `interpOpts.allocTrace`;prebuilt 分支则在执行前(`558` 之后、`585` 的 `try` 之前)调用 `interp.enableAllocTrace()`(幂等;若 `interp.allocTrace` 已存在则跳过)。`toolArtifactToPrebuilt` 与 `tryToolRun` **无需改签名**,构造期不执行程序(不产生计费),trace 在执行前就绪。
  - 备选 (a)(若将来发现构造期会计费):在 `cmdTools`/`tryToolRun` 只算一次谓词并传入 `cmdRun` / 挂到 prebuilt 对象上;本版不需要。
  - 测试必须覆盖 `ming tools <tool> --mem-report` 的**缓存 miss 与 hit 两条路径**(都走 `toolArtifactToPrebuilt` → prebuilt → `cmdRun`),且两份报告一致、`sites/events` 非空(§6.2 #14)。
- 退出码、panic 诊断首行、调用栈完全不变。

### 5.5 对既有契约的影响

| 契约面 | 影响 | 依据/做法 |
|---|---|---|
| 默认关闭 | **零输出、零开销面变化**:新增只在 `allocTrace` 为真时执行;构造函数多一个 null 属性;`chargeAllocBytes` 多一次 falsy 判断 | 现有全量回归无一条传 `--mem-report`;新增测试断言带/不带旗标 stdout 与退出码逐字相同 |
| `--json` stdout | **不变**:不新增顶层字段、不改键序 | `docs/stability-contract.md:23–25`(字段集/键名是契约;新增字段虽 additive 但本 ADR 选择 stderr 以零风险);报告走 stderr |
| 退出码 | 不变(0 / 自定义 i64 / 101 / 2) | 报告构建+格式化+写全程 try/catch,异常不影响退出码(§5.3) |
| M4011/M4012 与诊断码 | 不变 | 不新增码;`src/diag.js`、`docs/diagnostics.md`、消息文本零改动 |
| `--max-steps` / `--max-ms` | 无交互:报告不改步数/墙钟;被任一门禁或 panic 中止时仍按 §5.4 发射截至中止的总量;报告自身不参与配额 | 发射在执行结束后的 CLI 层;不调用 `chargeAllocBytes`/`checkTimeQuota` |
| `--max-alloc` 计数口径 | **与所选引擎自身**同一计数器、同一单位、同一失败位置 | §3.1、§5.3;跨引擎差异见下 |
| 三引擎数值一致性 | **不承诺跨引擎数值相同**;已知分歧:wasm `str_cat` 码点 vs UTF-16、模块 `const` 池(§3.2.1);C 不支持 | 此点与 `plan.md` §23.5 B2 的"三引擎计数口径要对齐"存在张力,已交维护者裁决(§2.3、§7 Q1) |
| `MING_STATS` | 不改其结构/输出(tree `alloc:null` 缺口保持,列 Q4) | 报告是独立通道;同时开启时报告在前、MING_STATS 仍为 stderr 最后一行 |
| `test` 模式 | v1 **不支持**:`--mem-report` 具名拒绝;`MING_ALLOC_TRACE=1` 在 test 路径不读(无声无效,同 MING_STATS) | 子实例各自计数,聚合需另案(Q2) |
| worker(`proc`/`sync`/`serve`/`eval`) | 不计入主报告;worker/eval 内 M4011 不进主 `failure` | §3.4;GUIDE 如实登记 |
| `ming build` / dist launcher | 不支持:显式 `--mem-report` 拒绝;launcher 对 `MING_ALLOC_TRACE=1` 给具名 stderr 提示、不生成报告、不改退出码 | `bin/ming.js:2172–2222`;§5.1 |
| 环境别名与子进程 | `proc.exec` 的 `cp.execFile` 未覆盖 `env` → 子进程继承 `MING_ALLOC_TRACE`;子 `ming run` 的报告会进入被捕获 stderr,改变程序可见输出 | `src/interp.js:3911`;GUIDE 风险提示 + §6.3;隔离另案 Q8 |
| CLI 旗标 | `ming --help` 用法块增补旗标;不删不改既有旗标;显式旗标的拒绝面用**正允许表**(只用 `run` 与 `tools <tool>` 执行路径) | 稳定性契约 P5:新增 additive;需 GUIDE §24 修订记录登记 |
| C 后端 | 不支持;`ming cc --mem-report` 具名拒绝 exit 1 | 不伪造零报告 |

---

## 6. 实现计划

### 6.1 任务分解(建议单版本、小步落地)

| 任务 | 落点(当前行号) | 内容 |
|---|---|---|
| **T1 引擎采集器 + 纯报告模块** | 新增 `src/allocreport.js`(纯函数,见 §5.3);`src/interp.js:1478–1479` 构造器;`3972–3978` `chargeAllocBytes`;新增 `enableAllocTrace()` / `allocReport()` | 构造器:`if (opts.allocTrace) this.enableAllocTrace();`(不开启保持 `this.allocTrace = null`)。`enableAllocTrace()` 调 `createAllocTrace()` 并幂等。`chargeAllocBytes`:在 `allocBytes += n` 后、`> maxAlloc` 判断前调用 `if (this.allocTrace) recordAlloc(this.allocTrace, n, span, this.allocBytes, this.maxAlloc)`(越限由 `recordAlloc` 在 throw 前写 `failure`,与 `Panic` 用同一 `span`);检查与异常文本不变。`allocReport()` 调 `finalizeAllocReport(trace, {total:this.allocBytes, limit:this.maxAlloc})`(engine/wasm 由 bin 补)。**不改任何计费点、不改 `maxAlloc` 检查与异常文本**;纯模块函数供测试直接 import(§6.2 #6) |
| **T2 CLI 旗标、发射与拒绝面** | `bin/ming.js`:usage `108`;解析 `146–192`(无需改);import 纯模块 `src/allocreport.js`;在 `emitRunStats` `272–290` 附近新增 `allocReportOn`/`emitAllocReport`(只做 I/O:调 `finalizeAllocReport`/`formatAllocReportText` 写 stderr);`cmdRun` 入口 `492` 附近算一次谓词;`interpOpts` `560–566`(`allocTrace`);prebuilt 分支 `557–558` 后 `enableAllocTrace`;发射点 `601/638/655/667`;`main` 的 help/version 早退 `2705–2712` 之前加拒绝守卫;`switch` `2718`(`explain/effects` 等所有非 run/tools 命令);`cmdTools` 列表分支 `1989–1992` 前加拒绝;build launcher 生成 `2172–2222` 加 env 具名提示(不改 `2202–2204` 的 argv 透传) | 谓词只在 `cmdRun` 算一次;接受判定按 **cmd 名**(`run` 有无文件均可,交给 `projectEntry`;**不要**用 `rest.length>0`);拒绝走既有 `fail(msg, flags.has('json'))`(`bin/ming.js:1460–1464`);`emitAllocReport` 全程 try/catch;成功/panic 都输出;`--json` 时 stderr 一行 JSON(与 MING_STATS 同开时两行,报告在前);正允许表拒绝其余显式旗标(含 help/version/tools --list);**不改** `toolArtifactToPrebuilt`/`tryToolRun` 签名(选项 (b));不改 MING_STATS |
| **T3 测试** | `tests/run.mjs` 新分节(现行最大节后顺延)+ `PAR_GROUPS` 登记(`tests/run.mjs:212`;AGENTS §5 硬要求) | 见 §6.2 |
| **T4 文档** | `GUIDE.md:1498` 资源门禁段追加;`GUIDE.md:1468`/`2359`(#77)附近注明报告不改变该分歧;`docs/quickref.md:330/342` 工具行与缺省行(若收录);`GUIDE.md` 修订记录新版本条目;`plan.md` §23.5 B2 状态(交付时,含 §7 Q1 裁决结果) | 写清:单位非字节/非 RSS;只读;范围(tree/VM+wasm;不含 C/test/worker/build 产物);`--json` 下 stderr JSON;**已知跨引擎数值分歧**;`MING_ALLOC_TRACE=1` 用法与 env 子进程继承风险;build launcher 对 `MING_ALLOC_TRACE=1` 的具名提示与 `--mem-report` 按程序参数透传;M4011 失败位置一致。**不改 `docs/diagnostics.md`(无新码)** |

### 6.2 测试要点(实现时锁定)

**A. 确定性 / 默认关闭 / 口径同源**

1. **确定性(核心验收)**:固定程序×同组旗标,连跑两次,`--mem-report` 的 stderr 报告逐字节相同(tree、VM 各一次);JSON 报告逐键相同;不含时间/`ms`/pid/路径抖动。
2. **默认关闭零变化**:同一程序带/不带 `--mem-report`,stdout 逐字节相同、退出码相同;不带旗标的 stderr 与基线逐字节相同。
3. **与 `--max-alloc` 同源**:用 §8 夹具:5:16 累计 6(`--max-alloc 5`)、14:18 累计 12(`--max-alloc 11`)、15:21 累计 24(`--max-alloc 23`);`failure.{file,line,col}` 等于 M4011 诊断的 `file:line:col`(`--json` 时 `diagnostics[0].{file,line,col}`),`failure.attempted` 等于消息"累计分配 N";tree 与 VM 各一条。
4. **总量口径交叉校验**:同一夹具 `total` 与 `MING_STATS=1` 的 VM `alloc` 终值相等(24);tree 的 `total` 由 tree M4011 消息数字印证(既有用例已证 tree 计数);`--max-alloc 0`(解析允许 0)下首个 `n>0` 计费即 M4011,`attempted` 等于该次 n、`failure` 位置为该点。
5. **top-N 与排序**:构造 >20 个不同分配点的程序,断言 `sites.length===20`、`omitted_sites=total_sites-20`、`alloc` 降序且并列按 `file/line/col` 升序(重复运行同序);并列/`<unknown>` 不崩。
6. **`<unknown>` 桶(JSON 与 human 分开;测试入口落地)**:测试直接 `import` 纯模块 `src/allocreport.js`:`const t = createAllocTrace(); recordAlloc(t, 1, null, 1, Infinity);`。**JSON 断言**:`finalizeAllocReport(t, {total:1, limit:Infinity, engine:'vm', wasm:false})` 的 `events=1`、`total_sites=1`,且 `sites[0]` 为 `{file:null,line:0,col:0,alloc:1,count:1,max_single:1}`;另测 `total:0` 时 `sites:[]`。**human 断言**:`formatAllocReportText(report)` 输出含 `<unknown>`(单独一条断言,不混入 JSON 断言)。不依赖已证实不可达的 `ming_grow` 路径,也不需要 CLI 可注入入口或 bin 导出。
7. **`--json` 协议**:`run --json --mem-report` 的 stdout 仍可 `JSON.parse`,**顶层键集与不带旗标时完全相同**;未开 MING_STATS 时 stderr 恰好一行可解析 JSON;成功(0)与 M4011(101)路径各一条。
8. **MING_STATS 同开**:`MING_STATS=1 --mem-report` 时 stderr 两行——第一行可解析为报告 JSON、第二行可解析为 MING_STATS JSON(报告在前);顺序稳定。
9. **退出码与 panic 诊断首行**:带旗标与不带旗标,exit code、M4011/M4012/普通 panic 的**诊断首行**逐字相同(报告不抢占诊断行;夹具若有 W3xxx 警告,警告本就在诊断前,测试以"含 error M4011 的那一行"比较)。
10. **失败类型**:`--max-alloc` 越限 → `failure` 非空;`--max-steps` 耗尽 / 普通 panic → 报告仍输出且 `failure:null`;`--max-ms` 用宽松断言(仅断言报告存在,不锁数字);**worker/eval 内层 M4011** 的用例:主报告 `failure:null`,内层错误仍按既有错误链/Err 呈现。
11. **零分配程序**:无任何计费事件的程序仍输出报告(`total:0, events:0, sites:[]`),exit code 不变。

**B. 切换面 / 范围**

12. **引擎/字段**:默认、`--no-wasm`、`--tree` 的 `engine`/`wasm` 字段(`--tree` → tree/false;`--no-wasm` → vm/false;默认 → vm/true);human 格式与 `<unknown>` 渲染;引擎数值已知分歧见 #17。
13. **env 等价**:`MING_ALLOC_TRACE=1` 与旗标在 `run`、`tools <tool>`、human+JSON、缓存 hit/miss 下报告逐字节一致;`MING_ALLOC_TRACE=1 ming test ...` 不产生报告;`tools --list` 不产生报告。
14. **tools prebuilt**:`ming tools <tool> --mem-report` 的**缓存 miss 与 hit 两条路径**都非空(`sites/events` 非空)且两份报告逐字节一致;覆盖 `tryToolRun` 的 prebuilt 构造路径。
15. **正允许表拒绝 + 项目模式 + `--json` 拒绝**:拒绝面:`test`/`check`/`build`/`cc`/`doctor`/`api`/`explain`/`effects`/`fmt`/`doc`/`lsp`/`repl`/`bridge`/`init`、`help`/`--help`/`-h`/`version`/`--version`、`tools --list`/`tools list`/无参数 tools 显式带 `--mem-report` → 文本模式 **stderr 消息 + exit 1**;其中至少一组补 `--json` 拒绝用例(如 `ming test f.ming --mem-report --json`、`ming version --mem-report --json`)→ **stdout 一行可解析 `{ok:false,error}` + exit 1**(既有 `fail` 口径,不新造协议);`tools <未知工具> --mem-report` → 既有未知工具错误 exit 1。**项目模式**:临时目录放 `ming.toml`(entry 指向一个可执行程序),在该目录执行 `ming run --mem-report`(无文件参数)→ 正常进入 `projectEntry` 并运行、输出报告(不因缺文件参数被拒绝)。
16. **build/dist**:`ming build --mem-report` 走 `fail` 口径拒绝 exit 1;`node dist/ming-app.mjs --mem-report` → 该 token 按 launcher 既有 argv 规则作为**程序参数**透传(用打印 argv 的夹具程序断言;不生成报告、退出码不变,`bin/ming.js:2202–2204`);`MING_ALLOC_TRACE=1 node dist/ming-app.mjs` → stderr 具名"不适用"提示、不生成报告、stdout/退出码与不带 env 时逐字相同。
17. **已知引擎分歧断言(登记性)**:§8 `strcat` 夹具:默认报告 `total=2`, `--no-wasm`/`--tree` 报告 `total=4`;`--max-alloc 3` 默认 exit 0、另两腿 exit 101 M4011 累计 4 @2:14。若未来配额口径对齐,本组断言需随裁决更新;模块 `const` (#77)可在文档说明/既有用例外不新增锁值断言。
18. **发射/不发射路径全覆盖**:4 条发射路径(成功 `601` / `Panic` `638` / `RangeError`(M4005) `655` / 内部错误 exit 2 `667`)各至少一条用例(内部错误若难稳定触发,用函数级/白盒测试或既有内部错误夹具;RangeError 用既有栈溢出夹具);不发射路径:`cmdRun` 入口 `!file`(`498`)与 `--strict-wasm` 互斥失败(`499`)、host 加载失败(`518–534`)、check/load 失败(`501–506`)、`--strict-wasm` 回落(`542–554`)→ 无报告、退出码/输出不变。
19. **回归**:全量 `node tests/run.mjs` 0 失败(基线 2306 项 + B1 实测数 = 当前 2330 项);`node tests/docs_check.mjs` 通过。
20. **env 继承(登记行为)**:父进程 `MING_ALLOC_TRACE=1` 下用 `proc.exec` 执行子 `ming run`(或子 node 进程),断言子进程报告进入父程序捕获的 `stderr`(即 `Result` 的 stderr 字符串含报告);若实现/环境成本高,则在测试注释与 GUIDE 风险条目中明确"登记行为,不自动化测试"。

### 6.3 风险与回滚

| 风险 | 等级 | 缓解 |
|---|---|---|
| sink 热路径开销 | 低 | 关闭时仅一次 `this.allocTrace` 判空;开启时每事件一次 Map 查找/更新,opt-in。实现后可用 `tests/bench.mjs` 抽查(信息性) |
| 采集内存开销 | 中 | 开启时每个不同分配点一条 entry;只影响 opt-in。`top_n=20` 是输出规格,不限制采集;采集上限若需要另议 |
| 观测值被误读为"字节/RSS" | 中 | 输出 header 明写"单位=配额单位,非字节/非 RSS";`unit:"quota"`;文档统一 |
| 跨引擎数值被误当 bug | 中 | §3.2.1 登记已知分歧(wasm `str_cat` 码点、模块 `const` 池);测试 #17 锁定现状;GUIDE 写清;**不承诺跨引擎相等**;B2 验收张力交 §7 Q1 |
| 报告影响退出码/诊断首行 | 高(必须为零) | 发射在执行结束之后、诊断之后;**构建+格式化+写全程** try/catch;测试 #9/#18 锁定 |
| 构造/发射谓词不一致(尤其 tools prebuilt) | 中 | 选项 (b):`cmdRun` 入口只算一次;prebuilt 在执行前 `enableAllocTrace()`;`toolArtifactToPrebuilt`/`tryToolRun` 不读 env;测试 #13/#14 |
| env 别名经 `proc.exec` 继承污染子进程输出 | 中 | `src/interp.js:3911` 的 `cp.execFile` 未覆盖 `env`;GUIDE 建议用旗标;报告/文档登记;测试 #20(或明确不测);是否隔离 env 另案(Q8) |
| `ming build` launcher 静默吞 env | 中 | launcher 加具名提示(不改退出码);测试 #16 |
| 确定性被 locale/Map 序污染 | 低 | 不用 localeCompare;显式全序;无时间/随机字段;测试 #1/#5 |
| 未来 collector 改动漂移配额 | 中 | 只在一个 sink 采集,不改计费分支;测试 #3/#4 锁总量与失败位置 |

**回滚**:纯 additive。回滚 = 移除旗标解析/拒绝守卫/发射调用、`allocTrace` 采集、launcher 提示与文档/测试;无持久化状态、无数据迁移、不影响任何既有产物/协议。若只发现报告本身有缺陷,可先移除 `emitAllocReport` 调用而保留内部采集代码(零用户面)。

---

## 7. 未决问题(需维护者裁决)

1. **B2 验收口径:"三引擎计数口径要对齐"是否保留(§2.3)**:既有配额计数已有已登记分歧(非 BMP `str_cat`:wasm 码点 vs UTF-16,实测 2 vs 4;模块 `const` 池:VM 不计/tree 计,GUIDE #77)。本 ADR 裁决为"逐引擎观测、不承诺跨引擎数值相同"。请二选一:(i) 接受本 ADR 口径并把 B2 验收改写为"与各引擎自身配额同源/确定性/不动语义";(ii) 把"计数口径对齐"作为 B2 前置单独立项(会移动 M4011 边界,属行为变更,需另案 + 回归)。
2. **`ming test` 报告**：v1 具名拒绝。若需要,必须裁决"每个 test 独立报告 vs 合并汇总",并改 `runTests` 返回结构(`interp.js:1955–1995`、`vm.js:793–810` 的子 `Interp` 各自计数)。
3. **wasm 死代码清理/接回**:`compilePtrPush`(`wasm.js:2407`)、`compileContainerMethod`(`2477`)、`compileContainerVoidStmt`(`2495`)、`growImportIdx`(`2467`)当前无调用;`ming_grow` 仅导入声明(`wasm.js:106`)/宿主 stub(`vm.js:356`)/死 emitter,被资格门槛挡住(`docs/coverage-baseline.md:172/183/196`)。裁决:(a) 维持现状(本 ADR 默认,只登记);(b) 清理死函数但保留导入声明(导入表只追加不插删的纪律);(c) 将来接回 wasm push/grow 时,同时补 span(现 `vm.js:847` 传 null)并裁决字节/元素口径。历史 latent 登记处:`docs/plan.md:508`(§4.4.4 第 1 项;`plan` 的"计费不变"复述不是登记处)。
4. **`MING_STATS.alloc` 的 tree `null`**：`bin/ming.js:285` 在 tree 下报 `null`,但 tree 计费真实存在(实测 M4011)。本 ADR 不动;是否顺带修这个既有观测缺口(改 `MING_STATS` 输出)?
5. **"峰值"的语义**：本 ADR 已定义契约为"累计配额峰值"(成功 = `total`,越限 = `attempted`)。若产品需要 RSS/存活堆峰值,应另立观测机制(V8 heap/进程采样),不属于本计数器——请确认是否接受该定义。
6. **C 后端与 worker 聚合**：`ming cc` 无累计计数器;`sync`/`serve`/`eval`/`test` 各自独立预算且不回传计数。是否要单独立项"全进程/多 worker 归属报告"(需要跨 worker 回传,与现有预算隔离模型相关)?
7. **分配点类别标签**：当前只有源码位置;若要在输出写 `Vec.push`/`fs.read_file` 等标签,需改 30 个调用点传 label,有漂移风险。是否值得?
8. **`proc.exec` 子进程是否隔离 `MING_ALLOC_TRACE`**:`cp.execFile` 未传 `env`(`interp.js:3911`),env 别名会继承到子进程;若子进程是 `ming run`,其报告会进入父程序捕获的 stderr。是仅在 GUIDE 登记并建议用旗标,还是在 `proc.exec` worker 显式剥离该 env(行为变更,需评估对"子进程继承 env"既有语义的影响)?

---

## 8. 附录:实测夹具与证据索引

### 8.1 夹具 A(分配点;§1.3 表格数据来源)

```ming
fn make(n: i64) -> Vec[i64] {
    let mut xs: Vec[i64] = [];
    let mut i = 0;
    while i < n {
        xs.push(i);
        i += 1;
    }
    xs
}

fn main() with io {
    let a = make(5);
    let b = make(3);
    let s = "ab" + "cd";
    let t = s.repeat(3);
    print(a.len() + b.len() + t.char_len());
}
```

实测(临时目录,已清理):`MING_STATS=1` → VM `{"instr":45,"steps":129,"deepCopy":18,"alloc":24,"concat":0,"callMethod":12}`;`--tree` → `alloc:null`;`--max-alloc 5/11/23` → M4011 于 `5:16`/`14:18`/`15:21`,累计 `6`/`12`/`24`。

> 说明:先前决策日用同一程序的 `print("${len(a)} ${len(b)} ${t}");` 字面量版本(产生 3 条 W3101 未使用变量警告、输出未插值),测得 VM `instr=38, steps=122, deepCopy=18, alloc=24, callMethod=9`(reviewer 已反演复现);把末行换成上面使用变量的版本后**分配总量 24 与三个失败位置不变**,`instr/steps/callMethod` 变化(45/129/12),`deepCopy/alloc/concat` 不变(18/24/0)。测试夹具建议用本无警告版。

### 8.2 夹具 B(`str_cat` 跨引擎分歧;§3.2.1)

```ming
fn cat(a: str, b: str) -> str {
    return a + b;
}

fn main() with io {
    print(cat("😀", "😀"));
}
```

实测:VM+wasm `alloc=2`;`--no-wasm` `alloc=4`;`--max-alloc 3` 默认 exit 0,`--no-wasm`(/`--tree`)exit 101 M4011 `累计分配 4` @ `2:14`。

### 8.3 证据索引

| 证据 | 位置(当前工作树) |
|---|---|
| 计费 sink 定义 | `src/interp.js:3972–3978`;初值 `1478–1479` |
| 全仓 `allocBytes` 只读 | `src/interp.js:1479/3974/3975/3976`;`bin/ming.js` 的 `emitRunStats`(alloc 读 `285`) |
| 全部 30 个计费调用点 | `src/interp.js`:2741, 2751, 3214, 3236, 3256, 3316, 3363, 3487, 3537, 3958, 4904, 4977, 5087, 5174, 5184, 5195, 5203, 5213, 5222, 5226, 5252, 5314, 5320, 5368, 5478;`src/vm.js`:349, 402, 847(死路径), 1590, 1600 |
| 计费口径注释 | `src/interp.js:3967–3971`;`GUIDE.md:1498`;`docs/diagnostics.md:109` |
| wasm 计费导入 / 活跃面 | `src/vm.js:344–404`;`src/wasm.js:1545–1580`、`1883–1904` |
| wasm 死代码(push/grow) | `src/wasm.js:106`(导入)、`2407`/`2437`/`2467`/`2477`/`2495`(无调用);`src/vm.js:356`(stub)、`843–847`(charge=true 仅 ming_grow);`docs/coverage-baseline.md:172/183/196` |
| 跨引擎分歧登记 | `docs/plan.md:2495`(#48)、`:485`;`docs/plan.md:508`(§4.4.4 #51 latent);`GUIDE.md:2811`(BMP);`GUIDE.md:1468`/`2359`(#77 const) |
| M4011/M4012 文档 | `docs/diagnostics.md:109–110`;`src/diag.js:98–99` |
| CLI 旗标解析 / run 退出路径 | `bin/ming.js:108`(usage)、`146–192`(parse)、`492`(cmdRun)、`560–566`(interpOpts)、`601/638/655/667`(发射点)、`501–506/518–534/542–554`(不发射) |
| 失败口径 / 项目模式 / launcher argv | `bin/ming.js:1460–1464`(`fail`)、`1483–1498`(`projectEntry`)、`main:2720`(`projectEntry('run',…)`)/`2724`(`cmdRun`)、`2202–2204`(launcher argv 透传) |
| 纯报告模块(实现落点,新增) | `src/allocreport.js`:`createAllocTrace` / `recordAlloc` / `finalizeAllocReport` / `formatAllocReportText` |
| MING_STATS 先例 | `bin/ming.js:255–290`;`GUIDE.md:2465`(修订记录) |
| tools/prebuilt 顺序 | `bin/ming.js:1870`(`toolArtifactToPrebuilt`,选项 `1884–1891`)、`1955–1982`(`tryToolRun`,1967/1977)、`1984–2007`(`cmdTools`,2004/2006);`cmdRun` 的 prebuilt 分支 `557–558` |
| test/worker/eval 范围证据 | `src/interp.js:1974`、`4072/4122/4517`、`4195`、`4200–4201`、`5665–5670`;`src/vm.js:802` |
| `proc.exec` env 继承 | `src/interp.js:3911`(cp.execFile 无 `env`)、`3958` |
| build/dist launcher | `bin/ming.js:2172–2222`;argv 透传 `2202–2204` |
| 正允许表锚点 | `bin/ming.js:2705–2712`(help/version 早退)、`2718`(switch)、`2724`(run)、`318`(HOST_IRRELEVANT_CMDS 仅 8 命令,不照抄) |
| C 后端无累计计数 | `src/cbackend.js:2228–2233` |
| `--json` 契约 | `docs/stability-contract.md:23–25`、P5(`:63–67`) |
| 实测 | 临时夹具(已清理):夹具 A 与 B 的数值见 §8.1/§8.2;`--json` 小夹具 stderr 为空 |
