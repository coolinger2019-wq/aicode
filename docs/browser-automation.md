# 无头浏览器自动化:能力与边界

> 本文是 `examples/browser_auto*.ming` 与 `examples/browser_auto_cdp.mjs` 的权威说明。
> 原则:**只写代码实际做的事**;注释、示例与实现冲突时以实现为准,冲突处单独标注。
>
> 验证基线(2026-12-05):Node **v24.11.0** · Chrome **158.0.8127.108** · Windows。
> 文中所有可执行命令均已在本机至少跑过一次;关键回显见各节摘要与汇报。
>
> 代码位置缩写:`auto` = `examples/browser_auto.ming`、`batch` = `examples/browser_auto_batch.ming`、
> `cdp` = `examples/browser_auto_cdp.mjs`、`xlsx` = `tools/csv2xlsx.ming`。
>
> **引用约定**:一律用符号定位(函数名 / `case` 名 / 常量名),不写行号——T5 约 200 行、T7 约 32 行(行号已全部漂移),
> 行号引用全部漂移过一次。符号跟着名字走,插入多少行都不失效。

> **定位(能力边界三分,详见 [docs/design.md §4.1](docs/design.md))**:语言内核(语法/类型/效果/确定性,三引擎逐字一致) · 标准库(`std.*`,签名即权限) · 官方宿主驱动(边界窄、可门禁、可测;**Ming 只编排,不实现**)。
> 无头浏览器属第三层——对外固定表述为「**Ming 编排 + 宿主浏览器驱动**」,不称「纯 Ming 无头浏览器」;驱动本体是独立 Node 进程(`examples/browser_auto_cdp.mjs`),编排层是 Ming(`examples/browser_auto*.ming`)。
---

## 1. 架构与三条硬约束

```text
┌──────────────────────────────────────────────┐
│ Ming 编排层  examples/browser_auto*.ming      │
│  · 配置常量 / 生成动作脚本 / 分批调度 / 判定   │
│  · 同步:std.proc.exec("node", args) 阻塞等待   │
└───────────────┬──────────────────────────────┘
                │  plan.txt(逐行 DSL)+ 启动参数
                │  进程边界:stdout 一行 JSON
┌──────────────▼──────────────────────────────┐
│ Node 驱动层  examples/browser_auto_cdp.mjs    │
│  · async/Promise、CDP over WebSocket、DOM     │
│  · 截图/PDF/接口捕获/重试                      │
└───────────────┬──────────────────────────────┘
                │ CDP
┌──────────────▼──────────────────────────────┐
│ Chrome / Edge(--headless=new,--remote-debugging-port=0) │
└──────────────────────────────────────────────┘
```

三条硬约束不是风格选择,而是语言边界决定的,因此不会“以后支持一下”就消失。

### 1.1 Ming 没有 async/await → 异步边界落在进程边界

Ming 侧全程同步:编排脚本把动作写成 `Vec[str]`,落盘为 `plan.txt`,再用 `std.proc.exec("node", args)` 等驱动结束;驱动内部才是 Promise 并发。

- `auto` 的文件头注写明“异步边界落在进程边界上”;`main()` 里的 `std.proc.exec("node", args)` 是唯一的执行点。
- 驱动侧 `runOnce()`(一次尝试:启动 Chrome → 建 CDP → 跑动作),以及 `main()` 里的整段重试循环,都在 Node 进程内。
- 批量并发同样在进程边界:`main()` 的 `std.sync.spawn_all(collect_one, batch)` 调用点,每个 worker(`collect_one()`)内部还是一次 `proc.exec`。

**后果**:一个动作脚本 = 一次同步进程;Ming 拿不到中间进度,只能拿退出码 + 一行 JSON(或 `--out` 的完整 JSON)。任何“执行中回调 Ming”的设计都不成立。

### 1.2 Ming 没有 WebSocket/DOM → 浏览器那一半必须外置

Ming 不能开 WebSocket、不能 `querySelector`、不能读 `document`;这些能力全部在驱动里,通过 CDP 完成。

- 驱动文件头「定位 / Role」段写明:“Ming 没有 WebSocket / DOM / 异步语法,所以浏览器那一半放在这里”。
- `class CDP` 是最小 CDP 客户端:`connect()` 里的 `new WebSocket(this.wsUrl)`、`send()` 的请求/响应 `id` 配对、`on()` 的事件订阅。
- 页面操作不靠 DOM 注入脚本拼业务逻辑,而是 `Runtime.evaluate` 在**隔离世界**执行(`Runner.evalInFrame()`);iframe 也通过为子 frame 建隔离世界实现(`Runner.ensureContext()` + `Runner.enterFrame()`)。
- `auto` 的文件头注「分工」段明确:Ming = 编排层;`.mjs` = 浏览器层(CDP、DOM、截图/PDF 落盘)。

**后果**:选择器、JS 表达式都是字符串,由驱动送进页面;页面自己的 JS 全局变量在隔离世界里不可见——`eval` 能操作 DOM,但读不到 `window.myAppState` 这类页面变量。

### 1.3 污点代数禁止“文件内容 → 干净字节” → xlsx 只能值级转换

`std.fs.read_file` 返回 `Untrusted[str]`,污值不能直接当干净 `str` 或干净字节使用;xlsx 生成器需要的是干净 `str`(拼 XML),所以只能**逐单元格取值**:

1. XML 转义(`& < > "`);
2. CR/LF/TAB 规整成空格;
3. `std.unstr.sanitize_cli_path` 取净值;
4. 净化失败的非空单元格写 `●` 标记(当前只标记、不统计数量),不静默丢数据。

- 污点口径与步骤:`xlsx` 的头注「污点口径」段、`cell_text()`(转义 → 规整 → `sanitize_cli_path`)、`cell_or_placeholder()`(`●` 占位)。
- 值级转换:`is_number()` 只认 ASCII 数字/可选负号/至多一个小数点;**命中才写数值格 `<v>`,否则一律内联字符串**(`sheet_xml()` 里的 `is_number(val)` 分支)。
- 这是值级而非字节级:xlsx 的 ZIP/OOXML 字节由常量 XML 与净化后的文本重新拼出(`sheet_xml()` 的 `<cols>`/`<sheetData>` 段、`build_zip()`),不存在“把原文件字节原样塞进容器”的路径。

**后果**:不做日期/货币/百分比/公式推断,不做多工作表,不保留原 CSV 的原始字节;BOM、控制字符、超长文本都按上述规则处理或被 `●` 标记。

### 1.4 实现布局:入口 + 7 个模块(ADR-026)

驱动已按 [ADR-026](adr-026-driver-modularization.md) 从单文件拆为「入口 + `examples/browser_auto_lib/` 7 个模块」,其中 `pool.mjs` 是 T16 新增的常驻池,其余文件是 ADR-026 拆分的模块。**入口路径 `examples/browser_auto_cdp.mjs` 是外部契约**:两个 `.ming` 的 `DRIVER` 常量、`std.proc.exec` 的寻址、本文的所有用法都只认它。**实现可以拆**:`proc.exec` 只观察「一个 node 进程 + argv + 退出码 + stdout/stderr 两条流」,ESM 的模块解析发生在进程内、按模块自身 URL 定位,不改变任何可观察面。真正会破坏契约的是改入口路径 / 改名 / 挪目录,不是把实现分成几个文件。

| 文件 | 行数(2026-12-06 实测) | 职责 | 禁止面 |
|---|---:|---|---|
| `examples/browser_auto_cdp.mjs` | 519 | 入口:`main()` 重试循环 + `runOnce()` 装配 + `finish()` 收尾 + 池模式的分派;`case '` 计数 = 0 | 不放动作实现;不放 CDP / 浏览器 / 服务器细节 |
| `browser_auto_lib/args.mjs` | 201 | argv 解析、进程级小工具、stderr / 告警通道(`WARNINGS` 单例 + `setWarnStreaming()`) | 不 resolve `--script` / `--out` / `--serve` 路径;不碰 CDP / 浏览器 / 动作 |
| `browser_auto_lib/browser.mjs` | 298 | 浏览器定位 / 启动 / 反爬(UA 池、代理、`STEALTH_SCRIPT`)/ 调试地址 | 不发业务 CDP 消息;不含服务器 / 动作 |
| `browser_auto_lib/cdp.mjs` | 296 | CDP 客户端(`connect` / `send` / `evalJson`)+ `--block` 归一化、Fetch 域拦截与资源拦截(`enableFetchBlocking` / `installResourceBlocking`) | 不含动作语义、选择器、页面断言 |
| `browser_auto_lib/pool.mjs` | 635 | 常驻 Chrome 池 + 每任务 page 生命周期 + 池模式调度:`ChromePool`(`init` / `acquire` / `openPlan` / `closePlan` / `release` / `destroy`)+ `runPool` | 不 import 入口(动作执行 `drivePage` 与服务器收尾 `closeStaticServer` 以 hooks 注入);不实现动作;不解析 argv |
| `browser_auto_lib/runner.mjs` | 1080 | `Runner`:25 分支 / 27 op 的全部动作 + 步骤产物归并(`collectArtifacts`) | 不启动浏览器、不建 CDP / 服务器、不 parse argv、不写 stdout / stderr |
| `browser_auto_lib/script.mjs` | 58 | 动作脚本解析(`parseLine` / `splitOnce` / `loadScript`) | 不执行动作;不做 opts 装配 |
| `browser_auto_lib/server.mjs` | 121 | 内置静态服务器(`startStaticServer`,含 `/api/items` 分页接口与路径穿越防护) | 不 import 浏览器 / CDP / runner;不做动作 |

依赖方向单向:`entry → {args, browser, cdp, server, script, runner, pool}`;`pool → {args, browser, cdp, server, script}`;`runner → {args, script}`;`browser → args`;`cdp → args`;`server` / `script` / `args` 为叶。`Runner` 需要的 `CDP` 实例由 `runOnce()` 创建后注入——这是**实例注入**,不是 `runner → cdp` 的 import 边。`pool` 不 import 入口,动作执行与静态服务器收尾由入口以 hooks 注入(否则形成循环依赖)。任何反向 import(如 `cdp → browser`、`pool → entry`)都是设计错误。

**分发与检查代价**:目录必须随入口一起复制——只拷 `browser_auto_cdp.mjs` 会 `ERR_MODULE_NOT_FOUND`;`node --check` 也必须逐模块跑(入口 0 个 `case` 只证明入口里没有动作)。三条 export 断言与测试义务见 ADR-026 §3.2 / §6.3。

**行数口径**:拆分前单文件 1897 行(ADR-026 §1.1 实测);当前实测入口 519 + 7 模块 2689 = 3208 行,较拆分前 +1311 行。其中 `pool.mjs` 635 行是**新增能力**(池模式),不是拆分开销;扣除 pool.mjs 后入口 493 + 其余模块 1830 = 2323 行(+426),来自模块边界(import / export 与头注)和入口的池模式接线,没有新增动作面。

### 1.5 池模式(一次调用跑多 plan)

单 `--script` 模式是「一个 plan = 一次进程 + 一个 Chrome」;池模式在**一次 `proc.exec` 调用内**跑一批 plan,复用常驻 Chrome 进程(`pool.mjs`)。动机很直接:跨 `proc.exec` 调用无法保活浏览器,复用只能发生在一次调用内部;目标多时省掉每目标一次 Chrome 启动/关闭。

```bash
# 目录里所有 *.txt(按文件名排序)一次跑完,4 个常驻 Chrome,逐个 plan 落完整结果
node examples/browser_auto_cdp.mjs --plan-dir .ming-browser/plans --pool-size 4 --out-dir .ming-browser/out
# 逗号分隔列表
node examples/browser_auto_cdp.mjs --plans a.txt,b.txt --pool-size 2 --out-dir .ming-browser/out
```

四个旗标:

- `--plans a.txt,b.txt`:逗号分隔的 plan 列表;空列表报错。
- `--plan-dir DIR`:只取 DIR 下 `*.txt`(**不递归**),按文件名排序执行(确定性)。`--plans` 与 `--plan-dir` 互斥。
- `--pool-size N`:**请求的**常驻 Chrome 数,默认 1,**硬上限 8**(超出时 stderr 告警后按 8 跑);实际启动数 = 实际车道数 = `min(pool-size, plan 数)`(plan 数为 0 时不起 Chrome)。
- `--out-dir DIR`:每个 plan 的完整结果写 `DIR/<plan 基名>.json`(成功/失败都写,失败会覆盖上一轮的成功文件,避免误读旧结果);plan 路径与 `outPath` 统一用 `/`,跨平台可移植。**不同路径但 basename 相同**会直接报错(否则两份结果会写同一个 `DIR/<basename>.json`,绝不静默覆盖);**完全相同的 plan 路径**重复出现不报错(同一 plan 跑两次,写同一个 `outPath`)。

与 `--script` 的关系:

- 池模式与 `--script` **互斥**——给了 `--plans` / `--plan-dir` / `--pool-size` / `--out-dir` 任一旗标再给 `--script` 直接报错;`--script` 的旧行为逐字不变。
- `--out` 是单 plan 模式的落盘路径,池模式请用 `--out-dir`;两者同给会报错。
- 传 `--serve` 时所有 plan 共享一个静态服务器实例,`{{BASE}}` 对所有 plan 生效;`--retries` 仍是**单 plan 内整段重跑**(不是整批重跑)。

stdout 只有一行摘要 JSON(完整结果在 `--out-dir` 的文件里;无 `--out-dir` 时 `outPath` 为空串):

```json
{"ok":true,"poolSize":4,"plans":[{"plan":"plans/a.txt","ok":true,"title":"...","url":"...","stepCount":7,"errorCount":0,"outPath":"out/a.json","ms":3120}],"totalMs":12800}
```

- 顶层 `ok` = 所有 plan 都成功;有失败时多一个 `error` 字符串(列出失败 plan 路径),进程 exit 1,但其余 plan 仍会跑完(单 plan 失败只记结果,不中断车道)。逐 plan 的根因在其 `outPath` 文件的 `error` / `steps[]` 里。
- `poolSize` 是**请求值**(`--pool-size` 经 1..8 夹取后),不是实际启动数;实际启动数 = `min(poolSize, plan 数)`,见 stderr 的 `[browser_auto_cdp] pool: poolSize=… planCount=… → launching N worker(s) / 实际启动数 = min(pool-size, plan 数)` 行。`totalMs` 是整次调用墙钟;`plans[].ms` 是该 plan 从取车道到写盘的时间。
- 池模式是「一次调用跑一批」,所以**批总时长必须 < 55s**(`proc.exec` 硬上限,见 §5.8)。

**已知取舍:同一 worker 内 cookie / localStorage 共享。** 一个 worker = 一个 Chrome 进程 + 一个 profile;page 只隔离 DOM 与 JS 全局,**不隔离存储**。同一 worker 先后跑的 plan 会看到前一个 plan 留下的 cookie / localStorage / IndexedDB / HTTP 缓存。`--profile` 未指定时用临时 profile(进程结束即删,污染不跨进程);指定时 `pool-size 1` 沿用根目录,`pool-size > 1` 时每个 worker 用 `<profile>/pool-worker-<i>` 子目录(worker 之间互相隔离,worker 内仍共享,且**不继承**单 plan 模式在根目录攒下的登录态)。要求绝对干净的任务请回单 plan 模式(一 plan 一进程);浏览器级 incognito context(`Target.createBrowserContext`)能真正隔离 cookie,但会改变「登录态复用」这一核心语义,本次不做(`pool.mjs` 头注已登记为未来选项)。排查池调度可设 `MING_CDP_POOL_TRACE=1`(stderr 打 worker 端口与任务区间)。

---

## 2. 快速开始

### 前置条件

- **Node >= 22**:驱动在 `CDP.connect()` 里检查全局 `WebSocket`,`pageWsUrl()` 使用全局 `fetch`。低于 22 的版本(如 18/20)会在连接阶段直接报“需要 Node >= 22”。
- **Chrome 或 Edge**:候选路径见 `findBrowser()`;Chrome 依次找 `C:/Program Files/Google/Chrome/Application/chrome.exe`、`(x86)`、`%LOCALAPPDATA%`、`/usr/bin/google-chrome`、`/usr/bin/chromium`、macOS 路径;Edge 找 `C:/Program Files/Microsoft/Edge/Application/msedge.exe`、`(x86)` 与 `/usr/bin/microsoft-edge`。
- 在仓库根目录执行;产物默认写 `.ming-browser/`(示例的 `fs(".ming-browser")` 授权范围)。
- Windows PowerShell 下直接调用 CLI 入口 `bin/ming.js` 即可;驱动由 Ming 再拉起,不需要手动开浏览器。

### 三条命令

**1)单页:打开 / 等待 / 点击 / 输入 / 滚动 / 弹窗 / iframe / 提取 / 截图 / PDF**

```bash
node bin/ming.js run examples/browser_auto.ming
```

本机回显摘要:动作脚本 19 步;`整体成功 ok: true`、`尝试次数 attempts: 1`、`完成步数 steps: 19`、`页面异常 js errors: 0`;截图与 PDF 均为 `true`;末尾 `PASS`。产物:`.ming-browser/page.html`、`plan.txt`、`shot.png`、`page.pdf`、`result.json`。

**2)批量:多目标 / 分批并发 / 翻页 / 无限滚动 / CSV 汇总**

```bash
node bin/ming.js run examples/browser_auto_batch.ming
```

本机回显摘要:4 个目标,`本次执行 4`、`本次成功 4`、`CSV 累计成功 4 / 4`、`失败队列 0 个`,`PASS`。CSV 14 列(末尾新增 `fetched_at` 与 `error`;成功行 `error` 为空串);关键列:`pages=3/pageItems=9`(翻页目标)、`scrollRounds=6/scrollItems=18`(滚动流目标)。
**注意**:示例默认 `RESUME=true`;若 `.ming-browser/collect.csv` 里已有 `ok=1`,再跑会显示 `本次执行 0,跳过 4` 并照样 `PASS`——这是增量续采,不是故障。要复现全量,先删/改名旧 CSV(本机验证:删除后 `ran` 从 0 变 4)。

**3)转 xlsx:把采集 CSV 变成真正的 OOXML 工作簿**

```bash
node bin/ming.js tools csv2xlsx .ming-browser/collect.csv .ming-browser/collect.xlsx
```

本机回显:`csv2xlsx: 5 行 → .ming-browser/collect.xlsx(7567 字节)`,exit 0(随机端口/时间戳长度会略微影响字节数)。用 `openpyxl` 复核:`A1:N5`,ZIP 内含 `[Content_Types].xml`、`_rels/.rels`、`xl/workbook.xml`、`xl/_rels/workbook.xml.rels`、`xl/worksheets/sheet1.xml`、`xl/styles.xml`;`B2=1` 为数值类型(`n`),不是文本 `"1"`;`N1="error"`、`N2=""`(成功行错误原因为空串)。

阈值速记:单页示例的驱动参数由 `auto` 的 `main()` 拼装;批量每目标一份结果 JSON(`collect_one()` 里的 `--out`);`csv2xlsx` **不校验输入扩展名**——它只是按文本读入再按 CSV 解析,把 `.xlsx`/`.xls` 喂进去会产出一个满是乱码的工作簿(本机实测:`.xlsx` 当输入 → `40 行`,exit 0,内容是 `<Types ...>` 之类的 XML 片段与 `●` 占位符),所以只该喂 CSV。

---

## 3. 动作脚本 DSL 全表

驱动逐行解析(`parseLine()` + `loadScript()`):空行与 `//` 开头忽略,其余 `op rest...`。**错误模型:多数动作失败会抛错**,驱动把该步记为 `ok:false` 并终止整段脚本(由 `--retries` 决定是否整段重跑);**`select` 与 `scroll to` 是例外——静默返回**:`select` 元素不存在时返回 `{ok:false}` 且不抛错,`scroll to` 找不到元素时仍返回当前位置 `{x,y,h}`,脚本继续往下跑。

> 头部注释「动作脚本语法」段列了绝大多数动作,但**漏列 `scrollLoad`**;实现(`runAction()` 的 `scrollLoad` 分支)与批量示例(`build_plan()` 的 `scroll:` 分支)都在用。本表以实现为准,并保留头部注释里的 `sleepUntilSelector` 别名。
>
> 表内 `case 'x'` 均指 `Runner.runAction()` 的 switch 分支;`Runner.foo()` / `foo()` 指驱动里同名方法/函数。

| 动作(语法) | 一句话说明 | 实现 |
|---|---|---|
| `goto <url> [waitUntil]` | 打开 URL:无 scheme 的路径按驱动进程 CWD 转 `file://`,默认等 `readyState=complete` 再等资源计数稳定;第二参 `load` 会跳过网络空闲等待。 | `case 'goto'`(内部 `waitNetworkIdle()`) |
| `waitFor <sel> [visible / attached / hidden / detached] [timeoutMs]` | 轮询元素状态;状态与超时 token 顺序无关,默认 `visible` + 全局 timeout。 | `case 'waitFor'`(`waitForSelector()`) |
| `waitGone <sel> [timeoutMs]` | `waitFor` 的 hidden 特化,常用于等 loading 遮罩消失。 | `case 'waitGone'` |
| `click <sel> [timeoutMs]` | 等可见 → 滚入视口 → 用 CDP 真实鼠标事件点击元素中心(mouseMoved/Pressed/Released)。 | `case 'click'`(`Runner.click()`) |
| `dblclick <sel>` | **不是双击**:与 `click` 共用同一分支,`clickCount` 固定为 1,只产生一次 click;要双击语义必须用 `eval` 派发 `dblclick`(连写两次 `click` 也不触发,本机实测)。 | `case 'dblclick'`(`Runner.click()`) |
| `fill <sel> <text...>` | 聚焦 + 全选后 `Input.insertText`,等价“清空再填”;会触发 `input`,`change` 由浏览器在失焦/提交时按原生规则触发。 | `case 'fill'`(`Runner.fill()`) |
| `type <sel> <text...> [delayMs]` | 逐字符 `insertText`,默认间隔 60ms,比 `fill` 更像真人。 | `case 'type'`(`Runner.type()`) |
| `press <key> [sel]` | 发送 keyDown/keyUp,支持 Control/Alt/Shift/Meta 组合与 Enter/Tab/Escape/Backspace/方向键。 | `case 'press'`(`Runner.press()`) |
| `hover <sel>` | 鼠标移动到元素中心,不点击。 | `case 'hover'` |
| `select <sel> <value>` | 直接设置 `value` 并派发 `change`,不模拟下拉 UI,也不做可见性等待;**元素不存在 → `{ok:false}`,不抛错**。 | `case 'select'` |
| `scroll bottom / top [times]` | 整页滚到底/顶,times 默认 1;多段滚动之间停 400ms 给懒加载。 | `case 'scroll'`(`Runner.scroll()`) |
| `scroll by <px> [times]` | 相对滚动 px,缺省 800px × 1 次。 | `case 'scroll'`(`Runner.scroll('by')`) |
| `scroll to <sel>` | 把元素滚到视口中心;**元素不存在时不抛错**,仍返回 `{x,y,h}` 当前位置。 | `case 'scroll'`(`scrollIntoView()`) |
| `wait <ms>` | 固定等待,缺省 500ms。 | `case 'wait'` |
| `jitter` | 按 `--jitter min,max`(默认 200,900)随机等待;`click/fill/type` 前也会自动抖一次。 | `case 'jitter'`(`Runner.jitter()`;自动抖在 `click`/`fill`/`type` 分支) |
| `dialog accept / dismiss [promptText]` | 设置后续 alert/confirm/prompt 的策略;默认就是 `accept`,默认策略在 Runner 构造时已生效。 | `case 'dialog'` + `Runner.init()` 的 `Page.javascriptDialogOpening` 钩子 |
| `frame <sel>` | 进入 iframe,后续动作在它的隔离世界里执行。 | `case 'frame'`(`Runner.enterFrame()`) |
| `frame --main` | 回到主文档;参数为空时同样回主文档。 | `case 'frame'`(`Runner.exitFrame()`) |
| `extract <sel> [text] [html] [attrs] [links] [rows] [attr:NAME]` | 读文本/HTML/属性/链接/表格行;无 flag 默认 `text`;text/html 截 20000 字符,links 最多 100 条,rows 最多 300 行。 | `case 'extract'`(`Runner.extract()`) |
| `screenshot <path> [full / viewport]` | 截图 PNG;省略第二参 = full(整页),`viewport` = 当前视口。 | `case 'screenshot'`(`Runner.screenshot()`) |
| `pdf <path> [A4 / Letter] [landscape]` | Chromium 专有 `Page.printToPDF`;A4 默认,仅 `Letter` 切 8.5×11、其余值按 A4,`landscape` 为横向。 | `case 'pdf'`(`Runner.pdf()`) |
| `eval <js表达式>` | 在当前 frame 的隔离世界求值(`returnByValue` + `awaitPromise`),返回 JSON 值;读不到页面自己的 JS 全局变量。 | `case 'eval'`(`Runner.evalInFrame()`) |
| `expectText <sel> <substr>` | 断言元素 `innerText` 包含子串;元素不存在或不含即抛错。 | `case 'expectText'` |
| `sleepUntilSelector ...` | `waitFor` 的别名,参数与 `waitFor` 完全相同。 | `case 'sleepUntilSelector'`(与 `waitFor` 同分支) |
| `listen <url子串>` | 注册要捕获的响应 URL 子串;**必须在触发该请求的动作之前执行**,否则响应不会被记录。 | `case 'listen'` + `Runner.init()` 的 `Network.responseReceived` 钩子 |
| `waitApi <url子串> [timeoutMs]` | 等一条**未被消费**的命中响应,标记已消费并返回解析后的 JSON;响应非 JSON 时 `json:null`。 | `case 'waitApi'`(`Runner.waitForApi()`) |
| `dumpApi` | 返回全部已捕获响应(含已消费),每项 `url/status/mime/json/bodyLength`。 | `case 'dumpApi'` |
| `paginate <nextSel> <apiPattern> [n]` | 只要“下一页”可见就点击并等一条新接口,收集 `items`,按钮消失即停;`n` 默认 10,仅兜底。 | `case 'paginate'` |
| `scrollLoad <apiPattern> [maxRounds] [idleMs]` | 滚到底并等接口,连续 `--scroll-idle-rounds`(默认 2)轮无新捕获即停;maxRounds 默认 20,idleMs 默认 4000;返回 `rounds/itemCount/items/roundDetails/stopReason`。 | `case 'scrollLoad'`(`Runner.infiniteScroll()`) |
| `cookies save <file>` | `Network.getAllCookies` 全量导出为 JSON 数组(自动建父目录)。 | `case 'cookies'`(save 分支) |
| `cookies load <file>` | 读 JSON 数组并用 `Network.setCookies` 注入当前会话;可在导航前执行(本机已验证)。 | `case 'cookies'`(load 分支) |

补充口径:

- **接口捕获上限**:响应体最多保留 2MB(`Runner.init()` 的 `Network.responseReceived` 钩子);`listen` 只匹配 `Network.responseReceived` 的完整 URL 子串,大小写敏感。
- **`waitApi` 的“消费”语义**:同一条响应只会被 `waitApi`/`paginate` 取一次(`Runner.waitForApi()` 里的 `consumed` 标记);重复模式翻页靠这一点拿到每一页,而不是永远第一页。
- **`goto` 的 `{{BASE}}`**:只有传了 `--serve` 才会替换成 `http://127.0.0.1:PORT`(`case 'goto'` 里的 `{{BASE}}` 替换);否则按普通相对路径转 `file://`。
- **`--out`**:驱动把完整结果 JSON 写到指定路径(`runOnce()` 的 `opts.out` 分支),批量用它做每目标一份结果。

---

## 4. 三个编排脚本形态对照表

| 形态 | 入口 | 何时用 | 实际行为与判定 |
|---|---|---|---|
| **单页** | `examples/browser_auto.ming` | 目标固定、步骤固定:登录页、详情页、需要截图/PDF/iframe/弹窗的一次性任务。 | `build_plan()` 生成 `Vec[str]` → 写 `plan.txt` → 一次 `proc.exec`(`main()`);判定 = `ok && step_count == plan.len() && 截图存在 && PDF 存在`(`main()` 的 PASS 判定段)。失败会先把原始 `out` 落盘再解析(`main()` 的 `write_file(RESULT_JSON, out)`)。 |
| **批量** | `examples/browser_auto_batch.ming`(默认 `PARALLEL=true`、`AUTO_CHUNK=true`、`RESUME=true`) | 多个 URL/列表页/滚动流;失败不能中断整体;需要 CSV 汇总与失败队列。 | 每目标一份 plan(`main()` 第 4 段逐目标调 `build_plan(target, p)`)+ 一份 `--out` JSON,失败时另写 `.err`;`spawn_all` 按 chunk 并发(`main()` 的 `std.sync.spawn_all(collect_one, batch)` 段);chunk = 可用内存 GB / 2,夹在 `[1, CHUNK_MAX=4]`(`detect_chunk()`);单目标失败只记 stderr/`.err` 并继续(`collect_one()`);CSV 每目标一行(14 列,含 `fetched_at`/`error`),失败进 `retry.txt`(每行 `<目标>\t<原因>`)(`main()` 第 7–8 段)。 |
| **重试模式** | 同一脚本,把 `RETRY_ONLY` 改为 `true` | 全量跑完有一批失败,只想补失败项;或上次中断后继续。 | 只读 `retry.txt` 的第一列目标(`load_targets()`、`main()` 第 2 段),输出改 `collect.retry.csv`;队列为空时回落全量(输出 `collect.csv`);`retry.csv` 的 `idx` 是**本次重试队列内序号**,不是原始全量列表下标。 |

选择判据:

1. **单页**优先:不需要 CSV/并发/失败队列时,它最短、产物最全(截图/PDF/result.json)。
2. **批量**:目标数 ≥ 2 或目标形态混合(普通/`paged:`/`scroll:`)时用;`RESUME` 是默认行为,不是 bug。
3. **重试**:批量失败后不要直接重跑全量;先看 `retry.txt`,再开 `RETRY_ONLY`。

> 驱动另有 `--retries`(默认 3):它是**单目标内整段脚本重跑**,与批量的“失败队列重试”是两层机制。重试退避为线性 `backoff × attempt + 0~500ms` 抖动(`main()` 的重试循环),不是指数;成功时 `attempts` 是实际次数,失败时恒报 `max(1, retries)`(同段)。

批量的失败原因:优先取驱动 stderr 首行(去双引号/换行,截 120 字符),为空则从 stdout 结果 JSON 的 `error` 取,再为空用退出码;同时写 `.err` 与 CSV 的 `error` 列(`collect_one()` 的原因优先级段)。成功行的 `error` 强制为空(`main()` 第 7 段 `ok_i == 1` 清空)。

---

## 5. 已知边界

### 5.1 虚拟滚动:判停只认接口计数,高度只记录

`scrollLoad` 的停止条件是“连续 N 轮该接口模式的捕获数没有增加”,`document.body.scrollHeight` 只写进 `roundDetails`,**不参与判断**(`Runner.infiniteScroll()`)。原因很直接:虚拟列表的容器高度往往固定,滚动到底也不会再变高,旧版用高度判停会把“还有数据”误判成“到底了”。

- 适用:每滚一轮都发新接口的 feed(本机演示 6 轮 18 条)。
- 不适用:数据由前端本地数组渲染、没有新 XHR 的页面;N 轮后一定停,此时改用固定 `scroll bottom N` + `extract`。
- `rounds` 是“有数据的轮数”,不是总轮数;总轮数看 `roundDetails.length` 或 `stopReason`。
- 相关旗标:`--scroll-idle-rounds` 默认 2(`main()` 的 `scrollIdleRounds: Math.max(1, toInt(args['scroll-idle-rounds'], 2))`);`scrollLoad` 的 `idleMs` 默认 4000。批量在 `collect_one()` 里显式传 `--scroll-idle-rounds 2`,不依赖驱动默认值。

### 5.2 Windows headless 与 `--profile`:会话 cookie 不落盘,别把它当登录态方案

`--profile` 复用 `--user-data-dir`(`launchChrome()`),关闭时先 `Browser.close` 让 Chrome flush(`runOnce()` 的 finally 段)。但这不是持久化契约:

- 本机实测(Chrome 158 headless,固定 `--serve-port`):**带 `max-age` 的持久 cookie 可以跨进程保留;不带 `max-age` 的会话 cookie 不会保留**。
- 因此登录态请显式 `cookies save` / `cookies load`;`--profile` 只能当“同一台机器上减少一点登录摩擦”的辅助,不能当保证。
- **cookie 按 host 作用域,不含端口**:用 `--serve` 时端口变了 cookie 照样读得到(本机实测:46111 写 `pc=1`,同 profile 换 46222 仍读到 `pc=1`;`cookies save` 的文件在新 profile + 46222 下 `cookies load` 同样可见)。真正需要固定 `--serve-port` 的是 **origin 级存储**——localStorage / IndexedDB / service worker 的作用域含端口(本机实测:46111 写 localStorage,同 profile 换 46222 读到 `null`)。本机验证:`cookie=sid=abc123` 经 `cookies save` 落盘后,新 profile 不 load 时 `cookie=`。
- `file://` 页面不落 cookie(驱动「内置静态服务器」节头注:“file:// 下 cookie 不落地”),所以 cookie/XHR 演示要跑在 `--serve` 的 http 源上。

### 5.3 xlsx 是值级转换,不是文件搬运

- 数值判定保守:只认 ASCII 数字、可选负号、至多一个小数点、整数部分无前导零;`01`、`1.`、`+5`、`1e5`、` 5` 都按文本写(`is_number()`)。
- 不推断日期/货币/百分比,不写公式,不做多工作表;表头固定套 `s="1"`(加粗 + 浅灰底),列宽按显示长度估(`sheet_xml()`)。
- 单元格文本上限来自采集侧:`extract` 的 text/html 各截 20000 字符(`Runner.extract()`);手工 CSV 若单格超过 Excel 的 32767 字符上限,Excel 可能拒绝打开。
- 净化失败的非空单元格显示 `●`(本机用 `a\x01b` 验证),不静默丢数据;空单元格仍是空。
- **不做二进制透传**:没有“原样复制字节”的路径,这是 1.3 的污点约束直接结果。

### 5.4 `--serve`、端口与静态服务器

- `--serve <dir>` 启动内置静态服务器,根目录按 `path.resolve`(`startStaticServer()`);`--serve-port 0`(默认)随机端口,固定端口用于 **origin 级状态**的连续性(localStorage / IndexedDB / service worker 的作用域含端口);cookie 是 host 作用域,不受端口影响(见 5.2)。
- 内置 `/api/items` 演示分页接口(`startStaticServer()` 的 `/api/items` 分支):默认 4 页 × 3 条,`&max=N` 改总页数;有目录穿越防护(同函数「目录穿越防护 / path traversal guard」段)。
- 端口占用会抛具名 `StaticServerError`(带 `port` 与 `root`,见 6.3);这个错误发生在启动 Chrome 之前,重试没有意义。
- 静态服务器只服务 `--serve` 指定的根;`goto {{BASE}}/x.html` 的 `x.html` 必须在这个根下。

### 5.5 并发与内存

- 批量 chunk = `floor(freemem/1GB) / 2`,夹在 `[1, 4]`(`detect_chunk()`);每个目标一个独立 Chrome 进程。
- `--profile` 是 Chrome 的 `user-data-dir`,**同一目录不能被多个 Chrome 同时使用**(单例锁);批量默认不传 `--profile`,给每个目标临时 profile 并在结束后删除(`launchChrome()` 的 ephemeral profile + `runOnce()` finally 的 `fs.rmSync`)。自己改批量时不要把同一个 `--profile` 传给并发 worker。
- 内存紧张时把 `CHUNK_MAX` 调小或 `AUTO_CHUNK=false` + `CHUNK=1`;不要靠“重试”解决 OOM。

### 5.6 反爬与捕获面的诚实边界

- 驱动只处理低阶自动化特征:`navigator.webdriver`、`plugins/languages`、`window.chrome`、权限查询(`STEALTH_SCRIPT()`);**不处理** Cloudflare Turnstile、Akamai、设备指纹;没有住宅代理池(驱动头注「反爬基础件」段自述)。
- UA 池是固定的 6 条桌面 UA(`UA_POOL`),`--ua random` 可能报出与真实 Chrome 版本不一致的 UA(本机实测 UA 文案 Chrome 131 / Firefox 132,实际 Chrome 158)。
- 响应捕获只看 `Network.responseReceived`;不抓请求头/请求体;响应体 >2MB 被截断(`Runner.init()` 的 `Network.responseReceived` 钩子)。
- **`--block` 是两级归一化,不是“原样交给协议”**:
  1. **大小写不敏感映射**:`image` / `IMAGE` / `Image` 都归一化成 CDP 的 `ResourceType` 枚举(`BLOCK_TYPE_MAP` + `normalizeBlockTypes()`);不认识的名字 → stderr 一条告警(列出可用值)后跳过,绝不静默丢。
  2. **合法枚举 ≠ 本机 Chrome 实现了它**:`TextTrack` / `Prefetch` / `WebSocket` 这类值会被 `Fetch.enable` 以 `Unknown resource type in fetch filter` 拒绝,而该调用是**整条** patterns 一起拒(一个坏值让整组拦截失效)。`enableFetchBlocking()` 从协议错误里解析出被拒类型名,逐个剔除 + 逐条告警 + 重装,其余类型照常拦截。
  3. **全部被拒 → exit 1**:请求了拦截却一个类型都装不上时不假装成功;错误对象带 `noRetry`,不浪费重试。结果 JSON 里 `blockTypes` = 请求的归一化值、`blockTypesActive` = 真正装上的(空数组)、`blockActive:false`。
  本机实测:`--block TEXTTRACK` → exit 1,stderr 三条(`第 1/1 次尝试失败` + `已跳过 ... "TextTrack"` + `失败 ... 全部被本机 Chrome 协议拒绝`),按此顺序;`--block IMAGE,bogus,TextTrack` → exit 0,`blockTypes:["Image","TextTrack"]`、`blockTypesActive:["Image"]`(未知 `bogus` 与不支持 `TextTrack` 各一条告警)。
- 装上拦截后用 `Fetch.requestPaused` → `Fetch.failRequest(errorReason: 'BlockedByClient')` 直接失败请求(`runOnce()` 的拦截段);依赖图片 `load` 事件才继续的页面可能因此不渲染。

### 5.7 其它实现事实

- **`dblclick` 不是双击**:与 `click` 共用同一分支(`case 'click'` / `case 'dblclick'` → `Runner.click()`),`clickCount` 固定为 1,只发一次 mousePressed/mouseReleased。本机实测:页面挂上 `dblclick` 监听后执行 `dblclick #go`,监听不触发(`dataset.dbl` 为空)且只产生一次 click;连写两次 `click` 同样不触发 `dblclick`。要真双击只能 `eval` 派发:`eval document.querySelector('#go').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`。
- **PDF 仅 Chromium**:`Page.printToPDF` 在 Firefox/WebKit 不可用;`--browser edge` 也是 Chromium,可用。
- **`--chrome` / `CHROME_PATH` 不做存在性校验**:`findBrowser()` 直接返回字符串;路径错会得到 `spawn ... ENOENT` 的未捕获栈(本机验证),而不是友好错误。
- **整段重试会重复副作用**:`--retries` 从第 1 步重跑,点击/提交类动作会再来一次;需要幂等或用 `cookies save` 保留现场。
- **`eval` 的隔离世界**:能读 DOM,不能读页面自己的 JS 变量;需要页面状态时用 `extract`/`eval` 操作 DOM,而不是假设 `window.xxx` 可见。

### 5.8 `proc.exec` 单次上限 55s:池模式必须由编排侧分批

`std.proc.exec` 的 worker 里是 `execFile(..., { timeout: 55000 })`(`src/interp.js` 的 `procExec()`),**写死且没有旗标/环境变量可配**;主线程侧只把等待钳到剩余墙钟配额,worker 内的 55s 子进程超时不动。超时即杀子进程:**Ming 侧通常拿到 `Ok(exit=-1)`**(子进程被 SIGTERM 杀死时 `err.code` 不是数字,worker 按 exit=-1 回报),**stdout/stderr 可能为空**(摘要还没写,失败/告警行也可能尚未产生);若 stderr 在被杀前已有输出,现有 `procExec` 会把 `exit=-1` 误判成“命令不存在或无法执行”而返回 `Err`(已知误分类,登记不改)。无论哪种,被杀只影响本次调用的 stdout 摘要与**未完成**的 plan——**已完成的 plan 结果文件仍在 `--out-dir`**,可据此续跑。

- 单 plan 模式一次只跑一个 plan(3–5s 量级),通常离上限很远;池模式是「一次调用跑一批 plan」,**整批墙钟必须 < 55s**——`totalMs` 超过 55s 的批次不是“慢”,是被杀。
- 估算口径(经验值,不是实测承诺):普通静态页单目标 ≈ 3–5s(含 Chrome 启动与一次 `goto`);含滚动/翻页/接口等待的目标更久(示例批量 4 目标整批约 11s,其中含一个 6 轮滚动流目标)。再加每 plan 的 page 开关与结果写盘。
- 建议批大小:按 5s/目标估,单批 **≤ 8–10 个**;滚动/翻页目标混入时按 8–12s/目标估,单批 **≤ 4–6 个**。目标更多时必须由 Ming 编排侧切批,每批一次 `proc.exec`(或分多个 `--plan-dir`),不要把几百个 plan 塞进一次调用。
- 55s 是 `proc.exec` 的子进程超时,和 `--max-ms`(Ming 全局墙钟配额)是两回事;调大 `--max-ms` **不会**放宽 55s。
- 建议留余量:估算到 40s 左右就收口——批次里最慢的目标决定整批是否被杀,而 `totalMs` 只有跑完才知道。

### 5.9 类型检查(`tsc --checkJs`,可选)

驱动的 8 个文件(入口 `browser_auto_cdp.mjs` + `browser_auto_lib/*.mjs`)带 JSDoc 类型标注,可以用 TypeScript 做**渐进式**检查。`tsc` 与 `@types/node` 都是**开发机可选工具**,不是运行时依赖——仓库零依赖纪律不变。跳过的条件是**缺 `tsc`**:此时检查入口打印提示并 exit 0。注意:若 `tsc` 存在而 `@types/node` 缺失,不会跳过——`tsc` 会如实报 `TS2688` 并以非零退出,这是刻意的(装了工具但装不全不该伪装成功)。

**口径(`tsconfig.json`)**

- `allowJs: true` + `checkJs: true` + `noEmit: true`:只检查 `.mjs`,不产出任何文件。
- `target`/`module` = `es2022`,`moduleResolution` = `bundler`,`types: ["node"]`,`skipLibCheck: true`。
- `include` 只含 `examples/browser_auto_cdp.mjs` 与 `examples/browser_auto_lib/**/*.mjs`,不把 `tests/`、`src/` 拉进来。
- **`strict: false` 是刻意的**:本轮目标是让驱动已有的 15 个错误归零,不做会强迫改运行时布局的全量严格检查;后续可逐项收紧(先 `strictNullChecks`,再 `noImplicitAny`),每收紧一项都单独跑一遍行为验收。

**入口(`scripts/typecheck.mjs`,零依赖)**

```bash
node scripts/typecheck.mjs                      # 有 tsc 就跑,没有就跳过
node scripts/typecheck.mjs --tsc /path/to/typescript/bin/tsc
node scripts/typecheck.mjs -- --typeRoots /path/to/@types   # -- 之后透传给 tsc
```

探测顺序:① 仓库本地 `node_modules/typescript/bin/tsc` → ② `npx --no-install tsc`(不联网、不安装)→ ③ PATH 上的全局 `tsc`。三者都没有时打印「未找到 tsc,跳过类型检查(安装: npm i -D typescript @types/node)」并 **exit 0**——不阻塞开发,与仓库的 gcc 探测同理。找到则执行 `tsc -p tsconfig.json`,透传 tsc 的退出码。

`--tsc <path>`(或环境变量 `MING_TSC`)用于显式注入便携工具链;探测 ②③ 会核对输出里的 `Version X.Y.Z`,因为 npm 上另有一个同名 `tsc` 占位包会打印横幅并 exit 0,只看退出码会误判。

> **CI 注意**:缺工具时本入口按设计跳过并 exit 0。若 CI 要求类型检查必须执行,请在流水线里显式安装 `typescript` 与 `@types/node`,并以 `[typecheck] using ...` 那行日志确认真的跑了。

---

## 6. 故障排查表

| # | 现象(可直接搜索的错误串) | 原因 | 处置 |
|---|---|---|---|
| 1 | `点击失败:元素不可见 / not visible: SEL`(第 N 步 `click`/`waitFor`) | 选择器写错;元素 `display/visibility` 隐藏或 0 尺寸;懒加载未完成;目标在 iframe 内但没 `frame`;动画/遮罩未结束。 | 先 `waitFor SEL visible 10000`;确认主文档还是 iframe(`frame SEL` 后再试);用 `eval document.querySelector(...)` 看节点;必要时 `scroll to SEL`;调大 timeout。 |
| 2 | `接口超时 / API timeout: PAT` | `listen`/`waitApi` 注册晚于请求;PAT 与真实 URL 大小写/路径不一致;请求根本没触发(上一步点击失败)。 | 把 `listen` 放在 `goto`/`click` 之前;先 `dumpApi` 看实际捕获;用唯一子串;检查上一步是否失败;调大 `waitApi` 超时或 `--timeout`。 |
| 3 | `StaticServerError: 内置静态服务器启动失败 ... port=PORT root=DIR (EADDRINUSE)` | `--serve-port` 固定端口已被占用(上次 Chrome/Node 未退、别的服务、两个批量任务撞车)。 | 换端口或 `--serve-port 0`;结束占用进程;登录态用 `cookies save` / `cookies load` 保留(cookie 不受端口影响,见 5.2);只有依赖 localStorage / IndexedDB 等 origin 级状态时才必须固定端口(随机端口会换 origin)。 |
| 4 | `找不到 Chrome;用 --chrome 指定或设 CHROME_PATH` | 候选路径没有 Chrome/Edge;`--browser edge` 但 Edge 不在候选;`--chrome`/`CHROME_PATH` 只做字符串使用,不校验存在。 | 安装 Chrome;设 `CHROME_PATH`;`--browser edge`;`--chrome <真实 exe>`。路径写错会看到 `spawn ... ENOENT` 栈,exit 1。 |
| 5 | `导航失败 / navigation failed: net::ERR_FILE_NOT_FOUND` | `goto` 的相对路径按**驱动进程 CWD** 解析(不是按 plan 文件目录);文件没写/名字错;`{{BASE}}` 没配 `--serve`。 | 用绝对路径,或确认 `.ming-browser/page.html` 已存在;要 http 源就加 `--serve <dir>` 并用 `{{BASE}}/x.html`;检查 `[1] 演示页已写入` 回执。 |
| 6 | 批量看起来“什么都没跑”:`本次执行 0`、`跳过 N`,但仍 `PASS`;或结果 JSON 是上一轮的 | `RESUME=true` 且旧 `collect.csv` 已有 `ok=1`;自写编排没删旧的 `--out`/`.err` 文件。 | 这是增量续采,不是故障;要全量就删/改名旧 CSV(本机验证删后 `ran=4`),或 `RESUME=false`;只想补失败项用 `RETRY_ONLY=true`。批量自身在跑前会删掉每个目标的旧 `out` JSON 与 `.err`(`collect_one()` 开头两个 `remove_file`),自写编排要照做。 |
| 7 | `FAIL —— CSV 行数与目标数不一致` | 某个 plan 写入失败导致 `plan_paths` 少于 targets;`append_file` 失败。另:title/url 含换行会让 `load_done` 的 `split("\n")` 错行、续采判定失真(不一定触发本行 FAIL;CSV 本身仍可能被 RFC 4180 解析)。 | 看 `[4] 写计划失败` / `[7] 补空行失败`;避免把含换行的标题写入 CSV;用 `csv2json` 按 RFC 4180 复核;`RESUME=false` 重跑。 |
| 8 | `.xlsx` 打不开、0 字节、Excel 报“文件格式或扩展名无效” | 输入 CSV 为 0 字节/解析不出任何行(`csv2xlsx` exit 1,不写文件);上次运行中断留下半截 ZIP;把 `.csv`/`.xls` 直接改名成 `.xlsx`;单格超过 Excel 的 32767 字符或行数超上限。 | 确认有 `csv2xlsx: N 行 → ...` 回执;删掉 0 字节文件重跑;只把 CSV 交给 `csv2xlsx`(它不校验扩展名,喂 `.xlsx` 会得到乱码工作簿);拆列/截断超长文本;用 openpyxl/LibreOffice 复核。 |
| 9 | iframe 里的元素一直不可见/提取不到 | 没 `frame <sel>`;iframe 未 `attached`;`frame --main` 后忘了重新进入。 | `frame #iframe` 后 `waitFor` 内部选择器;看 `frame` 动作的步骤结果 `steps[].result.frameId`(由 `DOM.describeNode` 反查,不经 `eval`);`frame --main` 回主文档;确认 iframe 节点存在。 |
| 10 | `waitApi` 命中了但 `json:null` | 响应不是 JSON(HTML/纯文本/空体);响应体 >2MB 被截断后 `JSON.parse` 失败。 | `dumpApi` 看 `bodyLength`;改抓 JSON 接口;分页缩小响应;检查 `listen` 子串是否匹配到静态资源。 |
| 11 | 截图/PDF 没生成或 `shotBytes=0` | 输出路径不可写;PDF 只在 Chromium;全页截图在超长页面可能很大/超时。 | 换可写目录;PDF 用 Chrome/Edge;需要小图改 `viewport`;检查 `artifacts` 与退出码。 |

> **`getResponseBody` 失败不是 `json:null`**:响应体被浏览器回收/取不到时,`waitForApi()` 直接抛 `取响应体失败 / getResponseBody failed: <原因>`,该步 `ok:false`、脚本终止(整段重试由 `--retries` 决定)。`json:null` 只表示“响应体不是 JSON”。

> 排查顺序建议:先看驱动 JSON 的 `steps[].error`(具体到第几步、哪个 op),再看 `pageErrors`;接口问题先 `dumpApi`;导航问题先确认 `goto` 实际解析出的 URL。

---

## 7. 与 GUIDE 的入口

GUIDE §19 工具表已加一行指向本文;本文不重复工具表的其它条目。

- 想直接改单页流程:从 `auto` 的配置常量块(`USE_LOCAL_PAGE` … `RESULT_JSON`)开始,再改 `build_plan()`。
- 想改批量目标/并发/续采:从 `batch` 的配置常量块(`PARALLEL` … `RETRY_FILE`)开始,再改 `build_plan(target, plan_path)`。
- 想改驱动能力:先看 §1.4 的实现布局(入口 / 7 模块的职责与禁止面),再看驱动头注的「动作脚本语法」表,再改 `Runner.runAction()`,最后同步本文第 3 节。
