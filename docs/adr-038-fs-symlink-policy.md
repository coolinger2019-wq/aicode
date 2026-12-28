# ADR-038: fs 符号链接与 Windows 路径边界策略——保持词法授权 + lstat 语义批

> **状态**：**已裁决（2026-12-28）· 仅裁决落盘 · 实现未开始（P2-3a2a/P2-3a2b 待排期）** —— 本 ADR 只记录维护者裁决与细化约束；**零 `src/`/`bin/`/`tests/`/运行时/行为改动**，冻结的授权模型、诊断码与冻结协议保持基线原样。实现归后续经维护者批准的独立计划/版本。
> **决策日期**：2026-12-28 · **本版**：裁决落盘版 · **基线**：`main` @ `c3fe689`（v1.27.2；回归套件 **2910 项**/§1..§166，165 节，§163 保留；`known-defects` **18** 项（含本批 ADR-037/ADR-038 新增 3 条）；`docs_check` 30/30；`AGENTS.md` 160 行；`docs/quickref.md` 400 行）。稳定锚是「文件 + 符号名/分节名」，行号仅辅助定位。
> **授权来源**：[`docs/improvement-plan.md`](improvement-plan.md) §0.3 P2-3（安全边界加固，逐项裁决）与 P2-3a 完成记录（词法规范化已修，符号链接/junction/8.3 短名等登记为已知洞待独立 ADR）；[`docs/threat-model.md`](threat-model.md) §4.5 / N-3（`docs/plan.md` 新登记 N-3）已登记为「模型边界，非遗漏」；`docs/stability-contract.md` §4.2（安全修复例外：plan 登记 + 最小复现 + 零校准审计）。
> **决策依赖的现存事实**：[`docs/threat-model.md`](threat-model.md) §2.1/§3/§4.5/§5 · [`docs/mcp.md`](mcp.md) §1/§6–§7（`--root` 工具面 realpath 围栏）· [`docs/stability-contract.md`](stability-contract.md) §4.2 · [`docs/known-defects.json`](known-defects.json)（`fs-symlink-lexical-gap`、`fs-rm-rf-symlink-lstat`）· [`GUIDE.md`](../GUIDE.md) §14.3 与 C fs 发射/符号链接语义分歧登记 · [`docs/adr-023-c-fs-emission.md`](adr-023-c-fs-emission.md) / [`docs/adr-024-c-fs-emission-2.md`](adr-024-c-fs-emission-2.md)（C fs 发射与授权表先例）· [`docs/adr-035-linear-resources.md`](adr-035-linear-resources.md)（格式先例）。
> **立场（结论先行）**：**授权层保持词法匹配 + 文档化残余风险（不改 realpath）**；本阶段**不做**授权层的 Windows junction/reparse/8.3 短名/UNC/设备路径/Unicode 大小写完备性；**操作语义层**按 P2-3a2a 修 `remove_dir_recursive`/相关删除与 `rename` 的 **lstat 语义 parity**（只摘链接本身，不跟随到授权外），**但该实现尚未开始**。Ming 不是 OS 沙箱。

---

## 决策摘要（先看）

| # | 裁决 | 理由 / 去向 |
|---|---|---|
| D1 | **授权模型不变**：保持词法匹配 + 文档化残余；**不改为**「解析后比较仍在同一授权前缀」/不加 realpath | realpath TOCTOU、平台差异、缺失路径语义、与三腿词法合同冲突；Ming 非 OS 沙箱；`--root`（MCP）已有 realpath 围栏，保持为**工具面特例**不倒灌语言 `fs(...)`；文档交叉引用「词法 vs realpath 围栏」差异（§2.1）。 |
| D2 | **缺失路径/创建/删除/rename 授权仍看调用方给出的路径字面**（经 P2-3a 规范化）是否匹配模式；目标不存在用规范化字面（现状一致）；最后一段是 symlink 授权层不解析；操作语义见 lstat 对齐；TOCTOU 接受并文档化（与 MCP `--root` 口径一致）；不引入握持句柄方案 | 跨平台/握持句柄/ C 腿成本高，另案（§2.2）。 |
| D3 | **Windows 专项**：本阶段**不做授权层**的 junction/reparse 全面检测、8.3 短名扩展、UNC/设备路径强化、Unicode 大小写折叠；继续 `threat-model`/`known-defects` 登记；未来做须可测性说明（无管理员权限 CI 可跳过）+ 独立 ADR | **明确区分**：P2-3a2a 的 `remove_dir_recursive`/`rename` **操作语义层**做 Windows `REPARSE_POINT` 对等判定（只摘链接本身，不跟到授权外）属于本批；**授权层检测不做**（§2.3）。 |
| D4 | **C/tree/VM parity（P2-3a2a）**：按「lstat 语义批」修 `remove_dir_recursive`/相关删除与 `rename`——POSIX `lstat` 不跟随 symlink 进目标树删除；Windows 对 `REPARSE_POINT` 做对等判定；**完整批落地前 C 对检测到的目录 symlink 必须先 fail-closed 具名 Err（在删除目标内容前拒绝，不跟随删除）**；优先复用现有 fs `Err(str)` 错误面 | 当前 C `ming_fs_rm_rf` 用 `stat`+`opendir` 跟随目录 symlink 删到授权前缀外且返回 Err（tree/VM Node lstat 只摘链接且 Ok）；`rename` Windows 已存在目标文件 symlink 同族——已知缺陷 `fs-rm-rf-symlink-lstat`（P1 deferred）。测试/审计/产物影响见 §2.4、§4.1。 |
| D5 | **错误与契约**：越权继续 **M3054/M3055**（exit 101）；symlink 操作失败优先复用现有错误面，确需区分再新增诊断码（三处登记）；路径授权收紧若改变可观察行为按 stability §4.2 安全修复例外走并写清变更面（最小复现 + 零校准审计）；纯 parity 修复同样文档化；`--root` 与 fs 授权**不统一实现**但文档交叉引用 | 不新增码是默认；`--root` 的 realpath 围栏与语言 `fs` 的词法授权是两套面（§2.5）。 |
| D6 | **范围**：本批以参数化 `fs(...)` 运行时/发射路径 + 删除/rename parity 为主；MCP `--root`、构建路径等入口维持各自现有策略不强行合一 | 避免把工具面围栏或构建路径策略倒灌语言授权模型（§2.6）。 |

**明确非目标（显式）**：授权层 `realpath`；拒绝「路径中任一段为 symlink」的全局策略；8.3 短名/Unicode 大小写的完备性；把词法洞宣传成已封（§3）。

---

## 1. 背景与问题

### 1.1 已落地的 P2-3a 词法规范化（冻结于此，不改）

- `fsNormPath`/`fsPatternOf`/`fsPatternMatch`（单一事实来源 `src/checker.js`，`src/interp.js` `fsGate` 与 C `ming_fs_norm`/`ming_fs_match` 三腿镜像）在匹配前做纯字符串词法规范化：`\`≡`/`、重复分隔符折叠、`.` 丢弃、`..` 回退、相对保留前导 `..`、绝对/盘符/UNC 根处钳制、win32 仅 ASCII 大小写折叠、NUL/畸形 fail-closed；目录模式 `dir/`/`dir/**` 含自身、`/*` 不含自身。
- 已关闭：`fs("data/")` 下 `data/../secret.txt`、混合分隔符 `data/.\..\secret.txt` 字面前缀绕过（安全修复例外，stability §4.2；§164 14 条；§123 `v123.89` 单一零校准审计）；前导 `..` 不向上逃逸；C 模式表显式长度防 NUL 截断；UNC 冒号前缀 JS/C 一致。
- **仍不设防（本 ADR 的议题）**：授权层不做 `realpath`/文件系统查询——授权前缀内指向外部的**符号链接/junction/reparse point** 仍可逃逸（TOCTOU 同理）；不解析 **8.3 短名/长名** 拼写；**大小写只做 ASCII 折叠**（非 Unicode 大小写折叠）；UNC/设备路径仅词法规范化、非完整 Windows 路径语义。`docs/threat-model.md` §4.5 已如实登记。

### 1.2 操作语义层的已知分歧（独立于授权模型，P2-3a2a）

- **C `remove_dir_recursive`（`ming_fs_rm_rf`）** 用 `stat`（跟随链接）+ `opendir` 递归，而 tree/VM 单一事实 = Node `rmSync(recursive, force)` 的 **lstat 语义**（树内 symlink 只摘链接本身、不进入目标）：
  - 树内 symlink 指向外部目录时，C 腿会删到**授权前缀之外的目标内容**且返回 `Err`（tree/VM 返回 `Ok`）；
  - 根路径本身为 symlink 时同族（C 删目标内容 + `Err`；Node 摘链接 + `Ok`）。
- **`rename`**：Windows 摘除已存在目标位（`stat` 判定）对**已存在目标文件 symlink** 同族（摘目标而非链接）。
- 该分歧登记在 `GUIDE.md` §14（C fs 发射/符号链接语义分歧）与 `docs/known-defects.json` `fs-rm-rf-symlink-lstat`（P1，`deferred`）；此前裁决为登记不修（无符号链接权限的本机 win32 不可实测），现在本 ADR 裁决分片处理（§2.3/§2.4/§4）。

### 1.3 词法授权 vs realpath 围栏：两个面

- **语言 `fs(...)` 授权**（tree/VM/C 三腿统一）：**词法**路径模式匹配 + 运行时拒绝 `M3054`/静态 `M3055`；不触碰文件系统；不解析链接；不是 OS 沙箱。
- **MCP `--root <dir>`**（`docs/mcp.md` §1/§6–§7）：**工具参数路径围栏**，启动时 `realpath` 规范化 root，工具 `path`/`file` 参数经词法 + 原生 realpath（最近存在祖先）判定、拒 `..`/符号链接/junction 逃逸；同样**显式非 OS 沙箱**，校验↔spawn 存在 TOCTOU 窗口，且**不约束 `use`/运行期文件 IO/`args`**。
- **裁决**：保持两者各自实现，不强行合一；文档交叉引用差异，防止把 `--root` 的 realpath 围栏误读为语言 `fs(...)` 已解析 symlink（或反之）。

---

## 2. 维护者裁决（2026-12-28，1–6 + 细化约束）

> 本节是**裁决**；实现未开始。所有改动归 P2-3a2a（§4.1）或可选 P2-3a2b（§4.2）独立计划/提交，每项须测试、文档、stability 流程与独立审查。

### 2.1 授权模型（裁决 1）

- **保持词法匹配 + 文档化残余风险**（`docs/threat-model.md` §4.5 / N-3）；**不改为**「解析后比较仍在同一授权前缀」。
- **理由**：realpath TOCTOU、平台差异、缺失路径语义、与三腿词法合同冲突，且 Ming 非 OS 沙箱。
- `--root`（MCP）已有 realpath 围栏，**保持为工具面特例，不倒灌语言 `fs(...)`**；文档须交叉引用「词法 vs realpath 围栏」差异（`docs/threat-model.md` §4.5、`docs/mcp.md`、`GUIDE.md` §14）。

### 2.2 缺失路径 / 创建 / 删除 / rename（裁决 2）

- 授权仍看**调用方给出的路径字面**（经 P2-3a 规范化）是否匹配模式；目标不存在时用规范化字面（与现状一致）。
- **最后一段是 symlink**：授权层不解析（词法模型）；操作语义见 §2.4 的 lstat 对齐。
- **TOCTOU 接受并文档化**（与 MCP `--root` 口径一致：检查与操作之间存在窗口）。
- **不引入握持句柄方案**（跨平台 / C 腿成本高，另案）。

### 2.3 Windows 专项（裁决 3）

- 本阶段**不做授权路径匹配层**的 junction/reparse 全面检测、8.3 短名扩展、UNC/设备路径强化、Unicode 大小写折叠；继续在 `docs/threat-model.md` / `docs/known-defects.json` 登记（`fs-symlink-lexical-gap`）。
- 未来若做，须给出**可测性说明**（无管理员权限的 Windows CI 可跳过且有明确文档/守卫）+ **独立 ADR**。
- **明确区分**：**P2-3a2a 的 `remove_dir_recursive`/相关删除与 `rename` 的操作语义层**做 Windows `REPARSE_POINT` 对等判定（只摘链接本身，不跟到授权外）**属于本批**；**授权层检测不做**。

### 2.4 C / tree / VM parity（裁决 4，P2-3a2a）

- 按「lstat 语义批」修 `remove_dir_recursive`/相关删除与 `rename`：
  - **POSIX**：`lstat` 不跟随 symlink 进目标树删除（只摘链接本身，与 tree/VM Node lstat 语义一致）；
  - **Windows**：对 `REPARSE_POINT` 做对等判定（只摘链接，不跟授权外）；须写清 API 方向——如 `GetFileAttributesW` + `FILE_ATTRIBUTE_REPARSE_POINT`（或等价 `lstat`/Win32 判定）、目录链接摘除方式（`RemoveDirectoryW`）与文件链接摘除方式（`DeleteFileW`）、以及 **mingw 跨编译可编译性**（头文件/链接库/`_WIN32` 守卫）；具体实现以 P2-3a2a 实测为准。
- **完整 lstat 批落地前**：**C 腿对检测到的目录 symlink 必须 fail-closed 具名 `Err`**（在删除目标内容前拒绝，不跟随删除）；优先复用现有 fs `Err(str)` 错误面，确需新诊断码按三处登记（`src/diag.js` CODES、`docs/diagnostics.md`、测试）。
- **测试要求**：Linux/macOS CI 建真实 symlink 覆盖（tree/VM/C 三腿）；**Windows 无权限 skip + 文档**（不伪绿、不假红）；**验证 tree/VM `rename`/delete 在 Windows 对已存在 symlink 目标的实际语义后再声称 parity**。
- **验收清单**（并入 P2-3a2a；当前未实现）：
  1. POSIX `lstat` 不跟随 symlink 进目标树删除；
  2. Windows `REPARSE_POINT` 对等判定（仅摘链接；目录/文件链接摘除方式；mingw 交叉编译可编译性）；
  3. 过渡期 C 对检测到的目录 symlink fail-closed 具名 `Err`（在删除目标内容前拒绝，不跟随删除）；
  4. Linux/macOS CI 真实 symlink 测试；Windows 无权限 skip + 文档；Windows tree/VM `rename`/delete 对已存在 symlink 目标的实测语义后再声称 parity；
  5. C 输出/fixtures/golden 影响评估与 **stability §4.2 零校准审计**清单（fs 程序 C 产物可能新增 lstat helper；**非 fs 程序 C 产物逐字节不变**原则）；
  6. 文档同步（`GUIDE.md` §14、`docs/threat-model.md` §4.5/§7、`docs/known-defects.json` 状态、`docs/improvement-plan.md` P2-3、`docs/plan.md` N-3/§33）。

### 2.5 错误与契约（裁决 5）

- 越权继续 **M3054/M3055**（exit 101），不变。
- symlink 操作失败优先复用现有错误面（`Err(str)`）；确需区分再**新增诊断码**并按三处登记。
- 路径授权收紧若改变可观察行为，按 **stability §4.2 安全修复例外**走并写清变更面（**最小复现 + 零校准审计**）；**纯 parity 修复同样文档化**（最小复现 + 受影响的既有断言/黄金逐条审计）。
- `--root` 与 fs 授权**不统一实现**，但文档交叉引用（见 §1.3）。

### 2.6 范围（裁决 6）

- 本批以参数化 `fs(...)` 运行时/发射路径 + 删除/rename parity 为主。
- MCP `--root`、构建路径等入口维持各自现有策略，不强行合一。

---

## 3. 明确非目标

| 不做 | 理由 / 去向 |
|---|---|
| 授权层 `realpath` / 「解析后比较仍在授权前缀」 | TOCTOU、平台差异、缺失路径语义、与三腿词法合同冲突；Ming 非 OS 沙箱（§2.1）。 |
| 拒绝「路径中任一段为 symlink」的全局策略 | 会改变合法程序语义且非 OS 沙箱职责；不在本裁决。 |
| 8.3 短名 / Unicode 大小写的完备性 | 本阶段不做；继续登记（`fs-symlink-lexical-gap`）；未来须可测性说明 + 独立 ADR（§2.3）。 |
| 授权层 Windows junction/reparse/UNC/设备路径全面检测 | 同上；与 P2-3a2a **操作语义层** `REPARSE_POINT` 判定区分（§2.3/§2.4）。 |
| 把词法洞宣传成已封 / 把 `--root` 围栏当作语言 `fs` 防线 | 诚实边界；Ming 非 OS 沙箱（`docs/threat-model.md` §4.5/§4.7）。 |
| 握持句柄（openat/handle-based）方案 | 跨平台 / C 腿成本高；另案（§2.2）。 |

---

## 4. 计划切片（均未开始）

### 4.1 P2-3a2a（优先安全批）：C/tree/VM 删除·rename lstat parity + 测试

- **范围**：`remove_dir_recursive`/相关删除与 `rename` 的 lstat 语义 parity（POSIX `lstat`；Windows `REPARSE_POINT` 仅摘链接）；过渡期 C 对检测到的目录 symlink fail-closed 具名 `Err`；测试与文档/审计。
- **验收清单**：见 §2.4 六项（POSIX lstat / Windows `REPARSE_POINT` / interim fail-closed / Linux+macOS symlink tests / Windows skip 文档 / stability §4.2 零校准审计 / C 快照影响：fs 程序产物可能新增 lstat helper，非 fs 程序产物逐字节不变原则）。
- **状态**：**待排期（实现未开始）**；优先于 P2-3a2b 与 ADR-037 M1。对应已知缺陷 `fs-rm-rf-symlink-lstat`（P1，`deferred`）。

### 4.2 P2-3a2b（可选）：更严文档 / 诊断

- 在不改授权模型的前提下补强文档与诊断（例如更明确的残余风险提示/错误区分）；**可选**，不阻塞 P2-3a2a。
- 状态：**待排期（实现未开始）**。

### 4.3 与 ADR-037 的调度

- [`docs/adr-037-loop-invariants.md`](adr-037-loop-invariants.md) 的 **M1 仅在有带宽且不挤占 P0/安全批时开**——P2-3a2a（安全批）优先；ADR-037 M0 裁决本身零代码（见其 §6）。

---

## 5. 交叉链接与文档同步

- [`docs/threat-model.md`](threat-model.md) §4.3（ADR-037 M0）与 §4.5（fs 授权词法边界与残余 + known-defects 指针 + `--root` 特例）、§7 修订记录。
- [`docs/plan.md`](plan.md) N-3 与 §33 裁决记录；[`docs/improvement-plan.md`](improvement-plan.md) P2-3 状态（P2-3a2 裁决 + 切片）。
- [`docs/stability-contract.md`](stability-contract.md) §4.2 安全修复例外；[`docs/mcp.md`](mcp.md) §1/§6–§7 `--root` realpath 围栏与 TOCTOU 口径。
- [`docs/known-defects.json`](known-defects.json)：`fs-symlink-lexical-gap`（P2 `documented-limit`）、`fs-rm-rf-symlink-lstat`（P1 `deferred`）。
- [`GUIDE.md`](../GUIDE.md) §14（词法规范化边界、C 符号链接语义分歧）与修订记录；[`docs/quickref.md`](quickref.md) 行内提示。
- 历史先例：[`docs/adr-023-c-fs-emission.md`](adr-023-c-fs-emission.md)、[`docs/adr-024-c-fs-emission-2.md`](adr-024-c-fs-emission-2.md)、[`docs/adr-035-linear-resources.md`](adr-035-linear-resources.md)。

---

## 6. 本次落盘范围与诚实边界

- **新增本 ADR** `docs/adr-038-fs-symlink-policy.md`；同步 `docs/threat-model.md` §4.3/§4.5/§7、`docs/proof-protocol.md` §12、`docs/improvement-plan.md` P2-3/P3-4、`docs/plan.md` N-3/§33、`docs/known-defects.json`（updated 2026-12-28 + 3 项新增 → 18 项）、`tests/sections/sec-159.mjs` v159.5（15→18，仍 1 条）、`GUIDE.md` 未发布条目 + §14 规范性行、`README` 三语、`AGENTS.md` §3 行内（160 行）、`docs/quickref.md` 126/398 行（400 行）。
- **未改**：`src/`、`bin/`、`tests/run.mjs`、工作流、`package.json`/版本、覆盖率基线、支持矩阵、bench、任何诊断码/语言语法/运行时行为/授权匹配实现；未 push。
- **诚实边界**：本 ADR 是裁决落盘，**不是**实现交付。当前事实仍是：授权层仅词法匹配、不解析 symlink/junction/reparse/8.3/Unicode；C `remove_dir_recursive`/`rename` 的符号链接语义分歧**未修**（`fs-rm-rf-symlink-lstat` deferred）；P2-3a2a/P2-3a2b 均未开始。不得引用本 ADR 声称「符号链接已安全防护」「Windows 路径边界已完备」或「C/tree/VM 已 parity」。
