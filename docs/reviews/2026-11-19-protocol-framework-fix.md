# 协议框架修复复核（宿主侧，2026-11-19）

**范围**：`packages/maef-orchestrator/src/`（`contracts.ts` / `service.ts` / `protocol.ts`）——**协议层**，不属于 MAEF 三角色的应用实现面。
**触发**：`docs/reviews/2026-11-19-protocol-failure-attribution.md` 的归因结论——run-15…run-21 里只有 run-20 的死因不是协议问题；其余六轮宿主都拿到了「角色已经干完活」的证据，却因一次回答格式/字段搬运偏差被判整轮死刑。
**授权**：负责人 2026-11-19 的指示——框架层缺陷由宿主直接精准修复，不再经 MAEF 回合。
**改了什么**：4 处协议行为（归一化、补正轮、报告字段剥离、身份盖章）。**没改什么**：信封 schema 版本（仍 `"0.4.0"`）、`schemas/**`、`policies/coding-team.json`、`packages/maef-runner/**`、`packages/maef-adapter-opencode/**`、插件与 GUI。

---

## 一、为什么是框架层而不是材料层

| 事实 | 出处 |
|---|---|
| run-21 的任务书已达 **19987 / 20000 字符**（契约上限），仍死在「漏搬一个字段」上 | `build/three-role-live/run-21/tasks/task-input.md`；契约上限 `packages/maef-runner/src/lib/contract.ts:72` |
| 偏差的种类是**无界**的（run-15…run-21 六种不同偏差），靠「再加一句铁律」压制下一种偏差只会让材料线性膨胀 | `docs/reviews/2026-11-19-protocol-failure-attribution.md` §三 |
| 宿主对一次不合契约的回答只有 `pause`（无补正轮）⇒ **一次错 = 整轮死** | `packages/maef-orchestrator/src/service.ts`（修复前 `handleIntent`/`handleReport` 的失败分支一律 `pause`） |
| `pause` 之后不可 `resume`（`note` 不被消费 ⇒ `RUN_CONFLICT`）⇒ 只能起新材料新跑一轮 | `docs/plans/2026-11-19-project-continuation-mechanism.md` |

⇒ 材料路线**数学上不收敛**；不换框架，跑得再多次也只是换一种死法。

---

## 二、修复一：宿主回填真值（P0-1）

**位置**：`packages/maef-orchestrator/src/contracts.ts:292`（`normalizeReport`）、`:319`（`normalizeIntent`）、`packages/maef-orchestrator/src/service.ts:1467`（`normalizedIntent`）、`:1499`（`recordNormalization`）。

宿主知道、角色只能抄的事实，由宿主写回并**留痕**：

| 字段 | 谁的值 | 规则 |
|---|---|---|
| `run_id` | 宿主 | 永远纠正 |
| `task_ref`（intent） | 宿主 | 永远纠正 |
| `schema_version` | 契约 | 永远纠正（`const "0.1.0"`） |
| `dispatch_id`（report） | 宿主 | 永远纠正 |
| `session_id`（report） | 宿主 | **角色写了就纠正，没写就不补**（它本来就是可选字段） |
| `prior_reports`（intent） | 宿主 | **一个报告都没点名时**，按控制信封的 `required_reports` 补全 |

**留下的痕迹**：事件 `answer.normalized`，detail 含 `dropped`（被剥离的字段名）与 `changed`（每个被改字段的 `was` / `now`）。**宿主改的每一个字段都记在账本里，角色的判断一个字没动**（`outcome`、`summary`、`artifacts`、`findings`、`decision`、`instruction`、`reason` 从不被改写）。

**这一条直接封掉 run-21 的死法**：run-21 的 Morgan 其余字段全对，唯独漏 `prior_reports`；现在这种漏搬由宿主补全，不再整轮死刑。

---

## 三、修复二：补正轮（P0-2）

**位置**：`packages/maef-orchestrator/src/service.ts:1535`（`requestRepair`）、`:1607`（`repairNote`）、常量 `MAX_REPAIRS_PER_ROLE = 2`（`:96`）。

**触发条件（形态不合契约）**：回答不是 JSON 对象、类型不对、缺必填字段、带了契约之外的顶层字段（intent）、点名不完整（intent 少了宿主要求的报告）。

**动作**：
1. 宿主**结算旧派发**（`updateDispatch(status:"rejected")`）**再**准备补正派发——顺序反了会撞上唯一索引 `work_loop_one_open_dispatch_per_session`（`packages/maef-orchestrator/src/store.ts:105`），报 `SESSION_BUSY`。
2. 补正派发**发到同一个会话**（`targetSessionId` 不变），**用信封既有的 `note` 字段承载**（`schemas/work-loop-envelope.schema.json:112`，上限 2000 字符）——**不需要改信封 schema 版本**，因此**不与已批准未开工的 B1-S1-V（信封升 0.5.0）冲突**。
3. `note` 的内容固定四段：①「宿主：请只重新给出你的回答，不要重做已经完成的工作」；②宿主拒绝的原文；③本次回答要带的字段（值照抄）与禁抄清单（orchestrator 一侧还逐字列出 `required_reports` 的 id）；④「回答一个 JSON 对象，不要用 YAML」。**`note` 不含对角色的任何判断**（只讲形式）。
4. 补正轮**消耗一次派发预算**（`budget_cost = 1`）。
5. **每角色每轮最多 2 次补正**；第 3 次仍不合契约 ⇒ 按原样暂停（`invalid_intent` / `invalid_report`），**run 不会无限问下去**。

**留下的痕迹**：事件 `answer.repair_requested`，detail 含 `dispatch_id`（被拒的那次）、`repair_dispatch_id`（新派发）、`role`、`attempt`（1 或 2）、`reason`、`detail`、`dropped`。

**边界（重要）**：补正轮**只处理形态**。以下五类**语义/权限类拒绝一条都没改，仍然直接暂停**（fail-closed）：

| 类别 | 暂停原因 | 位置 |
|---|---|---|
| 冒充角色（报告的 `role` 与会话角色不符） | `invalid_report` | `service.ts:1740`（`handleReport`） |
| 超范围（文件/命令/网络越出授权） | `policy_violation` | `service.ts:1373` 附近 |
| 引用过期（点了别的 run 的报告或不存在的报告） | `stale_reference` | `service.ts:1382` 附近 |
| 阶段错误（Builder 未交付就派 Guardian 等） | `stage_violation` | `service.ts:1388` 附近 |
| 收口不完整（没有 Guardian 的复核） | `closure_incomplete` | 未改 |

**顺序也改了**：语义类闸门（范围/过期/阶段）**先于**形态类检查跑。理由：一份越了范围的决策不该先被拿去「修好」。

---

## 四、修复三：报告的契约外字段（P0-3）

**位置**：`packages/maef-orchestrator/src/contracts.ts:151`（`dropUnknownFields`）、`:118`（`parseReport`）、`:102`（`parseIntent`）。

| 答案 | 契约之外的顶层字段 | 为什么 |
|---|---|---|
| **report** | **剥离并记事件**（`answer.normalized` 的 `dropped`） | 角色把信封的字段抄进报告（run-19 的 `task_ref`）是**形式滑误**，不是越权；剥离后剩下的是角色真正的判断 |
| **intent** | **不剥离**（整条决策判为不合契约 ⇒ 走补正轮） | intent 是**决策**：里面多出来的字段可能是「冒充人类批准」（run-21 之前 run-16 那类的自造权威）。**决策不许被悄悄裁剪**，只能被拒收后重来 |

**严格性没有放宽**：intent 里的契约外字段**永远不会被静默接受**——它要么让宿主问第二次，要么（两次不改）让运行暂停。

---

## 五、修复四：身份盖章（P0-4）

`session_id` 由宿主盖章：**角色写错就纠正，角色不写就不补**（它可选）。`run_id` / `task_ref` / `dispatch_id` / `schema_version` 同理。**被改的每一个字段都在 `answer.normalized` 事件里留 `was` / `now`。**

---

## 六、闸门结果（宿主侧真实退出码）

| 命令 | 结果 |
|---|---|
| `pnpm exec tsc --noEmit -p packages/maef-orchestrator/tsconfig.json` | **0** |
| `pnpm exec vitest run packages/maef-orchestrator/tests` | **275 项通过 / 1 跳过 / 0 失败**（16 个文件） |
| `pnpm exec vitest run packages/maef-orchestrator/tests packages/maef-cli/tests packages/maef-gui/tests packages/maef-runner/tests tests/integration` | **652 项通过 / 1 跳过**（48 个文件） |
| `pnpm exec vitest run`（仓库根） | **1253 项通过 / 1 跳过**（75 个文件） |
| `pnpm run typecheck`（`tsc -b tsconfig.build.json --force`） | **0** |
| `npm --prefix plugins/maef-desktop-panel run typecheck` | **0** |
| `python scripts/validate-kit.py` | **0**（`negative_mutations_rejected: 118`、`task_cards: 27`、`required_acs: 17`、`dependencies: acyclic`） |
| `pnpm exec eslint`（本轮改动的 6 个文件） | **0** |

**既有缺陷如实登记（非本轮引入，未修）**：`packages/maef-runner/src/run.ts:208` 与 `:453` 两个未用参数、`packages/maef-orchestrator/tests/progress.test.ts:37` 一个 `any` ⇒ 仓库根 `pnpm run lint` 退出码 1（修复前就是 1）。

**新测试**：`packages/maef-orchestrator/tests/repair-round.test.ts`（4 项）：
1. 「asks the role for its answer again and goes on when the second answer is right」——补正轮生效，运行走到 `completed`；被拒的那次派发状态是 `rejected`（一个会话不会有两个开着的派发）。
2. 「writes the reports it asked for into a decision that names none」——决策没点名报告时宿主补全，`answer.normalized` 里 `prior_reports` 的 `was=[]` / `now=[rpt_…]`。
3. 「drops the fields a report carries beyond its contract and records them」——报告里的 `task_ref` 被剥离并记录 `dropped: ["task_ref"]`。
4. 「does not repair a decision that leaves the granted scope」——超范围**不走**补正轮，直接 `policy_violation` 暂停。

**既有测试的期望已按新契约更新**（不是放宽断言，是改成了新事实）：
- `packages/maef-orchestrator/tests/workflow.test.ts`「asks for a decision that signs for a human again and pauses when it does not change」：断言两次补正（`answer.repair_requested` 两条）、派发 5 次、第 3 次仍不合契约 ⇒ `invalid_intent` 暂停。
- `packages/maef-orchestrator/src/fakes/scripts.ts`：`illegalIntentScript` / `staleCitationScript` 的错误回答各重复 3 次（模拟「角色不改」），新增 `repairableScript`（Builder 少写 `summary` 被问一次、Orchestrator 不点名报告被宿主补全 ⇒ 运行走完并 `completed`）。

---

## 七、本修复**没有**解决的事（如实登记）

| 编号 | 开口 | 状态 |
|---|---|---|
| A | **补正轮的 `note` 是中文固定模板**，真实模型是否照办（「只重新给回答，不要重做工作」）**未在真实会话里验证过** | **run-22 实证结论（2026-11-19）：仍未验证。** run-22 全程零补正轮（账本中无任何 `answer.repair_requested` 事件，无 `rejected` 派发，26 个 step 全 ok），因此中文 `note` 模板**没有在真实会话里被执行过一次**。开口 A 保持开启 |
| B | 补正轮每角色上限 2 次 ⇒ **一个角色连续 3 次不合契约仍然整轮死**（只是死得更晚、且有 2 次机会） | 设计取舍，已记录 |
| C | `session_id` 由宿主盖章 ⇒ 角色的报告里**不再能看出它自己的会话 id**（可写可不写） | 设计取舍，已记录 |
| D | 补正派发的 `note` 让同一个会话再答一次 ⇒ **真实运行时的会话边界**（一轮消息是否被当作新回合）由适配器决定 | **run-22 实证结论（2026-11-19）：未被检验。** run-22 没有发生任何补正派发，「同会话再答一次」这条路径在真实运行时里**一次也没有被走过**；`updateDispatch(status:"rejected")` → `prepareDispatch` 的结算顺序在 run-22 也没有被真实触发过（该顺序只由单元测试 `packages/maef-orchestrator/tests/repair-round.test.ts` 覆盖）。开口 D 保持开启 |
| E | D-20 宿主侧（会话卡的消息条数/最近更新）、`resume` 半成品、`extractJsonObject` 只认 `{`…`}` | 登记在 `build/three-role-live/run-22/plan/run-22-execution-plan.md` §十，**不在本修复范围** |
| F | 真实 Desktop 目视（判据 §10.2 的 20 条） | 只能由负责人做；助手与角色**不得自称闭合** |

---

## 八、复核方式与边界

- 本文档只陈述**已跑过的**命令与**已读过的**源码；没有跑过的、没有看过的，一律列在第七节。
- 本修复**没有**动 `schemas/**`、`policies/coding-team.json`、信封 schema 版本、GUI、插件、CLI 的对外行为；`packages/maef-cli/tests`、`packages/maef-gui/tests`、`packages/maef-runner/tests`、`tests/integration` 全绿，说明对外契约未破。
- **本修复不能证明「没有别的缺陷」**：它只证明列出的这些闸门在 2026-11-19 是绿的，以及真实一轮（run-22）是否闭环。
