// src/cbackend.js — C 后端 C1(v0.39):eligible 数值函数 → C(GCC/Clang -O2)
//
// 资格分析直接复用 wasm 层(analyzeEligibility numericOnly = i64/u64/f64 签名,
// design.md §6.8 "零新判定逻辑")。映射:
//   i64 → long long / u64 → unsigned long long / f64 → double
//   checked 运算 → __builtin_add/sub/mul_overflow;除/模/移位显式守卫
//   panic → ming_panic(发射期嵌入的完整诊断首行)+ exit(101)
//
// panic 消息逐点对齐:
//   M4002(溢出/移位) = 四引擎统一(v0.81 N-65.4 架构师收口:main 与 eligible 函数同模板,
//     与 tree/VM/wasm 逐字,含操作数值,如 "整数+溢出:a + b 超出 i64 范围";除法溢出为
//     tree 专属模板 "整数除法溢出:a / b")
//   M4004(除零/取模零) = main 内具体消息(含操作数)/ eligible 函数内泛化(同族登记不预支)
// 诊断首行格式 = formatDiag 非TTY:"file:line:col: error CODE[name]: message"
//
// C1 明确不做(C2):str/Vec/Map 传参、容器 for-in、float→int 截断、f64 的
// print/diag(JS 最短往返格式与 printf 无法逐字保证)、std.math 仅位级精确子集。
//
// v1.12(ADR-023,P1 6.2 batch 4):C 后端真实 fs 发射 MVP——五内建
// read_file/write_file/append_file/exists/is_dir 直包 C stdio + 逐函数授权表
// (ming_fs_match 严格复刻 interp fsPatternMatch 三形态)+ ming_fs_authorize 前置
// M3054 强制(首行逐字);载体面 ming_res_s(Result[str,*])/rbool(Result[bool,*]
// 复用 ming_res 的 long long v 槽);资格面 opts.fsEffects/sigExt4(C 专用,wasm 不传)。
// v1.13(ADR-024,P1 6.2 batch 5):fs 发射第二批 = 载体批——11 内建全量发射
// (read_bytes/read_bytes_range/write_bytes/append_bytes/list_dir/make_dir/remove_file/
// remove_dir/remove_dir_recursive/copy_file/rename)。载体面:Vec[u8] ≡ ming_vec 复用
// (元素 long long 承载字节值,vu8)、Vec[str] = 新 ming_vecs(vs)、Result 载体
// rvec(Result[Untrusted[Vec[u8]],str] 擦除 ≡ Vec[u8])/rvecs(Result[Vec[Untrusted[str]],str]
// 擦除 ≡ Vec[str]);copy_file/rename 调用点前置两次 ming_fs_authorize(源/目标,实参源码序);
// metadata 维持具名拒绝(Untrusted[Json] 载体批,ADR-024 §4)。P2-2b:局部 Vec[str] 构造/字面量/push/join
// 进入 C 静态子集(按需运行时);get/下标赋值/其他 mut/for-in/函数签名仍具名拒绝。
// v1.14(ADR-025,P1 6.2 batch 6):net 发射 MVP = net.http_get(http:// 明文)。载体面:
// 元组 (i64, Untrusted[str]) = 扁平特化 ming_hs(status/body,无指针零释放面)+ Result 变体
// ming_res_hs(rhs);消费面 = is_ok/is_err/unwrap/unwrap_err + let (s, b) 二元 PTuple 解构
// (仅 (i64, str) 对;通用元组 = 载体泛化批)。强制面:net_auth_<idx>[] host 表 +
// net_scheme_<idx>[] scheme 表(可选)+ ming_net_authorize 连接前 M3056 强制(消息与 interp
// netGate 逐字,exit 101;urlHostOf/urlSchemeOf 镜像,解析失败 fail-closed);裸 net = 零表
// 零检查。运行时 ming_net_get:POSIX socket + winsock2(#ifdef 分派;winsock2 先于 windows.h)、
// HTTP/1.1 GET、35s 收发超时(SO_RCVTIMEO/SO_SNDTIMEO;connect 阻塞容忍——登记)、8MB 上限
// (超限 → Err;interp 截断——ADR 裁决的差异面)、https → Err 具名(C 腿无 TLS)、无代理/无
// 重定向跟随(登记)。proc 维持具名拒绝。
// 【资格面(联调批已收口)】opts.netEffects 旗标 = fsEffects 同款——单一事实在
// src/wasm.js(isEligibleShape 的 effectOk 白名单);实现 agent 批曾因禁改 wasm.js 仅
// main 直呼形态可达,联调批已给 wasm.js 补 netEffects 白名单(ADR-025 联调批),
// helper fn 形态自动解除,cbackend 零改动。wasm 路径不传 → net 永不 eligible 现状不变。

import { Unsupported, analyzeEligibility } from './wasm.js';
// v1.12(ADR-023):帧授权三值提取单一事实来源(undefined=未声明 fs / null=裸 fs 无界 /
// string[]=参数化模式集)。interp 不导入 cbackend,无循环导入;b22 spec §6 已定案
// C 可达形态集上"每函数自声明集 ≡ interp 帧授权"。
// v1.14(ADR-025):netFrameAuth 同构三值(undefined/null/host 集+非枚举 schemes 属性)。
import { fsFrameAuth, netFrameAuth } from './interp.js';
// P2-1b-3:C 面 std 发射表单一事实来源 = STD_SURFACE.c / STD_SURFACE.auth(与 §162.5 守卫同源;
// 导入图 cbackend → stdmeta → typestr 无环;wasm.js 保持零导入独立例外)。
import { STD_SURFACE } from './stdmeta.js';

// ---------- 小工具 ----------

// C 字符串字面量体转义
function cstr(text) {
  return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    .replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')
    .replace(/\0/g, '\\000');
}

const CTYPE = { i64: 'long long', u64: 'unsigned long long', f64: 'double', bool: 'long long', str: 'ming_str', vi64: 'ming_vec', vu8: 'ming_vec', vs: 'ming_vecs', mi64: 'ming_map', oi64: 'ming_opt', os: 'ming_opts', ri64: 'ming_res', rstr: 'ming_res_s', rbool: 'ming_res', rvec: 'ming_res_v', rvecs: 'ming_res_vs', hs: 'ming_hs', rhs: 'ming_res_hs', pu8: 'unsigned char*', pcu8: 'const unsigned char*' }; // v0.54/C5:bool 局部 + Ptr[mut u8]/Ptr[u8];v1.12(ADR-023):rstr = Result[str,*](ming_res_s)/rbool = Result[bool,*](复用 ming_res 的 long long v 槽);v1.13(ADR-024):vu8 = Vec[u8] ≡ ming_vec 复用(元素 long long 承载字节值)/vs = Vec[str](新 ming_vecs)/rvec = Result[Untrusted[Vec[u8]],*](擦除 ≡ Vec[u8])/rvecs = Result[Vec[Untrusted[str]],*](擦除 ≡ Vec[str]);v1.14(ADR-025):hs = 元组 (i64, Untrusted[str]) 扁平特化(ming_hs,status+body,无指针零释放面)/rhs = Result[(i64, Untrusted[str]),str](ming_res_hs);P4-A1a:os = Option[str](新 ming_opts)
const CSUF = { i64: 'LL', u64: 'ULL', f64: '' };
const FMT = { i64: '%lld', u64: '%llu' };

// std.math 位级精确子集:sqrt(IEEE 正确舍入)、fabs/floor/ceil/fmin/fmax(IEEE 定义)。
// round 单独实现:JS Math.round = floor(x+0.5)(半数向上),C round() 是半数远离零。
// 其余超越函数 JS/库实现可能差 1 ulp,C1 不收(emit 期 Unsupported → 整体回落)。
// P2-1b-3:MATH_SAFE 自 STD_SURFACE.c.mathSafe 派生(顺序保持);MATH_CNAME 为 C 名称实现叶。
export const MATH_SAFE = new Set(STD_SURFACE.c.mathSafe);
const MATH_CNAME = { sqrt: 'sqrt', abs: 'fabs', floor: 'floor', ceil: 'ceil', min: 'fmin', max: 'fmax' };

// v1.12(ADR-023):C 面 fs 发射 = 五内建(batch 4)+ 载体批 11 内建(v1.13/ADR-024;
// 与 C 运行时 ming_fs_* 一一对应)。ret 载体:read_file → rstr(Result[Untrusted[str],str]
// 运行时擦除 ≡ str)、write_file/append_file → rbool(Result[bool,str])、exists/is_dir → bool;
// v1.13(ADR-024):read_bytes/read_bytes_range → rvec(Result[Untrusted[Vec[u8]],str] 擦除
// ≡ Vec[u8])、list_dir → rvecs(Result[Vec[Untrusted[str]],str] 擦除 ≡ Vec[str])、
// write_bytes/append_bytes → rbool(实参 1 = vu8)、make_dir/remove_file/remove_dir/
// remove_dir_recursive/copy_file/rename → rbool。
// 路径实参位:STD_SURFACE.auth.fs.args 同源——单路径内建恒第 0 参;copy_file/rename 双路径位
// (paths: 2,emitFsCall 前置两次 authorize,源码序)。metadata 不发射(Untrusted[Json]
// 载体批,ADR-024 §4,emitFsCall/let 兜底具名拒绝)。
// P2-1b-3:FS_SIGS 名称/arity 顺序自 STD_SURFACE.c.fs 派生、paths 自 STD_SURFACE.auth.fs.args
// 派生(仅长度 2 时发射 paths:2,保持表键形/键序不变);C_FS_RET 为 C 载体实现叶。
const C_FS_RET = {
  read_file: 'rstr', write_file: 'rbool', append_file: 'rbool', exists: 'bool', is_dir: 'bool',
  read_bytes: 'rvec', read_bytes_range: 'rvec', write_bytes: 'rbool', append_bytes: 'rbool',
  list_dir: 'rvecs', make_dir: 'rbool', remove_file: 'rbool', remove_dir: 'rbool',
  remove_dir_recursive: 'rbool', copy_file: 'rbool', rename: 'rbool',
};
export const FS_SIGS = Object.fromEntries(Object.entries(STD_SURFACE.c.fs).map(([n, arity]) => {
  const p = STD_SURFACE.auth.fs.args[n];
  return [n, Object.assign({ arity, ret: C_FS_RET[n] }, p && p.length === 2 ? { paths: 2 } : {})];
}));

// v1.14(ADR-025):C 面 net 发射 = net.http_get 单内建 MVP(与 C 运行时 ming_net_get 一一
// 对应)。ret = rhs(Result[(i64, Untrusted[str]),str]——(status, body) 元组,Untrusted
// 运行时擦除 ≡ str)。http_request/http_request_opts(需 Json/Map 载体 = 载体泛化批)与
// serve(C 面服务端 = 独立裁决)不在本批,emitNetCall/let 兜底具名拒绝(ADR-025 §4)。
// P2-1b-3:NET_SIGS 名称/arity 顺序自 STD_SURFACE.c.net 派生;C_NET_RET 为 C 载体实现叶。
const C_NET_RET = { http_get: 'rhs' };
export const NET_SIGS = Object.fromEntries(Object.entries(STD_SURFACE.c.net).map(([n, arity]) => [n, { arity, ret: C_NET_RET[n] }]));

// 诊断首行(= formatDiag 非TTY 第一行;panic 无 hint,调用栈节 C1 不复刻)
function diagHead(span, code, name, msg) {
  const f = span?.file ?? '<unknown>';
  return `${f}:${span?.line ?? 0}:${span?.col ?? 0}: error ${code}[${name}]: ${msg}`;
}

// Ming 类型节点 → 载体类型(C3 起:str/Vec[i64]/Map[str,i64]/Option[i64] 全消费面)
function mingTyNum(t) {
  if (!t) return null;
  if (t.k === 'int' && t.bits === 64) return t.signed ? 'i64' : 'u64';
  if (t.k === 'float' && t.bits === 64) return 'f64';
  if (t.k === 'str') return 'str';
  if (t.k === 'vec' && t.el?.k === 'int' && t.el?.bits === 64 && t.el?.signed) return 'vi64';
  // P4-A1a:Vec[str](ming_vecs)/ Option[str](ming_opts) 载体映射;签名资格仍由 wasm.js 显式门控
  if (t.k === 'vec' && t.el?.k === 'str') return 'vs';
  if (t.k === 'map' && t.kt?.k === 'str' && t.vt?.k === 'int' && t.vt?.bits === 64 && t.vt?.signed) return 'mi64';
  if (t.k === 'opt' && t.el?.k === 'int' && t.el?.bits === 64 && t.el?.signed) return 'oi64';
  if (t.k === 'opt' && t.el?.k === 'str') return 'os';
  if (t.k === 'res' && t.err?.k === 'str') {
    // v1.12(ADR-023):ok 载体穿透 Untrusted[str](运行时擦除,v0.61 先例;fs.read_file
    // 的签名即 Result[Untrusted[str],str])+ str/bool 载荷变体(ming_res 泛化载体面)
    const ok = t.ok?.k === 'untrusted' ? t.ok.el : t.ok;
    if (ok?.k === 'int' && ok.bits === 64 && ok.signed) return 'ri64';
    if (ok?.k === 'str') return 'rstr';
    if (ok?.k === 'bool') return 'rbool';
    // v1.14(ADR-025):ok 载荷 = 二元元组 (i64, str)(Untrusted 穿透)→ rhs
    // (net.http_get 的 Result[(i64, Untrusted[str]), str];通用元组表示 = 载体泛化批,
    // 三元/嵌套/含容器元组维持 null → 既有具名拒绝)
    if (ok?.k === 'tuple' && ok.ts?.length === 2) {
      const t0 = ok.ts[0];
      const t1 = ok.ts[1]?.k === 'untrusted' ? ok.ts[1].el : ok.ts[1];
      if (t0?.k === 'int' && t0.bits === 64 && t0.signed && t1?.k === 'str') return 'rhs';
    }
  }
  // v0.54/C5:Ptr[mut u8] → unsigned char*;Ptr[u8] → const unsigned char*
  if (t.k === 'ptr' && t.el?.k === 'int' && t.el.bits === 8 && t.el.signed === false) return t.mut ? 'pu8' : 'pcu8';
  // v0.61/M1(审查修复):Untrusted 运行时擦除——已解析形状(checker sig 层 mkUntrusted)按载体判定
  // (extern 返回/ffi 槽位签名/普通函数返回;载体非 str 时返回 null,沿用既有 Unsupported 拒绝)。
  if (t.k === 'untrusted') return mingTyNum(t.el);
  return null;
}

// 类型标注节点:解析器形状是 nt:'TName'(let 标注 / as 目标);签名里是已解析的 k+bits 形状。
// 返回 {k,bits,signed} | null(与 interp castValue 的 PRIM_TYPES 口径一致);str/Vec 用扩展形状
const ANNO_PRIM = {
  i8: { k: 'int', bits: 8, signed: true }, u8: { k: 'int', bits: 8, signed: false },
  i16: { k: 'int', bits: 16, signed: true }, u16: { k: 'int', bits: 16, signed: false },
  i32: { k: 'int', bits: 32, signed: true }, u32: { k: 'int', bits: 32, signed: false },
  i64: { k: 'int', bits: 64, signed: true }, u64: { k: 'int', bits: 64, signed: false },
  f64: { k: 'float', bits: 64, signed: true },
  // v1.12(ADR-023):bool 标注形状(仅为 Result[bool,str] 载体解析;独立 bool 标注
  // 仍经 annoTy → mingTyNum({k:'bool'}) = null 保持既有 "let 标注 bool" 拒绝口径;
  // checker 的类型级方法表不含 bool,bool.max_value() 静态不可达,零校准)
  bool: { k: 'bool' },
};

function annoTarget(t) {
  if (!t) return null;
  if (t.nt === 'TName') {
    const n = t.name.split('.').pop();
    // v0.61/M1(审查修复):Untrusted 是运行时擦除的载体包装——穿透到载体,检查同载体既有规则
    // (Untrusted[str] 的 let 标注/as 目标按 str 走;载体面非 str 时 annoTarget 返回 null,沿用既有拒绝)。
    if (n === 'Untrusted' && t.args?.length === 1) return annoTarget(t.args[0]);
    if (n === 'str') return { k: 'str' };
    if ((n === 'Vec') && t.args?.length === 1) {
      const el = annoTarget(t.args[0]);
      // P2-2b:局部 Vec[str] 标注进入 C 静态子集(仅 str 元素;Vec[u8]/Vec[f64]/Vec[bool] 仍 null → C1 具名拒绝)
      if (el && el.k === 'str') return { k: 'vec', el };
      if (el && el.k === 'int' && el.bits === 64 && el.signed) return { k: 'vec', el };
      return null;
    }
    if ((n === 'Map') && t.args?.length === 2) {
      const kt = annoTarget(t.args[0]);
      const vt = annoTarget(t.args[1]);
      if (kt?.k === 'str' && vt?.k === 'int' && vt.bits === 64 && vt.signed) return { k: 'map', vt };
      return null;
    }
    if ((n === 'Option') && t.args?.length === 1) {
      const el = annoTarget(t.args[0]);
      if (el && el.k === 'int' && el.bits === 64 && el.signed) return { k: 'opt', el };
      // P4-A1a:Option[str](Vec[str].get/pop 载体;局部/签名最小切片)
      if (el && el.k === 'str') return { k: 'opt', el };
      return null;
    }
    if ((n === 'Result') && t.args?.length === 2) {
      const ok = annoTarget(t.args[0]);
      const er = annoTarget(t.args[1]);
      // v1.12(ADR-023):ok 载体记入结果(i64/str/bool 三形态;Untrusted[str] ≡ str
      // 穿透既有 —— fs.read_file 返回 Result[Untrusted[str],str] 即此形态)
      if (er?.k === 'str') {
        if (ok?.k === 'int' && ok.bits === 64 && ok.signed) return { k: 'res', ok: 'i64' };
        if (ok?.k === 'str') return { k: 'res', ok: 'str' };
        if (ok?.k === 'bool') return { k: 'res', ok: 'bool' };
      }
      return null;
    }
    // v0.54/C5:Ptr[mut u8] / Ptr[u8](元素仅 u8;mut 由 TMut 包装)
    if ((n === 'Ptr') && t.args?.length === 1) {
      let arg = t.args[0];
      let mut = false;
      if (arg?.nt === 'TMut') { mut = true; arg = arg.type; }
      const el = annoTarget(arg);
      if (el?.k === 'int' && el.bits === 8 && el.signed === false) return { k: 'ptr', mut };
      return null;
    }
    return ANNO_PRIM[n] ?? null;
  }
  if (t.k === 'int' || t.k === 'float') return { k: t.k, bits: t.bits, signed: !!t.signed };
  if (t.k === 'str') return { k: 'str' };
  if (t.k === 'vec') return { k: 'vec', el: t.el };
  if (t.k === 'ptr') return { k: 'ptr', mut: !!t.mut }; // v0.54/C5
  return null;
}

// 标注 → 载体类型(let 标注用)
function annoTy(t) {
  const a = annoTarget(t);
  if (!a) return null;
  if (a.k === 'str') return 'str';
  if (a.k === 'vec') return a.el?.k === 'str' ? 'vs' : 'vi64';
  if (a.k === 'map') return 'mi64';
  if (a.k === 'opt') return a.el?.k === 'str' ? 'os' : 'oi64';
  if (a.k === 'res') return 'r' + (a.ok ?? 'i64'); // v1.12:ok 载体入 id(ri64/rstr/rbool)
  if (a.k === 'ptr') return a.mut ? 'pu8' : 'pcu8'; // v0.54/C5
  return mingTyNum(a);
}

// ---------- 发射器 ----------

class CEmit {
  constructor(check, compiled, opts = {}) {
    this.check = check;
    this.compiled = compiled;
    this.opts = opts; // v0.54/C5:unsafe = C 专用资格扩展(由 ming cc 路径传入)
    this.modulesByFile = new Map(check.modules.map(m => [m.file, m]));
    this.usedConsts = new Map(); // const 名 → 'i64'|'u64'|'f64'|'str'(发射期收集,顶部统一定义)
    this.strLits = new Map();    // str 字面量 → 全局数组名
    this.usesMemAlloc = false;   // v0.54/C5:仅在使用 std.mem.alloc 时发射 malloc 失败助手
    // v1.12(ADR-023):fs 面按需发射旗标——非 fs 程序 C 产物逐字节不变(golden 零校准锚)
    this.usesFs = false;      // 任一 fs 内建调用(五内建)已发射
    this.usesFsRead = false;  // read_file 已发射(其 C 实现用 ming_res_s 签名,与 resS 运行时同锁)
    // v1.13(ADR-024):载体批按需发射旗标(usesFsRead 先例)——非载体批 fs 程序产物逐字节不变
    this.usesFsBytesR = false; // read_bytes/read_bytes_range 已发射(ming_fs_read_bytes(+_range)/ming_res_v 运行时同锁)
    this.usesFsBytesW = false; // write_bytes/append_bytes 已发射(ming_fs_write_bytes/append_bytes)
    this.usesFsDir = false;    // list_dir 已发射(ming_fs_list_dir/ming_vecs/ming_res_vs 运行时同锁)
    this.usesVecStr = false;   // P2-2b:Vec[str] 本地构造/push/join 已发射(ming_vecs typedef + vecsRuntime + vecStrOpsRuntime 同锁;与 fs.list_dir 独立按需)
    this.usesVecStrSet = false; // P4-A1a:Vec[str] 下标赋值已发射(ming_vecs_set 写 flavor M4003)
    this.usesOptStr = false;   // P4-A1a:Option[str] 载体(ming_opts typedef/助手 + Vec[str].get_opt/pop)按需发射
    this.usesStrConv = false;  // P2-2b:值位 str(x) 标量转字符串已发射(ming_str_from_i64/u64/f64/bool 运行时同锁)
    this.usesStrSplit = false; // P4-A1b:str.split(非空字面量分隔符)→ ming_str_split 运行时同锁
    this.usesStrChars = false; // P4-A1b:str.chars → ming_str_chars_vec 运行时同锁
    this.usesParseI64 = false; // P4-A1b:str.parse_i64 → ming_str_parse_i64 运行时同锁
    this.usesFsMut = false;    // make_dir/remove_*/copy_file/rename 已发射(mkdir_p/rm_rf + 六 ming_fs_*)
    this.usesResS = false;    // rstr 载体(Result[str,*])已出现(ming_res_s 运行时按需)
    this.usesResBU = false;   // rbool unwrap_err 已出现(专用助手,M4006 Ok 载荷按 bool 口径;审查 B1)
    // v1.14(ADR-025):net 面按需发射旗标(batch 4/5 先例)——非 net 程序 C 产物逐字节不变
    this.usesNet = false;     // net.http_get 已发射(ming_net_get/ming_hs/ming_res_hs 运行时同锁)
    this.netAuthTables = new Map(); // net 授权 {hosts, schemes|null} → {idx}(仅参数化集;联合定键同集共享)
    this.fsAuthTables = new Map(); // 授权模式集 key('\u0000' join) → {idx, pats}(仅实际发射了检查的函数)
    this.tmpSeq = 0;
  }

  newTmp(ctx, ty, init) {
    const name = `__t${++this.tmpSeq}`;
    ctx.line(init !== undefined ? `${CTYPE[ty]} ${name} = ${init};` : `${CTYPE[ty]} ${name};`);
    return name;
  }

  // v1.2.2(#90,plan §5.1):实参求值序。C 标准不规定函数实参求值顺序——本机 gcc x86-64
  // 实测右→左,两个实参都 panic 时 cc 的首条 panic 行与 tree/VM(源码序左→右)相反
  // (退出码同为 101,违反 AGENTS §9 "panic 逐字对齐"口径)。修法 = 每个实参先按源码顺序
  // 物化为临时(类型取发射点既有 ty,不猜类型),调用文本只引用临时:物化是独立语句,
  // 语句间的先后由 C 块序确定 → 求值序跨编译器稳定。
  // 单实参调用同样走此路径(机制统一;无顺序歧义时仅多一条声明,语义不变)。
  emitArgTmp(arg, ty, ctx) {
    return this.newTmp(ctx, ty, this.emitExpr(arg, ty, ctx));
  }

  // 名字解析(按调用方所在模块,与 wasm resolveMingFn 同源)
  resolveEntry(callerCtx, name) {
    const mod = this.modulesByFile.get(callerCtx.modFile) ?? this.check.entry;
    return mod?.items.get(name) ?? null;
  }

  resolveConst(callerCtx, name) {
    const entry = this.resolveEntry(callerCtx, name);
    if (!entry || entry.kind !== 'const') return null;
    const val = this.compiled.constEntryVals?.get(entry);
    if (!val) return null;
    if (val.t === 'int') return { ty: 'i64', v: val.v };
    if (val.t === 'float') return { ty: 'f64', v: val.v };
    if (val.t === 'str') return { ty: 'str', v: val.v };
    return null;
  }

  // ---- 类型推断(镜像 wasm inferNumType 的数值面)----
  inferTy(e, ctx) {
    switch (e.nt) {
      case 'IntLit':
        if (e.bits !== 64) return null;
        if (e.suffix === 'u64') return 'u64';
        return e.signed ? 'i64' : 'u64';
      case 'FloatLit': return e.bits === 64 ? 'f64' : null;
      case 'BoolLit': return 'bool';
      case 'StrLit': return 'str';
      case 'VecLit': {
        if (e.elems.length === 0) return null; // 空 Vec 需标注
        let ok = true;
        for (const el of e.elems) { if (this.inferTy(el, ctx) !== 'i64') { ok = false; break; } }
        if (ok) return 'vi64';
        // P2-2b:全 str 元素的非空字面量 → vs(Vec[str]);混合/其他仍 null(不放宽)
        let okS = true;
        for (const el of e.elems) { if (this.inferTy(el, ctx) !== 'str') { okS = false; break; } }
        return okS ? 'vs' : null;
      }
      case 'Ident': {
        if (e.name === 'None') return 'oi64';
        const local = ctx.typeOf(e.name);
        if (local) return local;
        const c = this.resolveConst(ctx, e.name);
        if (c) { this.usedConsts.set(e.name, c.ty); return c.ty; }
        return null;
      }
      case 'Unary': return e.op === '-' ? this.inferTy(e.expr, ctx) : null;
      case 'Binary': {
        if (e.op === '+' && this.inferTy(e.l, ctx) === 'str') return 'str';
        if (['==', '!=', '<', '<=', '>', '>=', '&&', '||'].includes(e.op)) return 'bool';
        return this.inferTy(e.l, ctx);
      }
      case 'Call': {
        // v1.12(ADR-023):fs 内建返回载体推断(五内建;未知 fs 内建 → null,let 推导
        // 失败路径在 emitStmt 具名兜底)。
        // v1.14(ADR-025):net.http_get → rhs(其余 net 内建 → null,let 兜底具名)。
        const fsFn = this.fsNameOf(e.callee, ctx);
        if (fsFn && fsFn.mod === 'fs') return FS_SIGS[fsFn.name]?.ret ?? null;
        if (fsFn && fsFn.mod === 'net') return NET_SIGS[fsFn.name]?.ret ?? null;
        const mn = this.mathNameOf(e.callee, ctx);
        if (mn) return 'f64';
        // v0.54/C5:std.mem.alloc → Ptr[mut u8];free → unit(值位置无类型)
        const memFn = this.memNameOf(e.callee, ctx);
        if (memFn === 'alloc') return 'pu8';
        if (memFn === 'free') return null;
        // P2-2b:值位内建 str(x) → str(i64/u64/f64/bool/str;其他类型仍 null → 具名拒绝)
        if (e.callee.nt === 'Ident' && e.callee.name === 'str' && e.args?.length === 1 && !this.resolveEntry(ctx, 'str')) {
          const at = this.inferTy(e.args[0], ctx);
          return (at === 'i64' || at === 'u64' || at === 'f64' || at === 'bool' || at === 'str') ? 'str' : null;
        }
        if (e.callee.nt === 'Field') {
          // 方法调用类型推断(C2 方法面;base 可为任意 str/Vec[i64] 表达式)
          const m = e.callee.name;
          let bt = null;
          if (e.callee.base.nt === 'Ident' && ctx.nameOf(e.callee.base.name)) bt = ctx.typeOf(e.callee.base.name);
          else bt = this.inferTy(e.callee.base, ctx);
          // v0.54/C5:Ptr 方法(load → i64 载体(值语义 u8 提升);offset 保持 mut 性)
          if (bt === 'pu8' || bt === 'pcu8') {
            if (m === 'load') return 'i64';
            if (m === 'is_null') return 'bool';
            if (m === 'offset') return bt;
            return null; // store → unit
          }
          if (bt === 'str') {
            if (m === 'char_len' || m === 'byte_len') return 'i64';
            if (m === 'contains' || m === 'is_empty' || m === 'starts_with' || m === 'ends_with') return 'bool';
            if (['replace', 'pad_left', 'pad_right', 'slice_chars', 'trim', 'trim_start', 'trim_end', 'to_upper', 'to_lower'].includes(m)) return 'str';
            if (m === 'chars' || m === 'split') return 'vs'; // P4-A1b
            if (m === 'parse_i64') return 'ri64'; // P4-A1b
            if (m === 'parse_f64') return 'rf64'; // P4-A1b:具名 C1 拒绝占位
            return null;
          }
          if (bt === 'rf64') {
            // P4-A1b:Result[f64,str] 未实现(仅用于 parse_f64 具名拒绝前的类型推断)
            if (m === 'is_ok' || m === 'is_err') return 'bool';
            if (m === 'unwrap' || m === 'unwrap_or') return 'f64';
            if (m === 'unwrap_err') return 'str';
            return null;
          }
          if (bt === 'vi64') {
            if (m === 'len') return 'i64';
            if (m === 'contains') return 'bool';
            if (m === 'pop' || m === 'get') return 'oi64';
            return null;
          }
          // v1.13(ADR-024):载体批消费面推断。vu8 = Vec[u8](ming_vec 复用;污源
          // Untrusted[Vec[u8]] 擦除载体——checker 侧方法面 = UNTRUSTED_METHODS.vec
          // len/is_empty/get,元素读 i64 拓宽 = 载体 i64 同口径);vs = Vec[str]
          // (ming_vecs;MVP 只读 len/is_empty/下标读,get 的 Option[str] 载荷 C 面无载体);
          // rvec/rvecs = Result 的 Vec 载体变体(unwrap → vu8/vs)。
          if (bt === 'vu8') {
            if (m === 'len') return 'i64';
            if (m === 'is_empty') return 'bool';
            if (m === 'get') return 'oi64';
            return null;
          }
          if (bt === 'vs') {
            if (m === 'len') return 'i64';
            if (m === 'is_empty') return 'bool';
            if (m === 'join') return 'str'; // P2-2b:Vec[str].join → str(let 推导必需)
            if (m === 'get' || m === 'pop') return 'os'; // P4-A1a:Option[str] 载体
            return null;
          }
          if (bt === 'rvec' || bt === 'rvecs') {
            if (m === 'is_ok' || m === 'is_err') return 'bool';
            if (m === 'unwrap') return bt === 'rvec' ? 'vu8' : 'vs';
            if (m === 'unwrap_err') return 'str';
            return null;
          }
          if (bt === 'mi64') {
            if (m === 'len') return 'i64';
            if (m === 'is_empty' || m === 'has') return 'bool';
            if (m === 'get') return 'oi64';
            if (m === 'set' || m === 'delete' || m === 'clear') return null;
            return null;
          }
          if (bt === 'oi64') {
            if (m === 'is_some' || m === 'is_none') return 'bool';
            if (m === 'unwrap' || m === 'unwrap_or') return 'i64';
            return null;
          }
          if (bt === 'os') {
            // P4-A1a:Option[str] 最小切片(由 Vec[str].get/pop 产生)
            if (m === 'is_some' || m === 'is_none') return 'bool';
            if (m === 'unwrap' || m === 'unwrap_or') return 'str';
            return null;
          }
          if (bt === 'ri64') {
            if (m === 'is_ok' || m === 'is_err') return 'bool';
            if (m === 'unwrap' || m === 'unwrap_or') return 'i64';
            if (m === 'unwrap_err') return 'str';
            return null;
          }
          // v1.12(ADR-023):Result[str,*]/Result[bool,*] 方法面(unwrap 载荷按 ok 载体)
          if (bt === 'rstr' || bt === 'rbool') {
            if (m === 'is_ok' || m === 'is_err') return 'bool';
            if (m === 'unwrap' || m === 'unwrap_or') return bt === 'rstr' ? 'str' : 'bool';
            if (m === 'unwrap_err') return 'str';
            return null;
          }
          // v1.14(ADR-025):Result[(i64, Untrusted[str]),*](rhs)方法面——unwrap 载荷
          // = hs 元组载体;unwrap_err → str(Err 载荷)
          if (bt === 'rhs') {
            if (m === 'is_ok' || m === 'is_err') return 'bool';
            if (m === 'unwrap') return 'hs';
            if (m === 'unwrap_err') return 'str';
            return null;
          }
          if (e.callee.base.nt === 'Ident') {
            const t = ANNO_PRIM[e.callee.base.name];
            if (t && (m === 'max_value' || m === 'min_value')) return t.signed ? 'i64' : 'u64';
            if (e.callee.base.name === 'f64' && ['infinity', 'neg_infinity', 'nan'].includes(m)) return 'f64';
          }
          return null;
        }
        if (e.callee.nt !== 'Ident') return null;
        // 裸枚举构造器:Option[i64] 的 Some/None 与 Result[i64,str] 的 Ok/Err(C3/C3.5)
        if (e.callee.name === 'Some' && e.args?.length === 1) {
          const at = this.inferTy(e.args[0], ctx);
          if (at === 'i64') return 'oi64';
          if (at === 'str') return 'os'; // P4-A1a:Option[str]
        }
        if (e.callee.name === 'None' && (!e.args || e.args.length === 0)) return 'oi64';
        if (e.callee.name === 'Ok' && e.args?.length === 1) {
          // v1.12(ADR-023):Ok 载荷按实参推断(i64→ri64 / str→rstr / bool→rbool;
          // 其余 null 保持既有推导失败路径)
          const at = this.inferTy(e.args[0], ctx);
          if (at === 'i64') return 'ri64';
          if (at === 'str') return 'rstr';
          if (at === 'bool') return 'rbool';
        }
        if (e.callee.name === 'Err' && e.args?.length === 1 && this.inferTy(e.args[0], ctx) === 'str') return 'ri64';
        const entry = this.resolveEntry(ctx, e.callee.name);
        if (entry?.kind !== 'fn') return null;
        return mingTyNum(entry.sig?.ret);
      }
      case 'MapLit': {
        // Map[str, i64](C3)
        for (const en of e.entries) {
          if (this.inferTy(en.k, ctx) !== 'str' || this.inferTy(en.v, ctx) !== 'i64') return null;
        }
        return 'mi64';
      }
      case 'Match': {
        // 推导取第一个臂的值型(检查器已保证各臂同型)
        const a0 = e.arms?.[0]?.expr;
        if (!a0) return null;
        if (a0.nt === 'BlockExpr') return a0.block?.tail ? this.inferTy(a0.block.tail, ctx) : null;
        return this.inferTy(a0, ctx);
      }
      case 'Index': {
        // 下标读:Vec[i64]/Map[str,i64]/Vec[u8](擦除载体)→ i64;Vec[str] → str
        if (e.base.nt === 'Ident') {
          const bt = ctx.typeOf(e.base.name);
          if (bt === 'vi64' || bt === 'mi64' || bt === 'vu8') return 'i64';
          if (bt === 'vs') return 'str';
        }
        return null;
      }
      case 'As': {
        const t = annoTarget(e.type);
        if (!t) return null;
        if (t.k === 'float') return t.bits === 64 ? 'f64' : null;
        // 64 位 → 本类型;<64 位 → 位型载体(无符号窄型零扩展入 u64,有符号入 i64)
        return t.signed ? 'i64' : 'u64';
      }
      case 'If': {
        if (!e.els) return null;
        const t = e.then?.tail ? this.inferTy(e.then.tail, ctx) : null;
        return t ?? this.inferTy(e.els, ctx);
      }
      default: return null;
    }
  }

  mathNameOf(callee, ctx) {
    if (callee.nt !== 'Field') return null;
    if (callee.base.nt === 'Ident' && callee.base.name === 'math' && !ctx.scopeHas('math')) return callee.name;
    if (callee.base.nt === 'Field' && callee.base.base.nt === 'Ident' && callee.base.base.name === 'std'
      && callee.base.name === 'math' && !ctx.scopeHas('std')) return callee.name;
    return null;
  }

  // v0.54/C5:std.mem.alloc/free(std.mem.* 或 use std.mem [as 别名] 后的绑定.*;局部同名遮蔽时不识别)
  memNameOf(callee, ctx) {
    if (callee.nt !== 'Field') return null;
    if (callee.base.nt === 'Ident' && !ctx.scopeHas(callee.base.name)) {
      const imp = this.modulesByFile.get(ctx.modFile)?.imports?.get(callee.base.name);
      if (imp?.std === 'mem') return callee.name;
    }
    if (callee.base.nt === 'Field' && callee.base.base.nt === 'Ident' && callee.base.base.name === 'std'
      && callee.base.name === 'mem' && !ctx.scopeHas('std')) return callee.name;
    return null;
  }

  // b22(batch 2 之二):fs 模块调用识别(std.fs.* 全限定 / use std.fs [as 别名] 后的
  // 绑定.*;局部同名遮蔽时不识别——与 memNameOf 同构)。返回 {mod, name} 或 null。
  // v1.12(ADR-023):本识别面从"fail-closed 具名拒绝门"转为**真实 fs 发射的入口**——
  // 五内建(fs.mod)经 emitFsCall 真实发射(ming_fs_* 运行时 + 逐函数授权表 +
  // ming_fs_authorize 前置 M3054 强制);未知 fs 内建在 emitFsCall 具名拒绝(登记批)。
  // 此前 fs 调用经"类型级 fs.*"/"调用目标 Field"意外拒绝(fail-closed 成立但具名失准),
  // b22 门把拒绝原因显式化——该插入点即本批的替换位置。
  // v1.11(ADR-022 batch 3):识别面扩展覆盖 net/proc(同样 C1 面无发射、无运行时
  // 授权表可执行面,拒绝原因显式化;模块别名遮蔽语义与 fs 同口径)。
  fsNameOf(callee, ctx) {
    if (callee.nt !== 'Field') return null;
    if (callee.base.nt === 'Ident' && !ctx.scopeHas(callee.base.name)) {
      const imp = this.modulesByFile.get(ctx.modFile)?.imports?.get(callee.base.name);
      if (imp?.std === 'fs' || imp?.std === 'net' || imp?.std === 'proc') return { mod: imp.std, name: callee.name };
    }
    if (callee.base.nt === 'Field' && callee.base.base.nt === 'Ident' && callee.base.base.name === 'std'
      && (callee.base.name === 'fs' || callee.base.name === 'net' || callee.base.name === 'proc') && !ctx.scopeHas('std')) {
      return { mod: callee.base.name, name: callee.name };
    }
    return null;
  }

  // ---- 表达式:返回 C 表达式文本;含检查的子式先把语句写进 ctx(三地址化)----
  emitExpr(e, ty, ctx) {
    switch (e.nt) {
      case 'IntLit': {
        if (ty !== 'i64' && ty !== 'u64') throw new Unsupported('int 字面量位置');
        if (e.bits !== 64) throw new Unsupported('非 64 位字面量');
        if (ty === 'u64' && e.v < 0n) throw new Unsupported('u64 负字面量');
        // v0.59 P1 审查 MINOR 6 回归修复(与 wasm 同口径):字面量超出位宽时
        // C 的十进制常量会隐式转 unsigned 再折返(9223372036854775808LL 实际是
        // LLONG_MIN),取负后语义与 tree/VM 不符。2^63 用于 -i64.min 特判;
        // 其余越界形态显式拒绝(C1 不支持,不再静默错值)。
        if (ty === 'i64') {
          if (e.v === 9223372036854775808n) return '(-9223372036854775807LL - 1LL)';
          if (e.v < -9223372036854775808n || e.v > 9223372036854775807n) throw new Unsupported('i64 字面量越界');
          return `${e.v}LL`;
        }
        if (e.v > 18446744073709551615n) throw new Unsupported('u64 字面量越界');
        return `${e.v}ULL`;
      }
      case 'FloatLit': {
        if (ty !== 'f64') throw new Unsupported('float 字面量位置');
        // 17 位有效数字在正确舍入的 strtod 下位级往返
        return e.v.toExponential(16);
      }
      case 'BoolLit': {
        if (ty !== 'bool') throw new Unsupported('bool 字面量位置');
        return e.v ? '1' : '0';
      }
      case 'StrLit': {
        if (ty !== 'str') throw new Unsupported('str 字面量位置');
        if (!(e.parts.length === 1 && 'lit' in e.parts[0])) throw new Unsupported('字符串插值(C3)');
        const name = this.strLitName(e.parts[0].lit);
        const n = Buffer.byteLength(e.parts[0].lit, 'utf8');
        return `ming_str_lit(${name}, ${n})`;
      }
      case 'VecLit': {
        // v1.13(ADR-024):ty 'vu8' = Vec[u8] 字面量(ming_vec 共享路径自然容纳——元素
        // 同为 long long 承载;仅放行 64 位字面量元素,u8 后缀字面量(bits 8)维持既有
        // '非 64 位字面量' 具名拒绝,ADR-024 §4 登记)。
        if (ty !== 'vi64' && ty !== 'vu8' && ty !== 'vs') throw new Unsupported('Vec 字面量位置');
        const n = e.elems.length;
        if (ty === 'vs') {
          // P2-2b:局部 Vec[str] 字面量(空+非空)——按源码序物化元素为 ming_str 数组后
          // 交 ming_vecs_lit 深拷贝头部数组;usesVecStr 按需置位(非 Vec[str] 程序产物逐字不变)。
          this.usesVecStr = true;
          if (n === 0) {
            const t = this.newTmp(ctx, 'vs');
            ctx.line(`${t} = ming_vecs_lit(0, 0);`);
            return t;
          }
          const an = `__a${++this.tmpSeq}`;
          ctx.line(`ming_str ${an}[${n}];`);
          for (let i = 0; i < n; i++) ctx.line(`${an}[${i}] = ${this.emitExpr(e.elems[i], 'str', ctx)};`);
          const t = this.newTmp(ctx, 'vs');
          ctx.line(`${t} = ming_vecs_lit(${an}, ${n});`);
          return t;
        }
        if (n === 0) {
          // v1.27.x(plan §31.1):期望载体为 vi64/vu8 时,空 Vec 字面量 = 零长度 ming_vec
          // (ming_vec_lit(0, 0):cap=4 的空缓冲,与非空 lit 同值语义;后续 push/copy 安全)。
          // 无标注/不可推断处仍拒绝(checker M3003 或 let 推导 null;不放宽)。
          const t = this.newTmp(ctx, ty);
          ctx.line(`${t} = ming_vec_lit(0, 0);`);
          return t;
        }
        const an = `__a${++this.tmpSeq}`;
        ctx.line(`long long ${an}[${n}];`);
        for (let i = 0; i < n; i++) ctx.line(`${an}[${i}] = ${this.emitExpr(e.elems[i], 'i64', ctx)};`);
        const t = this.newTmp(ctx, ty);
        ctx.line(`${t} = ming_vec_lit(${an}, ${n});`);
        return t;
      }
      case 'MapLit': {
        if (ty !== 'mi64') throw new Unsupported('Map 字面量位置');
        const n = e.entries.length;
        const an = `__k${++this.tmpSeq}`;
        ctx.line(`ming_kv ${an}[${n}];`);
        for (let i = 0; i < n; i++) {
          const k = this.emitExpr(e.entries[i].k, 'str', ctx);
          const kv = this.emitExpr(e.entries[i].v, 'i64', ctx);
          ctx.line(`${an}[${i}].k = ${k}.p; ${an}[${i}].kn = ${k}.n; ${an}[${i}].v = ${kv};`);
        }
        const t = this.newTmp(ctx, 'mi64');
        ctx.line(`${t} = ming_map_lit(${an}, ${n});`);
        return t;
      }
      case 'Index': {
        // 下标读:Vec[i64]/Vec[u8](OOB M4003)/ Map[str,i64](缺键 M4007)/ Vec[str](OOB M4003)
        if (e.base.nt !== 'Ident') throw new Unsupported('下标目标非局部');
        const bt = ctx.typeOf(e.base.name);
        if (bt === 'vi64' || bt === 'vu8') {
          // v1.13(ADR-024):vu8 ≡ ming_vec 复用,发射与 vi64 全同(ming_vec_get)
          if (ty !== 'i64') throw new Unsupported('下标结果位置 ' + ty);
          const base = ctx.nameOf(e.base.name);
          const idx = this.emitArgTmp(e.index, 'i64', ctx); // #90:helper 实参按源码序物化
          return `ming_vec_get(${base}, ${idx}, "${cstr(e.span?.file ?? '?')}", ${e.span?.line ?? 0}, ${e.span?.col ?? 0})`;
        }
        if (bt === 'vs') {
          // v1.13(ADR-024):Vec[str] 下标读(ming_vecs_get;越界 M4003 首行与 interp
          // Vec 下标同族逐字——读 flavor 消息带 "(用 .get(i) 返回 Option)" 后缀)
          if (ty !== 'str') throw new Unsupported('下标结果位置 ' + ty);
          const base = ctx.nameOf(e.base.name);
          const idx = this.emitArgTmp(e.index, 'i64', ctx); // #90
          return `ming_vecs_get(${base}, ${idx}, "${cstr(e.span?.file ?? '?')}", ${e.span?.line ?? 0}, ${e.span?.col ?? 0})`;
        }
        if (bt === 'mi64') {
          if (ty !== 'i64') throw new Unsupported('下标结果位置 ' + ty);
          const base = ctx.nameOf(e.base.name);
          const k = this.emitArgTmp(e.index, 'str', ctx); // #90
          return `ming_map_index(${base}, ${k}, "${cstr(e.span?.file ?? '?')}", ${e.span?.line ?? 0}, ${e.span?.col ?? 0})`;
        }
        throw new Unsupported('下标类型 ' + bt);
      }
      case 'Ident': {
        // prelude 裸变体:None(无括号形式)
        if (e.name === 'None') {
          if (ty === 'oi64') return 'ming_opt_none()';
          if (ty === 'os') { this.usesOptStr = true; return 'ming_opts_none()'; } // P4-A1a
          throw new Unsupported('None 位置 ' + ty);
        }
        const local = ctx.nameOf(e.name);
        if (local) return local;
        const c = this.resolveConst(ctx, e.name);
        if (c) {
          this.usedConsts.set(e.name, c.ty);
          return `(${CTYPE[ty]})g_${e.name}`;
        }
        throw new Unsupported('名字 ' + e.name);
      }
      case 'Unary': {
        if (e.op !== '-') throw new Unsupported('一元 ' + e.op);
        // v0.59 P1 审查 MINOR 6 回归修复:-(-9223372036854775808) 的操作数是 2^63
        // 字面量,取负恰为 i64.min;直接发 LLONG_MIN,不走 ming_neg_i64(其 MIN 守卫
        // 针对运行时值取负,会误判)。
        if (e.expr.nt === 'IntLit' && e.expr.bits === 64 && e.expr.v === 9223372036854775808n) {
          return 'LLONG_MIN';
        }
        const it = this.inferTy(e.expr, ctx);
        if (it === 'f64') return `(-(${this.emitExpr(e.expr, 'f64', ctx)}))`;
        if (it !== 'i64' && it !== 'u64') throw new Unsupported('取负类型');
        if (it === 'u64') return `(0ULL - (${this.emitExpr(e.expr, 'u64', ctx)}))`; // wasm 同语义:0-x 回绕
        const a = this.emitExpr(e.expr, 'i64', ctx);
        return `ming_neg_i64(${a}, "${cstr(e.span?.file ?? '?')}", ${e.span?.line ?? 0}, ${e.span?.col ?? 0})`;
      }
      case 'Binary': return this.emitBin(e, ty, ctx);
      case 'As': return this.emitAs(e, ty, ctx);
      case 'Call': return this.emitCallValue(e, ty, ctx);
      case 'Match': return this.emitMatch(e, ty, ctx);
      case 'If': {
        // 表达式形式(必须带 else,分支块为纯尾表达式)
        if (!e.els) throw new Unsupported('无 else 的 if 表达式');
        const t = this.newTmp(ctx, ty === 'bool' ? 'i64' : ty);
        ctx.open(`if (${this.emitCond(e.cond, ctx)}) {`);
        ctx.line(`${t} = ${this.emitValue(e.then, ty, ctx)};`);
        ctx.close('}');
        ctx.open('else {');
        ctx.line(`${t} = ${this.emitValue(e.els, ty, ctx)};`);
        ctx.close('}');
        return t;
      }
      default:
        throw new Unsupported('表达式 ' + e.nt);
    }
  }

  // match 表达式(C2:整数字面量臂 + 通配 + 可选 guard → 顺序命中链;穷尽由检查器保证)
  // v1.2.1(#85):guard 必须惰性求值——旧实现把 guard 用 C && 拼进 else-if 文本,纯表达式
  // 可借 C 短路,但 guard 内的 checked 算术/&& 物化语句在构造期被提升到链外 → 未命中臂
  // (或前序臂已命中)的 guard 也会求值(panic 分歧)。改为 done 旗标顺序块:模式测试与
  // guard 的语句都落在对应条件块内,表达式只在双重命中时求值。
  emitMatch(e, ty, ctx) {
    const st = this.inferTy(e.scrutinee, ctx);
    if (st !== 'i64' && st !== 'u64') throw new Unsupported('match 宗量 ' + st + '(C2 仅整数)');
    const svT = this.newTmp(ctx, st);
    ctx.line(`${svT} = ${this.emitExpr(e.scrutinee, st, ctx)};`);
    const t = this.newTmp(ctx, ty === 'bool' ? 'i64' : ty);
    // 臂分类(2026-11-23 审查 MAJOR-1 修复):**全部臂按源序**参与 done 链——无 guard 通配
    // 是恒真臂(test=null),同样按源序发射;旧实现把无 guard 通配特判留到最后 → 通配之后
    // 的臂抢先命中(`match 5 { _ => 1, 5 => 2 }` cc 曾输出 2,tree/VM 输出 1 首臂语义)。
    // (AST 实测:PLit 的值在 pat.val(字符串数字);通配在解析后是 PIdent 无 name)
    const arms = [];
    for (const arm of e.arms) {
      const p = arm.pat;
      const isWild = p.nt === 'PWild' || (p.nt === 'PIdent' && (p.name === undefined || p.name === '_'));
      if (isWild && !arm.guard) { arms.push({ test: null, guard: null, expr: arm.expr }); continue; }
      let test = null;
      if (!isWild) {
        if (p.nt === 'PLit' && p.lit && typeof p.lit.val !== 'object') {
          const pv = BigInt(p.lit.val) * (p.neg ? -1n : 1n);
          test = `${svT} == ${pv}${CSUF[st]}`;
        } else {
          throw new Unsupported('match 模式(C2 仅整数字面量)');
        }
      }
      arms.push({ test, guard: arm.guard, expr: arm.expr });
    }
    const done = this.newTmp(ctx, 'i64', '0');
    for (const a of arms) {
      ctx.open(`if (!${done}) {`);
      if (a.test) ctx.open(`if (${a.test}) {`);
      if (a.guard) {
        const g = this.emitCond(a.guard, ctx);
        ctx.open(`if (${g}) {`);
      }
      ctx.line(`${t} = ${this.emitValue(a.expr, ty, ctx)};`);
      ctx.line(`${done} = 1;`);
      if (a.guard) ctx.close('}');
      if (a.test) ctx.close('}');
      ctx.close('}');
    }
    ctx.open(`if (!${done}) {`);
    // 检查器保证穷尽(含无 guard 通配臂,已按源序在链内);此分支与 VM 一致(内部错误 panic)。
    ctx.line('ming_panic("内部错误:match 未命中\\n");');
    ctx.line('exit(101);');
    ctx.close('}');
    return t;
  }

  // 值位置(If 表达式的分支块:取块尾表达式)
  emitValue(x, ty, ctx) {
    if (x?.stmts) {
      if (x.stmts.length) throw new Unsupported('块含语句的 if 表达式');
      if (!x.tail) throw new Unsupported('空块值');
      return this.emitExpr(x.tail, ty, ctx);
    }
    return this.emitExpr(x, ty, ctx);
  }

  emitBin(e, ty, ctx) {
    const op = e.op;
    // 逻辑/比较作为值(C 的比较与短路天然 0/1,与 Ming bool 一致)
    if (op === '&&' || op === '||') {
      if (ty !== 'bool' && ty !== 'i64' && ty !== 'u64') throw new Unsupported('逻辑值位置');
      // v1.2.1(#85):短路 RHS 惰性——文本 && 的 C 短路不救语句提升(见 emitLogical 头注)
      const t = this.emitLogical(e, ctx);
      return ty === 'bool' ? t : `((long long)(${t}))`;
    }
    if (['==', '!=', '<', '<=', '>', '>='].includes(op)) {
      const lt = this.inferTy(e.l, ctx);
      const rt = this.inferTy(e.r, ctx);
      if (!lt || !rt || lt !== rt) throw new Unsupported('比较两侧类型');
      // v1.14 联调批(独立审查 M-1):hs/rhs 载体上的 ==/!= 曾落到裸 struct 比较(gcc 硬错 'invalid operands')——checker/tree/VM 对元组相等合法,本批载体仅经 net.http_get 产生,字段比较登记载体泛化批;具名拒绝(batch 5 vs.get 先例,未支持形态不泛型)。基于 lt(与 emitArgTmp 同源)判定。
      if ((lt === 'hs' || lt === 'rhs') && (op === '==' || op === '!=')) throw new Unsupported('元组相等/不等(C 面载体仅经 net.http_get 产生;字段比较登记载体泛化批,ADR-025)');
      // v1.27.x(审查 MINOR-5):容器载体(vi64/vu8/vs/mi64/oi64/ri64/rstr/rbool/rvec/rvecs/hs/rhs 等)
      // 无 C 值比较发射——此前落到裸 struct 比较(gcc 报 invalid operands),现具名 C1 拒绝
      // (条件位 emitCond 同门)。标量 i64/u64/f64/bool/str 与指针 Ptr 比较保持既有发射。
      if (!['i64', 'u64', 'f64', 'bool', 'str', 'pu8', 'pcu8'].includes(lt)) {
        throw new Unsupported('Vec/容器 ' + op + ' 比较(C 后端不支持 ' + lt + ' 值比较)');
      }
      let text;
      if (lt === 'str') {
        // str 比较:字节序(UTF-8 保序;与 JS 的 UTF-16 序仅在非 BMP 与 U+E000..U+FFFF 交叉处可能不同)
        // #90:helper 实参按源码序物化
        if (op === '==' || op === '!=') {
          const l = this.emitArgTmp(e.l, 'str', ctx);
          const r = this.emitArgTmp(e.r, 'str', ctx);
          text = `(ming_str_eq(${l}, ${r}))`;
        } else {
          const l = this.emitArgTmp(e.l, 'str', ctx);
          const r = this.emitArgTmp(e.r, 'str', ctx);
          text = `(ming_str_cmp(${l}, ${r}) ${op} 0)`;
        }
        if (op === '!=') text = `(!${text})`;
      } else {
        // v1.2.5(#93,plan §5.1):数值/bool 比较的两侧按源码序物化为临时——C 标准不规定
        // 同语句子表达式的求值序(本机 gcc x86-64 实测左→右,与 tree/VM 一致;跨编译器
        // 未闭合,与 #90/#92 同族 gap)。物化是独立声明语句,先后由 C 块序确定。
        // 比较本身无 panic 消息面(两侧求值各自负责);f64/bool 同门(i64/u64/f64/bool)。
        const l = this.emitArgTmp(e.l, lt, ctx);
        const r = this.emitArgTmp(e.r, rt, ctx);
        text = `(${l} ${op} ${r})`;
      }
      return ty === 'bool' ? text : `((long long)(${text}))`;
    }
    // 算术
    const lt = this.inferTy(e.l, ctx);
    if (lt === 'str') {
      if (op !== '+' || ty !== 'str') throw new Unsupported('str 运算 ' + op);
      // #90:ming_str_cat 实参按源码序物化
      const l = this.emitArgTmp(e.l, 'str', ctx);
      const r = this.emitArgTmp(e.r, 'str', ctx);
      return `ming_str_cat(${l}, ${r})`;
    }
    if (lt === 'vi64') throw new Unsupported('Vec 运算 ' + op);
    if (lt === 'f64') {
      if (ty !== 'f64') throw new Unsupported('f64 运算位置');
      if (!['+', '-', '*', '/'].includes(op)) throw new Unsupported('f64 运算 ' + op);
      // v1.2.5(#93):两侧按源码序物化(f64 IEEE 四则无 panic 消息面;本修复只定求值序,
      // 除零照旧产生 ±Inf/NaN,不涉诊断)。
      const l = this.emitArgTmp(e.l, 'f64', ctx);
      const r = this.emitArgTmp(e.r, 'f64', ctx);
      return `(${l} ${op} ${r})`;
    }
    if (lt !== 'i64' && lt !== 'u64') throw new Unsupported('运算类型 ' + lt);
    if (ty !== lt) throw new Unsupported('运算结果位置 ' + ty);
    if (op === '&' || op === '|' || op === '^') {
      // v1.2.5(#93):位运算两侧按源码序物化(i64/u64 载体;无 panic 消息面,纯定序)
      const l = this.emitArgTmp(e.l, lt, ctx);
      const r = this.emitArgTmp(e.r, lt, ctx);
      return `(${l} ${op} ${r})`;
    }
    // v1.2.4(#92,plan §5.1):checked 算术的操作数求值序/求值次数(根因表述经审查 MINOR-1 修正)。
    // `/ % << >>` 不走 __builtin_*_overflow 实参位,发射文本是「守卫语句 + 正式运算」多次
    // 引用操作数:守卫语句 `if (m1() == 0LL)` 只引用 RHS 且先于任何 LHS 引用——语句序
    // 确定地先求值 RHS(即使编译器同语句左→右也一样,这不是同语句 unspecified 序问题);
    // 两侧都 panic 时 cc 首行 = RHS,而 tree/VM(源码序左→右)= LHS,违反 AGENTS §9
    // panic 首行逐字口径;成功路径还把两侧表达式重求值(守卫 + 消息 + 正式运算,#91)。
    // 修法 = 与 v1.2.2 #90 同一哲学:按源码序把两侧物化为临时(独立声明语句,先后由 C
    // 块序确定),守卫/消息/正式运算只引用临时 → 每侧恰求值一次、跨编译器顺序稳定;
    // extern/ffi 操作数的副作用因此按源码序单次发生(此前守卫/消息位会被多次求值——
    // 该行为变化属本修复面,已入门槛断言)。消息模板打印的是值(FMT.i64/u64 = fprintf
    // 的 %lld/%llu 实参),换成临时名不改变任何消息文本(既有消息断言零校准)。
    // `+ - *` 走 __builtin_*_overflow 的实参位:C 标准未规定实参求值序(本机 gcc 实测
    // 左→右);一并物化,消除对该实现细节的依赖(#91 算术面)。
    const a = this.emitArgTmp(e.l, lt, ctx);
    const b = this.emitArgTmp(e.r, lt, ctx);
    const t = this.newTmp(ctx, lt);
    if (lt === 'u64') this.emitCheckedU(op, a, b, t, e.span, ctx);
    else this.emitCheckedS(op, a, b, t, e.span, ctx);
    return t;
  }

  // checked 运算发射。v0.81(N-65.4 架构师收口):M4002 消息四引擎统一——main 与 eligible
  // 函数同模板同逐字(tree/VM/wasm 单一事实 interp.js panicOverflow/intBinSlow);除法溢出
  // 用 tree 专属模板 `整数除法溢出:a / b`(无"超出范围"后缀,interp.js intBinSlow 除法
  // 分支口径——顺带修正 cc
  // main 的预存偏差)。v0.83(§4.13.4 P1.1):M4004(除零/取模零)同款收口——除零/取模零
  // 消息四引擎同模板(interp.js:386/392/423/429 口径),ctx.specific 门拆除(旗标废除)。
  emitCheckedS(op, a, b, dst, span, ctx) {
    const P = (msg) => this.emitPanicStmt('M4002', 'integer-overflow', msg, span, ctx);
    const PZ = (msg) => this.emitPanicStmt('M4004', 'division-by-zero', msg, span, ctx);
    const ovfMsg = { fmt: `整数${op}溢出:${FMT.i64} ${op} ${FMT.i64} 超出 i64 范围\\n`, args: `, ${a}, ${b}` };
    switch (op) {
      case '+':
        ctx.open(`if (__builtin_add_overflow(${a}, ${b}, &${dst})) {`); P(ovfMsg); ctx.close('}');
        return;
      case '-':
        ctx.open(`if (__builtin_sub_overflow(${a}, ${b}, &${dst})) {`); P(ovfMsg); ctx.close('}');
        return;
      case '*':
        ctx.open(`if (__builtin_mul_overflow(${a}, ${b}, &${dst})) {`); P(ovfMsg); ctx.close('}');
        return;
      case '/':
        ctx.open(`if (${b} == 0LL) {`);
        // v0.83(§4.13.4 P1.1):M4004 四引擎统一——除零/取模零消息 main/eligible 同模板
        // (原 ctx.specific 门拆除;与 tree/VM/wasm 逐字,interp.js:386/423 口径)
        PZ({ fmt: `整数除零:${FMT.i64} / 0\\n`, args: `, ${a}` });
        ctx.close('}');
        ctx.open(`if (${b} == -1LL && ${a} == LLONG_MIN) {`);
        // v0.81 N-65.4:除法溢出与 tree 同模板(整数除法溢出:a / b,无"超出范围"后缀)——
        // 旧实现走 ovfMsg 渲染为"整数/溢出:…超出 i64 范围",与 tree 预存分歧,此处一并修正
        P({ fmt: `整数除法溢出:${FMT.i64} / ${FMT.i64}\\n`, args: `, ${a}, ${b}` });
        ctx.close('}');
        ctx.line(`${dst} = ${a} / ${b};`);
        return;
      case '%':
        ctx.open(`if (${b} == 0LL) {`);
        // v0.83(§4.13.4 P1.1):取模零措辞修正为 tree 模板(interp.js:392/429 口径)——
        // eligible 侧原泛化输出"整数除零",连措辞都不同
        PZ({ fmt: `整数取模零:${FMT.i64} %% 0\\n`, args: `, ${a}` });
        ctx.close('}');
        // C 的 LLONG_MIN % -1 是 UB;Ming rem 语义 = 0
        ctx.open(`if (${b} == -1LL) {`);
        ctx.line(`${dst} = 0LL;`);
        ctx.close('}');
        ctx.open('else {');
        ctx.line(`${dst} = ${a} % ${b};`);
        ctx.close('}');
        return;
      case '<<': case '>>':
        ctx.open(`if (${b} < 0 || ${b} >= 64) {`);
        P({ fmt: `移位位数 ${FMT.i64} 越界(必须在 0..63)\\n`, args: `, ${b}` });
        ctx.close('}');
        if (op === '<<') {
          // v0.59 P1 审查阻塞 1:C 的 `unsigned long long << b` 丢位静默回绕
          // (3LL << 62 → LLONG_MIN),tree/VM 报 M4002。操作数先落临时量
          // (单次求值),移位后算术右移回检 (r >> b) != a → M4002。
          // 消息口径 v0.81 N-65.4:main 与 eligible 同模板,与 tree 逐字。
          const av = this.newTmp(ctx, 'i64', a);
          const bv = this.newTmp(ctx, 'i64', b);
          ctx.line(`${dst} = (long long)((unsigned long long)${av} << ${bv});`);
          ctx.open(`if ((${dst} >> ${bv}) != ${av}) {`);
          P({ fmt: `整数<<溢出:${FMT.i64} << ${FMT.i64} 超出 i64 范围\\n`, args: `, ${av}, ${bv}` });
          ctx.close('}');
          return;
        }
        ctx.line(`${dst} = ${a} >> ${b};`); // gcc/clang:有符号右移 = 算术移位
        return;
      default:
        throw new Unsupported('i64 运算 ' + op);
    }
  }

  emitCheckedU(op, a, b, dst, span, ctx) {
    const P = (msg) => this.emitPanicStmt('M4002', 'integer-overflow', msg, span, ctx);
    const PZ = (msg) => this.emitPanicStmt('M4004', 'division-by-zero', msg, span, ctx);
    // v0.81 N-65.4:M4002 四引擎统一(main/eligible 同模板;见 emitCheckedS 头注)
    const ovfMsg = { fmt: `整数${op}溢出:${FMT.u64} ${op} ${FMT.u64} 超出 i64u 范围\\n`, args: `, ${a}, ${b}` };
    switch (op) {
      case '+':
        ctx.open(`if (__builtin_add_overflow(${a}, ${b}, &${dst})) {`); P(ovfMsg); ctx.close('}');
        return;
      case '-':
        ctx.open(`if (__builtin_sub_overflow(${a}, ${b}, &${dst})) {`); P(ovfMsg); ctx.close('}');
        return;
      case '*':
        ctx.open(`if (__builtin_mul_overflow(${a}, ${b}, &${dst})) {`); P(ovfMsg); ctx.close('}');
        return;
      case '/':
        ctx.open(`if (${b} == 0ULL) {`);
        // v0.83(§4.13.4 P1.1):u64 除零同模板(main/eligible 同口径,无符号 display 与
        // tree 的 u64 display 一致)
        PZ({ fmt: `整数除零:${FMT.u64} / 0\\n`, args: `, ${a}` });
        ctx.close('}');
        ctx.line(`${dst} = ${a} / ${b};`);
        return;
      case '%':
        ctx.open(`if (${b} == 0ULL) {`);
        // v0.83(§4.13.4 P1.1):u64 取模零同模板(main/eligible 同口径)
        PZ({ fmt: `整数取模零:${FMT.u64} %% 0\\n`, args: `, ${a}` });
        ctx.close('}');
        ctx.line(`${dst} = ${a} % ${b};`);
        return;
      case '<<': case '>>':
        ctx.open(`if (${b} >= 64) {`);
        P({ fmt: `移位位数 ${FMT.u64} 越界(必须在 0..63)\\n`, args: `, ${b}` });
        ctx.close('}');
        if (op === '<<') {
          // v0.59 P1 审查阻塞 1(u64):丢位回绕静默错值;逻辑右移回检
          // (r >>u b) != a → M4002(v0.81 N-65.4:main/eligible 同模板,与 tree 逐字)。
          const av = this.newTmp(ctx, 'u64', a);
          const bv = this.newTmp(ctx, 'u64', b);
          ctx.line(`${dst} = ${av} << ${bv};`);
          ctx.open(`if ((${dst} >> ${bv}) != ${av}) {`);
          P({ fmt: `整数<<溢出:${FMT.u64} << ${FMT.u64} 超出 i64u 范围\\n`, args: `, ${av}, ${bv}` });
          ctx.close('}');
          return;
        }
        ctx.line(`${dst} = ${a} >> ${b};`);
        return;
      default:
        throw new Unsupported('u64 运算 ' + op);
    }
  }

  // panic 语句。msg:{fmt, args}(fprintf 动态值)或 null(静态文本 = wasm 层通用消息)
  emitPanicStmt(code, name, msg, span, ctx) {
    // v0.81 N-65.4:M4002 消息携带 msg 即动态发射(main/eligible 同口径);
    // v0.83 §4.13.4 P1.1:M4004 同款收口——除零/取模零全部调用点传 msg(四引擎逐字),
    // msg=null 静态路径现仅 M4002 兜底位可用(现行调用面已无 M4004 null 调用者)
    if (msg) {
      const head = `${span?.file ?? '<unknown>'}:${span?.line ?? 0}:${span?.col ?? 0}: error ${code}[${name}]: `;
      ctx.line(`fprintf(stderr, "%s${msg.fmt}", "${cstr(head)}"${msg.args});`);
    } else {
      const text = code === 'M4004' ? '整数除零' : '整数运算溢出/移位越界';
      ctx.line(`ming_panic("${cstr(diagHead(span, code, name, text))}\\n");`);
    }
    ctx.line('exit(101);');
  }

  // as:int↔int 位截断(经 64 位载体;窄型按符号选择零延/符号延载体);
  // int→f64 就近舍入;float→int(C1 不做饱和转换)→ Unsupported
  emitAs(e, ty, ctx) {
    const target = annoTarget(e.type);
    const srcTy = this.inferTy(e.expr, ctx);
    if (!srcTy) throw new Unsupported('as 源类型');
    if (target?.k === 'float') {
      if (target.bits !== 64) throw new Unsupported('as f32(C4)');
      if (ty !== 'f64') throw new Unsupported('as f64 位置');
      if (srcTy === 'f64') return this.emitExpr(e.expr, 'f64', ctx);
      if (srcTy === 'bool') throw new Unsupported('bool→f64');
      return `(double)(${this.emitExpr(e.expr, srcTy, ctx)})`;
    }
    if (target?.k !== 'int') throw new Unsupported('as 目标 ' + (target?.k ?? '?'));
    if (srcTy === 'f64') {
      // v0.41:float→int 截断 + 饱和(ming_f2i_sat/ming_f2u_sat,与 interp castValue 对齐)
      if (ty !== 'i64' && ty !== 'u64') throw new Unsupported('float→int 位置');
      const x = this.emitExpr(e.expr, 'f64', ctx);
      return ty === 'u64' ? `ming_f2u_sat(${x})` : `ming_f2i_sat(${x})`;
    }
    if (target.bits === 64) {
      if (ty !== 'i64' && ty !== 'u64') throw new Unsupported('as 位置');
      if (srcTy === 'bool') {
        const x = this.emitExpr(e.expr, 'bool', ctx);
        return ty === 'u64' ? `((unsigned long long)(${x}))` : `((long long)(${x}))`;
      }
      const x = this.emitExpr(e.expr, srcTy, ctx);
      return ty === 'u64' ? `(unsigned long long)(${x})` : `(long long)(${x})`;
    }
    // <64 位整数截断:产生 N 位位型,装进按符号选择的 64 位载体。
    // 允许出现在 i64/u64 期望位置(模糊器双重转换形态);f64 位置/后续窄型算术 → C2。
    if (ty !== 'i64' && ty !== 'u64') throw new Unsupported('窄截断位置 ' + ty);
    const x = this.emitExpr(e.expr, srcTy === 'u64' ? 'u64' : (srcTy === 'bool' ? 'bool' : 'i64'), ctx);
    const N = target.bits;
    if (target.signed) {
      if (srcTy === 'bool') return `((long long)(${x}))`;
      if (N === 64) return `(long long)(${x})`;
      return `ming_sext((unsigned long long)(${x}), ${N})`;
    }
    if (srcTy === 'bool') return `((unsigned long long)(${x}))`;
    if (N === 64) return `(unsigned long long)(${x})`;
    return `((unsigned long long)(${x}) & 0x${((1n << BigInt(N)) - 1n).toString(16)}ULL)`;
  }

  // 调用:发射参数(语句),返回 { call, retTy }('i64'|'u64'|'f64'|null=unit)。
  // v1.12:ty = 期望载体(emitExpr 的目标 ty 透传;仅 Ok/Err 构造器消费——载体由
  // 标注/上下文定向,如 let r: Result[Untrusted[str],str] = Err("x"));语句位不传。
  emitCallRef(e, ctx, ty) {
    const mn = this.mathNameOf(e.callee, ctx);    if (mn) {
      if (!MATH_SAFE.has(mn)) throw new Unsupported('std.math ' + mn + '(JS/库位级一致性未证,C2)');
      const wantArity = (mn === 'min' || mn === 'max') ? 2 : 1;
      if (e.args.length !== wantArity) throw new Unsupported('math ' + mn + ' 参数数');
      const args = e.args.map(ar => this.emitArgTmp(ar, 'f64', ctx)); // #90:按源码序物化
      return { call: `${MATH_CNAME[mn]}(${args.join(', ')})`, retTy: 'f64' };
    }
    // v0.54/C5:std.mem.alloc/free(必须在 Field 方法分支之前:std.mem 不是局部值)
    const memFn = this.memNameOf(e.callee, ctx);
    if (memFn) {
      const SPm = `"${cstr(e.span?.file ?? '?')}", ${e.span?.line ?? 0}, ${e.span?.col ?? 0}`;
      // P2-1b-3:mem 实参个数自 STD_SURFACE.c.mem 元数据(alloc/free 各 1;其余维持具名拒绝)。
      if (memFn === 'alloc' && e.args.length === STD_SURFACE.c.mem.alloc) {
        this.usesMemAlloc = true;
        const n = this.emitArgTmp(e.args[0], 'i64', ctx); // #90
        return { call: `ming_mem_alloc(${n}, ${SPm})`, retTy: 'pu8' };
      }
      if (memFn === 'free' && e.args.length === STD_SURFACE.c.mem.free) {
        const at = this.inferTy(e.args[0], ctx);
        if (at !== 'pu8' && at !== 'pcu8') throw new Unsupported('std.mem.free 参数类型 ' + at);
        const p = this.emitArgTmp(e.args[0], at, ctx); // #90
        return { call: `free(${p})`, retTy: null };
      }
      throw new Unsupported('std.mem.' + memFn + '(C5 面:alloc/free)');
    }
    // P2-2b:值位内建 str(x)(i64/u64/f64/bool/str → str)——bench 8/10 的 "k"+str(j) /
    // print(str(n)+":"+s) 需要表达式位转换;格式化与 print(str(x)) / interp displayStr 同口径。
    if (e.callee.nt === 'Ident' && e.callee.name === 'str' && !this.resolveEntry(ctx, 'str')) {
      if (e.args.length !== 1) throw new Unsupported('str 参数数');
      const at = this.inferTy(e.args[0], ctx);
      if (at === 'str') return { call: this.emitExpr(e.args[0], 'str', ctx), retTy: 'str' };
      if (at === 'i64' || at === 'u64' || at === 'f64' || at === 'bool') {
        this.usesStrConv = true;
        const x = this.emitArgTmp(e.args[0], at, ctx); // #90:按源码序物化
        return { call: `ming_str_from_${at}(${x})`, retTy: 'str' };
      }
      throw new Unsupported('str 转换参数类型 ' + (at ?? '?') + '(C 面仅 i64/u64/f64/bool/str)');
    }
    // b22(batch 2 之二):fs/net/proc 模块调用识别门。v1.12(ADR-023):fs 分支在此
    // **替换为真实发射**(原 fail-closed 具名拒绝移入 emitFsCall 的未知内建分支)——
    // 五内建 → ming_fs_* 运行时 + 授权表 + ming_fs_authorize(M3054 前置强制)。
    // v1.14(ADR-025):net.http_get 同款真实发射(emitNetCall);其余 net 内建与 proc
    // 维持 fail-closed 具名拒绝(C 面无发射)。
    const fsFn = this.fsNameOf(e.callee, ctx);
    if (fsFn) {
      // v1.12:fs 五内建真实发射(授权内/越权见 emitFsCall;语义对齐 interp fsGate
      // 同位——实参求值后、内建执行前)
      if (fsFn.mod === 'fs') return this.emitFsCall(fsFn.name, e, ctx, ty);
      // v1.14(ADR-025):net.http_get 真实发射(连接前 M3056 强制见 emitNetCall;
      // 语义对齐 interp netGate 同位)。未知 net 内建在 emitNetCall 具名拒绝。
      if (fsFn.mod === 'net') return this.emitNetCall(fsFn.name, e, ctx, ty);
      // b22/v1.11:proc 调用同门同口径——C 面无 proc 发射,fail-closed(cc
      // 产物不存在可执行 proc 的路径,授权绕过面不存在)。
      throw new Unsupported(fsFn.mod + '.' + fsFn.name + '(C 面无 proc 发射;fail-closed,ADR-022 batch 3)');
    }
    // 方法调用:str / Vec[i64] 的 C2 方法面(纯方法允许任意 base 表达式;变异方法须局部)
    if (e.callee.nt === 'Field') {
      const m = e.callee.name;
      // P4-A1b:to_upper/to_lower 仅 ASCII 字符串字面量(JS 为 Unicode 全量大小写映射;
      // C 面未内置 Unicode 表,非字面量/非 ASCII 具名 fail-closed,不静默错译)
      if ((m === 'to_upper' || m === 'to_lower') && e.args.length === 0) {
        const b = e.callee.base;
        const lit = b.nt === 'StrLit' && b.parts.length === 1 && 'lit' in b.parts[0] ? b.parts[0].lit : null;
        if (lit !== null) {
          if (/[^\x00-\x7F]/.test(lit)) {
            throw new Unsupported('str.' + m + '(C 面仅支持全 ASCII 字符串字面量接收者;Unicode 全量大小写映射未内置,登记后续批)');
          }
          const mapped = m === 'to_upper' ? lit.toUpperCase() : lit.toLowerCase();
          const name = this.strLitName(mapped);
          return { call: `ming_str_lit(${name}, ${Buffer.byteLength(mapped, 'utf8')})`, retTy: 'str' };
        }
        if (this.inferTy(b, ctx) === 'str') {
          throw new Unsupported('str.' + m + '(C 面仅支持全 ASCII 字符串字面量接收者;Unicode 全量大小写映射未内置,登记后续批)');
        }
      }
      let baseText = null;
      let bt = null;
      let baseIsIdent = false;
      if (e.callee.base.nt === 'Ident' && ctx.nameOf(e.callee.base.name)) {
        baseText = ctx.nameOf(e.callee.base.name);
        bt = ctx.typeOf(e.callee.base.name);
        baseIsIdent = true;
      } else {
        bt = this.inferTy(e.callee.base, ctx);
        if (bt === 'str' || bt === 'vi64' || bt === 'mi64' || bt === 'oi64' || bt === 'os' || bt === 'ri64' || bt === 'pu8' || bt === 'pcu8' || bt === 'rstr' || bt === 'rbool' || bt === 'vu8' || bt === 'vs' || bt === 'rvec' || bt === 'rvecs' || bt === 'hs' || bt === 'rhs' || bt === 'rf64') {
          // 非 Ident base:求值一次入临时(方法体可能引用 baseText 两次,如 unwrap_or)。
          // v1.12.0 联调批(ADR-023):补 rstr/rbool——一点式方法链 `fs.read_file(..).unwrap()`
          // 的 base 是 Call,白名单缺 Result 载体时 baseText 留 null → 发射 ming_res_s_unwrap(null,..)
          // gcc 不可编译(测试 agent RED FLAG #1,架构师修复;CTYPE 已有 rstr/rbool 条目)。
          // v1.13(ADR-024):补载体批四载体(vu8/vs/rvec/rvecs)——一点式链
          // `fs.read_bytes(..).unwrap()` / `fs.list_dir(..).unwrap()` 同款预防。
          const txt = this.emitExpr(e.callee.base, bt, ctx);
          baseText = this.newTmp(ctx, bt, txt);
        }
      }
      const SP = `"${cstr(e.span?.file ?? '?')}", ${e.span?.line ?? 0}, ${e.span?.col ?? 0}`;
      // v0.54/C5:Ptr 方法(load/store/offset/is_null);offset 保持 mut 性
      if (bt === 'pu8' || bt === 'pcu8') {
        if (m === 'load' && e.args.length === 0) return { call: `((long long)${baseText}[0])`, retTy: 'i64' };
        if (m === 'store' && e.args.length === 1) {
          if (bt === 'pcu8') throw new Unsupported('只读 Ptr 不能 store');
          const at = this.inferTy(e.args[0], ctx);
          const val = this.emitArgTmp(e.args[0], at === 'u64' ? 'u64' : 'i64', ctx); // #90
          return { call: `(${baseText}[0] = (unsigned char)(${val}))`, retTy: null };
        }
        if (m === 'offset' && e.args.length === 1) {
          const off = this.emitArgTmp(e.args[0], 'i64', ctx); // #90
          return { call: `(${baseText} + ${off})`, retTy: bt };
        }
        if (m === 'is_null' && e.args.length === 0) return { call: `(${baseText} == NULL)`, retTy: 'bool' };
        throw new Unsupported('Ptr.' + m + '(C5 面:load/store/offset/is_null)');
      }
      if (bt === 'rf64') {
        throw new Unsupported('str.parse_f64(C 面未实现;C 面 Result[f64,str] 载体与 JS Number 全语法登记后续批)');
      }
      if (bt === 'str') {
        if (m === 'char_len' && e.args.length === 0) return { call: `ming_str_chars(${baseText})`, retTy: 'i64' };
        if (m === 'byte_len' && e.args.length === 0) return { call: `(${baseText}.n)`, retTy: 'i64' };
        if (m === 'is_empty' && e.args.length === 0) return { call: `(${baseText}.n == 0)`, retTy: 'bool' };
        if (m === 'contains' && e.args.length === 1) {
          const x = this.emitArgTmp(e.args[0], 'str', ctx);
          return { call: `ming_str_contains(${baseText}, ${x})`, retTy: 'bool' };
        }
        if (m === 'replace' && e.args.length === 2) {
          const from = this.emitArgTmp(e.args[0], 'str', ctx);
          const to = this.emitArgTmp(e.args[1], 'str', ctx);
          return { call: `ming_str_replace(${baseText}, ${from}, ${to})`, retTy: 'str' };
        }
        if (m === 'pad_left' && e.args.length === 1) {
          const n = this.emitArgTmp(e.args[0], 'i64', ctx);
          return { call: `ming_str_pad_left(${baseText}, ${n})`, retTy: 'str' };
        }
        if (m === 'pad_right' && e.args.length === 1) {
          const n = this.emitArgTmp(e.args[0], 'i64', ctx);
          return { call: `ming_str_pad_right(${baseText}, ${n})`, retTy: 'str' };
        }
        if (m === 'slice_chars' && e.args.length === 2) {
          const from = this.emitArgTmp(e.args[0], 'i64', ctx);
          const to = this.emitArgTmp(e.args[1], 'i64', ctx);
          return { call: `ming_str_slice(${baseText}, ${from}, ${to}, ${SP})`, retTy: 'str' };
        }
        if ((m === 'trim' || m === 'trim_start' || m === 'trim_end') && e.args.length === 0) {
          const mode = m === 'trim' ? '1, 1' : (m === 'trim_start' ? '1, 0' : '0, 1');
          return { call: `ming_str_trim_impl(${baseText}, ${mode})`, retTy: 'str' };
        }
        if (m === 'starts_with' && e.args.length === 1) {
          const x = this.emitArgTmp(e.args[0], 'str', ctx);
          return { call: `ming_str_starts(${baseText}, ${x})`, retTy: 'bool' };
        }
        if (m === 'ends_with' && e.args.length === 1) {
          const x = this.emitArgTmp(e.args[0], 'str', ctx);
          return { call: `ming_str_ends(${baseText}, ${x})`, retTy: 'bool' };
        }
        if (m === 'chars' && e.args.length === 0) {
          // P4-A1b:UTF-8 码点切分(与 interp [...s] 对齐;返回 Vec[str])
          this.usesVecStr = true;
          this.usesStrChars = true;
          return { call: `ming_str_chars_vec(${baseText})`, retTy: 'vs' };
        }
        if (m === 'split' && e.args.length === 1) {
          // P4-A1b:仅非空字符串字面量分隔符(JS UTF-16 split 语义;空分隔符/动态分隔符 fail-closed)
          const a0 = e.args[0];
          const sepLit = a0.nt === 'StrLit' && a0.parts.length === 1 && 'lit' in a0.parts[0] ? a0.parts[0].lit : null;
          if (sepLit === null || sepLit.length === 0) {
            throw new Unsupported('str.split(C 面仅支持非空字符串字面量分隔符;空分隔符/动态分隔符登记后续批,避免 JS UTF-16/UTF-8 口径分歧)');
          }
          this.usesVecStr = true;
          this.usesStrSplit = true;
          const sp = this.emitArgTmp(e.args[0], 'str', ctx);
          return { call: `ming_str_split(${baseText}, ${sp})`, retTy: 'vs' };
        }
        if (m === 'parse_i64' && e.args.length === 0) {
          // P4-A1b:JS trim + /^[+-]?\d+$/ + BigInt i64 范围 → Result[i64,str](ri64)
          this.usesParseI64 = true;
          return { call: `ming_str_parse_i64(${baseText})`, retTy: 'ri64' };
        }
        if (m === 'parse_f64' && e.args.length === 0) {
          throw new Unsupported('str.parse_f64(C 面未实现;C 面 Result[f64,str] 载体与 JS Number 全语法登记后续批)');
        }
        throw new Unsupported('str.' + m + '(C 面未支持;chars/split(非空字面量)/parse_i64/to_upper/to_lower(ASCII 字面量)已入,bytes/get/repeat/parse_f64/is_* 等登记后续批)');
      }
      if (bt === 'vi64') {
        const gvSP = `"${cstr(e.span?.file ?? '?')}", ${e.span?.line ?? 0}, ${e.span?.col ?? 0}`;
        if (m === 'len' && e.args.length === 0) return { call: `(${baseText}.n)`, retTy: 'i64' };
        if (m === 'contains' && e.args.length === 1) {
          const x = this.emitArgTmp(e.args[0], 'i64', ctx);
          return { call: `ming_vec_contains(${baseText}, ${x})`, retTy: 'bool' };
        }
        if (m === 'pop' && e.args.length === 0) return { call: `ming_vec_pop(&${baseText})`, retTy: 'oi64' };
        if (m === 'get' && e.args.length === 1) {
          const i = this.emitArgTmp(e.args[0], 'i64', ctx);
          return { call: `ming_vec_get_opt(${baseText}, ${i})`, retTy: 'oi64' };
        }
        if (!baseIsIdent) throw new Unsupported('Vec.' + m + '(变异方法要求局部变量接收者)');
        if (m === 'push' && e.args.length === 1) {
          const x = this.emitArgTmp(e.args[0], 'i64', ctx);
          return { call: `ming_vec_push(&${baseText}, ${x})`, retTy: null };
        }
        if (m === 'reverse' && e.args.length === 0) return { call: `ming_vec_reverse(&${baseText})`, retTy: null };
        throw new Unsupported('Vec.' + m + '(C3 面:pop/get 已入)');
      }
      if (bt === 'mi64') {
        const SPm = `"${cstr(e.span?.file ?? '?')}", ${e.span?.line ?? 0}, ${e.span?.col ?? 0}`;
        if (m === 'len' && e.args.length === 0) return { call: `(${baseText}.n)`, retTy: 'i64' };
        if (m === 'is_empty' && e.args.length === 0) return { call: `(${baseText}.n == 0)`, retTy: 'bool' };
        if (m === 'has' && e.args.length === 1) {
          const k = this.emitArgTmp(e.args[0], 'str', ctx);
          return { call: `(ming_map_find(${baseText}, ${k}) >= 0)`, retTy: 'bool' };
        }
        if (m === 'get' && e.args.length === 1) {
          const k = this.emitArgTmp(e.args[0], 'str', ctx);
          return { call: `ming_map_get(${baseText}, ${k})`, retTy: 'oi64' };
        }
        if (m === 'set' && e.args.length === 2 && baseIsIdent) {
          const k = this.emitArgTmp(e.args[0], 'str', ctx);
          const v = this.emitArgTmp(e.args[1], 'i64', ctx);
          return { call: `ming_map_set(&${baseText}, ${k}, ${v})`, retTy: null };
        }
        if (m === 'delete' && e.args.length === 1 && baseIsIdent) {
          const k = this.emitArgTmp(e.args[0], 'str', ctx);
          return { call: `ming_map_delete(&${baseText}, ${k})`, retTy: 'bool' };
        }
        if (m === 'clear' && e.args.length === 0 && baseIsIdent) return { call: `(${baseText}.n = 0)`, retTy: null };
        throw new Unsupported('Map.' + m + '(keys/values/items 属 C4)');
      }
      if (bt === 'oi64') {
        if (m === 'is_some' && e.args.length === 0) return { call: `(${baseText}.some)`, retTy: 'bool' };
        if (m === 'is_none' && e.args.length === 0) return { call: `(!${baseText}.some)`, retTy: 'bool' };
        if (m === 'unwrap' && e.args.length === 0) return { call: `ming_opt_unwrap(${baseText}, "${cstr(e.span?.file ?? '?')}", ${e.span?.line ?? 0}, ${e.span?.col ?? 0})`, retTy: 'i64' };
        if (m === 'unwrap_or' && e.args.length === 1) {
          // v1.2.1(审查 MAJOR-2):回退实参物化为临时——C 三元对**无语句文本**的实参
          // (裸调用 `boom()`/取负 `-m`)惰性跳过,而 JS 急切求值(tree/VM panic,cc 曾静默出值)。
          const fe = this.emitExpr(e.args[0], 'i64', ctx);
          const ft = this.newTmp(ctx, 'i64', fe);
          return { call: `(${baseText}.some ? ${baseText}.v : ${ft})`, retTy: 'i64' };
        }
        throw new Unsupported('Option.' + m + '(C3 面:unwrap/unwrap_or/is_some/is_none)');
      }
      if (bt === 'os') {
        // P4-A1a:Option[str](Vec[str].get/pop 产生)最小消费面
        const SPo = `"${cstr(e.span?.file ?? '?')}", ${e.span?.line ?? 0}, ${e.span?.col ?? 0}`;
        this.usesOptStr = true;
        if (m === 'is_some' && e.args.length === 0) return { call: `(${baseText}.some)`, retTy: 'bool' };
        if (m === 'is_none' && e.args.length === 0) return { call: `(!${baseText}.some)`, retTy: 'bool' };
        if (m === 'unwrap' && e.args.length === 0) return { call: `ming_opts_unwrap(${baseText}, ${SPo})`, retTy: 'str' };
        if (m === 'unwrap_or' && e.args.length === 1) {
          // 同 Option/Result.unwrap_or:回退实参物化为临时,急切求值对齐 tree/VM。
          const fe = this.emitExpr(e.args[0], 'str', ctx);
          const ft = this.newTmp(ctx, 'str', fe);
          return { call: `(${baseText}.some ? ${baseText}.v : ${ft})`, retTy: 'str' };
        }
        throw new Unsupported('Option[str].' + m + '(C 面:unwrap/unwrap_or/is_some/is_none)');
      }
      if (bt === 'ri64') {
        const SPm = `"${cstr(e.span?.file ?? '?')}", ${e.span?.line ?? 0}, ${e.span?.col ?? 0}`;
        if (m === 'is_ok' && e.args.length === 0) return { call: `(${baseText}.ok)`, retTy: 'bool' };
        if (m === 'is_err' && e.args.length === 0) return { call: `(!${baseText}.ok)`, retTy: 'bool' };
        if (m === 'unwrap' && e.args.length === 0) return { call: `ming_res_unwrap(${baseText}, ${SPm})`, retTy: 'i64' };
        if (m === 'unwrap_err' && e.args.length === 0) return { call: `ming_res_unwrap_err(${baseText}, ${SPm})`, retTy: 'str' };
        if (m === 'unwrap_or' && e.args.length === 1) {
          // 同 Option.unwrap_or(审查 MAJOR-2):回退实参物化,急切求值对齐 JS。
          const fe = this.emitExpr(e.args[0], 'i64', ctx);
          const ft = this.newTmp(ctx, 'i64', fe);
          return { call: `(${baseText}.ok ? ${baseText}.v : ${ft})`, retTy: 'i64' };
        }
        throw new Unsupported('Result.' + m + '(C3.5 面:unwrap/unwrap_err/unwrap_or/is_ok/is_err)');
      }
      // v1.12(ADR-023):Result[str,*](rstr)/Result[bool,*](rbool) 方法面。
      // rbool 复用 ming_res 助手(bool 载体 = long long v 槽;unwrap 消息/退出码同族);
      // rstr 走 ming_res_s_*(ming_res_s 运行时按需发射)。
      if (bt === 'rstr' || bt === 'rbool') {
        const SPm = `"${cstr(e.span?.file ?? '?')}", ${e.span?.line ?? 0}, ${e.span?.col ?? 0}`;
        if (m === 'is_ok' && e.args.length === 0) return { call: `(${baseText}.ok)`, retTy: 'bool' };
        if (m === 'is_err' && e.args.length === 0) return { call: `(!${baseText}.ok)`, retTy: 'bool' };
        if (m === 'unwrap' && e.args.length === 0) {
          if (bt === 'rstr') {
            this.usesResS = true;
            return { call: `ming_res_s_unwrap(${baseText}, ${SPm})`, retTy: 'str' };
          }
          return { call: `ming_res_unwrap(${baseText}, ${SPm})`, retTy: 'bool' };
        }
        if (m === 'unwrap_err' && e.args.length === 0) {
          if (bt === 'rstr') {
            this.usesResS = true;
            return { call: `ming_res_s_unwrap_err(${baseText}, ${SPm})`, retTy: 'str' };
          }
          if (bt === 'rbool') {
            // v1.12.0 联调批(审查 B1):不复用 ri64 助手——其对 Ok 载荷按 %lld 打印
            // ("Ok(1)"),而 tree/VM 走 displayStr bool 口径("Ok(true)"),三引擎 M4006
            // 首行分歧(硬规则 1)。专用助手 ming_res_b_unwrap_err(true/false 字面)。
            this.usesResBU = true;
            return { call: `ming_res_b_unwrap_err(${baseText}, ${SPm})`, retTy: 'str' };
          }
          return { call: `ming_res_unwrap_err(${baseText}, ${SPm})`, retTy: 'str' };
        }
        if (m === 'unwrap_or' && e.args.length === 1) {
          // 同 Option/ri64 unwrap_or(审查 MAJOR-2):回退实参物化,急切求值对齐 JS。
          const ft = bt === 'rstr' ? 'str' : 'bool';
          const fe = this.emitExpr(e.args[0], ft, ctx);
          const fv = this.newTmp(ctx, ft, fe);
          if (bt === 'rstr') {
            this.usesResS = true;
            return { call: `(${baseText}.ok ? ${baseText}.v : ${fv})`, retTy: 'str' };
          }
          return { call: `(${baseText}.ok ? ${baseText}.v : ${fv})`, retTy: 'bool' };
        }
        throw new Unsupported('Result.' + m + '(C 面:unwrap/unwrap_err/unwrap_or/is_ok/is_err)');
      }
      // v1.13(ADR-024):Result 的 Vec 载体变体(rvec = Result[Untrusted[Vec[u8]],*] 擦除
      // ≡ Result[Vec[u8],*];rvecs = Result[Vec[Untrusted[str]],*] 擦除 ≡ Result[Vec[str],*])。
      // unwrap 走专用助手(M4006 Err 载荷消息与 ming_res_s_unwrap 同族逐字);unwrap_err 的
      // Ok 载荷 display = interp debugStr(vec) 形态("[a, b]"/'["s", ...]',逐段 fprintf 同一行)。
      if (bt === 'rvec' || bt === 'rvecs') {
        const SPm = `"${cstr(e.span?.file ?? '?')}", ${e.span?.line ?? 0}, ${e.span?.col ?? 0}`;
        if (m === 'is_ok' && e.args.length === 0) return { call: `(${baseText}.ok)`, retTy: 'bool' };
        if (m === 'is_err' && e.args.length === 0) return { call: `(!${baseText}.ok)`, retTy: 'bool' };
        if (m === 'unwrap' && e.args.length === 0) {
          if (bt === 'rvec') return { call: `ming_res_v_unwrap(${baseText}, ${SPm})`, retTy: 'vu8' };
          return { call: `ming_res_vs_unwrap(${baseText}, ${SPm})`, retTy: 'vs' };
        }
        if (m === 'unwrap_err' && e.args.length === 0) {
          if (bt === 'rvec') return { call: `ming_res_v_unwrap_err(${baseText}, ${SPm})`, retTy: 'str' };
          return { call: `ming_res_vs_unwrap_err(${baseText}, ${SPm})`, retTy: 'str' };
        }
        throw new Unsupported('Result.' + m + '(Vec 载体 C 面:unwrap/unwrap_err/is_ok/is_err;unwrap_or 登记后续批,ADR-024 §4)');
      }
      // v1.14(ADR-025):Result[(i64, Untrusted[str]),*](rhs)方法面——unwrap → hs 扁平
      // 元组载体(ming_res_hs_unwrap);unwrap_err → str(M4006 Ok 载荷 display = interp
      // debugStr(tuple) "(status, \"body\")" 形态,逐段 fprintf 同一行);is_ok/is_err 原位。
      // match-on-Result 登记载体泛化批(ADR-025 §4)。
      if (bt === 'rhs') {
        const SPm = `"${cstr(e.span?.file ?? '?')}", ${e.span?.line ?? 0}, ${e.span?.col ?? 0}`;
        if (m === 'is_ok' && e.args.length === 0) return { call: `(${baseText}.ok)`, retTy: 'bool' };
        if (m === 'is_err' && e.args.length === 0) return { call: `(!${baseText}.ok)`, retTy: 'bool' };
        if (m === 'unwrap' && e.args.length === 0) return { call: `ming_res_hs_unwrap(${baseText}, ${SPm})`, retTy: 'hs' };
        if (m === 'unwrap_err' && e.args.length === 0) return { call: `ming_res_hs_unwrap_err(${baseText}, ${SPm})`, retTy: 'str' };
        throw new Unsupported('Result.' + m + '(元组载体 C 面:unwrap/unwrap_err/is_ok/is_err;match-on-Result 登记载体泛化批,ADR-025 §4)');
      }
      // v1.13(ADR-024):Vec[u8](ming_vec 复用)消费面 = len/is_empty/get/下标读——
      // 污源 Untrusted[Vec[u8]] 的 checker 方法面(UNTRUSTED_METHODS.vec)同口径;
      // mut(push/set)具名拒绝(登记后续批)。下标读在 emitExpr Index(vu8 ≡ vi64 同发射)。
      if (bt === 'vu8') {
        if (m === 'len' && e.args.length === 0) return { call: `(${baseText}.n)`, retTy: 'i64' };
        if (m === 'is_empty' && e.args.length === 0) return { call: `(${baseText}.n == 0)`, retTy: 'bool' };
        if (m === 'get' && e.args.length === 1) {
          const i = this.emitArgTmp(e.args[0], 'i64', ctx);
          return { call: `ming_vec_get_opt(${baseText}, ${i})`, retTy: 'oi64' };
        }
        throw new Unsupported('Vec[u8].' + m + '(C 面 MVP = len/is_empty/get/下标读;mut 操作登记后续批,ADR-024 §4)');
      }
      // v1.13(ADR-024)+P2-2b:局部 Vec[str](ming_vecs)消费面 = len/is_empty/下标读/push/join
      // (越界 M4003 首行与 interp Vec 下标同族逐字);get 的 Option[str] 载荷 C 面无载体、
      // 其余 mut/for-in 具名拒绝(登记后续批,不静默)。
      if (bt === 'vs') {
        if (m === 'len' && e.args.length === 0) return { call: `(${baseText}.n)`, retTy: 'i64' };
        if (m === 'is_empty' && e.args.length === 0) return { call: `(${baseText}.n == 0)`, retTy: 'bool' };
        if (m === 'get' && e.args.length === 1) {
          // P4-A1a:Vec[str].get(i) → Option[str](越界 None,不 panic;树/VM 同口径)
          this.usesVecStr = true;
          this.usesOptStr = true;
          const i = this.emitArgTmp(e.args[0], 'i64', ctx); // #90
          return { call: `ming_vecs_get_opt(${baseText}, ${i})`, retTy: 'os' };
        }
        if (m === 'pop' && e.args.length === 0) {
          // P4-A1a:Vec[str].pop() → Option[str](空 None;与 Vec[i64].pop 同构)
          this.usesVecStr = true;
          this.usesOptStr = true;
          return { call: `ming_vecs_pop(&${baseText})`, retTy: 'os' };
        }
        if (m === 'push' && e.args.length === 1) {
          if (!baseIsIdent) throw new Unsupported('Vec[str].push(变异方法要求局部变量接收者)');
          this.usesVecStr = true;
          const x = this.emitArgTmp(e.args[0], 'str', ctx); // #90:实参按源码序物化
          return { call: `ming_vecs_push(&${baseText}, ${x})`, retTy: null };
        }
        if (m === 'join' && e.args.length === 1) {
          this.usesVecStr = true;
          const sep = this.emitArgTmp(e.args[0], 'str', ctx); // #90
          return { call: `ming_vecs_join(${baseText}, ${sep})`, retTy: 'str' };
        }
        throw new Unsupported('Vec[str].' + m + '(C 面 = len/is_empty/下标读/push/join/get/pop;其余 mut 操作登记后续批,ADR-024 §4)');
      }
    }
    // 类型级数值函数:i64.max_value() / u64.min_value() / f64.infinity() 等
    if (e.callee.nt === 'Field' && e.callee.base.nt === 'Ident') {
      const prim = e.callee.base.name;
      const tlf = e.callee.name;
      const t = ANNO_PRIM[prim];
      if (t) {
        if (tlf === 'max_value') {
          const v = t.signed ? (1n << BigInt(t.bits - 1)) - 1n : (1n << BigInt(t.bits)) - 1n;
          return { call: `${v}${t.signed ? 'LL' : 'ULL'}`, retTy: t.signed ? 'i64' : 'u64' };
        }
        if (tlf === 'min_value') {
          if (t.signed && t.bits === 64) return { call: '(-9223372036854775807LL - 1LL)', retTy: 'i64' };
          return { call: `${t.signed ? -(1n << BigInt(t.bits - 1)) : 0n}LL`, retTy: 'i64' };
        }
      }
      if (prim === 'f64') {
        if (tlf === 'infinity') return { call: 'INFINITY', retTy: 'f64' };
        if (tlf === 'neg_infinity') return { call: '(-INFINITY)', retTy: 'f64' };
        if (tlf === 'nan') return { call: '(0.0 / 0.0)', retTy: 'f64' };
      }
      throw new Unsupported('类型级 ' + prim + '.' + tlf);
    }
    // 裸枚举构造器:Option[i64] 的 Some/None 与 Result[i64,str] 的 Ok/Err(C3/C3.5)
    if (e.callee.nt === 'Ident' && ['Some', 'None', 'Ok', 'Err'].includes(e.callee.name)) {
      if (e.callee.name === 'None') {
        if (e.args?.length) throw new Unsupported('None 带参数');
        if (ty === 'os') { this.usesOptStr = true; return { call: 'ming_opts_none()', retTy: 'os' }; }
        return { call: 'ming_opt_none()', retTy: 'oi64' };
      }
      if (e.callee.name === 'Some') {
        if (e.args?.length !== 1) throw new Unsupported('Some 参数数');
        // P4-A1a:Option[str] 构造(目标载体 os 或实参推断 str)
        if (ty === 'os' || this.inferTy(e.args[0], ctx) === 'str') {
          this.usesOptStr = true;
          return { call: `ming_opts_some(${this.emitArgTmp(e.args[0], 'str', ctx)})`, retTy: 'os' };
        }
        return { call: `ming_opt_some(${this.emitArgTmp(e.args[0], 'i64', ctx)})`, retTy: 'oi64' };
      }
      if (e.callee.name === 'Ok') {
        if (e.args?.length !== 1) throw new Unsupported('Ok 参数数');
        // v1.14(ADR-025):rhs 载荷 = 元组字面量(容器/元组字面量构造不在 C MVP 消费面;
        // rhs 值只经 net.http_get 运行时产生)——具名拒绝不落泛型
        if (ty === 'rhs') throw new Unsupported('Ok(元组载荷)(C 面元组载体值仅经 net.http_get 运行时产生;字面量构造登记载体泛化批,ADR-025 §4)');
        // v1.12(ADR-023):ok 载荷按目标 ty(rstr/rbool;缺省 = 既有 ri64 形态零变化)
        if (ty === 'rstr') {
          this.usesResS = true;
          return { call: `ming_res_s_ok(${this.emitArgTmp(e.args[0], 'str', ctx)})`, retTy: 'rstr' };
        }
        return { call: `ming_res_ok(${this.emitArgTmp(e.args[0], ty === 'rbool' ? 'bool' : 'i64', ctx)})`, retTy: ty === 'rbool' ? 'rbool' : 'ri64' };
      }
      if (e.args?.length !== 1) throw new Unsupported('Err 参数数');
      if (ty === 'rhs') {
        // v1.14(ADR-025):Err("x") 以 rhs 为目标载体(如 mut rhs 变量重赋值 Err;
        // 注解解析面不含元组 Result → let 标注形态不可达,赋值位可达)——usesNet 同置
        // (ming_res_hs typedef/助手与 ming_net_get 同锁)
        this.usesNet = true;
        return { call: `ming_res_hs_err(${this.emitArgTmp(e.args[0], 'str', ctx)})`, retTy: 'rhs' };
      }
      if (ty === 'rstr') {
        this.usesResS = true;
        return { call: `ming_res_s_err(${this.emitArgTmp(e.args[0], 'str', ctx)})`, retTy: 'rstr' };
      }
      if (ty === 'rbool') {
        // v1.12.0 联调批(审查 M2 修复):Err 构造补 rbool 载体——CTYPE.rbool 本就是
        // ming_res(复用 long long v 槽),ming_res_err 返回该结构;缺省分支恒 ri64 曾使
        // `let r: Result[bool, str] = Err("x")` check 绿但 cc 以"返回类型不符"拒绝。
        return { call: `ming_res_err(${this.emitArgTmp(e.args[0], 'str', ctx)})`, retTy: 'rbool' };
      }
      return { call: `ming_res_err(${this.emitArgTmp(e.args[0], 'str', ctx)})`, retTy: 'ri64' };
    }
    if (e.callee.nt !== 'Ident') throw new Unsupported('调用目标 ' + e.callee.nt);
    const entry = this.resolveEntry(ctx, e.callee.name);
    if (!entry || entry.kind !== 'fn') throw new Unsupported('调用 ' + e.callee.name);
    const sig = entry.sig;
    // v0.42:extern fn(C4 FFI)—— dlsym 槽直调;仅数值签名
    if (entry.extern) {
      // v0.43:str 参数/返回进 ffi 面(ming_str ↔ NUL 结尾 C 串)
      const args = e.args.map((ar, i) => {
        const pt = mingTyNum(sig.params[i]?.type);
        if (!pt || pt === 'vi64' || pt === 'vs' || pt === 'mi64' || pt === 'oi64' || pt === 'os' || pt === 'ri64') throw new Unsupported('extern 参数类型 ' + i + '(v1 面仅数值/str)');
        // #90:实参按源码序物化;str 载体临时为 ming_str,ming_cstr 转换留在调用文本
        // (纯分配,无用户可见求值序)
        const txt = this.emitArgTmp(ar, pt, ctx);
        return pt === 'str' ? `ming_cstr(${txt})` : txt;
      });
      const rt = sig.ret?.k === 'unit' ? null : mingTyNum(sig.ret);
      if (rt === null && sig.ret?.k !== 'unit') throw new Unsupported('extern 返回类型');
      if (rt && (rt === 'vi64' || rt === 'vs' || rt === 'mi64' || rt === 'oi64' || rt === 'os' || rt === 'ri64')) throw new Unsupported('extern 返回类型(v1 面仅数值/str)');
      const call = `ming_ffi_${e.callee.name}(${args.join(', ')})`;
      return { call: rt === 'str' ? `ming_str_from_c(${call})` : call, retTy: rt };
    }
    const idx = this.compiled.entryFnIdx?.get(entry);
    if (idx === undefined || !this.eligible.has(idx)) throw new Unsupported('被调方不 eligible: ' + e.callee.name);
    const args = e.args.map((ar, i) => {
      const pt = mingTyNum(sig.params[i]?.type);
      if (!pt) throw new Unsupported('参数类型 ' + i);
      // #90:按源码序物化(含 mut Vec/Map 的深拷贝——tree/VM 在实参求值处即 deepCopy,
      // 拷贝落在该实参的物化语句里与之一致;非 mut 容器不可变,浅拷不引入别名可观察面)
      let txt = this.emitExpr(ar, pt, ctx);
      // P4-A1a:Vec[str]/Option[str] 载体出现即按需发射对应运行时(防御签名在体前/体后)
      if (pt === 'vs') this.usesVecStr = true;
      if (pt === 'os') this.usesOptStr = true;
      // 值语义:mut Vec/Map 实参在调用边界深拷贝(同 wasm ming_copy_vec 边界)
      if (pt === 'vi64' && sig.params[i]?.mut) txt = `ming_vec_copy(${txt})`;
      if (pt === 'mi64' && sig.params[i]?.mut) txt = `ming_map_copy(${txt})`;
      if (pt === 'vs' && sig.params[i]?.mut) txt = `ming_vecs_copy(${txt})`; // P4-A1a
      return this.newTmp(ctx, pt, txt);
    });
    const retTy = sig.ret?.k === 'unit' ? null : mingTyNum(sig.ret);
    if (sig.ret?.k !== 'unit' && !retTy) throw new Unsupported('返回类型 ' + e.callee.name);
    return { call: `m${idx}(${args.join(', ')})`, retTy };
  }

  emitCallValue(e, ty, ctx) {
    const { call, retTy } = this.emitCallRef(e, ctx, ty);
    if (retTy === null) throw new Unsupported('unit 返回值位置');
    if (retTy !== ty) throw new Unsupported('返回类型不符');
    return call;
  }

  // v1.12(ADR-023):fs 内建真实发射。语义位 = interp fsGate 同位(实参求值后、内建
  // 执行前强制);授权 = 所在函数自身声明集(b22 spec §6 定案:C 可达形态上函数级 ≡
  // interp 帧级);裸 fs(null)/未声明(undefined)零检查零表。
  // 实参按源码序物化(#90 纪律;interp 在实参求值后才进 fsGate——write_file 的 content
  // 物化语句先于 authorize 与 emitFsCall 的调用文本,与 interp 实参求值序一致)。
  // v1.13(ADR-024):扩至载体批 11 内建——write_bytes/append_bytes 实参 1 = vu8
  // (Vec[u8] ming_vec 复用);read_bytes_range 实参 1/2 = i64(start/len);copy_file/rename
  // 双路径位前置**两次** ming_fs_authorize(args[0] 源 → args[1] 目标,源码序,#90 纪律
  // 两 authorize 间勿重排——interp FS_PATH_ARGS [0,1] 同序)。已知边界(如实登记):
  // interp fsGate 对双路径位**收集全部 denied 后单次抛出**(两路径都越权 → 请求 "a", "b"
  // 一条消息),C 侧两次独立 authorize 首条即 panic(两路径都越权 → 请求 "a")——首行
  // 仅在恰一路径越权时逐字(测试覆盖源/目标各一);双越权形态登记差异。
  emitFsCall(name, e, ctx, ty) {
    const sig = FS_SIGS[name];
    if (!sig) throw new Unsupported('fs.' + name + '(C 面 fs 发射 = ADR-023 §2 五内建 + ADR-024 §1 十一内建;metadata 登记载体泛化批,ADR-024 §4)');
    if ((e.args?.length ?? 0) !== sig.arity) throw new Unsupported('fs.' + name + ' 参数数');
    this.usesFs = true;
    if (name === 'read_file') this.usesFsRead = true;
    if (name === 'read_bytes' || name === 'read_bytes_range') this.usesFsBytesR = true;
    if (name === 'write_bytes' || name === 'append_bytes') this.usesFsBytesW = true;
    if (name === 'list_dir') this.usesFsDir = true;
    if (name === 'make_dir' || name === 'remove_file' || name === 'remove_dir' || name === 'remove_dir_recursive' || name === 'copy_file' || name === 'rename') this.usesFsMut = true;
    if (sig.ret === 'rstr') this.usesResS = true;
    // 实参载体位:write_bytes/append_bytes 第 1 参 = vu8(Vec[u8]);read_bytes_range
    // 第 1/2 参 = i64(start/len);其余全 str(路径/内容)。按源码序物化(#90)。
    const argTy = (i) => {
      if ((name === 'write_bytes' || name === 'append_bytes') && i === 1) return 'vu8';
      if (name === 'read_bytes_range' && i >= 1) return 'i64';
      return 'str';
    };
    const args = [];
    for (let i = 0; i < sig.arity; i++) args.push(this.emitArgTmp(e.args[i], argTy(i), ctx));
    // 授权检查(仅参数化集函数;interp fsGate 同位——实参求值后、内建执行前)。
    // 表 + 计数变量 = ADR-023 §2.3 形态(同集共享一表;调用点引用计数变量,零重复字面量)。
    // 路径位 = interp FS_PATH_ARGS 同值:单路径内建恒第 0 参;copy_file/rename = [0, 1]
    // 源码序两次前置(源、目标;越权首行与 interp 逐字——恰一路径越权时)。
    if (ctx.fsAuth !== null && ctx.fsAuth !== undefined) {
      const idx = this.fsAuthIndexOf(ctx.fsAuth);
      const SP = `"${cstr(e.span?.file ?? '?')}", ${e.span?.line ?? 0}, ${e.span?.col ?? 0}`;
      // P2-1b-3:路径实参位自 STD_SURFACE.auth.fs.args 派生(与 interp FS_PATH_ARGS 同一对象;
      // 支持集内恒存在,回退 [0] 为防御)。
      const pathArgs = STD_SURFACE.auth.fs.args[name] ?? [0];
      for (const pi of pathArgs) {
        ctx.line(`ming_fs_authorize(fs_auth_${idx}, fs_auth_${idx}_len, fs_auth_${idx}_n, ${args[pi]}, ${SP}, "${cstr(ctx.fsFnName)}");`);
      }
    }
    const call = `ming_fs_${name}(${args.join(', ')})`;
    return { call, retTy: sig.ret };
  }

  // v1.12:授权模式集 → 静态表下标(同集共享一表;发射期收集,顶层统一发射)
  fsAuthIndexOf(pats) {
    const key = pats.join('\u0000');
    let entry = this.fsAuthTables.get(key);
    if (entry === undefined) {
      entry = { idx: this.fsAuthTables.size, pats: pats.slice() };
      this.fsAuthTables.set(key, entry);
    }
    return entry.idx;
  }

  // v1.14(ADR-025):net.http_get 真实发射。语义位 = interp netGate 同位(实参求值后、
  // 连接前强制);授权 = 所在函数自身声明集(netFrameAuth;与 fs stampFsAuth 同构,b22
  // spec §6 同款"C 可达形态上函数级 ≡ interp 帧授权");裸 net(null)/未声明(undefined)
  // 零检查零表;参数化 host 集 → net_auth_<idx>[] + (声明 scheme 键时)net_scheme_<idx>[],
  // ming_net_authorize 连接前 M3056 强制(消息与 interp netGate 逐字,exit 101)。
  // 求值序(#90 纪律):url 实参物化 → authorize → ming_net_get——interp 在实参求值后才进
  // netGate,物化语句先于 authorize 与调用文本同序。
  // 【资格面(联调批已收口)】wasm.js effectOk 已消费 netEffects(联调批)——带 net
  // 效果的 helper fn 可 eligible 进入发射;wasm 路径不传旗标 → 永不 eligible 不变。
  emitNetCall(name, e, ctx, ty) {
    const sig = NET_SIGS[name];
    if (!sig) throw new Unsupported('net.' + name + '(C 面 net 发射 = ADR-025 §1 仅 http_get;http_request/http_request_opts 需 Json/Map 载体 = 载体泛化批,serve = 独立裁决,ADR-025 §4)');
    if ((e.args?.length ?? 0) !== sig.arity) throw new Unsupported('net.' + name + ' 参数数');
    this.usesNet = true;
    const url = this.emitArgTmp(e.args[0], 'str', ctx); // #90:实参先物化(interp 同序)
    // 授权检查(仅参数化集;interp netGate 同位——实参求值后、连接前)。
    // scheme 维 = host 授权数组上的非枚举 schemes 属性(netSchemesOf 同判:非空数组 =
    // 活跃;未声明 scheme 键 = 任意 scheme 放行,零破坏锚口径)。
    if (ctx.netAuth !== null && ctx.netAuth !== undefined) {
      const idx = this.netAuthIndexOf(ctx.netAuth);
      const SP = `"${cstr(e.span?.file ?? '?')}", ${e.span?.line ?? 0}, ${e.span?.col ?? 0}`;
      const sch = Array.isArray(ctx.netAuth?.schemes) && ctx.netAuth.schemes.length > 0 ? ctx.netAuth.schemes : null;
      ctx.line(`ming_net_authorize(net_auth_${idx}, net_auth_${idx}_n, ${sch ? `net_scheme_${idx}` : '0'}, ${sch ? `net_scheme_${idx}_n` : '0'}, ${url}, ${SP}, "${cstr(ctx.fsFnName)}");`);
    }
    return { call: `ming_net_get(${url})`, retTy: sig.ret };
  }

  // v1.14:net 授权集(host 集 + 可选 scheme 集)→ 静态表下标(联合定键,同集共享一表;
  // 发射期收集,顶层统一发射)
  netAuthIndexOf(auth) {
    const hosts = Array.isArray(auth) ? auth.slice() : [];
    const sch = Array.isArray(auth?.schemes) && auth.schemes.length > 0 ? auth.schemes.slice() : null;
    const key = hosts.join('\u0000') + '\u0001' + (sch ? '\u0002' + sch.join('\u0000') : '');
    let entry = this.netAuthTables.get(key);
    if (entry === undefined) {
      entry = { idx: this.netAuthTables.size, hosts, schemes: sch };
      this.netAuthTables.set(key, entry);
    }
    return entry.idx;
  }

  // v1.12:所在函数 fs 授权三值盖章(undefined=未声明 / null=裸 fs 无界 / string[]=参数化)
  // v1.14(ADR-025):net 授权三值同构盖章(netFrameAuth,undefined/null/host 集+scheme 维)
  stampFsAuth(ctx, entry, fnName) {
    ctx.fsFnName = fnName;
    ctx.fsAuth = fsFrameAuth(entry);
    ctx.netAuth = netFrameAuth(entry);
  }

  // v1.2.1(#85,plan §5.1):&&/|| 的 RHS 必须惰性求值。
  // emitCond 返回 C 表达式文本,但子表达式(checked 算术/值型 if/容器字面量等)以语句
  // 形式三地址化进 ctx——直接拼文本 "(L && R)" 时 R 的语句在构造期就被提升到当前语句位,
  // R 在 JS 会短路跳过时仍被求值(seed 39039:cc 在 JS 跳过的位置 panic M4002)。
  // 改为物化 i64 临时量 + C if/else 块:L 的语句落在当前位置(L 恒求值);R 的语句严格
  // 落在守卫块内(R 只在 JS 会求值时才求值)。返回值恒 0/1(与 bool 载体一致)。
  emitLogical(e, ctx) {
    const t = this.newTmp(ctx, 'i64');
    const L = this.emitCond(e.l, ctx);
    ctx.open(`if (${L}) {`);
    if (e.op === '&&') {
      const R = this.emitCond(e.r, ctx);
      ctx.line(`${t} = (${R}) ? 1LL : 0LL;`);
    } else {
      ctx.line(`${t} = 1LL;`);
    }
    ctx.close('}');
    ctx.open('else {');
    if (e.op === '&&') {
      ctx.line(`${t} = 0LL;`);
    } else {
      const R = this.emitCond(e.r, ctx);
      ctx.line(`${t} = (${R}) ? 1LL : 0LL;`);
    }
    ctx.close('}');
    return t;
  }

  // ---- 条件(语句位;C int 0/1)----
  emitCond(e, ctx) {
    switch (e.nt) {
      case 'BoolLit': return e.v ? '1' : '0';
      case 'Unary':
        if (e.op !== '!') throw new Unsupported('条件一元 ' + e.op);
        return `(!(${this.emitCond(e.expr, ctx)}))`;
      case 'Binary': {
        if (e.op === '&&' || e.op === '||') return this.emitLogical(e, ctx);
        if (!['==', '!=', '<', '<=', '>', '>='].includes(e.op)) throw new Unsupported('条件 ' + e.op);
        const lt = this.inferTy(e.l, ctx);
        const rt = this.inferTy(e.r, ctx);
        if (!lt || !rt || lt !== rt) throw new Unsupported('条件两侧类型');
        // v1.14 联调批(独立审查 M-1,emitCond 位):hs/rhs 载体的 ==/!= 具名拒绝(同 emitExpr 位)。
        if ((lt === 'hs' || lt === 'rhs') && (e.op === '==' || e.op === '!=')) throw new Unsupported('元组相等/不等(C 面载体仅经 net.http_get 产生;字段比较登记载体泛化批,ADR-025)');
        // v1.27.x(审查 MINOR-5):容器载体条件比较同 emitBin 具名 C1 拒绝(不再发射裸 struct 比较)。
        if (!['i64', 'u64', 'f64', 'bool', 'str', 'pu8', 'pcu8'].includes(lt)) {
          throw new Unsupported('Vec/容器 ' + e.op + ' 比较(C 后端不支持 ' + lt + ' 值比较)');
        }
        if (lt === 'bool') {
          // v1.2.5(#93):bool 比较两侧按源码序物化(与 emitBin 数值面同门)
          const l = this.emitArgTmp(e.l, 'bool', ctx);
          const r = this.emitArgTmp(e.r, 'bool', ctx);
          return `(${l} ${e.op} ${r})`;
        }
        if (lt === 'str') {
          if (e.op === '==' || e.op === '!=') {
            // #90:helper 实参按源码序物化(ming_str_eq 的 C 实参求值序 unspecified)
            const l = this.emitArgTmp(e.l, 'str', ctx);
            const r = this.emitArgTmp(e.r, 'str', ctx);
            const t2 = `ming_str_eq(${l}, ${r})`;
            return e.op === '==' ? `(${t2})` : `(!(${t2}))`;
          }
          const l = this.emitArgTmp(e.l, 'str', ctx);
          const r = this.emitArgTmp(e.r, 'str', ctx);
          return `(ming_str_cmp(${l}, ${r}) ${e.op} 0)`;
        }
        // v1.2.5(#93):i64/u64/f64 比较两侧按源码序物化(同 emitBin 数值面)
        const l = this.emitArgTmp(e.l, lt, ctx);
        const r = this.emitArgTmp(e.r, rt, ctx);
        return `(${l} ${e.op} ${r})`;
      }
      default: {
        // bool 型调用作条件(is_empty / contains 等)
        const t = this.inferTy(e, ctx);
        if (t === 'bool') return this.emitExpr(e, 'bool', ctx);
        throw new Unsupported('条件 ' + e.nt);
      }
    }
  }

  // ---- 语句 ----
  // P4-A1a:for-in Vec[str] 循环体内是否直接重赋值迭代变量(不含内层 let 遮蔽)。
  // tree/VM 迭代器捕获循环开始时的容器对象(重赋值不改变迭代对象;push/pop/下标写
  // 则活变更该对象)。C 局部值直接活迭代,单独重绑定会失去对象身份 → 静态具名 fail-closed。
  forBodyRebindsIterVar(body, name) {
    const patHas = (pat) => {
      if (!pat) return false;
      if (pat.nt === 'PIdent') return pat.name === name;
      if (pat.nt === 'PTuple') return (pat.pats ?? []).some(patHas);
      return false;
    };
    const blockHas = (blk, shadowed) => {
      if (!blk) return false;
      let sh = shadowed;
      if (Array.isArray(blk.stmts)) {
        for (const st of blk.stmts) {
          if (stmtHas(st, sh)) return true;
          if (st?.nt === 'Let' && patHas(st.pat)) sh = true;
        }
      }
      if (blk.tail && exprHas(blk.tail, sh)) return true;
      return false;
    };
    const exprHas = (n, shadowed) => {
      if (!n || typeof n !== 'object' || shadowed) return false;
      if (Array.isArray(n)) return n.some((x) => exprHas(x, shadowed));
      if (typeof n.stmts !== 'undefined' && blockHas(n, shadowed)) return true;
      if (n.nt === 'Assign') {
        if (!shadowed && n.target?.nt === 'Ident' && n.target.name === name) return true;
        return exprHas(n.target, shadowed) || exprHas(n.value, shadowed);
      }
      for (const k of Object.keys(n)) {
        if (k === 'span') continue;
        const v = n[k];
        if (v && typeof v === 'object' && exprHas(v, shadowed)) return true;
      }
      return false;
    };
    const stmtHas = (st, shadowed) => {
      if (!st || typeof st !== 'object') return false;
      if (st.nt === 'Let') return st.init ? exprHas(st.init, shadowed) : false;
      if (st.nt === 'Assign') {
        if (!shadowed && st.target?.nt === 'Ident' && st.target.name === name) return true;
        return exprHas(st.target, shadowed) || exprHas(st.value, shadowed);
      }
      if (st.nt === 'For') {
        if (exprHas(st.iter, shadowed)) return true;
        return blockHas(st.body, shadowed || patHas(st.pat));
      }
      if (st.nt === 'UnsafeBlock') return blockHas(st.body, shadowed);
      if (st.nt === 'FnStmt') return false;
      for (const k of Object.keys(st)) {
        if (k === 'span') continue;
        const v = st[k];
        if (v && typeof v === 'object' && exprHas(v, shadowed)) return true;
      }
      return false;
    };
    return blockHas(body, false);
  }


  emitStmt(s, ctx) {
    switch (s.nt) {
      case 'Let': {
        // v1.14(ADR-025):二元 PTuple 解构(let (s, b) = <hs 表达式>)——net.http_get
        // (status, body) 元组的最小消费面;仅 (i64, str) 二元对(PIdent/PWild 元素),
        // 其余元组形态维持具名拒绝(通用元组表示 = 载体泛化批,ADR-025 §4)。
        if (s.init && s.pat.nt === 'PTuple') {
          if (s.pat.pats.length !== 2) throw new Unsupported('let 元组解构(C 面 = (i64, str) 二元对消费面,经 net.http_get;通用元组 = 载体泛化批,ADR-025 §4)');
          if (s.type) throw new Unsupported('let 元组解构标注(C 面元组注解不解析;用 let (s, b) = net.http_get(..).unwrap() 推导形态,ADR-025)');
          const tyH = this.inferTy(s.init, ctx);
          if (tyH !== 'hs') throw new Unsupported('let 元组解构目标 ' + (tyH ?? '?') + '(C 面 = (i64, str) 二元对,经 net.http_get(..).unwrap();通用元组 = 载体泛化批,ADR-025 §4)');
          for (const pp of s.pat.pats) {
            if (pp.nt !== 'PIdent' && pp.nt !== 'PWild') throw new Unsupported('let 元组解构模式 ' + pp.nt);
          }
          this.usesNet = true; // hs 载体出现(ming_hs typedef 同锁;与 rhs 载体一致性防御)
          const hv = this.emitExpr(s.init, 'hs', ctx);
          const ht = this.newTmp(ctx, 'hs', hv); // 求值一次;扁平结构(无指针),字段拷贝即值语义
          const p0 = s.pat.pats[0];
          const p1 = s.pat.pats[1];
          const c0 = ctx.declare(p0.nt === 'PWild' ? '_' : p0.name, 'i64');
          const c1 = ctx.declare(p1.nt === 'PWild' ? '_' : p1.name, 'str');
          ctx.line(`long long ${c0} = ${ht}.status;`);
          ctx.line(`ming_str ${c1} = ${ht}.body;`);
          return;
        }
        if (!s.init || s.pat.nt !== 'PIdent') throw new Unsupported('let 形式');
        let ty;
        if (s.type) {
          ty = annoTy(s.type);
          if (!ty) throw new Unsupported('let 标注 ' + (s.type?.name ?? s.type?.k ?? '?') + '(C2 仅数值/str/Vec[i64])');
        } else {
          ty = this.inferTy(s.init, ctx);
          // v0.56(#30):extern fn 值存入局部变量后调用需要独立的 C 函数指针载体与调用
          // 路径(签名相关的 typedef、ctx 类型、Call 分派与资格面都要扩展)。本版选择
          // 明确诊断(而非把原因埋在“let 推导 null”里);直接调用 f(...) 不受影响。
          if (!ty && s.init?.nt === 'Ident') {
            const ent = this.resolveEntry(ctx, s.init.name);
            if (ent?.kind === 'fn' && ent.extern) {
              throw new Unsupported(`extern fn 值 "${s.init.name}":C 后端不支持把 extern fn 存入局部变量再调用;请直接调用 ${s.init.name}(...)(tree/VM 上该形态可解析,FFI 调用仍由 C 后端执行)`);
            }
          }
          // v0.54/C5:bool 局部(C 载体 long long)支持——Ptr 黄金程序需要 let b = p.is_null()
          if (!ty) {
            // v1.13(ADR-024):fs/net/proc 内建在 let 推导位具名兜底——载体批 16 内建经
            // FS_SIGS 推导成功不再至此;唯一剩余 metadata 消息与 emitFsCall 未知内建分支
            // 同模板(架构师钉死,支持矩阵期望一致)。
            // v1.14(ADR-025):net.http_get 经 NET_SIGS 推导成功不再至此;其余 net 内建
            // 具名(与 emitNetCall 未知内建分支同模板)。
            const fsProbe = s.init?.nt === 'Call' ? this.fsNameOf(s.init.callee, ctx) : null;
            if (fsProbe?.mod === 'fs') throw new Unsupported('fs.' + fsProbe.name + '(C 面 fs 发射 = ADR-023 §2 五内建 + ADR-024 §1 十一内建;metadata 登记载体泛化批,ADR-024 §4)');
            if (fsProbe?.mod === 'net') throw new Unsupported('net.' + fsProbe.name + '(C 面 net 发射 = ADR-025 §1 仅 http_get;http_request/http_request_opts 需 Json/Map 载体 = 载体泛化批,serve = 独立裁决,ADR-025 §4)');
            if (fsProbe) throw new Unsupported(fsProbe.mod + '.' + fsProbe.name + '(C 面无 proc 发射;fail-closed,ADR-022 batch 3)');
            throw new Unsupported('let 推导 ' + ty);
          }
        }
        if (ty === 'rstr') this.usesResS = true; // v1.12:ming_res_s 运行时按需
        // P4-A1a:Vec[str]/Option[str] 载体出现即按需发射对应 typedef/运行时
        if (ty === 'vs') this.usesVecStr = true;
        if (ty === 'os') this.usesOptStr = true;
        // v1.14(ADR-025):rhs/hs 载体出现(ming_hs/ming_res_hs 运行时同锁)
        if (ty === 'rhs' || ty === 'hs') this.usesNet = true;
        const v = this.emitExpr(s.init, ty, ctx);
        const name = ctx.declare(s.pat.name, ty);
        // 值语义:Vec/Map 绑定即深拷贝(str 缓冲不可变,头部拷贝即可)
        // v1.13(ADR-024):vu8 ≡ ming_vec(ming_vec_copy 复用);vs 深拷贝 = ming_str 头部数组
        // 拷贝(ming_vecs_copy;元素 str 缓冲不可变,与既有 str 头部拷贝同判)
        const cpy = (ty === 'vi64' || ty === 'vu8') ? `ming_vec_copy(${v})`
          : ty === 'mi64' ? `ming_map_copy(${v})`
          : ty === 'vs' ? `ming_vecs_copy(${v})`
          : v;
        ctx.line(`${CTYPE[ty]} ${name} = ${cpy};`);
        return;
      }
      case 'Assign': {
        // 下标赋值:v[i] = x / m[k] = v
        if (s.target.nt === 'Index' && s.op === '=' && s.target.base.nt === 'Ident') {
          const bt = ctx.typeOf(s.target.base.name);
          if (bt === 'vi64') {
            const base = ctx.nameOf(s.target.base.name);
            // #90:下标/值按源码序物化(ming_vec_set 的 C 实参求值序 unspecified)
            const idx = this.emitArgTmp(s.target.index, 'i64', ctx);
            const val = this.emitArgTmp(s.value, 'i64', ctx);
            // v0.83 #58(plan §5.1):span 对齐 tree/VM 的写界检查口径(SETINDEX → target.span,
            // interp.js:889)——原取语句级 span,列差 1(cc 报语句首列,tree/VM 报 `[i]` 起列)
            const tsp = s.target.span;
            ctx.line(`ming_vec_set(&${base}, ${idx}, ${val}, "${cstr(tsp?.file ?? s.span?.file ?? '?')}", ${tsp?.line ?? s.span?.line ?? 0}, ${tsp?.col ?? s.span?.col ?? 0});`);
            return;
          }
          if (bt === 'mi64') {
            const base = ctx.nameOf(s.target.base.name);
            const k = this.emitArgTmp(s.target.index, 'str', ctx); // #90
            const val = this.emitArgTmp(s.value, 'i64', ctx);
            ctx.line(`ming_map_set(&${base}, ${k}, ${val});`);
            return;
          }
          if (bt === 'vs') {
            // P4-A1a:Vec[str] 元素写(写 flavor M4003 无读后缀;span 对齐 tree/VM 写界 = target.span)
            const base = ctx.nameOf(s.target.base.name);
            const idx = this.emitArgTmp(s.target.index, 'i64', ctx);
            const val = this.emitArgTmp(s.value, 'str', ctx);
            const tsp = s.target.span;
            this.usesVecStr = true;
            this.usesVecStrSet = true;
            ctx.line(`ming_vecs_set(&${base}, ${idx}, ${val}, "${cstr(tsp?.file ?? s.span?.file ?? '?')}", ${tsp?.line ?? s.span?.line ?? 0}, ${tsp?.col ?? s.span?.col ?? 0});`);
            return;
          }
          throw new Unsupported('下标赋值目标 ' + bt);
        }
        if (s.target.nt !== 'Ident') throw new Unsupported('赋值目标 ' + s.target.nt);
        const dst = ctx.nameOf(s.target.name);
        if (!dst) throw new Unsupported('赋值目标非局部');
        const dty = ctx.typeOf(s.target.name);
        if (s.op === '=') {
          const v = this.emitExpr(s.value, dty, ctx);
          // v1.13(ADR-024):载体批深拷贝口径与 let 绑定位同判(vu8 ≡ ming_vec 复用/vs ming_vecs_copy)
          const cpy = (dty === 'vi64' || dty === 'vu8') ? `ming_vec_copy(${v})`
            : dty === 'mi64' ? `ming_map_copy(${v})`
            : dty === 'vs' ? `ming_vecs_copy(${v})`
            : v;
          ctx.line(`${dst} = ${cpy};`);
          return;
        }
        // v1.2.5(#94,plan §5.1):白名单只含语法面可达的复合算子(parser.js ASSIGN_OPS:
        // = += -= *= /= %= &= |= ^=)。`<<=`/`>>=` 在词法层被拆成 `<<`/`>>` + `=`
        // (OPS2 无三字符算子),永远到不了 Assign 节点——原白名单两分支是死分支且
        // s.op[0]='<'/'>' 会落进 emitCheckedS/emitCheckedU 的 default(误导性
        // "i64 运算 <")或 f64 分支发射非法 C;删除,若未来语法放开(需 ADR)必须先
        // 在此显式接线并补 emitCheckedS/U 的移位分支语义,不得静默复用比较字符。
        // &= |= ^= 语法可达但 C 后端未接线(发 Unsupported → C1 具名拒绝),维持既有面。
        if (!['+=', '-=', '*=', '/=', '%='].includes(s.op)) throw new Unsupported('复合 ' + s.op);
        if (dty === 'bool' || dty === 'pu8' || dty === 'pcu8') throw new Unsupported('复合赋值类型 ' + dty); // v0.54/C5
        const op = s.op[0];
        if (dty === 'str') {
          if (op !== '+') throw new Unsupported('str 复合 ' + s.op);
          const b2 = this.emitArgTmp(s.value, 'str', ctx); // #90:helper 实参物化
          ctx.line(`${dst} = ming_str_cat(${dst}, ${b2});`);
          return;
        }
        const b = this.emitExpr(s.value, dty, ctx);
        const bt = this.newTmp(ctx, dty);
        ctx.line(`${bt} = ${b};`);
        if (dty === 'f64') {
          ctx.line(`${dst} = ${dst} ${op} ${bt};`);
          return;
        }
        const t = this.newTmp(ctx, dty);
        if (dty === 'u64') this.emitCheckedU(op, dst, bt, t, s.span, ctx);
        else this.emitCheckedS(op, dst, bt, t, s.span, ctx);
        ctx.line(`${dst} = ${t};`);
        return;
      }
      case 'Return': {
        if (ctx.retTy === null) {
          if (s.value) throw new Unsupported('void 返回值');
          ctx.line('return;');
        } else {
          if (!s.value) throw new Unsupported('缺返回值');
          const v = this.emitExpr(s.value, ctx.retTy, ctx);
          ctx.line(`return ${v};`);
        }
        return;
      }
      case 'ExprStmt': {
        const ex = s.expr;
        if (ex.nt === 'Call') {
          if (ctx.isMain && ex.callee.nt === 'Ident' && ex.callee.name === 'print') {
            this.emitPrint(ex, ctx);
            return;
          }
          const { call, retTy } = this.emitCallRef(ex, ctx);
          ctx.line(retTy === null ? `${call};` : `(void)(${call});`);
          return;
        }
        if (ex.nt === 'If' || ex.nt === 'Loop') { this.emitStmt(ex, ctx); return; }
        throw new Unsupported('表达式语句 ' + ex.nt);
      }
      case 'UnsafeBlock': {
        // v0.54/C5:unsafe 块是类型层门禁;C 端语义 = 普通块(块内指针操作见 Ptr 方法发射)
        // v0.54 审查 B2:必须发射 C 作用域块——块内 let 遮蔽外层同名变量时,
        // 裸 emitBlock 会把两个同名 long long 放在同一作用域 → redefinition 编译失败。
        ctx.open('{');
        this.emitBlock(s.body, ctx);
        ctx.close('}');
        return;
      }
      case 'AsmBlock': {
        // v0.74/C6(ADR-006 §2):内联汇编——GCC 扩展 asm 逐字透传(volatile 固定,副作用块)
        ctx.line(this.emitAsmBlock(s, ctx));
        return;
      }
      case 'If': {
        ctx.open(`if (${this.emitCond(s.cond, ctx)}) {`);
        this.emitBlock(s.then, ctx);
        ctx.close('}');
        if (s.els) {
          ctx.open('else {');
          if (s.els.nt === 'If') this.emitStmt(s.els, ctx);
          else this.emitBlock(s.els, ctx);
          ctx.close('}');
        }
        return;
      }
      case 'While': {
        // v1.2.1(#85):条件每轮重新求值。C 没有表达式内置语句——原 `while (<cond text>)`
        // 把 emitCond 的语句式子表达式(checked 算术/&& 物化/值型 if)提升到循环外,条件
        // 只求值一次(依赖循环变量的条件 → 死循环/错值;JS 每轮求值)。改为语句化条件:
        // for (;;) { <cond stmts>; if (!(cond)) break; <body> }——continue 仍回到条件求值。
        ctx.open('for (;;) {');
        const c = this.emitCond(s.cond, ctx);
        ctx.line(`if (!(${c})) break;`);
        this.emitBlock(s.body, ctx);
        ctx.close('}');
        return;
      }
      case 'Loop': {
        ctx.open('for (;;) {');
        this.emitBlock(s.body, ctx);
        ctx.close('}');
        return;
      }
      case 'Break': ctx.line('break;'); return;
      case 'Continue': ctx.line('continue;'); return;
      case 'For': {
        // C1:区间 for;C2:Vec[i64] for-in;C3:Map[str,i64] for-in(PTuple(k,v),插入序)
        // v0.53:str for-in 按 UTF-8 码点迭代(对齐 tree/vm 的 [...s];此前按容器拒绝)
        // P4-A1b:for x in <call expr> 经临时局部求值一次(可迭代类型与 Ident 同口径);
        // 其余表达式形态维持具名拒绝。
        if (s.iter.nt !== 'Range' && s.iter.nt !== 'Ident' && s.iter.nt !== 'Call') throw new Unsupported('for 迭代 ' + s.iter.nt);
        if (s.iter.nt === 'Ident' || s.iter.nt === 'Call') {
          let bt;
          let base;
          let iterName = null;
          if (s.iter.nt === 'Ident') {
            bt = ctx.typeOf(s.iter.name);
            base = ctx.nameOf(s.iter.name);
            iterName = s.iter.name;
          } else {
            bt = this.inferTy(s.iter, ctx);
            if (!bt) throw new Unsupported('for 迭代 Call');
            const itTxt = this.emitExpr(s.iter, bt, ctx);
            base = this.newTmp(ctx, bt, itTxt);
          }
          // v1.13(ADR-024)+P2-2b:载体批 for-in 具名拒绝(Vec[u8] C 面 MVP 只读消费;
          // Vec[str] P4-A1a 已解锁活迭代——首次迭代器语义见下)
          if (bt === 'vu8') {
            throw new Unsupported('for-in Vec[u8](C 载体批 MVP 只读消费 = len/is_empty/下标读;for-in 登记后续批,ADR-024 §4)');
          }
          if (bt === 'vs') {
            // P4-A1a:for-in Vec[str]——对齐 tree/VM 迭代器语义:捕获容器对象引用,长度与元素
            // 每轮活读(循环体内 push/pop/下标写可见);循环变量每轮新绑定(值语义 header 拷贝);
            // 直接重赋值迭代变量会换对象身份(迭代器仍看旧对象)→ 静态具名 fail-closed。
            if (s.pat.nt !== 'PIdent') throw new Unsupported('for-in Vec[str] 模式(C 面仅 PIdent)');
            if (iterName !== null && this.forBodyRebindsIterVar(s.body, iterName)) {
              throw new Unsupported('for-in Vec[str] 循环体内重赋值迭代变量(C 面迭代器对象身份跟踪未实现,登记后续批)');
            }
            this.usesVecStr = true;
            ctx.open('{');
            ctx.pushScope();
            const ivar = `__ivs${++this.tmpSeq}`;
            ctx.open(`for (long long ${ivar} = 0; ${ivar} < ${base}.n; ${ivar}++) {`);
            const ev = ctx.declare(s.pat.name, 'str');
            ctx.line(`ming_str ${ev}; ${ev}.p = ${base}.d[${ivar}].p; ${ev}.n = ${base}.d[${ivar}].n;`);
            this.emitBlock(s.body, ctx);
            ctx.close('}');
            ctx.close('}');
            ctx.popScope();
            return;
          }
          if (bt === 'str') {
            if (s.pat.nt !== 'PIdent') throw new Unsupported('str for-in 模式');
            // 快照:迭代开始时的字符串值(tree/vm 的迭代器同样持有旧值);循环体可重绑 s
            const snap = this.newTmp(ctx, 'str', base);
            const lenT = this.newTmp(ctx, 'i64', `${snap}.n`);
            ctx.open('{');
            // v0.53 审查修复:循环变量必须落在内层作用域(此前 declare 在函数作用域,
            // 遮蔽外层同名变量后 nameOf 指向块内 cname,v_ch_2 → 块外引用非法 C)
            ctx.pushScope();
            const ivar = ctx.declare('__is' + s.pat.name, 'i64');
            ctx.open(`for (long long ${ivar} = 0; ${ivar} < ${lenT}; ) {`);
            // UTF-8 码点宽度:1/2/3/4 字节(与运行时 ming_str_chars 同一判定)
            const bv = this.newTmp(ctx, 'i64', `(long long)(unsigned char)${snap}.p[${ivar}]`);
            const cv = this.newTmp(ctx, 'i64', `(${bv} < 0x80) ? 1 : ((${bv} & 0xE0) == 0xC0) ? 2 : ((${bv} & 0xF0) == 0xE0) ? 3 : 4`);
            // 防御:截断序列不越界读(合法 UTF-8 下恒不触发)
            ctx.line(`if (${ivar} + ${cv} > ${lenT}) ${cv} = ${lenT} - ${ivar};`);
            const ev = ctx.declare(s.pat.name, 'str');
            ctx.line(`ming_str ${ev}; ${ev}.p = ${snap}.p + ${ivar}; ${ev}.n = ${cv};`);
            ctx.line(`${ivar} += ${cv};`);
            this.emitBlock(s.body, ctx);
            ctx.close('}');
            ctx.close('}');
            ctx.popScope();
            return;
          }
          if (bt === 'vi64') {
            if (s.pat.nt !== 'PIdent') throw new Unsupported('for 模式');
            const lenT = this.newTmp(ctx, 'i64');
            ctx.line(`${lenT} = ${base}.n;`);
            ctx.open('{');
            // v0.53 审查修复:容器 for-in 循环变量落入内层作用域(同 str 分支)
            ctx.pushScope();
            const ivar = ctx.declare('__i' + s.pat.name, 'i64');
            ctx.open(`for (long long ${ivar} = 0; ${ivar} < ${lenT}; ${ivar}++) {`);
            const ev = ctx.declare(s.pat.name, 'i64');
            ctx.line(`long long ${ev} = ${base}.d[${ivar}];`);
            this.emitBlock(s.body, ctx);
            ctx.close('}');
            ctx.close('}');
            ctx.popScope();
            return;
          }
          if (bt === 'mi64') {
            if (s.pat.nt !== 'PTuple' || s.pat.pats.length !== 2) throw new Unsupported('map for-in 模式(须 (k, v))');
            const lenT = this.newTmp(ctx, 'i64');
            ctx.line(`${lenT} = ${base}.n;`);
            ctx.open('{');
            // v0.53 审查修复:容器 for-in 循环变量落入内层作用域(同 str 分支)
            ctx.pushScope();
            const ivar = ctx.declare('__im' + s.pat.pats[0].name, 'i64');
            ctx.open(`for (long long ${ivar} = 0; ${ivar} < ${lenT}; ${ivar}++) {`);
            const kv = ctx.declare(s.pat.pats[0].name, 'str');
            ctx.line(`ming_str ${kv}; ${kv}.p = ${base}.d[${ivar}].k; ${kv}.n = ${base}.d[${ivar}].kn;`);
            const vv = ctx.declare(s.pat.pats[1].name, 'i64');
            ctx.line(`long long ${vv} = ${base}.d[${ivar}].v;`);
            this.emitBlock(s.body, ctx);
            ctx.close('}');
            ctx.close('}');
            ctx.popScope();
            return;
          }
          throw new Unsupported('for 容器 ' + bt);
        }
        if (this.inferTy(s.iter.lo, ctx) !== 'i64') throw new Unsupported('for 区间类型');
        // lo/hi 求值一次(Ming Range 语义);循环体可能突变来源变量
        const loV = this.newTmp(ctx, 'i64');
        ctx.line(`${loV} = ${this.emitExpr(s.iter.lo, 'i64', ctx)};`);
        const hiV = this.newTmp(ctx, 'i64');
        ctx.line(`${hiV} = ${this.emitExpr(s.iter.hi, 'i64', ctx)};`);
        ctx.open('{');
        // v0.53 审查修复(同根因):区间 for 的循环变量同样落入内层作用域——
        // 此前遮蔽外层同名变量时块外引用 v_i_2 → 非法 C;非遮蔽程序发射逐字不变
        ctx.pushScope();
        const ivar = ctx.declare(s.pat.name, 'i64');
        ctx.open(`for (long long ${ivar} = ${loV}; ${ivar} < ${hiV}; ${ivar}++) {`);
        this.emitBlock(s.body, ctx);
        ctx.close('}');
        ctx.close('}');
        ctx.popScope();
        return;
      }
      default:
        throw new Unsupported('语句 ' + s.nt);
    }
  }

  // v0.74/C6(ADR-006 §2):发射 __asm__ volatile(<模板拼接> : <outs> : <ins> : <clobbers>);
  // * 模板/约束/clobber 已由 parser 保证为纯字符串字面量(注入面在解析层闭合),此处逐字
  //   透传(模板内 %% 与 %N 修饰符等 GCC 语法由用户负责,不做改写);
  // * 操作数编号 = GCC 约定 %0/%1…:out 子句先(各占一位),然后 in 子句(声明序);
  // * 空段按 GCC 位置语法保留:无 out 有 in → "tpl : : ins";全空 → "tpl"(无冒号段);
  // * in 操作数按声明序发射(emitExpr 副作用语句按序落盘)——GCC 对 input 操作数的实际
  //   求值序无合同,v1 面向无副作用 i64 操作数(如实登记);
  // * 防御:模板内 %N 引用越界 → Unsupported 发射期拒绝(ming cc 报"C1 不支持该程序形态")。
  emitAsmBlock(s, ctx) {
    const tpl = s.templates.join(''); // ADR-006 §1:1+ 模板字面量逐字拼接
    const outs = [];
    for (const o of s.outs) {
      const cname = ctx.nameOf(o.target);
      if (!cname) throw new Unsupported('asm out 目标非局部: ' + o.target);
      const ty = ctx.typeOf(o.target);
      if (ty !== 'i64') throw new Unsupported('asm out 目标类型 ' + ty);
      outs.push(`"${cstr(o.constraint)}"(${cname})`);
    }
    const ins = [];
    for (const iv of s.ins) {
      const ty = this.inferTy(iv.value, ctx);
      if (ty !== 'i64') throw new Unsupported('asm in 操作数类型 ' + (ty ?? '?'));
      ins.push(`"${cstr(iv.constraint)}"(${this.emitExpr(iv.value, 'i64', ctx)})`);
    }
    const clobbers = s.clobbers.map(c => `"${cstr(c)}"`);
    const nOps = outs.length + ins.length;
    // %% = GCC 字面百分号输出形(v0.74 审查 MINOR-1:匹配前剔除,避免 %%0 被误判为操作数引用 %0)
    for (const m of tpl.replace(/%%/g, '').matchAll(/%([a-zA-Z]+)?([0-9]+)/g)) {
      const n = Number(m[2]);
      if (n >= nOps) {
        throw new Unsupported(`asm 模板引用操作数 %${m[2]} 超出操作数个数 ${nOps}(编号 = out 先 in 后,GCC 约定)`);
      }
    }
    const sections = [];
    if (outs.length || ins.length || clobbers.length) sections.push(outs.join(', '));
    if (ins.length || clobbers.length) sections.push(ins.join(', '));
    if (clobbers.length) sections.push(clobbers.join(', '));
    return `__asm__ volatile("${cstr(tpl)}"${sections.length ? ' : ' + sections.join(' : ') : ''});`;
  }

  // 块发射。opts.isBody = 函数体位:块尾表达式 = 返回值(fib.ming 的 fib_loop 形态,
  // tree execBlock/VM compileBlock 以块尾值为函数返回值)→ return <尾表达式>;
  // unit 返回的函数体尾仅放行 Call 形态(求值后丢弃,与 ExprStmt 同路径)。
  // 语句位块(if/while/for/unsafe 体)的块尾表达式维持具名拒绝(消息逐字不变——
  // tree/VM 对该形态"求值后丢弃",C 面本版不放行,具名登记见 plan T5.2)。
  // 契约(requires/ensures)与函数体尾并用具名拒绝:C 后端不发射契约,放行将静默
  // 跳过 tree/VM 在块尾值上执行的 ensures 检查(interp.js execBlock isBody)——新增
  // 分歧面,不许;既有无尾契约 main 的行为本版不动(不扩大范围)。
  emitBlock(block, ctx, opts = {}) {
    ctx.pushScope();
    for (const st of block.stmts) this.emitStmt(st, ctx);
    if (block.tail) {
      if (!opts.isBody) throw new Unsupported('块尾表达式(语句位)');
      if (opts.hasContract) throw new Unsupported('契约与函数体块尾表达式并用(C 后端不支持契约)');
      if (ctx.retTy !== null) {
        ctx.line(`return ${this.emitExpr(block.tail, ctx.retTy, ctx)};`);
      } else if (block.tail.nt === 'Call') {
        if (ctx.isMain && block.tail.callee.nt === 'Ident' && block.tail.callee.name === 'print') {
          this.emitPrint(block.tail, ctx);
        } else {
          const { call, retTy } = this.emitCallRef(block.tail, ctx);
          ctx.line(retTy === null ? `${call};` : `(void)(${call});`);
        }
      } else {
        throw new Unsupported('块尾表达式(unit 返回 ' + block.tail.nt + ')');
      }
    }
    ctx.popScope();
  }

  // print:整数、str、f64(floatStr 对齐)、插值串(T5.2:逐段 displayStr 对齐);Vec/Map → C4
  emitPrint(e, ctx) {
    if (e.args.length !== 1) throw new Unsupported('print 参数数');
    const a = e.args[0];
    if (a.nt === 'StrLit') {
      if (!(a.parts.length === 1 && 'lit' in a.parts[0])) {
        this.emitPrintInterp(a, ctx);
        return;
      }
      const name = this.strLitName(a.parts[0].lit);
      const n = Buffer.byteLength(a.parts[0].lit, 'utf8');
      ctx.line(`printf("%.*s\\n", (int)${n}, ${name});`);
      return;
    }
    if (a.nt === 'Call' && a.callee.nt === 'Ident' && a.callee.name === 'str' && a.args.length === 1) {
      const it = this.inferTy(a.args[0], ctx);
      if (it === 'i64' || it === 'u64') {
        const v = this.emitExpr(a.args[0], it, ctx);
        ctx.line(`printf("${FMT[it]}\\n", ${v});`);
        return;
      }
      if (it === 'str') {
        const v = this.emitExpr(a.args[0], 'str', ctx);
        ctx.line(`printf("%.*s\\n", (int)${v}.n, ${v}.p);`);
        return;
      }
      if (it === 'f64') {
        const v = this.emitExpr(a.args[0], 'f64', ctx);
        ctx.line(`{ unsigned char __fb[340]; printf("%.*s\\n", (int)ming_float_str(${v}, __fb), __fb); }`);
        return;
      }
      if (it === 'bool') {
        // v0.54/C5:str(bool) 与 displayStr 对齐(true/false)
        const v = this.emitExpr(a.args[0], 'bool', ctx);
        ctx.line(`printf("%s\\n", (${v}) ? "true" : "false");`);
        return;
      }
      throw new Unsupported('str(打印 ' + it + ')(Vec/Map 形态属 C4)@ 行 ' + (e.span?.line ?? '?'));
    }
    const t = this.inferTy(a, ctx);
    if (t === 'i64' || t === 'u64') {
      const v = this.emitExpr(a, t, ctx);
      ctx.line(`printf("${FMT[t]}\\n", ${v});`);
      return;
    }
    if (t === 'str') {
      const v = this.emitExpr(a, 'str', ctx);
      ctx.line(`printf("%.*s\\n", (int)${v}.n, ${v}.p);`);
      return;
    }
    if (t === 'f64') {
      const v = this.emitExpr(a, 'f64', ctx);
      ctx.line(`{ unsigned char __fb[340]; printf("%.*s\\n", (int)ming_float_str(${v}, __fb), __fb); }`);
      return;
    }
    if (t === 'bool') {
      const v = this.emitExpr(a, 'bool', ctx);
      ctx.line(`printf("%s\\n", (${v}) ? "true" : "false");`);
      return;
    }
    throw new Unsupported('print ' + (t ?? a.nt) + '(Vec/Map 形态属 C4)');
  }

  // ---- print 插值串(T5.2)----
  // 逐段 printf,末尾补 '\n'。每段渲染与 tree/VM displayStr(interp.js:121)逐字节一致:
  //   str 原样 / i64·u64 十进制(%lld·%llu)/ f64 ming_float_str(v0.42 floatStr 对齐)/
  //   bool true-false(f64 负零归一 +0.0 对齐 JS toFixed——审查 M1);lit 段经静态字节数组按 %.*s 传参输出(内容含 % 亦安全)。
  // 求值序:先左→右把全部表达式段求值入临时,再按段序统一输出——与 tree/VM "先求值
  // 后拼串"一致(段表达式若为 extern fn 等效应调用,其副作用整体先于本 print 的输出)。
  emitPrintInterp(a, ctx) {
    const segs = [];
    this.collectDisplaySegs(a.parts, ctx, segs);
    for (const s of segs) {
      if ('lit' in s) {
        const n = Buffer.byteLength(s.lit, 'utf8');
        if (n > 0) ctx.line(`printf("%.*s", (int)${n}, ${this.strLitName(s.lit)});`);
        continue;
      }
      if (s.ty === 'i64' || s.ty === 'u64') { ctx.line(`printf("${FMT[s.ty]}", ${s.tmp});`); continue; }
      if (s.ty === 'str') { ctx.line(`printf("%.*s", (int)${s.tmp}.n, ${s.tmp}.p);`); continue; }
      if (s.ty === 'f64') { ctx.line(`{ unsigned char __fb[340]; printf("%.*s", (int)ming_float_str(${s.tmp}, __fb), __fb); }`); continue; }
      ctx.line(`printf("%s", (${s.tmp}) ? "true" : "false");`);
    }
    ctx.line(`printf("\\n");`);
  }

  // 插值段收集:lit 段与表达式段依序入 out;嵌套插值展平(displayStr 对 str 恒等,展平
  // 不改变求值序与输出字节,probe2 实测 "x\{"in\{y}ner"}z" 三引擎逐字)。
  collectDisplaySegs(parts, ctx, out) {
    for (const p of parts) {
      if ('lit' in p) { out.push({ lit: p.lit }); continue; }
      const e = p.expr;
      if (e.nt === 'StrLit' && !(e.parts.length === 1 && 'lit' in e.parts[0])) {
        this.collectDisplaySegs(e.parts, ctx, out);
        continue;
      }
      out.push(this.evalDisplaySeg(e, ctx));
    }
  }

  // 表达式段求值:求值一次入临时,返回 { ty, tmp }。str(...) 内建段按内层类型渲染
  // (displayStr(str(x)) 与 displayStr(x) 同字节,与既有 print str(...) 面同口径);
  // 其余形态具名拒绝(Vec/Map/Option/Result 显示形态属 C4)。
  evalDisplaySeg(e, ctx) {
    if (e.nt === 'Call' && e.callee.nt === 'Ident' && e.callee.name === 'str' && e.args.length === 1) {
      const it = this.inferTy(e.args[0], ctx);
      if (!it) throw new Unsupported('print 插值段 str(...)(C4)@ 行 ' + (e.span?.line ?? '?'));
      return this.evalDisplaySeg(e.args[0], ctx);
    }
    const t = this.inferTy(e, ctx);
    if (t === 'i64' || t === 'u64' || t === 'f64' || t === 'str') {
      return { ty: t, tmp: this.newTmp(ctx, t, this.emitExpr(e, t, ctx)) };
    }
    if (t === 'bool') {
      return { ty: t, tmp: this.newTmp(ctx, 'bool', this.emitExpr(e, 'bool', ctx)) };
    }
    throw new Unsupported('print 插值段 ' + (t ?? e.nt) + '(Vec/Map 形态属 C4)@ 行 ' + (e.span?.line ?? '?'));
  }

  // ---- 字面量收集(str → 全局静态字节数组;C 转义用八进制,避免 \x 的贪婪十六进制)----
  strLitName(text) {
    if (this.strLits.has(text)) return this.strLits.get(text);
    const name = `L${this.strLits.size}`;
    this.strLits.set(text, name);
    return name;
  }

  // ---- 常量定义(发射期收集;f64 用 17 位有效数字往返)----
  emitConstDefs() {
    const lines = [];
    for (const [name, ty] of this.usedConsts) {
      const c = this.resolveConst({ modFile: this.check.entry?.file }, name);
      if (!c) throw new Unsupported('常量 ' + name);
      if (ty === 'f64') lines.push(`static const double g_${name} = ${Number(c.v).toExponential(16)};`);
      else if (ty === 'u64') lines.push(`static const unsigned long long g_${name} = ${c.v}ULL;`);
      else if (ty === 'i64') lines.push(`static const long long g_${name} = ${c.v}LL;`);
      else if (ty === 'str') {
        const bytes = Buffer.from(c.v, 'utf8');
        const lname = this.strLitName(c.v);
        lines.push(`static const ming_str g_${name} = { ${lname}, ${bytes.length} };`);
      } else throw new Unsupported('常量类型 ' + ty);
    }
    return lines;
  }

  // str 字面量数组定义(发射期收集,顶层统一定义)
  emitStrLits() {
    const lines = [];
    for (const [text, name] of this.strLits) {
      const bytes = Buffer.from(text, 'utf8');
      let esc = '';
      for (const b of bytes) {
        if (b === 0x5c) esc += '\\\\';        // 反斜杠
        else if (b === 0x22) esc += '\\"';    // 双引号
        else if (b >= 0x20 && b <= 0x7e) esc += String.fromCharCode(b);
        else esc += '\\' + b.toString(8).padStart(3, '0');
      }
      lines.push(`static const unsigned char ${name}[] = "${esc}"; /* ${bytes.length} 字节 */`);
    }
    return lines;
  }

  // ---- 顶层 ----
  run() {
    // v1.20.0(plan §16.6 第 2 条 / ADR-029 §6):async v1 仅由 tree + VM **真实执行**,
    // C 原生后端在**发射期具名拒绝**——沿用既有 `C1 不支持该程序形态:` 先例
    //(bin/ming.js:1791 与 `语句 FnStmt`/`表达式 As` 同款),**不新增 M 码**。
    // 判据 = 编译产物的 AST 声明位(fn.async / decl.async),与 wasmLayerStatus 同口径;
    // 不用 effects(隐式 async 不在 decl.effects 里)。放在 analyze/发射之前 = fail-closed,
    // 不会先产出一个"半支持"的 C 产物。
    // 注:Unsupported 文本**带前导空格**是刻意的 —— bin 侧以 `'C1 不支持该程序形态:' + message`
    // 拼接(无分隔空格),带空格才能在 CLI/JSON 上逐字呈现 ADR-029 §6 的
    // `C1 不支持该程序形态: async fn`。
    // v1.21(plan §17.2 / ADR-030 §7.1/§7.2):宿主端口在 C 面**发射期具名拒绝**。
    // 判据 = 声明位(entry.host),与是否调用无关;必须在 async 判据**之前** —— 否则
    // 含 `host fn` 的 async 程序先被 async 面挡成 `async fn`,host 面永远不可见
    // (ADR-030 §7.2 实测的过渡态)。同样不新增 M 码,沿用 `C1 不支持该程序形态:` 先例。
    if ((this.compiled.functions ?? []).some((f) => f?.entry?.host === true)) {
      throw new Unsupported(' host fn');
    }
    if ((this.compiled.functions ?? []).some((f) => f?.async === true || f?.entry?.decl?.async === true)) {
      throw new Unsupported(' async fn');
    }
    // v0.39:eligible 为空也继续 —— 只有 main 的程序(main 本身带 io 不 eligible)
    // 只要 main 具备 AOT 形态就是合法的 C1 产物;main 形态不符由发射期报 Unsupported
    // v0.43(C3.5):sigExt3 = Result[i64,str] 进入 C 面;ffi = 效果 ⊆ {ffi} 的函数可编译
    // v0.54/C5:unsafe 为 C 专用扩展(效果 ⊆ {ffi, unsafe} + Ptr 签名);wasm 路径不传
    // v0.74/C6(ADR-006):asm 为 C 专用扩展(效果 ⊆ {ffi, unsafe, asm} 可编译——内联
    // 汇编仅由 ming cc 真实执行);wasm 路径不传,with asm 永不 wasm eligible
    // v1.12(ADR-023):fs 真实发射启用——fsEffects/sigExt4 由本方法设定(cbackend run 内
    // 设定;cc 是 emitC 的唯一调用方;opts.fsEffects === false 可显式关闭,golden 对照用);
    // wasm 路径的 analyze 调用点不传 → fs 函数永不 wasm eligible 现状保持
    // v1.14(ADR-025):netEffects 意向旗标随 opts 传入。【RED FLAG 登记】wasm.js 的
    // effectOk/numOk 白名单本批禁改未消费该旗标 → 带 net 效果的函数不 eligible(与 net
    // 进 wasm 的禁令同口径),net.http_get 仅 main 直呼形态可达 cc 发射(main 恒发射);
    // 联调批给 wasm.js 补 netEffects 后此意向旗标即生效,cbackend 零改动。
    this.eligible = analyzeEligibility(this.check, this.compiled, { numericOnly: true, sigExt: true, sigExt2: true, sigExt3: true, sigExt4: this.opts.fsEffects !== false, ffi: true, unsafe: !!this.opts.unsafe, asm: !!this.opts.asm, fsEffects: this.opts.fsEffects !== false, netEffects: this.opts.netEffects !== false });
    const fns = this.compiled.functions;

    // main(entry 模块的 main;无参)
    const mainEntry = this.check.entry?.items.get('main');
    if (!mainEntry || mainEntry.kind !== 'fn') throw new Unsupported('缺少 main');
    const mainIdx = this.compiled.entryFnIdx?.get(mainEntry);
    const mainFn = mainIdx !== undefined ? fns[mainIdx] : null;
    if (!mainFn?.entry?.decl?.body) throw new Unsupported('main 无函数体');
    if (mainFn.entry.sig?.params?.length) throw new Unsupported('main 带参数(C1)');
    const mainRet = mainFn.entry.sig?.ret?.k === 'unit' ? null : mingTyNum(mainFn.entry.sig?.ret);
    // P4-A1a:main 返回容器载体(vs/os)维持具名拒绝(main 的 C 签名是 int/void)
    if (mainFn.entry.sig?.ret?.k !== 'unit' && (!mainRet || mainRet === 'vs' || mainRet === 'os')) throw new Unsupported('main 返回类型');

    // eligible 函数体(发射失败 → 整体回落);extern fn 跳过(体为桩,dlsym 槽替代)
    const bodies = [];
    const order = [...this.eligible.keys()].sort((a, b) => a - b).filter(fi => fns[fi]?.entry?.decl?.nt !== 'ExternFnDecl');
    for (const fi of order) {
      const f = fns[fi];
      const sig = f.entry.sig;
      const retTy = sig.ret?.k === 'unit' ? null : mingTyNum(sig.ret);
      if (sig.ret?.k !== 'unit' && !retTy) throw new Unsupported('返回类型 ' + f.name);
      const ctx = this.fnCtx(f.modFile, retTy, false);
      // v1.12(ADR-023):fs 授权盖章 + rstr 载体按需旗标(签名级出现即置——rstr 形参/
      // 返回值的恒等传递不触发射点,防御零值行仍需 ming_res_s typedef)
      this.stampFsAuth(ctx, f.entry, f.name);
      if (retTy === 'rstr' || sig.params.some(p => mingTyNum(p.type) === 'rstr')) this.usesResS = true;
      // P4-A1a:签名级 Vec[str]/Option[str] 出现即按需发射载体 typedef/运行时(恒等传递零触发射点)
      if (retTy === 'vs' || sig.params.some(p => mingTyNum(p.type) === 'vs')) this.usesVecStr = true;
      if (retTy === 'os' || sig.params.some(p => mingTyNum(p.type) === 'os')) this.usesOptStr = true;
      const params = sig.params.map((p, i) => {
        const pt = mingTyNum(p.type);
        if (!pt) throw new Unsupported('参数 ' + p.name);
        return `${CTYPE[pt]} ${ctx.declare(p.name, pt)}`;
      });
      ctx.open(`${retTy ? CTYPE[retTy] : 'void'} m${fi}(${params.join(', ')}) {`);
      // T5.2:isBody 开启函数体块尾(return <尾>);eligible 函数无契约(analyze 拒收),
      // hasContract 为防御位。契约函数 + 块尾在 emitBlock 内具名拒绝。
      this.emitBlock(f.entry.decl.body, ctx, { isBody: true, hasContract: !!(f.entry.decl.requires || f.entry.decl.ensures) });
      // 检查器保证必然 return;此处为 C 需要的防御零值
      if (retTy) {
        ctx.line(retTy === 'str' ? 'return (ming_str){0, 0};'
          : retTy === 'vi64' ? 'return (ming_vec){0, 0, 0};'
          : retTy === 'vs' ? 'return (ming_vecs){0, 0, 0};'
          : retTy === 'mi64' ? 'return (ming_map){0, 0, 0};'
          : retTy === 'oi64' ? 'return (ming_opt){0, 0};'
          : retTy === 'os' ? 'return (ming_opts){0, {0, 0}};'
          : retTy === 'ri64' ? 'return (ming_res){0, 0, {0, 0}};'
          : retTy === 'rstr' ? 'return (ming_res_s){0, {0, 0}, {0, 0}};'
          : retTy === 'rbool' ? 'return (ming_res){0, 0, {0, 0}};'
          : 'return 0;');
      }
      ctx.close('}');
      bodies.push(ctx.lines.join('\n'));
    }

    // main AOT 形态
    const mctx = this.fnCtx(this.check.entry?.file, mainRet, true);
    // v1.12(ADR-023):main 授权 = main 自身声明集为根(函数级口径,b22 spec §6 定案)
    this.stampFsAuth(mctx, mainFn.entry, 'main');
    if (mainRet === 'rstr') this.usesResS = true;
    mctx.open(`${mainRet ? 'int' : 'void'} ming_main(void) {`);
    // T5.2:main 同为函数体位(块尾 = main 返回值;unit main 的块尾 Call 求值后丢弃)。
    // 契约 main + 块尾具名拒绝(避免静默跳过 ensures)。
    this.emitBlock(mainFn.entry.decl.body, mctx, { isBody: true, hasContract: !!(mainFn.entry.decl.requires || mainFn.entry.decl.ensures) });
    if (mainRet) mctx.line('return 0;');
    mctx.close('}');
    const mainBody = mctx.lines.join('\n');

    // 汇编(原型先行,递归/互递归皆可)
    const decls = order.map((fi) => {
      const sig = fns[fi].entry.sig;
      const rt = sig.ret?.k === 'unit' ? 'void' : CTYPE[mingTyNum(sig.ret)];
      const ps = sig.params.map((p) => CTYPE[mingTyNum(p.type)]).join(', ');
      return `static ${rt} m${fi}(${ps});`;
    });
    const constDefs = this.emitConstDefs();
    const strLits = this.emitStrLits();
    // v0.54/C5:仅在程序实际使用 std.mem.alloc 时发射 —— 非 unsafe 程序的 C 输出逐字不变
    const memRuntime = this.usesMemAlloc ? [
      '/* v0.54/C5:std.mem.alloc —— malloc 失败即 panic(M4011;tree/VM 在 alloc 处已 M4016) */',
      'static unsigned char* ming_mem_alloc(long long n, const char* f, int l, int c) {',
      '    size_t sz = (size_t)n;',
      '    void* p = malloc(sz ? sz : 1);',
      '    if (!p) {',
      '        fprintf(stderr, "%s:%d:%d: error M4011[alloc-quota-exceeded]: 内存分配失败:std.mem.alloc(%lld) 返回 NULL\\n", f, l, c, n);',
      '        exit(101);',
      '    }',
      '    return (unsigned char*)p;',
      '}',
      '',
    ] : [];
    // v0.42:extern fn(C4 FFI)—— 槽位声明 + 启动绑定
    const externs = [];
    for (const [, entry] of this.check.entry.items) {
      if (entry.kind === 'fn' && entry.extern) externs.push(entry);
    }
    const ffiSlots = externs.map((entry) => {
      const sig = entry.sig;
      // v0.43:C ABI 槽签名(str → const char*)
      const slotTy = (t) => (mingTyNum(t) === 'str' ? 'const char*' : CTYPE[mingTyNum(t)]);
      const rt = sig.ret?.k === 'unit' ? 'void' : slotTy(sig.ret);
      const ps = sig.params.map((p) => slotTy(p.type)).join(', ');
      return `static ${rt} (*ming_ffi_${entry.decl.name})(${ps}) = 0; /* extern ${entry.extern.lib ?? '<进程>'}.${entry.decl.name} */`;
    });
    const ffiBinds = externs.map((entry) =>
      `    ming_ffi_bind("${cstr(entry.extern.lib ?? '')}", "${cstr(entry.decl.name)}", (void**)&ming_ffi_${entry.decl.name});`);
    // v1.12(ADR-023):Result[str,*] 载体助手(rstr;按需发射,M4006 消息/退出码与 interp 逐字;
    // usesFsRead = read_file C 实现同锁)
    const resSRuntime = (this.usesResS || this.usesFsRead) ? [
      '/* v1.12(ADR-023):Result[str,*] 载体助手(M4006 消息与 interp displayStr 对齐:str 载荷原样) */',
      'static ming_res_s ming_res_s_ok(ming_str v) { ming_res_s r; r.ok = 1; r.v = v; r.e.n = 0; r.e.p = 0; return r; }',
      'static ming_res_s ming_res_s_err(ming_str e) { ming_res_s r; r.ok = 0; r.v.n = 0; r.v.p = 0; r.e = e; return r; }',
      '',
      'static ming_str ming_res_s_unwrap(ming_res_s r, const char* f, int l, int c) {',
      '    if (!r.ok) {',
      '        fprintf(stderr, "%s:%d:%d: error M4006[unwrap-failed]: 对 Err(%.*s) 调用 unwrap()\\n", f, l, c, (int)r.e.n, r.e.p);',
      '        exit(101);',
      '    }',
      '    return r.v;',
      '}',
      '',
      'static ming_str ming_res_s_unwrap_err(ming_res_s r, const char* f, int l, int c) {',
      '    if (r.ok) {',
      '        fprintf(stderr, "%s:%d:%d: error M4006[unwrap-failed]: 对 Ok(%.*s) 调用 unwrap_err()\\n", f, l, c, (int)r.v.n, r.v.p);',
      '        exit(101);',
      '    }',
      '    return r.e;',
      '}',
      '',
    ] : [];
    // v1.12.0 联调批(审查 B1):Result[bool,str] unwrap_err 专用助手——Ok 载荷按 interp
    // displayStr bool 口径(true/false)打印;不复用 ri64 助手(%lld 曾打 "Ok(1)" 与
    // tree/VM "Ok(true)" 三引擎 M4006 首行分歧,硬规则 1)。按 usesResBU 按需发射,
    // 非 rbool 程序产物逐字节不变。
    const resBURuntime = this.usesResBU ? [
      '/* v1.12.0(ADR-023 联调批):Result[bool,*] unwrap_err 的 M4006(Ok 载荷 bool 口径) */',
      'static ming_str ming_res_b_unwrap_err(ming_res r, const char* f, int l, int c) {',
      '    if (r.ok) {',
      '        fprintf(stderr, "%s:%d:%d: error M4006[unwrap-failed]: 对 Ok(%s) 调用 unwrap_err()\\n", f, l, c, r.v ? "true" : "false");',
      '        exit(101);',
      '    }',
      '    return r.e;',
      '}',
      '',
    ] : [];
    // v1.13(ADR-024):载体批消费面助手(按需发射;M4003/M4006 消息与 interp 同族逐字)。
    // ming_vecs 下标读 = 读 flavor 消息(带 "(用 .get(i) 返回 Option)" 后缀,interp.js:1044 口径);
    // unwrap_err 的 Ok 载荷 display = interp debugStr(vec):Vec[u8] → "[a, b]"(十进制)/
    // Vec[str] → '["s", ...]'(str 引号 + \\\\ \\" \\n \\t 转义,interp.js:183 口径)。
    const vecsRuntime = (this.usesFsDir || this.usesVecStr) ? [
      '/* v1.13(ADR-024):Vec[str] 载体(ming_vecs)——值语义深拷贝 + 下标读(M4003 读 flavor) */',
      'static ming_vecs ming_vecs_copy(ming_vecs v) {',
      '    ming_vecs c; c.n = v.n; c.cap = v.n > 4 ? v.n : 4;',
      '    c.d = (ming_str*)ming_alloc((size_t)c.cap * sizeof(ming_str));',
      '    if (v.n) memcpy(c.d, v.d, (size_t)v.n * sizeof(ming_str));',
      '    return c;',
      '}',
      '',
      'static ming_str ming_vecs_get(ming_vecs v, long long i, const char* f, int l, int c) {',
      '    if (i < 0 || i >= v.n) {',
      '        fprintf(stderr, "%s:%d:%d: error M4003[index-out-of-bounds]: 索引越界:长度 %lld,访问 %lld(用 .get(i) 返回 Option)\\n", f, l, c, v.n, i);',
      '        exit(101);',
      '    }',
      '    return v.d[i];',
      '}',
      '',
    ] : [];
    // P2-2b:Vec[str] 局部构造/增长/拼接运行时(按需发射:仅 usesVecStr 置位时出现;
    // 非 Vec[str] 程序产物逐字节不变。ming_str 缓冲不可变:copy/push 仅拷贝头部数组,join 新分配字节串)
    const vecStrOpsRuntime = this.usesVecStr ? [
      '/* P2-2b:Vec[str] 局部构造/push/join(ming_vecs;元素 str 缓冲不可变,头部数组值语义拷贝) */',
      'static ming_vecs ming_vecs_lit(const ming_str* src, long long n) {',
      '    ming_vecs v; v.n = n; v.cap = n > 4 ? n : 4;',
      '    v.d = (ming_str*)ming_alloc((size_t)v.cap * sizeof(ming_str));',
      '    if (n) memcpy(v.d, src, (size_t)n * sizeof(ming_str));',
      '    return v;',
      '}',
      '',
      'static void ming_vecs_push(ming_vecs* v, ming_str x) {',
      '    if (v->n == v->cap) {',
      '        long long nc = v->cap < 4 ? 4 : v->cap * 2;',
      '        ming_str* nd = (ming_str*)ming_alloc((size_t)nc * sizeof(ming_str));',
      '        if (v->n) memcpy(nd, v->d, (size_t)v->n * sizeof(ming_str));',
      '        v->d = nd; v->cap = nc;',
      '    }',
      '    v->d[v->n] = x; v->n++;',
      '}',
      '',
      'static ming_str ming_vecs_join(ming_vecs v, ming_str sep) {',
      '    long long total = 0;',
      '    for (long long i = 0; i < v.n; i++) { total += v.d[i].n; if (i > 0) total += sep.n; }',
      '    unsigned char* d = (unsigned char*)ming_alloc((size_t)total);',
      '    long long w = 0;',
      '    for (long long i = 0; i < v.n; i++) {',
      '        if (i > 0 && sep.n) { memcpy(d + w, sep.p, (size_t)sep.n); w += sep.n; }',
      '        if (v.d[i].n) { memcpy(d + w, v.d[i].p, (size_t)v.d[i].n); w += v.d[i].n; }',
      '    }',
      '    ming_str s; s.p = d; s.n = total; return s;',
      '}',
      '',
    ] : [];
    // P4-A1a:Vec[str] 元素写运行时(按需:仅 usesVecStrSet 置位;非 Vec[str] 程序产物逐字节不变)。
    const vecStrSetRuntime = this.usesVecStrSet ? [
      '/* P4-A1a:Vec[str] 元素写(写 flavor M4003——消息无读后缀,与 interp.js 写界逐字) */',
      'static void ming_vecs_set(ming_vecs* v, long long i, ming_str x, const char* f, int l, int c) {',
      '    if (i < 0 || i >= v->n) {',
      '        fprintf(stderr, "%s:%d:%d: error M4003[index-out-of-bounds]: 索引越界:长度 %lld,访问 %lld\\n", f, l, c, v->n, i);',
      '        exit(101);',
      '    }',
      '    v->d[i] = x;',
      '}',
      '',
    ] : [];
    // P4-A1a:Option[str] 载体运行时(按需:仅 usesOptStr 置位;非 Vec[str]/Option[str] 程序产物不变)。
    const optStrRuntime = this.usesOptStr ? [
      '/* P4-A1a:Option[str] 载体(ming_opts)——Vec[str].get/pop 的返回载体最小切片 */',
      'static ming_opts ming_opts_some(ming_str v) { ming_opts o; o.some = 1; o.v = v; return o; }',
      'static ming_opts ming_opts_none(void) { ming_opts o; o.some = 0; o.v.p = 0; o.v.n = 0; return o; }',
      '',
      'static ming_str ming_opts_unwrap(ming_opts o, const char* f, int l, int c) {',
      '    if (!o.some) {',
      '        fprintf(stderr, "%s:%d:%d: error M4006[unwrap-failed]: 对 None 调用 unwrap()\\n", f, l, c);',
      '        exit(101);',
      '    }',
      '    return o.v;',
      '}',
      '',
    ] : [];
    // P4-A1a:Vec[str].get/pop → Option[str] 运行时(需 ming_vecs + ming_opts 双双出现;按需)。
    const vecStrOptRuntime = (this.usesVecStr && this.usesOptStr) ? [
      'static ming_opts ming_vecs_get_opt(ming_vecs v, long long i) {',
      '    if (i < 0 || i >= v.n) return ming_opts_none();',
      '    return ming_opts_some(v.d[i]);',
      '}',
      '',
      'static ming_opts ming_vecs_pop(ming_vecs* v) {',
      '    if (v->n == 0) return ming_opts_none();',
      '    v->n--;',
      '    return ming_opts_some(v->d[v->n]);',
      '}',
      '',
    ] : [];
    // P2-2b:值位 str(x) 转换运行时(按需发射:仅 usesStrConv 置位时出现;非 str(x) 值位程序产物不变)。
    // 定义位置在 parts 中置于 ming_float_str 之后(f64 分支调用);i64/u64/bool/str 与 print 口径一致。
    const strConvRuntime = this.usesStrConv ? [
      '/* P2-2b:值位 str(x) 转换(格式化与 interp displayStr / print(str(x)) 同口径) */',
      'static ming_str ming_str_from_i64(long long x) {',
      '    char buf[32];',
      '    int n = snprintf(buf, sizeof buf, "%lld", x);',
      '    unsigned char* d = (unsigned char*)ming_alloc((size_t)n);',
      '    if (n) memcpy(d, buf, (size_t)n);',
      '    ming_str s; s.p = d; s.n = n; return s;',
      '}',
      '',
      'static ming_str ming_str_from_u64(unsigned long long x) {',
      '    char buf[32];',
      '    int n = snprintf(buf, sizeof buf, "%llu", x);',
      '    unsigned char* d = (unsigned char*)ming_alloc((size_t)n);',
      '    if (n) memcpy(d, buf, (size_t)n);',
      '    ming_str s; s.p = d; s.n = n; return s;',
      '}',
      '',
      'static ming_str ming_str_from_bool(long long x) {',
      '    const char* t = x ? "true" : "false";',
      '    long long n = x ? 4 : 5;',
      '    unsigned char* d = (unsigned char*)ming_alloc((size_t)n);',
      '    memcpy(d, t, (size_t)n);',
      '    ming_str s; s.p = d; s.n = n; return s;',
      '}',
      '',
      'static ming_str ming_str_from_f64(double x) {',
      '    unsigned char fb[340];',
      '    long long n = ming_float_str(x, fb);',
      '    unsigned char* d = (unsigned char*)ming_alloc((size_t)n);',
      '    if (n) memcpy(d, fb, (size_t)n);',
      '    ming_str s; s.p = d; s.n = n; return s;',
      '}',
      '',
    ] : [];
    const resVRuntime = this.usesFsBytesR ? [
      '/* v1.13(ADR-024):Result[Vec[u8],*] 载体 unwrap/unwrap_err(M4006 消息同族逐字;Ok 载荷 display = debugStr(vec) "[a, b]" 十进制) */',
      'static ming_vec ming_res_v_unwrap(ming_res_v r, const char* f, int l, int c) {',
      '    if (!r.ok) {',
      '        fprintf(stderr, "%s:%d:%d: error M4006[unwrap-failed]: 对 Err(%.*s) 调用 unwrap()\\n", f, l, c, (int)r.e.n, r.e.p);',
      '        exit(101);',
      '    }',
      '    return r.v;',
      '}',
      '',
      'static ming_str ming_res_v_unwrap_err(ming_res_v r, const char* f, int l, int c) {',
      '    if (r.ok) {',
      '        fprintf(stderr, "%s:%d:%d: error M4006[unwrap-failed]: 对 Ok([", f, l, c);',
      '        for (long long i = 0; i < r.v.n; i++) fprintf(stderr, "%s%lld", i ? ", " : "", r.v.d[i]);',
      '        fprintf(stderr, "]) 调用 unwrap_err()\\n");',
      '        exit(101);',
      '    }',
      '    return r.e;',
      '}',
      '',
    ] : [];
    const resVsRuntime = this.usesFsDir ? [
      '/* v1.13(ADR-024):Result[Vec[str],*] 载体 unwrap/unwrap_err(Ok 载荷 display = debugStr(vec) str 引号 + \\\\ \\" \\n \\t 转义) */',
      'static ming_vecs ming_res_vs_unwrap(ming_res_vs r, const char* f, int l, int c) {',
      '    if (!r.ok) {',
      '        fprintf(stderr, "%s:%d:%d: error M4006[unwrap-failed]: 对 Err(%.*s) 调用 unwrap()\\n", f, l, c, (int)r.e.n, r.e.p);',
      '        exit(101);',
      '    }',
      '    return r.v;',
      '}',
      '',
      'static ming_str ming_res_vs_unwrap_err(ming_res_vs r, const char* f, int l, int c) {',
      '    if (r.ok) {',
      '        fprintf(stderr, "%s:%d:%d: error M4006[unwrap-failed]: 对 Ok([", f, l, c);',
      '        for (long long i = 0; i < r.v.n; i++) {',
      '            fprintf(stderr, "%s\\"", i ? ", " : "");',
      '            const ming_str s = r.v.d[i];',
      '            for (long long j = 0; j < s.n; j++) {',
      '                unsigned char b = s.p[j];',
      '                if (b == (unsigned char)\'\\\\\') fprintf(stderr, "\\\\\\\\");',
      '                else if (b == (unsigned char)\'"\') fprintf(stderr, "\\\\\\"");',
      '                else if (b == 0x0a) fprintf(stderr, "\\\\n");',
      '                else if (b == 0x09) fprintf(stderr, "\\\\t");',
      '                else fprintf(stderr, "%c", b);',
      '            }',
      '            fprintf(stderr, "\\"");',
      '        }',
      '        fprintf(stderr, "]) 调用 unwrap_err()\\n");',
      '        exit(101);',
      '    }',
      '    return r.e;',
      '}',
      '',
    ] : [];
    // v1.12(ADR-023):fs 真实发射运行时(仅使用 fs 的程序发射;直包 C stdio,零第三方依赖)。
    // 语义对齐 interp(interp.js fs 内建 case 为单一事实):
    //   read_file  = readFileSync(path,'utf8') —— "rb" 二进制位(无 CRLF 翻译,AGENTS §9)、
    //                无上限(v0.86 语义)、BOM 原样保留;差异如实登记:非法 UTF-8 字节 C 侧
    //                原样保留(interp 解码为 U+FFFD 替换)、Err 消息尽力对齐(Node 形状)。
    //   write_file = writeFileSync(path, content, 'utf8')(覆盖;"wb" 截断写)
    //   append_file= appendFileSync(path, content, 'utf8')("ab" 追加,缺省创建)
    //   exists     = existsSync(path)(stat 判定;不存在/无权限 → false)
    //   is_dir     = statSync(path).isDirectory(),异常 → false
    const fsRuntime = this.usesFs ? [
      '/* ---- v1.12(ADR-023):fs 真实发射运行时(仅使用 fs 的程序发射;直包 C stdio)---- */',
      '#include <sys/stat.h>',
      '#include <errno.h>',
      '#ifdef _WIN32',
      '#include <direct.h>',
      '#endif',
      '',
      '/* Node fs 异常消息的路径形态(对齐 interp Err 载荷的实测契约;tests v95.9 同款:',
      '   期望值 = 同进程 Node e.message)。win32 = path.resolve 语义 + 原生反斜杠(相对',
      '   路径 getcwd 连接、. / .. 段消解、尾随分隔符剥离、盘符根保护);POSIX = 按传入',
      '   原样(Node POSIX 行为)。cwd 获取失败/绝对形态含点段 → 原样(尽力对齐,登记)。 */',
      'static ming_str ming_fs_errpath(ming_str path) {',
      '    if (path.n == 0) return path;',
      '#ifdef _WIN32',
      '    int abs = 0;',
      '    if (path.n >= 2 && path.p[1] == \':\') abs = 1;',
      '    else if (path.n >= 2 && path.p[0] == \'\\\\\' && path.p[1] == \'\\\\\') abs = 1;',
      '    else if (path.n >= 1 && (path.p[0] == \'/\' || path.p[0] == \'\\\\\')) abs = 1;',
      '    char work[2048];',
      '    size_t wn = 0;',
      '    for (size_t i = 0; i < (size_t)path.n && wn < sizeof work - 1; i++) {',
      '        work[wn++] = (path.p[i] == \'/\') ? \'\\\\\' : path.p[i];',
      '    }',
      '    work[wn] = 0;',
      '    char buf[4096];',
      '    size_t bn = 0;',
      '    if (!abs) {',
      '        char cwd[1536];',
      '        if (!_getcwd(cwd, sizeof cwd)) return path;',
      '        size_t cn = strlen(cwd);',
      '        if (cn >= sizeof buf) return path;',
      '        memcpy(buf, cwd, cn); bn = cn;',
      '    } else {',
      '        if (wn >= sizeof buf) return path;',
      '        memcpy(buf, work, wn); bn = wn; /* 绝对形态:仅分隔符归一(点段不消解,登记) */',
      '        buf[bn] = 0;',
      '        return ming_str_from_c(buf);',
      '    }',
      '    size_t i = 0;',
      '    while (i < wn) {',
      '        size_t j = i;',
      '        while (j < wn && work[j] != \'\\\\\') j++;',
      '        size_t sl = j - i;',
      '        if (sl == 1 && work[i] == \'.\') { /* 恒等段:跳过 */ }',
      '        else if (sl == 2 && work[i] == \'.\' && work[i+1] == \'.\') {',
      '            while (bn > 0 && buf[bn-1] != \'\\\\\') bn--;',
      '            if (bn > 0) bn--;',
      '            if (bn < 2) bn = 2; /* 盘符根保护(C:\\) */',
      '        }',
      '        else if (sl > 0) {',
      '            if (bn > 0 && buf[bn-1] != \'\\\\\') buf[bn++] = \'\\\\\';',
      '            if (bn + sl < sizeof buf) { memcpy(buf + bn, work + i, sl); bn += sl; } else return path;',
      '        }',
      '        i = j + 1;',
      '    }',
      '    buf[bn] = 0;',
      '    return ming_str_from_c(buf);',
      '#else',
      '    return path; /* POSIX:Node 按传入原样显示 */',
      '#endif',
      '}',
      '',
      '/* Node 风格 Err 消息尽力对齐:<ERRNAME>: <小写 strerror>, <syscall> \'<path>\'',
      '   (常见 errno 名映射 + 首字母小写;未映射 errno 回退 "ERR(<n>):" 前缀——不承诺',
      '   全表逐字,诚实登记;Err 形态恒 Result[*,str] Err) */',
      'static ming_str ming_fs_error(const char* sysc, ming_str path, int e) {',
      '    ming_str dpath = ming_fs_errpath(path);',
      '    const char* name = 0;',
      '    switch (e) {',
      '        case ENOENT: name = "ENOENT"; break;',
      '        case EACCES: name = "EACCES"; break;',
      '        case EPERM: name = "EPERM"; break;',
      '        case EISDIR: name = "EISDIR"; break;',
      '        case EEXIST: name = "EEXIST"; break;',
      '        case ENOTDIR: name = "ENOTDIR"; break;',
      '        case ENOSPC: name = "ENOSPC"; break;',
      '        case EIO: name = "EIO"; break;',
      '        case EINVAL: name = "EINVAL"; break;',
      '        case EMFILE: name = "EMFILE"; break;',
      '        case ENFILE: name = "ENFILE"; break;',
      '        case ENAMETOOLONG: name = "ENAMETOOLONG"; break;',
      '        case EBUSY: name = "EBUSY"; break;',
      '        case EROFS: name = "EROFS"; break;',
      '        default: break;',
      '    }',
      '    char d[80];',
      '    const char* desc = strerror(e);',
      '    size_t i = 0;',
      '    if (desc && desc[0]) {',
      '        d[0] = (char)((desc[0] >= \'A\' && desc[0] <= \'Z\') ? desc[0] + 32 : desc[0]);',
      '        for (i = 1; desc[i] && i < 79; i++) d[i] = desc[i];',
      '    }',
      '    d[i] = 0;',
      '    char buf[4096];',
      '    if (name) snprintf(buf, sizeof buf, "%s: %s, %s \'%.*s\'", name, d, sysc, (int)dpath.n, dpath.p);',
      '    else snprintf(buf, sizeof buf, "ERR(%d): %s, %s \'%.*s\'", e, d, sysc, (int)dpath.n, dpath.p);',
    '    return ming_str_from_c(buf);',
    '}',
    '',
    ] : [];
    // v1.12.0 联调批(ADR-023):ming_fs_read_file 是 fsRuntime 里唯一 ming_res_s 引用者,
    // 按 usesFsRead 单独门控——write_file/append_file/exists/is_dir-only 程序不虚设 read
    // 辅助(否则 ming_res_s typedef 缺失 → 产物不可编译;测试 agent RED FLAG #2,架构师修复;
    // typedef 条件 usesResS||usesFsRead 不动,非 fs 程序产物逐字节不变,v58.11 锚保持)。
    const fsRuntimeRead = this.usesFsRead ? [
    'static ming_res_s ming_fs_read_file(ming_str path) {',
      '    char* p = ming_cstr(path);',
      '    FILE* fp = fopen(p, "rb");',
      '    if (!fp) {',
      '        int e = errno;',
      '        ming_res_s r; r.ok = 0; r.v.n = 0; r.v.p = 0; r.e = ming_fs_error("open", path, e);',
      '        free(p); return r;',
      '    }',
      '    /* 全量读(缓冲倍增;无上限 —— 对齐 interp read_file v0.86 语义) */',
      '    size_t cap = 65536, n = 0;',
      '    unsigned char* buf = (unsigned char*)ming_alloc(cap + 1);',
      '    for (;;) {',
      '        if (n == cap) {',
      '            cap *= 2;',
      '            unsigned char* nb = (unsigned char*)ming_alloc(cap + 1);',
      '            if (n) memcpy(nb, buf, n);',
      '            buf = nb;',
      '        }',
      '        size_t got = fread(buf + n, 1, cap - n, fp);',
      '        n += got;',
      '        if (got == 0) break;',
      '    }',
      '    int e = ferror(fp) ? errno : 0;',
      '    fclose(fp);',
      '    free(p);',
      '    if (e) { ming_res_s r; r.ok = 0; r.v.n = 0; r.v.p = 0; r.e = ming_fs_error("read", path, e); return r; }',
      '    buf[n] = 0;',
      '    ming_res_s r; ming_str s; s.p = buf; s.n = (long long)n;',
    '    r.ok = 1; r.v = s; r.e.n = 0; r.e.p = 0;',
    '    return r;',
    '}',
    '',
    ] : [];
    const fsRuntimeRest = this.usesFs ? [
    'static ming_res ming_fs_write_file(ming_str path, ming_str content) {',
      '    char* p = ming_cstr(path);',
      '    FILE* fp = fopen(p, "wb");',
      '    if (!fp) {',
      '        int e = errno;',
      '        ming_res r; r.ok = 0; r.v = 0; r.e = ming_fs_error("open", path, e);',
      '        free(p); return r;',
      '    }',
      '    int e = 0;',
      '    size_t off = 0;',
      '    while (off < (size_t)content.n) {',
      '        size_t w = fwrite(content.p + off, 1, (size_t)content.n - off, fp);',
      '        if (w == 0) { e = errno ? errno : EIO; break; }',
      '        off += w;',
      '    }',
      '    if (fclose(fp) != 0 && !e) e = errno;',
      '    free(p);',
      '    if (e) { ming_res r; r.ok = 0; r.v = 0; r.e = ming_fs_error("write", path, e); return r; }',
      '    ming_res r; r.ok = 1; r.v = 1; r.e.n = 0; r.e.p = 0;',
      '    return r;',
      '}',
      '',
      'static ming_res ming_fs_append_file(ming_str path, ming_str content) {',
      '    char* p = ming_cstr(path);',
      '    FILE* fp = fopen(p, "ab");',
      '    if (!fp) {',
      '        int e = errno;',
      '        ming_res r; r.ok = 0; r.v = 0; r.e = ming_fs_error("open", path, e);',
      '        free(p); return r;',
      '    }',
      '    int e = 0;',
      '    size_t off = 0;',
      '    while (off < (size_t)content.n) {',
      '        size_t w = fwrite(content.p + off, 1, (size_t)content.n - off, fp);',
      '        if (w == 0) { e = errno ? errno : EIO; break; }',
      '        off += w;',
      '    }',
      '    if (fclose(fp) != 0 && !e) e = errno;',
      '    free(p);',
      '    if (e) { ming_res r; r.ok = 0; r.v = 0; r.e = ming_fs_error("write", path, e); return r; }',
      '    ming_res r; r.ok = 1; r.v = 1; r.e.n = 0; r.e.p = 0;',
      '    return r;',
      '}',
      '',
      'static long long ming_fs_exists(ming_str path) {',
      '    char* p = ming_cstr(path);',
      '    struct stat st;',
      '    long long r = (stat(p, &st) == 0) ? 1 : 0;',
      '    free(p);',
      '    return r;',
      '}',
      '',
      'static long long ming_fs_is_dir(ming_str path) {',
      '    char* p = ming_cstr(path);',
      '    struct stat st;',
      '    long long r = (stat(p, &st) == 0 && S_ISDIR(st.st_mode)) ? 1 : 0;',
      '    free(p);',
    '    return r;',
    '}',
    '',
    ] : [];
    // ---- v1.13(ADR-024)载体批运行时(四段按需,usesFsRead 先例;语义单一事实 = interp.js
    //      fs 内建 case:read_bytes 2529 / read_bytes_range 2562 / write_bytes 2608 /
    //      append_bytes 2613 / list_dir 2639 / make_dir 2650 / remove_dir 2681 /
    //      remove_dir_recursive 2685 / copy_file 2673 / rename 2677 / remove_file 2774)----
    // Err 载荷:Node 形态尽力对齐不承诺逐字(batch 4 诚实登记口径);interp 侧自产消息
    // (8MB 上限/负参/start 越界/u8 校验)为确定文本,逐字复刻。
    // Vec[u8] ≡ ming_vec 复用(元素 long long 承载字节值,ADR-024 §2.1)。
    const fsRuntimeBytesR = this.usesFsBytesR ? [
      '/* v1.13(ADR-024):read_bytes —— stat → 8MB 预检(interp 确定消息逐字)→ 全量读 → 物化 ming_vec */',
      'static ming_res_v ming_fs_read_bytes(ming_str path) {',
      '    char* p = ming_cstr(path);',
      '    struct stat st;',
      '    if (stat(p, &st) != 0) {',
      '        int e = errno;',
      '        ming_res_v r; r.ok = 0; r.v.n = 0; r.v.cap = 0; r.v.d = 0;',
      '        r.e = ming_fs_error("stat", path, e);',
      '        free(p); return r;',
      '    }',
      '    if ((long long)st.st_size > 8LL * 1024LL * 1024LL) {',
      '        /* interp: \'read_bytes:文件超过 8MB 上限(\' + st.size + \' 字节): \' + path(原样路径) */',
      '        char buf[4096];',
      '        snprintf(buf, sizeof buf, "read_bytes:文件超过 8MB 上限(%lld 字节): %.*s", (long long)st.st_size, (int)path.n, path.p);',
      '        ming_res_v r; r.ok = 0; r.v.n = 0; r.v.cap = 0; r.v.d = 0;',
      '        r.e = ming_str_from_c(buf);',
      '        free(p); return r;',
      '    }',
      '    FILE* fp = fopen(p, "rb");',
      '    free(p);',
      '    if (!fp) {',
      '        int e = errno;',
      '        ming_res_v r; r.ok = 0; r.v.n = 0; r.v.cap = 0; r.v.d = 0;',
      '        r.e = ming_fs_error("open", path, e);',
      '        return r;',
      '    }',
      '    /* 全量读(缓冲倍增;8MB 由 stat 预检 —— 对齐 interp statSync→check→readFileSync 顺序) */',
      '    size_t cap = 65536, n = 0;',
      '    unsigned char* buf = (unsigned char*)ming_alloc(cap + 1);',
      '    for (;;) {',
      '        if (n == cap) {',
      '            cap *= 2;',
      '            unsigned char* nb = (unsigned char*)ming_alloc(cap + 1);',
      '            if (n) memcpy(nb, buf, n);',
      '            buf = nb;',
      '        }',
      '        size_t got = fread(buf + n, 1, cap - n, fp);',
      '        n += got;',
      '        if (got == 0) break;',
      '    }',
      '    int e = ferror(fp) ? errno : 0;',
      '    fclose(fp);',
      '    if (e) {',
      '        ming_res_v r; r.ok = 0; r.v.n = 0; r.v.cap = 0; r.v.d = 0;',
      '        r.e = ming_fs_error("read", path, e);',
      '        free(buf); return r;',
      '    }',
      '    /* 物化 ming_vec:元素 long long 承载字节值(Vec[u8] ≡ ming_vec) */',
      '    ming_vec v; v.n = (long long)n; v.cap = (long long)(n > 4 ? n : 4);',
      '    v.d = (long long*)ming_alloc((size_t)v.cap * sizeof(long long));',
      '    for (size_t i = 0; i < n; i++) v.d[i] = (long long)buf[i];',
      '    free(buf);',
      '    ming_res_v r; r.ok = 1; r.v = v; r.e.n = 0; r.e.p = 0;',
      '    return r;',
      '}',
      '',
      '/* v1.13(ADR-024):read_bytes_range —— 边界顺序 = interp ADR-009 §2.1:负参 Err →',
      '   >8MB Err(确定消息逐字)→ len=0 Ok(空,不触盘)→ open → fstat:start >= size Err →',
      '   实际量 = min(len, size - start)(短读合法) */',
      'static ming_res_v ming_fs_read_bytes_range(ming_str path, long long start, long long len) {',
      '    ming_res_v bad; bad.ok = 0; bad.v.n = 0; bad.v.cap = 0; bad.v.d = 0; bad.e.n = 0; bad.e.p = 0;',
      '    if (start < 0 || len < 0) {',
      '        char buf[256];',
      '        snprintf(buf, sizeof buf, "read_bytes_range: start/len 不能为负: %lld/%lld", start, len);',
      '        bad.e = ming_str_from_c(buf);',
      '        return bad;',
      '    }',
      '    if (len > 8LL * 1024LL * 1024LL) {',
      '        char buf[256];',
      '        snprintf(buf, sizeof buf, "read_bytes_range: 单次读取上限 8MB(len = %lld)", len);',
      '        bad.e = ming_str_from_c(buf);',
      '        return bad;',
      '    }',
      '    if (len == 0) {',
      '        ming_res_v r; r.ok = 1; r.v.n = 0; r.v.cap = 4; r.v.d = 0; r.e.n = 0; r.e.p = 0;',
      '        return r;',
      '    }',
      '    char* p = ming_cstr(path);',
      '    FILE* fp = fopen(p, "rb");',
      '    free(p);',
      '    if (!fp) {',
      '        int e = errno;',
      '        bad.e = ming_fs_error("open", path, e);',
      '        return bad;',
      '    }',
      '    long long size = -1;',
      '    struct stat st;',
      '#ifdef _WIN32',
      '    if (fstat(_fileno(fp), &st) == 0) size = (long long)st.st_size;',
      '#else',
      '    if (fstat(fileno(fp), &st) == 0) size = (long long)st.st_size;',
      '#endif',
      '    if (size < 0) {',
      '        int e = errno; /* fstat 失败按 errno 报(尽力对齐,登记) */',
      '        fclose(fp);',
      '        bad.e = ming_fs_error("fstat", path, e);',
      '        return bad;',
      '    }',
      '    if (start >= size) {',
      '        char buf[256];',
      '        snprintf(buf, sizeof buf, "read_bytes_range: start 超出文件大小: %lld >= %lld", start, size);',
      '        fclose(fp);',
      '        bad.e = ming_str_from_c(buf);',
      '        return bad;',
      '    }',
      '    long long actual = (len < size - start) ? len : (size - start); /* 短读截断(读越文件尾合法) */',
      '    unsigned char* buf = (unsigned char*)ming_alloc((size_t)(actual > 0 ? actual : 1));',
      '    long long off = 0;',
      '#ifdef _WIN32',
      '    if (_fseeki64(fp, start, SEEK_SET) != 0) {',
      '#else',
      '    if (fseeko(fp, (off_t)start, SEEK_SET) != 0) {',
      '#endif',
      '        int e = errno;',
      '        fclose(fp);',
      '        bad.e = ming_fs_error("seek", path, e);',
      '        free(buf);',
      '        return bad;',
      '    }',
      '    while (off < actual) {',
      '        size_t got = fread(buf + off, 1, (size_t)(actual - off), fp);',
      '        if (got == 0) break; /* 文件收缩竞态:按实读截断(短读合法) */',
      '        off += (long long)got;',
      '    }',
      '    int e = ferror(fp) ? errno : 0;',
      '    fclose(fp);',
      '    if (e) {',
      '        bad.e = ming_fs_error("read", path, e);',
      '        free(buf);',
      '        return bad;',
      '    }',
      '    ming_vec v; v.n = off; v.cap = off > 4 ? off : 4;',
      '    v.d = (long long*)ming_alloc((size_t)v.cap * sizeof(long long));',
      '    for (long long i = 0; i < off; i++) v.d[i] = (long long)buf[i];',
      '    free(buf);',
      '    ming_res_v r; r.ok = 1; r.v = v; r.e.n = 0; r.e.p = 0;',
      '    return r;',
      '}',
      '',
    ] : [];
    const fsRuntimeBytesW = this.usesFsBytesW ? [
      '/* v1.13(ADR-024):write_bytes/append_bytes —— 逐元素 u8 校验(interp u8VecToFile 确定消息',
      '   逐字;检查器静态保证下为防御位)→ 8MB 上限 → 序列化字节缓冲 → "wb"/"ab" 写 */',
      'static ming_res ming_fs_write_bytes_impl(ming_str path, ming_vec data, int append) {',
      '    for (long long i = 0; i < data.n; i++) {',
      '        if (data.d[i] < 0 || data.d[i] > 255) {',
      '            char buf[128];',
      '            snprintf(buf, sizeof buf, "write_bytes:元素 #%lld 不在 u8 范围(0-255)", i);',
      '            ming_res r; r.ok = 0; r.v = 0; r.e = ming_str_from_c(buf);',
      '            return r;',
      '        }',
      '    }',
      '    if (data.n > 8LL * 1024LL * 1024LL) {',
      '        ming_res r; r.ok = 0; r.v = 0; r.e = ming_str_from_c("write_bytes:超过 8MB 单文件上限");',
      '        return r;',
      '    }',
      '    char* p = ming_cstr(path);',
      '    FILE* fp = fopen(p, append ? "ab" : "wb");',
      '    if (!fp) {',
      '        int e = errno;',
      '        ming_res r; r.ok = 0; r.v = 0; r.e = ming_fs_error("open", path, e);',
      '        free(p); return r;',
      '    }',
      '    unsigned char* buf = (unsigned char*)ming_alloc((size_t)(data.n > 0 ? data.n : 1));',
      '    for (long long i = 0; i < data.n; i++) buf[i] = (unsigned char)data.d[i];',
      '    int e = 0;',
      '    size_t off = 0;',
      '    while (off < (size_t)data.n) {',
      '        size_t w = fwrite(buf + off, 1, (size_t)data.n - off, fp);',
      '        if (w == 0) { e = errno ? errno : EIO; break; }',
      '        off += w;',
      '    }',
      '    if (fclose(fp) != 0 && !e) e = errno;',
      '    free(buf);',
      '    free(p);',
      '    if (e) { ming_res r; r.ok = 0; r.v = 0; r.e = ming_fs_error("write", path, e); return r; }',
      '    ming_res r; r.ok = 1; r.v = 1; r.e.n = 0; r.e.p = 0;',
      '    return r;',
      '}',
      '',
      'static ming_res ming_fs_write_bytes(ming_str path, ming_vec data) { return ming_fs_write_bytes_impl(path, data, 0); }',
      '',
      'static ming_res ming_fs_append_bytes(ming_str path, ming_vec data) { return ming_fs_write_bytes_impl(path, data, 1); }',
      '',
    ] : [];
    const fsRuntimeDir = this.usesFsDir ? [
      '/* v1.13(ADR-024):list_dir —— readdir 顺序物化 ming_vecs(平台目录序如实登记不承诺;',
      '   "."/".." 排除对齐 Node readdirSync);元素 ming_str(readdirSync utf8 同为 NUL 兼容字节) */',
      '#include <dirent.h>',
      '',
      'static ming_res_vs ming_fs_list_dir(ming_str path) {',
      '    char* p = ming_cstr(path);',
      '    DIR* dp = opendir(p);',
      '    if (!dp) {',
      '        int e = errno;',
      '        ming_res_vs r; r.ok = 0; r.v.n = 0; r.v.cap = 0; r.v.d = 0;',
      '        r.e = ming_fs_error("readdir", path, e);',
      '        free(p); return r;',
      '    }',
      '    long long n = 0, cap = 8;',
      '    ming_str* d = (ming_str*)ming_alloc((size_t)cap * sizeof(ming_str));',
      '    struct dirent* de;',
      '    int err = 0;',
      '    for (;;) {',
      '        errno = 0;',
      '        de = readdir(dp);',
      '        if (de == NULL) { if (errno != 0) err = errno; break; }',
      '        if (de->d_name[0] == \'.\' && (de->d_name[1] == 0 || (de->d_name[1] == \'.\' && de->d_name[2] == 0))) continue;',
      '        ming_str s = ming_str_from_c(de->d_name);',
      '        if (n == cap) {',
      '            long long nc = cap * 2;',
      '            ming_str* nd = (ming_str*)ming_alloc((size_t)nc * sizeof(ming_str));',
      '            if (n) memcpy(nd, d, (size_t)n * sizeof(ming_str));',
      '            d = nd; cap = nc;',
      '        }',
      '        d[n++] = s;',
      '    }',
      '    closedir(dp);',
      '    free(p);',
      '    if (err) {',
      '        ming_res_vs r; r.ok = 0; r.v.n = 0; r.v.cap = 0; r.v.d = 0;',
      '        r.e = ming_fs_error("readdir", path, err);',
      '        return r;',
      '    }',
      '    ming_vecs v; v.d = d; v.n = n; v.cap = cap;',
      '    ming_res_vs r; r.ok = 1; r.v = v; r.e.n = 0; r.e.p = 0;',
      '    return r;',
      '}',
      '',
    ] : [];
    const fsRuntimeMut = this.usesFsMut ? [
      '/* v1.13(ADR-024):make_dir(recursive:含父级,已存在目录容忍)/ remove_file / remove_dir',
      '   (非递归,非空 → Err)/ remove_dir_recursive(递归 + force:不存在 = Ok)/ copy_file(覆盖',
      '   已存在目标文件)/ rename(Windows 摘除已存在目标文件对齐 Node MOVEFILE_REPLACE_EXISTING)。',
      '   Err 形态尽力对齐 Node,不承诺逐字(batch 4 口径) */',
      '#include <dirent.h>',
      '#ifndef _WIN32',
      '#include <unistd.h>',
      '#endif',
      '',
      'static int ming_fs_mkdir_one(const char* dir) {',
      '#ifdef _WIN32',
      '    if (_mkdir(dir) == 0) return 0;',
      '#else',
      '    if (mkdir(dir, 0777) == 0) return 0;',
      '#endif',
      '    if (errno == EEXIST) {',
      '        struct stat st;',
      '        if (stat(dir, &st) == 0 && S_ISDIR(st.st_mode)) return 0; /* recursive:已存在目录容忍 */',
      '        return EEXIST; /* 已存在非目录:对齐 Node recursive EEXIST */',
      '    }',
      '    return errno;',
      '}',
      '',
      'static int ming_fs_mkdir_p(const char* path) {',
      '    char tmp[4096];',
      '    size_t n = strlen(path);',
      '    if (n == 0 || n >= sizeof tmp) return ENOENT;',
      '    memcpy(tmp, path, n + 1);',
      '    for (size_t i = 1; i < n; i++) {',
      '        /* v1.13 联调批(独立审查 MINOR-2):分隔符判定 = 0x2F(/);0x5C(反斜杠)仅 win32',
      '         * 计入(POSIX 上反斜杠是合法文件名字符,Node mkdirSync 同口径;Windows 双分隔符 = Node win32 口径)。 */',
      '        if (tmp[i] == 0x2F',
      '#ifdef _WIN32',
      '            || tmp[i] == 0x5C',
      '#endif',
      '        ) {',
      '            char c = tmp[i];',
      '            tmp[i] = 0;',
      '            /* 跳过空段与盘符根段("C:") */',
      '            if (tmp[0] != 0 && !(tmp[1] == \':\' && tmp[2] == 0)) {',
      '                int e = ming_fs_mkdir_one(tmp);',
      '                if (e) return e;',
      '            }',
      '            tmp[i] = c;',
      '        }',
      '    }',
      '    return ming_fs_mkdir_one(tmp);',
      '}',
      '',
      'static ming_res ming_fs_make_dir(ming_str path) {',
      '    char* p = ming_cstr(path);',
      '    int e = ming_fs_mkdir_p(p);',
      '    free(p);',
      '    if (e) { ming_res r; r.ok = 0; r.v = 0; r.e = ming_fs_error("mkdir", path, e); return r; }',
      '    ming_res r; r.ok = 1; r.v = 1; r.e.n = 0; r.e.p = 0;',
      '    return r;',
      '}',
      '',
      'static ming_res ming_fs_remove_file(ming_str path) {',
      '    char* p = ming_cstr(path);',
      '#ifdef _WIN32',
      '    int bad = _unlink(p) != 0;',
      '#else',
      '    int bad = unlink(p) != 0;',
      '#endif',
      '    int e = bad ? errno : 0;',
      '    free(p);',
      '    if (e) { ming_res r; r.ok = 0; r.v = 0; r.e = ming_fs_error("unlink", path, e); return r; }',
      '    ming_res r; r.ok = 1; r.v = 1; r.e.n = 0; r.e.p = 0;',
      '    return r;',
      '}',
      '',
      'static ming_res ming_fs_remove_dir(ming_str path) {',
      '    char* p = ming_cstr(path);',
      '#ifdef _WIN32',
      '    int bad = _rmdir(p) != 0;',
      '#else',
      '    int bad = rmdir(p) != 0;',
      '#endif',
      '    int e = bad ? errno : 0;',
      '    free(p);',
      '    if (e) { ming_res r; r.ok = 0; r.v = 0; r.e = ming_fs_error("rmdir", path, e); return r; }',
      '    ming_res r; r.ok = 1; r.v = 1; r.e.n = 0; r.e.p = 0;',
      '    return r;',
      '}',
      '',
      'static int ming_fs_rm_rf(const char* path) {',
      '    struct stat st;',
      '    if (stat(path, &st) != 0) return 0; /* force:true:不存在 = 成功(Ok) */',
      '    if (S_ISDIR(st.st_mode)) {',
      '        DIR* dp = opendir(path);',
      '        if (!dp) return errno;',
      '        int e = 0;',
      '        struct dirent* de;',
      '        while ((de = readdir(dp)) != 0) {',
      '            if (de->d_name[0] == \'.\' && (de->d_name[1] == 0 || (de->d_name[1] == \'.\' && de->d_name[2] == 0))) continue;',
      '            char child[4096];',
      '            if ((size_t)snprintf(child, sizeof child, "%s/%s", path, de->d_name) >= sizeof child) { e = ENAMETOOLONG; break; }',
      '            int r2 = ming_fs_rm_rf(child);',
      '            if (r2) { e = r2; break; }',
      '        }',
      '        closedir(dp);',
      '        if (e) return e;',
      '#ifdef _WIN32',
      '        if (_rmdir(path) != 0) return errno;',
      '#else',
      '        if (rmdir(path) != 0) return errno;',
      '#endif',
      '        return 0;',
      '    }',
      '#ifdef _WIN32',
      '    if (_unlink(path) != 0) return errno;',
      '#else',
      '    if (unlink(path) != 0) return errno;',
      '#endif',
      '    return 0;',
      '}',
      '',
      'static ming_res ming_fs_remove_dir_recursive(ming_str path) {',
      '    char* p = ming_cstr(path);',
      '    int e = ming_fs_rm_rf(p);',
      '    free(p);',
      '    if (e) { ming_res r; r.ok = 0; r.v = 0; r.e = ming_fs_error("rm", path, e); return r; }',
      '    ming_res r; r.ok = 1; r.v = 1; r.e.n = 0; r.e.p = 0;',
      '    return r;',
      '}',
      '',
      'static ming_res ming_fs_copy_file(ming_str src, ming_str dst) {',
      '    char* sp = ming_cstr(src);',
      '    FILE* in = fopen(sp, "rb");',
      '    if (!in) {',
      '        int e = errno;',
      '        ming_res r; r.ok = 0; r.v = 0; r.e = ming_fs_error("copy", src, e);',
      '        free(sp); return r;',
      '    }',
      '    char* dp = ming_cstr(dst);',
      '    FILE* out = fopen(dp, "wb"); /* 覆盖写(对齐 copyFileSync 目标已存在文件语义) */',
      '    if (!out) {',
      '        int e = errno;',
      '        ming_res r; r.ok = 0; r.v = 0; r.e = ming_fs_error("copy", dst, e);',
      '        fclose(in); free(sp); free(dp); return r;',
      '    }',
      '    int e = 0;',
      '    unsigned char chunk[65536];',
      '    size_t got;',
      '    while ((got = fread(chunk, 1, sizeof chunk, in)) > 0) {',
      '        size_t off = 0;',
      '        while (off < got) {',
      '            size_t w = fwrite(chunk + off, 1, got - off, out);',
      '            if (w == 0) { e = errno ? errno : EIO; break; }',
      '            off += w;',
      '        }',
      '        if (e) break;',
      '    }',
      '    if (!e && ferror(in)) e = errno ? errno : EIO;',
      '    if (fclose(out) != 0 && !e) e = errno;',
      '    fclose(in);',
      '    free(sp); free(dp);',
      '    if (e) { ming_res r; r.ok = 0; r.v = 0; r.e = ming_fs_error("copy", src, e); return r; }',
      '    ming_res r; r.ok = 1; r.v = 1; r.e.n = 0; r.e.p = 0;',
      '    return r;',
      '}',
      '',
      'static ming_res ming_fs_rename(ming_str src, ming_str dst) {',
      '    char* sp = ming_cstr(src);',
      '    char* dp = ming_cstr(dst);',
      '#ifdef _WIN32',
      '    /* Node Windows renameSync = MOVEFILE_REPLACE_EXISTING(覆盖已存在文件);C rename()',
      '       目标已存在时失败 → 先摘除已存在的目标文件(目标为目录不摘除 → rename 失败,',
      '       与 Node 一致;摘除+改名非原子,如实登记) */',
      '    struct stat dstst;',
      '    if (stat(dp, &dstst) == 0 && !S_ISDIR(dstst.st_mode)) _unlink(dp);',
      '#endif',
      '    int bad = rename(sp, dp) != 0;',
      '    int e = bad ? errno : 0;',
      '    free(sp); free(dp);',
      '    if (e) { ming_res r; r.ok = 0; r.v = 0; r.e = ming_fs_error("rename", src, e); return r; }',
      '    ming_res r; r.ok = 1; r.v = 1; r.e.n = 0; r.e.p = 0;',
      '    return r;',
      '}',
      '',
    ] : [];
    // v1.12.0 联调批:preamble 三段展开——...fsRuntime(公共:errpath/error)→ ...fsRuntimeRead
    // (usesFsRead 门控)→ ...fsRuntimeRest(usesFs 门控);ming_fs_error 须先于 read/rest 定义。
    // v1.12(ADR-023):授权表(逐函数自声明集;仅实际发射了检查的函数入表)+ 匹配函数 +
    // M3054 强制。裸 fs = 无界零检查零表;每函数自声明集 = interp 帧授权(b22 spec §6 定案)。
    const fsAuthTableLines = [];
    for (const { idx, pats } of this.fsAuthTables.values()) {
      const items = pats.length ? pats.map((p) => `"${cstr(p)}"`).join(', ') : '0';
      const lens = pats.length ? pats.map((p) => `(long long)(sizeof("${cstr(p)}") - 1)`).join(', ') : '0';
      fsAuthTableLines.push(`static const char* fs_auth_${idx}[] = { ${items} };`);
      fsAuthTableLines.push(`static const long long fs_auth_${idx}_len[] = { ${lens} };`);
      fsAuthTableLines.push(`static const long long fs_auth_${idx}_n = ${pats.length};`);
    }
    const fsAuthRuntime = this.fsAuthTables.size ? [
      '/* v1.12(ADR-023):fs 授权表 + 匹配 + M3054 强制(参数化 fs 函数;裸 fs 零检查零表) */',
      '/* P2-3a:词法规范化 + 三形态匹配 — 严格镜像 src/checker.js fsNormPath/fsPatternOf/fsPatternMatch',
      '   (\\ 与 / 等价、. 丢弃、.. 回退、相对保留前导 ..、根/盘符/UNC 钳制、win32 ASCII 小写折叠;',
      '   目录模式含自身;NUL/畸形 fail-closed;无文件系统 I/O;符号链接/8.3 短名不在此层): */',
      'static char* ming_fs_norm(const char* s, long long n) {',
      '    if (!s || n < 0) return 0;',
      '    for (long long i = 0; i < n; i++) if (s[i] == 0) return 0;',
      '    char* t = (char*)malloc((size_t)n + 1);',
      '    char* out = (char*)malloc((size_t)n + 4);',
      '    long long* st = (long long*)malloc((size_t)(n + 2) * sizeof(long long));',
      '    if (!t || !out || !st) { free(t); free(out); free(st); return 0; }',
      '    for (long long i = 0; i < n; i++) {',
      '        char c = s[i];',
      '        if (c == \'\\\\\') c = \'/\';',
      '#ifdef _WIN32',
      '        if (c >= \'A\' && c <= \'Z\') c = (char)(c - \'A\' + \'a\');',
      '#endif',
      '        t[i] = c;',
      '    }',
      '    t[n] = 0;',
      '    long long o = 0, ns = 0, pos = 0;',
      '    int rel = 1, lead = 0;',
      '    if (n >= 2 && t[1] == \':\' && ((t[0] >= \'a\' && t[0] <= \'z\') || (t[0] >= \'A\' && t[0] <= \'Z\'))) {',
      '        out[o++] = t[0]; out[o++] = \':\';',
      '        pos = 2;',
      '        if (pos < n && t[pos] == \'/\') {',
      '            out[o++] = \'/\'; rel = 0;',
      '            while (pos < n && t[pos] == \'/\') pos++;',
      '        }',
      '    } else if (n >= 3 && t[0] == \'/\' && t[1] == \'/\' && t[2] != \'/\') {',
      '        out[o++] = \'/\'; out[o++] = \'/\'; rel = 0; pos = 2;',
      '        int locked = 0;',
      '        while (pos < n && locked < 2) {',
      '            while (pos < n && t[pos] == \'/\') pos++;',
      '            if (pos >= n) break;',
      '            long long ss = pos;',
      '            while (pos < n && t[pos] != \'/\') pos++;',
      '            if (locked > 0) out[o++] = \'/\';',
      '            memcpy(out + o, t + ss, (size_t)(pos - ss));',
      '            o += pos - ss;',
      '            locked++;',
      '        }',
      '        while (pos < n && t[pos] == \'/\') pos++;',
      '        lead = 1;',
      '    } else if (n >= 1 && t[0] == \'/\') {',
      '        out[o++] = \'/\'; rel = 0;',
      '        while (pos < n && t[pos] == \'/\') pos++;',
      '    }',
      '    while (pos < n) {',
      '        while (pos < n && t[pos] == \'/\') pos++;',
      '        if (pos >= n) break;',
      '        long long ss = pos;',
      '        while (pos < n && t[pos] != \'/\') pos++;',
      '        long long sl = pos - ss;',
      '        if (sl == 1 && t[ss] == \'.\') continue;',
      '        if (sl == 2 && t[ss] == \'.\' && t[ss + 1] == \'.\') {',
      '            if (ns > 0) {',
      '                long long top = st[ns - 1];',
      '                long long tl = o - top;',
      '                if (!(tl == 2 && out[top] == \'.\' && out[top + 1] == \'.\')) {',
      '                    o = top; ns--;',
      '                    if (ns > 0 || lead) o--;',
      '                    continue;',
      '                }',
      '            }',
      '            if (!rel) continue;',
      '        }',
      '        if (ns > 0 || lead) out[o++] = \'/\';',
      '        st[ns++] = o;',
      '        memcpy(out + o, t + ss, (size_t)sl);',
      '        o += sl;',
      '    }',
      '    out[o] = 0;',
      '    free(t); free(st);',
      '    return out;',
      '}',
      'static long long ming_fs_base_ok(const char* b) {',
      '    if (!b || b[0] == 0) return 0;',
      '    for (const char* q = b; *q; q++) if (*q == \'*\' || *q == \'?\') return 0;',
      '    return 1;',
      '}',
      'static long long ming_fs_match(const char* p, long long pn, ming_str path) {',
      '    if (!p || pn < 0) return 0;',
      '    int kind = 0;',
      '    long long bl = pn;',
      '    if (pn >= 3 && p[pn-3] == \'/\' && p[pn-2] == \'*\' && p[pn-1] == \'*\') { kind = 1; bl = pn - 2; }',
      '    else if (pn >= 2 && p[pn-2] == \'/\' && p[pn-1] == \'*\') { kind = 2; bl = pn - 1; }',
      '    else if (pn >= 1 && p[pn-1] == \'/\') { kind = 1; bl = pn; }',
      '    char* base = ming_fs_norm(p, bl);',
      '    if (!ming_fs_base_ok(base)) { free(base); return 0; }',
      '    char* key = ming_fs_norm((const char*)path.p, path.n);',
      '    if (!key) { free(base); return 0; }',
      '    long long cl = (long long)strlen(base);',
      '    long long kl = (long long)strlen(key);',
      '    long long hit = 0;',
      '    if (kind == 0) {',
      '        hit = (cl == kl && memcmp(base, key, (size_t)cl) == 0);',
      '    } else {',
      '        int bslash = cl > 0 && base[cl-1] == \'/\';',
      '        if (kind == 1) {',
      '            if (cl == kl && memcmp(base, key, (size_t)cl) == 0) hit = 1;',
      '            else {',
      '                long long ro = -1;',
      '                if (kl > cl && memcmp(base, key, (size_t)cl) == 0) {',
      '                    if (bslash) ro = cl;',
      '                    else if (key[cl] == \'/\') ro = cl + 1;',
      '                }',
      '                if (ro >= 0) {',
      '                    hit = 1;',
      '                    long long rl = kl - ro;',
      '                    if (rl == 0) hit = 0;',
      '                    else if (rl == 2 && key[ro] == \'.\' && key[ro+1] == \'.\') hit = 0;',
      '                    else if (rl >= 3 && key[ro] == \'.\' && key[ro+1] == \'.\' && key[ro+2] == \'/\') hit = 0;',
      '                }',
      '            }',
      '        } else {',
      '            long long pl = bslash ? cl : cl + 1;',
      '            if (kl > pl && memcmp(base, key, (size_t)cl) == 0 && (bslash || key[cl] == \'/\')) {',
      '                hit = 1;',
      '                if (kl - pl == 2 && key[pl] == \'.\' && key[pl+1] == \'.\') hit = 0;',
      '                for (long long i = pl; hit && i < kl; i++) if (key[i] == \'/\') hit = 0;',
      '            }',
      '        }',
      '    }',
      '    free(base); free(key);',
      '    return hit;',
      '}',
      '',
      '/* M3054 强制:消息首行与 interp fsGate 逐字(interp.js 单一事实;C 侧只复刻首行,',
      '   AGENTS §9 panic 首行纪律;exit 101 与 M4016/M4017 同族) */',
      'static void ming_fs_authorize(const char** pats, const long long* plens, long long npats, ming_str path,',
      '                              const char* f, int l, int c, const char* fn) {',
      '    for (long long i = 0; i < npats; i++) {',
      '        if (ming_fs_match(pats[i], plens[i], path)) return;',
      '    }',
      '    fprintf(stderr, "%s:%d:%d: error M3054[fs-path-denied]: fs 路径未授权: 函数 %s 请求 \\"%.*s\\",活跃授权集 [",',
      '            f, l, c, fn, (int)path.n, path.p);',
      '    for (long long i = 0; i < npats; i++) {',
      '        fprintf(stderr, "%sfs(\\"%.*s\\")", i ? ", " : "", (int)plens[i], pats[i]);',
      '    }',
      '    fprintf(stderr, "];提示:在 with fs(...) 声明中加入覆盖该路径的模式(精确 \\"f.ext\\"/目录前缀 \\"dir/\\"/显式通配 \\"dir/**\\"/直接子项 \\"dir/*\\")\\n");',
      '    exit(101);',
      '}',
      '',
      ...fsAuthTableLines,
      ...(fsAuthTableLines.length ? [''] : []),
    ] : [];
    // v1.14(ADR-025):net 授权表(host 集 + 可选 scheme 集;仅参数化 net 函数入表)。
    // 裸 net(null)/未声明(undefined)零检查零表;表形态与 fs 同款(同集共享一表,调用点
    // 引用计数变量,零重复字面量)。
    const netAuthTableLines = [];
    for (const { idx, hosts, schemes } of this.netAuthTables.values()) {
      const hitems = hosts.length ? hosts.map((p) => `"${cstr(p)}"`).join(', ') : '0';
      netAuthTableLines.push(`static const char* net_auth_${idx}[] = { ${hitems} };`);
      netAuthTableLines.push(`static const long long net_auth_${idx}_n = ${hosts.length};`);
      if (schemes) {
        const sitems = schemes.map((p) => `"${cstr(p)}"`).join(', ');
        netAuthTableLines.push(`static const char* net_scheme_${idx}[] = { ${sitems} };`);
        netAuthTableLines.push(`static const long long net_scheme_${idx}_n = ${schemes.length};`);
      }
    }
    const netAuthRuntime = this.netAuthTables.size ? [
      '/* v1.14(ADR-025):net 授权表 + M3056 强制(参数化 net 函数;裸 net 零检查零表) */',
      '/* P2-3e:host/scheme 比较 = ASCII 大小写不敏感精确相等(interp netGate toLowerCase 对齐;',
      '   MVP 不做通配/子域) */',
      'static long long ming_net_ci_eq(const char* lit, ming_str got) {',
      '    long long n = (long long)strlen(lit);',
      '    if (n != got.n) return 0;',
      '    for (long long j = 0; j < n; j++) {',
      '        unsigned char a = (unsigned char)lit[j];',
      '        unsigned char b = (unsigned char)got.p[j];',
      '        if (a >= \'A\' && a <= \'Z\') a = (unsigned char)(a - \'A\' + \'a\');',
      '        if (b >= \'A\' && b <= \'Z\') b = (unsigned char)(b - \'A\' + \'a\');',
      '        if (a != b) return 0;',
      '    }',
      '    return 1;',
      '}',
      '',
      '/* URL host 提取严格复刻 interp urlHostOf("://"之后至首个 \'/\'、\'?\'、\'#\' 的',
      '   authority;authority 含 \'@\' userinfo → fail-closed;无 "@" 时首个 \':\' 截端口,',
      '   host 授权不看端口;无 "://"、authority 或 host 为空 = fail-closed): */',
      'static long long ming_net_url_host(ming_str url, ming_str* out) {',
      '    long long i = -1;',
      '    for (long long j = 0; j + 2 < url.n; j++) {',
      '        if (url.p[j] == \':\' && url.p[j + 1] == \'/\' && url.p[j + 2] == \'/\') { i = j; break; }',
      '    }',
      '    if (i < 0) return 0;',
      '    long long start = i + 3;',
      '    long long end = url.n;',
      '    for (long long j = start; j < url.n; j++) {',
      '        unsigned char c = url.p[j];',
      '        if (c == \'/\' || c == \'?\' || c == \'#\') { end = j; break; }',
      '    }',
      '    long long cp = -1;',
      '    for (long long j = start; j < end; j++) {',
      '        if (url.p[j] == \'@\') return 0; /* userinfo fail-closed(urlHostOf 同口径) */',
      '        if (url.p[j] == \':\' && cp < 0) cp = j;',
      '    }',
      '    long long he = cp < 0 ? end : cp;',
      '    if (he <= start) return 0;',
      '    out->p = url.p + start;',
      '    out->n = he - start;',
      '    return 1;',
      '}',
      '',
      '/* URL scheme 提取(urlSchemeOf 镜像):"://"之前全段(host 提取成功后恒可提取) */',
      'static ming_str ming_net_url_scheme(ming_str url) {',
      '    ming_str s; s.p = url.p; s.n = 0;',
      '    for (long long j = 0; j + 2 < url.n; j++) {',
      '        if (url.p[j] == \':\' && url.p[j + 1] == \'/\' && url.p[j + 2] == \'/\') { s.n = j; break; }',
      '    }',
      '    return s;',
      '}',
      '',
      '/* M3056 强制:消息首行与 interp netGate 逐字(interp.js 单一事实;C 侧只复刻首行,',
      '   AGENTS §9 首行纪律;exit 101 与 M3054 同族)。门在连接前——本函数不发起任何网络',
      '   请求;host/scheme 匹配 = 授权集内 ASCII 大小写不敏感精确相等(P2-3e,interp',
      '   netGate 同口径;MVP 不做通配/子域);scheme 检查仅当声明 scheme 键(schemes != 0),',
      '   未声明 = 任意 scheme 放行(零破坏锚口径)。 */',
      'static void ming_net_authorize(const char** hosts, long long nhosts, const char** schemes, long long nschemes,',
      '                               ming_str url, const char* f, int l, int c, const char* fn) {',
      '    ming_str h;',
      '    if (!ming_net_url_host(url, &h)) {',
      '        fprintf(stderr, "%s:%d:%d: error M3056[net-host-denied]: net host 解析失败: 函数 %s 请求 URL \\"%.*s\\"(fail-closed),活跃授权集 [",',
      '                f, l, c, fn, (int)url.n, url.p);',
      '        for (long long i = 0; i < nhosts; i++) { fprintf(stderr, "%snet(host = \\"%s\\")", i ? ", " : "", hosts[i]); }',
      '        fprintf(stderr, "];提示:URL 须形如 scheme://host/...,在 with net(host = \\"...\\") 声明中加入该 host\\n");',
      '        exit(101);',
      '    }',
      '    long long hit = 0;',
      '    for (long long i = 0; i < nhosts; i++) {',
      '        if (ming_net_ci_eq(hosts[i], h)) { hit = 1; break; }',
      '    }',
      '    if (!hit) {',
      '        fprintf(stderr, "%s:%d:%d: error M3056[net-host-denied]: net host 未授权: 函数 %s 请求 host \\"%.*s\\"(URL \\"%.*s\\"),活跃授权集 [",',
      '                f, l, c, fn, (int)h.n, h.p, (int)url.n, url.p);',
      '        for (long long i = 0; i < nhosts; i++) { fprintf(stderr, "%snet(host = \\"%s\\")", i ? ", " : "", hosts[i]); }',
      '        fprintf(stderr, "]");',
      '        if (nschemes > 0) {',
      '            ming_str s = ming_net_url_scheme(url);',
      '            fprintf(stderr, ",请求 scheme \\"%.*s\\",活跃 scheme 授权集 [", (int)s.n, s.p);',
      '            for (long long i = 0; i < nschemes; i++) { fprintf(stderr, "%snet(scheme = \\"%s\\")", i ? ", " : "", schemes[i]); }',
      '            fprintf(stderr, "]");',
      '        }',
      '        fprintf(stderr, ";提示:在 with net(host = \\"...\\") 声明中加入该 host\\n");',
      '        exit(101);',
      '    }',
      '    if (nschemes > 0) {',
      '        ming_str s = ming_net_url_scheme(url);',
      '        long long shok = 0;',
      '        for (long long i = 0; i < nschemes; i++) {',
      '            if (ming_net_ci_eq(schemes[i], s)) { shok = 1; break; }',
      '        }',
      '        if (!shok) {',
      '            fprintf(stderr, "%s:%d:%d: error M3056[net-host-denied]: net scheme 未授权: 函数 %s 请求 URL \\"%.*s\\",活跃授权集 [",',
      '                    f, l, c, fn, (int)url.n, url.p);',
      '            for (long long i = 0; i < nhosts; i++) { fprintf(stderr, "%snet(host = \\"%s\\")", i ? ", " : "", hosts[i]); }',
      '            fprintf(stderr, "],请求 scheme \\"%.*s\\",活跃 scheme 授权集 [", (int)s.n, s.p);',
      '            for (long long i = 0; i < nschemes; i++) { fprintf(stderr, "%snet(scheme = \\"%s\\")", i ? ", " : "", schemes[i]); }',
      '            fprintf(stderr, "];提示:在 with net(scheme = \\"...\\") 声明中加入该 scheme(不声明 scheme 键 = 任意 scheme 授权)\\n");',
      '            exit(101);',
      '        }',
      '    }',
      '}',
      '',
      ...netAuthTableLines,
      ...(netAuthTableLines.length ? [''] : []),
    ] : [];
    // v1.14(ADR-025):net 真实发射运行时(仅使用 net 的程序发射;http:// 明文 HTTP/1.1 GET)。
    // 语义对齐 interp httpOpts(单内建 http_get):8MB 上限(超限 → Err,ADR-025 §2.3 裁决;
    // interp fetch 截断——引擎能力差如实登记)、35s 收发超时(消息"请求超时(35s): <url>"与
    // interp 逐字;SO_RCVTIMEO/SO_SNDTIMEO,connect 阻塞容忍——登记)、https → Err 具名
    // (C 腿无 TLS)、无代理(interp 经 Node fetch 吃环境代理变量——差异登记)、无重定向跟随
    // (3xx body 原样 Ok;树/VM fetch 自动跟随——差异登记)。winsock2/ws2tcpip 已在 preamble
    // (windows.h 之前)条件发射;此处仅 POSIX 侧头文件。
    const netRuntime = this.usesNet ? [
      '/* ---- v1.14(ADR-025):net 真实发射运行时(仅使用 net 的程序发射)---- */',
      '#include <errno.h>',
      '#ifndef _WIN32',
      '#include <sys/socket.h>',
      '#include <sys/time.h>',
      '#include <netdb.h>',
      '#include <netinet/in.h>',
      '#include <unistd.h>',
      '#endif',
      '',
      '/* P2-3e:URL scheme 比较 ASCII 大小写不敏感(interp urlSchemeOf + netGate 同口径) */',
      'static int ming_net_scheme_is(const char* u, size_t n, const char* lit) {',
      '    size_t ln = strlen(lit);',
      '    if (n != ln) return 0;',
      '    for (size_t i = 0; i < n; i++) {',
      '        unsigned char c = (unsigned char)u[i];',
      '        if (c >= \'A\' && c <= \'Z\') c = (unsigned char)(c - \'A\' + \'a\');',
      '        if (c != (unsigned char)lit[i]) return 0;',
      '    }',
      '    return 1;',
      '}',
      '',
      '#ifdef _WIN32',
      'static int ming_net_wsa_ready = 0;',
      'static int ming_net_wsa(void) {',
      '    WSADATA d;',
      '    if (ming_net_wsa_ready) return 0;',
      '    if (WSAStartup(MAKEWORD(2, 2), &d) != 0) return -1;',
      '    ming_net_wsa_ready = 1;',
      '    return 0;',
      '}',
      '#endif',
      '',
      'static void ming_net_close(int fd) {',
      '#ifdef _WIN32',
      '    closesocket(fd);',
      '#else',
      '    close(fd);',
      '#endif',
      '}',
      '',
      '/* Result[(i64, Untrusted[str]),*] 载体助手(M4006 消息与 interp 同族:Err 载荷原样;',
      '   unwrap_err 的 Ok 载荷 display = debugStr(tuple) "(status, \\"body\\")" 形态,',
      '   str 段 \\\\ \\" \\n \\t 转义同 ming_res_vs_unwrap_err) */',
      'static ming_res_hs ming_res_hs_ok(long long status, ming_str body) { ming_res_hs r; r.ok = 1; r.status = status; r.body = body; r.e.n = 0; r.e.p = 0; return r; }',
      'static ming_res_hs ming_res_hs_err(ming_str e) { ming_res_hs r; r.ok = 0; r.status = 0; r.body.n = 0; r.body.p = 0; r.e = e; return r; }',
      '',
      'static ming_hs ming_res_hs_unwrap(ming_res_hs r, const char* f, int l, int c) {',
      '    if (!r.ok) {',
      '        fprintf(stderr, "%s:%d:%d: error M4006[unwrap-failed]: 对 Err(%.*s) 调用 unwrap()\\n", f, l, c, (int)r.e.n, r.e.p);',
      '        exit(101);',
      '    }',
      '    ming_hs h; h.status = r.status; h.body = r.body;',
      '    return h;',
      '}',
      '',
      'static ming_str ming_res_hs_unwrap_err(ming_res_hs r, const char* f, int l, int c) {',
      '    if (r.ok) {',
      '        fprintf(stderr, "%s:%d:%d: error M4006[unwrap-failed]: 对 Ok((%lld, \\"", f, l, c, r.status);',
      '        for (long long j = 0; j < r.body.n; j++) {',
      '            unsigned char b = r.body.p[j];',
      '            if (b == (unsigned char)\'\\\\\') fprintf(stderr, "\\\\\\\\");',
      '            else if (b == (unsigned char)\'"\') fprintf(stderr, "\\\\\\"");',
      '            else if (b == 0x0a) fprintf(stderr, "\\\\n");',
      '            else if (b == 0x09) fprintf(stderr, "\\\\t");',
      '            else fprintf(stderr, "%c", b);',
      '        }',
      '        fprintf(stderr, "\\")) 调用 unwrap_err()\\n");',
      '        exit(101);',
      '    }',
      '    return r.e;',
      '}',
      '',
      '/* net.http_get:http:// 明文 GET(连接失败/解析失败/畸形响应 → Err 具名,不 panic;',
      '   求值序 = authorize(调用点前置)→ 本函数;响应解析 = 状态行取 code(< 100 → Err)',
      '   → "\\r\\n\\r\\n" 切 body;Connection: close 读至 EOF) */',
      'static ming_res_hs ming_net_get(ming_str url) {',
      '    char* u = ming_cstr(url);',
      '    /* v1.14 联调批(独立审查 M-3):URL 含 CR/LF/NUL → Err 具名——CR/LF 曾被原样内插进请求行/头(header 注入面;tree/VM 的 Node fetch 剥除后继续 = 两引擎分歧),NUL 曾经 ming_cstr 截断 host;拒绝方向对齐 interp 的 fail 侧且零注入面;authorize 已用全串,本检查在其后、socket 前。 */',
      '    for (size_t ci = 0; ci < url.n; ci++) {',
      '        unsigned char cc2 = (unsigned char)url.p[ci];',
      '        if (cc2 == 0x0D || cc2 == 0x0A || cc2 == 0) {',
      '            char ebuf[4096];',
      '            snprintf(ebuf, sizeof ebuf, "net.http_get: URL 含控制字符(CR/LF/NUL;C 腿拒绝,tree/VM 剥除或 Err,登记分歧,ADR-025)");',
      '            return ming_res_hs_err(ming_str_from_c(ebuf));',
      '        }',
      '    }',
      '    char* sep = strstr(u, "://");',
      '    size_t schen = sep ? (size_t)(sep - u) : 0;',
      '    if (ming_net_scheme_is(u, schen, "https")) {',
      '        char ebuf[4096];',
      '        snprintf(ebuf, sizeof ebuf, "net.http_get: C 腿无 TLS;https 用 tree/VM 引擎或改 http 明文: %.*s", (int)url.n, url.p);',
      '        free(u);',
      '        return ming_res_hs_err(ming_str_from_c(ebuf));',
      '    }',
      '    if (sep && !ming_net_scheme_is(u, schen, "http")) {',
      '        char ebuf[4096];',
      '        snprintf(ebuf, sizeof ebuf, "net.http_get: C 腿仅支持 http:// 明文(MVP): %.*s", (int)schen, u);',
      '        free(u);',
      '        return ming_res_hs_err(ming_str_from_c(ebuf));',
      '    }',
      '    /* host 提取(urlHostOf 镜像):解析失败 → Err(fail-closed;参数化集已在调用点',
      '       ming_net_authorize 前置位 M3056 具名 panic,本 Err 仅裸 net 可达) */',
      '    if (!sep) {',
      '        char ebuf[4096];',
      '        snprintf(ebuf, sizeof ebuf, "net.http_get: URL 解析失败(fail-closed): %.*s", (int)url.n, url.p);',
      '        free(u);',
      '        return ming_res_hs_err(ming_str_from_c(ebuf));',
      '    }',
      '    char* host = sep + 3;',
      '    size_t hlen = strcspn(host, "/?:");',
      '    if (hlen == 0) {',
      '        char ebuf[4096];',
      '        snprintf(ebuf, sizeof ebuf, "net.http_get: URL 解析失败(fail-closed): %.*s", (int)url.n, url.p);',
      '        free(u);',
      '        return ming_res_hs_err(ming_str_from_c(ebuf));',
      '    }',
      '    char term = host[hlen];',
      '    long long port = 80;',
      '    int hasport = 0;',
      '    char* tailsrc = host + hlen; /* path/query 尾段起点(host NUL 化前快照) */',
      '    if (term == \':\') {',
      '        char* ps = host + hlen + 1;',
      '        long long pv = 0;',
      '        int dn = 0;',
      '        int bad = 0;',
      '        /* v1.14 联调批(独立审查 n-4):dn <= 5 提前停——防超长端口串的 long long 溢出 UB;6 位起必 > 65535 = bad。 */',
      '        while (dn <= 5 && *ps >= \'0\' && *ps <= \'9\') { pv = pv * 10 + (long long)(*ps - \'0\'); dn++; ps++; }',
      '        if (dn > 5) bad = 1;',
      '        if (!(*ps == 0 || *ps == \'/\' || *ps == \'?\')) bad = 1; /* 端口段非数字残尾 */',
      '        if (dn > 0 && pv > 65535) bad = 1;',
      '        if (bad) {',
      '            char ebuf[4096];',
      '            snprintf(ebuf, sizeof ebuf, "net.http_get: URL 端口解析失败: %.*s", (int)url.n, url.p);',
      '            free(u);',
      '            return ming_res_hs_err(ming_str_from_c(ebuf));',
      '        }',
      '        if (dn > 0) { port = pv; hasport = 1; } /* dn == 0 = 空端口段(默认 80,Node 同口径) */',
      '        tailsrc = ps;',
      '    }',
      '    char* tail = (char*)ming_alloc(strlen(tailsrc) + 1); /* path/query 段快照 */',
      '    memcpy(tail, tailsrc, strlen(tailsrc) + 1);',
      '    host[hlen] = 0; /* host 串 NUL 终结(尾段已快照) */',
      "    int pslash = (tail[0] == '/') ? 1 : 0; /* 请求行目标已以 '/' 开头 */",
      '    char* path = pslash ? tail + 1 : tail;',
      '    char hosthdr[1024];',
      '    if (hasport) snprintf(hosthdr, sizeof hosthdr, "%s:%lld", host, port);',
      '    else snprintf(hosthdr, sizeof hosthdr, "%s", host);',
      '#ifdef _WIN32',
      '    if (ming_net_wsa() != 0) {',
      '        free(u);',
      '        return ming_res_hs_err(ming_str_from_c("net.http_get: winsock 初始化失败"));',
      '    }',
      '#endif',
      '    char portstr[16];',
      '    snprintf(portstr, sizeof portstr, "%lld", port);',
      '    struct addrinfo hints;',
      '    struct addrinfo* ai = 0;',
      '    memset(&hints, 0, sizeof hints);',
      '    hints.ai_family = AF_UNSPEC;',
      '    hints.ai_socktype = SOCK_STREAM;',
      '    if (getaddrinfo(host, portstr, &hints, &ai) != 0 || !ai) {',
      '        char ebuf[4096];',
      '        snprintf(ebuf, sizeof ebuf, "net.http_get: 地址解析失败: %.*s", (int)url.n, url.p);',
      '        free(u);',
      '        return ming_res_hs_err(ming_str_from_c(ebuf));',
      '    }',
      '    int fd = -1;',
      '    for (struct addrinfo* p = ai; p; p = p->ai_next) {',
      '        int cfd = (int)socket(p->ai_family, p->ai_socktype, p->ai_protocol);',
      '        if (cfd < 0) continue;',
      '        if (connect(cfd, p->ai_addr, (int)p->ai_addrlen) == 0) { fd = cfd; break; }',
      '        ming_net_close(cfd);',
      '    }',
      '    freeaddrinfo(ai);',
      '    if (fd < 0) {',
      '        char ebuf[4096];',
      '        snprintf(ebuf, sizeof ebuf, "net.http_get: 连接失败: %.*s", (int)url.n, url.p);',
      '        free(u);',
      '        return ming_res_hs_err(ming_str_from_c(ebuf));',
      '    }',
      '    /* 35s 收发超时(connect 阻塞容忍——超时仅覆盖数据面,ADR-025 §2.3 登记) */',
      '#ifdef _WIN32',
      '    { DWORD tmo = 35000;',
      '        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, (const char*)&tmo, sizeof tmo);',
      '        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, (const char*)&tmo, sizeof tmo);',
      '    }',
      '#else',
      '    { struct timeval tv; tv.tv_sec = 35; tv.tv_usec = 0;',
      '        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, (const char*)&tv, sizeof tv);',
      '        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, (const char*)&tv, sizeof tv);',
      '    }',
      '#endif',
      '    /* HTTP/1.1 请求(path = URL host 段之后;目标恒以 "/" 开头——tail 以 \'/\' 起',
      '       时 path 取其后,以 \'?\' 起时目标 = "/" + "?query",空 tail = "/"(根)) */',
      '    size_t reqlen = strlen(path) + strlen(hosthdr) + 64;',
      '    char* req = (char*)ming_alloc(reqlen + 1);',
      '    snprintf(req, reqlen + 1, "GET /%s HTTP/1.1\\r\\nHost: %s\\r\\nConnection: close\\r\\n\\r\\n", path, hosthdr);',
      '    free(tail);',
      '    size_t tosend = strlen(req);',
      '    size_t sent = 0;',
      '    while (sent < tosend) {',
      '        size_t chunk = tosend - sent;',
      '        if (chunk > 65536) chunk = 65536;',
      '        int w = send(fd, req + sent, (int)chunk, 0);',
      '        if (w <= 0) {',
      '            int terr = 0;',
      '#ifdef _WIN32',
      '            terr = (WSAGetLastError() == WSAETIMEDOUT) ? 1 : 0;',
      '#else',
      '            terr = (errno == EAGAIN || errno == EWOULDBLOCK) ? 1 : 0;',
      '#endif',
      '            ming_net_close(fd);',
      '            free(req);',
      '            char ebuf[4096];',
      '            /* v1.14 联调批(独立审查 B-1):三元共享格式串曾让非超时支 %s 吃到 (int)url.n 当 char* 解引用 = UB/SIGSEGV;拆两支,格式/实参逐位配对。 */',
      '            if (terr) snprintf(ebuf, sizeof ebuf, "请求超时(35s): %.*s", (int)url.n, url.p);',
      '            else snprintf(ebuf, sizeof ebuf, "net.http_get: 请求发送失败: %.*s", (int)url.n, url.p);',
      '            free(u);',
      '            return ming_res_hs_err(ming_str_from_c(ebuf));',
      '        }',
      '        sent += (size_t)w;',
      '    }',
      '    free(req);',
      '    /* 响应读至 EOF(Connection: close);8MB 上限(> 8MB → Err,ADR-025 §2.3 裁决;',
      '       interp 截断——差异登记) */',
      '    const long long NETCAP = 8LL * 1024LL * 1024LL;',
      '    size_t cap = 65536, n = 0;',
      '    unsigned char* buf = (unsigned char*)ming_alloc(cap + 1);',
      '    int rerr = 0; /* 0=ok 1=超时 2=错误 */',
      '    for (;;) {',
      '        if (n == cap) {',
      '            size_t nc;',
      '            if ((long long)n >= NETCAP) nc = (size_t)NETCAP + 1; /* 8MB 满:再留 1 字节余量判超出 */',
      '            else { nc = cap * 2; if (nc > (size_t)NETCAP) nc = (size_t)NETCAP; }',
      '            unsigned char* nb = (unsigned char*)ming_alloc(nc + 1);',
      '            if (n) memcpy(nb, buf, n);',
      '            buf = nb;',
      '            cap = nc;',
      '        }',
      '        int r = recv(fd, (char*)buf + n, (int)(cap - n), 0);',
      '        if (r == 0) break; /* EOF */',
      '        if (r < 0) {',
      '            int terr = 0;',
      '#ifdef _WIN32',
      '            terr = (WSAGetLastError() == WSAETIMEDOUT) ? 1 : 0;',
      '#else',
      '            terr = (errno == EAGAIN || errno == EWOULDBLOCK) ? 1 : 0;',
      '#endif',
      '            rerr = terr ? 1 : 2;',
      '            break;',
      '        }',
      '        n += (size_t)r;',
      '        if ((long long)n > NETCAP) break; /* 超 8MB:停止读取(Err) */',
      '    }',
      '    ming_net_close(fd);',
      '    if (rerr == 1) {',
      '        char ebuf[4096];',
      '        snprintf(ebuf, sizeof ebuf, "请求超时(35s): %.*s", (int)url.n, url.p); /* 与 interp httpOpts 超时消息逐字 */',
      '        free(buf);',
      '        free(u);',
      '        return ming_res_hs_err(ming_str_from_c(ebuf));',
      '    }',
      '    if (rerr == 2) {',
      '        char ebuf[4096];',
      '        snprintf(ebuf, sizeof ebuf, "net.http_get: 接收失败: %.*s", (int)url.n, url.p);',
      '        free(buf);',
      '        free(u);',
      '        return ming_res_hs_err(ming_str_from_c(ebuf));',
      '    }',
      '    if ((long long)n > NETCAP) {',
      '        char ebuf[4096];',
      '        snprintf(ebuf, sizeof ebuf, "net.http_get: 响应超过 8MB 上限(%lld 字节)", (long long)n);',
      '        free(buf);',
      '        free(u);',
      '        return ming_res_hs_err(ming_str_from_c(ebuf));',
      '    }',
      '    buf[n] = 0;',
      '    if (n < 12 || memcmp(buf, "HTTP/", 5) != 0) {',
      '        char ebuf[4096];',
      '        snprintf(ebuf, sizeof ebuf, "net.http_get: HTTP 响应解析失败(状态行): %.*s", (int)url.n, url.p);',
      '        free(buf);',
      '        free(u);',
      '        return ming_res_hs_err(ming_str_from_c(ebuf));',
      '    }',
      '    char* sp = (char*)memchr(buf, \' \', (size_t)n);',
      '    if (!sp) {',
      '        char ebuf[4096];',
      '        snprintf(ebuf, sizeof ebuf, "net.http_get: HTTP 响应解析失败(状态行): %.*s", (int)url.n, url.p);',
      '        free(buf);',
      '        free(u);',
      '        return ming_res_hs_err(ming_str_from_c(ebuf));',
      '    }',
      '    long long code = 0;',
      '    int dg = 0;',
      '    char* q = sp + 1;',
      '    while (*q >= \'0\' && *q <= \'9\' && dg < 3) { code = code * 10 + (long long)(*q - \'0\'); dg++; q++; }',
      '    if (dg != 3 || code < 100) {',
      '        char ebuf[4096];',
      '        snprintf(ebuf, sizeof ebuf, "net.http_get: HTTP 响应解析失败(状态码): %.*s", (int)url.n, url.p);',
      '        free(buf);',
      '        free(u);',
      '        return ming_res_hs_err(ming_str_from_c(ebuf));',
      '    }',
      '    long long sep4 = -1;',
      '    for (long long i = 0; i + 3 < (long long)n; i++) {',
      '        if (buf[i] == 0x0d && buf[i + 1] == 0x0a && buf[i + 2] == 0x0d && buf[i + 3] == 0x0a) { sep4 = i; break; }',
      '    }',
      '    if (sep4 < 0) {',
      '        char ebuf[4096];',
      '        snprintf(ebuf, sizeof ebuf, "net.http_get: HTTP 响应解析失败(缺头部结束): %.*s", (int)url.n, url.p);',
      '        free(buf);',
      '        free(u);',
      '        return ming_res_hs_err(ming_str_from_c(ebuf));',
      '    }',
      '    long long bodylen = (long long)n - (sep4 + 4);',
      '    unsigned char* bp = (unsigned char*)ming_alloc((size_t)bodylen + 1);',
      '    if (bodylen > 0) memcpy(bp, buf + sep4 + 4, (size_t)bodylen);',
      '    bp[bodylen] = 0;',
      '    free(buf);',
      '    free(u);',
      '    ming_str bs; bs.p = bp; bs.n = bodylen;',
      '    return ming_res_hs_ok(code, bs);',
      '}',
      '',
    ] : [];
    // P4-A1b:str 扩展方法运行时(按需发射;非相关程序 C 产物逐字节不变)
    const strExtRuntime = [
      ...(this.usesStrSplit ? [
        '/* P4-A1b:str.split(仅非空字面量分隔符)——按 UTF-8 字节精确匹配(JS split 非空分隔符语义) */',
        'static ming_vecs ming_str_split(ming_str a, ming_str sep) {',
        '    ming_vecs out = ming_vecs_lit(0, 0);',
        '    if (sep.n <= 0) return out;',
        '    long long start = 0, i = 0;',
        '    while (i + sep.n <= a.n) {',
        '        long long j = 0;',
        '        while (j < sep.n && a.p[i + j] == sep.p[j]) j++;',
        '        if (j == sep.n) {',
        '            ming_str piece; piece.p = a.p + start; piece.n = i - start;',
        '            ming_vecs_push(&out, piece);',
        '            i += sep.n; start = i;',
        '        } else i++;',
        '    }',
        '    ming_str tail; tail.p = a.p + start; tail.n = a.n - start;',
        '    ming_vecs_push(&out, tail);',
        '    return out;',
        '}',
        '',
      ] : []),
      ...(this.usesStrChars ? [
        '/* P4-A1b:str.chars()——UTF-8 码点切分(与 interp [...s] 对齐) */',
        'static ming_vecs ming_str_chars_vec(ming_str s) {',
        '    ming_vecs out = ming_vecs_lit(0, 0);',
        '    long long i = 0;',
        '    while (i < s.n) {',
        '        unsigned char b = s.p[i];',
        '        long long cl = (b < 0x80) ? 1 : ((b & 0xE0) == 0xC0) ? 2 : ((b & 0xF0) == 0xE0) ? 3 : 4;',
        '        if (i + cl > s.n) cl = s.n - i;',
        '        ming_str c; c.p = s.p + i; c.n = cl;',
        '        ming_vecs_push(&out, c);',
        '        i += cl;',
        '    }',
        '    return out;',
        '}',
        '',
      ] : []),
      ...(this.usesParseI64 ? [
        '/* P4-A1b:str.parse_i64()——JS trim + /^[+-]?\d+$/ + BigInt i64 范围(Result[i64,str] ming_res) */',
        'static ming_str ming_str_parse_msg(const char* pre, long long plen, ming_str t, const char* suf, long long slen) {',
        '    unsigned char* d = (unsigned char*)ming_alloc((size_t)(plen + t.n + slen));',
        '    long long w = 0;',
        '    if (plen) { memcpy(d + w, pre, (size_t)plen); w += plen; }',
        '    if (t.n) { memcpy(d + w, t.p, (size_t)t.n); w += t.n; }',
        '    if (slen) memcpy(d + w, suf, (size_t)slen);',
        '    ming_str s; s.p = d; s.n = plen + t.n + slen; return s;',
        '}',
        '',
        'static long long ming_str_parse_ws(const unsigned char* p, long long n, long long i) {',
        '    long long w = ming_is_js_ws(p, n, i);',
        '    if (w) return w;',
        '    if (p[i] == 0xe3 && i + 2 < n && p[i + 1] == 0x80 && p[i + 2] == 0x80) return 3; /* U+3000 */',
        '    return 0;',
        '}',
        '',
        'static ming_str ming_str_parse_trim(ming_str a) {',
        '    long long s = 0, e = a.n;',
        '    while (s < e) { long long w = ming_str_parse_ws(a.p, a.n, s); if (!w) break; s += w; }',
        '    while (e > s) { long long w = 0;',
        '        for (long long b = e - 1; b >= s && b >= e - 4; b--) {',
        '            long long r = ming_str_parse_ws(a.p, a.n, b);',
        '            if (r && b + r == e) { w = r; break; }',
        '        }',
        '        if (!w) break; e -= w;',
        '    }',
        '    ming_str r; r.p = a.p + s; r.n = e - s; return r;',
        '}',
        '',
        'static ming_res ming_str_parse_i64(ming_str a) {',
        '    ming_str t = ming_str_parse_trim(a);',
        '    long long i = 0;',
        '    int neg = 0;',
        '    if (i < t.n && (t.p[i] == 43 || t.p[i] == 45)) { neg = t.p[i] == 45; i++; }',
        '    long long d0 = i;',
        '    int bad = 1;',
        '    if (i < t.n) { bad = 0; for (long long j = i; j < t.n; j++) { if (t.p[j] < 48 || t.p[j] > 57) { bad = 1; break; } } }',
        '    if (bad) {',
        '        static const char pre[] = "不是有效的整数: \\"";',
        '        static const char suf[] = "\\"";',
        '        return ming_res_err(ming_str_parse_msg(pre, (long long)(sizeof pre - 1), t, suf, (long long)(sizeof suf - 1)));',
        '    }',
        '    unsigned long long lim = neg ? 9223372036854775808ULL : 9223372036854775807ULL;',
        '    unsigned long long v = 0;',
        '    int over = 0;',
        '    for (long long j = d0; j < t.n; j++) {',
        '        unsigned long long d = (unsigned long long)(t.p[j] - 48);',
        '        if (v > (lim - d) / 10ULL) { over = 1; break; }',
        '        v = v * 10ULL + d;',
        '    }',
        '    if (over) {',
        '        static const char pre[] = "超出 i64 范围: ";',
        '        return ming_res_err(ming_str_parse_msg(pre, (long long)(sizeof pre - 1), t, "", 0));',
        '    }',
        '    long long out;',
        '    if (neg) out = (v == 9223372036854775808ULL) ? (-9223372036854775807LL - 1LL) : -(long long)v;',
        '    else out = (long long)v;',
        '    return ming_res_ok(out);',
        '}',
        '',
      ] : []),
    ];
    const parts = [
      '/* 由 ming cc 生成(Ming C 后端 C2)— 请勿手改 */',
      '#include <stdio.h>',
      '#include <stdlib.h>',
      '#include <string.h>',
      '#include <limits.h>',
      '#include <math.h>',
      '#ifdef _WIN32',
      '#include <io.h>',
      '#include <fcntl.h>',
      // v1.14(ADR-025):net 程序 winsock2 须先于 windows.h(否则 windows.h 先拉入
      // winsock.h,再含 winsock2 触发 #warning/工具链差异);非 net 程序 preamble 逐字节不变。
      ...(this.usesNet ? ['#include <winsock2.h>', '#include <ws2tcpip.h>'] : []),
      '#include <windows.h>',
      '#else',
      '#include <dlfcn.h>',
      '#endif',
      '',
      '/* ---- Ming C 运行时(C2:str + Vec[i64];分配不回收,与 wasm 线性内存同策略)---- */',
      'typedef struct { const unsigned char* p; long long n; } ming_str;',
      'typedef struct { long long* d; long long n; long long cap; } ming_vec;',
      'typedef struct { const unsigned char* k; long long kn; long long v; } ming_kv;',
      'typedef struct { ming_kv* d; long long n; long long cap; } ming_map;',
      'typedef struct { long long some; long long v; } ming_opt;',
      'typedef struct { long long ok; long long v; ming_str e; } ming_res;',
      // v1.12(ADR-023):Result[str,*] 载体(v = Ok 的 str 载荷;e = Err 载荷)——按需发射,
      // 非 rstr 程序 C 产物逐字节不变(既有 ming_res 零改动,零校准锚;usesFsRead = read_file
      // 的 C 实现签名用 ming_res_s,同锁)
      ...((this.usesResS || this.usesFsRead) ? ['typedef struct { long long ok; ming_str v; ming_str e; } ming_res_s;', ''] : []),
      // v1.13(ADR-024):载体批类型按需发射(usesFsRead 先例)——Vec[str] ming_vecs /
      // Result 的 Vec 载体变体 ming_res_v(Result[Untrusted[Vec[u8]],*] 擦除 ≡ Vec[u8])/
      // ming_res_vs(Result[Vec[Untrusted[str]],*] 擦除 ≡ Vec[str])。非载体批 fs 程序与
      // 全部非 fs 程序产物逐字节不变(v58.11 非 fs 指纹锚 / batch 4 零校准锚不动)。
      ...((this.usesFsDir || this.usesVecStr) ? ['typedef struct { ming_str* d; long long n; long long cap; } ming_vecs;', ''] : []),
      ...((this.usesOptStr) ? ['typedef struct { long long some; ming_str v; } ming_opts;', ''] : []),
      ...((this.usesFsBytesR) ? ['typedef struct { long long ok; ming_vec v; ming_str e; } ming_res_v;', ''] : []),
      ...((this.usesFsDir) ? ['typedef struct { long long ok; ming_vecs v; ming_str e; } ming_res_vs;', ''] : []),
      // v1.14(ADR-025):net 元组载体(按需,usesNet = net.http_get/Err-rhs/hs let 出现)——
      // ming_hs = (i64, Untrusted[str]) 扁平特化(status+body,无指针零释放面,字段拷贝即
      // 值语义)/ming_res_hs = Result 变体。非 net 程序产物逐字节不变(零校准锚)。
      ...((this.usesNet) ? ['typedef struct { long long status; ming_str body; } ming_hs;', 'typedef struct { long long ok; long long status; ming_str body; ming_str e; } ming_res_hs;', ''] : []),
      'static void* ming_alloc(size_t n) {',
      '    void* p = malloc(n ? n : 1);',
      '    if (!p) { fputs("ming: 内存分配失败\\n", stderr); exit(101); }',
      '    return p;',
      '}',
      '',
      ...memRuntime,
      'static ming_opt ming_opt_some(long long v) { ming_opt o; o.some = 1; o.v = v; return o; }',
      'static ming_opt ming_opt_none(void) { ming_opt o; o.some = 0; o.v = 0; return o; }',
      '',
      'static ming_res ming_res_ok(long long v) { ming_res r; r.ok = 1; r.v = v; r.e.n = 0; r.e.p = 0; return r; }',
      'static ming_res ming_res_err(ming_str e) { ming_res r; r.ok = 0; r.v = 0; r.e = e; return r; }',
      '',
      'static long long ming_res_unwrap(ming_res r, const char* f, int l, int c) {',
      '    if (!r.ok) {',
      '        fprintf(stderr, "%s:%d:%d: error M4006[unwrap-failed]: 对 Err(%.*s) 调用 unwrap()\\n", f, l, c, (int)r.e.n, r.e.p);',
      '        exit(101);',
      '    }',
      '    return r.v;',
      '}',
      '',
      'static ming_str ming_res_unwrap_err(ming_res r, const char* f, int l, int c) {',
      '    if (r.ok) {',
      '        fprintf(stderr, "%s:%d:%d: error M4006[unwrap-failed]: 对 Ok(%lld) 调用 unwrap_err()\\n", f, l, c, r.v);',
      '        exit(101);',
      '    }',
      '    return r.e;',
      '}',
      '',
      ...resSRuntime,
      ...resBURuntime,
      ...vecsRuntime,
      ...vecStrOpsRuntime,
      ...vecStrSetRuntime,
      ...optStrRuntime,
      ...vecStrOptRuntime,
      ...resVRuntime,
      ...resVsRuntime,
      '/* v0.43:ffi 字符串桥(ming_str ↔ NUL 结尾 C 串) */',
      'static char* ming_cstr(ming_str s) {',
      '    char* d = (char*)ming_alloc((size_t)s.n + 1);',
      '    if (s.n) memcpy(d, s.p, (size_t)s.n);',
      '    d[s.n] = 0;',
      '    return d;',
      '}',
      '',
      'static ming_str ming_str_from_c(const char* c) {',
      '    long long n = c ? (long long)strlen(c) : 0;',
      '    unsigned char* d = (unsigned char*)ming_alloc((size_t)n + 1);',
      '    if (n) memcpy(d, c, (size_t)n);',
      '    d[n] = 0;',
      '    ming_str s; s.p = d; s.n = n; return s;',
      '}',
      '',
      ...fsRuntime,
      ...fsRuntimeRead,
      ...fsRuntimeRest,
      // v1.13(ADR-024):载体批四段(按需发射;顺序须在 fsRuntime 之后——ming_fs_error 先定义)
      ...fsRuntimeBytesR,
      ...fsRuntimeBytesW,
      ...fsRuntimeDir,
      ...fsRuntimeMut,
      ...fsAuthRuntime,
      // v1.14(ADR-025):net 授权表/强制与运行时(按需;ming_net_get 依赖的 ming_cstr/
      // ming_str_from_c/ming_alloc 已先定义;winsock2/ws2tcpip 已在 preamble windows.h 之前)
      ...netAuthRuntime,
      ...netRuntime,
      'static long long ming_f2i_sat(double x) {',
      '    /* as i64:向零截断 + 饱和(NaN → min;与 interp castValue 逐字对齐) */',
      '    if (x != x) return LLONG_MIN;',
      '    if (x >= 9223372036854775808.0) return LLONG_MAX;',
      '    if (x <= -9223372036854775808.0) return LLONG_MIN;',
      '    return (long long)x;',
      '}',
      '',
      'static unsigned long long ming_f2u_sat(double x) {',
      '    if (x != x) return 0ULL;',
      '    if (x >= 18446744073709551615.0) return 18446744073709551615ULL;',
      '    if (x <= 0.0) return 0ULL;',
      '    return (unsigned long long)x;',
      '}',
      '',
      'static ming_str ming_str_lit(const unsigned char* p, long long n) { ming_str s; s.p = p; s.n = n; return s; }',
      '',
      'static ming_str ming_str_cat(ming_str a, ming_str b) {',
      '    unsigned char* d = (unsigned char*)ming_alloc((size_t)(a.n + b.n));',
      '    if (a.n) memcpy(d, a.p, (size_t)a.n);',
      '    if (b.n) memcpy(d + a.n, b.p, (size_t)b.n);',
      '    ming_str s; s.p = d; s.n = a.n + b.n; return s;',
      '}',
      '',
      'static long long ming_str_eq(ming_str a, ming_str b) {',
      '    return (a.n == b.n) && (a.n == 0 || memcmp(a.p, b.p, (size_t)a.n) == 0);',
      '}',
      '',
      'static long long ming_str_cmp(ming_str a, ming_str b) {',
      '    long long n = a.n < b.n ? a.n : b.n;',
      '    for (long long i = 0; i < n; i++) { if (a.p[i] != b.p[i]) return a.p[i] < b.p[i] ? -1 : 1; }',
      '    return a.n < b.n ? -1 : (a.n > b.n ? 1 : 0);',
      '}',
      '',
      'static long long ming_str_chars(ming_str s) {',
      '    long long c = 0, i = 0;',
      '    while (i < s.n) { unsigned char b = s.p[i]; i += (b < 0x80) ? 1 : ((b & 0xE0) == 0xC0) ? 2 : ((b & 0xF0) == 0xE0) ? 3 : 4; c++; }',
      '    return c;',
      '}',
      '',
      'static long long ming_str_contains(ming_str a, ming_str b) {',
      '    if (b.n == 0) return 1;',
      '    for (long long i = 0; i + b.n <= a.n; i++) {',
      '        long long j = 0;',
      '        while (j < b.n && a.p[i + j] == b.p[j]) j++;',
      '        if (j == b.n) return 1;',
      '    }',
      '    return 0;',
      '}',
      '',
      'static ming_str ming_str_replace(ming_str a, ming_str from, ming_str to) {',
      '    if (from.n == 0) {',
      '        /* 空模式:每个 Unicode 码点之间插入 to(与 interp [...s].join(to) 对齐) */',
      '        long long chars = ming_str_chars(a);',
      '        if (chars <= 1) return a;',
      '        size_t need = (size_t)a.n + (size_t)(chars - 1) * (size_t)to.n + 1;',
      '        unsigned char* d = (unsigned char*)ming_alloc(need);',
      '        long long w = 0, i = 0, ci = 0;',
      '        while (i < a.n) {',
      '            if (ci > 0 && to.n) { memcpy(d + w, to.p, (size_t)to.n); w += to.n; }',
      '            unsigned char b = a.p[i];',
      '            long long cl = (b < 0x80) ? 1 : ((b & 0xE0) == 0xC0) ? 2 : ((b & 0xF0) == 0xE0) ? 3 : 4;',
      '            memcpy(d + w, a.p + i, (size_t)cl); w += cl; i += cl; ci++;',
      '        }',
      '        ming_str e; e.p = d; e.n = w; return e;',
      '    }',
      '    long long cnt = 0, i = 0;',
      '    while (i + from.n <= a.n) {',
      '        long long j = 0;',
      '        while (j < from.n && a.p[i + j] == from.p[j]) j++;',
      '        if (j == from.n) { cnt++; i += from.n; } else i++;',
      '    }',
      '    if (cnt == 0) return a;',
      '    unsigned char* d = (unsigned char*)ming_alloc((size_t)(a.n + cnt * (to.n > from.n ? to.n - from.n : 0)) + 1);',
      '    long long w = 0; i = 0;',
      '    while (i < a.n) {',
      '        long long j = 0;',
      '        while (j < from.n && i + j < a.n && a.p[i + j] == from.p[j]) j++;',
      '        if (j == from.n) { if (to.n) memcpy(d + w, to.p, (size_t)to.n); w += to.n; i += from.n; }',
      '        else d[w++] = a.p[i++];',
      '    }',
      '    ming_str s; s.p = d; s.n = w; return s;',
      '}',
      '',
      'static ming_str ming_str_slice(ming_str a, long long from, long long to, const char* f, int l, int c) {',
      '    /* slice_chars:码点索引 [from, to),越界 → M4003(与 interp 逐字对齐) */',
      '    long long chars = ming_str_chars(a);',
      '    if (from < 0 || to < from || to > chars) {',
      '        fprintf(stderr, "%s:%d:%d: error M4003[index-out-of-bounds]: slice_chars 越界:请求 [%lld, %lld),字符数 %lld\\n", f, l, c, from, to, chars);',
      '        exit(101);',
      '    }',
      '    long long bi = 0, bo = 0, ci = 0;',
      '    long long sb = -1, eb = -1;',
      '    while (bi < a.n) {',
      '        if (ci == from) sb = bi;',
      '        if (ci == to) { eb = bi; break; }',
      '        unsigned char b = a.p[bi];',
      '        bi += (b < 0x80) ? 1 : ((b & 0xE0) == 0xC0) ? 2 : ((b & 0xF0) == 0xE0) ? 3 : 4;',
      '        ci++;',
      '    }',
      '    if (sb < 0) sb = a.n;',
      '    if (eb < 0) eb = a.n;',
      '    ming_str s; s.p = a.p + sb; s.n = eb - sb; return s;',
      '}',
      '',
      'static ming_str ming_str_pad_left(ming_str a, long long n) {',
      '    long long chars = ming_str_chars(a);',
      '    if (chars >= n) return a;',
      '    long long pad = n - chars;',
      '    unsigned char* d = (unsigned char*)ming_alloc((size_t)a.n + (size_t)pad + 1);',
      '    memset(d, 0x20, (size_t)pad);',
      '    if (a.n) memcpy(d + pad, a.p, (size_t)a.n);',
      '    ming_str s; s.p = d; s.n = a.n + pad; return s;',
      '}',
      '',
      'static ming_str ming_str_pad_right(ming_str a, long long n) {',
      '    long long chars = ming_str_chars(a);',
      '    if (chars >= n) return a;',
      '    long long pad = n - chars;',
      '    unsigned char* d = (unsigned char*)ming_alloc((size_t)a.n + (size_t)pad + 1);',
      '    if (a.n) memcpy(d, a.p, (size_t)a.n);',
      '    memset(d + a.n, 0x20, (size_t)pad);',
      '    ming_str s; s.p = d; s.n = a.n + pad; return s;',
      '}',
      '',
      'static ming_vec ming_vec_lit(const long long* src, long long n) {',
      '    ming_vec v; v.n = n; v.cap = n > 4 ? n : 4;',
      '    v.d = (long long*)ming_alloc((size_t)v.cap * sizeof(long long));',
      '    if (n) memcpy(v.d, src, (size_t)n * sizeof(long long));',
      '    return v;',
      '}',
      '',
      'static ming_vec ming_vec_copy(ming_vec v) {',
      '    /* 值语义:赋值/传参深拷贝 */',
      '    ming_vec c; c.n = v.n; c.cap = v.n > 4 ? v.n : 4;',
      '    c.d = (long long*)ming_alloc((size_t)c.cap * sizeof(long long));',
      '    if (v.n) memcpy(c.d, v.d, (size_t)v.n * sizeof(long long));',
      '    return c;',
      '}',
      '',
      'static void ming_vec_push(ming_vec* v, long long x) {',
      '    if (v->n == v->cap) {',
      '        long long nc = v->cap < 4 ? 4 : v->cap * 2;',
      '        long long* nd = (long long*)ming_alloc((size_t)nc * sizeof(long long));',
      '        if (v->n) memcpy(nd, v->d, (size_t)v->n * sizeof(long long));',
      '        v->d = nd; v->cap = nc;',
      '    }',
      '    v->d[v->n] = x; v->n++;',
      '}',
      '',
      'static long long ming_vec_get(ming_vec v, long long i, const char* f, int l, int c) {',
      '    if (i < 0 || i >= v.n) {',
      '        fprintf(stderr, "%s:%d:%d: error M4003[index-out-of-bounds]: 索引越界:长度 %lld,访问 %lld(用 .get(i) 返回 Option)\\n", f, l, c, v.n, i);',
      '        exit(101);',
      '    }',
      '    return v.d[i];',
      '}',
      '',
      'static void ming_vec_set(ming_vec* v, long long i, long long x, const char* f, int l, int c) {',
      '    if (i < 0 || i >= v->n) {',
      // v0.83 #58(plan §5.1):元素写 = 写 flavor——消息不带 "(用 .get(i) 返回 Option)" 读后缀
      // (interp.js:889 单一事实;读 flavor ming_vec_get 保持后缀,interp.js:1044 口径)
      '        fprintf(stderr, "%s:%d:%d: error M4003[index-out-of-bounds]: 索引越界:长度 %lld,访问 %lld\\n", f, l, c, v->n, i);',
      '        exit(101);',
      '    }',
      '    v->d[i] = x;',
      '}',
      '',
      'static void ming_vec_reverse(ming_vec* v) {',
      '    for (long long i = 0, j = v->n - 1; i < j; i++, j--) { long long t = v->d[i]; v->d[i] = v->d[j]; v->d[j] = t; }',
      '}',
      '',
      'static long long ming_vec_contains(ming_vec v, long long x) {',
      '    for (long long i = 0; i < v.n; i++) { if (v.d[i] == x) return 1; }',
      '    return 0;',
      '}',
      '',
      'static ming_opt ming_vec_pop(ming_vec* v) {',
      '    if (v->n == 0) return ming_opt_none();',
      '    return ming_opt_some(v->d[--v->n]);',
      '}',
      '',
      'static ming_opt ming_vec_get_opt(ming_vec v, long long i) {',
      '    if (i < 0 || i >= v.n) return ming_opt_none();',
      '    return ming_opt_some(v.d[i]);',
      '}',
      '',
      '/* ---- C3:Map[str,i64](插入序线性表)/ Option[i64] / floatStr 对齐 ---- */',
      'static ming_map ming_map_lit(ming_kv* src, long long n) {',
      '    ming_map m; m.n = n; m.cap = n > 4 ? n : 4;',
      '    m.d = (ming_kv*)ming_alloc((size_t)m.cap * sizeof(ming_kv));',
      '    if (n) memcpy(m.d, src, (size_t)n * sizeof(ming_kv));',
      '    return m;',
      '}',
      '',
      'static ming_map ming_map_copy(ming_map m) {',
      '    /* 值语义:赋值/传参深拷贝 */',
      '    ming_map c; c.n = m.n; c.cap = m.n > 4 ? m.n : 4;',
      '    c.d = (ming_kv*)ming_alloc((size_t)c.cap * sizeof(ming_kv));',
      '    if (m.n) memcpy(c.d, m.d, (size_t)m.n * sizeof(ming_kv));',
      '    return c;',
      '}',
      '',
      'static void ming_map_set(ming_map* m, ming_str k, long long v) {',
      '    /* 插入序保持:已有键原位更新,否则追加 */',
      '    for (long long i = 0; i < m->n; i++) {',
      '        if (m->d[i].kn == k.n && (k.n == 0 || memcmp(m->d[i].k, k.p, (size_t)k.n) == 0)) { m->d[i].v = v; return; }',
      '    }',
      '    if (m->n == m->cap) {',
      '        long long nc = m->cap < 4 ? 4 : m->cap * 2;',
      '        ming_kv* nd = (ming_kv*)ming_alloc((size_t)nc * sizeof(ming_kv));',
      '        if (m->n) memcpy(nd, m->d, (size_t)m->n * sizeof(ming_kv));',
      '        m->d = nd; m->cap = nc;',
      '    }',
      '    m->d[m->n].k = k.p; m->d[m->n].kn = k.n; m->d[m->n].v = v; m->n++;',
      '}',
      '',
      'static long long ming_map_find(ming_map m, ming_str k) {',
      '    for (long long i = 0; i < m.n; i++) {',
      '        if (m.d[i].kn == k.n && (k.n == 0 || memcmp(m.d[i].k, k.p, (size_t)k.n) == 0)) return i;',
      '    }',
      '    return -1;',
      '}',
      '',
      'static ming_opt ming_map_get(ming_map m, ming_str k) {',
      '    ming_opt o; o.some = 0; o.v = 0;',
      '    long long i = ming_map_find(m, k);',
      '    if (i >= 0) { o.some = 1; o.v = m.d[i].v; }',
      '    return o;',
      '}',
      '',
      'static long long ming_map_index(ming_map m, ming_str k, const char* f, int l, int c) {',
      '    /* m[k] 读:缺键 → M4007(消息与引擎逐字对齐,键经 debugStr 引号) */',
      '    long long i = ming_map_find(m, k);',
      '    if (i < 0) {',
      '        fprintf(stderr, "%s:%d:%d: error M4007[missing-key]: map 中不存在键 \\"%.*s\\"(用 .get(k) 返回 Option)\\n", f, l, c, (int)k.n, k.p);',
      '        exit(101);',
      '    }',
      '    return m.d[i].v;',
      '}',
      '',
      'static long long ming_map_delete(ming_map* m, ming_str k) {',
      '    long long i = ming_map_find(*m, k);',
      '    if (i < 0) return 0;',
      '    for (long long j = i; j < m->n - 1; j++) m->d[j] = m->d[j + 1];',
      '    m->n--;',
      '    return 1;',
      '}',
      '',
      'static long long ming_opt_unwrap(ming_opt o, const char* f, int l, int c) {',
      '    if (!o.some) {',
      '        fprintf(stderr, "%s:%d:%d: error M4006[unwrap-failed]: 对 None 调用 unwrap()\\n", f, l, c);',
      '        exit(101);',
      '    }',
      '    return o.v;',
      '}',
      '',
      '/* 窄整数截断后符号扩展(N 位位型 → 64 位有符号;避免有符号左移/实现定义右移) */',
      'static long long ming_sext(unsigned long long u, int bits) {',
      '    if (bits >= 64) return (long long)u;',
      '    unsigned long long mask = (1ULL << bits) - 1;',
      '    u &= mask;',
      '    if (u & (1ULL << (bits - 1))) u |= ~mask;',
      '    return (long long)u;',
      '}',
      '',
      '/* ---- floatStr 对齐(interp floatStr 语义)+ JS Number::toString 格式化 ---- */',
      'static long long ming_float_str(double x, unsigned char* out) {',
      '    if (x != x) { memcpy(out, "NaN", 3); return 3; }',
      '    if (x == 0.0 && 1.0 / x < 0) { x = 0.0; } /* v0.92 审查 M1:-0.0 归一 +0.0(JS toFixed 负号仅 x<0,负零不加号);原行为空体死代码,cc 曾输出 -0.0 与 tree/VM 分歧 */',
      '    if (x == INFINITY) { memcpy(out, "Infinity", 8); return 8; }',
      '    if (x == -INFINITY) { memcpy(out, "-Infinity", 9); return 9; }',
      '    long long w = 0;',
      '    if (x < 0) { out[w++] = (unsigned char)\'-\'; x = -x; }',
      '    if (x == floor(x) && x < 1e21) {',
      '        /* toFixed(1):printf 对 double 输出精确十进制,避免 x*10 溢出 long long 的 UB */',
      '        w += snprintf((char*)out + w, 340 - (size_t)w, "%.1f", x);',
      '        return w;',
      '    }',
      '    char tmp[64];',
      '    int p;',
      '    for (p = 1; p <= 17; p++) {',
      '        snprintf(tmp, sizeof tmp, "%.*e", p - 1, x);',
      '        if (strtod(tmp, 0) == x) break;',
      '    }',
      '    if (p > 17) { p = 17; snprintf(tmp, sizeof tmp, "%.16e", x); }',
      '    char digits[24]; int nd = 0, e10 = 0;',
      '    digits[nd++] = tmp[0];',
      '    for (int i = 1; tmp[i] != \'e\' && i < 32; i++) { if (tmp[i] != \'.\') digits[nd++] = tmp[i]; }',
      '    e10 = atoi(strchr(tmp, \'e\') + 1);',
      '    if (e10 >= 21 || e10 <= -7) {',
      '        /* JS 指数形式:d[.ddd]e±X */',
      '        out[w++] = (unsigned char)digits[0];',
      '        if (nd > 1) { out[w++] = (unsigned char)\'.\'; memcpy(out + w, digits + 1, (size_t)(nd - 1)); w += nd - 1; }',
      '        w += sprintf((char*)out + w, "e%+d", e10);',
      '    } else if (e10 >= 0) {',
      '        long long keep = e10 + 1;',
      '        if (nd > keep) { memcpy(out + w, digits, (size_t)keep); w += keep; out[w++] = (unsigned char)\'.\'; memcpy(out + w, digits + keep, (size_t)(nd - keep)); w += nd - keep; }',
      '        else { memcpy(out + w, digits, (size_t)nd); w += nd; for (int i = 0; i < keep - nd; i++) out[w++] = (unsigned char)\'0\'; }',
      '    } else {',
      '        out[w++] = (unsigned char)\'0\'; out[w++] = (unsigned char)\'.\';',
      '        for (int i = 0; i < -e10 - 1; i++) out[w++] = (unsigned char)\'0\';',
      '        memcpy(out + w, digits, (size_t)nd); w += nd;',
      '    }',
      '    return w;',
      '}',
      '',
      ...strConvRuntime,
      'static long long ming_is_js_ws(const unsigned char* p, long long n, long long i) {',
      '    /* JS trim 的空白集(UTF-8 码点) */',
      '    unsigned char b = p[i];',
      '    if (b == 0x09 || b == 0x0a || b == 0x0b || b == 0x0c || b == 0x0d || b == 0x20) return 1;',
      '    if (b == 0xc2 && i + 1 < n && p[i + 1] == 0xa0) return 2;           /* U+00A0 */',
      '    if (b == 0xe1 && i + 2 < n && p[i + 1] == 0x9a && p[i + 2] == 0x80) return 3; /* U+1680 */',
      '    if (b == 0xe2 && i + 2 < n) {',
      '        if (p[i + 1] == 0x80 && p[i + 2] >= 0x80 && p[i + 2] <= 0x8a) return 3; /* U+2000-200A */',
      '        if (p[i + 1] == 0x80 && (p[i + 2] == 0xa8 || p[i + 2] == 0xa9)) return 3; /* U+2028/9 */',
      '        if (p[i + 1] == 0x80 && p[i + 2] == 0xaf) return 3;             /* U+202F */',
      '        if (p[i + 1] == 0x81 && p[i + 2] == 0x9f) return 3;             /* U+205F */',
      '        if (p[i + 1] == 0x80 && p[i + 2] == 0x80) return 3;             /* U+3000 */',
      '    }',
      '    if (b == 0xef && i + 2 < n && p[i + 1] == 0xbb && p[i + 2] == 0xbf) return 3; /* U+FEFF */',
      '    return 0;',
      '}',
      '',
      'static ming_str ming_str_trim_impl(ming_str a, int left, int right) {',
      '    long long s = 0, e = a.n;',
      '    if (left) { while (s < e) { long long w = ming_is_js_ws(a.p, a.n, s); if (!w) break; s += w; } }',
      '    if (right) { while (e > s) { long long w = 0;',
      '        /* 反向:检查以 e 结尾的码点宽度 */',
      '        for (long long b = e - 1; b >= s && b >= e - 4; b--) {',
      '            long long r = ming_is_js_ws(a.p, a.n, b);',
      '            if (r && b + r == e) { w = r; break; }',
      '        }',
      '        if (!w) break; e -= w; } }',
      '    ming_str r; r.p = a.p + s; r.n = e - s; return r;',
      '}',
      '',
      'static long long ming_str_starts(ming_str a, ming_str b) {',
      '    return a.n >= b.n && (b.n == 0 || memcmp(a.p, b.p, (size_t)b.n) == 0);',
      '}',
      '',
      'static long long ming_str_ends(ming_str a, ming_str b) {',
      '    return a.n >= b.n && (b.n == 0 || memcmp(a.p + a.n - b.n, b.p, (size_t)b.n) == 0);',
      '}',
      '',
      ...strExtRuntime,
      'static void ming_panic(const char *text) {',
      '    fputs(text, stderr);',
      '    exit(101);',
      '}',
      '',
      '/* ---- C4:extern fn(dlopen/LoadLibrary + dlsym/GetProcAddress;M4013 逐字对齐设计)---- */',
      'static void ming_ffi_bind(const char* lib, const char* sym, void** slot) {',
      '#ifdef _WIN32',
      '    void* h = lib[0] ? (void*)LoadLibraryA(lib) : (void*)GetModuleHandleA(0);',
      '#else',
      '    void* h = dlopen(lib[0] ? lib : 0, RTLD_NOW | RTLD_GLOBAL);',
      '#endif',
      '    if (!h) { fprintf(stderr, "error M4013[ffi-load-failed]: ffi 库加载失败: %s\\n", lib); exit(101); }',
      '#ifdef _WIN32',
      '    void* s = (void*)GetProcAddress((HMODULE)h, sym);',
      '#else',
      '    void* s = dlsym(h, sym);',
      '#endif',
      '    if (!s) { fprintf(stderr, "error M4013[ffi-load-failed]: ffi 符号未找到: %s\\n", sym); exit(101); }',
      '    *slot = s;',
      '}',
      '',
      'static long long ming_neg_i64(long long a, const char *f, int l, int c) {',
      '    if (a == LLONG_MIN) {',
      '        fprintf(stderr, "%s:%d:%d: error M4002[integer-overflow]: 整数取负溢出:-%lld 超出范围\\n", f, l, c, a);',
      '        exit(101);',
      '    }',
      '    return -a;',
      '}',
      '',
      ...strLits,
      ...(strLits.length ? [''] : []),
      ...constDefs,
      ...(constDefs.length ? [''] : []),
      ...ffiSlots,
      ...(ffiSlots.length ? [''] : []),
      ...decls,
      '',
      ...bodies.flatMap(b => [b, '']),
      mainBody,
      '',
      'int main(void) {',
      '    /* v0.39:关闭 CRLF 翻译,stdout/stderr 与 Ming 引擎逐字节一致 */',
      '#ifdef _WIN32',
      '    _setmode(_fileno(stdout), _O_BINARY);',
      '    _setmode(_fileno(stderr), _O_BINARY);',
      '#endif',
      ...ffiBinds,
      ...(mainRet
        ? ['    return ming_main(); /* v0.92 m2:main 返回值 = 进程退出码(对齐 tree/VM;i64→int 截断与 OS 退出码语义一致) */']
        : ['    ming_main();', '    return 0;']),
      '}',
      '',
    ];
    return { code: parts.join('\n'), eligible: this.eligible };
  }

  fnCtx(modFile, retTy, isMain) {
    const ctx = {
      modFile,
      isMain,
      // v0.83(§4.13.4 P1.1):specific 旗标废除——M4004(除零/取模零)随 M4002(v0.81)
      // 四引擎统一,main/eligible 同模板,最后一个消费点(emitCheckedS/U 的 PZ 门)已拆。
      scopes: [new Map()],
      retTy,
      lines: [],
      indent: 1,
      line(t) { ctx.lines.push('    '.repeat(ctx.indent) + t); },
      open(t) { ctx.line(t); ctx.indent++; },
      close(t) { ctx.indent--; ctx.line(t); },
      pushScope() { ctx.scopes.push(new Map()); },
      popScope() { ctx.scopes.pop(); },
      scopeHas(n) {
        for (let i = ctx.scopes.length - 1; i >= 0; i--) if (ctx.scopes[i].has(n)) return true;
        return false;
      },
      nameOf(n) {
        for (let i = ctx.scopes.length - 1; i >= 0; i--) {
          if (ctx.scopes[i].has(n)) return ctx.scopes[i].get(n).cname;
        }
        return null;
      },
      typeOf(n) {
        for (let i = ctx.scopes.length - 1; i >= 0; i--) {
          if (ctx.scopes[i].has(n)) return ctx.scopes[i].get(n).ty;
        }
        return null;
      },
      declare(n, ty) {
        // 同名重声明/关键字冲突都安全:统一 v_ 前缀 + 作用域内去重
        const scope = ctx.scopes[ctx.scopes.length - 1];
        const base = 'v_' + String(n).replace(/[^A-Za-z0-9_]/g, '_');
        let cname = base;
        let k = 2;
        while ([...scope.values()].some(v => v.cname === cname)) cname = base + '_' + k++;
        scope.set(n, { cname, ty });
        return cname;
      },
    };
    return ctx;
  }
}

export function tryEmitC(check, compiled, opts = {}) {
  try {
    return new CEmit(check, compiled, opts).run();
  } catch (e) {
    if (e instanceof Unsupported) return null;
    throw e;
  }
}

// 抛错版(CLI 用:需要 Unsupported 的具体原因作为诊断消息)
// v0.54/C5:opts.unsafe = C 专用资格扩展(由 ming cc 路径传入)
export function emitC(check, compiled, opts = {}) {
  return new CEmit(check, compiled, opts).run();
}
