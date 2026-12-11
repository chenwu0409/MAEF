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
| I-24 | 批次计划 / 批次批准 / 批次推进 | 文件 | `schemas/batch-plan.schema.json`、`schemas/batch-approval.schema.json`；推进动作 `advance_batch` 是宿主层的动作，代码在 `packages/maef-orchestrator/src/protocol.ts`，不在 `schemas/` 里 | `packages/maef-orchestrator/src/` |
| I-25 | 交接 `handoff` | 文件 | `schemas/handoff.schema.json` | `packages/maef-orchestrator/src/service.ts` |
| I-26 | 运行记录 `work-loop-run` | 存储 | `schemas/work-loop-run.schema.json` | `packages/maef-orchestrator/src/store.ts` |
| I-27 | 事件信封 `event-envelope` | 事件 | `schemas/event-envelope.schema.json` | `packages/maef-orchestrator/src/` |
| I-28 | 项目清单 `project-manifest` | 文件 | `schemas/project-manifest.schema.json` | `packages/maef-core/src/` |
| I-29 | 代理运行 `agent-run` / 审批 `approval` / 安全发现 `security-finding` | 文件 | `schemas/agent-run.schema.json`、`schemas/approval.schema.json`、`schemas/security-finding.schema.json` | `packages/maef-core/src/` |
| I-30 | 常设授权档 | 文件 | `templates/rounds/standing-grants.json` | `packages/maef-runner/src/` |
| I-31 | 固定门禁运行时的本地扩展（可重放补丁） | 文件 | `scripts/sop-local-extension/manifest.json` | `scripts/sop-local-extension/extension.py`、`scripts/sop-local-extension/apply.py` |
| I-32 | 备料读面自检 | 进程内 | `packages/maef-cli/src/read-face-check.ts` | `packages/maef-cli/src/round-materials.ts` |
| I-33 | 轮次交接说明 `handover.md` | 文件 | `packages/maef-orchestrator/src/handover.ts` | `packages/maef-cli/src/round-commands.ts` |
| I-34 | 轮次终态行 `terminal-state.json` | 文件 | `packages/maef-runner/src/round-terminal.ts` | `packages/maef-runner/src/run.ts` |
| I-35 | 轮次内受限凭据 `instance-credential.json` | 文件 | `packages/maef-runner/src/round-credential.ts` | `packages/maef-runner/src/run.ts` |
| I-36 | 上下文水位降级阶梯与工具返回上限 | 进程内 | `packages/maef-orchestrator/src/context-water-level.ts` | `packages/maef-orchestrator/src/service.ts` |
| I-37 | 压缩保留区／压缩五问自检／来源索引 | 进程内 | `packages/maef-orchestrator/src/compaction-keep-set.ts`、`packages/maef-orchestrator/src/compaction-self-check.ts`、`packages/maef-orchestrator/src/source-index.ts` | 同上 |
| I-38 | 请求侧一次成型入口 `maef work-loop round-start` | 进程 | `packages/maef-cli/src/round-start.ts`、`packages/maef-cli/src/round-identity.ts` | `packages/maef-cli/src/round-start.ts`、`packages/maef-cli/src/cli.ts` |
| I-39 | 收口读数 `maef work-loop closeout` | 进程 | `packages/maef-cli/src/closeout.ts` | 同上 |
| I-40 | 机器自检 `maef doctor` | 进程 | `packages/maef-cli/src/doctor.ts` | 同上 |
| I-41 | 开跑前上游额度读数（provider → 端点与凭据变量名的映射） | 进程 | `packages/maef-cli/src/quota-endpoints.ts`、`packages/maef-cli/src/quota-probe.ts` | `packages/maef-cli/src/pre-run-quota.ts` |
| I-42 | 请求侧入口契约 `maef harness contract` | 进程 | `packages/maef-cli/src/harness-contract.ts` | `packages/maef-cli/src/cli.ts` |
| I-43 | 批次自动起跑入口 `maef work-loop batch start-next` | 进程 | `schemas/batch-plan.schema.json` | `packages/maef-cli/src/batch-start.ts`、`packages/maef-cli/src/cli.ts` |
| I-44 | 实时看板读数接口（`/api/health`、`/api/state`） | HTTP | 代码（`tools/maef-web/round-state.mjs`、`tools/maef-web/web-format.mjs`） | `tools/maef-web/live-panel.mjs` |
| I-45 | 可自判清单与自判留痕 | 进程内 | 代码（`packages/maef-orchestrator/src/self-decision.ts`） | `packages/maef-orchestrator/src/service.ts` |
| I-46 | 批次状态文件与发布范围受控切换 | 文件 | `schemas/batch-plan.schema.json` | `packages/maef-cli/src/batch-commands.ts`、`packages/maef-cli/src/release-commands.ts` |
| I-47 | 按项目各一份的常设授权档，与批次计划／批准记录的绑定 | 文件 | `schemas/batch-plan.schema.json`、`schemas/batch-approval.schema.json` | `packages/maef-cli/src/batch-start.ts`、`packages/maef-cli/src/batch-commands.ts` |
| I-48 | 开跑前闸门（甲） | 进程 | 代码（`packages/maef-cli/src/pre-run-gate.ts`） | `packages/maef-cli/src/round-commands.ts` |
| I-49 | 角色读面通道（乙） | 消息 | `schemas/work-loop-envelope.schema.json` | `packages/maef-orchestrator/src/dispatch-scope.ts`、`packages/maef-orchestrator/src/service.ts` |
| I-50 | 默认续跑同一轮次（丙） | 进程与文件 | 代码（`packages/maef-runner/src/resume-policy.ts`） | `packages/maef-runner/src/run.ts`、`packages/maef-cli/src/round-continuation.ts` |
| I-51 | 三桶判定与已知边界（丁） | 进程 | 代码（`packages/maef-cli/src/closeout.ts`） | `packages/maef-cli/src/closeout.ts` |
| I-52 | 逐卡三桶收口（封版第 ③ 轮，判词写回账本） | 进程 | 代码（`packages/maef-cli/src/closeout.ts`） | `packages/maef-cli/src/closeout.ts` |
| I-53 | 要验清单的路径与随件投递（`R-FIX-293`） | 文件与消息 | 代码（`packages/maef-runner/src/prepare.ts`、`packages/maef-cli/src/work-loop-commands.ts`） | `packages/maef-orchestrator/src/service.ts` |
| I-54 | 机器读数的投影（`R-FIX-294`） | 消息 | 代码（`packages/maef-orchestrator/src/self-decision-reading.ts`） | `packages/maef-orchestrator/src/task-contract.ts`、`packages/maef-orchestrator/src/service.ts` |
| I-55 | 一次性随件与指针行（`R-FIX-295`） | 消息 | 代码（`packages/maef-orchestrator/src/service.ts`、`packages/maef-orchestrator/src/read-position-ledger.ts`） | 同上 |
| I-56 | 轮内写入的分层自证（`R-FIX-296`） | 文件与证据 | 代码（`packages/maef-runner/src/lib/write-face.ts`、`packages/maef-runner/src/run.ts`） | 同上 |
| I-57 | 命令授权的受限通配位（脚本通配位） | 进程内与消息 | 代码（`packages/maef-orchestrator/src/policy.ts`、`packages/maef-adapter-opencode/src/role-permissions.ts`） | 同上 |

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

**覆盖测试**：`packages/maef-orchestrator/tests/` 下 40 个测试文件（`workflow.test.ts`、`team.test.ts`、`repair*.test.ts`、`stage-reading.test.ts`、`knowledge-reference-repair.test.ts`、`reject-reason.test.ts`、`volume-grant.test.ts`、`batch-plan.test.ts`、`batch-advance.test.ts` 等）。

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
| `maef work-loop prepare` | `--spec <草稿>`、`--request <原始需求文件>`、`--role-models/--choice-source` 或 `--provider/--model` | 冻结的备料摘要（**底层入口**：从外面调用**会被拒绝，退出码 3**；请求侧请用 `maef work-loop round-start`） |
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
| `maef work-loop package` | `--profile <常设授权档>`、`--run-id` 等 | 可重复的运行包（**底层入口**：从外面调用**会被拒绝，退出码 3**；请求侧请用 `maef work-loop round-start`，见 `maef harness contract`） |
| `maef work-loop recompute` | `--spec`、`--baseline`、`--project-dir`、`--out` | 复算结果 |
| `maef work-loop grant-check` | `--spec`、`--profile`、`[--facts]` | 授权档的机械校验 |
| `maef work-loop batch validate|show|next|advance` | `--plan`、`[--state]`、`[--approval]`、`[--out]` | 批次计划校验／进度／下一张卡／**批次推进**：下一张卡，或停住的那一条可数停止条件 |
| `maef work-loop round-start` | `--project`、`--card`、`[--request]`、`[--plan]`、`[--profile]`、`[--runtime-root]`、`[--project-ref]`、`[--provider --model]`、`[--budget]`、`[--accepted-risks]`、`[--accepted-dependency-exception]` | **一条命令把轮次备起来**：轮次名、两个端口、运行时安装、机器数据根、三角色模型、常设授权档由宿主推导；请求稿与执行计划以**骨架**写出，等负责人填 |
| `maef work-loop closeout` | `--spec`、`[--run-id]`、`[--format text\|json]` | **一次读全十条收口读数**；要验清单逐条给判词；**人工验收恒为 `not_verified`** |
| `maef doctor` | `[--project]`、`[--format text\|json]` | **开跑前的机器自检**：安装件、运行时安装、机器数据根、运行时二进制、项目目录、卡片账本、常设授权档、知识源；**凭据只报变量名**；输出末尾写着请求侧的入口 |
| `maef harness contract` | `[--format text\|json]` | **请求侧入口契约**：唯一入口、步骤顺序、每一步的拒绝码与重复语义、只有负责人能给的四样、哪些入口**不是**入口（见 I-42） |
| `maef build-control report|resume|decision-draft` | `--spec`、`--decision` 等 | 薄 Build 的报告／续跑／决定草稿 |
| `maef build-gate / build-context / build-handoff` | `--project` 等 | 门禁读数／按任务的账本读数／接续包 |
| `maef context-payload / efficiency / quota probe / model status` | 见 `packages/maef-cli/src/cli.ts` | 上下文占用与用量／效率读数／上游额度探测／模型偏好 |

**底层入口从外面调用会被拒绝**：`package`／`prepare`／`start --config`／`resume-run` 这四个入口从外面调用一律**退出码 3**，标准错误上指向 `maef work-loop round-start` 与 `maef harness contract`。框架自身调用它们时带一个内部标记（`MAEF_FRAMEWORK_INTERNAL=1`，唯一来源 `packages/maef-runner/src/lib/contract.ts`），外部调用不带这个标记即被拒。**拒绝语义本身一个字未改**——这些入口原来做什么，被拒之前仍是什么。覆盖测试：`packages/maef-cli/tests/low-level-entry.test.ts`（5 例）、`tests/project/harness-entry.test.ts`。

**退出码**：`0`＝完成，`1`＝没做完，`3`＝被拒绝。**这不是随意的约定**，测试与脚本都按它判。**守卫当场拒绝也是 `3`**（不是 `1`）：轮次被**绑定守卫**这类规则拒绝时，宿主按**被拒**记——原因码 `MAEFRUN-WKL-002`，终态行写 `state=refused`／`resumable=false`，**终态行与暂停行用同一句口径**（这一轮不可续：续跑会撞上同一把守卫、同样被拒，需要新的一轮和一个人的决定）。**守卫当场拒绝也是 `3`**（不是 `1`）：轮次被**绑定守卫**这类规则拒绝时，宿主按**被拒**记——原因码 `MAEFRUN-WKL-002`，终态行写 `state=refused`／`resumable=false`，**终态行与暂停行用同一句口径**（这一轮不可续：续跑会撞上同一把守卫、同样被拒，需要新的一轮和一个人的决定）。**守卫当场拒绝也是 `3`**（不是 `1`）：轮次被**绑定守卫**这类规则拒绝时，宿主按**被拒**记——原因码 `MAEFRUN-WKL-002`，终态行写 `state=refused`／`resumable=false`，**终态行与暂停行用同一句口径**（这一轮不可续：续跑会撞上同一把守卫、同样被拒，需要新的一轮和一个人的决定）。

**幂等与重试**：prepare 冻结备料，plan 无副作用，run 才动真格；**续跑走同一个 `run_id` 与同一把键**，不改已冻结的东西。

**覆盖测试**：`packages/maef-cli/tests/` 下 31 个测试文件、`packages/maef-runner/tests/` 下 26 个测试文件、`tests/integration/cli-process.test.ts`、`tests/integration/work-loop-cli.test.ts`。

**真实轮次读数**：run-56、run-58、run-62、run-66r2、run-68、run-69，以及 meet-us 的 r3–r5，全部走这一组固定入口。

---

## I-15 ～ I-17　宿主与角色之间的消息契约

| 编号 | 名称 | 谁发 | 谁收 | 字段唯一来源 | 版本 |
|---|---|---|---|---|---|
| I-15 | 宿主信封 `work-loop-envelope` | 宿主 | 角色 | `schemas/work-loop-envelope.schema.json` | 0.8.0 |
| I-16 | 编排者的回答 `work-loop-intent` | 编排者 | 宿主 | `schemas/work-loop-intent.schema.json` | 0.2.0 |
| I-17 | 角色报告 `work-loop-report` | 构建者／复核者 | 宿主 | `schemas/work-loop-report.schema.json` | 0.4.0 |

- **I-15 有三种**：契约信封（把人的任务原文交给编排者）、控制信封（把已有的报告交给编排者决定）、派工信封（把指令交给构建者或复核者）。每种都带 `role_profile`，`role_profile.output_contract` 里带着**该角色自己的回答契约**（`schema_id`、`schema_version`、`required_fields`、`field_limits`、`enums`、契约原文）——**这是「接口随消息送达」的机制**：角色不需要去别处找自己该填什么。
- **I-16**：编排者的决定。`decision` 取值与 `plan` 的结构以契约文件为准；`instruction` 的长度上限是 **5200**（目标 4000，允许 30% 余量），`files` 只表示**申请写入**，`read_files` 只引用**既有读面**。
- **I-17**：构建者与复核者的交付。版本 0.1.0 的字段是四个（`outcome`／`summary`／`artifacts`／`findings`），0.2.0 加了五个可核验字段，0.3.0 把发现写成**对象**并给复核者加了验证计划，0.4.0 加了**「本轮无需交付」的说明形态**。**版本不同、字段不同**，宿主按角色被派的**那一版**校验。
- **I-17 的 0.4.0 说明形态**：`outcome` 的取值里多一个 `no_delivery_required`——**本轮确实不需要交付**（不是「交付了但没改动」）。写这个取值时必须同时写 `no_delivery` 这个对象，它有三个必填字段：`reason`（为什么本轮不需要交付）、`review_target`（请谁／评审什么）、`acceptance_basis`（凭什么认为不需要交付）；此时 `artifacts` 必须为空。**复核者的报告仍须至少一件 artifact**——「无需交付」是**构建者一侧**的形态。旧版本 0.1.0–0.3.0 的取值集合与必填性**逐字不变**（用 schema 的条件式分别固定），所以按旧版本被派的角色不受影响。

**I-15 的 0.7.0（2026-12-05）**：信封的投影与便条各多写清一件事——**投影**多四类字段：`command_request_meaning`／`command_request_rule`（命令申请要写具体整串，不是授权档里的通配形态）、`read_reference_meaning`／`read_reference_rule`（读引用要逐条落在被派角色的读面清单里）、`authorization_files_meaning`／`authorization_files`（**授权文件任何角色不可写**：两份常设授权档、`schemas`、`docs/approvals`、`policies`、`.sop/tasks.json`、`.sop/real-round-registry.json`），每个角色多一栏 `command_baselines`（去掉参数标记的整串，供编排者照抄）；**便条**多一段「回答形状」（本次回答的字段与「请回答一个 JSON 对象」），它由同一份生成器对着同一份契约生成，在角色的**首条消息**与**回修便条**里逐字相同，形状句在便条的头尾各一句（便条超长时截中间，形状句必须活下来）。**唯一来源**：`packages/maef-orchestrator/src/answer-shape.ts`、`packages/maef-orchestrator/src/authorization-files.ts`、`packages/maef-orchestrator/src/dispatch-scope.ts`。**覆盖测试**：`packages/maef-orchestrator/tests/self-repair-loop.test.ts`（13 条）。

**I-15 的 0.8.0（2026-12-05）**：信封**顶层**多一个必填字段 `contract_read_channel`——**角色读面通道**（见 I-49）。它**每条消息都带**（不再只随首条下发），`dispatch_scope` 内**不再**有这个字段（`dispatch_scope` 仍只在首条下发，薄宿主原语义不变）。通道里四个字段各自说明「这一轮的哪一份材料在哪里」：复核者工作区／要验清单／任务卡／轮次台账；每一项的值是一句话，**不在读面之内的材料把内容随消息送到**，在读面之内的材料给路径。**唯一来源**：`schemas/work-loop-envelope.schema.json`、`packages/maef-orchestrator/src/dispatch-scope.ts`（`ContractReadPathMap`／`CONTRACT_READ_FIELDS`／`ContractReadChannel`）、`packages/maef-orchestrator/src/service.ts`（`contractReadPathMapOf`／`roleReadChannelOf`／`contractReadBodiesOf`／`recordReadingDestinations`）。**覆盖测试**：`packages/maef-orchestrator/tests/role-read-channel.test.ts`（12 条）。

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

- **任务契约走文件，不走消息正文；任务书随件送达，索引保留**：契约正文**由宿主写、由宿主按仓库契约校验**，角色从不自己写自己的契约。任务书（本轮的人写的任务文）**随消息送达原文**，索引（路径／摘要／字符数／摘要值／分段指引）**同时保留**——角色的读面只认项目内的相对路径，而任务书落在运行目录（项目外），只给索引的话三个角色整轮没见过任务书（`meetus-004-r9` 的教训，2026-12-03）。
- **上限**：任务输入最多 **30,000** 字符；人的一句话最多 **400** 字符（超过就是「文档」，写成文件并给索引）。
- **信封上限**：单条消息 **101,880** 字符；一轮消息总量 **508,009** 字符；**超限是 fail-closed**——宿主不截断、不缩短、不照发，轮次停下等人决定。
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
| I-24 | 批次计划／批次批准／批次推进 | 一批任务的范围、预算、可数停止条件与负责人的一次批准；**推进**（宿主动作 `advance_batch`）由计划推出下一张卡，按可数停止条件停下，并说清停在哪一条 | `schemas/batch-plan.schema.json`、`schemas/batch-approval.schema.json`；推进动作 `advance_batch` 在 `packages/maef-orchestrator/src/protocol.ts` | `packages/maef-orchestrator/tests/batch-plan.test.ts`、`packages/maef-orchestrator/tests/batch-advance.test.ts`、`packages/maef-cli/tests/batch-commands.test.ts` |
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

## I-32…I-37　本轮新增的宿主侧能力（`B1-S1-DK`，2026-12-03）

**类别**：进程内与文件。这一组是批次 `EB-2026-12-03-01` 第二张卡（整合轮·本地侧）新增的能力：真实轮 `meetus-004-r8` 带出来的四条欠修各落一个口子，加上上下文与压缩族的 10 条。**这一组都还没有真实轮次读数**——读数只来自本地定向用例，真实轮读数由 `B1-S1-DL` 取（未取证不写成已取）。

| 编号 | 名称 | 输入 | 输出 | 失败与拒收码 | 幂等与重试语义 | 覆盖测试 |
|---|---|---|---|---|---|---|
| I-32 | 备料读面自检（`checkReadFaces`） | 每个角色的读面清单、该角色的命令白名单、常设授权档的天花板（`ceiling.files`） | 缺口清单；无缺口时为空 | **不拒收**：缺口以**首条 reason** 一次性上交，备料不靠角色试探被拒读取来发现缺口 | 纯读，不写文件；同一份输入给同一份结论 | `packages/maef-cli/tests/read-face-check.test.ts`（8 条，含对真实常设授权档的回归：实测 0 缺口） |
| I-33 | 轮次交接说明 | 轮次的目标、已改文件与版本、验证结果、阻塞、下一步、需负责人裁定项 | 轮次目录下的 `handover.md`（六段、约 1,200 字） | 没有失败码；没有可交接的内容就照实写「本轮无可交接内容」 | 随轮覆盖写；同一轮重跑以最后一次为准 | `packages/maef-orchestrator/tests/handover.test.ts` |
| I-34 | 轮次终态行 | 轮次的结果、停轮的人或进程、原因码 | 轮次目录下的终态行：`terminal-state.json`（**第一次尝试那一行**）与 `terminal-state.<stamp>.json`（**后续每次尝试各一行**），每行写着 `completed`／`failed`／`refused`／`lost`、谁停的、这一轮还能不能续、原因码、行来自哪一次尝试（`run`／`resume`） | 没有失败码；轮结束而账本里的 `run` 仍是 `active` 记为 `lost`；**同一份负责人决定第二次提交当场被拒**，退出码 3、原因码 `MAEFRUN-RSM-008`，并留一行终态；**守卫当场拒绝**也是 `refused`／不可续（退出码 3、原因码 `MAEFRUN-WKL-002`），**终态行与暂停行不许打架** | 一行一终态，**不覆盖**：同一轮跑两次就有两行，后一次**不得覆盖**先前行，最后一行是这一轮最后一次尝试的终态 | `packages/maef-runner/tests/round-terminal.test.ts`、`tools/maef-web/round-terminal.mjs`（看板侧读同一套终态词的读取器；`tests/maef-web/round-terminal.test.ts` 4 条）、`packages/maef-runner/tests/release-decision.test.ts`、`packages/maef-runner/tests/guard-refusal.test.ts`（两条：拒绝按 3 记、终态行写「被拒、不可续」；失败仍按 1 记、终态行写「失败、可续」）、`packages/maef-cli/tests/work-loop-exit-code.test.ts`（四条）、`tests/project/guard-refusal-wording.test.ts`（一条：终态行与暂停行是同一句） |
| I-35 | 轮次内受限凭据 | 实例口令、轮次目录 | 轮次目录下的 `instance-credential.json`（权限 0600） | 口令进 secrets，并从证据里脱敏；不落进日志 | 随轮一起过期；续跑读回**同一份**凭据 | `packages/maef-runner/tests/round-credential.test.ts` |
| I-36 | 上下文水位降级阶梯与工具返回上限 | 当前水位、工具返回的载荷 | 降级计划（切片／列举去噪／交接／只收尾）与切片后的载荷 | 单次工具返回上限 **8,000 token**（`MAX_TOOL_RETURN_CHARS`／`MAX_TOOL_RETURN_TOKENS`）；超限就切片，不静默截断 | 纯函数，同一输入同一输出 | `packages/maef-orchestrator/tests/context-ladder-degradation.test.ts` |
| I-37 | 压缩保留区／压缩五问自检／来源索引 | 本会话的改动、已读位置台账、压缩前的事实 | 保留区（**只保本会话的改动**；硬约束作零压缩区只留引用）、压缩五问自检结论、顶层 `sources` 索引（条目只留引用） | 保留区以「比整份文件便宜」为准（保住整份文件贵 1.252 倍，只保改动的代价 2.6%） | 纯函数，同一输入同一输出 | `packages/maef-orchestrator/tests/compaction-keep-set.test.ts`、`compaction-self-check.test.ts`、`source-index.test.ts`、`read-position-lines.test.ts` |

**真实轮次读数**：**尚无**。这一组能力在真实轮次里跑过的读数由 `B1-S1-DL` 取；本节上面的读数只来自定向用例与门禁。

---

## I-38 ～ I-41　请求侧一次成型（`B1-S1-DK`，2026-12-03 追加）

**类别**：进程内与文件。这一组把「开一轮」这件事的**机械部分**交给程序：以前请求侧要自己准备十来样东西，现在只给「项目目录 ＋ 卡片 ＋ 这一轮要证明什么」。**四样必须人给的没有被自动化**——这一轮要证明什么（业务判据）、三角色用什么模型、本轮接受哪些风险与哪个依赖例外、冻结摘要的批准：程序**不写**人工验收、**不接受**风险、**不批准**冻结摘要。

**这一组都还没有真实轮次读数**——读数只来自定向用例与门禁；真实轮读数由 `B1-S1-DL` 取（未取证不写成已取）。

| 编号 | 名称 | 输入 | 输出 | 失败与拒收码 | 幂等与重试语义 | 覆盖测试 |
|---|---|---|---|---|---|---|
| I-38 | 请求侧一次成型入口 `maef work-loop round-start` | 项目目录、卡片、可选的请求稿／执行计划／常设授权档／模型路线／预算／接受的风险与依赖例外 | 冻结的备料摘要（`spec_file`／`plan_file`／`request_file`／`package_digest`）、推导出的轮次身份（轮次名、两个端口、运行时安装、机器数据根、三角色模型）、**下一步该由人做的那个动作**（`next_step`） | `project_dir_missing`、`task_ref_missing`、`model_selection_required`、`standing_grant_missing`、`knowledge_source_mismatch`、`request_missing`、`verification_checklist_missing`、`execution_plan_missing`、`package_refused`、`prepare_refused`、`native_binary_missing`；**退出码 3＝被拒**，理由写明人还差哪一样 | **两段式**：第一次只写请求骨架（落在 `<数据根>/projects/<项目>/requests/<轮次>-request.md`，**不进 `runs/`**，**不消耗轮次序号**）并停；第二次带 `--request` 后备料、写计划骨架并停；也可直接 `--plan <文件>` 一次走完。骨架**只写一次**，已存在的文件不覆盖。**同一轮的身份在三步里不变**：轮次名、两个端口与计划文件**不换**，不消耗第二个轮次序号、不留孤儿轮次目录；请求稿会被复制进 `<数据根>/projects/<项目>/requests/<轮次>-request.md`，**按内容**认回自己的那一轮；已冻结的轮次再跑一次**读回同一份 spec 与同一个摘要**（不重复冻结） | `packages/maef-cli/tests/round-start.test.ts`（12 条） |
| I-39 | 收口读数 `maef work-loop closeout` | 冻结的 spec、可选的轮次号与输出形态 | **十条读数**（轮次状态、三角色报告、角色声称对运行调用、要验清单、命令申请、写面与拒写、预算、厂商调用、暂停与未知副作用、人工验收）＋ 要验清单**逐条**的判词（`passed`／`failed`／`not_taken`）与证据 | `invalid_spec`（退出码 3）；**没有**别的失败码：取不到的读数写 `not_verified` 并说清卡在哪一步 | 纯读：读账本、实例数据库与冻结的 spec，**一个字都不写**；同一份输入给同一份结论 | `packages/maef-cli/tests/closeout.test.ts`（5 条） |
| I-40 | 机器自检 `maef doctor` | 可选的项目目录与输出形态 | 逐项检查（安装件、运行时安装、机器数据根、运行时二进制、项目目录、卡片账本、常设授权档、知识源与事实清单）与**凭据变量名** | 退出码 0＝不缺项；**3**＝有缺项，读数说清缺什么 | 纯读，**不启动任何东西、不改任何文件**；**凭据只报变量名，不读值、不打印** | `packages/maef-cli/tests/doctor.test.ts`（5 条） |
| I-41 | 开跑前上游额度读数 | 冻结的 spec、机器的环境变量、可注入的传输 | 额度读数；读数副本 `evidence/quota-reading.json`；追加到额度台账的一行 | **没有失败码**：端点未知、凭据变量没有值、传输失败，都记「**未取得**」，**永不挡开跑** | 纯读＋两处写（台账一行、本轮证据副本）；**探测结果不作为开跑的闸门** | `packages/maef-cli/tests/quota-endpoints.test.ts`（4 条）、`packages/maef-cli/tests/framework-defects.test.ts` |

**这一组同时修好的四条框架缺陷**（原计划只留用例，本轮**同时修复**）：**F-1** 端口撞车（同项目既有轮次冻结 spec 里的 `instance_port`／`core_port` 一律排除；保留端口 4096 不分配；两个端口互不相同）；**F-2** 知识源摘要与声明版本不符（改在**请求侧**拒开 `knowledge_source_mismatch`，不再在轮中才发现）；**F-3** 上游套餐额度到顶零读数（开跑前探测一次，读数落证据副本）；**F-4** 事实清单的来源文件在开跑前就已被改（同样改在**请求侧**拒开；**轮内那条既有规则一字未改**——来源文件在写面之内按派生轨处理、在写面之外被改仍拦停，`R-FIX-236` 的窄修法照旧）。

**这一组新增的拒收（收紧，不是放宽）**：执行计划里**只有占位行**时拒绝，理由是「这一轮的计划没有自己的内容」；占位行**不算**要验清单条目；空清单照旧拒（`verification_checklist_missing`，退出码 3）。落点 `packages/maef-runner/src/plan.ts`（`planCarriesContent`）。

**这一组同时补上的两处并行冲突面修复**（同一项目的两个会话**同刻**开轮时才发现的那两处；验收条目 `AC-201`、`AC-202`，挂在卡 `B1-S1-DK`）：

1. **端口排除读的是真实布局**：既有轮次的两个端口，从 `<数据根>/projects/<项目>/runs/<轮次>/materials/spec/round-spec.json`（草稿件）与 `materials/managed/round-spec.json`（冻结件）读出；旧布局 `spec/round-spec.json` 保留兼容。**正在认领、还没写出 spec 的轮次**，它的两个端口从认领文件 `requests/.claims/<轮次>.claim` 读出——此前读不到，程序会把已被占用的端口再分出去，轮次在开跑前就死。
2. **轮次名与两个端口在**一个**独占步骤里认领**：项目级文件锁（`projects/<项目>/.round-claim.lock`，死会话的锁 60 秒后接管）＋以独占标志写的认领文件（`requests/.claims/<轮次>.claim`），认领文件**同时记下该轮的两个端口**。因此两个会话同刻启动时，各得自己的轮次名、自己的两个端口、自己的请求稿，第二个会话不会写进第一个会话的轮次。

落点：`packages/maef-cli/src/round-identity.ts`（`claimedPortsOfProject`、`claimRoundWithPorts`、`claimOfRound`、`usedRoundNumbers`、`deriveRoundIdentity`）；用例：`packages/maef-cli/tests/framework-defects.test.ts`（端口三条：冻结件、认领中、草稿件）、`packages/maef-cli/tests/round-start.test.ts`（两会话同刻启动一条，共 12 条）。

**这两处的真实读数**（本机，临时数据根，两个真实进程并行）：第一个会话得 `maef-20261203-1` 与端口 45100／45101，第二个会话得 `maef-20261203-2` 与端口 45102／45103；两份请求稿各自独立，两份认领文件各记自己的两个端口。真实数据根上「项目 maef」的端口排除由 `[]` 变为 `[58472, 58572]`，「项目 meetus」读出 18 个端口。
**真实轮次读数**：**尚无**。

---

## I-42　请求侧入口契约（收窄，`B1-S1-DK`，2026-12-03 追加）

**类别**：进程。这一条是**入口的收窄**：请求侧只有一条入口，而关于「怎么开一轮」的规则**只写在代码里**（`packages/maef-cli/src/harness-contract.ts`），由程序自己给出；文档、入口文件与提示词**只引用**它，不复述它。

**为什么**：harness 一天之内多了三个请求侧入口，而**旧入口原样留着**——`maef work-loop package`、`maef work-loop prepare`、`maef work-loop start --config` 各自要十来样由宿主推导的值。读旧文档的宿主会挑一个底层入口，填错一半参数，然后从一次拒绝里学会这件事。**入口不该靠提示词收敛**：提示词是人会忘、会抄错、会过期的第二份来源。

| 编号 | 名称 | 输入 | 输出 | 失败与拒收码 | 幂等与重试语义 | 覆盖测试 |
|---|---|---|---|---|---|---|
| I-42 | 请求侧入口契约 `maef harness contract` | 可选的输出形态（`text`／`json`） | 唯一入口（`maef work-loop round-start`）、开跑前自检（`maef doctor`）、**五步的顺序**（自检 → 备料 → 批准 → 开跑 → 收口），每一步的**谁做**（程序／负责人）、要给什么、产出什么、拒绝码与重复语义；**只有负责人能给的四样**（要证明什么／三角色模型／本轮接受的风险与依赖例外／冻结摘要的批准）；**哪些入口不是入口**（底层四条的各自理由） | **没有失败码**：契约是程序读自己的规则，读不出来就是程序跑不起来；退出码 0 | 纯读：一个字都不写；同一份契约读多少次都是同一份 | `packages/maef-cli/tests/harness-contract.test.ts`（5 条）、`tests/project/harness-entry.test.ts`（8 条） |

**收窄是怎么落地的（不是靠提示词）**：

1. **契约由程序给出**：`maef harness contract`（`text`／`json`）。规则写在代码里，程序是唯一来源。
2. **底层入口从外面调用会被拒绝**：`maef work-loop package`／`prepare`／`start --config`／`resume-run` 从外面调用一律**退出码 3**，标准错误上打出「这是底层入口，请用 `maef work-loop round-start`（顺序与理由见 `maef harness contract`）」。**拒绝语义本身一个字未改**——这些入口原来做什么，被拒之前仍是什么；框架自身调用它们时带内部标记 `MAEF_FRAMEWORK_INTERNAL=1`，外部调用不带这个标记即被拒（负责人 2026-12-03：「改，强制要求改」）。
3. **拒绝面有机器检查**：守卫在 `packages/maef-cli/src/low-level-entry.ts`（`LOW_LEVEL_ENTRIES`、`INTERNAL_CALL_ENV`、`isInternalCall`、`refuseLowLevelEntry`）；用例 `packages/maef-cli/tests/low-level-entry.test.ts`（5 例）与 `tests/project/harness-entry.test.ts`（断言的是真拒绝语义）。
4. **入口面自己写着入口**：`maef doctor` 的输出末尾写着这条入口；`maef --help` 把请求侧的四条放在最前面，底层条目逐条标注「底层」。
5. **入口文档与提示词只引用**：仓库入口 `AGENTS.md`、`docs/START-HERE.md`、轮次任务书模板 `templates/rounds/morgan-led-task.md` 各自**点名**这条入口与这条契约命令；**机器检查** `tests/project/harness-entry.test.ts` 守着这一点——哪一处不再点名，就判失败。

**这一条同时补上一处真缺陷**（由真实闭环测试读出，见 I-38）：两段式流程里第二轮次身份不固定。落点 `packages/maef-cli/src/round-identity.ts`（`runIdOfRequestFile`、`runIdOfRequestContent`）、`packages/maef-cli/src/round-start.ts`（`existingRoundOf`）。

**真实轮次读数**：**尚无**。这一条的读数来自本地闭环实测与定向用例；真实轮读数由 `B1-S1-DL` 取。

---

## I-43　批次自动起跑入口 `maef work-loop batch start-next`（`B1-S1-DK`，2026-12-04 追加）

**类别**：进程。**它不是请求侧的入口**——请求侧仍然只有 `maef work-loop round-start`（I-42）。这一条是**批次**在负责人批准一次之后，自己往下一轮走的那一步。

**为什么**：负责人批准一个批次之后，期望 MAEF 自己往下做；改前它停在「下一张任务已经算出来了」，推出来的那张不会自己开跑（缺口 GAP-11-1）。

| 编号 | 名称 | 输入 | 输出 | 失败与拒收码 | 幂等与重试语义 | 覆盖测试 |
|---|---|---|---|---|---|---|
| I-43 | 批次自动起跑入口 `maef work-loop batch start-next` | `--plan <批次计划>`（必需）、`--approval <批次批准>`（必需）、`--project <项目目录>`（必需）、`--state <批次状态文件>`、`--runtime-root <数据根>`、`--profile <常设授权档>`、`--prepare-only`（只备料不起跑）、`--format text\|json` | 一轮**已经开跑起来的真实轮**（请求稿、执行计划、冻结件、这一轮自己的批准记录都落在轮次目录里）；这一轮的读数（退出码、终态、能不能续、派工用了几次）；写回后的批次状态；下一步该跑什么 | 退出码 **0**（跑完）／**3**（被拒，理由见下）／**1**（没做完） | 同一份批次状态反复跑，推出的下一张任务相同；这一轮的批准记录**一次写成就不再改写**（已存在的批准记录不被重写） | `packages/maef-cli/tests/batch-start.test.ts`（8 条）、`packages/maef-cli/tests/harness-contract.test.ts`（5 条） |

**拒绝码（每一个都说清缺什么）**：

| 拒绝码 | 退出码 | 它说的是什么 |
|---|---|---|
| `batch_approval_does_not_cover` | 3 | 批次批准不覆盖这个计划的摘要（计划改过，原批准不覆盖） |
| `batch_approval_not_human`／`batch_approval_without_words` | 3 | 批准记录里没有负责人的决定，或没有负责人的原话 |
| `accepted_risks_missing` | 3 | 计划里没有写这一轮接受哪些风险——**程序不代填** |
| `verification_checklist_missing` | 3 | 这一轮要证明什么还没有写 |
| `task_scope_outside_approval` | 3 | 这张任务的写面超出批次批准的范围 |
| `task_scope_outside_grant` | 3 | 这张任务的写面收窄不出常设授权档 |
| `batch_stopped`／`batch_finished` | 3 | 批次停在可数停止条件上，或批次里没有下一张任务了 |
| `task_card_missing`／`task_card_closed` | 3 | 卡不在本项目账本里，或卡已经关闭 |

**批次计划契约新增的三个可选字段**（`schemas/batch-plan.schema.json`；批次级与任务级各一份，**任务级优先、批次级为默认**）：

| 字段 | 含义 | 缺了会怎样 |
|---|---|---|
| `accepted_risks` | 本轮接受哪些风险（一条一项） | 拒 `accepted_risks_missing` |
| `accepted_dependency_exception` | 本轮接受的有限依赖风险（`none` 表示不接受任何依赖例外） | 缺省按 `none` 处理 |
| `verification_checklist` | 这一轮要证明什么（一条一行） | 取卡上的 `verification_plan.expected`；两处都没有就拒 `verification_checklist_missing` |

**四样必须负责人给的，从哪来**（程序一律不代给）：

| 必须人给的 | 这一条里从哪来 |
|---|---|
| 这一轮要证明什么（业务判据） | 批次计划任务级的 `verification_checklist`，或卡上的 `verification_plan.expected` |
| 三角色用什么模型 | 项目常设的模型选择（负责人允许复用的那一份） |
| 本轮接受哪些风险、哪个依赖例外 | 批次计划里的 `accepted_risks` 与 `accepted_dependency_exception` |
| 冻结摘要的批准 | 批次批准（负责人对计划摘要的那一次批准，逐字转录进这一轮的批准记录，`self_signed` 恒为 `false`） |

**一次批准批次代替逐轮批准**：这一轮的批准记录由批次批准**逐字转录**（`answer_source=human`、`approved_by`＝批次批准的 `actor_id`、`expires_at`＝批次批准的到期）；运行器自己读这份记录时**不拒**（定向用例证明：读的是运行器自己的摘要与范围事实）。

**写面按任务收窄**：常设授权档收窄成这张任务的写面（复核者的写面与验证命令**不收窄**——那是这一轮交报告的机器）；收窄不出来就拒 `task_scope_outside_grant`。

**机器检查**：`packages/maef-cli/tests/batch-start.test.ts`（8 条）。契约面：`maef harness contract` 的 `batch_entry` 段（契约版本 `2026-12-04`）。

**真实轮次读数**：**尚无**。这一条的读数来自本地定向用例与对着现有批次计划的一次实测（`batch start-next` 退出码 3、理由 `accepted_risks_missing`——**一个轮次都没起**，这是正确行为）；真实轮读数由 `B1-S1-DL` 取。

---

## I-44　实时看板读数接口（`B1-S1-DM`，2026-12-04 追加）

**类别**：进程外调用方（本机浏览器）→ 本机上的看板服务（`tools/maef-web/live-panel.mjs`）。回环地址，只监听本机。**这一条不是 `schemas/` 里的契约**：看板是观测工具，它的字段唯一来源是代码里的两个模块（`tools/maef-web/round-state.mjs` 与 `tools/maef-web/web-format.mjs`），页面通过 `${fn.toString()}` 注入复用同一套规则，规则不会在服务端与页面之间漂移。

**口径裁定（负责人 2026-12-04）**：**需求表与任务表只看当前选中轮次**；**卡片总运行时长只看当前轮次**。

| 编号 | 名称 | 输入 | 输出 | 失败与拒收码 | 幂等与重试语义 | 覆盖测试 |
|---|---|---|---|---|---|---|
| I-44 | 实时看板读数接口 | 端口号（命令行参数）、环境变量 `MAEF_PANEL_ROOT`（数据根）、`MAEF_PANEL_TEMP_ROOT`、`MAEF_PANEL_INSTANCE`；路径 `GET /api/health`、`GET /api/state?round=<项目>/<轮次>` | `/api/health`：面板、实例、进程号、端口、当前数据根、配置的数据根、是否自动下一层；`/api/state`：**当前选中轮次**的判词与理由、用时与上限、是否超时、三张角色卡片、需求表与任务表（各带「轮次」列）、时间轴（时刻带日期） | **HTTP 404**：轮次不存在，正文写明「该轮不存在：…」（不静默落到别的轮次）；**HTTP 200**：轮次存在 | 纯读：只读账本与实例库，**一个字都不写**；同一份输入给同一份结果 | `tests/maef-web/live-panel.test.ts`（1 条，真起面板跑端到端）、`tests/maef-web/round-state.test.ts`（15 条）、`tests/maef-web/round-terminal.test.ts`（4 条：读终态行、取最后一行、坏文件不算行、**面板与运行器接受的终态词一一对照**）、`tests/maef-web/web-format.test.ts`（3 条）、`tests/maef-web/runtime-duration.test.ts`（8 条）、`tests/web-business/business-view.test.ts`（17 条） |

**这一组的口径规则（规则只写在这里，代码里是唯一实现）**

1. **终态轮次**（已完成／已暂停／被拒／失败／中止）的用时**冻结在结束证据时刻**，不再随墙上时钟走。
2. **进行中**的轮次按「现在」计，并与期限比；**进程已经不在／期限已过／久无新记录** → 判「**疑似卡住**」，用时冻结在最后活动时间，并列出原因。页面与接口说的是同一句话（同一处 `judgeSentence`）。
3. **需求表与任务表只取当前选中轮次**，各带一列「轮次」；标题条数按**去重后的需求包数**算，不把轮次数当需求条数。
4. **卡片总运行时长只看当前轮次**；本轮没有派发的角色不写「进行中」；轮次已终态或进程已死时判「已结束」。
5. **时刻一律带日期**（`MM/DD HH:MM:SS`），**顶栏显示用时、上限与「已超时」**。
6. **数据根**：存在 `projects` 子目录时自动下一层，并在页面显示当前根与找到的轮次数。

**真实轮次读数**：对真实账本 `F:/maef-runtime/projects` 的复跑读数见 `.sop/docs/validation.md` 第六十五节；**这一条在真实轮次里还没有独立读数**（本条的读数是本地用例与对真实账本的复跑，不是新开的一轮真跑）。

---

## I-45　可自判清单与自判留痕（`B5-002`，2026-12-05 追加）

**类别**：进程内（编排服务读负责人确认的那份清单）。**这一条不是 `schemas/` 里的契约**：清单是负责人写的文件，它的形状由那份文件本身定（`清单版本`／`状态`／`确认日期`／`确认来源`／`条目`），代码是唯一的实现。

**清单在哪**：宿主给（`WorkLoopConfig.self_decision_list_path`），兜底是环境变量 `MAEF_SELF_DECISION_LIST`；不配就读不到清单，**运行时的行为与接线前一个字不差**。

| 编号 | 名称 | 输入 | 输出 | 失败与拒收码 | 幂等与重试语义 | 覆盖测试 |
|---|---|---|---|---|---|---|
| I-45 | 可自判清单与自判留痕 | 清单文件路径（宿主给或环境变量 `MAEF_SELF_DECISION_LIST`）；宿主的一次询问＝一个**情形**（`next_dispatch_direction`／`budget_sufficiency`／`unknown_dispatch_result`／`rework_scope`／`business_goal_change`／`risk_or_dependency_exception`／`human_acceptance_signature`／`isolation_boundary_relaxation`）、宿主能核的条件是否成立、机器要做的动作、停在哪一步 | 四种结果：`self_decided`（机器自己判）、`must_ask_human`（停并问人）、`never_self_decided`（这一类机器永远不判）、`not_consulted`（清单没有或负责人没确认，**不咨询**，行为与从前一样）；每次咨询写一条事件 `self_decision.recorded`（判了什么／依据清单里的哪一条／停在哪一步／为什么） | **清单读不到、读不懂、形状不对** → 整份清单**不成立**（一行坏就整份不成立，不留半份），机器**一个都不判**（走 `not_consulted`，行为与从前一样）；**清单之外的情形** → `must_ask_human`，暂停原因 `self_decision_outside_list`；**属于负责人的四类** → `never_self_decided`，暂停原因 `self_decision_belongs_to_owner` | 纯读清单 ＋ 往轮次账本**追加**一条事件；同一份输入给同一份结果；重复询问不改变清单 | `packages/maef-orchestrator/tests/self-decision.test.ts`（13 条） |

**这一组的口径规则（规则只写在这里，代码里是唯一实现）**

1. **清单是白名单**：清单没点名的情形，机器不判——停并问人。兜底是白名单语义，不是逐条特判。
2. **四类永远不判**（换业务目标／风险接受与依赖例外／人工验收签字／隔离边界放宽）：**代码本身先拒绝**，清单里的文字怎么说都不改这一点。
3. **清单没确认就不咨询**：没有清单、或负责人没确认，运行时行为与接线前完全一样（`not_consulted`）。
4. **每一次自判都留痕**：事件 `self_decision.recorded` 写进那一轮的账本。
5. **情形靠清单的「场景」关键词点名**（`派工方向`／`预算`／`未知`／`返工`／`业务目标`／`风险`／`验收`／`隔离`）：清单改了措辞就点不上名，机器就不判——这是故意的。

**真实轮次读数**：**尚无**。这一条现在只有本地定向用例（13 条）；真实轮读数由 `B5-003` 取（机器自判几次／停并问人几次／越界自判 0 次）。

---

## I-46　批次状态文件与发布范围受控切换（`B1-S1-DN`，2026-12-05 追加）

**类别**：进程。**这一条不是请求侧的入口**——请求侧仍然只有 `maef work-loop round-start`（I-42）与 `maef work-loop batch start-next`（I-43）。这一条说的是两件**读与切**的事：**批次状态文件**记批次走到哪儿了；**发布范围受控切换**把账本的发布范围换成「已交付并验证的那一批卡」。

**为什么**：①批次状态以前只存在批次的机器里，宿主看不到；②账本的发布范围切不切、什么时候切、切哪些卡，没有固定入口就只能手改账本——手改就没有「先预览后执行」，也没有「旧范围留档」。

| 编号 | 名称 | 输入 | 输出 | 失败与拒收码 | 幂等与重试语义 | 覆盖测试 |
|---|---|---|---|---|---|---|
| I-46a | 批次状态文件 `--state` | 批次计划文件；**可选**的状态文件路径（JSON：`batch_id`／`updated_at`／`tasks` 映射，每张卡 `status`／`rework_count`／`dispatches_used`／`unknown_effects`／`out_of_scope_actions`／`human_accepted`） | `maef work-loop batch show` 读出：批次 id、计划摘要、每张卡的状态、**下一张该跑什么**、停止条件里已经满足的、批准记录是否覆盖这个计划 | 状态文件读不到或形状不对 → 该字段按「未给」处理，**不猜、不补**；计划本身不合契约 → `invalid_plan`（退出码 3） | 状态文件**只记进度，不发命令**；同一份状态反复读，推出的下一张任务相同（推进顺序由计划的依赖决定，不由状态文件的排列决定） | `packages/maef-cli/tests/batch-commands.test.ts`、`packages/maef-cli/tests/batch-start.test.ts` |
| I-46b | 发布范围受控切换 `maef release open <id> --task <卡>…` | 新范围 id（**必须唯一**，不能覆盖历史版本）；**必须明确列出且只列一次**本版本的卡 | **先预览**：新范围卡与验收条目、旧范围、**被移出且未完成的卡**、**需要需求池决定而缺失的卡**；**再加 `--apply` 才写入**：账本的 `release` 换成新范围，旧范围整份进 `release_history`（`closed_as=scope_replaced`） | 参数缺（`--task` 为空或重复）→ 退出码非 0 并说清缺什么；新 id 与当前或历史重名 → 拒（**不能覆盖历史版本**）；被移出且未完成的卡 → 预览里点名，**要有需求池决定**才放行 | **只换范围，不表示这一版已发布**；历史快照保留，不删；同一份卡清单反复预览结果相同 | `scripts/validate-kit.py`（账本与计划正本对账）、`tests/project/canonical-sync.test.ts` |

**这一组的口径规则（规则只写在这里，代码里是唯一实现）**

1. **切换只换范围，不等于发布**：包只在仓内产出就是没发布；这一条切了范围也不表示包发出去了。
2. **旧范围留档**：整份进 `release_history`，标 `closed_as=scope_replaced`，不删。
3. **未完成的卡不许被悄悄移出**：预览里「被移出且未完成的卡」必须点名，并且要有需求池的决定才放行。
4. **新 id 唯一**：不能覆盖历史版本。

**这一批的实测读数**：预览 → 新范围 **58 张卡／96 条验收条目**，**被移出且未完成的卡＝空**、**缺失的需求池决定＝空**；`--apply` 后账本 `release`＝`b1-s1-verified-2026-12-05`（58 卡／96 条），旧范围（42 张卡）整份进历史快照。**切包与切范围是两件事**：beta.16 包**只在仓内产出，不推送、不发包**。

## I-47　按项目各有一份的常设授权档，与批次计划／批准记录的绑定（`B1-S1-DP`，2026-12-05 追加）

**类别**：文件与进程。**这一条不是新的入口**——请求侧仍然只有 `maef work-loop round-start`（I-42）与 `maef work-loop batch start-next`（I-43），批次计划的校验仍然是 `maef work-loop batch validate`。这一条记的是正本里**此前没写清的两件绑定事实**：①**常设授权档是按项目各有一份**，`--profile <常设授权档>` 指哪一份，就用哪一份的写面与命令面；②**批次计划与它的批准记录靠摘要绑定**，计划改过以后原批准不覆盖。

**为什么**：①一个仓里可能同时存在好几份授权档（框架仓自己那一份、业务仓仓内那一份），不写清「指哪一份」，这一轮写面与命令面就说不清是哪一份说了算；②批次计划是会被改的（改目标、改预算、改写面），而负责人批准绑的是**当时那份计划的摘要**——不绑摘要，就会拿旧批准去跑新计划。

| 编号 | 名称 | 输入 | 输出 | 失败与拒收码 | 幂等与重试语义 | 覆盖测试 |
|---|---|---|---|---|---|---|
| I-47a | 按项目各一份的常设授权档 `--profile <常设授权档>` | **一份**授权档文件（JSON：`profile_id`／`status`／`decided_on`／`ceiling`／`roles`）；**指哪一份由调用方给**，程序不按项目名去猜 | 这一份授权档的写面（`ceiling.files`）、命令面（`ceiling.commands`）与各角色的写面／读面；批次任务按这一份**收窄**（`narrowedGrantForTask`） | 这一份**不存在或读不出来** → `standing_grant_missing`（退出码 **3**）；计划或任务要写的面**不在这一份里** → `task_scope_outside_grant`／`task_scope_outside_approval`（退出码 **3**） | **只读，不改**：同一份授权档反复读，收窄结果相同；授权档是负责人的东西，助手不改它、不扩它 | `packages/maef-cli/tests/batch-start.test.ts` |
| I-47b | 批次计划与批准记录的摘要绑定 | 批次计划文件（`schemas/batch-plan.schema.json`）＋批次批准记录（`schemas/batch-approval.schema.json`） | 两者**绑定**：批准记录里的 `plan_sha256` 必须等于当前计划文件的实测 sha256；不等就**不跑** | 批准不覆盖这个计划的摘要 → `batch_approval_does_not_cover`（退出码 **3**）；批准记录里没有负责人的决定或原话 → `batch_approval_not_human`／`batch_approval_without_words`（退出码 **3**） | 计划改过就要**重新批准**；批准记录**一次写成就不再改写** | `packages/maef-cli/tests/batch-commands.test.ts`、`packages/maef-cli/tests/batch-start.test.ts` |

**这一组的口径规则（规则只写在这里，代码里是唯一实现）**

1. **授权档按项目各有一份，不猜**：程序只认 `--profile` 指的那一份；缺了或读不出来就当场拒（`standing_grant_missing`），**不拿别的仓的授权档顶替**，也不替负责人编一份。
2. **授权档是负责人的东西**：助手不改它、不扩它；批次任务只能在它里面**收窄**，不能超出。
3. **批准绑的是计划的摘要，不是「这个批次」**：计划一改，摘要就变，原批准立即不覆盖（`batch_approval_does_not_cover`）。
4. **文件面与命令面的写法**：文件面用子树通配（如 `Java/meetus-api/target/**`）、直接子项（如 `packages/*/src`）或精确路径；**裸路径只指它自己**（`R-FIX-155` 的教训）。命令面在任务级必须写**具体命令整串**，带参数的形态照样算另一条授权；裸通配只出现在授权面那一层。

**这一批的实测读数**：两份批次计划（`EB-2026-12-05-02`／`EB-2026-12-05-03`）`maef work-loop batch validate` **退出码 0**；两份批准记录的 `plan_sha256` 与各自计划的实测摘要一致（`b8e895cf…`／`33600b74…`）；**收窄预检都没有被拒**——框架仓那一轮用 `templates/rounds/standing-grants-maef.json`（profile `maef-framework-workspace-split-v1`），业务仓那一轮用业务仓仓内实际生效的那一份（profile `meetus-year-normalize-unify-v3`）。**两轮都还没开跑**：这三条只证明「计划、批准与授权对得上」，**不证明轮次跑得起来**。

---


## I-48 ～ I-51　封版的四项机制改动（`B6-001`…`B6-004`，2026-12-05 追加）

**类别**：进程、消息与文件。这一组治的是**「跑一轮→中途断→再开一轮」的循环**与**「没取到的读数永远占着待修」**：①开跑之前缺什么当场说清，缺一样就不开跑；②给角色一条**只读**的通道读本轮契约的关键字段；③一轮因为上游网络故障或额度触顶停下来时，下一轮**默认续同一轮次**；④每一轮收口时每条读数判进**三桶**，判为「明确不可取」的当场转成**已知边界**。

**这一组都还没有真实轮次读数**——读数只来自本地定向用例与门禁；真实轮读数由封版第 ① 轮（`B6-005`，框架仓）与第 ② 轮（`B6-006`，业务仓）取（未取证不写成已取）。**这四项都不放宽任何权限**：写面仍按角色分、命令仍走白名单与申请通道、机器的账只写在自己的数据根里。

| 编号 | 名称 | 输入 | 输出 | 失败与拒收码 | 幂等与重试语义 | 覆盖测试 |
|---|---|---|---|---|---|---|
| I-48 | 开跑前闸门（甲） | 冻结的 spec、机器的环境变量、额度探测的传输（可注入） | **七项**逐项读数（机器自检／上游额度／项目知识／角色读面／指令来源／复核者写面／阶段五自决清单），每项一条「过／不过」与缺什么；`ok` 与挡路时的 `code` | 七项**全绿**才许开跑；任一项不过**当场拒**并说清缺的是哪一样：一般缺件退出码 **3**（`MAEFGATE-001`），**额度真的触顶**退出码 **4**（`MAEFGATE-QUOTA-001`）；**额度读不出**（网络故障／认证问题／限速／探测本身出错）**不拦**——那不是「套餐没了」，那是可续跑的事 | **闸门本身不启动进程、不写文件、不读凭据值**；被闸门挡下的轮次**一次尝试都没有消费**；同一份输入给同一份读数 | `packages/maef-cli/tests/pre-run-gate.test.ts`（7 条） |
| I-49 | 角色读面通道（乙） | 本轮契约材料的五个路径（复核者工作区／要验清单／任务卡／轮次台账／读数登记册），缺的就是 `null` | 信封**顶层**的 `contract_read_channel`（每条消息必带）：四个字段各一句「材料在哪里」＋通道的规则；读数归宿写进事件 `role.contract_read` | **没有失败码**：材料不在角色读面之内时**内容随消息送到**（与任务书随件送达同一个办法），在读面之内时给路径；正文超长按「总长上限减去水位／读位行预留，再按正文条数均分」裁切；台账类 JSON **只随件送属于本轮的那一条** | **只读通道**：写面／命令面／网络面一个字不改；机器的读数登记册在机器的数据根里，**只告知位置、不抄送正文、一个字节也不写进任何项目的 `.sop/`**；同一轮反复读，通道给的是同一份 | `packages/maef-orchestrator/tests/role-read-channel.test.ts`（12 条） |
| I-50 | 默认续跑同一轮次（丙） | 终态行（`state`／`resumable`／`reason`／`default_action`）；机器侧另知道上游故障的分类 | 终态行多写 `resumable`／`reason`／`default_action`；宿主读出**这一轮停了怎么办**：续同一轮次（**同一个轮次号、同一本账、不重发原消息**）还是新开一轮 | **没有失败码**：上游网络故障与上游额度触顶一律是**可续跑**，不是终态失败；**只有三种情况允许新开一轮**——①负责人明说重开；②这一轮绑着的东西真变了（模型路线／冻结摘要／规格书）；③终态确实不可续 | **规则只写一份**（`packages/maef-runner/src/resume-policy.ts` 的 `NEW_ROUND_ALLOWED_SITUATIONS` 与 `decideResume`），`continuation.ts` 只做转发，**机器与宿主读的是同一份**；终态行自己写了 `default_action` 时宿主照抄，没有才按规则算（负责人明说重开／绑定真变一律按「没有」算） | `packages/maef-runner/tests/default-resume.test.ts`（7 条）、`packages/maef-orchestrator/tests/upstream-fault-resume.test.ts`（4 条）、`packages/maef-cli/tests/round-continuation.test.ts`（6 条） |
| I-51 | 三桶判定与已知边界（丁） | 本轮的要验清单与这一轮真给出的读数 | 每条要验读数一个**桶**：`obtained`（取到，通过或没通过都算取到）／`locally_provable`（本地可证，写明是哪个本地用例）／`not_obtainable`（明确不可取，写明为什么这台机器上没有）；第三桶转成**已知边界**（`known_boundaries`） | **没有失败码**：**不许编**——没写本地用例就不许写本地用例，没写理由就不许说不可取；未取证照旧如实记**未取证**，**不写成通过** | 纯读：读账本、实例库与冻结的 spec，**一个字都不写**；同一份输入给同一份结论 | `packages/maef-cli/tests/closeout-buckets.test.ts`（8 条） |

**这一组的口径规则（规则只写在这里，代码里是唯一实现）**

1. **闸门只拦「真的缺」**：额度探测的读数分三档，**只有真的触顶**才拦（退出码 **4**）；读不出、限速、认证问题**一律不拦**——那属于「可续跑」，不属于「开不了跑」。
2. **通道是引用，不是授权**：路径在该角色的读面之内才给路径，在读面之外**只把内容随件送达**；**读面本身一个字不改**。
3. **默认续同一轮次**：一轮停了不等于这一轮没了；**新开一轮**只有那三种情况，且这三种情况**只写在一处**。
4. **三桶不许编**：判「本地可证」必须写明是哪个本地用例，判「明确不可取」必须写明为什么这台机器上没有；**未取证不写成通过**。

**这一批的实测读数**：本批四项机制改动的**本地定向用例 42 条全通过**（闸门 7 条、读面通道 12 条、默认续跑 7＋4 条、宿主侧判定 6 条、三桶 6 条）；`npx tsc -b tsconfig.build.json --force` 退出码 **0**；`npx vitest run packages` 退出码 **0**（**151** 个文件、**1695** 通过、**1** 跳过）。**真实轮次读数仍然一条都没取到**——封版第 ①／② 轮跑完才有。

**2026-12-06 追加（封版第 ① 轮与第 ③ 轮之后的读数）**：真实轮次读数**已经取到一部分**——旧轮 `round-20261206-1` 的机器收口判**取到 11／本地可证 2／明确不可取 2**（这一轮的报告逐条点了归宿编号），新轮 `maef-20261206-1` 判**取到 0／本地可证 13／明确不可取 2**（这一轮的报告没有逐条点名，收口判不出「取到」——口径缺口已登记为 `R-FIX-298`，收口侧与角色侧两处修法已落地，定向用例由 6 条增到 **8 条**）；两轮的已知边界都是 2 条。第 ③ 轮的**逐卡收口**已做完：**81 张**未完结的卡逐张判完三桶（取到 **11**／本地可证 **10**／明确不可取 **60**），账本里**不再有「进行中」**（判词正本 `docs/reviews/2026-12-06-B6-007-card-bucket-closure.md`）。

## I-52　逐卡三桶收口（封版第 ③ 轮，`B6-007`，2026-12-06 追加）

**类别**：账本。这一条治的是「**没取到的读数永远占着待修**」在**卡**这一层的表现：`AC-234` 的三桶判的是**一条读数**，`AC-235` 要的是**每一张未完结的卡**都有一个桶。

| 编号 | 名称 | 输入 | 输出 | 失败与拒收码 | 幂等与重试语义 | 覆盖测试 |
|---|---|---|---|---|---|---|
| I-52 | 逐卡三桶收口 | 任务账本 `.sop/tasks.json`（每张卡的验收条目、卡面判词、实现与证据位置）＋这一轮机器三桶读数（`maef work-loop closeout`） | 每张未完结的卡**一条判词**：`取到`（读数出处）／`本地可证`（**是哪个本地用例**）／`明确不可取`（**为什么这台机器上没有**）；并把该卡的状态写成 `done`／`passed`、`planned`／`partial` 或 `blocked`／`blocked` | **没有失败码**：**不许编**——没写本地用例就不许写本地用例，没写理由就不许说不可取；未取证照旧如实记未取证，**不写成通过**；**不代签人工验收** | 纯读账本与读数，**判词写回账本**；同一份账本与同一份读数给同一批判词；判为「明确不可取」的当场转成**已知边界**，**不再占着「待修」** | `tests/project/canonical-sync.test.ts`（账本与正本同代：卡数、四种状态、验收条目数、分流行数与三类分流逐字对上）、`scripts/validate-kit.py`（卡字段与分流台账的门禁） |

**口径规则（规则只写在这里）**

1. **机器判词与宿主侧判词分开登记**：机器判「取到」只说明这一轮给到了读数；宿主判「取到」要这条读数**覆盖的是这张卡的验收条目**。两套判词不合并成一句「通过」。
2. **三桶与状态的对应只有一个**：取到→`done`／`passed`；本地可证→`planned`／`partial`；明确不可取→`blocked`／`blocked`。**「进行中」不是收口后的状态**——封版之后账本里不该有它。
3. **明确不可取 ＝ 已知边界**，不是「闭合」：事实不变，只是本代不再追；它写明**下一次谁能取**（一次真实轮次，或负责人本人一句话／一次目视）。

**这一条的实测读数**：81 张未完结的卡逐张判完——**取到 11／本地可证 10／明确不可取 60**；判词正本 `docs/reviews/2026-12-06-B6-007-card-bucket-closure.md`；`python scripts/validate-kit.py` 与 `npx vitest run tests/project/canonical-sync.test.ts` 均退出码 **0**。

## I-53　要验清单的路径与随件投递（`R-FIX-293`，2026-12-06 追加）

**类别**：文件与消息。这一条治的是「读面通道那一格在真实轮次里是空的」：通道**有**「要验清单」这一格，但它要的那份清单**从来没有被写成一个文件**，宿主装配通道时也就没有东西可填。

| 编号 | 名称 | 输入 | 输出 | 失败与拒收码 | 幂等与重试语义 | 覆盖测试 |
|---|---|---|---|---|---|---|
| I-53 | 要验清单的路径与随件投递 | 轮次请求稿里「要验清单」一节（每行一条） | 轮次目录下的文件 `acceptance-checklist.md` ＋轮次配置里的 `acceptance_checklist_path`；宿主装配通道时把它填进 `contractReadPaths.acceptance_checklist` | 清单缺失或全是占位符 → 备料当场拒（`verification_checklist_missing`）；`acceptance_checklist_path` 不是路径 → 读配置当场拒 | 同一份请求稿备料一次写一个文件（独占写）；重跑备料得到同一份内容 | `packages/maef-cli/tests/acceptance-checklist-channel.test.ts`（3 条）、`packages/maef-runner/tests/prepare.test.ts`（18 条） |

**口径规则（规则只写在这里，代码里是唯一实现）**

1. **读面之内的给路径，读面之外的随件送达**——同一份清单对不同角色给的东西不同，**内容是同一份**。
2. **通道仍然只读**：填进去的是一份清单的**读法**，不是一项授权；**没有为任何角色放宽读面**。

**这一条的实测读数**：定向用例 **3 条**（另加备料用例 **18 条**）全过；**真实轮次读数仍缺**——它要第 ② 轮（业务仓）给出。

## I-54　机器读数的投影（`R-FIX-294`，2026-12-06 追加）

**类别**：消息。这一条治的是「角色读不到那四个计数」：四个计数是**机器账本里的计数**，账本在运行数据根，角色读它被宿主权限层拒——于是「读到 0 条」与「根本读不到」在角色这一侧分不开。

| 编号 | 名称 | 输入 | 输出 | 失败与拒收码 | 幂等与重试语义 | 覆盖测试 |
|---|---|---|---|---|---|---|
| I-54 | 机器读数的投影 | 宿主账本里的 `self_decision.recorded` 事件 | 随消息投影的一段「**机器读数（宿主自有读数）**」：机器自判次数／停并问人次数／越界自判次数／兜底触发次数 | 账本里没有这类事件 → 四个计数都是 **0**，**不报错**（这一侧从此分得开「读到 0 条」与「读不到」） | 纯读**宿主自己的**账；同一份账本给同一段读数；**不放宽任何角色的读面** | `packages/maef-orchestrator/tests/self-decision-reading.test.ts`（5 条） |

**口径规则（规则只写在这里，代码里是唯一实现）**

1. **投影的是宿主自己的读数，不是角色对账本的读权限**——角色仍然读不到机器账本本身。
2. **读数段是读数，不是判词**：它说机器做了什么、停在哪里，不替角色下结论。

**这一条的实测读数**：定向用例 **5 条**全过；**真实轮次读数仍缺**（第 ② 轮）。

## I-55　一次性随件与指针行（`R-FIX-295`，2026-12-06 追加）

**类别**：消息。这一条治的是「一轮 15 条清单的随件正文把消息总量顶到上限」：单条上限没到，**总量上限先到**，一次派发就把一轮的余量吃掉大半。

| 编号 | 名称 | 输入 | 输出 | 失败与拒收码 | 幂等与重试语义 | 覆盖测试 |
|---|---|---|---|---|---|---|
| I-55 | 一次性随件与指针行 | 任务书正文、要验清单正文 | 第一条消息**随件送达全文**；后续消息只带**索引与指针行**（这份正文在第几条消息里、正文多长） | 没有失败码 | **随件一次**：正文**只随一次**，重复随件被读面位置台账挡住；已随过的正文后续只给指针 | `packages/maef-orchestrator/tests/role-read-channel.test.ts`（14 条，其中「the bodies that travel once」两条） |

**口径规则（规则只写在这里，代码里是唯一实现）**

1. **协议里的消息总量上限常量没有改**——它在 `packages/maef-orchestrator/src/protocol.ts` 里，**改它要负责人决定**；这一条治的是**装配瘦身**，不是放宽上限。
2. **额度那条老路仍在**：轮次处于 `paused` 或墙钟耗尽时，由负责人授权 `budget grant` 的 `additional_characters`，参数须精确匹配当轮 `budget_total`／`deadline_at`。

**这一条的实测读数**：定向用例 **14 条**全过；**真实轮次读数仍缺**（第 ② 轮）。

## I-56　轮内写入的分层自证（`R-FIX-296`，2026-12-06 追加）

**类别**：文件与证据。这一条治的是「轮末『零新增功能』只对照 HEAD」：对照 HEAD **分不出前几轮遗留与本轮新写**，那句话就没有可分层的证据。

| 编号 | 名称 | 输入 | 输出 | 失败与拒收码 | 幂等与重试语义 | 覆盖测试 |
|---|---|---|---|---|---|---|
| I-56 | 轮内写入的分层自证 | 轮次窗口起点（`window_started_at`）＋被改与新增文件的写入时刻 | 轮末证据里的 `write_face.time_layers`（按时刻分层的写入）与 `in_round_writes`（落在窗口内的写入**逐个**：路径＋时刻＋写者） | 写者查不到 → 写「**写者不可归因、内容未被角色核验**」，**不猜** | 纯读文件系统时刻；**不改授权面**；同一份工作区给同一份分层结果 | `packages/maef-runner/tests/write-face-layers.test.ts`（4 条） |

**口径规则（规则只写在这里，代码里是唯一实现）**

1. **关闭规则**＝下一轮交付里同时给出①分层自证的前后轮时刻对比、②在轮写入文件的逐个清单，**两项齐备即闭合**——**机制这一半本地可证**（定向用例 4 条全过），**「下一轮交付」那一半要一次真实轮次**。
2. **授权面与协议常量一个字不动**：分层自证只读文件时刻，不改任何角色的写面。

**这一条的实测读数**：定向用例 **4 条**全过；**真实轮次读数仍缺**——这一条**没有**写成已闭合。


---

## I-57　命令授权的受限通配位（脚本通配位，`B1-S1-AH`，2026-12-06 追加）

**类别**：进程内与消息。这一条治的是「角色在轮内自己写一个交付脚本、把它跑起来」这件事**在授权面上无处安放**：命令白名单只认三种形态（整串命令／整串命令带参数标记／模式授权），角色自己起的文件名既不是授权档里的整串，也不在任何一条模式里 ⇒ **脚本写得出来、跑不掉**。

| 编号 | 名称 | 输入 | 输出 | 失败与拒收码 | 幂等与重试语义 | 覆盖测试 |
|---|---|---|---|---|---|---|
| I-57 | 命令授权的受限通配位（脚本通配位） | 任务的 `commands` 授权条目（一条形如 `<解释器> <相对目录>/<文件名通配>.<固定扩展名>` 的授权）＋角色申请的一条**具体**命令 | 宿主侧：这条申请**是否落在**那条授权之内（是／否，不合规则给出**具体**理由）；运行期：一条允许规则（原样写这一条通配位），运行时按它匹配 | 不合规则时**当场拒**，理由说清**破了哪一条**（不是解释器的形状／不是两段／不是目录字面／不是扩展名／不是文件名字符集），并给出**该写成什么形式**；**没有失败码要编** | 纯读与纯比对：同一份授权与同一条申请给同一个结论；授权在运行期**不被宿主侧静默收窄** | `packages/maef-orchestrator/tests/script-wildcard.test.ts`（**23 条**）、`packages/maef-adapter-opencode/tests/script-wildcard.test.ts`（**9 条**，含运行时匹配镜像） |

**口径规则（规则只写在这里，代码里是唯一实现）**

1. **形式**：`<解释器> <相对目录前缀>/<文件名通配>.<固定扩展名>`——**只有两段**（程序 ＋ 一个路径参数）；解释器限 `bash`／`cmd`／`node`／`powershell`／`pwsh`／`python`／`sh`。
2. **路径**：相对项目，**无盘符、无绝对路径、无 `..`**；**目录段必须字面**——通配只许出现在最后一段。
3. **必须写出目录**：没有目录的写法等于授权项目里**每一个**同名脚本 ⇒ 一律拒。
4. **扩展名固定**：`.bat`／`.cmd`／`.exe`／`.js`／`.mjs`／`.ps1`／`.py`／`.sh`；文件名部分只许 `[A-Za-z0-9_-]` 与 `*`（**`?` 不许**）。
5. **逐字写在任务的 ceiling 里**：授权档必须**逐字**写出这一条，宿主才把它写成运行期规则；角色要写进请求的是**自己脚本的具体文件名**，不是通配位——通配位**不进**可抄的命令基线清单，另有「命令通配位」一行告诉角色**该写成什么形态**。
6. **披露（写进正本，也写进代码注释）**：运行时的 `*` **跨目录** ⇒ 这一条授权覆盖的是**该目录及其子目录**下的同名脚本，**不是**只覆盖直接子项；**宿主与运行时读同一个通配位**，宿主**不在宿主侧静默收窄**。

**这一条的实测读数**：定向用例 **23 ＋ 9 条**全过；`npx vitest run` 全量 **204 文件／2516 条通过／1 跳过**（退出码 **0**）；`npx tsc -p packages/maef-orchestrator/tsconfig.tests.json --noEmit` 退出码 **0**。**真实轮次读数仍缺**——这一条**没有**写成已闭合。**这一批没有改任何常设授权档**：是否采用是负责人以后的一句话，助手不代裁。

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
| `demo-project-20261204-3` | beta.15 | **阶段四演示轮（第三次尝试成功的那一轮）**：三个真实角色在演示项目上走完四个环节（编排者 → 构建者 → 复核者 → 编排者收口），**中途发生一次受控暂停与接续**（首个派工因隔离实例自身故障未收敛、由负责人裁定释放造成），接续用同一份冻结规格与同一批准记录，**退出码 0、轮次 `completed`**；派发 **8** 次／预算 12 次、报告 **2** 份（构建者交付、复核者通过）、墙钟 **33 分 28 秒**（其中等端口 26 分 32 秒）；轮末写面复算＝改 2 个代码文件、增 4 个复核者证据文件、写面之外 **0**、删除 **0**，只读面变更 0、范围越界 0；12 条要验读数＝**通过 7／部分成立 2／未取证 1／未验证 1**（逐条判词见发行包 `DEMO-ACCEPTANCE.md` 3.1 节与 `acceptance/CHAIN.md` 4.1／5.1 节）；**人工验收签字仍由负责人给出，助手不代签** |
| beta.16 发行包 | beta.16 | 8,400,095 字节，SHA-256 `b95a0be239a167bde7db679299bc7a021fd6fa32083bdc7d9c5d503954cd6365`；**搬迁验证 50/50 通过**（`build/release/verification-2026-12-04T20-21-42-540Z.json`：在无源码机器上装起来、跑完一次完整演示）；包内含阶段五接线与**负责人确认过的那一份**可自判清单（`app/docs/next-generation/self-decision-list.json`，运行时读的就是这一份，由 `MAEF_SELF_DECISION_LIST` 指过去）；**只在仓内产出，不推送、不发包**；**这一版里的真实轮次读数仍缺**——5 条真跑读数与阶段五读数只能由业务仓那一轮给出 |
| `meetus-004-r9` | beta.15 | **整合轮·真跑侧那一轮（业务仓侧跑的）**：轮次号 `meet-us-20261204-5`（内部运行号 `run_6eabe7c86ae142759a21aa407d9fecde`）、卡 `MEETUS-004`、预算 12 次派发**已用 7**（预留 1）、派工 **8** 次（完成 3／失败 2／被拒 2／未收敛 1）、**报告 1 份**（构建者交付，4 个产物）、暂停行 **5** 条、轮次停在 `active`（最后一条派工——构建者→编排者的交付回执——停在 `sent` 未收敛，**复核者从未被派工**）；12 条要验读数＝**取到 7／部分取到 1／未通过 1／未取证 3**（取到＝继续同一轮（报告计数 0→1）、状态变更后与跨轮次两次拒绝、网络故障分类、可信终态暂停、暂停行原状可读、计数包装命令（一次真实调用＋一次被拒，分属两次派工）、会话水位；部分取到＝轮次终态可判（终态行现版写「可续」，同一轮的暂停行写「不可续」，且最后一次取数尝试连退出码与自己的终态行都没留下）；未通过＝同一个决定第二次**没有被拒**（退出码 1 而非 3）；未取证＝写面拒写（**写尝试有、越界写被拒没有**，整轮唯一一次越界拒绝是**命令**越界）、复核者定向读数与三态结论（复核者从未被派工））；**机器判词一个字未改**（收口程序判 12 条全 `not_taken`、人工验收 `not_verified`）——它与宿主侧可核读数**分开登记**，不合并成「通过」；**人工验收仍由负责人给，助手不代签**；逐条判词与证据出处见 `docs/reviews/2026-12-04-meetus-004-r9-round-result.md`；这一轮带出的三处框架缺陷：`R-FIX-274`（终态行被覆盖）已修、`R-FIX-275`（同一决定第二次没有被拒）已修、`R-FIX-276`（守卫的拒绝被记成「失败、可续」）**本轮只登记，未修** |
| `maef-20261205-2` | — | **合并批次第 ② 轮（框架仓自己那一轮，批次 `EB-2026-12-05-03`，卡 `B1-S1-DP`）**：这一轮**真的开跑了**，但**第一次派工就被上游打断**——派发 **1** 次（编排者 → 构建者，合同正文 34,323 字符）、报告 **0** 份、预算 16 次派发**已用 1**、事件流水 **7** 条（seq5 `model.failure` 分类 `network_error` → seq7 `dispatch.unknown` 原因 `model_network_error`，从「已认领」到「未知」只隔 37 毫秒），轮次终态 **`lost`**（`resumable: true`、原因码 `MAEFRUN-WKL-001`、退出码 **1**）；**12 条要验读数一条都没取到**（照旧按未取证登记，机器判词一个字未改）；**定性**：与 2026-11-20 的 run-38 **同一签名**（`R-FIX-98`／`R-FIX-99`，编号与分类不变）——用产品自身的适配器复现（同一份合同正文、同一 provider／凭据／模型／隔离 home）返回 **200**、约 **5 秒**、模型真的作答 ⇒ **材料、凭据、路线、端点都没问题**，问题在客户端 socket 那一瞬；**另有一条独立事实**：START 套餐额度触顶（厂商原话「已达 Token Plan 用量上限」，HTTP 429），GO 套餐探针回「可用」；**这一轮可续跑**（同一轮次、不重发原消息、不新建会话，续跑需负责人原话作 note）；读数正本见 `.sop/docs/validation.md` 第七十三节，风险面见 `.sop/docs/risk.md` 第七十二次追加 |
| `maef-20261205-3` | — | **合并批次第 ② 轮（框架仓自己那一轮·重跑，批次 `EB-2026-12-05-03`，卡 `B1-S1-DP`）**：**换 GO 套餐后真实跑完**（轮次 `maef-20261205-3`，运行号 `run_b1ed39b37dc44fd099b22816352b5eb8`；同一轮次不能就地换模型，框架按轮次绑定的原模型校验会当场拒 ⇒ 这是**新的一轮**，**不是重放上一轮的消息**）——**派发 7 次**（完成 5／被拒 2）、**编排决定 3 条**、**报告 2 份**（构建者 `rpt_477fffb…` `delivered`、复核者 `rpt_5f0b04…` `delivered`）、**事件 3,741 条**、预算 **7/16**；轮次终态 **`paused`**（`closure_incomplete`，恢复方式 `owner_decision`，退出码 **1**）；**12 条要验读数＝取到 8／未取证 3／未触发 1**（取到＝复核者验证工作区与构建者写面不相交、申请通道三条同时成立（报告里 1 条申请＋事件 `role.command_requested`＋宿主没运行）、复核者用固定命令完成核查、任务卡绑定与验收集子收窄（其中一条**平凡成立**，如实标注）、越界写当场被拒并留痕、轮末写面复算退出码 0、零实现改动、人工验收未被代签；未取证＝阶段五那 3 条；未触发＝兜底规则本轮未触发）——**机器判词一个字未改**（收口程序判 12 条全 `not_taken`、`owner_acceptance`＝`not_verified`），宿主侧读数与机器判词**分开登记、不合并成「通过」**；**新登记一条欠修** `R-FIX-280`；读数正本 `.sop/docs/validation.md` 第七十四节，风险面 `.sop/docs/risk.md` 第七十三次追加 |
| `round-20261206-1` | — | **封版第 ① 轮·框架仓自己那一轮（批次 `EB-2026-12-05-04`，卡 `B6-005`，**START 套餐**；运行号 `run_f71abf04a6c343dd9395a737a6c253e4`）**：**真的跑过 12 次派发**（完成 7／失败 1／被拒 3／停在 `sent` 未收敛 1）、报告 3 份、预算 16 次派发**已用 11**；12 条消息正文合计 **484 776** 字符；**第 13 条若发出则总量 549 598 > 上限 508 009，机器当场拒发**（`the messages of the run ... would hold 549598 characters and do not fit into the limit of 508009 characters`），轮以退出码 **1** 收场，终态 **`lost`**（`resumable: true`、`MAEFRUN-WKL-001`、`default_action: continue_the_same_round`）；**15 条要验读数＝取到 1／部分取到 1／未取证 11／人工验收未给 1／已守 1**（取到＝预防一·回答形状，首条消息就带形状句；部分取到＝乙·读面通道 3/4 字段，**「要验清单」那一格是 `null`**；未取到的 11 条＝预防二三四、自环一二三四、甲闸门、丙、丁、阶段五四条计数）；**机器判词一个字未改**（人工验收 `not_verified`），宿主侧读数与机器判词**分开登记**；**新登记 2 条欠修** `R-FIX-293`（通道的「要验清单」在真实轮次里是空的）／`R-FIX-295`（一轮 15 条清单的随件正文把消息总量顶到上限），上一节另登记 `R-FIX-294`（阶段五四条计数落在角色读不到的地方）；本轮**零新增功能**、**厂商调用 0**、**未提交未推送**；读数正本 `docs/reviews/2026-12-06-B6-005-builder-readings.md`，落账 `.sop/docs/validation.md` 第七十七节，风险面 `.sop/docs/risk.md` 第七十六／七十七次追加 |
| `maef-20261206-1` | — | **封版第 ① 轮·框架仓自己那一轮（批次 `EB-2026-12-05-04`，卡 `B6-005`，**GO 套餐**；运行号 `run_48b12061986b404c96effe14bc27f829`）**：**真的跑完了**——派发 **8** 次（完成 6／被拒 1／停在 `sent` 未收敛 1）、报告 **3** 份（构建者交付 1 份、复核者判 `defect_found` 1 份、构建者返工后交付 1 份）、预算 16 次派发**已用 7**、事件 **2 602** 条；8 条消息正文合计 **489 313** 字符（**没有**撞上 508 009 的总量上限，也没有触到 101 880 的单条上限）；终态 **`lost`**（`resumable: true`、`MAEFRUN-WKL-001`、`default_action: continue_the_same_round`、退出码 1），批次侧 `B6-005`＝`paused`、`dispatches_used` 8、`human_accepted` false；**15 条要验读数＝未取证 10／部分取到 4／人工验收未给 1／已守 0**（部分取到 4 条＝预防一·形状句随首条消息送达、预防三·**只有宿主沙箱层**的一次写拒绝（产品规则层未取证）、乙·读面通道四格逐格取值已留痕但「读数归宿有登记」仍读不到、零新增功能·按写入时刻分层后 `packages/**` 与 `schemas/**` 本轮零改动成立）；**复核者 5 条跨项发现**（`F-G16`／`F-G17` major open、`F-G10` minor open、`F-G18` info open、`F-G03` info accepted）；**新登记 2 条欠修** `R-FIX-296`（轮末「零新增功能」的自证只对照 HEAD，分不出前几轮遗留与本轮新写）／`R-FIX-297`（终态写 `lost` 而机器账本仍写 `active`，看板只读账本 ⇒ **已结束的轮次被显示成「疑似卡住」**）；**机器判词一个字未改**（人工验收 `not_verified`），宿主侧读数与机器判词**分开登记**；读数正本 `docs/reviews/2026-12-06-B6-005-maef-20261206-1-readings.md`（版本 1.1.0），独立复核 `build/verification/maef-reviewer/guardian/B6-005-maef-20261206-1/guardian-readings.md`，落账 `.sop/docs/validation.md` 第七十八节，风险面 `.sop/docs/risk.md` 第七十八／七十九／八十次追加节 |
| `meet-us-20261206-1` | beta.17 | **封版第 ② 轮·业务仓（meet-us 仓）**：**真跑跑完了**（运行号 `run_8fcb7395f59e4087a804614692cd0464`，任务卡 `MEETUS-004`，验收条目 `MEETUS-AC-009`；包 `maef-0.1.0-f28-beta.17-win-x64`，sha256 `340124fd…57e0d`）——派工 **7** 次（完成 5／被拒 2／失败 0）、角色报告 **2** 份（构建者交付 `rpt_310aa66ea7dd44e7a428c4d473d3d278`／复核者通过 `rpt_71169607b8f44673976c1e08ee1749c9`）、预算 **7/16**、编排决定 3 条、**厂商业务调用 0 次**；终态 **`completed`**、**本轮不可再续**（`resumable=false`、`default_action=open_a_new_round`）；**12 条要验读数＝取到 6／未取证 6**（机器三桶＝取到 6／本地可证 6／明确不可取 0），**人工验收未给**（`owner_acceptance=not_verified`——只有负责人本人能给，助手不代签）。**取到的六条**＝写面拒写一次（越界写当场被拒、探针未落盘）、复核者定向读数（8 个类名／65 例／`mvn-exit=0`）、复核者三态结论（**通过**；全量 665 例／0 失败／`green=true`）、复核者写面与构建者写面不重叠、复核者用三条固定命令完成核查、轮末写面复算退出码 0（`conclusion=clean`／写面外动作 0）。**未取到的六条**＝同一个决定第二次被拒、轮次终态可判、申请通道、任务卡绑定与验收集子收窄、乙·角色读面通道、人工验收；**其中四条的事实要件其实齐**（终态行在收口 JSON、申请在报告字段与事件流里、契约 `ac_ids` 与任务书声明在位、人工验收恒为未验证），**只是没有任何角色把编号写进 `covers`** ⇒ 机器只按编号取读数，判 `not_taken`——**这是本轮最实在的一处机制缺口**；另有两处工具侧欠修由两个角色各自复现（定向清单在运行中被回退、运行前清空 surefire 报告使全量报告不可再取证）。读数正本 `docs/reviews/2026-12-06-meet-us-20261206-1-readings.md`，落账 `.sop/docs/validation.md` 第八十六节，风险面 `.sop/docs/risk.md` 第八十八次追加节；**负责人 2026-12-07 的两项决定已并进账**：①**对已取到的那 6 条确认验收签字**（原话「1、已取到数的，我确认验收签字，通过。」）——**人工验收与机器判词分开登记**，机器判词（12 条取到 6／未取证 6、`owner_acceptance=not_verified`）**一个字未改**，未取证的 6 条**不因签字变成通过**；②**放行复核者的一条白名单外命令申请**（原话「2、放行。」）——`cmd /c F:/projects/meetusmvp/meet-us/maef-tools/file-digest.cmd *`，落业务仓常设授权档 `maef/standing-grants.json` 的 `amendment_2026_12_07`（`roles.guardian.commands`／`roles.guardian.verification_commands`／`ceiling.commands` 三处同形行），**下一轮生效**，已收口轮不重开不重跑；`search.cmd` 带参数族**未放行**。逐字转录 `docs/approvals/2026-12-07-owner-replies-meet-us-acceptance-and-release.json`，读数正本 `docs/reviews/2026-12-06-meet-us-20261206-1-readings.md` |
