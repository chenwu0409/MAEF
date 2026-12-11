# 最小三角色工作闭环合同草案（提议，未实现、未授权）

日期：2026-11-16。起点 `ea65e43`（`b1-dev`）。作者：OpenCode 普通 Build 会话（单一代码写入者）。本文只是**合同草案**，不含运行时实现，不代表人类批准，不代表 B1-S1 验收，也不代表"已能 Multi-Agent 开发 MAEF"。

本文按 `docs/reviews/B1-gui-first-package-worktree-review.md` 的 R3/R4/R5 与"实施口径 1–7"整体重写；上一版的对应段落被本版取代，历史内容不删除保留在本仓库的版本记录里。

## 0. 标注约定（全文强制）

- **[提议]** = 本文设计的主张，尚未实现、尚未验证。
- **[固定 SDK/源码可查]** = 在本机固定的 `@opencode/client` / `@opencode/plugin` / `@opencode/schema` **2.3.0** 产物里可直接查到的协议事实：类型声明、路由字面量或 schema。**每一条都注明包版本、文件、符号与路由**。
- **[NOT_RUN]** = 本轮没有实际运行、不能声称通过的事项。

规则：**"类型/路由可查" ≠ "端到端跑通"**。凡本轮没有真实调用过的原生 API，其行为一律标 [NOT_RUN]，不得因为类型声明存在就写成"已验证可用"。

本轮所有原生事实的来源目录固定为 `plugins/maef-desktop-panel/node_modules/@opencode/`（`client`/`plugin`/`schema` 三个包均为 `2.3.0`，见各自 `package.json` 的 `version`）。官方文档 `https://opencode.ai/docs/api/` 仅用于交叉核对路由名，不作为唯一依据。

## 1. 目标与非目标

**目标（提议）**：负责人从**一个** MAEF 入口交给 Orchestrator 一张小型真实代码任务；Orchestrator 经 MAEF 执行层把工作派给 Builder；Guardian **独立**检查真实改动与测试，出具可验证的复核结论；Builder 修复后 Guardian 复核；Orchestrator 汇总；人确认。全过程不需要人工搬运各角色报告，中断后可从已保存证据接续。

**非目标**：完整 Dashboard、自动换模型、成本预测、数字分身、把 Session 角色配置当 OS 隔离、多任务并行、跨项目团队、Desktop 插件真实加载。

**本轮边界**：本轮只交付本文（合同）+ 第一包的 GUI 边界修复。**新增原生 Session 0，原生模型调用 0**，未启动原生实验实例，未注册 Desktop 插件，未修改全局配置，未提交 Git。

## 2. 角色与 Session 拓扑（提议）

| 角色 | 原生形态 | 数量 | 唯一职责 | 禁止 |
|---|---|---|---|---|
| Orchestrator | **独立顶层 Session** | 1 | 解析任务、生成结构化派发意图、决定返工、汇总 | 直接改源码；直接调用控制 API 绕过执行层 |
| Builder | **独立顶层 Session** | 1 | **唯一源码写入者** | 改 `.sop/tasks.json`；改守卫/安全策略；自证验收 |
| Guardian | **独立顶层 Session** | 1 | 独立读代码、跑检查、出具可验证意见 | 改源码；替人签署 |

- 三者是**三个平级顶层原生 Session**，不是原生 child subagent，不共享一个会话的消息流。
- Orchestrator **不是** Builder/Guardian 的父会话；MAEF 不使用原生 subagent 树。
- 每个角色的 Session 由 MAEF 执行层创建（Core 生成 `sessionId` 并随意图持久化，沿用 `packages/maef-core` 现有的 `RoleStep.nativeSessionId` 约定）。

**反冒充条款（提议）**：派发内容必须来自 Orchestrator **机器可解析的结构化意图**（JSON schema 校验后由执行层翻译成发往目标 Session 的消息）。禁止"宿主脚本按固定顺序念三段提示词"冒充自主组织；禁止执行层在没有结构化意图的情况下自行生成任务文本；禁止把 Builder/Guardian 的自述当作 Orchestrator 的派发。

## 3. ID 体系与账本（提议）

| 对象 | ID | 生成方 | 持久化位置 |
|---|---|---|---|
| 任务 | `TASK-<ledgerId>` | 人类/受控写入者 | `.sop/tasks.json`（**唯一**工程完成账本） |
| 运行 | `RUN-<n>-<taskId>` | MAEF 执行层 | `.sop/evidence/<runId>/run.json`（**唯一**权威运行记录，见 §7） |
| 派发 | `DISPATCH-<runId>-<seq>` | MAEF 执行层 | 同上 `run.json` |
| 报告 | `REPORT-<runId>-<role>-<seq>` | 执行层（收到模型输出时） | `.sop/evidence/<runId>/reports/` |
| 原生会话 | 原生 `ses...` | MAEF 执行层（Core 生成） | 随 intent 落盘，原生运行时持有 |
| 原生消息键 | `msg_maef_<runId>_<dispatchId>` | MAEF 执行层（**发送前**生成并落盘） | 同上 `run.json`，字段 `nativeMessageKey` |

- 运行记录**引用** `.sop/tasks.json` 中的任务 ID，**不复制**工程完成状态、不另建一份"完成清单"。
- **单一受控写入者**维护 `.sop/tasks.json`：本阶段指定为 MAEF 执行层（受控写入接口），Builder 与 Guardian 一律只读该文件；模型输出中的"已完成"字样永远只是数据，不写账本。
- 派发意图与原生消息键在**发往模型之前**落盘（见 §6、§7）。

## 4. 固定 OpenCode 2.3.0 的协议事实（逐条注明来源）

本节只列**可查**的事实。凡涉及"运行时如何表现"，一律在条目内标 [NOT_RUN]。

### 4.1 发消息

**[固定 SDK/源码可查]** `POST /api/session/{sessionID}/prompt`
- 路由字面量：`plugins/maef-desktop-panel/node_modules/@opencode/client/dist/chunks/contract-qdgaygb4.js` 第 330–346 行（`prompt: (input, requestOptions) => request({ method: "POST", path: \`/api/session/${encodeURIComponent(input.sessionID)}/prompt\`, body: { id: input["id"], text: input["text"], ... } })`）。请求体的 `id` 字段被显式传给服务端。
- 输入类型：`SessionPromptInput`，`@opencode/client/dist/promise/generated/types.d.ts` 第 4283 行起：`{ sessionID: string; id?: string | null; text: string; files?; agents?; skills?; metadata?; delivery?: "steer" | "queue"; resume? }`。
- 输出类型：`SessionPromptOutput = SessionInboxUser`（同文件第 3604 行起）：`{ id: SessionMessageID; sessionID: SessionID; time; type: "user"; payload; delivery }`。
- 插件侧对应能力：`ctx.session.prompt`，`@opencode/plugin/dist/promise/session.d.ts` 的 `SessionDomain = Pick<SessionApi, "list" | "create" | "get" | "remove" | "switchAgent" | "switchModel" | "prompt" | "generate" | "command" | "compact" | "synthetic" | "interrupt" | "update" | "move" | "context"> & Pick<ExperimentalSessionApi, "wait" | "instructions"> & { hook }`。
- **[NOT_RUN]** 本轮没有真实发送过一条 prompt；"服务端接受调用方自选 `id` 并原样回显"是**待验证**行为，不是已证事实。

### 4.2 读取消息与结果

**[固定 SDK/源码可查]**
- `GET /api/session/{sessionID}/message/{messageID}`：`contract-qdgaygb4.js` 第 479–487 行（`session.message.get`）。输入 `SessionMessageGetInput = { sessionID: string; messageID: string }`（types.d.ts 第 4457 行），输出 `SessionMessageGetOutput = SessionMessageInfo`（第 4461 行）。
- `GET /api/session/{sessionID}/message`：`contract-qdgaygb4.js` 第 1032–1041 行（**顶层** `message.list`，不在 `session` 下）。输入 `MessageListInput = { sessionID: string; limit?; order?: "asc" | "desc"; cursor?; type?: "user" | "synthetic" | "system" | "skill" | "shell" | "assistant" | "compaction" | "idle" | "agent-switched" | "model-switched" | "location-switched" }`（types.d.ts 第 4831 行），输出 `SessionMessagesResponse = { data: SessionMessageInfo[]; cursor: { previous?; next? } }`。
- `GET /api/session/{sessionID}/context`：`contract-qdgaygb4.js` 第 417–423 行；插件侧 `ctx.session.context`（`SessionDomain` 含 `"context"`），输入 `SessionContextInput = { sessionID: string }`（types.d.ts 第 4411 行），输出 `SessionContextOutput = SessionMessageInfo[]`（第 4414 行）。
- **注意**：插件 `ctx` **没有** `message` 域（`@opencode/plugin/dist/promise/plugin.d.ts` 的 `Context` 只有 `app/location/options/agent/aisdk/command/credential/event/experimental/integration/mcp/model/permission/plugin/provider/reference/rpc/session/shell/skill/storage/tool/vcs/websearch/worktree`）。上一版草案写的 `ctx.message.list` **不存在**，已删除。独立 Core 没有插件 `ctx`，只能走 HTTP 路由或 `@opencode/client`。

**[固定 SDK/源码可查]** 消息 ID 的形状：`@opencode/schema/dist/session-message.js` 第 19–21 行：`export const ID = Schema.String.check(Schema.isStartingWith("msg_"))`，`create: () => schema.make("msg_" + ascending())`，`fromEvent: (eventID) => schema.make(eventID.replace(/^evt_/, "msg_"))`。即原生消息键**必须**以 `msg_` 开头。

### 4.3 会话归属（S1 的相关事实）

**[固定 SDK/源码可查]**
- `GET /api/session/{sessionID}`：`contract-qdgaygb4.js` 第 273–280 行。输入 `SessionGetInput = { sessionID: string }`（types.d.ts 第 4232 行），输出 `SessionGetOutput = SessionInfo`（第 4235 行）。
- `SessionInfo`（types.d.ts 第 3221 行起）含 `id`、`parentID?`、`projectID: ProjectID`、`location: LocationPublicRef`、`cost: MoneyUSD`、`tokens: TokenUsageInfo`、`outcome?: "succeeded" | "failed" | "interrupted"`、`time: { created; updated; busy?; idle?; ... }`。
- 因此：**"可查某个 Session 的归属（项目与目录）"是成立的**，`packages/maef-adapter-opencode` 一直用这一路径做精确回读。

**必须区分的两件事（上一版草案把二者混为一谈）**：

| 命题 | 结论 | 依据 |
|---|---|---|
| 可以查到**某个已知 sessionID** 的原生项目/目录归属 | **成立** | 上面的 `session.get` / `SessionInfo.location` |
| 主进程可以**可信获知"某个窗口当前正在看哪个 Session"** | **不成立** | 固定 2.3.0 的公开插件 API 中没有"窗口 → 当前 Session"的映射：窗口侧 `ctx.sessions.current()`（`@opencode/plugin/dist/gui/context.d.ts`）能给出**本窗口自己**的会话，但主进程侧的 `MainContext`（`@opencode/plugin/dist/gui/main.d.ts`）只有 `storage/log/app/serverEndpoints/windows/embeds/cli`，没有 `sessions` 域 |

后一条正是桌面面板 S1 的真问题。GUI 侧已用"人工授权的项目范围文件"失败关闭处理（`~/.maef/panel-scope.json`，缺失/非法 ⇒ `unauthorized`），详见 `docs/reviews/B1-gui-review-fixes-result.md`；**它不是本合同要解决的运行时能力缺口**，本合同的执行层由人指定目标 Session，不依赖窗口。

### 4.4 权限（**上一版草案此处输入类型是错的，已更正**）

**[固定 SDK/源码可查]** 会话权限三件套（路由在 `contract-qdgaygb4.js` 第 1309 / 1332 / 1339 行；类型在 types.d.ts 第 5307 / 5313 / 5320 行）：

| 插件侧 | HTTP 路由 | 输入类型 | 输出 |
|---|---|---|---|
| `ctx.permission.list` | `GET /api/session/{sessionID}/permission` | `PermissionListInput = { sessionID: string }` | `PermissionRequest[]`（`PermissionListOutput`；`PermissionRequest` 定义见 types.d.ts 第 1113 行：`{ id; sessionID; action; resources[]; save?; metadata?; source?; message? }`） |
| `ctx.permission.get` | `GET /api/session/{sessionID}/permission/{requestID}` | `PermissionGetInput = { sessionID: string; requestID: string }` | `PermissionRequest` |
| `ctx.permission.reply` | `POST /api/session/{sessionID}/permission/{requestID}/reply` | `PermissionReplyInput = { sessionID: string; requestID: string; decision: "once" \| "always" \| "reject"; message? }` | `void` |

`PermissionDomain = Pick<PermissionApi, "list" | "get" | "reply"> & { hook; ask }`（`@opencode/plugin/dist/promise/permission.d.ts`）。

**[固定 SDK/源码可查]** **另一个不同**的 API：`permission.request.list`，路由 `GET /api/permission/request`（`contract-qdgaygb4.js` 第 1271–1281 行），输入 `PermissionRequestListInput = { location?: { directory? } }`（types.d.ts 第 5258 行），输出 `PermissionRequestListOutput = { location: LocationPublicRef; data: PermissionRequest[] }`。**它按目录列请求，与会话权限不是同一件事。** 上一版草案把它的输入类型安到了 `permission.list` 上，已更正；本合同只使用会话三件套，并把 request 形态的 API 列为**不使用**。

**[提议]** 派发初期一律 `decision: "reject"` 或不主动回复，等人决定；**不**使用 `"always"`。

### 4.5 取消

**[固定 SDK/源码可查]**
- `POST /api/session/{sessionID}/interrupt`：`contract-qdgaygb4.js` 第 465–471 行；`SessionInterruptInput = { sessionID: string }`，`SessionInterruptOutput = SessionInterruptResponse`（types.d.ts 第 4448–4452 行）。
- `session.inbox.cancel`：`SessionInboxCancelInput = { sessionID: string; inboxID: string }`（types.d.ts 第 4432 行），输出 `void`。

**[提议]** 暂停流程时先 `interrupt`（中止当前运行），再 `inbox.cancel`（撤回排队未投递的消息），两者结果都写入运行记录。

### 4.6 事件

**[固定 SDK/源码可查]** `ctx.event.subscribe`（`@opencode/plugin/dist/promise/plugin.d.ts` 的 `Context.event`）。`session.execution.started` / `.succeeded` / `.failed` / `.interrupted` 的载荷在 types.d.ts 第 1787–1860 行附近，其 `data` **只含 `sessionID`**（`failed` 另含 `error`，`interrupted` 另含 `reason`）。

**含义（重要）**：执行事件只能反映**会话级**状态，**无法单独识别"某一次派发的结果"**。派发归属只能靠 §6 的调用方自选消息键。

### 4.7 明确不成立的主张

- **不存在** exactly-once 保证。官方文档说明：重试一个已 pending 或已投递的 ID 会返回原受理结果而不重跑钩子。因此本合同**不宣称** exactly-once，只宣称"按原消息键核对 + 不自动重发"。
- 官方文档同时说明 prompt 钩子**不是** exactly-once 的副作用边界。
- **[NOT_RUN]** 上述能力从未在本轮真实调用过；仅类型、路由与文档核对。

## 5. 回复归属规则（R3 的正面回答）

### 5.1 原生类型给出的事实

**[固定 SDK/源码可查]**
- `SessionMessageAssistant`（types.d.ts 第 3715–3742 行）的字段是：`id`、`metadata?`、`time{created; firstToken?; streamed?; completed?}`、`type: "assistant"`、`agent`、`model`、`content[]`、`snapshot?`、`finish?: "stop" | "length" | "tool-calls" | "content-filter" | "error" | "unknown"`、`rawFinish?`、`native?`、`cost?`、`tokens?`、`error?`、`retry?`。**其中没有任何指向"触发它的 user 消息"的字段。**
- `SessionInboxUser`（第 3604 行起）有自己的 `id: SessionMessageID`，与 assistant 的 `id` 是**不同对象**的 ID。
- 因此**不能**由类型推出"`assistant.id` 等于 `prompt.id`"，也**不能**由类型推出任何"assistant 属于哪条 user 消息"的直接关联。
- 唯一可用的顺序线索是 `GET /api/session/{id}/message` 返回的**有序数组**（可 `order=asc`），以及 `session.execution.*` 事件（只带 `sessionID`）。

### 5.2 归属规则（**[提议]**，运行时语义 [NOT_RUN]）

对一次派发 `D`（其原生消息键为 `K = msg_maef_<runId>_<dispatchId>`）：

| 概念 | 定义 |
|---|---|
| 输入消息 | 会话消息列表中 `id === K` 的那条 `type: "user"` 消息 |
| 实际执行 | 输入消息被投递之后发生的模型执行（由 `session.execution.*` 事件观察到会话级开始/结束） |
| 输出集合 | `GET /api/session/{id}/message`（`order=asc`）中**出现在输入消息之后**的全部 `type: "assistant"` 消息 |
| 终止结果 | 输出集合中最后一条 assistant 消息的 `finish`（`stop`/`length`/`tool-calls`/`content-filter`/`error`/`unknown`）与 `error?` 字段 |

**证据强度声明（必须写进实现与报告）**：
1. 输入消息可**按 ID 精确取回**（`session.message.get`，路由 `GET /api/session/{id}/message/{messageID}`）——这一步是 [固定 SDK/源码可查] 的。
2. 输出集合的"在输入之后"是**按有序数组的位置**判定的**提议算法**。原生类型**没有**父子关联字段，故这一步**没有**类型级证据；其运行时语义为 [NOT_RUN]，必须用第一阶段的真实只读演练验证一次，验证前不得声称"归属可靠"。
3. 一次派发可能产生**多条** assistant 消息（工具回合、追问、多次续写）。本合同按"输出集合"整体对待，**不**要求一派一答。
4. 若 `K` 在会话消息列表中**不存在**，说明该键未被受理或已被清理 → 状态 `UNKNOWN`，转人工核对（§8），**不自动重发**。

## 6. 派发意图、原生消息键与执行层

### 6.1 执行模块的落点（口径 3：只选一个）

**[提议] 唯一落点：`packages/maef-orchestrator`（新包）。**

理由与边界：
- MAEF 的独立 Core **没有**插件 `ctx`（§4.2 已核实），所以执行层不能假设自己能拿到 `ctx.session.prompt`；它必须像现有 `packages/maef-adapter-opencode` 一样，通过 `@opencode/client` 的 HTTP 路由访问原生运行时。
- 因此执行层是**独立包**，依赖既有 `packages/maef-core`（账本、意图、存储）与既有 `packages/maef-adapter-opencode`（原生 HTTP 通路），**不新建第二个 Core**。
- 上一版草案在 "`packages/maef-core` 侧的新模块" 与 "`packages/maef-orchestrator`" 之间二选一，让实现者自行选择包名；本版**确定一个**并只写这一个。

**需要扩展的 Core 接口（新增，属架构扩展，本轮只描述不实现，待人决定见 §14）**：`packages/maef-core/src/types.ts` 的 `SessionAdapter`（第 214 行起，现有 `describe()` / `probe()` / `createTopLevelSession()` / `getSession()`）建议增加三个方法：

```ts
// [提议] 追加到 SessionAdapter（未实现）
sendPrompt(input: {
  sessionId: string;        // 已有原生会话 ID
  messageId: string;        // 调用方自选原生消息键，必须以 "msg_" 开头
  text: string;
  metadata?: Record<string, unknown>;
}): Promise<{ inboxMessageId: string }>;

readMessages(input: {
  sessionId: string;
  messageId?: string;       // 省略则列全部
  order?: "asc" | "desc";
  limit?: number;
}): Promise<{ messages: SessionMessageSummary[] }>;

cancelSession(input: {
  sessionId: string;
  inboxMessageId?: string;
}): Promise<{ interrupted: boolean }>;
```

`SessionMessageSummary` 是 MAEF 自有的最小投影（`id`、`type`、`role`、`finish`、`createdAt`、`error`），**原生类型不越过 Adapter 边界**（与 `packages/maef-core/src/types.ts` 现有注释一致）。

### 6.2 意图 schema 与执行步骤

**[提议]** 意图 schema：

```
{ taskId, runId, dispatchId, toRole, objective, fileScope[], acceptanceCriteria[],
  commands[], networkDestinations[], budget{ maxTurns, maxWallClockMin }, stopConditions[], inputRefs[] }
```

执行层步骤（顺序不可交换）：

1. 校验意图 schema；`toRole ∈ {builder, guardian}`；`fileScope` ⊆ 任务允许范围；`commands` ⊆ 白名单；`networkDestinations` ⊆ 白名单；`budget` ≤ 阶段上限（§11）。
2. **生成并落盘原生消息键** `K = msg_maef_<runId>_<dispatchId>`，先做形状核验（`/^msg_[A-Za-z0-9._-]{1,96}$/`，且必须满足原生 `msg_` 前缀约束 §4.2），写入 `run.json` 的 `nativeMessageKey` 字段并**原子落盘**（§7）。
3. **落盘派发意图**（`INTENT_PERSISTED`）到 `run.json`（同一次原子写）。
4. 用 Core 生成的 `sessionId` 查回目标原生 Session（沿用 `SessionAdapter.getSession` 的精确回读），确认存在且归属符合意图。
5. 发送 `POST /api/session/{id}/prompt`，**body 的 `id` 就是 `K`**；`metadata` 携带 `taskId`/`dispatchId`/`runId` 供对账（`metadata` 不发给模型，只随消息存储，参见 `SessionRequestMessage` 的注释）。
6. 回包是 `SessionInboxUser`：记录其 `id`；**若与 `K` 不一致**，记为 `ackMismatch`，进入 `UNKNOWN`（**不**当成成功）。
7. 轮询 `GET /api/session/{id}/message`（或 `session.message.get` 精确取 `K`），按 §5.2 的归属规则收集输出集合，直到出现终态或到达 `budget.maxWallClockMin`。
8. 保存 `REPORT-<runId>-<role>-<seq>`（正文**原样**保存，脱敏后），推进到 `REPORTED`。

**执行层不做什么**：不让模型直接调用 Core 控制 API；不解释模型输出为"已完成"；不代签 Guardian 结论或人类批准；不在 `UNKNOWN` 时重发；不自动切换 provider/model；不写 `.sop/tasks.json` 以外的工程账本；不写 `run.json` 以外的运行状态文件。

### 6.3 有限状态机

运行状态：`PENDING → DISPATCHED → RUNNING → REPORTED → (REWORK → DISPATCHED) → REVIEWED → SUMMARIZED → DONE`
任何状态可进入 `PAUSED`（限额/故障/需人判断），`PAUSED` 只能由**显式恢复**离开。

派发状态：`INTENT_PERSISTED → SENT → ACKED → OBSERVED | UNKNOWN`

- `INTENT_PERSISTED` 之前绝不发出任何模型调用；**消息键在 `INTENT_PERSISTED` 同一次原子写中落盘**。
- `SENT` 之后没有拿到回包（网络错/超时）⇒ `UNKNOWN` ⇒ **不自动重发**，转人工核对（用 `K` 精确回读，见 §8）。
- `ACKED` 之后按 `K` 观察；**ID 不同的新消息不视为本次派发的结果**。
- `UNKNOWN` 与 `PAUSED` 都必须留下可恢复证据（§8）。

## 7. 运行记录的持久化（口径 4）

**[提议]** 具体到"写一个 run.json"是不够的；本版给出五条硬要求。

| 方面 | 决定 |
|---|---|
| **权威位置** | `.sop/evidence/<runId>/run.json` 是**唯一**权威运行记录。报告正文在 `.sop/evidence/<runId>/reports/`。工程完成状态**只**在 `.sop/tasks.json`，运行记录只**引用**任务 ID。 |
| **原子更新** | 每次状态转换写 `run.json.tmp` → `fsync` → `rename` 覆盖 `run.json`（同目录同卷的 rename 在本地文件系统上是原子替换）。**状态字段与 payload 必须同一次提交**，不允许出现"状态是 SENT 但消息键没落盘"的中间文件。读者永远读到完整的旧版本或完整的新版本。 |
| **并发锁** | 每个 run 目录一个独占锁文件 `.sop/evidence/<runId>/run.lock`，用 `O_CREAT | O_EXCL` 创建，内含 `pid`、启动代次与时间戳。第二个执行者拿不到锁 ⇒ **拒绝写**并退出，不得两个写者并发改同一个 run。 |
| **崩溃恢复** | 启动时扫描 `.sop/evidence/*/run.json`：① `SENT`/`ACKED` 等未完成态 ⇒ 标记 `UNKNOWN` 并**暂停**，等人核对；② 残留 `run.lock` 若是本进程持有的以外的 ⇒ 先判定进程是否存活，存活则拒绝启动该 run，已死则记录"上次运行中断"并接管；③ `run.json.tmp` 残留 ⇒ 忽略（rename 是原子的，tmp 不参与读取）并记录一次清理事件。**恢复路径绝不重发未确认的调用。** |
| **DONE ≠ 人类验收** | `DONE` 只表示**本次运行的机器流程结束**。人类验收是**另一个状态**（`ACCEPTED`），只能由人写入；运行记录里的任何字段都不构成验收。`.sop/tasks.json` 的任务状态也只由受控写入者改。 |

## 8. 中断、限额与恢复（提议）

触发暂停的五种情形：消息/turn 限额到达、墙钟预算到达、权限请求需要人决定、API 缺口或异常、运行记录本身不可信（锁冲突、原子写失败）。

暂停时**必须**先落盘：

1. **已知状态**：运行状态、派发状态、每个角色的最后一步。
2. **未确认副作用**：已发出但未确认的原生消息键列表（`K`）、已中断/已取消的消息、是否已产生原生文件改动。
3. **剩余步骤**：以有序列表写出下一步动作。
4. **验证**：已跑过的命令与退出码。
5. **当前文件摘要**：改动文件列表 + 每文件的内容摘要（用于恢复时核对，而不是相信口头描述）。

**恢复时**先查磁盘（`git diff --name-only` / `git diff`）、再查测试（重跑命令）、再查消息（用 `K` 走 `GET /api/session/{id}/message/{messageID}` 精确回读，`K` 不存在再看 `GET /api/session/{id}/message` 有无在途消息），**不**以新模型的口头"我已经做完了"作为接收依据。

**不自动切换 provider/model**：任何 provider/model 变更需要人决定。

## 9. 首张低风险任务（口径 5：具体到文件与 AC）

**[提议]** 本合同第一张真实任务选定为 **"读模型区分 partial 与 failed"**，理由：纯展示层、纯函数、无授权/安全/幂等/迁移风险、可由既有测试与既有 GUI/CLI 一致性测试直接判定。

**允许改动的文件（白名单，超出即停）**：

- `packages/maef-gui/src/view-model.ts`
- `packages/maef-gui/src/render.ts`
- `packages/maef-gui/tests/view-model.test.ts`
- `tests/integration/gui-parity.test.ts`

**明确不改**：授权/权限逻辑、安全守卫、`initialization` 幂等路径、数据库迁移、Core 存储格式、`.sop/tasks.json`、发布与打包脚本、OpenCode 本体、桌面面板插件。

**验收口径（AC）**：

- **AC-W1**：`buildStatusView` 在 `operation.status === "partial"` 且**至少一个角色 `bound`** 时返回 `state === "partial"`（新增 `TeamState` 成员 `"partial"`）；若**没有任何**角色 bound，仍返回 `"failed"`。当前实现（`view-model.ts` 第 242 行把 `partial` 与 `failed` 合并）必须被区分开。
- **AC-W2**：`renderStatusView` 对 `partial` 输出 `state: partial` 一行；`tests/integration/gui-parity.test.ts` 增加一个 `partial` 用例，断言 GUI 读取器文本与 `maef status --format text` **逐字一致**。
- **AC-W3**：`packages/maef-gui/tests/view-model.test.ts` 新增至少 2 个用例（部分绑定的 partial、全部未绑定的 partial），且既有 12 个用例不回归。
- **AC-W4**：全量 `pnpm run verify` 与 `pnpm run test` 退出码 0；`python scripts/validate-kit.py` 退出码 0。
- **AC-W5**：改动文件集合等于白名单（`git diff --name-only` 与白名单逐一比对，多一个即失败）。
- **AC-W6**：Guardian 的复核意见若指出缺陷，必须**引用文件与行号**并给出**可复现的检查**（命令 + 期望输出）；无法给出这两样的意见**不作为返工依据**。

**Guardian 不得编造缺陷（口径 5 的硬条款）**：
- 如果 Guardian 复核后**没有发现真实缺陷**，它必须出具"未发现缺陷"的结论，流程直接进入汇总。
- **不得**为了满足"至少一条返工"而编造缺陷，**不得**在正式产品里故意保留缺陷来制造返工。
- 若需要**演示**返工路径，使用**明确标记的受控故障夹具**（例如在测试里构造一个 `partial` payload），而不是污染产品代码。

**任务本身仍由人批准**：本草案不批准这张任务，只把它写成可签发的合同。签字人是负责人。

## 10. 假替身自动化方案（提议，第一阶段，本地）

第一阶段**不调用任何原生模型**，用假 Adapter + 合成 Core：

| 场景 | 期望 |
|---|---|
| 意图 schema 非法（未知角色/越界文件/越界命令/越界网络） | 执行层拒绝，**不发**模型调用 |
| 意图合法 | 原子写入 `INTENT_PERSISTED` + `nativeMessageKey` → 发出一次调用 → 记录 `messageID` |
| 发送返回但未确认 | 状态 `UNKNOWN`，**不重发**，产出人工核对清单（附 `K`） |
| 回包 `id` 与 `K` 不一致 | `ackMismatch` ⇒ `UNKNOWN`，不重发 |
| 回复乱序 / 来自其他 dispatch 的回复 | 不被采纳为本次结果 |
| 模型输出自称"已完成" | 只作为报告数据保存，**不**写账本、不推进工程完成状态 |
| Guardian 缺文件行号或复现步骤 | 视为不合格复核，退回返工 |
| Guardian 报告"未发现缺陷" | 流程进入汇总，**不**触发返工，**不**编造缺陷 |
| 预算/墙钟到达 | 落盘五项内容 → `PAUSED`，等待显式恢复 |
| 两个写者并发写同一 run | 第二个因拿不到 `run.lock` 而拒绝写并退出 |
| 原子写中断（模拟 `.tmp` 残留） | 读取仍得到完整旧版本；残留被记录并清理 |
| 崩溃恢复扫描 | `SENT`/`ACKED` 未完成态被判为 `UNKNOWN` 并暂停，**不重发** |
| 恢复 | 从磁盘/测试/消息证据重建状态，不采信口头接收 |

**证据**：每个场景一份 `.sop/evidence/<runId>/…` 记录 + 行为测试文件。

## 11. 预算（口径 6：按完整消息序列推导）

### 11.1 先退役"固定 6 次"

上一版草案写"模型调用 ≤ 6"。该数字**未被证明**：它既不是按消息序列推导的下界，也不是任何运行时可计数的量。**本版废止该数字**，改为"消息序列下界 + 三条计量"。

### 11.2 完整消息序列（turn 级）

一次**代码演练**（含一次返工与一次复核）的最小 turn 序列：

| # | 所在 Session | 内容 |
|---|---|---|
| 1 | Orchestrator | 读任务 → 产出结构化派发意图 |
| 2 | Builder | 收到意图 → 实施 → 出具报告 |
| 3 | Guardian | 收到复核请求 → 独立复核 → 出具意见 |
| 4 | Builder | 收到返工 → 修复 → 出具报告 |
| 5 | Guardian | 收到复核请求 → 复核 → 出具结论 |
| 6 | Orchestrator | 汇总 |

**turn 级下界 = 6**（无返工时 = 4：1/2/3/6）。但**一个 turn 内的模型调用次数不固定**：agent 循环里的工具回合会再触发模型调用，而公开 API **不暴露每次内部调用的计数**（`SessionInfo` 只给累计 `cost` 与 `tokens`）。所以预算不能写成"模型调用次数"。

### 11.3 三条计量

1. **turn 级**：一次派发 = 一个 turn；上限按场景给（见下表）。
2. **墙钟**：按场景给。
3. **用量读回**：演练结束（以及暂停时）从 `GET /api/session/{id}` 读 `SessionInfo.cost` 与 `SessionInfo.tokens`（[固定 SDK/源码可查]，§4.3），与批准时人给的**用量上限**比对，超出即暂停并上报。**这个上限必须由人按真实 provider/model 定**，本合同不预设数字。

### 11.4 两类预算分开

| | 只读演练（第二阶段） | 代码演练（第三阶段） |
|---|---|---|
| 原生 Session | 3（Orchestrator/Builder/Guardian 各 1） | 3（同上） |
| turn 级消息 | **≤ 5**（必要 4 + 1 次澄清） | **≤ 8**（必要 6 + 返工与复核余量 2） |
| 墙钟 | ≤ 20 分钟 | ≤ 45 分钟 |
| 改动文件 | 0 | ≤ 5（白名单 4 个 + 至多 1 个测试夹具） |
| 用量上限 | 人批准时给出，按 `cost`/`tokens` 读回比对 | 同左 |
| 前置 | 负责人批准实例、目录、模型、调用数、Session 预算 | 同左 + 批准 §9 的具体任务 |

### 11.5 模型网络目的地

- MAEF ↔ 原生运行时走**本地回环**（`http://127.0.0.1:*`）只是 MAEF 与 OpenCode 之间的通道。
- **模型流量仍会离开本机到 provider**。"调用的是本地 API"**不等于**"模型不联网"。真实目的地由**人批准时指定的 provider/model** 决定，不由本合同推定；未批准前**不发起任何真实调用**。
- 合同默认**不**允许模型访问除批准 provider 之外的任何目的地。

### 11.6 旧账本不动

`.sop/evidence/b1-session-binding/budget.json` 的 **9/4 偏差原样保留**：不修改、不合并、不追认、不用新演练去"抵销"。

### 11.7 既有会话能否复用（口径 7）

**本轮没有盘点用户实例里的会话**，也**没有**断言"既有会话全部是 B0 探针"。已知事实只有：既有账本里累计创建过**至少 9 个**原生会话（其中包含失败轮与预检轮），其中一部分属于 B1 合成会话，**可能已被清理**；是否存活、用途、归属**均未核实**。

复用规则（**[提议]**）：
1. 复用前必须先做**一次经人批准的只读盘点**，逐个确认：是否存活、是什么用途、归属哪个项目、是否属于仍有效的授权。
2. **不复用**已记录在 9/4 账本里的会话 ID（避免与旧偏差混账），**不复用**用途未知的会话，**不复用**属于其他项目的会话。
3. 本轮**不查询用户的实例**；盘点动作属于需要单独批准的动作。
4. 若盘点结果不足，按 §11.4 新建会话并另行计入新预算。

## 12. 文件范围、命令、网络目的地与停止条件

### 12.1 允许新增/修改（**实现阶段**，本轮未实现）

- `packages/maef-orchestrator/**`（新包，见 §6.1）
- `packages/maef-core/src/types.ts`（**仅** `SessionAdapter` 的追加方法，见 §6.1）
- `packages/maef-core/tests/**`
- `packages/maef-adapter-opencode/src/index.ts`（**仅**实现 §6.1 的三个新方法）
- `schemas/**`（新增意图 schema）
- `tests/integration/**`
- `.sop/docs/{design,risk,api-contract}.md`、`.sop/tasks.json`（受控写入者）、`.sop/evidence/**`

### 12.2 明确禁止

修改 OpenCode 本体、全局配置、其他仓库、`SOP-AGENTS.md` 与固定 SOP runtime、发布/部署脚本、Core 的授权与安全守卫路径、桌面面板插件的授权逻辑。

### 12.3 新增依赖

本阶段**不新增**任何 npm 依赖。若需要，先列出用途、固定版本与锁文件差异并**暂停**等待批准。

### 12.4 允许的命令

`pnpm run typecheck`、`pnpm run lint`、`pnpm run test`、`pnpm run verify`、`pnpm run security`、`pnpm run test:integration`、`python scripts/validate-kit.py`、`python .sop/runtime/sop.py {doctor,sync,audit,check,verify,guard}`、`git status --short` / `git diff --name-only` / `git diff`（只读）。

### 12.5 网络目的地白名单（**提议**）

`http://127.0.0.1:*`（本地 MAEF Core 与本地 OpenCode server）、`https://opencode.ai/docs/*`（只读文档）。**禁止**任何其他外部目的地，**包括模型 provider 的实际调用**——真实阶段的网络目的地由 §11.5 的人批准单独放开，且只放开被点名的 provider/model。

### 12.6 停止条件

出现以下任一情况立即**保存证据并暂停该动作**，不重复尝试消耗原生资源：

1. 消息/turn 限额、墙钟预算或用量读回超出批准上限。
2. 出现本文未列出的原生 API 或缺口（不猜 API、不用宿主脚本冒充）。
3. 需要跨越文件范围、命令白名单或网络白名单。
4. 需要修改授权、安全守卫、初始化幂等或数据库迁移。
5. 需要人决定而无人可及时决定（权限请求、Guardian 与人分歧）。
6. 出现"模型自称完成但磁盘/测试无证据"的情形。
7. 运行记录出现锁冲突、原子写失败或状态与 payload 不一致。
8. 任一 SOP 检查（sync/audit/check/guard/verify）失败。
9. Guardian 的意见无法给出文件行号与可复现检查（退回，不编造缺陷）。

## 13. 汇总标注表

| 条目 | 状态 |
|---|---|
| 三角色拓扑、单任务串行、Builder 唯一写入者、Guardian 独立 | **[提议]** |
| 派发意图 schema + 执行层校验 + 意图先持久化 | **[提议]** |
| 执行模块唯一落点 = `packages/maef-orchestrator`（§6.1） | **[提议]**，本轮未实现 |
| `SessionAdapter` 追加 `sendPrompt`/`readMessages`/`cancelSession` | **[提议]**，属新增 Core 接口，本轮**只描述不实现** |
| 运行记录原子写 + 独占锁 + 崩溃恢复 + DONE≠人类验收 | **[提议]** |
| 有限状态机、`UNKNOWN` 不重发、按原生消息键核对 | **[提议]** |
| 不宣称 exactly-once | **[固定 SDK/源码可查]**（官方文档明确） |
| 发消息路由 `POST /api/session/{id}/prompt`、body 含 `id` | **[固定 SDK/源码可查]**（client 2.3.0，contract chunk 第 330–346 行） |
| 读消息路由 `GET /api/session/{id}/message/{messageID}` 与 `GET /api/session/{id}/message` | **[固定 SDK/源码可查]**（同文件第 479–487、1032–1041 行） |
| 消息键必须 `msg_` 前缀 | **[固定 SDK/源码可查]**（`@opencode/schema` 2.3.0 `session-message.js` 第 19–21 行） |
| `session.get` → `SessionInfo{projectID, location, cost, tokens}` | **[固定 SDK/源码可查]**（types.d.ts 第 3221、4232 行） |
| 权限三件套 `permission.list/get/reply`（输入含 `sessionID`） | **[固定 SDK/源码可查]**（types.d.ts 第 5307/5313/5320 行） |
| `permission.request.list` 是**另一个** API，本合同不使用 | **[固定 SDK/源码可查]**（同文件第 5258 行 + 路由第 1275 行） |
| 插件 `ctx` **没有** `message` 域（`ctx.message.list` 不存在） | **[固定 SDK/源码可查]**（`@opencode/plugin` 2.3.0 `plugin.d.ts` 的 `Context`） |
| `SessionMessageAssistant` 无父/用户消息字段 ⇒ assistant↔user 无类型级关联 | **[固定 SDK/源码可查]**（types.d.ts 第 3715 行起） |
| 回复归属按"消息键 + 有序数组位置"的算法 | **[提议]**，运行时语义 **[NOT_RUN]** |
| 取消 `POST /api/session/{id}/interrupt`、`session.inbox.cancel` | **[固定 SDK/源码可查]** |
| 事件订阅 `ctx.event.subscribe`；`session.execution.*` 只带 `sessionID` | **[固定 SDK/源码可查]** |
| 上述 API 的任何**真实调用** | **[NOT_RUN]** |
| 假替身自动化（§10 场景） | **[提议]**，本轮未实现 |
| 真实只读协作（第二阶段） | **[NOT_RUN]**，需人批准实例与预算 |
| 真实代码闭环（第三阶段） | **[NOT_RUN]**，需人批准 §9 的任务 |
| 既有会话盘点与复用判断 | **[NOT_RUN]**，本轮未查询用户实例 |
| Desktop 插件实际加载与验收 | **[NOT_RUN]**（第一包只做到构建与行为测试） |
| 持久原生数据库身份 | 仍为 `unproven`（BR-08），**不外推** |
| B1-S1 验收 | 未完成，仍 `blocked` / `verification: blocked` |

## 14. 待人决定事项

1. 是否签发 §9 的具体任务（`partial`/`failed` 区分）作为第一张真实任务。
2. 真实阶段的实例、目录、provider/model、调用数、turn 上限与用量上限批准（§11）。
3. 是否批准扩展 `SessionAdapter`（`sendPrompt`/`readMessages`/`cancelSession`）——这是新增 Core 接口（§6.1）。
4. 是否批准创建 `packages/maef-orchestrator` 新包（§6.1）。
5. 是否批准对既有会话做一次只读盘点（§11.7）。
6. 是否允许注册 Desktop 插件并做真实加载验收（第一包未做）。
7. 本草案是否作为下一次实现包的授权来源。
