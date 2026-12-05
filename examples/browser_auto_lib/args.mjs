// ============================================================================
// browser_auto_lib/args.mjs —— 参数解析 + 进程级小工具 + stderr/告警通道
// args, process-level helpers, and the stderr / warning channel
//
// 职责 / Owns:
//   parseArgs / toBool / toInt / toFileUrl / sleep / randInt
//   oneLine / warn / flushWarning / flushWarnings / writeFdSync / writeStderrSync
//   WARNINGS / WARNINGS_FLUSHED / warnStreaming(内部状态,不导出)+ setWarnStreaming()
//
// 禁止 / Must not:
//   不碰 CDP、浏览器、动作、选择器;不做业务路径解析 ——
//   --script / --out / --serve 一律按 CWD 原样使用;
//   toFileUrl 里的 path.resolve 属 URL 构造,不在禁列。
//
// 依赖方向 / Dependency: 叶模块,只依赖 node 内建;被所有层依赖
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------------------
// 0. 通用小工具 / helpers
// ---------------------------------------------------------------------------

/** @param {number} ms @returns {Promise<void>} */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 闭区间随机整数 / random int in [min, max]
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export const randInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

/**
 * 解析 "--key value" / "--key=value" / 布尔开关
 * 值可能是字符串,也可能是不带值的 true。
 * @param {string[]} argv
 * @returns {Record<string, string | boolean>}
 */
export function parseArgs(argv) {
  /** @type {Record<string, string | boolean>} */
  const out = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    let key = a.slice(2);
    let val;
    const eq = key.indexOf('=');
    if (eq >= 0) {
      val = key.slice(eq + 1);
      key = key.slice(0, eq);
    } else {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        val = true; // 纯开关 / bare flag
      } else {
        val = next;
        i++;
      }
    }
    out[key] = val;
  }
  return out;
}

/**
 * 字符串 → 布尔 / "false" 也要被正确识别
 * @param {unknown} v
 * @param {boolean} [dflt]
 * @returns {boolean}
 */
export function toBool(v, dflt = false) {
  if (v === undefined || v === null) return dflt;
  if (typeof v === 'boolean') return v;
  const s = String(v).toLowerCase();
  return !(s === 'false' || s === '0' || s === 'no' || s === 'off');
}

/**
 * @param {string | number | boolean | null | undefined} v
 * @param {number} dflt
 * @returns {number}
 */
export function toInt(v, dflt) {
  // 空串必须回落到默认值:Number('') === 0,会把"没给超时"变成"超时 0 毫秒"
  // Empty string must fall back: Number('') === 0 would turn "no timeout given"
  // into a zero-millisecond timeout.
  if (v === undefined || v === null || v === '') return dflt;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : dflt;
}

/**
 * 本地路径 → file:// URL(Windows 反斜杠转正斜杠)
 * @param {string} p
 * @returns {string}
 */
export function toFileUrl(p) {
  const abs = path.resolve(p);
  let u = abs.replace(/\\/g, '/');
  if (!u.startsWith('/')) u = '/' + u;
  return 'file://' + encodeURI(u);
}

/**
 * 多行消息压成一行(取根因用)/ flatten a message to a single readable line
 * @param {unknown} msg
 * @param {number} [max]
 * @returns {string}
 */
export function oneLine(msg, max = 400) {
  const s = String(msg ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max) + '…' : s;
}

// ---------------------------------------------------------------------------
// 0.5 stderr / 告警通道 / stderr + warning channel
//   根因行必须在 process.exit 之前**同步**落盘:process.stderr.write 在
//   Windows 管道上是异步的,process.exit 会把它截断,上层就又看到"无输出"。
//   The root-cause line must hit the pipe synchronously before process.exit;
//   process.stderr.write is async on Windows pipes and gets truncated.
// ---------------------------------------------------------------------------

/** 本进程所有告警(未知 --block 值、拦截未生效等),退出前统一刷出
 * @type {string[]} */
const WARNINGS = [];
/** 已经落过盘的告警行(避免流式刷出后又重复一遍)
 * @type {Set<string>} */
const WARNINGS_FLUSHED = new Set();
/**
 * 一旦有失败尝试,告警改成"立刻落盘"。
 * 否则告警攒到最后 finish() 才刷,而进程被上层 55s 超时 SIGTERM 杀掉时 finish
 * 根本不执行 —— "不静默丢"在最需要看见的那一刻失效。
 * After the first failed attempt, warnings are streamed immediately: if the caller
 * SIGTERMs us at its 55s budget, finish() never runs and buffered warnings vanish.
 */
let warnStreaming = false;

/**
 * 开关"告警立即落盘"。ESM 的 import 绑定只读,入口不能直接赋值,故经此函数置位。
 * main() 在第一次失败尝试之后调用(见原 warnStreaming 注释)。
 * Toggle streaming warnings. Import bindings are read-only in ESM, so the
 * entry flips it through this setter instead of assigning the binding.
 * @param {unknown} v
 * @returns {void}
 */
export function setWarnStreaming(v) {
  warnStreaming = !!v;
}

/**
 * 记录一条告警到 stderr(去重;脱离 opts,便于退出路径统一刷)
 * @param {string} msg
 * @returns {void}
 */
export function warn(msg) {
  const line = oneLine(msg, 600);
  if (!WARNINGS.includes(line)) WARNINGS.push(line);
  // 失败尝试之后:立即写(已在缓冲里但还没落盘的行也补上),顺序天然排在尝试根因行之后
  // After a failed attempt, emit right away — including lines buffered earlier.
  if (warnStreaming) flushWarning(line);
}

/**
 * 把一条告警同步写到 stderr(每行最多一次)/ emit one warning line once
 * @param {string} line
 * @returns {void}
 */
export function flushWarning(line) {
  if (WARNINGS_FLUSHED.has(line)) return;
  WARNINGS_FLUSHED.add(line);
  writeStderrSync('[browser_auto_cdp] 警告 / warning: ' + line);
}

/** 刷出所有尚未落盘的告警 / flush every warning not yet emitted
 * @returns {void} */
export function flushWarnings() {
  for (const w of WARNINGS) flushWarning(w);
}

/**
 * 同步写 fd / write to a file descriptor synchronously
 * @param {number} fd
 * @param {string} text
 * @returns {void}
 */
export function writeFdSync(fd, text) {
  const s = text.endsWith('\n') ? text : text + '\n';
  try { fs.writeSync(fd, s); } catch {
    try {
      if (fd === 1) process.stdout.write(s); else process.stderr.write(s);
    } catch { /* 实在写不进去就放弃 / give up */ }
  }
}

/** stderr 同步写出(process.stderr.write 的同步形态)/ synchronous stderr line
 * @param {string} line
 * @returns {void} */
export const writeStderrSync = (line) => writeFdSync(2, line);
