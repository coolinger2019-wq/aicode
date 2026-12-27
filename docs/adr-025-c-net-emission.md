# ADR-025: C 后端 net 发射 MVP = net.http_get（P1 6.2 batch 6）

> **状态**:已裁决 go（架构师，2026-11-30；维护者点名弧线"真实 C fs/net 发射"的剩余半边，ADR-023 §1"独立 ADR"兑现）。版本 v1.14.0（minor，additive）。
> **来源**:维护者"P1 6.2 的尾巴：真实 C fs/net 发射（需独立 ADR，资格面/载体面是 C4 量级但价值明确——C 后端是四引擎里唯一还没接入效果强制面的）"。
> **关联**:ADR-023/024（fs 先例:授权表/首行纪律/按需旗标/-lm 全沿用）；ADR-022（M3056 语义单一事实 = interp netGate）。

---

## 1. 范围裁决（MVP 切片）

| 面 | batch 6（本批） | 登记后续 |
|---|---|---|
| net 内建 | **仅 `net.http_get`**（返回 `Result[(i64, Untrusted[str]), str]`——(status, body) 元组） | http_request/http_request_opts（需 Json/Map 载体 = 载体泛化批）、serve（C 面服务端 = 独立裁决） |
| 传输 | **http:// 明文**:POSIX socket + winsock2（`#ifdef` 分派）+ HTTP/1.1 GET 手写解析 | **https:// 的 TLS = 不做**(零第三方依赖纪律下 TLS 不可信自研——见 §2.4) |
| 强制面 | M3056 C 腿前置(连接前):net_auth 授权表 + urlHostOf/urlSchemeOf 镜像 + 首行逐字 exit 101 | — |
| 元组载体 | 新 `ming_hs { long long status; ming_str body; }` + Result 变体 `ming_res_hs { ok; status; body; e }`(**扁平特化,无指针**) | 通用元组表示(载体泛化批) |
| 模式面 | let 二元 PTuple 解构 `(a, b) = expr`(消费 http_get 的最小语言面) | match-on-Result(载体泛化批)、三元组/嵌套模式 |

## 2. 设计骨架

1. **资格面**:`opts.netEffects` 仅 cc 路径(fsEffects 同款旗标;wasm 的 net 永不 eligible 现状不变)。
2. **授权表**:`net_auth_<idx>[]`(host 集)+ `net_scheme_<idx>[]`(scheme 集,可选)——M3055 静态包含已由 checker 保证;**调用点前置 `ming_net_authorize(url)`**:urlHostOf 切片(`://` 后至首个 `/`、`?`、`#` 的 authority;`@` userinfo fail-closed;首个 `:` 前为 host,端口不进授权)+ scheme 检查(声明 scheme 键时)——host/scheme 比较 ASCII 大小写不敏感(P2-3e,2026-12-27 修订:对齐 interp netGate;`ming_net_get` scheme 判定同步大小写不敏感,`HTTP://` 不再误落"仅 http 明文"Err)——消息与 interp netGate 逐字、exit 101;裸 net = 零表零检查。
3. **运行时**(`ming_net_get`):socket/connect/send/recv(POSIX)+ WSAStartup/winsock2(win32,编译旗标条件追加 `-lws2_32`);HTTP/1.1 `GET path HTTP/1.1\r\nHost: ...\r\nConnection: close\r\n\r\n`;响应解析 = 状态行 + 头部(至 `\r\n\r\n`)+ body;**8MB 上限**(对齐 interp CAP,超限 → Err"响应超过 8MB 上限(…字节)")——**尽力对齐家族,不承诺逐字**;**35s 默认超时**(SO_RCVTIMEO/SO_SNDTIMEO 对齐 interp 35000ms——Err"请求超时(35s): …"形态尽力对齐;**connect 阻塞容忍——独立审查 M-2 以实现为准回校:ADR 原拟"非阻塞"未实现,对丢 SYN 主机 C 腿挂起分钟级(TCP 重试)vs 树/VM 35s Err,登记;超时(数据面)路径 35s 上限有界**);**无代理**(interp 经 Node fetch 吃环境代理变量——C 直连,差异如实登记);**无重定向跟随**(3xx 响应体原样 Ok 返回,树/VM fetch 自动跟随——**引擎能力差,如实登记**);**https:// → Err 具名**(消息注明"C 腿无 TLS;https 用 tree/VM 引擎或改 http 明文"——Err 载荷而非 panic,与 Result 错误模型一致;树/VM https 成功时的三引擎值差 = 引擎能力面,如实登记)。**连接 host 切片边界(登记)**:P2-3e 仅对齐授权门(`ming_net_url_host` 按 authority 止于 `/`、`?`、`#`);`ming_net_get` 连接侧仍按 `/?:` 终止取 host(不含 `#`)——当 `#` 出现在 host/端口之前时,授权门按 `#` 截断放行后连接侧把含 `#` 的整串当作 host → DNS 失败 Err(fail-closed,无授权绕过);裸 net 同旧行为,保留为 C 腿能力边界(不随授权门 parity 扩面)。
4. **污点**:body 出向 = Untrusted[str] 运行时擦除 ≡ str(既有穿透);print(body) 透传合法(v0.77 出向透传先例)。
5. **求值序**:url 实参物化 → authorize → 请求(#90 纪律)。
6. **产物零校准**:非 net 程序逐字节不变(net 运行时/授权表按 `usesFsNet` 类旗标按需发射;v58.11/批次 4/5 锚不动);winsock 启动代码仅 win32 路径。
7. **零新增 M 码**:M3056 复用;Err 尽力对齐。
8. **独立审查修订(架构师联调批,2026-11-30)**:① **B-1 修复**——发送失败 Err 路径的三元共享格式串(非超时支 %s 吃到 (int)url.n = UB/SIGSEGV)拆两支格式/实参逐位配对;send 失败专路径无确定性负例(accept-即-RST 时序竞争),以同族格式配对审查验证;② **M-1 修复**——hs/rhs 载体的 ==/!= 具名拒绝(emitCond 与 emitExpr 双位;曾落裸 struct 比较 = gcc 硬错;v123.127);③ **M-3 修复**——ming_net_get 入口对 URL 含 CR/LF/NUL 具名 Err(header 注入面/tree-VM 剥除分歧安全化;v123.128,双引擎输出差 = 登记分歧);④ n-4 端口位数守卫(dn <= 5 提前停,防溢出 UB);⑤ n-1 scheme 命中旗标改名(shit → shok,生成代码专业性);⑥ 登记不修:WSAStartup 无配对 cleanup(进程退出回收,CLI 无害)、chunked/gzip 不解码与 1xx 当最终态(原始组帧泄入 body,引擎能力差)、connect 无超时(仅数据面 35s)、响应缓冲倍增中间缓冲不回收(分配不回收家族口径)、超时(数据面)路径缺确定性测试(35s 等待 = 套件时长敏感,登记缺测)。

## 3. 测试与登记

- §123 C 腿:本地回环 Node echo 服务(§26/§123 既有 127.0.0.1 模式,零外网)——GET 命中(body 逐字节双引擎)/非 200 状态码(Ok 元组 status 逐字)/连接拒绝(Err 双引擎形态)/超时形态(服务端 hold;时长敏感 → 容忍断言)/授权内 host/越权 M3056 首行逐字(含 scheme 信息段)/URL 解析失败 fail-closed/https → Err 具名/let (s, b) 解构消费/`let _` 丢弃。
- support_matrix:http 相关行 cc 格 ⛔ → ✅(回环语料,期望先行同 batch 5 先例;https 分歧注记)。
- 文档:GUIDE §14.3.4(batch 6)/§24/capabilities/README 三语/AGENTS/plan §4.36/版本三处 v1.14.0。

## 4. 明确不做(登记)

https 的 TLS(零依赖纪律;若未来裁决走系统 libssl = 独立 ADR)、代理环境变量支持、重定向跟随、http_request/serve 的 C 面(Json/服务端 = 独立裁决)、通用元组表示、match-on-Result、IPv6 字面主机(URL 切片 MVP 按 `:` 截断与 interp 同口径——interp 同限制,非本批新增)。
