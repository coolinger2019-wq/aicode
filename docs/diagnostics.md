# Ming 稳定诊断码表(v0.15.0 起;随版本持续维护)

诊断码是 Ming 工具链对外协议的一部分:**已发布的码含义不变**;新码只增不改。v0.27-v0.30 无新增码(错误链复用既有码面,新增可选字段)。
所有命令 `--json` 时输出 `{code, name, severity, message, file, line, col, endLine, endCol, hint?}`。
v1.1 起 `ming check --proof-format smt-lib` 开启时,义务诊断(M3045/W3105)additive 携带 `proof_obligation_id`(`vc:<函数名>:<序号>`)与 `solver_status`(Ming 内部 QF_LIA 证明器口径:`unsat`/`sat`/`unknown`——非外部求解器结论);不带该旗标时既有输出逐字节不变(语义见 docs/proof-protocol.md)。

**运行时 panic 的错误链(v0.30)**:当 panic 由下级错误引起(scoped 块子任务 panic 传播到主任务),panic 诊断额外携带可选 `cause` 字段:

```json
{
  "code": "M4002", "message": "scoped 子任务失败: 整数+溢出: ...",
  "cause": {
    "code": "M4002",
    "message": "整数+溢出: ...",
    "stack": ["at victim (main.ming:4:1)"]
  }
}
```

文本格式对应 `Caused by <code>[<message>]` + 每帧 `  at 名 (file:line:col)`。`std.sync.join_detailed` 把同样的链以 Json 形态交给程序(`Err` 分支:`{code, message, stack}`)。cause 只增不改:无下级错误的 panic 不带该字段。

## M1xxx — 词法

| 码 | 名称 | 含义 |
|-----|------|------|
| M1001 | unexpected-character | 无法识别的字符 |
| M1002 | unterminated-string | 字符串/插值未闭合 |
| M1003 | invalid-number | 数字字面量或其后缀非法 |
| M1004 | invalid-escape | 非法转义(可用:\n \t \r \0 \\ \" \u{...} \{插值}) |
| M1005 | unterminated-comment | 块注释未闭合(支持嵌套) |
| M1006 | reserved-word | 使用了保留字(为未来版本预留) |

## M2xxx — 语法

| 码 | 名称 | 含义 |
|-----|------|------|
| M2001 | unexpected-token | 位置上不允许该 token(另复用于解析深嵌套守卫(v0.73):消息"表达式嵌套过深(>120 层)",语义为结构超限而非 token 错位) |
| M2002 | expected-token | 缺少期望的 token(常见:缺 `;`、缺 `}`、`==` 写成 `=`) |
| M2003 | invalid-pattern | 模式非法(let 只支持 名字/_/元组;可反驳模式用 match) |
| M2004 | invalid-lambda-params | 闭包参数必须是标识符 |
| M2005 | chained-comparison | 比较链禁止(`a < b < c` → 用 `&&`) |
| M2006 | duplicate-parameter | 重复的参数名 |
| M2007 | invalid-assignment-target | 赋值目标必须是 变量/字段/下标 |
| M2008 | invalid-effect-param | v1.09.0(ADR-021 §1/§2):效果参数文法非法——① 非参数化效果带参或参数形态错配——参数化形态**仅** `fs` 位置 `fs("路径模式")`、`net` 键名 `net(host = "...", scheme = "...")`、`exec` 键名 `exec(allow = [...])`;其余效果(`io`/`time`/`env`/`rand`/`crypto`/`sync`/`eval`/`ffi`/`unsafe`/`asm`/`async`/`host` 及裸 `proc`/`exec`)写位置或键名参数一律 M2008(`net("...")` 位置形态与 `fs(host = ...)` 键名形态同 M2008;P2-3c 显式无界设计,`env("KEY")` 键级白名单未实现、独立 ADR 候选);② fs 参数文法超出三形态:空串、任何位置的 `?`、中段 `*`(通配仅允许尾段 `/*` 与 `/**`)。合法形态:精确路径 `fs("/data/x.csv")`、目录前缀 `fs("/data/")`(授其下全部含子目录与目录自身)、显式通配尾 `fs("/data/**")`(≡ 目录前缀)或 `fs("/data/*")`(仅直接子项)。参数必须是纯字符串字面量(禁插值/拼接,注入卫生同 asm 先例,非字面量报 M2001)。**P2-3a(安全修复)**起路径匹配前按词法规范化:`\`≡`/`、`.`/`..` 折叠(相对保留前导 `..`,绝对/盘符/UNC 根处钳制,前导 `..` 模式不向上逃逸)、win32 仅 ASCII 大小写折叠;目录模式 `dir/`/`dir/**` 含目录自身;模式后缀通配仅认原始 `/`(`fs("data\\")` 是精确 `data`,非目录前缀);**不解析符号链接/junction/8.3 短名**(P2-3a2 独立 ADR 登记为已知洞),POSIX 字面反斜杠别名残余见 M3054;推荐仍先过 `std.unstr.sanitize_path`;P2-3b 起 exec allow 元素仍为纯字符串字面量,按是否含 ASCII 空白区分 legacy 基名条目与精确 argv 模板条目(空串/纯空白条目合法但永不匹配,文档化 fail-closed) |

## M3xxx — 类型与语义

| 码 | 名称 | 含义 |
|-----|------|------|
| M3001 | cannot-find-name | 名字未定义(带最近似建议)或跨模块不可见(非 pub) |
| M3002 | mismatched-types | 类型不匹配(Ming 没有隐式转换) |
| M3003 | cannot-infer-type | 无法推断(空集合/闭包参数/裸 None;加标注) |
| M3004 | assignment-to-immutable | 修改了非 mut 绑定(含会修改接收者的方法) |
| M3005 | wrong-arg-count | 参数个数不符 |
| M3006 | unknown-field | 结构体无此字段 / 该类型不支持字段访问 |
| M3007 | non-exhaustive-match | match 不穷尽(守卫分支不算覆盖) |
| M3008 | invalid-operands | 运算符不支持该操作数(bool 用 && ||;字符串只支持 +) |
| M3009 | duplicate-definition | 重复定义(项/字段/变体) |
| M3010 | break-outside-loop | break 在循环外 |
| M3011 | continue-outside-loop | continue 在循环外 |
| M3012 | cannot-interpolate-type | 插值只支持 int/float/bool/str(其他用 debug(x)) |
| M3013 | int-width-mismatch | 整数宽度/符号不匹配(用 as 显式转换) |
| M3014 | condition-not-bool | 条件不是 bool(没有真值化) |
| M3015 | unknown-method | 方法不存在(内置方法表见 GUIDE) |
| M3016 | shadowed-binding | 同层作用域重复绑定 |
| M3017 | missing-return | 有返回类型的函数存在不产生值的路径 |
| M3018 | generic-op-unavailable | 泛型参数上无操作(v0.1 泛型是参数化的;traits 在 v0.2) |
| M3019 | invalid-cast | as 只支持数值类型(str→数字用 parse_i64) |
| M3020 | cannot-index | str/元组不支持下标(用 get/chars/解构)。(v1.00.0-rc.2 注记,ADR-012 清单 1:`Untrusted[Vec[u8]]` 下标读已解锁为 `Untrusted[i64]`,该类型停止触发;本码对其余形态——str/元组/Ptr/污 Map/索引赋值位——照发,码号不改不删) |
| M3021 | not-callable | 调用了非函数值 |
| M3022 | unknown-import | 模块文件不存在或 std 模块名错误 |
| M3023 | missing-main | run 需要入口 main 函数(最多一个 `Vec[Untrusted[str]]` 参数——v0.82 ADR-008 元素级污点) |
| M3024 | unknown-variant | 枚举变体不存在 / 模式限定名不符 |
| M3025 | import-cycle | 模块循环导入 |
| M3026 | cannot-iterate | for 只支持 Vec / Map / str / Range |
| M3027 | missing-field | 结构体字面量缺字段(没有默认值) |
| M3028 | refutable-let-pattern | let 中使用可反驳模式(用 match / while let) |
| M3029 | undeclared-effect | 调用需要未声明的效果:给签名加 `with io, ...` 并逐层传播 |
| M3030 | unknown-effect | 未知效果名(当前可用:io / time / fs / net / sync / proc / env / rand / crypto / ffi / unsafe / eval / asm) |
| M3031 | const-not-constant | const 只接受常量表达式(字面量/运算/其他常量) |
| M3032 | trait-impl-mismatch | trait/impl 问题:缺方法、self 可变性不符、类型未实现 bound 的 trait、impl 类型参数未覆盖目标参数 |
| M3034 | join-handle-escapes | Join 句柄存入集合/struct 字段/元组/enum 载荷,或作为 spawn 参数/返回(线性资源) |
| M3033 | not-json-serializable | 类型不能 JSON 序列化(仅 int/float/bool/str/Vec/Map[str,T]/Option/元组/Json) |
| M5001 | invalid-manifest | ming.toml 清单解析错误(缺 [project]/name、值非法) |

## W3xxx — 警告(不阻断)

| 码 | 名称 | 含义 |
|-----|------|------|
| W3101 | unused-variable | 变量未使用(`_` 前缀或 `let _ =` 消除) |
| W3102 | float-equality | 浮点 `==` 精度风险(常用 `abs(a-b) < eps`) |
| W3103 | unreachable-code | 不可达代码 |
| W3104 | test-literal-overfit | 测试断言中的字面量出现在实现函数的分支条件中(可能针对测试硬编码;W 级不阻断)(v0.44) |
| W3105 | index-bounds-unproven | `--warn-unproven-index` 下:Vec 索引义务(`0 <= i` 且 `i < len$buf`)无法由 requires 线性边界静态证明(是"无法证明"而非"确定越界";循环/分支/非线性/mut Vec/无 requires 一律静默;文件已有 error 诊断时不叠加;默认不启用;v0.52) |

## M4xxx — 运行时 panic(退出码 101)

| 码 | 名称 | 含义 |
|-----|------|------|
| M4001 | panic | panic("...") 或内部不变量 |
| M4002 | integer-overflow | 整数溢出/移位越界(算术全程检查) |
| M4003 | index-out-of-bounds | Vec 索引越界 / slice 越界(用 .get(i) 得 Option) |
| M4004 | division-by-zero | 整数除零/取模零 |
| M4005 | stack-overflow | 递归过深(>250 层;建议改写为循环) |(另复用于编译管线深度守卫(v0.75):消息"表达式/插值/类型/模式/常量表达式嵌套过深(>N 层)"五变体——阈值 450/950/1450/2000/1200 实测二分校准,编译期拒绝而非运行时 panic)
| M4006 | unwrap-failed | 对 None/Err 调用 unwrap / expect |
| M4007 | missing-key | map 下标缺键(用 .get(k) 得 Option) |
| M4008 | assertion-failed | assert / assert_eq 失败(附两侧 debug 值) |
| M4010 | task-timeout | 子任务超时/已取消(join_detailed 超时参数、cancel 后 join;以 Err 值的 code 字段出现,非 panic;v0.30 起) |
| M4011 | alloc-quota-exceeded | 内存配额超限:累计分配估算超过 --max-alloc(v0.32;估算口径非 RSS)。计费 = 值创建(Vec/Map 元素 + str 字符)+ 外部输入边界(fs/stdin/proc/net 的结果按返回内容长度计费:read_file 按 stat size 预记账、read_bytes 按 size、read_line/read_to_end 按结果长度、list_dir 按条目数、proc.exec 按 stdout+stderr、http 按响应体长度;v0.60);派生值(deepCopy/json.parse/re.*/wasm 参数搬运)不重复计费。v0.54 起 C 后端 `std.mem.alloc` 的 malloc 返回 NULL 也复用本码(消息"内存分配失败:std.mem.alloc(N) 返回 NULL",不伪装 null) |
| M4012 | time-quota-exceeded | 执行时间超过 --max-ms 墙钟上限(按步数取模轮询熔断;v0.32);v0.60 起阻塞内建(sleep/join/join_detailed/spawn_all/sync scope/exec/http)的等待钳到剩余预算,预算已尽不等待、唤醒后立即熔断;进程内不可抢占边界:read_line/read_to_end 的 stdin 阻塞与 RegExp 回溯不受 --max-ms 中断 |
| M4013 | ffi-load-failed | v0.42 启用:extern fn 库加载/符号查找失败(C 后端启动绑定阶段,退出码 101) |
| M4014 | ffi-signature-invalid | v0.39 预留(未启用):ffi 签名与目标符号不符 |
| M4015 | contract-violation | v0.45:契约违反(requires/ensures),退出码 101 |
| M4016 | native-only-feature | v0.54:tree/VM 执行 `std.mem.alloc/free` 或指针读写(`p.load/store/offset`;经 `std.mem.alloc` 取得的 Ptr 在 alloc 处即拒绝,extern Ptr 在 JS 桩体处拒绝)时 panic;消息"unsafe 指针操作仅在 C 原生后端可用",退出码 101,三路(tree / VM / wasm 回落 VM)首行逐字一致。C 原生后端由 C5(v0.54)兑现:Ptr[mut u8]/Ptr[u8] → `unsigned char*`/`const unsigned char*`;C5 资格旗标 `opts.unsafe` 仅在 `ming cc` 路径放行,wasm 保持严格拒绝 |
| M4017 | asm-cc-only | v0.74(ADR-006 内联汇编):非 cc 引擎执行 `asm { ... }` 块时 panic——内联汇编仅由 C 原生后端执行;消息"内联汇编仅由 C 原生后端(ming cc)执行;tree/VM 不伪装机器语义",退出码 101,三路(run / --no-wasm / --tree)首行逐字一致(M4016 unsafe 先例句式);`with asm` 声明本身不触发,未执行 asm 块的路径在 tree/VM 正常运行,含 asm 函数永不 wasm eligible(回落 VM 后执行到块同码)。C 原生后端由 C6 资格旗标(asmEffectsAllowed,仅 `ming cc` 路径放行——C5 unsafe 先例)兑现:发射 `__asm__ volatile(...)`(volatile 固定)。**号段注记**:M4017 曾于 v0.64 作 FFI 架构提案、经安全实测否决存档且从未发布——v0.74 复用登记,号段无已发布码冲突 |
| M4018 | coroutine-limit | v1.20.0(plan §16.1.3/§16.2,ADR-027 §7.2.3,**运行时**,async v1):活跃 async 帧数超过硬上限 64 → 具名 panic,退出码 101。判据 = 「当前仍在执行中的 async 函数帧数」(不是递归深度也不是调用栈深度),在 **async 函数帧入口**检查(与 250 层递归判定同一位置/同一纪律);计数器在函数返回/panic 展开/VM 蹦床化弹帧三条路径上都递减(跑完恒为 0)。65 < 250 → 本码必然先于 M4005 触发,两者不互相遮蔽(`await` 链 65 层 → 本码;纯 `fn` 链 251 层 → M4005)。计数**不含** `spawn` 的 worker(worker 走既有 sync 基建,ADR-027 §7.2.3)。消息正文(逐字,plan §16.2):协程数量超过上限(>64):活跃 async 帧过多;请减少嵌套 await 或改用循环。修复:减少嵌套 await 层数或改用循环(上限 v1 是全局常量 64,不做 `async(limit=...)` 参数化) |
| M4019 | host-port-missing | v1.21.0(plan §17.2/§17.5,ADR-030 宿主 Future 桥,**运行时**,宿主驱动面):`ming run prog.ming --host hostmod.mjs` 的宿主模块未导出被调端口 → 具名 panic,退出码 101(fail-closed,不把 undefined 当值推栈;判定在**调用点**——装载在驱动、查找在调用点,带 span 与 Ming 调用栈)。消息正文(逐字):宿主未提供端口 <名>:--host 模块未导出该函数(宿主端口必须在宿主侧实现)。修复:在宿主模块默认导出对象上实现该名字的函数(`{ portName: (args) => value }`,可返回 Promise) |
| M4020 | host-suspend-limit | v1.21.0(plan §17.2/§17.1.5 H2,ADR-030,**运行时**,VM 挂起驱动):同一程序挂起次数超过确定性上限 100000 → 具名 panic,退出码 101(宿主永不 resolve = 活锁,必须有上限而非静默死循环)。**v1.26.2 起 tree 腿同护栏**(ADR-033 §10 parity 第 10 行;`hostSuspendCount`/`maxHostSuspends` 已下沉基类,`M4020_MSG` 单一来源,两腿同码同文;此前 tree 腿缺该护栏 = **fail-open**,实测同一程序 VM exit 101 / tree exit 0 —— 独立审查 MAJOR-1 修掉)。消息正文(逐字):挂起次数超过上限(>100000):宿主端口未解析 future;请检查宿主实现是否总会 resolve。span = 触发的那处 `await`;上限常量 100000 可注入(测试面实例选项,不是用户旗标)。修复:检查宿主端口实现是否在所有路径上 resolve(或抛出以 fail-closed) |
| M4021 | host-vm-only | **已废弃(v1.26.0,ADR-033 §8:tree 生成器化)—— 码号保留、不复用**(M4023 先例),`src/` 内**零发射点**。**退役前最后一版的行为**(v1.22.0–v1.25.x,plan §18.4/§18.3,ADR-031 §5/§7):tree 引擎在**调用点**拿到 thenable 才具名拒绝,消息正文(逐字):宿主端口 <名> 返回了 Promise(thenable):tree 引擎无法同步取值(求值现场在 JS 调用栈上);请让该端口在宿主侧直接返回结果,或改用 VM 引擎(去掉 --tree);span = 调用点。v1.21 的声明位 blanket 拒绝文本「宿主端口需要真正的挂起/恢复:tree 引擎无法让出;请用 VM 引擎」早已作废。**退役原因**:生成器化之后 tree **能**真挂起/恢复(ADR-033 §2/§3),「本引擎不能挂起」这一族语义不复存在 —— 保留发射点会让提示自相矛盾。**退役后同一形态的去向**:① 普通调用链上的 `await` 宿主端口 → **真挂起/恢复**(`{value, exitCode}` 形状不变,挂起请求对象与 VM 的 `pauseReason` 逐字同构);② 方法体 / HOF 回调 / wasm 编组回落等**嵌套 driver** 内的 `await` → **M4024[host-nested-suspend]**(ADR-033 §8.1 登记的**可观察码变化**:`main → 方法体 → await` 今天两腿都是 M4021,第二步后两腿都是 M4024,由 `tests/fixtures/gen/a5_method_direct_await.ming` 与 §133 v133.3b 钉住)。**不得复用该码**(`AGENTS.md` §6.2:已发布码不得改号、不得改判据);用户脚本里匹配 M4021 的分支应改为匹配 M4024(嵌套 driver)/ 直接按真挂起处理 |
| M4022 | host-protocol-error | v1.21.0(plan §17.2,ADR-030 §6.3 宿主 Future 桥,**运行时**,宿主驱动面):宿主端口存在但**行为违约** —— 实现抛错(Promise reject 或同步 throw)、或返回值与声明类型不符(白名单类型/宽度不符)→ 具名 panic,消息正文(逐字):`宿主端口 <名> 违反宿主协议:<原因>(宿主实现必须在 --host 模块内按协议返回值)`;`<原因>` ∈ `throw <宿主异常消息>` / `not-object: --host 模块的默认导出必须是对象(得到 <类型>)` / `bad-return` / `bad-int` / `bad-str` / `bad-bool`,exit 101,带 span(同步调用点 / 未决时 await 表达式)与 Ming 调用栈。与 M4019 分层:M4019 = 端口**不存在**(配置缺失),M4022 = 端口**存在但违约**(宿主 bug)。 |
| M4023 | host-multi-pending | **已废弃(v1.23)**:v1.21.0(plan §17.2,ADR-030 §5.6)的「同一时刻只能有一个未决宿主请求」限制已由 plan §19(v1.23.0 多挂起点,ADR-032)解除 —— 单句柄 `hostPending` 改为 `hostPendings: Map<reqId, handle>`,在飞未决请求可 N 个(默认上限 256,超出 → M4025)。该码**不再发射**(引擎与驱动均无发射点),**码号保留不复用**(`src/diag.js` CODES 保留码号并标已废弃;`AGENTS.md` §6.2 已发布码不得改号)。旧判据形态(第二个端口在未决期间被调用 → 拒绝)**现为合法**:两个端口同时在飞,各自成功,宿主侧调用计数各 1。任何文档/测试不得再断言本码被发射。 |
| M4024 | host-nested-suspend | v1.21.0(plan §17.2,ADR-028 §3.3 边界 / ADR-030 §5.1,**运行时**,VM 挂起派发面):宿主挂起发生在**嵌套 driver** 内 —— `await` 位于 HOF 回调 / 方法体 / wasm 编组回落等 ADR-028 §3.3 已登记禁区(那些位置的续延不在数据栈上,蹦床化覆盖不到)→ 具名 panic,消息正文(逐字):`宿主挂起发生在嵌套 driver 内:await 位于 HOF 回调/方法体/wasm 编组回落等 ADR-028 §3.3 禁区,v1 不可恢复;请把 await 移到普通调用链上`,exit 101。**不用 M4001**:那是"内部不变量被破坏",会让人去查引擎 bug;本码是能力边界,责任在调用形态。 |
| M4025 | host-pending-limit | v1.23.0(plan §19.3 R5 / §19.4,ADR-032 多挂起点,**运行时**,VM 派发前):在飞未决宿主请求数达到上限 → 具名 panic,exit 101。判据 = **派发之前** `hostPendings.size >= maxHostPendings`(默认 **256**,可注入的测试面实例选项、**不是用户旗标**);超限时宿主**不得**收到第 N+1 个请求(否则宿主已执行而语言层丢弃结果 = 副作用泄漏且无法撤销)。消息正文(逐字;`<上限>` = **生效**上限、`<名>` = 被拒端口名、`<序号>` = `hostPendings.size + 1`):宿主未消费请求数已达上限 <上限>:端口 <名> 的第 <序号> 个 future 被拒绝发起(先 await 已发起的,再调用新的)。span = 该次调用的调用点。修复:先 `await` 已发起的 future(或把发起改为串行),再调用新的。**上限是能力边界不是性能旋钮**:调大它不会带来并发 —— 引擎同一时刻仍只有一个 driver(多挂起点的收益是宿主侧延迟重叠,见 ADR-032 §6.1)。 |
| M4026 | host-future-abandoned | v1.23.0(plan §19.3 R6 / §19.4,ADR-032 多挂起点,**运行时**,VM `main` 正常返回后):`main` 返回时仍有**未消费**的宿主 future → 具名 panic,exit 101。判据 = **`hostPendings` 非空**(不是"存在未决"):已 settle 但从未 `await` 的同样是抛弃(宿主调用已发出、结果被丢弃,宿主可能在程序"结束"后继续改外部状态);`runMain` 与 `resumeWith` 续跑完成两条正常返回路径都检查。消息正文(逐字;`<名>` = 第一个未决句柄的端口名,全部已 settle 则取第一个句柄):程序结束时仍有未消费的宿主 future:端口 <名> 的结果从未被 await(宿主调用已发出,结果被丢弃);请 await 它,或改用同步端口。**措辞注**:`plan.md` §19.4 预裁文本写「未决宿主 future」,实现收窄为「**未消费的**」—— 已 reject 但从未 `await` 的句柄已经 settle,称"未决"对它是假话(与 v1.22.1 MINOR-1 同类);本行以 `src/vm.js` 实际发射文本为准。span = 该 future 的调用点。修复:对该 future 显式 `await`(值可丢弃),或改用同步端口(宿主侧直接返回结果、不返回 Promise) |
| M3040 | invariant-field-protected | 带 invariant 的 struct 字段只能在自身 impl 方法内修改(v0.46) |
| M3041 | contract-violated-at-call | 调用点静态契约违反:整数字面量实参代入 requires 可判定为假;或实参可线性化(当前函数的参数/局部线性形式;被调须全 i64 形参、非泛型、非 extern)时,代入被调 requires 的违反条件在当前 requires 假设下可证(含被调参数小值反例);不可证/不可编码静默(v0.46;线性实参扩展 v0.55) |
| M3042 | ensures-statically-false | ensures 直线体符号执行可静态证伪(含反例);v0.55 起假设集 = 本函数 requires + 已验证调用后置条件(纯函数 + 全 i64 + 直线体 + 无环调用图;被调 requires 完整且当前路径可证才采用其 ensures,反例须满足假设集;未证明前置条件的调用结果按 unknown 静默)(v0.48 QF_LIA 第一片;v0.55 跨函数扩展) |
| M3043 | contract-not-pure | 契约表达式必须是纯表达式:requires/ensures/invariant 中调用 mut 方法(Vec/Map 原地方法或 mut self 方法)(v0.51) |
| M3044 | invalid-map-key | Map 键类型必须是 int/float/bool/str(Vec/struct/enum 键无值语义相等)(v0.51.4) |
| M3045 | index-bounds-violated | 静态边界证明(QF_LIA 第二片):在 requires 线性边界 + 直线体下,Vec 索引义务(`0 <= i` 或 `i < len$buf`,len$x 为非 mut `Vec[i64]` 参数的长度符号)被可证违反——所有满足 requires 的调用都会 M4003 panic;含小值反例(i64 参数 ∈ {-2..2}、len$x ∈ 0..8 确定性枚举;反例满足完整 requires——按被跳过但可求值的 requires 叶子过滤,无候选则不给反例)。未证明不报告;requires 自相矛盾(负环)整函数跳过;不改运行时语义(v0.52) |
| M3046 | unsafe-context-required | v0.54:指针操作(`p.load/store/offset`、`std.mem.alloc/free`)、Ptr 实参传递给非 extern 函数,或把含 Ptr 的值装进容器/构造器(`Vec.push/insert/extend`、`Map.set`/Map 字面量、`Some/Ok/Err` 等变体、元组/结构体字面量;判定为递归类型谓词 `typeContainsPtr`,含 Ptr 的容器传给普通函数同样拒绝),出现在 `unsafe { ... }` 块外;所在函数还必须声明 `with unsafe`(缺效果声明报 M3029)。块外只允许 let/赋值/return 传递与 `p.is_null()` |
| M3047 | local-fn-unsupported | **已废弃(v0.59,#44 本地函数恢复)**:v0.56 曾对本地函数声明统一显式拒绝(VM 无编译路径);v0.59 起三引擎支持本地函数(块级条目语义:同块可见、递归/互递归、requires/ensures 按模块函数同口径),此码不再发射。号段按"已发布码不改号"保留,登记废弃以免复用 |
| M3048 | generic-local-fn-unsupported | v0.59 P2 审查:本地函数声明带类型参数(泛型本地函数)——本地函数编译为独立函数帧、三引擎均不做单态化,在声明处拒绝(不再复用 M3003 的"类型推断失败"码义);块内调用点按毒化签名(never)收敛,不再级联 `str(...实际是 T)`。修复:把泛型函数声明在模块级,或去掉本地函数的类型参数 |
| M3049 | untrusted-mismatch | v0.61(ADR-002 污点标注;v0.68 载体扩面 {str, Json},ADR-004;**v0.77 内容源扩面 + 出向透传,ADR-007**):`Untrusted[T]` 实参进入未显式接受 Untrusted 的槽——函数/方法实参、`let` 标注、赋值、return/块尾、Map 键/值、Vec 元素、结构体字段、extern 实参等一切"期待 T 实际 Untrusted[T]"的位置(sink 免费门禁:未显式接受 Untrusted 的位置全是 sink);典型槽(v0.68):`json.stringify(Untrusted[Json])`(Json→str 唯一整体出口,类型层闭合)、serve 回显透传(污子值直接进响应 `Map[str, Json]` 构造);**典型槽(v0.77)**:`proc.exec` 的 cmd/args(命令注入 sink)、`net.http_request` 的 headers(头注入 sink)、净目标 `+=` 污值(复合赋值洗白旁路)、`str(u)` 显示位、`debug`/插值维持 M3050;**出向透传位不再是 sink(v0.77)**:`print`/`print_raw`/`eprint` 的 Untrusted[str] 实参合法(存储面,污值写出)、`fs.write_file/append_file` 内容与 `write_bytes/append_bytes` 数据合法(污值合法写盘)、`std.str.index_of` hay 合法(纯计算)——`Untrusted[Json]`/`Untrusted[Vec[u8]]` 进 print 族仍报此码(先投影);extern 声明写裸 `-> str` 返回同样报此码(C 世界返回值没有可信的,签名须写 `-> Untrusted[str]`);**v0.82(ADR-008):`fn main` 的 args 形参声明净 `Vec[str]` 同样报此码**(OS argv 元素级必污,须写 `Vec[Untrusted[str]]`,一次到位不留 clean 旁路;uniform 对任何模块级 `fn main` 生效)。反向(期待 Untrusted、实参裸载体)报 M3002——必须显式 `std.unstr.mark`(str)/ `mark_json`(Json)。修复(hint 载体感知):str 载体先过 `std.unstr.sanitize_path` / `sanitize_cli_path`(纯函数,返回 `Result[str, str]`);Json 载体经 `.as_str()` 投影出 `Untrusted[str]` 后净化(GUIDE §18 投影表);**Map 载体(v0.82)无净化器——经投影表只读消费(get/has/keys/values)或把目标改声明为 `Untrusted[Map[str, str]]`**;或把形参改声明为对应 `Untrusted[T]` |
| M3050 | untrusted-method-forbidden | v0.61(ADR-002 污点标注;v0.68 载体扩面,ADR-004;**v0.77 污值代数,ADR-007 清单 4**;**v0.82 第四载体 Map,ADR-008**):Untrusted 的操作面禁例——① 载体方法白名单之外的任何方法在污接收者上调用(str 载体的白名单 = **污值代数 28 方法**(clean 13/keep 10/keepVec 2/keepOpt 1/keepBytes 2,逐函数裁决见 checker UNTRUSTED_STR_ALGEBRA);Vec[u8] 载体 = `len`/`is_empty`;**Map[str,str] 载体(v0.82)投影表 = `len`/`is_empty`/`get`(净键)/`has`(净键)/`keys`/`values`,mut 面(set/delete/clear 等)v1.3 只读全拒**);② 洗白通道:`debug(x)`(实参含 Untrusted,容器/struct 载荷递归判定)、字符串插值 `\{u}`、`as`/`str()` 转换;③ 类型声明 `Untrusted[非 {str, Json, Vec[u8], Map[str,str]}]`(如 `Untrusted[u8]` 原始字节载体)或 `Untrusted[Untrusted[str]]`(载体 v0.82 起 {str, Json, Vec[u8], Map[str,str]},其余载体另行裁决;键级混合载体 `Map[Untrusted[str],T]` 不支持——键污只经整表载体表达);④(v0.68)`Untrusted[Json]` 接收者调用投影表外方法(投影表:get/at/as_str/as_num/as_bool/as_arr/as_obj/is_*/eq,见 GUIDE §18);⑤(v0.82)`Untrusted[Map]` 接收者调用投影表外方法(含 `clone`/`items`——clone 返回净 Map 是洗白通道,排除)。产出净 str 的唯一出口是 `std.unstr.sanitize_path` / `sanitize_cli_path`(净化 = 类型跃迁单点可信根;Json 载体经 `as_str` 投影出污 str 后净化,净值出口为 as_num/as_bool/is_*/eq) |
| M3051 | slice-escape | v0.87(ADR-009 S2,切片只读视图):Slice 视图违反块内线性契约或构造规则——① 构造规则(ADR-009 §2.2 硬约束 1):`.view()` 的接收者必须是**非 mut 的 Vec[u8] 绑定名**(局部 let 绑定/非 mut 形参/常量);mut 绑定、表达式/字段/下标接收者、非 u8 Vec(`Vec[i64]`/`Vec[str]` 等)一律拒绝——值语义下非 mut 绑定的存储在作用域内不可变,视图无别名写面;② 块内线性(硬约束 2):视图不可 `return`、不可存入 Vec 元素/Map 值/结构体字段/枚举变体载荷/元组成分、不可作为函数/方法/std/内建实参(`debug(x)`/`print` 同面)、不可再绑定(`let s2 = s`)或赋值(`s2 = s`)、不可被闭包捕获(checker 在 lambda 边界上溯作用域链判定)、不可出现在函数形参/返回类型(顶层 fn/trait 方法/impl 方法/本地函数签名四发射点)——逃逸即悬垂风险(无借用检查器的语言里,底层 Vec 可能先死),线性约束把生命周期钉在词法块内;③ 方法面(硬约束 3):`len()`/`get(i)`/`at(i)` 白名单之外的方法调用报 M3015(不走本码);唯一构造入口 = 非 mut `Vec[u8]` 的 `v.view(start, len)`,运行时越界报 M4003 视图变体(`视图越界:长度 <n>,start+len <s+l>` / `视图越界:长度 <n>,访问 <i>`)。修复:视图只在创建它的块内就地消费(`len`/`get`/`at`);需要跨块/跨函数的数据用 `.slice(start, len)`(拷贝语义)或 `.to_vec()` 形态显式复制 |
| M3052 | bridge-signature-mismatch | v1.2(S-4 契约桥 MVP,plan §4.21/R-16):`ming check --stub` 消费侧核对——同名 `.mingi` 契约桩与 Ming `extern fn` 声明**参数个数/映射类型/返回类型**逐位不一致(拓扑:桩由 `ming bridge extract --from ts` 从 TypeScript JSDoc 生成)。比较口径:类型规范化(去空白)后精确相等,`Untrusted[T]` 与 `T` 按**载体一致**视为同一映射类型(v0.61 extern 返回强制 `Untrusted[str]`,不产生假失配);参数名不参与(跨语言名字无约束)。**无同名桩的 extern fn 零报告**(MVP 只核对有桩的);**表外 TS 类型不在桩内**,因此也不会触发本码(提取期诚实跳过并具名注记)。一个 extern fn 最多发 1 条诊断,全部差异列入 message(`参数 #N 类型 桩=…、extern=…` / `参数个数 桩=…、extern=…` / `返回类型 桩=…、extern=…`)。修复:按桩修正 extern 声明,或重新运行 `ming bridge extract` 更新桩;格式与规则见 `docs/bridge-protocol.md` |
| M3053 | bridge-contract-violated | v1.4(S-5 契约满足性检查,ADR-015,MVP = b-lite):`ming check --stub` 对**调用点**做桩 `requires` 静态满足性检查——调用实参**全为字面量**(i64/f64/str/bool,含一元负号字面量;`VecLit` 仅用于 `len$x` 面求值,Vec 值本身不参与不等式)且桩 `requires` 的**每一条子句整体可解析、全部操作数可赋值**时机械求值(`x >= 0` / `n < len$buf` / 链式 `0 <= n <= 10` 按相邻对;两侧整数用 BigInt 精确比较,整数与 f64 混合时整数侧须在 ±(2^53−1) 内可精确转 Number;`str`/`bool`/`Vec` 值不参与不等式);任一子句为假 → 本码(error,退出码 1)。message 含违反子句原文、代入值与桩 `file:line`(如 `"x >= lo" 代入 x = -1, lo = 0`);span = 调用表达式(Call 节点 span);hint 指向 `docs/bridge-protocol.md`;同一调用点**至多 1 条**(全部违反子句列入同一 message)。**不可判不发诊断**(只计入 `--json` 的 additive `stub_contract.contracts = {checked, violated, unchecked}`,三者互斥、和为审查覆盖的带 requires 桩调用点总数)——非字面量实参、子句不可解析、`len$` 不可得、实参个数与桩不符一律 unchecked,**绝不猜**(实参个数不符的常见形态是 M3005 毒化跳过、不计数;只有 extern 与调用一致而桩不同——M3052 面——才计入 unchecked);同名遮蔽(块级本地 fn / let 绑定值 / 形参)与调用表达式重叠既有 error 诊断(毒化)不审查不计数。**语义零变化**:纯 check 面,不把桩 requires 注入任何推导,不改 tree/VM/wasm/cc 运行时;ensures 满足性与假设注入不做(ADR-015 §4 登记);可判子集与不做清单见 `docs/bridge-protocol.md` §7 |
| M3054 | fs-path-denied | v1.09.0(ADR-021 §4,**运行时**,参数化效果批的 interp 面):带 fs 路径授权的程序在运行时访问授权集之外的路径——强制点 = interp fs switch 入口(read/write/list/make/exists/metadata/delete 全部),请求路径 ∉ 当前帧活跃授权模式集 → 具名 panic,exit 101(M4016/M4017 同族:违反自身声明的效果边界)。**裸 fs 帧(无参声明/test 块)零检查零开销**(现行为不变);诊断对象含请求路径、活跃授权模式、当前 fn(**消息展示原始请求路径与原始声明模式,不展示归一化键**)。**P2-3a(安全修复,stability §4.2 例外)**:匹配按词法规范化键进行(`\`≡`/`、`.`/`..` 折叠、保留前导 `..`/根处钳制、win32 ASCII 大小写折叠;前导 `..` 目录/子项模式不向上逃逸:`fs("../")` 拒绝 `../../x`、`fs("../*")` 拒绝 `../..`;目录模式含目录自身;`/*` 仍仅直接子项不含目录自身;NUL/畸形 fail-closed);`fs("data/")` 下 `data/../secret.txt`/`data/.\..\secret.txt` 归一为 `secret.txt` → M3054;`data/./x`/`data/sub/../x`/`data//x` 归一后授权内允许;不做 realpath,符号链接/junction/8.3 短名仍为已知洞;**POSIX 字面反斜杠别名残余**:匹配层全平台把 `\` 视为分隔符,POSIX 上含字面 `\` 的文件名会被按分隔符归一(如 `fs("data/")` 下原始 `data\x` 归一到 `data/x` 视为授权内),POSIX 参数化 fs 应避免此类文件名。C 腿 `ming_fs_norm`/`ming_fs_match` 逐行镜像 JS,授权表显式字节长度(`fs_auth_*_len[]`)使内嵌 NUL 模式 fail-closed(不再被截断成目录授权;stdio 消息显示在 NUL 截断仅显示差;§164 三腿一致)。静态面配套 = M3055;动态路径(路径运行时才知)只有本码能拦。**C 后端强制(v1.12.0 batch 4,ADR-023 §2,已交付 = 真实发射)**:`ming cc` 对 fs 五内建(read_file/write_file/append_file/exists/is_dir)真实发射——调用点前置 `ming_fs_authorize`(逐函数授权表 `fs_auth_<idx>[]` + `ming_fs_match` 严格复刻 interp fsPatternMatch 三形态;授权 = 每函数自身声明集,裸 fs 零检查零表)强制:越权时 **stderr 首行与本码 interp panic 消息逐字一致 + exit 101**(C 侧只复刻首行);**非五内建 fs 内建 C 面仍发射期具名拒绝 fail-closed**(exit 1 不产 C 产物,授权绕过面不存在)。**wasm 路径**:带 fs 效果函数永不 eligible(现状不变),主程序回落 VM 得 interp 强制——WASM 宿主内强制仍登记不预支(ADR-021 §5) |
| M3055 | fs-effect-param-containment | v1.09.0(ADR-021 §3,**静态**):参数化调用方 `with fs(P)` 调用带 fs 效果的被调方时包含判定失败——① 被调方裸 fs(无参)= 无界要求,参数化调用方不可证明覆盖;② 双方参数化时被调方存在模式 q∈Q 无任何 p∈P 覆盖。覆盖公式(**P2-3a 起先按 fsNormPath/fsPatternOf 词法归一,集合语义**:`\`≡`/`、`.`/`..` 折叠、win32 ASCII 大小写折叠;模式归一为 exact/dir/child + base,诊断消息仍展示原始模式):exact ⊇ exact 同 base;dir(尾 `/` 或 `/**` 归一)含 base 自身及其下全部 → 覆盖 base 在其中的 exact/dir/child(但 Q.base 相对 P.base 不得向上逃逸:余段为 `..` 或 `../...` 拒绝,如 `fs("../")` 不覆盖 `fs("../../")`);child(`/*`)只授直接子项(非空余段、不含 `/` 且不是 `..`)→ 仅覆盖直接子项 exact 与同 base child(目录本身不覆盖);不做符号链接解析;NUL/畸形模式 fail-closed。**调用方裸 fs = 覆盖一切**(既有程序零破坏锚);**效果有无判定不变**——裸名 M3029 面照旧,本码只新增参数包含面。span = 调用表达式;同一调用点至多 1 条(全部未覆盖模式列入同一 message)。std 内建(`std.fs.*`)不经过本判定(其要求是裸名 fs,路径级授权由运行时 M3054 兑现)。修复:扩调用方模式集,或收窄被调方声明;调用方改裸 fs 即无界授权。**同码扩面(v1.11.0,ADR-022 §2)**:net 域(host 集精确相等集合包含)/exec 域(allow 条目包含判定;P2-3b 起:无空白 legacy 基名条目覆盖同条目及首 token 基名等于它的模板条目;模板条目仅被逐字相同模板或首 token 基名相等的 legacy 条目覆盖,不反向覆盖 legacy 基名条目;空白/空条目仅同条目覆盖,其余保守拒绝;消息格式不变,hint 说明模板规则)——消息与 hint 按效果名分域,裸名双向规则同 fs(调用方裸 = 覆盖一切/被调方裸 = 无界要求)。**v1.12.0(ADR-023 §3)再扩 net-scheme 域**(effectParams Map 键 `net-scheme`,string[] 并集声明序去重):调用方声明了 scheme 集而被调方参数化 net 未声明 scheme = 任意 scheme 请求(无界要求)→ 本码(域具名消息);双方均声明 → 精确相等集合包含(∀q∈Q: q ∈ P),列出未覆盖 scheme;**调用方未声明 scheme 键 = 覆盖一切 scheme**(直接通过,向后兼容零破坏);被调方裸 net 由 host 域具名,scheme 域不双报;hint 域具名(扩 `with net(host = "...", scheme = "...")` 声明,或调用方不声明 scheme 键即任意 scheme 授权)。已发布码不改名,名字沿用 fs 首批注册(diag.js 同注) |
| M3056 | net-host-denied | v1.11.0(ADR-022 §2,**运行时**,参数化效果 batch 3 的 interp 面;**v1.12.0(ADR-023 §3)扩 scheme 维,同码**):带 net host 授权的程序在运行时请求授权集之外的 host——强制点 = interp `callStd` 的 net 分派入口(`net.http_get`/`net.http_request`/`net.http_request_opts` 三入口;**门在连接前**——panic 时 HTTP worker 尚未创建,绝不发起真实网络请求;`net.serve` 是本地回环监听,无出站 URL,不在本门),请求 URL 的 host 段(`://` 之后至首个 `/`、`?` 或 `#` 的 authority;authority 含 `@` userinfo → 解析失败 fail-closed;无 `@` 时按 authority 内首个 `:` 截端口,端口不参与授权)∉ 当前帧活跃 host 授权集(大小写不敏感精确相等,MVP 不做通配/子域)→ 具名 panic,exit 101(M3054/M4016/M4017 同族:违反自身声明的效果边界)。**URL 解析失败(无 `://`、authority/host 为空或 authority 含 `@` userinfo)→ fail-closed 同码拒绝**(reason 注明解析失败)。**scheme 维(v1.12.0,ADR-023 §3)**:所在函数声明了 scheme 授权(`with net(host = ..., scheme = "...")`;值 = 纯字符串字面量,仅 net 接受 scheme 键)时,host 检查通过后追加 scheme 检查——请求 URL 的 scheme 段(`://` 之前)∉ 活跃 scheme 授权集(**大小写不敏感精确相等**)→ 同码 panic exit 101(**仍在连接前**),消息含请求 URL、请求 scheme 与活跃 scheme 授权集 `net(scheme = "...")`;scheme 活跃时 host 拒绝消息亦追加 scheme 信息段(请求 scheme + 活跃 scheme 授权集);**未声明 scheme 键 = 任意 scheme 授权(向后兼容,零破坏——既有 M3056 三消息形态逐字节不变)**。**裸 net 帧(无参声明)零检查零开销**(现行为不变);已知切片边界(ADR-022 §4 如实登记):IPv6 字面量(`http://[::1]/`)仍按首个 `:` 截断为不匹配 host → 拒绝;userinfo(`user:pass@host`/`127.0.0.1:80@localhost`)由 authority 含 `@` 检查一律 fail-closed(解析失败 M3056);host/scheme 比较大小写不敏感(interp `toLowerCase`;C 授权门 ASCII 折叠对齐,§164 v164.15–16 锁定),URL scheme 大小写归一已覆盖(§150 v150.31–32)。静态面配套 = M3055(net host 域 + v1.12 net-scheme 域,同码分域);诊断对象含请求 host、完整 URL、活跃授权集、(scheme 活跃时)请求 scheme 与活跃 scheme 授权集、当前函数名。**C 后端强制(v1.14.0 batch 6,ADR-025 §2,已交付 = net.http_get 真实发射)**:`ming cc` 对 `net.http_get` 真实发射——调用点前置 `ming_net_authorize(url)`(逐函数授权表 `net_auth_<idx>[]` + scheme 表 `net_scheme_<idx>[]` + urlHostOf 切片:`://` 后至首个 `/`、`?`、`#` 的 authority,含 `@` userinfo fail-closed,host/scheme 比较 ASCII 大小写不敏感,interp 同口径)在**连接前**强制:越权时 **stderr 首行与本码 interp panic 消息逐字一致 + exit 101**;裸 net 帧零表零检查(零破坏)。**非 http_get 的 net 内建(http_request/http_request_opts/serve)C 面仍发射期具名拒绝 fail-closed**(exit 1 不产 C 产物,授权绕过面不存在——http_request = 载体泛化批、serve = 独立裁决,ADR-025 §4)。**wasm 路径**:带 net 效果函数永不 eligible(现状不变),主程序回落 VM 得 interp 强制。引擎能力差(如实登记,ADR-025 §2.3):C 腿无重定向跟随/无代理;https 无 TLS = Err 具名(Err 载荷而非 panic)。**hint 终稿(与 src/diag.js CODE_HINTS.M3056 逐字一致)**:程序只被授予声明的 net host/scheme 授权集:让请求 URL 的 host 段("://" 之后至首个 "/"、"?" 或 "#" 的 authority,含 "@" userinfo 一律 fail-closed;无 "@" 时取其中首个 ":" 之前的 host,端口不进授权维度)落在活跃授权集内(大小写不敏感精确相等,不做通配/子域),且所在函数声明了 scheme 授权时请求 URL 的 scheme 段("://" 之前)也须落在活跃 scheme 授权集内(大小写不敏感精确相等),或扩宽所在函数的 with net(host = "...", scheme = "...") 声明(需同步满足调用链的静态包含关系 M3055;不声明 scheme 键 = 任意 scheme 授权);URL 解析失败按拒绝处理(fail-closed)。 | **重定向逐跳复核（2026-12-19 后续提交修复 N-1；`plan.md` §29 / §150）**：初始门仍在 `callStd`、连接前（worker 尚未创建）；参数化 net 下直连手动跟随（≤20 跳）与代理循环（≤6 跳）在**下一跳连接前**对每个解析后的 `Location` 重核 host+scheme，失败同码 M3056 exit 101（span=调用点，复用 `netGate` 三形态消息）；Location 空/缺失/不可解析 fail-closed；authority 含 userinfo `@` 一律解析失败拒绝；host/scheme 比较大小写不敏感（展示原文）；跨 origin 剥离 `Authorization`/`Cookie`/`Proxy-Authorization`；裸 `net` 行为不变；C 后端不跟随重定向。 |
| M3057 | exec-cmd-denied | v1.11.0(ADR-022 §2,**运行时**,参数化效果 batch 3 的 interp 面):带 exec allowlist 授权的程序在运行时执行授权集之外的命令——强制点 = interp `callStd` 的 proc 分派入口(`proc.exec`;**spawn/spawn_all 的子任务 worker 内同样经本点**——worker 根帧 = 被孵化函数自己的声明集,无独立旁路),argv 首参(cmd)的**基名**(末 `/` 或 `\` 之后;`git` 与 `/usr/bin/git` 皆匹配 `git`)∉ 当前帧活跃 allowlist(legacy 条目精确相等;P2-3b 条目规则见下)→ 具名 panic,exit 101(同族)。**裸 exec/proc 帧(无参声明)零检查零开销**(现行为不变;**exec 是 proc 域的参数化拼写**——域别名双向满足:required proc ← with exec 满足,反之亦然;裸 proc 帧 = exec 域无界)。空 allowlist `exec(allow = [])` = 允许集为空 = 全拒(合法但无意义,如实允许声明)。诊断对象含请求命令原文、请求参数、活跃 allowlist、当前函数名;**P2-3b(allow 条目扩展精确 argv 模板)**:无 ASCII 空白条目 = legacy(基名精确相等,参数不限);含 ASCII 空白(空格/制表/回车/换行/换页/垂直制表)条目 = 精确 argv 模板(按 ASCII 空白切分,首尾忽略/连续折叠,无引号/转义/通配;argv[0] 基名须等于首 token 基名且其余参数个数相等、逐项 ===;含空白条目仅模板匹配,不再按字面含空白基名匹配;参数含空白无法表达 = documented fail-closed);条目间 OR;空串/纯空白条目永不匹配(fail-closed)。活跃集仅 legacy 时消息逐字节保持 v1.11 原文;含模板时模板感知消息(含完整参数与模板提示)。hint: "程序只被授予声明的 exec allow 列表:无空白的条目按 argv 首元素基名(路径剥离到最后一个 "/" 或反斜杠之后,"git" 与 "/usr/bin/git" 皆匹配 "git")精确匹配且不限制参数;含 ASCII 空白(空格/制表/换行等)的条目是精确 argv 模板,按空白切分为 token 后要求 argv[0] 基名匹配首 token 基名且其余参数逐项精确相等(无引号/转义/通配;空串与纯空白条目永不匹配)。让命令落在 allow 列表内,或扩宽所在函数的 with exec(allow = ["..."]) 声明(需同步满足调用链的静态包含关系 M3055)。" 静态面配套 = M3055(exec 域包含判定,同码分域) |
| M3058 | async-sync-mix | v1.20.0(plan §16.2,ADR-027 §7.2.1,**静态**,async v1,发射点 = checker `checkEffects` 的 async 门禁):`async fn` 体内**调用带 sync 效果的函数**(`spawn`/`spawn_all`/`join`/`join_detailed`/`cancel` 与 `sync scope { ... }` 块)→ 编译期拒绝。触发面 = **直接调用点 + 同一函数体内的块级效果消费**;**间接链不追踪**(helper 里再调 sync、async 内只调 helper 不报——v1 只查直接调用,如实登记;helper 自身是普通函数,效果照常传播)。门禁**先于**缺失效果判定:在 async fn 里声明 `with sync` **不合法化**该调用(声明不是豁免),命中后 sync 从 required 摘除,不产出 M3029 双报。消息正文(逐字,plan §16.2):async 函数内不得调用带 sync 效果的函数:async 与 sync 是两套模型,v1 不组合;并行请用 spawn,或把异步边界放在进程外。修复:并行走 `spawn`(进程级,既有 sync 基建),或把异步边界放到进程外 |
| M3059 | async-blocking-net | v1.20.0(plan §16.2,ADR-027 §7.2.4,**静态**,async v1,发射点 = checker `checkEffects` 的 async 门禁):`async fn` 体内调用**阻塞 net** → 编译期拒绝,消息点名被调函数。阻塞 net 的触发面 = checker std 签名表里 `effect='net'` 的全部内建(`net.http_get`/`net.http_request`/`net.http_request_opts`/`net.serve`——v1 这四条全是阻塞实现,没有非阻塞 net)。与 M3058 同纪律:只查直接调用(间接链不追踪)、声明 `with net` 不合法化、命中后 net 从 required 摘除避免 M3029 双报。消息正文(逐字,plan §16.2,`<被调函数名>` 为真实名):async 函数内不得调用阻塞 net:函数 net.http_get 请求阻塞 net;v1 不做 async net,请改用同步函数或把网络边界放在进程外。修复:改用同步函数(在普通 fn 内调 net),或把网络边界放在进程外 |

## 约定

- 运行时 panic 输出含:Ming 源码位置 + 调用栈(最新在前)。
- `run` 的 main 返回 `i64` 可自定义退出码;工具自身错误退出码 2 属于工具链 bug,请报告。
