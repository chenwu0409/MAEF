# Coding 团队底座：独立复核修复包交付报告

2026-11-17；项目 F:/projects/MAEF；分支 b1-dev；HEAD ea65e438f4471e2ed972761e00bb12cb83e0542c 加现有未提交工作区。执行者：OpenCode（普通 Build 会话，不是 MAEF-lab，不是三个产品角色会话）。

复核对象：`docs/reviews/MAEF-coding-team-baseline-review.md` 的 CTB-01…CTB-04 及受影响路径。执行合同：`docs/tasks/MAEF-coding-team-baseline-review-fix.md`。被修对象：上一包交付（`docs/reviews/MAEF-coding-team-baseline-result.md`）的底座加载、契约绑定、项目规则送达与恢复路径。

本包**没有**重开 NWL-01…NWL-11，**没有**改写获批正文，**没有**扩大 release 范围，**没有**启动任何真实三角色运行。

---

## 0. 一句话结论

CTB-01…CTB-04 四项均已修好，并各有**忠实反例**（用复核报告描述的真实反例形态，而不是新造一个更弱的反例）证明修复前失败、修复后被拒且零副作用。修复全部在本地合成层验证，退出码见 §3。真实三角色互操作、deny-all 的真实拦截、真实模型遵守、套餐容量与 BR-08 **仍未证明**，本包不关闭这些范围。

修复用到的唯一新增语义是「资产必须与一份已审定的批准锚点相符」，锚点只记录**已发生的批准事实**，不复制正文、不做签名服务、不做通用审批产品。

---

## 1. 逐 CTB：根因 → 代码 → 忠实反例 → 修复 → 退出码 → 限制

### CTB-01 已审定规范的激活与核对

**根因（复核报告）**：`baseline.ts` 加载期只做结构校验，`baseline_version` 仅是格式校验；任意合法版本号被接受，同版本改写共同规则也被接受。既有三元组（id/version/sha256）比较只能发现「旧运行 vs 新加载对象不同」，不能阻止**新运行**采用未审定规范。

**代码（本轮）**：

- 新增可信批准锚点 `policies/coding-team.approval.json`（**仅元数据**：baseline_id、approved_version、approved_content_sha256、approval_document、approval_document_sha256、approved_on、approval 原文）。锚点不含任何规则正文。
- 资产内新增 `effective` 块：`approved_version` / `content_sha256` / `anchor`。
- `packages/maef-orchestrator/src/baseline.ts`
  - `normativeContentDigest(raw)`（:672）：对 `baseline_id / baseline_version / common_rules / output_contracts / project_rules / roles` 求规范化 JSON 的 SHA-256；键序与排版无关，**元数据（source/effective/description/title）不参与**。
  - `loadBaselineApproval(path)`（:252）：锚点缺失 / 不可读 / 非 JSON / 非对象 / 字段缺失 / 摘要格式非法 → `SCHEMA_ERROR` 拒绝；宿主**从不写锚点、从不自算批准**。
  - `approvalProblems(record, approval)`（:548）：核对锚点名必须是 `coding-team.approval.json`；资产声明版本必须等于资产内容版本；资产 id/版本/声明摘要必须与锚点一致；**实读内容的规范摘要必须等于锚点批准的摘要**；资产 `source.document` 与 `source.sha256` 必须等于锚点记录的获批文档与摘要。
  - `loadCodingTeamBaseline`（:343）先读锚点再判资产；任何一条问题即拒绝，**没有内置副本可退化**。
- 结构契约 `schemas/coding-team-baseline.schema.json`：`schema_version` 0.1.0 → **0.2.0**（新增 `effective` 必填块与 `project_rules[].kind` 必填）；样例 `examples/coding-team-baseline.json` 同步。
- CLI `packages/maef-cli/src/work-loop-commands.ts`：资产与锚点的读取在**任何会话创建、发送、运行库写入之前**（`loadCodingTeamBaseline` 在 :966 一侧的入口检查链最前），拒绝时零会话、零 prompt、零 `work-loop.db`。

**忠实反例（`packages/maef-orchestrator/tests/baseline-fix.test.ts` CTB-01 组，8 项）**：

| 反例 | 修复前 | 修复后 |
|---|---|---|
| 临时资产 `baseline_version=99.0.0`（另一合法版本） | 被接受 | 拒绝：`the version 99.0.0 of the asset is not the approved version 0.1.0` |
| 同版本把共同规则第一条改成 `UNAPPROVED RULE` | 被接受 | 拒绝：实读规范摘要 ≠ 锚点批准摘要 |
| 同版本改写角色正文 | 被接受 | 拒绝（同上，摘要路径） |
| 资产 `effective.content_sha256` 声明别的摘要 | 被接受 | 拒绝：声明摘要 ≠ 锚点批准摘要 |
| 资产缺 `effective` | 通过 | 拒绝：`the asset names no effective version of its content` |
| 锚点文件缺失 | 通过（无锚点概念） | 拒绝，且**不回落任何默认副本** |
| 锚点损坏（非 JSON / 缺字段 / 摘要非 64 hex） | 通过 | 拒绝 |
| 锚点批准的是另一个 baseline_id | 通过 | 拒绝 |
| 仓库当前资产 + 当前锚点 | 通过 | **通过**（合法当前资产可加载） |

测试夹具纪律：临时资产只作为**明确的测试夹具**，其锚点由夹具自己写出（`src/fakes/baseline-fixture.ts` 的 `writeBaselineFixture` / `writeApprovalAnchor` 按夹具内容重算摘要），**不把任意版本自动视为生产生效版本**；生产路径上唯一可接受的锚点是仓库里的 `policies/coding-team.approval.json`。

**退出码**：见 §3（`baseline-fix.test.ts` 24 项全绿；`validate-kit.py` 新增 5 条资产侧负例由 96 → 108）。

**限制**：
- 锚点绑定的是「本轮已审定的 0.1.0 正文」这一事实；**未来版本必须由人重新批准并写新锚点**，本轮没有、也不能自动签发新版本。
- 锚点与获批文档摘要一致不等于「负责人此刻仍认同」；它只证明「所加载内容 == 已记录的批准内容」。
- 未引入签名服务、密钥或通用审批产品。

---

### CTB-02 角色契约适用性与固定视图身份

**根因（复核报告）**：契约引用只验证文件存在，不验证适用于该角色；固定运行未绑定「引用实际解析出的契约内容」。后果有二：角色可能收到错误交付格式；宿主重启后同一底座摘要对应不同规则视图。

**代码（本轮）**：

- `packages/maef-orchestrator/src/contracts.ts` 导出唯一来源 `INTENT_SCHEMA_NAME = "work-loop-intent"`、`REPORT_SCHEMA_NAME = "work-loop-report"`；`baseline.ts:527` 用它判定「宿主实际解析的契约」。
- `baseline.ts` 的契约检查（:510-535）由「文件存在」升级为两项：
  1. **名称适用性**：Orchestrator 的契约名必须等于 `INTENT_SCHEMA_NAME`，Builder/Guardian 必须等于 `REPORT_SCHEMA_NAME`（`work-loop-report` 不再可用于 Orchestrator，`work-loop-intent` 不再可用于 Builder/Guardian）。
  2. **形状适用性** `contractShapeProblems(document, role)`（:616）：Orchestrator 契约须 `required` 含 `decision` 且 `decision.enum` 含 `dispatch/pause/summarize`；report 契约须 `required` 含 `role/outcome/summary`，且 `properties` 声明 `artifacts` 与 `findings`。
- **固定运行绑定内容身份**：
  - 运行库新增表 `work_loop_role_views`（`store.ts:163`）：`(run_id, role, contract_schema, contract_sha256, view_sha256, created_at)`。
  - `service.ts:888 roleViewRecord`：`contract_sha256 = sha256(canonicalJson(契约文档))`、`view_sha256 = sha256(canonicalJson(role_profile))`；运行创建时逐角色写入（`service.ts:327`）。
  - `service.ts:819 viewMismatch`：恢复时**重新读取**当前契约与当前视图摘要，与库中绑定逐一比对；任一不同 → 阻塞（`baseline_version_mismatch`），**不静默采用已变化的契约，也不替换运行的历史视图**。
  - 底座三元组失配与视图失配统一走 `baselineMismatch`（:790），两者都在**发送之前**检查。
- 契约仍**唯一维护在根 `schemas/`**；角色映射只保存必要元数据（角色 ↔ 契约名 ↔ 摘要），没有第二份可手改正文。

**忠实反例（CTB-02 组，5 项）**：

| 反例 | 修复前 | 修复后 |
|---|---|---|
| 把 Orchestrator 的 `output_contracts` 改成存在的 `work-loop-report` | 加载成功 | 拒绝：命名的是 report，不是宿主为 Orchestrator 解析的 intent |
| 把 Builder/Guardian 改成 `work-loop-intent` | 加载成功 | 拒绝 |
| 正确映射 | 通过 | 通过 |
| 运行开始后改引用契约内容（临时 schemas，仅改 `summary.minLength`），重启宿主再继续 | 同一底座摘要下生成的 Builder `role_profile` 已变化，静默换版 | **阻塞**：`the contract work-loop-report of the builder changed since the run … was bound to it` |
| 未改任何契约，重启后继续 | 通过 | 通过（正常无变化恢复） |

后续派发与契约升级兼容检查亦在同一组覆盖：恢复被阻塞时**零发送**、无新派发记录。

**退出码**：见 §3。

**限制**：
- 契约适用性是**结构性**判定（名称 + 必需字段 + 枚举），不是语义证明；宿主无法证明「这份契约对角色的职责在意义上正确」，只能证明「它就是宿主为该角色解析的那份契约，且形状可解析」。
- 视图摘要绑定的是**投递瞬间的 role_profile 内容**；若未来 role_profile 结构再变，旧运行的绑定将按设计失配并阻塞（这正是期望的失败关闭，但意味着信封结构升级需要迁移路径，当前只提供阻塞、不提供自动迁移）。
- `work-loop-envelope.schema.json` 0.3.0 → **0.4.0**（见 CTB-03），属兼容升级：宿主拒绝其它版本；旧信封在升级后**不被接受**，这是有意的失败关闭。

---

### CTB-03 让项目规则实际可用

**根因（复核报告）**：`policies/coding-team.json` 的 `project_rules` 只有 reference/note，没有送达可用正文或经验证的读取通路；`baseline.ts` 只是转发路径。获批正文 §6 的初始化规则明确：不能只给角色无权读取的路径。

**代码（本轮）**：

- 新增 `packages/maef-orchestrator/src/project-rules.ts`：
  - 宿主在**已授权项目目录内**读取材料；越界引用（`..`）、绝对路径、材料不存在、不是文件、超长（> `MAX_PROJECT_RULE_CONTENT = 20000` 字符）→ `POLICY_VIOLATION` 失败关闭。
  - `kind = "document"`：送达全文（宪法 `.sop/docs/constitution.md`）。
  - `kind = "task_ledger"`：**只投递给本任务的卡片**（`.sop/tasks.json` 中 `id == task_ref` 的那一张），字段投影为 `id/title/phase/status/verification/ac_ids/depends_on/owner/implementation/tests/evidence`；其余任务卡片、其他项目资料一律不投递。账本非 JSON / 无 tasks / 无该任务 → 拒绝。
  - 每个投递视图带 `source`（项目内相对路径）、`sha256`（所投递内容的摘要）、`scope`（`document` | `task_card`）与 `content`。
- `policies/coding-team.json` 的 `project_rules` 每项新增必填 `kind`（`document` / `task_ledger`）；结构契约 0.2.0 要求其存在且取值合法。
- 信封契约 0.3.0 → **0.4.0**：`role_profile` 新增必填 `project_rule_views`（每项含 id/reference/kind/source/sha256/scope/content）；`project_rules` 项新增 `kind`；`protocol.ts` 的 `profileProblems`（:453）新增校验：**资产声明的每一条项目规则都必须有一条已投递材料**（只声明不投递 → 拒绝）。
- `service.ts`：运行创建时（:276）读取并缓存项目规则视图，逐角色写入 `role_profile`；运行记录新增 `project_dir` 与 `task_ref`；重启恢复时重新读取并与绑定摘要比对（见 CTB-02）。

**忠实反例（CTB-03 组，8 项 + CLI 2 项）**：

| 反例 | 修复前 | 修复后 |
|---|---|---|
| 捕获三个角色**实际消息**：项目规则正文与其 `source`/`sha256` 出现在角色消息里 | 消息里只有路径转发 | 正文 + 来源 + 摘要进入每个角色消息 |
| 捕获角色消息：账本只投递给本任务卡片 | 无投递 | 只有本任务卡片，无其他任务卡 |
| 材料缺失 | 路径照样转发 | 拒绝 |
| 引用越出授权项目目录 | 路径照样转发 | 拒绝 |
| 绝对路径 | 路径照样转发 | 拒绝 |
| 账本里没有该任务（不同项目/其他任务） | 路径照样转发 | 拒绝 |
| 账本非 JSON | 路径照样转发 | 拒绝 |
| 材料缺失时是否留下半成品运行 | 未验证 | **无运行写入**（`tests/baseline-fix.test.ts:557`） |
| CLI 入口：项目材料不可投递 | — | 在任何会话/发送/数据库之前拒绝（`tests/integration/work-loop-cli.test.ts`「the refusals of the asset and of the project rules」） |

**退出码**：见 §3。

**限制**：
- 送达的是**宿主读到的内容**，不是「角色读了文件」。角色仍无文件工具权限（未新增任何文件/网络工具权限），也未假设系统提示词 API。
- 任务卡片投影是**白名单字段**，故意不投 `checklist/implementation_scope/verification_plan/status_note` 等长文本（避免把项目其它资料倾倒给角色）；若某次运行确需这些字段，需要显式的新授权与新设计，而不是放宽投影。
- 送达内容不含项目规则的**再解释**：宪法正文原样送达，宿主不替角色做规则解释，也不因「动态任务声称改宪法」而改写固定规则（固定规则只来自资产 + 根契约，确定性门禁未放宽）。
- 读取边界只到**已授权项目目录**；越界一律失败关闭。

---

### CTB-04 终态不可被底座失配复活

**根因（复核报告）**：新增的版本失配检查先于恢复请求的运行状态检查；对已完成运行调用 `continue`，只因加载了另一摘要就把 `completed` 写成 `paused`。

**代码（本轮）**：

- `service.ts:590 resumeLocked`：**终态先判**——`run.state === "completed" || "failed"` 立即抛 `INVALID_INPUT` 并**零写入**（不写 pause、不写 resume、不写事件、不写派发、不占预算、不改团队 owner）；随后才做底座/视图失配检查。
- `packages/maef-orchestrator/src/store.ts`：`commitPause` / `commitResume` / `commitIntent` / `commitReport`（:895、:931、:961、:985）各加**终态守卫** `assertNotFinal(run)`（:1279），从存储层封死「只补一处分支、其它入口仍可改写终态」的可能。
- `service.ts:1520 planNext`：终态运行**不重建**后续计划（`if (run.state === "completed" || run.state === "failed") return false;`）。
- 合法路径保持原语义：合法暂停运行遇到资产失配仍**阻塞且零发送**；合法原版恢复仍**通过**。

**忠实反例（CTB-04 组，3 项）**：

| 反例 | 修复前 | 修复后 |
|---|---|---|
| 完成运行（completed）用**不同底座绑定**恢复，`continue` / `retry` / `abandon` 等无效请求 | 返回 `paused` + `baseline_version_mismatch`，篡改历史终态 | 三者全部**拒绝**，终态仍为 `completed`，无新增派发/预算占用/团队 owner/有业务效果的恢复记录 |
| 宿主再次驱动一个已结束的运行（advance） | — | 终态不被复活，不重建计划 |
| 合法暂停运行遇到资产失配 | 阻塞 | 仍阻塞，且**零发送** |

**退出码**：见 §3。

**限制**：
- 终态守卫是**状态机层面的**：它保证「已完成的运行不会被恢复类请求改写」，但不追溯修正历史上（在本包之前）已被错误写成 `paused` 的运行记录——本包未做历史数据迁移。
- `abandon` 对 `unknown` 派发仍保留原语义（派发保持 unknown，session 仍绑定运行），这是既有合同行为，不因终态守卫而改变。

---

## 2. 「快照保持原版」与「重启加载后失配」的实际行为（口径澄清）

复核报告 §「口径澄清」要求交付报告说明失配检测的时机，**不新增实时文件监听**。本轮行为如下（代码即上文）：

1. **同一宿主持有已加载快照**：磁盘上的资产文件变化**不会**自动刷新、**不会**自动暂停、**不会**改变已发出的消息。宿主继续使用它加载时读到的内容——这正是「不静默换版」。
2. **失配检测发生在两处，且都在发送之前**：
   - 加载另一版本的资产后**新开/继续**一次运行绑定检查（底座三元组 + 角色视图摘要）；
   - 宿主**重启后**恢复一个在途运行时，重新读取契约与项目规则、与运行库中的绑定摘要逐一比对。
3. **因此**：同一进程内「磁盘被改了但快照没变」**检测不到**，也不会触发暂停；只有当宿主**加载了另一份资产**（重新启动、或显式指向另一 `policy_dir`）或**重启后恢复**时，失配才被检测并显式阻塞。
4. 本轮**没有**新增文件监听、轮询、mtime 比较或任何后台检查；「实时侦测磁盘变化」**不是**本包能力，交付口径不得如此宣称。

一句话：**快照保持原版 = 不静默换版（靠绑定摘要在恢复时把关）；重启加载后失配 = 显式阻塞（绝不悄悄发新格式）。**

---

## 3. 真实退出码（本轮实测）

以下均为本轮**真实运行**的退出码，非引用前一轮：

| 命令 | 退出码 | 关键读数（真实输出） |
|---|---|---|
| `pnpm run typecheck` | **0** | `tsc -b tsconfig.build.json --force` 无诊断 |
| `pnpm run lint` | **0** | `eslint packages tests --max-warnings 0` 无问题 |
| `pnpm run security` | **0** | `dependency audit: passed`；`security gate: no obvious secret findings` |
| `pnpm run test` | **0** | **39 个文件 / 607 项通过**（本轮前 38 / 576，+1 文件 +31 项 = 新增 `baseline-fix.test.ts` 24 项 + 入口点 `work-loop-cli.test.ts` 6 项 + 受影响既有文件 `recovery.test.ts` 1 项「refuses a resume of a run that is over」） |
| `pnpm run test:integration` | **0** | **7 个文件 / 69 项通过** |
| `pnpm run verify` | **0** | 构建产物生成成功（`dist/gui-experimental.cjs`） |
| `python scripts/validate-kit.py` | **0** | `schemas_meta_valid 13` / `positive_fixtures 13` / `negative_mutations_rejected **108**`（本轮前 96，+12）/ `task_cards **15**`（本轮前 14，+本包任务卡 `B1-S1-J`）/ `required_acs 17` / `dependencies acyclic` / `runtime_tests NOT_RUN` / `sop_L4 NOT_RUN` / `human_approvals PENDING` |
| 固定 SOP `python .sop/runtime/sop.py sync --stage L2` | **0** | 见 §5 |
| 固定 SOP `audit --stage L2` | **0** | 见 §5 |
| 固定 SOP `check --stage L2` | **0** | 见 §5 |
| 固定 SOP `guard --stage L2` | **0** | 见 §5 |
| 固定 SOP `verify` | **0** | 见 §5 |

**新增针对性测试的自身读数**（`packages/maef-orchestrator/tests/baseline-fix.test.ts`，**24 项全绿**）：CTB-01 **8 项**、CTB-02 **5 项**、CTB-03 **8 项**、CTB-04 **3 项**。入口点 `tests/integration/work-loop-cli.test.ts` 新增「the refusals of the asset and of the project rules」**6 项**（资产/规则被拒时零会话、零 prompt、无 `work-loop.db`）。

**本轮改动对既有断言的影响**：既有 `baseline.test.ts` / `baseline-delivery.test.ts` / 入口点测试因资产结构版本 0.1.0→0.2.0、信封契约 0.3.0→0.4.0、以及测试夹具现在必须显式写出自己的批准锚点而同步更新；**放宽标准的行为没有发生**——被改的是「旧断言里写死的版本号与「资产可无锚点加载」这一已被复核判定为缺陷的前提」，判定标准本身（拒绝规则、失败关闭、零副作用）只被**加强**。逐条关系：

| 旧断言 | 现在 | 与原合同的关系 |
|---|---|---|
| 资产 `schema_version = 0.1.0` | `0.2.0` | 结构契约新增必填 `effective` 块与 `project_rules[].kind`；**正文含义不变**，合同允许「说明版本和兼容，保持单一来源」 |
| 信封 `schema_version = 0.3.0` | `0.4.0` | 新增必填 `project_rule_views`；宿主拒绝其它版本（有意失败关闭） |
| 夹具「资产可无锚点加载」 | 夹具必须写出自己的锚点 | 这正是 CTB-01 的根因（无核对锚点），旧断言编码的是被复核否定的行为，**不是**放宽 |
| 角色↔契约只检查「文件存在」 | 必须等于宿主为该角色解析的契约且形状可解析 | CTB-02 的验收原文：「验证角色引用适合其职责和宿主实际解析格式，不能只判断文件存在」 |
| 恢复只比对底座三元组 | 另比对角色视图与契约摘要 | CTB-02 的验收原文：「固定本次运行所依赖的实际契约/角色视图内容身份」 |
| 项目规则只转发路径 | 投递正文 + 来源 + 摘要；账本只投本任务卡片 | CTB-03 的验收原文：「不把路径转发算作送达」 |
| 恢复先查底座失配 | 终态先判，失配检查在后 | CTB-04 的验收原文：「先正确判断恢复请求是否合法，终态运行不得因新的规范检查转成 paused/active」 |

---

## 4. 未运行项与受信边界（原样报告）

**本包新增/实测量**：

| 项 | 数量 |
|---|---|
| 新增原生 Session | 0 |
| 新增原生运行时实例 | 0 |
| 模型 / Provider 请求 | 0 |
| 真实提示（真实模型提示） | 0 |
| 真实凭据读取 | 0 |
| 用户会话盘点 | 0 |
| Desktop 注册 | 0 |
| 新增依赖 | 0 |
| 新增 provider | 0 |
| 真实工具回合负例 | 0 |
| Git commit / push / publish / deploy / production access | 0 |
| 旧 native lab 账本读写 | 0 |

**NOT_RUN（本包不关闭）**：真实三角色互操作（真实实例 / Session / 提示 / 模型）；deny-all 的真实拦截（独立工具回合负例）；真实模型是否遵守底座；实际账户扣减与 Token Plan 套餐容量观测；BR-08。

**合成通过 ≠** 真实模型遵守底座成立、真实三角色能力成立、权限隔离成立、套餐容量成立。独立分发包携带 `policies/` 与 `schemas/` 的行为**未在本轮独立验证**，不将仓库内运行外推为发布包验证。

**摘要口径（权威，逐条）**：

| 对象 | SHA-256 |
|---|---|
| 获批审阅原文 `docs/proposals/CODING_TEAM_BASELINE-0.1-review.md` | `dfb318a1790f5f413083c55f2e11d7373dfe928c22ec62d9e9d4e34b3671143e`（**字节未变**） |
| 资产**规范内容**摘要（`normativeContentDigest`） | `56f177aa64b2dfeb3b8e4401cd3baf85dfd810acee87e9008b5ffcf73aba7ef3` |
| 资产**文件**摘要 `policies/coding-team.json` | `10f38048610d664b874e05a9f4cde3faaffb97858e2a5cf24aa3ac0f12a10ac2` |
| 批准锚点文件摘要 `policies/coding-team.approval.json` | `b463456095ea33cf122237e01f82da261b2cc9db48a91e48552312b393f9a014` |
| 示例投递内容摘要 | `5a22298090ee80f582ddc85bb227ee402af0a98b39f4f7ac024b36a904131f25` |

**资产文件摘要的沿革（必须说明，避免把中间态当最终态）**：复核报告记录的旧字节摘要 `683fa2d0fc1973e6ef176fa9da244793c5f529c2a1924d88a5b9523a5e6c63c6` → 本轮中间态 `c7453e20…` → 当前 **`10f38048…`**。旧摘要与中间摘要**均已作废**，不得再被引用为生效资产。

**正文含义未变的核对**：本轮对资产的改动仅为**结构性元数据**——新增 `effective` 块、给 `project_rules` 每项加 `kind`、结构契约 0.1.0→0.2.0；共同八条正文与三个角色的职责/必须做到/禁止/最低交付**逐字未改**（已按 `source.normalization` 记录的迁入规则核对：与获批正文的差异仅为『必须做到』按数组次序承载、禁止项按分号拆分为条目，未增删任何词语）。获批审阅原文文件**保持字节不变**。

---

## 5. 受控记录同步

本包在受控记录里只登记**实际发生的批准与修复事实**，未自签底座升级、产品验收或扩大 release 范围。

| 受控记录 | 本轮写入 |
|---|---|
| `.sop/tasks.json` | 新增任务卡 **`B1-S1-J`**（`status: in_progress` / `verification: partial`）：登记四项修复的逐条 checklist（CTB-01…04 为 `completed`；真实三角色互操作、deny-all 真实拦截、真实模型遵守与套餐容量为 `not_run`）、实际退出码、NOT_RUN 项、implementation_scope、验证计划、status_note、defer_reason、next_action。**`release.required_task_ids` 仍为 `["B1-S1"]`（未扩大）**；`B1-S1` 保持 `blocked/blocked`；NWL-01…NWL-11 保持关闭；旧 9/4 原生预算偏差原样保留未追认。 |
| `.sop/docs/design.md` | 追加「2026-11-17 追加：Coding 团队底座独立复核修复包（CTB-01…CTB-04）的设计与实测」一节（事实登记：锚点与生效核对、契约适用性与固定视图身份、项目规则送达、终态优先、口径澄清、实测与摘要）。 |
| `.sop/docs/risk.md` | 追加「……的风险、残余与本轮实测范围」一节：**R-NW-33…R-NW-38**（锚点需同步、规范摘要覆盖范围是白名单、视图绑定使在途运行被项目规则修订打断、契约适用性是结构性判定、终态守卫不追溯历史、快照不刷新 ⇒ 磁盘变化检测不到）与本轮实测范围、口径提醒。 |
| `.sop/reviews/design.md` | 追加「范围变更登记（2026-11-17，Coding 团队底座独立复核修复包 CTB-01…CTB-04）」：依据**负责人转交的执行合同原文**，逐项列出 design.md / risk.md 的正文变化与新 SHA256，`requirements/glossary/architecture/api-contract/data-migrations/constitution/research` **未改动**（沿用），并写明本次登记**不代表** acceptance/release 复核、push/发布/部署/生产访问、Desktop 注册、真实三角色任务、底座升级批准或把 B1-S1 标记为已完成。**没有伪造人工批准。** |
| `.sop/state.json` | 因 design/risk 正文变化导致复核范围变化（`design` scope_sha256 由 `06a55c2f…` 变为 **`c3e6f8b6f5a7221e52a585ad669fc3c08847110ea8b3687e1bdcf5430b539e70`**），已把 `reviews.design` 重新绑定到该范围与新的 `.sop/reviews/design.md` 摘要 `ab7bed433b7ee50554f1940fb82bc01a9ee41e4f6cdf1144171f32814bafea4e`，并在 decision 中只转述**已转交的执行合同**。 |
| `docs/PROJECT_STATUS.md` | 追加本包交付段落（四项修复要点、口径澄清、权威摘要、真实退出码、边界与下一步）。 |

**固定 SOP 收口**：因本包改动了 `.sop/docs/design.md` 与 `.sop/docs/risk.md`，首次 `check --stage L2` 与 `guard --stage L2` **退出 1**（`复核范围已变化: design`）。已按上表登记范围变更并重新绑定 `.sop/state.json` 的 `reviews.design`，**没有**伪造人工批准（登记只引用负责人转交的执行合同）。收口后实测：`sync --stage L2` **0**、`audit --stage L2` **0**、`check --stage L2` **0**、`guard --stage L2` **0**、`verify` **0**。

---

## 6. 待负责人决定（不代填）

1. 是否认可本包 CTB-01…04 的实现与合成证据（`docs/reviews/MAEF-coding-team-baseline-review-fix-result.md` + `packages/maef-orchestrator/tests/baseline-fix.test.ts` + `tests/integration/work-loop-cli.test.ts`）。
2. 是否签发**真实三角色互操作**包（严格 5 次宿主派发；实例/目录/有效期/额度由负责人填齐。5/9 是宿主逻辑派发预算，不等于上游请求数或套餐扣量）。
3. 是否另行签发**工具回合负例**与**套餐容量观测**。
4. 是否把底座纳入 release 验收范围（当前 `release.required_task_ids` 仍为 `["B1-S1"]`，本包**未扩大**）。
5. 是否批准「未来版本须由人写新批准锚点」这一流程（锚点文件由人写、由人复核；宿主不写、不自算批准）。

在负责人给出上述决定前：**不启动真实运行、不改 release 必需列表、不动 B1-S1 状态、不提交或发布、不新增 provider 或依赖**。本包完成即停在**独立复核点**。
