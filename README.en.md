<h1 align="center">Ming (明) Programming Language</h1>

<p align="center">
  <a href="README.md">简体中文</a> · <strong>English</strong> · <a href="README.plain.md">Plain Chinese</a> · <a href="GUIDE.md">User Guide</a> · <a href="#version-updates">Version Updates</a>
</p>

<p align="center">
  <a href="https://github.com/coolinger2019-wq/aicode/releases/latest"><img alt="Ming version" src="https://img.shields.io/github/v/release/coolinger2019-wq/aicode?label=Ming&amp;color=18181b" /></a>
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-%E2%89%A518-339933" />
  <img alt="Zero dependencies" src="https://img.shields.io/badge/dependencies-0-18181b" />
  <img alt="Rust" src="https://img.shields.io/badge/Rust-2024-3776ab" />
  <img alt="C backend" src="https://img.shields.io/badge/backend-C%20%2B%20WASM%20%2B%20VM-18181b" />
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MITNC--1.0-18181b" /></a>
</p>

<p align="center"><strong>What a program means must be exactly what it says.</strong></p>

<p align="center">
  Ming is a programming language designed for <strong>AI–human collaboration</strong>: no implicit conversions, no null, no silent overflow, no hidden control flow — and verification feedback exposed as machine-consumable protocols.
</p>

## v1.27.4 Update · P4 performance/memory/size + Phase A (LSP/MCP/C subset/Web guards) + experimental Phase B M1

- **P4 · Performance, memory and size** — Web target runtime tree-shaken by actual wasm imports (`ming-web.js` 27.0–28.4KB, `index.html` 36.6–38.5KB; `web_test` 121, `playground_test` 96 with ≤30000B/≤40000B guards); `ming perf` 6→16 metrics + MCP warm driver (§145 33 checks); memory slice (lexer operator table/interning, lazy source-line cache, checker empty-Map removal; §161 7 checks); wasm correctness/eligibility fixes (str comparison import index, `str(x)`, range for, empty `Vec[str]`+len/is_empty, `str(...)` eligibility; §166 +5).
- **Phase A · Feedback latency and C subset** — A3a LSP analysis/diagnostic/query memoization + hardening (bigint stat+sha256 dependency validation, nested missing imports, LRU; `lsp_flow` 15→29); A3b MCP resident static-tool worker + hardening (`bin/ming-worker.js`, per-flag allowlist, timeout tree-kill/restart, crash fallback, 12-env strip; `mcp_test` 103, `mcp_worker_test` 79; warm `ming_check` ~2ms); A1a complete C static-subset `Vec[str]` (get/pop/`Option[str]`/for-in/index assignment/signatures/mut deep-copy); A1b C string methods (`split`/`chars`/`parse_i64`/ASCII case) + `for-in <call expr>`, unlocking bench #4 word-count cc leg; A2 Web/AOT size-guard finish (`planWebRuntimeImports`, valtype 0x63/0x64 rejection, `web_test` 121→140, perf_trend size observation).
- **Phase B M1 (experimental track)** — native `mingrt` runtime + Ming-subset artifact compiler prototype (`runtime/mingrt/`, standalone `ming-native-artifact/1`, ADR-039; default off/opt-in, not in the main suite/CI; gcc/clang canonical + optional experimental FTLC 0.5.0 dual-build byte parity; standalone `tests/native_runtime_test.mjs` 260/0 with FTLC / 206+1 skip without; M2/M3 not started).
- **Verification and honest boundaries** — regression suite **2938 checks** (§1–§166, 165 sections, §163 reserved; P4-A1a/P4-A1b move §166 16→28); `docs_check` 30/30, `known_defects` 18, `coverage_gate_test` 49/49; support matrix 26 forms × 5 columns = 130 cells; no new diagnostic codes, zero third-party runtime deps; ADR-037 M1, P2-3a2a lstat parity, npm publication, Marketplace, hosted playground, real VS Code host verification and external LLM/agent evaluation remain not performed / pending external work.

[See full version history →](README.md#version-updates)

## v1.27.3 Update · P1–P3 batch: CI infrastructure, security/metadata hardening, C eligibility expansion, distribution/editor/ADR rulings

- **P1 · CI and test infrastructure** — CI matrix expanded to Node 18/20/22/24 (Node 18 is an EOL smoke-only signal) + `typecheck` job (pinned TypeScript 5.9.3 dev-only tool, zero runtime deps) + nightly random-seed job + `coverage` job (windows-latest + Node 24 full instrumentation + per-file line/function ratchet; 31 files **91.5% lines / 93.3% functions**) + `perf-trend` job; the test suite is split via `tests/sections/manifest.json` into 165 sections / 8 parallel groups (check count and numbering unchanged); new §161 property tests (fmt idempotence / diagnostics preservation / parse round-trip / run determinism).
- **P2 · Metadata single source and security boundaries** — `src/stdmeta.js` `STD_SURFACE` single source + `src/typestr.js` leaf cycle break (§162 guard; `ming api` output byte-identical); fs authorization path lexical normalization (`\`≡`/`, `.`/`..` folding, directory self-match, win32 ASCII case folding, leading `..` cannot escape upward, C explicit lengths against NUL truncation; §164 three-leg parity); C net authorization-gate parity (userinfo fail-closed / case-insensitive host+scheme); exec allow exact argv templates; explicit unbounded design for non-parameterized effects + M2008 locking; MCP hardening flags `--timeout`/`--root`/`--no-exec` (`--root` is a tool-argument path fence, **not an OS sandbox**; `tests/mcp_test.mjs` 103 checks).
- **P2 · Standard library and multi-engine expansion** — `Map[K,bool].add(k)`/`remove(k)` convenience mut methods (§165); wasm `std.math` completes `min`/`max`/`pi`/`e` (22→26 imports, no `--strict-wasm` fallback); C static subset adds local `Vec[str]` (annotations/literals/push/join + value-position `str(x)`, §166; unreleased P4-A1a completes get/pop, `Option[str]`, for-in, index assignment, function signatures and mut deep-copy, §166 16→22; unreleased P4-A1b adds `str.split/chars/parse_i64/to_upper/to_lower` (ASCII literal) and for-in call expressions, unlocking bench #4 word-count cc/native path, §166 22→28; contains/reverse, loop-body iterator reassignment, parse_f64 and other methods remain named C1 rejections); support matrix expanded to **26 forms × 5 columns = 130 cells**.
- **P3 · Productization and rulings** — static playground generator (`--target web` precompiles 4 curated examples, self-contained offline; `tests/playground_test.mjs` 96 checks including P4-4 artifact size baselines; unreleased P4-A2 adds web_test tree-shake fallback/unknown-import/valtype direct tests 121→140 and perf_trend size observation); reproducible reference evaluation report + external-agent run playbook (`docs/eval-reference-report.json`; **reference-corpus self-check only, not an external-model evaluation**); release package completeness/`SHA256SUMS`/npm-not-published status/cross-compile and SEA distribution limits docs; VS Code extension scaffold (offline protocol bridge + mock host; **real host unverified, unpackaged, not on Marketplace**); ADR-037 M0 ruling (direction approved, syntax deferred sidecar-first, **M1 not started**) + ADR-038 fs symlink policy ruling (lexical authorization kept + documented residual; **P2-3a2a lstat parity pending**); known-defects ledger 15→**18** items.
- **Real CI fixes** — `__flushAndExit` drains async pipe stdout/stderr before exit (macOS truncation); §154 realpath normalization; coverage baseline refreshed from a fresh full instrumented run; §124 v124.9 browser smoke retry/timeout loosened and coverage failure tail diagnostics enlarged.
- **Honest boundaries** — external LLM/agent evaluation, R-21 third-party adoption, actual npm publication, Marketplace listing, hosted playground and real VS Code host verification are not performed / pending external work; no new diagnostic codes and zero third-party runtime deps; regression suite **2938 checks** (§1–§166, 165 sections, §163 reserved; unreleased P4-A1a/P4-A1b §166 16→28).

[See full version history →](README.md#version-updates)

## v1.27.2 Update · P0 batch: correctness fixes and governance gates

- **R2 · Map integer-key type fidelity** — integer keys in `keys` / `values` / `items` / `debugStr` / `for-in` display as integers and keep narrow width/sign (`Map[u8,str]` → `{1: "a", 200: "b"}`; `Map[f64,*]` integer-valued keys stay float `{1.0: "a"}`; i64 keys >2^53 stay exact); wire/AOT `kt` preserves the key tag across tasks while old wire/artifacts keep the old heuristic (§158, 11 checks; ruling in `docs/adr-036-std-expansion.md` §8).
- **#77 · Module const allocation billing parity** — compile-time `constBilling` capture + VM replay on first `OP.CONST` materialization into the same `chargeAllocBytes` sink; `--max-alloc` and `--mem-report` agree across tree / `--no-wasm` / default (VM+wasm); optimizer guards + additive AOT artifact `constBilling` (§160, 12 checks).
- **Machine-readable known-defects ledger** — `docs/known-defects.json` + validator `tests/known_defects.mjs` (§159, 5 checks; `docs_check` item 10); stale "unfixed" entries #58 (§90 v90.11/v90.12, v0.83 cc residual) and #93/#94 (§115 v115.34–v115.40, v1.02.5) corrected to fixed regression anchors.
- **Docs and governance gates** — support-matrix refresh + freshness assertion (`docs_check` item 11), historical snapshot markers + `docs/plan.md` header/plan placement (item 12), `SECURITY.md` / `CONTRIBUTING.md` / `CHANGELOG.md` + package metadata (item 13), `docs/improvement-plan.md`; `docs_check` 26 → 30 assertions; regression suite **2840 checks** (§1–§160).

## v1.27.1 Update · Security Fix, Verification Infrastructure and Hot-Path Offload

- **N-1 security fix** — `net(host=...)` / scheme authorization re-checks host + scheme on every redirect hop (manual follow ≤20 hops / proxy ≤6; userinfo fail-closed; cross-origin strips `Authorization` / `Cookie` / `Proxy-Authorization`; §150, 43 loopback checks).
- **Targeted verification work** — `ming check --contract-coverage` (counts `requires`/`ensures` declarations, not proof), `scripts/verify-proof.mjs` external proof verification entry, and the Rattle follow-up 4–6 evaluation.
- **Hot-path offload** — C-backend eligibility expanded (empty `Vec[i64]` literal enters the AOT subset) + `ming build --target native` static-subset AOT executable (same C emission source as `ming cc`; not a whole-language JIT).
- **Same-version addendum · LLM research support M1–M3** — `scripts/eval.mjs`, `scripts/llm-cassette.mjs`, `tests/eval-corpus/`, `docs/eval-protocol.md` (§155–§157, 57 checks; 2812 total at release / §1–§157; later expanded to 2840 checks / §1–§160 by §158–§160).

[See full version history →](README.md#version-updates)

## Contents

<p align="center">
  <a href="#project">Project</a> ·
  <a href="#technology">Technology</a> ·
  <a href="#features">Features</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#agent">AI Collaboration</a> ·
  <a href="#docs">Docs</a> ·
  <a href="#status">Status</a> ·
  <a href="#version-updates">Version Updates</a> ·
  <a href="#community">Community &amp; License</a>
</p>

---

<a id="project"></a>

## Ming in one minute

[Quick Start](#quick-start) · [Language quick reference](docs/quickref.md) · [Full user guide](GUIDE.md) · [Examples](examples/) · [Releases](https://github.com/coolinger2019-wq/aicode/releases/latest)

> **Three capability tiers** (see [docs/design.md §4.1](docs/design.md)): **language kernel** (syntax / types / effects / determinism, byte-for-byte consistent across engines) · **standard library** (`std.*`, signatures are permissions) · **official host drivers** (narrow boundary, gate-able, testable; **Ming only orchestrates, never implements**).
> Headless browser automation belongs to the third tier: the fixed statement is "**Ming orchestration + host browser driver**", not "pure Ming headless browser". The driver is a separate Node process (`examples/browser_auto_cdp.mjs`); the orchestration layer is Ming (`examples/browser_auto*.ming`).

Every design decision in Ming answers one question: *how do we make it harder for generative AI to write wrong code, and easier to verify what it wrote?*

- **Explicit** — no implicit conversions, no null (`Option[T]`), no truthiness, no operator overloading, explicit `mut`.
- **Safe** — overflow, division by zero, out-of-bounds, and missing keys panic predictably with source locations and stable error codes; disk/network/process capabilities must be declared as `fs` / `net` / `exec` effects; `Untrusted[T]` taint tracking reaches sinks.
- **Deterministic** — Maps keep insertion order, evaluation is left-to-right, overflow behavior is defined, `ming fmt` produces one canonical style; tree / VM / WASM / C backends agree on semantics by contract.
- **Verifiable** — `requires` / `ensures` / `invariant` runtime checks + static verification + a QF_LIA proof subset; `--proof-report`, `--proof-format smt-lib|cert`, and `--verdict` emit independently checkable artifacts.
- **Machine-friendly** — every tool supports `--json`; stable diagnostic codes (`M1xxx–M4xxx` / `W3xxx`) carry hints and structured fix prescriptions; `ming doc` extracts `///` docs; LSP / Agent protocol / Skill are built in.
- **Multiple backends** — default bytecode VM (with WASM tier), reference tree-walking interpreter, `ming cc` C backend, `ming build --target native` static-subset AOT, and an offline Web target.

---

<a id="technology"></a>

## Technology

```text
  .ming source
     │
     ├─ lexer → parser → checker ── types / effects / contracts / taint / exhaustiveness
     │                              │
     │        ┌─────────────────────┼─────────────────────────┐
     │        ▼                     ▼                         ▼
     │   tree interpreter      bytecode VM + WASM tier     C backend (ming cc)
     │   (semantic reference)  (default engine)           └─ native subset AOT / Web target
     │        └──────────── differential tests × fuzz: semantic contract ────────────┘
     ▼
  diagnostics (M1xxx–M4xxx / W3xxx) · proof/verdict artifacts · LSP · Agent protocol · REPL · self-hosted tools
```

Ming treats **language semantics** and **verification feedback** as two sides of the same product:

- **Multi-engine consistency is a contract**: the tree interpreter is the readable reference; the bytecode VM is the default runtime; the WASM tier covers common numeric/container shapes; the C backend emits native code inside an explicit eligibility subset. Every divergence is named, registered, and locked by differential tests.
- **Effects and capabilities are minimal by default**: `with io`, `with fs(...)`, `with net(...)`, `with exec(...)`, `with unsafe`, and `with ffi` propagate through signatures; a dangerous capability is unreachable unless declared.
- **Contracts and proofs are layered**: runtime contracts (M4015) remain; static checks (M3040–M3042) produce counterexamples; bounded linear-arithmetic proof (M3045 / W3105) proves only what it can, and never assumes "unproven".
- **Taint starts at the language level**: `Untrusted[T]` labels argv / env / file / network / process input, `std.unstr` provides explicit sanitizers, and sinks reject raw taint with M3049.
- **Honest boundaries**: the threat model and verification results are not a formal proof; C / native / WASM cover eligible subsets and reject or fall back by name when unsupported; `eval` payload is not an OS sandbox; VM micro-optimizations reach ~1.26× (not 10×).

Details: [docs/design.md](docs/design.md) · [docs/threat-model.md](docs/threat-model.md) · [docs/proof-protocol.md](docs/proof-protocol.md) · [docs/verdict.md](docs/verdict.md) · [GUIDE.md](GUIDE.md).

---

<a id="features"></a>

## Features

| Feature | What it means |
|---|---|
| **Explicit** | No implicit conversions, no null (`Option[T]`), no truthiness, no operator overloading, explicit `mut` |
| **Effect system** | Side effects are declared and propagated: `fn f() with io, time { ... }`; pure functions are compile-time provable |
| **Contracts & static verification** | `requires` / `ensures` / `invariant`: runtime M4015 + static counterexamples M3040–M3042 + bounded proof M3045/W3105; cross-function summaries and loop/guard-sensitive proofs |
| **Safety** | Overflow / divide-by-zero / OOB / missing keys panic with location and code; capabilities unreachable by default |
| **Value semantics** | Assignment, argument passing, and capture are deep copies; no aliasing bugs, no data races |
| **trait + impl** | Methods on user types live in traits; prelude `Eq` / `ToStr`; generic bounds `[T: Eq]` checked at call sites |
| **Determinism** | Insertion-ordered Maps, left-to-right evaluation, defined overflow behavior, one canonical `ming fmt` style |
| **Multiple backends** | Default bytecode VM (with WASM tier), `--tree` reference interpreter, `--no-wasm` pure VM, `ming cc` C backend, `ming build --target native` / `web` |
| **FFI** | `extern "lib" fn symbol(...) -> T;` declaration; caller must declare `ffi` effect (M3029); C backend dlopen/dlsym, `ming cc --static` |
| **Controlled unsafety** | `with unsafe` double gate: signature declares `with unsafe` and pointer read/write/arg/container payload must sit inside `unsafe { ... }` (M3046); C backend only |
| **Concurrency** | `spawn` / `spawn_all` / `join` / `sync scope`: deterministic parallelism; Join handles cannot enter collections/structs (M3034) |
| **Taint** | `Untrusted[T]` labels external input; `std.unstr` sanitizers; sink checks M3049; `Untrusted[Json]`, response headers, `argv` carriers |
| **Machine-friendly** | All tools support `--json`; stable diagnostic codes with hints and structured fix prescriptions; `ming doc` |
| **Tooling** | `ming.toml` project mode, LSP diagnostics/hover/completion/goto-definition/document symbols, REPL, self-hosted `ming tools`, Agent Skill, `ming-mcp` |
| **Verifiable artifacts** | QF_LIA proof protocol, SMT-LIB 2.0 output, self-produced linear certificates, provenance manifest, unified `--verdict` JSON |

---

<a id="quick-start"></a>

## Quick Start

Requires **Node.js ≥ 18** (Windows / macOS / Linux), zero third-party dependencies; the C backend needs `gcc` / `clang`.

```bash
node bin/ming.js run examples/fizzbuzz.ming   # run
node bin/ming.js check your.ming --json       # type-check (JSON protocol)
node bin/ming.js test your.ming               # run test blocks
node bin/ming.js fmt your.ming --write        # canonical formatting
node bin/ming.js doc your.ming                # extract /// docs
node bin/ming.js cc your.ming                 # C backend: native binary
node bin/ming.js build --target web examples/web_fib.ming --out dist/web   # Web target: offline static site
```

On Windows you can also use `bin\ming.cmd`.

Minimal program:

```ming
fn main() with io {
    let name = "世界";
    let mut total = 0;
    for i in 1..11 {
        total += i;
    }
    print("你好，\{name}！1..11 的和是 \{total}");
}
```

```bash
$ node bin/ming.js run examples/hello.ming
你好，世界！1..11 的和是 55

$ node bin/ming.js check examples/hello.ming --json
{ "ok": true, "diagnostics": [] }
```

Editor integration:

```bash
node bin/ming.js lsp    # stdio JSON-RPC; diagnostics / hover / completion / goto definition / document symbols
```

A minimal zero-dependency VS Code extension scaffold is described in [docs/vscode.md](docs/vscode.md): offline protocol-bridge and mock-host tests pass, but it is **not verified in a real VS Code host, not packaged as `.vsix`, and not published to the Marketplace**.

Common project commands: `ming init` / `ming run` / `ming check` / `ming test` / `ming build` / `ming fmt` / `ming doc` / `ming repl` / `ming cc` / `ming tools`. See [docs/quickref.md](docs/quickref.md) for the single-file language reference and [GUIDE.md](GUIDE.md) for the full guide.

---

<a id="agent"></a>

## AI Collaboration & Toolchain

Ming treats the AI loop — *generate → check → fix* — as a first-class workflow:

- **Agent guide and Skill** — [AGENTS.md](AGENTS.md) records hard rules, commands, commit conventions, and pitfalls; [skills/ming/SKILL.md](skills/ming/SKILL.md) is a loadable Ming workflow SOP; [docs/quickref.md](docs/quickref.md) is the first-read language reference for agents and humans.
- **Machine-consumable feedback** — `check --json`, stable diagnostics + hints + fix prescriptions; `--proof-report` reports proof obligations; `--verdict` emits deterministic `ming-verdict/1` JSON (diagnostics / obligations / assumptions / engine status / not_claimed).
- **Agent-native protocols** — LSP (`ming/agent/*` methods), `ming-mcp` (`bin/ming-mcp.js` exposing check/run/test/api/explain/effects/doctor), `ming bridge extract --from ts|py|rust` external contract bridges, and `ming check --stub` contract satisfaction.
- **Headless browser & host drivers** — Ming orchestration + separate Node driver (`examples/browser_auto_cdp.mjs` + `examples/browser_auto*.ming`); see [docs/design.md §4.1](docs/design.md) for the host boundary.
- **LLM research support (experimental)** — `scripts/eval.mjs`, `scripts/llm-cassette.mjs`, `tests/eval-corpus/`, [docs/eval-protocol.md](docs/eval-protocol.md); this is a verification/evaluation/reward protocol, **not an OS sandbox**, with no built-in adapter/tokenizer.

---

<a id="docs"></a>

## Documentation

- **[GUIDE.md](GUIDE.md)** — user guide (syntax, types, stdlib, toolchain, AI usage, revision log)
- **[docs/quickref.md](docs/quickref.md)** — single-file quick reference (read first)
- **[docs/design.md](docs/design.md)** — design philosophy and language specification highlights
- **[docs/diagnostics.md](docs/diagnostics.md)** — stable diagnostic code table (M1xxx–M4xxx / W3xxx)
- **[docs/plan.md](docs/plan.md)** — implementation plan and current candidates / backlog
- **[docs/improvement-plan.md](docs/improvement-plan.md)** — v1.27.1 improvement plan (P0 released in v1.27.2; P1–P3 completed slices released in v1.27.3, with P2-3a2a / ADR-037 M1 still pending)
- **[docs/adr-037-loop-invariants.md](docs/adr-037-loop-invariants.md)** — explicit loop invariant annotations + optional external SMT/Why3 bypass ADR (P3-E; **M0 ruled 2026-12-28: direction approved, syntax deferred sidecar-first, implementation not started**; zero code / frozen protocol unchanged)
- **[docs/adr-038-fs-symlink-policy.md](docs/adr-038-fs-symlink-policy.md)** — fs symlink and Windows path-boundary ruling (ADR-038, ruled 2026-12-28: **lexical authorization kept + documented residual; P2-3a2a lstat parity pending; implementation not started**)
- **[docs/capabilities.md](docs/capabilities.md)** — capability matrix (55 rows, ≈85%)
- **[docs/threat-model.md](docs/threat-model.md)** — threat model: claims/non-claims, trusted base, known holes, AI-code threats (**not a formal proof**)
- **[docs/contract-coverage.md](docs/contract-coverage.md)** — contract coverage metric (declaration coverage, not proof)
- **[docs/native-target.md](docs/native-target.md)** — `ming build --target native` static-subset AOT
- **[docs/cross-compile.md](docs/cross-compile.md)** — cross-compile targets (`ming cc --target`) and SEA/native distribution limits (no prebuilt binaries; npm not published)
- **[docs/release.md](docs/release.md)** — release packaging flow, archive contents/checksums, and npm publication status (not published; local dry-run only)
- **[docs/vscode.md](docs/vscode.md)** — VS Code extension scaffold (preview): offline protocol-bridge and mock-host tests pass; real host unverified, unpackaged, not published
- **[docs/llm-research.md](docs/llm-research.md)** — LLM research support design draft (M0–M3)
- **[docs/eval-protocol.md](docs/eval-protocol.md)** — evaluation/reward protocol (experimental v1; §11 external-agent run playbook)
- **[docs/eval-reference.md](docs/eval-reference.md)** — reference evaluation report snapshot and boundaries (reference-corpus self-check, not an external-model evaluation)
- **[docs/proof-protocol.md](docs/proof-protocol.md)** — proof protocol and artifact formats
- **[docs/moltbook.md](docs/moltbook.md)** — community presence and discussion log
- **[docs/references.md](docs/references.md)** — reference language tracking (Jenny / Blood)
- **[skills/ming/SKILL.md](skills/ming/SKILL.md)** — Agent Skill: Ming workflow
- **[examples/](examples/)** — runnable example programs
- **[README.md](README.md) / [README.plain.md](README.plain.md)** — Chinese canonical README / plain Chinese introduction
- **[SECURITY.md](SECURITY.md)** — security disclosure and supported versions · **[CONTRIBUTING.md](CONTRIBUTING.md)** — contributing guide · **[CHANGELOG.md](CHANGELOG.md)** — changelog

---

<a id="status"></a>

## Status

| Item | Value |
|------|-------|
| Current version | **v1.27.4** (2026-12-29) |
| Regression suite | **2938 checks, all green** (§1–§166; 165 sections, §163 reserved; full run every time) |
| Differential fuzzing | fuzz, 3 seeds (44044/777/20261) × 40 — 0 divergences; proof_fuzz 100 cases, 0 false positives |
| Coverage | **91.8% lines / 91.1% functions** (31-file current baseline; full instrumented measurement on the v1.27.4 release tree: 29054/31644 lines, 1859/2040 functions; see docs/coverage-baseline.md) |
| Self-hosted tools | **20** (written in Ming; unified `ming tools` entry) |
| Capability matrix | 55 rows ≈85% ([docs/capabilities.md](docs/capabilities.md)) |
| Requirements | Node.js ≥ 18, zero third-party deps; C backend needs gcc/clang |
| Artifacts | `ming build` AOT bytecode (content-addressed cache); `ming build --target web` offline static Web target (`src/webtarget.js`, §147); `ming cc` native C |

Next: v1.27.4 released (2026-12-29: P4 performance/memory/size + Phase A A1a/A1b/A2/A3a/A3b + experimental Phase B M1; 2938 checks / §1–§166). Candidates: N-2 (check cache key includes compilerSourceHash), verdict consumption, C eligibility (remaining Vec[str]/closures/struct), native build cache/cross-compile, improvement-plan remainder P2-3a2a lstat parity / ADR-037 M1 ([docs/improvement-plan.md](docs/improvement-plan.md)); external: external LLM/agent evaluation, R-21 third-party adoption, npm publication, Marketplace listing, hosted playground, real VS Code host verification. Tracked by [docs/plan.md](docs/plan.md) §31–§33 and [plan.md](plan.md) §33–§34.

---

<a id="version-updates"></a>

## Version Updates

The full release history with per-version details is maintained in the Chinese README: [版本历史](README.md#version-updates). Recent highlights:

| Version | Date | Theme | Tests |
|---|---|---|---|
| v1.27.4 | 2026-12-29 | **P4 performance/memory/size + Phase A + experimental Phase B M1**: (1) **P4** Web target tree-shake (ming-web.js 27.0–28.4KB / index.html 36.6–38.5KB; web_test 121/playground 96 size guards); `ming perf` 6→16 metrics (§145 33); memory slice lexer/diag/checker (§161 7); wasm correctness/eligibility fixes (§166 +5). (2) **Phase A** A3a LSP memoization+hardening (lsp_flow 15→29); A3b MCP resident static-tool worker+hardening (mcp_test 103, mcp_worker_test 79, warm check ~2ms); A1a complete C `Vec[str]` (§166 16→22); A1b C string methods+bench #4 word-count cc leg (§166 22→28); A2 Web/AOT guard finish (planWebRuntimeImports/valtype 0x63|0x64, web_test 121→140). (3) **Phase B M1 (experimental)** `runtime/mingrt` native runtime + `ming-native-artifact/1` artifact compiler + ADR-039, gcc/clang canonical + optional experimental FTLC 0.5.0 dual-build parity, default off/not in main suite (standalone native_runtime_test 260/206+1 skip). (4) CI flake hardening (lsp_flow UTF-8 chunking/timeouts, §66 v66.8 413 RST race). No new diagnostic codes, zero third-party deps | 2938 |
| v1.27.3 | 2026-12-28 | **P1–P3 batch + real CI fixes**: (1) P1 CI/test infrastructure — Node 18/20/22/24 matrix (18 smoke), `typecheck`/nightly random-seed/`coverage` (per-file ratchet, 31 files 91.5% lines / 93.3% functions)/`perf-trend` jobs; suite split via `tests/sections/manifest.json` (165 sections / 8 groups, check count unchanged); §161 property tests (fmt idempotence / diagnostics preservation / parse round-trip / run determinism). (2) P2 — `stdmeta` `STD_SURFACE` single source + `typestr.js` leaf (§162); fs authorization path lexical normalization (§164); C net authorization-gate parity; exact argv templates for exec allow; explicit unbounded design for non-parameterized effects + M2008 locking; MCP `--timeout`/`--root`/`--no-exec` (103 checks); `Map.add/remove` (§165); wasm math `min`/`max`/`pi`/`e` (22→26); C local `Vec[str]` (§166); support matrix 25×5=125 cells. (3) P3 — static playground generator (88 checks); reference evaluation report + external-agent playbook (47 checks, not an external-model evaluation); release package completeness/SHA256SUMS/npm not published/cross-compile docs; VS Code scaffold (61 checks, mock host not real host); ADR-037 M0 sidecar-first (M1 not started) + ADR-038 (P2-3a2a lstat parity pending); known-defects 18 items. (4) Real CI fixes — macOS pipe flush `__flushAndExit`, §154 realpath, coverage baseline refresh, §124 v124.9 retry/timeout and coverage tail. No new diagnostic codes, zero third-party deps | 2910 |
| v1.27.2 | 2026-12-27 | **P0 batch (correctness fixes + ledger + docs/governance gates)**: R2 Map integer-key type fidelity (`__keyTy` tag; narrow width/sign; wire/AOT `kt`; §158, 11 checks); #77 module const allocation billing parity with tree (`constBilling` replay on first `OP.CONST`; `--max-alloc`/`--mem-report` agree across three legs; optimizer guards + additive AOT artifact; §160, 12 checks); machine-readable known-defects ledger `docs/known-defects.json` + validator (§159, 5 checks) with #58/#93/#94 corrected to fixed anchors; support-matrix refresh + freshness assertion, snapshot markers + plan header, `SECURITY.md`/`CONTRIBUTING.md`/`CHANGELOG.md` + package metadata (`docs_check` 26→30). No new diagnostic codes | 2840 |
| v1.27.1 | 2026-12-19 | **Cumulative release after 1.27.0**: N-1 redirect-hop authorization fix; contract coverage + external proof verification; C eligibility expansion + `ming build --target native`; LLM research support M1–M3 added under same version | 2755 |
| v1.27.0 | 2026-12-19 | Threat model + Agent Skill + unified `ming check --verdict`; retrospective of Wave 2/3/C1 follow-ups | 2649 |
| v1.26.0 | 2026-12-11 | Tree truly suspends: interpreter generatorization (ADR-033), M4021 retired | 2224 |
| v1.25.0 | 2026-12-10 | ADR-033 design: suspend-request shape and driver contract | 2192 |
| v1.23.0 | 2026-12-09 | Multi-pending hosts (ADR-032), M4025/M4026 | 2185 |
| v1.21.0 | 2026-12-09 | Host Future bridge (ADR-027/030), first real suspend/resume; tree rejects host fn | 2153 |
| v1.20.0 | 2026-12-09 | async/await language surface; Future[T]; M3058/M3059/M4018 | 2124 |
| v1.15.0 | 2026-12-05 | Headless browser toolchain (CDP driver, batching, incremental capture) | 2094 |
| v1.08.0 | 2026-11-28 | Ming Agent native protocol (LSP `ming/agent/*`) | 1939 |
| v1.00.0 | 2026-11-23 | 1.0 GA (rc.1 admission + rc.2 G8/scenario 5/5) | 1685 |
| v0.90.0 | 2026-11-19 | Engine consistency wave 3 | 1539 |
| v0.74.0 | 2026-11-16 | Inline assembly (`with asm`, C backend only) | 1164 |
| v0.61.0 | 2026-11-14 | Taint tracking minimal slice (`Untrusted[str]`) | 945 |
| v0.45.0 | 2026-11-10 | Contracts phase 1 (`requires`/`ensures`, invariant syntax) | — |
| v0.1.0 | 2026-09-27 | Initial MVP | — |

---

<a id="community"></a>

## Community & License

- **Issues / pull requests**: [GitHub Issues](https://github.com/coolinger2019-wq/aicode/issues) · [Pull Requests](https://github.com/coolinger2019-wq/aicode/pulls).
- **Collaboration guide**: [AGENTS.md](AGENTS.md) · [skills/ming/SKILL.md](skills/ming/SKILL.md) · [CONTRIBUTING.md](CONTRIBUTING.md).
- **Security / changelog**: [SECURITY.md](SECURITY.md) (private disclosure and supported versions) · [CHANGELOG.md](CHANGELOG.md) (release summaries).
- **License**: all original software, documentation, examples, and tools in this repository — including Ming — are licensed under the **MIT + NO CLAUDE License (MITNC-1.0)**: MIT terms for everyone except Anthropic, PBC and its affiliates, and systems operated by or on behalf of Anthropic (including Claude). Full terms in [LICENSE](LICENSE); SPDX: `LicenseRef-MITNC-1.0`. Third-party dependencies/material keep their own licenses.
- **Design principles**: explicit beats terse · safe by default · side effects visible · deterministic · optimized for the verification loop · one way to write it.
