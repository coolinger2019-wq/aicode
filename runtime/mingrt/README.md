# mingrt — experimental native runtime + Ming-subset artifact compiler (Phase B M1)

> **Status: experimental prototype, opt-in, default off.** Not part of the 2926-test suite,
> not wired into `bin/ming.js`, not a replacement for tree/VM/wasm/C engines, and not a
> sandbox. See [`docs/adr-039-native-runtime.md`](../../docs/adr-039-native-runtime.md) for
> the proposal, scope, parity contract, FTLC evaluation and stop conditions.

`mingrt` executes a small, frozen subset of Ming from a versioned binary artifact
(`ming-native-artifact/1`) with no Node dependency at run time. The compiler/checker
still live in Node: `compile-proto.mjs` reuses the repository's own parser/checker
(read-only imports) and fails closed on anything outside the subset.

## Files

- `mingrt.c` — single-file C23 runtime (standard C headers only; zero third-party
  dependencies). Artifact loader/validator + stack-based bytecode interpreter + CLI.
- `compile-proto.mjs` — zero-dep Node ESM compiler: `.ming` → `.mingc` artifact
  (`ming-native-artifact/1`). Deterministic for the same input path + source.
- `build.mjs` — zero-dep build driver: compiles `mingrt.c` with gcc/clang
  (canonical) and optionally FTLC (experimental external compiler); writes
  `build.json` (paths/versions/commands/source sha256/sizes; no timestamps).
- `../../tests/native_runtime_test.mjs` — standalone test (not in `tests/run.mjs`).

## Quick start

```bash
# 1) Build the runtime (gcc canonical; FTLC optional if MING_FTLC or `ftlc` on PATH)
node runtime/mingrt/build.mjs --out runtime/mingrt/out --compiler all
# or restrict: --compiler gcc | clang | ftlc

# 2) Compile a Ming source file in the supported subset to an artifact
node runtime/mingrt/compile-proto.mjs examples/hello.ming -o out/hello.mingc
# (default output without -o: replace .ming with .mingc)

# 3) Run it (exit codes: 0 success, 1 usage/IO/artifact error, 101 Ming panic)
runtime/mingrt/out/mingrt-gcc out/hello.mingc
# optionally the FTLC-built binary, if built:
runtime/mingrt/out/mingrt-ftlc out/hello.mingc

# 4) Standalone test (dual compiler; FTLC leg skipped explicitly when absent)
node tests/native_runtime_test.mjs
MING_FTLC=/path/to/ftlc node tests/native_runtime_test.mjs   # enables FTLC leg
```

`build.mjs` never downloads anything. `out/` is gitignored.

## Supported M1 subset (fail-closed; everything else is rejected by name)

- Top-level `fn` declarations only; unique `fn main` (no parameters; returns unit or `i64`).
- Effects: none or `io`. Any other effect (`fs`, `net`, `exec`, `async`, `host`, ...) → compile error.
- Types: `i64`, `bool`, `str`, `unit` (implicit only; explicit `unit` annotations are
  rejected). No floats, narrow ints, `Vec`, `Map`, struct/enum/trait/impl,
  `Option`/`Result`, `Json`, `Untrusted`, generics, etc.
- Literals: i64 integer literals in range (including `-9223372036854775808` as
  `-` + literal), `true`/`false`, string literals and interpolation `\{expr}`.
- Statements: `let` (identifier or `_`, optional i64/bool/str annotation, block scoping
  and shadowing), `=` / `+= -= *= /= %=` on local variables, expression statements,
  `return`, `while`, `for i in lo..hi` (lo/hi evaluated once each, left-to-right, in
  the **enclosing scope** before the loop variable is bound — so a loop variable
  shadowing an outer variable does not capture the endpoints; empty ranges run zero
  times; `break`/`continue`; loop variable immutable and not leaked after the loop),
  nested blocks.
- Expressions: identifiers, literals, direct calls to user functions (recursion supported)
  and builtins, `if/else if/else` (statement or expression), block expressions, unary
  `- !`, binary `+ - * / % == != < <= > >= && ||` (short-circuit).
  - Checked i64 arithmetic: overflow → `M4002`; divide/mod by zero → `M4004`;
    `i64::MIN / -1` → `M4002`; `i64::MIN % -1` → `0`; `-i64::MIN` → `M4002`.
  - `str + str` concatenation; `==`/`!=` on i64/bool/str; `< <= > >=` on i64 and str
    (str ordered by UTF-16 code units, matching JS/Ming).
- Builtins: `print(v)` (`displayStr` + newline), `str(v)`.
- Call depth limit: 250 frames including `main`; exceeding it → `M4005` at the call span.
- Exit code: `main` returning `i64` uses `(v % 256 + 256) % 256`; unit → 0; panic → 101.

Rejected with `mingrt-unsupported: <reason> (at <file>:<line>:<col>)` (exit 1, no artifact):
closures/lambdas/HOF, struct/enum/trait/impl/methods, host/extern fns, async/await,
fs/net/exec/etc. effects, Vec/Map/tuples/literals/indexing, match, Option/Result/`?`,
contracts (`requires`/`ensures`), `test` blocks, `use`, `const`, generics, `pub fn`
(rejected explicitly), `as` casts, floats, narrow int literals, bitwise/shift
operators, `assert`/`panic()`/`debug()`/`eprint()` builtins, non-range `for`,
non-ident assignment targets, explicit `unit` type annotations, etc.
Checker errors (syntax/type/name/effects) are printed as normal Ming `Mxxxx` diagnostics.

**Failed compile never leaves a stale/partial target**: the artifact is written to a
temp file in the output directory and renamed into place only after a fully successful
compile+encode; any failure (checker error, unsupported construct, internal error,
write error) removes an existing `-o` target (unless `-o` equals the input path, in which
case the input is preserved). Successful compiles replace an existing target.

## M1 limitations (honest)

- Panic parity is **first line + exit 101 + prior stdout only**; `mingrt` does not print
  Ming's source excerpt or Ming call stack after the first line.
- No GC / allocation quota / `--max-steps` / `--max-alloc` / `--mem-report`: runtime-created
  strings live in an arena freed at process exit; long loops building strings grow memory.
- No sandbox/security boundary: artifact loader validates structure fail-closed
  (magic/version/flags/FNV-1a checksum/section bounds/opcode/operand), but a hand-crafted
  artifact can still loop forever or allocate unboundedly; runtime-internal type errors are
  reported as `M4001[panic]` exit 101 rather than crashing.
- Single source file; no `use`/modules; no command-line program args; no `--json`.
- Compiler warnings from the checker are not printed on successful compile; compile errors
  (warnings excluded) print full existing diagnostics.
- Existing engine divergence observed (not changed by this prototype): deep recursion
  exceeds the 250-frame limit on `--tree` and `--no-wasm` (M4005) but succeeds on default
  VM+wasm; boundary differs between `--tree` and `--no-wasm`. `mingrt` matches `--tree`.
- clang was not installed in the local test environment (build script probes/detects it,
  but the clang leg is unverified here); Linux/macOS were not tested locally.

## FTLC (experimental optional build compiler)

FTLC is **not vendored, not downloaded, and not required**. gcc/clang are canonical.
To experiment locally, install FTLC 0.5.0+ externally and point `MING_FTLC` at the
binary (or put `ftlc` on PATH):

```powershell
# PowerShell (local machine only; do not commit paths or binaries)
$env:MING_FTLC = 'C:/path/to/ftlc.exe'
node runtime/mingrt/build.mjs --compiler all --out runtime/mingrt/out
node tests/native_runtime_test.mjs
```

- Reference binary: FTLC 0.5.0 (x64-windows experimental) was verified locally with sha256
  `0e2406e44de958ac436d576a3140c5f845f7d0355f3431c5883d1c74a9378794`; license MIT + runtime
  exception. See the upstream project for downloads/checksums. This repository does not
  bundle or auto-fetch it.
- `build.mjs` invokes FTLC as `ftlc -march=x86-64 -o <out> mingrt.c` (baseline x86-64;
  no `-lm`/`-lws2_32`; `mingrt` only needs libc). FTLC's own stdlib math/rand/format
  semantics are deliberately not relied on (runtime formats integers itself and writes
  bytes with `fwrite`; Windows stdio is switched to binary mode).
- The test runs the same fixture corpus through the gcc-built and FTLC-built binaries and
  requires byte-identical stdout/stderr/exit; when FTLC is absent the FTLC leg is skipped
  explicitly (shown in output and summary) and is never counted as passed.

## Artifact format summary (`ming-native-artifact/1`)

Little-endian binary; header 52 bytes:

| Offset | Size | Field |
|---|---|---|
| 0 | 4 | magic `MNGA` |
| 4 | 2 | version.major = 1 |
| 6 | 2 | version.minor = 0 |
| 8 | 4 | flags (must be 0) |
| 12 | 4 | checksum: FNV-1a 32-bit over bytes `[16, total_size)` |
| 16 | 4 | total_size (= file size) |
| 20 | 4 | src_off (= 52), src_len: embedded display source path (UTF-8) |
| 28 | 4 | str_off (= src_off+src_len), str_len: string table |
| 36 | 4 | fn_off (= str_off+str_len), fn_len: function table |
| 44 | 4 | code_off (= fn_off+fn_len), code_len: code section |

- Strings: `u32 count`, then `count` × `[u32 len][bytes]`.
- Functions: `u32 count`, then `count` × 24 bytes: `name_idx u32, arity u32, nlocals u32,
  entry_pc u32, end_pc u32, reserved=0 u32`. Ranges partition the code section in order;
  function names must be unique; exactly one `main` with arity 0; **every function's last
  instruction must be `RETURN`** (rejects fall-off-the-end artifacts).
- Code: 20 bytes per instruction: `op u8, reserved u8=0, reserved u16=0, line u32, col u32,
  operand i64`. Loader validates opcode whitelist and operand bounds (string index, bool,
  local slot, jump target inside owning function, call target, zero operand where unused),
  padding must be zero; the interpreter additionally bounds-checks the frame function,
  `entry <= pc < end` (and `< code_count`), string indices, jump targets and call targets
  as defense in depth (malformed artifacts fail with `M4001[panic]`/artifact error, never
  an out-of-bounds read or crash).

Opcode numbers: `PUSH_I64=1 PUSH_BOOL=2 PUSH_STR=3 PUSH_UNIT=4 POP=5 GET_LOCAL=10
SET_LOCAL=11 ADD=20 SUB=21 MUL=22 DIV=23 MOD=24 NEG=25 NOT=26 EQ=27 NE=28 LT=29 LE=30
GT=31 GE=32 JMP=40 JMP_IF_FALSE=41 CALL=50 PRINT=51 STR=52 RETURN=53`.
Full rationale and loader validation rules are in `docs/adr-039-native-runtime.md`.
