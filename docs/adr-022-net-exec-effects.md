# ADR-022: 参数化效果 batch 3——`net(host=)` 与 `exec(allow=)`（roadmap §6.2 语法形态）

> **状态**:**已裁决 go（架构师，2026-11-29，维护者 standing workflow 视为点名；ADR-021 §1 登记候选兑现）**。版本 v1.11.0（minor，additive）。
> **来源**:roadmap §6.2 原文语法 `with net(host = "api.example.com", scheme = "https")` / `with exec(allow = ["git", "make"])`。
> **关联**:ADR-021（fs 先例：混列语法/模式文法/M3055 包含/M3054 运行时单点强制/裸名兼容零破坏——全部骨架沿用）。

---

## 1. 语法（两种新形态,扩展 with 参数文法）

1. **命名参数**:`with net(host = "api.example.com")` —— 键 = 字面量标识符 `host`、值 = 字符串字面量（注入卫生同 fs：禁插值/变量，非字面量 M2001）；`scheme = "https"` 登记候选（MVP 忽略具名?否——**MVP 拒绝未知键具名**，scheme 入 batch 4 不静默）。
2. **数组参数**:`with exec(allow = ["git", "make"])` —— 值 = 字符串数组字面量（元素各为字面量;空数组 = 允许集为空 = 全拒,合法但无意义,如实允许）。
3. 裸 `net`/裸 `exec` = 无界授权，语义不变（零破坏锚）。混列/多参数 = 并集（同 fs 先例）。**仅 `host`/`allow` 两键合法**，其他键/其他效果带参 → M2008 族具名拒绝。

## 2. 语义

- **net host 授权**:作用于 `net.http_get`/`net.http_request`/`http_request_opts`——请求 URL 的 **host 段**（`://` 之后至首个 `/`/`?`/`:`;字符串切片,解析失败 = fail-closed 拒绝）∈ 授权集（精确相等,MVP 不做通配/子域）。拒绝 → **M3056[net-host-denied]** panic exit 101（消息含 URL host/活跃授权集/当前 fn）。
- **exec allow 授权**:作用于 `proc.exec`（含 spawn_all 底层?——spawn_all 逐条走 exec 同点强制）——**argv 首元素的基名**（路径剥离到最后一 `/`/`\` 后;`git`/`/usr/bin/git` 皆匹配 `git`）∈ allowlist。拒绝 → **M3057[exec-cmd-denied]** panic exit 101。
- **静态包含（M3055 扩展,不新码）**:同一 M3055 码,net/exec 各按自己的键集做包含判定（host 精确相等集合包含;allow 列表子集）;裸名 = 无界向后兼容;被调方裸名 = 无界要求不可证明覆盖 → M3055。
- **C 后端**:同 fs 前提——net/proc 效果函数永不 C1 eligible,无发射,fail-closed 既有;cbackend 的 fs 具名门**扩展覆盖 net/proc**（拒绝原因显式化,一行改动）。
- **wasm**:net/proc 效果函数永不 eligible（现状）→ 单点强制即全部真实执行面。

## 3. 测试与登记

- §123 增量:语法正例/具名拒绝（未知键/非字面量/其他效果带参）/net 三形态（host 命中·未命中·URL 解析失败 fail-closed）/exec（allowlist 命中·越权·基名剥离·argv 首参）/spawn_all 底层穿透/M3055 扩展矩阵/裸名零破坏锚。估 12–16 条。
- 诊断双码三处登记（M3056/M3057）。
- 零破坏锚:裸 net/exec 程序输出逐字节不变。

## 4. 明确不做（登记）

`scheme` 参数、host 通配/子域、端口语义、exec 参数级 allow、C 真实发射（独立 ADR）、URL 解析的完整 RFC 语义（MVP 字符串切片,失败 fail-closed）。

> **P2-3b 修订（2026-12-27，未发布；维护者裁决）**：`exec(allow = [...])` 条目扩展两形态——无 ASCII 空白保持 legacy argv 首参基名匹配任意参数（M3057 旧消息逐字节不变）；含 ASCII 空白条目为精确 argv 模板（按 ASCII 空白切分，无引号/转义/通配，argv[0] 基名=首 token 基名且参数逐项相等；含空白条目仅模板匹配；空串/纯空白永不匹配；条目间 OR）。M3055 增 `execParamCovers`（legacy 基名覆盖同命令模板，模板仅逐字相同或被 legacy 覆盖，不反向；空白条目保守拒绝）。§4 中“exec 参数级 allow 不做”由本节部分收窄：模板交付；通配/引号转义/参数含空白表达仍不做。
