# B1-S1-Z 批合同：F-06 上下文生命周期与可靠交接（run-43 · EB-W3 后段）

任务卡：**`B1-S1-Z`**（F-06 上下文压缩、换模型与会话结束前后的可靠交接 · **最小面：检查点对象 ＋ 新接手者核对后再继续**）。需求组：**`RG-2026-11-20-DW`**。执行批次：**EB-W3 后段**。轮次：**run-43**。日期：2026-11-21。

本批合同由**宿主（需求／规格／证据协作方）**写，**角色只读**。合同里的**需求原文、边界、形状与判据**是**属批**的：角色可以在**写面内**选择实现方式，但**不许改动合同里的字段名、触发点集合、事件 kind、键名与判据**；认为合同错了 ⇒ `pause` 写清楚，**不许硬做**。

---

## 1. 需求原文（F-06，负责人原话，不改写）

> 「重要状态及时存储，不只留聊天；压缩、换模型、会话结束或故障前后，重新提供规则、任务、代码版本、交付、已做/未做、阻塞和未知动作；新接手者核对后再继续。」

需求池（`docs/requirements/MAEF-followup-backlog.md` F-06 行）：

> **F-06**｜高｜上下文压缩、换模型与新会话交接｜长任务不靠聊天记忆硬撑｜自举后第一批，**先做小范围检查点**。

**本轮的切分（宿主定，Morgan 在第一条派工指令里复述并留痕）**：F-06 的**最小面＝「检查点对象 ＋ 新接手者核对后再继续」**。本轮**只交数据面**：检查点是什么、什么时候产生、落在哪里、怎么被重新提供、怎么被核对。**「压缩」这一触发点在运行期不可观察**（宿主拿不到运行时的事件），本轮**只接受显式声明**（见 Q3），**不许推断、不许猜**。

**本轮不承担**：F-01 的**运行期观察**（顺带做，见第 4 节的 O1–O5）之外，不承担 F-03 的 `resume` 执行路径（`R-FIX-92` 生产必拒 ⇒ L3）。

---

## 2. 宿主已核实的事实（角色可自己复核）

- **编排器账本**（`packages/maef-orchestrator/src/store.ts`）已有表：`work_loop_meta`／`work_loop_runs`／`work_loop_sessions`／`work_loop_dispatches`／`work_loop_reports`／`work_loop_intents`／`work_loop_pauses`／`work_loop_events`／`work_loop_bindings`／`work_loop_role_views`／`work_loop_fact_views`；**没有**任何「检查点」表 ⇒ 本轮要新建。
- **事件表** `work_loop_events` 的 kind 是自由文本（既有：`run.started`／`dispatch.prepared`／`dispatch.claimed`／`dispatch.sent`／`dispatch.updated`／`dispatch.waiting`／`intent.accepted`／`report.accepted`／`answer.repair_requested`／`run.paused`／`progress.notified`）⇒ 本轮新增事件 kind **`checkpoint.written`**（与 `progress.notified` 同一层）。
- **F-01 的进度通知通道已在 run-42 落盘并经宿主侧独立复核**（正本 `docs/reviews/2026-11-21-run-42-result.md`）：`packages/maef-orchestrator/src/attribution.ts` 有 `progressNotificationsOf()`（纯函数）；`packages/maef-orchestrator/src/service.ts` 有 `recordProgressNotifications()`（**恰好一条** `progress.notified`、按 `dispatch_id`＋`message_id` 去重、**不**新建派发／**不**占预算／**不**调编排者）；`packages/maef-cli/src/work-loop-commands.ts` 的快照有 `progress` 键。**run-42 轮末宿主已重建 `dist`** ⇒ **本轮运行期加载的就是这段新代码** ⇒ F-01 的**运行期效果在本轮可观察**（O1–O5）。
- **类型检查可以不写 `dist`**：`pnpm exec tsc -p packages/maef-orchestrator/tsconfig.json --noEmit` 与 `pnpm exec tsc -p packages/maef-cli/tsconfig.json --noEmit` 都是**类型检查但不发 emit**（宿主实测退出码 0，且 `dist/.tsbuildinfo` 的 mtime 不变）⇒ 本轮白名单**不含** `tsc -b`（`R-FIX-106`：运行存活期间改写 `dist` 是竞态面）。
- **`packages/maef-runner/src/resume.ts` 的 `resumeRound()` 需要负责人原话**（无话即拒，`SAFETY_CODES.resume_no_note`），而生产路径上的 `resume` 被 `R-FIX-92` 挡住 ⇒ **本轮不实现 resume**，交接是**数据**，不是**执行**。

---

## 3. 本轮交付边界（属批）

| # | 交付 | 落点（**只有 Leo 可写**） | 说明 |
|---|---|---|---|
| **D1** | **检查点对象 ＋ 构造（纯函数）** | `packages/maef-orchestrator/src/checkpoint.ts`（**新建**） | 对象的字段、必填校验、自身摘要（Q1／Q2） |
| **D2** | **触发点判定（纯函数）** | 同上 | 四个触发点、最多一个、歧义 fail-closed（Q3） |
| **D3** | **落账 ＋ 可见** | `packages/maef-orchestrator/src/store.ts`、`packages/maef-orchestrator/src/service.ts`、`packages/maef-orchestrator/src/types.ts`、`packages/maef-orchestrator/src/index.ts` | 新表 ＋ 事件 `checkpoint.written`（Q4／Q5）；快照 `checkpoints` 键在 CLI 侧 |
| **D4** | **交接包 ＋ 核对清单（纯函数）** | `packages/maef-orchestrator/src/checkpoint.ts` | 「规则／任务／代码版本／交付／已做／未做／阻塞／未知动作」八项 ＋ 逐项核对清单（Q6） |
| **D5** | **核对记录 ＋ 判定（纯函数）** | 同上 ＋ `packages/maef-orchestrator/src/attribution.ts`（**只在需要**读中间输出时改） | 识别角色写出的 `handoff_ack`，判定「全部核对完」（Q7） |
| **D6** | **断言** | `packages/maef-orchestrator/tests/checkpoint.test.ts`（**新建**）、`packages/maef-cli/tests/progress-snapshot.test.ts` | 本轮单测**新文件**，不与别的需求的用例共用 fixture 或 test case |
| **D7** | **快照可见** | `packages/maef-cli/src/work-loop-commands.ts` | 快照**另起** `checkpoints` 键（**新增键**，既有键一个字不改） |

### 形状约定（属批，本轮不得改）

- **Q1（检查点对象）** 一个**检查点**是一个 JSON 对象，字段**逐字**如下（多一个少一个都算不合形态，但**不许**改字段名）：

  `checkpoint_id`、`run_id`、`dispatch_id`（可为 `null`）、`role`、`created_at`、`trigger`、`task_ref`、`rules_digest`、`code_version`、`done`（字符串数组）、`open`（字符串数组）、`blocked`（字符串或 `null`）、`unknown`（字符串数组）、`artifacts`（对象数组，每项 `path` ＋ `sha256`）、`digest`（**对象自身的摘要**，对**除 `digest` 以外**的字段按固定顺序算）。

- **Q2（必填 fail-closed）** `run_id`／`role`／`trigger`／`task_ref`／`rules_digest`／`code_version` **缺一即拒绝构造**（返回失败，**不**写事件、**不**猜默认值）；`done`／`open`／`unknown`／`artifacts` **必须是数组**（可为空数组，**空数组合法**）；`artifacts` 的每一项**必须**有 `path` ＋ 64 位十六进制 `sha256`。
- **Q3（触发点）** 触发点**只有四个**，逐字为 `compaction`／`model_switch`／`session_end`／`fault`。判定是**纯函数**：输入是四个布尔观察（`compaction_declared`／`model_switched`／`session_ended`／`faulted`），输出**至多一个**触发点；**一个都没有** ⇒ 无触发点（**不写检查点**）；**多于一个** ⇒ **歧义，fail-closed**（**不写检查点**，返回失败并写明歧义）。`compaction` **只**由**显式声明**进入（角色在**进度通知**里写了 `checkpoint` 字段 ⇒ 视为声明了压缩）；**不许**从任何别的信号推断压缩。
- **Q4（落账）** 每个被认定的检查点 ⇒ 账本里**恰好一条**记录（新表 `work_loop_checkpoints`）**和恰好一条**事件（kind 逐字 `checkpoint.written`，detail 含 `checkpoint_id`／`run_id`／`dispatch_id`／`role`／`trigger`／`digest`）。同一条检查点（同 `checkpoint_id`）**只记一次**（去重）。
- **Q5（不花钱）** 记一个检查点**不新建派发**、**不占预算**、**不产生发往编排者的派发**。
- **Q6（交接包）** 一个**交接包**（纯函数 `handoffPackOf(checkpoint)`）是一个 JSON 对象，含八项：`rules_digest`、`task_ref`、`code_version`、`delivered`（交付物数组，来自 `artifacts`）、`done`、`open`、`blocked`、`unknown`，**外加** `checklist`：**数组**，每项 `{id, question, source}`（`id` 逐字 `h1`…`h8`，`question` 非空文本，`source` 指回上面八项之一的名字）。**八项一个都不能少**；`checklist` 的项数**必须**与八项相等（一项一项）。
- **Q7（核对记录）** 角色写出的**核对记录**是一个 JSON 对象，`"kind"` 逐字等于 `handoff_ack`，`"checkpoint_id"` 指向被核对的检查点，`"item_id"` 逐字等于清单里的 `id`，`"ok"` 是布尔。宿主识别它（纯函数）⇒ 每条认定**恰好一条**事件 `handoff.acknowledged`（同 `checkpoint_id` ＋ `item_id` **只记一次**）。**全部核对完**的判定是纯函数：清单里的每一项都有一条 `ok = true` 的核对记录 ⇒ 已核对完；缺任何一项 ⇒ 未核对完（**不猜、不替角色判**）。
- **Q8（可见）** 快照里**另起** `checkpoints` 键（数组，每项含 `checkpoint_id`／`role`／`trigger`／`digest`／`created_at`）；`events` 里能读到 `checkpoint.written` 与 `handoff.acknowledged`；**既有键一个字不改**。

---

## 4. 验收判据（属批，本轮逐条取证）

### F-06（本轮交付）

- **B1（对象 ＋ 纯函数）** Q1／Q2 成立：`checkpoint.ts` 里有构造检查点的**纯函数**（不读文件、不看运行状态、不调模型、不改写入参），有单测覆盖**正例**（字段齐全 ⇒ 构造成功且 `digest` 稳定）与**反例**（缺必填／`artifacts` 少 `sha256`／数组位置给了字符串 ⇒ **拒绝构造**）。
- **B2（触发点）** Q3 成立：纯函数判定，四个触发点各有**正例**；**歧义**（两个观察同时为真）⇒ **拒绝**（fail-closed）；**无观察** ⇒ 无触发点。
- **B3（落账 ＋ 不花钱）** Q4／Q5 成立：一次触发 ⇒ 账本里**恰好一条**检查点记录 ＋ **恰好一条** `checkpoint.written` 事件；派发行数不变、预算不变、发往编排者的派发数不变；**去重**有专门用例。
- **B4（交接包）** Q6 成立：纯函数产出**八项齐全** ＋ **八条**核对清单；每条 `question` 非空、`source` 指回八项之一。
- **B5（核对记录）** Q7 成立：纯函数识别 `handoff_ack`；每条认定**恰好一条** `handoff.acknowledged` 事件（去重）；「全部核对完」的判定有正例（八项齐）＋ 反例（缺一项 ⇒ 未核对完）。
- **B6（可见）** Q8 成立：快照有 `checkpoints` 键；`events` 里能读到那两类事件；**既有键一个字没改**（既有断言不回归）。
- **B7（套件与卫生）** 编排器套件**全绿**（基线 **19 文件 / 373 过 / 1 跳过**）；CLI 套件**全绿**（基线 **7 文件 / 124 过**）；**类型检查**退出码 0（**`--noEmit` 形态，不许写 `dist`**）；写面**恰好**落在长清单第一节内、越界 **0**、禁区零变更、`AGENTS.md` 逐字复原、端口释放、**Git 写入 0**。
- **B8（自证）** Leo 交付正本里每个写面文件带**自己算的** sha256（`leo-selfcheck.mjs` 的输出）；Claire **自己算**（`claire-selfcheck.mjs`）并与 Leo 报的**逐字相同**（差异＝缺陷，如实报）。

### F-01 运行期观察（本轮顺带做，**只观察，不许改 F-01 的实现**）

- **O1** 账本里 `progress.notified` 事件 **≥ 1 条**（每条通知**恰好一条**事件）。
- **O2** 记进度通知**没有**新建派发（`work_loop_dispatches` 行数不因它增加）。
- **O3** 记进度通知**没有**占预算（`budget_consumed` 不因它增加）。
- **O4** 记进度通知**没有**产生发往编排者的派发（发往 `orchestrator` 的派发数不变）。
- **O5** 快照的 `progress` 键**可见**（`role`／`dispatch_id`／`summary`／`created_at` 齐全）；同一 `dispatch_id` ＋ `message_id` **只记一次**（去重生效）。

**怎么才能观察得到（属批）**：进度通知必须由**角色在一次派工里发出**——它的形态是「一次派工期间**不是最终答复**的那条输出里含一个 JSON 对象，`kind` 逐字 `progress`、`summary` 非空」。⇒ **Leo 在本轮的第一条消息里就要写一行这样的 JSON**（例如 `{"kind":"progress","summary":"开工：先读长清单与写面"}`），**再继续干活**。Claire 同理（可以写一条）。

### 本轮验不了的（**不许在报告里假装验了**）

- **F-06 的运行期效果**：本轮跑的宿主进程在**开跑前**就载入了 `dist`，而 Leo 的 F-06 代码是**轮内**写的 ⇒ **运行期里没有这段代码** ⇒ B1–B6 本轮只能给**代码与单测**层面的证据；**运行期效果要等下一轮（run-44）观察**。
- **人工验收**（若 Morgan 判定需要）**由负责人签**，助手与 Morgan 都不得代签。
- `R-FIX-103`（报告正文 ≤3000 的「正文」口径）、`R-FIX-96`（F-21 的口径范围）——**须负责人裁决**，本轮不碰。
- **F-19**（框架核验覆盖度）不在本组 ⇒ F-18 的那一项**不可交付**（L3 缺口，已登记）。
- 「没有别的缺陷」。

---

## 5. 停止条件（属批）

| 层级 | 条件 | 动作 |
|---|---|---|
| 轮内 | **L1 契约可修复**（报告／intent 被拒、命令逐字不符、哈希输出不可见） | **本轮内重新派发**，上限 3 次 |
| 轮内 | **L2 实现缺陷**（测试红、行为不符第四节判据） | **本轮内在写面内返工**，上限 3 次；改完重跑白名单命令 |
| 轮内 | 同一处返工 ≥ 3 次仍不通过，或结果未知 | 停：保留现场，如实写进 `open_items` |
| 结构 | **L3 结构性**（必须改任何 `schemas/**`、必须碰 `packages/maef-runner/**`／`maef-core`／`maef-gui`／`maef-adapter-opencode`／`plugins/**`、宿主缺陷、协议缺口、超派发预算、超墙钟、**要实现 `resume` 执行路径**） | **pause 或收口**：写清缺什么、需要谁决定 |
| 批次 | 需要扩权／改需求／加预算／放宽信封上限 | 停并等负责人决定 |

**本轮的 L3 触发点**：要把检查点做成 `schemas/task-contract.schema.json` 的字段并升 0.3.0 ⇒ **不许硬做**（须负责人裁决）；要动 `work-loop-intent`／`work-loop-report`／`work-loop-envelope` 三个 schema ⇒ **不许硬做**（那三个是运行中宿主的契约，改了会自伤）；要让「未核对完就不许收口」成为**框架硬闸门** ⇒ 本轮**只交判定函数与事件**，**硬闸门留到下一轮**（避免自伤），写进 `open_items`；派发数或整轮信封总量将要越过长清单第七节的纪律 ⇒ `pause` 写清用量与缺口。

---

## 6. 本轮明确不做

- 不改 `schemas/**`（**四个**都不改）；不改 `policies/coding-team.json`；不改 `docs/facts.json`；不改 `.sop/**`、不改 `docs/**`（本轮材料由宿主写，角色只读）。
- 不改 `packages/maef-runner/**`、`packages/maef-core/**`、`packages/maef-gui/**`、`packages/maef-adapter-opencode/**`、`plugins/**`；`packages/maef-cli/**` 只有长清单写面里的两个文件可写。
- 不改根 `package.json` 与锁文件、不升级依赖、不动 `examples/**` 与 `tests/integration/**`（**`tests/integration/**` 的 18 条红灯是 `R-FIX-105`，归 `B1-S1-AE`，本轮不碰**）。
- **不许**写 `dist`（白名单里没有 `tsc -b`；类型检查用 `--noEmit`）。
- 不做 Git 写入、不发布、不部署、不访问生产；不注册桌面插件；不改 `~/.maef/panel-scope.json`。
- 不代签人工验收、不自签批准、不签发风险例外。
- **不许**用 `skip`／注释／放宽断言把红灯变绿；**不许**为了让观察好看去改实现或事实清单；**不许**顺手做第五节之外的事。
- 失败即停：保留现场、不重跑、不扩权。

---

## 7. 索引：本合同在轮次材料里的对应

| 合同小节 | 内容 | 轮次材料里的落点 |
|---|---|---|
| 第 1 节 | 需求原文与本轮切分 | 任务书「这一轮是什么」一节（引用，不抄全文） |
| 第 2 节 | 宿主已核实的事实 | 任务书「这一轮是什么」＋ 长清单「二、已核实的事实」 |
| 第 3 节 | D1–D7 ＋ Q1–Q8 | 任务书「本轮要交的事」＋ 长清单「一、写面」「五、检查点的机器可核对形态」 |
| 第 4 节 | B1–B8 ＋ O1–O5 ＋ 验不了的 | 任务书「验收判据」一节 ＋ 长清单「七、验收判据」 |
| 第 5 节 | 停止条件 | 长清单「九、停止条件」 |
| 第 6 节 | 本轮明确不做 | 长清单「十、本轮明确不做」 |

---

## 8. 轮次史（本卡的每一轮）

### run-43（2026-11-21）——**四道门禁全过；轮以 `incomplete_stream` 暂停；根因＝环境/额度类**

| 项 | 值 |
|---|---|
| `run_id` | `run_bcf9ac80919f43e9bbf931bee63cbf80` |
| `package_digest` | `8c762baa56725886b8e00533b253d70b98b698cae66e2fc183abf2d069432d62` |
| 端口 / 临时根 / 尝试账本 | **57170 / 57270**（轮后已释放）／`maef-run-43`／`run-43-attempt.json` |
| 批准记录 | `docs/approvals/2026-11-21-run-43-owner-approval.json`（`self_signed = false`） |
| 门禁 | `validate-kit.py` 退出码 0／`work-loop plan` `ok: true`／**GATE3 PASS**／**GATE4 PASS** |
| 运行 | **01:36:12.310Z → 01:58:56.567Z**（约 **22 分 44 秒**）；退出码 **1**；`state = paused`；`blocked_reason = incomplete_stream`；暂停 1（`pau_1884204857384cf7a65f7e9e20847579`）；预算 **12 / 2 consumed** |
| 账本 | 派发 **2**（23018／28965）＝**51983**；事件 **1494**；意图 **1**；**报告 0**；会话 3（**Guardian 从未出场**）；**`progress.notified` ＝ 0** |
| 写面 | 变更 **6** ＋ 新增 **2**，全在长清单第 1–9 项内；**越界 0**；**删除 0**；**Git 写入 0**；`AGENTS.md` 逐字复原；端口释放 |
| 宿主复算 | 编排器 **20 文件 / 399 过 / 1 跳过**；CLI **7 文件 / 129 过**；两个 `--noEmit` 退出码 **0** |
| 正本 | `docs/reviews/2026-11-21-run-43-result.md`；台账 `.sop/docs/risk.md` 第二十八次追加（`R-FIX-107`／`R-FIX-108`） |

**本轮成立的**：**B1–B6**（代码与单测层面）＝检查点对象 ＋ 四触发点判定（至多一个、歧义 fail-closed）＋ 落账去重 ＋ `checkpoint.written` ＋ 交接包八项 ＋ 清单 `h1`–`h8` ＋ `handoff_ack` 判定 ＋ 快照 `checkpoints` 键；**B7**（套件与卫生）。

**本轮未成立的**：**B8 的后半**（报告未提交 ⇒ Leo 的正本**未经 Claire 复核**）；**F-06 的运行期效果**（宿主进程开跑前已载入 `dist`）；**O1–O5**（`progress.notified` ＝ 0；原因是 Leo 的第一条消息没有按第 4 节写 `{"kind":"progress","summary":"…"}`）；**整卡收口**。

**根因（宿主逐行取证隔离实例日志）**：`2026-11-21T01:58:50.932Z level=ERROR message="Failed to drain Session" cause="AI.Error: 已达到 Token Plan 用量上限：请升级 Token Plan 套餐或购买积分补充用量。 (2056)"` ⇒ **GO 套餐的额度触顶**，Leo 的会话在交报告前被上游打死 ⇒ 框架 **fail-closed** 记 `incomplete_stream` 并暂停（**没有**伪造报告、**没有**替角色补结论、**没有**把 run 留在 `active`）⇒ **失败定性＝环境/额度类，不是实现缺陷** ⇒ **`R-FIX-107`**。**日志原文是「用量上限」；早前的口头记录写成「并发上限」——两者的处置不同，已登记 `R-FIX-108` 并以日志原文为准。**

**轮后处置**：按负责人 2026-11-21 指示，MAEF 的 provider 切到 **MiniMax Token Plan - START**（模型不变 `MiniMax-M2.7-highspeed`，凭据改走 `MINIMAX_API_KEY_STARTER`）；配套代码改动在 `packages/maef-adapter-opencode/src/provider-route.ts`（**轮外**，不在 run-43 写面内），宿主复跑**适配器 141 过**、`tsc` 退出码 0、`tsc -b` 退出码 0（`dist/` 已 gitignore ⇒ Git 写入 0）。

### run-44（待开）——F-21 收口轮 ＋ F-06 运行期观察 ＋ F-01 运行期观察补做

**新标识／新端口／新临时根 `maef-run-44`／新尝试账本／新批准记录／新 `package_digest`**；provider ＝ `minimax-cn-coding-plan` / `MINIMAX_API_KEY_STARTER` / `MiniMax-M2.7-highspeed`；白名单继续用 `--noEmit`、**不含** `tsc -b`（`R-FIX-106`）；**Leo 的第一条消息必须写** `{"kind":"progress","summary":"…"}`（否则 O1–O5 再次不成立）；本轮要取 **Claire 的独立复核**（`outcome = approved`）与 **F-06 的运行期观察**；「未核对完就不许收口」的框架硬闸门**留到下一轮**（本轮只交判定函数与事件）。
