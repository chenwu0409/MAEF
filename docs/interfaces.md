# MAEF 接口协议正本

> 这份文件是 MAEF 全部对外接口的**唯一可读正本**：每一条接口都写明它的名字、输入、输出、失败与拒收码、幂等与重试语义、实现位置、覆盖测试和真实轮次读数。
> 字段的**唯一来源**是根目录 `schemas/` 下的契约文件与各包的代码；本文件**不复制字段清单**，只写接口的名字、边界、语义与读数，并指向唯一的字段来源。想改字段就改 `schemas/` 或代码，改完本文件与代码对不上时，以代码与 `schemas/` 为准并当场修本文件。

## 怎么读这份文件

- **人读**：只想知道「这个框架对外有哪些口子、每个口子失败时会怎样」的话，读下面的「接口清单」和每一节的头四行就够。
- **模型读**：要调用某个接口时，读那一节的「输入」「输出」「失败与拒收码」「幂等与重试语义」四段，照着填；字段名与类型去它点名的那份契约文件（`.json`）里查，不要凭记忆填。
- **不要做的事**：不要把接口规则抄回提示词或角色规范里。提示词只引用契约编号与路径（见本文最后一节「提示词只引用，不重述」）。

## 接口清单

| 编号 | 接口 | 类别 | 唯一字段来源 | 实现位置 |
|---|---|---|---|---|
| I-01 | 本地控制 API · 登记项目 | HTTP | `schemas/control-api.schema.json` | `packages/maef-core/src/http.ts` |
| I-02 | 本地控制 API · 项目列表 | HTTP | 同上 | 同上 |
| I-03 | 本地控制 API · 发起初始化 | HTTP | 同上 | 同上 |
| I-04 | 本地控制 API · 初始化列表 | HTTP | 同上 | 同上 |
| I-05 | 本地控制 API · 初始化查询 | HTTP | 同上 | 同上 |
| I-06 | 本地控制 API · 对账 | HTTP | 同上 | 同上 |
| I-07 | 本地控制 API · 恢复 | HTTP | 同上 | 同上 |
| I-08 | 本地控制 API · 停止 | HTTP | 同上 | 同上 |
| I-09 | 本地控制 API · 运行时信息 | HTTP | 同上 | 同上 |
| I-10 | 核心宿主 `Core` | 进程内 | `packages/maef-core/src/types.ts` | `packages/maef-core/src/core.ts` |
| I-11 | 编排服务 `WorkLoopService` | 进程内 | `packages/maef-orchestrator/src/types.ts` | `packages/maef-orchestrator/src/service.ts` |
| I-12 | 会话端口 `WorkLoopPort` | 端口 | `packages/maef-orchestrator/src/port.ts` | `packages/maef-adapter-opencode/src/` |
| I-13 | 会话适配器 `SessionAdapter` | 端口 | `packages/maef-core/src/types.ts` | `packages/maef-adapter-opencode/src/` |
| I-14 | 轮次固定入口（CLI） | 进程 | `schemas/round-spec.schema.json` | `packages/maef-cli/src/`、`packages/maef-runner/src/` |
| I-15 | 宿主信封 `work-loop-envelope` | 消息 | `schemas/work-loop-envelope.schema.json` | `packages/maef-orchestrator/src/protocol.ts` |
| I-16 | 编排者的回答 `work-loop-intent` | 消息 | `schemas/work-loop-intent.schema.json` | `packages/maef-orchestrator/src/contracts.ts` |
| I-17 | 角色报告 `work-loop-report` | 消息 | `schemas/work-loop-report.schema.json` | 同上 |
| I-18 | 任务契约 `task-contract` | 文件 | `schemas/task-contract.schema.json` | `packages/maef-orchestrator/src/task-contract.ts` |
| I-19 | 派工范围 `dispatch_scope` | 消息内嵌 | `packages/maef-orchestrator/src/dispatch-scope.ts` | 同上 |
| I-20 | 阶段读数 | 消息内嵌 | `packages/maef-orchestrator/src/stage-reading.ts` | 同上 |
| I-21 | 角色规范资产 | 文件 | `schemas/coding-team-baseline.schema.json` | `packages/maef-orchestrator/src/baseline.ts` |
| I-22 | 轮次说明书 `round-spec` | 文件 | `schemas/round-spec.schema.json` | `packages/maef-runner/src/round-spec.ts` |
| I-23 | 预算授权 `budget-grant` | 文件 | `schemas/budget-grant.schema.json` | `packages/maef-runner/src/` |
| I-24 | 批次计划 / 批次批准 | 文件 | `schemas/batch-plan.schema.json`、`schemas/batch-approval.schema.json` | `packages/maef-orchestrator/src/` |
| I-25 | 交接 `handoff` | 文件 | `schemas/handoff.schema.json` | `packages/maef-orchestrator/src/service.ts` |
| I-26 | 运行记录 `work-loop-run` | 存储 | `schemas/work-loop-run.schema.json` | `packages/maef-orchestrator/src/store.ts` |
| I-27 | 事件信封 `event-envelope` | 事件 | `schemas/event-envelope.schema.json` | `packages/maef-orchestrator/src/` |
| I-28 | 项目清单 `project-manifest` | 文件 | `schemas/project-manifest.schema.json` | `packages/maef-core/src/` |
| I-29 | 代理运行 `agent-run` / 审批 `approval` / 安全发现 `security-finding` | 文件 | `schemas/agent-run.schema.json`、`schemas/approval.schema.json`、`schemas/security-finding.schema.json` | `packages/maef-core/src/` |
| I-30 | 常设授权档 | 文件 | `templates/rounds/standing-grants.json` | `packages/maef-runner/src/` |
| I-31 | 固定门禁运行时的本地扩展（可重放补丁） | 文件 | `scripts/sop-local-extension/manifest.json` | `scripts/sop-local-extension/extension.py`、`scripts/sop-local-extension/apply.py` |

---

## I-01 ～ I-09　本地控制 API（HTTP）

**类别**：进程外调用方（CLI、桌面面板、Web 面板）→ 本机上的 MAEF 核心服务。回环地址，只监听本机，令牌鉴权。

**共同约定**

- 认证：`Authorization: Bearer <token>`，令牌用常数时间比较。**没有令牌或令牌错** → 401。
- 来源：请求的 `Origin` 不在允许名单里 → 403。
- 版本：请求头 `x-maef-api-version` 与服务端 `api_version` 不一致 → 400（`UNSUPPORTED_VERSION`）。
- 请求体上限 **64 KiB**，超出 → 400（`INVALID_INPUT`）。
- **每个响应都带 `api_version`**，调用方据此判断契约是否换过。
- 错误响应的 `code` 取自下面这份固定词表（`packages/maef-core/src/types.ts`）：
  `INVALID_INPUT`、`UNSUPPORTED_VERSION`、`UNAUTHENTICATED`、`FORBIDDEN`、`NOT_FOUND`、`CONFLICT`、`MODE_CONFLICT`、`BINDING_MISMATCH`、`CAPABILITY_UNAVAILABLE`、`VERSION_MISMATCH`、`RECONCILIATION_REQUIRED`、`INTERNAL`。

| 编号 | 名称 | 方法与路径 | 输入 | 输出 |
|---|---|---|---|---|
| I-01 | 登记项目 | `POST /v1/projects` | 请求体：`root`（绝对路径）、`name`（可选） | 201：`{ project: { project_id, root, name } }` |
| I-02 | 项目列表 | `GET /v1/projects` | 无 | 200：`{ projects: [...] }` |
| I-03 | 发起初始化 | `POST /v1/projects/{projectId}/initializations` | 请求体：`mode`（`simple`｜`team`）、`client_request_id` | 201（新建）或 200（复用）：`{ operation, binding, reused }` |
| I-04 | 初始化列表 | `GET /v1/projects/{projectId}/initializations/` | 路径参数：`projectId` | 200：`{ operations: [...] }` |
| I-05 | 初始化查询 | `GET /v1/projects/{projectId}/initializations/{operationId}` | 路径参数：`projectId`、`operationId` | 200：`{ operation, binding }` |
| I-06 | 对账 | `POST /v1/projects/{projectId}/reconcile` | 路径参数：`projectId` | 200：`{ instance, verified, problems }` |
| I-07 | 恢复 | `POST /v1/projects/{projectId}/initializations/{operationId}/resume` | 路径参数同上 | 200：`{ operation, binding }` |
| I-08 | 停止 | `POST /v1/stop` | 无 | 200：停机确认 |
| I-09 | 运行时信息 | `GET /v1/info` | 无 | 200：`api_version` + `adapter`（含 `datastoreIdentity.status`，**恒为 `unproven`**） |

**幂等与重试**

- I-03 用 `client_request_id` 作幂等键，**作用域是项目**：`mode` 不进键。同一个键 + 同样的内容 → 返回**同一个**操作（200，`reused=true`）；同一个键 + 不同的内容 → `CONFLICT`（409）。不同键但项目已有活动实例 → 仍返回原操作，**不新建**。
- I-03 的**创建结果未知时绝不自动重发**。未知只能按**已落盘的会话 id 精确回读**收敛：回读到且约束一致才算确认；404、异常或对不上就继续保持「待对账」，由 I-06 对账、再由 I-07 恢复。
- 查询类接口（I-02、I-04、I-05、I-09）可**有界重试**；写类接口（I-01、I-03、I-07）除幂等键命中以外**不得盲目重试**。

**覆盖测试**：`packages/maef-core/tests/http.test.ts`、`packages/maef-core/tests/core.test.ts`、`packages/maef-core/tests/session-binding.test.ts`、`packages/maef-core/tests/recovery.test.ts`、`packages/maef-core/tests/security-gate.test.ts`、`tests/integration/core-http.test.ts`。

**真实轮次读数**：run-56 至 run-69、meet-us 的 r3–r5 全部经这条接口启动与查询（CLI 的 `maef init`／`maef status`／`maef resume` 走的就是它）。**为这条接口单独做的一次真实轮次读数没有**；最近一次涉及它的真实读数是 r5 的宿主账本（见 I-11）。

---

## I-10　核心宿主 `Core`

**类别**：进程内。CLI、面板、编排服务共用的底座。所有公开方法都在一把**独占锁**（`exclusive()`）后面串行执行。

| 方法 | 输入 | 输出 | 失败码 |
|---|---|---|---|
| `registerProject` | `{ root, name? }` | `Project` | `INVALID_INPUT`、`NOT_FOUND` |
| `listProjects` | 无 | `Project[]` | — |
| `getProject` | `projectId` | `Project` | `NOT_FOUND` |
| `initialize` | `{ projectId, mode, clientRequestId }` | `Promise<{ operation, binding, reused }>` | `INVALID_INPUT`、`CONFLICT`、`MODE_CONFLICT`、`BINDING_MISMATCH`、`CAPABILITY_UNAVAILABLE` |
| `getOperation` | `operationId` | `QueryResult` | `NOT_FOUND` |
| `getActiveInstance` | `projectId` | `InstanceBinding \| null` | `NOT_FOUND` |
| `reconcile` | `projectId` | `{ instance, verified, problems }` | `NOT_FOUND`、`RECONCILIATION_REQUIRED` |
| `resume` | `operationId` | `Promise<InitializeResult>` | `CONFLICT`、`BINDING_MISMATCH`、`VERSION_MISMATCH`、`RECONCILIATION_REQUIRED` |
| `recoverStaleOperations` | 无 | `void`（在启动时清理僵死操作） | — |
| `info` | 无 | 运行时信息 | — |

**幂等与重试**：与 I-03 同一套键规则（见上）。`initialize` 的**未知结果绝不自动重发**；`resume` 要求之前的操作确实落盘，否则 `RECONCILIATION_REQUIRED`。

**覆盖测试**：`packages/maef-core/tests/core.test.ts`、`recovery.test.ts`、`session-binding.test.ts`、`migration.test.ts`、`runtime.test.ts`。

**真实轮次读数**：r3–r5 的每一次初始化与恢复都经过它；r5 的绑定读数是「会话绑定成功、持久化实例可用」。

---

## I-11　编排服务 `WorkLoopService`

**类别**：进程内。编排者 → 构建者 → 复核者这条链路的宿主。

| 方法 | 输入 | 输出 | 说明 |
|---|---|---|---|
| `start` | `WorkLoopStartInput` | `RunStatus` | 起一轮 |
| `advance` | `runId`、`AdvanceOptions?` | `Promise<RunStatus>` | 推进到下一步 |
| `status` | `runId` | `RunStatus` | 只读当前状态 |
| `reconcile` | `runId` | `Promise<ReconcileResult>` | 与实际产物对账 |
| `resume` | `runId`、`ResumeRequest` | `RunStatus` | 把负责人的话交回同一轮 |
| `grantBudget` | `runId`、`grant` | 预算状态 | 追加授权的预算 |
| `exportRun` | `runId` | `Record<string, unknown>` | 导出这一轮的账 |
| `handoffPack` | `checkpointId` | `HandoffPack \| null` | 交接包 |
| `handoffAcknowledged` | `checkpointId` | `boolean` | 交接是否已被接手 |
| `close` | 无 | `void` | 关服务 |

**失败与拒收码**（`packages/maef-orchestrator/src/errors.ts`，类 `WorkLoopError`）：
`INVALID_INPUT`、`INVALID_INTENT`、`INVALID_REPORT`、`NOT_FOUND`、`POLICY_VIOLATION`、`STALE_REFERENCE`、`BUDGET_EXCEEDED`、`RUN_CONFLICT`、`SESSION_BUSY`、`OWNER_EXISTS`、`STALE_EPOCH`、`UNKNOWN_OUTCOME`、`RESUME_REFUSED`、`DEADLINE_EXCEEDED`、`PORT_ERROR`、`ATTRIBUTION_FAILED`、`LOCAL_WRITE_FAILED`、`SCHEMA_ERROR`、`READ_ONLY`。

**幂等与重试**

- 一轮里的每条消息有**唯一的消息键**，同一个键**永不发送两次**；靠这个键把角色的输出归到它自己的派工上（`ATTRIBUTION_FAILED` 就是归属不上时的码）。
- 角色的回答被契约拒收时，宿主发**一次**补正（`repairNote`），同一角色的补正次数有上限（`MAX_REPAIRS_PER_ROLE`）；补正只让角色重答，**不重做已完成的业务成果**。
- 预算不够时**先丢可选项、最后丢规则**，仍不够就暂停等人决定；**未知结果不自动释放**。

**覆盖测试**：`packages/maef-orchestrator/tests/` 下 35 个测试文件（`workflow.test.ts`、`team.test.ts`、`repair*.test.ts`、`stage-reading.test.ts`、`knowledge-reference-repair.test.ts`、`reject-reason.test.ts`、`volume-grant.test.ts`、`batch-plan.test.ts` 等）。

**真实轮次读数（r5，`meetus-004-r5`，beta.10）**：派工 **10** 次——完成 **6**、厂商速率限制失败 **1**、被拒 **3**（拒收码分别是 `knowledge_reference_invalid`、`paused:stage_violation`、`invalid_report`，**都是机器可判的固定码、无空值**）；角色报告 **2** 份（构建者 `delivered` 1、复核者 `approved` 1）；编排决定 4 条；预算用掉 **10/16**；三段退出码 **1 / 1 / 0**；整轮最终 `ok:true`、`completed`。

---

## I-12　会话端口 `WorkLoopPort`

**类别**：编排服务 → 真实会话（OpenCode 顶层会话）。

| 方法 | 输入 | 输出 | 语义 |
|---|---|---|---|
| `send` | `PortSendRequest`：`{ sessionId, messageKey, dispatchId, text, signal? }` | `PortSendResult`：`{ ackId }` | `messageKey` 是这条消息在该会话里的身份，**同一个键永不发送两次** |
| `findInput` | `sessionId`、`messageKey` | 输入消息（或空） | 精确回读 |
| `readMessages` | `sessionId`、`PortReadOptions` | `PortPage`（一页消息） | 分页；**读不完整就是失败**，不当作「读完了」 |
| `executionState` | `sessionId` | `PortExecutionState`：`{ state: idle\|running\|unknown, version?, detail? }` | 会话在动还是在闲；`version` 用来发现会话边界变了 |

**幂等与重试**：靠 `messageKey` 去重；发送结果未知时**先 `findInput` 精确回读**再决定，绝不换个键重发。

**覆盖测试**：`packages/maef-adapter-opencode/tests/work-loop-port.test.ts`；编排侧见 `packages/maef-orchestrator/tests/team.test.ts`、`recovery.test.ts`。

**真实轮次读数**：r5 的 10 次派工全部经这个端口；r4（beta.9）只发出 **2** 次派工、**0** 份报告就被框架自己的绑定守卫掐停。

---

## I-13　会话适配器 `SessionAdapter`

**类别**：核心宿主 → 原生会话存储。

| 方法 | 输入 | 输出 | 语义 |
|---|---|---|---|
| `describe` | 无 | `AdapterDescription` | 适配器身份与它知道的原生存储身份 |
| `probe` | 无 | `Promise<AdapterProbe>` | 能力探测，**不得产生副作用** |
| `createTopLevelSession` | `{ sessionId, directory, agent, title }` | 顶层会话 | `sessionId` 由核心生成、落盘后**原样传给原生运行时**，好让回读能精确命中 |
| `getSession` | `sessionId` | 会话记录 | 精确回读 |

**幂等与重试**：**创建未知时不得重建**——按已落盘的 `sessionId` 回读；回读不到就是未知，不是「没建过」。

**覆盖测试**：`packages/maef-core/tests/session-binding.test.ts`、`packages/maef-adapter-opencode/tests/identity.test.ts`。

**真实轮次读数**：r3–r5 每次开跑都创建三个顶层会话并精确回读成功；r5 的三个角色各自交出了自己的报告。

---

## I-14　轮次固定入口（CLI）

**类别**：人 → 宿主。固定四段：**prepare（备料）→ 负责人批准 → plan（无副作用核对）→ run（开跑）**。

| 入口 | 输入 | 输出 |
|---|---|---|
| `maef work-loop prepare` | `--spec <草稿>`、`--request <原始需求文件>`、`--role-models/--choice-source` 或 `--provider/--model` | 冻结的备料摘要 |
| `maef work-loop approval` | `--spec <冻结件>`、`--owner-words`、`--answer-source`、`--out` | 批准记录（**如实转录负责人的答复**） |
| `maef work-loop plan` | `--spec`、`--approval` | 无副作用的核对结果 |
| `maef work-loop run` | `--spec`、`--approval` | 一轮的执行与证据 |
| `maef work-loop resume` | `--spec`、`--approval`、`--note "<负责人的话>"` | 把话交回同一轮 |
| `maef work-loop report` | `--spec`、`[--run-id]`、`[--format]` | 轮次报告 |
| `maef work-loop status` | `--run-id`、`[--format]` | 轮次状态 |
| `maef work-loop check-output` | `--role`、`--file <草稿.json>` | 角色回答是否符合契约 |
| `maef work-loop budget-status` | `--run-id` | 预算读数 |
| `maef work-loop evidence` | `--spec`、`[--format]` | 角色声称的对照运行时记录 |
| `maef work-loop requests` | `--spec`、`[--format]` | 角色对白名单外命令的申请清单 |
| `maef work-loop command-scope` | `--spec`、`--command` | 一条命令是否在授权面内 |
| `maef work-loop package` | `--profile <常设授权档>`、`--run-id` 等 | 可重复的运行包 |
| `maef work-loop recompute` | `--spec`、`--baseline`、`--project-dir`、`--out` | 复算结果 |
| `maef work-loop grant-check` | `--spec`、`--profile`、`[--facts]` | 授权档的机械校验 |
| `maef work-loop batch validate|show|next` | `--plan`、`[--state]`、`[--approval]` | 批次计划校验／进度／下一张卡 |
| `maef build-control report|resume|decision-draft` | `--spec`、`--decision` 等 | 薄 Build 的报告／续跑／决定草稿 |
| `maef build-gate / build-context / build-handoff` | `--project` 等 | 门禁读数／按任务的账本读数／接续包 |
| `maef context-payload / efficiency / quota probe / model status` | 见 `packages/maef-cli/src/cli.ts` | 上下文占用与用量／效率读数／上游额度探测／模型偏好 |

**退出码**：`0`＝完成，`1`＝没做完，`3`＝被拒绝。**这不是随意的约定**，测试与脚本都按它判。

**幂等与重试**：prepare 冻结备料，plan 无副作用，run 才动真格；**续跑走同一个 `run_id` 与同一把键**，不改已冻结的东西。

**覆盖测试**：`packages/maef-cli/tests/` 下 31 个测试文件、`packages/maef-runner/tests/` 下 26 个测试文件、`tests/integration/cli-process.test.ts`、`tests/integration/work-loop-cli.test.ts`。

**真实轮次读数**：run-56、run-58、run-62、run-66r2、run-68、run-69，以及 meet-us 的 r3–r5，全部走这一组固定入口。

---

## I-15 ～ I-17　宿主与角色之间的消息契约

| 编号 | 名称 | 谁发 | 谁收 | 字段唯一来源 | 版本 |
|---|---|---|---|---|---|
| I-15 | 宿主信封 `work-loop-envelope` | 宿主 | 角色 | `schemas/work-loop-envelope.schema.json` | 0.6.0 |
| I-16 | 编排者的回答 `work-loop-intent` | 编排者 | 宿主 | `schemas/work-loop-intent.schema.json` | 0.2.0 |
| I-17 | 角色报告 `work-loop-report` | 构建者／复核者 | 宿主 | `schemas/work-loop-report.schema.json` | 0.4.0 |

- **I-15 有三种**：契约信封（把人的任务原文交给编排者）、控制信封（把已有的报告交给编排者决定）、派工信封（把指令交给构建者或复核者）。每种都带 `role_profile`，`role_profile.output_contract` 里带着**该角色自己的回答契约**（`schema_id`、`schema_version`、`required_fields`、`field_limits`、`enums`、契约原文）——**这是「接口随消息送达」的机制**：角色不需要去别处找自己该填什么。
- **I-16**：编排者的决定。`decision` 取值与 `plan` 的结构以契约文件为准；`instruction` 的长度上限是 **5200**（目标 4000，允许 30% 余量），`files` 只表示**申请写入**，`read_files` 只引用**既有读面**。
- **I-17**：构建者与复核者的交付。版本 0.1.0 的字段是四个（`outcome`／`summary`／`artifacts`／`findings`），0.2.0 加了五个可核验字段，0.3.0 把发现写成**对象**并给复核者加了验证计划，0.4.0 加了**「本轮无需交付」的说明形态**。**版本不同、字段不同**，宿主按角色被派的**那一版**校验。
- **I-17 的 0.4.0 说明形态**：`outcome` 的取值里多一个 `no_delivery_required`——**本轮确实不需要交付**（不是「交付了但没改动」）。写这个取值时必须同时写 `no_delivery` 这个对象，它有三个必填字段：`reason`（为什么本轮不需要交付）、`review_target`（请谁／评审什么）、`acceptance_basis`（凭什么认为不需要交付）；此时 `artifacts` 必须为空。**复核者的报告仍须至少一件 artifact**——「无需交付」是**构建者一侧**的形态。旧版本 0.1.0–0.3.0 的取值集合与必填性**逐字不变**（用 schema 的条件式分别固定），所以按旧版本被派的角色不受影响。

**失败与拒收码**：`INVALID_INTENT`、`INVALID_REPORT`、`SCHEMA_ERROR`；被拒时宿主发**一次**补正，补正说明里点名字段、值与限制，**不重做业务成果**。

**幂等与重试**：一条消息一个键（见 I-12）；补正次数有上限；超限就是拒收并记录。

**覆盖测试**：`packages/maef-orchestrator/tests/contract.test.ts`、`structured-contract.test.ts`、`report-shape-leniency.test.ts`、`repair*.test.ts`、`knowledge-reference-repair.test.ts`、`no-delivery-declaration.test.ts`（0.4.0 的说明形态：11 例）、`packages/maef-adapter-opencode/tests/instruction-contract.test.ts`。

**真实轮次读数**：r5 里被拒的三次派工全部带着机器可判的固定码（`knowledge_reference_invalid`、`paused:stage_violation`、`invalid_report`）；r5 的两份报告是 I-17 的 0.1.0 与 0.2.0 形状。

---

## I-18 ～ I-20　随任务与派工一起交付的东西

| 编号 | 名称 | 载体 | 唯一来源 | 语义 |
|---|---|---|---|---|
| I-18 | 任务契约 `task-contract` | **文件**（不是消息正文） | `schemas/task-contract.schema.json`（0.3.0） | 一次派工的合同：目标、验收条目、读面、写面、命令、网络、期望产物、验证命令、安全默认值、汇报触发条件、三类消息（进度／暂停／交付） |
| I-19 | 派工范围 `dispatch_scope` | 消息内嵌 | `packages/maef-orchestrator/src/dispatch-scope.ts` | 每个角色**实际**的读／写／命令面；空数组表示「没授权」，不是「没提」 |
| I-20 | 阶段读数 | 消息内嵌（附注或任务输入的一节） | `packages/maef-orchestrator/src/stage-reading.ts` | 宿主自己读出来的：阶段规则、当前该谁上、合法 `knowledge_refs` id 清单；**本轮确实不需要交付时**，读数与编排者职责（I-21 的 0.3.0）指向同一个动作：先交一份 `no_delivery_required` 的说明（I-17 的 0.4.0 形态）再请复核者评审 |

**关键约定**

- **任务契约走文件，不走消息正文**：正文只带一句话、一个索引（路径／摘要／字符数／摘要值／分段指引）和本轮增量。契约正文**由宿主写、由宿主按仓库契约校验**，角色从不自己写自己的契约。
- **上限**：任务输入最多 **20,000** 字符；人的一句话最多 **400** 字符（超过就是「文档」，写成文件并给索引）。
- **信封上限**：单条消息 **80,638** 字符；一轮消息总量 **508,009** 字符；**超限是 fail-closed**——宿主不截断、不缩短、不照发，轮次停下等人决定。
- **复核者的命令清单只有一份，且来自授权档**：宿主从负责人的常设授权档**投影**出复核者的命令清单，写进任务契约的 `allowed_commands` 与 `verification_commands`（I-18 的两栏）。**宿主不改写编排者的指令正文**——指令按负责人批准的长度原样送达（这条是既有不变量）；哪一份清单作数，由**契约索引的分段指引**说明：**以契约的 `allowed_commands` 为准**，指令正文与派工信封里自己写的清单**不作数，也不收窄授权档**。这是 r7 轮的教训（`R-FIX-264`）。唯一来源 `packages/maef-orchestrator/src/guardian-command-grant.ts`（`guardianCommandGrantOf`／`guardianCommandGuidance`）。

**覆盖测试**：`packages/maef-orchestrator/tests/task-contract` 相关用例在 `contract.test.ts`、`workflow.test.ts`；`stage-reading.test.ts`（9 条）；`packages/maef-runner/tests/gate-e6-task-length.test.ts`；`packages/maef-orchestrator/tests/guardian-command-grant.test.ts`（4 条：契约清单来自授权档、指令原样不改写、索引指引说明哪份清单作数、构建者侧不受影响）。

**真实轮次读数**：r5 证明**规则不随消息送达时角色只能猜**——编排者连错两次（一次填错 `knowledge_refs`、一次跳过构建者），代价是一次尝试、2/16 预算、约 2.5 分钟模型调用作废、白花两段续跑与 4 次派工预算，并撞上厂商速率限制。beta.11 加的 I-20 在合并轮 `meetus-004-r6`（2026-12-02）里**第一次拿到读数**：派工 **5 次全部完成**、暂停 **0**、被拒 **0**、失败 **0**，**没有**出现 r5 那两种被拦的情况（`docs/reviews/2026-12-02-meetus-004-r6-round-result.md`）。**但那是「没有犯错」的读数，不是「规则被读懂」的读数**——I-20 的规则正文直到 0.3.0 才写进编排者自己的规范（I-21）。

**r7 的读数（2026-12-02）**：编排者派给复核者的指令里**手写**了「只可用这五条」的清单，而业务仓常设授权档与本轮配置的复核者清单**都是 7 条**（多出 `file-digest.cmd`、`search.cmd`）；复核者按指令的认知直接运行了那两条（只读），运行时权限层**没有拒绝**（那两条本就在批准清单里），并同时提交了 2 条 `command_requests`（宿主只记录、不运行）。复核者自己如实披露了偏差，且判定结论不依赖那两条命令的输出。根因在**派工指令生成这一侧**——清单没有取自授权档。修法就是上面那条约定（宿主投影进契约的两栏，由索引指引说明哪一份清单作数，**指令正文不改写**），覆盖用例 4 条全过。负责人 2026-12-02 另答复放行这两条命令（记录 `docs/approvals/2026-12-02-guardian-command-release.json`），**业务仓那份授权档未改**。

---

## I-21 ～ I-30　规范、文件与存储

| 编号 | 名称 | 作用 | 唯一来源 | 覆盖测试 |
|---|---|---|---|---|
| I-21 | 角色规范资产 | 三个角色的职责、禁止项、交付要求、团队共同规则；每轮按**版本＋摘要**绑定 | `policies/coding-team.json`（**0.3.0**）＋ `policies/coding-team.approval.json`（批准锚点） | `packages/maef-orchestrator/tests/baseline*.test.ts`、`packages/maef-adapter-opencode/tests/standing-grants.test.ts` |
| I-22 | 轮次说明书 `round-spec` | 一轮的全部冻结参数（端口、目录、角色、预算、证据目录、尝试账本…） | `schemas/round-spec.schema.json` | `packages/maef-runner/tests/round-spec.test.ts` |
| I-23 | 预算授权 `budget-grant` | 负责人**显式**追加的预算（派工数、时长、到期） | `schemas/budget-grant.schema.json` | `packages/maef-orchestrator/tests/volume-grant.test.ts`、`packages/maef-cli/tests/resume-grant-release.test.ts` |
| I-24 | 批次计划／批次批准 | 一批任务的范围、预算、可数停止条件与负责人的一次批准 | `schemas/batch-plan.schema.json`、`schemas/batch-approval.schema.json` | `packages/maef-orchestrator/tests/batch-plan.test.ts`、`packages/maef-cli/tests/batch-commands.test.ts` |
| I-25 | 交接 `handoff` | 交接包：交付了什么、验证了什么、没验证什么、风险、下一步 | `schemas/handoff.schema.json` | `packages/maef-orchestrator/tests/checkpoint.test.ts` |
| I-26 | 运行记录 `work-loop-run` | 一轮的完整账（状态、预算、派工、意图、报告、暂停、事件） | `schemas/work-loop-run.schema.json` | `packages/maef-orchestrator/tests/store.test.ts` |
| I-27 | 事件信封 `event-envelope` | 轮次里发生的事，带幂等键与因果关系 | `schemas/event-envelope.schema.json` | `packages/maef-orchestrator/tests/progress.test.ts` |
| I-28 | 项目清单 `project-manifest` | 项目的根、框架版本、SOP、执行方式、适配器与安全设置 | `schemas/project-manifest.schema.json` | `packages/maef-core/tests/migration.test.ts` |
| I-29 | 代理运行／审批／安全发现 | 单次运行记录、审批单、安全发现单 | `schemas/agent-run.schema.json`、`approval.schema.json`、`security-finding.schema.json` | `packages/maef-core/tests/runtime.test.ts` |
| I-30 | 常设授权档 | 负责人一次性批准的读面／写面／固定命令／网络目标，每轮沿用 | `templates/rounds/standing-grants.json` | `packages/maef-adapter-opencode/tests/standing-grants.test.ts`、`packages/maef-cli/tests/grant-comparison.test.ts` |
| I-31 | 固定门禁运行时的本地扩展（可重放补丁） | 让**钉住的**固定门禁运行时（`.sop/runtime/sop.py`，外部件 Vibe0.3.7）也能检查本项目的三份可读正本；这处追加**逐字写成数据**，因此**可逆、可重放**，被冲掉时**机器判红** | `scripts/sop-local-extension/manifest.json`（钉住哪一份文件、代码块在哪、四条锚点式操作）＋ `scripts/sop-local-extension/blocks/checked_documents.py` | `tests/project/sop-local-extension.test.ts`（5 条）、`scripts/validate-kit.py`（结构校验里的「追加在位」断言） |

**真实轮次读数（跨条目）**：r5（beta.10）的账本里有 `run.derived_view_change` 事件 **2242** 条（每条点名 `docs/year-normalization-unification-2026-11-27.md`），写面 `removed` 的 **133** 项**全部**在 `Java/meetus-api/target/**` 下、`outside` 为空、越界 0、运行期违规 0，全量 Maven **636** 条 ＝ 汇总工具 **636** 条。

---

## I-31　固定门禁运行时的本地扩展（可重放补丁）

**类别**：仓库内的**维护件**（不是运行时接口，但有自己的输入／输出／失败口径，因此也在这里登记）。

**输入**：钉住的那份固定 SOP 文件（`sop.py`，Vibe0.3.7，提交 `f70a8d66c0faa4f02762f6e6d4f734957f16aa45`，
逐字 sha256 记在 `scripts/sop-local-extension/manifest.json` 里）＋ 一份清单。

**输出**：`python scripts/sop-local-extension/apply.py --base <固定文件> --out <运行时>` 写出**加了追加**的运行时；
`python scripts/sop-local-extension/apply.py --verify <运行时>` **不写任何文件**，只判在位。

**失败**：底本的逐字 sha256 与清单不符 ⇒ **拒绝**（不猜、不凑）；锚点行在底本里**不恰好出现一次** ⇒ **拒绝**；
撤下追加后剩下的**不等于**钉住的那份文件 ⇒ 判红；重放回去**不逐字等于**运行时 ⇒ 判红。

**幂等与重放**：重放是**幂等**的——对同一份底本重放，结果永远逐字相同；对已经是加了追加的运行时再重放，
脚本**先撤下再重放**，结果不变。

**为什么在这份文件里**：这处追加是本项目对**钉住的外部件**的唯一改动，它决定了固定门禁**看不看**本项目的正本。
写在这里，是为了让「门禁到底看什么」有一个可以查的地方——`.sop/checked-documents.json` 说**什么算必备**，
`scripts/sop-local-extension/` 说**门禁靠什么做到**。

**覆盖测试**：`tests/project/sop-local-extension.test.ts`（5 条：真实仓库判绿、**故意冲掉追加的副本**判红、
**故意改过追加的副本**判红、撤下⇒底本逐字相等、重放⇒逐字还原）；结构校验
`python scripts/validate-kit.py` 里另有一道「追加在位」的断言。

---

## 提示词只引用，不重述

**规则**：接口规则**只在两个地方**写——`schemas/`（字段）与其余代码（语义、词表、上限）。**提示词、角色规范正文、任务书模板都只引用契约编号与路径，不复述规则。**

**为什么**：r5 的根因就是「规则只存在于框架里、角色只能猜」。把规则抄进每一份提示词，会得到第二个会过期的来源；抄得越多，过期得越快，而且没人知道哪一份是真的。

**已做的三件事**

1. 角色规范正文里已经改成引用：「具体字段引用权威 intent 契约，不在此维护第二份 schema」（`policies/coding-team.json`）。
2. 轮次入口模板 `templates/rounds/morgan-led-instructions.md` 里，指令长度不再写死数字，改成指向消息里的 `dispatch_scope` 与根契约。
3. 宿主补正说明里，指令长度的数字改成了指向契约的说明。

**守门**：仓库里有一条**漂移检查**（`packages/maef-orchestrator/tests/interface-drift.test.ts`）——它扫描提示词与角色规范这些**会被送进模型或定义角色职责**的地方，发现里面**写死了接口的数值上限**（而不是引用契约）就判失败。字段清单本身不算漂移：宿主补正说明里的字段清单是**按契约版本分别写死的**（0.1.0 与 0.2.0 的字段本来就不同，抄错版本会让角色陷入无穷补正），这一处由 `structured-contract.test.ts` 守住。

**仍然散落的地方（如实登记）**：`.sop/docs/requirements.md` 的 AC-073 与 `.sop/docs/design.md` 的落点表里写着「4000／5200」。这两处是**需求与设计的记录**，不是提示词，改它们就等于改写历史行；它们的正确性由上面那条漂移检查与契约本身保证。

---

## 真实轮次读数索引

| 轮次 | 包 | 读数 |
|---|---|---|
| `meetus-004-r3` | beta.8 | 构建者交付 1 份、复核者通过 1 份、`MEETUS-AC-009` 成立、全量 **626** 条测试 0 失败 3 跳过；**机器判词仍是失败**（唯一失败步是写面核对：两份上一轮遗留的 `.class` 被 Maven 编译清掉） |
| `meetus-004-r4` | beta.9 | 派工 2 次、报告 **0** 份、预算 2/16、`run` 退出码 **1**；写面核对、只读面核对、范围核对、安装目录核对**全部通过**；失败原因是框架自己的绑定守卫（事实清单的来源文件被改） |
| `meetus-004-r5` | beta.10 | 派工 10（完成 6、厂商速率限制 1、被拒 3）、报告 2、预算 10/16、退出码 1/1/0、最终 `ok:true`/`completed`；`MEETUS-AC-009` 五条逐条成立、另记 2 条 minor；三个角色都没有独立验证人在场（人工验收仍待负责人） |
| `run-71r2`（框架仓自跑） | — | 绑定卡 `B1-S1-AU`／`AC-068`：收口 `state = paused`、预算消耗 10/16、派发 10 次（完成 5／被拒 5）、角色报告 2 份（建设者交付 1／复核者判定 `defect_found`）；构建者交付 1 份报告并改了一处（上游中文额度措辞原读不出）；**复核者独立复核查出一处严重缺陷**：提到套餐名的纯速率限制被判成额度耗尽（登记为 `R-FIX-255`）；**真实模型故障没发生过**，运行期分类与终态暂停仍无读数 |
| beta.11 发行包 | beta.11 | 8,172,064 字节，SHA-256 `e65c0183…c87acfe394`；**搬迁验证 50/50 通过**（`build/release/verification-2026-12-01T03-09-47-991Z.json`）。**beta.11 的两条新行为在真实轮次里还没有读数** |
| `meetus-004-r6` | — | 合并轮（第一次）：派工 5 次全部完成、报告 2 份（构建者交付／复核者通过）、预算 5/16、**厂商调用 0 次**；18 条要验读数里 **10 条成立、1 条部分成立、7 条没取到**；没取到的 7 条里 5 条是「框架当场拒绝并暂停」「用批准的决定继续同一轮」「同一个决定第二次被拒」「状态变了以后原决定被拒」「别的轮次的决定被拒」——那一轮也没有发生暂停；业务侧「年份归一化统一」由复核者独立判成立 |
| `meetus-004-r7` | — | 补取轮（第二次）：派工 5 次全部完成、报告 2 份（修改者交付／复核者通过）、预算 5/24、**厂商调用 0 次**、**暂停 0 次**；8 条要验读数里 **4 条成立**（复核者独立重跑、轮末写面核对、真实厂商额度读数、运行时留痕）、**4 条未取证**（「框架当场拒绝并暂停」「用批准的决定继续同一轮」「同一个决定第二次被拒」「状态变了以后原决定被拒」——这一轮同样没有发生暂停，没有暂停就没有「继续」的对象）；轮末独立复算结论 `clean`（写面之外 0 条、只读面变更 0 条）；真实厂商额度读数 `state=available`（剩余额度仍记「未知」）；**人工验收仍由负责人给出，助手不代签** |
| `meetus-004-r8` | — | 补取轮之二：派工 4 次（第 4 次给复核者，停在 `sent`、没有报告）、报告 1 份（构建者交付）、预算消耗 3/24、**厂商调用 0 次**、**暂停 0 次**；12 条要验读数里 **3 条成立**（轮末写面核对、真实厂商额度读数、运行时留痕）、**9 条未取证**（「用批准的决定继续同一轮」「同一个决定第二次被拒」「状态变了以后原决定被拒」「别的轮次的决定被拒」「网络故障被分类」「可信终态暂停」「恢复后读出原状态」「写面收窄拒写」「复核者的单独定向读数」「复核者三态结论」——这一轮没有发生一次暂停、也没有制造网络故障，那七条读数没有现场就没有对象）；轮末独立复算结论 `clean`（写面之外 0 条、只读面变更 0 条）；真实厂商额度读数 `state=available`（剩余额度仍记「未知」）；**轮子停在 `active`**：没有暂停行、没有收口行，隔离实例与 Core 进程都已退出，**根因未取证**（没有退出码、没有崩溃栈）；实例口令不落盘 ⇒ **同一轮不可续跑**；**人工验收仍由负责人给出，助手不代签** |
