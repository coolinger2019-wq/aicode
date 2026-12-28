# Web 目标（C2 · `ming build --target web`）

> 模块：`src/webtarget.js` · 协议版本 `WEB_TARGET_VERSION = 1` · 示例：`examples/web_fib.ming` · 测试：`tests/web_test.mjs`
> 状态：模块层 + CLI（`bin/ming.js build --target web`）+ 集成测试（§147 / `tests/web_test.mjs` 140 断言）已交付并经实跑验证；P4-4（未发布，2026-12-28）新增运行时按实际 wasm imports 裁剪 + 产物体积基线与守卫（见 §13）；P4-A2（未发布，2026-12-29）补齐 fallback/未知导入/valtype `0x63/0x64` 直接测试与 perf_trend 观察（见 §14）。

## 1. 设计

`src/webtarget.js` 把**已有的** wasm 后端资格分析原样复用为单一事实来源，把 wasm-eligible 的纯函数打包为**离线、零依赖、确定性**的静态站点：

```
ming build --target web [file] [--out 目录] [--title 标题]
        │
        ▼
Checker.run() ──► compile(check) ──► analyzeEligibility(check, compiled)   (src/wasm.js)
                                          │
                                          ├─ eligible 为空 ──► WebTargetError(MING_WEB_E_NO_ELIGIBLE)
                                          ▼
                                   tryCompileWasm(check, compiled)         (src/wasm.js)
                                          │  (克隆 compiled.spans 后编译，避免 spanId 追加造成的字节漂移)
                                          ▼
                     renderWebTarget()  ──► index.html / ming-web.js / program.json / app.wasm
                     buildWebTarget()   ──► 落盘并返回 { files, manifest }
```

- **资格与 VM 严格一致**：不新写资格判据，不放松任何规则；`analyzeEligibility` 决定 `wasm:true`，`tryCompileWasm` 产出 wasm 字节与导出名 `m<fnIdx>`（`wasm.js emitModule` 既有导出名）。
- **确定性**：不写时间戳/随机数；对象键序固定；`JSON.stringify` + 2 空格缩进 + 尾换行；base64 由标准编码产生。`tryCompileWasm` 的 `WasmCompiler.spanId()` 会向 `compiled.spans` 追加条目，故 `renderWebTarget` 先克隆 `spans` 再编译，调用方 `compiled` 零副作用，重复构建逐字节相同。
- **不修改既有引擎**：不改 `src/wasm.js` / `src/vm.js` / `bin/ming.js` / `tests/run.mjs` / 文档入口；`webtarget.js` 仅导入 `node:fs`、`node:path`、`./wasm.js`（构建期 Node 依赖）。生成的 `ming-web.js` 与 `index.html` 内联脚本不含任何 Node API。

## 2. 产物

| 文件 | 内容 |
|------|------|
| `index.html` | **完全自包含**：标题、说明、按函数生成的卡片（参数输入框 / 调用按钮 / 结果区域 / 错误区域）、内联 CSS、内联经典 `<script>`（同一份纯 JS 运行时 + 内联 `PROGRAM` / `STR_CONSTS` / `WASM_BASE64`）。无 CDN、无外网 URL、无 `eval` / `innerHTML`。 |
| `ming-web.js` | 纯 ESM 运行时（与 `index.html` 内联脚本同源，由 `mingWebRuntimeBundle` 源码经标记注入导入装配后生成）：导出 `createRuntime`、`createEmbeddedRuntime`、`boot`、`attachUi`、`functions`、`program`、`strConsts`、`wasmBase64`、`b64ToBytes`、`formatError`。默认按内嵌 `app.wasm` 实际直接 `call` 的导入裁剪（已用实现 + 26 个 math 直接映射；未用 86 键中的其余键为可调用 fail-closed stub，调用抛 `MING_WEB_E_IMPORT`）；`fullRuntime: true` 恢复全部 86 实现。浏览器顶层检测到 `document` 自动 `boot()`；Node `import` 时不触发，供测试直接实例化。 |
| `app.wasm` | wasm 模块字节（导出 `mem` 与 `m0..mN`；导入模块名实测为 **`ming`**，不是 `env`）。 |
| `program.json` | 导出元数据清单（见 §3）。 |

`index.html` 在 `<head>` 附带 `meta`：`ming-web-target` / `ming-web-runtime` / `ming-web-program` / `ming-web-wasm`（相对路径提示，不触发网络请求）。

### 为什么 `index.html` 用内联经典脚本而不是 `<script type="module" src="./ming-web.js">`

`file://` 下浏览器以 CORS 拒绝加载外部 ES module（`origin 'null'`），双击打开 `index.html` 会白屏；内联经典脚本不受此限，使“离线双击可用、HTML 独立运行”成立。`ming-web.js` 仍作为同一运行时的 ESM 入口随包发布，便于 HTTP 托管、嵌入其它页面与 Node 测试（与 `app.wasm` / `program.json` 一起托管时页面也可改为外部模块加载）。wasm 字节以 base64 内联在运行时中；`app.wasm` 独立文件供工具链/托管消费，二者字节一致（测试断言）。

### `program.json` schema

```json
{
  "target": "web",
  "version": 1,
  "ming": "1.26.0",
  "title": "Ming Web 示例",
  "functions": [
    {
      "name": "fib",
      "wasm": true,
      "exportName": "m0",
      "fnIndex": 0,
      "nParams": 1,
      "params": ["i64"],
      "paramNames": ["n"],
      "ret": "i64"
    },
    {
      "name": "main",
      "wasm": false,
      "reason": "不在 wasm 机会集合",
      "fnIndex": 4,
      "nParams": 0,
      "params": [],
      "paramNames": [],
      "ret": "unit"
    }
  ]
}
```

- `functions` 顺序 = `compiled.functions` 顺序（源码声明序；含 `impl` 方法/test 块则按编译器收集序）。
- `params` 为类型字符串（`i64` / `u64` / `f64` / `str` / `Vec[i64]` / `Map[str, i64]` / `unit` 等），`ret` 同口径；`paramNames` 供 UI 标签。
- 未被 wasm 资格覆盖的函数仍列出，标记 `wasm:false` + `reason:"不在 wasm 机会集合"`（无 `exportName`）。
- `ming` 版本在构建期读自 `package.json`（`readMingVersion()`），不硬编码。

## 3. 模块 API（`src/webtarget.js`）

```js
import { Checker } from '../src/checker.js';
import { compile } from '../src/compiler.js';
import { buildWebTarget, renderWebTarget, webExportList, formatWebManifest, scanWasmImports, WebTargetError,
         WEB_TARGET_VERSION, WEB_NO_ELIGIBLE_MSG, WEB_FILES, readMingVersion } from '../src/webtarget.js';

const check = new Checker(file, () => src).run();
const compiled = compile(check);
const out = buildWebTarget({ check, compiled, outDir: 'dist/web', title: '我的 Ming 页面' });
// → { files: [index.html, ming-web.js, program.json, app.wasm 绝对路径], manifest, outDir }
// 纯函数形态（fullRuntime 仅模块 API，不暴露 CLI 旗标）：
const r = renderWebTarget({ check, compiled, title }); // → { html, glue, wasm: Uint8Array, programJson, manifest }
const full = renderWebTarget({ check, compiled, title, fullRuntime: true }); // 恢复全部 86 导入实现
const used = scanWasmImports(r.wasm); // → { ok, fallback, reason, imports, funcImports, used }
```

- `scanWasmImports(bytes)`（P4-4 导出，构建期 Node 自包含解析）：解析 wasm 节/导入节/代码节指令（LEB/SLEB/blocktype/br_table/memarg/const/prefix 等），返回直接 `call` 命中的导入名（按导入声明序）；未知操作码/前缀、`table`/`element` 节、`call_indirect`、截断/解析错误 → `{ ok:false, fallback:true, reason }`，渲染期据此保守回落完整运行时；绝不把已用导入替换为 stub。已用但无实现的导入名 → `WebTargetError(MING_WEB_E_IMPORT)`。

- `check` 是 `Checker.run()` 的结果（含 `modules`）；`compiled` 是 `compile(check)`。
- 无 eligible 函数 → `WebTargetError`，`code = 'MING_WEB_E_NO_ELIGIBLE'`，`message = WEB_NO_ELIGIBLE_MSG`（`web 目标: 程序没有 wasm 可资格函数(需要纯数值/str 函数;无 io/fs/net)`）。`buildWebTarget` 先渲染后 `mkdir`，失败时不留下输出目录/半成品。
- `wasm` 发射/校验失败（eligible 非空但 `tryCompileWasm` 返回 null）→ `code = 'MING_WEB_E_WASM_COMPILE'`；缺 `outDir` → `MING_WEB_E_OUTDIR`。
- CLI 接入（已交付；`bin/ming.js` 的 `cmdBuildWeb`）：
  ```js
  const { buildWebTarget, WebTargetError } = await import('../src/webtarget.js');
  try { const { files } = buildWebTarget({ check: result, compiled, outDir, title }); /* 打印 files */ }
  catch (e) { if (e instanceof WebTargetError) { console.error(e.message); return 1; } throw e; }
  ```
- 已接入 CLI：`ming build --target web [file.ming] [--out <目录>] [--title <文本>] [--json]`（默认输出 `<项目根或 cwd>/dist/web`；`--json` 输出 `{ok:true,target:"web",out,files,diagnostics,manifest:{…}}`，错误为 `{ok:false,error}` 或诊断块；未知 target → `未知目标 "X"(可用: web, native)`；`--clean-cache` 与 web 互斥 exit 1；`--with-source/--no-opt/--no-dist` 忽略并在人读 stderr 注明；`--target` 仅 build/cc 接受，其他命令具名拒绝）。
- 语法/类型错误由 checker 前置负责（`diags`），webtarget 不二次诊断；`ming build --target web` 应在 checker 无 error 后调用。

## 4. 子集边界（如实登记）

**可导出（wasm-eligible，单一事实来源 `src/wasm.js`）**

- 签名：`i64`（`u64` 位型同）、`f64`、`str` 标量形参/返回；`unit` 返回；`Vec[...]`/`Map[...]` 仅**形参**（`Vec/Map` 返回值当前 wasm 发射期拒绝：`tryCompileWasm` 返回 null → `MING_WEB_E_WASM_COMPILE`）。
- wasm 形状已支持的容器形参：`Vec[i64]` / `Vec[f64]`（线性内存指针）、`Vec[str]` / `Map[str, i64|f64|str]`（`objTable` 句柄）；运行时已按 VM 语义实现封送，测试覆盖 `Vec[i64]`、`Vec[str]`、`Map[str, i64]` 形参（JS 数组/对象或 JSON 字符串输入）。
- 纯函数体：算术/控制流/递归/循环（含区间 `for i in lo..hi`）、字符串常量/拼接/比较（`< <= > >=` 经 `str_lt/le/gt/ge`）、值位 `str(x)`（i64/f64/bool/str，复用 `str_from_i64/f64/bool`）、内建 `str` 方法（`str_len/str_from_*` 等经插值发射）、空 `Vec[str]` 局部标注 + `.len()/.is_empty()`（复用 `vec_new/vec_len`）、`std.math.*` 直接调用（26 个导入；P4-3a 未新增导入、导入表顺序不变）。
- 示例 `examples/web_fib.ming`：`fib(i64)->i64`、`gcd(i64,i64)->i64`、`addf(f64,f64)->f64`、`greet(str)->str` 均 `wasm:true`；`main with io` 为 `wasm:false`。

**不可导出（在 `program.json` 中 `wasm:false` 或导致整模块回落）**

- 带效果：`io` / `fs` / `net` / `ffi` / `unsafe` / `asm` / `async` / `host fn`（`main with io` 不参与）。
- 闭包 / lambda / 本地函数（`FnStmt`）、泛型、契约 `requires`/`ensures`、窄型 `let`（`i8/u8/i16/u16/i32/u32` 等）。
- 结构体/元组/Option/Result 等非标量返回或形参（`bool` 不在 wasm `numOk` 面）。
- **形状分析通过但发射期拒绝的形态**（既有 `wasm.js` 行为，`MING_WASM_DEBUG=1` 可见 `REJECT`）：如数值 `VecLit`（`VecLit 类型 i64`）、`MapLit 类型 i64`、数值 `Vec.len()/Map.len()` 与除 `Vec[str].len()/is_empty()` 外的容器方法调用（`非直接调用`）、带上下标的元素写等；含不支持内建（如 `debug`）的函数不再在资格不动点被静默移除，而由 emit 期具名回落（`调用 debug`）。`tryCompileWasm` 对整个模块返回 `null`，web 目标据此抛 `MING_WEB_E_WASM_COMPILE`（不静默丢函数）。需要这些形态时先扩展 `wasm.js` 资格/发射（牵一发动全身，另立项）。
- wasm 后端没有栈展开/span 表随产物导出：panic 仅显示 `M<code>: <消息>`（消息文本与 VM/tree 逐字一致，位置行不显示；未来可将 `compiled.spans` 写入 `program.json`）。

## 5. 运行时 glue 与 VM 宿主语义对照（`src/vm.js` 为权威参照）

运行时核心 `mingWebRuntimeBundle(config)` 是 `webtarget.js` 内的真实 JS 函数，经 `Function.prototype.toString()` 嵌入 `ming-web.js` / `index.html`；零外部依赖、只用 `config` 与标准全局。

- **P4-4 裁剪机制**：60 个非 math 处理器移入模块级表 `WEB_IMPORT_IMPLS`（真实函数，只取其 `.toString()` 嵌入 `createRuntimeCore` 内部——届时闭包局部 `state/strTable/objTable/spanAt/keyStr/strAt/objAt/MingWebError/Vint/Vfloat/Vstr/Vvec/Vmap/chargeAlloc/ensureMem/mingAllocRaw/wasmFrames/paramTop/memory` 才存在；处理器体严禁引用模块作用域）；`mingWebRuntimeBundle` 源码保留唯一标记 `/*__MING_WEB_IMPORT_IMPLS__*/`，渲染期用 `split(marker)` 拆成两段再字符串拼接 `parts[0] + 装配片段 + parts[1]`（直接拼接，不复用 `String.replace` 字符串替换而避开其 `$` 模式特殊语义）注入装配片段：按 `WEB_IMPORT_CANONICAL`（= `wasm.js` 导入节规范序）建立全部 86 键，已用项取表中实现/math 直接映射，未用项统一指向 `stubImport`（可调用，调用抛 `MingWebError(code='MING_WEB_E_IMPORT')`，不静默计算）。生成时 `app.wasm` / `program.json` 字节不变（仅 glue/HTML 内运行时变化）；运行时专化于内嵌 `app.wasm`，用 `createRuntime(other)` 跑外部 wasm 时若触发被裁导入会抛该具名错误，需 `fullRuntime: true` 重新生成。
- **实例化**：`new WebAssembly.Module(bytes)` + `new WebAssembly.Instance(mod, { ming: imports })`（同步，Node/浏览器通用）；`mem` 导出即线性内存，`grow` 按 64KiB 页对齐（`ensureMem` 与 `vm.js` 同式）。WebAssembly 实例化要求每个已声明导入可调用，故未用键必须是 stub 而**不能省略**（wasm 导入节/字节不变）。
- **导入表（实测 86 项，模块名全为 `ming`）**：全部 86 键均存在（规范序）；默认仅已用实现被发射，未用为 `stubImport`；`fullRuntime: true` 时全部为真实实现。
  - 3：`tick`（步数 +50、`maxSteps` 默认 `Infinity`、每 16384 步轮询 `maxMs` 默认 600000ms → M4001/M4012 同文）、`panic_m4002`、`panic_m4004`（旧 AOT 泛化文案保留）。
  - 26：`math_*`（渲染期直接内联 `Math.hypot/min/max/...`；名称→`Math` 映射取自 `wasm.js MATH_IMPORTS`，含 `ln → Math.log`、`pow/atan2/hypot/min/max` 二元、`pi/e` 零参常量 `function () { return Math.PI/Math.E; }`；不再有 `MATH_SPECS` 配置/常量）。
  - 4：`str_const`、`str_cat`、`str_eq`、`str_len`（`str_len` 按码点 `[...s].length`；`strConsts` 在实例化前预填 `strTable`）。
  - 34（VECMAP 表）：`vec_new/len/get_i64/get_f64/get_str/push_i64/push_f64/push_str`、`map_new/len/get_i64/get_f64/get_str/set_i64/set_f64/set_str`、`ming_grow`、`str_from_i64/f64/bool`、`str_lt/le/gt/ge`、`str_trim/trim_start/trim_end/upper/lower/replace/contains/starts/ends`、`map_key_at`。
  - 2：`ming_alloc`（按字节计费 + bump）、`ming_copy_vec`（派生拷贝不计费，与 v0.63 裁决一致）。
  - 3：`panic_m4003`（带 `(用 .get(i) 返回 Option)` 后缀）、`panic_m4003w`（无后缀）、`panic_m4006`（None unwrap）。
  - 1：`ming_alloc_elem`（按 n 元素计费 + `16+8n` bump）。
  - 11：`panic_expect`、`map_has`、`vecstr_get`、`res_new_i64/f64/str`、`res_unwrap_i64/f64/str`、`frame_push`、`frame_pop`。
  - 2：`panic_m4002_op`（溢出/移位/取负携带操作数组模板，含 u64 重解释与 `op` 字符映射）、`panic_m4004_op`（除零/取模零携带操作数组模板）。
  - 合计 `3+26+4+53 = 86`；测试用 `WebAssembly.Module.imports(new WebAssembly.Module(bytes))` 断言**全部 86 项** module 为 `ming` 且 `typeof runtime.imports[name] === 'function'`，并以实例化签名校验兜底。
- **值模型**：`strTable` / `objTable`（`int` 内部用 BigInt 存值、`float`、`str`、`vec`、`map`、`enum` Result）；`keyStr`/`debugStr`/`displayStr` 与 `interp.js` 同口径（float 显示 `1.0`、`NaN/Infinity/-Infinity`）。
- **输出目录保护**：`--out` 指向已存在普通文件,或目录中已有同名产物但非 web 目标输出（无 `program.json` 或 `target!=="web"`）→ `WebTargetError(MING_WEB_E_OUTDIR)` 具名失败,不覆盖用户文件;重建本工具产出目录（含 `program.json`）允许覆盖。
- **panic**：导入抛 `MingWebError { code, message, span }`；`Error.toString()` 返回 `M40xx: 消息`；wasm trap 映射为 `M4005 wasm 执行异常:<msg>`（与 VM 同模板）。
- **配额**：默认 `maxSteps=Infinity`、`maxAlloc=268435456`、`maxMs=600000`（与 VM 构造默认一致）；`chargeAllocBytes` 按 n 计费、S 拼接不额外计费处与 VM 一致；可用 `createRuntime(bytes, { maxSteps, maxAlloc, maxMs, spans })` 覆盖。
- **参数/返回封送**（与 `vm.js callCompiled` 一致）：
  - `i64`/`u64`（JS number/字符串/BigInt → `BigInt`，检查范围）、`f64`（number/字符串）、`str`（入 `strTable` 传句柄）。
  - `Vec[i64]`/`Vec[f64]`：写入线性内存 `[len][cap][elems]`（调用前保存 `paramTop`、`finally` 复位；搬运不计费）；`Vec[str]` / `Map[str,*]`：入 `objTable` 传句柄。
  - 返回：`str` 读 `strTable[raw]`；`Vec[i64/f64]` 读线性内存；`Vec[str]`/`Map` 读 `objTable`；`u64` 以 `BigInt.asUintN(64)` 还原；`unit` 显示 `()`。
  - 输入不接受隐式转换：错误类型/越界/JSON 解析失败 → `MING_WEB_E_ARG`；未导出函数 → `MING_WEB_E_NOFUNC`；导出缺失 → `MING_WEB_E_EXPORT`；参数个数不符 → `MING_WEB_E_ARGS`。
- **API**：
  - `runtime.call(nameOrExportName, args)` → Ming 显示字符串（`int` 十进制、`f64` 经 `floatStr`、`str` 原样、`unit` `()`）；panic 抛 `MingWebError`。
  - `runtime.callRaw(nameOrExportName, args)` → 原始 JS 值（`BigInt`/`number`/`string`/数组/`Map`/`null`）。
  - `runtime.imports` / `runtime.exports` / `runtime.memory` 只读内省（测试用）。
  - 浏览器：`window.MingWeb = { version, runtime, functions, call(name,args), callRaw(name,args), ready }`（`ready` 为 resolve 到 api 的 Promise）；`boot()` 挂载 `[data-ming-fn]` 卡片，监听 `form[data-ming-form]` 的 `submit`，结果写 `[data-result]` 的 `textContent`，错误写 `[data-error]`（`hidden=false`）并置 `data-status="ok|err"`；无 `innerHTML`、无 `eval`。

## 6. 离线可用与安全

- `index.html` 不引用任何外部 URL / CDN / 字体 / 网络请求；内联 wasm base64、内联 manifest 与 `strConsts`，`file://` 双击可用。
- 标题/函数名/参数名在 HTML 文本与属性中均 HTML 转义（`& < > " '`）；内联 JS 中的 `PROGRAM` / `STR_CONSTS` 经安全 JSON 序列化（`< > &` → `\u003c/\u003e/\u0026`，U+2028/2029 转义），`</script>` 不会逃逸；测试覆盖标题含 `<script>alert("x")</script>` 的情形。被裁导入为 fail-closed stub（调用抛 `MING_WEB_E_IMPORT`），不静默返回或调用任意实现。
- 不拼接源码文本进 JS；无 `eval` / `new Function`；UI 仅用 `textContent`。
- 产物可被任意静态服务器托管（无需 WASM MIME 配置，因为 wasm 已内联；`app.wasm` 仅作独立文件提供）。

## 7. 浏览器支持矩阵

| 能力 | Chrome / Edge | Firefox | Safari |
|------|---------------|---------|--------|
| WebAssembly + BigInt 集成（i64） | 67+ / 79+ | 68+ | 14+ |
| 经典内联脚本跑 `index.html`（含 `file://`） | ✅ | ✅ | ✅ |
| `ming-web.js` 外部 ES module（需 HTTP(S)，`file://` 受 CORS 限制） | 61+ | 60+ | 11+ |
| 模拟 DOM 表单 / `output` 元素 | ✅ | ✅ | ✅ |

不支持 IE；无 WebAssembly 或 BigInt 的环境中 `createRuntime` 会因 `WebAssembly`/`BigInt` 缺失报错（页面显示为脚本错误）。

## 8. 测试（`tests/web_test.mjs`）

```bash
node --check src/webtarget.js tests/web_test.mjs
node tests/web_test.mjs        # → Web 测试: 140 通过, 0 失败;exit 0/1;临时目录用后清理
```

覆盖：示例 `ming check` / `run --tree` / `--no-wasm` / 默认 / `--strict-wasm`（均输出 `55`）、`fmt --check`；四件产物存在与 `program.json` schema/声明序/`wasm:false`；两次构建 + 全新 `check/compile` 再构建逐字节相同；HTML 卡片/控件（number×5、text×1）/结果与错误区/内联 base64 与 `app.wasm` 一致/manifest 内联一致/无外网/无 `eval`/内联脚本 `node --check`；XSS 转义与 `</script>` 唯一；Node `import(ming-web.js)` + `createRuntime` 调用 `fib(10)=55`、`fib(20)=6765`、`fib(0/1/-3)`、`gcd(48,18)=6`、`gcd(0,5)`、`gcd(5,0)`、`gcd(0,0)`、`addf(0.5,0.25)=0.75`、`addf(1,2)=3.0`、`greet("ming")="hi ming"`、`greet("明")`、`callRaw` 类型、exportName 调用、内嵌运行时；与 `--tree`/`--no-wasm`/默认输出逐行一致；86 项导入全覆盖；除零 M4004 / 溢出 M4002 / `Vec[i64]`/`Vec[str]` 越界 M4003 / Map 缺键 M4007 消息与 CLI 对照、panic 后 runtime 可复用；Vec/Map 形参、插值 `str_from_i64/f64`、`std.math`(hypot/ln 与 min/max/pi/e 的 NaN/±0/±Infinity 边界)；无 eligible 具名错误且不落盘；模拟 DOM `boot()`/`window.MingWeb`/表单成功与错误提交；API 表面与 `formatWebManifest` 确定性；P4-4：4 个示例 `scanWasmImports` 精确 used 集合（fib 9 / strings 7 / math 6 / containers 4）、裁剪 glue 含已用处理器并省略未用处理器体与 `MATH_SPECS`、86 键顺序=wasm 导入规范序、未用 math/非 math stub 调用抛 `MING_WEB_E_IMPORT`、`fullRuntime` 恢复全部处理器且 26/26 math 直接映射逐项一致、默认 vs `fullRuntime` 的 `app.wasm`/`program.json` 逐字节相同、table 节/截断 wasm 保守 fallback；P4-A2 追加 19 条直接测试：`planWebRuntimeImports` 已知导入返回 used / 未知非 math 与未知 `math_` 导入 fail-closed `WebTargetError(MING_WEB_E_IMPORT)`、`fullRuntime:true` 不扫描保留完整运行时、`call_indirect`/table 指令/table 导入/element 节 fallback、valtype `0x63/0x64` 在 locals/typed select/blocktype/global import 显式拒绝 fallback（数值 valtype `0x7e` 对照），并锁定指令流 `0x63/0x64`（f64.lt/gt 数值 opcode）不被误拒。

## 9. 示例

`examples/web_fib.ming`（`ming fmt --check` 通过；`ming run` 输出 `55`；三引擎 + `--strict-wasm` 一致）：

```ming
fn fib(n: i64) -> i64 {
    if n <= 1 {
        return n;
    }
    return fib(n - 1) + fib(n - 2);
}

fn gcd(a: i64, b: i64) -> i64 {
    let mut x: i64 = a;
    let mut y: i64 = b;
    while y != 0 {
        let t: i64 = x % y;
        x = y;
        y = t;
    }
    return x;
}

fn addf(a: f64, b: f64) -> f64 {
    return a + b;
}

fn greet(name: str) -> str {
    return "hi " + name;
}

fn main() with io {
    print(str(fib(10)));
}
```

`program.json` 中 `fib/gcd/addf/greet` 为 `wasm:true`（`m0..m3`），`main` 为 `wasm:false`。示例也可作为 `tests/web_test.mjs` 的构建输入。

## 10. 限制与未决

- **CLI 已接入**：`bin/ming.js build --target web [file] [--out 目录] [--title 标题] [--json]` 已交付（行为见 §3）；`GUIDE`/`README`/`plan` 与 `tests/run.mjs` §147 已同步。
- **无在线 playground 托管**：只生成静态文件，不提供服务器/上传；`file://` 或任意静态托管均可。P3-A 新增离线静态 playground 生成器（`scripts/build-playground.mjs`，预编译固定策划示例，见 §12）；托管/部署仍由外部完成，也不提供浏览器内 Ming 编译器。
- **运行时按内嵌 `app.wasm` 裁剪（P4-4）**：默认生成物专化于随包 `app.wasm` 的直接 `call` 集合；`createRuntime(otherWasm)` 若调用被裁导入 → `MingWebError(MING_WEB_E_IMPORT)`（不静默）；需要通用运行时用 `renderWebTarget({ ..., fullRuntime: true })` / `buildWebTarget({ ..., fullRuntime: true })` 重新生成（CLI 不新增旗标）。扫描器对 table/call_indirect/未知操作码/解析错误保守回落完整运行时；`app.wasm`/`program.json` 与裁剪前逐字节一致（仅 glue/HTML 变化）。
- **无 TLS / 后端逻辑**：纯前端 wasm 计算；不能调用 `io/fs/net`（这些效果本就不在 wasm 资格面）。
- **错误位置（span）未显示**：`compiled.spans` 未随产物发布，panic 只显示码 + 消息；消息文本已与 VM/tree 逐字一致。
- **整模块发射失败粒度粗**：任一 eligible-shape 函数在 `emitBody` 被拒绝（如数值 `VecLit`）会让 `tryCompileWasm` 返回 null，整个 web 构建抛 `MING_WEB_E_WASM_COMPILE`；没有按函数剔除后再编译（需要 `wasm.js` 资格/发射同步，不能由 webtarget 私自近似）。
- **`index.html` 默认配额**：沿用 VM 默认（`maxSteps=Infinity`、`maxMs=600000`、`maxAlloc=268435456`），死循环函数最长可卡页面到墙钟熔断；嵌入方可改用 `createRuntime(bytes, { maxSteps, maxMs, maxAlloc })`，内联页面若需更紧限制可在 `boot()` 处扩展（未做，保持与 VM 默认一致）。
- **CSP**：`index.html` 用内联脚本，若部署方有严格 CSP 需允许 inline（或改用 ESM 入口 `ming-web.js` 配外部模块加载；后者需 HTTP 托管）。
- **浏览器实测**：本轮在 Node 24 验证 ESM 产物、wasm 实例化、导入覆盖与模拟 DOM；未在真实浏览器引擎跑端到端（无浏览器自动化依赖），支持矩阵按 WebAssembly/BigInt 标准版本给出。

## 11. 未来

1. （已完成）`bin/ming.js build --target web` 已集成（`--out` 默认 `dist/web`、`--title`；`WebTargetError` → stderr + exit 1）；`tests/run.mjs` §147 + `tests/web_test.mjs` 双重覆盖。
2. 把 `compiled.spans`（仅函数/表达式的精简表）写入 `program.json`，页面错误显示行号。
3. （已完成 P4-4，未发布）按实际 wasm imports 裁剪 runtime glue（默认已用实现 + math 直接映射 + 未用 stub；`fullRuntime: true` 保留 86 项全表；见 §13）。
4. 发射期拒绝的形态（数值 `VecLit`/`MapLit`、`Vec.len()`/`Map.len()`）在 `wasm.js` 修复后自动进入可导出面（webtarget 零改动）。
5. 页面增强：示例参数预设、调用历史、键盘快捷键、复制结果、`--template` 自定义主题；可选 `WebAssembly.instantiateStreaming` 外部 `.wasm` 模式。
6. `Vec`/`Map` 返回值支持需先修 `src/wasm.js` 发射面（当前拒绝）；之后页面显示与输入预设自动纳入；更多 UI 回归（真实 headless 浏览器）。

## 12. 静态 playground 生成器（P3-A，未发布）

`scripts/build-playground.mjs`（零依赖 Node ESM）把**固定策划示例集**经同一 `renderWebTarget` 预编译为自包含离线静态目录：

```bash
node scripts/build-playground.mjs [--out <目录>] [--title <文本>] [--json] [--help]
# 默认输出 <repo>/dist/playground/（.gitignore 已忽略）；--json 输出确定性摘要
```

- **产物结构**：`<out>/index.html`（示例目录：示例选择 `nav` + 每示例源码 `<pre><code>` + 指向 `<slug>/index.html` 的 `iframe` 预览 + 独立页面链接；顶层无脚本/外链）、`<out>/playground.json`（schema `ming-playground/1`：`generator/version/target/title/ming/examples[...]`，兼作自有产物标记）、每示例 `<slug>/{index.html,ming-web.js,program.json,app.wasm,source.ming}`（前 4 件与 `ming build --target web` 同源产物，`source.ming` 为示例源码副本）。
- **策划示例（顺序固定）**：`examples/web_fib.ming`（fib/gcd/addf/greet + 字符串）、`examples/web_strings.ming`（字符串/插值）、`examples/web_math.ming`（数值/循环/std.math）、`examples/web_containers.ming`（Vec/Map 形参）；全部通过 `fmt --check`、`run --tree` 与 `--strict-wasm` 输出一致、`--target web` 构建成功。
- **确定性**：无时间戳/随机/机器绝对路径；同一输入两次生成（以及重建已有 playground 目录）文件树逐字节相同（sha256 对照）。
- **离线与安全**：无 http(s) URL/CDN/外链 script/link/@import/外部字体；顶层仅有相对链接与 `iframe`（`file://` 与任意静态托管可用）；每示例页继承 web 目标的内联 base64 wasm/HTML 转义/无 `eval`/无 `innerHTML`。
- **输出目录保护**：拒绝覆盖非空且无有效 `playground.json`（`generator=ming-playground`）标记的目录或普通文件（`MING_PLAYGROUND_E_OUTDIR`）；重建自有目录会清理陈旧文件；渲染全部成功后才写盘。错误码 `MING_PLAYGROUND_E_OUTDIR` / `_SOURCE` / `_CHECK` / `_WEB` / `_TITLE`（stderr + exit 1）。
- **诚实边界**：**只预编译固定示例集**，不是浏览器内 Ming 编译器，不能运行任意用户代码；仅 wasm-eligible 纯函数/容器形参（见 §4）；不包含服务器、上传、部署或托管（静态目录可由外部自行托管）；未做真实浏览器自动化 E2E（Node 导入生成运行时黄金值 + 模拟 DOM 接线 + 静态 HTML/内联脚本检查；真实浏览器/键盘/视觉仍需人工或外部工具）。`--target web` 子集限制（无 io/fs/net/闭包/泛型/契约等）同样适用。
- **测试**：`node tests/playground_test.mjs`（96 断言，独立零依赖，临时目录用后清理；含 P4-4 体积基线 8 条）；CI `docs-and-matrix` job 运行该测试。无新 `src/*.js`、无新语言语义/CLI 子命令。

## 13. P4-4 运行时 tree-shake 与体积基线（未发布，2026-12-28）

- **裁剪范围**：非 math 60 个处理器移入 `WEB_IMPORT_IMPLS`，渲染期只把实际 used 集合的处理器源码嵌入运行时；26 个 math 导入按 `MATH_IMPORTS` 直接内联 `Math.*`/零参 `pi`/`e`；其余 86 键中的未用项统一为 `stubImport`（抛 `MING_WEB_E_IMPORT`，fail-closed）；全部 86 键按 wasm 导入节规范序保留（实例化要求每个已声明导入可调用）。`app.wasm`/`program.json` 字节不变（`webtarget.js` 不改 `wasm.js` 导入表/编号）。
- **保守回落**：`scanWasmImports` 对 table/element 节、`call_indirect`、未知操作码/前缀（SIMD/threads/GC 等）、解析错误返回 `fallback:true` → 渲染完整运行时；实际使用但无实现的导入 → `WebTargetError(MING_WEB_E_IMPORT)`，绝不 stub 已用导入。
- **实测体积（`renderPlayground()` 4 固定示例；未改前 HEAD 实测 vs P4-4 后）**：

| 示例 | `ming-web.js` 前 → 后 | 降幅 | `index.html` 前 → 后 | 降幅 |
|------|------------------------|------|----------------------|------|
| `fib` | 38,638 → 28,373 B | −26.6% | 48,765 → 38,498 B | −21.1% |
| `strings` | 38,433 → 27,007 B | −29.7% | 48,048 → 36,620 B | −23.8% |
| `math` | 38,751 → 27,561 B | −28.9% | 49,646 → 38,454 B | −22.5% |
| `containers` | 38,240 → 27,152 B | −29.0% | 47,740 → 36,650 B | −23.2% |

- **守卫（`tests/playground_test.mjs`）**：4 个固定示例逐一断言 `ming-web.js` ≤ **30,000 B** 且 `index.html` ≤ **40,000 B**（当前余量 fib 最小：glue −1,627 B / html −1,502 B）；`tests/web_test.mjs` 断言 scanner used 集合（fib 9 / strings 7 / math 6 / containers 4）、裁剪 glue 存在/缺失处理器体、stub 抛 `MING_WEB_E_IMPORT`、`fullRuntime` 恢复全部实现、`app.wasm`/`program.json` 字节不变。
- **验证**：`node tests/web_test.mjs` 121/0、`node tests/playground_test.mjs` 96/0、`node tests/docs_check.mjs` 30/30、`node tests/known_defects.mjs` 18 ✓、`node tests/coverage_gate_test.mjs` 49/49；`node --check src/webtarget.js tests/web_test.mjs tests/playground_test.mjs`；`ming build --target web examples/web_fib.ming --out <temp>` 实测 28,367 / 38,480 B（默认标题；playground 标题 28,373 / 38,498 B）。无新 `src/*.js`、无版本 bump（仍 v1.27.3）、无新诊断码、零第三方依赖。

## 14. P4-A2 Web/AOT 体积守卫收尾（未发布，2026-12-29）

- **树摇 fallback/未知导入直接测试**：渲染期导入规划抽为导出纯函数 `planWebRuntimeImports(wasmBytes, { fullRuntime })`（行为与既有内联逻辑一致：`fullRuntime:true` 或扫描 fallback → `usedNames:null` 完整运行时；已用导入不在实现表 → `WebTargetError(MING_WEB_E_IMPORT)`，绝不把已用导入变 stub）。`renderWebTarget` 改调该函数，`app.wasm`/`program.json` 与产物字节不变。
- **scanner valtype `0x63/0x64` 显式拒绝**：`readValtype`/`skipBlocktype` 在 locals、typed select、blocktype、global 导入位置遇引用类型 valtype `0x63/0x64` 立即具名报错并保守返回 `fallback:true`（此前按单字节跳过会与后续 heaptype 错位）；指令流里的 `0x63/0x64` 是数值 opcode（f64.lt/gt）保持接受，测试双向锁定。
- **perf 观察**：`scripts/perf_trend.mjs` 按两份 JSON 的 metric 键并集比较，P4-0 的 `web_fib_kb`/`web_math_kb`/`aot_total_kb`/`aot_bytecode_kb` 已自动进入 `perf --quick --json` 对比；CI perf-trend job 仍 `--threshold 20 --warn-only`（仅 WARN 不阻断，不提升硬门禁、不改基线阈值）。`--self-test` 32/32（含 `web_fib_kb ×1.3` 与 nullable `native_c_kb` skip 用例）。
- **守卫/验证**：`node tests/web_test.mjs` 121→**140/0**、`node tests/playground_test.mjs` **96/0**（`ming-web.js ≤ 30,000 B`、`index.html ≤ 40,000 B` 守卫保持；实测 fib 28,373/38,498 B、strings 27,007/36,620 B、math 27,561/38,454 B、containers 27,152/36,650 B）、`node scripts/perf_trend.mjs --self-test` 32/32、`docs_check` 30/30、`known_defects` 18 ✓、`coverage_gate_test` 49/49。无新 `src/*.js`、无版本 bump（仍 v1.27.3）、无新诊断码、零第三方依赖、无语义/协议变更。
