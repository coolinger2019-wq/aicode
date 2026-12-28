// diag.js — Ming 诊断系统:稳定错误码 + 结构化(JSON)与人类可读两种输出。
// Ming 的工具链输出是 AI 反馈闭环的一部分:每个诊断都有稳定 code、精确 span、hint。

export const SEVERITY = { ERROR: 'error', WARNING: 'warning' };

// 稳定错误码表。新增诊断必须在此注册,并同步更新 docs/diagnostics.md。
export const CODES = {
  // ---- 词法 M1xxx ----
  M1001: 'unexpected-character',
  M1002: 'unterminated-string',
  M1003: 'invalid-number',
  M1004: 'invalid-escape',
  M1005: 'unterminated-comment',
  M1006: 'reserved-word',
  // ---- 语法 M2xxx ----
  M2001: 'unexpected-token',
  M2002: 'expected-token',
  M2003: 'invalid-pattern',
  M2004: 'invalid-lambda-params',
  M2005: 'chained-comparison',
  M2006: 'duplicate-parameter',
  M2007: 'invalid-assignment-target',
  M2008: 'invalid-effect-param', // v1.9.0(ADR-021 §1/§2):效果参数文法非法(非 fs 带参/中段通配/?/空串;非字面量参数走 M2001 注入卫生先例)
  // ---- 类型/语义 M3xxx ----
  M3001: 'cannot-find-name',
  M3002: 'mismatched-types',
  M3003: 'cannot-infer-type',
  M3004: 'assignment-to-immutable',
  M3005: 'wrong-arg-count',
  M3006: 'unknown-field',
  M3007: 'non-exhaustive-match',
  M3008: 'invalid-operands',
  M3009: 'duplicate-definition',
  M3010: 'break-outside-loop',
  M3011: 'continue-outside-loop',
  M3012: 'cannot-interpolate-type',
  M3013: 'int-width-mismatch',
  M3014: 'condition-not-bool',
  M3015: 'unknown-method',
  M3016: 'shadowed-binding',
  M3017: 'missing-return',
  M3018: 'generic-op-unavailable',
  M3019: 'invalid-cast',
  M3020: 'cannot-index',
  M3021: 'not-callable',
  M3022: 'unknown-import',
  M3023: 'missing-main',
  M3024: 'unknown-variant',
  M3025: 'import-cycle',
  M3026: 'cannot-iterate',
  M3027: 'missing-field',
  M3028: 'refutable-let-pattern',
  M3029: 'undeclared-effect',
  M3030: 'unknown-effect',
  M3031: 'const-not-constant',
  M3032: 'trait-impl-mismatch',
  M3033: 'not-json-serializable',
  M3034: 'join-handle-escapes',
  M3040: 'invariant-field-protected',
  M3041: 'contract-violated-at-call',
  M3042: 'ensures-statically-false',
  M3043: 'contract-not-pure',
  M3044: 'invalid-map-key',
  M3045: 'index-bounds-violated',
  M3046: 'unsafe-context-required', // v0.54:指针操作/Ptr 实参在 unsafe 块外
  M3047: 'local-fn-unsupported', // v0.59(#44):已废弃——本地函数恢复(VM 编译路径落地),此码不再发射;号段按"已发布码不改号"保留
  M3048: 'generic-local-fn-unsupported', // v0.59 P2 审查 MINOR:本地函数不支持类型参数(区别于 M3003 推断失败)
  M3049: 'untrusted-mismatch', // v0.61(ADR-002):Untrusted 实参进入非 Untrusted 槽(sink 免费门禁)
  M3050: 'untrusted-method-forbidden', // v0.61(ADR-002):Untrusted 白名单外方法/洗白通道禁面
  M3051: 'slice-escape', // v0.87(ADR-009 S2):Slice 视图违反块内线性/构造规则(不可逃逸/跨函数/被捕获)
  M3052: 'bridge-signature-mismatch', // v1.2(S-4 契约桥 MVP):同名 extern fn 与 .mingi 契约桩签名不一致
  M3053: 'bridge-contract-violated', // v1.4(S-5/ADR-015 MVP):调用点字面量实参不满足同名桩的 requires 子句(纯报告,不改语义)
  M3054: 'fs-path-denied', // v1.9.0(ADR-021 §4):运行时 fs 路径越权(路径 ∉ 活跃授权集;发射点 = interp fs switch,参数化效果批的运行时面)
  M3055: 'fs-effect-param-containment', // v1.9.0(ADR-021 §3):参数化调用方 fs(P) 无法证明覆盖被调方 fs(Q);v1.11(ADR-022 §2)扩展:同一码覆盖 net(host 集精确相等)/exec(allow 子集)——已发布码不改名,名字沿用 fs 首批注册
  M3056: 'net-host-denied', // v1.11.0(ADR-022 §2):运行时 net host 越权(URL host ∉ 活跃 host 授权集,或 URL 解析失败 fail-closed;发射点 = interp callStd netGate,连接前强制);v1.12.0(ADR-023 §3):net scheme 越权同码(URL scheme ∉ 活跃 scheme 授权集,声明 scheme 键时生效,连接前强制)
  M3057: 'exec-cmd-denied', // v1.11.0(ADR-022 §2):运行时 exec 命令越权(argv 首参基名 ∉ allowlist;发射点 = interp callStd execGate)
  // v1.20.0(plan §16.2,ADR-027 §7.2.1/§7.2.4,async v1):M3058/M3059 = **静态**面
  // (checker 发射,发射点 = checkEffects 的 async 门禁)。消息正文逐字来自 plan §16.2,
  // 由 err(...) 直接携带(不设 CODE_HINTS——两段文本已合并进 message,避免 hint 段重复)。
  M3058: 'async-sync-mix', // async 函数内调用带 sync 效果的函数(spawn/join/spawn_all/join_detailed/cancel/sync scope);v1 不组合两套模型
  M3059: 'async-blocking-net', // async 函数内调用阻塞 net(net.http_get/http_request/http_request_opts/serve);v1 不做 async net
  // ---- 警告 ----
  W3101: 'unused-variable',
  W3102: 'float-equality',
  W3103: 'unreachable-code',
  W3104: 'test-literal-overfit',
  W3105: 'index-bounds-unproven',
  // ---- 运行时 M4xxx ----
  M4001: 'panic',
  M4002: 'integer-overflow',
  M4003: 'index-out-of-bounds',
  M4004: 'division-by-zero',
  M4005: 'stack-overflow',
  M4006: 'unwrap-failed',
  M4007: 'missing-key',
  M4008: 'assertion-failed',
  M4010: 'task-timeout',
  M4011: 'alloc-quota-exceeded',
  M4012: 'time-quota-exceeded',
  M4013: 'ffi-load-failed',
  M4015: 'contract-violation',
  M4016: 'native-only-feature', // v0.54:tree/VM 执行指针操作/std.mem
  // v0.74(ADR-006):非 cc 引擎执行 asm 块。号段复用登记:M4017 曾于 v0.64 作 FFI 架构
  // 提案、经安全实测否决存档且从未发布——无已发布码冲突,按"已发布码不改号"规则复用。
  M4017: 'asm-cc-only',
  // v1.20.0(plan §16.1.3/§16.2,ADR-027 §7.2.3,async v1):**运行时**码(发射点 = 执行引擎的
  // async 帧入口,活跃 async 帧数 > 64;不属于本码表 owner 的发射范围,本处只登记码与消息
  // 权威文本)。消息正文:协程数量超过上限(>64):活跃 async 帧过多;请减少嵌套 await 或改用循环
  M4018: 'coroutine-limit',
  // v1.21(plan §17.2/§17.5,ADR-030 宿主 Future 桥):三条**运行时/引擎面**码。发射点不在
  // 本码表 owner 的静态检查范围(登记码与消息权威文本;引擎/驱动按此逐字发射):
  //   M4019 发射点 = 宿主驱动(bin/ming.js --host 装载/端口查找),消息正文:
  //     宿主未提供端口 <名>:--host 模块未导出该函数(宿主端口必须在宿主侧实现)
  //   M4020 发射点 = VM 挂起驱动(挂起次数 > 100000 的确定性上限,H2 活锁护栏),消息正文:
  //     挂起次数超过上限(>100000):宿主端口未解析 future;请检查宿主实现是否总会 resolve
  //   M4021 **已废弃(v1.26.0,ADR-033 §8:tree 生成器化)** —— 码号保留、不复用(M4023 先例)。
  //     v1.22–v1.25 的语义 = tree 在**调用点**拿到 thenable 时具名拒绝(「tree 引擎无法同步
  //     取值」);生成器化后 tree **能**真挂起/恢复,该语义消失,**src/ 零发射点**。
  //     该形态的现行去向:① 普通调用链上的 await → 真挂起;② 方法体/HOF 回调等嵌套 driver
  //     内的 await → **M4024**(ADR-033 §8.1 登记的码变化)。仅作为历史码保留在此表 +
  //     docs/diagnostics.md,供用户脚本的码匹配与文档检索。
  M4019: 'host-port-missing',
  M4020: 'host-suspend-limit',
  M4021: 'host-vm-only',
  // M4022 发射点 = 宿主驱动/引擎(宿主实现违约:抛错、返回类型与声明不符)。与 M4019 的分层:
  //   M4019 = 端口**不存在**(宿主未实现该名) —— 配置缺失;M4022 = 端口存在但**行为违约** —— 宿主 bug。
  //   两者责任方不同,故不合并(合并会让诊断无法分流到"补配置"还是"修宿主")。
  M4022: 'host-protocol-error',
  // M4023 已废弃(v1.23,多挂起点后不再发射):v1.21 的「同一时刻只能有一个未决宿主
  //   请求」限制被 plan §19 解除(hostPendings: Map 多未决),该码失去语义。号段按
  //   已发布码不改号保留、**不得复用**;任何引擎/文档/测试不得再断言它被发射。
  M4023: 'host-multi-pending',
  // M4024 发射点 = VM 挂起派发(嵌套 driver 内发生宿主挂起)。**不是"内部错误"** ——
  //   它是 ADR-028 §3.3 已登记的能力边界(B1 HOF 回调 / B2 方法体 / B3 wasm 编组回落),
  //   那些位置的续延在 tree/嵌套 JS 帧上,蹦床化覆盖不到。用 M4001 会让人去查引擎 bug,
  //   而不是"把 await 挪出禁区"。专码专责。
  M4024: 'host-nested-suspend',
  // v1.23(plan §19.3 R5 / §19.4,多挂起点):M4025 发射点 = VM 派发前(hostPendings 表内
  //   未消费请求数 ≥ 在飞上限;已 value/error 态但尚未被 await 的仍占名额,判据按
  //   plan §19.4 的 hostPendings.size + 1)。上限默认 256、可注入(测试面),
  //   消息里的数字用**生效值**:
  //     宿主未消费请求数已达上限 <上限>:端口 <名> 的第 <size+1> 个 future 被拒绝发起(先 await 已发起的,再调用新的)
  M4025: 'host-pending-limit',
  // v1.23(plan §19.3 R6 / §19.4,多挂起点):M4026 发射点 = VM main 正常返回后
  //   hostPendings 非空。判定是「表非空」(已 value/error 态但从未 await 的也算抛弃):
  //     程序结束时仍有未消费的宿主 future:端口 <名> 的结果从未被 await(宿主调用已发出,结果被丢弃);请 await 它,或改用同步端口
//   (措辞「未消费」而非「未决」:判定 = Map 非空,已 reject 但从未被 await 的也是抛弃 —— 对已 settle 的对象说「未决」是假话)
  M4026: 'host-future-abandoned',
  M5001: 'invalid-manifest', // v0.64 补登记:src/manifest.js 实际发射,此前仅 docs/diagnostics.md 有——单一事实来源缺口(第四轮 V3 发现)
};

export const CODE_HINTS = {
  M3013: 'Ming 不做隐式宽度转换:运算/比较要求两侧整数宽度一致。用 `as` 显式转换,或用 `to_i64()` 等安全转换方法。',
  M3002: '检查两处的类型标注;Ming 没有任何隐式转换。',
  M3003: '为表达式添加类型标注,例如 `let v: Vec[i64] = [];` 或为闭包参数标注类型 `(x: i64) => ...`。',
  M3007: 'match 必须穷尽所有情况:补齐分支,或添加 `_ =>` 兜底分支。',
  M3029: '给函数签名添加效果声明:fn f() with io, time { ... }(效果必须显式写出并逐层传播)。',
  M4003: '用 `get(i)` 会返回 Option[T] 而不是 panic。',
  M4007: '用 `get(k)` 会返回 Option[V] 而不是 panic。',
  M3045: '调整 requires 边界或索引表达式,使 0 <= i 且 i < len$buf 对所有满足 requires 的调用成立;或改用 buf.get(i) 返回 Option 而不是 panic。',
  M3046: '给函数签名加 "with unsafe",并把指针读写/传递放进 unsafe { ... } 块;块外只允许 let/赋值/return 传递与 p.is_null()。',
  // M3047 已废弃(v0.59 #44 本地函数恢复):不再发射,hint 一并移除。号段保留不改号。
  M3048: '本地函数编译为独立函数帧、不做单态化:把泛型函数声明在模块级(顶层),或去掉本地函数的类型参数。',
  M3049: "先净化(str 载体:std.unstr.sanitize_path / sanitize_cli_path)或投影后净化(Json 载体:.as_str() 取出 Untrusted[str] 字段再净化);或让形参/目标在对应位置承载 Untrusted(直传位可改声明为 Untrusted[str] / Untrusted[Json];复合位在目标类型对应位置承载)。Ming 无任何隐式转换,Untrusted 不能当载体类型用。",
  M3050: "Untrusted 的操作面只有载体白名单(str:污值代数面——数值/布尔/计数 5 项 + 保污纯函数集 trim*/to_upper/to_lower/replace/repeat/slice_chars/pad_*/chars/split/get/bytes/to_bytes/starts_with/ends_with/contains/is_alpha 等,逐函数裁决见 checker UNTRUSTED_STR_ALGEBRA(ADR-007);Json:投影表 get/at/as_*/is_*/eq,见 ADR-004;Vec[u8]:len/is_empty/get 元素读/to_hex(ADR-012);Map[str,str]:投影表 len/is_empty/get/has/keys/values(只读 v1.3,ADR-008);i64(污标量,ADR-012):方法面空白名单——污域算术/位运算与比较(净 bool 出)是唯一处理面,无净化器);产出净 str 的唯一出口是 std.unstr.sanitize_path / sanitize_cli_path(经 as_str 投影)。",
  M3051: "Slice 是块内线性只读视图(ADR-009 §2.2):只能由非 mut Vec[u8] 绑定的 .view(start, len) 创建,并以 len/get/at 就地消费;不可 return、不可存入 Vec/Map/结构体/变体载荷、不可作为实参传递、不可再绑定/赋值、不可被闭包捕获、不可出现在函数形参/返回类型——底层存储生命周期钉在词法块内,无借用检查器的语言里视图逃逸即悬垂风险。",
  M3052: "契约桥只核对有桩的 extern 函数:按 .mingi 桩修正 extern 声明(参数个数/映射类型),或重新运行 ming bridge extract 更新桩。格式与比较规则见 docs/bridge-protocol.md。",
  M2008: '效果参数形态:fs 为位置字符串字面量——精确路径 fs("/data/x.csv")、目录前缀 fs("/data/")(授其下全部含目录自身)、显式通配尾 fs("/data/**")(≡ 目录前缀)或 fs("/data/*")(仅直接子项),中段通配与 "?" 不支持;net 为键名形态 net(host = "api.example.com")(仅 host 键,scheme 为登记候选);exec 为键名形态 exec(allow = ["git", "make"])(仅 allow 键,字符串数组字面量,空数组 = 全拒);其他效果不支持参数。fs 路径匹配前按词法规范化("\\" 与 "/" 等价、"."/".." 折叠、前导 ".." 不向上逃逸、win32 ASCII 大小写;后缀通配仅认原始 "/",fs("data\\\\") 是精确 data;不解析符号链接,POSIX 字面反斜杠别名残余见 diagnostics M3054;推荐仍先过 std.unstr.sanitize_path);net/exec 无通配(host 精确相等;exec allow 条目无通配/引号/转义,按是否含 ASCII 空白区分 legacy 基名条目与精确 argv 模板条目,空串/纯空白条目永不匹配)。',
  M3055: "扩调用方的 with fs(...) 模式集使每个被调方模式都被覆盖(目录前缀 \"/x/\" 或 \"/x/**\" ⊇ 其下全部路径含目录自身,\"/*\" 仅直接子项),或把被调方声明收窄为调用方已授予的子集;调用方改裸 fs(无参)即无界授权(覆盖一切);匹配按词法规范化比较(\\ 与 / 等价、.. 折叠、前导 .. 不向上逃逸如 fs(\"../\") 不覆盖 fs(\"../../\"),win32 ASCII 大小写;不解析符号链接;NUL/畸形 fail-closed)。",
  M3054: "程序只被授予声明的 fs 路径授权集:让路径经词法规范化(\\ 与 / 等价、. / .. 折叠、前导 .. 不向上逃逸、win32 ASCII 大小写;目录模式含目录自身)后落在活跃授权模式内,或扩宽所在函数的 with fs(...) 声明(需同步满足调用链的静态包含关系 M3055);NUL/畸形 fail-closed(C 授权表显式长度防截断,消息中 NUL 模式显示截断仅显示差);符号链接/junction/8.3 短名不在匹配层,路径先过 std.unstr.sanitize_path 仍推荐。",
  // v1.11.0(ADR-022):M3056/M3057 = M3054 同族运行时码(interp callStd 单点强制,连接前/
  // 派生前 panic exit 101)。hint 修复语义与 interp netGate/execGate panic 消息内"提示:"段
  // 对齐(消息模板终稿见 interp——静态面 agent 登记,hint 文案以此处为准)。
  // v1.12.0(ADR-023 §3):hint 扩 scheme 维——声明了 scheme 授权的函数,请求 URL 的
  // scheme 段("://"之前)也须落在 scheme 授权集内;未声明 scheme 键 = 任意 scheme 授权
  // (向后兼容裁决)。与 interp netGate panic 消息内"提示:"段同语义(panic 消息逐字锁定
  // 在 §123,本 hint 为 check/doc 面终稿)。
  // P2-3e(2026-12-27):host/scheme 比较大小写不敏感(interp netGate toLowerCase;C 授权门
  // ASCII 折叠对齐);authority 含 "@"(userinfo)一律 fail-closed;hint 文案同步校准。
  M3056: "程序只被授予声明的 net host/scheme 授权集:让请求 URL 的 host 段(\"://\" 之后至首个 \"/\"、\"?\" 或 \"#\" 的 authority,含 \"@\" userinfo 一律 fail-closed;无 \"@\" 时取其中首个 \":\" 之前的 host,端口不进授权维度)落在活跃授权集内(大小写不敏感精确相等,不做通配/子域),且所在函数声明了 scheme 授权时请求 URL 的 scheme 段(\"://\" 之前)也须落在活跃 scheme 授权集内(大小写不敏感精确相等),或扩宽所在函数的 with net(host = \"...\", scheme = \"...\") 声明(需同步满足调用链的静态包含关系 M3055;不声明 scheme 键 = 任意 scheme 授权);URL 解析失败按拒绝处理(fail-closed)。",
  M3057: '程序只被授予声明的 exec allow 列表:无空白的条目按 argv 首元素基名(路径剥离到最后一个 "/" 或反斜杠之后,"git" 与 "/usr/bin/git" 皆匹配 "git")精确匹配且不限制参数;含 ASCII 空白(空格/制表/换行等)的条目是精确 argv 模板,按空白切分为 token 后要求 argv[0] 基名匹配首 token 基名且其余参数逐项精确相等(无引号/转义/通配;空串与纯空白条目永不匹配)。让命令落在 allow 列表内,或扩宽所在函数的 with exec(allow = ["..."]) 声明(需同步满足调用链的静态包含关系 M3055)。',
  M3053: "这是跨语言边界的前置条件事实报告(纯 check 面,不改运行时/证明语义):调用点字面量不满足桩 requires。修正实参,或与对端核对契约后重新生成桩;若契约不符实际,改对端契约源(TS JSDoc / Python docstring,ADR-018)而非绕过本检查。可判子集与求值语义见 docs/bridge-protocol.md。",
  M4016: 'unsafe 指针操作仅由 C 原生后端(ming cc)执行;tree/VM 不伪装内存语义。',
  M4017: '内联汇编仅由 C 原生后端(ming cc)执行;tree/VM 不伪装机器语义。', // v0.74(ADR-006);panic 消息为同一句式(无句号),三引擎逐字一致
  W3105: '这是"无法证明"而非"确定越界":证明器只处理 requires 线性边界下的直线体。可补充线性 requires(如 i < buf.len() && i >= 0),或改用 buf.get(i)。',
};

export class Diagnostic {
  constructor(code, severity, message, span, hint = null, notes = []) {
    this.code = code;            // 稳定码,如 "M3002"
    this.severity = severity;    // 'error' | 'warning'
    this.message = message;      // 中文主消息
    this.span = span;            // {file,line,col,endLine,endCol}
    this.hint = hint;
    this.notes = notes;          // [{span,message}]
  }
  get name() { return CODES[this.code] || 'unknown'; }
  toJson() {
    const j = {
      code: this.code, name: this.name, severity: this.severity,
      message: this.message,
      file: this.span?.file ?? null, line: this.span?.line ?? 0, col: this.span?.col ?? 0,
      endLine: this.span?.endLine ?? this.span?.line ?? 0, endCol: this.span?.endCol ?? this.span?.col ?? 0,
    };
    if (this.hint) j.hint = this.hint;
    if (this.fix) j.fix = this.fix;
    if (this.notes.length) j.notes = this.notes.map(n => ({ message: n.message, file: n.span?.file, line: n.span?.line, col: n.span?.col }));
    // v1.1 S-1(--proof-format smt-lib,plan §4.21):证明义务追溯字段(additive;只增不改——
    // 仅 checker 选项 proofAnnotate 开启时由 M3045/W3105 发射点挂载 proofId/solverStatus,
    // 其余诊断恒不带这两个字段,不带新旗标的既有 --json 输出逐字节不变)。
    // solver_status 是 Ming 内部 QF_LIA 证明器的判定口径(proven→unsat/有反例→sat/放弃→unknown),
    // 不是外部求解器结论——语义见 docs/proof-protocol.md。
    if (this.proofId) j.proof_obligation_id = this.proofId;
    if (this.solverStatus) j.solver_status = this.solverStatus;
    return j;
  }
}

export class MingError extends Error {
  constructor(diags) {
    super(diags[0]?.message ?? 'unknown error');
    this.diags = diags;
  }
}

const RESET = '\x1b[0m', BOLD = '\x1b[1m', RED = '\x1b[31m', YELLOW = '\x1b[33m', CYAN = '\x1b[36m', DIM = '\x1b[2m';

function colorize(enable, s, c) { return enable ? c + s + RESET : s; }

// 人类可读渲染:file:line:col: severity code[name]: message + 源码行 + 脱字符
export function formatDiag(d, color = false) {
  const out = [];
  const sev = d.severity === 'error'
    ? colorize(color, 'error', RED)
    : colorize(color, 'warning', YELLOW);
  const head = `${d.span?.file ?? '<unknown>'}:${d.span?.line ?? 0}:${d.span?.col ?? 0}: ${sev} ${colorize(color, d.code + '[' + d.name + ']', BOLD)}: ${d.message}`;
  out.push(head);
  if (d.span && d.span.file && sourceLineCache.has(d.span.file)) {
    const lines = sourceLinesFor(d.span.file);
    const ln = d.span.line;
    if (lines && ln >= 1 && ln <= lines.length) {
      const text = lines[ln - 1];
      const gutter = String(ln).padStart(4);
      out.push(colorize(color, `    ${gutter} | `, DIM) + text.replace(/\t/g, '    '));
      const width = Math.max(1, (d.span.endLine === ln ? d.span.endCol : d.span.col + 1) - d.span.col);
      const pad = ' '.repeat(gutter.length + 4 + Math.max(0, d.span.col - 1));
      out.push(colorize(color, pad + '^'.repeat(Math.min(width, 40)), d.severity === 'error' ? RED : YELLOW));
    }
  }
  if (d.hint) out.push(colorize(color, '  hint: ' + d.hint, CYAN));
  for (const n of d.notes) out.push(colorize(color, `  note: ${n.message} (${n.span?.file}:${n.span?.line}:${n.span?.col})`, DIM));
  return out.join('\n');
}

// P4-2(内存切片):源码行缓存惰性化——cacheSourceLines 只存原始 src 字符串(零诊断时
// 不切行,避免 50k 行 check 白付 50k 字符串切片);首次文本诊断摘录需要某文件时按旧口径
// split(/\r?\n/) 并原地用 lines 数组替换 Map 条目(不再同时保留 raw 与 lines)。JSON 诊断
// 不读此缓存输出(逐字节不变);clearSourceCache 清理所有 raw/lines 条目(watch 重检查
// 前调用);同 file 再次 cacheSourceLines 覆盖旧条目(不残留上次源码/旧行)。
const sourceLineCache = new Map();
function sourceLinesFor(file) {
  const entry = sourceLineCache.get(file);
  if (typeof entry === 'string') {
    const lines = entry.split(/\r?\n/);
    sourceLineCache.set(file, lines);
    return lines;
  }
  return entry;
}
export function cacheSourceLines(file, src) {
  sourceLineCache.set(file, src);
}
export function clearSourceCache() { sourceLineCache.clear(); }

export function err(code, message, span, hint, notes) {
  return new Diagnostic(code, SEVERITY.ERROR, message, span, hint ?? CODE_HINTS[code] ?? null, notes ?? []);
}
export function warn(code, message, span, hint, notes) {
  return new Diagnostic(code, SEVERITY.WARNING, message, span, hint ?? CODE_HINTS[code] ?? null, notes ?? []);
}

// 诊断数组 → --json 协议载荷的单一事实来源(v0.69,ADR-005 清单 3):CLI --json 与
// eval Err 载荷共用同一映射,消除"bin/ming.js 本地同构函数"的双份漂移面。
export function diagJson(diags) {
  return diags.map(d => d.toJson());
}
