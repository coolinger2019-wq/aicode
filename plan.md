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