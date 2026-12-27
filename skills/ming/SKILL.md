---
name: ming
description: 在编写、修改、调试或审查 Ming（明）语言（.ming）程序，或使用 ming CLI 的 check/run/test/fmt/api/explain/effects/proof-report/verdict 等命令时使用。Use when writing, editing, debugging, or reviewing Ming (.ming) code, or when using the ming CLI to check, run, test, format, query std APIs, inspect effects, contracts or proofs, or emit a check verdict.
---

# Ming（明）工作法

> Ming 的程序含义必须和它写出来的一模一样：无隐式转换、无 null、无真值化、无静默溢出、无隐藏控制流。
> 本 skill 是**工作流 SOP**（先读什么、怎么写/查/测、门禁与口径）；语法规格查 [`docs/quickref.md`](../../docs/quickref.md)，权威细节查 [`GUIDE.md`](../../GUIDE.md)。

## 1. 何时用 / 何时不用

**用**：

- 编写、修改、调试或审查 `*.ming` 程序。
- 运行 Ming CLI：`check` / `run` / `test` / `fmt` / `api` / `explain` / `effects` / `proof-report` / `verdict` / `doctor` / `doc` / `build` / `cc` / `tools`。
- 处理 Ming 诊断码（M1xxx–M4xxx / W3xxx）、效果签名、契约、`Untrusted` 污点、静态边界证明、check 裁决工件。
- 在 Ming 仓库内改动编译器、运行时、标准库、工具或测试（另须遵守 [`AGENTS.md`](../../AGENTS.md)）。

**不用**：

- 与 Ming 无关的其他语言任务。
- 只问设计哲学 / 路线图：直接读 [`README.md`](../../README.md)、[`docs/design.md`](../../docs/design.md)。
- 需要"用别的语言惯用法写 Ming"的请求：Ming 有意不提供这些，按 quickref 写。

## 2. 先读什么（按需，不必一次全读）

| 顺序 | 文档 | 用途 |
|------|------|------|
| 1 | [`docs/quickref.md`](../../docs/quickref.md) | ≤400 行完整语言速查；写任何 Ming 代码前先查它 |
| 2 | 本 skill | 工作流、命令、口径、陷阱 |
| 3 | [`GUIDE.md`](../../GUIDE.md) | 权威使用指南与修订记录（细节以它为准） |
| 4 | [`docs/diagnostics.md`](../../docs/diagnostics.md) | 诊断码表；**不要凭码号猜含义** |
| 5 | [`AGENTS.md`](../../AGENTS.md) | 仓库协作硬规则、测试门禁、已知陷阱（改动仓库时必须） |
| 6 | [`docs/proof-protocol.md`](../../docs/proof-protocol.md) | 证明义务、SMT-LIB / cert / manifest 协议 |
| 7 | [`docs/threat-model.md`](../../docs/threat-model.md) | 信任边界、可信基与**不承诺面**（v1.27.0+） |
| 8 | [`docs/verdict.md`](../../docs/verdict.md) | `check --verdict` 裁决协议（v1.27.0+） |

## 3. 环境与版本

```bash
node bin/ming.js version        # 在 Ming 仓库根执行；已安装 ming 时用 ming version
```

- 需要 Node.js ≥ 18，零第三方依赖。Windows 也可用 `bin\ming.cmd`。
- 下文命令统一写 `node bin/ming.js ...`（在仓库根）；若 `ming` 已安装到 PATH，把前缀替换为 `ming`。
- 本 skill 的命令与输出按 Ming **v1.27.0**（2026-12-19 发布）核对；`--verdict` 自 **v1.27.0** 起可用。
- **先确认版本**：不同命令对不认识的旗标可能静默忽略（例如 v1.26.0 的 `check --verdict` 会被当成普通 check：exit 0、按普通 check 输出文本，加 `--json` 才是 JSON——不是裁决 JSON）。版本低于 1.27.0 时不要依赖 `--verdict`。

## 4. 60 秒示例

```bash
node bin/ming.js run examples/hello.ming
# 你好, 世界!
# 1..11 的和是 55
node bin/ming.js check examples/hello.ming --json
# {
#   "ok": true,
#   "diagnostics": []
# }
node bin/ming.js test examples/hello.ming       # 0 通过,0 失败（该文件没有 test 块）
node bin/ming.js fmt examples/hello.ming --check
# examples/hello.ming: 已是规范格式
```

写一个小文件 `small.ming`（下面是已规范化的形态）：

```ming
/// 两数之和(纯函数)
fn add(a: i64, b: i64) -> i64 {
    a + b
}

fn main() with io {
    let total = add(2, 3);
    print("total = \{total}");
}

test add_works {
    assert_eq(add(1, 2), 3);
    assert_eq(add(-1, 1), 0);
}
```

```bash
node bin/ming.js check small.ming --json    # {"ok": true, "diagnostics": []}；exit 0
node bin/ming.js run small.ming             # total = 5
node bin/ming.js test small.ming --json     # {"ok": true, "passed": 1, "failed": 0, "results": [...]}
node bin/ming.js fmt small.ming --write     # 写回唯一规范风格
node bin/ming.js fmt small.ming --check     # 已是规范格式；exit 0
```

> 注意：`fn add(a: i64, b: i64) -> i64 { a + b }` 一行写能通过 `check`/`run`，但不是规范格式；`fmt --write` 会展开为多行。别手工对齐，交给 `fmt`。

## 5. 工作回路（SOP）

1. **读料**：查 quickref / GUIDE 对应章节；找仓库里同类 `examples/`、`tools/`、测试。
2. **最小改动**：一次只改一个语义点；修 bug 先写最小 `.ming` 复现。
3. **静态检查（主反馈回路）**：

   ```bash
   node bin/ming.js check path/to/file.ming --json
   ```

   - 读 `ok` 与 `diagnostics[]`：`code` / `line` / `col` / `message` / `hint` / `fix`。
   - `fix` 是机器可应用的处方：`{ "start": {"line","col"}, "end": {"line","col"}, "replacement": "..." }`（按诊断给出的范围替换）。
   - 按 `code + message + hint` 修，再查 [`docs/diagnostics.md`](../../docs/diagnostics.md)；不要凭码号数字猜，不要靠删测试/放宽断言过检查。
   - `check` 可接收多个文件或目录：目录递归发现 `.ming`（跳过 `.`/`_` 开头目录、`node_modules`、`dist`、`.ming-cache`、`testdata`）。全部输入展开后 0 文件 → exit 1。
4. **运行 / 测试**：

   ```bash
   node bin/ming.js run  f.ming                 # 默认 VM + wasm 分层
   node bin/ming.js run  f.ming --tree          # 树引擎对照
   node bin/ming.js test f.ming                 # 运行 test 块；--filter 名称
   node bin/ming.js run  f.ming --json          # 结构化结果 stdout
   ```

   - 行为可疑或改动了语义相关代码：用 `--tree`、`--no-wasm` 对照；多引擎输出必须一致。
   - 断言失败看 M4008 两侧 debug 值；契约违反（M4015）、效果越权（M3054–M3057）等是运行时 panic → exit 101。
5. **格式化到定点**：

   ```bash
   node bin/ming.js fmt f.ming --write
   node bin/ming.js fmt f.ming --check     # 必须 exit 0
   ```

   - `fmt --write` 后仍 `--check` 失败时**再跑一遍 `--write`**：注释占行可能触发第二次重排（见 §10）。
6. **全量门禁**（只写用户 `.ming` 程序做到 4–5 即可；改动编译器/运行时/标准库/工具链/测试时必须）：

   ```bash
   node tests/run.mjs --parallel                  # 全量回归：必须 0 失败（v1.27.x 为 2692 项；串行约 6–20 分钟）
   node tests/fuzz.mjs --seed 44044 --count 40    # 多后端差分模糊：必须 0 分歧
   node tests/docs_check.mjs                      # 文档一致性（v1.27.0 为 26 项断言）
   node tests/tree_gen_skeleton.mjs --check       # tree 生成器化静态清单锁
   ```

   - 改动证明面时加跑 `node tests/proof_fuzz.mjs --count 100`（0 误报）。
   - 套件很慢：不要假称跑过；没跑就明说"未运行"。子任务按 lead 指定的范围跑，别并发抢占全量套件。
7. **仓库纪律**（详见 [`AGENTS.md`](../../AGENTS.md) §5–§7）：新增功能 = 实现 + 分节测试 + 文档（GUIDE 修订记录、诊断码表、能力矩阵按需）；新诊断码三处登记（`src/diag.js`、`docs/diagnostics.md`、测试）；新增/改名测试分节必须登记 `PAR_GROUPS`；不引入第三方依赖；不改已发布码号与语义；提交消息 `Ming vX.Y.Z — <摘要>`。**只承诺测过的**。

## 6. 语言硬规则（必须遵守；写作前对照 quickref）

- **无隐式转换**：`1 + 2.0`、`i32 + i64`、`u8 == i64` 都是编译错误（M3008/M3013/M3002）。显式 `as` 或 `to_u8()` 等（转换返回 `Option` 的按 `Option` 处理）。
- **无 null**：缺失值用 `Option[T]`（`Some`/`None`）；失败用 `Result[T, E]`（`Ok`/`Err`）。
- **无真值化**：`if`/`while` 条件必须是 `bool`（M3014）；没有隐式 truthy。布尔用 `&&`/`||`/`!`。
- **无静默溢出**：整数溢出、移位越界、除零/取模零一律 panic（M4002/M4004），绝不回绕；窄型（i8..u32）进入窄型槽位按声明类型归一，越界 → M4002。
- **`mut` 显式**：赋值、修改接收者的方法（`push`/`sort`/`set`/`delete` 等）要求 `let mut`（M3004）；参数默认不可变，需要就地修改参数写 `mut v: Vec[T]`（改的是副本）。要"修改外界"就返回新值。
- **值语义深拷贝**：赋值、传参、返回、闭包捕获、集合存元素全部深拷贝，没有共享可变状态、没有引用参数。函数不能改调用方数据。**已知例外 #80**：`Vec.slice`/`Vec.filter` 未绑定的内联链式可能共享元素（见 §10）。
- **效果签名**：副作用必须在签名里 `with io, fs, ...` 声明并**逐层传播**（缺声明 M3029；未知效果 M3030）。纯函数不加 `with`。`main` 声明自己用到的效果；`test` 块拥有全部效果；闭包在创建处继承所在函数的效果。效果全集见 quickref §7。
  - 参数化授权：`fs("data/**")`、`net(host = "...", scheme = "https")`、`exec(allow = ["git"])`；越权运行时 panic（M3054–M3057，exit 101），静态包含检查 M3055。路径参数建议先过 `std.unstr.sanitize_path` / `sanitize_cli_path`。**P2-3a（安全修复）**：fs 授权匹配按词法规范化（`\`≡`/`、`.`/`..` 折叠、目录模式含自身、前导 `..` 不向上逃逸、win32 ASCII 大小写；C 显式长度表防 NUL 截断；tree/VM/C 一致），`fs("data/")` 不再被 `data/../secret` 绕过；**符号链接/junction/8.3 短名仍不在匹配层（已知洞，待独立 ADR）**；POSIX 上 `\` 按分隔符归一（避免含 `\` 文件名）；消息展示原始路径/模式。**N-1 已修（2026-12-19 后续提交）**：`net(host=...)`/scheme 在每次重定向逐跳复核 host+scheme（直连手动跟随 ≤20 跳 / 代理 ≤6 跳）；userinfo fail-closed；跨 origin 剥离 Authorization/Cookie/Proxy-Authorization；裸 net 不变；详见 [`docs/threat-model.md`](../../docs/threat-model.md) §4.5 与 `plan.md` §29。**P2-3b exec allow 模板**：无空白条目按 argv 首参基名匹配任意参数（legacy 消息/行为不变）；含 ASCII 空白条目为精确 argv 模板（如 `"git status"` 仅匹配 `["git","status"]`，空白切分/无引号通配/空与纯空白永不匹配），条目 OR，静态包含 M3055（legacy 覆盖同命令模板、模板不反向），消息含参数与模板提示。**P2-3c 无界设计**：仅 `fs`/`net`/`exec` 有参数形态；其余效果 `io`/`time`/`env`/`rand`/`crypto`/`sync`/`eval`/`ffi`/`unsafe`/`asm`/`async`/`host` 与裸 `proc`/`exec` 为整体能力显式无界，带参一律 M2008；`env("KEY")` 键级 allowlist 未实现（独立 ADR 候选）。
- **错误走 `Result`/`Option`**：用 `match`、`?`（失败提前返回同类型的 `None`/`Err`）、`unwrap_or`；`unwrap()` / `expect(msg)` 失败 panic M4006，只用于确证不可能失败。`panic("...")` 主动中止 → exit 101；`assert` / `assert_eq` 失败 → M4008。
- **`Untrusted` 污点不可当 `str` 用**：外部来源（`argv`、`std.io.read_line`/`read_to_end`、`std.env.get`、`std.fs.read_*`/`list_dir`/`metadata`、`std.proc.exec` 的 stdout/stderr、`std.net.http_*` 响应、serve 请求）带 `Untrusted[...]` 标签（`str`/`Json`/`Vec[u8]`/`Map[str,str]`/`i64`）。
  - sink 门禁 **M3049**：任何期望净 `str`/`Json`/`Vec[u8]`/`i64` 的位置收到 `Untrusted` → 编译错误。**洗白禁止**（M3050）：`debug(u)`、插值 `\{u}`、`str(u)`、`as`。
  - 净化是唯一类型跃迁出口：`std.unstr.sanitize_path(u) -> Result[str, str]`（拒绝绝对路径、`..` 段、空段、空串）、`std.unstr.sanitize_cli_path(u) -> Result[str, str]`（只校验不改写）；没有 `sanitize_json` / `assume_clean`。`mark`/`mark_json` 只标脏，不净化。
  - `Untrusted[str]` 只可调用白名单方法（`parse_i64/parse_f64` 得净结果、计数/谓词净、`trim`/`to_upper`/`chars`/`split`/`get` 等保污、`+` 拼接保污）；不能 `== ""`，用 `is_empty()`。`Untrusted[Json]` 用 `get/at/as_str/as_num/as_bool/is_*/eq` 投影表；表外方法 → M3050。
  - `main(args: Vec[Untrusted[str]])` 必须写污类型（写净 `Vec[str]` → M3049）；反向把裸值传给 `Untrusted` 形参 → M3002（须 `mark`/`mark_json`）。
  - 合法出向：`print`/`print_raw`/`eprint`、`fs.write_file` 内容位、`http_request*` body 位等（见 quickref §17）。
- **无操作符重载**：`==` 是深结构相等；`+` 用于数值与 `str + str`；bool 用 `&&`/`||`（`M3008`）。
- **语法要点**：每条语句以 `;` 结尾，块尾最后表达式可省 `;`；`=` 与 `+=` 等是**语句**不是表达式；没有 `++`/`--`，写 `x += 1`；没有三元 `?:`，用 `if a { b } else { c }`；字符串插值写 `"\{expr}"`，只接受 int/float/bool/str（其他用 `debug(x)` 或 `str(x)`）；`str` 不能用 `s[i]`，用 `get`/`chars`/`slice_chars`；元组不能 `t.0`，用解构 `let (a, b) = ...`；空集合必须标注：`let v: Vec[T] = [];`、`let m: Map[K, V] = [:];`；`match` 必须穷尽（M3007，守卫不算覆盖）；struct 字面量必须写全字段（无默认值）；枚举构造必须限定 `Shape.Circle(2.0)`；用户类型的方法必须在 trait 的 impl 里；泛型上只能调用 bound 声明的方法。
- **本地函数四条限制**：函数体内 `fn` 是块级条目，可递归/互递归，但 ① 不捕获外层局部（引用 → M3001）；② 离开声明块不可见；③ 不支持泛型（**M3048**）；④ C 后端不支持（`C1 不支持该程序形态: 语句 FnStmt`）；静态证明面不含本地函数（运行时契约 M4015 仍执行）。
- 一个已验证的污点用法（`check` 通过、`fmt --check` 通过）：

  ```ming
  fn read_config(args: Vec[Untrusted[str]]) -> Result[Untrusted[str], str] with io, fs {
      if args.len() < 1 {
          return Err("缺少路径");
      }
      let path = std.unstr.sanitize_cli_path(args[0])?;
      return std.fs.read_file(path);
  }
  ```

## 7. 契约与边界证明：准确口径

```ming
fn get(buf: Vec[i64], i: i64) -> i64 requires i >= 0 && i < buf.len() ensures result >= 0 {
    buf[i]
}
```

（`fmt` 的规范形态把 `requires`/`ensures` 放在签名同一行；写完交给 `fmt --write` 即可。）

- `requires` 入口检查；`ensures result ...` 每个返回点检查；struct 字段可带 `invariant`（构造后与 mut 方法退出后检查，字段只能在自身 impl 方法内修改 M3040）。违反 → 运行时 **M4015** panic（exit 101）。契约表达式必须纯（调带效果函数 M3029，调 mut 方法 M3043）。
- 静态面（只报告，**不改运行时语义**）：
  - **M3041** 全字面量/可线性化实参违反 `requires`；**M3042** `ensures` 直线体可静态证伪。
  - **M3045** QF_LIA 边界证明发现 Vec 索引义务可证违反（`0 <= i` 或 `i < len$x`）。
  - **W3105** 仅在 `--warn-unproven-index` 下：索引义务"无法证明"（不是"确定越界"）。

```bash
node bin/ming.js check proof.ming --proof-report
# proof.ming:get: 义务 1,proven 1,violated 0,unproven 0
node bin/ming.js check proof.ming --proof-report --json
# proofs.summary: {functions, obligations, proven, violated, unproven}
node bin/ming.js check proof.ming --proof-format smt-lib      # QF_LIA SMT-LIB 2.0 脚本（stdout）
node bin/ming.js check proof.ming --proof-format cert --proof-manifest proof.manifest.json
node bin/ming.js check unproven.ming --warn-unproven-index    # 发 W3105（warning；默认仍 exit 0）
```

- `--proof-format smt-lib` 导出已采集义务的 QF_LIA 脚本；`--proof-format cert` 导出可独立复核的线性（负环/Farkas 型）证书；`--proof-manifest <path>` 旁车写确定性 provenance manifest（v2），**必须**与 `--proof-format smt-lib|cert` 同用且拒绝 `-`（否则 exit 1）。`--proof-format` 取值只能是 `smt-lib` 或 `cert`，其他取值具名 exit 1。
- **proven 的准确含义**：只指**已采集的 QF_LIA 边界义务**（如给定 `requires` + 循环区间假设下 `0 <= i && i < len$buf`）被内部证明器两向证明。它**不**证明终止性、资源上界、一般功能正确性、运行时内存安全、外部实现正确性、硬件/JS 运行时正确性。
- **proven 不消除运行时 M4003**；证明是纯输出选项，不改变执行语义。
- **"义务未采集" ≠ "义务已证明"**：`while`/`loop`、嵌套 `for`、脏循环（重赋值循环变量/改写外层可见变量/藏分支）、区间不可线性化、`||`/`!=`/非线性叶子、`mut Vec`、非 `Vec[i64]`、别名重绑定、本地函数等一律静默放弃采集（详见 [`docs/proof-protocol.md`](../../docs/proof-protocol.md) §7）。`--proof-format smt-lib` 脚本只覆盖已采集义务，脚本之外没有"全体已证明"的声明。
- 证书覆盖边界：`cert` 只覆盖判定来源为单一负环的 `proven` 方向，覆盖率不承诺；无证书的 `proven` 会具名标注。
- 证据与口径边界见 [`docs/threat-model.md`](../../docs/threat-model.md)；不要写"形式化验证通过""已证明程序正确"之类超出上表的结论。

## 8. 裁决工件：`ming check --verdict`（v1.27.0+）

> **版本门槛**：该旗标在 **v1.27.0+** 才存在。先 `node bin/ming.js version`；v1.26.0 及更早会把 `--verdict` 当未知旗标忽略（只做普通 check）。完整协议以 [`docs/verdict.md`](../../docs/verdict.md) 与实现为准；本节是契约摘要（plan §28.3）。

用途：一次 `check` 产出**确定性、机器可读的裁决 JSON**，说清楚 *check 了什么 / 证了什么 / 没证什么 / 信任了什么*。所有字段由既有 checker / proof 数据推导，不发明新的 verdict 语义。

```bash
node bin/ming.js check f.ming --verdict                  # stdout 仅输出单个裁决 JSON
node bin/ming.js check f.ming --verdict --json           # 允许；--verdict 仍输出裁决文档
node bin/ming.js check f.ming --verdict-out verdict.json # 同一裁决原子写到文件
node bin/ming.js check f.ming --verdict-out verdict.json --json
```

**行为契约**

- `--verdict`：stdout 只有裁决 JSON（不混人读文本）；`ok` 与退出码仍按 check 语义：0 / 1；`--strict-wasm` 可见回落为 2。
- `--verdict-out <path>`：把同一裁决 JSON 以 tmp+rename **原子写**；失败具名 stderr、exit 1、不留半文件；不支持 `-`；不改变普通 check 成功/正常检查路径的 stdout / exit（参数/前置错误按 `docs/verdict.md` §2 的具名 stderr 口径）。不能把目标写成输入源文件/已加载模块（会被拒绝）。
- **互斥**（具名 exit 1，不得静默忽略）：`--verdict` 与 `--watch`；`--verdict`/`--verdict-out` 与 `--proof-report`、`--proof-format`、`--proof-manifest`；`--verdict-out` 与 `--watch`。
- **允许同用**：`--stub`、`--strict-wasm`、`--deny-warnings`、`--warn-unproven-index`、`--no-cache`、`--json`（语义按各自旗标，并写入 assumptions/flags 或结果）。
- **与 check 增量缓存**：含 `--verdict`/`--verdict-out` 的调用绕过缓存（不读不写；`MING_CHECK_CACHE_LOG` 不打 hit/miss）。
- **确定性**：同输入 + 同旗标两次运行逐字节相同；键顺序稳定、LF、结尾换行、无时间戳/随机数/绝对临时路径。

**字段（schema `"ming-verdict/1"`，字段可扩展；下表按 v1.27.0 实现与 `docs/verdict.md` 口径）**

| 字段 | 含义 |
|------|------|
| `schema` / `tool` / `ok` / `exit_code` / `inputs` / `files` | `schema` 为 `"ming-verdict/1"`；`tool {name, version}`；`ok` 布尔；`exit_code` ∈ 0\|1\|2；`inputs` 按命令行顺序的输入展示路径，`files` 为实际检查的文件 |
| `diagnostics` / `summary` | 与 check 诊断一致的稳定条目（可用则含 code/severity/message/file/line/col/column，缺失不伪造）；`summary {files, diagnostics, errors, warnings}` 按实际数据计数 |
| `obligations` / `proof_summary` / `not_collected` / `notes` | 来自既有证明数据（与 `--proof-report` 同源）：每条含 `id`、`file`、`fn`、`index`、`kind`、`status`、`obligation`、`line`、`col`、`scope`、`counterexample`、`solver_status` 等；`proof_summary {total, proven, violated, unproven, unknown, functions, collected}`。**proven 只能是已采集的 QF_LIA 边界义务**（Vec 索引）；未采集时 `not_collected`/`notes` 如实说明，不虚报 |
| `assumptions` | 本次检查实际依赖的信任项：`stubs`（`--stub` 实际加载的桩，`{file, fn, line}`）、`extern_fns`、`host_fns`、`unsafe`、`asm`（源码出现则记录；unsafe/asm 仅 C 原生真实执行）、`flags`（对象：`strict_wasm`/`deny_warnings`/`warn_unproven_index`/`no_cache`/`json`/`stub` 布尔）、`scan {modules, complete, note}`；恒有 `not_claimed`（不证明终止/资源上界/一般功能正确性/运行时内存安全/外部实现正确性/硬件与 JS 运行时正确性；proven 仅指已采集边界义务）与 `not_checked`（如运行结果与 wasm/C 路径不在 check 裁决内）。无法可靠判断的写 `unknown`/空并说明，不编造 |
| `engines` | `{wasm, c}`：`wasm {requested, checked, status, files, note}` 记录 `--strict-wasm` 的验证结果/回落（如 `status:"fallback"`、`reason`）；`c {run:false, eligible:"unknown", status:"not_run", note}` 写明 C 资格未运行口径；不伪造未执行的运行结果 |

实测摘录（`proof.ming`，节选；键序与全部子字段以 [`docs/verdict.md`](../../docs/verdict.md) 与实际输出为准）：

```json
{
  "schema": "ming-verdict/1",
  "tool": { "name": "ming", "version": "1.27.0" },
  "ok": true,
  "exit_code": 0,
  "inputs": ["proof.ming"],
  "files": ["proof.ming"],
  "diagnostics": [],
  "summary": { "files": 1, "diagnostics": 0, "errors": 0, "warnings": 0 },
  "obligations": [{
    "id": "vc:get:1", "file": "proof.ming", "fn": "get", "index": "i",
    "kind": "proven", "status": "proven",
    "obligation": "0 <= i && i < len$buf", "line": 2, "col": 5, "column": 5,
    "counterexample": null, "scope": "body", "solver_status": "unsat"
  }],
  "proof_summary": { "total": 1, "proven": 1, "violated": 0, "unproven": 0, "unknown": 0, "functions": 1, "collected": true },
  "not_collected": [],
  "notes": [],
  "assumptions": {
    "stubs": [], "extern_fns": [], "host_fns": [], "unsafe": [], "asm": [],
    "flags": { "strict_wasm": false, "deny_warnings": false, "warn_unproven_index": false, "no_cache": false, "json": false, "stub": false },
    "scan": { "modules": 1, "complete": true, "note": null },
    "not_claimed": ["不证明终止性(termination)", "..."],
    "not_checked": ["程序运行结果、运行时 panic/退出码与测试块不在 check 裁决内(check 只做静态检查)", "..."]
  },
  "engines": {
    "wasm": { "requested": false, "checked": false, "status": "not_checked", "files": [], "note": "..." },
    "c": { "run": false, "eligible": "unknown", "status": "not_run", "note": "..." }
  }
}
```

> 解读裁决时：`ok: true` 只说明本次 check 无错误诊断（加 `--deny-warnings` 才把警告算失败）；`obligations` 为空不等于"没有义务"，可能是没采集（看 `notes`）；`assumptions.not_claimed` 必须一并读。`check` 不运行程序，所以**运行结果、wasm/C 执行路径不在裁决内**；`--strict-wasm` 回落时 `ok:false`、`exit_code:2`，`engines.wasm.files[].reason` 具名原因。

## 9. 命令行与 JSON 协议 / 退出码

| 命令 | 用途与要点 |
|------|-----------|
| `ming check f.ming\|目录 [--json]` | 只静态检查；`--watch`（仅 check，与 `--json` 互斥）；`--deny-warnings`；`--no-cache`；`--strict-wasm`；`--proof-report` `--warn-unproven-index` `--proof-format smt-lib\|cert` `--proof-manifest <path>`；`--stub <目录\|文件>`；v1.27.0+ `--verdict` `--verdict-out <path>` |
| `ming run f.ming [-- args]` | 检查 → 编译 → 运行；`--tree` `--no-wasm` `--no-opt` `--strict-wasm` `--json` `--max-steps N` `--max-alloc N` `--max-ms N` `--mem-report` `--host <模块.mjs>` |
| `ming test f.ming\|目录 [--json]` | 运行 `test` 块；`--filter 名称`；`--deny-warnings`；资源门禁同 run（`--strict-wasm` 仅做互斥仲裁并被忽略） |
| `ming fmt f.ming [--write\|--check]` | 唯一规范风格（4 空格、`;` 显式、保留注释与契约） |
| `ming api [std.<模块>\|<模块>] [函数名] [--json]` | std API 查询：签名 / effects / `panics:` / `cost:`；无参数列出 24 模块 / 142 函数 |
| `ming explain <file>:<line>[:<col>] [--json]` | 该位置调用的可见性：kind(fn/std/builtin/hostfn/unresolved) + signature/effects/panics/cost |
| `ming effects <file> [--json]` | 列出文件顶层 fn / host fn 的声明 effects 与签名 |
| `ming doctor [--json]` | 环境自检：Node/Ming 版本、核心模块、WebAssembly、C 编译器、docs_check、ming.toml；任一 ✗ → exit 1（缺 gcc / 无 ming.toml 只是 ⚠） |
| `ming doc f.ming [--json] [--index]` | 提取 `///` 文档（`--json` 稳定 schema） |
| `ming build [--target web]` / `ming cc f.ming` | AOT `dist/` 产物 / C 原生后端（`ming cc` 需 gcc/clang；`--target-list`） |
| `ming tools [--list] <cmd>` | Ming 自写自举工具入口：`patch/edit/diff/diag/wc/tree/find/json/todo/log/rename/organize/...` |
| `ming bridge extract --from ts\|py\|rust 源 --out 目录` | 从外部注解/文档提取 `.mingi` 契约桩；`check --stub` 核对（M3052/M3053） |
| `ming lsp` / `ming repl` / `ming init` / `ming version` | 语言服务器 / 交互式 REPL / 建项目 / 版本 |

**退出码**

| 码 | 含义 |
|----|------|
| `0` | 成功（无错误诊断；注意警告默认不阻断，除非 `--deny-warnings`） |
| `1` | 有诊断 error 或工具失败（包括参数冲突、文件/输入错误、`--deny-warnings` 下的警告、`--strict-wasm` 与 `--tree`/`--no-wasm` 冲突） |
| `2` | 工具链 bug；或 `--strict-wasm` 下 wasm eligible 回落（可见失败，点名函数/原因） |
| `101` | 运行时 panic：M4002 溢出、M4003 越界、M4004 除零、M4005 栈溢出、M4006 unwrap、M4007 缺键、M4008 断言、M4015 契约违反、M3054–M3057 效果授权拒绝、M4016/M4017 非 C 执行 unsafe/asm 等 |
| 其他 | `fn main() -> i64` 的返回值可自定义 `run` 的退出码（如 `fn main() -> i64 { 3 }` → exit 3） |

- **进程退出码仍是上面的语义**；`--json` 只是把结果写到 stdout（`run` 的 JSON 内含 `exit_code` 字段；失败时仍有进程退出码）。脚本里判断成功请同时看退出码与 JSON 的 `ok`。
- **`check --json`**：`{ok, diagnostics:[...]}`；诊断对象字段 `{code, name, severity, message, file, line, col, endLine, endCol, hint?, fix?}`。目录模式另附 `files` / `results` / `summary {files, errors, warnings}`；`--deny-warnings` 附加 `deny_warnings:true` 与 `warnings` 计数，且 `ok` 反映"无 error 且无 warning"。
- **`test --json`**：`{ok, passed, failed, results:[{file, name, ok, line, output?}]}`（`output` 为测试运行期间 `print` 的捕获输出）。
- **`run --json`**：`{ok, engine, wasm, exit_code, ms, stdout, stderr, diagnostics?, wasm_status?}`；`stdout`/`stderr` 是捕获到的字符串。`wasm_status` 可见 `none` / `ok` / `fallback`（仅 wasm 分层参与时出现）。检查失败时 `ok:false`、带 `diagnostics`。

**常用旗标**

- `--strict-wasm`：要求 wasm 分层真实存活。eligible 函数回落时非 strict 模式**静默回落**（exit 0）；strict 模式 exit 2 并点名 `wasm 编译回落(<函数>)` 与原因（`run` 不执行；`check --strict-wasm --json` 表现为 `ok:false, wasm_status:"fallback"`、`diagnostics` 可能为空）。与 `--tree`/`--no-wasm` 同用 → exit 1；环境变量 `MING_WASM_STRICT=1` 等价。排查用 `MING_WASM_DEBUG=1`（看 `[wasm] fn <名> OK` 与 `REJECT: <原因>`）。
- `--deny-warnings`：任意 W3xxx（W3101 未使用变量、W3102 浮点相等、W3103 不可达、W3104 测试过拟合、W3105 索引未证明）都 → exit 1；无 error 也算失败。
- `--warn-unproven-index`：对"已采集但内部放弃判定"的 Vec 索引义务发 W3105（默认不启用；是"无法证明"而非"确定越界"）。
- **check 增量缓存**：仅"显式普通文件 + 旗标只含 `--json`/`--deny-warnings`/`--warn-unproven-index`"时默认启用，缓存目录 `<cwd>/.ming-cache/check`；目录/项目模式/`--watch`/`--proof-*`/`--stub`/`--strict-wasm`/`--verdict*` 绕过。`--no-cache` 或 `MING_CHECK_CACHE=0` 禁用；`MING_CHECK_CACHE_LOG=1` 在 stderr 打 `[check-cache] hit|miss`（默认零输出，不污染 JSON stdout）。**已知 N-2**：缓存键不含 `compilerSourceHash`——在 Ming 仓库内改 `src/`/checker/标准库但未升版本时可能命中旧结果；开发期用 `--no-cache`/`MING_CHECK_CACHE=0` 或删 `.ming-cache/check`。
- 资源门禁：`--max-steps`（默认无上限）、`--max-alloc 268435456`、`--max-ms 600000`；超限 M4011 / M4012。`--mem-report`（或 `MING_ALLOC_TRACE=1`，仅 run 与 tools）向 stderr 输出分配报告（单位=配额单位，不承诺跨引擎数值相等）。

**`ming api` 示例**（实测）：

```json
{
  "ok": true,
  "module": "std.fs",
  "functions": [{
    "name": "read_file",
    "signature": "fn read_file(a: str) -> Result[Untrusted[str], str]",
    "effects": ["fs"],
    "panics": "M3054(fs 授权拒绝), M4011(内存配额)",
    "cost": "O(文件大小) 系统调用+读取"
  }]
}
```

`ming explain f.ming:4 --json` 返回 `{ok, found, kind, callee, signature, effects, panics, cost, note?}`；`ming effects f.ming --json` 返回 `{ok, file, functions:[{name, line, signature, effects}]}`。不确定某个 std 函数的签名/效果/panic 面时，先 `ming api`，不要猜。

## 10. 常见陷阱（摘自 AGENTS.md §9，经实测核对）

- **wasm 静默回落**：`tryCompileWasm` 失败返回 null 不报错；默认 `run` 仍 exit 0 且结果正确（回落到 VM）。要确认 wasm 真实执行：`--strict-wasm`（回落 → exit 2 并点名函数/原因）或 `MING_WASM_DEBUG=1` 且看到 `[wasm] fn <名字> OK`、无 `REJECT`。仍有语料会让 strict 具名回落（例如把变量作为 `Option.expect(msg)` 的消息，返回 `expect msg 非编译期字面量(待解锁)`）——这是可见的能力边界，不是程序错误；以当前版本的 `--strict-wasm` 实测为准，别照抄旧清单。
- **`--strict-wasm` 与解释器旗标互斥**：与 `--tree` / `--no-wasm`（含 `MING_WASM_STRICT=1`）同用 → exit 1。`ming test --strict-wasm` 只做互斥仲裁并打印"已忽略"——它不是分层验证。
- **fmt 可能需两遍到定点**：注释瀑布按源行距保留空行，一次 `--write` 后注释占行可能触发再排；`--write` 后反复 `--check`，直到 exit 0。
- **本地函数四条限制**：不捕获外层局部（M3001）；块级可见；泛型不支持（M3048）；C 后端不支持（`语句 FnStmt`）；静态证明面不含本地函数（运行时 M4015 仍执行）。
- **`unsafe` / `asm` 仅 C 原生可用**：tree/VM（含 wasm 回落 VM）执行到指针操作/`std.mem` → M4016、执行到 asm 块 → M4017，exit 101；`ming cc` 是唯一真实执行者。悬垂/越界解引用是进程级 UB，Ming 不捕获。
- **C 后端能力有边界**：`ming cc` 需要 gcc/clang；不支持的形态在发射期具名拒绝（`C1 不支持该程序形态: ...`，exit 1），不会静默降级；C 侧 panic 只保证首行与 tree/VM 逐字对齐（完整调用栈只在 JS 引擎）。`unsafe`/`asm`/部分 fs/net 面只有 C 或只有 interp 执行，按 quickref / GUIDE 核对。
- **证明面边界**：循环/守卫敏感证明只覆盖已采集形态；脏循环、嵌套 for、`while`/`loop`、非线性、mut Vec、本地函数等静默放弃——"义务未采集"不等于"义务已证明"；`proven` 不消除运行时 M4003；`proven` 不等于功能正确或终止。
- **模糊器覆盖 ≠ 语义证明**：fuzz 绿只说明生成器覆盖到的形态没分歧；语义可疑时写最小 `.ming` 复现并用 `--tree` / `--no-wasm` 对照，别只信模糊绿。
- **不要猜诊断码**：查 [`docs/diagnostics.md`](../../docs/diagnostics.md)。已退役码号不得再断言发射：**M4021**（v1.26.0 退役，嵌套 driver 内挂起改 **M4024**）、**M4023**（v1.23 退役）、**M3047**（v0.59 退役，本地函数现由 M3048 拒绝泛型）。
- **旗标行为按版本/命令而异**：命令通常只读自己认识的旗标，未知旗标可能被**静默忽略**（如 v1.26.0 的 `--verdict`）。实测 v1.26.0 中 `--proof-format smt-lib|cert` 可与 `--strict-wasm` 同用（exit 0）；真正的互斥是 `--strict-wasm` × `--tree`/`--no-wasm`、`--watch` × `--json`、`--proof-manifest` 需配合 `--proof-format`、以及 v1.27.0+ 裁决旗标 × proof 旗标/`--watch`。`--host` 只对 `run` 有效。其他命令如 `--watch`/`--verdict` 带错命令会具名拒绝或忽略——以 `--help` 与实测为准。
- **`args` 与污点**：`fn main(args: Vec[Untrusted[str]])` 必须污声明（M3049）；`Untrusted[str]` 不能 `== ""` 或与净 `str` 比较（用 `is_empty()`）；不要用 `json.stringify` 洗白污 Json（用 `stringify_untrusted`）；没有 `sanitize_json`。
- **值语义与内联链**：赋值/传参是深拷贝，函数改不了调用方；但 `map/filter/slice` 未绑定的内联链式可能共享元素（已知 #80）——需要独立副本时先绑定中间结果或显式 `clone()`。
- **集合与类型推断**：空 Vec/Map 必须显式标注；裸 `None`、闭包参数也可能需标注（M3003）；`Vec.min/max` 需要 `Compare`（bool 不实现 Compare）。
- **测试即文档**：为纯函数写 `test` 块；`assert_eq` 失败打印两侧 debug 值（M4008）；`test` 运行时 `print` 被捕获，写入结果 `output`——通过时也会显示（`test --json` 的 `results[].output`），不是只在失败时展示。

## 11. 审查 / 交付前自检清单

- [ ] 效果是否声明并逐层传播？是否无意扩大了 `fs`/`net`/`exec` 授权？外部输入是否保持 `Untrusted` 并经净化/投影后才进 sink？
- [ ] 是否有隐式转换、真值化、未标注空集合、漏 `mut`、漏 `;`、非穷尽 `match`？
- [ ] 错误路径走 `Result`/`Option` + `?`/`match`，`unwrap`/`expect` 仅用于确证不会失败处？
- [ ] `requires`/`ensures` 是否真实描述意图？有没有把"未采集/proven 边界义务"说成"证明程序正确"？
- [ ] 是否跑了 `check --json`、`test`、`fmt --write`（至 `--check` 绿）？改动仓库时是否跑了全量 `tests/run.mjs`、`fuzz`、`docs_check` 等门禁？
- [ ] 报告是否如实区分"已运行/通过"与"未运行"？是否只承诺测过的性质、没有夸大（终止/无 UB/形式化验证等 Ming 不承诺）？

## 12. 参考

- 语法规格：[`docs/quickref.md`](../../docs/quickref.md) · 权威细节：[`GUIDE.md`](../../GUIDE.md)
- 诊断码：[`docs/diagnostics.md`](../../docs/diagnostics.md)
- 证明协议：[`docs/proof-protocol.md`](../../docs/proof-protocol.md)
- 威胁模型与不承诺面：[`docs/threat-model.md`](../../docs/threat-model.md)（v1.27.0+）
- check 裁决协议：[`docs/verdict.md`](../../docs/verdict.md)（v1.27.0+）
- 仓库协作与门禁：[`AGENTS.md`](../../AGENTS.md) · [`README.md`](../../README.md)
- 示例：[`examples/hello.ming`](../../examples/hello.ming) 等 `examples/*.ming`
