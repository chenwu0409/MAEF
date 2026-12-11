# MAEF 协议失败归因（run-15…run-21）

- 日期：2026-11-19
- 性质：**宿主侧只读归因**。本文件不改产品、插件、测试或 schema 代码；结论与修复清单供负责人裁决。
- 证据来源：各轮 `build/three-role-live/run-NN/run/work-loop.db`（`work_loop_pauses` / `work_loop_dispatches` / `work_loop_intents` / `work_loop_reports`）、各轮任务书、隔离实例 `opencode.db` 的角色原话、宿主源码。

---

## 0. 一句话结论

**六轮里只有一轮（run-20）不是协议问题；其余五轮的失败，宿主都拿到了「角色已经干完活」的证据，但一次「回答格式/字段搬运」的偏差被判成整轮死刑。**

- **框架层（宿主协议定义）是主因**：宿主把角色回答的**真值搬运**与**格式偏差**都设计成了「一次错＝整轮暂停」，且**没有任何补正路径**。
- **派发要求层（任务书）**是次因且**已经到头**：run-21 的任务书已达 19987 字符（契约上限 20000），仍然死在「漏搬一个字段」上。
- **角色不照做**只出现在 3 轮，且**从来不是独立的死因**：它们之所以致命，完全是因为框架没有补正机制。

> 按负责人 2026-11-19 的分界：**这是框架问题 ⇒ 由宿主直接精准修复，不再经 MAEF 绕圈。**

---

## 1. 判定口径

| 层 | 定义 | 判据 |
| --- | --- | --- |
| **框架层** | 宿主协议/契约/校验/状态机的定义 | 角色在**已收到全部必要信息**的前提下，仍因协议本身的形状或处置方式而整轮失败 |
| **派发要求层** | 本轮任务书/answer-format 等下发材料 | 材料**没把要求说死**（真值不可得、字段类型/来源缺失、禁抄清单缺失），角色按材料做也会错 |
| **角色不照做** | 角色未按**已明确写死**的要求作答 | 材料已逐字给出正确形状/字段/来源，角色仍写错 |
| **宿主/网络** | 宿主与实例之间的通道 | 与协议无关的传输故障 |

---

## 2. 逐轮死因（全部有宿主原话）

| 轮次 | 宿主原话（pause evidence） | 事实 | 归因 |
| --- | --- | --- | --- |
| **run-15** | `the report names the session leo-builder-run-15 instead of ses_maef_fc763e5f2e86faecdbb483c3` | 任务书骨架**要求**填 `session_id`（`run-15/tasks/task-input.md:154`：`"session_id": "<Leo 自己的 session id>"`），但该真值**信封里根本没有**；schema 里它是**可选**的（`schemas/work-loop-report.schema.json:25-28`），宿主却按「填错即致命」处理（`contracts.ts:184`） | **框架**（要求角色写真值 + 致命）＋ **派发要求**（骨架要求了不可得的真值） |
| **run-16** | `the intent names the run run-16 instead of run_a37e2fa3e907489a90fc9bee6f90342c` | 任务书写的是占位 `"run_id": "<本轮的 run_id>"`（`run-16/tasks/task-input.md:166`）；**真值在控制信封最外层**，但信封没有任何「这些字段要回填」的映射说明 | **框架**（无回答模板/真值搬运无指引）＋ **派发要求**（占位不可判读） |
| **run-17** | `the body is not a JSON object` | Leo 把报告写成 **YAML**。宿主取回答的办法是 `extractJsonObject`（`contracts.ts:70-82`）：第一个 `{` 到最后一个 `}` 截段再 `JSON.parse`；**YAML 无花括号 ⇒ 必败**。材料这一轮**漏了**「只接受一个 JSON 对象」那句（run-18 材料 `:43` 自述为证） | **框架**（解析不容忍）＋ **派发要求**（漏句） |
| **run-18** | `$.schema_version expected the constant "0.1.0"; $.findings[0] expected string; … $.findings[4] expected string` | 材料已给出逐字示例（`run-18/tasks/task-input.md:194` 等，含 `"schema_version": "0.1.0"`、`findings` 为字符串数组），Leo 仍写 `"1.0.0"` 并把 `findings` 写成对象数组 | **角色不照做**；致命点是**框架**（`contracts.ts:95-104` 一次性判死，无补正） |
| **run-19** | `$.task_ref the property is not part of the contract` | 派工信封顶层带 `task_ref`（`service.ts:1485-1500` 构造），Leo 照抄进报告；报告 schema `additionalProperties:false` ⇒ 整份被拒。材料只说了「报告里有哪些字段」，**没说「信封哪些字段绝不许抄」** | **框架**（误抄一个字段即死刑）＋ **派发要求**（无禁抄清单） |
| **run-20** | `dispatch.unknown` / `reason: send_failed`；实例 `session_message` **0 行** | 宿主用**同一真实契约信封**（run-20 账本 dump 的 34514 字符）手动探针 `POST /api/session/{id}/prompt` ⇒ **200 / 53ms**。实例、provider、payload 均正常 | **宿主↔实例瞬时网络故障**（非协议、非材料） |
| **run-21** | `the decision names no report of the work that came before; the decision does not name the report rpt_c9301fe3a2794a35a0a7079690d55ab5 that the host asked for` | **Leo 的报告被接受**（`report.accepted`，`outcome=delivered`，`rpt_c9301fe3…`，证据 `build/three-role-live/run-21/evidence/leo-self-check.md` 22599 字节）。Morgan 的第二次 intent **其余字段全对**（`schema_version`/`run_id`/`task_ref`/`decision=dispatch`/`target_role=guardian`/`instruction` 完整），**唯独没写 `prior_reports`**。控制信封**确实带了** `required_reports:["rpt_c9301fe3…"]`（`work_loop_dispatches.dsp_782321b6…` 的 body 实测），材料也逐字写了「整段照抄」 | **框架**（一个条件必填字段的漏搬 = 整轮死刑；无补正轮）＋ **角色不照做**（漏搬） |

---

## 3. 三类归因汇总

| 归因层 | 命中轮次 | 说明 |
| --- | --- | --- |
| **框架层** | run-15 / 16 / 17 / 18 / 19 / 21（**6 轮**） | 共同形态：**角色已把活干完或已给出可用答案**，宿主因一次「搬运/格式」偏差判整轮死刑 |
| **派发要求层** | run-15 / 16 / 17 / 19（**4 轮**） | 材料缺陷**逐轮被补上**，但材料是**有限资源**（见 §4） |
| **角色不照做** | run-18 / 19 / 21（**3 轮**） | 只在「材料已写死」时出现；**不构成独立死因** |
| **宿主/网络** | run-20（**1 轮**） | 与协议无关 |

**关键推论**：**去掉「致命化」后，材料缺陷与角色偏差都能在同一轮内自愈。** 现在的框架没有这个自愈能力，所以每一次偏差都必须用「新材料 + 新一轮」来偿还。

---

## 4. 死循环的形成机制（为什么「材料补丁 + 再跑一轮」必然不收敛）

1. **契约是运行期动态的**：角色收到的信封里带 `role_profile.output_contract`（`protocol.ts:217-222`），但**没有任何一处说明「回答里的每个字段从信封的哪个字段搬」**。角色只能凭字面猜 ⇒ 偏差种类**无界**。
2. **宿主的处置只有一种**：`parseIntent`/`parseReport` 任何违规 ⇒ `pause`（`service.ts:1334/1351/1536/1549`），**没有「让同一角色再答一次」**。
3. **`pause` 之后不可恢复**：`resume` 的 `note` 从不被消费，`service.start` 会 `RUN_CONFLICT` ⇒ 失败即只能**起新一轮**。
4. **新一轮的唯一变量是材料**：材料只能靠「再加一句铁律」压制下一种偏差 ⇒ 材料线性膨胀。**run-21 任务书已达 19987 字符**（契约上限 20000），**且仍然死在「漏搬一个字段」上**（run-21）。

⇒ **结论**：「材料补丁 + 再跑一轮」这条路**在数学上不可能收敛**（材料有上限、偏差种类无界、宿主无补正机制）。死循环的成因在框架层，不在材料层。

---

## 5. 精准修复清单（宿主侧，按优先级）

> 每项都给：证据 → 方案 → 落点 → 验收 → 风险。**不新增依赖、不改锁文件。**

### P0-1　回答模板：宿主算好真值，角色只回填（消除「搬运」类偏差）

- **证据**：run-16（run_id 猜错）、run-21（漏搬 `prior_reports`）、run-18（`schema_version` 写 `"1.0.0"`）。
- **方案**：信封 `role_profile.output_contract` 新增 `answer_template` —— **宿主按本次派发算好**「本次回答必须逐字回填的字段」：
  - builder/guardian：`{"schema_version":"0.1.0","run_id":"<真值>","dispatch_id":"<真值>","role":"builder"}`
  - orchestrator：`{"schema_version":"0.1.0","run_id":"<真值>","task_ref":"<真值>","prior_reports":["rpt_…"]}`（`prior_reports` ＝本次控制信封的 `required_reports` 整段）
  - 模板**只含宿主掌握的真值**；其余字段（`summary`/`findings`/`instruction` 等）仍由角色自填。
- **落点**：`packages/maef-orchestrator/src/protocol.ts`（`roleProfileOf` + 构造点）、`packages/maef-orchestrator/src/service.ts`（三处信封构造）、`schemas/work-loop-envelope.schema.json`（`0.4.0 → 0.5.0`）、`examples/work-loop-envelope.json`。
- **验收**：新增宿主侧断言 —— 模板里的 `run_id`/`dispatch_id`/`prior_reports` 与账本真值一致；模板只含契约字段名。
- **风险**：信封契约版本变更 ⇒ 与**已批准但未开工**的 B1-S1-V 合同（计划占用 0.5.0）冲突，V 需顺延到 0.6.0 或合并。**须负责人知悉。**

### P0-2　补正轮：一次偏差不再等于整轮死刑（消除「死循环」本体）

- **证据**：run-15/17/18/19/21 全部因一次偏差而整轮终止。
- **方案**：回答不合契约时，宿主**不暂停**，而是对**同一会话**发一条**补正派工**：正文＝同一份信封 + `note`（违规原文 + 「**只重新给出回答，不要重做工作**」+ 修正后的模板）。
  - 每派发最多 **2 次补正**（合计 3 次尝试）；超限才按今天的方式 `pause`。
  - 补正消耗 **1 次派发预算**（真实消耗、可审计）；事件 `answer.repair_requested` / `answer.repaired`。
- **落点**：`packages/maef-orchestrator/src/service.ts`（`handleIntent`/`handleReport` 的失败分支改为「请求补正」）、`packages/maef-orchestrator/src/store.ts`（补正计数与新事件）、`schemas/work-loop-envelope.schema.json`（`assignment` 增加可选 `note`）。
- **验收**：宿主侧新增用例 —— 第一次回答违规 ⇒ 同一会话收到补正 ⇒ 第二次合法 ⇒ 轮次**继续**；连续 3 次违规 ⇒ 仍 `pause`（不无限问）。
- **风险 R-1**：若角色把「补正」误解为「再做一遍」，可能重复副作用操作 ⇒ 补正文案必须写死「**不要重做已完成的工作**」；且补正只针对**回答正文**，不重发业务指令。
- **风险 R-2**：与 BASE-04「不得自动重发可能已受理的操作」的关系：**不违反**（重发的是「请重出答案」，不是重发业务操作；且旧 message key 不再复用）。

### P0-3　未知顶层字段归一化：多抄一个字段不再致命

- **证据**：run-19（`task_ref` 被抄进报告 ⇒ 整份被拒）。
- **方案**：校验前，宿主**剥掉**回答里不属于契约的**顶层**字段，并记事件 `answer.normalized`（列出被剥字段名）；**不致命**。契约 schema 本身**不改**（仍写 `additionalProperties:false`），严格性由宿主在归一化后维持。
- **落点**：`packages/maef-orchestrator/src/contracts.ts`（`parseIntent`/`parseReport` 前置归一化）。
- **验收**：宿主侧新增用例 —— 回答多带 `task_ref` ⇒ 报告被接受、事件记录被剥字段。
- **风险**：削弱「多写字段即拒」的严格性 ⇒ 以**事件留痕**补偿（可审计）。字段**值**不做任何改写（不替角色改结论）。

### P0-4　`session_id` 由宿主盖章：不再要求角色写真值

- **证据**：run-15（角色无从知道真实 session id，填了自造值 ⇒ 整轮死）。
- **方案**：`session_id` 从「角色要填的字段」改为「宿主在报告落库前写入的字段」；角色写了则**忽略**（记事件），**不再致命**。
- **落点**：`packages/maef-orchestrator/src/contracts.ts`（`checkReport` 不再因 `session_id` 不符而致命）、`packages/maef-orchestrator/src/service.ts`（落库前写入真实 session id）、`schemas/work-loop-report.schema.json`（`session_id` 标注为宿主填写，**不改 const/pattern**）。
- **验收**：宿主侧新增用例 —— 报告写了错的 `session_id` ⇒ 报告被接受、落库的 `session_id` 是派发上下文的真值。
- **风险**：低。注意报告里 `session_id` 仍可选、schema 不变 ⇒ 无破坏性变更。

### P1-5　解析宽容：YAML/裸键值不再必败（可选）

- **证据**：run-17（YAML ⇒ `the body is not a JSON object`）。
- **方案**：`extractJsonObject` 在 JSON 失败后，尝试「顶层 `键: 值`」形状的**最小 YAML 解析**（仅覆盖契约字段形状，不引依赖）。
- **落点**：`packages/maef-orchestrator/src/contracts.ts`。
- **验收**：宿主侧新增用例 —— YAML 形状的报告被解析为等价 JSON。
- **风险**：宽松解析可能掩盖真实错误 ⇒ **仅在 P0-2 之后作为兜底**；若实现成本高于收益，**以 P0-2 的补正轮兜底即可**（补正文案会明确要求「一个 JSON 对象」）。

---

## 6. 本轮**不做**的事（避免过度修复）

- 不改 `policies/coding-team.json`（三个角色的义务、禁止、最低交付**一字不改**）：P0-1…P0-4 都是**宿主与角色之间的搬运/处置机制**，不属于角色规范。
- 不改角色报告/intent 的**字段集合与语义**（`work-loop-report.schema.json` / `work-loop-intent.schema.json` 的必填项、类型、const 全部保留）。
- 不新增依赖、不改根 `package.json` / 锁文件。
- 不在框架层替角色写任何结论或正文（BASE-06 不变）：补正轮是**请角色再答一次**，不是宿主代答。
- 不做「材料侧再加铁律」作为主要手段：材料已到 20000 字符上限（见 §4）。

---

## 7. 证据出处清单

| 证据 | 位置 |
| --- | --- |
| 七轮 pause 记录 | `build/three-role-live/run-{15,16,17,18,19,20,21}/run/work-loop.db` 表 `work_loop_pauses` |
| run-21 三条派工信封原文 | 同上，表 `work_loop_dispatches`（`dsp_d2618b19…`=contract 34514 字符、`dsp_9f286c7f…`=assignment 36371 字符、`dsp_782321b6…`=control 37360 字符，`required_reports` 与 `reports` 实测在内） |
| run-21 Morgan 两次原话 | 隔离实例 `opencode.db` 表 `session_message`（会话 `ses_maef_111dc4597c60f8afb1519a8d`，seq=205 / seq=227） |
| run-21 Leo 的报告与自证 | `build/three-role-live/run-21/run/work-loop.db` 表 `work_loop_reports`（`rpt_c9301fe3…`）＋ `build/three-role-live/run-21/evidence/leo-self-check.md` |
| run-20 flaky 探针 | `C:\Users\<user>\AppData\Local\Temp\opencode\maef-run-20-e2e\probe-instance.mjs` / `probe-instance2.mjs`（同一真实信封 200/53ms；实例 `session_message` 0 行） |
| 宿主协议落点 | `packages/maef-orchestrator/src/contracts.ts`（`extractJsonObject:70-82`、`parseIntent:84`、`parseReport:95`、`checkIntent:120`、`checkReport:173`）、`src/protocol.ts`（`ENVELOPE_SCHEMA_VERSION:60`、`roleProfileOf:169`、信封构造 `347-390`）、`src/service.ts`（`handleIntent:1317`、`handleReport:1516`、`pause:1882`） |
| 材料缺陷原文 | `build/three-role-live/run-15/tasks/task-input.md:154`、`run-16/tasks/task-input.md:166`、`run-18/tasks/task-input.md:43`、`run-19/tasks/task-input.md:264` |
