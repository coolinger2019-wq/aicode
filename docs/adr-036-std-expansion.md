# ADR-036: Wave 2 B3 — std 补齐(base64 / utf8·unicode / collections / compress / flag / iterator)的切片与接入设计

> **状态**:**提案(未实施,零实现改动)** —— 本 ADR 只定切片、API 草案、语义合同、接入点清单与实施门槛;`src/`、`bin/`、`tests/` 与其它文档保持基线原样。实现归后续经维护者批准的版本。
> **决策日期**:2026-12-17 · **本版**:修订 1(按 `reviewer-adr036` REQUEST_CHANGES:4 MAJOR + 6 MINOR 修订,2026-12-17) · **基线**:`dd48978`(v1.26.0;回归 2401 项;`docs_check` 26/26;std 19 模块 / 128 函数,实测 `STD_MODULES` 计数;行号为该快照;工作树仅有本 ADR 未跟踪)
> **授权来源**:`plan.md` §23.5 Wave 2 **B3**(`plan.md:1945`):「① `std.collections`(Set/Deque/BinaryHeap/BitSet) ② `std.utf8`/`std.unicode` ③ `base64`/`gzip`(或 `std.compress`) ④ CLI flag 解析 ⑤ iterator 适配器;每个:三引擎一致 + 差分 fuzz + GUIDE + 测试;高成本;按需一项项做,别一次铺开」。缺口依据 = `plan.md:1909`(§23.3 第 6 项「std 的薄面」);「**B3(std) 与 B4(own) 需要各自 ADR/需求证据;不预支**」= `plan.md:1962`。
> **对照**:Pomar 46 模块的对照取自 `plan.md:1893`(既有比较,非本 ADR 新取数);不采纳清单 = `plan.md:1912–1923`。本 ADR 不引入第三方依赖(Node 内置模块与语言运行时即可)。
> **实施状态更新(2026-12-28)**:本 ADR 保留设计/提案历史口径;实际实施进展见 §7 实施状态与 §8 各行注记——T1/T3/T4/T5 与 T2 Option C(Vec `heap_*`/`bit_*`、Set-on-Map)已交付(§140/§141/§142/§143/§144);R2 已修(v1.27.2,§158);P2-4a 已交付 `Map[K,bool].add(k)/remove(k)`(§165),Set-on-Map 键承诺含 `str`/`int`/`float`/`bool`。

---

## 决策摘要(先看)

| # | 决定 | 理由/证据 |
|---|---|---|
| D1 | **切片顺序**:T1 `std.base64` + `std.utf8` + `std.unicode` → T2 `std.collections`(**优先 Option C:既有 Vec/Map mut 方法;新类型 Option B 另裁**,见 D3)→ T3 `std.compress` → T4 `std.flag` → T5 iterator 适配器(**Vec 方法**,不新建类型) | T1/T3/T4/T5 只用既有类型、零效果、纯函数、不新增 checker 类型种类(载体感知特例见 D4);T2 的 Option C 同样不新增类型种类,只有 Option B 才需要新增语言类型面。每个切片独立可回滚,符合 `plan.md:1945`「按需一项项做,别一次铺开」 |
| D2 | **T1 先落**:`std.base64`(2 函数)+ `std.utf8`(5)+ `std.unicode`(4),零效果、确定性、对既有 `str` UTF-16/码点口径不引入新语义 | 纯字节/码点函数;不改 `str` 方法;不新增类型;wasm/C 卡在既有 fail-closed 路径(实测见 §9) |
| D3 | **T2 collections 优先 Option C**(既有 Vec/Map 的 mut 方法族;不新增内置类型名/wire/checker 类型种类);**Option B(新内置类型)仅在必须 `std.collections` 模块形态或真泛型容器时另行裁决**;**否决**纯函数模块 Option A | 值语义合同要求纯函数返回新容器、不得改实参;tree 在调用点 `deepCopy`,**VM 对 std 实参不拷贝**(§1.3,reviewer 复现:tree `abMUTATED/2` vs VM `abMUTATED/3`),不能依赖调用方拷贝;`Map[i64,*]` 有预存键显示/迭代缺陷且被 `v99.4` 黄金锁定(§1.3/R2),Set-on-Map[i64] 需先修;新增 `Set/Deque/BinaryHeap/BitSet` 类型名会遮蔽今天合法的用户 `struct Set`(实测 exit 0) |
| D4 | **污点**:内容产出型 codec(base64/utf8/compress)做**载体感知**——接受 `Untrusted[str]`/`Untrusted[Vec[u8]]` 并返回同源污类型;谓词/计数/边界用 `'outstr'`/`'outbytes'` 参数位接受污载体、返回净标量;不新增污点载体 | 与 `json.parse`(`src/checker.js:5589–5600`)/`bin.unpack_*`(`5629–5650`)/`str.index_of`(`5667–5682`)先例一致;否则读来的外部数据(必然是 Untrusted,实测 `M3049`)无法送入 base64/utf8,模块失去主要用途 |
| D5 | **不新增 M 码**:数据驱动错误一律 `Result`/`bool`/`Option`;既有码只复用 `M4011`(配额)、`M4001`(程序员配置错,如 `std.flag` 的非法 spec,与 `fmt.align`/`re` 先例同口径)、`M4001` 仅防御性(类型不变量破坏) | `docs/diagnostics.md` 稳定码 + AGENTS §6.2;新 API 没有必须 panic 的数据错误 |
| D6 | **wasm/C 合同不变**:不新增 wasm 导入;含新 std 调用的函数走既有回落;`--strict-wasm` 在「有 eligible 回落」时 exit 2(实测 `非直接调用`),纯 `main` 不可资格时 exit 0;`ming cc --emit-c` exit 1 具名 C1 拒绝;**不**在 B3 给这些函数加 C 发射 | 既有资格分析单一事实来源 `src/wasm.js:454–512/551–587`;新增 C 发射只会扩大 C1 面且与「C1/C2/C3 按旗标放行」的既有节奏冲突 |
| D7 | **文档预算**:GUIDE §18 为权威;`docs/quickref.md` 只允许**至多 1 条紧凑新增行**且必须从别处压缩出等量行,永远保持 ≤400 行(`docs_check [8]`);不静默上调预算 | `docs/quickref.md` 当前 398 行(`docs_check` 实测),`tests/docs_check.mjs:272–311` 强制 ≤400 |
| D8 | **T3 gzip 值得做,但只做受约束封装**:gzip 头归一(MTIME=0/OS=255)、`max_out` 显式上限(合法域 `1 ≤ max_out ≤ 268435456`,0 → Err)、错误码映射稳定文本、输出计费;不承诺跨 Node/zlib 版本压缩字节逐字节一致 | Node 内置 `zlib`;实测 Node 24 gzip 头 MTIME=0、OS=10(跨平台可能不同),坏数据 → `Z_DATA_ERROR`;`maxOutputLength` 可设上限(`ERR_BUFFER_TOO_LARGE`),但 `maxOutputLength:0` 抛 `ERR_OUT_OF_RANGE`(须避开并纳入防御映射) |
| D9 | **T4 flag 直接吃 `Vec[Untrusted[str]]`**,返回 `Map[str, Untrusted[str]]` + 位置参数 `Vec[Untrusted[str]]`;错误文本不回显 argv 内容(干净 `Err`);无效果 | argv 的既有类型就是 `Vec[Untrusted[str]]`(实测 `args.ming` 可运行);值保持污,键来自干净的 spec,可在原有污值代数下继续 `parse_i64`/`sanitize_cli_path` |
| D10 | **T5 iterator 先做急切 Vec 方法**(`take/skip/enumerate/zip`),不做惰性 `Iterator[T]` 类型、不新建 `std.iter` 模块;惰性/流式迭代另立 ADR | `STD_MODULES` 是单态签名表(仅 `sync`/`net.serve` 等特例做泛型),新 `std.iter` 泛型 API 需再开 checker 特例;Vec 方法沿用既有 `map/filter/fold` 泛型机制(`src/checker.js:6009–6118`) |

**不做的清单(与 `plan.md` §23.4 一致)**:不引入调用点 `#alloc`/`own`/`set` 语法;不做操作符重载;不做 arena;不做 TUI/图形绑定;不靠删除语言特性换文档行数;不改已有 `str` 方法的 UTF-16/码点语义;不新增效果名;不新增污点载体;不做完整 Unicode 数据库/规范化/大小写表(见 §2.2)。

---

## 1. 背景与问题

### 1.1 std 表面现状(实测,2026-12-17,`dd48978`)

- `STD_MODULES` 共 **19 个模块 / 128 个函数**。命令实测:
  `node -e "import('./src/checker.js').then(m=>{const s=m.STD_MODULES;console.log(Object.keys(s).length,Object.keys(s).join(','),Object.values(s).reduce((a,m)=>a+m.fns.length,0))})"` → `19 math,io,time,fs,re,rand,crypto,bin,net,fmt,log,proc,env,unstr,sync,json,path,str,mem 128`。
- `ming api` 同源输出:`std 模块(19 个,共 128 个函数)`(`bin/ming.js:2803–2881`)。
- `node tests/docs_check.mjs` 末段实测:`模块覆盖 = 19/19`、`函数覆盖 = 128/128`、`panics/cost 非空 = 128/128`、`26 项断言全部一致`(`tests/docs_check.mjs:313–356`)。
- 与本 B3 直接相关的**不存在**:`std.base64`、`std.utf8`、`std.unicode`、`std.collections`、`std.compress`/`std.gzip`、`std.flag`、`std.iter`。实测 `use std.base64;` → `M3022[unknown-import]未知的标准库模块 "std.base64"(可用:math, io, time, fs, re, rand, crypto, bin, net, fmt, log, proc, env, unstr, sync, json, path, str, mem)`(`src/checker.js:987–993` 的 `STD_MODULES` 校验)。
- `plan.md:1893` 的记录是 Pomar 46 模块(集合/unicode/压缩/base64/flag/iterator/TUI/GL/SDL/raylib/stb/web/fetch/thread 等),并明确「**集合/unicode/压缩/flag 是我们的薄面**」;`plan.md:1909` 把其列为第 6 短板。
- 必须同时承认:**广度不是唯一目标**。本 ADR 只为「决定代理是写 std 调用还是手写易错代码」的那些面补 std;不追逐 Pomar 的全部 46 模块(游戏/TUI/GL 等在 §23.4 已否决)。

### 1.2 为什么这是 AI 协作效率问题(而不是功能清单问题)

1. **手写实现是错误与洗白面的放大器**。base64 的 padding/尾部填充位、UTF-8 的非法序列/多字节边界、gzip 头与 CRC、CLI 的 `--` 终止与值缺失、堆的 sift 不变式——这些都是「看起来对、边界错」的高发区。代理在缺少 std 时只能生成 30–100 行 ad hoc 代码;这些代码不在 std 的 `panics:`/`cost:`/污点代数登记面里,`ming api`/`ming explain` 也帮不上忙。
2. **std 的元数据就是代理的局部真相面**。2026-12-17 起 `ming api`/`ming explain`/LSP hover 已由 `STD_MODULES` + `src/stdmeta.js` 自动驱动;新增 std 函数会**自动**出现签名、效果、`panics:`、`cost:`(§5.6 实测)。反之,用户手写函数在 `explain` 中只能得到 `panics:null,cost:null`(`src/explain.js:430–439`),代理无法在调用点知道它会 panic/花多少。
3. **缺口直接对应 CLI/数据工具的日常任务**。本仓库 20 个自举工具(`tools/*.ming`)大量做参数解析、日志/CSV/二进制/编码处理;`std.base64`/`std.utf8`/`std.flag` 一落地,工具的 argv 与外部字节处理都会从「手写循环」变成可审计的 std 调用(且继续满足 `Untrusted` 门禁)。集合/优先队列是算法型代理代码的高频结构,缺位时代理要么用 `Map[str,bool]` 近似(见 §1.3 的键迭代缺陷),要么手写排序/查找。
4. **与既有安全/效果模型的接口成本已经付过**。`json.parse`、`bin.unpack_*` 已经示范了「污载体实参 → 污结果」的 checker 特例与 `STD_SIG_OVERRIDES` 展示面(`src/checker.js:5589–5650`;`src/stdmeta.js:218–238`)。B3 作为**纯函数**补齐,不需要动效果系统、不需要动并发/资源模型,是本项目「可验证、可解释、可 diff」路线的增量延伸。

### 1.3 现有机制对 B3 的约束(先确认,避免设计踩空)

| 机制 | 现状(证据) | 对 B3 的含义 |
|---|---|---|
| std 函数表是**单态签名** | `STD_MODULES` 每个函数是 `{name,params,ret,effect?}`(`src/checker.js:519–782`),泛型只出现在 `sync.*`(`tvar()`,735–741)与 `net.serve` 的 handler 函数类型;特例在 `checkStdCall`(5353–5694) | T1/T3/T4 全部用既有具体类型即可;**T5 的 `std.iter` 泛型**、**T2 的泛型容器构造器**都需要额外 checker 特例;优先选不需要的形态(Vec 方法 / 非泛型) |
| 纯函数模块**零效果**即可接入 | `std.re`/`std.bin`/`std.fmt`/`std.path` 均无 `effect` 字段;`checkStdCall` 只对有 `effect` 的调用 `checkEffects`(5574) | 新增纯函数无需 `with` 声明;`main` 只声明 `io` 也能调用;三种引擎都可执行 |
| **实参拷贝只 tree 有;VM 的 std 实参不拷贝** | tree:`src/interp.js:2940–2944` 的 Field 分支对 std 调用实参 `deepCopy`;VM:`OP.CALL`(`src/vm.js:1460–1494`)/`OP.CALLMETHOD`(1496–1535)的 `stdmod` 分支 1503–1505 在 `methodArgsNeedCopy`(1523/1872–1888)之前,`callValue` 的 `stdfn` 分支 1855–1856 也不拷贝。实测(包装 `callStd` 在 `str.join` 前向 `args[0].a` push `"MUTATED"`):`--tree` 输出 `abMUTATED/2`,VM(`--no-wasm`)输出 `abMUTATED/3`——调用方 Vec 在 VM 路径被改 | **新 std 纯函数必须只读实参、返回新值**(显式合同 §6.7);每个新函数要有 tree/VM「调用后实参不变」回归;VM 不拷贝是独立既有缺陷/风险(§8 R16),**不得假设所有引擎都拷贝**;纯函数容器仍须自行构造新容器(每步 O(n)) |
| **值创建计费** | `chargeAllocBytes` 唯一 sink(`src/interp.js:3977–3986`);Vec/Map 字面量、`push`、`join`、`slice`、`map/filter` 等按结果规模计费;`deepCopy` 不重复计费 | 新函数必须明确计费点;否则新 std 成为配额绕过面;`--mem-report`(ADR-034)自动随 sink 观测 |
| **字符串是码点语义、计费是 UTF-16** | `char_len`/`chars`/`get`/`slice_chars` 按码点(`src/interp.js:5306–5343`);`str.index_of` 按码点(`3553–3558`);`chargeAllocBytes` 注释明确「字符串按 UTF-16 长度」(3975);GUIDE 明确登记 wasm `str_cat` 码点 vs UTF-16 分歧(`GUIDE.md:1468/1500`) | 新 utf8/unicode 函数语义必须钉死「码点 / 标量值 / 字节偏移」;**不**新增 wasm 字符串路径,避免在该分歧上再加一条 |
| **字符串可含孤立代理项** | 字面量 `\u{D800}` 合法(lexer 只拒 >0x10FFFF,`src/lexer.js:281`);实测 `"\u{D800}".char_len()=1`、`byte_len()=3`(字节化为 U+FFFD)、`chars().len()=1`;`"\u{1F600}"` 为 `char_len=1, byte_len=4` | `std.utf8.decode` 必须**严格**(非法 → Err),不能复用 `Vec[u8].to_str` 的「U+FFFD 替换」(`src/interp.js:5113–5123`);`utf8.encode` 与 `str.to_bytes` 的宽松行为需明确区分(§4.2) |
| **外部值必然 Untrusted** | `fs.read_file` 返回 `Result[Untrusted[str],str]`、`fs.read_bytes` 返回 `Result[Untrusted[Vec[u8]],str]`(`src/checker.js:568/584`);实测把 `Untrusted[str]` 传入 `std.crypto.sha256(str)` → `M3049`(净槽默认拒污,`5651–5693`) | 若 base64/utf8/compress 只收净载体,则**文件/网络读出的内容不能解码/校验/解压**;必须做载体感知(或显式 `_untrusted` 变体;见 §6.4) |
| **argv 是 `Vec[Untrusted[str]]`** | `fn main(args: Vec[Untrusted[str]]) with io` 可运行;实测 `run args.ming -- --verbose foo` 输出 `2 --verbose foo`(tree/VM 一致) | `std.flag` 的输入天然是 `Vec[Untrusted[str]]`;返回的值必须保污,键由干净 spec 产生 |
| **wasm 只认 `std.math` 直调** | `mathNameOf` 只识别 `math.*`/`std.math.*`(`src/wasm.js:904–911`);`compileCallNum` 对其他 `Field` callee 抛 `Unsupported('非直接调用')`(2172–2179);`STR_IMPORTS` 只有 `str_const/str_cat/str_eq/str_len`(83) | 新 std 模块不加 wasm 导入 → 绝不能进 wasm 快路径;含调用函数按既有回落处理(实测 strict 行为见 §9) |
| **C 后端只认识少数 std 面** | `emitCallRef` 只特判 `math`(1002–1008)、`mem`(1010–1024)、`fs/net/proc`(1031–1042);未识别的 `Field` callee 最终 `Unsupported('调用目标 Field')`(1350),更早还会被 `let 推导 null`/`Vec/Map 形态属 C4` 等具名拒绝 | 新 std 不写 C 发射即 fail-closed;测试只断言 `exit 1` + `C1` 具名拒绝(具体哪条 Unsupported 可随表达式位置变化,§5.5) |
| **`STD_MODULES` 是 api/explain/hover 的唯一来源** | `ming api`(`bin/ming.js:2803–2881`)、`explain`(`src/explain.js:399–424,505–533`)、LSP 模块/成员补全(`src/lsp.js:478–483,498–500,608–614`)均直接读 `STD_MODULES`/`STD_META` | 新增条目即自动出现在三处;不需要改这些工具,但**必须**补 `STD_META`(docs_check [9] 强制)与 `STD_MODULE_DESC`(目前不被 docs_check 强制,需人工) |
| **`Map[i64, *]` 键迭代显示缺陷(已修,v1.27.2 R2)** | **历史问题**:`normKey` 把整数键存为 JS 原语(number/bigint),`keyValue` 把 Number 一律还原成 `V.float`,则范围为所有安全整数范围内的整数键(i64/i32/u8/…)的 `keys/values/items`、`debugStr`、`for-in` 曾显示为 `1.0`;大整数(>2^53)因保持 BigInt 反而正常;`v99.4` 曾锁定 `{1.0: "a", 200.0: "b"}`。**v1.27.2 P0-1 已修(裁决与实现记录见 §8 R2)**:Map 值新增 `__keyTy` 键类型标签(`{kind:'int',bits,signed}` / `{kind:'float',bits}` / `{kind:'bool'}` / `{kind:'str'}`,由声明规格 `spec.ktag` 或字面量键全同标量类型+宽度/符号推断;deepCopy/clone/归一/wire 保留),`keyValue(k, keyTy)` 按标签还原 `V.int(k,bits,signed)`/`V.float(k,bits)`/`V.bool/V.str`(窄键算术保宽);`vToWire`/`wireToV` map 可选 `kt` 字段(旧 wire 缺省保持旧行为;AOT const Map 与 spawn/serve 跨任务一致);不改 `normKey` 存储与 Map 相等语义。整数键显示 `1`、`Map[f64,*]` 整值键仍 `1.0`、>2^53 大 i64 键精确;`v99.4` 黄金预期同步更新(仅显示);`Set-on-Map[i64,bool]` 自此纳入承诺(§158 回归 `v158.1–v158.11`) |
| **新类型名会与用户类型冲突** | 当前 `struct Set { x: i64 }`、`struct Deque { y: i64 }` 合法(`check` exit 0;实测运行输出 `3`);`resolveTypeAst` 内置类型名优先于用户声明(`src/checker.js:1174–1218`)。同族预存缺陷(实测):`struct Vec` + `let a: Vec = ...` 会让 `resolveTypeAst` 对缺类型参数的内置 `Vec` 调用 `go(undefined)` 抛 `TypeError`(`src/checker.js:1083/1176`),无 M 诊断 | 若把 `Set`/`Deque`/`BinaryHeap`/`BitSet` 加为内置类型,会改变这些既有程序里类型标注的含义,甚至触发同款崩溃 → 必须先做显式的稳定契约/保留名裁决(§4.6/§8) |

---

## 2. 目标 / 非目标

### 2.1 目标

1. **补上「std 薄面」中的确定性、纯函数部分**:base64、UTF-8/Unicode 码点、gzip、CLI flag;让代理不必手写这些易错逻辑。
2. **每个实现切片同时满足**:tree 与 VM 逐字一致(共用 `callStd`)、AOT(Vec 参数/结果)可运行、wasm 回落可见且不新增分歧、C 后端具名拒绝、`ming api`/`explain` 自动给出 `panics:`/`cost:`、`docs_check` 全绿、GUIDE 更新。
3. **语义显式**:非法输入用 `Result` 的 `Err`(不 panic、不替换 U+FFFD);不新增 M 码;不新增效果;不新增污点载体;计费按既有 `chargeAllocBytes` 单位逐函数登记。
4. **可回滚**:每个 T 切片一个原子提交/版本;不改变已有函数的行为、AOT wire、诊断码或 `--json` 协议。
5. **为 T2 collections 做完整决策材料**:优先给出不需要新类型的 Option C(既有 Vec/Map mut 方法族);若必须 `std.collections` 模块形态/真泛型容器,给出 Option B 的设计/成本/风险/验收;无论选 C/B 或推迟,其余切片不被阻塞。

### 2.2 非目标(本 ADR 明确不做)

| 不做 | 理由/去向 |
|---|---|
| 完整 Unicode 数据库、`to_upper`/`to_lower`/`is_alpha` 等 Unicode 属性表的扩充、NFC/NFD 规范化 | 这些依赖 Node/V8 自带 ICU/Unicode 版本,跨 Node 版本不可复现;既有 `str.is_alpha` 已用 `\p{L}`(`src/interp.js:5360`)是历史例外;新 `std.unicode` 只做码点算法(标量值校验、计数、码点↔字符串),不扩属性表 |
| `std.utf8` 的流式/增量解码、BOM 自动剥离 | 第一切片只做确定性的一次性校验/解码/编码;BOM 保留(U+FEFF 是合法内容),不隐式改写(实测 `TextDecoder` 默认会剥 BOM,必须用 `ignoreBOM:true` 保持往返) |
| 新效果、异步 I/O、TLS/网络、进程/线程 | 全部纯函数;网络/文件由既有 `fs`/`net` 负责 |
| 新 M 码 | 数据错误走 `Result`/`bool`/`Option`;既有 `M4011`/`M4001` 足够;保持诊断码稳定 |
| 新增污点载体(`Untrusted[...]` 白名单) | 只复用 `str`/`Vec[u8]`/`i64`/`Map[str,str]` 既有载体与投影;不碰 `docs/stability-contract.md:83` 的载体面 |
| wasm 快路径/C 后端发射 | 不加 wasm 导入、不写 C 发射;严格保持既有 fail-closed 资格面(§5.4/§5.5) |
| 惰性迭代器/`Iterator[T]` 类型/流式 `std.iter` | 需要新类型 + 协议 + VM `makeIterator` 改动;另立 ADR。第一版只做急切 Vec 方法 |
| 新内置容器类型(Option B,本首轮) | 见 D3/T2;优先 Option C(既有 Vec/Map mut 方法,无需新类型);Option B 仅在必须模块形态/真泛型容器时另行裁决 |
| 修改既有 `str`/`Map` 语义或修复 `Map[i64]` 预存缺陷 | 不混入 B3(避免行为变更与基线漂移);`Map[i64]` 缺陷应独立登记、按 §8 R2 的成本/契约裁决;走过 Option C 的 Set-on-Map[i64] 前必须先裁决 R2 |
| 在 `docs/quickref.md` 超预算地堆 API | 见 D7;权威细节放 GUIDE/`ming api` |
| 第三方依赖(zlib 以外) | AGENTS §6.3 零第三方依赖;gzip 用 Node 内置 `node:zlib`(§4.3/§8 风险登记) |

---

## 3. 优先级与切片顺序

### 3.1 建议顺序(与 `plan.md:1945` 的「①②③④⑤」关系)

`plan.md:1945` 的 ①–⑤ 是**优先类别**而非强制串行;同格又写「高成本;按需一项项做,别一次铺开」。本 ADR 按「对现有类型系统的侵入度 × 可独立交付性」排序:

| 切片 | 内容 | 新类型? | 新污点载体? | 新 M 码? | 依赖 | 风险/规模 | 结论 |
|---|---|---|---|---|---|---|---|
| **T1** | `std.base64` + `std.utf8` + `std.unicode`(11 函数 / 3 个新模块) | 否 | 否 | 否 | 无 | **低–中**(载体感知分支 + 严格校验 + 文档) | **先做** |
| **T2** | `std.collections`(Set/Deque/BinaryHeap/BitSet):优先 **Option C**(既有 Vec/Map 的 mut 方法族);Option B(新内置类型)另裁 | 否(C)/是(B) | 否 | 否 | Option C:方法面扩展;Set-on-Map[i64] 需先修 R2 或限 str/bool/f64 键;Deque 前端 O(n) | 中(C)/高(B) | **默认做 Option C**;仅当必须 `std.collections` 模块形态或真泛型容器才评估 B |
| **T3** | `std.compress`(`gzip`/`gunzip`) | 否 | 否 | 否 | Node `zlib` | 中(确定性/解压上限/错误码归一) | T1 后做;可裁剪 |
| **T4** | `std.flag`(argv 解析) | 否 | 否 | 否 | `Vec[Untrusted[str]]` 既有类型 | 中(污点契约 + 语法边界) | T1 后做 |
| **T5** | iterator 适配器(Vec 方法) | 否 | 否 | 否 | 既有闭包/HOF 机制 | 中–低(方法表 + 实现 + wasm/C 回落) | 可最后做 |

> **顺序说明**:路线图顺位仍保持 `T1 → T2 → T3 → T4 → T5`(尊重 B3 行把 collections 列第一优先类别)。T2 的 **Option C 不新增语言类型面**,可与其它切片同节奏推进;只有 **Option B** 才需要类型名/类型面裁决(§4.6/§8 R1)。无论 T2 选 C 还是 B,**T3/T4/T5 不应被 T2 阻塞**;若选 B,请先对四个类型名与类型面规则作出明确裁决。

### 3.2 每个切片的「完成」定义(通用门槛)

1. `node tests/run.mjs` 全量 0 失败(含新分节与既有 §135 API 动态覆盖、§62 std.str 回归);
2. `node tests/fuzz.mjs --seed 44044 --count 40` 0 分歧(扩展生成器见 §6.2);
3. `node tests/docs_check.mjs` 全绿(新模块/函数进 `STD_META`;预算、测试计数、版本链按 §5.7/§5.9 同步);
4. tree / VM 默认 / `--strict-wasm` / `--no-wasm` 行为符合 §6.1 矩阵;`ming cc --emit-c` 仍 fail-closed;
5. `ming api <新模块>`、`ming explain <调用点> --json` 输出签名/effects/`panics:`/`cost:`;LSP hover 不回归;
6. GUIDE §18 新小节 + 修订记录;quickref 预算不破;无未交付声明;

---

## 4. API 草案(逐片;签名 = 草案,实现前须评审)

> 约定:`a`/`b` 等是展示参数名(与 `src/stdmeta.js` 的 `PARAM_NAMES` 一致);`Vec[u8]` 表示字节向量;`Err` 的文本**不包含输入内容**(只含位置/长度/固定原因),保证即使实参是污值也不会经 `Err` 洗白(污点载体感知时 `Err` 仍是净 `str`,与 `json.parse`/`bin.unpack` 先例一致)。

### 4.1 T1-a `std.base64`(纯函数,无效果)

| 函数 | 签名(展示) | 错误/panic | 复杂度 | 说明 |
|---|---|---|---|---|
| `encode` | `fn encode(a: Vec[u8] \| Untrusted[Vec[u8]]) -> str \| Untrusted[str]` | 仅配额 `M4011` | O(n) | RFC 4648 标准字母表 `A–Z a–z 0–9 + /`,固定 `=` 填充,无换行;空输入 → `""`;ASCII 输出长度 `4*ceil(n/3)` |
| `decode` | `fn decode(a: str \| Untrusted[str]) -> Result[Vec[u8], str] \| Result[Untrusted[Vec[u8]], str]` | 数据错 → `Err`(不 panic);仅配额 `M4011` | O(n) | **严格**解码;见下 |

`decode` 的严格规则(与 Node `Buffer.from(s,'base64')` 的宽松行为**故意不同**;实测后者接受 `AB==`/`A===`/`!!!!`/无填充 `AQ`/URL-safe `-_8=`):

1. 长度必须是 4 的倍数(含空串 `""` → `Ok([])`);
2. 只接受标准字母表与 `=`;任何非 ASCII、空白/换行、`-`/`_`、内部 `=` → `Err`;错误只报 0 基字符位置/长度,不回显输入;
3. `=` 只出现在最后 1–2 位,且同一 quadruple 中数据字符数必须为 2 或 3(无 `=` 则 4);`====`/`A===`/`AB=C` 等 → `Err`;
4. **非零尾随位 → `Err`**(例:`AB==` 的第二个字符 `B` 低 4 位非零,按 RFC 是非规范编码;`AA==` 才合法)——保证「一个字节序列 ↔ 一个 base64 串」一一对应,也便于差分/确定性测试;
5. 输入为 UTF-16 字符串,但只接受 ASCII 码元(>0x7F → `Err`),因此 `char`/`byte` 口径无歧义。

**污点**:`decode(Untrusted[str])` → `Result[Untrusted[Vec[u8]], str]`,输出 Vec 置 `__taint=true` 且元素按 `taintBytesOf` 打 i64 标签(与 `fs.read_bytes`/`str.to_bytes` 的载体形态一致,`src/interp.js:3264–3269/5288–5292`);`encode(Untrusted[Vec[u8]])` → `Untrusted[str]`(输入 `__taint` 为真时输出 `__taint=true`)。干净输入 → 干净输出;`Err` 永远净 `str`。

**计费**(新函数统一规则,见 §6.5):`encode` 按输出 str 的 UTF-16 长度(`out.length`,ASCII 时等于字符数);`decode` 按输出 Vec 元素数(字节数);在结果创建后 `chargeAllocBytes(n, span)`;不估算、不预扣;配额超限 → `M4011`(消息/退出码/span 语义与既有一致)。

**非目标**:不做 `encode_url`/`decode_url`、不自动去填充、不做流式(另议)。

### 4.2 T1-b `std.utf8` 与 `std.unicode`(纯函数,无效果)

`std.utf8` 管**字节级 UTF-8**:

| 函数 | 签名(展示) | `STD_MODULES` 参数位 | 错误/panic | 复杂度 | 说明 |
|---|---|---|---|---|---|
| `is_valid` | `fn is_valid(a: Vec[u8]) -> bool` | `'outbytes'`(接受净/污字节) | 无 | O(n) | 严格 UTF-8 合法性(拒绝过长编码/代理项编码/`>U+10FFFF`/截断/游离续字节);BOM 作为内容允许;不分配结果 |
| `decode` | `fn decode(a: Vec[u8] \| Untrusted[Vec[u8]]) -> Result[str, str] \| Result[Untrusted[str], str]` | 载体感知特例 | 非法 → `Err`;配额 `M4011` | O(n) | 严格解码;**保留 BOM**(`ignoreBOM:true`);空 → `Ok("")`;Err 只报 0 基字节偏移 + 固定原因;输出按 UTF-16 长度计费 |
| `encode` | `fn encode(a: str \| Untrusted[str]) -> Result[Vec[u8], str] \| Result[Untrusted[Vec[u8]], str]` | 载体感知特例 | 未配对代理项 → `Err`;配额 `M4011` | O(n) | **严格编码**:输入含孤立代理项即 `Err`(位置 = UTF-16 索引);合法输入按 UTF-8 编码;输出按字节数计费 |
| `char_count` | `fn char_count(a: Vec[u8]) -> Result[i64, str]` | `'outbytes'` | 非法 → `Err`;无配额 | O(n) | 数 Unicode 标量值;不构造 str;Err 同 decode |
| `char_boundary` | `fn char_boundary(a: Vec[u8], b: i64) -> bool` | `'outbytes'` | 无 | O(1) | 结构边界:`0 ≤ b ≤ len` 且(`b == len` 或 `a[b]` 不是 `10xxxxxx` 续字节);**不**检查整串合法性(调用方需配合 `decode`/`is_valid`);越界 → false |

> 实现备注:`decode` 用 Node 全局 `TextDecoder('utf-8', {fatal:true, ignoreBOM:true})`(Node ≥18 自带;实测 `ignoreBOM:false` 会剥 BOM,`true` 保留;过长编码抛错);也可用手写验证器。两者语义以本表测试向量为准(不依赖错误文本)。`encode` 对孤立代理项的拒绝与既有 `str.to_bytes()` 的宽松替换(U+FFFD)**不同**,GUIDE 必须明确:需要「先验证再编码」用 `utf8.encode`;需要对任意字符串做宽松 UTF-8 编码用 `s.to_bytes()`(既有行为不变)。

`std.unicode` 管**码点/标量值**(纯算法,不查 Unicode 属性表):

| 函数 | 签名(展示) | 参数位 | 错误/panic | 复杂度 | 说明 |
|---|---|---|---|---|---|
| `char_len` | `fn char_len(a: str) -> i64` | `'outstr'`(计数输出净) | 无 | O(n) | 码点数量;与 `s.char_len()` 同口径(`[...s].length`,共享同一 helper,禁止两份实现);孤立代理项按 1 个码点计(实测既有行为) |
| `codepoints` | `fn codepoints(a: str) -> Vec[i64]` | 仅净 `str` | 配额 `M4011` | O(n) | 每码点一个 i64(JS `[...s]`/`codePointAt(0)`);孤立代理项按 UTF-16 码元值 `0xD800–0xDFFF` 出现(与既有 `str` 码点口径一致;文档明示);输出元素数计费;`from_codepoint(codepoints(s)[i])` 对孤立代理项会 `Err`(标量值定义) |
| `is_scalar` | `fn is_scalar(a: i64) -> bool` | 净 i64 | 无 | O(1) | `0 ≤ cp ≤ 0x10FFFF` 且非 `0xD800–0xDFFF` |
| `from_codepoint` | `fn from_codepoint(a: i64) -> Result[str, str]` | 净 i64 | 非标量 → `Err` | O(1) | 用 `String.fromCodePoint`;`Err` 不回显输入内容(只报值域问题);输出 str 计费 |

**为什么把 `utf8` 与 `unicode` 分开**:前者是字节↔文本的**严格编解码**,后者是码点值域/计数的**算法**;`std.unicode` 不引入 ICU 版本依赖的字符分类/大小写/规范化(§2.2),跨 Node 版本稳定。`std.unicode.chars` 不新增(用既有 `str.chars()`);`std.utf8.decode` 后即可用既有 `str` 方法做字符操作。

**char 边界/迭代口径汇总**:「字符」= Unicode 码点(与现有 `str.char_len/chars/get/slice_chars/index_of` 一致);「标量值」= 排除孤立代理项的码点;「字节」= UTF-8 字节(`Vec[u8]`)。`std.utf8.char_boundary` 与 `char_count`/`decode` 保证按字节切分不会切在多字节序列中间;`std.unicode.codepoints` 与 `std.utf8` 的编码互换对合法标量串是精确往返,对含孤立代理项的串则显式不承诺(`encode` 走 `Err`,既有 `to_bytes` 走 U+FFFD 替换)。

### 4.3 T3 `std.compress`(纯函数,无效果;gzip 只用 Node 内置 `node:zlib`)

| 函数 | 签名(展示) | 错误/panic | 复杂度 | 说明 |
|---|---|---|---|---|
| `gzip` | `fn gzip(a: Vec[u8] \| Untrusted[Vec[u8]]) -> Result[Vec[u8], str] \| Result[Untrusted[Vec[u8]], str]` | 配额 `M4011`;zlib 内部失败 → `Err`(无内容) | O(n)(宽松上界;实际由 zlib 决定) | 单成员 gzip;压缩级别固定 `6`;输出 Vec 字节数计费;输入污 → 输出 Vec 污(同 base64) |
| `gunzip` | `fn gunzip(a: Vec[u8] \| Untrusted[Vec[u8]], b: i64) -> Result[Vec[u8], str] \| Result[Untrusted[Vec[u8]], str]` | 数据错 → `Err`;`max_out` 超限/非法 → `Err`;配额 `M4011` | O(n + 输出) | `b = max_out`(字节):必须 `1 ≤ max_out ≤ 268435456`(256 MiB),否则 `Err`——**0 也必须 Err**:Node 的 `maxOutputLength` 要求 ≥1,实测 `zlib.gunzipSync(gzipSync(''),{maxOutputLength:0})` 抛 `ERR_OUT_OF_RANGE: must be >= 1`;实现不得把 0 传给 zlib(先特判 `max_out <= 0` → Err)。使用 `zlib.gunzipSync(buf,{maxOutputLength:maxOut})`(实测超限 `ERR_BUFFER_TOO_LARGE`);支持 zlib 默认的多成员拼接语义(Node 24 探针:两个 gzip 成员的拼接 `gunzipSync` 得 `ab`;实现时用测试锁);尾随非 gzip 字节 → `Err` |

**确定性/字节级合同**:

- 用 `zlib.gzipSync(data, {level: 6})` 后**归一化头**:MTIME(偏移 4–7)=0;OS(偏移 9)=255(unknown)。实测 Node 24 默认已写 MTIME=0,但 OS=10(平台相关),且 XFL 随级别变化;归一化只改头 10 字节中无校验的字段(CRC32/ISIZE 只覆盖解压数据),不需要重算校验;
- **承诺**:同一 Node/zlib + 同一输入 → 逐字节相同;**不承诺**跨 Node/zlib 版本或跨平台压缩字节相同(压缩流由 zlib 实现决定;CI 矩阵为 Node 18/20/22,见 `.github/workflows/ci.yml:42–44`,Node 24 仅本机探针——矩阵下只用往返/头字段断言,不钉整段压缩串黄金);
- 错误文本**不**透传 zlib 的英文消息(跨版本可能变化);按 `e.code` 分类为固定中文文本(`Z_DATA_ERROR`/`Z_BUF_ERROR` → 非法 gzip 数据;`ERR_BUFFER_TOO_LARGE` → 超过上限;`ERR_OUT_OF_RANGE` 也纳入防御映射——合法域已特判,不应到达,到达即视为参数非法并归入固定 Err),不包含输入内容(污值安全);
- `gunzip` 的 256 MiB + `max_out` 是解压炸弹边界;`--max-alloc` 计费在成功解压后按输出字节计入(与 `read_bytes_range` 成功后才计费、`fs.read_file` 先 stat 的既有口径一致);**如实登记**:zlib 的同步 convenience API 在返回前已分配临时输出缓冲,其峰值由 `max_out` 硬上限约束,`--max-alloc` 不阻止那一刻的临时内存(§6.5/§8 R3)。

**是否值得引入 gzip 复杂度**:值得,但只做上述受约束封装;**如果本波只能砍一项,建议砍 T3**(base64/utf8/flag/iterator 的收益/成本比更高;T3 的 zlib 版本与解压上限是需要长期解释的负担)。

### 4.4 T4 `std.flag`(纯函数,无效果)

**签名草案**:

```
fn parse(args: Vec[Untrusted[str]], bools: Vec[str], values: Vec[str])
  -> Result[(Map[str, Untrusted[str]], Vec[Untrusted[str]]), str]
```

- 输入:`args` = `main` 收到的 argv(`Vec[Untrusted[str]]`,不含程序名);`bools` = 不接受值的长选项名(如 `["verbose","dry-run"]`);`values` = 需要值的选项名(如 `["output","count"]`)。两者都是**干净**的用户字面量/spec。
- 语法(v1,刻意最小):
  - 长选项仅 `--name`(bool)与 `--name=value` / `--name value`(value);**不支持**短选项/合并短选项(`-v`)——另议;
  - `--` 之后全部为位置参数;`-` 单独作为位置参数;以 `-` 开头但不在声明内的 token → `Err`;
  - value 选项的 `--name` 后取下一个 token 作为值(即使它以 `-` 开头,如 `--n -5`),缺失 → `Err`;
  - bool 选项带 `=...` → `Err`;重复出现同名选项:**最后一次胜出**(值覆盖;Map 的插入序保持在第一次出现的位置;确定性);
  - 未声明的 `--foo` → `Err`;错误文本只含 0 基位置/固定原因,不回显 token;**不**把 `Err` 变污;
  - spec 非法(空名/重复名/同时列在 bools 与 values/名字含 `=` 或空白)→ **`M4001`**(程序员错误;spec 是干净值,可出现在消息中;与 `fmt.align`/`re` 非法模式同族)。
- 返回:`Ok((flags, positional))`;`flags` 的键 = 声明的干净名字,值 = `Untrusted[str]`(bool 选项出现时值为 `"true"`,仅用于 `has()`/存在性判断;value 选项值为 argv 原串);`positional` 保持原序。调用方用 `flags.has("verbose")`/`flags.get("output")`(返回 `Option[Untrusted[str]]`,在 `Untrusted[str]` 方法面里继续 `parse_i64`/`sanitize_cli_path`/打印/写文件)。
- 复杂度:O(总字符数);分配:结果 Map 条目 + positional 元素按 1 计(§6.5);值字符串复用 argv 值(不重复计费)。`panics: M4001(非法 spec), M4011(内存配额)`。
- 污点:不做载体分派特例(参数/返回都是普通既有类型:第一个参数是 `Vec[Untrusted[str]]`,没有干净输入版本;若要给内部构造的参数用,可以先 `unstr.mark` 或另议 `parse_clean`)。这保证任何解析结果都不会把 argv 内容洗成净 `str`。

### 4.5 T5 iterator 适配器(先做 Vec 方法;无新类型)

在 `Vec` 方法面新增(急切、返回新 Vec;不改调用方,符合值语义):

| 方法 | 签名(展示) | 语义/边界 | 计费 |
|---|---|---|---|
| `take` | `take(n: i64) -> Vec[T]` | 前 `min(max(n,0), len)` 个元素;`n ≤ 0` → 空;`n ≥ len` → 全量(不 panic,不做索引越界) | 输出元素数 |
| `skip` | `skip(n: i64) -> Vec[T]` | 跳过前 `min(max(n,0), len)` 个;`n ≤ 0` → 全量;`n ≥ len` → 空 | 输出元素数 |
| `enumerate` | `enumerate() -> Vec[(i64, T)]` | 每个元素配 0 基索引,保序 | 输出元素数 |
| `zip` | `zip(other: Vec[U]) -> Vec[(T, U)]` | 长度 = `min(len, other.len)`,保序;类型 `U` 由 `other` 推断 | 输出元素数 |

- 沿用既有 Vec 方法的泛型类型推断(与 `Vec.map/filter/fold` 同一套 `Vec[T]` 表示,`src/interp.js:5177–5200`),不需要新类型;本组方法**不**接收闭包(更简单、无效果/挂起问题)。
- **不是惰性的**:每一步都产生新 Vec;不承诺无穷流/流式。真正的惰性 `Iterator[T]` / `std.iter.map/filter/fold`(带状态、闭包、`next()`)需要新类型 + 协议 + checker 泛型特例 + VM `makeIterator`(`src/vm.js:1886–1927`)/ tree `iterate`(`src/interp.js:2516–2543`)双改,另立 ADR。
- wasm/C:`Vec.take/skip/...` 是方法调用,wasm 已有「非直接调用」回落;`ming cc` 发射期对未知 Vec 方法 `C1 拒绝`(既有 `Vec.<m>(C3 面)` 等,`src/cbackend.js:1135/1141`);AOT 纯字节码可运行(方法在宿主 VM 的 `callMethod` 中实现)。
- **LSP 方法补全现状**:本地 `Vec`/`Map` 值不走 `typeOfLocal`(仅 struct,lsp.js:443–457);`membersOfBase`(601–628)也不枚举内置容器方法。因此新 Vec 方法不会自动出现在补全中;本轮只测既有补全/hover 不回归,若要内置方法补全另开 LSP 增强(不混入 T5)。
- 若维护者坚持「必须是 `std.iter` 模块」:必须为泛型函数增加 `checkStdCall` 特例(参照 `sync`),并为类型参数/返回值做推断;成本明显高于 Vec 方法,本 ADR 不建议首轮这样做。

### 4.6 T2 `std.collections`(三路线:优先 Option C;Option B 另裁)

#### 4.6.1 三条路线

**Option A(纯函数模块,使用现有 Vec/Map/Map[u8])——否决**:

- 值语义合同下纯函数不得改写实参、必须返回新容器:因此 `heap_push(h: Vec[i64], x: i64) -> Vec[i64]` 必须在返回前自建副本(O(n))再上滤;`deque_push_front`/`bitset_set` 同理。tree 的调用点 `deepCopy` 只是额外一层,VM 对 std 实参不拷贝(§1.3);无论引擎如何,O(n) 来自 API 形状(不能改调用方,只能返回新容器),**不能把「引擎会拷贝实参」当依据**。
- `Set = Map[K,bool]`:在 `Map[str,bool]`/`Map[bool,bool]`/`Map[f64,bool]` 上成立;但 `Map[i64,*]` 有预存缺陷(§1.3/R2),在修复前**不能**作为整数集合的等价物;`Map` 的键白名单也只允许 `int/float/bool/str`(`src/checker.js:7139–7146`),结构体/Vec 做集合仍需新类型。
- 结论:Option A 只能做「教学/小数据」级别,且会永久占用 `std.collections` 名字并妨碍迁移到 C/B;不推荐。

**Option C(在既有 Vec/Map 上加 mut 方法族)——推荐(若模块形态不是硬要求)**:

- `BinaryHeap`:在 `Vec[T]` 上新增 mut 方法族,如 `heap_push(x: T)`、`heap_pop() -> Option[T]`、`heap_peek() -> Option[T]`、`heapify()`;复用既有 Vec 原地 mut 机制(`Vec.push/pop/sort/...` 在 `src/interp.js:5073–5246`,已是原地 mut;checker `MUT_METHODS`/`METHOD_NAMES` 789–803、`vecMethod` 6009+);无新类型/值表示/deepCopy/wire/AOT。`T` 用既有可比较标量(int/float/str,对齐 `Vec.sort` 的 `src/interp.js:5142–5147` 口径);接收者必须 `mut`(`checkMutReceiver` 5924)。
- `BitSet`:在 `Vec[u8]` 上新增 mut 方法族,如 `bit_set(i)`、`bit_clear(i)`、`bit_test(i) -> bool`、`bit_count() -> i64`;越界 → 既有 `M4003`(与 Vec 索引一致);置位/测试 O(1)、计数 O(n);元素类型限定 u8 由 `vecMethod` 校验。
- `Set`:基于既有 `Map[K,bool]`(K 允许 `int/float/bool/str`,checker 7139–7146),文档化 `has/set/delete/len`;可选再加 `Map.add(k)`/`Map.remove(k)` 便利 mut 方法(同样只加 `METHOD_NAMES.map`/`MUT_METHODS`/`mapMethod`/`mapMethodImpl`)。**整数键(i64/i32/u8)受 R2 影响:Set-on-Map[i64] 必须先裁决/修复 R2;不修时只承诺 str/bool/f64 键的 Set 用法。**
- `Deque`:Vec 已有尾部 `push/pop`;前端 push/pop 若做可加 `push_front`/`pop_front`,但为 **O(n)**(`insert(0)`/`remove(0)`/splice);不提供 O(1) 双端队列——那需要 Option B 或改 Vec 表示(不做)。可混合(尾部用 Vec,前端 O(n) 明确登记)或只登记该限制。
- **限制(必须写明)**:Option C **不是** `std.collections` 模块命名空间,而是 Vec/Map 方法面扩展;不提供新类型名、泛型容器、独立类型 `for-in`(Vec/Map 原本可迭代);`ming api`/`STD_META` 不列这些方法(它们不是 std 函数,`STD_MODULES`/`STD_META` 计数不变);文档进 GUIDE §10 Vec/Map 方法表与 §18 说明;LSP 目前对本地 Vec/Map 值**不提供方法补全**(`typeOfLocal` 仅 struct,lsp.js:443–457;`membersOfBase` 601–628),新方法不会自动出现在补全中(若要补全另开 LSP 增强,不混入本片)。
- **成本(中)**:checker `METHOD_NAMES.vec/map` + `MUT_METHODS` + `vecMethod/mapMethod` 分支;interp `vecMethodImpl/mapMethodImpl` 实现与计费(§6.5);正/反/边界/配额/tree-VM/strict-wasm/C1/AOT 测试;GUIDE/quickref。**无** checker 类型种类、`V` 新 tag、deepCopy、AOT wire、artifact version 改动;wasm/C 对未知方法既有 fail-closed(`非直接调用`/C1 拒绝)。
- **若坚持 `std.collections` 模块形态而排除 C**:理由 = Option C 的 API 挂在 Vec/Map 接收者上,不是 `std.<module>` 命名空间;要模块形态只能选 Option B(新类型;或另立「std 源码库」机制,超出本 ADR)。**本 ADR 推荐:默认 Option C;若维护者要求模块形态/真泛型容器,则走 Option B 并先做类型面裁决。**

**Option B(新内置容器类型 + 方法)——可行但高成本,需单独批准**:

- 类型(建议名,须与维护者确认):`Set[T]`、`Deque[T]`、`BinaryHeap[T]`(T 限 `int/float/bool/str`,同 Map 键的「值语义可比较」约束)与 `BitSet`(非泛型,`new_bitset(n_bits: i64)`)。
- 构造器(草案):`std.collections.new_set()`/`new_deque()`/`new_heap()` 返回 `Set[T]/Deque[T]/BinaryHeap[T]`,用 `let s: Set[i64] = std.collections.new_set();` 的标注推断 `T`(STD_MODULES 中 `ret` 用 `tvar()` 占位,与 `sync` 的占位风格一致;checker 特例保证每次调用返回新鲜推断变量;不写标注时报「无法推断空容器元素类型」,参照空 `Vec`/`Map` 字面量 `M3003`,`src/checker.js:7154–7157`)。`new_bitset` 的容量是 `i64`,负数 → `M4001`(程序员错误)。
- 方法草案(仅列首轮;省略 `clone` 以外的高级组合子):
  - `Set[T]`: `len/is_empty/insert(x: T)->bool/remove(x: T)->bool/contains(x: T)->bool/clear()/clone()/to_vec()->Vec[T]`(插入序;不承诺排序);
  - `Deque[T]`: `len/is_empty/push_back/push_front/pop_back()->Option[T]/pop_front()->Option[T]/front()/back()->Option[T]/clear/clone/to_vec()`;
  - `BinaryHeap[T]`: `len/is_empty/push(x: T)/pop()->Option[T]/peek()->Option[T]/clear/clone/to_vec()`(min-heap;相等值次序只承诺确定性,不承诺稳定;T 的比较按既有标量比较口径);
  - `BitSet`: `new_bitset(n)/set(i)/clear(i)/test(i)->bool/count()->i64/len()->i64`(越界 → `M4003` 同族;与 `Vec` 索引越界一致)。
- **首轮不做 `for ... in` over 新容器**(用 `.to_vec()`),避免改 tree `iterate` 与 VM `makeIterator` 双点;若做,必须两处同改(§5.3)。
- **不做 `==`/排序等新运算面** unless 明确裁决;`isComparable` 需为新类型定义(Set 是无序的,需按集合语义;本轮可拒绝 `==`,返回既有 `M3008` 族)。这与「不新增操作符重载」一致,但要在 GUIDE 写明。

#### 4.6.2 Option B 成本(证据见 §5.1–§5.3)

- checker:新类型种类 `{k:'set',el}` 等;`occurs/unify/typeStr/annotationFixType/resolveTypeAst/typeContains*/deepResolveT/checkJsonCompatible/checkJoinNotStored/wireableRetType/isComparable` 等分支要逐一对齐(实测 `rg -c "'vec'"` 的匹配**行数**:checker 32、interp 20、vm 8、wasm 9、cbackend 4、artifact 2;这只是字面量 `'vec'` 的下界,另有 `mkVec`/专门函数);
- 值语义:`deepCopy` 新分支、`displayStr/debugStr`、`valueEquals`、可能的元素归一(`__elemTy` 先例)、`vToWire/wireToV`、`--max-alloc` 计费;
- 新类型名与用户 `struct Set` 冲突(实测合法);需裁决保留名策略;
- AOT:签名 wire(`artifact.js:65–82`)与 `ARTIFACT_VERSION`(当前 3,接受 2..3,`tests/run.mjs:24403` 逐字锁定)需决策:加 wire 分支并升版本(改测试)或 `ming build` 对含新类型程序回退源码模式(`bin/ming.js:2389–2451` 的既有 fallback 机制);
- wasm:新类型在 `isEligibleShape`/`isNumericSig` 均不匹配 → 自动不资格,strict 可见回落;C 后端类型推断不认识 → 具名拒绝;这两项是「免费 fail-closed」,但需测试锁定;
- `spawn`/`spawn_all`:`wireableRetType` 默认拒新类型 → 需明确报 M3002(或扩展 wire,增加测试面);
- 文档/API/LSP:typeStr/LSP hover/`ming api` 自动渲染依赖上面 typeStr 的落地;需 GUIDE 新章节、类型标注语法测试、`docs/check` 相关计数;
- 结论:**这是一个独立的语言特性批**,不应与纯函数 std 补丁混成一个提交;且若 Option C 已先落地,B 的 API 迁移/重复面需另行处理。

---

## 5. 接入点清单(精确文件/函数/行号;基线 `dd48978`)

> 行号是当前工作树快照;实现时若漂移,以函数名/符号为准。以下「必须改」与「自动生效/不需改」分开列。

### 5.1 checker:`STD_MODULES` → 类型系统(核心)

**T1/T3/T4/T5(无新类型)必须改**:

| 位置 | 要做的事 | 证据/说明 |
|---|---|---|
| `src/checker.js:519–782` `STD_MODULES` | 新增 `base64`/`utf8`/`unicode`/`compress`/`flag` 模块条目;`mF(...)` 写参数/返回/`effect`(纯函数不加 effect);载体感知函数的 `params` 仍写净类型,`ret` 写净结果(供兜底/展示) | 与 `re`/`bin`/`crypto` 纯模块同构(594–650);`json.parse` 的 `ret` 也写净版(752) |
| `src/checker.js:5353–5694` `checkStdCall` | **普通函数**:不改,走通用路径(5574–5693):`f.fn.effect` 无则跳过效果、arg 数/类型统一、`outstr/outbytes` 分支在 5667–5682、`checkPtrArgs/checkSliceArgs` 在 5691–5692、返回 `f.fn.ret` 在 5693。**载体感知 codec**:参照 `json.parse`(5589–5600)在通用循环前加分支:按实参类型是 `Untrusted[str]`/`Untrusted[Vec[u8]]` 还是净载体,返回 `Result[Untrusted[...], str]`/净版;注解/错误信息同 json.parse 的 `M3049` 口径。**`outbytes`/`outstr` 谓词/计数**不需要专门分支(通用分支即可) | 先例:json.parse 两域接缝 5584–5600;stringify_untrusted 5610–5622;bin.unpack 载体感知 5623–5650 |
| `src/checker.js:789–803` `METHOD_NAMES` / `MUT_METHODS` | T5:在 `METHOD_NAMES.vec` 加 `take/skip/enumerate/zip`(不改 `MUT_METHODS`,它们非 mut)。**T2 Option C**:在 `METHOD_NAMES.vec` 加 `heap_*`/`bit_*`,必要时在 `METHOD_NAMES.map` 加 `add`/`remove`;把要原地改的 `heap_push/heap_pop/heapify/bit_set/bit_clear`(及 `Map.add/remove`)加入 `MUT_METHODS`(注意 `MUT_METHODS` 按**方法名**全局判 mut,只影响有该方法的接收者)。**T2 Option B(若批准)**:为新类型加方法白名单,必要时把 `push_back/push_front/pop_back/pop_front/insert/remove/...` 等加入 `MUT_METHODS` | Vec/Map 方法分派入口 `checkMethodCall` 5804–5806;`vecMethod` 6009+;`mapMethod` 6278+ |
| `src/checker.js:6009–6238` `vecMethod` | T5:新增 4 个方法分支,返回 `mkVec(...)` 与既有一致;arity/类型错误用 `M3002`/`M3015` 既有码 | 参照 `slice` 6129–6133、`map/filter/fold` 6088–6118 |
| `src/checker.js` 其他类型工具(T1/T3/T4 **不需**) | `resolveTypeAst` 1080–1218 已能解析现有 `Vec/Map/Result/Option/Untrusted/str/i64/...`;新 T1/T3/T4 类型全在其中 | 新模块签名不引入新类型种类 |

**T2 Option C(推荐;不新增类型种类)**:只需 `METHOD_NAMES.vec/map` + `MUT_METHODS` + `vecMethod/mapMethod` 新增方法分支(元素类型限制在 `vecMethod` 内判:heap 限可比较标量、bitset 限 `Vec[u8]`;`Set` 用 Map 现有方法与文档;Map `add/remove` 可选);**不新增** `mkSet`/unify/typeStr/resolveTypeAst/wireableRetType/AOT wire 等类型面改动(下方 Option B 清单不适用)。Set-on-Map[i64] 受 R2 前置约束。

**T2 Option B(若批准,必须改;列清单以便估算)**:

| 位置(行号) | 现状 | 需扩展 |
|---|---|---|
| `src/checker.js:1–15` 类型注释 + `32–56` `mkVec/mkMap/...` | 类型种类枚举 | 新 `mkSet/mkDeque/mkHeap/mkBuiltinBitSet`(或等价) |
| `98–117` `occurs`;`128–175` `unify`;`177–214` `typeStr` | 递归遍历 vec/map/opt/res/tuple/fn/range/ptr/slice/untrusted/future/join/struct/enum | 新类型分支(元素/键值/位宽);`typeStr` 渲染如 `Set[i64]`、`Deque[str]`、`BinaryHeap[i64]`、`BitSet` |
| `223–242` `annotationFixType` | 标注回写白名单 | 新类型在修复处方中是否可写(若含泛型参数需判 null) |
| `338–355` `isComparable` | 结构相等判断 | 新类型的相等语义(建议首轮拒绝 `==`) |
| `1080–1218` `resolveTypeAst` | 内置类型名优先(1102–1202) | 新类型名解析 + 用户同名类型冲突策略;`checkMapKey` 复用或哈希约束 |
| `1975–1986` `wireableRetType` | spawn 返回白名单 | 默认拒(应产生 M3002;测试) |
| `1990–2009` `checkJoinNotStored` | 容器递归 | 新类型递归(Join 不得入列) |
| `5311–5314` `checkJsonCompatible` | Json 兼容检查 | 新类型拒绝(同 Map/Vec 的 M3033 口径) |
| `7521–7583` `typeContainsPtr/Slice/Untrusted` | 逃逸/污点递归 | 新类型分支 |
| `7613–7643` `deepResolveT`/`substTypes` | 泛型代换/解析 | 新类型递归 |
| `5697–5812` `checkMethodCall` | 按 `r.k` 分派 | 新类型分支 + 方法实现(参照 `vecMethod`/`mapMethod`) |
| `7139–7146` `checkMapKey` | 键类型白名单 | `Set[T]` 元素约束复用/复制;报 M3044 或新语义(不新增码建议沿用 M3044 文本) |
| `checkMutReceiver` 5924 | mut 接收者 | 新类型 mut 方法复用 |
| `src/lsp.js`/`src/doc.js` | 由 `typeStr`/AST 泛化渲染 | 新类型标注由 `sigType` 的 TName 自动渲染;LSP hover 依赖 explain/checker,需新增类型测试 |

### 5.2 interp:`callStd` 实现、实参拷贝、计费、污点

| 位置(行号) | 要做的事 |
|---|---|
| `src/interp.js:3177–3802` `callStd` | 新增 `case 'base64.encode'`/`'base64.decode'`/`'utf8.*'`/`'unicode.*'`/`'compress.*'`/`'flag.parse'` 分支;纯函数在 switch 内直接返回 `V.str/V.vec/V.bool/V.enumv('builtin-res',...)`;未知/std 未实现仍是 3800–3801 的 `M4001 内部错误`(不是用户可达路径) |
| `src/interp.js:2940–2944` 与 `src/vm.js:1460–1494/1496–1535/1855–1856` | **不依赖调用点拷贝**:tree 的 Field 分支对 std 实参 `deepCopy`(2940–2944);VM 的 `OP.CALL`/`OP.CALLMETHOD` 的 stdmod 分支(1503–1505,在 1523 的 `methodArgsNeedCopy` 之前)与 `callValue` 的 stdfn 分支(1855–1856)**不拷贝**。T1/T3/T4 的实现必须只读 `args`(不得 push/set/原地改);加 tree+VM「调用后实参不变」回归(§6.7);T5 Vec 方法 / T2 Option C 的 mut 方法在接收者上原地修改,接收者非 mut 时 checker 拒绝 |
| `src/interp.js:3971–3986` `chargeAllocBytes` | 新函数按 §6.5 结果规模调用 `this.chargeAllocBytes(n, span)`;**span 用调用点 span**(`callStd` 的 `span` 参数),使 `--mem-report`(ADR-034)位置正确 |
| `src/interp.js:3535–3547` `str.join` | 计费先例(输出长度);`src/interp.js:5373–5377` `to_bytes` 字节计费先例;`src/interp.js:5206–5215` `Vec.slice` 计费先例 |
| `src/interp.js:568/572` `taintStr`/`taintBytesOf`;`3250–3272` `fs.read_bytes`;`5283–5298` `strMethodImpl` | 载体感知 codec 的输出打标先例:污 str → `__taint=true`;污 Vec[u8] → `__taint=true` + 元素 i64 标签(与 read_bytes/to_bytes 对齐);干净输入不标记 |
| `src/interp.js:3574–3584` `json.parse`;`3574` 的 `__taint` | 载体分派/污进污出的运行时先例;`Err` 文本始终净(不回显内容) |
| `src/interp.js:4280–4316` `binPack/binUnpack` | 纯函数 helper 的写法/`Err` 文本风格参考(不 echo 内容,位置/长度信息) |
| `src/interp.js:4990–5046` `callMethod` | T5 新 Vec 方法、**T2 Option C** 的 heap/bit 方法在 `5073–5246` `vecMethodImpl` 加 case(Set/Map `add/remove` 在 `5249–5275` `mapMethodImpl`);`dispatchDepth` 守卫(5002/5043)保持。**T2 Option B** 才需要 `case 'set'` 等 + `V` 构造器(`41–74`) |
| `src/interp.js:88–161` `deepCopy`;`164–175` `displayStr`;`375–420` `valueEquals`;`2516–2543` `iterate`;`5751–5834` `vToWire/wireToV` | T1/T3/T4/T5 **不需新分支**(只用既有 str/vec/map/tuple/Result/bool/i64);**T2 Option C 也不需**(Vec/Map 既有值表示);只有 **T2 Option B** 全部需要(§5.1–§5.3) |

### 5.3 compiler / VM / AOT(自动生效点与 T2 例外)

| 位置(行号) | 现状 | 对 B3 的含义 |
|---|---|---|
| `src/compiler.js:1341–1348` 模块绑定 `use std.x` → `__stdmod:<mod>`;`1377–1379` `std.<mod>` 字段;`1498–1502` `mod.fn(...)` 方法形式 → `CALLMETHOD` | 通用,不按模块名特判 | **T1/T3/T4 不改 compiler**;`std.<mod>.<fn>` 与 `use std.<mod>; mod.fn(...)` 都自然落入 `CALLMETHOD` + `__stdmod` 常量 |
| `src/compiler.js:1505–1509` 普通方法调用;`833–866` `For`/`ITERNEW`/`ITERNEXT` | Vec 方法本就是 `CALLMETHOD` | T5/T2 Option C 不改 compiler(方法名进 `CALLMETHOD`,VM 在 `callMethod` 实现);T2 Option B 若做 `for-in` 才动 `For` 与 VM `makeIterator` |
| `src/vm.js:88` `VMInterp extends Interp`;`1504` CALLMETHOD → `this.callStd`;`1856` CALL → `this.callStd` | tree/VM 共用 `Interp.callStd` | T1/T3/T4 实现同一(`callStd` 单点);**但实参拷贝不同(tree 有、VM 无,§1.3)**,所以纯函数只读合同(§6.7)+ 实参不变回归是双引擎一致的前提 |
| `src/vm.js:1886–1927` `makeIterator`;`src/interp.js:2516–2543` `iterate` | 迭代器两套实现(Vec/tuple/str/range/map) | T2 Option B 若支持新容器 `for-in` 必须同时改两处;T5/T2 Option C 返回/使用既有 Vec/Map 迭代,无需改 |
| `src/artifact.js:18` `ARTIFACT_VERSION=3`(接受 2..3,`361–363`);`65–82` `typeToWire`;`240–274` wire 校验 | 类型/值 wire | T1/T3/T4 只用既有类型 → **不改**;T2 Option C 只是 Vec/Map 方法,不改 wire/版本;实测 `ming build` 含 `std.str.join` 的工程可生成 `dist/` 并由 `node dist/ming-app.mjs` 输出 `ab`(§9)。**T2 Option B** 新类型才需新增 `typeToWire` 分支或 `bin/ming.js:2389–2451` 回退源码模式;若升 `ARTIFACT_VERSION` 必须改 `tests/run.mjs:24403` 的 `本工具链支持 2..3` 逐字断言 |
| `bin/ming.js:2389–2451` AOT 资格/回退 | 通过检查 effect 决定 fallback | T2 Option B 若走源码模式回退,可在这里加「含新类型即回退」;T1/T3/T4 与 Option C 无 effect/新类型,不需回退 |
| `src/interp.js:5751–5834` `vToWire/wireToV` | 值 wire | T1/T3/T4/Option C 输出既有值形态;T2 Option B 新容器值若跨 spawn 需 wire(建议默认禁) |

### 5.4 wasm(资格/回落/不新增分歧)

| 位置(行号) | 现状 | 结论 |
|---|---|---|
| `src/wasm.js:904–911` `mathNameOf` | 只识别 `math.*`/`std.math.*` | 新模块**不**进 wasm 直接调用;不修改 |
| `src/wasm.js:2151–2213` `compileCallNum`;2172–2179 非 `Ident` callee → `Unsupported('非直接调用')` | 所有 `mod.fn(...)`/`std.x.y(...)` 形态的 std 调用都落此拒绝 | 只要函数体出现新 std 调用,emitBody 失败 → 整模块/该函数回落;无需为新函数写代码;不要给它开 wasm 快路径 |
| `src/wasm.js:551–587` `isEligibleShape`;560–566 类型白名单;573–585 效果门;`158` `numOkElem` | 新纯函数无效果、签名是既有类型(如 `Vec[u8]`/`str`/`Result[...]`);`numOkElem` 只收 i64/f64/str(`GUIDE.md:1320` 同款) | 调用方函数若签名是数值/str 等可资格形状,emit 阶段因非直接调用回落(`probe` 例,strict exit 2);若 helper 签名含 `Vec[u8]` 元素(或 `Result`/嵌套 `Untrusted` 等 shape 级不资格类型)且无其它 eligible 函数 → `wasm_status:"none"`、strict exit 0(不是 fallback);两种 helper 形态测试都要区分(§6.1/§7 T1) |
| `src/wasm.js:454–512` `analyze`;238–330 `wasmLayerStatus`;`bin/ming.js:573–589` strict | 单一事实来源 | 不需要改;测试必须锁定 strict 行为(§6.1) |
| `src/wasm.js:82–83` `STR_IMPORTS`;1882–1888 `str_cat` 计费注释;`vm.js:247–258` `str_cat/str_len` | 码点 vs UTF-16 分歧已登记(`GUIDE.md:1468/1500`) | **不新增**任何 wasm 字符串/编码导入;等价性靠「新 std 永不 wasm 直调」维持。若将来要加建,必须另写设计把分配记账统一,并改 §6.1 测试 |

**实测(临时夹具,见 §9)**:`probe.ming`(`fn probe(a: i64) -> i64` 内含 `str.join`/`re.is_match`)→ `--strict-wasm` 输出 `strict-wasm: wasm 编译回落(probe):非直接调用`(exit 2);`--tree`/默认输出一致;`main` 直接调用 std 且带 `io` 时 `wasm_status:"none"`、`--strict-wasm` exit 0。除既有登记者外不承诺具体 `eligible` 数,但测试应断言这条差异,避免未来改动把 strict 变静默。

### 5.5 C 后端(C1 fail-closed)

| 位置(行号) | 现状 | 对 B3 的含义 |
|---|---|---|
| `src/cbackend.js:482–488` `mathNameOf`;`490–500` `memNameOf`;`511–522` `fsNameOf` | 只识别 math/mem/fs/net/proc | 新模块无识别分支 |
| `1001–1042` `emitCallRef`;1043–1285 方法分支;1350 `if (e.callee.nt !== 'Ident') throw new Unsupported('调用目标 ' + e.callee.nt)` | 未识别 `Field` callee 最终具名拒绝 | 新 std 调用 fail-closed;不写 C 发射 |
| 实测:`ming cc probe.ming --emit-c` → `C1 不支持该程序形态:let 推导 null`;`join_expr.ming` → `...print Call(Vec/Map 形态属 C4)`;`join.ming` → `let 标注 Vec(C2 仅数值/str/Vec[i64])`;`math.ming` → exit 0 | 拒绝点取决于表达式位置;都 exit 1 且具名 | 测试断言:exit 1 且 stderr 含 `C1 不支持`(不要逐字钉死每条原因;若要钉原因,选最小形态并在注释登记) |
| `src/cbackend.js:65–67/1002–1007` math safe subset | 仅白名单 math | 不扩;T1/T3/T4 不碰 |

### 5.6 `stdmeta` / `ming api` / `ming explain` / LSP(自动生效 + 必填)

| 位置(行号) | 要做的事 |
|---|---|
| `src/stdmeta.js:24–44` `STD_MODULE_DESC` | 为 `base64`/`utf8`/`unicode`/`compress`/`flag` 加一行中文摘要(目前不在 docs_check 强制范围,但 `ming api` 列表会显示;人工保证与 GUIDE 一致) |
| `src/stdmeta.js:47–214` `STD_META` | 为每个新函数加 `{panics, cost}`;`tests/docs_check.mjs:313–356` 会强制「与 STD_MODULES 一一对应、两字段非空」。草案:codec 类 `panics:'M4011(内存配额)'`;`is_valid/is_scalar/char_len/char_boundary` `panics:'无'`;`flag.parse` `panics:'M4001(非法 spec), M4011(内存配额)'`;`gunzip` `panics:'M4011(内存配额)'`(数据错是 Err) |
| `src/stdmeta.js:218–238` `STD_SIG_OVERRIDES` | T1 的 4 个载体感知函数 + T3 的 2 个(+ 若采纳 `_untrusted` 变体则更多)需 override 文本(单类型签名无法表达双域);**写死的计数同步见下方清单**(T1 后 17、T3 后 19) |
| `src/stdmeta.js:249–275` `renderSignature/renderType/effectsOf` | 现有 `typeStr` 已覆盖所有 T1/T3/T4 返回类型;**不需要改**;`effectsOf` 对纯函数返回 `[]` |
| `bin/ming.js:2803–2881` `ming api` | **自动**读取 `STD_MODULES`/`STD_META`;新模块自动进入列表/详情;`--json` 字段不变;`api` 的 `min/max` 仅在需要可变参数时加(新函数无) |
| `src/explain.js:399–424/505–533` `ming explain` | **自动**:`stdFunction` 查 `STD_MODULES`, `stdResult` 取 `STD_META`;签名用 `renderSignature`(override 生效);`use std.<mod>` 与 `std.<mod>.<fn>` 都识别;不需要改 |
| `src/lsp.js:478–483` `stdFns`;`498–500` use 候选;`608–614` `std.` 成员;`25` 导入 `explainAt`,hover 接线在 `1240–1271` | **自动**列出新模块/成员;hover 的 std 数据来自 explain;需补测试(§7) |
| `src/doc.js:107–113` `sigType` | 仅渲染用户源码 AST 类型;新类型(若 T2 Option B)由通用 `TName` 自动;T1/T3/T4 无影响 |

**写死的 19/128/13 计数同步清单(实现时;docs_check 不覆盖这些静态文本,`tests/run.mjs:39845–39847` 会硬断言 override 数)**:
- `src/stdmeta.js:14`(override 合计 `5 + 2 + 6 = 13`)、`src/stdmeta.js:46`(`19 模块 / 128 函数`);
- `GUIDE.md:842`(13 个函数使用 override)、`GUIDE.md:1489`(19 模块/128 函数 + 13 个 override)、`GUIDE.md:1640`(19 模块 128 函数 + 13 个)、`GUIDE.md:1641`(测试行「override 总数 13 口径」);
- `tests/run.mjs:39845–39847` `v135.26` 的 `ovCount === 13`(新增 override 后必须改;与 §135 其它动态计数不同,这是写死的);
- `ming api` 动态计数不用改(`bin/ming.js:2803–2881`;`tests/run.mjs:39603–39608/39738–39750`);
- 预期(按本 ADR 顺序,不计 T2 Option B):T1 后 **22 模块 / 139 函数 / 17 override**;T3 后 **23 / 141 / 19**;T4 后 **24 / 142 / 19**;T5 不增 std 函数/override;T2 Option C 不改这些计数(方法面),Option B 另算。

### 5.7 `tests/docs_check.mjs`(自动门禁 + 需同步的计数)

| 断言 | 位置 | 影响 |
|---|---|---|
| [3] 自举工具数 | 150–177 | 无(不加工具) |
| [4] 能力矩阵计数 `42/14/3` | 180–203 | 若更新 `docs/capabilities.md` 增删行,必须同步 `CAP_EXPECT`;仅改文字不增行可不改 |
| [6] AGENTS/README 测试数 N 与 §M | 205–255 | **加测试分节后必须同步**:`README.md:320`、`AGENTS.md:32`、`README.plain.md:70`、`§M` 上限;AGENTS 行数 ≤160 另受 [8] 管 |
| [8] `quickref.md` ≤400 / AGENTS ≤160 | 272–311 | `docs/quickref.md` 当前 398;每切片至多 +1 行且必须等量压缩;AGENTS 151/160 |
| [9] `STD_META` ↔ `STD_MODULES`、panics/cost 非空 | 313–356 | **新增任何 std 函数未登记 meta 即 fail**;自动覆盖,不需要改脚本 |
| 主流程 | 358–384 | 另:`ming doctor` 会跑 docs_check;全绿才算完成 |

### 5.8 `tests/run.mjs`(分节、并行布局、API 覆盖)

- 现有最新分节:`§137` explain(`40062`)、`§138` alloc(`40777`)、`§139` watch(`41404`);每个新切片建议**独立一节** `§140`、`§141`…(编号从 140 起;若同一切片拆成多批不改节号)。
- 每新增节必须:
  1. 顶部组布局注释(`tests/run.mjs:27–38` 的组 3 行 + 说明)更新;
  2. `PAR_GROUPS`(216–225)组 3 加入新节标签;否则 `--parallel/--groups` 启动即 exit 2 具名缺节(文件头 200–235 的自检);
  3. 文件头部节计数/文档锚(`AGENTS.md:32`、`README.md:320`、`README.plain.md:70`、`§M`)同步;
- 测试要覆盖(每片):
  - 正/反例(含错误 `Err` 文本/位置不 echo 内容);
  - tree vs VM 默认输出逐字、`--no-wasm` 与默认一致;
  - `--strict-wasm` **两种 helper 形态都测**:(a) 数值/str 可资格签名的 helper 内含新 std 调用 → emit 阶段 `非直接调用` 回落,exit 2;(b) helper 签名/返回是 shape 级不资格类型(如 `Vec[u8]` 参数/返回、`Result[...]`、嵌套 `Untrusted`,且程序中无其它 eligible 函数) → `wasm_status:"none"`、exit 0(不是 fallback;`numOkElem` 限 i64/f64/str,GUIDE.md:1320);`main` 仅带 `io` 调 → exit 0;
  - `ming cc --emit-c` → exit 1 + `C1 不支持`;
  - `ming api <模块>` / `ming explain` JSON 与签名/effects/panics/cost;
  - AOT:含调用的小工程 `ming build` 后 `node dist/ming-app.mjs` 输出一致;
  - `tests/docs_check.mjs` 运行(或单独在测试中断言 meta 覆盖,§135 已有动态 API 覆盖;新节可复用 `api --json`);
  - **实参不可变(§6.7)**:每个纯函数在调用前后快照 Vec/Map/str 实参,断言内容/长度/元素不变——tree 与 VM(尤其默认/`--no-wasm`)都测;
  - T1 还要测 carrier 污:读文件/`unstr.mark` → `Untrusted` 实参进 codec 返回污类型;净实参进净槽;错误路径不洗白;
  - T1 还要测 LSP 工具面:`use std.` 补全列出新模块(`use std.b`→`std.base64` 等)、`use std.<mod>;` 后成员补全、std hover 新函数的签名/effects/panics/cost 与既有 hover 回归(见 `src/lsp.js:25/478–483/496–500/1240–1271`);
  - T5 还要测 `take/skip` 边界 `n=0/len/len+1/-1`、`enumerate` 索引、`zip` 长度不等、深拷贝隔离、计费;**LSP 方法补全现状**:本地 Vec/Map 值不走 `typeOfLocal`(仅 struct,lsp.js:443–457),当前不补内置方法;新方法不会自动出现在补全中,本轮只测既有补全不回归,若需方法补全另开增强;
  - T3 另测 `max_out=0` → 返回 Err(不把 0 传给 zlib)、`ERR_OUT_OF_RANGE` 防御映射;
  - §135 的动态断言(`39603–39608` 计数;`39738–39750` 逐模块 `api`)会自动纳入新模块,**不要在 §135 硬编码 19/128**(但 `v135.26` 的 override 数 13 是写死的,见 §5.6 清单)。
- 现有 `std.str.join` 先例测试可参考:`§62` 的 `v58.24` strict-wasm(`8168`)、`v58.25` cc 拒绝(`8184`)、分配计费(`8280+`)。

### 5.9 文档与产物

| 文件 | 改动 | 约束/证据 |
|---|---|---|
| `GUIDE.md` §18(838–1462) | 在 std 小节中追加 `std.base64`、`std.utf8`、`std.unicode`、`std.compress`、`std.flag`(T5 与 T2 Option C 加到 §10 Vec/Map 方法说明);T2 Option B 才另加 `std.collections` + 类型语法 | `GUIDE.md:842` 的 13 override 提示需同步(→17/19);§18 无行数预算 |
| `GUIDE.md:3`(修订记录) | 每切片一条中文条目(含测试数、行为边界、载体规则);遵循版本三处同步(AGENTS §7) | 发布时必须更新 README 路线图与 `docs/plan.md` |
| `docs/quickref.md`(398 行,289–312 std 表) | **建议**:不逐函数展开;最多加 1 行「新增 `std.base64`/`std.utf8`/`std.unicode`/`std.compress`/`std.flag` 纯函数;签名/`panics:`/`cost:` 以 `ming api <模块>` 为权威」;必须同时压缩同文件其它行以保持 ≤400 | `tests/docs_check.mjs:272–311`;`AGENTS.md:20` 承诺 ≤400;不得静默上调上限 |
| `docs/capabilities.md` | 可选更新能力项;若增删行必须同步 `CAP_EXPECT`(docs_check 180) | 审计计数 |
| `plan.md` / `docs/plan.md` | 实现时更新 §23.7 状态与(若需要)执行弧线段落;本 ADR 不动 | 本文件只写 ADR |
| `AGENTS.md` | 实现/发布时更新 §10 状态、§3 套件数字;当前 151/160 行,注意 ≤160 | docs_check [6]/[8] |
| `README*.md` | 同步测试数/§M/版本历史(发布时) | docs_check [2]/[6] |

### 5.10 `tests/fuzz.mjs`(差分 fuzz 扩展)

- 已有先例:math 精确子集(`373–375`)、污字节形态 `tbytes`(`tests/fuzz.mjs:448–484`;不是 `kbytes`)、定点种子 `--seed 44044 --count 40`(AGENTS §5)。
- 扩展方式:加一种生成形态(如 `tbase64`/`tutf8`,按既有 `tbytes` 命名习惯),在 Ming 源中生成**确定性**输入(字节向量/字符串)与调用,把结果打印进差分输出;tree/VM/`--no-wasm` 三腿逐字比较;对错误路径用 `match` 把 `Err` 的码/位置(不含输入内容)打进输出。
- 生成器中的期望值(可选)用 JS 独立实现/Node 内置做 oracle(注意 strict base64 规则与 zlib 头归一);**不要**把整个压缩串作为跨 Node 版本黄金;`--max-alloc` 计费与 `--mem-report` 的确定性可用固定小输入比较(新函数在 VM 回落,计费跨引擎一致)。
- **污值/编译期诊断的边界**:`M3049`/`M3050` 是编译期诊断,更适合放 `tests/run.mjs` 的 check 断言,**不放进现 fuzz**(现 fuzz 比运行时三/四腿;若强行进 fuzz 只能进 wide 族——`wasm` 族要求 strict exit 0 且 wasm 存活断言(`fuzz.mjs:735–827` 的族选择/存活检查),`cc` 族要求 C1 可编译;两族都不能容纳新 std 调用)。新 std 的运行时错误(`Err`)可在 wide 族生成,但编译期污点门禁仍由 `tests/run.mjs` 锁。
- 不建议在 fuzz 中生成 T2 Option B 新类型,直到单独批准并扩展编译/互操作面;Option C 的 Vec/Map 方法若进 fuzz,也只进 wide 族(其 wasm/C 回落/拒绝与 fuzz 族的存活/可编译要求冲突)。
- **实施状态(2026-12-17,已实现)**:`tests/fuzz.mjs` wide 族新增 4 种 std 窄型形态 `tbase64` / `tutf8`(顺带 `std.unicode` 的 `char_len`/`codepoints` 对拍)/ `tcompress` / `tflag`;wide 程序头部恒加 `use std.base64; use std.utf8; use std.unicode; use std.compress; use std.flag;`(`cc`/`wasm` 族不加,程序源码与扩展前逐字相同)。四形态只进 wide 族窄型槽:先按既有 25 槽池原样执行(主 rng 流不变),再由独立确定性流 `stdRng` 以 0.55 概率覆写该槽并四形态等权轮转(首 4 次覆写各命中一次);`--stats` 打印槽位数与四形态命中数。`tbase64` = 0–4 字节 rng 输入 encode→decode→再 encode 对拍 + 六类非法串(`!!!!`/`QUJDQ`/`AB==`/`-_8=`/`A===`/`QU JD`)+ 35% `unstr.mark` 污载体;`tutf8` = 17 组合法/非法字节向量(`is_valid`/`char_boundary`/`decode`/`encode`/`char_count`)+ 60% 孤立代理项 encode `Err`;`tcompress` = 6 组小输入往返(只打印长度/解压 hex)+ 尾随字节/`max_out=0`/`max_out=1` 反例(不打印压缩串);`tflag` = 11 组 argv 片段 × 3 组 spec + 8% 非法 spec → M4001(exit 101)。
  验证:`node tests/fuzz.mjs --seed 44044 --count 40 --stats` → 一致 40(C 腿 7、wasm 真实执行 24),窄型槽 11、新形态覆写 6[tbase64=2 tutf8=2 tcompress=1 tflag=1],分歧 0、跳过 0;`--seed 20261109 --count 120 --stats` → 一致 120(C 腿 21、wasm 真实执行 62),窄型槽 41、新形态覆写 25[tbase64=7 tutf8=6 tcompress=6 tflag=6],分歧 0、跳过 0;`--seed 44044 --count 120 --stats` → 一致 120(C 腿 21、wasm 真实执行 69),窄型槽 35、新形态覆写 22[tbase64=6 tutf8=6 tcompress=5 tflag=5],分歧 0、跳过 0;同 seed 两次 `--dump` 逐字相同;抽查生成程序 `ming check` 均 exit 0(故意非法 spec 变体 run 101/M4001,tree/VM+wasm/VM-only 三腿逐字一致);`--seed 44044 --count 40` 与 `--seed 20261109 --count 120` 的 wasm/cc 程序与 HEAD 生成器逐字对拍零差异。

---

## 6. 语义合同

### 6.1 引擎矩阵(如何保证一致)

| 程序形态 | tree | VM(默认,wasm 可用) | `--strict-wasm` | `ming cc` | AOT(`ming build`) |
|---|---|---|---|---|---|
| `main`(带 `io`)直接调用新 std | 经 `callStd` | 经 `callStd`(main 不资格;VM 回落) | 实测 `wasm_status:"none"` → exit 0(不因新函数报错;与既有 std.str 先例一致) | exit 1,C1 具名拒绝 | 纯函数可进产物;VM `callStd` 运行(实测 `std.str.join` 工程输出 `ab`) |
| 数值签名的 helper 内调用新 std | 经 `callStd` | 该 helper 资格形状可能通过,emit 时 `非直接调用` → 整模块回落 `callStd` | exit 2,stderr `strict-wasm: wasm 编译回落(<fn>):非直接调用` | exit 1,C1 具名拒绝 | 产物含字节码;VM `callStd` 运行(实现时加测试) |
| helper 签名/返回在 **shape 级不资格**(如形参 `Vec[u8]`、返回 `Result[...]`、嵌套 `Untrusted`,且程序无其它 eligible 函数;`numOkElem` 只收 i64/f64/str,`wasm.js:158`/`GUIDE.md:1320`) | 经 `callStd` | 经 `callStd`(VM 回落) | **`wasm_status:"none"` → exit 0**(不是 fallback;strict 只对 eligible>0 的回落报 exit 2) | exit 1,C1 具名拒绝 | VM `callStd` 运行(实现时加测试) |
| 新函数内部错误(非法 base64/UTF-8/gzip/argv) | `Err`/`bool` 返回,不 panic | 同左(同一 `callStd`) | 同左(不触发 wasm 编译) | 不适用(先拒绝) | 同左 |

**保证机制**:
1. tree 与 VM **共用** `Interp.callStd`(`src/interp.js:3177`;`src/vm.js:88` 继承;VM 两处调用 `1504/1856`);不复制实现到 VM。
2. wasm 没有新 std 导入(只加 `math`/既有 `str`/`VecMap` 导入表;`wasm.js:69–99`),且任何非 `math` 的 std 调用在 `compileCallNum` 被 `非直接调用` 拒绝;新函数**永不**获得 wasm 直调资格 → 新语义只在 `callStd` 一处执行,和 tree/VM 同一实现。
3. C 后端识别面限于 `math/mem/fs/net/proc`;其余 `Field` callee 最终 `Unsupported`;不写 C 发射即 fail-closed;不在 B3 加 C 出口。
4. AOT 只编码字节码/常量/签名类型;纯函数走 VM `callStd`;不产生新的 artifact wire 字段。T2 Option C(Vec/Map 方法)同样不改 wire;只有 **T2 Option B** 新类型才需要 §5.3 的 AOT 决策。
5. 测试锁定 §6.1 矩阵(尤其 strict 的 exit 2 与 exit 0 两种 helper 形态),防止未来误加 wasm 导入/错误优化。

### 6.2 差分 fuzz

- 扩展 `tests/fuzz.mjs` 的确定性生成器(§5.10);断言三腿逐字输出(包含程序结果与 `Err` 的位置/固定原因);不依赖时间/随机/哈希序。
- 新增生成形态的种子固定;每次全量 `node tests/fuzz.mjs --seed 44044 --count 40` 0 分歧;专项可跑更大 count。
- 对载体感知路径,生成器要用 `unstr.mark` 或 `fs.read_*` 产生污值;但 **`M3049`/`M3050` 是编译期诊断**,属于 `tests/run.mjs` 的 check 断言,不进现 fuzz(现 fuzz 比运行时三/四腿;若强行加入只能进 wide 族,见 §5.10 对 wasm/cc 族约束的说明;现有污字节运行时先例是 `tbytes`,不是 `kbytes`)。

### 6.3 确定性

- 新函数不含时间/随机/哈希遍历;Map 插入序/数组序沿用既有确定性(Vec/Map 迭代序已有承诺;`GUIDE.md` §22/`docs/stability-contract.md:77`);
- base64/utf8/unicode/flag 纯字节/码点/argv 算法,确定性显然;gzip 的确定性边界在 §4.3(头归一;zlib 版本不承诺);
- `Err` 文本固定中文、不含输入内容/工具版本;测试固定;
- 不引入 locale 相关排序(`to_upper` 等不在新面;若 T2 排序,用既有标量比较/码元序,不用 localeCompare)。

### 6.4 污点合同(逐函数;不新增载体)

- **规则**:
  1. 谓词/计数/边界(`utf8.is_valid/char_count/char_boundary`、`unicode.char_len`、`flag.parse` 的错误、`base64.decode` 的 `Err`)接受污载体或返回净标量;输出不含输入内容(**不洗白**)。
  2. 内容产出型 codec(`base64.encode/decode`、`utf8.encode/decode`、`compress.gzip/gunzip`)必须**污进污出**;返回类型随实参载体在净/污两版间分派;`STD_SIG_OVERRIDES` 同步展示。
  3. 不新增 `Untrusted[...]` 载体白名单(继续使用 `str`/`Json`/`Vec[u8]`/`Map[str,str]`/`i64`);不新增净化器;`sanitize_*` 不扩。
  4. `std.flag` 返回 `Map[str, Untrusted[str]]`,键来自干净 spec,值为 argv 污串;`flag` 不产出净 `str` 内容。
  5. 所有 `Err` 文本不含实参内容;若未来要回显输入(如非法 base64 字符),必须改 `Err` 为污载体类型——本 ADR 明确**不**做,保持净 `Err`。
- **为什么不用「干净-only」**:§1.3 实测 `Untrusted[str]` 传入净槽 → M3049;而外部数据源(`fs.read_file`/`read_bytes`/stdin/net)全部返回污类型;干净-only 的 base64/utf8/compress 只能处理字面量,无法完成任务。**备选(若审查坚持极简)**:给每个 codec 增加显式 `*_untrusted` 命名变体而不是 checker 载体分派;缺点是 API 翻倍且与 `json.parse` 先例不一致;本 ADR 不推荐,但它是零 checker 特例的退路。

### 6.5 `--max-alloc` 计费口径(新函数)

**规则**:每个新函数在**结果值创建点**按既有单位 `chargeAllocBytes(n, span)`:
- 产出 `str` → 按 UTF-16 码元长度(`out.length`;与 `str.join`/`replace`/`Vec.join` 同口径;非 ASCII 时注意这是 UTF-16,不是码点数——`GUIDE.md:1500` 已登记);
- 产出 `Vec` → 按元素个数(字节向量即字节数;`Vec.slice` 先例 `5211`);
- 产出 `Map` → 按新增条目数(1/条;`Map.set` 先例 `5260`);
- 不产出结果(谓词/计数)或复用/派生视图 → 0;不因 `deepCopy` 重复计费(既有原则 `interp.js:3973–3975`);
- 计费 `span` = 调用点 `span`(使 `--mem-report` 的分配点落在程序调用处);
- 超限抛 `M4011`(现有 `chargeAllocBytes` 行为,消息逐字不变);新函数不增加新的配额单位/不改默认 `maxAlloc=268435456`。

**具体对照**:

| 函数 | charge 点/量 |
|---|---|
| `base64.encode` / `base64.decode` | 分别按输出 str 长度 / 输出字节数 |
| `utf8.decode` / `utf8.encode` | 分别按输出 str 长度 / 输出字节数;`char_count`/`is_valid` 0 |
| `unicode.codepoints` / `from_codepoint` | 分别按输出元素数 / 输出 str 长度(1 码点,UTF-16 1–2);`char_len`/`is_scalar` 0 |
| `compress.gzip` / `gunzip` | 成功输出 Vec 字节数;`gunzip` 另外由 `max_out` 硬限制峰值(§4.3) |
| `flag.parse` | 结果 Map 条目数 + positional 元素数;不复制 argv 字符串(值复用);`Err` 路径 0 |
| Vec `take`/`skip`/`enumerate`/`zip` | 输出元素数(同 `Vec.slice` / `Vec.map` / `Vec.filter`) |
| T2 Option C 的 `Vec.heap_push` / `Map.add` | 新元素/新键插入按 1 计(同 `Vec.push`/`Map.set`);`heap_pop`/`bit_set`/`bit_clear` 原地/删除不新增(0);`heapify`/`bit_count` 0 |

**边界**:`chargeAllocBytes` 是在分配之后计费(既有 `read_bytes_range` 先例);`gunzip` 的 zlib 临时输出在 charge 前分配,峰值由 `max_out` 约束,`--max-alloc` 不能阻止这一瞬间的超额——按「配额是累计估算、不是 RSS」的既有声明如实登记(`GUIDE.md:1500` 与 ADR-034);不引入新分配计数器,`--mem-report` 自动复用唯一 sink,故 tree/VM 对新函数的计费数值一致(两者都走 `callStd`),CI 可断言。

### 6.6 诊断码/M 码

- **零新增 M 码**;不修改 `docs/diagnostics.md`、`src/diag.js` CODES(除非评审决定 T2 新语义需要,届时按 AGENTS §6.2 三处登记);
- 复用:`M4011`(配额,既有消息)、`M4001`(flag 非法 spec/数据类型不变量;与 `fmt.align`/`re` 先例一致)、类型错 `M3002`/arity `M3005`/方法不存在 `M3015`/Mut `M3004`(T5 方法不用 mut,不触发;T2 Option C 的 mut 方法用既有 `MUT_METHODS`/`checkMutReceiver` 口径,不新增码)、污点 `M3049`/`M3050`;
- 数据错误绝不 panic(只有配额 `M4011`、程序员配置 `M4001` 可 panic);`panics:` 元数据与测试逐条核验。

### 6.7 纯函数 std 实参不可变(新增合同)

1. **所有 B3 新 std 纯函数只读实参**:不得 `push`/`set`/`insert`/原地改写收到的 `Vec`/`Map`/`str`/bytes;结果必须是新值/新容器(或标量)。
2. **理由**:tree 在 std 调用点对实参 `deepCopy`(`src/interp.js:2940–2944`),VM 的 `OP.CALL`/`OP.CALLMETHOD` stdmod 分支与 `callValue` stdfn 分支**不拷贝**(§1.3);若某函数改实参,`--tree` 调用方看不到、VM 调用方看到 → 同程序输出分歧。**不能把 tree 的拷贝当保护**。
3. **验收**:每个新函数在 `tests/run.mjs` 加 tree + VM 回归——调用前快照相关实参(内容/长度/元素),调用后断言未变;不能只断言返回值。`tests/run.mjs` 也可直接用包装 `callStd` 的进程内探针(见 §9.2 复现)验证两引擎差异。
4. **VM 对 std 实参不拷贝是既有缺陷/风险**(§8 R16),本 ADR 不修;新函数必须在「调用方共享同一对象」的 VM 语义下正确;若将来统一拷贝,回归仍应通过。
5. **例外**:T5 Vec 方法与 T2 Option C 的 mut 方法是显式 `mut` 接收者上的原地修改(与 `Vec.push/pop` 同族),不属于纯函数;非 `mut` 接收者由 checker 拒绝(既有 `MUT_METHODS`/`checkMutReceiver`,5924)。

---

## 7. 实施计划(切片 T1..T5;每片可回滚)

### T1 — `std.base64` + `std.utf8` + `std.unicode`
**文件落点**:
- `src/checker.js`:STD_MODULES 加 3 模块 11 函数;`checkStdCall` 加 4 个载体感知 codec 分支(`base64.encode/decode`、`utf8.decode/encode`);参数位 `outbytes/outstr` 标注;无新类型。
- `src/interp.js`:callStd 加 11 个 case + helper(严格 base64 编解码、UTF-8 校验/编解码、码点 helper);`chargeAllocBytes` 计费;污点标记。
- `src/stdmeta.js`:DESC/META(11 条)+ 4 条 override。
- `tests/run.mjs` 新节 `§140`:正反例/边界/双引擎/strict-wasm(两种 helper 形态)/cc 拒绝/api/explain/carrier/实参不可变/LSP/计费;
- `tests/fuzz.mjs`:仅 wide 族可加 base64/utf8 运行时生成形态(wasm 族要求 strict exit 0 且 wasm 存活、cc 族要求 C1 可编译);污点编译期诊断 M3049/M3050 放 `tests/run.mjs` 的 check 断言;
- `GUIDE.md` §18 + 修订记录;`docs/quickref.md` 1 行(压缩别处);必要时 `docs/capabilities.md` 文字(不改行数)。

**测试要点**:
1. base64:`""`、`"QUI="`、`"QUJD"`、多字节/随机字节往返;`AB==`/`A===`/`!!!!`/`QUI`/换行/空格/URL-safe/内部 `=` → `Err`;错误文本不含输入;`Untrusted` 两种输入载体与输出类型(编译期错误断言:`M3049` 给净槽);配额紧时 `M4011`。
2. utf8:`is_valid` 对空/BOM/2–4 字节/过长 `C0 80`/代理项 `ED A0 80`/超范围 `F4 90 80 80`/截断/游离续字节;BOM 保留;`decode` 非法 → `Err` 含字节偏移;`encode` 孤立代理项 → `Err`;`char_count`/`char_boundary` 各边界;`"\u{1F600}"`/`"\u{D800}"` 对照既有 `str.char_len/byte_len`。
3. unicode:`char_len` 与 `s.char_len()` 等值(含 emoji/孤立代理项);`codepoints` 值序;`is_scalar`/`from_codepoint` 边界(0/0x10FFFF/0x110000/D800/DFFF);`Err` 不 echo。
4. 三引擎/严格/AOT/C:按 §5.8;strict 明确测两种 helper 形态——数值签名的 `fn probe(a: i64) -> i64` 内含新 std 调用(emit 回落 exit 2)与 `fn probe_bytes(b: Vec[u8]) -> i64`(shape 级不资格 → `wasm_status:"none"` exit 0);`main` 带 io 也 none;`--max-alloc` 与 `--mem-report` 位置;`ming api`/`explain` 输出;`docs_check` 全绿。
5. **实参不可变(§6.7)**:`base64.encode/decode`、`utf8.encode/decode`、`unicode.codepoints`、`flag.parse` 等的 Vec/str/args 实参在 tree+VM 调用前后不变(失败路径也测);不得依赖 tree 的 `deepCopy`。
6. **LSP**:`use std.` 补全出现新模块(`std.base64`/`std.utf8`/`std.unicode`),`use std.<mod>` 后成员补全,std hover 显示新函数的签名/effects/panics/cost,既有 hover 回归;`ming explain` 对 `use std.base64; base64.decode(...)` 位置命中。
**回滚**:单提交 revert;无持久化格式/无 artifact 版本变更;`STD_META` 与 STD_MODULES 同进同退(否则 docs_check 红)。

### T2 — `std.collections`(优先 Option C;Option B 需单独裁决)
**决策门**:维护者裁定 (a) **Option C(推荐)**:既有 Vec/Map 的 mut 方法族,无新类型;(b) **Option B**:新内置类型,仅当必须 `std.collections` 模块形态或真泛型容器;(c) 推迟。**选 B 前先裁决类型名/类型面(§8 R1);走 Set-on-Map[i64] 前先裁决 R2。**
**Option C 若批准(默认路径)**:
- **T2C-1 checker**:`METHOD_NAMES.vec` 加 `heap_*`/`bit_*`,可选 `METHOD_NAMES.map` 加 `add`/`remove`;需原地修改的名字进 `MUT_METHODS`;`vecMethod`/`mapMethod` 加分支与元素类型限制(heap 限可比较标量;bitset 限 `Vec[u8]`;Set 用 Map 现有能力或 add/remove)。**不新增类型种类/unify/typeStr/resolveTypeAst/wireableRetType**。测试:check 正/反例、非 mut 接收者拒绝、元素类型限制。
- **T2C-2 interp**:`vecMethodImpl`/`mapMethodImpl` 实现 + 计费(§6.5)+ 边界(`M4003`);测试 tree/VM 值语义、`--max-alloc`/`--mem-report`、传参深拷贝隔离、strict-wasm(非白名单方法回落)、`ming cc` 拒绝、AOT。
- **T2C-3 Set-on-Map**:文档化 `Map[K,bool]`;若需 i64/i32/u8 键,先做 R2 的独立修复决策(高成本/行为变更/契约);否则只承诺 str/bool/f64 键。
- **T2C-4 文档/测试**:GUIDE §10 Vec/Map 方法表 + §18 说明;quickref;`tests/run.mjs` 新节;LSP 方法补全现状注明(`typeOfLocal` 仅 struct,lsp.js:443–457,不自动补内置方法)。
- **回滚**:方法名新增,单提交 revert;无持久化/无 AOT wire/版本变更。

#### 实施状态(2026-12-18,Option C 已交付)

- **已交付(用户裁决默认推荐路径 Option C;零新类型/关键字/模块/诊断码/效果)**:`src/checker.js` 的 `MUT_METHODS`、`METHOD_NAMES.vec`、`vecMethod` 与 `src/interp.js` 的 `vecMethodImpl`(外加模块级 `heapCmp/heapSiftUp/heapSiftDown` helper)实现;`src/stdmeta.js`、compiler/wasm/cbackend/artifact/explain/lsp 零改动;`STD_MODULES`/`STD_META`/`STD_SIG_OVERRIDES` 计数保持 **24 模块/142 函数/19 override**。
- **BinaryHeap → `Vec[T]` 最大堆**:`heap_push(x: T) -> ()`、`heap_pop() -> Option[T]`、`heap_peek() -> Option[T]`、`heapify() -> ()`;堆顶 = 最大值;`T` 限整数/浮点/str(与 `.sort()` 同口径;其他元素类型既有 **M3008**,消息含方法名);比较器与 `Vec.sort` 的 `a<b?-1:a>b?1:0` 同口径(str UTF-16 码元字典序;NaN 比较返回 0,不额外定义 NaN 次序);重复值保留。`heap_push/heap_pop/heapify` ∈ `MUT_METHODS`(非 mut → 既有 **M3004**),`heap_peek` 非 mut。复杂度:heapify O(n)、push/pop O(log n)、peek O(1)。`heap_pop` 返回已脱离堆的元素(同 `Vec.pop` 口径),`heap_peek` 按访问器返回副本;空 Vec peek/pop → `None`、heapify 无事、heap_push 正常。计费:仅 `heap_push` 新元素按 1 计(`chargeAllocBytes(1, 调用点 span)`,超限 M4011);pop/peek/heapify 0。
- **BitSet → `Vec[u8]` 位操作**:`bit_set(i: i64) -> ()`、`bit_clear(i: i64) -> ()`、`bit_test(i: i64) -> bool`、`bit_count() -> i64`;小端位序(bit i → 字节 `i/8` 的 `1<<(i%8)`,bit 0 = LSB);只允许 `Vec[u8]`(其他元素类型既有 **M3008**);`bit_set/bit_clear` ∈ `MUT_METHODS`(非 mut → M3004),`bit_test/bit_count` 非 mut。越界 `i<0 || i>=len*8` → 既有 **M4003** panic(exit 101,调用点 span;消息 `方法名 索引越界:长度 N(位数 N*8),访问 I`;用 BigInt 比较,i64 max 不溢出);空 Vec 的 test/set/clear 均 M4003、`bit_count` 空 → 0;set/clear 保持 u8 标签(0..255);四者计费 0。
- **Set-on-Map(T2C-3)**:`Map[str,bool]`/`Map[bool,bool]`/`Map[f64,bool]` 用既有 `has/set/delete/len/is_empty/clear` 作集合,三引擎一致;只承诺 **str/bool/f64** 键(**整数键受 R2 预存缺陷影响,本轮不承诺/不测试 `Map[i64,bool]`**);可选的 **`Map.add`/`Map.remove` 本轮未实现**;无 O(1) Deque/`push_front`/`pop_front` 承诺(Vec 前端 `insert(0)`/`remove(0)` 为 O(n) 已登记);不是 `std.collections` 模块。**v1.27.2 更新：R2 已修（§8 R2）；`Map[i64,bool]` 整数键自此纳入承诺（§158 回归）。** **P2-4a 更新（2026-12-28，§165）：`Map[K,bool].add(k)` / `remove(k)` 便利 mut 方法已交付**——`add` 已存在无操作/新键插 `true` 计 1（同 `Map.set`），`remove` 缺键无操作/计 0，均返回 `()`；仅 `Map[K,bool]`（其他值类型 M3008）、非 mut → M3004、arity M3005、键类型 M3002；Set-on-Map 键承诺含 `str`/`int`/`float`/`bool`（R2 后整数键含 `Map[i64,bool]`/`Map[u8,bool]`）；tree/VM 一致，wasm `Map[K,bool]` 不资格（strict `none` exit 0），C 既有 C1 fail-closed。
- **引擎/工具(实测)**:tree/VM 共用实现逐字一致;wasm 无新导入——可资格数值 helper 内调用 → `--strict-wasm` `非直接调用` 回落 exit 2 点名 helper(bit helper 需避免窄 let 使资格阶段出局,例如用 `"AB".to_bytes()`),shape 级不资格 helper → `wasm_status:"none"` exit 0,main 带 io → none exit 0;`ming cc --emit-c` 八种方法形态均 exit 1 + `C1 不支持`(不产 C);AOT `ming build`+`node dist/ming-app.mjs` 与 tree 逐字一致(不改 wire/版本);`ming explain` 对 Vec 方法仍 unresolved;LSP 本地 Vec 方法补全仍为空。
- **文档与测试**:GUIDE §10 Vec 方法表/§18「collections 的 Option C 用法」/修订记录 v1.26.x;`docs/quickref.md` 行内补名字与说明(保持 398 行);`docs/capabilities.md` 行内说明;README*/AGENTS 测试数同步;`tests/run.mjs` 新节 **§144**(登记 `PAR_GROUPS` 组 3;**25 条**实质断言);套件 **2510 项**(基线 2485 + 25);docs_check 26/26 全绿。

**Option B 若批准**(必须模块形态/真泛型容器;高成本):
- **T2B-a**:checker 类型种类 + `resolveTypeAst` + 类型名冲突策略 + `typeStr`/`unify`/`occurs`/`annotationFixType`/`isComparable`/`typeContains*`/`deepResolveT`;构造器特例(`new_set/new_deque/new_heap/new_bitset`);测试:check 正/反例、类型标注、与 `struct Set` 冲突行为。
- **T2B-b**:interp 值表示(V 构造/deepCopy/display/equals)、方法实现(Set/Deque/Heap/BitSet)、计费、`callMethod` 分派;测试:tree/VM 值语义/深拷贝/边界/配额。
- **T2B-c**:(可选)for-in 支持:改 `interp.iterate` + `vm.makeIterator` + compiler `For` 测试;若不做则 `to_vec()`。
- **T2B-d**:wasm/C/AOT 门:strict-wasm 回落、cc 拒绝、AOT wire/回退、`spawn` 拒绝;测试锁定。
- **T2B-e**:`STD_META`/DESC、GUIDE、capabilities、fuzz、quickref;写死计数(19/128/13 清单)与测试计数同步。
**回滚**:新类型是语言面;若部分合入会造成不可回滚的外部依赖;建议**单版本原子发布**或明确 feature gate;不把 T2 混进 T1/T3/T4 的提交。Option C 与 Option B 不要同时落。

### T3 — `std.compress`
- 文件:`checker.js` 2 个函数 + 2 个载体感知分支;`interp.js` 2 case + zlib 封装/头归一/错误映射/`max_out`/计费;`stdmeta.js` 2 条 + 2 override;`tests/run.mjs` 新节;`tests/fuzz.mjs`;GUIDE/quickref。
- 测试:空/短/随机数据往返;`gzip` 头 MTIME=0/OS=255;同进程重复调用字节相同;`gunzip` 损坏/截断/CRC/尾随垃圾/多成员/`max_out` 超限/`max_out=0`(→ Err,不把 0 传 zlib)/其它非法域/`ERR_OUT_OF_RANGE` 防御映射;`Err` 不依赖 zlib 英文消息(测试匹配固定文本);污载体;计费;三引擎/strict/cc/AOT;CI Node 18/20/22 矩阵只用往返与头断言(Node 24 本机);**实参 Vec 调用后不变(tree/VM,§6.7)**;
- 回滚:revert;不落盘格式;若 zlib 版本差异测试失败,优先调整测试断言(不降低语义)而非改语义。

### T4 — `std.flag`
- 文件:`checker.js` 1 函数(普通类型,无特例;注意 `Map[str,Untrusted[str]]` 与 tuple 类型已在 maptype 夹具验证可检查);`interp.js` 1 case + 解析器/Err/计费/污点值;`stdmeta.js` 1 条;`tests/run.mjs` 新节;GUIDE/quickref。
- 测试:argv 从 `main(args)` 与 `ming run --` 传入;`--name`/`--name=value`/`--name value`/`--`/`-`/未知/缺值/重复/`--bool=x`;spec 非法 → M4001;错误不 echo token;返回类型污值(把 flag 值送 `fs.write_file` 合法,送净槽 M3049);计费;三引擎/strict/cc/AOT;`ming api`/explain;**args/实参调用后不变(tree/VM,§6.7)**。
- 回滚:revert;无持久化。

### T5 — iterator 适配器(Vec 方法)
- 文件:`checker.js` `METHOD_NAMES.vec` + `vecMethod` 4 分支;`interp.js` `vecMethodImpl` 4 分支 + 计费;`tests/run.mjs` 新节;GUIDE(§10 Vec 方法表/§18 说明)/quickref;`stdmeta` 无(不是 std 函数)。
- 测试:`take/skip` 负/0/len/len+1;`enumerate` 索引与元素类型;`zip` 长度不等/类型推断;深拷贝隔离;计费;tree/VM;strict-wasm(方法调用不在 wasm 直调白名单 → 回落;实现时以实际 strict 原因为准,沿用既有 `非直接调用` 或容器方法拒绝路径);cc 拒绝;AOT;与 `map/filter/fold` 回归;**LSP 方法补全现状**:本地 Vec/Map 值不走 `typeOfLocal`(仅 struct,lsp.js:443–457),新方法不会自动补全,本轮只测既有补全不回归。
- 回滚:revert;方法名只加不改。

**通用收尾**:每片后运行 `node tests/run.mjs`(全量)、`node tests/fuzz.mjs --seed 44044 --count 40`、`node tests/docs_check.mjs`、`node bin/ming.js api` 抽查;按 AGENTS §7 提交消息格式(版本三处同步只在发版时;ADR 不承诺版本号)。

---

## 8. 风险与未决问题

| # | 风险/未决 | 现状证据 | 建议/去向 |
|---|---|---|---|
| R1 | **T2 Option B 新类型名与既有用户类型冲突** | `struct Set`/`struct Deque` 今天合法(check exit 0,运行输出 3);`resolveTypeAst` 内置名优先(1174–1218);`struct Vec` + `: Vec` 注解实测抛 TypeError(`checker.js:1083/1176`) | 维护者裁决:保留名(影响 1.0 稳定承诺)/用户声明优先/前缀名如 `MingSet`;不要未经裁决就加 `Set` 等名字。Option C 不涉及新类型名;Option B 首轮不做(推荐) |
| R2 | **`Map[i64,*]` 键迭代/显示预存缺陷 — 已修（v1.27.2，2026-12-26 裁决）** | §1.3 详述:根因 `normInt`/`V.int`/`normKey` 存储为 JS 原语、`keyValue` 把 Number 一律还原成 `V.float`;范围=安全整数范围内的**所有整数键**(i64/i32/u8…);受影响 `keys/values/items`、`debugStr`、for-in;`v99.4` 曾锁定 `{1.0: "a", 200.0: "b"}` 黄金 | **已修（v1.27.2）**：裁决与实现见下方「R2 修复裁决」；`v99.4` 黄金预期同步更新为 `{1: "a", 200: "b"}`（仅显示），§158 回归锁定；`Set-on-Map[i64]` 前置已解除 |
| R3 | **gzip 复杂度的价值** | Node `zlib` 头 OS 平台相关(实测 OS=10),压缩流随 zlib 版本变化;解压炸弹/临时缓冲配额(§4.3) | 值得做但放在 T3,是可裁剪项;若担心跨版本行为,只承诺往返;`max_out` 必填;文档明确不承诺跨版本字节 |
| R4 | **载体感知 vs 干净-only** | 净槽对 Untrusted 的 M3049 实测;干净-only 无法处理外部数据 | 推荐 D4 载体感知;若审查否决,走 `*_untrusted` 显式变体(API 翻倍、`STD_SIG_OVERRIDES` 增多),不要偷偷接受污值返回净结果 |
| R5 | **`docs/quickref.md` 预算(398/400)** | docs_check [8];加 5 个模块若各一行会超 | 只加一条总述行 + 等量压缩;权威在 GUIDE/`ming api`;如需扩预算必须维护者显式裁决并改 docs_check(不建议) |
| R6 | **Unicode 范围/孤立代理项** | 既有字面量允许 `\u{D800}`;`byte_len` 以 U+FFFD 计;`TextDecoder` BOM 行为 | `std.unicode` 不扩属性表;`utf8.encode` 严格 Err 与 `to_bytes` 宽松明示;GUIDE 写清「标量值 ≠ 任意 JS 串」;测试覆盖孤立代理项 |
| R7 | **wasm 未来的快路径** | 现 `str_cat`/`str_len` 计费口径分歧(`GUIDE.md:1468/1500`;`wasm.js:1882–1888`) | 本 ADR 不新增 wasm 导入;strict 测试锁定现状;若未来加,必须独立 ADR 并统一计费口径 |
| R8 | **AOT wire/版本** | `ARTIFACT_VERSION=3`(接受 2..3),`tests/run.mjs:24403` 逐字锁定;T1/T3/T4/Option C 不改 wire(实测 build 成功) | T2 Option B 新类型若进签名:要么显式 `typeToWire` + 升版本(改测试与消息),要么 `ming build` 回退源码模式;维护者裁决 |
| R9 | **`std.iter` 泛型 vs Vec 方法** | `STD_MODULES` 单态;泛型只 sync 特例;Vec 方法已有泛型 HOF(`checker 6009–6118`) | 首轮 Vec 方法;若必须 `std.iter` 模块,另出成本/特例设计 |
| R10 | **`std.flag` 的 API 形态** | 已用 `maptype.ming` 验证 `Map[str,Untrusted[str]]` 与 tuple 返回类型可检查/可运行;argv 类型实测 | 可争议点:bool 选项是否单独表示/短选项/重复策略/是否需要 `parse_clean`;本 ADR 取最小形态,评审可调整但须保持污点规则 |
| R11 | **测试/文档计数漂移** | docs_check [6]/[8]/[9];AGENTS 151/160 行;quickref 398/400 | 每片更新:README 测试行、AGENTS 套件行/§10、README.plain 测试行、`§M`、STD_META;跑 docs_check 作为门禁 |
| R12 | **C 后端拒绝消息不稳定** | 实测同一类问题可落 `let 推导 null`/`print Call(...)`/`let 标注 Vec(...)` 等不同 Unsupported | 测试只断言 exit 1 + `C1 不支持`,不逐字钉原因;若钉,选最小稳定形态并注释 |
| R13 | **新函数与既有函数的计费不一致** | 既有 `str.chars/split` 不计费而 `Vec.slice/map` 计费;`Vec.to_str` 不计费 | 新函数统一按结果计费(§6.5);不回补旧函数(避免行为变更);GUIDE 说明「新旧函数历史差异」;测试只锁新函数 |
| R14 | **测试套件耗时/并行分节** | 当前约 6 分钟;新增分节须登记 `PAR_GROUPS`(组 3)且更新文件头注释;否则并行启动 exit 2 | 每片独立一节,组 3;避免在 §135 硬编码计数(已动态);按 AGENTS §5 |
| R15 | **Pomar 46 模块对照可能过期** | `plan.md:1893` 是既有记录,非本 ADR 重新取数 | 仅作为决策背景;实现验收以本仓库测试/docs_check 为准 |
| R16 | **VM 对 std 实参不拷贝(既有缺陷)** | `OP.CALL`(vm.js:1460–1494)/`OP.CALLMETHOD`(1496–1535,stdmod 分支 1503–1505 在 1523 的 `methodArgsNeedCopy` 之前)/`callValue` stdfn(1855–1856)不拷贝;tree 在 interp.js:2940–2944 拷贝。包装 `callStd` 在 `str.join` 前 push `"MUTATED"`:tree=`abMUTATED/2`,VM=`abMUTATED/3`(§9.2) | 既有语义分歧隐患,本 ADR 不修;新 std 纯函数必须只读实参(§6.7)+ tree/VM「调用后实参不变」回归;另登记缺陷(修法可能影响性能/语义);在修前/修后回归都必须通过 |

### R2 修复裁决（2026-12-26，维护者/架构裁决 — P0-1，§158）

- **裁决**：R2 定性为**既有显示缺陷修复（缺陷修复）**，不是新增语言语义面；本批不新增 M 码、不改 `normKey` 键存储形态与 Map 相等/查找语义。维护者/架构裁决落档（`docs/improvement-plan.md` P0-1；本仓库改进计划批次 v1.27.2）。
- **显示规则**：整数键的 `keys()/values()/items()/debugStr/for-in` 一律按整数显示（`{1: "a", 200: "b"}`、`[1, 200]`、`[(1, "a"), (200, "b")]`），且保留窄整数键位宽/符号（键迭代值与 `keys()` 元素参与算术时按声明类型：`Map[u8,*]` 键 `250u8 + 10u8` 三腿 M4002 `整数+溢出:250 + 10 超出 i8u 范围`，`Map[u64,*]` 键 `9223372036854775808u64 + 1u64` 得 `9223372036854775809u64`）；`Map[f64,*]` 的整值键仍按浮点显示（`{1.0: "a"}`）；>2^53 的 i64 大整数键保持精确显示（`{9007199254740993: "x"}`）；`Set-on-Map[i64,bool]` 自此纳入承诺（`has/set/delete/len/is_empty/clear` 与键显示/迭代）。
- **实现**：Map 值新增标签字段 `__keyTy`（纯 JSON 数据：`{kind:'int',bits:8|16|32|64,signed}` / `{kind:'float',bits:32|64}` / `{kind:'bool'}` / `{kind:'str'}`；兼容旧字符串形态），由声明规格 `spec.ktag`（`normBindValue` Map 分支；`spec.kt` 保持既有窄键归一叶与 `specEq` 语义）或字面量键全同标量类型+宽度/符号推断得到；`deepCopy/clone` 与绑定归一保留标签；`keyValue(k, keyTy)` 按标签返回 `V.int(k,bits,signed)`/`V.float(k,bits)`/`V.bool/V.str`，`null` 保持现行启发式（`json.as_obj` 等 str 键显示不受影响）。**wire 兼容**：`vToWire` map 携带可选 `kt: __keyTy`，`wireToV` 有 `kt` 时恢复标签、缺 `kt`（旧 wire/旧产物）保持旧启发式行为；`validateArtifact` 校验出现且非法的 `kt`（稳定诊断族“不是 Ming 字节码产物: 非法 map 键标签 …”）。AOT `ming build` 常量 Map 池与 `std.sync.spawn`/serve 跨任务 argWire/返回 wire 均经同一 wire 保留标签。
- **黄金更新**：`tests/run.mjs` v99.4 预期第 3 行由 `{1.0: "a", 200.0: "b"}` 改为 `{1: "a", 200: "b"}`（仅改预期显示、不改程序；测试名注明“R2 修复前为预存口径”）；§158（`v158.1–v158.11`）覆盖显示/三腿、AOT const Map、窄键算术（u8/u64）、wire kt 往返/旧 wire 兼容/非法 kt 拒绝、spawn 往返。

---

## 9. 诚实边界与证据记录

### 9.1 本 ADR 的边界

- **零实现改动**:只新增 `docs/adr-036-std-expansion.md`;不改 `src/`、`bin/`、`tests/`、`GUIDE.md`、`plan.md`、`AGENTS.md`、`docs/quickref.md` 等;不提交。
- **API 是草案**:T1 的签名/错误文本/字段名以下列草案和实现期评审为准;本文没有声称任何新函数已实现或已测试。
- **行号是快照**:`dd48978` 上验证;实现时若行号漂移,按符号/函数名定位。
- **Pomar 对照**取自 `plan.md` 的既有比较(未在本次重新抓取 Pomar 源);所有本仓库行为、行号、测试均以本次实测/源码阅读为准。
- **临时夹具**:位于系统临时目录 `C:\Users\Coolinger\AppData\Local\Temp\ming-adr036\` 与 `...\ming-adr036-rev\`(系统路径可能显示为 `C:\Users\COOLIN~1\...`),均已清理;未写入仓库。

### 9.2 本次实测(命令/结果;用于本 ADR 的断言)

| 夹具/命令 | 结果 |
|---|---|
| `node -e` / `ming api` / `docs_check` | 19 模块、128 函数;docs_check 26/26(19/19、128/128) |
| `use std.base64;` (`badmod.ming`) | M3022 未知 std 模块 + 19 个可用模块列表 |
| `use std.re; re.nope(...)` | M3001 列出 `std.re` 全部函数;`ming api std.re` 列出 8 函数 |
| `join.ming`(`str.join`)tree/VM/默认 | 均 `ab`;AOT 工程 `ming build` + `node dist/ming-app.mjs` → `ab` |
| `probe.ming`/`probe_re.ming`(`fn probe(i64)->i64` 内含 `str.join`/`re.is_match`) | `--strict-wasm` exit 2,stderr `strict-wasm: wasm 编译回落(probe):非直接调用`;`--tree` 正常;默认与 tree 一致 |
| `join.ming --strict-wasm`(main 带 io) | exit 0;`ming run --json` 报 `wasm_status:"none"`(不因新函数报错);同形 `math.ming` 也 `none` |
| `repro.mjs`(进程内包装 `Interp.callStd`:在 `str.join` 前向 `args[0].a` push `"MUTATED"`) | `tree=true` → `"abMUTATED/2\n"`;`tree=false`(VM) → `"abMUTATED/3\n"`;证实 tree 拷贝、VM 不拷贝(与 reviewer 复现一致) |
| `ming cc probe.ming --emit-c` / `join.ming` / `join_expr.ming` | 均 exit 1:`C1 不支持该程序形态:let 推导 null` / `let 标注 Vec(C2 仅数值/str/Vec[i64])` / `print Call(Vec/Map 形态属 C4)` |
| `ming cc math.ming --emit-c` | exit 0(std.math 可发射) |
| `ming api str join --json` | `ok:true`,签名/effects/panics/cost 完整;`ming explain join.ming:4 --json` → `kind:std`, `callee:std.str.join`,panics/cost 完整 |
| `taint.ming`(`crypto.sha256(s)` 其中 `s` 来自 `fs.read_file`) | check exit 1:`M3049 参数 #1 类型不匹配:期望 str,实际 Untrusted[str]` |
| `unicode.ming`(`"\u{1F600}"`, `"\u{D800}"`) | tree/VM `1,4,1,1,1,3,1`:`char_len=1`, `byte_len=4/3`, `chars().len()=1`;check exit 0 |
| `mapset2.ming`(`Map[i64,bool]`,`R2 修复前历史快照`) | check exit 0;运行:打印 `3.0`/`1.0`;`k==3` false;`k+10` exit 101 `M3008 运算符 "+" 不支持 float 与 int`(tree/VM 同;v1.27.2 R2 修复后显示整型,见 §8 R2) |
| `tests/run.mjs:22618–22638`(v99.4,只读检查,`R2 修复前历史快照`) | 既有黄金明确锁定 `Map[u8,str]` 的 `debug(m)` 输出 `{1.0: "a", 200.0: "b"}`;修复 R2 会改此黄金值(已改,见 §8 R2) |
| `typeshadow.ming`(`struct Set`/`struct Deque`) | check exit 0;tree/VM 运行输出 `3` |
| `vecshadow2.ming`(`struct Vec` + `let a: Vec` 注解) | `ming check` 抛 Node `TypeError`(checker.js:1083 `t.nt` of undefined,经 1176 `go(t.args[0])`),无 M 诊断——内置名与用户类型冲突的既有脆弱性,非本 ADR 修复范围 |
| `args.ming`(`main(args: Vec[Untrusted[str]])`) | tree/VM `2 --verbose foo` |
| `maptype.ming`(`Map[str,Untrusted[str]]`, `Result[(Map...,Vec...),str]`) | check exit 0;tree/VM `abc`、`1 0` |
| Node `TextDecoder` 小探针 | `ignoreBOM:true` 保留 `\uFEFF`;默认剥离;过长 `C0 80` 抛错 |
| Node `Buffer.from(s,'base64')` 小探针 | `AB==`→1 字节(非规范被接受)、`A===`/`!!!!`→0 字节、`AQ`(无填充)接受、`-_8=`(URL-safe)接受;→ 必须自己严格校验 |
| Node `zlib` 小探针 | Node 24.11 `gzipSync('hello')`:MTIME=0、OS=10、level 9 时 XFL=2;裸 `notgzip` → `Z_DATA_ERROR`;`maxOutputLength:2` → `ERR_BUFFER_TOO_LARGE`;`maxOutputLength:0`(对 `gzipSync('')`) → `ERR_OUT_OF_RANGE: must be >= 1`;两个 gzip 成员拼接可解成 `ab`;尾随垃圾 `Z_DATA_ERROR`;改坏 CRC → `Z_DATA_ERROR` |
| `ming version` | `Ming v1.26.0`;HEAD `dd48978`;工作树仅有本 ADR 未跟踪 |

### 9.3 未验证/未实现(不要读成已交付)

- 新 std 函数(§4)均**未实现**;其 API 行为/错误文本/预算以未来实现与测试为准。
- T2 Option B 新类型的性能、AOT wire、wasm strict、C1 拒绝消息、与用户 `Set` 的兼容性只做了成本分析,未做原型(**Option C 已于 2026-12-18 交付,见 §7 T2「实施状态」;本节其他「未实现」陈述为 ADR 初稿证据快照**);R2 已于 v1.27.2 修复(2026-12-26,见 §8 R2;§158 回归),原「未实现修复」陈述不再有效。
- gzip 跨 Node 版本/跨平台的字节一致性未承诺(仅用 Node 24 本机探针验证了头、错误码、maxOutputLength、多成员行为)。
- wasm 对每个新函数的实际 strict 输出未逐一跑(尚无实现);只验证了「非直接调用回落」机制与 `main` 的 `wasm_status:"none"` 形态;shape 级不资格形态据 `numOkElem`/`GUIDE.md:1320` 与 `probe` 实验,实现时补两形态测试。
- `--max-alloc`/`--mem-report` 对新函数的具体数值未测(尚无实现);只按 sink/先例给出规则。
- Pomar 46 模块未重新取数;`docs/quickref.md` 的最终行数编排留给实现时(docs_check 强制)。
- 未运行全量 `node tests/run.mjs`(仅 docs_check);本 ADR 零实现,不需要以全量套件作为本次交付门槛;实现计划以它作为每片门槛。
