#!/usr/bin/env node
// scripts/verify-proof.mjs — Ming 外部 SMT/证书检查的可复现入口(plan.md §30.2)。
//
// 独立零依赖 ESM 脚本:cwd = 仓库根(由本文件位置推导),只调用仓库既有测试/验证器,
// 不修改仓库文件(子脚本只读 fixtures;临时产物由子脚本自管)。
//   cert   node tests/cert_check.mjs(必需;失败 → failed)
//   z3     node tests/z3_check.mjs(z3 不可用 → skipped,不算失败;--no-z3 强制跳过)
//   python examples/consumers/verify_cert.py:7 个 cert 自洽 + proven/loop 两对 SMT 对照
//          (multifile.cert 与 multifile.smt2 不是同一语料,不做配对;缺失 python → skipped)
// 确定性:无时间戳/随机/绝对临时路径(只输出 basename/相对路径与摘要行)。
// 退出码:0 = ok(非 skipped 项均为 passed);1 = 任一必需检查失败或参数错误。

import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERIFY_PY = path.join('examples', 'consumers', 'verify_cert.py');
const CERT_DIR = path.join('tests', 'cert_fixtures');
const PROOF_DIR = path.join('tests', 'proof_fixtures');
const PAIRED_SLUGS = ['proven', 'loop']; // 仓内仅有这两对同一语料,不做 multifile 配对
const MAX_BUFFER = 64 * 1024 * 1024;

const HELP = `verify-proof — Ming 外部 SMT/证书检查的可复现入口

用法:
  node scripts/verify-proof.mjs [--json] [--no-python] [--no-z3] [--help]

检查项:
  cert    node tests/cert_check.mjs(必需;独立证书参考检查,失败 → failed)
  z3      node tests/z3_check.mjs(SMT-LIB 黄金 fixtures;z3 不可用 → skipped,不算失败)
  python  examples/consumers/verify_cert.py:7 个 tests/cert_fixtures/*.cert 各自仅自洽模式
          + proven/loop 两对 --smt 对照;python/python3 不可用 → skipped,不算失败

选项:
  --json       输出确定性 JSON(schema "ming-proof-verify/1")
  --no-python  跳过 Python 独立验证器
  --no-z3      跳过 z3 检查
  --help       显示本帮助

退出码:
  0 = 全部通过(可选工具缺失记为 skipped,不算失败)
  1 = 任一必需检查失败或参数错误

边界:
  证书只证「该义务按协议编码后的整数约束集不可满足」,不证编码忠实于源码、
  不证运行时安全/一般功能正确性;skipped 表示未执行,不代表通过。
  本脚本不修改仓库文件(只读 fixtures、运行既有检查脚本)。`;

function parseArgv(argv) {
  const opts = { json: false, noPython: false, noZ3: false, help: false };
  for (const a of argv) {
    if (a === '--json') opts.json = true;
    else if (a === '--no-python') opts.noPython = true;
    else if (a === '--no-z3') opts.noZ3 = true;
    else if (a === '--help') opts.help = true;
    else return { error: `未知参数 "${a}"` };
  }
  return opts;
}

function runNode(relScript, timeout = 120000) {
  return spawnSync(process.execPath, [relScript], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout,
    maxBuffer: MAX_BUFFER,
  });
}

function lastLine(stdout, prefix) {
  const re = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*$`, 'gm');
  const ms = [...String(stdout ?? '').matchAll(re)];
  return ms.length ? ms[ms.length - 1][0].trim() : null;
}

function firstLine(stdout, prefix) {
  const re = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*$`, 'gm');
  const m = String(stdout ?? '').match(re);
  return m && m.length ? m[0].trim() : null;
}

function runCert() {
  const r = runNode(path.join('tests', 'cert_check.mjs'));
  const line = lastLine(r.stdout, 'cert-check:');
  const passed = !r.error && r.status === 0;
  // 失败时摘要不能误导为 pass：子脚本异常退出但最后一行仍含 pass 时,改用具名失败摘要。
  const failSummary = `cert-check 失败(${r.error?.code === 'ETIMEDOUT' ? 'timeout' : `exit ${r.status}`})`;
  return {
    status: passed ? 'passed' : 'failed',
    summary: passed ? (line ?? 'cert-check exit 0') : ((line && /fail/i.test(line) && !/\bpass\b/i.test(line)) ? line : failSummary),
  };
}

function runZ3(noZ3) {
  if (noZ3) {
    return { status: 'skipped', summary: '跳过(--no-z3)', solver: 'unavailable', note: '--no-z3' };
  }
  const r = runNode(path.join('tests', 'z3_check.mjs'));
  const line = lastLine(r.stdout, 'z3-check:');
  const versionLine = firstLine(r.stdout, 'z3 版本:');
  const solver = versionLine ? versionLine.slice('z3 版本:'.length).trim() : 'unavailable';
  const out = r.stdout ?? '';
  if (r.error || r.status !== 0) {
    return {
      status: 'failed',
      summary: line ?? `z3-check 失败(${r.error?.code === 'ETIMEDOUT' ? 'timeout' : `exit ${r.status}`})`,
      solver,
    };
  }
  if (out.includes('z3 不可用,跳过')) {
    const note = out.split(/\r?\n/).map((s) => s.trim()).find((s) => s.includes('z3 不可用,跳过')) || 'z3 不可用,跳过';
    return { status: 'skipped', summary: line ?? note, solver: 'unavailable', note };
  }
  return { status: 'passed', summary: line ?? 'z3-check exit 0', solver };
}

function detectPython() {
  for (const cmd of ['python', 'python3']) {
    try {
      const r = spawnSync(cmd, ['--version'], {
        cwd: ROOT,
        encoding: 'utf8',
        timeout: 15000,
        maxBuffer: 1024 * 1024,
      });
      if (!r.error && r.status === 0) return cmd;
    } catch { /* 尝试下一个 */ }
  }
  return null;
}

function runVerifyCert(py, certRel, smtRel = null) {
  const args = [VERIFY_PY, certRel];
  if (smtRel !== null) args.push('--smt', smtRel);
  const r = spawnSync(py, args, {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
    maxBuffer: MAX_BUFFER,
  });
  return !r.error && r.status === 0;
}

function runPython(noPython) {
  if (noPython) {
    return { status: 'skipped', self_checked: 0, paired: 0, summary: '跳过(--no-python)', note: '--no-python' };
  }
  const py = detectPython();
  if (!py) {
    return {
      status: 'skipped',
      self_checked: 0,
      paired: 0,
      summary: '跳过(未找到 python/python3)',
      note: '未找到 python/python3 解释器',
    };
  }
  let certs = [];
  try {
    certs = fs.readdirSync(path.join(ROOT, CERT_DIR)).filter((f) => f.endsWith('.cert')).sort();
  } catch {
    certs = [];
  }
  const failures = [];
  let selfChecked = 0;
  for (const f of certs) {
    if (runVerifyCert(py, path.join(CERT_DIR, f))) selfChecked += 1;
    else failures.push(`${f}(self)`);
  }
  let paired = 0;
  for (const slug of PAIRED_SLUGS) {
    const certRel = path.join(CERT_DIR, `${slug}.cert`);
    const smtRel = path.join(PROOF_DIR, `${slug}.smt2`);
    if (!fs.existsSync(path.join(ROOT, certRel)) || !fs.existsSync(path.join(ROOT, smtRel))) {
      failures.push(`${slug}(missing)`);
      continue;
    }
    if (runVerifyCert(py, certRel, smtRel)) paired += 1;
    else failures.push(`${slug}(paired)`);
  }
  const ok = failures.length === 0 && certs.length > 0;
  let summary = `${selfChecked} self + ${paired} paired passed`;
  if (!ok) {
    summary += `${certs.length > 0 ? '' : '; 未找到 cert fixtures'}; 失败: ${failures.length ? failures.join(', ') : '无失败但无 cert 语料'}`;
  }
  return { status: ok ? 'passed' : 'failed', self_checked: selfChecked, paired, summary };
}

function textReport(doc) {
  const c = doc.checks;
  const lines = [];
  lines.push(`cert: ${c.cert.status} — ${c.cert.summary}`);
  lines.push(`z3: ${c.z3.status} — ${c.z3.summary}${c.z3.solver ? `(solver: ${c.z3.solver})` : ''}`);
  lines.push(`python: ${c.python.status} — ${c.python.summary}`);
  const state = `cert=${c.cert.status}, z3=${c.z3.status}, python=${c.python.status}`;
  lines.push(`verify-proof: ${doc.ok ? '全部通过' : '失败'} (${state})`);
  return lines.join('\n') + '\n';
}

function main() {
  const opts = parseArgv(process.argv.slice(2));
  if (opts.error) {
    process.stderr.write(`verify-proof: ${opts.error}\n用法: node scripts/verify-proof.mjs [--json] [--no-python] [--no-z3] [--help]\n`);
    return 1;
  }
  if (opts.help) {
    process.stdout.write(HELP + '\n');
    return 0;
  }
  const cert = runCert();
  const z3 = runZ3(opts.noZ3);
  const python = runPython(opts.noPython);
  const checks = { cert, z3, python };
  const ok = [cert, z3, python].every((c) => c.status === 'passed' || c.status === 'skipped');
  const notes = [];
  if (z3.status === 'skipped') notes.push(`z3: ${z3.note ?? z3.summary}`);
  if (python.status === 'skipped') notes.push(`python: ${python.note ?? python.summary}`);
  const doc = { schema: 'ming-proof-verify/1', ok, checks, notes };
  if (opts.json) process.stdout.write(JSON.stringify(doc, null, 2) + '\n');
  else process.stdout.write(textReport(doc));
  return ok ? 0 : 1;
}

process.exit(main());
