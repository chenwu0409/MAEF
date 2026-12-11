# 工作流修复包 2 结果：预算、完成边界与持久阶段收口

日期：2026-11-17（Asia/Shanghai）。项目 F:/projects/MAEF，b1-dev，HEAD `ea65e43` + 当前未提交/未跟踪工作区。执行者：OpenCode（唯一代码写入者）。范围依据：负责人批准并转交的 `docs/tasks/MAEF-work-loop-repair-2.md`。缺陷来源：`docs/reviews/MAEF-work-loop-repair-1-review.md`（S7–S9 / R8–R12）。

本轮未提交、未 push、未发布、未部署、未访问生产、未新增第三方依赖、未扩展 `SessionAdapter`、未修改 OpenCode 本体或固定 SOP 引擎。
**本轮新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、用户会话盘点 0**；未注册 Desktop 插件，未写 `~/.maef/panel-scope.json`。原生消息协议探针**只写了草案**，未执行。

## 0. 结论

- 评审的 **8 条编号缺陷（S7–S9 / R8–R12）** 的可复现路径**全部关闭**，每条都有**行为测试**与**真实退出码**；评审已执行的 4 行复现（budget0 发 1→0；stop+running 被 completed→不得 completed；最终回复跨截止 completed→应保留暂停/未知；汇总提交后中断 active 无工作→应明确收敛）逐行转成测试，另加 E/F 负例与多断点/分页/状态交错测试。
- **这仍然是替身（合成）层的通过，不等于三角色真实协作验收。**
- B1-S1 仍 `blocked/blocked`，`release.required_task_ids`/`required_ac_ids` 未扩大，未代签任何人类批准或安全例外；旧的原生会话预算偏差（至少 9 个 / 上限 4）原样保留、未追认。

## 1. 接收快照

- HEAD：`ea65e43`（`ea65e438f4471e2ed972761e00bb12cb83e0542c`），分支 `b1-dev`。
- 工作区：接收时已有 **21 个修改文件与 36 个未跟踪路径**（修复包 1 的实现 + 另一条线（GUI/插件）的改动）。**全部保留**，未 `reset`、未 `clean`、未 `checkout`；本轮只动了合同允许的路径（`packages/maef-orchestrator/**`、根 work-loop 契约、`tests/fixtures/work-loop-host.ts`、`tests/integration/work-loop-concurrency.test.ts`、`scripts/validate-kit.py`、文档与受控 SOP 记录），GUI/插件那批文件**未被本轮触碰**。
- 评审指纹核对一致（说明评审针对的正是本轮所改的代码）：`service.ts` `BE076A39…5A10A`、`store.ts` `F5F8BBB4…3D24`、`attribution.ts` `53AA9432…71BA`（本轮修改前的值；改后指纹见 §6）。

## 2. 本轮改动面

| 类别 | 文件 | 说明 |
|---|---|---|
| 期限 | `packages/maef-orchestrator/src/deadline.ts` | 新增 `withDeadlineAt`、`remainingMs`、`deadlineSpent`、`DeadlineBudget`；超时有理由（`request_timeout` / `run_deadline`） |
| 归属 | `packages/maef-orchestrator/src/attribution.ts` | 期望正文必填并逐字比对；绝对截止贯穿整轮；完成前核对执行静止/稳定边界 + 尾部复读 |
| 存储 | `packages/maef-orchestrator/src/store.ts` | 初始预算在同一事务内校验；预算不变量；`commitIntent`/`commitReport`/`commitPause`/`commitResume`（一个事务一步）；`finishRun` 带明细；故障注入钩子 |
| 宿主 | `packages/maef-orchestrator/src/service.ts` | 截止门禁、观察事件、原子转换、幂等恢复 `planNext`、`no_progress` 明确阻塞、`resume` 运行时校验 |
| 错误 | `packages/maef-orchestrator/src/errors.ts` | 新增 `LOCAL_WRITE_FAILED` |
| 替身 | `packages/maef-orchestrator/src/fakes/fake-port.ts` | 新增执行状态模式（`idle`/`running`/`unknown`）、状态读取失败/超时、状态读取时注入消息、`onRead` 钩子、`rewriteInput` 钩子 |
| 根契约 | `schemas/work-loop-run.schema.json` | `budget.total` 由 `minimum: 0` 收紧为 `minimum: 1` |
| 包内测试 | `packages/maef-orchestrator/tests/repair2.test.ts`（新，34 项）、`store.test.ts`（+2）、`attribution.test.ts`（机械补 `expectedBody`） | 见 §4 |
| 集成 | `tests/fixtures/work-loop-host.ts`（新增 `advance-one`/`drive` 命令、消息时间改为按会话序号单调）、`tests/integration/work-loop-concurrency.test.ts`（+1 真实子进程停止恢复测试） | 见 §5 |
| 契约校验 | `scripts/validate-kit.py` | 新增 3 条负例（77 → **80**） |
| 草案 | `docs/tasks/MAEF-native-message-probe-draft.md`（新） | 原生消息协议探针草案，**未执行** |

未触及：`SessionAdapter`、固定 SOP 引擎、其他包的应用代码、GUI/CLI 产品入口、`~/.maef`、全局插件注册。

## 3. 逐项映射：S7–S9 / R8–R12

证据列的测试均在 `npx vitest run` 中通过（退出码 0，338/338）。

### Standards 轴

| 编号 | 根因（评审实测） | 本轮修复 | 行为测试 |
|---|---|---|---|
| **S7 / P1** 初始预算零仍可派发（`total=0,reservedAtStart=1,sent=1`） | `startRun` 直接插入 cost=1 的初始派发并预留，没有 prepareDispatch 的预算检查 | `store.startRun` 在**同一事务内、写入任何行之前**用 `assertBudget` 校验首派发成本与额度；不足则抛 `BUDGET_EXCEEDED`（明细带 `runId`），**不产生运行/owner/派发/预留**。存储入口自身守住预算：`prepareDispatch` 的额度检查移入事务；`updateRun` 拒绝 `reserved+consumed>total`；`finishRun` 拒绝仍有开放派发的运行。根契约 `budget.total` 收紧为 `minimum: 1` | `repair2.test.ts`「refuses a run whose budget does not pay for the first dispatch」「leaves the project and the team free after a refused start」「refuses a dispatch that costs more than the whole budget of the run」「accepts a budget that pays for exactly one dispatch」；`store.test.ts`「refuses a run whose budget does not pay for the first dispatch」「refuses a budget that is more than the budget of the run」（均断言 `sendCount===0`、无 run/owner/dispatch/reservation、项目未被占用） |
| **S8 / P1** 运行截止没有约束整个读取与结果应用（模拟时钟越过截止后仍 `completed`） | `requestTimeout` 每次都返回完整 `requestTimeoutMs`；`attribute` 把它重复用于输入查询、各分页与执行状态；结果回来后不复核持久 deadline；`reconcile` 也可应用超期结果 | `deadline.ts` 增 `withDeadlineAt`：每次调用的上限取**请求期限与运行剩余时间的较小者**，超时有理由；一次读取轮次（输入查询 → 全部分页 → 执行状态 → 尾部复读）**共享同一个绝对截止**，每次 await 前后重新核对，到期后不再为下一页/下一操作重新获得完整期限。服务在**接收输出 / 应用意图或报告 / 预留派发 / `finishRun` 之前**核对截止与 owner/当前状态；超期只记 `dispatch.late_observation` 并暂停 `wall_clock_exhausted`，**不推进、不完成、不释放团队**，保留原消息键，**零自动重发**。`reconcile` 与 `advance` 同门禁 | `repair2.test.ts`「does not send a message when the run ran out of its time before the send」（`sendCount===0`，派发转 unknown、原因 `deadline_exceeded`、消息键不变）「stops the pagination of an answer when the round runs out of time」「does not apply the result of the final summary when it comes too late」「does not apply a result in a reconciliation after the deadline」「keeps the deadline of a run over a restart」 |
| **S9 / P2** 汇总/暂停提交断点不能恢复（`planNext` 对非 dispatch 意图直接返回，advance 空转 512 次后仍 active） | `insertIntent`、`updateDispatch(completed)`、`finishRun`/`pauseWithIntent` 分别提交；`planNext` 只覆盖 dispatch 分支 | 意图、派发完成/预算结算、运行完成或暂停/下一阶段改为**一个事务**（`commitIntent`/`commitReport`/`commitPause`/`commitResume`；better-sqlite3 嵌套事务用 SAVEPOINT），中间状态不再存在；另保留**幂等本地恢复转换** `planNext`，覆盖 dispatch / summarize / pause 三个分支，只写不发送。`advance` 的 512 次上限**未调大**，但「无进展」不再伪装成推进：运行活跃、无开放派发、无阻塞原因时写 `no_progress` 暂停 | `repair2.test.ts`「writes nothing when the acceptance of a decision fails in the middle」「writes nothing when the acceptance of a report fails in the middle」（注入事务内故障 → 意图/报告**零写入**、派发仍为 sent、预算仍为 reserved、团队仍绑定；重启后**恰好一次**、未重发）「converges a run whose host died between the end of a dispatch and the next step」（→ `closure_incomplete` 暂停）「says that a run cannot go on instead of waiting without a reason」（→ `no_progress` 暂停）「rebuilds the next dispatch of a run whose host died after the decision」 |

### Spec 轴

| 编号 | 根因（评审实测） | 本轮修复 | 行为测试 |
|---|---|---|---|
| **R8 / P1** 会话仍在执行时已接收输出（`result=completed,stateReads=0`） | `attribution.decide` 对最后一条 complete+stop 直接返回 completed，从不查询执行状态 | 完成**必须**核对执行边界：`running` → 等待（`role_still_running`）；`unknown`/状态读取失败或超时 → **不接受为成功**（`execution_state_unknown`）；`idle` 后再做一次**尾部复读**，答案之后又出现新消息 → **边界不稳定**（`boundary_not_stable`）。静止只是**必要的辅助证据**，仍需输入一致、输出归属、分页完整与合法终态（**没有**改成「idle 就完成」）。未静止或状态不明时**不接收报告、不生成下一派发、不释放 owner** | `repair2.test.ts`「waits when the role is still working」「refuses an answer when the state of the session is unknown」「refuses an answer when the read of the state fails」「refuses an answer when the read of the state runs into the deadline」「refuses an answer when the session shows something after it」（均断言 `reports` 为空、派发数为 1、三个 owner 仍在）；正常多工具回合后的真正终答仍通过（`repair.test.ts`「accepts a role that answers after a tool turn」保持绿） |
| **R9 / P1** 运行墙钟边界失守（多分页累计越界、reconcile 超期、跨截止迟到最终回复） | 同 S8 | 同 S8（绝对截止 + 超期只记观察 + reconcile 同门禁） | 同 S8 的分页越界、最终汇总跨截止、reconcile 已过期三项 |
| **R10 / P1** 已完成派发的 pause/summarize 不能恢复（`state=active,open=0,blockedReason=null,lastDispatch=completed`） | 同 S9 | 同 S9（原子事务 + 幂等恢复转换 + 明确阻塞原因） | `repair2.test.ts`「converges a run whose host died between the end of a dispatch and the next step」「says that a run cannot go on instead of waiting without a reason」；另加**真实子进程**停止恢复测试（§5） |
| **R11 / P2** 精确输入正文核对仍是可选的（任意正文、错 run/task 的 control/assignment 仍可能以同键同 Session 通过） | `checkInput` 只在 `decodeEnvelope` 成功且 kind=assignment 时比较 dispatch_id；解码失败即跳过 | 归属检查**必须**拿到存储中的期望正文（`expectedBody` 必填；空 ⇒ `expected_body_missing` 拒绝）；输入消息必须**逐字**等于该正文（否则 `input_body_mismatch`）；该正文必须能解码（否则 `expected_body_unreadable`，**不再「无法解码就跳过」**）；并命名正确的 run/task/角色/派发（`input_run_mismatch`/`input_task_mismatch`/`input_role_mismatch`/`input_dispatch_mismatch`）。原始正文是**不可信文本**，核对它**不升级为授权** | `repair2.test.ts`「refuses an input that is not the body the host sent」（替身改写输入正文 → 暂停 `input_body_mismatch`、零报告）「refuses a body that names another run / another task / another role / another dispatch」「refuses a body that names other reports」「refuses a body that the host cannot read」「refuses an answer when the host does not know what it sent」 |
| **R12 / P2** 非法 resume action 当成 continue（`resumeLocked` 仅分支 retry/abandon，其余任意值走 continue） | TypeScript 联合类型不能验证运行时 JSON/JavaScript 输入 | `resume` 先**严格校验整个请求**再动作：action 只能是合同枚举 `abandon\|retry\|continue`（未知/缺失/非字符串 ⇒ `INVALID_INPUT`，**不走 continue**）；`dispatchId`/`note` 必须是字符串；请求中**不得有**合同未命名的字段（**自有属性**语义：`__proto__`/`constructor` 一律视为未知字段）。被拒绝的请求**不写事件、不改状态、不动预算**。`retry` 继续拒绝、`abandon` 继续保留 unknown 与占用、`continue` 的备注与状态条件不放宽 | `repair2.test.ts`「refuses an action that is not one of the three of the contract」「refuses a request without an action」「refuses a request whose action is not a string」「refuses a request with a field that the contract does not name」「refuses a request whose action is a name of the prototype」「refuses a request that is not an object」（均断言运行仍暂停、派发数不变、事件数不变、暂停数不变）「still refuses a retry and still keeps an unknown dispatch unknown」 |

## 4. 新增/改写的测试清单

### 4.1 新文件 `packages/maef-orchestrator/tests/repair2.test.ts`（34 项）

| 组 | 测试 |
|---|---|
| 初始预算（S7，4 项） | refuses a run whose budget does not pay for the first dispatch / leaves the project and the team free after a refused start / refuses a dispatch that costs more than the whole budget of the run / accepts a budget that pays for exactly one dispatch |
| 绝对截止（S8/R9，5 项） | does not send a message when the run ran out of its time before the send / stops the pagination of an answer when the round runs out of time / does not apply the result of the final summary when it comes too late / does not apply a result in a reconciliation after the deadline / keeps the deadline of a run over a restart |
| 完成边界（R8，5 项） | waits when the role is still working / refuses an answer when the state of the session is unknown / refuses an answer when the read of the state fails / refuses an answer when the read of the state runs into the deadline / refuses an answer when the session shows something after it |
| 本地阶段（S9/R10，5 项） | writes nothing when the acceptance of a decision fails in the middle / writes nothing when the acceptance of a report fails in the middle / converges a run whose host died between the end of a dispatch and the next step / says that a run cannot go on instead of waiting without a reason / rebuilds the next dispatch of a run whose host died after the decision |
| 输入正文（R11，7 项） | refuses an input that is not the body the host sent / refuses a body that names another run / another task / another role / another dispatch / refuses a body that names other reports / refuses a body that the host cannot read / refuses an answer when the host does not know what it sent |
| 恢复校验（R12，7 项） | refuses an action that is not one of the three of the contract / refuses a request without an action / refuses a request whose action is not a string / refuses a request with a field that the contract does not name / refuses a request whose action is a name of the prototype / refuses a request that is not an object / still refuses a retry and still keeps an unknown dispatch unknown |
| 其他 | 真实子进程停止恢复测试在集成层（见 §5）；`store.test.ts` 另加 2 项预算负例 |

### 4.2 改写的旧测试（如实说明）

**只改了 `packages/maef-orchestrator/tests/attribution.test.ts`（19 项）：每处 `attributeOutput(...)` 调用补了一个 `expectedBody: BODY`，输入消息的默认正文改为同一个 `BODY`。**

- 原因：归属函数现在**必须**拿到期望正文（R11），`expectedBody` 是必填字段。
- **断言本身一条未改**：19 项的期望值、理由、证据字段与之前完全一致（例如仍断言 `input_id_mismatch`、`role_mismatch`、`terminal_state`、`pagination_contradiction` 等）。
- 输入正文的旧默认值是 `"{}"`（一个无法解码的占位符）；现在改为一条真实的 assignment 信封。这**只影响测试夹具**，不改变任何被测行为。

**其余旧测试未改**：`policy`/`contract`/`store`/`workflow`/`recovery`/`repair` 的既有断言逐条保留；`store.test.ts` 只**新增** 2 项，未改旧项。

### 4.3 数量变化（如实报告）

| 项 | 修复包 1 后 | 修复包 2 后 |
|---|---|---|
| 全仓 Vitest | 301 项 / 28 文件 | **338 项 / 29 文件**（**+37**） |
| 其中 `packages/maef-orchestrator` | 117 项 | **153 项**（+36：`repair2` 34 + `store` 2） |
| 其中工作流集成 | 11 项 | **12 项**（+1：真实子进程停止恢复） |
| 工作流相关合计 | 128 | **165**（+37） |
| kit 负例 | 77 | **80**（+3） |
| kit 正例 / schema | 11 / 11 | 11 / 11（未变） |

**新增反例没有靠删除或弱化旧断言变绿**：所有旧正例与旧负例仍在；唯一被触碰的旧测试文件是 `attribution.test.ts`，且只补了入参、断言未变（§4.2）。

## 5. 故障恢复证据

### 5.1 事务内故障（进程内注入）

`store.failNextTransition` 在**事务中间**抛错：事务回滚 → 文件保持故障前的状态。两条用例分别覆盖「接受意图」与「接受报告」的断点：

- 接受意图失败后：运行仍 `active`，派发仍 `sent`，`listIntents` 为 0，`budgetReserved=1`/`budgetConsumed=0`，三个 owner 仍在；新 owner 重启后**恰好 3 条意图、2 份报告**，`sendCount=5` 且 5 个消息键互不相同（**未重发**）。
- 接受报告失败后：零报告，`budgetConsumed=1`/`budgetReserved=1`；新 owner 重启后 Builder 报告**只写一次**（`report.accepted` 事件计数为 1），`sendCount=5`。

### 5.2 真实子进程停止恢复（跨进程）

`tests/integration/work-loop-concurrency.test.ts`「continues a run after the process that started it died」：

1. 第一个**真实进程**（`tests/fixtures/work-loop-host.ts` 的 `advance-one`）启动运行、发出一条消息后**结束**（操作系统释放目录锁）。
2. 第二个**真实进程**（`drive`）接管文件，先 `reconcile`（只读收敛死掉进程已发出的那条派发）再 `advance`。
3. 断言：运行 `completed`；发送文件共 **5 行**且 **5 个消息键互不相同**（无重复发送）；会话所有者列表为空（团队随终态释放）。

### 5.3 期限与门禁

- 发送前最后一刻：时钟在「claim 之后、send 之前」越过截止 → **零发送**，派发转 unknown（原因 `deadline_exceeded`），消息键不变。
- 分页越界：分页的每次 await 前后复核，跨截止后只记 `dispatch.late_observation` 并暂停 `wall_clock_exhausted`，**零报告**、三个 owner 仍在。
- 最终汇总跨截止：运行**不结束**、团队**不释放**。
- reconcile 已过期：只读、不应用，`outcome` 仍为 `still_unknown`，零报告、零新发送。

## 6. 命令与真实退出码（本轮实测，代码定稿后重跑）

| 命令 | 结果 | 退出码 |
|---|---|---|
| `npx vitest run` | 29 个测试文件 / **338 项全部通过** | 0 |
| `npx tsc -b tsconfig.build.json --force` | 成功 | 0 |
| `npx eslint packages tests --max-warnings 0` | 无告警 | 0 |
| `node scripts/security-gate.mjs` | dependency audit passed；no obvious secret findings | 0 |
| `python scripts/validate-kit.py` | `schemas_meta_valid=11, positive_fixtures=11, negative_mutations_rejected=80, task_cards=9, required_acs=17`，`runtime_tests=NOT_RUN`、`sop_L4=NOT_RUN`、`human_approvals=PENDING` | 0 |
| `npm --prefix plugins/maef-desktop-panel run typecheck` | 成功 | 0 |
| `npm --prefix plugins/maef-desktop-panel run build` | 成功（`node.exe :` stderr 块为 Windows/pnpm 已知噪声） | 0 |
| `npm --prefix plugins/maef-desktop-panel run test` | 5 文件 / **52 项**通过 | 0 |
| 固定 SOP：`sync --stage L2` → `audit --stage L2` → `check --stage L2` → `guard --stage L2` → `verify` | 全部通过；`verify` 的全量闸门（build/lint/test/security/integration）全部 passed、`source_unchanged=true`；证据 `.sop/evidence/latest.json` | 0 |

### 关键文件指纹（SHA256，工作区版本）

`src/service.ts` `d50f5429cf848cc09d91b859eefc7991f5f6ee3528c7a88094efc1f1bf5b2cde`；`src/store.ts` `0bc407c85c8a325c7656315d2ec50825cc7fa4a4414238a93a696d0f9cea8dad`；`src/attribution.ts` `e7c2fe7f76c6104ab613eb47548367c5020ba967629388f9c6ac64a29206506f`；`src/deadline.ts` `ebbceb9899e2977f7a7266e33a1a56fd2d1e1c2c4db92f9545558d05c8ed33c6`；`src/errors.ts` `a5a3ebeda16584f1511075a5bbe7673dd118aa3aebd711fc59d74a48e773a3a1`；`src/fakes/fake-port.ts` `e75429b6c899fe8197cd1c0bb214e6b1fcfe9582284f440e10cf70e1c304201d`；`tests/repair2.test.ts` `4b249ccba5c5576d16f42daa3c7cab3212db7874c938b6106b5428e04de44e84`；`tests/store.test.ts` `f7f34e05434cb682f15e930a8014788af8cf18710fe2ffdbb90ba9ddb76ee6c3`；`tests/attribution.test.ts` `2f5c766ba931da3de8f5f3d5d42986d617b2e70e5fc7ee4f6ee81336b43d3f8f`。

### 6.1 受控记录更新（SOP 侧）

| 记录 | 本轮变更 |
|---|---|
| `.sop/tasks.json` | 任务卡 `B1-S1-D` 追加修复包 2 的实现/测试/证据条目与 checklist 项，`status_note` 追加本轮事实，`defer_reason`/`next_action` 指向本结果文档；`release.required_task_ids`/`required_ac_ids` **未变**，`B1-S1` 仍 `blocked` |
| `.sop/docs/design.md` | 新增「工作流修复包 2（预算、完成边界与持久阶段收口）」一节 |
| `.sop/docs/risk.md` | 「验证与残余风险」新增本轮实测范围与全部 NOT_RUN 段落 |
| `.sop/reviews/design.md` | 新增「范围变更登记（2026-11-17，工作流修复包 2）」，登记各文件 SHA256 与新的 design `scope_sha256` = `d3a0f2604e2453145af05139efa359d12a91cc67a410d4c140931b463d1a1f92` |
| `.sop/state.json` | `reviews.design` 的 `sha256`/`scope_sha256` 与 `decision` 追加本轮登记 |
| `docs/PROJECT_STATUS.md` | 顶部追加本轮状态段落 |
| `docs/tasks/MAEF-native-message-probe-draft.md` | 新增：原生消息协议探针草案（**只写不执行**） |

## 7. 本轮 NOT_RUN（不改写成 PASS）

- **原生消息协议探针**：只写了草案 `docs/tasks/MAEF-native-message-probe-draft.md`，**未执行**。没有原生 Session、没有原生消息/模型/权限/取消 API 的真实调用，**没有盘点用户会话**，没有注册 Desktop。草案中的实例、目录、provider-model、Session/消息/墙钟/用量上限、隔离配置与凭据来源、停止与清理方式**均未指定、未代填**，执行需另行授权。
- **原生 2.3.0 上的派发级完成边界**：原生只有**会话级** `session.execution.*` 与 `SessionInfo.time.busy/idle`，**不能**识别「一次派发是否结束」。本轮 C 组的保证是**替身协议下**的；原生上是否成立**保持 NOT_RUN**，不猜原生 API。
- **原生上的归属与分页等价性**：`SessionMessageAssistant` 无父子关联字段、原生 `message.list` 无 `afterId`，「按位置取输入之后的输出」仍是**提议算法**，运行时 NOT_RUN。
- **OS 级工具隔离**：本轮证明的是**控制层拒绝**（范围比较、命令精确匹配、契约拒绝、预算/期限门禁），**没有**操作系统级沙箱或文件系统隔离。
- **Desktop 插件加载与真实 GUI 验收**：需要负责人批准全局插件注册并明确实例与预算。
- **人工授权范围文件在本机实例上的实际效果**：`~/.maef/panel-scope.json` 由人写入，助手不代写；本轮只验证「缺失或非法即一条都不授权」。
- **持久原生数据实例身份（BR-08）**：仍未证明，也不得延伸为生产/发布保证。
- **L3/L4、acceptance/release 复核、独立产品 Guardian 复跑**：均未进行。
- **真实成本/用量**：本包不实现成本计量，不声称硬封顶；不实现自动换模型。
- **预算/墙钟的跨机器时钟基准**：`started_at`/`deadline_at` 以本机时钟为准，跨机器漂移未测。
- **断电级崩溃**：本轮的故障是「事务内故障」与「进程退出」两种；真正的断电（未刷盘）未测。

## 8. 未改变的边界

- 未改初始化幂等/迁移、安全鉴权、Core 原数据库格式、现有 CLI 控制命令、GUI 授权接口；`SessionAdapter` 未扩展，未实现原生 `WorkLoopPort`。
- 未写入用户 `~/.maef`、未注册插件、未改全局配置、未修改固定 SOP 引擎、未修改其他仓库。
- `.sop/tasks.json` 只登记本包工程任务卡；`release.required_task_ids` / `required_ac_ids` 未扩大；`B1-S1` 仍为 `blocked/blocked`。
- 旧的原生会话预算偏差（累计至少 9 个 vs 上限 4）原样保留、未追认；`.sop/evidence/b1-session-binding/budget.json` 未改。

## 9. 剩余缺口与需要负责人决定的事项

1. 复审本包结果（S7–S9 / R8–R12 映射是否可信、`attribution.test.ts` 的入参改动是否接受、根契约 `budget.total` 收紧为 1 是否接受）。
2. **原生 2.3.0 的派发级完成边界仍是缺口**：即使协议探针通过，「原生能否给出派发级静止信号」也未必能回答；工作流 C 组的保证在原生上可能只能靠位置推断。需要负责人决定是否接受这种降级，或要求工作流在原生上另设更强的失败关闭策略。
3. 原生消息协议探针的授权与具体形态（实例/目录/provider-model、Session/消息/墙钟/用量上限、隔离配置与凭据来源、停止与清理方式）——**本轮不执行**。
4. 真实 Adapter 扩展（`WorkLoopPort` → 原生）的接口授权与预算。
5. 面板全局插件注册授权与真实团队创建验收所需的实例/预算。
6. 其余 owner 决定项（签署早期草案 §9 任务；只读盘点现有原生会话；Desktop 插件注册与加载验收等）仍未决。

## 10. 停止点

本包完成后**停止并交回评审**，不提交、不 push、不发布、不部署。到复审通过为止，距离首次受监督自用仍需：**真实原生只读协作验证**（含派发级完成边界的缺口结论），再用三角色完成一张低风险代码任务——两步都未完成前，不得宣称「MAEF 已能开发 MAEF」。
