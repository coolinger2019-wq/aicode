# native 目标（`ming build --target native` 静态子集 AOT）

> 入口：`bin/ming.js` 的 `cmdBuildNative` · 资格/C 发射：`src/cbackend.js`（与 `ming cc` 同一单源）
> 测试：`tests/run.mjs` §153 / §154（组 3）
> 相关文档：[web 目标](web-target.md)、[支持矩阵](support-matrix.md)、[稳定性契约](stability-contract.md)、[跨编译与分发限制](cross-compile.md)

`ming build --target native` 把 **C 后端静态类型子集**内的 Ming 程序经已有的 C 后端资格分析与
C 发射器生成为 C 源码，再调用本机 C 编译器（gcc / clang）编译为**本机可执行文件**。

它**不是**全语言 JIT，也**不会**在不支持时静默回退到字节码或解释器：不在 C 后端静态子集内的
程序在写盘前具名拒绝（exit 1，不产生 `.c` / 可执行文件）。完整语言语义请继续使用 `ming run`
或 `ming build`（字节码 AOT）。

## 1. 用法

```text
ming build --target native [file.ming] [--out <目录>] [--json]
```

- **文件模式**：给出一个入口文件；最多一个位置参数（多余 → 具名 exit 1）。
  缺省输出目录为 **`<cwd>/dist/native`**（即使 cwd 中存在 `ming.toml`，只要给了位置参数就走文件模式，
  仍以 cwd 为基准）。
- **项目模式**：无位置参数且当前目录（向上查找）存在 `ming.toml` 时，入口取清单的 `entry`，
  缺省输出目录为 **`<项目根>/dist/native`**（清单所在目录）。
- **`--out <目录>`**：覆盖输出目录（相对路径按当前工作目录解析，`-o` 为等价别名）。
  未给 `--out` 时按上述模式取默认：文件模式 `<cwd>/dist/native`；仅项目模式 `<项目根>/dist/native`。
- **`--json`**：stdout 只输出一个 JSON 对象（见 §3）；人读提示与错误走 stderr。
- **被忽略的旗标**：`--with-source` / `--no-opt` / `--no-dist` / `--title` 对 native 目标无意义，
  接受但忽略；非 `--json` 模式在 stderr 打印 `[native] 忽略不适用于 native 目标的旗标: ...`，
  `--title` 不影响任何产物或 JSON 字段。
- **互斥**：`--clean-cache` 与 `--target native` 互斥（native 不使用 AOT 构建缓存），exit 1 且不产产物。
- **拒绝的 cc 专用旗标**：`--static` / `--emit-c` / `--no-run` / `--target-list` 是 `ming cc`
  专用旗标，在 `--target native` 下**不得静默忽略**：具名拒绝（
  `native 目标不支持 --<flag>(该旗标仅用于 ming cc;请去掉 --<flag> 或改用 ming cc)`），
  exit 1 且不创建输出目录/不产产物（`--json` 为 `{ok:false,error}`）。
- **未知目标**：`--target` 只接受 `web` 与 `native`；其他值报
  `未知目标 "X"(可用: web, native)`，exit 1。
- 其它命令（run/check/test/...）带 `--target` 仍具名拒绝，不静默忽略。

### 示例

`loop.ming`：

```ming
fn sq(x: i64) -> i64 { return x * x; }

fn main() with io {
    let mut v: Vec[i64] = [];
    let mut i: i64 = 0;
    while i < 5 {
        v.push(sq(i));
        i = i + 1;
    }
    print(str(v.len()));
    print(str(v[0]));
    print(str(v[2]));
    print(str(v[4]));
    let empty: Vec[i64] = [];
    print(str(empty.len()));
}
```

```text
$ ming build --target native loop.ming --out dist/native
native 目标构建通过:<cwd>/dist/native/loop.exe(1 个 eligible 函数)
  <cwd>/dist/native/loop.c
  <cwd>/dist/native/loop.exe
运行:<cwd>/dist/native/loop.exe

$ <cwd>/dist/native/loop.exe
5
0
4
16
0

$ ming run loop.ming --tree       # 语义 oracle，输出相同
5
0
4
16
0
```

（非 Windows 平台可执行文件无 `.exe` 后缀。）

## 2. 流程与产物

```text
projectEntry('build', rest, json)          入口（文件参数或 ming.toml；最多 1 文件）
        │
        ▼
Checker(entry).run()                       有 error → 诊断输出 + exit 1，不产任何产物
        │
        ▼
compile(result) → emitC(result, compiled, { unsafe: true, asm: true })
        │                                  （与 ming cc 同一 C 静态子集/资格单源；
        │                                   Unsupported → 具名 C1 拒绝，exit 1，不写 .c/exe）
        ▼
detectCCompiler()                          MING_CC → PATH(gcc/clang/cc) → 已知便携路径
        │                                  缺失 → 具名 exit 1（不创建输出目录）
        ▼
<outDir>/<base>.c                          写 UTF-8 C 源码
        │
        ▼
<cc> -O2 <cFile> -o <exe>.tmp-<pid> -lm [-lws2_32(Win32)]
        │                                  编译器失败 → stderr 透传 + exit 1，清理临时 exe
        ▼
rename 到 <outDir>/<base><exeSuffix>       Win32 后缀 `.exe`（已存在则先删）
```

产物：

| 文件 | 内容 |
|------|------|
| `<outDir>/<base>.c` | 由 `src/cbackend.js` 发射的 C 源码（UTF-8，确定性：同一输入/同一工具链版本下逐字节相同） |
| `<outDir>/<base><exeSuffix>` | 本机可执行文件（Win32 为 `.exe`；其它平台无后缀） |

- `base` = 入口文件 basename 去掉 `.ming`（大小写不敏感）。
- 编译先写临时文件 `<exe>.tmp-<pid>`，成功后才 rename 到最终 exe；失败清理临时文件。
- 若编译器退出 0 但临时产物不存在 → 具名失败（不谎报成功）。
- `.c` 内容与 `ming cc --emit-c` 对同一入口的发射结果同源（同一 `emitC` 调用参数）。
- **失败时的落盘状态（如实登记）**：
  - 写盘前失败（checker error / C1 不支持 / 缺 C 编译器 / 旗标冲突 / 入口错误）：不会创建输出目录、
    不会写 `.c` / exe；若目标路径已有上次成功构建的旧 `.c` / exe，本次失败不会主动删除它们。
  - **编译失败**（`.c` 已写入之后）：本次新 `.c` 已写入并保留（同名旧 `.c` 被覆盖）；编译器 stderr
    原样透传到 stderr；临时 exe `<exe>.tmp-<pid>` 被清理；不生成新 exe；若目标 exe 已存在（上次
    成功构建的旧产物），本次失败不会删除/覆盖它，旧 exe 保留且仍可运行旧程序。请以退出码为准，
    不要仅凭文件存在或旧 exe 可运行判断本次构建成功。
  - 输出目录/文件系统错误（例如 `--out` 指向已存在普通文件、权限失败）：具名 fail（见 §3），
    exit 1；不抛裸 Node 栈；写 `.c` 失败时尽力清理可能写了一半的 `.c`。
- 被编译出来的可执行文件是独立进程；运行时退出码 / panic 行为与 C 后端（`ming cc`）一致，
  panic 退出码为 101，stderr 首行含源码位置与 M 码（tree/VM 的完整调用栈不复刻，口径同 `ming cc`）。

## 3. `--json` 输出

成功时 stdout **仅**一个 JSON 对象（2 空格缩进 + 尾换行），字段顺序固定、无时间戳：

```json
{
  "ok": true,
  "target": "native",
  "entry": "C:/work/loop.ming",
  "out_dir": "C:/work/dist/native",
  "c_file": "C:/work/dist/native/loop.c",
  "exe": "C:/work/dist/native/loop.exe",
  "eligible": 1,
  "compiler": "C:/w64devkit/bin/gcc.exe",
  "diagnostics": []
}
```

| 字段 | 类型 | 含义 |
|------|------|------|
| `ok` | bool | 成功恒为 `true`（失败走下方错误形） |
| `target` | string | 恒为 `"native"` |
| `entry` | string | 传入的入口路径原样（文件参数按用户给出；项目模式为清单入口的绝对路径） |
| `out_dir` | string | 解析后的绝对输出目录（`--out` 相对 cwd 解析；未给 `--out` 时文件模式为 `<cwd>/dist/native`，仅无位置参数的项目模式为 `<项目根>/dist/native`） |
| `c_file` | string | 生成的 C 源文件绝对路径 |
| `exe` | string | 生成的可执行文件绝对路径（Win32 以 `.exe` 结尾） |
| `eligible` | number | `emitted.eligible.size`：C 资格分析选中的函数数（通常为纯数值/str 辅助函数；带 `io` 的 `main` 不计入） |
| `compiler` | string | `detectCCompiler` 选中的编译器路径/命令名 |
| `diagnostics` | array | checker 诊断（排序后；无 error，可能含 warning） |

失败时（exit 1）：

- **checker 有 error**：stdout 为 `{ "ok": false, "exit_code": 1, "diagnostics": [...] }`
  （与 `ming build --target web` 同形）；文本模式把诊断输出到 stderr。
- **其它失败**（C1 不支持、入口缺失、缺编译器、flag 冲突、未知 target、编译器失败等）：
  stdout 为单行 `{"ok":false,"error":"..."}`；文本模式为 stderr 具名消息。
- 编译器失败时编译器自身 stderr 原样透传到 stderr（`--json` 亦然），随后仍有上述 JSON 失败行。
- **项目模式坏清单**：复用 `projectEntry`（与 `--target web` 相同）。`ming.toml` 非法（如
  `name = ""`）时 exit 1，stderr 输出具名 `M5001[invalid-manifest]` 诊断，`--json` 时 stdout 为
  `{"ok":false,"diagnostics":[{"code":"M5001",...}]}`（注意：此形状是 `{ok:false, diagnostics}`，
  没有 `exit_code` / `error` 键，也不是单行失败形）；不创建产物。
- **输出目录/文件系统错误**：如 `--out` 指向已存在普通文件、权限不足或写 `.c` 失败，stdout
  （`--json`）为 `{"ok":false,"error":"native 目标: 无法写入输出目录/文件 \"<path>\": <原因>"}`，
  文本模式 stderr 同消息；exit 1，不抛裸 Node 栈。
- **cc 专用旗标**：`--static` / `--emit-c` / `--no-run` / `--target-list` 报
  `native 目标不支持 --<flag>(该旗标仅用于 ming cc;请去掉 --<flag> 或改用 ming cc)`，
  `--json` 为 `{ok:false,error}`，exit 1。

关键错误文本：

- C1 不支持：
  `native 目标: 程序不在 C 后端静态类型子集内: C1 不支持该程序形态:<原因>（完整语义请用 ming run 或 ming build 字节码 AOT）`
- 缺编译器：
  `native 目标: 未找到 C 编译器(需要 gcc 或 clang;可设 MING_CC 指向编译器路径)`
- `--clean-cache`：
  `--clean-cache 不适用于 --target native(native 目标不做构建缓存,直接编译 C 源码;请去掉 --clean-cache)`

## 4. 支持的静态子集与具名拒绝

资格分析与 C 代码发射**不另写规则**：直接用 `src/cbackend.js` 的 `emitC`（`ming cc` 的同一
C1–C6 已交付面），传入 `{ unsafe: true, asm: true }`（与 `ming cc` 相同；`unsafe` / `asm`
仍只在 C 原生路径真实执行）。因此：

- `ming cc --emit-c f.ming` 能成功发射的程序，`ming build --target native f.ming` 也能通过
  资格/发射阶段（之后只差本机编译器）。
- `ming cc` 报 `C1 不支持该程序形态:<原因>` 的程序，native 目标同样在写盘前拒绝并带同样原因。

已覆盖面（与 `ming cc` 相同，摘要）：

- 整数 `i64` / `u64` / `f64` 运算（checked 溢出、除零/取模零、移位越界等 panic 对齐）；
- 函数、`if` / `while` / 区间 `for` / `loop`、`break` / `continue`、递归、`match`（C 面已支持
  的形态）；
- `str` 常量/拼接/比较与常用 `str` 方法、`print`（C 面已支持的格式）；
- `Vec[i64]` 的 `len` / `push` / `pop` / `get` / 下标读写 / `reverse` / `contains`、`Vec[i64]`
  区间 `for`；**空 Vec 字面量**在期望载体类型为 `Vec[i64]` 或既有 `vu8` 载体路径（不通过 let
  标注进入）时发射 `ming_vec_lit(0, 0)`（`let mut v: Vec[i64] = []; v.push(...)` 可用；
  `let e: Vec[u8] = []` 属 `Vec[u8]` 标注仍 C1 拒绝；无标注的空 `[]` 仍拒绝）；
- **let 标注接受数值/str/`Vec[i64]`/`Vec[str]`**（以及既有的 Map/Option/Result/Ptr 载体注解）；
  `Vec[u8]` let 标注**不新接受**，仍具名 `C1` 拒绝：
  `let 标注 Vec(C2 仅数值/str/Vec[i64])`（原因：u8 元素算术在 tree/VM 为 u8 溢出语义 M4002，
  用 i64 载体承载会静默改变结果；因此回退，不提供此标注入口；`Vec[f64]`/`Vec[bool]` 等同样拒绝）；
- `Map[str,i64]`、`Option[i64]`、`Result[i64|str|bool|tuple(str),str]` 等既有载体面；
- `std.fs` / `std.net` 的 C 已回答内建（带参数化授权表）；`unsafe` / `Ptr` / `std.mem` 与
  `asm` 块（仅 C 原生执行）；
- **局部 `Vec[str]`（P2-2b）**：`let`/`let mut` 标注、空/非空字面量（`[]` / `["a","b"]`）、
  `push`、`join`（含空向量/空分隔符/UTF-8）、既有 `len`/`is_empty`/下标读（越界 M4003 读 flavor
  与 tree/VM 首行对齐）；值语义深拷贝沿用 `ming_vecs_copy`（元素 `str` 缓冲不可变，只拷贝头部
  数组）；`ming_vecs_lit`/`ming_vecs_push`/`ming_vecs_join` 仅在程序使用 Vec[str] 新发射面时
  按需发射（非 Vec[str] 程序 C 产物逐字节不变）；值位标量转换 `str(i64|u64|f64|bool|str)`
  在 C-eligible 的 main 级形态可用（`str(str)` 为恒等透传、不发射助手；仅 `i64/u64/f64/bool`
  有 `ming_str_from_*` 助手，且按需发射，格式化与 `print(str(x))`/interp 逐字同口径）。
  **helper 内 `str(...)`（P4-3a 已解除旧边界）**：C-eligible helper 函数内出现值位内建 `str(...)`
  由共享资格分析识别为内建调用（`BUILTIN_CALL_NAMES`），不再被当作未解析调用而被判不 eligible；
  `let mut xs: Vec[str] = []; … xs.push("k" + str(i))` 一类 helper 现可发射 `ming_vecs_*` +
  `ming_str_from_i64` 并按需编译运行；
- **`Vec[str]` 完整形态（P4-A1a）**：`get` / `pop` 返回 `Option[str]`（最小载体 `ming_opts`：
  `Some(str)`/`None`/`Option[str]` 注解、`unwrap`/`unwrap_or`/`is_some`/`is_none`；越界 get/负索引/空 pop
  返 None，None `unwrap` M4006 首行与 tree/VM 逐字）、`for-in Vec[str]`（按 tree/VM 迭代器语义活读长度
  与元素，循环变量每轮新绑定，支持 break/continue/嵌套/遮蔽/空向量；循环体内直接重赋值迭代变量静态
  具名 C1 拒绝）、下标赋值（`ming_vecs_set` 写 flavor M4003 无读后缀，span 对齐）、`Vec[str]`/`Option[str]`
  函数形参与返回（`isNumericSig` 仅 C 扩展旗标放行，extern FFI 槽与 wasm 路径不变）、mut `Vec[str]`
  实参 `ming_vecs_copy` 深拷贝；`usesOptStr`/`usesVecStrSet` 按需发射（非 Vec[str] 程序 C 产物逐字节
  不变）；
  **NUL 边界**：`join` 按 UTF-8 字节完整拼接（`byte_len`/`char_len` 正确），但 C 端 `print` 对
  所有 `str` 沿用 `printf("%.*s")`——嵌入 NUL 之后的字节打印截止（既有 C 字符串打印边界，
  非 Vec[str] 特有；tree/VM 会完整输出 NUL 后内容）。

- **C 字符串方法与 for-in 调用表达式（P4-A1b）**：`str.split(sep)`（仅非空字符串字面量分隔符；`ming_str_split` 按 UTF-8 字节精确匹配 JS 非空分隔符语义：空串→`[""]`、首尾/连续分隔符保留空段、重叠消耗、多字节/emoji/NUL 分隔符）、`str.chars()`（`ming_str_chars_vec` 按 UTF-8 码点，对齐 `[...s]`）、`str.parse_i64()`（复用 `ming_res`/`ri64`；JS trim 含 U+3000 完整空白集 + `^[+-]?\d+$` + BigInt i64 范围 + 逐字错误文案；`is_ok/is_err/unwrap/unwrap_err/unwrap_or` 可用；M4006 首行 parity）、`str.to_upper()`/`to_lower()`（仅全 ASCII 字符串字面量编译期折叠；非 ASCII/非字面量具名 C1，Unicode 全量映射未内置）、`for x in <call expr>`（可迭代类型 `Vec[str]`/`str`/`Vec[i64]`/`Map[str,i64]` 求值一次入临时局部后复用既有迭代降级）；`usesStrSplit`/`usesStrChars`/`usesParseI64` 按需发射（非相关程序 C 产物逐字节不变）；bench #4 词频（`text.split(" ")` + Map.set/get + Option[i64].unwrap_or）cc/native 腿解锁；`str.bytes/get/repeat/is_*`、`parse_f64`（`Result[f64,str]` 载体与 JS `Number` 全语法未实现）、`Map.keys/values/items` 仍具名 C1 拒绝。
明确仍**不支持**（示例，非完整列表；统一走具名 `C1` 拒绝，不静默回退）：

- `struct` / `enum` / 闭包 / HOF 回调 / 本地函数（`fn` 块级条目）/ 泛型 / trait / `impl` 等
  值或语句形态（典型原因：`let 推导 null`、`语句 FnStmt` 等）；
- 无类型标注的空 Vec 字面量（`let v = [];` 由 checker 以 `M3003[cannot-infer-type]` 拒绝，
  不进入 C 发射）、`Vec[u8]` / `Vec[u64]` / `Vec[f64]` / `Vec[bool]` 等 let 标注（
  `let 标注 Vec(C2 仅数值/str/Vec[i64])`）；
- `Vec[str]` 的其余方法（`contains`/`reverse` 等；`len`/`is_empty`/下标读/`push`/`join`/`get`/`pop`
  与下标赋值已支持）、`for-in Vec[str]` 循环体内直接重赋值迭代变量；`Option[str].expect` 具名 C1 拒绝（`Option[str]` 的 `print`/`str()` 为 checker `M3002`，与 `Option[i64]` 同口径；`match` 绑定臂为通用 C1 `let 推导 null`，字面量臂为具名 `match 宗量 os(C2 仅整数)`）；既有 `vu8` 载体（如 `fs.read_bytes` 结果）上的
  mut 操作与 `for-in` 同样具名拒绝；
- 容器载体的值比较：`Vec[i64]` / `Vec[u8]` / `Vec[str]` / Map / Option / Result 等
  `==` / `!=`（以及容器排序比较）不再输出裸 struct 比较，而是具名 `C1` 拒绝：
  `Vec/容器 == 比较(C 后端不支持 vi64 值比较)`（`ming cc --emit-c` 同样拒绝；`str` 比较不受影响）；
- 字符串插值、窄型（i8/i16/i32/u8 等）打印/算术语义面；
- `eval` / `spawn` / `join` 等运行时动态语言面；
- async / host fn / Future（C 发射期拒绝）；
- `std.fs.metadata`、`http_request` / `serve`、`net` 的 https / 代理 / 重定向跟随等
  （见 `src/cbackend.js` 头注与 ADR-023–025 的登记）。

> 边界会随 `ming cc` 的 C 后端演进（例如计划中的资格扩面），请以同一版本下
> `ming cc --emit-c` 的实际结果为准；本文件不承诺 C 子集覆盖全部语言特性。

## 5. 与其他构建/执行方式的关系

| 方式 | 做什么 | 何时用 |
|------|--------|--------|
| `ming run`（tree / VM） | 完整语言语义，解释执行；tree/VM 是语义 oracle | 全语言、调试、对照输出 |
| `ming build`（无 `--target`） | **字节码 AOT**：为项目生成 `dist/` 产物（`.ming-app.mjs` / 字节码 / 可选源码），由 Node 运行；支持全语言（不可 AOT 的函数回退源码模式）；有内容寻址构建缓存 | 需要全语言、可移植到 Node 运行时的部署 |
| `ming build --target web` | 把 **wasm-eligible** 纯函数打包为离线静态网站（HTML + JS 运行时 + wasm） | 浏览器/离线页面 |
| `ming cc` | C 原生后端 CLI：发射 C 并编译（默认随后运行）；支持 `--emit-c` / `--no-run` / `--static` / 交叉 `--target <triple>` / 程序参数 | 快速单文件 C 原生实验、检查 C 发射、需要静态链接或交叉编译 |
| `ming build --target native` | 面向构建：只用 C 静态子集，生成 `.c` + 本机可执行（不运行、不缓存、不交叉、不静态链接），JSON 协议面向构建工具 | 静态子集程序的本机构建产物 |

- **与 `ming cc`**：资格/发射同源；但 native 目标不提供 `--emit-c`（它总是写 `.c` 并编译）、
  不运行产物、无 `--static` / 交叉 `--target <triple>`（这里的 `--target native` 是 build 的
  目标选择，不是 cc 的交叉三元组）、无程序参数透传。需要这些请直接用 `ming cc`。
- **与字节码 `ming build`**：互不替代。native 只支持 C 静态子集、失败即具名拒绝；字节码
  AOT 覆盖全语言、有缓存、输出由 Node 运行。native 不使用也不写入 `.ming-cache` / `dist`
  的字节码标记；其默认目录是 `dist/native`（与字节码 AOT 的 `dist/` 及 web 的 `dist/web`
  不同子目录，互不覆盖）。
- **与 `--target web`**：两者资格面独立（C 后端 vs wasm 后端），同一个混合程序可能一个
  接受、另一个拒绝；没有“两边 eligible 数相同”的承诺。`--target web` 额外支持 `--title`
  且默认无 eligible 函数时拒绝；native 没有 eligible 下限（只有 `main` 的纯 `io` 程序也可以
  编译为 C 可执行文件，此时 `eligible` 为 0）。

## 6. 限制（如实登记）

- **不是全语言 JIT / 不是全语言 AOT**：只编译 C 后端静态类型子集；子集外程序具名 exit 1，
  不会自动回退 `ming run` 或字节码 AOT。
- **无构建缓存**：每次都重新检查、发射、调用 C 编译器（`--clean-cache` 因此互斥）；
  不写 `.ming-cache`。
- **无交叉编译**：使用本机 `detectCCompiler` 选出的编译器（`MING_CC` → PATH → 已知便携
  位置）编译宿主可执行文件；不支持 `--target <triple>`、不下载工具链。需要交叉编译时请改用
  `ming cc --target <triple>`（仅 C 静态子集，需外部交叉工具链；见 [cross-compile.md](cross-compile.md)）。
- **无 `--static`**：固定链接参数 `-O2 <cFile> -o <tmpExe> -lm`（Win32 追加 `-lws2_32`）。
  传入 `--static` / `--emit-c` / `--no-run` / `--target-list` 会被具名拒绝（见 §1），不静默忽略。
- **不运行产物**：构建成功只返回/打印路径；运行可执行文件是调用方的事。
- **只接受一个入口文件**：多文件项目通过清单入口 `use` 的模块是否列入同一 `check` 结果取决于
  C 后端既有能力；“最多一个入口文件”这里指 CLI 位置参数。
- **无产物签名/可复现二进制承诺**：`.c` 文本确定性，但最终可执行文件字节取决于本机编译器
  版本/平台；不承诺跨机逐字节相同。
- **错误产物清理**：写盘前失败不建目录/不写文件；编译失败时新 `.c` 保留并清理临时 exe，上次成功
  的旧 exe 保留（不会被失败删除/覆盖）；具体见 §2「失败时的落盘状态」。
- **诊断位置口径**：编译进 C 的 panic 首行按入口参数字符串记录文件路径（与 `ming cc`
  一致）；若用相对路径构建、又用不同的路径字符串跑 tree/VM 对照，首行路径文本可能不同，
  请用同一路径字符串或在同一 cwd 下调用。
- **不属于安全边界**：native 目标只是把 C 后端已经支持的语义编译成本机代码；不新增
  语言/效果授权面，不改变 tree/VM 的语义合同。`unsafe` / `asm` 仍为 C 原生面。

## 7. 退出码

| 退出码 | 含义 |
|--------|------|
| `0` | 构建成功（文本输出通过行 / JSON `ok:true`）；checker 可能带 warning（在 `diagnostics` 中） |
| `1` | 任一失败：入口缺失/参数错误、checker error、C1 不支持、缺 C 编译器、编译器失败/未产出、`--clean-cache` 互斥、未知 target、输出写入失败等 |

`--json` 时失败同样 exit 1，stdout 仍为合法 JSON（诊断块或 `{ok:false,error}`）。

## 8. 实测记录（本机 win32-x64，Node v24，gcc `C:/w64devkit/bin/gcc.exe`）

- `ming build --target native loop.ming --out <tmp>/native --json`：exit 0；stdout 为纯 JSON；
  `ok:true`、`target:"native"`、`eligible:1`；`loop.c` 与 `loop.exe` 存在；exe 输出
  `5 / 0 / 4 / 16 / 0`，与 `ming run loop.ming --tree`、`--no-wasm` 逐字一致。
- 同上省 `--out`（临时 cwd）：默认写到 `<cwd>/dist/native/loop.exe`。
- 闭包/struct 程序：exit 1，stderr 含 `native 目标` 与 `C1 不支持该程序形态`，未创建输出目录、无 `.c`/exe。
- 类型错误程序：exit 1，文本 stderr 含 `M3002`；`--json` 为 `{ok:false,exit_code:1,diagnostics:[...]}`，无产物。
- `--target nope`：exit 1，`未知目标 "nope"(可用: web, native)`。
- `--clean-cache`：exit 1，具名互斥，不产目录。
- `--with-source --no-opt --no-dist --title T`：exit 0，非 JSON 模式 stderr 一行 `[native] 忽略...`。
- 项目模式（临时 `ming.toml` 项目，默认输出 `<project>/dist/native`）：已实测，入口/默认目录正确。
- `Vec[u8]` let 标注（如 `let v: Vec[u8] = [200, 100]; print(str(v[0] + v[1]));`）：tree/VM
  exit 101 M4002；`ming cc --emit-c` 与 `build --target native` 均 exit 1，具名
  `C1 不支持该程序形态:let 标注 Vec(C2 仅数值/str/Vec[i64])`（已回退，不按 i64 静默执行）。
- 容器 `==` / `!=`（如两个 `Vec[i64]` 比较）：`ming cc --emit-c` exit 1，具名
  `C1 不支持该程序形态:Vec/容器 == 比较(C 后端不支持 vi64 值比较)`（不再输出非法 C）。
- `--out` 指向已存在普通文件：文本 stderr 与 `--json` 单行 `{ok:false,error}` 均具名
  `native 目标: 无法写入输出目录/文件 "<path>": ...`，exit 1，无裸 Node 栈。
- cc 专用旗标 `--static` / `--emit-c` / `--no-run` / `--target-list`：exit 1，
  `native 目标不支持 --<flag>`，不创建输出目录。
- 假编译器（`MING_CC` 的 `--version` 返回 0、编译返回 1）：exit 1，stderr 透传假编译器消息并
  具名 `native 目标: C 编译失败`；新 `.c` 保留、临时 exe 清理；先成功后失败时旧 exe 保留且仍
  输出旧结果。
- 项目模式坏 `ming.toml`（`name = ""`）：exit 1，stderr 含 `M5001[invalid-manifest]`，`--json`
  为 `{ok:false,diagnostics:[M5001...]}`，不创建 `dist/native`。
