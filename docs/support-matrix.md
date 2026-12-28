# Ming 支持矩阵(语言形态 × 后端;机器可验证)

> 本表由 `tests/support_matrix/run.mjs` 程序化生成——**每一格都是该后端实际执行一次探针程序得出的判定**;
> 期望值钉死在 harness 的 EXP 表内,harness 逐格比对,期望 ≠ 实际 → exit 1(实现的任何行为漂移都会让矩阵变红)。
> 人只读此文档;矩阵变更必须同步探针与 EXP 表(plan §4.15 T4.3 验收:矩阵与探针 100% 一致)。
>
> **与 GUIDE / capabilities 的关系**:`docs/capabilities.md` 是"能力"粗粒度(59 行,✅/🟡/❌ 三态,42✅ 14🟡 3❌);
> `GUIDE.md` 是用户手册语义说明;**本表是"具体语言形态 × 具体后端执行路径"的细粒度事实表**,只追求诚实,不追求追平。
>
> **判定口径**:
> - ✅ 正常 —— 退出码 0、stdout 与期望逐字一致、stderr 为空;
> - ⛔ 具名拒绝 —— 编译/检查期拒绝(退出码 1),首行诊断含表中码与原因(检查器 M 码、C1 资格拒绝、build 失败诊断);
> - ☠️ panic —— 运行时 panic(退出码 101),stderr 首行含表中 M 码与消息;
> - ↩️ 前缀(仅 AOT 列)—— `ming build` 对该形态具名回退源码模式(dist 无字节码;stderr 有"AOT 不可用"提示,非静默),dist 实际运行结果如实展示;
> - 统计口径:↩️ 为 ✅ 的子集(回退格同时计入 ✅),格数相加 > 总格数;探针 13(asm)使用 bswap 指令(x86-64)——CI runner 非该架构时该格如实报红;
> - – 跳过 —— cc 列无编译器时整列跳过(AOT 列当前无跳过形态)。
>
> 每格只标最短原因;逐形态完整说明(含 cc 拒绝原文与 AOT 回退口径)见表格下方的"逐形态说明"。探针源程序见 `tests/support_matrix/run.mjs` 的 PROBES 表。

**生成时间**:2026-12-29(harness 实测;重新生成:`node tests/support_matrix/run.mjs --write`)
**Ming**:v1.27.3 · Node v24.11.0 · win32-x64 · cc 腿:C:/w64devkit/bin/gcc.exe

| # | 语言形态 | tree | VM(--no-wasm) | VM+wasm(默认) | cc(C 后端) | AOT dist(ming build) |
|---|---------|:----:|:-------------:|:--------------:|:-----------:|:---------------------:|
| 01 | 整数 BIN 溢出(i32 后缀) | ☠️ M4002 | ☠️ M4002 | ☠️ M4002 | ⛔ C1 | ☠️ M4002 |
| 02 | 整数 BIN 溢出(u64 后缀) | ☠️ M4002 | ☠️ M4002 | ☠️ M4002 | ☠️ M4002 | ☠️ M4002 |
| 03 | BIND 归一窄型溢出(i32 槽) | ☠️ M4002 | ☠️ M4002 | ☠️ M4002 | ⛔ C1 | ☠️ M4002 |
| 04 | 无后缀字面量超 i64 进 u64 槽 | ✅ | ✅ | ✅ | ✅ | ✅ |
| 05 | tree ctor 作值(held ctor 调用) | ✅ | ✅ | ✅ | ⛔ C1 | ✅ |
| 06 | struct 跨构造点相等 | ✅ | ✅ | ✅ | ⛔ C1 | ✅ |
| 07 | enum 跨构造点相等 | ✅ | ✅ | ✅ | ⛔ C1 | ✅ |
| 08 | 元组模式绑定归一 | ✅ | ✅ | ✅ | ⛔ C1 | ✅ |
| 09 | 闭包捕获调用 | ✅ | ✅ | ✅ | ⛔ C1 | ↩️ ✅ |
| 10 | 本地函数递归 | ✅ | ✅ | ✅ | ⛔ C1 | ✅ |
| 11 | match 守卫臂 | ✅ | ✅ | ✅ | ⛔ C1 | ✅ |
| 12 | unsafe 块(Ptr 内存读写) | ☠️ M4016 | ☠️ M4016 | ☠️ M4016 | ✅ | ↩️ ☠️ M4016 |
| 13 | asm 块(bswap 确定性形态) | ☠️ M4017 | ☠️ M4017 | ☠️ M4017 | ✅ | ↩️ ☠️ M4017 |
| 14 | eval builtin(运行时编译执行) | ✅ | ✅ | ✅ | ⛔ C1 | ↩️ ✅ |
| 15 | spawn/join(结构化并发) | ✅ | ✅ | ✅ | ⛔ C1 | ↩️ ✅ |
| 16 | 窄型算术 fits 门(i8 溢出) | ☠️ M4002 | ☠️ M4002 | ☠️ M4002 | ⛔ C1 | ☠️ M4002 |
| 17 | 污点 sink M3049(污进净槽) | ⛔ M3049 | ⛔ M3049 | ⛔ M3049 | ⛔ M3049 | ⛔ M3049 |
| 18 | Slice 视图逃逸 M3051 | ⛔ M3051 | ⛔ M3051 | ⛔ M3051 | ⛔ M3051 | ⛔ M3051 |
| 19 | read_bytes_range(最小流式范围读) | ✅ | ✅ | ✅ | ✅ | ✅ |
| 20 | 字符串插值 | ✅ | ✅ | ✅ | ✅ | ✅ |
| 21 | 泛型 impl 方法(ToStr) | ✅ | ✅ | ✅ | ⛔ C1 | ↩️ ✅ |
| 22 | async/await(async v1) | ✅ | ✅ | ✅ | ⛔ C1 | ↩️ ✅ |
| 23 | host fn 声明位(未调用) | ✅ | ✅ | ✅ | ⛔ C1 | ↩️ ✅ |
| 24 | Map.add/remove(Set-on-Map) | ✅ | ✅ | ✅ | ⛔ C1 | ✅ |
| 25 | Vec[str] 构造/push/join | ✅ | ✅ | ✅ | ✅ | ✅ |
| 26 | C str 方法 + for-in 调用表达式(bench #4 词频通路) | ✅ | ✅ | ✅ | ✅ | ✅ |

## 逐形态说明

- **01 整数 BIN 溢出(i32 后缀)** —— 窄型后缀算术溢出;cc 资格拒绝(i32 绑定 let 推导 null),AOT 字节码 M4002
- **02 整数 BIN 溢出(u64 后缀)** —— u64 fits 门四引擎一致;cc 真实执行也 panic M4002(C 侧同模板)
- **03 BIND 归一窄型溢出(i32 槽)** —— 绑定归一 panic 位置 = 绑定名 token(v0.90 3:9 统一);cc 资格拒绝
- **04 无后缀字面量超 i64 进 u64 槽** —— 2^63 与 u64max 无后缀字面量绑定 u64 槽;五列全通过
- **05 tree ctor 作值(held ctor 调用)** —— let c = E.A; c(250) + Option.Some 部分构造器(v0.90 tree 对齐 VM)
- **06 struct 跨构造点相等** —— #73:v0.90 起异构造点同类型 struct 值相等判定正确(AOT 含)
- **07 enum 跨构造点相等** —— #73 同族:enum 同构造 true / 不同载荷 false / 无载荷变体 true
- **08 元组模式绑定归一** —— let (a, b) = (1, 2) + 窄型注解 (u8, u8);cc 拒绝元组 let 形式
- **09 闭包捕获调用** —— lambda 捕获外层局部并调用(形参需类型标注,推断缺失 M3003);cc 不支持闭包;AOT 具名回退源码(闭包缺签名)
- **10 本地函数递归** —— 块级 fn 自递归(v0.59 #44 恢复);cc 不支持本地函数(C1 语句 FnStmt)
- **11 match 守卫臂** —— Rust 风格 `模式 if 条件 => 值`;cc 仅整数字面量臂(C1)
- **12 unsafe 块(Ptr 内存读写)** —— tree/VM M4016 具名拒绝;cc 真实执行(alloc/store/load/free);AOT 回退源码后同 M4016
- **13 asm 块(bswap 确定性形态)** —— tree/VM M4017 具名回落;cc 经 __asm__ volatile 真实执行;AOT 回退源码后同 M4017
- **14 eval builtin(运行时编译执行)** —— with eval 门禁;内层恒 tree;cc 发射期拒绝;AOT 具名回退源码后可用(输出末尾多一空行 = 外层 print 补的换行)
- **15 spawn/join(结构化并发)** —— worker 隔离 + join Result;sync 形态 AOT 具名回退源码后可用
- **16 窄型算术 fits 门(i8 溢出)** —— v0.85 fits 门:127i8+1i8 运行时 M4002(非静默回绕);cc 拒绝窄型打印
- **17 污点 sink M3049(污进净槽)** —— Untrusted[str] 直传净 str 槽 → 检查期 M3049;五列同拒(check 先于引擎)
- **18 Slice 视图逃逸 M3051** —— Slice[u8] 块内线性:跨函数返回视图 → 编译期 M3051;五列同拒
- **19 read_bytes_range(最小流式范围读)** —— v0.86 S1:范围读 + 短读合法(读 2 字节);AOT 真字节码可用。v1.13.0(batch 5)校准:消费形态 match-on-Result → unwrap(ADR-024 §1:C 消费 = unwrap/`let _ =`,match-on-Result 登记不做)、写盘设置位 write_bytes+to_bytes → write_file(语料收敛到 ADR 已承诺发射形态——write_file=ADR-023 §2、read_bytes_range=ADR-024 §1,不再依赖 Vec[u8] 构造位/str.to_bytes),probe 主旨(范围读+短读)不变
- **20 字符串插值** —— 数值段插值;cc 不支持插值串(C1, GUIDE C 面已声明)
- **21 泛型 impl 方法(ToStr)** —— 泛型 struct + bound trait impl;泛型形态 AOT 具名回退源码后可用
- **22 async/await(async v1)** —— async fn + await + with async(ADR-029):tree/VM 真实执行;wasm 默认回落 VM 输出一致(strict 才 exit 2);cc 发射期 C1;AOT 具名回退源码模式
- **23 host fn 声明位(未调用)** —— host fn 声明(ADR-030):仅声明不调用时 tree/VM 无需 --host 即可运行;wasm 默认回落 VM(strict 声明位 exit 2);cc 发射期 C1;AOT 因 host 签名自带 async 效果具名回退源码模式
- **24 Map.add/remove(Set-on-Map)** —— v1.27.3 P2-4a Set-on-Map 便利 mut 方法:tree/VM 执行;wasm 默认形状不资格回落 VM;cc 在 Map[str,bool] 标注处 C1 具名拒绝(调用前);AOT 真字节码可用
- **25 Vec[str] 构造/push/join** —— P2-2b 局部 Vec[str] 进入 C 静态子集(空/非空字面量、push、join),P4-A1a 补齐 get/pop(Option[str] 载体)/for-in/下标赋值/函数签名/mut 深拷贝(仍余 contains/reverse 等其余方法、for-in 循环体重赋值迭代变量 C1 具名拒绝):tree/VM(默认 wasm 形状不资格回落 VM)执行;cc --emit-c 发射 ming_vecs_*/ming_opts(需 gcc 编译运行,缺失自动跳列);AOT 真字节码可用
- **26 C str 方法 + for-in 调用表达式(bench #4 词频通路)** —— P4-A1b:str.split(非空字面量)/chars/parse_i64/to_upper/to_lower(ASCII 字面量)+ for-in <call expr> 进入 C 静态子集;tree/VM/cc/AOT 全通过(空白分隔符/Unicode 码点/Result[i64,str] 载体重用)

## 覆盖统计

共 26 形态 × 5 列 = 130 格:✅ 正常 79 · ⛔ 具名拒绝 26 · ☠️ panic 25 · ↩️ AOT 回退源码 8 · – 跳过 0。

