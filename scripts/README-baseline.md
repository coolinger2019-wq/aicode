# scripts/capture_baseline.mjs — 蹦床化前后基线采集与对照

> 归属:ADR-028(VM 蹦床化)§7.1 门槛 2/3/8/11;plan §15.2 W1-B(W3-A 消费)。
> 本文件是辅助说明;权威实现与字段注释在 `scripts/capture_baseline.mjs` 头部与各函数上方。

## 用法

```bash
# 1) 改造前/后各采集一份(建议 --label 标明状态,本工具不自动写时间戳/主机名)
node scripts/capture_baseline.mjs --out baseline-before.json --label "before trampoline"
node scripts/capture_baseline.mjs --out baseline-after.json  --label "after trampoline"

# 2) 一键对照(打印三块差异 + 三行 PASS/FAIL/SKIP 汇总)
node scripts/capture_baseline.mjs --compare baseline-before.json baseline-after.json

# 3) 若要求字面「所有文件 sha256 相同」口径(把 dist/runtime/** 的**内容变化**也计入 FAIL)
node scripts/capture_baseline.mjs --compare baseline-before.json baseline-after.json --include-runtime
```

> 注意:`--include-runtime` **只影响** `dist/runtime/**` 的**内容变化**判级。runtime 文件的
> **缺失/新增** 默认就已计入 aot FAIL(见下),不需要该旗标。

退出码:`0` 采集成功 / 对照无 FAIL;`1` 对照存在 FAIL;`2` 用法错误或采集失败(probe/build 不可用)。

> **零证据即 FAIL(X5)**:空集合 / 字段缺失 / 形状非法**不是**"没有差异",对照一律判 FAIL。
> 汇总行会逐块给出 `probe/bench/aot: PASS|FAIL|SKIP`,并单独打印 `SKIP 块:` 行点名
> (目前只有「基线 aot.mode=source,本轮不适用」会 SKIP);结论行也带上块名,不再用
> 「PASS(含 SKIP)」含糊带过。

## JSON 结构(顶层键序固定)

```text
tool: "capture_baseline"   format: 1   label: <--label 或 null>
probe: 探针快照           bench: 性能基准           aot: 产物指纹
```

### probe(`scripts/probe_async_resume.mjs --json`)

| 字段 | 含义 |
|---|---|
| `exitCode` | 探针子进程退出码。**非 0 是正常状态**:verdict 不是 `go` 时探针故意 exit 1 |
| `verdict` | `go` / `go-depth1-only` / `no-go` |
| `reference.{steps,out,exitCode}` | 不暂停跑到底的参考路径 |
| `pausePoints` / `boundaryOk` | P1:扫描到的暂停点数 / 已产出输出是参考前缀的点数 |
| `framesAlive` | P2:停下那刻帧链仍存活(`frames.length > 0`)的暂停点数 |
| `byDepth[]` | P3:每帧深 `{depth, tried, matched}` |

判据(ADR-028 §7.1 门槛 2/3):`pausePoints` 不得减少;帧深 1 的 `matched/tried` 不得下降;
帧深 ≥2 允许由 0 翻转为全一致,但不得变差(缺层/匹配数下降 → FAIL)。`reference.steps` 变化只作 INFO。

**零证据判据(X5)**:`byDepth` 为空(任一侧)→ **FAIL**(不是 SKIP/PASS);
改造后的层集合必须非空且与基线**完全一致**(缺层或凭空多出的层 → FAIL);
`byDepth` 行字段缺失/非数字、重复 `depth` 同样 FAIL——空集合不再被当成"没有差异"。

### bench(`tests/bench.mjs`,文本解析)

| 字段 | 含义 |
|---|---|
| `exitCode` / `error` | 子进程状态;解析不到任何项时 `items: []` + `error` |
| `parse` / `fields` / `benchRaw` | 解析方式与摘要(`tests/bench.mjs` **没有 `--json`**,只能文本正则) |
| `items[]` | `{name, treeMs, vmMs, speedup, ccMs, ccPerVm}` |
| `invariant[]` | 两项契约 invariant 的 `vmUsMedian / treeUsMedian`(信息性) |
| `total` | 各项耗时合计(参考,不单独判 FAIL) |

判据(ADR-028 §5 R7):**任一 bench 项 VM 腿耗时变化 > +5% → FAIL**;阈值比较用未取整的百分比。

**零证据判据(X5)**:`items` 为空(任一侧)、项集合两侧不一致、项名重复、或任一项
`vmMs` 不是**有限正数**(`null`/`NaN`/`0`/负数,任一侧)→ **FAIL**。
`vmMs: null` 绝不能被算成 `-100%`「改善」,也不能以「基线耗时为 0」为由静默 SKIP。

### aot(`bin/ming.js build --json --clean-cache`,临时项目目录)

| 字段 | 含义 |
|---|---|
| `mode` | `bytecode`(存在 `dist/app.bytecode.json`)或 `source`(build 回退源码模式) |
| `sample.{name,entry,program}` | 固定样本:纯字节码函数(fib + while 循环 + 分支),随基线落盘便于审计 |
| `files` | `{相对路径: sha256}`;覆盖 `dist/` 下**每个文件**(含 `dist/runtime/**`),键已排序 |
| `fileCount` | 文件数(参与校验:必须等于 `files` 键数) |

判据(ADR-028 §4.1 / §7.1 门槛 8),分两层:

1. **字节码产物文件**(`dist/` 下非 `dist/runtime/**` 的文件)sha256 **逐一相同**:
   任一新增 / 缺失 / 内容不同 → **FAIL**。
2. **`dist/runtime/**`**(`src/*.js` 的副本,不是字节码产物):
   - **内容变化**(sha 变)**默认只作 INFO** —— 蹦床化改动 `src/vm.js` 必然改变其副本;
     加 `--include-runtime` 才把内容变化也计入 FAIL。
   - **缺失 / 新增 一律计入 FAIL** —— runtime 文件集合变了就是产物结构变了;
   - **runtime 集合整体消失**(基线 > 0 个 → 改造后 0 个)单独 FAIL:
     `dist/ming-app.mjs` 依赖该目录,不能因为「差异都是 INFO」而放过。

改造后 `mode` 从 `bytecode` 变 `source` → FAIL。

**零证据判据(X5)**:`files` 为空(任一侧)→ **FAIL**;`fileCount` 缺失或与 `files` 键数不一致
→ FAIL;`mode` 缺失/非法 → FAIL。仅当**基线**显式为 `mode=source`(基线本来就不是字节码产物)
时才 SKIP,并在汇总行点名该块。

## 判据实现口径(需要知道的两处工程裁决)

1. **`dist/runtime/**` 的「内容变化」默认不计入 aot FAIL**,但「缺失/新增」**默认计入**。
   前者是 `src/*.js` 的副本,蹦床化改动 `src/vm.js` 必然改变其 sha256,而判据是
   「**字节码产物** sha256 不变」,故内容差异打印为 INFO;后者是产物结构变化,
   一旦放过,删掉 `dist/runtime/src/vm.js` 甚至整个 `dist/runtime/` 都会 PASS(实测过)。
   加 `--include-runtime` 可把内容差异也切回字面「所有文件逐一相同」口径。
2. **`.ming-cache/build-cache.json` 不取指纹**。它含 `builtAt` 时间戳(非确定性),且是缓存不是产物。
   指纹范围 = `<临时项目>/dist/**`。

## 确定性

同一源码状态下两次采集,除耗时字段外 JSON 逐字节相同(键序固定,无时间戳/主机名/绝对路径)。
耗时字段(唯一波动项):`bench.items[*].{treeMs,vmMs,speedup,ccMs,ccPerVm}`、
`bench.invariant[*].{vmUsMedian,treeUsMedian}`、`bench.total.{treeMs,vmMs}`。

复核要点:两次采集之间 `src/`、`bin/`、`tests/bench.mjs` 若被并发修改,probe 结果与
`dist/runtime/**` 指纹会随之变化——这是**状态变了**,不是工具不确定。

## 已知限制

- `tests/bench.mjs` 无 `--json` 且本任务禁止改它:只提取文本行里稳定出现的
  `tree=..ms vm=..ms 提速 ..x`、`cc=..ms cc/vm ..x`、invariant 中位 µs;文本格式若改,解析会
  退化为「零项」,对照判 **FAIL**(不再是 SKIP),提示应同步本工具的正则/字段。
- bench 5% 阈值对机器负载敏感(ADR-028 §5 R7 明确要求 5%);`bench.mjs` 自身 3 次取最小已降噪,
  但对照时仍应独占总机(plan §15.3 强制串行)。单次运行不要拿来当性能结论。
- probe 的深帧数字依赖 `src/vm.js` 当前实现;采集时若 W1-A 正在改解释器,「before」不是稳定基线
  (应在改造开始前采集,或从干净副本采集)。
- aot 的 `app.bytecode.json` 含 `builtBy: <VERSION>`:版本号变化会改变该文件 sha256。
  跨版本对照时这属于预期差异,应先确认版本号未变。
- 采集端零证据守卫:`probe.p3_resumeByDepth` 为空或 aot 样本未产出任何文件时,
  采集直接 **exit 2** 拒绝写出基线(避免先写出一份"空基线"再在对照端全 PASS)。
- 采集在 `os.tmpdir()` 建独立项目目录并清理,不写仓库;不会污染 `dist/` 或仓库根。
