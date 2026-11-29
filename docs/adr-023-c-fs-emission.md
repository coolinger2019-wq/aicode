# ADR-023: C 后端真实 fs 发射 MVP + scheme 参数（P1 6.2 batch 4）

> **状态**:**已裁决 go（架构师，2026-11-29，维护者点名）**。版本 v1.12.0（minor）。
> **来源**:维护者点名"P1 6.2 的尾巴：真实 C fs/net 发射 + scheme 参数补全"；plan §4.32/§4.33 登记。
> **关联**:ADR-021/022（参数化效果先例）、cbackend 既有基建（ming_res Result 载体 + ming_res_unwrap 运行时、Untrusted 运行时擦除 annoTarget、ming_str 全套、ming_vec）。

---

## 1. 范围裁决（MVP 切片）

| 面 | batch 4（本批） | 登记后续 |
|---|---|---|
| C fs 发射 | read_file/write_file/append_file/exists/is_dir 五内建 | list_dir/remove_dir 系列（需 Vec[str] 载体）、copy_file/rename |
| Result 载体 | Result[str,str]/Result[bool,str]（ming_res 泛化 str 载荷） | Result 泛型全形式 |
| net C 发射 | **不做**（C 内 net = HTTP 客户端实现，独立工程；C 侧 net 调用维持 fail-closed 具名门） | 独立 ADR |
| scheme 参数 | **做**（interp 侧 netGate 检查——C 不发射 net 故 scheme 仅 interp 面生效，如实登记） | — |
| match 语句(Result) | 不做（unwrap/expect/let 丢弃路径优先；match-on-Result 登记） | 随载体泛化批 |

## 2. C fs 发射设计骨架

1. **资格面**:`effectOk` 扩展——fs 加入白名单**仅当** cbackend run 以"fs 强制已实现"旗标启用（新增 opts.fsEffects=true,由 cbackend run 设定;wasm 侧 analyze 不受影响——wasm 的 effectOk 白名单不变,fs 函数在 wasm 永不 eligible 的现状保持）。
2. **运行时辅助**(C runtime preamble 一次性生成):`ming_fs_read_file(const char* path) → ming_res`(Ok=ming_str/Err=ming_str)、`ming_fs_write_file(path, ming_str content) → ming_res`(bool 载荷)、`ming_fs_append_file`、`ming_fs_exists(path) → long long`、`ming_fs_is_dir(path) → long long`——实现直包 C stdio(fopen/fread/fwrite/ fseek),8MB 上限对齐 interp(read 超 8MB 截断?——**对齐 interp read_file 语义:无上限**[v0.86 诚实修正:read_file 无 8MB 上限],错误→Err)。
3. **授权表**:每带参 fn 生成 `static const char* fs_auth_<idx>[]` + 计数;**匹配函数严格复刻 interp `fsPatternMatch`**(三形态公式逐行对照,同一路径×模式矩阵与 interp 全等——测试基准);调用点前置 `ming_fs_authorize(fnIdx, path)` → 不匹配 `fprintf(stderr, "M3054 首行逐字\n"); exit(101);`(C 侧首行纪律)。裸 fs fn 零检查零表。
4. **Untrusted[str]**:运行时擦除 ≡ str——fs 调用实参按 str 走(annoTarget 既有穿透),无新载体。
5. **丢弃路径**:`let _ = <fs 调用>`(Result 不消费)= ming_res 值绑定后弃——合法;unwrap/expect 走 ming_res_unwrap 泛化(str 载荷变体)。

## 3. scheme 参数裁决(ADR-022 §1 登记候选兑现)

- 语法:`with net(host = "h", scheme = "https")` —— scheme 键放行,值 = 字符串字面量;多 scheme = 并集。
- 语义:net 授权分域细化——host ∈ 授权集 **且**（无 scheme 授权 ∨ URL scheme ∈ scheme 授权集）才放行;M3056 消息含 scheme 信息(请求 scheme/授权 scheme 集)。
- 存储:effectParams Map 增键 `net-scheme`(string[]);wire/validation 按既有域泛化自然容纳;运行时 netGate 读双键。
- C 面:不适用(net 不发射,如实登记)。

## 4. 测试与登记

- C 腿:五内建 × (授权内/越权 M3054 首行逐字 + exit 101)/裸 fs 产物零校准/与 interp 同路径×模式矩阵全等/Result 丢弃与 unwrap 两路径/Untrusted 实参穿透。
- interp 面(scheme):三形态(https 命中/http 越权 M3056/无 scheme 任意 scheme 放行)。
- 诊断:零新增码(M3054/M3056 复用);scheme 语义进 GUIDE/M3056 hint。

## 5. 明确不做(登记)

list_dir/remove_dir/copy_file/rename 的 C 发射(Vec[str] 载体批)、net 的 C 发射(独立 ADR)、match-on-Result 语句、scheme 通配、Windows 路径分隔符特判(按字面前缀语义,C 侧与 interp 同口径)。
