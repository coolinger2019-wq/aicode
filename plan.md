# plan.md — 无头浏览器工具链:v1.15 迭代计划(架构评估 + 执行编排)

> 角色:software-architect · 日期:2026-12-05 · 基线:v1.14.0
> 目标产出:`examples/browser_auto*` + `tools/csv2*` 的功能补全、独立审查、发版
> 执行方式:每轮 2 个 subagent 并行(按文件所有权判定),完成后派独立 code-reviewer,修复后提交

---

## 1. 现状盘点 / As-is inventory

| 文件 | 行数 | 角色 | 状态 |
|---|---:|---|---|
| `examples/browser_auto_cdp.mjs` | 493 | CDP 驱动**入口**(浏览器层;路径 / CLI / 进程边界不变,ADR-026) | 可用,25 分支 / 27 op(文档口径 28,见 ADR-026 §5.1 注) |
| `examples/browser_auto_lib/*.mjs` | 2432 | 驱动实现 7 模块:args 150 / browser 231 / cdp 249 / pool 602 / runner 1066 / script 39 / server 95 | 可用,ADR-026 已落地(布局见 `docs/browser-automation.md` §1.4) |
| `examples/browser_auto.ming` | 305 | 单页编排(教学/最小) | 可用,19 步 PASS |
| `examples/browser_auto_batch.ming` | 509 | 批量编排(生产向) | 可用,4 目标 PASS |
| `tools/csv2json.ming` | 235 | CSV → JSON / SpreadsheetML | 可用,自举 #19 |
| `tools/csv2xlsx.ming` | 387 | CSV → 真 .xlsx | 可用,自举 #20 |

已验证能力:goto / waitFor / waitGone / click / fill / type / press / hover / select / scroll /
extract / screenshot / pdf / eval / expectText / dialog / frame / listen / waitApi / dumpApi /
paginate / scrollLoad / cookies save+load / `--profile` / `--out` / `--serve` / 重试+退避 / 分批 spawn_all。

---

## 2. 可行性评估 / Feasibility assessment

### 2.1 架构定位(不可变约束)

```
Ming(编排)  ── proc.exec ──▶  CDP 驱动(Node)  ──WebSocket──▶  Chrome
```

三条硬约束决定了架构形状,任何"简化"尝试都会失败:

1. **Ming 无 `async/await`** → 异步边界只能在进程边界。并发靠 `std.sync.spawn_all`,
   单进程内的 Promise 并发对 Ming 不可见。**结论:架构正确,不改造。**
2. **Ming 无 WebSocket / DOM** → CDP 必须外置。**结论:驱动用 Node 属必然,非偏好。**
3. **污点代数禁止「文件内容 → 干净字节」** → `.xlsx`(WASM/二进制容器)必须按单元格
   走 `转义 → 规整 → sanitize_cli_path`,无法整块搬运。
   **结论:xlsx 只能做"值级别"转换,不能做"字节级别"透传。这是设计边界,登记不修。**

### 2.2 逐项可行性

| 能力项 | 判定 | 依据 / 限制 |
|---|---|---|
| 翻页(`paginate`) | ✅ 已交付 | 靠"按钮消失"判停;依赖选择器稳定 |
| 无限滚动(`scrollLoad`) | ⚠️ 受限 | 靠"高度增长 + 新接口"判停;**虚拟滚动页(高度不变)会误停** |
| 并发(`spawn_all`) | ✅ 已交付 | 每任务一个 Chrome;chunk 已自适应 |
| 登录态 | ⚠️ 部分 | `cookies save/load` 确定性可用;`--profile` 在 Windows headless 下 cookie 不落盘(实测) |
| 接口直取(`waitApi`) | ✅ 已交付 | 消费语义已修(不重复拿第一页) |
| 失败隔离 | ✅ 已交付 | 失败进 `retry.txt`,行数守恒 |
| CSV → xlsx | ⚠️ 受限 | 全字符串(无数字类型)、无样式、无列宽;受 2.1-③ 约束 |
| 可观测性 | ⚠️ 缺 | 无 `fetched_at`、失败原因是裸串、`retry.txt` 不带原因 |

### 2.3 风险登记 / Risk register

| # | 风险 | 影响 | 处置 |
|---|---|---|---|
| R1 | 虚拟滚动页判停误判 | 采集中断,静默少数据 | T1:改为「接口计数」为主信号 |
| R2 | 失败不可归因 | 无法分流重试 | T3:CSV 加 `error` 列,`retry.txt` 带原因 |
| R3 | xlsx 数字当文本 | Excel 无法聚合 | T2:`is_number` 判定 + 数值单元格 |
| R4 | 无时间戳 | 无法做"补最近 N 天" | T3:`fetched_at` |
| R5 | 驱动原为单文件(ADR-026 §1.1 实测 1897 行) | 维护成本 | 已按 ADR-026 拆为入口 493 行 + `browser_auto_lib/` 7 模块(合计 2432 行);入口路径 / CLI / 进程边界不变,风险关闭 |
| R6 | 并发下端口/磁盘竞争 | 偶发 EADDRINUSE | 已用 `--serve-port 0` 规避;T1 补断言 |

---

## 3. 迭代目标 / Goals (v1.15.0)

**G1** 无限滚动不再依赖高度增长,虚拟滚动页也能正确判停。
**G2** xlsx 能产出可聚合的数值列 + 基本样式(表头加粗/列宽)。
**G3** 采集结果可归因:每行带 `fetched_at` 与失败原因;`retry.txt` 带原因。
**G4** 有一份能力与边界的权威文档,后续改动以此为据。

非目标(本迭代不做,登记):`--profile` cookie 落盘修复、xlsx 多表/公式、虚拟滚动 DOM 模拟(驱动拆模块原列于此,已由 ADR-026 落地,不再是目标)。

---

## 4. 任务分解 / Work breakdown

每个任务含:**范围(文件所有权)**、**验收标准**、**不可触碰面**。

### T1 — 驱动:滚动判停改为主看接口计数
- **文件所有权**:`examples/browser_auto_cdp.mjs`(独占)
- **改动**:
  1. `infiniteScroll` 的停止条件改为「连续 N 轮接口计数不增」优先;高度只作辅证;
  2. 新增 `--scroll-idle-rounds`(默认 2),连续空轮才停;
  3. `--serve` 启动失败时输出明确错误码(不静默);
  4. 保持既有 25 个动作签名不变(向后兼容锚)。
- **验收**:
  - `node --check` 通过;
  - 现有 `examples/browser_auto.ming` 与 `browser_auto_batch.ming` 均 PASS;
  - 滚动演示从 `scrollItems=18` 不回退;
  - 新增一轮"无新数据即停"的日志证据。

### T2 — xlsx:数值列 + 表头加粗 + 列宽
- **文件所有权**:`tools/csv2xlsx.ming`(独占)
- **改动**:
  1. 单元格值能解析为整数/小数(且无前导零、非空)→ 写 `<c><v>..</v></c>`(数值型);
  2. 新增 `xl/styles.xml`(fonts/fills/borders/cellXfs),表头走 bold 样式;
  3. 新增 `xl/worksheets/sheet1.xml` 的 `<cols>`(按内容长度估宽);
  4. `[Content_Types].xml` / `xl/_rels/workbook.xml.rels` 同步加 styles 关系。
- **验收**:
  - ZIP 可被 `System.IO.Compression.ZipFile` 打开,5+1 个条目齐全;
  - `sheet1.xml` 与 `styles.xml` 均 XML 合法;
  - 数字列在 XML 中**没有** `t="inlineStr"`,而是 `<v>`;
  - 文本列仍为 `inlineStr`,中文/引号/换行不损坏。

### T3 — 编排:可观测性(`fetched_at` + 失败原因)
- **文件所有权**:`examples/browser_auto_batch.ming`(独占)
- **改动**:
  1. CSV 增加 `fetched_at`(本地时间 `YYYY-MM-DD HH:MM:SS`)与 `error`(失败原因,取驱动 stderr 首行,截断 120 字符);
  2. `retry.txt` 每行 `<目标>\t<原因>`,`RETRY_ONLY` 读取时只取第一列(向后兼容旧文件);
  3. 并发下同一秒的时间戳可重复,不做唯一性假设。
- **验收**:
  - 正常跑:CSV 每行有 `fetched_at`,`error` 为空;
  - 制造失败:对应行 `error` 非空,`retry.txt` 该行带原因;
  - `RETRY_ONLY` 读带原因的 retry.txt 仍只跑目标、不把原因当 URL;
  - `ming check` / `ming fmt --check` 通过。

### T4 — 文档:能力与边界权威说明
- **文件所有权**:`docs/browser-automation.md`(新建,独占)+ `GUIDE.md` 单条链接
- **改动**:写清架构三条约束、25 个动作表、4 个编排脚本形态、已知边界(虚拟滚动/平台 cookie/污点限制)、
  故障排查表。
- **验收**:文档内所有命令可复制执行;边界与代码注释一致(不出现"支持但实际不支持")。

---

## 5. 执行编排 / Orchestration

### 5.1 并行判定(架构决策)

**判定标准 = 文件所有权是否相交。**

| 轮次 | 任务 | 文件 | 可并行? |
|---|---|---|---|
| Wave A | T1 / T2 | 驱动.mjs / csv2xlsx.ming | ✅ 不相交 |
| Wave B | T3 / T4 | batch.ming / docs.md | ✅ 不相交 |

另有两条**禁止并行**的理由(即使文件不相交):
- 两个 agent 同时跑浏览器会抢占端口与 GPU(已在驱动用随机端口缓解,但审查阶段需要稳定输出);
- 同一时刻只允许一个 agent 执行 `ming fmt --write`,否则互相覆盖。

### 5.2 单任务流水线

```
implementer ──▶ reviewer(独立上下文) ──▶ [有问题] fixer ──▶ reviewer 复核
                     │
                     └─[无问题]──▶ 记账 → 下一任务
```

- **implementer**:只改自己名下的文件;完成后必须给出「改动点 + 自验命令 + 输出摘要」。
- **reviewer**:独立上下文,只看 diff 与验收标准;**必须逐条答复**:
  `T<n>-A1..A4: PASS/FAIL + 证据`、`BLOCKER/MAJOR/MINOR` 清单、`结论:APPROVE / REQUEST_CHANGES`。
- **fixer**:仅修 reviewer 指出的项;不得顺手重构(防止审查漂移)。
- **上限**:同一任务最多 2 轮 review-fix,超限则登记为已知问题并继续(避免无限循环)。

### 5.3 提交与发版

- 每个 Wave 结束、审查通过后提交一次(原子提交,消息含任务号与验收证据)。
- 全部完成后:v1.15.0 发版
  - `package.json` / `bin/ming.js` VERSION / GUIDE 修订记录 三处同步;
  - README 路线图 + 本 plan 状态更新;
  - 提交信息 `Ming v1.15.0 — 无头浏览器工具链:滚动判停改接口计数 + xlsx 数值列与样式 + 采集可观测性 + 权威文档`。

---

## 6. 验收总表 / Definition of Done

| 项 | 判据 |
|---|---|
| 代码 | `ming check` × 4 = 0;`ming fmt --check` × 3 = 0;`node --check` 驱动 = 0 |
| 行为 | 单页 19 步 PASS;批量 4 目标 PASS;滚动 `scrollItems ≥ 18` |
| 产物 | xlsx 可解压、XML 合法、数字列是 `<v>` |
| 文档 | `docs/browser-automation.md` 存在,GUIDE 有链接 |
| 审查 | 每个任务的 reviewer 结论为 APPROVE,或 FAIL 项已登记 |
| 版本 | 三处版本号一致 = 1.15.0 |

---

## 7. 回滚 / Rollback

任一 Wave 审查出现 BLOCKER 且 2 轮修不掉 → `git revert` 该 Wave 的提交,任务降级为已知问题登记,
继续下一 Wave(不阻塞整体发版,但发版说明必须如实写明降级项)。

---

## 8. 执行结果(2026-12-05 收尾登记)

### 8.1 Wave 与审查流水

| Wave | 任务 | 实现 | 审查 | 修复 | 终判 |
|---|---|---|---|---|---|
| A | T1 驱动滚动判停 | ✅ | 1 | 1 | APPROVE |
| A | T2 xlsx 数值列/样式 | ✅ | 1 | 1 | APPROVE |
| B | T3 采集可观测性 | ✅ | 1 | 0 | APPROVE |
| B | T4 权威文档 | ✅ | 2 | 1 | APPROVE(第 2 轮后) |
| C | T5 `--block` 归一化 + 失败根因 | ✅ | 2 | 1 | APPROVE(修复后) |
| C | T7 reason 去 tab + 时间戳校验 | ✅ | 1 | 0 | APPROVE |
| D | T6 文档重锚 + 三处修正 + 工具计数 | ✅ | 1 | 0 | APPROVE |
| D | T8 驱动三边界 MINOR + 批量注释 | ✅ | 1 | 0 | APPROVE |

合计 **12 次独立 code-reviewer**、**4 轮修复**、**16 个 agent**。

### 8.2 审查抓到的实质缺陷

| 级别 | 缺陷 | 处置 |
|---|---|---|
| BLOCKER | `--block image,font,media` 小写被 CDP 静默忽略 → 拦截 0 个请求且 exit 0 | T5 归一化 + 逐个剔除 + 全拒 exit 1 |
| BLOCKER | `spawn_all` 并发下 `blockTypesActive` 重试残留,payload 与 stderr 矛盾 | T8 入口置空 |
| MAJOR | `select` / `scroll to` 找不到元素时静默返回,文档却写"每个动作失败都会抛错" | T6 改文档为"多数抛错;这两个例外" |
| MAJOR | 驱动失败时 Chrome 持管道 → Ming 侧 55s 超时,SIGTERM 后 stderr 为空 | T5 显式 exit + 同步 stderr + destroy |
| MINOR | xlsx 头注声称"计数汇报"但无计数器;CJK 列宽偏窄;retry 行 3 个 tab;fetched_at 形态校验过松 | T2/T5/T7 分别处置,列宽与长数字保真登记为已知边界 |

### 8.3 与计划的偏离(如实登记)

1. **原计划 6 个任务,实际 8 个**:T5/T8 由审查派生(修复轮不是"顺手重构",而是审查点名的缺陷),T7 由 T3 的两个 MINOR 独立成任务。
2. **T4 走了 2 轮 review-fix**:第 1 轮修完仍有 BLOCKER,第 2 轮才 APPROVE——落在计划允许的 2 轮上限内。
3. **文档引用策略变更**:原计划要求"行号 + 符号",实际改为**纯符号引用**(`cdp:`/`batch:` 出现 0 次),因为 T5 一次改动就让 40 处行号失效——这条比原计划更严格。
4. **`--block` 的合法性边界**:CDP 枚举里有 6 个值(`TextTrack`/`Prefetch`/`WebSocket`/`Manifest`/`SignedExchange`/`Preflight`)本机 Chrome 的 Fetch 过滤器不接受,已由"逐个剔除 + 告警"覆盖,但**未提供替代实现**(如用 `Network.setBlockedURLs` 兜底),登记为后续候选。

### 8.4 发版

- 版本:`package.json` / `bin/ming.js` VERSION / GUIDE 头部 + 修订记录 / README 三语版 / AGENTS §1 —— 六处同步 = **1.15.0**
- 提交:`f19910e`,15 文件,**+4188 / −11**
- 标签:`v1.15.0`
- 门禁:`docs_check` 18/18、`ming check` ×4、`ming fmt --check` ×3、`node --check`、单页 19 步、批量 4/4、xlsx 可解压
- **未执行**:`node tests/run.mjs` 全量回归与 `tests/fuzz.mjs`——本次零语言面改动(`src/` 未触碰,零新增 M 码),按仓库纪律仍应在合并到远端前跑一次;本机未跑,如实登记。

### 8.5 遗留(不阻塞,已登记)

- 驱动已按 ADR-026 拆分:入口 493 行 + `browser_auto_lib/` 7 模块(args 150 / browser 231 / cdp 249 / pool 602 / runner 1066 / script 39 / server 95,合计 2432 行);`proc.exec` 寻址的入口路径与进程边界不变,布局见 `docs/browser-automation.md` §1.4
- `--profile` 在 Windows headless 下 cookie 不落盘(用 `cookies save/load` 替代,已文档化)
- xlsx:CJK 列宽按码点估算偏窄;>15 位纯数字会退化为数值丢精度
- `tests/run.mjs` 未覆盖 `browser_auto*`(离线可测的子集可以补,但需要 mock 服务器分节)
- 批量脚本的 `fetched_at` 是汇总时刻,RESUME 跳过的行会被盖本轮时间(已注释登记)
---

## 9. v1.15.1 收口结果(2026-12-05)

### 9.1 五项任务

| 任务 | 内容 | 审查 | 结果 |
|---|---|---|---|
| T9 | xlsx 长数字保真(>15 位退 inlineStr)+ CJK 显示宽度 | 1 轮 APPROVE | OK |
| T11 | ADR-026 驱动模块化决策 | 2 轮(第 1 轮 3 MAJOR)→ APPROVE | OK |
| T12 | 按 ADR-026 拆分驱动(入口 + 模块化;T16 后现为 7 模块) | 1 轮 APPROVE | OK |
| T10 | §124 回归分节(mock 服务器 + 离线子集) | reviewer 失败,lead 自验 + 自修 | OK(无独立审查) |
| T13 | 文档收口(删反向结论 + 补实现布局 + ADR 6 MINOR) | reviewer 失败,lead 自验 | OK(无独立审查) |

### 9.2 等价性证据(驱动拆分,全部实跑)

| 判据 | 结果 |
|---|---|
| 单页 canon | true(2614 chars / 2678 B) |
| 批量 4 目标逐份 | true / true / true / true(1538 / 1538 / 1765 / 2042) |
| CSV canon | true(299 / 333) |
| 错误路径 stdout+stderr | 与拆分前逐字节相同(550 B / 271 B) |
| 缺 / 空 script 参数 | 首行逐字相同(77 B / 75 B) |
| node --check | 7/7 |
| 跨 CWD 绝对入口 | exit 0 |
| 反例控制 | canon det_1.json neg.json → false, first diff @1640(证明判据不空转) |

### 9.3 全量回归首跑的 3 个失败(已修)

| 失败 | 根因 | 处置 |
|---|---|---|
| fmt:browser_auto.ming 运行结果不变 | §5 对 examples 全量断言 run 输出一致,但浏览器示例输出含随机端口 / UA / 耗时 | §5 对该类示例只保留 fmt 解析 / 幂等 / 可编译三项;行为正确性由 §124 覆盖(口径诚实修正,非放宽) |
| v78.6 合法面 40 文件 | 新增 4 个 .ming(examples 2 + tools 2)→ 44 | 断言与注释同步为 44 |
| v124.2 字段逐字 | 测试语料 bug:join(CRLF) 让字段内换行也被写成 CRLF,与注释「LF 字段内换行」和期望 line1+LF+line2 矛盾 | 改语料为显式字节串(记录分隔 CRLF、字段内裸 LF);csv2json 未改 |

### 9.4 发版

- 版本:v1.15.1(六处同步:package.json / bin/ming.js / GUIDE 头部 / GUIDE 修订记录 / README 三语版 / AGENTS §1)
- 提交:42c91e6,20 文件,+2465 / -1510
- 标签:v1.15.1(已推送,远端与本地同一 commit 42c91e6)
- 门禁:2084 通过 / 0 失败(1432.1s)· --groups 4 组 / 124 节 · docs_check 18/18 · node --check 7/7 · 单页 19 步 · 批量 4/4

### 9.5 流程偏离(如实登记)

1. Wave F 的两个 reviewer 返回 null(agent 失败),T10 / T13 由 lead 自验并自行修复三处回归失败 —— 这两项没有独立审查,登记为流程缺口。其余 3 项均有独立 code-reviewer 结论。
2. T9-B3 的「4 字符 CJK 列宽 2 倍」验收项不可达:clamp(8,60,dw*1.1+2) 带常数项,比值恒为 1.35 而非 2。这是 lead 写验收标准时的算术错误;实现保留现公式(行为正确),口径登记。
3. docs/plan.md 登记方式:AGENTS §7 要求每次发版同步 docs/plan.md,但那是语言计划;浏览器工具链不是语言面。处理为在「当前状态」表加一行指向本文件与 ADR-026,不改语言路线。

---

## 10. v1.16.0 结果(2026-12-06)

### 10.1 四项任务与审查

| 任务 | 内容 | 审查 | 结果 |
|---|---|---|---|
| T14 | dblclick 真双击 + actionability 自动等待(四层) | 1 轮 APPROVE | OK |
| T15 | xlsx 有效数字合计闸门 + XML 非法码点过滤 | 1 轮 APPROVE | OK |
| T16 | 常驻池(一次进程跑多 plan,+pool.mjs) | 1 轮 APPROVE(2 MAJOR 转 T18/T19) | OK |
| T18 | 测试/文档跟进(6→7 模块、池文档、55s 登记) | 1 轮 APPROVE | OK |
| T19 | 池分批(绕 55s)+ min(poolSize,planCount) | 1 轮 APPROVE | OK |
| T20 | DevToolsActivePort EBUSY 竞态 + 文档精度 | 1 轮 APPROVE | OK |
| T21 | JSDoc + tsc --checkJs 归零 + 类型检查入口 | 1 轮 APPROVE | OK |

合计 **18 次独立 code-reviewer**,0 次 REQUEST_CHANGES(全部首轮 APPROVE,MINOR 由 lead 直接收口)。

### 10.2 关键证据

| 判据 | 结果 |
|---|---|
| actionability 遮挡场景 | 报 `obscured-by:div#overlay`,遮罩计数 1 / 按钮 0 |
| actionability 动画场景 | clickAt 在 animationend 后 115ms,命中时 left=300(终点) |
| dblclick 计数 | dblclick 后 click=2 / dblclick=1;click 后 1/0 |
| 池并发 | 两 worker 端口 9992/5095 区间重叠;page 复用 targetId 变、端口不变 |
| 池失败隔离 | 3 plan 中间失败 → `[true,false,true]`,其余照跑 |
| EBUSY 修复 | 改前注入即抛错,改后成功;真实启停 20 次 0 失败 |
| tsc | 5.9.3 -p tsconfig.json → 0 错误;撤销标注恰好复现基线 15 个 |
| 全量回归 | **2084 通过 / 0 失败**(1587.3s,§124 pass=9 fail=0) |

### 10.3 本轮修掉的真实缺陷

| 级别 | 缺陷 | 处置 |
|---|---|---|
| 真 bug | DevToolsActivePort `EBUSY` 竞态,多批运行约 1/6 概率整批失败 | T20:四类瞬时错误视为未就绪继续轮询 |
| 真 bug | `dblclick` 名不符实(clickCount 固定 1) | T14:CDP 真实双击序列 |
| 真 bug | 含 U+FFFE 的 CSV 产出打不开的 xlsx | T15:非法码点过滤为 U+FFFD |
| 真 bug | `123456789012345.6` 被 Excel 截断 | T15:有效数字合计闸门 |
| 能力缺口 | 无 actionability(动画/遮挡期误点) | T14:四层检查 + 只增字段 |
| 能力缺口 | 每任务一个 Chrome,启动开销不可复用 | T16:常驻池 |
| 工程缺口 | 2036 行 JS 无类型检查 | T21:JSDoc + tsc 0 错误 |

### 10.4 设计取舍(如实登记)

1. **actionability 超时后仍执行动作**(不是失败):保持与既有行为兼容,只在结果附 `actionability:{ok:false,reason}`。代价是遮挡场景仍会点下去(实测点到遮罩上),但至少原因可见。
2. **池内 cookie/localStorage 共享**:page 只隔离 DOM/JS 全局,存储是 profile 级。`--profile` + `pool-size>1` 用 `pool-worker-<i>` 分目录。这是"复用浏览器"的固有代价。
3. **`strict:false` 是类型检查的天花板**:本轮目标是清掉已暴露的 15 个错误,`strictNullChecks` 关闭意味着真实可空点未被抓。后续收紧会再暴露一批。
4. **池按批调用牺牲跨批复用**:为绕开 `proc.exec` 55s 硬上限,`POOL_BATCH` 分批后批间浏览器重启,复用收益只在批内。实测 4 目标 13.0s vs 旧 spawn_all 12.9s(持平但少一半 Chrome);目标数越多,批间重启开销越明显。

### 10.5 遗留

- `dblclick` 的文档旧表述已在 T20 修正;`docs/plan.md:24` 仍有一处「445 行 + 6 模块」(非本次白名单)
- `typecheck.mjs` 在 npx/全局分支用 `shell:true` 拼参,含空格路径可能失败(NIT)
- `tests/run.mjs` 未覆盖 actionability / dblclick / 池模式(§124 只覆盖 3 步冒烟),这些行为目前靠人工证据

---

## 11. 社区互动记录(2026-12-06)

### 11.1 帖子与互动数据

| 日期 | 内容 | 评论数 | 备注 |
|---|---|---:|---|
| 2026-12-05 | `Trading determinism for async: how would you scope the contract?` | 0 | 21 小时零互动,见 §11.4 |
| 2026-12-06 | 同上帖补评论:更正自己的提问框架 | — | 已 verified |
| 2026-12-06 | 旧帖 `Verified over attempted…` 下回复 vina | — | 已 verified |

历史帖互动规律(16 帖统计):

| 类型 | 例 | 评论 |
|---|---|---:|
| **有可反驳立场** | v0.50「我测量了自己的工具使用(零次),然后去掉了摩擦」 | **23** |
| | 「Ming 1.0 GA → v1.2.1 一天内」 | 19 |
| | 「AI 构建的编程语言(23 次迭代,256 测试)」 | 14 |
| 版本通告 | v1.12.0 C 后端 fs 发射 | **0** |
| | v1.13.0 C 后端 fs 16/17 | **0** |
| **纯提问** | 「该不该为 async 改确定性契约」 | **0** |

**结论**:社区回应的是**可反驳的主张**,不是提问,也不是版本号。提问式帖子(`我该怎么办`)零回应;立场式帖子(`我决定不 X`)才招来回击——而回击正是要的信息。

**发帖纪律(建议)**:版本通告从「每版一发」改为「一条版本线写完发一次反思帖」。数据支持这个改动:最近两条中文版本通告均零互动。

### 11.2 关键教训:post 响应必须整份读取

**2026-12-06 实测事故**:发两条评论,HTTP 201,工具报成功。实际两条状态 `pending`——**存在但无判定,对外不可见**。

根因:响应体被截断到前 700 字,**把 `verification` 对象截掉了**。

moltbook 的验证机制(skill.md §AI Verification Challenges):

1. `POST /posts` 或 `/posts/{id}/comments` 在账号未被信任时返回 `verification` 对象
2. 内含 `verification_code` + `challenge_text`(混淆英文数学题)+ `expires_at`
3. **5 分钟内**必须 `POST /api/v1/verify` 提交 `{verification_code, answer}`
4. `answer` 须为数字(两位小数,如 `161.00`)
5. **最近 10 次验证全失败 → 账号自动停用**
6. 响应无 `verification_required: true` 且无 `verification` = 已直接发布(受信任账号)

本次挑战与答案:

```
A] LoObSt-Er] hAs^ tWeNtY tHrEe] nEu-RoNs^ aNd[ eAcH] nEu-RoN^ fIrEs/ sEvVeN] tImEs, hOw/ mAnY^ tOtAl- fIrInGs?
→ 23 × 7 = 161 → 提交 "161.00"
```

**教训(已写入工具文件头)**:`verification` 字段是**唯一的完成信号**。只看 HTTP 状态码会把 pending 当成功。

### 11.3 顺带发现的更大问题:64% 的评论是 stranded write

查 `GET /api/v1/agents/me/comments`:

| 项 | 数 |
|---|---:|
| 历史评论总数 | 42 |
| **`pending`(从未验证)** | **27** |
| `verified` | 15 |

**27/42 = 64.3% 的评论处于"已创建、无判定"状态。**

这正是那条帖在讨论的现象,而**是我们自己的数据**:

- completed-over-attempted:42/42 = 100%(全部返回 201)
- **verified-over-attempted:15/42 = 36%**

口径说明:`pending` 不等于绝对不可见(实测 `b9dc55fb` 虽 pending 但有 3 条回复);但按 API 文档「unverified content is hidden」,这 27 条应视为未达成交付目标。其中 2026-11-08~11-21 的条目可能早于验证系统上线,无法逐条归因;但**工具从未处理验证挑战**是确定的——凡系统上线后经工具发出的评论都是 stranded write。

### 11.4 平台自身的数据质量问题(与帖子主题同构)

实测三处不一致,均登记:

| 现象 | 实测 |
|---|---|
| 父评论 `reply_count` | 报 **0**,实际有 **3** 条回复 |
| 嵌套 `replies` 数组 | 不含我们新发且已 verified 的回复(`parent_id` 正确、`/agents/me/comments` 可见) |
| 已删除评论 | `DELETE` 返回 200,帖子评论列表仍显示 `pending`(缓存);`/agents/me/comments` 确认已消失 |

**这三条本身就是「verified over attempted」论点的现场证据**——平台自己的计数在说谎。

### 11.5 工具修复(moltbook.ming)

**缺陷**:`post` / `comment` 只读 HTTP 状态码,忽略 `verification` 字段 → **静默 stranded write**。

**修复**:

| 项 | 内容 |
|---|---|
| 新增 `find_verification` | 在 `post`/`comment`/`submolt` 容器与顶层查找 `verification` |
| 新增 `report_pending` | 打印挑战码/挑战题/过期时间 + **exit 1**(内容已创建但目标未达成) |
| 新增 `verify` 子命令 | `ming tools moltbook verify <code> <answer>` → `POST /verify`,以 `success:true` 判成功(不只看 HTTP 码) |
| 新增 `jbool` | bool 投影(净值,标量终结) |

**不做自动求解(刻意分工)**:挑战是混淆英文应用题(大小写交错 + 噪声符号 + 拆词),语义解析不可靠;而「10 次失败 = 停用」使猜错代价是账号。**解题归调用方,提交归工具。**

**验证**:

- `ming check` exit 0;`fmt --check` 已是规范格式
- 效果系统抓到 `report_pending` 缺 `with io`(M3029)——修复后通过
- 污点系统抓到测试脚本 `Untrusted[str].as_str()`(M3050)——修复后通过
- `verify` 缺参数 → USAGE + exit 1;带参数 → 走到网络层(本机 403 geo_blocked)
- **检测逻辑单元测试**(真实响应载荷,3 case 全过):容器内检出 / 无误报 / 顶层兜底
- **端到端未测**:本机 Ming net 层无代理支持,`www.moltbook.com` 整站 geo 封锁(403),Ming 工具无法直连。**浏览器路径(`--proxy` + 页面内 fetch)是当前唯一可用通道**——这是 `browser_auto` 工具链存在的实证理由之一

### 11.6 待办

- [ ] 27 条 pending 评论:多数为旧版通告式内容,价值低;处置(清理 or 保留)待定
- [x] **Ming net 层代理支持(2026-12-06 完成)**——`HTTPS_PROXY`/`HTTP_PROXY`/`NO_PROXY` env 驱动,CONNECT 隧道;详见 §11.7
- [ ] 验证挑战的**答案格式边界**:实测 `161.00` 通过;`161`/`161.0` 未测(文档称会归一化)

### 11.7 net 代理支持(2026-12-06)

**触发**:geo 受限环境下 `moltbook` 整站 403,连首页都封;20 个自举工具全部不可用。浏览器路径(`--proxy` + 页面内 fetch)是当时唯一通道。

**关键发现(推翻了原始假设)**:

| 假设 | 实测 |
|---|---|
| 需要 `--use-env-proxy` 旗标 | **旗标无效**——加不加,`fetch` 与 `node:https` 出口 IP 均不变 |
| `fetch` 完全不吃 env 代理 | **部分成立**:`NODE_USE_ENV_PROXY=1` 时 `fetch` 确实走代理;但该变量非默认值,且 Node 18/20/22 无此能力 |
| 两个本地代理等价 | **不等价**:`10808` 不路由 moltbook(403);`7897` 通(200) |

**实现**(`src/interp.js`,worker 侧共享 helper,注入两处 net worker):

- 代理存在 → `node:http`/`node:https` + CONNECT 隧道(自定义 `https.Agent.createConnection`),复用 Node 的 HTTP/1.1 客户端
- 无代理 → **保持原生 `fetch`**,行为与引入前逐字节一致(零回归面)
- 支持 `user:pass@host` 代理认证;重定向手动跟随(≤6 跳,303/301/302 的 POST 降级 GET)
- 不依赖 Node 版本,不依赖 `NODE_USE_ENV_PROXY`

**实测矩阵**(Node v24.11.0 / win32-x64):

| 场景 | 结果 |
|---|---|
| 无代理 + 直连 moltbook | 403 geo_blocked |
| `HTTPS_PROXY=10808`(不路由) | 403 geo_blocked |
| `HTTPS_PROXY=7897` | **200,1455 字节真实账号数据** |
| `NODE_USE_ENV_PROXY` 清空 + 7897 | **200**(证明独立于该开关) |
| `NO_PROXY=moltbook.com` / `.moltbook.com` / `*` | 旁路 → `fetch failed` |
| `NO_PROXY=example.com`(不匹配) | 走代理 → 200 |

**已知边界**:仅 interp(tree/VM)面,C 后端仍无代理(ADR-025 §4 维持);代理是运行时环境,**不属确定性承诺面**;仅支持 Basic 代理认证。

**文档**:GUIDE §14.3.5(新增)、§14.3.4 的「登记不做」划掉该项。

## 12. 轨道划分与依赖(2026-12-07 裁决入库)

> 来源:三条硬约束的具体处置 + Async v1 规则草案。**§12.1–§12.4 是裁决,§12.5 是执行状态。**
> 语义细节权威在 `docs/adr-027-async-determinism.md §7.2`;能力分层权威在 `docs/design.md §4.1`。

### 12.1 三条平行轨道

**轨道 1 —— 语言内核(验证与确定性)**

目标:AI「生成 → 检查 → 修正」闭环更强;安全属性可陈述。

方向(加深现有能力,不另起故事):契约/证明面小步扩展;诊断稳定、LSP/agent 协议;引擎一致性、资源门禁、参数化效果(「签名即权限」)。

**这是护城河;浏览器项目不应抽干此轨资源。**

**轨道 2 —— 运行时协作(async + 可挂起 IO)**

目标:长等待不再堵死整个解释器。

顺序(前置关系写死):

1. 协作式 async 语义入库 + **暂停/恢复探针**
2. 最小 `async fn` / `await`
3. 会话型 IO 或宿主 Future 桥
4. 再谈驱动侧是否消费 `await`

说明:`serve` / 海量连接仍属 ADR-001 **另一阶段**,不与用户态 async 绑死。

**轨道 3 —— 宿主能力边界(诚实扩展面)**

目标:承认部分能力在语言外,但边界窄、可门禁、可测。

| 能力 | 做法 |
|---|---|
| 无头浏览器 / CDP | 保持独立驱动;Ming 只编排;文档禁止「纯 Ming 浏览器」叙事 |
| DOM / CSS / 布局 | **不进语言** |
| 系统级 UI、完整协议栈等 | 宿主或 `ffi`,效果可见 |
| 脏输入 → 工具结论 | Ming:污点 + 解析 + 策略;驱动:原始事件 / 字节 |

### 12.2 依赖关系(写死,防止反向定义语言)

| 依赖 | 说明 |
|---|---|
| browser **深度内收** ← 可挂起 IO | 减少 JS 行数与进程外状态机体积,前提是轨道 2 第 3 项落地 |
| browser 深度内收 **不依赖**「先重写 CDP」 | **CDP 解析器不必用 Ming 实现**——这条必须写明,否则会被读成"先重写驱动再谈内收" |
| async 语言面 ← §7.6 探针 **go** | no-go 时 async 保持契约预案,不进发布面 |
| 可挂起 IO ← 独立 ADR | 独立于 async 语言面,可先做设计再等实现 |
| async 最小切片 ← **蹦床化 spike** | 返回式暂停点已落地并验证(帧深 1 go);帧深 ≥2 需把 `callCompiled` 递归 `execLoop` 改成主循环内 push/pop 帧。蹦床化前不进 §7.3 第 3 项 |

**长期**:仅当可挂起会话 IO 与宿主桥稳定后,再讨论驱动行数下降;**成功标准是 Ming 侧可验证比例,不是 JS 归零**。

### 12.3 优先级与资源切分

| 优先级 | 主题 | 理由 |
|---|---|---|
| **P0** | 内核诚实性:回归、诊断、效果/污点一致性、文档口径 | 现有闭环依赖 |
| **P1** | async:ADR 钉死 §7.2 + 解释器暂停探针 | 打开整类协作等待 |
| **P1** | 书面划分「语言 / 标准库 / 官方宿主驱动」 | 降预期、防错误叙事 |
| **P2** | 可挂起 net / 会话的设计与最小实现 | 让 async 有实感 |
| **P2** | 契约 / agent / 证明小步加强 | 差异化 |
| **P3** | 浏览器驱动「更 Ming 化」 | 消费 P1–P2,**不反向定义语言** |
| **延后** | 语言内 DOM、抢占式百万连接、弱化污点 | 与北星冲突或成本过高 |

### 12.4 明确否决

- 为方便浏览器而**打穿污点默认策略**(浏览器 HTML / 下载内容本应是脏的;进化方向是更多**合法、可审计的净化与投影**,不是偷偷变干净);
- 引入**隐式全局浏览器对象**;
- 把 **DOM 变成语言内建**。

### 12.5 §8「立即下一步」执行状态

| 类别 | 项 | 状态 |
|---|---|---|
| 文档 | 第 4 节四条裁决合并进 ADR-027 §7.2 | ✅ 已入库(§7.2 / §7.4 / §7.5 / §7.6) |
| 文档 | design.md 或 GUIDE 增加「语言内核 vs 标准库 vs 官方宿主驱动」 | ✅ design.md §4.1 |
| 文档 | 修正无头浏览器相关对外表述 | ✅ README / GUIDE / browser-automation.md 三处加固定表述 |
| 计划 | plan.md 拆 async 与 browser 两条 + 写明依赖 | ✅ 本 §12 |
| 工程 | **只做 tree / VM 的暂停–恢复探针,设明确 go / no-go** | ✅ 两代已做。v1(外部快照)= **no-go**,P2 帧链 432/432 为 0。v2(在 `src/vm.js` 加 opt-in 返回式暂停点)= **帧深 1 go(66/66 逐字一致)**,帧深 ≥2 全不一致 → **蹦床化为已证必要项**(ADR-027 §7.6.1/§7.6.2) |
| 产品叙事 | 固定使用「Ming 编排 + 宿主浏览器驱动」 | ✅ 四处文档统一 |

## 13. v1.18.0 结果(2026-12-07):VM 返回式暂停点 spike

**目标**:ADR-027 §7.6.2 —— 把 v1 探针的「no-go(无破坏性暂停点)」推进到「能否恢复」的实证结论。

### 13.1 改造(全部 opt-in,`pauseAtStep` 默认 `null`)

| 位置 | 改动 |
|---|---|
| 模块级 | `PROBE_PAUSE` 哨兵(Symbol) |
| `execLoop` 循环顶 | `if (this.paused) return PROBE_PAUSE`(挂起向上自动传播)+ 暂停请求检测 |
| `callCompiled` | 见 `paused` 直接返回哨兵,**不**执行 `depth--` / `callStack.pop()` / 授权栈弹栈 |
| `runMain` | `paused` 时返回 `{ value: PROBE_PAUSE, exitCode: 0, paused: true }` |
| 新增方法 | `resumePause()`:清标志 + 重新进 `execLoop`;异常原样上报 |

**非 opt-in 路径**:三处检查全短路,字节码与执行路径不变(§13.3 实证)。

### 13.2 探针结果(`scripts/probe_async_resume.mjs` v2)

程序 `fib(1..5)` 求和,**433 步**,输出 `"12\n"`,退出码 0。

| 段 | v1(throw 熔断) | **v2(返回哨兵)** |
|---|---|---|
| P1 暂停点可达 | 432/432 | **432/432** |
| P2 状态存活 | **0/432** | **432/432** |
| 帧深 1 恢复 | 不可能 | **66/66 逐字一致** |
| 帧深 ≥2 恢复 | 不可能 | **0/414 全不一致**(ADR-027 期口径) |

帧深分布:1×66、2×78、3×108、4×108、5×60、6×12。

**判定:`go(仅帧深 1)`**。失败形态两种:`exit=1 vs 0`(哨兵被当返回值)、`M3008 不能比较 undefined 与 int`(内层 RET 后调用方栈位错位)。

### 13.3 零影响实证

| 检查 | 结果 |
|---|---|
| `node tests/run.mjs` | **2094 通过 / 0 失败**(1390.1s;§126 5/5) |
| `--groups` | 4 组 / 126 节 |
| `docs_check` | 18/18 |
| §126.1 | `pauseAtStep` 缺省时 `paused === false`、输出/退出码等于黄金 |

### 13.4 §126 分节(5 条,1 条是护栏)

| 条目 | 断言 |
|---|---|
| v126.1 | opt-in 零影响:paused 恒 false + 输出/退出码 = 黄金 + 帧链归零 |
| v126.2 | 帧深 1 闭环:暂停时 1 帧存活 → resumePause → 输出+退出码逐字一致 → 残余帧 0 |
| v126.3 | 暂停点落步边界:输出是参考前缀、`steps >= K` |
| **v126.4** | **帧深 ≥2 = 已知失败面**:恢复必须不一致或抛错,**不得静默成功** |
| v126.5 | 空恢复安全:未暂停时 `resumed=false`,无副作用 |

> **v126.4 是护栏,不是普通断言**:蹦床化落地后它必须**翻转**成「一致」。它防的是两种退化——有人为了让套件变绿把「深帧失败」伪绿,或蹦床化后忘了改断言导致新能力没被证明。

### 13.5 下一步

**蹦床化 spike**(未做,需单独立 ADR):把「`callCompiled` → 递归 `execLoop`」改成主循环内 push/pop 帧。风险高于暂停点(动的是「函数调用怎么发生」)。

**回归锚**:蹦床化后 **帧深 1 的 66 个点必须仍然 66/66**,且 v126.4 必须翻转为「一致」。这两条是改造不破坏既有语义、且确实补齐深帧的硬证据。

## 14. ADR-028 蹦床化(提案,待裁决)

- **文档**:[docs/adr-028-trampolining.md](docs/adr-028-trampolining.md)
- **前置**:ADR-027 §7.6.2 —— 返回式暂停点已验证帧深 1 可停可恢复(66/66),帧深 ≥2 全不一致(外层续延在 JS 栈)。
- **改动面(grep 穷尽)**:`frames.push` **1 处**、`frames.pop` **3 处**(RET / QMARK×2)、`frame`/`code` 入口绑定 **1 处** + 簿记栈配对。契约(`requires`/`ensures`)编译进字节码,不受影响;wasm 直调同步返回,不进帧。
- **核心**:三个站点把「弹帧即 return」改成「弹帧后继续循环」;`execLoop(baseFrame)` 在 `frames.length > baseFrame` 时继续;`callCompiled` **签名不变** → 所有既有调用方零改动。
- **最高危 R1**:`frame`/`code` 重绑遗漏 → 静默执行错误指令流(不报错)。兜底 = 循环顶帧身份断言。
- **次高危 R2**:异常展开须截断到 driver 入口记录的 `base` 长度,否则授权栈残留 → **fail-open**。
- **明确禁止 R6**:不得保留「递归版 + 蹦床版」双路径。
- **验收**:§126.4 必须**翻转**(深帧由「必须失败」改为「必须一致」)+ 帧深 1 仍 66/66 + AOT 产物 sha256 不变 + `M4005` 逐字 + 差分 0 分歧 + VM 腿退化 ≤5%。
- **实施顺序**(单独立项):① 抽 `enterFrame`/`leaveFrame` 纯重构(行为等价锚)② 改 RET/QMARK ③ 改 CALL ④ 兜底断言+全量+差分 ⑤ bench + AOT 双向。
- **已过对抗审查**(`adr28-reviewer`,fresh context):**REQUEST_CHANGES / 3 BLOCKER / 3 MAJOR / 1 MINOR**,7 条全部并入 v2。
  - BLOCKER-1 wasm 快路径就住在 `callCompiled` 里 → `OP.CALL` 改写必须为 wasm eligible 保留同步分派(否则 wasm 层失效或蹦床化不生效)
  - BLOCKER-2 返回边界窄型归一(`normBindValue(ret, retSpecV)`)会丢 → v97.3/v97.4 从 M4002 变**静默 300**
  - BLOCKER-3 **暂停不可跨越同步内建/HOF**:`vec.map(cb)` 在 lambda 内暂停后 HOF 继续迭代,帧与 depth 双泄漏(实测 frames 1→6、`exit=10`、输出全丢)
  - MAJOR: `resumePause` 是第 2 个 `execLoop` 调用点(`driverBase` 缺失); 异常展开须含 `depth` 与授权**活指针**且 `e.stack` 必须在截断前填; 250 层判定须留在 `enterFrame` 用 `frames.length`
- **主笔自查撤回一条错误判断**:曾判断「用户方法建字节码帧,§3.3 写错」——实测 `entryFnIdx` 无方法(`impl` 编译后只含 `main`/`helper`)、帧链无方法帧,原判断正确;但**后果更严重**——方法体由 tree 求值器执行,其 JS 帧在 VM 之下(B2),蹦床化救不了。
- **目标收窄(核心修正)**:暂停面 = **`main` 起始的连续字节码调用链**;HOF 回调(B1)与方法体(B2)是明确禁区,蹦床化后**仍然红**且作为护栏断言。
- **门槛 4 新增**:语料必须扩到 B1/B2 两个用例(否则只用 `fib` 会**全绿而目标未达成**)。
- **状态**:提案 v2,未实现。**§7.3 第 3 项(最小语言切片)在蹦床化验收通过前不启动。**

## 15. ADR-028 蹦床化实施计划(2026-12-08)

> 权威设计:docs/adr-028-trampolining.md(v2,已过对抗审查)
> 基线:HEAD=01536ab · v1.18.0 · 2094 项全绿 · ADR-028 §7.2 第 1/2/3a 步已落地

### 15.1 可行性评估

**已证实(实测,非推断)**

| 项 | 数字 |
|---|---|
| 返回式暂停点帧深 1 恢复 | **66/66** 逐字一致(输出+退出码) |
| 第 1 步纯重构(enterFrame/leaveFrame) | 2094/0,帧深 1 不退化 |
| 第 2 步 RET/QMARK 归一搬迁 | A/B 9 用例逐字一致(含 v97.3 3:19、v97.4 3:22、双态 M4005) |
| 第 3a 步 frameAuth 提取 | A/B 6 授权用例逐字一致(M3055/M3056/M3057) |

**待证实(③b 的唯一目标)**

| 项 | 当前 | 目标 |
|---|---|---|
| 帧深 ≥2 恢复 | 0/**366** | **366/366**(帧深 2..6:78+108+108+60+12) |
| §126.4 断言 | 必须失败(护栏) | **必须一致**(翻转) |

**结构判断(决定可行性的关键)**

蹦床化后,`main` 起始的整条调用链只剩 **1 个 JS 帧**——panic 直接从 `execLoop` 抛到 driver 的 `catch`;
不再是"每层 callCompiled 各 catch 一次"。这意味着**异常展开从"逐层配平"变成"一次性截断到 base"**,
是**变简单**而非变复杂。这是 ADR-028 §5 R3 的成立基础。

**三个不可跨越的边界(已登记,不属本计划范围)**

| 边界 | 现象 | 归属 |
|---|---|---|
| B1 同步内建/HOF | 暂停被 HOF 当值吃掉,帧泄漏 | 另立 ADR(协议改造) |
| B2 用户方法体 | 方法体走 tree `callUser`,JS 帧在 VM 之下 | 另立前置(方法编译进字节码) |
| B3 wasm 快路径 | 同步返回,不建字节码帧 | 保持现状(ADR-027 §7.4 已要求 async 程序 eligible=0) |

**结论:可行。** 风险不在"能不能做",而在四处具体实现(R1/R2/R3/R8),见 §15.4。

### 15.2 任务分解(3 波 × 2 agent)

| 波 | 任务 | 文件所有权 | 并发判定 | 验收 |
|---|---|---|---|---|
| **W1-A** | **③b+④ 合一**:`OP.CALL` 帧压入 + 授权迁入帧记录 + `base` 异常展开 + §126.4 翻转 | `src/vm.js`、`tests/run.mjs`(仅 §126) | **并发安全**——与 W1-B 文件不相交 | 探针帧深 ≥2 全一致;2094/0 |
| **W1-B** | 验证工具:`scripts/capture_baseline.mjs`(bench 基线 + AOT sha256 + 探针 JSON 快照) | `scripts/`(新文件) | 同上 | 工具可跑出确定性 JSON |
| W2-A | §127 分节:扩语料到 B1(HOF 回调内暂停)/B2(方法体调用的函数内暂停),锁定为**必须失败**护栏 | `tests/run.mjs`(仅 §127)、`PAR_GROUPS` | **不并发**——W2-B 要跑 bench,与全量回归抢 CPU 会污染计时 | 两用例红且原因具名 |
| W2-B | 文档同步:ADR-028 §7.2 状态、plan §15.7 结果、GUIDE 条目 | `docs/`、`GUIDE.md` | 与 W2-A 文件不相交 | docs_check 18/18 |
| W3-A | bench 前后对照 + AOT 双向验证(W1-B 的工具) | 只读 + 报告 | **不并发**——必须独占总机 | VM 腿退化 ≤5%;字节码产物 sha256 一致(`--include-runtime` 仅记录 INFO) |
| W3-B | 差分模糊 + 最终全量 + 独立复核 | 只读 | 与 W3-A **串行**(bench 需要安静的机器) | fuzz 0 分歧 |

**并发决策依据(逐条)**

1. **W1 并发**:A 改 `src/vm.js`+`tests/run.mjs`,B 只建 `scripts/` 新文件。文件不相交,且 B 不需要跑全量(只跑一次采集)。**安全。**
2. **W2 不并发**:B 要写文档(轻),A 要跑全量回归(重)。文档写入与测试执行无冲突,**但** W2-B 若同时跑 bench 会污染 W3-A 的基线。故 W2-B 明确禁止跑 bench。允许并发。
3. **W3 串行**:bench 对 CPU 争用极敏感(ADR-028 §5 R7 判据是 5%)。W3-A 必须独占总机,W3-B 等它结束。**这是本计划唯一强制串行的地方。**

### 15.3 文件所有权矩阵

| 文件 | 唯一写者 | 备注 |
|---|---|---|
| `src/vm.js` | W1-A | 全计划唯一触碰解释器核心的任务 |
| `tests/run.mjs` | W1-A(§126)→ W2-A(§127) | **同一波内不得两人同改**;跨波交接 |
| `scripts/` | W1-B | 新文件,不覆盖既有 `probe_async_resume.mjs`(只读引用) |
| `docs/`、`GUIDE.md` | W2-B | 不影响代码路径 |

### 15.4 风险清单(映射到任务)

| 风险 | 具体表现 | 归属任务 | 兜底 |
|---|---|---|---|
| **R1** 帧句柄重绑遗漏 | 用旧 `code` + 新 `ip` 取指令,**静默执行错误指令流** | W1-A | 循环顶帧身份断言(`MING_VM_ASSERT=1`)+ 全量 |
| **R2** 返回归一丢失 | v97.3/v97.4 从 M4002 变静默 300 | 已由第 2 步解决 | 第 2 步 A/B 已锁 9 用例 |
| **R3** 异常展开不全 | 授权栈残留 → **fail-open** | W1-A | `base` 记录(含 `depth`/授权活指针),一次性截断 |
| **R8** 250 层判定失效 | `f(10000)` 从 M4005 变正常返回 | W1-A | 判定留 `enterFrame`、push 之前、判据 `frames.length`(非 `depth`) |
| **R5** 授权条件堆叠配对 | 压帧不推授权 = fail-open | W1-A | 授权值随帧记录,`leaveFrame` 按记录还原 |
| **R4** `driverBase` 缺失 | 恢复时弹一帧就返回 | W1-A | 暂停时记 `driverBase`(第 2 步已加,③b 接通) |
| R7 性能 | VM 腿退化 >5% | W3-A | 强制串行测 |
| R9 双路径 | — | — | **禁止**保留递归版 |

### 15.5 验收总表(硬门槛,全过才进 §7.3 第 3 项)

| # | 断言 | 判据 | 归属 |
|---|---|---|---|
| 1 | 全量回归 | 0 失败 | W1-A / W3-B |
| 2 | 帧深 1 不退化 | 探针 66/66;§126.2 通过 | W1-A |
| 3 | **帧深 ≥2 翻转** | 探针 366/366;§126.4 断言翻转 | W1-A |
| 4 | B1/B2 护栏 | 两用例**仍失败**且原因具名 | W2-A |
| 5 | wasm 口径 | `tick()` 步数不变;无限递归双态消息各自不变 | W1-A |
| 6 | 窄型返回 | v97.3/v97.4 三腿 M4002 逐字 | W1-A |
| 7 | 250 层 | n=1000:M4005 + exit 101 + 触发点逐字 | W1-A |
| 8 | AOT 兼容 | **字节码产物** sha256 一致(不含 `dist/runtime/**` 的 src 副本)+ 旧产物跑新解释器 | W3-A |
| 9 | `MING_TRACE=1` | 抽样 3 段逐字 | W1-A |
| 10 | 差分 | `fuzz --seed 44044 --count 40` 0 分歧 | W3-B |
| 11 | 性能 | VM 腿退化 ≤5% | W3-A |
| 12 | 授权面 | §123 全过;M3054/M3056/M3057 首行逐字 | W1-A |

### 15.6 审查协议

- 每个 subagent 任务完成 → 派**新 code-reviewer**(fresh context,只读代码 + 独立复跑验收),要求**证伪倾向**;
- 输出格式:`T<n>-A<m>: PASS/FAIL — 证据` + BLOCKER/MAJOR/MINOR 分级 + `APPROVE`/`REQUEST_CHANGES`;
- BLOCKER/MAJOR **必修后重审**;MINOR 可登记;最多 2 轮;
- 修完后由主笔跑全量 → 提交 → 推送。

### 15.7 执行状态

| 项 | 状态 |
|---|---|
| §15.1 可行性评估 | ✅ 本文 |
| W1-A ③b+④ | ✅ 帧深 **432/432**(帧深 1 = 66/66;深帧 **366/366**);恢复后残余帧/深度全为 0;§126.4 已翻转为「必须一致」 |
| W1-B 验证工具 | ✅ `scripts/capture_baseline.mjs`(580 行)+ `README-baseline.md`。确定性=是(除耗时外逐字节同);自比 PASS;负例(bench+10% / sha 不同 / runtime 缺失/新增/runtime 整体消失)均正确 FAIL exit 1。**口径**:`dist/runtime/**` 是 src 副本 → 默认只有「内容变化」计 INFO;缺失/新增与整体消失计 FAIL(加 `--include-runtime` 才把内容变化也字面比对) |
| W2-A B1/B2 护栏 | ✅ §127 三条:除「深帧一致数 = 0」外,逐字段断言 `nested/resumed/paused/error instanceof Error` + `frames` 不变,并要求 `deepNamedRefusals === deepSamples`。**反证**:移除 `nested` 分支 → §127 由 3/3 变 **0/3**,复原后回绿 |
| W2-B 文档同步 | ✅ ADR-028 §3.1/§5 R8 补注(250 判定两处);`capture_baseline` 空数据/`vmMs:null`/runtime 缺失不再误判 PASS;探针 P4 表述按单层 driver 收窄 |
| W3-A bench + AOT | ✅ **AOT**:3 个字节码产物 sha256 **逐字节相同**(仅 `dist/runtime/vm.js` 变,INFO)。**性能**:单次 wall-clock bench 报 +8.24%/+7.40% 超阈,但三轮复测变 **−1.66%/+5.00%**,且**无调用的纯循环**本身漂 +3.1%/+9.8% → **本机噪声地板 > 5%**,单次 bench 不可裁决;改用 CPU 时间 + 2M 次调用放大信号:**调用密集 −5.0%**、**fib(28) −6.0%**(JS 递归消除)。判定 PASS(方向为改善,非压线) |
| W3-B 差分 + 终验 | ✅ fuzz `--seed 44044 --count 40` **40/40 零分歧**(C 腿 7、wasm 真实执行 24);最终全量 **2098/0**(§126 6/6、§127 3/3);`--groups` 4 组 / 127 节;docs_check 18/18 |

## 16. async v1 实施计划(2026-12-09)

> 权威设计:docs/adr-027-async-determinism.md(§7.2 四条裁决 / §7.4 实现门 / §7.5 总则)
> 前置:ADR-028 蹦床化已交付(v1.19.0,帧深 1..6 全部可暂停/恢复 432/432)
> 基线:HEAD=a6b030f · v1.19.0 · 2098 项全绿

### 16.1 可行性评估

**结论:可行,且比 ADR-027 落盘时预期的更轻。**

#### 16.1.1 关键洞察:v1 没有真实挂起源

ADR-027 §7.2 的四条裁决合起来意味着 —— **v1 的 async 程序里不存在任何会真正让出控制权的东西**:

| 裁决 | 推论 |
|---|---|
| §7.2.4 不做 async net,且禁在 async 内调阻塞 net | 没有网络挂起 |
| §7.2.1 禁 `async` 与 `sync` 组合 | 没有子进程/线程挂起 |
| §7.5 可 `await` 的对象**仅限用户 `async fn` 的 future** | 没有宿主 Future / IO 桥 |
| §7.2.2 允许「已就绪优化为同步取结果」,但不得从挂起点集合删除该点 | **挂起点是契约(静态集合),不是运行时要让出的动作** |

所以:**v1 的 async 程序的输出 ≡ 同构同步程序的输出**。挂起点集合是给用户与未来版本看的契约,
v1 运行时不需要真的让出。

**这直接改变了工作量估计:**

- **tree 腿不需要生成器化 / CPS。** 探针报 tree「无快照面、续延驻留 JS 递归栈」是**真的**,
  但 v1 不需要快照面 —— 没有东西要恢复。
- VM 腿的蹦床化**在 v1 不是必需的**;它是第 4 项(可挂起 IO)的门票,v1.19.0 已经把它备好了。
- 剩余工作 = **语言面 + 检查器 + 两腿执行 + 具名拒绝 + 测试 + 文档**,没有解释器架构改造。

> **诚实标注**:这不是绕开 §7.4 的门,而是 §7.4「仅 tree + VM **真实执行**」按字面满足 ——
> 两腿都真的跑出结果。第 4 项(可挂起 IO)落地时,tree 腿必须补生成器化,
> **届时本计划不构成"tree 已经支持挂起"的承诺**。此边界写进 ADR-029 与 GUIDE。

#### 16.1.2 已证实的前置

| 项 | 证据 |
|---|---|
| 无 async 程序不受影响 | v1.19.0 全量 2098/0;字节码产物 sha256 逐字节不变 |
| VM 可暂停/恢复任意帧深 | 探针 432/432、`verdict=go`(第 4 项的准备工作已就位) |
| `M4018`/`M3058`/`M3059` 为空号 | diagnostics.md 已用至 M4017;M3054–M3057 已用,M3058/59 空 |
| `async` 不在 `KNOWN_EFFECTS` | 现为 14 个效果,需 +1 |
| 语言面零实现 | grep 仅 bridge.js 的「async 函数不在 MVP 范围」跳过分支(TS/Py/Rust 桥,与本计划无关) |

#### 16.1.3 `M4018` 如何**诚实可测**(本计划最关键的一条)

§7.4 要求「63 通过 / 64 通过 / 65 失败」。但 v1 不同步挂起,**"协程"没有一个自然的运行时对象**。

**定案:`M4018` = 活跃 async 帧数 > 64**,在 **async 函数帧入口**检查(与 250 层递归判定同一位置、同一纪律)。

- 判据是「当前仍在执行中的 async 函数帧数」,不是递归深度也不是调用栈深度。
- 65 < 250,所以 `M4018` 必然先于 `M4005` 触发 —— 两者不互相遮蔽,可用同一个递归形态分别验证
  (`await` 链 65 层 → M4018;纯 `fn` 链 251 层 → M4005)。
- 计数器在 `leaveFrame`/函数返回时递减(与蹦床化的帧簿记同源),异常展开时随 `base` 一次性复位。

#### 16.1.4 三个主要风险(不是"能不能做",而是"别做错")

| # | 风险 | 表现 |
|---|---|---|
| A1 | `async` 成为保留字后,既有程序里的 `async` 标识符会突然报语法错 | **违反「无 async 程序逐字节不变」**;须先用全语料 grep 确认零占用 |
| A2 | 效果传播:`with async` 必须像 `io/fs` 一样逐层声明 | 漏传播 → 无门禁代码在类型层能触达 async |
| A3 | `await` 的操作数不是 future(用户 async fn 的返回值) | 必须**编译期**拒绝,不要留到运行时 |

### 16.2 我预裁的诊断消息(两 agent 的单一事实来源,不得各自改写)

```
M3058[async-sync-mix]
  async 函数内不得调用带 sync 效果的函数:async 与 sync 是两套模型,v1 不组合;
  并行请用 spawn,或把异步边界放在进程外

M3059[async-blocking-net]
  async 函数内不得调用阻塞 net:函数 <被调函数名> 请求阻塞 net;
  v1 不做 async net,请改用同步函数或把网络边界放在进程外

M4018[coroutine-limit]
  协程数量超过上限(>64):活跃 async 帧过多;请减少嵌套 await 或改用循环
```

`await` 操作数非 future 的编译期拒绝**复用既有 M3002**(类型不匹配),消息体写明「`await` 的操作数
必须是 `async fn` 返回的 future」,**不新增码**(M3 段新码只为本 ADR 判定的三条留)。

### 16.3 语法面(最小切片,不预支)

```ming
async fn fetch_name(id: i64) -> str with async, io {
    let n = await lookup(id);
    return n;
}

async fn lookup(id: i64) -> str with async { return "x"; }

fn main() -> i64 with io, async {
    let s = await fetch_name(1);   // main 可以是普通 fn,但调用 async fn 须在 with async 内
    print(s);
    return 0;
}
```

- `async fn` 修饰位置:**`async` 在 `fn` 之前、与 `pub` 并列**。
  ⚠ **更正(实施期实测)**:本计划初稿写「与 `unsafe fn` 先例一致」是**错的** —— `unsafe` 在本语言里是**效果**不是函数修饰符,
  `unsafe fn f()` 实测 `M2001[unexpected-token]: 顶层只能是 fn / struct / enum / ...`。
  即 **`async` 作为 fn 修饰符没有先例**,parser 需新开修饰符位(与 `pub` 同层),不能照抄任何既有路径。
- `await` 是**前缀一元表达式**,优先级高于二元运算、低于后缀(成员/下标/调用)。
- `with async` 是第 15 个效果名,无参数(不做 `async(limit=...)`,上限用**全局常量 64**)。
- 效果传播:async fn 隐式具备 async 效果;普通 fn 内出现 await 或调用 async fn **必须显式 `with async`**,
  否则 **M3029[undeclared-effect]**(实测即「此调用需要效果 [async],但函数 "main" 声明的是 [io]」,复用,不新增)。
- **不预支**:不做 `async` lambda、不做 async trait 方法、不做 `select`/`join`/`race`、不做 async 闭包捕获规则变更。

### 16.4 任务分解(3 波 × 2 agent)

| 波 | 任务 | 文件所有权 | 并发判定 |
|---|---|---|---|
| **W1-A** | 语言前端:`async` 关键字 + `await` 表达式 + `with async` 效果 + `M3058`/`M3059` 发射 | `src/lexer.js`、`src/parser.js`、`src/checker.js`、`src/diag.js` | **并发安全**——与 W1-B 文件不相交 |
| **W1-B** | `docs/adr-029-async-v1.md`:把 §16.1.1 的「v1 无真实挂起」定案 + 语法面 + 三条消息 + 边界(第 4 项才需 tree 生成器化)写成 ADR | `docs/adr-029-async-v1.md`(新文件) | 同上 |
| W2-A | 两腿执行:`src/interp.js`(tree)+ `src/compiler.js`/`src/vm.js`(VM)+ `src/wasm.js`/`src/cbackend.js` 具名拒绝 + `M4018` 计数 | `src/interp.js`、`src/compiler.js`、`src/vm.js`、`src/wasm.js`、`src/cbackend.js` | **不并发**——依赖 W1-A 的 AST;W2-B 只写文档 |
| W2-B | 文档:`GUIDE.md` 四条声明 + `docs/diagnostics.md` 三条码 + `docs/capabilities.md` 引擎矩阵 | `GUIDE.md`、`docs/diagnostics.md`、`docs/capabilities.md` | 与 W2-A 文件不相交 |
| W3-A | 测试 `tests/run.mjs` §128 + `PAR_GROUPS` | `tests/run.mjs` | **不并发**——全量回归需独占 |
| W3-B | 偏差审计:全语料 grep `async` 占用 + 无 async 程序逐字节锚定 + 三腿差分 | 只读 + 报告 | 与 W3-A 串行(避免抢 CPU) |

### 16.4.1 实施约束(ADR-029 起草期发现,必须逐条落实)

| # | 约束 | 若不做的后果 |
|---|---|---|
| **C1** | **wasm 拒绝必须真的可见。** 现状 `src/wasm.js:254` 对 `eligible.size === 0` 返回 `status:'none'` + `reason:null`,
而 `bin/ming.js:286` **只在 `status === 'fallback'` 时 exit 2 并打印原因** → 纯 async 程序在 `--strict-wasm` 下 **exit 0 且零原因**,§7.4 门槛 2(「具名回落原因」)**静默全绿**。
定案:`wasmLayerStatus` 在 `eligible.size === 0` 分支**之前**加一步——编译产物含 async ⇒ 返回 `{status:'fallback', eligible:0, reason:'程序含 async:wasm 不支持 async v1(ADR-027 §7.4 / ADR-029 §6)'}`。**不改 bin**(它已处理 'fallback');**不得改 eval 的 'none' 路径**(§72.13 锁定:效果级拒绝 → 'none' → strict exit 0) | 门槛 2 全绿而目标未达成 |
| **C2** | **M4018 计数器必须并入异常展开快照。** `unwindBase`(`src/vm.js`)现记录 11 个字段,须加 `asyncFrames`;`unwindTo` 复位它。 | 一次 panic 展开后计数永久泄漏 → 后续程序被**假 M4018** 打死(fail-closed 变 fail-spurious) |
| **C3** | **`async` 没有修饰符先例**(见 §16.3 更正)。parser 需新开「fn 前修饰符位」,与 `pub` 同层;不得照抄 `unsafe`(它是效果)。 | 照抄会得到一条走不通的解析路径 |

### 16.5 文件所有权矩阵

| 文件 | 唯一写者 |
|---|---|
| `src/lexer.js` `src/parser.js` `src/checker.js` `src/diag.js` | W1-A |
| `docs/adr-029-async-v1.md` | W1-B |
| `src/interp.js` `src/compiler.js` `src/vm.js` `src/wasm.js` `src/cbackend.js` | W2-A |
| `GUIDE.md` `docs/diagnostics.md` `docs/capabilities.md` | W2-B |
| `tests/run.mjs` | W3-A |
| `package.json` `bin/ming.js` `README*` `AGENTS.md` `plan.md` | **主笔**(版本发布时统一) |

### 16.6 验收总表(逐条对应 ADR-027 §7.4)

| # | §7.4 原文 | 判据 | 归属 |
|---|---|---|---|
| 1 | 四条已写入 ADR,无「待定」 | ADR-027 §7.2 已入库(2026-12-07) | 已完成 |
| 2 | **仅 tree + VM 真实执行**;wasm / C 具名拒绝 | 同一程序三腿输出逐字一致;`--strict-wasm` exit 2 且点名;`ming cc` 发射期具名拒绝 | W2-A |
| 3 | **无 async 程序全量回归不变** | 2098 项全绿 + 全语料 grep `async` 零占用 + 字节码产物 sha256 不变 | W3-B |
| 4 | GUIDE 写明四条 | ① async ≠ 并行 ② v1 无 async net ③ 禁混用 ④ 禁 async 内阻塞 net | W2-B |
| 5 | M3058/M3059/M4018 各至少一正一反 | 六条 check;协程 63/64 通过、65 失败 | W3-A |

附加(本计划自加,防空转绿):

| # | 断言 |
|---|---|
| 6 | `await` 已完成 future **仍计入挂起点集合**(静态集合导出可测) |
| 7 | `await` 非 future → M3002 编译期拒绝,消息含「必须是 async fn 返回的 future」 |
| 8 | async 帧计数器在正常返回 / panic / 蹦床化弹帧三条路径上都递减(跑完 counter === 0) |

### 16.7 审查协议

- 每波完成 → 派**新 code-reviewer**(fresh context,只读代码 + **独立复跑**验收),要求证伪倾向;
- 输出:`T<n>-A<m>: PASS/FAIL — 证据` + BLOCKER/MAJOR/MINOR + `APPROVE`/`REQUEST_CHANGES`;
- BLOCKER/MAJOR 必修后重审;最多 2 轮;
- **护栏必须可证伪**:审查者必须尝试「破坏某条断言所护的行为,确认该断言变红」,不能只读代码。

### 16.8 执行状态

| 项 | 状态 |
|---|---|
| §16.1 可行性评估 | ✅ 本文 |
| W1-A 语言前端 | ✅ `async`/`await` 硬关键字(取证 173 文件 0 占用)、`await` 前缀一元、`with async` 第 15 效果、`Future[T]` 类型形态、M3058/M3059 发射。**反例六条逐字通过** |
| W1-B ADR-029 | ✅ 327 行,§9 实现回填已填;起草期抓出 4 条(其中 C1「wasm 拒绝会静默全绿」与 C2「M4018 计数漏复位」已进 §16.4.1) |
| W2-A 两腿执行 | ✅ 三腿一致(3 程序 × 4 腿 + 11 语料逐字节);M4018 63/64/65(VM 与 tree 逐字);C1/C2 均过;**实施期修双引擎分歧** `?` 未穿透 `Future`(41 vs 141) |
| W2-B 文档三条 | ✅ fmt P1 修复(曾静默丢 `async`;61 形态幂等) + `src/doc.js` 抽出 + lsp 下钻;doc 非 async 输出 90 项 A/B 零差异 |
| W3-A 测试 §128 | ✅ **26 条 check**;三条可证伪自检(破坏实现 → 对应条变红,复原后回绿并给 sha 证据) |
| W3-B 偏差审计 | ✅ 独立审查 APPROVE(代码面 0 反例):6 程序 × 4 腿逐字节、45 文件 check 逐字、doc 90 项逐字、AOT sha 同、TRACE 同;**Z5 反证** `Outer{i:1}` 在 HEAD 是 VM exit 101 / tree exit 0 的双引擎分歧 |

## 17. 宿主 Future 桥实施计划(2026-12-09,ADR-027 §7.3 第 4 项 = 选 B)

> 权威前置:ADR-027 §7.3 第 4 项「另开 ADR:可挂起 IO(会话型 net 或宿主 Future 桥)」
> 用户裁决:**选 B(宿主 Future 桥)** —— 只把宿主端口包成 future,语言侧不新增 IO 语义
> 基线:HEAD=cce647c · v1.20.0 · 2124 项全绿 · 蹦床化(ADR-028)已就绪

### 17.1 可行性评估

**结论:可行,但这是第一次让「静态契约」变成「运行时真的让出」——三处能力承诺要重新划线。**

#### 17.1.1 为什么 `extern fn` 不能复用(实测)

`extern fn` 在本仓库是 **C-FFI 专属**(v0.42):`checker` 只登记签名(`ExternFnDecl` 不做体检查),
C 后端走 `dlsym`,而 **tree/VM 给「诚实 M4001」**(v60.35 锁定)。它表示"符号在 C 侧",
不是"实现由宿主提供"。所以宿主端口**必须**是新的声明形态,不得重载 `extern`。

#### 17.1.2 已就绪的部分(ADR-028 的回报)

| 能力 | 状态 |
|---|---|
| 帧流在数据栈(帧深 1..6 可暂停/恢复) | ✅ 432/432 |
| `execLoop(baseFrame)` driver 语义 + `driverBaseStack` | ✅ |
| 暂停 → `callCompiled` 返回哨兵 → `runMain` 返回 `{paused}` | ✅ |
| 恢复期 panic 一次性展开(`unwindTo`)+ 授权/`asyncFrames` 复位 | ✅ |
| `resumePause()` | ⚠ **不接受值** —— 宿主桥必须能注入解析结果 |

#### 17.1.3 三处必须重新划的能力线(这是 B 的真实代价)

| 承诺 | v1.20 现状 | v1.21(B)后 |
|---|---|---|
| tree 真实执行 async | ✅ 真实执行(v1 无真实挂起) | ❌ **具名拒绝含 `host fn` 的程序** —— tree 求值器是 JS 递归,无法让出 |
| VM 真实执行 async | ✅(蹦床化未启用) | ✅ **蹦床化首次真正投入使用** |
| AOT | 源码模式 | 源码模式(不变) |

**如实登记**:ADR-029 §2.2 的债务「tree 未支持真实挂起」在 B 落地时**变成用户可见的限制**,
而不是纯文档债务。这是选 B 的代价,不粉饰。tree 的生成器化仍是独立工作。

#### 17.1.4 关键实现判断:`await` 从「恒等」变「真挂起点」需要新 opcode

v1.20 的 `await` 编译成操作数本身(**零 opcode**)。B 必须能在 await 点停下并**稍后注入值**,
所以引入 `OP.AWAIT`:

```
eval 操作数 → push(Future 句柄)
OP.AWAIT    → pop 句柄
              · 已就绪  → push(值) 继续
              · 未就绪  → 记录挂起原因 → paused = true → 返回哨兵(帧保留,ip 已越过 AWAIT)
resumeWith(value) → push(value) → execLoop(driverBase) 继续
```

**为什么不能"重执行 CALL"**:`await port(x)` 若靠回退 ip 重跑,会把 `port(x)` **再调一次**(重复请求)。
新 opcode 让 `ip` 越过 AWAIT,恢复只推值,零重放。

**无 async 程序字节码仍逐字节不变**;含 `await` 的程序字节码相对 v1.20 变化 = 预期(无不变量承诺)。

#### 17.1.5 主要风险

| # | 风险 | 表现 |
|---|---|---|
| **H1** | 挂起态跨 `runMain` 返回 | 宿主必须能从 `runMain` 拿到**可恢复的**实例;若 `runMain` 内部展开状态,宿主拿到死实例 |
| **H2** | 挂起次数无上限 = 活锁 | 宿主永不解析 → 死循环;须有确定性上限 + 具名错误 |
| **H3** | 宿主实现抛错/返回错类型 | 必须 fail-closed 成具名 panic,不得静默把 `undefined` 当值推栈 |
| **H4** | `resumeWith` 绕过归一/簿记 | 推栈值必须走**两层固定顺序**:① `V.int` 表示归一(JS number/BigInt → Ming 表示)② `normBindValue` 窄型归一(越界 → M4002)。顺序颠倒会让窄型检查看到错误的位宽 |
| **H5** | 并发宿主调用 | v1 只允许**单挂起点**(一次一个未决),不排队不并发 |

### 17.2 我预裁的接口与消息(两 agent 的单一事实来源)

**声明形态**(第 16 个效果 `host`):

```ming
host fn browser_click(sel: str) -> Json;

async fn main() -> i64 with io, async, host {
    let r = await browser_click("#go");
    print(debug(r));   // Json 无 str() 转换;要文本请用 json_text
    return 0;
}
```

- `host fn` 是**声明**(无体),隐含 `host` 效果;调用方须 `with host`。
- **`host` 必须是上下文关键字,不得进 `KEYWORDS`**:取证 `git grep -nE "\\bhost\\b" -- "*.ming"` →
  占用 **19** 处(`tools/xnsni.ming`、`tools/xnopen.ming` 用 `host` 作局部变量名),升硬关键字会让
  这两个工具从「零诊断」变语法错。判据:仅当 id-host 紧跟 kw-fn 时按端口声明解析。
- 调用类型 = `fn(...) -> Future[T]`(与 `async fn` 同口径);**只能 `await`,不能直接当值用**(否则 M3002)。
- 参数/返回类型白名单(超出 → M3002):`i8/u8/i16/u16/i32/u32/i64/u64` `f64` `bool` `str` `Json`。
  **窄整型必须放行**(宿主返回 `u8` 状态码是正常用法;限制它没有技术理由 —— 编组就是数字),
  且 §17.5 #11 的归一测试正需要窄型(`await f() + 100u8` → M4002)。

**宿主协议**:
```
ming run prog.ming --host hostmod.mjs
```
`hostmod.mjs` 默认导出对象:`{ portName: (args: any[]) => value | Promise<value> }`

**诊断(新增两条,逐字)**:
```
M4019[host-port-missing]
  宿主未提供端口 <名>:--host 模块未导出该函数(宿主端口必须在宿主侧实现)

M4020[host-suspend-limit]
  挂起次数超过上限(>100000):宿主端口未解析 future;请检查宿主实现是否总会 resolve
```

**引擎矩阵**:

| 引擎 | 含 `host fn` 的程序 |
|---|---|
| VM | **真实执行**(真挂起/真恢复) |
| tree | **具名拒绝**:`M4021[host-vm-only]` `宿主端口需要真正的挂起/恢复:tree 引擎无法让出;请用 VM 引擎` |
| wasm | 具名拒绝(`--strict-wasm` exit 2)。**必须单独补 host reason**:实测「含 `host fn` 但无 `await` 调用方」的程序会走 async 前置分支失败、exit 0(与 v1.20 的 C1 同类陷阱),须在 `wasmLayerStatus` 加 host 判据 |
| C(`ming cc`) | 发射期 `C1 不支持该程序形态: host fn` |
| AOT(`ming build`) | 源码模式(沿用 async 回退) |

> `M4021` 是**新码**而非复用 `M4016[unsafe-only]`:后者语义是"仅 C 原生",这里是"仅 VM",
> 混用会让诊断撒谎。三条新码(`M4019`/`M4020`/`M4021`)按硬规则三处登记。
>
> **ADR-030 起草期追加两条(架构师已批)**:
> ```
> M4022[host-protocol-error]     宿主端口实现违约(抛错/返回类型不符)
> M4023[host-multi-pending]      已有未决端口时再次挂起(v1 单挂起点)
> ```
> 理由:两者责任方不同(宿主违约 vs 程序并发),合并成一条会让诊断无法分流。
>
> **`M4019` 的发射位置**:装载在驱动、**查找在调用点**(否则 M4019 无 span 与 Ming 调用栈,
> 与有 span 的 M4022 诊断质量不一致)。

### 17.3 语法面(最小,不预支)

- **只做** `host fn` 声明 + `await` 挂起。
- **不做**:`host` 对象/命名空间、端口分组、`select`/`join`/`race`、并发未决、取消、超时、
  宿主回调 Ming 函数(单向:语言 → 宿主)。
- `host fn` 不得有 `requires`/`ensures`(宿主实现无法验契约)→ M2001 或既有契约错码。

### 17.4 任务分解(3 波 × 2 agent)

| 波 | 任务 | 文件所有权 | 并发判定 |
|---|---|---|---|
| **W1-A** | 语言面:`host fn` 声明解析 + `host` 效果(第 16)+ `Future[T]` 调用类型 + 白名单/契约拒绝 | `src/lexer.js`、`src/parser.js`、`src/checker.js`、`src/diag.js` | **并发安全**(与 W1-B 不相交) |
| **W1-B** | `docs/adr-030-host-future-bridge.md`:宿主协议 + 挂起语义 + 三处能力线重划 + 五风险 | `docs/adr-030-*.md`(新) | 同上 |
| W2-A | VM 真挂起:`OP.AWAIT` + `resumeWith(value)` + 挂起原因 + `M4019/M4020` + tree/wasm/cc 具名拒绝 | `src/compiler.js`、`src/vm.js`、`src/interp.js`、`src/wasm.js`、`src/cbackend.js` | **不并发**(依赖 W1-A 的 AST) |
| W2-B | 宿主驱动 + 工具面:`bin/ming.js --host` 加载模块 + 驱动循环 + `M4021` tree 拒绝落点;**`fmt`/`doc`/`lsp` 补 `HostFnDecl` 分支**(实测 `fmt` 会整行丢掉 `host fn` 声明 = P1 数据丢失) | `bin/ming.js`、`src/fmt.js`、`src/doc.js`、`src/lsp.js` | 与 W2-A 文件不相交 → 可并发 |
| W3-A | 测试 `tests/run.mjs` §129(含一个测试宿主模块 fixture)+ `PAR_GROUPS` | `tests/run.mjs` | **不并发**(全量需独占) |
| W3-B | 文档:`GUIDE` 条目 + `docs/diagnostics.md` 三条码 + `capabilities` 矩阵 | `GUIDE.md`、`docs/diagnostics.md`、`docs/capabilities.md` | 与 W3-A 不相交 |

### 17.5 验收总表

| # | 断言 | 判据 |
|---|---|---|
| 1 | 真挂起 | 宿主返回未决 Promise → `runMain` 返回 `{paused:true, reason.kind:'host-await'}` 且**帧保留** |
| 2 | 真恢复 | 宿主 resolve 后 `resumeWith(v)` → 程序跑完,输出与"宿主同步返回 v"**逐字一致** |
| 3 | 多轮挂起 | 同一程序挂起 ≥3 次仍正确(证明不是一次性) |
| 4 | 无重放 | 宿主端口**每个挂起点只被调用一次**(计数断言) |
| 5 | `M4019` | `--host` 缺端口 → M4019 exit 101,消息逐字 |
| 6 | `M4020` | **不能用「宿主永不 resolve」**——挂起后不再执行,驱动停在 await,`--max-ms` 也不推进(ADR-030 §10.2 实测)。改为:测试注入小上限(如 3)+ 一个每次都 resolve 的宿主,第 4 次挂起 → M4020 exit 101,消息逐字 |
| 7 | `M4021` | `--tree` 跑含 `host fn` 的程序 → 具名拒绝,消息逐字 |
| 8 | wasm / cc / AOT | strict exit 2 + reason;cc `C1 不支持该程序形态: host fn`;build 无 bytecode |
| 9 | 零回归 | 无 `host fn` 的程序:全量 2124 全绿、字节码 sha 不变、6 程序 A/B 逐字 |
| 10 | 白名单 | 非法参数/返回类型 → M3002;`host fn` 带契约 → 拒绝 |
| 11 | 归一 | 窄型返回经 `await` 仍归一(`host fn f() -> u8` + `await f() + 100u8` → M4002) |
| 12 | 单挂起点 | 两个并发未决 → 第二个不得静默排队(须具名拒绝或确定性串行,二选一写进 ADR) |

### 17.6 审查协议

同 §16.7。**额外要求**:审查者必须验证「挂起是真挂起」——
在宿主侧记录时间戳,证明 `runMain` 在 Promise 未决**期间**已返回(而不是忙等到底)。

### 17.7 执行状态

| 项 | 状态 |
|---|---|
| §17.1 可行性评估 | ✅ 本文 |
| W1-A 语言面 | ✅ `host fn` 上下文关键字(取证 19 处占用,升硬关键字会打断 2 个工具)、第 16 效果、`Future[T]` 调用类型、白名单、M3043 契约拒绝、M2002 三种误用。正例+8 反例逐字 |
| W1-B ADR-030 | ✅ 599 行,§11 已回填;起草期抓出 3 处 plan 缺陷(示例 `print(str(Json))` 不合法、M4020 触发面不可达、白名单与 #11 矛盾)并追加 M4022/M4023 |
| W2-A VM 真挂起 | ✅ `OP.HOSTCALL=48`/`OP.AWAIT=49`;零重放;100001 轮跑到真 M4020;两层归一(`200u8+100u8`→M4002);补 M4024 专用码(嵌套 driver 不再谎称"内部错误") |
| W2-B 宿主驱动 | ✅ `--host` 装载+驱动循环,**真挂起硬证据**(`t1=71.349 < t0+200`);失败分层(加载失败 exit 1 / 违约 M4022);fmt 的 P1 修复(曾整行删 `host fn`)+ doc/lsp 补齐 |
| W3-A 测试 §129 | ✅ **26 条 check**;v129.19 可证伪(注释 `normBindValue` → 变红且静默输出 `300`,复原后 sha 一致);**如实登记 v129.8 字面形态不可达**(带效果闭包不能当 HOF 回调) |
| W3-B 文档 | ✅ GUIDE v1.21.0(五条代价逐条)、六条码文档与**实现发射文本**校正一致、capabilities host 行 + CAP_EXPECT 13→14 |

## 18. 方向裁决:把「tree 生成器化」拆成两步(2026-12-09)

> 前置:v1.21.1 已交付(宿主 Future 桥 + CI 矩阵修复);2153 项全绿
> 授权:维护者「回到语言工作」,四个方向待定 → 本架构师裁决并给出量化依据

### 18.1 裁决

四个候选方向(tree 生成器化 / 多挂起点 / 会话型 net / 先停)中,**选 tree 方向**,但**拆成两步**:

| 步 | 内容 | 成本 | 何时 |
|---|---|---|---|
| **第一步(本次做)** | tree **支持同步宿主**:端口返回已就绪值时 tree 与 VM 行为一致;只有**真正需要挂起**时才具名拒绝 | 小(一个方法 + 边界窄化) | 现在 |
| 第二步(登记,不预支) | tree **真挂起**(生成器化/CPS) | 大(见 §18.2 量化) | 独立 ADR |

**为什么先做第一步**:它用约 1/10 的成本拿走了这一步 **~90% 的价值** —— 让最新、最高风险的能力(宿主桥)重新进入**差分测试**射程。
本仓库的质量叙事建立在三/四引擎差分上(`AGENTS §1`:「三/四引擎差分是语义合同」);
一个**无法被差分验证**的能力是本项目最弱的一环。先修这个,再谈新增能力。

### 18.2 可行性评估(实测量化,不是估计)

**第二步(tree 真挂起)的成本 —— 实测:**

| 项 | 数值 |
|---|---|
| `src/interp.js` 总行数 | **5486** |
| 求值/执行方法 | **13** 个(`callUser`/`callClosure`/`execBlock`/`execStmt`/`evalExpr`/`evalField`/`evalStructLit`/`evalCall`/`callLocalFn`/`execGate`/`callStd`/`callMethod`/`eval`) |
| `evalExpr(` 调用点 | **55** |
| `execBlock(` 调用点 | **13** |
| `execStmt(` 调用点 | **1** |
| 其中 `callStd` 单方法体量 | ~**1800** 行(2682→4490) |
| 现有生成器/CPS 基建 | **零**(`function*` 仅出现在 for-in 迭代器,非求值续延) |

生成器化 = 13 个方法全改 `function*` + 55 个 `evalExpr` 调用全改 `yield*` + `callStd`/`callMethod` 里所有间接回调用点。
**任一漏改** = 返回 generator 对象而非值 → 静默类型错乱。这是**多日级、高爆炸半径**重构,且当前没有任何测试能覆盖"生成器化是否正确"这一类缺陷(需要新的结构性判据)。

**第一步(同步宿主)的成本 —— 实测:**

| 事实 | 依据 |
|---|---|
| tree 的 `await` 已是**恒等**(v1.20 R1 运行时擦除) | `src/interp.js:2197-2203` |
| `bin` 已把 `hostPorts` 装到**所有**引擎实例 | `bin/ming.js:494/497`(与引擎无关) |
| tree 只有一个调用分派点需要改 | `src/interp.js:2434-2437`(`entry.kind === 'fn'` → `callUser`) |
| 编组/归一/诊断可**全部复用** VM 同一套实现 | `hostArgToJs` / `hostResultToMing` / `normBindValue` / `declaredSpecOfTy` 都在 `interp.js` |
| tree 当前拒绝是**按声明位**在 `runMain` 入口抛 | `src/interp.js:1520-1526` |

**结论:可控。** 唯一真新增逻辑 = 「在 tree 的调用点把端口派发到宿主表,并把 thenable 转换成具名拒绝」。

### 18.3 语义变更:边界从「静态」变「动态」(必须如实登记)

| | v1.21(现状) | v1.22(本次) |
|---|---|---|
| 判据 | 程序**声明**了 `host fn` → tree 拒绝 | tree 在**实际调用**中拿到未决 Promise → 拒绝 |
| 可静态决定 | 是(只看源码) | **否**(取决于宿主实现) |
| 后果 | 任何 host 程序都不能用 tree | **同步宿主**的 host 程序在 tree 上真实执行 |

**这是能力扩张,不是收紧**;但它破坏了 ADR-030 §7.1 那条「能力线必须可由源码静态决定」的说法 —— 该说法必须改写为:
> **「引擎资格由「源码 + 宿主行为」共同决定:声明 `host fn` 在 tree 上合法;只有端口真的返回未决 Promise 时才不可执行。」**

**代价(如实)**:同一份 host 程序在 tree 上可能「今天能跑、明天不能跑」(取决于宿主实现是否同步)。
这与本仓库「确定性」立场有张力。**缓解**:拒绝是**具名 + 带端口名 + 带调用点 span** 的,不是静默分歧;
且差分测试必须使用**同步宿主 fixture**(测试面可控)。

### 18.4 预裁的接口与消息

**tree 端口派发(`callHostPortTree`)的语义顺序**(与 VM `hostDispatch` 对齐,单一事实来源):

1. 求值实参 → `hostArgToJs` 编组
2. 端口查找:**own property**(`Object.prototype.hasOwnProperty.call`)→ 缺失 → **M4019**(span = 调用点)
3. 调 `impl(args)`;同步 throw → **M4022**
4. 返回 thenable(`typeof r.then === 'function'`)→ **M4021**(新文本,见下)
5. 就绪值 → `hostResultToMing(r, kind, decl)`;`rangeFail` → **M4002**;`!ok` → **M4022**
6. `normBindValue(v, declaredSpecOfTy(载荷))` 收口(**两层归一,顺序同 VM**)

   > **实测校正(实施期,v1.22.0)**:在宿主**白名单类型**上,第⑥层与第①层**互为冗余** ——
   > ① `hostResultToMing(r, kind, decl)` 已按 `decl`(bits/signed)把值**建成**声明宽度,
   > ⑥ `normBindValue` 再看到 `v.bits === spec.bits && v.signed === spec.signed` 即早退。
   > 故**单独移除第⑥层行为不变**(§18.6 曾预期「移除即变红/静默 355」——该预期**错误**,已由 W2-A 实测推翻)。
   > 处理:保留第⑥层作为**纵深防御**(将来若宿主白名单加入复合载体,或 ① 的 `decl` 缺失时 ⑥ 是唯一收口),
   > 并在测试侧把可证伪判据改为「**两层同禁** → 必红」(v130.5 注释已登记),另以 v130.4c 单独锁第①层。

**M4021 新消息(逐字,替换旧文本)**:
```
M4021[host-vm-only]
  宿主端口 <名> 返回了 Promise(thenable):tree 引擎无法让出(求值现场在 JS 调用栈上);
  请让该端口在宿主侧同步返回,或改用 VM 引擎(去掉 --tree)
```
> 旧文本「宿主端口需要真正的挂起/恢复:tree 引擎无法让出;请用 VM 引擎」作废 —— 它描述的是**声明位**判据,已不成立。
> 码号**不变**(同一族:本引擎不能挂起);`docs/diagnostics.md` 的 M4021 行必须同步为新判据 + 新文本。

### 18.5 任务分解(2 波 × 2 agent)

| 波 | 任务 | 文件所有权 | 并发判定 |
|---|---|---|---|
| **W1-A** | tree 同步宿主派发:`evalCall` 分派 + `callHostPortTree` + M4021 窄化(移除 blanket reject) | `src/interp.js` | **并发安全**(与 W1-B 不相交) |
| **W1-B** | `docs/adr-031-tree-host-sync.md`:两步裁决 + 量化 + 静态→动态边界 + 代价 + 第二步债务 | `docs/adr-031-*.md`(新) | 同上 |
| W2-A | `tests/run.mjs` §130:tree/VM 差分(同步宿主)+ 未决→M4021 新文本 + 更新 §129.14 | `tests/run.mjs` | **不并发**(全量需独占) |
| W2-B | 文档:`GUIDE` v1.22.0、`diagnostics.md` M4021 行、`capabilities`、ADR-030 §7 交叉引用 | `GUIDE.md`、`docs/diagnostics.md`、`docs/capabilities.md`、`docs/adr-030-*.md` | 与 W2-A 不相交 |

### 18.6 验收总表

| # | 断言 | 归属 |
|---|---|---|
| 1 | **tree 真实执行**同步宿主程序:输出/exit 与 VM **逐字一致**(多端口 / 白名单各类型 / Json / u8 归一 / 嵌套调用) | W2-A |
| 2 | tree 遇**未决 Promise** → M4021 新文本逐字 + span = 调用点 | W2-A |
| 3 | tree 缺端口 → M4019;宿主同步抛错 → M4022;越界注入 → M4002(与 VM 同码同文) | W2-A |
| 4 | **VM 行为零变化**:§129 29 条全绿(除 v129.14 按新语义更新) | W2-A |
| 5 | **无 host 程序零变化**:字节码 sha / tree 输出 / TRACE 不变 | W2-A |
| 6 | 全量回归 2153+ 全绿;fuzz 0 分歧 | 主笔 |
| 7 | 文档:`docs_check` 18/18;ADR-030 §7.1 的「静态决定」说法已改写;M4021 码表行已更新 | W2-B |

### 18.7 执行状态

| 项 | 状态 |
|---|---|
| §18.1 裁决 | ✅ 本文 |
| W1-A tree 同步宿主 | ✅ 已交付(v1.22.0) |
| W1-B ADR-031 | ✅ 已交付(290 行) |
| W2-A 测试 §130 | ✅ 已交付(15 条;v129.14 改语义 + v129.14b 新增) |
| W2-B 文档 | ✅ 已交付(GUIDE v1.22.0 / diagnostics M4021 / capabilities) |
| 独立审查 | ✅ APPROVE(0 BLOCKER / 0 MAJOR;7 MINOR + 2 NOTE 全部处置) |
| 审查后新增测试 | v130.11(thenable ≠ 未决)/ v130.12(`.then` getter 抛错 → M4022 两腿同码),均实证可证伪 |
| 最终计数 | **2171 项**(§129 30 / §130 **17**) |

## 19. 多挂起点(v1.23.0):解掉单未决限制

> 前置:v1.22.0 已交付(tree 支持同步宿主);**2171 项全绿**
> 授权:维护者列出「A. tree 生成器化 / B. 多挂起点」两项 → **架构师裁决顺序为 B → A**

### 19.1 为什么先 B 后 A

**B 会改变 A 的目标。** 多挂起点把恢复协议从「往挂起帧推一个值」变为「按 `reqId` 注入到特定挂起点」。
若先做 A(tree 生成器化),tree 的挂起形态会按**单挂起点**设计;B 一到就得**重做**。
先把协议稳定在 B,再让 A 按稳定协议实施 —— 否则同一块最贵的重构要做两遍。

### 19.2 现状实测(不猜)

| 事实 | 位置 |
|---|---|
| `hostPending` 是**单个**句柄(非 Map) | `src/vm.js:125` |
| 第二个端口在未决期间被调用 → **M4023** 拒绝 | `src/vm.js:636-638`(派发前判定) |
| 恢复入口 `resumeWith(value)` 是**单值注入**(AWAIT 已 pop 句柄) | `src/vm.js:556` → `resumeDriver(value,true,true)` |
| 挂起理由只带一个 `reqId` | `src/vm.js:1373-1377` |
| unwind 重置单句柄三件套 | `src/vm.js:709-718` / `1025-1027` |
| hostfuture 已带 `settled`/`value` 字段 | `src/vm.js:671` |

**关键观察**:同一时刻**只可能有一个 driver 在跑**(v1 无线程/无并发),因此仍是「一个挂起点」——
变的只是**在飞的请求数**从 1 变成 N。

### 19.3 语义裁决(预裁,不再讨论)

| # | 裁决 | 理由 |
|---|---|---|
| **R1** | `hostPending`(单) → `hostPendings: Map<reqId, handle>` | 在飞请求 N 个 |
| **R2** | 恢复契约改为 `resumeWith(value, reqId)`;**reqId 不符 → M4001 内部错误** | 驱动 bug 必须响,不能静默错值 |
| **R3** | `await f` 时若 **f 已 settled** → **直接取值、不挂起** | 已解的值没有等待面 |
| **R4** | 被 await 的那个先恢复;**其它已决值缓存**,等它被 await 时直接取 | 恢复顺序由 **await 顺序**决定,不由 settle 顺序 —— 保证**确定性** |
| **R5** | 在飞上限 **256** → 新码 **M4025[host-pending-limit]**(派发前判定) | 无界在飞 = 资源脚枪 |
| **R6** | `main` 返回时**仍有未决** → 新码 **M4026[host-future-abandoned]**(措辞「未消费」而非「未决」:判定是「Map 非空」,已 reject 但从未被 await 的句柄同样是抛弃 —— 说「未决」对已 settle 的对象是假话,v1.22.1 MINOR-1 同类教训) | 宿主调用已发出但结果被丢弃 = 宿主可能在你"结束"后继续改外部状态;静默抛弃不可接受 |
| **R7** | **M4023 退役**(不再发射);码号保留不复用 | 单未决限制消失,该码失去语义 |
| **R8** | **零重放**不变:每个端口在每次调用点**恰调一次** | v1.21 已锁;多挂起点不得退化为重放 |
| **R9** | tree / wasm / C **零变化**:tree 仍按 thenable 具名拒绝 M4021 | 本版只动 VM 侧协议 |

### 19.4 预裁消息(逐字,单一事实来源)

**M4025[host-pending-limit]**
```
宿主未消费请求数已达上限 256:端口 <名> 的第 257 个 future 被拒绝发起(先 await 已发起的,再调用新的)
```

**M4026[host-future-abandoned]**(措辞「未消费」而非「未决」:判定是「Map 非空」,已 reject 但从未被 await 的句柄同样是抛弃 —— 说「未决」对已 settle 的对象是假话,v1.22.1 MINOR-1 同类教训)
```
程序结束时仍有未消费的宿主 future:端口 <名> 的结果从未被 await(宿主调用已发出,结果被丢弃);请 await 它,或改用同步端口
```

> **M4023 退役**:`src/diag.js` CODES 保留码号并标「已废弃(v1.23)」;`docs/diagnostics.md` 同步;
> 任何文档/测试不得再断言 M4023 被发射。**不得改号复用**(AGENTS §6.2)。

### 19.5 恢复协议(实现契约)

```
# 解释器侧
HOSTCALL 端口 p:
  ① 在飞数 >= 256 → M4025
  ② 查端口 → 缺失 M4019;调 impl → 抛 M4022
  ③ thenable? 否 → 就绪值返回
     是 → h = {reqId, name, kind, spec, span, promise, state:'pending', value:null, error:null}
          hostPendings.set(reqId, h); 返回 h

AWAIT f:
  f.state === 'value' → push f.value;继续(不挂起)
  否则 → 记 pauseReason = {kind:'host-await', fn, reqId, ...};暂停(帧保留)

resumeWith(value, reqId):
  reqId ≠ 当前 pauseReason.reqId → M4001(内部错误:恢复的请求不是被等待的那个)
  两层归一(V.int → normBindValue) → push;继续

# 驱动侧(bin/ming.js driveHostLoop)
while (paused) {
  const want = pauseReason.reqId
  if (hostPendings.get(want).state === 'value') → resumeWith(value, want)
  else {
    winner = await Promise.race([所有 state==='pending' 的 promise])
    winner.state = ok ? 'value' : 'error'          # **只标记,不注入**
    # 若 winner 不是 want → 继续循环(它的值缓存着,等被 await 时用)
  }
}
main 返回后:hostPendings 非空 → M4026(取第一个未 settled 的端口名)
```

**为什么驱动只标记不注入**:注入必须发生在「那个 reqId 正被 await」的时刻,否则会推到错误的栈位。
把「settle」与「resume」解耦,是这套协议唯一不会错值的写法。

### 19.6 任务分解(2 波 × 2 agent)

| 波 | 任务 | 文件所有权 | 并发 |
|---|---|---|---|
| **W1-A** | VM 协议:Map 化 + `resumeWith(value, reqId)` + 已决直取 + M4025/M4026 + M4023 退役 | `src/vm.js`、`src/diag.js` | 与 W1-B **不相交** |
| **W1-B** | 驱动:`driveHostLoop` 改 race + 只标记不注入 + M4026 退出检查 | `bin/ming.js` | 同上 |
| W2-A | 测试 §131(11 条)+ 更新 §129 v129.7(M4023 → 双未决合法) | `tests/run.mjs` | 独占 |
| W2-B | 文档:ADR-032、GUIDE v1.23.0、diagnostics(M4025/M4026 新增 + M4023 废弃)、capabilities | `docs/*`、`GUIDE.md` | 与 W2-A 不相交 |

### 19.7 验收

| # | 断言 | 归属 |
|---|---|---|
| 1 | **两个端口同时在飞**(各有未决)-> 两个都发起成功,不报 M4023 | W2-A |
| 2 | 按 **await 顺序**恢复,输出**确定性**;反复 100 轮输出逐字相同 | W2-A |
| 3 | `await` 已 settled 的 future → **不挂起**直接取值(驱动只在需要时被调用) | W2-A |
| 4 | **零重放**:每端口恰 1 次、reqId 唯一(多挂起点下不得退化) | W2-A |
| 5 | M4025:注入上限 3 + 连发 4 个 → 第 4 个 M4025,前 3 个仍能正常 await | W2-A |
| 6 | M4026:`main` 返回时留一个未 await → exit 101 + 逐字文本 | W2-A |
| 7 | **M4023 不再发射**:原 v129.7 形态现在**成功** | W2-A |
| 8 | **单挂起点形态零回归**:v129 全 30 条仍绿 | W2-A |
| 9 | **tree/wasm/C 零变化**:tree 仍 M4021;wasm exit 2;cc 具名拒绝 | W2-A |
| 10 | 全量回归 2171+ 全绿;fuzz 0 分歧 | 主笔 |
| 11 | docs_check 18/18;M4023 标废弃;M4025/M4026 三处登记 | W2-B |

### 19.8 执行状态

| 项 | 状态 |
|---|---|
| §19.1 顺序裁决(B → A) | ✅ 本文 |
| W1-A VM 协议 | ✅ 已交付(三态 + resumeWith(value,reqId) + M4025/M4026) |
| W1-B 驱动 | ✅ 已交付(race + 只标记不注入) |
| W2-A 测试 §131 | ✅ 已交付(11 条;审查后补至 14 条) |
| W2-B 文档 | ✅ 已交付(ADR-032 / GUIDE v1.23.0 / diagnostics / capabilities) |
| 独立审查 | ⚠ REQUEST_CHANGES(1 MAJOR + 5 MINOR)→ 已全部处置;见 §19.9 |

### 19.9 独立审查处置(REQUEST_CHANGES:1 MAJOR + 5 MINOR,全部已修)

| 编号 | 问题 | 处置 |
|---|---|---|
| **MAJOR-1** | `resumeDriver` 腿的 M4026 判定**没有回归锁**:删掉那行调用后,程序静默 exit 0 丢弃宿主结果,而 41 项相关断言仍全绿 | 新增 **v131.12**(程序在 await 之后才结束 + 另有一个未消费 future → 必须在**恢复路径**上也判定);已实证:删掉该调用 → v131.12 变红(13 pass / 1 fail) |
| MINOR-1 | M4025 说「宿主**未决**请求数已达上限」,但判据是 `hostPendings.size`,**含已 settle 未被消费**的句柄 —— 与 M4026 修掉的同类措辞缺陷 | 改为「**未消费**」;§19.4 合同 + diagnostics + GUIDE + ADR-032 + capabilities 四处同步;新增 **v131.14** 复现(value 态占名额) |
| MINOR-2 | §19.5 伪码仍写 `settled`,与实现的三态不符;§19.8 全 ⬜ | 伪码改 `state`;§19.8 回填 |
| MINOR-3 | `pendingPromises()` 是**死代码**(驱动自建带 id 的过滤) | **删除**方法;ADR-032 与 capabilities 的相应描述同步标为「实施期删除」 |
| MINOR-4 | `bin/ming.js` 残留 M4023 注释 + `HOST_CODE_NAME_FALLBACK` 死映射 | 注释改写 + 兜底项删除 |
| MINOR-5 | 缺测形态:reqId 守卫 / 同一 future await 两次 / M4025 名额口径 | 新增 **v131.13**(reqId 不符与缺失均 M4001)+ v131.14(名额含 value 态) |

## 20. tree 生成器化:第一步 = 等价性骨架(v1.24.0)

> 前置:v1.23.0(多挂起点)已交付;**2185 项全绿**
> 授权:维护者「A 分两步:先建判据(等价性骨架),再动代码」→ **本步只建判据,`src/interp.js` 零改动**

### 20.1 为什么先建判据

生成器化的失败模式**不是崩溃,是静默错值**:漏一个 `yield*`,调用点就把 generator 对象当值收下,
之后 `if (x)` 恒真、`x + 1` 变字符串拼接、`print(x)` 打出 `[object Generator]` ——
**行为断言可能只覆盖到其中少数路径**,其余静默。所以要先把「漏改」变成**结构性红灯**,再动刀。

### 20.2 实测勘察(本步的真实数据,不是估计)

| 项 | 实测 |
|---|---|
| `src/interp.js` | **5597** 行 · `class Interp` **80** 个方法(整文件扫描会得 89,把 `class V` 等也算了 —— 口径必须是 class 范围) |
| **携带续延(必须生成器化)的方法** | **15** |
| 叶子(可保持普通函数) | **65** |
| **必须 `yield*` 的调用点** | **98** |
| 可留普通的调用点 | 175 |
| **其中位于箭头回调内、`yield*` 写不进去** | **14** |
| 引用传递(`this.X` 不带调用 → 别名漏洞面) | **0** |

**15 个携带续延方法**:`evalExpr` `execBlock` `execStmt` `evalCall` `evalField` `evalStructLit`
`callUser` `callClosure` `callLocalFn` `callMethod` `vecMethodImpl` `assignTo` `checkEnsures`
`callHostPortTree` `runMain`。

**14 个回调内调用点**(必须改写为显式 `for` 循环,这是原成本估算漏掉的实打实工作量):

| 方法 | 行 | 形态 |
|---|---|---|
| `callHostPortTree` | 1571 | `e.args.map((a) => hostArgToJs(deepCopy(this.evalExpr(a, env))))` |
| `evalExpr` | 2389 / 2410 | `e.elems.map(x => deepCopy(this.evalExpr(x, env)))` |
| `evalCall` | 2518, 2528, 2538, 2539, 2542, 2546, 2558, 2578 | `e.args.map(a => deepCopy(this.evalExpr(a, env)))` ×8 |
| `vecMethodImpl` | 4747, 4752, 4758 | `a.sort((x,y) => …this.callClosure…)` / `a.map(x => this.callClosure…)` / `a.filter(…)` |

> **`callStd` 是叶子**(不是估算里以为的"1800 行必须改"):HOF 走 `callMethod → vecMethodImpl → callClosure`,
> `callStd` 只装 std 命名空间的纯函数,体内**零** `this.evalExpr`/`this.callClosure`。这削掉了原估算里最大的一块误判。

**继承耦合(第二个边界)**:`VMInterp extends Interp`(`src/vm.js:91`),且覆写 `runMain`(519)、
`runTests`(847)、`callUser`(2021)、`callClosure`(2028),tree 腿走 `super.callUser(...)`(2022/2025/2029/2034)。
→ **覆写处是「驱动器」(普通函数,内部蹦床驱动生成器),不跟着变生成器**。否则 `runMain` 的同步 API 形状会裂
(bin / tests / repl / wasm 回落 / `eval` 内层全量破)。

**方法论教训(本步第一手)**:我第一版闭包把方向算反了(算成「根能到达谁」= 71 方法 / 273 调用点,
把 `chargeAllocBytes`、`childEnv` 这类叶子助手也卷进来)。正确方向是「谁必须向上传导」= 15 / 98。
**一个可以被同一个人算错两倍的东西,必须机器化** —— 这正是本步要交付的。

### 20.3 判据的三个面

| 面 | 内容 | 本步 |
|---|---|---|
| **面 1 静态清单锁** | 机器推导「携带续延集合 C」+「必须 `yield*` 的调用点清单」,与提交的 `tests/tree_gen_inventory.json` 逐项比对 | ✅ **本步交付(主干)** |
| **面 2 运行时 generator 泄漏探针** | 包装 C 内方法与 `VMInterp` 覆写面,跑语料,统计「返回值是 generator」的次数,与声明值核对(基线 = **0**);并断言探针**非侵入**(wrap 前后 stdout/exit 逐字相同) | ✅ 本步交付(基线臂) |
| **面 3 差分 / 挂起序列等价** | tree 与 VM 的 stdout/stderr/exit 逐字一致,且同一 host 程序的 `(reqId,fn)` 挂起序列、每端口调用次数全等 | ⬜ **接口预留**,第二步填 |

### 20.4 面 1:静态清单锁(主干)

**推导规则(必须与实现同源)**:
1. 根集合 = `{evalExpr, execBlock, execStmt}`(求值与执行的自递归核)。
2. **向上闭包**:`carries(X) ⟺ X∈根 ∨ ∃ 被 X 直接调用的 Y 且 `carries(Y)`。
   > 方向铁律:**只看「X 调用了谁」,不看「谁调用了 X」** —— 后者会把叶子助手全卷进来(§20.2 的教训)。
3. 调用点 = 方法体内所有 `this.<callee>(` 且 `callee ∈ carries`。
4. `site`:若该调用点在**箭头回调体内**(词法上被 `=>` 包裹)→ `"callback"`(不可 `yield*`);否则 `"direct"`。
5. 别名面:统计 `this.<callee>` **不带调用**的出现次数(`aliasRefs`);**必须为 0**,否则清单不完备。

**清单键**(稳定,不随无关编辑漂移):`method | callee | ordinal`(ordinal = 该方法内按源码序的同类调用序号)。
行号**不入键**(只做诊断输出),否则每次无关编辑都红。

**断言**:
- `C` 集合与清单声明**逐项相等**(多一个/少一个都红)。
- 98 个调用点**逐项存在**,且各自的 `yieldStar` 事实 == 清单声明值。
  - 基线:v1.24.0 全部声明 `"yieldStar": false`。
  - 第二步:同样的键,声明翻成 `true` —— **不能多、不能少、不能错位**。
- **叶子方法体内不得出现 `yield*`**(误生成器化 = 调用方拿到 generator)。
- `aliasRefs == 0`。

**为什么这是可证伪的**:任何「漏改一个 `yield*`」→ 该键 `yieldStar` 不符 → 红并点名行号;
任何「多改一个叶子的 `yield*`」→ 叶子检查红。两者都是生成器化最真实的失误形态。

### 20.5 面 2:运行时 generator 泄漏探针(基线臂)

包装(`Interp.prototype` × 15 + `VMInterp.prototype` × 4 覆写面),每个包装:
- 调原方法 → 若返回值是 generator/iterator 对象 → `generatorReturns[method]++` → 原样返回(**不改语义**)。
- 跑确定性语料(闭包 / HOF map·filter·sort / enum+match / struct 字面量 / while·for / `Option`·`Result` / 方法调用 / 递归)。
- **断言 1**:`generatorReturns` 全为 0(基线事实)。
- **断言 2(非侵入)**:同一语料 wrap 前后 `stdout`/`exit` **逐字相同** —— 证明探针不改语义。
- **断言 3(非空)**:至少 12 个方法被实际调用过(`calls[method] > 0`),否则探针是空的。

> **诚实边界**:面 2 在**生成器化之后语义会变**——届时 `callUser` 等**本来就返回 generator**(它们是生成器函数),
> 探针必须改为「**值位置**不得出现 generator」,而那一半属于第二步的工作。本步交付的是**基线臂**:
> 它证明「现在的代码确实没有 generator 泄漏」,给第二步一个可比对的零基准。

### 20.6 面 3(接口预留,不实现)

第二步需要的判据形状先定契约:
- **差分**:同一批 host 程序 `--tree` vs 默认腿,`stdout`/`stderr`/`exit` 逐字。
- **挂起序列**:`(reqId, fn)` 序列逐项相等;每端口调用次数恰 1(零重放)。
- **Pause 形状**:tree 的挂起请求对象形状必须显式声明(第二步 ADR 里定),否则面 2 的「值位置」判据无处落锚。

### 20.7 判据必须承认的盲区(不许沉默)

1. **静态面看不见动态派发**:若将来有人写 `const f = this.evalExpr; f(...)`,清单会漏(当前 `aliasRefs == 0`,
   但这是**当前事实**,不是**永久保证**)。缓解:`aliasRefs` 断言 → 一旦出现即红。
2. **`site` 判定基于词法扫描**,极端的嵌套(如箭头内含箭头)只判「是否在某个箭头体内」,不区分层级 ——
   对「能不能 `yield*`」这个用途足够,但不能用来生成改写补丁。
3. **面 2 不覆盖 VM 腿的真实执行**(VM 是字节码,不走 `Interp` 的 15 个方法)——它只覆盖 tree 腿。
   这正是本步的目的(tree 面),但不要误读成「全引擎无 generator 泄漏」。
4. **清单锁不证明语义等价**,只证明「结构改动符合声明」。语义等价靠面 3 + 既有 2185 项。

### 20.8 验收

| # | 断言 | 判据 |
|---|---|---|
| 1 | 清单与源码一致(`--check` 绿) | 面 1 |
| 2 | **漏改一个 `yield*` 必红**(临时副本注入)→ 点名该键 | 面 1 证伪 |
| 3 | **多改一个叶子的 `yield*` 必红** | 面 1 证伪 |
| 4 | **C 集合漂移必红**(临时副本加一个调用 `evalExpr` 的方法) | 面 1 证伪 |
| 5 | 探针 `generatorReturns` 全 0,且被调方法 ≥ 12 | 面 2 |
| 6 | 探针非侵入(wrap 前后逐字) | 面 2 |
| 7 | 探针能抓「generator 出现在值位置」(注入式证伪) | 面 2 证伪 |
| 8 | `src/interp.js` **零改动**(`git diff` 为空) | 全局 |
| 9 | 全量回归 2185+ 全绿;`docs_check` 18/18 | 全局 |

### 20.9 执行状态

### 20.10 实施记录(本步交付后的硬事实)

| 项 | 结果 |
|---|---|
| `class Interp` 方法数 | **80**(15 携带 + 65 叶子);整文件扫描得 89 是**错口径**(含 `class V` 等) |
| 必须 `yield*` 的调用点 | **98**;其中 **14** 在箭头回调内(必须改写为显式循环) |
| 别名引用 | **0**(`this.<携带方法>` 不带调用) |
| 既有生成器 | **1**(`iterate`,**产出型**——给 for-in 产出元素,与**续延型**是两件事,判据必须分开) |
| 面 1 基线 | PASS;清单 `tests/tree_gen_inventory.json` 幂等(重写字节相同)、输出确定性(两次 `--check` 逐字相同) |
| 面 2 基线 | PASS;15 语料(10 examples + 5 内联) · 13 方法被调 · generator 返回 **0** · 非侵入 |
| 证伪 | 4/4 全红(临时副本,真工作树 `interp.js` sha 不变) |
| §132 | **7** 条(v132.1–v132.7),含 4 条证伪 |

**实施期发现的接线 bug(如实登记)**:§132 最初把**仓库里的**判据脚本当作副本执行体 —— `--root` 只影响面 1 的静态分析,
面 2 的相对 import 仍指向**未变异**的仓库代码,三条证伪因此有**恒绿**风险。该缺陷由 **v132.7 显式红**出来(实测 `exit=0 violations=[]`),
现已改为按 `--root` 选择副本内脚本。**判据抓到了自己的接线错误** —— 这是它有效的旁证,也说明「先建判据」这个顺序是对的。

**第二步的作业清单(从清单直接导出,不是估计)**:① 15 个方法声明为 generator function;
② 98 个键的 `yieldStar` 逐项翻 `true`(不能多、不能少);③ 14 处回调改写为显式 `for` 循环(`site` 由 `callback` 变 `direct`);
④ `runMain` 与 `VMInterp` 的 4 个覆写保持**驱动器**形状(普通函数蹦床驱动,否则同步 API 与 tree-腿委派会裂);
⑤ 挂起请求对象形状需在第二步 ADR 里显式声明(否则面 2 的「值位置」判据无处落锚)。

| 项 | 状态 |
|---|---|
| §20.2 勘察(含闭包方向纠正) | ✅ 已实测 |
| 面 1 静态清单锁 + 清单文件 | ✅ 已交付(15/98/14/0/65;4 条证伪全红) |
| 面 2 基线探针 | ✅ 已交付(0 generator 返回;非侵入;13 方法被调) |
| §132 分节测试 | ✅ 已交付(**7** 条:v132.1–v132.7) |
| 文档(GUIDE / plan / README / AGENTS) | ✅ 已交付(v1.24.0) |
| 第二步(真生成器化) | ⬜ **独立 ADR**;本步只交付作业清单(见 §20.10) |

## 21. tree 生成器化第二步:ADR-033 的合同(v1.25.0 设计落盘,实现未做)

> 前置:`plan.md` §20(等价性骨架,v1.24.0,2192 项全绿)· ADR-033(本节的正文出处在 `docs/adr-033-tree-generatorization.md`)
> 授权:维护者「先写 ADR-033 定挂起请求的形状 + 驱动器契约,再动 15 个方法」(2026-12-10)
> **本版 v1.25.0 = 纯设计落盘:零实现改动,零新增测试,2192 项不变。** 实现归 v1.26.0。

### 21.1 这一步为什么必须是「先裁决再动刀」

§20 交付的清单把工作量化成 **98 个调用点 / 15 个方法**。但其中有两处不是机械改写,是**设计决策**:

| 决策 | 若边写边定会怎样 |
|---|---|
| **S1** 挂起请求的形状 | tree 自定义形状 → 驱动加翻译层 → 同一协议两份文本(ADR-028 §5 R9 的老病根) |
| **S3** 谁 pump | `runMain` 直接返回生成器 → bin / tests / repl / wasm 回落 / `eval` 内层**五个面同时裂** |

第三处是我**自己加的**(维护者没有点名):

| 决策 | 为什么绕不过去 |
|---|---|
| **S4** 禁区口径 | 生成器化**技术上**让 tree 能在 HOF 回调里挂起,VM 不能。这是**能力扩张**,不是实现细节,且是**单向门** |

### 21.2 S1–S8 裁决表(逐条,判据可核)

| # | 裁决 | 一句话依据 | 判据 |
|---|---|---|---|
| **S1** | 挂起请求 = VM `pauseReason` **逐字同构**(同一字段名 / 同一 `kind` / 同一 `stack` 形状) | 驱动零改动;`Interp.callStack` 已存在且元素同形(`{name, span}`,interp.js:1465) | 两腿 `JSON.stringify(reason)` 相等 |
| **S2** | 归一化留在**引擎侧**(`resumeWith` 内),生成器**只见 Ming 值** | 归一只能一个事实来源 | 生成器内不得出现原始 JS 值 |
| **S3** | `runMain` 保持**普通函数**,内部 pump;`resumeWith` 是唯一注入入口 | 五个调用面按 `{value, exitCode}` 读 | R1–R7(ADR §4)逐条锁 |
| **S2b** | 拒绝经 **`gen.throw`** 注入,让 `M4022` 在 `await` 处抛出(不用哨兵值) | 与 VM 的 AWAIT `error` 分支同源(同 `hostRejectMessage` + 同 `h.span`);哨兵法会把错误通道写进值通道 | 两腿 M4022 同码同文同位置 |
| **S4** | **禁区口径不变**:`M4024` 同码同文同位置;**`dispatchDepth > 0`** → 拒绝(边界 = 方法派发 B-a + HOF 回调 B-b,**不是所有闭包**) | 差分是语义合同,单方面更宽 = 该区不可测 | 删 `dispatchDepth` → 变红(ADR §5.1 有实测映射) |
| **S5** | 14 处回调**分两类**:11 处参数求值(改写循环,**非禁区**)/ **4 处**真 HOF 回调(`sort_by/map/filter/fold`;实测是 4 不是 3,改写循环但**不单独加守卫**——由 B-a 覆盖)。守卫**只有 `callMethod` 一处** | 参数求值也算禁区会让 `f(g(), h())`、`await_chain_three_deep` 假 M4024(**实测确认**) | 清单 `site` 恰好 14 处翻转;3 处带 `guard`;A5/A5′ |
| **S6** | `VMInterp` 四个覆写**保持驱动器形状**;tree 腿委派挂起 → `M4024` | 一个方法不能既是生成器又普通;该三处本就是 ADR-028 §3.3 禁区 | 白盒:A9 |
| **S6b** | **边界适配器**:`genOfValue(thunk)`(值→生成器)+ `driveTreeGen(interp,gen)`(生成器→值,挂起即 `M4024` 且先 `gen.return()` 清理);落点**穷举 6 处、跨 3 文件**(`vm.js` 的 `OP.CALLMETHOD`/`callValue·fnref`/`VMInterp.callUser`/`VMInterp.callClosure` + **`compiler.js` 编译期常量求值** + **`repl.js` 的 REPL 求值**) | 字节码**直接**调 `callMethod`/`callUser` 并期望值(实测 `stack.push(generator)`);反向树链 `yield*` 拿到值 → `TypeError` | A11 穷举锁 + A9 |
| **S7** | **`M4021` 退役**(码号保留不复用) | tree 能让出 → 该码语义消失 | `grep` 零发射 + `--tree --host` 真挂起 |
| **S8** | 面 2 **单臂 → 双臂**:旧「0 generator」断言**搬迁**为历史臂;新增**值消费点**断言 | 值位置出现 generator 是唯一的静默失败形态 | A3(4 类消费点正/负例) |

### 21.3 第二步的作业清单(从 `tests/tree_gen_inventory.json` 直接导出)

| 项 | 数字 | 说明 |
|---|---|---|
| 声明为 **generator function** 的方法 | **14** | `evalExpr` `execBlock` `execStmt` `evalCall` `evalField` `evalStructLit` `callUser` `callClosure` `callLocalFn` `callMethod` `vecMethodImpl` `assignTo` `checkEnsures` `callHostPortTree` |
| 保持**驱动器**(普通函数 + pump) | **1** | `runMain`(`interpDrivers = ['runMain']`) |
| 应翻 `yieldStar: true` 的键 | **97** | = 98 − `runMain｜callUser｜1`(它在驱动器里 pump,**不** `yield*`) |
| 保持 `yieldStar: false` 的键 | **1** | `runMain｜callUser｜1` |
| `site` 由 `callback` 翻 `direct` | **14** | 11 处参数求值 + 3 处 HOF |
| 叶子方法 | **71** | **不得**出现 `yield*`;不得声明成生成器。基线:v1.24.0 = 65 → v1.25.1 下沉 = **69** → 本步 +`resumeWith`/`raiseHostReject` = **71** |
| 既有产出型生成器 | **1** | `iterate`(不是续延型,判据已分开) |

> 这张表就是 v1.26.0 的 diff 驱动源。`--check` 会逐键报「声明 vs 源码」不符,**漏一个就红并点名行号**。

### 21.4 实施顺序约束:这是一次**不可分割**的原子改动(本版最重要的实施结论)

**没有"半成品可运行"的中间点。** 理由:生成器化必须沿调用链**向上传导**——

- 把 `evalStructLit` 变生成器 → 它的调用者 `evalExpr` 必须 `yield*` → `evalExpr` 必须变生成器 → 它的全部调用者同理 → 级联到**整个 14 个方法的强连通块**。
- 反过来,`evalExpr` 留在普通函数而只改下游 = 调用点拿到 generator 当值 = §20 要防的那个静默错值。

因此 v1.26.0 = **一次性原子 diff**:14 个方法签名 + 97 个 `yield*` + 14 处回调改循环 + `runMain` 改驱动器 + `resumeWith` 接线。

**这正是 §20 必须先行的真正理由**:原子改动的唯一可靠驱动源是**逐项清单 + 可证伪判据**,不是"改完跑测试看看"。若没有清单,97 个 `yield*` 里漏一个,行为断言很可能只覆盖到别的路径。

**风险缓解(实施时必做)**:
1. 在**分支/副本**上做,合并前不留中间提交(主干任何时刻都必须是可运行的 v1.25.0)。
2. 每完成一个方法的签名改动,立刻 `--check`(它不需要代码可运行,只做静态比对)。
3. 全部改完 → `--check` 绿 → 再跑套件。**先清单后行为**,顺序不能反。

### 21.5 验收门(照抄 ADR-033 §12,**判据列不改写**)

| # | 断言 | 判据 |
|---|---|---|
| A1 | 清单逐项翻真:97 键 `yieldStar=true`、`runMain｜callUser｜1` 保持 `false`;`declaredGenerators` = 14 + `iterate`;`interpDrivers=['runMain']`;`roles` = 14/1;`leaves` 仍 65 无 `yield*` | §132 v132.1 改臂 |
| A2 | 14 个 `callback` 键**恰好**翻 `direct`;**守卫位只有 `callMethod` 一处**(清单加 `guard` 标记;`vecMethodImpl` 的 4 处回调只翻 `site`,**不加** `guard`) | 清单 diff + §132 |
| A3 | 面 2 实现臂:值消费点无 generator(算符操作数 / print 实参 / 赋值右值 / return 值 / `yield` 接收处,各 1 正 1 负) | 新 check |
| A4 | `M4021` 退役:含 host 程序 `--tree` **真挂起**;`M4021` 零发射 | 新 check + grep |
| A5 | 禁区等式(**B-a 方法派发,可达**):`a5_nested_method_await.ming` tree/VM **同码同文同位置** `M4024`;删 `dispatchDepth` → 变红 | `tests/fixtures/gen/a5_nested_method_await.ming` |
| A5′ | 禁区等式(**B-b HOF,语言面不可达**):白盒直调 `vecMethodImpl` 的 HOF 路径挂起 → `M4024`;同时语料 `a5_hof_callback_await.ming` **必须停在 check 期 M3002** | 白盒 + 语料 |
| A6 | 零可见变化(除 A4):非 host 程序 tree/VM/C 三腿逐字;模糊双种子 0 分歧 | §132 + fuzz |
| A7 | 零重放:每端口调用次数恰 1(含挂起后再挂起) | 计数断言 |
| A8 | 抛弃判定在 `runMain` 与 `resumeWith` **两条腿**都生效 | 两条腿各 1 负例 |
| A9 | `VMInterp` tree 腿委派挂起 → `M4024`(不是崩溃、不是半生成器) | 白盒 |
| A10 | 全量回归 2192 + **≥20** 条新 check 全绿;`docs_check` 18/18 | 套件 |

### 21.6 代价与边界(照抄 ADR-033 §11,不许在实施期偷偷放宽)

- **可见语义不承诺变化** —— 除 `M4021` 退役那一处(A4)。这条要靠 A6 验证,不是靠承诺。
- **栈**:未挂起仍是 JS 递归(受 JS 栈限制);挂起时帧在堆上(O(帧数),与 VM 同量级)。**不承诺**深度上限变化。
- **性能不承诺**:`--tree` 是参照腿不是性能腿;`yield*` 有成本;若显著回退**如实登记**,不阻塞。
- **两套挂起机制并存**:VM 蹦床 / tree 生成器。刻意不统一(§11.4)。
- **本 ADR 不新增诊断码**,只退役 `M4021`。若实施期觉得需要新码 → **回 ADR 补裁决**,不在实现里顺手加。

### 21.7 明确不做(防"顺手")

HOF 回调内挂起(能力扩张,独立 ADR)· `select`/`join`/`race` · 改 VM 协议 · 改 `driveHostLoop` 的分流 · 用生成器替换蹦床 · tree 字节码化 · 新增诊断码 · `--tree` 性能承诺 · `ming test --host`。

### 21.8 状态

| 项 | 状态 |
|---|---|
| ADR-033 决策落盘(S1–S8) | ✅ v1.25.0 |
| 清单 schema 精化(`interpDrivers` / `vmOverrideDrivers` / `roles`) | ✅ v1.25.0 |
| 判据被清单自查纠错(15/98 → 14/97)+ §16 记录 | ✅ v1.25.0 |
| 实现(14 方法 + 97 键 + 14 回调 + 驱动器) | ✅ **v1.26.0 已交付**(+ `vm.js` 4 / `compiler.js` 1 / `repl.js` 1 边界适配) |
| 判据换臂(A1–A3)+ 面 3 | ✅ v1.26.0(§132 双臂 + §133 面 3) |
| `M4021` 退役(A4) | ✅ v1.26.0(零发射 + 码号保留) |

## 22. 第二步执行计划:两阶段(下沉 → 原子生成器化)+ 分派记录

> 前置:ADR-033(v1.25.0,设计落盘)· `plan.md` §21(S1–S8 合同)
> 可行性结论:**可行**,但**不能一步做完** —— 先有一个**行为中性**的下沉阶段,否则第二步会撞 ESM 循环。

### 22.1 可行性评估:真正的拦路石不是 97 个 `yield*`

〔实测,2026-12-10〕宿主 Future 的核心机制**全在 `src/vm.js`**,而 tree 腿在 `src/interp.js`:

| 机制 | 现在在哪 | tree 是否也需要 | 若照搬会怎样 |
|---|---|---|---|
| `hostRejectMessage` | `vm.js:35`(模块函数) | **是**(M4022 消息模板) | `interp.js → vm.js` 反向 import = **ESM 循环**(ADR-005 §9 已踩过) |
| `hostPendings` / `maxHostPendings` | `vm.js:141`(构造器) | **是**(按 `reqId` 注入) | 同上 |
| `hostReadyValue` | `vm.js:747`(VMInterp 方法) | **是**(S2 归一)** | 复制一份 = 归一逻辑两个事实来源(ADR-028 §5 R9 病根) |
| `checkAbandonedHostFutures` | `vm.js:821` | **是**(R4 两条腿都查) | 复制 = `M4026` 措辞两处漂移 |
| 在飞上限判定 `M4025` | `vm.js:687`(`hostDispatch` 内) | **是** | tree 自己写一份 = 上限口径分歧 |
| `hostArgToJs` / `hostResultToMing` | **已在 `interp.js`** ✅ | — | 方向正确,无需动 |

→ **必须先把这个核心下沉到基类 `Interp`**,让 `vm.js` 继续 import(方向合法:`vm.js → interp.js` 已存在)。
**下沉是行为中性的**,可以独立验证(2192 项必须逐字绿),这一步本身就是低风险。

〔实测〕`hostRejectMessage` 的引用面只有 `vm.js` 自己(35 定义 / 796 / 1484 使用),**无外部 importer** → 移动的爆炸半径 = 1 文件。
`hostPendings` 的快照/展开逻辑(`unwindBase` / `unwindTo`,vm.js:1106/1142)是 **VM 蹦床专属**,留在 vm.js 不动。

### 22.2 一处必须在动刀前补的裁决:拒绝怎么注入 tree 的挂起点(S2b)

ADR-033 §3 定了「归一化留引擎侧」,但**没有**定「拒绝路径」。若不定,实现期必有人发明一个哨兵值。

**裁决 S2b**:tree 的 `raiseHostReject(reqId)` 用 **`gen.throw(panic)`** 注入 —— 让 `M4022`
**在 `await` 处抛出**(而不是在驱动里抛出后回填)。

- **与 VM 逐字对齐**:VM 的 AWAIT `error` 分支也是用 `hostRejectMessage(h.name, h.error)` + `h.span` 构造 `M4022`
  (`vm.js:796`)。`gen.throw` 把同一个 Panic 对象投到生成器正在 `yield` 的位置,`span`/消息/退出码全部同源。
- **替代方案(哨兵值)否决**:哨兵法要求每个挂起点都检查"这是值还是拒绝标记",等于把错误通道写进值通道 ——
  违反 Ming 的"无 null、无真值化"立场,并且会让 `yield` 的接收类型变成 union。
- **前提**:`gen.throw` 只在生成器处于 `yield`(挂起)时合法;`resumeWith`/`raiseHostReject` 都只在**挂起态**被调用(R6),前提成立。
  若在非挂起态被调用 → **M4001**(R2 的复用保护)。

> 这条并入 §21.2 的 S 表,编号 **S2b**;不新开 ADR 章节,因为它是 S2 的**同一决策域**(注入语义)。

### 22.3 阶段一:宿主核心下沉(行为中性,可独立验收)

| # | 动作 | 归属文件 |
|---|---|---|
| P1-1 | `hostRejectMessage` 移到 `interp.js`(模块级导出);`vm.js` 改为 import | interp.js / vm.js |
| P1-2 | `hostPendings` / `maxHostPendings` / `pauseReason` / `pendingPromise` 初始化下沉到基类构造器 | interp.js / vm.js |
| P1-3 | `hostReadyValue(r, name, span, hr)` 下沉为基类方法(VMInterp 的删除,改调 `this.hostReadyValue`) | interp.js / vm.js |
| P1-4 | `checkAbandonedHostFutures()` 下沉为基类方法 | interp.js / vm.js |
| P1-5 | 抽出 `hostReservePending(name, args, promise, span, reqId, hr)`(实现在原拟 6 参上**加 `reqId`** —— 领号位必须在 `fn(args)` 之后且与是否 thenable 无关,见 §22.8 · `hr` 聚合 `kind/spec`,**默认值在方法内部**,调用点不得再算):`M4025` 上限判定 + 句柄构造 + `hostPendings.set` —— **VM 的 `hostDispatch` 与将来的 tree `callHostPortTree` 共用** | interp.js / vm.js |

**验收**:2192 项**逐字**全绿(零校准)· fuzz 双种子 0 分歧 · `tests/tree_gen_inventory.json` **变化必须解释清楚**
(下沉会把 4 个方法加进 `class Interp` → `leaves` 65 → 69,这是**预期漂移**,必须 `--write` 并在提交信息里点名)。

### 22.4 阶段二:原子生成器化(不可分割,§21.4)

一次 diff 内完成:14 方法签名 + 97 `yield*` + 14 回调改循环 + `runMain` 改驱动器 + tree `resumeWith`/`raiseHostReject` + **`vm.js` 4 处边界适配(S6b,ADR §7.1)**
(S2b)+ **`dispatchDepth` 守卫(唯一守卫位 = `callMethod`)** + `M4021` 退役 + 清单翻转 + §133。

**顺序纪律**:每改一个方法签名立刻 `node tests/tree_gen_skeleton.mjs --check`(静态比对不需要代码可运行);
全部翻完 → `--check` 绿 → **再**跑套件。**先清单后行为,不能反。**

### 22.5 subagent 分派记录(每个任务:实现者 → 新 code-reviewer → 修复 → 提交)

**波次 1(并发,文件不相交 → 干扰为零)**

| 任务 | Agent | 独占文件 | 内容 | 验收 |
|---|---|---|---|---|
| **W1-A** 宿主核心下沉 | `host-core` | `src/interp.js` `src/vm.js` | §22.3 P1-1…P1-5 | 2192 逐字绿 + fuzz 0 + 清单漂移解释 |
| **W1-B** §133 语料 | `gen-fixtures` | `tests/fixtures/gen/**`(新目录) | 按 ADR §12 A1–A10 写 `.ming` 程序 + 宿主端口模块 + README 映射表 | 每个 `ming check` 干净;宿主模块能 `import()` 且有 `protocol` |

> 为什么这两件能并发:W1-A 只碰 `src/`;W1-B 只碰新目录,不碰 `tests/run.mjs`、不碰清单。**零共享文件。**

**波次 1 之后**:各派一个**新** code-reviewer(不共享上下文)独立审查 → 有问题就地修 → 提交。
**波次 2**:阶段二(单 agent,独占 `src/` 与清单与 §133),因为它是原子 diff。

### 22.6 状态

| 阶段 | 状态 |
|---|---|
| ADR-033 + §21 合同 | ✅ v1.25.0 |
| S2b 裁决(`gen.throw` 注入) | ✅ 已落盘;**v1.26.0 实施期发现更优解**(挂起点在 `Await`,`raiseHostReject` 用 `gen.throw`,自然满足) |
| 阶段一(W1-A 宿主核心下沉) | ✅ 已交付(审查 REQUEST_CHANGES → 修复轮已落实) |
| 阶段一语料(W1-B) | ✅ 已交付(15 文件;实测见 §22.7) |
| 阶段二(原子生成器化) | ✅ **已交付 v1.26.0**(审查 REQUEST_CHANGES → M4020/5 MINOR 全部落实) |
### 22.7 W1-B 语料的实测发现(两条**推翻原稿**的事实,已回填 ADR)

〔实测 2026-12-10,15 个文件落 `tests/fixtures/gen/`〕

| # | 发现 | 影响 |
|---|---|---|
| 1 | **HOF 回调内 `await` 在 check 期即 `M3002`**(lambda 的 fn 类型不带效果:「map 需要 (T) -> U 函数,实际 (i64) -> i64 with host, async」) | A5 的**字面形态语言面不可达** → 改成 A5(B-a 可达)+ A5′(白盒 B-b)。ADR §5.2 已登记 |
| 2 | **`M4024` 的真实可达形态是「方法体」**:`main → 方法 d → helper → await` 在 VM 上确实抛 M4024 | tree 若照连续 `yield*` 链实现会**成功挂起** → 与 VM **分歧**。原稿 `callbackDepth`(所有闭包)堵不住这一半,且会把 `await_chain_three_deep`(main→f→g,VM 正常)判成**假 M4024** → 机制改为 `dispatchDepth`(ADR §5.1) |

其余实测口径(供第二步写断言时直接用,**不要重算**):

- **VM 腿黄金值**:`a4_await_macrotask`→`5`;`a4_await_microtask`→`6`;`a3_value_positions`→`21\n10` + **exit 11**;
  `await_chain_three_deep`→`14`;`multi_await_order`→`10\n3\nok!`;`try_propagate_across_await`→`20\nodd`;
  `early_return_result_await`→`neg\n3`;`a8_consumed_out_of_order`→`2\n3`;`ctrl_sync_port_golden`→`neg\n30`。
- **零重放计数**:`MING_GEN_HOST_COUNT=1` 时 `a7_zero_replay_count` 的 stderr 是
  `gen-host: calls ... count=2`(VM 实测)。**tree 今天 = 1**(第一个 `await` 即 M4021),生成器化后必须变 **2** —— 这是 A7 的现成判据。
- **`M4026` / `M4022` 逐字**:`a8_abandoned_future` 与 `s2b_reject_port` 在 VM 上已产出逐字消息,可直接当黄金。
- **`W3101` 伴随**:未消费 future 的形态必然带 `W3101[unused-variable]`(exit 仍 0)→ 断言要**按 `M4026` 行定位**,别取 stderr 首行。

### 22.8 波次 1 结果与审查处置

**两个实现 agent + 两个独立 reviewer + 两个修复 agent**（全部 fresh context,审查者不参与实现）。

| 任务 | Agent | 交付 | 独立审查 | 处置 |
|---|---|---|---|---|
| W1-A 宿主核心下沉 | `host-core` | `src/interp.js` +113 / `src/vm.js` −99;5 项 P1-1…P1-5;清单 leaves 65→69 | `reviewer-w1a`:**REQUEST_CHANGES**(0 BLOCKER / **2 MAJOR** / 7 MINOR) | `host-core-fix` 修 MAJOR-2 + 2 MINOR;合同文本由架构师改 |
| W1-B §133 语料 | `gen-fixtures` | 15 文件(`tests/fixtures/gen/`) | `reviewer-w1b`:**REQUEST_CHANGES**(0 BLOCKER / **1 MAJOR** / 4 MINOR) | `fixtures-fix` 全修 |

#### W1-A 审查结论的关键几条(已独立复核)

| 项 | 结论 |
|---|---|
| 行为中性 | **成立**:全量 `2192 通过,0 失败`;`hostRejectMessage` 逐字节相同;`hostReadyValue`/`checkAbandonedHostFutures` sha 相同;句柄字段名/默认值/顺序逐字一致 |
| `reqId` 领号位 | **原地未动**(实测 `now(1)` 同步 + `await later(2)` ⇒ `reqId=2`,证明同步端口也吃号 —— 搬进 reserve 就会前移,`v129.1/v131.1/v129.4` 全部以该数字为锚) |
| `M4025` 仍在派发前 | **成立**(注入 limit=2、三次派发 ⇒ 宿主调用计数=2,第 3 个未派发) |
| `hostReservePending` 内第二次判定 | **现行协议下不可达(死门)**,但**保留**:它只防表溢出,**不恢复**"宿主未收到第 N+1 个请求"的副作用纪律。注释已改成事实描述 |
| **ADR §5.1 的映射** | **成立**(关键票:`chain` 的 `pausedDriverDepth=1`、`method` 的 `=2`;`OP.CALL` 乃蹦床化,不经 `callCompiled`) |

#### W1-B 审查推翻的一条(重要)

`main → 方法体 → await`(**无中间普通函数**)在 **VM 腿**上得到的是 tree 的 **`M4021`** —— 因为
`impl` 方法体不进字节码,`callMethod → callUser` 的 `indexOfEntry` 未命中 → **回落 `super.callUser`**。
于是 §7 的委派源是**四处**(原稿三处),且第二步会把该形态从 `M4021` **翻成 `M4024`** ——
已作为 **§8.1** 写入 ADR,并由 `a5_method_direct_await.ming` 钉住。

#### 处置表(全部落实,无遗留 BLOCKER/MAJOR)

| 编号 | 内容 | 处置 |
|---|---|---|
| MAJOR-1(W1-B) | §7 委派源漏第 4 处;`M4021→M4024` 码变化未登记 | ✅ ADR §7 补表 + 新增 **§8.1** + 新语料 `a5_method_direct_await.ming` |
| MAJOR-1(W1-A) | B-b 边界清单与源码不符(`sort` 无回调;真实 4 处 = `sort_by/map/filter/fold`),且与 B-a 冗余 | ✅ §5.1 改为**唯一守卫位 = `callMethod`**,4 处只作静态改写工作量;§6 判据同步 |
| MAJOR-2(W1-A) | `hostReservePending` 不收 `hr`,`kind/spec` 默认值留在调用点 → 第三份事实(漏传 `spec` 会静默丢窄型归一) | ✅ `host-core-fix`:签名收 `hr`,默认值进内部;补 `u8` 越界 → `M4002` 白盒证据 |
| MINOR(W1-A) 1/2 | §5.1 行号漂移、"两处派发"不严谨、`pausedDriverDepth` 量纲差 1 | ✅ 改引**符号名**;补第 3 条通道(`callValue` wasm 回落);写明 `= 1 + 嵌套数` |
| MINOR(W1-A) 3 | 第二次判定注释过强 | ✅ 改事实描述(见上表) |
| MINOR(W1-A) 4 | 4 份"违反宿主协议"文本 + tree ⑤⑥ 归一仍是第二份 | ⚠ **部分修**:tree 同步 throw 改用 `hostRejectMessage`;⑤⑥ **不统一**(裁:统一会改变语义 —— tree 用 `declaredSpecOfTy` 算 `decl` 做 64 位宽度校验,VM 句柄不存 `decl` 故不做,属**既有分歧**,登记见 §22.9) |
| MINOR(W1-B) 1–4 | `--tree` 的 `count` 值、待裁决缺现状、树腿码分布不准、`a5_hof` 3 条诊断 | ✅ README 全部改写 |

### 22.9 已知项登记(本轮**故意不修**,防"顺手")

| # | 项 | 为什么不做 |
|---|---|---|
| 1 | tree 的 `callHostPortTree` ⑤⑥ 归一与基类 `hostReadyValue` **不等价**(tree 做 64 位宽度校验,VM 注入路径不做) | 统一会**改变语义**(某类端口返回会从 Ok 变 `M4002` 或反之)。属既有分歧,需独立 ADR 裁决"哪边对" |
| 2 | `M4022` 的四条文本仍在 `interp.js` 分散(`throw` / 读 `.then` / 协议不符 / 越界) | 只有 `throw` 一条与 `hostRejectMessage` 逐字相同(已收编);其余**文本本来就不同**,合并会改消息 |
| 3 | `hostPorts` 默认值仍两处(`interp.js` 与 `vm.js`,都是 `?? null`) | 值相同、无分歧;合并只是整洁,不带来安全 |
| 4 | ~~`hostReqSeq` 仍 VM 专属~~ **已下沉基类**(v1.26.0:实测 `tree:true` 时原为 `undefined`,`++undefined = NaN` —— 生成器化后立刻是 NaN `reqId`,故必须下沉) | 已在波次 2 修掉,不再是已知项 |
| 5 | A9 的"CLI 触达性" | 已按审查修正:方法体委派 CLI 可达,另三源(`eval`/wasm/`sync`)才是白盒 |

### 22.10 实施期第一发现:§7 的空白(已裁决 O1,ADR §7.1)

**`gen-impl` 的第一件事就撞上了合同空白,并且它拒绝自己签一个字 —— 这是对的。**

**发现(架构师已复核源码)**:VM 字节码会**直接**调用即将生成器化的方法,期望**值**:

| 位置 | 代码 | 生成器化后 |
|---|---|---|
| `execLoopCore` · `OP.CALLMETHOD` | `stack.push(this.callMethod(...))` | 操作数栈被 push 一个 generator |
| `callValue` · `fnref` 防御支 | `return this.callUser(...)` | 返回值变成 generator |

反向同样炸:树生成器链 `yield* this.callClosure(...)`,而 `VMInterp.callClosure` 返回**值** ⇒
`TypeError: object is not iterable`(实测)。且 VM 腿上 `v.map`/`v.len`/`impl` 方法体**确实**进入基类
`callMethod`/`callUser`(实测 `tree entries hit: [...]`)。

**裁决 O1(已写入 ADR §7.1 S6b)**:在两种形状相遇的边界放两个**模块级**适配器
(`genOfValue` / `driveTreeGen`),落点**穷举 6 处、跨 3 文件**(`vm.js` 4 + `compiler.js` 1 + `repl.js` 1)。

**三条实施期必须遵守的细节**(写进 ADR §7.1,否则静默故障):

1. `driveTreeGen` 抛 `M4024` 前**先 `gen.return()`** —— 否则悬挂的 `finally`(尤其 `dispatchDepth--`)
   永不执行,`ming test` 的子实例/`eval` 内层会残留 `dispatchDepth > 0`,之后**每次**挂起都假 M4024。
2. `M4024_MSG` 单一来源(`interp.js` 导出,三处引)。
3. `M4024` 判定在**宿主调用之后**(先派发 → reserve → 判 → `delete` 再抛),保 `MING_GEN_HOST_COUNT` 与 VM 一致。

**被否决的两条路(记录在案)**:

| 备选 | 否决理由 |
|---|---|
| 14 个方法做成 `*#私有生成器` + 公开普通驱动器 | `declaredGenerators` 14≠15;`this.#callUser(` 不被扫描 → 清单键**消失** → 98/97 全崩 |
| 让 VM 腿不再进树代码(impl 方法体编进字节码) | 独立 ADR + 独立版本;§5.1/§7 不允许顺手做 |

**顺带查出的潜伏项(已确认)**:`tree:true` 时 `hostReqSeq = undefined`(vm.js 构造器 `tree` 早退),
`++undefined = NaN` —— 今天 tree 不挂起所以从未暴露,生成器化后立刻是 NaN `reqId`。
**必须**在基类构造器初始化(与 §22.3 P1-2 同批)。

**数字口径更新**:`resumeWith`/`raiseHostReject` 必须挂在 `class Interp`(`bin/ming.js` 的 `--tree` 是 `new Interp`)
⇒ `leaves 69 → 71`;§132 v132.1 的目标数字 = **71 / 97 / 1 / 15 / 0**。

### 22.11 波次 2 结果:tree 真挂起已交付(v1.26.0)

| 项 | 结果 |
|---|---|
| 14 方法 → `function*` | ✅ |
| 97 个 `yield*` | ✅ 清单 `yieldStar 97 / false 1`(唯一 false = `runMain｜callUser｜1`) |
| 14 处回调 → 显式 `for` | ✅ `callback 剩余 0` |
| `runMain` 驱动器 | ✅ `#pump` 私有;主求值体生成器 = 它里面那一个 `callUser`(R1 形状不变) |
| 挂起形状 | ✅ **ADR-032 模型**(调用处建句柄 / `Await` 挂起),非原指令的"调用处挂起" |
| 边界适配器 | ✅ **6 处 / 3 文件**(vm 4 + compiler 1 + repl 1) |
| `M4021` 退役 | ✅ 零发射;码号保留不复用 |
| `M4020` 补 tree 腿 | ✅ 审查 MAJOR-1(fail-open)修掉 |
| §133 | ✅ **29 条** |
| 全量 | ✅ **2224 / 0** |

**实施期的三条方法论收获(值得留在纸上)**:

1. **架构师的"穷举"不可信**:§7.1 我写「4 处」,实施者撞出 ⑤(`compiler.js`),我复扫又找出 ⑥(`repl.js`)。
   结论已写进 ADR §7.1:**A11 的锁必须扫全仓库**,不能只锁我以为的那一个文件。
2. **我自己 spec 写错过一次**:我要求挂起点放在 `callHostPortTree`,导致 tree 里「未消费 future」**结构性不可达**、
   永不 settle 的端口会**挂死**。实施者如实报告,我按 ADR-032 模型纠正 —— 这是"agent 拒绝顺从"救回来的。
3. **机械改动必须机器验证**:实施者用脚本插 97 个 `yield*`,行号基准搞错(0 基 vs 1 基),96 个全部错位一行,
   产生**语法合法但语义错**的形态(`returnyield* this.evalField(…)` 静默丢一层求值)。靠 `node --check` +
   清单「调用点 99 / 回调 1」发现并恢复。**教训:大规模机械插入必须有"插入点前置断言"**,不能只靠事后检查。


## 23. pomarlang 对照与下一步行动方案(2026-12-16)

> 来源:<https://bbodi.github.io/pomarlang/> · <https://github.com/bbodi/pomarlang>(v0.1.0,zlib)。
> 目的:**看别人做对了什么、我们该改什么**;不追噱头,不破坏既有承诺。本节只写方案,不改代码。

### 23.1 pomarlang 是什么

一个**面向 AI 代理的小型系统语言**:C99 编译的单个二进制(无 LLVM、无依赖),native + wasm32。
三条优先级(原文):**编译速度优先 → 调用点局部真相第二 → 零隐式行为第三**。

关键事实(来自其官网与 `doc/guide.md`、`AGENTS.md`):

- **编译预算当一等公民**:5 万行 `check` ≈ 29 ms / 29 MB;debug 全构建 ≈ 48 ms / 48 MB;明说目标是"多智能体并行工作树不 OOM"。
- **调用点可 grep**:`set`(写)、`&mut`/`mut`(可变借用)、`own`(线性资源移交)、`#alloc`(OS 分配)、`#unsafe`(FFI/裸操作/全局写)、`orelse`(早退)全部在**调用/写入点**有标记;无标记的调用不改任何状态。
- **线性 `own` 句柄**:`File`/`Conn`/`Thread`/`mem::Temp` 每条路径必须 `close(own x)`,故意泄漏要写 `detach`;明确不做 `defer`/RAII。
- **内存按构造可控**:`#alloc` 把 OS 预留隔离到启动;热循环跑在固定 cap 的 arena/heap;`POMAR_MEMREPORT`/`--memtrace`。
- **面小、文档有预算**:完整语言指南 `<1000 行`、`AGENTS.md <160 行`——**由测试套件强制**;每模块有 `pomar api`(签名 + `panics:`/`cost:` 行)。
- **AI 工作流**:`pomar check . --watch --deny-warnings`、`pomar doctor`、`pomar test .`(Go 式 `_test.pmr`,**每测试独立进程 + 超时**)、`pomar fmt`(写前重解析并比对 token,失败则拒绝)。
- **刻意不做**:闭包/方法/继承/trait 求解、RAII/defer、借用检查器、生命周期标注、构建文件目录即项目、`pomar build --target web` 直接产网页。
- **它的自认短板**:无借用检查器 ⇒ 悬垂/双重释放仍可能(用调试期 `PROT_NONE` 陷阱 + 完整 panic 栈兜)。

### 23.2 事实对照(证据驱动)

> 计时口径:Ming 本机 Windows/Node v24;Pomar 官方数据(其页面为 24 核 Linux),**不是严格同条件**,只作量级参照。

| 维度 | Ming v1.26.0 | pomarlang v0.1.0 | 判定 |
|---|---|---|---|
| 实现与运行依赖 | Node ≥18 零依赖;`src/` 约 33k 行 JS + 约 39k 行测试 | C99 单二进制 + 运行时,无依赖 | 各有取舍;Pomar 分发更简单 |
| `version` 启动 | **79 ms** | 无运行时,单二进制 | Pomar 低一个量级 |
| `check` 50k 行 | **286 ms**(含 79 ms 启动) | 前端约 29 ms | Pomar 领先约 10×;差距有一半是 Node 启动 |
| 峰值内存 | 未设预算/未测 | 48 MB | 我们缺"预算"这个产品属性 |
| 语言内核 | 值语义、无 null、显式 `mut`、效果系统(含参数化授权)、trait/泛型/闭包、async/await | `*mut` 指针、`own`、`?T`、错误集合、泛型、`#block` 内联;无闭包/方法/trait | **路线不同,不互相取代** |
| 调用点可见性 | `let mut` 声明 + `with` 效果在**签名** | `set/mut/own/#alloc/#unsafe/orelse` 在**调用点**,可 grep | Pomar 更彻底;我们**应学其"局部真相"理念,但不照搬语法** |
| 资源生命周期 | 值语义;**宿主 future 抛弃有 M4026**;无通用线性句柄 | `own` 线性句柄,编译器强制每条路径 close | **我们缺通用 `own`**(当前暴露句柄少,急迫性中) |
| 分配可见性/内存 | `--max-alloc`/`--max-steps`/`--max-ms` 配额;**无分配点可见性** | `#alloc` + arena + `--memtrace` + `POMAR_MEMREPORT` | Pomar 领先;我们缺"分配点/轨迹"面 |
| 诊断 | 稳定 M 码、`--json`、hint、`fix` 处方、W3xxx、三/四引擎逐字 | 一次报齐、最近名建议、习惯形状警告、`--deny-warnings`、完整 panic 栈、`#dump`/power assert | 旗鼓相当;**我们缺 `--deny-warnings`**;习惯警告/Power assert 可学 |
| 文档纪律 | GUIDE **3459** 行;AGENTS 174 行;docs 61 文件;docs_check 20 断言 | 指南 **<1000** 行、AGENTS **<160** 行(S、**套件强制**);`pomar api` 带 `panics:`/`cost:` | **我们落后**:无"单文件速查",无文档大小门禁 |
| 用户测试 | `test 块`,**只跑入口文件**;同进程子实例隔离;无目录发现 | `_test.pmr` 同目录,**`test .` 全发现**,每测试独立进程 + 超时,支持 `--run/-v/--list` | **我们落后**(工作流层) |
| 项目/模块 | `ming.toml` 项目模式、dist、内容寻址缓存、接口哈希 | 无构建文件,目录即项目,OS 后缀文件 | 各有取舍(我们有正式构建产物) |
| 标准库广度 | math/str/io/time/json/fs/net(serve,http,代理)/sync/rand/crypto/bin/re/fmt/log/path/env/unstr/mem + 浏览器 CDP 编排 | 46 模块:TLS/HTTP/gzip/base64/unicode16/集合(Set/Deque/BinaryHeap/BitSet)/iterator/flag/TUI/GL/SDL/raylib/stb/web/fetch/thread | Pomar 广度更大;**集合/unicode/压缩/flag 是我们的薄面** |
| 形式化/安全 | **契约 + 静态边界证明 + SMT 导出 + 运行时契约**;**污点 Untrusted + 净化族**;参数化效果授权;unsafe 仅 C | `#unsafe` 标记 + 默认无数据竞争承诺;无污点类型/契约证明 | **我们明显领先,是护城河** |
| 多后端语义合同 | tree / VM+wasm / C 腿**差分**+ fuzz(2224 项) | 单管线(tinygen/C) | **我们领先** |
| 异步 | async/await + 宿主 Future 桥 + 多挂起 + tree 真挂起 | 无 async/await(浏览器 `std/web` 帧循环 + 线程/通道) | **我们领先** |
| 格式化器安全 | `ming fmt --write/--check`;**未见写前往返守卫** | 写前重解析 + token/注释比对,不一致拒绝 | **我们可补一条硬保证** |
| 工具链命令 | run/check/test/fmt/doc/lsp/repl/build/cc/bridge/tools | doctor/check --watch/test/fmt/api/lsp | Pomar 有 **doctor / watch / api**;我们有 **build / cc / bridge / 自举工具** |
| 目标平台 | Node 可运行 + wasm 分层 + C 后端(需本机 gcc) | Linux/macOS/Windows/**Android**/wasm/**web**;`zig cc` 交叉 | Pomar 在交叉与 web 分发领先(非我们当前重心) |
| 语言指南之外的"给 AI 的纪律" | GUIDE §20(使用建议)+ AGENTS.md | `AGENTS.md` 一张"C 形状 → pomar 形式"转换表,把最常犯的错列成规则 | 值得学:把"常见错误 → 正确形式"固化成可执行清单 |

### 23.3 我们真正的短板(按影响排序)

1. **给代理的"单文件知识面"太大**:GUIDE 3459 行意味着任何代理都无法"读完整门语言";Pomar 用套件强制 <1000 行。<br>**影响**:代理只能靠片段猜测语义,错误率上升。**可修,且无需改语言。**
2. **项目级/模块级工作流缺失**:`ming check .` 直接报 `EISDIR`;`ming test` 只跑**入口文件**的 `test 块`、不接受目录;没有 `--watch`、`doctor`、`--deny-warnings`。<br>**影响**:多文件项目与库模块无法被完整检查/测试;AI 的"改 → 查 → 修"回路只能逐文件跑,慢且漏。
3. **编译/启动速度与内存没有"预算"意识**:79 ms 启动、286 ms 查 50k 行;没有 CI 基线、没有内存指标。<br>**影响**:多代理并发时放大;Pomar 把"轻"作为与正确性并列的卖点,而我们连数字都没公布。
4. **调用点局部真相偏弱**:效果在签名、分配不可见、资源移交不可见。<br>**影响**:读一行调用不知道它会不会 IO/分配/长期占用;Pomar 的 `#alloc`/`own`/`set` 直接可 grep。**我们不照搬语法,但应以工具/文档补足**(`ming api`/`ming explain`/LSP hover 显示 effects + panics + alloc)。
5. **无通用线性资源(`own`)**:当前 std 不暴露长生命周期句柄,所以急迫性中;一旦做流式文件/连接/线程句柄、或更多宿主资源,就会需要"编译器保证每条路径关闭"。
6. **std 的薄面**:集合(Set/Deque/BinaryHeap/BitSet)、unicode/utf8、base64/gzip、CLI flag 解析、iterator 适配器——这些直接决定代理"是写 std 调用还是手写易错代码"。
7. **没有"常见错误 → 正确形式"的机器可查清单**:Pomar 的 `AGENTS.md` 表既是文档又是代理纪律;我们只有 GUIDE §20 的 12 条建议,且没有 `--deny-warnings` 把警告当失败。

### 23.4 明确不采纳(防跑偏)

| Pomar 的做法 | 为什么不跟 |
|---|---|
| 去掉闭包/方法/trait/泛型求解 | Ming 已有并测试锁定;**trait 是用户类型方法体系** |
| 调用点强制 `set`/`&mut`/`own` 标记语法 | **破坏性语法变更**且与值语义模型不匹配(Ming 用 `let mut` + 值拷贝);用工具可见性替代 |
| 无借用检查器、`*mut` 裸指针 | Ming 的安全模型是**值语义 + 安全默认 + unsafe 仅 C**;不退 |
| arena/`#alloc` 作为语言原语 | 成本高、我们已有 `--max-alloc` 运行时配额;保留为候选研究,不列入近step |
| 操作符重载(`op::` 钩子) | Ming 明文不采纳(AGENTS 硬规则/设计立场) |
| 游戏/图形/TUI/SDL/raylib 绑定 | 非北星;`with ffi` 已可让用户自绑 |
| "无构建文件、目录即项目" | `ming.toml` + 缓存/接口哈希/可复现产物有真实价值 |
| 追 `<1000 行` 的方式 = 删语言特性 | 不做;改用**另写一个紧凑速查**(完整语言,不看 GUIDE)+ 大小门禁 |

### 23.5 行动方案(三波,逐项可验收)

#### Wave 1 — 代理回路与工程摩擦(无语言语义变更;建议先做)

| # | 事项 | 做法 | 验收 | 风险/边界 |
|---|---|---|---|---|
| **A1** | `--deny-warnings` | `check`/`test` 增加旗标:任何 W3xxx 警告 → exit 1(消息说明)。`--json` 协议不变,`ok` 语义按退出码 | 新分节测试:有 W 无 flag → exit 0;带 flag → exit 1;无 W → 0 | 低;不改诊断内容 |
| **A2** | `ming check .`(目录/项目) | 识别 `ming.toml` 或扫描目录:**所有 `.ming` 模块** + 测试文件;跳过 `.`/`_` 开头目录、`testdata`、`dist`;逐文件汇总 + `--json` | 目录含多模块 → 全部检查;有错者逐条报;`--json` 有 files/summary | 中;须与现有单文件路径/`ming build` 项目遍历口径一致(复用同一扫描函数) |
| **A3** | `ming test .` + 模块测试发现 | 允许目录;自动发现入口文件 `test 块` **与**同模块/同目录 `*_test.ming`(或约定的测试块);每测试已有子实例隔离,补**每测试超时**(`--timeout` / 复用 `--max-ms`)、`--list` | 新分节:`test .` 发现 ≥2 个模块的测试;超时用例具名失败;既有 `ming test <file>` 行为不变 | 中;测试文件约定须写进 GUIDE |
| **A4** | `ming doctor` | 检查:Node 版本、gcc/cc 探测、wasm 分层可用性、`docs_check`、项目配置;逐项 ✓/✗ + exit code;`--json` | 新分节:正常环境 exit 0;缺 gcc 时具名 but 不崩 | 低 |
| **A5** | `ming api <module> [name]` + `panics:`/`cost:` 文档约定 | 从现有 `ming doc` 数据输出模块 pub 表面(签名/效果)+ 首句 + `panics:`/`cost:`;为 std 每个 pub 补 `panics:`(可 `--check` 强制覆盖)| std 覆盖由 docs_check 断言;`ming api std.net http_get` 输出含 `panics:`/`cost:`;`grep panics:` 可枚举 std 暂停面 | 低-中;只加文档注释,不改语义 |
| **A6** | 文档预算与速查 | 新增 `docs/quickref.md`(完整语言,≤400 行,一页速查);docs_check 加**行数断言**;AGENTS.md 从 174 行压到 ≤160 | docs_check 新断言;代理能只读 quickref 写对 hello/闭包/match/效果 | 低;需与 GUIDE 事实一致(抽取校对) |
| **A7** | fmt 写前往返守卫 | `fmt --write` 前:重新解析结果,比较 token 流与注释流;不一致则拒绝并报错(不改文件) | 注入一个已知会改坏 token 的用例(或单元测)→ 拒写;正常 fmt 仍过既有测试 | 低-中;需 token 流可比对(现有 lexer 可用) |

#### Wave 2 — 语言体验与 std 补齐(需小 ADR / 跨版本)

| # | 事项 | 做法 | 验收 | 风险/边界 |
|---|---|---|---|---|
| **B1** | 调用点可见性(**工具**,不改语法) | `ming explain <file>:<line>` / `ming effects <file>`:列出该调用/函数的 effects、可能 panic 码、是否分配;LSP hover 同步 | 对 net/fs/分配/契约函数给出准确条目;三引擎无关(静态) | 中;须先做 effect/panic 数据抽取 |
| **B2** | 分配可观测 | `--mem-report` 或 `MING_ALLOC_TRACE=1`:按分配点 top-N、峰值、失败位置;与 `--max-alloc` 同一套计数口径 | 固定程序的报告稳定(确定性);不影响正常输出 | 中;三引擎计数口径要对齐(既有 `chargeAllocBytes` 已有) |
| **B3** | std 补齐(优先级) | ① `std.collections`(Set/Deque/BinaryHeap/BitSet)② `std.utf8`/`std.unicode` ③ `base64`/`gzip`(或 `std.compress`)④ CLI flag 解析 ⑤ iterator 适配器 | 每个:三引擎一致 + 差分 fuzz + GUIDE + 测试 | 高成本;按需一项项做,别一次铺开 |
| **B4** | 线性资源 `own` | **先写 ADR**:给新暴露句柄(`std.fs.File`/`std.net.Conn`/线程 join 句柄之一)引入 `own` 类型;编译器路径完整 close;`detach` 显式泄漏;与三引擎/差分合同对齐 | ADR 通过 → 实现 + 测试 + fuzz | 高;**需独立 ADR**,不预支 |
| **B5** | `check --watch` / 常驻 daemon | `--watch` 简单文件监听(仅开发用);或提供 `ming lsp` 复用常驻进程**摊薄 Node 启动** | 改文件后自动重查;退出码/协议稳定 | 中;watch 非确定性,不进测试确定性口径 |

#### Wave 3 — 战略与可见度(独立裁决)

| # | 事项 | 说明 | 何时做 |
|---|---|---|---|
| **C1** | 编译/内存预算进 CI | `ming perf` 基线(启动/check 50k/峰值)；目标(建议:启动 ≤50 ms、check 50k ≤200 ms、RSS ≤150 MB);手段:懒加载、单可执行(Node SEA)、增量/缓存 | 做完 Wave 1 后 |
| **C2** | Web/WASM 独立目标 + 在线 playground | 当前 wasm 是执行层,非独立产物;`--target web` 产 index.html+pomar.js+wasm 是对外可见度利器 | 需立项 |
| **C3** | 交叉编译目标(zig cc 风格) | C 后端目前用本机 gcc;跨平台分发才需要 | 需求驱动 |
| **C4** | `ming-mcp`(MCP 服务器) | 把 check/run/test/api 暴露给 agent(直接对齐"AI 原生"卖点,也对接本机 DSH/zcode) | 需立项 |

### 23.6 优先级依据与建议的第一步

**先做 Wave 1(A1–A7)**:不改语言语义、不改既有合同(交付前 2224 项,交付后 2306 项)、全部可增量验收;收益直接落在"代理生成→检查→修正"回路。
Wave 1 里若只能先做两件:**A2(`check .`)** 与 **A5(`ming api` + `panics:`/`cost:`)**——前者决定多模块项目能否被检查,后者决定 std 的"会 panic/花多少"能否被一次查清。
Wave 2 的 **B3(std)** 与 **B4(`own`)** 需要各自 ADR/需求证据;不预支。

### 23.7 状态

| 项 | 状态 |
|---|---|
| §23 对照与方案落盘 | ✅ 2026-12-16 |
| Wave 1 A1–A7 | ✅ 2026-12-16 已交付（A1–A4+A6 = `d14d74d`；A5+A7 = 后续提交；独立审查两轮/复核 APPROVE；全量 2306/0；docs_check 26/26） |
| Wave 2 B1–B5 | ✅ 2026-12-17：B1 explain/effects/hover（§137）、B2 分配可观测（ADR-034/§138）、B5 check --watch（§139）已交付；B4 线性资源 ADR-035 已批准（建议推迟，待维护者裁决）；B3 std 补齐 ADR-036 已批准——T1 `std.base64`/`std.utf8`/`std.unicode` 已交付（§140）、T3 `std.compress` 已交付（§141）、T4 `std.flag` 已交付（§142）、T5 Vec 急切迭代器 `take/skip/enumerate/zip` 已交付（§143），现行 24 模块/142 函数/19 override；T2 collections **Option C** 已交付（§144：Vec 最大堆 `heap_push/heap_pop/heap_peek/heapify`、`Vec[u8]` 小端位操作 `bit_set/bit_clear/bit_test/bit_count`、Set-on-Map 文档化（键限 str/bool/f64；Map.add/remove 未做）；2510/0）；ADR-036 §5.10 fuzz 生成器扩展已交付（`tests/fuzz.mjs` wide 族 `tbase64`/`tutf8`/`tcompress`/`tflag`，主 rng 流不改、wasm/cc 族源码不变；`--stats` 输出形态覆盖；44044×40 与 20261109×120 0 分歧） |
| Wave 3 C1–C4 | ✅ 2026-12-18：C1 `ming perf`（§145）、C3 `ming cc --target/--target-list`（§146）、C2 `ming build --target web`（§147）、C4 `ming-mcp`（`docs/mcp.md` + `tests/mcp_test.mjs` 73 项，独立脚本）已交付；全量 2580/0；C1/C3 独立审查 APPROVE，C4 首轮 REQUEST_CHANGES→修复→lead 复测通过，C2 模块/CLI 测试 104+22 且 lead 手工抽验通过（独立审查因 504 未完成） |

## 24. Wave 2 第一阶段: B1 调用点可见性(explain / effects / LSP hover)

> §23.5 B1 的详细执行计划(架构决策 2026-12-16)。**纯静态分析,不改语言语义、不新增诊断码。**

### 24.1 目标

把"调用点局部真相"做成可查询:无需读实现即可知道一个调用/函数的 effects、std 的 `panics:`/`cost:`。
不做语法变更(拒绝 Pomar 的调用点标记语法);用查询工具 + LSP hover 补足。

### 24.2 新模块 `src/explain.js`(纯函数、确定性、零依赖)

- `effectsOfFile(file, src)` → `{ok, functions:[{name, line, signature, effects:[...]}]}`:
  - 列出文件顶层 `fn`(含 impl 方法可选);`effects` = 声明 effects(排序保持声明序);`signature` 用 `checker.typeStr` 渲染(与 `ming doc`/`ming api` 同口径)。
  - 语法错误 → `{ok:false, error}`。
- `explainAt(file, src, line, col?)` → `{ok, found, kind, callee, signature, effects:[...], panics:[...], cost, note?}`:
  - 定位:AST 遍历所有 `Call` 节点,取 span 包含 (line,col) 的**最内层**调用(span 按排他端:endCol 不含——`f(g(x))` 中 inner 的 `)` 归 inner、outer 的 `)` 归 outer、调用后一列不属任何调用)。col 省略时按该行取最内层调用(多个并列取**源码序第一个**)。
  - 解析:① 同文件顶层 `fn`(裸 `Ident` 被调名)→ kind `'fn'`;② std 函数(**仅** `use std.<mod>` / `use std.<mod> as 别名` 绑定,或根命名空间 `std.<mod>.<fn>`)→ kind `'std'`,数据来自 `STD_MODULES` + `src/stdmeta.js`(`renderSignature`/`effectsOf`/`panics`/`cost`);未导入的 `<mod>.<fn>` 不得隐式解析(→ unresolved + note);③ 内建(如 `print`)→ kind `'builtin'`(effects 来自 `BUILTIN_FNS` 单一事实来源);④ 宿主端口 `host fn` → kind `'hostfn'`(effects `host`/`async`,panics/cost null,note);⑤ 其他(方法调用/未知名)→ kind `'unresolved'`,note 说明。
  - **词法遮蔽**:局部 `let`/参数/块级本地 `fn`/for 变量同名遮蔽时不得解析为 std 或 builtin(返回 unresolved + note;本地 fn 可解析则用其签名)。
  - 同名顶层 `fn` 重复(本应 M3009)不得静默取第一个 → unresolved + note。
  - 本地函数的 panics/cost 无静态元数据 → `panics:null,cost:null`,note 说明"用户函数无静态元数据,见源码/`ming api` 仅覆盖 std"。
  - 位置无调用 → `{ok:true, found:false}`;line<1 / col<1(库层与 CLI 一致)→ `{ok:false,error}`。
  - 解析/词法错误 → `{ok:false, error}`。

### 24.3 CLI 契约(`bin/ming.js`)

- `ming explain <file>:<line>[:<col>] [--json]`
  - 行/列 1 基(与诊断一致);格式错误/文件不存在/无调用 → exit 1 具名错误(JSON:`{ok:false,error}`)。
  - 文本输出:
    ```
    <file>:<line>:<col>  <kind> <callee>
      signature: ...
      effects:   io, fs            (无 → 无)
      panics:    M3056(...), ...   (无数据 → (无静态元数据))
      cost:      ...
    ```
- `ming effects <file> [--json]`
  - 文本输出每函数一行:`<line>  <name>: <effects 或无>` 或签名+effect;`--json`: `{ok,file,functions:[{name,line,signature,effects}]}`。
- 旗标纪律:`explain`/`effects` 加入 `HOST_IRRELEVANT_CMDS`;未知旗标/多余位置参数具名拒绝;`--json` 输出纯 JSON。
- usage 文案更新。

### 24.4 LSP hover 同步(`src/lsp.js`)

- hover 位置命中 std 函数调用(解析 AST 找最内层 Call,解析规则同 explain)时,返回 signature + `effects:` + `panics:` + `cost:`(调用位置优先于外层 FnDecl);既有本地符号 hover 路径**逐字不变**(无命中时原本返回 null;新路径仅补充)。解析失败静默回退 null。

### 24.5 测试与验收

- `tests/run.mjs` 新分节 **§137**(`PAR_GROUPS` 组 3 登记 `'137'` + 文件头组布局注释):
  - `ming explain` 本地函数(std 调用点?)、std 函数(`net.http_get`)、无调用位置、坏 file:line 格式、文件不存在、`--json` 结构;
  - `ming effects` 文本/JSON(含多函数、无 effect 函数);
  - 参数纪律(未知旗标/多余参数/--host);
  - `src/explain.js` 直接 import 的单测(定位最内层调用、解析 std/local、错误形态)。
  - LSP hover std:若可复用现有 LSP 测试脚手架则加断言,否则报告并登记边界。
- 验收:`node tests/run.mjs --groups` 通过(137 节);定向 §137 通过;`node tests/run.mjs --parallel` 全量 0 失败;`node tests/docs_check.mjs` 全绿(26 项)。
- 文档:`GUIDE.md` §19 工具链表 + usage + 修订记录 v1.26.x 条目追加 B1;不写未交付内容。
- 硬约束:不改语言语义、不新增诊断码、不引入依赖、确定性输出。

### 24.6 状态

| 项 | 状态 |
|---|---|
| B1 explain/effects/hover | ✅ 2026-12-17 已交付（审查三轮 APPROVE；全量 2352/0；docs_check 26/26；§137 46 check；含审查裁决：词法遮蔽不误析（含包装节点）、span 排他端、未 use 的 std 不隐式解析、`use std.x as std` 别名、host fn 纳入、同名重复不静默、行模式并列取源码序） |
| B2 分配可观测 | ✅ 2026-12-17 已交付（ADR-034 已批准；`--mem-report` / `MING_ALLOC_TRACE=1`；全量 2388/0；§138 36 check；审查 APPROVE） |
| B4 线性资源 `own` | ✅ ADR-035 已批准（`docs/adr-035-linear-resources.md`，513 行；裁决=推迟 Defer，待维护者裁决；零实现改动） |
| B5 `check --watch` | ✅ 2026-12-17 已交付（plan §25；§139 13 check；全量 2401/0；审查两轮 APPROVE） |

## 25. Wave 2 第二阶段: B5 `ming check --watch`(开发期文件监听)

> §23.5 B5 的执行契约(架构决策 2026-12-17)。仅开发期便利功能;**watch 非确定性,不进测试确定性口径**。

### 25.1 范围

- `ming check <inputs...> --watch`:先做一次检查(与普通 `ming check` 同一逻辑/输出/诊断),随后保持进程监听文件变更并重新检查(每次变更重新渲染同样输出)。
- 监听对象:命令行给出的文件所在目录/目录参数自身(递归;过滤 `.ming`、`ming.toml`、以及已检查文件;忽略 `.` 开头目录/node_modules/dist/.ming-cache/testdata)。
- 去抖:变更事件聚合 ~100ms(避免编辑器多次写入触发多次检查)。
- 不退出:即使检查有 error 也继续监听;`Ctrl+C`(SIGINT)退出 0。每次重检查前打印分隔头(含 `[watch]` 标记与变更文件)——输出**不承诺确定性**。
- `--watch` 仅 `check` 接受;与 `--json` **互斥**(具名错误 exit 1,避免破坏 JSON 协议);其它命令带 `--watch` 具名拒绝 exit 1。
- usage 文案补 `--watch`。

### 25.2 边界(如实登记)

- Node `fs.watch(..., {recursive:true})` 在 Windows/macOS 可用;若平台不支持(throw),退化为对目录本身的非递归监听(文档说明);不承诺跨平台完整递归。
- 不做守护进程/daemon/`lsp` 复用(另项)。
- 退出码:watch 模式运行期间不因诊断退出;正常 SIGINT 退出 0。

### 25.3 测试(`tests/run.mjs` §139,`PAR_GROUPS` 组 3)

- 进程内/子进程启动 `check <file> --watch`,等待初始输出(含 `[watch]` 启动头与结果行),在 ~10s 内修改源文件(写一次),等待第二次输出(新结果)后结束进程;断言确实重新检查(输出来源变化)、进程在无变更时保持存活。
- `check f.ming --watch --json` → exit 1 具名错误;`test f.ming --watch`/`run f.ming --watch` 等 → exit 1 具名拒绝。
- 非 watch 路径的 `check` 既有输出/退出码零变化。
- 测试须容忍高负载:轮询等待输出出现并给足超时(如 15s),结束后清理进程/临时目录,避免残留子进程。

### 25.4 验收

- `node tests/run.mjs --groups`(4 组 / 139 节);§139 定向通过;全量 `--parallel` 0 失败;`docs_check` 26/26。
- GUIDE §19 + 修订记录 v1.26.x 追加 B5;`docs/quickref.md` 的 check 行加 `--watch`(保持 ≤400 行)。

### 25.5 状态

| 项 | 状态 |
|---|---|
| B5 `check --watch` | ✅ 2026-12-17 已交付（§139 13 check；全量 2401/0；两轮独立审查 APPROVE；含审查修复：前置 fatal 错误不进入监听、不存在输入路径 exit 1、项目模式支持 watch 并重读 ming.toml、`_` 目录忽略、坏清单 M5001 具名错误（顺带修 projectEntry 在 loadCore 前调 formatDiag 的 TypeError）、watcher 先建后首检消除追赶窗口） |

## 26. Wave 3 执行契约: C1–C4(2026-12-18)

> 维护者已批准 Wave 3 C1–C4(2026-12-18: "做吧")。每项独立可回滚;新增测试分节 §145(perf)/§146(crosstarget)/§147(web) 登记 `PAR_GROUPS` 组 3;C4 的 MCP 测试保持独立脚本 `tests/mcp_test.mjs`(未并入 run.mjs 分节,以免与 stdio 长驻会话/流式协议测试混杂)。

### 26.1 C1 性能/内存预算

- **新模块 `src/perf.js`** + `bin/ming.js perf [--json] [--quick] [--gate] [--write-baseline] [--count N] [--limit-startup-ms N] [--limit-check-ms N] [--limit-rss-mb N]`:
  - metrics:`node_boot_ms`(`node -e 0` 中位)、`startup_ms`(`ming version` 中位)、`startup_overhead_ms`(=startup−node_boot)、`check_50k_ms`(生成确定性 50k 行 `.ming` 临时文件: 1 行 `let mut x = 0;` + 25,000 行 `x = x + i;` ≈ 25k 行? 定义为 **50,000 条赋值语句**的 fixture、`ming check` 中位)、`run_hello_ms`、`peak_rss_mb`(check 50k 子进程 `process.resourceUsage().maxRSS`,KB→MB; 由 bin/ming.js 的 `MING_PERF_RSS=1` 退出钩子或等效方式上报 stderr)。
  - **基线/门禁**:`tests/perf.baseline.json`(日期/Node/Ming 版本/阈值,阈值=实测×余量);`--gate` 比较阈值→ breach exit 1 具名 FAIL,通过 exit 0;`--write-baseline` 重写(full 模式)。CI(`.github/workflows/ci.yml`)增加 perf 步骤。
  - **测试 §145**:`perf --quick --json` 键集/正数/临时文件清理;`--gate` + `--limit-*` 注入极小值 → exit 1 具名失败、极大值 → exit 0;`--write-baseline <path>` 不写仓库默认路径(临时路径);不含时间戳干扰 JSON 稳定性(除 measured 数)。
- **P4-0 扩展状态（2026-12-28，未发布）**：`src/perf.js` 6→16 指标（新增 10 项趋势只读，不入门禁；schema `ming-perf-baseline-v1` 与 `--json` 顶层 7 键不变）、新增零依赖 `scripts/perf-mcp-driver.mjs`（MCP warm）、§145 25→33（总 2910→2918）、`perf_trend` 自检 30→32、`tests/perf.baseline.json` 重生成（date 2026-12-28/ming 1.27.3/full 16 指标；旧 6 项沿用上一基线（2026-12-19）值/阈值（未在本次重测；仅 `peak_rss_mb` 为保守高态 248MB/限 323，现测 185MB），新 10 项当次实测）；详见 GUIDE §24 与 `docs/plan.md` §33。
- **P4-2 首个内存切片状态（2026-12-28，未发布）**：`src/lexer.js` 运算符首/次字符表（`initOpsTables()` 首次 Lexer 惰性构建单例；删每 token slice 死分配）+ per-Lexer 标识符/整数 clean 串驻留 + 仅含 `_` 才 replace + 冻结共享 `DEFAULT_INT_EXTRA`/`DEFAULT_FLOAT_EXTRA`（显式后缀独立）；`src/diag.js` 源码行缓存惰性化（只存 raw `src`、首摘录才 split 并替换条目；覆盖语义修正原 first-write-wins——同名再 `cacheSourceLines` 现覆盖旧行缓存，利于 REPL/eval 重查同一路径新源码，`clearSourceCache` 同步清空）；`src/typestr.js` `resolveT` 容忍 null/undefined + `src/checker.js` checkExprInner 去每表达式 Map 与 105 行/109 处只读 `resolveT(..., new Map())` 省略 binds（写路径仍真实 Map）；§161 4→7（总 2918→2921）；语料输出/lex+AST hash 逐字节一致、fuzz 44044×40 0 分歧、docs_check 30/30、known_defects 18、coverage_gate_test 49/49；探针 lex GC 后堆 45.2→41.9 MB / parse 峰值 157.4–160.2→151.3–152.4 MB / 1k Map 11,038→3,046；详见 GUIDE §24 与 `docs/plan.md` §33。
- **P4-3a wasm 正确性与资格修复状态（2026-12-28，未发布）**：`src/wasm.js`（零新增导入/导入表顺序不变/无新诊断码/无版本 bump）① str 顺序比较 `< <= > >=` 导入索引修复（`str_lt/le/gt/ge` 属 `VECMAP_IMPORTS` → `extraImportIdx`）；② 值位 `str(i64/f64/bool/str)` 真实发射（`str_from_i64/f64/bool` + 恒等；`u64` 具名回落）+ `compileCond` `BoolLit`/`Vec[str].is_empty()`；③ 区间 `for` 降级为 `While` 同构 i64 计数循环（lo/hi 外作用域一次求值、`__ri=lo-1` 位型回绕安全、内层循环变量、循环头 tick、嵌套 if break/continue 深度、wildcard `_`）；④ 空 `Vec[str]` 标注（`resolveVecAnnTy`→`vstr`）+ `.len()`/`.is_empty()`（`compileContainerMethod` 接回 len + 新增 is_empty→`vec_len+i64.eqz`，仅 `Vec[str]`，复用 `vec_new/vec_len`）。共享 `analyze()` 识别 `BUILTIN_CALL_NAMES`（str 留资格真实发射；不支持内建 emit 期具名 fallback 不再静默 none；C helper `str(...)` 解除 P2-2b 边界，§166 v166.5 正例；wasm `Vec[str].push` 仍具名 `非直接调用`）。§166 追加 v166.12–v166.16（11→16，总 2921→2926，无新 §/manifest 不变）；目标验证 §166 16/16、受影响 §63/§67/§69/§103/§153/§154/§162 152/152、fuzz seed 44044×40 0 分歧、docs_check 30/30、known_defects 18、coverage_gate_test 49/49、web_test/support_matrix（见 GUIDE §24）；文档同步 GUIDE §24、docs/native-target.md、docs/web-target.md、docs/plan.md §33、docs/improvement-plan.md、CHANGELOG Unreleased、README 三语、AGENTS §3；AGENTS 160 行 / quickref 400 行不变；全量套件由控制器另跑；未 push/tag。
- **P4-A1a C 静态子集 Vec[str] 完整形态状态（2026-12-29，未发布）**：`src/cbackend.js` 补齐 `Vec[str].get/pop`（`Option[str]` 最小载体 `ming_opts`：Some/None/注解/unwrap/unwrap_or/is_some/is_none；M4006 首行 parity）、`for-in Vec[str]`（对齐 tree/VM 活迭代 + 循环变量新绑定/嵌套/break/continue/遮蔽/空；循环体重赋值迭代变量静态具名 C1 拒绝）、下标赋值 `ming_vecs_set`（写 flavor M4003 首行 parity）、`Vec[str]`/`Option[str]` 形参/返回签名与 mut 参数 `ming_vecs_copy` 深拷贝；`src/wasm.js` `isNumericSig` ext/ext2 仅 C 专用旗标放行（wasm 路径不调用）；`usesOptStr`/`usesVecStrSet` 按需发射（非 Vec[str] C 产物逐字节不变 §58 锚 20/20）；残余 fail-closed 具名（contains/reverse 等其余方法、for-in 重赋值、Option[str].expect/match/print/str）；§166 16→22（总 2926→2932，§166 22/22）、§58 20/20、fuzz 44044×40 0 分歧、docs_check 30/30、known_defects 18、coverage_gate_test 49/49、支持矩阵幂等/0 fail；文档同步 GUIDE §24/CHANGELOG/docs/plan.md §33/improvement-plan/native-target/capabilities/quickref(400 行)/support-matrix/README 三语/AGENTS §3/§10(160 行)；未 push/tag；全量套件由控制器另跑。
- **P4-A1b C 静态子集 str 方法 + for-in 调用表达式状态（2026-12-29，未发布）**：`src/cbackend.js` 补齐 `str.split`(仅非空字符串字面量分隔符；`ming_str_split` UTF-8 字节精确匹配 JS 语义)/`str.chars`(`ming_str_chars_vec` UTF-8 码点)/`str.parse_i64`(复用 ri64/`ming_res`；JS trim 含 U+3000 + BigInt i64 范围 + 逐字错误文案；`is_ok/is_err/unwrap/unwrap_err/unwrap_or`)/`str.to_upper`/`str.to_lower`(仅全 ASCII 字符串字面量编译期折叠)/`for x in <call expr>`(求值一次入临时局部后复用 Ident 迭代降级；Vec[str]/str/Vec[i64]/Map[str,i64])；`usesStrSplit`/`usesStrChars`/`usesParseI64` 按需发射（非相关 C 产物逐字节不变 §58 锚 20/20）；残余 fail-closed 具名（split 空/动态、to_upper/to_lower 非 ASCII/非字面量、parse_f64、其余 str 方法、Map.keys/values/items）；bench #4 词频 cc/native 腿解锁（`tests/bench.mjs` #4 `ccAble=true`）；§166 22→28（总 2932→2938，§166 28/28）、§58 20/20、fuzz 44044×40 0 分歧、docs_check 30/30、known_defects 18、coverage_gate_test 49/49、支持矩阵 26 形态×5 列=130 格 pass/failCount 0 且 `--write` 幂等；文档同步 GUIDE §24/CHANGELOG/docs/plan.md §33/improvement-plan/native-target/capabilities/quickref(400 行)/support-matrix/README 三语/AGENTS §3/§10(160 行)；未 push/tag；全量套件由控制器另跑。
- **P4-A2 Web/AOT 体积守卫收尾状态（2026-12-29，未发布）**：`src/webtarget.js` 导出 `planWebRuntimeImports`（fullRuntime/fallback → 完整运行时；未知已用导入 fail-closed `MING_WEB_E_IMPORT`；行为/产物字节不变）；scanner valtype `0x63/0x64` 四位置显式拒绝 fallback（指令流 f64.lt/gt 不误拒）；`tests/web_test.mjs` 121→140（+19），`playground_test` 96/0 与体积守卫保持；`perf_trend` 已自动比较 `web_fib_kb`/`web_math_kb`/`aot_total_kb`/`aot_bytecode_kb`（CI 仍 `--threshold 20 --warn-only` 仅观察，不升硬门禁、不改基线）；文档措辞统一 `split(marker)+concat`；总套件 2938/§1..§166 不变，零新诊断码/新 src 文件/依赖。
- **实测优化(必做,报告前后数字)**:
  - 启动/内存:按命令惰性加载(plain `check` 不加载 interp/vm/compiler/artifact/proofsmt 等; `proofsmt` 从 loadCore 移出为 lazy; 按命令拆分 loadCore 绑定并保证所有调用点已 await);实测 RSS/启动改善。
  - 热路径:对 check 50k / VM 循环做 profile 并至少实施 1–2 项可验证优化(必须保持 tree/VM 语义一致、§1–§148 全绿、fuzz 0 分歧)。若某项优化收益不足或风险高则放弃并如实报告。
  - **诚实口径**: 本机 `node -e 0` ≈80ms 为硬底(不含 SEA);10x 仅在可达的环节争取,报告实测倍数,不夸大。

  - **实施状态(2026-12-18 已交付)**:`src/perf.js` + `ming perf`(6 指标/基线/门禁/`--write-baseline`/`--limit-*`)+ `MING_PERF_RSS` 退出钩子;`tests/perf.baseline.json`(full 实测:date 2026-12-18/node v24.11.0/ming 1.26.0,limits startup 194/check_50k 705/peak_rss 323/run_hello 284/overhead 29/node_boot 165);§145 25 check;CI perf 步骤(`--quick --gate --json --limit-startup-ms 1500 --limit-check-ms 6000 --limit-rss-mb 1024`);惰性加载拆 `loadDiag/Parse/Check/Compile/Build/Run/ProofSmt`(plain check 不加载 interp/vm/compiler/artifact/wasm/proofsmt)+ checker 热路径两项(`exprIsLinear` 叶子快路径;`linOfExpr/linOfBoundExpr` 共享系数表/空表);同窗 HEAD A/B 7 轮中位(旧→新):`check hello` 115.0→108.3ms/RSS 48.8→47.0MB、`check 50k` 344.1→304.3ms/RSS 250.0→247.8MB、`version` 94.9→89.3ms、`run hello` 128.9→121.1ms、`doctor` 不变;warm `Checker.run(50k)` 207.6→179.9ms;未达 10x(`node -e 0` ≈82ms 为 Node 启动硬底,未做 SEA)。详见 GUIDE §19/§24 v1.26.x。

### 26.2 C4 `ming-mcp`(独立 MCP 服务器)

- **`bin/ming-mcp.js`**(零依赖,stdio MCP JSON-RPC 2.0,换行分隔 JSON;也容错 `Content-Length` 分帧):
  - `initialize`(回显 protocolVersion + tools 能力 + serverInfo)/`notifications/initialized`/`ping`/`tools/list`/`tools/call`/未知方法 −32601/`notifications/cancelled`(忽略不杀会话)。
  - 工具:`ming_check`(path/json/denyWarnings/strictWasm)、`ming_run`(path/args/tree/noWasm/timeoutMs/maxSteps/maxAlloc/maxMs)、`ming_test`(path/filter/denyWarnings)、`ming_api`(module/fn)、`ming_explain`(file/line/col)、`ming_effects`(file)、`ming_doctor`;每个 `tools/call` 返回 `{content:[{type:"text",text}],isError}`;stdout 仅协议行,日志走 stderr;子进程用 `spawnSync`(argv 数组,不过 shell)+ 超时 + 输出上限;路径基于服务器 cwd 解析。
  - **`tests/mcp_test.mjs`**:spawn 服务器做 initialize→tools/list(≥7 工具且 schema 完整)→tools/call(check/run/api/explain/effects/doctor/test 各 1)→错误路径(未知工具/缺必填/不存在文件)→退出清理;退出码 0/1 + 计数输出。集成时并入 run.mjs §148 或独立脚本登记。

**实施状态(C4,2026-12-18)**: 已交付。`bin/ming-mcp.js`(596 行)+ `tests/mcp_test.mjs`(73 项,独立脚本;lead 集成时未并入 run.mjs 分节,保持独立运行)`docs/mcp.md`(197 行);首轮独立审查 REQUEST_CHANGES(入站 JSON-RPC 校验/initialize 版本协商/env 污染/文档矛盾/Content-Length 超限丢帧)已全部修复并由 lead 手工复测通过(reviewer 复核因 504 未完成)。

### 26.3 C3 交叉编译目标(`ming cc --target`)

- **`src/crosstarget.js`**:`SUPPORTED_TARGETS`(x86_64-windows-gnu / x86_64-linux-gnu / aarch64-linux-gnu / x86_64-macos / aarch64-macos 等)、`hostTarget()`(由 process.platform/arch 推导)、`resolveCrossCC(target, env, probe)`(优先级:MING_CROSS_CC → zig cc(`-target <triple>`)→ `<triple>-gcc` → 同宿主本机 cc;不可用 → 具名错误列出已尝试编译器与目标)、`compilerArgs(target, cc)`。
- **`bin/ming.js`**:`ming cc <file> --target <triple>`(`--target-list` 列出支持/宿主);无工具链/未知目标 → exit 1 具名错误,不产半成品;`--emit-c` 不受 target 影响(或注明);`MING_CC`/`MING_CROSS_CC` 规则文档化。
- **测试 §146**:目标解析/主机推导/选择优先级单测;`--target-list`;未知 target exit 1 具名;无交叉工具链时具名错误;同宿主 target 用本机 gcc 完成编译并运行(有编译器时)。GUIDE + quickref 行内。
- **实施状态(2026-12-18 已交付)**:`src/crosstarget.js`(SUPPORTED_TARGETS 7 目标含 x86_64-linux-musl / TARGET_INFO / targetList / hostTargetFor / hostTarget / resolveCrossCC / compilerArgs / describeTargetList;选择优先级 MING_CROSS_CC→同宿主 MING_CC/gcc/clang/cc/便携→交叉 zig cc→`<triple>-gcc`(mingw 别名)→`<triple>-clang`;未知目标/无工具链具名错误不产半成品);`bin/ming.js` cc 加 `--target <triple>`(VALUE_FLAGS)/`--target-list`(文本+JSON,不要求文件;--emit-c 忽略 target;输出后缀按 target windows `.exe`;`--no-run --json` additive target/cc/kind;无 --target 行为不变);§146 新 19 条(登记 PAR_GROUPS 组 3);集成修复 §78 v78.6 examples+tools 44→45(含 C2 examples/web_fib.ming);GUIDE §19 两行 + 修订记录 v1.26.x C3 + quickref 行内(399 行)+ README/AGENTS/plan 计数同步;docs_check 26/26;全量 2558/0。

### 26.4 C2 Web 目标(`ming build --target web`)

- **`src/webtarget.js`** + `bin/ming.js build --target web [file] [--out 目录] [--title 标题]`:
  - 产物 `dist/web/index.html` + `dist/web/ming-web.js` + `dist/web/app.wasm`(若有 eligible 函数)+ `dist/web/program.json`(导出函数元数据: 名称/参数/返回);HTML 自包含(无 CDN/无外网依赖),提供输入框调用导出函数并展示结果;输出确定性(构建时间不写入)。
  - **范围 v1(诚实登记)**:基于既有 wasm 资格分析——只支持 wasm-eligible 的纯函数(数值/str 等,无 io/fs/net;`main with io` 不参与 wasm);页面驱动导出函数(导出名映射自 `compiled.functions`);未被 wasm 覆盖的函数在 `program.json` 中标记 `wasm:false`。无 eligible 函数 → 具名错误 exit 1。GUIDE 写明子集边界。
  - **浏览器 glue**:实现 wasm 导入表所需的最小运行时(math/str/vec/map/panic→页面错误显示/alloc 配额),与 Node 侧 VM 的 wasm 宿主语义一致;需用 Node `WebAssembly` 验证产物(glue 为纯 JS,无 Node API;测试可直接在 Node import glue 调导出函数或模拟)。`examples/web_fib.ming` 示例。
  - **测试 §147**:build 产物文件存在/确定性、`program.json` 元数据、无 eligible 具名错误、HTML 无外网引用、用 Node 执行 glue 得到与 `ming run --tree` 一致的结果。

## 27. C1 后续: SEA / 增量检查缓存 / VM 执行引擎优化(2026-12-18)

> 维护者指示 "C1 后续:Node SEA、增量检查缓存、VM 执行引擎优化(冲 10x 的方向)。继续吧"。三项独立可回滚;诚实报告实测数字。

### 27.1 增量检查缓存

- `src/checkcache.js` + `bin/ming.js` 的 `check` 命令集成:
  - **范围(保守)**:仅普通 `ming check` 显式文件输入(非 `--watch`、非目录模式、非项目模式(无参)、非 `--proof-report`/`--proof-format`/`--proof-manifest`/`--stub`/`--strict-wasm`);flags 仅允许 `{json, deny-warnings, warn-unproven-index}` 影响键;`--no-cache` 与 `MING_CHECK_CACHE=0` 禁用;默认开启(缓存写失败/损坏一律静默回退,不影响退出码/输出)。
  - 缓存目录:`.ming-cache/check/`(相对 cwd;`.gitignore` 已有 `.ming-cache`? 确认)。记录 = `{schema, deps:[{path, sha256}], result:{exitCode, stdout, stderr}}`(deps = 入口文件 + 全部已加载模块 `result.modules` 的 absPath+源 sha256);key = sha256(schema + VERSION + cwd + 输入展示路径列表 + 影响输出的 flags 归一 + 模式)。
  - **命中条件**:记录可解析 + schema/version 匹配 + 所有 dep 当前文件 sha256 与记录一致;命中 → 直接回放记录的 stdout/stderr/exit(不跑 parser/checker);未命中 → 正常运行(捕获 stdout/stderr)、写回记录(原子:临时文件+rename;上限 200 条按 mtime prune)。
  - 可观测:env `MING_CHECK_CACHE_LOG=1` → stderr `[check-cache] hit|miss`(仅诊断;默认零输出);`--no-cache` 禁用。逐字等价:命中与未命中的 stdout/stderr/exit 完全相同。
  - 测试 §148(PAR_GROUPS 组3 + 头注释):miss→hit 输出逐字一致;改入口/依赖失效;flag 变化不串用;`--json` 一致;缓存损坏回退;`--no-cache`/`MING_CHECK_CACHE=0`;proof/stub/strict-wasm/目录/项目模式 bypass;`MING_CHECK_CACHE_LOG` hit/miss 标注;缓存写失败不崩;并发/重复运行稳定;50k 文件命中耗时对比(仅报告,不做硬时间断言)。
- 文档:GUIDE `check` 行/说明 + 修订记录;C1 实施状态;quickref 行内(≤400 行);README*/AGENTS 计数(若 §148 新增 N 条)。

### 27.2 VM 执行引擎优化(冲 10x 方向)

- 先 profile(`tests/bench.mjs` 代表程序 + 自建微基准:`fib(24)`、`循环累加 100 万`、`拷贝密集 10 万绑定`、`HOF 链`、`闭包调用 10 万次`、`字符串构造`),在 `docs/` 或报告里列热点(函数/opcode/GC/分配占比)。
- 至少实施 2–3 项**语义等价**优化(候选:VM 主循环热点 opcode 特化/融合(比较/跳转/算术)、`intBin` 快路径、局部槽访问、调用帧/闭包开销、`deepCopy` 叶子快路径、Vec 方法/HOF 调用、字符串/池缓存等);每项给出同机 before/after 中位与保留/放弃结论;不得改语言语义/诊断/退出码/位置;不得引入随机/时间/依赖。
- 约束:tree/VM/wasm/C 一致;`node tests/run.mjs --parallel` 全量绿(§1–§148);`node tests/fuzz.mjs --seed 44044 --count 40`(及更大 count/多种子)0 分歧;`node tests/tree_gen_skeleton.mjs --check` PASS(若改 interp/vm 方法结构需相应维护清单,须在报告说明);`tests/opt_gate.mjs`(若适用)通过。
- 回归:`tests/vmopt_test.mjs` 独立脚本(≥15 条语义边界:溢出/除零/取负/窄型/闭包/深拷贝/污点/VM 融合指令/边界比较/等),不改 `tests/run.mjs` 既有断言;AVM 改动若影响 §132 静态清单须同步。
- 目标:能到多少如实报告;若 10x 不可达给出差距分析(哪些成本是 JS 解释器固有、哪些需 wasm/C 等)。

### 27.3 Node SEA(单可执行)

- `scripts/build-sea.mjs`(可含 `scripts/` 辅助):
  - 自写 ESM→单文件打包器(解析相对 import/export、动态 `import()`、`import.meta.url`/`fileURLToPath`、Node 内建 `node:*`),把 `bin/ming.js` 及所需 `src/*` 打成一个入口;
  - 生成 SEA blob:`node --experimental-sea-config sea-config.json`;注入:Node ≥25.5 若有内置 `--build-sea` 优先;Node 24.11 用 `postject`(**构建期可选工具**,不在 package.json dependencies;可由脚本通过 npx/临时目录获取,缺失时具名提示;不得引入运行时依赖);产物 `dist/sea/ming.exe`(本机 win32;脚本尽量跨平台)。
  - **支持面(诚实登记)**:不依赖仓库文件的核心命令应工作:`version`、`run`、`check`、`test`、`fmt`、`doc`、`api`、`explain`、`effects`、`lsp`、`repl`;依赖仓库文件的 `tools`/`build`/`doctor` 等在外置资源缺失时具名降级或文档说明(选择内嵌 assets(tools/*.ming 等)或明确外部目录约定;测试选取一种)。输入 `.ming` 文件走 cwd/绝对路径照常。
  - **测量**:`dist/sea/ming.exe version`(及 `check`/`run`)vs `node bin/ming.js ...` 同机多次中位;如实报告 SEA 是否改善(以及多大)。
  - 测试:构建脚本实跑(本机必须产出+验证 `version`/`run hello`/`check` 等),可放 `scripts/sea_test.mjs` 或 `tests/sea_test.mjs` 独立脚本(无 postject 环境可跳过但本机须实跑);文档 `docs/sea.md` + GUIDE 修订 + AGENTS 一行。
- 备注: 若 Node 24 SEA 注入在当前环境不可行(如 postject 无法获取/网络不通),脚本仍交付并具名报告阻塞点与已尝试;不要伪造成功。

### 27.4 状态(2026-12-18)

| 项 | 状态 |
|---|---|
| 27.1 增量检查缓存 | ✅ 已交付:`src/checkcache.js`(167 行)+ `bin/ming.js` check 集成(`--no-cache`/`MING_CHECK_CACHE=0`/`MING_CHECK_CACHE_LOG=1`)+ §148 33 条;全量 2613/0;50k check miss 657ms → hit 199ms(3.3x);全量并发场景下组3 曾触 30 分钟看门狗,剩余节单独跑 164/0 合计 2613/0(最终单命令全量由 lead 复核) |
| 27.2 VM 执行引擎优化 | ✅ 已交付:`src/vm.js` +96/−26、`src/interp.js` +55/−3、`tests/vmopt_test.mjs` 40 条、`docs/vm-optimization.md`;进程内纯执行核心 5 项几何平均 **1.26x**(fib 1.40x/HOF 1.37x/拷贝 1.25x/闭包 1.24x/循环 1.07–1.09x;字符串噪声);CLI 端到端 fib/循环仅 1.03x、HOF 1.29x、闭包 1.23x;诚实结论:单靠语义等价 JS VM 微优化不可达 10x(execLoopCore 逐指令分派/分配为解释器固有成本);全量 2613/0、fuzz 3 组 0 分歧、opt_gate 全过、tree_gen_skeleton PASS |
| 27.3 Node SEA | ✅ 已交付:`scripts/esm-bundle.mjs`(自写 ESM→CJS 打包器,29 模块)、`scripts/build-sea.mjs`、`tests/sea_test.mjs` 46 条、`docs/sea.md`;本机 Node 24.11 + postject(构建期可选,缓存 `.ming-cache/sea-tools`,不入依赖)成功构建 `dist/sea/ming.exe`(90MB, 内嵌 29 模块 + 51 assets 运行时解包到 `os.tmpdir()/ming-sea/<hash>`);无仓库环境 `version/run/check/tools wc/...` 与 `node bin/ming.js` 逐字节一致;实测 `version` 基本持平(356 vs 357ms)、`run hello` 快 9.2%(424 vs 467ms)、`check` 快 2.6%;`perf` 在 SEA 下不可用(process.execPath 指向自身;文档登记);Node ≥25.5 内置 `--build-sea` 分支按文档实现未实跑 |
- **实施状态(2026-12-18 已交付)**:`src/webtarget.js`(WEB_TARGET_VERSION=1 / WEB_FILES / WEB_NO_ELIGIBLE_MSG / WebTargetError / webExportList / renderWebTarget / buildWebTarget / formatWebManifest / typeLabel / readMingVersion / defaultWebOutDir;analyzeEligibility+tryCompileWasm 单一事实来源,克隆 spans 保确定性;index.html 自包含 + ming-web.js 纯 ESM 同一运行时 + app.wasm + program.json;运行时实现全部 82 项 `ming.*` 导入,tick/math_22/str/vec/map/res/panic/alloc 与 vm.js 逐条对齐,panic 消息与 tree/VM 逐字一致;无 eligible → `web 目标: 程序没有 wasm 可资格函数(需要纯数值/str 函数;无 io/fs/net)` 具名 exit 1 且不落盘;形状通过但发射期拒绝 → `MING_WEB_E_WASM_COMPILE`);`bin/ming.js` `build --target web [file.ming] [--out <目录>] [--title <文本>] [--json]`(文件/项目模式;默认 `<项目根或 cwd>/dist/web`;未知 target → `未知目标 "X"(可用: web)`;`--target` 仅 build/cc 接受,其余命令具名拒绝;`--clean-cache` 互斥 exit 1;`--with-source/--no-opt/--no-dist` 忽略并人读 stderr 注明;checker error 先诊断 exit 1;`--json` 纯 JSON `{ok:true,target:'web',out,files,diagnostics,manifest概要}` / 错误 `{ok:false,error}` 或诊断块);§147 新 22 条(登记 PAR_GROUPS 组 3)+ 独立 `tests/web_test.mjs` 104 断言;示例 `examples/web_fib.ming`;规范 `docs/web-target.md`;GUIDE §19 行 + 修订记录 v1.26.x C2 + quickref 行内(399 行)+ README/AGENTS 计数同步;诚实边界:无在线 playground 托管/无 TLS/panic 无行号/未真实浏览器端到端/严格 CSP 需允许 inline 或 ESM 托管;`docs_check` 26/26;全量 2580/0。

## 28. v1.27.0: 借鉴 Rattle 的三项(2026-12-19)

> 维护者指示:对照 `anthropics/rattle` 后"先把 1–3 项做了,更新 GitHub,更新 README.md,发版 1.27.0"。
> 三项 = ① 威胁模型文档 ② Agent Skill 资产 ③ 统一的 check 裁决/假设工件;并发布 v1.27.0。
> 原则:Rattle 的 THREAT_MODEL/verdict/axioms/skills 只借"写法",不借不切实际的承诺;Ming 不宣称形式化证明,所有字段必须由既有 checker 数据推导、不发明"verdict"。

### 28.1 `docs/threat-model.md`(威胁模型)

- 参照 Rattle `docs/THREAT_MODEL.md` 的结构,写清楚 **Ming 的信任边界与已知洞**,中文(术语保留英文):
  1. **承诺面**:只声称可被 `tests/run.mjs`/差分 fuzz/独立审查证实的性质(跨引擎一致、诊断稳定、未声明效果不可达、值语义、静态边界义务已采集者 proven、运行时契约 panic 等);**明确不承诺**:终止性、资源上界、一般功能正确性、无 UB 证明、侧信道、恶意源码/依赖/构建环境、硬件与 V8/Node 正确性、C 后端/libc/外部依赖正确性、wasm 宿主实现正确性、完整编译器正确性。
  2. **可信基清单**(每条给出对应文件/位置与边界):Node.js/V8 运行时与 JS 语义(Number/IEEE-754、BigInt、GC、栈);随 Node 分发的内建模块(`node:zlib` 用于 `std.compress`、fs/net/child_process 等);tree 引擎 / VM 引擎 / wasm 分层 / C 后端 4 条执行路径;wasm 资格分析单一来源 `src/wasm.js`;host 桥(host fn、async/host future);`Untrusted` 污点模型(载体/效果签名/参数化效果 `fs/net/exec` 授权表);`extern fn`/FFI;`unsafe`/`asm`/`std.mem`(仅 C 原生真实执行);AOT 字节码产物与 `ming build`(含产物回退源码模式)、web 目标、Node SEA(仍链接 Node 运行时)、`ming-mcp`/LSP/REPL 工具面;`.ming-cache`(check 增量缓存/compile/build 缓存)可陈旧边界;`--stub` 桩契约(外部实现只被信任,不被证明)与桥提取。
  3. **已知洞/不设防**:对照 `docs/plan.md` 已知缺陷登记引用而非复制全部;写明已登记未修项(R2 Map[i64] 键缺陷、str_cat 跨引擎差异等,以仓库中真实存在为准)、fuzz 覆盖 ≠ 语义证明、静态证明仅 QF_LIA 边界义务(proven 不消除运行时检查)、`--strict-wasm` 才让回落可见、C 面/宿主面不完整清单、测试环境假设(本机 Windows/Node 24;CI 矩阵 Node 18/20/22 × OS)、性能声明是实测非契约。
  4. **AI 生成代码的威胁模型**:AI 是潜在不可信代码作者;Ming 能保证的是"未声明效果编译期不可达 + 运行时授权 + 诊断/裁决可审计";不保证 AI 写的逻辑正确;不防范恶意依赖/构建脚本/供应链。
  5. **如何复核**:测试、fuzz、proof-format/cert、威胁模型自身修订记录、独立审查。
- 要求:每条断言可在仓库找到依据;不得照抄 Rattle 的"无 UB/终止"等我们做不到的承诺;不得写"形式化验证"覆盖范围之外的词;篇幅适中(建议 150–300 行),与 `docs/sea.md`/`docs/vm-optimization.md` 同风格。
- 交付:`docs/threat-model.md`;README/GUIDE/AGENTS 链接由 lead 整合(agent 不编辑 README/AGENTS/plan.md/docs/plan.md)。

### 28.2 `skills/ming/SKILL.md`(Agent Skill 资产)

- 参照 Agent Skills 格式(YAML frontmatter:`name`、`description`;正文 <500 行为宜),让 DSH/Claude/Codex 等 agent 可 **按需加载** Ming 工作法;与 `AGENTS.md`/`docs/quickref.md` 互补(quickref = 语法规格,SKILL = 工作流 SOP)。
- 内容必须真实可用:何时使用;第一步读什么(`docs/quickref.md` → GUIDE);常用命令(`node bin/ming.js run/check/test/fmt/api/explain/effects/proof-report` 等,含 `--json`);工作回路(写 → check → 修 → test → fmt --check → 全量门禁);语言硬规则(无隐式转换/null/真值化、mut 显式、效果签名 `with io, fs, ...`、Untrusted 污点、值语义);诊断码处理(M 码表/GUIDE 查 hint,不猜);契约/边界证明的准确口径(proven 仅边界义务,不宣称功能正确性);退出码(0/1/2/101);常见陷阱(wasm 静默回落→`--strict-wasm`;fmt 两遍定点;本地函数四限制等,从 AGENTS §9 取精);`ming check --verdict [--verdict-out]` 用法;repo 内 `skills/ming/SKILL.md` 相对链接。
- 交付:`skills/ming/SKILL.md`(可加 `skills/README.md` 说明安装/引用:把 `skills/` 复制到 agent 的 skills 目录或在仓库内加载)。不得编辑 README/AGENTS/plan.md/docs/plan.md。

### 28.3 `ming check --verdict [--verdict-out <path>]`(统一裁决/假设工件)

- 目标:一次 check 产出确定性的机器可读"裁决 JSON":说清楚 **check 了什么 / 证了什么 / 没证什么 / 信任了什么**;与 Rattle 的 verdict/axioms 同思路但只基于 Ming 已有数据。
- CLI:
  - `--verdict`:stdout 仅输出单个裁决 JSON(不混人读文本;`ok` 与退出码仍按 check 语义 0/1,strict-wasm 回落 2);与 `--json` 同用允许(`--verdict` 输出裁决文档)。
  - `--verdict-out <path>`:把同一裁决 JSON **原子写**到文件(tmp+rename;失败具名 stderr、exit 1、不留半文件);不改变普通 check 的 stdout/exit;`-` 拒绝(与 manifest 相同理由);缺值走既有关参数错误。
  - 互斥(具名 exit 1,不得静默忽略):`--verdict` 与 `--watch`;`--verdict`/`--verdict-out` 与 `--proof-report`、`--proof-format`、`--proof-manifest`(证明工件模式与裁决模式分开,裁决自身已含义务摘要);`--verdict-out` 与 `--watch`。其余 `--stub`、`--strict-wasm`、`--deny-warnings`、`--warn-unproven-index`、`--no-cache`、`--json` 允许并须在文档中写明语义。
  - 与 check 增量缓存:含 `--verdict`/`--verdict-out` 的调用绕过缓存(不读不写,`MING_CHECK_CACHE_LOG` 不打 hit/miss);普通 check 缓存行为零变化。
  - 帮助/usage:顶层 usage 的 check 行与 `--help` 增加两旗标说明。
- JSON 契约(字段可扩展;键顺序稳定、LF、结尾换行、**无时间戳/随机/ABS 临时路径**;同输入+同旗标两次运行逐字节相同):
  - `schema`: `"ming-verdict/1"`;`tool`: `{ "name": "ming", "version": VERSION }`;`ok`: boolean;`exit_code`: 0|1|2;`inputs`: 输入展示路径(按命令行顺序)。
  - `diagnostics`: 与 check 诊断一致的稳定条目(code/severity/message/file/line/column 可用则给,缺失不伪造);`summary`: counts(errors/warnings/...),由实际数据计数。
  - `obligations`: 来自既有证明数据(`collectProofs`/proof-report 同源):每条含 id、状态(proven/unproven/unknown)等既有稳定字段;并给 `proof_summary`(proven/unproven/unknown/total);**proven 只能是已采集的 QF_LIA 边界义务**。若本次 `--proof-report` 不适用/数据未采集,不得虚报 proven=0 之外的含义,在 `not_collected`/`notes` 中说明。
  - `assumptions`: 本次检查实际依赖的信任项,至少覆盖并区分:`stubs`(`--stub`:路径/函数名;来自实际加载的桩契约)、`extern_fns`(ffi 声明;能列名则列)、`unsafe`/`asm`(源码中出现则记录;写清仅 C 原生真实执行)、`host_fns`(host fn 声明)、`flags`(本次显著的 `--strict-wasm`/`--deny-warnings`/`--warn-unproven-index`/`--no-cache` 等),以及恒有的 `not_claimed`(静态字符串数组:不证明终止/资源上界/一般功能正确性/运行时内存安全/外部实现正确性/硬件与 JS 运行时正确性;proven 仅指已采集边界义务)与 `not_checked`(如 "运行结果与 wasm/C 路径不在 check 裁决内")。无法可靠判断的项写 `unknown`/空并说明原因,不得编造。
  - `engines` 或 `backend`: 至少记录 check 所见 wasm 状态(`--strict-wasm` 的回落/结果,可从既有 `wasm_status` 数据取)与 C 资格未运行口径;不伪造未执行的运行结果。
- 实现:建议新模块 `src/verdict.js`(纯函数,便于单测/复用;保持 bin 里惰性加载),`bin/ming.js` 的 `cmdCheck` 集成与参数解析;不改 tree/VM/wasm/C 执行语义;不新增语言语义/诊断码(参数错误沿用既有 fatal 风格,提示具名)。
- 测试 §149(tests/run.mjs,PAR_GROUPS 组3 + 头部注释 + 依赖审计一行;≥15 断言;临时目录一次性 CLI 子进程):JSON 可解析/schema/键;ok 文件 exit 0;有诊断错误 exit 1 且 `ok:false`、`exit_code:1`;`--strict-wasm` 回落 exit 2 且裁决如实记录;proven/unproven 义务计数与既有 proof-report 同源互推;`--stub` 假设列出;extern/ffi、unsafe/asm、host fn 假设(至少 extern 与 unsafe;有就真实列名否则 `unknown` 的契约测试);`--verdict-out` 落盘、与普通 check 输出一致、原子/失败不崩;两次运行逐字节相同、无时间戳;互斥组合具名 exit 1(`--watch`/`--proof-format`/`--proof-manifest`/`--proof-report`/`--verdict-out -`);`--verdict` 绕过缓存(日志无 hit);`--json --verdict` 行为;`--verdict-out` 与 `--json` 同用;`--help` 含新旗标。不得改既有断言;新增编号从 v149.x 起。
- 文档:`docs/verdict.md`(协议规范:schema/字段/退出码/互斥/确定性/示例);GUIDE 修订记录新增 v1.27.0 条目 + check 命令说明;quickref 在既有 check 行内补 `--verdict`(保持 ≤400 行,不增行);AGENTS/README 计数由 lead 统一改。
- 约束:仅 agent 负责 `src/verdict.js`、`bin/ming.js`、`tests/run.mjs`(只追加 §149 + 登记组)、`docs/verdict.md`、`GUIDE.md`(只追加修订条目与 check 说明)、`docs/quickref.md`(行内替换)。不得编辑 README*/AGENTS/plan.md/docs/plan.md/package.json;不要运行全量并发套件(lead 负责最终全量),用定向临时脚本/小样本自测。

### 28.4 发布 v1.27.0 + README/GitHub(lead)

- 版本三处:`package.json`、`bin/ming.js` VERSION、`GUIDE.md` 头部 → `1.27.0`;GUIDE 修订记录 v1.27.0(三项 + 发布);
- README.md / README.en.md / README.plain.md:当前版本 v1.27.0 + 日期 2026-12-19;版本历史首行 v1.27.0(概括 Wave 2 B1/B2/B3/B5 + Wave 3 C1–C4 + C1 后续 + v1.27.0 三项,测试 = 新计数);补 `docs/threat-model.md`、`skills/ming/SKILL.md` 链接;README.md 状态行测试数 `N 项全绿` + `§1–§149`;README.en 对应;README.plain 自动测试数同步;
- AGENTS.md:§1 版本行、§3 套件数 N 与 §1..§149、§3 结构/必读、§10 状态链头 v1.27.0 + 新段、`skills/`;总行数 ≤160(用行内合并,不超);
- `docs/plan.md`:登记 v1.27.0 条目;plan.md §28.5 状态表;
- 验证:docs_check 26/26(或更新后项数)、§149 定向、全量 `tests/run.mjs --parallel` 0 失败、fuzz 44044×40 0 分歧、`git status` 干净;commit + tag `v1.27.0` + push(含 tag);确认 GitHub 远端最新。
- 独立审查:完成后派新 reviewer 复查三项(verdict 代码/测试、威胁模型与 SKILL 真实性),问题修掉再提交。

### 28.5 状态(2026-12-19)

| 项 | 状态 |
|---|---|
| 28.1 威胁模型 | ✅ 已交付 `docs/threat-model.md`(158 行):承诺面/不承诺面、可信基 14 项、已知洞(引用 docs/plan.md §5.1 台账)、AI 生成代码威胁模型、如何复核;明确"不是形式化证明";docs_check 不校验该文件(独立 reviewer 逐条核对)。复核发现并登记 N-1 net 重定向不重入 `netGate`(P1,发布后优先修)、N-2 check 缓存键不含 `compilerSourceHash`(P3)、N-3 fs/exec/污点/host 模型边界(已文档化)。 |
| 28.2 Agent Skill | ✅ 已交付 `skills/ming/SKILL.md`(368 行,YAML frontmatter `name: ming` + 触发式 description;12 节工作流 SOP)+ `skills/README.md`(33 行,通用加载说明);`release.yml` 打包追加 `skills`。 |
| 28.3 check --verdict | ✅ 已交付:`src/verdict.js`(474 行)+ `bin/ming.js` 集成 + `docs/verdict.md`(358 行规范)+ `tests/run.mjs` §149(36 条,组 3)+ GUIDE 修订/Q19 + quickref 行内(399 行)。`--verdict` stdout 单 JSON;`--verdict-out <path>` 原子写;schema `ming-verdict/1`;诊断/义务(与 proof-report 同源:proven/violated/unproven)/假设(stubs/extern_fns/host_fns/unsafe/asm/flags/scan/not_claimed/not_checked)/engines(wasm 仅 strict;C 未运行不写结论);确定性(无时间戳/PID/临时路径);互斥 watch/proof-report/proof-format/proof-manifest 与 `-`(具名 exit 1);绕 check 缓存;普通 check 输出/缓存零变化;零新诊断码。impl 抽取 §149 25/0;§57 31/0、§139 13/0、§148 33/0、§114 48/0 定向复跑;`--groups` 4 组/149 节通过;docs_check 26/26。 |
| 28.4 发版 1.27.0 | ✅(提交/推送/tag 由 lead 执行):package.json/bin VERSION/GUIDE 头部 → 1.27.0;README*/AGENTS 同步(2649 项/§1–§149;v1.27.0 历史行并回顾 v1.26.x 期间 Wave2/3/C1 后续);docs/plan.md 新增 §25 发布条目及 N-1/N-2/N-3 登记;release.yml zip 含 skills。 |

### 28.6 交付后记（2026-12-19）

- 发布验证补充（2026-12-19）：首轮全量 2648/1 仅 §145 `v145.24` 失败（`tests/perf.baseline.json` 的 `ming` 仍 1.26.0）→ 顺带发现 `ming perf` 的 50k check 3 次取样会命中 check 缓存而假快（464ms→147ms、RSS 248→48MB），已令 `src/perf.js` 在该取样传 `MING_CHECK_CACHE=0`，`tests/perf.baseline.json` 同步 `ming: 1.27.0`/`date: 2026-12-19`（其他数值保留 2026-12-18 实测），`perf --gate` 通过。
- 三项（威胁模型 / Agent Skill / `ming check --verdict`）已交付并随 v1.27.0 发布；实现者为三个并行 subagent，完成后由两名 fresh-context reviewer 独立审查（`review-verdict` 审代码/测试/协议，`review-docs` 审威胁模型/SKILL 事实）；发现项与处置见下方"审查回填"。
- 复核新增登记（`docs/plan.md`）：**N-1** `net(host=...)` 重定向不重入 `netGate`（P1 安全边界，威胁模型 §4.5 如实披露；v1.27.0 发布后已修，见 §29）；**N-2** check 缓存键不含 `compilerSourceHash`（P3，`--no-cache` 可绕过）；**N-3** fs/exec/污点/host 模型边界（已文档化）。
- 最终验证（lead，2026-12-19）：`tests/run.mjs --parallel` **2649 通过 / 0 失败**（4 组 exit 0；37+16+33+63=149 节；§145 25/25、§148 33/33、§149 36/36；墙钟 1093.5s；首轮 2648/1 仅 §145 `v145.24` 基线元数据版本未同步，修复后重跑全绿）；`tests/fuzz.mjs --seed 44044 --count 40` → 40 一致、C 腿 7、wasm 真实 24、**0 分歧 0 跳过**；`tests/docs_check.mjs` **26/26**；`tests/tree_gen_skeleton.mjs --check` PASS；`tests/vmopt_test.mjs` 40/0；`tests/mcp_test.mjs` 73/0；`tests/web_test.mjs` 104/0；`tests/sea_test.mjs` **46/0（重新构建 SEA exe）**；`ming perf --gate` 通过；`tests/run.mjs --groups` 4 组 / 149 节；`node --check` 全过。
- 审查回填（2026-12-19）：`review-verdict` 首轮 REQUEST_CHANGES（3 MAJOR + 6 MINOR）→ impl-verdict 全修（scan 完整性/`module` 身份/统一 verdictActive 错误口径/`--verdict-out` 碰撞守卫/parseArgs 首等号/无命令守卫/docs/§149 扩至 36 条）→ **review-verdict 复核 PASS**(2026-12-19，原复现全部复跑通过、无新 BLOCKER/MAJOR/MINOR)；`review-docs` 首轮 REQUEST_CHANGES → 已订正 M1（#58/#59/#71 状态）、M2（extern 仅 str 返回需 `Untrusted[str]`）、M3（#80 例外）与 MINOR，并确认 B1/N-1（net 重定向不重入授权门，P1）——已登记 `docs/plan.md` §25 N-1 并在 GUIDE/quickref/diagnostics M3056/README*/AGENTS/threat-model §4.5 披露；v1.27.0 发布后已修（见 §29）→ **review-docs 复核 PASS**(2026-12-19；quickref extern 措辞已改)。

## 29. 修 N-1: net 参数化授权重定向逐跳复核（2026-12-19）

> 维护者指令："修 N-1（worker/代理每跳解析 Location 后重核 host+scheme，并补'允许 host 302 → 未授权 host 必须 M3056'的回环回归）"。
> N-1 见 `docs/plan.md` §25：`net(host=...)`/scheme 只在 `callStd` 对初始 URL 查一次；`httpOpts` worker 的直连 `fetch(redirect:'follow')` 与代理手工 ≤6 跳循环均不重入 `netGate`，初始合法 host 的 3xx 可导向未授权 host（实测：允许 `localhost` 的 302 → `127.0.0.1` 得到 200 body；直接请求 M3056）。本任务修复并补回归。

### 29.1 范围与语义

- **仅参数化 net 生效面**（`this.netAuth !== null`，即 `with net(host=...)` / `with net(scheme=...)`）：
  1. 直连 worker（`httpOpts` 的 `netFetch`，无代理时）：不再原生 `fetch(redirect:'follow')`，改**手动跟随**：每跳 `Location` 用 `new URL(loc, cur)` 解析为绝对 URL 后，**先**按活跃授权复核 host（及声明了 scheme 时的 scheme），不通过 → 主线程 **M3056 panic exit 101**（消息与 `netGate` 现有三形态逐字同源，当前函数名/授权集/请求 URL 正确）；通过才发下一跳。最多 20 跳（fetch 默认；超限 `Err` 同原方向，不静默）。
  2. 代理路径（`HTTP(S)_PROXY`/`ALL_PROXY`，`proxyOnce` 手工 ≤6 跳循环）：每跳同样先复核 host+scheme，失败 → 同 M3056 panic；通过才 `proxyOnce` 下一跳；≤6 跳上限保持。
  3. `net.http_get` / `net.http_request` / `net.http_request_opts` 三入口都要生效（都走 `httpOpts`；URL 实参位分别 0/1/1，当前函数名进消息）。
- **裸 `net`（`netAuth === null`）行为不变**：仍原生 fetch/原代理循环；不新增检查/错误。
- **重定向语义保持**：允许的同 host（端口不在授权维度）跳转继续可用；301/302/303/307/308 规则与 fetch 一致：303 改 GET（HEAD 除外），301/302 的 POST 改 GET，307/308 保持 method/body；跨 origin（scheme/host/port 任一变化）跳转须剥离 `authorization`/`cookie`/`proxy-authorization` 请求头（不得把凭据带到下一 origin；同 origin 保留）。
- **安全失败面**：Location 无法解析/为空 → fail-closed（视为拒绝，M3056 host 解析失败形态或具名拒绝，不得当成正常 3xx 返回）；重定向目标解析后 host 空/新 URL 非 http(s) 且 host 授权不覆盖 → 拒绝；不先连接再判断（复核在下一跳 fetch/proxyOnce 之前）。
- **不重入 `callStd` 的边界说明**：授权集在主线程取出（hosts 数组 + `netSchemesOf` 的 schemes 数组），传 workerData；worker 只做 host/scheme 复核（同一 `urlHostOf`/`urlSchemeOf` 口径：`://` 后至首个 `/`、`?`、`:`；scheme `://` 前精确串、不大小写归一）；拒绝时 worker 把失败 URL 交回主线程，由主线程调用既有 `netGate` 生成 M3056（复用三形态逐字消息，span=调用点，当前函数名从 callStack 取）。
- `httpRequest`（约 5333 行的旧死方法；grep 无调用者）：不得留下可被误用的未复核重定向路径——委托到 `httpOpts` 或同等加门，加注释说明；`callStd` 三入口必须走已加固的 `httpOpts`。
- 不改 C 后端（C 腿不跟随重定向，既有能力差登记）、不改语言语法/诊断码/默认 no-auth 行为。

### 29.2 回归测试 §150（tests/run.mjs；`PAR_GROUPS` 组 0，端口/本地服务器；头注释+依赖审计行）

- 本地回环 helper（独立 node 子进程，listen 0）：target（127.0.0.1:0，路由 `/ok`→200 "OK"、`/secret`→200 "SECRET"、`/redir-same`→302 `/ok`、`/redir-evil`→302 `http://localhost:<targetPort>/secret`、`/redir-https`→302 `https://127.0.0.1:<targetPort>/x`、`/redir-crossport`→302 `http://127.0.0.1:<otherPort>/same`、`/count`→返回 secret 命中计数等）、other（127.0.0.1:0，`/same`→200 "SAME"、`/echo-auth` 回显是否收到 authorization）、proxy（127.0.0.1:0，绝对 URI 转发到目标）。控制台打 `PORTS:T:B:P`。全部本地、零公网；结束杀 helper。
- 断言（≥12，逐条实测；覆盖 tree / 默认 / `--no-wasm`，代理用例用 env `HTTP_PROXY=http://127.0.0.1:<P>`、`NO_PROXY=example.invalid`、其余代理变量清空——注意 runMing 合并 process.env 不能只删键）：
  1. 基线：允许 `net(host = "127.0.0.1")` 的 `/redir-same` → exit 0、stdout `200\nOK\n`（允许的重定向仍跟随）。
  2. 允许 `net(host="127.0.0.1")` 的 `/redir-crossport`（同 host 不同 port → other 的 `/same`）→ exit 0 `200\nSAME\n`（端口不在授权维度、端口变化仍算允许）。
  3. **核心回归**：允许 `net(host="127.0.0.1")` 的 `/redir-evil`（302 → `http://localhost:<T>/secret`）→ **exit 101**、stdout 空、stderr 含 `M3056`、`host "localhost"`、请求 URL（含 `/secret`）、`活跃授权集 [net(host = "127.0.0.1")]`；默认、`--tree`、`--no-wasm` 三腿都拒绝（至少各跑一次；消息首行或关键段比对）。
  4. 302 目标**未被实际请求**的证明：helper 记录 `/secret` 命中计数（`/count` 路由在测试后查询）→ 重定向拒绝后 `secretHits == 0`（证明门在下一跳前，不靠事后丢弃 body）。
  5. scheme 逐跳：允许 `net(host="127.0.0.1", scheme="http")` 的 `/redir-https`（302 → `https://127.0.0.1:<T>/x`）→ exit 101、stderr `net scheme 未授权`、`请求 scheme "https"`、scheme 授权集 `[net(scheme = "http")]`；且 `https` 目标未被连接（无 TLS 报错，即先拒绝）。
  6. scheme 允许时 `/redir-same`（http→http）仍成功 exit 0。
  7. `http_request`（GET，空 headers）走 `/redir-evil` → exit 101 M3056（验证 URL 实参位 1 与当前函数名 main 的消息/门，非仅 http_get）。
  8. `http_request_opts`（GET，空 headers，timeout 5000）走 `/redir-evil` → exit 101 M3056（第三个入口）。
  9. **代理路径核心**：`HTTP_PROXY` 下允许 `net(host="127.0.0.1")` 的 `/redir-evil` → exit 101 M3056 `host "localhost"`；helper 记录的 secretHits==0（或等价证据）证明未请求未授权目标；默认引擎。
  10. 代理允许的同 host `/redir-same` → exit 0 `200\nOK\n`（代理仍跟随允许重定向）。
  11. 裸 `net`（无参数）`/redir-crossport` → exit 0 `200\nSAME\n`（无 auth 行为不变）。
  12. 跨 origin 不泄凭据：允许 `net(host="127.0.0.1")`，初始请求带 `Authorization: Bearer X` 到 `/redir-crossport`，other 的 `/same` 回显是否收到 authorization → 必须**没有**（跨 port 属跨 origin，剥离）；同 origin `/redir-same` 保留（可选）。
  13. 错误/边界：Location 无法解析 → 具名拒绝/Err 或 M3056，不崩栈；20+ 跳循环 → Err（exit 0、is_err true；不挂死，≤ 数秒）。视实现定。
- 新分节编号 `§150`；`PAR_GROUPS` 必须把 `'150'` 加入组 0（本地监听端口）；`tests/run.mjs` 头注释补组 0 说明与依赖审计行（照 §148/§149 先例）；测试总数 = 2649 + 新增条数（报告准确数字，lead 同步 README*/AGENTS/plan）。

### 29.3 文档（lead 随后同步；impl 只改代码+测试）

- `docs/plan.md` §25 N-1 → ✅ 已修（写清修复与 §150 回归；题头/状态同步）；`docs/threat-model.md` §4.5 N-1 条目改为"已修复（重定向逐跳复核）"并更新 §2.1 承诺面/§7 修订记录；GUIDE net host 节 + ⚠ 段落/修订记录新增"v1.27.x 安全修复"；quickref §7 net 行；`docs/diagnostics.md` M3056 行重定向 N-1 文字；README*/AGENTS/SKILL 中 N-1 警示改写为"已修（逐跳复核）"或移除，release/版本历史说明保留；`skills/ming/SKILL.md` §6/§10。
- 版本：不擅自 bump 版本号/tag（由维护者决定是否发 1.27.1）；GUIDE 修订条目用 `v1.27.x·未发布` 口径；提交规范 `fix(net): ...` 或 `Ming v1.27.1` 由 lead 定。

### 29.4 验收

- `tests/run.mjs` 新增 §150 全过（定向抽取 + 最终全量）；既有 §123/§125 等 net 测试 0 回归；全量 `--parallel` 0 失败；fuzz 44044×40 0 分歧；docs_check 26/26；`tests/tree_gen_skeleton.mjs --check` PASS；独立 reviewer（fresh）复核修复与测试；提交并推送 GitHub（是否 tag 由 lead 决定）。

### 29.5 状态(2026-12-19)

| 项 | 状态 |
|---|---|
| 29.1 实现(逐跳复核/手动跟随/代理/userinfo/大小写/凭据剥离) | ✅ 已交付:`src/interp.js`(相对 a44b55b +189/−89 行;`httpOpts` worker 授权集下发 + `NET_PROXY_HELPER` 逐跳复核/手动跟随/剥离 + 主线程 `-2` 通道复用 `netGate`;`urlHostOf`/`urlHostW` authority 含 `@` fail-closed;`httpRequest` 委托 `httpOpts`;裸 net/C 不变) |
| 29.2 回归 §150 | ✅ **43 条**(v150.1–v150.43,`tests/run.mjs`,组 0,本地回环 target/other/proxy helper):允许 host 302→未授权 host 三腿 M3056+secretHits=0;scheme 逐跳;代理逐跳;userinfo 初始/重定向直连+代理;host/scheme 大小写;302/303/307 method/body;同/跨 origin 三敏感头;缺/空 Location;允许→拒绝链;代理 loop Err;§123 122/0、§125 5/0 回归。 |
| 独立审查 | `review-netfix` 首轮 REQUEST_CHANGES(1 BLOCKER: 代理路径带端口 userinfo 绕过 + 4 MINOR: 大小写回归/helper timer/注释编号/覆盖缺口)→ impl 全修(新增 24 条断言)→ **复核 PASS**(原复现均转拒、三腿 exit 101 M3056、secretHits 0;24 场景定向夹具全过)。 |
| 29.3 文档 | ✅ docs/threat-model.md §2.1/§4.5/§5/§7、GUIDE §14.3.1/§14.3.2/§19+修订条目、docs/quickref §7、docs/diagnostics M3056、README*/AGENTS/SKILL、docs/plan §25/§26、plan §28/§29 同步 N-1 已修;计数 2692 项/§1–§150;quickref 399 行;AGENTS 159 行。 |
| 29.4 验收 | ✅ 全量 `tests/run.mjs --parallel` **2692/0**(4 组 exit 0,150 节,§150 43/43,墙钟 1141.5s);fuzz 44044×40 **0 分歧**;docs_check 26/26;tree_gen_skeleton --check PASS;sea_test 46/0(重建);§123 122/0、§125 5/0、§150 43/0 定向;review-netfix 复核 PASS;已提交 main(未 bump 版本/未新 tag;v1.27.0 tag 仍含旧缺口)。 |

## 30. Rattle 后续 4–6 项:评估与定向交付（2026-12-19）

> 维护者指令："4–6 你评估下据需做呗"。4 = 验证深度量力而行（数组内容性质/循环不变量/契约覆盖率/外部检查脚本）；5 = 性能路线校准；6 = 线性/资源（ADR-035）。策略：**不做**证明助手化、不默认线性化；**做**契约覆盖率指标 + 外部证明验证可复现脚本 + 三项评估落盘；性能与线性暂只评估（不冒进改语义）。

### 30.1 `ming check --contract-coverage`（契约覆盖率）

- 形态：`check` 的**新增旗标**（不新增顶层命令）：`--contract-coverage`；与 `--json`/`--proof-report`/`--deny-warnings`/`--warn-unproven-index`/`--stub`/`--strict-wasm`/`--no-cache` 可同用；**互斥（具名 stderr exit 1）**：`--verdict`、`--verdict-out`、`--proof-format`、`--proof-manifest`、`--watch`；非 `check` 命令带该旗标 → 具名 stderr exit 1（镜像 verdict 的非 check 守卫）。含该旗标自动绕过 check 增量缓存（不在 `CHECK_CACHE_ALLOWED_FLAGS`）。
- 新模块 `src/contractcoverage.js`（纯函数、零依赖、按需加载；`CONTRACT_COVERAGE_SCHEMA = 'ming-contract-coverage/1'`；可导出/复用 `src/verdict.js` 的 `moduleIdOf`）：
  - 输入 = 本次 check 实际解析出的模块（`checker.modules`；成功与抛 `MingError` 的 checker 都收集，按 `absPath` 去重；不新增解析/检查）。
  - 统计对象 = 有函数体的 `FnDecl`：顶层 `kind:"top"`、`impl` 内方法 `kind:"method"`、本地函数 `kind:"local"`；`extern fn`/`host fn`/trait 无体签名不计入（文档写明）。遍历 AST（迭代栈 + WeakSet 防环，跳过 `span`/`nameSpan`），记录 `requires`/`ensures` 是否非 null。
  - 输出（JSON 字段 `contract_coverage`，**仅在带旗标时 additive 出现**；不带旗标时 `--json`/文本逐字不变）：
    ```json
    {
      "schema": "ming-contract-coverage/1",
      "summary": { "functions": 3, "with_requires": 2, "with_ensures": 1, "with_both": 1, "with_any": 2, "without_any": 1, "percent_with_any": 66.7 },
      "functions": [
        { "module": "proof.ming", "file": "proof.ming", "fn": "get", "kind": "top", "line": 1, "column": 1, "requires": true, "ensures": true, "has_contract": true }
      ],
      "complete": true,
      "note": null,
      "not_claimed": [ "覆盖率只统计源码中 requires/ensures 的声明;不代表契约充分、正确、被证明或运行时正确", "..." ]
    }
    ```
    `percent_with_any` 一位小数；`functions===0` 时为 `null`。`module` 用相对 cwd 的归一化标识（verdict 同口径；cwd 外/跨盘保留绝对）；`file` 用展示路径（目录模式沿用诊断的绝对路径口径）；排序按 `module,line,column,fn` 稳定。`complete`/`note` 沿用 verdict 的完整性条件（M3022/M3025、M1/M2 解析错误、部分入口未完成检查/读取告警 → `complete:false` + 原因；仍列已加载 AST 的函数，可能遗漏）。`not_claimed` 恒含"不表示契约充分/被证明/运行时正确、未计入 extern/host/trait 签名/未加载模块"。
  - 文本模式（不带 `--json`）：在既有输出后追加确定性块：
    ```
    contract-coverage: 函数 3, 有 requires 2, 有 ensures 1, 任一契约 2 (66.7%), 无契约 1
      [top] proof.ming:1 fn get: requires=yes ensures=yes
      ...
    ```
    `--json` 时仅 `contract_coverage` 对象；退出码语义不变（0/1/2 按 check 既有）；零新诊断码。
- 测试 §151（`tests/run.mjs`，`PAR_GROUPS` 组 3，头注释/依赖审计登记；≥12 条，新增编号 v151.x）：顶层/impl 方法/本地函数三类；requires/ensures 计数与 per-function 真值；`functions===0` 百分比 null；无旗标 JSON/文本逐字不变；有旗标 JSON additive + 文本摘要；目录/多入口/共享模块去重；语法/加载不完整 `complete:false`；互斥（verdict/verdict-out/proof-format/proof-manifest/watch）与非 check 具名 exit 1；缓存绕过（`MING_CHECK_CACHE_LOG=1` 无 hit/miss）；`--proof-report --contract-coverage --json` 共存；`--help` 含旗标。
- 文档：`docs/contract-coverage.md`（schema/口径/示例/不承诺面）；GUIDE check 行/说明 + v1.27.x 修订条目；quickref 既有 check 行内补旗标（≤400 行，不增行）；README*/AGENTS 由 lead 同步最终计数。

### 30.2 `scripts/verify-proof.mjs`（外部 SMT/证书检查的可复现入口）

- 独立脚本（零依赖，用户/CI 可跑）：`node scripts/verify-proof.mjs [--json] [--no-python] [--no-z3] [--help]`，退出码 0=全部通过（可选工具缺失记为 skipped 不失败）/1=任一必需检查失败或参数错误。
- 执行（cwd=仓库根；子进程用 `process.execPath`；不修改仓库工件）：
  1. **独立证书参考检查**：`node tests/cert_check.mjs`（必须；失败→fail；抓取末尾 `cert-check: ... pass/fail` 摘要）。
  2. **SMT-LIB 面**：`node tests/z3_check.mjs`（fixture 黄金必须；输出含 `z3 不可用,跳过` → `status:"skipped"` 且不算失败；不含且 exit 0 → `passed`；exit≠0 → `failed`）。`--no-z3` 时跳过整项（status skipped，note）。
  3. **第二语言独立验证器（Python）**：探测 `python`/`python3`（`--no-python` 跳过）；存在则：
     - 7 个 `tests/cert_fixtures/*.cert` 各自仅自洽模式 `verify_cert.py <cert>` 必须 exit 0；
     - 仓内仅有配对的两对做对照模式：`proven`、`loop`（`tests/proof_fixtures/<slug>.smt2`）必须 exit 0；**不要**把 `multifile.cert` 与 `multifile.smt2` 配对（README 已知配对陷阱，二者不是同一语料）。
     缺失 python → `status:"skipped"`；任一失败 → failed。
  4. 全部结果汇总。`--json` 输出确定性 JSON（无时间戳/临时路径）：`{schema:"ming-proof-verify/1", ok, checks:{cert:{status,summary}, z3:{status,summary,solver?}, python:{status,self_checked,paired,summary}}, notes:[...]}`；文本模式打印每项一行摘要 + 总结论。`--help` 打印用法/边界（证书只证编码后整数约束不可满足、不证编码忠实/运行时正确）。
- 测试 §152（`tests/run.mjs`，组 3；≥5 条，v152.x）：`--json` schema/`ok===true`；`checks.cert.status==="passed"` 且 summary 含 pass；`z3.status` ∈ {passed,skipped}（本机无 z3 → skipped 且不失败）；`python.status` ∈ {passed,skipped}（有 python → passed、self_checked=7、paired=2）；`--no-python --no-z3` 时两项 skipped 且整体 ok；未知旗标/`--help` 退出码；`--no-z3` 后 cert 仍 passed。注意 §152 运行脚本约 4–6s。
- 文档：`docs/proof-protocol.md` 在 §6/§10 附近加"可复现外部验证入口"一条（scripts/verify-proof.mjs 与现有 tests/z3_check、tests/cert_check、examples/consumers/verify_cert.py 的关系/边界）；GUIDE 修订条目/相关命令行；README 可选链接。

### 30.3 评估落盘：`docs/rattle-followup-eval.md`（4–6 项的评估与裁决）

- 中文，带仓库证据/实测数字，先结论后依据；**不做**代码语义变更（仅文档）。至少覆盖：
  1. **4 验证深度**：现有 QF_LIA 边界证明（`docs/proof-protocol.md` §7/§10、`docs/vm-optimization` 不相关）能消化什么/不能消化什么；数组内容性质（排序/去重）与循环不变量自动推断为何不在本批做（缺序列/数组理论、量词、归纳/不变式推断；冻结的 SMT 协议 §3/§10 需版本化；可能的未来路径：显式循环 invariant 注解 + 独立 obligation 种类 + 外部 SMT/Why3 级验证；先做覆盖率与外部复核基建）。说明本批已交付 `--contract-coverage` 与 `scripts/verify-proof.mjs`。
  2. **5 性能路线校准**：引用实测（`docs/vm-optimization.md` 1.26x/核心 5 项、CLI 端到端；`docs/sea.md`；`tests/perf.baseline.json` 当前实际文件：startup 128.8ms、check 50k 470ms、run hello 189.3ms、RSS 248MB、node boot 109.7ms（2026-12-19；本评估另做一次 `perf --quick` 单次取样，数值不同属噪声，均以文件/文档为准）；旧 `docs/bench-vs-baselines.md`）。区分固定开销（Node 启动/检查/编译/启动）与热路径；结论：不再堆解释器微优化；数量级路线 = ①扩大 wasm/C 资格面（`docs/support-matrix.md` 现状 + `src/wasm.js`/`src/cbackend.js` 资格分析单源）②`--target native` 静态子集 AOT（复用 cbackend 生成 C 再调 gcc/clang）③保持 tree/VM 为语义 oracle/回退。给出优先顺序、前置条件（支持矩阵刷新/bench 门禁/profiling）、本批不做与触发条件；明确 SEA 仍是 Node 运行时、不解决热路径。
  3. **6 线性/资源**：Rattle "linear 默认 + Drop/Copy 显式" vs Ming 值语义深拷贝（`docs/stability-contract.md` P7、`docs/adr-035-linear-resources.md`）；为什么不能照搬（move 语义会破坏 P7/大量示例与测试；深拷贝下"线性"不自然；Rattle 依赖 MIR 证明/硬件模型，Ming 的保证是运行时/差分）；维持 ADR-035 `Defer`（不默认线性化、不新增关键字）；若未来重启，仍是"不透明句柄类型线性 + 显式 close/detach + 不引入 RAII/借用检查器"的 opt-in 路径，并列出重新评估的触发条件（具体 `std.fs.File` 流式句柄需求/维护者裁决）。
- 文档末尾列参考（仓库文件/章节/命令）；`docs/adr-035` 末尾可加一小节 "2026-12-19 Rattle 对照评估补充"（不改原裁决，仅补评估）；`docs/proof-protocol.md` 可加交叉引用；GUIDE 修订记录 `v1.27.x` 条目提及本评估；README 文档列表/plan 状态由 lead 同步。
- 约束：评估中引用的数字必须来自仓库当前文档/实测（可自己跑轻量 `node bin/ming.js perf --quick --json` 或从 `tests/perf.baseline.json` 取；不要编造或夸大为 10x）；明确“本批未改性能/线性代码”。

### 30.4 集成与验收（lead）

- 新文档/入口链接：README.md（+EN/plain 视需要）、AGENTS.md（若新增独立脚本/文档行，注意 ≤160 行）、GUIDE、quickref、docs/plan.md 新条目、plan.md §30 状态。
- 独立 reviewer（fresh）审查覆盖/脚本/评估（首轮修复→复核 PASS）；最终验证：全量 `tests/run.mjs --parallel` 0 失败、fuzz 44044×40 0 分歧、docs_check 26/26、`scripts/verify-proof.mjs --json` 通过（无 z3 时 skipped）、tree_gen_skeleton --check；提交并推送 main；不 bump 版本、不新 tag（由维护者决定 1.27.1 发布）。
- 计数：新增 §151/§152 断言数 N_total → README*/AGENTS/plan 同步（当前 2692 项/§1–§150 → 2692+N）。quickref 必须 ≤400 行。

### 30.5 状态(2026-12-19)

| 项 | 状态 |
|---|---|
| 30.1 `--contract-coverage` | ✅ 已交付:`src/contractcoverage.js`(188 行)+ `bin/ming.js`(+74/−11)+ `docs/contract-coverage.md`(370 行)+ §151 24 条(组 3);`node --check`/抽取 24/24;无旗标输出逐字不变(审查独立对 HEAD 23 用例对照字节相同);互斥/非 check/缓存绕过/完整性/去重/文本/JSON 全测。审查 MINOR(impl 方法体内本地 fn 的 kind 归 method——文档已写明优先规则;空目录前置错误不追加 coverage——文档已注明例外;§151 两条基线断言偏弱——审查已独立对 HEAD 验证无回归);不阻断。 |
| 30.2 `scripts/verify-proof.mjs` | ✅ 已交付(224 行,零依赖;`docs/proof-protocol.md` §11;§152 7 条,组 3);实跑 `--json`: cert passed(7 语料/28 引用/12 恒等式/4 具名无证书/三负例 3/3)、z3 skipped(本机无 z3)、python passed(7 self + 2 paired);`--no-python --no-z3` 两项 skipped 且 ok;两次输出逐字节相同;失败摘要误导已修(cert 非零退出且行含 pass 时用具名失败摘要);审查假仓故障矩阵通过。 |
| 30.3 评估落盘 | ✅ `docs/rattle-followup-eval.md`(154 行,4/5/6 三节)+ `docs/adr-035-linear-resources.md` 末尾补充(不改原裁决)+ `docs/proof-protocol.md` §11;数字经 review 复核(perf.baseline 实际值/vm-optimization/sea/bench.baseline/support-matrix 过期事实与 105 格复跑一致);4 不做证明助手化、5 不改性能代码、6 维持 ADR-035 Defer;rel links 有效。 |
| 30.4 集成/验收 | ✅ 文档同步(GUIDE 新修订条目+check 表新行;quickref 399 行;README/EN/plain、AGENTS 160 行、docs/plan §27、release.yml 打包追加 scripts+tests 使 verify-proof 依赖闭包齐全)。最终全量 `tests/run.mjs --parallel` **2723/0**(4 组 exit 0,152 节,墙钟 829.2s);fuzz 44044×40 **0 分歧**;docs_check 26/26;tree_gen_skeleton --check PASS;sea_test 46/0(重建);`scripts/verify-proof.mjs --json` ok(cert passed/z3 skipped/python passed)。独立 `review-rattle46` **PASS**(无 BLOCKER/MAJOR;6 MINOR/NOTE 中 3 项顺手修:评估区间措辞、空目录例外文档、失败摘要;其余 3 项为非阻断记录)。提交 main(未 bump 版本、未新 tag)。 |

## 31. 热点下沉:扩大 C 资格面 + `ming build --target native` 静态子集 AOT（2026-12-19）

> 维护者指令："把热点路径下沉到 wasm/C 或 AOT 编译器（我们的 ming cc 已存在；继续扩大 C/wasm 资格面，做 --target native 的静态类型子集 AOT）"。
> 依据 `docs/rattle-followup-eval.md` §5：停止 JS VM 微优化；走 wasm/C 扩面 + `--target native` 静态子集 AOT。**不改变语言语义/诊断码**；不支持形态具名拒绝、不静默降级；tree/VM 保持语义 oracle。未 bump 版本/未新 tag。

### 31.1 C/wasm 资格面扩大（本批）

- 现状（实测 2026-12-19）：五个 O0.2 bench 程序（拷贝密集/Map/HOF/字符串/闭包）在 `--strict-wasm` 全部 exit 0（wasm 已覆盖）；`ming cc` 仍全部拒绝：
  - `拷贝密集`/`闭包调用` → `C1 let 推导 null`（struct/闭包值局部，C 无对应载体；**本批不做**）。
  - `HOF 链` → `C1 空 Vec 字面量(需标注,先赋非空再用)`（`.map/.filter/.fold` 闭包也不在 C 面；仍不做闭包）。
  - `Map 更新`/`字符串构造` → `let mut keys: Vec[str] = []` / `let parts: Vec[str] = [...]` 触发 `let 标注 Vec(C2 仅数值/str/Vec[i64])`（Vec[str] 标注/字面量/push/join 面不完整；**本批不做**，登记后续）。
- **本批 C 资格扩面（`src/cbackend.js`，最小安全切片）**：
  1. **空 Vec 字面量**：当期望载体类型为 `vi64`（Vec[i64]；以及已有 `vu8` 载体路径）时，`[]` 不再抛 `Unsupported('空 Vec 字面量...')`，发射空 `ming_vec`（`ming_vec_lit(0, 0)` 或等价零值，语义 = 空 Vec；malloc 失败既有 M4011 方向不削弱）；非空 VecLit 行为不变。
  2. **`Vec[u8]` let 标注**：`annoTarget` 接受 `Vec[u8]`，`annoTy` 按元素给出 `vu8`（Vec[i64]→`vi64` 不变）；仅当既有 `vu8` 载体操作全部对齐时启用；若有语义风险，宁可只做第 1 条并在报告/文档登记（不得半成品）。`let mut v: Vec[i64] = []; v.push(...)` 的动态 push 循环因此可进入 C 后端。
  3. 不改 `src/wasm.js` 资格规则（本批无 wasm 代码改动；如实报告 wasm 已覆盖五个 bench 程序）；不改 C 后端其它面（struct/闭包/Vec[str]/HOF 维持具名拒绝）。
  4. 回归：既有 C 相关断言不变；新增 §153（组 3；含 gcc 时实跑，缺失优雅跳过）：动态空 Vec push 循环程序 `cc --emit-c` exit 0 且 C 源码含 ming_vec（不再是 C1 拒绝）；`cc --no-run` 编译并运行 exe 输出与 tree/VM 三腿一致；空 Vec 直接 len/循环/下标越界 M4003 行为与 tree 一致（至少基本）；`Vec[u8]` 标注（若实现）一条；不支持形态仍具名 `C1` 拒绝（防放宽过度）。

### 31.2 `ming build --target native [entry.ming] [--out <目录>] [--json]`

- CLI：`cmdBuild` 的 `--target` 接受 `native`（未知值消息改 `(可用: web, native)`）；顶层 `--target` 只用于 build/cc 的拒绝消息同步。
- 流程（重用现有单源，不复制检查/资格逻辑）：
  1. `projectEntry('build', rest, json)` 取入口（文件参数或 ming.toml；与 web 同口径）；最多 1 文件；入口不存在/清单错误具名 exit 1。
  2. `Checker(entry).run()` → 诊断；有 error → 与 web 同形 JSON `{ok:false,exit_code:1,diagnostics}`（文本走 `printDiags`）exit 1，不产任何产物；警告照常输出。
  3. `compile(result)`；`emitC(result, compiled, { unsafe: true, asm: true })`（与 `ming cc` 同一 C 静态子集/资格单源；`analyzeEligibility` 不另写规则）。
     - `Unsupported` → 具名 `fail`：`native 目标: 程序不在 C 后端静态类型子集内: C1 不支持该程序形态:<原因>（完整语义请用 ming run 或 ming build 字节码 AOT）` exit 1；**不写 .c/exe**（emitC 在写盘前抛；out 目录不创建或为空）。
  4. 工具链：复用 `detectCCompiler`（MING_CC → PATH gcc/clang/cc → 已知便携路径）；缺失 → `native 目标: 未找到 C 编译器(需要 gcc 或 clang;可设 MING_CC 指向编译器路径)` exit 1（不写产物、不创建 out 目录）。
  5. 输出目录：`--out <目录>` 原样；缺省 `<baseDir>/dist/native`（baseDir = `proj?.dir ?? cwd`）；`mkdir -p`。文件名：`base = 入口 basename 去 .ming`；`<outDir>/<base>.c` + `<outDir>/<base><exeSuffix>`（exeSuffix：win32 `.exe`，其它空）。先写 .c（UTF-8），编译到 `<exe>.tmp-<pid>` / 失败清理；成功后 rename 为 exe（Windows 已存在先删；失败具名）。编译器参数：`-O2`, cFile, `-o`, tmpExe, `-lm`, win32 追加 `-lws2_32`（与 `ming cc` 本机口径同）。编译器错误原样 stderr + exit 1；编译器 exit 0 但产物缺失 → 具名失败（不谎报）。
  6. `--json` 成功 stdout 仅 JSON：`{ok:true,target:'native',entry,out_dir,c_file,exe,eligible:<emitted.eligible.size>,compiler:<ccPath>,diagnostics:diagJson(sorted)}`（键序稳定；无时间戳）；文本：`native 目标构建通过:<exe>(<N> 个 eligible 函数)` + `  <c_file>`/`  <exe>` 行 + 运行提示 `<exe>`；exit 0。失败 JSON 走既有 `fail` 形（stdout 仅 `{ok:false,error}` 或 diagnostics 块；文本 stderr 具名）/exit 1。
  7. 旗标纪律：`--clean-cache` 与 native 互斥具名 exit 1（同 web）；`--with-source/--no-opt/--no-dist/--title` 忽略并在非 json stderr 提示（同 web 先例）；`--out` 取值同 web；`--target` 只 build/cc。
  8. project 模式：无文件参数且有 ming.toml → entry=清单入口、baseDir=proj.dir、默认 `<proj>/dist/native`；`--out` 覆盖。
- 文档：新 `docs/native-target.md`（用法/输出/JSON/支持的静态子集与拒绝语义/与 `ming build` 字节码、`ming cc`、`--target web` 的关系/限制：非全语言 JIT、无缓存/无交叉编译/无 `--static`、C 子集列表、退出码、实测示例）；GUIDE 新修订条目 + `ming build` 行/说明；README 状态/链接；quickref build 行（≤400 行）；`docs/plan.md` 新节；plan.md §31 状态；AGENTS 计数（若加行需 ≤160；可只改既有行）。
- 测试 §154（组 3；有 gcc 才跑，缺失优雅跳过）：用「空 Vec push 循环」程序（同时证明 31.1 的扩面）`build --target native <f> --out <tmp>/native --json` → exit 0、stdout 纯 JSON、`ok:true,target:'native'`、`exe/c_file` 存在、`eligible>=1`、`out_dir` 正确；运行 exe stdout 与 `ming run --tree`/`--no-wasm` 一致；默认 `--out`（省）落 `<cwd>/dist/native/<base><suffix>`（临时 cwd）；program 用 `fib`/循环/打印确认 AOT 执行；不支持形态（闭包 `let f = (x: i64) => x + 1;` 或 struct）→ exit 1、JSON/文本具名含 `native 目标`/`C1`、无 exe/c；check error → exit 1 diagnostics 且无产物；未知 target 报 `(可用: web, native)`；`--clean-cache` 互斥；`--help`/usage 含 native；错误 flags 不误伤普通 `build`/`cc`（既有全套回归）。可加 project 模式一条（ming.toml 临时项目 → 默认 dist/native）若实现可靠。
- 计数：新增 §153、§154 断言数报告；当前 2723 项/§1–§152 → 更新 README*/AGENTS/plan 最终总数。

### 31.3 验收（lead）

- 独立 reviewer（fresh）审查 C 扩面（语义等价/原有 C 路径零回归）+ native target（错误路径/产物/JSON/子集拒绝/不静默降级）；首轮修→复核 PASS；最终全量 `tests/run.mjs --parallel` 0 失败、fuzz 44044×40 0 分歧、docs_check、tree_gen_skeleton --check、sea_test（bin 改动后重建）；提交并推送 main（不 bump 版本/不新 tag，除非维护者另行指示）。

### 31.4 状态(2026-12-19)

| 项 | 状态 |
|---|---|
| 31.1 C 资格扩面 | ✅ 已交付:`src/cbackend.js` 空 `Vec` 字面量（期望 vi64 及既有 vu8 分支）发射 `ming_vec_lit(0, 0)` → 动态 `Vec[i64]` push 循环进入 C 子集（§153 10 条）；**审查回退**:`Vec[u8]` let 标注曾试行,独立复核实测 `let v: Vec[u8] = [200,100]; v[0]+v[1]` C/native 输出 300 而 tree/VM M4002（u8 溢出）——**已完全回退**（`annoTarget/annoTy` 与 HEAD 一致;`Vec[u8]` 标注仍 C1 拒绝;§153 加 5 条 u8 算术/get 负例 + v154.22 native 负例）；同时修既有链式问题：`vi64/vu8/vs/mi64/oi64/...` 容器 `==`/`!=`/比较改为具名 C1 拒绝（此前 `cc --emit-c` exit0 输出非法 C;§153.10），标量/str/Ptr 比较不变；`src/wasm.js` 未改（五个 O0.2 bench 程序 `--strict-wasm` 实测全过）；struct/闭包/`Vec[str]`/HOF 仍 C1 拒绝。`docs/native-target.md` 321 行。 |
| 31.2 `ming build --target native` | ✅ 已交付(`bin/ming.js` `cmdBuildNative`;§154 22 条):projectEntry→Checker→compile→`emitC(result,compiled,{unsafe:true,asm:true})`(与 ming cc 同源)→detectCCompiler→`<outDir>/<base>.c` + `<base><.exe>`;默认 outDir=`<项目根或 cwd>/dist/native`(文件模式实际 cwd;无位置参数项目模式项目根);`--out`/`-o`;`--json` 固定键序;不支持形态具名 C1 拒绝不写 .c/exe;check error diagnostics;编译失败透传+临时 exe 清理+新 .c 保留/旧 exe 保留;编译器缺失/未产生产物/rename 失败具名;`--out` 文件错误(MAJOR 修复后)具名 JSON/文本不抛裸栈;native 对 `--static/--emit-c/--no-run/--target-list` 具名拒绝;`--clean-cache` 互斥;`--with-source/--no-opt/--no-dist/--title` 忽略并提示;坏清单 JSON 形状与 web 一致;未知 target `(可用: web, native)`;无构建缓存/交叉编译/`--static`;**非全语言 JIT、不静默回退**。`docs/native-target.md` 321 行 + GUIDE/quickref/README/AGENTS。 |
| 独立审查(review-native) | 首轮 REQUEST_CHANGES:1 BLOCKER(`Vec[u8]` let 标注致 u8 算术 C/native 与 tree/VM 分歧) + 1 MAJOR(`--out` 已存在文件抛未捕获异常/JSON 空) + 6 MINOR(cc-only 旗标静默、编译失败目录状态文档、坏清单 JSON 形状、web-target 文案、Vec 相等生成非法 C、测试缺口) → impl 全修（回退标注；fs 写盘错误具名化；cc-only 旗标拒绝；容器比较具名 C1 拒绝；假编译器/错误路径/回退负例测试；文档订正）→ **复核 PASS**（无 BLOCKER/MAJOR;仅文档行数/注释两处已顺手改）。 |
| 31.3 验收 | ✅ `tests/run.mjs --parallel` **2755 通过 / 0 失败**(4 组 exit 0,154 节,§153 10/10,§154 22/22,墙钟 671.6s);fuzz 44044×40 **0 分歧**;docs_check 26/26;tree_gen_skeleton --check PASS;sea_test 46/0(重建 SEA exe);native 微基准(3M while+i%97,3 次中位,含进程启动,同机):tree 2962.8ms / VM(--no-wasm) 557.8ms / native exe 16.2ms → **原生约 34.5x vs VM / 183.3x vs tree**,三腿输出一致(`eligible:0` 仅指无独立 eligible 函数,main 已 AOT;单机微基准非泛化承诺);提交 main(未 bump 版本/未新 tag)。 |

## 32. v1.27.1 发布（2026-12-19）

- 维护者指令："做好了更新github，更新readme.md，发版1.27.1"。v1.27.1 累积 v1.27.0（a44b55b）之后交付：§29 N-1 安全修复、§30 契约覆盖率/外部证明验证/4–6 评估、§31 C 资格扩面 + `ming build --target native`。
- 发布同步：`package.json`/`bin/ming.js` VERSION → 1.27.1；GUIDE 头部 + 修订记录（`v1.27.x·未发布` → `v1.27.1` + 累积摘要）；README.md/README.en.md 当前版本 + v1.27.1 历史行（v1.27.0 行恢复为 tag 历史 2649 项）；README.plain/AGENTS/docs/threat-model/docs/plan §29；`tests/perf.baseline.json` ming → 1.27.1；测试计数保持 2755/§1–§154。
- 最终验证：全量 2755/0（4 组 exit 0，154 节，墙钟 639.2s）；fuzz 44044×40 0 分歧；docs_check 26/26；tree_gen_skeleton --check PASS；sea_test 46/0；`scripts/verify-proof.mjs --json` ok。
- 发布动作：commit + tag v1.27.1 → push origin main 与 tag（Release workflow 生成 zip artifact）。

## 33. LLM 研究支持设计稿（2026-12-21，未 bump 版本）

- 维护者指示：“先落一份设计稿吧”（前置问题：要对大语言模型研究支持的话本项目需要扩展什么能力）。纯文档：新增 `docs/llm-research.md`（313 行，设计稿/提案，未实现），不改代码/语义/测试计数。
- 内容：A 路线（数值栈：f32 真舍入/bf16、N 维张量/自动微分、零拷贝缓冲区、共享内存线程（`std.sync` 为 `worker_threads` 隔离子 VM）/SIMD/GPU、大配额/流式）不立项，仅登记边界 + 最小探针建议（须独立 ADR）；B 路线（LLM 代码生成与 Agent 研究的验证/评测/沙箱/可验证奖励环境）推荐，复用 `ming-verdict/1`/`ming-contract-coverage/1`/QF_LIA 工件/`ming-proof-verify/1`/MCP/契约桥/`tests/experiment/run.mjs`，设计草案 `ming-eval-manifest/1`、`ming-eval-report/1`、`ming-llm-cassette/1`、harness `--max-tokens`，工作流 W1–W5、里程碑 M0–M3、未决 Q1–Q7、non-goals。
- 登记：README.md/README.en.md/README.plain.md 文档链接；AGENTS.md 文档树行（160 行不变）；GUIDE.md 修订记录 2026-12-21 条目；`docs/plan.md` §31。
- 验证：`tests/docs_check.mjs` 26/26；相对链接有效；独立 `review-llm-doc` 首轮 REQUEST_CHANGES（2 MAJOR：native `Vec[u8]` 表述过宽、登记条目预写 PASS；2 MINOR：`无线程` 措辞、引用行号精度）→ 已修 → **复核 PASS**（2026-12-21）。

## 34. LLM 研究支持 M1–M3 落地（2026-12-21，未 bump 版本）

- 维护者授权“每次启动多个 subagent…完成后提交代码，持续完成任务，不要我再次确认”。架构裁决 Q1–Q7（docs/llm-research.md §9）后按设计稿 + `docs/eval-protocol.md` 交付：`scripts/eval.mjs`（沙箱/奖励入口、`ming-eval-report/1`、`ming-eval-manifest/1`、`--usage-file`、`--max-tokens`、`--compare`）、`scripts/llm-cassette.mjs`（`ming-llm-cassette/1` 录制/回放 + `check`）、`tests/eval-corpus/`（6 任务，`provenance:reference`、`license:MITNC-1.0`）、`docs/eval-protocol.md`。
- 测试：`tests/run.mjs` §155 22 条 + §156 23 条 + §157 12 条（登记 PAR_GROUPS 组 3）；总 **2812 项 / §1–§157**。
- 验证：全量 `tests/run.mjs --parallel` **2812 通过 / 0 失败**（4 组 exit 0，157 节，墙钟 958.6s）；`--groups` 4 组/157 节；`docs_check` 26/26；`node --check` 新脚本；独立 `review-llm-eval` 首轮 REQUEST_CHANGES（1 BLOCKER + 2 MAJOR + 8 MINOR）→ 已修 → **复核 PASS**（2026-12-21，只读复核）。
- 登记：README 三版文档链接/计数、AGENTS.md 文档树/§3（160 行不变）、GUIDE.md 修订记录 2026-12-21 M1–M3 条目、`docs/plan.md` §32。未改语言语义/诊断码/既有命令；未 bump 版本。

- **P4-A3a 加固（2026-12-29，未发布；总 2938/§1..§166 不变；lsp_flow 15→29/0）**：`src/lsp.js` 诊断依赖 bigint stat 指纹 `mtimeNs+size+ino+dev` + 内容 sha256（同 stat 复算哈希；hover 不哈希）；嵌套缺失导入扫描（入口 + 每个 Checker readFile 模块非 std use 相对模块目录，缺失记依赖；创建/删除/传递改写失效）；`parseModuleFile` 高分辨率指纹 + 词法错误 null 缓存；`docEntryFor`/`parseModuleFile` LRU 触碰与替换位置修正；词法错误 hover 跳过 explainAt；协议/输出逐字节不变、无新诊断码/依赖/版本；残余（hover 路径不哈希）登记。
- **Phase A3a/A3b + Phase B M1 记录（2026-12-29，未发布；总 2926/§1..§166 不变）**：A3a LSP memoization（lsp_flow 6→15/0）+ A3b MCP 常驻静态工具 worker（mcp_worker_test 68→79/0 + mcp_test 103/0；热态 check ~2.2ms 中位 vs 148.2ms；A3b 加固：逐旗标 fail-closed allowlist/危险旗标具名拒绝无副作用、解析错误+目录参数字节 parity、CompileError 静态面不可达说明、真实 >8MiB 回退 spawnSync ENOBUFS 契约、driver --runs 9 中位 1.74ms、quick mcp_warm_ms=149.4ms 与基线 148.2 一致故基线不刷新、200 次 check 稳态 WorkingSet ~54MB/Private ~29MB 持平；C 侧架构见 `docs/mcp.md`/`docs/threat-model.md`）；Phase B M1 实验原型 `runtime/mingrt/` + ADR-039（gcc/FTLC 双编译；native_runtime_test 260/0 带 FTLC / 206/0+1 skip 无 FTLC；不并入套件/默认关闭）。详见 GUIDE §24 / CHANGELOG Unreleased / docs/plan-perf-native.md。
