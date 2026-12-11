# B1-S1-Y 批合同：F-01 任务粒度、检查点与汇报频率（run-42 · EB-W3 前段）

- 需求组：`RG-2026-11-20-DW`（负责人 2026-11-20 批准）。执行批次：**EB-W3**。任务卡：**B1-S1-Y**。
- 轮次：**run-42**（实现轮）。日期：2026-11-21。
- 需求原文与验收方向：`docs/requirements/MAEF-followup-backlog.md` 的 **F-01「任务粒度、检查点与汇报频率」**（本批**只**取 F-01；F-06 在下一轮 run-43）。
- 本批合同是**需求/规格**文本；轮次的写面、只读面、白名单、上限、停止条件在 `build/three-role-live/run-42/core/run-42-core.md`（长清单）里，**以长清单为准**。

---

## 1. 需求原文（F-01，负责人原话，不改写）

> Builder 接一个完整小切片，自主设计、编码、自测后交付；不为每次读文件或执行命令请示。合同明确目标、范围、完成条件、证据、中途汇报触发条件及必要风险检查点。进度通知、阻塞请求、正式交付三类消息分开；进度通知不必每次调用 Orchestrator 模型。

**验收方向（原文）**：同一任务既能自主推进，也能在扩权、歧义、超时或超预算前汇报；完成条件可核对。现有宿主有任务和派发，完整的粒度与进度产品机制未验收。

## 2. 宿主已核实的事实（可自己复核）

**契约层在运行期已经成立**（run-41 实测，证据在 `build/three-role-live/run-41/run/contracts/`）：

- `schemas/task-contract.schema.json` 已是 **0.2.0**（`$id` 带版本段），字段含 `reporting_triggers`；`examples/task-contract.json` 同步为 0.2.0。
- `packages/maef-orchestrator/src/task-contract.ts` 的 `reportingTriggers()` 产出 **progress／pause／report 三通道**，每条带 `condition` 与 `requires_new_dispatch`（progress 通道的 `requires_new_dispatch` 为 `false`）。
- `packages/maef-orchestrator/src/service.ts` 的 `taskInputOf()` 在**每次派发**时构造契约 → 按 schema 校验 → 落盘 `run/contracts/dsp_*.json` → 进入信封索引。run-41 的两份契约文件**实测**都含三通道 triggers。
- 契约**不与 F-10 的事实通道混用**（契约走 `task_input`，事实走 `role_profile.project_rule_views`）⇒ R1 成立。

**真实缺口＝「进度通知」这条通道本身**：

- `schemas/work-loop-intent.schema.json` 的 `decision` 枚举仍是 `dispatch｜pause｜summarize`；`schemas/work-loop-report.schema.json` 的 `outcome` 枚举里**没有** progress。
- `packages/maef-orchestrator/src/store.ts` 的事件表里**没有**任何 progress 类事件（现存的 kind：`run.started`／`dispatch.prepared`／`dispatch.claimed`／`intent.accepted`／`report.accepted`／`run.continued`／`dispatch.updated`／`run.paused`／`answer.repair_requested`／`progress.observer_failed`／`run.derived_view_change`／`dispatch.late_observation`）。
- `packages/maef-orchestrator/src/attribution.ts` 的 `decide()` 只把**最后一条**输出当答复；一次派工里角色**中间**产出的输出被收集后**丢弃**（`collected` 里除最后一条外的消息没有任何去处）。
- `packages/maef-cli/src/work-loop-commands.ts` 的 `buildProgressSnapshot()` 里只有 `dispatches`／`reports`／`pauses`／`events`／`intents`／`sessions`，**没有**进度通知这一类。

⇒ **今天没有任何一条进度通知能被记录、被看见、或被证明没有额外消耗编排者模型调用。** 这就是本轮的缺口。

## 3. 本轮交付边界（属批）

| # | 交付 | 落点（**只有 Leo 可写**） | 说明 |
|---|---|---|---|
| **D1** | **进度通知通道**：一条进度通知能被**认定**、被**记进事件表**、并在**既有进度通路**上被看见 | `packages/maef-orchestrator/src/attribution.ts`、`packages/maef-orchestrator/src/service.ts`、`packages/maef-orchestrator/src/task-contract.ts`（契约里 progress 触发条件的**形态文本**）、`packages/maef-orchestrator/src/types.ts`、`packages/maef-orchestrator/src/store.ts`（**仅当**需要专门的读取接口时）、`packages/maef-orchestrator/src/index.ts`（导出新的公开面） | 判定必须是**纯函数**；落账必须是**事件**；**不新建派发**、**不占预算**、**不产生发往编排者的模型调用** |
| **D2** | **进度通知在进度快照里单独成类** | `packages/maef-cli/src/work-loop-commands.ts`、`packages/maef-cli/tests/progress-snapshot.test.ts` | 快照另起一个 `progress` 键（**新增键**，既有键一个字不改） |
| **D3** | **本轮自带的缺陷修复（`R-FIX-104`）** | `packages/maef-cli/tests/round-commands.test.ts` | 「为别的材料写的批准记录应被拒绝」这条用例对 `package_digest` 的改动**在摘要末位本来就是 `8` 时等于没改** ⇒ 用例随机失败（宿主侧复跑 24 次复现 1 次）。修法：**改动必须真的改动摘要**（末位是 `8` 就换成别的十六进制字符），**不许**放宽断言、不许 `skip` |
| **D4** | **本轮断言** | `packages/maef-orchestrator/tests/progress-notification.test.ts`（**新建**） | **新文件**：与 F-10／F-02／F-21 的断言**不共用 fixture、不共用同一个 test case**（R2） |

**形状约定（属批，本轮不得改）**：

- **P1（形态）** 一条**进度通知** ＝ 一次派工期间，角色会话里**不是该次派工最终答复**的那条输出，其正文里**含有**一个 JSON 对象，且该对象的 `"kind"` 逐字等于 `progress`、`"summary"` 是**非空文本**；可选 `"checkpoint"`（非空文本）。
- **P2（run/task 一致）** 若该 JSON 带了 `"run_id"` 或 `"task_ref"`，它必须与本轮一致；不一致 ⇒ 这条输出**不是**进度通知，**不写任何事件**（fail-closed：不猜、不写）。
- **P3（判定是纯函数）** 判定**不得**读文件、不得看运行状态、不得调模型、不得改写任何输入；可被单测直接覆盖。
- **P4（落账）** 每条被认定的进度通知 ⇒ **恰好一条**事件，kind 逐字为 `progress.notified`，detail 含 `role`／`dispatch_id`／`message_id`／`channel`（＝`progress`）／`summary`，有 `checkpoint` 时带上。同一条通知（**同 `dispatch_id` ＋ 同 `message_id`**）**只记一次**（去重）。
- **P5（不花钱）** 记一条进度通知**不新建派发**（`work_loop_dispatches` 不增行）、**不占预算**（`budget_consumed` 不变）、**不产生发往编排者的派发**（编排者模型调用数不变）。
- **P6（形态送达角色）** 契约的 progress 触发条件文本里**写明通知的 JSON 形态**（`"kind":"progress"` 与非空 `summary`），且该形态串与代码里的常量**逐字一致**（有单测断言）；角色从派工信封的 `task_input`（契约通道）里看得见它。**不许**把形态塞进 `project_rule_views`（R1）。
- **P7（既有通路）** 进度通知在**既有**进度通路上可见：账本 `work_loop_events` 里有那条事件；进度快照的 `events` 里能看到它，且快照**另起** `progress` 键（role／dispatch_id／summary／created_at），使三类消息在快照里**分开**。

## 4. 验收判据（属批，本轮逐条取证）

- **A1（通道）** P1–P3 成立：判定是一个**纯函数**，有单测覆盖（正例：含形态 JSON 的中间输出 ⇒ 被认定；反例：最终答复、缺 `summary` 的 JSON、`kind` 不是 `progress` 的 JSON ⇒ **不**被认定）。
- **A2（落账）** P4–P5 成立：一次派工里的一条进度通知 ⇒ 账本里**恰好一条** `progress.notified`；派发行数不变；预算不变；发往编排者的派发数不变。**去重**有专门用例（同一 `dispatch_id` ＋ `message_id` 反复被读到 ⇒ 只记一条）。
- **A3（可见）** P7 成立：快照里有 `progress` 键，条目含 role／dispatch_id／summary／created_at；`events` 里能读到那条事件；**既有键一个字没改**（既有断言不回归）。
- **A4（三类分开·回归）** 阻塞请求（`pause` intent）与正式交付（report）仍走既有通道；**本轮没有改** `schemas/work-loop-intent.schema.json`／`schemas/work-loop-report.schema.json`／`schemas/work-loop-envelope.schema.json`／`schemas/task-contract.schema.json`。
- **A5（形态送达·回归）** P6 成立：契约渲染出的文本里含形态串，且与代码常量逐字一致（有单测）。
- **A6（`R-FIX-104`）** `packages/maef-cli/tests/round-commands.test.ts` 的那条用例**确定性**通过：改动**真的**改动摘要；断言**没有**被放宽；**没有** `skip`／`todo`／`only`。
- **A7（套件与卫生）** 编排器套件**全绿**（基线 **353 过 / 1 跳过 / 18 文件**）；CLI 套件**全绿**（基线 **119 过 / 7 文件**）；类型检查（`pnpm exec tsc -b tsconfig.build.json`）退出码 0；写面**恰好**落在长清单第一节内、越界 **0**、禁区零变更、`AGENTS.md` 逐字复原、端口释放、**Git 写入 0**。
- **A8（自证）** Leo 交付正本里每个写面文件带**自己算的** sha256（`leo-selfcheck.mjs` 的输出）；Claire **自己算**（`claire-selfcheck.mjs`）并与 Leo 报的**逐字相同**（差异＝缺陷，如实报）。

**本轮验不了的（不许在报告里假装验了）**：

- **本轮运行期的效果**：本轮跑的是**轮前构建的 `dist`**（`packages/*/dist`）⇒ Leo 的新代码**不在**运行中的宿主里 ⇒ 「真角色发出的进度通知被记进事件表」的**运行期**证据**要等下一轮（run-43）观察**；本轮只能给**单测与代码**层面的证据。
- **人工验收**（若 Morgan 判定需要）**由负责人签**，助手与 Morgan 都不得代签。
- `R-FIX-103`（报告正文 ≤3000 的「正文」口径）、`R-FIX-96`（F-21 的口径是否扩到 `output_contract.document`／`common_rules`／报告正文）——**须负责人裁决**，本轮不碰。
- **F-19**（框架核验覆盖度）不在本组 ⇒ F-18 的那一项**不可交付**（L3 缺口，已登记）。
- 「没有别的缺陷」。

## 5. 停止条件（属批）

| 层级 | 条件 | 动作 |
|---|---|---|
| 轮内 | **L1 契约可修复**（报告／intent 被拒、命令逐字不符、哈希输出不可见） | **本轮内重新派发**，上限 3 次 |
| 轮内 | **L2 实现缺陷**（测试红、行为不符第四节判据） | **本轮内返工**（在写面内改），上限 3 次；改完重跑白名单命令 |
| 轮内 | 同一处返工 ≥ 3 次仍不通过，或结果未知 | 停：保留现场，如实写进 `open_items` |
| 结构 | **L3 结构性**（必须改 `schemas/work-loop-*` 三个 schema 或 `schemas/task-contract.schema.json`、必须碰 `packages/maef-runner/**`／`packages/maef-core/**`／`packages/maef-gui/**`／`packages/maef-adapter-opencode/**`、宿主缺陷、协议缺口、超派发预算、超墙钟） | **pause 或收口**：写清缺什么、需要谁决定 |
| 批次 | 需要扩权／改需求／加预算／放宽信封上限 | 停并等负责人决定 |

**本轮的 L3 触发点**：要改 `schemas/task-contract.schema.json`（例如把形态做成一个字段并升 0.3.0）⇒ **不许硬做**，`pause` 写清楚（须负责人裁决）；要动 `work-loop-intent`／`work-loop-report`／`work-loop-envelope` 三个 schema ⇒ **不许硬做**（那三个是运行中宿主的契约，改了会自伤）；派发数或整轮信封总量将要越过长清单第六节的纪律 ⇒ `pause` 写清用量与缺口。

## 6. 本轮明确不做

- 不改 `schemas/**`（**四个**都不改：`work-loop-intent`／`work-loop-report`／`work-loop-envelope`／`task-contract`）；不改 `policies/coding-team.json`。
- 不改 `packages/maef-runner/**`、`packages/maef-core/**`、`packages/maef-gui/**`、`packages/maef-adapter-opencode/**`、`plugins/**`；不改根 `package.json` 与锁文件、不升级依赖；不动 `examples/**` 与 `tests/integration/**`。
- 不改 `docs/**`（本轮材料由宿主写，角色只读）、`.sop/**`（含 `.sop/tasks.json`）。
- 不做 Git 写入、不发布、不部署、不访问生产；不注册桌面插件；不改 `~/.maef/panel-scope.json`。
- 不代签人工验收、不自签批准、不签发风险例外。
- **不许**用 `skip`／注释／放宽断言把红灯变绿；**不许**为了让观察好看去改实现或事实清单；**不许**顺手做第五节之外的事。
- 失败即停：保留现场、不重跑、不扩权。

## 7. 索引：本合同在轮次材料里的对应

| 合同小节 | 内容 | 轮次材料里的落点 |
|---|---|---|
| 第 1 节 | 需求原文 | 任务书「这一轮是什么」一节（引用，不抄全文） |
| 第 2 节 | 宿主已核实的事实 | 任务书「这一轮是什么」＋ 长清单「二、已核实的事实」 |
| 第 3 节 | 本轮交付边界 D1–D4 ＋ P1–P7 | 任务书「本轮要交的事」＋ 长清单「一、写面」「五、进度通知的机器可核对形态」 |
| 第 4 节 | 验收判据 A1–A8 ＋ 验不了的 | 任务书「验收判据」一节 ＋ 长清单「七、验收判据」 |
| 第 5 节 | 停止条件 | 长清单「八、停止条件」 |
| 第 6 节 | 本轮明确不做 | 长清单「十、本轮明确不做」 |

## 8. 轮次史

| 轮次 | 内容 | 结果 |
|---|---|---|
| run-42 | 本批第一轮（F-01 进度通知通道实现轮，`B1-S1-Y`） | **已跑完并经宿主侧独立复核**（2026-11-21，正本 `docs/reviews/2026-11-21-run-42-result.md`）：`run_id = run_6fbd351e9c7b490a92eac6b9a7532e9c`、`package_digest = 3c0c4f9127fc95fbf37bd5ddccc1a65488eb4723ab08086f928abf69b2ef3414`、端口 **57160/57260**（轮后已释放）、临时根 `maef-run-42`、尝试账本 `run-42-attempt.json`、批准记录 `docs/approvals/2026-11-21-run-42-owner-approval.json`（`self_signed = false`）；**四道门禁全过**（`validate-kit.py` 退出码 0／GATE3 PASS／GATE4 PASS）；退出码 **1**、run **`state = paused`**、`blocked_reason = stage_violation`（暂停 1，`pau_26dbb4aeeecc41f2ac76f5cd84897938`）——**不是超时、不是框架失控**；派发 **6**（23189／27993／7845／31661 rejected／16381／10784）＝整轮 **117853**（≤140000）、单封最大 **31661**（≤40000）；事件 **2812**／报告 **2**（Leo `delivered` 报告体 **2882**、Claire `needs_rework` 报告体 **2878**）／意图 **2**／**一次 L1 契约修复**（Claire 首报被拒后同会话修复重交并被接受，**未超上限 3 次**）。**A1／A3／A4／A5／A6／A7／A8 成立**（判定为纯函数、快照另起 `progress` 键且既有键未改、**四个 schema 零变更**、契约形态串与代码常量逐字一致、`R-FIX-104` 确定性修复并闭合、宿主轮末复算成立、三方摘要逐字相同）；**A2 的运行期效果本轮不可验**——宿主进程 08:38:51 启动时载入的是**轮前 `dist`**，新代码 08:46:54 才写进 `dist` ⇒ 账本 `progress.notified` ＝ **0** ⇒ **顺延到 run-43 观察**。写面变更 8＋新增 1 全在写面第 1–10 项内、越界 0、删除 0、Git 写入 0、`AGENTS.md` 逐字复原、端口释放；编排器 **373 过 / 1 跳过**、CLI **124 过**、`tsc -b` 退出码 0。**本轮未收口的原因是 stage 规则**（最新交付已被复核 ⇒ 不得再派监督者），**不是被审实现的缺陷**（Claire 复核正本明确写「被审实现未发现缺陷」）；`resume` 在生产路径被 `R-FIX-92` 挡住 ⇒ **只能新开一轮**。**新登记 `R-FIX-105`**（`tests/integration/**` 18 条红灯，根因＝夹具按旧契约作答，**引入变更早于 run-42** ⇒ 归 `B1-S1-AE`）／**`R-FIX-106`**（运行存活期间改写 `dist` 的竞态 ⇒ 下一轮把 `tsc -b` 移出角色白名单） |
| run-43（下一轮） | EB-W3 后段 · `B1-S1-Z`（F-06 上下文生命周期与可靠交接）**同时**观察 F-01 进度通知通道的**运行期**效果 | **待开**：写面＝编排器包 ＋ CLI 两个文件 ＋ 证据目录（**按角色分写面**，监督者与编排者只有证据目录）；判据＝**恰好一条** `progress.notified`、派发行数／预算／编排者调用数不变、快照 `progress` 键可见、重复读取**去重生效**；**新端口／新临时根 `maef-run-43`／新尝试账本／新批准记录／新 `package_digest`**；白名单**去掉 `tsc -b`**（`R-FIX-106`，改由宿主轮前构建） |
| run-44（收口轮） | F-21 收口轮（取复核 `outcome = approved`） | **待开**：口径按 `R-FIX-96` 的**保守上限**执行（未裁决前不擅自扩口径） |

（本节在轮次结束后由宿主追加，只写事实。）
