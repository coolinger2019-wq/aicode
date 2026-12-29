# Ming(明)使用指南

**版本:v1.27.4** · **v1.27.4 P4 性能/内存/体积 + Phase A（A1a/A1b/A2/A3a/A3b）+ Phase B M1 实验原型(§145/§161/§166;总 2938;详见修订记录)** · **v1.27.3 P1–P3 批次(2026-12-28):CI 基建 + 安全/元数据加固 + C 扩面 + 分发/编辑器/ADR 裁决 + 真实 CI 修复(§161–§166;总 2910;详见修订记录)** · **v1.27.2 P0 批次(2026-12-27):R2 Map 整数键类型保真 + #77 模块 const 分配计费对齐 + 已知缺陷机器可读台账 + 文档/治理门禁(§158–§160;总 2840;详见修订记录)** · **v1.27.1 累积发布(2026-12-19):N-1 安全修复(重定向逐跳复核)+ 契约覆盖率/外部证明验证 + C 资格扩面 + `ming build --target native` 静态子集 AOT(§150–§154;详见修订记录)** · **v1.27.0 对照 Rattle 的三项(2026-12-19):威胁模型 `docs/threat-model.md` + Agent Skill `skills/ming/SKILL.md` + `ming check --verdict [--verdict-out]` 裁决工件(`src/verdict.js`,§149 36 条;零语言语义变更、零新增诊断码;详见修订记录)** · **v1.26.0 tree 真挂起 = 求值器生成器化(ADR-033 第二步,M4021 退役:tree 下 `await host_fn()` 不再报 M4021,真挂起+恢复与 VM 同协议;14 方法 → `function*`/97 个 `yield*`/14 处箭头回调改写为显式 `for`,`runMain` 改驱动器(`#pump`);挂起形状 = ADR-032 模型——`callHostPortTree` 遇 thenable 只建句柄返回、挂起点在 `Await`、`deepCopy` 对 `hostfuture` 按身份放行(复制会让变量停在 pending 而表里那个已 value → 静默挂死);边界适配器 S6b(`genOfValue`+`driveTreeGen`,挂起即 M4024 且先 `gen.return()` 清理 `finally`)落点 6 处跨 3 文件(vm 4 + compiler 编译期常量求值 + repl),A11 锁扫全仓库;禁区 `dispatchDepth` 唯一守卫位 = `callMethod`;审查 MAJOR-1 修掉 tree 缺 M4020 的 fail-open;`sort_by` 改稳定归并(非一致比较器元素序变化已登记);用户可见变化两处:`--tree --host` 真挂起/方法体直接 `await` M4021 → M4024;§132 9 + §133 29 check;2224 项全绿)** · **v1.25.1 宿主 Future 核心下沉 + §133 语料 + 判据两轮校准(行为中性:hostRejectMessage/hostPendings 初始化/hostReadyValue/checkAbandonedHostFutures/hostPendingLimit/hostReservePending 下沉基类 Interp,vm.js 净 −99 行;最关键不变量 = reqId 领取位不能搬——同步端口也吃号;两轮独立审查推翻设计:callbackDepth → dispatchDepth(唯一守卫位 callMethod),§7 委派源三处 → 四处;新增 v132.8/v132.9 源码级静态锁;2192 → 2194 项全绿)** · **v1.25.0 ADR-033 = tree 生成器化的挂起形状与驱动器契约(纯设计,src/ 零改动;S1–S8 裁决:挂起请求 = VM pauseReason 逐字同构/归一化留引擎侧/`runMain` 保持普通函数+内部 pump/禁区口径不变(M4024 同码同文)/M4021 退役;ADR 数字被清单纠错:15/98 → 14 生成器+97 键;原子性结论 = 没有可运行的中间点,一次原子 diff,故判据必须先建;2192 项不变)** · **v1.24.0 tree 生成器化第一步 = 等价性骨架(判据先行,src/interp.js 零改动;实测 15 个携带续延方法/98 个必须 `yield*` 调用点/14 处箭头回调须改写为显式 for/65 叶子/别名引用 0;三面判据 = 清单锁 tests/tree_gen_inventory.json + 运行时 generator 泄漏探针 + 差分/挂起序列接口预留;4 条证伪全实证红;§132 7 条;2192 项全绿)** · **v1.23.0 多挂起点(ADR-032:hostPending 单句柄 → hostPendings Map[reqId, handle] + 句柄显式三态 pending/value/error;resumeWith(value, reqId) 按 reqId 注入;驱动 Promise.race 所有在飞 promise,只标记不注入(注入必须在正被 await 的时刻,否则推错栈位);收益是延迟重叠不是并发;M4023 退役码号保留;新增 M4025[host-pending-limit](上限 256)/M4026[host-future-abandoned];§131 新 11 条;2185 项全绿)** · **v1.22.0 tree 支持同步宿主(ADR-031:拒绝面从「声明位」窄化为「真正的挂起点」——端口返回已就绪值时 tree 真实执行,与 VM 整段 stderr 逐字相同(M4019/M4022/M4002);只有未决 Promise(thenable)才 M4021(新文本,span=调用点);能力线性质变更 = 静态判据 → 动态判据(同一程序能否在 tree 跑取决于宿主是否同步,已登记);§130 新 15 条;2171 项全绿)** · **v1.21.1 CI 矩阵修复(v124.9 browser_auto_cdp 冒烟补 Node ≥ 22 守卫——CDP 需全局 WebSocket,CI 矩阵含 node 18/20 且 runner 预装 Chrome,原守卫只判有无浏览器 → CI #181/#182 唯一红点;改按环境前提具名跳过,不伪绿不假红;删 WebSocket 跑全量 = 2153 通过/0 失败)** · **v1.21.0 宿主 Future 桥(ADR-027 §7.3 第 4 项 = host fn 声明 + `--host` 驱动 + OP.HOSTCALL/OP.AWAIT,v1 第一次真实挂起/恢复——零重放(ip 越过 AWAIT,每挂起点宿主恰调用 1 次、reqId 唯一);单挂起点 M4023、上限 100000 M4020;六条码 M4019-M4024;tree 从「真实执行 async」降级为「拒绝 host fn」(M4021,引擎矩阵第一个 async 相关树/VM 能力差);wasm/C 具名拒绝、AOT 源码模式;fmt P1 修复(曾整行删除 host fn 声明);§129 26 条;2153 项全绿)** · **v1.20.0 async v1 语言面最小切片(async fn/await/with async(第 15 效果)+ Future[T](运行期擦除,await 恒等,零新 opcode);tree 与 VM 都真实执行(v1 无真实挂起 → 输出 ≡ 同构同步程序);wasm strict exit 2 具名/C 发射期拒绝/AOT 回退源码模式(M4018 在产物中无法生效);三条码 M3058/M3059/M4018(活跃 async 帧 > 64,63/64 通过 65 失败);实施期修两个双引擎分歧(`?` 未穿透 Future、struct 字段位漏判)与 fmt 静默丢 async;§128 26 条;2124 项全绿)** · **v1.19.0 ADR-028 VM 蹦床化落地(帧流从 JS 调用栈搬进数据栈:帧深 1..6 全部可暂停/恢复 432/432(原 0/366);授权栈迁入帧记录(压帧即推授权,杜绝 fail-open);异常展开一次性截断到 driver 入口 base;嵌套 driver 具名拒绝;AOT 字节码产物逐字节不变;调用开销 −5.0%/−6.0%;§126 6 条 + §127 3 条护栏;2098 项全绿)** · **v1.18.0 VM 返回式暂停点 spike(ADR-027 §7.6.2:pauseAtStep opt-in,execLoop 返回哨兵而非抛异常;状态存活 432/432(v1 为 0);帧深 1 暂停/恢复 66/66 逐字一致,帧深 ≥2 全不一致 → 蹦床化升格为已证必要项;§126 5 条;2094 项全绿)** · **v1.17.1 ALL_PROXY 兜底(修正两路径不同口径;优先级 HTTPS_PROXY/HTTP_PROXY > ALL_PROXY)+ runMing 剥离代理变量(测试可复现)+ ADR-027 §7.2 四条裁决入库 + §7.6.1 暂停-恢复探针(当前架构 no-go:需返回式暂停点 + 蹦床化);design.md §4.1 能力边界三分 + plan §12 轨道划分;2089 项全绿)** · **v1.17.0 net 出站代理(env 驱动 HTTPS_PROXY/HTTP_PROXY/NO_PROXY,零 API 面变更——CONNECT 隧道复用 Node HTTP/1.1 客户端;无代理时保持原生 fetch 逐字节不变;Basic 代理认证/手动重定向 ≤6 跳/NO_PROXY 三形态;§125 5 条离线回归;2089 项全绿)** · **v1.16.0 无头浏览器能力增强(actionability 自动等待四层检查(存在/可见/稳定/可接收事件)+ dblclick 真双击(clickCount 2)+ 常驻池 pool.mjs(--plans/--plan-dir/--pool-size 默认 1 上限 8,page 复用)+ 三处缺陷修复(xlsx 有效数字合计闸门/XML 非法码点过滤/DevToolsActivePort EBUSY 竞态)+ JSDoc+tsc 类型检查(tsconfig + scripts/typecheck.mjs,0 错误);2084 项全绿)** · **v1.15.1 无头浏览器工具链收口(ADR-026:驱动 1897 行 → 入口 445 行 + 6 模块,入口路径/CLI/28 动作/退出码/错误路径逐字节不变;§124 回归分节 9 check 首次进门槛;xlsx 15 位有效数字闸门 + CJK 显示宽度列宽;2084 项全绿)** · **v1.15.0 无头浏览器工具链(examples/browser_auto_cdp.mjs CDP 驱动 28 动作 + browser_auto.ming/browser_auto_batch.ming 编排 + tools/csv2json(#19)/csv2xlsx(#20) + docs/browser-automation.md;滚动判停改「连续 N 轮接口计数不增」;xlsx 数值列 <v> + styles.xml;三条硬约束:无 async → 异步边界落进程边界、无 WebSocket → CDP 外置、污点代数禁整块字节搬运;既有 2069 项未受影响)** · **v1.14.0 P1 6.2 batch 6 = C 后端 net 发射 MVP = net.http_get(ADR-025:仅 `net.http_get` 真实发射——返回 `Result[(i64, Untrusted[str]), str]` = (status, body) 元组;载体新 `ming_hs`/`ming_res_hs` 扁平特化(无指针),消费 MVP = let 二元解构 `(a, b) = expr`;http:// 明文 = POSIX socket + winsock2(`#ifdef` 分派)+ HTTP/1.1 GET 手写解析,win32 编译旗标条件追加 `-lws2_32`;M3056 C 面前置强制——逐函数授权表 `net_auth_<idx>[]`(+ 可选 scheme 表)+ 调用点前置 `ming_net_authorize(url)`,连接前强制,消息与 interp 逐字、exit 101,裸 net = 零表零检查;8MB 响应上限/35s 默认超时尽力对齐家族,不承诺逐字;引擎能力差如实登记——无重定向跟随(3xx 响应体原样 Ok 返回)/无代理(C 直连)/https 无 TLS = Err 具名;serve 与 http_request/http_request_opts 仍具名拒绝;非 net 程序 C 产物逐字节不变,零新增 M 码);§123 +15 check(v123.114–126 + 审查轮 v123.127/128);2084 项全绿** · **v1.13.0 P1 6.2 batch 5 = C 后端 fs 发射第二批 = 载体批(ADR-024:11 内建 write_bytes/append_bytes/read_bytes/read_bytes_range/list_dir/make_dir/remove_file/remove_dir/remove_dir_recursive/copy_file/rename 真实发射——ming_fs_* 运行时/逐函数授权表/ming_fs_authorize 全复用;载体面 Vec[u8] ≡ ming_vec 复用(Untrusted[Vec[u8]] 运行时擦除 ≡ Vec[u8])+ Vec[str] 新 ming_vecs 结构;消费面 MVP = len + 下标读(越界 M4003 首行逐字)+ unwrap/print 透传,Vec[str] mut(push/set)·for-in 具名拒绝;copy_file/rename 双 authorize(源、目标实参源码序,越权 M3054 首行逐字 exit 101);Err 消息尽力对齐不承诺逐字(M3054/M4003 承诺逐字);metadata 仍具名拒绝(载体泛化批);match-on-Result 仍不做;资格面零改动,零新增 M 码);§123 +17 check(v123.97–113 + 校准 v123.41/45 转钉死模板);2054 项全绿** · **v1.12.0 P1 6.2 batch 4 = C 后端 fs 真实发射 MVP(read_file/write_file/append_file/exists/is_dir 直包 C stdio:ming_fs_* 运行时 + 逐函数授权表(fs_auth_<idx>[],同集共享一表)+ ming_fs_match 严格复刻 interp fsPatternMatch 三形态 + ming_fs_authorize 前置 M3054 强制——stderr 首行与 interp 逐字、exit 101;ming_res 泛化 str/bool 载荷(Result[str,str]/Result[bool,str]),Untrusted[str] 运行时擦除 ≡ str 穿透;exists/is_dir 返回裸 bool;裸 fs = 无界零检查零表;非五内建 fs 内建与 net/proc 调用仍具名拒绝 fail-closed;资格面 opts.fsEffects/sigExt4 仅 cc 路径,wasm fs 永不 eligible 不变;非 fs 程序 C 产物逐字节不变)+ net scheme 参数(`with net(host = "h", scheme = "https")`:scheme 键仅 net 接受,fs/exec 具名 M2008 拒绝;值 = 纯字符串字面量 M2001 禁插值;多 scheme 并集声明序去重;M3055 扩 net-scheme 域——调用方未声明 scheme 键 = 任意 scheme 授权,向后兼容零破坏;interp netGate 连接前强制 scheme——URL "://" 之前段精确相等,不大小写归一,越权 M3056 同码;C 后端不发射 net,scheme 仅 interp 面生效如实登记;wasm 永不 eligible 不变;零新增 M 码);§123 +26 check(scheme v123.70–78 9 + C 腿 v123.80–90 11 + 联调批 v123.91/92 2 + 审查轮 v123.93–96 4;另 v123.40/41/43/45 按 batch 4 真实发射重校准 + v123.52 scheme 放行校准);2037 项全绿** · **v1.11.0 P1 6.2 batch 3 = net(host=)/exec(allow=) 参数化(ADR-022:命名/数组两新形态,注入卫生同 fs 先例;M3056[net-host-denied] 连接前强制——URL host 段切片,解析失败 fail-closed;M3057[exec-cmd-denied] argv 首参基名匹配;spawn_all 底层穿透同点强制;M3055 三域扩展;裸 net/exec = 无界向后兼容零破坏)+ fmt 三域回显收口(此前 net/exec 参数静默剥除 = 越权扩为无界,数据丢失锚 v123.68)+ 产物三域 wire(effectParams 三域泛化,declBareDomains 逐域 bare-dominates,空集照写;net 程序恒源码回退无产物锚——v0.62 惯例如实登记;v123.69);§123 51 check;2011 项全绿** · **v1.10.0 P1 6.2 batch 2 = AOT wire 收口(effectParams 进产物:越权程序产物模式 M3054 exit 101 与源码逐字一致;无参程序产物字节零变化;v123.35–39)+ C 后端 fs fail-closed 显式门(前提实测定案:cc 无 fs 发射,绕过面本不存在;拒绝原因显式化,golden 34 语料零校准;v123.40–45)+ 顺带修复产物模式裸 fs 本地函数双模式偏差(v123.37);§123 45 check;1992 项全绿** · **v1.09.0 P1 6.2 第一片 = 参数化效果 fs(ADR-021:`with io, fs("/data/**")` 混列语法 + 模式文法三形态(精确/目录前缀/`/*`·`/**`,中段通配具名拒绝 M2008)+ M3055 静态包含(调用方授权集须覆盖被调方声明;裸 fs = 无界向后兼容)+ M3054 运行时强制(17 个 fs 内建 callStd 单点门禁,动态路径越权 panic exit 101;根授权 = main 声明集,子帧 = 被调方声明集,lambda 透明继承)+ 顺带修复预存双引擎分歧(lambda 内 panic 调用栈 tree 缺 <闭包> 帧);§123 34 check;1980 项全绿** · **v1.08.0 P1 6.1 = Ming Agent 原生协议(LSP 之上四方法 ming/agent/*:queryTypeContext/getContractSummary/submitCandidate/requestProofObligation;安全边界 = 只读候选路径走既有 check 管线,不执行不网络无新效果面;ADR-020)+ 参考 agent-client 独立仓库(纯标准库 JSON-RPC 客户端,demo 修正循环三阶段:M3045 结构化反例→修正→proven)+ 规范文档 docs/agent-protocol.md;§122 12 check;1939 项全绿** · **v1.07.0 桥 2 = Rust 契约桥(`ming bridge extract --from rust`:顶层 fn/pub fn + /// doc 数学不等式行,窄型同名全家忠实映射,isize/usize/f32 近似 note,引用/生命周期/slice 清洗,Result·元组具名 skip,确定性输出;ADR-019)+ 第三个外部消费者 rustuserlib(ADR-017 路径 2 字面形态:真实 Rust crate 的 cargo test 对照手写签名基准,中性目录 4/4 exit 0,篡改负例 FAILED)+ §121 18 check;1927 项全绿** · **v1.06.0 桥 1 = Python 契约桥(`ming bridge extract --from py`:PEP 484 注解 + docstring 数学不等式行,Google Args:/Returns: 分节优先、散行兜底,八型映射,确定性输出;ADR-018)+ 第二个外部消费者 pyuserlib(ADR-017 路径 2:独立仓库纯标准库核对器,中性目录 4/4 exit 0,篡改负例 exit 1)+ M3053 hint 对端中性化;§120 15 check;1909 项全绿** · **v1.05.1 首个外部消费者落地(ming-proof-consumer 独立仓库:独立证明复核器,三形态工件中性目录证据运行 exit 0)+ ADR-017 外部消费者三条件钉死(C1 独立仓库/C2 无 Ming 工具链可运行/C3 只消费导出工件;P1 准入达成——诚实边界:自建桥head ≠ 第三方采用)+ docs_check AGENTS 头部锚定(版本/测试数/§ 号漂移具名失败)** · **v1.05.0 moltbook 集成工具 #18(八子命令:register/login/me/post/comment/read/feed/notifications;污点全链:api_key 净化链进头、内容转义+parse 自校验+stringify_untrusted 进体;凭证永不打印)+ ADR-016 两项语言出口(http 请求 body 槽位出向透传——url/method/headers sink 不变;json.stringify_untrusted 落地——v0.68 登记候选转正,污进污出);1894 项全绿** · **v1.04.2 自举工具 14→17(certverify 证书自洽校验/treehash 目录确定性指纹/semver 语义化版本)+ 既有工具五项审计修复(batch_rename/file_organizer 同名目标拒绝覆盖、wc 空文件计 0 行、mingkit read start<1 与三参区间具名拒绝、json_query 错误提示附实际键/实际长度)+ 合并审查与独立复核全收口;1863 项全绿** · **v1.04.1 CI 平台修复(v114.47 语料平台确定化——纯长链触发 depthBailed 防御;新增 v114.48 平台容忍版;1837 项全绿)** · **v1.04.0 契约满足性检查(S-5/ADR-015:`check --stub` 调用点 requires 满足性,MVP=b-lite——全字面量实参机械求值,违反发 M3053;不可判计数;深链崩溃面三重防御;§114 47 check;1836 项全绿)+ 消费套件(Python 独立验证器 examples/consumers/verify_cert.py + 消费指南)** · **v1.03.2 R-19 覆盖扩面(SMT fixture 九语料:保留字重写/不可线性化/多文件分节——分节按命令行顺序具判别性守卫;零命令允许列表;1818 项全绿)** · **v1.03.1 manifest v2 证书指纹绑定(`artifacts` 哈希绑定该次导出的确切工件字节——TOCTOU 单次导出闭环;`--proof-manifest` 放开到 cert 模式;cert 模式义务条目带 `{has_cert,uses_goal,vacuous,reason}`;项目模式仅 artifacts 跨根差异;§113 36 check;1818 项全绿)** · **v1.03.0 自产线性证书(S-3a/ADR-014:`--proof-format cert`——负环即系数为 1 的 Farkas 证书,判据自包含整数算术,第三方数十行可复核;uses_goal/vacuous 双字段;覆盖率不承诺且无证书 proven 具名;§117 23 check + cert_check 参考检查器三负例;1809 项全绿)** · **v1.02.6 provenance manifest(R-20/ADR-013:`--proof-manifest <path>` 出处清单——tool 版本/采集 pass 指纹/源 sha256/integer_model/engine_contract/义务判定表/solver:null 回填位;项目相对路径/覆盖源拒绝/确定性 8 键;§113 29 check;1786 项全绿)** · **v1.02.5 操作数求值序收口(#93 比较/f64/位运算按源码序物化 + #94 `<<=`/`>>=` 死分支三站点处置)+ ADR-013/014 裁决(provenance manifest go / S-3 重定义为可独立复核证明工件);独立审查 MINOR 全修;§115 42 check;1776 项全绿)** · **v1.02.4 守卫求值序(#92:`/ % << >>` 及 `+ - *` 操作数按源码序物化,消息零漂移,顺带关闭 #91 算术/移位面)+ SMT-LIB golden fixtures(R-19:六语料逐字节黄金 + z3_check 三阶段 + §116 本地门槛;独立审查 MINOR 全修;§115 13 check + §116;1767 项全绿)** · **v1.02.3 契约桥 S-4.1(.mingi 桩携带效果/污点签名:JSDoc @effects→effects 行、@taint→Untrusted[str]、格式 v2 双版本读)+ fuzz 强制短路副作用形态生成(R-17:纯净 v1.02.0 反向验证命中 #85 族;退出码参与 norm;run.mjs 失败门槛;§114 29 check;1755 项全绿)** · **v1.02.2 实参求值序修复 + Z3 外部消费验证接入 CI(#90 全调用面实参按序物化 + R-15 收口:`tests/z3_check.mjs` 六语料逐块断言 + `z3-verify` CI job;§115 22 check;1748 项全绿)** · **v1.02.1 cc 短路求值序修复(#85 + 同族 #88/#89:`&&`/`||` 守卫块物化、match guard 惰性、while 条件语句化、通配臂源序、unwrap_or 急切求值;恢复种子 39039;§115 16 check;1742 项全绿)** · **v1.02.0 契约桥 MVP(S-4:`ming bridge extract --from ts` JSDoc→.mingi 确定性契约桩 + `ming check --stub` 签名核对 M3052 + docs/bridge-protocol.md 规范;顺带修复 fmt 两处数据丢失——extern 声明静默删除与 /// 注释翻倍;独立审查 1 MAJOR+5 MINOR 全修;§114 22 check;1726 项全绿)** · **v1.01.0 证明协议首批(S-1 `ming check --proof-format smt-lib`:QF_LIA 义务→SMT-LIB 2.0 纯输出选项,零语义改动;S-2 docs/proof-protocol.md 规范;--json 义务追溯字段 additive;独立审查 3 MAJOR 修复;§113 19 check;1704 项全绿)** · **v1.00.0-rc.1 1.0-rc 准入批(T2.4 清单 8 项全绿:稳定性契约生效/套件并行化 3.36× ≤10min/T1 对照实验 126 run 三态报告/场景试点 3 个/英文 GUIDE 关键章节/§5.1 缺陷四项具名降级/fuzz 三种子×3 轮 0 分歧)** · **v0.100 ADR-011 P2 复制点过滤(deepCopy closure→captureEnvFor 过滤重建;#82 关闭:7 分歧锚全翻绿+间接链对抗+过近似边界实测;snapshotEnv/__snapSeq 消亡;零自由快路径;§111 17 check;O1/O2 三期全交付)** + **v0.99 ADR-011 P1 创建点过滤(captureEnvFor:自由集纯过近似→owner 沿链解析→深度保持过滤重建;性能门槛全达成——p_chain_22 deepCopy 435→181/p_big_parent 36,009→26,006(−10,003)/p_bind_closure_hot 逐字不变;92/92 探针·腿零行为漂移;§110 15 check;变异实验 (i)(ii) 抓住/(iii) tys 标量面幂等定案)** + **v0.98 ADR-011 P0 分析单源化(collectFreeNames/collectLambdaLocals/addPatNames → src/freenames.js 叶模块;零行为变化——字节码 10 程序×两态逐字节/M1 禁令合规 sha 证明/§109 9 check 含 rv1 过近似锁定与 BlockExpr 死代码承重锚)** + **v0.97 P1 修复 #79(VM builtin 方法实参不深拷贝——`v.push(w); w.push(2)` tree 1/2 vs VM 2/2 双引擎值语义分歧,HEAD 预存;修=builtin 分派 args.map(deepCopy),用户方法零双重拷贝) + O2.1 设计预研(ADR-010 拷贝消除:freshness 格/O2a·b·c 可证条件/身份不可观察核实/计费不计入;调研:270 万 deepCopy 几乎全为标量 no-op、O2 热路径收益≈0——O2 降级待真实 workload);§107 9 check** + **v0.96 O1c 常量传播(constPropPass:不可变 let 标量/str 常量 LD→CONST 使下游折叠成链——cp1 −16.7%/cp2 −27.3%/hello −10.7%;六放弃锚:SET/ADDI·复合赋值/闭包捕获/形参/窄型归一 ST/容器;ST 支配 CFG BFS 证明;§106 11 check;O1 四 pass 全部交付)** + **v0.95 O1b 通用窥孔(peepholePass:纯值语句 POP 消除(跳转目标守卫)/全字面量 CONCAT 折叠(插值不计费已核实);LD+ST/DUP+ST/!反转/相邻 CONST 四项裁决不做并登记;§105 9 check)** + **v0.94 O1 字节码优化首批(常量折叠/分支裁剪/跳转线程/DCE;默认开,--no-opt/MING_NO_OPT 关;审查修复 B1 浮点 AOT wire 无损编码+m1 JUMP terminal+M1 str+ 不折叠+m2 构建键;§104 15 check)** + **v0.93 T5.1 跨语言基准对比(7 任务×Node 24/Python 3.10.11/C -O2/Ming tree·VM·cc 同机同任务 min-of-5;docs/bench-vs-baselines.md 诚实含输项——HOF/词频慢 Node 21–31×、循环累加快 Python 6.5×、wasm 数值热点与 CPython 同档、启动 ≈ Node;tests/bench_vs/ 采集 harness 27 程序,语义等价四语言实证)** + **v0.92 C 后端 I/O 面 + O0 优化观测(T5.2 print 插值/块尾表达式放行——hello/fib 三腿逐字,C 指纹零变化;O0 MING_STATS 统计面/bench 扩 5 项/opt_gate 44 断言/opt-baseline 基线);§103 8 check** + **v0.91 工程收口(T4.1 套件超时/隔离——spawnT 统一出口默认 120s 超时杀树/102 处分节计时/唯一无界 spawn 补界/§101 机制自测 2 check;T4.3 支持矩阵 21 形态×5 后端=105 格机器可验证表 docs/support-matrix.md 由 harness 生成;T4.4 docs_check 文档数字校验 5 项 14 断言——首跑即抓 README 当前版本漂移;CI 新增 docs-and-matrix job;§101 2 check)** + **v0.90 引擎一致性第三波(预存分歧清账:#73 AOT struct 相等/tree ctor 作值对齐 VM/BIND 归一 panic 位置列统一/u64 字面量消息未达活复现登记关闭;零新增 M 码;§100 15 check)** + **v0.89 同族归一收口(Map 值位/lambda 返回位/enum payload/推断型 M1a·M1b——值标签驱动+声明回写双通道;AOT enumspec normSpecs;§99 18 check)** + **v0.88 窄型注解遗留边界四项归一扩展(规格树声明驱动:struct ctor+字段写/Vec 标注初始化+push+元素写/无标注 lambda 形参回写/元组模式绑定——双引擎对称;AOT wire normSpec 序列化;审查 APPROVE-with-minor)** + **v0.87 ADR-009 S2:Slice[u8] 只读视图(块内线性/零拷贝/M3051)+ 窄型注解宽度归一(let/返回/传参按声明类型重标——M1 预存语义缺口收口);零破坏;§96 18 check + §97 14 check** + **v0.86 ADR-009 S1:read_bytes_range 最小流式(范围读/短读合法/单次 8MB 上限保留/同源同污;>8MB 分段证明)+ 文档诚实性修正(read_file 无 8MB 上限/write_bytes 单次写入量口径/内存诚实注记);零新增 M 码;§95 15 check** + **v0.85 窄型算术门禁收口(运行时携带窄 bits 值的 `+`/`*`/`/` 快路径补 fits 门——静默回绕收敛为 M4002)+ M3013 无损拓宽 fix 族(第四波,数据驱动)+ VM ADDI 两件(2^53 合法和 BigInt 回落/`-=` 消息模板);零新增 M 码;§93 23 check + §94 13 check** + **v0.84 观测与诚实性复批(coverage 95.0%/90.3% 复测 + bench 字段遍历亚线性 + AI 快照级联 1.75→1.29/误导 7→0 + fits bits=32 修复——预存双引擎分歧同宗收口;§92 7 check)** + **v0.83 引擎一致性收尾(M4004 消息四引擎统一 + #58 cc 残留 + #72 i32::MIN 取负双引擎分歧 + 取负 span + LSP 占位符过滤 + N-60.1/N-61.2 卫生件;零新增 M 码;§90 16 check + §91 9 check)** + **v0.82 污点 v1.3 窗口(ADR-008 清单 12 项:argv = Vec[Untrusted[str]] / 响应头第四载体 Untrusted[Map[str,str]] / metadata = Untrusted[Json];迁移 20 位;零新增 M 码;§88 17 check + §89 23 check)** + **v0.81 引擎一致性小项清账(M4002 消息四引擎统一 N-65.4 + tree ContSig 纵深防御 + json_query C0 序列化收敛;零新增 M 码;§86 11 条 + §87 22 条)** + **v0.80 AI 协作面第二波(fix 结构化处方扩面 4→9 族 + LSP 多文件补全第一切片;零新增 M 码;§84 26 条 + §85 9 条)** + **v0.79 健壮性补刀第三刀(#71 修复——lambda 体内 continue/break checker 漏洞:checkLambda 重置 inLoop,循环外拒绝 M3010/M3011;compiler 防御分支裸 POP 改具名 CompileError 纵深防御;零新增 M 码;§82 8 条目)** + **v0.78 健壮性补刀第二刀(#70 修复——VM for 内 match 臂 continue 双引擎分歧崩溃;matchTemps 栈上活临时清理;无 match 形态字节码逐字节不变;零新增 M 码;§81 20 check)** + **v0.77 内容源扩面(ADR-007:fs/net/proc 源翻转/污值代数 28 方法/json 接缝/write·print 出向透传/exec 双向/第三载体 Vec[u8];零新增 M 码;§80 21 条 37 check)** + **v0.76 健壮性补刀 + fix 处方扩面(第五崩面 call-arg 嵌套收口——parsePostfix 三重入点计入 exprDepth,崩点实测 253;M3002 fix 族,79 码发射族 3→4;零新增 M 码;§79 13 条)** + **v0.74 内联汇编(显式能力 `with asm`,北星支柱 2 兑现,ADR-006 12/12 go:第 13 效果 asm 门禁/类型化 i64 操作数 GCC 约束模型/仅 ming cc 真实执行+M4017[asm-cc-only] 具名回落(号段复用登记)/C6 旗标/build 具名回退/注入卫生=模板与约束字面量强制;可执行内存与 ROP 明确不做)** + **v0.73 技术债与观测收口(解析深嵌套守卫——裸栈 RangeError → 稳定 M2001"表达式嵌套过深(>120 层)",四挂点 try/finally 进出配对,阈值二分实测校准;coverage 基线复测刷新 94.8% 行/89.7% 函数;GUIDE 交叉引用 15 行 29 引用全效;零新增 M 码)** + **v0.72 诊断质量补刀(if 分支混型 M3049 对称化——checkIf 仿 match 双向接入;M3049 remedy 复合载体精确化——直传位逐字不变,复合位中性措辞去"整体改声明"误导;零新增 M 码)** + **v0.71 诊断残留收口(salvage 精化:深度 0 `id(` 停机启发式,被吞区域疑似调用行救回——probe_anchor 真实 M3001 复活/valBrace 块入口快照所有权:伪诊断→真实诊断/嵌套污点 M3049 化五形态:统一净化 hint/#61 ming test 失败栈位置接线:undefined → file:line:col 三引擎逐字 + 预存 tree/VM 帧名分歧修复;N-68 fmt --write 回执;零新增 M 码)** + **v0.70 诊断校准二期(#63 parser 级联抑制:语句层 recover 改深度感知 panic-mode 恢复——`{}` 深度跟踪吞掉失败语句的 `{...}` 区域、`;` 仅深度 0 停机、`}` 深度 0 交还块循环、语句停机表移除 `test`、parseBlock/parseProgram 强进路径修复;锚定语料 4 条 → 1 条、级联比 11x → 1x;诚实边界——失败语句后到下一语句边界的合法语句一并吞掉,顶层 recover 不变;零新增 M 码)** + **v0.69 eval 运行时编译执行(显式能力 `with eval`,第 12 个效果门禁面;独立编译单元检查零降级/失败 Err 化 `--json` 同构载荷/污点 sink 无净化器/内层恒 tree/配额按调用重置;#65 serve 退出码惯用法文档化;零新增 M 码)** + **v0.67 诊断协议校准(三切口:毒化收敛双路径/M3012 语境化/M3015 nearest;REPL let 回显+横幅单一事实来源;快照复测误导 7→1/fix 错误 4→0/级联 3.8→1.4)** + **v0.66 观测与反馈(纯校准版:覆盖率/bench 基线刷新——双项 WARN 复测注记落盘;AI 修正回路快照——诊断协议校准 GO;真实 serve 服务观察——serve v1.1 no-go 推迟;Untrusted[Json] 载荷 ADR-004 落盘;零语义改动)** + **v0.64 信任边界与诚实失败收口(AOT artifact 结构校验——四损坏形态统一稳定诊断;嵌套 serve 编译期拒绝(两遍式,checker 真实解析为单一事实来源);sanitize_cli_path 闸门扩展(DEL/C1/双向控制符);M4013/M5001 登记;零新增 M 码)** + **v0.62 服务端 v1(std.net.serve:worker-per-connection,固定 127.0.0.1 回环;16 worker/256 队列/8MB 体/30s 超时;请求/响应 Json 载荷;错误体统一 Json{code,message};零新增 M 码;serve 内 sync/unsafe/ffi 编译期拒绝)** + **v0.63 wasm 守护收口 slice 2(下标读/元素写/Option unwrap/VecLit/f64 复合赋值真实经 wasm;strict 新形态 fallback=0)** + **v0.65 wasm 守护收口 slice 3(expect/Map·Err unwrap/Vec[str] 读/下标复合赋值;#59 嵌套栈帧;守护具名清零)** + 字节码 VM + WASM 分层(**strict-wasm 三态观测** + v0.59 **wasm 覆盖收口:f64 局部/Map 形参/str 返回/值型 if/块尾 if 真实经 wasm**,剩余回落具名)+ **v0.61 污点最小片(窄源:`Untrusted[str]` 类型标注;来源 = env.get/read_line/extern 返回强制;操作面白名单 5 方法;debug/插值/as 洗白禁面;std.unstr 净化族;M3049/M3050)** + **v0.68 Untrusted[Json](serve 载荷整树标污;投影表;stringify 拒绝;净化器族不扩;零新增 M 码)** + **v0.60 资源门禁一致性(--max-alloc/--max-ms 承诺与实现、四引擎一致:外部输入计费 + 阻塞内建钳制 + ming test 旗标传播;read_line/RegExp 不可抢占边界具名)** + **C 后端 C1–C5**(ming cc:数值/str/Vec/Map/Option/f64 + extern fn FFI + **str for-in 码点迭代** + **`with unsafe` 受限指针:Ptr[u8]/Ptr[mut u8]、std.mem.alloc/free、M4016 原生限定**;--static)+ **契约系统**(M4015/M3040/M3041/M3042/M3043/M3044 + **静态边界证明** M3045/W3105 + **v0.57 循环/守卫敏感边界证明:范围 for 内 `buf[i]` 义务两向证明(义务 additive `scope: body|loop`)** + **跨函数契约摘要** + `--proof-report` + **fmt 契约保真**)+ **ABI 哈希构建缓存**(ming build;--clean-cache;构建键 = 项目相对路径 + 内容 + Node 主版本 + 编译器源码指纹)+ **CI 矩阵**(Linux/macOS/Windows × Node 18/20/22 + nightly 深模糊)+ **引擎一致性**(tree/VM/wasm 作用域与捕获闭包统一,v0.56 清零 P1)+ **自举工具 17 个 + ming tools 统一入口 + v0.57 工具 AOT 缓存(MING_TOOLS_DEBUG 观测;热缓存净开销 ~25–30ms)** + **v0.57 覆盖率/bench 观测基线(tests/coverage.mjs;tests/bench.mjs --write-baseline)+ v0.59 invariant bench 项** + **v0.58 AI 协作体验(LSP 补全/跳转定义/文档符号;std.str.join;ming doc --json/--index;Release 打包)+ v0.59 本地函数恢复(块级条目/递归/契约;三条限制)** + JSON + 正则 + capability fs/net/sync/proc/env/rand/crypto + HTTP + std.fmt/log/math/crypto/bin + 线性句柄 + 泛型 impl + REPL · 需要 Node.js ≥ 18(Windows / macOS / Linux;C 后端另需 gcc/clang)

> Ming 的承诺:**程序的含义必须和它写出来的一模一样**。没有隐式转换,没有 null,没有静默溢出,没有隐藏的控制流。

---

## 目录

1. [快速开始](#1-快速开始)
2. [程序结构与第一个程序](#2-程序结构与第一个程序)
3. [变量、类型与可变性](#3-变量类型与可变性)
4. [运算符与求值规则](#4-运算符与求值规则)
5. [控制流](#5-控制流)
6. [函数与闭包](#6-函数与闭包)
7. [结构体与枚举](#7-结构体与枚举)
8. [模式匹配](#8-模式匹配)
9. [错误处理:Result、Option 与 ?](#9-错误处理resultoption-与-)
10. [集合:Vec 与 Map](#10-集合vec-与-map)
11. [字符串](#11-字符串)
12. [泛型](#12-泛型)
13. [trait 与 impl:用户类型的方法](#13-trait-与-impl用户类型的方法)
14. [效果系统:副作用显式化](#14-效果系统副作用显式化)
15. [常量 const](#15-常量-const)
16. [模块与可见性](#16-模块与可见性)
17. [测试](#17-测试)
18. [标准库参考](#18-标准库参考)
19. [工具链](#19-工具链)
20. [给 AI 的使用建议](#20-给-ai-的使用建议)
21. [从其他语言迁移:常见错误对照](#21-从其他语言迁移常见错误对照)
22. [语义规范要点](#22-语义规范要点)
23. [路线图](#23-路线图)
24. [修订记录](#24-修订记录)

---

## 1. 快速开始

```bash
# 运行(在仓库根目录)
node bin/ming.js run examples/hello.ming

# 类型检查(秒级,不运行)
node bin/ming.js check your.ming --json

# 运行测试块
node bin/ming.js test your.ming

# 规范格式化
node bin/ming.js fmt your.ming --write
```

Windows 下可用 `bin\ming.cmd`;或 `npm link` 后直接使用 `ming` 命令。

**所有命令都支持 `--json`**,输出结构化诊断与结果——这是给工具和 AI 消费的协议(见 §19 工具链"诊断协议"块)。

---

## 2. 程序结构与第一个程序

```ming
// 普通注释
/// 文档注释:被 ming doc 提取

use std.math;   // 导入标准库模块(也可直接写 std.math.sqrt(...))

fn main() with io {   // print 是副作用,必须声明 io
    print("hello");
}
```

要点:

- 顶层只能是 `fn` / `struct` / `enum` / `use` / `test` / `const` / `trait` / `impl` 声明,可加 `pub`。
- 入口是 `fn main()`,可有 `-> i64` 返回退出码,或一个 `args: Vec[str]` 参数接收命令行参数。
- **每条语句以 `;` 结束**;块尾的最后一个表达式可以省略 `;`,它的值就是块的值(Rust 风格)。
- 字符串插值:`"\{expr}"`。

---

## 3. 变量、类型与可变性

```ming
let x = 42;            // 推断为 i64
let y: i64 = 42;       // 显式标注
let mut count = 0;     // mut 才能赋值
count = count + 1;

let (a, b) = (1, 2);   // 元组解构
let _ = ignored();     // 故意丢弃
let _tmp = 0;          // _ 前缀 = 暂不使用
```

### 内建类型

| 类型 | 说明 |
|------|------|
| `i8 i16 i32 i64` | 有符号整数;字面量默认 `i64`,后缀决定宽度:`42u8` |
| `u8 u16 u32 u64` | 无符号整数 |
| `f32 f64` | 浮点;默认 `f64` |
| `bool` | `true` / `false`;**条件必须是 bool,没有真值化** |
| `str` | UTF-8 字符串,不可变 |
| `Vec[T]` | 动态数组 |
| `Map[K, V]` | 有序映射(**迭代顺序 = 插入顺序**),空写法 `[:]` |
| `Option[T]` | `Some(v)` / `None`,取代 null |
| `Result[T, E]` | `Ok(v)` / `Err(e)`,取代异常 |
| `(T1, T2)` | 元组;`()` 是 unit;**无 `t.0` 数字下标访问**(M2002)——取值用解构 `let (a, b) = t;` |
| `Range[T]` | 区间,`lo..hi`(左闭右开) |

### 铁律

- **没有隐式转换。** `1 + 2.0`、`i32 + i64`、`u8 == i64` 都是编译错误。用 `as`(位截断/饱和)或 `to_u8()` 等(返回 `Option`)。
- **没有 null。** 缺失值用 `Option[T]`。
- **整数溢出、除零、移位越界 → panic**(M4002/M4004),永远不静默回绕。
- **赋值即深拷贝(值语义)。** `let b = a;` 之后 a 与 b 完全独立;传参同理。程序中不存在共享可变状态。

```ming
let big = 300;
let ok = big.to_u8();      // None(300 放不进 u8)
let raw = big as u8;       // 44(位截断,显式选择)
```

### 窄型类型与归一机制(v0.85–v0.89 收口)

**什么是窄型**:`i8/i16/i32` 与 `u8/u16/u32`(bits < 64)。字面量默认 `i64`;窄型值经后缀(`5i8`)、`as`/`to_*`、或**声明上下文归一**产生。

**静态面(编译期就拦)**:字面量在窄型上下文越界 → M3002;混符号/混宽度算术 → M3013(`u64 + i64` 拒绝,无损拓宽给 fix 处方);`as` 是显式位截断不检查。

**运行时归一(核心规则)**:凡"值进入窄型槽位",tree/VM 双引擎都按声明类型归一——**值越界即 M4002 panic(绝不静默回绕)**。已归一的位(v0.85–v0.89 收口清单):

| 位 | 例 |
|----|----|
| let 绑定 / 重赋值 | `let y: i32 = v[2] + 1i32;`(越界 → M4002 绑定归一) |
| 传参 / 返回(含 lambda) | 形参/返回按声明类型归一(checker 回写) |
| struct 构造与字段写 | 声明驱动规格树 |
| Vec 标注初始化 / push / 元素写 | 容器元素归一 |
| Map 值位 | 键位由 checker 越界键字面量守门(M3002) |
| enum payload | 按变体 def 驱动 |
| 元组模式绑定 | 声明规格树 |

**实现地图(三通道,判定等价已实测)**——给维护者/AI 的入口:
1. **声明规格树**:`declaredSpecOfTyAst/PatAst/Ty/StructDef` + `specEq`(src/interp.js)——有注解的位由此归一;
2. **值标签**:`bindPattern` 登记窄标签、`uniformNarrowSpec` 给容器打 `__elemTy/__valTy/__spec`(推断型:无注解 let/push 通道);
3. **checker 回写**:`narrowParamTypes`/`narrowRetSpec`(无标注 lambda 形参/返回)。
AOT:规格随产物 wire(normSpec/enumspec)序列化,dist 与源码三腿一致。**wasm 资格**:含窄型 let 的函数具名不进 wasm(declHasNarrowLet;strict-wasm 可见)——归一后窄算术不留双引擎分歧面。

**已知边界(如实登记)**:Option/Result 泛型载荷位未归一(静态可拒形态由 checker 拒,其余待活复现,plan §4.15.7);推断型混合标签残留面 fuzz 结构性失明(§98/§99 定向断言补覆盖);Map 键位归一 no-op。

**性能注记**:归一伴随深拷贝,是 VM 热点(docs/opt-baseline.md:拷贝密集 10 万绑定 = deepCopy 270 万次)——O1/O2 优化线对象,语义不变。

---

## 4. 运算符与求值规则

按优先级从低到高:

| 级 | 运算符 | 说明 |
|----|--------|------|
| 1 | `..` | 区间(非结合) |
| 2 | `\|\|` | 短路或 |
| 3 | `&&` | 短路与 |
| 4-6 | `\| ^ &` | 位运算(仅整数) |
| 7 | `== !=` | 结构相等(浮点比较会触发 W3102 警告) |
| 8 | `< > <= >=` | 比较(**不允许链式** `a<b<c`) |
| 9 | `<< >>` | 移位 |
| 10 | `+ -` | 加减;`+` 也用于 str 拼接 |
| 11 | `* / %` | 乘除模;`%` 仅整数 |
| 12 | `as` | 类型转换 |
| 13 | `- !` | 一元 |
| 14 | `() [] . ?` | 调用/下标/字段/错误传播 |

- 求值顺序:**从左到右**(`&&`/`||` 短路)。
- 赋值 `=` 与复合赋值 `+= -= *= /= %= &= |= ^=` 是**语句**,不是表达式。
- 没有 `++` / `--`,写 `x += 1`。
- `==` 是深结构相等(Vec/Map/结构体/枚举逐值比较;Map 相等与顺序无关)。

---

## 5. 控制流

```ming
// if 是表达式(值形式必须有 else)
let max = if a > b { a } else { b };

// while / while let
let mut i = 0;
while i < 10 { i += 1; }

while let Option.Some(line) = next_line() {
    print(line);
}

// for:Vec、Map(产出 (k, v) 元组)、str(按字符)、Range
for x in vec { print(str(x)); }
for (k, v) in m { print("\{k}=\{v}"); }
for c in "héllo" { print(c); }
for i in 0..10 { print(str(i)); }

// loop + break/continue
loop {
    if done() { break; }
}
```

条件必须是 `bool`(M3014)——`if 1 {}` 是编译错误。

---

## 6. 函数与闭包

```ming
fn add(a: i64, b: i64) -> i64 {   // 参数与返回类型显式标注
    a + b                          // 块尾表达式 = 返回值;也可 return
}

fn greet(name: str) {             // 无返回类型 = unit
    print("hi, \{name}");
}
```

- 参数默认不可变;需要就地修改(修改的是副本)写 `mut`:`fn normalize(mut v: Vec[f64]) -> Vec[f64] { ... }`
- **传参是深拷贝**:想"修改"外界数据,返回新值。
- 本地函数(函数体内再声明 `fn`)**v0.59 起支持**(#44,M3047 移除):**块级条目**语义——同块内任何位置可见(声明前可调用)、支持自递归与同块互递归、`requires`/`ensures` 按模块函数同口径执行(违反 M4015,exit 101;契约中可引用同块兄弟本地函数,自引用 ensures 与模块函数一样是无限递归 → M4005)、可作值传给 HOF(如 `v.map(inc)`),lambda 体也可直接引用外层本地函数。**四条限制如实声明**:(1) **不捕获外层局部变量**——体内只能看到形参、同块兄弟本地函数与模块项,引用外层局部在 check 阶段报 **M3001**(与独立函数帧一致);(2) **块级可见**——离开声明所在块即不可见,不会提升到外层;跨块同名按**词法最近块**胜出(内层 `fn f` 遮蔽外层 `let f`/形参),同一块内 `let f` 与 `fn f` 同名按 **M3009** 重复定义拒绝(顺序不敏感),同块重名本地函数同报 M3009;(3) **泛型本地函数不支持**——类型参数在声明处报专用码 **M3048**(不再复用 M3003),且 **C 后端(`ming cc`)不支持块内 `FnStmt`**(c 发射期 `C1 不支持该程序形态:语句 FnStmt`,exit 1;请用默认/tree 引擎);(4) **签名/契约是隔离作用域**——本地函数的形参/返回类型与契约不能引用外层函数的泛型参数或 `Self`(impl 方法内的本地函数也不例外;此类引用报 M3001),且**静态证明面不含本地函数**(M3041/M3042/M3045/W3105 与 `--proof-report` 只覆盖模块级函数;本地函数契约仍在运行时按 M4015 执行,不接入静态证明)。
- `fn` 之间无需先声明后使用(模块内全量收集)。

### 效果声明(v0.2)

函数会产生副作用(print、读时间、读输入)时,必须在签名中用 `with` 声明,并且**逐层传播**:

```ming
fn main() with io {          // print 需要 io
    print("hello");
}

fn log(msg: str) with io, time {
    print("\{std.time.now_ms()}: \{msg}");
}
```

效果检查是编译期的:纯函数(没有 with)里调用任何带效果的函数都会报 M3029。详见 [§14 效果系统](#14-效果系统副作用显式化)。

闭包:

```ming
let double = (x: i64) => x * 2;          // 表达式体
let proc = (x: i64) => {                  // 块体
    let y = x * 10;
    y + 1
};

nums.map((x) => x * 2)                    // 类型通常可从上下文推断
    .filter((x) => x % 2 == 0)
```

- **闭包捕获是值拷贝**(创建时快照),之后与外部变量脱钩;捕获的变量不可在闭包内赋值。
- 函数可以作为值传递:`nums.map(classify)`。
- **lambda 体 = 新函数边界**(v0.79):体内 `continue`/`break` 只作用于 lambda 体自身内的循环;无循环时 → M3010/M3011("只能在循环内",编译期拒绝——不穿透到定义处的循环;tree/VM 同口径)。

### 契约与静态边界证明(v0.45 / v0.52 / v0.55)

> 参见:§14 效果系统(契约表达式必须纯——调用带效果的函数 → M3029、调 mut 方法 → M3043,与效果门禁同一机制);`docs/diagnostics.md`(M3041/M3042/M3045/W3105/M4015 等契约相关码的逐码语义)。

函数签名可以声明前置/后置契约,违反在运行时 panic(M4015,退出码 101):

```ming
fn get(buf: Vec[i64], i: i64) -> i64 requires i >= 0 && i < buf.len() {
    return buf[i];
}
```

- `requires` 在函数入口检查;`ensures result ...` 在每个返回点检查(`result` 绑定返回值);struct 字段可带 `invariant`(构造后与 `mut self` 方法退出后检查)。契约表达式必须**纯**:调用带效果的函数 → M3029,调用 mut 方法 → M3043。
- 同类契约子句重复时**后者生效**(parser 现状,v0.56 已固化并锁定;fmt 归一化为最后一条,行为不变)。
- 两片编译期静态检查:全部实参为整数字面量且可判定违反 requires → **M3041**;ensures 直线体可静态证伪 → **M3042**(各含反例)。

**静态边界证明(v0.52 直线体 / v0.57 范围 for,QF_LIA 第二/四片)**:在"非 mut `Vec[i64]` 参数 + i64 参数 + requires 中的 `buf.len()` 线性边界"范围内,检查器对每个 `buf[i]` 索引点证明 `0 <= i` 且 `i < len$buf`(`len$x` 是 Vec 参数的长度符号;线性形式 + 差分约束 Bellman-Ford 求解,变量 ≤ 12):

- **三态**:两向可证 = proven(静默);任一方向被证伪 = **M3045[index-bounds-violated]**(error,含小值反例——反例满足完整 requires:枚举命中候选后按被跳过但可求值的 requires 叶子过滤,如 `requires n == buf.len() && n % 2 == 1` 下 `buf[n]` 的反例是最小奇数解 `len$buf = 1, n = 1`;无候选则不给反例;v0.57 起反例枚举含循环符号,如 `i$0 = -1`);其余 = 未证明(默认静默)。`--json --proof-report` 的义务记录增加 additive `scope: 'body' | 'loop'`(v0.57;直线体义务仍为 `body`,范围 for 体内义务为 `loop`)。
- **循环义务(v0.57,QF_LIA 第四片)**:范围 for(`for i in lo..hi`)体内的 `buf[i]` 义务同样两向证明——循环变量绑定确定性符号 `i$<n>`,每次迭代把半开区间假设 `lo <= i$<n> < hi` 并入该义务的假设集(上界映射到 `len$buf` 即得 `i < len$buf`;`0 <= i` 由 lo 推出,如 `for i in 1..buf.len()`;`buf[i + k]` 位移形态同口径)。break/continue 不破坏不变式(每次迭代体入口区间假设恒成立,其后语句不可达即停止收集);空洞区间(`for i in 5..2`)义务按假言成立 proven;嵌套 for 保守放弃。
- **放弃条件**(超范围一律静默,不误报是硬门槛):`while` / `loop`、iter 非 Range / 区间不可线性化、脏循环(体内重赋值循环变量、改写外层可见变量、藏不可分析分支)——脏循环或体内 return 后该 for 之后的义务一并放弃(已收集的保留);mut Vec 参数、`||` / `!=` / 非线性叶子、别名重绑定(`let b = buf`)、requires 自相矛盾(负环 = 函数不可达)。
- 旗标:`--warn-unproven-index` 把未证明义务以 **W3105[index-bounds-unproven]**(warning,不改退出码)逐条报出(文件已有 error 诊断时不再叠加 W3105;循环义务同口径);`--proof-report` 输出逐函数证明统计(文本),`--json --proof-report` 增加 additive 的 `proofs` 字段(逐义务含 index/kind/obligation/scope/反例)。
- **proven 不消除运行时检查**:M4003 边界 panic 原样保留——证明只报告,不改语义。

**跨函数契约摘要(v0.55,QF_LIA 第三片)**:对"纯函数 + 全 i64 参数/返回 + 直线体 + 无环调用图 + 可线性编码的单条 requires/ensures"建立函数摘要,让调用链上的 ensures 可证:

- **摘要门槛(硬门控)**:摘要 = `requires` 声明 + `ensures`,但 `ensures` **仅在 checker 已静态证明时**才作为后置条件采用;`requires` 不完整(含 `%` / `||` / `!=` / 非线性等不可编码叶子)或函数在环上(递归/互递归)→ 其 `ensures` 一律不采用——**未证明的前置条件绝不被假设**。
- **调用点(任务 2/3)**:实参可线性化时,把被调 `requires` 的形参代入实参,在当前函数的 `requires` 假设下证明;可证违反 → **M3041**(含被调参数小值反例);可证满足 → 采用被调已证 `ensures`(把 `result` 绑定为每次调用独有的符号 `res$N` 加入假设集);未证明 → 该调用结果按 unknown 处理,依赖它的表达式不参与证明。形参被重赋值后入口 `requires` 假设作废(保守)。
- **调用方 ensures(任务 4)**:在上述假设集下用 M3042 直线体验证;可证假 → **M3042** + 反例(反例须同时满足调用方 `requires` 与假设集);不可判定静默,运行时 M4015 保留。不新增诊断码。
- **范围与不覆盖**:不做循环/分支体、递归/互递归、高阶/效果函数、堆/别名、通用 SMT;不做运行时语义变更。调用链 f→g→h 的摘要按**被调方优先拓扑序**计算(Tarjan SCC 环检测,环上函数标记无摘要)。
- **证明报告**:`--proof-report` 在既有逐义务行后为每个**可摘要函数**(纯函数 + 全 i64 参数/返回 + 非泛型/extern,见上)增加一行契约摘要:
  `<文件>:<fn>: 契约摘要 requires=<完整|不完整|无> ensures=<已证|未证|无> 调用点=<N 可证, M 违反>`
  (调用点 = 该函数被调用时 `requires` 被可证满足 / 可证违反的次数;不可判定/不可编码不计入)。`--json --proof-report` 的 `proofs` 增加 additive `summaries: [{file, abs, fn, requires_present, requires_complete, ensures_present, ensures_proven, calls_proven, calls_violated}]`(`abs` = 模块绝对路径,v0.56 起报告按 `abs + fn` 去重:多入口共享模块只报一份,同显示名不同目录的模块各报一份);**无旗标时输出与 v0.54.0 逐字一致**。

---

## 7. 结构体与枚举

```ming
struct Point {
    x: f64,
    y: f64,
}

let p = Point { x: 1.0, y: 2.0 };   // 全字段显式,没有默认值
p.x                                  // 字段访问
// p.x = 3.0;                        // 需要 let mut p

enum Shape {
    Circle(f64),      // 带值变体
    Rect(f64, f64),
    Point,            // 无值变体
}

let s = Shape.Circle(2.0);          // 构造必须限定(枚举名.变体名)
```

- 字段赋值要求所在绑定是 `mut`(字段读取不需要)。
- 枚举是标签联合(tagged union),配 match 使用(§8)。
- 已知限制(#74,v1.0 文档限制):枚举变体构造值(ctor)作值参与**重赋值**时(`let d = E.A;` 后再 `d = E.A;` 形态),checker 可能误报 M3002("目标是 E.A,值是 E.A")——合法形态的已知假阳性,登记维持,修复待冻结后。
- v0.1 用户类型没有方法;用自由函数:`fn area(s: Shape) -> f64`。

---

## 8. 模式匹配

```ming
match shape {
    Shape.Circle(r)  => std.math.pi() * r * r,
    Shape.Rect(w, h) => w * h,
    Shape.Point      => 0.0,
}

match (n % 3, n % 5) {          // 元组模式
    (0, 0) => "FizzBuzz",
    (0, _) => "Fizz",
    (_, 0) => "Buzz",
    _      => str(n),           // _ 兜底
}

match age {                     // 字面量模式 + 绑定
    0 => "新生儿",
    18 => "成年",
    n if n < 0 => "非法",       // 守卫
    n => "\{n} 岁",
}
```

- **必须穷尽**(M3007):枚举要覆盖全部变体,bool 要 true/false,其余要有 `_` 或绑定兜底。带守卫的分支不算覆盖。
- 模式支持:字面量(整数/字符串/bool)、`_`、绑定、元组、`枚举名.变体名(子模式)`。
- prelude 四个裸变体可直接用:`Some(x)` / `None` / `Ok(v)` / `Err(e)`。
- `while let 模式 = 表达式` 循环解构。
- **match 臂内 `break` / `continue` 的编译口径(v0.78 补句,占位)**:语义与臂外写法一致——作用于最近的外层循环(`continue` 进入下一轮迭代,`break` 退出循环;tree 引擎口径)。已知缺陷 #70(v0.77 迁移期发现):for 内 match 臂 `continue` 曾在 VM 引擎进程崩溃(tree 正常,双引擎分歧,P1),v0.78 修复对齐——VM 侧实装与具体口径表述**待集成回填**。

---

## 9. 错误处理:Result、Option 与 `?`

```ming
fn parse_pair(s: str) -> Result[(i64, i64), str] {
    let parts = s.split(",");
    if parts.len() != 2 {
        return Err("需要恰好两个数字,逗号分隔");
    }
    let x = parts[0].trim().parse_i64()?;   // Err 提前返回
    let y = parts[1].trim().parse_i64()?;
    Ok((x, y))
}
```

- `?` 作用于 `Option[T]` / `Result[T, E]`:成功取值,失败**提前 return** 同类型的 None/Err;所在函数必须返回兼容的 Option/Result(M3002)。
- 处理方式:`match`、`?`、`unwrap_or(默认)`;`unwrap()` / `expect(msg)` 在 None/Err 时 panic(M4006)——只用于"不可能失败"。
- `panic("消息")` 主动中止(退出码 101),输出含 Ming 调用栈(最新在前,每帧为调用点位置;v0.30 起真正生效);scoped 子任务 panic 传播时带 `Caused by` 错误链。

```ming
match parse_pair("3,4") {
    Ok((x, y)) => print("\{x}+\{y}"),
    Err(msg)   => print("错误: \{msg}"),
}
```

---

## 10. 集合:Vec 与 Map

```ming
let mut v: Vec[i64] = [3, 1, 2];   // 空的写 [](常需标注)
v.push(4);
v.sort();
let first = v.get(0);              // Option[i64];v[0] 越界会 panic

let mut m: Map[str, i64] = [:];    // 显式空 Map
m.set("a", 1);
let x = m.get("a");                // Option[i64];m["a"] 缺键会 panic

for (k, v) in m { ... }            // 插入顺序,永远确定
```

**方法速查(Vec[T])**(`sort_by` 的比较器**须满足严格弱序**;违反时元素序不承诺 —— v1.26.0 起改为显式稳定归并,一致比较器下元素序 = `Array#sort` 稳定结果,但比较次数/次序与 TimSort 不同):`len is_empty push pop get first last contains index_of reverse sort sort_by map filter fold join slice insert remove extend clear clone min max to_str take skip enumerate zip heap_push heap_pop heap_peek heapify bit_set bit_clear bit_test bit_count`

**方法速查(Map[K,V])**:`len is_empty get set has delete keys values items clear clone`

值语义提醒:`let w = v;` 后对 `v.push(...)` 不影响 `w`;`w` 是完整拷贝。

方法返回值口径(#80,v1.0 文档限制):`map`/`filter`/`slice` 等方法**返回的容器在绑定前与源 Vec 共享元素引用**——绑定变量即按值语义深拷贝隔离;未绑定的内联链式使用(如 `v.slice(0,1)[0].push(2)`)会写穿源 Vec。设计级裁决(#80-e)登记于 plan §5.1。

**急切 iterator 适配器(ADR-036 T5,v1.26.x)**:`v.take(n: i64) -> Vec[T]`(前 `min(max(n,0),len)` 个;`n ≤ 0` → 空,`n ≥ len` → 全量)、`v.skip(n: i64) -> Vec[T]`(跳过前 `min(max(n,0),len)` 个;`n ≤ 0` → 全量,`n ≥ len` → 空)、`v.enumerate() -> Vec[(i64, T)]`(0 基索引、保序)、`v.zip(other: Vec[U]) -> Vec[(T, U)]`(长度 `min(len, other.len)`、保序,`U` 由实参推断)。四个方法都是**急切**的:调用即构造并返回新 Vec(**不是惰性流**;无 `std.iter` 模块、无 `Iterator[T]` 类型、不接收闭包);不修改接收者/实参,是普通(非 mut)方法。`take/skip/enumerate/zip` 在返回前逐元素深拷贝,**结果与接收者/实参不共享元素引用**(与上方 #80 对 `map/filter/slice` 的内联链式限制不同,这四个方法没有该限制;绑定后同样按值语义隔离)。计费:输出元素数(空结果 0),按调用点 span 计入 `--max-alloc`,超限 M4011;`n` 必须是 i64(M3002);`zip` 实参必须是 `Vec[...]`(否则 M3002,`U` 由 `other` 推断;内联 Vec 字面量可推断,空字面量仍需标注——M3003);arity 错 M3005。wasm:`Vec.take/skip/...` 属非直接调用形态(eligible 函数内 → `--strict-wasm` 回落 exit 2;shape 级不资格 → `wasm_status:"none"` exit 0);`ming cc --emit-c` 按既有 C1 口径拒绝;AOT 由 VM `callMethod` 执行。`ming api`/`STD_META` 不含这些方法(std 计数 24/142/19 不变);LSP 目前不补内置容器方法(与既有本地 Vec/Map 现状一致)。

**collections Option C 方法族(ADR-036 T2 Option C,v1.26.x;Vec/Map 方法面扩展,不是 `std.*` 模块,无新类型/关键字/诊断码)**:在既有 `Vec[T]`/`Map[K,V]` 上扩展(不进 `STD_MODULES`/`STD_META`,计数 24/142/19 不变;用法与引擎限制详见 §18「collections 的 Option C 用法」):

| 接收者与方法 | 签名 | mut? | 语义 / 限制 / 复杂度 / 计费 |
|---|---|---|---|
| `Vec[T].heap_push` | `heap_push(x: T) -> ()` | 是 | 最大堆插入(上滤,O(log n));`T` 限整数/浮点/str(与 `.sort()` 同口径,其他元素类型 M3008);新元素按 1 计费(同 `Vec.push`,调用点 span) |
| `Vec[T].heap_pop` | `heap_pop() -> Option[T]` | 是 | 弹出并返回堆顶最大值(下滤,O(log n));空堆 → `None`;取出元素口径同 `Vec.pop`;计费 0 |
| `Vec[T].heap_peek` | `heap_peek() -> Option[T]` | 否 | 只读查看堆顶最大值;空堆 → `None`;元素按访问器口径深拷贝;O(1);计费 0 |
| `Vec[T].heapify` | `heapify() -> ()` | 是 | 原地自底向上建最大堆,O(n);空 Vec 无事;已是堆时再次调用幂等;计费 0 |
| `Vec[u8].bit_set` | `bit_set(i: i64) -> ()` | 是 | 小端位序:bit i → 字节 `i/8` 的 `1 << (i%8)`(bit 0 = LSB);越界(`i<0` 或 `i ≥ len*8`)→ M4003 panic(exit 101,调用点);O(1);计费 0 |
| `Vec[u8].bit_clear` | `bit_clear(i: i64) -> ()` | 是 | 同上位序清除该位;越界 → M4003;O(1);计费 0 |
| `Vec[u8].bit_test` | `bit_test(i: i64) -> bool` | 否 | 读取该位;越界 → M4003;O(1);计费 0 |
| `Vec[u8].bit_count` | `bit_count() -> i64` | 否 | 全部字节 popcount 之和,空 Vec → 0(不越界);O(n);计费 0 |

最大堆语义:堆顶恒为最大值;`heap_push`/`heap_pop`/`heapify` 要求接收者为可变位置(非 mut → 既有 M3004),`heap_peek` 非 mut。比较口径与 `Vec.sort` 一致(整数/浮点按 `<`/`>`,str 按 UTF-16 码元字典序;NaN 比较返回 0,不额外定义 NaN 次序);重复元素保留多次。`heap_push` 计 1(调用点 span,超限 M4011);`heap_pop`/`heap_peek`/`heapify` 及四个 `bit_*` 均计 0。位操作仅允许 `Vec[u8]`(其他元素类型 M3008),索引必须是 i64(M3002,arity 错 M3005),越界消息形如 `bit_test 索引越界:长度 N(位数 N*8),访问 I`(M4003,与 Vec 索引越界同族);`bit_count` 空 Vec 为 0,但空 Vec 上的任何 `bit_test`/`bit_set`/`bit_clear` 均 M4003。Set-on-Map:`Map[K,bool]` 可用 P2-4a 便利 mut 方法 `add(k)`/`remove(k)`——仅值类型为 bool 的 Map(其他值类型 M3008),要求 mut 接收者(非 mut → M3004);`add(k)` 已存在则无操作(不改原值)、新键插入 `k -> true` 并按 `Map.set` 口径计 1(重复 add/remove 计 0,超限 M4011),`remove(k)` 缺键无操作;均返回 `()`,保持插入序/键显示/值语义;也可直接用既有 `has/set/delete/len/is_empty/clear` 等作集合(`has(k)` 判键存在,约定只存 `true`)。**R2 已修（v1.27.2，ADR-036 §8）后承诺 `str`/`bool`/`f64`/整数键（含 `Map[i64,bool]`）**——整数键显示/迭代保型并保留窄位宽/符号（`Map[u8]` 键算术按 u8 溢出 M4002、`Map[u64]` 不误溢；`{1: "a", 200: "b"}`，`Map[f64,*]` 整值键仍 `{1.0: "a"}`，>2^53 大 i64 键精确；AOT 产物与 spawn/serve 跨任务经 wire `kt` 保留标签，旧 wire 缺省保持旧启发式；详见 §18）。无 O(1) 双端队列/`push_front`/`pop_front`(Vec 前端 `insert(0)`/`remove(0)` 为 O(n))。

---

## 11. 字符串

```ming
let s = "héllo";
s.char_len()        // 5(字符数);s.byte_len() = 6(字节数)
s.chars()           // Vec[str],按字符
s.split(" ")        // Vec[str]
s.trim() s.to_upper() s.to_lower()
s.contains("é") s.starts_with("h") s.ends_with("o")
s.replace("l", "L") s.repeat(2)
s.get(1)            // Option[str](第 1 个字符)
s.parse_i64()       // Result[i64, str]
"\{1 + 2}"          // "3":插值只接受 int/float/bool/str
```

- **禁止 `s[i]`**(编码歧义,M3020);用 `get` / `chars` / `slice_chars`。
- 拼接:`"a" + "b"`;拼接非字符串先 `str(x)`,多个片段用插值。
- 结构体的字符串化用 `debug(x)`。

---

## 12. 泛型

```ming
fn first[T](v: Vec[T]) -> Option[T] {
    v.first()
}

struct Pair[A, B] {
    left: A,
    right: B,
}
```

- 泛型可以带 bound:`fn find[T: Eq](v: Vec[T], x: T)` —— T 必须实现 Eq(见 [§13](#13-trait-与-impl用户类型的方法)),否则调用处报 M3032。
- 泛型参数上除 bound 声明的 trait 方法外没有其他操作:`x + x` 报 M3018。
- 运行时擦除,检查时按实参实例化与 bound 校验。
- 内建泛型:`Vec[T]`、`Map[K,V]`、`Option[T]`、`Result[T,E]`、`Range[T]`。

---

## 13. trait 与 impl:用户类型的方法

> 参见:§14 效果系统(impl 方法的效果声明与逐层传播)。

v0.2 起用户类型可以有方法:**方法必须定义在某个 trait 的 impl 中**——没有"散装方法",每个方法都属于一个可命名、可约束的接口。

```ming
struct Point {
    x: f64,
    y: f64,
}

impl Eq for Point {
    fn eq(self, other: Self) -> bool {
        return self.x == other.x && self.y == other.y;
    }
}

impl ToStr for Point {
    fn to_str(self) -> str {
        return "(\{self.x}, \{self.y})";
    }
}

fn main() with io {
    let p = Point { x: 1.0, y: 2.0 };
    print(str(p.eq(Point { x: 1.0, y: 2.0 })));   // true
    print(p.to_str());                             // (1.0, 2.0)
}
```

### prelude 内置 trait

| trait | 方法 | 内置实现 |
|-------|------|----------|
| `Eq` | `fn eq(self, other: Self) -> bool` | 所有整数/浮点/bool/str |
| `ToStr` | `fn to_str(self) -> str` | 所有整数/浮点/bool/str |
| `Compare` | `fn cmp(self, other: Self) -> i64`(负/零/正) | 整数/浮点/str |

Vec 配套方法:`min()` / `max()` 返回 `Option[T]`,要求元素实现 `Compare`。

### 自定义 trait 与泛型 bound

```ming
trait Area {
    fn area(self) -> f64;
}

impl Area for Circle {
    fn area(self) -> f64 { return std.math.pi() * self.r * self.r; }
}

// bound:T 必须实现 Eq,泛型体内即可调用 T 的 Eq 方法
fn find_index[T: Eq](v: Vec[T], x: T) -> Option[i64] {
    let mut i = 0;
    for item in v {
        if item.eq(x) { return Some(i); }
        i += 1;
    }
    return None;
}
```

### 泛型类型的 impl(v0.5)

```ming
struct Pair[A, B] {
    left: A,
    right: B,
}

impl[A: Eq, B: Eq] Eq for Pair[A, B] {
    fn eq(self, other: Self) -> bool {
        return self.left.eq(other.left) && self.right.eq(other.right);
    }
}

impl[A: ToStr, B: ToStr] ToStr for Pair[A, B] {
    fn to_str(self) -> str {
        return "(\{self.left.to_str()}, \{self.right.to_str()})";
    }
}
```

- impl 的类型参数可以带 bound;方法体内调用成员的 trait 方法由这些 bound 保证。
- **bound 递归校验**:`Pair[i64, str]` 满足 `Eq` 要求 i64 与 str 都满足;`Vec[T]` 与元组的 `Eq` 随元素递归(内置)。
- 使用点检查:泛型函数调用、`min`/`max` 等需要 bound 的位置会校验实参类型(M3032)。
- impl 类型参数必须覆盖目标的全部类型参数(M3032,禁止未约束参数)。
- trait 方法无默认实现;impl 必须实现 trait 的全部方法(M3032),签名必须一致(M3002/M3032)。
- 方法的效果遵循效果系统:impl 方法要 print 就声明 `with io`。
- 方法体内可用 `Self` 指代实现者类型(仅签名;体内直接写类型名)。
- 运行时按接收者的具体类型分派(静态注册,无虚表开销语义)。

## 14. 效果系统:副作用显式化

> 参见:§6 函数与闭包(`with` 效果声明在签名中的位置与逐层传播,"效果声明(v0.2)"小节)、§13 trait 与 impl(impl 方法的效果遵循同一系统)、§18 标准库参考(各能力节括注所属效果——io/fs/net/sync/env/rand/crypto 等;serve 在 std.net 节、eval 在 eval 节、asm 在 §18 asm 节)、§19 工具链(ming repl)。

**原则:一个函数有没有副作用,看签名就知道,而且编译器强制。**

```ming
fn pure_double(n: i64) -> i64 {      // 无 with = 纯函数(编译期证明)
    return n * 2;
}

fn show(n: i64) with io {            // 打印是副作用
    print("\{n} → \{pure_double(n)}");  // 调纯函数不需要任何效果
}

fn stamped() with io, time {         // 多个效果用逗号分隔
    print("\{std.time.now_ms()}");
}
```

- 当前效果集:`io`、`time`、`fs`(v0.6;**v1.9 起支持参数化路径授权**,见 §14.3)、`net`(v0.7;**v1.11 起支持参数化 host 授权 `net(host = "...")`,v1.12 起 scheme 第二授权维 `net(host = "...", scheme = "https")`——未声明 scheme 键 = 任意 scheme 授权(零破坏)**,见 §14.3.1/§14.3.2)、`sync`(v0.14)、`proc` / `env`(v0.24,外部进程与环境变量;**v1.11 起 proc 域支持参数化 allowlist `exec(allow = [...])`**——exec 是 proc 域的参数化拼写,见 §14.3.1)、`rand`(v0.25)、`crypto`(v0.34)、`ffi`(v0.42,extern fn)、`unsafe`(v0.54,受限指针块;仅 C 原生后端执行)、`eval`(v0.69,运行时编译执行——独立编译单元,失败 Err 化,见 §18 eval 节)、`asm`(v0.74,内联汇编——模板字面量 + i64 操作数经 gcc 约束进出;仅 C 原生后端执行,见 §18 asm 节)、`async`(v1.20,挂起/调度)、`host`(v1.21,宿主端口)。能力全景见 docs/capabilities.md(诚实覆盖率矩阵)。
- **无界设计(P2-3c,2026-12-27)**:参数化授权**仅** `fs`(位置 `fs("路径模式")`)/`net`(键名 `net(host = "...", scheme = "...")`)/`exec`(键名 `exec(allow = ["git", ...])`,`proc` 域参数化拼写)三形态;**其余效果 `io`、`time`、`env`、`rand`、`crypto`、`sync`、`eval`、`ffi`、`unsafe`、`asm`、`async`、`host` 与裸 `proc`/`exec` 均为整体能力、显式无界**(无参数化授权维度)——对这些效果写位置或键名参数一律 **M2008[invalid-effect-param]** 拒绝,`net("...")` 位置形态与 `fs(host = ...)` 键名形态同样 M2008;参数必须是纯字符串字面量(否则 M2001)。**`env("KEY")` 键级 allowlist 未实现**(独立 ADR 候选,当前 `env` 为全进程环境访问;宿主/MCP 可在子进程侧清理环境);逐效果授权粒度总表见 `docs/threat-model.md` §4.5。
- **传播**:调用带效果的函数,调用方必须声明同样(或更多)的效果,否则 M3029;效果清单就是审计清单。
- `main` 与 `test` 块是入口,声明自己需要的效果(main)或拥有全部效果(test)。
- 闭包在**创建处**继承所在函数的效果(已知限制:存入数据结构的闭包在 v0.2 不追踪调用点效果)。
- v0.2 仍然没有文件系统/网络/进程/随机数;后续版本以同样方式逐个开放为效果 + capability。

这个机制对 AI 生成代码的价值:凡是没标 `io` 的函数,可以放心推理它只做计算;审查"这段代码会不会打印/读时间"不再需要读实现。

### 14.1 受控不安全:`with unsafe` 与 `std.mem`(v0.54,C5)

> 参见:§18 std.mem 节(alloc/free 与 Ptr 方法的签名速查;门禁语义以本节为准)。

**原则:危险操作在签名里有一行字,在代码里有一个块;只有 C 原生后端真正执行。**

```ming
fn main() with io, unsafe {
    unsafe {
        let p = std.mem.alloc(2);   // Ptr[mut u8];失败 → M4011 panic(不伪装 null)
        p.store(65);                // u8 值,无隐式转换
        p.offset(1).store(66);      // offset 返回新 Ptr(保持 mut 性)
        print(str(p.load()));       // 65(u8 提升为 i64 打印)
        print(str(p.offset(1).load())); // 66
        print(str(p.is_null()));    // false
        std.mem.free(p);            // 谁分配谁释放(无 GC)
    }
    // 块外:只允许 let/赋值/return 传递与 p.is_null();读写与传参 → M3046
}
```

- **双门禁**:所在函数必须声明 `with unsafe`(否则 M3029,效果逐层传播——调用 `with unsafe` 的函数同样要求调用方声明);指针读写、`std.mem.alloc/free`、Ptr 实参必须在 `unsafe { ... }` 块内(否则 M3046)。块外只允许 `let q = p;`、赋值、`return p;` 与 `p.is_null()`。**含 Ptr 的容器/元组/结构体/枚举载荷同样受门禁约束**:块外 `Some(q)`、`H { p: q }`、`(q, 1)`、`vv.push(q)`、`Map` 值等 → M3046(递归类型谓词 `typeContainsPtr`);含 Ptr 的容器传给普通函数也拒绝。泛型调用点按**实参类型**判定;泛型体内被擦除的 `T` 无法静态判定时跳过(类型擦除的已知边界)。
- **闭包效果**:`unsafe { ... }` 块内定义的闭包,其函数类型携带 `unsafe` 效果——不能赋给纯函数类型变量、也不能传给纯函数参数(M3029);块内直接调用仍允许(所在函数已声明 `with unsafe`)。
- **类型面**:`Ptr[mut u8]`(可写)/ `Ptr[u8]`(只读);元素类型**仅 u8**(`Ptr[i64]` 报错);两者精确匹配、无隐式转换,`Ptr[u8]` 只能来自 extern 签名(或显式标注的只读槽)。方法四个:`load() -> u8`、`store(u8)`、`offset(i64) -> Ptr`、`is_null() -> bool`。
- **禁止面**(全部编译期拒绝):索引 `p[0]`(M3020)、算术与 `==`/`!=`(M3008)、字符串插值(M3012)、`print`/`debug`(M3002)、JSON(M3033)、Map 键(M3044)、`as` 转换(M3019)。移动用 `offset(n)`,空判断用 `is_null()`。
- **只有 C 原生后端可用**:`ming cc` 是唯一执行者——`Ptr[mut u8]` → `unsigned char*`、`alloc/free` → `malloc/free`、extern 槽接受/返回 Ptr。tree/VM 在 `std.mem.alloc/free` 与 Ptr 方法处以 **M4016[native-only-feature]** panic("unsafe 指针操作仅在 C 原生后端可用",退出码 101,逐字一致);wasm 资格拒绝 `with unsafe`,主程序回落 VM 得到同一 M4016。`ming build` 遇 `with unsafe` 显式回退源码模式(AOT 不可用并说明原因)。
- **分配失败**:`std.mem.alloc(n)` 在 `malloc` 返回 NULL 时 panic **M4011**(消息"内存分配失败:std.mem.alloc(n) 返回 NULL"),绝不返回"空指针"让程序继续。`alloc(0)` 在 C 侧分配 **1 字节**(`ming_alloc(n ? n : 1)`;malloc(0) 的返回值是否可解引用实现相关,Ming 不暴露该差异)。
- **诚实声明(悬垂/越界 UB 不捕获)**:Ming 只保证类型与效果门禁;`free` 后再 load/store、越过分配边界的读写都是**进程级未定义行为**,运行时不会 panic、也不会被 Ming 捕获(与 C 同一底线)。安全写法 = 自己记账长度并在界内访问。
- **Ptr 的值语义例外**:赋值/传参拷贝的是**地址本身**(不是内存)——同一地址的两个 Ptr 变量,经一个 `store` 另一个 `load` 可见(裸地址共享;§58 v58.12 锁定)。内存不是 Ming 值,这条例外是 C5 的明示语义。
- **调用签名**:`std.mem.alloc(n: i64) -> Ptr[mut u8]`、`std.mem.free(p: Ptr[mut u8]) -> ()`,均带效果 `unsafe`。

### 14.2 Slice 只读视图:`Slice[u8]` 与 `Vec.view`(v0.87,ADR-009 S2)

- **形态**:`Slice[u8]`——对**非 mut** `Vec[u8]` 绑定的零拷贝只读视图(地址+偏移+长度;复制 Slice = 复制视图引用,非数据拷贝——值语义世界的显式视图例外,ADR-009 §2.2)。
- **唯一构造入口**:`v.view(start: i64, len: i64) -> Slice[u8]`——`v` 必须是**非 mut** `Vec[u8]` 绑定的 Ident(mut 绑定/表达式接收者/非 u8 Vec 拒绝);`start`/`len` 负值或 `start+len` 越界 → **M4003 视图变体**(三引擎逐字)。
- **方法面白名单(只读)**:`len() -> i64`、`get(i) -> Option[u8]`、`at(i) -> u8`(越界 → M4003 视图变体)。
- **块内线性(核心约束)**:Slice **不可逃逸当前块**——不可 `return`、不可存入 Vec/Map/结构体/枚举/元组、不可传参(含内建/lambda 捕获/spawn)、不可再绑定/赋值、lambda 块尾/返回不可是视图——违反 → **M3051[slice-escape]**(编译期拒绝;理由:无借用检查器的语言里视图逃逸 = 悬垂风险,线性约束把生命周期钉在词法块内)。无标注 lambda 形参等值经 i64 标签位的形态为登记遗留边界(非分歧面)。
- **证明面**:Slice.len() 的静态证明义务复用 Vec len 符号机制(接入延后,ADR-009 §2.2);proven 不消除运行时检查(ADR-003 维持,消除通道仅 unsafe(cond)——远期,门槛见 ADR-009 §2.4)。
- **与污点面**:`Untrusted[Slice]` 不做(载体白名单不扩);Slice 创建仅接受净 Vec。
- **引擎面**:tree/VM 一致(view/at/越界三引擎逐字);wasm 不资格(具名回落);cc C1 拒绝(现状面)。

### 14.3 参数化效果:`fs` 路径授权(ADR-021,v1.9)

> 参见:§18 std.fs 节(内建函数签名速查)、§19 工具链(sanitize_cli_path/污点面)、docs/diagnostics.md(M3054/M3055 逐码语义)、docs/capabilities.md(参数化授权能力行)。

**原则:函数声明它只碰哪些路径;静态包含证明调用边界,运行时强制把守动态路径。**

```ming
use std.fs;

fn main() with io, fs("data/**") {          // 根授权 = main 声明的模式集
    match std.fs.read_file("data/a.txt") {   // 授权内:正常执行
        Ok(c) => print("\{c.char_len()} 字符"),
        Err(e) => print("\{e}"),
    }
    std.fs.read_file("secret.txt");          // 授权外 → M3054 具名 panic(exit 101)
}
```

- **语法(additive,裸 `fs` 100% 兼容)**:效果声明可带参 `with io, fs("data/**")`——带参效果与裸名效果自由混列。**裸 `fs`(无参数)语义不变 = 无界授权**,既有程序输出逐字节不变(零破坏锚)。v1.9 MVP 仅 `fs` 带参;`net`/`exec` 带参自 **v1.11 batch 3(ADR-022)** 起合法(见下方 batch 3 小节);net 的 `scheme` 键自 **v1.12 batch 4(ADR-023)** 放行(见 §14.3.2)。
- **授权模式文法(确定性,无 glob 引擎)**,三形态,其余形态解析层具名拒绝:
  1. **精确文件** `fs("data/x.csv")`——只授该路径本身;
  2. **目录前缀** `fs("data/")`——授 `data/` 下全部(含子目录**与目录自身**,P2-3a);
  3. **显式通配尾** `fs("data/**")` ≡ 目录前缀(显式写法);`fs("data/*")`——授直接子项(不含更深,仍不含目录自身)。
  匹配 = **P2-3a 起按词法规范化键比较**(`\`≡`/`、`.` 丢弃、`..` 折叠、相对保留前导 `..`、绝对/盘符/UNC 根处钳制、win32 仅 ASCII 大小写折叠;前导 `..` 目录/子项模式不向上逃逸:`fs("../")` 拒绝 `../../x`、`fs("../*")` 拒绝 `../..`;不调用 realpath、不做符号链接解析;NUL/畸形模式 fail-closed,UNC 冒号前缀 `//server/C:/a` 始终以 `/` 连接;后缀通配仅认原始 `/`,故 `fs("data\\")` 是精确 `data` 而非目录前缀)——`fs("data/")` 不再被 `data/../secret.txt` 或 `data/.\..\secret.txt` 前缀绕过;`data/./x`/`data/sub/../x`/`data//x` 归一后授权内允许。消息仍展示原始请求路径与原始声明模式(零消息改动);与 sanitize_path 的分工不变:污点净化仍推荐先过 sanitize_path,**符号链接/junction/8.3 短名仍不在匹配层——ADR-038(2026-12-28)已裁决保持词法授权+文档化残余(不改 realpath/非 OS 沙箱;授权层 Windows reparse/8.3/UNC/Unicode 本阶段不做;known-defects `fs-symlink-lexical-gap` documented-limit;`--root` 为工具面特例;P2-3a2a lstat parity 待做);POSIX 字面反斜杠别名残余见 §14.3 边界**。
- **静态包含(M3055[fs-effect-param-containment],编译期)**:调用方声明 fs(P) 可调用被调方声明 fs(Q) ⟺ ∀q∈Q ∃p∈P: p 覆盖 q。调用方裸 fs = 覆盖一切(向后兼容根);**被调方裸 fs = 无界要求 → 参数化调用方不可调**(M3055 静态 error);双方均参数化 → 逐模式判定,不满足列出未覆盖模式。
- **运行时强制(M3054[fs-path-denied],tree/VM 单点)**:强制点 = `callStd` fs 分派入口(tree/VM 共用;带 fs 效果的函数永不 wasm eligible,故该点即全部真实 fs 执行面)。**根授权** = main 的 fs 参数集;调用帧携带授权集——**子帧授权 = 被调方声明集**(MVP 简化:调用点已被 M3055 静态证明覆盖);未声明 fs 的帧与 lambda 透明继承所在函数的活跃集。全部 17 个 fs 内建(read_file/read_bytes/read_bytes_range/write_bytes/append_bytes/write_file/append_file/exists/is_dir/list_dir/make_dir/metadata/copy_file/rename/remove_file/remove_dir/remove_dir_recursive)进门禁——`copy_file`/`rename` 的源与目标**两个路径位**都检查。路径不在活跃授权集 → **M3054 具名 panic,exit 101**(与 M4016/M4017 同族:违反自身声明的效果边界),诊断对象含:请求路径、活跃授权模式集、当前函数名。
- **核心价值**:静态包含只能证"声明覆盖声明";**动态路径**(`fs.read_file(user_input)`——路径运行时才知)只有运行时强制能拦——"Agent 生成的代码只能访问指定路径"的兑现点。
- **零开销锚**:无参声明程序完全不进检查分支(活跃帧链无参数化 fs 时门禁短路)——既有 fs 程序输出逐字节不变。
- **边界与 batch 2 登记(诚实面)**:
  - **C 后端(batch 2 之二 fail-closed 具名门 → v1.12 batch 4 真实发射 MVP → v1.13 batch 5 载体批 16 内建 → v1.14 batch 6 net 发射 MVP,ADR-024/025)**:`ming cc` 现已对 **fs 五内建真实发射**(`read_file`/`write_file`/`append_file`/`exists`/`is_dir`,ADR-023 §2)——`ming_fs_*` 运行时直包 C stdio(fopen/fread/fwrite,零第三方依赖)、逐函数静态授权表(`fs_auth_<idx>[]` + 计数,同模式集共享一表)、`ming_fs_match` **严格复刻 interp/checker `fsPatternMatch` 三形态**(P2-3a 起先经 `ming_fs_norm` 词法规范化,同一路径×模式矩阵与 interp/checker 全等;符号链接/8.3 同样不处理)、调用点前置 `ming_fs_authorize` 强制——**越权时 stderr 首行与 interp M3054 逐字一致 + exit 101**(C 侧只复刻首行,panic 首行纪律);授权口径 = **每函数用其自身声明集**(与 tree/VM 帧授权在 C 可达形态集上等价;**裸 fs = 无界,零检查零表**)。载体面 = `Result[str,str]`/`Result[bool,str]`(ming_res 泛化 str/bool 载荷;`Untrusted[str]` 运行时擦除 ≡ str 穿透——`read_file` 签名形态),`exists`/`is_dir` 返回**裸 bool**(与既有语言签名一致),Result 消费走 unwrap/`let _ =` 丢弃两路径(match-on-Result 语句登记不做)。**其余 fs 内建**(metadata——Untrusted[Json] 载体,C 面无 Json 表示,载体泛化批独立裁决;其余 11 内建的 C 发射 = **v1.13 batch 5(ADR-024)已交付**,见 §14.3.3)与 **proc 调用**仍发射期具名拒绝 fail-closed(exit 1,不产 C 产物,授权绕过面不存在);**net 的 C 发射 MVP = v1.14 batch 6(ADR-025)已交付**——仅 `net.http_get`(http:// 明文;M3056 C 面前置强制;https 无 TLS = Err 具名;无重定向跟随/无代理 = 引擎能力差,如实登记;serve 与 http_request/http_request_opts 仍具名拒绝),见 §14.3.4。资格面 = `opts.fsEffects`/`sigExt4` **仅 cc 路径启用**(cbackend run 设定;wasm 路径 analyze 不传——带 fs 效果函数**永不 wasm eligible 现状不变**,主程序回落 VM 得 interp M3054 强制);非 fs 程序 C 产物逐字节不变(运行时按需发射,golden 零校准锚)。**WASM 宿主内强制**仍登记不预支;
  - **AOT 产物(v1.10.0 wire 已收口)**:`ming build` 产物 wire 携带 effectParams(仅参数化且无裸 fs 的 fn 写入;无参程序产物字节零变化)——**产物运行与源码同强度 M3054 强制(实测:同一越权程序源码/产物双模式 exit 101,消息逐字)**;本地函数记录级 fsAuth 三态(undefined/null/string[]);validateArtifact additive 不 bump,旧产物照常加载。tools AOT 缓存键含 compiler 指纹自愈;单文件 `ming run` 恒全量编译不受影响。
  - **REPL**:会话代码包在 `with <全集>` 裸效果 main 中执行(无界授权,现行为);
  - **词法规范化边界(P2-3a)**:`..`/分隔符/大小写/前导 `..` 不向上逃逸已由 `fsInDir`/`fsDirectChild` 三腿一致规范化(`fs("data/")` 拒绝 `"data/../secret"`/`"data/.\..\secret"`;`fs("../")` 拒绝 `"../../secret"`;`fs("../*")` 拒绝 `"../.."`;C 授权表显式长度防 NUL 截断);**符号链接/junction/8.3 短名/long-name 仍不解析**(**ADR-038(2026-12-28)已裁决**：授权层保持词法匹配+文档化残余,不改为 realpath/「解析后比较」;本阶段不做授权层 Windows junction/reparse/8.3/UNC/Unicode 大小写完备性,未来须可测性说明+独立 ADR;`known-defects` `fs-symlink-lexical-gap` documented-limit;MCP `--root` 的 realpath 围栏是工具面特例,不倒灌语言 `fs(...)`);**POSIX 字面反斜杠别名残余**:匹配层全平台 `\`≡`/`,POSIX 上含字面 `\` 的文件名会被当分隔符归一(如 `fs("data/")` 下 `data\x` 归一到 `data/x`),应避免此类文件名;后缀通配仅认原始 `/`(`fs("data\\")` 为精确 `data`);**推荐配合 `std.unstr.sanitize_path` 使用**(先净化后进 fs);
  - `net(host=...)`/`exec(allow=[...])` 参数化 = **v1.11 batch 3 已交付**(ADR-022,见下节);
  - **Agent 协议/hover 的 effects 渲染缺口(v1.9 复核 m2 登记)**:`ming/agent/queryTypeContext` 的 `effects` 数组与 hover/type 渲染当前只回效果**裸名**(参数形态不进协议 v1,带参显示为无界授权)——batch 2 或 hotfix 收口;消费方勿据协议 effects/hover 判定路径边界,路径级授权以 M3055 静态诊断与源码声明为准(§123 v123.20 同口径登记)。
- 示例:`examples/fs_effect_demo.ming`(授权内成功段)/`examples/fs_effect_demo_denied.ming`(授权外 M3054 段)。

#### 14.3.1 batch 3:参数化效果扩面 `net(host=)` 与 `exec(allow=)`(ADR-022,v1.11)

> 参见:docs/adr-022-net-exec-effects.md(裁决全文)、docs/diagnostics.md(M3056/M3057)、docs/capabilities.md(参数化授权能力行)。

**骨架沿用 fs 先例(ADR-021):授权三值(undefined 未声明 = 透明继承 / null 裸名 = 无界 / 参数集 = 强制)、单点强制 = `callStd` 分派入口、帧授权 = 被调方声明集、lambda 透明继承、零开销锚(裸效果程序门禁短路,输出逐字节不变)——全部同构。**

```ming
use std.net;
use std.proc;

fn main() with net(host = "api.example.com"), exec(allow = ["git", "make"]) {
    std.net.http_get("https://api.example.com/v1/x");   // host 命中:正常执行
    std.proc.exec("git", ["--version"]);                // 基名命中:正常执行
    std.net.http_get("https://evil.example/x");         // → M3056 具名 panic(exit 101)
    std.proc.exec("make", ["all"]);                     // → M3057 具名 panic(exit 101)
}
```

- **语法(ADR-022 §1)**:① **命名参数** `net(host = "api.example.com")`——键 = `host`,值 = 字符串字面量;② **数组参数** `exec(allow = ["git", "make"])`——值 = 字符串数组字面量(元素各为字面量;空数组 = 允许集为空 = 全拒,合法但无意义,如实允许)。注入卫生同 fs(expectStrLit 禁插值/变量,非字面量 M2001);**net 合法键 = `host` + `scheme`(`scheme` 自 v1.12 batch 4/ADR-023 §3 放行,见 §14.3.2),exec 合法键 = `allow`**——未知键/其他效果键名形态(`fs(scheme = ...)` 等)→ M2008 具名拒绝;混列/多参数 = **并集**(声明序去重);裸 `net`/裸 `exec` = 无界授权,语义不变(零破坏锚)。
- **net host 授权(M3056[net-host-denied],运行时)**:作用于 `net.http_get`/`net.http_request`/`net.http_request_opts` 三入口——请求 URL 的 **authority**(`://` 之后至首个 `/`、`?` 或 `#` 之前;含 `@` 的 userinfo → fail-closed 解析失败拒绝;无 userinfo 时端口前 host 段,端口号不参与授权)与活跃授权集比较(大小写不敏感;不做通配/子域)→ 否则 **M3056 panic exit 101**,消息含请求 host、完整 URL、活跃授权集、当前函数名。**URL 解析失败(无 `://`、userinfo、host 空)→ fail-closed 同码拒绝**。**初始门在连接前**——初始调用 panic 时 HTTP worker 尚未创建,绝不发起真实请求。**重定向逐跳复核(N-1 修复,2026-12-19 后续提交;`plan.md` §29/§150)**:参数化 net 下直连改手动跟随(≤20 跳)、代理循环(≤6 跳)在**下一跳 fetch/proxyOnce 之前**对解析后的每个 Location 重核 host+scheme(失败同码 M3056,span=调用点;首跳已发出,不是初始门意义的不发请求);Location 空/缺失/不可解析 fail-closed;跨 origin(scheme/host/port 变)剥离 `Authorization`/`Cookie`/`Proxy-Authorization`;裸 `net` 行为不变;同 host 跨 port 仍允许(端口不进授权维度);C 后端不跟随重定向不变。`net.serve` 是本地回环监听,无出站 URL,不在本门。

> ✅ **N-1 已修复(v1.27.1,2026-12-19,§150 43 条回环回归)**:`net(host = "...")`/`scheme` 参数化授权对重定向逐跳复核 host+scheme;直连手动跟随 ≤20 跳、代理 ≤6 跳;userinfo fail-closed;跨 origin 剥离 Authorization/Cookie/Proxy-Authorization;裸 net 不变。**v1.27.1 起包含本修复(v1.27.0 tag 仍含旧缺口)**;详见 [docs/threat-model.md](docs/threat-model.md) §4.5 与 [plan.md](plan.md) §29。
- **exec allow 授权(M3057[exec-cmd-denied],运行时)**:作用于 `proc.exec`——argv 首参(cmd)的**基名**(末 `/` 或 `\` 之后;`git` 与 `/usr/bin/git` 皆匹配 `git`)∈ 活跃 allowlist(精确相等)→ 否则 **M3057 panic exit 101**。**P2-3b 条目两形态**:无 ASCII 空白条目 = 上述 legacy 基名精确匹配(参数不限,旧消息逐字节不变);含 ASCII 空白(空格/制表/回车/换行/换页/垂直制表)条目 = **精确 argv 模板**:按 ASCII 空白切分(首尾修剪/连续折叠,无引号/转义/通配)为 token,argv[0] 基名须等于首 token 基名且其余参数个数相等、逐项 ===;含空白条目仅模板匹配(不按字面含空白基名);条目间 OR;空串/纯空白条目永不匹配(fail-closed);参数含空白或空字符串无法由模板表达(tokens 全非空;表达力边界非安全绕过,fail-closed)。活跃集仅 legacy 条目时 M3057 消息保持 v1.11 原文,含模板条目时模板感知消息(含参数列表与模板提示)。**spawn/spawn_all 底层穿透**:子任务 worker 内的 exec 走同一 `callStd` 强制点(子任务解释器根帧 = 被孵化函数自己的声明集,无独立旁路)——M3057 panic 经 join Err 回传逐字,外层存活。
- **域别名**:exec 是 proc 域的参数化拼写——`required proc ← with exec 满足`,反向亦然;`with exec(allow = [...])` 单独声明即授权 proc 域内建;裸 `proc` 帧 = exec 域无界(与裸 `exec` 同)。
- **静态包含(M3055 同码扩面,不新码)**:net/exec 各按自己的键集做包含判定(net = host 精确相等集合包含;exec = allowlist 子集;消息/`hint` 按效果名分域);被调方裸名 = 无界要求不可证明覆盖 → M3055;调用方裸名 = 无界覆盖一切(向后兼容根)。
- **C 后端(一行级扩展)**:`ming cc` 的 fs fail-closed 具名门(v1.10)**扩展覆盖 net/proc 调用**——`C1 不支持该程序形态:net.<名>(C 面无 net/proc 发射;fail-closed,ADR-022 batch 3)`(proc 同口径);C 产物不存在可执行 net/proc 的路径,授权绕过面不存在;仅声明不调用的程序照常编译。带 net/proc 效果的函数永不 wasm eligible(既有资格规则)——callStd 单点即全部真实执行面。
- **已知切片边界(ADR-022 §4 登记不做)**:`scheme` 参数 = **v1.12 batch 4 已交付**(ADR-023,见下方 §14.3.2);其余维持登记不做:host 通配/子域、端口语义、exec 参数级 allow = **P2-3b 已交付**(模板条目见 §14.3.1/§24;仍不做通配/引号转义/参数含空白表达/空字符串参数表达)、URL 解析的完整 RFC 语义(IPv6 字面量 `http://[::1]/` 仍按切片 fail-closed;userinfo `user:pass@host`(含带端口形态)一律 authority 含 `@` → fail-closed 解析失败拒绝——2026-12-19 N-1 修复时收紧,不再依赖切片偶然不匹配)。

#### 14.3.2 batch 4:net `scheme` 第二授权维 + C 后端 fs 真实发射 MVP(ADR-023,v1.12)

> 参见:docs/adr-023-c-fs-emission.md(裁决全文)、§14.3(C 后端边界 bullet)、docs/diagnostics.md(M3054/M3055/M3056)、docs/capabilities.md(参数化授权能力行)。

**scheme 是 net 域内的第二授权维:请求放行 = host ∈ host 授权集,且(未声明 scheme 键 ∨ URL scheme ∈ scheme 授权集)。C 后端 fs 从 fail-closed 具名门升级为五内建真实发射 + 授权表强制。**

```ming
use std.net;

fn main() with net(host = "api.example.com", scheme = "https") {
    std.net.http_get("https://api.example.com/v1/x");   // host + scheme 双命中:正常执行
    std.net.http_get("http://api.example.com/v1/x");    // scheme "http" ∉ {"https"} → M3056 具名 panic(exit 101,连接前)
}
```

- **语法(ADR-023 §3,additive)**:`with net(host = "h", scheme = "https")`——**scheme 键仅 net 效果接受**(`fs(scheme = ...)` 走"不支持键名参数"、`exec(scheme = ...)` 走"仅支持 allow 键",均 M2008 具名拒绝);值必须**纯字符串字面量**(禁插值/变量,M2001,注入卫生同 host);同一 `(...)` 内混列/多参数/重复键 = **并集**(声明序去重,同 host 口径);net 未知键仍 M2008(消息更新为 `效果 "net" 仅支持 host 与 scheme 键(ADR-022 §1/ADR-023 §3),得到 "<键名>"`)。
- **兼容裁决(零破坏锚)**:**未声明 scheme 键 = 任意 scheme 授权**(裸 `net` 与 `net(host = ...)` 均适用)——既有 net 程序运行时行为逐字节不变,M3056 三既有消息形态逐字节不变;声明了 scheme 的帧,host 拒绝消息追加 scheme 信息段(请求 scheme + 活跃 scheme 授权集)。
- **运行时强制(M3056[net-host-denied] 同码,scheme 消息变体)**:interp `netGate` 在 host 检查通过后追加 scheme 检查——URL scheme 段(`://` 之前)与授权 scheme **比较,大小写不敏感**(不白名单;2026-12-19 N-1 修复时统一为与 WHATWG URL scheme 小写规范化同口径;消息仍展示原文),越权 → **M3056 panic exit 101**(初始门在连接前;重定向由逐跳复核在下一跳连接前),消息含请求 URL、请求 scheme 与活跃 scheme 授权集 `net(scheme = "...")`,提示段注明"不声明 scheme 键 = 任意 scheme 授权";URL 解析失败变体不变(fail-closed 在 host 位先行具名)。scheme 授权随帧授权入栈/出栈承载(host 授权数组上的非枚举属性,VM 帧盲推零改动);AOT 产物面无 scheme(net 程序 `ming build` 恒源码回退,既有惯例)。
- **静态包含(M3055[fs-effect-param-containment] 同码扩 net-scheme 域)**:checker effectParams Map 新键 `net-scheme`(string[],并集声明序去重)——① 调用方声明了 scheme 集而被调方参数化 net 未声明 scheme = 任意 scheme 请求(无界要求)→ M3055(域具名消息);② 双方均声明 → 精确相等集合包含(∀q∈Q: q ∈ P),列出未覆盖 scheme;③ 调用方未声明 scheme 键 = 覆盖一切 scheme(直接通过,向后兼容);④ 被调方裸 net 由 host 域 M3055 具名,scheme 域不双报。hint 域具名(提示扩 `with net(host = "...", scheme = "...")` 或不声明 scheme 键)。
- **C 后端 fs 真实发射 MVP(ADR-023 §2)**:五内建 `read_file`/`write_file`/`append_file`/`exists`/`is_dir` 真实发射(见 §14.3 C 后端 bullet 全文)——ming_fs_* 运行时 + 逐函数授权表 + `ming_fs_match`(严格复刻 interp `fsPatternMatch`,同一路径×模式矩阵与 interp 全等)+ 调用点前置 `ming_fs_authorize`:**越权 → stderr 首行与 interp M3054 逐字一致 + exit 101**(C 侧首行纪律)。载体面 = ming_res 泛化 str/bool(`Result[str,str]`/`Result[bool,str]`;`Untrusted[str]` 运行时擦除 ≡ str),`exists`/`is_dir` 返回裸 bool,Result 消费 = unwrap/`let _ =` 丢弃两路径。诚实登记的引擎差异:C read_file 对非法 UTF-8 字节原样保留(interp 解码为 U+FFFD 替换)、Err 消息对 Node 形态尽力对齐(未映射 errno 回退 `ERR(<n>)` 前缀)——不承诺逐字。
- **独立审查修复(联调批二轮,零新增 M 码)**:① **纯 scheme-only 声明**(`with net(scheme = "s")` 无 host 键)= **空 host 集全拒形态**(与 `exec(allow = [])` = 全拒合法的既有空集先例同构,ADR-022 §1)——check 按 M3055 空集判定(host 域消息显示 `net()`;仅空对空/空被调方 vacuous 通过),运行时连接前 M3056(活跃授权集 `[]`),wire 空集照写——check/运行时/wire 三面一致;混列帧中 scheme-only 节点为其贡献 scheme 并集(帧级并集:跨参数化 net 节点取声明 scheme 的并集,**host 授权不因未声明 scheme 的节点扩宽**——`net(host = "a"), net(host = "b", scheme = "s")` 帧 = host {a,b} × scheme {s},host a 的 http 请求一并拒,方向 fail-closed)。② `Result[bool,str]` 的 `unwrap_err` 对 Ok 载荷按 **bool 口径**打印(`对 Ok(true) 调用 unwrap_err()`,三引擎逐字;专用 C 助手 `ming_res_b_unwrap_err`,非 rbool 程序产物逐字节不变)。③ `let r: Result[bool, str] = Err("x")` **构造面补全**(CTYPE.rbool 本就是 ming_res;此前 check 绿但 cc 具名拒绝"返回类型不符")。④ C 侧 Err 消息路径辅助 `ming_fs_errpath` 于 win32 超长(>2047 字节)相对路径下**静默截断**(仅影响 Err 消息文本,授权判定不受影响;"尽力对齐"家族,如实登记)。⑤ **C 链接补 `-lm`**(bin `ming cc` + 测试 harness 三处):`ming_float_str` 调 `floor`(libm,v0.41 起),Linux gcc 不自动链 libm——float-printing 程序 `ming cc` 曾链接失败(`-O2` 死码消除掩盖非 float 程序)、测试 harness `-O0` 全部现形;此为 **v0.41 起的预存 Linux 缺陷**(历届 CI 的 `run42 === null` 优雅跳过分支同时吞掉无 gcc 与链接失败 = 假绿),batch 4 测试 harness 的显式 `gcc-fail` 失败标记首次暴露;mingw-w64 libm.a 为 stub 加旗标无害,macos clang/libsystem 同接受(WSL gcc 13.3 + w64devkit gcc 16.2 双端实测)。
- **fail-closed 面不变**:非 MVP fs 内建(list_dir/make_dir/copy_file/rename/remove_*/read_bytes 系列/metadata)cc 仍具名拒绝(`C 面 fs 发射 MVP = read_file/write_file/append_file/exists/is_dir;…登记后续批,ADR-023 §5`);net/proc 调用仍具名拒绝(`C 面无 net/proc 发射;fail-closed,ADR-022 batch 3`)。资格面 `opts.fsEffects`/`sigExt4` 仅 cc 路径启用,wasm fs 永不 eligible 现状不变;非 fs 程序 C 产物逐字节不变(运行时按需发射)。
- **登记不做(ADR-023 §5,点名制)**:其余 fs 内建的 C 发射(list_dir/remove_dir 系列 = Vec[str] 载体批;copy_file/rename 双路径位)、net 的 C 发射(独立 ADR;**scheme 参数因此仅 interp 面生效**——C 产物不存在可执行 net 的路径,fail-closed 不变)、match-on-Result 语句、scheme 通配、URL scheme 大小写归一(RFC 完整语义)。

#### 14.3.3 batch 5:C 后端 fs 发射第二批 = 载体批(ADR-024,v1.13)

> 参见:docs/adr-024-c-fs-emission-2.md(裁决全文)、§14.3(C 后端边界 bullet)、docs/diagnostics.md(M3054/M4003)、docs/capabilities.md(参数化授权能力行)。

**batch 4 五内建(read_file/write_file/append_file/exists/is_dir)扩到 16 内建:bytes 载体、Vec[str] 载体、目录/删除面、copy_file/rename 双路径位全部真实发射。cc 的 fs fail-closed 面只剩 metadata 与 net/proc。**

- **11 内建(ADR-024 §1)**:`write_bytes`/`append_bytes`(Vec[u8] 实参)、`read_bytes`/`read_bytes_range`(Result[Untrusted[Vec[u8]],str])、`list_dir`(Result[Vec[Untrusted[str]],str])、`make_dir`/`remove_file`/`remove_dir`/`remove_dir_recursive`(Result[bool,str])、`copy_file`/`rename`(Result[bool,str],双路径位)。完成后 cc 的 fs fail-closed 面只剩 **metadata**(载体泛化批,见下方钉死模板)与 **net/proc**(batch 3 既有具名门)。
- **载体面**:
  - **Vec[u8] ≡ ming_vec 复用**——元素 long long 承载字节值,len/下标/既有 Vec 机械全复用;`ming_fs_read_bytes`/`ming_fs_read_bytes_range` 物化 ming_vec;write_bytes/append_bytes 序列化逐元素按 interp `u8VecToFile` 同口径校验(0..255,越界 → Err 消息尽力对齐);read_bytes_range 语义对齐 interp:8MB 单次上限(超限 → Err,消息含字节数)、start/len 非负、**短读合法**;`Untrusted[Vec[u8]]` 运行时擦除 ≡ Vec[u8](v0.77 第三载体先例)。
  - **Vec[str] = 新 `ming_vecs` 结构**(`{ ming_str* d; long long n; long long cap; }`)——`ming_fs_list_dir` 物化,顺序 = readdir 顺序(**平台目录序如实登记不承诺**;确定性断言语料用单条目目录,多条目只断言 len 相等 + 成员判定);`Untrusted[str]` 元素擦除 ≡ str。
- **消费面 MVP**:Vec[u8]/Vec[str] 均为 **len() + 下标读 + unwrap/print 透传**——下标越界 → **M4003 首行逐字**(消息与 interp Vec 下标同族);**Vec[str] 的 mut 操作(push/set)、for-in 与 `.get()` 方法具名拒绝**(C1 Unsupported;get 的 Option[str] 载荷 C 面无载体,登记载体泛化批——联调批具名化:未支持形态不再落入"let 推导 null"泛型消息);match-on-Result 语句仍不做(消费 = unwrap/`let _ =`,同 batch 4)。
- **授权表复用(零改动)**:`fs_auth_<idx>[]` 机制照旧;`copy_file`/`rename` 调用点前置**两次** `ming_fs_authorize`(源、目标,实参源码序 = interp args[0]→args[1] 同序)——越权 stderr 首行与 interp M3054 逐字 + exit 101。裸 fs = 无界零检查零表(不变)。
- **Err 载荷(诚实登记,同 batch 4 家族)**:C errno → `ming_fs_error` 扩词("readdir"/"mkdir"/"rm"/"rmdir"/"copy"/"rename" 等)对 Node 形态**尽力对齐,不承诺逐字**;M3054(授权)与 M4003(下标越界)门禁消息**承诺逐字**。
- **资格面与产物零校准**:`opts.fsEffects`/`sigExt4` 仅 cc 路径启用;wasm fs 永不 eligible 不变;非 fs 程序 C 产物逐字节不变(新运行时块按新旗标按需发射——usesFsRead 先例,v58.11 非 fs 指纹锚不受影响)。
- **符号链接语义分歧(独立审查 MAJOR-1,诚实登记——授权边界相关)**:`remove_dir_recursive` 的 C 实现(`ming_fs_rm_rf`)用 `stat`(跟随链接)+ `opendir` 递归,而 tree/VM 单一事实 = Node `rmSync(recursive,force)` 的 **lstat 语义**(树内 symlink 只摘链接本身、不进入目标)——分歧两形态:① 树内 symlink 指向外部目录时 C 腿会删到**授权前缀之外的目标内容**(fs("nest/") 的字面前缀授权被 symlink 间接越出)且返回 Err(树/VM 返回 Ok);② 根路径本身为 symlink 时同族(C 删目标内容 + Err;Node 摘链接 + Ok)。`rename` 的 Windows 摘除已存在目标位(`stat` 判定)对文件 symlink 同族(摘目标而非链接)。**原裁决 = 本批登记不修**:跨平台 lstat 修复(POSIX lstat + Windows REPARSE_POINT 判定)在本机 win32(无符号链接权限)不可实测,不承诺测过的面不交付;M3054 门禁对**请求路径本身**的字面前缀授权逐字不变;**修复候选 = lstat 语义批(点名制)**;此前已登记的"授权按字面路径匹配,推荐配合 `std.unstr.sanitize_path`"口径在此面同样适用。**ADR-038 裁决更新（2026-12-28，仅裁决落盘，实现未开始）**：操作语义层 **P2-3a2a** 按 lstat 语义批修 `remove_dir_recursive`/相关删除与 `rename`（POSIX `lstat` 不跟随 symlink 进目标树；Windows `REPARSE_POINT` 只摘链接不跟授权外；完整批落地前 C 对检测到的目录 symlink 先 fail-closed 具名 `Err` 不跟随删除；Linux/macOS CI 真 symlink、Windows 无权限 skip+文档；stability §4.2 零校准审计；非 fs 程序 C 产物逐字节不变）；**当前 C `ming_fs_rm_rf`/`rename` 行为未改**（known-defects `fs-rm-rf-symlink-lstat` P1 deferred）；授权层仍按词法匹配（不做授权层 reparse/8.3/UNC/Unicode 检测，`fs-symlink-lexical-gap` documented-limit），MCP `--root` realpath 围栏为工具面特例。
- **mkdir_p 反斜杠分隔符(独立审查 MINOR-2,联调批修复)**:`ming_fs_mkdir_p` 的分隔符游走 = `0x2F(/)` 恒计入 + `0x5C(反斜杠)` 仅 `#ifdef _WIN32`(POSIX 上反斜杠 = 合法文件名字符,Node mkdirSync 同口径;Windows 双分隔符 = Node win32 口径)——修复前 POSIX 上 `make_dir("a\\b")` 曾游走成 `a/`+`b/` 两层目录(三引擎分歧);双平台实测(win32: `w/a\b` → 两层、exists("w/a")=true;POSIX: 单目录、exists("w/a")=false)。
- **metadata 仍具名拒绝(钉死模板)**:`C1 不支持该程序形态:fs.metadata(C 面 fs 发射 = ADR-023 §2 五内建 + ADR-024 §1 十一内建;metadata 登记载体泛化批,ADR-024 §4)`——Untrusted[Json] 载体 C 面无 Json 表示,载体泛化批独立裁决。
- **登记不做(ADR-024 §4,点名制)**:metadata 的 C 发射(Untrusted[Json] 载体批)、Vec[str] mut/for-in、VecLit[u8] 字面量(除非 ming_vec 共享路径自然容纳则顺带)、match-on-Result 语句、net 的 C 发射(独立 ADR,点名制)、Err 消息逐字(平台形态,尽力对齐)。
- 支持矩阵:行 19(read_bytes_range)cc 格已按本批校准 ⛔ C1 → ✅(期望先行,联调批复核;tests/support_matrix/run.mjs 行内注释登记期望来源)。

#### 14.3.4 batch 6:C 后端 net 发射 MVP = net.http_get(ADR-025,v1.14)

> 参见:docs/adr-025-c-net-emission.md(裁决全文)、§14.3(C 后端边界 bullet)、docs/diagnostics.md(M3056)、docs/capabilities.md(参数化授权能力行)。

**cc 的 net fail-closed 面从"全部 net 内建具名拒绝"收窄为"http_request/http_request_opts/serve 具名拒绝":`net.http_get` 真实发射——http:// 明文 C socket + M3056 连接前强制。**

- **范围(ADR-025 §1)**:仅 **`net.http_get`**——返回 `Result[(i64, Untrusted[str]), str]` = **(status, body) 元组**(`http_request`/`http_request_opts` 需 Json/Map 载体 = 载体泛化批;`serve` = C 面服务端,独立裁决——两者仍发射期具名拒绝 fail-closed,拒绝模板以实现为准,联调批回校)。
- **载体与运行时(ADR-025 §2)**:① **元组载体 = 扁平特化**——新 `ming_hs { long long status; ming_str body; }` + Result 变体 `ming_res_hs { ok; status; body; e; }`(**无指针**;通用元组表示 = 载体泛化批);② **传输 = http:// 明文**——POSIX socket + winsock2(`#ifdef` 分派,win32 编译旗标条件追加 `-lws2_32`)+ HTTP/1.1 `GET path HTTP/1.1\r\nHost: ...\r\nConnection: close\r\n\r\n` 手写解析(状态行 + 头部至 `\r\n\r\n` + body);③ **M3056 C 面前置(连接前)**——逐函数静态授权表 `net_auth_<idx>[]`(host 集)+ `net_scheme_<idx>[]`(scheme 集,声明 scheme 键时),调用点前置 `ming_net_authorize(url)`:urlHostOf 切片(`://` 后至首个 `/?:`,解析失败 fail-closed)+ scheme 检查(声明 scheme 键时)——**越权 stderr 首行与 interp M3056 逐字一致 + exit 101**(首行纪律);裸 net = 零表零检查(零破坏);④ **污点**:body = `Untrusted[str]` 运行时擦除 ≡ str,`print(body)` 透传合法(v0.77 出向透传先例);⑤ **求值序**:url 实参物化 → authorize → 请求(#90 纪律)。
- **消费面 MVP**:let 二元 PTuple 解构 `let (s, b) = expr`(消费 http_get 的最小语言面);**match-on-Result 不做**(载体泛化批,同 batch 4/5)。
- **上限/超时(尽力对齐家族)**:响应 **8MB 上限**(对齐 interp CAP,超限 → Err,消息含字节数)、**35s 默认超时**(SO_RCVTIMEO + connect 阻塞容忍(登记),对齐 interp 35000ms)——Err 消息形态尽力对齐,**不承诺逐字**;M3056 门禁消息**承诺逐字**。
- **引擎能力差(如实登记,不承诺三引擎值相等)**:**无重定向跟随**(3xx 响应体原样 Ok 返回;tree/VM fetch 自动跟随)、**无代理**(C 直连;interp 面见 §14.3.5 的显式代理支持——**C 腿仍无**)、**https:// → Err 具名**(消息注明"C 腿无 TLS;https 用 tree/VM 引擎或改 http 明文"——Err 载荷而非 panic,与 Result 错误模型一致;树/VM https 成功时的三引擎值差 = 引擎能力面)。
- **资格面与产物零校准**:`opts.netEffects` 仅 cc 路径启用(fsEffects 同款旗标;wasm 路径 analyze 不传——**net 函数永不 wasm eligible 现状不变**,回落 VM 得 interp 强制);非 net 程序 C 产物逐字节不变(net 运行时/授权表按需发射;winsock 启动代码仅 win32 路径);v58.11 与 batch 4/5 产物指纹锚不受影响。**零新增 M 码**(M3056 复用)。
- **登记不做(ADR-025 §4,点名制)**:https 的 TLS(零第三方依赖纪律下 TLS 不可信自研;若未来裁决走系统 libssl = 独立 ADR)、~~代理环境变量支持~~(**interp 面已于 2026-12-06 补上,见 §14.3.5;C 腿维持不做**)、重定向跟随、http_request/serve 的 C 面(Json 载体/服务端 = 独立裁决)、通用元组表示、match-on-Result 语句、IPv6 字面主机(URL 切片 MVP 按 `:` 截断与 interp 同口径——interp 同限制,非本批新增)。
- 支持矩阵:**21 探针全查(grep 定位)——无 http/net 相关行,本批零校准**;若架构师希望增列(http_get 127.0.0.1 回环探针,载体批行 19 同款期望先行),交联调裁决(见 plan §4.36)。

#### 14.3.5 net 出站代理(env 驱动,tree/VM 面;2026-12-06)

> 动机:geo 受限环境下无代理则 **20 个自举工具全部不可用**(moltbook 实测 `403 geo_blocked`,连首页都封)。此前 GUIDE 把「代理环境变量支持」列为登记不做;本批补上 interp 面。

**环境变量**(业界惯例,零 API 面变更——不加内建参数、不加新效果):

| 变量 | 作用 |
|---|---|
| `HTTPS_PROXY` / `https_proxy` | https:// 出站走该代理 |
| `HTTP_PROXY` / `http_proxy` | http:// 出站走该代理 |
| `NO_PROXY` / `no_proxy` | 旁路清单(逗号分隔;支持精确 host、前导点 `.example.com`、通配 `*`) |

**实现**:代理存在时用 `node:http`/`node:https` + **CONNECT 隧道**(自定义 `https.Agent.createConnection`),复用 Node 的 HTTP/1.1 客户端(分块编码/响应解析不自写);**无代理时保持原生 `fetch`,行为与引入前逐字节一致**。支持 `user:pass@host:port` 形态的代理认证(转 `Proxy-Authorization: Basic`)。重定向手动跟随(≤6 跳,303/301/302 的 POST 降级为 GET)。

**为什么不用 Node 内建 `--use-env-proxy`**:实测 Node 24.11.0 该旗标对 `fetch` 与 `node:https` **均不生效**(加不加旗标出口 IP 不变);`NODE_USE_ENV_PROXY=1` 环境下 `fetch` 确实吃代理,但该变量非默认值,且 Node 18/20/22(CI 矩阵面)无此能力。本实现**不依赖 Node 版本与任何 env 开关**。

**已知边界(如实登记)**:
- **仅 interp(tree/VM)面**——C 后端仍无代理(ADR-025 §4 维持登记不做;C 直连)。
- 代理是**运行时环境**,不是语言面:同一程序在不同 `HTTPS_PROXY` 下走不同出口,**不属确定性承诺面**(与 `net` 本身的外部依赖同性质)。
- 代理认证只支持 Basic(不解析 `NTLM`/`Digest`)。
- 不校验代理返回的证书链(由 Node `tls` 默认策略决定)。

**实测**(2026-12-06,Node v24.11.0 / win32-x64):

| 场景 | 结果 |
|---|---|
| 无代理变量 + 直连 moltbook | `403 geo_blocked` |
| `HTTPS_PROXY=http://127.0.0.1:10808`(该代理不路由 moltbook) | `403 geo_blocked` |
| `HTTPS_PROXY=http://127.0.0.1:7897` | **`200`,1455 字节真实账号数据** |
| `NODE_USE_ENV_PROXY` 清空 + 代理 7897 | **`200`**(证明不依赖该开关) |
| `NO_PROXY=moltbook.com` / `.moltbook.com` / `*` | 旁路 → `fetch failed`(直连) |
| `NO_PROXY=example.com`(不匹配) | 走代理 → `200` |

## 15. 常量 const

```ming
const GREETING = "你好,Ming";
const LIMIT = 3;
const TABLE = [1, 10, 100];

fn main() with io {
    print(GREETING);
    for n in TABLE { print(str(n)); }
}
```

- 只接受**常量表达式**:字面量、算术/逻辑运算、字符串拼接、集合/元组字面量、其他常量的引用(M3031);不接受函数调用。
- 常量不可赋值(M3004);可用类型标注:`const N: i64 = 10;`。
- 循环定义会在编译期报出(M3031)。

## 16. 模块与可见性

> 参见:§18 标准库参考(std.* 模块清单与所属能力)。

```ming
// geom.ming
pub struct Point { x: f64, y: f64 }   // pub 才对外可见

pub fn dist(a: Point, b: Point) -> f64 {
    std.math.sqrt(...)
}

fn internal_helper() { ... }          // 私有

// main.ming(同目录)
use geom;

fn main() with io {
    let p = geom.Point { x: 0.0, y: 0.0 };
    print(str(geom.dist(p, p)));
}
```

- `use geom;` → 同目录 `geom.ming`;`use utils.math;` → `utils/math.ming`。
- `use std.math;` 导入标准库(别名 `math`);`std.*` 也可以不加 use 直接全限定使用。
- 只导入本地文件与 std;不支持 `pub use` 再导出(v0.2)。
- 循环导入报 M3025。

---

## 17. 测试

```ming
fn add(a: i64, b: i64) -> i64 { a + b }

test add_basics {
    assert_eq(add(1, 2), 3);
    assert(add(-1) < 0, "负数判断");
}
```

```bash
$ node bin/ming.js test mylib.ming
✓ mylib.ming::add_basics

1 通过,0 失败
```

- `test 名字 { ... }` 与函数同层;`ming test` 默认只运行**入口文件**里的测试;参数可为**目录**(递归发现 `.ming` 文件,跳过 `.`/`_` 开头目录、`node_modules`、`dist`、`.ming-cache`、`testdata`),逐文件跑其中的 `test` 块并输出按文件汇总 + 总计;目录无 test 块时给出明确提示并 exit 0(与单文件对齐)。目录模式下诊断统一归一为绝对路径并去重(同一被导入模块的诊断/警告只输出一次,per-file 计数按归属文件统计);全空目录(全部输入展开后 0 个 `.ming`)check/test 统一 exit 1。
- `--deny-warnings`(check/test,§23 Wave 1):出现任意 W3xxx 警告即 exit 1(无 error 也算失败);人读模式在 stderr 给一句含警告数的提示;`--json` 下 `ok` 反映"无 error 且无 warning",并附加 `deny_warnings`/`warnings`(check 目录模式另附 `files`/`results`/`summary:{files,errors,warnings}`;test 目录模式另附 `summary`/`per_file`)。不带该旗标时行为与输出逐字不变。
- `assert(cond, msg?)`、`assert_eq(a, b)` 失败时 panic 并打印两侧的 debug 值。
- 测试运行时 `print` 输出会被捕获,只在失败时展示。

---

## 18. 标准库参考

> 参见:§14 效果系统(效果全集与逐层传播——下列能力节标题均括注所属效果,调用方须在签名 `with` 声明)、§16 模块与可见性(`use std.x` 导入;`std.*` 亦可全限定直用)。

> **std API 元数据查询(§23 Wave 1 A5)**:`ming api` 列出全部 std 模块与函数——`ming api`(模块列表)、`ming api std.net`(模块全部函数)、`ming api std.net http_get`/`ming api net http_get`(单函数;模块名 `std.` 前缀可省)、`--json` 输出结构化结果。每个函数给出签名、效果、`panics:`(可能触发的 panic 码,如 M3054/M3056/M3057 授权拒绝、M4011/M4012 配额、M4001 非法参数;返回 Result/Option 且不 panic 者写「无」)与 `cost:`(简短复杂度/代价)。签名/效果单一事实来源 = `src/checker.js` 的 `STD_MODULES`,类型渲染直接委托 `checker.typeStr`(因此 `unit` 显示为 `()`,函数类型显示为 `(参数类型) -> 返回类型` 不带 `fn` 前缀,`Future[T]`/`Range[T]` 等同样覆盖);参数位特殊标记 `outstr`→`str`、`outbytes`→`Vec[u8]`、`jsonval`→`(JSON 兼容)`。`panics:`/`cost:` 来自 `src/stdmeta.js`(与 `STD_MODULES` 一一对应,由 `tests/docs_check.mjs` 第 9 项强制覆盖);`std.sync` 5 个函数在 `STD_MODULES` 中是占位形状(参数由 checker 特例解析),`json.parse`/`json.stringify_untrusted` 与 `bin.unpack_*` 6 个函数、以及 `base64.encode/decode`、`utf8.decode/encode`(ADR-036 T1)4 个函数、`compress.gzip/gunzip`(ADR-036 T3)2 个函数是载体分派签名(单类型位置无法表达;污载体实参返回污结果),这 19 个函数使用 `src/stdmeta.js` 的 `STD_SIG_OVERRIDES` 渲染**文本覆盖**(仅展示面,不改 checker 语义;以本节 §18 std.sync / std.json / std.bin / std.base64 / std.utf8 / std.compress 的权威签名为准)。**签名参数名取位置名**(`a`、`b`、`c`…),仅用于展示。

### prelude(无需导入)

| 名称 | 签名 | 说明 |
|------|------|------|
| `print` / `eprint` | `(int\|float\|bool\|str) -> ()` · 效果 `io` | 打印到 stdout / stderr |
| `str` | `(int\|float\|bool\|str) -> str` | 转字符串 |
| `debug` | `(任意非函数值) -> str` | 调试表示(字符串带引号) |
| `assert` | `(bool, str?) -> ()` | 断言 |
| `assert_eq` | `(T, T) -> ()` | 相等断言,失败打印两侧 |
| `panic` | `(str) -> !` | 中止(退出码 101) |
| `Some None Ok Err` | — | Option/Result 变体 |

> Vec 的方法族(含 ADR-036 T5 的急切适配器 `take/skip/enumerate/zip` 与 ADR-036 T2 Option C 的 `heap_*`/`bit_*`)不是 std 函数:不进 `STD_MODULES`/`STD_META`/`ming api`,也没有 `std.iter`/`std.collections` 模块;语义与边界见 §10 与下方「collections 的 Option C 用法」。

### collections 的 Option C 用法(ADR-036 T2 Option C,v1.26.x)

> **不是 `std.collections` 模块**:Option C 是既有 `Vec[T]`/`Map[K,V]` 的方法面扩展;没有新类型名、关键字、模块命名空间、诊断码或效果;`STD_MODULES`/`STD_META`/`STD_SIG_OVERRIDES` 与 `ming api` 计数保持 **24 模块/142 函数/19 override**(这些方法不进 stdmeta)。`Map.add(k)`/`Map.remove(k)` 便利 mut 方法已交付(P2-4a,§165;语义见 §10 与下方第 3 节)。

**1) `BinaryHeap` → `Vec[T]` 最大堆方法族**

```ming
let mut h: Vec[i64] = [3, 1, 4, 1, 5];
h.heapify();                 // 原地建最大堆 O(n)
h.heap_push(9);              // O(log n);新元素按 1 计费
let top = h.heap_peek();     // Option[i64] = Some(9);只读,非 mut
let x = h.heap_pop();        // Option[i64] = Some(9);O(log n);计费 0
```

- **最大堆**:堆顶 = 最大值(不是最小堆)。`heap_push(x: T) -> ()`(上滤 O(log n))、`heap_pop() -> Option[T]`(下滤 O(log n);空堆 `None`)、`heap_peek() -> Option[T]`(O(1);空堆 `None`;访问器返回副本,与 `Vec.first/last/get` 同口径)、`heapify() -> ()`(自底向上 O(n);空 Vec 无事;对已是堆的 Vec 再次调用幂等)。
- **mut**:`heap_push`/`heap_pop`/`heapify` 修改接收者,加入 `MUT_METHODS`,要求可变位置(`let mut h` 或 `mut` 形参;非 mut → 既有 **M3004**);`heap_peek` 不在 `MUT_METHODS`,只读接收者可用。原地语义/值语义与 `Vec.push/pop` 一致:mut 接收者原地改变;赋值副本/传参副本按值语义隔离(`mut` 形参只改形参副本,不写穿调用方)。`heap_pop` 返回已脱离堆的元素(同 `Vec.pop` 先例)`heap_peek` 按访问器口径返回副本。
- **元素类型限制**:`T` 只允许整数/浮点/str(与 `.sort()` 同口径;`resolveT` 后 `k` 为 `int`/`float`/`str`);其他元素类型(Vec[bool]、结构体、Vec[Vec[...]]、Result 等)报既有 **M3008**(消息含具体方法名与「只支持元素为整数/浮点/str 的 Vec」),不新增错误码。实参类型不符 M3002、arity 错 M3005。
- **比较口径与 NaN**:数值按 `<`/`>`;str 按 UTF-16 码元字典序(JS `<`,不是 locale);相等元素并列(重复值保留多次)。f64 的 NaN 与 `Vec.sort` 的 `a<b ? -1 : a>b ? 1 : 0` 比较器同口径——NaN 与任何值比较均返回 0,不额外定义 NaN 的堆序/可观察次序。
- **计费**:仅 `heap_push` 新元素按 1 计(`chargeAllocBytes(1, 调用点 span)`,同 `Vec.push`;超限 M4011 位置 = 调用点);`heap_pop`/`heap_peek`/`heapify` 均 0。
- **引擎**:tree/VM 共用 `callMethod`→`vecMethodImpl`(同一实现,输出逐字一致);wasm 无新导入——可资格数值 helper 内调用在 emit 期以 `非直接调用` 回落(`--strict-wasm` exit 2 点名 helper),shape 级不资格 helper 为 `wasm_status:"none"` exit 0,`main` 带 io 直调亦 none exit 0;`ming cc --emit-c` 以既有 C1 fail-closed 拒绝(exit 1 `C1 不支持`,不产 C 产物);AOT 产物由 VM `callMethod` 执行(不改 artifact wire/版本)。

**2) `BitSet` → `Vec[u8]` 位操作方法族(小端位序)**

```ming
let mut bits: Vec[u8] = [0u8, 0u8];
bits.bit_set(0); bits.bit_set(7); bits.bit_set(8); // 字节 = [129, 1] (0x81, 0x01)
let b = bits.bit_test(8);                           // true
let n = bits.bit_count();                           // 3(全部字节 popcount 之和)
bits.bit_clear(7);                                  // 字节 = [1, 1]
```

- **位序(小端)**:bit `i` 映射到字节 `i / 8` 的掩码 `1 << (i % 8)`;bit 0 是该字节的 LSB;最后一个合法位是 `len*8 - 1`。`bit_set(i: i64) -> ()`、`bit_clear(i: i64) -> ()`、`bit_test(i: i64) -> bool` 均 O(1);`bit_count() -> i64` 为全部字节 popcount 之和 O(n),空 Vec → 0。
- **元素类型限制**:只允许 `Vec[u8]`;其他元素类型(Vec[i64]/Vec[str]/Vec[bool]/Vec[Vec[...]] 等)报既有 **M3008**(消息含具体方法名与「只支持 Vec[u8](元素必须为 u8)」)。索引必须是 i64(否则 M3002)、arity 错 M3005。
- **越界**:`i < 0` 或 `i ≥ len*8` → 既有 **M4003** panic(exit 101),位置 = 调用点 span;消息与 Vec 索引越界同族:`<方法名> 索引越界:长度 <len>(位数 <len*8>),访问 <i>`。空 Vec 上任何 `bit_test`/`bit_set`/`bit_clear` 均 M4003;`bit_count` 空 Vec 返回 0。运行时用 BigInt 比较索引与 `len*8`(i64 极大值 9223372036854775807 不丢精度、不溢出);VM/tree/`--no-wasm` panic 消息与位置逐字一致。
- **mut 与标签**:`bit_set`/`bit_clear` 修改接收者(在 `MUT_METHODS`;非 mut → M3004);`bit_test`/`bit_count` 非 mut。置位/清除后元素仍为 u8 标签(`V.int(v, 8, false)`,值保持 0..255,`v | mask` / `v & ~mask`),不会拓宽为 i64 标签。
- **计费**:四个方法均 0(原地修改/查询,不新增容器元素)。

**3) `Set` → `Map[K,bool]`(文档化用法,无新类型;P2-4a 补 `add`/`remove`)**

```ming
let mut seen: Map[str, bool] = [:];
seen.add("a");                   // 便利 mut 方法:插入 a -> true(已存在则无操作)
if seen.has("a") { ... }         // 成员检测(按键存在判定)
seen.remove("a");                // 移除键(不存在则无操作);返回 ()
seen.set("b", true);             // 既有 Map 等价写法
let removed = seen.delete("b");  // bool;delete 即移出集合
let n = seen.len();              // 集合大小;is_empty()/clear() 同既有 Map
```

- **便利 mut 方法(P2-4a,§165)**:`Map[K,bool].add(k) -> ()` 插入 `k -> true`(键已存在则无操作,不改原值;新键按 `Map.set` 口径计 1,超限 M4011,重复 add 计 0);`Map[K,bool].remove(k) -> ()` 存在则移除、缺键无操作、计费 0;两者均要求 mut 接收者(非 mut → M3004),仅允许值类型为 bool 的 Map(其他值类型 → 既有 M3008 `.add()/.remove() 只支持 Map[K, bool](值类型必须为 bool);其他值类型不支持`),arity 1(M3005)、键类型不符 K(M3002);保持插入序(删除后重加移入末尾)/键显示/值语义(赋值/传参深拷贝)。`add`/`remove` 在 `METHOD_NAMES.map`/`MUT_METHODS`;wasm 对 `Map[K,bool]` 形状不资格(`--strict-wasm` `wasm_status:"none"` exit 0),`ming cc` 按既有 C1 fail-closed 拒绝。
- 亦可用既有 Map 方法:`set(k, true)` 插入(重复 set 不增条目/计费 1 次)、`has(k)` 成员检测、`delete(k)` 删除(返回 bool)、`len()`/`is_empty()`/`clear()`;迭代沿用 Map 插入序。约定集合成员存 `true`:`has(k)` 只看键是否存在,`set(k, false)` 仍保留该键,不要用 false 表示"不在集合中"——移除用 `delete(k)` 或 `remove(k)`。
- **键限制(ADR D3/T2C-3;v1.27.2 R2 修复后更新)**:承诺 **`str`/`bool`/`f64`/整数键（i64/i32/u8…，含 `Map[i64,bool]`）** 的 `Map[K,bool]` 集合用法(含 `add`/`remove`/`has`/`set`/`delete`/`len`/`is_empty` 与 keys/values/items/for-in 显示)。**R2 已修（v1.27.2）**：Map 值携带键类型标签 `__keyTy`（`{kind:'int',bits,signed}` / `{kind:'float',bits}` / `{kind:'bool'}` / `{kind:'str'}`），整数键的 `keys/values/items/debugStr/for-in` 显示为整型（`Map[u8,str]` → `{1: "a", 200: "b"}`）并保留窄整数位宽/符号（`Map[u8,str]` 键算术 `250u8 + 10u8` 按 u8 溢出 M4002；`Map[u64,str]` 大整数键算术按 u64 精确），`Map[f64,*]` 整值键仍为浮点（`{1.0: "a"}`），>2^53 的 i64 大整数键保持精确；wire map 可选 `kt` 字段携带标签（AOT `ming build` 常量 Map 与 `std.sync.spawn`/serve 跨任务一致；旧 wire/产物缺 `kt` 保持旧启发式行为）；不改键存储/Map 相等语义（裁决与实现说明见 `docs/adr-036-std-expansion.md` §8 R2；回归 §158 `v158.1–v158.11` 与 §165）。
- **未做**:不新增 `Set` 类型名/结构;无 O(1) `Deque`/`push_front`/`pop_front`(Vec 前端 `insert(0)`/`remove(0)` 为 O(n) 登记)。

**4) Deque 与范围限制**

- **无 O(1) 双端队列**:不提供 `Deque[T]` 类型,也不新增 `push_front`/`pop_front`。Vec 尾部 `push/pop` 保持 O(1) 摊还;若用既有 `insert(0, x)`/`remove(0)` 在 Vec 前端增删则为 **O(n)**(数组搬移),只登记该限制、不包装成双端队列承诺。真 O(1) deque 需新容器表示(Option B 或另立 ADR,不做)。
- **工具面现状**:`ming explain` 对 Vec 方法调用点仍为 `kind:"unresolved"`(note 说明方法/成员不在静态元数据范围,不假冒 std);LSP 对本地 `Vec`/`Map` 值仍不提供内置方法补全(`typeOfLocal` 仅 struct);方法不进 `STD_META`,无新模块。
- **诊断/效果面**:零新增诊断码/效果/关键字/类型;复用 M3008(元素/值类型限制)、M3004(mut 接收者)、M3002/M3005(实参类型/arity)、M3015(未知方法 nearest)、M4003(位越界)、M4011(计费超限)。

### std.math

`sqrt pow abs floor ceil round min max exp ln sin cos tan` + **v0.29 补全**:`asin acos atan atan2(y, x) sinh cosh tanh log2 log10 cbrt hypot(a, b)` — 均为 f64(实参必须显式 f64,int 不隐式转换);`pi` `e` 为常量函数。全部纯函数,wasm 导入桥接(eligible 函数内零回落)。

### std.str(纯函数,v0.58;index_of v0.77)

| 函数 | 签名 | 说明 |
|------|------|------|
| `join` | `(Vec[str]) -> str` | **单次 O(n) 拼接**(v0.58;Builder 方案的最小替代,plan §4.3.5):依序连接,空 Vec → `""`,语义与 `+` 循环逐字相等;`use std.str;` 后 `str.join(v)` 调用(裸 `str(42)` 仍内建;模块级 `fn str` 遮蔽调用时模块 fn 赢)。纯函数,无效果声明即可调用。**v0.59(#49)起按结果长度计入 `--max-alloc` 配额**(与 Vec 方法 join / `+` 同口径;紧配额下可能 M4011) |
| `index_of` | `(hay, needle) -> Option[i64]`(v0.77,ADR-007 清单 4) | 子串定位:**返回字符(码点)下标**,与 `.char_len`/`.slice_chars` 同口径(非 UTF-16 码元——含增补平面字符时两口径才会分歧);未找到 → `None`(与 Vec.index_of 一致用 Option 承载,无 -1 哨兵)。hay 是**载体感知参数位**(污 str 合法流入纯函数计算,输出 = 位置标量净,污点在计数上终结——污值代数的定位原语);needle 保持净槽(污模式 → M3049)。纯扫描不计费 |

**与 Vec 方法 `join` 的 API 不对称(如实说明)**:`v.join(sep)`(Vec 方法,带分隔符)与 `str.join(v)`(std 函数,无分隔符)是两个不同的 API;`use std.str` 下局部变量 `str` 遮蔽导入时,`str.join(sep)` 按局部值的 Vec 方法解析(遮蔽守卫)。**分配记账(v0.59 #49 已对称化)**:Vec 方法 `join` 与 `std.str.join` 均按结果长度计入 `--max-alloc`(v0.58 时 std join 不计费,该不对称已消除);`std.str.join` 在紧配额下与 `+`/Vec join 一样可能 M4011。wasm 层:含 `str.join` 调用的函数非直接调用形态 REJECT(`--strict-wasm` 可见回落,不影响语义);C 后端 C1 发射期显式拒绝。

### std.base64(纯函数,ADR-036 T1)

RFC 4648 标准字母表(`A–Z a–z 0–9 + /`),固定 `=` 填充,无换行;纯函数,无效果(调用方无需声明 `with`)。

| 函数 | 签名 | 说明 |
|------|------|------|
| `encode` | `(Vec[u8] \| Untrusted[Vec[u8]]) -> str \| Untrusted[str]` | 空输入 → `""`;输出长度 `4*ceil(n/3)`;按输出 UTF-16 长度计费;输入污 → 输出污 `str` |
| `decode` | `(str \| Untrusted[str]) -> Result[Vec[u8], str] \| Result[Untrusted[Vec[u8]], str]` | **严格解码**,见下;按输出字节(元素)数计费 |

**严格解码规则**(与 Node `Buffer.from(s,'base64')` 的宽松行为**故意不同**):① 长度必须是 4 的倍数(空串 `""` → `Ok([])`);② 只接受标准字母表与 `=`——任何非 ASCII、空白/换行、URL-safe `-`/`_`、内部 `=` → `Err`;③ `=` 只出现在最后 1–2 位,且同一 quadruple 中数据字符数必须为 2 或 3(无 `=` 则 4);`====`/`A===`/`AB=C` → `Err`;④ **非零尾随位 → `Err`**(`AB==` 的 `B` 低 4 位非零故非法、`AA==` 合法——保证一个字节序列 ↔ 一个 base64 串);⑤ 输入是 UTF-16 字符串但只接受 ASCII 码元(`>0x7F` → `Err`)。**Err 文本只含 0 基位置/长度与固定原因,绝不回显输入内容**(污值安全;`Err` 恒为净 `str`)。

**载体感知(D4)**:`Untrusted[Vec[u8]]` 送 `encode` → `Untrusted[str]`(输入 `__taint` 时输出保污);`Untrusted[str]` 送 `decode` → `Result[Untrusted[Vec[u8]], str]`(输出 Vec 置 `__taint=true` 且字节元素为污域 i64 标签,与 `fs.read_bytes`/`str.to_bytes` 同形);净输入 → 净输出。纯函数只读实参;仅配额 `M4011`(结果创建后按调用点 span 计)。wasm/C:非 `math` 直调 → wasm 回落(`--strict-wasm` 可见)、`ming cc --emit-c` C1 具名拒绝(不写发射)。

### std.utf8(纯函数,ADR-036 T1)

字节级 UTF-8 严格编解码与边界;纯函数,无效果。Err 格式 = `utf8:字节偏移 <0 基字节偏移>: <固定原因>`(原因:序列被截断/过长编码/编码了代理项/码点超过 U+10FFFF/非法续字节(期望续字节处取到非续字节)/游离续字节(序列首位即 10xxxxxx)/非法首字节),不回显输入内容。

| 函数 | 签名 | 说明 |
|------|------|------|
| `is_valid` | `(Vec[u8]) -> bool` | 严格 UTF-8 合法性:拒绝过长编码(`C0 80`/`E0 80 80`/`F0 80 80 80`)/代理项编码(`ED A0 80`)/`>U+10FFFF`/截断/游离续字节/非法续字节;**BOM 作为内容允许**;不分配结果、不计费。参数位 `'outbytes'`:接受净/污字节,返回净 `bool` |
| `decode` | `(Vec[u8] \| Untrusted[Vec[u8]]) -> Result[str, str] \| Result[Untrusted[str], str]` | 严格解码;**保留 BOM**(不隐式剥离);空 → `Ok("")`;非法 → `Err`(只报 0 基字节偏移 + 固定原因);输出按 UTF-16 长度计费;污入 → 污出 |
| `encode` | `(str \| Untrusted[str]) -> Result[Vec[u8], str] \| Result[Untrusted[Vec[u8]], str]` | **严格编码**:输入含孤立代理项即 `Err`(位置 = 0 基 UTF-16 索引);合法输入按 UTF-8 编码;输出按字节数计费;污入 → 污出 |
| `char_count` | `(Vec[u8]) -> Result[i64, str]` | 数 **Unicode 标量值**个数;不构造 str;非法 → `Err`(同 decode);不计费。参数位 `'outbytes'`(接受污字节,返回净结果) |
| `char_boundary` | `(Vec[u8], i64) -> bool` | 结构边界:`0 ≤ b ≤ len` 且(`b == len` 或 `a[b]` 不是 `10xxxxxx` 续字节);**不**检查整串合法性(配合 `decode`/`is_valid` 用);越界 → `false`。参数位 `'outbytes'` |

**`utf8.encode` 严格 vs `str.to_bytes` 宽松(明文区分,既有行为不变)**:需要对任意字符串做宽松 UTF-8 编码(孤立代理项按 U+FFFD 替换)用 `s.to_bytes()`;需要「先验证再编码」(孤立代理项 → `Err`)用 `std.utf8.encode`。例:`"\u{D800}"` → `utf8.encode` 返回 `Err`(UTF-16 位置 0),而 `"\u{D800}".to_bytes()` 仍得 `[239, 191, 189]`(3 字节)、`byte_len()` = 3。

### std.unicode(纯函数,ADR-036 T1)

码点/标量值算法(纯算法,不查 Unicode 属性表、不引入 ICU 版本依赖);纯函数,无效果。

| 函数 | 签名 | 说明 |
|------|------|------|
| `char_len` | `(str) -> i64` | **码点**数量;与 `s.char_len()` 同口径(共享同一 helper,禁止两份实现);孤立代理项按 1 个码点计。参数位 `'outstr'`:接受 `Untrusted[str]`,返回净 `i64` |
| `codepoints` | `(str) -> Vec[i64]` | 每码点一个 i64(JS `[...s]`/`codePointAt(0)`);**孤立代理项按 UTF-16 码元值 `0xD800–0xDFFF` 出现**;仅净 `str`;输出元素数计费 |
| `is_scalar` | `(i64) -> bool` | `0 ≤ cp ≤ 0x10FFFF` 且非 `0xD800–0xDFFF`;无 panic |
| `from_codepoint` | `(i64) -> Result[str, str]` | 非标量 → `Err`(只报值域问题、不回显输入);`String.fromCodePoint`;输出 str 按 UTF-16 长度计费(1 码点 = 1–2 码元) |

**码点 / 标量值 / 字节三分**(不混用):「字符」= Unicode 码点(与现有 `str.char_len/chars/get/slice_chars/index_of` 一致);「标量值」= 排除孤立代理项的码点(`is_scalar`/`from_codepoint`);「字节」= UTF-8 字节(`Vec[u8]`,`std.utf8`)。`std.utf8.char_boundary`/`char_count`/`decode` 保证按字节切分不切在多字节序列中间;`std.unicode.codepoints` 与 `std.utf8` 的编码互换对合法标量串精确往返,对含孤立代理项的串显式不承诺(`utf8.encode` 走 `Err`,既有 `to_bytes` 走 U+FFFD 替换)。`std.unicode.chars` 不新增(用既有 `str.chars()`)。`from_codepoint(codepoints(s)[i])` 对孤立代理项会 `Err`(标量值定义)。

### std.compress(纯函数,ADR-036 T3)

使用 Node 内置 `node:zlib`(零第三方依赖);纯函数,无效果(调用方无需声明 `with`)。

**跨版本确定性边界**:同一 Node/zlib + 同一输入 → 压缩字节逐字节相同;**不承诺**跨 Node/zlib 版本或跨平台压缩字节相同(压缩流由 zlib 实现决定;测试只钉往返、头字段与同进程确定性,不钉整段压缩串黄金)。**解压炸弹/配额边界(诚实登记)**:`max_out` 必填且合法域 `1..268435456`(256 MiB);`--max-alloc` 在成功解压后按输出字节计费;zlib 同步 convenience API 的临时输出缓冲峰值由 `max_out` 硬上限约束,`--max-alloc` 不阻止那一瞬间的临时内存(ADR-036 §4.3/§6.5)。

| 函数 | 签名 | 说明 |
|------|------|------|
| `gzip` | `(Vec[u8] \| Untrusted[Vec[u8]]) -> Result[Vec[u8], str] \| Result[Untrusted[Vec[u8]], str]` | 单成员 gzip,压缩级别固定 `6`;**头归一**:MTIME(偏移 4–7)=0、OS(偏移 9)=255(unknown),不改动 CRC32/ISIZE;zlib 内部失败 → `Err`(`compress:gzip 压缩失败`,固定中文,不透传 zlib 英文消息);成功创建后按输出字节(元素)数计费;污入 → 污 `Vec[u8]`(`__taint` + 元素 i64 标签,同 base64) |
| `gunzip` | `(Vec[u8] \| Untrusted[Vec[u8]], b: i64) -> Result[Vec[u8], str] \| Result[Untrusted[Vec[u8]], str]` | `b = max_out`(字节),必须 `1 ≤ max_out ≤ 268435456`,否则 `Err`(`compress:max_out 超出范围(须 1..268435456)`)——**0 也必须 Err**(不得传给 zlib:Node `maxOutputLength` 要求 ≥1);用 `zlib.gunzipSync(buf, {maxOutputLength: maxOut, info: true})` 支持多成员拼接;其 `engine.bytesWritten`(实际消费的输入字节数)必须等于 `buf.length`,**任何尾随字节(含 0 填充及其后任意内容)** → `Err`(`compress:非法 gzip 数据`;Node/zlib 默认把成员后的 0 字节当填充并忽略其后输入,本实现按消费字节收紧);输出超限 → `Err`(`compress:解压输出超过上限`);`ERR_OUT_OF_RANGE` 防御映射 → `Err`(`compress:解压参数非法`);成功解压后按输出字节(元素)数计费;污入 → 污 `Vec[u8]` |

**Err 合同**:所有 `Err` 文本固定为 `compress:` 前缀 + 固定中文原因(只含原因,不含输入内容),因此污值不经 `Err` 洗白(`Err` 恒为净 `str`)。固定文本:`压缩失败`(`compress:gzip 压缩失败`)、`非法 gzip 数据`、`解压输出超过上限`、`max_out 超出范围(须 1..268435456)`;防御/兜底:`compress:解压参数非法`(`ERR_OUT_OF_RANGE`,合法域已特判、正常不可达)与 `compress:gzip 内部错误`(未知 zlib 错误/异常形态兜底)。`panics:` 仅 `M4011(内存配额)`。**载体感知**:`Untrusted[Vec[u8]]` 实参 → `Result[Untrusted[Vec[u8]], str]`(污进污出);净实参 → 净返回。纯函数只读实参;wasm 无新导入、C 无新发射(`--strict-wasm` 两形态与 `ming cc` C1 拒绝同其他新 std)。

**尾随字节检查(边界说明)**:Node/zlib 默认把 gzip 成员后的 0 字节当尾部填充并忽略其后全部输入(成员 + `[0,0x58]`、多成员 + `[0,0x58]` 等都会被当成合法);本实现用 `zlib.gunzipSync(buf, {maxOutputLength, info: true})` 的 `engine.bytesWritten`(实际消费的输入字节数)与 `buf.length` 比对,任何不相等(含单个/多个 0 填充、0 填充后接非零垃圾、多成员后尾随)均判 `compress:非法 gzip 数据`。合法 gzip(末字节为 0 或非 0,例如未压缩 16 MiB 的 ISIZE 高字节为 1)、空 gzip、多成员(无尾随)均相等并正常 Ok。Node 18+ 的 convenience sync `info` 选项已核实(Node 18 文档 Class Options 含 `info`;`engine.bytesWritten` 自 v10.0.0 起存在),不依赖 Node 26 新增的 `rejectGarbageAfterEnd`。无额外试解,复杂度仍为 O(n + 输出);每次 zlib 调用的输出缓冲受 `max_out` 约束,`--max-alloc` 不阻止 zlib 调用瞬间的临时内存。

### std.flag(纯函数,ADR-036 T4)

CLI 长选项解析;纯函数,无效果。签名:

`fn parse(args: Vec[Untrusted[str]], bools: Vec[str], values: Vec[str]) -> Result[(Map[str, Untrusted[str]], Vec[Untrusted[str]]), str]`

- `args` = `main` 收到的 argv(不含程序名,类型即 `Vec[Untrusted[str]]`);`bools` = 不接受值的长选项名;`values` = 需要值的长选项名(两者都是干净的用户字面量/spec)。
- 语法(v1,刻意最小):仅长选项 `--name`(bool)与 `--name=value` / `--name value`(value);**不支持短选项**(`-v` → `Err`);`--` 之后全部为位置参数;单独 `-` 是位置参数;以 `-` 开头但不在声明内的 token → `Err`;value 选项的 `--name` 后取下一个 token 作为值(**即使它以 `-` 开头**,如 `--n -5`),缺失 → `Err`;bool 选项带 `=...` → `Err`;重复出现同名选项:**最后一次胜出**,Map 插入序保持在第一次出现的位置(确定性)。
- `Err` 只含 0 基参数位置与固定原因(如 `flag:第 0 个参数:未知选项` / `短选项不受支持` / `bool 选项不接受值` / `选项缺少值`),**不回显 token**;**不**把 `Err` 变污(恒净 `str`)。
- **spec 非法**(空名/重复名/同时出现在 `bools` 与 `values`/名字含 `=` 或空白)→ `M4001` panic(程序员错误;spec 是净值可进消息,与 `fmt.align`/`re` 非法模式同族)。
- 返回 `Ok((flags, positional))`:keys = 声明的干净名字;值类型 `Untrusted[str]`(bool 选项出现时值为 `"true"`,仅用于 `has()`/存在性判断;value 选项值为 argv 原串——**保持污**);`positional` 保持原序保污。调用方用 `flags.has("verbose")`/`flags.get("output")`(返回 `Option[Untrusted[str]]`,在 `Untrusted[str]` 方法面里继续 `parse_i64`/`sanitize_cli_path`/打印/写文件)。
- 复杂度 `O(总字符数 + 输出条目数)`;分配:结果 Map 条目 + positional 元素各按 1 计(值字符串复用 argv,不重复计费);`Err` 路径 0;`panics:` `M4001(非法 spec), M4011(内存配额)`。纯函数只读实参。
- **运行时污标记边界(如实登记)**:真实 `main(args)` 的 argv 元素运行时**无** `__taint`(其 `Untrusted[str]` 是编译期标签;`interp.js`/`vm.js` 直转 `V.str`,属既有口径、另议,不改真实 argv 交付点);`flag.parse` 对全部输出 `Untrusted[str]` 统一 `taintStr` 打标(bool 合成值 `"true"`、value 与 positional 均满足运行时标记不变量,内容不变、不因 `taintStr` 额外计费),因此 `flags.get(...).unwrap().to_bytes()` 的元素按污域 i64 标签处理(不再是 u8;与真实 argv 未打标的既有口径区分)。

### std.io

> 参见:§14 效果系统(能力 `io`)、§16 模块与可见性(`use std.io`)、§18 std.unstr 节(read_line 返回污值的消费与净化)。

`read_line() -> Untrusted[str]` · 效果 `io` — 读一行(去换行);EOF 返回 `""`。**v0.61 起返回标污**(窄源来源之一):结果按 §18 污值代数消费(解析/计数/谓词/保污变换)、声明 `Untrusted[str]` 形参透传、`print` 出向透传回显,或经 `std.unstr.sanitize_*` 净化后当 `str` 用(当路径/进 debug/插值 → M3049/M3050)。EOF 空串同理标污(空串经 sanitize_cli_path/sanitize_path 判 Err/Ok 见各自语义)。

`read_to_end() -> Untrusted[str]` · 效果 `io` — stdin 全量读取。**v0.77 审查 M1 补裁翻转**:与 `read_line` 同源同污(stdin 输入不可信),结果按 §18 污值代数消费、按污槽承接;此前登记的口径差异已消除。

### std.time

| 函数 | 签名 | 说明 |
|------|------|------|
| `now_ms` | `() -> i64` · 效果 `time` | 墙钟毫秒时间戳 |
| `sleep` | `(i64) -> ()` · 效果 `time` | 同步睡眠(毫秒;v0.10) |
| `monotonic_ms` | `() -> i64` · 效果 `time` | **单调时钟**(测耗时;不受系统调钟影响;v0.25) |
| `date_parts` | `(i64) -> Json` · 效果 `time` | 本地时区分解:{year, month, day, hour, min, sec, weekday(1=周一)}(v0.25) |
| `format_iso` | `(i64) -> str` · 效果 `time` | 本地时区 ISO 8601(YYYY-MM-DDTHH:mm:ss)(v0.25) |
| `parse_iso` | `(str) -> Result[i64, str]` · 效果 `time` | 解析 ISO 8601(本地时区)(v0.25) |

### std.json(纯函数,v0.10;Untrusted[Json] 投影 v0.68)

**动态 JSON 类型 `Json`**:`parse` 产生,访问器按需取用;自身可再序列化;结构相等(`==`)。

| 函数/方法 | 签名 | 说明 |
|------|------|------|
| `parse` | `(str) -> Result[Json, str]`;**载体感知(v0.77,ADR-007 清单 5)**:`Untrusted[str]` 实参 → `Result[Untrusted[Json], str]` | 解析;错误带位置。按实参载体分派:污 str → 污 Json(投影表全套消费面直接适用),净 str → 净 Json(逐字不变)——两域接缝就此闭合,污内容不可能经 parse 洗白 |
| `stringify` | `(JSON 兼容类型) -> str`;`Untrusted[Json]` → **M3049** | **静态检查兼容性**(M3033) |
| `stringify_untrusted` | `(JSON 兼容类型) -> str`;污值代数:`Untrusted[Json]` → **`Untrusted[str]`**(v1.5,ADR-016 §2.2) | **污进污出序列化**(Json→str 第二出口):污 Json 编码为串**保污**——产出只能流出 out 槽位(`print` 出向透传 / `write_file` 内容 / **http body 出向透传**);回流计算面(插值/`debug`)→ M3050、净标注直收/复合赋值 → M3049,洗白旁路不存在。**净 Json 同时接受 → 净 str**(既有 `stringify` 零迁移,两函数并存);模块调用 `std.json.stringify_untrusted(uj)` 与投影形式 `uj.stringify_untrusted()` 双形式(v0.58 口径)。纯函数,wasm/C 资格按既有 Json 函数同判 |
| `.is_null is_bool is_num is_str is_arr is_obj` | `(JSON) -> bool` | 类型判定 |
| `.as_bool as_num as_str` | `(JSON) -> Option[...]` | 取标量 |
| `.as_arr as_obj` | `(JSON) -> Option[Vec[Json] / Map[str, Json]]` | 取容器(**副本**) |
| `.get(k) .at(i)` | `(JSON, str/i64) -> Option[Json]` | 对象键/数组下标 |
| `.eq(other)` | `(JSON, JSON) -> bool` | 结构相等 |

**接收者 `Untrusted[Json]` 的投影表(v0.68,ADR-004——污进污出,载体随投影收窄)**:serve handler 形参等污值取值时,访问器按接收者载体分派:

| 方法(接收者 `Untrusted[Json]`) | 返回类型 | 污点语义 |
|------|------|------|
| `.get(k) .at(i)` | `Option[Untrusted[Json]]` | 子树整树污(递归) |
| `.as_str()` | `Option[Untrusted[str]]` | **载体收窄为 str**——接污值代数全套面(§18:28 方法代数 + sanitize 族),污点不因投影消失 |
| `.as_num()` | `Option[f64]` | 净值(污点在数值上终结) |
| `.as_bool()` | `Option[bool]` | 净值 |
| `.as_arr()` | `Option[Vec[Untrusted[Json]]]` | 容器载荷保污(副本语义不变) |
| `.as_obj()` | `Option[Map[str, Untrusted[Json]]]` | 容器载荷保污(副本) |
| `.is_null .is_bool .is_num .is_str .is_arr .is_obj` | `bool` | 净值(谓词) |
| `.eq(other)` | `bool` | 净值(实参净污均可) |

- 投影表外的方法 → **M3050**;`json.stringify(Untrusted[Json])` → **M3049**——净出口在类型层闭合(污点树不能经 `stringify` 整体变成**净**字符串流进日志/文件/HTTP 体);**污进污出变体 `stringify_untrusted` 已落地(v1.5,ADR-016 §2.2)**——产出恒污 `Untrusted[str]`,消费面 out-only(见上表行),洗白旁路仍不存在。
- `json.parse` 的载体分派(**v0.77 两域接缝闭合,ADR-007 清单 5**;机制先例 = v0.68 投影表"按接收者载体分派"):污 str 实参 → **`Result[Untrusted[Json], str]`**(污进污出——文件/网络/进程内容解析出的 Json 整树污,经投影表消费);净 str → 净 Json 逐字不变(既有调用零迁移)。与 `stringify` 拒绝污值(M3049)对称——**读侧污进污出、写侧整体出口闭合**,v0.68 登记的接缝就此关闭。污载体非 str(如 `Untrusted[Json]`)的实参 → M3049。
- 污值构造唯一入口:`std.unstr.mark_json(Json) -> Untrusted[Json]`(§18——**标脏入口非净化器**);**响应方向 handler 返回 Json 不标**:回显透传(`req` 或其子值直接进响应构造)被 M3049 免费拦截,echo 合法形态 = 投影 + 净化 + 重建(§18 std.net 节 serve 示例)。

JSON 兼容类型(可 stringify):int / float / bool / str / Vec[T] / Map[str, T] / Option[T](None→null)/ 元组(→数组)/ Json。结构体与枚举**不**自动序列化(编译期 M3033)——拆解字段或先转 Map。

```ming
use std.json;

fn main() with io {
    let doc = std.json.parse("{\"name\": \"ming\", \"v\": 10}").unwrap();
    print(doc.get("name").unwrap().as_str().unwrap());   // ming
    print(std.json.stringify(doc));                       // {"name":"ming","v":10}
}
```

### std.fs(能力:fs,v0.6)

> 参见:§14 效果系统(能力 `fs`)、§16 模块与可见性(`use std.fs`)。

文件系统访问必须声明 `with fs`——这就是能力声明;没有它,编译期就无法让程序触碰磁盘。

| 函数 | 签名 | 说明 |
|------|------|------|
| `read_file` | `(str) -> Result[Untrusted[str], str]`(**v0.77 内容源标污**,ADR-007 清单 1) | 读文本文件;内容是污值,按 §18 污值代数消费(处理/回显/落盘),或经 sanitize 族净化后当 `str` 用 |
| `write_file` | `(str, str) -> Result[bool, str]`(内容参数**出向透传位**,清单 6) | 写文本文件(覆盖);**污值合法写盘**(存储不是边界穿越;路径保持净槽——污路径 → M3049) |
| `append_file` | `(str, str) -> Result[bool, str]`(内容出向透传) | 追加 |
| `exists` | `(str) -> bool` | 路径是否存在 |
| `is_dir` | `(str) -> bool` | 是否目录 |
| `list_dir` | `(str) -> Result[Vec[Untrusted[str]], str]`(**v0.77 条目标污**,清单 2) | 列目录项;条目是污值——当路径/比较串用先过 `std.unstr.sanitize_cli_path`(机械净化器直接适用),只回显可 `print` 透传 |
| `make_dir` | `(str) -> Result[bool, str]` | 建目录(含父级) |
| `remove_file` | `(str) -> Result[bool, str]` | 删文件 |
| `read_bytes` | `(str) -> Result[Untrusted[Vec[u8]], str]`(**v0.77 第三载体**,清单 3) | 二进制读(v0.31):整文件,单文件上限 8MB;无流式(分段读用 `read_bytes_range`);操作面 = `len`/`is_empty`(元素消费面 re/bin/crypto 维持净槽 → M3049) |
| `read_bytes_range` | `(str, i64, i64) -> Result[Untrusted[Vec[u8]], str]`(**v0.86 S1,ADR-009;同源同污,第三载体既有面**) | 范围读(最小流式):从 `start` 起读 `len` 字节;**短读合法**——越文件尾截断到实际量;**校验顺序 = 负参 → 8MB → `len=0`(短路:不触盘、不校验 start/存在性,缺文件也 Ok 空)→ open → `start >= 文件大小` Err**;**单次 `len` 上限 8MB 保留**(总量由用户循环分段);**仅大小可 stat 的普通文件**(FIFO/procfs 不适用——定位读边界);操作面同 `read_bytes`(`len`/`is_empty`;净化器族不扩) |
| `write_bytes` | `(str, Vec[u8]) -> Result[bool, str]`(数据**出向透传位**,清单 6) | 二进制写/覆盖(v0.31) |
| `append_bytes` | `(str, Vec[u8]) -> Result[bool, str]`(数据出向透传) | 二进制追加(v0.31) |

**`read_file` 文本解码语义(gap-log G10,2026-11-22 文档化)**:`read_file` 以 UTF-8 解码文件内容,无效字节序列按宿主规则(Node,WHATWG 编码标准)替换为 U+FFFD(�)并返回 **`Ok`(非 Err)**——文件被当作文本容器,解码容错是宿主继承口径,不是参数错误(含无效字节的文件会照常进入后续解析路径;Python `errors="replace"` 同款);需要严格字节级读取用 `read_bytes`(`Untrusted[Vec[u8]]`,逐字节无损)。

- **8MB 上限口径(v0.86 S1)**:`read_bytes_range` 解锁分段读取(**单次 ≤8MB**,总量由用户循环);`read_bytes` = **文件大小** 8MB 上限不变(`read_file` 无此上限——整文件读,按 `--max-alloc` 记账);`write_bytes`/`append_bytes` = **单次写入量** 8MB 上限;仍不覆盖:常驻句柄/seek 的随机访问 Reader 抽象、mmap(ADR-009 分阶段:S2 `Slice[u8]` v0.87+)。**内存口径诚实注记**:`Vec[u8]` 为逐字节装箱表示(6.3MB 帧进程工作集约 780MB),分段读限制的是单次读取量,不是常驻内存——大帧须**逐帧消费、不驻留**。

二进制配套转换(纯函数):`s.to_bytes() -> Vec[u8]`(UTF-8 编码;污接收者 → `Untrusted[Vec[u8]]` keepBytes,与 read_bytes 对称)与 `bytes.to_str() -> str`(UTF-8 解码,无效序列 → U+FFFD;仅净 Vec[u8] 有此方法——污字节载体无 to_str,元素消费面维持净槽)。

```ming
use std.fs;

fn main() with io, fs {
    // 无效 UTF-8 的文件也走 Ok 分支(内容含 U+FFFD 替换符;字节级读取用 read_bytes)
    match std.fs.read_file("config.txt") {
        Ok(content) => print(content),   // v0.77:content 是污值,print 出向透传合法回显
        Err(e)      => print("读不到: \{e}"),
    }
}
```

### std.net(能力:net,v0.7)

> 参见:§14 效果系统(能力 `net`)、§16 模块与可见性(`use std.net`)。

| 函数 | 签名 | 说明 |
|------|------|------|
| `http_get` | `(str) -> Result[(i64, Untrusted[str]), str]`(**v0.77 body 标污**,ADR-007 清单 8) | HTTP GET:Ok 为 (状态码, 响应体);url 保持净槽(污值拼 URL → M3049) |
| `http_request` | `(method, url, headers: Map[str, str], body: str) -> Result[(i64, Untrusted[str]), str]`(body 可省略;**body 位出向透传(ADR-016 §2.1)——污值合法流入;method/url/headers 保持 sink——污值 = 目的地控制/头注入面 → M3049**) | 完整 HTTP:自定义方法/头/体 |
| `http_request_opts` | `(method, url, headers: Map[str, str], body: str, timeout_ms: i64) -> Result[(i64, Map[str, str], Untrusted[str]), str]`(v0.27;**body 位出向透传(ADR-016 §2.1)**,method/url/headers sink 不变) | Ok 为 (状态码, 响应头, 响应体);超时毫秒可配 |

- 同步实现(worker 线程 fetch + Atomics 阻塞),响应体上限 8MB(超出截断),遵循重定向;`http_get`/`http_request` 默认 35s 超时,`http_request_opts` 按参数。
- `http_request` 的 body 可省略;GET/HEAD 不发送体。
- 重定向固定遵循(redirect: follow);响应头键为小写。
- **污点口径(v0.77 清单 8 + v0.82 第四载体,ADR-008;body 位 v1.5 翻转,ADR-016 §2.1)**:响应 body → `Untrusted[str]`(外部内容源,按 §18 污值代数消费);**`http_request_opts` 响应头 → `Untrusted[Map[str,str]]`**(键值同污——头名同样由对端控制;投影表:len/is_empty/get(净键)/has(净键)/keys/values,mut 面 M3050 只读);请求侧 **body 位出向透传**(网络出向数据面——污值合法流入,含 `stringify_untrusted` 产出);**method/url/headers 保持 sink**(url = 目的地控制面——SSRF/头注入;headers = CR/LF 头注入面;污值 → M3049)。

```ming
use std.net;
use std.unstr;

fn main(args: Vec[Untrusted[str]]) with io, net {
    let url = match std.unstr.sanitize_cli_path(args[0]) { Ok(u) => u, Err(e) => { eprint(e); return; } };
    match std.net.http_get(url) {
        Ok((status, body)) => print(str(status) + " " + body),   // body 污值,拼接保污 + print 出向透传
        Err(e)             => print("请求失败: \{e}"),
    }
}
```

**服务端 `serve`(v0.62;ADR-001 worker-per-connection,16/16 裁决;v0.68 载荷 `Untrusted[Json]`,ADR-004):**

| 函数 | 签名 | 说明 |
|------|------|------|
| `serve` | `(port: i64, handler: fn(Untrusted[Json]) -> Json) -> Result[i64, str]` | 启动 HTTP 服务(固定绑 **127.0.0.1**);绑定失败/端口非法 → Err;成功后**永不返回**(v1 无优雅停机,Ok 路径预留) |

- **handler**:必须是**同模块命名函数**(闭包/本地函数/变量持函数值/跨模块引用 → M3002);形参 **`Untrusted[Json]`** = 请求 `{method, path(含 query 原样), headers(键小写), body}`(**整树标污**,v0.68 ADR-004——签名即全部含义),返回 Json = 响应 `{status, headers, body}`(缺省 200/`{}`/`""`;响应 body 直传 HTTP 体;**响应方向不标**——响应是 Ming 产出,非外部输入)。handler 效果白名单 `{io, time, fs, net, env, rand, crypto, proc}`——`sync`/`unsafe`/`ffi` 编译期拒绝(M3002)。
- **安全事实:载荷污点编译期已强制(v0.68,ADR-004)**——形参 `Untrusted[Json]` 使请求 `method`/`path`/`headers`/`body` **整树标污**:取值经访问器投影(§16 投影表;`as_str` → `Untrusted[str]`,污点不因取值消失),拼进路径/命令/响应前必须过 `std.unstr.sanitize_path` / `sanitize_cli_path` 净化;未经净化的透传(赋值/传参/stringify/回显响应)一律 **M3049** 编译错误——"忘了校验请求输入"从人工警告变成编译失败。
- **响应兜底语义(清单 3"不深检"的对外口径)**:handler 返回的响应形态不合规**不报错也不变 500**——`status` 非 100..599 整数/缺失 → **200**;`headers` 非对象(含数组)或值为嵌套结构 → **静默丢弃**(数值/布尔值转 `String` 后保留);`body` 非 `str` → **空体**;整个响应非对象 → 全缺省。handler bug 不会变成 500,排查靠自测。
- **嵌套 serve 静态面(v0.64 S9,两遍式)**:handler 声明体内直接调用 serve(含嵌套 fn/lambda/match 臂子树)编译期拒绝(M3002);handler 经 helper 间接调用 serve 静态不可见(v1 不扫描间接封装),嵌套服务残留行为同直调形态——如实登记。
- **背压参数(裁决固化)**:并发 worker 上限 **16**、FIFO 等待队列 **256**(排队缓冲上界 2GB 记账口径;每请求复用 spawn 的 32MB SAB)、请求/响应体上限 **8MB**、handler 超时 **30s** 固定(terminate 硬杀)。
- **错误响应体统一 `Json{code, message}`**(`Content-Type: application/json`):请求体超限 → **413 `body_too_large`**;队列满 → **503 `queue_full`**(到达即拒);handler panic → **500 `handler_panic`**(M 码进 message);超时 → **504 `timeout`**(message 含 M4010);worker 启动失败 → **500 `worker_start_failed`**(名额同步释放);响应体超限 → **500 `response_too_large`** 并关连接;响应头含非法字符(CR/LF 等) → **500 `internal_error`**(拒绝优于截断,服务不死)。
- **运维事实**:`--max-ms` 对 serve 程序照常生效——**CLI 缺省 600000ms,长驻服务必须显式调大**(如 `--max-ms 86400000`);`ming build` 对 net 程序一律回退源码模式(accept/worker 运行面由源码编译,http_get 纯客户端程序也回退——conservative);`ming cc` 发射期拒绝(C1);wasm 资格永不进入(net 效果)。
- **退出码惯用法(v0.69,#65 裁决,ADR-005 §9;行为变更否决、采文档化方案——理由见 docs/adr-005-eval.md §9)**:serve 绑定失败/端口非法返回 **Err**,**是否致命由调用方决定**(design §2.4"错误是值");main 返回 `i64` 时该值即进程退出码(实测 `return 3` → exit 3)——**运维部署应让"服务没起来"退出码非零**:`match std.net.serve(...) { Err(e) => { eprint(...); return 1; } Ok(_) => ... }`(完整形态见本节末示例与 `examples/serve_demo.ming`)。main 返回 unit 时吞掉 Err 是程序自己的选择,语言不机械判定"Err 被吞"。
- **示例**(Json 构造走 Map[str, Json] + `json.stringify→parse` 往返,注入安全;handler 形参 `Untrusted[Json]` 取值经投影 + 净化的标准形态):

```ming
use std.net;
use std.json;
use std.unstr;

fn respond(status: i64, body: str) -> Json {
    let resp: Map[str, Json] = {
        "status": std.json.parse(std.json.stringify(status)).unwrap(),
        "headers": std.json.parse("{}").unwrap(),
        "body": std.json.parse(std.json.stringify(body)).unwrap(),
    };
    return std.json.parse(std.json.stringify(resp)).unwrap();
}

fn handler(req: Untrusted[Json]) -> Json with io {
    // 载荷整树标污:get → Option[Untrusted[Json]],as_str → Option[Untrusted[str]]——污点随投影保留
    let path = match req.get("path") {
        Some(v) => match v.as_str() {
            Some(u) => match std.unstr.sanitize_cli_path(u) {
                Ok(s) => s,
                Err(_) => "",
            },
            None => "",
        },
        None => "",
    };
    return respond(200, "path=" + path);
}

fn main() -> i64 with net, io {
    match std.net.serve(8080, handler) {
        Ok(_) => { print("listening on 8080"); return 0; }
        Err(e) => { eprint("serve 失败: \{e}"); return 1; }
    }
}
```
(长驻运行需显式调大 `--max-ms`;请求:`curl http://127.0.0.1:8080/x` → `path=/x`;main 即上方 #65 退出码惯用法形态,`examples/serve_demo.ming` 为完整可运行示范)

### std.sync(能力:sync,v0.14)

> 参见:§14 效果系统(能力 `sync`)、§16 模块与可见性(`use std.sync`)。

结构化并发:`spawn` 把函数交给**隔离子 VM**(worker 线程)并行执行,`join` 阻塞取结果。值语义保证确定性——子任务拿到的是参数的完整拷贝,与父任务零共享。

| 函数 | 签名 | 说明 |
|------|------|------|
| `spawn` | `(fn: (T1..Tn) -> R, args...) -> Join[R]` | 启动子任务;参数按函数签名逐个传递(v0.16 起支持多参数);函数必须是**模块级命名函数** |
| `spawn_all` | `(fn: (T) -> R, Vec[T]) -> Vec[Result[R, str]]` | 批量并行:同函数对 Vec 中每个参数各启动一个子任务,返回全部结果(v0.16)——**接口不暴露句柄**,与线性纪律自洽 |
| `join` | `(Join[R]) -> Result[R, str]` | 阻塞等待;子任务 panic → Err(带消息);每个句柄只能 join 一次 |
| `join_detailed` | `(Join[R], timeout_ms: i64?) -> Result[R, Json]` | 错误链版 join(v0.30):Err 为 Json `{code, message, stack}`——子任务 panic 的**错误码与 Ming 层调用栈**不再丢失;超时可配(v0.31,缺省 120s;超时/取消 → Err 码 M4010,任务被硬杀) |
| `cancel` | `(Join[R]) -> bool` | 硬杀子任务(v0.31,terminate 不可捕获);返回句柄是否仍被跟踪;之后 join/join_detailed → Err"任务已取消";scoped 块不再等待已取消任务 |

```ming
use std.sync;

fn fib(n: i64) -> i64 { ... }

fn main() with io, sync {
    // 批量:对 [20, 25, 30] 各启动一个子任务,全部并行
    let all = std.sync.spawn_all(fib, [20, 25, 30]);
    for res in all { print(str(res.unwrap())); }
}
```

### scoped 并发块(v0.17)

`sync scope { ... }`——块内 spawn 的句柄在**块退出时自动 join**,杜绝 worker 泄漏。这就是"结构化"并发的结构化二字:任务生命周期被块边界框住。

```ming
fn warmup() with sync {
    sync scope {
        std.sync.spawn(fib, 30);       // fire-and-forget,块尾自动 join
        std.sync.spawn(fib, 28);
    }                                   // ← 此处自动等待全部子任务
}
```

- **正常退出**:未显式 join 的句柄自动等待;子任务 panic → 向上抛 Panic(块内的错误不会被吞)。
- **提前返回/异常展开**:return、break 穿过块时安全收尾(等待已启动子任务,错误吞掉——正在传播的错误优先)。
- **显式 join 共存**:块内 join 过的句柄不会重复等待。
- 需要结果?用 spawn + join 或 spawn_all;scoped 块面向"并行预热/后台计算后必汇合"的形态。
- 效果:块需要 `with sync`。

- **跨任务类型**:int/u64/float/bool/str/Json/Vec/Map(递归)、Option/Result;struct/用户枚举/闭包**不能**跨任务(编译期拒绝)。
- **句柄是线性资源(v0.15)**:Join[T] 不能存入 Vec/Map/元组/struct 字段/enum 载荷/Option/Result,也不能作为 spawn 的参数/返回(M3034)——深拷贝语义下,存入集合会产生指向同一子任务的别名句柄,重复 join 语义混乱。纪律:join 要尽早,句柄只活在单个绑定里。
- **子任务隔离**:子 VM 的 print 等副作用被捕获丢弃——spawn 纯函数是纪律;子任务有自己的 wasm 分层与 maxSteps。
- 编译期检查:spawn 返回类型不可跨任务 → M3002;未声明 `with sync` 调用 spawn/join → M3029。

```ming
use std.sync;

fn fib(n: i64) -> i64 {
    if n < 2 { return n; }
    return fib(n - 1) + fib(n - 2);
}

fn main() with io, sync {
    let h1 = std.sync.spawn(fib, 25);   // 两个子任务真正并行
    let h2 = std.sync.spawn(fib, 20);
    print(str(std.sync.join(h1).unwrap() + std.sync.join(h2).unwrap()));
}
```

### std.rand(能力:rand,v0.25)

> 参见:§14 效果系统(能力 `rand`)、§16 模块与可见性(`use std.rand`)。

| 函数 | 签名 | 说明 |
|------|------|------|
| `u64` | `() -> u64` · 效果 `rand` | 64 位随机 |
| `f64` | `() -> f64` · 效果 `rand` | [0, 1) 均匀 |
| `range` | `(lo, hi) -> i64` · 效果 `rand` | [lo, hi) 整数 |
| `seed` | `(u64) -> ()` · 效果 `rand` | 确定性模式:seed 后同序列(测试友好,符合确定性哲学) |

内部 mulberry32;初始种子来自时钟+pid,`seed` 后完全确定。

**诚实声明(2026-11-13 三方评估,S7)**:`std.rand` 是 mulberry32/32 位状态的非密码学随机,**不得用于密钥、nonce、token 或任何安全用途**,当前语言面无密码学安全的随机来源;CSPRNG 当前无消费方,暂不新增 API,确有安全随机需求时先立项评估(plan §4.4.10 S7——不新增 std.crypto.random_bytes)。

### std.crypto(能力:crypto,v0.34)

> 参见:§14 效果系统(能力 `crypto`)、§16 模块与可见性(`use std.crypto`)。

哈希/HMAC 原语(node:crypto 桥接;安全工具之北支柱 6):输入 UTF-8 字符串,输出小写 hex。AES/RSA/国密与字节流接口随后续版本。

| 函数 | 签名 | 说明 |
|------|------|------|
| `md5` / `sha1` / `sha256` / `sha384` / `sha512` | `(str) -> str` · 效果 `crypto` | 标准 Hash,hex 小写 |
| `hmac_md5` / `hmac_sha1` / `hmac_sha256` / `hmac_sha384` / `hmac_sha512` | `(key: str, msg: str) -> str` · 效果 `crypto` | HMAC(v0.35) |
| `aes256_encrypt` | `(key: str, plaintext: str) -> Result[Vec[u8], str]` · 效果 `crypto` | AES-256-CBC(v0.36):key 恰好 32 字节;输出 = IV(16B 随机)+ 密文;**无认证**,防篡改组合 hmac_sha256 |
| `aes256_decrypt` | `(key: str, data: Vec[u8]) -> Result[str, str]` · 效果 `crypto` | 解密;长度非法/密钥错误(padding 校验失败)→ Err |
| `aes256_gcm_encrypt` | `(key: str, plaintext: str) -> Result[Vec[u8], str]` · 效果 `crypto` | AES-256-GCM(v0.37,**带认证 AEAD**):key 恰 32 字节;输出 = nonce(12B 随机)+ tag(16B)+ 密文;无填充,密文长度 = 明文长度。**nonce 边界(诚实声明)**:每条消息随机 96-bit nonce,碰撞概率约 q²/2^97(q 条消息后);NIST SP 800-38D 建议单密钥随机 nonce 调用量不超过 2^32——需要更高保证时由调用方管理确定性计数器 nonce(当前 API 未暴露) |
| `aes256_gcm_decrypt` | `(key: str, data: Vec[u8]) -> Result[str, str]` · 效果 `crypto` | 解密;**最小合法帧 28 字节**(12B nonce + 16B tag,密文可为 0 字节;v0.49.1 修正),27B/12B 等截断输入 → Err;认证校验失败(篡改/nonce 不符/密钥错误)→ Err |

```ming
use std.crypto;

fn main() with io, crypto {
    print(std.crypto.sha256("abc"));
    // ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad
    print(std.crypto.hmac_sha256("key", "msg"));
}
```

### std.bin(纯函数,v0.35)

显式字节序打包/解包(安全工具之北支柱 1):**拒绝隐式端序**——be/le 显式枚举为独立函数,一种结构一个语法。全部纯函数(无效果)。

| 函数 | 签名 | 说明 |
|------|------|------|
| `pack_u16_le` / `pack_u16_be` / `pack_u32_le` / `pack_u32_be` | `(i64) -> Vec[u8]` | 打包;值域超限 → panic(需要截断请显式 `as`) |
| `pack_u64_le` / `pack_u64_be` | `(i64) -> Vec[u8]` | 任意 i64 按 u64 补码位型(与 fmt.hex/bin 对称) |
| `unpack_u16_le` … `unpack_u64_be` | `(Vec[u8], off: i64) -> Result[i64, str]` | 解包;偏移越界/短缓冲/非 u8 字节 → Err(数据驱动错误) |

- unpack_u64 读数 ≥ 2^63 按补码位型转负 i64(位型与 fmt.hex 对称)。
- **载体分派**:`Untrusted[Vec[u8]]` 实参 → `Result[Untrusted[i64], str]`(污字节解包结果保持污点,见 §17 污点模型);净 `Vec[u8]` → `Result[i64, str]`。
- **位域/struct packing 的设计判断(不做)**:C 式 struct 内存布局控制与 Ming 的值语义(处处深拷贝)正交——显式 pack/unpack(v0.35 std.bin)**就是** Ming 的 packing 答案;位域 = 移位掩码惯用法(checked 位运算已内置),不做位域类型。布局控制随原生后端与受控 unsafe 再评估(design.md §6.1)。

```ming
use std.bin;

fn main() with io {
    let b = std.bin.pack_u32_le(0x12345678);   // [0x78, 0x56, 0x34, 0x12]
}
```

### std.re(纯函数,v0.26)

正则 = **JS RegExp 桥接**(ECMAScript 语法),pattern 用**原始字符串** `r"..."(无转义,\\d 原样保留)。非法 pattern = 程序员错误 → panic;含 re 调用的函数在 wasm 分层自动回落 JS VM(语义不变)。

| 函数 | 签名 | 说明 |
|------|------|------|
| `is_match` | `(pattern, s) -> bool` | 是否存在匹配 |
| `find` | `(pattern, s) -> Option[str]` | 第一个匹配 |
| `find_all` | `(pattern, s) -> Vec[str]` | 全部匹配 |
| `replace` | `(pattern, s, repl) -> str` | 替换全部(repl 支持 $1 捕获引用) |
| `split` | `(pattern, s) -> Vec[str]` | 分割 |
| `is_match_bytes` | `(pattern, Vec[u8]) -> bool` | 字节流匹配(v0.36):latin1 无损桥接,pattern 可用 `\xNN` 匹配原始字节 |
| `find_bytes` | `(pattern, Vec[u8]) -> Option[Vec[u8]]` | 字节流查找(结果为字节切片拷贝) |
| `replace_bytes` | `(pattern, Vec[u8], Vec[u8]) -> Vec[u8]` | 字节流替换 |

```ming
use std.re;

fn main() with io {
    print(str(std.re.is_match(r"\\d+", "abc123")));       // true
    for part in std.re.split(r",\\s*", "a, b,c") { print(part); }
}
```

### 字符判定与 pad(v0.26)

`is_alpha()` / `is_digit()` / `is_space()` / `is_upper()` / `is_lower()`(整串判定,空串 false,Unicode 感知 \p{L}/\p{Nd});`pad_left(n)` / `pad_right(n)`(空格填充)。

**字符串 Builder 的设计判断(不做)**:Vec[str] + join 已是 O(n) 惯用法,单独 Builder 类型冗余。

### std.fmt(纯函数,v0.27)

数值 → 受控字符串:进制与精度显式指定,输出确定(不受平台/区域设置影响)。

| 函数 | 签名 | 说明 |
|------|------|------|
| `fixed` | `(f64, digits: i64) -> str` | 定点小数,指定小数位(四舍五入;`fixed(3.14159, 2)` = "3.14") |
| `hex` | `(i64) -> str` | 十六进制,`0x` 前缀,**u64 位型**(负数按补码,`hex(-1)` = "0xffffffffffffffff") |
| `bin` | `(i64) -> str` | 二进制,`0b` 前缀,同 u64 位型 |
| `exp` | `(f64, digits: i64) -> str` | 科学计数法,指定小数位(`exp(12345.678, 2)` = "1.23e+4") |
| `align` | `(str, width: i64, mode: str) -> str` | 宽度对齐(v0.28):**字符数口径**,不足补空格,超宽原样;mode = `"left"`/`"right"`/`"center"`(左侧取 floor,补齐偏右);非法 mode → panic |

```ming
use std.fmt;

fn main() with io {
    print(std.fmt.fixed(3.14159, 2));   // 3.14
    print(std.fmt.hex(255));            // 0xff
    print(std.fmt.bin(10));             // 0b1010
    print(std.fmt.exp(12345.678, 2));   // 1.23e+4
    print(std.fmt.align("ab", 5, "center"));  // " ab  "
}
```

### std.log(能力:io,v0.28)

级别日志:`debug/info/warn/error(msg)` 输出 `[LEVEL] msg` 到 **stderr**;级别阈值 debug < info < warn < error,低于阈值直接丢弃。

| 函数 | 签名 | 说明 |
|------|------|------|
| `debug` / `info` / `warn` / `error` | `(str) -> ()` · 效果 `io` | 按级别输出;默认级别 `info` |
| `set_level` | `(str) -> ()` · 效果 `io` | `"debug"`/`"info"`/`"warn"`/`"error"`;非法值 → panic(程序员错误) |
| `get_level` | `() -> str` · 效果 `io` | 当前级别名 |

设计立场:日志只影响诊断流,不影响程序值——`print` 保持唯一 stdout 输出通道,日志永不与之混流;含 log 调用的函数在 wasm 分层自动回落(语义不变)。

### std.path(纯函数)

`join(a, b) -> str`、`base_name(p) -> str`、`dir_name(p) -> str`、`extension(p) -> str`(含点,如 ".txt")——无效果,可在纯函数中使用。

### std.env(能力:env,v0.24;污点来源,v0.61)

> 参见:§14 效果系统(能力 `env`)、§16 模块与可见性(`use std.env`)、§18 std.unstr 节(env.get 污值的消费与净化)。

| 函数 | 签名 | 说明 |
|------|------|------|
| `get` | `(str) -> Option[Untrusted[str]]`(**v0.61 起标污**) | 读环境变量;值经白名单方法消费或 `std.unstr.sanitize_*` 净化 |
| `set` | `(str, str) -> Result[bool, str]` | 写环境变量 |
| `remove` | `(str) -> bool` | 删环境变量 |

### std.unstr(纯函数,v0.61;污点净化族;v0.68 载体 {str, Json})

> 可运行示例:examples/unstr_demo.ming(env.get → Option[Untrusted[str]] → sanitize_cli_path 三分支;`TARGET=../bad` 的放行是正确语义——`..` 遍历拒绝属 sanitize_path 职责,见 §18 sanitize_path 行)。

**污点模型(窄源 v1,ADR-002;v0.68 载体扩面 {str, Json},ADR-004;v0.77 内容源扩面 + 污值代数 + 第三载体,ADR-007;v1.00.0-rc.2 污字节消费通道 + 污标量载体,ADR-012)**:类型 `Untrusted[str]` / `Untrusted[Json]` / `Untrusted[Vec[u8]]` / `Untrusted[i64]`(污标量,ADR-012 清单 3——元素读/算术衍生,无字面量构造、无直接 source、extern 返回不预支)是编译期标签、运行时擦除——值就是载体,四引擎输出与标注无关。**来源必污纪律一次到位(v0.77)**:外部影响的字节进入 Ming 后类型可区分,全部 sink 门禁(M3049)对其生效;处理能力由污值代数承担(见下表),净化仍只有 sanitize 族两个路径类函数(净化器族不扩,ADR-007 清单 10;**第四次不扩,ADR-012 清单 9**——二进制内容无机械净化定义,校验/边界判定由污标量代数在污域完成)。

**来源全景表(v0.77;逐源签名与消费口径)**:

| 来源 | 签名(污点相关部分) | 登记批次 |
|------|------|------|
| `std.env.get` | `-> Option[Untrusted[str]]` | v0.61 |
| `std.io.read_line` | `-> Untrusted[str]`(stdin 整行) | v0.61 |
| `std.io.read_to_end` | `-> Untrusted[str]`(stdin 全量;与 read_line 同源同污) | v0.77(审查 M1 翻转) |
| extern 返回 | 签名禁写裸 `-> str`,必须 `-> Untrusted[str]`(否则 M3049) | v0.61 |
| serve handler 形参 | `Untrusted[Json]`——请求载荷 `{method, path, headers, body}` 整树标污 | v0.68 |
| `fs.read_file` | `-> Result[Untrusted[str], str]` | v0.77 |
| `fs.read_bytes` | `-> Result[Untrusted[Vec[u8]], str]`(第三载体) | v0.77 |
| `fs.read_bytes_range`(v0.86) | `-> Result[Untrusted[Vec[u8]], str]`(第三载体既有面,同源同污) | v0.86(S1) |
| `fs.list_dir` 条目 | `-> Result[Vec[Untrusted[str]], str]`(路径类,机械净化器直接适用) | v0.77 |
| `proc.exec` stdout/stderr | `-> Result[(i64, Untrusted[str], Untrusted[str]), str]`(cmd/args 反向 = 命令注入 sink) | v0.77 |
| `net.http_*` 响应 body | `-> Result[(i64, Untrusted[str]), …]`(请求侧 url/method/headers/body 保持净槽) | v0.77 |
| **`net.http_request_opts` 响应头** | `-> Result[(i64, Untrusted[Map[str,str]], str), str]`(**第四载体**,键值同污;投影表 len/is_empty/get(净键)/has(净键)/keys/values,mut 面 M3050 只读) | v0.82(ADR-008) |
| **argv**(`fn main` 形参) | **必须声明 `Vec[Untrusted[str]]`**(元素级,list_dir 先例;净声明 `Vec[str]` → M3049——一次到位不留 clean 旁路);消费 = 路径位 sanitize_cli_path / 数值位 parse_i64 / 内容位保污透传;REPL/test 空参 | v0.82(ADR-008) |
| **`fs.metadata`** | `-> Result[Untrusted[Json], str]`(Json 载体投影表直接适用) | v0.82(ADR-008) |

- **v0.77 补裁翻转**:`io.read_to_end`(stdin 全量)此前登记为未覆盖源,现已与 read_line 同源同污 → `Untrusted[str]`(v0.77 审查 M1;见 §18 std.io 与上表)。**argv/响应头/metadata 三项已于 v0.82 收口(ADR-008 四族翻转,来源全景 9 → 12 源(v0.86 `fs.read_bytes_range` 同源同污入列))**。
- **extern 注记(v0.61 纪律,v0.77 重申)**:extern 返回声明的载体标注必须匹配 C 真实签名——把 `size_t` 返回误标成 `Untrusted[str]`(NUL 结尾 C 串)会以 NUL 截断乃至 SEGFAULT 形态失败(实测语料见 v0.77 会话);类型系统不校验 FFI 语义,签名即承诺。

**污值代数(v0.77,ADR-007 清单 4——保污纯函数集,28 方法)**:`Untrusted[str]` 的操作面。规则 = 无效果 str 纯函数在污接收者上输出保污;标量/布尔输出净(位置与计数不携带内容,v0.61 parse_i64/char_len 先例);逐函数裁决表在 checker `UNTRUSTED_STR_ALGEBRA`(单一事实来源,可审计)。**保污 ≠ 洗白**:keep 类输出仍是 `Untrusted[str]`,全部 sink 门禁照常拒绝;`split`/`chars` 输出 `Vec[Untrusted[str]]`(载荷精确保污——v0.61"get(i) 字符重组旁路"由载荷保污关闭)。

| 类别 | 方法 | 输出 | 说明 |
|------|------|------|------|
| clean(13) | `parse_i64 parse_f64` | `Result[i64/f64, str]` | 数值解析;Err 是解析器消息非内容 |
| clean(13) | `char_len byte_len` | `i64` | 计数(位置/计数不携带内容) |
| clean(13) | `is_empty starts_with ends_with contains is_alpha is_digit is_space is_upper is_lower` | `bool` | 谓词 |
| keep(10) | `trim trim_start trim_end to_upper to_lower` | `Untrusted[str]` | 内容子集/变换,逐字符衍生 |
| keep(10) | `replace repeat slice_chars pad_left pad_right` | `Untrusted[str]` | 内容重写/切片/补齐(repl/needle/参数位净槽——污模式 → M3049) |
| keepVec(2) | `chars split` | `Vec[Untrusted[str]]` | 内容衍生子串序列(逐行/逐段/逐码点) |
| keepOpt(1) | `get` | `Option[Untrusted[str]]` | 内容衍生子串 |
| keepBytes(2) | `bytes to_bytes` | `Untrusted[Vec[u8]]` | 内容字节化(与 read_bytes 第三载体对称;re/bin/crypto 消费面维持净槽,无字节洗白旁路) |

- **拼接传播(实现期微调 ①)**:`+` 是内容处理的基本组合子——污+净/污+污 → 污(污点只增不减);v0.61 的 `"a"+u → M3008` 拦截面后移到消费 sink。**净目标 `+=` 污值 → M3049**(微调 ②——复合赋值不得成为洗白旁路;污目标累计合法)。
- **定位原语**:`std.str.index_of(hay, needle) -> Option[i64]`(v0.77 新函数,§18 std.str——字符下标口径含增补平面;hay 载体感知,needle 净槽)。
- **污标量代数(v1.00.0-rc.2,ADR-012 清单 4/5——THE CRUX:没有算术传播,元素读解锁没有意义)**:`Untrusted[i64]` 的操作面 = **算术/位运算传播**(`+ - * / % << >> & | ^` 任一操作数为污标量 → 结果 `Untrusted[i64]`,i64 域封闭,v0.77 拼接传播同构)+ **一元取负传播**(`-污` → `Untrusted[i64]`)+ **比较六符放宽**(`== != < <= > >=` 任一侧污标量 → **净 bool**——污点在布尔上终结,ADR-004 清单 9 eq 先例;"从帧里读一个字节与期望值比较"是 G8 关闭的硬约束:mark 仅 str,常量侧无法标污)。**范围限定**:比较放宽只限标量 i64;str/Json/Vec[u8]/Map 载体的跨污界 `==` 维持 M3002(GAP-S3-3 口径不变);污污 `==` 既有合法维持。**宽度门禁 M3013 照旧**:污标量仅与 i64 域自由组合,净窄型(u8/i16/i32)操作数不隐式拓宽(无隐式转换原则);除零 M4004/移位越界 M4002/溢出 M4002 与净值同轨逐字(运行时擦除,同一求值路径)。**复合赋值两向**:`污目标 += 污值/净值` 合法(污点只增不减);净目标 += 污值 → M3049。
- **`Untrusted[Vec[u8]]` 操作面(清单 3;v1.00.0-rc.2 扩围,ADR-012 清单 1/7)**:`len` / `is_empty`(载体计数)+ **`get(i)`**(`Option[Untrusted[i64]]`——元素读解锁,校验 ≠ 净化,读取不构成洗白出口)+ **`to_hex()`**(净收 → 净 str、污收 → `Untrusted[str]` 保污——hex 是内容保持的双射编码,净输出 = 字节级洗白通道,保污使全部 sink 门禁继续生效);**下标读 `v[i]` → `Untrusted[i64]`**(panicking 形态,越界 M4003 与净 Vec 同轨逐字)。**净污不对称是特性不是疏漏**(GUIDE 明示):净 `Vec[u8]` 元素读返回 u8(窄型,既有,v0.85 fits 门适用),污返回 `Untrusted[i64]`(i64 拓宽一次到位,窄型回绕门对污域不适用——污源值经 **str keep 代数/拼接/str.join/Json 投影链/to_hex/wire(spawn·serve 序列化)全路径传播 i64 标签**,该承诺覆盖污值可达的全部派生路径)——依赖窄型语义的净侧代码迁移到污域时宽度语义变化需作者知悉。mut 元素写不做(ADR-012 §8)、for-in 迭代维持 M3026——解锁面仅 `v[i]` 与 `.get(i)` 双形态。`bin.unpack_u16_le/be`…`u64` 参数槽**载体感知**(清单 6):污字节流入 → `Result[Untrusted[i64], str]`(提取语义载荷保污;Err 净 str 以 B1 审计为前提——Err 文本 = 位置/长度信息,无内容回显),净路径逐字不变。`Untrusted[i64]` 的**方法面 = 空白名单**(清单 9):任何方法调用(含 `to_str`)一律 M3050——防堵 污 i64 → 净 str → sink 串注入;唯一净出口 = 比较输出 bool。
- **sink 门禁免费**:任何期待载体类型(`str`/`Json`/`Vec[u8]`/`i64`,v1.00.0-rc.2 载体白名单 +i64)的位置(调用实参/赋值/let 推断/return/Map 键/方法接收者/struct 字段/分支混型(if/match 臂))对 `Untrusted` 报 **M3049[untrusted-mismatch]**(hint 载体感知:str → sanitize 族,Json → `as_str` 投影 + sanitize,vec → 投影消费,污标量 → 改声明 `Untrusted[i64]`);反向(期待 Untrusted、给裸载体)→ M3002(必须显式 `mark` / `mark_json`)。
- **禁面(洗白通道,与 Ptr 同款;不受代数影响)**:`debug(u)`、插值 `\{u}`、`u as T`、`str(u)` → **M3050/M3049**(污标量同面——`debug(污 i64)`/`污 i64 as i64`/`str(污 i64)` 全拒;ADR-012 §4.2 禁面维持);`Untrusted[Json]`/`Untrusted[Vec[u8]]` 进 print/eprint → M3049(先 `as_str` 投影/投影消费);`to_hex(污)` 输出进净 str 槽 → M3049(保污)。
- **出向透传位(v0.77,清单 6 + 实现期裁决——storage 非边界穿越;④ v1.5 扩面,ADR-016 §2.1)**:污值**合法流出**的槽位,机制与 sink 槽同源:① **本地存储**——`fs.write_file/append_file` 内容、`fs.write_bytes/append_bytes` 数据(污值合法写盘;路径参数保持净 sink);② **CLI 存储面**——`print`/`print_raw`/`eprint` 实参(`Untrusted[str]` 载体合法回显——stdout/stderr 是 CLI 工具的存储面,mingkit read = cat 的回显行为;`Untrusted[Json]` 等其他载体维持 M3049,先投影);③ **载体感知计算槽**——`std.str.index_of` 的 hay(纯计算,输出标量净);④ **网络出向数据面(v1.5,ADR-016 §2.1)**——`http_request`/`http_request_opts` 的 **body 位**(发送是存储的远端形态,门禁原始目标不受损:渗出要件 = 污数据 + 攻击者可控目的地,而 url 保持净槽、headers 净化路径见 sanitize_cli_path)。**url/method/headers 保持 sink**:污 url/污 method/污 headers(Map 值污或污载体)→ M3049(目的地控制面/头注入面,清单 8);`debug()`/插值/`as`/`str()` 维持禁面(值出口/调试通道,不是存储面)。
- **双向函数(清单 7,唯一双向点)**:`proc.exec`——`cmd`/`args` 是**命令注入 sink**(污值流入 → M3049;命令应由程序常量构造),`stdout`/`stderr` 是 **source**(`Untrusted[str]`);`sync.spawn` 同口径(任务参数污值经形参载体位合法流入,任务返回白名单扩入污载体)。污文件内容 → eval 同样被 M3049 拦截(v0.69 登记的"污内容直入 eval"窗口就此机械关闭)。
- **净化族(唯一类型跃迁出口,纯函数,契约内可调用)**:

| 函数 | 签名 | 语义 |
|------|------|------|
| `mark` | `(str) -> Untrusted[str]` | 把干净值标脏(测试块/已知干净场景/同型化 fallback) |
| `mark_json` | `(Json) -> Untrusted[Json]` | 把净 Json 标脏(v0.68,ADR-004;**标脏入口非净化器**——测试块/`unwrap_or` fallback 需要,污点类型不可构造则测试写不出;`mark(str)` 口径不变) |
| `sanitize_path` | `(Untrusted[str]) -> Result[str, str]` | 拒绝绝对路径(**含 `C:x` 盘符相对——冒号即绝对**)、`..` 段、内部空段(连续分隔符)、空串;Ok = 规范化相对路径(`./a/./b/`→`a/b`;尾随分隔符容忍剥除);Err 消息含原因与原串 |
| `sanitize_cli_path` | `(Untrusted[str]) -> Result[str, str]` | **校验不改写**:非空且不含 NUL/C0/DEL/C1/双向控制符 → Ok **原串原样**(允许绝对/相对/`..` 段);Err 消息控制字符按 `\uXXXX` 转义。授权位 = 路径实参位 + **CLI 匹配/比较串**(2026-11-14 扩权,ADR-002 §3.4;v0.77 工具迁移中用于 list_dir 条目与聚合键) |

- **净化器族不扩(v0.68 裁决,ADR-004 §4.4;ADR-007 清单 10 第三次适用)**:`sanitize_json` 不设、文本内容无机械净化定义(剩余威胁是内容级,净化目标因 sink 而异);路径类 sanitize_cli_path/sanitize_path 照用;`assume_clean` 逃逸舱**不做**(清单 12——显式信任断言破坏"来源必污"构造性保证,处理能力由污值代数承担)。污进污出 `stringify_untrusted` **已落地(v1.5,ADR-016 §2.2)**——产出恒污 `Untrusted[str]`,是编码出口非净化器,本裁决不变。
- **迁移惯例(v0.77,12 自举工具实测)**:净变量承接污值改 `Untrusted[str]` 标注(起点 `std.unstr.mark("")`);`Err(_) => std.unstr.mark("")` 同型化 fallback;`u == ""` 比较禁 → `u.is_empty()`;list_dir 条目作路径前 `match std.unstr.sanitize_cli_path(name)` 显式 Err 处理;回显/落盘直接走出向透传位。良性路径行为逐字节不变(v0.61 口径,12 工具 52 命令冒烟对照)。
- **wasm/C**:资格按载体判定(顶层 `Untrusted[str]`/`Untrusted[Json]`/`Untrusted[Vec[u8]]`/`Untrusted[i64]` 形参在资格分析前解包为载体——v1.00.0-rc.2 污标量解包后同 i64 口径,v0.61 先例零新机制;`analyze()` 单一事实来源不裂化);嵌套容器形参(`Vec[Untrusted[str]]` 等)整函数资格拒绝 → 回落 VM,输出三引擎一致(strict 具名)。`bin.unpack_*`/`to_hex` 的函数内资格 = **不可达面**:其参数/接收者类型 `Vec[u8]` 先行 shape 级不资格(wasm.js `isEligibleShape` 的 `numOkElem` 只收 i64/f64/str 元素,u8 元素不入槽型,既有行为)——strict 语料核验 exit 0(候选集不含该函数,非回落,输出与默认腿逐字)。C 后端按载体发射(`mingTyNum`/`annoTarget` 载体穿透);`Result[str,str]` 的 `let 标注` 仍受 C2 既有载体面限制(显式拒绝,非污点缺口)。
- **契约可用**:`requires u.byte_len() < 256 && std.unstr.sanitize_path(u).is_ok()` 合法(净化纯函数,M3029 通道完好);违反 → 运行时 M4015。
- 深拷贝保污点是类型恒等式;`?`/Option/Result/Vec/Map/struct 载荷类型精确传播;容器装脏值与取出值同污点,无旁路。

### std.mem(能力:unsafe,v0.54;仅 C 原生后端)

> 参见:§14.1 受控不安全(unsafe 双门禁、禁止面与 UB 边界的完整语义)。

| 函数 | 签名 | 说明 |
|------|------|------|
| `alloc` | `(n: i64) -> Ptr[mut u8]` · 效果 `unsafe` | 分配 n 字节(元素 u8);**`n = 0` 实际分配 1 字节**(C 运行时 `ming_alloc(n ? n : 1)`,与 malloc(0) 的实现差异隔离);`malloc` 返回 NULL → panic **M4011**(不伪装 null) |
| `free` | `(p: Ptr[mut u8]) -> ()` · 效果 `unsafe` | 释放;重复 free / free 后使用 = 进程级 UB,Ming 不捕获(诚实声明) |

- 必须在 `unsafe { ... }` 块内使用(块外 M3046),所在函数必须声明 `with unsafe`(否则 M3029)。
- tree/VM 在调用处以 M4016 诚实拒绝;wasm 不编译 unsafe 函数,回落 VM 同码;只有 `ming cc` 执行真实内存语义(Ptr → `unsigned char*`)。
- Ptr 方法:`load()` / `store(u8)` / `offset(i64)` / `is_null()`;块外只允许 let/赋值/return 传递与 `is_null()`。完整门禁与禁止面见 §14.1。

### asm(块语句;能力:asm,v0.74;仅 C 原生后端)

> 参见:§14 效果系统(第 13 个效果门禁面 `asm`;效果清单与传播)、§14.1 受控不安全(同"仅 C 原生后端 + 具名回落"家族)、docs/adr-006-inline-asm.md(设计合同)、docs/diagnostics.md(M4017[asm-cc-only])。

**内联汇编/直接 syscall(ADR-006 12/12 裁决 go,2026-11-15)**:在函数体内嵌入 GCC 扩展 asm 模板,操作数按 i64 经 gcc 约束机制进出——syscall 桩/cpuid/rdtsc/bswap 等"编译器无内建场景"的寄存器级进出口。asm 是**第 13 个效果门禁面**——与 eval 同方向,不是逃逸舱口而是显式能力:效果签名可见、引擎具名回落、build 回退、注入面在解析层闭合。

**语法(ADR-006 §1,parser/checker/测试共同依据)**——asm 块仅语句位(块后不需要分号),所在函数必须声明 `with asm`;`asm` 是上下文关键字(同 sync 先例,不保留词,语句位不破坏既有程序(例外:名为 asm 的结构体在**表达式位**的字面量会被按 asm 块解析拒绝——需改名消除歧义,v0.75 审查 MINOR-4 登记)):

```ming
asm {
    "rdtsc"                       // 1+ 个纯字符串字面量,逐字拼接为 GCC 扩展 asm 模板
    out("=a", mut lo)             // 0+;asm 写入该 mut 局部变量(GCC "=..." 约束自动回写)
    in("r", x)                    // 0+;值经 gcc 约束机制传入(完整 i64 表达式)
    clobber ("rcx", "r11")        // 可选;被破坏寄存器(每组括号内逗号分隔,多组 (..)(..) 亦合法)
}
```

- **注入卫生(解析层强制,ADR-006 §3)**:模板/约束/clobber 必须是**纯字符串字面量**——禁止插值、变量、表达式(`asm { t }` 用 str 变量作模板 → 解析层 M2001 拒绝;运行时拼接在语法层面不存在,**无注入面**)。操作数占位符沿 GCC 约定(%0/%1…,编号 = out 先 in 后的声明序)由用户写在模板里,cbackend 逐字透传,操作数值走 gcc 约束机制由 gcc 替换;污点面:i64 操作数槽位天然拒绝 Untrusted(无隐式转换)。
- **操作数模型(全 i64)**:out 目标语法上必须写 `mut` 关键字(解析层强制,缺 → M2002),且必须是 **mut i64 局部变量**(不存在 → M3001;const/本地函数/非 mut 绑定 → M3004;非 i64 → M3002;asm 写入视为使用,抑制 W3101);in 操作数是完整 i64 表达式,按声明序求值(非 i64 → M3002,无隐式转换);64 位命名口径(RAX/RSP;EAX 等为 32 位别名,模板内按 gcc 语法书写)。子句顺序**模板 → out → in → clobber** 由 parser 强制(乱序 → M2001)。
- **asm 块 = 语句、无值**;可出现在 `with asm` 函数体内任何语句位(独立门禁块,与 unsafe 块形态同构)。
- **volatile 固定**:cc 发射 `__asm__ volatile( <模板拼接> : <outs> : <ins> : <clobbers> );`(副作用块,不提供 non-volatile 形态)。
- **实测注意(GCC 约束语义)**:输出约束绑定的寄存器不要再写进 clobber——`out("=a", …)` 与 `clobber ("rax")` 同用触发 GCC "asm operand has impossible constraints" 错误(=a/=d 即已声明寄存器关联)。

**示例(实测正例形态;需 gcc 与 x86-64 环境,`ming cc` 运行)**:

```ming
// rdtsc:读时间戳计数器(out 双绑定 "=a"/"=d")
fn rdtsc() -> i64 with asm {
    let mut lo: i64 = 0;
    let mut hi: i64 = 0;
    asm {
        "rdtsc"
        out("=a", mut lo)      // RAX → lo(低 32 位)
        out("=d", mut hi)      // RDX → hi(高 32 位)
    }
    return lo + hi * 4294967296;
}

// bswap64:字节序颠倒(多指令模板用 \n\t 转义;in 操作数传值)
fn bswap64(x: i64) -> i64 with asm {
    let mut r: i64 = 0;
    asm { "mov %1, %0\n\tbswap %0" out("=r", mut r) in("r", x) }
    return r;
}

fn main() with io, asm {
    let t1 = rdtsc();
    let t2 = rdtsc();
    print(str(t2 > t1));       // true(两次读取单调递增)
    print(str(bswap64(72623859790382856) == 578437695752307201));  // true
}
```

直接 syscall 形态(getpid 桩)只适用于 **Linux x86-64 目标**——Windows PE 无稳定用户态直接 syscall 面(ntdll 系统调用号随 Windows 构建漂移):

```ming
fn my_getpid() -> i64 with asm {           // 仅 Linux x86-64
    let mut pid: i64 = 0;
    asm {
        "mov $39, %rax\n\tsyscall"         // Linux x86-64 getpid 系统调用号 39
        out("=a", mut pid)                 // 返回值在 RAX
        clobber ("rcx", "r11")             // syscall 约定破坏 RCX/R11
    }
    return pid;
}
```

- **门禁(第 13 效果,门禁机制全部自动覆盖)**:所在函数必须声明 `with asm`(否则 **M3029**,效果逐层传播——调用 `with asm` 函数的调用方同样要求声明);契约表达式调用含 asm 函数 → **M3029**(契约在空效果集下检查,非纯;声明处即检查,函数未被调用也发射);serve handler 效果白名单 8 不含 asm → **M3002**;REPL 环境效果集不含 asm → REPL 中调用含 asm 函数 **M3029**(M4017 在 REPL 不可观测)。
- **引擎口径(仅 ming cc 真实执行)**:tree/VM 执行到 asm 块 → **M4017[asm-cc-only]** panic("内联汇编仅由 C 原生后端(ming cc)执行;tree/VM 不伪装机器语义",退出码 101,run / --no-wasm / --tree 三路 stderr 首行逐字一致;M4016 unsafe 先例句式)。**只执行到 asm 块才 panic**——`with asm` 声明本身不触发,未执行 asm 块的路径在 tree/VM 正常运行。含 asm 函数永不 wasm eligible(effectOk 自动排除,零改动;`--strict-wasm --json` 下 wasm_status='none',dormant 形态先例口径,不误报 ok/fallback);C 资格经 **C6 旗标**(asmEffectsAllowed,仅 cc 路径传入——C5 unsafe 先例);静态证明面排除含 asm 函数(本地函数先例口径)。
- **build 具名回退**:`ming build` 遇 `with asm` 显式回退源码模式并具名原因("程序使用 with asm 内联汇编(仅 C 原生后端,部署形态 = 源码 + Node 或 ming cc)";usesAsm,unsafe/eval 先例同款),tools AOT 缓存 probe 同步排除——**asm 程序部署形态 = 源码 + Node 或 ming cc**。
- **范围边界(v1 明确不做,ADR-006 §5)**:可执行内存分配与跳转执行(mmap+exec,shellcode 嵌入前提);运行期 gadget 组链(ROP,依赖二进制布局/ASLR——编译期内联 asm 不服务);asm 块内跳转出块/长跳转;多架构模板(本后端单架构 x86-64 gcc);asm 作表达式/有值形态。
- **fuzz 合同不含 asm**:差分模糊器不生成 `with asm` 程序——asm 语义由专项测试(§77)锁定,差分合同 = "cc 侧逐字透传 vs 其余侧具名拒绝"(unsafe 单后端先例口径,如实登记)。
- **安全事实(诚实口径)**:asm 是语言最大逃逸舱口——**签名可见性是唯一防线**(效果签名 + 具名回落 + build 回退全部强制),不承诺"汇编代码无害"(与 unsafe 同款)。

### eval(裸 builtin;能力:eval,v0.69)

> 参见:§14 效果系统(第 12 个效果门禁面 `eval`;效果清单与传播)、§18 std.net 节(serve handler 内调 eval 的白名单拒绝)。

**运行时编译执行(ADR-005 12/12 裁决 go,2026-11-15;零新增 M 码)**:把一段 Ming 源码字符串作为**独立编译单元**编译并执行。eval 是**第 12 个效果门禁面**——Ming 的 eval 与其它语言的 eval 方向相反:其它语言把 eval 当逃逸舱口(跳出静态检查),Ming 把 eval 做成门禁面(效果签名可见、污点 sink 拦截、serve 白名单拒绝、AOT 拒载、配额继承、panic Err 化)——动态执行的全部事实都写在签名与类型里,唯一放进来的是"程序自己写给自己执行的代码"。

| 函数 | 签名 | 说明 |
|------|------|------|
| `eval` | `(src: str) -> Result[str, str]` · 效果 `eval` | 编译并执行 src(独立编译单元);Ok = 内层 main 捕获的 stdout;Err = 诊断 JSON 字符串(见下)。**调用方必须声明 `with eval`**(M3029 逐层传播;与 print 同调用形态,无 use 前缀) |

**四裁决语义(ADR-005 §2)**:

- **① 显式能力(`with eval`)**:新效果名 `eval`,M3029 逐层传播——效果清单即审计清单。`eval` 效果的语义 = "本函数执行动态编译的代码,其内部效果不可枚举"(与 `proc` 同款的能力粒度声明)。**不是隐瞒**:字符串里写着什么,审计者 grep 字面量就能看到;动态拼接使字符串内容不可静态审计——这个固有代价由 `with eval` 这行签名如实标出(有动态执行这件事本身可见,内容不可见)。
- **② 独立编译单元,检查零降级,失败一律 Err 化**:内层复用既有编译管线,全部 M 检查(词法 M1xxx / 语法 M2xxx / 类型·效果·契约·污点·穷尽性 M3xxx)在内层原档执行、**零降级**,诊断 `file='<eval>'`;外层不做任何对内层的静态分析——这正是"独立编译单元"的含义。内层缺 `main` → Err 含 **M3023**[missing-main]。**Err 载荷恒为 `--json` 协议同构 JSON 字符串**:编译失败 = N 条诊断;运行时失败(内层 panic M4003/M4015/… 与配额熔断 M4001/M4012/M4011)= 单条合成诊断,**内层诊断码不降级**;内层 panic/熔断**不穿透 eval 边界**(Err 化,外层存活——与 spawn"panic → join Err"同款隔离)。调用方 `json.parse` 后按现有 `--json` 消费习惯处理。
- **③ 污点 sink,无净化器**:eval 实参是污点 sink 位,`Untrusted[str]` 实参 → **M3049**(编译错误);**v1 无授权净化器**——"净化的代码"无机械定义(字符级闸拦不住语义;任何字符级白名单都会让"审核通过 = 可执行任意代码"成为错觉),污点值无类型出口进入 eval。**"标污外部输入(env/stdin/extern + v0.77 fs/net/proc 内容源)永不动态执行"由类型系统机械保证**——这是 Ming 的 eval 与其它语言的决定性差异(v0.69 登记的"fs/net/proc 内容可零诊断直入 eval"泄漏窗口,随 v0.77 内容源标污机械关闭)。合法来源 = 字面量 + 程序内合成的净 str(模板拼接、插件文本经程序自身逻辑生成);若未来出现执行用户提供脚本的真实用例,专属净化器按族扩展纪律另裁(登记不预支)。
- **④ 内层恒 tree 参考实现(2026-11-15 裁决微调)**:sync 子解释器先例同款(效果 builtin 内子执行同构),无引擎旗标——原"恒 VM"立场在实现期废弃(interp.js→vm.js 为 ESM 循环导入;tree 无字节码编译面,内层失败模式只剩 panic/熔断两类,Err 化干净完整);"恒 VM"的实质承诺全部保留:**内层永不 wasm/cc 加速、无引擎旗标、per-call 无缓存、动态性非性能**——代价 = 内层性能为 tree 级(低于 VM 字节码,per-call 编译成本反而更低),动态性换性能,明示取舍。

Err 载荷形态(字段与 `check --json` 协议同构):

```json
{ "ok": false, "diagnostics": [ { "code": "M3023", "name": "missing-main", "severity": "error", "message": "…", "file": "<eval>", "line": 1, "col": 1, "endLine": 1, "endCol": 1 } ] }
```

```ming
fn demo() with eval, io {
    match eval("fn main() with io { print(40 + 2); }") {
        Ok(out) => print("输出: \{out}"),     // 42——Ok = 内层 main 捕获的 stdout
        Err(e)  => print("失败: \{e}"),       // {"ok":false,"diagnostics":[...]}
    }
}
```

- **Ok 载荷 = 内层 main 捕获的 stdout(含内层 eprint——capture 混收,与 sync 子解释器 output 口径同款);无值交换**:内层与外层不共享值域(struct/Vec/Map 不可传递)——复杂数据交换经 `json.stringify` / `json.parse` 桥(边界明确,拷贝两次)。引入动态值类型违反"无隐式 anything"(design §1),不做——这是 Ok 载荷定为 str 的根本原因,不是实现偷懒。内层 main 正常返回(含非零退出码)→ Ok(退出码语义属进程边界,不进 v1 的 Err 判定)。
- **⚠️ 配额窗口(如实登记):内层全量继承 `--max-steps` / `--max-alloc` / `--max-ms`,按调用重置**——每次 eval 各自获得全量配额:`--max-ms 100` + 循环内 eval 1000 次,总墙钟可达 100s。**循环内 eval 的总预算按调用次数放大**(沿 sync 子解释器先例,ADR-005 §5⑤);"共享墙钟基线/剩余预算传递"列实现期裁决项,收紧另裁不预支。
- **per-call 编译,无缓存**:每次 eval 走全管线(词法→解析→全检查→执行),单次毫秒级;**高频循环调用不适用**——v1 无产物缓存(内容寻址缓存是 build 期机制;缓存列远期候选不预支)。
- **引擎与部署(范围裁决,如实登记)**:`with eval` 函数永不进 wasm/C 资格(strict 具名回落,资格面零改动自动拒绝);`ming build` 遇 `with eval` 显式回退源码模式并说明原因——**部署形态 = 源码 + Node**;`ming cc` 发射期显式拒绝(C1 形态);内层不做 wasm/cc 运行时编译(成本/复杂度裁决;"热循环动态生成纯函数"的真实用例出现前不预支内层二次入口)。
- **嵌套 eval 允许,64 层确定性守卫**:内层也是独立编译单元——内层程序同样可声明 `with eval` 再嵌套调用。链式自递归不受引擎递归深度守卫保护(每层内层是新解释器实例)——**嵌套深度 >64 层 → Err 化 M4005**(消息"eval 嵌套过深";深度与机器栈大小无关,保证可复现;JS 栈耗尽兜底同样 Err 化,外层存活)。
- **内层不支持 std.sync.spawn(如实登记)**:sync worker 以入口文件路径重建编译单元,内层入口是虚拟名 `'<eval>'`(无磁盘文件)→ spawn 后 `join` 恒 Err(ENOENT);内层的结构化并发请直接顺序执行或由外层承载。远期 worker 改传源码不传路径(登记不预支)。
- **两处白名单拒绝**:serve handler 内调 eval → **M3002**(eval 不进 handler 效果白名单 8——常驻网络面默认拒绝动态执行;serve 的请求载荷 + eval = 网络输入驱动编译,明确不开这个口,放开需独立威胁评估另裁);契约内调 eval → **M3029**(契约表达式在空效果集下检查,零新机制——契约里不可能藏动态执行)。
- **fuzz 合同不含 eval**:差分模糊器不生成 `with eval` 程序——eval 语义由专项测试(§72)锁定,不享受四引擎差分合同的自动覆盖(与资格面"具名回落"同款诚实口径)。
- **安全事实(ADR-005 §5,如实登记)**:eval 与外层共享同一 Node 进程,无 worker 隔离、**无沙箱**——`with eval` 承诺的是**可见性**(谁在动态执行,签名一行字)与**来源纪律**(污点无出口),不承诺"动态代码无害"。确定性不破:同一 eval 字符串 → 同一编译产物 → 同一行为(eval 不引入时间/随机/哈希序行为;"程序做什么依赖运行时字符串"这一事实由 `with eval` 签名如实表达)。

### 数字类型方法

- 整数/浮点共有:`abs() to_f32() to_f64() to_i8() ... to_u64()`(安全转换返回 `Option`)
- 浮点:`to_fixed(位数) -> str`、`is_nan() is_infinite()`
- 类型级:`i64.max_value()`、`u8.min_value()`、`f64.infinity()`、`f64.nan()` 等

> v0.1 没有文件系统、网络、进程、随机数 API——程序无法产生这些副作用。v0.2 起以 effect + capability 方式开放。

---

## 19. 工具链

| 命令 | 作用 |
|------|------|
| `ming run f.ming [-- args]` | 类型检查 → 编译字节码 → VM 运行;`--tree` 用树遍历引擎对照;`--json` 捕获输出进 JSON;`--strict-wasm`(或 `MING_WASM_STRICT=1`,v0.53)把 eligible>0 的 wasm 回落变成可见失败(exit 2 并点名原因;与 `--tree`/`--no-wasm` 互斥),`--json` additive `wasm_status: none\|ok\|fallback`;`--no-opt`(或 `MING_NO_OPT=1`,v0.94)关闭字节码优化管线;`--mem-report`(或 `MING_ALLOC_TRACE=1`,ADR-034)运行结束向 stderr 输出分配报告(见下方"分配可观测"行) |
| 发布期门禁参数(v0.32) | `--max-steps N` 步数、`--max-alloc N` 累计分配(Vec/Map 元素 + str 字符口径,超限 M4011)、`--max-ms N` 墙钟(超限 M4012);子任务继承限额。**模块 const 计费(#77,v1.27.2 已修,§160)**:模块 `const` 初始化(含字符串拼接/嵌套拼接/`const→const` 依赖/Vec 等通用分配)在编译期捕获 `constBilling`(owner 标记的事件序列,带 tree 源码 span),VM 运行时**首次 `OP.CONST` 物化**时按序重放到同一 `chargeAllocBytes` sink(每 owner 仅一次,未用 const 不计费);计量口径=按运行时首次物化/与 tree 一致,`--mem-report` 三腿同值;默认/`--no-wasm`/`--tree`/`--no-opt`/AOT 同判;优化器对带计费池下标跳过折叠/裁剪/窥孔/传播。**分配报告(ADR-034)不改变上述口径**:`--mem-report`/`MING_ALLOC_TRACE=1` 只是既有计数的只读观测与呈现,不修正、不补偿任何已知分歧(const 池 #77 已由 §160 对齐;仅余 wasm `str_cat` 码点 vs UTF-16) |
| 分配可观测 `--mem-report` / `MING_ALLOC_TRACE=1`(ADR-034,§23 Wave 2 B2) | **只读观测**:在唯一计费 sink `chargeAllocBytes` 上按源码位置聚合 top-N 分配报告,运行结束向 stderr 输出一次(默认关闭零输出、零行为变化;stdout、退出码、panic 诊断与 `--json` 输出逐字不变)。**正允许面**:`run`(有无文件参数均可,项目模式允许)与 `tools <存在的工具>` 执行路径;其余命令(含 `help`/`version`/`tools --list`)显式带 `--mem-report` 走 `fail` 口径具名拒绝 exit 1(`--json` 下 stdout 一行 `{ok:false,error}`);`MING_ALLOC_TRACE` 只认精确 `'1'`,只在 `cmdRun` 入口读一次(谓词单次求值),非 `run`/`tools` 路径静默无效。**形态**:stderr 人读多行文本(首行 `内存报告(单位=配额单位,非字节/非 RSS):合计 24 / 上限 268435456;峰值 24;事件 10;分配点 3(列出 3)`;分配点行 `  <alloc>  <file:line:col>  (<count> 次,单次最大 <max_single>)`,列宽按本次列出项左对齐;`<unknown>` 桶;M4011 时末行 `失败位置: <file:line:col> (M4011;累计尝试 N > 上限 L)。`;limit 非有限时 JSON 为 null、人读显示 `无上限`);`--json` 时 stderr 一行紧凑 JSON,字段 `version`(=1)/`engine`(tree\|vm)/`wasm`/`unit`("quota")/`total`/`limit`/`peak`/`events`/`total_sites`/`omitted_sites`/`top_n`(=20)/`sites[{file,line,col,alloc,count,max_single}]`/`failure`(主 Interp M4011 时 `{code:"M4011",file,line,col,attempted,limit}`,否则 null);与 `MING_STATS` 同开时报告在前、`MING_STATS` 仍在 stderr 最后;报告本身恒为一行紧凑 JSON(程序自身写 stderr——如 `std.log`——若存在则在其前)。**单位**:配额单位(Vec/Map 元素、str 字符、文件字节、目录条目;非字节、非 RSS);"峰值" = 累计计费最大值(模型单调,非存活量)。**同源**:与所选引擎自身 `--max-alloc` 同一计数器/口径/失败位置——M4011 的 `failure.{file,line,col}` 逐字等于诊断位置、`attempted` 等于消息"累计分配 N"(越限时在 `throw` 前记录,不改判定与异常文本)。**不承诺跨引擎数值相等**:已知 `str_cat` 码点 vs UTF-16(`strcat` 夹具默认 total=2、`--no-wasm`/`--tree` total=4)分歧原样反映,不补偿不改配额;模块 `const` 池(#77)已由 v1.27.2 §160 对齐为按运行时首次物化计费(与 tree 一致),不再是分歧面。**范围(如实登记)**:tree/VM+wasm 支持;worker(`proc`/`sync`/`serve`)、`eval` 内层、`test` 子实例各自计数不聚合(内层 M4011 不进主 `failure`);C 后端(`ming cc`)无累计计数器不支持;`ming build --mem-report` 拒绝;产物 launcher 不生成报告、不识别 `--mem-report`(按既有 argv 规则作程序参数透传),仅对 `MING_ALLOC_TRACE=1` 给具名 stderr 提示、不改退出码/输出。**env 继承风险**:`proc.exec` 未覆盖 `env`,`MING_ALLOC_TRACE=1` 会被子进程继承,子 `ming run` 的报告进入父程序捕获的 stderr(改变程序可见输出);建议优先用 `--mem-report` 旗标。**测试**:§138;`strcat` 分歧由 v138.31 锁定。零新增诊断码。 |
| `ming build`(项目模式 v0.38 / 缓存 v0.49 / 构建键 v0.53 / `--no-opt` v0.94) | 项目检查通过后产出 **dist 可移植产物**:app.bytecode.json(或 app.ming 源码模式)+ runtime 拷贝 + ming-app.mjs launcher(参数透传、`--` 剥离、panic → 101);Node ≥ 18 零依赖,`node dist/ming-app.mjs [-- args]` 即跑。**v0.49 起内容寻址缓存**:键 = 编译器版本 + 项目全部 .ming 源 + ming.toml(过包含保健全),命中且 dist 完整 → 跳过检查与编译;每次构建报告每模块**接口哈希**(签名/效果/契约规范化,排除函数体:`接口哈希:未变 N 个,变更 <文件>`);`--clean-cache` 清理缓存与 dist 并全量重建。**v0.53**:构建键条目改为**项目相对路径 + 内容**(修复嵌套目录重复与同名文件交换漏检)并注入 **Node 主版本**;`--json` additive 增加 `build_key/dist_hash/cache_hit/source_count/interface_hashes`。可复现承诺:**同 OS + 同 Node 主版本**下两次 `--clean-cache` 构建 `dist_hash` 相同(不承诺跨 OS 位级一致)。**源码回退面(诚实登记)**:受限形态一律回退源码模式并具名原因——`with sync`(spawn)/`with unsafe`/`with eval`/`with asm`/net 程序;此外**含 `test` 块的程序**当前也回退(提示"函数 test <名> 缺少签名"),此时 dist 含明文源(app.ming),**AOT test 块支持待评估(plan §5.1 N-66)**。**v0.94**:`--no-opt` 产出未优化字节码 dist,优化开关进入**构建键**(两态不互相假命中;`MING_NO_OPT=1` env 同义) |
| `ming build --target web [file.ming] [--out <目录>] [--title <文本>]`(plan §26.4 C2,`src/webtarget.js`) | **Web 目标(独立于 AOT build)**:把 wasm-eligible 纯函数打包为离线自包含静态站点——默认输出 `<项目根或 cwd>/dist/web`:`index.html`(自包含:标题/说明/函数卡片输入框与调用按钮/结果与错误区/内联 CSS/内联经典脚本 + 内联 base64 wasm + manifest;无 CDN/外网 URL/无 `eval`/`innerHTML`;标题与函数名 HTML 转义;`file://` 双击可用)、`ming-web.js`(纯 ESM 同一运行时:`createRuntime`/`createEmbeddedRuntime`/`boot`;浏览器自动 boot 并挂 `window.MingWeb={call,callRaw,functions,ready}`)、`app.wasm`、`program.json`(target/version/ming/title/functions:[{name,wasm,exportName,fnIndex,nParams,params,paramNames,ret}],声明序,未覆盖函数 `wasm:false`+`reason:"不在 wasm 机会集合"`);`--out` 覆盖目录、`--title` 自定义标题(默认 `Ming Web 目标`)。**资格单一事实来源**:`src/wasm.js` 的 `analyzeEligibility` + `tryCompileWasm`(与 VM 严格一致;编译前克隆 `compiled.spans` 保证重复构建确定性)。**子集边界(诚实登记)**:仅 wasm-eligible 纯函数——标量 i64/u64/f64/str 形参/返回与 wasm 已支持的 Vec/Map 形参(Vec/Map 返回值当前 wasm 发射期拒绝);不含 io/fs/net/ffi/unsafe/asm/async/host、闭包/lambda/本地函数、泛型、契约(requires/ensures)、窄型 let;`main with io` 不参与;形状分析通过但发射期拒绝的形态(数值 `VecLit`/`MapLit`/`.len()` 等)使 `tryCompileWasm` 返回 null → 具名 `MING_WEB_E_WASM_COMPILE` exit 1。**运行时 glue**:纯浏览器 JS(零 Node API),保留 wasm 全部 **86 项** `ming.*` 导入键(规范序;P4-4 默认按内嵌 `app.wasm` 实际直接 `call` 裁剪——已用非 math 处理器源码 + math 26 直接内联 `Math.*`/`pi`/`e` 零参常量,未用键为可调用 fail-closed stub 调抛 `MING_WEB_E_IMPORT`,扫描器遇 table/call_indirect/未知操作码/解析错误保守回落完整运行时,`fullRuntime:true` 模块选项恢复全部 86 实现且不增 CLI 旗标;`app.wasm`/`program.json` 字节不变;4 固定示例 `ming-web.js`≤30,000B / `index.html`≤40,000B,实测 27.0–28.4KB / 36.6–38.5KB),语义逐条对照 `src/vm.js`(panic 消息与 VM/tree 逐字一致、BigInt/Number 处理、线性内存 bump 与 `paramTop` 复位、配额默认 `maxSteps=Infinity`/`maxAlloc=268435456`/`maxMs=600000`);输入错误 `MING_WEB_E_ARG`/`MING_WEB_E_NOFUNC`/`MING_WEB_E_ARGS`。**错误与 CLI 口径**:无 eligible 函数 → `web 目标: 程序没有 wasm 可资格函数(需要纯数值/str 函数;无 io/fs/net)` exit 1 且不落盘/不建目录;未知 target → `未知目标 "X"(可用: web, native)` exit 1;checker error 先按诊断 exit 1 不产产物;`--json` stdout 纯 JSON `{ok:true,target:"web",out,files,diagnostics,manifest:{…wasm_functions,total_functions,functions概要}}`(错误为 `{ok:false,error}` 或诊断块);`--target` 仅 `build`/`cc` 接受(其他命令具名拒绝);`--clean-cache` 与 web 互斥 exit 1,`--with-source`/`--no-opt`/`--no-dist` 忽略并在人读 stderr 注明。**已知限制(诚实登记)**:无在线 playground 托管(仅静态文件;P3-A 未发布新增离线静态 playground 生成器 `scripts/build-playground.mjs`,预编译固定示例,见 `docs/web-target.md` §12)/无 TLS/后端逻辑;panic 只显示码+消息(无行号,消息已对齐 VM/tree);未做真实浏览器端到端(以 Node 导入产物 + 模拟 DOM 验证);严格 CSP 需允许 inline 或改用 ESM 托管;Web 目标不读写 AOT 缓存。示例 `examples/web_fib.ming`(P3-A 另加 `web_strings`/`web_math`/`web_containers`;策划 playground 4 示例);规范 `docs/web-target.md`;测试 §147 + `tests/web_test.mjs` + `tests/playground_test.mjs`。 |
| `ming cc f.ming [--emit-c] [--no-run] [--out 目录] [--target <triple>]` / `ming cc --target-list`(v0.39 C1 / v0.40 C2 / v0.41 C3 / v0.42 C4 / v0.53 str for-in / v0.54 C5 unsafe / plan §26.3 C3 交叉目标) | **C 后端**:eligible 函数(数值 + str + Vec[i64] + Map[str,i64] + Option[i64] + **Ptr/unsafe 形态**)+ AOT 形态 main → C(GCC/Clang -O2 编译并运行;panic/输出与 `ming run` 逐字对齐,含 M4003/M4006/M4007 消息);`--emit-c` 只产出 .c;`--no-run` 只构建不运行;编译器探测 MING_CC → PATH → 已知便携位置;`str` for-in 按 **UTF-8 码点**迭代(v0.53,ASCII/CJK/emoji 与 tree/VM 逐字一致);`--static` 静态链接;extern fn FFI(C4)。**C5(v0.54)**:`with unsafe` 是 C 专用资格扩展(效果 ⊆ {ffi, unsafe};wasm 路径不传该旗标)——`Ptr[mut u8]` → `unsigned char*`、`Ptr[u8]` → `const unsigned char*`,`std.mem.alloc/free` → `malloc/free`(失败 M4011),extern 槽接受/返回 Ptr;非 unsafe 程序的 C 输出逐字不变。**已声明覆盖范围**:上述 eligible 形态及其调用/for-in/match 组合;`for-in` 的 `str` 源支持 Ident 局部/参数,字面量/字段/const 源仍发射期拒绝;**print 位插值串已放行(v0.92 T5.2,段类型五类与 displayStr 逐字节,f64 负零归一 +0.0)**,表达式位插值串、Result 返回值、结构体/数组 FFI 参数不在此列——**不支持的语句形态在 C 发射期显式拒绝**(报 `C1 不支持该程序形态` 并 exit 1),需另用 JS 引擎运行;插值段含 Vec/Map 方法调用(如 `m.delete("x")`)时同样拒绝,但诊断理由措辞失准(#76,类型表不一致——该形态语句位可用,拒绝理由非"语句形态不支持")。**P2-2b(未发布,2026-12-28)**:局部 `Vec[str]` 进入 C 静态子集——`let`/`let mut` 标注 `Vec[str]`、空/非空字面量、`push`、`join`、既有 `len`/`is_empty`/下标读;值位 `str(i64/u64/f64/bool/str)` 转换;运行时 `ming_vecs_lit/push/join` 与 `ming_str_from_*` 按需发射(非 Vec[str] 程序产物逐字节不变);P2-2b 时点 `Vec[str].get`/下标赋值/`for-in`/其他 mut 方法/函数签名仍具名 C1 拒绝(**P4-A1a 未发布已补齐** get/pop + Option[str]/for-in/下标赋值/函数签名/mut 深拷贝，见 §24 最新条目；仍余 contains/reverse 等其余方法、循环体重赋值迭代变量、Option[str] match/display/expect C1 具名);`Vec[u8]` 等 let 标注负例不放宽;`docs/native-target.md` 同步。**P4-A1b(未发布,2026-12-29)**:C 静态子集 str 方法 + for-in 调用表达式——`str.split`(仅非空字符串字面量分隔符;UTF-8 字节精确匹配 JS 语义)/`chars`(UTF-8 码点)/`parse_i64`(ri64 载体重用;JS trim+BigInt 范围+逐字错误文案)/`to_upper`/`to_lower`(仅全 ASCII 字符串字面量编译期折叠)/`for x in <call expr>`(求值一次入临时局部;Vec[str]/str/Vec[i64]/Map[str,i64]);运行时 `ming_str_split`/`ming_str_chars_vec`/`ming_str_parse_i64` 按需发射(非相关程序产物逐字节不变);残余 fail-closed 具名(split 空/动态分隔符、to_upper/to_lower 非 ASCII/非字面量、parse_f64、其余 str 方法;bench #4 词频 cc/native 腿解锁)。**C3 交叉编译目标(plan §26.3,2026-12-18)**:见下一行 |
| `ming cc --target <triple>` / `ming cc --target-list`(plan §26.3 C3) | **交叉编译目标解析**(`src/crosstarget.js`,零依赖;仅 C 后端):支持目标 `x86_64-windows-gnu` / `i686-windows-gnu` / `x86_64-linux-gnu` / `aarch64-linux-gnu` / `x86_64-linux-musl` / `x86_64-macos` / `aarch64-macos`(各带 os/arch/abi/说明;windows 目标输出后缀 `.exe`,其余无后缀)。**宿主推导**:`hostTargetFor(platform,arch)`(win32 x64/ia32、linux x64/arm64、darwin x64/arm64;其余 `null`),`hostTarget()` 用 `process.platform/arch`。**工具链选择优先级**(`resolveCrossCC`):① `MING_CROSS_CC`(最高优先,任意 target 含宿主,强制使用不探测;`MING_CROSS_CC_FLAGS` 空格分隔附加参数)② 同宿主目标(target===host):`MING_CC` → PATH `gcc`/`clang`/`cc` → 已知便携位置(`C:/w64devkit/bin/gcc.exe` 等)③ 交叉目标(非宿主;`MING_CC` 不用于交叉目标,需显式 `MING_CROSS_CC`):`zig cc -target <triple>` → `<triple>-gcc`(windows 别名 `x86_64-w64-mingw32-gcc`/`i686-w64-mingw32-gcc`)→ `<triple>-clang`。**失败口径**:未知目标/无可用工具链 → exit 1 具名错误(列出已尝试编译器、host、`Fix` 与 `--target-list`;`--json` 为 `{ok:false,error}`),不创建输出目录/不产半成品 exe。**`--emit-c`**:只发射 C 源,忽略 `--target`(不要求交叉工具链);`--target-list` 打印支持列表+宿主(文本/`--json` `{ok:true,host,targets:[{target,os,arch,abi,exeSuffix,desc,host}]}`)exit 0,不要求文件参数(忽略其余位置参数)。**`--no-run --json`**:additive `target`/`cc`/`kind`。**已知限制**:仅 C 后端(未列 wasm 目标);交叉产物通常不能在宿主直接运行(用 `--no-run`);macOS 目标需 SDK 或 zig;不自动下载工具链。零新增诊断码/零语言语义变更;测试 §146。 |
| 自举工具(v0.27.1 / v0.40,Ming 自写) | `tools/mingkit.ming`(文件工具箱:read/write/replace 恰好 1 处/insert/delete-lines/count,一层转义,歧义写入拒绝;v1.04.2 起 read 行区间 start<1 具名拒绝(`start 必须从 1 开始`,与 delete-lines 既有口径一致),行区间须同时给 start 与 end——三参形态具名拒绝)+ `tools/engdiff.ming`(多引擎差分:`node bin/ming.js run tools/engdiff.ming -- <file.ming>` 一条命令对比 vm+wasm/tree/vm-only 三引擎 stdout+退出码)——用 Ming 写 Ming 的工具链,自举即验证 |
| 自举工具 v0.44 | `tools/diaghot.ming`(诊断热力图:聚合 `ming check --json` 的诊断码频次;v0.51.6 起参数可为**文件或目录**(目录递归收 .ming,跳隐藏/node_modules/dist)+ `--top N` 限量,缺省 Top-10)——语法/检查改进的数据依据 |
| 自举工具 v0.45 扩充(全部 Ming 自写,共 12 个) | `edit`(行级编辑器:show/get/set/ins/del/sub/append,行号越界拒绝、尾部换行保真)+ `wc`(行/词/字节;v1.04.2 起空文件计 0 行,输出 `0 0 0`)+ `find_files`(按名递归查找,跳隐藏目录与 node_modules)+ `tree`(目录树)+ `todo_scan`(TODO/FIXME 扫描)+ `log_analyzer`(ERROR/WARN/INFO 计数)+ `json_query`(JSON 字段提取)+ `batch_rename`(批量加前缀;破坏性:目录必须显式给出;v1.04.2 起同名目标拒绝覆盖(具名失败 exit 1,原文件保留),扩展名过滤 `txt`/`.txt` 同义)+ `file_organizer`(按扩展名归档;破坏性:同上;v1.04.2 起同名目标拒绝覆盖(原文件保留));v0.45.1 检视:全部 **args 优先、env 回退** 双接口 |
| 自举工具 v0.51.6 优化(脚本化纪律) | 9 个工具**错误走 stderr、失败退出码 1**(此前 stdout + 退出 0);`wc` 多文件附 total 行(单文件格式不变);`json_query` 点路径(`servers.0.host`:obj 段用键、arr 段用下标)+ 类型化输出(字符串裸输出,其余 JSON 原貌)+ 一次多路径(v1.04.2 起键不存在/下标越界的错误提示附该层实际键/实际长度 N,便于 AI 修正回路);`diaghot` 目录展开 + `--top N`;`batch_rename` **幂等**(已带前缀跳过,重复运行不再叠加);`tree` 可选深度参数;`todo_scan` 增扫 .mjs/.cjs;12 个工具全部 `ming fmt --check` 规范 |
| 自举工具 v0.79 追加 | `xnsni <url>`(URL → xn-- 十六进制 SNI 改写测试助手;CCS 2026 CircumVolve §4.3 方法——域名 ASCII 字节逐字节 hex + `xn--` 前缀(cloudflare.com → xn--636c6f7564666c6172652e636f6d,论文示例逐字);输出改写 URL 与 `curl --connect-to ... -H Host` 测试命令;实测 Cloudflare 301 与原 URL 一致、服务器宽容性依赖(example.com 拒绝)、IPv6/userinfo 显式报错;test §83 锁定) |
| 自举工具 v0.79 追加(二) | `xnopen <url> [--no-chrome] [--chrome=PATH]`(改写+自动探测+Chrome 启动一体)——curl 全配方探测对比原/改写响应码并输出判定(可通过/原站不可达但改写可达/改写不可达);Chrome 走 --host-resolver-rules 映射近似路径,**硬限制如实内置:Chrome 无法改写 Host 头**(Cloudflare 边沿实测 403),只有不校验 Host 的服务器可能显示内容;旗标经 `--` 透传;test §83 锁定离线判定与用法纪律) |
| 自举工具 v1.04.2 追加(2026-11-27;自举工具共 17 个,全部 Ming 自写) | `certverify <证书>`(线性不可满足证书**自洽校验器**——docs/proof-protocol.md §10 冻结判据的 Ming 第二实现:MVP = **仅自洽模式**,逐方向校验 Σλc=0(逐变量)+ ΣλK<0 + refs 序号(1 起连续/(断言序号,归一方向)升序/#ai≥1/d∈{0,1}/λ≥1)+ uses_goal/vacuous 形态 + 无证书原因登记集(src/proofcert.js REASON_TEXT 八条 = §10.5 表 + refuted 判定态)+ 结构文法逐行严格(未知行具名失败);**对照 SMT 重算不做**(需 S-表达式解析器,登记为后续版本候选),输出恒标注"仅自洽,未与脚本对照";退出码 0 全过/1 失败,失败明细走 stderr 具名 `义务\|方向 + 原因`;七语料 `tests/cert_fixtures/` 全过,负例(改 K/删引用/未登记原因)具名失败且判定与 examples/consumers/verify_cert.py 一致)+ `treehash <目录>`(**目录确定性指纹**——递归收集/相对路径按引擎序排序/逐行 `"<相对路径> <字节长度>\n"`/末行 `TREEHASH <hex>` = sha256(拼接串),空目录 = sha256("");读取失败(含 read_bytes 的 8MB 上限)不输出 TREEHASH 且 exit 1;符号链接无判别面如实登记(目录链接跟随;链接环实际先触 OS ELOOP(~62 层)具名失败,深度上限 200 只是兜底拦深树);**诚实边界(工具即语言验证的发现)**:文件内容是污源而 std.crypto 消费面是净槽(ADR-007"无字节洗白旁路")、污标量无净化器(ADR-012 §4.6)——**每文件级内容 sha256 在当前语言面做不了**,指纹 = (路径, 字节长度),能发现增/删/改名/截断,同长不同内容不可区分;内容级出口(如带 crypto 效果的 sha256_bytes)登记为语言候选,须架构师/ADR 裁决)+ `semver <A> <B> \| bump <X.Y.Z> major\|minor\|patch \| check <X.Y.Z>`(语义化版本比较(-1/0/1)/bump/check;strict 数值段 = 无前导零/i64 有界/**不支持 prerelease**(如实登记);bump 段上界守卫——具名失败 exit 1,不靠溢出 panic;test §118 锁定) |
| 自举工具 v1.05.0 追加(2026-11-27;自举工具共 18 个,全部 Ming 自写) | `moltbook <子命令>`(**moltbook 应用集成工具,#18**;效果 io, fs, net, env——env 为 HOME/USERPROFILE 凭证路径探测,ADR-016 §5.2 实现期登记)——agent 注册/登录/查看/答复/查询一体化客户端:`register`(注册,凭证文件落盘 + 打印 claim_url,**api_key 永不打印**)/`login`(已有 key 验证,归一化凭证落盘)/`me`(资料)/`post`(发帖,形态 `post <submolt> <title> [contentfile]`,内容 = contentfile 文件,缺省空内容)/`comment`(评论)/`read`(读帖,标题 + 评论树)/`feed`/`notifications`(+`--read-all` 已读标记)八子命令;评论树渲染深度封顶 50(超深层截断为占位行,exit 0 不 panic);post-id/submolt 须为 URL 安全字符(直接拼接请求路径,无百分号编码,ADR-016 §5 注记);全局旗标 `--base-url`(端点覆盖,测试对本地 mock server)与 `--creds`(凭证文件路径);污点链:凭证读取(Untrusted)→ `json.parse` → `as_str` 投影 → `std.unstr.sanitize_cli_path` 净化(拒绝面恰是 CR/LF 头注入防御面,ADR-016 §2.3,不新增净化器)→ headers sink 合法;帖/评内容经 **body 出向透传**(ADR-016 §2.1)+ `stringify_untrusted` 编码合法出网;错误走 stderr(具名透传状态码与消息体)、失败 exit 1;test §119 锁定(mock server 独立进程 + 动态端口,PAR_GROUPS 组 0) |
| `ming tools [--list] <命令> [参数...] [-- 透传...]`(v0.50 / 透传 v0.51.6 / AOT 缓存 v0.57) | **自举工具统一入口**:去掉 `node bin/ming.js run tools/xxx.ming --` 的长命令行摩擦。`patch/patch-all/read/write/append/insert/insert-before/del/count` → mingkit;`edit` → 行级编辑器;`diff` → engdiff;`diag` → diaghot;`wc/tree/find/json/todo/log/rename/organize/certverify/treehash/semver/moltbook` → 其余工具;任意 `tools/<名>.ming` 亦可直接调用;`--` 之后的参数透传给工具本体(工具自有选项,如 `ming tools diag examples -- --top 5`)。CLI 进程内路由(工具本体仍是 Ming,无额外进程启动);编辑类沿用"恰好 1 处/越界拒绝"安全语义。**v0.57 工具 AOT 缓存**:首次调用把工具字节码产物写入 `.ming-cache/tools/`(gitignored;键 = VERSION + Node 主版本 + 编译器源码指纹 + 工具文件名 + 源文本,临时文件 + rename 原子落盘;patch/patch-all 等同源命令按 basename 共享条目),命中直接跑产物——span/declSpans 回填使 panic 首行/源码摘录/调用栈与源码路径**逐字一致**(冷/热 stdout/stderr/退出码全等);`--json`/`--tree`/strict-wasm 旁路不缓存(原路径逐字输出),`--no-wasm` 仍走缓存(旗标传入产物 VM);损坏缓存自愈重建;仅零诊断、单模块、无 sync/unsafe 效果的工具可缓存(12 个自举工具全部满足,`ming run` 直连工具不写缓存)。`MING_TOOLS_DEBUG=1` 在 stderr 打印每次缓存决策(`[tools-cache] hit/stored/...`)。**性能如实记录**:热缓存净开销 ~25–30ms/次(usage-audit 目标 <20ms 未完全达标;对无缓存路径净改进 12–19ms/次;剩余地板 = bin 顶层导入 ~9ms + 核心模块图 ~15ms,进一步需 src 级瘦身——登记 plan §4.3.8) |
| 自举工具追加(2026-12-05;自举工具共 19 个,全部 Ming 自写) | `csv2json <in.csv> [out]`(**CSV 转换工具,#19**;效果 io, fs——RFC 4180 解析:双引号包裹、`""` 转义、字段内逗号与换行、CRLF/LF 双接受;出口按后缀自动选择:`.json` → 对象数组(表头行作键),`.xml` → Excel 2003 SpreadsheetML(纯文本,Excel/WPS 双击可开);列数不齐补空串、不丢行不截断;错误走 stderr、失败退出 1) |
| 自举工具追加(2026-12-05;自举工具共 20 个,全部 Ming 自写) | `csv2xlsx <in.csv> [out]`(**CSV → 真 .xlsx,#20**;效果 io, fs——手写 OOXML 容器:store 法 ZIP(仅 CRC32,零压缩零依赖)+ 六个 XML 部件([Content_Types].xml / _rels/.rels / xl/workbook.xml / xl/_rels/workbook.xml.rels / xl/styles.xml / xl/worksheets/sheet1.xml),值能解析为数字(ASCII 数字/可选负号/至多一个小数点/无前导零)则写数值单元格 `<v>`,否则内联字符串(不推断日期/货币/百分比);污点口径如实登记——Ming 不允许把文件内容拼成干净字节(Untrusted[Vec[u8]] 元素读得到 Untrusted[i64] 且污标量无净化器),故按单元格 XML 转义 + CR/LF/TAB 规整成空格 + sanitize_cli_path 取净值,规整后仍非法记 ● 不静默丢数据) |
| 无头浏览器自动化 | 完整链路文档:[docs/browser-automation.md](docs/browser-automation.md)(三条硬约束 / 动作脚本 DSL / 三种编排形态 / 已知边界 / 故障排查)。**定位 =「Ming 编排 + 宿主浏览器驱动」**——驱动是独立 Node 进程,不称「纯 Ming 无头浏览器」(design.md §4.1) |
| `ming check f.ming [...] [--json] [--no-cache] [--proof-report] [--warn-unproven-index] [--proof-format smt-lib\|cert] [--proof-manifest <path>] [--stub <目录\|文件>] [--strict-wasm]` | 只做静态检查。`--proof-report`:逐函数证明统计(文本一行/函数;JSON 下为 additive `proofs` 字段,含逐义务 index/kind/obligation/反例)+ **v0.55 契约摘要**(文本每函数一行 `契约摘要 requires=<完整|不完整|无> ensures=<已证|未证|无> 调用点=<N 可证, M 违反>`;JSON `proofs.summaries`);`--warn-unproven-index`:未证明的索引义务发 W3105(warning,不改退出码)(均 v0.52);`--proof-format smt-lib`(v1.1):把每个索引义务导出为 SMT-LIB 2.0 脚本(stdout 承载;`--json` 下为 additive `proof_smt` 字符串)——QF_LIA、逐义务两方向 push/check-sat/pop、内部判定逐块注释(规范与义务标识 `vc:<fn>:<序号>` 见 docs/proof-protocol.md);义务诊断 additive `proof_obligation_id`/`solver_status`(内部证明器口径;不带本旗标既有输出逐字节不变);未知取值报错 exit 1;退出码零变化;`--proof-manifest <path>`(v1.02.6,R-20/ADR-013;v1.03.1 manifest v2):与 `--proof-format smt-lib` **或 `cert`** 同用,在工件旁车写确定性 JSON 出处清单——**v2 = v1 的 8 键原序 + 末尾 `artifacts`(manifest_format=2,字段只增不改)**:工具版本/`pass_hash`(checker+prover+proofsmt 三文件)/`sources[]`(命令行输入 ⊕ use 依赖,展示路径原样 + 原始字节 sha256;项目模式按 ming.toml 根相对化)/`integer_model`/`engine_contract`(非机检)/`obligations[].internal_verdict`/`solver: null` 消费者回填位 + **`artifacts`**(本次导出的工件文本 sha256,各自存在才输出:`smt_lib_sha256` 或 `cert_sha256`;cert 模式 obligations 追加 `cert{low,high}` = `has_cert`/`uses_goal`/`vacuous`/`reason`),文本模式 stdout 仍为纯工件 + stderr 在诊断之后一行回执;`--json` additive `proof_manifest`;`-` 拒绝(与工件同占 stdout 会互相污染,给文件路径替代);输出路径与源/工具链源文件重合 → **拒绝覆盖** exit 1;不可读输入只跳过 sources;缺 `--proof-format` → exit 1 具名(路径含 `=` 用空格形式);**TOCTOU 口径**:`artifacts` 闭合"manifest ↔ 该次导出工件"的单次绑定(消费者可校验三元组一致性),smt 与 cert 两次独立导出之间**无互绑**(各自 manifest 各自绑定,不假装跨导出绑定);规范见 docs/proof-protocol.md §3.3/§4.5;`--proof-format cert`(v1.03.0,S-3a):导出**自产线性证书**(负环/Farkas 型:每条引用约束归一到 `Σ cᵢxᵢ <= Kᵢ`,存在非负整数 λ 使 `Σ λc = 0`(逐变量)且 `Σ λK < 0`;纯注释面文本,`--json` 下为 additive `proof_cert` 字符串),无证书的 proven 方向**具名**标注(`; 无证书:<原因>`)、覆盖率不承诺,`--proof-manifest` 自 v1.03.1 起同样适用于 cert(manifest v2 的 `artifacts.cert_sha256` 绑定证书文本;规范见 docs/proof-protocol.md §10/§4.5);`--stub <目录\|文件>`(v1.2,契约桥消费侧):对同名 `.mingi` 契约桩逐位核对 extern fn 签名(参数个数/映射类型/返回类型;`Untrusted[T]`≡`T` 载体一致),失配发 **M3052[bridge-signature-mismatch]**;无同名桩的 extern fn 零报告;**v1.4 S-5(ADR-015)**:对指向有桩 extern 的调用点做 requires 满足性检查——实参全为字面量时机械求值桩 requires,违反发 **M3053[bridge-contract-violated]**(error,同一调用点至多 1 条,message 含子句原文/代入值/桩 file:line),不可判不发诊断只计入 `--json` 的 additive `stub_contract.contracts = {checked, violated, unchecked}`(三者互斥,覆盖窄面如实计数)——纯 check 面语义零变化,不注入任何推导;`--json` additive `stub_contract` 注记;桩不可解析 → exit 1 具名(规范见 docs/bridge-protocol.md §7);`--strict-wasm`(v0.53):检查通过后验证 wasm 分层,任一文件回落 → exit 2 并点名原因(与 `--tree`/`--no-wasm` 互斥;JSON additive `wasm_status`) |
| `ming check <inputs...> --watch`(§25 Wave 2 B5,开发期便利) | **文件监听重检查**:先走一次与普通 `ming check` 完全相同的路径并输出同样诊断(不复制检查逻辑),随后保持进程监听,变更后重新检查并重新渲染同样输出。**监听对象**:命令行文件参数所在目录(非递归)+ 目录参数自身(递归;优先 `fs.watch(..., {recursive:true})`,平台不支持/throw 时退化为该目录的非递归监听并打印具名提示;不承诺跨平台完整递归);**项目模式**(无文件/目录参数,`ming.toml` 由 `projectEntry` 解析)监听 `ming.toml` 所在项目根(递归)并每次重检查前重新走 `projectEntry` 重读清单——`entry` 改变生效、imported 子目录变更触发、`ming.toml` 本身变更触发重读;只响应 `.ming`、`ming.toml` 与已检查文件,忽略 `.`/`_` 开头目录(与目录扫描忽略口径对齐)、`node_modules`、`dist`、`.ming-cache`、`testdata`。**输出**:启动时向 stderr 打印 `[watch] 监听中: <目录>;已检查 N 个文件(...)`;约 100ms 去抖,每次重检查前向 stderr 打印 `[watch] 文件变更: <路径>` 头;输出**不承诺确定性**。**前置错误 vs 源诊断**:只监听**已存在**的显式输入路径(不隐式监听未来创建的文件;要监听新文件用已存在的目录参数);输入路径不存在、清单入口缺失/清单诊断、`--proof-format`/`--proof-manifest` 用法错误、`--stub` 不可读/格式错、`--strict-wasm` 与 `--tree`/`--no-wasm` 冲突等**前置参数/配置/输入错误**在建立监听前具名 exit 1(不挂起、无 `[watch]` 头);**源诊断 error 不退出**,`--strict-wasm` 分层回落(exit 2)也继续监听(按普通 check 的退出语义区分)。**启动追赶**:watcher 先于首检建立(首检期间到达的事件进入 pending/queued,首检完成后安排一次追赶重检查,消除首检↔建 watcher 之间的漏事件窗口;fatal 时首检后立即 cleanup 关闭 watcher 并退出)。**退出码/生命周期**:SIGINT/SIGTERM 关闭 watcher、清除定时器后 exit 0(Windows 自动化测试仅断言进程终止——外部 `child.kill('SIGINT')` 为平台强制终止,真实控制台 Ctrl+C 走 SIGINT 处理器);**仅 `check` 接受 `--watch`**,与 `--json` 互斥(具名错误 exit 1,避免破坏 JSON 协议),其他命令(含 help/--help/version/无命令/坏命令)带 `--watch` 具名拒绝 exit 1;不带 `--watch` 时输出/退出码逐字节不变。**测试**:§139(登记 PAR_GROUPS 组 3)。零新增诊断码。 |
| `ming check` 增量结果缓存(plan §27.1 C1 后续;`src/checkcache.js`) | **默认开启、保守范围**(仅普通 `ming check` 的**显式普通文件输入**且 flags 仅含 `--json`/`--deny-warnings`/`--warn-unproven-index`):目录参数、项目模式(无文件参数)、`--watch`、`--proof-report`/`--proof-format`/`--proof-manifest`/`--stub`/`--strict-wasm`(含 `MING_WASM_STRICT=1`)、`--mem-report` 以及任何其它旗标/取值旗标一律绕过(直调原 `cmdCheck`,输出/退出码/行为与现状逐字一致)。**缓存目录** `<cwd>/.ming-cache/check/`(`.gitignore` 已忽略 `.ming-cache`);记录 `{schema:1,key,deps:[{path,sha256}],result:{exitCode,stdout,stderr}}`;键 = sha256(schema + VERSION + cwd + 输入展示路径列表 + 影响输出的旗标归一 `{json,denyWarnings,warnUnprovenIndex,stderrTty}` + 模式);`deps` = 入口文件(展示路径→绝对路径) + 全部已加载模块(`use` 的直接/间接依赖,含被导入模块)的源码 sha256。**命中条件**:记录可解析且 schema/key 一致 + 所有 dep 当前文件 sha256 与记录一致 → 直接回放记录的 stdout/stderr/exit(退出码),**不加载 parser/checker**。**失效/回退**:任一入口或依赖内容变化/缺失、旗标变化、cwd/版本变化 → 未命中重检并覆盖写回;坏 JSON/字段缺失/错 schema → 静默按未命中回退;原子写(先写 `<key>.<pid>.tmp` 再 rename,失败清理临时文件),按 mtime 最多保留 200 个 `.json`;写失败/损坏/修剪失败一律吞掉,不影响输出与退出码。**含 M3022 的诊断结果不写缓存**(缺失/不可读模块无法进入 deps,避免补建模块后被旧错误误命中)。**禁用**:`--no-cache` 或 `MING_CHECK_CACHE=0`(不读不写不日志);**可观测**:`MING_CHECK_CACHE_LOG=1` → stderr 一行 `[check-cache] hit` 或 `[check-cache] miss`(默认零输出;不污染 `--json` stdout,日志行不进入记录)。**等价性**:命中与未命中的 stdout/stderr/退出码逐字相同(含 `--json`、`--deny-warnings`、`--warn-unproven-index`、警告与 error 诊断);`stderrTty` 进键以免 TTY 彩色诊断与管道输出互串。零新增诊断码/语言语义变更;测试 §148(33 条,登记 `PAR_GROUPS` 组 3)。 |
| `ming check --verdict [--verdict-out <path>]`(plan §28.3,v1.27.0;`src/verdict.js`;协议规范 `docs/verdict.md`) | **统一裁决/假设工件**(只整理本次 check 已产生的真实数据,不新增检查/不执行程序/零语言语义变更/零新诊断码)。`--verdict`:stdout **只输出单个裁决 JSON**(`schema:"ming-verdict/1"`,2 空格缩进、LF、结尾换行、键序固定、无时间戳/随机/绝对临时路径;`ok`/`exit_code` 按 check 语义 0/1,`--strict-wasm` 回落 2;stderr 默认空:人读诊断/proofs/strict-wasm 提示/空目录与读取告警/缓存日志均抑制,数据进 JSON)。`--verdict-out <path>`:把同一 JSON 原子写(同目录 `.<base>.<pid>.<n>.tmp` → fsync → rename;失败具名 stderr `--verdict-out 无法写入 "<path>": …`、exit 1、清理临时文件、不留半文件、不自动建目录;写失败只改进程退出码,文档 `exit_code` 仍是 check 语义);对**能完成检查**的普通 check(文本或 `--json`,含诊断 error/warning/空目录告警)stdout/stderr/exit 逐字不变;**前置/参数错误走 stderr 具名 exit 1、stdout 空、不写文件(即使带 --json)**;写失败在正常输出后追加 stderr 行并 exit 1;`-`/空串拒绝;缺值/空串走参数错误(`--verdict-out 需要一个值`);等号形式只按第一个 `=` 切分(`--verdict-out=a=b.json` → `a=b.json`);**路径碰撞守卫**:目标与任一输入或已加载模块源文件重合(Windows 大小写不敏感)具名 stderr `--verdict-out 不能覆盖输入/已加载模块源文件 …`、exit 1、stdout 空、不写不改源文件。**互斥(具名 stderr exit 1,stdout 为空)**:`--verdict`×`--watch`;`--verdict`/`--verdict-out`×`--proof-report`/`--proof-format`/`--proof-manifest`;`--verdict-out`×`--watch`(`--watch --json --verdict`/`--json --verdict-out --watch` 报 verdict×watch 互斥,优先于 --watch×--json);无命令 `ming --verdict`/`ming --verdict-out x` 具名「只用于 ming check/缺少 check 命令」。**允许**:`--stub`(实际加载桩条目 → `assumptions.stubs{file,fn,line}`;M3052/M3053 照常诊断)、`--strict-wasm`、`--deny-warnings`、`--warn-unproven-index`、`--no-cache`、`--json`(`--json --verdict` stdout 仍为裁决文档、`assumptions.flags.json:true`;`--json --verdict-out` stdout 保持普通 check JSON;错误路径仍 stderr、stdout 空);仅 check 接受,其它命令(含 --json 同用)具名 stderr exit 1、stdout 空。**绕过增量缓存**:含 `--verdict`/`--verdict-out` 不读不写不加载缓存、`MING_CHECK_CACHE_LOG=1` 无 hit/miss;普通 check 缓存零变化。**内容**:`tool{name,version}`、`inputs`(命令行顺序入口展示路径;项目模式=清单解析后的入口绝对路径)、`files`(实际检查文件;目录模式=绝对路径)、`diagnostics`(既有 `code/name/severity/message/file/line/col/endLine/endCol`+可选 `hint/fix/notes/proof_obligation_id/solver_status`,附 `column`=`col` 别名)、`summary{files,diagnostics,errors,warnings}`、`obligations`(与 `collectProofs`/`--proof-report` 同源:`id=vc:<fn>:<n>`(跨模块同名可重复,唯一键 `(module,id)`)、`module`(模块 absPath 相对 cwd 的归一化路径;目录/多入口区分跨目录同名模块)、`file`(非目录=既有展示路径、目录模式=模块绝对路径)、`kind`、`status=kind`、`index/obligation/line/col/column/counterexample/scope/solver_status`(proven→unsat/violated→sat/unproven→unknown))、`proof_summary{total,proven,violated,unproven,unknown,functions,collected}`(`total=proven+violated+unproven+unknown`;`proven` 仅指已采集 QF_LIA Vec 索引边界义务、不消除 M4003;`collected`=是否完整采集(所有入口完成检查、无 M3022/M3025 加载失败、无 M1/M2 词法语法错误、无输入读取告警);部分失败时 false 但 obligations 保留已成功入口真实记录,`not_collected:["obligations"]`+`notes` 说明不完整;全部失败/零义务另有 `notes`)、`assumptions{stubs,extern_fns,host_fns,unsafe,asm,flags,scan,not_claimed,not_checked}`(AST 实际扫描:extern/host 顶层声明、实际出现的 `UnsafeBlock`/`AsmBlock`(仅声明效果或 Ptr 无块不列)、记录带 `file`/`module`(目录模式 file 归一绝对路径)、`scan{modules,complete,note}`(complete 仅当全部入口完成检查且无 M3022/M3025/M1/M2/输入读取告警;否则 note 说明可能遗漏);`flags{strict_wasm,deny_warnings,warn_unproven_index,no_cache,json,stub}`;`not_claimed`/`not_checked` 恒有静态数组:不证明终止/资源上界/一般功能正确性/运行时内存安全/外部实现正确性/硬件与 JS 运行时;运行结果/wasm/C 路径不在 check 裁决;unsafe/asm 仅 `ming cc` 真实执行)、`engines{wasm{requested,checked,status,files[{file,status,eligible,reason}],note},c{run:false,eligible:"unknown",status:"not_run",note}}`(仅 `--strict-wasm` 且无 error 时实调 `wasmLayerStatus`,三态 ok/fallback/none,否则 `not_checked`+note;C 不运行不伪造资格)。**测试**:§149 36 条(`PAR_GROUPS` 组 3);usage/`--help` 含两旗标;`docs/quickref.md` check 行内补旗标(399 行不变)。 |
| `ming check --contract-coverage [--json] [--proof-report]`(plan §30.1,v1.27.1;`src/contractcoverage.js`;协议 `docs/contract-coverage.md`) | **契约覆盖率指标**(纯观测旗标,不改检查/诊断/退出码):统计本次 check 实际解析出的模块中有函数体的 `FnDecl`(顶层 `top`/impl 方法 `method`/本地函数 `local`;`extern fn`/`host fn`/trait 无体签名不计)是否声明 `requires`/`ensures`;`--json` additive `contract_coverage`(`schema:"ming-contract-coverage/1"`:summary{functions,with_requires,with_ensures,with_both,with_any,without_any,percent_with_any} + functions[{module,file,fn,kind,line,column,requires,ensures,has_contract}] + complete/note/not_claimed);文本追加 `contract-coverage: 函数 N, 有 requires a, 有 ensures b, 任一契约 d (x%), 无契约 e` + 每函数一行;不完整(M3022/M3025/M1/M2/部分入口)→ `complete:false` + note 仍列已加载函数;互斥 `--verdict`/`--verdict-out`/`--proof-format`/`--proof-manifest`/`--watch` 与非 check 具名 exit 1;绕过 check 缓存;**只统计声明≠契约被证明/正确/充分**;§151 24 条 |
| `ming test f.ming\|目录 [--json] [--filter 名] [--deny-warnings]` | 运行 test 块(目录递归扫描;新增细节见下方 §23 Wave 1 两行) |
| `ming check <目录...>` / `ming test <目录...>`(§23 Wave 1) | **目录参数**:递归扫描 `.ming`(跳过 `.`/`_` 开头目录、`node_modules`、`dist`、`.ming-cache`、`testdata`;命令行文件/目录参数按**参数顺序**处理,目录内递归发现按**字典序**,同文件按 `path.resolve` 去重;目录模式下路径统一为绝对路径;指向普通文件的 `.ming` 符号链接会被检查(按链接路径显示),目录符号链接/junction 不递归(避免环);不可读目录/断链在 stderr 告警,目录 JSON 附加 `read_errors`)。**诊断去重/归属**:同一模块被多个入口 `use` 时,`Checker.run()` 会带上被导入模块的诊断且 `span.file` 可能是相对展示路径——目录模式用该次检查的 `modules(file→absPath)` 映射把 `span.file` 归一为绝对路径,再按 `(absPath, code, line, col, endCol, message)` 去重;每诊断只输出一次,per-file `errors/warnings` 只统计**归属该文件**(`absPath === path.resolve(f)`)的诊断,`summary` 基于去重后的集合。`ming check <目录>` 逐文件检查并输出每文件 + 汇总(`已检查 N 个文件:E 个错误,W 个警告`);`--json` 附加 `files`、`results:[{file,ok,errors,warnings}]`、`summary:{files,errors,warnings}`(单文件/多文件参数 JSON 不变)。`ming test <目录>` 逐文件跑 `test` 块,输出 `按文件:` 汇总 + 总计;`--json` 附加 `summary`/`per_file:[{file,passed,failed,errors,warnings}]`。**空目录口径(check/test 统一)**:仅当全部输入展开后 0 个 `.ming` 文件 → 明确报错 + exit 1(JSON 含 `ok:false,error,diagnostics:[]`,test 另含 `passed:0,failed:0,results:[],summary,per_file:[]`);若还有其它有效输入 → 忽略空目录、stderr 告警并照常检查;目录内有 `.ming` 但无 `test` 块 → test 提示 `未发现任何 test 块` 并 exit 0(带 `--filter` 且无匹配时改提示 `无匹配 --filter "..." 的 test`,同样 exit 0)。**`--deny-warnings`**(check/test):任意 W3xxx 警告即 exit 1;人读模式 stderr 提示含警告数;check `--json` 的 `ok` 反映"无 error 且无 warning"并附 `deny_warnings`/`warnings`;`--strict-wasm` 回落仍优先返回 exit 2。**顺带修复**:`--filter 名`(空格形式)此前未入全局 `VALUE_FLAGS` 被当作位置文件参数,现已生效(已知轻微副作用:`run f.ming --filter x` 会把 `x` 当 `--filter` 的值吞掉——`filter` 仅 `test` 使用,其它命令忽略该值) |
| `ming doctor [--json]`(§23 Wave 1) | **环境自检**(逐项 ✓/⚠/✗):Node 版本(按 package.json engines,最低 >=18)、Ming 版本与 package.json 一致、核心模块加载(loadCore)、WebAssembly 可用(空模块校验)、C 编译器探测(复用 cc 探测;缺只告警)、`tests/docs_check.mjs`(存在时运行并显示末行;非零退出 → ✗,超时/ENOBUFS/signal 时 detail 附 `r.error.code`/message)、当前目录 `ming.toml`(有则解析显示 name/version/entry,解析错误 → ✗;无则告警说明);任一 ✗ → exit 1;`--json` 输出 `{ok,version,node,platform,checks:[{id,status,detail}],summary:{ok,warn,fail}}`;只接受 `--json`——未知旗标/位置参数/`--host` 具名拒绝 exit 1 |
| `ming api [std.<模块>\|<模块>] [函数名] [--json]`(§23 Wave 1) | **std API 查询**:无参 = 24 模块/142 函数列表(动态取自 `STD_MODULES`);给模块 = 该模块全部函数(签名 + `[effect: …]` + `panics:` + `cost:`;带可选参数范围的函数附 `(可选参数:min–max 个)`);给模块+函数名 = 单函数。模块名接受 `std.net` 或 `net`。签名渲染委托 `checker.typeStr`(`unit` → `()`,函数类型无 `fn` 前缀);`jsonval` → `(JSON 兼容)`;`sync` 5 函数、`json.parse`/`json.stringify_untrusted`、`bin.unpack_*` 6 函数、`base64.encode/decode`、`utf8.decode/encode`、`compress.gzip/gunzip` 共 19 个走 `STD_SIG_OVERRIDES` 文本覆盖(载体分派签名显示净/污两分支)。`--json`:`{ok:true,modules:[{name,module,functions,summary}]}`(无参)或 `{ok:true,module,functions:[{name,signature,effects,panics,cost,min?,max?}]}`;未知模块/函数 → exit 1(人读 stderr 具名,未知模块与未知函数均附「最接近:<名>」;`--json` 输出 `{ok:false,error}`);只接受 `--json`(未知旗标/过多位置参数/`--host` 具名拒绝) |
| `ming explain <file>:<line>[:<col>] [--json]`(§24 Wave 2 B1) | **调用点可见性**:静态定位该位置最内层 `Call`(定位 span = callee 首 token .. 右括号,endCol 为排他端;行/列 1 基;列省略按该行取最内层——包含深度优先、并列取源码序第一个),按 `src/explain.js` 解析(建模词法作用域:参数/块内 let/块级本地 fn/for·while-let·match 模式/lambda 形参与捕获,覆盖 struct·map 字面量与字符串插值内的调用;局部绑定遮蔽同名 std 模块/内建/顶层 fn 时不误报,返回 `unresolved` + note):同文件顶层 `fn` → `fn`(签名与 `ming doc` 同口径,effects 声明序,panics/cost 为 null + note;同名顶层重复声明 → `unresolved` + note M3009);`host fn` → `hostfn`(signature `host fn name(...) -> ...`,effects `['host','async']`,panics/cost null,note 需 `with host, async`);std 函数(仅显式 `use std.<mod>` 绑定/别名 或根命名空间 `std.<mod>.<fn>`)→ `std`(未 use 的 `<mod>.<fn>` 不再隐式兜底,返回 `unresolved` + note「未导入」;数据来自 `STD_MODULES` + `src/stdmeta.js`:renderSignature/effectsOf/STD_META 的 panics/cost,callee 规范化为 `std.<mod>.<fn>`);内建 → `builtin`(effects 由 `BUILTIN_FNS` 尽力标注);块级本地 fn → `fn`(其签名/effects);方法调用/未知 → `unresolved` + note。文本输出:`<file>:<line>:<col>  <kind> <callee>` + `signature`/`effects`(无效果 `无`)/`panics`/`cost`(无数据 `(无静态元数据)`)行,note 有则附行;`--json` 输出同一结构 `{ok:true,found:true,kind,callee,signature,effects,panics,cost,note?}`(纯 JSON);位置格式错/文件不存在/无调用/语法错误 → exit 1(人读 stderr 具名;JSON `{ok:false,error}`);只接受 `--json`(未知旗标/多余位置参数/`--host` 具名拒绝) |
| `ming effects <file> [--json]`(§24 Wave 2 B1) | **文件顶层 fn 效果清单**:按声明序列出顶层 `fn` 与 `host fn`(`line`/`signature`/`effects`;签名与 `ming doc` 同口径、effects 按声明序、async 隐式效果按 `effectNames` 口径、`host fn` 签名 `host fn name(...) -> ...` + effects `['host','async']`、无效果函数 `[]`);文本每函数一行 `<line>  <signature>  effects: <…|无>`;`--json`:`{ok:true,file,functions:[{name,line,signature,effects}]}`(纯 JSON);文件不存在/语法错误 → exit 1 具名;只接受 `--json`(未知旗标/多余位置参数/`--host` 具名拒绝) |
| `ming perf [--json] [--quick] [--gate] [--write-baseline [path]] [--baseline <path>] [--count N] [--limit-startup-ms N] [--limit-check-ms N] [--limit-rss-mb N]`(plan §26.1 C1 + P4-0) | **性能/内存/体积预算基线门禁**:16 指标(旧 6 + P4-0 新 10 趋势指标)。旧 6 = `node_boot_ms`(`node -e 0` 中位,本机 Node 启动硬底)/`startup_ms`(`ming version` 中位)/`startup_overhead_ms`(=max(0,startup−node_boot))/`check_50k_ms`(确定性 50,000 条 `x = x + k;` 赋值语句 fixture ≈50,004 行的 `ming check` 中位;写 `os.tmpdir()/ming-perf-*`,finally 清理)/`run_hello_ms`(`ming run examples/hello.ming` 中位)/`peak_rss_mb`(check 50k 子进程 `process.resourceUsage().maxRSS`:仅 env `MING_PERF_RSS=1` 时 `bin/ming.js` 退出钩子用 `fs.writeSync(2,…)` 写一行 `MING_PERF_RSS_KB=<KB>`,perf 解析后 KB/1024;解析失败→null 不崩)。P4-0 追加 10 项(metrics 末尾顺序固定,仅趋势指标不入门禁):`run_hello_rss_mb`(run hello 子进程同钩子 KB→MB 中位;缺失 null)/`check_cache_hit_ms`(临时 cwd 同 50k fixture:冷 `MING_CHECK_CACHE=1 MING_CHECK_CACHE_LOG=1` 校验 `[check-cache] miss`,随后 runs 次命中校验 `[check-cache] hit` 中位,含 Node 启动;校验失败 throw)/`check_cache_hit_rss_mb`(命中子进程 `MING_PERF_RSS=1` KB→MB 中位;缺失 null)/`mcp_warm_ms`(单次 `scripts/perf-mcp-driver.mjs` 驱动 `bin/ming-mcp.js` stdio:pipes 下发 initialize+notifications/initialized 后 runs 次计时 `tools/call ming_check` path `examples/hello.ming`,校验无 error 且 result.isError≠true,stdout 单行 JSON `{ok:true,calls_ms}` 父取中位;不含 driver/服务器启动,超时/kill 清理)/`web_fib_kb`/`web_math_kb`(`build --target web` 到临时目录,4 文件 `index.html/ming-web.js/program.json/app.wasm` 合计字节/1024 round1;每项只构建一次,与 runs/quick 无关)/`aot_total_kb`/`aot_bytecode_kb`(临时 `ming.toml`+`main.ming` 项目 `build --json`,dist/ 递归合计与规范主字节码 `dist/app.bytecode.json` 字节/1024 round1)/`native_c_kb`/`native_exe_kb`(best-effort `build --target native examples/hello.ming`,hello.c 与 hello[.exe] 字节/1024 round1;失败/缺编译器/C1 → null 不抛)。子进程 env 剥离 ambient 12 旗标 `MING_NO_OPT`/`MING_WASM_STRICT`/`MING_ALLOC_TRACE`/`MING_PERF_RSS`/`MING_CHECK_CACHE_LOG`/`MING_STATS`/`MING_CHECK_CACHE`/`MING_TRACE`/`MING_WASM_DEBUG`/`MING_TOOLS_DEBUG`/`MING_HOST_TRACE`/`MING_LSP_TRACE` 后按步设置(保留 PATH/MING_CC/proxy;MCP driver 对子服务器同样剥离;MCP 步骤 `MING_CHECK_CACHE=0` 不落仓库缓存);外层 spawnSync 超时 = driver 内部 `--timeout`+10s,driver 自带超时/SIGTERM/SIGINT 清理(POSIX detached 进程组 kill(-pid)、Windows taskkill /T /F、关闭流)并 exit 非 0,外层仅兜底以 SIGKILL 后按 pid 尝试树杀;full=3 次取样中位、`--quick`=单次、`--count N` 指定次数。`--json` 固定键 `{date,node,ming,quick,metrics:{16 键},limits,gate}`(`MING_PERF_DATE` 可固定 date;`gate` 未启用为 null);人读多行(单位 ms/MB/KB,null 显示 N/A)。**门禁**:`--gate` 对比 `tests/perf.baseline.json`(或 `--baseline <path>`),`value > limit` → exit 1 且 stderr 逐行 `FAIL <metric>: <value> > <limit> (ratio <r>)`,stdout 仍完整(JSON 仍合法);通过 exit 0;`--quick` 门禁只核对 core 三项(`startup_ms`/`check_50k_ms`/`peak_rss_mb`),full 追加 `run_hello_ms`/`startup_overhead_ms`(若基线有阈值);P4-0 新 10 项不在 `PERF_GATE_CORE`/`PERF_GATE_EXTRA`,仅记 limits/budgets 不核对;缺指标记 `gate.skipped` 不误报;`--limit-startup-ms`/`--limit-check-ms`/`--limit-rss-mb` 覆盖阈值(非负数字,可小数)。**基线**:`--write-baseline [path]`(缺省 `tests/perf.baseline.json`;或 `--write-baseline=<path>`;`<path>` 亦可作唯一下一参数)写 `{schema:'ming-perf-baseline-v1',date,node,ming,quick,metrics,budgets,limits}`(schema 不变;budgets=limits;阈值=实测×余量 `ceil`:startup/check/run/overhead/check_cache_hit_ms/mcp_warm_ms ×1.5、peak_rss/run_hello_rss_mb/check_cache_hit_rss_mb 与 8 项体积 ×1.3、下限 1;null 指标不写 limits;quick 可写但 stdout 注明单次取样)。**CI**:`.github/workflows/ci.yml` 的 perf 步骤 = `--quick --gate --json --limit-startup-ms 1500 --limit-check-ms 6000 --limit-rss-mb 1024`(固定宽松上限:CI runner 慢且共享,不把本机基线阈值当跨机承诺)。**旗标纪律**:只接受上述旗标(未知旗标 `perf 不识别旗标:…`;位置参数仅 `--write-baseline [path]` 可用;`--host` 具名拒绝);非法数字由 parseArgs 具名拒绝。**诚实边界**:本机 `node -e 0` ≈78–82ms 是 Node 启动硬底(未做 SEA,无法在 CLI 内消除);`check_50k_ms`/`run_hello_ms`/缓存命中/MCP warm 均含 Node/子进程启动(各自标注);基线是本机同窗口实测记录不是跨机性能合同;`run_hello_ms` 是 `ming perf` 测的 `ming run examples/hello.ming` VM+wasm 默认腿;P4-0 体积为当前构建产物实测(web/AOT/native;native 两列无编译器时为 null)。零新增诊断码/零语言语义变更;测试 §145(25→33)。 |
| `ming fmt f.ming [--write\|--check]` | 规范格式化;`--check` 用于 CI。**保留 `requires`/`ensures`/struct `invariant`(v0.56 起;此前会丢弃——修订记录已登记)**。**A7 写前往返守卫(§23 Wave 1,2026-12-16)**:格式化产出后:① **无条件重解析**原文与格式化结果(任何词法/语法诊断直接 `FmtError` 拒写;绝不放行非法语法);② 比对注释流——行注释(doc 标志+归一化文本+顺序)与块注释(全源扫描含嵌套与字符串插值表达式内部;`lexer` 不记录块注释);③ **无条件比较规范化 AST 语义等价**(忽略位置;asm 模板拼接;`msgRaw` 参与;`docs` 挂载关系为已登记边界)。任何不一致抛 `FmtError` → 打印 `文件:行:列` 错误、该文件不落盘、exit 1。**fmt 合法归一化放行**:struct/invariant 列表尾逗号、asm 模板按 `\n` 拆行、重复 `requires`/`ensures` 子句后者覆盖、raw 前缀 `r"..."` → 普通字符串(运行时值不变)。**含块注释(含字符串插值内部块注释)的文件此前会被静默删除注释,现在被拒绝写入并报错 exit 1**;`--check` 与无旗标 dry-run 走同一守卫(失败即 exit 1、不输出格式化结果) |
| `ming doc f.ming [--json]` | 提取 `///` 文档。`--json`(v0.58):稳定 schema `{ok, file, items:[{kind: fn\|struct\|enum\|trait\|const\|impl, name, line, doc, signature}]}`——doc 为 /// 行去前缀原文,signature 为 AST 重建(impl 方法含 `with` 效果与 `requires`/`ensures`,与顶层 fn/fmt 口径一致;trait 方法语法无 effects,渲染不变),impl 的 name 为 `impl <trait> for <类型>`;默认文本输出逐字不变。`--index`(v0.58):`ming doc f1.ming f2.ming ... --index` 多文件聚合 `{ok, files: N, items:[{file, ...单文件 item 同形}]}`(每项前置 file,按命令行顺序);单文件加 `--index` 输出同 schema;无 `--index` 多文件只处理第一个;读失败/解析诊断错误路径与 `--json` 协议一致(exit 1) |
| `ming bridge extract --from ts\|py\rust <file.ts\|.py\|.rs\|目录> --out <目录> [--json]`(v1.2;py = v1.6/ADR-018;rust = v1.7/ADR-019) | **契约桥 MVP(S-4)**:把 TypeScript 导出函数(JSDoc 契约候选)提取为**确定性** `.mingi` 契约桩——每个 TS 文件生成同名桩(`x.ts` → `x.mingi`;目录输入递归 `.ts` 并在输出目录保留相对子目录结构);`--from` 只接受 `ts`/`py`/`rust`(其他取值 exit 1 具名);类型映射 7 项(number→f64、bigint→i64、string→str、boolean→bool、number[]/readonly number[]→Vec[f64]、readonly string[]→Vec[str]),表外类型 → 该函数跳过并在桩头**具名注记**(诚实跳过);契约候选 = JSDoc `@param`/`@returns` 描述中的二元算术不等式(`x.length` → 长度符号 `len$x`;解析不了只留签名,不发明语义);**v1.02.3 起(R-18)桩携带效果/污点元数据**——`@effects io, fs` → `effects` 行(效果名经 KNOWN_EFFECTS 校验,未知名逐名丢弃 + 桩头 `note` 具名)、`@taint return`/`@taint param <名>` → `Untrusted[str]` 类型文本(仅 str 载体;载体等价比对天然覆盖);**格式版本 2**(解析同时接受 1 与 2:v1 旧桩零报错,v1 文件含 `effects` 行 → 具名错误);输出无时间戳/无随机序(逐字节可复现);端到端示例 `examples/bridge_demo/`(TS + Ming extern + 入库黄金桩)。**v1.6 起(ADR-018)第二源语言 Python(`--from py`)**:PEP 484 类型注解 + docstring 数学不等式行(Google `Args:`/`Returns:` 分节优先,散行不等式兜底——多参行归函数 requires,仅 result/无名行丢弃);类型映射 8 项(int→i64、float→f64、str→str、bool→bool、list[T]/List[T]→Vec[T]、dict[str,T]/Dict[str,T]→Map[str,T]、T\|None/Optional[T]→Option[T]、无注解/表外→参数跳过);无注解/表外参数 → **参数跳过、函数保留**(与 TS"表外→函数跳过"不同——extern 须按桩内参数集声明);`len(x)` 调用形态 → `len$x`(预改写走 TS 通道,含"必须 Vec 参数"守卫);`**` 幂整数底**整数指数(0..64)求值折叠为字面量(负底数不折叠);只取顶层 `def`(类方法/缩进 def 静默不扫,async def 具名跳过);坏行跳过不报错;坏文件行扫描不抛错(垃圾文本 → 空桩头、截断 def → 具名 skipped,均不算失败;stderr 警告仅防御性兜底);Python 侧无效果/污点抽取面(登记候选);消费侧 M3052/M3053 零改动。**v1.7 起(ADR-019)第三源语言 Rust(`--from rust`)**:顶层 `fn`/`pub fn`/`pub(crate) fn`(可见性前缀剥,impl 方法不扫)、泛型 `fn name<T>` 剥名照抽、`where` 子句忽略(不进桩不报错)、`async`/`unsafe` 具名跳过;契约载体 = `///` doc 注释数学不等式行(散行,`//!` 内层不扫;文法与 TS/Python 同一套:`len(名)`→`len$`、`**` 幂折叠、四则邻接整条丢弃);类型映射:窄型同名(i8/i16/i32/i64/u8/u16/u32/u64)、isize/usize→i64/u64(64 位近似 + note 具名)、f32→f64(note)、String/&str(生命周期剥离)→str、`&[T]`/Vec<T>→Vec[T]、HashMap/BTreeMap<String,V>→Map[str,V]、Option<T>→Option[T];Result 返回 → 函数具名跳过;元组/原生指针/非 String 键等表外参数 → 参数跳过、函数保留(同 Python 口径);mut 可变性不进桩;消费侧 M3052/M3053 零改动。**边界**:源语言 = TypeScript + Python(v1.6 起)+ Rust(v1.7 起);效果面为**下游工具/Agent 消费的元数据**(extern 隐含 ffi,语言面无第二声明位,不做语言层核对);规范与诚实限制见 `docs/bridge-protocol.md`(Python 源 = §11;Rust 源 = §12) |
| `ming lsp`(stdio JSON-RPC;v0.5 诊断/hover,v0.58 三新查询) | **LSP 语言服务器**:initialize/shutdown、didOpen/didChange → publishDiagnostics(全部诊断含 hint)、hover(签名 + /// 文档)——编辑器缓冲区优先于磁盘内容。**v0.58 补全/跳转/符号**:`textDocument/completion`(标识符/字段方法/模块成员/枚举变体/关键字;**保守策略**——类型推不出 → 空列表,语法不可修复 → null,注释与字符串内不补全;打字中间态用占位修复,含第三式"吞光标后同行残余 + 括号补齐");`textDocument/definition`(模块项/局部绑定/跨文件 use;std 与内置无源文件 → null);`textDocument/documentSymbol`(fn/struct/enum/trait/const + impl 层级;use/test 不列)。**协议可靠性**:消息按 **Content-Length 字节分帧**(中文/emoji 等非 ASCII 消息体不会截断会话);坏 JSON 体/空体帧不杀会话(后续消息照常处理);块注释内不补全(嵌套深度按 lexer 语义)。同步、零依赖、单文件协议实现;对泛型/多文件保守(宁可少补,不可错补)。**v0.80 多文件补全第一切片**:本地 `use ./other.ming as m;` 后 `m.` 补全目标文件顶层 pub 项(fn/struct/enum/const;trait 语法面不可 pub → 跨模块不可见,与 checker 口径一致);**`use ` 行上下文补全**(此前回落通用列表 = 错补,现仅给 `std.<mod>` 全名 + 本地同目录 `.ming` 模块名——裸 `std`/裸模块名不错补(`use std;` = M3022、单段按本地文件解析),目录不可枚举 → 仅 std 面,自文件排除(M3025),候选按名排序保证跨平台确定性;目标文件缺失/解析失败 → 空列表不崩);std as 别名成员补全(v0.58 既有面,补测锁定)。**v1.08.0 Agent 协议面(ADR-020)**:自定义方法命名空间 `ming/agent/*`——`queryTypeContext`(位置的类型/效果上下文)/`getContractSummary`(契约摘要 + 证明状态,义务 id `vc:<fn>:<n>`)/`submitCandidate`(候选文件路径 → 结构化检查结果 + 反例;只读走既有 check 管线,不执行候选代码,与 `ming check` 同权)/`requestProofObligation`(原始义务工件 + SMT-LIB 同源导出);schema 见 docs/agent-protocol.md,参考客户端 = 独立仓库 `C:\code\agent-client\`(纯 Python 标准库,spawn 本服务器端到端消费);一切失败 JSON-RPC error 或 `{ok:false, reason}` 具名,绝不静默 |
| `ming repl`(v0.67 口径登记) | 交互式会话:表达式回显(= repr)、失败输入自动回滚、括号平衡自动续行、:clear/:quit。**顶层声明**(fn/struct/enum/trait/impl/use/const)**跨输入持久**;**let 绑定仅当前输入生效**(成功后回显提示,后续输入引用报 M3001);横幅版本取自 package.json(与 `ming version` 一致,#64) |
| `node bin/ming-mcp.js`(C4,plan §26.2;2026-12-18;P2-3d-1 加固旗标 2026-12-28) | **MCP 服务器(给 agent 用)**:stdio JSON-RPC 2.0;7 工具 ming_check/ming_run/ming_test/ming_api/ming_explain/ming_effects/ming_doctor;文本返回/错误码/环境清理/超时/输出上限见 `docs/mcp.md`;**P2-3d-1 启动旗标**(缺省行为不变):`--timeout <ms>` 正整数全局子进程超时上限(与工具默认/单次 `timeoutMs` 取较小值;超时返回结构化工具错误、服务器存活;非法/缺值 exit 2)、`--root <dir>` 工具 `path`/`file` 参数路径围栏(相对 root、绝对须在 root 内、词法+原生 realpath 最近存在祖先规范化,拒 `..`/绝对越界/符号链接 junction 逃逸 → JSON-RPC `-32602`;子进程 `cwd=root`;**显式非 OS 沙箱**:不降权/不隔离环境网络、校验↔spawn TOCTOU、执行代码仍具宿主权限与 `fs`/`net`/`proc`/`unsafe`/`asm`/`extern` 能力、不约束 `use`/运行期 IO/`args`)、`--no-exec` 拒绝 `ming_run`/`ming_test`(schema 校验后 `-32602` 不 spawn,`tools/list` 仍列 7 工具;静态 check/api/explain/effects/doctor 仍允许);同步模型不变,`notifications/cancelled` 仍忽略(d2 未实现);测试 `node tests/mcp_test.mjs`(103 项) |

- **调用点可见性 hover(§24 Wave 2 B1)**:`ming lsp` 的 hover 在既有声明 hover 之前尝试 `explainAt`(与 `ming explain` 同一定位规则:AST 最内层 `Call`、endCol 排他端、词法遮蔽同口径;LSP 0 基坐标转 1 基);仅当命中 std 函数调用时返回 fenced signature + `effects:` + `panics:` + `cost:`——**std 调用位置优先于外层 `FnDecl` 声明 hover**(调用点信息更具体);其余位置仍走既有本地声明 hover 路径(逐字不变),解析失败静默回退 null。
- **extern fn FFI 的 str 返回按 C `strlen` 语义读取(v0.43 字符串桥;`ming_str_from_c`)**:C 侧按 **NUL 结尾**读返回串——返回数据含**内嵌 NUL** 会**静默变短**(如 C 侧返回 "ab\0cd" 共 6 字节 → `byte_len()` = 2;NUL 之后的数据不可达)。**FFI 面扩大前必须先裁决 NUL 策略**(Vec[u8] 实参等二进制载荷进 FFI 时,同问题会从"返回值"扩散到"参数")。
- **资源门禁口径(v0.60,#51–#53)**:`--max-alloc` 计费 = **值创建**(Vec/Map 元素 + str 字符,计费点见修订记录 v0.32 条目)+ **外部输入边界**(fs/stdin/proc/net 的结果按返回内容长度计费);派生值(deepCopy/json.parse/re.*/wasm 参数搬运)**不重复计费**。`--max-ms` 对阻塞内建 **sleep/join/exec/http 钳制**(超限 **M4012**)。**进程内不可抢占边界(具名,诚实登记)**:`read_line`/`read_to_end` 的 stdin 阻塞与 RegExp 回溯不受 `--max-ms` 中断。资源门禁旗标对 `ming test` 同样生效(v0.60 #54,默认值与 run 相同)。**分配可观测(ADR-034)**：`--mem-report` / `MING_ALLOC_TRACE=1` 只读观测既有配额计数,报告单位 = 配额单位(非字节、非 RSS),与所选引擎自身 `--max-alloc` 同源同失败位置,不承诺跨引擎数值相等(已知 `strcat` 码点/UTF-16 分歧原样反映且不被报告改变;模块 `const` 池 #77 已由 v1.27.2 §160 对齐,三腿同值)。
- **CLI 资源门禁缺省值(承诺面,2026-11-22 稳定性契约 P5 增补裁决登记)**:`--max-steps` 无上限(Infinity)、`--max-alloc` **268435456 配额单位(非字节)**、`--max-ms` **600000ms**——run/test/通用三处为同一缺省三元组(锚定 bin/ming.js CLI 缺省值定义处);调整缺省值 = 行为变更,须走稳定性契约 §4 弃用流程。`--max-ms` 对 serve 程序照常生效——**长驻服务必须显式调大**(如 `--max-ms 86400000`;§18 std.net 节 N-62.1 惯用法)。
- **退出码**:0 成功;1 有诊断;101 panic;2 工具链 bug 或 strict-wasm 可见回落(`--strict-wasm` 下 wasm 层 fallback;普通模式静默回落仍是 0)。`main -> i64` 自定义退出码。
- **O1 字节码优化开关(v0.94)**:`ming run/test/build/tools` 默认启用字节码优化管线(**首批 = 常量折叠 / 分支裁剪 / 跳转线程 / DCE**);`--no-opt`(CLI)或 `MING_NO_OPT=1`(env)关闭,逐字节回到未优化字节码。三腿语义一致与 panic 位置逐字由 §104 锁定。**开关进缓存键**:`ming build` 的构建键与 `ming tools` 的工具 AOT 缓存键都含优化开关——优化开/关产物各自寻址,不互相假命中(`ming build --no-opt` 的 dist 与默认 dist 内容不同即键不同)。**字符串 `+` 不折叠**:运行时字符串 `+`(OP.BIN/`binopValues`)计入 `--max-alloc`(M4011;OP.CONCAT 插值不计费),折叠会抹掉计费并破坏资源门禁三腿一致(整数/f64/比较折叠保留)。**配额类观测量随指令数变化**:折叠减少执行指令,`--max-steps` 等配额边界会随之移动(语义不变,口径登记于 docs/opt-baseline.md)。**`ming build --no-opt` 仅对 AOT 字节码生效**:源码回退模式(unsafe/eval/asm/sync 等)的 launcher 运行时按自身 env 编译,不带构建期开关。
- **wasm 覆盖面(v0.59 收口 + v0.63 slice 2 + v0.65 slice 3 终章;已声明覆盖 / 剩余回落具名)**:已声明覆盖 = i64/u64/f64/str/Vec/Map 的 eligible 函数(数值比较/算术、for-in/while/if、**f64 局部/混合槽序、Map 形参、str 返回、值型 if、块尾 unit if**、调用、**v0.63 起数值 VecLit、Vec 下标读/mut 元素写、Option 数值 Vec `get(i).unwrap()`、f64 复合赋值;v0.65 起 expect(字面量 msg)、Map/Err(Result 标量载荷) unwrap·expect、Vec[str] 下标读、下标复合赋值 `v[i] op= x`(标量 `&= |= ^=` 顺带)**已真实经 wasm;不含 `match`)。**剩余回落**(守护具名清零后余项,不影响语义;`--strict-wasm` 可见且原因具名):unwrap_or/is_some/is_none(shape-eligible 具名回落)、expect 非字面量 msg(变量/插值)、Result 非标量载荷(容器/结构体/bool)、Vec[str] 元素写(登记不做)、Map 下标复合赋值(通用"赋值目标"守护)、`?` 运算符(不可达,注释登记)、Vec[str].get(i) 的 unwrap/expect 消费链(具名"Vec[str].get 侧待解锁")、Result 查询方法 is_ok/is_err/unwrap_err(未入消费链分发,通用"条件 Call/条件操作数"守护)、非局部接收者形态(Option 消费链守护具名"非局部接收者")。**#59 已兑现(v0.65)**:wasm→wasm 直调调用点帧透传(frame_push/frame_pop),panic 穿透时宿主帧并入 stderr——main→f→g 三引擎逐字(`at g` 帧回归);代价:直调 +18%(信息性)。排查用 `MING_WASM_DEBUG=1` 看 `[wasm] fn <名> OK`/`REJECT`;改槽位/locals/签名先跑 tests §63 P1 组与 §67/§69 组。
- **诊断协议**(所有命令 `--json`):

```json
{
  "code": "M3002",
  "name": "mismatched-types",
  "severity": "error",
  "message": "let 标注类型是 i64,但初始化表达式是 str",
  "file": "t.ming", "line": 1, "col": 15,
  "hint": "检查两处的类型标注;Ming 没有任何隐式转换。"
}
```

- 错误码稳定且可查:`docs/diagnostics.md`。M1xxx 词法、M2xxx 语法、M3xxx 类型、M4xxx 运行时、W3xxx 警告。
- **结构化修复处方**(`ming check --json` 诊断可选 `fix: {start, end, replacement}`;每条 fix 经"应用→复检→错误消失"测试锁定):v0.44 首批三类——缺 token(M2002,插入)、效应未声明(M3029,函数体 "{" 前补 `with ...`)、名字拼错(M3001,最接近可见名替换);**v0.76 起类型不匹配(M3002)族新增 fix 处方**(沿 M3049 remedy 先例措辞纪律)——79 码中发射 fix 的族数从 3 → 4(新增 M3002;M2002 另增 eof 收尾发射点)。M2002 eof 收尾的机械处方存在固有语义漂移:块未闭合于顶层 fn 之前时,应用后把后续 fn 吸入前块作本地函数(复检零错误——v44"无新错误"纪律口径,漂移已在此锁定为可接受)。**v0.80 扩面第二波(快照数据驱动 docs/ai-loop-snapshot.md)**:发射族 4 → 9——M3015 方法名 nearest 改写(与消息"最接近的方法是 X"后缀**单一来源** `methodNearFix`,候选取接收者真实方法表,内置构造器结构性排除)/M3006 Json 点字段 → `x.get("f")`(**应用后表达式类型变为 `Option[Json]`**——读投影语义,下游使用点可能浮现新 M3002,精确类型错误非毒化级联)/M3004 声明处补 `mut `(仅同函数内可唯一定位的简单 `let` 声明——形参/lambda 捕获/循环与 while-let/match/for 绑定不发)/M3008 str 拼接非 str 标量包 `str(...)`(仅 Ident/整型/bool/纯十进制浮点字面量,整值浮点补 `.0` 保值等价;任一侧含 Untrusted 拒发——洗白禁令)/M3012 插值包 `debug(...)`(仅 Ident,rootName/fn/Ptr/never/var/Untrusted 排除)。每族带 **f-probe**(程序化应用处方 → 复检 0 error,"应用后必消除"的机器证明)+ 守卫负例宁缺毋滥。
- `ming fmt` 是唯一风格:4 空格、`;` 显式、注释保留。**不要手调格式,也不要为格式争论。** fmt 保留 `requires`/`ensures`/struct `invariant`(v0.56 起;此前会丢弃——修订记录已登记);契约 `else` 插值消息已由 `msgRaw` 原样保留(v0.56.0 修,#39;运行时消息语义不变)。 **A7 起 fmt 写前做往返校验(无条件重解析 + 注释流 + 规范化 AST 语义等价比对,不一致或丢注释则拒绝写入,exit 1;含块注释——含字符串插值内部块注释——的文件同样拒绝而非静默删除注释;fmt 合法归一化如尾逗号/asm 模板拆行/重复契约子句去重/raw 前缀规范化放行)。**

### mingkit 文件工具箱(v0.27.1,用 Ming 自写)

`tools/mingkit.ming` —— 仓库中第一个用 Ming 自写的工具,为 AI 协作中的文件读写而设:跨 shell 的转义损耗是文件补丁的最大摩擦源,mingkit 只保留一层转义(`\n` `\t` `\\`),并拒绝歧义写入(replace 0 处/多处命中即报错退出 1,不落盘);read 行区间 start<1 具名拒绝(`start 必须从 1 开始`,与 delete-lines 既有口径一致,v1.04.2 起),行区间须同时给 start 与 end(三参形态具名拒绝——此前 start 被静默忽略,v1.04.2 收口)。

```bash
node bin/ming.js run tools/mingkit.ming -- read  <file> [start] [end]
node bin/ming.js run tools/mingkit.ming -- write <file>          # stdin 全量覆盖
node bin/ming.js run tools/mingkit.ming -- replace <file> <old> <new>   # 恰好 1 处,否则报错
node bin/ming.js run tools/mingkit.ming -- insert-after <file> <pat> <text>
node bin/ming.js run tools/mingkit.ming -- count <file>
```

语义由回归套件锁定(双引擎一致);这也是自举的第一块碎片。

---

## 20. 给 AI 的使用建议

如果你(语言模型)被要求生成 Ming 代码:

1. **先写,后验**:`ming check x.ming --json` 是你的反馈回路。每条诊断都有 `code + line:col + hint`,按提示修,不要凭感觉重写。
2. **熟悉高频错误码**:M3002(类型不匹配——检查标注)、M3013(整数宽度——统一 i64 或显式 as)、M3007(match 不穷尽)、M3016(同层遮蔽禁止——换名)。
3. **用 `?` 与 match 处理失败**,不要 unwrap 除非确证不可能失败。
4. **记住值语义**:函数修改参数不会影响调用方;需要"修改"就返回新值。写 `fn normalize(mut v: Vec[T]) -> Vec[T]` 然后返回。
5. **集合字面量**:空 Vec 写 `let v: Vec[T] = [];`,空 Map 写 `let m: Map[K,V] = [:];`——类型必须可推断。
6. **不要使用保留字**(trait impl const static async await null …),它们在 v0.2+ 才有含义。
7. **格式交给 fmt**:生成后跑 `ming fmt --write`,不要手工对齐。
8. **测试即文档**:为每个纯函数写 `test` 块,`ming test` 直接可跑。
9. **插值只支持原始类型**,结构体用 `debug(x)` 或给它实现 ToStr。
10. **副作用要声明**:带 print/时间/输入的函数写 `with io` / `with time`;纯函数不加 with——签名即证明。
11. **用户类型的方法**必须走 trait impl:`trait T { fn m(self, ...) -> R; }` 然后 `impl T for X { fn m(self, ...) -> R { ... } }`;需要相等/字符串化时优先实现内置的 Eq / ToStr。
12. **泛型需要操作时加 bound**:`[T: Eq]`;没有 bound 的类型参数上不能调用方法。
10. **不要模拟其他语言的惯用法**:没有 truthiness、没有 `++`、没有三元 `?:`(用 `if/else` 表达式)、没有异常(用 Result)、没有类继承(用枚举 + match)。

---

## 21. 从其他语言迁移:常见错误对照

| 你可能习惯 | Ming 的方式 | 错误码 |
|------------|-------------|--------|
| `if x:`(truthiness) | `if x != 0 { }` / `if !v.is_empty() { }` | M3014 |
| `null` / `nil` | `Option[T]` + `None` | M1006(保留字) |
| 隐式数字提升 | 显式 `as` / `to_xx()` | M3013 |
| `a < b < c` | `a < b && b < c` | M2005 |
| 异常 try/catch | `Result[T,E]` + `?` + match | — |
| `x++` | `x += 1` | M2002 |
| 默认可变 | `let mut` / `mut 参数` | M3004 |
| 变量遮蔽 `let x = ...` 两次 | 换名字 | M3016 |
| `s[0]` 取字符 | `s.get(0)` / `s.chars()` | M3020 |
| 三元 `a ? b : c` | `if a { b } else { c }` | — |
| 继承与接口 | 枚举 + match 穷尽 / 泛型 | — |
| 按引用传集合 | 值拷贝传参;要变更就返回新值 | — |

---

## 22. 语义规范要点

- **求值顺序**:从左到右,有定义。
- **Map 迭代顺序**:插入顺序,有定义。
- **整数**:全程 checked;`as` 位截断(float→int 截断后饱和);`to_xx()` 检查范围返回 Option。
- **浮点**:IEEE-754;`/0.0` 得 inf/nan(不 panic);f32 运算按 f64 精度存储(v0.1 简化)。
- **相等**:深结构;Map 相等与插入序无关;函数值不可比较。
- **值语义**:赋值/传参/返回/捕获/集合元素存入均为深拷贝。
- **panic**:退出码 101,输出 Ming 层调用栈。
- **深度守卫(编译管线五域)**:递归下降全挂深度守卫——parser 表达式(>120 层,v0.73)/lexer 插值/checker 递归/parseType/parsePattern(v0.75)——阈值按 v0.73/v0.75 实测二分校准;**调用实参(call-arg)嵌套同受守卫(v0.76 起——v0.75 RED FLAG 登记的第五崩面收口;此前域外裸崩崩点实测 call/index 253、postfix 字面量链 243;parsePostfix 三重入点(实参/下标/链)计入 exprDepth,阈值 120 复用,合法边界 118 层存活/119 触发)**;超限报 **M4005/M2001 族**稳定诊断(消息含阈值与拆分提示)而非裸栈崩溃;跨机口径:阈值按本机实测校准,不承诺其他环境守卫先于裸崩。**同一声明内根因之后的检查放弃(诊断缺口)**——修复深嵌套后复检可见其余诊断(v0.75 审查 MINOR-3 登记;语句级网无此缺口)(与运行期 eval 64 层嵌套守卫 §18 相互独立)。
- **效果**:副作用显式声明并编译期传播(§14);纯函数 = 无 with 声明。
- **方法**:必须经 trait impl 定义;bound 泛型在调用处校验(§13)。
- 完整设计动机见 [docs/design.md](docs/design.md)。

## 23. 路线图

逐版进度的**诚实口径**见 [docs/capabilities.md](docs/capabilities.md)(✅/🟡/❌ 矩阵,每版更新)。下表是 **v0.28–v0.43 历史节选**;v0.44 起的逐版内容见本文件 **§24 修订记录**,当前版本与下一版方向见 [README 路线图](README.md#路线图) 与 [docs/plan.md §4.3](docs/plan.md)。

| 版本 | 内容 |
|------|------|
| v0.28(已完成) | std.log 级别日志、std.fmt.align 宽度对齐 |
| v0.29(已完成) | std.math 补全(11 函数,wasm 桥接)+ 路径验证制度化 |
| v0.30(已完成) | 错误链(cause):wire v2、join_detailed、scoped 码透传、panic 调用栈修复、诊断协议 cause 字段 |
| v0.31(已完成) | 二进制 I/O 雏形(Vec[u8] + 8MB 上限)、任务超时/取消(join_detailed 超时参数、cancel、M4010) |
| v0.32(已完成) | 发布期门禁(max-alloc/max-ms/M4011/M4012)+ **wasm 层复活**(11 层静默回落根因修复;for-in 加载已知问题回落待修) |
| v0.33(已完成) | for-in 步长根因(×3→×8,4 处)+ for-in 回归 wasm 直跑 + **模糊测试基线**(三后端差分)+ 树引擎 `as` 崩溃修复 |
| v0.34(已完成) | **北星立项**(design.md §6 安全工具之北)+ std.crypto 哈希五件套(新能力 crypto) |
| v0.35(已完成) | std.bin 显式字节序 12 函数(支柱 1 落地)+ crypto HMAC 五件套 + 模糊器 as 扩展 |
| v0.36(已完成) | 字节流正则三函数(latin1 无损,支柱 4 落地)+ AES-256-CBC(支柱 6)+ 位域/packing 设计判断(不做) |
| v0.37(已完成) | AES-256-GCM 带认证(篡改检出)+ 模糊器 str/for-in 扩展 + ming build 预研(dist 目录决策,v0.38 实现) |
| v0.38(已完成) | `ming build` dist 可移植产物(launcher/args/panic 全路径)+ **原生后端(C)预研**(资格分析复用路线)+ 模糊器 if/else |
| v0.39(已完成) | **C 后端 C1**(ming cc:eligible 数值函数 → C + GCC -O2,资格分析复用;顺带修复 wasm 四项休眠 bug 使端到端真正复活)+ 模糊器加深(f64/match/loop/Option/方法面 + C 第 4 腿)+ `with ffi` 设计定稿(design.md §6.9,不实现) |
| v0.40(已完成) | **C2:str/Vec[i64] 入 C**(cat/eq/char_len/pad/slice/replace,下标 OOB,push/for-in/mut 传参值语义,match 含 guard)+ engdiff 自举工具 + 模糊器 cc 族拓宽 |
| v0.41(已完成) | **C3:Map[str,i64]/Option[i64]/str trim 族/f64 打印入 C**(floatStr 对齐 + JS 最短往返;cc 差分腿覆盖 v0.41 声明形态,四种子 100%;`str` for-in 于 v0.53 补齐) |
| v0.42(已完成) | **C4:with ffi 兑现**(extern "库" fn 声明,隐含 ffi 效果,调用方须 with ffi;JS 引擎 M4001 拒绝,C 后端 dlopen/dlsym 真调用,M4013 失败路径;ming cc --static) |
| v0.43(已完成) | **ffi 字符串桥 + Result[i64,str] 进 C 面 + with unsafe 设计定稿**(资格基线修正:opt/res 形参入形状面;prelude 构造器不再误降级不动点) |
| v0.54(已完成) | **`with unsafe` 最小实现(C5)**:Ptr[mut u8]/Ptr[u8]、load/store/offset/is_null、std.mem.alloc/free、M3029/M3046/M4016、C 原生执行;Ptr 别名面与 offset 链式黄金 |
| v0.55(已完成) | **跨函数契约摘要(QF_LIA 第三片)**:纯函数 + 直线体 + 无环调用图的摘要引擎(Tarjan SCC);调用点线性前置证明(M3041 扩展)、调用后置条件假设、M3042 假设集扩展;`--proof-report` 契约摘要(文本 + additive `proofs.summaries`);无新诊断码 |
| v0.56(已完成) | **引擎一致性与缺陷清零(质量版,无新语言面)**:tree 作用域模型统一(#23/#28;tree bench +5–32%)、VM 捕获闭包 + HOF(#24)、契约尾部裸标识(#33)、fmt 契约保真(#36)、wasm 四个语义修复(W1/W2/F1/F2)、fuzz 真实 wasm 腿(#25)、buildKey 编译器源指纹(#26,含 bin)、工具链 #22/#29/#30/#31/#32/#34;独立审查修复:契约作用域/u64 语义/fmt 契约破坏三修、#31 按模块身份去重、M3047 本地函数显式拒绝;复审 C1/C2(契约内嵌作用域基线/闭包 return);764 项全绿(§60 70 项);收口登记 #37–#47(#37/#38/#39 已修) |
| v0.57(已完成) | **循环/守卫敏感边界证明(QF_LIA 第四片)+ tools AOT 缓存 + 覆盖率/bench 观测**:范围 for 内 `buf[i]` 义务两向证明(循环符号 `i$<n>` + 区间假设入集;脏循环/嵌套/while 保守放弃;break-continue 不破坏不变式;义务 additive `scope: body\|loop`;M3045/W3105 不变,proven 不消除 M4003)、ming tools 工具字节码 AOT 缓存(12 工具全缓存零回退;热缓存净 ~25–30ms,目标 <20ms 未完全达标如实注明;MING_TOOLS_DEBUG 观测)、tests/coverage.mjs 零依赖覆盖率基线(93.0% 行 / 86.1% 函数)+ bench 基线(Δ基线对比 + 回退 >20% WARN);§61 27 项、791 项全绿;prover.js 求解器与 codegen 零改动 |
| v0.58(已完成) | **AI 协作体验与文本工程(开发者体验版)**:LSP 补全/跳转定义/文档符号(保守策略 + 字节分帧 + 坏 JSON 存活)、`std.str.join` 单次 O(n) 拼接(Builder 方案最小替代;与 Vec.join 的 API 不对称与 #49 记账差异如实登记)+ `use std.str` 四形态名字解析(内建/模块/别名/遮蔽,三引擎逐字)+ 遮蔽守卫、`ming doc --json` 稳定 schema + `--index` 多文件聚合(默认文本逐字不变)、Release 打包 workflow(官方 action + 零 npm)+ docs/release.md;审查修复:坏 JSON 存活/块注释补全/第三式中间态/遮蔽守卫;§62 34 项、825 项全绿 |
| v0.59(已完成) | **默认引擎全面性(无新语言面)**:wasm 覆盖收口 #40/#41/#42/#43/#45/#46 + 6 潜伏 bug(A strConsts/B VECMAP VOID/C alloc 索引/D map_get 顺序/E 移位 64/F 守护口径)+ 宿主补丁(Map i64/Vec[f64]);本地函数恢复 #44(M3047 移除;块级条目/递归/契约/AOT;三条限制);记账统一 #48/#49(str_cat 计费、std.str.join 对称化;BMP 口径与 --max-alloc 内存风险登记);invariant bench 项(VM 0.19–0.28µs/次、tree 0.20–0.28µs/次);strict 120 语料 fallback=0;§63 56 项、881 项全绿 |
| v0.60(已完成) | **资源门禁一致性(质量/安全版,无新语言面)**:#51 wasm 参数搬运计费分歧(`mingAllocRaw` 计费开关 + `wasmParamTop` 调用前保存/finally 复位,线性内存随调用复用)、#52 外部输入边界计费(read_file/read_bytes/read_line/read_to_end/list_dir/proc.exec/http body;计费 = 值创建 + 外部输入边界,派生值不重复计费)、#53 `--max-ms` 阻塞内建钳制(remainingMs + sleep/join/exec/http/sync 等待钳制 → M4012;read_line/RegExp 不可抢占边界具名;checkTimeQuota 边界 `>=`)、#47 tree 契约求值重入(execBlock 仅函数体块尾检查 ensures;bodyBlock 上下文)、#54 `ming test` 旗标传播(tree/no-wasm/max-* 与 run 同默认值;--strict-wasm 仅互斥仲裁并提示忽略)+ `ming init` CLI 回归;§64 24 项、905 项全绿;无新诊断码(复用 M4011/M4012) |
| v0.61(已完成) | **污点最小片(窄源 v1,安全能力版)**:`Untrusted[str]` 类型标注(编译期标签/运行时擦除,载体仅 str);来源窄源 = `env.get -> Option[Untrusted[str]]`、`read_line -> Untrusted[str]`、extern 返回强制(裸 `-> str` 声明处 M3049);sink 门禁免费(M3049 统一机制 21 槽位 + struct 字段前置);白名单 5 方法(parse_i64/parse_f64/char_len/byte_len/is_empty),其余 M3050;`debug`/插值/`as` 洗白禁面 M3050;`std.unstr` 净化族(mark/sanitize_path/sanitize_cli_path——后者 2026-11-14 裁决:校验不改写,授权位 = 路径实参位 + CLI 匹配/比较串);wasm 资格按载体解包(compiler tryWasm),C 后端载体穿透(mingTyNum/annoTarget);12 个自举工具迁移(sanitize_cli_path 12 处,良性 env 行为逐字不变);wasm 资格按载体判定;§65 40 条 check;新码 **M3049/M3050** 三处登记 |
| v0.62(已完成) | **服务端 v1(条件交付兑现,ADR-001 16/16 裁决)**:`std.net.serve(port, handler) -> Result[i64, str]`(net 效果;固定 127.0.0.1 回环;accept 线程 node:http + 每请求隔离子 worker 复用 syncWorkerCode 管线;并发 16/FIFO 队列 256/体 8MB/超时 30s terminate 硬杀;请求/响应 Json 载荷;错误体统一 `Json{code,message}`:413 body_too_large/503 queue_full/500 handler_panic·worker_start_failed·response_too_large·internal_error/504 timeout/400 bad_request;handler 效果白名单 8、sync/unsafe/ffi 编译期拒绝、跨模块 handler M3002;print 捕获丢弃;`--max-ms` 照常生效——长驻服务须显式调大;`ming build` net 程序一律源码模式;`ming cc` 发射期拒绝;wasm 永不 eligible);checker serve 特例零新码(M3029/M3002/M3005 = spawn 先例);三段式拒绝锁定(§66 tree/VM 真实执行一致 + wasm 资格 + cc);**顺带修复 wire 顶层 Json 多包外壳潜伏 bug**(spawn 顶层 Json 载荷曾 `j.v.has is not a function`);§66 22 项 check;零新增 M 码 |
| v0.63(已完成) | **wasm 剩余守护收口 slice 2(无新语言面)**:Vec 下标读/mut 元素写(宿主 panic_m4003·panic_m4003w,消息与 tree/VM 逐字)、Option 数值 Vec get(i).unwrap() None 分支(panic_m4006)、VecLit 数值元素(线性内存构造型,与 v0.23 表示统一;计费 = 元素数,与 interp 对齐)、f64 复合赋值(除零 IEEE ±Inf/NaN)、空 Vec 类型标注构造补位;值语义配套 ming_copy_vec 深拷贝(审查 M1:搬运不计费);审查 B1 嵌套下标读 iscratch 冲突修复(base ptr 改专属槽);strict 新语料抽查(G1 自造)19 存活 1 具名回落;§67 测试、零新增 M 码;已知残留:wasm→wasm 直调 panic 栈缺内层帧 |
| v0.64(已完成) | **信任边界与诚实失败收口(质量/安全版,plan §4.5.1;零新增 M 码)**:#56 AOT artifact 结构校验(validateArtifact:函数/索引/池/跳转面全验,四损坏形态统一稳定诊断"不是 Ming 字节码产物",raw TypeError 消除;工具 AOT 缓存自愈兼容);S9 嵌套 serve 编译期拒绝(两遍式——serveCallNodes 以 checker 真实解析为单一事实来源,handler 体身份扫描;遮蔽误伤审查修复);S12 sanitize_cli_path 闸门扩展(+DEL/C1/双向控制符,代理对不误拒);#57 安全回归批 §68 21 项(M4013 专项首破/NUL 黄金/四损坏形态/S11 兜底/S13 慢连接);#58 mut 写 panic 位置三引擎逐字(compiler SETINDEX span 对齐;cc 侧残留登记);M5001 补登记(diag.js 单一事实来源缺口);M3012 hint 现行口径;REPL 横幅对齐;S10/S11/S15 文档;§68 21 项、1016 项全绿 |
| v0.65(已完成) | **wasm 守护收口 slice 3(终章,无新语言面)**:expect(字面量 msg 经 strConsts 索引穿越;变量/插值 msg 仍具名守护)、Map unwrap(map_has 导入先判定,缺键 → panic_m4006)、Err unwrap/expect(objTable 句柄表示 + res_new/res_unwrap 导入族;Err(str/数值标量) 载荷 display 逐字;容器/结构体/bool 载荷仍具名守护)、Vec[str] 下标读(vecstr_get 宿主界检查,越界 M4003 带后缀)、下标复合赋值 `v[i] op=`(interp assignTo 双重求值口径;f64 限四则;标量 &=/\|=/^= 顺带解锁);#59 嵌套直调栈帧兑现(frame_push/pop Route E 调用点帧透传,`at g` 帧回归三引擎逐字,直调 +18% 信息性);strict 自造语料 18 程序(c01–c18)残留 0;守护具名清零后余项(unwrap_or/is_some/is_none/非字面量 msg/非标量载荷/Vec[str] 元素写)全部 strict 具名;新导入 11 条(69→80 尾部追加零错位);§69 测试、零新增 M 码 |
| v0.66(已完成) | **观测与反馈(纯校准版,plan §4.5.3;src 零语义改动)**:覆盖率基线 v0.65 全表(94.6% 行/89.2% 函数;vm.js 74.2% 跨过 70% 信息线)、bench 基线刷新(双项 cc/vm 比值跌破 WARN 阈值——复测注记落盘,机器状态假说交维护者裁决)、AI 修正回路快照(GO:误导 7 种/fix 错误 4 处实测,三最小切口)、真实 serve 服务观察(12.8 分钟,serve v1.1 no-go 推迟)、Untrusted[Json] 载荷 ADR-004 落盘(14 项评审清单,实现条件承诺)、usage audit 限制如实登记(rollout 轮转不可得);moltbook 进度评论 b28bbcac;§4.5.3 全任务兑现 | **v0.66 观测与反馈**(usage audit/moltbook/serve 真实服务观察/基线刷新;serve v1.1 与 Untrusted[Json] 走 go/no-go)→ v0.67+ 候选(诊断协议校准/AI onboarding 打磨——走查裁决);serve 放开项(自定义 host/优雅停机/`Untrusted[Json]` 载荷/海量并发)各自另 ADR;mask 永久否决(ADR-003);eval/国密/RSA/形式化验证留待更远(见 plan §4.5) |
| v0.67(已完成) | **诊断协议校准(三切口,AI 修正回路"自信但错误"收口;零新增 M 码)**:毒化收敛双路径(let 初始化器/match 臂绑定值含未解析名 → never 收敛,诊断计数守卫不吞诊断)、M3012 语境化(未解析名/毒化读取 → 中性 hint)、M3015 nearest 四发射点、nearest 排除内置构造器(Ok/Err/Some/None 不作建议);顺带 #60/#64(REPL let 回显+横幅读 package.json);**顺带修复基线双崩溃**(let x;);快照复测误导 7→1/fix 错误 4→0/级联 3.8→1.4 三判据全达标;§70 14 项、1049 项全绿 |
| v0.68(已完成) | **Untrusted[Json] 载体解锁(serve 载荷污点标注,ADR-004 14/14 go;安全能力版,零新增 M 码)**:serve 签名翻转 `handler: fn(Untrusted[Json]) -> Json`(升 minor,破坏窗口一次用完;载荷 `{method,path,headers,body}` 整树标污——签名即全部含义,S10 人工警告 → M3049 编译错误;响应方向不标,回显透传 M3049 免费拦截);投影表(get/at → `Option[Untrusted[Json]]`、as_str → `Option[Untrusted[str]]` 载体收窄接 v1 str 全套面、as_num/as_bool/is_*/eq 净值、as_arr/as_obj 容器载荷保污;表外 M3050);`json.stringify(Untrusted[Json])` → M3049(Json→str 唯一整体出口类型层闭合;`stringify_untrusted` 候选不预支);`std.unstr.mark_json` 标脏入口非净化器;净化器族不扩(`sanitize_json` 不设);M3049/M3050 hint 载体感知;wasm/C 零改动(解包沿 v0.61 tryWasm 先例);fs/net/proc 内容源 str 污点 v1.2 不扩(`json.parse` 两域接缝,GUIDE 双处登记);迁移面 examples/tools 0 + tests §66+§68 约 31 处 + GUIDE 示例 1 处;§71 测试(全量数字见 plan 收口回填) |

## 24. 修订记录

每次修改语言或工具链,在此登记;GUIDE 始终与实现同步。

### v1.27.4(2026-12-29):P4 性能/内存/体积 + Phase A(A1a/A1b/A2/A3a/A3b) + Phase B M1 实验原型(§145/§161/§166;总 2938)

- **P4（性能/内存/体积）**：P4-4 Web 目标运行时按实际 wasm imports 裁剪（`web_test` 121 / `playground_test` 96 含体积守卫）；P4-0 `ming perf` 6→16 指标（§145 33 check）；P4-2 内存切片（lexer 操作符表/驻留 + 惰性源码行缓存 + checker 去空 Map，§161 7 check）；P4-3a wasm 正确性/资格修复（§166 +5）。**Phase A**：A3a LSP 解析/诊断/查询 memoization + 加固（依赖 bigint stat+sha256、嵌套缺失导入、LRU；`lsp_flow` 15→29）；A3b MCP 常驻静态工具 worker + 加固（逐旗标 allowlist、超时树杀/重启、崩溃回退、`--root`/`--no-exec`/12 项 env 剥离；`mcp_test` 103、`mcp_worker_test` 79；热态 `ming_check` ~2ms 档）；A1a C `Vec[str]` 完整形态（get/pop/Option[str]/for-in/下标赋值/函数签名/mut 深拷贝）；A1b C 字符串方法（split/chars/parse_i64/ASCII 大小写）+ `for-in <call expr>`，bench #4 词频 cc 腿解锁；A2 Web/AOT 体积守卫收尾（`planWebRuntimeImports`、valtype 0x63/0x64 拒绝、`web_test` 121→140、perf_trend 体积观察）。**Phase B M1（实验轨道）**：原生 `mingrt` 运行时 + Ming 子集工件编译器原型（`runtime/mingrt/`、独立 `ming-native-artifact/1`、ADR-039；默认关闭/opt-in、不并入主套件/CI；gcc/clang canonical + FTLC 0.5.0 可选实验双编译 parity；独立 `tests/native_runtime_test.mjs` 260/0（含 FTLC）/206+1 skip（无 FTLC））。
- **发布同步**：`package.json` / `bin/ming.js` VERSION / 本文件头部 → 1.27.4；README 三语当前版本/更新摘要/版本历史/状态表；`CHANGELOG.md` v1.27.4；`AGENTS.md` §1/§10（160 行）；`docs/plan.md` 当前版本与 §33 发布记录；`docs/threat-model.md` 范围/§7；`docs/improvement-plan.md` 发布状态；`docs/coverage-baseline.md` + `tests/coverage.baseline.json` 刷新；`docs/support-matrix.md` 重生成；`docs/eval-reference-report.json`/`docs/eval-reference.md` 重生；`docs/mcp.md` 版本示例；`tests/perf.baseline.json` ming 元数据；`tests/eval-corpus/README.md` 工具链版本；历史版本行保持不变。
- **验证与诚实边界**：回归 **2938 项**/§1–§166（165 节，§163 保留）；`docs_check` 30/30；`known_defects` 18 项；`coverage_gate_test` 49/49；支持矩阵 26 形态×5 列=130 格；零新增诊断码、零第三方运行时依赖。Phase B M1 仅实验原型（子集外 fail-closed；无 GC/配额/沙箱；panic 仅首行；clang/Linux/macOS 未测；FTLC 仅可选实验编译器不 vendor/不下载/不进 CI；M2/M3 未开始）；ADR-037 M1、P2-3a2a lstat parity、npm 发布/Marketplace/托管 playground/真实 VS Code 宿主与外部 LLM/agent 评测待外部推进。

### v1.27.4（P4-A3a 加固，2026-12-29）: LSP 缓存失效加固——嵌套缺失导入 / 高精度 stat+内容哈希 / LRU 触碰 / 词法错误 hover（lsp_flow 15→29/0；总 2938 不变）

- **依赖新鲜度加固（`src/lsp.js`）**：诊断依赖记录改用 `statSync(p,{bigint:true})` 高分辨率指纹（`mtimeNs`+`size`+`ino`+`dev`）并对每个已存在依赖记录内容 sha256；缓存命中先比 stat、相同再复算内容哈希（捕捉同 mtime+size 原地改写），缺失/新建/删除/替换一律失效。成本：仅诊断缓存命中路径对现有依赖读文件算哈希（仍远低于全量 Checker 重查；hover/completion/definition/documentSymbol 模块缓存不哈希）。
- **嵌套（传递）缺失导入**：扫描入口缓冲源文及每个被 Checker 通过 `readFile` 读入的模块源码的非 `std` `use` 目标（按 Checker.load 同口径相对所在模块目录解析，段/段.ming），缺失目标也记依赖；嵌套模块创建/删除/传递改写均使入口诊断缓存失效（`deps` Map + 已扫描集合防重复/环）。注释/字符串内 `use` 误匹配只是多记无害依赖；`use` 与模块路径之间夹注释的缺失目标静态正则不记（已有模块仍经 `readFile` 记录）。
- **`parseModuleFile` 缓存**：改用高分辨率 stat 指纹校验（同 `mtimeMs`+`size` 但不同 `mtimeNs` 可失效）；LRU 命中 delete+set 触碰、替换先 delete 再 set（`docEntryFor` 同修，避免 Map 同键 set 保留旧位）；词法错误/语法错误的 null 结果按 stat 指纹缓存（原先词法错误每次重解析），缺失/不可读不缓存；上限 64 不变。残余：hover/completion/definition/documentSymbol 路径不哈希，同 `mtimeNs+size+ino+dev` 的强制原地改写不检测（诊断路径有哈希兜底）。
- **词法错误 hover**：条目已有 `parseError` 时跳过 `explainAt` 候选判断（不再按位置重解析），仍回退 null；改文/didChange 删除条目后恢复。
- **测试/验证**：`tests/lsp_flow.mjs` 15→**29/0**（嵌套缺失导入创建/删除/重建/传递改写、同 stat 内容哈希失效、同 `mtimeMs` 不同 `mtimeNs` 失效、词法错误 null 缓存/恢复、LRU 上界 32/64 逐出重建、词法错误 hover 多次/恢复、会话 exit 0；原 15 项保留）；`node --check`、二次运行稳定、相关 LSP 节、`docs_check` 30/30、`known_defects` 18 ✓、`coverage_gate_test` 49/49；协议/输出逐字节不变，无新诊断码/版本 bump/新 `src/*.js`/依赖，总 2938/§1..§166 不变。

### v1.27.4（P4-A2，2026-12-29）: Web/AOT 体积守卫收尾——tree-shake fallback/未知导入/valtype 0x63|0x64 直接测试 + perf_trend 观察（web_test 121→140；总 2938 不变）

- **`src/webtarget.js`（行为保持；无新诊断码/无版本 bump/零依赖）**：渲染期导入规划抽为导出纯函数 `planWebRuntimeImports(wasmBytes, { fullRuntime })`（`fullRuntime:true` 或扫描 fallback → `usedNames:null` 完整运行时；已用但无实现导入 → `WebTargetError(MING_WEB_E_IMPORT)`，绝不把已用导入变 stub），`renderWebTarget` 改调该函数，`app.wasm`/`program.json` 与产物字节不变；scanner valtype `0x63/0x64`（引用类型）在 locals/typed select/blocktype/global 导入位置显式拒绝并保守 `fallback:true`（此前按单字节跳过会与后续 heaptype 错位），指令流 `0x63/0x64`（f64.lt/gt 数值 opcode）保持接受；渲染期注入措辞/注释统一为实际 `split(marker)` 后字符串拼接（`parts[0] + 装配片段 + parts[1]`，直接拼接，不复用 `String.replace` 字符串替换而避开其 `$` 模式特殊语义）。
- **测试**：`tests/web_test.mjs` 121→**140/0**（+19）：`planWebRuntimeImports` 已知/未知导入（含 `math_bogus`）fail-closed `MING_WEB_E_IMPORT`、`fullRuntime:true` 不扫描、`call_indirect`/table 指令/table 导入/element 节 fallback、valtype `0x63/0x64` 四位置显式拒绝 + 数值 `0x7e` 对照 + 指令流 `0x63/0x64` 不误拒；`tests/playground_test.mjs` 96/0 与体积守卫保持（≤30,000B/≤40,000B）；`scripts/perf_trend.mjs --self-test` 32/32。
- **perf 观察**：`web_fib_kb`/`web_math_kb`/`aot_total_kb`/`aot_bytecode_kb` 已由 `perf_trend` metric 键并集自动纳入对比，CI 保持 `--threshold 20 --warn-only`（仅 WARN 不阻断；不提升硬门禁/不改基线/不收紧阈值）。
- **文档/验证**：`docs/web-target.md`（§5 措辞 + §8 覆盖 + §14 P4-A2 记录/140）、`docs/plan-perf-native.md` §A2（状态与措辞）、`docs/plan.md` §33、`plan.md` §26.1、`docs/improvement-plan.md`、`CHANGELOG.md [Unreleased]`、README 三语、`AGENTS.md` §3/§10（web_test 140；160 行不变）；quickref 400 行不变；未跑全量套件（控制器跑）；总 2938/§1..§166 不变。

### v1.27.4（P4-A1b，2026-12-29）: C 静态子集 str 方法 + for-in 调用表达式（bench #4 词频通路；总 2932→2938；§166 22→28）

- **`src/cbackend.js`（零新诊断码/无版本 bump/无新依赖；非相关程序 C 产物逐字节不变）**：
  - **`str.split(sep)`（仅非空字符串字面量分隔符）**：返回 `Vec[str]`；`ming_str_split` 按 UTF-8 字节精确匹配 JS 非空分隔符语义（空串→`[""]`、首尾/连续分隔符保留空段、重叠消耗、多字节/emoji/NUL 分隔符）；空分隔符与动态分隔符静态具名 C1 拒绝（JS UTF-16 代码元 vs C UTF-8 口径，fail-closed）。
  - **`str.chars()`**：`ming_str_chars_vec` 按 UTF-8 码点切分返回 `Vec[str]`（对齐 interp `[...s]`；空串零元素、中文/emoji 单元素）。
  - **`str.to_upper()`/`to_lower()`**：仅全 ASCII 字符串字面量接收者（编译期折叠为映射字面量）；非字面量与非 ASCII 字面量具名 C1 拒绝（JS 为 Unicode 全量大小写映射，C 面不内置 Unicode 表，不静默错译）。
  - **`str.parse_i64()`**：复用 `ri64`（`ming_res` = `Result[i64,str]`）载体；`ming_str_parse_i64` 复刻 JS `trim`（含 U+3000 完整空白集）+ `^[+-]?\d+$` + BigInt i64 边界（允许 -2^63、拒绝 ±越界）与逐字错误文案（`不是有效的整数: "..."` / `超出 i64 范围: ...`）；`is_ok/is_err/unwrap/unwrap_err/unwrap_or` 可用，M4006 首行与 tree/VM/cc 逐字。
  - **`for x in <call expr>`**：可迭代类型 `Vec[str]`/`str`/`Vec[i64]`/`Map[str,i64]` 调用表达式求值一次入临时局部后复用既有 Ident 迭代降级（循环体改写来源变量不影响已求值 iterable）。
  - **按需运行时**：`usesStrSplit`/`usesStrChars`/`usesParseI64` 门控 `ming_str_split`/`ming_str_chars_vec`/`ming_str_parse_i64`(+`ming_str_parse_msg`/`parse_trim`/`parse_ws`)；非相关程序 C 输出逐字节不变（§58 锚绿）。
  - **残余 fail-closed 具名**：split 空/动态分隔符、to_upper/to_lower 非 ASCII 字面量/非字面量、`parse_f64`（`Result[f64,str]` 载体与 JS `Number` 全语法未实现）、`str.bytes/get/repeat/is_*` 等其余方法；`Map.keys/values/items` 仍 C4（bench #4 不需要）。
- **测试与矩阵**：§166 追加 v166.23–v166.28（**22→28**，总 **2932→2938**，无新 §/manifest 不变）——split/chars/to_upper/to_lower 正例与按需门；parse_i64 边界/错误文案/Result 方法；for-in Call 多类型来源 + 求值一次；parse_i64 panic 首行 parity；bench #4 词频 cc/native parity；具名 C1 负例（不写盘）；`tests/bench.mjs` #4 `ccAble=true`；支持矩阵追加行 26（`C str 方法 + for-in 调用表达式`，26 形态×5 列=130 格，全格兑现）。
- **文档**：`docs/native-target.md`（P4-A1b 子集与剩余拒绝面）、`docs/capabilities.md`（C 行 P4-A1b）、`docs/quickref.md`（CC 行内，400 行不变）、`docs/plan.md` §33、根 `plan.md` §26.1、`docs/improvement-plan.md`、`CHANGELOG.md [Unreleased]`、README 三语（2938）、`docs/support-matrix.md`（26/130）、`AGENTS.md` §3/§10（160 行）。

### v1.27.4（Phase A3a/A3b，2026-12-29）: LSP 解析/分析 memoization + MCP 常驻静态工具 worker（热态 check ~2ms；总 2926 不变）

- **A3a LSP memoization（`src/lsp.js`）**：URI 级分析/诊断/查询缓存（LRU 上限 32，按路径+精确源码 key；didChange/didClose/shutdown 清理）；诊断缓存记录依赖模块 stat（mtime+size）并在复用前校验，外部模块改写触发失效；hover 复用缓存 AST 并在无 std 候选时跳过重复 parse/explain，per-position std hover 缓存（上限 128）；`parseModuleFile` 缓存按 stat 校验（上限 64，含 parse-error null 缓存）。协议/分帧/诊断顺序与文本逐字节不变；`tests/lsp_flow.mjs` 6→**15/15**（冷热一致、didChange 失效、语法错失效、didClose/重开、外部模块改写失效、直连查询一致）；相关 LSP 节 204/204；无 `src` 新文件/套件计数不变。已知边界：stat 粒度（同 mtime+size 改写不检测）、缺失 nested import 不跟踪、缓存为模块级（shutdown 清空）、lexer-error hover 仍走 explainAt 重试——均记录在报告。
- **A3b MCP 常驻静态工具 worker（`bin/ming-worker.js` 新增 + `bin/ming.js`/`bin/ming-mcp.js`）**：`bin/ming.js` 导出可调用 `runCli(argv,hooks)`（入口守卫/退出/flush/CompileError 保持原样；fd 写入走可捕获 hooks 默认 `fs.writeSync` 等价）；worker 私有新行 JSON 协议，仅允许 `check|api|explain|effects`，每请求前 `clearSourceCache()`，按字节捕获 stdout/stderr 回传，stdout 只写协议，EOF 干净退出；MCP 惰性 `WorkerClient`（`cwd=OPT_ROOT??CWD`、12 项 `MING_*` 剥离、windowsHide、串行队列保持响应顺序/batch/通知忽略/stdout 纯净）、静态工具（非 strictWasm check）路由 worker；超时杀 worker 进程树（Windows `taskkill /F /T /PID` / POSIX 进程组）+ 原超时契约 + 自动重启；崩溃/启动失败回退 `spawnSync` 一次；`run/test/doctor/strictWasm` 保持原 `spawnSync`；`--root` 围栏/`--no-exec` 语义不变。**A3b 加固**：worker 逐旗标 allowlist fail-closed（`check` 仅 `--json`/`--deny-warnings`，`api`/`explain`/`effects` 仅 `--json`；`--watch`/`--verdict`/`--verdict-out`/`--proof-*`/`--contract-coverage`/`--stub`/`--strict-wasm`/`--no-cache`/`--warn-unproven-index`/未知/短旗标/等号形式在 runCli 前具名拒绝 exitCode=2/stdout 空/无副作用/会话存活）；补测解析错误与目录参数 check 字节 parity（CompileError 在 worker 静态面不可达：静态 check 不调用 `compile()`，仅 `--strict-wasm` 调用且被白名单拒绝）、>8 MiB 单流输出回退 `spawnSync` 的 ENOBUFS 契约（真实 10+MiB 目录诊断输出）、`MING_MCP_DEBUG=1` 输出超限回退调试行；稳态证据（本机 win32 Node v24.11.0）：`perf-mcp-driver --runs 9` calls_ms 中位 **1.74ms**（首调用 127.1ms 含 worker 启动；9 次 [127.101,1.8,1.33,1.689,1.9,1.553,1.74,1.69,1.743]）；`ming perf --quick` `mcp_warm_ms`=**149.4ms**（quick runs=1 含首次 worker spawn，与基线 148.2 一致 → `tests/perf.baseline.json` 不刷新，避免 full 热态 1.74ms 与 quick 冷启动语义错配；`mcp_warm_ms` 本就不在 `PERF_GATE_CORE/EXTRA`）；直接 worker 200 次连续 check（`MING_CHECK_CACHE=0`）WorkingSet 49.6→53.9MB（50/100/150/200 次 51.3/53.8/54.0/53.9MB 持平）、Private 28.1→28.9MB 稳定、请求中位 0.62ms（首请求 102.3ms），cache-enabled 路径 49.9→53.7MB/Private 27.9→28.7MB、中位 0.76ms。测试：`tests/mcp_worker_test.mjs` **79/79**（真实子进程字节对比、逐旗标拒绝、parse/dir parity、同会话改文件重查、root/junction、`--no-exec`、`--timeout`、崩溃回退、>8MiB 回退、env 污染、批量/顺序/EOF、stdout 纯度）+ `tests/mcp_test.mjs` 103/0 不变。已知边界：取消仍忽略、worker 非 OS 沙箱、RSS 为单机观测非跨机保证；文档 `docs/mcp.md`/`docs/threat-model.md`/CI docs-and-matrix step 同步。
- **验证**：`docs_check` 30/30、`known_defects` 18 ✓、`coverage_gate_test` 49/49、`mcp_test` 103/0、`mcp_worker_test` 79/0、`lsp_flow` 15/0；无版本/诊断码/依赖/套件计数（2926）变化。

### v1.27.4（P4-A1a，2026-12-29）: C 静态子集 `Vec[str]` 完整形态——get/pop（Option[str]）/for-in/下标赋值/签名与 mut 深拷贝（总 2926→2932；§166 16→22）

- **`src/cbackend.js`（零新诊断码/无版本 bump/无新依赖；非 Vec[str] 程序 C 产物逐字节不变）**：
  - **`Vec[str].get(i)` / `.pop()` → `Option[str]` 最小载体**：新 `os` 载体 `ming_opts { long long some; ming_str v; }`（`Some(str)`/`None`/`Option[str]` 注解 + `unwrap`/`unwrap_or`/`is_some`/`is_none`；`unwrap` 对 None 的 M4006 首行与 tree/VM/cc 逐字对齐，`unwrap_or` 回退实参急切物化）；`ming_vecs_get_opt` 越界/负索引返回 None（不 panic）、`ming_vecs_pop` 空返回 None；`ming_opts` typedef/助手与 `ming_vecs_get_opt/pop` 由新旗标 `usesOptStr` 按需发射（`usesOptStr` 仅与 Vec[str]/Option[str] 新面共现，非 Vec[str] 产物零新行）。Option[str] 的 match/print/str/expect 仍 C1 具名 fail-closed。
  - **`for-in Vec[str]`**：对齐 tree/VM 迭代器语义——长度与元素每轮活读（循环体内下标写/`pop` 即时可见、`push` 同 tree/VM 活扩张）、循环变量每轮新绑定（值语义 header 拷贝）、支持 break/continue/嵌套/遮蔽外层/空向量；循环体内直接重赋值迭代变量（对象身份会切换）静态检测后具名 C1 拒绝（`for-in Vec[str] 循环体内重赋值迭代变量...`，不静默快照/活读分歧）。
  - **`xs[i] = s`**：`ming_vecs_set` 写位（写 flavor M4003 无 `(用 .get(i) 返回 Option)` 读后缀；span = `target.span`，首行与 tree/VM/cc 逐字一致；按 `usesVecStrSet` 按需发射）。
  - **函数签名与值语义**：`Vec[str]` 形参/返回、`Option[str]` 形参/返回进入 C 子集（`src/wasm.js` `isNumericSig` 仅 `ext`/`ext2`（C 专用旗标）放行，extern FFI 槽仍拒绝，wasm 路径不调用该判定因此零变化）；mut `Vec[str]` 实参调用边界 `ming_vecs_copy` 深拷贝；`for-in`/`get`/`pop`/下标写在 helper 内可用；`Vec[u8]/Vec[f64]/Vec[bool]` let 标注与 `Vec[u8]` mut/for-in 等既有锁全部保留。
  - **残余 fail-closed**：`Vec[str].contains`/`reverse` 等其余方法、for-in 循环体重赋值迭代变量、`Option[str].expect` 为具名 C1 拒绝；`Option[str]` 的 `print`/`str()` 为 checker `M3002`（与 `Option[i64]` 同口径）、`match` 绑定臂为通用 C1（`let 推导 null`；字面量臂为具名 `match 宗量 os(C2 仅整数)`）；`main` 返回容器载体维持拒绝。
- **测试（`tests/sections/sec-166.mjs`）**：§166 追加 v166.17–v166.22（**16→22**，总 **2926→2932**，无新 §/manifest 分组不变）——get/pop/Option[str] 载体（越界/负索引/空 pop/Some/None/注解）；for-in（活长度/下标写/pop/break/continue/空/遮蔽/嵌套）；下标赋值（自引用/推导/空向量 push 后写/副本隔离）；函数签名与 mut 深拷贝（Vec[str]/Option[str] 参数返回、helper 内 get/for-in/写/pop）；panic 首行 parity（M4006 None unwrap + M4003 写 flavor）；native 目标 parity。v166.5 负例改为仍不支持的 contains/reverse/for-in 重赋值/Option[str].expect，原 vlen 签名转正例；§123 v123.112 for-in over Vec[Untrusted[str]] 转正例（--emit-c 发射活迭代）；`Vec[str]` 既有 v166.1–v166.16 保持绿。验证：§166 22/22、§58 指纹锚 20/20（非 Vec[str] 产物逐字节不变）、fuzz seed 44044×40 0 分歧、docs_check 30/30、known_defects 18 ✓、coverage_gate_test 49/49、支持矩阵 `--write` 幂等/`--json` pass:true failCount:0、AGENTS 160 行/quickref 400 行；全量套件由控制器另跑。
- **文档**：`docs/native-target.md`（Vec[str] 完整形态与剩余拒绝面）、`docs/capabilities.md`（C 行 P4-A1a）、`docs/quickref.md`（CC 行内，400 行不变）、`docs/plan.md` §33、根 `plan.md` §26.1、`docs/improvement-plan.md`、`CHANGELOG.md [Unreleased]`、README 三语（2932）、支持矩阵探针 25 注记、`AGENTS.md` §3/§10（160 行）。

### v1.27.4（P4-B M1，2026-12-29）: 原生 `mingrt` 运行时 + Ming 子集工件编译器（Phase B M1 实验原型；gcc/FTLC 双编译；独立测试 260 pass）

- **新增实验轨（默认关闭、opt-in；不并入 `tests/run.mjs`/2926 套件；不改语言语义/诊断码/版本）**：`docs/adr-039-native-runtime.md`（提案/实验：定位为部署/执行运行时而非替代 Node 编译器/检查器或 tree/VM/wasm/C；M1 冻结子集 = `main with io` + 纯函数、i64/bool/str/unit、let/mut、if/else、while、range-for（break/continue）、检查溢出 i64 算术/比较/逻辑、调用/递归、`print`/`str`、字符串拼接/插值/UTF-16 顺序比较；子集外 async/host/net/serve/fs/exec/ffi/unsafe/asm/eval/sync/闭包/HOF/Json/struct/enum/Option/Result/Vec/Map/契约/浮点/窄整数等编译期与加载期双向具名拒绝）；独立版本化工件 `ming-native-artifact/1`（小端二进制：52B 头 magic `MNGA`/版本/标志/FNV-1a 校验和/段长，源路径段+字符串表+函数表+20B 定长指令；不触碰既有 `ming build` AOT 字节码）。
- **实现**：`runtime/mingrt/mingrt.c`（C23 单文件，仅标准 C 头文件；栈式字节码解释器+加载器；严格校验 magic/版本/标志/校验和/段边界/操作码/操作数，未知即具名 `mingrt: artifact error:` exit 1；检查溢出 M4002、除/模零 M4004、>250 层递归 M4005（含 main 帧，与 tree 同口径），panic 首行 `<file>:<line>:<col>: error <code>[<name>]: <message>` + exit 101 与 tree/VM 可达面逐字一致，但**不输出**源码摘录/调用栈后续行；`main -> i64` 退出码 mod 256 对齐；Windows 二进制 stdio 仅 LF）；`runtime/mingrt/compile-proto.mjs`（零依赖 Node ESM，只读复用 `src/checker.js`/`src/parser.js`，先完整检查器校验再 fail-closed 白名单编译，子集外 `mingrt-unsupported: <原因> (at file:line:col)` exit 1 无工件）；`runtime/mingrt/build.mjs`（gcc/clang canonical `-std=c23 -O2 -Wall -Wextra -Werror`，FTLC 经 `MING_FTLC`/PATH 可选实验构建 `-march=x86-64`；不 vendor/不自动下载/不进 CI；写 `build.json`）；`runtime/mingrt/README.md`。**评审修复**：range-for 端点在循环外层作用域从左到右各求值一次后再绑定循环变量（双向遮蔽/求值顺序/空区间夹具）；加载器要求每函数末指令为 `RETURN` 并校验函数名唯一/唯一 main/跳转目标/局部槽/保留字段/填充/尾随字节，解释器取指前复核 `entry<=pc<end && pc<code_count` 及字符串/跳转/调用索引（越界走 M4001 exit 101 不 OOB）；`pub fn` 具名拒绝；失败编译删除陈旧目标（`-o==输入` 保留输入）、仅成功后临时文件+rename 原子写入。
- **测试与验证**：新增独立 `tests/native_runtime_test.mjs`（不并入 2926）：18 正常夹具（含 range-for 端点双向遮蔽/左到右各求值一次/空区间）对 `--tree`/default/`--no-wasm` stdout+exit+stderr 逐字节一致；9 panic 夹具 exit 101+stdout+stderr 首行逐字节一致（M4002/M4004/M4005；M4005 仅与 tree/--no-wasm 比较——实测既有默认 VM+wasm 深递归不触发 250 帧上限，属既有引擎分歧 known-defect candidate，未改 `src/` 或 `docs/known-defects.json`）；18 子集外源码（含 `pub fn`）具名拒绝+源位置+无工件；21 类损坏/畸形工件（截断/未知版本/未知标志/校验和/段偏移/尾随字节/未知操作码/越界字符串索引/非零 padding/缺函数末 RETURN（单函数与多函数非末函数）/非法跳转目标/越界局部槽/函数表 reserved/函数区间不连续/nlocals 超限/main arity/缺 main/重复 main/重名函数）双二进制 exit 1 且无 stdout/崩溃；stale 目标 7 项（失败删除已有目标/`-o==输入` 保留输入/成功覆盖/无临时文件残留）；CLI 错误路径；重复编译逐字节确定；gcc 70,802B vs FTLC 0.5.0 75,264B 双编译输出逐字节一致。**有 FTLC：260 pass / 0 fail / 0 skip；无 FTLC：206 pass / 0 fail / 1 skip**（FTLC 腿显式跳过、不伪绿）。粗测启动（仅信息性）：gcc `--version` 中位约 7.6–18.6ms（负载噪声）、跑 hello 约 8.4–19.4ms；FTLC 约 9.4–20.4ms；`node bin/ming.js run hello --tree` 约 131–170ms；未测 RSS（PowerShell 5.1 不暴露峰值工作集，不编造数字）。
- **文档与边界**：`docs/plan-perf-native.md`（FTLC spike 数据 + M1 状态）、`docs/plan.md` §33、`CHANGELOG.md [Unreleased]`、`AGENTS.md` §3 行内（160 行）；未改 `src/`/`bin/`/既有测试/`package.json`/版本/诊断码/语义/基线；未 push/tag；M2/M3 未开始，M1 仅为实验原型，不支持完整 Ming，未承诺性能/安全沙箱。

### v1.27.4（覆盖率基线刷新，2026-12-29）: 完整插桩 2926/0 实测刷新 v1.27.3 基线；fuzz wasm 严格存活超时按平台抖动跳过

- **完整本地插桩实测**（win32 / Node v24.11.0，`node tests/coverage.mjs --json`，最终 HEAD `c086bd7`：P4-4 + P4-0 + P4-2 + P4-3a 后）**2926 通过 / 0 失败**（约 19.0 分钟，coverage JSON 9339 个，parseFailures 1 为信息性截断跳过）→ `node tests/coverage_gate.mjs <json> --write-baseline` 重写 `tests/coverage.baseline.json`（`version: "1.27.3"`，31 文件 **行 91.7%(28480/31069) / 函数 90.9%(1834/2018)**），同步 `docs/coverage-baseline.md` 全表与口径说明；gate 对实测 PASS。
- **变化口径**：`webtarget.js` 行 26.7%→**38.1%**（P4-4 裁剪运行时 + wasm 扫描器），函数 24/28→**33/98(33.7%)** 为 60 个字符串化 import handler 搬为模块级函数（Node 侧仅 `.toString()`）的结构性统计变化，非行为退化；`lexer.js` 90.6%→**91.0%**（P4-2 减分配 + `initOpsTables` 惰性初始化避免顶层行不可计覆盖）；`wasm.js` 92.3%→**93.4%**；`diag.js` 32.7%→**35.6%**（惰性行缓存）；`checker.js` 97.9%（5927/6052，移除 1 条已覆盖 `binds` 行的 -0.003pp 结构微差）；`perf.js` 92.5%→**93.7%**；`typestr.js` 83.6%→**84.0%**。
- **`tests/fuzz.mjs`**：wasm 严格存活调试子进程超时（`status===null`/`ETIMEDOUT`，覆盖率高负载偶发）现与 tree/VM/--no-wasm/cc exe 各腿一致按平台抖动 `skipped++ continue`，不再误判分歧；真实非 0/REJECT/缺 `[wasm] fn … OK`/`[wasm 参数]` 仍判分歧；fuzz seed 40041/44044 ×40 均 0 分歧。
- **验证**：`docs_check` 30/30、`known_defects` 18 ✓、`coverage_gate_test` 49/49、`git diff --check`；无 `src/` 语义/版本/诊断码/依赖改动。

### v1.27.4（P4-3a，2026-12-29）: wasm 正确性与资格修复——str 顺序比较导入索引 / 值位 str(x) / 区间 for / 空 Vec[str]（总 2921→2926；§166 11→16；无新 §）

- **修复（`src/wasm.js`）**：① `compileCond` 的 str 顺序比较（`<`/`<=`/`>`/`>=`）此前误用 `strImportIdx`——`str_lt/le/gt/ge` 实际在 `VECMAP_IMPORTS`（`strImportIdx` 解析 `-1` 越界指向 `math_e`，返回 f64），整模块校验失败静默回落 VM；改用 `extraImportIdx('str_...')`，纯函数内 `if a < b` 等经 `--strict-wasm` 真实执行。② `resolveVecAnnTy` 新增 `Vec[str]`→`vstr`：`let xs: Vec[str] = []` 空字面量可用；`compileContainerMethod` 接回 `len` 并新增 `is_empty`（`vec_len` + `i64.eqz`），`compileCallNum`/`compileCond` 仅对 `Vec[str]` 放行（`Vec[i64].len` 等仍具名 `非直接调用`）；复用既有 `vec_new/vec_len` 导入，零新增导入、导入表顺序不变。③ `compileStmtW` 的 `For` 对 `Range` 降级为与 `While` 同构的 i64 计数循环：lo/hi 于外层作用域各求值一次，循环变量落内层作用域（不写穿外层同名），起止空区间/`i64.min` 用 i64 位型回绕安全，循环头 `tick` 保持 `--max-steps` 语义，循环体内 if 的 `break`/`continue` 深度由既有 `enterNestedBlock` 维护，支持 wildcard `_`。④ `compileCallNum` 真实发射值位内建 `str(i64|f64|bool|str)`（复用既有 `str_from_i64/f64/bool` 导入与 `str(str)` 恒等；`u64` 仍具名 `str 转换参数类型 u64(待解锁)`）；`compileCond` 补 `BoolLit` 与 `Vec[str].is_empty()` 条件；`inferNumType` 补对应 `str`/`i64` 推导。
- **资格分析（C/wasm 共享，`analyze()`）**：不动点识别 checker `BUILTIN_FNS` 裸调用名（自包含 `BUILTIN_CALL_NAMES` 副本，保持 wasm.js 零依赖叶子）：支持的内建 `str` 留资格并真实发射；不再将调用不支持内建（如 `debug`）的函数从 eligible 静默移除（此前 `eligible=0` → strict `none` exit 0 假绿），改由 emit 期具名 `Unsupported`（strict 可见 exit 2 fallback 点名）。C 后端共享分析因此解除 P2-2b 登记的「helper 内 `str(...)` 被误判不 eligible」边界——`let mut xs: Vec[str] = []; … xs.push("k" + str(i))` 的 C-eligible helper 现可发射/编译运行（§166 v166.5 更新为正例，`docs/native-target.md` 同步）；wasm 侧 `Vec[str].push` 等容器 mutation 仍不在本切片（strict 具名 `非直接调用`），`str(u64)` 仍具名回落。
- **测试**：`tests/sections/sec-166.mjs` 追加 v166.12–v166.16（§166 11→16，套件 2921→2926，无新 §/manifest 不变）：str 顺序比较（6 操作/ASCII/空串/UTF-8/同值）三引擎一致 + `--strict-wasm --json` `wasm_status:"ok"` + `MING_WASM_DEBUG=1` `[wasm] fn … OK` 无 `REJECT`；`str(i64/f64/bool/str)` 边界（i64.min/max/0、f64 含 NaN/±Infinity/0.0/1e21/1.5e-7、bool 比较/`!`、str 恒等/空串、嵌套 `str(cond)`）三引擎一致 + strict ok；不支持内建 `debug` / `str(u64)` / `Vec[str].push` / `Vec[i64].len` 具名 fail-closed（不静默 none）；区间 for（起止一次求值/start>end 零迭代/负区间/i64.min 边界/大值/嵌套+if 内 break/continue/遮蔽/wildcard）+ `--max-steps 50` 三引擎 exit 101 M4001（默认腿 `wasm_status:"ok"` 证 tick 生效）；空 `Vec[str]` + `.len()`/`.is_empty()`（含临时字面量接收者）strict ok + `--max-alloc 0` 空 Vec 不记账三引擎一致。
- **文档/验证**：`docs/native-target.md`（helper `str(...)` 边界解除为可用）；`docs/web-target.md`（纯函数体新增区间 for / 值位 `str(x)` / 空 `Vec[str]`+len/is_empty；拒绝例改为数值 `Vec.len()/Map.len()` 等）；`docs/plan.md` §33、根 `plan.md` §26.1、`docs/improvement-plan.md` P4-3a、`CHANGELOG.md [Unreleased]`；README 三语 + `AGENTS.md` §3 计数 2921→2926（历史行保留）；AGENTS 160 行 / `docs/quickref.md` 400 行不变；未 push/tag。目标验证：`node --check src/wasm.js`；§166 **16/16**；受影响节（§63/§67/§69/§103/§153/§154/§162）**152/152**；`tests/fuzz.mjs --seed 44044 --count 40` **0 分歧**（wasm 真实执行 24 程序）；`docs_check` **30/30**；`known_defects` **18 ✓**；`coverage_gate_test` **49/49**；`web_test` **121/121**；支持矩阵 **125 格 pass:true/failCount:0（无格子变化）**；全量套件由控制器另跑。

### v1.27.4（P4-2，2026-12-29）: 首个内存切片——lexer 减分配 + lazy 源码行缓存 + resolveT 去空 Map（总 2918→2921；§161 4→7；无新 §）

- **零行为漂移**：语言语义/诊断码/诊断消息/AST/span/`--json`/文本摘录/`fmt` 输出逐字节不变；无运行时/分配计费变更；无新 `src/*.js`、无版本 bump、零新增诊断码与依赖；不改 `src/perf.js` 与 `tests/perf.baseline.json`（峰值 RSS 门禁不收紧）。
- **`src/lexer.js`（热路径减分配）**：运算符按首字符分派→次字符表匹配（`initOpsTables()` 首次 Lexer 构造时惰性构建一次、缓存挂函数对象 `byFirst`/`ops1` 单例；模块顶层无表构建代码以保持行覆盖口径；删除每 punctuator token 的 `src.slice` 与从未使用的三字符 slice 死分配；命中复用表内规范 op 常量、未命中单字符原样入 token）；每 Lexer 实例独立 `identCache`/`intStrCache` 驻留重复标识符名与整数字面量 clean 串（值相等语义不变，按 lex 调用隔离、无跨调用增长）；数字 `replace(/_/g,'')` 仅在有 `_` 时执行；导出冻结 `DEFAULT_INT_EXTRA`/`DEFAULT_FLOAT_EXTRA` 供无后缀 int/float 共享（显式后缀仍每 token 独立对象；parser/fmt/checker 读取点均只读，`Object.isFrozen` 锁死原地改写；Token 形状仍 `kind/val/span/extra`）。
- **`src/diag.js`（惰性源码行缓存）**：`cacheSourceLines` 仅存原始 `src` 字符串（零诊断 check 不再预切 50k 行）；首次 `formatDiag` 文本摘录按旧口径 `split(/\r?\n/)` 并原地用 lines 数组替换 Map 条目（不同时保留 raw+lines）；`clearSourceCache` 清全部 raw/lines（watch 重检查前调用）；覆盖语义修正原 first-write-wins：同名再 `cacheSourceLines` 现覆盖旧行缓存（利于 REPL/eval 重查同一路径新源码）；JSON 诊断不读缓存、字节不变；文本摘录（tab 展开/脱字符/行号 gutter）逐字不变。
- **`src/typestr.js` + `src/checker.js`（去瞬时 Map）**：`resolveT(t, binds)` 容忍 `null`/`undefined`（读语义与空 Map 等价，省略 `binds` 兼容；传真实 Map 的既有调用者不变）；`checkExprInner` 移除每表达式 `const binds = new Map()` 并把其只读使用改为无绑定；checker 内 105 行/109 处只读 `resolveT(..., new Map())`（调用图审计：新建 Map 仅作 resolveT 实参、不可能被写入）改为省略 `binds`；`unify`/`checkBinaryOp`/`typeStr` 及写绑定的泛型路径继续使用真实可变 Map。
- **测试/验证**：`tests/sections/sec-161.mjs` 追加 v161.5（词法：全部 OPS2/OPS1 运算符值、下划线十进制/hex/bin/浮点 clean 值、共享冻结默认 extra + `Reflect.set` 拒写、显式后缀独立对象、驻留表、parser/fmt 读取无副作用）/v161.6（惰性缓存静态形状、摘录逐字含 tab/脱字符、覆盖/清空、JSON 无源码行）/v161.7（`resolveT` null/undefined 等价、Map 绑定链、`unify` 写入、examples/generics.ming 与 M3018/M3002 诊断、checker 无 `resolveT(..., new Map())`/checkExprInner 无 binds Map）——§161 4→7，总 **2918→2921**（无新 §/manifest 不变）；`docs_check` 30/30、`known_defects` 18 ✓、`coverage_gate_test` 49/49；语料 `examples/`+`tools/` 的 `check --json`/诊断文本/`fmt --check` 与逐文件 lex token/AST/comment/diag hash 改前改后逐字节一致；`tests/fuzz.mjs --seed 44044 --count 40` 0 分歧；50k 阶段探针（Node v24/win32）：lex 后 GC 保留堆 45.2→41.9 MB、lex 峰值 RSS 基线 133–142.6 MB → 133.7–134.9 MB（低态持平，高态 GC 抖动样本消失；诚实：maxRSS 受 V8 GC 时机影响）、parse 峰值 RSS 157.4–160.2→151.3–152.4 MB；1k fixture 进程内 `new Map()` 计数 11,038→3,046。全量套件由控制器另跑。
- **文档**：`GUIDE.md` 本条目；`docs/plan.md` §33 台账、根 `plan.md` §26.1、`docs/improvement-plan.md` P1-6 状态、`CHANGELOG.md [Unreleased]`；README 三语与 AGENTS §3 计数 2918→2921（历史行保留）；AGENTS 160 行 / `docs/quickref.md` 400 行不变；未 push/tag。

### v1.27.4（P4-0，2026-12-29）: Stage 0 性能/内存/体积基线扩展（perf 6→16 指标；§145 25→33；总 2910→2918）

- **`src/perf.js`**：`PERF_KEYS` 保留旧 6 项并追加 10 项趋势指标（`run_hello_rss_mb`/`check_cache_hit_ms`/`check_cache_hit_rss_mb`/`mcp_warm_ms`/`web_fib_kb`/`web_math_kb`/`aot_total_kb`/`aot_bytecode_kb`/`native_c_kb`/`native_exe_kb`）；`PERF_GATE_CORE`（3）/`PERF_GATE_EXTRA`（2）与 `evaluatePerf` 核对清单不变（新指标不入门禁，仅记 limits/budgets）；schema 仍 `ming-perf-baseline-v1`、`--json` 顶层仍 7 键；`computeLimits` 新指标余量：延迟 ×1.5、RSS/体积 ×1.3、null 省略；子进程 env 剥离 ambient 12 旗标（含 trace/debug；MCP driver 子服务器同样剥离）后按步设置（保留 PATH/MING_CC/proxy）；缓存命中用临时 cwd 的同一 50k fixture（冷 miss 校验 + runs 次 hit 校验，失败 throw；临时 `.ming-cache` 随 tmp 清理）；构建类（web fib/math、临时 AOT 项目、native best-effort）每项只测一次且与 `runs`/`--quick` 无关；native 失败/缺编译器/C1 → null 不抛；`formatPerfText` 新行带 ms/MB/KB 与 null → N/A。
- **`scripts/perf-mcp-driver.mjs`（新增，零依赖）**：单进程 stdio 驱动 `bin/ming-mcp.js`（initialize + notifications/initialized + runs 次计时 `tools/call ming_check` path `examples/hello.ming`，校验无 error 且 `result.isError !== true`，stdout 单行 `{ok:true,calls_ms:[...]}`，诊断走 stderr；POSIX spawn `detached` 新进程组、Windows `taskkill /T /F`，内部 `--timeout` 严格短于父外层 spawnSync 超时（父 = 内部 + 10s），正常超时/SIGTERM/SIGINT 先杀 MCP 子进程树（含 `ming check` 孙进程）并关闭流后 exit 1；参数错误/未知参数 exit 2；`--help`）。`scripts/perf_trend.mjs` 新指标自动纳入相对比较、null → skip；自检 30→32 条；`bin/ming.js` perf 帮助/注释与 `tests/sections/sec-145.mjs` 假 runner/33 条断言同步（含外层超时+treeKiller、driver `--help`/坏参数/1ms 内部超时清理、`--quick --write-baseline` 缺省路径守卫回归）；`tests/perf.baseline.json` 重新生成（date 2026-12-28、ming 1.27.3、full 16 指标；旧 6 项沿用上一基线（2026-12-19）值/阈值以保持门禁稳定（未在本次重测；仅 `peak_rss_mb` 为保守高态 248MB/限 323，现测 185MB），新 10 项为 `--count 5` 当次实测；阈值仍 1.3×/1.5× 公式）。
- **文档/验证**：`GUIDE.md` perf 行 + 本条目；`docs/quickref.md` 行内更新（400 行不变）；`docs/plan.md`/根 `plan.md §26.1` 台账；`docs/improvement-plan.md` P1-6 状态；`docs/threat-model.md` §4.6/§7；`docs/bench-vs-baselines.md` §9 趋势注记；`CHANGELOG.md [Unreleased]`；README 三语与 AGENTS §3 计数 2918（AGENTS 160 行不变）；历史发布行 2910 保留；无新 `src/*.js`/无 wasm/web 改动/无版本 bump/零依赖/零新增诊断码。

### v1.27.4（P4-4，2026-12-29）: Web 目标运行时按实际 wasm imports 裁剪 + 产物体积基线守卫（web_test 105→121 / playground_test 88→96；总 2910 不变）

- **`src/webtarget.js`**：60 个非 math 处理器移入模块级 `WEB_IMPORT_IMPLS`（真实函数，仅取 `.toString()` 嵌入 `createRuntimeCore`，闭包局部在嵌入后存在；处理器体不引用模块作用域）；`mingWebRuntimeBundle` 保留唯一标记 `/*__MING_WEB_IMPORT_IMPLS__*/`，渲染期 `split(marker)` 后字符串拼接（`parts[0] + 装配片段 + parts[1]`，直接拼接，不复用 `String.replace` 字符串替换而避开其 `$` 模式特殊语义）注入装配片段：全部 86 键按 `wasm.js` 导入节规范序建立（实例化要求每个已声明导入可调用，故未用键 = `stubImport` 而不是省略），已用非 math 项为处理器源码，math 26 按 `MATH_IMPORTS` 直接内联 `Math.*`（`ln→Math.log`，`pi/e` 零参返回 `Math.PI/E`），移除 `MATH_SPECS` 配置/常量；未用 stub 可调用、调用抛 `MingWebError(MING_WEB_E_IMPORT)`（fail-closed，不静默）。新增自包含 `scanWasmImports(bytes)`（解析节/导入/LEB/SLEB/blocktype/br_table/memarg/const/prefix 等，收集直接 `call` 目标；table/element/call_indirect/未知操作码/前缀/解析错误保守返回 `fallback:true` → 重落完整运行时；已用但无实现导入 → `WebTargetError(MING_WEB_E_IMPORT)`）；`renderWebTarget`/`buildWebTarget` 增 `fullRuntime:true` 模块选项（不暴露 CLI）恢复全部实现；`app.wasm`/`program.json` 逐字节不变，仅 glue/HTML 变化，生成物专化于内嵌 `app.wasm`（`createRuntime(other)` 调被裁导入抛具名错误）。
- **测试**：`tests/web_test.mjs` 105→121（4 示例 scanner used 集合 fib 9/strings 7/math 6/containers 4、裁剪 glue 含已用省未用且无 `MATH_SPECS`、86 键规范序、math/非 math stub 抛 `MING_WEB_E_IMPORT`、`fullRuntime` 恢复处理器且 26/26 math 映射逐项一致、默认 vs fullRuntime wasm/program.json 字节相同、table/截断 wasm fallback；原有 86 导入/黄金值/错误路径/DOM 全绿）；`tests/playground_test.mjs` 88→96（新增 4 示例 `ming-web.js`≤30,000B 与 `index.html`≤40,000B 各 8 条；确定性/黄金值不变）。
- **实测体积（`renderPlayground()`；before→after）**：fib 38,638→28,373B / html 48,765→38,498B；strings 38,433→27,007 / 48,048→36,620；math 38,751→27,561 / 49,646→38,454；containers 38,240→27,152 / 47,740→36,650（glue −26.6%~−29.7%，html −21.1%~−23.8%）。
- **文档/验证**：`docs/web-target.md`（API/glue/86 导入说明/测试 121/§13 体积基线与守卫/未来标注）；`GUIDE.md` web 目标行 + 本条目；`AGENTS.md` web_test 121/playground_test 96（160 行不变）；README 三语与 `docs/improvement-plan.md` P3-1 当前计数同步（历史修订条目保持）；quickref 400 行不变；无新 `src/*.js`/无 `wasm.js` 改动/无版本 bump（仍 v1.27.3）/无新 M 诊断码/零依赖。验证：`node --check src/webtarget.js tests/web_test.mjs tests/playground_test.mjs`、`web_test 121/0`、`playground_test 96/0`、`docs_check 30/30`、`known_defects 18 ✓`、`coverage_gate_test 49/49`、`ming build --target web examples/web_fib.ming --out <temp>` 28,367/38,480B（默认标题）、`git diff --check` 干净；未跑全量 13 分钟套件（控制器随后跑）。

### v1.27.3(2026-12-28):P1–P3 批次 + 真实 CI 修复(§161–§166;总 2910)

- **P1 CI/测试基建**：CI 矩阵扩为 Node 18/20/22/24（Node 18 仅冒烟级兼容信号，已 EOL；20/22/24 全量 `--parallel`）+ `typecheck` job（固定 TypeScript 5.9.3 开发工具，仅开发期、运行时零依赖）+ nightly 随机种子 job + `coverage` job（windows-latest + Node 24 插桩全量 + 逐文件行/函数棘轮 `tests/coverage_gate.mjs`，不设容差）+ `perf-trend` job（相对阈值 20% WARN，artifact 上传）；`tests/run.mjs` 按 `tests/sections/manifest.json` 拆为 165 节/8 组 LPT 均衡（行为/编号/检查数不变）；新增 §161 性质测试（fmt 幂等/诊断保留/解析往返/运行确定性）；覆盖率基线刷新为 31 文件 **91.5% 行 (27947/30536) / 93.3% 函数 (1807/1937)**。
- **P2 元数据单源、安全边界与多引擎扩面**：`src/stdmeta.js` `STD_SURFACE`/`stdFunctionInfo` 单源视图 + `src/typestr.js` 叶子解环 + §162 表面一致性守卫（C 后端表/C net/fs 授权表/`ming api`/`explain` 同源，零行为改动）；fs 授权路径词法规范化（`\`≡`/`、`.`/`..` 折叠、目录自匹配、win32 ASCII 大小写、前导 `..` 不向上逃逸、C 显式长度防 NUL 截断，§164；interp/checker/C 三腿对齐）；C net 授权门 parity（userinfo fail-closed / host+scheme 大小写不敏感）；exec allow 精确 argv 模板（兼容旧 legacy 基名）；非参数化效果「无界设计」明文 + M2008 锁定；MCP 加固旗标 `--timeout`/`--root`/`--no-exec`（`--root` 仅工具参数路径围栏非 OS 沙箱，`ming_test`/`mcp_test` 103 项）；`Map[K,bool].add(k)`/`remove(k)` 便利 mut 方法（§165）；wasm `std.math` 补全 `min`/`max`/`pi`/`e`（22→26 imports）；C 静态子集新增局部 `Vec[str]`（标注/字面量/push/join + 值位 `str(x)`，§166）；支持矩阵扩至 **25 形态 × 5 列 = 125 格**。
- **P3 产品化与裁决**：P3-A 静态 playground 生成器（`scripts/build-playground.mjs`，`--target web` 预编译 4 个策划示例，自包含离线；`tests/playground_test.mjs` 88 项）；P3-C 参考评测报告可复现（`scripts/eval-reference.mjs` → `docs/eval-reference-report.json`，6 个参考任务确定性自检，**非外部模型评测**；`tests/eval_reference_test.mjs` 47 项）+ `docs/eval-protocol.md` §11 外部 agent playbook；P3-B 发布包完整性/`SHA256SUMS`/npm 发布状态/跨编译与 SEA 分发限制文档；P3-D 极简零依赖 VS Code 扩展脚手架（离线协议桥 + mock 宿主，`tests/vscode_ext_test.mjs` 61 项；**真实宿主未验证、未打包 `.vsix`、未上架 Marketplace**）；P3-E ADR-037 M0 裁决（方向批准、语法暂缓 sidecar-first、**M1 未开始**）+ ADR-038 符号链接策略裁决（保持词法授权 + 文档化残余；**P2-3a2a lstat parity 待做**）；`docs/known-defects.json` 15→**18** 项（open=2 fixed=6 documented-limit=6 deferred=2 wontfix=2）。
- **真实 CI 修复**：`bin/ming.js` 退出前 `__flushAndExit` 排空异步管道 stdout/stderr（macOS 管道截断）；§154 `fs.realpathSync` 规范化（macOS `/var`→`/private/var`）；覆盖率基线在 commit `6701334` 按全新完整插桩实测刷新（行 91.5%/函数 93.3%，31 文件；该 commit 的 `src/` 已含本版 P1–P3 改动，发布准备提交未改 `src/`）；§124 v124.9 浏览器冒烟放宽重试/超时（`--retries 3 --timeout 30000 --nav-timeout 45000`）与 `coverage.mjs` 失败 tail 诊断放大。
- **诚实边界（未实现/外部推进）**：ADR-037 M1（sidecar 循环不变量）**未开始**；P2-3a2a lstat parity（C `rm_rf` 目录 symlink / `rename` 目标 symlink）**未实现**，仍为 known-defects `fs-rm-rf-symlink-lstat` P1 deferred；外部 LLM/agent 评测、R-21 第三方采用、npm 实际发布、Marketplace 上架、托管 playground 部署与真实 VS Code Extension Host 验收均未执行/待外部推进；本批零新增诊断码（`src/diag.js` 仅 hint 文案更新）、零第三方运行时依赖。
- **验证**：全量套件 **2910 项**/§1..§166（165 节，§163 保留）；`docs_check` **30/30**；`known_defects` **18 ✓**；`coverage_gate_test` 49/49；`eval_reference_test` 47/47；独立测试 web_test 121 / mcp_test 103 / playground_test 96 / eval_reference_test 47 / vscode_ext_test 61 / lsp_flow 6；支持矩阵 25×5=125 格 `pass:true/failCount:0`；`AGENTS.md` 160 行 / `docs/quickref.md` 400 行。
- **发布动作**：版本三处 `package.json` / `bin/ming.js` VERSION / `GUIDE.md` 头部 → `1.27.3`；README 三语当前版本/版本历史/更新摘要与覆盖行；`CHANGELOG.md` v1.27.3；`AGENTS.md` §1/§3/§10（160 行）；`docs/plan.md` §33 发布记录；`docs/threat-model.md` 范围与 §7 修订行；`docs/improvement-plan.md` 发布状态；`docs/coverage-baseline.md` 状态行（commit `6701334` 全量实测基线，已含本版 P1–P3 `src/` 改动；发布准备提交未改 `src/`，数字对 v1.27.3 HEAD 有效）；`docs/support-matrix.md` 重生成；`docs/eval-reference-report.json`/`docs/eval-reference.md` 重生；`docs/mcp.md` 版本示例；`tests/perf.baseline.json` `ming` 元数据；`tests/eval-corpus/README.md` 工具链版本；单一发布提交于 main（tag/push/GitHub Release 由维护者/控制器另行执行）。

### v1.27.3（CI 健壮性）: §124 v124.9 浏览器冒烟放宽重试/超时容差 + coverage.mjs 失败 tail 诊断放大（总 2910 不变）

- **真实 CI #258 attempt 1 一次性抖动**：`coverage (windows, node 24)` 插桩负载下 `§124 v124.9 browser_auto_cdp` 冒烟超时（2909/1；attempt 2 与本地均绿）。`tests/sections/sec-124.mjs` 仅将驱动旗标由 `--retries 1 --timeout 15000 --nav-timeout 20000` 放宽为 `--retries 3 --timeout 30000 --nav-timeout 45000`，`spawnT` 超时 `180000`→`240000` 覆盖重试；断言（exit 0/ok/stepCount 3/alpha+beta）与检查数不变，真实失败仍失败。
- **`tests/coverage.mjs`**：失败 tail 诊断截断放大——`stderr 末尾` slice `400`→`2000`、`stdout 末尾` slice `800`→`4000`（完整 `✗` 明细可见）；行为/JSON schema/exit 不变。未改 `src/`/`bin/`/工作流/`package.json`/版本/覆盖率基线/`tests/run.mjs`；未改断言语义，套件仍 **2910 项**/§1..§166。
- **验证**：`node --check tests/sections/sec-124.mjs`、`node --check tests/coverage.mjs`、`coverage_gate_test` 49/49、`docs_check` 30/30、`known_defects` 18 ✓、`git diff --check` 干净、`AGENTS.md` 160 行/`docs/quickref.md` 400 行；**未运行 13 分钟全量套件**（由控制器随后跑 `node tests/run.mjs --parallel`）；未 push。

### v1.27.3（M0 裁决落盘）: ADR-037 M0（sidecar-first）+ ADR-038 符号链接策略（保持词法授权；P2-3a2a lstat parity 待做；总 2910 不变）

- **ADR-037 M0 维护者裁决落盘（`docs/adr-037-loop-invariants.md`，2026-12-28；方向批准 · 语法暂缓 sidecar-first · 实现未开始；零代码/语法/诊断码/协议/运行时改动）**：Q1 语法先不终裁，M1 只吃外部 sidecar 清单（源码零改；语言内语法延后独立语法 ADR；未来语言面优先 A 循环头复用 `invariant`、禁止新增关键字、不做注释注解；struct 字段 `invariant` 不变）；Q2 初始仅 `while` + 简单条件，`while let`/范围 `for`/`for-in`/`loop`/嵌套/`break`·`continue`·`return`·`?` 一律 fail-closed；Q3 仅线性整数比较与合取（禁数组/序列/量词；exit VC 做 `I ∧ ¬cond ⇒` 相关后置/目标受限衔接；i64 checked 溢出编码进 VC，不假装无限整数；不塞进冻结 QF_LIA）；Q4 外部 Z3/CVC5/Why3 仅 `external-unverified` 参考，永不进 Ming 证明状态/proven/证书/CI 硬门槛（接受须另开协议 ADR）；Q5 默认仅静态注解/义务，不改运行时、不消除 M4003，运行时断言另案且须覆盖 tree/VM/wasm/C 四腿；Q6 opt-in 旗标、默认输出/性能不变，触及缓存键/AOT·wire/fmt/LSP 须版本化+回归，覆盖率只统计「带 sidecar 且形态在支持集内」循环义务 proven/unproven/violated 且不等于功能正确性覆盖；Q7 独立协议 `ming-loop-invariant-protocol/1`（不升 `manifest_format`、不改 `vc:` 形状、新命名空间，旧消费者零影响）。阶段门 M0（本条，零代码）→ M1 协议/版本化+义务采集+测试（sidecar）→ M2 内部受限验证器/证书 → M3 可选外部旁路（始终 `external-unverified`）；资源不足可整项 Defer；M1 仅在有带宽且不挤占 P0/安全批时开；§6.2 写死 M1 细化约束（sidecar 相对路径/稳定循环定位/不可信解析/冲突优先级与失败语义、Q2/Q3 精确白名单、base 入口状态抽象、exit 连接目标、i64 checked 溢出规则与正/负/反例测试、`error/unsupported` 桶、opt-in 旗标与缓存键含 sidecar 内容哈希）。**循环 invariant 验证仍不存在；struct `invariant` 仍是运行时字段契约；不声明实现已开始**。
- **ADR-038 符号链接/Windows 路径边界裁决落盘（新增 `docs/adr-038-fs-symlink-policy.md`，2026-12-28；仅裁决落盘 · 实现未开始）**：1 授权模型保持词法匹配 + 文档化残余（不改为 realpath/「解析后比较」；Ming 非 OS 沙箱；`--root`（MCP）已有 realpath 围栏保持为工具面特例不倒灌语言 `fs(...)`，文档交叉引用差异）；2 缺失路径/创建/删除/rename 授权仍看调用方路径字面（经 P2-3a 规范化）；目标不存在用规范化字面；最后一段是 symlink 授权层不解析；操作语义见 lstat 对齐；TOCTOU 接受并文档化；不引入握持句柄方案；3 Windows 专项：本阶段不做授权层 junction/reparse 全面检测、8.3 短名扩展、UNC/设备路径强化、Unicode 大小写折叠（继续登记；未来做须可测性说明 + 独立 ADR），但 P2-3a2a 的删除/rename **操作语义层**做 `REPARSE_POINT` 对等判定（只摘链接，不跟授权外）属于本批；4 C/tree/VM parity（**P2-3a2a 待排期**）：按 lstat 语义批修 `remove_dir_recursive`/相关删除与 `rename`（POSIX `lstat` 不跟随 symlink 进目标树；Windows `GetFileAttributesW`/`FILE_ATTRIBUTE_REPARSE_POINT` 或等价判定、目录/文件链接摘除方式与 mingw 跨编译可编译性写清；完整批前 C 对检测到的目录 symlink 先 fail-closed 具名 `Err` 不跟随删除；Linux/macOS CI 真 symlink 覆盖、Windows 无权限 skip+文档、先验证 tree/VM Windows 已存在 symlink 目标 rename/delete 语义再声称 parity；C 输出/fixtures/golden 影响与 stability §4.2 零校准审计；非 fs 程序 C 产物逐字节不变）；5 越权继续 **M3054/M3055**（exit 101），symlink 操作失败优先复用现有错误面，确需新码三处登记，行为收紧按 stability §4.2 安全修复例外（最小复现+零校准审计），纯 parity 修复同样文档化；6 范围以参数化 `fs(...)` 运行时/发射路径 + 删除/rename parity 为主，MCP `--root`/构建路径等维持各自策略。**P2-3a2b（可选，待排期）** = 更严文档/诊断（仍不改授权模型）。显式非目标：授权层 realpath、拒绝「路径中任一段为 symlink」全局策略、8.3/Unicode 大小写完备性、把词法洞宣传成已封。**当前 C `ming_fs_rm_rf` 跟随目录 symlink 与 `rename` 目标 symlink 未修**（known-defects `fs-rm-rf-symlink-lstat` P1 deferred；`fs-symlink-lexical-gap` P2 documented-limit；ADR-037 `loop-invariant-unimplemented` P3 deferred）。
- **台账与验证**：`docs/known-defects.json` 15→**18** 项（初始 15 不变 + ADR 裁决新增 3）；`tests/sections/sec-159.mjs` v159.5 15→18（仍 1 条断言，套件 **2910 项**/§1..§166 不变）；`docs_check` **30/30**、`known_defects` **18 ✓**（open=2 fixed=6 documented-limit=6 deferred=2 wontfix=2）、`coverage_gate_test` 49/49；`AGENTS.md` **160 行**、`docs/quickref.md` **400 行**；交叉同步 `docs/threat-model.md` §4.3/§4.5/§5/§7、`docs/proof-protocol.md` §12、`docs/improvement-plan.md` P2-3/P3-4、`docs/plan.md` N-3/§33、README 三语、`AGENTS.md` §3。**零 `src/`/`bin/`/`tests/run.mjs`/工作流/`package.json`/版本/运行时/语言语义/诊断码/冻结协议改动；未 push**（未运行全量 13 分钟套件，由控制器随后跑 `node tests/run.mjs --parallel`）。

### v1.27.3（CI 修复）: 真实 CI #254/#255 修复 — macOS 管道 stdout 冲刷、§154 realpath、覆盖率基线刷新（总 2910 不变）

- **`bin/ming.js`（macOS 异步管道 stdout 截断）**：Node 文档规定 `process.stdout`/`process.stderr` 指向管道时 macOS/POSIX 写入异步（Linux/Windows 同步）；入口守卫在 `main()` 返回后立即 `process.exit` 会丢弃排队中的管道写入（CI #254/#255：`--help` 截断至 ~5.7KB → §151 v151.19/§154 v154.11；大 `fmt` 输出与 `check --json` 目录输出截断 → §161 v161.1–v161.3）。新增 `__flushAndExit(code)`：退出前向 stdout/stderr 各排一个空串写入（Writable 按序回调 = 先前写入已完成；不可用/已销毁/已结束视为完成），ref 定时器 3s 兜底强制同码退出并清除；顶层 `CompileError` 与正常返回路径均改用该助手，保留退出码与 `lsp`/`repl` 返回 null 不退出语义；其余命令行为不变。
- **`tests/sections/sec-154.mjs`**：`D154` 创建后 `fs.realpathSync` 规范化（macOS `/var` → `/private/var` 符号链接；子进程 `process.cwd()` 返回物理路径，修复默认 cwd 产物路径断言 v154.5/v154.13；检查条数不变）。
- **覆盖率基线刷新**：P2-2a 在字符串化的 `src/webtarget.js` web 运行时内将一行拆成两行（不直接经 V8 执行，行分母 +1 而覆盖不变）触发 CI `coverage` job `LINE_DROP`。未合并行规避分母；以全新完整插桩实测（`node tests/coverage.mjs --json`，2910 项全绿、0 失败、exit 0）重写 `tests/coverage.baseline.json` 并同步 `docs/coverage-baseline.md` 当前节/表/元数据（其余文件覆盖随测试更新同步为实测值；历史快照未动）。
- **验证**：全量插桩实测 **2910 通过 / 0 失败**（exit 0，用时约 14.3 分钟，JSON 9254 个/解析失败 0；新基线 31 文件行 91.5%(27947/30536) / 函数 93.3%(1807/1937)，cbackend/checker/interp/wasm/webtarget 行与 cbackend/wasm 函数随实测更新）；`node tests/coverage_gate.mjs <fresh> tests/coverage.baseline.json` PASS；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 ✓；`node tests/coverage_gate_test.mjs` 49/49；`node --check bin/ming.js tests/sections/sec-154.mjs`；`git diff --check` 干净；AGENTS 160 行/quickref 400 行。**诚实边界**：本地无法复现 macOS 异步管道；macOS 修复依据 Node 文档语义 + CI 证据，需 CI 重跑确认；未 push。

### v1.27.3（P3-E）: 显式循环 invariant 注解与外部 SMT/Why3 旁路设计 ADR（仅设计，不改冻结协议；总 2910 不变）

- **仅文档/ADR 提案（`docs/adr-037-loop-invariants.md`，未批准/未实现）**：记录现有证明面只覆盖已采集 QF_LIA Vec 索引边界（`while`/`loop` 静默放弃；struct `invariant` 只是运行时字段契约 M3040/M4015/M3043，不是循环不变量）；方向 = 用户显式书写循环 invariant、验证器只验证不自动推断；**不终裁语法**（循环头子句/体内注解/注释/侧车等候选与取舍）；义务模型 = base/preservation/exit 三 VC（不含终止性/全功能正确性）；新协议/新版本化（独立协议 id 或升 `manifest_format`/obligation kind；现有 `vc:`、`solver_status`、`(set-logic QF_LIA)`、§3.1 结构不变式、v1/v2 manifest、§10 证书判据逐字节不变）；外部 SMT/Why3 仅可选旁路，结果默认明确标记未验证/不可信，除非按版本化协议独立复核/证书化，不改运行时/panic、不静默回退、不进 CI 硬门槛/零依赖运行时；信任边界（注解不可信 fail-closed、受信基座、不消除 M4003）；M0 维护者裁决 → M1 协议/采集/测试 → M2 受限内部验证/证书 → M3 可选外部可复现验证，含延迟/回退选项；§6 列 7 个开放问题（语法关键字冲突、循环形态、表达式子集、外部信任/证书、运行时检查、性能/缓存、协议版本化）与被拒方案（自动推断、原地扩 QF_LIA、直接信任外部输出、无消歧复用 struct invariant）。交叉链接：`docs/proof-protocol.md` §12 指针、`docs/threat-model.md` §4.3/§7、`docs/improvement-plan.md` P3-4 状态、`docs/plan.md` §33、`README.md` 文档索引、`AGENTS.md` §3 行内（160 行不变）；`docs/quickref.md` 400 行未动。
- **未改**：`src/`、`bin/`、`tests/`、`tests/run.mjs`、冻结 QF_LIA 协议/证书判据/manifest、语法/关键字、诊断码、运行时/多引擎行为、版本（仍 v1.27.2/2910 项/§1..§166）；未运行外部求解器/Why3，未 push。**不声明循环不变式验证/外部 SMT 集成已存在**。

### v1.27.3（P3-D）: 极简零依赖 VS Code LSP 扩展脚手架（离线协议桥 + mock 宿主；真实宿主未验证；总 2910 不变）

- **脚手架（新增 `editors/vscode/`，零第三方依赖；不在 `src/`、不改根 `package.json`）**：`package.json`（VS Code 扩展清单：`name: ming-language` / `version: 0.0.1-preview` / `private: true` / `engines.vscode: "^1.82.0"`（1.82 起 Extension Host 内置 Electron 25/Node ≥18；1.80/1.81 内置 Node 16 不满足 `bin/ming.js` 要求）/ `onLanguage:ming` / `main: ./extension.js`；`contributes.languages` id `ming` 扩展名 `.ming`、`contributes.grammars` `source.ming`、`contributes.configuration` `ming.path` 默认 `ming`；无 `dependencies`/`devDependencies`，不含 `vscode-languageclient`）；`syntaxes/ming.tmLanguage.json`（基础 TextMate 高亮：`//`/可嵌套 `/* */` 注释、字符串/转义/`\{expr}` 插值、数字+宽度后缀、关键字、声明捕获 `fn`/`struct`/`enum`/`trait`/`impl ... for ...`（`impl`/`for` 均为关键字捕获）、类型/常量/运算符；30 条正则可被 JS RegExp 编译，仅高亮非解析器）；`language-configuration.json`（注释/括号/自动闭合/环绕/缩进/wordPattern）；`kindMap.js`（纯 Node：LSP 1 基 CompletionItemKind 1..25 / SymbolKind 1..26 → VS Code 0 基枚举显式表映射，未知 completion→undefined、symbol→Object(18)）；`lspClient.js`（纯 Node CommonJS、不 require vscode：`encodeMessage` UTF-8 字节 `Content-Length`、`MessageParser` 增量 split/coalesced 帧+多字节边界+额外头+坏帧跳过计数+`maxMessageBytes` 默认 16 MiB 超大长度防护、`LspClient` spawn 子进程/请求 id+pending 表/initialize/didOpen/didChange/didSave/didClose/hover/completion/definition/documentSymbol/`publishDiagnostics` 事件/stderr 捕获/shutdown/exit/`close` 超时 kill、`resolveServerCommand`（`.js/.mjs/.cjs` → `<execPath> <path> lsp` 且 `env: { ELECTRON_RUN_AS_NODE: '1' }`（真实 VS Code 宿主 Electron 以 Node 运行脚本；普通 Node 忽略），否则 `<path> lsp`））；`extension.js`（薄 vscode 适配：激活启动 `ming.path lsp` 并合并 `ELECTRON_RUN_AS_NODE`、诊断→`DiagnosticCollection`、四 provider（completion/symbol kind 经 `kindMap.js` 显式映射）、文档事件转发、`ming.path` 变更经 lifecycle 队列**串行**重启并重开已打开文档（`deactivate` 等待队列排空）、输出通道、`deactivate` 释放并关闭子进程）。
- **测试**：新增独立离线测试 `tests/vscode_ext_test.mjs`（**61** 断言：A 清单/语法/配置/kindMap 单元/逐文件 `node --check`/无宿主边界 17；B 分帧单元 10（中文/emoji 字节长度、146 个单切点、合并/逐字节/坏帧、超大 Content-Length 防护）；C 真实 `node bin/ming.js lsp` 子进程 21（`resolveServerCommand` env、initialize capabilities 实际值 `textDocumentSync:1`/四 provider、M3002+W3101 诊断与 didChange 清空、hover 中文/emoji 文档、`p.` 补全、definition/documentSymbol、didSave/didClose、`-32601`、shutdown/exit 0、缺失可执行/早退 exit 3/挂死 `close(300)` kill）；D mock `vscode` 宿主 13（真实 0 基枚举 mock；`Module._load` 注入后 `activate` 驱动真实 LSP：诊断/四 provider 映射值 Field(4)/Method(1)/Function(11)/Struct(22)/Field(7)/Class(4)→Method(5)/单次与连续两次配置变更串行重启无孤儿/didClose/deactivate 释放且无存活子进程））；`.github/workflows/ci.yml` `docs-and-matrix` 增跑该测试（仍仅官方 action）。
- **文档**：新增 `docs/vscode.md`（文件职责/能力映射/开发加载 `code --extensionDevelopmentPath=editors/vscode` 与 `ming.path` 指向 `bin/ming.js`/离线测试与覆盖/真实宿主手动验收清单/已知限制）；`README.md`/`README.en.md` 编辑器节与文档索引链接；`docs/improvement-plan.md` P3-2 状态；`AGENTS.md` §3 行内（160 行不变）。**诚实边界**：仅离线协议桥与 mock 宿主测试通过；**未在真实 VS Code GUI Extension Host 加载验证、未打包 `.vsix`（未运行 `vsce`）、未上架 Marketplace、`editors/` 未入 npm tarball/Release zip**；真实宿主验收仍是维护者手动步骤。未改 `src/`/`tests/run.mjs`/版本（仍 v1.27.2）/根 `package.json` 依赖/诊断码/已知缺陷台账/支持矩阵/覆盖率基线/bench/主套件检查数（2910/§1..§166）。
- **复核修复（评审 2 Important + Minors）**：① LSP→VS Code kind 显式映射（`kindMap.js` 0 基枚举，修 completion/symbol 1 基直传错位；A16/A17 单元 + D6/D8 mock 映射断言）；② `engines.vscode` 1.80→`^1.82.0`（内置 Node ≥18）+ `.js` 启动附带 `ELECTRON_RUN_AS_NODE=1` 并合并进 spawn env（C1/C2/D 验证）；③ `docs/vscode.md` 的 `node --check` 改为逐文件命令；④ 语法 `impl`/`for` 关键字捕获；⑤ 配置变更重启经 lifecycle 队列串行化 + `deactivate` 等待队列（D12 连续两次重启交替/无孤儿/1 存活）；⑥ `MessageParser` `maxMessageBytes` 默认 16 MiB 防护（B10）；⑦ 文档注明预览 `license` 仓库相对路径与打包要求。
- **验证**：`node tests/vscode_ext_test.mjs` **61 通过 / 0 失败**；`node tests/docs_check.mjs` **30/30**；`node tests/known_defects.mjs` 15 items ✓；`node tests/coverage_gate_test.mjs` **49/49**；PyYAML 解析 `.github/workflows/ci.yml` 通过；逐个 `node --check editors/vscode/lspClient.js` / `kindMap.js` / `extension.js` / `tests/vscode_ext_test.mjs` 通过；三份扩展 JSON 解析通过；`git diff --check` 干净；AGENTS 160 行 / quickref 400 行；未运行全量 `tests/run.mjs --parallel`（无 `src/` 与 `tests/run.mjs` 改动）；未 push。

### v1.27.3（P3-B）: 发布包完整性 + npm 发布状态 + 跨编译/SEA 分发限制文档（不执行外部发布；总 2910 不变）

- **发布包完整性（`.github/workflows/release.yml`）**：zip 补入此前遗漏的根文档/治理文件——`LICENSE`、`README.en.md`、`README.plain.md`、`SECURITY.md`、`CONTRIBUTING.md`、`CHANGELOG.md`（连同既有 `bin/`、`src/`、`tools/`、`skills/`、`scripts/`、`tests/`、`examples/`、`docs/`、`GUIDE.md`、`README.md`、`AGENTS.md`、`package.json`）；新增文档/台账快速门禁（`node tests/docs_check.mjs` + `node tests/known_defects.mjs`）、关键文件核对（`bin/ming.js`、`src/checker.js`、`tools/mingkit.ming`、`skills/ming/SKILL.md`、根文档/治理文件等）、`SHA256SUMS` 生成并随 zip 一起上传 artifact；仍只用官方 action（`actions/checkout` / `actions/setup-node` / `actions/upload-artifact`）、零 npm 依赖、不自动创建 GitHub Release、不含 `npm publish`/发布凭据；artifact 名与 zip 名 `ming-<tag>` 无双 v。
- **静态测试（`tests/sections/sec-62.mjs` v58.34）**：原地扩展现有 1 条断言锁定新 zip 条目/关键文件核对/`SHA256SUMS`/`docs_check`+`known_defects`/无 `npm publish`/无 `gh release`/`contents: read`，保留并加固原官方 action、tags `v*`、`workflow_dispatch`、artifact 命名与无 `ming-v` 断言（无新 §、检查数不变；理由：P3-B 发布包补全）。
- **npm 元数据与发布状态**：`package.json` 的 `files` 增补 `skills/` 与 `AGENTS.md`（不新增依赖、不改版本、不添加 `private`/`publishConfig`/token）；本地 `npm pack --dry-run` 实测列出 `bin/ming.js`、`skills/ming/SKILL.md`、`AGENTS.md` 与治理/文档文件；**npm 未发布到公共 registry**，release workflow 不自动发布，正式发布仍需维护者决定 + 凭据并另行执行（本次未运行 `npm publish`）；剩余限制：`tests/` 不在 npm tarball 中。
- **文档**：重写 `docs/release.md`（实际 zip 内容物/排除项/关键文件核对/`sha256sum -c SHA256SUMS`/npm 未发布状态/分发渠道表/本地可复现检查，明确不声称已运行 GitHub Release workflow）；新增 `docs/cross-compile.md`（`ming cc --target` 7 个支持目标=6 必需目标+`x86_64-linux-musl`、`MING_CROSS_CC`/`MING_CROSS_CC_FLAGS`/同宿主/zig/`<triple>-gcc`/`<triple>-clang` 选择优先级、仅 C 静态子集、`--emit-c` 忽略 `--target`、不自动下载工具链、仓库无预编译产物且本次未构建/分发交叉产物；SEA 仅宿主构建/Node ≥ 20.12/postject 可选可能需网络/`perf` 不支持/`dist/sea/ming.exe` 为忽略的旧本地产物非发布物；native 仅宿主、web 无在线托管）；`docs/native-target.md`、`docs/sea.md` 互链并标注；README 三语补 `docs/release.md`/`docs/cross-compile.md` 链接；`docs/improvement-plan.md` P3-1 状态同步（npm 实际发布、各平台预编译可执行产物、真实托管/部署与全新机器验收仍待外部推进）。未改 `src/`/版本（仍 v1.27.2）/诊断码/依赖/套件检查数（2910/§1..§166）。

### v1.27.3（P3-C）: 参考评测报告可复现 + 外部 agent 运行 playbook（不伪造外部结果；总 2910，P3-C 未改套件检查数）

- **`scripts/eval-reference.mjs`**（零依赖 Node ESM，新增；`--out <report.json>` / `--json` / `--suite <dir>` / `--help`）：预检 `tests/eval-corpus/tasks` 的固定 6 个参考任务（缺失/坏 JSON/错 schema/缺候选/任务集不符 → stderr 单行 `eval-reference: …` exit 1，不写半成品），调用既有 `scripts/eval.mjs --suite … --json` **两次**并断言报告逐字节相同，校验 `ming-eval-report/1` 键序/无 `wall_ms`/`tool.version=package.json`/6 任务全部 `status:"ok"`、`reward.task_success:true`、`check` 0 错 0 警告、`test` 全过、`run` exit 0 无 panic、`token_usage:null`、`proof_vec_sum:"1/1"` 其余 `"0/0"`、`summary` 参考期望逐项相等，再原子写 `--out` / 打印。`--json` stdout 与 `--out` 逐字节相同；人读输出固定单行 `eval-reference: ok report_sha256=<64hex> task_success=6/6`。**不调外部 LLM/网络、不读凭据、不写 manifest**（`wall_ms` 仅 manifest）。
- **提交参考工件**：`docs/eval-reference-report.json`（`ming-eval-report/1`，v1.27.2 快照，7409 字节，sha256 `6062346ed98ce0d649686985410bd045f64b522f5745745d4c4be44efb8c2326`；6/6 `task_success`、`total=6 compile_ok=6 test_pass=6 effect_violations=0 missing_candidates=0 skipped_budget=0 budget_exhausted=false`、`exit_code=0`；`proof_vec_sum` 仅已采集 QF_LIA Vec 索引边界 `1/1`）。**诚实边界**：这是语料参考候选的确定性自检快照，**不是外部模型/agent 评测**，不是排行榜，不构成效果/RL 承诺；真实外部模型运行与 R-21 第三方采用**未执行**且不可伪造；快照内嵌版本/候选/裁决哈希，版本/语料/工具行为变更后须重生（独立测试按字节比对已提交工件即防漂移门禁；有意改参考期望还须同步生成器/测试顶部常量）。
- **复核修复（消除 verdict 绝对路径依赖，2026-12-28）**：`scripts/eval.mjs` 调用 `ming check --verdict` 的候选参数由绝对路径改为 §2.1 展示路径口径（仓库内相对仓库根 POSIX、仓外绝对 POSIX；effects/check/test/run 仍绝对路径），使裁决工件 `inputs/files/obligations.file` 对仓库内参考语料不含 checkout 绝对路径、`verdict.sha256`/报告跨 checkout 路径/OS 可复现；直接调用 `ming check` 的 CLI/协议语义不变；同步 `tests/sections/sec-155.mjs` v155.3 展示路径口径（仍 22 条/无新 §）；`tests/eval_reference_test.mjs` 增不同 checkout 路径临时副本复现回归（43→47 断言，失败详情打印重生命令）；`docs/eval-reference.md` 刷新 sha256/字节/刷新规则与常量同步说明；`docs/eval-protocol.md` 修正 §2.1/§2.6/§4/§5/§11 路径与 `--round` 文案（`--round` 写入报告 `tasks[].round` + manifest/对比）。
- **文档/playbook**：新增 `docs/eval-reference.md`（工件/生成命令/sha256/指标/刷新规则/消费对比/边界）；`docs/eval-protocol.md` 增 §11「外部 agent 运行 playbook（真实模型评测）」（外部候选目录/usage JSON/cassette 校验/`--candidates`/`--model-id`/`--model-revision`/`--round`/`--out`/`--manifest-dir`/`--max-tokens`/`--compare` 精确命令、密钥仅环境变量不入库、发布可复现报告与 sha256、明确未执行外部运行且禁止伪造）；`tests/eval-corpus/README.md` 工具链快照更新+参考命令；`docs/improvement-plan.md` P3-3 状态；`README.md`/`README.en.md` 文档链接；`AGENTS.md` §3/scripts/docs 行内更新（160 行不变）；quickref 400 行不变。
- **测试/CI/验证**：新增 `tests/eval_reference_test.mjs`（独立离线测试 **47** 断言：`--help`/CLI 负例、`--out` 预检、缺失/损坏/缺候选/任务集不符语料负例不落盘、工件 schema/键序/参考指标/无 `wall_ms`/无路径/无凭据/token_usage 全 null、生成器两次运行逐字节相同且与已提交工件逐字节/sha256 一致、`--json` stdout 与 `--out` 相同、人读单行确定性、**不同 checkout 路径复制复现**与无绝对路径断言）；`.github/workflows/ci.yml` `docs-and-matrix` 增跑该测试（仅官方 actions）；复核修复同步 `tests/sections/sec-155.mjs` v155.3 展示路径（22 条不变）与 `tests/sections/sec-78.mjs` v78.6 examples+tools 文件数 45→48（P3-A 新增 3 个 web 示例后的计数漂移，必要保持全量套件绿；检查条数不变）；验证：`node tests/run.mjs --parallel` **2910 通过 / 0 失败**（8 组 exit 0，400.7s；§155 22/0、§156 23/0、§157 12/0）、`node tests/eval_reference_test.mjs` 47/0、`node tests/docs_check.mjs` 30/30、`node tests/known_defects.mjs` 15 ✓、`node tests/coverage_gate_test.mjs` 49/49、PyYAML 校验 ci.yml 通过、`node --check` 触碰 JS 通过、`git diff --check` 干净；未 push。

### v1.27.3（P3-A）: 静态 playground 生成器（`--target web` 预编译示例，自包含离线；总 2898→2910，§5 动态检查 +12，无新 §）

- **`scripts/build-playground.mjs`**（零依赖 Node ESM，新增）：把策划示例集经 `src/webtarget.js` `renderWebTarget` 预编译为静态目录（默认 `<repo>/dist/playground/`，`.gitignore` 忽略；支持 `--out <目录>` / `--title <文本>` / `--json` / `--help`）。顶层 `index.html` 为示例目录（示例选择 `nav` + 每示例源码 `<pre>` + 相对 `iframe` 预览 + 独立页面链接；顶层无脚本/外链），`playground.json`（`ming-playground/1`，兼作自有产物标记），每示例 `<slug>/{index.html,ming-web.js,program.json,app.wasm,source.ming}`。无时间戳/随机/机器绝对路径，两次生成与重建自有目录逐字节相同；渲染全部成功后才写盘；拒绝覆盖非 playground 非空目录/普通文件（`MING_PLAYGROUND_E_OUTDIR/_SOURCE/_CHECK/_WEB/_TITLE`）。**诚实边界**：仅预编译固定策划示例（wasm-eligible 纯函数），不是浏览器内 Ming 编译器，不能运行任意代码；不含服务器/上传/托管；未做真实浏览器 E2E（Node 运行时黄金值 + 模拟 DOM 接线 + 静态 HTML/脚本检查）。
- **示例（新增 3 个）**：`examples/web_strings.ming`（字符串/插值）、`examples/web_math.ming`（数值/循环/std.math）、`examples/web_containers.ming`（Vec/Map 形参），与既有 `examples/web_fib.ming` 组成 4 个策划示例；均 `fmt --check`、`run --tree`/`--strict-wasm` 一致、`--target web` 通过。
- **测试/CI**：`tests/playground_test.mjs`（新增独立测试，88 断言：产物结构/两次生成 sha256 一致/无外网/无绝对路径/HTML 转义/内联脚本 `node --check`/Node 导入运行时黄金值与 CLI 对照/模拟 DOM 接线/输出目录保护与错误码）；`.github/workflows/ci.yml` `docs-and-matrix` 增跑该测试（仍仅官方 actions）；`tests/web_test.mjs` 仍 105/0 未改。
- **文档/验证**：`docs/web-target.md` 新增 §12 并更新 §10；`docs/improvement-plan.md` P3-1 状态；`AGENTS.md` §3/scripts 行内更新（160 行不变）；quickref 400 行不变；无新 `src/*.js`/无语言语义/诊断码/CLI 子命令/版本 bump（仍 v1.27.2）/无新 §；`node tests/run.mjs --parallel` 当时未重跑（无 `src/`、`tests/run.mjs`、既有分节改动；但 P3-A 新增的 3 个 `examples/web_*.ming` 被 §5 的 `examples/*.ming` 动态逐文件检查计入，每文件 4 条，共 **+12** → 总计数 **2898→2910**，P3-C 全量实测 2910/0 并已同步 README 三语/AGENTS/GUIDE/improvement-plan 计数）；`node tests/playground_test.mjs` 88/0、`node tests/web_test.mjs` 105/0、`node tests/docs_check.mjs` 30/30、`node tests/known_defects.mjs` 15 ✓、`node tests/coverage_gate_test.mjs` 49/49、PyYAML 校验 ci.yml 通过、`node --check` 触碰 JS 通过、`git diff --check` 干净；未 push。

### v1.27.3（P2-2b）: 局部 `Vec[str]` 进入 C 静态子集（标注/字面量/push/join + 值位 str(x) + §166 差分矩阵；P2-2b 时点总 2898，P3-A 示例 +12 后现总 2910）

- **`src/cbackend.js`**：C 静态子集新增**局部 `Vec[str]`**（`vs`/`ming_vecs` 载体）——`let`/`let mut` 标注 `Vec[str]`（`annoTarget`/`annoTy` 仅允许 `str` 元素；`Vec[u8]/Vec[f64]/Vec[bool]` 仍 null→C1 具名拒绝）、空/非空字面量（`[]`→`ming_vecs_lit(0,0)`；`["a","b"]`→按源码序 `ming_str` 数组 + `ming_vecs_lit`）、`push`（要求局部接收者，实参源码序物化后 `ming_vecs_push(&v, x)`）、`join`（实参物化后 `ming_vecs_join(v, sep)`；`inferTy`→`str`）、既有 `len`/`is_empty`/下标读（`ming_vecs_get`，越界 M4003 读 flavor 首行不变）；值位 `str(i64|u64|f64|bool|str)` 转换（解锁 bench #8/#10 的 `"k" + str(j)` / `print(str(n) + ":" + s)`；`str(str)` 为恒等透传、不发射助手，仅 `i64/u64/f64/bool` 有 `ming_str_from_*`；格式化与 `print(str(x))`/interp 逐字同口径）。**已知边界（fail-closed，P4-3a 已解除 helper `str(...)` 项）**：C-eligible helper 函数内出现值位内建 `str(...)` 时，当时资格分析（`walkCalls` 将内建 `str` 视为未解析调用）会把 helper 判为不 eligible，调用方收到具名 `C1 不支持该程序形态:被调方不 eligible: <fn>`（不静默错译；helper 内不含值位 `str(...)` 的局部 `Vec[str]` 字面量/push/join 可用）。**P4-3a 起**共享资格分析识别 `str` 为支持的内建，helper 内值位 `str(...)` 的 C-eligible 形态可正常进入 C 子集（见 §24 最新条目；`docs/native-target.md` 同步）。`usesVecStr`/`usesStrConv` 独立按需旗标：`ming_vecs` typedef/`vecsRuntime` 改由 `usesFsDir || usesVecStr` 触发，`vecStrOpsRuntime`（lit/push/join）仅 `usesVecStr`，`strConvRuntime`（`ming_str_from_*`）仅 `usesStrConv`——**非 Vec[str]/非值位 str(x) 程序 C 产物逐字节不变**（§58 `BASE_C_SHA` 锚保持；fs.list_dir-only 仍不含 read_bytes/vecStrOps）。值语义：let/赋值沿用 `ming_vecs_copy`（元素 `str` 缓冲不可变，头部数组深拷贝）；push(self 元素) 先经 `ming_vecs_get` 物化到 `ming_str` 临时。`Vec[str].get`（Option[str] 无载荷载体）、下标赋值（`下标赋值目标 vs`）、`for-in`（消息更新为 `C 面 = len/is_empty/下标读/push/join;for-in 登记后续批`）、其他 mut 方法（如 `pop`）、函数签名 `Vec[str]`（被调方不 eligible）均保持/改为具名 C1 fail-closed；`Vec[u8]` 等标注拒绝口径不动。`str` 打印嵌入 NUL 沿用既有 `printf("%.*s")` 边界（`join` 本身字节完整，`byte_len` 正确；`docs/native-target.md` 明文登记）。
- **测试**：新增 §166（`tests/sections/sec-166.mjs`，manifest 组1，**11 条**；总 2887→**2898**，P2-2b 时点；P3-A 示例 +12 后现总 2910）——v166.1 空/非空字面量+push 循环+len/is_empty/下标读+join（空向量/单元素/空分隔符/多字符/UTF-8/emoji/重复序/转义/NUL 分隔符 byte_len）+三引擎/`--strict-wasm`（后续跟进加强为 `--strict-wasm --json` 显式 `wasm_status:"none"` exit 0 + stdout 一致）/cc 逐字一致 + C 源按需锚；v166.2 值语义/深拷贝/自引用 push（后续跟进加拷贝后 push 100 次越过 cap 4 倍增扩容 parity）；v166.3 类型化临时变量差分（`let n: i64`/`let s: str`/`let v: Vec[str]`/join 推断/无标注推导）+ 值位 `str(i64/u64/bool/str/f64)`（后续跟进加 f64 边界 NaN/±Infinity/±0.0/1e21/1.5e-7 + C-eligible helper 内局部 Vec[str] 正例）+ C 源用 `ming_vecs_get` 不误用 `ming_vec_get`/`ming_vec_lit`；v166.4 越界 M4003 首行逐字；v166.5 C1 具名拒绝（get/for-in/下标赋值/pop/签名 + 后续跟进加 helper 内值位 `str(i)` 资格阻断 `被调方不 eligible` fail-closed）+ 非 str push checker M3002；v166.6 负例不放宽（Vec[u8] tree M4002 + C1 标注拒绝、Vec[f64]/Vec[bool]、混合字面量 M3002、`let v=[]` M3003）+ 纯 Vec[i64] 按需门；v166.7 分配计费/`--max-alloc`（tree/VM/--no-wasm `--mem-report` 同源；`--max-alloc 5` M4011 / 100 通过；C 无配额旗标既有设计）；v166.8 `ming build --target native` parity；v166.9 bench 形态 #7/#9/#11 三引擎 + cc C1 具名拒绝；v166.10 bench #8/#10 三引擎 + cc 编译运行 + native 构建运行 parity；v166.11 AOT dist 字节码 parity。修订既有负例：§153 v153.7 改用 `Vec[f64]/Vec[bool]` 作拒绝对照（v153.5/v153.6 Vec[u8] 负例逐字不动）；§123 v123.112 改为 `push` 已支持（`--emit-c` exit 0、C 源含 `ming_vecs_push/get/copy`）+ `for-in` 仍具名拒绝（新消息）；`tests/bench.mjs` #8/#10 `ccAble=false→true`（注释同步）。
- **支持矩阵/文档**：`tests/support_matrix/run.mjs` 追加行 25 `Vec[str] 构造/push/join`（五列实测全 ✅，含 AOT 真字节码），`docs/support-matrix.md` 由 `--write` 重生成（25 形态 × 5 列 = 125 格：✅74 · ⛔26 · ☠️25 · ↩️8 · –0；2026-12-28）；`.github/workflows/ci.yml` 注释/step 名 24→25 形态；`docs/threat-model.md` §4.1/`docs/stability-contract.md` P1 现状证据同步 25×5=125；`docs/native-target.md` C 子集与 NUL 边界/+ 剩余拒绝面同步；`docs/capabilities.md` C 后端行内补 P2-2b；`docs/quickref.md` CC 行内补词（400 行不变）；`tests/run.mjs` 头注组布局 164→165 节/§166 归组1；`docs/improvement-plan.md` P2-2 状态注记；`README.md`/`README.en.md`/`README.plain.md`/`AGENTS.md` 计数 2887→2898、§1..§166（165 节，§163 保留）；AGENTS §10 状态链与排除面同步（160 行不变）。无新 `src` 文件/诊断码/opcode/wire/版本 bump（仍 v1.27.2）；不改 wasm.js。
- **验证**：`node tests/run.mjs --parallel` **2898 通过 / 0 失败**（8 组 exit 0；P2-2b 时点；P3-A 示例 +12 后现总 2910，P3-C 全量实测 2910/0；§166 `pass=11 fail=0`，§153 `pass=10 fail=0`，§123 `pass=122 fail=0`，§162 `pass=7 fail=0`，§164 `pass=27 fail=0`，§165 `pass=9 fail=0`）；`node tests/fuzz.mjs --seed 44044 --count 40` 0 分歧；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 ✓；`node tests/coverage_gate_test.mjs` 49/49；`node tests/support_matrix/run.mjs --json` pass:true/failCount:0/125 格（`--write` 幂等）；`node tests/bench.mjs` #8 Map 更新 cc=10.97ms（cc/vm 16.6x）、#10 字符串构造 cc=43.73ms（cc/vm 4.0x），无新 cc/vm WARN（基线 tree/vm 绝对 WARN 22 为既有 2026-11-19 快照差异，信息性）；`ming api` 4 份快照 sha256 不变；`node --check` 触碰 JS 通过；`git diff --check` 干净；AGENTS 160 行/quickref 400 行；无 push。覆盖率算术（未刷新基线）：`src/cbackend.js` 可覆盖行 3599（HEAD）→3717（+118，全部新增行位于既有已执行函数体内，range 近似口径全覆盖；新增 0 个 JS 函数），保守投影 `(3557+118)/(3599+118)=3675/3717≈98.87%` > 基线 `3557/3607≈98.61%`（即使按旧基线分母 `3675/3725≈98.66%` 亦高于基线）；函数 `80/82≈97.56%` 不变，无退化、无新 `src/*.js`。

### v1.27.3（P2-2c）: 支持矩阵扩至 24 形态（async / host fn 声明 / Map.add-remove）+ 计数校准（120 格；总 2887 不变）

- **`tests/support_matrix/run.mjs`**：PROBES 追加 3 行（22 `async/await(async v1)`、23 `host fn 声明位(未调用)`、24 `Map.add/remove(Set-on-Map)`），逐格期望按五列实测钉死——22/23：tree/VM-only/VM+wasm（默认 wasm 回落 VM）✅、cc ⛔ C1（`async fn` / ` host fn`）、AOT ↩️ 具名回退源码模式后 ✅；24：tree/VM-only/VM+wasm ✅（默认 wasm 形状不资格回落 VM）、cc ⛔ C1（`let 标注 Map(C2 仅数值/str/Vec[i64])`，在 Map.add 调用前拒绝）、AOT ✅ 真字节码。
- **渲染校准**：`docs/capabilities.md` 摘要改为渲染时从文件读取判定表行数与三态计数（当前 `59 行,42✅ 14🟡 3❌`，替换过期硬编码 `55 行,42✅ 10🟡 3❌`）；矩阵统计由结果动态生成。`node tests/support_matrix/run.mjs --write` 重生成 `docs/support-matrix.md`（2026-12-28；24×5=120 格：✅ 69 · ⛔ 26 · ☠️ 25 · ↩️ 8 · – 0），连续两次 `--write` sha256 相同（幂等）。
- **注释/事实同步**：`.github/workflows/ci.yml` docs-and-matrix 注释/step 名 21→24 形态、能力矩阵 42-10-3→42-14-3（仅注释/名称）；`docs/threat-model.md` §4.1 当前矩阵事实 21 形态×5 列（105 格）→ 24 形态×5 列（120 格，2026-12-28）；`docs/stability-contract.md` P1 现状证据同步 24×5=120；`docs/improvement-plan.md` P2-2 状态注记。
- **验证**：`node tests/support_matrix/run.mjs --json` pass:true / failCount:0 / 120 格（跳过 0）；既有 21 行 EXP 零漂移未改；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 ✓；`node tests/coverage_gate_test.mjs` 49/49；PyYAML 校验 ci.yml 通过；`git diff --check` 干净；无 `src/` 改动、无版本 bump（仍 v1.27.2）、总套件 2887 不变。

### v1.27.3（P2-2a）: wasm `std.math` 补全 `min`/`max`/`pi`/`e`（22→26 imports；strict-wasm 无回落；总 2887）

- **`src/wasm.js`**：`MATH_IMPORTS` 尾部追加 `['min', Math.min]`、`['max', Math.max]`、`['pi', () => Math.PI]`、`['e', () => Math.E]`（导入序只追加不插删，索引动态推导）；`emitModule` 新增 `T_MATH0 = typeOf([], [F64])`，`pi/e` 声明为零参导入、`min/max` 复用既有二元清单（`pow/atan2/hypot`）`T_MATH2`；`compileCallNum` 对 0 参循环天然发射无实参调用，`inferNumType` 按 `MATH_IDX.has` 已返回 `f64`。语义与 tree/VM/JS Math 逐点一致：`min/max` 直接 `Math.min/Math.max`（NaN 传播、`min(+0,-0)=-0`、`max(+0,-0)=+0`、±Infinity），`pi/e` 取同一 `Math.PI/Math.E` f64 常量。
- **`src/webtarget.js`**：`MATH_SPECS` 对 `pi/e` 映射到 `Math.PI/Math.E` 属性名；运行时对 `pi/e` 注入零参函数 `function () { return Math[spec[1]]; }`（其余仍直取 `Math[spec[1]]`），保证 86 项 `ming.*` 导入均为 function 且 web 实例化签名校验通过。
- **`src/stdmeta.js`**：`STD_SURFACE.wasm.imports` 追加 `min/max/pi/e` 至 26 项（与 `MATH_IMPORTS` 顺序/集合一致），`stdFunctionInfo('math', *).wasm` 26/26 为 true；注释去除“22/缺 min/max/pi/e”表面事实（C `mathSafe` 仍 6 项，不改）。
- **测试**：§162 v162.4 原地加强（仍 7 条/总 2887，无新 §）：断言 26/26 导入顺序/集合一致、无缺口、arity（min/max 二元、pi/e 零参）、全部 math `wasm===true`；新增临时程序经 `--tree`/`--no-wasm`/默认/`--strict-wasm --json` 四腿逐字一致且 `wasm_status:"ok"`（覆盖普通值、`pi/e` 精确常量、NaN、`min/max` ±0 符号、±Infinity）。`tests/web_test.mjs` 导入表 82→86（`MUST_IMPORTS` 加 `math_min/max/pi/e`），新增 min/max/pi/e NaN/±0/±Infinity 边界断言（104→105 项）。
- **文档**：`docs/web-target.md`（22→26、82→86、`3+26+4+53=86`、105 项）、`GUIDE.md` web 目标行（86 项/math_26）、`AGENTS.md` web_test 105 项、`docs/improvement-plan.md` P2-2 状态注记。无 C 后端改动、无新诊断码/新 `src` 文件/版本 bump（仍 v1.27.2）；`docs/threat-model.md` 无 22/剩余守护表述故未改。

### v1.27.3（P2-1b-3）: C 后端表改由 `STD_SURFACE.c` 派生（输出/C1 不变；总 2887）

- **实现（零行为改动）**：`src/cbackend.js` 导入 `STD_SURFACE`（`./stdmeta.js`；导入图 `cbackend → interp/stdmeta → stdmeta → typestr` 无环，wasm.js 仍零导入）；`MATH_SAFE` 改由 `new Set(STD_SURFACE.c.mathSafe)` 派生；`FS_SIGS` 名称/arity/键序由 `Object.entries(STD_SURFACE.c.fs)` 派生、`paths` 由 `STD_SURFACE.auth.fs.args[n].length === 2` 派生（仅 copy_file/rename 保留 `paths: 2`，键序 `arity/ret/paths` 不变；C 载体 ret 表 `C_FS_RET` 本地实现叶）；`NET_SIGS` 由 `STD_SURFACE.c.net` + 本地 `C_NET_RET` 派生；`emitFsCall` 路径实参位改取 `STD_SURFACE.auth.fs.args[name] ?? [0]`（与 interp `FS_PATH_ARGS` 同一对象）；`emitCallRef` mem arity 取 `STD_SURFACE.c.mem.alloc/free`；C 运行时/ret map/C1 消息/资格旗标均未改。
- **测试（原地加强 §162.5，保持 7 条/总 2887，无新 §）**：断言 `MATH_SAFE`/`FS_SIGS`/`NET_SIGS` 顺序即元数据顺序、`FS_SIGS` 表形（ret 值 + paths 仅 auth args 长 2）、cbackend 静态导入边/无字面表、`cbackend-first`/`stdmeta-first` 子进程导入序无 TDZ、math/fs/net 代表夹具 `--emit-c` 发射一致（fs 授权调用 4 次 = auth args 总长）。
- **验证**：`node tests/run.mjs --parallel` **2887 通过 / 0 失败**（8 组 exit 0；§162 `pass=7 fail=0`，§164 `pass=27 fail=0`，§165 `pass=9 fail=0`，墙钟 750.5s）；`node tests/fuzz.mjs --seed 44044 --count 40` 0 分歧（C 腿 7、wasm 真实执行 24）；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 items ✓；`node tests/coverage_gate_test.mjs` 49/49；`ming cc --emit-c` math/fs/net/mem 夹具与 3 条 C1 拒绝消息改前改后逐字节相同；`ming api` 4 份快照 sha256 不变；`node --check` 触碰 JS 通过；`git diff --check` 干净；AGENTS 160 行 / quickref 400 行；未 push。覆盖率算术（未刷新基线）：`src/cbackend.js` 可覆盖行 3607→3599（−8），保守投影 `3557/3599≈98.83%` > 基线 `98.61%`（实际新增 2 个顶层 map 回调执行命中约 5 行 ≈`3562/3599≈98.97%`）；函数 `80/82→82/84≈97.62%` > `97.56%`，无退化、无新 `src/*.js`。

### v1.27.3（P2-4a）: `Map[K,bool].add(k)` / `remove(k)`（Set-on-Map 便利 mut 方法；总 2887）

- **实现**：`src/checker.js` `MUT_METHODS` 加 `add`（`remove` 原在）；`METHOD_NAMES.map` 加 `add/remove`；`mapMethod` 新增分支——arity 1（M3005）、`checkMutReceiver`（非 mut → M3004）、接收者值类型必须为 bool（否则既有 M3008，消息 `.add()/.remove() 只支持 Map[K, bool](值类型必须为 bool);其他值类型不支持`）、键实参按 K 统一（类型不符 M3002 `map 键类型是 ...,实际 ...`）、Ptr 载荷拒绝；返回 `()`。`src/interp.js` `mapMethodImpl` 新增 `add`（已存在则无操作、不改原值；新键插入 `true` 并按 `Map.set` 口径 `chargeAllocBytes(1, 调用点 span)`；返回 `UNIT`）与 `remove`（存在则删除、缺键无操作、计费 0；返回 `UNIT`）；tree/VM 共用。无新 M 码/opcode/wire/版本。
- **引擎**：wasm 对 `Map[K,bool]` 不资格（`--strict-wasm` `wasm_status:"none"` exit 0，非回落错误）；`ming cc --emit-c` 按既有 C1 fail-closed 拒绝（exit 1、stdout 空、stderr `C1 不支持`；Map[str,bool] 不在 C 子集）。`mut` 形参/赋值副本/传参深拷贝与值语义沿用 Map。R2 后整数/窄整数/浮点/布尔键均可用（`Map[i64,bool]` 显示 `{1: true, 200: true}` 等）。
- **测试**：新增 `tests/sections/sec-165.mjs`（manifest 组1；**9 条** `v165.1–v165.9`）：核心 add/remove（重复 add 无操作、缺键 remove 无操作、删后重加移入末尾、已存在 false 上 add 不改值、has/len/debug/keys/values/items/for-in、三腿一致）、值语义/深拷贝、非 mut M3004、非 bool M3008 + M3002/M3005 逐条、R2 整数/u8/bool/f64 键、`--mem-report` 与 `--max-alloc` 计费、strict-wasm none + cc C1、登记与用户 trait `add` 无碰撞、Vec.remove/Vec.add 回归；套件 2878→2887。
- **文档**：GUIDE §10/§18 Set-on-Map 更新；`docs/quickref.md` 行内（400 行保持）；ADR-036 状态/§7 实施状态；`docs/improvement-plan.md` P2-4 状态；README 三语/AGENTS §3/§10 计数（2887/§1..§165，AGENTS 160 行）；`tests/run.mjs` 头布局与依赖审计注记；未改 workflows/package.json/known-defects/支持矩阵/coverage baseline/bench/版本（仍 v1.27.2）/诊断码。
- **验证**：`node tests/run.mjs --parallel` **2887 通过 / 0 失败**（8 组 exit 0；§165 `pass=9 fail=0`，§162 `pass=7 fail=0`，§164 `pass=27 fail=0`，全部既有分节 fail=0，墙钟 764.2s）；`node tests/fuzz.mjs --seed 44044 --count 40` 0 分歧（C 腿 7、wasm 真实执行 24）；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 items ✓；`node tests/coverage_gate_test.mjs` 49/49；`ming api` 4 份快照 sha256 逐字节不变（`bb662695…`/`a49e306e…`/`41283d47…`/`554cd2ad…`）；`node --check` 触碰 JS 通过；`git diff --check` 干净；AGENTS 160 行 / quickref 400 行；未 push。覆盖率算术（未刷新基线）：`src/checker.js` 新增非注释代码 12 行（另有 2 行为既有常量行改写）→ `(5916+12)/(6041+12)=5928/6053≈97.935%`（基线 97.931%）；`src/interp.js` 新增非注释代码 12 行 → `(4943+12)/(5294+12)=4955/5306≈93.385%`（基线 93.370%）；新增行均由 §165 命中，合计 `27821/30422≈91.450%`（基线 91.444%），棘轮不降。

### v1.27.3（P2-1b-1）: 解环 `stdmeta.js → checker.js`（抽 `src/typestr.js` 叶子 + `mF`/`STD_MODULES` 迁入 `stdmeta`；checker 消费；覆盖率基线刷新；总 2878）

- **解环与单一来源（零行为改动）**：新增零 import 叶子 `src/typestr.js`，从 `src/checker.js` 原样迁出类型核（`T_BOOL/T_STR/T_UNIT/T_NEVER`、`tint/tfloat/mkVec/mkMap/mkOpt/mkRes/mkTuple/mkFn/mkRange/mkJoin/mkSlice/mkPtr/mkUntrusted/mkFuture`、`INT_TYPES/FLOAT_TYPES/PRIM_TYPES`、`tvar/nextVarId/resetVarIds`、`resolveT`、`typeStr`）；`mF` + `STD_MODULES`（24 模块/142 函数原样：顺序/字段/`net.http_request.min=3,max=4`/无 `mut` 键）从 checker 原样迁入 `src/stdmeta.js` 由其定义并导出；`stdmeta.js` 改为仅导入 `src/typestr.js`（不再 import checker，`typestr.js → stdmeta.js → checker.js` 有向无环/TDZ 安全；`checker.js` 导入 `stdmeta.js` 与 `typestr.js` 并重导出全部旧公共名，`STD_MODULES`/`typeStr`/`resolveT`/`INT_TYPES` 等保持同一对象/函数引用；`interp/compiler/vm/explain/lsp/bridge` 旧导入不变）。`src/doc.js` 未触碰；`src/wasm.js` 仍零 import。
- **dist runtime**：`bin/ming.js` dist runtime 复制清单补 `typestr.js`（`stdmeta` 已在；`scripts/esm-bundle.mjs` 为静态发现，无其他硬编码运行时清单）；`bin/ming.js` 帮助/注释同步 `STD_MODULES` 由 `stdmeta.js` 定义、checker 重导出。`ming build` 冒烟：dist 含 `runtime/typestr.js`/`stdmeta.js`/`checker.js`，launcher 输出精确，dist 内 `STD_MODULES` 同引用。
- **测试（原地加强 §162，保持 7 条/总 2878，无新 §）**：v162.1 断言 `typestr.js` 零 import 叶子、`stdmeta.js` 无 `checker.js` 边且导入 `typestr.js`、`checker.js` 导入 `stdmeta.js`+`typestr.js` 并重导出；`stdmeta/checker` `STD_MODULES` 同引用；新增 `stdmeta-first`/`checker-first`/`typestr-first`/`explain-first` 子进程导入序探针 + `api` 子进程可用；v162.3/v162.7 静态边更新为新 DAG（无环断言未弱化）；4 份 `ming api` 快照 sha256 与改前逐字节相同（`bb662695…`/`a49e306e…`/`41283d47…`/`554cd2ad…`），`STD_MODULES` `util.inspect` 哈希不变。
- **覆盖率基线刷新（新 `src/typestr.js` 强制）**：真实全量插桩 `node tests/coverage.mjs --json`（parallel 模式；本次 4 核亲和性下 4 并发——此前两次 8 并发插桩运行仅 §61/§63 的 `tests/bench.mjs` 因 600s 超时 2 失败且 `runExitCode=1`，未采用；4 并发运行 **2878 通过/0 失败**、`runExitCode=0`、`runTimedOut=false`、`runMs=763870`、coverage JSON 9093/解析失败 1/entrySkips 0）→ `node tests/coverage_gate.mjs <json> --write-baseline` 重写 `tests/coverage.baseline.json`（31 文件；合计行 91.4% 27797/30398、函数 93.3% 1803/1933；新增 `typestr.js` 83.6% 61/73、函数 95.0% 19/20；`checker.js` 97.9% 5916/6041、93.3% 373/400；`stdmeta.js` 7.1% 41/576、100% 6/6；`cbackend.js` 98.6% 3557/3607、97.6% 80/82；`interp.js` 93.4% 4943/5294、93.6% 306/327）→ `docs/coverage-baseline.md` 状态行/当前表/要点同步（状态标记仍 `状态：当前全量基线（v1.27.2…`）；fresh JSON 对基 line gate **PASS**（exit 0），`tests/coverage_gate_test.mjs` 49/49。
- **文档与验证**：`docs/improvement-plan.md` P2-1 状态追加 P2-1b-1；未改 `AGENTS.md`（160 行）/`docs/quickref.md`（400 行）/版本（仍 v1.27.2）/workflows/package.json/known-defects/support matrix/bench/诊断码。`node tests/run.mjs --parallel` **2878 通过 / 0 失败**（8 组 exit 0，§162 `pass=7 fail=0`，§164 `pass=27 fail=0`，墙钟 743.3s）；`node tests/fuzz.mjs --seed 44044 --count 40` 0 分歧（C 腿 7、wasm 真实执行 24）；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 items ✓；`node --check` 触碰 JS 通过；`git diff --check` 干净；未 push。

### v1.27.3（P2-1b-1 后续）: `tests/coverage.mjs` 插桩并发默认上限 4 组（避免 >4 核主机 bench 超时；刷新流程文档化）

- **`tests/coverage.mjs`**：并行插桩始终向 `tests/run.mjs` 传 `--parallel --jobs <N>`，默认 `N = min(4, 可用 CPU 数)`（`tests/run.mjs` 自身默认 `min(8, CPU)`，在 >4 核主机上 8 组并发时 `NODE_V8_COVERAGE` 下 §61/§63 的 `tests/bench.mjs` 会 600s 超时 2 失败）；新增 `--jobs N` / 环境变量 `COVERAGE_JOBS`（命令行优先，仅 `--parallel` 实际生效；校验始终执行，`--serial` 下合法值被忽略）只接受 1..4 的整数，等号形式/缺值/非正整数/>4 均具名报错 exit 2（不静默回退）；`meta` additive `runJobs`（串行 `null`）；进度文本注明并发组数。≤4 并发数字确定（4 核亲和性 r1/r2/r3 逐文件覆盖一致），阶段 2 合并口径不变。
- **文档**：`docs/coverage-baseline.md` 当前表命令注记/口径/复现/「基线刷新/维护流程」明确刷新与复测须保持 ≤4 并发（推荐 `node tests/coverage.mjs --json --jobs 4`），并说明 >4 逻辑核主机不得放开；`docs/improvement-plan.md` P2-1 状态追加本后续；未改 `tests/coverage.baseline.json` 或任何覆盖数字（r3 即 4 并发口径，逐行确定，无需重跑 22 分钟全量）；未改 `tests/run.mjs`/`src/`/workflows/package.json/known-defects/matrix/bench，未 bump 版本（仍 v1.27.2），AGENTS 160 / quickref 400 行不变。
- **验证**：`node --check tests/coverage.mjs` 通过；`resolveCoverageJobs` argv/env 解析与非法值 exit 2 探针；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 items ✓；`node tests/coverage_gate_test.mjs` 49/49；`git diff --check` 干净；未 push（未跑全量 `tests/run.mjs`/22 分钟插桩；改动仅在覆盖率包装脚本与文档）。

### v1.27.3（P2-3d-1）: MCP 加固旗标 `--timeout` / `--root` / `--no-exec`（路径围栏非 OS 沙箱;MCP 测试 103）

- **`bin/ming-mcp.js`**：新增启动旗标(可任意顺序,支持 `--timeout N`/`--timeout=N`、`--root DIR`/`--root=DIR`;缺省行为完全不变;`--help` 列出旗标/默认/边界;`--help`/`--version`/`--print-tools` 须单独使用):`--timeout <ms>` 正整数全局子进程超时上限——有效超时 = `min(工具默认或 ming_run.timeoutMs, --timeout)`,超时仍返回结构化工具错误(JSON 类 `isError:true` 追加 `[ming-mcp] 子进程超时(<生效 ms> ms)`;`ming_run` `timedOut:true/exitCode:null`),服务器不崩溃;非法/缺值/非正整数 exit 2。`--root <dir>` 工具 `path`/`file` 路径围栏(5 个带路径工具)——root 启动时要求存在目录并经 `realpathSync.native`(回退 `realpathSync`)规范化;参数相对 root 解析、绝对路径须在 root 内;`path.resolve` 词法规范化 + 对已存在路径或"最近存在祖先 + 剩余段"原生 realpath 检查包含关系,`..`/root 外绝对路径/符号链接或 junction 逃逸/悬空路径回 JSON-RPC `-32602`(`Invalid params: 路径越出 --root 围栏: ...`)不 spawn;通过检查的规范化路径传给 `ming`,子进程 `cwd=root`。`--no-exec` 拒绝执行用户代码的工具 `ming_run`/`ming_test`(schema 校验通过后回 `-32602` 提及 `--no-exec` 与工具名,不 spawn;`tools/list` 仍列 7 工具;静态 `ming_check`/`ming_api`/`ming_explain`/`ming_effects`/`ming_doctor` 仍允许)。**边界诚实登记**:`--root` 是工具参数路径围栏,不是 OS 沙箱(不降权/不做 chroot/容器/seccomp/rlimit、不隔离环境与网络、校验↔spawn 有 TOCTOU 窗口、执行代码仍具宿主权限与 `fs`/`net`/`proc`/`unsafe`/`asm`/`extern` 能力、不约束 `use`/运行期文件 IO/`ming_run.args`);`--no-exec` 不是沙箱;`--timeout` 仅限子进程 `spawnSync` 超时;同步模型不变,`notifications/cancelled` 仍被忽略(异步取消/队列 d2 未实现,留待独立裁决)。
- **测试**：`tests/mcp_test.mjs` 73→103 项(新增 30 条):`--help` 旗标/默认/非沙箱说明、`--timeout`/`--root` 非法/缺值/空 exit 2、组合未知参数 exit 2;`--timeout 1` 下 check/run 结构化超时且后续 ping 正常、`--timeout=60000` 等号形式正常、`timeoutMs=1` 仍取较小值;`--root` 相对/`..` 规范化后仍在 root 内/绝对 root 内允许、root-only 文件证明相对 root 解析、5 工具 `..` 逃逸与绝对 root 外拒绝 `-32602`、root 内缺失文件仍由 ming 报 M3022 工具结果、api/explain/effects/test 照常、子进程 `cwd=root` 读 root 内 data.txt、符号链接/junction 外逃拒绝与内指允许(平台不支持创建链接时具名跳过);`--no-exec`+`--root`+`--timeout` 任意顺序组合、tools/list 仍 7 工具、run/test 拒绝且副作用 marker 未创建、check(_static_)/api/explain/effects 照常、schema 校验先于禁用判定。
- **文档/CI**：`docs/mcp.md`(启动选项表/错误码/工具说明/§6 安全边界/§7 已知边界/§8 测试基线 103;版本示例 1.26.0→1.27.2 漂移顺修)、`docs/threat-model.md` §3 行 12/§4.7/§7 修订行、`AGENTS.md` §3(103 项)/§10 状态注记、`docs/improvement-plan.md` P2-3 状态注记(P2-3d-1 已完成;d2 取消/队列未做);`.github/workflows/ci.yml` `docs-and-matrix` 增 `node tests/mcp_test.mjs` 步骤(官方 actions 不变);未改 `src/`/诊断码/依赖/版本(仍 v1.27.2)/known-defects/support matrix/coverage baseline/bench/README 三语主套件计数(2878/§164)/`tests/run.mjs`。
- **验证**：`node tests/mcp_test.mjs` **103 通过 / 0 失败**(约 7s)；`node tests/docs_check.mjs` **30/30**；`node tests/known_defects.mjs` 15 items ✓；`node tests/coverage_gate_test.mjs` **49/49**；PyYAML 解析 `.github/workflows/ci.yml` 通过；`node --check bin/ming-mcp.js` / `tests/mcp_test.mjs` 通过；`git diff --check` 干净；AGENTS 160 行 / quickref 400 行(docs_check 预算门禁)；未改 `src/` 与 `tests/run.mjs`,未跑全量 `tests/run.mjs`(无共享运行时/主套件改动)；未 push。

### v1.27.3（P2-1b-4）: `ming api`/`explain` 的 std 表改从 `stdmeta.js` 取（输出字节不变;总 2869）

- **改动（零行为改动、无循环导入/TDZ）**：`src/stdmeta.js` 重导出 `STD_MODULES`（`export { STD_MODULES };`，与 `src/checker.js` 表同一对象引用；仍静态 `import { typeStr, STD_MODULES } from './checker.js'`，`checker.js` 不反向导入 `stdmeta`）；`bin/ming.js` `cmdApi` 去掉函数体内直接 `import('../src/checker.js')`，改由 `lazyStdmeta()` 取 `{ STD_MODULES }`；`src/explain.js` 的 `STD_MODULES` 导入由 `checker.js` 改为 `stdmeta.js`（`BUILTIN_FNS` 仍来自 `checker.js`；导入仍两行，可覆盖行数不变）。`src/doc.js` 未触碰（§162.7 非耦合断言保持）；`src/lsp.js` 等其余消费者保持原样（P2-1 原文 “ming doc” 口径经复核指 `ming api`/`explain`）。零新字段/键泄漏、零诊断码/版本变化。
- **测试**：仅原地加强 §162（保持 7 条/总 2869，无新增节，既有断言未弱化）：v162.1 断言 `stdmeta.STD_MODULES === checker.STD_MODULES` 同一对象；v162.6 静态锁定 `cmdApi` 经 `lazyStdmeta()` 取表且函数体内无 `checker.js` import；v162.7 静态锁定 `explain.js` 从 `stdmeta.js` 导入 `STD_MODULES`、`BUILTIN_FNS` 仍来自 `checker.js`、`stdmeta.js` 从 `checker.js` 导入并重导出 `STD_MODULES`。
- **逐字节快照**：改前/改后 4 份 `ming api` 输出（`api --json` `bb662695…` / `api std.net --json` `a49e306e…` / `api net http_get --json` `41283d47…` / `api net` 人读 `554cd2ad…`）与 5 个 `explainAt` 样本 JSON（`522f4e71…`）sha256 全部相同；`stdmeta-first`/`checker-first`/`explain-first` 子进程导入序均无 TDZ。
- **文档与验证**：`docs/improvement-plan.md` P2-1 状态注记追加 P2-1b-4；未改 `AGENTS.md`（160 行）/`docs/quickref.md`（400 行）/版本（仍 v1.27.2）/workflows/package.json/known-defects/support matrix/coverage baseline/bench/诊断码。`node tests/run.mjs --parallel` **2869 通过 / 0 失败**（8 组 exit 0，§162 `pass=7 fail=0`，墙钟 763.9s）；`node tests/fuzz.mjs --seed 44044 --count 40` 0 分歧；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 items ✓；`node tests/coverage_gate_test.mjs` 49/49；`node --check` 触碰 JS 通过；`git diff --check` 干净；未 push。覆盖率算术（未重跑 22 分钟插桩全量）：`src/explain.js` 可覆盖行 501→501（导入仍 2 行）→ 行 483/501=96.4% / 函数 38/42=90.5% 不变；`src/stdmeta.js` 基线 15/273（5.5%），P2-1a 后预计 40/346，本轮 +1 顶层未覆盖行（`export { STD_MODULES };`）→ 预计 40/347≈11.53% > 5.49%（门槛需 ≥ 15×347/273≈19.07；函数 5/5 不变），无退化；无新 `src/*.js`、无新 JS 函数。

### v1.27.3（P2-3b）: exec allow 精确 argv 模板（总 2878）

- **语义（additive；维护者裁决 P2-3b）**：`exec(allow = [...])` 条目两形态——无 ASCII 空白 = legacy 基名精确匹配（参数不限，旧消息/行为逐字节不变）；含 ASCII 空白（空格/`\t`/`\r`/`\n`/`\f`/`\v`）= 精确 argv 模板：按 ASCII 空白切分（首尾修剪/连续折叠，无引号/转义/通配），argv[0] 基名须等于首 token 基名且其余参数个数相等、逐项相等；含空白条目仅模板匹配；条目间 OR；空串/纯空白条目永不匹配（fail-closed）；参数含空白不能由模板表达（登记边界）。`src/interp.js` `execEntryAllows`/`execTemplateTokens` 单点强制；`src/checker.js` `execParamCovers`（M3055：legacy 基名条目覆盖同命令模板，模板仅逐字相同或被 legacy 覆盖，不反向；空/纯空白保守；消息格式不变、hint 说明模板）；`src/diag.js` M3057/M2008 hint 与 `docs/diagnostics.md` 行同步（M3057 hint 逐字节）；无新 M 码/无 parser-AST-wire 改动/C 仍 C1 拒绝/无隐藏 env 策略；threat-model §4.5、quickref §7、capabilities、SKILL、improvement-plan 同步。
- **验证**：§164 v164.19–27（9 条：legacy 消息逐字节、模板允许/拒绝、argv0 前缀子串、模板 legacy 交互、空/纯空白、M3055 矩阵、spawn 穿透、AOT wire；VM/tree 逐例一致）；总 2869→2878；`node tests/fuzz.mjs --seed 44044 --count 40` 0 分歧；docs_check 30/30；known_defects 15 ✓；coverage_gate 49/49。

### v1.27.3（P2-3c）: 非参数化效果「无界设计」明文 + M2008 锁定测试（总 2869）

- **文档**：`docs/threat-model.md` §4.5 新增逐效果授权粒度总表（参数化形态**仅** `fs` 位置路径模式 / `net` 键名 `host`+`scheme` / `exec` 键名 `allow`（`proc` 域参数化拼写）；`io`/`time`/`env`/`rand`/`crypto`/`sync`/`eval`/`ffi`/`unsafe`/`asm`/`async`/`host` 与裸 `proc`/`exec` 为整体能力**显式无界**）；非参数化效果带参（位置或键名）及形态错配（`net("...")` 位置、`fs(host = ...)` 键名）一律 **M2008[invalid-effect-param]** 拒绝；**`env("KEY")` 键级 allowlist 未实现，登记独立 ADR 候选**；§7 修订行。`docs/diagnostics.md` M2008 文案去陈旧（原"MVP 仅 fs 支持参数,net/exec 为登记候选"）。`GUIDE.md` §14 效果集补 `async`/`host` 并加无界设计 bullet；`docs/quickref.md` §7 加 1 行（400 行 ≤ 预算）；`docs/improvement-plan.md` P2-3 状态注记；`skills/ming/SKILL.md` 同步一句。
- **测试**：§164 追加 v164.17（15 个效果位置带参：`io/time/net/sync/proc/env/rand/crypto/ffi/unsafe/eval/asm/exec/async/host` 与 14 个效果键名带参：上述非 `net`/`exec` 去 `fs` 加 `fs`，逐项 `ming check --json --no-cache` exit 1、恰 1 条 M2008[invalid-effect-param] error 且消息逐字）与 v164.18（正例：裸 `with env, time`、全 15 裸效果、裸 `exec` 均 exit 0/ok:true/零诊断；`fs("data/**")`/`fs("data/x.csv")`/`net(host = "...", scheme = "...")`/`exec(allow = ["git", "make"])`/`exec(allow = [])` 均接受）；不出新 § 分节。
- **计数与边界**：`README` 三语/`AGENTS.md` §3 2867→2869（§1..§164，163 节；AGENTS 160 行）；未改 `src/`/诊断码/版本（仍 v1.27.2）/workflows/package.json/known-defects/support matrix/coverage baseline/bench。
- **验证**：`node tests/run.mjs --parallel` **2869 通过 / 0 失败**（8 组 exit 0，§164 `pass=18 fail=0`，墙钟 730.5s）；`node tests/fuzz.mjs --seed 44044 --count 40` 0 分歧（C 腿 7、wasm 真实执行 24）；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 items ✓；`node tests/coverage_gate_test.mjs` 49/49；`git diff --check` 干净；`AGENTS.md` 160 行；`docs/quickref.md` 400 行；未 push。

### v1.27.3（P2-3e）: C net 授权门 parity（userinfo fail-closed / 主机方案大小写;总 2867）

- **`src/cbackend.js`**：`ming_net_url_host` 严格镜像 interp `urlHostOf`——authority = `://` 后至首个 `/`、`?`、`#`；authority 含 `@` userinfo → 解析失败 fail-closed；无 `@` 时首个 `:` 前为 host，端口不进授权；无 `://` 或 host 为空 fail-closed。`ming_net_authorize` host/scheme 比较改 ASCII 大小写不敏感（`ming_net_ci_eq`，对齐 interp `netGate` `toLowerCase`；M3056 消息形态不变、首行逐字对齐 interp）。`ming_net_get` scheme 判定改大小写不敏感（`ming_net_scheme_is`，`HTTP://` 实走请求而非"仅支持 http://" Err）。保留 C net 既有能力边界（无重定向跟随/TLS/代理，ADR-025）。
- **测试**：§164 追加 v164.15（userinfo `@` fail-closed：`127.0.0.1:80@localhost`/`127.0.0.1@localhost`/`user:pass@localhost` VM/tree/C 三腿 M3056 解析失败首行逐字，C 产物含 `ming_net_ci_eq`）与 v164.16（host/scheme 大小写不敏感双向允许 + `HTTP://` 连接路径 + 混合大小写越权/前缀不匹配仍 M3056；C gcc 门控优雅跳过）。
- **文档同步**：`src/diag.js` M3056 hint 与 `docs/diagnostics.md` M3056 文案去陈旧（原"scheme 不大小写归一"/"userinfo 切片不匹配"与实现不符）；`docs/adr-025-c-net-emission.md` §2.2 修订注记；`docs/threat-model.md` §4.5/§7；`docs/improvement-plan.md` P2-3 状态；`README` 三语/`AGENTS.md` §3（2867 项/§1..§164，160 行）。未新增诊断码、未 bump 版本、known-defects 仍 15、未改 workflows/package.json/support matrix/coverage baseline/bench。
- **验证**：`node tests/run.mjs --parallel` **2867 通过 / 0 失败**（8 组 exit 0，§164 `pass=16 fail=0`，墙钟 724.7s）；C 腿实跑 gcc 16.2.0（`C:/w64devkit/bin/gcc.exe`，`u_userinfo` run=101、`u_hostcase` run=0、`u_httpup` run=0 含"连接失败"）；`node tests/fuzz.mjs --seed 44044 --count 40` 0 分歧（C 腿 7、wasm 真实执行 24）；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 items ✓；`node tests/coverage_gate_test.mjs` 49/49；`node --check` 触碰 JS 通过；`git diff --check` 干净；`AGENTS.md` 160 行；未 push。覆盖率算术：`src/cbackend.js` 新增 35 可覆盖行(全在已执行 `emitC` 内) → `(3418+35)/(3468+35)=3453/3503≈98.57%`，函数 79/81 不变；`src/diag.js` 可覆盖行 196 不变（新增 2 行为注释）→ 64/196≈32.65% 不变；无新 `src/*.js`、无新 JS 函数。

### v1.27.3（P2-3a）:fs 授权路径词法规范化（安全修复;总 2865，评审修复后）

- **`src/checker.js`**：新增导出 `fsNormPath`/`fsPatternOf`/`fsPatternMatch`（单一事实来源）：`\`≡`/`、重复分隔符折叠、`.` 丢弃、`..` 回退前段、相对保留前导 `..`、绝对/盘符 `X:/`/UNC `//server/share` 根处钳制、win32 仅 ASCII 小写折叠（POSIX 大小写敏感）、NUL/非字符串/空 base/归一后含 `*`/`?` fail-closed；目录模式 `dir/`/`dir/**` 含目录自身，`/*` 仍仅直接子项且不含目录自身；`fsParamCovers` 改为归一后集合语义（exact/dir/child），诊断仍用原始模式文本。**`src/interp.js`**：`fsPatternMatch` 保留为帧匹配入口并委托 checker 导出（17 fs 内建同一点 `fsGate`；消息零改动）。**`src/cbackend.js`**：参数化 fs 授权运行时新增 `ming_fs_norm`/`ming_fs_base_ok`/`ming_fs_match` 三腿镜像（`#ifdef _WIN32` 小写折叠；仅 `fsAuthTables.size > 0` 发射，裸 fs/非参数化 C 产物逐字节不变）；`ming_fs_authorize` 消息不变。
- **安全修复例外登记（`docs/stability-contract.md` §4.2）**：最小复现 = `with io, fs("data/") { std.fs.read_file("data/../secret.txt") }`/`data/.\..\secret.txt`（修复前 exit 0 读到授权外文件，修复后 M3054 exit 101）；**零校准审计**：§123 仅 `v123.89`（旧字面前缀下 `is_dir("d")`/`exists("d")` 期望 M3054）按目录自匹配显式重校准为允许并打印 `true`（行为变化理由已写入测试名与注释），其余 §123 断言/消息逐字未改；新增 §164 10 条（`tests/sections/sec-164.mjs`，manifest 组1）锁纯函数矩阵/运行时逃逸拒绝/授权内归一/目录自匹配/静态 M3055 归一/win32 大小写平台守卫/裸 fs 零变化锚/C 腿逃逸与归一正例（gcc 门控）/AOT 产物。符号链接/junction/8.3 短名/P2-3a2 未做，threat-model §4.5 与 plan §33 登记；未新增诊断码/语法/AOT wire 变更/版本 bump。
- **文档同步**：`docs/threat-model.md` §2.1/§3/§4.5/§5/§7；`docs/diagnostics.md` M2008/M3054/M3055 + `src/diag.js` hints；`docs/capabilities.md` 参数化行；`docs/quickref.md`（≤400 行）；`skills/ming/SKILL.md`；`docs/plan.md` §33 + N-3；`docs/improvement-plan.md` P2-3 状态；`README` 三语/`AGENTS.md` §3（2865 项/§1..§164，160 行）；`tests/run.mjs` 头布局注记。
- **复核修复（2026-12-27，首轮评审 Critical 1 + Important 2/3 + Minors）**：① **前导 `..` 向上逃逸**：`fsInDir`/`fsDirectChild`（`src/checker.js` 导出，interp/C 同规则）拒绝余段 `..` 或 `../...`——`fs("../")` 只覆盖 `../x` 不覆盖 `../../x`，`fs("../*")` 不覆盖 `../..`；`fsParamCovers` 同步（`fs("../")` 不覆盖 `fs("../../")`/`fs("../../secret.txt")`）；§164 v164.11（树/VM/C 逃逸拒绝 + 正例）与 v164.12（M3055）。② **C 模式 NUL fail-closed**：`cstr` 转义 `\000`；授权表新增 `fs_auth_*_len[]`（`sizeof("...") - 1` 显式字节长度），`ming_fs_match` 接收长度并在内嵌 NUL fail-closed（`fs("data/\0")`/`fs("data/\0secret")` 不再截断成 `data/` 授权）；C 消息打印含 NUL 模式受 stdio 限制仅显示截断（判定不截断）；§164 v164.13。③ **UNC 冒号前缀与 JS 对齐**：`fsNormPath` 显式 `driveRel` 仅盘符相对 `X:foo` 无分隔连接，UNC `//server/C:`/`//?/C:`/`\\\\.\\C:\\` 始终以 `/` 连接；C 同结果；§164 v164.1/v164.14。④ **C 腿补测**：混合分隔符逃逸、win32 折叠分支、UNC 冒号前缀（v164.14，gcc 门控）。⑤ **文档诚实化**：threat-model §4.5 登记 POSIX 字面反斜杠别名残余与模式后缀仅认原始 `/`（`fs("data\\")` = 精确 `data`）；diag/docs 同步。§164 10→14 条，总 2861→2865；§123 不变（v123.89 目录自匹配保留）；未新增诊断码/版本 bump；known-defects 仍 15。

### v1.27.3（P2-1b-2）:interp 授权参数表改由 STD_SURFACE.auth 单源派生（零行为改动;总 2851）

- **`src/interp.js`**：`FS_PATH_ARGS`/`NET_URL_ARGS` 由字面量表改为引用 `src/stdmeta.js` `STD_SURFACE.auth.fs.args`/`STD_SURFACE.auth.net.args`（导出名/值/引用同一对象；`STD_SURFACE.auth` 值未改）；`execGate` 的 argv0 实参位改为取自 `STD_SURFACE.auth.proc.args.exec`（当前 0，`fnName !== 'exec'` 守卫与 M3057 消息逐字不变）；`fsGate`/`netGate` 回退与 worker 3xx 复核路径不变。新增静态导入 `interp → stdmeta → checker` 为有向无环（checker 不导入 interp/stdmeta），`interp-first`/`stdmeta-first` 导入序均无 TDZ。零行为改动、零诊断码变化；`callStd` 142 case 与 `stdFunctionInfo`/wasm/C 表未改（`src/stdmeta.js` 仅更新 `STD_SURFACE` 注释，P2-1b-1/3/4 未做）。
- **dist runtime 打包**：`bin/ming.js` 的 `dist/runtime` 复制清单加入 `stdmeta.js`（`interp.js` 已静态 import 它，防 `ming build` dist source 模式 `ERR_MODULE_NOT_FOUND`）；不改运行时语义。
- **测试**：仅加强 §162 v162.3（保持 7 条/总 2851，无新增节）：断言 `FS_PATH_ARGS === STD_SURFACE.auth.fs.args`、`NET_URL_ARGS === STD_SURFACE.auth.net.args`；静态检查 interp 导入 stdmeta 且无字面表、`execGate` 取 metadata 实参位、stdmeta/checker 无回边 interp；两个一次性子进程导入序探针（interp-first/stdmeta-first）；3 个 M3054/M3056/M3057 运行时探针不变。
- **文档与验证**：`docs/improvement-plan.md` P2-1 状态注记追加 P2-1b-2；未改 package.json/版本（仍 v1.27.2）/workflows/known-defects/support matrix/coverage baseline/bench/诊断码。`node tests/run.mjs --parallel` **2851 通过 / 0 失败**（8 组 exit 0，§162 `pass=7 fail=0`，墙钟 702.6s）；`node tests/fuzz.mjs --seed 44044 --count 40` 0 分歧（C 腿 7、wasm 真实执行 24）；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 items ✓；`node tests/coverage_gate_test.mjs` 49/49；`ming api` 4 份快照前后 sha256 逐字节相同；`node --check` 触碰 JS 通过；`git diff --check` 干净；`AGENTS.md` 160 行；未 push。

### v1.27.3（P2-1a）:std 语义元数据单源视图 + §162 表面一致性守卫（增量、零行为改动;总 2851）

- **`src/stdmeta.js` 增量视图（不改 `STD_META`/`STD_MODULE_DESC`/`STD_SIG_OVERRIDES`/渲染函数）**：新增 `STD_SURFACE`（schema `ming-std-surface/1`）：`auth`（`fs` 17 函数路径实参位+`fs` 域 / `net` 3 个 http 入口 URL 实参位+`net`/`net-scheme` 域 / `proc.exec` argv0 实参位 0 + `exec` 域，含 effect/domains/argKind/args）；`wasm.imports`（22 个纯 f64 math，对齐 `wasm.js MATH_IMPORTS` 顺序/集合）；`c`（`mathSafe` 6 / `fs` 16 名→arity / `net` http_get 1 / `mem` alloc/free 2）；`mut: false`（当前无 std 函数项带 `mut`/`mutParams`；`std.mem.free` 的 `Ptr[mut u8]` 属类型层指针可变性，不是 mut 方法/形参）；新增 `stdFunctionInfo(mod, name)` 返回 `{effects, mut, auth, wasm, c}`（effects 仍派生自 `STD_MODULES`/`effectsOf`；auth `{domain, args}` 仅授权参与函数，其余 null；c `null` 或 `{kind, requires}`）；未知函数返回 null。导入 `STD_MODULES`（仅值引用，无反向导入，无循环）。**已知表面事实（本任务不修复）**：`std.math` 26 个中 wasm 支持 22 个，`min/max/pi/e` 无 wasm 导入路径（`wasm===false`）；C 发射 25 个（mathSafe 6 + fs 16 + net http_get 1 + mem 2），排除 `fs.metadata`/`net.serve`/`net.http_request`/`net.http_request_opts`/`proc.exec`；`wasm`/`c` 旗标仅表示“引擎存在该函数的导入/发射路径”，不等于任意使用它的整函数可编译（形态/效果旗标仍由 `wasm.js analyze` / `cbackend.js emitC` 判定）。
- **引擎零行为改动**：仅对既有表加 `export ` 前缀——`src/interp.js` `FS_PATH_ARGS`/`NET_URL_ARGS`，`src/cbackend.js` `MATH_SAFE`/`FS_SIGS`/`NET_SIGS`（零新行/零新函数/零逻辑改动）；`src/wasm.js` 未改（保持零导入独立）。
- **新增 §162（`tests/sections/sec-162.mjs`，`v162.1–v162.7` 共 7 条；`tests/sections/manifest.json` 追加至实测最轻的组1；总 2844→2851，分节 §1..§162）**：v162.1 表面完备（24 模块/142 函数动态推导：schema/auth/c/mut、DESC/META/OVERRIDE 对应、每函数 `stdFunctionInfo` 形状/effects 派生/mut=false/未知 null、`STD_MODULES` 无 mut 键）；v162.2 interp `callStd` switch 静态锁（142 case 标签与 `STD_MODULES` 集合相等，缺/多/重=0）；v162.3 授权面（`auth.fs/net` 深等于 interp 导出表、proc.exec=0、域键∈checker 域、实参位合法、accessor auth 一致；3 个运行时探针：`fs.copy_file` 第 2 参越权 → M3054、`net.http_request` URL 第 1 参 → M3056、`proc.exec` argv0 → M3057，均 exit 101 且门禁先于 I/O）；v162.4 wasm 导入面（`STD_SURFACE.wasm.imports == MATH_IMPORTS` 22 个纯 f64 math；差集 `min/max/pi/e` wasm=false 记录为事实）；v162.5 C 发射面（`MATH_SAFE`/`FS_SIGS`/`NET_SIGS`/mem 名称/arity 对齐 `STD_MODULES`；accessor c 恰 25 个且 requires 旗标正确；排除项记录为事实）；v162.6 `ming api` 形状不变/无泄漏（list/模块/单函数 JSON 键集合精确、signature/effects/panics/cost 与源一致；人读无新字段 token）；v162.7 `explain` 同源（`std.net.http_get` 与纯 `std.json.parse` 的 signature/effects/panics/cost 与 stdmeta/accessor 一致、键集合不变；`src/doc.js` 不引用 stdmeta）。
- **文档同步**：`README.md`/`README.en.md`/`README.plain.md`/`AGENTS.md` §3 计数 2851/§1–§162（AGENTS 维持 160 行；§10 状态行追加 P2-1a 未发布注记）；`tests/run.mjs` 文件头组布局/依赖审计注记；`docs/improvement-plan.md` P2-1 状态注记 + 新增 § 固定动作更新为 `tests/sections/`+`manifest.json`（P1-1a/b 后口径）；`docs/plan.md` §33 P2-1a 完成记录。未改 workflows/package.json/known-defects/support matrix/coverage baseline/bench 快照/版本（仍 v1.27.2）/诊断码；`docs_check` 保持 30/30。
- **`ming api` 逐字节不变**：改前/改后各抓 4 份输出（`node bin/ming.js api --json` → sha256 `bb662695…`；`api std.net --json` → `a49e306e…`；`api std.net http_get --json` → `41283d47…`；`api net` 人读 → `554cd2ad…`），`diff -q` 全部 IDENTICAL。
- **覆盖率棘轮算术（未重跑 22 分钟插桩全量）**：`src/stdmeta.js` 基线行 15/273（5.5%）/函数 4/4（100%）；新增可覆盖行 73（顶层 `STD_SURFACE` 48 行计入分母不计覆盖 + `stdFunctionInfo` 25 行被 §162 全量调用覆盖）→ 预计 **40/346（11.6%）**，函数 **5/5**（新函数被调用）；门槛需新增覆盖行 C ≥ 15×73/273 ≈ 4.01，实际 C=25 → 无退化；`src/interp.js`/`src/cbackend.js` 仅 `export ` 前缀，行/函数总数不变；无新 `src/*.js`。
- **验证**：`node tests/run.mjs --parallel` 全量 **2851 通过 / 0 失败**（8 组 exit 0，§162 7/7，墙钟 699.4s，组1 含 §162 为 502.9s）；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 items ✓；`node tests/coverage_gate_test.mjs` 49/49；`node --check` 触碰 JS 通过；`git diff --check` 干净；`AGENTS.md` 160 行。

### v1.27.3（P1-1a）:拆分 tests/run.mjs 为 sections 清单 + 入口编排（行为不变;总 2844）

- **结构拆分（行为保持）**：`tests/run.mjs` 的 §1..§161 正文按原字节抽到 `tests/sections/sec-<节>.mjs`（161 文件；紧随 `secBegin` 的 125 个标准分节头随节归属，按清单顺序拼接与原文逐字节一致，仅 §60.38/§159.3 两行读取源改为助手调用、断言逐字未改）；`tests/sections/manifest.json`（schema `ming-sections/1`）为有序分节 + 每节 `group` 映射的单一事实来源（保留原 4 组 38/16/33/74 成员与 `--groups` 输出逐字节不变）；新增 `tests/sections/source.mjs`（零依赖助手 `readManifest`/`readCombinedRunSource`）。`tests/run.mjs` 保留入口/序言（导入、helpers、计时、编排器、`driveOnce`）/尾段（总计与退出码）：并行与 `--groups` 按清单拼装 `tests/.par-child-*` 子文件；默认串行同样拼装 `tests/.par-child-<pid>-serial.mjs` 并以 `--serial-child` 标记运行（stdio 继承、`PAR_CHILD=false` 不发射 `@@SEC`、退出码透传、退出即删）；清单校验具名 exit 2（缺清单/坏 JSON/非法 schema/重复 label/非法 file 或 group/缺分节文件/分节文件必须恰好含 1 行列 0 `secBegin('<节>');`/存在未登记 `sec-*.mjs`）。`tests/known_defects.mjs` 保留 `tests/run.mjs` 含 `secBegin` 时的优先读取（§159.2 迷你夹具走原路径），真实仓库无 `secBegin` 时按清单拼接分节源码；`AGENTS.md` §5 并行化规则与 `CONTRIBUTING.md` 新增分节同步规则指向 manifest；`docs/improvement-plan.md` P1-1 状态注记。未改 `src/`、诊断码、依赖、断言、§ 编号、检查数（仍 2844）与 CI 工作流；未 bump 版本（仍 v1.27.2）。
- **验证**：`node tests/run.mjs --groups` 与拆分前逐字节一致（4 组 / 161 节 / 38-16-33-74）；`node tests/run.mjs --parallel` 全量 2844 通过 / 0 失败；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 items ✓；`node --check tests/run.mjs`；`git diff --check`；`AGENTS.md` 160 行。

### v1.27.3（P1-1b）:分节分组重均衡为 8 组 + 默认并发按 CPU 上限（墙钟 1112.9s → 780.1s;总 2844）

- **manifest 重均衡（零断言改动；8 组）**：以 2026-12-27 `node tests/run.mjs --parallel` 实测逐节耗时（161 节总和 2725.5s / 基线墙钟 1112.9s）按 LPT 重分 `tests/sections/manifest.json` 的 `group` 为 **8 组**（组1 = §5 载体；组2 = 缓存串行 lane：§61/§76/§77/§104/§138 同组串行——§61/§76 清/删 `.ming-cache/tools`，§77/§104/§138 断言命中连续性，其余组不得并发触碰；组3 = 固定端口 lane §66/§68/§111 同组串行；组5 = §1+§6 同组；其余按 LPT 均衡；组内顺序仍 = 清单源文件顺序；基线负载 324.9–347.9s/组）；`--groups` 现报 `8 组 / 161 节`；新增默认并发 `min(组数, 可用 CPU 数)`（`--jobs N` 语义/校验不变：上限 N、等号/缺值/非正整数 exit 2；默认值仅 `--groups` 展示与 `--parallel` 生效）。
- **并行稳健性（仅夹具/超时守卫；断言逐字不变）**：§150 helper `http.createServer` 设 `keepAliveTimeout=0`（并行负载下父进程 `fetch` 间隔 > Node 默认 5s 会触发 undici 复用已关闭空闲连接 ECONNRESET；仅测试夹具关闭空闲回收计时）；§61/§63 调用 `tests/bench.mjs`（单跑 ~110s）的 `spawnSync` 超时守卫 300000→600000ms（并行下可拉长 >300s，原 5min 会误杀 bench；断言/内容不变）。P1-1b 审查修复（manifest-only 再分组）：把缓存清/删/命中连续性五节收拢到同一串行组（恢复拆分前 4 组布局的串行契约），未改任何分节断言；其余分节正文（含全部断言）未改。
- **验证**：`node tests/run.mjs --parallel` 全量 **2844 通过 / 0 失败**（8 组 exit 0，逐节计数与 §1..§161 不变），墙钟 **780.1s**（同机基线 1112.9s，-29.9%；组耗时 542.5–779.4s）；`node tests/run.mjs --groups` = `8 组 / 161 节 / --jobs 8` 逐组 `node --check` OK；`--groups --jobs 2` 展示 `--jobs 2`，`--jobs=2`/`--jobs 0` 具名 exit 2；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 items ✓；`node tests/coverage_gate_test.mjs` 49/49；`node --check tests/run.mjs`；`git diff --check`；`AGENTS.md` 160 行。**验收修订与实测边界**：本地 16 核 ≤330s 目标在本次环境未达成——实测该环境并行吞吐饱和于 ~4–5 核（16 逻辑 CPU 可见但 12 组试跑墙钟 704.9s 且出现 2 处 bench 5min 超时 + §150 keepalive ECONNRESET，已回退/修复到 8 组）；最终 8 组实测 780.1s（组1 仅 542.5s 为余量，其余 745.6–779.4s；该环境为共享/受限 CPU，进程 spawn 吞吐上限 ~23–26/s）。8 组按基线 LPT 单线程估时 324.9–347.9s/组（无过订阅的 16 核实机预计 ~348s，仍略高于 330s，因 8 组下界 sum/8=340.7s）。CI 2–4 vCPU 修订目标 ≤700–750s：默认并发 = min(8,4)=4 时 8 组为 2 波（LPT 组均约 340.7s × 2 ≈ 682s + 开销），保持 30m timeout 不变；CI ≤360s 不在 P1-1b 范围（需另立 sharding）。

### v1.27.3（P1-D）:性能趋势 — perf JSON 产物 + perf_trend 相对阈值脚本 + CI perf-trend artifact(总 2844)

- **`scripts/perf_trend.mjs`（零依赖 ESM）**：`node scripts/perf_trend.mjs <current.json> [baseline.json] [--threshold <pct=20>] [--warn-only] [--json] [--self-test] [--help]`；默认 baseline=`tests/perf.baseline.json`（按脚本位置推导，与 cwd 无关）。**形状兼容**：`ming perf --json` 输出为 `{date,node,ming,quick,metrics:{...},limits,gate}`（无 `schema`，`metrics` 在顶层，与 `tests/perf.baseline.json` 的 `metrics` 同构；后者多 `schema:"ming-perf-baseline-v1"` 与 `budgets/limits`），脚本统一从顶层 `metrics` 取数（兼容 `current.metrics`/`baseline.metrics` 包装与扁平顶层数值 metric 对象）；`schema` 字段若存在必须为 `ming-perf-baseline-v1`，否则 exit 2。**判定**：对两份 metric 键并集排序，共有有限数值且 base>0 时 `deltaPct=(current-base)/base*100`（展示两位小数，比较用原始值；严格 `>threshold` 才算退化）；base 缺失/非数值/`<=0` 或 current 缺失/非有限 → `skip` 并带 `reason`（`baseline-missing`/`baseline-non-numeric`/`baseline-non-positive`/`current-missing`/`current-non-numeric`）；输出表格或 `--json`（schema `ming-perf-trend-v1`，仅 stdout 一个 JSON；每项 base/current/deltaPct/status+summary+regressions+exitCode）。**退出码**：0=无退化（`--warn-only` 下有退化仍 exit 0 且打印 WARN/`status:"regress"`）；1=存在退化且非 `--warn-only`；2=参数错误/文件缺失/坏 JSON/schema 不符/无 metrics（stderr 具名）。`--self-test` 为内置正负例自检（临时文件、不改仓库，30 条）。
- **CI `perf-trend` job**：`.github/workflows/ci.yml` 新增非 schedule 的独立 job（ubuntu-latest + Node 22，timeout 15m）：`node scripts/perf_trend.mjs --self-test` → `node bin/ming.js perf --quick --json > perf-current.json`（不带 `--gate`）→ `node scripts/perf_trend.mjs perf-current.json tests/perf.baseline.json --threshold 20 --warn-only --json > perf-trend.json`；官方 `actions/upload-artifact@v4` 上传 `perf-current.json` 与 `perf-trend.json`（artifact `perf-trend-<run_id>`，保留 7 天）。跨机/跨 Node 相对差异仅 WARN 不阻断 CI（真实阈值由同机默认 FAIL 模式使用）；脚本自检失败、perf 采集失败或坏数据仍使 job 失败。原 `test` job 的绝对上限门禁 `ming perf --quick --gate --limit-*` 保持不变，其它 job 未动。
- **文档同步**：`docs/threat-model.md` §4.6/§7；`docs/bench-vs-baselines.md` §9 加指向说明（不改历史数据、不刷新 bench 快照）；`docs/improvement-plan.md` P1-6 状态注记。未改 `src/` 行为/诊断码/依赖/`tests/run.mjs`/`tests/perf.baseline.json`，未 bump 版本（仍 v1.27.2）。

### v1.27.3（P1-C）:覆盖率基线刷新 + 棘轮门禁 + CI coverage job(总 2844)

- **`tests/coverage.mjs` 并行插桩（默认 `--parallel`；`--serial` 保留旧口径）**：插桩运行由串行 `node tests/run.mjs` 改为 `node tests/run.mjs --parallel`（分节分组子进程继承 `NODE_V8_COVERAGE`，每个子进程各写 coverage JSON；阶段 2 仍按同脚本并集/最大计数合并，口径不变）；`meta` 增 `runMode`（`parallel`/`serial`）与 `platform`（`process.platform`）；`runSummary` 只从 stdout 取整行总计（`^N 通过,M 失败$` 最后一条，避免误取组状态行）；`RUN_TIMEOUT_MS=40m`（低于 CI job 50m，留聚合/上传余量）。实测全量 2844 项 `--parallel` 插桩 **21.8 分钟**（win32 Node v24.11；串行预计超时，仅兼容）。
- **v1.27.2 真实全量基线**：`tests/coverage.baseline.json`（schema `ming-coverage-baseline/1`，`version: "1.27.2"`，`platform: "win32"`，`node: "v24.11.0"`，逐 `src/*.js` 行/函数 covered/total/pct 与合计，数字来自一次成功完成的 `node tests/coverage.mjs --json` 实测）；`docs/coverage-baseline.md` 顶部状态改为 `状态：当前全量基线（v1.27.2，2026-12-27）` 并新增 `## v1.27.2 全表`；旧 v0.96/v0.84 等仍为历史快照。
- **`tests/coverage_gate.mjs` 棘轮门禁（零依赖）**：`node tests/coverage_gate.mjs <current.json> [baseline.json] [--json] [--write-baseline]`；逐文件用 `covered/total` 精确有理数比较行/函数覆盖率（不受 pct 四舍五入影响）；**环境身份校验（不设覆盖率容差）**：current `platform` ≠ baseline `platform` 或 Node 主版本不同 → `ENV_MISMATCH` exit 1（提示 `--write-baseline` 在匹配环境刷新）；任一基线文件在当前缺失、任一行/函数比率低于基线、当前或 `src/*.js` 出现基线未登记的新文件、基线缺失/损坏/schema 不符、当前结果非成功全量运行（`runExitCode!==0`/`runTimedOut!==false`/`error!==null` 或缺 `platform`）→ exit 1 且输出具名原因；输出展示基线/当前环境、`coverageJsonFiles`/`parseFailures`/`entrySkips`（`parseFailures` 为信息字段：被测试终止的辅助子进程可能留下截断 JSON，跳过并计数，不阻断）；通过 exit 0 并汇总文件数/最低行/最低函数文件。`tests/coverage_gate_test.mjs` 为独立自检（49 条；版本读自 `package.json`，纯函数用中性占位版本）。
- **CI `coverage` job**：`.github/workflows/ci.yml` 新增非 schedule 的 `coverage` job（**windows-latest + Node 24**，timeout 50m；与实测基线 win32/Node v24.11 同平台同主版本，内层上限 40m）：`node tests/coverage_gate_test.mjs` → `node tests/coverage.mjs --json > coverage-current.json`（bash shell 避免 Windows 重定向编码问题）→ `node tests/coverage_gate.mjs coverage-current.json tests/coverage.baseline.json`；官方 `upload-artifact@v4` 上传结果；纯 Node 不依赖 gcc，不改其它 job 逻辑。
- **文档同步**：`tests/docs_check.mjs` 第 12 项改为覆盖率基线二态断言（前 20 行含 `状态：当前全量基线（v<pkgVersion>` 或 `状态：历史快照`；`docs/bench-vs-baselines.md` 仍强制 `状态：历史快照`；仍只计 1 个 pass，docs_check 保持 30/30）；`docs/threat-model.md` §4.6/§7；`docs/improvement-plan.md` P1-2 状态注记；`docs/coverage-baseline.md` 增环境身份/parseFailures 说明/刷新流程与口径措辞订正（顶层代码计入分母但永不计为已覆盖）。未改 `src/` 行为/诊断码/依赖/`tests/run.mjs`，未 bump 版本（仍 v1.27.2）。
- **验证**：真实全量插桩 `node tests/coverage.mjs --json` 实测（win32 Node v24.11，默认 `--parallel`）：**2844 通过/0 失败**、退出码 0、`runTimedOut=false`、用时 **21.8 分钟**、coverage JSON 8858 个（解析失败 1 为被终止子进程的截断 JSON、跳过并计数，`entrySkips=0`）；基线 **30 文件 91.5%(27507/30052) 行 / 93.2%(1782/1912) 函数**。复核修复后（基线由保留的实测 fresh JSON 补 `platform: win32` 确定性重生成，数字逐字不变）：`node tests/coverage_gate.mjs <fresh> tests/coverage.baseline.json` → exit 0（输出环境 win32/v24.11.0 匹配 + parseFailures 1 信息）；负例（line 降 / func 降 / 缺文件 / 新文件 / 新 `src/*.js` / 坏 baseline JSON / 坏 schema / 平台不匹配 / Node 主版本不匹配）全部 exit 1 具名；`node tests/coverage_gate_test.mjs` **49/49**；`docs_check` 30/30；`known_defects` 15 items ✓；PyYAML `yaml.safe_load(ci.yml)` 通过（coverage job windows-latest/Node24/timeout 50）；`node --check` 四脚本通过；`git diff --check` 干净；`AGENTS.md` 160 行。

### v1.27.3（P1-B）:性质测试 §161 — fmt 幂等/诊断保留/解析往返/运行确定性(总 2844)

- **新增 §161（`tests/run.mjs`，`v161.1–v161.4` 共 4 条；登记 `PAR_GROUPS` 组 3；总 2840→2844，分节 §1..§161）**：语料 = 仓库确定性 `examples/*.ming`（25）+ `tools/*.ming`（20）共 45 文件；独立 `mkdtemp` 复制（保留 `examples/`、`tools/` 相对结构，仓库只读），副本首尾加空行（仅空白变更、不增删 token/注释）构造真实非规范输入。
  - **v161.1 语料 fmt 幂等/固定点**：原文件批量 `fmt --check` exit 0 全"已是规范格式"；45 个非规范副本逐文件 CLI `fmt`（dry-run）exit 0 且输出 == 仓库原文件 → 写回 → `fmt --check` exit 0"已是规范格式" → 再 `fmt` 无输出、文件逐字节不变（固定点；45/45 实际发生格式化归一）。
  - **v161.2 fmt 保留诊断**：同一语料目录格式化前后 `check <dir> --json --no-cache` 退出码相等、诊断 `{severity,code,message}` 多重集合与顺序稳定（忽略 file/line/col/span；语料含 2 条 W3102）；另有 4 个含诊断非规范夹具（M3002+W3101 / W3101 / M3029 / W3102+W3101；exit 1/0 均有）逐文件前后 `check --json` 同集合。
  - **v161.3 解析往返**：全语料 `verifyRoundTrip`（非规范原文→格式化结果 与 原文件→格式化结果）不抛 `FmtError`；进程内 `formatProgram` 与 CLI 输出逐字节一致（== 仓库原文件）；格式化输出再 `lex`/`parse` 零诊断且再格式化固定点。
  - **v161.4 运行确定性**：6 个确定性示例（hello/fib/closures/generics/shapes/traits；静态守卫确认无 time/rand/net/host/fs/proc/browser/serve/listen，仅 `with io`）三腿（`--tree`/`--no-wasm`/默认）各跑两次，stdout/stderr/exit 逐字节相同且跨腿一致（36 次运行）；hello 与 traits 的 `check --json --no-cache` 两次 stdout/stderr/exit 逐字节相同。
  - **延后**：P1-5 路线中"新 std 函数注册到差分生成器资产表"本轮不做（`tests/fuzz.mjs` 无资产表、未改动），留待 std 扩面时立表。
- **文档同步**：`README.md` 回归测试行（2844 项/§1–§161）、`README.en.md` 对应行、`README.plain.md` 自动测试行、`AGENTS.md` §3 套件行（维持 160 行）；`docs_check` 保持 30/30（无新增 docs_check 断言）。未改 `src/` 行为/诊断码/依赖/工作流，未 bump 版本（仍 v1.27.2）。
- **验证**：见 `node tests/run.mjs --parallel` 全量结果（§161 4/4，总 2844 通过/0 失败）；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 items ✓；`node tests/fuzz.mjs --seed 44044 --count 40` 0 分歧；`node --check tests/run.mjs`；`git diff --check`；`AGENTS.md` 160 行。

### v1.27.3（P1-A）:CI 硬化 — Node 24 矩阵 / typecheck job / nightly 随机种子(总 2840)

- **CI 矩阵（Node 24 + Node 18 EOL）**：`.github/workflows/ci.yml` `test` job `matrix.node: [18, 20, 22, 24]`（3 OS × 4 = 12 组合；Node 20/22/24 全量 `tests/run.mjs --parallel`）；保留 `include: node: 18, smoke: true` 仅冒烟级兼容信号（`docs_check` + check/run/test 语义抽样；不跑全量套件）；明确注释 Node 18 已于 2025-04 EOL，`engines.node >=18` 不动；文件头注释同步为 Node 18/20/22/24。
- **typecheck job**：ubuntu + Node 22（timeout 20m、仅非 schedule）先 `npm install --no-save --no-audit --no-fund --prefix .ming-cache/ts-tools typescript@5.9.3 @types/node@26.6.12`（git-ignored，不写 `package.json`，运行时零依赖），再跑 `node scripts/typecheck.mjs --tsc .ming-cache/ts-tools/node_modules/typescript/bin/tsc -- --typeRoots .ming-cache/ts-tools/node_modules/@types`（显式注入后实际运行 tsc、有错即失败，不跳过）。版本固定原因：`typescript@7.1.2`（latest）对现有非 strict tsconfig 报 13 个存量错误（`TS2810` new Promise() 缺 JSDoc ×3 + `TS2339` pool.mjs 对象属性 ×10）；`typescript@5.9.3` 实测 exit 0。
- **nightly 随机种子**：仅 schedule 触发的 `nightly` 保留固定三种子（44044/7/2026）×120 + proof_fuzz 300；新增 `nightly-random` job（ubuntu + Node 22，仅 schedule）用 bash `$RANDOM` 生成 6 位 seed 并 `echo "nightly random fuzz seed: $SEED"`（同时写 step summary）后跑 `node tests/fuzz.mjs --seed "$SEED" --count 120`；PR/push 的 `test` job 固定种子 44044×25 + proof_fuzz 100 不变。
- **文档同步**：`docs/threat-model.md` §3/§4.2/§4.6/§7（Node 18/20/22/24 与 EOL 口径、typecheck job、nightly 随机种子；§7 修订记录新增 2026-12-27 P1-A 行）。
- **验证**：本地固定版本安装后 `node .ming-cache/ts-tools/node_modules/typescript/bin/tsc --version` → `Version 5.9.3`；`node scripts/typecheck.mjs --tsc .ming-cache/ts-tools/node_modules/typescript/bin/tsc -- --typeRoots .ming-cache/ts-tools/node_modules/@types` → `[typecheck] using injected: ...` 且 exit 0；`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 items ✓；PyYAML `yaml.safe_load` 解析 ci.yml 通过；`git diff --check` 干净；`AGENTS.md` 160 行。未 bump 版本（仍 v1.27.2），未改 `tests/run.mjs`（总 2840）。

### v1.27.2(2026-12-27):P0 批次 — R2/#77 修复 + 已知缺陷台账 + 文档/治理门禁(总 2840)

- **正确性修复**：① **R2** Map 整数键类型保真（`__keyTy` 标签；`keys/values/items/debugStr/for-in` 整数键显示为整型并保留窄键位宽/符号；`Map[f64,*]` 整值键仍浮点；>2^53 大 i64 键精确；wire `kt` 使 AOT/spawn 跨边界保型；§158 11 条）；② **#77** 模块 const 初始化分配计费与 tree 对齐（编译期 owner 标记 `constBilling` + VM 首次 `OP.CONST` 物化重放到同一 `chargeAllocBytes` sink；`--max-alloc`/`--mem-report` 三腿同判；优化器守卫 + AOT additive；§160 12 条）。
- **台账与门禁**：新增 `docs/known-defects.json`（schema `ming-known-defects/1`，15 项）+ 校验器 `tests/known_defects.mjs`（§159 5 条；`docs_check` 第 10 项）；订正过期未修条目 #58（§90 v90.11/v90.12，v0.83 cc 残留收口）/ #93·#94（§115 v115.34–v115.40，v1.02.5）为已修回归锚；支持矩阵刷新 + 新鲜度断言（`docs_check` 第 11 项）；覆盖率/基准快照加 `状态：历史快照` 标注 + `docs/plan.md` 头部/§33 计划归位（第 12 项）；治理文件 `SECURITY.md`/`CONTRIBUTING.md`/`CHANGELOG.md` + `package.json` 元数据（第 13 项）；`docs_check` 26→30 项断言。
- **验证**：全量 `tests/run.mjs --parallel` **2840 通过 / 0 失败**（4 组 exit 0，160 节，§158 11/11、§159 5/5、§160 12/12）；`docs_check` 30/30；`known_defects` 15 items ✓；fuzz 44044/777/20261 ×40 0 分歧；proof_fuzz 100 例 0 误报；`verify-proof --json` ok:true；支持矩阵 105 格与 EXP 一致；`ming version` = `Ming v1.27.2`。

### 2026-12-27(v1.27.2):治理文件 SECURITY/CONTRIBUTING/CHANGELOG + package.json 元数据(docs_check 29→30;总 2840)

- **治理文件**：新建 `SECURITY.md`（支持版本 = 当前最新 minor、旧版不承诺修复；私密披露走 GitHub Security Advisories `https://github.com/coolinger2019-wq/aicode/security/advisories/new`，不杜撰邮箱；范围 `bin/`/`src/`/`scripts/`/`tools/` 与运行时；不承诺面指向 `docs/threat-model.md`；不承诺响应 SLA；致谢方式）、`CONTRIBUTING.md`（Node ≥18 推荐 20/22/24、零 npm 运行时依赖、C 腿可选 gcc/clang；本地回路 `check`/`docs_check`/`run.mjs --parallel`/`fuzz`；新增 § 的 `PAR_GROUPS`/README/AGENTS 同步规则指向 AGENTS §5/§7；提交/PR/独立审查约定；许可 `LICENSE` / `LicenseRef-MITNC-1.0`）、`CHANGELOG.md`（`## [Unreleased]` + `## [v1.27.1] - 2026-12-19`，摘要与 README 版本历史一致；更早版本指向 README 版本历史）。
- **package.json 元数据**：新增 `files`（`bin/` `src/` `tools/` `scripts/` `docs/` `examples/` `GUIDE.md` `README.md` `README.en.md` `README.plain.md` `LICENSE`）、`repository`、`homepage`、`bugs`、`keywords`；`license` 维持 `"SEE LICENSE IN LICENSE"`；不新增 `dependencies`/`devDependencies`；`engines.node >=18` 不变。
- **README 链接**：`README.md` 文档索引/社区与许可、`README.en.md` Documentation / Community & License 增 SECURITY / CONTRIBUTING / CHANGELOG 链接；`AGENTS.md` §3 既有行补治理文件名（维持 160 行）。
- **docs_check 第 13 项**（`tests/docs_check.mjs` `checkGovernanceArtifacts(pkgVersion)`；29→30 项断言）：三文件存在且非空；`CHANGELOG.md` 含 `v${pkgVersion}`；`SECURITY.md` 含 `docs/threat-model.md`；`README.md` 含 `SECURITY.md` 与 `CONTRIBUTING.md`；`package.json.repository.url === 'https://github.com/coolinger2019-wq/aicode.git'` 且 `files` 含 `'bin/'`/`'src/'`；所有读取先 `existsSync` 守卫，失败走 `fail` 不崩溃，成功仅计一次 `pass`。
- **验证**：`node tests/docs_check.mjs` 30/30；`node tests/known_defects.mjs` 15 items ✓；`node --check tests/docs_check.mjs`；`package.json` 元数据断言；`npm pack --dry-run` 清单含 `bin/ming.js`；`AGENTS.md` 160 行；`git diff --check` 干净。未 bump 版本（仍 v1.27.1），未改 `tests/run.mjs`（总 2840）。

### 2026-12-27(v1.27.2):过期基准快照历史标注 + docs/plan.md 版本头/计划归位 + 改进计划入库(docs_check 28→29;总 2840)

- **快照状态标注**：`docs/coverage-baseline.md` 前 15 行加 `> 状态：历史快照（最近全量插桩 v0.96 / 2026-11-20；v1.27.1 之后未重测，当前版本覆盖率待 P1-2 刷新）`，两处含“当前”的旧快照标题改为“历史快照”（v0.96 全表 / v0.84 全表；数字表零改动）；`docs/bench-vs-baselines.md` 顶部加 `> 状态：历史快照（数据采集于 v0.92 / 2026-11-20；现行性能锚见 tests/perf.baseline.json）`。
- **计划归位**：`docs/plan.md` 头部 `当前版本：**v0.100.0**` → `**v1.27.1**`（仅替换版本 token）；头部加分工行（`docs/plan.md` = 计划台账；根 `plan.md` = 执行弧线记录）；§33 指针节核对链接 `[improvement-plan.md](improvement-plan.md)` 并将 P0 状态更新至 P0-1..P0-6 已完成（P0-7/P0-8 待办）。`docs/improvement-plan.md` 已在库（P0-6 步骤勾选）；README.md / README.en.md 文档索引与 `AGENTS.md` §3 既有行补 `docs/improvement-plan.md`（AGENTS 维持 160 行）。
- **docs_check 第 12 项**（`tests/docs_check.mjs` `checkPlanAndSnapshotStatus(pkgVersion)`；28→29 项断言）：(a) `docs/plan.md` 前 20 行 `当前版本：**vX**` 的 X == `package.json` version + 分工注记；(b) `docs/plan.md` 含 `improvement-plan.md` 链接且 `docs/improvement-plan.md` 存在非空；(c) `docs/coverage-baseline.md` 与 `docs/bench-vs-baselines.md` 前 20 行含 `状态：历史快照` 标记（旧 `历史快照` 字样不算）；文件缺失走 `fail` 不崩溃，成功仅计一次 `pass`。
- **验证**：`node tests/docs_check.mjs` 29/29；`node tests/known_defects.mjs` 15 items ✓；`rg` 核对 `docs/plan.md` 无 `v0.100.0`、有 `v1.27.1`；快照均有 `状态：历史快照`；`AGENTS.md` 160 行；`git diff --check` 干净。未 bump 版本（仍 v1.27.1），未改 `tests/run.mjs`（总 2840）。

### 2026-12-27(v1.27.2):支持矩阵刷新 + 新鲜度断言(docs_check 27→28;总 2840)

- **支持矩阵刷新**：`node tests/support_matrix/run.mjs --json` 实测 `pass:true / failCount:0`（105 格全与 EXP 一致，无行为漂移，`tests/support_matrix/run.mjs` 零改动）；`--write` 重生成 `docs/support-matrix.md`，仅 `**生成时间**:2026-11-30 → 2026-12-27` 与 `**Ming**:v1.14.0 → v1.27.1` 两行变化；连续两次 `--write` 产物 sha256 一致（幂等）。
- **docs_check 第 11 项**（`tests/docs_check.mjs` `checkSupportMatrixFreshness(pkgVersion)`；27→28 项断言）：读 `docs/support-matrix.md` 前 40 行，断言 `**Ming**:vX` 的 X == `package.json` version 且 `**生成时间**:YYYY-MM-DD` 格式存在（只校验格式，不与挂钟比新旧）；文件缺失走 `fail` 不崩溃；成功仅计一次 `pass`。
- **验证**：`node tests/support_matrix/run.mjs --json` pass true/failCount 0；`--write` ×2 幂等；`node tests/docs_check.mjs` 28/28；`node tests/known_defects.mjs` 15 items ✓；未 bump 版本（仍 v1.27.1），未改 `tests/run.mjs`（总 2840）。

### 2026-12-27(v1.27.2):P0-4 复核过期"未修"条目 #58/#93/#94 — 文档订正(无新 §;总 2840)

- **复核结论（零代码/断言改动）**：`docs/known-defects.json` 的 #58（`tests:["§90"]`）、#93/#94（`tests:["§115"]`）维持 `fixed`；既有回归锚全绿（§90 `v90.11/v90.12` 下标赋值越界写；§115 `v115.34–v115.39` 比较/f64/位运算操作数源码序物化、`v115.40` `<<=`/`>>=` M2001 锁定与死分支删除）。版本口径：#58 cc 侧残留 v0.83 收口（JS 引擎 v0.64 已修）；#93/#94 v1.02.5 已修。
- **文档订正**：`docs/threat-model.md` §4.1 将 #58/#93/#94 从"已登记未修"移入已修回归锚并写明证据（§90 v90.11/v90.12；§115 v115.34–v115.40）、§7 增修订行；`docs/plan.md` §5.1 文首与 #58/#93/#94 旧登记表头加"状态以 `docs/known-defects.json` 为准"订正注记（不改写历史行/历史版本记录）；`docs/known-defects.json` 无改动（三条已为 `fixed`）。
- **验证**：`node tests/known_defects.mjs` 15 items ✓；`node tests/docs_check.mjs` 27/27；`node tests/run.mjs --parallel` **2840 通过 / 0 失败**（§90、§115 全绿）。未 bump 版本（仍 v1.27.1）。

### 2026-12-27(v1.27.2):#77 模块 const 初始化分配计费三腿对齐(§160;总 2840)

- **缺陷(#77,`docs/plan.md` §5.1;GUIDE §19 原文档限制)**:模块 `const` 初始化(含字符串拼接)在编译期由私有 tree 引擎求值并丢弃计费,VM 运行时 `OP.CONST` 只压池值 → 严格配额下三腿分歧(tree 按首次读取求值路径 M4011 / `--no-wasm` 与默认 VM exit 0;`--mem-report` tree total=20 vs VM total=0)。修复为 **v1.27.2**;计量口径=按运行时首次物化/与 tree 一致。
- **实现(`src/compiler.js` + `src/vm.js` + `src/opt.js` + `src/artifact.js`)**:编译器 `run()` 模级 const 求值阶段为每个 const 从空 `cvalue` 缓存模拟首次物化(每次模拟前同时将私有 `constEval.allocBytes` 归零并在外层 `finally` 恢复原值——防依赖链多次模拟累计触发编译期假 M4011 raw Panic),在私有 `constEval` 实例上挂 own 属性捕获 `chargeAllocBytes` 事件(owner=const 身份、chronological 序、源码 span;不改 `Interp` 方法/tree 生成器清单),随字节码携带 `constBilling.byPool`(仅含事件非空的 const;pool 布局/值不变;完成后清理 own 属性并恢复 checker entry 的 `cvalue`)。VM 构造器按 pool 下标索引 `constBilling` 并持每实例 `constBillingCharged` 集合;`OP.CONST` 首次执行时按事件序重放 `this.chargeAllocBytes(n, span)`(与 `--max-alloc`/`--mem-report`/M4011 同一 sink;同一 owner 多事件如嵌套拼接在内全部重放;已计费 owner 跳过 → 重复/循环读取与 `const→const` 依赖只计一次;未用 const 不触发)。通用覆盖所有 const 初始化分配(字符串拼接/嵌套拼接/`const→const` 依赖/Vec 字面量等)。`opt.js` 新增 `chargedPool`(来自 `constBilling`):P1 折叠、P2.a/P2.b 常量条件裁剪、P4.a `CONST+POP`、P4.b 全字面量插值 CONCAT、P5 常量传播涉及带计费池下标时一律跳过(防止删除/绕过唯一计费触发点);文件头/P4 合同注释同步。`artifact.js` additive 可选 `constBilling`(serialize 相对化 span / validate 形状与重复池下标 / deserialize 还原;旧产物缺字段保持旧行为);`ming build` 字节码 dist 携带。不改 `chargeAllocBytes` 文本/单位、不新增诊断码/opcode、不改 wasm `str_cat`(§138 v138.31 保持)。
- **测试**:`tests/run.mjs` 新增 §160(`v160.1–v160.12`,12 条;临时目录 + 一次性 CLI 子进程 + 进程内导入 artifact/vm,登记 `PAR_GROUPS` 组 3;总 2828→2840,分节 §1..§160):失败/成功三腿(`--max-alloc 5` exit101 首行逐字 `:1:31`/累计20;1000 输出精确)、边界 20 过/19 败、`--json --mem-report` 三腿 `total/events/peak/sites` 精确一致与失败 `failure` 同源、重复+循环只计一次、嵌套拼接 const NEST 顺序/span(inner 4@1:25→outer 6@1:33;3/4/10 边界)、`const→const` 两序 total18/只读 A total8/未用 total0、通用非字符串 `Vec` total3、空串/单字符/纯标量、优化器守卫(P1/P2.a/P2.b/P4.a/P4.b/P5 三腿+`--no-opt`)、AOT artifact roundtrip/旧产物/非法形状、`ming build` dist 携带与 dist runtime harness、260 条 const 依赖链编译期捕获隔离(三腿 exit 0/输出 10000/报告 total=20000)。§159 `v159.5` 同步 #77→`fixed` + `tests:["§160"]`(其余断言不变)。文档同步:`docs/known-defects.json` #77 fixed/§160、`docs/threat-model.md` §4.1/§7、`docs/plan.md` §5.1 与过时索引、GUIDE §19/资源门禁/`--mem-report` 行、README 三版与 AGENTS 计数/`§1..§160`。
- **验证**:`node --check src/compiler.js src/vm.js src/opt.js src/artifact.js tests/run.mjs`;`node tests/known_defects.mjs` 15 items ✓;§159 5/5 + §160 12/12;`node tests/run.mjs --parallel` **2840 通过 / 0 失败**;`node tests/docs_check.mjs` 27/27;`node tests/fuzz.mjs --seed 44044 --count 40` 0 分歧。未 bump 版本(仍 v1.27.1)。

### 2026-12-26(v1.27.2):已知缺陷机器可读台账 `docs/known-defects.json` + 校验器(§159;总 2828)

- **新台账**：`docs/known-defects.json`（schema `ming-known-defects/1`，`updated: 2026-12-26`，15 项）：覆盖 `docs/threat-model.md` §4.1、`docs/plan.md` §22.9 #1–#3 与 ADR-036 点名项——`R2`（fixed，`tests:["§158"]`）、`58`/`93`/`94`（2026-12-26 复核已修，`fixed`，`tests:["§90"]`/`["§115"]`）、`80`/`74`/`76`/`77`/`48-bmp`/`48-bump-heap`（`documented-limit`，`docs:["GUIDE.md"]`；`77` 待 P0-3 修复后转 `fixed` + `§160`）、`78`（`fixed`，`tests:["§104"]`，v1.00.0-rc.1 后 R-2 批修复；此前维持登记的 GUIDE 旧文为历史）、`75`/`host-port-width`（`open`，带裁决文本）、`m4022-texts`/`hostports-default`（`wontfix`，plan §22.9 #2/#3）。
- **校验器**：`tests/known_defects.mjs` 导出 `validateKnownDefects(repoRoot) -> { ok, errors[{code,id,message}], counts{total,open,fixed,documented-limit,deferred,wontfix} }`（错误码 `schema`/`duplicate-id`/`bad-status`/`bad-severity`/`missing-field`/`fixed-no-test`/`test-ref-missing`/`documented-limit-no-doc`/`open-no-ruling`；`fixed` 的 `§N` 须在 `tests/run.mjs` 找到 `secBegin('N')`）；CLI `node tests/known_defects.mjs`（成功 `known-defects: N items (...) ✓` exit 0；错误逐条 `code [id]: message` exit 1；`MING_KNOWN_DEFECTS_ROOT` 可指向临时根）。`tests/docs_check.mjs` 第 10 项复用该校验器（26→27 项断言）。
- **测试**：`tests/run.mjs` 新增 §159（`v159.1–v159.5`，5 条；登记 `PAR_GROUPS` 组 3；总 2823→2828，分节 §1..§159）：真实台账 ok/计数自洽、九类负例夹具（独立临时根）、`fixed` 的 `§N` 通用存在性、CLI 正例/损坏根 exit 1、JSON/日期/engines/初始状态。文档同步：`docs/threat-model.md` §4.1/§6/§7、`docs/plan.md` §5.1 文首、`AGENTS.md` §3 文档树、README 三版计数。
- **验证**：`node tests/known_defects.mjs` exit 0；`node --check tests/known_defects.mjs tests/run.mjs`；`node tests/run.mjs --parallel` **2828 通过 / 0 失败**（4 组 exit 0，159 节，§159 5/5）；`node tests/docs_check.mjs` 27/27；`node tests/fuzz.mjs --seed 44044 --count 40` 0 分歧。未 bump 版本（仍 v1.27.1）。

### 2026-12-26(v1.27.2):R2 Map 整数键类型保真 — `keys/items/for-in/debugStr` 保留整型显示(§158;总 2840)

- **缺陷与裁决（`docs/adr-036-std-expansion.md` §8 R2）**：`normKey` 把整数 Map 键存为 JS 原语（安全整数范围内为 number，>2^53 为 bigint），`keyValue` 把 number 一律还原为 `V.float`，导致所有安全整数范围内的整数键（i64/i32/u8…）在 `keys/values/items/debugStr/for-in` 显示为 `1.0`；大整数因保持 bigint 反而正常。裁决为**既有显示缺陷修复**（缺陷修复，非新语义面）：整数键显示为整型（`{1: "a", 200: "b"}`、`[1, 200]`、`[(1, "a"), (200, "b")]`）；`Map[f64,*]` 整值键仍显示浮点（`{1.0: "a"}`）；>2^53 大 i64 键保持精确；`Set-on-Map[i64,bool]` 自此纳入承诺。
- **实现（`src/interp.js` + `src/vm.js` + `src/compiler.js` + `src/artifact.js`）**：Map 值新增标签字段 `__keyTy`（纯 JSON 数据：`{kind:'int',bits:8|16|32|64,signed}` / `{kind:'float',bits:32|64}` / `{kind:'bool'}` / `{kind:'str'}`；兼容旧字符串形态），由声明类型规格（`spec.ktag`，含窄宽/符号）或字面量键全同标量类型+宽度/符号推断打标；`deepCopy`/clone/`normBindValue`/重绑定保留；`keyValue(k, keyTy)` 按标签返回 `V.int(k,bits,signed)`/`V.float(…,bits)`/`V.bool/V.str`，`null` 保持现行启发式；`debugStr` map 分支、for-in（tree/VM）、`Map.keys/items` 与 `normBindValue` 键位重标均传标签——窄整数键算术保留位宽/符号（`Map[u8]` 键 `250u8 + 10u8` 三腿 M4002；`Map[u64]` 大整数键不误溢）。`vToWire`/`wireToV` map 携带可选 `kt` 字段（旧 wire/产物缺省 `kt` 保持旧启发式行为；`validateArtifact` 校验出现的 `kt` 合法性），使 AOT `ming build` 常量 Map 与 spawn/serve 跨任务参数/返回均保留键标签。不改 `normKey` 存储形态、Map 相等/查找语义、诊断码或零依赖。`compiler.js` `declHasNarrowLet` 改用 `specHasNarrow`（键类标记不算窄型归一，保持 wasm 资格判据与 `wasm.js` `typeHasNormSpec` 同口径——`Map[str,f64]`/`Map[str,i64]` 仍 eligible）。
- **测试**：`tests/run.mjs` 新增 §158（`v158.1–v158.11`，11 条；登记 `PAR_GROUPS` 组 3；总 2812→2823，分节 §1..§158）：显示/三腿、AOT const Map wire、窄整数键算术（u8 M4002 / u64 不误溢）、wire kt 往返与旧 wire/旧产物兼容、非法 kt 拒绝、spawn 跨任务往返；既有 v99.4 黄金预期同步由 `{1.0: "a", 200.0: "b"}` 改为 `{1: "a", 200: "b"}`（仅改显示预期、不改程序；测试名注明“R2 修复前为预存口径”）。文档同步：`docs/adr-036-std-expansion.md`（§1.3/§8 裁决/§9 历史快照标注）、`docs/threat-model.md` §4.1（R2 移入已修回归锚）、`docs/plan.md` §33、README 三版与 AGENTS 计数/`§1..§158`。
- **验证**：`node --check src/interp.js src/vm.js tests/run.mjs`；`node tests/run.mjs --parallel` **2823 通过 / 0 失败**（4 组 exit 0，158 节，§158 11/11）；`node tests/docs_check.mjs` 26/26；`node tests/fuzz.mjs --seed 44044 --count 40` 0 分歧。未 bump 版本（仍 v1.27.1）。

- **协议**：新增 `docs/eval-protocol.md`（实验性 v1；`ming-eval-task/1` / `ming-eval-report/1` / `ming-eval-manifest/1` / `ming-llm-cassette/1` / `ming-eval-compare/1`）；设计稿 `docs/llm-research.md` Q1–Q7 已裁决：只走 B 路线（A 数值栈仅登记不立项）；先独立脚本不新增 `ming eval`；不内置 LLM 适配器/tokenizer/词表、不联网、密钥不入库；harness 只做子进程 + 资源配额 + 效果门禁（不是 OS 沙箱，容器加固归调用方）；语料内部使用（`provenance: reference`、`license: MITNC-1.0`）；cassette 实验性无签名。
- **`scripts/eval.mjs`（零依赖独立脚本；§155 22 条 + §156 23 条 + §157 12 条）**：`--task <task.json|目录>` / `--suite <目录> [--candidates <目录>]` / `--compare <r1> <r2>...`；严格校验任务清单（未知键/类型错/重复 task_id/路径逃逸 → exit 1、stderr 单行 `eval: …` 无栈、不写半成品）；执行 `effects --json`（命中 `policy.forbid_effects`（缺省 `ffi/unsafe/asm/eval/sync/host/proc/env/fs/net`）→ `effect_violation` 不执行）→ `check --json --no-cache` → 编译通过才按 `stages` 跑 `verdict`（`--verdict-out` 临时文件，`sha256` 取文件字节）/`test`/`run`（资源旗标来自 `limits`，`--max-steps` 缺省必须显式有限值）；panic 仅 exit 101 从 stderr 首个 `M\d{4}[` 取码；报告 `ming-eval-report/1` 确定性（无墙钟、无绝对临时路径）；`--manifest-dir` 写 `ming-eval-manifest/1`（`model/round/prompt_sha256/candidate_sha256/ming_version/node_version/flags/seed/inputs/verdict/token_usage/wall_ms`，仅 `wall_ms` 随运行变）；`--usage-file`（`default`/`tasks`，`source ∈ provider|adapter|estimate`，`total=input+output`）；`--max-tokens N` 预算门禁（累计超 N 后剩余任务 `skipped_budget`、`summary.budget_exhausted`）；`--compare` 聚合 T1 预注册指标（`first_pass_rate/task_success/defects_total/repair_rounds_mean/tokens_total/proven`；`not_reported:["wall_ms"]`）；`--out` 原子写且与 `--json` stdout 逐字节相同。
- **`scripts/llm-cassette.mjs`（零依赖；§156 23 条）**：导出 `sha256hex/canonicalJson/requestHash/loadCassette/validateCassette/createHost`；`createHost({mode:"record"|"replay", cassette, modelId, modelRevision, temperature, maxTokens, tokenizer, tokenSource, port, compute})` 经既有 `host fn` + `--host` 接缝录制/回放 LLM 调用（`await llm_call(req)`，注意 M4024 不可在 HOF 回调内挂起）；JSONL `ming-llm-cassette/1` 严格键集（`request_hash = sha256(canonicalJson(request))`、`text_sha256`、`token_usage`；不写 prompt 原文/凭据）；回放缺失 `cassette_miss` → 宿主拒绝 → M4022（exit 101），重复 hash 取 `seq` 最小；`check <file> --json` 校验（`ming-llm-cassette-check/1`；篡改/空文件/坏 schema → exit 1）。
- **语料与测试**：`tests/eval-corpus/`（README + 6 任务：`logic_add_pair`/`types_enum_shape`/`contracts_clamp`/`proof_vec_sum`/`text_join_words`/`repair_test_fix`；`proof_vec_sum` 实测 `proof_summary {total:1,proven:1}`；`provenance: reference`、`license: MITNC-1.0`）；`tests/run.mjs` 新增 §155/§156/§157 并登记 `PAR_GROUPS` 组 3；独立 `review-llm-eval` 审查：首轮 REQUEST_CHANGES（1 BLOCKER + 2 MAJOR + 8 MINOR）→ 已修 → **复核 PASS**（2026-12-21，只读复核）。
- **验证**：`node tests/run.mjs --parallel` **2812 通过 / 0 失败**（4 组 exit 0，157 节，§155 22/22、§156 23/23、§157 12/12，墙钟 958.6s）；`node tests/run.mjs --groups` 布局自检 4 组 / 157 节；`node tests/docs_check.mjs` 26/26；`node --check scripts/eval.mjs scripts/llm-cassette.mjs tests/run.mjs`；不改语言语义/诊断码/既有 `ming` 命令行为；未 bump 版本（仍 1.27.1）。

### 2026-12-21(未 bump 版本):LLM 研究支持设计稿 `docs/llm-research.md`(设计稿/提案,未实现)

- 新增 `docs/llm-research.md`（设计稿，非承诺）：把“支持 LLM 研究”拆为两条路线——**A** 用 Ming 做训练/推理/数值实验（不立项，只登记 f32 仅按 f64 精度存储、无张量/自动微分/共享内存线程（`std.sync` 为 `worker_threads` 隔离子 VM）/SIMD/GPU、值语义深拷贝、`--max-alloc` 默认 268435456、`read_bytes` 8MB 上限等边界与最小探针建议）；**B** Ming 作为 LLM 代码生成与 Agent 研究的验证/评测/沙箱/可验证奖励环境（推荐；复用 `ming check --verdict`/`--contract-coverage`/证明工件/MCP/契约桥/`tests/experiment/run.mjs` 采集器，设计草案 `ming-eval-manifest/1`、`ming-eval-report/1`、`ming-llm-cassette/1`、harness `--max-tokens`，拆 M0–M3 与 Q1–Q7 未决问题）。仅新增文档并登记（README 三版/`AGENTS.md` 文档树/`plan.md` §33/`docs/plan.md` §31）；不改代码、语言语义、诊断码、既有命令与测试计数。
### 2026-12-20(未 bump 版本):仓库许可证改为 MIT + NO CLAUDE(MITNC-1.0)

- 根目录新增 `LICENSE`（MIT + NO CLAUDE License (MITNC-1.0)；SPDX `LicenseRef-MITNC-1.0`）：对 Anthropic, PBC 及其关联方/Claude 相关系统排除授权（Section 2），其余按 MIT 条款。README 三版新增 License/协议段；`package.json` 的 `license` 改为 `SEE LICENSE IN LICENSE`（自定义 SPDX 标识见 LICENSE）。本仓库内所有自主研发的软件、文档、示例、工具（包括 Ming）统一适用；第三方如有单独许可证从其规定。未改代码/语义/测试计数，未 bump 版本。
### v1.27.1(2026-12-19):累积发布 — N-1 安全修复 + 验证深度定向交付 + 热点下沉(C 资格扩面 + native AOT)

- 本版本累积 v1.27.0 之后的 4 个提交组:① **N-1 安全修复**(§150 43 条;重定向逐跳复核 host+scheme,userinfo fail-closed,跨 origin 剥离凭据;v1.27.0 已知边界关闭) ② **验证深度定向交付**:`ming check --contract-coverage` 契约覆盖率(§151 24 条;只统计 requires/ensures 声明非证明)+ `scripts/verify-proof.mjs` 外部证明验证入口(§152 7 条;cert_check + z3_check + Python verify_cert)+ `docs/rattle-followup-eval.md` 4–6 评估(不做证明助手化/性能路线/维持 ADR-035 Defer) ③ **热点下沉**:C 资格扩面(空 `Vec[i64]` 字面量 → 动态 push 循环可 AOT;§153 10 条;审查回退 `Vec[u8]` let 标注、容器相等/比较改具名 C1 拒绝;wasm 已覆盖五个 O0.2 bench)+ **`ming build --target native`** 静态子集 AOT(§154 22 条;与 `ming cc` 同 C 发射单源;不支持形态具名 C1 不写产物;非全语言 JIT;`docs/native-target.md`) ④ 文档:`docs/threat-model.md`/`skills/ming/SKILL.md`/`docs/contract-coverage.md`/`docs/rattle-followup-eval.md`/`docs/native-target.md`、GUIDE/quickref/README/AGENTS/plan 同步。
- **验证**:全量 `tests/run.mjs --parallel` **2755 通过 / 0 失败**(4 组 exit 0,154 节,§150 43/43、§151 24/24、§152 7/7、§153 10/10、§154 22/22);fuzz 44044×40 0 分歧;docs_check 26/26;tree_gen_skeleton --check PASS;sea_test 46/0;`scripts/verify-proof.mjs --json` cert passed / z3 skipped / python passed(7 self + 2 paired);native 3M while 循环微基准(tree 2962.8ms / VM 557.8ms / native 16.2ms,3 次中位、含进程启动、同机,单机微基准非泛化承诺)。
### v1.27.1(2026-12-19):C 资格扩面(空 Vec 字面量)+ `ming build --target native` 静态子集 AOT(§153 10 条 + §154 22 条)

- **C 资格扩面(`src/cbackend.js`;plan §31.1;§153 10 条)**:① **空 Vec 字面量**:期望载体为 `vi64`(以及既有 `vu8` 分支)时 `[]` 发射 `ming_vec_lit(0, 0)`(语义=空 Vec,不再 `C1 不支持该程序形态: 空 Vec 字面量(需标注,先赋非空再用)`);动态 `let mut v: Vec[i64] = []; while ... { v.push(...) }` 循环因此可进 C 后端;非空 VecLit 路径不变。② **审查回退**:曾尝试放宽 `Vec[u8]` let 标注,独立复核实测 `let v: Vec[u8] = [200, 100]; v[0] + v[1]` 在 C/native 按 i64 输出 `300`,而 tree/VM 报 M4002(u8 溢出)——**已回退**;`Vec[u8]` 标注仍 C1 `let 标注 Vec(C2 仅数值/str/Vec[i64])` 拒绝,§153 加 5 条 u8 算术/get 负例及 native 负例 v154.22。③ **容器相等比较具名拒绝**:`==`/`!=` 等对 `vi64/vu8/vs/mi64/oi64/...` 载体改为 `C1` 具名拒绝(此前 `cc --emit-c` 会 exit0 输出 gcc 编不过的 C;§153.10),标量/str/Ptr 比较不变。④ 不改 `wasm.js`(2026-12-19 实测五个 O0.2 bench 程序——拷贝密集/Map/HOF/字符串/闭包——`--strict-wasm` 全部 exit 0,wasm 已覆盖;C 面 struct/闭包/`Vec[str]`/HOF 仍具名 C1 拒绝,登记后续)。
- **`ming build --target native [file.ming] [--out <目录>] [--json]`(`bin/ming.js` `cmdBuildNative`;规范 `docs/native-target.md` 321 行;§154 22 条)**:把 **C 后端静态类型子集**经与 `ming cc` 同一资格分析/C 发射源(`emitC(result, compiled, { unsafe: true, asm: true })`)生成 C 源(<outDir>/<base>.c),再用本机 gcc/clang 编译为可执行文件(<outDir>/<base><.exe>);默认 outDir = `<项目根或 cwd>/dist/native`;`--out`/`-o` 覆盖;文件模式/项目模式(ming.toml);`--json` 确定性 `{ok:true,target:"native",entry,out_dir,c_file,exe,eligible,compiler,diagnostics}`;文本输出 `native 目标构建通过:<exe>(N 个 eligible 函数)` + c/exe 行 + 运行提示。**不支持形态具名拒绝**:`native 目标: 程序不在 C 后端静态类型子集内: C1 不支持该程序形态:<原因>(完整语义请用 ming run 或 ming build 字节码 AOT)` exit 1 且**不写 .c/exe**;check error → diagnostics(JSON/文本)exit 1 无产物;编译器缺失/编译失败/未产出 exe 均具名 exit 1(编译到临时 exe 后 rename,Windows 已存在先删);`--clean-cache` 与 native 互斥具名 exit 1;`--with-source`/`--no-opt`/`--no-dist`/`--title` 忽略并 stderr 提示;未知 target → `未知目标 "X"(可用: web, native)`;顶层 `--target` 只用于 `build --target web|native` 与 `cc --target <triple>`。**不是全语言 JIT、不静默回退、无构建缓存/无交叉编译/无 `--static`**;与 `ming build` 字节码 AOT、`ming cc`、`--target web` 关系/实测见 `docs/native-target.md`。 **审查修复**:`--out` 为已存在文件/写 `.c`/rename 等失败 → 具名 `native 目标: 无法写入输出目录/文件 "<path>": ...`(JSON 仍合法单行 `{ok:false,error}`,不再抛裸栈);native 对 cc 专用旗标 `--static`/`--emit-c`/`--no-run`/`--target-list` 具名拒绝;坏 `ming.toml` 保持 `projectEntry` 口径(`--json` 为 `{ok:false,diagnostics:[M5001...]}` + stderr 人读);文件模式缺省 `<cwd>/dist/native`、仅无位置参数项目模式用 `<项目根>/dist/native`;§154 扩到 22 条(补错误路径/编译器失败/旧 exe 保留/坏清单/Vec[u8] 回退等);详见 `docs/native-target.md`。
### v1.27.1(2026-12-19):契约覆盖率 `--contract-coverage` + 外部证明验证 `scripts/verify-proof.mjs` + Rattle 后续 4–6 评估

- **契约覆盖率 `ming check --contract-coverage`（`src/contractcoverage.js`，`docs/contract-coverage.md`，§151 24 条）**：`check` 的纯观测旗标（不新增顶层命令/诊断码）。统计本次 check 实际解析出的模块中有函数体的 `FnDecl`（顶层 `top` / impl 方法 `method` / 本地函数 `local`；`extern fn`/`host fn`/trait 无体签名不计入）是否声明 `requires`/`ensures`：`--json` additive `contract_coverage`（`schema:"ming-contract-coverage/1"`，`summary{functions,with_requires,with_ensures,with_both,with_any,without_any,percent_with_any}` + `functions[{module,file,fn,kind,line,column,requires,ensures,has_contract}]` + `complete`/`note`/`not_claimed`；0 函数 percent `null`）；文本模式追加确定性摘要块（`contract-coverage: 函数 N, 有 requires a, 有 ensures b, 任一契约 d (x%), 无契约 e` + 每函数一行 `[kind] module:line fn name: requires=yes/no ensures=yes/no`）。不完整检查（M3022/M3025、M1/M2、部分入口/读取告警）→ `complete:false` + `note`，仍列已加载函数（可能遗漏）。互斥 `--verdict`/`--verdict-out`/`--proof-format`/`--proof-manifest`/`--watch`（具名 exit 1，stdout 空）；非 check 命令带该旗标具名拒绝；自动绕过 check 增量缓存；退出码语义不变。**覆盖率只统计源码里的 requires/ensures 声明，不代表契约充分、正确、被证明或运行时正确**。
- **外部证明验证入口 `node scripts/verify-proof.mjs [--json] [--no-python] [--no-z3]`（§152 7 条；`docs/proof-protocol.md` §11）**：零依赖 ESM 脚本。依次执行 ① `tests/cert_check.mjs`（证书独立参考检查，必须通过）② `tests/z3_check.mjs`（SMT-LIB fixture 黄金必须；Z3 可用则逐块消费，不可用记 `skipped` 不失败）③ Python 独立验证器 `examples/consumers/verify_cert.py`（若 python/python3 存在：7 个 cert fixture 自洽 + `proven`/`loop` 两对同源脚本对照；仅 `proven`/`loop` 配对，`multifile.cert` 与 `multifile.smt2` 非同语料不可硬配——见 `examples/consumers/README.md`）；缺 python 记 `skipped`。`--json` 输出确定性 `{schema:"ming-proof-verify/1", ok, checks:{cert,z3,python}, notes}`；退出码 0=全部通过（skipped 不算失败）/1=任一必需检查失败或参数错误；`--help` 打印边界（证书只证编码后整数约束不可满足，不证编码忠实/运行时安全）。
- **Rattle 后续 4–6 评估落盘（`docs/rattle-followup-eval.md`，154 行；`plan.md` §30）**：4 = 做契约覆盖率 + 外部验证入口，**不做证明助手化**（数组内容性质/循环不变量自动推断缺数组理论/量词/归纳与不变式推断，且 SMT 协议 §3/§10 是冻结面；未来可为显式循环 invariant 注解 + 新 obligation 种类 + 外部 SMT 级验证）；5 = **只评估、不改性能代码**（VM 微优化 1.26x 已说明不可达 10x；数量级路线 = ①扩大 wasm/C 资格面 ②`--target native` 静态子集 AOT（复用 cbackend，当前不存在）③tree/VM 保持 oracle/回退；SEA 不解决热路径）；6 = **维持 ADR-035 `Defer`**（不默认线性化、不新增关键字；Rattle 式 linear 默认 + 显式 Drop/Copy 与 Ming 值语义深拷贝 P7/现有示例/运行时保证机理不兼容；若重启仍是 opt-in 不透明句柄 + 显式 `close`/`detach`）。`docs/adr-035-linear-resources.md` 末尾新增 2026-12-19 补充评估（不改原裁决）；`docs/proof-protocol.md` 新增 §11。**本批未改性能/线性/证明器语义代码**。
### v1.27.1(2026-12-19):安全修复 N-1 — net 参数化授权重定向逐跳复核(§150 43 条)

- **缺陷(v1.27.0 披露的 N-1,`docs/plan.md` §25)**:`net(host=...)`/scheme 只在 `callStd` 对初始 URL 检查一次;`httpOpts` worker 直连 `fetch(redirect:'follow')` 与代理手工 ≤6 跳循环不重入授权门,初始合法 host 的 3xx 可把请求导向未授权 host(实测允许 `localhost` 的 302 → `127.0.0.1` 得 200 body)。
- **修复(`src/interp.js`,plan.md §29)**:主线程把活跃 net 授权集(hosts + schemes 小写副本)传入 worker;直连(无代理)在参数化 net 下改**手动跟随**(`fetch(...,{redirect:"manual"})`,≤20 跳),代理路径([`proxyOnce`]/`netFetch`)保持 ≤6 跳,二者在**下一跳 fetch/proxyOnce 之前**用与主线程同口径的 authority 切片重核 host+scheme,拒绝时 worker 把失败 URL 经 SAB 状态 `-2`(偏移 8、上限 CAP、不截 500)回传,主线程复制 args 替换 URL 位并调既有 `netGate` → **逐字同源 M3056 panic exit 101**(三形态/当前函数名/span/授权集);初始门仍在连接前。
- **安全细节**:Location 空/缺失/不可解析 → fail-closed;`new URL(loc,cur)` 解析协议相对/相对路径;跨 origin(scheme/host/port 任一变化)剥离 `Authorization`/`Cookie`/`Proxy-Authorization`(同 origin 保留);authority 含 `@`(userinfo,含带端口形态)一律 fail-closed(独立审查发现带端口 userinfo 可绕过切片 host,已修);host/scheme 比较大小写不敏感(消息展示原文);301/302 POST→GET、303 非 HEAD→GET、307/308 保持 method/body;`http_request`/`http_request_opts` 同门;`httpRequest` 旧死方法委托 `httpOpts`;裸 `net` 与 C 后端行为不变(端口不进授权维度,同 host 跨 port 仍允许但属跨 origin 会剥离凭据)。
- **测试 §150(43 条,`tests/run.mjs`,组 0)**:本地回环 target/other/proxy 三服务 + 独立 helper 子进程;核心「允许 `net(host="127.0.0.1")` 的 302 → `http://localhost:<T>/secret`」在默认/`--tree`/`--no-wasm` 三腿均 exit 101、stdout 空、stderr M3056 `host "localhost"`+URL+活跃授权集、secretHits==0;scheme 逐跳(https 降级 M3056 `net scheme 未授权`);`http_request`/`http_request_opts` 同拒;`HTTP_PROXY` 下同样 M3056 且确实经代理;允许重定向/同 host 跨 port 仍成功;userinfo 初始/重定向直连+代理均 M3056 且 secretHits==0(初始代理 URL 时 proxyHits 不增);host/scheme 大小写;302/303/307 method/body;同/跨 origin 三敏感头;缺 Location/空 Location;允许→拒绝多跳链;代理循环上限 Err。既有 §123(122/0)、§125(5/0)回归。
- **审查**:独立 `review-netfix` 首轮 REQUEST_CHANGES(1 BLOCKER: 代理路径带端口 userinfo 绕过 + 4 MINOR: 大小写回归/helper timer/注释编号/覆盖) → impl 全修(含 24 条新断言)→ 复核 **PASS**。**已随 v1.27.1 发布**;v1.27.0 tag 仍含旧缺口,请使用 v1.27.1 或更新版本。
### v1.27.0(2026-12-19)·对照 Rattle 的文档资产(plan.md §28.1/§28.2;零代码语义变更)

- **威胁模型 `docs/threat-model.md`(158 行)**:Ming 自己的"承诺面/不承诺面/可信基/已知洞/AI 生成代码威胁模型/如何复核"——① 承诺面只列可被 `tests/run.mjs`、差分 fuzz、独立审查证实的性质(跨引擎一致、诊断码稳定、效果门禁与参数化授权、值语义/确定性、污点、QF_LIA 边界义务、可审计输出);② 明确不承诺终止性、资源上界、一般功能正确性、无 UB 证明、侧信道、恶意源码/依赖/构建环境、Node/V8、C 后端/libc、wasm 宿主、完整编译器正确性;③ 可信基 14 项(逐项给仓库依据:Node/V8 与内建模块、四条执行路径、wasm 资格单源、host/async 桥、污点与授权表、extern/FFI、unsafe/asm、AOT、web 目标、Node SEA、MCP/LSP/REPL、`.ming-cache`、`--stub` 与桥);④ 已知洞引用 `docs/plan.md` 台账(R2 `Map[i64]` 键、wasm 静默回落、QF_LIA 证明边界、授权/污点不设防面、host port 差异、CI 矩阵按 workflow 为 Node 18/20/22);⑤ AI 是潜在不可信代码作者:保证"未声明效果编译期不可达 + 运行时授权 + 诊断/裁决可审计 + 值语义",不保证逻辑正确、不防供应链。**不是形式化证明**,不照抄 Rattle 的 AnTT/借用/无 UB 承诺。
- **Agent Skill `skills/ming/SKILL.md`(368 行)+ `skills/README.md`(33 行)**:按 Agent Skills 规范(YAML frontmatter `name: ming` + 触发式 `description`)的 Ming 工作流 SOP,与 `docs/quickref.md`(语法规格)/`AGENTS.md`(仓库协作)互补——何时用、先读什么、60 秒示例、写→`check --json`→修→`test`→`fmt --check`→门禁的回路、语言硬规则、契约/边界证明口径、`check --verdict` 用法、退出码(0/1/2/101)、常见陷阱、审查清单;可按需加载(复制 `skills/ming/` 到 agent skills 目录,`skills/README.md` 有通用加载说明,不绑定平台/不称已发布到市场)。

### v1.27.0(2026-12-19):`ming check --verdict [--verdict-out <path>]` 统一裁决/假设工件(plan.md §28.3;零语言语义变更、零新增诊断码)

- **目标**:一次 `ming check` 产出确定性的机器可读"裁决 JSON":说清楚 **check 了什么 / 证了什么 / 没证什么 / 信任了什么**;只整理本次检查已经产生的真实数据(诊断、`collectProofs` 同源证明记录、已解析模块 AST、实际装载的 `--stub` 桩、`--strict-wasm` 的 `wasmLayerStatus`、旗标),不新增检查/不执行程序/不发明"verdict"、不虚报。协议规范见 `docs/verdict.md`。
- **CLI(`bin/ming.js` + 新模块 `src/verdict.js`,按需 `lazyVerdict()` 加载,零第三方依赖)**:`--verdict` 让 stdout **只输出单个裁决 JSON**(不混人读诊断/proofs/汇总文本;`ok`/`exit_code` 仍按 check 语义 0/1;`--strict-wasm` 回落 exit 2),stderr 默认无输出(人读诊断/proofs、`strict-wasm:` 提示、`--deny-warnings` 人读提示、空目录/输入读取告警、缓存日志均抑制,数据进 JSON);`--verdict-out <path>` 把**同一份** JSON 经同目录临时文件 + fsync + rename **原子写**到文件(失败具名 stderr `--verdict-out 无法写入 "<path>": …`、exit 1、清理临时文件、不留半文件、不自动建父目录、不崩);对**能完成检查**的普通 check(文本或 `--json`,含诊断 error/warning、带其它有效输入时的空目录告警)stdout/stderr/exit 逐字不变;`-`/空串拒绝;缺值/空串走参数错误(`--verdict-out 需要一个值`,exit 1);等号形式只按第一个 `=` 切分(`--verdict-out=a=b.json` 写入 `a=b.json`);**路径碰撞守卫**:目标与任一输入或已加载模块源文件重合(Windows 大小写不敏感)时具名 stderr `--verdict-out 不能覆盖输入/已加载模块源文件 …`、exit 1、stdout 空、不写不改源文件。`--verdict-out` 写失败只把进程退出码改 1,文档内 `exit_code` 仍是 check 语义退出码。
- **互斥(具名 stderr、exit 1,先于 proof 取值校验)**:`--verdict` × `--watch`;`--verdict`/`--verdict-out` × `--proof-report`/`--proof-format`/`--proof-manifest`;`--verdict-out` × `--watch`(不建监听);`--watch --json --verdict`(及 `--json --verdict-out --watch`)报 **verdict×watch 互斥**(stderr、stdout 空),优先于 `--watch×--json`。**允许**:`--stub`(实际加载的桩契约进 `assumptions.stubs`;M3052/M3053 照常进诊断)、`--strict-wasm`、`--deny-warnings`、`--warn-unproven-index`(W3105 进诊断,义务仍 `unproven`)、`--no-cache`、`--json`(与 `--verdict` 同用时 stdout 仍是裁决文档、`assumptions.flags.json:true`;仅 `--json --verdict-out` 时 stdout 保持普通 `check --json`);`--verdict`/`--verdict-out` 仅 `check` 接受(其它命令—含 `--json` 同用—只走 stderr 具名 exit 1、stdout 空;无命令 `ming --verdict`/`ming --verdict-out x` 具名「只用于 ming check/缺少 check 命令」,不落入未知命令)。前置/参数错误(互斥、`-`、缺值/空串、strict/`--tree`/`--no-wasm` 冲突、`--proof-format` 非法取值、`--stub` 读取/格式错、空目录零输入、清单/入口错误、输出路径与输入或已加载模块源文件重合)走 `failFatal`:stderr 具名 exit 1、stdout 为空、不写文件、不产出裁决文档(含 `--json` 时也不把 `{ok:false,error}`/check JSON 写 stdout)。
- **绕过增量缓存**:含 `--verdict` 或 `--verdict-out` 的任何调用不加载缓存模块、不读不写 `<cwd>/.ming-cache/check`、`MING_CHECK_CACHE_LOG=1` 不打 `hit`/`miss`;普通 check 缓存行为零变化(§148 既有断言不变)。
- **JSON `schema:"ming-verdict/1"`(键序固定、2 空格缩进、LF、结尾换行、无时间戳/随机/PID/绝对临时路径/`--verdict-out` 路径;同输入+同旗标逐字节相同)**:顶层 `schema → tool{name,version} → ok → exit_code → inputs(命令行顺序的入口展示路径) → files(实际检查文件展示路径) → diagnostics → summary{files,diagnostics,errors,warnings} → obligations → proof_summary{total,proven,violated,unproven,unknown,functions,collected} → not_collected → notes → assumptions → engines`。
- **diagnostics**:与 `check --json` 同源(`diagJson(diags)` 的既有 `code/name/severity/message/file/line/col/endLine/endCol` + 可选 `hint/fix/notes/proof_obligation_id/solver_status`),另加 `column` = `col` 别名;无位置沿用 `file:null/line:0/col:0` 不编造;目录模式沿用既有归一/去重/顺序。
- **obligations / proof_summary(与 `--proof-report` 同源互推)**:始终调用同一个 `collectProofs(checked, false)`;每条义务保留既有 `file/fn/index/kind/obligation/line/col/counterexample/scope`(`file` 非目录=既有展示路径、目录模式=按诊断口径归一的模块绝对路径),追加 `id = vc:<fn>:<n>`(与 smt-lib `proof_obligation_id` 同公式;跨模块同名函数 id 可重复,唯一键 `(module,id)`)、`module`(模块 absPath 相对 cwd 的归一化路径;目录模式/多入口区分跨目录同名模块)、`status = kind`(`proven | violated | unproven`;`violated` 是静态已证违反,单列不混入 `unknown`)、`column`、`solver_status`(内部口径 `proven→unsat / violated→sat / unproven→unknown`)。`proof_summary` 由实际义务逐条计数,`total = proven + violated + unproven + unknown`(当前 `unknown` 恒 0)、`functions` = 有义务函数数、`collected` = **证明记录是否完整采集**(所有入口完成检查、无 M3022/M3025 加载失败、无 M1/M2 词法语法错误、无输入读取告警且 checked>0;部分失败时 `false` 但 `obligations` 仍保留已成功入口的真实记录,`not_collected:["obligations"]`+`notes` 说明仅部分采集;全部失败时 obligations 空/各计数 0 + `not_collected` + `notes` 说明未采集≠无义务);`proven` **只能是已采集的 QF_LIA Vec 索引边界义务**,不消除 M4003;已完整采集但义务数为 0 时 `notes` 说明证明面口径;`obligations.length = total`。
- **assumptions(本次实际依赖/信任项,真实数据推导)**:`stubs`(`--stub` 实际装载的桩索引条目 `{file,fn,line}`,按 file/line/fn 排序)、`extern_fns`(顶层 `extern [lib] fn`:file/module/fn/line/column/lib)、`host_fns`(顶层 `host fn`:file/module/fn/line/column)、`unsafe`/`asm`(已解析 AST 中**实际出现**的 `UnsafeBlock`/`AsmBlock`:file/module/line/column/最近外层 fn;仅声明 `with unsafe`/`with asm` 或 `Ptr` 签名而无块者不列;仅 `ming cc` 真实执行)、`flags{strict_wasm(含 env MING_WASM_STRICT=1 实际生效值),deny_warnings,warn_unproven_index,no_cache,json,stub}`、`scan{modules,complete,note}`(模块按 absPath 去重;`complete:true` 仅当 modules>0、全部入口完成检查、无 M3022/M3025 加载失败、无 M1xxx/M2xxx 词法语法错误、无输入读取告警;否则 false + note 列出原因并说明「有模块/入口未加载或未完整解析…可能遗漏声明(空数组不代表源码中不存在)」;目录模式 assumptions 的 `file` 归一为模块绝对路径,非目录保持展示路径)、恒有静态数组 `not_claimed`(不证明终止/资源上界/一般功能正确性/运行时内存安全/外部实现正确性/硬件与 JS 运行时正确性;proven 仅指已采集 QF_LIA 边界义务、不消除运行时检查)与 `not_checked`(运行结果/运行时 panic/测试块不在 check;wasm 只在 `--strict-wasm` 验证存活、不执行不证明结果;C 后端/交叉编译不在 check、无 analyze 不写资格;unsafe/asm 仅静态记录、真实执行只在 `ming cc`;运行时契约/eval/未加载模块/外部实现不在静态检查;仅 Vec 索引边界义务进入 obligations)。
- **engines**:`wasm{requested,checked,status,files[{file,status,eligible,reason}],note}`——仅 `requested && 检查无 error` 时真正调用 `wasmLayerStatus`,聚合 `status` 取既有 `wasm_status` 三态 `ok|fallback|none`(否则 `not_checked` + `note` 说明;非 strict 不产生 wasm 结论,静默回落不可见);`--strict-wasm` 回落 exit 2 且逐入口原因在 `files[].reason`。`c{run:false,eligible:"unknown",status:"not_run",note}` 恒不运行、不伪造 C 资格/运行结果。
- **帮助/文档/测试**:usage 的 check 行与说明、`--help` 增补两旗标;`docs/verdict.md` 协议规范;`docs/quickref.md` check 行内补 `--verdict`(保持 ≤400 行不增行);`tests/run.mjs` 新增 §149(`v149.1`–`v149.36`,**36 条**;临时目录 + 一次性 CLI 子进程,登记 `PAR_GROUPS` 组 3,覆盖 schema/键序/ok/error/strict-wasm/proof 同源/stub/extern·host·unsafe·asm/确定性/`--verdict-out` 落盘与失败/互斥/`-` 与缺值/缓存绕过/普通缓存不变/`--json` 组合/`--help` + 审查回归:M3022/部分入口失败、目录/多入口跨目录同名模块的 `module` 身份、导入模块 assumptions、假构造不误报、项目模式、空目录告警口径、源文件覆盖拒绝、含 `=` 的 `--verdict-out`、`--json` 错误路径/`--watch` 互斥/无命令形态)。

### v1.27.0(2026-12-19)·发布配套修复(性能基线)

- **`ming perf` 50k check 取样强制关闭检查缓存(`MING_CHECK_CACHE=0`)**:同一 fixture 在 `measurePerf` 的 3 次取样中,第 2/3 次会命中 `<cwd>/.ming-cache/check`(同一 cwd/fixture),中位数从 ~470ms 假降到 ~147ms、RSS 从 248MB 假降到 48MB——基线失真;`src/perf.js` 只在 perf 的 check 子进程 env 加 `MING_CHECK_CACHE: '0'`(其他指标/命令不变)。同时 `tests/perf.baseline.json` 的 `ming` 元数据同步为 `1.27.0`、`date` 2026-12-19(其余测量值/阈值保持 2026-12-18 实测;`perf --gate` 通过)。由发布验证时 `v145.24` 基线版本锚定失败暴露。

### v1.26.x·工具链(2026-12-16,未发布):plan §23 Wave 1 A1–A4(A1–A4 四件,无语言语义变更,零新增诊断码)

- **A1 `--deny-warnings`**(`ming check` / `ming test`):诊断里出现任意 warning(W3xxx,`severity==='warning'`)→ exit 1(无 error 也失败);无 warning 按原逻辑;不带旗标时行为逐字不变。人读模式 stderr 输出 `--deny-warnings: N 条警告导致失败(exit 1)`;`--json` 下 `ok` 反映"无 error 且无 warning",并附加 `deny_warnings:true` 与 `warnings:N`(additive;不带旗标时 check 单文件 golden JSON 逐字节不变)。
- **A2 `ming check <目录>`**:递归发现 `.ming`(跳过 `.` 开头条目、`_` 开头目录、`node_modules`、`dist`、`.ming-cache`、`testdata`;命令行参数按参数顺序、目录内按字典序;同文件按 `path.resolve` 去重;目录模式下路径统一为绝对路径;指向普通文件的 `.ming` 符号链接收录,目录符号链接/junction 不递归;不可读目录/断链 stderr 告警,JSON 附加 `read_errors`)。逐文件走既有 `Checker` 路径;**诊断按 `(absPath, code, line, col, endCol, message)` 归一(经该次 checker.modules 的 file→absPath 映射)并去重,每诊断只输出一次;per-file `errors/warnings` 只统计归属该文件的诊断;`summary` 基于去重后集合**;`--json` additive `files` / `results` / `summary:{files,errors,warnings}`;文本模式每文件一行 + `已检查 N 个文件:E 个错误,W 个警告`。**空目录口径(check/test 统一)**:仅当全部输入展开后 0 个 `.ming` → 明确报错 + exit 1(JSON 含 `ok:false,error,diagnostics:[]`);有合法输入时忽略空目录、stderr 告警并继续;不存在路径交既有 M3022 诊断(行为不变)。
- **A3 `ming test <目录>`**:递归发现 `.ming` 并逐个跑其中的 `test` 块;目录模式同样诊断归一/去重/归属(被导入模块的警告不记到导入者名下,stderr 每诊断只输出一次);文本模式 `按文件:` 汇总 + 总计;`--json` additive `summary`/`per_file:[{file,passed,failed,errors,warnings}]`;无 test 块 → 明确提示 + exit 0(与既有单文件对齐;带 `--filter` 且无匹配时提示 `无匹配 --filter "..." 的 test`);空目录统一 exit 1(JSON 含 `diagnostics:[]`/`summary`/`per_file:[]`);`--filter/--json/--tree/--no-wasm` 等旗标照常透传。**顺带修复**:`--filter 名`(空格形式)此前未在 `VALUE_FLAGS`,被误当位置文件参数;现已登记(已知副作用:`run f.ming --filter x` 会吞掉 x;`filter` 仅 test 使用)。
- **A4 `ming doctor [--json]`**:新增子命令;逐项 ✓/⚠/✗ 检查 Node 版本(engines)/Ming 版本与 package.json 一致/loadCore/WebAssembly/C 编译器(缺只告警)/tests/docs_check.mjs(运行显示末行;非零 → ✗,超时/ENOBUFS/signal 带 `r.error.code`/message,`maxBuffer:16MB`)/当前目录 ming.toml(有则解析,解析错误 → ✗;无则告警);任一 ✗ → exit 1;`--json` 为纯 JSON;只接受 `--json`(未知旗标/位置参数/`--host` 具名拒绝 exit 1)。
- 测试:tests §134(新增分节,登记 PAR_GROUPS 组 3;覆盖 review 修复:去重/归属、混合输入+空目录、`--filter` 边界、坏 toml、`--deny-warnings` 与 `--strict-wasm`、doctor 参数拒绝等)。
- **A5 `ming api [std.<模块>|<模块>] [函数名] [--json]`(2026-12-16 追加)**:新增 std API 查询子命令;签名/效果单一事实来源 = `src/checker.js` 的 `STD_MODULES`,类型渲染委托 `checker.typeStr`(unit→`()`、函数类型→`(ps) -> ret` 无 `fn` 前缀、future/range 等全部形态覆盖;参数位特殊标记 `outstr`→str、`outbytes`→Vec[u8]、`jsonval`→`(JSON 兼容)`),`panics:`/`cost:` 来自新模块 `src/stdmeta.js`(24 模块 142 函数逐一登记,`tests/docs_check.mjs` 第 9 项强制覆盖无缺无多);`std.sync` 5 函数(占位形状)、`json.parse`/`json.stringify_untrusted` 与 `bin.unpack_*` 6 函数、`base64.encode/decode`、`utf8.decode/encode`(ADR-036 T1)4 函数、`compress.gzip/gunzip`(ADR-036 T3)2 函数(载体分派签名:污载体实参返回污结果,如 `Untrusted[Vec[u8]]` → `Result[Untrusted[i64], str]`)共 19 个用 `STD_SIG_OVERRIDES` 做**渲染文本**覆盖(仅展示面,不改 checker 语义)。人读输出:模块列表 / 每函数 `fn 签名  [effect: …]` + `panics:` + `cost:` 行;`--json` 输出模块列表或函数数组(`effects` 为数组);错误 exit 1(未知模块列可用模块+最接近建议;未知函数给最接近建议;`{ok:false,error}`);`--host`/未知旗标/过多参数具名拒绝。零语言语义变更,零新增诊断码。
- 测试:tests §135(新增分节,登记 PAR_GROUPS 组 3):api 列表/模块/单函数/等价写法/JSON/错误路径/参数纪律/sync 与 json 覆盖签名 + 进程内 `STD_MODULES ↔ STD_META` 一一对应与 142 函数 panics/cost 非空/签名可渲染 + 全模块逐一 CLI `--json` 全字段断言 + typeStr 口径回归(`api time` → `()`,`api net serve` 函数类型)+ 全部非覆盖签名类型串可被 parser 解析的全量往返 + 未知模块最接近建议 + sync.spawn_all M4012 + `bin.unpack_*` 6 载体分派签名 + override 总数 19 口径。
- **A7 fmt 写前往返守卫(2026-12-16 追加;含审查修复 MAJOR-1/2)**:`src/fmt.js` 新增导出 `verifyRoundTrip(file, originalSrc, formattedSrc)`(纯函数、确定性、零新依赖);`bin/ming.js` 的 `cmdFmt` 在 `formatProgram(...)` 之后调用,`FmtError` 走既有 catch(打印 `file:line:col` + `failed++; continue` → 不落盘、exit 1;`--check`/dry-run/--write 同一路径)。校验口径:① **无条件 `parse` 原文与格式化结果**——任何词法/语法诊断即 `FmtError`(修复 fail-open:非法尾逗号 `{ return 1; , }`、asm 外相邻字符串等不再放行);② 行注释流(`parse().comments`:doc 标志+trim 后文本+顺序)与块注释流(全源轻量扫描,含嵌套与字符串插值表达式内部——`lexer` 不记录块注释);③ **无条件规范化 AST 等价**(忽略 `span`/`nameSpan`;`AsmBlock.templates` 拼接归一;`msgRaw` 参与比较防插值契约消息被改;`docs` 不比较——fmt 折叠空行可能合法改变 attachDocs 的「行距≤2」挂载关系,边界已登记,注释流本身的 doc 标志/文本/顺序仍比较)。**fmt 合法归一化放行**:struct/invariant 尾逗号、asm 模板按 `\n` 拆行、重复 `requires`/`ensures` 后者覆盖、raw 前缀 `r"..."` → 普通字符串(值相同;`ming fmt` 既有行为不变);**其余任何语义变化**(语句顺序、`let mut`、效果、契约、字面量/插值/asm 模板文本、raw 值)均抛 `FmtError`。**行为变化**:`fmt --write` 遇含块注释的文件(含字符串插值表达式内的块注释)不再静默删注释,改为拒绝并报错 exit 1(符合 v0.56「无法无损表达必须失败,不得丢代码」);其余文件格式化结果逐字节不变。零新增诊断码,零语言语义变更。
- 测试:tests §136(新增分节,登记 PAR_GROUPS 组 3;共 16 条):正常文件 --check/--write 既有行为与幂等、含块注释 --write 拒绝且文件不变/--check 与 dry-run exit 1、进程内 `verifyRoundTrip` 正常 true + 篡改(删 token/改标识符/改注释文本/删注释)抛 FmtError、多文件一好一坏、字符串字面量含 `/*` 不误判;审查修复补:非法尾逗号与 asm 外相邻字符串负例、语句交换/let mut/效果/requires/ensures/asm 模板/数字/字符串/插值/doc 标记/raw 值篡改负例、插值内块注释 --write 拒绝且文件不变、raw 前缀规范化行为锚点、全源扫描器 r" 的 token 边界回归(for"..." 的 r 不误判 raw:A 真块注释拒绝/带 line:col、B 字符串内 /*x*/ 不误报)。

- **B1 `ming explain` / `ming effects` / LSP hover(std 调用点可见性)(2026-12-16 追加;plan §24 Wave 2)**:新模块 `src/explain.js`(纯静态、确定性、零依赖):`effectsOfFile(file, src)` → `{ok, functions:[{name, line, signature, effects}]}` 列顶层 fn 与 host fn(签名复用 `src/doc.js` 的 `sigType`/`effectNames`,与 `ming doc` 同口径;effects 声明序;async 隐式效果补齐;`host fn` 签名 `host fn name(...) -> ...` + effects `['host','async']`);`explainAt(file, src, line, col?)` → `{ok, found, kind, callee, signature, effects, panics, cost, note?}`:AST 遍历取 span 包含 (line,col) 的最内层 `Call`(定位 span = callee 首 token .. 右括号,endCol 为排他端;行/列 1 基;列省略按行取最内层——包含深度优先、并列取源码序第一个),**建模词法作用域遮蔽**(参数/块内 let/块级本地 fn/for·while-let·match 模式/lambda 形参与捕获;覆盖 StructLit 字段 / MapLit 条目 / StrLit 插值等无 `nt` 包装节点内的调用;块级本地 fn 预登记且体为隔离帧;局部绑定遮蔽同名 std 模块/内建/顶层 fn 返回 `unresolved` + note,不误报),解析:同文件顶层 fn → `fn`(panics/cost null + note;同名顶层重复声明 → unresolved + note M3009)、`host fn` → `hostfn`(effects `['host','async']`,note 需 `with host, async`)、std(仅显式 `use std.<mod>` 绑定/别名 或根命名空间 `std.<mod>.<fn>`;未 use 的 `<mod>.<fn>` 返回 unresolved + note「未导入」)→ `std`(`STD_MODULES` + `stdmeta.js` 的 renderSignature/effectsOf/STD_META;callee 规范化为 `std.<mod>.<fn>`)、内建 → `builtin`、块级本地 fn → `fn`、其余 → `unresolved` + note;语法/词法错误 → `{ok:false,error}`;无调用 → `{ok:true,found:false}`;库层位置校验 line<1/col<1/非整数 → `{ok:false,error}`。CLI:`ming explain <file>:<line>[:<col>] [--json]`(文本含 signature/effects/panics/cost;无调用/格式错/文件不存在/语法错误 exit 1 具名;JSON 错误 `{ok:false,error}`);`ming effects <file> [--json]`(文本每函数一行,JSON `{ok,file,functions}`);两者加入 `HOST_IRRELEVANT_CMDS`,`--host`/未知旗标/多余参数具名拒绝,`--json` 纯 JSON。LSP hover:`src/lsp.js` 在既有声明 hover 之前尝试 `explainAt`,仅 `kind==='std'` 返回 signature + effects + panics + cost(**std 调用位置优先于外层 `FnDecl` 声明 hover**);其余位置既有本地声明 hover 逐字不变,解析失败回退 null。零语言语义变更、零新增诊断码。
- 测试:tests §137(新增分节,登记 PAR_GROUPS 组 3;46 条):explain 本地函数/std(`net.http_get`)/行模式取最内层/无调用/坏格式/文件不存在/语法错误/`--json` 结构 + effects 文本/JSON/无效果函数/空文件/错误路径 + 参数纪律(未知旗标/多余参数/`--host`/JSON 错误) + 进程内直接 import `src/explain.js`(最内层定位、std 三形态、内建/未解析、错误形态、effectsOfFile、effects 声明序、词法遮蔽 A/B/C/D + 参数/for/块作用域 + struct/map/插值包装遮蔽、排他端 `)`/`,`/`;` 边界与 std 嵌套、同行并列按深度+源码序、未 use 负例、`use std.net as std` 别名、host fn、同名顶层重复声明、库层位置校验、while-let/match/lambda 形参与捕获、无 use 遮蔽措辞) + LSP stdio hover(std 命中/本地声明逐字不变/语法错误回退 null/嵌套 std 边界:`)` 归属 inner·outer、调用外位置旧路径、插值内遮蔽不误报 std)。
- 顺带文档同步:§18 `std.io.read_to_end` → `Untrusted[str]`(与 `read_line` 同源同污;v0.77 审查 M1 已翻转实现,§17 来源全景表补行、未覆盖源段改为已补裁——GUIDE 漂移修正)。

- **B2 分配可观测 `--mem-report` / `MING_ALLOC_TRACE=1`(2026-12-17 追加;plan §23 Wave 2 B2 / ADR-034)**:新模块 `src/allocreport.js`(纯函数、零依赖、确定性:`ALLOC_TOP_N=20` / `createAllocTrace` / `recordAlloc` / `finalizeAllocReport` / `formatAllocReportText`;排序全序 alloc↓·count↓·file 码元↑(null 最后)·line↑·col↑,不用 localeCompare;`<unknown>` 桶 `file:null,line:0,col:0`)。`src/interp.js` 基类构造器增 `allocTrace` opt-in 选项、`enableAllocTrace()`(幂等)/`allocReport()`;唯一计费 sink `chargeAllocBytes` 在 `allocBytes += n` 后、`> maxAlloc` 抛 M4011 前调用 `recordAlloc`(越限写 `failure`:同 span、`attempted`=越限时累计分配值,不改判定与异常文本);`n<=0` 不记事件。`src/vm.js` 无需改动(5 个调用点全部经基类 sink,VM tree 腿继承)。`bin/ming.js`:`--mem-report` 布尔旗标(usage 增补;解析无需改)、`MING_ALLOC_TRACE=1` 等价(只认精确 `'1'`,`cmdRun` 入口单次求值)、`emitAllocReport` 构建+格式化+写全程 try/catch 只写 stderr(人读多行文本;`--json` 时 stderr 一行紧凑 JSON,stdout 现有 JSON 零改动)、四处发射点(成功/Panic/RangeError/内部错误 exit 2)在 `emitRunStats` 之前、prebuilt 分支执行前 `enableAllocTrace()`、正允许表拒绝守卫在 help/version 早退之前(仅 `run`(有无文件参数/项目模式)与 `tools <工具>` 接受;其余含 help/version/tools --list 走 `fail` 口径具名拒绝 exit 1;未知工具保留既有错误)、build launcher 加 `MING_ALLOC_TRACE=1` 具名提示且 `--mem-report` 按既有 argv 透传为程序参数、dist runtime 随 interp.js 拷贝 `allocreport.js`。**口径**:单位=配额单位(非字节/非 RSS);与所选引擎自身 `--max-alloc` 同源、同失败位置;**不承诺三引擎数值相同**(`strcat` 夹具默认 total=2、`--no-wasm`/`--tree` total=4;#77 模块 const 池已由 v1.27.2 §160 对齐,不再分歧);C 后端/test/worker/eval/build 产物不覆盖并如实登记;`proc.exec` 子进程继承 `MING_ALLOC_TRACE` 风险登记(GUIDE §19 建议用旗标)。零新增诊断码、零语言语义变更;§138 新 36 条(登记 PAR_GROUPS 组 3);docs/quickref.md 同步 run 行与资源门禁行。

- **B5 `ming check --watch`(2026-12-17 追加;plan §25 Wave 2)**:**开发期文件监听**(仅开发期便利;watch 输出不承诺确定性,不进测试确定性口径)。`bin/ming.js` 新增 `cmdCheckWatch`:先走一次与普通 `ming check` 完全相同的 `cmdCheck` 路径(去掉 watch 旗标后调用同一入口,不复制检查逻辑),随后保持进程监听,变更去抖约 100ms 后重新调用 `cmdCheck` 并重建同样输出(重检查前 `clearSourceCache()`——`src/diag.js` 的 `sourceLineCache` 跨检查不失效,不清理会让诊断摘录显示旧文件内容)。**监听对象**:文件参数所在目录(非递归)+ 目录参数自身(递归);**项目模式**(无文件/目录参数)监听 `ming.toml` 所在项目根(递归)并每次重检查前重新走 `projectEntry` 重读清单(`entry` 改变生效、imported 子目录变更触发、`ming.toml` 变更触发重读);只响应 `.ming`、`ming.toml` 与已检查文件,忽略 `.`/`_` 开头目录(对齐 `discoverMingFiles`)与 `node_modules`/`dist`/`.ming-cache`/`testdata`。**前置错误 vs 源诊断**:`cmdCheck` 新增可选 status 收集器(`failFatal` 标记前置参数/配置/输入错误:proof-format/proof-manifest 用法、stub 不可读/格式错、strict-wasm 冲突、清单入口缺失/清单诊断、watch 显式输入路径不存在);watcher 先于首检建立以消除启动窗口(首检期间事件经 pending/queued 追赶),初始检查 status.fatal → cleanup 关闭 watcher 后具名 exit 1(不挂起、无 `[watch]` 头);源诊断 error(exit 1)与 `--strict-wasm` 回落(exit 2)继续监听。同时修复 pre-existing 坏清单崩溃:`projectEntry` 打印 `found.diags` 前 `await loadCore()`(否则 `formatDiag is not a function` TypeError),main 的 run/check/test/cc 对 `files===null`(清单诊断已由 projectEntry 输出)统一 `return 1`;坏 `ming.toml` 现报 M5001 具名 exit 1。watch 只监听已存在的显式输入路径(不隐式监听未来创建的文件;要监听新文件用已存在的目录参数)。**平台边界**:优先 `fs.watch(dir,{recursive:true})`;throw 时退化为该目录的非递归监听(具名 stderr 提示,不崩),不承诺跨平台完整递归。**输出**:启动时 stderr `[watch] 监听中: <目录列表>;已检查 N 个文件(...)`;每次重检查前 stderr `[watch] 文件变更: <路径,...>`。**生命周期**:诊断(含 error)不退出;SIGINT/SIGTERM 关闭 watcher、清除定时器后 exit 0(Windows 自动化测试仅断言进程终止——外部 `child.kill('SIGINT')` 为平台强制终止,真实控制台 Ctrl+C 走 SIGINT 处理器);无法建立任何监听目录时首次检查后具名退出 1。**旗标纪律**:`--watch` 仅 `check` 接受,与 `--json` 互斥(具名错误 exit 1;`--json` 下按既有 `fail` 口径输出 `{ok:false,error}`),其他命令/`help`/`--help`/`version`/无命令(`ming --watch`)/坏命令带 `--watch` 具名拒绝 exit 1;不带 `--watch` 时输出/退出码逐字节不变。usage 增补 `--watch` 与说明;GUIDE §19 增行;docs/quickref.md check 行内加 `--watch`(仍 ≤400 行)。零新增诊断码、零语言语义变更;§139 新 13 条(登记 `PAR_GROUPS` 组 3)。
- **B3 T1 `std.base64` / `std.utf8` / `std.unicode`(2026-12-17 追加;ADR-036 Wave 2 B3 T1)**:新增 **3 个纯函数模块 11 函数**(零效果、零新 M 码、零新污点载体、不改 compiler/artifact;wasm 无新导入、C 无新发射)。`std.base64`:`encode`(RFC 4648 标准字母表 + 固定 `=` 填充、无换行、空 → `""`)/`decode`(严格:长度须 4 的倍数、只收 ASCII 标准字母与末尾 1–2 位 `=`、同 quadruple 数据字符 2/3/4、**非零尾随位 Err**、`""` → `Ok([])`;与 `Buffer.from(s,'base64')` 宽松行为故意不同)。`std.utf8`:`is_valid`(严格:拒过长/代理项编码/>U+10FFFF/截断/游离续字节/非法续字节,BOM 作内容允许)/`decode`(严格解码,保留 BOM,Err = `utf8:字节偏移 N: <固定原因>`)/`encode`(严格编码,孤立代理项 Err 位置 = UTF-16 索引;与既有 `str.to_bytes` 的 U+FFFD 宽松替换并存、GUIDE 明示)/`char_count`(数标量值、不建 str)/`char_boundary`(结构边界,不校整串)。`std.unicode`:`char_len`(与 `s.char_len()` **共用同一 helper** `charLenOf`,孤立代理项按 1 码点)/`codepoints`(孤立代理项按 UTF-16 码元值 0xD800–0xDFFF 出现)/`is_scalar`/`from_codepoint`(标量值域 0..0x10FFFF 且非 0xD800..0xDFFF,Err 只报值域)。**载体感知(D4)**:`base64.encode/decode` 与 `utf8.decode/encode` 在 `checkStdCall` 按实参载体分派净/污返回(污进污出;输出 `__taint` + 污字节元素 i64 标签,与 `fs.read_bytes`/`str.to_bytes` 同形);`utf8.is_valid/char_count/char_boundary`(`'outbytes'`)、`unicode.char_len`(`'outstr'`)接受污载体返回净标量;`Err` 恒净 `str` 且文本只含 0 基位置/长度/固定原因、不回显输入。**纯函数只读实参(§6.7)**:全部 helper 定义在 `class Interp` 外(不改 §132 tree 生成器化静态清单锁),tree/VM 调用前后快照不变。**计费(§6.5)**:encode/utf8.decode/from_codepoint 按输出 UTF-16 长度、decode/utf8.encode 按输出字节(元素)数、codepoints 按输出元素数,结果创建后 `chargeAllocBytes(n, 调用点 span)`;is_valid/char_count/char_boundary/char_len/is_scalar 0;`panics:` 仅 `M4011`(谓词/计数/边界为无)。**工具面自动**:`STD_MODULES`/`STD_META`/`STD_SIG_OVERRIDES`(新增 base64 2 + utf8 2 = 4 条)→ `ming api`/`ming explain`/LSP 补全与 hover;`STD_META` 新增 11 条、`STD_MODULE_DESC` 3 条;写死计数同步 **24 模块/142 函数/19 override**(§135 v135.26 由 13 改 19)。**引擎矩阵**:tree/VM 共用 `callStd`;wasm 无新导入——数值/str 可资格 helper 内调用 `--strict-wasm` → emit 期 `非直接调用` 回落 exit 2,shape 级不资格 `Vec[u8]` helper → `wasm_status:"none"` exit 0,main 带 io 直调 → none exit 0;`ming cc --emit-c` → exit 1 `C1 不支持`;`ming build` 产物由 VM `callStd` 运行,输出与 tree 逐字一致。**测试**:tests §140(新增分节,登记 `PAR_GROUPS` 组 3;24 条):base64/utf8/unicode 正反例与三引擎逐字(含 base64 规范唯一性 `encode(decode(x))==x` 对拍、UTF-8 过长 3/4 字节与 4 字节截断向量、非零字节偏移 Err、`非法续字节` vs `游离续字节` 区分、非 BMP 前缀后 UTF-16 位置 2/3)、Err 不回显输入、strict-wasm 两形态、cc、AOT、api/explain/LSP、实参不可变(clean+污+Vec Err/孤立代理项 Err 失败路径)、载体污点正反例(M3049)、进程内 `Interp.callStd` 运行时污标记直接断言(`__taint` + 元素 i64/u8 标签、Err 净 str)、净/污编译期约束、`--mem-report`/`--max-alloc` 计费;`docs/quickref.md` 新增 1 行(std 表)并压缩诊断码 2 行为 1 行(仍 398 行 ≤400);零新增诊断码、零语言语义变更。

- **B3 T3 `std.compress`(2026-12-17 追加;ADR-036 Wave 2 B3 T3)**:新增 **1 个纯函数模块 2 函数**(零效果、零新 M 码、零新污点载体;依赖 Node 内置 `node:zlib`,零第三方;不改 compiler/artifact;wasm 无新导入、C 无新发射)。`gzip`:单成员、level 6、**头归一**(MTIME 4–7=0、OS 9=255)、成功输出按字节计费、污入污出、zlib 内部失败固定 `compress:gzip 压缩失败`(不透传英文消息);`gunzip`:必填 `max_out`(合法域 `1..268435456`,0/负数/>上限 → `Err` 且 0 不传 zlib)、`zlib.gunzipSync(..., {maxOutputLength, info: true})`、`engine.bytesWritten === buf.length` 校验(任何尾随字节含 0 填充及其后垃圾 → `compress:非法 gzip 数据`;合法流末字节 0/非 0 均 Ok)、超限 → `compress:解压输出超过上限`、`ERR_OUT_OF_RANGE` 防御 → `compress:解压参数非法`、未知 zlib 错误兜底 `compress:gzip 内部错误`;Err 恒净 `str` 且不含输入内容;成功解压后按输出字节计费;污入污出。`STD_META` 新增 2 条、`STD_MODULE_DESC` 1 条、`STD_SIG_OVERRIDES` 新增 2 条;写死计数同步 **24 模块/142 函数/19 override**(`v140.12` 22/139→24/142;`v135.26` 17→19)。**诚实边界**:不承诺跨 Node/zlib 版本压缩字节相同;`--max-alloc` 在成功解压后计费,zlib 临时输出峰值由 `max_out` 约束(不阻止瞬间内存,ADR §4.3/§6.5)。**测试**:tests §141(新增分节,登记 `PAR_GROUPS` 组 3;20 条):往返(空/"hello"/0..255/伪随机)/头字段归一/同进程确定性/多成员/尾随垃圾(非零、单个/多个 0 填充、0 填充后接垃圾、多成员+尾随)/截断/空/坏 CRC → 固定 Err/合法 gzip 末字节非 0(16 MiB 解压流)仍 Ok/max_out 边界(0、1、4、5、6、100、256MiB、256MiB+1)/Err 不回显/污入污出/实参不可变(成功+失败)/`--mem-report` 按输出字节计费与 Err 路径 0/`--max-alloc` M4011 调用点 span/`--strict-wasm` 两形态/cc C1/AOT/api/explain/M3049 正反例/既有 M3005 M3002/进程内运行时 `__taint`+i64 标签;`docs/quickref.md` std 表合并行(仍 398 行 ≤400)。
- **B3 T4 `std.flag`(2026-12-17 追加;ADR-036 Wave 2 B3 T4)**:新增 **1 个纯函数模块 1 函数**(零效果、零新 M 码、零新污点载体;不改 compiler/artifact;wasm 无新导入、C 无新发射)。`flag.parse(args: Vec[Untrusted[str]], bools: Vec[str], values: Vec[str]) -> Result[(Map[str, Untrusted[str]], Vec[Untrusted[str]]), str]`:仅长选项 `--name`(bool)与 `--name=value` / `--name value`(value);不支持短选项;`--` 后全为位置参数;单独 `-` 是位置参数;未声明 `-` 开头 token → `Err`;value 选项取下一 token(即使以 `-` 开头,如 `--n -5`),缺失 → `Err`;bool 带 `=...` → `Err`;重复同名最后一次胜出、Map 插入序保持首次出现位置;`Err` 只含 0 基位置与固定原因、不回显 token(恒净 `str`);spec 非法(空名/重复名/同时出现在 bools 与 values/名字含 `=` 或空白)→ `M4001` panic(spec 是净值可进消息);返回键来自干净 spec、值/位置参数保持 `Untrusted[str]`(bool 出现时值为 `"true"`;value 为 argv 原串;可继续 `parse_i64`/`sanitize_cli_path`/出向透传;净槽 M3049);**全部输出统一运行时 `taintStr` 打标**(bool 合成值/value/positional 均 `__taint===true`;真实 main argv 运行时无 `__taint` 的既有口径已在 §18 登记);计费 = Map 条目 + positional 元素各 1(值字符串复用 argv 不重复计费,不因 `taintStr` 额外计费),`Err` 路径 0;`panics:` `M4001(非法 spec), M4011(内存配额)`。`STD_META` 新增 1 条、`STD_MODULE_DESC` 1 条(无 override);`v140.12`/`v135.26` 计数已同步。**测试**:tests §142(新增分节,登记 `PAR_GROUPS` 组 3;18 条):19 组语法矩阵(tree/VM/--no-wasm)/Err 不回显/7 例 spec M4001/污点 M3049 正反例(sanitize/parse_i64/fs 写入)/`--mem-report` 计费与长值不重复计费/`--max-alloc` M4011 调用点 span/`--strict-wasm` 两形态/cc C1/AOT(带 argv)/api/explain/实参不可变/进程内运行时污值+Map 插入序/bool+value+positional 运行时污标记行为回归/既有 M3005 M3002;套件 2463 项全绿。

- **B3 T5 急切 iterator 适配器 `Vec.take/skip/enumerate/zip`(2026-12-17 追加;ADR-036 Wave 2 B3 T5)**:Vec 方法面新增 4 个非 mut 方法(零新类型/零新诊断码/零新 std 模块;`STD_MODULES`/`STD_META`/`STD_SIG_OVERRIDES` 与计数 **24/142/19** 不变,`src/stdmeta.js` 零改动):`take(n: i64) -> Vec[T]`(前 `min(max(n,0),len)` 个;`n ≤ 0` 空、`n ≥ len` 全量,不 panic、不越界索引)、`skip(n: i64) -> Vec[T]`(跳过前 `min(max(n,0),len)` 个;`n ≤ 0` 全量、`n ≥ len` 空)、`enumerate() -> Vec[(i64, T)]`(0 基索引、保序)、`zip(other: Vec[U]) -> Vec[(T, U)]`(长度 `min(len, other.len)`、保序,`U` 由实参推断)。四个方法**急切**返回新 Vec(非惰性;无 `std.iter`/`Iterator[T]`/闭包),不修改接收者/实参,返回前逐元素深拷贝(结果不共享元素引用,不依赖绑定隔离)。checker:`METHOD_NAMES.vec` + `vecMethod` 4 分支(M3002/M3005 既有码;未知方法 M3015 仍给 nearest 建议;`zip` 实参先独立推断再绑定 `U`,内联 `v.zip(["a","b"])` 可推断,空字面量仍需标注 M3003)。interp:`vecMethodImpl` 4 分支,按输出元素数计费(调用点 span,`--max-alloc` 超限 M4011;空结果 0;`__elemTy` 随 take/skip 保留)。引擎:tree/VM 共用 `callMethod`/`vecMethodImpl`;wasm 无新导入(eligible helper 内调用 → `--strict-wasm` 非直接调用回落 exit 2;shape 不资格 → none exit 0);`ming cc --emit-c` exit 1 `C1 不支持`(既有口径,不改 cbackend);AOT 由 VM `callMethod` 执行、输出与 tree 逐字一致。工具面:`ming explain` 对 Vec 方法仍 `unresolved`(不假冒 std);LSP 本地 Vec 值的方法补全仍为空,不新增内置方法补全。**测试**:tests §143(新增分节,登记 `PAR_GROUPS` 组 3;22 条):take/skip 边界矩阵(0/负/1/中间/len/len+1/i64 极大值/空 Vec/u8 窄元素)、enumerate 索引与元组解构、zip 等长/左长/右长/空、类型推断(Vec[i64]/Vec[str]/Vec[Vec[i64]]/Vec[Map[str,i64]]/内联字面量/显式标注)、struct/tuple/Result 元素、既有 map/filter/fold/join/slice/clone/contains/index_of/min/max/sort 回归、接收者/实参不变、嵌套元素值语义隔离、check 诊断(M3002×5 + M3005×6,无其它 error 码)、M3015 nearest、`--mem-report`(17/6 与空结果 0,三腿一致)、`--max-alloc` 四方法 M4011 调用点 span(VM/tree)、strict-wasm 三形态、cc C1、AOT build+run、`ming api` 24/142/19 且无 `std.iter`、explain unresolved 与 LSP 本地 Vec 方法补全为空;套件 2485 项全绿。

- **B3 T2 Option C collections(最大堆/位操作/Set-on-Map;2026-12-18 追加;ADR-036 Wave 2 B3 T2 默认推荐路径)**:既有 `Vec[T]`/`Map[K,V]` 方法面扩展,零新类型/关键字/诊断码/效果/std 模块;`src/stdmeta.js` 零改动,`STD_MODULES`/`STD_META`/`STD_SIG_OVERRIDES` 与计数 **24/142/19** 不变(`src/checker.js` + `src/interp.js` 实现)。**BinaryHeap → `Vec[T]` 最大堆**:`heap_push(x: T) -> ()`(上滤 O(log n))、`heap_pop() -> Option[T]`(下滤 O(log n),空堆 None,取出元素同 `Vec.pop` 口径)、`heap_peek() -> Option[T]`(O(1),空堆 None,访问器返回副本)、`heapify() -> ()`(自底向上 O(n),空 Vec 无事、已是堆幂等);堆顶 = 最大值;`T` 限整数/浮点/str(与 `.sort()` 同口径:数值 `</>`、str UTF-16 码元字典序、NaN 比较返回 0 同 sort 口径不额外定义;其他元素类型 M3008 消息含方法名);`heap_push/heap_pop/heapify` ∈ `MUT_METHODS`(非 mut 接收者既有 M3004),`heap_peek` 非 mut;重复值保留;原地 mut 语义与值语义(副本/传参隔离)沿用 Vec;计费 §6.5 仅 `heap_push` 新元素按 1 计(`chargeAllocBytes(1, 调用点 span)`,超限 M4011),pop/peek/heapify 0。**BitSet → `Vec[u8]` 位操作**:`bit_set(i: i64) -> ()`/`bit_clear(i: i64) -> ()`(mut,∈ `MUT_METHODS`)、`bit_test(i: i64) -> bool`/`bit_count() -> i64`(非 mut);**小端位序**(bit i → 字节 `i/8` 的 `1<<(i%8)`,bit 0 = LSB);仅允许 `Vec[u8]`(其他元素类型 M3008);索引须 i64(M3002)/arity M3005;越界 `i<0 || i>=len*8` → 既有 **M4003** panic(exit 101,调用点 span,消息 `方法名 索引越界:长度 N(位数 N*8),访问 I`;空 Vec 的 test/set/clear 均 M4003,`bit_count` 空 → 0;索引以 BigInt 比较,i64 max 不溢出);set/clear 保持 u8 标签(0..255);四者计费 0。**Set-on-Map**:文档化 `Map[K,bool]` 用既有 `set(k,true)`/`has`/`delete`/`len`/`is_empty`/`clear` 作集合(`has` 判键存在,约定只存 true);只承诺 **str/bool/f64** 键(整数键受 R2 预存缺陷影响不承诺,不断言 `Map[i64,bool]`);`Map.add`/`Map.remove` 可选项未做;无 O(1) Deque/`push_front`/`pop_front`(Vec 前端 `insert(0)`/`remove(0)` 为 O(n) 仅登记);非 `std.collections` 模块。checker:`MUT_METHODS` + `METHOD_NAMES.vec` 加 8 名字 + `vecMethod` 分派(元素限制/arity/实参类型);interp:`vecMethodImpl` 实现 + 模块级 `heapCmp/heapSiftUp/heapSiftDown` helper;tree/VM 共用 `callMethod`,wasm 无新导入(可资格数值 helper 内调用 → `--strict-wasm` `非直接调用` 回落 exit 2 点名 helper;shape 级不资格 helper → `wasm_status:"none"` exit 0;main 带 io → none exit 0),`ming cc --emit-c` 八方法均 exit 1 `C1 不支持` 不产 C,AOT 由 VM `callMethod` 执行(不改 wire/版本,输出与 tree 逐字一致)。工具面:`ming explain` 对 `heap_push`/`bit_set` 仍 `unresolved`;LSP 本地 Vec 方法补全仍为空(不新增内置方法补全)。文档:GUIDE §10 方法表/§18「collections 的 Option C 用法」;quickref Vec 方法行内补名字(行数保持 398);ADR-036 §7 T2 实施状态。**测试**:tests §144(新增分节,登记 `PAR_GROUPS` 组 3;25 条):堆基础/空堆/负数/重复、固定种子 LCG 40 值与 JS 参考堆逐次对拍(两段非增)、float/str/int 与 heapify 幂等/空 heapify/u8、mut 原地与副本/传参值语义、类型限制(7×M3008)、非 mut 拒绝(5×M3004)+只读合法、MUT_METHODS/METHOD_NAMES 登记与 arity/实参诊断(8×M3005+3×M3002)、未知方法 M3015 nearest、位操作 LSB 位序/跨字节/边界 len*8-1/空 bit_count/只读、越界 7 例 M4003(exit 101/stderr 三引擎逐字/--json line col)、位元素限制(7×M3008)、进程内 u8 标签与堆 Option 表示、位 mut/值语义、`--mem-report`(仅 Vec 字面量 3+2 与 heap_push 1;total=6/events=3/三引擎一致)、0 计费 --max-alloc 通过、heap_push 超限 M4011 3:16(VM/tree)、strict-wasm 形态 a/b/main(4 个探针 + 2 个 shape 不资格 helper + main io)、cc 八方法 C1、AOT build+run、Set-on-Map 三键型三引擎、`ming api` 24/142/19 无 collections、explain unresolved 与 LSP 补全空、既有 Vec/Map 方法回归;套件 2510 项全绿。

- **C1 性能/内存预算 `ming perf` + 实测优化(2026-12-18 追加;plan.md §26.1)**:新模块 `src/perf.js`(纯函数 + 可注入 runner,零依赖):`PERF_KEYS`/`makePerfFixture`(默认 50,000 条 `x = x + <i%97>;` 赋值语句,50,004 行,确定性)/`writePerfFixture`/`measurePerf`(同步 runner 默认 `spawnSync`;`node -e 0`、`ming version`、`ming run examples/hello.ming`、`ming check <fixture>` 各取样中位,check 子进程 env 加 `MING_PERF_RSS=1`,stderr 末行 `MING_PERF_RSS_KB=<maxRSS KB>`→KB/1024;解析失败 `peak_rss_mb:null` 不崩;`startup_overhead_ms=max(0,round1(startup−node_boot))`;临时目录 finally 清理;check/run 子进程非 0/启动错误 → throw 具名)/`evaluatePerf`(`{ok,breaches:[{metric,value,limit,ratio}],checked,skipped}`;严格 `value > limit`;`opts.quick` 只核 `PERF_GATE_CORE` 三项;缺指标进 `skipped`;limit=0 时 ratio=null)/`computeLimits`(startup/check/run/overhead ×1.5、peak_rss ×1.3、ceil、下限 1)/`saveBaseline`/`loadBaseline`/`perfDate`(`MING_PERF_DATE` 优先)/`formatPerfText`。`bin/ming.js`:`perf` 子命令(人读多行/`--json` 固定键 `{date,node,ming,quick,metrics,limits,gate}`;`--gate` 对比 `tests/perf.baseline.json`/`--baseline`;breach → stdout 完整输出 + stderr `FAIL <metric>: <value> > <limit> (ratio <r>)` + exit 1;`--write-baseline [path]`/`--write-baseline=<path>` 写 `{schema:'ming-perf-baseline-v1',date,node,ming,quick,metrics,budgets,limits}`;`--limit-startup-ms/--limit-check-ms/--limit-rss-mb` 覆盖阈值,parseArgs 新增 FLOAT_FLAGS 允许非负小数 + `--baseline/--count` 取值旗标;`--count 1..50`;未知旗标/位置参数/`--host` 具名拒绝;usage 增行;`HOST_IRRELEVANT_CMDS` 加 `perf`);`MING_PERF_RSS=1` 时 bin 顶层注册 `process.on('exit')` 用 `fs.writeSync(2,…)` 写一行(默认零输出;不污染 check 的 stdout/JSON)。`tests/perf.baseline.json`(2026-12-18 本机 full 实测,Node v24.11.0/Ming 1.26.0:metrics node_boot 109.7/startup 128.8/overhead 19.1/check_50k 470/run_hello 189.3/peak_rss 248.0;limits startup 194/check_50k 705/peak_rss 323/run_hello 284/overhead 29/node_boot 165)。**实测优化(先 profile 后改;同机 Node v24.11.0 win32-x64)**:① **按命令惰性加载**(`bin/ming.js` 把一次性 `loadCore` 9 模块拆为 `loadDiagCore/loadParseCore/loadCheckCore/loadCompileCore/loadBuildCore/loadRunCore/loadProofSmtCore`;plain check 不再加载 interp/vm/compiler/artifact/wasm/proofsmt,`proofsmt` 仅 `check --proof-format smt-lib` 加载(cert 经 lazyProofcert 自带),`--strict-wasm` 才加载 compile+wasm,cc 加载 compile 核,build 不加载 vm,fmt/doc 仅 parse+diag,projectEntry 仅 diag,doctor 与导出 `loadCore()` 保持全量语义,`allocreport` 从顶层静态 import 改为 `emitAllocReport` 内 await 惰性导入)。同窗口前后(7 轮中位,旧=HEAD vs 新=当前,交替对照;`node -e 0` 对照 82.3→82.5ms):`version` 94.9→89.3ms(−5.8%)、`api` 100.9→97.0ms、`doctor` 257.3→258.8ms(不变)、`check hello` 115.0→108.3ms(−5.8%)且 RSS 48.8→47.0MB、`check 50k` 344.1→304.3ms(−11.6%)且 RSS 250.0→247.8MB、`run hello` 128.9→121.1ms(−6.0%)。惰性加载单独观测窗(node boot 122–123ms):check hello 182.0→159.9ms/RSS 48.5→46.5MB、check 50k 579.0→519.6ms、version 137.9→135.6ms、api 155.8→154.2ms、run hello 190.6→193.3ms(噪声内不变)。② **checker 热路径**(`--cpu-prof` 50k check:exprIsLinear 6–8% self + GC 15–21%):`exprIsLinear` 叶子快路径(Ident/IntLit/FloatLit/BoolLit 无子表达式直接 true,不再每叶子 `Object.keys` 分配);`linOfExpr`/`linOfBoundExpr` 复用已存线性形式的系数 Map 与模块级只读空表 `EMPTY_LIN_COEFFS`(全部代数 helper `linAdd/linMulConst/substLinearForm` 只新建 Map 不改输入,已逐点核验;语义不变,零诊断码/消息/位置变化)。进程内 warm `new Checker(50k).run()` 交替 9 轮中位 207.6→179.9ms(−13.3%;min 189.7→156.0);树/VM 输出与契约/循环回归 §145 v145.25、全量套件与 fuzz 0 分歧。**否决项(如实记录)**:`exprIsLinear` WeakMap/Symbol 记忆实测更慢(WeakMap 版 228.1ms、Symbol 版 124.9ms vs 原 120.4ms/leaf 103.7ms;哈希/隐藏类开销 > Object.keys)→ 只保留叶子快路径。**诚实差距**:`node -e 0` ≈78–82ms 是 Node 启动硬底(未做 SEA,CLI 无法消除);`ming version` 89.3ms 中约 7ms 为工具链开销;`check_50k` ≈304ms 主要由 parser/checker/GC 构成(未改 lexer/VM/C 后端);未达 10x,只报告实测倍数。**测试**:tests §145(25 条,登记 `PAR_GROUPS` 组 3):fixture 确定性/默认 50,004 行、writePerfFixture、注入 runner 的 measurePerf(full 12 次/quick 4 次/`--count`/RSS 100MB/null/失败 throw+临时目录清理/无 ming-perf-* 残留)、evaluatePerf 通过/等号/越界字段/quick 只核三项/skipped/ratio null、computeLimits 余量、baseline 往返/坏输入 null/date/median/formatPerfText、CLI `--quick --json` 键集/正数/gate null/无残留/耗时、`--gate` 宽松上限 quick 通过、`--gate --limit-startup-ms 0.001` 越界 JSON 合法+stderr FAIL、`--write-baseline <tmp>` 文本模式写文件/预算公式/仓库基线未改、旗标/参数/`--host`/help 拒绝、`MING_PERF_RSS=1` 钩子对 version 与 check --json 不污染 stdout、仓库基线可解析、checker 优化行为回归(requires/ensures/while/if/for+索引三引擎一致);docs:本表 + quickref 行内 + CI perf 步骤;`docs_check` 26/26;全量 2535/0。

- **C3 交叉编译目标 `ming cc --target <triple>` / `--target-list`(2026-12-18 追加;plan.md §26.3)**:新模块 `src/crosstarget.js`(零依赖;纯函数 + 可注入 probe):`SUPPORTED_TARGETS`(7 目标:x86_64-windows-gnu/i686-windows-gnu/x86_64-linux-gnu/aarch64-linux-gnu/x86_64-linux-musl/x86_64-macos/aarch64-macos)/`TARGET_INFO`(os/arch/abi/exeSuffix/desc)/`targetList()`(副本)/`isSupportedTarget`/`targetExeSuffix`/`hostTargetFor(platform,arch)`(win32 x64/ia32、linux x64/arm64、darwin x64/arm64,其余 null)/`hostTarget()`/`resolveCrossCC(target,{env,probe,host})`/`compilerArgs(target,resolved,{cfile,out,staticLink})`/`describeTargetList({host})`。**选择优先级**:① `MING_CROSS_CC`(任意 target 含宿主,强制使用不探测;`MING_CROSS_CC_FLAGS` 空格切分附加参数)② 同宿主目标(target===host):`MING_CC` → `gcc`/`clang`/`cc` → 已知便携位置(`C:/w64devkit/bin/gcc.exe` 等)③ 交叉目标(非宿主;`MING_CC` 不用于交叉目标):`zig`(`probe('zig',['version'])` → `{kind:'zig',cc:'zig',args:['cc','-target',<triple>]}`)→ `<triple>-gcc`(windows 别名 x86_64-w64-mingw32-gcc/i686-w64-mingw32-gcc)→ `<triple>-clang`;均不可用 → `{ok:false,error}` 含已尝试列表/host/`Fix`/`--target-list`。`compilerArgs` = `[...resolved.args,'-O2',...(static?'-static':[]),cfile,'-o',out,'-lm',...(target os windows?'-lws2_32':[])]`。`bin/ming.js`:`VALUE_FLAGS` 加 `target`;usage cc 行 + 说明;`cc --target-list` 先于 `projectEntry` 处理(不要求文件;文本/`--json` `{ok:true,host,targets:[{target,os,arch,abi,exeSuffix,desc,host}]}`,忽略其余位置参数)exit 0;`cmdCC` 在 `--emit-c` 后解析工具链(未知目标/无工具链 → `fail` 具名 exit 1,不建输出目录/不写 .c/不产 exe;`--emit-c` 忽略 target 不要求工具链);输出后缀按 target(windows `.exe`);`--no-run --json` additive `target/cc/kind`;无 `--target` 路径逐字保持既有本机探测/编译/输出。**限制**:仅 C 后端(未列 wasm);交叉产物通常不能在宿主直接运行(`--no-run`);macOS 目标需 SDK 或 zig;不自动下载工具链。零新增诊断码/零语言语义变更;**测试**:§146 新 19 条(登记 `PAR_GROUPS` 组 3:模块单测 SUPPORTED_TARGETS/TARGET_INFO/hostTargetFor 矩阵/未知目标不探测/MING_CROSS_CC 优先+FLAGS/MING_CC 仅宿主/本机探测回落+无编译器/zig/<triple>-gcc+别名+clang/无工具链错误文本/compilerArgs+suffix/describeTargetList;CLI --target-list 文本+JSON、带文件参数、未知 target 文本+JSON 且无产物、交叉无工具链(PATH 清空)文本+JSON 且无产物、--emit-c --target 与 plain 逐字节同、--target 缺值、宿主 target --no-run --json+运行与 tree 一致、MING_CROSS_CC 强制不回落);顺带集成修复 §78 v78.6 examples+tools 44→45(含 Wave 3 C2 `examples/web_fib.ming`);docs:本表两行 + quickref 行内 + README/AGENTS/plan 同步;`docs_check` 26/26;全量 2558/0。

- **C2 Web 目标 `ming build --target web`(2026-12-18 追加;plan.md §26.4)**:新模块 `src/webtarget.js`(构建期 Node 模块 + 内联纯浏览器运行时,零第三方依赖;导出 `WEB_TARGET_VERSION=1` / `WEB_FILES` / `WEB_NO_ELIGIBLE_MSG` / `WebTargetError` / `webExportList` / `renderWebTarget` / `buildWebTarget` / `formatWebManifest` / `typeLabel` / `readMingVersion` / `defaultWebOutDir`):资格单一事实来源 `src/wasm.js` 的 `analyzeEligibility` + `tryCompileWasm`(与 VM 严格一致;编译前克隆 `compiled.spans`,避免 `spanId` 追加导致重复构建字节漂移);产物 `index.html`(自包含:标题/说明/函数卡片(number/text 输入、调用按钮、结果/错误区)/内联 CSS/内联经典脚本 + 内联 base64 wasm + manifest;无 CDN/外网 URL/无 `eval`/`innerHTML`;标题/函数名 HTML 转义;`file://` 双击可用)+ `ming-web.js`(纯 ESM 同一运行时:导出 `createRuntime`/`createEmbeddedRuntime`/`boot`/`attachUi`/`functions`/`program`;浏览器自动 boot 并挂 `window.MingWeb={call,callRaw,functions,ready}`;Node import 不触发 boot)+ `app.wasm` + `program.json`(`target:'web'`/`version:1`/`ming`/`title`/`functions:[{name,wasm,exportName,fnIndex,nParams,params,paramNames,ret}]`,声明序,未覆盖函数 `wasm:false`+`reason:'不在 wasm 机会集合'`);确定性(同输入逐字节相同,无时间戳/随机)。**运行时 glue(82 项 `ming.*` 导入)**:tick(步数 +50/墙钟轮询)/panic_m4002+m4004+_op(操作数组消息与 VM 逐字)/math 22(`MATH_IMPORTS` 同源映射含 `ln→Math.log`)/str_const+cat+eq+len/vec_*/map_*/ming_alloc+grow+copy_vec+alloc_elem/str_from_i64·f64·bool+比较+trim/replace/contains/starts/ends/map_key_at+map_has/vecstr_get/panic_m4003·m4003w·m4006+expect/res_new_*+res_unwrap_*/frame_push+pop;BigInt/Number、`strTable`/`objTable`、线性内存 bump 与 `paramTop` 复位、配额默认(Infinity/268435456/600000)与 `vm.js` 一致;错误路径 M4004/M4002/M4003/M4007 消息与 CLI/tree 逐字一致。**CLI(`bin/ming.js`)**:`ming build --target web [file.ming] [--out <目录>] [--title <文本>] [--json]`(VALUE_FLAGS 加 `title`;`--target` 仅 build/cc 接受,其余命令具名拒绝;`--clean-cache` 与 web 互斥 exit 1;`--with-source`/`--no-opt`/`--no-dist` 忽略并在人读 stderr 注明);文件模式或项目模式(ming.toml 入口)默认输出 `<项目根或 cwd>/dist/web`;`--json` stdout 纯 JSON `{ok:true,target:'web',out,files,diagnostics,manifest:{…wasm_functions,total_functions,functions概要}}`;无 eligible 函数 → `web 目标: 程序没有 wasm 可资格函数(需要纯数值/str 函数;无 io/fs/net)` exit 1 不落盘;未知 target → `未知目标 "X"(可用: web, native)`;checker error 先按诊断 exit 1(JSON `{ok:false,exit_code:1,diagnostics}`)不产产物。**子集边界(诚实登记)**:仅 wasm-eligible 纯函数(标量 i64/u64/f64/str + wasm 已支持 Vec/Map 形参(Vec/Map 返回值当前 wasm 发射期拒绝);无 io/fs/net/ffi/unsafe/asm/async/host、闭包/lambda/本地函数/泛型/契约/窄型 let;`main with io` 不参与;形状通过但发射期拒绝如数值 `VecLit`/`MapLit`/`.len()` → `MING_WEB_E_WASM_COMPILE`);无在线 playground 托管/无 TLS;panic 只显示码+消息(无行号,消息对齐 VM/tree);未真实浏览器端到端(Node import 产物 + 模拟 DOM 验证);严格 CSP 需允许 inline 或 ESM 托管。示例 `examples/web_fib.ming`;规范 `docs/web-target.md`。**测试**:§147 新 22 条(登记 `PAR_GROUPS` 组 3:CLI 四件套/--out/--title+HTML 转义/program.json schema/无外链+内联 base64/确定性+忽略旗标/--json 协议/Node import glue+82 imports+fib/gcd/addf/greet/与 --tree·--no-wasm·默认逐行一致/无 eligible 具名+不落盘/类型错 M3002 不落盘/未知 target+缺值/--clean-cache 互斥/多文件参数/项目模式/非 build --target 拒绝/既有 AOT build 回归/示例 check+tree);独立脚本 `tests/web_test.mjs` 104 断言;GUIDE §19 行 + quickref 行内(399 行)+ README/AGENTS/plan 同步;`docs_check` 26/26;全量 2580/0。
- **C4 `ming-mcp` MCP 服务器(2026-12-18 追加;plan.md §26.2)**:独立入口 `bin/ming-mcp.js`(零依赖、stdio、JSON-RPC 2.0;换行分隔 JSON,容错 Content-Length 分帧;initialize/notifications/initialized/ping/tools/list/tools/call;未知方法 -32601、非法 JSON -32700、参数错 -32602、请求结构错 -32600);7 工具:`ming_check`(path/json/denyWarnings/strictWasm)、`ming_run`(path/args/tree/noWasm/timeoutMs/maxSteps/maxAlloc/maxMs;text 为 {exitCode,stdout,stderr,timedOut})、`ming_test`(path/filter/denyWarnings)、`ming_api`(module/fn)、`ming_explain`(file/line/col)、`ming_effects`(file)、`ming_doctor`。子进程用 spawnSync argv 数组(不过 shell)、路径按服务器 cwd 解析为绝对路径、8MiB 输出上限、timeoutMs 默认 10s/上限 30s、剥离 MING_WASM_STRICT/MING_NO_OPT/MING_ALLOC_TRACE/MING_STATS/MING_WASM_DEBUG/MING_PERF_RSS(保留 MING_CC/PATH);protocolVersion 仅回显支持集 2025-03-26/2024-11-05,不支持回 2024-11-05;JSON 类工具 text=stdout 原文(stderr 非空追加 [stderr] 段),isError=exitCode!==0||timedOut。文档 `docs/mcp.md`;独立测试 `tests/mcp_test.mjs` 73 项(node tests/mcp_test.mjs,exit 0/1);零语言语义变更/零新诊断码/零第三方依赖。

- **C1 后续·增量检查缓存 `ming check`(2026-12-18 追加;plan.md §27.1)**:新模块 `src/checkcache.js`(纯 Node 内置 `fs/path/crypto`,零依赖;导出 `CHECK_CACHE_SCHEMA=1` / `cacheDir(cwd)`=`<cwd>/.ming-cache/check` / `computeKey({version,cwd,inputs,flags})`=sha256(schema+version+cwd+mode+展示路径列表+归一排序 flags,对象键序稳定)/ `loadCache` / `saveCache`(原子:先写 `<key>.<pid>.tmp` 再 rename;失败清理临时文件并返回 false)/ `verifyRecord`(逐 dep 哈希校验)/ `pruneCache`(按 mtime 保留最新 max=200 个 `.json`,尽力而为)/ `hashFile`)。`bin/ming.js`:main 的 `check` 分发改走 `cmdCheckCached`,仅在**显式普通文件输入**(`statSync().isFile()` + 可读;非目录/非项目/非 `--watch`)、flags 仅含 `{json, deny-warnings, warn-unproven-index, no-cache}` 且 opts 为空、未设 `--no-cache`/`MING_CHECK_CACHE=0`、非 `--strict-wasm`(含 env)时启用;`--no-cache` 与 `MING_CHECK_CACHE=0` 不读不写不日志;其它旗标/目录/项目/`--proof-*`/`--stub`/`--strict-wasm`/`--mem-report` 等一律绕过并保持现状。**键**含 schema/VERSION/cwd/输入展示路径列表/`{json,denyWarnings,warnUnprovenIndex,stderrTty}`(TTY 影响 `formatDiag` 颜色,纳入键保逐字等价);**记录** `{schema,key,deps:[{path,sha256}],result:{exitCode,stdout,stderr}}`;deps=入口(展示路径→绝对路径)+ 全部已加载模块(`checker.modules` 的 `absPath`+实际读取的 `src`,含 `use` 的直接/间接依赖),src 哈希复用读入内容(入口不在 modules 时回退 `hashFile`)。**命中**:`loadCache` + `verifyRecord` 全部 dep 当前文件 sha256 一致 → 直接回放记录的 stdout/stderr/退出码,不加载 parser/checker(checkcache 仅按需 import);**未命中**:临时替换 `process.stdout.write`/`process.stderr.write` 捕获 `cmdCheck` 全部输出(try/finally 恢复;异常路径先回放再原样重抛),`cmdCheck` 新增可选第 6 参 `cacheOut` 收集模块与 M3022 标记(非缓存调用传 null,行为不变),写回 `saveCache` 后 `pruneCache`(均吞异常)、再回放捕获输出;**含 M3022 的结果不写缓存**(缺失/不可读模块不会进 deps,补建后不得误命中旧错误)。**可观测**:仅 `MING_CHECK_CACHE_LOG=1` 时 stderr 一行 `[check-cache] hit|miss`(均在回放前写出;miss 在写回后;日志不进入捕获记录,`--json` stdout 保持纯 JSON;默认零输出)。**等价性**:命中/未命中 stdout/stderr/exit 逐字一致(含 `--json`、`--deny-warnings`、`--warn-unproven-index`、警告/error 结果);`cmdCheck` 内 `fail()` 的 `fs.writeSync(1)` 仅在允许范围外的前置旗标错误路径(已绕过),缓存范围内不触达。**测试**:§148 新增 33 条(登记 `PAR_GROUPS` 组 3;模块单测 computeKey 敏感性/往返/坏记录/verifyRecord 各失败态/prune 最新保留/原子写与失败清理 + CLI miss→hit 逐字等价、改 lib 新增 M3002 失效、改 main 新增 W3101 失效、error 结果命中、`--deny-warnings` 与默认/JSON 旗标隔离、`--warn-unproven-index` 隔离、默认零日志、`--no-cache`/`MING_CHECK_CACHE=0` 禁用且不触碰记录、坏 JSON/错 schema 回退、M3022 不写缓存且补建模块后成功、proof/stub/strict-wasm/env 等价/目录/项目/`--mem-report`/`--no-wasm` bypass、写失败不崩、run/test 不受影响、50k 行 fixture miss/hit 耗时仅报告)。**实测(本机 Node v24.11.0 win32-x64,临时项目)**:50k 行 fixture 首次 miss ≈ 0.5s、命中 ≈ 0.2s(约 2–3×,仅报告不入断言);`.ming-cache` 仍由 `.gitignore` 忽略。文档同步:GUIDE §19 增行 + 本修订;`docs/quickref.md` check 行内补 `--no-cache` 与缓存一句(399 行 ≤400);README*/AGENTS 计数 2580→2613、§147→§148。零新增诊断码、零语言语义变更。
- **C1 后续·VM 执行引擎优化(2026-12-18 追加;plan.md §27.2;详见 `docs/vm-optimization.md`)**:profile 驱动、默认开启、语义等价的运行时热路径优化:`src/vm.js`/`src/interp.js`——`frameAuth`/`narrowSpecsOfFn` 按函数缓存授权与规格(`WeakMap`);`BIN` 整数比较/加减乘与 `BINSETI`/`BINSET2` 整数加减乘内联快路径(逐条镜像 `intBin`/`binopValues` 的 `bothNum`/`Number.isSafeInteger`/`fits` 回落条件),`ADDI` 的 `spanOf` 延迟到报错分支;`V.bool(true/false)` 驻留;`deepCopy` 叶子快路径(`vec`/`struct` 手写循环,叶子复用、容器递归;`MING_STATS=1` 保留原路径保统计口径);VM `ST`/`SET`/`enterFrame` 叶子值跳过 `deepCopy` 调用、`SET` 的 `normBySlotTag` 仅 `bits>=64` 时调用、无效果帧 `authPushed` 惰性;`CALL`/`CALLMETHOD` 0/1 实参免 `splice`;range 迭代器复用 `ITER_VAL`/`ITER_DONE`;`unwindBase` 空 `hostPendings` 共享只读哨兵;`vecMethodImpl` 的 `map`/`filter`/`fold` 对 VM `vclose` 闭包直接循环 `callCompiled`(tree/普通闭包走原路径);循环顶 `maxSteps`/`pauseAtStep` 局部常量。**实测(同机交替 A/B 进程内纯执行)**:fib(24) 1.40x、HOF 链 1.37x、拷贝密集 1.25x、闭包 1.24x、循环 1.07–1.09x(核心 5 项几何平均 ≈1.26x;字符串噪声);CLI 端到端 fib/循环 1.03x、HOF 1.29x、闭包 1.23x。**诚实结论**:单靠语义等价 JS VM 微优化不可达 10x——`execLoopCore` 逐指令分派/值帧分配与 GC 是解释器固有成本;要数量级提升需把 HOF/容器/闭包下沉到 wasm/C 或 JIT,并消除 CLI 启动+检查/编译固定开销。零语义/诊断/退出码/位置变化;回归 §1–§148 2613/0、fuzz 三组 0 分歧、opt_gate 全过、`tests/tree_gen_skeleton.mjs --check` PASS;独立回归 `tests/vmopt_test.mjs` 40 条。
- **C1 后续·Node SEA 单可执行(2026-12-18 追加;plan.md §27.3;详见 `docs/sea.md`)**:`scripts/esm-bundle.mjs`(自写零依赖 ESM→CJS 单文件打包器:静态 import/export/live binding、字面量动态 import、`import.meta.url`、循环导入 SCC、JS 词法遮蔽)+ `scripts/build-sea.mjs`(打包→内嵌 assets(29 模块 + 51 个 tools/examples/package.json 等)→`node --experimental-sea-config` blob→注入:Node ≥25.5 内置 `--build-sea` 优先,Node 24.11 用 postject(构建期可选工具,不在 `package.json`,自动装到 `.ming-cache/sea-tools` 或 `MING_POSTJECT`/PATH)→冒烟→原子落盘 `dist/sea/ming.exe`);运行时从 SEA assets 按 hash 解包到 `os.tmpdir()/ming-sea/<hash>` 作为根(`MING_SEA_ROOT` 可覆盖),无仓库环境 `version/run/check/test/fmt/doc/api/explain/effects/tools/build/doctor/repl/lsp` 可用。**实测(同机 15 次中位)**:`version` 356 vs 357ms(持平)、`run hello` 423.8 vs 466.8ms(快 9.2%)、`check` 小型 343 vs 352ms(快 2.6%);`--no-code-cache` 对照更慢(version 慢 18%)——SEA 仍是 Node 运行时,收益来自单文件 + code cache,启动不颠覆。`perf` 在 SEA 下不可用(process.execPath 指向自身)已登记;`npm` 只在构建期可选。测试 `tests/sea_test.mjs` 46 条(独立脚本);产物 `dist/sea/` 已 gitignore。

### v1.26.0(2026-12-11):tree 真挂起 —— 求值器生成器化(**能力版,用户可见变化**)

**tree 引擎现在能真挂起**:`await host_fn()` 在 `--tree` 下不再报 `M4021`,而是**真挂起 + 恢复**,与 VM 同协议。
这是 ADR-033 的第二步,也是 `M4021` 的**终点**。

- **机械面**:`src/interp.js` **14 个方法 → `function*`**、**97 个 `yield*`**、**14 处箭头回调改写为显式 `for` 循环**
  (`yield*` 写不进回调体)、`runMain` 改**驱动器**(`#pump` 私有方法,主求值体生成器 = `runMain` 里那一个 `callUser`)。
  清单锁 `tests/tree_gen_inventory.json` 逐项翻真:`yieldStar 97 / false 1`(唯一保持 false 的键 = `runMain｜callUser｜1`)、
  `declaredGenerators 15`(14 + `iterate`)、`callback 剩余 0`、`leaves 71`。
- **挂起形状(ADR-032 模型)**:`callHostPortTree` 遇 thenable **只建句柄并返回句柄本身**(`{t:'hostfuture',…}`),
  挂起点在 **`Await` 分支**;`deepCopy` 对 `hostfuture` **按身份放行**(复制会让变量停在 pending 而表里那个已 value → 静默挂死)。
  因此 `let f = port(); let x = await g(); return 0;` 在 tree 上**也有 `M4026`**(此前结构性不可达,且永不 settle 的端口会**挂死**)。
- **边界适配器(S6b,ADR §7.1)**:字节码**直接**调 `callMethod`/`callUser` 并期望值,树链却期望生成器 —— 两种形状在边界相遇。
  `genOfValue(thunk)`(值→生成器)+ `driveTreeGen(interp,gen)`(生成器→值,挂起即 `M4024` 且**先 `gen.return()`** 清理其 `finally`)。
  **落点穷举 6 处 / 跨 3 文件**:`vm.js` 4(`OP.CALLMETHOD` / `callValue·fnref` / `VMInterp.callUser` / `VMInterp.callClosure`)
  + **`compiler.js` 编译期常量求值** + **`repl.js` 的 REPL 求值**。后两处是「架构师穷举不全」的实证,
  故 A11 静态锁**扫全仓库**,不锁单文件。
- **禁区口径(`dispatchDepth`)**:`M4024` 同码同文同位置;**唯一守卫位 = `callMethod`**(`vecMethodImpl` 的 4 处 HOF 由它覆盖)。
  边界 = **方法派发 + HOF 回调**,**不是所有闭包** —— VM 的 driver 入栈点只有 `execLoop`,字节码 `OP.CALL` 是**蹦床化**,
  所以普通函数链(`main→f→g`)不是边界。原稿的 `callbackDepth`(所有闭包)会把 `await_chain_three_deep` 判成**假 M4024**。
- **`M4020` 补到 tree 腿(审查 MAJOR-1,人抓出来的 fail-open)**:tree 能挂起后若缺挂起次数护栏,同一程序
  **VM exit 101、tree exit 0 静默成功**。已把 `hostSuspendCount`/`maxHostSuspends` 下沉基类、`M4020_MSG` 抽为
  **单一来源函数**(带插值),两腿同码同文;并有证伪锁(删判定 → tree 变绿、VM 仍红)。
- **`M4021` 退役**:码号保留、不复用(同 `M4023` 先例),`src/` 内**零发射点**。`docs/diagnostics.md` 写明
  「退役前最后一版的行为」+「该形态 v1.26.0 起改报 `M4024`」。
- **`hostReqSeq` 下沉基类**:顺带修掉一个潜伏项 —— `new VMInterp(…,{tree:true})` 时原为 `undefined`,`++undefined = NaN`;
  生成器化后 tree 自己领号,会立刻是 NaN `reqId`。
- **`sort_by` 改写为稳定归并**:`yield*` 写不进 `Array#sort` 的比较器。**元素序等价**(= `Array#sort` 稳定结果,12 元素含重复键逐元素钉住);
  **比较次数/次序不同**(一致比较器下不可观察);**非一致比较器**(违反严格弱序)元素序相对 v1.25 **会变** —— 已在 GUIDE 与 ADR §11.6 登记。

#### 用户可见变化(两处,都不算"内部整理")

| # | 变化 | 依据 |
|---|---|---|
| 1 | `ming run --tree --host` 从「遇 thenable 即 `M4021` exit 101」→ **真挂起/恢复** | ADR §8(S7) |
| 2 | 「方法体直接 `await`」从 `M4021` → **`M4024`**(VM 腿同步变化 —— 该形态在 VM 腿也走 tree 委派) | ADR §8.1,由 `a5_method_direct_await.ming` 钉住 |

#### 审查(两轮独立,fresh context)

`reviewer-gen`:**REQUEST_CHANGES**(1 MAJOR + 6 MINOR)→ 全部落实。三项高危声明**全部证伪失败**(实现干净):
H1「中途把 `interp.js` 弄坏又恢复」—— 终态 6 条互证(键集合零漂移、`yield*` 账目 `105 = 6 注释 + 2 iterate + 97`、
5 处高风险人工抽读全对、`deepCopy` 嵌套次序 14 处全对);H2「ADR-032 模型落地」—— 两腿 `M4026` **逐字节相同**且 tree 有界;
H3「既有断言只改臂」—— `check(` 总数 1906→1925,注释掉 0,逐条等强或更强(**实为 7 条**而非自报的 4 条)。

审查的最强证据:T1 变异(副本里加一行裸 `this.callUser(...)`)⇒ A11 锁变红并**点名行号**;T6 白盒 M4024 后
`dispatchDepth === 0`(`gen.return()` 清理是真的);T9 九个语料的 `(reqId,fn)` 序列与端口调用次数**两腿全等**。

#### 验收

| 项 | 结果 |
|---|---|
| 全量回归 | **2224 通过 / 0 失败**(§129 31 / §132 9 / §133 29) |
| 差分模糊 | seed 44044 / 20261 × 40 **0 分歧** |
| 清单锁 | 面 1 PASS:97 / 1 / 15 / callback 0 / leaves 71 |
| docs_check | 18/18 |
| 宽面差分 | 8 个 examples `--tree` vs 默认腿 stdout+stderr+exit **逐字节相同** |

---

### v1.25.1(2026-12-10):宿主 Future 核心下沉 + §133 语料 + 判据两轮校准

**质量版:行为中性(`2192 → 2194`)。`src/` 只做重构:`class Interp` 新增 6 处(4 方法 + 2 字段初始化),`vm.js` 净 −99 行;语义零变化。**

- **阶段一(W1-A):宿主 Future 核心下沉到基类 `Interp`** —— `hostRejectMessage` / `hostPendings·maxHostPendings·pauseReason·pendingPromise` 初始化 / `hostReadyValue` / `checkAbandonedHostFutures` / `hostPendingLimit` / `hostReservePending`。
  理由:第二步 tree 生成器化要用**同一份**机制;若从 `interp.js` 反向 import `vm.js` 就是 ESM 循环(ADR-005 §9 已踩过),若复制一份就是"同一协议两份文本"(ADR-028 §5 R9 的老病根)。
- **最关键的不变量(审查逐条核实):`reqId` 领取位不能搬** —— 必须在 `hostDispatch` 的 `fn(args)` 之后、thenable 判定之前,**同步返回的端口也吃号**。
  实测:`now(1)`(同步)+ `await later(2)` ⇒ `pauseReason.reqId = 2`;若让 `hostReservePending` 自己领号(只有 thenable 才领),这里变 1,编号整体前移 —— 而 **`v129.1` / `v131.1` / `v129.4` 都以该数字为锚**。
- **§133 语料(W1-B):`tests/fixtures/gen/`** —— 14 个 `.ming` + 宿主模块 + README 映射表,覆盖:真挂起(A4)、多次 `await` 顺序、**零重放计数**(`count=2`,一条现成判据)、未消费 future(`M4026`)、宿主拒绝(`M4022`)、三层函数链传导、`?` 早退、四类值消费点 + 退出码通道、同步端口对照。

#### 两轮独立审查推翻了两条设计(留档 ADR)

| 被推翻 | 原稿 | 定案 | 为什么 |
|---|---|---|---|
| **禁区机制** | `callbackDepth`(所有闭包回调) | **`dispatchDepth`,唯一守卫位 = `callMethod`** | VM 的 driver 入栈点只有 `execLoop`,而字节码 `OP.CALL` 是**蹦床化**(`enterFrame`+`continue`,不经 `callCompiled`)⇒ "普通函数链"**不是**边界。原稿会把 `await_chain_three_deep`(main→f→g,VM 深度 1、正常 exit 0)判成**假 M4024** —— 假红比漏红更伤判据信誉 |
| **§7 委派源** | 三处(`eval` 内层 / wasm 回落 / `sync` worker) | **四处,+ 方法体回调** | `main → 方法体 → await` 在 **VM 腿**也走 tree 委派(`impl` 方法体不进字节码 → `callMethod → callUser` 的 `indexOfEntry` 未命中 → 回落 `super.callUser`),**今天报 tree 的 `M4021`**,且 VM/tree 两腿 stderr **逐字节相同** |

**第二条带出一个必须登记的码变化(新 ADR §8.1)**:第二步落地后,上述"方法体直接 await"形态会从 **`M4021` 变 `M4024`**。这是改进(`M4021` 说"tree 不能挂起,请用 VM",而 tree 马上就能挂起,提示自相矛盾;`M4024` 说真实原因),但**是可观察变化**,已由 `a5_method_direct_await.ming` 钉住(今天两腿 `M4021 @ 13:26`,第二步后两腿应 `M4024`)。

#### 一条实测事实:HOF 回调内 `await` 在**语言面不可达**

`v.map((x) => await tick(x))` 在 **check 期**就 `M3002`:`map 需要 (T) -> U 函数,实际 (i64) -> i64 with host, async` —— 且 `map`/`filter`/`sort_by` 三个 HOF 对 lambda **和**带效果的具名函数**一律**拒。所以 B-b(HOF 回调)今天不可达(那是语言面事实,不是实现遗漏);A5 因此拆成 **A5(B-a 可达,语料)** + **A5′(B-b,白盒 + 语料钉住"不可达")**。

#### 新增两条静态锁(§132 v132.8 / v132.9)—— 锁住判据自己依赖的实现细节

审查指出的「最脆弱的一点」:ADR §5.1 的等式只靠一个**没有守卫的实现细节**。现在机器可查:

| 锁 | 断言 | 破了会怎样 |
|---|---|---|
| **v132.8** | `driverBaseStack.push(` 全文件**恰好 1 处**;`this.execLoop(` 调用点**恰好 2 处** | 有人从别处 push(例如为"多挂起点"另开一层)→ tree 的 `dispatchDepth` 边界静默打偏 |
| **v132.9** | `execLoopCore` 体内 `this.callCompiled(` = **0** | `OP.CALL` 改回 `callCompiled` → `await_chain_three_deep` 会被判假 M4024 |

#### 已知项(故意不修,`plan.md` §22.9)

tree 的 `callHostPortTree` ⑤⑥ 归一与基类 `hostReadyValue` **不等价**(tree 做 64 位宽度校验、VM 注入路径不做)——**既有分歧**,统一会改语义,需独立 ADR 裁决"哪边对"· 另三条 `M4022` 文本**本来就不同**(合会改消息)· `hostPorts` 默认值两处但**同值** · `hostReqSeq` 仍 VM 专属(tree 侧领号到第二步才需要)。

---

### v1.25.0(2026-12-10):ADR-033 —— tree 生成器化的挂起形状与驱动器契约(**纯设计,零实现改动**)

**设计版:`src/` 零改动、零新增测试,2192 项不变。** 实现归 **v1.26.0**。

- **为什么先写 ADR**:`plan.md` §20 的清单把工作量化成 98 个调用点 / 15 个方法,但其中两处**不是机械改写,是设计决策**——
  ① `yield` 出去的对象**形状**(驱动全靠 `reason.kind` 分流,自造形状 = 同一协议两份文本);② **谁 pump**(`runMain` 直接返回
  生成器会让 bin / tests / repl / wasm 回落 / `eval` 内层**五个面同时裂**)。第三处是我自己加的,维护者没点名但绕不过去:
  ③ **禁区口径**——生成器化**技术上**让 tree 能在 HOF 回调里挂起,VM 不能,这是**能力扩张**且是**单向门**。
- **S1–S8 裁决**(全文 `docs/adr-033-tree-generatorization.md`):**S1** 挂起请求 = VM `pauseReason` **逐字同构**
  (`{kind:'host-await', fn, reqId, args, span, stack}`;`Interp.callStack` 本就存在且元素同形 `{name, span}` → 不用新建结构);
  **S2** 归一化留在引擎侧(`resumeWith` 内),生成器**只见 Ming 值**;**S3** `runMain` 保持**普通函数**、内部 pump,
  `resumeWith` 是唯一注入入口(七条契约 R1–R7);**S4** **禁区口径不变**(`M4024` 同码同文同位置,`callbackDepth > 0` → 拒绝);
  **S5** 14 处回调**分两类**(11 处参数求值 → 改写循环**非禁区** / 3 处真 HOF → 循环 + 守卫);**S6** `VMInterp` 四个覆写
  **保持驱动器形状**,tree 腿委派挂起 → `M4024`(该三处本就是 ADR-028 §3.3 禁区);**S7** **`M4021` 退役**(码号保留不复用,
  `--tree --host` 从 M4021 变成真挂起 —— 这是本 ADR 唯一的用户可见行为变化);**S8** 面 2 **单臂 → 双臂**
  (旧「0 generator」断言**搬迁**为历史臂,新增**值消费点**断言 —— 值位置出现 generator 是唯一的静默失败形态)。
- **关键否决项(S4)**:生成器化**确实让 tree 有能力**放宽"HOF 回调内挂起"。**我们不启用,是故意的,不是做不到。**
  理由三条:差分是语义合同(单方面更宽 = 该区不可测)· 能力扩张应独立 ADR · 现在拒绝将来放宽是纯增量,反过来要走弃用流程。
- **ADR 的数字被自己的清单纠了一次错(留档 §16)**:第一稿写「15 个方法全变生成器、98 键全 `yieldStar`」——
  反查清单立刻发现 `runMain` 是**驱动器**:**14 个生成器 + 97 键翻真**,剩 1 键(`runMain｜callUser｜1`)保持 `false`。
  顺带发现清单里一个 `driverMethods` 同时指"基类 `runMain`"和"`VMInterp` 四覆写面"两个概念 —— 已拆成
  `interpDrivers` / `vmOverrideDrivers` 并给 15 个方法各记 `role`;**§132 v132.1 基线断言同步加了这一区分**。
- **实施顺序结论(§21.4)**:生成器化必须沿调用链向上**传导**,因此**没有"半成品可运行"的中间点** ——
  14 方法 + 97 键 + 14 回调 + 驱动器必须是**一次原子 diff**。这正是 §20 判据必须先行的真正理由:
  原子改动的唯一可靠驱动源是**逐项清单**,不是"改完跑测试看看"。
- **代价与边界(照抄 ADR §11)**:可见语义**不承诺**变化(除 M4021 退役,靠 A6 验证)· 未挂起仍是 JS 递归(不承诺深度上限变化)·
  `--tree` 是参照腿**不承诺性能** · VM 蹦床与 tree 生成器**两套机制刻意并存** · **不新增诊断码**。

---

### v1.24.0(2026-12-10):tree 生成器化第一步 —— 等价性骨架(判据先行,零实现改动)

**质量版(判据/测试面)**:`src/interp.js` **零改动**;新增判据骨架 `tests/tree_gen_skeleton.mjs` + 清单锁
`tests/tree_gen_inventory.json` + 分节 **§132(7 条)**。

- **为什么先建判据**:生成器化的失败模式不是崩溃,是**静默错值** —— 漏一个 `yield*`,调用点就把 generator 对象当值收下,
  之后 `if (x)` 恒真、`x + 1` 变字符串拼接、`print(x)` 打出 `[object Generator]`。行为断言只覆盖其中少数路径,
  其余静默。所以要先把「漏改」变成**结构性红灯**,再动刀。
- **实测勘察(本版第一手数据)**:`class Interp` **80** 方法;携带续延(必须生成器化)**15**;叶子 **65**;
  必须 `yield*` 的调用点 **98**;可留普通 **175**;**其中 14 处在箭头回调内**(`yield*` 写不进去,必须改写为显式 `for` 循环)
  —— 这是原成本估算漏掉的实打实工作量;`callStd`(≈1800 行)是**叶子**,不是待改面(HOF 走 `callMethod → vecMethodImpl → callClosure`);
  `this.X` 不带调用的别名引用 **0**。
- **判据三面**:
  1. **静态清单锁**:键 = `method|callee|ordinal`(行号不入键,否则无关编辑即红)。断言 ① 携带续延集合 C 与清单逐项相等;
     ② 98 个调用点的 `yieldStar` 事实与声明一致;③ 生成器函数**声明位**(`declaredGenerators`)与声明一致;④ 叶子体内无 `yield*`;
     ⑤ `aliasRefs == 0`。
  2. **运行时泄漏探针**:包装 15 个携带续延方法 + `VMInterp` 4 个覆写面,跑 15 个确定性语料(10 个真实 examples + 5 个内联):
     断言 generator 返回 **0**、被调方法 **≥12**(非空探针)、且**非侵入**(wrap 前后 stdout/exit 逐字相同)。
  3. **差分/挂起序列等价**:接口预留,**第二步**填。
- **方法论教训(收录)**:第一版闭包把**方向算反**了 —— 算成「根能到达谁」,得 **71 方法 / 273 调用点**,连 `chargeAllocBytes`、
  `childEnv` 这类叶子助手都卷了进来;正确方向是「**谁必须向上传导**」,得 **15 / 98**。
  **一个能被同一个人算错两倍的东西,必须机器化** —— 这就是本步的交付物。
- **证伪(4 条,全部实证红,且在临时副本里做,真工作树只读)**:
  ① 漏改一个 `yield*`(合法 JS,调用方静默拿到 generator)→ 点名 `evalExpr|evalStructLit|1`;
  ② 误把叶子声明成生成器 → `declaredGenerators` 漂移;
  ③ 新增一个直接调用 `this.evalExpr` 的方法 → C 集合漂移;
  ④ 让方法返回 generator → 探针点名该方法。
- **本版自己抓到的接线 bug(诚实记录)**:§132 最初把**仓库里的**判据脚本当作副本的执行体 —— `--root` 只影响面 1 的静态分析,
  面 2 的相对 import 仍指向**未变异**的仓库代码,于是三条证伪在旧接线下属**恒绿**风险。该缺陷由 **v132.7 显式红**出来,
  现已改为按 `--root` 选副本内脚本。**判据能抓自己的接线错误,这是它有效的旁证**。
- **边界(= 第二步的作业清单,不是承诺)**:
  清单锁只证「结构改动符合声明」,**不证语义等价**(语义靠面 3 + 既有 2185 项);
  面 2 只覆盖 **tree 腿**(VM 是字节码,不走这 15 个方法);
  词法 `site` 判定不解析字符串/注释里的 `=>`(当前语料无此类字面量);
  **tree 真挂起仍未实现** —— 第二步要做:15 个方法声明为 generator function、98 个键的 `yieldStar` 逐项翻真(不能多不能少)、
  14 处回调改写为显式循环、且 `runMain` 与 `VMInterp` 的 4 个覆写必须保持**驱动器**(普通函数蹦床驱动生成器)**形状**,
  否则同步 API 与 tree-腿委派会裂。

### v1.23.0(2026-12-09):多挂起点 —— 单未决限制解除(收益是延迟重叠,不是并发)

**运行时协议版(新增 `M4025`/`M4026`;`M4023` 退役、码号保留不复用;零新语言面;tree / wasm / C 零变化;无 `host fn` 程序零变化)**

- **变化的本质**:**单未决 → 多未决**。v1.21 的 `hostPending`(单句柄)改为 **`hostPendings: Map<reqId, handle>`**,在飞宿主请求可以有 N 个(默认上限 256);恢复契约从「往挂起帧推一个值」变为**按 `reqId` 注入**。**收益是延迟重叠,不是并发**:同一时刻仍只有一个 driver 在跑,重叠的只是**宿主侧**的等待(先发多个请求,再按需 `await`)—— 不要把它当并行。
- **三态**:句柄原先的 `settled` + reject 旁标合并为**显式三态** `state: 'pending' | 'value' | 'error'`(判据与措辞能对齐;v1.22.1 MINOR-1「thenable 说成未决」的同类温床)。`AWAIT` 与驱动都按 `state` 一条支路分流:`value` 直取、`error` 发 M4022、`pending` 才挂起/等待。
- **`resumeWith(value, reqId)` 契约**:第二参 `reqId` **必填**,必须等于当前挂起帧正在等的那个请求;**不符 → M4001**(内部错误:恢复的请求不是当前被等待的那个)。`await` 一个**已 settled** 的 future **不挂起**、直接取值(值被消费即从 `hostPendings` 删除,正常 `await` 过的请求不会在 `main` 返回时误报)。
- **驱动「只标记不注入」**:驱动 `Promise.race` **所有**在飞 promise,赢家只写 `state` / `value`(或 `state='error'` / `error`),**不注入**;只有轮到「该 `reqId` 正被 `await`」时才 `resumeWith`。理由一句话:**注入必须发生在该 reqId 正被 await 的时刻,否则会推到错误的栈位(静默错值)**。
- **`M4025[host-pending-limit]`**(新;派发**之前**判定,exit 101,span = 调用点;`<上限>` = **生效**上限(默认 256)、`<名>` = 被拒端口名、`<序号>` = 在飞数 + 1。**逐字**):

```
宿主未消费请求数已达上限 <上限>:端口 <名> 的第 <序号> 个 future 被拒绝发起(先 await 已发起的,再调用新的)
```

- **`M4026[host-future-abandoned]`**(新;`main` 正常返回后 `hostPendings` **非空**(含已 settle 但从未 await),exit 101,span = 该 future 的调用点。**逐字**):

```
程序结束时仍有未消费的宿主 future:端口 <名> 的结果从未被 await(宿主调用已发出,结果被丢弃);请 await 它,或改用同步端口
```

- **`M4023[host-multi-pending]` 退役**:**不再发射**(引擎与驱动均无发射点),**码号保留不复用**(`AGENTS.md` §6.2:已发布码不得改号);`docs/diagnostics.md` 该行已标「已废弃(v1.23)」。原「两个未决」形态(两个端口同时未决)**现在合法**,宿主侧调用计数各 1(零重放不变)。**v1.21.0 修订条目**中「单挂起点 / M4023」的描述与消息为**当时事实**,自本版起作废。
- **代价与边界(逐条,不粉饰)**:
  · **仍然没有并发**:同一时刻只有一个 driver 在跑;多挂起点 = **延迟重叠**(先发多个、再按需 await),不是并行执行 Ming 代码。宿主侧不并发(端口实现本身串行)就**没有收益**。
  · **恢复顺序 = await 顺序**(不是 settle 顺序)→ **确定性**:同一份源码 + 同一组宿主结果,输出逐字相同。已 settle 的值被**缓存**,被 await 时直接取,不重复挂起。反面:**总时长由最慢的那个请求决定**,哪怕你要的值早就好了。
  · **未消费即 M4026**:`main` 返回时仍有未消费 future → exit 101。宿主调用已发出、结果被**丢弃**,宿主可能在你「结束」后继续改外部状态(写文件 / 点按钮 / 改远端)—— 静默丢弃不可接受。
  · **在飞上限 256**:超出 → M4025(派发前判定,宿主**不会**收到第 257 个请求);上限可注入(测试面实例选项),**不是用户旗标**。
  · **tree / wasm / C 零变化**:tree 仍按 thenable 具名拒绝 **M4021**(能力线没变,真挂起仍是 tree 生成器化的独立工作),wasm 仍 `--strict-wasm` exit 2,C 仍发射期拒绝,AOT 仍回退源码模式。多挂起点是 **VM 的协议升级**,不是 tree 的挂起能力。
  · **旧边界照旧**:挂起期 `--max-ms` / `--max-steps` 不推进;无取消 / 超时;无 `select` / `join` / `race` 语言原语;宿主协议仍单向(宿主不能回调 Ming 函数)。
- **示例(先发两个端口,再按需 `await`;`ming check` 通过)**:

```ming
host fn fetch_a(seed: i64) -> i64;
host fn fetch_b(seed: i64) -> i64;

async fn main() -> i64 with io, async, host {
    // 先发起:两个 future 同时在飞(发起 ≠ 等待,都不挂起)
    let fa = fetch_a(1);
    let fb = fetch_b(2);
    // 再按需取:恢复顺序 = 这里的 await 顺序(不是谁先 settle)
    let a = await fa;
    let b = await fb;
    print(str(a + b));
    return 0;
}
```

- **配套**:`docs/adr-032-host-multi-pending.md`(状态「已实施(v1.23.0)」)、`docs/diagnostics.md`(M4023 标废弃 + M4025/M4026 两行)、`docs/capabilities.md` 宿主行(v1.23 口径,`CAP_EXPECT` 不变)、`plan.md` §19.8 执行状态。
- **校验(文档面)**:`node tests/docs_check.mjs` 18/18;M4025 / M4026 文本与 `src/vm.js` 实际发射**逐字比对**通过(占位符代入后逐字符相等)。

### v1.22.0(2026-12-09):tree 支持同步宿主 —— 判据从「声明位」移到「调用点」

**语言面 + 运行时版(能力边界从静态变动态;零新码、零新语言面;`M4021` 码号不变,文本与 span 变;VM 零行为变化;无 `host fn` 程序零变化)**

- **变化**:v1.21 的 tree 在 `runMain` 入口按**声明位** blanket 拒绝 —— 程序里只要有一条 `host fn` 声明就整份不能跑。v1.22 **删除**该前置拒绝,判据移到**实际挂起点**:端口返回**已就绪值**(非 thenable)→ tree **真实执行**,输出/exit 与 VM **逐字一致**;端口返回**未决 Promise**(thenable)→ **M4021**(新文本见下),span = **调用点**。派发语义六步与 VM `hostDispatch` 逐步对齐(实参 `hostArgToJs` → own-property 查找,缺失 M4019 → `impl(args)`,同步 throw M4022 → thenable 判定 M4021 → `hostResultToMing`(rangeFail M4002 / `!ok` M4022)→ `normBindValue` 收口),实现落点 = `src/interp.js` 的 `callHostPortTree`(约 1572 行)。
- **实测表**:

| 项 | 结果 |
|---|---|
| tree 同步宿主三腿 | `--tree` / 默认 / `--no-wasm` **逐字一致** |
| 类型覆盖 | `i64` / `BigInt(2^60)` / `f64` / `u8(255)` / `bool` / `str` / `Json` 全通 |
| 未决 Promise | exit 101,**M4021 新文本**,span = 调用点(`pending.ming:5:26`;声明位在第 1 行) |
| M4019 / M4022 / M4002 | tree 与 VM **整段 stderr 逐字相同**(含 span 与调用栈) |
| 归一收口 | `u8 255 + 100u8` → **M4002**。**归因校正**:初稿称"证明第⑥步 `normBindValue` 真执行(否则静默 355)"是**错的** —— 单独注释第⑥步行为逐字不变(第①层已按 `decl` 建成声明宽度,⑥ 早退);两层**同禁**才静默 355(可证伪判据已改为"两层同禁 → 必红") |
| own-property | `toString` 未提供 → tree 与 VM 都 **M4019** |
| 无 `--host` | tree 与 VM 都 **M4019**(不再 M4021) |
| `ming test --tree` | 「host 声明 + 普通 test」现在**通过**(HEAD 是具名失败) |
| VM 零变化 | HEAD 纯净副本 vs 现工作树 **25 项 SAME** |
| 无 host 程序零变化 | 6 程序 × 3 腿 + 15 examples × 2 腿 = **48 项 SAME** |

- **M4021 新文本(逐字;`<名>` = 实际端口名)**:

```
宿主端口 <名> 返回了 Promise(thenable):tree 引擎无法同步取值(求值现场在 JS 调用栈上);请让该端口在宿主侧直接返回结果,或改用 VM 引擎(去掉 --tree)
```

- **旧文本作废(逐字)**:`宿主端口需要真正的挂起/恢复:tree 引擎无法让出;请用 VM 引擎`。**作废理由**:它描述的是**声明位**判据(「声明了就要挂起」),v1.22 起声明不再触发拒绝 —— 只在 v1.21.0 的历史条目里作为当时事实保留,不再是现行消息。**码号不变**(`M4021[host-vm-only]`,同一族:本引擎不能挂起);`docs/diagnostics.md` 已同步新判据 + 新文本。
- **三条边界(如实登记)**:
  · **`ming test` 不装端口表**(`--host` 只对 `run` 有效,`check`/`test`/`build`/`cc` 具名拒绝)→ CLI 下 `ming test` 里调端口得到 **M4019**;**M4021 在 `ming test` 面实际不可达**。
  · **`mod.port(...)` 形态(导入模块成员)语言面不可达**:`pub host fn` 被 parser 拒(**M2002**),非 pub 跨模块成员被 checker 拒(**M3001**);tree 保留该分支只为与 VM 同构,**无运行期证据**。
  · **`eval()` 内层解释器不继承 `hostPorts`**:含 host 声明的 `eval` 源码行为随之从 M4021 变「可执行」,与 VM 无分歧(eval 内层恒 tree),但**未做专门测试**。
- **能力线性质变更(不软化)**:

| | v1.21 | v1.22 |
|---|---|---|
| 判据 | **源码静态**(有 `host fn` 声明就拒) | **源码 + 宿主行为**(实际拿到未决 Promise 才拒) |
| 可否由源码静态决定 | 是 | **否**(取决于宿主实现) |
| 后果 | 任何 host 程序不能用 tree | **同步宿主**程序在 tree 上真实执行 |

- **代价**:同一份 host 程序在 tree 上可能「今天能跑、明天不能跑」(取决于宿主实现是否同步)—— 与仓库「确定性」立场有张力。
- **缓解**:拒绝**具名 + 带端口名 + 带调用点 span**;差分测试**必须用同步宿主 fixture**(测试面可控)。
- **配套**:`docs/diagnostics.md` M4021 行(判据 / 消息 / span / 旧文本作废声明)、`docs/capabilities.md` host 行(引擎矩阵 + 未覆盖清单)、`docs/adr-031-tree-host-sync.md` §11 已回填、状态改「已实施(v1.22.0)」。
- **校验(文档面)**:`node tests/docs_check.mjs` **18/18**;M4021 新文本与 `plan.md` §18.4 脚本逐字比对通过。


- **独立审查(APPROVE,0 BLOCKER / 0 MAJOR;7 MINOR + 2 NOTE 全部处置)**:
  - **MINOR-1(最重要,已修)** —— M4021 判据是 **thenable**,旧文本一律称「未决 Promise」= **对已 resolve 的对象说假话**;
    实测 `Promise.resolve(42)`、`Promise.reject(...)`、以及「返回未决 Promise 但从不 await」都触发本码。
    文本改为「返回了 **Promise(thenable)** :tree 引擎**无法同步取值**」——拒绝的真实理由是「Promise 无法表示为 Ming 值」,与对象是否已决无关。
    新增 **v130.11** 锁死(把文本改回「未决」→ v130.3 + v130.11 双红,已实证)。
  - **MINOR-6(已修,顺带补 VM 预存漏洞)** —— 畸形宿主可用 getter 在**读取 ` .then` **时抛错,原先漏成「内部错误(Ming 工具链的 bug)」exit 2 = **归错责任方**;现两腿同码同文 **M4022**(「读取 .then 时抛出 …」)。
    只修 tree 会**新造双引擎分歧**,故 VM 一并收口。新增 **v130.12** 锁死(去掉 try/catch → 变红,已实证)。
  - **MINOR-2** `ming --help` 与 `parser.js` 注释仍写旧声明位判据 → 已同步。
  - **MINOR-3** plan §18.7 执行状态仍全 ⬜ → 已回填 ✅。
  - **MINOR-4** README.en.md 的历史行(v1.21.1/v1.21.0)测试数被误改成 2169,且第 81 行仍是旧计数 → 历史值还原为 2153、旧计数刷新为 2171。
  - **MINOR-5** `hostPortDecls()` 注释自称「wasm/C 资格与驱动诊断的判据源」,实则**零调用方** → 与 `rejectHostPortsOnTree` 一并无误导地删除。
  - **MINOR-7** GUIDE/ADR 引用的 `pending.ming:5:26` 来自未入库临时 fixture → 改引可复现的 §130 数字 `4:23`。
  - **NOTE-1** ADR-030 §2.2/§8 仍写「tree 具名拒绝」→ 按「正文不追改」惯例保留,由 ADR-031 §5 取代表述 + §7.1 单向引用兜住。
  - **审查者的一句诚实评价(收录)**:「派发与消息本身都被我攻不动,真正脆弱的是『thenable = 不可执行』这条**动态**判据 —— 它把已决 Promise / 未被 await 的 future 也判死(必要但没有可静态预判的机制)。」
### v1.21.1(2026-12-09):CI 矩阵修复 —— v124.9 补 Node ≥ 22 守卫

**测试环境版(零语言面改动,零 M 码,零运行时变化;仅 `tests/run.mjs` 三行 + 文档)**

- **问题**:`v124.9 browser_auto_cdp 冒烟` 在 GitHub CI 连续两版红灯(CI #181 v1.19.0、#182 v1.20.0,均 9 分钟级、`611 通过 / 1 失败`,唯一红点即本项)。
- **根因(C 类:测试环境守卫缺失,不是语义缺陷)**:CDP 驱动硬要求 **Node ≥ 22**(全局 `WebSocket`/`fetch`,见 `examples/browser_auto_lib/cdp.mjs` 的前置检查并会诚实报错),而 CI 矩阵是 `node: [18, 20, 22]`;同时 GitHub runner **预装 Chrome**,原来的守卫只判「有没有浏览器」→ 在 node 18/20 上**走真跑分支**并因缺 `WebSocket` 硬失败。
- **修法**:补第二条环境前提判定 `typeof globalThis.WebSocket === 'function'`,不成立即**具名跳过**(`skipped: node < 22,无全局 WebSocket`),与「无浏览器」「无编译器」的既有跳过先例同款 —— **既不伪绿也不假红**。
- **验证**:① 把全局 `WebSocket` 删掉跑**全量** = **2153 通过 / 0 失败**(等价 CI 的 18/20 环境;§124 9/9);② 同环境下**单独跑驱动** = `exit 1` 且正是 CI 那条报错(证明确有失败面,跳过不是掩盖);③ 有 `WebSocket` 时驱动仍 `exit 0` / `ok:true`。
- **教训(与本仓库既有纪律一致)**:凡「依赖运行环境前置条件」的用例,守卫必须覆盖**全部**前置条件,不能只判其中一个 —— 漏一个就会在矩阵的某个格子变成假红,而假红比跳过更贵(连续两版 CI 噪声)。

### v1.21.0(2026-12-09):宿主 Future 桥 —— v1 第一次真实挂起(`host fn` / `--host`)

**语言面 + 运行时版(新语言面 = minor;`host` 第 16 个效果;两条新 opcode `OP.HOSTCALL=48` / `OP.AWAIT=49`;六条新运行时码 M4019–M4024;VM 真实挂起,tree / wasm / C 具名拒绝;无 `host fn` 程序逐字节不变)**

- **语法面**:顶层声明 `host fn name(params) -> T;`(无体,分号结尾;隐含 **第 16 个效果 `host`**,调用方须 `with host`)。**`host` 是上下文关键字,不进 `KEYWORDS`** —— 仅当 `id-host` 紧跟 `kw-fn` 时按端口声明解析;取证 `git grep -nE "\bhost\b" -- "*.ming"` 占用 **19** 处(`tools/xnsni.ming` / `tools/xnopen.ming` 用 `host` 作局部变量名),升硬关键字会让这两个工具从「零诊断」变语法错。调用类型 = `fn(...) -> Future[T]`(与 `async fn` 同口径);**只能 `await` 取 `T`**,可存储为 `Future[T]`,不可与普通值混用(否则 M3002)。参数/返回白名单 = `i8/u8/i16/u16/i32/u32/i64/u64` `f64` `bool` `str` `Json`,其余 **M3002**;`host fn` 不得有 `requires`/`ensures` → **M3043[contract-not-pure]**;带函数体 / 带 `with` / `pub host fn` → **M2002**。
- **宿主协议**:`ming run prog.ming --host hostmod.mjs`;`hostmod.mjs` **默认导出** `{ portName: (args: any[]) => value | Promise<value> }`(键 = 端口名,`args` = 已编组的 JS 数组,顺序 = 声明序)。**失败分层(用户配置 vs 宿主实现,不合并)**:`--host` 模块**加载失败**(路径不存在 / 导入期抛错)→ **exit 1**(CLI 输入错误);模块能加载但**默认导出非对象**,或端口存在却**抛错/返回类型不符** → **M4022** exit 101。`--host` 用于 `check`/`test`/`build`/`cc` → 具名拒绝 **exit 1**(不静默忽略)。就绪判定面 = thenable 与否;结果已就绪就返回普通值,不要包 Promise(包了也正确,只多一次挂起/恢复)。
- **挂起语义(VM 真挂起,零重放)**:`OP.HOSTCALL=48` 派发宿主端口,`OP.AWAIT=49` 是**真挂起点** —— `await` 从 v1.20 的「零 opcode 恒等」变为可停可恢复。挂起原因 = `{ kind:'host-await', fn, reqId, args, span, stack }`;`OP.AWAIT` 让 `ip` 越过,恢复只推值、**不重执行 CALL**,故每个挂起点宿主**恰调用 1 次**、`reqId` 唯一。值注入**两层固定顺序**:① `V.int` 表示归一 ② `normBindValue` 窄型归一(越界 → **M4002**,消息「整数溢出:300 超出 i8u 范围(绑定归一)」)。上限 `maxHostSuspends` 默认 **100000**(测试可注入,不是用户旗标)→ **M4020**。**单挂起点**:已有未决时再挂起 → **M4023**(派发前判定,第二个端口宿主调用数 = **0**,不排队不并发)。**嵌套 driver 内挂起** → **M4024**(ADR-028 §3.3 B1/B2/B3 禁区;**不是"内部错误"**)。
- **六条码(逐字;与 `docs/diagnostics.md` 一致)**:
  · `M4019[host-port-missing]` `宿主未提供端口 <名>:--host 模块未导出该函数(宿主端口必须在宿主侧实现)`;
  · `M4020[host-suspend-limit]` `挂起次数超过上限(>100000):宿主端口未解析 future;请检查宿主实现是否总会 resolve`;
  · `M4021[host-vm-only]` `宿主端口需要真正的挂起/恢复:tree 引擎无法让出;请用 VM 引擎`;
  · `M4022[host-protocol-error]` `宿主端口 <名> 违反宿主协议:<原因>(宿主实现必须在 --host 模块内按协议返回值)`(原因 ∈ throw / not-object / bad-return / bad-int / bad-str / bad-bool);
  · `M4023[host-multi-pending]` `同一时刻只能有一个未决宿主请求:端口 <名2> 在 <名1> 的 future 未决期间被调用(v1 单挂起点;先 await 前一个再调用下一个)`;
  · `M4024[host-nested-suspend]` `宿主挂起发生在嵌套 driver 内:await 位于 HOF 回调/方法体/wasm 编组回落等 ADR-028 §3.3 禁区,v1 不可恢复;请把 await 移到普通调用链上`。
- **引擎矩阵**:
  · **VM** —— **真实执行**(真挂起/真恢复;**蹦床化首次真正投入使用**)。
  · **tree** —— **具名拒绝 `M4021`**(求值器是 JS 递归,无法让出;判定在程序级前置,声明位即命中)。
  · **wasm** —— `--strict-wasm` **exit 2** + `程序含 host fn:wasm 不支持宿主端口挂起(ADR-030 §7)`;**host 判据在 async 之前**(否则「含 `host fn` 但无 `await` 调用方」会漏网、exit 0)。
  · **C(`ming cc`)** —— 发射期 `C1 不支持该程序形态: host fn`(exit 1,不产 C 产物;同样在 async 之前)。
  · **AOT(`ming build`)** —— **源码模式**:声明位带 async 效果,`usesAsync` 检查命中,无 `app.bytecode.json`。
- **实测**:真挂起 —— `runMain` **1ms** 返回,宿主 Promise **40ms** 后 resolve(`MING_HOST_TRACE=1` 可见 suspend 行早于 resume 行,真让出非忙等);挂起/恢复 **100001 轮**跑到真 `M4020`;零重放 —— `calls=[["tick",1],["tick",2],["tick",3]]`、`reqId` 唯一;两层归一 —— 注入 `300` → `M4002`(`整数溢出:300 超出 i8u 范围`),注入 `200` 后 `200u8+100u8` → `M4002`;零回归 —— 6 程序 × 4 腿 **24/24** 逐字、字节码 sha **6/6** 同、AOT sha 同、`MING_TRACE` **151 行**同、`--groups` **4 组/128 节**;`fmt` 的 P1 修复 —— `fmt --write` 曾**整行删除** `host fn` 声明(exit 0),已修 + 幂等锁定(4 形态 sha 相同);`doc` 输出 `host fn ...` + `doc --json` 的 `is_host: true`(非 host 省略该键,非 host 45 文件逐字不变)。
- **五条代价(如实登记,不粉饰)**:
  ① **tree 从「真实执行 async」降级为「拒绝 `host fn`」** —— 引擎矩阵出现**第一个 async 相关的树/VM 能力差**:v1.20 含 async 程序两腿逐字一致,v1.21 起含 `host fn` 的程序只有 VM 能跑。
  ② **单挂起点 = 无法表达「等两个事件中任一」** —— `select`/`join`/`race` 都不做,只能写 `await a; await b;` 的串行;并行等待两个宿主事件必须由宿主侧合并成一个端口。
  ③ **宿主协议是单向的(语言 → 宿主)** —— 宿主**不能**回调 Ming 函数:端口签名只接受白名单标量/载体,没有函数类型;事件驱动的宿主必须适配成"轮询式端口"。
  ④ **无超时/取消** —— 「宿主永不 resolve」= 进程停在 `await`,**无诊断**:`--max-ms` 在挂起期不推进(`M4012` 不触发),`M4020` 也不会(没有第二次挂起可计数);用户手段只有 Ctrl-C(ADR-030 §8.2 代价 ⑤)。
  ⑤ **`Json` 入向允许 `NaN`/`Infinity`** —— 语言内可持有这两个值,`jsonWrite` 渲染为 `null`;跨宿主边界不额外拒绝(与 f64 的 IEEE 语义一致)。
- **债务**:tree 的**生成器化仍是独立工作**(ADR-027 §7.6.2 的两条路:生成器化或显式续延栈;ADR-030 §2.2 后果 3)。B 让这条从「文档债务」变成**用户可见限制** —— 同一份源码 `ming run` 能跑、`ming run --tree` 报 `M4021`;本版不以"临时限制"措辞淡化它。
- **校验(文档面)**:`node tests/docs_check.mjs` **18/18**(能力矩阵新增宿主桥 🟡 行后,`CAP_EXPECT.partial` 已同步 13 → 14);六条码消息与 `docs/diagnostics.md` 逐字脚本比对通过。

### v1.20.0(2026-12-09):async v1 —— `async fn` / `await` / `with async` 语言面最小切片

**语言面版(新语言面 = minor;两条新静态码 M3058/M3059 + 一条新运行时码 M4018;tree / VM 真实执行,wasm / C 具名拒绝;无 async 程序逐字节不变)**

- **四条声明(ADR-027 §7.4 要求 GUIDE 写明)**:
  ① **async ≠ 并行** —— async 程序仍是单线程协作式,不产生并行;要并行仍用 `spawn` / `spawn_all`(进程级,既有 sync 基建)。
  ② **v1 无 async net** —— 可 `await` 的对象**仅限用户 `async fn` 的 future**;没有 `await http_get`,也没有 `sleep`/`yield`/宿主 Future 桥(清单封闭)。
  ③ **禁 async/sync 混用(M3058)** —— `async fn` 体内调用带 sync 效果的函数(`spawn` / `spawn_all` / `join` / `join_detailed` / `cancel`、`sync scope { ... }` 块)→ 编译期 error。
  ④ **禁在 async 内调阻塞 net(M3059)** —— `async fn` 体内调 `net.http_get` / `net.http_request` / `net.http_request_opts` / `net.serve` → 编译期 error,消息点名被调函数。
- **语法面**:`async fn f(x: T) -> U with async`;`async` 在 `fn` 之前、与 `pub` 并列 —— `pub async fn` 合法,**顺序固定**(`async pub fn` → M2002「"async" 之后必须是 fn(异步函数声明)」)。`async` / `await` 是**硬关键字**(`let async = 1;` → M2003[invalid-pattern];取证:全仓 173 个 `.ming` 中作为标识符占用 = **0** → 标识符轴零破坏面)。`await` 是**前缀一元表达式**,与 `!` / `-` 同一条实现路径:`await f(x).len()` 解析为 `await (f(x).len())`。`with async` = **第 15 个效果名**,无参数(上限是全局常量 64,不做 `async(limit=...)`)。
- **效果传播**:`async fn` **隐式**具备 async 效果(签名 `sig.effects` 含、`decl.effects` 不含);普通 fn 内出现 `await` 或调用 async fn **必须显式 `with async`**,否则 M3029。
- **`Future[T]`**:`async fn` 的**调用类型**;`await : Future[T] -> T`。**调用点急切求值** —— `let f = lookup(1)` 这一句就把函数体执行完,`await` 只是取**已就绪**的结果(故 `Future` 是「已求值结果的句柄」而非计划:`let f = ...; print("a"); await f;` 的顺序是 `函数体 → a`,这正是"同构同步程序"的定义)。`await` 非 future → **M3002**(消息「`await` 的操作数必须是 `async fn` 返回的 future」)。**运行期擦除**:`await` 恒等,零新 opcode。
- **三条诊断**:`M3058[async-sync-mix]`、`M3059[async-blocking-net]`(静态,exit 1);`M4018[coroutine-limit]`(运行时 panic,exit 101,活跃 async 帧数 > 64)。**限制如实登记**:M3058 / M3059 只查**直接调用 + 同函数体内的块级效果消费**,**不追踪间接链**(helper 内再调 sync/net、async 内只调 helper → 不报)。
- **引擎矩阵(tree / VM / wasm / C / AOT)**:
  · **tree** —— 真实执行(急切求值,输出 ≡ 同构同步程序)。
  · **VM** —— 真实执行(同上;**蹦床化(ADR-028)在 v1 未投入使用**)。
  · **wasm** —— **具名拒绝**:`--strict-wasm` → **exit 2** + `程序含 async:wasm 不支持 async v1(ADR-027 §7.4 / ADR-029 §6)`。
  · **C(`ming cc`)** —— 发射期拒绝:`C1 不支持该程序形态: async fn`(exit 1,不产 C 产物)。
  · **AOT(`ming build`)** —— **回退源码模式**(无 `app.bytecode.json`,stderr 具名 `M4018 在产物中无法生效`)——因 `artifact.js` 剥离 `decl`、不序列化 `fn.async`。
- **实测**:三腿一致(3 程序 × 4 腿 + 11 个扩充语料逐字节一致);`M4018` 边界 = **63 帧 exit 0 / 64 帧 exit 0 / 65 帧 M4018 exit 101**(VM 与 tree 逐字);251 层纯 fn 仍 M4005,stderr 与 HEAD 逐字节相同;panic 后 `asyncFrames` 复位为 0(**反证**:去掉复位 → 后续程序变假 M4018);非 async 程序 6 个 A/B 逐字、AOT 产物 sha256 相同、`MING_TRACE=1` 输出逐字节相同(抽查 `examples/fib.ming --no-wasm` = 5521 行);`ming doc` 非 async 输出 **90 项**(45 文件 × {text,json},含 `examples/` 子目录)A/B 零差异;`fmt` P1 修复(曾静默丢 `async`)。
- **实施期发现并修复的双引擎分歧**:`async fn` 内 `let x = v.get(0)?` 曾 VM 得 `41` / tree 得 `141`(`retKind` 未穿透 `Future`)——已修。
- **边界与债务(如实登记,不承诺)**:
  · tree 腿**未**支持真实挂起 —— v1 没有真实挂起源,故 tree 不需要生成器化;**第 4 项「可挂起 IO」落地时必须补生成器化**(ADR-029 §2.2 后果 1 / §7.2 代价 ③);任何文档不得把本版读成「tree 已可挂起」。
  · `M3058` / `M3059` **不追踪间接调用链**(helper 内再调 sync/net 不报)。
  · **worker 边界**:带 async 效果的**普通 fn** 可作为 `spawn`/`spawn_all` 任务进入子进程(worker 内 `asyncFrames` 与主实例隔离,ADR-027 §7.2.3);但**传 `async fn` 本体**是类型层拒绝 —— `M3002`(`spawn_all 的任务返回类型 Future[i64] 不能跨任务传递`)。
  · **REPL 不支持 `await`**(顶层输入无 async 上下文)。
  · async 的 **AOT wire 字段未落地**(`fn.async` 不入产物 → `ming build` 回退源码模式)。
- **校验(文档面)**:`node tests/docs_check.mjs` **18/18**(能力矩阵新增 async 🟡 行后,`CAP_EXPECT.partial` 已同步 12 → 13);`node tests/run.mjs` 全量 **2124 通过 / 0 失败**(§128 **26** check,总耗时 1430.5s);`--groups` 4 组 / 128 节;`tests/fuzz.mjs --seed 44044 --count 40` 0 分歧。

### v1.19.0(2026-12-09):VM 蹦床化 —— 帧流从 JS 调用栈搬进数据栈

**运行时架构版(opt-in 语义不变;零语言面改动,零新增 M 码;三/四引擎输出逐字不变)**

- **背景**:ADR-028。v1.18.0 的返回式暂停点已验证帧深 1 可停可恢复(66/66),但帧深 ≥2 全部不一致——根因是 `callCompiled` 递归调 `execLoop`,**外层续延住在 JS 调用栈上**,返回式暂停点救不了。
- **改造(`src/vm.js`)**:
  · `OP.CALL` 对**非 wasm-eligible 的字节码用户函数**改为**帧压入 + continue**(原为同步递归);wasm 快路径 / 内建 / std / ctor / typeobj 仍同步。
  · `OP.RET` / `OP.QMARK` 承担弹帧 + `leaveFrame` + **返回边界窄型归一**(`normBindValue(v, frame.retSpec, frame.callSpan)`)→ 帧深未走完则 `push + continue`。
  · **授权栈迁入帧记录**(`frame.authPushed`):压帧即推授权、`leaveFrame` 按帧记录还原——配对由**数据**保证,不由控制流保证;杜绝「压帧不推授权 = 子帧继承调用方授权」的 fail-open。
  · **异常展开改为一次性截断**:`callCompiled` 入口记 `base{frames/depth/callStack/*Saved/*Auth/scopeBase}`,catch 先填 `e.stack`(**必须在截断前**)再按 base 复位。
  · `execLoop` 外壳推/弹 `driverBaseStack`(try/finally);暂停时记 `pausedDriverDepth`/`pausedDriverEntry`。**嵌套 driver**(HOF 回调 / 方法体 / wasm 编组回落)内暂停 → `resumePause` 返回 `nested:true` **具名拒绝**,不静默错值。
- **实测(`scripts/probe_async_resume.mjs`)**:帧深 1..6 **432/432** 逐字一致(原帧深 ≥2 为 **0/366**);`verdict = go`。
- **AOT**:三个**字节码产物** sha256 逐字节不变(旧产物可直接跑新解释器);`dist/runtime/**` 是 `src/*.js` 副本,必然改变,`scripts/capture_baseline.mjs` 默认只作 INFO。
- **性能(CPU 时间,9 轮丢 3 轮预热,2M 次调用)**:调用密集**−5.0%**、`fib(28)` 递归 **−6.0%**(JS 递归消除);无调用的纯循环 +3.1%/+9.8% = 本机噪声地板,不能作为判据。单次 wall-clock bench 的 +8.24% 经三轮复测变 −1.66%,系噪声。
- **§126(6 条)+ §127(3 条)分节**:§126.6 锁「恢复期 panic 实例必须展开干净」;§127 锁 B1(HOF 回调)/B2(方法体)两个**禁区必须仍然失败**且为**具名拒绝**(`nested/resumed/paused/error` 逐字段断言)。**两条护栏都做过反证**:移除 `nested` 判断 → §127 由 3/3 变 0/3,复原后回绿。
- **不变的部分**:三/四引擎输出逐字;`M4005` 250 层消息与触发点逐字(`callCompiled` 入口保留一份判定,专覆盖 wasm 快路径);panic 栈内容与顺序;`MING_TRACE=1` 输出;v97.3/v97.4 窄型归一;`M3054/M3055/M3056/M3057` 首行。
- **仍是禁区(如实登记,不属本版)**:B1 同步内建/HOF 回调内暂停、B2 用户方法体(走 tree 求值器,JS 帧在 VM 之下)、B3 wasm 快路径。三者需独立 ADR(协议改造 / 方法编译进字节码)。
- **校验**:`node tests/run.mjs` **2098 通过 / 0 失败**(§126 6/6、§127 3/3)· `docs_check` 18/18 · `--groups` 4 组 / 127 节 · 差分 40/40 零分歧。

### v1.18.0(2026-12-07):VM 返回式暂停点 spike —— 帧深 1 暂停/恢复已验证成立

**能力版(opt-in 运行时设施 + §126 分节;零语言面改动,零新增 M 码,非 opt-in 路径逐字节不变)**

- **背景**:ADR-027 §7.6.1 的 v1 探针证明「用现有熔断做暂停」不成立——熔断抛 `Panic`,`callCompiled` 的 catch 在展开途中执行 `frames.length = beforeLen`,帧链在到达调用者前就被截掉(432/432 个暂停点 `frames.length = 0`)。
- **本版改造(全部 opt-in,`pauseAtStep` 默认 `null`)**:
  · 模块级哨兵 `PROBE_PAUSE`;`execLoop` 检测到暂停请求 → 置 `paused` → **`return PROBE_PAUSE`(返回,不抛)**;
  · `callCompiled` 见 `paused` 直接返回哨兵,**不执行** `depth--` / `callStack.pop()` / 授权栈弹栈;
  · `execLoop` 循环顶加 `if (this.paused) return PROBE_PAUSE` —— 挂起沿调用链**自动向上传播**,无需在每处 `CALL` 后补检查;
  · 新增 `resumePause()`:清标志 + 重新进 `execLoop`;恢复期异常原样上报(不泄漏给调用方)。
- **实测(§7.6.2,`scripts/probe_async_resume.mjs`;433 步程序)**:
  · P2 状态存活 **432/432**(v1 为 0/432)—— 返回式暂停点兑现;
  · **帧深 1:66/66 恢复后输出 + 退出码与无暂停路径逐字一致**,恢复后残余帧 0 = 完整闭环;
  · **帧深 ≥2:0/414 全不一致**(两种形态:`exit=1 vs 0` 把哨兵当返回值;`M3008 不能比较 undefined 与 int` 内层 RET 后调用方栈位错位)。
- **判定:`go(仅帧深 1)`**。蹦床化从「预判成本」升格为**已证必要项**:`callCompiled` 递归调 `execLoop`,外层续延住在 JS 调用栈上,返回式暂停点救不了——必须把帧流转成数据(主循环内 push/pop)。
- **tree 腿**:无返回式暂停点,实例上只有 `callStack` 一类簿记字段、无 `frames`/`valueStack` → 需生成器化/CPS,**与 VM 蹦床化是两笔独立工作**。
- **§126 分节(5 条)**:opt-in 零影响 / 帧深 1 闭环 / 暂停点落步边界 / **帧深 ≥2 锁定为已知失败面**(护栏:蹦床化落地后此断言必须翻转,不许被删)/ 空恢复安全。
- **校验**:`node tests/run.mjs` **2094 通过 / 0 失败**(§126 5/5)· `docs_check` 18/18 · `--groups` 4 组 / 126 节 · `node --check` 全绿。

### v1.17.1(2026-12-07):`ALL_PROXY` 兜底 + async 四条裁决入库 + 暂停–恢复探针

**修正版(1 处实现修正 + 1 处测试可复现性修正)+ 设计裁决与探针(零语言面改动,零新增 M 码)**

- **`ALL_PROXY` 兜底(§14.3.5 补)**:`pickProxy` 此前只认 `HTTPS_PROXY`/`HTTP_PROXY`,漏了业界惯例的 `ALL_PROXY`(curl 同口径)。后果不是"少支持一个变量",而是**两条路径不同口径**:本实现判「无代理」→ 回落原生 `fetch` → `fetch` 却按 `NODE_USE_ENV_PROXY`+`ALL_PROXY` 走了代理。实测:对 `127.0.0.1:1` 的连接拒绝被代理接走并回包,`is_err` 从 `true` 翻成 `false`。补上后两条路径同口径;优先级仍为 `HTTPS_PROXY`/`HTTP_PROXY` 高于 `ALL_PROXY`(实测 7897 压过 10808)。
- **§123 连线用例可复现性(tests/run.mjs 的 `runMing`)**:`runMing` 默认剥离代理环境变量(`HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY`/`NO_PROXY` 及小写),需要代理的用例(§125)显式传 `env`。与既有 `MING_WASM_STRICT`/`MING_NO_OPT` 剥离同款先例。原因:开发者 shell 导出代理后,「对 127.0.0.1:1 连接拒绝」的断言会被代理接走而假失败(v123.74/77/116 实测复现);AGENTS §6.7 要求测试输出可复现。
- **ADR-027 §7.2 四条裁决入库**(原「开放问题」全部关闭):① `async fn` 内禁调 `with sync`(M3058 预留)② `await` 已完成 future **仍算**挂起点(契约按静态集合)③ 协程**硬上限 64**(M4018 预留)④ v1 不做 async net,`async` 内禁调阻塞 net(M3059 预留)。附 §7.4 实现门五条 + §7.5 v1 总则。
- **ADR-027 §7.6.1 探针实测(`scripts/probe_async_resume.mjs`,新增)**:P1 暂停点可达 **432/432**;P2 **状态存活 0/432**——`frames.length` 恒为 0,根因是熔断靠 `throw`,而 `callFunction` 的 `catch` 在展开途中执行 `frames.length = beforeLen`;**P4** 续延 8 项里 7 项在实例字段、唯一不可复制的是帧深 ≥2 的外层续延(在 JS 调用栈);**P5** wasm 直调让步计数**非单调**(K=13 → steps 63)。**判定:当前架构 no-go**,需 ① 返回式暂停点 ② 蹦床化,顺序不可颠倒。连带结论:async 程序必须 wasm `eligible = 0`——§7.4 的具名拒绝从「保守」升格为**等价性前提**。
- **`docs/design.md §4.1` 能力边界三分**:语言内核 / 标准库 / 官方宿主驱动 + 三条判定规则 + 三个已落地案例。**统一对外表述**:「Ming 编排 + 宿主浏览器驱动」(README / GUIDE / browser-automation.md 三处落地)。
- **`plan.md §12` 轨道划分与依赖**:三轨道(内核 / 运行时协作 / 宿主边界)+ 依赖写死(browser 深度内收 ← 可挂起 IO;**不依赖**「先重写 CDP」)+ 优先级 + 明确否决。
- **校验**:`node tests/run.mjs` **2089 通过 / 0 失败**(1405.8s;§123 122 全过、§125 5 全过)· `docs_check` 18/18 · `node --check` 全绿。

### v1.17.0(2026-12-07):net 出站代理(env 驱动)+ §125 回归分节

**能力版(零语言面改动,零新增 M 码)**:geo 受限环境下 20 个自举工具此前全部不可用(整站 403),本版补上 interp 面的出站代理。

- **net 代理支持(§14.3.5)**:`HTTPS_PROXY`/`HTTP_PROXY`/`NO_PROXY`(及小写变体)env 驱动,零 API 面变更——不加内建参数、不加新效果。实现 = 代理存在时走 `node:http`/`node:https` + **CONNECT 隧道**(自定义 `https.Agent.createConnection`),复用 Node 的 HTTP/1.1 客户端(分块编码/响应解析不自写);**无代理时保持原生 `fetch`,行为与引入前逐字节一致**。支持 `user:pass@host` 代理认证(Basic)、重定向手动跟随(≤6 跳,303/301/302 的 POST 降级 GET)、`NO_PROXY` 三种形态(精确 host / 前导点 / 通配 `*`)。
- **为什么不用 Node 内建旗标**:实测 Node 24.11.0 的 `--use-env-proxy` 对 `fetch` 与 `node:https` **均不生效**(加不加旗标出口 IP 不变);`NODE_USE_ENV_PROXY=1` 环境下 `fetch` 确实吃代理,但该变量非默认值且 Node 18/20/22 无此能力。本实现**不依赖 Node 版本与任何 env 开关**。
- **踩到的两个真陷阱(如实登记)**:① `NODE_USE_ENV_PROXY=1` 会让 **`node:http` 自己**也走代理——若不传显式 `agent`,手动隧道会被 Node 二次代理,`path` 里的目标端口被改写成代理端口(症状:代理收到 `/probe` 相对路径);修法 = http 分支传 `new http.Agent({keepAlive:false})`。② `http.request(url, opts)` 合并时 **URL 的 `hostname` 优先于 `opts.host`**——必须显式写 `opts.hostname`,且不传 URL 参数。
- **§125 回归分节(5 条断言,全离线)**:本地目标 + 本地代理(**均放独立进程**——本套件用 `spawnSync` 跑子进程,父进程事件循环在 `spawnSync` 期间被阻塞,若服务器在父进程内则无法 accept,子进程必超时 abort;§79 echo 服务器同款模式)。代理改写 URL 追加 `via=proxy` 标记,目标回显 `req.url`——**标记出现恰好 1 次 = 代理被走通且只走一次**。覆盖:HTTP_PROXY 生效 / 绝对 URI 形态 / NO_PROXY 旁路 / 无代理变量直连(零回归锚)/ 按 scheme 选变量。
- **实测**:`HTTPS_PROXY=http://127.0.0.1:7897` → moltbook `200` 真实账号数据(此前 `403 geo_blocked`);`10808`(该代理不路由 moltbook)→ 仍 403(证明是代理侧路由,不是实现问题);`NO_PROXY=moltbook.com` → 旁路 → `fetch failed`。
- **已知边界**:仅 interp(tree/VM)面,C 后端仍无代理(ADR-025 §4 维持登记);代理是运行时环境,**不属确定性承诺面**(与 `net` 本身的外部依赖同性质);仅支持 Basic 代理认证;不校验代理证书链(由 Node `tls` 默认策略决定)。
- **校验**:`node tests/run.mjs` **2089 通过 / 0 失败** · `--groups` 4 组 / 125 节 · `docs_check` 18/18 · §125 5/5。

### v1.16.0(2026-12-06):无头浏览器能力增强——actionability 自动等待 + 常驻池 + 类型检查 + 三处缺陷修复

**能力版(零语言面改动,零新增 M 码)**:驱动的交互可靠性与并发经济性各上一个台阶,并首次有了类型检查面。

- **actionability 自动等待(T14)**:`click`/`dblclick`/`fill`/`type`/`hover`/带选择器 `press` 在动作前做四层检查——存在 → 可见 → **稳定**(60ms 两次 `getBoundingClientRect` 四值严格相等)→ **可接收事件**(中心点 `elementFromPoint` 命中自身/后代)。失败原因具名(`not-attached`/`not-visible`/`stable-timeout`/`obscured-by:<描述>`),不再只有"元素不可见"。兼容取舍:超时后**仍执行动作**(不改变既有语义),仅在步骤结果附 `actionability:{ok,reason}` 只增字段。实测:遮挡场景被 `fixed` 遮罩挡住时报 `obscured-by:div#overlay`;动画按钮在静止后才点击(`clickAt` 在 `animationend` 后 115ms)。
- **dblclick 真双击(T14)**:从「与 click 共用分支、`clickCount` 固定 1」改为 CDP 真实双击序列(`mousePressed(1)→mouseReleased(1)→mousePressed(2)→mouseReleased(2)`),浏览器自然派发 2 次 click + 1 次 dblclick。实测计数 `click=2 / dblclick=1`,与单击(`1/0`)可区分。**文档旧表述「不是双击」已作废。**
- **常驻池(T16/T19)**:新增 `examples/browser_auto_lib/pool.mjs`——一个驱动进程内维持 N 个常驻 Chrome,任务分配空闲 worker、任务结束只关页面不关浏览器。新旗标 `--plans` / `--plan-dir` / `--pool-size`(默认 1,上限 8)/ `--out-dir`;`--script` 单 plan 模式行为逐字节不变(canon 2614/2678 全等)。**实测并发为真**:两 worker 端口 9992/5095 区间重叠,page 复用(targetId 变、端口不变)。**已登记取舍**:同 worker 内 cookie/localStorage/IndexedDB 共享(page 只隔离 DOM/JS 全局),`--profile` + `pool-size>1` 用 `pool-worker-<i>` 分目录。池按 `min(poolSize, planCount)` 启动;Ming 侧按 `POOL_BATCH` 分批以绕开 `proc.exec` 的 55s 硬上限。
- **三处缺陷修复(T15)**:① xlsx 有效数字闸门从小数位不管改为**合计**闸门(去符号/前导零后数字总数 >15 才退 `inlineStr`),`123456789012345.6` 不再被 Excel 截断;② XML 1.0 非法码点(U+0000–0008/000B/000C/000E–001F/FFFE/FFFF)过滤为 U+FFFD,含 U+FFFE 的 CSV 不再产出打不开的 xlsx(改前 `LoadXml` 直接失败);③ CJK 列宽(上一版)保持。
- **DevToolsActivePort EBUSY 竞态(T20)**:Windows 上 Chrome 写端口文件时读会被锁,多批运行时约 1/6 概率整批失败。修复:读取包 try/catch,`EBUSY`/`EPERM`/`EACCES`/`ENOENT` 视为「尚未就绪」继续轮询,其余错误仍致命。**注入对照**:改前注入 EBUSY 即抛错,改后成功启动;真实启停 20 次 0 失败。
- **类型检查(T21)**:8 个驱动文件加 JSDoc 标注,新增 `tsconfig.json`(allowJs + checkJs + noEmit,`strict:false` 是刻意的渐进口岸径)与 `scripts/typecheck.mjs`(探测本地 → npx → 全局 tsc;缺 tsc 时打印提示并 exit 0,与 gcc 探测同理)。基线 15 个类型错误全部按类型层修复(撤销标注可原样复现 15 个,证明无运行时改写),`tsc -p tsconfig.json` 归零。**tsc 不是运行时依赖**,零依赖纪律不变。
- **测试与文档同步**:`v124.6` 模块数 6→7、`v124.7` 入口行数阈值 500→600(JSDoc 增行,动作仍在 runner);`docs/browser-automation.md` 新增 §1.5 池模式、§5.8 `proc.exec` 55s 硬上限、§5.9 类型检查;ADR-026 补 R-6 与 7 模块依赖图。
- **校验**:`node tests/run.mjs` **2084 通过 / 0 失败**(1587.3s,§124 pass=9 fail=0)· `--groups` 4 组 / 124 节 · `docs_check` 18/18 · `node --check` 8/8 · 单页 19 步 PASS(4 步带 actionability)· 批量 4/4 PASS(scrollItems=18)· `tsc -p tsconfig.json` 0 错误。
- **审查**:9 个任务、18 次独立 code-reviewer、4 轮修复。抓到并处置的问题包括:`--pool-size 9` 实际起 8 个 Chrome(m2 优化为 `min(poolSize, planCount)`)、out 写盘失败会终止整池(m3 纳入 per-plan catch)、`tsconfig` 里遗留本机 TEMP 绝对路径(MINOR,已删)。

### v1.15.1(2026-12-05):无头浏览器工具链收口——驱动模块化 + §124 回归分节 + xlsx 长数字保真

**工程收口版(零语言面改动,零新增 M 码)**:驱动按 ADR-026 拆分、浏览器工具链首次纳入回归门槛、xlsx 两处数据保真缺陷修复。

- **ADR-026 + 驱动模块化(T11/T12)**:`examples/browser_auto_cdp.mjs` 1897 行 → 入口 445 行 + `examples/browser_auto_lib/` 6 模块(args 150 / browser 217 / cdp 212 / runner 871 / script 39 / server 95)。**核心判断:`proc.exec` 依赖的是入口路径稳定,不是实现单文件**——入口路径 / CLI / 28 动作 / 退出码 / stderr 行序全部不变,归谬依据是"拆分前的文件本就从未自包含"(5 条 `node:` 内建 import + 运行时读 `--script` / `--out`)。等价性证据:单页 `canon` 2614 chars / 2678 B 全等、批量 4 目标逐份 `out/p0..p3.json` 全等(1538 / 1538 / 1765 / 2042)、错误路径三份 stdout+stderr **与拆分前逐字节相同**、`node --check` 7/7、绝对入口跨 CWD 可跑。
- **§124 回归分节(T10)**:浏览器工具链首次进门槛——`v124.1–2` csv2json 的 RFC 4180 混合语料(引号内逗号 / `""` 转义 / 字段内 LF);`v124.3–5` csv2xlsx 手写 ZIP 三面(前 4 字节 / EOCD 中央目录恰 6 条目 / 15 位走 `<v>`、18 位走 `inlineStr` 保真);`v124.6–9` ADR-026 检查面义务(6 模块逐个 `--check` + 入口 `case` 命中 0)。**端口纪律 → `PAR_GROUPS` 组 0**(组内串行)。套件 2069 → **2084 项全绿**。
- **xlsx 长数字保真 + CJK 列宽(T9)**:`is_number` 增有效数字闸门——整数部分 >15 位退为 `inlineStr`(Excel 只保 15 位有效数字,18 位订单号/时间戳不再截断或转科学计数);列宽改按**显示宽度**(CJK / 全角 / emoji 记 2)计算,`width = clamp(8, 60, dw*1.1+2)`,24 汉字列 28.8 → 54.8。
- **§5 fmt 测试口径修正**:`browser_auto*.ming` 的 `run` 输出含随机端口 / 随机 UA / CDP 耗时,天然不可重复;§5 对它们只保留「fmt 解析 / 幂等 / 可编译」三项确定性断言,「运行结果不变」由 §124 的离线冒烟替代。**这是测试口径的诚实修正,不是放宽**——原断言对这类示例本就无法成立。
- **测试语料修正(v124.2)**:原语料用 `join(CRLF)` 拼装,导致"字段内换行"被连带写成 CRLF,与注释「LF 字段内换行」及期望 `line1 + LF + line2` 矛盾;改为显式字节串(记录分隔 CRLF、字段内裸 LF)。csv2json 行为本身正确,未改实现。
- **校验**:`node tests/run.mjs` **2084 通过 / 0 失败**(总耗时 1432.1s,§124 3.8s pass=9 fail=0)· `tests/run.mjs --groups` 布局自检 4 组 / 124 节 · `docs_check` 18/18 · `node --check` 7/7 · 单页 19 步 PASS · 批量 4/4 PASS。
- **审查**:每任务独立 code-reviewer;共 5 任务、8 次审查、3 轮修复。抓到 BLOCKER 级文档缺陷(ADR 依赖图缺两条必然后边、每步等价性漏批量逐目标比对、stderr 顺序描述与实测不符),全部修复后 APPROVE。

### v1.15.0(2026-12-05):无头浏览器工具链——滚动判停改接口计数 + xlsx 数值列与样式 + 采集可观测性 + 权威文档

**示例与自举工具新增(零语言面改动,零新增 M 码)**:`examples/browser_auto_cdp.mjs`(CDP 驱动,28 个动作)· `examples/browser_auto.ming`(单页编排)· `examples/browser_auto_batch.ming`(批量编排)· `tools/csv2json.ming`(#19)· `tools/csv2xlsx.ming`(#20)· `docs/browser-automation.md`(能力与边界)。

- **架构三条硬约束(如实登记)**:① Ming 无 `async/await` → 异步边界只能落在进程边界,并发靠 `std.sync.spawn_all`;② Ming 无 WebSocket/DOM → CDP 必须外置为 Node 进程,`proc.exec` 是唯一缝;③ **污点代数禁止「文件内容 → 干净字节」**(`Untrusted[Vec[u8]]` 元素读得到 `Untrusted[i64]` 且污标量无净化器),故 `.xlsx` 只能做值级转换——单元格走「XML 转义 → CR/LF/TAB 规整 → `sanitize_cli_path` 取净」,整块字节搬运不可行。
- **驱动(T5/T8 收口)**:`--block` 两级归一化——大小写不敏感映射 CDP 枚举 + 逐个剔除本机协议不认的值(未知值告警跳过;全被拒 exit 1);失败路径显式 `process.exit` + 同步 stderr 根因 + 管道 `destroy`,消除 55 秒悬挂与"无输出(exit=-1)";`infiniteScroll` 判停改「连续 N 轮接口计数不增」(`--scroll-idle-rounds`,默认 2),`scrollHeight` 仅作辅证——虚拟滚动页不再误停;`Browser.close` 优雅退出以刷盘。
- **编排(T3/T7 收口)**:CSV 增 `fetched_at`(形态校验,失败回落 `1970-01-01 00:00:00` 哨兵 + stderr 告警)与 `error`(stderr 首行,去引号/制表/换行,截断 120 字符);`retry.txt` 改 `<目标>\t<原因>` 两字段(旧格式向后兼容);`--scroll-idle-rounds` 显式下发。
- **xlsx(T2 收口)**:`is_number` 判定 → 数值单元格 `<v>`(可聚合),否则内联字符串;新增 `xl/styles.xml`(表头加粗 + 浅灰填充)与 `<cols>` 估宽;ZIP 为 store 法手写(仅 CRC32,零压缩零依赖),六部件。
- **校验**:`ming check` × 4 = 0 · `ming fmt --check` × 3 = 0 · `node --check` 驱动 = 0 · `docs_check` 18/18 · 单页 19 步 PASS · 批量 4/4 PASS(`pages=3/pageItems=9`、`scrollRounds=6/scrollItems=18`)· xlsx 5 行 60 格 ZIP 可解压。
- **审查**:每任务独立 code-reviewer(未参与实现),逐条答复验收项;共 12 次审查、4 轮修复,抓到 2 个 BLOCKER 级缺陷(`--block` 小写静默失效致拦截为空、`spawn_all` 并发下重试残留)与 1 个 MAJOR(`select`/`scroll to` 静默不抛错与文档不符),全部修复。(测试:既有 2084 项未受影响,本次改动全在 examples/tools/docs。)

### v1.14.0(2026-11-30):P1 6.2 batch 6 = C 后端 net 发射 MVP = net.http_get(ADR-025)

> 版本号三处同步(package.json/bin VERSION/GUIDE 头部)由矩阵/文档 agent 先行交付;测试计数回填(2084)、全量回归与矩阵实跑已由架构师联调批执行(src/cbackend.js net.http_get 发射落地 + tests §123 C 腿语料)。两 agent 并发:实现 agent = src + tests/run.mjs;矩阵/文档 agent = support_matrix 行校准(21 探针 grep 全查:无 net 行) + 本文件(头部版本链/§14.3 链/§14.3.4/本条目) + capabilities/README 三语/AGENTS/plan §4.36。**零新增 M 码**(M3056 复用)。bin/ming.js 编译旗标 win32 条件行 `-lws2_32` 由架构师联调批处理(本 agent 禁改 bin 其余行)。

- **范围(ADR-025 §1)**:仅 **`net.http_get`** 真实发射——返回 `Result[(i64, Untrusted[str]), str]` = **(status, body) 元组**;`http_request`/`http_request_opts`(Json/Map 载体 = 载体泛化批)与 `serve`(C 面服务端 = 独立裁决)仍发射期具名拒绝 fail-closed。完成后 cc 的 net fail-closed 面只剩上述三内建;proc 维持具名拒绝。
- **载体与运行时(ADR-025 §2)**:① **元组载体 = 扁平特化**——新 `ming_hs { long long status; ming_str body; }` + Result 变体 `ming_res_hs { ok; status; body; e; }`(无指针;通用元组表示 = 载体泛化批);② **传输 = http:// 明文**——POSIX socket + winsock2(`#ifdef` 分派)+ HTTP/1.1 GET 手写解析(Connection: close);win32 编译旗标条件追加 `-lws2_32`;③ **M3056 C 面前置(连接前)**——授权表 `net_auth_<idx>[]`(host)+ `net_scheme_<idx>[]`(scheme,声明 scheme 键时)+ 调用点前置 `ming_net_authorize(url)`:urlHostOf 切片(`://` 后至首个 `/?:`,fail-closed)+ scheme 检查——越权 **stderr 首行与 interp M3056 逐字一致 + exit 101**;裸 net = 零表零检查(零破坏);④ **污点**——body = `Untrusted[str]` 运行时擦除 ≡ str,`print(body)` 透传合法(v0.77 出向透传先例);⑤ **求值序**——url 实参物化 → authorize → 请求(#90 纪律);⑥ **消费面 MVP**——let 二元 PTuple 解构 `let (s, b) = expr`,match-on-Result 不做(载体泛化批);⑦ **上限/超时尽力对齐家族**——8MB 响应上限(超限 → Err,消息含字节数)、35s 默认超时(SO_RCVTIMEO + connect 阻塞容忍(登记),对齐 interp 35000ms),Err 消息形态尽力对齐不承诺逐字,M3056 门禁消息承诺逐字。
- **引擎能力差(如实登记)**:无重定向跟随(3xx 响应体原样 Ok 返回;tree/VM fetch 自动跟随)、无代理(C 直连;interp 经 Node fetch 吃环境代理变量)、https 无 TLS = **Err 具名**(消息注明"C 腿无 TLS;https 用 tree/VM 引擎或改 http 明文"——Err 载荷而非 panic,与 Result 错误模型一致;树/VM https 成功时的三引擎值差 = 引擎能力面)。
- **资格面与产物零校准**:`opts.netEffects` 仅 cc 路径启用(fsEffects 同款旗标;wasm net 永不 eligible 不变);非 net 程序 C 产物逐字节不变(net 运行时/授权表按需发射;winsock 启动代码仅 win32 路径);v58.11 与 batch 4/5 产物指纹锚不受影响。**零新增 M 码**(M3056 复用)。
- **support_matrix 校准(矩阵/文档 agent 交付)**:21 探针全查(grep 定位)——**无 http/net 相关行**,本批零校准,矩阵无 net 行登记;若架构师希望 net 批增列(http_get 127.0.0.1 回环探针,载体批行 19 同款期望先行),联调批裁决(ADR-025 §3 只要求"相关行 cc 格 → ✅",无行可校)。
- **登记不做(ADR-025 §4,点名制)**:https 的 TLS(零依赖纪律;系统 libssl = 独立 ADR)、代理环境变量支持、重定向跟随、http_request/serve 的 C 面(Json 载体/服务端 = 独立裁决)、通用元组表示、match-on-Result 语句、IPv6 字面主机(与 interp 同口径,非本批新增)。
- **文档**:GUIDE 头部版本链/§14.3 C 后端 bullet 链(→ v1.14 batch 6 net 发射 MVP)与"其余 fs 内建…net/proc"消项(仅 proc 维持具名拒绝)/§14.3.4(新增)/§24 本条目、docs/capabilities.md(参数化效果行 batch 6 消项——"net 的 C 真实发射"移出未覆盖清单,MVP 边界 = http_get)、docs/diagnostics.md(M3056 C 面发射点更新)、README 三语(版本历史行 + 状态表)、AGENTS(§1 版本/§3 套件数/§10 状态链与点名制)、docs/plan.md §4.36、版本三处(package.json/bin VERSION/GUIDE 头部)v1.14.0。
- **联调待办(架构师批)**:① 全量回归已由架构师联调批执行(2084 项 0 失败;8 处数据槽回填 + 本条目提法收口),docs_check 18/18 全绿(注意:占位符只回填总测试数,勿出现在 "+N check" 位置——batch 5 占位复用笔误教训);② support_matrix 全矩阵实跑(本批无 net 行,基线 105 格不变;若裁决增列 net 回环行则 110 格);③ bin `ming cc` 编译旗标 win32 条件行 `-lws2_32` 落地(1806 行附近,由联调批处理);④ fuzz 抽查(生成器无 net 形态,预期 0 分歧);⑤ 实现面如与 ADR §2 骨架有出入(Err 消息形态/ming_hs 命名/拒绝模板),以实现为准回校本条目与 §14.3.4。

### v1.13.0(2026-11-30):P1 6.2 batch 5 = C 后端 fs 发射第二批 = 载体批(ADR-024)

> 版本定稿与测试计数回填已由架构师联调批执行(2054;全量回归 0 失败、fuzz 三种子 ×40 分歧 0、docs_check 18/18、矩阵 105 格实跑全符 + 本文件支持矩阵文档已 --write 重生成)。两 agent 并发:实现 agent = src(cbackend 11 内建发射)+ tests §123 v123.97+;矩阵/文档 agent = support_matrix 行 19 校准 + 本文件(头部版本链/§14.3 链/§14.3.3/本条目)+ capabilities/README 三语/AGENTS/plan §4.35。**零新增 M 码**(M3054/M4003 复用)。联调批顺带补丁:vs.get 具名化(原"let 推导 null"泛型消息);mkdir_p 反斜杠分隔符 #ifdef _WIN32 包裹(POSIX 上反斜杠 = 合法文件名字符,与 Node 同口径)。独立审查 1 MAJOR 登记(见 §14.3.3 诚实登记:rm_rf/rename 摘除位的符号链接跟随语义)。

- **范围(ADR-024 §1)**:11 内建全量真实发射——`write_bytes`/`append_bytes`(Vec[u8] 实参)、`read_bytes`/`read_bytes_range`(Result[Untrusted[Vec[u8]],str])、`list_dir`(Result[Vec[Untrusted[str]],str],**新 ming_vecs 结构**)、`make_dir`/`remove_file`/`remove_dir`/`remove_dir_recursive`(Result[bool,str])、`copy_file`/`rename`(源、目标**双 authorize 前置**,顺序 = 实参源码序,与 interp fsGate 双路径位同序)。完成后 cc 的 fail-closed 面只剩 **metadata**(Untrusted[Json] 载体,C 面无 Json 表示——载体泛化批)与 **net/proc**。
- **载体与运行时(ADR-024 §2)**:① **Vec[u8] ≡ ming_vec 复用**——元素 long long 承载字节值,len/下标/既有 Vec 机械全复用;write_bytes/append_bytes 序列化逐元素按 interp `u8VecToFile` 同口径校验(0..255,越界 → Err 尽力对齐);read_bytes_range 语义对齐 interp(8MB 上限、start/len 非负、**短读合法**);`Untrusted[Vec[u8]]` 运行时擦除 ≡ Vec[u8](v0.77 第三载体先例)。② **Vec[str] = 新 `ming_vecs { ming_str* d; long long n; long long cap; }`**——`ming_fs_list_dir` 物化(readdirSync 顺序 = readdir 顺序,平台序如实登记不承诺);消费面 MVP = **len() + 下标读(越界 → M4003 首行逐字)+ unwrap/print 透传**;`Untrusted[str]` 元素擦除 ≡ str;**mut(push/set)与 for-in 具名拒绝**(C1,登记后续批)。③ **授权表零改动**——fs_auth_<idx>[] 机制复用,copy_file/rename 调用点前置两次 ming_fs_authorize,越权首行与 interp 逐字 + exit 101。④ **Err 载荷尽力对齐**(同 batch 4 诚实登记)——C errno → ming_fs_error 扩词(readdir/mkdir/rm/rmdir/copy/rename 等),不承诺逐字;**M3054/M4003 门禁消息承诺逐字**。⑤ 资格面零改动——opts.fsEffects/sigExt4 仅 cc 路径;wasm fs 永不 eligible 不变;非 fs 程序产物逐字节不变(新运行时块按新旗标按需发射)。⑥ **match-on-Result 语句仍不做**(消费 = unwrap/`let _ =`,同 batch 4)。
- **登记不做(ADR-024 §4,点名制)**:metadata 的 C 发射(Untrusted[Json] 载体批,独立裁决)、Vec[str] mut/for-in、VecLit[u8] 字面量(除非 ming_vec 共享路径自然容纳则顺带)、match-on-Result 语句、net 的 C 发射(独立 ADR)、Err 消息逐字(平台形态,尽力对齐)。
- **support_matrix 校准(矩阵/文档 agent 交付)**:行 19(read_bytes_range)cc 格 ⛔ C1 → ✅ ok('2\n')——语料消费形态 match-on-Result → unwrap、写盘设置位 write_bytes+to_bytes → write_file(语料收敛到 ADR 已承诺发射形态——write_file=ADR-023 §2、read_bytes_range=ADR-024 §1、unwrap+ming_vec len 消费=ADR-024 §2.1,probe 主旨"范围读+短读"不变);期望来源 = 四腿实跑(tree/vmOnly/vm/AOT 字节码形态全部输出 '2\n',2026-11-30 实测)+ ADR 推导,**期望先行,待实现落地后联调复核**(行内注释登记)。21 行全查(grep 定位):无 list_dir/copy_file/rename/metadata 独立行,metadata 行不存在(钉死拒绝模板登记于 §14.3.3)。
- **文档**:GUIDE 头部版本链/§14.3 C 后端 bullet 链(→ v1.13 batch 5 载体批 16 内建)与"其余 fs 内建"消项/§14.3.3(新增)/§24 本条目、docs/capabilities.md(参数化效果行 batch 5 消项——"其余 fs 内建的 C 发射"移出未覆盖清单,只留 metadata 与 net C 发射)、README 三语(版本历史行 + 状态表)、AGENTS(§1 版本/§3 套件数/§10 状态链与点名制)、docs/plan.md §4.35、版本三处(package.json/bin VERSION/GUIDE 头部)v1.13.0。
- **联调待办(架构师批)**:① 全量回归已由架构师联调批执行(2054 项 0 失败;计数已回填);② support_matrix 全矩阵实跑复核(行 19 cc 格期望先行验证;`--write` 重生成 docs/support-matrix.md);③ fuzz 抽查(生成器无 fs 形态,预期 0 分歧);④ 实现面如与 ADR §2 骨架有出入(Err 词表/ming_vecs 命名等),以实现为准回校本条目与 §14.3.3。

### v1.12.0(2026-11-30):P1 6.2 batch 4 = C 后端 fs 真实发射 MVP + net scheme 参数(ADR-023)

> 版本定稿与测试计数回填已由架构师联调批执行(2033;全量回归 0 失败)。实现面:src 六文件(cbackend/checker/interp/parser/wasm/diag)+ tests §123(scheme v123.70–78 + C 腿 v123.80–90 + 联调批 v123.91/92;v123.40/41/43/45 重校准);**联调批顺带修复实现面两缺陷**(测试 agent RED FLAG #1/#2):方法 base 物化白名单补 rstr/rbool(一点式方法链 `fs.read_file(..).unwrap()` 曾发射 null base 不可编译)、ming_fs_read_file 自 fsRuntime 按 usesFsRead 拆分门控(write-only 程序曾缺 ming_res_s typedef 不可编译;read_file 程序产物字节不变);**零新增 M 码**(M3054/M3056 复用,M3055 同码扩域)。

- **net scheme 参数(ADR-023 §3;ADR-022 §1 登记候选兑现)**:语法 `with net(host = "h", scheme = "https")`——**scheme 键仅 net 效果接受**(fs/exec 具名 M2008;net 未知键消息更新为 `效果 "net" 仅支持 host 与 scheme 键(ADR-022 §1/ADR-023 §3),得到 "<键名>"`),值必须**纯字符串字面量**(M2001,禁插值/变量,expectStrLit 注入卫生同 host);多 scheme 并集声明序去重(同 host 口径)。**兼容裁决(零破坏锚)**:**未声明 scheme 键 = 任意 scheme 授权**(裸 net 与 `net(host = ...)` 均适用)——既有 net 程序运行时行为逐字节不变,M3056 三既有消息形态不变。存储:checker effectParams Map 新键 `net-scheme`(string[],并集声明序去重;裸 net 节点两域均不登记);wire/validation 按既有域泛化自然容纳。
- **scheme 运行时强制(M3056 同码)**:interp `netGate` 在 host 检查通过后追加 scheme 检查——URL scheme 段(`://` 之前,MVP 字符串切片)与授权 scheme **比较,大小写不敏感**(不白名单;2026-12-19 N-1 修复时统一),越权 → M3056 panic exit 101(初始门在连接前;重定向逐跳复核),消息含请求 URL、请求 scheme 与活跃 scheme 授权集 `net(scheme = "...")`;scheme 活跃时 host 拒绝消息追加 scheme 信息段;URL 解析失败变体不变(fail-closed 在 host 位先行具名)。承载 = 帧授权 host 数组上的**非枚举属性**(vm.js/compiler.js/artifact.js 零改动,JSON 序列化不携带);AOT 产物面无 scheme(net 程序恒源码回退,v0.62 惯例)。本地函数副表 scheme 字段参与同名冲突检测(fail-closed 口径同三域)。
- **scheme 静态包含(M3055 扩 net-scheme 域,同码)**:调用方声明 scheme 集、被调方参数化 net 未声明 scheme = 任意 scheme 请求(无界要求)→ M3055(域具名消息 + 域具名 hint);双方均声明 → 精确相等集合包含(∀q∈Q: q ∈ P),列出未覆盖 scheme;调用方未声明 scheme 键 = 覆盖一切(直接通过);被调方裸 net 由 host 域 M3055 具名,scheme 域不双报。
- **C 后端 fs 真实发射 MVP(ADR-023 §2;v1.10 fail-closed 门的替换位)**:五内建 `read_file`/`write_file`/`append_file`/`exists`/`is_dir` 真实发射——`ming_fs_*` 运行时直包 C stdio(零第三方依赖)+ 逐函数授权表(`fs_auth_<idx>[]` + 计数,同模式集共享一表)+ `ming_fs_match` **严格复刻 interp `fsPatternMatch` 三形态**(同一路径×模式矩阵与 interp 全等,测试基准)+ 调用点前置 `ming_fs_authorize`:越权 → **stderr 首行与 interp M3054 逐字一致 + exit 101**(C 侧首行纪律);授权 = 每函数自身声明集(b22 spec §6 定案),**裸 fs = 无界零检查零表**。载体面:ming_res 泛化 str/bool 载荷(`Result[str,str]`/`Result[bool,str]`;ok 载体穿透 `Untrusted[str]` 运行时擦除 ≡ str——`read_file` 签名形态),`exists`/`is_dir` 返回**裸 bool**(与既有语言签名一致),Result 消费 = unwrap/`let _ =` 丢弃两路径(match-on-Result 语句登记不做);实参按源码序物化(#90 纪律——write_file 的 content 物化先于 authorize,与 interp 实参求值序一致)。
- **资格面与产物零校准**:`opts.fsEffects`/`sigExt4` **仅 cc 路径启用**(cbackend run 设定;wasm 路径 analyze 不传——fs 函数**永不 wasm eligible 现状不变**,VM 回落维持 interp callStd 单点 M3054 强制);非 fs 程序 C 产物逐字节不变(`usesFs`/`usesResS`/ming_res_s 运行时按需发射,golden 零校准锚)。**诚实登记的引擎差异**:C read_file 非法 UTF-8 字节原样保留(interp 解码为 U+FFFD 替换)、Err 消息对 Node 形态尽力对齐(未映射 errno 回退 `ERR(<n>)` 前缀)——不承诺逐字。**架构师已实测**:五内建双引擎输出逐字节一致、越权 M3054 首行逐字一致 exit 101。
- **fail-closed 面不变**:非 MVP fs 内建(list_dir/make_dir/copy_file/rename/remove_*/read_bytes 系列/metadata——Vec[str]/Json 载体批)cc 仍具名拒绝;net/proc 调用仍具名拒绝——**net 的 C 发射不做**(C 内 HTTP 客户端实现,独立 ADR;**scheme 参数因此仅 interp 面生效**,如实登记)。
- **登记不做(ADR-023 §5,点名制)**:其余 fs 内建 C 发射(Vec[str] 载体批: list_dir/remove_dir 系列;copy_file/rename)、net 的 C 发射(独立 ADR)、match-on-Result 语句、scheme 通配、URL scheme 大小写归一(RFC 完整语义)、Windows 路径分隔符特判(按字面前缀语义,C 侧与 interp 同口径)。
- **文档**:GUIDE §14.3.2(新增)/§14.3 C 后端 bullet 改写/§14.3.1 scheme 键放行校准/§14 效果集 bullet、docs/diagnostics.md(M3056 hint scheme 维同步 + M3054 C 面发射点 + M3055 net-scheme 域)、docs/capabilities.md(参数化效果行 batch 4 消项)、README.md(版本历史 + 状态)、docs/plan.md §4.34。
- **独立审查轮(架构师监督,code-reviewer 独立审查 REQUEST_CHANGES → 全修,零新增 M 码)**:**B1** = `Result[bool,str]` 的 `unwrap_err` 对 Ok 载荷复用 ri64 助手按 `%lld` 打印(`Ok(1)` vs tree/VM `Ok(true)`,M4006 首行三引擎分歧,硬规则 1,实测复现)→ 专用 C 助手 `ming_res_b_unwrap_err`(bool 口径,`usesResBU` 按需发射,非 rbool 程序产物逐字节不变);**M1** = 纯 scheme-only 声明(`with net(scheme = "s")` 无 host)三面不一致(checker effectParams 无 `'net'` 键被包含判定误读为"调用方裸 = 无界" → check 绿/运行时恒拒反向失准;运行时 `netAuthOfEffects` 本就产出空 host 集全拒,实测 M3056 活跃授权集 `[]` fail-closed)→ **option ②:checker 登记 `'net' = []`**(与 `exec(allow = [])` = 全拒合法的既有空集先例同构,ADR-022 §1"合法但无意义,如实允许";resolveSigs/impl 两站点;登记后包含按空集判定——scheme-only 调用方 + host 被调方 M3055 双域具名、host+scheme 调用方 + scheme-only 被调方 vacuous 通过,wire 空集照写,sig 还原路径 `ep.has('net')` 命中使 1040 注释口径成立);**M2** = `let r: Result[bool, str] = Err("x")` check 绿但 cc 具名拒绝"返回类型不符"(Err 分支缺省恒 ri64,承诺面载体失真)→ Err 分支补 rbool(CTYPE.rbool 本就是 ming_res,零新运行时);MINOR 修复:m1 帧级 scheme 并集跨节点语义进 §14.3.2(用户面)、m2 `ming_fs_errpath` win32 超长相对路径静默截断如实登记(仅 Err 消息文本,授权判定不受影响);NOTE 登记不修:裸语句位 Ok/Err 缺省 ri64 载体(pre-existing 家族新形态,退化程序)、v123.43 措辞锚面澄清、ming_alloc 无 C 侧配额(pre-existing)。回归测试 v123.93–96(B1 首行三引擎对齐/M2 Err 构造/M1 运行时全拒/M1 包含双形态)。**审查确认无问题面**:RF1/RF2 修复正确性(四探针)、scheme 三面互洽(host+scheme 组合)、M3054 C 首行逐字段、测试无假绿、文档计数一致、纪律面(零新增 M 码/零依赖/vm·compiler·artifact 零改动)。

### v1.11.0(2026-11-29):P1 6.2 batch 3 = net/exec 参数化(ADR-022)+ 运行时门

> 版本定稿与证据终态(架构师合并批):package.json/bin VERSION/GUIDE 头部/README 三语/AGENTS 同步已完成;两 agent 并发(静态面 / 运行时门)联调全绿;全量 **2011 项 0 失败**;fuzz 双种子(44044/777)×40 0 分歧;proof_fuzz 200 例 0 误报;docs_check 18/18。
- **运行时强制面(agent B 交付,骨架沿用 fs 先例 ADR-021)**:活跃授权集从"fs 模式集"泛化为**按效果分域(平行三集帧结构选定)**——`fsAuth`/`netAuth`/`execAuth` 三活跃集 + 各自恢复栈(选定理由:fs 路径零改动零风险、域间独立 push/pop 互不影响、零开销锚逐域成立);帧结构 = 平行三集(每帧按其声明域入栈:未声明域透明继承,裸名域 = null 无界替换,参数化域 = string[] 强制);根授权 = main 声明集,子帧 = 被调方声明集,lambda 透明继承——与 fs 逐点同构。tree(callUser/callLocalFn)与 VM(callCompiled)三帧位 + 本地函数授权副表(`fsCollectLocalAuthTable` 泛化为 `collectLocalAuthTable`,值 = `{fs?, net?, exec?}` 分域三值;同名歧义按域 fail-closed——冲突双方出现过的域置空集,fs 域口径逐字保留)。
- **net 门(M3056[net-host-denied])**:`net.http_get`/`net.http_request`/`net.http_request_opts` 三入口(URL 位分别 = 第 0/1/1 参,`NET_URL_ARGS` 表)——authority 切片(`://` 后至首个 `/`/`?`/`#`;含 `@` userinfo → fail-closed;否则端口前 host 段,端口不进授权维度)∈ 活跃 host 集(大小写不敏感)否则 panic exit 101;**URL 解析失败 fail-closed 同码**(reason 注明解析失败);**初始门在连接前**(panic 时 HTTP worker 未创建,绝不发起真实请求);**参数化 net 的重定向逐跳复核**(直连手动跟随 ≤20 跳/代理 ≤6 跳;下一跳连接前拒绝;userinfo fail-closed;跨 origin 剥离凭据头;2026-12-19 N-1 修复);`net.serve` 本地回环不在门内。
- **exec 门(M3057[exec-cmd-denied])**:`proc.exec` argv 首参基名剥离(末 `/`/`\` 之后)∈ 活跃 allowlist(精确相等)否则 panic exit 101;**spawn_all 底层穿透确认**:子任务 worker 内的 exec 走同一 callStd 强制点(worker 根帧 = 被孵化函数自己的声明集,syncWorkerCode 经 interp.callUser 无独立旁路)——M3057 消息经 join Err 回传逐字。**域别名**:exec = proc 域参数化拼写(双向满足),提取器认 `exec`/`proc` 两个节点名;裸 proc 帧 = exec 域无界(既有 `with proc` 程序零破坏)。
- **授权提取器(联调防御面)**:`netAuthOfEffects`/`execAuthOfEffects` 按节点**带参括号判定**(裸节点 = 恰无参数键;未知字段形态不回落裸名,fail-closed 空集全拒——防 AOT/未来形态 fail-open);兼容读取面 = A 终稿形态 `{name, span, params?: {host?/allow?: string[]}}` + `param` 单数/字符串/`{v}` 节点变体;sig 路径(`effectParams` Map 键 = 效果名)与 fs 同构;AOT 同名混列的既有 wire 分歧口径与 fs 一致(如实登记,不另立)。
- **cbackend 扩展(一行级)**:fs 具名拒绝门(`fsNameOf` → 返回 `{mod, name}`)扩展覆盖 **net/proc** 调用——`C1 不支持该程序形态:net.<名>(C 面无 net/proc 发射;fail-closed,ADR-022 batch 3)`(proc 同口径;fs 消息逐字保留,v1.10 golden 零校准);仅声明不调用的程序照常编译。
- **自验(临时形态 harness,`.zcode/b23/`)**:smoke 44 ok/0 FAIL(双引擎矩阵:net 正例真实网 example.com 一次/越权拒消息逐字/解析失败 fail-closed/并集+端口查询剥离/http_request·opts 入口/子帧授权与恢复/lambda 透明继承/sig 路径/防御形态/未知形态 fail-closed;exec 正例 git/越权拒/基名剥离 POSIX+绝对路径/空 allowlist/多命令渲染/spawn_all 裸语义锚/本地函数帧/裸锚/双域独立/域别名裸 dominates)+ CLI 锚 7 ok/0 FAIL(裸程序双引擎逐字节/cc 五形态)。**联调待办**:A 的 parser 落地后 e2e 真实语法复跑(X6b spawn_all 越权穿透、v123.50+ 全量)。
- **文档**:GUIDE §14.3.1(本节)/docs/diagnostics.md M3056-M3057 条目(文案以 A 的 diag.js 终稿为准)/docs/capabilities.md 参数化行 net-exec 消项。

### v1.10.0(2026-11-29):P1 6.2 batch 2 = AOT wire 收口(effectParams 进产物)+ C 后端 fs fail-closed 显式门

> P1 6.2 batch 2 两片(agent A = wire,见下首条;agent B = C 后端,见下次条)。
- **AOT wire 收口(agent A 交付)**:effectParams 以可枚举字段进产物 sig(**仅参数化且无裸 fs 的 fn 写入**——`declHasBareFs` 守卫防"产物更严"假差;无参程序产物字节零变化,v123.38 两次重建 diff 锚);本地函数记录级 `fsAuth` 三态(undefined=未声明/null=裸 fs/string[]=参数化;选定记录级而非 entry.sig 内——三态无歧义);tryWasm sig clone 补挂 effectParams(非枚举字段经对象展开会丢,v0.61 N-61.2 先例);validateArtifact 新字段入可选集(旧产物照常加载,**format/version 不 bump**);fromArtifact 重建后 callCompiled 帧授权生效——**越权程序产物模式 M3054 exit 101,消息体与源码模式逐字一致**(stderr 首行前缀格式两模式不同系 launcher 既有渲染,#29;测试按"消息体逐字+各自前缀"断言,v123.35–39)。**顺带修复产物模式裸 fs 本地函数双模式偏差**(v1.09.0 产物 fail-closed vs 源码无界,v123.37);**预存 checker/interp 混列分歧登记**(`with fs, fs("a/")`——checker 静态按参数化判 vs 运行时裸主导无界,序列化边界已对齐运行时口径,源头统一留 checker 域)。

- **任务前提修正(实测定案,诚实登记)**:`ming cc` **不存在** "fs 调用直连 C stdio" 的发射路径——`src/cbackend.js` 全文 0 处 fs/io/net/proc 发射(无 ming_fs_* 运行时、无 fopen/fgets 包装;std 模块仅 std.math/std.mem 有发射)。**含 fs 调用的程序在 cc 发射期即整体拒绝(exit 1,不产 C 产物)**——此前经 "类型级 fs.*"(裸形式)/"调用目标 Field"(全限定形式)意外具名拒绝,fail-closed 一直成立,授权绕过面不存在;多数实际 fs 程序更早失败于既有 C1 限制(Result[*,str]/Vec[str] 无载体、match 语句位)。
- **资格面定案**:带 fs 效果的函数**永不 C1 eligible**(`wasm.js isEligibleShape` effectOk 仅 {ffi,unsafe,asm});C 产物中唯一效果函数是 main——fs 调用只可能出现在 main 体或死码函数(死码函数不进产物、不可达,实测编译运行正常)。
- **交付(本批)**:`emitCallRef` 新增 **fs 调用 fail-closed 具名拒绝门**(`fsNameOf` 与 `memNameOf` 同构:裸 `fs.*`/`std.fs.*`/use 别名三形式识别 + 局部同名遮蔽守卫)→ `C1 不支持该程序形态:fs.<名>(C 面无 fs 发射;fail-closed,ADR-021 batch 2)`,exit 1——拒绝原因显式化,该门即未来真实 fs 发射 + 运行时授权表的插入点。decl-only 程序(带参声明、无 fs 调用)照常编译,C 产物逐字节不变。
- **golden 零校准(git worktree HEAD 纯净基线,34 语料逐条)**:5 条 C 输出 sha256 全等(含 decl-only fs 声明程序);非 fs 拒绝消息全部逐字相同;仅 3 条 fs 调用 probe 的拒绝消息按设计改善。fuzz seed 44044×25:C 腿 5/25 一致 25 分歧 0(生成器无 fs/效果形态,本批零影响)。
- **帧语义口径定案(未来发射批次)**:对 C 可达形态集,**每函数用其自身声明集 ≡ tree/VM 帧授权**(interp 子帧 = 被调方声明集;C 无 lambda/spawn/eval,透明继承面不存在)——差异集 = ∅,无需调用图推导;"全函数声明并集" 口径否决(会放行跨函数越权)。C 授权表设计基线(模式数组 + 逐字符前缀匹配严格复刻 `fsPatternMatch` + M3054 首行逐字 + exit 101)与断言清单(A1–A8)登记于本批 B 报告 `.zcode/b22-c/spec.md`。
- **诚实边界(不预支)**:真实 fs 发射(含 ming_fs_* 运行时/载体面/资格面扩放行)= batch 2 主体工程,需架构师裁决,本批不做;uniform 具名前置扫描(main 体 AST 预扫描使所有 fs 程序统一具名拒绝)登记候选——原始 AST 无解析信息,遮蔽误报防护需保守跳过规则,复杂度/收益比上报;wasm 宿主内强制 = batch 2(A 侧)。测试(A1–A8 断言)由 A 代写入 tests/run.mjs。

### v1.09.0(2026-11-29):P1 6.2 第一片 = 参数化效果 fs(ADR-021)+ 运行时强制

> 版本定稿与证据终态(架构师合并批):package.json/bin VERSION/GUIDE 头部/README 三语/AGENTS 同步已完成;两 agent 并发(静态面 / 运行时强制),静态面 agent 因运行时进程崩溃中断后盘点发现 §123/联调待办均已落盘,集成盘点收尾。**测试如实口径(v1.09.0 复核修正,原"§123 29 check/运行时代写入"失实)**:§123 = **33 check**(v123.1–21 静态面 21 条已写入 + v123.22 lambda panic 调用栈锚 + v123.23–33 运行时面 11 条);全量 **1980 项 0 失败**。**复核与修复链(如实登记)**:独立复核 REQUEST_CHANGES——B1 运行时面测试缺位(实现 agent 中断,占位未写)→ 测试修复 agent 补齐 v123.23–33;B2 if·match 臂内参数化本地函数 VM 静默放行 → src 修复 agent(interp walkStmts 深遍历 + vm 查表 miss fail-closed),v123.33 回归锚;M2 lambda panic 栈锚缺位 → v123.22;m2 协议 effects 渲染缺口 → docs/agent-protocol.md §3.1 + 本文件 §14.3 登记;m3 demo_data 归置(.gitignore);m4 本条目与 plan §4.30 如实化;M1/m1 由 src 修复 agent 并行处置(见其报告,本登记不预支)。

- **ADR-021 裁决(docs/adr-021-parameterized-effects.md,架构师裁决 go,2026-11-29;P1 6.2 准入经 ADR-017 达成)**:参数化效果 MVP = `fs` 单效果带路径授权参数;`net`/`exec` 参数与 C/WASM 运行时强制 = batch 2 登记。语法 additive(`with io, fs("data/**")` 混列;裸 `fs` = 无界授权 100% 兼容);三形态授权文法(精确文件/目录前缀/显式通配尾,确定性无 glob 引擎);静态包含 M3055(编译期,agent A);运行时强制 M3054(tree/VM 单点,agent B)。
- **运行时强制面(agent B 本批交付)**:强制点 = `src/interp.js` `callStd` 入口(tree/VM 共用——VM 字节码 std 调用走同一 `callStd`;带 fs 效果的函数永不 wasm eligible,该点即全部真实 fs 执行面,双引擎天然一致)。**帧授权集机制**:`fsAuth` 活跃授权集 + `fsAuthSaved` 恢复栈——tree `callUser`/`callLocalFn` 与 VM `callCompiled` 三处帧入栈/出栈与 callStack 同对;**根授权 = main 声明集**(main 经 callUser/callCompiled 进入,自然成立);**子帧授权 = 被调方声明集**(ADR-021 §4 MVP 简化);未声明 fs 的帧与 lambda 透明继承;裸 fs 帧 = 无界(现行为)。**授权读取面(联调定稿,A 的 AST 形态已落地)**:`fsAuthOfEffects` 读 AST 效果节点 `{name, span, param?}`(param 单数字符串;同一 with 列表多个 fs(模式) = 并集、声明序去重、裸 dominates——checker effectParams 同口径);`fsAuthOfSig` 优先读 checker `sig.effectParams`(Map<'fs', 模式[]>),兼容名单形态。**本地函数副表**(`fsCollectLocalAuthTable`):编译器为本地函数存最小 entry(无 effects,AOT 序列化既有选择),VM 构造期一次 AST 遍历收集声明 fs 的本地函数(键 = 模块文件 + 函数名,同名歧义 → 空模式集 fail-closed),VM `fn.local` 帧先查副表——tree/VM 本地函数帧同口径。
- **M3054[fs-path-denied] 具名 panic(exit 101,M4016/M4017 同族)**:全部 17 个 fs 内建进门禁(read_file/read_bytes/read_bytes_range/write_bytes/append_bytes/write_file/append_file/exists/is_dir/list_dir/make_dir/metadata/copy_file/rename/remove_file/remove_dir/remove_dir_recursive;`copy_file`/`rename` 双路径位都检);路径不在活跃授权集 → panic 消息含请求路径/活跃授权模式集/当前函数名;三形态匹配公式逐字符前缀比较(精确相等/目录前缀 "dir/"⊇/`**`≡前缀/`/*` 直接子项),未知形态 fail-closed。**零开销锚**:无参声明程序活跃链恒 null → 门禁短路,既有 fs 程序输出逐字节不变(fs_demo/wc 工具/Err 路径三锚实测逐字节)。
- **文档与示例(agent B)**:GUIDE §14 效果集 bullet 注记 fs 参数化 + 新增 **§14.3 参数化效果:fs 路径授权**(语法/三形态文法/M3055 静态包含/M3054 运行时强制/根授权与子帧/零开销锚/边界与 batch 2 登记全文);docs/capabilities.md 效果矩阵参数化授权行;`examples/fs_effect_demo.ming` + `examples/fs_effect_demo_denied.ming`(带参程序授权内读成功 + 授权外 M3054 具名 panic 两段;示例以 ADR-021 语法为准,待 A 的 parser 落地后端到端可跑——运行时语义已经 B 临时形态 harness 双引擎实测)。
- **诚实边界(batch 2 登记,不预支)**:C 后端带参声明编译/wasm 宿主强制/`net(host=...)`/`exec(allow=[...])`/`..` 与符号链接字面匹配风险(推荐配合 sanitize_path)/AOT 产物 wire 只保效果名——**`ming build` 产物运行降级裸 fs 语义(实测:同一越权程序源码 M3054 exit 101、产物 exit 0;单文件 `ming run` 恒全量编译不受影响,tools AOT 缓存不受影响——自举工具均裸 fs)**,wire 形态(effectParams 进产物)batch 2 收口/REPL 会话 = 裸效果全集 main(无界,现行为)。
- **顺带修复(预存双引擎分歧,lambda panic 调用栈)**:tree `callClosure` lambda 帧 catch 不填 `e.stack` → lambda 内调用 panic 时 tree 的调用栈缺 `<闭包>` 帧(VM 字节码帧有,基准 HEAD 实测复现)——本批对齐:catch 在弹栈前填全链(与 callUser/callLocalFn/callCompiled 同序,`!e.stack.length` 防重),三引擎 panic 调用栈逐字一致。非 fs 专属面(任意 lambda 内 panic 均受益)。
- **联调接口(运行时测试断言口径清单,供 A 代写入 §123)**:见本批 B 报告——M3054 消息原文模板/exit 101/裸帧零开销锚(裸程序输出逐字节)/带参根授权三形态各 1 正例 + 各 1 拒绝例/子帧授权覆盖场景(被调方声明集强制 + 返回后根集恢复 + lambda 继承 + 本地函数帧)/解析层 M2008 拒绝两例/静态 M3055 拒绝与通过各 1 例(B 的 `.zcode/b21-e2e/e2e.mjs` 15 场景 × 双引擎 84 断言全绿,可直接代写入)。**已代写入(复核 B1 收口)**:运行时面 v123.23–33 共 11 check + M2 锚 v123.22,§123 合计 33 check 全绿(复核者逐条独立重演口径对照,e2e 语料族迁移)。

### v1.08.0(2026-11-28):P1 6.1 = Ming Agent 原生协议(四方法)+ ADR-020 + 参考 agent-client

> 版本定稿与证据终态(架构师合并批):package.json/bin VERSION/GUIDE 头部/README 三语/AGENTS §1/§3/§10 已同步;§122 = 12 check;客户端证据全绿(见门槛 bullet)。细节以 ADR-020 与 docs/agent-protocol.md 为准。

- **ADR-020 裁决(docs/adr-020-agent-protocol.md,架构师裁决 go,2026-11-28;P1 6.1 准入经 ADR-017 达成)**:传输 = 既有 LSP stdio JSON-RPC(Content-Length 字节分帧,零新进程模型);方法命名空间 `ming/agent/*`(LSP 自定义方法标准形态);**四方法**——`queryTypeContext`(位置的类型/效果上下文;不在 fn 内/未知 → ok:false + 具名 reason,宁可少报不错报)/`getContractSummary`(契约摘要 + 证明状态,义务 id `vc:<fn>:<n>` 稳定语法,--proof-report 同源)/`submitCandidate`(**安全边界裁决核心**:候选是本地文件路径,协议只触发"读该文件并走既有 check 管线"——不执行候选代码、不做网络、无新效果面,与 `ming check` 同权)/`requestProofObligation`(原始义务工件 + SMT-LIB 2.0 同源,供外部求解器独立复核);**错误面**:一切失败 JSON-RPC error 或 `{ok:false, reason}` 具名,绝不静默;确定性 = 同请求同响应;协议面纯读,零新增 M 码,语言语义零变化。
- **交付物对账(roadmap §6.1 三项)**:①协议规范文档 docs/agent-protocol.md(实现 agent A);②参考 Agent 客户端 = 独立仓库 `C:\code\agent-client\`(实现 agent B):`agent_client.py`(MingAgentClient 类,Python ≥ 3.8 纯标准库,spawn `ming lsp`,Content-Length **字节**分帧——非 ASCII 消息体按字符计数会截断会话,AGENTS §9 已知陷阱同款纪律;initialize/initialized/didOpen/didChange 生命周期握手;错误面 = 具名异常三族 MingRpcError/MingConnectionError/MingTimeoutError,绝不静默;`--selftest` 四方法冒烟)+ `demo.py`(交付物 3:提交含 off-by-one 越界候选 → M3045 结构化反例(len$buf = 1, i = 0,实测)→ 修正 → 再提交 → proven,退出码 0 = 循环完成;候选文件走临时目录不落仓库);③完整循环演示 = demo.py。
- **消费者类属声明**:agent-client 是**协议消费者**(消费结构化 JSON 响应),与 pyuserlib/rustuserlib 等**工件消费者**(消费导出工件)类属不同——是 roadmap §6.1 自己的交付物定义,**不计入 ADR-017 外部消费者账本**(该账本 C3 要求消费导出工件且运行期不 invoke ming 运行时,本仓库运行时 spawn `ming lsp` 是协议交互本身);三条件对照(C1 独立仓库 ✓/C2 代码零 Ming 依赖 ✓、运行时 spawn 属协议交互/C3 结构化字段断言 ✓)见 agent-client README。
- **文档注册面(本条目 = agent B)**:§19 `ming lsp` 行补 Agent 协议面一句(四方法名 + 规范文档链接 + 参考客户端路径);docs/plan.md 新增 §4.29 执行登记。
- **待回填清单(联调 2026-11-28 已完成:B 侧证据全绿)**:src/lsp.js 四方法与 docs/agent-protocol.md 已由实现 agent A 落盘;agent B 参考 agent-client 联调完成——selftest exit 0(四方法 LIVE + 字节分帧中文往返 OK + 错误面具名探针 OK)、demo exit 0(提交 → M3045 结构化反例 `vc:get_last:1`/反例值 `len$buf = 1, i = 0` → 修正 → proven + getContractSummary 核对)、中性目录重演 exit 0(证据记录见 agent-client README)。**已回填**:§122 = 12 check(v122.1–12);全量 1939;版本/README/AGENTS 已定稿。

### v1.07.0(2026-11-28):桥 2 = Rust 契约桥(--from rust)+ ADR-019

> 版本定稿(package.json/bin VERSION/GUIDE 头部三处同步 + README 三语 + AGENTS §1/§3/§10)由架构师合并批统一执行——本版已定稿;两 agent 并发(实现 / 测试+文档)+ 架构师构建 rustuserlib 消费者。

- **ADR-019 映射裁决(docs/adr-019-rust-bridge.md,架构师裁决 go,2026-11-28)**:MVP 抽取 = 顶层 `fn`/`pub fn` 的 `///` doc 注释数学不等式行 + 类型映射表;**窄型同名**(i8/i16/i32/i64/u8/u16/u32/u64 → 同名窄型,Ming 窄型注解体系原生支持);**isize/usize → i64/u64**(指针宽度型无对位,取有符号/无符号 64 位近似,桩头 `// note` 具名);**f32 升 f64**(note 具名;f32 保留登记候选);**Result 返回 → 函数级具名跳过;元组/原生指针/impl Trait/非 String 键 HashMap 等表外参数 → 参数跳过、函数保留**(`// note` 具名,桩只含已映射参数,同 Python 口径——extern 须按桩内参数集声明);消费侧(M3052/M3053)零改动;版本 minor(CLI `--from` 新取值)。
- **抽取面**:`ming bridge extract --from rust <file.rs|目录> --out <目录> [--json]`——顶层 `fn`/`pub fn`(含 `pub(crate)` 等可见性限定前缀剥除,可见性不进桩);泛型 `fn name<T>` **剥名照抽**(尖括号参数丢弃);**`where` 子句忽略**(不进桩不报错,ADR-019 §2);`async fn`/`unsafe fn` 具名跳过(效果面无对位);impl 块内方法不扫描;契约载体 = **`///` 散行不等式**(唯一载体,`//!` 内层不扫,`#[doc]` 属性形态登记候选);数学不等式文法与 TS/Python 共用一套(`len(名)` 调用形态 → `len$`、`**` 幂整数底整数指数求值折叠、四则邻接整条丢弃,词边界纪律同款);跨行签名括号配对状态机(上限 100 行,超限具名跳过);**恢复扫描**——未闭合签名具名 skip 后,其后合法顶层 `fn` 照常抽取(v1.06.0 口径沿用);类型清洗:生命周期 token(`'a`)一律剥离、`&`/`&mut` 剥引取内层(mut 可变性不进桩)、`String`/`&str`→str、`&[T]`/`Vec<T>`→Vec[T]、`HashMap`/`BTreeMap<String,V>`→Map[str,V]、`Option<T>`→Option[T]。
- **确定性**:同一 .rs 输入 → 逐字节同一 .mingi(函数按源码序、`///` 行序即约定序、无时间戳);generated-by 行携带 `--from rust(...;ADR-019)` 来源注记;坏行跳过不影响其余产出;坏文件行扫描不抛错:垃圾文本 → 空桩头、未闭合签名 → 函数级具名 skipped(均不算失败,其余文件照常;stderr 警告仅防御性兜底)。
- **消费侧零改动**:`.mingi` 格式 v2 不变;M3052[bridge-signature-mismatch]/M3053[bridge-contract-violated] 按既有路径,零新诊断码;数学不等式文法三源同规(算术邻接整条丢弃,唯一算术例外 = `**` 幂折叠——抽取面与 S-5 可判面同基)。
- **诚实边界**:`///` 注解可撒谎——桩只承诺"转录 doc 注释",不验证 Rust 侧行为(与 TS/Python 同边界:核对的是 Ming 调用侧守约);**mut 可变性不进桩**(v1 格式无此面,借用语义不跨边界转录);`///` doc 注释**无效果/污点标签面**(`@effects`/`@taint` 无对应物,效果/污点抽取登记候选);明确不做:impl 方法抽取、`#[doc]` 属性形态、async/unsafe 抽取、宏生成函数、trait 默认方法、f32 保留、Result→T 映射、元组映射、泛型约束进桩、非 String 键 HashMap(ADR-019 §4)。
- **规范与测试**:docs/bridge-protocol.md 新增 §12"Rust 源(--from rust)"(输入面与函数形态/`///` 载体/三源文法差异表/ADR-019 §1 全表映射/与 TS·Python 差异清单与坏文件口径/诚实边界),头部版本注记与 §1/§2/§9/§10 同步;`tests/run.mjs` 新分节 **§121(Rust 契约桥,v121.1–v121.18,共 18 check)**:`///` 散行 golden 逐字节/确定性双跑 + 函数源码序/可见性前缀剥 + 泛型剥名/窄型同名全家/isize·usize·f32 近似映射 + note 逐字/类型清洗/容器映射/`len()` 形态/具名 skip 全家(async/unsafe/Result 函数级跳过;元组/非 String 键参数级跳过、函数保留)+ `#[doc]` 不做/where 忽略/恢复扫描(截断 + 100 行超限)/垃圾文件空桩头/`//!` 内层不扫/`--json` from:"rust"/消费链 e2e(签名一致 checked/M3052 失配/M3053 调用点违反)/CLI 拒绝面;PAR_GROUPS §121 入组 3(与 §114/§120 契约桥同组,无端口);TS/py 侧零回归 = §114/§120 既有套件天然覆盖。
- **外部消费者 rustuserlib(ADR-017 §4 路径 2 字面形态,架构师构建)**:`C:\code
ustuserlib\` 独立 git 仓库(9bc7b27→复核收口)——真实 Rust crate(4 抽取 fn + Result 诚实 skip 示例)+ `tests/stub_consistency.rs`(Rust 实现的 .mingi 最小解析器 × 手写签名基准 of-record × 诚实锚:try_lookup 必须具名 skip 不进桩);**正例 crate 本地 + 中性目录双重 cargo test `4/4 fns verified` exit 0(仅 Rust 工具链,无 Ming——C2 实锤),篡改负例 signature-of-record not found FAILED**;诚实口径:手写 of-record = crate 自有 CI 消费的标准形态(Rust 无运行时反射),实现独立非组织独立,第三方采用仍 0。
- **门槛**:§121 18 check;全量 **1927 项 0 失败**;fuzz seed 44044×25 0 分歧(reviewer 复核);docs_check 18/18。

### v1.06.0(2026-11-28):桥 1 = Python 契约桥(--from py)+ ADR-018

> 版本定稿:package.json/bin VERSION/GUIDE 头部三处同步 + README 三语 + AGENTS(§1/§3/§10)由架构师合并批执行(本版已定稿)。两 agent 并发(实现 / 测试+文档)+ 架构师构建外部消费者 pyuserlib。

- **ADR-018 文法裁决(docs/adr-018-python-bridge.md,架构师裁决 go,2026-11-28)**:MVP 抽取文法 = PEP 484 类型注解 + docstring 数学不等式行(Google `Args:`/`Returns:` 分节优先,散行不等式兜底);类型映射 = TS 七类型映射表的 Python 对应版;消费侧(M3052/M3053)零改动;版本 minor(CLI 新旗标)。数学不等式文法与 TS 版共用一套(bridge-protocol §5.1 词边界纪律同款:未知名/成员访问/下标/非十进制形态 → 整条丢弃,不截断不发明),Python 侧两处适配:`len(名)` 调用形态 → `len$x`(TS 为 `x.length` 成员形态)、`**` 幂限小整数指数字面量求值(如 `10**6` → `1000000`);解析失败 → 该行跳过不报错。
- **抽取面**:`ming bridge extract --from py <file.py|目录> --out <目录> [--json]`——只取顶层 `def`(类内方法不扫描,登记候选);双载体优先级:① Google 分节(`Args:` 段每行 `名: 描述` 后随的数学不等式行;`Returns:` 段引用 `result` → ensures,同 TS 归属规则)② 散行兜底(纯数学不等式行自动归入涉及的参数名——单参归参、多参归函数 requires、仅含返回值名/无参数名丢弃 v1);**PEP 484 八型映射**(int→i64、float→f64、str→str、bool→bool、list[T]/List[T]→Vec[T]、dict[str,T]/Dict[str,T]→Map[str,T]、T\|None/Optional[T]→Option[T]);**无注解/表外参数 → 参数跳过、函数保留**(与 TS"表外→函数跳过"的关键差异——extern 须按桩内参数集声明,M3052 核对按桩/extern 声明逐位,ADR-018 §1 登记口径);返回类型必须显式标注且可映射(只进类型映射,不生成 ensures)。
- **确定性**:同一 .py 输入 → 逐字节同一 .mingi(函数按源码序、docstring 行序即约定序、无时间戳);坏行跳过不影响其余产出;坏文件行扫描不抛错:垃圾文本 → 空桩头、截断 def → 函数级具名 skipped(均不算失败,其余文件照常;stderr 警告仅防御性兜底=提取器意外抛错)。
- **消费侧零改动**:`.mingi` 格式 v2 不变;M3052[bridge-signature-mismatch]/M3053[bridge-contract-violated] 按既有路径,零新诊断码;数学不等式文法与 TS 逐字同规(算术邻接整条丢弃,唯一例外 = `**` 幂折叠为字面量后再走文法——抽取面与 S-5 可判面同基,不产生必然 unchecked 的子句形态)。
- **诚实边界**:Python 动态性意味着**注解可撒谎**——桩只承诺"转录注解",不验证 Python 侧行为(与 TS 同边界:核对的是 Ming 调用侧守约);Python docstring **无效果/污点标签面**(`@effects`/`@taint` 无对应物,效果/污点抽取登记候选);明确不做:类方法抽取、Sphinx `:param:` 风格、自然语言约定、`Literal` 细化、装饰器约定、ensures 从返回值注解自动推导(ADR-018 §4)。
- **规范与测试**:docs/bridge-protocol.md 新增 §11"Python 源(--from py)"(抽取文法/类型映射表/与 TS 版差异清单/诚实边界);`tests/run.mjs` 新分节 **§120(Python 契约桥,v120.1–v120.14,共 15 check)**:Google 分节 golden 逐字节/确定性双跑 + 函数源码序/八型映射/无注解参数跳过/散行兜底/坏行健壮/坏文件具名警告/--json from:"py"/表外诚实跳过/消费链 e2e(签名一致 checked/M3052 失配/M3053 调用点违反)/CLI 拒绝面;PAR_GROUPS §120 入组 3(与 §114 契约桥同组,无端口);TS 侧零回归 = §114 既有 golden 套件天然覆盖。
- **外部消费者 pyuserlib(ADR-017 §4 路径 2,架构师构建)**:`C:\code\pyuserlib\` 独立 git 仓库(48ef354→ec79f55)——真实 Python 库 4 函数(八型映射全家 + docstring 不等式)+ `check_stubs.py` 纯标准库核对器(ast 内省 × 独立重实现类型映射 × 桩交叉核对);**正例中性目录(无 Ming)4/4 exit 0,篡改负例 MISMATCH exit 1**;开发期交叉核对抓到消费者侧 3 bug(括号感知切分/None 分支/Map 键类型)——独立复核价值活例证。三条件 C1/C2/C3 逐条满足(ADR-017)。
- **门槛**:§120 15 check;全量 **1909 项 0 失败**;fuzz 抽查 0 分歧(reviewer 复核);docs_check 17/17(AGENTS 头部锚定首次跨版本咬合:v1.05.1→v1.06.0)。

### v1.05.1(2026-11-28):首个外部消费者落地(ming-proof-consumer 独立仓库)+ ADR-017 外部消费者认定标准 + docs_check AGENTS 头部锚定

- **ADR-017 外部消费者认定标准(docs/adr-017-external-consumer.md,架构师裁决 go,维护者指令 2026-11-28)**:三条件钉死,缺一即不算——(C1) 消费方代码独立于 Ming 仓库(独立 git 仓库,不在 aicode 树内,无路径依赖/不 import Ming 源码);(C2) 不依赖 Ming 工具链即可运行(仅消费方仓库 + Python + Z3 的环境完整跑通,产物输入为纯数据文件);(C3) 消费的是**导出工件**(证明工件/契约工件),不是调用 Ming 运行时(运行期不 invoke `node bin/ming.js`)。按此口径在库既有面(tests/z3_check.mjs、examples/consumers/verify_cert.py)均为消费套件/参考实现,不算外部消费者——§4.26"消费者 = 0"判定与本口径一致。
- **首个外部消费者 = ming-proof-consumer(独立证明复核器,独立 git 仓库)**:输入 = `--proof-report` JSON(义务表 + 判定声明)+ `--proof-format smt-lib` 脚本(块内嵌判定声明注释);协议 = proof-protocol §6.2 独立重演——逐方向块用 Z3 重解:`proven ⇒ unsat` 硬判定/`violated ⇒ sat`(假设集自身 unsat = 规则 4 豁免,消费者自行剥 goal 断言二解)/`unknown` 三值化**不通过**(对齐"求解器超时与 discharged 打同一行即协议失败"立场)/`unproven` 块无声明可核 → 跳过但计数(诚实覆盖面);report ↔ script 交叉核对。实现 = Python 纯标准库 + Z3(z3 二进制优先,pip z3-solver 兜底);退出码 0 全验证/1 任何错配/2 用法错。
- **证据运行与 P1 准入**:三形态语料工件(proven/violated/loop 循环义务)拷贝至消费者仓库 examples/(纯数据),在**不含 Ming 仓库的目录**运行 → 全验证 exit 0;**roadmap §6 P1 准入达成**(P0 稳定 + 外部消费者存在,判定记录见 plan §4.27)。**诚实边界(不预支叙事)**:自建消费者 = 桥head/第一个过桥的人,**不是第三方采用**——第三方采用仍为 0,任何文档/帖子不得表述为"已有第三方采用";复核独立性为**实现独立**(不同语言/求解器驱动/代码库),非组织独立(ADR-017 §3 如实登记)。
- **docs_check AGENTS 头部锚定(tests/docs_check.mjs 新增第 6 项窄检查,ADR-017 §5 配套)**:AGENTS.md §1 头部版本行「（当前 vX.Y.Z，1.0 已正式发布）」↔ package.json version;§3 套件行「回归套件（N 项，含各版本分节 §1..§M；…）」的 N 与 §M ↔ README.md 回归测试行「**N 项全绿**(§1–§M;…)」——两文件措辞不同,数字必须一致,漂移具名失败(含"版本发布时 AGENTS §1/§3 需同步"处方与行号)。plan §4.26 观察四(AGENTS 头部漂移靠人工提醒)的机制化;窄范围纪律:只校验这三处数字,不扩展整个头部(维护者明示"范围窄、误报低");文档↔文档互一致,仍不校验与实际套件数一致(CI 全量回归另行保证)。
- **语言面零变化、零新增 M 码**:本批为外部消费者认定与文档护栏,不改编译器语义与诊断码面。
- **门槛**:docs_check **17 项断言全绿**(14 + 新检查项 [6] 的 3 子断言);消费者仓库 selftest 10/10(复核收口后含结构不变式组 3 项);语言面零变化,run.mjs 套件总数不变(1894——docs_check 不入套件,CI 独立跑);架构师复核证据运行实录见 plan §4.27。

### v1.05.0(2026-11-27):moltbook 集成工具 #18 + ADR-016 两项语言出口

> 按维护者指令(2026-11-27)两 agent 并发实现(语言面+工具 / 测试+文档),独立审查 REQUEST_CHANGES(1 MAJOR 文档级 + 4 MINOR + 8 NOTE)后双修复 agent 收口;架构师真实 API 烟测(me/notifications/read 只读 + 自帖评论真实写入,经 `NODE_USE_ENV_PROXY=1`)全通。

- **moltbook 集成工具(tools/moltbook.ming,自举工具 #18;效果 io, fs, net, env——env 为 HOME/USERPROFILE 凭证路径探测,ADR-016 §5.2 实现期登记)**:维护者点名(2026-11-27"做一个 moltbook 的集成工具,方便 agents 注册,登录,查看,答复,查询")——`register`(注册,凭证文件落盘 + 打印 claim_url,**api_key 永不打印**)/`login`(已有 key 验证,归一化凭证落盘)/`me`/`post`(`post <submolt> <title> [contentfile]`,内容 = contentfile 文件,缺省空内容)/`comment`/`read`(标题 + 评论树;渲染深度封顶 50,超深截断占位)/`feed`/`notifications`(+`--read-all`)八子命令;`--base-url`/`--creds` 全局旗标;错误走 stderr(具名透传状态码与消息体)、失败 exit 1;工具纪律全套(`ming fmt --check` 规范、`ming tools` 统一入口派发、`tools --list` 登记)。
- **语言出口 ①(http body 槽位出向透传,ADR-016 §2.1)**:`http_request`/`http_request_opts` 的 **body 参数位标 `'outstr'`**——污值合法流入(v0.77 清单 6 扩面:本地存储 → **网络出向数据面**;语义依据 = "发送是存储的远端形态")。**url/method/headers 保持 sink 不变**(url = 目的地控制面——SSRF/头注入,headers = CR/LF 头注入面;污值 → M3049,§119 负例双向锁定:污 url/污 method/Map 值槽/响应头载体回流四形态);运行时**零变化**(纯类型层槽位标记,tree/VM/wasm/cc 执行路径不动)。
- **语言出口 ②(`json.stringify_untrusted` 污进污出,ADR-016 §2.2)**:v0.68 登记候选落地——`Untrusted[Json] → Untrusted[str]`(编码保污);**净 Json 同时接受 → 净 str**(既有 `stringify` 零迁移,两函数并存);模块调用与投影(`uj.stringify_untrusted()`)双形式(v0.58 口径);产出恒污 → 消费面 **out-only**(`print` 出向透传/`write_file` 内容/http body),回流计算面(插值/`debug`)→ M3050、净标注直收/复合赋值 → M3049,洗白旁路不存在(实测定案:`+` 拼接保污合法——v0.77 微调"+ 拼接传播"延续,非禁面)。纯函数,wasm/C 资格按既有 Json 函数同判;零新增 M 码。
- **凭证链(不新增净化器,ADR-016 §2.3)**:api_key 全链 = 凭证文件读取(Untrusted)→ `json.parse`(污进污出)→ `as_str` 投影 → `std.unstr.sanitize_cli_path` 净化(其拒绝面 NUL/C0/DEL/C1/双向控制符**恰是 CR/LF 头注入防御面**;moltbook key 字符集 [A-Za-z0-9_-] 必过——语义巧合的正当使用,非扩权)→ 净 str 进 headers sink;"净化器族不扩"两轮裁决维持。
- **测试**:§119 共 **31 check**——1a checker 正/负例(v119.1–119.9, v119.27,不依赖网络):body 出向透传正例(http_request/http_request_opts 双签名)/url·method·headers 三 sink 负例/`stringify_untrusted` 污进污出正例(模块 + 投影双形式)/净进净出零迁移/回流拦截(插值·debug → M3050;实测定案:`+` 拼接保污合法非禁面)/净 struct 实参 → M3033 恰 1(checkJsonCompatible);1b 工具行为测试(v119.10–119.26, v119.28–119.31):mock moltbook server(独立进程,listen(0) 动态端口,**分节入 PAR_GROUPS 组 0**)逐子命令 happy + 401/404/400/409/500 具名错误 + **凭证卫生全量断言**(全部 stdout+stderr 无 api_key 子串)+ 双引擎逐字(me 严格全等/post id 掩码后全等)+ mock 保真分支(评论嵌套 `depth/replies/has_more` 真实形状渲染/无 post 通知形态不崩/60 层深树截断占位/控制字符 key 净化失败不泄漏)+ fmt --check 与 `tools --list` 注册面;v78.6 合法面计数 37→38 文件。全量 **1894 项 0 失败**;fuzz seed 44044×40 分歧 0;fmt tools 18/18;docs_check 14/14。
- **文档**:GUIDE §19 工具表 + `ming tools` 路由枚举、§18 出向透传位第四类(网络出向数据面)+ std.net 污点口径、§16 std.json `stringify_untrusted` 行 + 投影段"登记候选不预支"两处翻转;README.md/README.en.md/README.plain.md 自举工具计数 17→18;AGENTS.md tools/ 清单 17→18;docs/adr-016-moltbook-integration.md 落盘;diagnostics 零变化(复用 M3049/M3050/M3002/M3008 既有码)。

### v1.04.2(2026-11-27):自举工具 14→17(certverify/treehash/semver)+ 既有工具五项审计修复

- **注册面**:三工具实现 + `bin/ming.js` TOOL_CMDS/`tools --list`、本表 §19/§24、README 三语、AGENTS §3、tests/docs_check、tests/run.mjs §118 + PAR_GROUPS 组 3;版本号三处同步(package.json/bin VERSION/本文件头部)与 README 路线图/plan 登记由架构师合并批统一执行(本版已定稿)。
- **certverify**(tools/certverify.ming;效果 io, fs):线性不可满足证书**自洽校验器**(§10 冻结判据的 Ming 第二实现,MVP = 仅自洽模式)——逐方向校验 Σλc=0(逐变量)+ ΣλK<0 + refs 序号/形态 + uses_goal/vacuous 形态 + 无证书原因登记集(REASON_TEXT 八条)+ 结构文法逐行严格;**对照 SMT 重算不做**(需 S-表达式解析器,登记为后续版本候选),输出恒标注"仅自洽,未与脚本对照"。七语料 fixtures 全过;负例(改一行 K/删一引用/未登记原因)具名失败,失败原因与 examples/consumers/verify_cert.py 同判。
- **treehash**(tools/treehash.ming;效果 io, fs, crypto):目录确定性指纹——递归收集/相对路径排序/逐行 `"<相对路径> <字节长度>\n"`/`TREEHASH = sha256(拼接串)`,空目录 = sha256("");读取失败不输出 TREEHASH 且 exit 1;符号链接无判别面如实登记(目录链接跟随;链接环实际先触 OS ELOOP(~62 层)具名失败,深度上限 200 只是兜底拦 ≥201 层合法深树)。**工具即语言验证的发现(诚实边界)**:文件内容是污源而 std.crypto 消费面是净槽(ADR-007"无字节洗白旁路")、污标量无净化器(ADR-012 §4.6)——**每文件级内容 sha256 在当前语言面做不了**;指纹 = (路径, 字节长度),能发现增/删/改名/截断,**同长不同内容不可区分**(§118.11 反向锁定该弱承诺);内容级出口(如带 crypto 效果的 sha256_bytes)登记为语言候选,须架构师/ADR 裁决。
- **semver**(tools/semver.ming;效果 io):比较(-1/0/1)/bump(major|minor|patch)/check;strict 数值段 = 无前导零/i64 有界/**不支持 prerelease**(如实登记);bump 段上界守卫——具名失败 exit 1,不靠溢出 panic。
- **合并审查与复核全收口(REQUEST_CHANGES:1 MAJOR + 4 MINOR + 6 NOTE → 修复批复核 APPROVE-with-minor)**:MAJOR——certverify 游离 dir 节具名拒绝("不在任何义务节内",v118.19);MINOR 四项——①GUIDE §19 工具表与本批五项行为修复同步(batch_rename 同名目标拒绝覆盖(具名 exit 1)+ 扩展名 `txt`/`.txt` 同义、file_organizer 同名目标覆盖守卫、wc 空文件计 0 行(`0 0 0`)、mingkit read start<1 具名拒绝(与 delete-lines 同口径)、json_query 键不存在/下标越界提示附该层实际键/实际长度 N)②§118.4 注释校准(实测定案:Python 在计数不匹配时跳过序号检查,仅 Ming 追加发"引用序号不连续"真阳性)③certverify 大数解析期具名上界 2^31 + **can_add 余量守卫**(修复 agent 超出处方的加强——先核余量后加,数学恒等验证 + 三条溢出路径实测,Σλc/ΣλK 双路径覆盖;i64 溢出面闭合,v118.20/21)④semver 非 ASCII 数字段检测(`byte_len != char_len`,补面 Nd 亦拒,v118.23);复核另收口——certverify 文法收紧两处(义务头"索引 "前缀/空文件名,具名家族措辞,§118.22)、batch_rename ext `.` 归一化空具名拒绝(v118.24)、mingkit read 三参形态具名拒绝(区间须两参数;§27 补 read start<1 与三参两测试锚)、§24 重复行删除、plan §4.24/§5.1 NOTE-4 状态收口;NOTE-4 已修,NOTE-5/6(treehash 深拷贝+O(n²) 拼接/batch_rename TOCTOU)登记 plan §5.1 不修。
- **测试**:§118 共 **24 check**(既有 18:certverify 7 语料正例/判定行锚/三负例/用法 IO/双引擎逐字;treehash tests/proof_fixtures 独立重算根哈希/确定性/双引擎/空目录+内容敏感+同长改写边界/错误纪律;semver 比较矩阵 8 组/非法输入 8 形态/bump 六位/check+双引擎;注册面 --list+派发逐字/fmt 三工具全绿。修复批复核新增 v118.19–24 六条负例与守卫);全量 **1863 项(1837 基线 + §118 的 24 + §27 的 2)**;fuzz seed 44044×25 0 分歧;顺带 v78.6 文件计数 34→37(含三新工具,37 文件 check 全 exit 0)。**引擎面顺带登记**:`sort` 对空 Vec 会 M4001("元素不支持排序")——treehash 以 `len > 1` 守卫规避(空/单元素无需排序);工具侧绕过,语言面行为不变。

### v1.04.1(2026-11-27):CI 平台修复——v114.47 语料平台确定化

- **根因**:v1.04.0 新增的 v114.47(walker 500 守卫回归)语料用 **110 层嵌套块**,macOS node20 的**解析器栈**在 walker 守卫触发前先裸崩(Windows/Ubuntu 全绿)——AGENTS §9 既有口径"跨机不承诺守卫先于裸崩(阈值按 Node v24/win32 实测)"的平台差异实锤;**S-5 三重防御本身无问题**(v114.46 深链在 macOS 通过)。
- **修复**:`v114.47` 语料改**纯长链形态**(520 项链——解析器为循环,任何平台解析深度恒定):checker `checkDepth`(>450)先 bail(M4005+depthBailed)→ 防御 (a) 生效跳过 → `bump(-9)` 违反调用不得审查(零 M3053/零计数);即便 (a) 失效 walker 500 守卫 (b) 也拦——**双防御下零 M3053 是平台无关断言**。新增 **v114.48 平台容忍版**:110 嵌套块 + 330 链 + `bump(1)`(满足性调用)——**任何路径都无 M3053**(守卫触发=跳过零计数;未触发=正常审查 checked=1);win32 严格锁守卫触发/全零(开发平台先例),他平台容忍解析器先崩的既有 §9 口径。
- **测试**:1837 项全绿(1836+1);docs_check 14/14。

### v1.04.0(2026-11-27):契约满足性检查(S-5/ADR-015)+ 消费套件

- **S-5 契约满足性检查(ADR-015,MVP = b-lite;新码 M3053[bridge-contract-violated] 三处登记)**:`ming check --stub` 在签名核对(M3052)之外新增**调用点**判定面——对指向有同名桩 `extern fn` 的 Call 节点(含 `use` 引入模块;调用点归属按 checker 名字解析优先级复刻,同名遮蔽取保守口径不误报),实参**全为字面量**时机械求值桩 `requires`(可判子集 = 文档化文法:十进制字面量 / 桩参数 / `len$x`;链式 `0 <= n <= 10` 按相邻对;两侧整数用 BigInt 精确比较,整数与 f64 混合时整数侧须在 ±(2^53−1) 内可精确转 Number;`str`/`bool`/`Vec` 值不参与不等式),违反 → **M3053**(error;同一调用点至多 1 条,message 含子句原文/代入值/桩 `file:line`,span = 调用表达式);不可判 → 零诊断,只进 `--json` additive `stub_contract.contracts = {checked, violated, unchecked}`(三者互斥,和为审查覆盖的"带 requires 桩"调用点总数)。**语义零变化**:纯 check 面,不把桩 requires 注入任何推导;不带 `--stub` 输出逐字节不变;M3052 行为不变;tree/VM/wasm/cc 运行时零接触。**明确不做**:ensures 满足性(静态/运行时)、假设注入(选项 c 否决于本批,重开须独立 ADR)、非字面量实参证明(b-full)。可判子集/求值语义/unchecked 口径见 `docs/bridge-protocol.md` §7,诚实限制见同文件 §9 第 17–21 条;测试 §114 v114.30–v114.47(含深链/嵌套块裸崩回归)。

### v1.03.2(2026-11-27):R-19 覆盖扩面（SMT fixture 九语料）

- **`tests/proof_fixtures/` 六→九语料**（R-19 审查遗留边界收口）：新增 `reserved`（参数 `div` → 脚本符号 `div_v` 重写面端到端锁定）、`nonlinear`（`buf[n*n]` 不可线性化 → 零 check-sat 诚实形态）、`multifile`（两文件分节按**命令行顺序**——语料设计为命令行序=字典逆序，**按名排序实现即红**，冻结属性首次具判别性守卫）；fixture 全部经 `--update-fixtures` 生成（幂等/逐字节）；既有六语料零字节漂移
- **矩阵断言强化**（阶段 A 不依赖 z3）：`expectCheckSats`/`expectSections`/`expectMentions`/`expectAbsent` + **零命令允许列表**（零义务/未编码脚本只允许 `(set-logic)`/`(set-info)`/`(exit)`，替代原 4 前缀黑名单——`(echo)`/`(set-option)` 等注入即红且拒绝写盘）；跨语料文件名重复自检
- **诚实边界**：新三语料尚未被外部求解器消费（本机无 z3;结构断言+黄金比对先行,待 CI `z3-verify` 覆盖——协议 §8 具名,不冒充已验证）；`--proof-manifest`/证书面零改动
- **测试**：§116 本地门槛 9/9；1818 项全绿（总数不变,断言替换/加强）；docs_check 14/14；fuzz 44044×25 0 分歧

### v1.03.1(2026-11-27):manifest v2 证书指纹绑定

- **manifest v2:证书指纹绑定(ADR-013 §6 v2 候选 + ADR-014 §9 U8 合流;闭合审查登记的 TOCTOU 诚实限制"cert 与 smt-lib 两次独立导出无哈希互绑"的单次导出部分)**:`--proof-manifest` 放开到 **cert 模式**(`--proof-format cert --proof-manifest <path>` 合法;此前的具名拒绝取消,缺 `--proof-format` 的消息同步改为"需要与 --proof-format smt-lib 或 cert 同用")。**v2 = v1 的 8 键原序原义 + 末尾第 9 键 `artifacts`**(`manifest_format` 升为 2;字段只增不改):`artifacts` = 本次导出实际产出的工件文本 sha256(键序 `smt_lib_sha256` → `cert_sha256`,**各自存在才输出**;哈希对象 = 该工件完整文本的 UTF-8 字节,与文本模式 stdout 的工件部分 / `--json` 的 `proof_smt`·`proof_cert` 同一构造,smt-lib 模式只出 `smt_lib_sha256`、cert 模式只出 `cert_sha256`)。**smt-lib 模式 `obligations[]` 条目形状与 v1 逐字节相同**;cert 模式追加 `cert: {low, high}`,每方向 `{has_cert, uses_goal, vacuous, reason}`(与证书文本逐项同源;无证书时 `uses_goal` 为 `null`、`vacuous` 在 proven 方向仍如实有值,非 proven 方向(refuted/unknown)为 `null`;`reason` 为机器可读无证书标记 `refuted`/`unknown`/`const-false`/...)。
- **TOCTOU 闭环口径(如实)**:`artifacts` 绑定"manifest ↔ 该次导出的确切工件字节"——消费者可校验 `manifest.artifacts.cert_sha256 == "sha256:" + sha256(证书文件)`(smt 侧同理)。**跨导出仍不绑定**:smt-lib 与 cert 是两次独立导出,各自 manifest 各自绑定各自工件,两份工件之间无互指纹——需要交叉复核时必须同一份输入、同一工具版本重新生成两件工件(不假装跨导出绑定)。
- **实现**:`src/manifest.js`(`PROVENANCE_FORMAT` 1→2、`buildProvenanceArtifacts`(工件文本 → `sha256:`)、`buildProofManifest` 新增 `artifacts`/`certs` 入参并在 cert 模式追加义务 `cert` 视图、`artifacts` 恒为第 9 键/固定末位);`bin/ming.js`(cert 模式放开 + `certViews` 单次构造供证书渲染与 manifest 共用、`artifacts` 传入本次 `smtScript`/`certText`、`-` 拒绝消息改"证明工件")。**smt-lib 输出、证书输出、SMT 输出、诊断与退出码全部零变化**(旁车不改工件)。
- **测试**:§113 追加 v113.30–v113.36(**7 check**:smt 侧工件指纹独立复算(text/JSON 同工件 + 两次落盘 manifest **原始字节**相同)/cert 模式被接受 + v2 9 键结构 + `cert_sha256` 独立复算 + 证书 stdout 零变化/cert obligations 与证书文本逐项一致(proven/unknown/refuted/const-false)/**vacuous:true 锁定**(空区间:has_cert:true/uses_goal:false/vacuous:true)/**多文件下标对齐**(两文件同名 `vc:get:1`,cert 视图与 obligations 逐条对齐不互换)/组合矩阵(`--proof-report` 并存时哈希对象是证书尾段 + cert 模式 `-` 仍拒绝)/v1→v2 兼容与协议**头部**锚点(去 `artifacts` 后恰 v1 八键原序 + 头部 "v1.03.1 manifest v2"/"schema v2(v1→v2,§4.5)" + 严格校验 `manifest_format === 1` 的预期口径));§117 v117.14 **翻转**(cert + manifest 从此合法,含 `cert_sha256` 独立复算)+ 追加 v117.24/v117.25(**2 check**:JSON additive 原始字节同构造 + 双跑逐字节 + refuted 方向 `reason` 具名);§113.20/§113.21/v113.26/v113.29 随 v2 同步(消息含 cert、9 键/format=2/artifacts、项目模式跨根仅 v1 面相同、v2 候选措辞改为"后续版本候选")。**审查修复(2026-11-27,APPROVE-with-minor)**:M1 协议头部登记 v1.03.1/schema v2 并纳入测试锚点;M2 `certDirView` 的 `has_cert` 改 `Array.isArray(refs)`(refs 缺失/非数组 → `reason:'missing'`,不把 `{}` 误报成有证书);M3 证书数量平齐守卫对 `certs: []` 同样生效;M4 确定性断言改落盘原始字节比较;M5 补 vacuous:true 与多文件对齐锁定;M7 兼容句补"严格校验 `manifest_format === 1` 的消费者会拒绝 v2(预期;兼容实现应接受 1..2)"与 cert 模式条目多出 `cert` 键。全量套件计数由架构师在版本落盘时统一登记。
- **文档**:`docs/proof-protocol.md` §4.5(v2 字段表/`artifacts` 语义/TOCTOU 闭环口径/cert 模式 obligations 子字段表/项目模式例外的 v2 传导/v1→v2 兼容句)+ §5 稳定性行(v2 冻结自 v1.03.1)+ §8/§9 验证与锚点行 + §10.1 用法示例 + §10.7 第 6 条(单次导出已绑定,跨导出仍不绑定);GUIDE §19 check 行(本条)。**v1 兼容**:v2 只增不改,既有 8 键语义/键序/`sources` 路径口径/`solver` 回填位不变;Ming 自身不提供 v1 消费者解析器(我们只是产出方)。**项目模式例外传导(如实)**:脚本/证书文件分节在项目模式沿用入口解析路径(§3.3/§10.6 既有例外),`artifacts` 如实绑定该工件字节——跨根导出的 manifest 字节不同(差异仅限 `artifacts`),其余 8 键跨根逐字节相同;同一根重跑逐字节相同(§113.26 锁定)。

### v1.03.0(2026-11-27):自产线性证书(S-3a/ADR-014)

- **S-3a 自产线性(负环 / Farkas 型)证书(ADR-014 已裁决 go;版本三处随本版统一登记)**:`ming check f.ming --proof-format cert` 对**已采集**义务的 `proven` 方向输出**可独立复核**的证明工件——判定阶段的负环**本身就是**系数为 1 的 Farkas 证书("证书与判定是同一次计算的两个视图")。判据自包含(整数算术):每条引用约束规范为 `Σ c_i x_i <= K_i`(其中 `(< a b)` → `a − b <= −1`,**依赖整数语义,是判据的一部分**),存在非负整数 λ 使 `Σ λ_i c_i = 0`(逐变量恒等)且 `Σ λ_i K_i < 0` ⇒ 编码后的约束集在整数域不可满足。第三方不需要求解器/Ming/网络,数十行代码即可复核。
- **实现(单一事实来源)**:`src/prover.js` 的 `pred` 由节点下标改为**边下标**(节点下标无法区分平行边),并在**同一次** Bellman-Ford 中记录每条边的出处 `{断言序号, 归一方向, 归一后的行}`(`opts.cert` 才产;**不开旗标时既有返回对象字段逐字不变**,§56/§57 判定面与 §113 SMT 输出零校准);新增 `src/proofcert.js`(纯函数渲染,引用按**假设采集序**排序、变量符号与 smt-lib 同一重写面、头注携带 `uses_goal`/`vacuous`/覆盖边界句);`src/checker.js` 的 VC 记录 additive 附证书数据 + **vacuous 判定**(对 `eff` = requires ⊕ 循环区间、**不含取反目标**再做一次差分求解,**仅 `scope: loop`**;直线体由采集门保证可满足);`bin/ming.js` 取值扩为 `smt-lib | cert`(未知值消息逐字更新;文本模式 stdout = 证书文本、诊断走 stderr、退出码零变化;`--json` 顶层 additive `proof_cert`;`--proof-manifest` 仍只与 smt-lib 同用,cert 模式具名拒绝——**v1.03.1 起放开到 cert,见上条**)。
- **两个互相独立的字段(`uses_goal` / `vacuous`)**:`uses_goal` 是**纯证书属性**(本证书是否引用取反目标);`vacuous` 是**第二次求解的结论**(该义务的有效假设集自身是否不可满足)。纪律:`uses_goal=false` **可证明**真空;`uses_goal=true` **不能证明**非真空(负环提取任选一环,可能恰好含目标边)——空区间(`for k in 0..0`)不需要任何 `requires` 矛盾即可真空,必须如实标注、不得汇报成"边界已证"。
- **覆盖边界(不承诺)**:证书只覆盖"已采集义务中判定来源为单一负环的 `proven` 方向";无证书的 `proven` **具名标注**(`; 无证书:常量矛盾(...)` / `目标为 == 双向拆分证明` / `防御路径` / `!=` 合取 / `unknown` / 数据缺口);λ 恒为 1(负环是简单环;判据允许多重引用,格式已显式携带 λ);证明面扩面后覆盖率可能下降 = 登记在案的非承诺项。**有效性范围**:只证"该义务按协议编码后的约束集不可满足",不证编码忠实、不证运行时安全(proven 不消除 M4003)、不是程序正确性证明。
- **Alethe 仅文档旁路(S-3b)**:不提供 `--proof-format alethe`(有旗标 = 有承诺);外部求解器产证明日志是**用户发起**的运行期动作(配方 + 四边界 + 重开触发器见 `docs/proof-protocol.md §6.4`),不进构建链/CI。
- **测试**:新分节 §117(**23 check**:取值矩阵、文本形状、归一值逐字、`uses_goal`/`vacuous` 独立、具名无证书、`--json` additive、无旗标零变化、`--proof-manifest` 具名拒绝、`--proof-report` 并存、多文件分节 + **同名 `vc:<fn>:<n>` 按文件节分家**、零义务、smt-lib 零变化、参考检查器全绿 + 三负例直测 + 纵深防御原因渲染);新参考检查器 `tests/cert_check.mjs`(三阶段:结构断言 → `tests/cert_fixtures/` **七**语料逐字节黄金(含多文件)→ **从 smt-lib 脚本重算归一与恒等式** + `uses_goal` 机械对应 + 三负例必须因对应判据被拒;按 (文件节, vc, dir) 配对);§113.3 唯一改动 = 未知取值消息锚点同步(旗标取值面,非 SMT 输出面)。规范 `docs/proof-protocol.md §10`(判据/归一/引用/覆盖边界)+ §5 稳定性分层(ADR-014 §6.3 六项并入)+ §7 指向 + §6.4 旁路小节。

### v1.02.6(2026-11-27):provenance manifest(R-20/ADR-013)

- **R-20 provenance manifest(ADR-013 已裁决 go;本批实现,版本三处由架构师统一登记)**:`ming check f.ming --proof-format smt-lib --proof-manifest <path>` 在 SMT-LIB 脚本旁车写**确定性 JSON 出处清单**——`manifest_format`/`spec`/`tool.version`(与 `ming version` 同源)/`collection.pass_hash`(采集 pass 指纹 = `src/checker.js` + `src/prover.js` + `src/proofsmt.js` 三文件内容,拼接方案见协议)/`collection.sources[]`(本次检查加载的源文件:命令行输入 ⊕ use 依赖,展示路径原样 + 原始字节 sha256;项目模式下按项目根相对化,无绝对路径)/`integer_model`/`engine_contract`(自由文本,**非机检**)/`obligations[].internal_verdict`(**内部逐方向判定原值**,不做 solver_status 折叠)/`solver: null`(**消费者回填位**,Ming 永不填充)。`-` **拒绝**(与脚本同占 stdout 会互相污染,消息给出文件路径替代);缺 `--proof-format smt-lib` → exit 1 具名;输出路径与源文件/工具链源文件重合 → **拒绝覆盖** exit 1 具名;不可读输入只跳过 sources(诊断与脚本照常,不吞);`--json` 顶层 additive `proof_manifest`(与落盘同一构造);文本模式 stdout 仍为纯脚本,stderr 在诊断之后一行回执。无旗标输出逐字节不变。规范见 docs/proof-protocol.md §3.3(项目模式例外)/§4.5;§113 追加 v113.20–v113.29。

### v1.02.5(2026-11-27):操作数求值序收口(#93)+ 死分支处置(#94)+ ADR-013/014 裁决

- **#93 二元操作数求值序(plan §5.1,残余登记 v1.02.4 审查 NOTE-3)**:数值/bool 比较、f64 `+ - * /`、位运算 `& | ^` 的操作数此前发射为单条 C 表达式(C 标准不规定同语句子表达式求值序)。**观测面经审查修正**:同码双 panic 形态(`ma() < mb()` 两函数同体)本机 gcc 16.2 修复前也通过(恰好左→右);但**RHS 含 checked 算术的比较形态在修复前即可观测分歧**(如 `(v[9] as f64) < ((10/z) as f64)`:HEAD cc 报 RHS 守卫的 `整数除零`(M4004),tree/VM 报左操作数越界(M4003));跨编译器确定性锁 = v115.39 结构断言(`__t op __t` 且每侧恰一次)。修复(`src/cbackend.js` `emitBin`/`emitCond`):按源码序把两侧物化为临时(`emitArgTmp` 定式,与 #90/#92 同一哲学),每侧恰求值一次;比较/位运算自身无 panic 消息面,f64 IEEE 除零仍为 ±Inf/NaN,i64/u64 载体不变。C1–C6 资格面零改动。
- **#94 `<<=`/`>>=` 死分支收口(plan §5.1)**:`src/parser.js` `ASSIGN_OPS` 不含移位复合(词法把 `<<=` 拆成 `<<` + `=` → 解析期 M2001),`src/cbackend.js`/`src/wasm.js` 复合赋值白名单中的 `<<=`/`>>=` 为不可达死分支;`src/compiler.js` 通用路径 `BIN[s.op[0]]` 若被未来语法误触会把 `'<'`/`'>'` 静默解释为比较指令(`BIN['<']=13`/`BIN['>']=15`)。处置:两处白名单**删除**死分支 + compiler 加**显式防御断言**(具名 CompileError);**不新增语法支持**(需 ADR)。
- **测试**:§115 追加 v115.34–v115.42 共 9 check(比较/位运算/u64/f64 面双 panic 首行对齐与不同 M 码判别、正常路径 ±Inf/NaN + 负数位运算零漂移、`--emit-c` 单次求值结构断言(值位 12 例 + **条件位双面** v115.41)、bool 比较面 v115.42、#94 的 M2001 回归锁与白名单/防御断言源码结构锁;审查 MINOR-1 回退盲区/ NOTE-3 均补测);v58.11 渲染 C 指纹理由化重校准(合法变化:f64 操作数临时声明,纯净副本 diff 证明);**1776 项全绿**(1767 基线 + 9);**同期裁决**:ADR-013 provenance manifest **go**(sidecar `--proof-manifest` 字段集 v1)、ADR-014 S-3 预研 **go**(S-3 重定义为"可独立复核证明工件":v1 自产负环/线性证书,Alethe 仅文档旁路;S-3a v1.3 候选/S-3c 观察项 R-21)。

### v1.02.4(2026-11-27):守卫求值序(#92)+ SMT-LIB golden fixtures(R-19)

- **#92 checked 算术守卫的求值序/求值次数(plan §5.1,pre-existing 四引擎 gap)**:`/`、`%`、`<<`、`>>` 不走 `__builtin_*_overflow` 的实参位,发射文本是"守卫语句 + 正式运算"多次引用操作数——守卫语句(`if (m1() == 0LL)` / `if (m1() < 0 || m1() >= 64)`)只引用 RHS 且**先于任何 LHS 引用,语句序确定地先求值 RHS**(即使编译器同语句左→右也如此;这不是同语句 unspecified 序问题)——`wa() / wb()` 两侧都 panic 时 cc 首行 = `wb`(第二行)而 tree/VM = `wa`(第一行),违反 AGENTS §9 panic 首行逐字口径;成功路径两侧表达式还被重求值(§5.1 #91 算术面)。修复(`src/cbackend.js` `emitBin`):checked 算术(`/ % << >>` 及 `+ - *`——后三者走 builtin 实参位,实参求值序同样 unspecified,一并消除依赖)按源码序把两侧物化为临时(复用 v1.02.2 #90 的 `emitArgTmp` 定式),守卫/消息/正式运算只引用临时 → 每侧恰求值一次、跨编译器顺序稳定。
- **消息零漂移**:panic 模板打印的是**值**(`fprintf` 的 `%lld`/`%llu` 实参),换临时名不改变任何消息文本——`整数除零:5 / 0`、`整数取模零:5 % 0`、`移位位数 64 越界(必须在 0..63)`、`整数除法溢出:a / b`、`整数<<溢出:a << b 超出 i64 范围` 逐字不变(既有 §63/§77/§90/§91/§103/§115 断言零校准)。C1–C6 资格面与诊断码零改动。
- **#91 覆盖边界(如实)**:本批关闭 #91 的**算术/移位面**(checked 二元操作数从"守卫+正式运算多次重求值"收敛为每侧恰一次);#91 登记的 **print 面**(str 返回调用在 `printf` 宽度与内容两个实参位各调用一次,n2)不在本批范围,仍登记未修——纯 eligible 函数同值不可观察,活风险为性能与未来 extern 语义。
- **用户可见面**:纯函数/无副作用操作数的正常路径输出逐字不变;panic 面变化仅限"两操作数都 panic"的位置——首行从守卫先求值的右操作数恢复为源码序左操作数(三腿逐字)。**无副作用操作数的限定经审查实测补正**:extern/ffi 实参有可观察副作用时,修复前守卫/消息位会多次求值(如 `putchar(65) / putchar(66)` 曾输出 `BBAB0`),修复后按源码序单次求值(输出 `AB0`)——该行为变化是 #91 收敛的正确结果,属修复面而非回归。
- **测试**:§115 追加 v115.23–v115.33(四算子双 panic 首行对齐 `/ % << >>`、移位守卫非法量 64/-1 消息逐字、调用形态除零/取模零消息保真、u64 同族、正常四算子+复合赋值对照、`--emit-c` 单次求值结构断言(审查后扩展为七算子循环)、最强形态 LHS panic+RHS 移位守卫消息选择对齐,共 11 check)+ §116 本地 fixture 门槛(116.1:z3_check fixture 比对无 z3 也执行——审查 NOTE-4);**1767 项全绿**(1755 基线 + 12);fuzz seed 39039×40 与 44044×25 0 分歧;docs_check 14/14;v58.11 渲染 C 指纹理由化重校准(C 面新增操作数临时声明,逐字 diff 仅 add 函数体的 __t1/__t2/__t3 三条,markers 与 cc==VM 断言不减)。

### v1.02.3(2026-11-26):契约桥 S-4.1（.mingi 效果/污点签名）+ fuzz 强制短路形态（R-17）

- **`.mingi` 桩携带效果与污点签名(plan §4.20 P2 / R-18;来源 = 外部评审 Klara 2026-11-26)**:类型是对方语言已经知道的部分;效果与污点是 Ming 能查、TypeScript 不能查的维度,桩必须携带。**效果面**:JSDoc `@effects io, fs, net`(逗号分隔、去空白、小写)→ `.mingi` 函数条目新增可选 `effects` 行;名字须属 Ming 已知效果集(单一事实来源 `src/checker.js` `KNOWN_EFFECTS`),未知/非法名字**逐名丢弃**并在桩头 `// note:` 具名(合法名字照常保留)。**污点面**:JSDoc `@taint return` / `@taint param <名>`(string 载体)→ 桩类型 `Untrusted[str]`,参与既有**载体等价**签名比对;载体白名单(桥接面仅 `str`)外的标注忽略并注记。**效果面不做语言层检查**(`extern fn` 隐含 `ffi`,Ming 语言面没有第二位可声明效果,受检查面在设计里不存在)——`check --stub --json` 的 `stub_contract.checked[]` 增 additive 注记 `effects`/`taint` 供下游工具/Agent 消费。**格式版本 2**:渲染器发 2,解析器**同时接受 1 与 2**(v1 桩零报错可读),`effects` 行出现在 v1 文件按解析错误报告;`examples/bridge_demo/` 新增 `readConfig`/`hasKey` 演示并重新生成黄金;`docs/bridge-protocol.md` 格式/映射/JSON/限制同步。零新增 M 码;确定性、零依赖与诚实跳过口径不变。

- **R-17 fuzz 强制短路副作用形态（测试基础设施,外部反馈实锤收口）**:生成器在 `&&`/`||` 操作数、值型 if 条件/分支、match guard、while 条件、语句 if/else 条件位以 `--side-prob`(默认 0.45)注入可 panic 副作用形态（内联 checked 大数算术 M4002 / 三族纯 helper——hsMul→M4002·hsDiv→M4004·hsOpt→M4006·判别求值序 / skip 形态 / while `||` 迭代计数);**判别力实证**:纯净 v1.02.0 副本（git archive）seed 44044×40 命中 #85 族（程序 #3:while `||` RHS 内联溢出,cc 守卫提升 0 轮 vs tree/VM 5 轮）——同 seed `--side-prob 0` 零命中;附带修正 **norm 退出码槽此前提为 `r.code`(恒 undefined,退出码从未参与比对)→ `r.status`**（只收紧）;run.mjs 快档加失败门槛（默认档 >0 处 / `--side-prob 0` 恰 0 处——注入失效不得静默全绿）;明确排除 #92（登记未修）。独立审查 APPROVE-with-minor（注释失准两处已修 + 门槛缺口已修）。

### v1.02.2(2026-11-26):实参求值序修复(#90)+ Z3 外部消费验证接入 CI(R-15 收口)

- **#90 C 侧调用实参求值序(plan §5.1,pre-existing 残余,四引擎 gap)**:C 标准不规定函数实参求值顺序——本机 gcc x86-64 实测右→左,两个实参都 panic 时 cc 的首条 panic 行与 tree/VM(源码序左→右)相反(退出码同为 101,违反 AGENTS §9 "panic 逐字对齐"口径);二元操作数实测：`+ - *`、比较、`& | ^` 本机左→右与 JS 一致；**`/ % << >>` 的 checked 守卫先求值右操作数**（`wa() / wb()` 双 panic 时 cc 首行 = wb、tree/VM = wa），残余登记 §5.1 #92，不在本批范围。修复(`src/cbackend.js`):全部实参发射点(用户函数调用/方法调用/内置构造器/`std.math`/`std.mem`/extern fn/str 比较与拼接 helper/下标与赋值 helper)按源码序把每个实参物化为临时(`emitArgTmp` = `newTmp` + 发射点既有 `ty` 的 `emitExpr`),调用文本只引用临时——物化是独立语句,语句先后由 C 块序确定,求值序跨编译器稳定;mut Vec/Map 深拷贝落在该实参的物化语句内(与 tree/VM 逐实参 deepCopy 同序)。C1–C6 资格面零改动;零新增 M 码。
- **用户可见面**:正常路径输出逐字不变(修的是求值序,不是语义);panic 面变化仅限"两实参都 panic"的位置——首行从 gcc 右→左的第二个实参恢复为源码序第一个实参(三腿逐字);单实参调用同走物化路径(无顺序歧义时仅多一条临时声明)。
- **测试**:§115 追加 6 check(v115.17–v115.22:用户调用双 panic/方法 `slice_chars` 双 panic/`Map.set` 混合类型双 panic/str 比较 helper 双 panic/单实参与正常双实参对照/`wf()+wf()` 二元操作数回归;无编译器具名 skip);v58.11 渲染 C 指纹理由化重校准(实参位新增临时声明,markers 与 cc==VM 断言不减);**1748 项全绿;fuzz seed 39039 ×40 与 44044 ×25 0 分歧;docs_check 14/14**。

- **Z3 外部消费验证接入 CI(R-15 剩余子项收口,roadmap §5.1 第一硬支点)**:`tests/z3_check.mjs`(零依赖,本机无 z3 时跳过 exit 0)对六语料矩阵(proven/refuted-sat/refuted-unsat 豁免/unknown/零义务/循环)做**逐块**断言——proven→必须 unsat;refuted→必须 sat,若答 unsat 则按协议 §6.2 规则 4 单独核验假设集自身可满足性(自身 unsat 才豁免);unknown 仅记录;`(error` 行、零义务非空输出、豁免数偏差均判失败。`.github/workflows/ci.yml` 新增 `z3-verify` job(ubuntu-latest + node 22 + apt 装 z3 + `z3 --version` 探测 + 运行脚本,timeout 10)。外部求解器(Z3)首次对 Ming 输出的 VC 独立返回 sat/unsat 的自动验证位;协议 §8 验证状态同步(首个 CI 全绿 run 回填证据)。独立审查 APPROVE-with-minor(3 MINOR 已修:豁免路径断言化/CI 探测步骤/(error 行判失败;真实 z3 5.4.1 复验全矩阵通过)。

### v1.02.1(2026-11-23):cc 短路求值序修复——`&&`/`||` + match guard + while 条件(plan §5.1 #85/#88/#89)

- **#85 cc 后端 `&&`/值型 if 短路求值序差分修复(plan §5.1,四引擎 gap,pre-existing)**:C 后端把 `&&`/`||` 拼成 C 文本,但 checked 算术/值型 if 以**语句**形式三地址化到当前语句位——C 的 `&&` 短路救不了已提升的 RHS 语句,JS 引擎(tree/VM)短路跳过的 panic 子表达式在 cc 侧仍被求值(seed 39039:深嵌套值型 if + `&&` + NaN cast 派生的近 i64::MIN 乘法溢出)。修复(`src/cbackend.js`):新增 `emitLogical`(物化 i64 临时量 + C if/else 守卫块,RHS 语句严格落在守卫块内);**match guard 惰性**(done 旗标顺序块——guard 只在模式命中且前序臂未命中时求值);**while 条件语句化**(`for(;;){ <cond stmts>; if(!(cond)) break; }`——条件每轮求值,`continue` 语义不变)。零新增 M 码;C1–C6 资格面零改动。
- **同族两项 pre-existing 缺陷一并修复(独立审查实测)**:#88 `emitMatch` 无 guard 通配非末尾时臂序错误(`match 5 { _ => 1, 5 => 2 }` tree/VM `1` vs cc `2`)→ 无 guard 通配按源序参与 done 链;`#89 unwrap_or` 回退实参被 C 三元惰性跳过(`Some(1).unwrap_or(boom())` tree/VM panic M4002 vs cc 静默 `1`)→ Option/Result 两处回退实参物化为临时(急切求值对齐 JS)。两处均入 plan §5.1。
- **用户可见面**:正常路径输出逐字不变(修的是求值序,不是语义);panic 面变化仅限"JS 会短路/惰性跳过而 cc 曾求值"的位置(不再出现 tree/VM 无 panic、cc 却 panic M4002 的分歧);JS 会求值的位置 panic 消息与首行逐字不变。
- **残留登记(plan §5.1 #90/#91,未修)**:①C 侧**调用实参**求值序未规定(`take(fa(), fb())` 双 panic 时 gcc 右→左、JS 左→右 → 首条 panic 行不同;二元操作数实测左→右与 JS 一致)——修法 = 调用实参按序物化,待专门批次;②checked 算术守卫在成功路径多次重求值操作数文本(纯 eligible 函数不可观察,活风险为性能与未来 extern 语义)。
- **测试**:新分节 §115 `#85 cc 短路求值序` **16 check**(最小复现/`||` 对称/逻辑值位置/值型 if 深嵌套/对照 panic 首行对齐/match guard 惰性/对照 guard panic/while 条件每轮求值/既有 cc 黄金 fib/§77 asm 存活/审查回归 v115.13–16:通配非末尾、while+continue、循环内 match、unwrap_or 急切;无编译器具名 skip);v39 模糊器快速档**恢复原种子 39039**(修复前以 cc 缺陷为由重钉 44044,实测四种子 ×40 全 0 分歧);PAR_GROUPS 登记(组 3)。

### v1.02.0(2026-11-23):契约桥 MVP——bridge extract/.mingi/check --stub(M3052)+ fmt 两处数据丢失修复(plan §4.21/R-16)

- **`ming bridge extract --from ts <file.ts|目录> --out <目录> [--json]`(S-4,plan §4.21/R-16)**:TypeScript JSDoc → **`.mingi` 契约桩**——每个 TS 文件生成同名桩(`x.ts` → `x.mingi`;目录输入递归 `.ts`、跳过隐藏项/`node_modules`,输出目录内保留相对子目录结构);**类型映射表 7 项**(number→f64、bigint→i64、string→str、boolean→bool、number[]/readonly number[]→Vec[f64]、readonly string[]→Vec[str]);表外类型(含 `void`/`any`/可选参数/async/泛型/重载/尾逗号参数) → 该函数**跳过并在桩头具名注记**(诚实跳过,不猜);`export declare function`(.d.ts)支持;箭头函数导出/`export {f}`/class 方法属**不扫描**(静默跳过,零条目零注记,规范 §5.4 具名登记);契约候选 = JSDoc `@param`/`@returns` 描述中的**二元算术不等式**(`x >= lo`、`n < arr.length` → `len$arr`;`@returns` 中引用 `result` → ensures;requires 不得引用 result),解析不了只留签名、不发明语义(确定性模式,禁 NLP/LLM);桩头含版本注记 + 逐函数来源回链 `// from <tsfile>:<line>`;**输出确定性**(无时间戳/无随机序,逐字节可复现;测试双跑相等 + 仓库黄金);`--from` 只接受 `ts`,未知取值 exit 1 具名。
- **`ming check f.ming --stub <目录|文件>`(消费侧)**:对**同名** `.mingi` 桩与 Ming `extern fn` 逐位核对——参数个数 / 按位置的映射类型 / 返回类型;`Untrusted[T]` 与 `T` 按**载体一致**视为同一映射类型(v0.61 extern 返回强制 `Untrusted[str]` 不产生假失配);失配 → **M3052[bridge-signature-mismatch]**(error,一个 extern 至多 1 条含全部差异);**无同名桩的 extern fn 零报告**;桩不可解析 → 工具输入错误 exit 1 具名;`--json` additive `stub_contract` 注解(checked 条目携带桩签名与候选 requires/ensures);不带 `--stub` 的既有输出逐字节不变。
- **新诊断码 M3052[bridge-signature-mismatch]**(三处登记:`src/diag.js` CODES + CODE_HINTS、`docs/diagnostics.md`、测试 §114;号段 M3052 空闲经 grep 确认)。
- **规范文档**:`docs/bridge-protocol.md`(S-4)——`.mingi` 格式版本 1(v1.02.3 起为 2,双版本读)、类型映射表、JSDoc 提取规则、比较口径与 M3052 语义、确定性与稳定性、诚实限制清单(行扫描非 AST / 候选不注入 Ming / 单源语言单形态等)。
- **端到端示例**:`examples/bridge_demo/`(demo.ts 带 JSDoc 契约 + demo.ming extern 声明与真实 FFI 调用点 + 入库黄金 demo.mingi + README);测试锁定黄金重提取逐字节一致。
- **顺带修复(fmt 数据丢失)**:`ming fmt` 此前对 `ExternFnDecl` **无分支 → `--write` 静默删除 extern 声明**(与 v0.56 #36 契约丢弃同族;本版示例使用时发现);`src/fmt.js` 增加 extern 渲染(库名/参数/返回逐字保留),§114 锁定 fmt 幂等与保真。
- **测试**:新分节 §114(提取确定性黄金/映射命中与跳过注记/JSDoc 不等式正例与诚实跳过/`--stub` 一致通过/`--stub` 失配 M3052(参数类型/个数/返回)/无桩零干扰/未知 `--from` 拒绝/extern M3049 零校准/fmt extern 保真/审查回归 6 项);PAR_GROUPS 登记(组 3)。能力矩阵新增"跨语言契约桥"行(🟡,56 行口径 42✅ 11🟡 3❌)。
- **独立审查(2026-11-23,REQUEST_CHANGES → 修复后收口)**:1 MAJOR(词边界——旧前瞻正则把 `max >= 0` 截成 `x >= 0`、`x > y.z` 截成 `x > y`、`1e9` 截成 `1`,静默发明候选)→ 单遍最大 token 扫描(整体匹配否则整条丢弃;同时消除超线性回溯,100k 字符 JSDoc 22.7s→0.13s);5 MINOR 全修——载体等价双侧对称(桩写 `Untrusted[T]` 同文本不再误报)/毒化跳过(extern span 与 error 诊断重叠时不发 M3052,根因优先)/`export declare function` 支持/文档诚实性三处修正(§5.3 包裹标点/§5.4 箭头不扫描/能力矩阵措辞)/**fmt `///` 文档注释每次 `--write` 翻倍复制修复(预存数据损坏级,纯净 v1.01.0 HEAD 复现——flushComments 已输出 doc 注释,渲染器 docs() 又重发一遍;删除重复发射点,零注释丢失)**。

### v1.01.0(2026-11-23):证明协议首批——S-1 SMT-LIB 导出 + S-2 规范文档(plan §4.21/R-15)

- **`ming check --proof-format smt-lib`(S-1,纯输出选项,零语义改动)**:把静态边界证明遍采集的每个索引义务(VC)导出为 **SMT-LIB 2.0 文本**——`QF_LIA` 理论、每义务两方向(low `0 <= i` / high `i < len$buf`)各一个 `push/declare-const/assert/check-sat/pop` 块(断言 = requires 线性假设 ⊕ 循环区间约束 + 取反后的方向目标;unsat = 方向成立),内部判定(proven/refuted/unknown)逐块注释如实标注期望;确定性输出(无时间戳/无随机序,文件分节注释按命令行展示路径);标识符与 SMT-LIB 保留字冲突时整脚本双射重写(`div` → `div_v`);未知旗标值显式报错 exit 1 不静默;**退出码口径零变化**。文本模式 stdout = 脚本(诊断照走 stderr);`--json` additive `proof_smt` 字符串字段(内容与 stdout 逐字相同)。
- **义务追溯字段(additive;仅本旗标开启时出现,不带新旗标的既有 `--json`/`--proof-report` 逐字节不变)**:M3045/W3105 诊断增加 `proof_obligation_id`(`vc:<函数名>:<序号>`,序号 = 采集顺序 1 起)与 `solver_status`(**Ming 内部 QF_LIA 证明器口径**,非外部求解器结论:proven→`unsat` / 违反方向被假设集强制→`sat` / 放弃→`unknown`;假设集不可满足时外部必答 unsat——豁免口径见协议 §6.2 规则 4);`--proof-report` 义务条目同增两字段。**零新增 M/W 诊断码**。
- **规范文档**:docs/proof-protocol.md(S-2)——义务标识文法、SMT-LIB 编码规则、JSON 字段语义、稳定性承诺分层(标识/值域/结构不变式冻结,脚本细节实验性)、外部求解器消费与结果解读、限制如实("义务未采集 ≠ 已证明" v0.57 语义;Alethe 日志为 S-3 候选不预支)。**Z3 消费验证待外部环境**(实测本机无 z3,语法自检已做——验证状态节如实登记)。
- **测试**:新分节 §113 19 check(旗标解析/未知值拒绝/逐字节确定性/结构 sanity/proven 与反例 solver_status 可区分/加法字段与既有字段不变/无契约行为/--proof-report 并存/保留字重写/多文件/退出码/审查回归 v113.19);PAR_GROUPS 登记(组 3);保留字表单源 = `src/proofsmt.js` 导出(测试手抄副本废除)。实现:`src/proofsmt.js`(纯编码模块,判定与导出分离——prover.js 判定、proofsmt 编码各自独立回归)。
- **独立审查(2026-11-23,REQUEST_CHANGES → 修复后收口)**:3 MAJOR 全修——①保留字黑名单漏 `_`(官方 SMT-LIB 规范 §3.1 核实,合法程序产出非法脚本)→ `__v` 重写 + `HEX`→`HEXADECIMAL` 更名;②跨行索引表达式使注释结构破裂(裸 token 行)→ 索引原文空白折叠单行;③`refuted` 注记"内部已证反例存在;期望 sat"在假设集不可满足语料上为假声明 → 改"违反方向被强制"豁免口径(协议 §3.4/§4.1/§6.2 规则 4 同步);2 MINOR 落实(保留字表单源化/规范 §3.2 简单符号三条件补全)。**1704 项全绿;fuzz seed 44044 ×25 0 分歧;docs_check 14/14**。

### v1.00.0(2026-11-23):1.0 正式发布

- **发布构成**:rc.1(1.0-rc 准入批:T2.4 清单 8 项/契约生效/并行化 3.36×/T1 实验/场景×3/英文 GUIDE/§5.1 四项降级)+ rc.2(R-6 G8 污字节消费通道 ADR-012 + R-5 两场景实现,T3 5/5)——**1685 项回归全绿;CI 13/13;fuzz 三种子 0 分歧;opt_gate 380;docs_check 14/14**。
- **冻结期解除**:语言面可再演进(§4.20 P2 证据驱动清单为后续批次输入);稳定性契约(P1–P8)自本版本起对用户生效——破坏性变更走 docs/stability-contract.md §4 弃用流程。
- **维护者手动事项**:GA Release 页(artifact ming-v1.00.0)创建。原 rc.2 条目正文如下(内容不变,随正式发布并入):

### v1.00.0-rc.2(R-6 G8 实现,2026-11-22;版本号随合并批统一)

- **G8 污字节消费通道(ADR-012 清单 1–7/9 全落地,零新增 M 码)**:① 元素读解锁——污 `Vec[u8]` 下标 `v[i]` → `Untrusted[i64]`、`.get(i)` → `Option[Untrusted[i64]]`(不引入 `Untrusted[u8]` 载体;越界 M4003 同轨;mut 元素写不做);② 污标量代数——载体白名单 +i64、算术/位运算 11 算符传播(任一污 → `Untrusted[i64]`,i64 域封闭)、一元取负传播、比较六符放宽(任一污 → 净 bool;str/Json 跨污界 == 维持 M3002)、M3013 宽度门禁照旧;③ `bin.unpack_uN` 参数槽载体感知(污路径 `Result[Untrusted[i64], str]`,净路径逐字不变;Err 净 str 以 B1 审计为前提);④ `Vec[u8].to_hex` 新方法面(净收 → 净 str,污收 → `Untrusted[str]` 保污);⑤ 洗白旁路全表过审——污标量方法面 = 空白名单(M3050 全拒),净化器族第四次不扩;⑥ 引擎面零新机制(wasm/C 资格走既有载体解包;unpack/to_hex 函数内资格 = 不可达面,shape 级先行排除)。
- **运行时污字节 i64 标签(实现期发现,ADR-012 §4.2"污域统一 i64,无回绕面"的机制承载)**:污源(`fs.read_bytes`/`read_bytes_range`/`env.get`/`io.read_line`/`fs.read_file`/`fs.list_dir`/`proc.exec` stdout+stderr/`net.http_*` body/响应头/`std.unstr.mark`/`mark_json`/污 str 经 `json.parse`)创建的载体值携带实现级 `__taint` 标记,经 **str keep 代数/拼接/str.join/Json 投影链(get/at/as_str)/to_hex/wire(spawn·serve 序列化,str/json 分支)全路径传播**,在 `bytes`/`to_bytes` 字节化边界落为元素 i64 标签——污字节算术无 v0.85 fits 门(`-b0`/`b0 * 3`/`b0 << 20` 全在 i64 域合法;`to_hex().to_bytes()` 往返保持 i64 域);**净 `Vec[u8]` 字节维持 u8 标签,既有窄型语义零变化**(§112.21 对照锚)。审查 B1 修复:标签传播路径(to_hex 往返/Json 投影链/wire str+json)已闭合,src/interp.js 标签机制处载显式不变量注释;serve 载荷 argWire 恒 t:1(载荷恒 Untrusted[Json] 硬约束)。
- **测试**:新分节 §112 共 29 check(元素读双形态/越界 M4003 逐字/算术位运算 11 算符×三向/比较六符/一元取负/unpack 污路径 + B1 Err 审计/Ok 载荷保污 M3049/净路径逐字/to_hex 双载体 + sink/洗白 sink 族 6 位/方法面空白名单/M3013 两向/跨污界 == 零校准锚/复合赋值两向/签名声明 + Untrusted[f64] 负例/mut 写 M3020/for-in M3026/strict-wasm 形态/净侧 fits 门对照锚/read_bytes 实景/str 代数回归锚/panic 同轨;审查 B1 三路径回归(to_hex 往返/Json 投影链/spawn wire)+ B2 净窄型左移位 M3013 锁定 + 终修 wire Json 分支回归(spawn 收 Untrusted[Json] → worker 内投影链字节化 i64 域));负例翻转 3 位(v31/v80.2 污字节下标读 M3020 → 正例;v65.22 Untrusted[i64] 载体声明 → 正例,逐条理由化);fuzz 生成器扩展污字节形态 tbytes(元素读/位掩码/比较/污标量算术/unpack/to_hex,权重 ×6,三种子 4/9/6 程序命中)。
- **文档**:GUIDE §18 污点节(污标量代数规则/元素读解锁/净污不对称注记/unpack 载体感知/空白名单)+ capabilities 污点行 + diagnostics M3020 注记(该类型停止触发,码号不改不删);plan §4.20 R-6 行收口由架构师合并批处理。

### v1.00.0-rc.1(2026-11-22):1.0-rc 准入批(非语言面,零新增 M 码)

- **T2.2 冻结令确认 + T2.3 稳定性契约生效**(复核位 #1/#2 子项/#4 裁决落盘;AGENTS §6 硬规则第 8 条联动)。
- **T2.4 套件并行化**:`--parallel/--jobs/--groups`(默认串行不变);串行 1078.3s → 并行 320.5s = 3.36×;1644 项逐节一致、端口零冲突;新增分节须登记 PAR_GROUPS(AGENTS §5)。
- **T1 对照实验全链路**:T1.2-c 采集 126/126 run(协议 v2.2;两次作废事件留痕不入样本)→ 矩阵 42 格复算零差异 → **T1.3 报告 docs/experiment-report.md:H1/H2 均判不确定**(天花板效应 97.6–100% 使预注册 >20% 判据失去区分力——系区分度不足而非无差异;M4 token 方向不利 ming 如实登记)。
- **T3 场景试点 3/3**:log_forensics / file_integrity / protocol_parser——每场景确定性 fixture + 三语言 solutions + verify 全绿 + 不 panic 专项;gap log 逐条登记(G8 污字节消费通道缺口 → hex 传输编码适配)。
- **英文 GUIDE 关键章节**:docs/guide-en.md 四章(Syntax&Types/EffectSystem/Diagnostics/Toolchain),忠实转述、9 示例零诊断、审查 40+ 主张零发明。
- **§5.1 缺陷四项具名降级为文档限制**(#74/#76/#77/#80);#75/#78 维持登记(#78 列冻结后首批补测候选)。
- **采集器缺口 4 env_blocked**(b3/b4 端口预检;36 腿零误拦)+ §111 补 6 check(套件 1644 → 1650)。
- **验证面**:fuzz 三种子(44044/777/20261)× 3 轮 0 分歧;proof_fuzz 100 例 0 误报;docs_check 14/14;全套件 1650 项 0 失败(并行 313.7s)。
- **诚实边界**:T1 结论限"本任务集、本模型、本环境下";温度未控(agent 默认采样)与格内近重复多样性退化已声明;M5 墙钟未采集;#80-e 设计裁决与 O2 重开触发器维持登记。

### 文档:GUIDE §18 read_file 无效 UTF-8 语义声明(2026-11-22,非语言面,不升版本)

- **gap-log G10 文档化(plan §4.20 P1 R-4)**:宿主继承语义此前 §18 未声明——protocol_parser 场景实测含无效字节的 bad_utf8.bin 走解析路径而非参数错误,Python `errors="replace"` 对齐。**语义定案**:`read_file` 以 UTF-8 解码文件内容,无效字节序列按宿主规则(Node,WHATWG 编码标准)替换为 U+FFFD(�)并返回 **Ok(非 Err)**——文件是文本容器、解码容错;严格字节级读取用 `read_bytes`(`Untrusted[Vec[u8]]`,逐字节无损)。
- **§18 std.fs 节**:read_file 表行后补语义声明段;现有示例补一行注记(无效 UTF-8 也走 Ok 分支)。
- **docs/capabilities.md**:文本文件读写行补短句(read_file 无效 UTF-8 → U+FFFD 替换 Ok,宿主继承,G10 已文档化)。
- **docs/gap-log.md**:G10 状态列"登记不实现" → "已文档化(2026-11-22,GUIDE §18)"。
- **验证**:探针实测(系统临时目录,夹具 7 字节 `48 69 ff fe e4 bd 41`):read_file = Ok、char_len = 6、byte_len = 12、含 U+FFFD = true;read_bytes len = 7 → write_bytes 往返 cmp 逐字节一致(tree 腿同);docs_check 14/14。docs-only 零语义改动,禁改面(src/tests/plan/stability-contract/AGENTS)未触碰。

### 文档:§5.1 登记缺陷四项具名降级为文档限制(2026-11-22,非语言面,不升版本)

- **降级裁决(T2.4 准入清单第 1 项"无未处置项";架构师裁决,依据 §5.1 审计报告)**:#74/#76/#77/#80 四项有用户可见面且正文零覆盖 → 各补一句文档限制(见下);#75/#78 维持登记(用户不可见/#78 测试面缺口列"冻结后首批补测候选")。全部 docs-only,冻结期合规。
- **§7 已知限制(#74)**:枚举变体构造值(ctor)作值参与重赋值的 checker 误报 M3002 形态具名。
- **§7 字段措辞勘误**:原"字段访问、赋值要求所在绑定是 mut"改为"字段**赋值**要求 mut(字段读取不需要)"——与 §7 自身示例及实测一致(读取不需 mut;审查 NOTE-1 指认的 GUIDE 原文措辞瑕疵)。
- **§10 方法返回值口径(#80)**:`map`/`filter`/`slice` 返回容器在绑定前与源 Vec 共享元素引用,未绑定内联链式使用可写穿源——绑定即深拷贝隔离;设计级裁决 #80-e 留 plan §5.1。
- **§19 资源门禁已知口径(#77;历史:模块 const 编译期求值进 VM const 池曾不经运行时 `--max-alloc` 计费——**已于 v1.27.2 修复,§160**:计量口径=按运行时首次物化/与 tree 一致,三腿同判,`--mem-report` 同值**)。
- **§19 cc 行补注(#76)**:插值段含 Vec/Map 方法调用的 C1 拒绝理由措辞失准(类型表不一致;该形态语句位可用);docs/capabilities.md C 后端行"未覆盖:插值串"同步改准(消除与 v0.92 放行的矛盾)+ 头部版本行 0.86.0 → 0.100.0。

### 文档:英文 GUIDE 关键章节 docs/guide-en.md + §19 CLI 缺省值登记(2026-11-22,非语言面,不升版本)

- **docs/guide-en.md 新建(T2.4 第 7 项"英文 GUIDE 关键章节",plan §4.15.3)**:v1.0-rc 的英文关键章节伴生文档(**非完整翻译**)——Syntax & Types / The Effect System / Diagnostics / Toolchain 四章,忠实转述 GUIDE.md(冲突时以 GUIDE.md 为准,文中标注);代码示例取自 GUIDE 既有示例(语义逐字),全部 9 个 ming 示例经 `ming check` 零诊断实测(实现与独立审查各复测一轮 9/9)。
- **§19 三缺省值登记(T2.3 稳定性契约 P5 增补对齐,复核位 #2 子项裁决,2026-11-22)**:`--max-steps` 无上限(Infinity)、`--max-alloc` 268435456 字节、`--max-ms` 600000ms——登记于 §19 工具链"资源门禁口径"相邻条目,与 bin/ming.js run/test/通用三处缺省三元组一致;调整缺省值 = 行为变更,走稳定性契约 §4 弃用流程;`--max-ms` 长驻服务须显式调大(N-62.1 惯用法)。
- **docs/diagnostics.md 头部陈旧注记清理(契约审查 NOTE-7)**:标题"维护至 v0.63.0"改为现状口径("随版本持续维护"),码表内容零改动。

### 测试基建:tests/run.mjs 分节并行(2026-11-22,非语言面,不升版本)

- **tests/run.mjs 分节并行化(plan §4.18.4/T2.4;只改 tests/run.mjs,测试内容零改动——断言/期望输出/逐项 check 逐字节不变)**:
  - **旗标**:`--parallel [--jobs N]`(默认关,无旗标 = 全量串行行为不变,CI 与默认调用不受影响;`--jobs` 缺值/非正整数/等号形式 → exit 2 具名)、`--groups`(布局自检:生成各组子文件 + node --check 校验,不执行测试)。
  - **机制**:secBegin 分节切片 → 每组拼装子文件(与 run.mjs 同目录保持 '../src/...' 相对导入语义;node --check 预检后 spawn,退出即删)→ 子进程分节边界发 @@SEC 行供编排器聚合;逐分节行 `§N x.xs pass=P fail=F`(本节自身计数)两模式统一,串行计时行增计数为增量输出;布局未覆盖/重复分节 → exit 2 快速失败。
  - **4 组布局与端口组**:真实监听端口的分节(§26 回显探针/§66 serve/§68 serve/§79 http 探针/§88 xn 探针/§89 net_e2e)同组组内串行,沿用既有端口漂移不新增机制;§1+§6 同组(GOLDEN 常量依赖);组耗时 LPT 均衡 269.4–269.5s/组;组级看门狗 30 分钟。
  - **实测**:串行基线 1078.3s → 并行 320.5s(墙钟,3.36x),1644 项 0 失败,两模式 111 节逐节通过/失败计数完全一致,端口零冲突;docs_check 14/14。
  - **独立审查 APPROVE(0 BLOCKER/0 MAJOR/2 MINOR/6 NOTE;MINOR 已收口)**。

### v0.100.0(2026-11-21)

- **ADR-011 P2 复制点过滤(deepCopy closure → captureEnvFor 过滤重建;#82 关闭;零新语言面;§111 17 check)**:
  - **实现(src/interp.js,76 行改动)**:deepCopy `case 'closure'` parent 浅拷 → `captureEnvFor(v.body, v.params, v.env)`(创建点同款过滤重建,`__freeNames` 缓存创建/复制共用);`snapshotEnv` 函数删除(P1 后零调用)、`__snapSeq` 未声明变量消解;`__dbgId` 不迁移(全仓零消费者裁决);**零自由变量快路径**(`free.size===0` → 等深空壳帧链,§2.1 不可观察论证背书)。
  - **语义矩阵(P2-B 独立验证)**:**23 文件 × 4 腿全矩阵恰 7 个 CHANGED 槽位 = 全部分歧锚翻绿至 VM 值**(n1/n3/v81_4/t2/t5/t6/p_closure_in_vec),其余 85 槽零校准,0 四腿不一致;**间接引用链对抗**:i1 容器经 g 间接持有/i2 双层 wrap 计数器两级间接——复制沿自由变量边单路径传递整链值快照,**无 v0.97 双路 2^n**(g→h→c 三层实测:修复前 tree 共享计数器 10/20/30/40/50 vs VM 分裂;修复后三腿 10/10/20/20/30/0 收敛);**过近似边界实测**:可观察通道全闭(debug M3002/== M3008/Map 键 M3044/spawn M4001);深容器链复制点 delta 与 pad 尺寸无关。
  - **性能四门全过(solo min-of-5)**:p_chain_22 145ms/dc664;p_big_parent 160ms/dc26,006;p_bind_closure_hot 830ms/**dc 5,000,004 逐字节恒等**(零自由快路径);p_flat_80 158ms(v0.99 已绿,P1 创建过滤已治愈——勘误见 plan #82 行);VM 强不变量逐字节。
  - **§110 复校准**:6 条分歧锚翻绿(v110.5/6/11/12/13/14,校准前 tree 现状值保留在 check 名);v110.2 计数门 900→1000——**语义修正非回归**(P1 deepCopy(closure) 嵌套值递归停在首个空壳帧 = #82 缺陷经创建路径延续;P2 每绑定边界完整快照,与 VM 递归 captures 同语义;3 层缩版逐层对账 P1=20/P2=32)。
  - **§111 17 check**:翻绿锚 7/间接链对抗 2/回归零校准 4/循环内闭包复制 1/snapshotEnv·__snapSeq 消亡断言(双机制:注释改述+剥注释代码匹配)/cc 具名拒绝面 1/AOT dist 1。
  - **#82 关闭(plan §5.1 翻转)**;ADR-011 三期(P0 单源化/P1 创建过滤/P2 复制过滤)全交付;**1627+17=1644 项 0 失败;fuzz 三种子 ×40 0 分歧;opt_gate 374;矩阵 105 格;docs_check 14/14。**

### v0.99.0(2026-11-20)

- **ADR-011 P1 创建点过滤(captureEnvFor;src/interp.js +75/−2;测试 §110 15 check)**:
  - **实现**:evalLambda 创建点 `snapshotEnv(env)` → `captureEnvFor(body, params, env)`(三步:collectFreeNames 纯过近似→owner 沿链解析→深度保持过滤重建,tys 子集/localFns 命中浅拷/mod 共享);snapshotEnv 原样保留(P2 删除对象)。
  - **语义矩阵(P1-B 独立验证)**:**92/92 探针·腿组合 stdout/stderr 逐字一致——行为漂移零**;回归锚(e79×2/n2/t1/t3/t4/自建 f1/f3-f7)四腿全同;**分歧锚仍红为设计预期**(n1/n3/v81_4/t2/t5/t6/p_closure_in_vec/f2 修复前后逐字相同——共享源在复制路径,P2 才翻绿)。
  - **性能门槛(G2,创建侧本批达成)**:p_chain_22 deepCopy 435→181(墙钟 90ms ≤250 无 OOM)/p_big_parent 36,009→**26,006**(−10,003,门 ≤28,000)/p_bind_closure_hot 5,000,004 逐字不变(±2%);VM 腿三锚强不变量逐字;**附加**:f8a 深链×pad1000 创建级联消除(575,039→66,254,−88%);hof 1,100,030→500,012。
  - **变异实验(ADR §5.5,三项定案)**:(i) owner 恒取最外层 → 抓住(遮蔽探针 tree 8 vs VM 107,入库 v110.10 检测器锚);(ii) 漏 localfn 名单 → 抓住(t4 M4001);**(iii) tys 子集不拷 → 未抓住**——值标签下标量归一幂等(ADR §5.5 预判偏差,如实登记;tys 子集仍按合同保留)。
  - **P1-B 备注**:门数字按 ADR §5.4 定义在 tree 腿(任务口径 --no-wasm 双腿实测留档);p_bind_closure_hot 墙钟 +7.4% 为噪声量级。
  - **§110 15 check;1627 项 0 失败;opt_gate 374;fuzz 0 分歧。**

### v0.98.0(2026-11-20)

- **ADR-011 P0 分析单源化(零行为变化;纯移动;§109 9 check)**:
  - **移动**:`collectFreeNames`/`collectLambdaLocals`/`addPatNames` 三函数(compiler.js:1536-1597)→ 新叶模块 `src/freenames.js`(零依赖;头注释 = "VM capture plan 与 tree captureEnvFor 的单一事实来源;改语法必须同步两消费者");compiler 改 import;`bin/ming.js` dist runtime 清单补登记(新模块进 runtime 图——O1 opt.js 先例)。
  - **M1 禁令合规(sha256 机械证明)**:`collectLambdaLocals` 函数体逐字节未动——含 BlockExpr 死 case(从不下钻 `.block`),该死代码承重(内层 `let g=g+1` init 引用外层 g 收进自由集 = rv1/rv7 双引擎正确行为),P0 严禁修复;§109.1 过近似锁定 + 死代码承重锚。
  - **字节码等价**:5 程序 × opt/no-opt 两态,工作树 vs HEAD worktree 纯净副本规范化 JSON 逐字节一致(10/10);四锚(n1/n3/e79_vclose/e79_closure)四腿逐字。
  - **独立验证(Agent P0-B)PASS**:移动前基线 10 程序×两态 sha256 + 四锚四腿;移动后 20 字节码 JSON 逐字节;差异清单**零**;结构核查(叶模块零 import/单源/dist 清单);1612/0;opt_gate 374。
  - **事故如实登记**:P0-A 中途 `frenames`(1e)误拼致第一轮套件 30 条 AOT 失败——作废重跑,终态 1e 残留审计为 0(审计范围=src/bin/tests 代码面;v0.97 复审 MAJOR-1 后文档面 7 处亦已归一);两轮哈希稳定验证。

### v0.97.0(2026-11-20)

- **P1 缺陷 #79 修复(VM builtin 方法实参不深拷贝;双引擎值语义分歧;HEAD 预存)**:
  - **缺陷**:`v.push(w); w.push(2);` → tree `v[0].len=1`(值语义) vs VM/默认 `=2`(别名);`--no-opt` 同错 → 与优化无关。builtin 方法分派(Vec/Map 等)对非接收者实参未 deepCopy(用户方法路径经形参绑定已有拷贝)。
  - **修复(src/vm.js +28/−1)**:CALLMETHOD builtin 路径 `args.map(deepCopy)`(methodArgsNeedCopy 排除 struct/enum 用户方法与接收者;用户方法路径零双重拷贝——MING_STATS deepCopy 计数实测不变)。
  - **独立验证(Agent F)**:修复前 9 探针红基线(VM 三腿一致错/AOT 同错)全部转绿;21 探针 × 四腿(默认/--no-wasm/--no-opt/--tree)与 tree 逐字;对抗面(mut 接收者双向隔离/重复 push/闭包快照/三层嵌套深变异/返回容器再变异)全过;`--max-alloc` 配额矩阵前后逐字(deepCopy 不计费);用户方法 deepCopy 计数不变(无双重拷贝)。
  - **新登记 #80**:`Vec.slice`/`Vec.filter` 返回值浅拷贝元素(源与结果共享元素对象引用——四腿一致含 tree,HEAD 同;绑定变量即被 ST 隔离)——"方法返回值浅拷贝"家族,设计级语义问题登记,P2。
  - **§107 9 check;1603 项 0 失败;fuzz 0 分歧。**
- **登记(v0.97)**:#80(`Vec.slice`/`Vec.filter` 返回值浅拷贝元素,四腿一致含 tree,P2 设计级);**#82(树引擎闭包复制 parent 链不完整——递归 snapshotEnv 实现 2^n 复制:22 层嵌套块 4GB OOM exit 134、1M 次绑定 +55%,审查 B1 回退后登记开放 P1;同源预存形态 p_flat_80 同块 80 个顺序闭包在 HEAD 亦 OOM;修法需 free-variable 捕获计划/COW,待专门设计批次)**。
- **P1 缺陷 #81 修复(deepCopy 缺 vclose 分支;闭包绑定/传参别名;HEAD 预存)**:
  - **缺陷**:`let f2 = f`(f 带捕获闭包)后 tree `1/2/1/0`(快照) vs VM `1/2/3/0`(共享 captures);HOF 重复 map 同族深拷贝缺 `case 'vclose'`(tree 有 `closure` 分支含 tys/narrowParamTypes/narrowRetSpec/__retSpec 保真,VM 形状 `{t:'vclose',fnIdx,captures}` 走 default 恒等)。
  - **修复(src/interp.js +20)**:deepCopy 增 vclose 分支——captures 逐项深拷贝(嵌套闭包/容器捕获递归)、fnIdx 保持、__retSpec 有则保留;构造期 CLOSURE 拷贝保留(非冗余:构造防调用方后续变异穿透,绑定防两闭包共享 captures 互写)。
  - **§108 8 check**:绑定快照/HOF/传参/工厂返回+重绑定/Vec 捕获/__retSpec 窄型黑盒(u8 闭包复制后仍 M4002 归一)/白盒字段集/AOT dist;计数断言零依赖核对(§107.6/7 探针不含闭包)。
- **O2.1 设计预研(纯设计/测量,零 codegen)**:
  - **ADR-010(docs/adr-010-copy-elision.md,753 行;已按 v0.97 审查刷新:#79/#81 事实、数据两口径、v4 版本区间、身份审计补闭包前提、维护者裁决记录)**:freshness 格(fresh/borrowed/shared+逐 opcode transfer 表)、三规则可证条件(O2a fresh ST/SET 免拷贝=STNC/SETNC opcode+wire v4/O2b 不可变 let 读免拷贝=需全函数 provenance、暂缓/O2c 实参临时免拷贝=掩码在 CALL.ins[3]、不需被调方摘要)、安全不变量三件套、验证策略(fuzz opt-diff 轴+6 类 fresh 后变异形态+变异实验)、分期与维护者复核 12 项。
  - **调研(docs/copy-elision-research.md,509 行)**:语料 MING_STATS(v0.97 口径 63 作业 700,653 deepCopy;v0.96 基线 700,645)—**关键发现:270 万次 deepCopy 几乎全为标量/str no-op**(hof 300,008 次几乎全为 i64 恒等,容器拷贝≈0;闭包复制 t5 600,009→1,000,009 为 #81 真实增量);O2a/b/c 在现有热路径收益≈0(仅自建靶点 50–93%);**deepCopy 不计入 --max-alloc**(三重实证);拷贝统计必须 `--no-wasm`(默认腿 wasm 遮蔽 fib 3 vs 150k)。
  - **裁决建议**:O2 降级为"待真实容器拷贝 workload 再启动";优化线下一优先 = 由维护者裁决(T2.3/T2.4+1.0-rc 需 T2.2 冻结令确认)。

### v0.96.0(2026-11-20)

- **O1c 常量传播(constPropPass;零新语言面;§106 11 check;O1 四 pass 全部交付)**:
  - **算法(src/opt.js +139/−4)**:每函数槽扫描(跳转目标/非 ST 写槽 SET·ADDI·BINSETI·BINSET2·BIND)→按槽收集 ST/LD→捕获检测(CLOSURE plan 池 `{local}` 计 captured)→候选 = 恰一处 ST 且 ST 前紧邻 CONST(池值 int/float/bool/str)+ slot≥nParams + 无其他写 + 未捕获 + ST 的窄型规格 c=0 + ST 非跳转目标 + **ST 支配全部 LD(CFG BFS 可证,屏蔽 ST 仍可达任一 LD 即放弃)**→LD→CONST(spanIdx 继承,无删除/无新增池)。收益 = 下游 fold 成链(`let a=2;let b=a+3` → CONST 5)。
  - **放弃锚(四锚有判别性 §106 回归 + 两条结构性防御)**:SET 重赋值(v106.2)/**ADDI**(v106.6——若漏:`let mut i=0` 的 LD 被传→`i<2` 折常量→死循环;BINSETI/BINSET2 复合赋值由套件他节覆盖)/闭包捕获(v106.3)/窄型归一 ST(c≠0,可 throw M4002;v106.8 panic 两态逐字)/**容器**(v106.5 Vec——`x[0]=99` 不发射 SET(SETINDEX 原地变异),规则 1 抓不住,靠类型白名单;v106.10 补 Map 池污染锚;结构体/枚举池常量经 checker 不可构造)/**结构性防御(当前不可达)**:形参槽(v106.4 恒真锚登记)/多重 ST/ST 不支配(nParams 缺失同)/ST 作为跳转目标(审查实证承重、高频命中;v106.11 快速锚)。
  - **值语义裁决**:只传标量+str(deepCopy 对 int/float/bool/str 原样返回同一对象,LD→CONST 恒等保持);容器需池不可变/所有权分析才能传,登记不做。
  - **实测**:**§106 v106.1 形态 12→10(−16.7%)/opt_gate cp1 形态 14→12(−14.3%)/cp2 22→16(−27.3%)/hello 28→25(−10.7%,`let name="世界"` 传播后插值变全字面量段由 P4.b 折叠)/混合矩阵 52→40(−23.1%);放弃锚三态全等。
  - **§105 两处校准(理由化)**:v105.4/v105.7 原用 `let n=7`/`let a=false` 测守卫——constProp 使其成常量属预期收益,改用调用结果(seven()/idb)保持不可传播,黄金不变。
  - **§106 11 check;1586 项 0 失败;opt_gate 374 断言;fuzz 三种子 0 分歧。**

### v0.95.0(2026-11-20)

- **O1b 通用窥孔(peepholePass;零新语言面;测试 §105 9 check)**:
  - **实现(src/opt.js +99)**:管线序 fold→prune→thread→dce→peephole(fixpoint 上限 10 不变);复用 rebuild 删除/替换与跳转重映射、spanIdx 原样继承(CONCAT 折叠结果继承 CONCAT span)。
  - **做**:①纯值语句 `[CONST|LD][POP]` 双删——CONST/LD 无 deepCopy/无计费/无 panic,且守卫"POP 是跳转目标"(`a && b;` 假标签形态)不删除;②全字面量 CONCAT 折叠为单 CONST(OP.CONCAT 插值不计 --max-alloc 已核实,结果串与运行时 displayStr 逐段拼接一致);含表达式段一律不动。
  - **不做(逐项登记)**:冗余 LD+ST(实际形态 LD;SET——SET 携带窄型归一 M4002 与 deepCopy 计费,同槽 LD;ST 语料零出现)/DUP+ST(let 发射无 DUP;DUP 只在 ensures/return resultSlot 与 match 宗量载荷关键)/`!`+JUMPFALSE 反转(无 JUMPTRUE opcode,O1 不新增)/相邻 CONST(随 POP 消除整体删)。
  - **实测**:§104 死分支形态 18→14(−22.2%)、纯值语句 18→14(−22.2%)、全字面量 CONCAT 14→8(−42.9%)、CONCAT 值语句循环 −16.7%;panic 值语句 `1/0;`/`1%0;` 两态 101 逐字保留(负向锚);bench 语料结构性无靶点 Δ0 如实。
  - **§105 9 check;1575 项 0 失败;opt_gate 291 断言;fuzz 0 分歧。**

### v0.94.0(2026-11-20)

- **O1 字节码优化管线(首批:常量折叠 / 分支裁剪 / 跳转线程 / DCE;零新语言面;三 pass 作为单一提交单元——fixpoint 顺序耦合 fold→prune→dce + 共用 rebuild/span 基础设施,拆分会产不可独立编译中间态;架构师裁决已登记 plan §4.16.5)**:编译期在字节码上做语义保持优化,默认开启,`--no-opt` / `MING_NO_OPT=1` 关闭(`run/test/build/tools` 同口径;优化开关进构建键与工具 AOT 缓存键,两态不互相假命中)。**审查修复**:浮点常量 AOT wire 无损修复(`-0.0/±Infinity/NaN/1.0e308*10/const 浮点表达式/1.0e400` 经 `ming build` 后 dist 与源码运行逐字一致;f32 位宽随 wire 保留;`validateArtifact` 拒绝 null/非法 float wire)——见 §19 工具链条目与 docs/opt-baseline.md;字符串 `+` 不折叠(运行时字符串 `+`(OP.BIN)计入 `--max-alloc`,OP.CONCAT 插值不计费;折叠会破坏三腿一致);DCE 补 JUMP 终结可达性(break/continue/常量假分支后的死代码真删除)。

### v0.93.0(2026-11-20)

- **T5.1 跨语言基准对比(纯测量/文档;零语义改动)**:
  - **采集 harness**:`tests/bench_vs/run.mjs`(零依赖)+ 27 程序(Ming 8/JS 6/Python 6/C 7);7 任务(fib24/循环累加/HOF 链/词频/10MB JSON/1k 文件扫描/启动时间)× 同机同任务 min-of-5(预热 1);任务 1–6 程序内自测口径(排除解释器启动)、启动项整进程墙钟;**语义等价四语言实证**(fib=46368/累加和/HOF/词频/文件/JSON token 全一致;mulberry32 同源序列)。
  - **报告**:`docs/bench-vs-baselines.md`(10 节):赢——循环累加快 Python 6.5×、fib ≈ Python 持平(0.94×,wasm 数值热点同档)、启动 ≈ Node(+9.7%);**输(同权重标注)**——HOF 慢 Node 31×/Python 7.1×、词频慢 Node 21×/Python 14×、fib 慢 Node 11×、JSON 慢 Node 5.9×/Python 2.4×;cc 资格面 7 项中 5 项 N/A(逐项实测拒绝原因入表);汇总:**性能在北星 CLI 安全工具场景不构成主要障碍,主要代价在容器/闭包/哈希密集纯计算段**;不确定项如实列出禁外推。
  - **口径声明**:Python 3.10.11(plan 写 3.12,偏差如实);C 腿 HOF=循环等价、JSON N/A(零依赖);内存列缺失理由(Windows resource 不可用);±20% 显著标注规则沿 T1 判据。
  - **复现**:`node tests/bench_vs/run.mjs --write`;独立复跑 35/36 腿 min 差 ≤15%(超阈项 wordfreq/js 亚毫秒噪声,如实登记)。
- 无语义改动;1551 项 0 失败不变。

### v0.92.0(2026-11-20)

- **T5.2 C 后端 I/O 面(cbackend.js +98/−6;C 指纹零变化——v58.11 BASE_C_SHA 双向 worktree 复核;独立审查 REQUEST_CHANGES——M1 f64 负零三腿分歧(-0.0:tree/VM 0.0 vs cc -0.0,ming_float_str 负零检测空体死代码)已修(归一 +0.0 对齐 JS toFixed,§103.9 三腿锁定;m2 main→i64 块尾退出码 wrapper 丢弃返回值恒 0 已修(return ming_main(),§103.10 exit 3 三腿一致;两者均 pre-existing,v0.92 插值/块尾解锁面使其可见);m1 矩阵/GUIDE 覆盖声明同步;m3 Map.delete 插值段误导性拒绝登记 #76;m4 bench WARN 口径缺口登记 O1 前补)修复后通过**):
  - **print 插值串放行**(emitPrintInterp/collectDisplaySegs/evalDisplaySeg):段类型 str/i64/u64/f64/bool 逐段 printf 与 tree/VM displayStr 逐字节;**先全段求值入临时再统一输出**——求值序保真(效应段先于输出);嵌套插值展平;str(...) 内建段。
  - **函数体块尾表达式放行**(emitBlock opts.isBody):非空返回 → `return <尾表达式>;`;unit 函数体尾仅 Call 形态(求值后丢弃);**契约+块尾并用具名拒绝**(防静默跳过块尾 ensures)。语句位块尾维持具名拒绝(消息逐字)。
  - **验收**:hello/fib/插值段四类型 fixture/块尾三形态 fixture 三腿(tree/vm --no-wasm/cc 实跑)逐字节一致;wordcount 三缺口(to_lower/split C4、for 迭代 Call、Map.values+lambda)如实具名拒绝,wc_lite 子集(Map 迭代+插值)三腿逐字;debug 段/print-Vec 拒绝回归。
  - **一处必要重校准(登记)**:v40 断言 `print("x=\{1}")` cc 拒绝 → 正向(该形态即本次解锁面;cc=run 逐字),注释登记理由;非指纹变化。
  - **§103 10 check(含 §103.9 负零/§103.10 退出码——审查 M1/m2 回归锚);1551 项 0 失败**(1541+8+2)。
- **§4.16 O0 优化观测面(只观测零语义;插桩统计)**:
  - **O0.1 统计面**:`MING_STATS=1` → stderr 一行 JSON `{instr,steps,deepCopy,alloc,concat,callMethod}`;deepCopy 计数器(interp.js 入口,双引擎共用)/steps(VM 既有)/alloc(VM allocMeter)/CONCAT·CALLMETHOD case 臂计数;无 env 零输出零开销;wasm 真实执行段不计入(如实标注)。
  - **O0.2 bench 扩面**:新增 5 项(拷贝密集/Map 更新/HOF 链/字符串构造/闭包调用,全部确定性;5 项 cc 不资格原因逐项实测入注释);基线 --write-baseline 刷新(11 项);WARN 如实记录(瞬时 cc 方差,稳态 0)。
  - **O0.3 闸门骨架**:`tests/opt_gate.mjs` 7 程序 × 44 断言全绿(三腿 stdout 逐字 + 精确期望 + 带不带 MING_STATS 复核 + cc 腿);`docs/opt-baseline.md` 21 行优化前基线(v0.91.0 锚)。**O2 靶点实证**:拷贝密集 vm deepCopy 270 万次/10 万迭代(~27/迭代);字符串构造 alloc 计费 1 亿单位(O(n²) 口径)。
  - fuzz seed 44044 ×15 分歧 0(插桩不改行为)。

### v0.91.0(2026-11-20)

- **工程收口(纯工具/文档面;零语义改动;零新增 M 码)**:
  - **T4.1 套件超时/隔离**:spawn 面全盘点(186 处)——无界 spawn 全部补界(coverage.mjs 语法检查 + 独立审查揪出的 11 处残留:git show/ls-tree、gcc --version ×7、taskkill ×2,各 15s);新增 spawnT 统一出口(默认 120s,超时杀进程树 taskkill/kill(-pid) + timedOut 标记,runMing 透传);102 处分节计时(`§NN x.xs` + 总耗时);**挂起未复现**(2026-11-19 一次 26 分钟挂起,同日 3 次干净运行正常;异步面 serve/echo harness 均已有界——逐点核实,18461 端口在套件与 net_e2e 中不存在);§101 机制自测 2 check(必超时探针 2s 被杀记失败且套件继续 + 正常子进程对照)。
  - **T4.3 支持矩阵**:`tests/support_matrix/run.mjs` 21 形态 × 5 后端(tree/VM-only/VM+wasm/cc/AOT)= 105 格(✅55/⛔具名拒绝25/☠️panic25/↩️AOT 具名回退源码6),期望钉死在 harness EXP 表——期望≠实际 exit 1;`docs/support-matrix.md` 由 harness `--write` 生成(人只读);cc 腿本机参与(15 格 C1 具名拒绝 + 2 格检查器拒绝(17 M3049/18 M3051) + 4 格真执行含 panic 形态);全矩阵约 19s。
  - **T4.4 文档数字校验**:`tests/docs_check.mjs` 5 项 14 断言(版本三处/README 三语最新版本/自举工具数/能力矩阵 42✅10🟡3❌/历史表首行);**首跑即抓 HEAD 预存漂移**——三语 README"状态表·当前版本"停在 v0.89.0(v0.90 发布漏更),已修复;测试总数不校验(需跑全量,头注声明边界)。
  - **CI**:新增 docs-and-matrix job(ubuntu+Node20,timeout 20min,两步 docs_check+矩阵;仅官方 action);v53.20 校准理由化——`uses:` 精确计数 6 改官方白名单(actions/*)+ 新 job 两步在位断言(零第三方依赖原意保留)。
  - **§101 2 check;1541 项 0 失败;fuzz 三种子 ×40 0 分歧**。

### v0.90.0(2026-11-19)

- **引擎一致性第三波(预存分歧清账;零新增 M 码;无新语言面;数字占位待架构师回填)**:
  - **#73 AOT struct 相等分歧修复**:valueEquals 同类型判定——跨构造点 `S{a:1} == S{a:1}` 在 AOT 产物曾恒 false(tree/VM/nowasm 为 true;独立基线审计 31 探针纯净副本逐字实锤),修复后三腿+AOT 逐字一致;**artifact wire 不变**。
  - **tree ctor 作值对齐 VM**:`let c = E.A; c(250)` 等形态 tree 曾 M4001 panic(exit 101)vs VM/nowasm 输出 250——修复后三腿一致(基线审计实锤)。
  - **BIND 归一 panic 位置列统一**:绑定归一 M4002 的 panic 位置列 tree 向 VM 对齐(3:5→3:9),统一 PIdent 口径;i32/u8 形态同族(p2c/b7 基线实锤)。
  - **u64 字面量消息未达活复现登记关闭**(架构师 15 探针 + 实现 q1–q24 四腿全部统一;§100 v100.9–v100.13 锁定统一行为)。
  - 独立审查 REQUEST_CHANGES（1 MAJOR——VM ctor 分发缺深拷贝：callValue/CALLMETHOD 两处裸引用传 constructVariant，同表达式后置变异形态静默双引擎值分歧——修复 = vm.js 两处 args.map(deepCopy) 对齐 MAKEENUM 先例 + §100 v100.14/15 回归锚（构造点快照 1/2/2、2/3 三腿逐字）；NOTE-1/2 登记 #74/#75、NOTE-3 v100.9 措辞收窄）修复后通过。
  - **§100 13 check;1537 项 0 失败;fuzz 三种子 ×40 0 分歧;proof_fuzz 0 误报**。

### v0.89.0(2026-11-19)

- **窄型归一同族收口(v0.88 审查+A 报告登记的同族缺口;零新增 M 码;双引擎对称)**:
  - **Map 值位(第五同族缺口)**:规格树扩展 `{kt,vt}`——MapLit/let 归一递归 + map 值打 `__valTy`(set/下标写归一依据);键位归一实际空转(键为 number 原语,守门在 checker 越界键字面量 M3002——审查 m2 注释口径修正);**登记取舍:kt-only 资格排除保留**(声明含可归一位即排除的单一口径,审查 m2)。
  - **lambda 返回位(双通道正交)**:① checker checkLambda 统一回写 `e.narrowRetSpec`/`e.narrowParamTypes`(checker 类型,避免 interp→checker 循环导入) → tree callClosure 返回规格链(`__retSpec` → narrowRetSpec → fnType.ret 死代码第三位保留) → VM compileLambda lamNarrowSpecs.ret → callCompiled RET 归一;② **值标签打标**:normBindValue 新 `{fn:{ret}}` 分支——闭包值经 fn(ret 窄) 形参规格归一时挂 `__retSpec`(deepCopy 保留);**通道正交性边界**(审查 n2):通道①独立面在 checker 合法程序内不可达(泛型 tvar 保险+纵深防御),VM 不消费 __retSpec(callCompiled 只读 narrowSpecs.ret)——双引擎一致的口径如实登记。
  - **enum payload(def 驱动)**:构造位归一——tree constructVariant 按 `def.variants[tag]` 逐位(rtypes 优先/AST 回退/泛型 null);VM compiler enumSpecV 全部 6 发射点附 normSpecs → MAKEENUM 逐位归一;artifact enumspec wire 增 normSpecs(缺省不挂,旧产物逐字节兼容);match 绑定值标签存活链闭合。
  - **推断型静默面 M1a/M1b(值标签驱动)**:M1a = bindPattern PIdent 无 spec 且初值窄标签(bits<64) → 值标签登记 env.tys(PTuple 递归;**M1a 机制钉死**:绑定侧标签存活 g4a3,静默面唯一在 plain 重赋值 ST 无规格——审查/基线双确认);M1b = `uniformNarrowSpec`(全部元素同一窄标签才打标)tree VecLit/MapLit + VM MAKEVEC/MAKEMAP → push/set 归一通道接通。**fuzz 对推断面结构性失明**(审查 M1b 登记:ninfer 形态只用同标签元素)——本版以 §98/§99 定向断言补覆盖,不以 0 分歧背书。
  - **独立审查 APPROVE-with-minor(0 BLOCKER;2 MAJOR 均预存登记级——M1 tree ctor 作值 M4001 vs VM 分歧/M2 绑定归一 panic 位置列分歧,实测归属 HEAD,登记 §4.13.7)**;MINOR m1(M1b 混合标签残留面登记)/m2(Map 键位注释口径修正+kt-only 取舍登记)/m3(typeHasNormSpec 已实现从遗留清单删除+plan M1b 示例补 mut 勘误)/m4(Option·Result 可达性比登记窄——需活复现再立项)/m5(补 v99.17 混合标签现状锚+v99.18 i16 跨窄型泛化锚)全落实。**登记不预支**:Option/Result 泛型载荷位(需 {opt}/{res} 规格,下一缺口)/窄键位无标注字面量 M3002 预存/w3 strict fallback 预存/Map 归一 perf。
  - **§99 18 check;1524 项 0 失败;fuzz 三种子(44044/777/20261)×40 0 分歧(C 腿 10/5/6,wasm 真实执行 17/19/21);proof_fuzz 100 例 0 误报(反例 18/18)**。

### v0.88.0(2026-11-19)

- **窄型注解遗留边界四项归一扩展(plan §4.13.7;规格树声明驱动;零新增 M 码)**:
  - **规格树**(declaredSpecOfTyAst/declaredSpecOfPatAst/declaredSpecOfTy/declaredSpecOfStructDef 单一事实来源 + specEq 幂等):叶 `{bits,signed}`/Vec `{el}`/元组 `{ts}`/struct `{fields}`;normBindValue 递归归一 + 值打标(`__elemTy`/`__spec`)。
  - **四边界**(双引擎对称,静默回绕→M4002 三腿逐字):① struct ctor 归一+字段写(tree evalStructLit/assignTo Field vs VM MAKESTRUCT/SETFIELD);② Vec 标注初始化/push/insert/extend/元素写(`__elemTy`);③ 无标注 lambda 形参(checkLambda 统一回写 `e.narrowParamTypes` → compiler narrowSpecs → 双引擎——**偏差登记:合同写规格树,实现回写 checker 类型避免 interp→checker 循环导入,规格树由引擎侧 declaredSpecOfTy 构建**);④ 元组模式绑定+重赋值(bindPattern 逐槽 + VM BIND specarr)。
  - **AOT 兼容方案 a(序列化扩展)**:artifact wire `normSpec` 字段 + validateArtifact ST/SET c 界检查(审查 m1 补 BIND c);旧产物兼容实测;dist 界内逐字+溢出 M4002 exit 101。
  - **wasm 资格面扩展**:declHasNarrowLet 匹配 `Vec[窄]`/元组标注 let(两副本);实测定案 struct ctor/struct·Vec·元组形参/Vec 返回本就不 eligible(控制组证实);Vec[i64] 控制组保持 eligible。
  - **基线审计(Agent B 独立,纯净副本 16 探针×三腿逐字 0 分歧)**:标签位驱动异质面——(a) 静默面 = plain 字面量通道四形态;(b) 已 panic 面 = 后缀/as 通道。**fuzz 探测器**:5 窄型 shape(nlet/nvec/nstruct/ntuple/nlambda,wide 族 ~35% 槽位),突变实验(git worktree 单点回退 tree 归一)实证抓分歧——审查核心实验通过。
  - **审查 APPROVE-with-minor(差分探测器有效性实验通过;2 放行条件落实)**:M1a/M1b 推断型静默面登记(plan §4.13.7 第 6/7 项——fuzz 对该面结构性失明,不得以 0 分歧背书)+ **#73 预存 AOT struct 相等分歧登记**(poolAdd structspec 不去重→跨构造点 dist 恒 false,git worktree 实锤归属 HEAD)+ m1 BIND c 界检查/m2 fields 双拷贝注记/m3 缓存 depth 注记/m5 fuzz check-valid 门候选。**遗留登记**:Map 值位(第五同族缺口)/lambda 返回位/enum payload/嵌套 struct AST 侧/PWild——下一切片候选。
  - **§98 18 check;1506 项 0 失败;fuzz 三种子(44044/777/20261)×40 0 分歧(C 腿 6/4/7,wasm 真实执行 15/13/19);proof_fuzz 100 例 0 误报(反例 18/18)**。

### v0.87.0(2026-11-19)

- **ADR-009 S2:Slice[u8] 只读视图 + 窄型注解宽度归一(plan §4.13.5;零破坏窗口,全 additive)**:
  - **Slice[u8] 只读视图(ADR-009 §2.2)**:`v.view(start, len)`——仅**非 mut** `Vec[u8]` 绑定 Ident 接收者;越界/负参 → M4003 视图变体三引擎逐字;方法面白名单 len/get/at;**块内线性**——return/容器载荷/传参/再绑定/lambda 块尾与捕获 → **M3051[slice-escape]**(新码三处登记);运行时零拷贝(base/a 同一性白盒+10M 元素毫秒级);wasm 具名不资格、cc C1 现状面;证明面接入延后(如实登记)。
  - **窄型注解宽度归一(v0.85 审查 M1 预存语义缺口收口)**:let/重赋值/传参/返回四边界按声明类型重标 `V.int`(tree 五边界 + VM ST/SET 规格 c 操作数/RET/帧建立**双引擎对称**)——`let a: i32 = 2147483647; a + 1i32` 从静默 2147483648 收敛为 M4002;`as` 截断链不受影响;**wasm 窄型 let 门禁**(analyze() declHasNarrowLet 具名条款 + compiler clone 纵深防御——归一后 wasm 执行窄型算术即三腿分歧,门槛关闭);零校准审计(全仓无断言锁定旧静默行为;锚点 v91.9/v92.x/v93.x 逐字存活)。
  - **闭包捕获归一(审查 MAJOR-2 追踪修复)**:三层断裂逐一闭合——snapshotEnv 补拷 tys、deepCopy closure 分支保留 tys(此前 let 绑定深拷贝丢规格)、compileLambda 捕获槽规格透传 + SET capture 归一——闭包内窄型重赋值/算术三腿 M4002 逐字(v97.13)。
  - **独立审查 REQUEST_CHANGES(2 MAJOR——lambda 块尾视图逃逸漏网/闭包捕获归一丢失,均定向修复;事故复核通过:tests/run.mjs 截断恢复真实、26 行纯新增、§96 无损)修复后通过;MINOR 全落实(lambda 门禁 v96.17/Slice == 静态拒绝 v96.18/捕获归一 v97.13/声明注释口径/内化条款)**。
  - **§96 18 check + §97 14 check;1488 项 0 失败;fuzz 双种子(44044/777)×40 0 分歧;proof_fuzz 100 例 0 误报(反例 18/18)**。M3051 三处登记;ADR-009 §7 维护者复核位(S2 已交付,S3/S4 维持门槛)。

### v0.86.0(2026-11-19)

- **ADR-009 S1:最小流式 `read_bytes_range`(docs/adr-009-streaming-slice.md 落盘后第一片;零新增 M 码)**:
  - **`std.fs.read_bytes_range(path: str, start: i64, len: i64) -> Result[Untrusted[Vec[u8]], str]`**(效果 fs):范围读/短读截断合法/负参与 `start >= 文件大小` Err/`len=0` Ok(空,短路不触盘——校验优先级负参→8MB→len=0→open→start 序,§95 v95.6/v95.14 锁定);**单次 8MB 上限保留、总量由用户循环分段**(ROSSUM 形态:30 帧缓冲 = 循环分段);计费按实际返回字节数(`--max-alloc`,M4011 不被 Err 吞);同源同污(第三载体既有面,净化器族不扩);仅大小可 stat 的普通文件(FIFO/procfs 不适用,定位读边界);tree/VM 共享实现,wasm strict none,cc C1 拒绝面不变。
  - **>8MB 核心宣称的机器证明(审查 MAJOR-1)**:§95 v95.13——12MB+123 文件两段读(8MB+余量)经 write_bytes 落盘拼接**逐字节等于源**;v95.15 尾部短读计费按实读(请求 100 实读 10:--max-alloc 10 放行/9 M4011);§95 合计 **15 check**。
  - **文档诚实性修正(审查 MINOR-3/4 核实)**:`read_file` 本无 8MB 上限(仅 read_bytes=文件大小上限 / write·append_bytes=单次写入量上限);内存诚实注记(`Vec[u8]` 逐字节装箱,6.3MB 帧约 780MB 工作集——分段读限制单次读取量非法常驻内存,大帧须逐帧消费);随机访问口径校正("无常驻句柄/seek 的 Reader 抽象、无 mmap");来源全景表/能力行补 `fs.read_bytes_range`(第三载体同源同污,9 → 12 源)。
  - **ADR-009 复核位**:§7 维护者复核(12 项清单;S1 先行,否决仅回退 S1);S2 Slice[u8] 待 S1 交付后确认(v0.87+);S3 带长度 Ptr/S4 unsafe(cond) 维持门槛。
  - **独立审查 REQUEST_CHANGES(1 MAJOR——缺 >8MB 文件证明;实现面零代码缺陷)修复后通过**:MAJOR-1 补 v95.13 + MINOR 全落实(len=0 优先级写入 ADR/GUIDE/来源全景两处/内存与措辞校正/短读计费断言/8MB 边界 v95.14)。
  - **§95 15 check;1456 项 0 失败;fuzz 双种子(44044/777)×40 0 分歧;proof_fuzz 100 例 0 误报(反例 18/18)**。

### v0.85.0(2026-11-18)

- **窄型算术一致性收口 + AI 协作面第三波裁量(plan §4.13.5;零新增 M 码)**:
  - **intBin 窄型 fits 门(v0.84 审查登记 ①;语义变更=理由化收敛)**:`+`/`*` number 快路径条件补 `!fits(r,bits,signed)`、`/` 精确商后补 fits——**运行时携带窄 bits 的值**(后缀字面量/`as`/`to_*`)溢出从静默回绕收敛为 M4002(`127i8+1i8`、`i32::MIN/-1`、`u32` 溢出等三腿首行逐字);`%` 恒在界内不动;`-` 沿 v0.56 A2 既有门;VM 经共享 intBin 单点覆盖;零校准审计(全仓无断言锁定静默结果,examples/tools 全绿)。**表述边界如实限定(审查 M1 登记)**:注解不产生窄型运行时值——`let a: i32 = 2147483647; a + 1i32` 仍静默(预存缺陷,plan §4.13.7 登记,v0.86+ 候选;修法=绑定/返回/传参按声明类型归一)。
  - **M3013 无损拓宽 fix 族(AI 快照 §6.4 唯一数据支撑族)**:宽侧 i64、窄侧 bits≤32 的 Ident/整数字面量包 `(x as i64)`(+ - * / 两变体 + 关系比较 M3008 混宽面;u64 混算/复杂表达式/位移/按位/%/== 不发射);字面量渲染值忠实(`0xFFi32`→`(255 as i64)`);f-probe 应用后 0 error;镜像分支(宽左窄右)锁定;**已知边界**:处方入窄结果上下文可能新报 M3002(精确类型面接住,v93.23 记录锁定)。
  - **VM ADDI 两件(v0.84 审查登记 ②/③)**:① >2^53 合法 i64 和不再假报 M4002——isSafeInteger 失败回落 BigInt 精确重算(`x += 1` @2^53-1 三腿 9007199254740992);② `-=` 溢出消息按增量符号选模板(`整数-溢出:a - 1`,与 tree panicOverflow 逐字;i8/i32/i64/u 全宽);ADDI 仅由 ±1 发射(compiler.js:542 复核)。
  - **独立审查 APPROVE-with-minor(0 BLOCKER;1 预存 MAJOR 登记+表述收窄,3 MINOR/5 NOTE 全落实——镜像分支正例 v93.22/窄上下文记录 v93.23/负字面量头注/§94 位置锁/两处注释)**。
  - **§93 23 check + §94 13 check;1441 项 0 失败;fuzz 双种子(44044/777)×40 0 分歧;proof_fuzz 100 例 0 误报(反例 18/18)**。

### v0.84.0(2026-11-18)

- **观测与诚实性复批(v0.83 后基线刷新;纯测量/文档为主,零新增 M 码)**:
  - **coverage v0.84 复测**:纯净副本插桩全量 1398 项全绿(14.7 分钟)——**95.0% 行 / 90.3% 函数**(v0.72: 94.8%/89.7%),vm.js 99.0% 行/76.2% 函数;死导入 `vec_get_i64/f64/str` **裁决不删**(导入表只追加不插删纪律,注释标记 dead registration)+ 2 个 compat panic 导入登记(旧 AOT 兼容保留)。
  - **bench 第 6 项「契约 invariant 字段遍历」**(moltbook Starfish 开放测量缺口):4 字段 `invariant a+b+c+d>=0` vs 无 invariant 对照,300k 次退出——4 字段/单字段 **vm 1.65x、tree 2.08x(亚线性)**,占循环墙钟 28.8%/29.2%;基线刷新(--write-baseline,WARN 0)。
  - **AI 修正回路快照复测(§6,为 v0.85 选族供数据)**:24 形态按 v0.66 §1 重建(语料入库 `tests/ai_loop_corpus/` 35 文件——数据链可复跑,审查 NOTE-1);**捕获 21/23=91.3% 不变;级联 1.75→1.29(最大 4x→2x);fix 发射 6 族/10 条=32.3%;误导 7 种/9 实例→0(f-probe 10/10 无新错误)**。v0.85 数据结论:fix 面仅 M3013 有据,重心转 LSP 第二切片。
  - **fits number 路径 bits=32 修复(v0.83 审查 M1)**:`1 << (bits-1)` → `2 ** (bits-1)`——bits=32 时旧式得 -2147483648 致区间检查恒 false:① `int.to_i32()` 恒 None(预存 bug,修复后 Some/None 正常);② **VM ADDI 对任意 i32 `x += 1` 假报 M4002**(tree 正常——预存双引擎分歧,同宗收口);③ i32 减法/一元负快路径恢复。**边界如实声明**:本次只覆盖经 fits 门的路径;`+`/`*`/`/` number 快路径无 fits 门(窄型静默溢出——预存缺口,plan §5.1 登记,v0.85 收口候选)。
  - **文档诚实性批**:references.md 5 处过时状态词修正(mask 已否决/契约已交付/污点已交付按类型级/缓存 v0.49/定性行);capabilities 逐行复算 55 行 42✅10🟡3❌ 无变(头注升版);**N-66 实测口径限定**:含 `test` 块程序 `ming build` 回退源码模式(`AOT 序列化:函数 test xx 缺少签名`,dist 含明文源)——GUIDE/README 表述与实测一致。wasm 死导入注释。
  - **独立审查 REQUEST_CHANGES(2 MAJOR 表述/登记面;代码实现面零缺陷)修复后通过**:MAJOR-1 窄型 `+/*//` 快路径无 fits 门(静默溢出违约——表述修正+登记)/MAJOR-2 VM ADDI >2^53 合法 i64 和假报 M4002(tree 正确——新登记)/MAJOR-3 ADDI `-=` 越界消息分歧(i8/i32/i64 全宽)+ MINOR 全落实(快路径断言 v92.7/references 措辞/口径句)。**三项窄型算术登记转 v0.85 收口**。
  - **§92 7 check;1405 项 0 失败;fuzz 双种子(44044/777)×40 0 分歧;proof_fuzz 100 例 0 误报(反例 18/18)**。

### v0.83.0(2026-11-18)

- **引擎一致性收尾(plan §4.13.4 P1.1;无新语言面;零新增 M 码——M4004/M4002/M4003/M4001 复用)**:
  - **M4004 消息四引擎统一(N-65.4 同族终章)**:wasm 导入表尾部追加 `panic_m4004_op(a,kind,spanIdx)`(TI+18,DEFINED_BASE +19;泛化 `panic_m4004` 索引 2 保留旧 AOT 兼容)——除零/取模零 4 发射点全切换;宿主模板对齐 interp.js:386/392/423/429 逐字;**kind 0/1=i64、2/3=u64**(u64 经 BigInt.asUintN 重解释——合同原文 0/1 未含 u64 编码,按 panic_m4002_op signedness kind 先例扩展,独立审查 N1 裁决成立);cc 4 个 PZ 位去 `ctx.specific` 门(main/eligible 同模板,旗标废除零消费点)——**除零/取模零 × i64/u64 × main/eligible 四引擎首行逐字**(§90 矩阵 9 条)。
  - **#58 cc 残留收口**:vec_set span 语句级 → `target.span`(表达式级,四引擎 4:4 逐字)+ `ming_vec_set` 写 flavor 去"(用 .get(i) 返回 Option)"读后缀(interp.js:889 单一事实;读 flavor ming_vec_get 保持后缀)——零校准(无既有断言锁定旧行为,审查核实)。
  - **#72 缺陷收口(实现 agent 发现,架构师集成修复)**:i32::MIN 取负 tree 曾静默返回 2147483648(number 路径无 fits 门)vs VM/wasm M4002——双引擎语义分歧违反硬规则 1。修复 = interp.js number 路径补 `signed && !fits` 门(覆盖 i8/i16/i32 全部窄型 signed 取负;unsigned 一元负号类型层 M3008 拒绝无分歧面)+ vm.js UN negSlow 补 spanOf(VM `<unknown>` 位置缺口);v91.9 锁定三腿 M4002 首行逐字(位置 2:72;cc C1 拒绝该形态如实注记)。
  - **取负 tree 位置缺口收口(§4.12.6 登记,v0.81 §87"将来修复零校准"承诺兑现)**:negSlow 补 span 参数(全部 3 调用点接线,消息逐字不变)——四腿位置 1:30 逐字,§87 neg 断言解锁。
  - **LSP 占位符泄漏过滤(v0.80 审查 NOTE-2)**:`use x as ` 回落通用列表经 useImportsOf 登记占位符为本地模块——completionFor 出口过滤 `mingLspPlaceholder` 前缀(HEAD 泄漏 1 条 → 0 条;parseForCompletion 占位修复机制不动)。
  - **卫生件**:N-60.1 四位点(syncSpawnAll/exitSyncScope/syncJoin/syncJoinDetailed)terminate 先于熔断 + try/finally 收割(观察面 M4012/M4010/消息/退出码逐字不变;子 panic 传播尾部泄漏同闭);N-61.2 tryWasm 解包前 clone entry/sig(实落在 compiler.js——登记位置笔误,架构师复核偏差成立;checker 原始 sig 零污染双路径白盒锁定)。
  - **校准**:v87.22(导入表末位随 TI+18 追加位移——倒数第二 + v90.16 承接)/v87 neg 断言解锁(修复零校准承诺)/v58.11 C 指纹三校(c18cc21f…→d60e3c89…,#58 SET 后缀去除合法语义统一)/v91.9 行号(审查 B1:2:72 修正)。**独立审查 REQUEST_CHANGES(1 BLOCKER——v91.9 断言行号,实现面零问题)修复后通过**;审查 M1 登记 fits bits=32 number 路径 `1<<31` 怪癖(to_i32 恒 None,良性慢路——v0.84 候选)、M2 修正 §90 REJECT 配方登记措辞。
  - **§90 16 check + §91 9 check;1375 项 0 失败;fuzz 双种子(44044/777)×40 0 分歧(C 腿 6/10,wasm 真实执行 20×2);proof_fuzz 100 例 0 误报(反例 18/18)**。

### v0.82.0(2026-11-18)

- **污点 v1.3 窗口——argv/响应头/metadata 三族翻转(ADR-008 清单 12 项全落地;破坏性 minor 一次到位不留 clean 旁路;零新增 M 码——M3049/M3050/M3023 复用)**:
  - **argv 载体**:`fn main` 形参必须 `Vec[Untrusted[str]]`(元素级,list_dir 先例;净声明 `Vec[str]` → M3049 恰一条——extern 返回强制先例;uniform 对模块级 fn main 生效,嵌套 fn 不误伤);消费惯用法 = 路径位 `sanitize_cli_path` / 数值位 `parse_i64` / 内容位保污透传;REPL/`ming test` 空参。
  - **响应头第四载体**:`http_request_opts` 第二元 → `Untrusted[Map[str,str]]`(键值同污——头名由对端控制,键净方案 ADR-008 §2.2 否决归档);投影表 `len`/`is_empty`/`get`(净键)→`Option[Untrusted[str]]`/`has`(净键)→bool/`keys`/`values`→`Vec[Untrusted[str]]`,mut 面(set/delete/clear/clone/items)**M3050 只读全拒**;**实现偏差登记:ADR 写 contains_key,语言内净值谓词名为 `has`——同槽同名先例**;请求侧 headers sink 不变。
  - **fs.metadata**:`Result[Untrusted[Json], str]`(Json 载体投影表直接适用)。
  - **引擎面零新机制**:Untrusted[Map] 形参经 v0.61 顶层解包(与净 Map 同形);**Vec[Untrusted[str]] 形参维持顶层不解包**(vi64 句柄槽 = v80.17(a) 形态——元素级解包实测会翻 strict 语义,已回滚并注释定案);cc main 带参 C1 拒绝既有口径;管线核验全过(serve worker 无 argv/spawn 构造净值/eval 内层空参/`ming test` 不调 main)。
  - **迁移 20 位**(ADR 计 16 过时——xnsni/xnopen v0.81 落地 +2、net_e2e 2 位漏计):14 工具签名翻转 + args 消费面逐位处置(路径位 sanitize_cli_path/数值位 parse_i64/内容位保污透传);tests 4 位 + **net_e2e parse_i64 端口惯用法**(URL 含 `//` 内部空段不可 sanitize——污点在数值校验上终结,净部件重组);12+2 工具良性路径冒烟逐字节(§89)。**edit.ming 内容位缺陷**(集成期套件暴露):文本位误 sanitize 拒真实换行 → esc 改污进污出(`chars` 保污 + `starts_with` 净 bool 分类 + `mark("")` 初始化 + 拼接传播),v45.1 黄金恢复逐字。
  - **M3049/M3050/M3023 口径**:M3049 新增 main 签名发射点 + remedy 载体感知扩 Map(无净化器——投影表只读消费或改声明第四载体);M3050 载体白名单 {str, Json, Vec[u8]} → **+Map[str,str]**,CODE_HINTS 补投影表;M3023 消息翻转 `Vec[Untrusted[str]]`(tree/VM 双腿逐字)。
  - **独立审查 APPROVE-with-minor(0 BLOCKER/0 MAJOR;2 MINOR 全落实;8 项架构师登记全收口——含 AGENTS.md 工具签名模板更新)**。**§88 17 check + §89 23 check;1373 项 0 失败;fuzz 双种子(44044/777)×40 0 分歧;proof_fuzz 100 例 0 误报(反例 18/18)**。

### v0.81.0(2026-11-18)

- **引擎一致性小项清账(plan §4.12 P1;零新增 M 码;无新语言面)**:
  - **M4002 消息四引擎统一(N-65.4 收口,分支 a)**:wasm 溢出检查经新导入 `panic_m4002_op(a,b,op,kind,spanIdx)`(TI+17 **尾部追加**,导入 79→80;泛化导入 `panic_m4002` 索引 1 **保留**——旧 AOT 产物按名解析逐字兼容,v87.22 白盒锁定)携带操作数穿越导入边界,宿主按 tree/VM 同款模板组消息(6 种 kind:intBinSlow 双目 i64/i64u/除法溢出/移位越界 ×2/negSlow;u64 `BigInt.asUintN` 重解释);架构师顺带收口 **cc eligible 泛化残留**(cbackend.js ctx.specific 门拆除)+ 修正 **cc main 除法溢出预存偏差**(tree 专属模板 `整数除法溢出:a / b`,无"超出范围"后缀)——**M4002 四引擎首行逐字一致**(18 形态矩阵 × 四腿实测)。**校准理由化**:v63.37(wasm 泛化锁定行翻转——统一后必然)/v39 fn-ovf(fullLine 恢复 true——cc 收口后恢复首行全等硬门槛)/v58.11(C 渲染指纹 c62b5c0d…→c18cc21f…——eligible 溢出检查从静态 ming_panic 变动态 fprintf,语义统一合法后果;markers 与 cc==VM 两断言不受影响)。
  - **tree ContSig/BrkSig 纵深防御(v0.79 审查 NOTE-1)**:interp.js `brkContGuard`——lambda/本地函数调用帧边界捕获穿透信号 → 具名 M4001 内部错误(与 compiler.js v0.79 具名 CompileError 同模式;checker 已拦,纯防御不可达;白盒 v86.1–3 锁定)。
  - **json_query C0 序列化收敛(v0.77 登记转修复)**:工具重建路径补 27 条 C0 replace × json_escape/json_escape_u 两函数(与引擎 jsonWrite/JSON.stringify 转义逐字节对齐;`\b \t \n \f \r` 短形态 + `\uXXXX` 小写补零;DEL 同口径原样透出);v0.77"语言面无码点途径"登记结论修正(replace 字面量枚举即可复刻,无需码点算术);良性路径 10 条查询逐字节零回归;**孤立代理对分歧登记**(`\ud800`:引擎输出 ASCII 转义 vs 工具输出 U+FFFD 替换字节——语言面 bytes 不可区分,工具内不可修)。
  - **登记不预支**:M4004 除零/取模零 eligible 泛化分叉(同族,统一时两模板都要做)/取负溢出 tree 位置缺口(negSlow 无 span)/Vec 下标复合赋值 VM 1 列差(预存)/wasm.js 头注"仅签名 i64"漂移更正(u64 自 v0.15 起 eligible)。**§86 11 条 + §87 22 条;1333 项 0 失败;fuzz 双种子(44044/777)×40 0 分歧;proof_fuzz 100 例 0 误报(反例 18/18)**。独立审查 APPROVE-with-minor(0 BLOCKER/0 MAJOR;4 MINOR 全落实——行号引用改函数名锚/emitPanicOp 槽位合同措辞修正/M4004 登记补取模零/DEL 测试锁定)。

### v0.80.0(2026-11-18)

- **AI 协作面第二波——fix 结构化处方扩面 + LSP 多文件补全第一切片(plan §4.12.5 立项;无新语言面;零新增 M 码——复用既有码面;快照数据驱动 docs/ai-loop-snapshot.md)**:
  - **fix 处方扩面(发射族 4 → 9)**:M3015/M3006/M3004/M3008/M3012 五族新增结构化 fix(守卫面与 M3006 类型变化说明见 §8 处方段;M3015 与消息后缀单一来源 `methodNearFix` 防 f03 式漂移;M3004 函数边界标记 fnSeq/ctx.fnId 覆盖 checkFnBody/checkLocalFnBody/checkTest/checkLambda 四入口含 impl 方法)。每族 f-probe(程序化应用 → 复检 0 error)+ 守卫负例(宁缺毋滥)。
  - **LSP 多文件补全第一切片(保守原则不变)**:本地 use 导入成员补全(v0.58 machinery 补测锁定)/`use ` 行上下文补全(此前回落通用列表 = 错补,现仅 `std.<mod>` 全名 + 本地同目录模块名,按名排序)/std as 别名成员补全验证(既有面补测)。详见 §19 `ming lsp` 行。
  - **既有测试零校准**:v70.8 断言重校准系 e14 语料 `let c = 1; c = 2;` 的 M3004 新 fix 为真实根因合法处方(v0.76 先例同型理由化;独立审查 NOTE-1 复核 = 诚实不掩盖);其余既有断言逐字存活。**独立审查 REQUEST_CHANGES(1 MAJOR + 3 MINOR)修复后通过**:MAJOR-1 M3008 整值浮点 fix 值不等价(`"c"+100.0` 曾发射 `str(100)`——应用后输出 "100" 与源 "100.0" 不等价;修复 = 替换文本补 `.0` + v84.26 双锚定);MINOR readdir 排序/负例补全 3 条(v84.23–25)/分节标记补齐。
  - **§84 26 条 + §85 9 条;1300 项 0 失败;fuzz seed 44044×40 0 分歧(C 腿 6,wasm 真实执行 20);proof_fuzz 100 例 0 误报(反例 18/18)**。

### v0.79.0(2026-11-17)

- **健壮性补刀第三刀——缺陷 #71 修复:lambda 体内 continue/break checker 漏洞(plan §5.1 #71,v0.78 同族发现登记 v0.79 候选首位;无新语言面;零新增 M 码——M3010/M3011 复用)**:lambda 体 = 新函数边界,体内 continue/break 不穿透(与本地函数/普通函数一致——v0.59 先例口径)。**修复**:① checker.js checkLambda ctx2 重置 `inLoop: false`——lambda 内无循环的 continue/break → M3010/M3011("break 只能出现在循环内"/"continue 只能出现在循环内",消息逐字);lambda 内自带 for/while/loop 则 inLoop 正常置位(内部循环内 continue 合法,只作用 lambda 内循环) ② compiler.js 防御分支 `if (!bctx)` 由裸 POP 改具名 `CompileError`(纵深防御——checker 已拦,不应到达;白盒实测具名输出) + compileLambda 子状态不携带 breakCtx/matchTemps 显式化注释。**修复前三态**:check exit 0(过拦)/tree exit 0 吞迭代(ContSig 穿透 lambda 调用帧)/VM exit 2 内部错误(裸 POP 弹穿共享栈)——修复后 check 层拦截,无运行形态。**§82 8 条目 9 check**:v82.1(+b) 语料拒绝逐字/裸 break/自带循环合法(三引擎)/HOF 通道正例/嵌套 lambda 归属/顶层裸 continue 零校准/纵深防御白盒/v60.48 形态零校准。**零校准**:git archive HEAD 对照 8 语料——#71 家族外诊断逐字不变。全量 **1260 项 0 失败**;fuzz seed 44044×25 0 分歧(集成门槛双种子 ×40 待架构师复核回填)。
-
### v0.78.0(2026-11-17)

- **健壮性补刀第二刀——缺陷 #70 修复:VM for 内 match 臂 continue 双引擎分歧崩溃(plan §5.1 缺陷 #70,v0.77 迁移期发现并登记 v0.78 候选首位;无新语言面)**:
  - **缺陷形态(P1,双引擎分歧 + 崩溃)**:for 循环体内 match 臂中的 `continue` → VM 引擎 `内部错误: TypeError: iter.next is not a function` 进程崩溃;tree 引擎同程序正常(v0.76 src 两版本一致复现;v0.77 自举工具迁移已全部避开该形态改嵌套 if,不影响 v0.77 交付)。
  - **根因与修复(实测定案)**:根因 = match 宗量在整个臂体执行期间留在操作数栈上（compileExpr Match 压栈后贯穿臂体，parsePostfix 重入于 parsePrimary 计数递减后），Break/Continue 的 JUMP 不清理栈上活临时——for 崩溃（ITERNEXT peek 到宗量，vm.js:853 TypeError）/while 每轮泄漏/break 静默泄漏三形态；修复 = 纯编译器层——compileStmt Break/Continue 发射前置 POP × popN（st.matchTemps − breakCtx 快照，只弹循环登记后新开的宗量层）+ compileExpr Match st.matchTemps 词法计数 + For/While/WhileLet/Loop 四循环点 breakCtx 快照；**无 match 形态字节码与 v0.77 逐字节相同**（既有测试零校准关键）；vm.js/interp.js 零改动；wasm 资格不变（含 match 恒不 eligible）、cc 发射期诚实拒绝面无错值。
  - **GUIDE §8 补句**:match 臂内 `break`/`continue` 的编译口径说明(实装口径 = 作用于最近外层循环,臂内与臂外写法语义一致;VM 修复后 tree/VM 逐字对齐)。
  - 测试:分节专项与全量计数 **TODO 占位(待集成回填——由 tests agent 决定)**;fuzz/proof_fuzz 结论 TODO 占位(待集成回填)。

### v0.77.0(2026-11-17)

- **v1.2 内容源扩面(fs/net/proc 污点来源 + 污值代数 + 两域接缝,ADR-007 清单 14 项全部采纳默认立场;安全能力版,零新增 M 码——M3049/M3050 复用)**:
  - **来源必污一次到位(清单 1/2/3,签名翻转不留 clean 变体)**:`fs.read_file → Result[Untrusted[str], str]`、`fs.read_bytes → Result[Untrusted[Vec[u8]], str]`(**第三载体**——载体白名单 {str, Json} 扩入 Vec[u8],操作面 = `len`/`is_empty`;元素消费面 re/bin/crypto 维持净槽 M3049,无字节洗白旁路)、`fs.list_dir → Result[Vec[Untrusted[str]], str]`(路径类,机械净化器 sanitize_cli_path 直接适用)、`proc.exec` stdout/stderr → `Untrusted[str]`(**唯一双向点**:cmd/args 反向 = 命令注入 sink,污值 → M3049;sync.spawn 同口径——任务返回白名单扩入污载体 wireableRetType)、`net.http_*` 响应 body → `Untrusted[str]`(请求侧 url/method/headers/body 全净槽——headers 污值 = 头注入面;URL 拼污已被洗白禁面拦截);env/stdin(read_line)/extern/serve 不动(清单 9,v0.61/v0.68 交付)。**argv 载体 defer v1.3**(清单 13——main 签名翻转独立迁移面,一版一主题);**assume_clean 逃逸舱不做**(清单 12——处理能力由代数承担);`io.read_to_end` 于 v0.77 审查 M1 补裁翻转 → `Untrusted[str]`(与 read_line 同源同污;当前口径见 §18 std.io)。
  - **污值代数(清单 4,THE CRUX——没有保污纯函数集,文件内容在语言里不可处理)**:`Untrusted[str]` 操作面从 5 方法扩为 **28 方法代数**(clean 13:parse_i64/parse_f64/char_len/byte_len/is_empty/starts_with/ends_with/contains/is_alpha/is_digit/is_space/is_upper/is_lower——标量/布尔净,污点在计数与谓词上终结;keep 10:trim/trim_start/trim_end/to_upper/to_lower/replace/repeat/slice_chars/pad_left/pad_right——str→str 输出保污;keepVec 2:chars/split——`Vec[Untrusted[str]]` 载荷精确保污,v0.61"字符重组旁路"由载荷保污关闭;keepOpt 1:get;keepBytes 2:bytes/to_bytes——与 read_bytes 第三载体对称);规则 = 无效果 str 纯函数在污接收者上输出保污,逐函数裁决表落 checker `UNTRUSTED_STR_ALGEBRA`(单一事实来源);**`+` 拼接传播**(实现期微调 ①:污+净→污,v0.61 的 M3008 拦截面后移到消费 sink)+ **净目标 `+=` 污值 → M3049**(微调 ②,洗白旁路闭合)。
  - **两域接缝闭合(清单 5)**:`json.parse` 载体感知——污 str 实参 → `Result[Untrusted[Json], str]`(投影表 v0.68 全套消费面直接适用),净 str → 净 Json 逐字不变;与 stringify 拒绝对称,**读侧污进污出、写侧整体出口闭合**,v0.68 登记的接缝就此关闭;污内容 → eval 的窗口随之机械关闭(清单 11 零新机制——wasm tryWasm 解包/C mingTyNum/eval sink 全走 v0.61 已验证机制,回归核验)。
  - **出向透传(清单 6 + 实现期裁决)**:新增参数类别"出向透传位"(污值合法流出的存储/纯计算槽,机制与 sink 槽同源)——`fs.write_file/append_file` 内容、`fs.write_bytes/append_bytes` 数据(**污值合法写盘**,存储不是边界穿越,不造 write_raw 变体);实现期发现 echo 型工具的回显子命令在标污后无净出口 → **print/print_raw/eprint 内容参数开出向透传位**(架构师裁决,ADR-007 §8.1——stdout/stderr 是 CLI 工具的存储面;`Untrusted[str]` 载体合法回显,Untrusted[Json] 等维持 M3049 先投影;debug()/插值/as/str() 维持禁面);`std.str.index_of(hay, needle) -> Option[i64]` 新函数(字符下标口径含增补平面,与 slice_chars 同口径;hay 载体感知/needle 净槽——代数最小集的定位原语)。
  - **净化器族不扩**(清单 10,ADR-004 §4.4 四条理由第三次适用):文本内容无机械净化定义,路径类 sanitize_cli_path/sanitize_path 照用(工具迁移中用于 list_dir 条目与聚合键——CLI 匹配/比较串授权位)。
  - **迁移面(tools/examples/examples 由本 agent,tests 归 tests agent)**:**12 自举工具 23 源/汇位**——内容处理型 mingkit/edit/json_query/log_analyzer/wc(污值代数保污链 + 回显透传;wc 词计数 re.split→等价 is_space 扫描、todo_scan re.is_match→逐 contains 固定串等价改写、json_query 非字符串叶子按 jsonWrite 紧凑形态重建:投影 + 保污拼接 + 键净槽转义 + 数值 parse/stringify 往返)、路径处理型 tree/find_files/batch_rename/file_organizer/todo_scan/diaghot(list_dir 条目 sanitize_cli_path 显式 Err 处理)、进程型 engdiff/diaghot(exec stdout 保污链;engdiff Err 载荷污 stderr 保污传播);**验收 = 良性路径逐字节不变**(v0.61 口径):12 工具 52 命令冒烟基线(git archive HEAD 副本采集)对照 **155/156 文件逐字节一致 + 1(仅 ENOENT 系统消息嵌入的根路径绝对路径差,消息同构)**;examples fs_demo 1 位(插值污条目 → 拼接透传)逐字节对照一致;unstr_demo/serve_demo 零改动 check 绿。
  - **文档**:GUIDE §18 std.unstr 污点节重写(来源全景表 9 源 + 污值代数 28 方法表 + 出向透传三类 + exec 双向 + extern 注记 + 迁移惯例)、§18 std.str(index_of)/std.io(read_to_end 登记)/std.json(parse 载体分派+接缝闭合)/std.fs/net(签名表翻转+示例同步)、eval 节泄漏窗口表述更新;docs/capabilities.md 污点行未覆盖清单消项;docs/diagnostics.md M3049/M3050 口径同步。
  - 测试:§80 源/汇位与代数专项 **TODO 占位(待集成回填——条数与全量总数由 tests agent 决定)**;fuzz/proof_fuzz 结论 TODO 占位(待集成回填)。

### v0.76.0(2026-11-17)

- **健壮性补刀 + fix 处方扩面(v0.75 RED FLAG 登记项兑现;无新语言面;零新增 M 码——复用既有码面)**:
  - **第五崩面收口——call-arg(调用实参)嵌套纳入守卫**:调用实参嵌套此前不在 v0.73 表达式深度守卫(exprDepth 120)覆盖内(v0.75 独立验证登记的第五崩面——Parser.parseAdd/parsePostfix 梯裸 RangeError,pre-existing 两版本一致,五阈值均未覆盖解析期 call-arg 域)——v0.76 纳入守卫,超限报稳定 **M2001"表达式嵌套过深(>120 层)"**口径(parsePostfix 三重入点——实参/下标/postfix 字面量链——计入 exprDepth,阈值 120 复用;合法边界 118 层存活/119 触发;崩点实测 call/index 253、postfix 链 243);收口后本形态 4000 层实测无裸崩。
  - **fix 结构化处方扩面**:M3002(类型不匹配)族新增 fix 处方(沿 M3049 remedy 先例措辞纪律);79 码中发射 fix 的族数从 3 → 4(新增 M3002;M2002 另增 eof 收尾发射点,族数不变)。
  - 测试:全量 **1186** 项 0 失败(基线 1173 + §79 13 条);fuzz seed 44044×25 一致 25/0 分歧、proof_fuzz 模式 1 200 例 0 误报。

### v0.75.0(2026-11-16)

- **健壮性收尾——残留裸栈崩溃面全面清零(§4.10 三任务+合同外 const 域;零新增 M 码,复用 M4005[stack-overflow] 作编译期诊断变体)**:
  - **checker 递归守卫**:checkExpr 入口 try/finally 深度计数(checkDepth)——二元/调用/成员/下标链全兜住(实测崩点最低调用链 814);超限 M4005"表达式嵌套过深(>450 层)"稳定诊断;毒化纪律配套(v0.67 先例)——depthBailed 登记使只读遍历跳过已报告声明,后续语句正常检查零级联。
  - **lexer 插值守卫**:interpDepth 实例计数(scanString→lexInterpExpr→lexToken 递归链)——超限 M4005"插值嵌套过深(>950 层)"。
  - **parseType/parsePattern 守卫**:typeDepth/patDepth 分域计数——"类型嵌套过深(>1450 层)"/"模式嵌套过深(>2000 层)"。
  - **constExprType 守卫(合同外顺带)**:常量链崩点 2200 实测——"常量表达式嵌套过深(>1200 层)"。
  - **阈值全部二分实测校准**(合同拟值被实测修正):checker 450(最低崩点调用链 814,55% 口径)/lexer 950(最浅入口崩点 1762)/type 1450(checker 类型树 2701 是真实约束)/pattern 2000(崩点 3761)/const 1200(崩点 2200);合法面 32 文件最大深度 11(10 倍以上余量)。
  - **顺带(v0.74 审查 NOTE-2)**:`let x = asm {…}` 表达式位 → M2001 专用消息"asm 块仅能作为语句使用(不能作表达式);把 asm 块移到语句位"(不再回落 struct 字面量路径误导);已知代价:名为 asm 的结构体在表达式位的字面量需改名消除歧义(GUIDE §asm 例外登记)。
  - **诚实边界(审查 MINOR-3 登记)**:同一声明内根因之后的检查放弃(诊断缺口)——修复深嵌套后复检可见其余诊断;语句级网无此缺口。
  - **独立审查通过(0 BLOCKER/0 MAJOR)**——4 MINOR 落实(M4005 码表变体登记/mut 形参 out 目标安全超集口径/capabilities 头行/README M2001 族勘误)+ NOTE(崩点数字漂移为直连 API vs 全管线口径差,余量结论不变;"二分到个位"措辞软化为"二分校准");**独立验证四判定全 PASS**(四崩面清零/根因指向含阈值整点/合法面 32 文件逐字节/恢复零残留)。
  - **RED FLAG 登记(v0.76 候选)**:第五面——构造表达式 call-arg 嵌套 `Some(Some(…))` ~240/250 层 Parser.parseAdd/parsePostfix 裸崩(pre-existing 两版本一致,exprDepth 120 罩不到 call-arg 面,五阈值均未覆盖解析期 call-arg 域——独立验证发现)。
  - 测试:§78 共 **9 条**(四崩面稳定诊断逐字/合法面 32 文件/恢复零残留/asm hint/const 边界);全量 **1173 项 0 失败**;fuzz 双种子(44044/777)0 分歧;proof_fuzz 0 误报。

### v0.74.0(2026-11-16)

- **内联汇编——显式能力 `with asm`(北星支柱 2 兑现;ADR-006 12/12 go,2026-11-15 落盘;维护者需求在案;新码 M4017 一处登记)**:
  - **语法(ADR §1 grammar)**:`asm { <模板字面量>+ out("=r", mut 变量)* in("r", 表达式)* clobber("寄存器")* }` 仅语句位;全部 i64;out 必须 mut 变量(缺 mut 关键字=解析层 M2002,非 mut 绑定=M3004);模板/约束/clobber 必须字面量(**注入卫生=解析层强制**,值经 gcc 约束机制传递,无拼接注入面)。
  - **引擎口径**:仅 `ming cc` 真实执行(cbackend 发射 `__asm__ volatile(...)`,C6 旗标 asmEffectsAllowed——C5 同构);tree/VM/wasm → **M4017[asm-cc-only]** panic exit 101 消息逐字(M4016 先例句式;M4017 号段 v0.64 提案否决存档从未发布,复用登记);wasm_status='none' dormant 口径(v72.13 先例);`ming build` 具名回退源码模式;tools AOT probe 排除。
  - **门禁全自动**:M3029 逐层传播/契约内 M3029/serve handler M3002/静态证明面排除(stmtIsLinear 未知语句机制,零改动);lambda 闭包效果传播;REPL 环境 M3029 点名 [asm]。
  - **范围边界(明确不做)**:可执行内存分配与跳转/运行期 gadget 组链(ROP)/块外跳转/多架构模板——内联 asm v1 用途 = 手写指令序列 + 寄存器级进出口(syscall 桩形态限 Linux x86-64 目标,Windows PE 无稳定用户态直接 syscall 面)。
  - **fmt/lsp 配套收口**(审查发现的 P1 数据丢失缺口):fmt.js 补 case 'AsmBlock'(修复前 fmt --write 把 asm 块静默替换为占位注释——代码丢失;修复后三态实测+§77.16 锁定);lsp.js visitBlock 补 AsmBlock 分支(定义跳转下钻 ins 表达式)。
  - 测试:§77 共 **28 条 check 位点**(cc 正例 rdtsc 单调/bswap 确定性往返/三引擎 M4017 逐字/M3029 传播/契约内/serve M3002/out·in 类型矩阵/模板注入拒绝/wasm none dormant/build 回退/tools 回归/lea 双 in 值正确性/fuzz 回归/REPL M3029/MING_CC 无效口径/**v77.16 fmt 幂等三态**/**v77.17 lsp 定义跳转**——23 条运行时断言+fmt/lsp 位点);全量 **1164 项 0 失败**;fuzz 双种子(44044/777)0 分歧;proof_fuzz 60 例 0 误报。

### v0.73.0(2026-11-15)

- **技术债与观测收口(§4.9 三任务;无新语言面;零新增 M 码)**:
  - **解析深嵌套守卫(§5.1 NOTE 收口)**:表达式递归深度计数器(exprDepth)+ 四挂点 try/finally 进出配对(parsePrimary 主闸 + 一元链/else-if 链/裸块三个直接自递归补挂——纯下降途中无表达式叶子,只挂主闸会先裸崩);超限 bail M2001"表达式嵌套过深(>120 层);提示:拆分嵌套结构或引入中间绑定"——**裸 JS 栈崩溃(实测崩点 lambda ~221/括号 ~234/if-expr ~291,语句级 3000 层不崩——NOTE 原表述修正为表达式形态)变为可消费稳定诊断**;阈值 120 = 二分实测校准(合同拟 300 落在崩区内,agent 实测修正架构师参数);合法面 10 倍余量(examples+tools 最大深度 12);开销实测 0.5%;恢复路径计数零残留(finally 配对);域外具名登记:parseType/parsePattern 深嵌套崩点深一个量级本版不挂;compiler.js 不同崩(实测解析器是全管线第一个崩点,下游耐受 ≥230–285)。**审查补笔(登记)**:残留裸崩面完整清单——链式 AST(成员/下标/二元/调用 ≥~3000)为 checker 侧裸崩(合法表达式,parser 循环构建不崩);lexer 插值嵌套 ~2974。**跨机口径**:守卫阈值 120 按本机(Node v24/win32)实测,其他环境不承诺守卫先于裸崩。**§5.1 NOTE"极端嵌套裸栈溢出"就此收口**(表达式域;类型/模式域维持登记)。
  - **coverage 基线复测刷新(N-57.2 收口)**:`git archive HEAD` 纯净副本插桩复跑——**94.8% 行 / 89.7% 函数**(旧基线 94.0%/88.7%;分母 +228 行/+17 函数全落在 checker/interp/parser/repl/diag——与 v0.66–72 主题交叉印证);parser.js 98.8% 行(v0.70 扩面下反升);repl.js 函数 100%;vm.js 74.2%(72/97,旧口径 65.9% 为 v0.60 时点);docs/coverage-baseline.md 新增 v0.72 快照段+偏差注记+vm.js 短板分析。**vm.js 补测裁决**:可补 3 项已补(map_set_f64/map_set_str wasm 覆盖 + fromArtifact 进程内直调——后者实测发现 tools 缓存命中走 toolArtifactToPrebuilt 不经 fromArtifact,bin/ming.js:970 注释失准已登记;真实调用方 = dist launcher 副本,coverage 不可见);18 个具名不补(资格面语义工作)、3 个死导入登记(vec_get_i64/f64/str,残留清理另行裁决)、2 个防御分支不可达。
  - **GUIDE 交叉引用补全(§4.3.8 收口)**:15 行"> 参见:"共 29 引用,全部核对有效(脚本对照实际标题清单);**顺手修正 3 处历史漂移引用**(L56 §16→§19 工具链/L714 §19→§18 std.net/L1050 §16/§19→§18 std.json·std.net);README 既有引用抽查 6 条全效。
  - **checker 拆分维持 defer**、**ADR-006 内容源扩面不做**(理由见 plan §4.9.2——反猜测性投入)。
  - 测试:§76 共 **9 条**(守卫双形态/合法面/恢复零残留/examples 冒烟/同型递归三挂点/wasm map_set 两覆盖/fromArtifact 进程内直调/**v76.9 嵌套插值跨实例守卫**);全量 **1141 项 0 失败**;fuzz 三种子(44044/777)0 分歧;proof_fuzz 100 例 0 误报。

### v0.72.0(2026-11-15)

- **诊断质量补刀小批(v0.71 审查 2 MINOR 收口;无新语言面;零新增 M 码)**:
  - **if 分支混型 M3049 对称化**:checkIf 仿 match 双向接入——if 分支混型位接 untrustedMismatchDiag(then/else 两向),分支类型不一致且含污点时不再维持 M3002(v0.71 登记的与 match 不对称点 checker.js:5122),改报 M3049[untrusted-mismatch] 统一净化 hint;直传位/双侧污诊断逐字不变。
  - **M3049 remedy 分流(复合载体净化文案精确化)**:直传位(载体直入 sink)remedy 文案逐字不变;复合载体位(嵌套污点/容器载荷)remedy 改中性措辞——去掉"整体改声明"的误导(复合污点无法靠改单个声明净化,须经投影收窄 + 净化族处理),只改提示文案,码与位置不变。
  - **与 v0.71 的关系**:本版 = v0.71 独立审查登记的 2 MINOR 登记级收口——诊断校准弧线(v0.67 协议校准 → v0.70 parser 级联 → v0.71 残留收口 → v0.72 对称化补刀)彻底关闭。
  - 测试:§75 共 **8 项**(条数已收口;if 混型 M3049 对称/remedy 文案分流/直传逐字锁定);全量 **1132 项 0 失败**;fuzz 双种子 0 分歧。

### v0.70.0(2026-11-15)

- **诊断校准二期:#63 parser 级联雪崩抑制(无新语言面;零新增 M 码)**:
  - **根因**:语句层恢复 `recover(false)` 的停机表含 `test`——它不是语句关键字,是顶层项关键字;语句失败原停机表在同位停住 → 强进 1 token → `ident {` 被误解析为结构体字面量 → 级联雪崩(走查记录 #63 的 11x 级联形态同源)。
  - **改动**:语句层恢复改**深度感知 panic-mode 恢复**——`{}` 深度跟踪,失败语句的 `{...}` 区域整体吞掉;`;` 仅深度 0 停机;`}` 深度 0 返回不消费、交还块循环;语句停机表**移除 `test`**;parseBlock/parseProgram 的 catch 强进路径修复(recover 未前进时强进后继续 recover 到下一语句边界)。
  - **效果**:1 根因 → 1 条诊断——锚定语料实测基线 4 条 → 目标 1 条;错误 fix"建议加冒号"随结构体字面量误解析路径消失;顶层级联("顶层不能写 let…"误导)消除。
  - **诚实边界**:panic-mode 恢复会把失败语句之后到下一个 `;`/语句关键字之间的**语句一并吞掉**(程序反正编译失败,诊断正确性优先于语句 salvage)——**被吞区域内的诊断不报(包括其中的真实错误)**——这是 panic-mode 的固有代价(对照:基线对这些错误给的是误导性"顶层"框架+错误 fix,误导比静默更伤 AI 修正回路;独立验证 YELLOW 裁决 2026-11-15:语句级 salvage 精化——深度 0 `id(` 停机启发式——登记 v0.71 候选不预支;基线漏报的真实"块未闭合"M2002 本版修复后反而被报出);顶层 recover 行为不变;M2001/M2002 码与消息文本不变,首条 M2001 的指向性保留。
  - **与 v0.67 的关系**:v0.67 收 checker 层毒化收敛,本版收 parser 层级联——诊断校准二期收口。
  - **独立审查(2026-11-15)**:**1 MAJOR 修复后通过**——valBrace 计数器可被污染(负数路径:值构造内嵌套块失败时内层 recover 先结清、外层构造循环仍 `--` → -1 使 `depth>0`/`depth===0` 停机分支全失效;陈旧正值路径:顶层 const 初始化器失败走 recover(true) 不清账 → 残余 +1 污染后续语句层),两种污染都会**吞掉后续根因诊断**(探针 p21/p24 实证,s1 压力 599 条复利)→ 修复 = `Math.max(0, valBrace)` 钳 + 撤回仅登记仍在时执行 + recover(true) 入口清账;修复后 p21/p24 根因恢复、s1 400 条复利消除;**残留 1 条有界伪诊断**("嵌套块在值构造内失败"形态,根治需构造级登记所有权——登记 v0.71 候选不预支);终止性/契约前瞻交互/既有断言零校准/硬规则全部核实通过;NOTE 两版本一致的预存极端嵌套裸栈溢出登记 backlog。
  - 测试:§73 共 **12 项**(#63 parser 恢复专项:锚定语料恰 1 条/长体不放大/关键字语句恢复/struct literal 整句吞/未闭合块/顶层 recover 回归锁/`5 6` 毒化不劣化/嵌套失败/深度守卫双形态/--json 协议);**独立验证(只读 agent)**:10 语料改前基线 44 条(级联比 4.4x,纯净性经 git archive HEAD 副本逐字节复核)→ 改后 18 条(1.8x),根因 10/10 逐字保留、干净形态(unclosed/multi/nestedif)逐字节不变、语料级 RED FLAG 0;全量 **1103 项 0 失败**(既有断言零校准——无断言依赖旧级联行为);fuzz 种子 44044 count 25 分歧 0。

### v0.69.0(2026-11-15)

- **eval——运行时编译执行(显式能力 `with eval`,第 12 个效果门禁面;ADR-005 12/12 裁决 go,2026-11-15;零新增 M 码)**:
  - **签名**:裸 builtin `eval(src: str) -> Result[str, str]`,效果 `eval`(与 print 同调用形态,无 use 前缀);调用方必须声明 `with eval`(M3029 逐层传播),M3030 效果列表/契约纯性/wasm 资格闸自动覆盖。
  - **四裁决**(ADR-005 §2):① 显式能力——动态执行的事实写在签名里,不是逃逸舱口;② 独立编译单元——全部 M 检查在内层原档执行零降级(诊断 `file='<eval>'`),编译失败 N 条诊断 / 运行时失败单条合成诊断,**Err 载荷恒为 `--json` 协议同构 JSON 字符串**(内层诊断码不降级;内层 panic/熔断不穿透边界,外层存活),内层缺 main → Err 含 M3023;③ 污点 sink——`Untrusted[str]` 实参 → M3049,**v1 无授权净化器**,"标污外部输入(env/stdin/extern)永不动态执行";fs/net/proc 内容源 v1 不标污 = 既有泄漏窗口(v0.61 登记);④ 热重载不进 v1、不预留语法面、不写占位,真实需求出现时另 ADR。
  - **内层恒 tree 裁决微调(2026-11-15)**:原"恒 VM(VMInterp)"立场在实现期废弃,改恒 **tree 参考实现**(sync 子解释器先例同款——效果 builtin 内子执行同构;理由:interp.js→vm.js ESM 循环导入 + tree 失败模式只剩 panic/熔断两类,Err 化干净完整);"恒 VM"的实质承诺保留——内层永不 wasm/cc 加速、无引擎旗标、per-call 无缓存、动态性非性能,内层性能 = tree 级。
  - **配额与部署(诚实登记)**:内层全量继承 `--max-steps`/`--max-alloc`/`--max-ms`,**按调用重置——循环内 eval 的总预算按调用次数放大**(§18 eval 节 ⚠️ 窗口登记);per-call 编译无缓存(高频循环不适用);`ming build` 遇 `with eval` 显式回退源码模式(部署形态 = 源码 + Node);`ming cc` 发射期显式拒绝;嵌套 eval 允许。
  - **白名单拒绝**:serve handler 内 eval → M3002(handler 效果白名单 8 不含 eval——常驻网络面默认拒绝动态执行);契约内 eval → M3029。
  - **fuzz 合同不含 eval**:差分模糊器不生成 `with eval` 程序,eval 语义由专项测试锁定(与资格面具名回落同款诚实口径)。
  - **#65 文档化处置(同日独立裁决,ADR-005 §9;行为变更否决、采文档化方案)**:serve 绑定失败返回 Err,**是否致命由调用方决定**;main 返回 i64 时该值即进程退出码(实测 `return 3` → exit 3)——§19 std.net 节登记运维惯用法(`Err(e) => { eprint(...); return 1; }`,"服务没起来"退出码非零),serve 示例 main 同步为惯用法形态;**examples/serve_demo.ming 新增**(echo 服务示范:投影 + 净化 + respond 形态 + #65 惯用法,顺带兑现 N-64 serve 示例缺口);理由(退出码通道已存在/语言无法机械判定 Err 被吞/一版一主题)见 docs/adr-005-eval.md §9。
  - **文档**:GUIDE §14 效果清单 +eval、§18 新增 eval 小节(签名/四裁决/Err 载荷形态/Ok 无值交换/配额窗口/per-call 无缓存/引擎与部署/嵌套/白名单拒绝/fuzz 口径/安全事实)、§19 std.net 节退出码惯用法、头部版本串;docs/design.md §6.4 状态行、docs/capabilities.md eval 行 ❌→🟡(热重载仍 ❌ 不排期)。
  - **独立审查(2026-11-15)**:2 MAJOR 修复后通过,0 BLOCKER——**MAJOR-1 eval 链式自递归逃逸 Err 化边界**(每层内层是新 Interp 实例,JS 栈耗尽 RangeError 穿透 → CLI 兜底 exit 101,违背"内层失败是外层的值")→ 双防线修复:evalDepth 经 Interp 构造选项跨层累积,**>64 层 → Err 化 M4005("eval 嵌套过深";深度确定性化,与机器栈大小无关——无守卫时 RangeError 在 ~400 层才发生,输出依赖环境不可复现)** + RangeError 兜底仅最外层 eval 边界转 Err;**MAJOR-2 "外部输入永不动态执行"表述过宽**(M3049 只拦标污窄源,fs/net/proc 内容源 v1 不标污 = v0.61 既有泄漏窗口,read_file 内容可零诊断直入 eval——实测)→ 四处文档收窄为"标污外部输入(env/stdin/extern)永不动态执行";MINOR-1 内层 std.sync.spawn 不可用登记(worker 需真实入口文件,'<eval>' 无磁盘文件 → join 恒 Err);MINOR-2 补测 §72.18–20;NOTE Ok 载荷含内层 eprint(capture 混收,sync 同款)措辞校准。审查确认面零发现:sink 无绕过(eval 不可作值 M3001/闭包与 fn 值调用命中/深污点 M3049/模块级 fn eval 遮蔽用户 fn 赢)、Err 化 10 形态三引擎逐字、零新增 M 码、wasm.js/vm.js/cbackend.js/artifact.js 零改动。理由全文见 docs/adr-005-eval.md §9.1。
  - 测试:§72 共 **20 项**(eval 专项——正例/编译失败 Err 化/内层 panic 不穿透/M3029 传播/契约内 M3029/M3049 sink/handler 内 M3002/build·cc·wasm 三段式拒绝(v72.13 strict 三态 'none' 口径:eligible=0 → wasm_status none,v53.4 先例)/配额继承/嵌套 eval/**v72.18 嵌套 64 层守卫/v72.19 M3022 Err 化/v72.20 熔断 M4011·M4012 同通道+eprint 口径**);全量 **1091 项 0 失败**;fuzz 双种子(44044/20261)0 分歧;proof_fuzz 60 例 0 误报。

### v0.68.0(2026-11-15)

- **Untrusted[Json] 载体解锁(serve 载荷污点标注,ADR-004 14/14 裁决 go;安全能力版;零新增 M 码)**:
  - **接入面改 serve 签名(升 minor,破坏窗口一次用完)**:`serve(port, handler: fn(Untrusted[Json]) -> Json)`——请求载荷 `{method, path, headers, body}` 以 `Untrusted[Json]` **整树递归标注**进入 handler,S10 的人工警告变成 M3049 编译错误;**响应方向 handler 返回 Json 不标**(响应是 Ming 产出,非外部输入),回显透传(`req` 或其子值直接进响应 `Map[str, Json]` 构造)被 **M3049 免费拦截**——echo 合法形态 = 投影 + 净化 + 重建(GUIDE §19 示例)。并行入口 `serve_untrusted` 与出口标注两候选否决归档(一种结构一个语法;签名即全部含义;出口标注无温和形态)。
  - **投影表(接收者 `Untrusted[Json]`,污进污出、载体随投影收窄;GUIDE §16 登记表)**:`get`/`at` → `Option[Untrusted[Json]]`(子树整树污)、`as_str` → `Option[Untrusted[str]]`(**载体收窄,接 v1 str 全套面**——白名单 5 方法 + sanitize 族)、`as_num` → `Option[f64]` / `as_bool` → `Option[bool]`(净值,污点在标量上终结)、`as_arr` → `Option[Vec[Untrusted[Json]]]` / `as_obj` → `Option[Map[str, Untrusted[Json]]]`(容器载荷保污,副本语义不变)、`is_*` / `eq` → `bool` 净值(`eq` 实参净污均可);**表外方法 M3050**。
  - **stringify 拒绝(最小闭环支点)**:`json.stringify(Untrusted[Json])` → **M3049**——Json→str 的唯一整体出口在类型层闭合,污点树无法整体变成字符串流进文件/日志/HTTP 体;污进污出变体 `stringify_untrusted` 登记候选**不预支**(JSON 转义不覆盖内容级注入,标污 stringify 会诱导"标污即安全"错觉)。
  - **`std.unstr.mark_json(Json) -> Untrusted[Json]`**(标脏入口非净化器——测试块与 `unwrap_or` fallback 需要,污点类型不可构造则测试写不出;`mark(str)` 口径不变);**净化器族不扩**(`sanitize_json` 不设——净化器 = 可信根扩权须真实 sink 用例驱动/"净化的 Json"语义不明/投影 + 既有 sanitize 族已是最小闭环/无真实用例,四条理由见 ADR-004 §4.4)。
  - **零新增 M 码**:M3049/M3050 机制载体无关自动覆盖(判定按 `k==='untrusted'` 泛化,发射点全部复用),hint 文本载体感知(str → sanitize 族;Json → `as_str` 投影 + sanitize);docs/diagnostics.md 两条目同步。
  - **wasm/C 零改动**:`Untrusted[Json]` 形参在资格分析前解包为 Json(沿 v0.61 compiler tryWasm 解包先例,`analyze()` 单一事实来源不裂化),与裸 Json 形参同款资格拒绝回落;运行时擦除第三次兑现(handler 收到的值就是 Json,serve 运行面零改动)。
  - **边界与泄漏窗口(诚实清单 5 条,ADR-004 §5;parse 接缝 GUIDE §16/§18 双处登记)**:fs/net/proc 内容源 str 污点 **v1.2 不扩**(净 str 经 `json.parse` → 净 Json 是两域接缝;serve 域内不经 parse,不受影响);JSON stringify 转义不覆盖 HTML 类内容(`<` `>` `&` 与 Unicode 方向符);经净化器的回显不受二次追责(选对净化器 = 审计面责任);响应头位类型层缺口由 accept 层白名单护栏运行时兜底(500 internal_error);ADR 落盘 ≠ 窗口关闭。免费闭合 3 条:panic/错误消息面(禁面 M3050 使污点进不了消息构造)/helper 间接封装(污点是类型事实,无 S9 式扫描面逃逸)/Err 载荷口径沿 v1 不变。
  - **迁移面(升 minor,不做并行入口与过渡警告期)**:examples/tools **0**(go 条件 grep=0 复核存档);tests §66+§68 约 31 处 handler 签名机械迁移;GUIDE serve 示例 1 处(投影 + 净化标准形态)。
  - **条件核销(ADR-004 §8.1,四条件全勾 → go)**:14/14 逐项裁决落盘 + 工具迁移面为零复核存档(examples+tools grep = 0)+ serve 真实服务观察反馈支持 go(handler 消费形态 = method/path 路由 + echo,投影税可承受)+ 破坏窗口落位 v0.68。
  - **文档**:GUIDE §16 投影表 + §18 污点模型/来源/mark_json/净化器族不扩 + §19 serve 签名与安全事实;capabilities 污点行(未覆盖清单移除 `Untrusted[Json]`);diagnostics M3049/M3050 载体感知。
  - 测试:§71 测试(全量数字见 plan 收口回填)。

### v0.67.0(2026-11-15)

- **诊断协议校准(三切口,plan §4.6.7/§4.7.2;AI 修正回路"自信但错误"收口;零新增 M 码)**:
  - **切口 1 毒化收敛(双路径)**:初始化器/match 臂绑定值含未解析名时绑定**毒化 never 收敛**(诊断计数守卫——根因已报才毒化,不吞任何诊断;M3048 先例技术),消除 M3003 先于根因、M3001 假 fix(r→str/e→Ok)、M3002 级联误导;**顺带修复基线双崩溃**(`let x;` → walkLinearBody null.nt TypeError + patternBrief 未导入 ReferenceError)。
  - **切口 2 M3012 语境化**:插值含未解析名/毒化绑定读取时 hint 改中性(指向根因),不再建议"用 debug(x)"(该建议指向不存在的修复路径);真类型错 debug 建议保留(不误伤)。
  - **切口 3 M3015 nearest**:vec/map/str 三主发射点 + 通用接收者,方法拼错时追加"最接近的方法是 X"(levenshtein ≤2,与 M3001 同源口径);opt/res/ptr 小集后置。
  - **顺带 #60/#64(REPL)**:let 行回显"绑定 <名> 仅当前输入生效"(方案 a——顶层 let 非模块项,方案 b 否决);横幅版本读 package.json(单一事实来源,修 v0.65/66 漂移两版复发);GUIDE §19 ming repl 行口径登记。
  - **nearest 排除内置构造器**:Ok/Err/Some/None 不再作为未绑定名建议(向失绑名建议构造器即误导;真实近名保留)。
  - **测试 §70 共 14 项**(毒化正负例/M3012 双形态/M3015 逐字/REPL let 回显/横幅逐字/快照语料固化 e13·e19·e16·e04·e06);**回归 1049 项全绿**;fuzz 双种子 0 分歧;独立审查通过(遮蔽误伤零/毒化零发射/探针栈不串味核实)。
  - 快照复测:**误导 7→1(目标 ≤2)/fix 错误 4→0(目标 ≤1)/级联 3.8→1.4(目标 ≤1.5)**——三判据全达标。

### v0.66.0(2026-11-14)

- **观测与反馈(纯校准版,plan §4.5.3;src 零语义改动,回归计数不变)**:
  - **覆盖率基线 v0.65 全表**:插桩 1035 全绿(10.8 分钟,JSON 4042 个解析失败 0);合计 **94.6% 行(16179/17096)/ 89.2% 函数(1054/1182)**;**vm.js 函数 74.2%(72/97)——跨过 70% 信息线**(43.8→63.8→65.9→74.2 四测;剩余 25 未覆盖 = 23 wasm 宿主导入闭包 + fromArtifact + next,无 opcode);分母 +1163 可覆盖行(plan 估值"约 400 行"实测偏低,如实修正);artifact bad/desc 未覆盖查明为 dist 启动器结构性现象。
  - **bench 基线刷新**:v0.65.0 口径 5 项;**双项 cc/vm 比值跌破 0.8 WARN 阈值**(fib 0.69/循环 0.744)——复测注记落盘 coverage-baseline(逐项偏差含词频比值翻转与 cc +50–75%;机器状态假说交维护者裁决)。
  - **AI 修正回路快照(GO)**:语料 23 错误形态+1 对照;捕获率 21/23=91.3%(2 未捕获均文档化静默+运行时兜底);fix 处方**3 族**(M3029/M2002/M3001——修正第四轮"4 族"预期:M2001 bail 不附加);级联比 1.75(捕获口径;全语料 1.62);**误导 7 种模式/9 实例、fix 错误 4/5 探针变糟**——三最小切口(毒化失绑不发第二处方/nearest 排除内置构造器/M3003 已有 M3001 时不先发);诊断协议校准 = **v0.67 GO**。
  - **真实 serve 服务观察(12.8 分钟有界)**:--max-ms 86400000 越过缺省线;RSS 稳态 92–93MB;硬杀 RST 端口即释放;白名单够用;S11 空体兜底第一手踩中;**serve v1.1 no-go(推迟,有界观察支撑非证明不需要)**;EADDRINUSE Err 逐字实证。
  - **Untrusted[Json] 载荷 ADR-004 落盘**(docs/adr-004-taint-json.md):改 serve 签名(升 minor)/整树递归标注·投影保污(get/at→Option[Untrusted[Json]]、as_str→Option[Untrusted[str]])/stringify 拒绝为闭环支点/净化器族不扩/泄漏窗口 5 条诚实清单/迁移面约 30 处(§66+§68)/14 项评审清单——**实现条件承诺(四条件 go/no-go)**。
  - **usage audit 限制如实登记**:rollout 主会话日志平台轮转不可得,拒绝凑数;待下一版开发会话补跑。
  - moltbook 进度评论 b28bbcac(v0.60–v0.65);观察/快照/ADR 三文档 + 基线两文件,独立审查通过(1 MAJOR bench 注记落盘 + 4 MINOR 全修)。

### v0.65.0(2026-11-14)

- **wasm 守护收口 slice 3(终章,plan §4.5.2;无新语言面)**——v0.63 收窄后的守护具名清单**清零**,五形态真实经 wasm(strict 自造语料 c01–c18 共 18 程序全 exit 0 残留 0;零新增 M 码):
  - **五形态解锁**:
    - **expect(带字面量 msg)**:msg 经 strConsts 表索引穿越导入边界(新导入 `panic_expect(spanIdx, strIdx)`,消息 `expect 失败: <msg>` 与 interp 逐字);变量/插值 msg 仍具名守护。
    - **Map unwrap**:`map_has` 导入先判定(map_get 语义拆分:先 has 后 get),缺键 → panic_m4006(`对 None 调用 unwrap()`);expect(字面量 msg) → panic_expect。
    - **Err unwrap/expect**:Result 改 objTable 句柄表示(Ok/Err 构造器 → `res_new_i64/f64/str`,消费 → `res_unwrap_i64/f64/str`);Err(str/数值标量) 载荷 panic 消息逐字——unwrap `对 Err(<载荷 display>) 调用 unwrap()`、expect `expect 失败: <载荷.v>`(interp.js:3258 口径;expect 的 msg 实参求值后丢弃,副作用保留);容器/结构体/bool 载荷仍具名守护。
    - **Vec[str] 下标读**:`vecstr_get` 导入,宿主界检查(读 flavor 消息 + span,越界 M4003 带 `(用 .get(i) 返回 Option)` 后缀);**元素写登记不做**(具名)。
    - **下标复合赋值 `v[i] += -= *= /= %= &= |= ^=`**:interp assignTo 双重求值口径逐字对齐(base/index 副作用执行两次);f64 限四则(`%=` 具名);**标量 `&= |= ^=` 顺带解锁**(与下标复合赋值同批)。
  - **#59 嵌套直调栈帧兑现(Route E 调用点帧透传)**:`frame_push(fnIdx, spanIdx)`/`frame_pop` 导入对——每调用点配对,正常返回即弹出;panic 穿透时宿主 wasmCallFrames 并入 e.stack——main→f→g 的 wasm stderr 与 tree/VM **逐字**(`at g` 帧回归;§67 v67.20 断言已按新事实翻转);递归正常。**代价如实登记**:wasm 直调 +18%(fib30 167→197ms,stash 对照实测,信息性)。
  - **导入表**:新导入 11 条(TI+6..TI+16,尾部追加既有索引零错位),导入总数 69→80。
  - **守护具名清单清零后余项**(全部 `--strict-wasm` 可见且原因具名,exit 2):unwrap_or/is_some/is_none(shape-eligible 具名回落——修正既往"不 eligible"口径)、expect 非字面量 msg、Result 非标量载荷(容器/结构体/bool)、Vec[str] 元素写(登记不做)、Map 下标复合赋值(通用"赋值目标"守护)、`?` 运算符(不可达)。
  - **遗留如实登记**:M4002 wasm 消息口径 vs tree 逐字分歧(HEAD 预存,非本片引入);Map 下标复合赋值通用守护;frame 透传 +18% 直调开销。
  - **测试 §69**(五形态正例/panic 对齐/strict 存活/#59 嵌套栈帧;全量数字见 plan 收口回填)。

### v0.64.0(2026-11-14)

- **信任边界与诚实失败收口(质量/安全版,plan §4.5.1;零新增 M 码)**——三类"承诺与实现一致"的收口:
  - **#56 AOT artifact 结构校验(S14)**:`validateArtifact` 在 format/version 后校验函数/索引/池/跳转面(functions 非空、mainFnIdx ∈ [0,len)、每指令 op ∈ OP(compiler 单一事实来源)、池下标/函数下标/wasm.eligible 键/跳转目标逐一界检查)——四损坏形态(mainFnIdx 越界/functions=[]/负值/坏 opcode)统一稳定诊断"不是 Ming 字节码产物: <原因>"(exit 1),raw TypeError 消除;21 精确损坏变体 + 33 opcode 全特性探针 + 工具 AOT 缓存自愈兼容。
  - **S9 嵌套 serve 编译期拒绝**:handler 体内 serve → M3002(消息"serve 不能在 handler 内调用(v1 嵌套服务未定义;外层超时硬杀会连带内层服务)",span = 内层 serve 调用)。**两遍式实现**(审查 M1 修复):serveCallNodes 以 checker 真实解析为单一事实来源(解析失败不登记),run 收尾对 handler 体做节点身份扫描——遮蔽 `let net: S` 后 trait 方法调用不误伤;间接封装(helper 内 serve)v1 不扫描,如实登记。
  - **S12 sanitize_cli_path 闸门扩展**:拒绝集 <0x20 → **+DEL(0x7F)/C1(0x80–0x9F)/双向控制符(U+202A–202E)**——实测 RTL 视觉反转显示欺骗关闭;代理对不误拒(😀 Ok);转义确定性 `\uXXXX`。
  - **#57 安全回归批(承诺漂移兑现)**:§68 21 项——四损坏形态统一/M4013[ffi-load-failed] 专项**首破 0 次记录**/NUL 返回黄金(byte_len=2)/S9 三断言/S11 兜底语义/S13 慢连接行为。
  - **#58 mut 写 panic 位置三引擎逐字**:compiler SETINDEX span → target.span(与 interp.js:856 对齐;翻转断言 0);**cc 侧残留登记**(cbackend.js:986 仍语句列 + ming_vec_set 消息带读后缀)。
  - **登记/口径收口**:M5001 补登记 diag.js CODES(manifest.js 实际发射,单一事实来源缺口——第四轮发现);M3012 hint 改现行 ToStr trait 口径(删"计划 v0.2");REPL 横幅对齐 v0.63.0(硬编码+同步注释);S10"handler 载荷全部不可信"/S11 响应兜底语义/S15 strlen 截断语义写入 GUIDE;worker_start_failed 标签拆分(同步异常 → internal_error)。
  - **测试 §68 共 21 项、1016 项全绿**;fuzz 双种子 0 分歧;独立审查通过(遮蔽误伤 M1 修复 + S12 向量补齐 + 残留登记)。

### v0.63.0(2026-11-14)

- **wasm 剩余守护收口 slice 2(plan §4.4.6b;无新语言面)**——v0.59 显式具名的剩余守护补齐,五形态真实经 wasm(strict 新语料抽查 20 程序(G1 自造,非套件)19 存活 1 具名回落;§67 strict 断言 4 项 + 新增 5 项守护断言;AOT 冒烟 `ming build --clean-cache` 通过,dist 运行与 panic 输出正常):
  - **宿主新增 4 导入**(`src/vm.js`):`panic_m4003`(下标读越界,消息带 `(用 .get(i) 返回 Option)` 后缀)/`panic_m4003w`(元素写越界,无后缀)/`panic_m4006`(`对 None 调用 unwrap()`)/`ming_alloc_elem`(数值 VecLit 元素计费 + 线性内存块分配)——panic 消息与 tree/VM 逐字一致。
  - **五形态解锁**:Vec 下标读(线性内存 [len][cap][elems])、mut Vec 元素写(写穿可见)、Option 数值 Vec `X.get(i).unwrap()` 的 None 分支(M4006)、VecLit 数值元素(线性内存构造型 ming_alloc 16+8n,与 v0.23 表示统一;顺带修复 v0.23 旧码 memarg sleb ≥64 编码错误与 ming_alloc 缺 spanIdx 两处缺陷)、f64 复合赋值 `+=/-=/*=//=`(除零 = IEEE ±Inf/NaN,不 panic)。
  - **值语义配套**:VecLit 局部化后 `let w = v`/`w = v` 发射 ming_copy_vec 深拷贝;vec 实参拷贝判定放宽到全部数值 Vec ptr 槽。
  - **计费对齐**:v0.63 起 VecLit 计费 = **n 元素**(`ming_alloc_elem` 新导入,架构裁决;与 interp 分配口径对齐)。
  - **空 Vec 补位**:`let v: Vec[i64] = []` 空 Vec 类型标注构造(typeToNumTy 对语法型 TName 恒 null 的预存缺口,新增 resolveVecAnnTy 仅在 init 推导 null 时补位)。
  - **守护收窄后仍具名**(`--strict-wasm` 可见且原因具名):expect(带 msg)/unwrap_or/is_some/is_none(多数形态函数本就不 eligible;bool 局部+数值返回形态具名回落)、Map unwrap(需 map_has 导入)、Err(Result) unwrap(消息含载荷 display)、Vec[str] 下标读、下标复合赋值 `v[i] += x`、`?` 运算符(不可达,注释登记)。
  - **独立审查修复**:**B1** iscratch 跨表达式复用冲突——嵌套下标读子表达式(`[v[2], v[1], v[0]]` / `w[v[0]] = 9` / `w.get(v[0]).unwrap()`,含双层 `v[v[0]]` 与跨变量 `a[b[0]]`)覆盖外层 base ptr 静默错值 → 下标读/Map 读/VecLit/元素写/unwrap 五处 base ptr 改语句级专属 `tempSlot`(`emitIndexBoundsPanic`/`emitElemLoad` 加 ptrSlot 参数);**M1** `ming_copy_vec` 搬运不计费(charge=false,与 #51 wasmWriteVecNum 同口径"派生拷贝不计费")——修复前 `--max-alloc 5` 下 wasm 多算 16+8n 字节先触 M4011。
  - **已知残留**:wasm→wasm 直调 panic 栈缺内层帧(嵌套调用 main→f→g 的 wasm stderr 缺 `at g` 帧——wasm 内部直调不经 callCompiled,修复需调用点 span 透传,超本片范围;§67 v67.20 按现状断言)。
  - **测试**:§67 测试(全量数字见 plan 收口回填);零新增 M 码。

### v0.62.0(2026-11-14)

- **服务端 v1(条件交付兑现;ADR-001 16/16 裁决后按 §5.2 实现,plan §4.4.6)**——北星支柱 3 的阶段 1(worker-per-connection;阶段 2 async 运行时另 ADR):
  - **`std.net.serve(port, handler) -> Result[i64, str]`**(net 效果):固定绑 **127.0.0.1**(清单 15);accept 线程(node:http)+ **每请求一个隔离子 worker**(复用 syncWorkerCode 管线,capture:true print 捕获丢弃;连接只是传输、按请求分派);并发 worker 上限 **16**、FIFO 等待队列 **256**(到达即拒 503)、请求/响应体 **8MB**、handler 超时 **30s** 固定(terminate 硬杀 → 504)。绑定失败/端口非法 → Err(不 panic);成功后永不返回(v1 无优雅停机,Ok 预留)。
  - **checker 面**(零新增 M 码 = 清单 4):serve 特例(参照 spawn 先例)——M3029 效果强制/M3002 handler 形态与效果白名单(白名单 8 效果 `{io,time,fs,net,env,rand,crypto,proc}`;**sync/unsafe/ffi 编译期拒绝**;闭包/本地函数/变量持函数值/**跨模块引用**拒绝)/M3005 参数个数;handler 形参/返回 Json(载荷键集 `{method,path,headers,body}`/`{status,headers,body}`,键集固定 additive)。
  - **错误响应体统一 `Json{code,message}`**(Content-Type application/json):413 `body_too_large`(handler 不执行)/503 `queue_full`(到达即拒)/500 `handler_panic`(M 码进 message)/504 `timeout`(message 含 M4010)/500 `worker_start_failed`(名额同步释放 + 计入请求计数,清单 16)/500 `response_too_large`(关连接不截断)/500 `internal_error`(响应头含非法字符——拒绝优于截断)/400 `bad_request`(宿主解析层)。**accept 线程三层护栏**(uncaughtException → reportFatal;safeWrite 全写路径包 try + header 键值白名单;主线程 error/exit 监听置致命标记 → 驻留循环 ≤60s 返回 Err)——杜绝"死服务 = 悬挂"(独立审查 B1 实测修复)。
  - **四后端边界(三段式,清单 10)**:tree/VM 真实执行一致(共享 callStd;worker 管线恒 VMInterp,与 spawn §15 先例同口径);wasm 资格永不进入(net 效果,serve 程序 strict 下 wasm_status 具名不误报);`ming cc` 发射期显式拒绝(C1,exit 1)。
  - **运维事实**:`--max-ms` 照常生效——**CLI 缺省 600000ms,长驻服务必须显式调大**;`ming build` 对 net 程序**一律回退源码模式**(http_get 纯客户端程序也回退,conservative——失去无明文源 AOT,运行时行为不变);`ming cc` 拒绝;handler 内 print 不进响应/日志(无访问日志,清单 9)。
  - **顺带修复(wire 共享面潜伏 bug)**:顶层 Json 值经 wire 往返被多包一层 `V.json` 外壳——`spawn`/`join` 的顶层 Json/Vec[Json]/Map[str,Json] 载荷曾报 `j.v.has is not a function`/`v.v is not iterable`(仓库既有测试从未跨任务传过 Json,确系潜伏;serve 请求载荷首触达);修复后 spawn 顶层 Json 三引擎一致,非 Json 载荷 HEAD 逐字不变,fuzz 双种子 0 分歧。
  - **测试 §66 共 22 项 check**(效果强制/handler 三禁与形态/跨模块收紧/回环 GET·POST/panic 500/超时 504/体超限 413/队列满 503/三引擎一致(含 tree 起服)/wasm 资格/cc 拒绝/并发冒烟/端口占用 Err/CRLF 头注入护栏/9MB 响应护栏);独立进程回环(TCP 探测就绪,端口 26000-27999 段探测重试,finally kill + taskkill 兜底)。
  - **独立审查(fresh code-reviewer)**:1 BLOCKER(accept 线程异步回调无护栏 → CRLF 头致僵尸服务)三层修复 + M1(ADR §2.1 错误表同步——事件码命名/M 码进 message)/M2(跨模块 handler 收紧 M3002)/M3(§66 tree 腿)全部落实;MINOR m1(绑定超时消息带实际时长)/m3(bin 注释精确化)落实;性能与内存如实:~60ms/请求冷启动、并发 16 饱和 ≈190 req/s、55MB/worker RSS(ADR §2.4)。

### v0.61.0(2026-11-14)

- **污点最小片(窄源 v1,安全能力版)**——"外部输入 → 路径/命令"注入面的最小类型级闭环(ADR-002;启动门槛①②③全部满足:五处补丁评审 + 12 工具迁移 spike(docs/adr-002-spike.md,12 处/零内容改动)+ sanitize_cli_path 裁决):
  - **类型 `Untrusted[str]`**:编译期标签、运行时擦除(值即载体);载体 v1 仅 str(`Untrusted[X]` X≠str → M3050);无字面量;深拷贝保污点是类型恒等式;`?`/Option/Result/Vec/Map/struct 载荷精确传播。
  - **来源窄源**(破坏性签名变更):`env.get -> Option[Untrusted[str]]`、`io.read_line -> Untrusted[str]`、extern 返回强制(声明裸 `-> str` → M3049,必须 `-> Untrusted[str]`;i64/Ptr extern 不受影响);fs/net/proc 内容源 v1 不标(泄漏窗口如实登记)。
  - **sink 门禁免费**:M3049[untrusted-mismatch] 统一机制(21 处槽位 + struct 字面量字段前置;hint 指向净化;反向裸 str 进 Untrusted 槽 → M3002)。
  - **操作面白名单**:parse_i64/parse_f64/char_len/byte_len/is_empty 五方法(产出纯值);白名单外方法 → M3050[untrusted-method-forbidden];**禁面**:`debug(u)`、插值、`as` → M3050(洗白通道,与 Ptr 同款);`"a" + u` → M3008。
  - **`std.unstr` 净化族**(纯函数,契约内可调用):`mark`(标脏)、`sanitize_path`(拒绝绝对路径——**含 `C:x` 盘符相对**、`..` 段、内部空段、空串;Ok 规范化相对路径)、`sanitize_cli_path`(校验不改写:拒 NUL/C0 控制字符,Ok 原样;授权位 = 路径实参位 + CLI 匹配/比较串)。
  - **wasm/C 按载体判定**(ADR 清单 14):资格分析前 checker/compiler 侧解包顶层 `Untrusted[str]` 形参(wasm.js `analyze()` 单一事实来源零改动);C 后端 `mingTyNum`/`annoTarget` 载体穿透;嵌套容器形参整函数资格拒绝 → 回落(输出三引擎一致)。
  - **12 个自举工具迁移**(spike 清单):8 工具 12 处 `env.get` 解包位包 `sanitize_cli_path` + 显式 Err(stderr + exit 1);良性 env 值行为与迁移前逐字一致(git worktree 基线 SMOKE-IDENTICAL);控制字符 env 值 → 报错退出(净化器既定收紧)。
  - **诊断码**:新 **M3049[untrusted-mismatch]** / **M3050[untrusted-method-forbidden]**,三处登记(diag.js CODES+CODE_HINTS / docs/diagnostics.md / §65 断言)。
  - **测试 §65 共 40 条 check**(来源正负例/sink/传播/白名单正负/禁面/净化向量逐字/extern 三态/擦除一致/契约 sanitize/工具冒烟/doc 渲染);**934+ 全绿**(收口实测见下);独立审查 2 MAJOR(C 后端载体穿透缺失、`C:x` 盘符相对漏判)+ MINOR 全部修复。
- 顺带修复(污点实现暴露的既有缺口,独立审查确认):Option/Result **变体构造器载荷 tvar 从不绑定**(`Some(脏)` 曾逃过禁面/`take_opt(Some(脏))` 静默通过)→ variantCtorType 补 `ps` + callCtor deepResolveT;struct 字面量字段位原为静默通过 → M3049 前置。fuzz 双种子 0 分歧、examples 全量 check 零诊断确认无回归。

### v0.60.0(2026-11-13)

- **资源门禁一致性(质量/安全版,无新语言面)**——让 `--max-ms`/`--max-alloc` 的承诺与实现、四引擎行为一致(2026-11-13 三方评估 S1/S2/#54/#47,plan §4.4.4):
  - **#51 wasm 参数搬运计费分歧**:`mingAllocRaw(n, charge = true)`——wasm Vec 实参搬运是派生拷贝,不再计入 `--max-alloc`(tree/VM 本就不计);`wasmParamTop` 改为调用前保存/finally 复位(panic/trap/编组回落三路径),线性内存随调用复用;`ming_grow`/`ming_copy_vec` 计费不变。修复前 `sum([1,2,3])` + `--max-alloc 20` 默认引擎 M4011(累计 43)而 `--no-wasm`/`--tree` exit 0。
  - **#52 外部输入边界计费**:`fs.read_file` 先 stat 按 size 预记账、`fs.read_bytes` 按 size、`io.read_line`/`read_to_end` 按结果长度、`fs.list_dir` 按条目数、`proc.exec` 按 stdout+stderr 长度、`net.http_*` 按响应体长度计费。**计费原则 = 值创建 + 外部输入边界;派生值(deepCopy/json.parse/re.*/wasm 参数搬运)不重复计费**;单位口径(文件字节/str UTF-16/Vec 元素)沿用 v0.32 估算口径。修复前读 182,819 字节文件 + `--max-alloc 10` 照样 exit 0。
  - **#53 `--max-ms` 阻塞内建钳制**:新增 `remainingMs()`;`time.sleep`/`proc.exec`/`join`/`join_detailed`/`spawn_all`/sync scope/`http_*` 的等待钳到剩余预算,预算已尽不等待、唤醒后立即 `checkTimeQuota` → **M4012**。修复前 `sleep(3000)` + `--max-ms 100` 睡满 3.2 秒 exit 0。**进程内不可抢占边界(具名,不修)**:`read_line`/`read_to_end` 的 stdin 阻塞与 RegExp 回溯。`checkTimeQuota` 边界比较 `>` → `>=`(钳制等待恰在上限边界唤醒时毫秒取整漏报;v0.32 自旋用例逐字不变)。
  - **#54 `ming test` 旗标传播**:`--tree/--no-wasm/--max-steps/--max-alloc/--max-ms` 对 test 块生效(默认值与 run 同;VMInterp.runTests 与基类 Interp.runTests 双路径透传);`--strict-wasm` 仅做与 `--tree/--no-wasm` 的互斥仲裁,单独出现时 stderr 提示忽略;`ming init` 补 CLI 回归。修复前 `test --max-alloc 5` 通过而 `run --max-alloc 5` 触发 M4011。
  - **#47 tree 契约求值重入**:`execBlock` 仅在**函数体块尾**检查 ensures(ctx `bodyBlock`;callUser/callLocalFn 传入,嵌套块剥离)——`ensures if a > 0 { true } else { true }` 此前 `--tree` M4005 exit 101,现三引擎输出 5;`return`/`?` 处检查不变,本地函数 ensures 同口径。
- **测试 §64 共 24 项**(v64.A1–A4 #51/VM 透传、v64.B1–B9 #52/#53/#47/tree 腿门禁、v64.C1–C6 #54/init/strict 提示);**905 项全绿**;`fuzz --seed 44044 --count 40` 40 程序 0 分歧(wasm 真实执行 20)、proof_fuzz 100 例 0 误报;**无新诊断码**(复用 M4011/M4012)。
- **独立审查(3 名 fresh code-reviewer)**:唯一阻塞项 = 基类 `Interp.runTests` 漏透传(`ming test --tree` 门禁静默失效、与 GUIDE 声明漂移)→ 修复 + v64.B9 锁定;MINOR 5 项全部落实(ADR 白名单补 parse_f64、`copy`→`copy_file` 正名、S7 措辞对齐 plan、capabilities 头注翻转、`--strict-wasm` 忽略提示)。登记 N-60.1–N-60.4(worker terminate 时序/read_file stat 平台差异/wasmWriteVecNum mut 旗标丢弃/test 模式 M4011 栈行 span,均为信息性 latent)。

### v0.59.0(2026-11-13)

**默认引擎全面性:wasm 覆盖收口 + 本地函数恢复 + 分配记账统一(plan §4.4.3;无新语言面)。测试 §63 共 56 项(P1/P2 独立审查修复累计),全量 881 项全绿。**

- **P1 wasm 覆盖收口(6 缺陷 + 6 潜伏 bug)**:
  - **#40 locals 索引偏移**:wasm 形参占用局部索引 `0..nParams-1` 却不进 locals 声明,此前声明从槽 0 起 → 全部槽位类型错一位(f64 局部/Vec 形参组合触发校验失败或错值)。声明改为从 `nParams` 起,`f64` 局部/混合槽序真实经 wasm。
  - **#41 Map 形参 slotTypes**:Map/Vec[str] 形参此前统一记 `vi64`(for-in Map 直接回落);新增 `paramSlotTy` 记 `mi64/mf64/mstr` + `__kh/k/v` 槽位类型,Map for-in 可达。**宿主补丁**:`map_get_i64`/`vec_get_i64` 返回 `BigInt(...)`(wasm i64 结果边界),解锁 `Map[str,i64]` 值读取。
  - **#42 Vec 形参组合**:多枚 Vec[i64] 与 f64/i64 形参交错时 locals 类型错位 → 随 #40 索引模型一并修复;后位 f64 形参同样通过。
  - **#43 str 返回**:`retTy` 此前把 str 映射 i64 → `return "…"` 必回落;新增 `retNumTy` 映射 str 为 i32 句柄,str 返回(字面量/形参透传/拼接/值型 if/块尾表达式)真实经 wasm。
  - **#45 值型 if blocktype**:此前把 valtype 交给 `sleb(0x7e)` → 编码成两字节正数 126("block type index 126 is not a signature definition");现按**单字节 valtype** 发射(i64/f64/i32)。
  - **#46 块尾 unit 上下文 if**:无分号的块尾 if 在 unit 上下文(while 体/void 函数体)此前按值编译 → `REJECT: if 无 else`;现按语句编译(break/continue/return 形态可达)。
  - **6 个潜伏 bug(A–F)**:A **strConsts 表恒空**——产物未返回常量表,wasm 内所有字符串常量变空串(`"a" == "b"` 为真;AOT 同源修复);B **VECMAP VOID 导入**——`vec_push_*`/`map_set_*` 的 `VOID` 结果被兜底映射成 i64,宿主返回 undefined → 运行期 `Cannot convert undefined to a BigInt`,现编码为空结果列表;C **alloc 导入索引偏移**——`allocImportIdx()` 的 `+1` 实际指向 `ming_copy_vec`(计费/构造调错宿主函数);D **map_get 实参顺序**——此前发射 `(key, h)` 而宿主按 `(h, key)` 解释(map 下标取错值/M4007);E **移位 64 边界**——越界检查用 `gt` 漏掉恰好 64(`1 << 64` 静默变 1),改 `>=`(`ge_s`/`ge_u`);F **守护回落口径**——宿主未补齐的形态显式 `Unsupported`(具名原因)。
  - **宿主补丁落地**:`src/vm.js` 的 `map_get_i64`/`vec_get_i64` 返回 BigInt、`wasmWriteVecNum` 认 `'float'`;`src/wasm.js` 删除相应三处守护(Vec[f64] 形参、Map i64 for-in、Map i64 下标)。**保留守护**(不扩展,`--strict-wasm` 可见具名原因):VecLit 数值元素(容器表示未统一)、Vec 下标读/mut 元素写(宿主 `panic_m4003` 导入待补)、Option 消费链(宿主 M4006/M4007 导入待补)、f64 复合赋值等——P1 报告逐文件登记 15 个具名回落语料文件。
  - **记账口径(#48)**:wasm `str_cat` 按 `str_len(l)+str_len(r)` 经 `ming_alloc` 计费(与 interp `+` 同口径;嵌套拼接内层/外层逐笔计数:11 + 15 = 累计 26)。**BMP 口径差异如实登记**:wasm `str_len` 是 Unicode 码点数,interp 计费是 UTF-16 长度——BMP 内一致,代理对(emoji 等)每字符差 1(门禁量级相同)。**`--max-alloc` 内存风险如实登记**:wasm bump 堆不回收,计费同时真实消耗线性内存;放大配额时驻留内存随拼接总量增长。**插值不计费**(与 tree/VM 一致,只覆盖二元 `+`)。
- **P2 本地函数恢复(#44,M3047 移除)**:VM 字节码编译器新增 `precompileLocalFns`/`compileLocalFn`——**块级条目**语义(同块内声明前可调用、互递归不要求声明序,与 tree `execBlock` 提升、checker `checkBlock` 预登记同口径);本地函数编译为**独立函数帧**(不捕获外层局部,引用外层局部在 check 阶段 M3001),自引用/兄弟引用经 LDFN 播种;`requires`/`ensures` 按模块函数同口径发射并执行(违反 M4015,exit 101;契约内可引用同块兄弟,自引用 ensures 与 tree 同为无限递归 M4005);本地函数作值经 LDFN→vclose 可传给 HOF,lambda 体可直接引用外层本地函数;AOT 产物带最小 `entry.sig`(build 不再回退源码模式)。**四条限制**(P2 审查后):不捕获外层局部、块级可见(跨块词法最近块胜,同块 `let`/`fn` 同名 M3009)、泛型本地函数专用码 **M3048** 且 cc 不支持(`C1 不支持该程序形态:语句 FnStmt`)、签名/契约不引用外层泛型参数或 `Self` 且静态证明面不含本地函数。tree 侧补齐 `callLocalFn` 契约/兄弟可见性/作值调用;`M3047[local-fn-unsupported]` 废弃(号段保留,不再发射)。
- **P3 invariant bench(Starfish 回应)**:`tests/bench.mjs` 新增"契约 invariant 循环"项——带 `invariant v >= 0` 的 struct + `mut self` set 与同形态无 invariant 对照,10,000 次/轮 × 30 轮 = 300,000 次退出;实测每次 mut-self 退出重查 **VM 0.19–0.28 µs / tree 0.20–0.28 µs**(5 次取样 min;中位 0.18–0.29),**含启动总墙钟占比 20–27%(循环活动时间约 25–33%),高于 5% 的 free 阈值**;10,000 次退出的 invariant 增量 ≈2–3ms(循环本身 ≈7–9ms);基线 `tests/bench.baseline.json` 新增 `invariant.vmUs/treeUs` 等键。**诚实口径:微基准最坏形态下检查是显著开销;真实循环有其他工作时占比下降;字段遍历形态未测。**
- **测试 §63(56 项)**:P1 21 项(#40/#42/#41/#43/#45/#46/#48/strConsts+AOT/剩余守护具名/Vec[f64] 形参/fib 存活)、P2 13 项(块顶层/嵌套块/递归/互递归+声明前调用/作值/契约正例+违反 M4015/捕获 M3001/泛型 M3003→M3048/M3047 不发射/AOT/cc/深递归)、P1 审查修复 9 项(移位溢出/M4007 位置/VecLit 记账/u64 字面量等)、P2 审查修复 11 项(§63 v63.46–v63.56:B1 兄弟契约/自引用 M4005、B2 lambda 本地函数、B3 同块 M3009/跨块词法最近、B4 导入遮蔽 M3015、泛型 M3048、Some/Ok 本地优先、M4 strict)、P3 2 项(bench exit 0 含 invariant 项 + 基线键)。**更新三条陈旧断言**:v53.25(值型 if 由"strict 回落点名 pick"改为"strict ok + `[wasm] fn pick OK`")、v60.52(本地函数由"M3047 拒绝"改为"三引擎 exit 0 一致 + cc 仍拒绝")、v63.30(泛型本地函数 M3003 → 专用码 M3048)。
- **P2 审查修复(B1–B4 + MINOR,2026-11-13 追加;§63 v63.46–v63.56)**:B1 本地函数 `ensures` 引用同块兄弟(`positive(result)`)——VM 契约域放行 `contractFnBinds`(模块函数契约仍不可见函数体本地 fn),自引用 ensures 与 tree 同 M4005(首行逐字);B2 lambda 引用外层本地函数——lambda 体经 `fnBinds` 静态解析 LDFN(无捕获;本地函数是函数表条目),并修 tree `deepCopy` closure 丢失 `mod`/`localFns`(`env.mod.items` TypeError 根因,plan §5.1 #50);B3 遮蔽语义定案——**同块 `let`/`fn` 同名 M3009**(顺序不敏感,同块重名本地函数同报),**跨块词法最近块胜**(内层 fn 遮蔽外层 let/形参);checker `Scope.lookupValue` 与 compiler `resolveName` 按层交错解析;B4 本地函数遮蔽导入模块/模块项(`use std.math` + `fn math`)——checker 报用户级 M3015(不再落 tree "内部错误:localfn 没有方法")。MINOR:泛型本地函数专用码 **M3048[generic-local-fn-unsupported]** 并消除 `str(...实际是 T)` 级联;`Some/Ok/Err` 裸调用改为本地声明优先(compiler 守卫);wasm `analyze` 形状阶段直接拒绝含 `FnStmt` 的函数(M4:未调用本地函数声明不再 strict fallback);测试缺口修补(v63.29 查 `run.stderr`、v63.32 断言 `app.bytecode.json` 产物)。**范围诚实声明**:静态证明面(M3041/M3042/M3045/W3105/`--proof-report`)不含本地函数契约,本地函数签名/契约不引用外层泛型参数或 `Self`(运行时契约仍按 M4015 执行)。

### v0.58.0(2026-11-13)

**AI 协作体验与文本工程(开发者体验版;plan §4.3.5)。测试 §62 共 34 项,全量 825 项全绿。**

- **A 包 LSP 扩展**(`src/lsp.js`):三新查询——补全 `textDocument/completion`(标识符/字段方法/模块成员/枚举变体/关键字;保守策略:类型推不出 → 空列表、语法不可修复 → null、注释与字符串内不补全;打字中间态两式占位修复 + 第三式"吞光标后同行残余 + 未闭合括号补齐")、跳转定义 `textDocument/definition`(模块项/局部绑定/跨文件 use;std 与内置无源文件 → null)、文档符号 `textDocument/documentSymbol`(fn/struct/enum/trait/const + impl 层级;use/test 不列);initialize capabilities 四能力同时真。**既有 P1 修复回归锁定**:非 ASCII 消息体按 Content-Length **字节**分帧(中文/emoji 会话不再瘫痪);**A 审查修复**:坏 JSON 体/空体帧存活(parse 失败不再 ReferenceError 杀进程,后续消息照常)、块注释内不补全(嵌套深度按 lexer 语义)、第三式中间态补全;`completionFor/definitionFor/documentSymbolsFor` 导出供测试/工具直连(§62 A 组)。
- **B 包 std.str.join + 编译器名字解析**:`use std.str;` 新模块,`str.join(Vec[str]) -> str` 纯函数——**单次 O(n) 拼接**(Builder 方案的最小替代,plan §4.3.5 架构调整如实记录),空 Vec → `""`,与 `+` 循环逐字相等,双引擎一致。**编译器四形态解析修复**(三引擎逐字):`use std.str` 下裸 `str(42)` 仍内建、`str.join(v)` 走模块(VM 曾把内建名编译成 stdmod 值 → M4001)、`use std.str as s;` 别名、模块级 `fn str` 遮蔽调用模块 fn 赢、与 `use std.math` 共存。**B 审查 MINOR-1 遮蔽守卫**:基名被局部变量遮蔽时 checker 按局部值的方法调用解析(此前 checker 无条件走导入 → checker/引擎静默分歧);`str.join(其他 Vec)` → M3002(分隔符须 str)。**边界如实登记**:wasm 层含 `str.join` 调用的函数非直接调用 REJECT(`--strict-wasm` 可见回落,exit 2 点名);C 后端 C1 发射期显式拒绝;**API 不对称** `v.join(sep)`(Vec 方法,计费)vs `str.join(v)`(std 函数,不计费,#49);检查器仅补 M3005 参数个数口径(无新诊断码)。
- **C 包 doc --json + Release**:`ming doc --json` 稳定 schema `{ok, file, items:[{kind, name, line, doc, signature}]}`——六种 kind(fn/struct/enum/trait/const/impl)各 ≥1 例;doc 为 /// 行去前缀原文(无文档 []);signature 为 AST 重建,impl 方法含 `with` 效果与 `requires`/`ensures`(与顶层 fn/fmt 口径一致;trait 方法语法无 effects 渲染不变),impl name 为 `impl <trait> for <类型>`(C 审查 MINOR:方法签名补契约后缀);`--index` 多文件聚合 `{ok, files: N, items:[{file, ...单文件 item 同形}]}`(单文件同 schema;读失败/解析诊断错误路径 fail-fast JSON);**默认文本输出逐字不变**(trait/impl 行不进文本)。**Release 打包**:`.github/workflows/release.yml`(push tags `v*` + workflow_dispatch;只用官方 action checkout/setup-node/upload-artifact;版本三处一致性 + 零 npm 依赖校验步骤;zip artifact `ming-<tag>`,无双 v;**决策:不自动创建 GitHub Release**——第三方 gh-release action 违反官方 action 纪律,由维护者手动附 artifact)+ `docs/release.md` 流程文档。
- **测试 §62**(34 项):A 组 16(LSP 直连 + 管道协议:capabilities/字段与 use 补全/枚举变体/打字中间态/definition 跨文件与 span/documentSymbol 层级/错误形态/非 ASCII 分帧/坏 JSON 存活/块注释/第三式);B 组 13(join 基本语义/空串与 byte_len/`+` 等价与 1000 元素与值语义/M3002·M3005·M3001 负例/纯函数/别名/strict-wasm REJECT/cc C1 拒绝/四形态三引擎/遮蔽守卫/math 共存/分配记账不对称);C 组 5(doc schema/methodSig 契约/文本逐字/--index/release.yml 静态校验)。

### v0.57.0(2026-11-13)

**主题:QF_LIA 第四片——循环/守卫敏感边界证明 + ming tools AOT 缓存 + 覆盖率/bench 观测基线(plan §4.3.4/§4.3.8 收口;无新语言面,prover.js 求解器与 codegen 零改动)**

- **A. 循环/守卫敏感边界证明(QF_LIA 第四片,plan §4.3.4)**:
  - 范围 for(`for i in lo..hi`,lo/hi 可线性化,上界可为非 mut Vec 参数的 `len()`)体内的 `buf[i]` 义务两向证明:循环变量绑定确定性符号 `i$<n>`(`$` 不是合法标识符字符,不会撞名),每次迭代把半开区间假设 `lo <= i$<n> < hi` 并入该义务的假设集(iter 在循环入口求值一次 + 循环变量每迭代重绑定);`0 <= i` 由 lo 推出(如 `for i in 1..buf.len()`),`buf[i + k]` 位移形态同口径。
  - break/continue 不破坏不变式(每次迭代体入口区间假设恒成立;其后语句不可达即停止收集,已收集义务保留);空洞区间(`for i in 5..2`)义务按假言成立 proven;两个顺序 for 各自独立证明。
  - 放弃路径(一律静默,不误报是硬门槛):嵌套 for、`while`/`loop`、iter 非 Range、区间不可线性化、脏循环(体内重赋值循环变量 / 改写外层可见变量 / 藏不可分析分支)、体内 return / 复合赋值不可编码——脏循环与 return 后该 for 之后的义务一并放弃(已收集的保留);超 12 变量仍由求解器放弃。
  - 诊断复用:可证违反 → **M3045**(码/消息不变)+ 反例(枚举含循环符号 `i$N` ∈ {-2..10},≤2 个);未证明默认静默,`--warn-unproven-index` 下 W3105(循环义务同口径);prover.js 求解器零改动。
  - proof-record additive `scope: 'body' | 'loop'`(直线体义务仍为 body);**proven 不消除运行时 M4003**(语义不变)。
- **B. ming tools 工具 AOT 缓存(docs/usage-audit.md §4 行动 1)**:
  - 12 个自举工具全部可缓存零回退;缓存目录 `<repo>/.ming-cache/tools/`(gitignored);缓存键 = VERSION + Node 主版本 + `compilerSourceHash()`(src+bin)+ 工具文件名(basename;patch/patch-all 同源 mingkit 共享条目)+ 源文本;临时文件 + rename 原子落盘(读端只见完整文件)。
  - 命中直接跑字节码产物:span 文件名重写回工具绝对路径 + `declSpans` 回填(缓存 JSON additive;键含源文本与编译器指纹,命中必同源)——panic 首行/源码摘录/调用栈与源码路径**逐字一致**;冷/热 stdout/stderr/退出码全等(§61 v57.20–v57.22)。
  - 旁路与自愈:`--json`/`--tree`/strict-wasm 不缓存(原路径逐字输出);`--no-wasm` 仍走缓存(旗标传入产物 VM);损坏缓存自愈重建;仅零诊断、单模块、无 sync/unsafe 效果的工具可缓存;`ming run` 直连工具路由不受缓存影响、不写缓存(v57.25)。
  - 启动面:bin 顶层惰性导入 + `node:module` `enableCompileCache`(`ming version` 地板 73→57ms)。
  - **性能如实记录**:热缓存净开销 **~25–30ms/次**(usage-audit 目标 <20ms 未完全达标);对无缓存路径净改进 **12–19ms/次**;剩余地板 = bin 顶层导入 ~9ms + 核心模块图 ~15ms,进一步需 src 级瘦身(登记 plan §4.3.8 后续)。
- **C. 覆盖率/bench 观测(plan §4.3.8)**:
  - **覆盖率**:`tests/coverage.mjs`(NODE_V8_COVERAGE,零依赖;主进程 + 全部子进程并集;V8 顶层包装条目排除;解析失败容错;行覆盖为 range 近似口径——见 docs/coverage-baseline.md 的口径说明)。首个基线(2026-11-13,Node v24,win32-x64):**93.0% 行 / 86.1% 函数**(15 文件;764 项插桩全绿 6.4 分钟)。`vm.js` 函数覆盖 43.8% 是补测试线索;信息性指标,不设门槛,只作同口径纵向趋势对比。
  - **bench 基线**:`tests/bench.baseline.json`(时点快照)+ bench 输出 Δ基线列;cc/vm 比值回退 >20% WARN(仍 exit 0,不阻断);`--write-baseline` 刷新基线。基线数字为快照口径,重跑刷新。
- **测试**:791 项全绿(**§61 共 27 项**:A 组 v57.1–v57.19 循环义务 19 + B 组 v57.20–v57.25 tools 缓存 6 + C 组 v57.26–v57.27 观测冒烟 2;独立审查落地:v57.10 补 check 退出码断言、v57.19 补 proven 义务 main 实跑双引擎 exit 0)。`proof_fuzz --mode loops --count 200` 0 误报(可证 100 / 静默 50 / 违反 50;违反类反例独立求值器三重验证:满足 requires + 落在循环区间内(区间非空,违反不是空洞真)+ 索引确实越出义务侧;可证类逐条双引擎运行验证);`fuzz --seed 44044 --count 40` 0 分歧(wasm 真实执行 20);tools 缓存冷/热/直连(`ming run`)输出逐字一致(v57.20–v57.25)。
- **范围诚实声明**:本版无新语言面;M3045/W3105 码与消息不变;新增字段一律 additive(义务 `scope`、缓存 JSON `declSpans`、`build --json` 不变);codegen(compiler/interp/vm/cbackend/artifact)与 prover.js 求解器零改动;tools 缓存延迟目标 <20ms 未完全达标(如实记录于上与 plan §4.3.8)。

### v0.56.0(2026-11-12)

**主题:引擎一致性与缺陷清零(质量版,无新语言面;plan §4.3.3 收口)**

- **引擎一致性(#23/#28/#24)**:
  - **tree 作用域模型统一(#23 + #28,同一根因)**:树引擎每次进入块(if/while/for/loop/match arm/unsafe/sync scope)建立**子环境**(父链查找),`let` 只写当前块;for-in/while-let 循环变量每迭代为内层绑定,循环结束恢复外层。修复 for-in 循环变量遮蔽泄漏(`let i = 100; for i in 0..3 {}` 此前 tree 返回循环变量末值、VM 返回 100)与 if/unsafe 块作用域泄漏;tree/VM 逐字一致。**代价如实记录**:tree bench **+5–32%**(循环项最大——每次迭代新增环境分配,是语义修复的直接代价;VM/cc 不受影响)。
  - **VM 捕获闭包 + HOF(#24)**:`vm.js` 的 `callClosure` 在经 `vecMethodImpl` 调用捕获闭包时漏传 `captures` → `Cannot read properties of null`(默认引擎 exit 2);一行修复,捕获/非捕获/多层闭包在 `map/filter` 类 HOF 上三引擎逐字一致。
- **契约(#33/#36)**:
  - **契约尾部裸标识歧义(#33)**:`requires/ensures` 子句改用专用解析模式 + struct literal 前瞻——`requires buf.len() == n {` 不再把 `n {` 当结构体字面量;普通表达式位置的 struct literal 与空结构体 `S {}` 用法不变,两写法(裸标识/加括号)等价。
  - **fmt 契约保真(#36,P1 数据丢失)**:`ming fmt` 此前丢弃 `requires`/`ensures`/struct `invariant`;现逐字保留契约子句与 else 消息,幂等,既有规范文件零改写。契约 `else` 插值消息由 parser 以 `msgRaw` 保存原文(含引号)、fmt 原样回写(v0.56.0 修,#39;运行时 M4015 消息口径不变)。
- **v0.56.0 独立审查 A 组(契约作用域 / u64 语义 / fmt 契约破坏)**:
  - **B3 契约作用域**:body 的 `let a` 不再遮蔽 ensures 读到的形参(契约看形参值);形参名恰为 `result` 时 body 用形参、契约 `result` 恒指返回值;body 内 `let result`(含嵌套块)不泄漏进契约;mut 形参重赋值后契约看最终值(v0.49 语义);契约可调用模块级纯函数。三引擎 M4015 首行逐字一致(§60 v60.39–v60.43)。
  - **u64 一元负号**:类型层拒绝(**M3008**;check/三引擎/C 腿一致),`-(a as i64)` 保持可用(§60 v60.44/v60.45)。
  - **u64 二元减法下溢**:tree / VM-only 与 wasm/C 一致以 **M4002** panic(不再静默回绕);范围内减法保持(§60 v60.46)。
  - **fmt 三处契约破坏修复**:lambda 立即调用保留 callee 括号(`((x: i64) => x + 1)(0)`);内联块未知语句 fmt 失败 exit 1 且 `--write` 不落盘(不再输出 `/* ? */`);契约 `else` 插值消息逐字保留;空结构体 `E {}` 与 `\r`/`\0`/控制字符转义规范化(§60 v60.47–v60.50)。
- **v0.56.0 复审修复(阻塞回归 C1 / 既有缺陷 C2)**:
  - **C1 ensures 自身作用域**:契约表达式内 `match` 臂变量、`if` 块内 `let` 重新可解析(编译器在 `compileContractExpr` 记录 `contractScopeBase`,只搜索该基线之上的契约内部作用域;函数体作用域与捕获仍不可见);契约内同名臂变量按词法遮蔽优先于形参(臂变量与形参同名时以臂变量为准,与 tree 一致);body 局部遮蔽形参、形参名 `result`、`let result`、mut 形参最终值语义不回归(§60 v60.54–v60.57/v60.59)。
  - **C2 闭包/本地函数 return**:含 ensures 的函数体内闭包(或本地函数帧)的 `return` 不再把外层 ensures 编译进子帧(此前 VM 报 M4001);闭包自身返回不触发外层契约,外层出口仍执行 ensures(§60 v60.58)。
  - tree 契约表达式内嵌块尾值重入 checkEnsures(M4005)为 HEAD 既有缺陷,登记 plan §5.1 #47(P3;§60 v60.55/v60.57 允许修复前 M4005)。
- **wasm 严格模式语义修复(W1/W2/F1/F2,均 P1)**:
  - **W1 一元负号**:`0 - x` 的栈序反了(实际返回 `x`);`-a`、负字面量比较、`(-a)+b` 三引擎一致。
  - **W2 循环内语句 if 的 break/continue**:`br` 深度未计入 if 块 → 曾死循环;嵌套 while/if 内层 break 只跳出内层。
  - **F1 for 体内 continue 跳过自增**:条件为外层变量时 `continue` 跳过 `__i` 自增 → 曾挂起;含循环变量条件 + break 组合亦一致。
  - **F2 `inferNumType` 重复 case**:导致含 `%` 的条件类型推导回落;`%`/`*`/`-`/`/` 条件与运算现真实经 wasm 执行。
  - 以上均有 `--strict-wasm` 存活 + `[wasm 参数]` + 无 `REJECT` 断言(§60 v60.24–v60.32)。
- **验证与构建(#25/#26)**:
  - **fuzz 真实 wasm 腿(#25)**:生成器新增"纯 helper(eligible)+ 带 io 的 main 调用"族;wasm 腿断言 `MING_WASM_DEBUG=1` 下 `[wasm] fn <名> OK` 且无回落,汇总新增 **"wasm 真实执行 N"** 计数(本机三种子实测 20/16/18)。
  - **buildKey 编译器源指纹(#26/B2)**:构建键加入 `compilerSourceHash`(**src/*.js + bin/*.js** 排序内容 sha256;bin/ming.js 的 launcher/build 逻辑同样影响产物);`build --json` additive `compiler_hash`。敏感性回归:复制编译器到临时目录改 `src` 或单独改 `bin/ming.js` → `build_key` 变化,恢复 → 键恢复;旧缓存自然失效(§60 v60.22/v60.22b)。
- **工具链(#22/#29/#30/#31/#32/#34)**:
  - **#22** fmt `} else { // 注释` 头行尾注释一遍到定点(空行在注释前,二次 fmt 零输出;无头注释规范形态零漂移)。
  - **#29** launcher 源码回退模式 panic 带 `file:line:col` + 源码摘录(与直接 `ming run` 对齐;AOT 字节码模式输出逐字不变)。
  - **#30** extern fn 值经局部变量在 C 后端:选方案 (b) **发射期明确诊断**(不再"let 推导 null");VM 诚实 M4001。
  - **#31/B1** `--proof-report` 去重按**模块身份**(record 自带 `abs` 绝对路径 + 函数名):多入口共享模块只报一份,同显示名不同目录的双模块(两处 `util.ming`)各报一份;文本行数/JSON 条目数一致,单入口行为不变(§60 v60.36/v60.51)。
  - **#32** 无契约模块**跳过摘要构建**(有契约模块报告不变)。
  - **#34** 测试分节号唯一化(重复的 34–38 → 34b–38b,补 §40;文件头索引说明),不改测试内容;plan/GUIDE 引用同步。
- **v0.56.0 独立审查 B 组修复**:
  - **B6 本地函数显式拒绝(M3047)**:VM/字节码编译器没有本地函数编译路径(此前默认 VM 直接 `TypeError`、本地函数作值使 tree/VM 分歧、契约被 tree 静默忽略);现在检查器在声明处统一报 **M3047[local-fn-unsupported]**(error),`check`/`run`/`run --tree`/`run --no-wasm`/`cc` 同一门禁;本地函数作值(`v.map(inc)`)与带契约形态由声明处同一诊断拦截(§60 v60.52)。GUIDE 的"本地函数可递归"表述已更正;恢复计划登记 plan §5.1 #44(v0.57 后)。
- **测试**:764 项全绿(**§60 共 70 项** v60.*:tree 作用域 9 + VM 捕获闭包 3 + 契约歧义与 fmt 保真 13 + buildKey 3 + fuzz wasm 1 + wasm 语义修复 10 + 工具链 10 + 独立审查 A 组(契约作用域/u64/fmt)12 + B1/B6 2 + cc 对照 1 + 复审 C1/C2 6);既有 §1–§59 全绿。**验证复测**:`fuzz --seed 44044 --count 40` 40 程序一致 0 分歧(C 腿 6),wasm 真实执行 20;`proof_fuzz --mode all --count 100` 三模式 0 误报(模式 1 100 例、模式 2 反例 18/18、summaries 100 例/反例 24/24)。
- **范围诚实声明**:本版无新语言面、无 codegen 语义变更(wasm 修复除外——修复的是错误语义);新增诊断码仅 **M3047[local-fn-unsupported]**(本地函数显式拒绝,见 B6)。wasm 仍有已知回落形态(不影响正确性,strict 模式可见):f64 局部/Map 字面量的 locals 索引偏移(#40;违规函数 REJECT,同模块其他函数仍可经 wasm 执行)、Map 形参 slotTypes 记 i64 致 for-in Map 回落(#41)、Vec 形参多枚/与 f64 形参组合时 locals 类型错位(#42;后位单个 Vec 形参实测 OK)、str 返回函数 retTy 映射 i64(#43)、值型 if 的 blocktype 编码失败(#45)、块尾 unit 上下文 if 按值编译致 `REJECT: if 无 else`(#46)——均已登记 plan §5.1,留待 v0.57+。

### v0.55.0(2026-11-12)

- **跨函数契约摘要(plan §4.2.6,QF_LIA 第三片)**:`src/prover.js` 新增 `computeSummaries`——纯数据接口(AST 不透明,`toLinear` 由 checker 注入),调用图用迭代 Tarjan SCC 检测环并输出"被调方优先"拓扑序;摘要 = `{requires, ensures, noSummary, params}`。**硬门控**:requires 不完整(含不可编码叶子)或函数在环上 → ensures 不采用;ensures 只在 checker 静态证明后才作为后置条件。
- **调用点线性前置条件(M3041 扩展)**:实参可线性化(参数/局部变量的线性形式)时,代入被调 requires 并以当前函数 requires 为假设证明;可证违反 → M3041 + 被调参数小值反例;不可证/不可编码静默。字面量路径逐字不变。
- **调用后置条件假设**:被调 requires 完整且当前路径可证时,把其已证 ensures 的形参代入实参、`result` 绑定每次调用独有的 `res$N` 符号加入假设集;未证明前置条件的调用结果按 unknown 处理(绝不凭空假设)。两次调用的符号独立(§59.11)。
- **调用方 ensures 证明(M3042 扩展)**:假设集 = 本函数可编码 requires + 已验证调用后置条件;可证假 → M3042 + 反例(反例须满足 requires 与假设集,调用结果符号由等式传播/小值域枚举求出后数值复核);不可判定或假设集矛盾 → 静默,运行时 M4015 保留。**不新增诊断码**。
- **证明报告**:`check --proof-report` 文本在逐义务行后为每个可摘要函数增加一行契约摘要(`requires=<完整|不完整|无> ensures=<已证|未证|无> 调用点=<N 可证, M 违反>`);`--json --proof-report` 的 `proofs` 增加 additive `summaries` 数组(`file/fn/requires_present/requires_complete/ensures_present/ensures_proven/calls_proven/calls_violated`;数据复用 checker 阶段 1/2 的摘要表与调用点统计,不重复计算)。**无旗标输出与 v0.54.0 逐字一致**。
- **模糊测试**:`tests/proof_fuzz.mjs` 新增 `--mode summaries`(默认仍为模式 1/2,门禁口径不变;summaries 默认 count 300)——随机生成 2–4 函数直线链,自带独立线性求值器验证:可证语料 0 诊断、可证违反语料必报 M3041/M3042 且反例复核通过、递归/互递归/非线性/不可编码静默。
- **v0.55.0 独立审查修复(B1–B4 + M5–M7 + N10)**:B1 直线体共享判定(`exprIsLinear`/`stmtIsLinear`)——If/Match/BlockExpr/Loop/Lambda 及含 Return/Assign/Break/Continue 的表达式不再被"穿透",三处 walker(M3042/M3041 调用点/v0.52 索引)统一,分支内形参重赋值不再产生错误摘要,if-return/match/裸块赋值后不再误报 M3041/M3042/M3045;B2 短路 `&&`/`||` 只收集左侧(右侧条件求值不作为无条件调用点);B3 M3041 反例加入调用方上下文(满足调用方 requires;常量实参直报常量值);B4 proof_fuzz summaries 增分支/重赋值/短路语料与摘要采用负控;M5 JSON 摘要新增 `requires_present/ensures_present`;M6 `+=/-=/*=` 常量复合赋值线性转移;M7 下界 requires 反例形态;N10 toLinear/computePost 注入 op 校验。登记 #31/#32(P3)。
- **测试**:694 项全绿(§59 共 42 项 v59.*);`proof_fuzz --mode summaries --count 300` 可证 150 / 违反 75 / 静默 50 / 易误报 25 / 误报 0(反例独立验证 75/75);既有 `--count 100` 两模式通过;差分模糊 0 分歧;compiler/interp/vm/cbackend/artifact 零改动。
- **范围诚实声明**:不做循环/分支体、递归/互递归、高阶/效果函数、堆/别名、通用 SMT;摘要只用于静态报告,不改变运行时 M4015/M4003。

### v0.54.0(2026-11-12)

- **`with unsafe` 最小实现(plan §4.2.5,C5)**:效果名 `unsafe` + 双门禁——所在函数必须声明 `with unsafe`(否则 **M3029**,效果逐层传播),指针读写/`std.mem`/Ptr 实参必须在 `unsafe { ... }` 块内(否则 **M3046**);块外只允许 let/赋值/return 传递与 `p.is_null()`。**块形态**而非 `unsafe(expr)`:块界定危险操作的可见范围(design.md §6.10)。
- **Ptr 类型面**:`Ptr[mut u8]` / `Ptr[u8]`,元素仅 u8,mut/非 mut 精确匹配无隐式转换;四个方法 `load() -> u8`、`store(u8)`、`offset(i64) -> Ptr`(保持 mut 性)、`is_null() -> bool`;禁止面全部静态拒绝——索引 M3020、算术与 `==`/`!=` M3008、插值 M3012、打印/debug M3002、JSON M3033、Map 键 M3044、`as` M3019。
- **std.mem**:`alloc(i64) -> Ptr[mut u8]` / `free(Ptr[mut u8]) -> ()`,效果 `unsafe`;`malloc` 返回 NULL → **M4011** panic(不伪装 null);tree/VM 在调用处以 **M4016[native-only-feature]** panic(消息"unsafe 指针操作仅在 C 原生后端可用",退出码 101,逐字一致),wasm 资格拒绝 unsafe、主程序回落 VM 同码。
- **C5 后端**:资格增加 C 专用 unsafe 扩展(效果 ⊆ {ffi, unsafe};仅 `ming cc` 路径传入,wasm 保持严格);`Ptr[mut u8]` → `unsigned char*`、`Ptr[u8]` → `const unsigned char*`;`alloc/free` → `malloc/free`;extern 槽接受/返回 Ptr(裸地址直传);`ming build` 遇 `with unsafe` 显式回退源码模式并说明原因;非 unsafe 程序的 C 输出逐字不变。
- **Ptr 值语义例外(明示)**:赋值/传参拷贝的是**地址本身**,同一地址的两个 Ptr 经一个 store 另一个 load 可见(v58.12 锁定);悬垂/越界解引用是进程级 UB,**Ming 不捕获**(诚实声明)。
- **审查/核对**:§58 对照 plan 任务 5 清单逐项补齐到 14 项(新增 v58.12 Ptr 别名面、v58.13 offset 链式 C 黄金、v58.14 unsafe 效果传播);既有缺陷 **#27**(`use std.math; math.sqrt(...)` check 通过但字节码编译器未解析 std 模块别名 → run 崩溃)与 C5 无关但实测存在,已在 v0.54.0 独立审查 B5 修复(§58 v58.20)。
- **v0.54.0 独立审查修复(B1–B5 + M1–M6)**:B1 `UnsafeBlock` 接入控制流分析(`stmtTerminates`/`hasBreak`;块内 `return` 为最后语句不再误报 M3017,`loop { unsafe { break; } }` 类型为 unit 而非 never);B2 C 后端 `unsafe` 块发射独立 C 作用域(`{ ... }`),块内 `let` 遮蔽不再 redefinition;B3 M3046 覆盖**容器/构造器载荷逃逸**(`H { p: q }`、`Some(q)`、`vec.push(q)`、Map/元组/结构体字段;`typeContainsPtr` 递归判定,含 Ptr 的容器传给普通函数同样拒绝;泛型调用点按实参类型判定,泛型体内擦除跳过);B4 unsafe 块内定义的闭包其函数类型携带 `unsafe` 效果(不能赋给纯函数类型/传给纯参数),块内直接调用仍允许;B5 `use std.mem`/`use std.math`(含 `as` 别名)在字节码编译器可解析(#27 修复),编译器未解析名改为带 `file:line:col` 的 M4001 诊断(cc/build/run 不再裸栈)。M1 tree/VM 的 Ptr 方法调用统一 M4016 防御(不再 M4001);M2 README 能力矩阵口径 50 行;M3 design §6.10 "危险面"措辞改为"Ming 内指针操作的可见面;extern FFI 的 Ptr 槽受 `with ffi` 门禁约束";M4 固定非 unsafe 程序的 C 渲染指纹逐字节回归;M5 本页 C 面扩张与 `alloc(0)` 说明;M6 示例格式化后同时比较退出码与 stderr 首行。
- **C 面扩张(v0.54 附带)**:bool 局部变量(`bool` → C `long long`)与 `str(bool)`(输出 `true`/`false`)在 `ming cc` 可用,与 VM 逐字一致;`std.mem.alloc(0)` 在 C 侧分配 **1 字节**(`ming_alloc(n ? n : 1)`),避免 malloc(0) 实现差异。以上均不改变既有非 unsafe 程序的 C 输出(§58 v58.11 指纹锁定)。
- 测试:**652 项全绿**(§58 共 20 项 v58.*:类型面/负向/禁止面/门禁/块外 M3046/黄金 check+三路 M4016/C5 黄金/emit-c/alloc 失败/build 回退/既有 C 指纹/别名面/offset 链式/效果传播/审查 B1 正反例/审查 B2 作用域/审查 B3 载荷逃逸/审查 B4 闭包洗效果/审查 B5 std 短名);`fuzz --seed 44044 --count 25` 0 分歧;`proof_fuzz --count 100` 0 误报;`cc examples/unsafe_demo.ming` 输出 `65/66/false`。

### v0.53.0(2026-11-12)

- **CI 矩阵与 nightly(plan §4.2.4 任务 1)**:新增 `.github/workflows/ci.yml`——push/PR + 每日 schedule(03:17 UTC)+ workflow_dispatch。`test` job 覆盖 ubuntu/macos/windows × Node 18/20/22 **九组合**,每组合跑 `node tests/run.mjs`、`fuzz --seed 44044 --count 25`、`proof_fuzz --count 100`(timeout 20 分钟);`c-backend` job 在 ubuntu/macos × Node 20 上先探测 gcc/clang 再跑全量回归(C 相关测试自动启用;无编译器则自动跳过,不失败);`nightly` job 在 schedule 下用 44044/7/2026 **三种子**跑 `fuzz --count 120` + `proof_fuzz --count 300`(timeout 40 分钟)。只用官方 action(actions/checkout@v4、actions/setup-node@v4),零 npm 依赖。workflow 已用 PyYAML 做本地语法/结构静态校验;GitHub runner 上的实际矩阵结果以仓库 Actions 记录为准(本机无法代跑)。
- **strict wasm 三态(--strict-wasm / MING_WASM_STRICT=1,任务 2)**:`wasmLayerStatus` 纯函数(src/wasm.js)把 wasm 层判定为 `none|ok|fallback`——`none` = 零 eligible;`ok` = 资格分析后编译、`WebAssembly.Module` 校验、按模块自报导入生成桩并实例化全部成功;`fallback` = 编译回落 / 校验失败 / 实例化失败(旧静默回落的全部形态)。`run --json` additive 增加 `wasm_status`(vm 模式;tree 键集不变;check 仅在 `--strict-wasm` 时输出聚合值);strict 模式下 eligible>0 但 fallback → **退出码 2** 并点名回落函数与原因;strict 与 `--tree`/`--no-wasm` 互斥(exit 1)。非 strict 行为逐字不变(静默回落仍 exit 0)。
- **构建键修复(任务 4)**:`collectProjectSources` 改为每层返回本次新增条目(旧实现把共享数组 push 进自身,嵌套目录条目成倍重复);条目 = **项目相对路径(unix 斜杠)+ `\0` + 内容**,同名不同目录交换内容不再假命中;构建键注入 **Node 主版本**。`ming build --json` additive 增加 `build_key/dist_hash/cache_hit/source_count/interface_hashes`;旧缓存键一次性自然失效并重建。可复现承诺:**同 OS + 同 Node 主版本**下两次 `--clean-cache` 构建 `dist_hash` 相同(不承诺跨 OS 位级一致)。
- **env -i launcher 验收(任务 3)**:AOT dist 异地拷贝 + 删除源目录 + 无关 cwd;POSIX 最小环境(`PATH/LANG`)与 Windows 最小环境(仅 `SystemRoot`)下 stdout/退出码/panic 首行与正常环境逐字一致;`--` 剥离与多字节 UTF-8 实参逐字透传。
- **C 后端 `str` for-in(任务 5)**:按 **UTF-8 码点**迭代(非字节),与 tree/VM 的字符语义对齐;ASCII/CJK/emoji 三组黄金测试逐字一致(tree / VM(该形态 wasm 回落)/ VM-only / cc);fuzz 生成器补 `for ch in s { v += ch.char_len() as i64; }` 形态(有编译器时自动进 C 第 4 腿)。Backlog 的 "C str for-in" 缺口关闭(trim 族已于 v0.51.3 交付)。
- **审查发现并修复(wasm 层,strict 暴露)**:非 void 函数以**尾表达式**结束时,函数级兜底补零在返回值之后再压一个值 → 函数末尾栈上 2 个值 → `WebAssembly.Module` 校验失败("expected 1 elements on the stack for fallthru, found 2")→ 整个 wasm 模块静默回落。`emitBodyOnce` 改为仅当块**无**尾表达式时补零;§57 v53.22 的 i64 尾表达式(while 后)程序 strict 下 `ok` 且经 wasm 执行。这解释了 `examples/fib.ming` 此前为何静默回落(语义正确但未走 wasm)。strict 同时如实报告其他**既有**回落形态(如 f64 + while 的局部槽类型、if 表达式的块类型索引);它们不影响语义(回落 JS VM),已登记 plan §4.2.8 Backlog。
- **v0.53.0 独立审查修复(B1/B2/B3 阻断 + M1–M12 次要)**:B1 v53.9 fixture 改为**同名文件**(`lib/a.ming` 与 `lib/deep/a.ming`,交换内容后断言 `build_key` 变化)——旧 fixture basename 不同,旧实现也能通过;B2 `check --strict-wasm` fallback 与正常路径共用同一 out 构造(`ok:false` + `diagnostics` + `proofs` + `wasm_status`;文本模式先 `printDiags` 再报 strict 原因),`--proof-report` 的 proofs 不再丢失;B3 C 后端容器/区间 for-in 循环变量落入内层作用域(遮蔽外层同名变量不再发射 `v_ch_2` 未声明);M1 `run --json --no-wasm` 不输出 `wasm_status`(wasm 层未参与执行);M2 `WebAssembly.Module` 校验/实例化回落消息点名疑似函数并附 `eligible=[...]`(emit 期点名保留);M12 wasm `/` 守卫修复(opcode `0x83` i64.and → `0x71` i32.and,且 `if` 移到两个比较之后)——含 `/` 的 eligible 函数现 strict `ok` 且真实经 wasm 执行;M6 测试夹具/模糊器默认剥离 `MING_WASM_STRICT`(开发者导出该变量不再让套件假失败);M7 `build --json` stdout 纯 JSON(人读"产物:"行改走 stderr);M9 CI test job 增加 `node bin/ming.js run examples/fib.ming --strict-wasm`,§57 断言 `[wasm] fn fib OK` 且无实例化失败。文档同步:C 后端拒绝措辞统一为"发射期显式拒绝(报 `C1 不支持该程序形态` 并 exit 1);需另用 JS 引擎运行",for-in str 源覆盖范围(仅 Ident 局部/参数)写入 GUIDE。
- 测试:**628 项全绿**(§57 共 31 项 v53.*:strict wasm 7 + 构建可信性 6 + env -i 3 + C str for-in 3 + CI/版本收口 2 + wasm 尾表达式 1 + 独立审查修复 9);`fuzz --seed 44044 --count 25` 0 分歧;`proof_fuzz --count 100` 0 误报。

### v0.52.0(2026-11-12)

- **QF_LIA 第二片:越界包含静态验证(只证明,不改 codegen;plan §4.2.3 三阶段收口)**:
  - **阶段 1(prover 抽出)**:线性形式代数自 checker.js 原样迁出为独立纯函数模块 `src/prover.js`(checker 只留 AST 适配与诊断),新增**差分约束求解**——Bellman-Ford 全 0 初始化负环检测(BigInt 权重,变量 ≤ 12,锚点 SRC 编码绝对约束;系数非 ±1 / 同号双变量 / `!=` / `||` 一律保守跳过:只会漏证不会误证)。M3042/M3041 行为逐字不变(§43/§56 黄金锁定)。
  - **阶段 2(边界证明遍)**:`len$x` 长度符号(`x.len()` 仅限被追踪的非 mut `Vec[i64]` 参数);requires 合取叶子归一化为差分约束假设集;直线体按求值序收集 `buf[i]` 索引义务;义务两向证明(`0 <= i` 与 `i < len$base`);假设集负环(requires 自相矛盾 → 函数不可达)整函数跳过。新码 **M3045[index-bounds-violated]**(error,含小值反例:i64 参数 ∈ {-2..2}、len$x ∈ 0..8 确定性枚举;反例满足完整 requires——命中候选后按被跳过但可求值的 requires 叶子用 evalContractExpr 过滤,无候选则不给反例)。
  - **阶段 3(观测与收口)**:**W3105[index-bounds-unproven]**(warning,仅 `--warn-unproven-index` 下发,不改退出码);`--proof-report` 文本摘要 + `--json --proof-report` additive `proofs` 字段(逐义务 {file,fn,index,kind,obligation,line,col,counterexample});无旗标 JSON 与 v0.51.6 逐字一致(HEAD CLI 对照 + 黄金快照双锁定)。循环/分支、别名重绑定、非线性索引、mut Vec 参数、无 requires 一律静默;**proven 不消除运行时 M4003**(运行时语义零改动;compiler/interp/vm/cbackend/artifact 零 diff)。
- **修复(接手中断会话的残留)**:复合索引的索引原文截断——parser 的 Binary/Call 子节点 span 起点在操作符/实参括号,`buf[n * n]` 曾截成 `* n`、`buf.len()` 截成 `()`;改为从完整 Index 跨度切方括号内文(嵌套括号安全),§56 新增逐字锁定。
- **tests/proof_fuzz.mjs**(零依赖,自研 mulberry32 seeded RNG,`--seed/--count` 可调,默认 seed 固定 + count 200):**模式 1(误报检测)**生成"生成器保证实参满足 requires 的直线体索引程序",凡 proven 义务断言 `run` 与 `run --tree` 退出 0 且无 M4003/M4015;可证类模板另断言"必须 proven"(防证明能力退化使模糊器空转);不可证类断言不判 violated。**模式 2(反例验证)**生成可证违反形态,断言 M3045 必发,并用**文件内独立实现的线性求值器**(刻意不 import src/prover.js)验证反例:满足全部 requires 且使索引越出义务侧;负控(requires 含 `buf[n]` 的不可编码形态,必须静默)每 8 例 1 例。末尾汇总"误报 F / 反例验证 ok/N",失败退出 1。
- 测试:597 项全绿(§56 v0.52 共 26 项:prover 抽出 3 + 边界证明 5 + 收口 15 + 审查修复 3);proof_fuzz 200 例 0 误报、反例验证 35/35;差分模糊 0 分歧;check 语料耗时 ≤ 1.2x v0.51.6 基线(信息性)。
- **审查修复(独立审查 6 项,v0.52.0 收口前)**:M3045 反例追加过滤——枚举命中候选后按**被跳过但可求值**的 requires 叶子用 `evalContractExpr` 代入求值,仅保留全部为真的候选(反例满足完整 requires;如 `requires n == buf.len() && n % 2 == 1` 下反例从 `len$buf = 0, n = 0` 变为最小奇数解 `len$buf = 1, n = 1`),过滤后无候选退回"无反例"消息变体(§56 新增逐字 + 属性两项);`--warn-unproven-index` 下文件已有 error 诊断的文件不再叠加 W3105(§56 `buf["k"]` 门控检查);checker `lenSeen` 死代码删除;prover.js 头注释改写为当前职责;tests/run.mjs GOLDEN_DIAG 快照路径分隔符无关化(仅 file 字段 \ / 归一,POSIX 可跑);docs/diagnostics.md 行尾 CRLF → LF。冻结面(compiler/interp/vm/cbackend/artifact)零改动。

### v0.51.6(2026-11-12)

- **自举工具优化(开发者工具纪律:错误 stderr / 失败退出 1 / 幂等 / 可组合)**:
  - **错误纪律统一**:9 个工具(wc/json_query/log_analyzer/find_files/tree/todo_scan/batch_rename/file_organizer/diaghot)的错误信息从 stdout 迁到 stderr;失败(读不了文件/目录、部分改名/移动失败)退出码 1,不再静默成功。用法提示同样走 stderr。
  - **wc**:多文件支持(末尾附 `total` 行;单文件输出格式不变);个别文件读不了不中断其余文件,最终退出 1。(v1.04.2 工具批补记:空文件计 0 行,输出 `0 0 0`。)
  - **json_query**:点路径下钻(`servers.0.host`,obj 段用键、arr 段用下标)+ 类型化输出(字符串裸输出便于 shell 使用,其余按 JSON 原貌)+ 一次查多个路径;键不存在/下标越界/穿过标量/解析失败一律退出 1。(v1.04.2 工具批补记:键不存在/下标越界的错误提示附该层实际键/实际长度 N。)
  - **diaghot**:参数可为目录(递归收集 .ming,跳过隐藏/node_modules/dist,去重保序)+ `--top N`(空格与 `=` 两种写法,缺省 10——此前文档写 Top-N 实际全量);非 .ming 参数显式拒绝。
  - **batch_rename**:**幂等**——文件名已带前缀的跳过(重复运行不再叠加前缀);存在失败退出 1 且保留原文件。(v1.04.2 工具批补记:同名目标拒绝覆盖——具名失败 exit 1、原文件保留;扩展名过滤 `txt`/`.txt` 同义。)
  - **tree**:可选深度参数(`tree <目录> [深度]`,缺省不限);**todo_scan**:扫描扩展名增补 .mjs/.cjs(tests/run.mjs 这类文件此前不在覆盖面)。
  - **`ming tools` 统一入口**:`--` 之后的参数透传给工具本体(与 run/cc 一致),工具自有选项可用:`ming tools diag examples -- --top 5`。
- **VM 复合赋值窥孔修复(P0,自举暴露)**:`x += N` / `x -= N`(N≠1)在 VM 被误融成 `ADDI ±1`——窥孔只判定了 IntLit 未校验值,树引擎正确 → 双引擎分歧。diaghot 的 `i += 2` 在实际使用中抓到;模糊器此前不生成 `+=`。修复后三引擎一致,§54 补三引擎回归。
- **fmt 修复(唯一风格首次覆盖 tools/)**:
  - **if 表达式崩溃**:`let x = if … { } else { }` 使 fmt 直接 TypeError(blockInline 收到裸块,未按 `{block}` 包装)——mingkit/edit 等自举工具全部触发;
  - **else-if 悬挂**:else-if 链输出 `} else ` 后另起一行 `if`(非幂等),现整体内联为 `} else if … {`;
  - **空注释** `//` 不再产出尾随空格;已知边界:注释瀑布使部分文件需 `fmt --write` 两遍到定点(已登记 plan.md)。
  - tools/ 12 个工具全部 `ming fmt --check` 通过。
- **模糊器补复合赋值形态**(发布后补充,同日):`tests/fuzz.mjs` 生成器新增 `compound` 语句臂(`+=`/`-=`/`*=`,含 while 循环体内),覆盖窥孔 (A)/(B)/(C) 融合与通用不融合路径——#17 P0 曾因生成器从不生成 `+=` 而漏网;五种子差分 0 分歧。
- **fmt 注释瀑布一次到位**(发布后补充,同日):修复 plan.md #20——行尾注释经瀑布移成独立行后,第二遍按新源行距在注释前多插一个空行,部分文件需 `fmt --write` 两遍才定点;`preserveBlank` 现向前看"本语句之前还将冲刷成独立行的注释",与"行距 ≥ 2"同等触发空行保留;常规语句前注释一遍到定点、规范形态零漂移(tools/ 12 个 `--check` 直通);残余形态(else 头行尾注释等,plan.md #22)仍需两遍;§55 补 3 项幂等回归。
- 回归(§54/§55 共新增 37 项);共 571 项全绿;模糊 40 程序 0 分歧。

### v0.51.5(2026-11-11)

- **CLI 边界修复(代码审查)**:
  - **项目模式 `--` 参数**:`ming run -- a b` 现在把 `a b` 作为程序参数(此前被当作文件路径 → M3022);显式文件与位置参数写法保持兼容。
  - **`-o` 短旗标**:`ming cc f.ming --emit-c -o outdir` 进入指定目录(此前只写 flags、产物落到默认 `ming-cc-out`)。
  - **值旗标校验**:`--max-steps` 等缺值(后跟 `--json`)或非整数(`abc`/`=abc`)直接报错退出 1,不再静默吞掉下一个旗标或产生 NaN 步数上限。
- 回归(§53 七项);534 项全绿;模糊 40 程序 0 分歧。

### v0.51.4(2026-11-11)

- **检查器小缺陷批量修复(代码审查)**:
  - **容器访问器返回值语义副本**:`Vec.get/first/last`、`Map.get/values/items`、`Option/Result.unwrap/expect/unwrap_or` 在边界 deepCopy——`v.get(0).unwrap().push(9)` 不再修改非 `mut` 的 v(此前检查器"临时值允许"的假设与运行时引用语义矛盾)。**性能提示**:每次访问器读取都会拷贝元素,热路径如需零拷贝请直接索引(索引是借用读)。
  - **`while let` 恢复可用**:改用 `checkMatchPattern` 校验(允许可反驳模式),GUIDE 示例与实际一致。
  - **match 元组穷尽性**:元组模式仅当全部子模式不可反驳才视为穷尽;`(E.A, _)` 单臂不再漏检(运行期内部 panic 消除)。保守规则:含可反驳子模式的元组 match 需要 `_` 兜底。
  - **泛型 bound 方法 arity**:修正未定义 `span` 导致的 `ReferenceError`,现在报 M3005。
  - **Map 键类型(M3044 invalid-map-key)**:键限定 int/float/bool/str(泛型参数暂放行);Vec/struct/enum 键在类型层拒绝,避免运行期静默 None 与 debug TypeError。
- 回归(§52 九项);527 项全绿;模糊 30 程序 0 分歧。

### v0.51.3(2026-11-11)

- **C 后端 UB 与语义对齐(代码审查修复)**:
  - **f64 整数打印**:`x * 10 + 0.5` 转 `long long` 对 x ≥ 9.22e17 是 UB 且输出错值(1e18 → 922337203685477580.0);改为 `snprintf("%.1f")`,1e18/1e19/9e20 与 JS 逐字一致。
  - **有符号窄截断**:原发射 `(long long)(x) << (64-N)` 对负数是 UB;新增 `ming_sext`(无符号域取位 + 位型符号扩展),-5/2147483647/2147483648 三引擎一致。
  - **str 语义**:空模式 `replace("", r)` 改为**按 Unicode 码点插入**(树/VM/C 一致,取代此前的 JS UTF-16 split 语义);`pad_left/pad_right` 宽度改为**码点计数**(与 `char_len` 同口径,C 端不再按字节);`trim` 移除误列入的 U+200B(JS 空白集不含 ZWSP,原实现还会从码点中间切开)。
- 回归(§51 七项,有编译器时含 C 腿):f64 大整数打印、空模式替换(ASCII/CJK/emoji)、pad 码点宽度、ZWSP 不裁剪、有符号窄截断 + `ming_sext` 快照。
- 测试:519 项全绿;模糊 30 程序 0 分歧。

### v0.51.2(2026-11-11)

- **构建可信性四项(代码审查修复)**:
  - **AOT 产物纯 wire 化**:签名只序列化类型判别字段(不再内嵌 `mod`/`decl` AST);tag 池(`structspec`/`enumspec`/`pat`)脱敏;spans/modFile 改为项目内相对路径——struct 形参不再因 BigInt 回退源码模式,产物不再泄漏 AST 与绝对路径。
  - **源码回退复制全部模块**(保留相对路径);launcher 源码模式改为 `new Checker(mingFile)` 从磁盘读全部模块(此前 provider 对所有路径返回入口源码,多模块 dist 必坏)。
  - **缓存命中校验 dist 内容哈希**(相对路径 + 文件 sha256):删除 runtime / 损坏 bytecode 不再"缓存命中",自动重建。
  - **接口哈希修正**:enum 改读 `v.types`(此前读不存在的 `v.args`,payload 类型变化不影响哈希);补 `bounds` 与 impl `typeArgs`。
  - **dist 安全**:写 `.ming-dist.json` 标记;拒绝覆盖非产物 dist(`--clean-cache` 同样跳过),保护用户源码目录。
- 回归(§50 九项):struct AOT 可运行且无泄漏/多模块回退可运行且命中/缓存删改重建/枚举哈希变化/非产物 dist 守卫。
- 测试:513 项全绿;模糊 30 程序 0 分歧。

### v0.51.1(2026-11-11)

- **契约纯性(M3043 contract-not-pure)**:requires/ensures/invariant 中禁止调用会修改接收者的方法(Vec/Map 原地方法、mut self 方法)——此前 `requires (v.pop() != None)` 会真的弹出参数,函数体看到被改后的值。三处契约检查上下文增加 contractMode。
- **ensures 覆盖所有返回路径**:树引擎改为 ensures 栈(取代随 block 传递的 ctx),嵌套 return 与 `?` 早退不再漏检;编译器把 `?` 展开为 match 形字节码(Some/Ok 绑定 + 早退前 ensures + RET),VM/树行为一致。Result 的 Err 路径同样检查。
- **`--json` 输出新增 `engine`(vm/tree)与 `wasm` 字段**,便于观测实际执行引擎(--no-wasm 回归测试改用该字段)。
- 回归(§49 九项):requires/ensures mut 拒绝;Option/Result 的 `?` 早退、嵌套 return 双引擎 M4015(exit 101);`?` 成功路径行为不变。
- 测试:504 项全绿;模糊 30 程序 0 分歧。

### v0.51.0(2026-11-11)

- **效果门禁闭合:函数值不再绕过效果系统(P0,代码审查发现)**:函数类型(`mkFn`)新增 `effects` 集合并参与 unify;命名函数作为值、lambda、以及经变量/实参传递的函数值现在都携带并检查效果。
  - `let g = noisy; g();` 在无 `io` 的函数中 → **M3029**;把带效果函数作为实参传给纯函数参数 → **M3002**(类型串显示 `() -> () with io`)——此前两者均可静默执行 IO。
  - lambda 记录函数体实际使用的效果(嵌套 lambda 向父级 sink 传播);带效果 lambda 传给纯 HOF(`map` 等)被拒,纯 lambda 不受影响。
  - `typeStr` 对函数类型追加 `with <效果>`,诊断可读。
- 回归(§48 六项):调用/实参/lambda/HOF/嵌套 lambda 负例;声明效果后的正例;纯 lambda 正例。

### v0.50.1(2026-11-11)

- **wasm 比较操作码修复(P0,代码审查发现)**:i64 有符号 `<=`/`>=` 误映射为 `0x56/0x57`(gt_u/le_s),应为 `0x57/0x59`(le_s/ge_s)——默认 vm+wasm 引擎对 `<=`/`>=` **静默算错**;两处 f64 比较表整体误用 f32 操作码(`0x5b..0x61`),导致含 f64 比较的模块 **WebAssembly 校验失败并静默回落 VM**(表面结果正确,wasm 层实际从未执行)。修复为 f64 `0x61..0x66`。
- **`--no-wasm` 引擎路由修复**:此前 `new (no-wasm ? Interp : Engine)` 实际选中树引擎,导致 `--no-wasm`/`cmdTest` 与模糊器"VM-only"腿名不副实;改为 `VMInterp` + `{noWasm:true}`。
- 回归(§47 六项):i64/f64 六种比较符 default vs tree 逐字一致;wasm 存活断言(`[wasm] fn g6 OK` 且无"实例化失败");`--no-wasm` 走 VM(用 ensures 嵌套 return 的树/VM 可区分程序验证)。
- 测试:488 项全绿;模糊 40 程序 0 分歧(1 跳过)。

### v0.50.0(2026-11-11)

- **自举工具统一入口 `ming tools`**:把高频调用从 `node bin/ming.js run tools/xxx.ming -- ...` 缩短为 `ming tools <命令> ...`。命令表:`patch/patch-all/read/write/append/insert/insert-before/del/count`(mingkit 路由)、`edit`(行级)、`diff`(engdiff)、`diag`(diaghot)、`wc/tree/find/json/todo/log/rename/organize`(其余工具);任意 `tools/<名>.ming` 亦可直接调用;`--list` 输出命令表。
  - 实现:CLI 进程内路由(工具本体仍是 Ming,无额外进程启动);编辑类沿用 mingkit/edit 的"恰好 1 处 / 行号越界拒绝"安全语义。
  - 动机(宿主工具使用统计,本会话 351 次调用):**Bash 58.1%、Edit 21.4%、Read 17.7%**——文件读写/补丁是绝对高频,Ming 工具此前因调用摩擦未被日用;统一入口把单次调用缩到 `ming tools patch ...`。
- 测试:482 项全绿(§46 七项:`--list`/patch 精确替换/0 处拒绝/edit 路由/wc 路由/engdiff 路由/未知命令报错)。

### v0.49.1(2026-11-11)

- **GCM 解密最小帧修复**(社区反馈 diviner 的"length-boundary 必须显式测试"直接触发):原校验要求 `nonce 12B + tag 16B + 密文 ≥ 16B`(共 ≥44B),把**密文最小长度误当 16**——GCM 密文可为 0 字节(无填充),导致**明文 < 16 字节的合法包加密后无法解密**(潜伏 bug,原测试明文 20B 恰好绕过)。修正为最小帧 **28B**(12+16),错误消息同步。
- 回归(§45,双引擎):短明文 `"hi"`(30B 包)往返、空明文(28B 包)往返、**nonce 唯一性**(同明文两次加密,12B nonce 前缀必不同)、27B/12B 截断输入必拒。
- 文档:GUIDE std.crypto 表补 nonce 管理指引(随机 96-bit 碰撞界 q²/2^97;NIST 2^32 单密钥上限;更高保证需调用方自管计数器 nonce,当前 API 未暴露)。
- 测试:475 项全绿(§45 两项 vm/tree + §38 两项:launcher 从无关 cwd 运行 / dist 异地拷贝可运行——社区反馈 bytes 的便携性测试)。

### v0.49.0(2026-11-11)

- **ABI 哈希构建缓存(plan.md §4b 兑现)**:`ming build` 新增内容寻址构建缓存——键 = 规范化哈希(编译器版本 + 项目根下**全部** .ming 源 + ming.toml + `--with-source` 旗标);**过包含保健全**(项目内任何源文件变化都使键变化,绝不产生过期 dist);命中(键未变且 dist 完整)→ 跳过全量检查与编译,AOT 产物直接可用。
  - **接口哈希(ABI 防火墙)**:每次构建登记每模块**接口哈希**——decl 规范化序列化(函数签名/参数名/self/效果集/requires/ensures、struct 字段与 invariant、枚举变体、const 值与类型、trait 方法、impl 目标与签名;**显式排除函数体与位置信息**),sha256 前 16 位;构建输出报告 `接口哈希:未变 N 个,变更 <文件>`。改实现不改接口 → 哈希稳定(§44 测试锁定);改签名 → 哈希变更。
  - **`--clean-cache`**:清理缓存与 dist 并全量重建(同一命令内完成)。
  - 缓存文件:项目内 `.ming-cache/build-cache.json`(key/builtAt/compilerVersion/modules;已入 .gitignore)。
- **交互修复**:缓存键纳入 `--with-source` 旗标——否则前置的普通构建命中后跳过 dist 重写,导致附源码失效(v39 测试捕获)。
- 测试:471 项全绿(§44 新增六项:构建写缓存/缓存命中且 dist 可运行/改实现 → 重建且接口哈希稳定/改签名 → 接口哈希变更/--clean-cache 清理并重建/清理后重建的缓存下次命中)。

### v0.44.1(2026-11-10)

- **文档**:新增 `AGENTS.md`(AI 代理协作指南:硬规则/命令/提交规范/已知陷阱)、`docs/plan.md`(v0.45 起的实施计划与 Backlog)、`docs/references.md`(Jenny/Blood 参考语言地址、要点映射与进度查看方式);README 文档节挂链并修正路线图中 v0.43/v0.44 双"当前"标注。
- 无代码变更;测试沿用 422 项全绿。

### v0.48.0(2026-11-11)

- **契约阶段 2 续:QF_LIA 证明子集第一片——ensures 直线体静态验证**(决策:bench 实测 cc/vm 6–11x 运行期健康、编译非瓶颈 → 3b 构建缓存延后,选 3a):
  - **M3042[ensures-statically-false]**:对含 ensures 的函数做直线体符号执行(Let/Assign/ExprStmt(纯调用)/Return;遇 If/While/For/Match/调用结果依赖/非 i64 参数静默放弃),变量追踪为参数的**线性形式** {coeffs, c};返回点以 `result` 绑定返回值形式,对 ensures 求值:线性差为非零常量 → 可证明为假 → 编译错误 M3042 + **反例**(满足 requires 的小值搜索,复用 evalContractExpr);可证明为真/无法判定 → 静默(运行时 M4015 保留,语义不变)。
  - 反例搜索:参数 ≤3 个时在小值候选集(0/1/2/3/5/-1/-2/10/100/-5)上笛卡尔搜索,要求满足 requires(如 requires a > 5 → 反例 a = 10);否则报无具体反例版本。
  - 语义说明:直线体 ensures 恒假时**运行时 M4015 不可达**(编译期已拦);非直线体运行时 M4015 保留。
- 决策记录:plan.md §4(3b 延后理由:当前规模 ming check 全程 126ms,编译非瓶颈)。
- 测试:465 项全绿(§43 新增五项:可证真不误报/等式反例/门控不等式反例/循环静默/调用静默);v0.45 ensures 恒假测试同步为编译期语义。

### v0.47.0(2026-11-11)

- **契约阶段 2 完成:mut 方法退出时的 invariant 重查**(树/VM 一致):
  - 机制:impl 方法派发点(callMethod struct 分支)在 mut-self 方法返回后,以接收者字段为绑定重查 invariant → 违反 M4015(消息与构造期一致)。
  - 语义确认:`mut self` 经 noCopySelf **原地修改接收者**——检查点必须在方法返回后;非 mut 方法受 M3004 约束不能写字段(检查器已有),不参与重查。
  - 健全性链条闭合:构造期 M4015 ✓ + 外部字段写 M3004/M3040 ✓ + 非 mut self 写 M3004 ✓ + mut 方法退出 M4015 ✓——invariant 在每个可观测状态变更点都被检查。
- 健全性边界(诚实声明):mut 方法中途 panic 时接收者可能处于违反态,但 panic 传播使该状态不可观测;跨 panic 的状态恢复不属于语言承诺。
- 待办(移入 v0.48):QF_LIA 边界证明子集(编译期免检 + 反例)、ABI 哈希构建缓存。
- 测试:460 项全绿(§42 新增三项:重查 VM/tree 一致、合法变异不误报)。

### v0.46.0(2026-11-11)

- **契约阶段 2 第一步**:
  - **M3040 invariant 字段封装**:带 invariant 的 struct,字段只能在自身 impl 方法内修改(外部字段写 → 编译错误);impl 内写放行(通过 implTypeName 比对)。无 impl 的 invariant struct 字段在构造后即封装——这是"安全是默认"的自然延伸。
  - **M3041 调用点静态契约校验**(Jenny 反例风格):全部实参为整数字面量时,代入 requires 求值(线性子集:IntLit/Ident/一元 - !/+-*/%/比较/&& || 短路;除零与 i64 溢出放弃判定),可判定为假 → 编译错误 + 反例(如 `amount = -5`)与 else 消息;含变量实参放弃判定交给运行时 M4015。字面量违反从"运行时才炸"前移到"编译期拦截"。
- **P0 修复:invariant struct + 缺 for 的 impl 导致检查器崩溃**:解析恢复(`recover(true)`)会把 impl 块内的 `fn (mut self)` 当成顶层函数注册(裸 self → param.type = null)→ resolveTypeAst(null) 崩溃;修复 = resolveSigs 标记 poisoned(真实错误 M2002 已由解析器报告)+ checkBodies/compiler 跳过。
- **M4015 语义前移说明**:requires 的字面量违反现在在编译期报 M3041;运行时 M4015 保留给静态不可判定的实参(变量/表达式)。
- 测试:457 项全绿(§42 新增六项:P0 回归/M3040 封装与放行/M3041 反例与变量不误报)。
- 待办(v0.47):mut 方法退出时的 invariant 重查(需合成 invariant 函数);QF_LIA 证明器;跨调用点约束推导。

### v0.45.1(2026-11-11)

- **tools/edit.ming 行级编辑器**(与 mingkit 互补:mingkit 按模式,edit 按行号):show/get/set/ins/del/sub/append/count 八个子命令;一层转义(`\n` `\t` `\\`);**行号越界/区间非法一律拒绝落盘**;尾部换行保真(有/无 `\n` 结尾在编辑后保持不变);空文件视为 0 行。自举中修复自身三处错误:`load` 以 mut 参数回填向量违反值语义(改为返回 `Result[Vec[str], str]`)、`save` 缺 io 效果、`parse_range` 的 `e` 缺 mut。
- **tools 目录检视(v0.45 期间新增的 8 个工具全部实测)**:
  1. `log_analyzer` 尾部空行 off-by-one(4 行文件报 5)——与 wc 口径对齐修复;
  2. `batch_rename` / `file_organizer` 默认目录 `"."` 危险(误运行会改名/打散当前目录文件)——目录改为必须显式给出;
  3. 全部工具统一为 **args 优先、env 回退** 双接口,并新增 §41 二十项实测。
- **修复 v0.45.0 的两处交付缺陷**:
  1. **契约测试节被排在汇总之后**——套件汇总打印先于契约测试执行,节内 11 项从未真正入套;已移至 §40(汇总之前),首次真正执行全部通过;
  2. **GUIDE/README/diagnostics 三文档经有损编码重写**(全文件 2460 处 CJK 字节损坏,CJK 第三字节被写为 `?`)——从 v0.44.1 干净版本恢复,并重打 v0.45.0 的全部文档变更(M4015 行、路线图、修订记录)。源码文件未受影响(已逐文件扫描确认)。
- 测试:451 项全绿(§40 契约 11 项首次真正入套 + §41 工具 20 项)。
- 无语言/运行时语义变更。

### v0.45.0(2026-11-10)

- **v0.45 主题:契约系统阶段 1(requires/ensures 运行时检查)**:
  - 语法:`fn f(a: i64) -> i64 requires a > 0 else "..." ensures result > a else "..." { ... }`;契约表达式必须是纯表达式(效果检查在无效果上下文中执行,调用 io/fs 等报 M3029);`result` 在 ensures 中绑定返回值。
  - 运行时:requires 在函数入口检查;ensures 在每个 return 与块尾返回值前检查;违反 → M4015[contract-violation],消息含条件与实际值,退出码 101;树引擎与 VM(含 wasm/C 资格对齐)一致。
  - 诊断:M4015 登记;invariant 语法与 struct 字段解析已支持,运行时检查进行中。
  - 测试:428 项全绿(§40 新增契约正例、requires/ensures 反例、双引擎消息一致)。

### v0.44.0(2026-11-10)

- **v0.44 主题:AI 协作护栏(受 Jenny/Blood 调研启发)**:
  - **W3104 测试字面量过拟合检查**:同文件 test 断言中的非常量字面量出现在实现函数 if/while 条件比较中 → 告警(不阻断;通用值 0/1/-1/2 与空串豁免)。对应 Jenny 的 `E0905_TEST_LITERAL_OVERFITTING` 思路。
  - **结构化修复处方**:`ming check --json` 诊断新增可选 `fix: {start, end, replacement}`;首批三类——缺 token(M2002,expectOp/expectKw 插入)、效应未声明(M3029,函数体 "{" 前补 `with ...`)、名字拼错(M3001,最接近可见名替换)。每条 fix 经"应用→复检→错误消失"测试锁定。
  - **tools/diaghot.ming 诊断热力图**(仓库第三个 Ming 自写工具):批量跑 `ming check --json` 聚合诊断码频次/文件数/样例消息,Top-N 输出——让语法与检查改进有数据依据。
  - **效果屏蔽设计定稿**(design.md §6.11,mask 方向):块级 `mask [fs] { ... }` 语法草案;v1 健全性 = 效果承载值不逃逸 + 不改求值语义 + 无正式证明器(显式声明);与 §6.10 `with unsafe` 共用逃逸分析、互为门面。
- **连带的真实修复(自举/自测暴露)**:
  1. **检查器 unify 漏 `json` 分支**:任何 `Json` 值参与赋值/传参即报"Json 与 Json 不匹配"(既有测试只走方法调用,未覆盖统一化)——diaghot 编写时暴露;
  2. **VM 操作数栈残留**:全帧共享 valueStack,match 降级的 DUP/…/SWAP/POP 清栈在 arm 内 `return` 提前 RET 时被跳过 → 调用方 CALLMETHOD 弹出错位 receiver(`内部错误:Option.set` 一类);修复 = 帧记录 stackBase,RET 与 `?` 提前返回时截断本帧残留;新增回归测试(方法调用 + 带 match 的函数实参,双引擎一致)。
- 测试:422 项全绿(§39 新增八项:W3104 正/负例、三类 fix 应用复检、diaghot 聚合、VM match-return 回归、模糊快档)。

### v0.43.0(2026-11-10)

- **ffi 字符串桥**:extern 声明支持 str 参数/返回(ming_str ↔ NUL 结尾 C 串:ming_cstr/ming_str_from_c;C ABI 槽签名 const char*)。实测 msvcrt strlen("hello ming")=10、"中文"=6(UTF-8 字节口径)。
- **Result[i64, str] 进 C 面**:Ok/Err 构造、is_ok/is_err/unwrap(M4006 `对 Err(...) 调用 unwrap()` 逐字)/unwrap_err(M4006 `对 Ok(...) 调用 unwrap_err()`)/unwrap_or;值语义 = 头部拷贝(错误串缓冲不可变)。
- **with ffi 的用户函数参与 C 编译**:资格分析新增 opts.ffi(效果 ⊆ {ffi} 放行;wasm 路径不受影响)+ extern fn 预标记(dlsym 槽替代桩体)。
- **资格基线修正(连带修复)**:
  1. isEligibleShape 的 numOk 基线恢复 wasm 既有形状(str/Vec/Map 无条件;opt/res 由 ext2/ext3 控制)——此前误将 str/vec 条件化,导致 §33 的 wasm 直调测试失去实例化;
  2. prelude 构造器(Some/None/Ok/Err)不再被 walkCalls 当作未解析调用 —— 此前带构造器的函数在不动点被整批降级(C 后端 ffi 函数即此遭遇);
  3. ri64 进方法 base 临时求值与防御零值清单。
- **`with unsafe` 设计定稿**(design.md §6.10,不实现):块形态优先于函数形态;Ptr[mut u8]/Ptr[u8] 不透明指针;块内 load/store/offset/is_null 四操作;空指针 UB 诚实声明(--checked-ptr 调试模式);unsafe 函数永不进 wasm/C 快路径(效果门禁一致)。
- 测试:411 项全绿(§38b 新增五项:Result 四方一致/M4006 Err 首行对齐/ffi str 桥/JS M4001 拒绝/模糊快档;v0.56 分节号唯一化后,原 v0.39–v0.43 的 §34–§38 现为 §34b–§38b)。

- **真 AOT 第一块(字节码产物,并入本版)**:新增 src/artifact.js——编译产物(函数指令流/常量池/span 表/wasm 分层)序列化为 app.bytecode.json(池内 `__tag` 包装值单列编码);`VMInterp.fromArtifact` 加载端跳过 Checker 与编译器直接执行(树引擎不支持产物);`ming build` 默认产出纯字节码 dist(无明文 .ming),`--with-source` 附源码;用户 trait/impl 方法分发由 serializeArtifact 显式拒绝并回退源码模式。修复:sync 回退检测此前查错字段(entry.effects 不存在,效果在 entry.sig.effects)——含 spawn 程序误进 AOT 后运行期 worker 读占位源路径 ENOENT。测试:413 项全绿(新增 AOT 无明文源/--with-source/sync 回退三项)。

### v0.42.0(2026-11-10)

- **C4 `with ffi` 兑现(extern fn 声明形态)**:
  - 语法:`extern "库" fn 符号(参数) -> 返回;`(库可省略 = 当前进程;无 effect 子句 —— extern 隐含 ffi 效果)。`extern` 从保留字升级为关键字(RESERVED 移除,KEYWORDS 加入)。
  - **效果即门禁兑现**:extern 符号调用要求调用方声明 `with ffi`(M3029 逐层传播,与 io/fs/net 同一机制);无门禁的代码在类型层不可能触达 FFI —— design.md §6.9 的核心主张落地。
  - JS 引擎:合成桩体(panic 调用)→ 运行时 M4001 `ffi 调用需要 C 后端(ming cc);JS 引擎不执行 FFI`(诚实拒绝;桩体不参与类型检查)。
  - C 后端:dlopen/LoadLibrary + dlsym/GetProcAddress 启动绑定(`ming_ffi_bind`),调用点直调函数指针;库/符号缺失 → **M4013[ffi-load-failed]** 退出 101(诊断码启用)。签名限数值(i64/u64/f64),str/结构参数属后续扩展。
  - 设计取舍记录:§6.9 的运行时 `lib.fn(名, 签名)` API 延后 —— extern 声明形态符号编译期已知,AOT 友好且无需 Lib/Fn 句柄类型;`extern fn` 不进 wasm/C eligible(效果自动拒绝),与差分腿无交集。
- **`ming cc --static`**:静态链接产物(gcc -static;工具链不支持时报错透传)。
- 测试:406 项全绿(§37b 新增五项:效果门禁 M3029/JS M4001 拒绝/C 后端 dlsym 调用/--static 产物/模糊快档)。

### v0.41.0(2026-11-10)

- **C 后端 C3:Map/Option/f64 打印进入 C 面**(`ming cc`,src/cbackend.js)——**cc 差分腿覆盖 v0.41 声明形态**(不承诺解释引擎全形态;`str` for-in 于 v0.53 补齐):
  - Map[str,i64] = `ming_map{d,n,cap}`(插入序线性表;set 已有键原位更新;值语义 = let/赋值/mut 传参 ming_map_copy);下标缺键 M4007 消息逐字对齐(键经 debugStr 引号);set/has/get(→Option)/delete/clear/len/is_empty;for-in `(k, v)` 元组模式。
  - Option[i64] = `ming_opt{some,v}`;Some/None 构造(裸 `None` 标识符与 `Some(x)` 调用两种形态);unwrap(M4006 `对 None 调用 unwrap()` 逐字)/unwrap_or/is_some/is_none;Vec.pop/get → Option。
  - float→int 截断:`ming_f2i_sat/ming_f2u_sat`(向零截断 + 饱和;NaN → min/0,与 interp castValue 逐字对齐)。
  - f64 打印:`ming_float_str`(interp floatStr 语义:NaN/±Inf/整值 toFixed(1)/JS Number::toString 最短往返重排;修复 `%.0e` 单位尾数无小数点导致数字收集越界的段错误)。
  - str:trim/trim_start/trim_end(JS 空白集 UTF-8 实现)/starts_with/ends_with。
  - 方法 base 统一为"非 Ident 求值一次入临时"(修复链式 `m.get(k).unwrap_or(0)` 的 oi64 base 无发射路径 + 双求值);`ming cc --no-run`(只构建不运行——运行退出码 = 程序退出码,差分工具据此分离构建与运行)。
- **检查器第六处 valuePos 缺位**:内建调用实参(`str(if …)` 实参返回 unit)——checkExpr 值位置清单补齐内建 args。
- **模糊器 cc 族拓宽(wide 形态)**:新增 mapx 形态(set 覆盖/has/get/len/for-in(k,v)/delete);option/f64 解锁进 cc 族;f64 形态直接 `print(str(f))`(floatStr 差分);生成器 `fabs` → `abs` 修正。四种子(20261109/39039/35035/40040/40041)全 100% 一致,C 腿 11-24 条/轮。
- 测试:401 项全绿(§36b 新增:C3 综合四方一致/unwrap None/M4007 缺键 panic 对齐/C3 宽形态模糊档)。

### v0.40.0(2026-11-10)

- **C 后端 C2: str/Vec[i64] 进入 C 面**(`ming cc`,src/cbackend.js):
  - 资格分析 sigExt(wasm.js `isNumericSig(f, ext)` 单一事实来源扩展):str 与 Vec[i64] 签名放行。
  - str = `ming_str{p,n}`(UTF-8 字节,不可变缓冲 + 头部拷贝);cat/eq/cmp(字节序,UTF-8 保序)/char_len(码点计数)/contains/replace/slice_chars(码点索引,M4003 逐字对齐)/pad_left/right(空格,与 interp padStart 同源)。字面量经八进制转义全局数组(`\xNN` 的贪婪十六进制陷阱规避)。
  - Vec[i64] = `ming_vec{d,n,cap}` + malloc 增长;**值语义**:let 绑定/赋值/mut 传参一律 `ming_vec_copy`(同 wasm ming_copy_vec 边界);下标读/写 M4003(消息含 `(用 .get(i) 返回 Option)` 后缀,与引擎逐字对齐);push/reverse/contains/len;for-in 下标展开。
  - match 表达式(整数字面量臂 + 通配 + guard,AST 实测:PLit 值在 `pat.lit.val`(字符串),通配解析后是 `PIdent` 无 name)→ if/else 链;防御分支与 VM 同构(M4001)。
  - 方法面允许任意 base 表达式(纯方法);变异方法(push/reverse)要求局部接收者。print 支持直接 str 与 `str(str)`(`%.*s`)。str 返回函数的防御零值用复合字面量。
- **engdiff 自举工具**(tools/engdiff.ming,仓库第二个 Ming 自写工具):`node bin/ming.js run tools/engdiff.ming -- <file.ming>` 一条命令跑三引擎(vm+wasm/tree/vm-only)对比 stdout+退出码,分歧逐引擎列差异退出 1。自举过程即抓到两个使用层错误(main 参数是显式形参;`proc.exec` 的 args 不含命令名)。
- **模糊器 cc 族拓宽到 C2 面** + 实际使用揭穿三处生成器假通过(v0.33 起潜伏):
  1. vec 形态固定名 `vv`/`vv2` 重复声明 → M3016(三后端一致拒绝 = 假通过);
  2. match guard 语法错:写成 `模式 => 表达式 if 条件`(非法),Ming 的 guard 是 Rust 风格 `模式 if 条件 => 表达式`;
  3. 连带揭出检查器第五处 valuePos 缺位:一元负号操作数(if 表达式作 `-` 的操作数返回 unit)。
  四种子(20261109/35035/39039/40040)全 100% 一致,C 腿 14-24 条/轮,0 跳过。
- 测试:397 项全绿(§35b 新增:C2 综合四方一致/vec OOB/slice OOB panic 对齐/engdiff/str main 正向化 + 插值串拒绝)。

### v0.39.0(2026-11-10)

- **C 后端 C1 落地**(`ming cc`,src/cbackend.js):`ming cc <file> [--emit-c] [--out 目录]`——numericOnly 资格分析(`analyzeEligibility`,与 wasm 单一事实来源,wasm.js `analyze(opts)` 提取)+ **整程序 AOT**(main 限定"AOT 形态":数值语句/对 eligible 函数的调用/`print(str(整数))`/字面量串)。映射:i64→long long、u64→unsigned long long、f64→double;checked 运算 → `__builtin_*_overflow`;除/模/移位显式守卫(LLONG_MIN/-1、UB 消除);panic 首行逐字对齐(eligible 函数内 = wasm 层通用消息,main 内 = binopValues 具体消息含操作数;退出码 101);stdout/stderr `_setmode` 二进制模式(关 CRLF);递归经 static 原型先行。编译器探测:MING_CC → PATH(gcc/clang/cc)→ 已知便携位置(w64devkit 等)。基准:纯 sum/fib 场景 cc 比 wasm 再快约 10x(fib(24) 9.7ms vs 99ms)。
- **wasm 层四项休眠 bug 修复(v0.39 发现并修复——wasm 端到端首次真正复活)**:
  1. signed 乘法溢出检查缺块闭合 `end`(v0.23 起)——任何含 `*` 的 eligible 函数都让整模块校验失败 → 静默回落;
  2. `callCompiled` 的 wasm 快路径要求 `captures === null`,而 OP.CALL 路径的 LDFN 值是 `captures: []` 的 vclose——**字节码对模块函数的直接调用从未进过 wasm**(只有测试直调进过);
  3. `atan2`/`hypot` 被声明为单参导入(双参清单漏项)——调用只消费栈顶实参,其余留栈参与后续运算 → 静默错值;
  4. u64 返回缺 `asUintN` 位型还原(wasm i64 以有符号 BigInt 出栈)。
- **解析器/检查器修复(模糊器加深逼出)**:
  - M2005 链式比较检查误伤:`l.nt === 'Binary'` 把 "a + b <= c" 这类合法算术左操作数也拒绝 → 改为仅拦同级比较链;
  - valuePos 四处缺位:二元操作数、赋值右值、as 操作数、块尾表达式——if 表达式在这些位置被当作语句形式返回 unit(合法程序被拒)→ checkBinary/checkAssign/As/checkBlock(值上下文链)补传 valuePos。
- **模糊器加深**(tests/fuzz.mjs):形态池新增 f64+std.math(经 as i64 饱和截断消费)/match 表达式(字面量臂+guard)/loop+break+continue/Option(unwrap_or 常态、偶发 unwrap 触发 M4006)/Vec 方法(push/pop/contains/reverse)/str 方法(pad_left/slice_chars/contains/replace)/区间 for/逻辑作为值;**cmp 形态修复**——bool 不能 `as i64`(M3019),v0.33 起的比较转 i64 形态恒被检查器拒绝(三后端一致拒绝 → 假通过零覆盖),改用 if 表达式惯用法;**C 第 4 差分腿**:约 40% 程序生成"cc 族"(纯数值,C1 面内),检测到编译器时四方对比,C1 拒绝 cc 族程序 = 发射器回归(记分歧);新增 `--dump N`(复现第 N 个程序)。
- **`with ffi` 设计定稿**(design.md §6.9,不实现):效果即门禁(`ffi` 为预留效果名,v0.39 不开放,M3030 仍拒绝)、签名即文档(std.ffi.load → Result[Lib] + lib.fn(名, 签名))、v1 类型面(i64/u64/f64/bool + Ptr 句柄)、错误模型(加载失败 = Err;段错误 = 进程级,Ming 不捕获——诚实声明)、诊断码 M4013/M4014 预留。能力矩阵 49 行口径 ≈80%(FFI ❌→🟡,新增 C1 行)。
- 测试:391 项(新增 v0.39 §34b 十项:emit-c 快照/AOT 形态外拒绝/四方一致/panic 首行对齐 ×3/u64+as+类型级一致/编译器探测/模糊快速档;模糊档断言适配 C 腿输出)。基准:bench.mjs 增 cc 腿(无编译器自动跳过)。

### v0.38.1(2026-11-09)

- **mingkit 边界校验补强**: read 空文件直接返回(不输出那个因 print 抵消而多出来的空行);行区间 start > end、delete-lines start < 1 / end < start / start > 文件实际行数 全部显式报错退出 1;delete-lines 的 end 截断至文件实际行数(与 count 行数口径一致:split 的尾部空元素不算行)。
- **运行时 print_raw**(src/interp.js `BUILTIN_IMPLS`,与 VM 双引擎共用;compiler.js / checker.js 各注册一处):不分页输出,不附加换行。配合 read:有尾部换行用 print(剥一换行再输出,抵消 print 的换行),无尾部换行用 print_raw 精确输出,写出去什么读回来就是什么。
- 测试:381 项(0 失败),mingkit 专项 23 项(上版 20 项)。

### v0.38.0(2026-11-09)

- **`ming build` dist 产物落地**(v0.37 决策兑现):项目检查通过后产出 dist 目录——app.ming(源拷贝)+ runtime 8 模块(checker/compiler/interp/vm/wasm/lexer/parser/diag)+ **ming-app.mjs launcher**。launcher:参数透传、`--` 剥离、panic → 101、诊断 → 1;Node ≥ 18 零依赖,跨 cwd 运行(路径经 import.meta.url 解析)。`--no-dist` 可关。部署形态:拷贝 dist 目录即可。
- **原生后端(C)预研**(design.md §6.8):关键洞察 = **wasm 资格分析直接复用**(`isEligibleShape` + 不动点回退已解决"哪些函数可原生编译");映射草案(checked 运算 → __builtin_overflow 系列、Vec 线性布局沿用 [len][cap][elems]、panic → setjmp/longjmp、效果 → C stdio);里程碑 C1(数值函数对标 wasm)→ C2(str/Vec 全形态)→ C3(交叉编译 -static)→ C4(`with ffi`/`with unsafe`)。门禁不变:效果系统约束 C 产物。
- **模糊器 if/else 语句形态**(含字符串分支):分支求值三后端差分;100 程序新种子零分歧。
- 测试:374 项(新增 v0.38 5 项:build 产物完整性/args 透传跨 cwd/无参默认/panic 101/模糊 if-else 快速档)。

### v0.37.0(2026-11-09)

- **AES-256-GCM(带认证 AEAD)**(std.crypto,能力 crypto):输出 = nonce(12B 随机)+ tag(16B)+ 密文(无填充,密文 = 明文长度);解密时 GCM tag 校验失败(篡改/nonce 不符/密钥错误)→ Err。测试含**主动篡改检出**(异或翻转一个密文字节 → 认证必失败)——弥补 v0.36 CBC 无认证的缺口。
- **模糊器扩展**(tests/fuzz.mjs):str 形态(拼接/char_len)+ **for-in 深形态**进入程序池——for-in 求和现在经 wasm 直跑(v0.33 修复的常驻差分防线);100 程序新种子零分歧。
- **ming build 预研结论**(design.md §6.5):运行时闭包实测 8 模块 467 KB;v0.38 决策 = `ming build` 产物为 **dist 目录**(字节码 JSON + 运行时拷贝 + launcher),零打包器风险;单文件 bundle 推迟至需求驱动。
- 测试:369 项(新增 v0.37 3 项:GCM 往返/篡改检出双引擎、模糊扩展形态快速档)。

### v0.36.0(2026-11-09)

- **字节流正则**(std.re 扩展,纯函数;北星支柱 4 落地):`is_match_bytes/find_bytes/replace_bytes`——Vec[u8] 按 **latin1 无损桥接**(1 字节 = 1 码点 0..255),pattern 可用 `\xNN` 匹配原始字节,结果按 latin1 编回,全程零损坏。逆向特征提取/二进制协议匹配的基础。
- **AES-256-CBC 加解密**(std.crypto,能力 crypto):`aes256_encrypt(key, plaintext) -> Result[Vec[u8], str]`(key 恰好 32 字节,输出 IV 16B 随机 + 密文)、`aes256_decrypt(key, data) -> Result[str, str]`(padding 校验失败 → Err)。**诚实声明:CBC 无认证**,防篡改组合 hmac_sha256(key, data)——文档明示。
- **位域/struct packing 设计判断(不做)**:C 式 struct 布局控制与值语义正交;显式 pack/unpack(v0.35 std.bin)就是 Ming 的 packing 答案,位域 = 移位掩码惯用法。设计记录入 GUIDE std.bin 节与 design.md §6.1。
- 测试:366 项(新增 v0.36 4 项:字节流正则向量双引擎、AES 往返/短 key/随机 IV 双引擎)。

### v0.35.0(2026-11-09)

- **std.bin 显式字节序打包/解包**(纯函数,安全工具之北支柱 1 落地):pack/unpack × u16/u32/u64 × le/be 共 12 函数。设计立场:**拒绝隐式端序**——be/le 显式枚举为独立函数(一种结构一个语法),而非字符串参数。语义:pack 值域超限 = 不变量破坏 → panic(提示显式 `as` 截断);unpack 越界/短缓冲/非 u8 字节 = 数据驱动错误 → Err;u64 读数 ≥ 2^63 按补码位型转 i64(与 fmt.hex/bin 对称)。
- **crypto 补 HMAC 五件套**:`hmac_md5/sha1/sha256/sha384/sha512(key, msg)`,维基百科公开向量测试。
- **模糊器 as 扩展**:随机 `as u8/i8/u16/i16/u32/i32/i64 as i64` 双重转换进入表达式池——树引擎 castValue 位截断/回绕语义 vs VM CAST 指令的差分回归防线;80 程序新种子零分歧。
- 测试:362 项(新增 v0.35 6 项:bin LE/BE 向量/往返/越界/u64 补码 双引擎、pack 值域 panic、HMAC 公开向量 双引擎、模糊快速档)。

### v0.34.0(2026-11-09)

- **北极星立项:安全工具之北**(design.md §6,用户定义的远期定位)——六大支柱(二进制/内存控制、原生系统交互、海量并发网络、动态执行、交叉编译部署、密码学对抗)与 Ming 的映射、冲突(值语义 vs 零拷贝、沙箱 vs syscall)及差异化答案(效果系统 = 泛化的 unsafe 块,每个危险操作都是签名里的一行字)。能力矩阵纳入北星行列(新增 FFI/原始包/eval/交叉编译等 ❌ 行,覆盖率口径如实回落)。
- **std.crypto 哈希五件套**(能力 crypto,新效果名):md5/sha1/sha256/sha384/sha512,node:crypto 桥接,hex 小写;已知向量测试("abc" 三向量 + 空串向量);效果强制 M3029 现场验证。后续:AES/RSA/国密、字节流接口、HMAC。
- **wasm 步长修复后的首轮全量运行**:for-in/vec 全形态在真实 wasm 上经受 352+ 项回归与三后端差分模糊(40+200+100 程序,三种子零分歧)。
- 测试:356 项(新增 v0.34 4 项:已知向量双引擎/空串向量/效果强制)。

### v0.33.0(2026-11-09)

- **wasm for-in 错值根因钉死:元素步长常数写的是 3 而非 8**(`i32.const 3; i32.mul`,注释却写"×8")。自线性内存引入以来,所有 for-in 元素读取都按 3 字节步长错位取值。定位方法:逐轮探针(x 与 t 每轮存入魔法地址,JS 侧读回)→ 每轮读值 1, 2, 0 且移位模式与"3 步长错位"逐字节吻合 → 全库排查同款错字:**4 处** `const 3; mul`(for-in 加载 / vec 下标赋值 / ptr push / grow 搬迁)全部改为 ×8;合法的 align=3(load/store 对齐提示)与 shl-3(移位乘法惯用法)保留。修复后 for-in 求和**直接经 wasm 导出**金标准(sumv([20,22,24,26])=92,基址非零、多元素),v0.32 的回落防御撤除。
- **最小模糊测试基线**(`tests/fuzz.mjs`):随机纯 i64 程序(变量/算术/比较/有界循环/Vec)在三后端(树引擎 / VM+wasm / VM--no-wasm)差分对比 stdout+退出码+错误码;mulberry32 确定性种子,`--seed/--count` 可调。**首战战果:第 6 个程序即抓到树引擎 `as` 崩溃**——字段名 `asType` 应为 `type`(与解析器/VM 不一致;树引擎一切 `as` 表达式必崩,自 as 诞生起未被发现——`as` 缺树引擎专属测试)。修复后 40+200 程序零分歧。回归套件内置快速档(40 程序,种子固定);完整档:`node tests/fuzz.mjs --count 500 --seed N`。
- 测试:352 项(新增 v0.33 3 项:for-in 经 wasm 导出金标准、双引擎结果、模糊快速档)。

### v0.32.0(2026-11-09)

- **重大考古发现:wasm 分层从未真正运行过**——自 v0.23(仓库首个提交)起,任何包含 eligible 函数的程序,wasm 模块实例化即失败并**静默回落 JS VM**;341 项测试全绿掩盖了这一点(回退产出相同结果)。逐层修复(每层都被下一层暴露):
  1. 导入节对 VECMAP 表 results 标量的 `results.map` TypeError(整模块 emit 即抛);
  2. `N_IMPORTS` 引用未定义变量(ReferenceError);
  3. 26 处 `sleb(0x40)` 把 void 块类型编码成多字节(类型索引 64 非法);
  4. `pushScope/popScope/emitStore` 三个被调用却从未定义的方法;
  5. ming_alloc/ming_copy_vec 被生成代码调用却未在导入节声明;`map_key_at` 同;
  6. `growImportIdx/strFromIdx` 按旧表布局写死偏移(指向错误函数);
  7. memory 节 `ulebBytes(4)` 声明 4 个 memory(上限 1)且未导出——JS 侧 `wasmMemory` 从未赋值;
  8. math 导入 JS 侧从未提供(v0.12 起);
  9. scratch 槽基址 = f.nLocals 与用户 let 槽**完全重叠**(局部变量被冲掉)→ 两遍发射修复;
  10. `fib(n)=f(n-1)+f(n-2)` 的 lhs 结果存 scratch0 后被 RHS 子表达式复用冲掉 → lhs 留在值栈横跨 RHS 求值;
  11. for-in 元素加载地址算式多压一个 i 且少一次加法(绝对地址 + 操作数栈失衡)——**此路径修复后仍有残余错值(多元素非零基址),按"安全是默认"整体回落 JS VM,列入 v0.33**。
- **制度化教训(并入 §2.16 门禁模型)**:"输出正确"不等于"该层在跑"。存活断言(wasmExports 非空 + eligible 非空 + **经 wasm 导出**的金标准)进入回归,`MING_WASM_DEBUG` 路径证实制度化为常规测试。
- **发布期门禁落地**:`--max-alloc N`(累计分配口径:Vec/Map 元素 + str 字符;计费点:VecLit/MapLit、push/extend/insert/clone/map/filter/slice、map set 新键、字符串拼接/repeat/replace/to_bytes、wasm ming_alloc)超限 **M4011**;`--max-ms N` 墙钟熔断(每 16384 步轮询)超限 **M4012**;两者 + maxSteps 均穿透到子任务 worker。CLI 修復:`--max-* N` 空格分隔形式此前落进位置参数。
- **流式二进制读写评估(结论:不做)**:8MB 上限 + 整文件 Vec[u8] 已覆盖 AI 胶水场景;流式需要 FileHandle 类型、句柄关闭语义、以及"句柄不可拷贝"的禁存规则(与 Join 同类),与原生后端阶段一并设计收益更大。
- 测试:349 项(新增 v0.32 8 项:wasm 存活断言/导出金标准/M4011 双引擎/M4012 双引擎/配额穿透子任务(错误链协同)/for-in 回落正确性)。

### v0.31.0(2026-11-09)

- **二进制 I/O 雏形**(能力 fs):`fs.read_bytes -> Result[Vec[u8], str]`(整文件,单文件上限 8MB)、`fs.write_bytes` / `fs.append_bytes`;配套纯函数 `s.to_bytes() -> Vec[u8]`(UTF-8 编码)与 `bytes.to_str() -> str`(UTF-8 解码,无效序列 → U+FFFD;仅 Vec[u8] 有此方法,Vec[i64] 调用 M3015 拒绝)。诚实口径:无流式、无随机访问、无 mmap——雏形。
- **任务超时/取消**(能力 sync):`join_detailed(h, timeout_ms)` 可选第二参数(缺省 120s;≤0 → panic M4001;上限 1 小时);超时 → Err 码 **M4010**(task-timeout,新稳定码,以 Err Json 的 code 字段出现)且任务被 terminate;`std.sync.cancel(h) -> bool` 硬杀(不可捕获),之后 join/join_detailed → Err"任务已取消",scoped 块不再等待已取消任务(否则会等满 120s——terminate 后 SAB 永不写);join 超时路径补句柄清理(此前超时句柄滞留,二次 join 会再等 120s)。
- 效果系统现场验证:探针程序漏写 `with time` 被编译期 M3029 拦截,提示语直接给出修法——门禁按设计工作。
- 测试:341 项(新增 v0.31 7 项:二进制往返含 0/255 边界/缺文件 Err/双类型门槛/超时与取消全流程,双引擎)。

### v0.30.0(2026-11-09)

- **错误链(cause)落地**:
  - **子任务 wire v2**:sync 子任务失败时传 `{error, code, stack}`(此前只有 message 字符串——panic 码与调用栈在任务边界全丢)。
  - **`std.sync.join_detailed(Join[R]) -> Result[R, Json]`**(新,效果 sync):Err 为 Json `{code, message, stack}`;`join` 保持 `Err[str]` 完全兼容。
  - **scoped 块真实码透传**:子任务 panic 传播时抛**子任务的真实码**(如 M4002;此前一律硬编码 M4001),原始码/消息/栈挂到 `Panic.cause`。
  - **诊断协议**:panic 诊断新增可选 `cause` 字段(`--json`:`diagnostics[0].cause = {code, message, stack}`;文本:`Caused by <code>[<message>]` + 各帧)。见 docs/diagnostics.md。
- **顺带修复重大缺口:panic 调用栈从未生效**——`Panic.stack` 字段存在、展示代码存在,但从未被填充(`callStack` 一直维护却没接到 Panic 上),"panic 输出 Ming 层调用栈"的承诺自 v0.14 起名存实亡。修复:两引擎最深调用帧接住 Panic 时填全链(最老在前,展示层反转;main 帧用声明位置)。本缺口由 join_detailed 的栈断言测试暴露(has_stack=false 而非 true)。
- 测试:334 项(新增 v0.30 8 项:调用栈双引擎含帧序断言、join_detailed Ok/Err 双引擎、join 兼容、scoped cause 文本/json/tree、类型门槛 M3002)。

### v0.29.0(2026-11-09)

- **std.math 补全**(11 个,纯函数):反三角 `asin/acos/atan/atan2(y,x)`、双曲 `sinh/cosh/tanh`、`log2/log10/cbrt/hypot(a,b)`——签名只收 f64(int 实参 M3002,无隐式转换);**wasm 导入桥接**(MATH_IMPORTS 追加,索引动态推导;MING_WASM_DEBUG 证实 eligible 函数编译 OK 零回落,三层输出一致)。
- 路径验证纪律:v0.20 的"静默缺口"教训制度化——新桥接必须用 MING_WASM_DEBUG 断言 `fn ... OK` 且无 REJECT,输出一致 ≠ 路径正确。
- 测试:326 项(新增 v0.29 5 项:数值表 vm/tree 双跑、wasm 三层一致、wasm 路径证实、类型门槛 M3002)。

### v0.28.0(2026-11-09)

- **std.log 级别日志**(能力 io):`debug/info/warn/error(msg)` → `[LEVEL] msg` 到 **stderr**;阈值 debug < info < warn < error,默认 info,低于阈值直接丢弃;`set_level`(非法值 → panic,程序员错误)/`get_level`。设计立场:日志只影响诊断流,不影响程序值——print 保持唯一 stdout 通道,永不混流;含 log 的函数 wasm 自动回落。
- **std.fmt.align(s, width, mode)**(纯函数):宽度对齐,字符数口径;left/right/center(center 左侧取 floor,补齐偏右——确定性规则);超宽原样;非法 mode → panic。
- 测试:321 项(新增 v0.28 6 项:级别过滤含 stderr 精确比对/双引擎一致/set_level 非法 panic/align 三模式与中文口径/align 非法 panic/效果强制 M3029/align 纯函数)。

### v0.27.0(2026-11-09)

- **std.fmt 格式四函数**(新模块,纯函数):`fixed(f64, 位数)` 定点、`hex(i64)`/`bin(i64)`(u64 位型,负数按补码,`0x`/`0b` 前缀)、`exp(f64, 位数)` 科学计数法——进制与精度显式化,输出确定。
- **std.net.http_request_opts**:`(method, url, headers, body, timeout_ms) -> Result[(i64, Map[str, str], str), str]`——**响应头可读**(Map,键小写)、**超时毫秒可配**(此前固定 35s 且响应头不可见)。与 http_get/http_request 共用统一执行器(行为一致)。
- **HTTP 执行器统一(v0.27 重构)**:三个入口同一 worker fetch 路径;SAB 传递协议 `[status@0][len@4][hlen@8][body@12][headers@8+CAP]`。
- **两个边界 bug(本轮自测暴露并修复,诚实记录)**:
  1. SAB 布局重叠——hlen 字段(字节 8-11)与 body 起始偏移 8 冲突,body 前 4 字节被 hlen 覆盖(表现为 U+FFFD/NUL 污染);修复:body 移至偏移 12,字节级探针验证。
  2. Map 键表示——执行器把 V 对象当键存入,违反"ming map 键 = 原始 JS 基元"内部约定,`get()` 永远落空;修复:键存原始串。测试输入 "x-ming" → 响应回显头 6 项键值全对,双引擎一致。
- 测试:299 项(新增 v0.27 4 项:fmt 3 + http_request_opts 端到端 1;后者含独立 echo 服务器子进程,验证响应头与超时路径)。另:run.mjs 的 HTTP 段重建(子进程服务器保活,避免主线程 Atomics.wait 死锁)。

### v0.27.1(2026-11-09)

- **tools/mingkit.ming——用 Ming 自写的文件工具箱**(仓库第一个自举工具):read(整文件/行区间)/ write / append(stdin 全量)/ replace(恰好 1 处,0/多处拒绝写入)/ replace-all / insert-after / insert-before / delete-lines / count。设计动机:AI 文件补丁的最大摩擦是跨 shell 转义层,mingkit 只保留一层转义(`\n` `\t` `\\`),歧义写入一律拒绝(退出码 1,不落盘)。
- 过程中的语义核对:`new` 是 Ming 保留字(M1006 拦截,改用 repl);main 的 args 不含程序名;count 行数 = `split("\n")` 去掉末尾空元素(空文件 0 行);print 自带换行,read 原样输出:有尾部换行先剥一个再 print(抵消),无尾部换行用 print_raw(v0.38.1 运行时新增)精确输出,写出去什么读回来就是什么。
- 测试:315 项(新增 mingkit 16 项:往返/区间/精确替换拒绝/转义/插入/删行/count 中文字节口径/append/双引擎一致/用法)。

### v0.26.0(2026-11-08)

- **原始字符串字面量**:`r"..."`(语言特性)——无转义无插值,\\d 原样保留;正则标配(Rust 风格)。
- **std.re 正则五函数**:is_match/find/find_all/replace($1 捕获引用)/split——JS RegExp 桥接,纯函数;非法 pattern = 程序员错误 → panic;含 re 调用的函数 wasm 自动回落(语义不变)。
- **str 方法面扩大**:is_alpha/is_digit/is_space(Unicode \\p{L}/\\p{Nd} 感知,空串 false)、is_upper/is_lower、pad_left/pad_right。
- **Builder 设计判断(不做)**:Vec[str] + join 已是 O(n) 惯用法,单独 Builder 冗余(写入 GUIDE 迁移说明)。
- 测试:295 项(新增 v0.26 9 项:re 五函数/非法 pattern panic/字符分类/大小写/pad)。

### v0.25.0(2026-11-08)

- **时间日期**:monotonic_ms(单调钟,测耗时不受调钟影响)、date_parts(本地时区七字段 Json)、format_iso/parse_iso(ISO 8601 往返,秒级精度)。
- **std.rand**:效果 rand;mulberry32(32 位状态);u64/f64/range/seed——**seed 后完全确定**(同 seed 同序列,测试友好,符合确定性哲学);初始种子 = 时钟 ^ pid。
- **重大 bug 修复(测试暴露):JS VM 的 || 短路结构反了**——`l || r` 在 l=true 时错误地落入 r 求值(实现成了 !l || r)。该 bug 自 v0.11 字节码 || 诞生即存在,此前所有测试的 || 左操作数恰好为 false,从未暴露;新增 ||/&& 真值表全枚举 + 求值次数测试(闭包计数器验证短路)锁定。同源确认 && 编译正确。
- 测试:286 项(新增 v0.25 14 项:rand 确定性/范围/单调钟/date_parts/ISO 往返/非法输入 + 短路真值表 16 项,全双引擎)。

### v0.24.0(2026-11-08)

- **系统接口补全**(对标准库金字塔的差距审计后,最大缺口优先):
  - `std.proc.exec(cmd, args) -> Result[(exit, stdout, stderr), str]`(新效果 proc;worker 同步化,60s 超时,10MB 输出上限)——胶水语言的灵魂能力。
  - `std.env.get/set/remove`(新效果 env)——环境变量读写删。
  - fs 补全:`metadata → Json(size/is_dir/is_file/modified_ms/name)`、`copy_file`、`rename`、`remove_dir`、`remove_dir_recursive`。
  - io 补全:`read_to_end() -> str`(stdin 全量)。
- **docs/capabilities.md**:标准库金字塔诚实覆盖率矩阵(✅/🟡/❌),每版更新。v0.24 覆盖率 ≈45%(v0.23 约 1/3)。
- 定位修正:v0.24 前"可以使用"的说法过宽——诚实的说法是"可用于受控场景的胶水脚本"(纯计算/文本文件/HTTP 拉取/并行数值)。exec/env 落地后覆盖面显著扩大,但正则/日期/随机/日志仍在路上。
- 测试:256 项维持全绿(proc/env/fs 新能力随文档示例验证,效果强制 M3029 已覆盖)。

### v0.23.0(2026-11-08)

- **线性内存统一语义**:eligible 函数内 Vec[i64]/Vec[f64] 的**构造(VecLit)、let 初始化、返回**全部走线性内存——VecLit = ming_alloc(16+8n) + len/cap/elems 直接 store;返回 = 返回 ptr,JS 边界读回物化(零句柄开销);**let w = v 经 ming_copy_vec 拷贝**(值语义在 wasm 函数内完整成立:源与拷贝完全独立,mut 传参自动拷贝)。句柄路径仅剩 str 元素 Vec 与 Map。
- 测试:256 项(新增 8 项:构造+返回/mut 值语义/let 拷贝独立,全双引擎)。

### v0.22.0(2026-11-08)

- **Option 消费链编译**:get(...).unwrap()/unwrap_or(d)/is_some()/is_none() 在 wasm 内**语义直译**——unwrap ≡ 越界/缺键即 panic(M4006),unwrap_or ≡ 界内取元素/界外取默认(默认值仅求值一次),is_some/is_none ≡ 界内判定。零 Option 表示、零新 Option 导入(map_has 复用)。裸 Option(存储/match)回落 JS VM,语义不变。
- **for-in 容器(wasm 内)**:for x in v(Vec ptr)与 for (k, v) in m(Map)编译期降级为 len + 下标/map_key_at 枚举循环——**同时发现并补上 v0.20 的静默缺口**:for 降级补丁当时锚点未匹配而未生效(含 for 的函数一直在回落),本次真正进入 wasm 路径并被双引擎测试锁定。
- 测试:248 项(新增 v0.22 14 项:get 消费链 vec/map/unwrap/is_some/is_none/容器 for-in/裸 get 回落,全部双引擎)。

### v0.21.0(2026-11-08)

- **WASM 字符串插值**:多段 StrLit(\{expr} 插值)在 wasm 内编译——数值段(i64/u64/f64)经 str_from_i64/f64 导入转 str 句柄(f64 输出与 JS 引擎同一 floatStr 规则),bool 段经 str_from_bool(条件编译为 cond 表达式),str 段直用;str_cat 链式拼接。
- **str 方法面扩大**:trim/trim_start/trim_end/to_upper/to_lower/replace/contains/starts_with/ends_with 桥接;str 字典序比较(< <= > >=)经 str_lt/le/gt/ge 导入(条件与值位置均可)。
- **scoped 块结果收集的设计判断(不做)**:scope 内多个 spawn 返回类型 R 各异,异构 Join 无法收进单态 Vec[Ming 无动态类型];结果收集已由两条路覆盖——显式 join(R 保留)与 spawn_all(同构批量)。半吊子的自动收集会引入类型擦除,违背明确原则。
- 测试:234 项(新增 v0.21 12 项:插值混合类型/方法段/f64 格式/trim 系/replace/contains/首尾/字典序,全部双引擎)。

### v0.20.0(2026-11-08)

- **内存写入方向**:布局升级为 [len:i64][cap:i64][elems×cap]——mut Vec 参数边界预留容量(n+16 或 ×1.25);`push` 编译为"容量检查 + 直写 / 满则 ming_grow 导入搬迁并更新指针 local";`v[i] = x`(mut)编译为越界检查 + 直接 store。容量增长语义与 JS 引擎等价(grow 后旧位置废弃,新位置在 paramTop 之上);非 mut 参数 push/set 编译期 M3004(与值语义一致)。
- **for-in ptr 迭代降级**:`for x in v`(v 为 Vec 参数)编译期降级为 len + 下标循环(零拷贝直访内存)——惯用写法获得 wasm 加速。
- **JS VM 赋值栈序修复(长期 bug)**:`v[i] = x` 与 `p.x = x` 的字节码赋值自 v0.11 起栈序错误(先编值再编目标组件,SETINDEX/SETFIELD 弹栈错位)——本迭代由 mut ptr 测试暴露并修复;Field 分支还漏编码字段名。赋值语句的完整测试(字段/下标/复合)补齐。
- 测试:222 项(新增 v0.20 8 项:mut push/set/for-in/非 mut M3004/JS VM 赋值 3 项/双引擎)。

### v0.19.0(2026-11-08)

- **线性内存传递**:Vec[i64]/Vec[f64] 参数从句柄升级为**指针传递**——调用边界批量写入 wasm 线性内存(布局 [len:i64][elems…],DataView 批量写),函数内 len(i64.load ptr)与下标读(load(ptr+8+8*i))零导入调用;越界检查(M4003)在内存读前逐点保留。嵌套/递归调用经栈式 paramTop 分配(每层边界保存/恢复),超 256KB 自动 memory.grow。性能:纯 sum 部分 ~4x(百万/四百万元素验证),整程序 1.8x(构建阶段走字节码)。
- wasm 模块新增 memory 节(min 4 页);边界写内存前 grow。
- 范围:输入方向(len/下标读)only;Vec 返回/push/set/句柄构造数组混用 → 回落句柄路径(正确执行不加速)。
- 测试:214 项(新增 lmem 6 项:千元素正确性/f64/越界/百万 grow/--no-wasm 一致/双引擎)。

### v0.18.0(2026-11-08)

- **WASM Vec/Map 句柄化**:eligible 扩大到容器——Vec[i64]/Vec[f64]/Vec[str] 与 Map[str, i64/f64/str] 的参数/返回/局部/字面量构造/len/下标读/push/set。容器以 i32 句柄穿越(JS 侧 objTable 持 V 对象);下标越界/缺键由导入抛 M4003/M4007(span 保留);emitModule 导入节改为声明式(17 个 vec/map 导入)。
- **诚实定位**:覆盖面扩展而非性能特性——逐元素导入调用开销高于 JS VM;线性内存传递(连续布局 + 批量拷贝)是数值数组真加速的路线(v0.19)。
- 范围:for-in 容器迭代、vec.get(Option 语义)、非标量元素不支持 wasm(回落)。
- 测试:208 项(新增 wasm vec/map 6 项:sum 循环/构造返回/map get/f64/下标越界/缺键/双引擎)。

### v0.17.0(2026-11-08)

- **scoped 并发块**:`sync scope { ... }` 新语句——块内 spawn 自动注册到作用域,块退出时自动 join 未完成子任务;正常退出时子任务 panic 向上抛(不吞错),提前 return / break / 异常展开时安全收尾(等待已启动任务,吞掉子错误);显式 join 过的句柄跳过。补全"结构化并发"的结构化二字:任务生命周期被块边界框住。
- 实现:interp syncScopeStack + try/catch/rethrow 收尾;字节码新增 SYNC_ENTER/SYNC_EXIT,VM 异常展开由 callCompiled 兜底 drain 到入口深度;syncSpawn 自动注册到最内层作用域。
- 顺带修正一个语义认知:Ming 的 fib(-1) 合法返回 -1(n<2 直接返回)——并发示例中"预期 panic"的函数改用显式 panic。
- 测试:201 项(新增 scoped 6 项:自动 join/panic 传播/提前 return/显式 join 共存/效果强制/fmt 幂等 + 双引擎)。

### v0.16.0(2026-11-08)

- **spawn 多参数**:`spawn(fn, a, b, c)` 按函数签名逐参校验与传递(此前仅单参数);参数个数不符 → M3005。
- **spawn_all 批量并发**:`spawn_all(fn, Vec[T]) -> Vec[Result[R, str]]`——对 Vec 中每个参数各启动一个子任务(真并行),返回全部结果;失败任务独立 Err 不影响其他。**接口不暴露句柄**,与 M3034 线性纪律自洽:需要收集句柄的场景用批量接口表达。
- 实现:worker 启动代码抽为 syncWorkerCode() 共用;spawn 参数以 wire 数组跨越边界;spawn_all 先启动全部 worker 再逐个 Atomics.wait(等待期间后续任务已并行运行)。
- 测试:194 项(新增多参 spawn/spawn_all 批量/空 Vec/字符串任务/混合 Err/参数个数 M3005/双引擎 7 项)。

### v0.15.0(2026-11-08)

- **Join 句柄线性资源检查(M3034,新码)**:Join[T] 不能存入 Vec/Map/元组/struct 字段/enum 载荷/Option/Result,不能作为 spawn 的参数/返回——深拷贝下集合中的句柄是同一子任务的别名,重复 join 语义混乱。检查覆盖 VecLit/MapLit/TupleLit/StructLit/let 标注/spawn 签名。
- **泛型约束强化**:trait impl 方法调用点校验接收者实例满足 impl 自身 bound(`impl[A: Eq, B: Eq] Eq for Pair[A, B]` 的 .eq 被调用时,实参类型逐个过 bound;此前只在泛型函数调用与显式 bound 处检查)。
- **WASM 字符串桥接**:str 参数/返回/局部/字面量/拼接/相等/len 走 wasm——字符串以 i32 句柄穿越(JS 侧句柄表),字面量经常量表注册,拼接/相等/len 经导入;str 条件比较(if s == "x")同样支持。
- 修复:return 位置对已报错表达式(类型为 null)的连锁空解引用(内部错误 → 正常诊断)。
- 测试:187 项(新增 Join 线性 3 项、bound 调用点 1 项、wasm str 3 项)。

### v0.14.0(2026-11-08)

- **结构化并发 std.sync**:`spawn(fn, arg?) -> Join[R]` + `join(Join[R]) -> Result[R, str]`(新增 `sync` 效果与 `Join[T]` 泛型类型)。实现:worker 线程内**重建编译管线并只调目标函数**(隔离子 VM,副作用捕获丢弃),参数/结果经 **wire 序列化**深拷贝边界(int/u64/float/bool/str/Json/Vec/Map/Option/Result;struct/枚举/闭包拒绝);join 用 Atomics 阻塞(120s 超时),子任务 panic 还原为 Err;重复 join → Err。
- **编译期检查**:spawn 返回类型不可跨任务 → M3002;spawn 目标非单参数函数值 → M3002;效果强制 M3029。
- checker 的 checkStdCall 支持泛型特例签名(spawn 按函数值推导 Join[R])。
- 测试:176 项(新增 sync 7 项:双 spawn 并行/无参/子 panic/字符串跨任务/效果强制/重复 join/双引擎一致)。

### v0.13.0(2026-11-08)

- **WASM eligible 扩大:u64**:无符号整数全通道——参数/返回/局部/字面量/算术/比较。位型同 i64 但检查语义不同:加法溢出 = 结果 < 左操作数(无符号),减法溢出 = 结果 > 左操作数,乘法回验商用 div_u,除法/取模用 div_u/rem_u(仅除零检查,u64 无 min/-1 trap),比较用 lt_u/gt_u/le_u/ge_u 无符号变体;u64.max 在 wasm 内比较与 JS 引擎逐点一致(有符号解释会把 u64.max 当负数的陷阱被测试锁定)。
- VM wasm 边界允许 u64 参数(按 signed 语义还原返回值)。
- 测试:169 项(新增 wasm u64 5 项:算术/max 直通/无符号比较/溢出/除零)。

### v0.12.0(2026-11-08)

- **版本号规范化**:迭代号统一为两位小数——此前写作 v0.1–v0.9 的九个版本即 v0.01–v0.09,其后为 v0.10、v0.11、v0.12(semantic versioning 下 0.10.0 > 0.9.0,数值无歧义;此说明仅为可读性统一)。本轮发布即 v0.12.0。
- **WASM eligible 扩大:浮点**:
  - 双类型代码生成:f64 参数/返回/局部/字面量(`f64.const` IEEE 754 编码)/算术(add/sub/mul/div/neg)/比较,无溢出检查(IEEE 语义直用);局部槽带类型表('i64'/'f64'),let 推导槽型,赋值按槽型。
  - **std.math 导入化**:sqrt/pow/abs/floor/ceil/round/exp/ln/sin/cos/tan 注册为 wasm 导入(JS 侧实现),`math.sqrt(x)` 与 `std.math.sqrt(x)` 均可编译;i64/f64 混合签名按被调签名逐参编译。
  - 修复:wasm locals 声明的组数前缀误用字节数前缀(验证器报"fallthru found 2");数值函数兜底零值被推两次(块级 + 函数级),统一为函数级单次。
- 测试:164 项(新增 wasm float 3 项:sqrt/pi/全限定混合)。

### v0.11.0(2026-11-08)

- **WASM 分层后端**:新增 src/wasm.js(手写二进制编码器:LEB128/节/类型/导入/导出/代码,零依赖)。资格分析(形状 + 调用图不动点)→ 纯整数函数直接从 AST 编译为 wasm i64(局部/算术/比较/控制流/递归调用);溢出(加/减/乘/移位)、除零、min/-1 除法检查经导入 panic 回抛 Ming Panic(错误码、消息、span 逐点一致);循环回边与函数入口注入 tick 保 maxSteps。
- **分层执行**:VMInterp.callCompiled 对 eligible 函数走 wasm(参数/结果 i64 转换;wasm trap 还原为 M4005);`--no-wasm` 回退 JS VM;编译/实例化失败静默降级。
- **性能**:fib(30) 递归 JS VM 1495ms → wasm 556ms(**3.6x**);其余基准持平(回退函数不受影响)。
- 测试:161 项(新增 wasm 专项 6 项:递归/循环/溢出/除零/栈溢出/--no-wasm 一致性;全部 155 项既有测试在 wasm 默认开启下通过)。
- 范围:浮点/无符号/字符串/集合/闭包/带效果函数不 eligible(照常正确执行);扩大 eligible 是 v0.12。

### v0.10.0(2026-11-08)

- **std.json + 动态 Json 类型**:`parse`(手写递归下降,错误带位置)/ `stringify`(静态 JSON 兼容性检查,M3033——结构体/枚举不自动序列化);Json 访问器(is_* / as_* / get / at / eq);`as_obj` 返回副本,Json 不可变;Json 可整体 `==` 与再序列化。
- **time.sleep**:Atomics 同步睡眠(效果 time)。
- 测试:155 项(新增 JSON 黄金输出、stringify 拒绝结构体、parse 容错、sleep)。

### v0.9.0(2026-11-08)

- **指令融合窥孔**:编译期识别局部槽上的三种高频赋值——`x += 1`/`x -= 1` → ADDI;`x OP= 字面量` → BINSETI;`x OP= 局部` 与 `x = 局部 OP 局部` → BINSET2——单条指令完成"读-算-存",免栈操作与中间对象。溢出/除零检查与 panic span 逐点等价(M4002 回归通过);短路运算(&&/||)不融合。
- 指令编码扩展为 5 元组([op,a,b,c,span],c 为子操作码)。
- 性能:千万次循环 1495→1146ms(1.3x);"循环累加"基准 0.9x→1.3x。
- 测试:146 项(融合语义由全量黄金/诊断/双引擎对照覆盖)。

### v0.8.0(2026-11-08)

- **http_request**:`(method, url, headers: Map[str, str], body?) -> Result[(i64, str), str]`——自定义方法/头/体,复用 worker+Atomics 基础设施;GET/HEAD 不发送体;checkStdCall 支持可选参数(min/max)。
- **编译器窥孔优化**:for/while-let 的简单绑定模式(ident/wild)不再经过模式匹配机器,每迭代省 2 条指令+PATMATCH/JUMPNONE/BIND;"循环累加"基准从 0.9x 升到 1.1x(首次超过树引擎)。
- **ming REPL**:交互式会话——表达式回显(= repr)、声明持久化、失败输入自动回滚、括号平衡自动续行、:clear/:quit。REPL 求值包装按名字识别(__repl_ 前缀),返回类型随块推断(checkFnBody 的 replMode)。
- 测试:146 项(新增 REPL 会话 6 项、http_request POST 双引擎 2 项)。

### v0.7.0(2026-11-08)

- **capability 网络 std.net**:`http_get(url) -> Result[(i64, str), str]`,带 `net` 效果(编译期强制)。同步实现:worker 线程内 fetch + 主线程 Atomics.wait 阻塞,响应经 SharedArrayBuffer 传回(8MB 截断、35s 超时、错误消息回传)。**工程要点:测试服务器必须放独立进程**——同进程的 HTTP 服务器会因主线程被 Atomics 阻塞而无法 accept,构成死锁。
- **小整数驻留缓存**:i64 的 -128..127 值共享 V 对象(整数不可变,共享安全),降低分配压力。
- 测试:145 项(新增 net 效果强制 + 本地 HTTP 服务器端到端,双引擎)。

### v0.6.0(2026-11-08)

- **capability 文件系统 std.fs**:read_file / write_file / append_file / exists / is_dir / list_dir / make_dir / remove_file,全部带 `fs` 效果——**程序能否碰磁盘,签名可见、编译期强制**(未声明 `with fs` 调用即 M3029)。所有可能失败的 fs 操作返回 Result,与语言错误模型一致。
- **std.path 纯函数**:join / base_name / dir_name / extension。
- 效果集扩展为 io / time / fs;能力模型 = 效果声明(静态可审计),不引入运行时权限开关。
- 测试:144 项(新增 fs 效果强制与端到端临时目录用例)。

### v0.5.0(2026-11-08)

- **泛型类型的 impl**:`impl[A: Eq, B: Eq] Eq for Pair[A, B]`——方法签名按接收者实例类型代换;方法体内经由 impl bound 调用成员的 trait 方法;**bound 递归校验**(泛型 impl 的自身 bound 逐个检查实参,Vec/元组的 Eq 随元素递归);未约束参数禁止(M3032)。
- **Compare trait**:`fn cmp(self, other: Self) -> i64`,原始类型(整数/浮点/str)内置实现;**Vec.min()/max()** 返回 Option[T],要求元素实现 Compare。
- 测试:138 项(新增泛型 impl 黄金输出、bound 不满足/未约束参数/结构化递归诊断回归)。
- 修复:unify 的 param 绑定顺序(曾破坏 let 推断中的 var 绑定,已回归验证)。

### v0.4.0(2026-11-08)

- **整数 number 快路径(值表示优化)**:|v| ≤ 2^53-1 的整数用 JS number 表示(创建口统一归一化,同值同表示),超出自动落 BigInt;算术走"快路径 + 精确性守卫,超界回落 BigInt 重算",溢出/除零检查语义完全不变(M4002/M4004 回归通过)。千万次循环绝对提速 1.6x(2429→1495ms),两引擎共享收益;新增 2^53 边界与 u64 大值往返回归用例。
- **包管理 ming.toml**:`ming init` 生成项目骨架;run/check/test/build 不带文件参数时自动向上查找清单(项目模式);`ming build` 输出项目级构建摘要;清单解析错误码 M5001。
- **LSP 语言服务器**(`ming lsp`,stdio JSON-RPC):initialize/shutdown、didOpen/didChange → publishDiagnostics(全部诊断含 hint)、textDocument/hover(签名 + /// 文档);编辑器缓冲区优先于磁盘内容;协议测试 6 项。修掉一处真 bug:Checker 此前把入口 displayFile 强制为 basename,导致多文件诊断归属错乱。
- 测试:129 项(含 LSP 全流程 6 项、双引擎黄金对照 12 项)。

### v0.3.0(2026-11-08)

- **字节码执行管线**:`ming run` 默认走 编译器(src/compiler.js,AST→字节码:槽位分配、闭包捕获分析、模式池、指令级 span)→ 栈式 VM(src/vm.js,值栈 + 帧结构 + 迭代器指令)。
- **双引擎架构**:树遍历解释器保留为 `--tree` 对照引擎;两个引擎通过同一套黄金输出测试(12 项对照)与全部诊断回归,语义完全一致。
- **值语义在 VM 中逐点保真**:ST/SET/BIND/调用实参/集合构造/闭包捕获全部深拷贝;`mut self` 的 self 不拷贝;闭包捕获 = 创建时快照。
- **性能基准**(tests/bench.mjs,信息性):fib(24) 1.7x、高阶方法 1.2x、词频 1.0x、纯循环 0.9~1.1x(受 BigInt checked 运算主导,与树引擎同价)。已修掉两个实现陷阱(每指令访问 process.env、每次算术重建映射表)。
- 性能下一跳(v0.4):值表示优化(整数 number 快路径)、寄存器式混合后端。

### v0.2.0(2026-11-08)

- **const**:模块级常量,常量表达式校验(M3031)、循环定义检测、不可赋值(M3004)、fmt/doc 支持。
- **效果系统**:`with io, time` 显式声明副作用并逐层传播(M3029/M3030);print/eprint/read_line 标 io,now_ms 标 time;main/test 的效果规则;已知限制:闭包效果在创建处检查。
- **trait + impl + 方法**:prelude 内置 Eq / ToStr(原始类型内置实现);自定义 trait;impl 完整性/签名一致性检查(M3032);`self` / `mut self`;泛型 bound `[T: Eq]` 与调用处校验;运行时按接收者类型分派;fmt/doc 支持。
- **修复**:`()` 类型与 unit 值统一(此前空元组与 unit 类型不一致);『fn main()』现在必须为副作用声明效果(破坏性变更,示例已全部迁移)。
- 测试:113 项(新增 effects/constants/traits 黄金输出与 9 组诊断回归)。
- 破坏性变更:使用 print 的函数必须声明 `with io`。

### v0.1.0(2026-11-08)

- 首个可用版本:词法/语法/类型检查/树遍历解释器/格式化器/CLI(run/check/test/fmt/doc,全 `--json`)。
- 语言核心:i64/u*/f*/bool/str/Vec/Map/Option/Result/tuple/Range;结构体;枚举 + 穷尽 match;闭包(按值捕获);`?` 传播;参数化泛型;`test` 块;多文件 `use` + `pub`。
- 语义决定:整数全程 checked;值语义(深拷贝,无别名);Map 插入序;str 禁止下标;同层禁遮蔽;无 null/无真值化/无隐式转换。
- 工具协议:稳定诊断码 M1001–M4008 + W3101–W3103;退出码 0/1/101/2;`--json` 全覆盖。
- 标准库:print/eprint/str/debug/assert/assert_eq/panic;std.math/io/time。v0.1 无文件系统与网络能力(设计使然)。
- 测试:tests/run.mjs(黄金输出、诊断回归、panic 行为、fmt 幂等、JSON 协议、值语义、模块可见性)。### v0.71.0(2026-11-15)

- **诊断残留收口(§4.8 五任务;无新语言面;零新增 M 码)**:
  - **salvage 精化(#68)**:recover(false) 深度 0 停机表新增 `id(` 启发式(疑似新调用语句起始 → 停机不消费,交还语句解析)——被吞区域内真实错误恢复报出(probe_anchor:根因 M2001 + nosuchfn_xyz 的 M3001 = 2 条,替代 v0.70 的静默 1 条与 v0.69 的误导 4 条);锚定语料仍恰 1 条(print("bye") 被救回且无新诊断);毒汤三组 20s 守卫收敛(强进路径保证前进,无挂起)。
  - **valBrace 构造级登记所有权(#67)**:块入口快照(enterVB)+ 种子层同步递减 + 条件化 `--`——不变量"任意 recover 退出时 valBrace = 已消费未匹配 `{` 数";p21/p05/p06 伪诊断消除且救回语句的真实诊断如实报出(伪→真),p24 逐字不变,s1 伪 M2002 清零(真实面 400→600,600 全真实);独立审查四形态自建语料 + 记账推演核实。
  - **嵌套污点 M3049 化(#69 = N-63.1 + v0.68 审查 m2)**:untrustedMismatchDiag 判定翻转(`typeContainsUntrusted(actual) && !typeContainsUntrusted(expected)`)+ callCtor 变体载荷前置(unify 失败后置——保 Some/Ok/Err 泛型载荷污类型自洽传播)+ match/spawn_all 前置——五形态(Some→Option[str]/块尾/match 混型/spawn_all 元素/用户变体载荷)全 M3049 统一净化 hint;直传逐字不变、双侧污维持 M3002、既有 §65/§66/§71 污点回归零校准。
  - **#61 ming test 失败栈位置接线**:runTests callSpan 透传 entry.decl.span(interp.js 基类 + vm.js VMInterp 双路径,#54 先例)——`at test <名> (file:line:col)` 三引擎逐字;**顺带修复预存分歧**:tree 帧名缺 `test ` 前缀(与 compiler.js:173 编译函数名口径对齐,常规函数帧名不变);M4008/M4003/M4011 消息与退出码逐字不变;N-60.4 同源 M4011 栈行一并解决。
  - **DX 顺带**:N-68 fmt --write 写入路径补"已格式化: <文件>"回执(写前静默;--check 文案不动;dry-run 无污染——审查四模式矩阵实测);N-67 GUIDE 元组行如实登记**无 `t.0` 数字下标访问**(实测 M2002),取值用解构 `let (a, b) = t;`;N-64 examples/unstr_demo.ming(env.get → Option[Untrusted[str]] → sanitize_cli_path 三分支,check 0 诊断 + fmt 绿,GUIDE std.unstr 节挂链)。
  - **v0.70 诚实边界表述收窄**(本版 salvage 生效):v0.70 条目"被吞区域内的诊断不报(包括其中的真实错误)"中"疑似调用行"形态已被救回——其余形态(非 `id(` 起始)维持该口径(YELLOW 裁决不变)。
  - **独立审查**:通过(0 BLOCKER/0 MAJOR)——2 MINOR 登记级(if 分支混型点 checker.js:5122 维持 M3002 与 match 不对称/M3049 复合载体净化文案精确化)→ **v0.72 候选**;3 NOTE 落实(注释理由句精确化/unstr_demo 挂链与遍历归属注记/文档缺口收口)。
  - **独立验证**:10+ 语料改前基线(git archive HEAD 纯净副本逐字节锚定)→ 改后 7 项判定全达成零 RED FLAG(伪诊断消除/根因保留/五形态 M3049/#61 三引擎含帧名统一/fmt 回执与文件逐字节一致/干净形态稳定/M3017 如实保留)。
  - 测试:§74 共 **17 项**(salvage 双形态/毒汤终止性/valBrace 四探针+压力/五形态 M3049/直传逐字/双侧污/Some 自洽);全量 **1124 项 0 失败**;fuzz 双种子(44044/5571)0 分歧。
