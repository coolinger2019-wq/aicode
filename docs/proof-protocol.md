# Ming 证明协议 v1——义务标识、SMT-LIB 导出与可独立复核证书规范

> **状态**:v1.1 首批(S-1 + S-2,plan §4.21 切片表)+ v1.02.6 R-20(provenance manifest,ADR-013)+ v1.03.1 manifest v2(证书指纹绑定,ADR-014 §9 U8)+ v1.03.0 S-3a(自产线性证书,ADR-014)· **日期**:2026-11-23(manifest 增补 2026-11-27;manifest v2 2026-11-27;证书 2026-11-27) · **实现**:`src/proofsmt.js`(SMT 编码)/ `src/prover.js`(判定 + 负环边出处)/ `src/proofcert.js`(证书渲染)/ `src/checker.js`(VC 采集,`checkIndexBoundsStatically`)/ `src/manifest.js`(provenance manifest 构造)/ `bin/ming.js`(旗标与协议字段)
> **范围**:本文档规范五件事——①证明义务标识(`proof_obligation_id`)的文法与语义;②`ming check --proof-format smt-lib` 的 SMT-LIB 2.0 输出格式;③`--json` 协议的加法式字段(`proof_obligation_id` / `solver_status` / `proof_smt` / `proof_cert`);④`--proof-manifest <path>` 的 provenance manifest schema v2(v1→v2,§4.5);⑤`ming check --proof-format cert` 的**可独立复核证书**(判据/归一/引用规则/覆盖边界,§10)。
> **立场声明**:Ming 的证明器是 **QF_LIA 限定子集**(线性整数算术的差分约束求解,`src/prover.js`)。本文档只描述**它实际做了什么**,不描述"理想证明器应该做什么";每一处能力边界都以"内部证明器不证明什么"一节如实登记。`solver_status` 是 **Ming 内部证明器的判定口径**,不是外部求解器结论——外部求解器对同一义务可能给出更强或不同的回答,这正是外部审计的价值,解读规则见"外部求解器消费方式"。证书(§10)**不是** Alethe、不冒充 Alethe,也不证"程序正确"——它证的是"该义务按本协议编码后的约束集不可满足"。
> **关联**:[GUIDE.md §6 契约与静态边界证明](../GUIDE.md) / [docs/diagnostics.md](diagnostics.md)(M3045/W3105)/ [docs/stability-contract.md](stability-contract.md)(承诺面口径)/ [docs/roadmap-infrastructure.md §5.1](roadmap-infrastructure.md)(原始需求)/ plan §4.21(裁决与切片)/ [ADR-014](adr-014-alethe-feasibility.md)(S-3 重定义与证书裁决)。

---

## 1. 义务模型:什么是"一个证明义务"

静态边界证明遍(`checkIndexBoundsStatically`)对每个**满足采集门槛**的索引点采集一个义务(VC,验证条件):

- **采集门槛**(全部满足才采集;不满足 = 静默不采集,见 §6):函数带 `requires`、含非 `mut` 的 `Vec[i64]` 参数、索引点位于直线体或干净的范围 for 循环体内。索引表达式**不可线性化**时义务仍采集(聚合状态 = unproven),但目标不编码(见 §3.4)——"未编码"不等于"未采集"。
- **义务内容**:对索引形式 `i`(线性形式),在假设集 `H` 下证明两方向——
  - **low**:`0 <= i`;
  - **high**:`i < len$<基名>`(`len$x` 是 Vec 参数的长度符号)。
- **假设集 `H`**:`requires` 的线性叶子合取(线性形式)⊕ 范围 for 的循环区间约束(`lo <= i$<n> < hi`,仅 loop 作用域义务)。

义务判定(内部,`proveImplication`):方向成立 = **proven**;取反可证(违反方向被假设集强制——未必存在具体反例,见 §6.2 规则 4 豁免)= **refuted**;其余 = **unknown**(内部放弃判定)。义务聚合三态 = `--proof-report` 的 `kind`:两向 proven → `proven`;任一方向 refuted → `violated`(M3045);其余 → `unproven`(默认静默,`--warn-unproven-index` 下 W3105)。

## 2. 义务标识方案:`proof_obligation_id`

**文法**:

```
proof_obligation_id ::= "vc:" <函数名> ":" <序号>
<函数名>             ::= Ming 函数标识符(模块级 fn 名;本地函数不在证明面,见 §6)
<序号>               ::= 十进制正整数(1 起)
```

**语义**(方案在本文定义一次,`--json` 与 SMT-LIB 输出两处共用):

1. **序号 = 该函数内义务的采集顺序**(深度优先、按源码求值序遍历函数体的确定性顺序),从 1 开始连续编号。
2. **模块内唯一**:函数名在模块内唯一(M3009 保证),序号单调 → 同一模块内 `vc:<fn>:<n>` 恒指向同一义务。
3. **跨模块**:不同模块可以有同名 `vc:f:1`——跨模块消歧靠诊断自带的 `file` 字段与 SMT 脚本的文件分节注释(`; ===== 文件:<路径> =====`),**不**把路径编进 id(id 保持精简可引用;路径按命令行展示路径原样,见 §3.3)。
4. **稳定性**:同一源文件在同版本工具链下,义务采集顺序是确定性的(不依赖哈希序/时间/随机);义务增删(改源码)自然改变后续序号——id 标识的是**本次检查中采集的义务实例**,不是跨版本的源码位置句柄。
5. **消费面**:M3045 / W3105 诊断(仅 `--proof-format smt-lib` 开启时,见 §4;`--proof-format cert` 不挂诊断注解——证书节的义务节自带同一 id)、`--json --proof-report` 的义务条目(同上)、SMT-LIB 脚本注释(每次输出)、证书文本的义务节(§10,`; ---- vc:<fn>:<n> — ...`)。

## 3. SMT-LIB 输出格式(`--proof-format smt-lib`)

### 3.1 脚本结构

一个命令输出**一个**完整 SMT-LIB 2.0 脚本(stdout 承载;`--json` 模式下作为 `proof_smt` 字符串字段承载,内容逐字相同)。结构:

```
(set-logic QF_LIA)
(set-info :source "Ming 证明义务导出(QF_LIA 子集;规范见 docs/proof-protocol.md)")
; ===== 文件:<展示路径> =====          ← 多文件检查时按命令行顺序分节;单文件同样有此行
; ---- vc:<fn>:<n> — 索引 <索引原文>(scope: <body|loop>)----
; 方向 low — ming 内部判定: <proven|refuted|unknown>(期望/说明文本)
(push)
(declare-const <符号> Int)...
(assert <假设>)...                    ← 该义务的假设集 H(逐条)
(assert (not <low 目标>))             ← 取反方向目标
(check-sat)
(pop)
; 方向 high — ming 内部判定: ...(期望/说明文本)
(push)
...
(check-sat)
(pop)
(exit)
```

**结构不变式**(每个输出必须满足,§5 的冻结承诺以此为准):

1. 首行恒为 `(set-logic QF_LIA)`;末行恒为 `(exit)`。
2. 每个可编码义务两方向各**恰好一个** `(check-sat)`(low 在前、high 在后);`(declare-const)` 全部位于其所在 `(push)` 块内、任何 `(assert)` 之前。
3. 每个方向块以 `(push)` 开、`(pop)` 闭——块间零状态泄漏(义务 A 的断言不影响义务 B 的回答)。
4. 括号配平;注释(`;` 起行)不进入求解器状态。
5. **零义务脚本**(无可分析基 / 无索引点 / 假设集自相矛盾整函数放弃等):输出"头两行 + `; 无证明义务` + `(exit)`"——空脚本诚实声明无事可检,不伪装成已证明。

**为什么方向是独立 check-sat**:义务目标 `0 <= i ∧ i < len$buf` 的合取**不能**用单块 `assert (not (and P Q))` 检验——`¬(P∧Q) = ¬P ∨ ¬Q` 是析取,存在"违反一方向但满足另一方向"的模型会让合取取反可满足,把 proven 误读成 sat。内部判定与脚本都按**逐方向**检验(`H ∧ ¬low` 与 `H ∧ ¬high` 各自独立),这是本协议的结构性要求,不是风格选择。

### 3.2 理论与符号编码(QF_LIA,如实编码面)

- **理论**:`QF_LIA`(无量词线性整数算术)。变量一律 `Int`;谓词只含 `+ - *`(* 仅限常量×变量)与 `= < <= > >=`(Ming `==` 映射为 SMT `=`)。无常量传播、无位运算、无浮点、无量词——内部证明器采集到什么就编码什么,**不虚标**。
- **变量声明**:每个出现的名字 `(declare-const <符号> Int)`;声明集 = 该方向块中假设集与方向目标出现的名字的并(确定性:按假设逐条、系数 Map 插入序收集)。
- **线性形式渲染**:`Σ coeff·var + c` → `(+ (* <c> <x>) ... <常数>)`;系数 ±1 省略乘法;系数 0 不出现(规范形);常数项最后;全零形式渲染为 `0`。
- **负数**:SMT-LIB 数字字面量无符号——负常数/负系数一律用一元减 `(- n)`(如 `(* (- 2) x)`、`(- 5)`),保证严格合规(求解器普遍同时接受 `-5` 字面量,本协议不依赖该宽容)。
- **内部符号**:`len$<参数名>` 与循环区间符号 `i$<n>` 原样输出——`$` 是 SMT-LIB 简单符号的合法字符(letters/digits + `~!@$%^&*_-+=<>.?/`,不以数字开头,且**不是保留字**——第三条件见下条重写规则),且 `$` 不是合法 Ming 标识符字符,不与用户名冲突。
- **保留字重写**:Ming 标识符命中 SMT-LIB 保留字/内建排序/内建函数符号(官方规范 §3.1 保留词含 `_`;`as`/`exists`/`forall`/`let`/`par`/`match`/`Int`/`and`/`div`/`mod` 等,黑名单在 `src/proofsmt.js` 保守并集)时**整脚本统一重写**:追加 `_v`,再撞顺延 `_v2`/`_v3`…。重写为**双射**(同一名字全脚本恒同一符号;不冲突恒原样),重写只改脚本符号名,不改义务语义。示例:参数 `div` → 脚本符号 `div_v`;参数 `_` → `__v`。

### 3.3 确定性与路径

同一输入(同一文件内容 + 同一命令行参数序列,顺序敏感)恒产出逐字节相同的脚本:无时间戳、无随机顺序、无工具链版本号。文件分节注释与义务头注释中的路径按**命令行展示路径原样**(不绝对化、不规范化、不解析)——用户传相对路径则脚本含相对路径;这是用户输入的回显,协议本身不引入绝对路径。

**项目模式例外(登记,2026-11-27 审查 MAJOR-1)**:无文件参数的项目模式(`ming.toml` 入口,裸 `ming check`)没有"命令行展示路径"——脚本文件分节沿用入口的**解析路径(当前为绝对路径)**,这是本节展示路径口径的唯一例外。provenance manifest 侧已按项目根相对化(§4.5,manifest 无绝对路径);脚本侧相对化会改动 check 的输入路径口径(诊断 `file` 字段一并变化),超出本批预算,登记为后续候选(改动须同步本节与 §4.5)。

**逐字节确定性由入库黄金锁定**(R-19):`tests/proof_fixtures/` 保存九语料测试矩阵(六判定形态 `proven` / `refuted-sat` / `refuted-unsat` / `unknown` / `zero` / `loop` + 三输出形态 `reserved`(保留字重写)/ `nonlinear`(不可线性化:零命令)/ `multifile`(两文件分节))的完整 SMT-LIB 脚本,`node tests/z3_check.mjs` 在 z3 探测**之前**逐字节比对——同一实现在任何机器上重新生成必须与 fixture 完全一致。实验面(§5:注释措辞/分节格式/set-info 文本)的任何变更都会使比对失败,须通过 `node tests/z3_check.mjs --update-fixtures` **显式更新** fixtures——**更新即审查信号**(git diff 逐字节可审,不随生成重跑而静默漂移);`--no-comments` 可剥离注释先看纯命令面差异。

### 3.4 内部判定注释(诚实标注)

每个方向块头注释携带内部判定,逐字面固定:

| 内部判定 | 注释 | 外部求解器的期望回答 |
|---|---|---|
| `proven` | `proven(期望 unsat)` | `unsat` |
| `refuted` | `refuted(内部判定违反方向被假设集强制;期望 sat——若外部 unsat,先核对假设集自身可满足性,见协议 §6.2 规则 4)` | `sat`——**前提是假设集自身可满足**;假设集不可满足时外部必答 `unsat`,这**不是**分歧(豁免见 §6.2 规则 4) |
| `unknown` | `unknown(内部未判定;外部结论不设期望)` | 无期望(sat/unsat 皆可能) |

索引表达式不可线性化的义务(`form` 为 null):义务头注释 + `; 索引表达式不可线性化:义务目标未编码(内部未证明;无 (check-sat) 可发射)`,**不发射任何命令**(无 push/declare/assert/check-sat)——没有可检目标时发射假设断言只会产出无意义的 sat,协议选择不伪装。

## 4. `--json` 协议字段(加法式)

全部字段仅在 `--proof-format smt-lib` 开启时出现;**不带该旗标时,`--json`/`--proof-report`/`--warn-unproven-index` 的既有输出逐字节不变**(字段只增不改;`fix`/`cause` 先例同款)。

### 4.1 诊断对象上的字段(M3045 / W3105)

| 字段 | 类型 | 语义 |
|---|---|---|
| `proof_obligation_id` | string | §2 的义务标识;指向该诊断对应的义务 |
| `solver_status` | string | **Ming 内部 QF_LIA 证明器**对该义务的判定(见下表);**不是外部求解器结论** |

发射点与取值(当前全部证明义务诊断面;M3041/M3042 属契约判定面、无稳定义务标识,不携带这两个字段):

| 诊断 | 义务状态 | `solver_status` |
|---|---|---|
| `M3045[index-bounds-violated]` | 违反方向被内部判定强制(未必存在具体反例——假设集不可满足时同样 refuted,见 §6.2 规则 4) | `"sat"` |
| `W3105[index-bounds-unproven]` | 内部放弃判定 | `"unknown"` |
| proven 义务 | 两向内部可证 | 不发诊断——`"unsat"` 在 `--proof-report` 义务条目与脚本注释中可见 |

`solver_status` 全值域 = `{"unsat", "sat", "unknown"}`,映射规则统一为:**proven → unsat;refuted(违反方向被强制)→ sat;unknown → unknown**。注意 `sat` 指向诊断消息中具名的**违反方向**(M3045 消息只点名被证伪的那一方向;同一义务另一方向可能仍为 unknown)。

### 4.2 `--proof-report` 义务条目上的字段

`proofs.functions[].obligations[]` 每条 additive 增加 `proof_obligation_id`(同 §2,序号 = 条目顺序)与 `solver_status`(由条目 `kind` 映射:`proven→unsat` / `violated→sat` / `unproven→unknown`)。

### 4.3 顶层 `proof_smt`

字符串字段 = 本次输出的完整 SMT-LIB 脚本(与文本模式 stdout 逐字相同)。`--proof-report` 与 `--proof-format` 可并存:`proofs` 与 `proof_smt` 共存于同一 JSON 对象。

### 4.4 退出码与文本模式

**退出码语义零变化**:0(无错误诊断)/ 1(有错误诊断,如 M3045)/ 2(strict-wasm 回落)。SMT 导出是纯输出选项,不改变任何判定。文本模式:诊断与 `--proof-report` 摘要行走 stderr/既有 stdout 通道,SMT 脚本追加在其后输出到 stdout(`--proof-report` 并存时 stdout = 摘要行 + 脚本;无 `--proof-report` 时 stdout = 纯脚本)。`--proof-format cert` 同口径(文本模式 stdout = 证书文本,§10)。

**未知旗标值不静默**:`--proof-format <smt-lib|cert 之外的取值>` → stderr 具名报错 + exit 1(消息逐字 `--proof-format 仅支持 "smt-lib" 或 "cert"(得到 "<值>")`;v1.03.0 取值扩展时由 §113.3 与 §117.3 双锚点锁定);缺值 → 解析层 `--proof-format 需要一个值` + exit 1。其他命令(run/test/…)不消费本旗标(按既有"命令只读自己认识的旗标"风格忽略)。

### 4.5 provenance manifest(`--proof-manifest <path>`,v1.02.6 / ADR-013;v1.03.1 manifest v2)

脚本逐字节确定,但消费者无法仅凭脚本回答"哪个工具版本、哪版采集逻辑、什么整数模型、对应哪份源码"(外部评审 cwahq/Klara,2026-11-26 指向的 provenance 缺口)。`--proof-manifest <path>` 在工件**旁车**写一份确定性 JSON 出处清单(sidecar)——工件字节零变化,清单可被 git diff 审查(`pass_hash`/源哈希变化即提示重证)。

**v1 → v2(自 v1.03.1)**:v2 在 v1 的 8 键**原序之后**追加第 9 键 `artifacts`,`manifest_format` 升为 `2`——**字段只增不改**;`--proof-manifest` 同时放开到 `--proof-format cert`(cert 模式的 `obligations[]` 每条**多出 `cert` 键**——`{id, scope, internal_verdict, cert}`,smt-lib 模式仍恰三键)。因此 **v2 = v1 + `artifacts` + cert 模式义务字段**;v1 的 8 键字段语义、键序、`sources` 路径口径、`solver` 回填位语义均不变。本仓库**不提供** v1 消费者解析器(我们只是产出方)——v1 消费者按"忽略未知字段"读取 v2 的前 8 键即为兼容路径;**严格校验 `manifest_format === 1` 的消费者会拒绝 v2(这是预期:兼容实现应接受 `1..2`,并按 `manifest_format` 决定 `artifacts`/`cert` 是否存在)**;反之 v2 消费者遇到 `manifest_format: 1` 应知道 `artifacts`/`cert` 不存在。

**用法与约束**:

```bash
ming check f.ming --proof-format smt-lib --proof-manifest f.manifest.json
ming check f.ming --proof-format smt-lib --proof-manifest f.manifest.json --json   # 顶层 additive proof_manifest
ming check f.ming --proof-format cert --proof-manifest f.cert.manifest.json         # v1.03.1:cert 模式放开
ming check f.ming --proof-format cert --proof-manifest f.cert.manifest.json --json  # 同上,JSON 模式
```

- 必须与 `--proof-format smt-lib` **或** `--proof-format cert` **同用**:缺该旗标 → stderr 具名 + exit 1(消息逐字 `--proof-manifest 需要与 --proof-format smt-lib 或 cert 同用(manifest 描述的就是该证明工件)`;v1.03.1 前置消息只列 smt-lib,随 cert 放开同步更新——§113.20 锁定);缺值(**空格形式**)→ 解析层 `--proof-manifest 需要一个值` + exit 1。`--proof-manifest=` 空值 = 空路径(写盘失败,exit 1 具名)。路径含 `=` 时请用空格形式 `--proof-manifest <path>`(等号形式在第二个 `=` 处截断,是 `parseArgs` 的既有行为,不在本协议范围)。
- **`-`(stdout)拒绝**:工件与 manifest 同时写 stdout 会互相污染(消费者无法区分两个工件的边界),这是对 ADR-013 §3 的 `<path|->` 的**实现期收窄**;拒绝消息给出替代指引(写文件路径),exit 1。smt-lib 与 cert 两种模式同口径(§113.20/§113.33)。
- **输出路径安全校验**:manifest 路径解析后与本次检查的任一源文件、或采集 pass 涉及的三个工具链源文件(`src/checker.js` / `src/prover.js` / `src/proofsmt.js`)重合 → **拒绝覆盖**并 exit 1 具名(静默覆盖源文件 = 数据丢失;Windows 下按大小写不敏感比较)。
- 文本模式:stdout 仍为纯工件(逐字节不变;`--proof-report` 并存时 stdout = 摘要行 + 工件),stderr 在诊断之后追加一行回执 `provenance manifest 已写入 <path>`;`--json` 模式:顶层 additive `proof_manifest` 对象(与落盘文件**同一构造**),既有字段与不带旗标输出逐字节不变。
- 写盘失败(目录不存在/不可写)= 命令行输入错误:stderr 具名 + exit 1;**不影响任何证明判定与退出码语义**(清单是纯输出选项)。构造期只把可预期的输入错误(路径重合/工具链源文件不可读)转述为 exit 1;意外内部错误按内部错误口径暴露,不伪装成用户输入错误。

**字段(v2,自 v1.03.1 冻结;v2 = v1 + 末尾 `artifacts`)**——键序即下表序;数组序见各行:

| 字段 | 类型 | 语义 | 确定性来源 |
|---|---|---|---|
| `manifest_format` | int | schema 版本,当前 `2`(`1` = v1.02.6 的 8 键形态;加法演进 = 升版,ADR-013 §4) | 常量 |
| `spec` | string | 协议标识 `"ming-proof-protocol/1"`(协议版本,非 schema 版本) | 常量 |
| `tool.name` / `tool.version` | string | `"ming"` / 工具版本(与 `ming version`、`package.json` 同源:CLI 的 `VERSION` 传入,不手抄) | 常量 |
| `collection.pass` | string | 采集遍名 `"checkIndexBoundsStatically"` | 常量 |
| `collection.pass_hash` | string | 采集 pass 指纹 `sha256:<hex>`,范围与拼接方案见下 | 三源文件内容 |
| `collection.sources[]` | array | `{file, sha256}`:本次检查的源文件集合与哈希,见下 | 文件内容 |
| `integer_model` | object | `{domain:"Int", semantics:"i64 checked", overflow:"panic M4002"}`:诚实声明语义域(i64 检查溢出,panic 先于值进入模型);**不虚构 SMT 侧假设** | 常量 |
| `engine_contract` | object | `{eval_order, differential}` 语义面摘要——**自由文本,非机检**(见下) | 常量(随版本变更) |
| `obligations[]` | array | `{id, scope, internal_verdict:{low,high}}`(smt-lib 模式)/ 同名条目 + `cert:{low,high}`(cert 模式),采集序 | 采集序 |
| `solver` | null | **消费者回填位**,Ming 永不填充(见下) | — |
| `artifacts` | object | **v2 新增**,固定最后:`{smt_lib_sha256?, cert_sha256?}`——本次导出实际产出的工件文本哈希,**各自存在才输出**(见下) | 工件文本字节 |

**`artifacts`(v2 新增:manifest ↔ 工件字节绑定)**:键序固定 `smt_lib_sha256` → `cert_sha256`;每个值 = `"sha256:" + sha256(该工件**完整文本**的 UTF-8 字节)`,不做换行/空白规范化。**当前导出恒只产一件工件**——`--proof-format smt-lib` 只出 `smt_lib_sha256`,`--proof-format cert` 只出 `cert_sha256`(未来双导出可并存两键)。哈希对象与 `--json` 的 `proof_smt`/`proof_cert` 字符串**同一构造**,与文本模式 stdout 的工件部分逐字节相同(`--proof-report` 并存时工件是 stdout 的工件尾段,不是整段混合流)。

**项目模式(§3.3 例外)在 v2 的如实传导**:项目模式下 SMT/证书的文件分节沿用入口的**解析路径**(§3.3/§10.6 既有例外),而 `artifacts` 如实绑定该工件字节——因此**同一项目在两个不同根/机器上导出的 manifest 字节会不同,差异仅限 `artifacts`**(其余 8 键仍逐字节相同);同一根重跑仍逐字节相同。这是既有脚本侧例外的如实传导,不是新机制;修掉脚本侧路径例外时本项随之消失(§113.26 锁定该限制)。

**TOCTOU 闭环口径(诚实范围)**:`artifacts` 绑定的是"**manifest ↔ 该次导出的确切工件字节**"。这里的一致性核验默认是**三元组** = (manifest, 工件文件, 工件内的 vc 节):①`manifest.artifacts.smt_lib_sha256 == "sha256:" + sha256(脚本文件)`(或 `cert_sha256` 对证书文件)——否则 manifest 与工件不是同一次导出;②manifest 的 `obligations[]` 与工件内 `; ===== 文件:<展示路径> =====` 分节 + `; ---- vc:<fn>:<n> ----` 节按序对应——否则义务表与工件内容错位。**工件边界识别配方**:需要哈希核验时用文本模式且**不加 `--proof-report`**(此时 stdout 即完整工件);若已带 `--proof-report`,工件从首行 `(set-logic QF_LIA)`(SMT-LIB)或证书头注 `; ===== Ming 线性不可满足证书(cert v1)=====` 起,哈希前须剔除其前的摘要行(manifest 的哈希对象本就是工件文本,不是混合流)。这**闭合了单次导出内**"manifest 描述的是另一份工件"的窗口(ADR-014 §9 U8 与 v1.03.0 审查登记的诚实限制)。**未闭合(如实)**:smt-lib 与 cert 是**两次独立导出**,各自 manifest 各自绑定各自工件——**跨导出无互绑**(证书不记录脚本哈希,脚本不记录证书哈希,两份 manifest 之间也不互相引用)。需要交叉复核时,仍须**同一份输入、同一工具版本**重新生成两件工件;若两次导出之间源码/工具链发生变化,对应关系可能失真——v2 不假装消除这一点。

**`collection.pass_hash` 范围(ADR-013 §2 裁决口径,v1 冻结)** = 采集相关源文件**全集**的三个文件内容:`src/checker.js`(采集遍 `checkIndexBoundsStatically` 本身)+ `src/prover.js`(逐方向判定)+ `src/proofsmt.js`(编码/符号面)。拼接方案(§113 测试侧按同一方案用 `node:crypto` 独立复算):

```
pass_hash = "sha256:" + sha256( "ming-proof-protocol/1\n"
                                + "src/checker.js\n"  + sha256hex(文件原始字节) + "\n"
                                + "src/prover.js\n"  + sha256hex(文件原始字节) + "\n"
                                + "src/proofsmt.js\n" + sha256hex(文件原始字节) + "\n" )
```

只用仓库相对路径常量与文件原始字节——不含绝对路径/时间戳,跨机同内容同值。范围过宽(无关改动使全量 manifest 失效)与过窄(采集逻辑改了 hash 不变)的风险按 ADR-013 §6 以"采集相关源文件全集"首版为准,证据驱动收窄(收窄 = 下一次 `manifest_format` 升版)。

**`collection.sources[]`** = 本次检查**加载的源文件全集**:命令行输入(按命令行顺序)⊕ `use` 依赖(按加载序),按解析后绝对路径去重,`file` 取首次出现的**展示路径原样**(§3.3 口径:不绝对化/不规范化/不解析——用户传相对路径则清单含相对路径);**项目模式**(entry 来自 `ming.toml`)下 `file` 一律改为**项目相对路径**(相对 ming.toml 所在目录、正斜杠、不 `..` 逃逸)——项目入口在 CLI 内部是解析后绝对路径,不相对化会让同一项目在两台机器上 manifest 字节不同。`sha256` 为文件**原始字节**的哈希。**不可读源跳过**(检查阶段已发 M3022 等诊断;manifest 只列可读源,不让一个坏输入吞掉诊断与脚本)。依赖同样改变义务集,故与脚本分节同口径纳入(不是只记命令行文件名)。**注意**:同一项目模式下 SMT 脚本的文件分节仍是入口解析路径(§3.3 项目模式例外,脚本侧本批未相对化)——本节的"manifest 无绝对路径"只约束 manifest,脚本侧例外在 §3.3 如实登记,两侧不互相掩盖。

**`obligations[]`**:`id` 与 §2 同一方案(`vc:<fn>:<序号>`,序号 = 采集序);`scope` = `body|loop`(§1);`internal_verdict` 携带**内部逐方向判定原值** `proven|refuted|unknown`——**不**做 §4.1 的 `solver_status` 三态折叠(折叠属诊断协议面;manifest 保留原值,`unknown` 如实保留,消费者可自行计数)。顺序 = 脚本块顺序 = `--proof-report` 义务条目顺序。**smt-lib 模式条目形状与 v1 逐字节相同**(恰 `id`/`scope`/`internal_verdict` 三键);**cert 模式**每条追加 `cert: {low, high}`,每个方向 `{has_cert, uses_goal, vacuous, reason}`(键序即此序,与证书文本逐项同源):

| `cert` 子字段 | 类型 | 语义 |
|---|---|---|
| `has_cert` | bool | 该方向有可独立复核的证书(`; refs:` 存在) |
| `uses_goal` | bool \| null | 是否引用取反目标(§10.4);**无证书 = `null`**(对应文本 `uses_goal: n/a`) |
| `vacuous` | bool \| null | 有效假设集自身不可满足(§10.4);**proven 方向恒有值**(即使无证书,与文本 `; vacuous:` 一致),非 proven 方向(refuted/unknown)= `null` |
| `reason` | string \| null | 无证书的**机器可读标记**(`refuted`/`unknown`/`const-false`/`no-cycle`/`goal-split`/`goal-conjunction`/`unrenderable-assumption`/`missing`;提示文本映射见 §10.5);有证书 = `null` |

**已知限制(后续版本候选,§113.29 登记)**:§2.3 口径下不同模块可有同名 `vc:f:1`,而本数组条目**无 `file` 字段**消歧——消费者须按条目顺序对照工件文件分节与 `sources[]` 定位归属;消歧方案 = 条目携带文件限定(加法演进,`manifest_format` 再升版——v1.03.1 的 v2 已用于 `artifacts`,本项**未随 v2 交付**)。

**`engine_contract` 非机检**:该字段是自由文本的语义面摘要(`eval_order` = 源码序物化 #90/#92/#93 的对齐结论;`differential` = tree/VM/wasm/cc 四腿差分模糊证据指针——PR 门禁单种子 44044×25、nightly 3 seeds×120),**不随单次检查计算、不可由 manifest 自身验证**——它是诚实声明,不是机器可检断言。漂移风险由本文档与 §113 的逐字断言承担(改文本 = 测试与文档同步变更)。

**`solver` 恒 `null`(消费者回填位)**:Ming 不跑外部求解器;该位留给消费者记录"哪个求解器/版本对哪些义务给出 sat/unsat"。回填工具与格式不在本协议(ADR-013 §6 登记 S-5+/Agent 协议候选)。`solver: null` **不是**"尚无结论"断言——内部判定在 `obligations[].internal_verdict` 如实携带;Klara 的"unknown 不得折叠为 pass"在 manifest 层 = `internal_verdict` 原值保留、消费者可计数。

**确定性**:键序固定(表序)、数组序固定(命令行序/加载序/采集序);无时间戳、无主机名、无随机序;不引入绝对路径(展示路径是用户输入回显;项目模式按项目根相对化);`artifacts` 哈希是工件文本的纯函数(不含路径/时间);同输入 + 同工具版本 → **逐字节相同 JSON**(2 空格缩进、UTF-8、LF、末尾恰一个换行)。§113 以 text/JSON 两次落盘逐字节相同 + 独立复算 sha256 锁定。

**与 fixture(R-19)的关系**:manifest 是旁车,不改变工件字节 → `tests/proof_fixtures/` 与 `tests/cert_fixtures/` 黄金不受影响;manifest 自身**不入 fixture 黄金**(它含工具版本与 `pass_hash`,版本升级即变;确定性由 §113/§117 双跑 + 独立复算锁定)。

## 5. 稳定性承诺(与 docs/stability-contract.md 口径对齐,不越权)

本协议是 **1.0 后新增面**(v1.1 首批),按 stability-contract §1.2 的 additive 先例入库(新增语言面/新增 `--json` 字段 = additive,非破坏)。分层承诺(**§10 的六项承诺六行并入本表**:判据与引用规则 / 文本渲染 / 覆盖率 / 有效性范围 / 与 Alethe 关系 / 是否纳入 P1–P8 —— 其中「是否纳入 P1–P8」**独立成行**(沿用本表既有行并增补 §10 证书面),其余五项为新增行):

| 面 | 状态 | 说明 |
|---|---|---|
| `proof_obligation_id` 文法与序号语义(§2) | **冻结**(自 v1.1) | 文法、序号规则、"模块内唯一"承诺不变;跨模块消歧方式(file 字段)不变 |
| `solver_status` 值域与映射规则(§4.1) | **冻结**(自 v1.1) | 三值集与 proven→unsat/refuted→sat/unknown→unknown 映射不变;新增值域 = additive(须本文档修订登记) |
| SMT 脚本**结构不变式**(§3.1 五条) | **冻结**(自 v1.1) | 任何演进不得破坏五条不变式 |
| SMT 脚本细节(注释措辞、分节格式、set-info 文本) | **实验性** | minor 版本可调整;外部消费者不应解析注释内容,只应消费命令结构。实验面变更必须通过 `node tests/z3_check.mjs --update-fixtures` 显式更新 `tests/proof_fixtures/`(**更新即审查信号**;默认严格逐字节,`--no-comments` 仅用于查看纯命令面差异) |
| 证书**判据**与**引用规则**(归一/恒等式/义务 id 对应,§10.2–§10.4) | **冻结**(自 v1.03.0) | 三件事不变:①**归一规则逐字固定**(§10.3:每条引用约束规范为 `Σ c_i x_i <= K_i`,其中 `(< a b)` 归一为 `a − b <= −1` —— **依赖整数语义,是判据的一部分**;`(>= a b)`/`(> a b)` 取反对称、`(= a b)` 拆双向并具名);②**验证判据自包含** = 存在非负整数 λ(本实现负环边上全为 1,同一断言可多重引用)使 `Σ λ_i c_i = 0`(逐变量恒等)且 `Σ λ_i K_i < 0`;③`vc:<fn>:<n>` 与证书节、断言序号(`#<n> d<0/1>`)的对应规则不变 |
| 证书**文本渲染**(排版/字段序/注释/标注位,§10.1) | **实验性** | 与 SMT 脚本注释同款:外部消费者应解析结构,不应比较排版;引用列表按假设采集序排序输出(确定性);字节确定性由 `tests/cert_fixtures/` 锁定(R-19 先例),`node tests/cert_check.mjs --update-fixtures` 为唯一更新通道(**更新即审查信号**) |
| 证书对 `proven` 集合的**覆盖率** | **不承诺** | 只覆盖"实数不可行核",覆盖范围以本文档(§10.5)为准;证明面扩面后可能出现无证书的 `proven`(**具名跳过**,不伪装、不静默 —— `; 无证书:<原因>`)。ADR-014 §3.3 列出的无单一负环路径(`==` 目标 / 防御性中断 / 仅 `constFalse` 布尔)在扩面时**必须先补出处记录**,不得直接宣称覆盖 |
| 证书的**有效性范围** | **不承诺** | 只证"该义务按协议编码后的约束集不可满足";**不含** (i) AST→约束的忠实性、(ii) 运行时安全(§7:proven 不消除 M4003)、(iii) 程序整体正确性 |
| 与 **Alethe** 的关系 | **非承诺** | Ming 不产出、不校验 Alethe;外部求解器证明日志是**由用户发起**的运行期动作(§6.4 配方),不进入构建链、不进入 CI 门槛;不提供 `--proof-format alethe`(有旗标 = 有承诺) |
| 保留字黑名单(§3.2) | 实验性(单射保证不变) | 黑名单扩圈只影响罕见冲突名的符号拼写,双射性质不变 |
| provenance manifest schema v2(§4.5,`--proof-manifest`) | **冻结**(v1 自 v1.02.6 / v2 自 v1.03.1) | 字段集(9 键)/键序(v1 的 8 键原序 + 末尾 `artifacts`)/确定性口径/`sources` 路径口径(§3.3 展示路径 + 项目模式相对化)/`artifacts` 哈希对象(= 工件完整文本的 UTF-8 sha256)不变;`obligations` 在 smt-lib 模式恒为 v1 三键形状,cert 模式追加 `cert{low,high}` 四字段(键序固定)。加法演进 = `manifest_format` 再升版(ADR-013 §4);**跨导出互绑**(smt-lib ↔ cert 工件之间)不在承诺面——各自 manifest 各自绑定,见 §4.5 TOCTOU 口径。**项目模式例外传导**:`artifacts` 随脚本文件分节的入口解析路径变化(§3.3 既有例外),跨根 manifest 字节不同、差异仅限 `artifacts`。`solver` 位是**消费者回填**语义(非 Ming 断言),回填工具/格式不在本协议(ADR-013 §6) |
| 本协议(含 §10 证书面)是否纳入 P1–P8 承诺面 | **未纳入** | 新面按契约 §1.2 走 additive;纳入承诺面须契约修订,本文档不预支 |

冻结面变更(改 id 文法/改值域/破结构不变式)自承诺生效日起走 stability-contract §4 弃用流程。

## 6. 外部求解器消费方式

### 6.1 基本用法(z3 示例)

```bash
ming check f.ming --proof-format smt-lib > f.smt2
z3 f.smt2
# 输出 = 逐块 (check-sat) 的回答序列,顺序 = 脚本中块顺序;对照脚本注释的"期望"逐块核对
```

任何 SMT-LIB 2.0 兼容求解器(CVC5/Yices/Bitwuzla…)均可消费;`push/pop`、`declare-const`、逐块 `check-sat` 是标准命令面,无求解器专属扩展。

### 6.2 结果解读(诚实规则)

1. **内部 proven(期望 unsat)+ 外部 unsat** = 一致,交叉验证通过。
2. **内部 refuted(期望 sat)+ 外部 sat** = 一致;外部模型(`(get-model)`,需自行追加)即内部反例的独立确认。
3. **内部 unknown + 外部 unsat** = 外部更强——**不构成 Ming 误证**:Ming 静态证明面本就保守放弃(见 §7),外部补证只增强结论,不改变 Ming 的报告行为。
4. **内部 proven/refuted + 外部回答相反** = 真实分歧候选,优先怀疑脚本消费方式(块顺序/期望错位)。**refuted 方向的豁免**:refuted 只声明"违反方向被假设集强制"(E(eff) ⊨ ¬goal);若假设集 L 自身不可满足(差分编码可能漏检 requires 矛盾,见 §6.3),外部必答 unsat 而"期望 sat"不成立——**先核对假设集自身可满足性再下分歧结论**,此类不是分歧,是"反例声明在不可满足假设集上无意义"的已知窗口(§3.4 注记已如实携带)。确认非豁免形态后按仓库流程报告 issue——三态判定与差分约束编码是内部合同(§56/§57 测试锁定),分歧即缺陷信号。

### 6.3 为什么外部可能更强(内部编码限制,如实)

内部判定走差分约束求解(Bellman-Ford,变量 ≤ 12),对约束形态有额外限制:系数须 ±1、双变量须一正一负(x−y 形态)、`!=`/`||`/非线性叶子不作为假设。**SMT 脚本编码的是采集到的完整线性约束合取,不受这些差分编码限制**——外部求解器可能从同一假设集证明内部放弃的方向(解读规则 3)。

另一处**忠实镜像**的后果:假设集不包含 `len$x >= 0` 域假设(内部证据集没有它,脚本不虚构)——外部求解器产出的模型可能呈现真实 Ming 不可能的负 Vec 长度。这只影响**模型**解读,不影响 unsat/sat 判定的正确性(判定正确性由规则 1–4 与豁免口径覆盖)。

### 6.4 外部求解器产证明的旁路配方(Alethe 等;S-3b,**非承诺面**)

本节是**文档配方**,不是一个 Ming 能力:外部求解器产出的证明日志由**用户**发起、由用户解释,不属于 Ming 的承诺面、不进入构建链、不进入 CI 门槛(仓库硬规则:零第三方依赖)。

```bash
ming check f.ming --proof-format smt-lib > f.smt2     # ① Ming 只交 VC(已有能力)
cvc5 --produce-proofs ... f.smt2 > f.proof            # ② 用户自选求解器产证明(旗标拼写按该版本自查:待核实)
carcara check f.proof                                 # ③ 用户自选独立检查器复核(规则覆盖/版本对应:待核实)
```

**必须如实携带的四点边界**(ADR-014 §4.1/§9):

1. **证明的作者是求解器,不是 Ming**——"可被独立证明检查器复核"在这条路上字面成立,但主体换了人;不得表述为"Ming 产出了 Alethe 证明"。
2. **每查询一份证明 vs 我们的多 `(check-sat)` 脚本**:本协议的脚本是**每义务两方向各一个 `(check-sat)`** 的单文件形态;若外部求解器的证明是"每查询一份",消费者需自行拆分脚本或按其输出约定对齐——**这条旁路不得改变 §3.1 的冻结结构**(只能在消费者侧处理,或另起旗标/另存文件)。
3. **版本漂移**:证明文本随求解器/检查器版本变化,不可作为入库黄金;把它当工件交付等于交付"某版本求解器的行为快照"。
4. **"Ming 不承诺可检"**:QF_LIA 的算术证明是否含洞、能否被独立检查器全检(尤其 carcara 对算术规则的覆盖)属**未核实项**(ADR-014 §2.2 U1–U3);在本协议里一律标"待核实",不据印象设计。

**重开触发器**(ADR-014 §6.2 S-3c / plan §4.20 P2 R-21):①cvc5 的 QF_LIA Alethe 证明可被 carcara 全检(实测语料级);②Alethe 规则集存在可承载线性组合(Farkas)证书的稳定规则(U4);③出现真实外部消费者。**三条缺一不启**;在那之前 Ming 的自产对象是 §10 的线性证书。

## 7. 内部证明器不证明什么(限制如实,不得夸大)

以下情形内部证明器**一律静默放弃**——"**义务未采集 ≠ 已证明**"(v0.57 起的语义,GUIDE §6 同口径):

- **控制流**:`while` / `loop`、分支语句之后的义务(非直线体停止采集)、嵌套 for、脏循环(体内重赋值循环变量/改写外层可见变量/藏不可分析分支);
- **区间**:for 的 iter 非 Range、区间不可线性化;
- **表达式**:`||` / `!=` / 非线性叶子(不作为假设)、索引表达式不可线性化(义务采集但目标不编码);
- **类型面**:`mut` Vec 参数、非 `Vec[i64]` 元素类型、别名重绑定(`let b = buf`)、本地函数(静态证明面不含本地函数);
- **全局**:requires 自相矛盾(负环 = 函数不可达 → 整函数跳过)、变量总数超上限(> 12 → 整函数放弃)。

因此:**`--proof-format smt-lib` 的脚本只覆盖"已采集"的义务**;脚本之外没有义务——既没有"未证明"清单,也没有"已证明全体"的声明。证明只报告,不改运行时语义(M4003 边界 panic 原样保留)。泛化能力(更多控制流/非线性/浮点)属于 plan §4.20 P2 的"证明扩面"门槛项,本协议不预支。

**可独立复核的证明工件**:v1 = Ming 自产的**线性(负环/Farkas 型)证书**(`--proof-format cert`,规范见 **§10**)——对已采集义务的每个判定来源为单一负环的 `proven` 方向,给出"若干已断言约束规范为 `Σ c_i x_i <= K_i` 后,存在非负整数 λ 使 `Σ λ_i c_i = 0` 且 `Σ λ_i K_i < 0`"的不可满足凭证;第三方以整数算术即可复核。**Alethe 证明日志不是 Ming 的产出**——外部求解器旁路的配方与"Ming 不承诺可检"的边界见 **§6.4**。

## 8. 验证状态(如实)

| 项 | 状态 |
|---|---|
| 内部判定面回归 | ✅ 全量套件既有分节(§56/§57 等)零校准全绿;本批新增 §113(S-1 专项) |
| 独立审查(2026-11-23) | ✅ 3 MAJOR 修复:保留字 `_` 漏网(官方规范 §3.1 核实)→ `__v` 重写;跨行索引注释破裂 → 空白折叠;refuted 注记虚假声明(无反例说成有反例)→ 豁免口径改词——§113.19 回归锁定;单源化保留字表(废除测试手抄副本) |
| SMT 语法自检 | ✅ 括号配平 / `(set-logic QF_LIA)` 首行 / `(exit)` 末行 / declare 前置于 assert / push-pop 配对 / 保留字重写双射——§113 结构断言锁定(保留字表单源 = `src/proofsmt.js`) |
| Z3 消费验证 | ✅ **CI 验证通过(2026-11-26,[run 45834397042 · z3-verify job](https://github.com/coolinger2019-wq/aicode/actions/runs/45834397042/job/139969754333),success)**——`tests/z3_check.mjs`(**当前** 9 语料 × 逐块对照:全 proven / 违反(假设集可满足)/ 违反(假设集不可满足 → §6.2 规则 4 豁免)/ unknown / 零义务 / loop 作用域 / 保留字重写(全 proven)/ 不可线性化(零回答)/ 多文件分节(4 块全 proven))+ `.github/workflows/ci.yml` 的 `z3-verify` job(ubuntu-latest,apt 装 z3 + `z3 --version` 探测;安装失败即 job 失败,不静默跳过)。**历史**:2026-11-23 实测本机无 z3 → 2026-11-26 接入 CI;接入前 pip z3 5.4.1 本机预检(6 语料 7 块断言全过,版本与 apt 包不同)。**诚实边界**:上述 CI 证据是 **6 语料时代**(2026-11-26);`reserved` / `nonlinear` / `multifile` 三新语料的 z3 逐块消费**待下次 CI z3-verify 运行覆盖**——本地无 z3,新增部分只有结构断言与黄金比对背书,不冒充已由求解器消费。同 run 的 macos-latest/node20 测试腿被 runner 平台回收(15 分钟整点 cancelled、零 step 记录,基础设施抖动)导致 run 级红,已触发仅失败 job 重跑;与 z3-verify 无关,job 级证据独立成立 |
| 跨求解器(CVC5 等) | ⏳ 未验证(无环境) |
| fixture 黄金(R-19) | ✅ `tests/proof_fixtures/` 九语料 SMT-LIB 脚本逐字节入库(六判定形态 `proven` / `refuted-sat` / `refuted-unsat` / `unknown` / `zero` / `loop` + 三输出形态 `reserved`(保留字重写:参数 `div` → 脚本符号 `div_v`,注释/义务 id 保持源码口径)/ `nonlinear`(不可线性化:义务目标不编码,只留诚实注释、零命令/零 check-sat)/ `multifile`(两 `.ming` 一次 check,两节按命令行顺序;**素材故意取字典逆序(`multifile-b` 在 `multifile-a` 前)——实现退化为按名排序时分节断言即红**),文件名与 `tests/z3_check.mjs` 的 `CORPORA` slug 对齐);矩阵在阶段 A 逐语料显式登记并断言 `expectVerdicts` / `expectCheckSats` / `expectSections`(分节数量与顺序)/ `expectMentions`·`expectAbsent`(形态子串,如 `(declare-const div_v Int)` 必含且 `(declare-const div Int)` 必不含),零义务与未编码脚本另断言**只允许框架命令**(`set-logic`/`set-info`/`exit`,允许列表而非命令黑名单,§3.1 不变式 5 / §3.4);比对在 z3 探测**之前**执行——**本机无 z3 也校验确定性黄金**,缺失 fixture 或不一致 = exit 1 并打印首处差异行(两侧截断 200 字符)。脚本以相对路径生成(`; ===== 文件:<文件名> =====`;单文件 = `<slug>.ming`,多文件 = `files[].name`),无时间戳/绝对路径,入库即黄金;更新唯一通道 = `--update-fixtures`(逐文件打印 新增/变更/未变,幂等——无漂移时重跑零 diff);**fixture 通过只证明输出未变(确定性),不证明内部判定正确——语义有效性由 §6 z3 逐块消费与 §7 限制口径承担;`--update-fixtures` 拒绝为生成阶段失败的语料写盘(审查 MAJOR-1),孤儿 fixture(目录多出文件)判失败(审查 MINOR-3)。** |
| provenance manifest(§4.5) | ✅ §113 v113.20–v113.29(v1)+ v113.30–v113.36(v2):旗标组合(缺 `--proof-format`/缺值/`-` 拒绝)/字段形状与固定序/义务与 `--proof-report` 互推(含 `unknown` 不折叠与零义务空数组)/`pass_hash` 与 `sources` 独立复算(含作用域敏感度与 use 依赖)/双跑逐字节/`--json` additive 原始字节同构造/无旗标输出零变化/**项目模式 sources 项目相对化 + v1 面跨根逐字节相同(v2 更新:artifacts 跨根必不同,§4.5 传导限制)**/**输出路径重合拒绝(m1)**/**不可读输入诊断与脚本照常(m2)**/**同名跨文件重复 id 登记(NOTE-3)**;**v2**:顶层 9 键固定序(`artifacts` 末尾)/`manifest_format:2`/smt 模式义务条目仍 v1 三键/**`artifacts` 哈希独立复算**(测试对工件文本用 `node:crypto` 重算,text 与 JSON 落盘原始字节相同)/cert 模式放开(证书 stdout 零变化 + `cert_sha256`)/`cert{low,high}` 四字段与证书文本逐项一致(proven/unknown/refuted/const-false)/**vacuous:true 锁定**(空区间:has_cert:true/uses_goal:false/vacuous:true)/**多文件下标对齐**(两文件同名 `vc:get:1`,cert 视图与 obligations 逐条对齐不互换)/`--proof-report` 并存时哈希对象是证书尾段而非混合 stdout/`-` 在 cert 模式仍拒绝/v1→v2 兼容锚点(去 artifacts 后恰 v1 八键原序 + 协议**头部**与 §4.5 兼容句 + 严格校验 `manifest_format === 1` 的预期口径)。**诚实边界**:`pass_hash` 的"随源变化"以实例化副本(临时目录)验证,不修改仓库源文件;manifest 不证明脚本已由外部求解器复核——那是消费者动作(§6);`artifacts` 只闭合**单次导出**的 manifest↔工件绑定,跨导出(smt ↔ cert)无互绑 |
| 自产线性证书(§10) | ✅ §117 v117.1–v117.25:取值矩阵(cert 接受;json/alethe/=json 具名拒绝)/文本形状(纯注释面、首尾行)/违反语料退出码零变化 + 诊断走 stderr/双跑逐字节/proven 两方向 refs=2 与归一值逐字/loop `scope:loop` 与 `i$0`/vacuous 两字段独立(uses_goal:false + vacuous:true 的实锤形态)/常量矛盾与不可线性化的**具名无证书**/保留字符号面与 smt-lib 同重写面/`--json` additive `proof_cert` 与文本逐字相同/无旗标零变化(`--json` 顶层键集、义务条目 9 键)/**`--proof-manifest` 与 cert 同用合法(v1.03.1 v2 放开:证书 stdout 零变化 + `cert_sha256` 独立复算 + JSON additive 原始字节 + 双跑逐字节 + refuted 方向 reason 具名)**/`--proof-report` 并存/多文件分节/**两文件同名 fn 同序号 `vc:<fn>:<n>` 不合并(按文件节分家)**/零义务句/smt-lib 输出零变化/run 不消费/**纵深防御原因渲染契约**(`unrenderable-assumption`;该守卫在当前语言面不可达,测的是渲染契约)/**参考检查器**(`tests/cert_check.mjs`:从 SMT 脚本重算归一与恒等式 + uses_goal 机械对应 + 三负例)全绿。**诚实边界**:参考检查器与实现同仓、共享语料;它证明"证书与 SMT 块在归一与恒等式上一致且三负例可被拒",**不**证明编码忠实于源码(§7);它也**不重算 `vacuous`**、**不校验文件节的路径正确性**(文件节只作配对键)——见 §10.4/§10.7 |

## 9. 测试锚点

| 面 | 锚点 |
|---|---|
| SMT-LIB 导出结构/内部判定面 | `tests/run.mjs` §113(S-1 专项:义务 id、逐方向判定注释、括号配平、保留字重写双射) |
| provenance manifest 确定性/出处面 | `tests/run.mjs` §113(v113.20–v113.29:旗标约束、字段固定序、`solver===null`、义务互推与 `unknown` 原值、`pass_hash`/`sources` 独立复算、双跑逐字节、`--json` additive 原始字节同构造、无旗标零变化、项目模式相对化(v2:仅 v1 面跨根相同)、路径重合拒绝、不可读输入、重复 id 登记;v113.30–v113.36 **v2**:工件指纹独立复算(smt/cert 两侧,落盘原始字节比较)、cert 模式义务 `cert` 字段与证书文本逐项一致(含 vacuous:true)、多文件下标对齐、`--proof-report` 并存时哈希对象是工件尾段、v1→v2 兼容与协议头部锚点) |
| 自产线性证书(§10) | `tests/run.mjs` §117(v117.1–v117.25:旗标取值、文本形状、归一值逐字、`uses_goal`/`vacuous` 独立、具名无证书、`--json` additive、无旗标零变化、**cert + `--proof-manifest`(v2:证书指纹绑定、JSON additive 原始字节、双跑逐字节、refuted 方向 reason 具名)**、多文件(含同名 `vc` 按文件节分家)、零义务、纵深防御原因渲染、参考检查器全绿)+ `tests/cert_check.mjs`(阶段 A 结构断言 → 阶段 B `tests/cert_fixtures/<slug>.cert` 七语料逐字节黄金 → 阶段 C 从 SMT 脚本**重算**归一与恒等式 + `uses_goal` 机械对应 + 三负例:篡改系数/引用块外/漏引用必须因对应判据被拒)。**能力边界**:该参考检查器**不重算 `vacuous`**、**不校验文件节的路径正确性**(文件节只作配对键)、不覆盖源码→约束(§7/§10.4/§10.7) |
| 静态证明模糊 | `tests/proof_fuzz.mjs`(边界证明 1/2 + summaries + loops 模式,反例独立求值) |
| fixture 黄金 + Z3 外部消费 | `tests/z3_check.mjs`(R-19):阶段 A 生成 + 结构断言(9 语料矩阵:逐语料断言 `expectVerdicts` / `expectCheckSats` / `expectSections` 分节顺序 / `expectMentions`·`expectAbsent`;单文件语料写 `<slug>.ming`,多文件语料按 `files` 数组序传给 `ming check`(分节断言锁命令行序;素材取字典逆序保证判别性);零义务与不可线性化断言只允许框架命令(`set-logic`/`set-info`/`exit`,允许列表))→ 阶段 B fixture 比对(`tests/proof_fixtures/<slug>.smt2`,缺失/不一致 = 失败,不依赖 z3)→ 阶段 C z3 逐块对照(z3 不可用打印跳过行 exit 0);`--update-fixtures` 为 fixtures 唯一更新通道,`--no-comments` 只看纯命令面;`tests/run.mjs` §116(v116.1)以全量套件把该脚本设为本地门槛(9/9 逐字节) |
| 文档数字 | `tests/docs_check.mjs`(版本三处 / README / 工具数 / 能力矩阵) |

---

## 10. 证书(`--proof-format cert`,自产线性 / 负环 / Farkas 型;v1.03.0 S-3a,ADR-014)

**一句话**:判定阶段的那条负环**本身就是一份系数为 1 的 Farkas 证书**——"证书与判定是同一次计算的两个视图"。本节的判据是**自包含的整数算术**,第三方(不需要求解器、不需要 Ming、不需要网络)以数十行代码即可复核。

### 10.1 用法与输出结构

```bash
ming check f.ming --proof-format cert                 # 文本模式:stdout = 证书文本(诊断走 stderr)
ming check f.ming --proof-format cert --json          # JSON 模式:顶层 additive proof_cert(字符串,内容逐字相同)
ming check f.ming --proof-format cert --proof-report  # 并存:stdout = 摘要行 + 证书文本
ming check f.ming --proof-format cert --proof-manifest m.json   # v1.03.1:manifest v2,artifacts.cert_sha256 绑定证书文本(§4.5)
```

退出码语义零变化(0 / 1 / 2);证书是**纯输出选项**,不改变任何判定、不改变 M3045/W3105 的发射、不改变 `--json` 既有字段(只增 `proof_cert`)。不带旗标时既有输出逐字节不变。**零义务**时输出"头注 + `; 无证明义务`"——空证书不伪装成有结论。

证书文本**全部以 `;` 起行**(纯注释面:不是 SMT-LIB、不是 Alethe)。结构(行序固定):

```
; ===== Ming 线性不可满足证书(cert v1)=====
; spec / 判据 / 归一 / 覆盖边界 / 有效性 / 引用序号    ← 六条头注(逐字固定,见 tests/cert_fixtures/*.cert)
; ===== 文件:<展示路径> =====                        ← 多文件按命令行顺序分节
; ---- vc:<fn>:<n> — 索引 <索引原文>(scope: <body|loop>)----
; dir: low                                           ← 义务节内 low 在前、high 在后
; verdict: proven|refuted|unknown
; uses_goal: true|false|n/a                          ← n/a = 该方向无证书
; vacuous: true|false
; refs: <n>
; ref <i>: #<断言序号> d<归一方向> | norm: {<var>: <coef>, ...} <= <K> | λ=<m>
; identity: Σc = 0(逐变量恒等) | ΣK = <Ksum> (< 0)
; 无证书:<原因>                                      ← 无证书时替代 refs/ref/identity 三行
```

- **断言序号 `#<n>`** = 该方向块内 `(assert ...)` 的 1 起序,与 `--proof-format smt-lib` **同块同序**;取反目标恒为**末条**。**同一文件内**的对照不需要额外映射;**多文件工件**按 `; ===== 文件:<展示路径> =====` 文件节对应(不同模块可以有同名 `vc:<fn>:<n>` —— 文件节是配对键的一部分,见 §2.3)。(目标不可线性化的义务在 SMT 脚本里没有方向块——证书侧两个方向都是 `unknown` 且具名无证书,不参与序号对照。)
- **归一方向 `d<0|1>`** 只在 `(= a b)` 这类拆双向的断言上取 1(反向);其余恒 `d0`。
- **变量符号**与 smt-lib 输出**同一重写面**(保留字追加 `_v` 等,`src/proofsmt.js` 的 `smtRenameAll`),两件工件共享一套符号。
- **`uses_goal` / `vacuous` 行只在 `proven` 方向出现**;`no cert`(proven 但无证书)时为 `uses_goal: n/a` + `vacuous: <bool>` + `; 无证书:<原因>`;`refuted` / `unknown` 方向只含 `dir` / `verdict` / `; 无证书:<原因>` 三行。
- **`refs` 排序** = **假设采集序**(按 `(断言序号, 归一方向)` 升序)——环的遍历序只是内部中间量,不得决定文本顺序(否则同一判定换一个起点就产出不同字节)。

### 10.2 判据(**冻结**;第三方实现只需这一节)

设某方向的断言集为 `A = [a_1 … a_m]`(块内序,`a_m` 是取反目标),证书给出引用列表 `(i_1, d_1) … (i_k, d_k)` 与系数 `λ_1 … λ_k ∈ ℕ`。复核:

1. 对每条引用,取 `A[i]` 的谓词,按 §10.3 **归一**为 `Σ c x <= K`,按 `d` 选行(拆双向时 `d0`/`d1`);
2. **逐变量恒等**:`Σ_t λ_t c_t = 0`(每个变量上的系数和恰为 0);
3. **负常数和**:`Σ_t λ_t K_t < 0`。

三条同时成立 ⇒ `A` 在**整数域不可满足** ⇒ 该方向目标在假设集下成立。**健全性方向必须说准**:证书只走"实数不可行 ⇒ 实数不可行(更弱的系统也不可行)⇒ 整数不可行";`ℤⁿ ⊆ ℝⁿ` 使证书对整数域**健全**(绝不误证);代价只落在**完全性**(整数不可行但实数可行的系统没有 Farkas 证书 —— 当前差分片段不出现,见 §10.5)。

本实现产出的 `λ` **恒为 1**:负环是**简单环**(每个节点入度=出度=1),同一断言在一个**负环**中至多引用一次。`(= a b)` 拆出的两条边互为反向,且常数项恰互为相反数(`K_0 = −d.c`、`K_1 = d.c`,和恒为 0)——它们构成一个**权 0 的二环**,因此**不可能同时出现在一个负环里**(λ=1 的依据;注意:它们当然可以同处一个环,只是那个环不可能为负)。判据**允许** `λ > 1`(多重引用),格式已显式携带 `λ`;当前不产出该形态——这是覆盖面的**事实陈述**,不是判据的限制。

**复核者的最低纪律**:不要信任 `identity:` 行(它是写给读者看的自述值),必须自己从 `A` 重算;`A` 的来源应是 SMT 脚本(本仓库的参考检查器即如此,`tests/cert_check.mjs` 阶段 C)。

### 10.3 归一规则(**冻结**;整数语义)

| 形态 | 归一为 `Σ c x <= K` |
|---|---|
| `(<= a b)` | `a − b <= 0` |
| `(< a b)` | `a − b <= −1` —— **依赖整数域,是本判据的一部分**;按实数读会得到错误的证书 |
| `(>= a b)` | `b − a <= 0`(取反对称) |
| `(> a b)` | `b − a <= −1`(取反对称) |
| `(= a b)` | 双向两条:`a − b <= 0`(d0)与 `b − a <= 0`(d1);引用须具名方向 |
| `(assert (not P))` | 先取 `P` 的对偶比较符(`not (>= …)` = `(< …)`、`not (< …)` = `(>= …)` 等),再按上表归一 |
| 常量项 | 折叠进 `K`(`Σ c x + d <= c₀` ⇒ `Σ c x <= c₀ − d`) |

`!=` 不可编码为单条线性约束(它是析取),不作为引用出现。归一后的系数只允许 `±1` 且变量 ≤ 2(与 `src/prover.js` 的可编码性同一口径)——不可编码的约束**不进图**,因此不会出现在证书里(只会漏证,绝不误证)。

### 10.4 `uses_goal` 与 `vacuous`:**两个互相独立的字段**

- **`uses_goal`**(纯证书属性):本证书是否引用了**取反目标**那条断言(`#m`,块内末条)。`true` = 证书用到了"目标不成立"这一行。
- **`vacuous`**(自动判定,非证书属性):该义务的**有效假设集 `eff`**(`requires` 线性叶 ⊕ 循环区间约束,**不含**取反目标)自身是否不可满足。判定方法 = 对 `eff` 再做一次差分求解,不可满足 ⇒ `vacuous: true`。只有 `scope: loop` 需要这次求解(直线体的 `eff` 已由采集门保证可满足 → 恒 `false`);成本 = 每义务一次差分求解(变量 ≤ 12,可忽略)。

**为什么必须两个字段**(ADR-014 §3.4 实测形态):

- `uses_goal: false` **可以证明**真空:证书不引用目标,而引用的假设仍然矛盾 ⇒ 假设集自身矛盾 ⇒ 该路径上不变式不承担义务。
- `uses_goal: true` **不能证明非真空**:负环提取沿前驱链任选一个环,即使 `eff` 自身矛盾,选中的环也可能恰好包含取反目标。
- `vacuous: true` 的两种来源:(a) `requires` 与循环区间互相矛盾;(b) **空区间**(`for k in 0..0` 的区间约束自身矛盾)——(b) 不需要 `requires` 有任何矛盾即可出现。
- **语义**:真空 `proven` 不是缺陷(该路径上不变式确实不承担义务),但**不得汇报成"边界已证"**;`vacuous: true` 是给读者的诚实标注,不是新语义、不改变任何判定。
- **参考检查器的能力边界**:`tests/cert_check.mjs` **不重算 `vacuous`**(它没有独立来源——`vacuous` 只能由 checker 对 `eff` 的第二次差分求解给出,参考检查器只核字段存在);`uses_goal` 则**有**机械核验(引用了取反目标 ⟺ 某条引用指向块内末条断言)。

### 10.5 覆盖边界(**不承诺**)与"无证书"的具名路径

证书覆盖"**已采集**义务中判定来源为**单一负环**的 `proven` 方向"。以下 `proven` 形态**当前不产证书**,证书文本**具名标注**(`; 无证书:<原因>`),不伪装、不静默:

| 无证书原因(逐字) | 形态 | 说明 |
|---|---|---|
| `常量矛盾(constFalse;LHS 为空的单条矛盾断言,v1 不渲染该形态)` | `constFalse` | 常量索引(`buf[0]`)的取反目标可归约为 LHS 为空的矛盾行;出处(哪条断言)已随求解记录,但 v1 不渲染 |
| `目标为 == 双向拆分证明(两向各自成立,无单一负环)` | `proveImplication` 的 `==` 分支 | 双向各自成立,没有单一环可引用 |
| `判定来源无单一负环(防御路径;cycle 为空)` | 防御性中断 | 理论不可达;如出现即具名 |
| `目标取反为合取(!=;无单一负环)` | `!=` 目标 | 索引义务面不产生;为完整性登记 |
| `该方向的假设集含不可渲染为 SMT 断言的形态(!= 等),断言序号无法与 smt-lib 块对齐(v1 不产证书)` | 断言序号对齐守卫 | 当前 `eff` 恒为五比较符(requires 叶子 ⊕ 区间约束),守卫恒不触发;登记为纵深防御(错序证书比没有更糟) |
| `内部未判定(unknown;目标未编码或超出差分片段)` | `unknown` | 目标不可线性化 / 超出可编码片段 |
| `证书数据缺失(内部一致性缺口——不应出现,请报告)` | 防御 | 若出现即内部缺口 |

**纪律**:①证明面扩面(更多控制流/非线性/整除性)时,`proven` 集合可能超出"实数不可行核",覆盖率会下降——这是**登记在案的非承诺项**,不得事后解释成缺陷;②三条无单一负环路径在扩面时**必须先补出处记录**(ADR-014 §3.3),不得直接宣称覆盖;③"义务未采集 ≠ 已证明"(§7 口径逐字沿用):证书只覆盖"已采集"的那部分。

### 10.6 确定性

同一输入(同一文件内容 + 同一命令行参数序列,顺序敏感)恒产出逐字节相同的证书:无时间戳、无随机序、无工具链版本号;引用按假设采集序;变量按码位序。**文件节路径按命令行展示路径原样回显**(§3.3 口径:不绝对化、不规范化、不解析——用户传绝对路径则文件节含绝对路径;**项目模式例外**同 §3.3:无命令行路径,文件节沿用入口的解析路径)。**逐字节确定性由 `tests/cert_fixtures/` 黄金锁定**(七语料:proven / loop / vacuous / const / eqsplit / chain / multifile),`node tests/cert_check.mjs` 在**独立复核之前**逐字节比对;唯一更新通道 = `node tests/cert_check.mjs --update-fixtures`(**更新即审查信号**:git diff 逐字节可审)。

### 10.7 有效性与受信基座(不得夸大)

证书只证**数学那一步**:"该义务按本协议编码后的约束集不可满足"。以下**不经证书检验**,属受信基座(ADR-014 §5.5):

1. **AST → 线性形式**(`checker.linOfBoundExpr` 与 requires 归约,含 `||` / 非线性叶子的**丢弃**——丢弃只削弱假设集,方向上安全,但"哪些被丢"不经证书);
2. **线性形式 → 文本**(`src/proofsmt.js` / `src/proofcert.js` 的渲染与符号重写);
3. **约束 → 引用**(证书的 `#<n>` 是否真是该块的断言 —— 由"引用即同一序号 + 归一值逐块重算"的仓库内一致性测试(`tests/cert_check.mjs` 阶段 C)钉住,不是数学证明);
4. **源码 → 义务**(索引点采集门槛、循环区间建立 —— §7 的"未采集 ≠ 已证明");
5. **运行时安全**:`proven` 与证书都**不消除** M4003 边界 panic(§7 原文);证书**不是**"程序正确性证明"。

`--proof-manifest`(§4.5)与证书**互补而非替代**:证书证数学,provenance 证"这份数学来自这份源码与这个工具链"。**v1.03.1 起证书产物有 provenance 旁车**:`--proof-format cert --proof-manifest <path>` 合法,manifest v2 的 `artifacts.cert_sha256` 绑定该次导出的**证书文本字节**,`obligations[].cert` 携带逐方向 `has_cert`/`uses_goal`/`vacuous`/`reason`(与证书文本同源)。**边界**:旁车绑定的是"manifest ↔ 该次工件",它**不**把证书的数学结论变成"已由外部复核"——那仍是消费者动作(§6)。

**另两条必须携带的边界**:

6. **单次导出的工件指纹已绑定;跨导出(smt-lib ↔ cert)仍无互绑**:`artifacts`(v2)使消费者可校验 `manifest.artifacts.cert_sha256 == "sha256:" + sha256(证书文件)`(或 smt 侧的 `smt_lib_sha256`),**闭合"manifest 描述的是另一份工件"的窗口**。但 `ming check --proof-format cert` 与 `--proof-format smt-lib` 仍是**两次独立导出**:两份工件之间**没有**互指纹(证书不记录脚本哈希,脚本不记录证书哈希),两份 manifest 之间也不互相引用。消费者要交叉复核,唯一可靠的对应是 **(`; ===== 文件:<展示路径> =====` 文件节, `vc:<fn>:<n>`, `dir`, `#<n>`)四元组**,且若两次导出之间源码/工具链发生变化,对应关系可能失真——**必须对同一份输入、同一工具版本重新生成两件工件再对照**(这是跨导出的 TOCTOU 窗口,v2 如实不消除,不假装已闭合)。
7. **参考检查器使用同一份 SMT 脚本作参照**:它校验的是"证书的引用与恒等式在**该脚本**的断言面上成立",不是"该脚本忠实于源码";文件节的**路径正确性不核**(只作配对键),`vacuous` 不重算(§10.4)。

---

## 11. 可复现外部验证入口(2026-12-19)

`plan.md` §30.2 交付独立零依赖脚本 `scripts/verify-proof.mjs`(cwd 由脚本位置推导为仓库根,只读 fixtures/既有校验脚本,不改仓库工件),把 §6/§10 的外部复核动作收敛为一条命令:

```bash
node scripts/verify-proof.mjs [--json] [--no-python] [--no-z3] [--help]
```

- **cert — 独立证书参考检查**(必需):运行 `node tests/cert_check.mjs`(§9/§10:7 语料黄金 + 从 SMT 脚本重算归一/恒等式 + `uses_goal` 机械对应 + 三负例);exit 0 → `passed`,否则 `failed`;`summary` 取末尾 `cert-check:` 摘要行(本机实测:`cert-check: 7 语料,28 引用复核,12 恒等式,4 具名无证书,三负例 3/3 判失败——pass`)。
- **z3 — SMT-LIB 面**(fixture 黄金必须,Z3 可选):运行 `node tests/z3_check.mjs`;输出含 `z3 不可用,跳过` → `skipped`(不失败;`solver:"unavailable"`);不含且 exit 0 → `passed`;exit≠0 → `failed`。`--no-z3` 跳过整项并记 `skipped` + note `--no-z3`。
- **python — 第二语言独立验证器**:探测 `python`/`python3`(无则 `skipped`);存在时 7 个 `tests/cert_fixtures/*.cert` 各自仅自洽模式 `verify_cert.py <cert>` 必须 exit 0,仓内仅有的两对同源配对 `proven`/`loop`(`tests/cert_fixtures/<slug>.cert` + `tests/proof_fixtures/<slug>.smt2`)做 `--smt` 对照模式必须 exit 0。**不**把 `multifile.cert` 与 `multifile.smt2` 配对(语料不同源,见 `examples/consumers/README.md` 配对陷阱)。`--no-python` 跳过整项。
- **输出**:文本模式每项一行摘要 + 末行 `verify-proof: 全部通过|失败 (cert=…, z3=…, python=…)`;`--json` 输出确定性 JSON(schema `ming-proof-verify/1`,`ok`,`checks.{cert,z3,python}` 的 `status`/`summary`,可选 `solver`/`note`/`self_checked`/`paired`,`notes[]`;无时间戳/临时路径)。
- **退出码**:0 = 全部通过(非 skipped 项均为 `passed`);1 = 任一必需检查 `failed` 或未知参数(具名 stderr + 用法);`--help` 打印用法/边界并 exit 0。**跳过不是通过**:`skipped` 在输出中如实显示,不算失败也不冒充已由求解器/第二语言复核。
- **边界**(与 §10.7 一致):证书只证「按本协议编码后的整数约束集在整数域不可满足」,不证编码忠实于源码(AST→线性形式、渲染、引用、源码→义务均属受信基座),也不证运行时安全(`proven` 不消除 M4003)或一般功能正确性。`ming check --contract-coverage` 是源码 `requires`/`ensures` 的**声明覆盖率指标**,不是证明、不是契约充分性/正确性判定,见 [`docs/contract-coverage.md`](contract-coverage.md)。

---

## 12. 循环 invariant 注解不在冻结协议内（ADR-037 M0 已裁决，未实现）

**本节不是新能力声明，也不改变 §1–§11 的冻结面。** 当前协议只有 §1 的 QF_LIA Vec 索引边界义务；`while`/`loop` 仍静默放弃（§7），语言里的 `invariant` 仍只是 struct 字段的运行时契约（M3040/M4015/M3043），**不是**循环不变式注解。ADR-037 **M0 维护者裁决已于 2026-12-28 落盘**（[`docs/adr-037-loop-invariants.md`](adr-037-loop-invariants.md) §6）：**方向批准、语法暂缓（sidecar-first）、计划独立协议 `ming-loop-invariant-protocol/1`、外部求解器结果仅 `external-unverified` 参考；零代码/零协议改动、实现未开始**。任何未来实现都必须走新协议/新版本，不得静默扩展本协议的 `(set-logic QF_LIA)`、§3.1 结构不变式、§5 冻结承诺、`solver_status` 值域或 §10 证书判据；§1–§11 冻结面逐字节不变；旧消费者兼容路径与外部结果信任边界见 ADR-037 §4/§6。

---

*本文档是 S-1/S-2/S-3a 切片的交付物之一;实现面变更必须同步修订本文档(AGENTS §6 纪律:文档 ≠ 已交付,任何声明必须可被 tests/run.mjs 证明)。*
