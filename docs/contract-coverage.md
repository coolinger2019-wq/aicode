# 契约覆盖率指标(`ming check --contract-coverage`)

> 协议版本:`ming-contract-coverage/1`(schema 常量 `CONTRACT_COVERAGE_SCHEMA`)。
> 实现:`src/contractcoverage.js`(纯函数、零依赖;`moduleIdOf` 复用 `src/verdict.js`)。
> 测试:`tests/run.mjs` §151。本文件是 schema 与口径的规范;实现变更须同步本文件。

## 1. 是什么、不是什么

`--contract-coverage` 是 `ming check` 的一个**纯观测旗标**:统计本次 check 实际解析出的
模块 AST 中,**有函数体的 `FnDecl`** 是否声明了 `requires` / `ensures`,给出函数数、
各类契约数与"任一契约"百分比,并逐函数列出真值。

它**不运行程序、不新增解析/检查、不新增诊断码、不改变 check 的退出码、诊断或证明结果**。
不带该旗标时 `--json` 输出与文本输出逐字节不变。

诚实边界(`not_claimed`,恒随 JSON 输出):

- 覆盖率**只统计**源码中 `requires`/`ensures` 的声明;有声明不等于契约充分、正确、
  被证明,也不等于运行时正确。
- 未计入 `extern fn`、`host fn`、trait 中的无体方法签名(它们不是有函数体的 `FnDecl`);
  也未计入未加载/未解析/未完整检查的模块。
- 覆盖率不是证明义务,不影响 `--proof-report`/`--verdict`/`--proof-format` 的结论;
  静态边界证明仍只覆盖已采集的 QF_LIA Vec 索引义务。
- `complete:false` 时统计仅基于当前已加载的 AST,可能遗漏;`functions:[]` 不代表源码中
  没有函数或契约。

## 2. CLI 行为

```text
ming check [file.ming|目录...] --contract-coverage [--json] [--proof-report]
           [--deny-warnings] [--warn-unproven-index] [--stub <目录|文件>]
           [--strict-wasm] [--no-cache]
```

- 仅 `check` 接受;其他命令或无命令携带该旗标 → 具名 stderr、exit 1、stdout 空
  (`--contract-coverage 只用于 ming check(...)`)。
- 可与 `--json`、`--proof-report`、`--deny-warnings`、`--warn-unproven-index`、
  `--stub`、`--strict-wasm`、`--no-cache` 同用。
- **互斥**(具名 stderr `... 与 ... 互斥`、exit 1、stdout 空、不写文件;先于
  `--proof-format` 取值校验):
  `--verdict`、`--verdict-out`、`--proof-format`、`--proof-manifest`、`--watch`。
  含 `--json` 时同样是 stderr 错误、stdout 为空(不输出 `{ok:false,error}`)。
- 退出码语义不变:0 通过 / 1 诊断 error 或 `--deny-warnings` 失败 / 2 `--strict-wasm`
  回落。带旗标时这些语义与不带旗标完全一致;仅额外输出覆盖率。
- 含该旗标的调用**自动绕过** check 增量缓存(不在 `CHECK_CACHE_ALLOWED_FLAGS` 中):
  不读缓存、不写缓存、不创建 `.ming-cache/check`、`MING_CHECK_CACHE_LOG=1` 也不打
  `[check-cache] hit|miss`;普通 check 的缓存行为零变化。

## 3. JSON 协议

带 `--contract-coverage --json` 时,普通 check JSON 对象**追加**一个顶层字段
`contract_coverage`(顺序在既有字段之后);其余字段(ok/diagnostics/proofs/... )不变。
不带旗标时该键不存在。

> 例外（与 check 既有前置错误一致）：**全部输入展开后 0 文件**（空目录/无输入）走 check 既有前置错误分支，`--json` 输出 `{ok:false,error,...}` 且**不追加** `contract_coverage`（也没有 `files`/`summary` 等目录字段）；退出码 1 不变。入口缺失/语法错/M3022 等能进入检查流程的错误仍按上文输出 `contract_coverage{complete:false,...}`。

```json
{
  "schema": "ming-contract-coverage/1",
  "summary": {
    "functions": 6,
    "with_requires": 3,
    "with_ensures": 2,
    "with_both": 1,
    "with_any": 4,
    "without_any": 2,
    "percent_with_any": 66.7
  },
  "functions": [
    {
      "module": "demo.ming",
      "file": "demo.ming",
      "fn": "m",
      "kind": "method",
      "line": 5,
      "column": 5,
      "requires": false,
      "ensures": true,
      "has_contract": true
    }
  ],
  "complete": true,
  "note": null,
  "not_claimed": [
    "覆盖率只统计源码中 requires/ensures 的声明;不代表契约充分、正确、被证明或运行时正确",
    "未计入 extern fn / host fn / trait 无体签名(它们不是有函数体的 FnDecl)",
    "未计入未加载/未解析/未完整检查的模块;complete=false 时统计基于当前已加载 AST,可能遗漏",
    "不影响 check 退出码、诊断与证明结果;覆盖率不是证明义务,也不是程序正确性结论"
  ]
}
```

### 3.1 顶层字段(键序固定)

| 字段 | 类型 | 说明 |
|------|------|------|
| `schema` | string | 恒为 `"ming-contract-coverage/1"` |
| `summary` | object | 汇总计数,见 §3.2 |
| `functions` | array | 每个有函数体的 `FnDecl` 一条,见 §3.3;可为 `[]` |
| `complete` | boolean | 本次 check 是否完整覆盖了输入/加载的模块;见 §5 |
| `note` | string \| null | `complete:true` 时为 `null`;不完整时为原因及"可能遗漏"说明 |
| `not_claimed` | string[] | 恒有的诚实边界(§1),静态常量数组的副本 |

### 3.2 `summary`

| 字段 | 类型 | 口径 |
|------|------|------|
| `functions` | number | `functions.length`(有函数体的 `FnDecl` 总数) |
| `with_requires` | number | `requires != null` 的函数数 |
| `with_ensures` | number | `ensures != null` 的函数数 |
| `with_both` | number | 两者皆有的函数数 |
| `with_any` | number | 至少有一个(`requires \|\| ensures`)的函数数 |
| `without_any` | number | 两者皆无的函数数(`with_any + without_any === functions`) |
| `percent_with_any` | number \| null | `functions === 0` 时为 `null`;否则 `with_any / functions * 100`,四舍五入到 1 位小数(如 66.7;整数百分比输出为数字 100) |

`requires`/`ensures` 的判定只看 AST 节点上是否存在对应声明(可重复声明时 parser 保留
最后一个;非 null 即算"有")。不判断契约是否可满足、是否 vacuous、是否被证明。

### 3.3 `functions[]`

键序固定:`module, file, fn, kind, line, column, requires, ensures, has_contract`。

| 字段 | 类型 | 说明 |
|------|------|------|
| `module` | string \| null | 模块标识:复用 `src/verdict.js` 的 `moduleIdOf`,优先用模块 `absPath` 相对 `cwd` 的归一化路径(POSIX `/`);同盘 cwd 外为 `../…` 相对标识,跨盘时 `path.relative` 返回的绝对路径保留并归一化分隔符;用于区分跨目录同名模块(如 `dm/x/lib.ming` vs `dm/y/lib.ming`) |
| `file` | string \| null | 展示路径:非目录模式取 `node.span.file ?? m.file`;目录模式取模块绝对路径(与 verdict/诊断的目录模式口径一致) |
| `fn` | string | 函数名 |
| `kind` | string | `"top"` \| `"method"` \| `"local"`,见 §4 |
| `line` | number \| null | 声明 `span.line`(1 基);缺失为 `null` |
| `column` | number \| null | 声明 `span.col`(1 基);缺失为 `null` |
| `requires` | boolean | 节点 `requires != null` |
| `ensures` | boolean | 节点 `ensures != null` |
| `has_contract` | boolean | `requires \|\| ensures` |

排序稳定:按 `module, line, column, fn`(字符串按码元序,数字按数值;稳定排序)。

### 3.4 模块去重

输入是本次 check 收集的 `checker.modules`(成功与抛 `MingError` 的 checker 都收集)。
按模块 `absPath` 去重(缺 `absPath` 时用 `file` 作键);多入口共同加载同一模块、或目录
模式重复加载时只统计一次。无 `program` 的条目跳过。

## 4. 统计对象与 `kind`

只统计 **`node.nt === 'FnDecl'` 且 `node.body` 为真值** 的节点。遍历用迭代栈 + WeakSet
防共享节点/环,跳过 `span`/`nameSpan` 元数据键。

- `kind = "method"`:祖先链上存在 `ImplDecl`(impl 块内的方法;parser 对 impl 方法同时
  设 `local:true`,但 method 判定优先)。
- `kind = "local"`:非 impl 内、`node.local === true` 的函数体内块级 `fn`(本地函数)。
- `kind = "top"`:其余(模块顶层 `fn`)。

不计入:

- `extern fn`(`ExternFnDecl`)与 `host fn`(`HostFnDecl`)——不是 `FnDecl`;
- trait 内无函数体的方法签名(parser 在 trait 中只产出签名,不产出 `FnDecl`;即便出现
  `body` 为 null 的 `FnDecl` 也跳过);
- 未加载/未解析/未完整检查的模块中的函数(见 §5)。

注意:本地函数在静态证明面可能不参与其它分析,但本指标如实统计其源码 `requires`/
`ensures` 声明。

## 5. 完整性与 `complete` / `note`

沿用同一次 check 的完整性条件(与 `--verdict` 的 `assumptions.scan` 共用):

1. 诊断含词法/语法错误 `/^M[12]\d{3}$/` → 原因 `存在词法/语法错误(M1xxx/M2xxx)`;
2. 诊断含模块加载失败 `M3022`/`M3025` → 原因 `存在模块加载失败诊断(M3022/M3025)`;
3. 部分入口未完成检查(`checked.length !== checkFiles.length`)或输入读取告警
   (`expanded.issues.length > 0`) → 原因 `部分入口未完成检查(已完成 x/y)` 或
   `部分输入读取告警(共 n 条)`;
4. 没有获得任何可扫描的已解析模块 → `complete:false`。

任一条件成立 → `complete:false`,并在 `note` 写明原因与"可能遗漏未加载/未检查模块的
函数与契约";**仍统计当前已加载 AST 中的函数**(可能部分成功)。例如入口文件语法错误时,
错误前已解析出的 `FnDecl` 仍会列出。

`note` 生成口径:

- 有已加载模块:`有模块/入口未加载或未完整解析(原因:...);contract_coverage 仅基于当前已加载 AST 统计,可能遗漏未加载/未检查模块的函数与契约`
- 无已加载模块:`未获得可扫描的已解析模块(原因:...);contract_coverage 按当前已加载 AST 统计(函数列表可能为空),可能遗漏未加载/未检查模块的函数与契约`

调用方也可直接向纯函数传 `complete`/`note`;`collectContractCoverage` 会自动把
`parseErrors`/`loadErrors`/`incomplete` 归并为上述 `complete:false + note`。

## 6. 文本模式格式

不带 `--json` 时,在既有诊断(stderr)与 `--proof-report` 证明报告之后、目录模式逐文件
汇总之前,向 **stdout** 追加确定性块(`contract-coverage: ...` 及其后的每函数一行):

```text
contract-coverage: 函数 N, 有 requires a, 有 ensures b, 任一契约 d (xx.x%), 无契约 e
  [kind] module:line fn name: requires=yes/no ensures=yes/no
```

- `percent_with_any` 为 `null`(无函数)时显示 `n/a`(不带 `%`),如
  `contract-coverage: 函数 0, 有 requires 0, 有 ensures 0, 任一契约 0 (n/a), 无契约 0`。
- 每函数一行,顺序与 JSON 的 `functions` 排序一致;`line` 为 null 时显示 `?`。
- 空函数列表时只输出摘要行,无函数行。
- `--proof-format`/`--proof-manifest` 与 `--contract-coverage` 互斥,不会与 SMT/证书
  脚本或回执文本交错;目录模式的逐文件汇总与总计仍在该块之后输出。
- 诊断 error/警告与退出码不因覆盖率而改变(诊断仍在 stderr,覆盖率块仍在 stdout)。

## 7. 真实示例

示例夹具 `demo.ming`(在临时目录内以该目录为 cwd 实跑):

```ming
trait T { fn m(self) -> i64; }

struct S { x: i64 }

impl T for S {
    fn m(self) -> i64 ensures result >= 0 { self.x }
}

fn both(a: i64) -> i64 requires a >= 0 ensures result >= 0 { a }
fn reqonly(a: i64) -> i64 requires a >= 0 { a }
fn none() -> i64 { 1 }
fn withlocal(a: i64) -> i64 {
    fn f(b: i64) -> i64 requires b >= 0 { b }
    f(a)
}
extern "libx" fn ext(x: i64) -> i64;
host fn hostp(x: i64) -> i64;
```

`ming check demo.ming --contract-coverage`(退出码 0,stderr 空):

```text
contract-coverage: 函数 6, 有 requires 3, 有 ensures 2, 任一契约 4 (66.7%), 无契约 2
  [method] demo.ming:5 fn m: requires=no ensures=yes
  [top] demo.ming:8 fn both: requires=yes ensures=yes
  [top] demo.ming:9 fn reqonly: requires=yes ensures=no
  [top] demo.ming:10 fn none: requires=no ensures=no
  [top] demo.ming:11 fn withlocal: requires=no ensures=no
  [local] demo.ming:12 fn f: requires=yes ensures=no
```

`ming check demo.ming --contract-coverage --json`(实跑输出;`diagnostics` 为空):

```json
{
  "ok": true,
  "diagnostics": [],
  "contract_coverage": {
    "schema": "ming-contract-coverage/1",
    "summary": {
      "functions": 6,
      "with_requires": 3,
      "with_ensures": 2,
      "with_both": 1,
      "with_any": 4,
      "without_any": 2,
      "percent_with_any": 66.7
    },
    "functions": [
      {
        "module": "demo.ming",
        "file": "demo.ming",
        "fn": "m",
        "kind": "method",
        "line": 5,
        "column": 5,
        "requires": false,
        "ensures": true,
        "has_contract": true
      },
      {
        "module": "demo.ming",
        "file": "demo.ming",
        "fn": "both",
        "kind": "top",
        "line": 8,
        "column": 1,
        "requires": true,
        "ensures": true,
        "has_contract": true
      },
      {
        "module": "demo.ming",
        "file": "demo.ming",
        "fn": "reqonly",
        "kind": "top",
        "line": 9,
        "column": 1,
        "requires": true,
        "ensures": false,
        "has_contract": true
      },
      {
        "module": "demo.ming",
        "file": "demo.ming",
        "fn": "none",
        "kind": "top",
        "line": 10,
        "column": 1,
        "requires": false,
        "ensures": false,
        "has_contract": false
      },
      {
        "module": "demo.ming",
        "file": "demo.ming",
        "fn": "withlocal",
        "kind": "top",
        "line": 11,
        "column": 1,
        "requires": false,
        "ensures": false,
        "has_contract": false
      },
      {
        "module": "demo.ming",
        "file": "demo.ming",
        "fn": "f",
        "kind": "local",
        "line": 12,
        "column": 5,
        "requires": true,
        "ensures": false,
        "has_contract": true
      }
    ],
    "complete": true,
    "note": null,
    "not_claimed": [
      "覆盖率只统计源码中 requires/ensures 的声明;不代表契约充分、正确、被证明或运行时正确",
      "未计入 extern fn / host fn / trait 无体签名(它们不是有函数体的 FnDecl)",
      "未计入未加载/未解析/未完整检查的模块;complete=false 时统计基于当前已加载 AST,可能遗漏",
      "不影响 check 退出码、诊断与证明结果;覆盖率不是证明义务,也不是程序正确性结论"
    ]
  }
}
```

零函数示例(仅 `struct` + `extern fn` 的 `empty.ming`):

```text
$ ming check empty.ming --contract-coverage
contract-coverage: 函数 0, 有 requires 0, 有 ensures 0, 任一契约 0 (n/a), 无契约 0
```

不完整示例(语法错误 `M2002`,退出码 1;已解析出的 `good` 仍列出):

```json
"complete": false,
"note": "有模块/入口未加载或未完整解析(原因:存在词法/语法错误(M1xxx/M2xxx));contract_coverage 仅基于当前已加载 AST 统计,可能遗漏未加载/未检查模块的函数与契约"
```

## 8. 与其它协议/特性的关系

- `--verdict` / `--verdict-out`:裁决工件自带 `obligations`/`assumptions`,与覆盖率互斥
  (避免两个 JSON 工件混在一个 stdout/文件)。
- `--proof-report`:可与 `--contract-coverage` 同用;`--json` 时 `proofs` 与
  `contract_coverage` 两字段共存;文本模式覆盖率块在证明报告之后。
- `--proof-format`/`--proof-manifest`:互斥(它们是导出工件/SMT/证书模式)。
- `--stub`/`--strict-wasm`/`--deny-warnings`/`--warn-unproven-index`/`--no-cache`:
  允许同用;诊断/退出码/证明结论仍按各自既有语义。
- 增量缓存:见 §2;普通 check(仅 `--json/--deny-warnings/--warn-unproven-index/no-cache`)
  的缓存键与行为不变。
- 外部证明检查入口 `scripts/verify-proof.mjs` 与本指标无直接耦合;二者分别位于
  `docs/proof-protocol.md`(外部验证)与本文件(源码契约声明覆盖率)。

## 9. 验收

- `tests/run.mjs` §151(组 3,24 条断言)覆盖:模块协议/纯函数收集、三类 kind、
  summary/逐函数真值、零函数 percent null/文本 n/a、无旗标 JSON/文本逐字不变、
  语法错误与 M3022 不完整、诊断 error/deny-warnings 语义不变、目录/多入口/共享模块、
  `--proof-report` 共存与文本顺序、互斥与非 check 具名 exit 1、`--help`、缓存绕过与
  普通缓存零变化、确定性与无临时路径泄漏。
- `node tests/run.mjs --groups` 应显示 4 组 / 152 节。
