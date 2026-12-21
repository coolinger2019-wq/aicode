#!/usr/bin/env node
// scripts/llm-cassette.mjs — Ming LLM 调用录制/回放与 cassette 校验（零第三方依赖 ESM）。
//
// 协议：docs/eval-protocol.md §7（ming-llm-cassette/1 / ming-llm-cassette-check/1）。
// 导出：
//   sha256hex(x)             UTF-8 字符串或字节 → 小写 SHA-256 hex
//   canonicalJson(v)         键升序、无空白的规范 JSON
//   requestHash(request)     sha256hex(canonicalJson(request))
//   loadCassette(path)       读 JSONL 为逐行 JSON.parse 结果（空行不跳过）
//   validateCassette(src)    校验路径或行数组 → { ok, lines, entries, errors }
//   createHost(opts)         返回 { [port]: async handler }，支持 record / replay
// CLI：
//   node scripts/llm-cassette.mjs check <file.jsonl> [--json]
//   node scripts/llm-cassette.mjs --help
//
// 边界：只录制/回放与格式校验；不联网、不内置 tokenizer、不存凭据或环境变量，
// 录制行不写 prompt 原文（只写 prompt_sha256）；校验通过不等于模型输出正确。

import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const SCHEMA = 'ming-llm-cassette/1';
const CHECK_SCHEMA = 'ming-llm-cassette-check/1';
const HEX64_RE = /^[0-9a-f]{64}$/;
const SOURCES = new Set(['provider', 'adapter', 'estimate']);

const TOP_KEYS = ['schema', 'seq', 'request_hash', 'model_id', 'model_revision', 'request', 'response', 'token_usage'];
const REQUEST_KEYS = ['prompt_sha256', 'temperature', 'max_tokens'];
const RESPONSE_KEYS = ['text', 'text_sha256', 'stop_reason'];
const USAGE_KEYS = ['input', 'output', 'total', 'tokenizer', 'source'];
const HOST_OPT_KEYS = ['mode', 'cassette', 'modelId', 'modelRevision', 'temperature', 'maxTokens', 'tokenizer', 'tokenSource', 'port', 'compute'];

const HELP = `llm-cassette — Ming LLM 调用 cassette 校验工具（ming-llm-cassette/1）

用法:
  node scripts/llm-cassette.mjs check <file.jsonl> [--json]
  node scripts/llm-cassette.mjs --help
  （无参数等同 --help）

子命令:
  check <file>   校验 JSONL 每行：schema、严格键集、seq=1..N、request_hash、
                 response.text_sha256、token_usage 与跨字段一致性。
                 --json 输出确定性 JSON（schema "ming-llm-cassette-check/1"）；
                 未给 --json 时输出确定性人读摘要与逐条错误。

选项:
  --json         输出确定性 JSON（2 空格缩进 + 尾换行；重复给出报错 exit 1）
  --help         显示本帮助并退出 0

退出码:
  0 = 合法（或显示帮助）
  1 = cassette 非法，或未知子命令/未知旗标/缺文件/参数错误
      （用法或读取错误走 stderr：llm-cassette: <消息>，不含调用栈）

边界:
  - 只校验/回放 cassette 格式与哈希；不验证 LLM 输出正确性。
  - 不联网、不内置 tokenizer、不读写凭据或环境变量。
  - 录制行只有 prompt_sha256，不含 prompt 原文。`;

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isPlainObject(v) {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

export function sha256hex(x) {
  const h = createHash('sha256');
  if (typeof x === 'string') {
    h.update(x, 'utf8');
  } else if (x instanceof Uint8Array) {
    h.update(x);
  } else if (x instanceof ArrayBuffer) {
    h.update(new Uint8Array(x));
  } else if (ArrayBuffer.isView(x)) {
    h.update(new Uint8Array(x.buffer, x.byteOffset, x.byteLength));
  } else {
    throw new TypeError('sha256hex: expected a string, Buffer, Uint8Array, or ArrayBuffer');
  }
  return h.digest('hex');
}

export function canonicalJson(v) {
  const active = new Set();

  function walk(val) {
    if (val === null) return 'null';
    const t = typeof val;
    if (t === 'string' || t === 'boolean') return JSON.stringify(val);
    if (t === 'number') {
      if (!Number.isFinite(val)) throw new TypeError('canonicalJson: non-finite number is not valid JSON');
      return JSON.stringify(val);
    }
    if (Array.isArray(val)) {
      if (active.has(val)) throw new TypeError('canonicalJson: circular array');
      active.add(val);
      const parts = [];
      for (let i = 0; i < val.length; i += 1) {
        const item = val[i];
        if (item === undefined) throw new TypeError('canonicalJson: undefined array element');
        parts.push(walk(item));
      }
      active.delete(val);
      return '[' + parts.join(',') + ']';
    }
    if (t === 'object') {
      if (!isPlainObject(val)) throw new TypeError('canonicalJson: expected a plain object');
      if (active.has(val)) throw new TypeError('canonicalJson: circular object');
      active.add(val);
      const keys = Object.keys(val).sort();
      const parts = [];
      for (const key of keys) {
        const item = val[key];
        if (item === undefined) throw new TypeError(`canonicalJson: undefined value for key "${key}"`);
        parts.push(JSON.stringify(key) + ':' + walk(item));
      }
      active.delete(val);
      return '{' + parts.join(',') + '}';
    }
    throw new TypeError(`canonicalJson: unsupported value type ${t}`);
  }

  return walk(v);
}

export function requestHash(request) {
  if (!isPlainObject(request)) throw new TypeError('requestHash: request must be a plain object');
  const missingKeys = REQUEST_KEYS.filter((key) => !hasOwn(request, key));
  const allowedKeys = new Set(REQUEST_KEYS);
  const extraKeys = Object.keys(request).filter((key) => !allowedKeys.has(key)).sort();
  if (missingKeys.length > 0 || extraKeys.length > 0) {
    const parts = [];
    if (missingKeys.length > 0) parts.push(`missing key(s): ${missingKeys.join(', ')}`);
    if (extraKeys.length > 0) parts.push(`unknown key(s): ${extraKeys.join(', ')}`);
    throw new TypeError(`requestHash: request must have exactly keys prompt_sha256, temperature, max_tokens (${parts.join('; ')})`);
  }
  if (typeof request.prompt_sha256 !== 'string' || !HEX64_RE.test(request.prompt_sha256)) {
    throw new TypeError('requestHash: prompt_sha256 must be 64 lowercase hex');
  }
  if (typeof request.temperature !== 'number' || !Number.isFinite(request.temperature)) {
    throw new TypeError('requestHash: temperature must be a finite number');
  }
  if (!Number.isInteger(request.max_tokens) || request.max_tokens <= 0) {
    throw new TypeError('requestHash: max_tokens must be a positive integer');
  }
  return sha256hex(canonicalJson(request));
}

function splitCassetteLines(text) {
  if (text === '') return [];
  const body = text.endsWith('\n') ? text.slice(0, -1) : text;
  return body.split('\n');
}

export function loadCassette(cassettePath) {
  if (typeof cassettePath !== 'string') throw new TypeError('loadCassette: path must be a string');
  const text = fs.readFileSync(cassettePath, 'utf8');
  return splitCassetteLines(text).map((line) => JSON.parse(line));
}

function checkStrictKeys(obj, keys, label, errs) {
  const allowed = new Set(keys);
  for (const key of keys) {
    if (!hasOwn(obj, key)) {
      errs.push(label ? `${label}: missing key "${key}"` : `missing key "${key}"`);
    }
  }
  const extra = Object.keys(obj).filter((key) => !allowed.has(key)).sort();
  for (const key of extra) {
    errs.push(label ? `${label}: unknown key "${key}"` : `unknown key "${key}"`);
  }
}

function validateRecord(obj, lineNo) {
  const errs = [];
  checkStrictKeys(obj, TOP_KEYS, '', errs);
  const has = (key) => hasOwn(obj, key);

  if (has('schema') && obj.schema !== SCHEMA) {
    errs.push(`schema must be "${SCHEMA}"`);
  }

  if (has('seq')) {
    if (!Number.isInteger(obj.seq) || obj.seq < 1) {
      errs.push(`seq must be a positive integer equal to line number ${lineNo}`);
    } else if (obj.seq !== lineNo) {
      errs.push(`seq must be ${lineNo} (got ${obj.seq})`);
    }
  }

  if (has('request_hash')) {
    if (typeof obj.request_hash !== 'string' || !HEX64_RE.test(obj.request_hash)) {
      errs.push('request_hash must be 64 lowercase hex');
    }
  }

  if (has('model_id') && (typeof obj.model_id !== 'string' || obj.model_id.length === 0)) {
    errs.push('model_id must be a non-empty string');
  }
  if (has('model_revision') && (typeof obj.model_revision !== 'string' || obj.model_revision.length === 0)) {
    errs.push('model_revision must be a non-empty string');
  }

  if (has('request')) {
    const req = obj.request;
    const reqErrs = [];
    if (!isPlainObject(req)) {
      reqErrs.push('request must be an object');
    } else {
      checkStrictKeys(req, REQUEST_KEYS, 'request', reqErrs);
      if (hasOwn(req, 'prompt_sha256') && (typeof req.prompt_sha256 !== 'string' || !HEX64_RE.test(req.prompt_sha256))) {
        reqErrs.push('request.prompt_sha256 must be 64 lowercase hex');
      }
      if (hasOwn(req, 'temperature') && (typeof req.temperature !== 'number' || !Number.isFinite(req.temperature))) {
        reqErrs.push('request.temperature must be a finite number');
      }
      if (hasOwn(req, 'max_tokens') && (!Number.isInteger(req.max_tokens) || req.max_tokens <= 0)) {
        reqErrs.push('request.max_tokens must be a positive integer');
      }
    }
    errs.push(...reqErrs);
    const requestValid = reqErrs.length === 0;
    if (requestValid && has('request_hash') && typeof obj.request_hash === 'string' && HEX64_RE.test(obj.request_hash)) {
      let expected = null;
      try {
        expected = requestHash(req);
      } catch {
        expected = null;
      }
      if (expected !== null && obj.request_hash !== expected) {
        errs.push('request_hash does not match requestHash(request)');
      }
    }
  }

  if (has('response')) {
    const res = obj.response;
    if (!isPlainObject(res)) {
      errs.push('response must be an object');
    } else {
      checkStrictKeys(res, RESPONSE_KEYS, 'response', errs);
      let textValid = false;
      if (hasOwn(res, 'text')) {
        if (typeof res.text !== 'string') errs.push('response.text must be a string');
        else textValid = true;
      }
      if (hasOwn(res, 'text_sha256')) {
        if (typeof res.text_sha256 !== 'string' || !HEX64_RE.test(res.text_sha256)) {
          errs.push('response.text_sha256 must be 64 lowercase hex');
        } else if (textValid && res.text_sha256 !== sha256hex(res.text)) {
          errs.push('response.text_sha256 does not match sha256hex(response.text)');
        }
      }
      if (hasOwn(res, 'stop_reason') && (typeof res.stop_reason !== 'string' || res.stop_reason.length === 0)) {
        errs.push('response.stop_reason must be a non-empty string');
      }
    }
  }

  if (has('token_usage')) {
    const u = obj.token_usage;
    if (!isPlainObject(u)) {
      errs.push('token_usage must be an object');
    } else {
      checkStrictKeys(u, USAGE_KEYS, 'token_usage', errs);
      const nums = {};
      for (const key of ['input', 'output', 'total']) {
        if (hasOwn(u, key)) {
          if (!Number.isInteger(u[key]) || u[key] < 0) {
            errs.push(`token_usage.${key} must be a non-negative integer`);
          } else {
            nums[key] = u[key];
          }
        }
      }
      if (hasOwn(nums, 'input') && hasOwn(nums, 'output') && hasOwn(nums, 'total')) {
        const sum = nums.input + nums.output;
        if (nums.total !== sum) {
          errs.push('token_usage.total must equal input + output');
        }
      }
      if (hasOwn(u, 'tokenizer') && (typeof u.tokenizer !== 'string' || u.tokenizer.length === 0)) {
        errs.push('token_usage.tokenizer must be a non-empty string');
      }
      if (hasOwn(u, 'source') && !SOURCES.has(u.source)) {
        errs.push('token_usage.source must be one of provider, adapter, estimate');
      }
    }
  }

  return errs;
}

function validateLinesWithParsed(lines) {
  if (lines.length === 0) {
    return {
      report: { ok: false, lines: 0, entries: [], errors: ['empty cassette'] },
      parsed: [],
    };
  }

  const entries = [];
  const errors = [];
  const parsedLines = [];

  for (let i = 0; i < lines.length; i += 1) {
    const lineNo = i + 1;
    const raw = lines[i];
    let value;
    if (typeof raw === 'string') {
      try {
        value = JSON.parse(raw);
      } catch {
        parsedLines.push(null);
        entries.push({ seq: null, request_hash: null, valid: false });
        errors.push(`line ${lineNo}: invalid JSON`);
        continue;
      }
    } else {
      value = raw;
    }

    if (!isPlainObject(value)) {
      parsedLines.push(null);
      entries.push({ seq: null, request_hash: null, valid: false });
      errors.push(`line ${lineNo}: entry must be a JSON object`);
      continue;
    }

    parsedLines.push(value);
    let seqEntry = null;
    let hashEntry = null;
    let reasons;
    try {
      seqEntry = typeof value.seq === 'number' && Number.isFinite(value.seq) ? value.seq : null;
      hashEntry = typeof value.request_hash === 'string' ? value.request_hash : null;
      reasons = validateRecord(value, lineNo);
    } catch (e) {
      reasons = [`validation error: ${e?.message ?? String(e)}`];
    }
    for (const reason of reasons) errors.push(`line ${lineNo}: ${reason}`);
    entries.push({ seq: seqEntry, request_hash: hashEntry, valid: reasons.length === 0 });
  }

  return {
    report: { ok: errors.length === 0 && lines.length > 0, lines: lines.length, entries, errors },
    parsed: parsedLines,
  };
}

function validateCassettePath(cassettePath) {
  let text;
  try {
    text = fs.readFileSync(cassettePath, 'utf8');
  } catch (e) {
    return {
      report: {
        ok: false,
        lines: 0,
        entries: [],
        errors: [`cannot read cassette: ${e?.message ?? String(e)}`],
      },
      parsed: [],
    };
  }
  return validateLinesWithParsed(splitCassetteLines(text));
}

export function validateCassette(src) {
  if (typeof src === 'string') return validateCassettePath(src).report;
  if (Array.isArray(src)) return validateLinesWithParsed(src).report;
  return {
    ok: false,
    lines: 0,
    entries: [],
    errors: ['validateCassette: expected a path string or array of lines'],
  };
}

function assertNoUnknownKeys(obj, allowedKeys, label) {
  const allowed = new Set(allowedKeys);
  const extra = Object.keys(obj).filter((key) => !allowed.has(key)).sort();
  if (extra.length > 0) throw new TypeError(`${label} has unknown key "${extra[0]}"`);
}

function normalizeTokenUsage(tu, defaultTokenizer, defaultSource) {
  if (tu === undefined) {
    return { input: 0, output: 0, total: 0, tokenizer: defaultTokenizer, source: defaultSource };
  }
  if (!isPlainObject(tu)) throw new TypeError('compute token_usage must be an object');
  assertNoUnknownKeys(tu, USAGE_KEYS, 'compute token_usage');
  for (const key of ['input', 'output', 'tokenizer', 'source']) {
    if (!hasOwn(tu, key)) throw new TypeError(`compute token_usage missing key "${key}"`);
  }
  if (!Number.isInteger(tu.input) || tu.input < 0) {
    throw new TypeError('compute token_usage.input must be a non-negative integer');
  }
  if (!Number.isInteger(tu.output) || tu.output < 0) {
    throw new TypeError('compute token_usage.output must be a non-negative integer');
  }
  const sum = tu.input + tu.output;
  let total = sum;
  if (hasOwn(tu, 'total') && tu.total !== undefined) {
    if (!Number.isInteger(tu.total) || tu.total < 0) {
      throw new TypeError('compute token_usage.total must be a non-negative integer');
    }
    if (tu.total !== sum) throw new TypeError('compute token_usage.total must equal input + output');
    total = tu.total;
  }
  if (typeof tu.tokenizer !== 'string' || tu.tokenizer.length === 0) {
    throw new TypeError('compute token_usage.tokenizer must be a non-empty string');
  }
  if (!SOURCES.has(tu.source)) {
    throw new TypeError('compute token_usage.source must be one of provider, adapter, estimate');
  }
  return { input: tu.input, output: tu.output, total, tokenizer: tu.tokenizer, source: tu.source };
}

function normalizeComputeResult(result, defaultTokenizer, defaultSource) {
  let text;
  let stopReason;
  let rawUsage;
  if (typeof result === 'string') {
    text = result;
    stopReason = 'end_turn';
    rawUsage = undefined;
  } else if (isPlainObject(result)) {
    assertNoUnknownKeys(result, ['text', 'stop_reason', 'token_usage'], 'compute result');
    if (!hasOwn(result, 'text') || typeof result.text !== 'string') {
      throw new TypeError('compute result text must be a string');
    }
    text = result.text;
    if (!hasOwn(result, 'stop_reason') || result.stop_reason === undefined) {
      stopReason = 'end_turn';
    } else if (typeof result.stop_reason !== 'string' || result.stop_reason.length === 0) {
      throw new TypeError('compute result stop_reason must be a non-empty string');
    } else {
      stopReason = result.stop_reason;
    }
    rawUsage = result.token_usage;
  } else {
    throw new TypeError('compute must return a string or { text, stop_reason?, token_usage? }');
  }
  const tokenUsage = normalizeTokenUsage(rawUsage, defaultTokenizer, defaultSource);
  return { text, stopReason, tokenUsage };
}

function readExistingCassette(cassettePath) {
  try {
    const existing = fs.readFileSync(cassettePath, 'utf8');
    let nonEmptyLines = 0;
    for (const line of existing.split('\n')) {
      if (line.trim() !== '') nonEmptyLines += 1;
    }
    return { existing, nonEmptyLines };
  } catch (e) {
    if (e && e.code === 'ENOENT') return { existing: '', nonEmptyLines: 0 };
    throw e;
  }
}

export function createHost(opts = {}) {
  if (!isPlainObject(opts)) throw new TypeError('createHost: opts must be an object');
  const allowedOpts = new Set(HOST_OPT_KEYS);
  const unknownOpts = Object.keys(opts).filter((key) => !allowedOpts.has(key)).sort();
  if (unknownOpts.length > 0) {
    throw new TypeError(`createHost: unknown option(s): ${unknownOpts.join(', ')}`);
  }
  const {
    mode,
    cassette,
    temperature = 0,
    maxTokens = 1024,
    tokenizer = 'unspecified',
    tokenSource = 'adapter',
    port = 'llm_call',
    compute,
  } = opts;
  const modelId = opts.modelId ?? 'unspecified';
  const modelRevision = opts.modelRevision ?? 'unspecified';

  if (mode !== 'record' && mode !== 'replay') {
    throw new TypeError('createHost: mode must be "record" or "replay"');
  }
  if (typeof cassette !== 'string' || cassette.length === 0) {
    throw new TypeError('createHost: cassette must be a non-empty path string');
  }
  if (typeof modelId !== 'string' || modelId.length === 0) {
    throw new TypeError('createHost: modelId must be a non-empty string');
  }
  if (typeof modelRevision !== 'string' || modelRevision.length === 0) {
    throw new TypeError('createHost: modelRevision must be a non-empty string');
  }
  if (typeof temperature !== 'number' || !Number.isFinite(temperature)) {
    throw new TypeError('createHost: temperature must be a finite number');
  }
  if (!Number.isInteger(maxTokens) || maxTokens <= 0) {
    throw new TypeError('createHost: maxTokens must be a positive integer');
  }
  if (typeof tokenizer !== 'string' || tokenizer.length === 0) {
    throw new TypeError('createHost: tokenizer must be a non-empty string');
  }
  if (!SOURCES.has(tokenSource)) {
    throw new TypeError('createHost: tokenSource must be one of provider, adapter, estimate');
  }
  if (typeof port !== 'string' || port.length === 0) {
    throw new TypeError('createHost: port must be a non-empty string');
  }
  if (mode === 'record' && typeof compute !== 'function') {
    throw new TypeError('createHost: record mode requires compute(prompt) function');
  }

  let replayTable = null;
  if (mode === 'replay') {
    const { report, parsed } = validateCassettePath(cassette);
    if (!report.ok) {
      throw new Error('cassette_invalid: ' + (report.errors[0] ?? 'invalid cassette'));
    }
    replayTable = new Map();
    for (const rec of parsed) {
      if (!isPlainObject(rec)) continue;
      const prev = replayTable.get(rec.request_hash);
      if (!prev || rec.seq < prev.seq) {
        replayTable.set(rec.request_hash, { seq: rec.seq, text: rec.response.text });
      }
    }
  }

  const handler = async (args) => {
    if (!Array.isArray(args) || args.length < 1 || typeof args[0] !== 'string') {
      throw new TypeError(`${port}: expected args[0] to be a prompt string`);
    }
    const prompt = args[0];
    const request = {
      prompt_sha256: sha256hex(prompt),
      temperature,
      max_tokens: maxTokens,
    };
    const reqHash = requestHash(request);

    if (mode === 'replay') {
      const hit = replayTable.get(reqHash);
      if (!hit) throw new Error('cassette_miss: ' + reqHash);
      return hit.text;
    }

    const before = readExistingCassette(cassette);
    if (before.nonEmptyLines > 0) {
      const report = validateCassette(cassette);
      if (!report.ok) {
        throw new Error('cassette_invalid: ' + (report.errors[0] ?? 'invalid cassette'));
      }
    }

    const result = await compute(prompt);
    const { text, stopReason, tokenUsage } = normalizeComputeResult(result, tokenizer, tokenSource);
    const { existing, nonEmptyLines } = readExistingCassette(cassette);
    const seq = nonEmptyLines > 0 ? nonEmptyLines + 1 : 1;
    const record = {
      schema: SCHEMA,
      seq,
      request_hash: reqHash,
      model_id: modelId,
      model_revision: modelRevision,
      request,
      response: {
        text,
        text_sha256: sha256hex(text),
        stop_reason: stopReason,
      },
      token_usage: tokenUsage,
    };
    if (nonEmptyLines === 0) {
      fs.writeFileSync(cassette, JSON.stringify(record) + '\n', 'utf8');
      return text;
    }
    const prefix = existing.length > 0 && !existing.endsWith('\n') ? '\n' : '';
    fs.appendFileSync(cassette, prefix + JSON.stringify(record) + '\n', 'utf8');
    return text;
  };

  return { [port]: handler };
}

function cliFail(message) {
  process.stderr.write(`llm-cassette: ${message}\n`);
  return 1;
}

function renderHumanReport(report) {
  const lines = [`cassette check: ok=${report.ok} lines=${report.lines} errors=${report.errors.length}`];
  for (const error of report.errors) lines.push(error);
  return lines.join('\n') + '\n';
}

function main(argv) {
  if (argv.length === 0) {
    process.stdout.write(HELP + '\n');
    return 0;
  }
  if (argv[0] === '--help' || argv[0] === '-h') {
    if (argv.length > 1) return cliFail(`unexpected argument "${argv[1]}" after ${argv[0]}`);
    process.stdout.write(HELP + '\n');
    return 0;
  }
  if (argv[0] !== 'check') {
    return cliFail(`unknown subcommand "${argv[0]}" (try --help)`);
  }

  let file = null;
  let json = false;
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      if (json) return cliFail('duplicate option "--json" (try --help)');
      json = true;
    } else if (arg === '--help' || arg === '-h') {
      process.stdout.write(HELP + '\n');
      return 0;
    } else if (arg.startsWith('-')) {
      return cliFail(`unknown option "${arg}" (try --help)`);
    } else if (file === null) {
      file = arg;
    } else {
      return cliFail(`unexpected argument "${arg}"`);
    }
  }
  if (file === null) return cliFail('check requires a cassette file path');

  let text;
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return cliFail(`not a file: ${file}`);
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return cliFail(`cannot read "${file}": ${e?.code ?? e?.message ?? String(e)}`);
  }

  const { report } = validateLinesWithParsed(splitCassetteLines(text));
  if (json) {
    const doc = {
      schema: CHECK_SCHEMA,
      ok: report.ok,
      lines: report.lines,
      entries: report.entries,
      errors: report.errors,
    };
    process.stdout.write(JSON.stringify(doc, null, 2) + '\n');
  } else {
    process.stdout.write(renderHumanReport(report));
  }
  return report.ok ? 0 : 1;
}

function isDirectExecution() {
  if (!process.argv[1]) return false;
  const self = fileURLToPath(import.meta.url);
  try {
    return fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(self);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(self);
  }
}

if (isDirectExecution()) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`llm-cassette: ${e?.message ?? String(e)}\n`);
    process.exitCode = 1;
  }
}
