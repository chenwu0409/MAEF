# 交接记录：首个真实带工具三角色编码任务（MAEF-first-coding-run）

- 记录时间：2026-11-18
- 仓库：`F:/projects/MAEF`
- 分支：`b1-dev`
- HEAD：`6358b939c08f15df5e0faa82a622ef220e121594`
- 工作区状态：**全部改动未提交**（本轮未做 commit / push / stash / reset / clean）
- 任务账本：`.sop/tasks.json` 任务卡 `B1-S1-N`（本记录是该卡片的交付物之一）
- 本记录不构成人工验收；人工验收由负责人签署。

---

## 1. 这一轮到底完成了什么（先分清两件事）

| 事项 | 结论 |
|---|---|
| 宿主侧 A 修复（`packages/maef-orchestrator/src/service.ts` 的 `advance()`） | **已完成并验证**，由 OpenCode 编码执行者实施，不冒充三角色交付 |
| run-03r2 真实三角色运行 | Builder 真实交付、**但 Guardian 的报告被契约拒绝**，工作循环以 `state=paused` 结束、CLI 退出码 1 |
| run-03r3 真实三角色运行（补复核） | **工作循环 `state=completed`、CLI 退出码 0**：Builder 报告被采信、**Guardian 报告被采信（approved）**、Orchestrator 产出收口 intent |
| 业务事实④（GUI 与 CLI 对相同状态输出相同文本） | **已交付、已被 Guardian 独立复核通过、已被宿主复跑证实** |
| 三角色闭环 | **成立**（run-03r3）；此前 run-03r2 缺失的环节已补齐 |
| 人工验收 | **仍待负责人签署**，助手不代签 |

一句话：**执行部分已完成并可复现；剩下的是负责人的人工验收。**

---

## 2. 业务事实四条与当前状态

| # | 事实 | 状态 | 依据 |
|---|---|---|---|
| ① | `operation.status=partial` 且至少一角色 `bound` → 显示 `partial` | **已实现并覆盖，已复核** | `packages/maef-gui/src/view-model.ts:244-248`；`packages/maef-gui/tests/view-model.test.ts:136-166`；`tests/integration/gui-parity.test.ts:229-269`（走真实 Core 执行路径） |
| ② | `partial` 但无角色 `bound` → 显示 `failed` | **已实现并覆盖，已复核** | `view-model.ts:248`；`view-model.test.ts:167-189`；`tests/integration/gui-parity.test.ts:271-326` |
| ③ | `needs_reconciliation` 等既有优先级不变 | **未改动，已复核** | `view-model.ts:239` 的 reconciliation 分支位于 244 行的 partial 分支之前；`view-model.test.ts:191-234` 的 reconciliation 用例未被改动 |
| ④ | GUI 与 CLI 对相同状态输出相同文本 | **已交付、已复核、已复跑证实** | `packages/maef-gui/src/render.ts:35` 用通用 `state: ${view.state}` 直出，GUI 与 CLI 共用同一渲染器；`tests/integration/gui-parity.test.ts` 三条用例均断言 CLI 文本 `=== renderStatusView(view).trimEnd()` |

宿主独立复跑四条允许命令的**真实退出码**（2026-11-18，宿主执行，非角色自述）：

| 命令 | run-03r2 之后 | run-03r3 之后 |
|---|---|---|
| `pnpm exec vitest run packages/maef-gui/tests/view-model.test.ts` | 14/14，**0** | 14/14，**0** |
| `pnpm exec vitest run tests/integration/gui-parity.test.ts` | 5/5，**0** | 5/5，**0** |
| `pnpm exec vitest run packages/maef-gui/tests/view-model.test.ts tests/integration/gui-parity.test.ts` | 19/19，**0** | 19/19，**0** |
| `pnpm exec tsc -b tsconfig.build.json` | **0** | **0** |

run-03r3 中 **Builder、Guardian、宿主三方各自独立执行**这四条命令，退出码与断言结果**三方一致**。

---

## 3. 宿主修复 A（run-03r1 失败的根因）

- 文件：`packages/maef-orchestrator/src/service.ts`
- 内容：`advance()` 改为**等待角色不消耗步数预算**（只对 `progress` 计步）；等待由运行自身 `deadline_at` 约束（`step()` 内已强制），另加 `MAX_WAITS = 20_000` 兜底。
- 回归测试：`packages/maef-orchestrator/tests/advance-wait.test.ts`（3 用例）。**在旧代码上实证该测试失败**（`expected 9 to be greater than 12`），修复后通过。
- 全量验证（修复后）：`tsc --force` 通过；eslint 0 warning；vitest 53 文件 / 934 passed / 1 skipped。
- 既有红项不变：`pnpm run security` 仍红，原因是**依赖审计**（picomatch/minimatch），秘密扫描干净。**未改安全门禁**。

---

## 4. 真实运行记录（按轮次）

### run-03（首次）

- 失败事实：临时持有 `AGENTS.md` 时用 `renameSync` 跨卷（F:→C:）报 `EXDEV`；尝试账本已消费并**保留不删改**；仓库 `AGENTS.md` **从未被移动**。
- 后续改为跨卷安全的持有/放回：复制→摘要校验→删除原件；放回同样复制→摘要校验→删除副本，摘要不符即不放回。

### run-03r1

- 时间：2026-11-18T14:07:48Z 起。CLI 退出码 **1**。
- 事实：3 个真实原生顶层会话；Orchestrator 产出真实 intent 并派发 Builder；Builder 在真实仓库实际改动了 `view-model.ts` 与 `view-model.test.ts`。
- 失败根因：宿主 `WorkLoopService.advance()` 的 `MAX_STEPS=512` 在 Builder 交付前耗尽（509 次 `dispatch.waiting`，`reason=not_finished`）。**Guardian 未被派发，无任何 report**。
- 收尾：Builder 遗留的 `gui-parity.test.ts` 探测态（两个必然 throw 的用例）已存证为 `build/three-role-live/run-03r1/evidence/builder-leftover-gui-parity.probe.ts`，工作区文件恢复为运行前状态。
- 证据：`build/three-role-live/run-03r1/evidence/run-03r1-execution-2026-11-18T14-07-48-460Z.json`

### run-03r2（Builder 真实交付，复核被拒）

| 项 | 值 |
|---|---|
| 批准文件 | `docs/approvals/2026-11-18-run-03r2-owner-approval.json`（digest `ed999fd5…`，**已消费，不得改**） |
| 临时根 / 端口 | `maef-run-03r2`；52052 / 52152 |
| 预算 / 墙钟 / 请求超时 | 12；2 700 000 ms；600 000 ms |
| 模型 | `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed` |
| 风险 / 依赖例外 | `R-FIX-01`、`R-FIX-08`；`R-FIX-04` |
| task_ref / 工作目录 | `B1-S1-N`；真实仓库 `F:/projects/MAEF` |
| work loop run_id | `run_66db945233ba48c2b7f4e5e4b21bd5c6` |
| 证据 | `build/three-role-live/run-03r2/evidence/run-03r2-execution-2026-11-18T14-53-36-715Z.json` |
| 派发 / intents / reports | 4 / 2 / 1（仅 builder） |
| 用时 | 903 s（上限 2700 s） |
| 结束状态 | `state=paused`，CLI 退出码 **1** |

**派发序列**：`#1 orchestrator`（intent→builder）→ `#2 builder`（report，outcome=delivered）→ `#3 orchestrator`（intent→guardian）→ `#4 guardian`（发出后**报告被拒**）。

**退出码 1 的含义**：工作循环 `state != "completed"`（此处 `paused`），**不是宿主崩溃**。执行步骤中 `run_work_loop:false`，其余 22 步全部 ok。

**暂停原因**：`work_loop_pauses.reason=invalid_report`（`pause_id=pau_291ac002a8cc4619a869aef81addd107`，`dispatch_id=dsp_f00fb8133cc74321abd1835905a88add`，消息键 `msg_81500c9b5481441b9d7785570ad5e5c4`），证据串 `the guardian did not answer with a report: $.findings[5] expected at most 1000 characters; $.findings[6] expected at most 1000 characters` ⇒ Guardian 的两条 finding 触碰了 `schemas/work-loop-report.schema.json` 的 **1000 字符上限**。因此 Guardian 的结论**未被采信**，Orchestrator 的汇总**从未发生**。

**run-03r2 的 Builder 交付（真实改动）**（相对本轮运行前快照）：

| 文件 | 结果 |
|---|---|
| `packages/maef-gui/src/view-model.ts` | **未变**（975483314314，9990 字节） |
| `packages/maef-gui/src/render.ts` | **未变**（5d7be16a91d2，2214 字节） |
| `packages/maef-gui/tests/view-model.test.ts` | **未变**（06dabac1b0a4，10751 字节） |
| `tests/integration/gui-parity.test.ts` | **已变**（68a8c55949cf → e41181997562，5556 → 11681 字节） |

新增 `startCoreEnv` / `closeCoreEnv` / `cliClient` 夹具，让 GUI 读模型与 CLI 渲染都走**同一个真实 Core**（真实 `ControlApi` + 真实 discovery 记录 + 真实 token 文件），并新增两个 partial 一致性用例（bound→`partial`；unbound→`failed`）。

### run-03r3（补一次被采信的复核，三角色闭环成立）

| 项 | 值 |
|---|---|
| 批准文件 | `docs/approvals/2026-11-18-run-03r3-owner-approval.json`（digest `0292f30d9acf4ddb54eff5d40b123984bbbb696ed06c8bc5ac6b1f025a141734`，**已消费，不得改**） |
| 材料 | `scripts/three-role-run-03r3/**` ＋ `build/three-role-live/run-03r3/{config,tasks,plan,instance-config}`，按 run-03r2 复制，**仅**改标识、临时根、端口 52053/52153、账本 |
| 任务书新增 | 第八节两条硬要求：① Guardian 每条 finding ≤1000 字符；② partial 的两种来源必须分开判 |
| 风险 / 依赖例外 | **重新绑定** `R-FIX-01`、`R-FIX-08`；`R-FIX-04`（上一轮的一次性例外**未**沿用） |
| work loop run_id | `run_48a5fa960f794265b8928ccf891b9499` |
| 证据 | `build/three-role-live/run-03r3/evidence/run-03r3-execution-2026-11-18T15-04-29-922Z.json`（23 个步骤**全部 ok**） |
| 会话 id | orchestrator `ses_maef_a0c6ad88cc1bdd7b5f0ab648`；builder `ses_maef_7fc9d7067ffaf5486001be49`；guardian `ses_maef_64d506550397c66a7abecb92` |
| 派发 / intents / reports | 5 / 3 / **2** |
| 预算 / 用时 | 5/12；**258 s**（上限 2700 s） |
| 结束状态 | **`state=completed`、CLI 退出码 0**、`pauses=0` |

**派发序列**：`#1 orchestrator`（intent→builder）→ `#2 builder`（report，**outcome=delivered**，被采信）→ `#3 orchestrator`（intent→guardian）→ `#4 guardian`（report，**outcome=approved**，被采信）→ `#5 orchestrator`（**decision=summarize**，收口）。

**Guardian 的复核（被采信）**：四条 findings 逐条对应业务事实 1–4，长度分别为 **307 / 265 / 222 / 180** 字符，全部低于 1000 字符上限——上一轮被拒的根因**已消除**。Guardian 独立执行了四条命令并给出真实退出码；并对 (a)(b) 两种 partial 来源**分别**给出结论，判定 (b) 可接受（说明其验证的正是「库中已持久化 partial 且无 bound 时输出 failed」）。

**Orchestrator 的收口（第三个 intent，`decision=summarize`）**：引用两份真实 report（`rpt_a610ef302fc9499bb70611f8acacd379`、`rpt_ba56cad46d644cc2b934919b31ca291e`），结论为业务事实 1–4 已满足、未发现真实缺陷故不派发返工，并把下列事项登记为 `unknown_effects`：(b) 用例注释所述的 Core 内部时序无源码级证据；(a) 中「Core 自己推导 partial」是黑盒断言；工程任务在账本中仍待负责人验收；项目宪法 0.2 的人工复核状态未变。

**run-03r3 未改动任何文件**：Builder 与 Guardian 的 report 的 `artifacts` 均为空；四个允许文件相对 run-03r2 基线的摘要与字节数**逐个未变**。

---

## 5. 未解决问题（明确写出，不掩盖）

1. **人工验收未完成**。角色报告通过 ≠ 任务被账本登记或被负责人验收；`.sop/tasks.json` 中 B1-S1-N 仍为 `status=in_progress`，`verification=passed` 指的是**执行与复核已通过**，验收签署仍待负责人。
2. **(b) 用例的设计取舍已有被采信的结论，但证据边界仍在**。Guardian 判定 (b) 可接受且非阻塞，同时登记了「Core 写入 partial 之后停下」的内部时序**未被任何断言证实**。若要证明 Core 自身会产生「partial 且无 bound」的持久化状态，需要**另开一项针对 Core 派生逻辑的测试任务**——它**超出本轮允许的文件清单**。
3. **角色侧不可判定越界写入**。Guardian 因命令白名单限制**无法**用 `git status` 枚举改动；「是否有越界写入」在角色侧不可判定。宿主侧以运行前基线比对确认 run-03r3 未改动任何文件，但这是**宿主结论**。
4. **尝试账本一次性**。`run-03r2` 与 `run-03r3` 的单次尝试均已消费（`run-03r3-attempt.json` 保留不删改），**不能以同一标识重跑**；再跑需要新标识 + 负责人新的书面批准。
5. **依赖审计红项单独存在**（picomatch/minimatch），**未改安全门禁**；`R-FIX-04` 每轮单独绑定。
6. **既有风险仍生效**：`R-FIX-01`、`R-FIX-08`、TOCTOU（`R-8`）、`R-FIX-25/26`。`grep`/`glob` 按目录限制与其余动作授权**未开放**。
7. **Guardian 结论的时效**。若此后任何被审文件再改动，run-03r3 的 Guardian 结论不再适用，需按影响重验。

---

## 6. 现场核对（run-03r3 之后）

- `AGENTS.md` 已按摘要校验复原：`51080ea9198b12b9729ec0260933b575d836220ddeebd7bfa382c91e6a2d98e9`。
- 端口 52053、52153 已释放；用户日常服务 `opencode serve --service`（pid 9740，端口 28894）**未受影响**（证据中 `user_service.before=[9740]`、`after=[9740]`）。
- 旧轮次的批准、账本、数据库、会话、证据**未删改、未重置**。
- 凭据只走 `MINIMAX_API_KEY_GO` 一条通路，**未打印、未落盘、未进入命令行**。
- 四个目标文件之外的**越界写入未发生**（相对 run-03r2 基线比对）。
- `python scripts/validate-kit.py` 通过（13 schema / 13 正例 / 108 反例 / 19 任务卡 / 17 必需 AC；`runtime_tests`、`sop_L4` = `NOT_RUN`，`human_approvals` = `PENDING`）。

---

## 7. 桌面实时面板（负责人可实时观察三个 Agent）

按负责人的决定，面板**不入仓库**，放在桌面：

```
C:\Users\<user>\Desktop\
├─ MAEF实时面板.cmd          ← 双击：启动面板并打开浏览器
└─ MAEF面板\
   ├─ maef-live-panel.mjs    ← 面板本体
   ├─ 启动面板.cmd
   ├─ 停止面板.cmd
   └─ README.md
```

- 打开 `http://127.0.0.1:52700`，**每 2 秒自动刷新**；右上角下拉框可切换看任何一轮（run-03r3 / 03r2 / 03r1 / 02r2 / 02r1 / 02）。
- 显示：运行状态（active/paused/completed/failed）、预算消耗与用时、**每一次派发**（角色/状态/有无 intent/有无 report）、意图与报告（outcome、summary、findings）、暂停原因，以及**三个真实会话各自最近在做什么**（模型思考、工具调用、回答原文）。
- **只读**：两个 SQLite 均以 `readonly` 打开；**不写任何文件、不启动 MAEF 进程、不读取任何凭据、不联网**（只监听本机回环 127.0.0.1）。
- 边界：它是**过程观察工具，不是产品功能、不是验收凭据**；模型正在生成的那一刻看不到（须等其写完落库）；正式依据仍是每轮结束的 `evidence/*.json`。
- 依赖：使用仓库 `node_modules` 里的 better-sqlite3；仓库路径若变更需改面板顶部两行。

---

## 8. 下一步建议（需负责人决策）

1. **人工验收**：请负责人复核本轮证据（`build/three-role-live/run-03r3/evidence/run-03r3-execution-2026-11-18T15-04-29-922Z.json` 与账本 `build/three-role-live/run-03r3/run/work-loop.db`），决定是否把 B1-S1-N 登记为已验收。
2. **是否另开 Core 派生逻辑的测试任务**（证明 Core 自身会产生「partial 且无 bound」的持久化状态）——超出本轮清单，需要新的文件授权。
3. **是否处理依赖审计红项**（picomatch/minimatch）——本轮只单独报告，未改门禁。

**本记录不代签人工验收。**

---

# 第二部分：run-04 —— 三角色进度看板做进 MAEF 的 Desktop 面板（用 MAEF 自己做）

- 记录时间：2026-11-19
- 任务账本：`.sop/tasks.json` 任务卡 `B1-S1-O`
- 批准文件：`docs/approvals/2026-11-19-run-04-owner-approval.json`（材料摘要 `19115a4a6a602034409a08656bd35b239aec4daca53aeeb09978b697cba393db`，**已消费，不得改**）
- 负责人授权原话：「批准run-04，过程中尽量不要我再开放权限了，由Orchestrator定夺」⇒ 轮次内的派单、返工与收口由 Orchestrator 定夺；人工验收与人工注册插件两项**未**让渡，助手未代做。
- 本记录不构成人工验收；人工验收由负责人签署。

## 9. 这一轮完成了什么

| 事项 | 结论 |
|---|---|
| run-04 真实运行（真实实例 + 真模型） | **完成，退出码 0**：23/23 步 ok、工作循环 `state=completed`、`pauses=0`、预算 5/16、用时约 18.5 分钟 |
| Builder 交付 | **delivered**：18 个 artifacts，**恰好**覆盖批准清单的 18 个文件 |
| Guardian 独立复核 | **approved**：五条业务事实逐条给依据，未要求返工 |
| 宿主侧独立复核（不采信角色自述） | **通过**：改动 18 个文件全在清单内、越界 0；`AGENTS.md` 逐字复原；两个端口释放、用户服务未受影响；七条允许命令**独立复跑真实退出码全部为 0** |
| 端到端渲染一致性 | **两份文本逐字相同（true）**，但**用的是真实账本的离线补验**，不是真实运行中的快照（见 §12 第 1 条） |
| 看板在真实 Desktop 中可见 | **未验证**：插件未注册进用户的 OpenCode（**人工动作**） |
| 人工验收 | **待负责人签署**，助手不代签 |

## 10. run-04 的固定范围（逐字）

| 项 | 值 |
|---|---|
| 批准 / 摘要 | `docs/approvals/2026-11-19-run-04-owner-approval.json`；`19115a4a6a602034409a08656bd35b239aec4daca53aeeb09978b697cba393db` |
| 允许的文件 | **18 个**：产品代码 14 个（`maef-orchestrator/src/service.ts`、`maef-gui/src/{progress-view.ts,render-progress.ts,index.ts}`、`maef-cli/src/{work-loop-commands.ts,cli.ts}`、`maef-desktop-panel/src/{contract.ts,bridge.ts,core-access.ts,main.ts,panel-controller.ts,panel.tsx,gui.tsx,progress-read.ts}`）+ 新建测试 4 个（`maef-orchestrator/tests/progress.test.ts`、`maef-gui/tests/progress-view.test.ts`、`maef-desktop-panel/tests/progress.test.ts`、`tests/integration/work-loop-progress.test.ts`） |
| 允许的命令 | **7 条**（整串匹配）：四个测试文件分别跑、合并跑、`tsc -b tsconfig.build.json`、`npm --prefix plugins/maef-desktop-panel run typecheck` |
| 预算 / 墙钟 / 请求超时 | 16 次派发；3 600 000 ms；600 000 ms |
| 模型 | `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed` |
| 端口 / 账本 | 52054 / 52154；`build/three-role-live/run-04/run/work-loop.db` |
| 风险 / 依赖例外 | **重新绑定** `R-FIX-01`、`R-FIX-08`；依赖例外 `R-FIX-04`（上一轮的一次性例外**未**沿用） |
| task_ref | `B1-S1-O` |

## 11. 实测事实

**运行本体**（证据 `build/three-role-live/run-04/evidence/run-04-execution-2026-11-18T23-26-18-102Z.json`）：2026-11-18T23:07:46Z → 23:26:18Z，**退出码 0**，23 个步骤**全部 ok**；work loop `run_e9597fd9d68d4c38a5fc9e56aa7f6806`，`state=completed`，`blocked_reason=null`，`timed_out=false`，`pauses=0`，预算 total 16 / reserved 0 / **consumed 5**。

**派发序列（5 次，全部 completed）**：`#1` contract→orchestrator → `#2` orchestrator→builder → `#3` builder→orchestrator → `#4` orchestrator→guardian → `#5` guardian→orchestrator。账本 intents **3** / reports **2** / events 1743。

**两份真实报告**：

- Builder `rpt_4b72c69276c643d2b35faa7e1de3d6fb`，`outcome=delivered`，`artifacts` **恰为 18 个批准文件**，自报七条命令退出码全 0。
- Guardian `rpt_9e6630cf58b645bfa176aee9a8408b34`，`outcome=approved`，**五条业务事实逐条给依据**：① 面板显示工作循环进度；② 面板只读、只读快照、三态显式；③ UI 与 CLI 对同一快照渲染同一段文本（读模型与渲染器只有一份）；④ 宿主原子写快照并带运行标识与写入时刻；⑤ 路径由面板从已授权项目推导，窗口不能指定路径、不泄露令牌。**未要求返工**。

**宿主侧独立复核**（脚本在仓库外，不采信运行自己的结论）：

- 改动文件**恰好 18 个**，逐个落在批准清单内，**越界 0**。核对方式：按运行起始 epoch ms `1795043266132` 的 mtime 基线遍历仓库（**不能**用 `git diff`——本轮多个目标文件在 Git 中是 untracked）。
- `AGENTS.md` 逐字复原：当前 sha `51080ea9198b12b9729ec0260933b575d836220ddeebd7bfa382c91e6a2d98e9` ＝ 运行前备份 sha。
- 端口 52054 / 52154 **已释放**；用户日常服务 `opencode serve --service`（pid 9740 / 28894）**仍在监听、未受影响**。
- 七条允许命令**由宿主独立复跑**，真实退出码**全部为 0**：

| 命令 | 退出码 |
|---|---|
| `pnpm exec vitest run packages/maef-orchestrator/tests/progress.test.ts` | 0（5/5） |
| `pnpm exec vitest run packages/maef-gui/tests/progress-view.test.ts` | 0（15/15） |
| `pnpm exec vitest run plugins/maef-desktop-panel/tests/progress.test.ts` | 0（9/9） |
| `pnpm exec vitest run tests/integration/work-loop-progress.test.ts` | 0（7/7） |
| 上述四文件合并跑 | 0（**4 文件 / 36 测试全通过**） |
| `pnpm exec tsc -b tsconfig.build.json` | 0 |
| `npm --prefix plugins/maef-desktop-panel run typecheck` | 0 |

**端到端补验（真实账本数据）**：以真实 run-04 账本（只读打开）经 `buildProgressSnapshot` → `writeProgressSnapshot` → CLI 渲染 与 面板渲染，**两份文本逐字相同（true）**；看板内容正确：预算 16/0/5、5 条派发时间线、builder（delivered）与 guardian（approved）两份回执、无暂停、无阻塞。

**现场核对**：`AGENTS.md` 逐字复原；端口已释放；用户服务未受影响；旧轮次的批准、账本、数据库、会话、证据**未删改、未重置**；凭据**只**走 `MINIMAX_API_KEY_GO`（**未打印、未落盘、未入命令行**）；**未**做 Git 写入（全部改动未提交）。

## 12. 未解决问题（明确写出，不掩盖）

1. **端到端快照路径在本轮从未被真实执行**（新登记 `R-FIX-29`）。宿主进程 07:07 启动时加载的是**旧构建**（`packages/maef-cli/dist/cli.js` 的 mtime 是 07:16:56 —— Builder 在运行**期间**执行 `tsc -b` 才重建的），旧构建里**没有**快照写入器 ⇒ 本轮真实运行**没有也不可能**产出 `progress.json`。因此「`advance` → 写快照 → 面板读快照」这条链只被 §11 的**离线补验**覆盖，**不是**真实运行证据。Guardian 只声明「端到端路径未被真实验证」，**未指出**这一更强的成因事实。⇒ **当前 `dist` 已含新代码，下一轮真实运行才会真正写出快照**。
2. **看板在真实 Desktop 中从未运行过**。用户的 OpenCode 配置当前注册的插件是 `F:/projects/MAEF-lab/plugins/b0b-gui-probe`，**没有**注册 MAEF 面板插件 ⇒ 即便代码全部交付成功，看板也**不会**出现在用户的 Desktop 里。注册是**人工动作**，助手与角色都不得代做，**也不构成验收**。
3. **人工验收未完成**。角色报告通过 ≠ 任务被验收。`.sop/tasks.json` 中 B1-S1-O 为 `status=in_progress` / `verification=partial`，助手**未自签**。
4. **角色侧不可判定越界写入**。Guardian 因命令白名单限制**无法**用 Git 枚举改动（只允许七条命令）；「改动集合与批准清单一致」是**宿主结论**（mtime 基线核对）。
5. **Guardian 未读两个文件**：`plugins/maef-desktop-panel/src/node-fs.ts` 与 `plugins/maef-desktop-panel/tests/bridge.test.ts`——**不在**本轮授权文件清单内；`readTextFile` 的契约只能由间接证据推断。
6. **尝试账本一次性**。`run-04` 的单次尝试已消费（`run-04-attempt.json` **保留不删改**）⇒ **不能以同一标识重跑**；再跑须**新标识 + 负责人新的书面批准**。
7. **依赖审计红项单独存在**（picomatch/minimatch），**未改安全门禁**；`R-FIX-04` 每轮单独绑定。
8. **既有残余仍生效**：`R-FIX-01`、`R-FIX-08`、TOCTOU（`R-8`）、`R-FIX-25/26`。

## 13. 下一步（需负责人决策）

1. **人工注册插件**：把 `F:/projects/MAEF/plugins/maef-desktop-panel` 注册进 `~/.config/opencode/opencode.json`（**人工动作**），然后在 Desktop 里看面板。
2. **人工验收**：复核 `build/three-role-live/run-04/evidence/run-04-execution-2026-11-18T23-26-18-102Z.json` 与账本 `build/three-role-live/run-04/run/work-loop.db`，决定是否把 B1-S1-O 登记为已验收。
3. **是否闭合端到端快照路径**：两个选项 —— ① 用**新标识 + 负责人新的书面批准**再跑一轮带快照的真实运行（run-04 的尝试已消费）；② 先用宿主本地驱动在下一轮运行前验证 `advance` → 快照写入。本记录**不代选**。

**本记录不代签人工验收，也不代做插件注册。**

---

# 第三部分：验收签署与插件注册（2026-11-19）

- 任务账本：`.sop/tasks.json` 任务卡 `B1-S1-O`（本轮已转 **done / passed**）
- 验收记录：`docs/approvals/2026-11-19-run-04-owner-acceptance.json`
- 负责人本轮原话：「你帮我注册插件并签署，不用启动MAEF，你自己做即可。做完后，我们做个测试，我应该如何打开面板。」

## 14. 这一轮做了什么

| 事项 | 结论 |
|---|---|
| Desktop 面板插件注册 | **已完成**：`~/.config/opencode/opencode.json` 的 `plugins` 数组新增 `F:/projects/MAEF/plugins/maef-desktop-panel`；原条目 `b0b-gui-probe` **未动**；修改前的文件已备份为 `opencode.json.bak-2026-11-19-maef-panel` |
| 插件 GUI bundle 重建 | **已完成（注册前发现的必修项）**：`dist/gui-experimental.cjs` 此前是 **2026-11-17** 的旧构建，早于 run-04 对 `src/` 的改动，bundle 内**没有**看板代码；已用 `npm --prefix plugins/maef-desktop-panel run build` 重建，产物 27 196 字节 |
| 人工验收签署 | **已完成**：验收记录 `docs/approvals/2026-11-19-run-04-owner-acceptance.json`，绑定 7 个产物的 SHA-256；`reviewer` 仍是**负责人本人**，助手只做**记录与执行**，**未自签** |
| 任务卡状态 | `B1-S1-O`：**done / passed**（经 `sop.py task verify` → `sop.py task done` 受控转换） |
| 门禁 | `sop.py sync/check/audit/guard --stage L2` 全部 **0**（sync 指纹 `9c3acd7a…`）；`python scripts/validate-kit.py` **0** |
| MAEF Core / 新运行 | **未启动**（按负责人指示「不用启动MAEF」） |

## 15. 验收接受的范围，与**明确不主张**的范围

**接受**：run-04 的运行事实（退出码 0、23/23 步 ok、`state=completed`、`pauses=0`、预算 5/16、5 次派发全部 completed）；Builder `rpt_4b72c69276c643d2b35faa7e1de3d6fb`（delivered，18 个 artifacts）；Guardian `rpt_9e6630cf58b645bfa176aee9a8408b34`（approved，五条事实逐条给依据）；宿主侧独立复核（改动 18 个文件越界 0、`AGENTS.md` 逐字复原、端口释放、七条允许命令独立复跑退出码全 0）；端到端**离线**补验（两份文本逐字相同）；插件注册。

**不主张**：

1. **不主张**「看板已在真实 Desktop 中被观察到」——注册在本轮才完成，负责人尚未重启 Desktop、尚未在界面上看过面板。
2. **不主张**「`advance` → 写快照 → 面板读快照」这条链曾在一次真实运行中走通——run-04 期间宿主进程加载的是旧构建（`R-FIX-29`）。
3. **不主张**依赖审计转绿（`R-FIX-04` 依赖例外仍红），**不主张** `R-FIX-01`/`R-FIX-08`/TOCTOU/`R-FIX-25`/`R-FIX-26` 的既有残余已消除。
4. **不构成** release 复核、发布、部署或生产访问授权；release 范围**未扩大**。

## 16. 本轮的边界

未启动 MAEF Core、未发起新的三角色运行、未调用模型、未读取凭据、未写也未读 `~/.maef/panel-scope.json`（它仍是人工授权文件）；未做 Git 写入（全部改动仍未提交，HEAD `6358b939c08f15df5e0faa82a622ef220e121594`，分支 `b1-dev`）；未发布、未部署、未生产访问；用户的 OpenCode 配置只改了 `plugins` 数组，**其他配置项一字未动**（providers、model 禁用项原样保留）。

## 17. 残留（已由负责人接受为已知未验证面，不是待批准项）

- **`R-FIX-29`**：端到端快照路径未在真实运行中执行过。闭合它需要**新标识 + 负责人新的书面批准**再跑一轮，或先用宿主本地驱动验证 `advance` → 快照写入。run-04 的单次尝试已消费且**不重置**。
- 插件虽已注册，**负责人尚未重启 Desktop 在界面上看过面板**。
- 既有残余未变：`R-FIX-01`、`R-FIX-04`、`R-FIX-08`、TOCTOU(`R-8`)、`R-FIX-25`/`R-FIX-26`。

**本记录不代签验收以外的任何批准，也不代做插件注册以外的动作。**

---

# 第四部分：面板使用测试轮（2026-11-19）

- 负责人本轮书面答复：「我看到了，但里面没内容（no running maef core was found），我要怎么看」
- 授权文件记录：`docs/approvals/2026-11-19-panel-scope-grant.json`

## 18. 这一轮做了什么

| 事项 | 结论 |
|---|---|
| MAEF Core | **已启动**：发现记录 `~/.maef/run/core.json`，storeId `store_1313afdf2d9645cb824d161829ed75c9`，executionEpoch `epoch_mwmw3nx7_y08`，端口 51129；`maef info` 退出码 **0** |
| 项目注册 | **已完成**：`maef register --root F:\projects\MAEF --name MAEF` → `prj_cc560b7ba583485f99d895e7a710a9f7`；`GET /v1/projects` 复核到 1 个项目 |
| 人工授权 | **已写**：`~/.maef/panel-scope.json`（67 字节，sha256 `6a51d915…`），由负责人书面授权助手代写；写入前该文件不存在 |
| 进度快照 | **已写**：`F:\projects\MAEF\.maef\work\progress.json`，真实 writer 原子写，内容取自真实 run-04 账本；CLI 与面板两份文本**逐字相同** |
| 怎么看到 | 面板里点 **Refresh**（面板不轮询）；或关掉再打开面板 |

## 19. 这一轮**没有**证明什么

- **`R-FIX-29` 仍然成立**：快照是宿主在运行之外按同一 writer 写入的，**不是** `advance()` 在一次活运行中写出的。本轮验证的是「面板读真实运行数据并渲染」，**不是**「活运行写快照」。
- **看板在真实 Desktop 中被观察到** 这一条，等负责人点下 Refresh 之后再由负责人确认；助手不代为观察。
- **团队状态区会显示「项目未初始化」**，因为 `maef init` 会在用户的日常 OpenCode 服务上创建真实会话——未经负责人批准，本轮**没有**执行。这是一个**待负责人决定**的项，不是缺陷。

## 20. 本轮的边界

启动 Core、注册项目、写授权文件、写项目内快照；**未**派发任务、**未**创建会话、**未**调用模型、**未**读凭据（Core 的 native adapter 密码从 `~/.config/opencode/service.json` 读入进程环境，未打印/未落盘/未入参数）、**未**做 Git 写入、**未**发布/部署/生产访问。Core 是前台进程，`maef core stop` 可停；停掉后面板回到「no running maef core was found」。

---

# 第五部分：run-05 —— 面板视觉与滚动改造轮的**准备**（2026-11-19）

- 负责人本轮的诉求：把 MAEF 的桌面面板改成昨晚那份 web 面板的样式与内容，并修掉「面板没有滚动条、暂停原因往下就看不到内容」的问题。
- 负责人本轮书面答复：「后续无特殊说明的实现类工作，一律由 MAEF 框架 + 三 Agent 团队（Orchestrator 派单 / Builder 实现 / Guardian 独立复核）执行，助手不自己写产品代码。」
- 本部分先记录**准备**事实（§21–§22），**执行实测**在第六部分（§26–§30）；批准已到位，真实运行**已完成**。

## 21. 这一轮做了什么

| 事项 | 结论 |
|---|---|
| 问题复现 | 由**负责人**在真实 Desktop 里看到并截图确认：面板内容为空；「暂停原因」把下面的内容顶出视野；面板没有滚动条 |
| 根因（已核实） | 窗口侧把整块看板当**一段纯文本**渲染：`plugins/maef-desktop-panel/src/panel.tsx` 是 `<pre>{props.progress().text}</pre>`，无卡片、无折叠、无自己的滚动容器；`ProgressPanelState` 只有 `status`/`text`/`detail`；IPC 的 `ProgressReply` 只带 `text`，窗口拿不到结构化数据 |
| 样式基准 | 取自负责人昨晚的 web 面板 `C:\Users\<user>\Desktop\MAEF面板\maef-live-panel.mjs`：暗色底 `#0f1216`、卡片 `#161b21`/边框 `#232b34`/圆角 8px、状态 pill 五色、次要文字 `#8d9bab`、时间轴竖线 `#262f39`。**只取样式**，不取数据通路 |
| 不照搬的部分 | web 面板直读 SQLite，里面有 intent 正文、三个真实会话的活动、磁盘占用——这些在产品面板里**不存在**，也不许照搬 |
| 材料 | `scripts/three-role-run-05/{run-05.mjs,lib/contract-05.mjs,lib/run-05-runner.mjs}` 与 `build/three-role-live/run-05/{config/work-loop.config.json,instance-config/opencode.json,tasks/task-input.md,plan/run-05-execution-plan.md}` 已生成 |
| 静态校验 | `node scripts/three-role-run-05/run-05.mjs --mode plan` 退出码 **0**，`problems` 为空，`package_digest=4fc9089593942ee48a4693390438f46d4ed3b5b156c3fb05478957b73e43a5f0` |
| 门禁 | `sop.py sync/check/audit/guard --stage L2` 全退出码 **0**（sync 指纹 `454a5a26936ebfdfc66229e0ee3e963eb3b02e3fa6b22b29e4553337d296d198`）；`python scripts/validate-kit.py` 退出码 **0**（13 schema / 13 正例 / 108 反例 / **21** 任务卡 / 17 AC / 无环） |

## 22. run-05 的固定范围（逐字）

- 标识 `run-05`；任务编号 `B1-S1-P`；临时根 `C:/Users/<user>/AppData/Local/Temp/opencode/maef-run-05`；账本 `build/three-role-live/run-05/run`。
- 实例 `http://127.0.0.1:52055`、Core `127.0.0.1:52155`（避开 run-04 的 52054/52154 与当前开发 Core 51129）。
- 模型 `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed`；凭据只走 `MINIMAX_API_KEY_GO`；预算 **16** 次派发、墙钟 **3 600 000 ms**、单请求超时 **600 000 ms**；网络不开放。
- 允许改动的 **13** 个文件：产品代码 9 个（`packages/maef-gui/src/{progress-view.ts,index.ts}`、`plugins/maef-desktop-panel/src/{contract.ts,bridge.ts,progress-read.ts,panel-controller.ts,panel-view.ts,panel.tsx,gui.tsx}`）+ 测试 4 个（`packages/maef-gui/tests/progress-view.test.ts`、`plugins/maef-desktop-panel/tests/{progress.test.ts,panel-view.test.ts}`、`tests/integration/work-loop-progress.test.ts`）。其中 `plugins/maef-desktop-panel/src/panel-view.ts` 与 `plugins/maef-desktop-panel/tests/panel-view.test.ts` 是**新建**文件。
- 允许执行的 **8** 条整串匹配命令：4 条单文件 vitest + 1 条合并 vitest + `pnpm exec tsc -b tsconfig.build.json` + `npm --prefix plugins/maef-desktop-panel run typecheck` + `npm --prefix plugins/maef-desktop-panel run build`。最后一条是**本轮新增**（run-04 的 7 条里没有它，导致上一轮 bundle 需手工补建；桌面端加载的正是 `plugins/maef-desktop-panel/dist/gui-experimental.cjs`）。
- 角色授权：Orchestrator 只读、**不写不跑**；Builder 读写 13 个文件、跑 8 条命令；Guardian 只读、跑 8 条命令、**不写**（因此改不了 Builder 的交付）。

### 本轮写死的几条禁区与硬要求

1. **`packages/maef-gui/src/render-progress.ts` 一个字都不许改**——CLI 与面板文字逐字相同这条性质由它维持。`packages/maef-cli/**`、`packages/maef-orchestrator/**`、`schemas/**`、`core-access.ts`、`main.ts` 同样不在清单内。
2. **不得出现第二套语义**：面板的卡片、pill、预算条都由**同一个** `ProgressBoard` 派生；面板上任何数字都必须能在底部那段原始文本里找到。
3. **不得伪造时间**：快照没有逐派发时间戳，时间轴只能显示快照自带的时刻与派发序号、角色。
4. **折叠是默认状态**：派发明细、报告明细、暂停原因、原始文本四段默认折叠，折叠标题带条数；首屏必须能看到运行状态、预算、派发概况。
5. **面板自己滚动**：内容区是有最大高度、内部可滚动的容器，不依赖宿主窗口。
6. **`R-FIX-29` 本轮不修**：快照是宿主在运行之外写入的，「advance → 写快照 → 面板读快照」仍未在一次活运行里走通。任务书明确要求**不得声称已修好**，也不得为「验证」伪造一次活运行。

## 23. 负责人的常设指令（2026-11-19 起生效）

> 后续无特殊说明的**实现类**工作，一律由 MAEF 框架 + 三 Agent 团队（Orchestrator 派单 / Builder 实现 / Guardian 独立复核）执行，助手不自己写产品代码。

这条常设指令的落地方式：每一轮实现类工作都走「**新标识 + 负责人书面批准 + 固定契约 + 三角色真实运行 + 宿主侧独立复核**」的完整流程（run-04、run-05 即是）。助手在实现类工作里的角色是**需求/规格/证据协作与复核**，不是执行者：不代替负责人签署、不伪造结果、不写应用/插件/测试/脚本代码。负责人另有两件事**不因此让渡**：人工验收的签署，以及 Desktop 插件的注册。

### 23.1 三个 Agent 的名字（2026-11-19 起生效）

负责人给三个角色取了名字，此后**一律用名字称呼**：

| 角色 | 名字 | 职责 |
|---|---|---|
| Orchestrator | **Morgan** | 派单、定夺轮内返工与收口 |
| Builder | **Leo** | 实现 |
| Guardian | **Claire** | 独立复核 |

**这只改称呼，不改东西**：

- 代码、契约、schema、账本、证据里的角色标识**仍是** `orchestrator` / `builder` / `guardian`，**一个字段都没有改**；run-04、run-05 的历史记录与证据也**按原样保留**旧称，不做追改。
- 名字只用于**口头叙述与面向负责人的汇报**（本记录、对话、项目状态段落）。
- 「谁做的」这句话从此按名字记：run-05 是 **Leo** 实现、**Claire** 复核、**Morgan** 派单。

## 24. 这一轮**没有**证明什么

- **面板的新样式与新滚动在真实 Desktop 中是否成立，仍未被目视确认**。run-05 的真实运行已完成（见 §26–§29），bundle 也已重建，但真实 Desktop 里的那一眼仍然要由**负责人重启 Desktop 并点 Refresh** 自己做；助手不代为观察、不代为签字。
- **`R-FIX-29` 仍然成立**，见 §22 第 6 条：本轮同样**没有**在一次活运行中走通「`advance` → 写快照 → 面板读快照」。
- 本轮**不主张**消除了任何既有残余，也**不主张**依赖审计（`R-FIX-04`）转绿。
- 本轮**不主张**人工验收已完成，也不**主张** Desktop 插件注册由助手代做。

## 25. 本轮的边界

- **真实运行**：run-05 真实带工具运行 1 轮（退出码 0）、隔离原生实例 1 个、Core 1 个、原生顶层 Session 3 个、真实凭据读取 1 次（`MINIMAX_API_KEY_GO`，**未**打印/未落盘/未入参数）、数据库写入 1（隔离账本 `build/three-role-live/run-05/run/work-loop.db`）。
- **没有做**：**Desktop 插件注册 0**、用户会话盘点 0、新增依赖 0、Git 写入 0、未发布/部署/生产访问、**未自签**验收或安全例外、**未**写 `~/.maef/panel-scope.json`、**未**代负责人签署人工验收。
- **旧轮次未动**：run-02 … run-04 的批准、账本、数据库、会话与证据**未删改未重置**；run-05 的单次尝试**已消费**，不重跑。
- 开发 Core（端口 51129）保持运行，供负责人随时点 Refresh 看当前面板。

---

# 第六部分：run-05 的执行实测（2026-11-19）

## 26. 授权与运行

| 事项 | 结论 |
|---|---|
| 负责人书面答复 | 「批准，并授权轮内派单与返工由 Orchestrator 定夺」 |
| 批准记录 | `docs/approvals/2026-11-19-run-05-owner-approval.json`（reviewer 是负责人本人；助手只做如实转录，**未自签**） |
| 绑定 | `package_digest=4fc9089593942ee48a4693390438f46d4ed3b5b156c3fb05478957b73e43a5f0`、13 个文件、8 条命令、模型 `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed`、预算 16 / 墙钟 3 600 000 ms / 请求超时 600 000 ms、网络不开放、实例端口 52055、Core 端口 52155 |
| 风险例外 | `R-FIX-01`、`R-FIX-08` 与依赖例外 `R-FIX-04` 在**本轮重新绑定**，上一轮的一次性例外**未**沿用 |
| 运行退出码 | **0** |
| 证据 | `build/three-role-live/run-05/evidence/run-05-execution-2026-11-19T02-49-34-605Z.json`，**25 个步骤全部 ok** |
| 时间 | 2026-11-19T02:19:08.649Z → 02:49:34.605Z（约 **30 分 26 秒**） |

## 27. 三角色各自做了什么（账本为准）

- **工作循环**：`state=completed`、`blocked_reason=null`、`timed_out=false`、`pauses=0`、预算消耗 **5/16**、**5 次派发全部 completed**（contract→orchestrator、orchestrator→builder、builder→orchestrator、orchestrator→guardian、guardian→orchestrator）。
- **账本** `build/three-role-live/run-05/run/work-loop.db`：intents 3 / reports 2。
  - **Builder** `rpt_6ebeb73ec7d348029bbad9891b25c196`，outcome=**delivered**。
  - **Guardian** `rpt_8489cd0367534f78ada732d4821dce5e`，outcome=**approved**，对第一节的五条业务事实逐条给了依据。
- **三个原生顶层 Session 互异**：orchestrator `ses_maef_cd165cd182617c86b4bb2a16`、builder `ses_maef_4cc58ab65d4c7dd842423d91`、guardian `ses_maef_43ace66f256f41a40311cd5b`；均在 `F:\projects\MAEF`、均跑批准模型、均带宿主权限策略。
- **交付的产品变更**：
  1. `contract.ts` 的 `ProgressReply` 增加**可选**的结构化 `board` 字段（形状取自 `@maef/gui` 的 `ProgressBoard`），老字段 `text` 保留不动；
  2. `progress-read.ts` 由**同一个** `ProgressBoard` 同时产出 `board` 与 `text`（`text` 仍由 `renderProgressBoard` 渲染），`bridge.ts` 一并回执 ⇒ 两者**同源**；
  3. **新建** `plugins/maef-desktop-panel/src/panel-view.ts`（纯函数，不碰 Solid/DOM）：状态→pill 语义与五色、预算用量、派发概况、时间轴、每段折叠的标题与条数、原始文本段；
  4. `panel-controller.ts` 的 `ProgressPanelState` 带 `board` 进状态，老字段兼容；
  5. `panel.tsx` / `gui.tsx` 重写为暗色卡片制（底 `#0f1216`、卡片 `#161b21` + 边框 `#232b34` + 圆角 8px、pill 五色、次要 `#8d9bab`），内容容器**有内部滚动**，首屏含状态 pill + 预算条 + 派发概况，派发明细 / 报告明细 / 暂停原因 / 原始文本四段 `<details>` **默认折叠**且标题带条数，底部为「原始文本（与 CLI 逐字相同）」；
  6. 测试：progress-view 增 3 例、progress 增 6 例、**新建** `plugins/maef-desktop-panel/tests/panel-view.test.ts`（20 例）、work-loop-progress 增 2 例。

## 28. 宿主侧独立复核（不采信角色自述）

- **改动范围**：按运行起始的 mtime 基线（1 026 个文件）逐个比对 ⇒ **改动 9 个 + 新建 2 个 = 11 个文件，全部落在 13 个批准文件内，越界 0、删除 0**。批准清单里的 `packages/maef-gui/src/progress-view.ts` 与 `packages/maef-gui/src/index.ts` 本轮**未改动**（本轮不需要改）。
- **禁区**：`packages/maef-gui/src/render-progress.ts` **一个字节都没改**（sha256 `b030645a6881d749349635366b6d3793a8b5c0bd7bb10543cb61af15afe944c5`，2 962 字节）；`packages/maef-cli/**`、`packages/maef-orchestrator/**`、`schemas/**`、`core-access.ts`、`main.ts` 均未改动。
- **指令文件**：仓库根 `AGENTS.md` 按摘要 `51080ea9198b12b9729ec0260933b575d836220ddeebd7bfa382c91e6a2d98e9` **逐字复原**（hold 与 restore 两侧都比对过）。
- **端口与用户服务**：52055 / 52155 运行后**均已释放**；用户日常服务 28894 前后同为 pid **9740**，未受影响。
- **8 条允许命令由宿主独立复跑，真实退出码全部为 0**：progress-view **18 passed**、progress **14 passed**、panel-view **20 passed**、work-loop-progress **9 passed**、四文件合并 **4 files / 61 passed**、`pnpm exec tsc -b tsconfig.build.json` **0**、插件 `typecheck` **0**、插件 `build` **0**（`dist/gui-experimental.cjs` 42 832 字节，gzip 12.41 kB，2026-11-19 10:51:03）。与 Builder、Guardian 各自独立执行的结果**三方一致**。
- **门禁**：`sop.py sync/check/audit/guard --stage L2` 全 **0**；`python scripts/validate-kit.py` **0**（13 schema / 13 正例 / 108 反例 / 21 任务卡 / 17 AC / 无环）。

## 29. 本轮新登记的残余与非阻塞项

- **`R-FIX-30`（新登记，非阻塞）**：`plugins/maef-desktop-panel/src/panel.tsx` 的看板滚动容器 `BoardCards` 用 `max-height: calc(100vh - 180px)` 且另设 `min-height: 120px`，而父级 `TeamPanel` 根节点是 `max-height: 100%` + `overflow: hidden`。当面板可视高度**低于约 245 px** 时，根节点会把容器**底部裁掉最多约 120 px**，且这部分内容在容器内部**滚不到**（容器自己的滚动条只能滚到自己盒子底边，而盒子底边已被裁掉）。这与负责人本轮要修的症状**同类**，只是触发条件是「面板很矮」而不是「内容很长」。**本轮未修**（会触及面板宿主的高度假设），建议下一轮把高度约束从视口单位改为 flex 约束，并在真实 Desktop 里以**窄/矮面板**复看一次。
- **`R-FIX-29` 仍然成立**：快照是宿主在运行之外写入的，「`advance` → 写快照 → 面板读快照」仍未在一次活运行里走通。本轮面板读快照由集成测试用**真实 writer 落盘的快照文件**读回验证，**未**伪造活运行；Builder 与 Guardian 的报告都如实登记了这一点。
- **团队状态区仍显示「项目未初始化」**：`maef init` 会在用户的日常 OpenCode 服务（28894）创建真实会话，属**未经批准**的动作，本轮**没有**执行——这是待负责人决定的项，不是缺陷。
- **既有残余未变**：`R-FIX-01`、`R-FIX-04`（依赖审计**仍红**：picomatch/minimatch，HEAD 既有，**未**改门禁、**未**升级依赖、**未**改锁文件）、`R-FIX-08`、TOCTOU(`R-8`)、`R-FIX-25`/`R-FIX-26`。

## 30. 现在轮到负责人的两件事

1. **目视确认**：重启 Desktop，打开面板，点 **Refresh**（面板不轮询）。要看三件事：暗色卡片与 pill 的样子；首屏是不是同时看得到运行状态、预算、派发概况；把窗口拉**矮**一点，看底部会不会被裁（即 `R-FIX-30`）。
2. **决定是否再跑一轮修 `R-FIX-30`**：按常设指令，这需要**新标识 + 新的书面批准**（run-05 的单次尝试**已消费**，不重跑）。

另：桌面上的 web 面板仍在 http://127.0.0.1:52700 （PID 29172，标题「MAEF 实时面板」），可直接对照。

## 第七部分：run-06（面板与 web 端对齐轮）的真实失败与 run-07 的修订（2026-11-19）

### §31 这一轮发生了什么

run-06 是负责人定的 **A 档**（八个分区与 web 端一一对齐，会话卡片只到「谁是谁」）的真实三角色运行。批准已如实转录（`docs/approvals/2026-11-19-run-06-owner-approval.json`，材料摘要 `350a9852…`），`R-FIX-01`、`R-FIX-08` 与依赖例外 `R-FIX-04` 每轮重新绑定。

**运行失败了，退出码 1**。失败在**第一次派发**：编排者 Morgan 确实交出了一份 intent，但 `known_state` 长 **2162** 字符，超过权威契约 `schemas/work-loop-intent.schema.json` 的上限 **2000**，被拒收，运行当场 `paused`、`blocked_reason=invalid_intent`。宿主从隔离实例的 `opencode.db` 里逐字段量过：其余字段全部合规（`instruction` 3194/4000、`reason` 640/2000、数组项最大 513/1000）。

**根因是任务书（物料），不是产品**：run-06 的任务书从头到尾没有告诉编排者 intent 字段有长度上限。

### §32 宿主侧独立复核的结果（不采信角色自述）

| 项 | 实测 |
| --- | --- |
| 改动文件 | **0 个**（新建 0、修改 0、删除 0），越界 0——Leo 从未上场 |
| 禁区 | `render-progress.ts`、`maef-orchestrator/**`、`maef-adapter-opencode/**`、`schemas/**`、`core-access.ts`、`main.ts` 全部未改动 |
| 指令文件 | 仓库根 `AGENTS.md` 按 `51080ea9198b…` **逐字复原** |
| 端口 | 52056 / 52156 **已释放**；用户日常服务 28894 前后同为 pid 9740 |
| 真实快照 | `.maef/work/progress.json` **1161 字节**、`schema_version=0.1.0`、`run_id=run_bc2ab255…`、合法 JSON——`R-FIX-29` 的**写盘端**首次在活运行里走通（**本身仍未闭合**） |

### §33 失败暴露的两条物料缺陷（run-07 已修）

1. **读边界 == 写边界**：run-06 的角色 `read` 授权就是那 15 个可写文件，于是编排者读 `maef-orchestrator/src/types.ts`、`store.ts`、`service.ts` 与 `maef-gui/src/render-progress.ts` **全被运行时拒绝**（`permission denied: read`；负责人桌面目录按 `external_directory` 被拒）。它只能**靠推测**取字段名（把 `created_at` 猜成了 `createdAt`）——它把这件事如实登记进了 `unknown_effects`，做对了，但这是不该有的负担。MAEF 的 `buildRolePermissions` 要求 read 授权落在 `policy.files` 天花板内，所以**放宽读 = 范围变化 = 必须由负责人批准**。
2. **一个 intent 只能带一个目标角色**（契约 `target_role` 只有 `builder` / `guardian`），任务书没写。

### §34 run-07 的修订（待负责人新的书面批准）

- 换标识、换端口（**52057 / 52157**）、换尝试账本、换批准；**产品范围与 run-06 一字不差**（写 15 个文件、9 条命令）。
- 契约分三份清单：`APPROVED_FILES`（可写 15）、`APPROVED_READ_ONLY_FILES`（**可读不可写 10**）、`APPROVED_CEILING_FILES`（天花板 25）。
- 任务书写入 intent 的长度上限与余量表、写入「一个 intent 只派一个角色」、写入 web 端图例原文。
- 静态校验实测：`run-07.mjs --mode plan` 退出码 **0**、`problems` 空、`package_digest=31ea3d0dfe3ac72ad847e0940037f599cc20fb3d863e099bf750626277451a06`。

### §35 本轮没有证明的事

- **面板没有变成 web 端的样子**：run-06 零产品交付，第八个分区一个都没画。`R-FIX-30` 未修。
- **`R-FIX-29` 未闭合**：只证实了写盘端。
- run-06 的**单次尝试已消费**，未重跑。

## 第八部分：run-07（面板对齐轮）的真实失败、宿主侧独立复核，以及三角色碰到的权限问题（2026-11-19）

### §36 这一轮发生了什么

run-07 是负责人定的 **A 档**（八个分区与 web 端一一对齐，会话卡片只到「谁是谁」）的真实三角色运行。批准已如实转录（`docs/approvals/2026-11-19-run-07-owner-approval.json`，材料摘要 `31ea3d0d…`），`R-FIX-01`、`R-FIX-08` 与依赖例外 `R-FIX-04` 每轮重新绑定。

负责人这一次的答复原话是「**以后都是授权给你，并由Morgan定夺，不用再问我了**」。这既是 run-07 的批准，也是**后续各轮的常设授权**：助手在固定约束内直接推进，轮内的派单、返工、收口由编排者 Morgan 定夺，不再逐项回问负责人；**人工验收与人工注册插件仍由负责人做**。

**运行还是失败了，退出码 1**，但这次失败在**第二次派发**，而且**Leo 已经把活干完并落盘了**。

- 工作循环 `state=paused`、`blocked_reason=invalid_report`、`pauses=1`、预算上限 20。
- 账本 `build/three-role-live/run-07/run/work-loop.db`：**派发 2 条**（seq 1 `contract → orchestrator` completed，intent `int_1756b57b…`；seq 2 `orchestrator → builder` sent）、**intents 1、reports 0**。
- 三个原生顶层 Session：编排者 `ses_maef_e0f20565a30774567841f10a`、构建者 `ses_maef_fbd2b687436065e60a2dae31`、监督者 `ses_maef_d86d804a3135070ce4d7826f`（**Claire 从未上场**）。
- 时刻 2026-11-19T03:26:06.893Z → 03:39:36.765Z（约 13 分 30 秒）。失败即停，**未重跑**，run-07 的单次尝试已消费。

### §37 失败的根因：任务书第六节和权威契约打架（不是产品缺陷）

暂停记录 `pau_938d52caaade44a0ab10cc6da4c3b88c` 的证据原文：

> the builder did not answer with a report: `$.schema_version` the required property is missing; `$.run_id` the required property is missing; `$.dispatch_id` the required property is missing; `$.role` the required property is missing; `$.outcome` expected one of "delivered", "approved", "defect_found", "needs_rework", "blocked"

宿主从隔离实例的 `opencode.db` 里读了 Leo 实际交出的那份 report：它交的是 `outcome: "done"`（**不在枚举内**），并且**缺** `schema_version` / `run_id` / `dispatch_id` / `role` 四个必填字段。

权威契约是 `schemas/work-loop-report.schema.json`（6 个必填 + `outcome` 五值枚举）。**根因是 run-07 的任务书第六节只要求了 `outcome` / `summary` / `artifacts`，没有把契约正文抄进去**——信封里其实带着完整契约（`output_contract.required_fields` + `output_contract.document`），但任务书没有引用它。⇒ **物料的缺陷，不是产品、权限或模型的缺陷。**

### §38 宿主侧独立复核（不采信角色自述）

| 项 | 实测 |
| --- | --- |
| 改动文件 | **13 个**（新建 1、修改 12、删除 0），**全部落在 15 个可写文件内，越界 0** |
| 只读文件 | **10 个逐字未改**（`maef-orchestrator/src/{types,store,service,index}.ts`、`maef-gui/src/render-progress.ts`、`core-access.ts`、`main.ts`、`node-fs.ts`、两份 schema） |
| 禁区 | `render-progress.ts`、`maef-orchestrator/**`、`maef-adapter-opencode/**`、`schemas/**`、`core-access.ts`、`main.ts` **一字未改** |
| 指令文件 | 仓库根 `AGENTS.md` 按 `51080ea9198b…` **逐字复原** |
| 端口 | 52057 / 52157 **已释放**；用户日常服务 28894 未受影响 |
| 真实快照 | `.maef/work/progress.json` **1338 字节**、`schema_version=0.1.0`、`run_id=run_79110abfc8ec40ad82da8fa8f093f681`、`dispatches=2`、`pauses=1`、合法 JSON |

**9 条命令由宿主独立复跑，真实退出码全部为 0**：`progress-snapshot` 12 passed、`progress-view` 25 passed、`progress` 17 passed、`panel-view` 33 passed、`work-loop-progress` 11 passed、五文件合并 **5 files / 98 passed**、`tsc -b` 0、插件 `typecheck` 0、插件 `vite build` 0。与 Leo 自述一致 ⇒ **它的技术工作真实、命令声明诚实**。

**一处不实**：它的 report 的 `artifacts` 列了 `plugins/maef-desktop-panel/src/bridge.ts`，而该文件相对运行前基线**未改动**。「artifacts 只列真正改动过的文件」已写进 run-08 任务书的硬要求。

### §39 三角色各自碰到的权限问题（负责人点名要的取证）

逐 tool 调用读完隔离实例的 `opencode.db`：

| 角色 | 工具调用 | 被拒 | 情况 |
| --- | --- | --- | --- |
| 编排者 Morgan | 30 | **0** | 全是 `read` 且全部成功；**一次 shell 都没调**（它的授权里没有命令）⇒ **不受 shell 问题影响** |
| 构建者 Leo | 133 | **23** | shell 11 + read 5 + 工具参数 JSON 写坏 9 |
| 监督者 Claire | **0** | — | **本轮从未上场，没有实测样本** ⇒ 按其职责预计会碰到同类问题，但**不得当成已发生的事实** |

**Leo 的 11 次 shell 拒绝**（输出统一是 `{"type":"permission.rejected","message":"Permission denied: shell"}`）：`rg -n …`、`Select-String …`、`git status`、`git -C F:\projects\MAEF status --short`、`git status --short`、`echo hello`、`echo ping`、`type F:\…\types.ts`、`rg -n "100vh|min-height|max-height" …`，以及**给批准命令加了管道**的 vitest 和**加了 `;echo`** 的 vitest。

**关键对比**：宿主批准的 **9 条整串命令，Leo 一字不差地跑，全部成功**（seq 941–1095）。有一次被拒是它自己把路径打错（`packages/maef-cli/tests/progress-view.test.ts`，应为 `packages/maef-gui/…`）——模型笔误，不是权限问题。

**Leo 的 5 次 read 拒绝**：`packages/maef-cli/tests`、`packages/maef-cli`、`plugins/maef-desktop-panel` 三个**目录**，`plugins/maef-desktop-panel/package.json`，`plugins/maef-desktop-panel/tests/panel.test.ts`/`.tsx`。

**根因（实测 + 源码）**：

1. 运行时的 `shell` 权限资源是**整条命令字符串**；`packages/maef-adapter-opencode/src/role-permissions.ts` 只把**逐字相等**的命令变成 allow 规则，并**主动拒绝带 `*` 或 `?` 的命令**（理由是带通配符的命令对运行时是模式、不是命令）⇒ 角色的命令授权是一份「9 条整串白名单」，`rg`/`git status`/`echo`/加管道的 vitest **一条都不在授权里**。
2. read 授权到文件为止；同文件的 `nativeResources` 把子树 `a/**` 变成 `a` 与 `a/*` ⇒ **要读一个目录，必须把那个目录本身列进清单**。

⇒ **这是设计使然，不是配置失误。**

### §40 负责人「shell 可以放开」的指示，怎么落成可证明安全的东西

负责人原话：「在他们的文件目录范围内，shell 脚本都可以执行，唯一要做好的规约是，不要恶意删除文件等。」

**有一处必须说清楚的事实**：运行时的 shell 进程以本地用户身份运行，**read/edit 的文件范围管不住 shell**——一旦允许一条能任意指定路径的 shell 规则，`cat C:\Users\…\任何文件`、`del 任意文件`、`> 任意路径` 就都在角色的能力范围内，**这与「文件目录范围内」不是一回事**；而且运行时的 `*` 展开成 `.*` 并锚定，**规则 `git status*` 会匹配 `git status && rm -rf /`**。

⇒ 任务书 `docs/tasks/MAEF-role-shell-permission.md`（卡号 **B1-S1-R**）的设计是：**allow 之后必须跟一层 deny 裁决规则**（连接符与重定向、`rm`/`del`/`mv`/`cp`、`git reset/clean/checkout/commit/push`、`node -e`/`powershell`/`cmd /c`/`curl`、绝对路径与 `..`）；MAEF 侧在生成规则之前先用**自己的分词器**自验命令形状（不 eval、不起 shell），不合格的模式直接拒绝并记入 problems；**如果真实实例实测证明 deny 裁决封不住，就退回「只允许整串命令」**——两条路线都必须有**真实实例上的负例证据**，不许只在纸面上论证。**写边界不变，面板读边界不变。**

**这个任务要动 `packages/maef-adapter-opencode/src/role-permissions.ts` 及其测试，而这两个文件在此前每一轮都在禁写清单里** ⇒ 它是一次**需要负责人书面批准的范围变化**（把这两个文件单独从 `packages/maef-adapter-opencode/**` 禁写里取出，其余 adapter 文件仍不可写）。负责人的上面那句指示是这次放宽的**来源**；但放行哪几个文件、用什么安全机制、放弃 shell 的哪些能力，**仍由该任务自身的真实证据证明**。

### §41 run-08 的物料（已备好，待批准）

- 换标识、换端口（**52058 / 52158**）、换尝试账本、换批准；run-07 的 52057 / 52157 已释放。
- **任务书第六节改写为完整输出契约**：intent 必填 5 字段 + report 必填 6 字段 + `outcome` 五值枚举 + 两份模板 + 自检清单；**第零节新增事实 14/15/16**（run-07 的失败事实、13 个文件已落盘但无人复核、本轮定位=核对+补缺+合规回执）；**第八节新增硬要求 11–14**（含「artifacts 只列真正改动过的文件」）。
- **产品范围不变**：可写 15 个文件、只读 10 个文件、天花板 25、9 条命令；`render-progress.ts` 仍禁改；面板读边界不放宽。
- 静态校验实测：`run-08.mjs --mode plan` 退出码 **0**、`problems` 空、`package_digest=49d05930dfba37a3b0bb86390d6e00a322085d62ed28f3fb7f933de0a45018aa`。

### §42 这一轮没有证明的事 / 现在轮到谁

**没有证明的**：①面板已与 web 端一致（改了 13 个文件但**没人复核**，Claire 从未上场）——**改动落盘 ≠ 复核通过**；②`R-FIX-30` 已在真实 Desktop 成立（Leo 的 `panel.tsx` 确实改成了 `min-height:0` + `flex:1 1 auto`、旧的 `max-height: calc(100vh - 180px)` 已去掉，但**未目视确认**）；③`R-FIX-29` 已闭合；④快照契约 0.2.0 已被真实写盘验证（本轮真实快照仍是 `0.1.0`）；⑤Claire 的权限问题（她本轮 0 次调用，**尚未取证**）。

**既有残余未变**：`R-FIX-01`、`R-FIX-04`（依赖审计**仍红**）、`R-FIX-08`、TOCTOU(`R-8`)、`R-FIX-25`/`R-FIX-26`；**新登记 `R-FIX-31`**（角色的工具授权粒度不足，run-07 里 Leo 有 23 次工具调用被拒）。

**现在轮到负责人的两件事**：

1. **批准 B1-S1-R 的范围变化**（把 `role-permissions.ts` 及其测试从禁写清单单独取出）。
2. **在 Desktop 里目视确认**：重启 Desktop、打开面板、点 **Refresh**（面板不轮询），看八个分区、2 秒自动刷新、矮面板不裁。**助手不代为观察、不代签。**

## 第九部分：run-08 的失败（任务书超长）、run-09 的物料修订，以及仍然等待的范围变化（2026-11-19）

### §43 run-08 发生了什么

run-08 是「**在产品范围一字不变的前提下，收窄地补齐工具面**」的一轮：只读清单 10 → 16（新增 `packages/maef-cli` 目录本身、两个测试目录子树、三个包的 `package.json`），命令清单 9 → 11（新增 `git status --short` 与 `git diff --stat` 两个**只读** git 命令，**不授任何写 git 的子命令**）。

批准已如实转录（`docs/approvals/2026-11-19-run-08-owner-approval.json`，材料摘要 `b4cacb23…`），`R-FIX-01`、`R-FIX-08` 与依赖例外 `R-FIX-04` 每轮重新绑定。

**运行失败了，退出码 1，而且失败在第一次派发。**

- 证据 `build/three-role-live/run-08/evidence/run-08-execution-2026-11-19T04-06-00-679Z.json`；时刻 04:05:46.887Z → 04:06:00.679Z（约 **14 秒**）。
- 23 个步骤里 22 个 ok、1 个失败（`run_work_loop`）。
- **没有 `work-loop.db`、没有派发、零产品交付**；run-08 的单次尝试已消费，**未重跑**。

### §44 根因：是我自己把任务书写超了

失败原文：

> the contract of the messages of the host does not hold: contract: `$.task_input`: expected at most 20000 characters

宿主发给角色的**契约信封**里 `task_input` **最多 20000 字符**。而 run-08 的任务书是 **21258 字符**。

多出来的 1258 字符**全部是我加的**：第零节新增的事实 17/18、只读清单扩到 16 项、命令清单扩到 11 条、以及第二、三、五、八节的改写。⇒ **这是我引入的物料缺陷，不是产品、权限或模型的缺陷。**

**更该记下来的是**：run-08 的 `--mode plan` **退出码 0、`problems` 为空**——**包校验从来没有量过任务书的长度**。一类「要浪费一整轮尝试」的缺陷，恰好通过了本该拦住它的门禁。

### §45 宿主侧独立复核（不采信角色自述）

| 项 | 实测 |
| --- | --- |
| 改动文件 | **0 个**（新建 0、修改 0、删除 0），越界 **0** |
| 只读项 | **16 项全部无改动**（含 `packages/maef-cli/tests/**` 与 `plugins/maef-desktop-panel/tests/**` 两个子树） |
| 禁区 | `render-progress.ts`、`maef-orchestrator/**`、`maef-adapter-opencode/**`、`schemas/**`、`core-access.ts`、`main.ts` **一个字节都没改** |
| 指令文件 | 仓库根 `AGENTS.md` 按 `51080ea9198b…` **逐字复原** |
| 端口 | 52058 / 52158 **已释放**；28894（pid 9740）、51129（pid 44072）未受影响 |
| 真实快照 | `.maef/work/progress.json` **仍是 run-07 那一份**（1338 字节、`schema_version=0.1.0`）——**run-08 没写出任何新快照** |

### §46 run-09 的物料（已备好，待批准）

1. **任务书由 21258 压到 19796 字符**（上限 20000，余量 204）。压缩方式是**删重复**：第五节与第 6.1 节重复的 intent 字段表合并、各节重复的措辞合并、事实 1–19 **一条不少**；新增**事实 19** = run-08 的失败事实。
2. **runner 新增任务书长度门禁**：契约新增 `TASK_INPUT_MAX_CHARS = 20000` 与安全码 `RUN09-CFG-004`；`validatePackage` 在任务书超限时把 `problems` 填满。**负例已实测**——当前包 `ok=true`、`problems` 空；把书加长到 39796 字符的包 `ok=false`，问题原文「the task book is 39796 characters long and the contract of the host accepts at most 20000 (RUN09-CFG-004)」。**这类缺陷以后在静态校验阶段暴露，不再浪费一整轮尝试。**
3. **标识与端口全新**：run-09、端口 **52059 / 52159**、新尝试账本、新批准记录；run-08 的 52058 / 52158 已释放。
4. **产品范围一字不变**：可写 **15** 个文件、只读 **16** 个文件或目录（天花板 **31**）、**11** 条整串命令、网络不开放；`render-progress.ts` 仍**禁改**；面板读边界**不放宽**；`maef-orchestrator/**`、`maef-adapter-opencode/**`、`schemas/**`、`core-access.ts`、`main.ts` 仍**不可写**。
5. **静态校验实测**：`run-09.mjs --mode plan` 退出码 **0**、`problems` 空、`package_digest=6dff5b81553d549f7193247b4f78daece14e436ae9c79efcc1d9af469b1b6b80`。

### §47 仍然等待的范围变化（B1-S1-R）

**与上一次登记相比没有变化**：需要把 `packages/maef-adapter-opencode/src/role-permissions.ts` 与 `packages/maef-adapter-opencode/tests/role-permissions.test.ts` 从 `packages/maef-adapter-opencode/**` 禁写里**单独取出**，其余 adapter 文件仍不可写。

**run-08 与 run-09 都没有碰 shell 的授权机制**：run-08 只把**读面**与两个只读 git 命令补齐；shell 的权限资源**仍然是整条命令字符串**，白名单**仍然只有 11 条整串命令**。放开命令面是 `B1-S1-R` 的事，**须负责人另行书面批准其范围变化**；安全设计仍是「allow 之后跟一层 deny 裁决规则 + MAEF 侧先自验命令形状 + **实测封不住就退回整串命令**」，**负例必须在真实实例上真跑**。

### §48 这一轮没有证明的事 / 现在轮到谁

**没有证明的**：①面板已与 web 端一致（**本轮零产品交付**，连第一次派发都没发生）；②`R-FIX-30` 已在真实 Desktop 成立；③`R-FIX-29` 已闭合；④快照契约 0.2.0 已被真实写盘验证；⑤`R-FIX-31` 已修。

**既有残余未变**：`R-FIX-01`、`R-FIX-04`（依赖审计**仍红**）、`R-FIX-08`、TOCTOU(`R-8`)、`R-FIX-25`/`R-FIX-26`、`R-FIX-29`、`R-FIX-30`、`R-FIX-31`。

**现在轮到负责人的两件事**：

1. **批准 B1-S1-R 的范围变化**（把 `role-permissions.ts` 及其测试从禁写清单单独取出）。
2. **在 Desktop 里目视确认**：重启 Desktop、打开面板、点 **Refresh**（面板不轮询），看八个分区、2 秒自动刷新、矮面板不裁。**助手不代为观察、不代签。**

## 第十部分：run-09 完成（退出码 0）与宿主侧发现的两个真实缺陷（2026-11-19）

### §49 run-09 是第一轮真正跑完的轮次

- 退出码 **0**，25 步全 ok，04:13:17.800Z → 04:26:23.649Z（约 13 分 06 秒）；证据 `build/three-role-live/run-09/evidence/run-09-execution-2026-11-19T04-26-23-649Z.json`。
- 账本：`state=completed`、`blocked_reason=null`、预算 **5/20**；派发 **5 条**全部 completed；intents **3**（2 dispatch + 1 summarize）、reports **2**、pauses **0**。
- **三个角色全部上场**——Claire 第一次上场（run-06 / run-07 她都没上场）。
- **角色写入只有 2 个文件**：`plugins/maef-desktop-panel/src/panel-view.ts` 与 `plugins/maef-desktop-panel/tests/panel-view.test.ts`，都在 15 个可写文件内、越界 0。
- **真实快照写出来了**：`.maef/work/progress.json` **311 639 字节**、sha256 `612e8385…`、`schema_version=0.2.0`、`events=1225`、`intents=3`、`sessions=3`、`dispatches=5`、`reports=2`、`pauses=0`、`run.state=completed`。
- **宿主侧独立复跑 11 条命令，退出码全 0**（5 文件同跑 99 用例全过 + `tsc -b` + 插件 typecheck + 插件 build + 两个只读 git 命令）。
- 禁区一个字节没改；`AGENTS.md` 按 `51080ea9198b…` 逐字复原；端口 52059 / 52159 已释放；28894（pid 9740）与 51129（pid 44072）未受影响。

### §50 工具面：run-08 的补齐真的有效

| 角色 | 工具调用 | 被拒 |
| --- | --- | --- |
| Morgan（编排者） | 36 次 read | **1 次**（读 `packages/maef-gui/tests` 目录，**该目录不在只读清单**） |
| Leo（构建者） | 27 次 read + 8 次 shell | **0 次**（run-07 曾被拒 11 次 shell + 5 次 read） |
| Claire（监督者） | 0 次 | **0 次** |

⇒ **只读清单 10→16、命令 9→11 的收窄补齐是对的**。剩下那 1 次拒绝是清单本身的遗漏，不是机制的错。

### §51 宿主侧发现的两个真实缺陷（Leo 与 Claire 都没发现）

**缺陷一（阻断级）：面板读不了自己写的快照。**

用产品自己的解析器 `parseProgressSnapshotText` 读 run-09 真实写出的 `.maef/work/progress.json`：

```
ok: false
problems: [ 'the intent 2 of the progress snapshot names no target role' ]
version: 0.2.0
intent 2: decision=summarize target_role=""
```

根因：Morgan 的第 3 份 intent 是 `decision=summarize`（**收口总结，不派给任何人**），CLI 用 `textOf(body["target_role"])` 把缺失的 `target_role` 写成 **空字符串**，而 `packages/maef-gui/src/progress-view.ts` 的解析器用 `text()`（非空判定）校验它，**空串被判非法 → 整份快照被拒 → 面板失败关闭**。

⇒ **在这个世界上，面板显示不出这个世界的快照。** Leo 与 Claire 的测试用的都是自己造的快照，没有一份是真实运行写出来的那份。

**缺陷二：时间轴没有过滤 `dispatch.waiting`。**

真实快照的 1225 条事件里 **1193 条是 `dispatch.waiting`**（宿主每次等待角色时写的心跳）。web 端面板在自己的查询里**明确过滤**：

```sql
select seq, kind, detail, created_at from work_loop_events
 where kind <> 'dispatch.waiting' order by seq
```

所以 web 端显示 **32 条**。MAEF 面板的 `timelineView` 不过滤，**逐条全收 1225 条**，且未识别的 kind 的 label 直接是原始机器字面量 `dispatch.waiting`（实测首条：`{"seq":6,"kind":"dispatch.waiting","label":"dispatch.waiting","moment":"2026-11-19T04:13:29.687Z","role":null,"dot":"#3b4753"}`）。

⇒ **面板的时间轴会比 web 端多出 1193 条噪音**，每条都显示成没有中文的机器 kind 名。

### §52 这两个缺陷为什么两个角色都没发现

**这比缺陷本身更值得记。** Leo 与 Claire 的 11 条命令**真实退出码全 0**；两份报告分别 12 与 18 条 findings，逐条对着 15 条业务事实核对；Claire 判 `approved`。**但两人的测试用的都是自己造的快照。**

⇒ **「命令全过 + 逐条核对」不等于「产品能读真实运行写出的东西」。** 真正把这两条测出来，靠的是宿主侧**拿真实快照喂给真实解析器**。下一轮的任务书必须写死：**回归测试必须覆盖真实运行写出的那份快照的形状**——含 `summarize` 类 intent（`target_role` 为空）、含大量 `dispatch.waiting` 事件。

### §53 下一轮要做的三件事（范围不变）

1. **修缺陷一**：解析器对 `summarize` 类 intent 的空 `target_role` **不得整份拒快照**。**口径由负责人定**：逐条丢弃这一条 intent，还是允许 `target_role` 为空（推荐后者，因为它如实反映「这一份不派给任何人」）。
2. **修缺陷二**：时间轴按 web 端同口径过滤 `dispatch.waiting`。
3. **回归测试改用真实快照的形状**，并加一条「拿真实写出的快照喂给真实解析器」的用例。

**仍然等待负责人的两件事**：

1. **批准 B1-S1-R 的范围变化**（把 `role-permissions.ts` 及其测试从禁写清单单独取出）。
2. **在 Desktop 里目视确认**——**但请注意**：在缺陷一修好之前，面板会显示「没有可用的进度」。**助手不代为观察、不代签。**

## 第十一部分：run-10 完成（退出码 0）——两个缺陷都修好了，另有一条同类缺陷留到下一轮（2026-11-19）

### §54 run-10 做了什么

run-10 是**修复轮**：产品范围与 run-09 **一字不差**（可写 15 个文件、11 条整串命令、网络不开放），只读清单 16 → 17（天花板 31 → 32），新增的一项是 `packages/maef-gui/tests/**`——run-09 里 Morgan 读那个目录被拒过一次。

- **退出码 0**，25 步全 ok，04:39:25.329Z → 04:47:45.445Z（约 **8 分 20 秒**）；证据 `build/three-role-live/run-10/evidence/run-10-execution-2026-11-19T04-47-45-445Z.json`。
- 账本：`state=completed`、`blocked_reason=null`、预算 **5/20**、派发 **5 条全部 completed**、intents **3**、reports **2**、pauses **0**、events **787**。
- **三个角色全部上场**：Leo 交 `delivered`（13 条 findings），Claire 交 `approved`（12 条 findings）。
- **角色改了 8 个文件**（3 个源文件 + 5 个测试文件），**全在可写清单内、越界 0**；禁区一个字节没改；`AGENTS.md` 逐字复原；端口 52060/52160 已释放；**宿主侧独立复跑 11 条命令，真实退出码全 0**。
- 真实快照：**218 688 字节**、sha `e0849f73…`、`schema_version=0.2.0`、`events=787`（其中 **755** 条是 `dispatch.waiting`）、`intents=3`、`sessions=3`、`dispatches=5`、`reports=2`、`pauses=0`。

### §55 两个缺陷的修复，宿主侧是怎么验的

**缺陷一（阻断级）**：两侧都改了。CLI 侧 `buildProgressSnapshot` 写 `target_role: targetRole === "" ? null : targetRole`；解析器侧新增 `optionalTargetRole`（缺失/`null`/空串 ⇒ 没有角色）。

宿主侧**直接调用真实的构建器**再把产物喂**真实的解析器**：`summarize` intent 写出 `target_role=null`、解析器 `ok=true`。**严格性一条没放宽**：非 `summarize` 的 intent 缺 `target_role` 仍被整份拒（原文「the intent 0 of the progress snapshot names no target role」），`target_role` 非文本仍拒，未知版本仍失败关闭，0.1.0 旧快照仍能读。

> **一个必须记住的结构性事实**：本轮真实快照里 summarize intent **仍是 `target_role: ""`**。原因是**工作循环进程在 Leo 改 CLI 之前就已经启动**——**一轮的快照永远反映该轮启动时正在运行的代码**。⇒ **CLI 侧不能用本轮快照证明**，只能直接调用真实的构建器。下一轮仍然如此。

**缺陷二**：过滤只在**视图层** `timelineView`（`PANEL_TIMELINE_HIDDEN_KINDS`），**写快照时一条事件都不丢**。宿主侧拿真实快照走完视图模型：**时间轴 32 条**（= 787 − 755，与 web 端 `kind <> 'dispatch.waiting'` 同口径），**0 条** label 是机器 kind。

### §56 新留了一条同类缺陷：`R-FIX-32`（`decision=pause`）

权威 schema `schemas/work-loop-intent.schema.json` 的 `required` 只有 `schema_version`/`run_id`/`task_ref`/`decision` ⇒ **`target_role` 对所有 decision 都非必填**；orchestrator 的 `contracts.ts` 对 `decision=pause` 只要求 reason/unknown_effects/next_steps/evidence，**不要求 `target_role`**；而解析器**只对 `decision=summarize` 放行**没有角色。

宿主侧实测：把一条 `decision=pause` 且无 `target_role` 的 intent 加进真实快照 ⇒ **`ok=false`**（原文「the intent 3 of the progress snapshot names no target role」）——**面板会再次读不了自己写的快照**，和刚修好的缺陷一是同一类。

**两个角色各自独立提出了这一条**（Leo 的第 12 条 finding、Claire 的第 10 条），都标为非阻断、都**没有自行放宽**——这个判断是对的。**口径等负责人定**：是「pause 也可以没有角色」，还是「pause 必须派给某个角色」。

### §57 一条诚实的缺口：回归测试的 fixture 仍不是真实快照的字节

Leo 与 Claire 各被拒 1 次（`read .maef/work/progress.json` 被拒）——运行中的快照是**活文件**、不在只读清单里。两人的 fixture 是按**任务书记载的 run-09 形状**重建的（1225 事件 / 1193 waiting / 3 intents / 3 sessions / 5 dispatches / 2 reports / 0 pauses）。

⇒ **本轮真实快照的绝对数字是 787 / 755，不是 1225 / 1193。**

下一轮的两条口径（必须改）：

1. **任务书里的绝对计数改成不变量**——「summarize intent 没有 `target_role`」「waiting 事件占绝大多数」「3 sessions / 5 dispatches / 2 reports / 0 pauses」。
2. **把某一轮的真实快照冻结成仓库里的 fixture**，放进**可写清单**（否则角色改不了它），角色对着**冻结的真实数据**测。否则「按任务书的数字重建」与「自己造」只差一层。

### §58 工具面：角色碰到的问题（负责人点名要的那份）

共 **94** 次工具调用、**8** 次错误 = **6 次权限拒绝** + 1 次 `tool.input-json`（Morgan 的工具入参 JSON 坏）+ 1 次 `tool.execution`（Leo 的 edit，`oldString` 与 `newString` 相同）。

- **Morgan 0 次被拒**（run-09 曾 1 次）——只读清单补上 `packages/maef-gui/tests/**` 之后，他读得到测试目录了。
- **Leo 3 次被拒**：`Select-String` 的 shell、读 `.maef/work/progress.json`、`git status --short <路径>` 的变体（运行时按**整条命令字符串**匹配）。
- **Claire 3 次被拒**：`Select-String` 的 shell、读 `.maef/work/progress.json`、读 `scripts/three-role-run-10`。

⇒ **运行时权限语义（实测）**：`shell` 资源＝整条命令字符串（改一个字就被拒）；`read` 资源＝路径，**目录也要单独授权**；规则最后匹配者胜。

### §59 下一轮要做的三件事（产品范围不变）

1. 修 **R-FIX-32**（按负责人口径），CLI 侧与解析器侧都要跟上。
2. **冻结真实快照成 fixture**，任务书改成不变量。
3. 面板继续对齐 web 端时，先由 Morgan 在轮内按真实快照核对一遍。

**仍然等待负责人的三件事**：

1. **批准 B1-S1-R 的范围变化**（把 `role-permissions.ts` 及其测试从禁写清单单独取出）。
2. **定 `R-FIX-32` 的口径**（pause 到底能不能没有角色）。
3. **在 Desktop 里目视确认**——**本轮起面板第一次读得出真实快照**（在缺陷一修好之前它显示「没有可用的进度」）。**助手不代为观察、不代签。**
# 第十二部分：run-11 —— **由 Morgan 自己提出计划的第一轮**；运行按协议停在 `paused`（2026-11-19）

### §60 这一轮的工作方式变了（负责人 2026-11-19 的书面指示）

负责人明确：「下一项任务由 **Morgan 真正负责理解和组织**，不再由当前普通 Build 会话先拆好，再让 Morgan 转发执行。」并逐条规定：需求与已知事实交 Morgan（**不替它拆工作、不指定实现方法、不写派发顺序**）→ Morgan 自己形成计划（目标/范围/验收建议/拆分/依赖/Leo-Claire 安排/资源建议）→ **计划由负责人确认** → 获批后宿主程序执行 → **Morgan 依 Leo 的交付与 Claire 的真实结论决定继续/返工/暂停/汇总，不由助手代写** → 助手只做启动支持、材料核对、故障排查；接口不支持时**指出具体缺口并暂停该环节，不静默替它完成**。

### §61 run-11 实际发生了什么

- **授权与范围**：批准记录 `docs/approvals/2026-11-19-run-11-owner-approval.json`（`package_digest=ee5cf1848932ebf789792c4998583c38eb3a93de5d6d5093d05f248a038ff5a1`，端口 **52260/52360**）。**产品范围与 run-10 一字不差**：可写 15 / 命令 11 / 网络 0 / 同模型 / 预算 20；**只读清单 17 → 18**，新增 `assets/team-avatars/cartoon-v1/**`（头像素材，只读）。风险例外每轮重绑：`R-FIX-01`、`R-FIX-08`、依赖例外 `R-FIX-04`。
- **交到 Morgan 手上的材料**：`build/three-role-live/run-11/tasks/task-input.md`（**7484 字符**：负责人原始需求逐字 + 协议事实 + 已知事实 + 已批准边界 + 历史与状态 + 「负责人要 Morgan 交什么」；**没有拆分、派发顺序、实现方法**）。门禁 `--mode plan` 绿（`ok=true`、`problems=[]`）。
- **真实运行**：证据 `build/three-role-live/run-11/evidence/run-11-execution-2026-11-19T06-05-54-840Z.json`；24 步中 **23 步 ok**，唯一失败步 `run_work_loop` 退出码 1 —— **不是崩溃，是运行按协议停下等负责人的决定**。`run_id=run_89ccfb7e4ed64032a495460ee8ade72e`，`state=paused`，`blocked_reason=orchestrator_pause`，预算 1/20；派发 **1** 条（contract→orchestrator），**报告 0 份** ⇒ **Leo 与 Claire 尚未上场，产品代码一行未改**。收尾：端口已释放、`AGENTS.md` 逐字复原、用户日常服务 28894 未受影响。**本轮尝试账本已消费 ⇒ 不得重跑**。
- **Morgan 的计划是真的**：它的**第一个决定**就是一条 plan-then-approve 的 pause，把目标与拆分理由、9 条它亲自读过源码的事实、5 条工作步骤、5 条未知效果、6 条依据分别写进 `reason`/`known_state`/`next_steps`/`unknown_effects`/`evidence`。原文（自运行库直接导出，未改写）：`build/three-role-live/run-11/evidence/morgan-plan-run-11.md`。
- **它向负责人提的两件事**：①**头像交付路径** A（零新增授权，走 Vite 资产导入；自陈风险是资源可能不随插件包分发）/ B（把 `plugins/maef-desktop-panel/vite.config.ts` 加入可读+可写）/ C（负责人提供 ≤256px 小图、批准其可写并批准一条生成 base64 的命令），它推荐先做 A 并声明「若构建证据显示资源无法随包分发，我立刻 pause 请示 B 或 C，不自行扩权」；②角色卡标题是否用纯名 Morgan/Leo/Claire。

### §62 四个接口缺口（如实报出，未静默绕过）

1. **GAP-11-1**：协议里**没有「计划」这个动作**（`decision` 只有 `dispatch`/`pause`/`summarize`），计划只能作为一次 `pause` 表达——语义是「停」不是「提交计划」。
2. **GAP-11-2**：**没有「负责人的决定」入口**——服务里有 `resume` 的 `continue`，但 CLI 只有 `maef work-loop start|status`，没有把人的决定送进暂停中运行的命令或 Core 路由 ⇒ 负责人确认后的「继续」需宿主侧做一次受控桥接（宿主侧支持，非产品代码改动）；**应作为产品缺口立项**。
3. **GAP-11-3**：角色的读面与命令面在开跑前固定。
4. **GAP-11-4**：`checkStage` 阶段闸门限制派发顺序（**协议**，不是宿主排的顺序）。

### §63 助手这一轮做了什么 / 没做什么

**做了**：材料与门禁、真实启动与收尾、证据落盘、运行库读取、**把 Morgan 的计划原样导出**、如实报出四个缺口、账本与状态文档的同步更新（`.sop/tasks.json` 的 B1-S1-S、`.sop/docs/risk.md`、`docs/PROJECT_STATUS.md`、计划文档）。

**没做**：没有替 Morgan 写计划、派发顺序或判断；没有改任何产品/插件/测试代码；没有重跑（尝试已消费）；没有做 Git 写入、发布、部署、生产访问；没有注册桌面插件；没有写 `~/.maef/panel-scope.json`；没有代签人工验收。

### §64 现在轮到负责人的四件事

1. **确认或修改 Morgan 的计划**（原文见上）。
2. **回答它提的两件事**：头像交付路径 A/B/C（或另给指示）；角色卡标题是否用纯名 Morgan/Leo/Claire。
3. **是否扩写面**（新建文件：类型声明 / 缩略图 / fixture 目录）——扩面属范围变化，**且本轮尝试已消费 ⇒ 扩面后须另起新标识的新一轮**。
4. **批准宿主侧 continue 桥接**（同一 `run_id` 走 `resume(action="continue")` + `advance`，不重跑、不新建标识），并同意把 `GAP-11-1` / `GAP-11-2` 登记为产品缺口任务。

**这一轮没有证明的事**：头像已进包、显示名已改、`R-FIX-32` 已修、Morgan 会派工（它还没派）、面板读得懂本轮快照（**它这条 pause 本身就是第一条无 `target_role` 的真实 intent** ⇒ 在解析器修好之前，面板读这份快照仍会失败，这是本轮预期暴露的缺陷，不是回归）。

# 第十三部分：run-12 —— **由 Morgan 真正组织的第一轮**（头像 + 显示名 + `R-FIX-32` 落地）；运行按协议停在 `paused`（2026-11-19）

### §65 这一轮的授权与范围

- **授权**：负责人在 run-11 之后的四条答复（逐字：「1、我确认按以上宿主、Morgan的分工来做，这次可以让MAEF自己来改吗？如果不行，那么你自己来改，不启动MAEF。2、3个Agent直接用名字来代替。3、可以扩写。4、我没懂什么意思」）＋常设授权（「以后都是授权给你，并由Morgan定夺，不用再问我了」）。批准记录 `docs/approvals/2026-11-19-run-12-owner-approval.json`（`package_digest=4ceefb6d2fc5…`，端口 **52270 / 52370**）。
- **扩写面（负责人第 3 条「可以扩写」）**：可写 **15 → 17**（新增 `plugins/maef-desktop-panel/src/team-avatars.ts`、`plugins/maef-desktop-panel/src/vite-env.d.ts`）；只读 **18 → 19**（新增 `build/three-role-live/run-11/evidence/morgan-plan-run-11.md`）；天花板 **33 → 36**；命令 **11** 条整串匹配、网络 **0**、同模型、预算 20。风险例外每轮重绑：`R-FIX-01`、`R-FIX-08`，依赖例外 `R-FIX-04`。
- **为什么不续跑 run-11**：run-11 的权限面在开跑前写死（**GAP-11-3**），扩写无法生效；且 run-11 的尝试账本已消费。⇒ **另起 run-12**（新标识、新端口、新账本、新批准记录，均绑定该轮 `package_digest` 与范围）。

### §66 Morgan 的真实组织链（助手未代写、未代判）

- **第一条 intent = dispatch 给 Leo**：把三件事合成一次派工——W1 修 `R-FIX-32` 的解析端口径、W2 头像与角色显示名、W3 冻结真实快照 fixture。
- **Leo 交付**：`rpt_8d70b09df6db4769add3a5dfad0fb5f2`，`outcome=delivered`。
- **第二条 intent = dispatch 给 Claire**（依据 Leo 的交付作出），理由原文：「Leo 已交付（`rpt_8d70b09df6db4769add3a5dfad0fb5f2`，`outcome=delivered`），宿主闸门允许派 Guardian。按 C-002/C-003，Builder 自测不等于独立验证，因此本轮把负责人的原始要求、已对齐的验收口径、Leo 的交付结论原文与需要验证的风险点整包交给 Claire，由她只读复核、给出独立的结论；**我不代写她的结论，也不替她签人工验收**」。
- **第三步没有发生**：Claire 的回复**不是 JSON 对象** ⇒ 运行按协议停下（`state=paused`、`blocked_reason=invalid_report`），暂停记录写明「the guardian did not answer with a report: $ the body is not a JSON object」，`next_steps` 写明「a human reads the session of the role and decides whether the dispatch may be tried again」「an explicit resume is needed; the message key of the old dispatch is never sent again」。
- **结论**：**组织链是真的**（它自己拆、自己派、自己依据已交付事实决定下一位复核者）；**收口判断没有发生**（缺 Claire 的合法复核与人的收口决定）。

### §67 实现与宿主侧独立复核（不采信角色自述）

- **改了 8 个文件，越界 0**：`packages/maef-gui/src/progress-view.ts`、`plugins/maef-desktop-panel/src/team-avatars.ts`（新建）、`plugins/maef-desktop-panel/src/vite-env.d.ts`（新建）、`plugins/maef-desktop-panel/src/panel-view.ts`、`plugins/maef-desktop-panel/src/panel.tsx` ＋ 5 个测试文件。禁区（`packages/maef-orchestrator/**`、`packages/maef-adapter-opencode/**`、`schemas/**`、`render-progress.ts`、`core-access.ts`、`main.ts`、`vite.config.ts`、插件 tsconfig）**一个字节没改**；`AGENTS.md` 逐字复原；端口已释放。
- **头像走 Vite `?inline`**：三张 96×96 PNG 在构建期变成 base64 data URL 进包（窗口侧不读盘、不引外链）；插件 tsconfig 的 `types` 只有 `["node"]` 且禁改 ⇒ 新建 `src/vite-env.d.ts` 声明 `*.png` / `*.png?inline`。
- **产物字节核对**：`data:image/png;base64,` 恰 3 处、互不相同、17066/15687/16978 字节、魔数 PNG；`Morgan`/`Leo`/`Claire` 在产物中；`node:path`/`core-access`/`node-fs` 不在产物中。
- **命令复跑**：宿主侧独立复跑 **9 条，退出码全 0**（5 个测试文件 163 用例全绿、`tsc -b`、插件 typecheck、插件 build）；白名单里的两条 git 命令以只读方式查看输出，未按整串形式复跑。
- **`R-FIX-32` 宿主侧实测**：pause/summarize 无角色 ⇒ ok=true；dispatch 缺角色仍被拒且原文不变；非文本角色仍被拒；**真实快照（376 823 字节）现在读得出（ok=true）⇒ 面板第一次读得出含 pause 的真实快照**。

### §68 新登记的残余与已知遗留

- **`R-FIX-33`（新）**：运行证据里有两条「快照 rename 被拒（EPERM）」的记录；写端只记证据、不让运行失败 ⇒ 面板在失败窗口里只能读到上一份快照，「快照是最新的」这一假设不成立；**根因未确认**，本轮未改。
- **已知遗留（非本轮引入）**：`plugins/maef-desktop-panel/tests/boundary.test.ts` 的「has exactly one method」断言失败——契约在更早的轮次已新增 `progress` 方法；该文件不在本轮命令白名单。
- **既有残余未变**：`R-FIX-01`、`R-FIX-04`（依赖审计仍红）、`R-FIX-08`、TOCTOU（`R-8`）、`R-FIX-25`/`R-FIX-26`、`R-FIX-29`（**仍未闭合**：缺真实 Desktop 目视）、`R-FIX-30`、`R-FIX-31`；`B1-S1-R` 的范围变化仍未获批准。

### §69 负责人第 4 点已升级为产品功能（登记为 `B1-S1-T`）

负责人正式答复（逐字）：「要的，把第4点做成MAEF的功能，如果停住了，应该由Morgan报给宿主，我或宿主（我授权下）决定后再返回MAEF框架继续执行。你把这个决定记住，等Morgan小组完成正在执行的任务后再和其他任务一并派发下去。」

- 已写入 `docs/plans/2026-11-19-owner-decisions-and-run-11-plan.md` **第八节**（含 8.1 原文逐字、8.2 决定改变了什么、8.3 与 GAP-11-1/2 的对应、8.4 只登记不实现、8.5 落地边界 7 条、8.6 状态）与**第九节**（run-12 实况与登记结果）。
- `.sop/tasks.json` 登记新卡 **`B1-S1-T`**：`status=planned`、`depends_on=["B1-S1-S"]`、`verification=pending`、7 条 checklist（4 条已登记完成、3 条待开工时落实与验收）。
- **落地边界（7 条，摘要）**：决定权不可下放；决定必须成为运行库里的持久事实（可复算可审计）；命令必须绑定 `run_id`（对不存在/已结束/已取消运行的决定必须被拒）；决定只解除「停住」**不扩权**；投递结果未知时不得重复投递（先按 ID 回读）；决定可审计；经授权的宿主代作时必须记录授权来源。
- **本卡只登记、不实现**：run-12 期间未动 CLI / orchestrator / schema 任何一行。

### §70 现在轮到负责人的三件事

1. **是否开 run-13** 让 Morgan 重新组织 Claire 的独立复核（新的标识/端口/账本/批准记录）——**或**先批准宿主侧 `resume(action="continue")` 桥接，让 Morgan 依据 Leo 的交付与负责人的决定收口（**同一 `run_id`**，不重跑；需先批准 GAP-11-2 的桥接；run-12 的尝试账本已消费，不得重跑）。
2. **在真实 Desktop 目视确认**：八个分区、时间轴、三张角色卡与头像、矮面板不裁切、暂停区为空（本轮起面板第一次读得出真实快照）。
3. **批准 `B1-S1-R` 的范围变化**（仍未获批准）。

### §71 负责人对「项目级连续推进」的后续 7 项答复已落档（2026-11-19）

**逐字答复**：「1、采纳；2、可以，以后根据风险高低自行决定是否需要人工验收，不需要每一条都问我；3、验收的依据是，交付物是否符合需求；4、暂时这么设置，以后允许调整，我认为在可控范围内，因为有派发次数的要求，所以以后其实可以放开；5、可以，这里的批次，其实是每次需求的切分，即便是不同需求如果我决定一并完成，我认为也是一个批次。至于Morgan分几个执行批次，由他自己根据实际情况权衡决定。6、好；7、可以」

**落档位置**：`docs/plans/2026-11-19-project-continuation-mechanism.md` 第十节（逐条落档）、第十一节（修正后的三层模型与批次计划模板）、第十二节（批次级批准记录与批次计划对象字段草案）；同文第九节七项标注为「已全部决定」；原 2.1 / 2.3 / 3.2 加口径更新注记（以第十一节为准）。风险登记见 `.sop/docs/risk.md`（本轮追加段 + `R-FIX-37`）。任务账本：`B1-S1-U`、`B1-S1-V`、`B1-S1-T` 已同步，**三张卡仍未开工**。

**结构要点（接手者先读这段）**：

1. **三层模型**：人一次批准的载体是**需求组（RG）**（可含多个 F 编号需求）；**执行批次（EB）由 Morgan 自行切分，切分理由必须记录**；任务 = 独立 run（自己的 `run_id`、尝试账本、范围子集、子预算）。硬约束：`eb.scope ⊆ rg.scope`、`Σ task.budget ≤ eb.budget ≤ rg.budget`、依赖无环、`acceptance=human_required` 必须有 `human_acceptance_reason`、`expires_at` 未过期、摘要绑定批准；**校验不通过则拒绝派发**（失败关闭）。
2. **验收依据统一为「交付物是否符合需求」**（任务级内部核查与批次末统一验收同一依据）。⇒ F-02 的 `ac_refs[]` 与 `artifacts[].version` 是技术前提，不是可选字段。
3. **人工验收闸门由 Morgan 按风险自行判定**（低风险五条规则：不动 MAEF 控制机制 / 不改协议-schema 必填结构 / 不引入新依赖或改锁文件 / 无不可逆外部动作 / 可回退且有还原点），任一不满足 ⇒ 需人工验收；**判定必须留痕**。此授权不放宽扩权限、改需求、超预算上限、风险例外、Git 写入、发布部署、插件注册、`~/.maef/panel-scope.json`。
4. **预算暂时值**：每任务 20 / 每 EB 20 / 每 RG 40 派发；派发次数是硬约束；以后可放开（调整须重新决定并留痕）。模型用量与墙钟分别计数。
5. **批次计划先以结构化文件＋digest 起步**（`docs/plans/batches/<rg_id>-<eb_id>.plan.md`，模板见第十一节 11.4），协议扩展留到验证成立之后。

**新登记风险 `R-FIX-37`（验收闸门可能由团队自己关闭）**：判定一旦宽松，批次末统一验收成为唯一兜底且常被推迟；「是否符合需求」在无需求映射与版本标识时不可判定。缓解＝五条规则机械可判 + 判定留痕并与成果一并交到人面前 + 批次末统一验收不得省略或由团队代替 + 需求映射与版本标识随成果交付 + 「需人工验收」的任务在人工验收前不得自动续作。**本轮未实现任何自动续做与判定逻辑，该风险尚未成为现实。**

**本轮实测边界**：真实带工具运行 0 轮、新开 run 0、产品/插件/测试/schema 改动 0、批准记录 0、风险例外 0、Git 写入 0、发布/部署/生产访问 0、插件注册 0、人工验收签署 0；run-06…run-12 尝试账本均已消费、未重跑。

### §72 现在轮到负责人的三件事（更新）

1. **T1（B1-S1-V）的范围变化书面批准** —— 它要改 `schemas/work-loop-report.schema.json` 与 `packages/maef-orchestrator/src/contracts.ts`（协议/schema 面，属既有禁写清单），须单独取得批准后才开新轮次（新标识/新端口/新尝试账本/新批准记录，绑定该轮 `package_digest` 与范围）。
2. **run-12 收口路径二选一（仍未表态）** —— 开 **run-13**（新标识/端口/账本/批准记录，让 Morgan 重新组织 Claire 的独立复核），或先批准宿主侧 `resume(action="continue")` 桥接（走**同一 `run_id`**，不重跑，需先批准 GAP-11-2）。run-12 的尝试账本已消费，**不得重跑**。
3. **映射表落点** —— 评审稿「建议批次」（人侧分组）与 RG/EB（框架对象）的映射，建议写进需求池 **F-01** 条目；此项不阻碍 T1 开工。

### §73 T1（B1-S1-V）正式合同已写出，待负责人批准（2026-11-19）

**合同文件**：`docs/plans/2026-11-19-B1-S1-V-contract.md`（**未开工**；批准前不得开新一轮、不得签发批准记录）。

**要点（接手者先读）**：

1. **字段**：`schema_version 0.2.0` 下 `artifacts[]` 为对象 `{kind,path,version,digest?}`（`kind=file` 建议带 `digest`），新增 `ac_refs[]`（≥1）、`test_evidence[]{command,exit_code,covers[]}`、`limitations[]`、`open_items[]`（三者数组必填、可为空）；`findings` 沿用。
2. **固定错误原文**：`the <role> did not answer with a report: $.<field> the required property is missing`（多字段以 `; ` 连接，按 `artifacts, ac_refs, test_evidence, limitations, open_items` 顺序）；0.1.0 报告的原文不变。必须写进测试断言。
3. **兼容性**：单 schema 文件 + `schema_version` 枚举 `["0.1.0","0.2.0"]` + `artifacts` 元素类型 `["string","object"]`；版本相关必填性由宿主侧代码强制（`contracts.ts` 的 `checkReport`）。**不得**拆成两个 schema 文件（验证器无 `oneOf`/`anyOf`/`if-then`，且 `work-loop-run.schema.json` 的 `$ref` 只能指向一个报告 schema）。
4. **连带面**：`schemas/work-loop-envelope.schema.json`（`$defs/report` + `schema_version` 0.4.0→0.5.0）、`packages/maef-orchestrator/src/protocol.ts`（`ENVELOPE_SCHEMA_VERSION` + 按交付版本注入 `output_contract.required_fields`）、`service.ts`（`contentOfReport` 透传结构化成果）、`packages/maef-cli/src/work-loop-commands.ts`（快照新字段）、4 个测试文件、2 个示例夹具、`scripts/validate-kit.py` ⇒ **写面 13 项**。
5. **禁区**：`packages/maef-adapter-opencode/**`、`plugins/maef-desktop-panel/src/{core-access.ts,main.ts}`、`packages/maef-gui/src/render-progress.ts`、`packages/maef-orchestrator/src/{store.ts,types.ts,index.ts}`、`packages/maef-gui/src/progress-view.ts`、`plugins/maef-desktop-panel/**`、`policies/coding-team.json`、`schemas/{work-loop-intent,work-loop-run,approval}.schema.json`、`.sop/**`、`docs/**`。**触碰禁区 ⇒ 停止并说明缺口**。
6. **资源**：命令 9 条（整串匹配）、网络 0、模型同源、凭据只走 `MINIMAX_API_KEY_GO`、派发预算 20、**墙钟建议 3 小时**（run-12 的 90 分钟不足以走完「拒收→暂停→人决定→继续」）、新端口、新标识、新尝试账本、新批准记录。
7. **验收方式**：按低风险五条规则判定 ⇒ 命中规则 ②（改协议/schema 必填结构）⇒ **需人工验收**；判定由 Morgan 按现场证据复核并留痕。判据 A1–A9 见合同第 6 节；证据要求见第 6.3 节。
8. **风险**：`R-FIX-38`（历史运行不可再校验）、`R-FIX-39`（角色收不到必填集合）、`R-FIX-40`（digest 复算误判）——**均为设计期登记，尚未成为现实**。

### §74 run-12 的 resume 路径核算结论（2026-11-19 07:56Z）

**结论：今天走不通。** 三条已核实事实：

1. **墙钟**：`work_loop_runs.deadline_at = 2026-11-19T08:19:05.019Z`（`started_at 06:49:05Z` + 90 分钟）。`service.resume` 的第一道检查是 `wallClockSpent(run)`（`service.ts:789`），超时即抛 `DEADLINE_EXCEEDED` ⇒ **过期后 run-12 永久不可 resume**；延长墙钟属于扩权，不做。
2. **没有产品入口**：CLI 只有 `maef work-loop start|status`；`resume` 只在服务层 `service.ts:612`（**GAP-11-2**）。需要宿主侧桥接脚本。
3. **桥接脚本不存在**：现有 runner 的 `executeRun` 是一次性建轮；resume 需**重挂**同一 `core-data`（会话所在）与同一 `work-loop.db`（账本所在），调 `resume`，再把控制信封投递给 Morgan 的会话并继续抽消息。按现行分工助手不写脚本代码；且剩余窗口内写完＋验证＋跑完一轮不具备可行性。

**如实记录的反面事实（不粉饰）**：run-12 的账本状态是 `state=paused`、`blocked_reason=invalid_report`、**4/20 派发已用**（`budget_consumed=3` + `reserved=1`）；三个角色会话在 `work_loop_sessions`/`work_loop_bindings` 里仍为 `ready`；Claire 那次派发 `dsp_b5798cddb8a54c2ba07c6843b64b6e81` 状态是 **`sent`**（消息已发、无合法报告），**不是** `unknown` ⇒ 按规则**不存在盲目重发**的问题。**挡路的是墙钟与接口缺口，不是证据本身。**

**替代方案（待负责人选）**：**A（建议）开 run-13** —— 新标识/端口/尝试账本/批准记录，任务＝让 Claire 对 run-12 已交付的 8 个文件做**独立复核**（成果已在盘上），Morgan 依据真实报告收口，**墙钟放宽到 3 小时**；**B** 放弃 run-12 收口、只留证据；**C** 授权写宿主侧 resume 桥接脚本（但桥接本身正是 `B1-S1-T` 要产品化的东西，现在写一遍、T 落地时还要再写产品版）。

**期望边界（避免事后夸大）**：负责人第 2 项希望「证明需求 1 个批次、任务切分多个批次」。今天框架里**没有**批次层、协议**没有**「计划/下一任务」动作（**GAP-11-1**），`B1-S1-U` 未实现 ⇒ 现在能诚实证明的上限是「**RG 由人批准、EB 的切分由 Morgan 决定并被记录、每个 EB 的任务各自独立成 run**」；**「下一批由 MAEF 自动起」必须先做完 V → T → U 才能证明**。

### §75 现在轮到负责人的三件事（更新）

1. **批准 T1 合同** `docs/plans/2026-11-19-B1-S1-V-contract.md`（重点：范围变化 13 个文件、9 条命令、墙钟 3 小时、派发预算 20、固定错误原文）。
2. **选 run-12 收口方案**：A（run-13，建议）／B（只留证据）／C（授权写桥接脚本）。
3. **（可选）确认墙钟 3 小时**是否作为本批默认值：现行为 90 分钟，run-12 即因「被要求人决定 + 剩余不足」而无法续跑。

### §76 负责人本轮决定已落档：批准 T1 合同、选 A、确认 3 小时（2026-11-19）

**负责人逐字答复**：「批准 T1 合同，A，确认」。三件事同时生效：

1. **T1 合同获书面批准**——`docs/plans/2026-11-19-B1-S1-V-contract.md`（B1-S1-V：F-02 最小可核验成果交接）。合同里的字段集合、单文件升级路线（`schema_version` 枚举 `["0.1.0","0.2.0"]`）、envelope 契约 0.4.0→0.5.0、宿主按交付版本注入 `output_contract.required_fields`、固定错误原文「the <role> did not answer with a report: $.<field> the required property is missing」**照合同执行**，不再另议。
2. **run-12 的收口方案选 A**＝**开 run-13 收口 run-12**（B「放弃收口只留证据」、C「授权写宿主侧 resume 桥接脚本」均未选）。run-12 本身**永久不可 resume**（墙钟过期 + GAP-11-2），见 §74。
3. **墙钟确认 3 小时**（10 800 000 ms），比 run-12 的 90 分钟宽；理由仍是 run-12 断在「拒收 → 暂停 → 等人决定 → 回到 MAEF」这条链上。

**账本与状态落档**：`.sop/tasks.json` 的 `B1-S1-V` 追加「合同已获批准、待开轮次」；`B1-S1-S` 追加「改走 run-13 收口」并改写 `next_action`；`.sop/docs/risk.md` 追加本轮风险节；本文件 §76 起。

### §77 run-13 的协议顺序被更正（新登记 `R-FIX-41`）

**新核实的协议事实**（`packages/maef-orchestrator/src/service.ts`）：

- `checkStage`（:1772）：**Guardian 在 Builder 有交付之前不可被派发**，否则 `stage_violation` 暂停。原文：`the Guardian may not be sent to before the Builder delivered something`。
- `checkClosure`（:1806）：收口要求 Builder 最近报告 `outcome=delivered`、Guardian 最近报告 `outcome=approved`，**且 Guardian 那次复核的 `prior_reports` 必须含 Builder 那份报告**，否则 `summarize` 被判 `closure_incomplete`。
- `findStaleReports`（:1949）：别的 run 的报告 id 被拒（`the decision names the report <id> of another run`）⇒ run-12 的 Leo 报告**不能**顶替本轮前置报告。
- `requiredReports`（:1859）＋ `checkIntent`（`contracts.ts:120`）：后续每次 `dispatch` 的 `prior_reports` 必须点名各角色最新报告 id（`the decision does not name the report <id> that the host asked for`）。

**⇒ 原任务书「本轮第一次就派 Claire」是错的**（会 `stage_violation` 暂停并浪费整轮）。已改为：**Leo 交付自证（不改产品代码，只核对 9 个文件 ＋ 实跑 11 条命令 ＋ 留证）→ Claire 复核这次交付（`prior_reports` 点名 Leo 的报告 id）→ Morgan `summarize`**。任务书第六节写明了原文与行号，第四节新增 Leo 的自证清单，第八节新增 Leo 的报告骨架。

**新登记 `R-FIX-41`**：协议把「复核」硬绑在**同一 run 内的 Builder 交付**上，而收口轮天然没有本轮的 Builder 交付 ⇒ 协议里缺「对本 run 之外的既有交付做复核」这个动作（与 **GAP-11-4** 同源）。缓解＝本轮由任务书把顺序写成协议事实；在 V→T→U 实现之前，每一轮收口都要靠任务书绕开这条闸门。

### §78 run-13 轮次包已备齐并冻结（交给编码执行者）

| 材料 | 路径 |
|---|---|
| 配置 | `build/three-role-live/run-13/config/work-loop.config.json` |
| 实例配置 | `build/three-role-live/run-13/instance-config/opencode.json` |
| 任务书 | `build/three-role-live/run-13/tasks/task-input.md`（9 198 字符 ≤ 20 000） |
| 计划 | `build/three-role-live/run-13/plan/run-13-execution-plan.md` |
| 批准记录 | `docs/approvals/2026-11-19-run-13-owner-approval.json` |

**`package_digest = a68931a68f1de190aa127527897745939652d8cb533b5e59d3beeee48a14d418`**（算法与 run-12 相同：四个材料的 sha256 按 `config/…` `instance-config/…` `tasks/…` `plan/…` 顺序拼行后取 SHA-256）。**这四份材料是冻结的**：改动其中任何一个都会使批准记录失效，必须重跑 `--mode plan` 并重取批准记录。

**绑定事实**：端口 **52280**（实例）/ **52380**（Core）；预算 **20** 派发；墙钟 **10 800 000 ms**；请求超时 600 000 ms；命令 **11 条**（与 run-12 相同）；网络 **0**；模型 `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed`；凭据只走 `MINIMAX_API_KEY_GO`；写面＝**仅 `build/three-role-live/run-13/evidence/**`**（三个角色相同）；只读面＝run-12 的只读清单 − run-11 计划文件 ＋ `build/three-role-live/run-12/**` ＋ `build/three-role-live/run-13/**`（三个角色相同）；命令＝orchestrator 无、builder/guardian 各 11 条；风险例外 `R-FIX-01`/`R-FIX-08` ＋ 依赖例外 `R-FIX-04`。

**给编码执行者（OpenCode）的工作面**：允许改动 `scripts/three-role-run-13/**`（新 harness）＋ `build/three-role-live/run-13/evidence/**`（运行期证据）；**不得**改本轮四份材料、不得改任何产品代码（`packages/**`、`plugins/**`、`schemas/**`）、不得改 `.sop/**` 与 `docs/**`、不得 Git 写入。harness 的必备能力见计划第六节，其中 **`--mode resume` 是本轮新增且必需**（同一 run_id、同一尝试账本、不重跑、把负责人的原话送回 Morgan）——run-12 之所以只能作废，正是因为这一条当时不存在。

**宿主侧独立复核清单（跑完必做）**：mtime 基线核对改动文件恰在写面内（应只有 `build/three-role-live/run-13/evidence/**`）、禁区未动、`AGENTS.md` 逐字复原、端口 52280/52380 释放、11 条命令独立复跑退出码全 0、Claire 的报告为合法 JSON 且含真实退出码、Morgan 的 `summarize` 收口、Morgan 的切分理由落到 `docs/plans/batches/RG-1-EB-01.plan.md`（**不得由宿主代写理由**）。

### §79 现在轮到负责人的三件事（更新）

1. **暂无必须立刻决定的事**：T1 合同已批准、run-13 的方案与墙钟已定、run-13 的材料与批准记录已备齐。下一步由**编码执行者**写 harness 并开跑 run-13，宿主侧独立复核。
2. **run-13 跑完后需要负责人做的**：①**人工验收**（B1-S1-S 的 AC-025）；②**真实 Desktop 目视**（`R-FIX-29` 仍未闭合，本轮与此前各轮都只做了产物与测试层面的核对）。
3. **仍未获批的范围变化**：`B1-S1-R`（`packages/maef-adapter-opencode/**` 放开命令面）——仍需负责人书面批准；本轮未触碰。

### §80 run-13 的宿主侧 harness 已交付并经宿主侧独立复核（2026-11-19）

**交付物**（编码执行者产出，全部在允许面内）：`scripts/three-role-run-13/run-13.mjs`（115 行）、`scripts/three-role-run-13/lib/contract-13.mjs`（396 行）、`scripts/three-role-run-13/lib/run-13-runner.mjs`（2 312 行）。能力：`--mode plan|run|resume`、`RUN13-*` 安全码、一次性尝试账本、端口/目录归属/写面/指令文件 hold-restore/秘密洗白门禁、证据导出。写面产物只有一份：`build/three-role-live/run-13/evidence/run-13-credential-refusal.json`。

**宿主侧独立复核**（`docs/reviews/MAEF-run-13-harness-independent-review.md`；**不采信执行者自己的结论**，关键结论全部由本方独立重跑或直接读源码得到）：

```
--mode plan  → EXIT=0  ok=true  problems=[]
  package_digest=a68931a68f1de190aa127527897745939652d8cb533b5e59d3beeee48a14d418（与批准记录逐字相等）
  scope_facts: instance_port=52280 core_port=52380 budget=20 wall_clock_ms=10800000 request_timeout_ms=600000
               files=37 commands=11 write_files=["build/three-role-live/run-13/evidence/**"]
--mode run   → EXIT=3  refused=true
  reason="the approved credential is not in the environment; no other route is tried (RUN13-CFG-003)"
  steps: verify_package ok → read_approval ok → verify_installation ok → read_credential FAIL
  尝试账本未被消费（批准临时根本身未创建）
```

**改动面核对**：产品代码 **零改动**（`packages/**`、`plugins/**`、`schemas/**` 今日 mtime 最新为 15:10，早于本轮）；冻结四份材料 **逐字未动**（重算摘要相等）；**无 Git 写入**；禁区未动；只读 `MINIMAX_API_KEY_GO`，**未**读 `MINIMAX_API_KEY`。

**执行者主动披露的两处偏离 —— 宿主侧判定为可接受（且互相耦合）**：

1. **凭据闸门前置于账本预留**（比 run-12 更严）：缺凭据时不写账本，不消耗本轮唯一一次尝试，人补齐环境变量后可重跑。理由：闸门在任何状态被创建之前就停了；重放保护仍由「真实运行前预留账本」＋「执行证据存在即拒」共同承担。
2. **证据目录归属检查对 run-13 收窄**（run-12 是「目录非空即拒」，run-13 只拦 `run-13-execution-*` 族）：**这是 1 所必需**——1 会先落一份拒绝记录，在 run-12 的规则下这份记录本身会永久堵死本轮。收窄后不变式仍成立：真实运行过一次 ⇒ 账本已消费 ＋ `run-13-execution-*.json` 在场 ⇒ 两种路径都拒绝第二次运行。

**另确认**：`--mode resume` **必须读到已存在的账本**才允许（`resume_ledger_missing`），即 resume 永远跟在一次真实运行之后，且不二次预留账本。

### §81 新登记 `R-FIX-42`：run ↔ resume 之间改账本 ⇒ resume 被拒（运行期冻结规则立即生效）

**已核实的机制**：`.sop/tasks.json`（取本 run 的 taskRef 那张卡）与 `.sop/docs/constitution.md` 是 `policies/coding-team.json` 的 **project_rules**，在 run 建立时被摘要进角色视图（`roleViewRecords`）。`service.viewMismatch`（`packages/maef-orchestrator/src/service.ts`）在**每次处理 intent** 时比对。同一进程内视图被缓存 ⇒ **运行途中**改账本不会当场被发现；**但 resume 是新进程**，会重新从磁盘读取并与 run 绑定的摘要比对 ⇒ **run 与 resume 之间若改了账本或宪法，resume 被拒**（原文 `the view of the <role> of the run <id> changed since the run was bound to it`）。

**表现**：这正好与宿主的习惯冲突——宿主在 run 暂停后最想做的第一件事，就是把这一轮的结果写进账本，而那一步会让「把人的话送回运行」的能力当场失效；失败原因藏在协议深处，容易被误判为「resume 功能没实现」。

**缓解（本轮立即生效的运行期规则）**：**run-13 活着（从开跑到 resume 完成或本轮终止）之间，宿主不得改 `.sop/tasks.json` 与 `.sop/docs/constitution.md`；所有账本更新推迟到 resume 窗口关闭之后。** 根因是协议缺口（与 **GAP-11-2**／**GAP-11-7** 同源），应由 `B1-S1-T`（人的决定入口）与 `B1-S1-U`（批次续做）一并解决；在那之前，每一轮「跑 → 停 → 等人决定 → resume」都要遵守这条冻结规则。

### §82 现在轮到负责人的事（更新）

1. **唯一的阻塞点：提供 `MINIMAX_API_KEY_GO`**（只经环境变量；助手不去别处找凭据）。补齐后由编码执行者执行：

   ```
   node scripts/three-role-run-13/run-13.mjs --mode run --approval docs/approvals/2026-11-19-run-13-owner-approval.json
   ```

   （墙钟 3 小时，端口 52280/52380；批准有效期至 `2026-11-20T08:56:35Z`，过期需重新批准。）

2. **run-13 活着期间不要改 `.sop/tasks.json` 与 `.sop/docs/constitution.md`**（`R-FIX-42`）。若运行暂停需要负责人的决定，用 `--mode resume --note "<负责人原话>"` 送回 Morgan（同一 run_id、同一尝试账本、不重跑）；**resume 的端到端路径必须在真实运行里被验证一次**（此前只在 run-12 的副本上离线验证过，且在副本上观察到 `baseline_version_mismatch` 触发、原因未确认）。

3. **两件待定夺的事（不阻碍 run-13 开跑）**：①`scripts/three-role-run-*/**` 这类宿主侧代码是否接受「一次性产品化」路线（并入 `B1-S1-T`，属范围变化，需书面批准）；②run-13 之后 harness 由外部编码执行者写，还是允许 MAEF 自举写面（需先定义「自举写面 ＋ 独立复核」的最小规则）。

4. **仍未获批的范围变化**：`B1-S1-R`（`packages/maef-adapter-opencode/**` 放开命令面）——仍需书面批准；本轮未触碰。

### §83 负责人的两个决定已落档：宿主侧代码一次性产品化 ＋ 允许 MAEF 自行编写（2026-11-19）

**逐字答复**：「第2个问题：①一次性产品化 ②允许MAEF自行编写」。

**① 一次性产品化**——run-02…run-13 手写复制了十二份宿主侧 harness，每轮人肉对齐契约常量、门禁、`--mode plan|run|resume`、安全码、摘要算法与证据命名族（run-13 又新增 `--mode resume`，成本当场再涨）。决定：**产品化一次、长期复用**；此后新开一轮＝新 run spec ＋ 新批准记录 ＋ 新端口/账本，**不再写新代码**。并入 `B1-S1-T`，构成对它的**范围变化批准**。目标形态：新包 `packages/maef-runner`（`round-spec`/`digest`/`approval`/`plan`/`run`/`resume` ＋ 从 `scripts/three-role-run-02/lib/*.mjs` 提升的门禁原语）、新契约 `schemas/round-spec.schema.json`、CLI `maef work-loop plan|run|resume`（**resume 进 CLI ＝ 人的决定入口，闭合 GAP-11-2**）、`scripts/validate-kit.py` 增一条 schema。迁移：旧 `scripts/three-role-run-NN/**` 冻结不动，**run-14 起改走产品化路径**。

**② 允许 MAEF 自行编写**——MAEF 可以在某一轮里写下一轮的宿主侧代码（自举写面）。

**口径变化**：旧口径「MAEF 不能改写守着自己那道门的东西」⇒ 新口径「**MAEF 可以写门，但不能批准门，也不能在被自己写的那一轮里使用它**」。独立性的来源从「换个人写」改成「**角色分离 ＋ 人的验收**」。

**自举写面的最小规则（七条）**：R1 写面必须显式（越界由运行器机械拒绝）；**R2 不自我生效**（第 N 轮写出的产物**只能从第 N+1 轮起生效**，第 N 轮的门仍是上一轮已验收的运行器）；R3 角色内分离（Leo 写 → Claire 复核 → Morgan 收口）；**R4 控制机制 ⇒ 必须人工验收**（运行器/门禁/协议/schema 永不判定为低风险，由负责人签署，Morgan 与助手均不得代签）；R5 不得扩权（只能收紧，放宽＝范围变化＝单独一轮书面批准）；R6 机械复核不可省（摘要绑定 / 写面越界 0 / 门禁存在性 / 秘密不落盘）；R7 既有禁令一条不解除。

**残余风险（草案 `R-FIX-43`，待 run-13 收口后登记进 `.sop/docs/risk.md`）**：门禁的 bug 现在可以由被检查者自己写的门产生 ⇒ 一次越界可能长得像合法通道；R2/R4/R5/R6 是缓解但**不能消除**。另：Claire 的复核是**角色分离**，不是「不同的人」，同源模型仍可能同向偏差 ⇒ **不能替代 R4 的人工验收**。

**材料**：设计 `docs/plans/2026-11-19-harness-productization-and-self-write.md`；批准记录 `docs/approvals/2026-11-19-owner-harness-productization-approval.json`（**非自签**）。

**顺序建议（可推翻）**：①run-13 正在跑，不干预；②`B1-S1-T` 第一轮由外部编码执行者交付 ＋ 独立复核；③**自举写面的第一次演练放在 T 之后**，落在低风险产物上（某轮的 spec/材料包生成器），**不直接写运行器核心**——自举需要「已产品化、已验收」的运行器当那一轮的门；反过来（第一次自举就写运行器）需要单独书面确认。

**账本落档被推迟**：`B1-S1-T` 卡片的范围变化与 `R-FIX-43` 的登记**推迟到 run-13 收口之后**——**`R-FIX-42`**：run-13 活着期间不得改 `.sop/tasks.json` 与 `.sop/docs/constitution.md`，因此本轮**只写 `docs/` 侧**。

### §84 run-13 已开跑（2026-11-19）

**凭据核实**：环境变量 `MINIMAX_API_KEY_GO` 挂在**用户级作用域**（当前 OpenCode 服务进程早于它启动，故未继承），助手按**唯一获批的凭据路线**把它注入启动进程，不落盘、不打印值。体检：长度 125、无空白、纯 ASCII，sha256 与会话在用的 `MINIMAX_API_KEY` 逐字相同（只比摘要）。子进程卫生：`buildRunEnv` 只放行系统白名单并丢弃 credential 形状的键 ⇒ **未获批的 `MINIMAX_API_KEY` 到不了子进程**；实例配置读 `{env:MINIMAX_API_KEY_GO}`。

**开跑前机械核对**：`--mode plan` 退出码 **0**、`problems` 空、`package_digest=a68931a68f1de190aa127527897745939652d8cb533b5e59d3beeee48a14d418`（与批准记录相等）；端口 52280/52380 空闲；尝试账本未消费（临时根不存在）；批准有效期至 `2026-11-20T08:56:35Z`，未过期。

**已执行**：`node scripts/three-role-run-13/run-13.mjs --mode run --approval docs/approvals/2026-11-19-run-13-owner-approval.json`（后台，墙钟上限 3 小时）。**真实运行从未跑过**，这是第一跑：准备与门禁都对，但真实三角色回合的行为仍属未知；万一中途失败，这一次尝试即消耗，run-13 作废并另开 run-14（新标识/端口/账本/批准记录）。

### §85 run-13 收口判定：协议层成功、宿主层失败（2026-11-19）

**运行事实**：run_id `run_4506ebae68454fffa810d9e930a86005`，task_ref `B1-S1-S`，2026-11-19T09:24:07.938Z 起、约 13 分钟结束（末条事件 09:36:50.686Z）。账本 `build/three-role-live/run-13/run/work-loop.db`：`state=completed`、`budget_consumed=5/20`、`deadline_at=12:24:07.938Z`、pauses 0、reports 2、dispatches 5、intents 3、events 1292；末条事件 `run.completed`，detail 原文「the Builder delivered and the Guardian approved」。

**协议层成功**：Morgan → Leo（交付自证 `rpt_c0663f054d0d41c6b3c6f757654e878e`，outcome=delivered）→ Morgan → Claire（`rpt_ab261cd3e942ba8abaa1fa5e7cdd1e`，outcome=approved，`prior_reports` 点名 Leo 那份）→ Morgan `summarize`。三条闸门逐条对上：`checkStage`(:1772)、`checkClosure`(:1806)、`findStaleReports`(:1949)。**run-12 的 `invalid_report` 遗留已闭合。**

**宿主层失败**：harness 收尾抛**未捕获异常**——CLI 退出码 1、stdout **0 字节**、stderr 逐字「the runner failed: RUN02-INT-001: the run stopped in the step the command line of the run」；**未写出 `run-13-execution-*.json`、未导出 dumps**。⇒ **不能按 harness 自身的 verdict 判成功**（不存在），改由宿主侧独立判定。**根因不可复原**：`safeReason`（`run-02-runner.mjs:115`）只在 `details.safe===true` 时保留原始 message，否则换成固定句；CLI 兜底又用同一个 `safeReason` ⇒ 类型/消息/堆栈全丢。宿主侧已把收尾路径整段重放（真实 db ＋ 同构真实负载 ＋ 125 字符假密钥）⇒ **全部通过**（7 个 dump 均写出）⇒ 属状态相关失败。异常区间已收窄到 `finally` 尾部两处未保护的 `await waitPortReleased`（`run-13-runner.mjs:1584`、`:1592`）或收尾段 `:1619–1740`；代码里客观存在的未保护抛出点：`openLedger` 回退分支（`:865`）、`exportDumps`（`:1719`）、两次 `waitPortReleased`。

**角色行为合规（宿主侧 mtime 基线取证，不采信自述）**：越界 **0**；禁区未动；9 个复核对象未被改动（mtime 全部在 11/19 14:52–14:57）；`AGENTS.md` 逐字复原（sha256 `51080ea9198b12b9…` ＝ hold 时的 digest）；端口 52280/52380 已释放；尝试账本已消费。**更正一条此前的错误假设**：「运行器复原 `AGENTS.md` 必然被算成越界」**是错的**——`copyFileSync` 在 Windows 上保留源文件 mtime（实测副本 mtime 仍是 11/17 20:21:28），故它不进 `outside`。**写面归属三方分离**：运行窗口内被改动的仓库文件只有 6 个，**全部是宿主助手并发写的**（`docs/` 四个 ＋ `.sop/sync.json`/`.sop/state.json`）＋ 1 个 SQLite 边车文件 ⇒ **harness 缺陷、宿主并发写入、角色越界三者必须分开记账**。

**Morgan 的切分理由**在 `evidence/morgan-plan-run-13.md` 第四节（按交付物与授权面切 EB-01/EB-02），**未落** `docs/plans/batches/RG-1-EB-01.plan.md`——因它本轮写面只有 `evidence/**`；**宿主不代写理由**，记录偏差并列入 `B1-S1-T` 待办。

**产物**：宿主侧收口复核全文 `docs/reviews/MAEF-run-13-host-side-closure-review.md`；收口时复现的 7 个 dump ＋ `README-closure.md`（**标注「收口时复现、非运行当时产物」**）落在 `build/three-role-live/run-13/evidence/`。

### §86 新登记五条风险与账本落档（2026-11-19）

**风险**（`.sop/docs/risk.md`，均未获例外绑定）：`R-FIX-43` 自举写面的残余风险（缓解不能消除；Claire 是角色分离不是「不同的人」，不能替代 R4 的人工验收）；`R-FIX-44` harness 收尾抛未捕获异常且根因被销毁 ⇒ 不可诊断、零证据文件；`R-FIX-45` 写面检查四个结构性缺陷（**删除不可见**、写面内恒不可见、只比 mtime、覆盖全仓库）；`R-FIX-46` run 活着期间 SOP `guard` 必报「同步记录已过期」（同步指纹覆盖全仓库）；`R-FIX-47` 宿主在 run 活着期间写仓库 ⇒ 污染写面判定（**立即生效的规则：run 活着期间宿主不得写仓库，含 `sop.py sync/check/audit/guard`**）。

**账本**（run-13 已收口，`R-FIX-42` 冻结期解除）：`B1-S1-S` 补记收口事实（状态仍 **blocked**：只剩负责人的 Desktop 目视确认 ＋ 更早轮次引入的 `boundary.test.ts` 断言失败）；`B1-S1-T` **范围变化落档**（产品化 ＋ 自举写面；**`implementation` 未扩**（仍 9 项）——`packages/maef-runner/**` 与 `schemas/round-spec.schema.json` **尚未创建**，而 `scripts/validate-kit.py` 第 132 行断言 `implementation`/`tests` 里声明的每个路径都必须存在 ⇒ **目标路径清单只登记在设计文档与卡片 checklist 中，开工创建文件之后再写进去**）；`B1-S1-V` 记「前置已解除、顺序待定」。

**产品化的必修项**（run-13 取证直接产出，写进 `B1-S1-T`）：①收尾路径每步有保护，**原始错误必须落进证据文件**，证据文件先于 dump 写出；②**写面检查重写**：以本轮写面为基准集合、删除可见、写面内可见、比摘要而非只比 mtime；③运行期「宿主不得写仓库」；④SOP 同步指纹排除运行期产物目录；⑤批次计划文件的落点修正（进角色写面或改落点）。

**待负责人定夺**：①**顺序**（已定 V→T→U；建议**先 T**：自举写面需要一个已产品化、已验收的运行器当那一轮的门，且自举的第一次演练落在低风险产物上而非运行器核心）；②设计文第七节四个未决点（包名 / spec 是否进 `schemas/` / `scripts/three-role-run-02/lib/*.mjs` 归属 / V 与 T 先后）；③是否扩命令白名单以做 B/C/D 的产物字节级审计，并让 `plugins/maef-desktop-panel/dist/` 进只读清单；④图例散文（`panel-view.ts:319-323`）是否也改人名；⑤负责人在真实 Desktop 的目视确认。

### §87 收口轮的机械约束与门禁恢复（2026-11-19）

**一次失败（如实记录）**：本轮把产品化的目标路径（`packages/maef-runner/**`、`schemas/round-spec.schema.json`、`packages/maef-runner/tests/round-spec.test.ts`）写进卡片 `B1-S1-T` 的 `implementation`/`tests` 之后，`python scripts/validate-kit.py` 退出码 **1**，原文「Declared preparation path missing: packages/maef-runner/src/round-spec.ts」。根因：`scripts/validate-kit.py` 第 132 行**断言这两个字段里声明的每个路径都必须存在**，而 `B1-S1-T` **未开工**、文件尚不存在。⇒ 已撤下那 **13** 条尚未存在的路径（目标清单改记在 `docs/plans/2026-11-19-harness-productization-and-self-write.md` 与卡片 checklist / status_note 中，**开工创建文件之后再写进 `implementation`/`tests`**），`implementation` 回到 9 项、`tests` 回到 4 项。

**门禁恢复（真实退出码）**：`validate-kit.py` **0**（13 schema / 13 正例 / 108 反例 / **27** 任务卡 / 17 必需 AC / 依赖无环；`runtime_tests`、`sop_L4` ＝ `NOT_RUN`，`human_approvals` ＝ `PENDING`）；`sop.py sync --stage L2` **0**、`check --stage L2` **0**、`audit --stage L2` **0**、`guard --stage L2` **0**。

**重绑**：因 `.sop/docs/risk.md` 本轮追加了 R-FIX-43…R-FIX-47 一节，design 复核的范围摘要变化 ⇒ `.sop/state.json` 的 `reviews.design.scope_sha256` 已按实测重绑为 `c44210b79042a62c0b4ec30817add8f3f10ce3de8428b9ea2eb9a9c4099609c7`（`reviews.design.sha256` 同步为本文件的实测摘要）。`constitution`（`370680e3…`）与 `requirements`（`2ad5a81d…`）两项范围摘要**未变**、**未**重绑；`acceptance` 与 `release` 两项复核仍为 **pending**，**未**代签任何验收、运行批准或风险例外。登记见 `.sop/reviews/design.md` 的「2026-11-19 范围变化登记：run-13 收口」一节及其两条补记。

### §88 负责人六项决定落档与产品化实现准备（2026-11-19 晚）

**决定**：负责人书面答复（逐字）「好的，我知道了，按你的建议来」——答复对象是助手用大白话列出的 6 件待定夺事项（每件附建议）。转录：`docs/approvals/2026-11-19-owner-decisions-round-order.json`（**非自签**）。**①顺序＝先 T → 后 V → 再 U**（原 V→T→U 被替换）；**②包名 `packages/maef-runner`、spec 进 `schemas/round-spec.schema.json`、验证器 schema 计数 13 → 14**；**③`scripts/three-role-run-02…13/**` 一份都不动**，门禁原语复制进新包、原件留档、新包不 import 旧脚本；**④不扩命令白名单与只读清单**（B/C/D 字节级审计单独开一轮）；**⑤面板图例「编排者」→「摩根」**（下一轮由编码执行者实施）；**⑥负责人在真实 Desktop 的目视确认仍未做**，助手不得代做、不得代签。

**实现准备材料**：`docs/plans/2026-11-19-owner-decisions-and-runner-build.md`——run spec 契约草案（字段表 ＋ 可直接落地的 JSON Schema 草案）、门禁语义等价性测试表 **E1–E8**、四项必修项的实现条目与负例、任务书骨架、验收判据（机械 R6 四项 ＋ 人工 R4 四项）。产品化设计文档已追加 **§9**（把第七节四个未决点结清）。

**账本**：`B1-S1-T` 补 3 条 checklist（决定落档 / 准备材料 / 开工前缺口）＋ 证据 2 项，状态仍 `planned`；`B1-S1-V` 记「顺延一轮、在 T 验收之后」；`B1-S1-S` 补 D4/D5/D6 三项决定，状态仍 `blocked`。

**开工前仍须负责人书面批准**：run-14 的轮次批准记录（绑定该轮 spec 的 `package_digest`、写面清单、风险例外、有效期）＋ 新标识 / 新端口（候选 52290、52390）/ 新尝试账本；若 run-14 一并做图例改动，需把 `plugins/maef-desktop-panel/src/panel-view.ts` 写进该轮 `write_files`。**本卡属控制机制 ⇒ 每次必须由负责人人工验收并签署（R4），Morgan 与助手均不得代签。**

### §89 实现任务书已出（T 的开工材料齐备）

**任务书**：`docs/tasks/MAEF-runner-productization.md`（九节：问题与两笔已付代价 ＋ 文件清单与三条硬约束 ＋ 契约要点 ＋ **E1–E8 等价表** ＋ **四项必修项**与负例 ＋ 三个命令 ＋ 验收判据 ＋ 不做什么 ＋ 开工前缺口）。配套：`docs/plans/2026-11-19-owner-decisions-and-runner-build.md`（run spec 的 JSON Schema 草案 ＋ 等价表 ＋ 任务书骨架 ＋ 验收判据）、`docs/approvals/2026-11-19-owner-decisions-round-order.json`（负责人六项决定，转录非自签）。

**现在的状态**：**材料齐备，只差负责人签 run-14 的轮次批准记录**（新标识 / 新端口 52290,52390 / 新尝试账本 / 绑定该轮 spec 的 `package_digest` / 写面清单 / 风险例外 / 有效期）。签完即可由编码执行者按任务书实施；产物属控制机制 ⇒ **必须负责人人工验收并签署（R4）**。

### §90 实现已派出（T 的第一段：核心包）

**派工**：按 AGENTS.md 的规矩（OpenCode 为编码执行者；本助手为需求/规格/证据协作方，**不写实现代码**），实现交给**新建的 OpenCode 编码执行者会话**（`ses_e0c97371bffe3sMtoOj4TrUUgL`）。交接单 `docs/handoffs/MAEF-runner-productization-execution-handoff.md`。

**分段**：第一段＝**核心包**（`packages/maef-runner/**` ＋ `schemas/round-spec.schema.json` ＋ `examples/round-spec.json` ＋ `scripts/validate-kit.py` 计数 13 → 14）；第二段＝**CLI 三命令**（`maef work-loop plan|run|resume`，闭合 GAP-11-2），待核心包交付后按其**实际导出签名**再派。

**随工下达的硬边界**：旧 `scripts/three-role-run-02…13/**` 一字不动（D3）；新包**不得 import** 旧脚本；`.sop/tasks.json` 只有本侧写；不改依赖与锁文件；不做 Git 写入；不注册桌面插件；不代签人工验收；**未跑出真实输出前不得写「已通过」**。

**实测**：run-14 候选端口 **52290 / 52390 均空闲**。
