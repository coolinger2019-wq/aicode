# Ming (明) Programming Language

> **明** — what a program means must be exactly what it says. No implicit conversions, no null, no silent overflow, no hidden control flow.

**Language / 语言:** [中文](README.md) · **English** · [中文 · 人话版 (plain Chinese)](README.plain.md)

Ming is a programming language designed for **AI–human collaboration**. Every design decision answers one question: *how do we make it harder for generative AI to write wrong code, and easier to verify what it wrote?*

## Why Ming

The failure modes of AI-written code are highly concentrated: implicit type conversions, truthiness, null propagation, silent overflow, aliased mutable state, forgotten semicolons. Ming eliminates this entire class of problems **at the language level**, and turns verification feedback into a machine-consumable protocol:

```ming
fn main() with io {
    let name = "世界";
    let mut total = 0;
    for i in 1..11 {
        total += i;
    }
    print("你好, \{name}! 1..11 的和是 \{total}");
}
```

```bash
$ node bin/ming.js run examples/hello.ming
你好, 世界! 1..11 的和是 55

$ node bin/ming.js check examples/hello.ming --json
{ "ok": true, "diagnostics": [] }
```

## Core features

| Feature | What it means |
|---------|---------------|
| **Explicit** | No implicit conversions, no null (use `Option[T]`), no truthiness, no operator overloading, `mut` is explicit |
| **Effect system** | Side effects must be declared and propagated: `fn f() with io, time { ... }`; pure functions are compile-time provable |
| **Cross-function contracts** | `requires`/`ensures`/`invariant`: runtime checks (M4015) + static verification (M3040/M3041/M3042) + bounded static proof (M3045/W3105) with `--proof-report`; "unproven" is never assumed |
| **Safety** | Integer overflow / division by zero / out-of-bounds / missing keys all panic — predictably, with source locations and stable error codes; dangerous capabilities (disk/network) are unreachable unless declared as `fs`/`net` effects |
| **Value semantics** | Assignment, argument passing and capture are deep copies — no aliasing bugs, no data races |
| **trait + impl** | Methods on user types must be defined in traits; built-in `Eq` / `ToStr`; generic bounds `[T: Eq]` checked at call sites |
| **Determinism** | Maps keep insertion order, evaluation is left-to-right, overflow behavior is defined, `ming fmt` produces one canonical style |
| **Machine-friendly** | Every tool supports `--json`; stable diagnostic codes M1xxx–M4xxx / W3xxx with hints and fix prescriptions |
| **Multiple backends** | Tree-walking interpreter / bytecode VM (with WASM tier) / native C backend (`ming cc`); differential testing across engines is part of the semantic contract |
| **Taint tracking** | `Untrusted[T]` labels untrusted input (argv/env/fs/net/proc); sanitizers in `std.unstr`; M3049 at sinks |

## Quick start

Requires Node.js ≥ 18 (Windows / macOS / Linux). No third-party dependencies.

```bash
node bin/ming.js run examples/fizzbuzz.ming   # run
node bin/ming.js check your.ming --json       # type-check (JSON protocol)
node bin/ming.js test your.ming               # run test blocks
node bin/ming.js fmt your.ming --write        # canonical formatting
node bin/ming.js doc your.ming                # extract /// docs
node bin/ming.js cc your.ming                 # C backend: native binary (needs gcc/clang)
```

On Windows you can also use `bin\ming.cmd`. Editor integration: `node bin/ming.js lsp` starts the language server (stdio JSON-RPC; diagnostics/hover/completion/goto-definition/document symbols).

## Documentation

- **[GUIDE.md](GUIDE.md)** — user guide (syntax, types, stdlib, toolchain, AI usage; includes the revision log). *Chinese.*
- **[docs/design.md](docs/design.md)** — design philosophy and language specification highlights
- **[docs/diagnostics.md](docs/diagnostics.md)** — stable diagnostic code table
- **[docs/plan.md](docs/plan.md)** — implementation plan (currently **round §4.15** + **§4.16 compiler-level optimization (T6)**: assessment-driven consolidation — controlled experiment / language freeze → 1.0-rc / scenario pilots / engineering hardening / benchmarks; T6 measure→folding/DCE/peephole→copy elision→VM inline caches; self-hosted compiler remains gated)
- **[docs/capabilities.md](docs/capabilities.md)** — capability matrix (55 rows, ≈85%)
- **[docs/moltbook.md](docs/moltbook.md)** — community presence and discussion log (Moltbook)
- **[AGENTS.md](AGENTS.md)** — collaboration guide for AI agents (hard rules, commands, commit conventions, known pitfalls)
- **[docs/threat-model.md](docs/threat-model.md)** — threat model: what is and is not claimed, 14-item trusted base, known holes, AI-generated-code threat model (**not a formal proof**)
- **[docs/contract-coverage.md](docs/contract-coverage.md)** — contract coverage metric (`ming check --contract-coverage`; counts `requires`/`ensures` declarations — coverage is not proof)
- **[docs/rattle-followup-eval.md](docs/rattle-followup-eval.md)** — follow-up evaluation of items 4–6 (verification depth / performance route / linear resources)
- **[docs/native-target.md](docs/native-target.md)** — native target (`ming build --target native`): C-backend static-subset AOT to a local executable (same eligibility source as `ming cc`; unsupported shapes are named errors; not a whole-language JIT)
- **[docs/llm-research.md](docs/llm-research.md)** — LLM research support design draft (draft / not implemented): A = numeric stack not pursued; B = Ming as a verification/evaluation/sandbox/verifiable-reward environment for LLM code-generation and agent research (M0–M3)
- **[docs/eval-protocol.md](docs/eval-protocol.md)** — evaluation/reward protocol (experimental v1): `scripts/eval.mjs` (sandbox/reward entry + `ming-eval-report/1` + manifest + `--compare`), `scripts/llm-cassette.mjs` (LLM call record/replay), `tests/eval-corpus/` corpus (not an OS sandbox; no built-in adapter/tokenizer)
- **[skills/ming/SKILL.md](skills/ming/SKILL.md)** — Agent Skill: Ming workflow SOP (loadable per Agent Skills; see [skills/README.md](skills/README.md))
- **[examples/](examples/)** — runnable example programs
- **[README.plain.md](README.plain.md)** — plain-language Chinese introduction

> The canonical documentation is Chinese-first; this English README mirrors the essentials. For the complete per-version changelog see [README.md](README.md#版本历史).

## Status

| Item | Value |
|------|-------|
| Current version | **v1.27.1** (2026-12-19) |
| Regression suite | **2812 checks, all green** (§1–§157; full run every time) |
| Differential fuzzing | fuzz, 3 seeds (44044/777/20261) × 40 programs — 0 divergences; proof_fuzz 0 false positives |
| Coverage | **95.1% lines / 90.9% functions** (v0.96 refresh 2026-11-20; 16 files incl. opt.js 99.3%/100%; vm.js functions 76.6%) |
| Self-hosted tools | **20** (written in Ming; unified `ming tools` entry) |
| Capability matrix | 55 rows ≈85% ([docs/capabilities.md](docs/capabilities.md)) |
| Requirements | Node.js ≥ 18, zero third-party deps; C backend needs gcc/clang |
| Artifacts | `ming build` AOT bytecode (content-addressed cache); `ming build --target web` offline static web target (`src/webtarget.js`, §147); `ming cc` native C |

## Version history (recent)

Strictly descending. Full table and per-version details: [README.md](README.md#版本历史).

| Version | Date | Theme | Tests |
|---------|------|-------|-------|
| v1.27.1 | 2026-12-19 | **Cumulative release after 1.27.0 (security fix + verification infrastructure + hotspot offload)**: ① **N-1 security fix** — `net(host=...)`/scheme authorization now re-checks host+scheme on every redirect hop (direct manual follow ≤20 / proxy ≤6; userinfo fail-closed; cross-origin strips Authorization/Cookie/Proxy-Authorization; §150, 43 loopback checks; closes the 1.27.0 known boundary) ② **Targeted verification work** — `ming check --contract-coverage` (§151, 24 checks; counts requires/ensures declarations, not proof) + `scripts/verify-proof.mjs` reproducible external proof verification (§152, 7 checks; cert_check + z3_check + Python verify_cert; z3/python missing → skipped) + [docs/rattle-followup-eval.md](docs/rattle-followup-eval.md) (items 4–6: no proof-assistant pivot / performance route / keep ADR-035 deferred) ③ **Hot-path offload** — C-backend eligibility: empty `Vec[i64]` literal (push loops can be AOT-compiled; §153, 10 checks; `Vec[u8]` let annotation was reverted after review found silent u8 arithmetic divergence; container equality/comparison now named C1 rejections; wasm already covers the five O0.2 bench programs) + **`ming build --target native`** static-subset AOT (§154, 22 checks; same C emission source as `ming cc`; default `<cwd or project root>/dist/native/<base>.c + <.exe>`; unsupported shapes named C1 error with no artifacts; not a whole-language JIT; [docs/native-target.md](docs/native-target.md)) ④ Docs: threat model, Agent Skill, contract-coverage, follow-up evaluation, native target, GUIDE/quickref/README/AGENTS synced. Honest limits: VM micro-opts remain ~1.26× (not 10×); native is C static subset only (3M-loop microbench 16.2ms vs VM 557.8ms ≈34.5×, one-machine microbenchmark, not a general promise); `perf` unsupported under SEA; threat model is not a formal proof | 2755 |
| v1.27.0 | 2026-12-19 | **Three items borrowed from Rattle + 1.27 release**: ① **threat model** [docs/threat-model.md](docs/threat-model.md) (claims/non-claims, 14-item trusted base, known holes, AI-code threat model; not a formal proof) ② **Agent Skill** [skills/ming/SKILL.md](skills/ming/SKILL.md) (368-line workflow SOP + skills/README.md, Agent Skills frontmatter) ③ **unified verdict artifact** `ming check --verdict [--verdict-out <path>]` (`src/verdict.js`, deterministic `ming-verdict/1` JSON: diagnostics / obligations proven·violated·unproven / assumptions stubs·extern_fns·host_fns·unsafe·asm·flags / engines wasm status / not_claimed·not_checked; bypasses the check cache; §149 36 checks). Also covers the v1.26.x line delivered since 1.26.0: Wave 2 B1/B2/B3/B5, Wave 3 C1–C4, C1 follow-ups (check cache §148, VM hot-path 1.26x, Node SEA). Honest limits: VM micro-opts did not reach 10×; `perf` is unsupported under SEA; the threat model is not a formal proof. **Known security boundary N-1**: `net(host=...)`/scheme authorization checks only the initial URL; 3xx redirects are not re-checked (`docs/plan.md` §25, P1, registered unfixed, priority after release; `docs/threat-model.md` §4.5) | 2649 |
| v1.26.0 | 2026-12-11 | **Tree truly suspends = interpreter generatorized** (ADR-033 step 2; the end of `M4021`). **14 methods → `function*`** · **97 `yield*`** · **14 arrow callbacks rewritten as explicit `for`** (`yield*` cannot appear in a callback body) · `runMain` becomes a **driver** (`#pump`; the main evaluation generator *is* the single `callUser` inside it). **Suspend shape = the ADR-032 model**: `callHostPortTree` on a thenable **only allocates the handle and returns it**; the suspend point is in **`Await`**; `deepCopy` **passes `hostfuture` through by identity** (copying would leave the variable pending while the table entry is already `value` → silent hang). So `let f = port(); let x = await g();` now yields **M4026** on tree too (previously structurally unreachable, and a never-settling port would **hang**). **Boundary adapters (S6b)**: bytecode calls `callMethod`/`callUser` expecting a *value* while the tree chain expects a *generator* — `genOfValue` + `driveTreeGen` (suspend ⇒ M4024, and **`gen.return()` first** to unwind its `finally`), **exhaustively 6 sites across 3 files** (`vm.js` 4 + **`compiler.js` compile-time const eval** + **`repl.js` REPL eval**; the last two prove the architect's enumeration was incomplete, so the A11 lock **scans the whole repo**). **Forbidden zone = `dispatchDepth`, single guard site `callMethod`** (boundary = method dispatch + HOF, **not all closures**; the VM's only driver push is `execLoop` and bytecode `OP.CALL` is trampolined, so a plain call chain is not a boundary — the original `callbackDepth` draft would have flagged `await_chain_three_deep` with a **false M4024**). **Review MAJOR-1 fixed a fail-open**: tree lacked `M4020` ⇒ same program VM exit 101 / tree exit 0; `hostSuspendCount`/`maxHostSuspends` moved to the base class, `M4020_MSG` single-sourced, falsification lock added. `M4021` **retired** (number kept, never reused). `sort_by` now uses **stable merge** (element order equivalent; comparison count/order differ; a non-consistent comparator changes element order vs v1.25 — documented). Two user-visible changes: `--tree --host` truly suspends · `await` directly in a method body goes M4021 → **M4024** | 2224 |
| v1.25.1 | 2026-12-10 | **Host Future core moved down into the base class + §133 corpus + two rounds of criterion calibration** (behavior-neutral, `2192 → 2194`). `hostRejectMessage` / `hostPendings` init / `hostReadyValue` / `checkAbandonedHostFutures` / `hostPendingLimit` / `hostReservePending` moved from `vm.js` into base `Interp` (`vm.js` net −99 lines): the next step needs the *same* mechanism; importing back would be an ESM cycle, duplicating it would be two copies of one protocol. **Most critical invariant**: the `reqId` allocation site cannot move — synchronous ports consume an id too; measured `now(1)+await later(2)` ⇒ `reqId=2` (moving it into reserve would make it 1, and v129.1/v131.1/v129.4 anchor on that number). **Two independent reviews overturned two designs**: ① the forbidden-zone mechanism went `callbackDepth` (all closures) → **`dispatchDepth` (single guard site: `callMethod`)** — the VM's only driver push is in `execLoop`, and bytecode `OP.CALL` is **trampolined**, so a plain call chain is *not* a boundary (the first draft would have flagged `await_chain_three_deep` as a false M4024); ② **§7 has four delegation sources, not three** (`main → method body → await` also delegates to tree on the *VM* leg, reporting `M4021` today and `M4024` after step 2 — registered as ADR §8.1 and pinned by `a5_method_direct_await.ming`). Measured: `await` inside a HOF callback is rejected at **check time with M3002** — unreachable from the language surface. Adds **v132.8/v132.9 source-level static locks** (`driverBaseStack.push` exactly 1 / `execLoopCore` body references `this.callCompiled(` 0 times) | 2194 |
| v1.25.0 | 2026-12-10 | **ADR-033: suspend-request shape and driver contract for tree generatorization** (design only; `src/` untouched; 2192 checks unchanged). Three decisions had to be made up front: ① the shape of what `yield` emits ② who pumps (`runMain` returning a generator would break five call sites at once) ③ the forbidden-zone rule (generatorization *would* let tree suspend inside HOF callbacks where the VM cannot — a **capability expansion**, and a one-way door). Rulings S1–S8: **suspend request ≡ VM `pauseReason` verbatim** (zero driver changes; `Interp.callStack` already exists with the same `{name, span}` shape) · normalization stays engine-side (the generator only ever sees Ming values) · `runMain` stays a **plain function with an internal pump** (R1–R7) · **forbidden zone unchanged** (`M4024` same code/text/position, guarded by `callbackDepth`) · the 14 callback sites split **two ways** (11 argument evaluations are *not* forbidden / 3 real HOF callbacks are) · `VMInterp`'s four overrides **stay drivers** · **`M4021` retired** (the only user-visible change) · probe face 2 goes single-arm → **dual-arm**. **The ADR's own numbers were corrected by the inventory**: first draft said 15/98, actually **14 generators + 97 keys** (`runMain` is the driver); the inventory schema now separates `interpDrivers` / `vmOverrideDrivers` / `roles`. **Atomicity**: there is no runnable intermediate state, so it must be one atomic diff — which is exactly why the criterion was built first | 2192 |
| v1.24.0 | 2026-12-10 | **Tree generatorization, step 1 = equivalence skeleton** (criterion first; `src/interp.js` **untouched**): the failure mode of generatorization is **silent wrong values** (one missed `yield*` → the call site takes a generator as a value; `if(x)` becomes always-true), so "missed" is turned into a structural red light first. Measured: **15** continuation-carrying methods, **98** call sites that must `yield*` (**14** of them inside arrow callbacks and therefore requiring a rewrite into loops), **65** leaves, **0** alias refs. Three faces: ① static inventory lock (`tests/tree_gen_inventory.json`, key=`method|callee|ordinal`); ② runtime leak probe (wraps 15 methods + 4 `VMInterp` overrides over 15 programs: **0** generator returns, non-invasive); ③ differential / suspend-sequence equivalence = interface reserved. **4 falsifications all proven red** (missed `yield*` / leaf wrongly generatorized / set drift / generator in value position). §132 adds 7 checks; **2192 green** | 2192 |
| v1.23.0 | 2026-12-09 | **Multi-pending hosts** (ADR-032): lifts the v1.21 single-pending limit (`M4023` **retired**, code number kept and not reused). `hostPending` (single handle) → **`hostPendings: Map<reqId, handle>`** with an **explicit three-state** handle `pending/value/error` (replacing the `settled`/`settledByReject` booleans); resume contract is now **`resumeWith(value, reqId)`**. The driver `Promise.race`s all in-flight promises and **marks only, never injects** — injection happens only at the moment that `reqId` is actually awaited, otherwise the value lands on the wrong stack slot. **The payoff is latency overlap, not concurrency** (still exactly one driver at a time). New **M4025**[host-pending-limit] (cap 256, injectable) / **M4026**[host-future-abandoned] (unconsumed future when `main` returns). §131 adds 11 checks, v129.7 rewritten for the retirement; **2182 green** | 2185 |
| v1.22.0 | 2026-12-09 | **tree supports synchronous hosts** (ADR-031): tree's rejection narrowed from "declaration site" to "actual suspension point" — `await` has been an **identity** in tree since v1.20, so when ports return **ready values** tree needs no suspension at all, only call-site dispatch. tree now **really executes** sync-host programs with stderr **byte-identical** to the VM (M4019/M4022/M4002); only an **unresolved Promise** yields `M4021` (new text, span = **call site**). **This changes the boundary from static to dynamic** (cost: whether a program can run on tree depends on host synchronicity — registered). §130 adds 15 checks, v129.14 updated to the new semantics; **2169 green** | 2171 |
| v1.21.1 | 2026-12-09 | **CI matrix fix**: added a Node >= 22 guard to `v124.9 browser_auto_cdp smoke` — the CDP driver needs a global `WebSocket` (Node 22+), but the CI matrix includes node 18/20 and GitHub runners **preinstall Chrome**, so the old guard (browser presence only) took the real-run branch on 18/20 and hard-failed on the missing `WebSocket` (CI #181/#182: **611 passed / 1 failed**, that single red was this check, two releases in a row). It now skips **by name** on an unmet environment precondition (same discipline as "no browser" / "no compiler"). Verified by running the whole suite with `globalThis.WebSocket` deleted: **2169 passed / 0 failed** (equivalent to the CI 18/20 environment; §124 9/9), while the driver still exits 0 with `ok:true` when WebSocket is present | 2153 |
| v1.21.0 | 2026-12-09 | **Host Future bridge** (ADR-027 §7.3 item 4 = option B): `host fn` declaration + `--host` driver + `OP.AWAIT` gives **v1 its first real suspend/resume** (`runMain` returns in 1ms; the host Promise resolves 40ms later); **zero replay** (`ip` advances past AWAIT, each suspend point calls the host exactly once, `reqId` unique); value injection uses two ordered normalizations (`V.int` then narrow `normBindValue`; injecting `300` into `u8` gives M4002); single pending suspend (M4023 checked before dispatch), limit 100000 (M4020, exercised to 100001); six codes `M4019`/`M4020`/`M4021`/`M4022`/`M4023`/`M4024`; **tree downgrades from "really executes async" to "rejects `host fn`"** (M4021, the first async-related tree/VM capability gap, recorded honestly); wasm/C named rejection (host check ordered before async, otherwise "host without await" silently exits 0); AOT source mode; fixed the fmt P1 bug (**it deleted `host fn` declarations entirely**); §129 with 29 checks | 2153 |
| v1.20.0 | 2026-12-09 | **async v1 minimal language slice**: `async fn` / `await` / `with async` (15th effect) + `Future[T]` (runtime-erased, `await` is identity, zero new opcodes); **tree and VM both really execute** (v1 has no real suspension, so output equals an isomorphic synchronous program); wasm `--strict-wasm` exit 2 with named reason / C emit-time `C1 不支持该程序形态: async fn` / **AOT falls back to source mode** (M4018 cannot take effect in artifacts; honest fail-closed); three codes `M3058` / `M3059` / `M4018` (live async frames > 64; 63/64 pass, 65 fails; VM and tree byte-identical); §128 holds 26 checks; fixed two dual-engine divergences (`?` not penetrating `Future`: `41` vs `141`; struct-field hole: `Outer{i:1}` was VM exit 101 / tree exit 0) and the fmt P1 silent `async` loss | 2124 |
| v1.19.0 | 2026-12-09 | **ADR-028 VM trampolining landed**: frame flow moved from the JS call stack to the data stack → **frame depth 1..6 all pausable/resumable (432/432, was 0/366)**; auth stacks moved into frame records (fail-open prevented); one-shot unwinding to driver-entry base; nested drivers (HOF/method-body/wasm fallback) refused by name; §126 (6 checks) + §127 (3 checks, falsification-tested); bytecode artifacts byte-identical; call overhead measured **−5.0%/−6.0%** | 2098 |
| v1.18.0 | 2026-12-07 | **VM return-style pause point spike** (ADR-027 §7.6.2): opt-in `pauseAtStep`; `execLoop` returns a sentinel instead of throwing → state survives 432/432 (v1 was 0). **Frame depth 1 pause/resume 66/66 byte-identical**; depth ≥2 all mismatch → trampolining proven necessary. Section 126 (5 checks) | 2094 |
| v1.17.1 | 2026-12-07 | `ALL_PROXY` fallback (fixes divergent proxy resolution) + runMing strips proxy env (reproducible tests) + ADR-027 §7.2 four rulings + §7.6.1 pause-resume probe (current architecture no-go: needs return-style pause point + trampolining) + design.md §4.1 capability tiers + plan §12 track split (no language-surface change) | 2089 |
| v1.17.0 | 2026-12-07 | net egress proxy (HTTPS_PROXY/HTTP_PROXY/NO_PROXY via CONNECT tunnel; native fetch byte-identical when unset) + section 125 regression (5 checks, out-of-process local proxy) + GUIDE 14.3.5 (no language-surface change, zero new M codes) | 2089 |
| v1.16.0 | 2026-12-06 | Headless browser capability upgrade: actionability auto-wait (attached/visible/stable/hit-target) + real dblclick + resident Chrome pool (--plans/--pool-size, per-worker storage sharing documented) + JSDoc/tsc type checking (0 errors) + xlsx significant-digit gate and XML-illegal codepoint filtering + DevToolsActivePort EBUSY race fix (no language-surface change, zero new M codes) | 2084 |
| v1.15.1 | 2026-12-05 | Headless browser toolchain consolidation: ADR-026 driver modularization (445-line entry + 6 modules, zero behaviour change) + section 124 regression (2084 checks) + xlsx 15-significant-digit gate and CJK display width (no language-surface change, zero new M codes) | 2084 |
| v1.15.0 | 2026-12-05 | Headless browser toolchain: CDP driver (28 actions) + single-page/batch orchestration + chunked spawn_all, pagination, infinite scroll, incremental resume, retry queue + self-hosted tools csv2json (#19) / csv2xlsx (#20) + docs/browser-automation.md (no language-surface change, zero new M codes) | 2069 |
| v1.14.0 | 2026-11-30 | P1 6.2 batch 6 = C backend net emission MVP = net.http_get (ADR-025: only net.http_get really emitted — returns Result[(i64, Untrusted[str]), str] = (status, body) tuple; new ming_hs/ming_res_hs flat-specialized carriers (no pointers), consumption MVP = let two-element destructure; http:// plaintext over POSIX sockets + winsock2 (#ifdef dispatch) with hand-written HTTP/1.1 GET parsing, win32 build-flag conditional -lws2_32; M3056 C-side pre-connect enforcement via per-fn net_auth tables + ming_net_authorize(url) — first line verbatim with interp, exit 101, bare net = no tables no checks; 8MB response cap / 35s default timeout best-effort aligned, not verbatim; engine capability gaps honestly registered — no redirect following / no proxy / https without TLS = named Err; serve and http_request still named-rejected; zero new M codes) | 2069 |
| v1.13.0 | 2026-11-30 | P1 6.2 batch 5 = C backend fs emission batch 2 = carrier batch (ADR-024: 11 builtins write_bytes/append_bytes/read_bytes/read_bytes_range/list_dir/make_dir/remove_file/remove_dir/remove_dir_recursive/copy_file/rename really emitted; Vec[u8] ≡ ming_vec reuse + Vec[str] new ming_vecs structure; consumption MVP = len + indexing (M4003 first line verbatim) + unwrap/print passthrough, Vec[str] mut/for-in named rejections; copy_file/rename dual authorize on source/target in arg source order; Err messages best-effort aligned, metadata stays named-rejected — carrier generalization batch; zero new M codes) | 2054 |
| v1.12.0 | 2026-11-30 | P1 6.2 batch 4 = real C backend fs emission MVP (five builtins read_file/write_file/append_file/exists/is_dir; per-fn auth tables + ming_fs_match mirroring fsPatternMatch + M3054 C-side first-line enforcement; remaining fs builtins stay fail-closed named rejections) + net scheme parameter (ADR-023: second authorization dimension; undeclared scheme = any scheme allowed, zero-breakage) | 2037 |
| v1.11.0 | 2026-11-29 | P1 6.2 batch 3 = net(host=)/exec(allow=) parameterized effects (ADR-022: named/array forms; M3056[net-host-denied] pre-connect enforcement / M3057[exec-cmd-denied] basename matching; spawn_all penetration; M3055 three-domain extension; fmt tri-domain echo close-out + artifact tri-domain wire) | 2011 |
| v1.10.0 | 2026-11-29 | P1 6.2 batch 2 = AOT wire close-out (effectParams into artifacts; violating programs now M3054 exit 101 in artifact mode, matching source; zero-byte change for parameter-free programs) + C backend explicit fs fail-closed gate (premise corrected: cc never emitted fs; 34-corpus golden zero-calibration) | 1992 |
| v1.09.0 | 2026-11-29 | P1 6.2 slice 1 = parameterized effects fs (ADR-021: `with fs("/data/**")` mixed syntax + three-form pattern grammar + M3055 static containment + M3054 runtime enforcement — 17 fs builtins gated at the callStd single point, dynamic-path overreach panics) + fix of a pre-existing dual-engine divergence (lambda panic call-stack missing <closure> frame on tree) | 1981 |
| v1.08.0 | 2026-11-28 | P1 6.1 = Ming Agent Protocol (four LSP methods ming/agent/*: type context / contract summary + proof status / candidate submission with structured counterexamples / obligation artifact export; ADR-020 security boundary = read-only candidate path through the existing check) + reference agent-client standalone repo (pure-stdlib client; demo fix loop M3045 counterexample → fix → proven) | 1939 |
| v1.07.0 | 2026-11-28 | Bridge 2 = Rust contract bridge (`ming bridge extract --from rust`: top-level fn + /// doc math-inequality lines, faithful narrow-type mapping, isize/usize/f32 approx notes, Result/tuple named skips; ADR-019) + third external consumer rustuserlib (real Rust crate cargo test vs signatures of record, neutral-dir 4/4 exit 0) | 1927 |
| v1.06.0 | 2026-11-28 | Bridge 1 = Python contract bridge (`ming bridge extract --from py`: PEP 484 annotations + docstring math-inequality lines, eight-type mapping, deterministic output; ADR-018) + second external consumer pyuserlib (ADR-017 path 2: standalone stdlib-only .mingi stub cross-checker, neutral-dir 4/4 exit 0) + M3053 hint peer-neutral wording | 1909 |
| v1.05.1 | 2026-11-28 | First external consumer lands (ming-proof-consumer, a standalone repo: independent proof re-verifier, three-corpus evidence run exit 0 without the Ming toolchain) + ADR-017 consumer criteria pinned (C1 separate repo / C2 runs without Ming toolchain / C3 consumes exported artifacts only; P1 admission met — honesty note: self-built bridgehead ≠ third-party adoption) + docs_check AGENTS header anchoring | docs_check 17 |
| v1.05.0 | 2026-11-27 | moltbook integration tool #18 (register/login/me/post/comment/read/feed/notifications; full taint chain, credentials never printed) + ADR-016 two language exits (http request body gains the same out-facing passthrough as local file writes — url/method/headers stay sinks; json.stringify_untrusted lands) — real-API end-to-end smoke passed | 1894 |
| v1.04.2 | 2026-11-27 | Self-hosted tools 14→17 (certverify certificate self-consistency checker / treehash directory fingerprint / semver semantic versioning) + five audit fixes in existing tools (batch_rename/file_organizer refuse overwriting an existing target, wc counts empty files as 0, mingkit read start<1 and three-arg interval named rejections, json_query errors append actual keys/length) + merge review (REQUEST_CHANGES) and independent re-review all closed | 1863 |
| v1.04.1 | 2026-11-27 | CI platform fix: v114.47 corpus made platform-deterministic (pure long chain triggers depthBailed defense; macOS parser-stack platform variance — AGENTS §9 caveat confirmed) + v114.48 platform-tolerant variant | 1837 |
| v1.04.0 | 2026-11-27 | Contract satisfaction check (S-5/ADR-015): `check --stub` call-site requires satisfaction (b-lite: literal arguments mechanically evaluated, violation emits M3053[bridge-contract-violated]; undecidable counted in `stub_contract.contracts`; no assumption injection) + consumer kit (`examples/consumers/verify_cert.py` independent Python implementation of the certificate criterion + consumption guide) | 1836 |
| v1.03.2 | 2026-11-27 | R-19 coverage extension: nine SMT fixtures (reserved-word rewrite / non-linearizable / multi-file sections — section order now has a discriminating guard for command-line order) + zero-command allowlist + strengthened matrix assertions | 1818 |
| v1.03.1 | 2026-11-27 | Manifest v2: certificate fingerprint binding (`artifacts` = hash of the exact artifact bytes of this export, closing TOCTOU for a single export; `--proof-manifest` opened to cert mode; per-direction `{has_cert, uses_goal, vacuous, reason}`; v1→v2 pure additive) | 1818 |
| v1.03.0 | 2026-11-27 | Self-produced linear certificates (S-3a/ADR-014): `ming check --proof-format cert` -- negative cycles from the decision procedure ARE Farkas certificates with coefficients 1; self-contained integer-arithmetic criterion (a third party re-checks in a few dozen lines); `uses_goal`/`vacuous` fields; coverage not promised, certificate-less proven obligations named; `tests/cert_check.mjs` reference checker (independent recomputation + three negative cases) + 7-corpus goldens | 1809 |
| v1.02.6 | 2026-11-27 | Provenance manifest (R-20/ADR-013): `--proof-manifest <path>` sidecar (collection pass hash / source sha256 / integer model / engine contract / obligation table / solver:null back-fill; project-relative paths, source-overwrite refusal, 8-key determinism; additive `proof_manifest` in --json) | 1786 |
| v1.02.5 | 2026-11-27 | Operand evaluation-order closure (#93: comparisons/f64/bitwise materialized in source order, condition face included) + dead-branch disposal (#94: `<<=`/`>>=` removed/asserted at three sites) + ADR-013/014 rulings (provenance manifest go; S-3 redefined as independently checkable proof artifact — self-produced negative-cycle/linear certificate, Alethe demoted to documented bypass) | 1776 |
| v1.02.4 | 2026-11-27 | Guard evaluation-order fix (#92: `/ % << >>` and `+ - *` operands materialized in source order; panic first line aligned, messages byte-identical; #91 arithmetic/shift face closed) + SMT-LIB golden fixtures (R-19: six-corpus byte-exact goldens, fixture check runs without z3, §116 local gate) | 1767 |
| v1.02.3 | 2026-11-26 | Contract bridge S-4.1 (.mingi stubs carry effect/taint signatures: @effects/@taint, format v2 dual-read) + fuzz forced short-circuit side-effect forms (R-17: reverse-validation hits #85 family on pristine v1.02.0; exit code joins norm) | 1755 |
| v1.02.2 | 2026-11-26 | Argument evaluation-order fix (#90: materialize all call arguments in source order; panic first line identical across tree/VM/cc) + Z3 external-consumption validation wired into CI (tests/z3_check.mjs 6-corpus per-block assertions + z3-verify job; R-15 closed) | 1748 |
| v1.02.1 | 2026-11-23 | cc short-circuit evaluation-order fix: `&&`/`||` guard-block materialization + lazy match guards + statement-ized while conditions (same-family fixes: #88 wildcard arm source order / #89 eager unwrap_or fallback); four-engine evaluation order aligned; seed 39039 restored as acceptance seed | 1742 |
| v1.02.0 | 2026-11-23 | Contract bridge MVP: `ming bridge extract --from ts` (JSDoc → deterministic .mingi contract stubs) + `ming check --stub` (M3052 signature check / bilateral carrier equivalence / poisoned-extern skip) + spec doc + end-to-end example; plus two fmt data-loss fixes (extern declarations silently deleted / `///` doc comments duplicated on every write); 1 MAJOR + 5 MINOR review fixes | 1726 |
| v1.01.0 | 2026-11-23 | Proof protocol first slice: `ming check --proof-format smt-lib` (QF_LIA obligations → SMT-LIB 2.0, pure output option, zero semantic change) + docs/proof-protocol.md spec + additive --json obligation fields (3 MAJOR review fixes; Z3 consumption validation pending external environment) | 1704 |
| v1.00.0 | 2026-11-23 | 1.0 GA (rc.1 admission + rc.2 G8/scenarios 5/5) | 1685 |
| v1.00.0-rc.2 | 2026-11-23 | R-6 G8 taint-bytes channel (ADR-012) + R-5 two scenarios (T3 5/5) | 1685 |
| v1.00.0-rc.1 | 2026-11-22 | 1.0-rc admission batch (T2.4 checklist all green; contract effective / parallelization / T1 experiment / 3 scenarios / English GUIDE) | 1650 |
| v0.100.0 | 2026-11-21 | ADR-011 P2 copy-point filtering (#82 closed; design line complete) | 1644 |
| v0.99.0 | 2026-11-20 | ADR-011 P1 creation-point filtered capture (captureEnvFor) | 1627 |
| v0.98.0 | 2026-11-20 | ADR-011 P0 analysis single-sourcing (freenames.js) | 1612 |
| v0.97.0 | 2026-11-20 | P1 #79/#81 fixes + O2.1 copy-elision design (ADR-010); #80/#82 registered | 1603 |
| v0.96.0 | 2026-11-20 | O1c constant propagation (4/4; O1 complete) | 1586 |
| v0.95.0 | 2026-11-20 | O1b peephole pass (2/4) | 1575 |
| v0.94.0 | 2026-11-20 | O1 bytecode optimization wave 1 (folding/pruning/threading/DCE) | 1566 |
| v0.93.0 | 2026-11-20 | Cross-language benchmark report (T5.1) | 1551 |
| v0.92.0 | 2026-11-20 | C backend I/O surface + O0 optimization observation baseline | 1551 |
| v0.91.0 | 2026-11-20 | Engineering hardening: suite timeouts + support matrix + docs check | 1541 |
| v0.90.0 | 2026-11-19 | Engine consistency wave 3: AOT struct equality #73 / tree ctor-as-value / BIND span unification / u64 literal messages | 1539 |
| v0.89.0 | 2026-11-19 | Narrow-type normalization: Map values / lambda returns / enum payload / inferred M1a·M1b | 1524 |
| v0.88.0 | 2026-11-19 | Narrow-type annotation boundaries: spec-tree-driven four-boundary normalization + AOT normSpec | 1506 |
| v0.87.0 | 2026-11-19 | ADR-009 S2: `Slice[u8]` read-only view (M3051) + narrow-type width normalization | 1488 |
| v0.86.0 | 2026-11-19 | ADR-009 S1: `read_bytes_range` minimal streaming (8MB chunk cap) | 1456 |
| v0.85.0 | 2026-11-18 | Narrow-type arithmetic consistency (intBin fits gate → M4002) + M3013 widening fix | 1441 |
| v0.84.0 | 2026-11-18 | Observation & honesty refresh (coverage/bench/AI-loop snapshot) + fits bits=32 fix | 1405 |
| v0.83.0 | 2026-11-18 | Engine consistency: M4004 message unification, #72 i32::MIN negation, LSP placeholder filter | 1398 |
| v0.82.0 | 2026-11-18 | Taint v1.3 window (ADR-008): argv `Vec[Untrusted[str]]`, response-header carrier, metadata | 1373 |
| v0.81.0 | 2026-11-18 | Engine consistency: M4002 message unification across four engines + defense-in-depth | 1333 |
| v0.80.0 | 2026-11-18 | AI-collaboration wave 2: fix prescriptions 4→9 families + LSP multi-file completion slice 1 | 1300 |
| v0.79.0 | 2026-11-17 | Robustness: #71 lambda-body continue/break checker hole | 1260 |
| v0.78.0 | 2026-11-17 | Robustness: #70 VM match-in-for continue stack divergence | 1251 |
| v0.77.0 | 2026-11-17 | Taint v1.2: fs/net/proc content sources + value algebra + outbound passthrough | 1231 |
| v0.76.0 | 2026-11-17 | Robustness: call-arg nesting guard + M3002 fix family | 1186 |
| v0.75.0 | 2026-11-16 | Robustness: all remaining raw-stack crash surfaces closed with stable M4005 diagnostics | 1173 |
| v0.74.0 | 2026-11-16 | Inline assembly: explicit `with asm` capability (ADR-006, C backend only, M4017 fallback) | 1164 |
| v0.73.0 | 2026-11-15 | Tech debt & observability: deep-nesting guards, coverage re-measurement, GUIDE cross-refs | 1141 |
| v0.72.0 | 2026-11-15 | Diagnostic quality follow-up: if-branch taint symmetry, M3049 remedy precision | 1132 |
| v0.71.0 | 2026-11-15 | Diagnostic cleanup: salvage refinement, valBrace ownership, nested taint M3049 | 1124 |
| v0.70.0 | 2026-11-15 | Diagnostic calibration II: parser cascade suppression (#63) | 1103 |
| v0.69.0 | 2026-11-15 | `eval` runtime compile-and-run (`with eval`, ADR-005) + serve exit-code idiom | 1091 |
| v0.68.0 | 2026-11-15 | `Untrusted[Json]` carrier (serve payload taint protection, ADR-004) | 1066 |
| v0.67.0 | 2026-11-15 | Diagnostic protocol calibration (poisoning convergence / M3012 context / M3015 nearest) | 1049 |
| v0.66.0 | 2026-11-14 | Observation & feedback pure-calibration release (no semantic changes) | 1035 |
| v0.65.0 | 2026-11-14 | wasm guard closure slice 3: five shapes actually run through wasm; nested stack frames | 1035 |

## Design principles

1. **Explicit beats terse** — what is written is the entire meaning.
2. **Safe by default** — dangerous operations are either checked or panic; never silent.
3. **Side effects are visible** — the effect signature says it all: a function without `io` cannot print, and the compiler guarantees it.
4. **Deterministic** — the same code always behaves the same way (including iteration order).
5. **Optimized for the verification loop** — AI works as "generate → check → fix"; the toolchain exists to serve that loop.
6. **One way to write it** — one structure, one syntax; `ming fmt` is the only style.

## License

All original software, documentation, examples, and tools in this repository — including Ming itself — are licensed under the **MIT + NO CLAUDE License (MITNC-1.0)**: MIT terms for everyone except Anthropic, PBC, its affiliates, and Claude-related systems; no rights are granted to those excluded parties (see Section 2 of the license).

The full terms are in [LICENSE](LICENSE); SPDX identifier: `LicenseRef-MITNC-1.0`. Third-party dependencies or materials, if any, keep their own licenses.
