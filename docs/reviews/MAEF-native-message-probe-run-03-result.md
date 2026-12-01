# 真实消息探针 run-03：分页修复后的真实补跑——交付报告

日期：2026-11-17。`F:/projects/MAEF`，分支 `b1-dev`，HEAD `ea65e43`（加未提交工作区）。

- 执行合同：负责人本轮**实际转交**的执行提示（范围固定：一次真实补跑，不进入三角色任务或应用开发）。
- 冻结清单：`docs/tasks/MAEF-native-message-probe-run-03.manifest.json`（schema `0.3.0`）。
- 最小配置：`build/native-message-probe/probe-20261117-03/config/opencode.json`（隔离配置目录内）。
- 前序：`docs/reviews/MAEF-native-pagination-fix-closure.md`（负责人复核：NATIVE-PAGE-01 关闭、可以安排真实补跑）、`docs/reviews/MAEF-native-message-probe-run-02-result.md`、`docs/reviews/MAEF-native-pagination-fix-result.md`。

---

## 0. 给负责人的直白回答

**1. 两条消息是否都成功？**
**没有。** 只发出了一条消息（`msg_maef_probe_20261117_03_01`），它被服务端受理并回了 ACK，但**模型回合在上游失败**：MiniMax Token Plan-START 通路返回 **HTTP 429 / `provider.rate-limit`**，错误正文是「已达到 Token Plan 用量上限：请升级 Token Plan 套餐或购买积分补充用量。 (2056)」。因此**没有产生任何模型回答**。第二条消息 `msg_maef_probe_20261117_03_02` 按规则 **`not_run`**（原因：前一条没有完整输出）。

**2. 两条回答是否完整读回、对应正确输入并确认结束？**
**不成立。** 具体分三层：
- **完整读回：成立（本轮唯一的正向结果）。** 探针把该会话的消息**完整翻了 3 页**（第 0 页 2 条、第 1 页 1 条、第 2 页 0 条且 `complete=true`、游标为 `null`），**没有再出现 run-02 的 400**，也没有触发 `bad_pagination`。⇒ **NATIVE-PAGE-01 的分页修复在真实 OpenCode 2.3.0 上被确认有效**（此前只在替身层被证明）。
- **对应正确输入：部分成立。** 输入侧成立：消息键、session 归属、正文三者**逐字**回读一致；ACK 的 id/session/type 三项全部匹配。输出侧不成立：**没有成功的回答正文**，唯一那条 assistant 记录 `finish="error"`、正文为空（0 个部件、0 个工具部件），只能证明「这条 assistant 记录属于这个专用会话与这次派发」这一组合观测。
- **确认结束：不成立。** `finish.reason=null`、`terminal=false`；会话行是 `idle_outcome="failed"`（不是 `succeeded`）。探针只观察到尾部两侧**静止**且版本未变（`busy_before=busy_after=false`、`stable=true`），这**不是**一次成功结束的证明。

**3. 如果失败，具体卡在哪一步？**
卡在**第一步消息的模型调用**上，位置精确：会话创建成功 → 预检通过 → 消息落盘并发送 → 消息被受理 → **上游 provider 返回 429（Token Plan 用量上限）** ⇒ 该回合以 `finish="error"` 结束 → 探针把输出判为 `failed="output_error"` → 第二条消息不发送。**探针工具本身没有暴露缺陷**；失败原因是**上游配额**，不在本包授权范围内可解（不充值、不切 GO、不换模型、不改键都被明确禁止）。

**一句话**：**分页修复在真实 2.3.0 上确认有效；但因为 Token Plan 额度已用尽，本轮仍然没有拿到一条成功的模型回答，「两条消息串行 + 完整读回 + 正确匹配 + 确认结束」这个整体命题**仍未被证明**。

| 项 | 结果 |
|---|---|
| 隔离实例 | **1 个**（PID `25292`，05:09:09.937Z 启动，05:10:46.875Z SIGTERM 停止，已确认退出，端口已释放） |
| 预检 | 通过。**恰好 3 次本机 GET**：`/api/info` 200（2.3.0）；`/api/model?location[directory]=…` 200，目标 `minimax-cn-coding-plan/MiniMax-M2.7-highspeed` **在有效目录中且 `status="active"`**；`/api/provider?…` 200（解析出 0 条，只记状态码） |
| 原生 Session | **1**（`ses_maefprobe2026111703`），身份/顶层/目录/模型/权限策略回读**全部匹配** |
| prompt POST | **1**（`msg_maef_probe_20261117_03_01`；第二条 `not_run`） |
| 上游模型往返 | **1 次尝试，被 429 拒绝**（观察到 **1 个** `request_id`；**上游请求的总次数未独立核验**） |
| 探针退出码 | **1**（`outcome: failed`），失败点在**上游模型调用**，不在分页、不在探针代码 |
| 额度 | stage `stage-probe-20261117-03`：**Session 已用 1/1、prompt 已用 1/2** ⇒ 该 stage 的 Session 额度用尽 |
| 应用/插件/测试/脚本代码改动 | **0** |
| git 写入/提交/push、发布/部署/生产访问 | **0** |
| 停在本处 | **评审点**，等待负责人决定下一步 |

---

## 1. 授权与范围

- 负责人**实际转交**本轮执行提示，这一转交**本身**即构成批准：清单的批准依据登记为该转交原文，落盘本身不构成批准。
- 批准窗口：`approved_at=2026-11-17T05:05:19Z`，`expires_at=2026-11-17T06:05:19Z`（**60 分钟**，**未续期**）；实际启动 05:09:09.937Z，在窗口内。
- 固定选择（未变）：界面 Provider「MiniMax Token Plan - START」、`provider_id=minimax-cn-coding-plan`、`model_id=MiniMax-M2.7-highspeed`、凭据来源变量 `MINIMAX_API_KEY_STARTER`；**仅使用现有套餐/免费额度**，不启用额外 Credits、不启用余额按量通路、不充值、不切 GO、不换模型。
- 固定范围：`run_id=probe-20261117-03`、`stage_id=stage-probe-20261117-03`、Session `ses_maefprobe2026111703`、消息键 `msg_maef_probe_20261117_03_01` / `…_02`、运行根 `build/native-message-probe/probe-20261117-03/`、地址 `http://127.0.0.1:51999`；最多 1 个隔离实例、1 个 Session、2 次串行 prompt POST；探针墙钟 600000ms、单请求超时 10000ms；实例总生命周期 ≤15 分钟（预检 ≤5 分钟）。
- 禁止事项全部遵守：未修改应用/插件/测试/脚本/依赖，未改 OpenCode 本体或全局配置，未盘点用户会话，未注册 Desktop，未做工具负例，未接三角色任务/GUI/B2，无 git 写入/提交/push，未发布/部署/访问生产，未读写旧 native lab 及其 9/4 账本。

## 2. 执行前检查（pre-check）

| 检查 | 结果 |
|---|---|
| 已复核代码文件摘要 | `observe.mjs` `f98c4328…304`、`client.mjs` `1deb8f2e…8a`、`protocol.mjs` `4b3cd84d…514`、`http.mjs` `a33ca24e…498`、`tests/native-message-probe/probe-tool.test.ts` `624ba06c…602` ⇒ **逐个 MATCH**（与负责人分页复核基线一致，**无未评审的代码变化**） |
| 分支 / HEAD | `b1-dev` / `ea65e43`（既有未提交改动原样保留） |
| 端口 51999 | **空闲**（`Get-NetTCPConnection` 无占用） |
| ID 冲突 | run-03 目录此前**不存在**；`stage-probe-20261117-03`、`ses_maefprobe2026111703`、两个消息键均未占用 |
| OpenCode | `2.3.0`（`/api/info` 复核确认） |

⇒ 未触发「ID 冲突 / 端口占用 / 前置条件失败即停止」的任一条，**未自行更换 ID、端口或另建实例**。

## 3. 冻结物与摘要

| 冻结物 | 值 |
|---|---|
| 清单 schema | `0.3.0` |
| 清单摘要（`approval.digest`） | `ccf8463624ea1acb5b1ad82d277a55184b13c2646e0602f5cf13ec9c10ebc0c7` |
| `--print-digest` 输出 | 与上式**一致**，退出码 `0` |
| `--mode dry-run --json` | 退出码 `0`，`approved=true`，`digest` 与上式一致，计划 **17 步**（dry-run 打印的 `openDecisions` 是该工具固定列出的四类人工决定项——审批有效期与摘要、用量上限、可执行文件与版本、端口与地址；本包已由清单与批准填齐，`execute` 前的清单校验未因空槽位拒绝） |
| 最小配置 SHA256（不含秘密） | `f547174dc1bbffb5b7c26384baccfebb295658de42f0a3a843b843ab2c00322c`（与 run-02 的隔离配置**逐字节相同**，亦即 run-02 已验证过的最小配置） |
| 清单中绑定的配置摘要 | 与上式**一致**（写在 `approval.scope` 内，批准与该摘要绑定） |

最小配置只声明 provider `minimax-cn-coding-plan` 与 model `MiniMax-M2.7-highspeed`；凭据只以变量插值 `{env:MINIMAX_API_KEY_STARTER}` 指向 START 通路，**无密钥字面量**；不含 `plugins` 条目、不复制用户全局配置。

## 4. 隔离实例与预检

实例 PID `25292`，05:09:09.937Z 启动、05:10:46.875Z SIGTERM 停止（**自己启动、身份确认、只停自己**），**已确认退出**（`exit_confirmed=true`），**端口 51999 已释放**（停止后的只读 socket 检查，`port_released_after_stop=true`）。数据/配置/状态/缓存/数据库/工作区全部在 `build/native-message-probe/probe-20261117-03/` 内；服务 Basic 口令运行时生成、只经进程环境传递、**未落盘**（写入的实例日志已把口令替换为占位符，文件仅 43 字节「server listening on http://127.0.0.1:51999」）。记录：`build/native-message-probe/probe-20261117-03/instance-20261117-03T1794892149220.json`。

预检共 **3 次 GET**（等于上限），无 Session、无 prompt、无直接 provider 试探：

| 次序 | 请求 | 状态 | 观察 |
|---|---|---|---|
| 1 | `GET /api/info` | **200** | `version=2.3.0` |
| 2 | `GET /api/model?location[directory]=<workspace>` | **200** | 有效目录 **15 条**；目标项 `providerID=minimax-cn-coding-plan`、`id=MiniMax-M2.7-highspeed`、**`status=active`**；同 provider 另有 `MiniMax-M3`、`MiniMax-M3.1-Flash`；目录中的 provider 集合为 `opencode`、`minimax-cn-coding-plan` |
| 3 | `GET /api/provider?location[directory]=<workspace>` | **200** | 解析出 **0 条** ⇒ **仅记状态码，不据此断言 provider 条目内容** |

`location` 使用的正是 2.3.0 要求的 **deepObject** 形状（`location%5Bdirectory%5D=…`），**未发成普通字符串**（run-02 第一次预检的 400 形状错误未复现）。响应未原样输出或落盘。

## 5. 探针执行

命令（与合同一致，顺序不变）：

```
node scripts/native-message-probe.mjs --manifest docs/tasks/MAEF-native-message-probe-run-03.manifest.json --mode dry-run --json
node scripts/native-message-probe.mjs --print-digest --manifest docs/tasks/MAEF-native-message-probe-run-03.manifest.json
node scripts/native-message-probe.mjs --manifest docs/tasks/MAEF-native-message-probe-run-03.manifest.json --mode execute --approved-by "用户（MAEF 项目负责人）" --project-root "F:/projects/MAEF" --timeout-ms 10000 --json
```

- 退出码 **1**，`outcome: failed`；`started_at=2026-11-17T05:09:12.748Z`、`finished_at=2026-11-17T05:10:42.834Z`（墙钟 **90.086 秒**）、`deadline_at=2026-11-17T05:19:12.740Z`（600000ms 墙钟预算**未触顶**）。
- 清单摘要与冻结值**一致**（`ccf84636…ebc0c7`）；`--project-root` 与批准根一致；预算在第一个请求之前预留。

**会话**：`ses_maefprobe2026111703` 创建成功，回读 `identity_ok=true`、`top_level=true`、`directory_ok=true`、`model_ok=true`、`permissions_ok=true`（回读到的规则正是完整的默认 deny 规则 `[{action:"*",resource:"*",effect:"deny"}]`）。

**第一条消息** `msg_maef_probe_20261117_03_01`：
- ACK：`id`、`sessionID`、`type` **三项全部匹配**；
- 输入回读：**逐字一致**（`text_matches=true`、`session_matches=true`、`id_matches=true`）；
- 输出收集：**失败**，问题码 `output_error`。

**第二条消息** `msg_maef_probe_20261117_03_02`：`not_run`，原因「the previous prompt had no complete output」——**符合**「第一条完整成功才发第二条」的规则。

**用量与额度**：探针证据的 `usage` 与 `budget` 字段均为 **`null`**（失败路径上未取得用量读数）。

## 6. 分页证据（本轮唯一的正向结果）

探针记录的页面序列（`outputs.pages`）：

| 页 | 消息数 | `complete` | 游标 |
|---|---|---|---|
| 0 | **2** | false | 有（opaque） |
| 1 | **1** | false | 有（opaque） |
| 2 | **0** | **true** | `null` |

⇒ **3 页读完，共 3 条消息**（user 输入、assistant 记录、idle 记录），**最后一页为空且 `complete=true`、游标为 `null`**，与 run-02 的「第 2 页被 400 拒绝、收集中断」**完全不同**。

把两个游标按 base64 解码（只读自探针自己的证据文件）：

```
{"id":"msg_1e7e8c0010014JKQgFEtPsZjMF","order":"asc","direction":"next"}
{"id":"msg_1e7ea1ebb001KKW5DTHOLH0Z33","order":"asc","direction":"next"}
```

即：**游标自身携带 `order:"asc"`**，而续页请求**只发 `{limit, cursor}`、不发 `order`** ⇒ 服务端不再触发「Cursor cannot be combined with order」。本轮**没有 400、没有 `bad_pagination`**。

**判定**：**NATIVE-PAGE-01 的分页修复在真实 OpenCode 2.3.0 上确认有效**。此前该修复只由替身层证明（97/97），本轮把它提升为**原生运行时上的直接证据**。

## 7. 失败根因：上游 Token Plan 配额（不是脚本缺陷）

探针在输出里读到的那条 assistant 记录（`outputs.observations[0]`）：

- `id=msg_1e7e8c0010014JKQgFEtPsZjMF`、`type=assistant`、`finish="error"`；
- `error.name=provider.rate-limit`、`error.message=已达到 Token Plan 用量上限：请升级 Token Plan 套餐或购买积分补充用量。 (2056)`；
- `content`：**0 个部件**，**0 个工具部件**；`created=1794892242071`、`completed=1794892242614`。

隔离实例**自己的存储**（对 `build/native-message-probe/probe-20261117-03/data/opencode.db` 的 **readOnly** 查询；探针不读该存储，故这是**补充观察**，不是探针协议结论）：

| 观察 | 值 |
|---|---|
| assistant 记录 | `model={id: MiniMax-M2.7-highspeed, providerID: minimax-cn-coding-plan, variant: default}`、`agent=build`、`finish="error"`、`content=[]` |
| 错误体 | `{"type":"error","error":{"type":"rate_limit_error","message":"已达到 Token Plan 用量上限…(2056)"},"request_id":"074b14d11dc5b964062e5ebebab6bf24"}`、`status=429` |
| idle 记录 | `msg_1e7ea1ebb001KKW5DTHOLH0Z33`，`outcome="failed"`，**同一个** `request_id` 与同一条 429 错误 |
| 会话行 | `model={id:MiniMax-M2.7-highspeed, providerID:minimax-cn-coding-plan}`、`permission=[{action:"*",resource:"*",effect:"deny"}]`、`idle_outcome="failed"`、`cost=0`、`tokens_input=0`、`tokens_output=0`、`time_busy=1794892152808`、`time_idle=1794892242620` |
| 其它消息 | user 输入 `msg_maef_probe_20261117_03_01`（正文逐字一致，`metadata.maef` 含 runId/stageId/messageKey）；**没有**任何工具回合、`session_part` 表 **0 行** |
| 工具请求 | **0 次**（无任何 tool part）⇒ 本轮**没有**触发任何权限判定 |

**性质判定**：这是**上游服务端的配额拒绝**，发生在模型推理本身，**不是**隔离环境的缺陷、**不是**探针工具的缺陷。合同明令禁止在这种情况下换键、切 GO、换模型、充值或延长时限 ⇒ 执行方**未做任何绕行**，按停止纪律立即停止后续派发（第二条消息 `not_run`），保留证据并如实报告。

## 8. 额度与预算

账本 `build/native-message-probe/budget.json`（探针自己的账本；**未读未改**旧 native lab 的 9/4 账本）：

| stage | 上限 | 已用 | 状态 |
|---|---|---|---|
| `stage-probe-20261117-01`（run-01） | 1 Session / 2 prompt | Session 1/1、prompt 1/2 | **原样未改写** |
| `stage-probe-20261117-02`（run-02） | 1 Session / 2 prompt | Session 1/1、prompt 1/2 | **原样未改写** |
| `stage-probe-20261117-03`（run-03） | 1 Session / 2 prompt | **Session 1/1**、**prompt 1/2** | **Session 额度用尽**；第 2 条 prompt 额度仍在但无 Session 可用 |

⇒ **不得**在同一 stage 再跑，**不得**靠换 run id 绕过；任何后续运行都需要**新的 stage id、新的清单摘要与新的负责人批准**。

## 9. 套餐通路与计费口径

- 启动器从**用户作用域**读取 `MINIMAX_API_KEY_STARTER` 到内存并注入本次子进程；子进程环境白名单**排除**通用 `MINIMAX_API_KEY` 与 `MINIMAX_API_KEY_GO`（两者**不在**本次环境内）。
- 最小配置把该 provider 的凭据字段指向变量插值 `{env:MINIMAX_API_KEY_STARTER}`；服务 Basic 口令运行时随机生成、**只经进程环境传递、未落盘**。
- 隔离实例日志出现 `provider.updated` / `model.updated` 事件于本次工作区位置，且会话与 assistant 记录的 `providerID` 均为 `minimax-cn-coding-plan` ⇒ 本轮请求走 **START 凭据**（这是**组合观测**：配置绑定 + 环境内容 + 服务端回报的 provider id，缺一不可）。
- **实际账户扣减仍记 unknown**：会话行 `cost=0`、`tokens_input=0`、`tokens_output=0` 只是运行时在本地配置下的计数，**不是**零扣费凭证。**本轮的真实上游返回是 429 限额**，这也**不能**反推「没有扣费」——**不排除**在被拒绝之前已经计入了某些用量，本报告不作任何此类断言。

## 10. 三级结论

### 10.1 direct_field（协议/存储里的直接字段）

1. `/api/info` 报告 `version=2.3.0`；`/api/model`（位置限定，deepObject）200，目标项 `status=active`；`/api/provider` 200（解析出 0 条）。
2. 会话 `ses_maefprobe2026111703` 创建成功，回读的 id、顶层、规范目录、模型、**存下的权限规则**全部匹配清单。
3. 消息 `msg_maef_probe_20261117_03_01` 的 ACK 三项匹配；输入**逐字**回读一致。
4. 分页：共 **3 页**（2 → 1 → 0 条），最后一页 `complete=true`、游标 `null`；两个续页游标解码后各自携带 `order:"asc"`；**无 400、无 `bad_pagination`**。
5. 那条 assistant 记录：`finish="error"`、`error.name=provider.rate-limit`、错误正文含 `(2056)`、`content` **0 个部件**、**0 个工具部件**；idle 记录 `outcome="failed"`，携带**同一个** `request_id` `074b14d11dc5b964062e5ebebab6bf24`、`status=429`。
6. 完整默认 deny 规则**被存下**（证明的是**存下**，不是**已生效**）。
7. 探针在读取前后两个时刻观察到会话**静止**且边界版本**未变**（`busy_before=busy_after=false`、`version_before=version_after`、`stable=true`）——只对被观察到的两个时刻成立。
8. 第二条消息 `not_run`（原因：前一条没有完整输出）；`usage=null`、`budget=null`。
9. 账本：stage `stage-probe-20261117-03` 的 Session 1/1、prompt 1/2 已用；stage -01 与 -02 原样未改写。
10. 隔离实例已退出（`exit_confirmed=true`）且端口 51999 已释放（`port_released_after_stop=true`）。

### 10.2 composed_observation（严格前提下的组合观测）

1. **该 assistant 记录属于本次派发**——前提：专用 Session、一次一个在途输入、输入逐字精确回读、该 Session 内没有其它输入、存储中该输入之后只有这一条 assistant 记录与一条 idle 记录、时间紧随输入之后。**注意**：探针自己的归属判据**没有走完**（输出被判 `output_error`），所以这是执行方基于存储与时间线的组合观测，**不是**探针协议的结论。
2. **本轮请求使用了 START 凭据**——前提：子进程环境只含 `MINIMAX_API_KEY_STARTER`（不含 GO 与通用变量）、配置指向该变量插值、服务端回报的 provider id 为 START 的 `minimax-cn-coding-plan`。
3. **回合在上游被 429 拒绝后转入 idle**——探针在读取前后观察到静止（协议层面），存储里的会话行另记 `idle_outcome="failed"` 与 `time_busy`/`time_idle`；这只构成**有限**陈述。
4. **分页修复在真实 2.3.0 上有效**——前提：探针发出的首页带 `order=asc` 且不带游标、续页只带原样游标且不带 `order`（由 §6 的解码直接可见），且服务端接受并按序返回 3 页。

### 10.3 unknown（仍未知）

1. **探针协议意义上的「完整有序输出 + 成功终态」未取得**：输出与 `finish` 两个**结论**都是 **unknown**，根因是上游 429，不是分页。**分页完整性本身已成立**（§6），但那一条 assistant 记录是**错误记录**，不是成功回答。
2. **两条消息的串行闭环未被证明**：第二条从未发送，因此「第一条成功后第二条再发」在**真实运行时**上仍未被观测。
3. **deny-all 是否在真实运行时生效仍 unknown**：规则被存下，但本轮**没有工具回合**（`session_part` 0 行、0 工具部件），不存在被拒的事实。**无工具回显不等于权限拦截已验证**。
4. **实际账户扣减 unknown**：`cost=0` / `tokens=0` 不是零扣费凭证；且本轮上游明确回的是**限额**。
5. **上游请求的总次数未独立核验**：只观察到 **1 个** `request_id`；运行时内部是否有重试**未审计** ⇒ **不能把「1 条回答/1 次尝试」当作精确的上游请求次数**。
6. **探针自身用量读数不可得**（`usage=null`、`budget=null`）。
7. **单请求 10000ms 对真实模型调用是否足够**：本轮**没有走到一次成功的推理**，故**未观察到超时**，也**没有**压力场景 ⇒ 仍 unknown。

## 11. 副作用清单

- 隔离实例 **1 个**：PID `25292`（05:09:09.937Z → 05:10:46.875Z），**自己启动、身份确认、只停自己**，已确认退出，端口已释放。
- 原生 Session **1**、prompt POST **1**、上游模型往返尝试 **1**（429 拒绝，**1 个** `request_id`）、真实工具负例 **0**、用户会话盘点 **0**、Desktop 注册 **0**。
- 仓库内改动：run-03 清单、本报告、本次隔离配置与运行产物（账本/journal/evidence/实例记录/隔离数据）、固定 SOP 要求的最小事实同步。**未修改**应用、插件、测试或脚本代码，**未安装**依赖。
- git：**无任何写入/提交/push**；工作区原有的未提交改动原样保留。
- 用户全局配置、日常服务、旧 native lab 及其 9/4 账本：本轮**未被读写**；run-01/run-02 的原始 evidence/journal **未被改写**。
- 未递归删除本次目录；本次运行根与脱敏证据**全部保留**。

## 12. 未完成项与需要负责人的决定

1. **上游额度是本轮的实际阻塞**：Token Plan-START 的用量已达上限。**恢复额度或改用其它通路都属于新的负责人决定**（充值、切 GO、换模型、换 key 均超出本包授权）⇒ 执行方**不自行选择**。
2. **若要再跑一次**：需要**新的 stage id、新的清单摘要、新的负责人批准窗口**（`stage-probe-20261117-03` 的 Session 额度已用尽）。
3. **本轮可确认的成果**：分页修复在真实 2.3.0 上有效（§6）；预检形状正确（deepObject）；最小配置与 START 通路绑定正确；失败位置被精确定位在模型调用且被正确判为失败（不是假成功）。
4. **本轮仍未证明的**：两条消息的串行成功闭环、成功回答的完整读回与正确匹配、成功终态、deny-all 的真实拦截、实际账户扣减。**deny-all 的真实拦截另需独立的工具回合负例**（本包未做，也不在本包范围内）。
5. **不自动进入下一阶段**：本报告停在评审点，不自行重跑、不新增 stage、不改 release 必需列表、不动 `B1-S1` 状态、不提交或发布。

## 13. 证据清单

| 证据 | 路径 |
|---|---|
| 冻结清单 | `docs/tasks/MAEF-native-message-probe-run-03.manifest.json` |
| 最小配置（不含秘密） | `build/native-message-probe/probe-20261117-03/config/opencode.json` |
| 探针证据（含 3 页分页记录与 429 观察） | `build/native-message-probe/probe-20261117-03/evidence.json` |
| 探针 journal | `build/native-message-probe/probe-20261117-03/journal/{session.json,msg_maef_probe_20261117_03_01.json}` |
| 实例记录（PID、3 次 GET、预检结论、退出与端口释放） | `build/native-message-probe/probe-20261117-03/instance-20261117-03T1794892149220.json` |
| 隔离实例自己的日志 | `build/native-message-probe/probe-20261117-03/data/data/opencode/log/opencode.log` |
| 隔离实例自己的存储（**只读**查询） | `build/native-message-probe/probe-20261117-03/data/opencode.db` |
| 预算账本 | `build/native-message-probe/budget.json`（stage -01/-02 未改写，stage -03 已建立） |
| 探针输出/错误/实例日志（本轮） | 机器临时目录下的 `opencode-probe-probe-20261117-03-1794892149220.stdout.json` / `.stderr.txt` / `.log`（口令已脱敏，**不在仓库内**） |
| 驱动脚本（本轮，位于仓库外） | `…\AppData\Local\Temp\opencode\probe-run-03-driver.mjs` |

---

**本报告停在评审点**：不自行重跑、不切 GO、不换模型或 key、不充值、不延长时限、不新增 stage、不做工具负例、不接三角色任务、不改 release 必需列表、不动 `B1-S1` 状态、不提交或发布，等待负责人复核与决定。
