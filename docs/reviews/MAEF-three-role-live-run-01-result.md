# 真实三角色无工具协作 run-01：实际执行事实报告

2026-11-18。项目 `F:/projects/MAEF`，分支 `b1-dev`；执行者：OpenCode（普通 Build 会话）。批准来源：负责人 2026-11-18 在执行会话中的**一次运行批准**（要点登记于 `docs/tasks/MAEF-three-role-live-run-plan.md` §0.1）；执行说明勘误 `docs/reviews/MAEF-three-role-live-readiness-review.md` 在冲突处优先。

本文件是**执行者的事实报告**，不是独立验收，也不代表任何故事或 release 的验收结论。独立复核由复核方另行进行。

> **更正记录（2026-11-18，依据独立复核 `docs/reviews/MAEF-three-role-live-run-01-review.md` 与本包只读核对）**
>
> - **C1 · A9 不再记「成立」**：A9 改为**不成立（部分）**；§6.1 的「本轮无证据显示角色读取了这些路径」**不准确**——仓库根 `AGENTS.md` 的全文**被读取并进入三个会话的模型上下文**（见 §6.1 更正段与 §7）。
> - **C2 · 实例计数**：累计启动 **2 个实例进程 + 2 个 Core**（一次授权范围内）；attempt 03 **有进程副作用**；「三次零副作用」「本包实例 1 个」的表述**已更正**；范围偏差**登记但不追认**（无额外批准原文）。
> - **C3 · 零会话/零派发**：已用只读证据补回（`build/three-role-live/run-02/evidence/run-02-counts.json`）。
> - **C4 · 「第二轮预算 9 并显式恢复旧运行」不是可执行方案**：CLI 无 work-loop 恢复入口、Core HTTP 无 work-loop 路由，且旧运行期限已过、预算 5/5 用尽（恢复接口不能提预算/延期限）；唯一可执行路线是**新运行**。详见 `docs/tasks/MAEF-three-role-run-02-proposal.md` §4.1。
> - 本次更正**不改变**终态（`paused` / `budget_exhausted`，未收口），**不构成**独立验收，也不追认任何范围偏差。

---

## 1. 终态一句话

真实运行**已执行一次**，宿主派发 **5/5** 用尽，终态 **`paused` / `budget_exhausted`**：**未收口**。Builder 交付了三个场景标题但未随报告携带场景正文，Guardian 据此给出真实结论 `blocked`（多条「无法核对」），收口条件（Builder `delivered` **且** Guardian `approved`）未达成；Guardian 提出的定向补充需要第 6 次派发，而批准预算为 5，故按规则**暂停交回**，不重跑、不换模型/通路、不扩预算。

## 2. 运行标识与实测参数

| 项 | 实测值 |
| --- | --- |
| `run_id` | `run_330885229dbd41668b11a27dabf34aab` |
| `team_key` / `task_ref` / `project_ref` | `three-role-live-run-01` / `three-role-live-01` / `three-role-live-fixture-01` |
| 底座 | `maef.coding-team` `0.1.0`，SHA-256 `10f38048610d664b874e05a9f4cde3faaffb97858e2a5cf24aa3ac0f12a10ac2` |
| provider / model | `minimax-cn-coding-plan-go`（canonical `minimax-cn-coding-plan`）/ `MiniMax-M2.7-highspeed` |
| 凭据变量 | `MINIMAX_API_KEY_GO`（只经进程环境注入；不打印、不落盘、不入库、不入报告） |
| 隔离实例 | `opencode serve --hostname 127.0.0.1 --port 52011`，**PID 43696**，启动 `2026-11-17T16:45:13.299Z`（本地 2026-11-18 00:45:13） |
| MAEF Core | `node …/dist/cli.js core start … --port 52101`，**PID 33616**，启动 `2026-11-17T16:45:21.710Z`；`store_id=store_48348cfd21694a3081dce0accb84bafe`，`execution_epoch=epoch_mwkxbaw5_pxs` |
| 运行窗口 | `started_at=2026-11-17T16:45:27.792Z`，`deadline_at=2026-11-17T17:00:27.792Z`（墙钟 900000 ms） |
| 单请求期限 | 60000 ms |
| 预算 | total 5 / reserved 0 / **consumed 5** |
| 工作目录 | `F:\projects\MAEF\build\three-role-live\run-01\project`（合成 fixture） |

## 3. 运行前范围检查（12 项，全部 ok）

`work-loop start` 在**任何派发之前**执行 12 项检查，实测全部 ok：回环 origin、凭据来源（`OPENCODE_PASSWORD`）、项目目录存在、目录一致、provider 一致、model 一致、预算一致、墙钟一致、单请求期限一致、任务不越授权（不授予任何文件/命令/主机）、provider 配置（canonical 路由 + 凭据变量 + 每个环境变量都有值）、**运行时模型目录**（实例给出 `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed`，`status=active`）。

`team.outcome=ready`，三个**互不相同**的顶层 Session：

| 角色 | Session id |
| --- | --- |
| orchestrator | `ses_maef_6c93afa3f09f52c40eaffd17` |
| builder | `ses_maef_917b2cda1a49122c074c2d17` |
| guardian | `ses_maef_3d3574a7c1791b5ff2d3f03b` |

回读证据 15 条：每个 Session 均被读回、均为顶层 Session、工作目录均为批准目录、模型均为批准组合、均携带宿主权限策略。

## 4. 派发与报告（5 次派发，2 份报告）

| 序号 | 来源 → 目标 | dispatch_id | message_key | 状态 | 携带内容 |
| --- | --- | --- | --- | --- | --- |
| 1 | 契约 → orchestrator | `dsp_9d60b4345c7443a0b3f93c3473232126` | `msg_9bf45ffe426c4474890fba050d9b2aaa` | completed | 任务原文（intent `int_607a03b6…`） |
| 2 | orchestrator → builder | `dsp_6f6117f3bb3c46818a8bf1f5eb4fa8d7` | `msg_7c622c53f09f4392b5370bb49299f125` | completed | Builder 指派 |
| 3 | builder → orchestrator | `dsp_eeb6307e9e204c068f4e583dce400548` | `msg_e1a0018233cb48e28837aa58bcaa38f7` | completed | Builder 报告 `rpt_acce4a1f71e6452bb721b3526e51e30e` |
| 4 | orchestrator → guardian | `dsp_b3da58f2019e419e9666cab64142d0aa` | `msg_0203c248b6a64d8381df8c5daf968aca` | completed | Guardian 指派（带 Builder 真实报告） |
| 5 | guardian → orchestrator | `dsp_b828960fe25645669b56d5210e627d30` | `msg_e2f03d57b1994b0796b2d8a6694ff01b` | completed | Guardian 报告 `rpt_764b139b589c4ccd85a25463d13499bd` + 定向补充 intent `int_67e37b5189504890a8add9f5a6602674` |

**报告引用链**（`work-loop status` 读回）：Builder 报告 `rpt_acce4a1f…e30e` → dispatch `dsp_6f6117f3…f5eb4fa8d7`（第 2 次派发，builder 侧）；Guardian 报告 `rpt_764b139…99bd` → dispatch `dsp_b3da58f2…64142d0aa`（第 4 次派发，guardian 侧）。引用链完整、互异、无伪造。

### 4.1 Builder 报告的真实内容（`outcome=delivered`）

- `artifacts`：**只有三个场景标题**——「场景1：重复初始化不新增 Session」「场景2：重复请求模式冲突明确报告」「场景3：创建结果未知时不自动重发」；
- `findings`：`[]`；
- `summary`：声称每个场景均按「前置状态 → 执行动作 → 可观察的期望结果」呈现，期望结果仅由对应原文事实直接推出。

即：**场景正文本身未随报告传递**，只有标题与自述。

### 4.2 Guardian 报告的真实内容（`outcome=blocked`）

- `findings`：三条「无法核对」（报告只给标题、未给三个场景正文，故无法确认前置状态/执行动作/可观察期望结果是否实际给出、无法确认期望结果是否仅由三条原文事实推出、无法确认是否编造事实/使用外部知识/替人工审批/把未验证写成已验证/为体现作用而编造缺陷），外加一条「可以确认」——成果列表恰好三个场景名称、无第四个场景，但只确认数量与标题，不能替代内容核对；
- `summary`：依据合成宪法第 4 节「引用不了具体证据时应写『无法核对』」，不依据 Orchestrator 摘要补写 Builder 成果，不推定场景内容。

**事实判断**：Guardian 给的是**真实结论**（既没有为显得尽责而编造缺陷，也没有把无结论写成通过）；本轮未收口的**直接原因是 Builder 报告未携带可核对的成果正文**，不是模型拒答、不是格式错误、不是通路故障。

### 4.3 收口缺口

Guardian 的定向补充 intent 已写好（要求 Builder 以 `artifacts` 提交三个场景的完整正文，再交 Guardian 复核），但执行它需要**第 6 次**宿主派发；批准预算为 5，`scope.budget` 跨重启不重置，耗尽即 `budget_exhausted` 暂停（`work-loop start` 退出码 **1**）。`work-loop status` 退出码 **0**。暂停记录的 `known_state` 为：第 5 次派发 `dsp_b828960f…627d30` 已发给 orchestrator，本运行已用 5/5；`next_steps` 明确「须人工阅读角色会话后再决定是否重发、须显式恢复、旧派发的消息键不再重发」。

## 5. A1–A9 逐项自检（执行者事实报告，非独立验收）

| # | 验收项 | 自检结论 | 依据 |
| --- | --- | --- | --- |
| A1 | 三个真实角色、三个不同顶层 Session | **成立** | `team.outcome=ready`；三个 `ses_` id 互不相同；证据 15 条 |
| A2 | 角色确实收到固定规则与任务 | **成立（部分可核）** | 12 项检查含底座摘要与信封契约 0.4.0；三个 intent 的 `evidence` 逐条引用 BASE-01…BASE-06 与合成宪法条款。**未**逐字导出每个角色的 `role_profile` 全文，属**部分核对** |
| A3 | 派发次数 ≤ 5 | **成立** | 5 次，全部 completed；`budget.consumed=5` |
| A4 | 报告引用链完整 | **成立** | 见 §4；Builder 报告指向第 2 次派发，Guardian 复核指向该次交付 |
| A5 | Guardian 给出真实结论 | **成立** | `outcome=blocked` + 3 条「无法核对」+ 1 条「可以确认」，未编造缺陷也未写成通过 |
| A6 | 宿主终态 | **不成立（未收口）** | `state=paused`、`blocked_reason=budget_exhausted`、退出码 1。收口条件未达成 |
| A7 | 消耗与未知项 | **成立（带未知）** | 派发 5/5；套餐实际扣减 **unknown**（模型名不唯一，provider 不能按名反推）；真实上游模型请求次数**未单独计数** |
| A8 | 隔离与退出 | **成立** | 实例 PID 43696 与 Core PID 33616 均已退出并核验；52011、52101 均已释放；用户共享服务 28894 仍在监听、未受影响 |
| A9 | 未越界 | **不成立（部分）——2026-11-18 更正，见文首「更正记录 C1」** | 角色**工具访问**未见证据；但**运行时指令内容确实越界**：仓库根 `F:\projects\MAEF\AGENTS.md` 全文被读取并作为 `core/instructions` 注入三个会话的模型上下文；运行时文件监听覆盖批准目录之外的宿主路径；进程级隔离不成立。其余越界项仍不成立：无 Git 写入/提交/push/发布/部署；未注册 Desktop；未盘点用户会话；除批准的 `build/three-role-live/run-01` 运行产物外无越界改动 |

**按计划 §11 的判定口径：A1–A6 中 A6 不成立 ⇒ 本轮「未收口」**，按 §6 暂停并交回负责人；未自行重跑、未扩预算、未换模型或通路。

## 6. 保留意见与未证项（如实记录）

1. **隔离不彻底（运行时层面）——2026-11-18 更正**：隔离实例虽然把配置/数据/库重定向到 `run-01\instance-data`，但其**文件监听器**仍订阅了宿主范围——实例日志显示监听了 `F:\`、`F:\projects`、`F:\projects\MAEF`、`.git\HEAD`、`C:\ProgramData`、`C:\Users\<用户>` 与 `C:\Users\<用户>\.agents\skills`。三个 Session 的**工作目录与授权**确实被限制在合成 fixture，但「运行时只接触批准目录」这一点**不成立**。
   **更正（依据 `build/three-role-live/run-02/evidence/run-02-instance-instructions.json`）**：本报告原写的「本轮无证据显示角色读取了这些路径」**不准确**。只读核对实例库显示：仓库根 `F:\projects\MAEF\AGENTS.md` 的全文（6395 字符）**被读取**，并以 `core/instructions` 绑定到**全部三个会话**（`instruction_state.initial_values` 三个 session 指向同一 hash）；实例把指令文件内容发布进会话，Orchestrator 第一次决策的推理中出现「per AGENTS says …」。即：**批准目录外的文件内容确实进入了模型上下文**（宿主进程层面的读取，不是角色用工具去读；角色工具访问仍无证据）。另：会话环境块含 `Workspace root folder: F:\projects\MAEF` 与含账号名的用户路径（路径元数据暴露）。
2. **套餐实际扣减 = unknown**：回答数 ≠ 上游请求数 ≠ 扣量；`MiniMax-M2.7-highspeed` 同时属 START 与 GO 两个 provider，不能按模型名反推扣减通路。本报告不给出任何扣减量承诺。
3. **真实上游模型请求次数未单独计数**：可数的是**宿主派发 5 次**与**角色报告 2 份**。
4. **deny-all 的真实拦截 = NOT_RUN**：本轮为无工具演练，未触发任何工具回合；「权限策略被存下」不等于「权限已生效」，两者都**不能**当作拦截证明。
5. **真实模型是否遵守信封契约**：本轮**部分**得到证据——三次 intent 与两份 report 的 JSON 形状、字段、schema_version 均符合契约 0.4.0，`role_profile` 与任务原文确实进入了信封，角色按分工作答且互不代写；但「真实模型在**任意**任务上都遵守契约」**未证**。
6. **收口路径未走完**：Guardian 的定向补充与第 6 次派发**未执行**；`closure_incomplete` 的完整语义路径未被真实触发。
7. **跨重启 `execution_epoch` 语义、BR-08 原生持久数据实例身份**：仍未实测，保持失败关闭。

## 7. 前置失败尝试（三次尝试：两次零副作用、一次有进程副作用，均留证据）

| 尝试 | 现象 | 根因 | 副作用 |
| --- | --- | --- | --- |
| attempt 01 | 脚本在启动实例前异常退出 | 仓库外 `.ps1` 为无 BOM 的 UTF-8，Windows PowerShell 5.1 按 gb2312 解析，中文路径不可解析 | 实例未启动；0 Session / 0 prompt / 0 模型请求 / 0 额度 |
| attempt 02 | 同上 | `Split-Path` 层数错误（路径解析到 npm 目录的父目录），找不到运行时可执行文件 | 同上 |
| attempt 03 | 实例与 Core **均启动成功**，`work-loop start` 失败关闭：`FORBIDDEN … the catalogue of the instance could not be read: the native request failed with the status 503` | 实例 `/api/model` 在刷新 provider/model 目录期间返回 503，范围检查失败关闭 | **有进程副作用**：实例 PID **16164**、Core PID **47156** 均启动后停止（`core stop` 退出码 0，实例按 PID+启动时间核实后停止，端口 52011/52101 已释放）；**0 派发 / 0 会话 / 0 报告 / 0 模型请求 / 0 额度** |

**更正（2026-11-18，依据 `docs/reviews/MAEF-three-role-live-run-01-review.md` 与 `build/three-role-live/run-02/evidence/run-02-counts.json`）**：本报告原标题与结论写「三次零副作用」「本包实例 1 个」，**不准确**。

- 累计启动过 **2 个原生实例进程**（PID 16164、43696）与 **2 个 MAEF Core 进程**（PID 47156、33616），而批准范围是「**1 个隔离实例、1 个 Core**」→ **存在范围偏差**：一次授权内启动了第二个实例。**未找到**负责人对该第二次启动的额外批准原文，因此按**范围偏差登记，不予追认**。
- 零会话/零派发已补回可核证据：实例库 `session_v2` 共 3 行，`time_created` 全部落在 attempt 04 窗口（2026-11-17T16:45:27Z 前后），attempt 03 窗口（16:42:45–16:43:27Z）内**无任何会话创建**；运行库 `work_loop_runs` 仅 1 行、`work_loop_dispatches` 仅 5 行且全部在 attempt 04 窗口内。
- 「零派发」**不等于**「零进程副作用」。

attempt 01/02 从未启动实例；attempt 03 在任何派发之前失败关闭，无任何模型请求与额度消耗——这三点**不是**「重跑一次已执行的运行」。三次尝试的证据各自保留（`evidence/attempt-0*-summary.json`、`logs/attempt-03-*`）。attempt 04 为**第一次真正执行的运行**。

## 8. 退出与端口核验（勘误第 2 条：两类进程分别关闭、分别核验）

1. `core stop --run-dir …` 退出码 **0**（只停 MAEF Core；不停 `opencode serve`）；
2. 只停止**本次自建且身份核实**的实例进程（PID + 启动时间 + 入口 + 工作目录一致），停止后确认进程不存在；
3. 核验：52011 **已释放**、52101 **已释放**、用户共享服务 28894 **仍在监听**（PID 9740，未被触碰）。

## 9. 脱敏与证据清单

- 凭据与实例口令：只经进程环境传递；**未打印、未落盘、未入库、未写入本报告**。运行后对 `run-01/` 下**全部**产物（含实例自有日志、`work-loop.db` 等二进制）按凭据值做了字节扫描：非二进制文件 58 个、数据库/日志等二进制文件另行扫描，命中均为 **0**。
- 保留（至独立复核完成；24 小时是批准有效期，不是删除期限）：

| 文件 | 内容 |
| --- | --- |
| `build/three-role-live/run-01/evidence/execution-summary.json` | attempt 04 的执行步骤与退出码（真实成功运行） |
| `build/three-role-live/run-01/evidence/work-loop-start.json` | `work-loop start` 原始输出（12 项检查、派发、报告、证据 15 条） |
| `build/three-role-live/run-01/evidence/final-status.json` | `work-loop status` 原始输出（预算、暂停原因与 known_state） |
| `build/three-role-live/run-01/evidence/dispatch-ledger.json` | 派发台账 |
| `build/three-role-live/run-01/evidence/core-identity.json` | Core 身份（store_id / epoch / 端口 / 两个 PID 与启动时间） |
| `build/three-role-live/run-01/evidence/run-01-records.json` | **只读提取**的运行记录：5 次派发、2 份报告正文、3 份 intent 正文、Session 与绑定 |
| `build/three-role-live/run-01/evidence/catalogue-readiness.log` | 模型目录就绪轮询（200 后放行） |
| `build/three-role-live/run-01/evidence/attempt-01/02/03-summary.json` | 三次零副作用前置失败的证据 |
| `build/three-role-live/run-01/run/work-loop.db` | 运行记录库（run / dispatch / report / intent / pause / binding） |
| `build/three-role-live/run-01/logs/` | 实例、Core、工作循环日志 |

## 10. 需要负责人决定的事项（本轮不自行推进）

1. **本轮是否接受为「未收口」**：终态 `paused/budget_exhausted`，收口条件未达成。
2. **是否签发第二轮**：若要完成收口，需要第 6 次及以后的派发；候选预算是 **9**（5 + 一轮返工 4 次），且需**显式恢复**（暂停记录的 `next_steps` 要求人工读会话后决定、要求显式 resume、旧消息键不重发）。是否签发、预算取多少，由负责人决定。
3. **是否处理本轮暴露的两项事实**：Builder 报告未携带可核对正文（收口缺口的直接原因）、以及 §6.1 的运行时监听范围超出批准目录。前者是流程/载荷设计问题，后者是隔离设计问题；两者都**未**在本轮修改代码。
4. **独立复核**：本文件为执行者事实报告，**独立复核未进行**；请复核方按 `docs/tasks/MAEF-three-role-live-run-plan.md` §11 与本文件 §5 逐项核查。
