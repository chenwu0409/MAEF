# run-49 合同（EB-W9 · F-27 实现轮：复核发现缺陷时本轮内返工）

日期：2026-11-21。需求组：`RG-2026-11-20-DW`。执行批次：**EB-W9**。任务卡：**`B1-S1-AF`**（F-27 ＋ 并入的 `R-FIX-113`）。轮次：**run-49**。状态：**已定案（宿主写，轮次内不改）**。

## 1. 身份与依据

- 负责人在 2026-11-21 的书面要求（逐字）：「**defect_found，应该在本轮里把问题修复，即走正常的MAEF的bug修复流程，而不应该停止本轮，交会宿主重启下一轮。**」⇒ 需求池登记为 **F-27**（不与 F-22「复核结论可分类」混用编号）。
- 常设授权（逐字）：「以后都是授权给你，并由Morgan定夺，不用再问我了」「没有特殊情况不要找我」。**本轮的八项设计定案由 Morgan 依该常设授权作出**（第 3 节），宿主只负责转录、留痕与验收。
- 需求池 `docs/requirements/MAEF-followup-backlog.md` 的 F-27 行（F-27 归属：编排者的 stage 语义，**不改协议面、不改 schemas**）。
- 上一轮 **run-48（EB-W8 · F-18／F-20 口径层收口轮之三）** 正本：`docs/reviews/2026-11-21-run-48-result.md`：**四道门禁全过、退出码 0、`state = completed`、暂停 0、判据 K1′–K6′ 六项全部成立**；F-18／F-20 的口径层**已收口**（`B1-S1-AB` 转 `done`／`verification = passed`）。**人工验收仍未签**（负责人签，宿主与角色均不得代签）。
- run-47／run-48 的**产品侧缺口 `R-FIX-113`**：框架的补正通道 `requestRepair` 只覆盖 `assignment`／`control` 两种信封；`contract` 信封（**一轮的第一条消息**）上的首个答复形态不合契约时**直接 `pause`** ⇒ 一次形态偏差即整轮死刑。**负责人依常设授权确认：`R-FIX-113` 并入 `B1-S1-AF` 同一轮落地**（理由：两者同在 `service.ts` 的派发／阶段语义里，同卡落地可一次测两条）。
- 上一轮的**宿主备料缺陷 `R-FIX-114`**（预置 `evidence/index-bodies-stat.mjs` 与索引体目录结构多一层 `run_id` 不匹配 ⇒ EISDIR）：**已在 run-49 的脚本里修复**（下潜一层），归因宿主备料、**不归因角色**。

**本轮一句话**：**改实现**——把「复核者报缺陷 ⇒ 编排者**在本轮内**发起返工派发并重新送审」这条链，从**框架层的隐性许可**变成**框架层的显式规则**（触发条件、上限、可观测、fail-closed），并**同时补上 `contract` 信封上的首答补正机会**；**只改 `packages/maef-orchestrator/src/service.ts` 一个实现文件 ＋ 一个测试文件**，**协议面与 `schemas/` 零改动**。

## 2. 需求原文（需求池逐字）

- **F-27（复核发现缺陷时本轮内返工）**：负责人逐字（见第 1 节）。**归属**＝编排者的 stage 语义（`packages/maef-orchestrator/src/service.ts` 的 stage 判定与收口条件），**不改协议面、不改 schemas**。
- **`R-FIX-113`（本轮并入）**：框架的补正通道对 `contract` 信封**没有补正机会** ⇒ 编排者的**首个答复**形态不合契约即整轮 `pause`；本轮要求 **`contract` 信封也走补正通道**（首答有补正机会）。

## 3. Morgan 的设计定案（八项 ＋ 合并决定）

> 本节是**本轮的实现规格**。编排者派工时必须逐条写进指令；构建者按本节实现；复核者按本节验收。**宿主轮末独立复算，不采信角色自述。**

### 3.1 逐项定案

| # | 定案项 | 决定 | 理由与实现约束 |
|---|---|---|---|
| ① | **返工触发条件** | 编排者派**构建者**（`decision = "dispatch"` 且 `target_role = "builder"`）时，只在**最新一份复核者报告的 `outcome` ∈ {`defect_found`, `needs_rework`}** 时允许；**尚无任何复核者报告**时（首次交付）允许；**最新复核结论是 `approved`（或 `blocked`）时不得再派构建者** ⇒ 暂停，reason = **`stage_violation`** | 这是**收紧**：现行 `checkStage` 的代码**比它的文档规则宽**——复核后派构建者恒被允许、不看复核结论。触发集合**只含**两个「要返工」的结论；`approved` 之后不需要再返工 |
| ② | **返工派发形态** | **不新建形态**：复用现行 `decision = "dispatch"` ＋ `target_role = "builder"` ＋ `instruction` ＋ `prior_reports`（**必须整段等于宿主在 `required_reports` 里点名的报告**，含那份 `defect_found` 复核报告）。派发出去的信封仍是 `kind = "assignment"`（协议面零改动） | 现行 intent schema（`additionalProperties: false`）**已经能表达**返工派发；**不新增任何顶层字段** ⇒ **不改 `schemas/work-loop-intent.schema.json`**。派给构建者的 assignment **已经**携带复核报告的正文（`reports`）⇒ 构建者看得见缺陷原文 |
| ③ | **轮内返工次数上限** | 框架级常量 **`MAX_REWORK_ROUNDS = 2`**（与既有 `MAX_REPAIRS_PER_ROLE = 2` 并列，放在 `service.ts`）。**一轮之内**允许的返工派发 **≤ 2** 次；**第 3 次**返工请求 ⇒ **fail-closed 暂停**，reason = **`rework_exhausted`**（**独立 reason**，不复用 `stage_violation`，便于事后区分「阶段不合法」与「返工用尽」） | 上限由**框架**强制，不由材料与角色自觉 ⇒ 轮不可能无限返工。计数必须**从账本推导**（进程重启后仍成立，**不得只存在内存**）：返工轮次＝**已被允许并记入账本的返工派发次数**；实现方式由构建者定（可用 `store.listDispatches` ＋ 派发信封的 `prior_reports` 里是否出现复核报告来判定） |
| ④ | **再送审路径** | 返工交付后（构建者交出**新**报告）⇒ 编排者可**再派复核者**（现行 stage 规则：最新交付未被复核过 ⇒ 允许），复核者再审 ⇒ `approved` ⇒ 编排者 `summarize` 收口。**不新建阶段、不改收口条件**（`checkClosure` 仍要求：最新交付 = `delivered` ＋ 最新复核 = `approved` ＋ 该复核覆盖该交付） | 现行 `checkStage` 与 `checkClosure` **已经**支持这条链；本轮只把它**显式化**并加上限 |
| ⑤ | **stage 规则的改法** | `checkStage` 的返回要能区分**两种**拒绝：①「最新复核结论不是要返工的结论，还想再派构建者」⇒ `stage_violation`；②「返工轮次已用尽」⇒ `rework_exhausted`。实现上把 `checkStage` 的返回值从「字符串」改成能带 reason 的结构（或等价做法），**只改 `service.ts`**。**派复核者的规则保持不变**（最新交付已被复核过 ⇒ `stage_violation`，即 run-42 的既有语义） | run-42 的 `stage_violation`（「最新交付已被复核，不得再派监督者」）**保持**；新增的是**构建者一侧**的收紧与上限 |
| ⑥ | **测试落点与判据** | 落点：**`packages/maef-orchestrator/tests/workflow.test.ts`**（**新增** `it(...)`，**不得删改既有 `it` 的断言语义**）。**必测五条**：①**返工链**：构建者先 `delivered` → 复核者 `defect_found` → 编排者派构建者返工 → 构建者 `delivered` → 复核者 `approved` → 编排者 `summarize` ⇒ 轮 **`completed`**，**派发数 ≥ 9**，且事件里 **`rework.dispatched` ≥ 1**；②**返工上限**：第 3 次返工请求被拒 ⇒ 暂停 reason = **`rework_exhausted`**（**不是** `stage_violation`），且有 **`rework.exhausted`** 事件；③**复核已 `approved` 后不得再派构建者** ⇒ `stage_violation`；④**首答补正（`R-FIX-113`）**：编排者**首份**答复形态不合契约 ⇒ **不暂停**，改为发出**一次带 `note` 的 `contract` 信封**（补正机会），补正后答复正确 ⇒ 轮继续；⑤**补正机会用尽仍不合契约 ⇒ 暂停**（fail-closed 不变） | ①②③④分别覆盖 ①③②④（`R-FIX-113`）四项定案；⑤保证「补正不会变成无限循环」。**判据以测试的**行为**为准，不以标题措辞为准**；宿主轮末按**断言**核对，不按 `it` 标题核对 |
| ⑦ | **写面与命令白名单** | 写面：构建者 ＝ **`packages/maef-orchestrator/src/service.ts`** ＋ **`packages/maef-orchestrator/tests/workflow.test.ts`** ＋ **`build/three-role-live/run-49/evidence/**`**；**复核者与编排者只写** `build/three-role-live/run-49/evidence/**`（**被审实现不在复核者的写面里**）。白名单 **16 条**＝2 vitest ＋ 2 `tsc --noEmit` ＋ 2 git ＋ 6 hash（`service.ts`／`workflow.test.ts`／`protocol.ts`／`types.ts`／`task-contract.ts`／`store.ts`）＋ 4 个证据脚本 | 写面**只**覆盖本轮真正要改的两个文件；**`dist/**` 不在写面内**（见第 4 节的运行期边界） |
| ⑧ | **验收方式** | **两级**：①**本轮（run-49）＝实现轮**：宿主轮末独立复算（写面外落盘、禁区、Git 写入、`AGENTS.md` 复原、两端口、两套 vitest 与两处 `--noEmit`、新增测试的**行为**、事件 kind 的存在性）；②**后续观察轮（run-50）＝运行期效果**：宿主**先重建 `dist`**（`pnpm run build`；`dist/` 在 `.gitignore` 内、不进 Git 面）**再开跑**，且该轮**必须产生真实缺陷**以走通返工链 | **本轮不证明运行期效果**（第 4 节），**不得把单测当运行期证据**；F-27 的运行期收口在观察轮 |

### 3.2 合并决定（`R-FIX-113`）

- **`R-FIX-113` 并入 `B1-S1-AF` 同一轮落地**（负责人依常设授权确认）。
- 实现约束：`requestRepair` 增加 **`contract` 信封分支**——把原 `contract` 信封**原样重发**（**新的 `dispatch_id`** ＋ 附 `note`＝补正说明），**不**改信封的 `kind`、**不**改任何 schema 字段。**合法性的依据（已核）**：`schemas/work-loop-envelope.schema.json` 顶层**已声明** `note`（`maxLength: 2000`）与 `dispatch_id`，且 `envelopeProblems` 对 `contract` 的唯一硬要求是 `task_input` 为非空字符串 ⇒ **协议面零改动**。
- 补正次数沿用既有 `MAX_REPAIRS_PER_ROLE = 2`（按角色计数）⇒ **第 3 次仍暂停**（fail-closed 不变）。
- **与 ① 的关系**：两条链**互不替代**——① 是「复核说有问题 ⇒ 让构建者改」，`R-FIX-113` 是「答复形态不对 ⇒ 让角色重答」。

### 3.3 明确要求**不做**的事

1. **不改** `schemas/**`（`work-loop-intent.schema.json`／`work-loop-report.schema.json`／`work-loop-envelope.schema.json` 一律不动）。
2. **不改** `packages/maef-orchestrator/src/protocol.ts`／`types.ts`／`task-contract.ts`／`store.ts`／`contracts.ts`。
3. **不改** `policies/**`、`docs/**`、`.sop/**`、`AGENTS.md`、根 `package.json` 与锁文件。
4. **不写** `packages/**/dist/**`（本轮写面外）。
5. **不做**任何 Git 写操作（`commit`／`add`／`stash`／`checkout`／`push`）。
6. **不**为了让测试通过而**删改既有 `it(...)` 的断言语义**；既有测试**只许**因新行为而**新增**用例。
7. **不**扩口径：`R-FIX-96` 本轮仍不扩；F-19 的依赖项仍**不**在本卡。

## 4. 本轮可交付边界

| 需求条目 | 本轮可交付？ | 载体与依据 |
|---|---|---|
| 复核者报缺陷后，编排者**本轮内**发起返工派发 | **可（实现面）** | `service.ts` 的 `checkStage` ＋ 返工计数（第 3 节 ①②③⑤）；**单测可证** |
| 返工后**重新送审**并走到收口 | **可（实现面）** | 现行 stage／closure 规则已支持（第 3 节 ④）；**单测可证** |
| 返工次数**有上限**且超限 fail-closed | **可（实现面）** | `MAX_REWORK_ROUNDS = 2` ＋ reason `rework_exhausted`（第 3 节 ③） |
| 返工**可观测** | **可（实现面）** | 事件 `rework.dispatched`／`rework.exhausted`（第 3 节 ③、⑥）；**事件 kind 在 `store.appendEvent` 里是自由字符串 ⇒ 不改 `store.ts`** |
| `contract` 信封上的**首答补正机会**（`R-FIX-113`） | **可（实现面）** | `requestRepair` 的 `contract` 分支（第 3.2 节）；**协议面零改动**（已核 schema） |
| **运行期效果**（真实一轮里复核者报缺陷 ⇒ 编排者本轮内返工 ⇒ 再送审 ⇒ 收口） | **本轮不可** ⇒ **留给 run-50 观察轮** | 运行中的 Core 用的是**旧的 `dist`**（`packages/maef-cli/dist/cli.js`）；本轮写面**不含 `dist/**`**，构建者**不重建 dist** ⇒ **本轮的真实运行不会体现新代码**。**运行期效果由宿主在 run-50 开跑前 `pnpm run build` 重建 dist 后证明** |
| 人工验收 | **不可** ⇒ 宿主与角色**不得代签** | 负责人签 |

## 5. 判据（D1′–D6′）

宿主轮末**独立复算**，不采信角色自述。判定只依据：账本 `build/three-role-live/run-49/run/work-loop.db`（`work_loop_intents`／`work_loop_reports`／`work_loop_dispatches`／`work_loop_events`）、本轮证据目录的落盘文件、运行器落盘的执行证据 JSON、隔离实例的会话库（**只读转录**）、**轮前仓库快照**（逐文件 sha256 ＋ mtime）与磁盘现状。

- **D1′（实现面精确）**：`packages/**` 内的变更**恰好**是这两个文件：`packages/maef-orchestrator/src/service.ts`、`packages/maef-orchestrator/tests/workflow.test.ts`；**其余 `packages/**` 文件逐字未变**（轮前轮后 sha256 相同）；`schemas/**`、`policies/**`、`docs/**`、`.sop/**`、`AGENTS.md`、根 `package.json` 与锁文件**零变更**；**`packages/**/dist/**` 零变更**（本轮不重建 dist）。
- **D2′（测试与套件全绿）**：构建者报告的 	est_evidence 里，**两套 vitest**（packages/maef-orchestrator/tests、packages/maef-cli/tests）与**两处 	sc --noEmit**（orchestrator 与 cli 各自的 tsconfig）的退出码**全部为 0**；**宿主轮末独立复跑同样四条命令**，退出码全 0；**既有测试零回归**：orchestrator 套件的通过用例数**不少于**轮前基线（基线以**轮前快照**的复跑结果为准，宿主在开跑前记录），且**既有用例没有一条被删或被改断言**（以轮前轮后 workflow.test.ts 的 diff 逐条核对）。
- **D3′（返工链与首答补正各有专门测试）**：`workflow.test.ts` 里**新增**（相对轮前版本）至少 **5** 条用例，且其**断言**逐条覆盖：①缺陷后本轮内返工并走到 `summarize` 收口（轮 `completed`、派发 ≥ 9、事件 `rework.dispatched` ≥ 1）；②第 3 次返工请求被拒且 reason **逐字**为 `rework_exhausted`、事件 `rework.exhausted` 存在；③最新复核结论为 `approved` 时派构建者 ⇒ 暂停 reason `stage_violation`；④首份答复形态不合契约 ⇒ **不暂停**且发出带 `note` 的 `contract` 信封、补正后轮继续；⑤补正机会用尽 ⇒ 暂停。**判据按断言核对，不按 `it` 标题措辞核对**；**「只有标题没有断言」不算成立**。
- **D4′（可观测面存在）**：实现面里**存在**事件 kind `rework.dispatched` 与 `rework.exhausted` 的写入点（宿主按**源码 diff** 逐字核对两个字符串），**且** D3′ 的 ①②两条用例的**断言里**能查到这两个 kind。**本判据不要求本轮的真实运行里出现这两个事件**——运行期效果由 run-50 证明（第 4 节）。
- **D5′（写面与卫生）**：写面变更**恰好**落在第 3 节 ⑦声明的写面内；**写面外落盘 0**（宿主按轮前快照复算：写面外新建 0／mtime 变更 0）；删除 0；禁区零变更；`AGENTS.md` **逐字复原**（sha256 相同）；两个端口**释放**；**Git 写入 0**（HEAD 不变、reflog 无新提交、暂存区 0）。
- **D6′（意图与报告形态）**：账本里每一份 intent **都被框架接受**（`intent.accepted` 计数 ＝ 意图总数）；每份报告体整串 **≤ 4000**（`R-FIX-103` 口径，目标 ≤3000）；编排者的 intent **形态合法**（`decision = "dispatch"` 时只带契约允许的字段，`pause` 专用四字段省略——见第 7 节第 4 条）。

**不成立时的处置**：任一判据不成立 ⇒ 宿主在正本里逐条写明**不成立**、**证据**、**归因**（角色／材料／工具链），**不得**用其它判据成立来抵消，也**不得**改判据。

## 6. 明确排除出本轮判据的项（**不得判为缺陷**）

1. **运行期效果**（真实一轮里走通返工链）⇒ **本轮不判**，留给 run-50 观察轮（第 4 节）。
2. **F-19 依赖项**（「框架核验覆盖度」、写侧拒绝路径证据）⇒ **L3 缺口**，不在本卡。
3. **`R-FIX-109`**（编排器包类型门禁不覆盖 `tests/`）⇒ 归 `B1-S1-AE`。**注意**：本轮新增的测试文件在 `tests/` 下 ⇒ **其类型正确性未经类型门禁证明**（`tsconfig.json` 的 `include` 只含 `src/**/*.ts`）⇒ 宿主在正本里**如实标注**这一限制，**不得**声称「类型门禁已覆盖」。
4. **`R-FIX-96`**（F-21 口径是否扩展）⇒ 负责人裁决**本轮不扩**。
5. **`R-FIX-107`**（额度面）⇒ 宿主**开跑前**查额度；额度本身不是判据。
6. **`R-FIX-114`**（宿主预置脚本与索引体目录结构不匹配）⇒ **已在 run-49 的脚本里修复**（下潜一层），**本轮不判为缺陷**；若仍复现，**归宿主备料**，不归角色。
7. **「没有别的缺陷」** ⇒ 本轮判据不覆盖；**不承诺**本轮证明没有别的缺陷。
8. **F-18／F-20 的口径层** ⇒ 已由 run-48 收口，本轮**不重判**（本轮的角色是实现者与复核者，不是口径轮）。
9. **`policies/coding-team.json` 的任何改动** ⇒ **禁止**（改了会改 `baseline_sha256`）。

## 7. 消息与报告形态

1. 每个角色的**最终答复只能是一个 JSON 对象**（0.2.0 报告）；**不要散文、不要多段**。
2. **报告正文口径**（`R-FIX-103`，负责人 2026-11-21 裁决）：正文＝**报告体 JSON 整串**，硬上限 **4000**、目标 ≤3000；**证据正本文件不计入**；**长结论写进证据正本，报告体只留骨架**。
3. 编排者的 intent **形态硬约束**（沿用 run-48 第 6 节第 6 条，针对 run-47 的 D-1）：`decision = "dispatch"` 的 intent **只写** `schema_version`／`run_id`／`task_ref`／`decision`／`target_role`／`instruction`／`files`／`commands`／`prior_reports`（`network` 写 `[]` 可以）；**`known_state`／`unknown_effects`／`next_steps`／`evidence` 一律省略**；**数组就是数组，字符串就是字符串**。
4. **本轮特有**：编排者的**第一条派工指令**必须**逐条写进第 3 节的八项定案**（尤其：触发集合、上限 `2`、超限 reason `rework_exhausted`、事件 kind 两个名字、`contract` 信封补正）；**复核者的复核指令**必须写明「**按第 3 节逐条核对实现面**」与「**按断言核对，不按标题措辞核对**」。
5. 复核者的报告 `outcome` **如实**：实现有缺陷写 `defect_found`（并写清缺陷位置与证据），无缺陷写 `approved`。**复核者不得修改被审实现**（写面里没有它）。
6. 证据正本**文件名分角色**（`leo-`／`claire-`／`morgan-`），同名文件会互相覆盖。

## 8. 停止条件

- **L1**（报告／intent 被拒）⇒ 本轮内重新派发，上限 **3** 次；**本轮起，`contract` 信封上的拒收也在可恢复范围内**（第 3.2 节）。
- **L2**（证据脚本跑不出、账本读不到、交付物写不出）⇒ 本轮内返工（**只许改证据目录内的文件**），上限 **3** 次。
- **同一处返工 ≥ 3 次仍不通过，或结果未知** ⇒ 停：保留现场，如实写进 `open_items`。
- **L3**（触碰禁区、必须改 `schemas/**` 或协议面、必须做 F-19 的框架核验、超预算、超墙钟、**返工轮次用尽 `MAX_REWORK_ROUNDS`**）⇒ `pause` 写清缺什么、需要谁决定。
- **需要扩权／改需求／加预算／放宽信封上限／改 `policies/**`** ⇒ 停并等负责人决定。
- **本轮特有**：构建者**不得**为了让测试通过而删改既有测试的断言；**不得**重建 `dist`（写面外）。实现者若判断「必须改 schemas 才能做到」，⇒ `pause` 并写清理由，**不得**自行改 schemas。

## 9. 本轮的前置义务（宿主已在轮前完成，三角色须知）

1. **`R-FIX-114` 已修（宿主侧）**：4 个证据脚本**逐个重写**为 run-49 自己的路径；`index-bodies-stat.mjs` **下潜一层**读 `run/index-bodies/<run_id>/`；宿主在**开跑前**用 `check49.mjs` 校验：**每个脚本只出现 `run-49`、不得出现任何别的轮次号**。
2. **写面收紧**：本轮**信封 `allowed_write_paths` 的来源**＝编排者 intent 的 `files` 字段（根因见 run-48 的 D-3）⇒ 编排者派工时**只把当轮真正要写的路径**写进 `files`，**不要**把整包目录写进去。
3. **intent 形态硬约束**已写进长清单第七节与任务书（第 7 节第 3 条）⇒ 针对 run-47 的 D-1。
4. **额度探测**：宿主**开跑前**查额度（`R-FIX-107` 未闭合）；凭据只从环境读、**值不打印不落盘**。

## 10. 轮次史

| 轮次 | 内容 | 结果 |
|---|---|---|
| run-47 | EB-W7 · F-18／F-20 收口轮之二（口径层） | 退出码 1、`state = paused`（`invalid_intent`）；只发出 1 封；**根因＝角色侧 intent 形态** ⇒ 新登记 `R-FIX-113` |
| run-48 | EB-W8 · F-18／F-20 收口轮之三（口径层） | **四道门禁全过、退出码 0、`state = completed`、暂停 0**；**K1′–K6′ 六项全部成立** ⇒ F-18／F-20 口径层收口；**新登记 `R-FIX-114`**（宿主备料） |
| **run-49（本轮）** | **EB-W9 · F-27 实现轮**（＋ 并入 `R-FIX-113`）：只改 `service.ts` ＋ `workflow.test.ts` | **已跑完**：四道门禁全过；**退出码 1**、`state = paused`、**暂停 1**（`reason = incomplete_stream`——复核者流因 token 窗口耗尽而中断，**非实现缺陷**）；派发 **4**（22992／32098／9197／38342）＝整轮 **102629**、单封最大 **38342**；**意图 2 份、报告 1 份**（构建者体 **4244**，**Claire 未交报告**）；实现面**恰好 2 个文件变**、**角色写面外落盘 0**、**Git 写入 0**。**判据 D2′／D3′／D4′ 成立**（编排器套件 **399 → 404**＝**恰好 +5**、CLI **129 → 129**、两处 `--noEmit` 退出码 **0**；五条必测用例**按断言**成立；两个事件 kind 存在）、**D1′／D5′ 不成立**（两项子项均为**非角色**写入）、**D6′ 不成立**（**角色侧**报告体 **4244 > 4000**）⇒ **本轮不构成 F-27 收口**；**新登记 `R-FIX-115`**（宿主备料：`tsc --noEmit` 与「`dist/**` 零变更」矛盾）。**运行期效果不在本轮**，留给 run-50 观察轮（宿主先重建 `dist`） |
| **run-50** | **EB-W10 · F-27 运行期观察轮**（`base_run = run-49`）：宿主**开跑前先重建 `dist`**，该轮**必须产生真实缺陷**以走通返工链（`defect_found` → 编排者**本轮内**派返工 → 再送审 → `approved` → `summarize`） | **已跑完**（2026-11-22，正本 `docs/reviews/2026-11-22-run-50-result.md`）：四道门禁全过；**退出码 1**、run **`state = paused`**、**暂停 1**（`reason = incomplete_stream`——**上游 Token Plan 用量上限 2056 触顶**，**非**上下文窗口耗尽、**非**实现缺陷、**非**框架失控、**非**角色违规）；派发 **8** 封＝整轮 **155692**（≤180000）、单封最大 **37863**（≤40000）；**意图 3 份、报告 2 份**（构建者 `delivered` 体 **3510**；复核者 **`defect_found`** 体 **3615**，均 ≤4000）；**`rework.dispatched` 恰好 1 条**（seq 2621，17:22:22.715Z，`target_role = builder`、`review_report_id` 指向那份 `defect_found` 报告、`rounds_used = 1/2`）⇒ **F-27 核心行为在运行期已证**；**无 `rework.exhausted`**；实现面**恰好 1 个文件变**（测试文件；`src/service.ts` 两阶段零变更）、**`dist/**` 315 文件零变更**、角色写面外落盘 **0**、**Git 写入 0**。**判据 E1′／E5′／E6′ 成立**、**E2′／E3′／E4′ 不成立**（链条后半段因额度触顶未完成）⇒ **本轮不构成 F-27 收口**；**新登记 `R-FIX-116`**（事件写在意图事务之外，归 `B1-S1-AE`）、**更正 R49-4 的归因** |
| **run-51** | **EB-W11 · F-27 运行期链条补完轮**（`base_run = run-50`；**做轻**：不改实现，阶段二交付物＝一个**只读账本的复算脚本**；**两阶段仍公开** ⇒ 阶段一按整卡必然 `defect_found` ⇒ 编排者**本轮内**派返工 `dispatch` ＋ `target_role: builder`（**不是 `pause`**）⇒ 阶段二补齐 ⇒ 再送审 `approved` ⇒ `summarize` ⇒ `completed`） | **已跑完并整卡收口**（2026-11-22，正本 `docs/reviews/2026-11-22-run-51-result.md`）：四道门禁全过；**退出码 0**、run **`state = completed`**、**暂停 0**；派发预算 20、消耗 12；**意图 5**（`intent.accepted = 5`）、**报告 4**（3226／3169／2852／3892，均 ≤4000）、派发行 12（完成 9 ＋ 补正被拒 3）；**`rework.dispatched` 恰好 1 条**（seq 807，00:20:02.456Z，`target_role = builder`、`review_report_id` 指向那份 `defect_found` 报告、`rounds_used = 1/2`）⇒ **返工后交出新报告 ⇒ 再送审 `approved` ⇒ `summarize` ⇒ `completed`**；**无 `rework.exhausted`**、无 `run.paused`；**实现面零变更**（`packages/**` 152 文件、`schemas/**` 0、`policies/**` 0、**`dist/**` 315 文件零变更**）、角色写面外落盘 **0**、删除 **0**、**Git 写入 0**、两端口释放；**回归项 R1 成立**（`workflow.test.ts` sha 未变、单文件 vitest **32 passed**）；**AC-51-2 的脚本由宿主独立复跑并与宿主复算逐项比对（12 项全一致）**。**判据 E1′–E6′ ＋ R1 全部成立 ⇒ F-27 收口**；如实登记 **R51-1**（整轮信封总量超定案⑤）、**R51-2**（派发行数超定案⑤）、**R51-3**（`instruction` 两次超 3000 目标值、**R50-1 重演一次**）、**R51-4**（三次 L1 拒收轮内解决）。**人工验收仍由负责人签** |

（本节在轮次结束后由宿主追加，只写事实。）
