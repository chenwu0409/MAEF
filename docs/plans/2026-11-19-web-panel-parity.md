# 桌面插件面板 ↔ web 实时面板 对齐规格

- 日期：2026-11-19
- 状态：**规格草案**（只写文档，不改代码）
- 判据来源：`C:\Users\<user>\Desktop\MAEF面板\maef-live-panel.mjs`（643 行，独立 node 脚本，参照实现，只读）
- 改造对象：`F:\projects\MAEF\plugins\maef-desktop-panel\`（Solid 插件，宿主 opencode）
- 唯一数据源约束：插件只有 `@opencode/plugin` 一个依赖（`plugins/maef-desktop-panel/package.json:14-16`），**没有 SQLite 依赖**，因此读不了 `build/three-role-live/*/run/work-loop.db`，也读不了 instance 的 `opencode.db`。
- 本文件不授权任何实现。实现需要按 `AGENTS.md` 走单独授权。

---

## 0. 术语与口径

| 词 | 含义 | 备注 |
| --- | --- | --- |
| 轮次（round） | 一次 work-loop 运行，对应 `work_loop_runs` 的一行 | web 面板叫它「轮次」，目录名是 `run-01`、`run-02`；MAEF 侧它的标识是 `run_id`，形如 `run_<32 位十六进制>`（`packages/maef-core/src/util.ts:24` 的 `newId("run")`） |
| 当前轮次 | 正在跑或最后跑的那一轮 | web 取 `rounds[0]`（按账本 mtime 倒序，`maef-live-panel.mjs:82`） |
| 快照 | `.maef/work/progress.json` 的内容 | 契约在 `packages/maef-gui/src/progress-view.ts:178-204`，写入点在 `packages/maef-cli/src/work-loop-commands.ts:1949-1989` |
| 判据 | 负责人目视对照 web 面板得出的「至少改成和 web 面板一样」 | 本规格把这条判据拆成 22 条可验证的差异（D-01…D-22） |

**命名冲突提示（必须在实现前定夺）**：`packages/maef-cli/src/round-commands.ts` 里的 "round" 是**另一种**东西（`plan` / `run` / `resume` 的规格轮次，与 work-loop 的运行无关）。本规格沿用负责人给定的目录名 `.maef/work/rounds/`，但在文件与字段里一律用 `run_id` 命名，避免把两种 round 混成一个词。若负责人更倾向 `.maef/work/runs/`，只需替换目录名，本规格其余部分不变（见 §11 风险 R-06）。

---

## 1. 现状基线（2026-11-19 实测）

```
npx vitest run --root . plugins/maef-desktop-panel
→ Test Files 1 failed | 6 passed (7)；Tests 1 failed | 136 passed (137)
```

唯一失败项是**改动前就存在的**：`plugins/maef-desktop-panel/tests/boundary.test.ts:58-61`
`has exactly one method` 期望 `["status"]`，而 `src/contract.ts:179-189` 已经有 `status` 和 `progress` 两个方法。
本规格会让 IPC 增加到三个方法（`status` / `progress` / `rounds`），因此该断言**必须**在本轮改成期望 `["status", "progress", "rounds"]`，否则失败数会从 1 变成 1 但性质从「遗留」变成「新增」。

其它可复用的测试资产：
- `plugins/maef-desktop-panel/tests/progress.test.ts`（27 项，快照读取 + bridge）
- `plugins/maef-desktop-panel/tests/panel-view.test.ts`（58 项，纯视图模型）
- `plugins/maef-desktop-panel/tests/panel-controller.test.ts`（12 项，控制器）
- `plugins/maef-desktop-panel/tests/bridge.test.ts`（16 项，bridge）
- `packages/maef-cli/tests/progress-snapshot.test.ts`（宿主写快照）
- `packages/maef-gui/tests/progress-view.test.ts`（快照契约解析）
- `tests/integration/gui-parity.test.ts`（GUI 与 CLI 同文）

**没有 DOM 测试环境**：仓库里没有 `testing-library` / `jsdom` / `happy-dom` 依赖（已全仓 `package.json` 检索确认）。因此 JSX 层的自动化断言只能落在「视图模型 + 源码文本」两个层面，真正的像素呈现由负责人目视验收（§10.2）。

---

## 2. 差异表总览

| 编号 | 一句话标题 | 性质 |
| --- | --- | --- |
| D-01 | 没有轮次下拉框 | 需要宿主侧配套 + 插件侧读取 |
| D-02 | 顶栏不是一条中文横栏 | 纯呈现 |
| D-03 | 预算文案与口径不同 | 纯呈现 |
| D-04 | 没有「实例存活（端口）」 | 纯数据源缺失 |
| D-05 | 没有「占盘」 | 纯数据源缺失（登记为不抄） |
| D-06 | 没有「更新于 HH:MM:SS」时钟 | 纯呈现 |
| D-07 | 没有「只读 · 每 2 秒刷新」标注 | 纯呈现 |
| D-08 | 面板主标题是英文 "MAEF team" | 纯呈现 |
| D-09 | 区块标题与 web 的 h2 文案不一致 | 纯呈现 |
| D-10 | 图例只有 3 行，web 有 4 行 | 纯呈现 |
| D-11 | 图例/正文仍写「编排者」，负责人要求「摩根」 | 纯呈现 + 命名取舍 |
| D-12 | 表格里的角色是英文 id，web 是中文角色名 | 纯呈现 |
| D-13 | 时间轴是两行，web 是一行 | 纯呈现 |
| D-14 | 时间轴显示 ISO 8601 原始串，web 是本地 HH:MM:SS | 纯呈现 |
| D-15 | 时间轴没有 detail 短注 | 纯呈现（数据已在快照里） |
| D-16 | 时间轴圆点没有压在竖线上 | 纯呈现 |
| D-17 | 派发表是 7 列，web 是 6 列 | 纯呈现 |
| D-18 | 派发表「来自」列显示原始 source，web 显示「任务书（宿主）」 | 纯呈现 |
| D-19 | 派发表有「时刻」列（ISO 串），web 没有 | 纯呈现 |
| D-20 | 会话卡没有消息数 / 最近更新 | 需要宿主侧配套（可行） |
| D-21 | 会话卡没有活动流 | 纯数据源缺失（登记为不抄） |
| D-22 | 会话卡 pill 口径不同（运行时 busy/idle vs 派发状态） | 有意差异（保持插件口径） |
| D-23 | 会话卡单列，web 是两列 grid | 纯呈现 |
| D-24 | intent / report 卡片标题与行文与 web 不同 | 纯呈现 |

（实际 24 条，D-01…D-24；标题栏与「会话卡」的两条合并说明见各条正文。）

---

## 3. 逐条差异与改造规格

> 每条格式：**web 位置** → **插件位置** → **性质** → **改造规格**（改什么 / 改哪个文件 / 改哪个函数或 JSX 块 / 判据）。
> 判据一律写成可自动核对的句子（可落成一个 `it(...)`），或写成负责人目视的一句话（标「目视」）。

### D-01 没有轮次下拉框

- **web 位置**：`maef-live-panel.mjs:68-84`（`listRounds()` 扫描 `build/three-role-live/*/run/work-loop.db`）→ `:488`（`<select id="picker">`）→ `:523-525`（把 `data.rounds` 填进下拉框，`onchange` 切轮次）→ `:513`（请求带 `?round=<name>`）。
- **插件现状**：`plugins/maef-desktop-panel/src/panel.tsx` 全文没有 `<select>`；`src/panel-view.ts:319-323` 的图例里第 1 行被**故意删掉**（注释见 `src/panel-view.ts:27-37`：「轮次下拉框…一个面板服务一个项目」）；`src/progress-read.ts:55-57` 只认 `<root>/.maef/work/progress.json` 一个文件。
- **性质**：**需要宿主侧配套 + 插件侧读取**。插件没有 SQLite，扫不了 `build/three-role-live/*`；必须由宿主把每一轮的进度快照另存一份到项目内，插件列目录。
- **改造规格**：完整方案见 **§4**（含目录布局、契约、函数签名、宿主写入点、当前轮次判定、数据流、失败闭合）。
- **判据**：
  - 自动：`listRoundsForProjectRoot` 在 `rounds/` 目录有 3 个快照时返回 3 项，按 `writtenAt` 倒序；目录不存在时返回 `kind:"unavailable"` 且 `rounds` 为空数组，**不抛错**。
  - 自动：选中一个非当前轮次后，面板正文里的 `run_id` 等于该轮的 `run_id`，且 `progress.json` 的内容没有被改动。
  - 目视：面板顶栏有一个下拉框，里面列着每一轮的名字，选中别的轮次后下面的时间轴、派发表、角色卡整块换成了那一轮的内容。

### D-02 顶栏不是一条中文横栏

- **web 位置**：`:486-495`（`.bar` 一条横栏：`h1`「MAEF 实时面板」+ 下拉框 + `#state` + `#budget` + `#life` + `#disk` + `#clock` + 右侧「只读 · 每 2 秒刷新」），CSS 在 `:437-439`。
- **插件现状**：`src/panel.tsx:108-133`（一行：`h3` 标题 + 英文 `Refresh` 按钮）→ `:134-137`（英文说明段落）→ `:143-155`（`<pre>` 状态文本）→ `:159-163`（`Last refresh: …`）→ 之后才是「运行概况」卡片（`src/panel-view.ts:668`，渲染在 `src/panel.tsx:302-345`）。
- **性质**：纯呈现。
- **改造规格**：
  - 改 `src/panel.tsx` 的 `TeamPanel`（`:90-166`）的 `:108-133` 这一块：改成一条 `display:flex; flex-wrap:wrap; gap:12px; align-items:center` 的横栏（样式抄 web 的 `.bar`：背景 `#161b21`、边框 `1px solid #232b34`、圆角 8px、内边距 `10px 12px`）。
  - 横栏内容与文案（中文，逐字固定）：
    1. 标题：`MAEF 实时面板`（D-08）
    2. 轮次下拉框（D-01）
    3. 状态 pill：文字是快照里的原始 state 串（`src/panel-view.ts:634` 的 `board.state`），颜色按 `statusTone()`（`src/panel-view.ts:332-342`）
    4. 预算：`预算 {consumed}/{total} 次派发 · 用时 {elapsed}s`（D-03）
    5. 时钟：`更新于 {HH:MM:SS}`（D-06）
    6. 右侧靠右：`只读 · 每 2 秒刷新`（D-07）
  - 删除 `:134-137` 的英文说明段落、`:159-163` 的 `Last refresh:` 行；把 `Refresh` 按钮改成中文 `立即刷新`，保留在横栏最右（D-02 的取舍见 §10.3）。
  - 「运行概况」卡片（`src/panel.tsx:302-345`）**保留但改名**为「运行详情」，内容精简为：`run_id`、快照写于、任务引用、项目引用、阻塞原因、freshness 说明；状态 pill 与预算条上移到横栏（否则与 web 顶栏重复，见 D-03）。
- **判据**：
  - 自动：`src/panel.tsx` 源码不再包含 `Read-only view of the MAEF Core` 与 `Last refresh:`（可用 `tests/boundary.test.ts` 现有的「读源码文本」手法新增断言）。
  - 自动：源码包含字面量 `只读 · 每 2 秒刷新`、`更新于`、`预算`。
  - 目视：面板最上面是**一条**横条，横条里从左到右依次是「MAEF 实时面板」、轮次下拉框、状态小圆牌、预算与用时、更新时间，最右边写着「只读 · 每 2 秒刷新」。

### D-03 预算文案与口径不同

- **web 位置**：`:529` `预算 {consumed}/{total} 次派发 · 用时 {elapsed}s`；`elapsed` 是服务端算的秒数（`:316-323`：`Date.now() - started_at`，`total` 是 `deadline_at - started_at`）。
- **插件现状**：`src/panel-view.ts:357` `headText: 已用 {consumed} / 总量 {total} 次派发`；`src/panel.tsx:312` 渲染 `预算：{headText}`；`src/panel-view.ts:649-653` 的 `span.text` 是 `{startedAt} → {deadlineAt}`（两段 ISO 原始串），渲染在 `src/panel.tsx:331` 的「用时（开始 → 期限）」。
- **性质**：纯呈现。**注意口径**：插件的快照里 `started_at` / `deadline_at` 是 ISO 串，但快照里没有「现在」这个时刻，所以插件**不能**算出 web 那种经过秒数，除非拿宿主写入时刻 `written_at` 当基准。约定：用 `written_at - started_at` 得到「已用时」，用 `deadline_at - started_at` 得到「总时长」，两者都由**快照里的两个时刻**相减得出，不引入面板自己的时钟；面板不显示「正在流逝」的秒数（web 的 `elapsed` 是服务端每次请求现算的，会自己往前跳）。
- **改造规格**：
  - 改 `src/panel-view.ts` 的 `budgetView()`（`:345-359`）：`headText` 改成 `预算 {consumed}/{total} 次派发 · 用时 {elapsedText}`，`elapsedText` 由 `elapsedSeconds` 格式化（`${s}s`）。
  - 在 `src/panel-view.ts` 新增 `elapsedView(startedAt: string, deadlineAt: string, writtenAt: string)`：两个 ISO 串相减得到秒数，任一不可解析时返回 `null`，`null` 时显示 `--`（不猜）。
  - `PanelBudgetView` 增加字段 `elapsedSeconds: number | null`、`totalSeconds: number | null`。
  - `src/panel.tsx` 的 `HeaderCard`（`:302-345`）不再显示预算条与「用时（开始 → 期限）」这两行（它们上移到顶栏 D-02）。
- **判据**：
  - 自动：`elapsedView("2026-11-19T00:00:00Z","2026-11-19T00:10:00Z","2026-11-19T00:01:00Z").elapsedSeconds === 60`；起始时刻不可解析时为 `null`。
  - 自动：渲染文本形如 `预算 3/10 次派发 · 用时 60s`。
  - 目视：顶栏里能看到「预算 3/10 次派发 · 用时 60s」这样一行字。

### D-04 没有「实例存活（端口）」

- **web 位置**：`:325-336` 读 `build/three-role-live/<name>/config/work-loop.config.json` 的 `base_url` 取端口 → `:120-136` `portAlive()` 用 TCP 探活 → `:530-532` 显示「实例还活着（端口 1234）」或「已停止，无进程占用」。
- **插件现状**：`src/panel-view.ts` 无对应字段；`src/panel.tsx` 无对应 UI。
- **性质**：纯数据源缺失。插件的项目根来自授权（`src/bridge.ts:97-99`），`build/three-role-live/` 不在项目根内，插件的读取范围被设计成「只读 `.maef/**`」（`src/progress-read.ts:5-13`）。
- **改造规格**：**本轮不抄**（见 §11 R-04）。若负责人坚持要，替代路径是宿主把「实例端口 + 是否存活」写进快照（新增可选字段 `instance_port` / `instance_alive`），由宿主去探活——但探活会从「面板只读一个文件」变成「面板间接依赖一个活着的进程」，与插件的只读定位相冲。建议保留 web 之外的独立观察工具承担这件事。
- **判据**：目视——面板上**没有**「实例还活着」这一行；负责人若要，另用 web 面板看实例存活。

### D-05 没有「占盘」

- **web 位置**：`:86-118` `dirSize()` 递归统计 `build/three-role-live/<name>` 与 `%TEMP%/maef-<name>`，`:533` 显示「占盘 X MB（仓库） + Y MB（临时）」。
- **插件现状**：`src/panel-view.ts:30-32` 明确写了「**占盘**…是关于观察工具自身的事实，而不是关于项目的事实」，故意不抄。
- **性质**：纯数据源缺失。
- **改造规格**：**本轮不抄**，理由同上（`src/panel-view.ts:30-32` 的既有立场保留）。若要抄，只能由宿主在写快照时把两个目录的大小写进快照，且每 2 秒写一次全树大小对宿主是浪费。
- **判据**：目视——面板上没有「占盘」字样。

### D-06 没有「更新于 HH:MM:SS」时钟

- **web 位置**：`:534` `更新于 {hhmm(Date.now())}`（`hhmm` 在 `:502-507`，本地时区）。
- **插件现状**：`src/panel.tsx:159-163` 是 `Last refresh: {new Date(refreshedAt).toLocaleString()}`（英文 + 本地化长格式）；快照里的 `written_at` 在「运行概况」卡片里以 ISO 串显示（`src/panel.tsx:332`）。
- **性质**：纯呈现。
- **改造规格**：在 `src/panel-view.ts` 新增纯函数 `formatMomentOf(iso: string): string`（本地时区 `HH:MM:SS`，不可解析或空串时返回 `--:--:--`，与 web 的 `hhmm` 同规则）；`src/panel.tsx` 顶栏用 `formatMomentOf(board.writtenAt)` 或刷新时刻渲染 `更新于 {…}`。
  - 取舍：用**面板刷新时刻**（`refreshedAt`）还是**快照写入时刻**（`written_at`）？两者含义不同。建议同时给：`更新于 {刷新时刻}` + 顶栏下一行小字 `快照写于 {快照时刻}`。负责人目视时要能分清「我什么时候看的」和「数据是什么时候的」。
- **判据**：
  - 自动：`formatMomentOf("2026-11-19T13:05:09Z")` 匹配 `/^\d{2}:\d{2}:\d{2}$/`；`formatMomentOf("")` === `"--:--:--"`。
  - 目视：顶栏有一处「更新于 21:05:09」。

### D-07 没有「只读 · 每 2 秒刷新」标注

- **web 位置**：`:494` `<span class="muted" style="margin-left:auto">只读 · 每 2 秒刷新</span>`。
- **插件现状**：`src/gui.tsx:75-77` 确实有 2000 ms 轮询（`setInterval(() => progressController.refresh({ quiet: true }), 2000)`），但面板上没有任何文字说明；`src/panel.tsx:134-137` 的英文段落只说了「read-only」，没说刷新频率。
- **性质**：纯呈现（轮询已存在，见任务说明）。
- **改造规格**：见 D-02 第 6 项。轮询本身**不改**（`src/gui.tsx:75-77` 保持），但轮询的内容要扩到「轮次列表 + 当前轮次快照」（§4.6）。
- **判据**：
  - 自动：`src/gui.tsx` 源码含 `}, 2000);`（回归保护）。
  - 目视：横栏最右边写着「只读 · 每 2 秒刷新」。

### D-08 面板主标题是英文 "MAEF team"

- **web 位置**：`:487` `<h1>MAEF 实时面板</h1>`。
- **插件现状**：`src/gui.tsx:36-40` 的 i18n 只有 `en: { title: "MAEF team" }`；`src/panel.tsx:117` 渲染 `props.title`。
- **性质**：纯呈现。
- **改造规格**：`src/gui.tsx:36-40` 的 i18n 增加 `zh: { title: "MAEF 实时面板" }`（若宿主 i18n 只支持 `en`，则把 `src/panel.tsx:117` 的标题写死为中文常量并保留 i18n key 给英文环境）。`src/panel.tsx` 顶栏第 1 项用这个标题。
- **判据**：目视——横栏第一个字是「MAEF 实时面板」。

### D-09 区块标题与 web 的 h2 文案不一致

- **web 位置**：`:547` `时间轴（谁在什么时候把什么交给谁）`、`:555` `宿主账本：派发（一次问答 = 一行）`、`:566` `intent ＝ 编排者的派工单`、`:579` `report ＝ 角色交回的回执`、`:588` `暂停`、`:594` `三个真实会话（谁是谁）`。
- **插件现状**：卡片标题在 `src/panel-view.ts:667-676`（`blocks` 数组）：`运行概况` / `图例` / `时间轴` / `派发表` / `intent 派工单` / `report 回执` / `暂停` / `角色会话`；渲染在 `src/panel.tsx:374`（`时间轴（${n}）`）、`:414`（`派发表（${n}）`）、`:465`、`:499`、`:530`。
- **性质**：纯呈现。
- **改造规格**：把 web 的 h2 文案逐字搬过来，计数放在标题后的括号里：`时间轴（谁在什么时候把什么交给谁）· 12` 等。改 `src/panel-view.ts` 的 `blocks` 数组（`:667-676`）与 `src/panel.tsx` 各 Card 的 `title`。
  - 取舍：web 用 h2（大标题、块之间留白），插件是卡片（自带标题栏）。保留插件的卡片形态，只统一**字样**；这样差距只剩「块标题的字号与间距」，不构成判据违反。
- **判据**：自动——`src/panel-view.ts` 中出现字面量 `时间轴（谁在什么时候把什么交给谁）` 与 `宿主账本：派发（一次问答 = 一行）`。

### D-10 图例只有 3 行，web 有 4 行

- **web 位置**：`:539-544`，第 1 行讲下拉框（`· 下拉框＝每一轮带工具的真实运行（run-01 起）…跑完就停，不会占着内存或进程，只会留下磁盘上的记录。`），其余 3 行讲状态 / 派发 / intent-report。
- **插件现状**：`src/panel-view.ts:319-323` 的 `PANEL_LEGEND_LINES` 只有 3 行，注释（`:312-318`）说明第 1 行被删掉了。
- **性质**：纯呈现（配合 D-01）。
- **改造规格**：`PANEL_LEGEND_LINES` 改为 4 行，第 1 行按插件口径改写（插件的轮次来自项目内的快照目录，不是 `build/three-role-live`）：
  `· 下拉框＝这个项目的每一轮工作循环运行。每轮都有自己的一份进度快照，跑完就停，不会占着内存或进程，只会留下磁盘上的记录。`
  其余 3 行**逐字保留** web 的原文（`src/panel-view.ts:320-322` 已与 web `:541-543` 一致）。
- **判据**：自动——`PANEL_LEGEND_LINES.length === 4`，且 `[0]` 以 `· 下拉框＝` 开头。

### D-11 图例与正文仍写「编排者」，负责人要求「摩根」

- **web 位置**：`:500` `const ROLE = { orchestrator: "编排者 Orchestrator", builder: "构建者 Builder", guardian: "监督者 Guardian" }`；`:32-36` 服务端同名常量；图例正文 `:542-543` 出现「编排者」3 次。
- **插件现状**：`src/panel-view.ts:285-292` `PANEL_ROLE_NAMES = [{orchestrator,"Morgan"},{builder,"Leo"},{guardian,"Claire"}]`；会话卡标题显示 `Morgan`（`src/panel.tsx:590`），第二行显示 id `orchestrator`（`src/panel.tsx:594`）；但 `src/panel-view.ts:321-322` 的图例正文写的是「编排者」「构建者/监督者」；时间轴文案也直接插英文 id（`src/panel-view.ts:467` `宿主把这一轮任务发给 ${role}`，此处 `role` 是 `orchestrator`）。
- **性质**：纯呈现 + 命名取舍。
- **改造规格**：见 **§9**（同时满足两边的方案）。
- **判据**：自动——`src/panel-view.ts` 中出现字面量 `摩根`；图例正文不再出现裸的「编排者先派工单」而写成带人名的写法。

### D-12 表格里的角色是英文 id，web 是中文角色名

- **web 位置**：`:558-559` 派发表用 `roleName(d.role)` / `roleName(d.source)`；`:501` `roleName` 的缺省是 `-`。
- **插件现状**：`src/panel-view.ts:528-529` 直接把 `dispatch.targetRole` / `dispatch.source`（英文 id）交给视图；`src/panel.tsx:436-437` 原样渲染。
- **性质**：纯呈现。
- **改造规格**：在 `src/panel-view.ts` 新增 `displayNameOf(role: string): string`（映射见 §9），在 `dispatchTableView()`（`:524-534`）、`timelineView()`（`:436-515`）、`intentViews()`（`:547-557`）、`reportViews()`（`:562-572`）、`sessionViews()`（`:595-616`）里统一替换裸 id。
  - 未知 role（快照里出现表里没有的角色）→ 原样显示该 id，**不猜**（沿用 `src/panel-view.ts:385-386` 的既有口径）。
- **判据**：自动——`displayNameOf("orchestrator")` 含「摩根」；`displayNameOf("nobody")` === `"nobody"`。

### D-13 时间轴是两行，web 是一行

- **web 位置**：`:549-550` 一个 `<div class='tl-item …'>` 里是 `<span class='tl-time'>21:03:11</span> · {文字} <span class='muted tiny'>（{detail}）</span>`——**一行**。
- **插件现状**：`src/panel.tsx:389-392`：上面一个 `<div>` 放 `entry.label`，下面一个 `<div>` 放 `entry.moment`——**两行**。
- **性质**：纯呈现。
- **改造规格**：改 `src/panel.tsx` 的 `TimelineCard`（`:372-402`）里的条目块：改成一行，`display:flex; gap:6px; align-items:baseline`，顺序为 `时刻`（`.tl-time` 色 `#7e8b98`，12px）→ `·` → `文字`（13px）→ `（detail）`（muted `#8d9bab`，12px）。
- **判据**：目视——时间轴里每一条只有一行字，时间在最左边，后面跟着「·」和事件描述。

### D-14 时间轴显示 ISO 8601 原始串，web 是本地 HH:MM:SS

- **web 位置**：`:502-507` `hhmm()`：本地时区 `HH:MM:SS`。
- **插件现状**：`src/panel-view.ts:512` `moment: event.createdAt`（快照里的 ISO 串原样），渲染在 `src/panel.tsx:391`。
- **性质**：纯呈现。
- **改造规格**：`PanelTimelineEntry` 的 `moment` 字段**保留原串**（快照里的事实，不能丢），另加 `momentText: string`（本地 `HH:MM:SS`）；渲染用 `momentText`，原始 ISO 串放到 `title` 属性里供悬停查看。
  - 取舍见 §5.3。
- **判据**：自动——`formatMomentOf("2026-11-19T13:05:09Z")` 形如 `21:05:09`（本地时区）；面板文本里**不出现** `T` 和 `Z`。

### D-15 时间轴没有 detail 短注

- **web 位置**：`:271` `消息键 {message_key.slice(0,12)}…`、`:283` `决定 {decision}`、`:290` `结论 {outcome}`、`:261` `预算 {budget_total} 次派发`。
- **插件现状**：`src/panel-view.ts:131-145` 的 `PanelTimelineEntry` **没有 detail 字段**；`src/panel-view.ts:369-380` 的 `detailOf()` 已经把事件 detail 解析成对象（只是被用来取 role/decision/status，没被展示）。
- **性质**：纯呈现（**数据已经在快照里**：`packages/maef-cli/src/work-loop-commands.ts:2123-2130` 把事件的 detail 以 JSON 文本写进快照的 `events[].detail`；该 JSON 与 web 读的 `work_loop_events.detail` 列是同一份数据，见 `packages/maef-orchestrator/src/store.ts:1197-1206`）。
- **改造规格**：见 **§5**。
- **判据**：
  - 自动：`timelineView()` 对一条 `dispatch.sent` 事件产出 `detail === "消息键 abc123…"`（前 12 位 + 省略号），对一条 `intent.accepted` 产出 `detail === "决定 dispatch"`。
  - 目视：时间轴每行末尾能看到灰色的括号短注，例如「（决定 dispatch）」。

### D-16 时间轴圆点没有压在竖线上

- **web 位置**：`:468-477`：容器 `.tl { border-left: 2px solid #262f39; margin-left: 7px; padding-left: 16px; }`，每条 `.tl-item { position: relative; }`，圆点用 `::before { position: absolute; left: -22px; top: 6px; width: 9px; height: 9px; border-radius: 50%; }`——圆点**绝对定位压在左侧竖线上**，颜色按 kind 分（`:472-477`）。
- **插件现状**：`src/panel.tsx:375` 容器是 `border-left: 2px solid #262f39` + `padding-left: 10px`，圆点是 `:379-388` 里一个**参与 flex 布局**的 `<span>`（`width/height 8px`, `margin-top: 6px`）——它排在文字左边，**不在竖线上**。
- **性质**：纯呈现。
- **改造规格**：改 `src/panel.tsx` 的 `TimelineCard` 条目块：条目容器加 `position: relative`；圆点 `<span>` 改成 `position: absolute; left: -22px; top: 6px; width: 9px; height: 9px; border-radius: 50%`；容器 `margin-left: 7px; padding-left: 16px`（与 web 一致）。颜色继续用 `entry.dot`（`src/panel-view.ts:65-73` 的 `PANEL_TIMELINE_DOTS` 与 web 的 `:472-477` 同值）。
- **判据**：目视——时间轴左边有一条竖线，每个条目的圆点**骑在**竖线上（圆心在竖线上），不是排在文字左边。

### D-17 派发表是 7 列，web 是 6 列

- **web 位置**：`:556` `<tr><th>#</th><th>发给谁</th><th>来自</th><th>状态</th><th>交回</th><th>预算</th></tr>`。
- **插件现状**：`src/panel.tsx:420-430` 7 个 `<th>`：`#`/`发给谁`/`来自`/`状态`/`交回`/**`预算消耗`**/**`时刻`**。
- **性质**：纯呈现。
- **改造规格**：删掉「预算消耗」和「时刻」两列，「预算消耗」改回 web 的「预算」；列宽与内边距抄 web（`:453-455`：`padding: 5px 8px; border-bottom: 1px solid #212932; vertical-align: top; font-size: 13px`）。改 `src/panel.tsx` 的 `DispatchTableCard`（`:411-454`）。
- **判据**：自动——`src/panel.tsx` 中 `派发表` 的 `<thead>` 里 `<th>` 数量为 6，且不含「预算消耗」「时刻」。

### D-18 派发表「来自」列显示原始 source

- **web 位置**：`:559` `d.source === "contract" ? "任务书（宿主）" : roleName(d.source)`。
- **插件现状**：`src/panel-view.ts:529` `source: dispatch.source`（原始值 `contract` / `orchestrator` …），`src/panel.tsx:437` 原样渲染。
- **性质**：纯呈现。
- **改造规格**：`src/panel-view.ts` 的 `dispatchTableView()` 里把 `source` 映射：`contract` → `任务书（宿主）`；其余按 `displayNameOf()`（D-12）。原始值保留在 `PanelDispatchRow` 的新字段 `sourceRaw` 上，便于排障。
- **判据**：自动——`dispatchTableView()` 对 `source:"contract"` 的行产出 `source === "任务书（宿主）"`。

### D-19 派发表有「时刻」列（ISO 串）

- **web 位置**：web 的表里**没有**时刻列；顺序靠 SQL `order by seq`（`:144`）。web 的时间信息在时间轴里。
- **插件现状**：`src/panel-view.ts:160-161` `PanelDispatchRow.createdAt`（ISO 串），`src/panel.tsx:428` 是「时刻」列。
- **性质**：纯呈现。
- **改造规格**：**从表里删掉「时刻」列**（D-17）。时间不丢：
  1. 行顺序严格按 `seq` 升序（web `:144`），插件现状本来就是快照里的顺序（`packages/maef-cli/src/work-loop-commands.ts:2091-2102` 按 `status.dispatches` 写），补一条断言锁住。
  2. 每行 `<tr>` 加 `title` 属性，内容是 `${seq} · {createdAt 原文}`，悬停可见完整 ISO 时刻。
  3. 「运行详情」卡片里加一行「最近一次派发于」= 最后一行 dispatch 的 `createdAt`（本地 `HH:MM:SS` + 原文）。**行标签用「于」不用「时刻」**：§10.1 的硬断言要求 `src/panel.tsx` 不含「时刻」二字，而 §10.2（目视清单，直接照抄 web 的措辞）用的是「快照写于」——web 本身就不用「时刻」。见 §12 修订记录。
- **判据**：目视——派发表只有 6 列；鼠标停在某一行上能看到这一行的时刻。

### D-20 会话卡没有消息数 / 最近更新

- **web 位置**：`:599` `{s.model} · {s.messages} 条消息 · 最近更新 {hhmm(s.updated)}`；消息数来自 instance 的 `session_message` 计数（`:212-216`）。
- **插件现状**：`src/panel-view.ts:196-215` 的 `PanelSessionView` 只有 `role` / `title` / `sessionId` / `model` / `busy` / `status` / `rule`；`src/panel.tsx:596-606` 显示 pill、sessionId、模型、规则说明。
- **性质**：需要宿主侧配套（可行）。
- **改造规格**：
  1. 快照契约：`packages/maef-gui/src/progress-view.ts` 的 `ProgressSession`（`:160-168`）增加**两个可选字段**：
     - `messageCount?: number` — 可选；语义：该角色会话到目前为止的消息条数；宿主写不出时**不写这个键**（不是 0）。
     - `updatedAt?: string` — 可选；语义：该角色会话最后一次更新的时刻（ISO 8601）；宿主写不出时**不写这个键**。
     解析器（`parseProgressSnapshot` 的 sessions 段 `:557-577`）把两者当作可选：缺失不报错（与 0.2.0 其它可选字段同口径，`src/progress-view.ts:364-379` 的先例）；存在但类型不对 → 记一条 problem（fail closed）。
  2. 宿主：`packages/maef-cli/src/work-loop-commands.ts` 的 `sessionsOfTeam()`（`:2043-2052`）多带这两个字段；取数来源是宿主**已经**在用的 Core HTTP 通道（`packages/maef-orchestrator/src/attribution.ts` 读会话消息的地方），**不新增** SQLite 依赖。
  3. 视图：`src/panel-view.ts` 的 `sessionViews()`（`:595-616`）把两个可选字段透传；`src/panel.tsx` 的 `SessionCard`（`:568-609`）在模型行下面加一行：`{model} · {N} 条消息 · 最近更新 {HH:MM:SS}`；缺字段时显示 `（消息数未知）` / `（最近更新未知）`，**不显示 0**。
  4. 契约镜像：`plugins/maef-desktop-panel/src/contract.ts` 的 `ProgressBoardReply.sessions`（`:118-124`）同步加 `messageCount: Schema.optional(Schema.Number)`、`updatedAt: Schema.optional(Schema.String)`；`src/contract.ts:142-147` 的 `AssertBoardShape` 会强制两边形状一致（编译期检查）。
- **判据**：
  - 自动：`parseProgressSnapshot` 接受没有 `messageCount` 的 0.2.0 快照（旧快照照读不报错）。
  - 自动：会话卡渲染文本含「条消息」与「最近更新」。
  - 目视：角色卡上有一行「模型 X · 12 条消息 · 最近更新 21:03:11」。

### D-21 会话卡没有活动流

- **web 位置**：`:601-605` 渲染最近 8 条活动（`recentActivity()` 在 `:164-202`：解析 `session_message.data` 里的 `content` 数组，取 `tool` / `text` / `reasoning` 三类），样式 `.act` 带左侧竖线（`:456-461`）。
- **插件现状**：`src/panel-view.ts` 无 activity 字段；`src/panel.tsx` 无对应 UI。
- **性质**：纯数据源缺失。
- **改造规格**：**本轮不抄**（见 §11 R-03）。理由：活动流要逐条解析会话消息正文（`session_message.data.content` 的 tool/text/reasoning 段落），插件没有 SQLite 读不了 instance 的 `opencode.db`；宿主侧现有的会话读取（`packages/maef-orchestrator/src/attribution.ts`）只返回**判定结果**（这轮回答到了没有），不返回正文列表，要拿到就得另开一条读取路径并把最多 8 条正文写进每次快照——快照会显著变大，且会把「答案正文」复制进项目目录。
- **判据**：目视——角色卡上没有活动流区域；负责人若要看活动流，用 web 面板或终端。

### D-22 会话卡 pill 口径不同

- **web 位置**：`:596-600` 用 instance 的 `time_busy` / `time_idle` 判断「工作中 / 空闲」。
- **插件现状**：`src/panel-view.ts:598-601` 用**快照里的派发状态**推导「派发中 / 空闲」，并在卡片上写明规则（`src/panel-view.ts:301-302` `PANEL_SESSION_PILL_RULE`，渲染在 `src/panel.tsx:604-606`）。
- **性质**：**有意差异，保持插件口径**。插件的快照里没有 `time_busy` / `time_idle`，补它等于把运行时的内部状态塞进项目文件；而且派发状态口径在 CLI 与插件之间是同一套（`packages/maef-gui/src/progress-view.ts` 是共享读模型），插件的这条更可解释。
- **改造规格**：只改**字样**：`派发中` → 保留；`空闲` → 保留；把规则说明从卡片底部挪到卡片标题下方一行小字（位置对齐 web 的 pill 在标题下面）。理由写在卡片上这一条**保留**。
- **判据**：自动——`src/panel-view.ts` 的 `PANEL_SESSION_PILL_RULE` 文案不变（回归保护）。

### D-23 会话卡单列，web 是两列 grid

- **web 位置**：`:594` `<div class="grid2">`，CSS `:481-482` `display: grid; grid-template-columns: 1fr 1fr; gap: 10px;`（窄于 1100 px 时退化为 1 列）。
- **插件现状**：`src/panel.tsx:250` `<For each={props.view.sessions}>` 直接顺排；插件在 opencode 的侧边面板里，宽度通常窄于一列。
- **性质**：纯呈现（**受容器宽度限制**）。
- **改造规格**：不改布局。理由：插件是侧边面板（`src/gui.tsx:162-165` `region: "side"`），宽度由宿主决定，强行两列会把卡片压成不可读的窄条。web 的两列是**全宽页面**的布局，不是判据的核心。
- **判据**：目视——三张角色卡竖排；负责人若要求两列，改 `src/panel.tsx:250` 为一个 `display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px` 的容器即可（容器宽度够时自动两列）。

### D-24 intent / report 卡片标题与行文与 web 不同

- **web 位置**：`:569` `<h3>决定 <code>{i.decision}</code> · 下一步派给 {roleName(i.target)}</h3>`，随后四行「为什么 / 已核实 / 交代 / 下一步」，「仍未知」用 warn 色（`:573-574`）；`:581` `<h3>{roleName(p.role)} · 结论 <code>{p.outcome}</code></h3>`，随后 summary、「改动的文件」、findings 用 `.act.answer` 样式（`:582-584`）。
- **插件现状**：`src/panel.tsx:465` 卡片标题 `intent 派工单 · {targetRole}`；`:466-470` 是 `决定 / 派给谁 / 为什么 / 已核实 / 交代` 五个 `Field` 行；`:502` `report 回执 · {role}` + `结论 / summary` 字段 + 「改动的文件」「findings」两个小节（`:503-519`）。
- **性质**：纯呈现。
- **改造规格**：改 `src/panel.tsx` 的 `IntentCard`（`:462-491`）与 `ReportCard`（`:496-522`）的**标题与行序**：
  - intent 标题：`决定 {decision} · 下一步派给 {targetRole}`；`为什么 / 已核实 / 交代 / 下一步 / 仍未知` 五行，「仍未知」用 `COLORS.warning`（web `:574`）。
  - report 标题：`{role 名} · 结论 {outcome}`；summary 一行；「改动的文件」一行（逗号分隔）；findings 每条走 `EntryLine`（`src/panel.tsx:612-626`，左侧竖线 + 12px），与 web 的 `.act.answer` 观感一致。
  - 删掉插件现在多出来的「派给谁」字段行（已并入标题）。
- **判据**：自动——`src/panel.tsx` 的 IntentCard 标题里含 `下一步派给`；目视——intent 卡片第一行是「决定 dispatch · 下一步派给 构建者 Leo（构建者 Builder）」这样的一行。

---

## 4. 轮次下拉框：完整方案

### 4.1 为什么必须由宿主另存快照

- web 的下拉框数据来自 `build/three-role-live/*/run/work-loop.db`（`:68-84`）：扫目录 → 找 `run/work-loop.db` → 读 `work_loop_runs` → 按账本 mtime 倒序。
- 插件**没有** SQLite 依赖（`plugins/maef-desktop-panel/package.json:14-16` 只有 `@opencode/plugin`），也没有 `build/three-role-live/` 的路径概念（插件的项目根来自授权，`src/bridge.ts:89-108`）。
- 插件**唯一**的数据源契约是「一个项目根下的 `.maef/work/progress.json`」（`src/progress-read.ts:5-13`）。
- 结论：**宿主在写 `progress.json` 的同时，把同一份快照另存到 `.maef/work/rounds/<run_id>.json`**；插件列目录得到轮次列表，选中某轮就读那个文件。插件侧不新增任何依赖、不新增任何进程、不读数据库。

### 4.2 目录布局（最终约定）

```
<project root>/.maef/work/
├── progress.json                 # 现有：当前轮次的快照（内容与 rounds/<run_id>.json 完全相同）
├── latest-round.json             # 新增：当前轮次的指针
└── rounds/                       # 新增：每轮一份快照
    ├── index.json                # 新增：轮次索引（列表用，避免每 2 秒读 N 个大文件）
    ├── run_2f1c9a….json          # 新增：某一轮的快照（内容 = progress.json 的同契约）
    └── run_8b30de….json
```

命名规则：

| 项 | 规则 |
| --- | --- |
| 快照文件名 | `<run_id>.json`，`run_id` 就是快照里的 `run_id`（形如 `run_<32 hex>`，`packages/maef-core/src/util.ts:24`） |
| 路径安全 | 插件只接受 `^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$` 的 `run_id`；不匹配的**跳过**并在日志里说明，**绝不**拼路径 |
| 临时文件 | 与 `writeProgressSnapshot` 同样用 `*.tmp-<pid>-<ts>-<rand>` 写完再 `rename`（`packages/maef-cli/src/work-loop-commands.ts:1966-1973`） |
| 索引文件 | `rounds/index.json`；列目录时**排除** `index.json` 和所有非 `.json` 文件 |
| 指针文件 | `latest-round.json`（放在 `rounds/` **外面**，避免和轮次文件混在一个目录里） |

`latest-round.json` 内容：

```json
{
  "schema_version": "0.1.0",
  "run_id": "run_2f1c9a…",
  "written_at": "2026-11-19T13:05:09.123Z"
}
```

`rounds/index.json` 内容：

```json
{
  "schema_version": "0.1.0",
  "current_run_id": "run_2f1c9a…",
  "rounds": [
    {
      "run_id": "run_2f1c9a…",
      "state": "completed",
      "written_at": "2026-11-19T13:05:09.123Z",
      "updated_at": "2026-11-19T13:05:07.000Z",
      "started_at": "2026-11-19T12:58:00.000Z",
      "deadline_at": "2026-11-19T13:28:00.000Z",
      "file": "run_2f1c9a….json"
    }
  ]
}
```

`rounds` 数组按 `written_at` **倒序**（最新在前），与 web 的 `rounds.sort((a,b) => b.touched - a.touched)`（`:82`）同向。

### 4.3 快照与索引的契约（`packages/maef-gui/src/progress-view.ts`）

**（a）`ProgressSnapshot` 需要加什么字段？**

轮次文件用的就是 `progress.json` 的同一份契约，所以 **`ProgressSnapshot` 本身不需要新字段**：`run_id` 就是轮次 id，`state` / `written_at` / `started_at` / `deadline_at` 都在（`packages/maef-gui/src/progress-view.ts:178-204`）。

唯一建议加的是**一个可选字段**：

| 名字 | 类型 | 可选性 | 语义 |
| --- | --- | --- | --- |
| `roundLabel` | `string` | **可选** | 这一轮在宿主侧的名字（给人看的短标签，如 `run-03`）。宿主写不出就不写这个键。面板的下拉框优先显示 `roundLabel`，没有则退回显示 `run_id`。 |

- 加它**不**升版本：`PROGRESS_SNAPSHOT_SCHEMA_VERSION`（`:31`）保持 `"0.2.0"`；因为它是可选的，旧快照（0.1.0 与 0.2.0）照读不报错，这与 `progress-view.ts:364-379` 对 `dispatch_id` / `created_at` 的处理完全同口径。
- 解析器改动：`parseProgressSnapshot` 的 sessions/events 段旁边新增一段读 `raw["round_label"]`；缺失 → `roundLabel` 为 `undefined`；存在但不是字符串 → 记 problem（fail closed）。
- **本轮是否必须做**：不必须。若负责人认为「下拉框显示 `run_id` 就够了」，这个字段可以整个不做，本规格其余部分不变。本规格按**做**来写验收标准，并在 §11 R-07 记它的成本。

**（b）新增的轮次索引契约（同一模块，纯函数）**

```ts
/** The version of the contract of the index of the rounds. */
export const PROGRESS_ROUND_INDEX_SCHEMA_VERSION = "0.1.0";

/** One round of the project, as the picker shows it. */
export interface ProgressRoundSummary {
  readonly runId: string;      // 轮次 id（快照里的 run_id）
  readonly label: string;      // 下拉框里显示的字：roundLabel ?? runId
  readonly state: string;      // 轮次结束时的状态原文（active/completed/paused/failed…）
  readonly writtenAt: string;  // 这一轮快照最后写入的时刻（ISO）
  readonly updatedAt: string;  // 这一轮自己最后变化的时刻（ISO）
}

/** The index of the rounds of one project. */
export interface ProgressRoundIndex {
  readonly schemaVersion: string;
  readonly currentRunId: string | null;  // null＝没有当前轮次
  readonly rounds: readonly ProgressRoundSummary[];  // 最新在前
}

export function parseProgressRoundIndexText(text: string): ProgressParseResult<ProgressRoundIndex>;
```

- 解析口径与 `parseProgressSnapshot` 一致：**严格**，坏索引被拒绝并带 `problems` 与 `version`。
- `rounds` 里每一项的 `runId` 必须满足 `^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$`，否则该条目**被跳过**（不猜路径）。
- `currentRunId` 为 `null` 或指向一个不在 `rounds` 里的 id 时，读者按 §4.5 的回退链处理。

### 4.4 插件读取轮次列表的函数签名

放在 `plugins/maef-desktop-panel/src/progress-read.ts`，走 `src/node-fs.ts` 的只读封装（该文件 `:1-7` 说明：模块被渲染进程加载，所以只能在**主进程**里调用 `node:fs` 的封装函数）。

**（a）`node-fs.ts` 增加两个只读封装**

```ts
/** The entries of a directory; an empty list when it does not exist. */
export async function readDirectoryEntries(
  path: string,
): Promise<readonly { readonly name: string; readonly mtimeMs: number; readonly size: number }[]>;

/** Whether a path exists and is a file. */
export async function fileExists(path: string): Promise<boolean>;
```

实现约束：`readDirectoryEntries` 用 `fs.readdirSync(path, { withFileTypes: true })` + `fs.statSync`；目录不存在或读不出 → 返回**空数组**（不是抛错）；只返回 `isFile()` 为真的条目；`mtimeMs` 来自 `statSync(...).mtimeMs`（web 用 `statSync(ledger).mtimeMs` 同理，`:79`）。

**（b）`progress-read.ts` 的路径helper**

```ts
export function progressSnapshotPath(projectRoot: string): string;      // 现有，:55-57
export function progressRoundsDirectory(projectRoot: string): string;   // <root>/.maef/work/rounds
export function progressRoundIndexPath(projectRoot: string): string;    // <root>/.maef/work/rounds/index.json
export function progressLatestRoundPath(projectRoot: string): string;   // <root>/.maef/work/latest-round.json
export function progressRoundSnapshotPath(projectRoot: string, runId: string): string; // <root>/.maef/work/rounds/<runId>.json
```

`progressRoundSnapshotPath` 必须先过 `isSafeRunId(runId)`；不安全时**抛**（调用方在进路径之前就拒绝），抛错信息里带 run_id（不含任何路径）。

**（c）读取函数（挂在现有的 `ProgressReader` 接口上）**

```ts
/** The result of a read of the list of the rounds. */
export type ProgressRoundsResult =
  | {
      readonly kind: "ready";
      readonly rounds: readonly ProgressRoundSummary[];
      readonly currentRunId: string | null;
    }
  | { readonly kind: "unavailable"; readonly reason: string };

export interface ProgressReader {
  /** Read and render the progress of one project root. */
  readProgressForProjectRoot(projectRoot: string): Promise<ProgressReadResult>;
  /** List the rounds of one project root. */
  listRoundsForProjectRoot(projectRoot: string): Promise<ProgressRoundsResult>;
  /** Read one round of one project root. */
  readRoundForProjectRoot(projectRoot: string, runId: string): Promise<ProgressReadResult>;
}
```

行为约定（每一条都要能写成一条 `it(...)`）：

1. `listRoundsForProjectRoot`：
   - 先读 `rounds/index.json`；读得到且解析成功 → 用它。
   - 索引不存在或被拒绝 → **回退**：列 `rounds/` 目录，取所有 `*.json`（排除 `index.json`）且文件名满足安全规则 → 按 `mtimeMs` 倒序 → 每项的 `runId` = 文件名去后缀；`state` / `writtenAt` / `updatedAt` = **空串**（读不到就不猜）；`label` = `runId`。
     - 这个回退让「只有轮次文件、没有索引」的宿主也能被面板读出来（老宿主兼容）。
   - `rounds/` 目录都不存在 → `{ kind: "unavailable", reason: "这个项目还没有任何一轮运行的进度快照。" }`（面板据此把下拉框禁用并显示这句话）。
2. `readRoundForProjectRoot(projectRoot, runId)`：
   - `runId` 不安全 → `{ kind: "unavailable", reason: "这个面板不认识这一轮：<runId>。" }`，**不读任何文件**。
   - 文件不存在 → `{ kind: "unavailable", reason: "这一轮的进度快照不在了：<runId>。" }`。
   - 读出来 → 走**和 `readProgressForProjectRoot` 完全一样**的解析路径（`parseProgressSnapshotText` → `buildProgressBoard` → `renderProgressBoard`，`:82-94`），返回同一个 `ProgressReadResult` 联合类型（`ready` 带 `text` + `board`；`unavailable` 带 `reason`）。
   - 关键不变式：**轮的正文文本与 CLI 的正文文本逐字相同**（同一个 `renderProgressBoard`）。
3. `readProgressForProjectRoot`（当前轮次）**保持原样**：读 `progress.json`。理由：`progress.json` 是宿主写的「当前轮次」的权威文件，插件默认显示它，语义与 web 的 `rounds[0]`（最新）一致。

### 4.5 「当前轮次」如何判定

判定链（插件侧，**只读**，不写指针）：

1. `rounds/index.json` 的 `current_run_id`（若存在且该轮次文件在列表里）→ 当前轮次。
2. 否则 `latest-round.json` 的 `run_id`（若存在且该轮次文件在列表里）→ 当前轮次。
3. 否则列表里**第一项**（按 `written_at` / mtime 倒序，即最新的一轮）→ 当前轮次。
4. 否则（列表为空 / 目录不存在）→ 没有当前轮次，面板显示「这个项目还没有任何一轮运行的进度快照。」。

**当前轮次的快照从哪读**：

- 轮次列表里已经有该轮的**摘要**（state / writtenAt），但**正文**要读文件。
- 当前轮次的正文优先读 `progress.json`（它是「当前轮次」的权威文件，内容与轮次文件相同）；若 `progress.json` 不存在但轮次文件存在（例如宿主只写了轮次文件），退回复读该轮次的 `rounds/<run_id>.json`。
- **不保留「由插件写指针」的做法**：面板是只读的，指针只由宿主写（`latest-round.json`），插件只读不写。

**切换轮次时**：插件**不写**任何文件，只是把 `runId` 放进控制器状态，然后读 `rounds/<runId>.json` 得到正文。

### 4.6 宿主写入点

**（a）文件**：`packages/maef-cli/src/work-loop-commands.ts`

**（b）现有写入点**（唯一的一处调用）：
- `:1395-1414` 的 `writeProgress` 闭包（被 `service.advance(..., { onProgress: writeProgress })` 在 `:1416-1420` 调用，另外 `:1423` 在 advance 结束后再写一次终态）。
- 它调 `writeProgressSnapshot(directory, buildProgressSnapshot(progress, {...}))`（`:1401-1410`）。
- `writeProgressSnapshot` 本体在 `:1949-1989`（原子写：临时文件 + `renameSync`）。

**（c）改造方式（最小改动）**

1. 把 `writeProgressSnapshot`（`:1949-1989`）的原子写逻辑抽成一个内部函数：

```ts
function writeJsonAtomic(path: string, content: string): { ok: boolean; path: string; detail: string };
```

2. 新增三个导出函数（放在 `writeProgressSnapshot` 旁边）：

```ts
/** The path of the snapshot of one round. */
export function progressRoundSnapshotPath(projectRoot: string, runId: string): string;

/** Write the snapshot of one round and the index of the rounds. */
export function writeProgressRoundSnapshot(projectRoot: string, snapshot: unknown): ProgressSnapshotWrite;

/** Write the pointer to the round that runs now. */
export function writeLatestRoundPointer(projectRoot: string, runId: string, writtenAt: string): ProgressSnapshotWrite;
```

- `writeProgressRoundSnapshot`：
  - 从 `snapshot` 里取 `run_id` 与 `written_at`（取不到 → 返回 `{ok:false, detail:"..."}`，不写任何文件）；
  - 写 `<root>/.maef/work/rounds/<run_id>.json`（原子）；
  - 读现有的 `rounds/index.json`（读不到就当空数组），把这一轮**替换**进去（同一 `run_id` 只留一条），按 `written_at` 倒序，写回 `rounds/index.json`（原子）；
  - 写 `latest-round.json`（原子），内容见 §4.2。
  - 任一步失败**不抛**：返回 `{ok:false, path, detail}`，调用方把 detail 记进 `progressFailures`（`:1394` 那个数组已经存在，写法照抄 `:1411-1413`）。
3. 改 `writeProgress` 闭包（`:1395-1414`）：**把快照对象只构造一次**，然后写两个地方：

```ts
const writeProgress = (progress: WorkLoopRunStatus): void => {
  const snapshot = buildProgressSnapshot(progress, {
    intents: readIntentsOfRun(service, progress.run.runId, progressFailures),
    sessions: sessionsOfTeam(team.bindings as readonly RoleBinding[], config.model_id),
  });
  const written = writeProgressSnapshot(directory, snapshot);
  if (!written.ok && !progressFailures.includes(written.detail)) progressFailures.push(written.detail);
  // 轮次副本：同一份字节，写到 rounds/<run_id>.json，并更新索引与指针
  const round = writeProgressRoundSnapshot(directory, snapshot);
  if (!round.ok && !progressFailures.includes(round.detail)) progressFailures.push(round.detail);
};
```

   - **只构造一次**是硬要求：`buildProgressSnapshot` 内部会 `new Date().toISOString()`（`:2077`），构造两次会让 `progress.json` 与轮次文件的 `written_at` 差几毫秒，判据「同一份字节」就不成立。
   - `:1423` 的 `writeProgress(finished)` 保留：它保证**终态**（completed/paused/failed）也被写进轮次文件。
4. **轮次开始的时刻**：第一次 `onProgress` 回调就会写第一份轮次文件（那时状态是 `active`）。若要保证「轮次一开始就有文件」，可以在 `service.start(...)`（`:1379-1388`）之后立刻调一次 `writeProgressSnapshot` + `writeProgressRoundSnapshot`（用 `service.status(runId)` 拿状态）——本规格**建议做**，因为下拉框里出现「active 的那一轮」比等第一次进度回调更及时。

**（d）失败闭合**

- 轮次副本写失败**不影响**主流程：`progress.json` 照写，运行照跑，失败原因进 `progressFailures`（该数组最终进运行证据，`:1394` 注释就是这个意思）。
- 面板读不到轮次目录时**降级**：下拉框禁用 + 显示「这个项目还没有任何一轮运行的进度快照。」，`progress.json` 的正文照常显示。

### 4.7 插件切换轮次后的数据流（现有链路怎么改）

现有链路（`progress-read.ts` → `bridge.ts` → `panel-controller.ts` → `panel.tsx`）：

```
gui.tsx:61-66   createProgressPanelController({ client: { progress } })
   └─ ctx.main(ipc).progress({ sessionID })
        └─ contract.ts:184-189  progress 方法
             └─ bridge.ts:79-122  createProgressMethod
                  └─ access.resolveProjectRootForSession(sessionID) → root
                  └─ progress.readProgressForProjectRoot(root) → { text, board }
                       └─ progress-read.ts:67-97  读 progress.json → buildProgressBoard → renderProgressBoard
             ← ProgressReply { kind, text, board, refreshedAt }
   └─ panel-controller.ts:262-355  applyReply → ProgressPanelState
        └─ panel.tsx:182-215  ProgressBoard → BoardCards → buildPanelView
```

改造后的链路（加一条「轮次列表」通道，轮次选择**只传 run_id**）：

```
gui.tsx
  ├─ progressController（现有）  ──progress({sessionID, roundId?})──▶ bridge ─▶ progress-read
  ├─ roundsController（新增）    ──rounds({sessionID})──────────▶ bridge ─▶ progress-read.listRoundsForProjectRoot
  └─ panel.tsx: <select> onChange ─▶ progressController.selectRound(runId)
                                     roundsController.refresh()
```

逐层改动：

1. **contract.ts**（`src/contract.ts`）
   - `progress` 方法的 input 从 `Schema.Struct({ sessionID: Schema.String })` 改成
     `Schema.Struct({ sessionID: Schema.String, roundId: Schema.optional(Schema.String) })`。
   - 新增 `rounds` 方法：
     ```ts
     export const ProgressRoundsReply = Schema.Struct({
       kind: Schema.Literals(["ready", "unavailable"]),
       rounds: Schema.Array(Schema.Struct({
         runId: Schema.String,
         label: Schema.String,
         state: Schema.String,
         writtenAt: Schema.String,
         updatedAt: Schema.String,
       })),
       currentRunId: Schema.NullOr(Schema.String),
       detail: Schema.optional(Schema.String),
     });
     ```
     input 为 `Schema.Struct({ sessionID: Schema.String })`（窗口**只**能点名会话与轮次 id，**不能**点名路径）。
   - `createTeamIpc`（`:176-192`）的 methods 变成 `status` / `progress` / `rounds`。
   - `tests/boundary.test.ts:58-61` 的断言必须同步改成 `["status", "progress", "rounds"]`（§1 已记）。
2. **bridge.ts**（`src/bridge.ts`）
   - `createProgressMethod`（`:79-122`）的 input 类型加上 `roundId?: string`：
     - `roundId` 为空 → 现有行为（读 `progress.json`）。
     - `roundId` 有值 → 先 `options.progress.listRoundsForProjectRoot(root)`，**确认这个 run_id 在列表里**；不在 → `{kind:"unavailable", text: renderProgressUnavailable("这个面板不认识这一轮：…"), detail: "…"}`；在 → `options.progress.readRoundForProjectRoot(root, runId)`。
     - 这条「先查表再读文件」的顺序是安全关键：窗口给的 run_id **永远**只用于查表，不用于拼路径。
   - 新增 `createProgressRoundsMethod(options)`：解析会话 → `listRoundsForProjectRoot(root)` → 回 `{kind:"ready", rounds, currentRunId}` 或 `{kind:"unavailable", detail}`。会话未授权时与现有方法同样回「不可用 + 原因」，**不泄露别的项目**（`:100-108` 的既有写法）。
3. **progress-read.ts**（`src/progress-read.ts`）：按 §4.4 加 `listRoundsForProjectRoot` / `readRoundForProjectRoot` 与四个路径 helper；`createProgressReader`（`:67-97`）把它们挂到返回对象上。**只读**：全程不写、不删、不改任何文件。
4. **panel-controller.ts**（`src/panel-controller.ts`）
   - `ProgressPanelState`（`:190-201`）增加：
     ```ts
     readonly rounds: readonly ProgressRoundSummaryView[];
     readonly currentRunId: string | null;
     readonly selectedRunId: string | null;   // 用户选中的那一轮
     ```
   - `ProgressPanelController`（`:234-245`）增加 `selectRound(runId: string): void` 与 `listRounds(): Promise<void>`。
   - `read()`（`:280-299`）把 `selectedRunId` 传给 `client.progress({ sessionID, roundId })`。
   - `applyReply()`（`:301-319`）把 `reply.rounds` / `reply.currentRunId` 写进 state。
   - 现有的 generation / late-reply 丢弃规则**照旧**：切换轮次时 `generation += 1`，旧轮的迟到回复被丢弃（`:286`）。
5. **gui.tsx**（`src/gui.tsx`）
   - 新增 `roundsController`（或在现有 `progressController` 里加 `listRounds` 回调——**推荐后者**，少一个 IPC 往返）。
   - 轮询（`:75-77`）改成同时刷新「轮次列表 + 当前轮次快照」，仍然是 `quiet: true`。
   - `createEffect`（`:91-95`）在会话变化时把 `selectedRunId` **清空**（切项目 ⇒ 旧轮的 id 对新项目无意义）。
   - `Panel` 的 render（`:166-185`）把 `onSelectRound` 传给 `TeamPanel`。
6. **panel-view.ts**（`src/panel-view.ts`）
   - `PanelBoardView`（`:237-264`）增加 `rounds` / `currentRoundId` / `selectedRoundId`。
   - `buildPanelView(board, rawText)`（`:626-686`）签名改为 `buildPanelView(board, rawText, rounds, currentRoundId)`；**默认值**为 `[]` / `null`，保证现有 58 项 `panel-view.test.ts` 不因签名变化而全红（逐个改断言是另一件事，但默认值能让本轮 diff 最小）。
   - 新增 `PanelRoundView { runId, label, state, writtenAt, updatedAt, selected }`。
7. **panel.tsx**（`src/panel.tsx`）
   - `TeamPanel` 的 props（`:81-88`）增加 `onSelectRound?: (runId: string) => void`。
   - 横栏里放 `<select>`：`value = selectedRunId ?? currentRunId`，`onChange` 调 `props.onSelectRound(value)`；选项文字 = `round.label`（回退 `runId`）+ 状态（`（completed）`）——web 的选项只有名字（`:524`），插件多一个状态是为了在多轮之间分清；**取舍**：状态以灰色小字放在同一行里，不另开一列。
   - `BoardCards`（`:226-254`）不变；`buildPanelView` 多传两个参数。
   - 下拉框为空（没有轮次）时：`<select disabled>` + 旁边一行灰字「这个项目还没有任何一轮运行的进度快照。」

### 4.8 快照契约版本

- `PROGRESS_SNAPSHOT_SCHEMA_VERSION`（`packages/maef-gui/src/progress-view.ts:31`）**保持 `"0.2.0"`**：轮次文件是同一份快照，不引入新的必填字段。
- `PROGRESS_SNAPSHOT_KNOWN_SCHEMA_VERSIONS`（`:50-53`）**不变**。
- 新增的是**独立的**索引契约 `PROGRESS_ROUND_INDEX_SCHEMA_VERSION = "0.1.0"`（§4.3b），只被 `parseProgressRoundIndexText` 使用。
- 插件读到一个**不认识的**快照版本时，仍然按现有逻辑 fail closed（`src/progress-read.ts:83-89` → `progressSnapshotReason`）。

---

## 5. 时间轴差异的精确规格

### 5.1 一行的形态

web（`:549-550`）：

```
21:03:11 · 宿主把这一轮任务发给 编排者 Orchestrator （消息键 msg_1234abcd…）
```

插件改后（同一形态）：

```
21:03:11 · 宿主把这一轮任务发给 摩根 Morgan（编排者 Orchestrator） （消息键 msg_1234abcd…）
```

- 分隔符是 `·`（`U+00B7`），时刻与文字之间、文字与 detail 之间都各有一个 `·`/空格。
- detail 用**中文全角括号** `（…）`，样式 muted + 12px（web 的 `.muted.tiny`）。
- 时刻用**本地时区** `HH:MM:SS`（web 的 `hhmm`，`:502-507`；插件新增同款 `formatMomentOf`）。

### 5.2 detail 从快照的哪个字段来

**来源**：快照的 `events[].detail`（一段 JSON 文本）。这段 JSON 与 web 读的 `work_loop_events.detail` 列是**同一份数据**：
- 宿主写快照：`packages/maef-cli/src/work-loop-commands.ts:2123-2130`（`detail: JSON.stringify(event.detail)`）；
- 事件写入账本：`packages/maef-orchestrator/src/store.ts:1197-1206`（`stableStringify(detail)` 存进 `work_loop_events.detail` 列，读回来再 `JSON.parse`）。

**逐个 kind 的 detail 文案**（照抄 web 的 `buildTimeline`，`:255-299`）：

| 事件 kind | detail 文案 | 取的 detail 字段 | 依据 |
| --- | --- | --- | --- |
| `run.started` | `预算 {budget_total} 次派发` | `budget_total` | web `:261`；字段见 `store.ts:540-546` |
| `run.completed` | 无 | — | web `:263` |
| `run.paused` | 无 | — | web `:265` |
| `dispatch.sent` | `消息键 {message_key 前 12 位}…` | `message_key` | web `:271`；字段见 `service.ts:1230-1234` |
| `intent.accepted` | `决定 {decision}` | `decision` | web `:283`；字段见 `store.ts:904-909` |
| `report.accepted` | `结论 {outcome}` | `outcome` | web `:290`；字段见 `store.ts:940-945` |
| `dispatch.updated`（status=completed） | 无 | — | web `:292-297` |
| `dispatch.prepared` / `dispatch.claimed` / `run.failed` / `run.continued` | 无（插件独有事件，web 没有） | — | 插件 `src/panel-view.ts:453-481` |

- `message_key` 不足 12 位时**照原样**显示（不补 `…`）。
- `decision` / `outcome` 为 `null` 时**不显示** detail（web 是 `detail.decision ? … : ""`，`:283`）。
- `report.accepted` 的 `outcome` 可能是 `null`（`store.ts:944`），此时无 detail。

### 5.3 插件侧要加的字段

`src/panel-view.ts` 的 `PanelTimelineEntry`（`:131-145`）增加：

```ts
/** The short note of the moment; null when the event carries none. */
readonly detail: string | null;
/** The moment of the event in the local time zone (HH:MM:SS). */
readonly momentText: string;
```

- `moment`（原始 ISO 串）**保留**，用于 `title` 属性与排障。
- `detail` 的计算放在 `timelineView()`（`:436-515`）里，各分支自己给；没有的分支保持 `null`。
- `detailOf()`（`:369-380`）已经能把 detail 解析成对象，直接复用。

### 5.4 圆点如何定位到竖线上

web 的做法（`:468-477`）：

```css
.tl { border-left: 2px solid #262f39; margin-left: 7px; padding-left: 16px; }
.tl-item { position: relative; margin: 0 0 12px 0; }
.tl-item::before { content:""; position:absolute; left:-22px; top:6px;
                   width:9px; height:9px; border-radius:50%; background:#3b4753; }
```

Solid 里没有 `::before`，改成**绝对定位的 `<span>`**：

- 条目容器：`<div style={{ position: "relative", margin: "0 0 12px 0", display: "flex", gap: "6px", alignItems: "baseline" }}>`
- 圆点：`<span style={{ position: "absolute", left: "-22px", top: "6px", width: "9px", height: "9px", "border-radius": "50%", background: entry.dot }} />`
- 竖线容器（`src/panel.tsx:375`）改成：`{ "border-left": "2px solid #262f39", "margin-left": "7px", "padding-left": "16px" }`。

计算依据：条目容器左边距 = 容器 `padding-left 16px` − 圆点 `left −22px` ⇒ 圆点中心落在 `-22px + 4.5px = -17.5px`，而竖线在容器内容框左边界外侧 `1px`（`border-left` 的 2px 居中于 `-1px`）；web 的 `.tl-item::before` 用的是同一组数值（`:470-471`），所以**照抄数值即可对齐**，不需要重新推算。

---

## 6. 派发表差异的精确规格

web 6 列（`:556`）：

| # | 列 | web 的内容 | 插件改后 |
| --- | --- | --- | --- |
| 1 | `#` | `d.seq` | 不变（`src/panel-view.ts:526`） |
| 2 | 发给谁 | `roleName(d.role)` | `displayNameOf(d.targetRole)`（D-12） |
| 3 | 来自 | `contract` → `任务书（宿主）`，否则 `roleName(d.source)` | 同左（D-18） |
| 4 | 状态 | `d.status` 原文 | 不变（`:530`） |
| 5 | 交回 | `intent` / `report` / `-` | 不变（`:530`） |
| 6 | 预算 | `d.budget`（可能是 `null` → 显示空） | `budgetCost`，`null` → `-`（`:441`） |

**「时刻」信息去哪**：

1. **主表里没有时刻列**（与 web 一致）。
2. **顺序即时间**：行按 `seq` 升序（web 的 `order by seq`，`:144`）。插件的快照也按这个顺序写（`packages/maef-cli/src/work-loop-commands.ts:2091-2102`），所以「时间」由 `#` 列的序号表达。
3. **悬停可见**：每行 `<tr>` 加 `title={"{seq} · {createdAt 原文}"}`，鼠标停上去能看到完整 ISO 时刻（不影响表格宽度）。
4. **「运行详情」卡片里有一行**：`最近一次派发于：{本地 HH:MM:SS}（{ISO 原文}）`，取最后一个 dispatch 的 `created_at`；没有 dispatch 时显示 `-`。**标签用「于」不用「时刻」**（§10.1 的硬断言要求 `src/panel.tsx` 不含「时刻」；web 的措辞是「写于」，见 §12 修订记录）。
5. **时间轴里本来就有每一步的时刻**（D-14 改成本地 `HH:MM:SS` 之后），这是 web 给时刻的主要去处。

取舍说明：负责人要求的「和 web 一样」指的是**可见列**。插件保留 ISO 原文只是**悬停可见**，不构成第七列，因此不算违反判据；同时又不丢信息。

---

## 7. 顶栏差异的精确规格

**web 的一条横栏**（`:486-495` 的 `.bar`）从左到右：

1. `MAEF 实时面板`（h1，18px，letter-spacing .5px）
2. `<select id="picker">` 轮次下拉框
3. 状态 pill（`:528`）
4. `预算 {c}/{t} 次派发 · 用时 {e}s`（`:529`）
5. 实例存活 / 占盘（`:530-533`）— 插件不抄（D-04、D-05）
6. `更新于 {HH:MM:SS}`（`:534`）
7. 右侧靠右：`只读 · 每 2 秒刷新`（`:494`）

**插件改后**（`src/panel.tsx` 的 `TeamPanel` 顶部）：

```
┌──────────────────────────────────────────────────────────────────────┐
│ MAEF 实时面板  [轮次下拉框 ▾]  [active]  预算 3/10 次派发 · 用时 60s  │
│ 更新于 21:05:09 · 快照写于 21:05:07              只读 · 每 2 秒刷新  [立即刷新] │
└──────────────────────────────────────────────────────────────────────┘
```

- 样式抄 `.bar`：`display:flex; gap:12px; align-items:center; flex-wrap:wrap; padding:10px 12px; background:#161b21; border:1px solid #232b34; border-radius:8px; margin-bottom:12px;`（`maef-live-panel.mjs:437-439`）。
- 标题 18px（web `:434`），其余 12–13px。
- pill 用 `src/panel-view.ts:56-62` 的 `PANEL_TONE_COLORS`（与 web `:441-445` 同色）。
- **英文段落删除**（`src/panel.tsx:134-137`）、**`Last refresh:` 行删除**（`:159-163`）、`Refresh` 按钮改中文 `立即刷新`。
- 刷新频率**不动**：`src/gui.tsx:75-77` 的 `setInterval(..., 2000)` 已在。
- 「运行概况」卡片 → 改名「运行详情」，只留：`run_id`、快照写于、任务引用、项目引用、阻塞原因、freshness 说明、最近一次派发于（§6）。

**取舍**：web 的横栏里没有手动刷新按钮（它每 2 秒自己刷）。插件保留「立即刷新」有两个理由：① 侧边面板可能被折叠，2 秒轮询在窗口不可见时可能被宿主节流，人要立刻看到结果；② 现有测试与交互依赖这个按钮（`src/gui.tsx:97-105` 的 `refresh()`）。按钮放在横栏**最右**，视觉上紧挨「只读 · 每 2 秒刷新」，语义不冲突（一个是自动、一个是手动）。

---

## 8. 会话卡差异：数据源缺失与可行做法

| web 有的 | web 的数据来源 | 插件可行性 | 本轮决定 |
| --- | --- | --- | --- |
| 角色名 / 角色 id | 账本 `work_loop_bindings`（`:311-314`） | 快照的 `sessions[]` 已有 | **抄**（D-12 用显示名） |
| 模型 | instance `session_v2.model`（`:218-223`） | 快照的 `sessions[].model` 已有 | 已抄，保持 |
| 消息数 | instance `session_message` 计数（`:212-216`） | 快照没有；宿主可加 | **抄**（宿主配套，D-20） |
| 最近更新 | instance `session_v2.time_updated`（`:231`） | 快照没有；宿主可加 | **抄**（宿主配套，D-20） |
| 工作中/空闲 pill | instance `time_busy` / `time_idle`（`:232-233`、`:596`） | 快照没有 | **不抄**，保持派发状态口径（D-22） |
| 活动流（最近 8 条） | instance `session_message.data` 的 content 解析（`:164-202`） | 需要逐条读正文 | **不抄**（D-21，§11 R-03） |
| 占盘 | 递归目录大小（`:89-118`） | 插件可读盘但无意义 | **不抄**（D-05，§11 R-02） |
| 实例存活（端口） | `work-loop.config.json` 的端口 + TCP 探活（`:325-336`） | 插件无该路径概念 | **不抄**（D-04，§11 R-01） |

**「宿主把会话统计写进快照」的具体做法**（D-20 展开）：

1. `packages/maef-gui/src/progress-view.ts`
   - `ProgressSession`（`:160-168`）加 `messageCount?: number` 与 `updatedAt?: string`（**可选**，语义见 D-20）。
   - `parseProgressSnapshot` 的 sessions 段（`:557-577`）读这两个可选键：缺失 → 不写进结果；类型不对 → 记 problem。
   - `ProgressBoard`（`:686-704`）与 `buildProgressBoard`（`:719-739`）**不需要**改（sessions 数组整体透传）。
2. `packages/maef-cli/src/work-loop-commands.ts`
   - `sessionsOfTeam()`（`:2043-2052`）的返回类型加两个可选字段；数据来源：宿主读角色会话时顺带取到的**消息条数**与**最后更新时刻**（走 `packages/maef-adapter-opencode` / `packages/maef-orchestrator/src/attribution.ts` 已经在用的通道）。
   - 取不到 → **不写这两个键**（不是 0、不是空串）。
3. `plugins/maef-desktop-panel/src/contract.ts`
   - `ProgressBoardReply.sessions`（`:118-124`）同步加 `messageCount: Schema.optional(Schema.Number)`、`updatedAt: Schema.optional(Schema.String)`。
   - `AssertBoardShape`（`:142-147`）会自动校验两边一致——**这是编译期门禁**，漏改一侧就编译不过。
4. `plugins/maef-desktop-panel/src/panel-view.ts` 的 `sessionViews()`（`:595-616`）与 `src/panel.tsx` 的 `SessionCard`（`:568-609`）透传并展示。

**数据源缺失登记（不抄）**：D-04（实例存活）、D-05（占盘）、D-21（活动流）三条已在 §11 逐条写明理由，并在源码里留下注释（沿用 `src/panel-view.ts:27-37` 那段「三个东西不抄」的注释，改写成四条并写明**为什么现在还不抄**、**什么条件下能抄**）。

---

## 9. 图例与角色名：同时满足两边的方案

**冲突**：

- web 用 `编排者 Orchestrator / 构建者 Builder / 监督者 Guardian`（`maef-live-panel.mjs:32-36` 与 `:500`），因为 web 面板是**面向运维的观察工具**，说的是「岗位」。
- 插件用 `Morgan / Leo / Claire`（`src/panel-view.ts:285-292`），因为负责人要求桌面面板用**人名**（项目里「编排者」要叫「摩根」）。
- 判据说「至少改成和 web 面板一样」，但 web 的岗位名和负责人的名字名要求正面冲突。

**方案**：**双名制**——显示名 = 人名 + 岗位名，英文标识符保留在第二行。

| 角色 id | 人名（负责人要求） | 岗位（web 用词） | 面板显示名 |
| --- | --- | --- | --- |
| `orchestrator` | 摩根 Morgan | 编排者 Orchestrator | `摩根 Morgan（编排者 Orchestrator）` |
| `builder` | 利奥 Leo | 构建者 Builder | `利奥 Leo（构建者 Builder）` |
| `guardian` | 克莱尔 Claire | 监督者 Guardian | `克莱尔 Claire（监督者 Guardian）` |

**具体落地**：

1. `src/panel-view.ts` 的 `PANEL_ROLE_NAMES`（`:285-292`）扩成：

```ts
export const PANEL_ROLE_NAMES: readonly {
  readonly role: string;
  readonly title: string;        // "摩根 Morgan"（卡片标题、表格列）
  readonly fullName: string;     // "摩根 Morgan（编排者 Orchestrator）"（图例、标题行）
  readonly titleEn: string;      // "Morgan"（英文环境）
}[] = [
  { role: "orchestrator", title: "摩根 Morgan", fullName: "摩根 Morgan（编排者 Orchestrator）", titleEn: "Morgan" },
  { role: "builder",      title: "利奥 Leo",     fullName: "利奥 Leo（构建者 Builder）",     titleEn: "Leo" },
  { role: "guardian",     title: "克莱尔 Claire", fullName: "克莱尔 Claire（监督者 Guardian）", titleEn: "Claire" },
];
```

2. 新增 `displayNameOf(role: string): string`（D-12 用的那个）：命中表 → `fullName`；未命中 → **原样返回该 id**（不猜）。
3. **表格列**（发给谁 / 来自 / 交回、intent / report 标题、时间轴文字）用 `title`（短名 `摩根 Morgan`），因为表格列窄。
4. **会话卡标题**用 `fullName`（`摩根 Morgan（编排者 Orchestrator）`），**第二行**保留英文 id（`orchestrator`）——现有实现已经是这个结构（`src/panel.tsx:590` 与 `:594`），只把标题从 `Morgan` 换成 `fullName`。
5. **图例正文**：把现在的「编排者先派工单…所以"编排者"会出现 3 次」改成「**摩根 Morgan（编排者）**先派工单…所以"摩根"会出现 3 次」，其余三行逐字沿用 web（web 的图例里「编排者」出现 3 次，改成人名后句子的读法不变）。
6. **时间轴文案**：`src/panel-view.ts:467` 等处插进去的 `role` 现在是英文 id，改成 `displayNameOf(role)` 的短名（`摩根 Morgan`），读起来是「宿主把这一轮任务发给 摩根 Morgan」。

**取舍（明说）**：

- **得到**：web 面板的所有**信息**都在（岗位名在括号里），负责人要的人名也在；判据「和 web 一样」在**内容层面**成立。
- **失去**：面板上的角色名**不等长**于 web 的纯岗位名；表格列会比 web 宽一点；负责人目视时第一眼看到的不是「编排者」而是「摩根 Morgan」。
- **英文 id 保留在哪**：会话卡第二行、派发表行的 `title` 属性、`PanelSessionView.role` 字段（`src/panel-view.ts:198`）——排障时按 id 查账本仍然可行。
- **中文译名待确认**：`摩根` 是项目里已有的写法（负责人要求）；`利奥 Leo` / `克莱尔 Claire` 的中文译名是本规格的提案，**需要负责人确认**（见 §10.3 的确认项）。

---

## 10. 验收清单

### 10.1 可自动跑的检查

```powershell
# 1) 类型检查（插件）
npx tsc --noEmit -p plugins/maef-desktop-panel/tsconfig.json

# 2) 插件测试（基线：136 通过 / 1 个遗留失败 boundary「has exactly one method」）
npx vitest run --root . plugins/maef-desktop-panel

# 3) 快照契约与宿主写快照
npx vitest run --root . packages/maef-gui packages/maef-cli

# 4) GUI/CLI 同文（回归）
npx vitest run --root . tests/integration/gui-parity.test.ts
```

**必须新增/修改的测试断言**：

| 文件 | 新增/修改的断言 | 对应差异 |
| --- | --- | --- |
| `plugins/maef-desktop-panel/tests/boundary.test.ts:58-61` | 改成 `expect(Object.keys(ipc.spec.methods)).toEqual(["status", "progress", "rounds"])`；**并**新增一条：`rounds` 的 input 字段只有 `sessionID`；`progress` 的 input 字段是 `["sessionID","roundId"]` | D-01 / §4.7 |
| `plugins/maef-desktop-panel/tests/progress.test.ts` | 新增：`listRoundsForProjectRoot` 在空目录 → `unavailable`；有 3 个轮次文件 → 返回 3 项且倒序；`readRoundForProjectRoot` 读不到 → `unavailable` 且**不抛**；`readRoundForProjectRoot` 拿到合法轮次 → `kind:"ready"` 且 `board.runId` 等于该轮 | D-01 / §4.4 |
| `plugins/maef-desktop-panel/tests/progress.test.ts` | 新增：**不安全 run_id 被拒绝且不读文件**（如 `"../../secrets"`、`"a/b"`） | D-01 / §4.4 |
| `plugins/maef-desktop-panel/tests/panel-view.test.ts` | 新增：时间轴条目带 `detail`（`dispatch.sent` → `消息键 …`，`intent.accepted` → `决定 dispatch`）；`momentText` 形如 `HH:MM:SS`；`moment` 仍是原始 ISO 串 | D-14 / D-15 |
| `plugins/maef-desktop-panel/tests/panel-view.test.ts` | 新增：派发表行的 `source` 为 `任务书（宿主）`；`displayNameOf("orchestrator")` 含「摩根」 | D-12 / D-18 |
| `plugins/maef-desktop-panel/tests/panel-view.test.ts` | 新增：`buildPanelView(board, rawText, rounds, currentRunId)` 的 `rounds`/`currentRoundId` 落到视图模型上 | D-01 |
| `plugins/maef-desktop-panel/tests/panel-controller.test.ts` | 新增：`selectRound("run_x")` 之后 `client.progress` 收到 `roundId: "run_x"`；切换后旧 generation 的迟到回复被丢弃 | D-01 / §4.7 |
| `plugins/maef-desktop-panel/tests/panel-controller.test.ts` | 新增：`sync()` 换会话时 `selectedRunId` 被清空 | §4.7 |
| `plugins/maef-desktop-panel/tests/bridge.test.ts` | 新增：带 `roundId` 的请求读的是那一轮的快照；`roundId` 不在列表里 → `unavailable` 且**没有读任何文件** | §4.7 |
| `plugins/maef-gui/tests/progress-view.test.ts` | 新增：带 `messageCount` / `updatedAt` 的快照能被解析；`messageCount` 类型不对 → 记 problem | D-20 |
| `packages/maef-cli/tests/progress-snapshot.test.ts` | 新增：宿主写快照时**同时**写 `rounds/<run_id>.json` 与 `rounds/index.json` 与 `latest-round.json`；两个文件里的 `written_at` **完全相同** | §4.6 |
| `packages/maef-cli/tests/progress-snapshot.test.ts` | 新增：轮次副本写失败**不影响** `progress.json` 的写，失败原因进 `progressFailures` | §4.6(d) |
| 源码文本断言（放 `boundary.test.ts` 或新文件） | `src/panel.tsx` 不含 `Read-only view of the MAEF Core`、不含 `Last refresh:`、不含 `预算消耗`、不含 `时刻`；含 `只读 · 每 2 秒刷新`、`更新于`、`MAEF 实时面板` | D-02 / D-03 / D-06 / D-07 / D-08 / D-17 / D-19 |

### 10.2 负责人目视验收清单（大白话，逐条对照）

> 在插件面板里从上往下看一遍，web 面板开着做对照。

1. **顶栏是一条横条**，横条最左边写着「MAEF 实时面板」，最右边写着「只读 · 每 2 秒刷新」。整条横条只有一行，不是三段英文。
2. **横条里有一个下拉框**，点开能看到这个项目跑过的每一轮（名字是 `run_…`），现在跑的那一轮排在最上面。
3. **换一轮看**：在 web 面板上选 `run-01`，在插件面板上也选 `run-01`，两边的时间轴、派发表、角色卡内容**应该对得上**（插件的轮次来自快照，web 的来自数据库，允许有极小的时间差）。
4. **状态小圆牌**：横条里有一个彩色小圆牌（绿=完成、蓝=在跑、黄=暂停、红=失败），圆牌里的字是英文原词（`active` / `completed` / `paused` / `failed`），和 web 一致。
5. **预算那一行**：横条里有一行「预算 3/10 次派发 · 用时 60s」，「用时」的秒数是快照时刻算出来的，**不会自己往上跳**。
6. **时钟**：横条里有「更新于 21:05:09」（面板自己刷新的时刻），旁边小字「快照写于 21:05:07」（数据本身的时刻）。两个时刻能分清。
7. **图例**：面板里有一段「这张表怎么读：」，下面是**四行**。第一行讲下拉框是什么，第二行讲状态，第三行讲派发，第四行讲 intent 和 report。字和 web 基本一样，只是第一行说的是本项目的快照目录。
8. **时间轴**：左边有一条竖线，每个条目的小圆点**骑在竖线上**（不是排在文字左边）。每条只有**一行**字：`21:03:11 · 宿主把这一轮任务发给 摩根 Morgan （消息键 msg_1234abcd…）`。时刻是 `21:03:11` 这种写法，**看不到** `2026-11-19T13:05:09.123Z` 这种长串。
9. **时间轴的短注**：行尾括号里的灰色小注，和 web 一致：发任务时有「消息键 …」，交回 intent 时有「决定 dispatch」，交回 report 时有「结论 …」。
10. **派发表**：只有**六列**：`#`、`发给谁`、`来自`、`状态`、`交回`、`预算`。**没有**「预算消耗」列，**没有**「时刻」列。
11. **派发表的「来自」**：第一行写「任务书（宿主）」，不是 `contract`。
12. **派发表的角色**：写「摩根 Morgan」这类人名，不是 `orchestrator`。
13. **派发表顺序**：从上到下 `#` 是 1、2、3…，时间越晚行号越大。
14. **intent 卡片**：标题一行是「决定 dispatch · 下一步派给 利奥 Leo（构建者 Builder）」，下面依次是「为什么 / 已核实 / 交代 / 下一步 / 仍未知」。
15. **report 卡片**：标题一行是「利奥 Leo（构建者 Builder） · 结论 accepted」，下面有 summary、「改动的文件」、findings（findings 每条前面带一条小竖线）。
16. **角色卡**：三张卡，每张卡标题是「摩根 Morgan（编排者 Orchestrator）」这种双名，下面一行是英文 id（`orchestrator`），再下面是 pill（派发中/空闲）、sessionId、模型、**「N 条消息 · 最近更新 21:03:11」**。
17. **角色卡的 pill**：写的是「派发中 / 空闲」，卡片下面有一行小字说明这是按派发状态推出来的、不是运行时的忙闲。
18. **角色卡没有活动流**，也没有「占盘」和「实例还活着」——这三项本轮明确不做（理由见 §11），负责人要看得用 web 面板。
19. **轮次切换不会写任何东西**：切换轮次前后，项目里的 `.maef/work/` 目录内容和时间戳没有变化（面板是只读的）。
20. **没有轮次时**：项目还没跑过任何一轮时，下拉框是灰的，旁边写着「这个项目还没有任何一轮运行的进度快照。」，下面**不是**空白页，而是显示「没有可用的进度」和原因。

### 10.3 需要负责人确认的三件事

1. **中文译名**：`利奥 Leo` / `克莱尔 Claire` 是本规格的提案（`摩根 Morgan` 是负责人已定的）。若负责人要别的译名，只改 `src/panel-view.ts` 的 `PANEL_ROLE_NAMES` 一处。
2. **「立即刷新」按钮是否保留**：web 没有，本规格保留（理由见 §7）。
3. **会话消息数 / 最近更新由宿主写进快照**是否接受（D-20）：这是唯一一处需要动宿主写快照逻辑的差异；不接受的话，会话卡就只能是「角色 / pill / sessionId / 模型」四行，与 web 的差距保留并登记为「不抄」。

---

## 11. 风险与本轮不做的事

### 11.1 本轮**不做**的项目（附理由）

| 编号 | 不做的项 | 理由 |
| --- | --- | --- |
| R-01 | 「实例存活（端口）」 | 插件的项目根来自授权，`build/three-role-live/<name>/config/` 不在项目根内；插件「不启动任何进程、不问运行时」（`src/progress-read.ts:5-13`）。要抄就得让宿主探活并把端口/存活写进快照，把一个只读文件面板变成依赖活进程。**不抄**。 |
| R-02 | 「占盘」（仓库 + 临时目录大小） | 这是**观察工具自身**的事实，不是项目进度的事实（`src/panel-view.ts:30-32` 的既有立场）。要抄只能由宿主每 2 秒遍历整棵树写进快照，代价与收益不成比例。**不抄**。 |
| R-03 | 会话卡的**实时活动流**（最近 8 条 tool/回答/思考） | 需要逐条解析 instance 的 `session_message.data.content`；插件无 SQLite 依赖读不了 `opencode.db`；宿主现有的会话读取只返回判定结果不返回正文。抄它等于把**答案正文**复制进项目目录的快照。**不抄**，留作后续独立议题。 |
| R-04 | 用 SQLite 直读 `build/three-role-live/*/run/work-loop.db` | 会给插件引入 `better-sqlite3` 原生依赖（web 面板就是这么干的，`maef-live-panel.mjs:24-25`），破坏「插件只有一个依赖」的边界，也突破「插件只读项目内 `.maef/**`」的约束。**不抄**，改用宿主另存快照。 |
| R-05 | 运行时 busy/idle 的 pill | 见 D-22：快照里没有 `time_busy` / `time_idle`，插件口径（派发状态）更可解释且与 CLI 同源。**不改**。 |
| R-06 | 把 `.maef/work/rounds/` 改名成 `.maef/work/runs/` | 目录名由负责人给定（`rounds`），但仓库里 `packages/maef-cli/src/round-commands.ts` 的 "round" 是另一种概念。**本轮按负责人的命名做**，但所有字段/文件名一律用 `run_id`，并在源码注释里写清两种 round 的区别。若负责人想改，改一处目录常量即可。 |
| R-07 | 快照里的 `round_label` 字段 | 它是**可选增强**（§4.3a），不做也不影响任何判据（下拉框退回显示 `run_id`）。为控制本轮 diff，**默认不做**；若负责人想要 `run-03` 这种短名字，再单独加。 |
| R-08 | 时间轴条目 hover 才显示 ISO 原文 | D-14 里说 `title` 属性带原文，属于**附加**信息；判据只看可见的一行。保留即可，不做也不违反判据。 |
| R-09 | web 的 `h2` 大标题版式（块与块之间留白、字号 14px、`#9fb0c0`） | 插件是卡片式布局（`src/panel.tsx:257-273` 的 `Card`），版式差异来自容器形态而非内容。**只统一字样，不统一版式**（D-09）。 |
| R-10 | 插件面板整体改成 web 那种「整页 HTML」 | 插件跑在 opencode 的侧边面板里（`src/gui.tsx:162-165` `region: "side"`），不是独立浏览器页面；整页化不可行。**不做**。 |

### 11.2 风险

| 编号 | 风险 | 影响 | 缓解 |
| --- | --- | --- | --- |
| K-01 | **宿主写轮次副本需要改 `work-loop-commands.ts`**（§4.6），而这个文件正被 `packages/maef-cli` 的其它测试覆盖 | 改坏了会连带影响 CLI 的进度写入 | 抽出 `writeJsonAtomic` 时保持 `writeProgressSnapshot` 的**现有返回值与错误文案**不变；`packages/maef-cli/tests/progress-snapshot.test.ts` 现有断言必须全绿 |
| K-02 | 每 2 秒轮询若同时扫目录 + 读索引，轮次多了会变慢 | 面板卡顿 | 轮次列表优先读 `index.json`（一次读）；目录回退路径**只在索引缺失时**走；轮次列表刷新频率可与快照刷新错开（列表 5 秒一次、快照 2 秒一次） |
| K-03 | `progress.json` 与 `rounds/<run_id>.json` 内容漂移（宿主改了写逻辑但只写一处） | 切轮次后看到的内容和当前轮次不一样 | §4.6 的「只构造一次、写两处」硬要求；`packages/maef-cli/tests/progress-snapshot.test.ts` 里加一条「两个文件的 `written_at` 相同」的断言 |
| K-04 | 快照契约加可选字段影响 CLI 渲染 | CLI 与插件不同文 | 可选字段**不进渲染**（`renderProgressBoard` 不改）；`packages/maef-gui` 的渲染测试必须全绿 |
| K-05 | `boundary.test.ts` 的「has exactly one method」已经是遗留失败，容易被误判成新引入 | 复核时会误判 | §1 已记录基线；本轮把它改成期望三方法，并在交付说明里写清「这条失败改动前就在」 |
| K-06 | 窗口侧新增 `roundId` 输入，扩大了 IPC 的输入面 | 安全 | 窗口**只能**传 run_id；`bridge.ts` 必须**先查表再读文件**，不通过表校验的 run_id 一律拒绝且不触碰文件系统（§4.7 第 2 条 + §10.1 的“不安全 run_id 被拒绝且不读文件”断言） |
| K-07 | 角色名改成人名后，判据「和 web 一样」可能被认为没做到 | 验收争议 | §9 的双名制把 web 的岗位名原样保留在括号里；目视清单第 12 条明确写出「应该看到什么字」；请负责人在 §10.3 第 1 项上签字确认译名 |

### 11.3 本规格**没有**覆盖的东西（需要单独立项）

- 插件面板的**本地化**（i18n）框架：§3 D-08 只说「加一个 zh 文案」，没说要把整个面板做成多语言。
- 面板的**性能预算**（多少毫秒内出画面）：本规格只给了轮询频率，没给延迟目标。
- **无障碍 / 键盘操作**：`select` 原生控件自带键盘操作，但对比度与焦点样式没有验收项。
- 宿主写轮次副本时的**并发**（同一项目两个 run 同时写 `rounds/index.json`）：当前设计是「读-改-写」，理论上会丢一次更新。本轮按「同一项目同时只有一个 run」的前提（MAEF 的工作循环契约如此）实现；若将来允许并行，要改成**每轮一个索引分片**或**追加式日志**。

---

## 12. 附录：行号速查

**web 面板**（`C:\Users\<user>\Desktop\MAEF面板\maef-live-panel.mjs`）

| 位置 | 内容 |
| --- | --- |
| `:24-25` | `better-sqlite3` 依赖（插件没有的东西） |
| `:32-36` | 服务端角色名表 |
| `:51-56` | `hhmm()` 本地 `HH:MM:SS` |
| `:68-84` | `listRounds()` 轮次扫描（目录 → db → mtime 倒序） |
| `:89-118` | 占盘统计 |
| `:120-136` | 端口探活 |
| `:139-161` | 读账本（runs / dispatches / events / kinds） |
| `:164-202` | 会话活动流 |
| `:204-242` | 会话列表（消息数、模型、busy/idle） |
| `:245-301` | 时间轴构造（各 kind 的文字与 detail） |
| `:304-422` | `stateOf()` 组装整个状态 |
| `:437-482` | 样式（`.bar`、`.tl`、`.tl-item::before`、`.grid2`） |
| `:486-495` | 顶栏结构 |
| `:500-507` | 前端 `ROLE` 与 `hhmm` |
| `:519` | 「还没有任何一轮带工具的运行。」 |
| `:523-525` | 下拉框填充与切换 |
| `:527-534` | 顶栏各项渲染 |
| `:539-544` | 图例 4 行 |
| `:547-552` | 时间轴渲染（一行） |
| `:555-563` | 派发表（6 列） |
| `:566-591` | intent / report / 暂停 |
| `:594-608` | 三个会话卡 |
| `:612-613` | 首次刷新 + 每 2 秒轮询 |

**插件**（`F:\projects\MAEF\plugins\maef-desktop-panel\src\`）

| 位置 | 内容 |
| --- | --- |
| `progress-read.ts:55-57` | `progressSnapshotPath` |
| `progress-read.ts:67-97` | `createProgressReader`（读 → 解析 → board + text） |
| `node-fs.ts:24-31` | `readTextFile`（只读封装） |
| `node-fs.ts:40-51` | `realpath` |
| `bridge.ts:79-122` | `createProgressMethod`（会话 → 项目根 → 读快照） |
| `contract.ts:52-131` | `ProgressBoardReply`（结构化 board 的 Schema） |
| `contract.ts:160-166` | `ProgressReply` |
| `contract.ts:176-192` | `createTeamIpc`（status / progress） |
| `panel-controller.ts:190-201` | `ProgressPanelState` |
| `panel-controller.ts:262-355` | `createProgressPanelController` |
| `panel-view.ts:131-145` | `PanelTimelineEntry`（**要加 detail / momentText**） |
| `panel-view.ts:147-162` | `PanelDispatchRow` |
| `panel-view.ts:196-215` | `PanelSessionView` |
| `panel-view.ts:285-292` | `PANEL_ROLE_NAMES`（**要扩双名**） |
| `panel-view.ts:319-323` | `PANEL_LEGEND_LINES`（**要加第 4 行**） |
| `panel-view.ts:369-380` | `detailOf()` |
| `panel-view.ts:436-515` | `timelineView()` |
| `panel-view.ts:524-534` | `dispatchTableView()` |
| `panel-view.ts:595-616` | `sessionViews()` |
| `panel-view.ts:626-686` | `buildPanelView()` |
| `panel.tsx:90-166` | `TeamPanel`（**顶栏要重做**） |
| `panel.tsx:302-345` | `HeaderCard`（运行概况 → 运行详情） |
| `panel.tsx:372-402` | `TimelineCard`（**一行 + 圆点定位**） |
| `panel.tsx:411-454` | `DispatchTableCard`（**6 列**） |
| `panel.tsx:462-491` | `IntentCard` |
| `panel.tsx:496-522` | `ReportCard` |
| `panel.tsx:568-609` | `SessionCard` |
| `gui.tsx:61-77` | 进度控制器 + **2 秒轮询** |
| `gui.tsx:91-105` | 会话同步 + 手动刷新 |

**宿主**（`F:\projects\MAEF\packages\`）

| 位置 | 内容 |
| --- | --- |
| `maef-cli/src/work-loop-commands.ts:1395-1414` | `writeProgress` 闭包（**轮次副本的写入点**） |
| `maef-cli/src/work-loop-commands.ts:1416-1423` | `advance` 与终态补写 |
| `maef-cli/src/work-loop-commands.ts:1926-1928` | `progressSnapshotPath` |
| `maef-cli/src/work-loop-commands.ts:1949-1989` | `writeProgressSnapshot`（原子写） |
| `maef-cli/src/work-loop-commands.ts:2043-2052` | `sessionsOfTeam`（**要加消息数/最近更新**） |
| `maef-cli/src/work-loop-commands.ts:2067-2156` | `buildProgressSnapshot` |
| `maef-gui/src/progress-view.ts:31-53` | 快照版本常量 |
| `maef-gui/src/progress-view.ts:160-168` | `ProgressSession`（**要加两个可选字段**） |
| `maef-gui/src/progress-view.ts:178-204` | `ProgressSnapshot`（**只加一个可选字段 roundLabel**） |
| `maef-gui/src/progress-view.ts:269-615` | `parseProgressSnapshot`（严格解析） |
| `maef-gui/src/progress-view.ts:686-739` | `ProgressBoard` / `buildProgressBoard` |
| `maef-orchestrator/src/store.ts:1197-1206` | 事件 detail 的写入与读回（**detail 的权威来源**） |
| `maef-orchestrator/src/service.ts:1230-1234` | `dispatch.sent` 的 detail 字段 |
| `maef-core/src/util.ts:24` | `newId("run")`（**run_id 的形状**） |

---

## 13. 修订记录

| 修订 | 日期 | 谁提的 | 改了什么 | 为什么 |
|---|---|---|---|---|
| R-1 | 2026-11-19 | run-15 的构建者（Leo） | §3 D-19、§6 第 4 条、§7 的「最近一次派发**时刻**」「快照写入**时刻**」改为「最近一次派发**于**」「快照**写于**」 | **本规格自相矛盾**：§10.1 的硬断言要求 `src/panel.tsx` 不含「时刻」二字，而上面三处却要求面板上出现「时刻」。裁定的依据是 §10.2（目视验收清单，直接照抄 web 的措辞）用的是「快照写于」——**web 自己就不用「时刻」**；且 §10.1 的硬断言是本规格唯一的「源码文本」级硬判据。因此改的是**措辞**，不是判据；判据（6 列、无时刻列、悬停可见 ISO）一个字没动。 |
| R-2 | 2026-11-19 | 宿主 | 新增本节（§13） | 规格的每一次改动都要留痕：谁提的、依据是什么、改了哪一句。避免「把规格改成迎合已经写好的代码」这种事后追认。 |

**R-1 的证据**：run-15 的构建者在交付报告的 `findings` 里原文写道——「D-19/section 6 ask for the label 最近一次派发时刻 while the section 10.1 source-text assertion forbids the literal 时刻 in src/panel.tsx. The hard assertion won」。run-15 的证据文件：`build/three-role-live/run-15/evidence/leo-self-check.md`（§五第 5 条）。
