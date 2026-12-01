# 真实消息探针 run-02：隔离最小模型配置与一次真实消息验证——交付报告

日期：2026-11-17。`F:/projects/MAEF`，分支 `b1-dev`，HEAD `ea65e43`（加未提交工作区）。

- 执行合同：`docs/tasks/MAEF-native-message-probe-run-02-plan.md`（负责人**实际转交**的执行范围）。
- 冻结清单：`docs/tasks/MAEF-native-message-probe-run-02.manifest.json`（schema `0.3.0`）。
- 最小配置：`build/native-message-probe/probe-20261117-02/config/opencode.json`（隔离配置目录内）。
- 受控记录：`.sop/tasks.json`（任务 `B1-S1-D`）、`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/state.json`、`docs/PROJECT_STATUS.md`。
- 前序：run-01 交付报告 `docs/reviews/MAEF-native-message-probe-run-01-result.md`（第二部分为第二次真实运行；第三部分为 2026-11-17 的一次性记录更正）、Basic 认证工具变更报告 `docs/reviews/MAEF-native-probe-basic-auth-result.md`。

---

## 0. 结论摘要

**run-01 的模型路由阻塞已被解除并被真实证据证明；run-02 自身的探针输出收集却因探针工具的一处分页缺陷而失败，第二条消息未发送。**

| 项 | 结果 |
|---|---|
| 隔离实例 | **2 个**（第一个只做预检且预检请求形状错误；第二个经负责人**明确授权**后启动） |
| 预检 | 通过。`/api/info` 200（2.3.0）；`/api/model`（位置限定）200，目标 `minimax-cn-coding-plan/MiniMax-M2.7-highspeed` **在有效目录中且 `status="active"`** |
| 原生 Session | **1**（`ses_maefprobe2026111702`），身份/顶层/目录/模型/权限策略回读**全部匹配** |
| prompt POST | **1**（`msg_maef_probe_20261117_02_01`；第二条 `not_run`） |
| 模型/Provider 请求 | **观察到 1 次成功回答**；**上游请求的总次数未独立核验**（内部重试未审计，见 §7 与 §14 的更正记录） |
| 探针退出码 | **1**（`outcome: failed`），失败点在**输出收集**，不在模型路由 |
| 额度 | stage `stage-probe-20261117-02`：**Session 已用 1/1、prompt 已用 1/2** ⇒ 该 stage 的 Session 额度用尽 |
| 应用/插件/测试/脚本代码改动 | **0** |
| git 写入/提交/push、发布/部署/生产访问 | **0** |
| 停在本处 | **评审点**，等待负责人决定下一步 |

**三句话版本**：
1. 隔离环境里的目标模型**确实可达并真实作答了**（助手输出正文恰好是 `MAEF_PROBE_ECHO_1`，`finish=stop`，无工具调用）——这解除了 run-01 的模型路由根因；
2. 但**探针自己的分页调用**在第 2 页把 `cursor` 与 `order` 一起发出，被 2.3.0 的服务端以 **400 "Cursor cannot be combined with order"** 拒绝 ⇒ 探针无法完成「完整有序输出」的收集，其输出类结论仍是 **unknown**，第二条消息按规则未发送；
3. 该 stage 的 Session 额度已用尽，且修复探针分页属于**脚本代码变更**（本包范围禁止）⇒ 任何补跑都需要**新的 stage id、新的清单摘要与新的负责人批准**。

---

## 1. 授权与范围

- 负责人**实际转交** `docs/tasks/MAEF-native-message-probe-run-02-plan.md`，构成新预算、最小配置与凭据环境注入的批准（计划第 0 节）。本文落盘本身不是批准。
- 固定选择：provider `minimax-cn-coding-plan`（Token Plan-START）、model `MiniMax-M2.7-highspeed`、套餐通路 **START**、凭据来源变量 `MINIMAX_API_KEY_STARTER`；仅现有套餐/免费额度，不新增付费，不启用 Credits 或余额按量通路，不自动切换模型/provider/GO。
- **第二次隔离实例的授权**：第一个实例的预检请求形状错误（§3），修正只涉及请求形状、不涉及配置与额度，但计划写明「最多启动一个新隔离实例、不另建实例」⇒ 执行方在评审点**停止并报告**，负责人于 2026-11-17 **明确授权**「再启 1 个实例重做预检，通过则同实例直接进 Stage B」。该授权只覆盖**这一个额外实例**与**同一份清单**（未重新冻结：清单批准窗口 `2026-11-17T03:31:34Z` → `2026-11-17T04:31:34Z`，运行结束前仍在窗口内，摘要未变）。
- 禁止事项全部遵守：未修改应用/插件/测试/脚本代码，未安装依赖，未修改 OpenCode 本体或全局配置，未盘点用户会话，未注册 Desktop，未做真实工具负例，未接三角色任务与 GUI/B2，未做 git 写入/提交/push，未发布/部署/访问生产，未触碰旧 native lab 及其 9/4 账本。

## 2. 冻结物与摘要

| 冻结物 | 值 |
|---|---|
| 清单 schema | `0.3.0` |
| 清单摘要（`approval.digest`） | `ed66c6a741bbbc11d1aed2707f3920cf94402f9646b57d31bcc821f9f89f1498` |
| `--print-digest` 输出 | 与上式**一致**，退出码 `0` |
| `--mode dry-run --json` | 退出码 `0` |
| 最小配置 SHA256（不含秘密） | `f547174dc1bbffb5b7c26384baccfebb295658de42f0a3a843b843ab2c00322c` |
| 清单中绑定的配置摘要 | 与上式**一致**（清单 `approval.scope` 内写明该绑定） |

最小配置只声明 provider `minimax-cn-coding-plan` 与 model `MiniMax-M2.7-highspeed`；凭据只以变量插值 `{env:MINIMAX_API_KEY_STARTER}` 指向 START 通路，**没有密钥字面量**；不含 `plugins` 条目、不复制用户全局配置。

## 3. 第一个实例：预检请求形状错误（执行方偏差，如实登记）

- 实例 PID `6416`，03:34:32.068Z 启动，03:34:37.069Z SIGTERM 停止，**已确认退出**，端口 51999 已释放（同样由退出后的只读端口检查确认，理由同 §4 的口径说明）；用户日常服务 PID `9740` 未受影响。
- 预检：`GET /api/info` → **200**（version 2.3.0）；`GET /api/model?location=<路径>` → **400**。探针因此未启动：**Session 0、prompt 0、模型请求 0**，账本未建立 `stage-probe-20261117-02`，额度未消耗。
- **根因（只读自本机 2.3.0 二进制与仓库内固定的 SDK 源码）**：2.3.0 的位置参数是 **deepObject** 结构（`LocationQuery = { location: { directory: string } }`，OpenAPI 风格 `style=deepObject, explode=true`），SDK 的 `appendQuery` 对嵌套对象序列化为 `location[directory]=…`，CLI 自身也调用 `model.list({ location: { directory: process.cwd() } })`。执行方的驱动脚本把 `location` 发成了**普通字符串**，服务端 schema 校验失败 ⇒ 400。
- **这是执行方的请求形状错误，不是「模型不存在/仍被过滤」的证据**；目标模型在本隔离环境中的有效状态在该时刻仍是 **unknown**。

## 4. 第二个实例：预检结果（同一份清单与同一份配置）

实例 PID `34904`，03:40:33.782Z 启动，03:40:43.889Z SIGTERM 停止，**已确认退出**（`alive=false`），端口 51999 已释放；用户日常服务 PID `9740` 及其子进程未受影响。记录：`build/native-message-probe/probe-20261117-02/instance-20261117-02T1794886832971.json`。

> 口径说明（证据出处）：实例记录里的 `port_released_after_stop` 字段是 `null`（驱动脚本本身不做端口复查），因此「端口已释放」是**在实例退出后另做一次只读的端口占用检查**得到的事实（`Get-NetTCPConnection -LocalPort 51999` 返回空），**不是**实例记录里的字段；`exit_confirmed=true` 则来自实例记录本身。

预检共 **3 次 GET**（等于计划上限），无 Session、无 prompt、无直接 provider 试探：

| 次序 | 请求 | 状态 | 观察 |
|---|---|---|---|
| 1 | `GET /api/info` | **200** | `version=2.3.0` |
| 2 | `GET /api/model?location[directory]=<workspace>` | **200** | 有效目录共 15 条；**目标项 `providerID=minimax-cn-coding-plan`、`id=MiniMax-M2.7-highspeed`、`status=active`**；该 provider 另有 `MiniMax-M3`、`MiniMax-M3.1-Flash`；目录中的 provider 集合为 `opencode`、`minimax-cn-coding-plan` |
| 3 | `GET /api/provider?location[directory]=<workspace>` | **200** | 响应不是数组，驱动脚本未解析出条目（**仅记录状态码，不据此断言 provider 条目内容**） |

**结论**：目标 provider 与模型在本次隔离工作区的**有效目录中存在，且未被 `deprecated` 过滤**（`status=active`）。这是 run-01 失败根因（内置目录里该模型被标记 `deprecated` 而被运行时过滤）**不再成立**的直接证据。

> 口径提醒：**目录中存在 ≠ 推理成功**。目录只证明「可路由」，真正的推理成功由 §7 的真实回答证明。

## 5. 探针执行（Stage B，同一实例，同一份清单）

命令（与计划一致）：`node scripts/native-message-probe.mjs --manifest docs/tasks/MAEF-native-message-probe-run-02.manifest.json --mode execute --approved-by "用户（MAEF 项目负责人）" --project-root F:/projects/MAEF --timeout-ms 10000 --json`。

- 退出码 **1**，`outcome: failed`；`started_at=2026-11-17T03:40:36.164Z`、`finished_at=2026-11-17T03:40:39.834Z`（墙钟 **3.67 秒**）、`deadline_at=2026-11-17T03:50:36.153Z`（墙钟预算 600000ms 未触顶）。
- 清单摘要与冻结值**一致**（`ed66c6a7…f1498`）；`--project-root` 与批准根一致；预算在第一个请求之前预留。

**会话**：`ses_maefprobe2026111702` 创建成功，回读结果 `identity_ok=true`、`top_level=true`、`directory_ok=true`、`model_ok=true`、`permissions_ok=true`（回读到的权限策略正是完整的默认拒绝规则）。

**第一条消息** `msg_maef_probe_20261117_02_01`：
- ACK：`id`、`sessionID`、`type` **三项全部匹配**；
- 输入回读：**逐字一致**（`text_matches=true`、`session_matches=true`、`id_matches=true`）；
- 输出收集：**失败**（`failed="error"`、`reason="error"`）。已收集到的事实：第 0 页读到 **2 条消息**（1 条 user 输入 + 1 条 assistant 输出），`complete=false`，带游标 `cursor.next`；**第 1 页的请求被服务端以 400 拒绝**，收集在此终止。已观察到的 assistant 输出：`id=msg_1e797a00f001IeIEqL28qnnHrJ`、`type=assistant`、`finish="stop"`、`error` **不存在**、`content` = 1 个 text 部件、**0 个工具部件**。
- `finish.reason=null`、`terminal=false`（探针级别：未取到终态依据）。
- **尾部边界（探针自己观察到的）**：`boundary.observed=true`、`busy_before=false`、`busy_after=false`、`version_before === version_after === "1794886839759"`、`stable=true`。即：在**页面读取前后**两个时刻，观察到的执行状态都是**静止**且边界版本**未变**——这是**探针协议层面**的直接观察（不依赖隔离实例的私有存储）。注意这只对被观察到的两个时刻成立，**不是**「此后永远安静」的承诺。

**第二条消息** `msg_maef_probe_20261117_02_02`：`not_run`，原因「the previous prompt had no complete output」——**符合**「第一条完整成功才发第二条」的规则。

**用量与额度**：探针记录的 `usage` 与 `budget` 字段均为 `null`（失败路径上未取得用量读数）。

## 6. 失败根因：探针的分页调用与 2.3.0 的契约冲突（只读自本机 2.3.0 二进制）

隔离实例自己的运行日志（`build/native-message-probe/probe-20261117-02/data/data/opencode/log/opencode.log`）在 03:40:39.810Z 记：

```
message="Sent HTTP response" http.method=GET http.url=/api/session/ses_maefprobe2026111702/message http.status=400
```

2.3.0 服务端 `session.messages` 处理器的**只读**代码段：

```js
e.handle("session.messages", u(function* (s) {
  if (s.query.cursor && s.query.order !== void 0)
    return yield* new og({ message: "Cursor cannot be combined with order" });
  let r = s.query.cursor ? (decode(s.query.cursor) ?? (yield* new og({ message: "Invalid cursor" }))) : void 0;
  let c = r?.order ?? s.query.order ?? "desc";
  ...
```

即：**游标页不得再带 `order`**；游标自身已编码 `order` 与 `direction`。运行时代码自己的用法也印证这一点：翻页时 `message.list({ sessionID, limit, cursor })`（不带 `order`），首页才是 `message.list({ sessionID, limit, order: "asc" })`。

探针一侧（`scripts/lib/native-message-probe/`）：
- `observe.mjs` 在每一页都传 `order: "asc"`，翻页时**只额外加 `cursor`、没有去掉 `order`**；
- `client.mjs` 的 `listMessages` 把 `{ limit, order, cursor }` 一并交给 `requestJson`；
- `http.mjs` 逐个把非空 query 值写入 URL ⇒ 第 2 页实际发出 `?limit=2&order=asc&cursor=…` ⇒ **400**。

**性质判定**：这是**探针工具对 2.3.0 契约的缺陷**（run-01 因更早的模型路由失败而**未触达**该路径），不是隔离环境的缺陷，也不是模型或额度问题。修复它属于**脚本代码变更**，本包范围明确禁止 ⇒ **执行方不改脚本、不绕行、不重试**，如实记录并交负责人决定。

## 7. 隔离实例自有存储的补充只读证据（方法与边界说明）

方法：对本轮隔离实例**自己的**数据库 `build/native-message-probe/probe-20261117-02/data/opencode.db` 做**只读**查询（`node:sqlite`，readOnly），未发任何请求、未改任何数据。该库是探针**不会**读取的存储（探针只保存有界事实、不保存正文），因此这是**补充观察**，不是探针协议的一部分。

| 观察 | 值 |
|---|---|
| assistant 消息 | `msg_1e797a00f001IeIEqL28qnnHrJ`，`agent=build`，`model={id: MiniMax-M2.7-highspeed, providerID: minimax-cn-coding-plan, variant: default}` |
| assistant 正文 | `content=[{ type: "text", text: "MAEF_PROBE_ECHO_1" }]`（与提示要求逐字相同），**无工具部件** |
| assistant 终态 | `finish="stop"`、`rawFinish="end_turn"`、`time={created, firstToken, streamed, completed}` 齐备、`error` 不存在 |
| assistant 用量 | `cost=0`、`tokens={input: 1697, output: 10, reasoning: 0, cache: {read: 0, write: 0}}` |
| 会话行 | `model={"id":"MiniMax-M2.7-highspeed","providerID":"minimax-cn-coding-plan"}`、`permission=[{"action":"*","resource":"*","effect":"deny"}]`、`cost=0`、`tokens_input=1697`、`tokens_output=10`、`time_busy=…`/`time_idle=…`、`idle_outcome="succeeded"` |
| 其它消息 | user 输入 `msg_maef_probe_20261117_02_01`（正文与提示逐字一致，`metadata.maef` 含 runId/stageId/messageKey）；idle 消息 `outcome="succeeded"`；**没有**任何其它 user/synthetic 输入 |
| 工具回合 | **没有**任何工具部件 ⇒ deny-all 策略**没有被触发过**（存下了，未被检验） |

**这组事实能证明什么、不能证明什么**：
- 能证明：模型在隔离实例中**真实可达**、**真实作答**，答案恰为 `MAEF_PROBE_ECHO_1`，**没有**产生工具调用；会话在 3.5 秒内从 busy 转入 idle 且 `outcome=succeeded`。
- 不能证明：该输出**在协议意义上**属于本次派发（探针自己的归属判据没有跑完）；**不能**证明 deny-all 真的阻止了工具（没有工具回合）；**不能**证明零计费（`cost=0` 是运行时在本地配置下记的数，不是账户扣减凭证）。

## 8. 额度与预算

账本 `build/native-message-probe/budget.json`（探针自己的账本，未读未改 native lab 的 9/4 账本）：

| stage | 上限 | 已用 | 状态 |
|---|---|---|---|
| `stage-probe-20261117-01`（run-01） | 1 Session / 2 prompt | Session 1/1、prompt 1/2 | 保持原样，未改写 |
| `stage-probe-20261117-02`（run-02） | 1 Session / 2 prompt | **Session 1/1**、**prompt 1/2** | **Session 额度用尽**；第 2 条 prompt 额度仍在但无 Session 可用 |

⇒ **不得**在同一 stage 再跑，**不得**靠换 run id 绕过；后续任何运行都需**新的 stage id、新的清单摘要与新的负责人批准**。

## 9. 套餐通路与计费口径

- 启动器从**用户作用域**读取 `MINIMAX_API_KEY_STARTER` 到内存并注入本次子进程；子进程环境白名单**排除**通用 `MINIMAX_API_KEY` 与 `MINIMAX_API_KEY_GO`（这两者**不在**本次环境内）。
- 最小配置把该 provider 的凭据字段指向变量插值 `{env:MINIMAX_API_KEY_STARTER}`；服务 Basic 口令运行时随机生成，**只经进程环境传递，未落盘**（临时日志已把口令替换为占位符）。
- 隔离实例的日志显示 `provider.updated` / `model.updated` 事件发生于本次工作区位置；回答由 provider `minimax-cn-coding-plan` 产生 ⇒ **本轮请求走的是 START 凭据**（这是**组合观测**：配置绑定 + 环境内容 + 服务端回报的 provider id，缺一不可）。
- **实际账户扣减仍记 unknown**：运行时记的 `cost=0` 与 `tokens` 只是运行时在本地配置下的计数，**不是**零计费凭证；也不能由「没有别处扣减」反推。

## 10. 三级结论

### 10.1 direct_field（协议/存储里的直接字段）

1. 隔离实例 `/api/info` 报告 `version=2.3.0`；`/api/model`（位置限定）200，目标项 `status=active`。
2. 会话 `ses_maefprobe2026111702` 创建成功，回读的 id、顶层、规范目录、模型、**存下的权限规则**全部匹配清单。
3. 消息 `msg_maef_probe_20261117_02_01` 的 ACK 三项匹配；输入**逐字**回读一致。
4. 探针自己观察到**尾部边界静止且版本未变**（`busy_before=busy_after=false`，`version_before=version_after`，`stable=true`）——只对被观察到的两个时刻成立。
5. 完整默认 deny 规则**被存下**（证明的是**存下**，不是**已生效**）。
6. 探针在第 0 页**读到**了一条 assistant 输出的有界事实（`id`、`type=assistant`、`finish="stop"`、`error` 不存在、`content` 1 个 text 部件、**0 工具部件**）——**读到了该条**，但**整页序列不完整**（`complete=false`，第 2 页失败），故「完整有序输出」不成立。
7. 隔离实例的存储里存在**恰好一条** assistant 消息：`model={minimax-cn-coding-plan, MiniMax-M2.7-highspeed}`、`content` 为 1 个 text 部件、正文 `MAEF_PROBE_ECHO_1`、**0 工具部件**、`finish="stop"`、`rawFinish="end_turn"`、`error` 不存在、`cost=0`、`tokens input 1697 / output 10`；会话行 `idle_outcome="succeeded"`；**没有**其它 user/synthetic 输入。
8. 隔离实例自己的日志记录了 `GET /api/session/.../message` 的 **400**。
9. 账本：stage `stage-probe-20261117-02` 的 Session 1/1、prompt 1/2 已用。
10. 两个隔离实例均已退出且端口 51999 已释放；用户日常服务（PID 9740）全程未受影响。

### 10.2 composed_observation（严格前提下的组合观测）

1. **该 assistant 输出属于本次派发**——前提：专用 Session、一次一个在途输入、输入精确回读、该 Session 内**没有**其它输入、存储中该输入之后**只有这一条** assistant 输出、其时间紧随输入之后。会话正是探针为本轮新建的专用会话。**注意**：探针自己的归属判据**没有跑完**（分页失败），所以这是执行方基于存储与时间线的组合观测，**不是**探针协议的结论。
2. **模型在隔离环境中真实可达**——前提：有效目录中出现且 `status=active`、会话模型与清单一致、assistant 消息由该 provider/model 产生并带有真实回答与终态。
3. **本轮请求使用了 START 凭据**——前提：子进程环境只含 `MINIMAX_API_KEY_STARTER`（不含 GO 与通用变量）、配置指向该变量插值、服务端回报的 provider id 为 START 的 `minimax-cn-coding-plan`。
4. **回合在 3.5 秒内结束并转入 idle**——探针在读取前后两个时刻观察到执行**静止**且边界版本**未变**（协议层面），存储里的会话行另记 `idle_outcome="succeeded"` 与 `time_busy`/`time_idle`；这两者组合只构成**有限**陈述（只对被观察到的两个时刻成立）。

### 10.3 unknown（仍未知）

1. **探针协议意义上的「完整有序输出」未取得**：`outputs` 与 `finish` 两项**结论**为 **unknown**，根因是探针在游标页仍发送 `order`（§6）。注意区分两件事：探针在第 0 页**确实读到**了那条 assistant 的 `finish="stop"` 与「0 工具部件」等**单条有界事实**，但**整页序列不完整**（`complete=false`，第 2 页失败），因此「完整有序输出」与「该轮次的终态」这两个**结论**不能成立。第二条消息因此 `not_run`。
2. **原生消息层与一次派发的协议归属未由探针证明**（同上，前提由存储与时间线部分补足，但探针的判据未完成）。
3. **deny-all 是否在真实运行时生效仍 unknown**：规则被存下，但本轮**没有工具回合**，不存在被拒的事实。
4. **实际账户扣减 unknown**：`cost=0` 不是零计费凭证。
5. **探针的用量读数 unavailable**（`usage=null`），只能引用实例存储里的运行时计数。
6. **单请求 10000ms 对真实模型调用是否足够**：本轮**观察到的一次回答**在 3.5 秒内完成，**没有**观察到超时，但也没有压力场景。

## 11. 副作用清单

- 隔离实例 **2 个**：PID `6416`（03:34:32.068Z→03:34:37.069Z）、PID `34904`（03:40:33.782Z→03:40:43.889Z）；均**自己启动、身份确认、只停自己**，均已确认退出，端口 51999 已释放。
- 原生 Session **1**、prompt POST **1**、真实模型调用 **1**、真实工具负例 **0**、用户会话盘点 **0**、Desktop 注册 **0**。
- 仓库内改动：本清单、本次报告、run-02 的隔离配置与运行产物（账本/journal/evidence/实例记录/隔离数据）、对 run-01 与 Basic 报告的**一次性追加更正**、受控 SOP 记录。**未修改**应用、插件、测试或脚本代码。
- git：无任何写入/提交/push；工作区原有的未提交文件原样保留。
- 用户全局配置、日常服务、旧 native lab 及其 9/4 账本：本轮**未被读写**（唯一一次读取用户配置结构是 run-02 阶段 A 的只读结构核对，见 run-01 报告 §20）。

## 12. 未完成项与需要负责人的决定

1. **探针分页缺陷**（`observe.mjs`/`client.mjs` 在游标页仍发 `order`）需要**脚本代码变更**才能修复——本包范围禁止，且属安全边界邻接（探针的输出合法性判据依赖分页完整性）⇒ 需要**新的执行包 + 新的负责人授权**。
2. 补跑需要**新的 stage id、新的清单摘要、新的批准窗口**（`stage-probe-20261117-02` 的 Session 额度已用尽）。
3. 建议的补跑形态（**待批准，不自行执行**）：修复探针后，在**新的**隔离实例上用**新的** stage 跑 **2 条**消息，以取得「完整有序输出 + 终态 finish」的**探针协议级**证据；`deny-all` 的真实拦截仍需**独立的工具回合负例**（本包未做）。
4. 在补跑之前，本报告不改变任何结论级别：**原生输出类观测在探针协议层面仍为 NOT_RUN/UNKNOWN**；§7 的存储证据只是补充，不替代协议结论。

## 13. 证据清单

| 证据 | 路径 |
|---|---|
| 冻结清单 | `docs/tasks/MAEF-native-message-probe-run-02.manifest.json` |
| 最小配置（不含秘密） | `build/native-message-probe/probe-20261117-02/config/opencode.json` |
| 探针证据 | `build/native-message-probe/probe-20261117-02/evidence.json` |
| 探针 journal | `build/native-message-probe/probe-20261117-02/journal/{session.json,msg_maef_probe_20261117_02_01.json}` |
| 实例记录（第二个） | `build/native-message-probe/probe-20261117-02/instance-20261117-02T1794886832971.json` |
| 隔离实例自己的日志 | `build/native-message-probe/probe-20261117-02/data/data/opencode/log/opencode.log` |
| 隔离实例自己的存储（只读） | `build/native-message-probe/probe-20261117-02/data/opencode.db` |
| 预算账本 | `build/native-message-probe/budget.json`（`stage-probe-20261117-01` 未改写，`stage-probe-20261117-02` 已建立） |
| 探针输出/错误（本轮） | 机器临时目录下的 `opencode-probe-probe-20261117-02-*.stdout.json` / `.stderr.txt` / `.log`（口令已脱敏，**不在仓库内**） |
| 驱动脚本（本轮，位于仓库外） | `…\AppData\Local\Temp\opencode\probe-run-02-driver.v2.mjs`（v1 为形状错误那一版，保留备查） |

## 14. 一次性证据措辞更正（2026-11-17，分页修复包）

依据：`docs/tasks/MAEF-native-pagination-fix.md` 验收 7 与 `docs/reviews/MAEF-native-message-probe-run-02-review.md` 的 Standards 轴第 3 段。**本节只更正措辞，不改动本报告的任何结论、证据、账本与历史原文。**

| 位置 | 原文（保留） | 更正后 |
|---|---|---|
| §0 摘要表「模型/Provider 请求」行 | 「**1 次真实模型调用并得到回答**」 | 「**观察到 1 次成功回答**；**上游请求的总次数未独立核验**（内部重试未审计）」 |
| §10.3 第 6 条 | 「本轮**一次调用** 3.5 秒内完成」 | 「本轮**观察到的一次回答**在 3.5 秒内完成」 |

理由与边界：

- 一条 assistant 回答证明**真实推理成功**，但**不独立证明** provider HTTP 请求**恰好一次**——运行时内部的自动重试**未审计**。
- 因此可支持的措辞是「观察到一次成功回答，上游请求总次数未独立核验」；**无需**为补这个计数另做一次请求。
- `cost=0` **仍不**证明零账户扣减（§9、§10.3 第 4 条不变）；`deny-all` 是否生效、探针协议层面的完整有序输出与协议归属**仍为 unknown**（§10.3 不变）。
- §11 的副作用清单中「真实模型调用 **1**」一词指**本轮发生的一次模型往返并得到回答**这一事实，与「上游请求总次数」不是同一断言，本节**不**改写该行。

---

**本报告停在评审点**：不自行进入下一步、不修脚本、不新增 stage、不重跑、不改 release 必需列表、不动 `B1-S1` 状态、不提交或发布，等待负责人复核与决定。
