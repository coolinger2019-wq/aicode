# ADR-024: C 后端 fs 发射第二批 = 载体批（P1 6.2 batch 5）

> **状态**:已裁决 go（架构师，2026-11-30；ADR-023 §1/§5 登记后续批兑现，维护者 batch 4 点名的 ADR 内登记切片）。版本 v1.13.0（minor，additive）。
> **来源**:ADR-023 §5"其余 fs 内建的 C 发射(list_dir/remove_dir 系列 = Vec[str] 载体批;copy_file/rename 双路径位)"。
> **关联**:ADR-023（batch 4 先例:ming_res 载体/授权表/ming_fs_authorize/首行纪律全部沿用）。

---

## 1. 范围裁决

| 面 | batch 5（本批） | 登记后续 |
|---|---|---|
| bytes 载体 | write_bytes/append_bytes（Vec[u8] 实参）/read_bytes/read_bytes_range（Result[Untrusted[Vec[u8]],str]） | VecLit[u8] 字面量构造（若 ming_vec 共享路径自然容纳则顺带,否则具名登记） |
| Vec[str] 载体 | list_dir（Result[Vec[Untrusted[str]],str]）——**新 ming_vecs 结构** | Vec[str] 的 mut 操作（push/set）与 for-in（具名拒绝,登记） |
| 目录/删除 | make_dir/remove_file/remove_dir/remove_dir_recursive（Result[bool,str]） | — |
| 双路径位 | copy_file/rename（源、目标两个 authorize 前置,顺序 = interp args[0]→args[1]） | — |
| metadata | **不做**（Untrusted[Json] 载体,C 面无 Json 表示） | Json 载体批（独立裁决） |
| match-on-Result | 不做（消费 = unwrap/`let _ =`,同 batch 4） | 随载体泛化批 |

11 内建全量:write_bytes/append_bytes/read_bytes/read_bytes_range/list_dir/make_dir/remove_file/remove_dir/remove_dir_recursive/copy_file/rename。完成后 cc 的 fail-closed 面只剩 metadata 与 net/proc。

## 2. 载体与运行时设计骨架

1. **Vec[u8] ≡ ming_vec 复用**:元素 long long 承载字节值——len/下标/既有 Vec 机械全复用;read_bytes/read_bytes_range 物化 ming_vec（`ming_fs_read_bytes`/`ming_fs_read_bytes_range`）,write_bytes/append_bytes 序列化时逐元素按 interp `u8VecToFile` 同口径校验(0..255,越界 → Err 消息尽力对齐);read_bytes_range 语义对齐 interp:8MB 上限(超限 → Err,消息含字节数)、start/len 非负、**短读合法**。Untrusted[Vec[u8]] 运行时擦除 ≡ Vec[u8](v0.77 第三载体先例)。
2. **Vec[str] = 新 `ming_vecs { ming_str* d; long long n; long long cap; }`**:CTYPE 新键(命名随实现内部 ty 方案);运行时 `ming_fs_list_dir` 物化(readdirSync 顺序 = readdir 顺序,平台序如实登记不承诺);消费面 MVP = **len() + 下标读(越界 → M4003 首行逐字,消息与 interp Vec 下标同族)** + unwrap/print 透传;Untrusted[str] 元素擦除 ≡ str。**mut/for-in 具名拒绝**(Unsupported → C1 具名,登记后续批)。
3. **授权表复用**:fs_auth_<idx>[] 机制零改动;copy_file/rename 调用点前置**两次** ming_fs_authorize(源、目标,实参源码序)——越权首行与 interp 逐字(interp fsGate 双路径位同序)。
4. **Err 载荷**:Node 形态尽力对齐家族(同 batch 4 诚实登记)——C errno → ming_fs_error 扩动词("readdir"/"mkdir"/"rm"/"rmdir"/"copy"/"rename" 等),**不承诺逐字**;M3054/M4003 门禁消息**承诺逐字**。
5. **资格面零改动**:opts.fsEffects/sigExt4 仅 cc 路径;wasm fs 永不 eligible 不变;非 fs 程序产物逐字节不变(新运行时块按新旗标按需发射——usesFsRead 先例;v58.11 非 fs 指纹锚不受影响)。
6. **零新增 M 码**:M3054/M4003 复用。
7. **独立审查修订(架构师联调批,2026-11-30)**:① MINOR-2 修复——mkdir_p 分隔符游走 = `0x2F(/)` 恒计入 + `0x5C(反斜杠)` 仅 `#ifdef _WIN32`(POSIX 上反斜杠 = 合法文件名字符,Node 同口径;修复前 POSIX `make_dir("a\\b")` 曾游走成两层目录);② **MAJOR-1 登记(不修,点名制候选 = lstat 语义批)**——remove_dir_recursive 的 C 侧 stat+递归**跟随符号链接**,与 Node `rmSync(recursive,force)` 的 lstat 语义分歧(树内 symlink:C 删目标内容 + Err vs Node 摘链接 + Ok;根路径 symlink 同族),`rename` 的 Windows 摘除已存在目标位对文件 symlink 同族;跨平台 lstat 修复(POSIX lstat + Windows REPARSE_POINT 判定)在 win32 本机(无符号链接权限)不可实测——不承诺测过的面不交付;M3054 对请求路径本身的字面前缀授权逐字不变,推荐配合 `std.unstr.sanitize_path`(既有口径);③ vs.get 联调批具名化(不在 MVP 消费面:`C1 不支持该程序形态:Vec[str].get(C 面 MVP 消费面 = len/下标读/unwrap;get 登记载体泛化批,ADR-024)`——未支持形态不落泛型消息)。

## 3. 测试与登记

- §123 C 腿 v123.97+:bytes 回环(write_bytes→read_bytes→len 逐字节;短读 read_bytes_range)、list_dir(单条目目录 len==1 + at(0) 精确——**目录序确定性语料**,多条目 → len 相等 + 成员判定)、make_dir/remove_dir/remove_file/remove_dir_recursive 副作用链(exists 前/后)、copy_file/rename 双路径(授权内 + 源越权 M3054 首行逐字 + 目标越权同)、双引擎对照全覆盖、gcc 缺席优雅跳过(det4 模式)。
- support_matrix:read_bytes_range/list_dir 等行 cc 格 ⛔ C1 → ✅ 真实执行(期望文本实测后校准);metadata 行维持 ⛔。
- 文档:GUIDE §14.3.3(batch 5)/§19 fs 表注记/capabilities 消项/README/plan §4.35/版本三处 v1.13.0。

## 4. 明确不做(登记)

metadata 的 C 发射(Untrusted[Json] 载体批)、Vec[str] mut/for-in、VecLit[u8] 字面量(除非 ming_vec 共享路径自然容纳)、match-on-Result 语句、net 的 C 发射(独立 ADR,点名制)、Err 消息逐字(平台形态,尽力对齐)。
