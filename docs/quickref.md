# Ming(明)速查 —— 单文件完整语言参考

> 面向 AI 代理与人类的**紧凑速查**:覆盖完整语言,但比 [GUIDE.md](../GUIDE.md) 小一个数量级。
> 权威细节以 GUIDE.md 为准;诊断码语义见 [docs/diagnostics.md](diagnostics.md)。
>
> **定位**:Ming 是一门为 AI 与人类协作设计的编程语言——程序的含义必须和它写出来的一模一样。
> 没有隐式转换、没有 null、没有真值化、没有静默溢出、没有隐藏控制流。
> **能力边界三分**:语言内核(语法/类型/效果/确定性) · 标准库 `std.*`(签名即权限) · 官方宿主驱动(Ming 只编排,不实现)。

**目录**:[1 快速开始](#1-快速开始) · [2 程序结构](#2-程序结构) · [3 变量与类型](#3-变量类型铁律) · [4 运算符](#4-运算符) · [5 控制流](#5-控制流) · [6 函数](#6-函数闭包本地函数) · [7 效果系统](#7-效果系统) · [8 契约](#8-契约与静态边界证明) · [9 结构体枚举匹配](#9-结构体枚举与模式匹配) · [10 错误处理](#10-错误处理resultoption-与-) · [11 集合](#11-集合vec-与-map) · [12 字符串与数字](#12-字符串与数字) · [13 泛型与-trait](#13-泛型trait-与-impl) · [14 常量与模块](#14-常量与模块) · [15 测试](#15-test-块) · [16 标准库](#16-标准库一览) · [17 污点](#17-污点-untrusted-与-stdunstr) · [18 工具链](#18-工具链命令) · [19 诊断码](#19-高频诊断码) · [20 AI 纪律](#20-给-ai-的使用纪律)

---

## 1. 快速开始

```bash
node bin/ming.js run   f.ming [-- args]      # 默认引擎:字节码 VM(含 wasm 分层)
node bin/ming.js run   f.ming --tree         # 树遍历引擎对照
node bin/ming.js run   f.ming --no-wasm      # 纯 VM(不做 wasm 分层)
node bin/ming.js check f.ming --json         # 只做静态检查(结构化诊断协议)
node bin/ming.js test  f.ming                # 运行 test 块
node bin/ming.js fmt   f.ming --write        # 唯一规范风格(不要手工对齐)
node bin/ming.js doc   f.ming --json         # 提取 /// 文档
node bin/ming.js build                       # 项目模式:dist 可移植产物
node bin/ming.js cc    f.ming [--target <triple>]  # C 原生后端(需 gcc/clang;--target-list 列目标)
```

- 需要 Node.js ≥ 18,零第三方依赖;Windows 可用 `bin\ming.cmd`。
- 不带文件参数时自动向上查找 `ming.toml`(项目模式);`ming init [项目名]` 建项目。
- `run`/`check`/`test`/`doc`/`build`/`cc`/`bridge`/`init`/`doctor`/`api`/`explain`/`effects`/`perf` 等结果类命令支持 `--json`;`fmt`/`tools`/`version` 不支持或忽略该旗标。诊断结构 `{code,name,severity,message,file,line,col,hint?,fix?}`。

## 2. 程序结构

```ming
/// 文档注释(ming doc 提取)
use std.math;

fn add(a: i64, b: i64) -> i64 { a + b }        // 模块内无需先声明后使用

fn main(args: Vec[Untrusted[str]]) with io {   // args 可省略;可写 -> i64 作退出码
    print("hello, \{add(1, 2)}");
}
```

- 顶层声明只能是 `fn` / `struct` / `enum` / `use` / `test` / `const` / `trait` / `impl`(可加 `pub`)。
- 每条语句以 `;` 结束;块尾最后一个表达式可省略 `;`,它的值就是块的值。
- 入口 `fn main`,可带一个 `args: Vec[Untrusted[str]]`(写净 `Vec[str]` → M3049),可返回 `i64`(退出码)。
- 字符串插值 `"\{expr}"` 只接受 int / float / bool / str。

## 3. 变量、类型、铁律

```ming
let x = 42;              // 推断 i64
let y: i64 = 42;         // 显式标注
let mut count = 0;       // 赋值 / 修改接收者的方法都需要 mut
count = count + 1;
let (a, b) = (1, 2);     // 元组解构(没有 t.0 数字下标)
```

| 类型 | 说明 |
|------|------|
| `i8 i16 i32 i64` / `u8 u16 u32 u64` | 整数;字面量默认 `i64`,后缀决定宽度(`42u8`、`5i8`) |
| `f32 f64` | 浮点;字面量默认 `f64` |
| `bool` | `true`/`false`;条件必须是 bool,没有真值化 |
| `str` | UTF-8 字符串,不可变 |
| `Vec[T]` / `Map[K, V]` | 动态数组 / 有序映射(迭代 = 插入序);空 Map 写 `[:]` |
| `Option[T]` / `Result[T, E]` | `Some`/`None`、`Ok`/`Err` |
| `(T1, T2)` / `()` | 元组 / unit |
| `Range[T]` | 区间 `lo..hi`(左闭右开) |

**铁律**:
- **无隐式转换**:`1 + 2.0`、`i32 + i64`、`u8 == i64` 都是编译错误(用 `as` 或 `to_u8()` 等)。
- **无 null**:缺失值用 `Option[T]`。
- **整数溢出 / 除零 / 移位越界 → panic**(M4002 / M4004),绝不静默回绕。
- **值语义**:赋值、传参、返回、闭包捕获、集合存元素全部深拷贝,没有共享可变状态。
- 同层作用域不能重复绑定(M3016);条件必须 bool(M3014)。
- 窄型(i8..u32)值进入窄型槽位按声明类型归一,越界 → M4002 panic。

## 4. 运算符

优先级(低 → 高):`..` → `||` → `&&` → `| ^ &` → `== !=` → `< > <= >=`(不可链式)→ `<< >>` → `+ -` → `* / %` → `as` → `- !` → `() [] . ?`。

- 求值顺序从左到右(`,` 参数按序;`&&`/`||` 短路)。
- 赋值 `=` 与复合赋值 `+= -= *= /= %= &= |= ^=` 是**语句**,不是表达式。
- 没有 `++` / `--`,写 `x += 1`;没有三元 `?:`,用 `if a { b } else { c }`。
- `==` 是深结构相等(Vec/Map/结构体/枚举逐值;Map 相等与顺序无关);`+` 也用于 `str + str`。

## 5. 控制流

```ming
let max = if a > b { a } else { b };     // if 是表达式;值形式必须有 else
while i < 10 { i += 1; }
while let Option.Some(line) = next_line() { print(line); }
for x in vec { print(str(x)); }          // Vec / Map(产出 (k, v)) / str(按字符) / Range
for (k, v) in m { print("\{k}=\{v}"); }
for i in 0..10 { print(str(i)); }        // 左闭右开
loop { if done() { break; } }
```

- `break` / `continue` 只能在循环内(M3010 / M3011);lambda 体内不穿透到外层循环。

## 6. 函数、闭包、本地函数

```ming
fn add(a: i64, b: i64) -> i64 { a + b }          // 块尾表达式 = 返回值
fn greet(name: str) with io { print("hi, \{name}"); }   // 无返回类型 = unit
let double = (x: i64) => x * 2;                  // 闭包:表达式体
let proc = (x: i64) => { let y = x * 10; y + 1 };   // 闭包:块体
nums.map((x) => x * 2).filter((x) => x % 2 == 0)
```

- 参数默认不可变;需要就地修改(改的是副本)写 `mut v: Vec[T]`;想"修改"外界就返回新值。
- 闭包捕获是创建时的值拷贝;函数可作为值传递;HOF 接收 lambda 或命名函数。
- **本地函数**(函数体内再写 `fn`)v0.59 起支持:块级条目,同块可见、可递归/互递归、requires/ensures 同口径。四条限制:① 不捕获外层局部(引用 → M3001);② 离开声明块不可见;③ 泛型不支持(M3048);④ C 后端不支持;静态证明面不含本地函数(运行时契约 M4015 仍执行)。

## 7. 效果系统

副作用必须在签名里用 `with` 声明并**逐层传播**;调用方必须声明同样或更多的效果,否则 **M3029**。无 `with` = 纯函数(编译期可证无副作用)。

- 效果全集:`io` `time` `fs` `net` `sync` `proc`(参数化拼写 `exec`)`env` `rand` `crypto` `ffi` `unsafe` `eval` `asm` `async` `host`。
- `main` 声明自己的效果;`test` 块拥有全部效果;闭包在创建处继承所在函数的效果。
- **参数化授权**(静态包含 **M3055** + 运行时强制;参数必须是纯字符串字面量,否则 M2001;未知键/非法形态 → M2008:net 仅 `host`/`scheme`,exec 仅 `allow`,fs 通配仅尾部 `/*` `/**`):
  - `fs("data/x.csv")` 精确文件 / `fs("data/")` 目录前缀(含目录自身) / `fs("data/**")` 同前缀 / `fs("data/*")` 直接子项 → 越权 **M3054**(exit 101;路径按词法规范化匹配:`\`≡`/`、`.`/`..` 折叠、前导 `..` 不向上逃逸、win32 ASCII 大小写;后缀通配仅认原始 `/`;不解析符号链接;消息展示原始路径/模式)。
  - `net(host = "api.example.com")` 精确 host;可加 `scheme = "https"` 第二维(未声明 scheme = 任意 scheme)→ 越权 **M3056**(连接前拒绝)。**N-1 已修**:重定向逐跳复核 host+scheme(直连≤20 跳/代理≤6 跳);userinfo fail-closed;跨 origin 剥离 Authorization/Cookie/Proxy-Authorization;裸 net 不变。
  - `exec(allow = ["git", "make"])`(无空白条目按 argv 首参基名匹配任意参数;含 ASCII 空白条目为精确 argv 模板,如 `"git status"` 仅匹配 `["git","status"]`,空白切分/无引号通配/空参不可表达/空与纯空白永不匹配;条目 OR;空数组 = 全拒;静态包含 M3055)→ 越权 **M3057**。
  - 裸效果名 = 无界授权(既有程序零破坏);推荐配合 `std.unstr.sanitize_path` / `sanitize_cli_path` 使用(词法规范化不替代污点净化,也不防符号链接/junction/8.3 短名;ADR-038 裁决保持词法授权+文档化残余、`fs-symlink-lexical-gap`、P2-3a2a lstat parity 待做;POSIX 上 `\` 按分隔符归一,POSIX 参数化 fs 避免含 `\` 文件名)。
  - **无界设计**:仅 `fs`/`net`/`exec` 有参数形态;其余效果 `io` `time` `env` `rand` `crypto` `sync` `eval` `ffi` `unsafe` `asm` `async` `host` 与裸 `proc`/`exec` 为整体能力无界,写参数一律 **M2008** 拒绝(位置或键名;`net("...")`/`fs(host=...)` 同 M2008);`env("KEY")` 键白名单未实现(独立 ADR 候选)。
- **`unsafe`(仅 `ming cc` 真实执行)**:`with unsafe` + `unsafe { ... }`;类型 `Ptr[mut u8]` / `Ptr[u8]`;方法 `load() store(u8) offset(i64) is_null()`;`std.mem.alloc(n)` / `free(p)`。块外只能 let/赋值/return 传递与 `is_null()`(否则 M3046)。禁止 `p[0]` / 算术 / 打印 / 插值 / `as`。tree/VM 执行到指针操作 → **M4016** panic(exit 101)。悬垂/越界是 UB,语言不捕获。
- **`eval`**:`eval(src: str) -> Result[str, str]`(效果 `eval`)。独立编译单元,失败一律 Err 化;`Untrusted[str]` 实参 → M3049,没有净化器;嵌套 >64 层 → Err;`serve` handler / 契约内拒绝;`ming build` 回退源码模式。
- **`asm`(仅 `ming cc`)**:`with asm`;`asm { "模板" out("=a", mut v) in("r", x) clobber("rcx") }`;模板/约束/寄存器名必须是纯字符串字面量;tree/VM 执行到 asm 块 → **M4017** panic(exit 101)。
- **`async`**:`async fn f(...) -> T with async { ... }`,表达式 `await f(...)`(操作数必须 async fn 的 `Future[T]`)。
  普通 fn 内调用 async fn 或 `await` 须声明 `with async`;async 内禁止调 `sync` 效果(**M3058**)与阻塞 `net.http_*` / `serve`(**M3059**);活跃 async 帧 >64 → **M4018** panic。async ≠ 并行(并行用 `sync`);调用点急切求值。
- **`host` 宿主端口**:顶层 `host fn 端口名(params) -> T;`(无体),`ming run --host 模块.mjs` 的默认导出对象按键提供(可返回 Promise);调用方须 `with host, async` 并 `await`(host 端口调用携带 async 效果)。VM 与 tree 均真挂起/恢复;嵌套 driver(HOF 回调 / 方法体等)内挂起 → M4024;未消费 future 遗留 → M4026;在飞未决 >256 → M4025。
- **服务端 `std.net.serve`**:`(port: i64, handler: fn(Untrusted[Json]) -> Json) -> Result[i64, str]`;固定绑 `127.0.0.1`,成功永不返回。handler 必须是同模块命名函数;效果白名单 `{io, time, fs, net, env, rand, crypto, proc}`(sync/unsafe/ffi → M3002);请求 `{method, path, headers, body}` 整树标污,响应 `{status, headers, body}` 不标污。16 worker / 队列 256 / 体 8MB / 超时 30s;错误体 `{code, message}`:413 `body_too_large`、503 `queue_full`、500 `handler_panic`/`worker_start_failed`/`response_too_large`/`internal_error`、504 `timeout`、400 `bad_request`。长驻服务必须调大 `--max-ms`(如 `--max-ms 86400000`)。

## 8. 契约与静态边界证明

```ming
fn get(buf: Vec[i64], i: i64) -> i64
requires i >= 0 && i < buf.len()
ensures result >= 0 {
    buf[i]
}
```

- `requires` 入口检查;`ensures result ...` 每个返回点检查(struct 字段可带 `invariant`,构造后与 mut 方法退出后检查)。
- 违反契约 → 运行时 **M4015** panic(exit 101);契约表达式必须纯(调带效果函数 → M3029,调 mut 方法 → M3043)。
- 静态检查:全字面量实参违反 requires → **M3041**;ensures 直线体可静态证伪 → **M3042**;QF_LIA 线性边界证明 Vec 索引越界 → **M3045**(`--proof-report`、`--warn-unproven-index` 发 W3105、`--proof-format smt-lib|cert`)。
- **proven 不消除运行时 M4003**;证明只报告,不改语义。
- 带 `invariant` 的 struct 字段只能在自身 impl 方法内修改(M3040)。

## 9. 结构体、枚举与模式匹配

```ming
struct Point { x: f64, y: f64 }
let p = Point { x: 1.0, y: 2.0 };        // 全字段显式,没有默认值;字段赋值要求 mut

enum Shape { Circle(f64), Rect(f64, f64), Point }
let s = Shape.Circle(2.0);               // 构造必须限定:枚举名.变体名

match shape {
    Shape.Circle(r)  => std.math.pi() * r * r,
    Shape.Rect(w, h) => w * h,
    Shape.Point      => 0.0,
}
match age {
    0 => "新生儿",
    n if n < 0 => "非法",              // 守卫
    n => "\{n} 岁",                    // 绑定兜底
}
```

- **match 必须穷尽(M3007)**:枚举覆盖全部变体、bool 覆盖 true/false、其余须 `_` 或绑定兜底;带守卫的分支不算覆盖。
- 模式:字面量、`_`、绑定、元组、`枚举名.变体名(子模式)`;prelude 裸变体 `Some(x)` / `None` / `Ok(v)` / `Err(e)`。
- 已知限制:枚举构造值参与重赋值时 checker 可能误报 M3002(#74,已登记)。

## 10. 错误处理:Result、Option 与 `?`

```ming
fn parse_pair(s: str) -> Result[(i64, i64), str] {
    let parts = s.split(",");
    if parts.len() != 2 { return Err("需要恰好两个数字,逗号分隔"); }
    let x = parts[0].trim().parse_i64()?;   // Err 提前 return
    let y = parts[1].trim().parse_i64()?;
    Ok((x, y))
}
match parse_pair("3,4") {
    Ok((x, y)) => print("\{x}+\{y}"),
    Err(msg)   => print("错误: \{msg}"),
}
```

- `?` 作用于 `Option[T]` / `Result[T, E]`:失败提前 return 同类型的 None/Err。
- `Option`:方法 `unwrap expect is_some is_none unwrap_or`。
- `Result`:方法 `unwrap expect unwrap_err unwrap_or is_ok is_err`。
- `unwrap()` / `expect(msg)` 在 None/Err 时 panic **M4006**——只用于确证不可能失败;否则用 `match` / `unwrap_or` / `?`。
- `panic("消息")` 主动中止:退出码 101,输出含 Ming 调用栈;`assert(cond, msg?)` / `assert_eq(a, b)` 失败 → M4008。

## 11. 集合:Vec 与 Map

```ming
let mut v: Vec[i64] = [3, 1, 2];     // 空 Vec 写 let v: Vec[T] = [];
v.push(4); v.sort();
let first = v.get(0);                // Option[i64];v[0] 越界 → M4003 panic

let mut m: Map[str, i64] = [:];      // 空 Map 必须写 [:](通常要标注)
m.set("a", 1);
let x = m.get("a");                  // Option[i64];m["a"] 缺键 → M4007 panic
for (k, v) in m { print("\{k}=\{v}"); }   // 迭代序 = 插入序,永远确定
```

- Vec 方法:`len is_empty push pop get first last contains index_of reverse sort sort_by map filter fold join slice insert remove extend clear clone min max take skip enumerate zip heap_push heap_pop heap_peek heapify bit_set bit_clear bit_test bit_count`(`min`/`max` 需元素实现 `Compare`;`sort_by` 比较器须严格弱序;`to_str()` 仅 `Vec[u8]`;`take/skip/enumerate/zip` 是急切适配器,返回新 Vec、非惰性、无 `std.iter`;`heap_*` 最大堆,元素限整数/浮点/str,heapify O(n)/push·pop O(log n);`bit_*` 仅 `Vec[u8]`、小端位序、越界 M4003、count O(n))。
- Map 方法:`len is_empty get set has delete keys values items clear clone add remove`;`Map[K,bool]` 可作集合:`add(k)`/`remove(k)` 为 mut(仅 bool 值 Map,否则 M3008;非 mut M3004;add 已存在无操作、新键计 1,remove 计 0;返回 `()`);亦可用 `has(k)`/`set(k,true)`/`delete(k)`/`len()`/`is_empty()`;键承诺 str/int/float/bool(R2 已修);无 `Set` 类型名/模块。
- 修改方法(`push pop reverse sort sort_by insert remove extend clear set delete add heap_push heap_pop heapify bit_set bit_clear`)要求接收者是可变位置。
- 值语义:`let w = v;` 是完整深拷贝;`map/filter/slice` 未绑定的内联链式会共享元素(#80 已登记)。
- 只读视图(v0.87):非 mut `Vec[u8]` 上 `v.view(start, len) -> Slice[u8]`,方法 `len() get(i) at(i)`;不可逃逸所在块(**M3051**)。

## 12. 字符串与数字

```ming
let s = "héllo";
s.char_len()            // 5(字符数);s.byte_len() = 6;s.is_empty() = false
s.chars()               // Vec[str];s.bytes() = Vec[u8]
s.split(",")            // Vec[str];s.trim();s.trim_start();s.trim_end()
s.to_upper() s.to_lower()
s.contains("é") s.starts_with("h") s.ends_with("o")
s.replace("l", "L") s.repeat(2)
s.get(1)                // Option[str](第 1 个字符)
s.slice_chars(1, 3)     // 按字符切片
s.parse_i64()           // Result[i64, str];parse_f64() 同理
s.is_alpha() s.is_digit() s.is_space() s.is_upper() s.is_lower()
s.pad_left(5) s.pad_right(5)
s.to_bytes()            // Vec[u8];bytes.to_str() 仅 Vec[u8]
```

- 禁止 `s[i]`(编码歧义,M3020);用 `get` / `chars` / `slice_chars`。元组不能 `t.0`。
- 拼接:`"a" + "b"`;拼接非字符串先 `str(x)` 或用插值;结构体用 `debug(x)` 或实现 `ToStr`。
- 正则:原始字符串 `r"..."` 无转义(`std.re`)。
- 数字方法:`abs`(有符号整数/浮点,返回同型;无符号整数无 `abs` → M3008);`to_f32`/`to_f64` 直接返回 `f32`/`f64`;`to_i8 to_i16 to_i32 to_i64 to_u8 to_u16 to_u32 to_u64` 返回 `Option`。浮点还有 `to_fixed(位数)` `is_nan()` `is_infinite()`;类型级 `i64.max_value()` `u8.min_value()` `f64.infinity()` `f64.nan()`。

## 13. 泛型、trait 与 impl

```ming
fn first[T](v: Vec[T]) -> Option[T] { v.first() }        // 运行时擦除,检查时实例化
fn find_index[T: Eq](v: Vec[T], x: T) -> Option[i64] {    // bound:需要操作必须声明
    let mut i = 0;
    for item in v { if item.eq(x) { return Some(i); } i += 1; }
    return None;
}
trait Area { fn area(self) -> f64; }
impl Area for Circle { fn area(self) -> f64 { return std.math.pi() * self.r * self.r; } }
```

- 用户类型的方法**必须**定义在 trait 的 impl 中;trait 方法无默认实现,impl 必须全部实现且签名一致(M3032)。
- prelude 内置 trait:`Eq`(`eq(self, other) -> bool`)与 `ToStr`(`to_str(self) -> str`)为整数/浮点/bool/str 实现;`Compare`(`cmp(self, other) -> i64`)仅整数/浮点/str 实现(**不含 bool**——对 bool 用 `Compare` bound → M3032)。
- 泛型参数上只能调用 bound 声明的方法(否则 M3018;调用处 bound 不满足 → M3032)。
- impl 可带参数与 bound:`impl[A: Eq, B: Eq] Eq for Pair[A, B] { ... }`;方法内 `Self` 仅签名可用。
- 泛型容器:`Vec[T]`、`Map[K, V]`、`Option[T]`、`Result[T, E]`、`Range[T]`。

## 14. 常量与模块

```ming
const GREETING = "你好";                 // 只接受常量表达式(字面量/运算/其他常量);M3031
const LIMIT: i64 = 10;

use geom;                                // 同目录 geom.ming
use utils.math;                          // 子目录 utils/math.ming
use std.str as s;                        // 别名
```

- 模块内 `pub` 才对外可见;`use geom as g;` 别名;只导入本地文件与 std(不存在再导出)。
- 循环导入 → M3025;模块不存在 → M3022。
- 常量不可赋值(M3004);循环定义在编译期报 M3031。
- 变量遮蔽:同层禁止(改名);跨块按词法最近块胜出。

## 15. test 块

```ming
fn add(a: i64, b: i64) -> i64 { a + b }
test add_basics {
    assert_eq(add(1, 2), 3);
    assert(add(0, 0) == 0, "零加零");
}
```

- `test 名字 { ... }` 与函数同层;`ming test f.ming` 运行入口文件的 test 块(可用 `--filter` 过滤)。
- `assert(cond, msg?)`、`assert_eq(a, b)` 失败时 panic 并打印两侧 debug 值(M4008)。
- 测试运行时 `print` 输出被捕获,只在失败时展示;`ming test` 与 `run` 同款资源门禁旗标(`--max-steps/--max-alloc/--max-ms`)。

## 16. 标准库一览

| 模块 | 效果 | 主要能力 |
|------|------|----------|
| prelude | — | `print` `print_raw` `eprint`(io)· `str` `debug` `assert` `assert_eq` `panic` · `Some/None/Ok/Err` · `eval`(eval) |
| `std.math` | 纯 | `sqrt pow abs floor ceil round min max exp ln sin cos tan asin acos atan atan2 sinh cosh tanh log2 log10 cbrt hypot pi e`(均 f64) |
| `std.str` | 纯 | `join(Vec[str]) -> str`、`index_of(hay, needle) -> Option[i64]`(字符下标) |
| `std.base64` `std.utf8` `std.unicode` `std.compress` `std.flag` | 纯 | 严格编解码:`base64.encode/decode`(严格填充/非零尾随位 Err,Err 不回显输入);`utf8.is_valid/decode/encode/char_count/char_boundary`(严格校验/BOM 保留/孤立代理项 Err);`unicode.char_len/codepoints/is_scalar/from_codepoint`;`compress.gzip/gunzip`(gzip 头归一 MTIME=0/OS=255,gunzip 必填 max_out 1..256MiB/尾随字节拒,Err 不回显);`flag.parse`(长选项解析,值/位置保污并统一运行时打标,spec 非法 M4001);签名/panics/cost 见 `ming api` |
| `std.io` | io | `read_line() -> Untrusted[str]`(stdin 一行,EOF 为 `""`);`read_to_end() -> Untrusted[str]`(stdin 全量) |
| `std.time` | time | `now_ms() sleep(ms) monotonic_ms() date_parts(ms) format_iso(ms) parse_iso(s)` |
| `std.json` | 纯 | `parse` `stringify` `stringify_untrusted`(污进污出);`parse(Untrusted[str]) -> Result[Untrusted[Json], str]`(载体分派,见 §17 投影表);`Json` 方法 `is_null is_bool is_num is_str is_arr is_obj as_bool as_num as_str as_arr as_obj get(k) at(i) eq(other)`;结构体/枚举不自动序列化(M3033) |
| `std.fs` | fs | `read_file` `write_file` `append_file` `exists` `is_dir` `list_dir` `make_dir` `remove_file` `remove_dir` `remove_dir_recursive` `copy_file` `rename` `read_bytes` `read_bytes_range` `write_bytes` `append_bytes` `metadata` |
| `std.net` | net | `http_get(url) -> Result[(i64, Untrusted[str]), str]`;`http_request(method, url, headers, body?)`;`http_request_opts(..., timeout_ms)`(响应头污);`serve(port, handler)` |
| `std.sync` | sync | `spawn(fn, args...) -> Join[R]` `spawn_all(fn, Vec[T]) -> Vec[Result[R, str]]` `join` `join_detailed(h, timeout_ms?)` `cancel(h)`;`sync scope { ... }` 块自动 join;`Join` 是线性资源(禁入集合/字段/元组 → M3034) |
| `std.rand` | rand | `u64() f64() range(lo, hi) seed(u64)`——非密码学随机,不得用于密钥/nonce/token |
| `std.crypto` | crypto | `md5 sha1 sha256 sha384 sha512`、`hmac_*`、`aes256_encrypt/decrypt`(CBC,无认证)、`aes256_gcm_encrypt/decrypt`(AEAD) |
| `std.bin` | 纯 | `pack_u16/u32/u64_le/be`、`unpack_u16/u32/u64_le/be`(偏移越界/短缓冲 → Err) |
| `std.re` | 纯 | `is_match find find_all replace split`;字节流 `is_match_bytes find_bytes replace_bytes` |
| `std.fmt` | 纯 | `fixed(f, digits)` `exp(f, digits)` `hex(i)` `bin(i)` `align(s, width, "left"|"right"|"center")` |
| `std.log` | io | `debug info warn error(msg)`(写 stderr)、`set_level(str)`、`get_level()` |
| `std.path` | 纯 | `join(a, b) base_name(p) dir_name(p) extension(p)` |
| `std.env` | env | `get(k) -> Option[Untrusted[str]]` `set(k, v) -> Result[bool, str]` `remove(k) -> bool` |
| `std.unstr` | 纯 | `mark(str) mark_json(Json) sanitize_path(u) sanitize_cli_path(u)`(见 §17) |
| `std.mem` | unsafe | `alloc(n) -> Ptr[mut u8]` `free(p)`;仅 `unsafe { ... }` 内、仅 `ming cc` |
| `std.proc` | proc | `exec(cmd, args) -> Result[(i64, Untrusted[str], Untrusted[str]), str]`(argv 首参基名受 `exec(allow=[...])` 授权;cmd/args sink) |

## 17. 污点 Untrusted 与 std.unstr

外部来源的值带编译期标签(运行时擦除):`Untrusted[str]` `Untrusted[Json]` `Untrusted[Vec[u8]]` `Untrusted[Map[str,str]]` `Untrusted[i64]`。

- **来源**:`env.get`、`io.read_line`、`io.read_to_end`、`argv`(必须写 `Vec[Untrusted[str]]`)、extern 的 `str` 返回(必须写 `-> Untrusted[str]`;i64 等数值返回不受此限,不是污点来源)、`fs.read_file/read_bytes/read_bytes_range/list_dir/metadata`、`proc.exec` 的 stdout/stderr、`net.http_*` 响应 body、`net.http_request_opts` 响应头、serve handler 形参 `Untrusted[Json]`。
- **sink 门禁 M3049**:任何期望 `str`/`Json`/`Vec[u8]`/`i64` 的位置收到 Untrusted → 编译错误(含 `json.stringify(Untrusted[Json])`、`fs` 路径位、`net.url/headers`、`proc.exec` 的 cmd/args);净目标 `+=` 污值 → M3049。**洗白通道** `debug(u)`/插值 `\{u}`/`str(u)`/`as` → **M3050**。反向:期待 Untrusted 给裸值 → M3002(须 `mark`/`mark_json`)。
- **出向透传(合法流出)**:`print`/`print_raw`/`eprint`、`fs.write_file/append_file/write_bytes/append_bytes` 的内容位、`http_request*` 的 body 位、`std.str.index_of` 的 hay。
- **污值代数**:`Untrusted[str]` 白名单 28 方法(`parse_i64/parse_f64` 净、计数/谓词净、`trim/to_upper/.../replace/repeat/slice_chars/pad_left/pad_right` 保污、`chars/split` 产出 `Vec[Untrusted[str]]`、`get` 产出 `Option[Untrusted[str]]`、`bytes/to_bytes` 保污);`+` 拼接保污(污+净/污+污 → 污);`Untrusted[str]` 不能 `== ""` 或与 str 比较(M3002,判断空用 `is_empty()`)。`Untrusted[Vec[u8]]`:`len/is_empty/get(i)/to_hex/v[i]`。`Untrusted[i64]`:算术传播、比较得净 bool、无方法(M3050)。
- **投影表(污进污出,载体随投影收窄)**:`Untrusted[Json]`:`get(k)/at(i) -> Option[Untrusted[Json]]`、`as_str -> Option[Untrusted[str]]`、`as_num/as_bool` 净、`as_arr/as_obj` 载荷保污、`is_null/is_bool/is_num/is_str/is_arr/is_obj` 净 bool、`eq` 净 bool、`stringify_untrusted -> Untrusted[str]`;表外方法 → M3050。`Untrusted[Map[str,str]]`:`len/is_empty/get(净键)/has(净键)/keys/values`;**mut 面**(`set/delete/clear` 等)与 `clone` → M3050。
- **净化族(唯一类型跃迁出口)**:`std.unstr.sanitize_path(u) -> Result[str, str]`(拒绝绝对路径/`C:x`、`..` 段、内部空段、空串);`std.unstr.sanitize_cli_path(u) -> Result[str, str]`(校验不改写:非空且无 NUL/C0/DEL/C1/双向控制符 → 原串原样);`mark`/`mark_json` 仅标脏。
- 没有 `sanitize_json`、没有 `assume_clean`(净化器族不扩)。

## 18. 工具链命令

| 命令 | 作用 |
|------|------|
| `ming run f.ming [-- args]` | 检查 → 编译 → 运行;`--tree` `--no-wasm` `--no-opt` `--strict-wasm` `--json` `--max-steps N` `--max-alloc N` `--max-ms N` `--mem-report` `--host 模块.mjs` |
| `ming check f.ming\|目录 [--json] [--watch] [--no-cache]` | 只检查;目录递归发现 .ming(跳 `.`/`_` 开头、node_modules/dist/.ming-cache/testdata);`--deny-warnings`(任意 W3xxx → exit 1);`--proof-report` `--warn-unproven-index` `--proof-format smt-lib\|cert` `--proof-manifest 路径` `--stub 目录` `--verdict` `--verdict-out <路径>` `--contract-coverage`(`--contract-coverage`:统计函数是否声明 requires/ensures,JSON additive `contract_coverage`;只统计声明≠已证明;互斥 verdict/proof-format/proof-manifest/watch;§151;规范 docs/contract-coverage.md);`--verdict`:stdout 仅单个裁决 JSON,schema `ming-verdict/1`:diagnostics/summary + 与 proof-report 同源的 obligations(带 module;目录模式 file 归一绝对路径)/proof_summary(部分入口/加载失败时 collected=false+not_collected/notes) + assumptions(stubs/extern_fns/host_fns/unsafe/asm/flags/scan/not_claimed/not_checked)+ engines(wasm 状态/C 未运行);`--verdict-out`:同一 JSON 原子写文件(失败具名 exit 1 不留半文件,`-`/空串拒绝;目标与输入或已加载模块源文件重合具名 exit 1 不写;等号只按第一个 = 切分),能完成检查的普通 check 输出不变(前置错误/写失败除外;--verdict 下 stderr 默认空);两者互斥 `--watch`/`--proof-report`/`--proof-format`/`--proof-manifest`,允许 `--stub`/`--strict-wasm`/`--deny-warnings`/`--warn-unproven-index`/`--no-cache`/`--json`,并绕过增量缓存;错误路径(含 --json)只走 stderr、stdout 空;proven 仅指已采集 QF_LIA 边界义务;规范 docs/verdict.md);`--watch`(仅 check,与 `--json` 互斥;开发期监听变更重检查:文件父目录/目录参数(递归)/项目模式项目根并重读清单,忽略 `_` 目录;只监听已存在输入;前置参数/配置/输入错误 exit 1 不挂起,源诊断 error 不退出,SIGINT exit 0);增量结果缓存:仅显式普通文件 + `--json`/`--deny-warnings`/`--warn-unproven-index` 默认启用 `<cwd>/.ming-cache/check`(键含 cwd/输入/旗标;deps=入口+use 模块 sha256,任一变化重检;命中回放 stdout/stderr/exit 且不加载 parser/checker,输出逐字一致;目录/项目/`--watch`/proof/stub/strict-wasm 等绕过;`--no-cache` 或 `MING_CHECK_CACHE=0` 禁用;`MING_CHECK_CACHE_LOG=1` → stderr `[check-cache] hit\|miss`) |
| `ming test f.ming\|目录 [--json] [--filter 名]` | 运行 test 块(目录递归发现);`--deny-warnings`;资源门禁旗标同 run |
| `ming fmt f.ming [--write\|--check]` | 唯一规范风格(4 空格、`;` 显式、保留注释与契约) |
| `ming doc f.ming [--json] [--index]` | 提取 `///` 文档(`--json` 稳定 schema) |
| `ming explain <file>:<line>[:<col>] [--json]` | 调用点可见性:最内层调用的 kind(fn/std/builtin/hostfn/unresolved)+ signature/effects/panics/cost(遮蔽/未 use std 不误析) |
| `ming effects <file> [--json]` | 列出顶层 fn/host fn 的声明 effects 与签名 |
| `ming doctor [--json]` | 环境自检:Node 版本/Ming 版本/核心加载/WebAssembly/C 编译器/docs_check/ming.toml;✗ → exit 1 |
| `ming api [std.<模块>\|<模块>] [函数名] [--json]` | std API 查询:签名/effects/`panics:`/`cost:`(panics/cost 来自 stdmeta) |
| `ming perf [--json] [--quick] [--gate] [--write-baseline [path]] [--baseline <path>] [--count N] [--limit-startup-ms N] [--limit-check-ms N] [--limit-rss-mb N]` | 性能/内存/体积预算实测(16 指标:旧 6 项 node_boot/startup/overhead/check_50k/run_hello/peak_rss + P4-0 趋势项 run_hello_rss/缓存命中 ms·RSS/MCP warm/web·AOT·native 体积;null 显示 N/A);`--gate` 对比基线阈值(超限 exit 1 具名 FAIL;quick 只核 3 项,新 10 项不入门禁);`--write-baseline` 写基线 |
| `ming build [--json] [--clean-cache] [--with-source] [--no-opt] [--target web|native] [file.ming] [--out 目录] [--title 文本]` | 项目模式生成 `dist/`(AOT 字节码 + launcher;内容寻址缓存);net / `with sync` / unsafe / eval / asm / async(含 host 端口)/ 含 `test` 块程序回退源码模式;`--target web`(C2)把 wasm-eligible 纯函数打成离线静态站点 `dist/web`(index.html + ming-web.js + program.json + app.wasm,默认 `<项目根或 cwd>/dist/web`;无 eligible/未知 target/类型错具名 exit 1;`--clean-cache` 互斥);`--target native`(plan §31,v1.27.x)把 C 后端静态子集 AOT 成本机可执行(默认 `<项目根或 cwd>/dist/native/<base>.c + <base><.exe>`;`--json` `{ok,target:"native",entry,out_dir,c_file,exe,eligible,compiler,diagnostics}`;不支持形态具名 `C1` 拒绝不写 .c/exe;`--clean-cache` 互斥;非全语言 JIT;规范 `docs/native-target.md`) |
| `ming cc f.ming [--emit-c] [--no-run] [--out 目录] [--target <triple>]` / `ming cc --target-list` | C 原生后端(需 gcc/clang;`--static`;局部 `Vec[str]` 标注/字面量/push/join/get/pop/for-in/下标赋值/签名(Option[str] 载体;P4-A1a)/mut 深拷贝 + str.split(非空字面量)/chars/parse_i64/to_upper/to_lower(ASCII 字面量) + for-in 调用表达式(P4-A1b)进入静态子集,值位 str(x),contains/reverse/parse_f64 等其余方法与循环体重赋值迭代变量仍 C1);`--target` 交叉编译(MING_CROSS_CC→zig→`<triple>-gcc`→`<triple>-clang`;仅 C 后端;`--emit-c` 忽略 target);不支持的形态 `C1` 具名拒绝 |
| `ming bridge extract --from ts\|py\|rust 源 --out 目录` | 从 TS JSDoc / Python 注解 / Rust doc 提取 `.mingi` 契约桩;`check --stub` 核对(M3052/M3053) |
| `ming tools [--list] <命令> ...` | 20 个 Ming 自写自举工具统一入口:`patch/edit/diff/diag/wc/tree/find/json/todo/log/rename/organize/certverify/treehash/semver/moltbook/csv2json/csv2xlsx/xnsni/xnopen` |
| `ming lsp` / `ming repl` / `ming init` / `ming version` | 语言服务器(stdio JSON-RPC;诊断/hover/补全/跳转/符号/agent 协议)/ 交互式 REPL / 建项目 / 版本 |

- 退出码:0 成功;1 有诊断或工具失败;101 panic;2 工具链 bug 或 `--strict-wasm` 可见回落(`main -> i64` 可自定义)。
- 资源门禁缺省:`--max-steps` 无上限、`--max-alloc 268435456`、`--max-ms 600000`;超限 M4011 / M4012。`--mem-report`(或 `MING_ALLOC_TRACE=1`,仅 run 与 tools <tool>)向 stderr 输出分配报告(单位=配额单位,`--json` 时一行 JSON;与各引擎自身配额同源,不承诺跨引擎数值相等)。

## 19. 高频诊断码

命名规则:词法 `M1xxx`、语法 `M2xxx`、类型/语义 `M3xxx`、运行时 panic `M4xxx`(exit 101)、警告 `W3xxx`(不阻断)。完整表见 [docs/diagnostics.md](diagnostics.md)。

| 码 | 含义 |
|----|------|
| M2001 | 意外的 token(深嵌套守卫:表达式嵌套 >120 层) |
| M2002 | 缺少期望的 token(常见:缺 `;`、缺 `}`、`==` 写成 `=`) |
| M2008 | 效果参数未知键/非法形态(net 仅 `host`/`scheme`,exec 仅 `allow`,通配仅尾部 `/*` `/**`;非字面量参数 → M2001;fs 模式词法规范化后匹配) |
| M3001 | 名字未定义(带最近似建议)或跨模块不可见 |
| M3002 / M3003 / M3004 / M3009 | 类型不匹配(无隐式转换)/ 无法推断类型(空集合、闭包参数、裸 None——加标注)/ 修改了非 mut 绑定 / 重复定义 |
| M3005 / M3006 / M3008 | 参数个数不符 / 未知字段 / 运算符不支持该操作数 |
| M3007 | match 不穷尽(守卫不算覆盖) |
| M3010 / M3011 | break / continue 在循环外 |
| M3012 | 插值只支持 int/float/bool/str(其他用 `debug(x)`) |
| M3013 | 整数宽度/符号不匹配(用 `as`) |
| M3014 | 条件不是 bool(没有真值化) |
| M3015 / M3016 | 方法不存在 / 同层作用域重复绑定 |
| M3017–M3020 | 缺 return 路径 / 泛型无该操作 / 非法 `as` / str·元组不支持下标 |
| M3022 / M3023 / M3025 / M3026 | 模块不存在 / 缺 main / 循环导入 / for 源不支持 |
| M3027 / M3029 / M3030 | 结构体字面量缺字段 / 未声明的效果 / 未知效果名 |
| M3031–M3034 | const 非常量表达式 / trait-impl 问题 / 类型不能 JSON 序列化 / Join 句柄逃逸 |
| M3040 / M3043 / M3045 | invariant 字段在 impl 外修改 / 契约不纯 / 索引义务可证违反 |
| M3041 / M3042 | 契约静态违反 requires / ensures 可证伪 |
| M3046 / M3048 | unsafe 块外使用指针 / 泛型本地函数不支持 |
| M3049 | Untrusted sink 不匹配(需净化 / 投影 / 改声明) |
| M3050 / M3051 | Untrusted 方法或洗白通道禁止 / Slice 视图逃逸当前块 |
| M3052 / M3053 | 契约桥桩签名失配 / 调用点桩 requires 违反 |
| M3054–M3057 | fs 路径越权 / 参数化效果静态包含失败 / net host·scheme 越权 / exec 命令越权 |
| M3058 / M3059 | async 内调 sync 效果 / async 内调阻塞 net |
| W3101–W3105 | 未使用变量 / 浮点相等 / 不可达代码 / 测试字面量过拟合 / 索引未证明 |
| M4001–M4008 | panic / 溢出 / 索引越界 / 除零 / 栈溢出 / unwrap 失败 / 缺键 / 断言失败 |
| M4010 / M4011 / M4012 | 子任务超时或取消(Err code)/ 分配配额超限 / 时间配额超限 |
| M4013 / M4015 / M4016 / M4017 | FFI 加载失败 / 运行时契约违反 / unsafe 指针仅 C / asm 仅 C |
| M4018 / M4019 / M4022 | async 活跃帧超限(>64)/ 宿主端口缺失 / 宿主端口违约 |
| M4020 / M4024 / M4025 / M4026 | 宿主挂起次数超限 / 嵌套 driver 内挂起 / 在飞未决超限 / 未消费 future 遗留 |
| M5001 | ming.toml 清单错误 |

> 已退役码号(保留不复用,不得再断言发射):M4021(host-vm-only)、M4023(host-multi-pending)、M3047(local-fn-unsupported)。

## 20. 给 AI 的使用纪律

1. **先写后验**:`ming check x.ming --json` 是反馈回路,按 `code + line + hint` 修;`fix` 字段是机器可应用的处方。
2. **不要写保留字**(`trait impl const static async await null` 等),不要模拟其他语言惯用法:没有真值化、`++`、`?:`、异常、类继承、隐式数值提升。
3. **空集合显式标注**:`let v: Vec[T] = [];`、`let m: Map[K, V] = [:];`。
4. **值语义思维**:函数不能改调用方数据;返回新值;深拷贝由语言保证,不需要也不存在引用参数。
5. **错误用 `Result`/`Option` + `?` + `match`**;`unwrap()` 只用于确证不可能失败;先写最小复现再改实现。
6. **副作用写进签名**:`with io, time, fs, ...`;纯函数不加 `with`;碰 fs/net 先想授权模式并配合 `sanitize_path`(fs 授权词法规范化不防符号链接;ADR-038 保持词法模型,P2-3a2a lstat parity 待做)。
7. **外部输入一律 Untrusted**:先净化或投影再进 sink;不要写 `Vec[str]` 的 main 参数,不要用 `json.stringify` 洗白污 Json。
8. **格式交给 `ming fmt --write`**,测试即文档(为每个纯函数写 `test` 块),结构体字符串化实现 `ToStr` 或 `debug(x)`。
