# ADR-026:CDP 驱动模块化决策

> **状态**:Accepted(2026-12-05);**已落地**——入口 493 行 + `browser_auto_lib/` 7 模块(150 / 231 / 249 / 602 / 1066 / 39 / 95 行,合计 2432 行;其中 `pool.mjs` 是 T16 新增的常驻池,ADR-026 原拆分模块的拆分与验收仍按本文)
> **对象**:`examples/browser_auto_cdp.mjs`(CDP 驱动)的内部组织方式。入口路径、CLI、进程边界契约**不变**。
> **关联**:`examples/browser_auto.ming`(:115 `DRIVER`)、`examples/browser_auto_batch.ming`(:83 `DRIVER`)、`docs/browser-automation.md`(权威说明)、GUIDE §24(v1.15 条目首次登记驱动)。
> **一句话**:`proc.exec` 依赖的是「入口路径稳定」,不是「实现单文件」——因此可以在不改入口路径的前提下把实现拆成 ESM 模块。

---

## 1. 背景(本节数字全部为 2026-12-05 实测)

### 1.1 拆分前:单文件现状

行数与动作数是两套计数,别混:**本文所有行数为源码实测**;**文档口径是 28 个动作**(GUIDE 计数 = 25 分支 + `scroll` 三形态 + `cookies` 两形态,定义见 §5.1 注),不是 27。

| 指标 | 实测值 | 取数命令 |
|---|---|---|
| 行数 / 字节 | **1897 行 / 81,008 字节**(UTF-8) | `node -e "const s=require('fs').readFileSync('examples/browser_auto_cdp.mjs','utf8');console.log(s.split('\n').length-(s.endsWith('\n')?1:0),Buffer.byteLength(s))"` → `1897 81008` |
| 语法门 | `node --check examples/browser_auto_cdp.mjs` → exit 0,**且这是它唯一的静态检查** | 同左 |
| 第三方依赖 | **0**;只有 `node:fs` / `node:os` / `node:path` / `node:http` / `node:child_process` | 见 §5.1 K-5 |
| 拆分前 sha256 | `BD2E3B43127213E088CB4BEE18A68D5B6641A41DDC21E0CA3DBC61D084FC7216` | `Get-FileHash examples\browser_auto_cdp.mjs -Algorithm SHA256` |

文件里混了七类东西,彼此只靠“在同一个文件里”耦合:

1. 参数与小工具(`parseArgs`/`toBool`/`toInt`/`toFileUrl`/`sleep`/`randInt`);
2. stderr 与告警通道(`oneLine`/`warn`/`flushWarnings`/`writeFdSync`,以及 `warnStreaming` 状态)
3. `--block` 枚举归一化 + Fetch 域资源拦截(`BLOCK_TYPE_MAP`/`normalizeBlockTypes`/`enableFetchBlocking`);
4. 内置静态服务器(`MIME`/`startStaticServer`,含 `/api/items` 演示分页接口与路径穿越防护);
5. 浏览器定位 / 启动 / 反爬(`UA_POOL`/`pickUA`/`parseProxy`/`STEALTH_SCRIPT`/`findBrowser`/`launchChrome`/`pageWsUrl`);
6. CDP 客户端(`CDP` 类)与动作脚本解析(`parseLine`/`splitOnce`/`loadScript`);
7. `Runner`(27 个 `case` 标签、25 个互斥调度分支)与主流程(`runOnce`/`main`/`finish`)。

`node --check` 只校验这一个文件:单文件时“检查面 = 实现面”;一旦拆开,检查面必须同步扩到目录(见 §5.2 C-2)。

早前文档登记值已漂移:早期快照标注的行数、仓库根 `plan.md`(浏览器自动化任务计划,**不是** `docs/plan.md`)的 **1492 行 / 25 个动作**(`plan.md:13`)都与源码不符。本 ADR 一律以 §1.1 实测为准,并把文档校正写进落地清单 S-7。

> **时效**:上表是拆分前基线。对当前入口重跑同一行数命令得到 `493 24848`(T16 池模式接线后;拆分完成时是 `445 22415`);拆分前 sha256 只能对拆分前提交或 `snap-R0` 快照核对(§6.0/§6.4)。

### 1.2 调用契约:谁在寻址这个文件

```
examples/browser_auto.ming:115          const DRIVER: str = "examples/browser_auto_cdp.mjs";
examples/browser_auto_batch.ming:83     const DRIVER: str = "examples/browser_auto_cdp.mjs";
        ↓
std.proc.exec("node", [DRIVER, "--script", plan, ...])
```

契约只有四条,全部落在**进程边界**上:

| # | 契约面 | 具体内容 |
|---|---|---|
| 1 | 寻址串 | 相对 CWD 的入口路径 `examples/browser_auto_cdp.mjs` |
| 2 | argv | 27 个旗标:`--script`/`--out`/`--serve`/`--serve-port`/`--browser`/`--chrome`/`--profile`/`--cookie-file`/`--headless`/`--width`/`--height`/`--timeout`/`--nav-timeout`/`--retries`/`--backoff`/`--ua`/`--locale`/`--timezone`/`--proxy`/`--slow-mo`/`--block`/`--jitter`/`--scroll-idle-rounds` + 池模式 4 个:`--plans`/`--plan-dir`/`--pool-size`/`--out-dir`(`--plans` 与 `--plan-dir` 互斥;池旗标与 `--script` 互斥) |
| 3 | stdout / `--out` | stdout **一行 JSON**;`--out` 落 `runOnce()` 的完整结果(批量“每目标一份结果”靠它)。二者**不完全相同**:`attempts` 由 `main()` 在成功后追加,而 `--out` 在 `runOnce()` 内先写,所以 `--out` **不含 `attempts`**;失败时 `runOnce()` 抛错,`--out` 不落盘。池模式(无 `--script`)stdout 摘要为 `{ok,poolSize,plans,totalMs}`,完整结果落 `--out-dir`;`--out` 仅单 plan 模式有效 |
| 4 | stderr + 退出码 | 每次尝试失败必写 `[browser_auto_cdp] 第 N/M 次尝试失败 / attempt failed: …`(**重试路径下它就是 stderr 首行**);收尾必写 `[browser_auto_cdp] 失败 / failed: …`;告警行 `[browser_auto_cdp] 警告 / warning: …` 夹在两者之间;**exit 0/1 是唯一成功判据**(重试成功仍 exit 0) |

没有一条提到“实现由几个文件组成”。

**stderr 行序(2026-12-05 实测,附录 B 有完整回显)**:重试路径下三行有序 ——

1. `[browser_auto_cdp] 第 N/M 次尝试失败 / attempt failed: …`(**每次**失败都写:上层 55s `proc.exec` 预算可能中途杀进程,驱动宁可多写,见源码 1830–1837);
2. `[browser_auto_cdp] 警告 / warning: …`(置位 `warnStreaming` 后立刻补刷缓冲,1840–1845;只出现一次,`flushWarning` 去重);
3. `[browser_auto_cdp] 失败 / failed: …`(收尾 `finish()` 写,1883;栈行紧随其后)。

**例外**:进重试循环**之前**抛的配置错(`缺少 --script` / 空脚本,1816–1818)没有 attempt 行,首行直接是 `失败 / failed:`,后跟栈。

因此 §1.2 第 4 行的判据是**“三行有序 + exit 0/1”**,不是“告警在最前”。上层 `browser_auto_batch.ming:143 clean_reason()` 取 stderr 首行:重试路径拿到 attempt 行、配置错拿到 failed 行——两行都含根因文本,所以顺序换位会改 CSV 的 `error` 列(见 R-1)。

> **行号口径**:本节与 §3.1 引用的入口行号(`1830–1837` / `1840–1845` / `1816–1818` / `1883` / `1780–1845` 等)都指拆分前单文件(1897 行)。拆分后入口 445 行、T16 后 493 行,这些行号不再对应;定位请按符号(`main()` / `runOnce()` / `finish()` / `setWarnStreaming`)。

### 1.3 基线与失败面证据

| 场景 | 命令 | 实测 |
|---|---|---|
| 单页 19 步 | `node bin/ming.js run examples/browser_auto.ming` | exit 0,6s;`完成步数 / steps : 19`;`PASS` |
| 批量 4 目标 | 清空 `collect.csv` 后 `node bin/ming.js run examples/browser_auto_batch.ming` | exit 0,11s;`本次执行 / ran : 4`、`本次成功 / ok : 4`、`跳过 / skip : 0`;`PASS` |
| 批量每目标 | `.ming-browser/out/p0..p3.json` | 4 份 `ok:true`;步数 7/7/6/5;端口互异(某次实测 14083/14082/14081/14080;p2 `pages=3`,p3 `scrollRounds=6`) |
| 未知动作 | `node examples/browser_auto_cdp.mjs --script <bad.txt> --headless true --retries 1` | exit 1;首行 `第 1/1 次尝试失败 / attempt failed: …`,末行 `失败 / failed: 第 1 步失败 / step 1 (nosuchop): 未知动作 / unknown op: nosuchop` |
| 告警顺序 | 同上加 `--block image,nosuchtype` | 三行有序:首行 `第 1/1 次尝试失败 …` → 次行 `警告 / warning: 未知 --block 类型…` → 末行 `失败 / failed: …`;exit 1(**告警不在首行**) |
| `--script` 空/缺 | `--script <空文件>` / 不给 `--script` | exit 1;`动作脚本为空 / empty action script` / `缺少 --script / need --script <plan.txt>` |
| CWD 无关 | 从 `C:\` 用**绝对**入口 + 绝对 plan | exit 0(单文件时成立;拆分后必须仍成立,见 C-3) |

> **坑(已实测)**:批量 `RESUME=true`,不清 `.ming-browser/collect.csv` 会 4 目标全跳过。等价性验证必须先备份并清空 CSV,跑完恢复。
> **坑(已实测)**:PowerShell 5.1 的 `>` 默认写 UTF-16LE,`node` 读回时 `split('\n')` 找不到 JSON 行(报 `no JSON line in …`)。抓 stdout 一律用 `cmd /c "… > file"`,或直接读驱动 `--out` 的 UTF-8 文件。

---

## 2. 核心判断:契约绑定「入口路径」,不绑定「实现文件数」

**`proc.exec` 依赖的是「入口路径稳定」,不是「实现单文件」**;真正会破坏契约的是「把入口改名 / 挪目录」,而不是「把实现拆成几个 ESM 模块」。

论证分三步:

1. **契约要素全在进程边界**(§1.2)。ESM 的模块解析发生在**进程内**,按模块自身 URL 定位;父进程(Ming 的 `proc.exec`)只看到“一个 node 进程 + argv + 退出码 + stdout/stderr 两条流”。把实现拆成几个模块,不改变其中任何一个可观察面。
2. **归谬**:若契约真的依赖“单文件”,那么拆分前的文件也**从未自包含**——它顶部有 5 条 `node:` 内建 `import`(`fs` / `os` / `path` / `http` / `child_process`),运行时还要读 `--script` / `--out` 指定的外部文件——**单文件从来不是契约,只是当前形态**。同理,“文件内加一个函数”和“文件内加一个 import”对调用方同样不可见。
3. **正向定位敏感维度**:最小的破坏性改动不是拆分,而是 `git mv examples/browser_auto_cdp.mjs examples/driver.mjs`——两个 `DRIVER` 常量立刻 ENOENT,一行逻辑都不用动。所以敏感维度 = **路径字符串 + 进程边界**,文件数量不在其中。

**结论**:本次拆分是**实现细节重构**,不是契约变更。因此:

- 不需要改两个 `.ming` 的 `DRIVER` 常量,不需要改 `docs/browser-automation.md` 的用法行;
- 不需要升版本,不需要走 `docs/stability-contract.md` §4 弃用流程——驱动不在 §2 P1–P8 承诺面内(该文全文无 `examples/` 或驱动条款;它与仓库的契约是 §1.2 的局部契约)。
- 唯一新增的外部影响是**分发形态**:从“一个文件”变成“入口 + 目录”(C-1)。

---

## 3. 决策

### 3.1 目录布局

```
examples/browser_auto_cdp.mjs        入口:路径 / CLI / 输出 / 退出码不变(唯一被 proc.exec 寻址的文件;池模式分派也在此)
examples/browser_auto_lib/
  args.mjs      参数解析 + 进程级小工具 + stderr/告警通道
  cdp.mjs       CDP 客户端 + Fetch 域资源拦截(--block)
  browser.mjs   浏览器定位 / 启动 / 反爬(UA、代理、STEALTH)/ 调试地址
  server.mjs    内置静态服务器 + /api/items 演示分页接口
  script.mjs    动作脚本解析(parseLine / splitOnce / loadScript)
  runner.mjs    Runner 类 + 全部动作 + 步骤产物归并(collectArtifacts)
  pool.mjs      常驻 Chrome 池 + 每任务 page 生命周期 + 池模式调度(runPool;T16 增补)
```

- 用 `.mjs` 而不是 `.js`:目录内没有 `package.json`,`examples/` 被单独复制出去时仍按 ESM 解析,不依赖仓库根的 `"type": "module"`。
- 依赖方向单向,不允许反向:
  `entry → {args, cdp, runner, browser, server, script, pool}`;`pool → {args, browser, cdp, server, script}`;`runner → {args, script}`;`browser → args`;`cdp → args`;`server → ∅`、`script → ∅`、`args → ∅`(只依赖 node 内建)。**`runner → cdp` 不是 import 边**:`Runner` 不 import `CDP` 类,`runOnce()` 用 `new CDP(...)` 建好实例后再注入,属**实例注入**;把它画成 import 边会让依赖图多出一条不存在的强耦合。**`pool → entry` 同样不是 import 边**:池模式的动作执行 `drivePage` 与服务器收尾 `closeStaticServer` 由入口以 hooks 注入,避免循环依赖。**`args.mjs` 是唯一被 `runner` / `browser` / `cdp` / `pool` / `entry` 多层依赖的叶模块**;`server.mjs`/`script.mjs` 同为叶(零业务依赖),但只被入口与 `pool` 依赖(`script` 另被 `runner`)。`runner → script` 只是复用纯文本函数 `splitOnce`(8 处动作参数切分),不是动作耦合。任何反向 import(如 `cdp → browser`、`script → runner`、`pool → entry`)都是设计错误。

  入口的两条出边 `entry → args` / `entry → cdp` 是**装配必需**,不是反向依赖:S-1 把 `parseArgs`/`toBool`/`toInt`/`oneLine`/`warn`/`writeStderrSync`/`flushWarnings` 搬进 `args.mjs` 后,`main()`(1780–1845)必须 import 它们;`runOnce()` 用 `new CDP`(1594)、`enableFetchBlocking`(1629),`main()` 用 `normalizeBlockTypes`(1806),所以 `entry → cdp` 同样必须存在。T16 的 `entry → pool` 是池模式分派必需(`main()` 无 `--script` 时调 `runPool`),动作执行与服务器收尾仍以 hooks 注入。

### 3.2 七个模块:职责 + 禁止面(无重叠的判据)

| 模块 | 拥有(export) | 禁止(出现即设计错误) |
|---|---|---|
| `args.mjs` | `parseArgs`/`toBool`/`toInt`/`toFileUrl`/`sleep`/`randInt`;`oneLine`/`warn`/`flushWarning`/`flushWarnings`/`writeFdSync`/`writeStderrSync`;内部持有 `WARNINGS`/`WARNINGS_FLUSHED`/`warnStreaming`(**不导出**),导出 `setWarnStreaming()` | 不碰 CDP、浏览器、动作、选择器;不做业务路径解析——**不得 resolve CLI 路径参数**(`--script`/`--out`/`--serve` 一律按 CWD 原样使用);`toFileUrl` 里的 `path.resolve` 属 URL 构造,不在禁列 |
| `cdp.mjs` | `CDP` 类(`connect`/`on`/`send`/`evalJson`/`close`);`BLOCK_TYPE_MAP`/`normalizeBlockTypes`/`enableFetchBlocking`/`installResourceBlocking` | 不含动作语义、选择器、页面断言;不启动浏览器 |
| `pool.mjs` | `MAX_POOL_SIZE`/`clampPoolSize`;`ChromePool`(`init`/`acquire`/`openPlan`/`closePlan`/`release`/`destroy`);`runPool` | 不 import 入口(动作执行与服务器收尾由入口以 hooks 注入);不实现动作 / 选择器;不解析 argv;不写 stdout |
| `browser.mjs` | `UA_POOL`/`pickUA`/`parseProxy`/`STEALTH_SCRIPT`/`findBrowser`/`launchChrome`/`pageWsUrl` | 不发业务 CDP 消息;不含静态服务器;不含动作 |
| `server.mjs` | `MIME`/`startStaticServer`(含 `/api/items` 分页接口、路径穿越防护、`StaticServerError`) | 不 import 浏览器 / CDP / runner;不做动作 |
| `script.mjs` | `parseLine`/`splitOnce`/`loadScript` | 不执行动作;不做 opts 装配;不碰浏览器 |
| `runner.mjs` | `Runner`(`init`/帧切换/`dialog` 钩子/API 捕获/25 分支 27 op)+ `collectArtifacts` | 不启动浏览器、不建 CDP、不建服务器、不 parse argv;不写 stdout/stderr(结果只经 `steps` 返回) |

“无重叠”不只靠自觉,靠三条可执行断言(S-7):

1. 每个模块的 export 列表 ⊆ 上表“拥有”列;
2. 七个模块之间**没有同名 export**;
3. `args.mjs` 之外不出现 `WARNINGS` / `warnStreaming` 的独立副本。

### 3.3 补集:任务清单没点名、但源码里必须归属的符号

| 符号 | 归属 | 理由 |
|---|---|---|
| `oneLine`/`warn`/`flushWarning`/`flushWarnings`/`writeFdSync`/`writeStderrSync` + `WARNINGS`/`WARNINGS_FLUSHED`/`warnStreaming` | `args.mjs` | 调用方跨三类:`browser`(启动失败)、`cdp`(`--block` 告警与拦截剔除)、`entry`(装配 / 重试 / 收尾)。放进任何业务模块都会造成反向依赖。`args.mjs` 零内部依赖,故承担“进程级小工具 + 诊断通道”——它的职责名是**参数 + 进程小工具**,不是纯 parser |
| `BLOCK_TYPE_MAP`/`normalizeBlockTypes`/`enableFetchBlocking`/`installResourceBlocking` | `cdp.mjs` | 纯协议细节:枚举大小写归一、`Fetch.enable` 整条 patterns 被拒后逐个剔除重试。与“浏览器可执行文件在哪”无关 |
| `collectArtifacts` | `runner.mjs` | 输入是 Runner 产出的 `steps`,输出是产物索引;留在入口会让入口继续长动作细节 |
| `STEALTH_SCRIPT` | `browser.mjs` | 反爬注入脚本本体;入口只取 `.toString()` 注入页面 |
| `ChromePool`/`runPool`/`MAX_POOL_SIZE`/`clampPoolSize` | `pool.mjs` | 池生命周期与调度;动作执行(`drivePage`)与服务器收尾(`closeStaticServer`)由入口注入,避免 `pool → entry` 反向依赖;单 plan 模式完全不经过本模块 |

`warnStreaming` 是拆分时**唯一需要改写的共享状态**:ESM 的 import 绑定只读,入口不能 `import { warnStreaming }` 后赋值。方案:`args.mjs` 导出 `setWarnStreaming(bool)`,由 `main()` 在第一次失败尝试后调用。实测该路径的可见形态是:告警行必须排在**最终 `失败 / failed:` 行之前**(但在 `第 N/M 次尝试失败` 行之后,见 §1.2 行序说明与 §1.3「告警顺序」行)——`flushWarnings()` 在每次失败后立刻补刷(1845),`finish()` 再刷一次(1888)。

### 3.4 入口保留什么(不变量)

`examples/browser_auto_cdp.mjs` 只留:

1. 头部用法 / DSL 契约注释(它就是 CLI 文档,原样保留);
2. `main()`:`parseArgs` → opts 装配(含 `--block` 归一化、jitter 归一化、默认值)→ `loadScript` → 整段重试循环(指数退避 + `noRetry` 短路);
3. `runOnce()`:装配(静态服务器 → `launchChrome` → `pageWsUrl` → `CDP` → `Runner` → 反爬注入 → 资源拦截)→ 逐步 `runner.runAction` → 汇总 → `--out`;
4. `finish()`:stdout JSON → 失败根因 → 栈 → 刷告警 → `process.exit(code)`;
5. `main().then(finish, finish)`。

**不变量**:入口 `case '` 计数 = **0**,行数 < **500**。拆分前实测 27 个 `case`、1897 行;拆分后**实测 445 行**(含头部注释),T16 池模式接线后**实测 493 行**(仍 <500,余量 7 行),`case '` = 0。

**本 ADR 明确不做**:

- 不再把 `runner.mjs` 按动作族(导航 / 交互 / 捕获 / 产物)拆成更多文件——那是 7+ 模块,超出“消除单文件耦合”的目标;动作族只用注释分节。
- 不改动作 DSL、`--block` 枚举表、重试语义、输出字段名。
- 不改 `finish()` 的同步写 + 显式退出顺序(Windows 管道上 `process.stderr.write` 是异步的,`process.exit` 会截断——这是既有契约的一部分)。

---

## 4. 替代方案(逐个否决)

| 方案 | 否决理由 |
|---|---|
| **(a) 继续单文件** | 1897 行里 27 个 `case` 与启动器 / 服务器 / CDP 混居;检查面 = 1 文件;改一个动作要在全文件定位。它没有解决“变更耦合”和“检查面”这两件事,只是把成本留给下一次 |
| **(b) 入口改名 `driver.mjs` / 挪进 `driver/`** | 破坏 `browser_auto.ming:115`、`browser_auto_batch.ming:83` 两个 `DRIVER` 常量 + docs/GUIDE 用法行;`proc.exec` 直接 ENOENT。收益(命名更准)与代价(改所有调用点 + 用户脚本)不成比例。**入口路径是契约,不动的理由不是“省事”,是它就是被寻址的地址** |
| **(c) 打成 npm 包** | 违反“不引入第三方依赖 / Node ≥18 零依赖”与仓库形态(examples 是可复制的示例,不是包);还要 `package.json`/`files`/版本/publish 权限。分发形态变更大于问题本身 |
| **(d) 内联 bundler 合成单文件** | 引入构建步骤与不可审计产物(栈指向合成文件、`node --check` 变成检查产物);破坏仓库零构建纪律,换来的只是“仍然一个文件”这个**非契约属性** |

---

## 5. 后果(每条后果 ↔ 一条可执行验证命令)

### 5.1 保留(必须证明不变)

| # | 保留项 | 验证命令 | 本次实测 |
|---|---|---|---|
| K-1 | 入口可寻址(两条 `.ming` 的 `DRIVER` 零改动) | `node bin/ming.js run examples/browser_auto.ming`<br>`cmd /c "del /Q .ming-browser\collect.csv"` 后 `node bin/ming.js run examples/browser_auto_batch.ming`<br>跑完恢复:`cmd /c "copy /Y .zcode\adr026\collect.before.csv .ming-browser\collect.csv"` | 均 exit 0;19 步 / 4 of 4;`PASS` |
| K-2 | 动作面(25 分支 / 27 op 名,含 `sleepUntilSelector`、`dblclick` 别名;未知 op 仍由 `default` 拒绝) | `node examples/browser_auto_cdp.mjs --script .zcode/adr026/bad.txt --headless true` | exit 1 + `未知动作 / unknown op: nosuchop` |
| K-3 | `--script` / `--out` / `--serve` 语义 | 空脚本:`node examples/browser_auto_cdp.mjs --script .zcode/adr026/empty.txt --headless true`<br>缺旗标:`node examples/browser_auto_cdp.mjs --headless true`<br>`--out`:`node examples/browser_auto_cdp.mjs --script .zcode/adr026/cwdplan.txt --out .zcode/adr026/out_probe.json --headless true` 然后 `node -e "console.log(JSON.parse(require('fs').readFileSync('.zcode/adr026/out_probe.json','utf8')).ok)"`<br>`--serve`:由 K-1 的批量命令覆盖 | exit 1 + `动作脚本为空 / empty action script`;exit 1 + `缺少 --script / need --script <plan.txt>`;exit 0 + `true`;批量 p0..p3 四份 `ok:true` |
| K-4 | 退出码 0/1 + stderr 三行有序(attempt 行 → 告警行 → 最终失败行) | `node examples/browser_auto_cdp.mjs --script .zcode/adr026/bad.txt --block image,nosuchtype --headless true --retries 1` | 三行逐字有序(附录 B);exit 1 |
| K-5 | 零第三方依赖(拆分后入口 import 面 = 2 条 `node:` 内建 + 7 条 `./browser_auto_lib/*`) | `node -e "const s=require('fs').readFileSync('examples/browser_auto_cdp.mjs','utf8');const m=[...s.matchAll(/from '([^']+)'/g)].map(x=>x[1]);console.log(m.length, m.filter(x=>!x.startsWith('node:')&&!x.startsWith('./')).length)"` | `9 0`(9 条 import:2 条内建 + 7 条相对;第三方 0) |

> **动作数口径**(三个数字都要写清,否则下一个维护者会以为少了动作):
> **25** = `runAction()` 的互斥调度分支数;**27** = `case` 标签数(25 + `sleepUntilSelector` + `dblclick` 两个别名);**28** = 文档口径(GUIDE「28 个动作」)= 25 分支 + `scroll` 的 bottom/by/to 三形态(+2)+ `cookies` 的 save/load 两形态(+1)。

### 5.2 新增代价

| # | 代价 | 验证命令 |
|---|---|---|
| C-1 | **分发要带目录**:单文件复制走不通,必须 `browser_auto_cdp.mjs` + `browser_auto_lib/` | `cd /d C:\`<br>`node C:\code\aicode\examples\browser_auto_cdp.mjs --script C:\code\aicode\.zcode\adr026\cwdplan.txt --headless true` → exit 0(拆分前实测成立;拆分后必须仍 exit 0) |
| C-2 | **`node --check` 只查入口 → 测试义务**:必须 glob `examples/browser_auto_lib/*.mjs` 逐个 `--check`,目录为空要失败 | 见 §6.3 的检查命令。机制实测:对 `examples/*.mjs` 输出 `checked 1`;拆分落地后对 lib 目录实测 `checked 7`、exit 0 |
| C-3 | **相对 import 按导入方模块自身的 URL 解析(不需要显式读 `import.meta.url`),不依赖 CWD;而 `--script`/`--out`/`--serve` 的相对路径仍按 CWD 解析(现状)**。两类路径不得混用 | ① 换工作目录:<br>`cd /d C:\`<br>`node C:\code\aicode\examples\browser_auto_cdp.mjs --script C:\code\aicode\.zcode\adr026\cwdplan.txt --headless true` → exit 0(实测)<br>② 模块内禁用 CWD 定位:`node -e "const fs=require('fs');const d='examples/browser_auto_lib';if(!fs.existsSync(d)){console.log('pre-split: n/a');process.exit(0)}for(const f of fs.readdirSync(d)){const s=fs.readFileSync(d+'/'+f,'utf8').replace(/\/\/[^\n]*/g,'');const m=s.match(/process\.cwd\(/g);if(m)throw new Error(f+' uses process.cwd()')}console.log('cwd-free')"` → 拆分后 `cwd-free`<br>③ 模块内不得用 `fs.readFileSync('./browser_auto_lib/…')` 定位自身文件(grep 评审项) |
| C-4 | **告警必须是模块单例**:`WARNINGS` 只有 `args.mjs` 一份;任何模块自带一份都会丢告警 | `node examples/browser_auto_cdp.mjs --script .zcode/adr026/bad.txt --block image,nosuchtype --headless true --retries 1` → 告警行必须仍出现(且位置见 K-4) |
| C-5 | **栈行来源变化**:`finish()` 写 `capturedErr.stack`(1885),拆分后顶层栈帧指向 `browser_auto_lib/*.mjs`,文件名与行号都会变。栈是补充信息,不在 §1.2 契约里 | `node examples/browser_auto_cdp.mjs --headless true` 的栈行应出现 `browser_auto_lib/`(附录 B 实测拆分前为 `examples/browser_auto_cdp.mjs:1816:27`);K-2/K-3/R-1 的判据只锚 attempt 行 / 告警行 / 最终失败行,**不比对栈行** |

### 5.3 风险

| # | 风险 | 验证命令 / 判据 |
|---|---|---|
| R-1 | 共享可变状态跨模块(与 §3.3 同源):漏 `setWarnStreaming` → `TypeError: Assignment to constant variable.` 或告警丢失 | `node examples/browser_auto_cdp.mjs --script .zcode/adr026/bad.txt --block image,nosuchtype --headless true --retries 1` → stderr 三行**有序**:首行 `第 1/1 次尝试失败`,次行告警,末行 `失败 / failed:`(换序就会改 CSV 的 `error` 列);再比对 `canon_csv` 的 `error` 列逐字不变 |
| R-2 | `Runner` 实例化语义:现在每次 `runOnce` 新建 `CDP`/`Runner`(重试与批量并发都靠它);若误用模块级单例,4 并发会串状态 | 批量跑完后:`node -e "const fs=require('fs');for(const f of fs.readdirSync('.ming-browser/out')){const o=JSON.parse(fs.readFileSync('.ming-browser/out/'+f,'utf8'));console.log(f,o.ok,o.url)}"` → 4 份 `true`,端口互异(某次实测 14083/14082/14081/14080) |
| R-3 | 入口体积反弹:若把 `runOnce` 也搬走,“第几步失败”的定位要跨模块,入口只剩 20 行反而不可读 | `node -e "const s=require('fs').readFileSync('examples/browser_auto_cdp.mjs','utf8');const m=s.match(/case '/g);console.log(m?m.length:0, s.split('\n').length-(s.endsWith('\n')?1:0))"` → 拆分前 `27 1897`;拆分后必须 `0 <500` |
| R-4 | 等价性判据本身失效:归一化器把真实差异也掩掉 → 拆分引入的 bug 被判“等价” | 反例控制:<br>`node -e "const fs=require('fs');const o=JSON.parse(fs.readFileSync('.zcode/adr026/det_2.json','utf8'));o.steps[12].result.text='手机 - 结果X';fs.writeFileSync('.zcode/adr026/neg.json',JSON.stringify(o))"`<br>`node .zcode/adr026/canon.mjs .zcode/adr026/det_1.json .zcode/adr026/neg.json` → 必须 `normalized equal: false`、exit 1(实测 first diff @1640) |
| R-5 | 滚动目标的时序噪声:`scrollLoad` 的 `roundDetails[].height` 实测两跑第 6 轮 1449 vs 1571(懒加载时序),**不是契约字段** | `node -e "const fs=require('fs');for(const f of ['.zcode/adr026/out_c1/p3.json','.zcode/adr026/out_c2/p3.json']){const o=JSON.parse(fs.readFileSync(f,'utf8'));const s=o.steps.find(x=>x.op==='scrollLoad');console.log(f,JSON.stringify(s.result.roundDetails.map(r=>r.height)))}"` → 两次数组不同;而 `canon` 掩掉 `roundDetails`/`height` 后判等(§6.2) |
| R-6 | **`proc.exec` 单次调用硬上限 55s,池模式一批的总时长也必须 < 55s**:`src/interp.js` 的 `procExec()` 内 `execFile(..., { timeout: 55000 })` 写死、不可配置;超时即杀子进程——Ming 侧通常得到 `Ok(exit=-1)` 且 stdout/stderr 可能为空(若 stderr 已有输出则被现有实现误判为 `Err`),已完成的 plan 结果文件仍在 `--out-dir`、可据此续跑,并非“整批结果全丢” | 源码核对:`Select-String -Path src/interp.js -Pattern "timeout: 55000"` → 恰 1 处;判据:池模式摘要的 `totalMs < 55000`。估算口径(经验值):普通静态页单目标 ≈ 3–5s,滚动/翻页/接口等待更久;建议普通批 **≤ 8–10 个**、滚动混批 **≤ 4–6 个**,目标更多时由编排侧切批,并留余量(≈40s 收口)。详见 `docs/browser-automation.md` §5.8 |

---

## 6. 落地清单

### 6.0 基线捕获(拆分前,一次性;下列命令均已实测)

```bat
node --check examples\browser_auto_cdp.mjs
cmd /c "node bin\ming.js run examples\browser_auto.ming > .zcode\adr026\single_before.out 2> .zcode\adr026\single_before.err"
cmd /c "copy /Y .ming-browser\collect.csv .zcode\adr026\collect.before.csv"
cmd /c "del /Q .ming-browser\collect.csv"
cmd /c "node bin\ming.js run examples\browser_auto_batch.ming > .zcode\adr026\batch_before.out 2> .zcode\adr026\batch_before.err"
cmd /c "xcopy /Y /I .ming-browser\out .zcode\adr026\out_before"
cmd /c "copy /Y .zcode\adr026\collect.before.csv .ming-browser\collect.csv"
cmd /c "mkdir .zcode\adr026\snap-R0 2>nul & copy /Y examples\browser_auto_cdp.mjs .zcode\adr026\snap-R0\"
```

`snap-R0` 里的入口 sha256 必须等于 §1.1 的 `BD2E…7216`(用 `Get-FileHash` 核对;实测一致)。

本轮已产出的基线工件(**命名与 §6.1 引用一致**,可 `dir .zcode\adr026` 复核):`batch_before.out`(本轮 622 字节,exit 0;纯汇总文本,重跑可能因耗时位数差几字节)、`batch_before.err`(0 字节)、`out_before\p0..p3.json`(逐目标完整 JSON)、`single_before.out`、`collect.before.csv`(497 字节)。**`batch_before.out` 只有汇总行**(`本次执行 4 / 成功 4 / skip 0` + `PASS`),不含 p0..p3 的 `steps[]` 载荷——所以逐目标判等必须打 `out_before\pN.json`,不能只比批量 stdout(§6.1)。基线自校:`out_before\p0..p3` 与另一轮基线 `out_c1\p0..p3` 四份 canon 全 `normalized equal: true`(1538 / 1538 / 1765 / 2042 字符),说明这份基线可复现。

失败面与 CWD 测试输入(上面单页跑完后 `.ming-browser/page.html` 才存在;这些文件都在 `.zcode` 会话工件里,不入库):

```bat
node -e "const fs=require('fs');fs.mkdirSync('.zcode/adr026',{recursive:true});fs.writeFileSync('.zcode/adr026/bad.txt','nosuchop x\n');fs.writeFileSync('.zcode/adr026/empty.txt','');fs.writeFileSync('.zcode/adr026/cwdplan.txt','goto file:///C:/code/aicode/.ming-browser/page.html\nextract #title text\n')"
```

### 6.1 S-1..S-6:一步一个模块,入口与模块在**同一步**切换

共同规则:

- 每步只新增 1 个模块文件 + 删除入口里的对应定义 + 加 import;任意一步结束时入口都可直接运行。
- 每步跑一次单页与批量(§6.0 同款,输出到 `*_S<N>`),与拆分前基线比较(§6.2)。
- 回滚点 R-N = `.zcode/adr026/snap-S<N>/`(入口 + 已拆模块);回滚 = 覆盖回入口 + 删该步新增文件。快照由共同验证块的**最后一条命令**生成(见下),不是手工另存。

| 步 | 搬什么 | 模块 | 该步特有验证(共同验证之外) |
|---|---|---|---|
| S-1 | `sleep`/`randInt`/`parseArgs`/`toBool`/`toInt`/`toFileUrl`/`oneLine`/`warn`/`flushWarning`/`flushWarnings`/`writeFdSync` + 状态 + `setWarnStreaming` | `args.mjs` | K-4 告警顺序;`node --check examples/browser_auto_lib/args.mjs` |
| S-2 | `parseLine`/`splitOnce`/`loadScript` | `script.mjs` | K-2 未知 op 失败契约 |
| S-3 | `CDP` 类 + `BLOCK_TYPE_MAP`/`normalizeBlockTypes`/`enableFetchBlocking` | `cdp.mjs` | 单页带 `--block`(示例默认 `image,media,font`);批量 p2 `pages=3` |
| S-4 | `MIME`/`startStaticServer` + `/api/items` | `server.mjs` | 批量 4 目标(唯一 `--serve` 通道;p3 `scrollRounds=6`) |
| S-5 | `UA_POOL`/`pickUA`/`parseProxy`/`STEALTH_SCRIPT`/`findBrowser`/`launchChrome`/`pageWsUrl` | `browser.mjs` | 单页 UA/locale/timezone;批量 4 并发端口互异 |
| S-6 | `Runner` + 全部动作 + `collectArtifacts` | `runner.mjs` | 单页 19 步逐字段;批量 CSV 掩码比对;入口 `case '` = 0 |

每步的共同验证(退出码均须 0):

```bat
node --check examples\browser_auto_cdp.mjs
node --check examples\browser_auto_lib\<MOD>.mjs
cmd /c "node bin\ming.js run examples\browser_auto.ming > .zcode\adr026\single_S<N>.out 2>&1"
cmd /c "del /Q .ming-browser\collect.csv"
cmd /c "node bin\ming.js run examples\browser_auto_batch.ming > .zcode\adr026\batch_S<N>.out 2>&1"
cmd /c "xcopy /Y /I .ming-browser\out .zcode\adr026\out_S<N>"
node .zcode\adr026\canon.mjs .zcode\adr026\single_before.out .zcode\adr026\single_S<N>.out
node .zcode\adr026\canon.mjs .zcode\adr026\out_before\p0.json .zcode\adr026\out_S<N>\p0.json
node .zcode\adr026\canon.mjs .zcode\adr026\out_before\p1.json .zcode\adr026\out_S<N>\p1.json
node .zcode\adr026\canon.mjs .zcode\adr026\out_before\p2.json .zcode\adr026\out_S<N>\p2.json
node .zcode\adr026\canon.mjs .zcode\adr026\out_before\p3.json .zcode\adr026\out_S<N>\p3.json
node .zcode\adr026\canon_csv.mjs .zcode\adr026\collect.before.csv .ming-browser\collect.csv
cmd /c "copy /Y .zcode\adr026\collect.before.csv .ming-browser\collect.csv"
cmd /c "mkdir .zcode\adr026\snap-S<N> 2>nul & copy /Y examples\browser_auto_cdp.mjs .zcode\adr026\snap-S<N>\ & xcopy /Y /I examples\browser_auto_lib .zcode\adr026\snap-S<N>\browser_auto_lib"
```

最后一条命令就是 R-N 的生成:先拷入口,再把**当前已拆的**`browser_auto_lib/` 整目录拷进快照(第 N 步时恰好是 S-1..S-N 的模块集合)。回滚按 §6.4 执行:入口覆盖回去 + 删掉该步新增模块,再跑同一块验证。

预期:**一条单页 canon + 四条逐目标 canon + 一条 CSV canon 全部 `normalized equal: true` / `masked+sorted equal: true`**;两条流程 exit 0。

> **为什么必须逐目标比对(而不是只比 `batch_S<N>.out`)**:批量 stdout 是纯汇总,里面没有每目标的 step 数组;拆 `runner`/`cdp` 改坏的 `steps[].result`(extract 文本、frame/context、`dialogs`、`pageErrors`、`artifacts`)在批量 stdout 里一个字都看不到。`out_S<N>\pN.json` 是驱动 `--out` 落盘的结果(`--out` 不含 `attempts`,见 §1.2 第 3 行),`canon` 对它做归一后全等,等于逐字节覆盖 p0..p3 的全部载荷(掩码集见 §6.2;端口/`ms`/`roundDetails`/`height`/`userAgent` 已被掩掉,不构成噪声)。
>
> 形态已预演:`out_before` vs `out_c1` 的四次比对实跑全 true(1538 / 1538 / 1765 / 2042 字符),所以这六条命令的组合不是纸面设计。`out_S<N>` 必须来自与 `out_before` 相同的输入(同一批 plan、同一端口分配策略),否则端口虽被掩码、页面数量差异仍会暴露。

> **实测边界(2026-12-05 更新)**:`examples/browser_auto_lib/` 已落地(7 模块),`--check <MOD>` 与 §3.2 的三条 export 断言现可直接执行——实测 `checked 7`、exit 0(§5.2 C-2)。其余命令(入口 check、两条主流程、`batch_before` 基线捕获与 `out_before` 落盘、单页 canon、四条逐目标 canon 的形态预演、CSV canon、空 `--script`、坏脚本三行 stderr、CWD 起跑、glob 机制、CWD 扫描器)均已在本机跑过,输出见 §5、§6.0 与附录 B。

### 6.2 等价性判据(可执行,且已用反例校准)

`canon.mjs`:取 stdout 第一行 `{` 开头的 JSON(或驱动 `--out` 的 UTF-8 文件),掩掉“每跑必变、且不属于契约”的字段,再 `JSON.stringify` 做全等比较(同时打印字符数与 UTF-8 字节数);全等成立即视为逐字节等价。**两类来源不能混比**:`--out` 不含 `attempts`(见 §1.2 第 3 行),stdout 与 `--out` 直接判等必然差一个字段——单页比单页、`out_S<N>\pN.json` 比 `out_before\pN.json`。

- 掩码集:`ms`、`frameId`、`contextId`、`bytes`/`shotBytes`/`pdfBytes`、`userAgent`(`--ua random` 时每跑不同)、`height` + `roundDetails`(`scrollLoad` 时序)、字符串里的 `127.0.0.1:<port>`。
- 其余全部逐字节:`op` 序列、`ok`、选择器、文本、计数、标题、URL 的 path 部分、`stopReason`、`dialogs`、`pageErrors`;`attempts` 只在 stdout 出现,`--out` 里没有这个字段(见 §1.2 第 3 行),所以它不参与 `--out` 之间的比较。
- 批量 CSV(`canon_csv.mjs`):掩掉 `url` 与 `fetched_at` 两列,按行排序后比较。

**判据自身的证据**(实测):

| 对比 | raw equal | normalized equal |
|---|---|---|
| 单页两次 | false | **true**(2614 字符 / 2678 字节) |
| 批量 p0 / p1 / p2 / p3 | 全 false | **全 true**(p0/p1 各 1538 字符 = 1554 字节;p2 1765 字符 = 1781 字节;p3 2042 字符 = 2134 字节) |
| 批量 CSV | false | **true**(299 字符 / 333 字节,掩码+排序) |
| 反例:改 `steps[12].result.text` | false | **false**(exit 1,first diff @1640) |

反例控制证明这个判据不是橡皮图章:真实语义差异一定被抓到。

### 6.3 S-7 收口(测试义务 + 文档校正 + 回滚演练)

1. **测试义务**(落 `tests/run.mjs`,新增分节必须同步登记 `PAR_GROUPS`,否则 `--parallel` 启动 exit 2):
   - glob `examples/browser_auto_lib/*.mjs` 逐个 `node --check`;目录为空 → 失败;数量必须 = 7;
   - 入口 `case '` 计数 = 0、行数 < 500;
   - 七个模块 export 面 ⊆ §3.2 表、无同名、`args.mjs` 之外无 `WARNINGS` 副本。
   检查命令(机制已在 `examples/*.mjs` 上实测 `checked 1`;本命令把数量断言收紧为 7,拆分前对 lib 目录运行 → ENOENT、exit 1,属预期):

   ```bat
   node -e "const fs=require('node:fs'),{execFileSync}=require('node:child_process');const d='examples/browser_auto_lib';const files=fs.readdirSync(d).filter(f=>f.endsWith('.mjs'));if(files.length!==7)throw new Error('expected 7 modules, got '+files.length);for(const f of files)execFileSync(process.execPath,['--check',d+'/'+f],{stdio:'inherit'});console.log('checked',files.length);"
   ```

2. **文档校正**(已落地,2026-12-05):GUIDE「28 个动作」补口径(§5.1 注);**仓库根 `plan.md`(浏览器自动化任务计划,不是 `docs/plan.md`)三处已改**:
   - `plan.md:64`(R5 行)与 `plan.md:233`(原「遗留」清单首条)——原文“再拆就会破坏契约”的结论已被本 ADR §2 推翻,现均改写为指向本文的现状描述(入口路径不变 + 模块化布局 + 实测行数);只改行数会留下自相矛盾的结论,所以连结论一起改;
   - `plan.md:13`(`1492` 行 / `25 个动作`)已改为入口 + `browser_auto_lib/` 模块清单与实测行数(该处是落地时快照;T16 后当前模块数与行数以本文 §3.1 与 `docs/browser-automation.md` §1.4 为准),动作数按 25 分支 / 27 op / 文档口径 28(§5.1 注);
   - `docs/browser-automation.md` 已增 §1.4「实现布局」(入口 + 7 模块 + 禁止面 + 实例注入说明)。
3. **回滚演练**(以 R-0 为例):把 `.zcode/adr026/snap-R0/browser_auto_cdp.mjs` 覆盖回 `examples/browser_auto_cdp.mjs`,删 `examples/browser_auto_lib/`,然后跑 K-1 的两条命令 + `canon` 判等;演练完再把拆分后的入口恢复。

### 6.4 回滚点清单

| 点 | 内容 | 回滚动作 | 验证 |
|---|---|---|---|
| R-0 | 拆分前入口(sha256 `BD2E…7216`) | 覆盖入口,删 `browser_auto_lib/` | 单页 exit 0 + `canon` 判等 |
| R-1…R-6 | 每步结束的快照(入口 + 已拆模块) | 覆盖入口,删该步新增模块 | 同上 |
| R-7 | S-7 之后(全量) | 任选一个 R 点 | 同上 |

**正式回滚点 = 拆分前的 git 提交**(本次改动按任务约束不入库,不产生提交);会话内演练用 `.zcode/adr026/snap-S<N>/`(入口 + 已拆模块),演练完即弃。仓库内不留备份文件。

---

## 附录 A:归一化器(实测脚本;S-7 固化进 `tests/`)

```js
// ADR-026 等价性归一化器:把驱动 JSON 输出里"每跑必变"的字段掩码后逐字节比较。
// 用法: node .zcode/adr026/canon.mjs a.out b.out
import fs from 'node:fs';

const MASK = new Set([
  'ms', 'frameId', 'contextId', 'bytes', 'shotBytes', 'pdfBytes', 'userAgent',
  // scrollLoad 的每轮 scrollHeight 是懒加载时序的函数(实测两跑 1449 vs 1571);
  // 判停语义由 rounds/itemCount/stopReason 承载,roundDetails 只是诊断明细。
  'height', 'roundDetails',
]);

function norm(v) {
  if (Array.isArray(v)) return v.map(norm);
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, vv] of Object.entries(v)) o[k] = MASK.has(k) ? `<${k}>` : norm(vv);
    return o;
  }
  if (typeof v === 'string') return v.replace(/127\.0\.0\.1:\d+/g, '127.0.0.1:<PORT>');
  return v;
}

const pick = (f) => {
  const line = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).find((l) => l.startsWith('{'));
  if (!line) throw new Error('no JSON line in ' + f);
  return line;
};

const [a, b] = process.argv.slice(2);
const sa = JSON.stringify(norm(JSON.parse(pick(a))));
const sb = JSON.stringify(norm(JSON.parse(pick(b))));
console.log('raw equal:', pick(a) === pick(b));
console.log('normalized equal:', sa === sb, `(${sa.length} chars / ${Buffer.byteLength(sa)} bytes vs ${sb.length} chars / ${Buffer.byteLength(sb)} bytes)`);
if (sa !== sb) {
  let i = 0;
  while (i < Math.min(sa.length, sb.length) && sa[i] === sb[i]) i++;
  console.log('first diff @', i);
  console.log('A:', sa.slice(Math.max(0, i - 120), i + 200));
  console.log('B:', sb.slice(Math.max(0, i - 120), i + 200));
  process.exit(1);
}
```

```js
// 批量汇总 CSV 的等价性比对:掩掉端口与 fetched_at,按行排序后逐字节比较。
// 用法: node .zcode/adr026/canon_csv.mjs a.csv b.csv
import fs from 'node:fs';

const mask = (f) =>
  fs
    .readFileSync(f, 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.replace(/,"http:\/\/127\.0\.0\.1:\d+[^"]*",\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2},/, ',"<URL>","<TS>",'))
    .sort()
    .join('\n');

const [fa, fb] = process.argv.slice(2);
const a = mask(fa);
const b = mask(fb);
const rawEq = fs.readFileSync(fa, 'utf8') === fs.readFileSync(fb, 'utf8');
console.log('csv raw equal:', rawEq);
console.log('csv masked+sorted equal:', a === b, `(${a.length} chars / ${Buffer.byteLength(a)} bytes vs ${b.length} chars / ${Buffer.byteLength(b)} bytes)`);
if (a !== b) {
  console.log('--- A ---\n' + a);
  console.log('--- B ---\n' + b);
  process.exit(1);
}
```

## 附录 B:本轮实测回显(节选)

> 下面是本会话的实际回显。`det_*.json` / `neg.json` / `batch_run*.csv` 是本轮临时工件(均在 `.zcode/adr026/`,不入库);可复现的命令形态见 §5 与 §6(Git Bash 口径的 `$` 前缀只是提示,Windows 上用 `cmd /c` 或 PowerShell 直接跑)。

```
$ node --check examples/browser_auto_cdp.mjs
$ echo $?
0

$ node bin/ming.js run examples/browser_auto.ming
  完成步数 / steps     : 19
PASS —— 打开 / 等待 / 点击 / 输入 / 滚动 / 弹窗 / iframe / 提取 / 截图 / PDF 全部成功
exit=0   (6s)

$ node bin/ming.js run examples/browser_auto_batch.ming     # 清空 collect.csv 后
  本次执行 / ran     : 4
  本次成功 / ok      : 4
  跳过(已成功)/ skip : 0
PASS —— 批量采集完成;失败项已进队列,未中断整体流程
exit=0   (11s)

$ node .zcode/adr026/canon.mjs .zcode/adr026/single_before.out .zcode/adr026/single_after.out
raw equal: false
normalized equal: true (2614 chars / 2678 bytes vs 2614 chars / 2678 bytes)

$ node .zcode/adr026/canon.mjs .zcode/adr026/det_1.json .zcode/adr026/det_2.json
raw equal: false
normalized equal: true (2558 chars / 2622 bytes vs 2558 chars / 2622 bytes)

$ node .zcode/adr026/canon.mjs .zcode/adr026/out_c1/p3.json .zcode/adr026/out_c2/p3.json
raw equal: false
normalized equal: true (2042 chars / 2134 bytes vs 2042 chars / 2134 bytes)

$ node .zcode/adr026/canon.mjs .zcode/adr026/out_before/p0.json .zcode/adr026/out_c1/p0.json
raw equal: false
normalized equal: true (1538 chars / 1554 bytes vs 1538 chars / 1554 bytes)

$ node .zcode/adr026/canon.mjs .zcode/adr026/out_before/p1.json .zcode/adr026/out_c1/p1.json
raw equal: false
normalized equal: true (1538 chars / 1554 bytes vs 1538 chars / 1554 bytes)

$ node .zcode/adr026/canon.mjs .zcode/adr026/out_before/p2.json .zcode/adr026/out_c1/p2.json
raw equal: false
normalized equal: true (1765 chars / 1781 bytes vs 1765 chars / 1781 bytes)

$ node .zcode/adr026/canon.mjs .zcode/adr026/out_before/p3.json .zcode/adr026/out_c1/p3.json
raw equal: false
normalized equal: true (2042 chars / 2134 bytes vs 2042 chars / 2134 bytes)
      ← 四份逐目标全等 = §6.1 逐目标判据的形态预演(out_before 是 §6.0 产出的基线)

$ node .zcode/adr026/canon_csv.mjs .zcode/adr026/batch_run1.csv .zcode/adr026/batch_run2.csv
csv raw equal: false
csv masked+sorted equal: true (299 chars / 333 bytes vs 299 chars / 333 bytes)

$ node .zcode/adr026/canon.mjs .zcode/adr026/det_1.json .zcode/adr026/neg.json
raw equal: false
normalized equal: false (2558 chars / 2622 bytes vs 2538 chars / 2586 bytes)
first diff @ 1640
exit=1      ← 反例控制:真实差异必须被抓到

$ node examples/browser_auto_cdp.mjs --script .zcode/adr026/bad.txt --block image,nosuchtype --headless true --retries 1
[browser_auto_cdp] 第 1/1 次尝试失败 / attempt failed: 第 1 步失败 / step 1 (nosuchop): 未知动作 / unknown op: nosuchop
[browser_auto_cdp] 警告 / warning: 未知 --block 类型已跳过 / unknown --block type skipped: "nosuchtype" (可用 / valid: Document, Stylesheet, Image, Media, Font, Script, TextTrack, XHR, Fetch, Prefetch, EventSource, WebSocket, Manifest, SignedExchange, Ping, CSPViolationReport, Preflight, Other)
[browser_auto_cdp] 失败 / failed: 第 1 步失败 / step 1 (nosuchop): 未知动作 / unknown op: nosuchop
exit=1      ← 首行是 attempt 行,告警在中间,最终失败行在末(§1.2 行序)

$ node examples/browser_auto_cdp.mjs --headless true
[browser_auto_cdp] 失败 / failed: 缺少 --script / need --script <plan.txt>
Error: 缺少 --script / need --script <plan.txt>
    at main (file:///C:/code/aicode/examples/browser_auto_cdp.mjs:1816:27)
    at file:///C:/code/aicode/examples/browser_auto_cdp.mjs:1894:1
    ...
exit=1      ← 配置错没有 attempt 行,首行就是 failed 行;拆分后第一帧变 browser_auto_lib/*.mjs(C-5)
```
