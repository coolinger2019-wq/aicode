// src/stdmeta.js — std 模块 API 元数据(panics/cost)与签名渲染(plan §23 Wave 1 A5)。
//
// 单一事实来源:
//   - 函数集合 / 参数 / 返回类型 / 效果 → src/checker.js 的 STD_MODULES(本文件不抄签名);
//   - 本文件只补两类信息:
//       1) STD_META:每模块每函数的 panics / cost 文本(docs_check [9] 强制与 STD_MODULES
//          一一对应:无缺无多,且两字段非空);
//       2) 类型对象 → 签名字符串渲染(`ming api` 使用,委托 src/checker.js 的 typeStr 单一事实来源)。
//   - STD_SIG_OVERRIDES:仅**渲染文本**的覆盖(不改 checker 语义 / 不改签名类型系统):
//       · sync 5 个函数在 STD_MODULES 中是占位形状(参数/泛型变量由 checker 特例解析),
//         覆盖为 GUIDE §18 std.sync 的权威签名;
//       · json.parse / json.stringify_untrusted 与 bin.unpack_* 6 个函数是载体分派签名
//         (按实参载体返回净/污两种结果),单类型位置无法表达,覆盖为同时列出两分支的权威文本;
//       · base64.encode/decode 与 utf8.decode/encode(ADR-036 T1)4 个函数、以及
//         compress.gzip/gunzip(ADR-036 T3)2 个函数同属载体分派签名;
//       合计 5 + 2 + 6 + 4 + 2 = 19 个函数使用 override。
//
// 口径说明:
//   - panics:列出该函数可能触发的 panic 码(直接 throw 的 M 码 + 经由 fs/net/exec 授权门
//     M3054/M3056/M3057、内存配额 M4011、墙钟配额 M4012、以及 C 后端 mem.alloc 失败 M4011)。
//     返回 Result/Option 且不 panic 的函数写「无」或「无(返回 Result/... )」。
//   - cost:简短复杂度/代价描述,非形式化上限;阻塞/网络类给出主要代价来源。

import { typeStr } from './checker.js';

export const STD_MODULE_DESC = {
  math: '浮点数学(纯函数)',
  io: '标准输入读取(io 效果;返回值 Untrusted[str])',
  time: '时间与睡眠(time 效果)',
  fs: '文件系统(fs 效果;路径授权可由参数化 fs 效果限制)',
  re: '正则(纯函数;pattern 非法 → M4001)',
  rand: '确定性伪随机(rand 效果;经 rand.seed 播种)',
  crypto: '哈希/HMAC/AES(crypto 效果;确定性/随机 nonce 见文档)',
  bin: '显式字节序打包/解包(纯函数)',
  net: 'HTTP 客户端与本地 serve(net 效果;host/scheme 授权可参数化)',
  fmt: '数值/文本格式化(纯函数)',
  log: '分级日志(io 效果;写 stderr)',
  proc: '外部进程执行(proc 效果;exec 授权可参数化)',
  env: '环境变量(env 效果;get 返回污值)',
  unstr: '污点标记与路径净化族(纯函数)',
  sync: '结构化并发(sync 效果;worker 隔离)',
  json: 'JSON 序列化/解析(纯函数)',
  path: '路径操作(纯函数)',
  str: '字符串纯函数(join / index_of)',
  base64: 'Base64 严格编解码(RFC 4648 标准字母表;纯函数)',
  utf8: 'UTF-8 严格校验/编解码与字节边界(纯函数)',
  unicode: '码点/标量值算法(纯函数)',
  compress: 'gzip 压缩/有上限解压(Node 内置 zlib;纯函数)',
  flag: 'CLI 长选项解析(argv 污值保持;纯函数)',
  mem: '原生内存(unsafe 效果;仅 C 原生后端 ming cc 执行)',
};

// 与 src/checker.js 的 STD_MODULES 一一对应(24 模块 / 142 函数)。
export const STD_META = {
  math: {
    sqrt: { panics: '无', cost: 'O(1)' },
    pow: { panics: '无', cost: 'O(1)' },
    abs: { panics: '无', cost: 'O(1)' },
    floor: { panics: '无', cost: 'O(1)' },
    ceil: { panics: '无', cost: 'O(1)' },
    round: { panics: '无', cost: 'O(1)' },
    min: { panics: '无', cost: 'O(1)' },
    max: { panics: '无', cost: 'O(1)' },
    exp: { panics: '无', cost: 'O(1)' },
    ln: { panics: '无', cost: 'O(1)' },
    sin: { panics: '无', cost: 'O(1)' },
    cos: { panics: '无', cost: 'O(1)' },
    tan: { panics: '无', cost: 'O(1)' },
    asin: { panics: '无', cost: 'O(1)' },
    acos: { panics: '无', cost: 'O(1)' },
    atan: { panics: '无', cost: 'O(1)' },
    atan2: { panics: '无', cost: 'O(1)' },
    sinh: { panics: '无', cost: 'O(1)' },
    cosh: { panics: '无', cost: 'O(1)' },
    tanh: { panics: '无', cost: 'O(1)' },
    log2: { panics: '无', cost: 'O(1)' },
    log10: { panics: '无', cost: 'O(1)' },
    cbrt: { panics: '无', cost: 'O(1)' },
    hypot: { panics: '无', cost: 'O(1)' },
    pi: { panics: '无', cost: 'O(1)' },
    e: { panics: '无', cost: 'O(1)' },
  },
  io: {
    read_line: { panics: 'M4011(内存配额)', cost: 'O(n)(行长;首次调用读入全部 stdin)' },
    read_to_end: { panics: 'M4011(内存配额)', cost: 'O(n)(剩余 stdin 长度)' },
  },
  time: {
    now_ms: { panics: '无', cost: 'O(1)' },
    sleep: { panics: 'M4012(墙钟配额)', cost: '等待指定毫秒(受 --max-ms 钳制)' },
    monotonic_ms: { panics: '无', cost: 'O(1)' },
    date_parts: { panics: '无', cost: 'O(1)' },
    format_iso: { panics: '无', cost: 'O(1)' },
    parse_iso: { panics: '无(返回 Result)', cost: 'O(1)' },
  },
  fs: {
    read_file: { panics: 'M3054(fs 授权拒绝), M4011(内存配额)', cost: 'O(文件大小) 系统调用+读取' },
    write_file: { panics: 'M3054(fs 授权拒绝)', cost: 'O(内容长度) 系统调用+写入' },
    append_file: { panics: 'M3054(fs 授权拒绝)', cost: 'O(内容长度) 系统调用+写入' },
    exists: { panics: 'M3054(fs 授权拒绝)', cost: 'O(1) 系统调用' },
    is_dir: { panics: 'M3054(fs 授权拒绝)', cost: 'O(1) 系统调用' },
    list_dir: { panics: 'M3054(fs 授权拒绝), M4011(内存配额)', cost: 'O(条目数) 系统调用' },
    make_dir: { panics: 'M3054(fs 授权拒绝)', cost: 'O(1) 系统调用' },
    remove_file: { panics: 'M3054(fs 授权拒绝)', cost: 'O(1) 系统调用' },
    metadata: { panics: 'M3054(fs 授权拒绝)', cost: 'O(1) 系统调用' },
    copy_file: { panics: 'M3054(fs 授权拒绝)', cost: 'O(文件大小) 系统调用' },
    rename: { panics: 'M3054(fs 授权拒绝)', cost: 'O(1) 系统调用(同卷改名)' },
    remove_dir: { panics: 'M3054(fs 授权拒绝)', cost: 'O(1) 系统调用' },
    remove_dir_recursive: { panics: 'M3054(fs 授权拒绝)', cost: 'O(子树条目数) 系统调用' },
    read_bytes: { panics: 'M3054(fs 授权拒绝), M4011(内存配额)', cost: 'O(文件大小) 系统调用+读取' },
    read_bytes_range: { panics: 'M3054(fs 授权拒绝), M4011(内存配额)', cost: 'O(实际读取字节数) 系统调用+读取' },
    write_bytes: { panics: 'M3054(fs 授权拒绝)', cost: 'O(字节数) 系统调用+写入' },
    append_bytes: { panics: 'M3054(fs 授权拒绝)', cost: 'O(字节数) 系统调用+写入' },
  },
  re: {
    is_match: { panics: 'M4001(非法正则 pattern)', cost: 'O(n)(正则匹配,可能回溯)' },
    find: { panics: 'M4001(非法正则 pattern)', cost: 'O(n)(正则匹配,可能回溯)' },
    find_all: { panics: 'M4001(非法正则 pattern)', cost: 'O(n)(正则全局匹配,可能回溯)' },
    replace: { panics: 'M4001(非法正则 pattern)', cost: 'O(n)(正则全局匹配,可能回溯)' },
    split: { panics: 'M4001(非法正则 pattern)', cost: 'O(n)(正则全局匹配,可能回溯)' },
    is_match_bytes: { panics: 'M4001(非法正则 pattern)', cost: 'O(n)(latin1 解码 + 正则匹配)' },
    find_bytes: { panics: 'M4001(非法正则 pattern)', cost: 'O(n)(latin1 解码 + 正则匹配)' },
    replace_bytes: { panics: 'M4001(非法正则 pattern)', cost: 'O(n)(latin1 解码 + 正则匹配)' },
  },
  rand: {
    u64: { panics: '无', cost: 'O(1)' },
    f64: { panics: '无', cost: 'O(1)' },
    range: { panics: 'M4001(lo >= hi)', cost: 'O(1)' },
    seed: { panics: '无', cost: 'O(1)' },
  },
  crypto: {
    md5: { panics: '无', cost: 'O(n)(字符串长度)' },
    sha1: { panics: '无', cost: 'O(n)(字符串长度)' },
    sha256: { panics: '无', cost: 'O(n)(字符串长度)' },
    sha384: { panics: '无', cost: 'O(n)(字符串长度)' },
    sha512: { panics: '无', cost: 'O(n)(字符串长度)' },
    hmac_md5: { panics: '无', cost: 'O(n)(消息长度)' },
    hmac_sha1: { panics: '无', cost: 'O(n)(消息长度)' },
    hmac_sha256: { panics: '无', cost: 'O(n)(消息长度)' },
    hmac_sha384: { panics: '无', cost: 'O(n)(消息长度)' },
    hmac_sha512: { panics: '无', cost: 'O(n)(消息长度)' },
    aes256_encrypt: { panics: '无(返回 Result:key 须 32 字节)', cost: 'O(n)(明文长度)' },
    aes256_decrypt: { panics: '无(返回 Result:key/密文非法或校验失败)', cost: 'O(n)(密文长度)' },
    aes256_gcm_encrypt: { panics: '无(返回 Result:key 须 32 字节)', cost: 'O(n)(明文长度)' },
    aes256_gcm_decrypt: { panics: '无(返回 Result:key/密文非法或认证失败)', cost: 'O(n)(密文长度)' },
  },
  bin: {
    pack_u16_le: { panics: 'M4001(值超出 u16 范围)', cost: 'O(1)' },
    pack_u16_be: { panics: 'M4001(值超出 u16 范围)', cost: 'O(1)' },
    pack_u32_le: { panics: 'M4001(值超出 u32 范围)', cost: 'O(1)' },
    pack_u32_be: { panics: 'M4001(值超出 u32 范围)', cost: 'O(1)' },
    pack_u64_le: { panics: '无(i64 按 u64 补码位型)', cost: 'O(1)' },
    pack_u64_be: { panics: '无(i64 按 u64 补码位型)', cost: 'O(1)' },
    unpack_u16_le: { panics: '无(越界返回 Err)', cost: 'O(1)' },
    unpack_u16_be: { panics: '无(越界返回 Err)', cost: 'O(1)' },
    unpack_u32_le: { panics: '无(越界返回 Err)', cost: 'O(1)' },
    unpack_u32_be: { panics: '无(越界返回 Err)', cost: 'O(1)' },
    unpack_u64_le: { panics: '无(越界返回 Err)', cost: 'O(1)' },
    unpack_u64_be: { panics: '无(越界返回 Err)', cost: 'O(1)' },
  },
  net: {
    http_get: { panics: 'M3056(net 授权拒绝), M4011(内存配额), M4012(墙钟配额)', cost: '网络往返(默认 35s 超时) + O(响应体大小)' },
    http_request: { panics: 'M3056(net 授权拒绝), M4011(内存配额), M4012(墙钟配额)', cost: '网络往返(默认 35s 超时) + O(响应体大小)' },
    http_request_opts: { panics: 'M3056(net 授权拒绝), M4011(内存配额), M4012(墙钟配额)', cost: '网络往返(超时由参数指定) + O(响应体大小)' },
    serve: { panics: 'M4012(墙钟配额)', cost: '常驻:绑定 127.0.0.1 后永不返回(worker-per-connection)' },
  },
  fmt: {
    fixed: { panics: '无', cost: 'O(1)' },
    hex: { panics: '无', cost: 'O(1)' },
    bin: { panics: '无', cost: 'O(1)' },
    exp: { panics: '无', cost: 'O(1)' },
    align: { panics: 'M4001(非法对齐模式)', cost: 'O(n)(字符串长度 + 补齐宽度)' },
  },
  log: {
    debug: { panics: '无', cost: 'O(n)(消息长度;受级别过滤)' },
    info: { panics: '无', cost: 'O(n)(消息长度;受级别过滤)' },
    warn: { panics: '无', cost: 'O(n)(消息长度;受级别过滤)' },
    error: { panics: '无', cost: 'O(n)(消息长度;受级别过滤)' },
    set_level: { panics: 'M4001(非法日志级别)', cost: 'O(1)' },
    get_level: { panics: '无', cost: 'O(1)' },
  },
  proc: {
    exec: { panics: 'M3057(exec 授权拒绝), M4011(内存配额), M4012(墙钟配额)', cost: '子进程执行+等待(最坏 60s) + O(输出长度)' },
  },
  env: {
    get: { panics: '无', cost: 'O(1)' },
    set: { panics: '无(返回 Result)', cost: 'O(1)' },
    remove: { panics: '无', cost: 'O(1)' },
  },
  unstr: {
    mark: { panics: '无', cost: 'O(1)' },
    mark_json: { panics: '无', cost: 'O(1)' },
    sanitize_path: { panics: '无(返回 Result)', cost: 'O(n)(路径长度)' },
    sanitize_cli_path: { panics: '无(返回 Result)', cost: 'O(n)(路径长度)' },
  },
  sync: {
    spawn: { panics: 'M4001(目标非模块函数/闭包/参数序列化超 32MB/worker 启动失败)', cost: 'O(参数大小) 序列化 + worker 启动成本(子任务在隔离 worker 运行)' },
    spawn_all: { panics: 'M4001(目标非模块函数/闭包), M4012(墙钟配额)', cost: 'O(n × 参数大小) 序列化 + n 个 worker 启动(子任务并行)' },
    join: { panics: 'M4001(非句柄), M4012(墙钟配额)', cost: '阻塞至子任务完成(最长 120s 超时返回 Err)' },
    join_detailed: { panics: 'M4001(非句柄/超时参数非法), M4012(墙钟配额)', cost: '阻塞至子任务完成(可设超时,缺省 120s)' },
    cancel: { panics: 'M4001(非句柄)', cost: 'O(1)' },
  },
  json: {
    stringify: { panics: '无', cost: 'O(n)(值大小)' },
    stringify_untrusted: { panics: '无', cost: 'O(n)(值大小)' },
    parse: { panics: '无(解析失败返回 Err)', cost: 'O(n)(文本长度)' },
  },
  path: {
    join: { panics: '无', cost: 'O(n)(路径长度)' },
    base_name: { panics: '无', cost: 'O(n)(路径长度)' },
    dir_name: { panics: '无', cost: 'O(n)(路径长度)' },
    extension: { panics: '无', cost: 'O(n)(路径长度)' },
  },
  str: {
    join: { panics: 'M4011(内存配额)', cost: 'O(总字符数)(单次拼接)' },
    index_of: { panics: '无', cost: 'O(n)(典型;最坏 O(n*m))' },
  },
  base64: {
    encode: { panics: 'M4011(内存配额)', cost: 'O(n)(输入字节数)' },
    decode: { panics: 'M4011(内存配额)', cost: 'O(n)(输入字符数;数据错返回 Err)' },
  },
  utf8: {
    is_valid: { panics: '无', cost: 'O(n)(字节数)' },
    decode: { panics: 'M4011(内存配额)', cost: 'O(n)(字节数;非法 UTF-8 返回 Err)' },
    encode: { panics: 'M4011(内存配额)', cost: 'O(n)(UTF-16 码元数;孤立代理项返回 Err)' },
    char_count: { panics: '无(非法 UTF-8 返回 Err)', cost: 'O(n)(字节数)' },
    char_boundary: { panics: '无', cost: 'O(1)' },
  },
  unicode: {
    char_len: { panics: '无', cost: 'O(n)(码点数)' },
    codepoints: { panics: 'M4011(内存配额)', cost: 'O(n)(输出码点数)' },
    is_scalar: { panics: '无', cost: 'O(1)' },
    from_codepoint: { panics: 'M4011(内存配额)', cost: 'O(1)' },
  },
  compress: {
    gzip: { panics: 'M4011(内存配额)', cost: 'O(n)(宽松上界;输入字节数)' },
    gunzip: { panics: 'M4011(内存配额)', cost: 'O(n + 输出)(宽松上界;数据错/超限返回 Err)' },
  },
  flag: {
    parse: { panics: 'M4001(非法 spec), M4011(内存配额)', cost: 'O(总字符数 + 输出条目数)' },
  },
  mem: {
    alloc: { panics: 'M4016(非 C 原生后端);C 后端分配失败 M4011', cost: 'O(1)(仅 ming cc 真实执行)' },
    free: { panics: 'M4016(非 C 原生后端)', cost: 'O(1)(仅 ming cc 真实执行)' },
  },
};

// sync 5 函数在 STD_MODULES 里是占位形状(参数由 checker 特例解析,GUIDE §18 std.sync 为权威);
// 仅覆盖渲染文本,不改 checker 语义。
export const STD_SIG_OVERRIDES = {
  sync: {
    spawn: 'fn spawn(f: (T1..Tn) -> R, args...) -> Join[R]',
    spawn_all: 'fn spawn_all(f: (T) -> R, xs: Vec[T]) -> Vec[Result[R, str]]',
    join: 'fn join(h: Join[R]) -> Result[R, str]',
    join_detailed: 'fn join_detailed(h: Join[R], timeout_ms: i64?) -> Result[R, Json]',
    cancel: 'fn cancel(h: Join[R]) -> bool',
  },
  json: {
    parse: 'fn parse(s: str | Untrusted[str]) -> Result[Json, str] | Result[Untrusted[Json], str]',
    stringify_untrusted: 'fn stringify_untrusted(v: (JSON 兼容) | Untrusted[Json]) -> Untrusted[str] | str',
  },
  bin: {
    unpack_u16_le: 'fn unpack_u16_le(a: Vec[u8] | Untrusted[Vec[u8]], b: i64) -> Result[i64, str] | Result[Untrusted[i64], str]',
    unpack_u16_be: 'fn unpack_u16_be(a: Vec[u8] | Untrusted[Vec[u8]], b: i64) -> Result[i64, str] | Result[Untrusted[i64], str]',
    unpack_u32_le: 'fn unpack_u32_le(a: Vec[u8] | Untrusted[Vec[u8]], b: i64) -> Result[i64, str] | Result[Untrusted[i64], str]',
    unpack_u32_be: 'fn unpack_u32_be(a: Vec[u8] | Untrusted[Vec[u8]], b: i64) -> Result[i64, str] | Result[Untrusted[i64], str]',
    unpack_u64_le: 'fn unpack_u64_le(a: Vec[u8] | Untrusted[Vec[u8]], b: i64) -> Result[i64, str] | Result[Untrusted[i64], str]',
    unpack_u64_be: 'fn unpack_u64_be(a: Vec[u8] | Untrusted[Vec[u8]], b: i64) -> Result[i64, str] | Result[Untrusted[i64], str]',
  },
  base64: {
    encode: 'fn encode(a: Vec[u8] | Untrusted[Vec[u8]]) -> str | Untrusted[str]',
    decode: 'fn decode(a: str | Untrusted[str]) -> Result[Vec[u8], str] | Result[Untrusted[Vec[u8]], str]',
  },
  utf8: {
    decode: 'fn decode(a: Vec[u8] | Untrusted[Vec[u8]]) -> Result[str, str] | Result[Untrusted[str], str]',
    encode: 'fn encode(a: str | Untrusted[str]) -> Result[Vec[u8], str] | Result[Untrusted[Vec[u8]], str]',
  },
  compress: {
    gzip: 'fn gzip(a: Vec[u8] | Untrusted[Vec[u8]]) -> Result[Vec[u8], str] | Result[Untrusted[Vec[u8]], str]',
    gunzip: 'fn gunzip(a: Vec[u8] | Untrusted[Vec[u8]], b: i64) -> Result[Vec[u8], str] | Result[Untrusted[Vec[u8]], str]',
  },
};

// 参数位特殊标记 → 展示用类型文本。
//   outstr / outbytes = 出向透传槽(类型仍是净类型 str / Vec[u8]);
//   jsonval = JSON 兼容类型(GUIDE §18 std.json:int/float/bool/str/Vec[T]/Map[str,T]/Option[T]/元组/Json)。
const SPECIAL_PARAM_TYPES = {
  outstr: 'str',
  outbytes: 'Vec[u8]',
  jsonval: '(JSON 兼容)',
};

// STD_MODULES 类型对象 → 签名字符串。委托 src/checker.js 的 typeStr(唯一事实来源):
// typeStr 覆盖 checker 的全部类型形态(int/float/bool/str/json/unit/never/vec/map/opt/res/
// range/join/ptr/slice/untrusted/future/tuple/fn/struct/enum 等),避免第二份渲染规则漂移:
//   · unit → `()`(不是 `unit`);函数类型 → `(参数类型) -> 返回类型`(不带 `fn` 前缀);
//   · future → Future[T];range → Range[T];等等。
// 唯一例外:泛型变量 `{k:'var'}` 在无绑定时 typeStr 给 `?`;此处给 `T`(sync 5 函数已由
// STD_SIG_OVERRIDES 覆盖渲染,var 仅在那些占位形状里出现)。
export function renderType(t) {
  if (typeof t === 'string') return SPECIAL_PARAM_TYPES[t] ?? t;
  if (!t || typeof t !== 'object') return '?';
  if (t.k === 'var') return 'T';
  return typeStr(t);
}

const PARAM_NAMES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

// 由 STD_MODULES 函数项渲染签名(参数名取位置名 a..h;sync 用覆盖文本)。
export function renderSignature(mod, fn) {
  const ov = STD_SIG_OVERRIDES[mod]?.[fn.name];
  if (ov) return ov;
  const ps = (fn.params ?? []).map((p, i) => `${PARAM_NAMES[i] ?? 'p' + i}: ${renderType(p)}`).join(', ');
  return `fn ${fn.name}(${ps}) -> ${renderType(fn.ret)}`;
}

export function effectsOf(fn) {
  return fn.effect ? [fn.effect] : [];
}
