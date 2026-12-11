# MAEF 最小三角色工作流（替身实现）交付结果

日期：2026-11-16（Asia/Shanghai）。执行者：OpenCode（唯一代码写入者）。范围依据：`docs/tasks/MAEF-work-loop-fake-implementation.md`（负责人转交的实施合同）。
基点：HEAD `ea65e43` + 当时全部未提交文件；本轮未提交、未 push、未发布、未部署、未访问生产。

> **2026-11-16 更正（保留历史原文，不删除）**
>
> 本文件是**首轮替身实现的交付记录**，按当时的实测写成，其中一条结论被后续评审判定为过强，现予更正：
>
> - **过强结论（原文位置：§2 末条、§3 表第 3 行「已受理但响应丢失」）**：原文把「已受理并产生副作用、只是响应丢失」列为已覆盖证据。该结论**当时没有被证明**——首轮替身的 `FakeWorkLoopPort.sendMode=throw` 在 88 行先抛异常，既没有创建输入也没有模拟任何副作用，因此它只能证明「发送前失败 ⇒ unknown ⇒ 不重发」，**不能**证明「已受理后 ACK 丢失 ⇒ 不重发」。
> - **更正后的口径**：该场景在修复包 1 中由**忠实模式** `accept_lost_ack`（已受理、输入 K 与副作用计数已保存、ACK 丢失）实现，并由 `packages/maef-orchestrator/tests/recovery.test.ts` 的「ends as unknown when the answer of the session was lost after the acceptance」断言（`accepted === 1`、`sideEffects === 1`、派发状态 `unknown`、事件原因 `send_failed`）。
> - 同批更正：原文 §2 末条描述的 `retry`（新派发、新消息键，先关闭旧派发为 failed）与 §3 表第 7 行描述的 `retry` 恢复路径，已被修复包 1 按 `docs/tasks/MAEF-work-loop-repair-1.md` §E 取消（未知结果只核对、不换键重发；`retry` 被拒绝）。
> - 详细逐项映射见 `docs/reviews/MAEF-work-loop-repair-1-result.md`；缺陷来源见 `docs/reviews/MAEF-work-loop-fake-review.md`。
>
> 以下正文保持首轮交付时的原始表述，未作删改。

## 0. 一句话结论（先读这一段）

本轮交付的是**一个可以在一次 `start` 输入后跑完「单任务 → 三角色 → 持久化 → 可恢复」的宿主实现**，其中所有角色输出都来自**确定性的替身脚本**。

- 替身通过 **≠** 真实多 Agent 协作能力通过 **≠** B1-S1 验收完成。
- 本轮**没有**创建任何原生 Session、没有启动原生运行时实例、没有发起任何模型/Provider 请求、没有盘点用户会话、没有注册 Desktop 插件、没有写 `~/.maef/panel-scope.json`。
- B1-S1 仍为 `blocked`，`release.required_task_ids` 未扩大，本轮没有伪造任何人类验收/发布批准。

## 1. 交付物清单

| 类别 | 文件 |
|---|---|
| 新包 | `packages/maef-orchestrator/`（`src/{errors,types,port,policy,schema,contracts,protocol,attribution,store,service,index,demo}.ts` + `src/fakes/{fake-port,scripts}.ts`） |
| 包内测试 | `packages/maef-orchestrator/tests/{workflow,contract,policy,store,attribution,recovery}.test.ts`（78 项） |
| 集成测试 | `tests/integration/work-loop-fake.test.ts`（4 项）、`tests/integration/work-loop-concurrency.test.ts`（5 项） |
| 跨进程夹具 | `tests/fixtures/work-loop-host.ts`（文件后端替身端口：`hold` / `try-start` / `takeover` / `stale-write`） |
| 契约（唯一权威） | `schemas/work-loop-intent.schema.json`、`schemas/work-loop-report.schema.json`、`schemas/work-loop-run.schema.json` |
| 正例 | `examples/work-loop-{intent,report,run}.json` |
| P2 修复 1（S2） | `packages/maef-gui/src/discovery.ts`（`parsePanelScope` 整份验证）+ `packages/maef-gui/tests/discovery.test.ts`（9 项） |
| P2 修复 2（S1） | `plugins/maef-desktop-panel/src/core-access.ts`（`withDeadline` 有界期限，覆盖响应头与响应体）+ `plugins/maef-desktop-panel/tests/native-deadline.test.ts`（4 项） |
| 工作区/门禁注册 | `package.json`、`pnpm-lock.yaml`（新增 importer）、`tsconfig.build.json`、`vitest.config.ts`（别名 `@maef/orchestrator`）、`eslint.config.js`（`no-unused-vars` 忽略 `_` 前缀） |
| 契约校验脚本 | `scripts/validate-kit.py`（已知 schema 8→11，负例 42→65，未删除任何既有检查） |

新包依赖只有两个：`@maef/core: workspace:*`（直接复用其 `CoreInstanceLock`）与 `better-sqlite3: 12.11.1`。**没有升级任何已有第三方版本，没有引入新的第三方依赖。**

## 2. 设计要点（与 SOP `design.md` 本轮补充一致）

- **端口**：新包自带窄接口 `WorkLoopPort`（`send` / `findInput` / 分页读消息 / `executionState`），**没有扩展 `SessionAdapter`**，没有新增任何可调用的原生消息通路。原生适配留待后续单独授权。
- **宿主只写三种信封**（`contract` / `control` / `report 引用` / `assignment`）：宿主永远不自己撰写复核或返工任务文本，下一次派发必须来自 Orchestrator 的结构化决策。
- **单一权威运行库**：宿主显式传入受控私有目录下的 `work-loop.db`（better-sqlite3）+ `work-loop.lock`。本轮只在合成临时目录创建，**不触碰 `~/.maef`，不改现有 Core DB**；`.sop/evidence/` 只放脱敏导出与测试证据，`run.json` 只是导出物，不是并行账本。
- **排他性用数据库约束而非内存锁**：部分唯一索引保证「一个项目一个活动运行」「一个 Session 一个未完成派发」，`work_loop_sessions` 主键保证「一个 Session 一个 owner」——跨 run-id、跨进程都成立。
- **纪元栅栏（epoch fencing）**：`work_loop_meta.owner_epoch` 记录执行代次，每次写入断言所有权；陈旧代次写入返回 `STALE_EPOCH`。派发行保存 `owner_epoch`，因此被接管后的「已准备但未发送」派发变成 unknown，**不会产生第二次 send**。
- **生命周期排他复用 `CoreInstanceLock`**（直接调用，未复制实现），先取得权威库写入所有权，再读恢复状态。
- **预算按派发次数计量**（含 Orchestrator 本身；被拒绝或结果未知的发送做保守预留）。完成时预留转消耗；结果未知或被拒时**已花的钱不退还**。
- **未知结果的收敛只读不写**：对账只读，不新建消息键、不重发；只有完整且可归属的输出才收敛。显式恢复分两种：`abandon`（关闭并交回 Orchestrator）与 `retry`（新派发、新消息键，且必须先把旧派发关闭为 failed）。〔**2026-11-16 更正**：本条 `retry` 语义已由修复包 1 取消，见文首更正块〕
- **契约校验**：包内自写最小 JSON-Schema 子集校验器（`src/schema.ts`），遇到不支持的关键字直接抛错，支持跨文件 `$ref`，**不引入新依赖**；根 `schemas/` 是唯一权威。

## 3. 八个验收证据项 → 实际测试映射

| # | 合同 §8 要求 | 本轮实际覆盖 | 关键测试 |
|---|---|---|---|
| 1 | 一次 `start` 跑完无返工与一次返工；每个下一派发都能追溯到 Orchestrator 意图；直接通过的 Guardian 不被迫编造缺陷 | 完成。direct_pass = 5 次派发，one_rework = 9 次派发；每次派发都带上一条 intent 引用 | `tests/workflow.test.ts`（runs one task from one start without rework / with one simulated defect and one rework / ties every dispatch to the intent of the Orchestrator）、`tests/integration/work-loop-fake.test.ts` |
| 2 | 非法意图、越界、错角色、伪造 Guardian、伪造人类批准、过期报告被拒，且端口调用计数不增加 | 完成。非法决策、越界路径、代签人类的决策、代签他人角色的报告、被拒后不再发送，均断言端口调用计数不变 | `tests/workflow.test.ts`（refuses a decision that signs for a human and does not send again / asks for a path outside the granted scope / refuses a report that speaks for another role）、`tests/contract.test.ts`（拒绝未知字段、目标为 Orchestrator、引用不存在的报告、run/task 不匹配、拒绝缺字段的 pause） |
| 3 | 消息键发送前落盘；「已受理但响应丢失 / ACK 不符 / 本地落盘失败」后恢复时没有第二次 send；查不到保持未知 | 完成。消息键与正文在 `prepareDispatch` 的同一提交里落盘，之后才调用端口；ACK 不符→unknown 且不重发；端口无该输入→仍 unknown | `tests/store.test.ts`（writes the body and the key of a dispatch before the host sends it / refuses a second dispatch with the same message key）、`tests/recovery.test.ts`（ends as unknown and is not sent again / ends as unknown when the answer does not match the key / ends as unknown when the session does not show the input / does not send a dispatch of the old owner again）〔**2026-11-16 更正**：本行的「已受理但响应丢失」当时并未被证明，见文首更正块〕 |
| 4 | 分页缺失、乱序/旧输出、插入其他输入、tool-calls/未完成/错误终态、仅 idle 都不误报完成；至少一例正文成功解析为合法 Orchestrator 决策 | 完成。归属算法对上述每一种都判为 waiting/unknown/blocked，不猜测；正文带围栏的合法决策可解析 | `tests/attribution.test.ts`（12 项：旧输出、插入输入、他人角色、错误终止、只有 tool-calls、未完成流、无输出、不说结束方式、长答案读满全部分页）+ `tests/contract.test.ts`（reads the object out of a body with a fence around it） |
| 5 | 两个不同 run/不同进程争同一项目或 Session，只一个活动写者/派发；进程被杀后新 owner 恢复，旧代次写入被拒；不能只测同对象 Promise 并发 | 完成。集成测试用**真实子进程**（`tests/fixtures/work-loop-host.ts`）验证：第二个进程拿不到所有权、一个项目跨进程只一个活动运行、旧 owner 的派发不被再次发送、陈旧纪次写入被拒 | `tests/integration/work-loop-concurrency.test.ts`（lets one owner write and refuses the second one / keeps one active run per project across processes / does not send the dispatch of a dead owner again / refuses a write of an owner whose epoch is not the epoch of the file）+ `tests/store.test.ts`（holds one owner per session / holds one open dispatch per session / refuses a write of an owner that is not the owner anymore） |
| 6 | 事务中断/进程崩溃后读到完整一致的状态；预算与意图不丢；先锁后恢复；不覆盖原用户工程文件 | 完成。预算预留跨重启保留（不重置）、完成时才转消耗；跨进程夹具验证接管后旧派发不重发；运行库与导出只写宿主给的目录，不覆盖用户工程文件 | `tests/recovery.test.ts`（does not reset the budget / converges when the answer can still be tied to the dispatch）、`tests/store.test.ts`（moves the reservation into the consumed amount / keeps the money spent when the outcome is unknown）、`tests/integration/work-loop-fake.test.ts`（never writes outside the directory the host gave it） |
| 7 | 暂停记录含已知状态、未知副作用、下一步、证据与当前输入/文件版本引用；重启查询同一运行，显式恢复后继续；无外部证据不相信模型自述 | 完成。pause 记录持久化在运行库；重启后 `status` 读回同一次运行；`abandon` / `retry` 两条显式恢复路径都有测试；`retry` 必须先关闭旧派发 | `tests/workflow.test.ts`（pauses when the Orchestrator asks for a human）、`tests/recovery.test.ts`（closes an unknown dispatch and asks the Orchestrator again / tries the dispatch again with a new key / refuses a resume of a dispatch that is not unknown）、`tests/contract.test.ts`（refuses a pause without what a human needs to decide）〔**2026-11-16 更正**：本行描述的 `retry` 恢复路径已由修复包 1 取消并替换为 `abandon`（保持 unknown + 暂停）与 `continue`（受控继续）〕
| 8 | 原有 160 项回归通过；新增数量据实报告；typecheck/build/lint/test/security/integration、插件 typecheck/build、kit 记录真实结果；NOT_RUN 不改 PASS；新 schema 有正反例，旧负例不削弱 | 完成（见 §4）。新增 100 项（包内 78 + 集成 9 + GUI 9 + 插件 4），总数 260 项 / 27 文件；validate-kit 11 schema / 11 正例 / 65 负例 | `npx vitest run`、`npx tsc -b tsconfig.build.json --force`、`npx eslint packages tests --max-warnings 0`、`node scripts/security-gate.mjs`、`python scripts/validate-kit.py`、插件 typecheck/build/test |

## 4. 命令与真实退出码（本轮实测）

| 命令 | 结果 | 退出码 |
|---|---|---|
| `npx vitest run` | 27 个测试文件 / 260 项全部通过（原有 160 项 + 本轮新增 100 项） | 0 |
| `npx tsc -b tsconfig.build.json --force` | 成功（含新包） | 0 |
| `npx eslint packages tests --max-warnings 0` | 无告警 | 0 |
| `node scripts/security-gate.mjs` | dependency audit passed；no obvious secret findings | 0 |
| `python scripts/validate-kit.py` | `schemas_meta_valid=11, positive_fixtures=11, negative_mutations_rejected=65`，`runtime_tests=NOT_RUN`、`sop_L4=NOT_RUN`、`human_approvals=PENDING` | 0 |
| 插件 typecheck / build / test（`plugins/maef-desktop-panel`） | 成功；52 项插件测试通过 | 0 |
| 固定 SOP：`sync --stage L2` → `audit --stage L2` → `check --stage L2` → `guard --stage L2` → `verify` | 全部通过；`verify` 的全量闸门（build/lint/test/security/integration）全部 passed、退出码 0；证据见 `.sop/evidence/latest.json` 与该次运行目录 | 0 |

演示输出（`packages/maef-orchestrator/src/demo.ts`，合成）：

- `direct_pass`：task/run/dispatch/role、每步 intent 与 report 引用、状态 `completed`、预算 **5 / 12**。
- `one_rework`：**9** 次派发（O→B→O→G→O→B→O→G→O），状态 `completed`，预算 **9 / 12**；脚本在开头明确标注「故意注入缺陷，是脚本的故障」，正式产品不留故意缺陷。

## 5. 本轮 NOT_RUN（不改成 PASS）

- **真实原生只读协作验证**：没有任何原生 Session、原生消息 API、权限 API 或取消 API 的真实调用；归属算法在原生 2.3.0 上能否提供同等语义**保持 NOT_RUN**。若将来证明不了，真实通路必须保持禁用。
- **Desktop 插件加载与真实团队创建 GUI 验收**：需要负责人批准全局插件注册，并明确实例与新预算。
- **人工授权范围文件在本机实例上的实际效果**：`~/.maef/panel-scope.json` 由人写入，助手不代写；本轮只验证「缺失或非法即一条都不授权」。
- **持久原生数据实例身份（BR-08）**：仍未证明，也不得延伸为生产/发布保证。
- **L3/L4、acceptance/release 复核、独立产品 Guardian 复跑**：均未进行。
- **真实成本/用量**：本包不实现成本计量，不声称硬封顶；不实现自动换模型。

## 6. 本轮未改变、未触及的边界

- 未改初始化幂等/迁移、安全鉴权、Core 原数据库格式、现有 CLI 控制命令、GUI 授权接口。真实 Adapter 扩展、面板授权接口变更等扩展一律**未做**。
- 未写入用户 `~/.maef`、未注册插件、未改全局配置、未修改固定 SOP 引擎、未修改其他仓库。
- `.sop/tasks.json` 只新增本包的工程任务卡；`release.required_task_ids` / `required_ac_ids` 未扩大；`B1-S1` 仍为 `blocked/blocked`。
- 旧的原生会话预算偏差（累计 9 个 vs 上限 4）**原样保留、未追认**；`.sop/evidence/b1-session-binding/budget.json` 未改。

## 7. 剩余缺口与需要负责人决定的事项

1. 真实原生只读协作探针的授权与具体形态（下一候选：只读地确认「按消息键回读输入 + 分页读输出」在 2.3.0 上是否可得；**本轮不执行**）。
2. 真实 Adapter 扩展（`WorkLoopPort` → 原生）的接口授权与预算。
3. 面板全局插件注册授权与真实团队创建验收所需的实例/预算。
4. 剩余的六个 owner 决定项（签署早期草案 §9 任务；实例/目录/provider-model/turn 与用量上限/Session 预算；只读盘点现有原生会话；Desktop 插件注册与加载验收等）仍未决。

## 8. 停止点

本包完成后**停止并交回评审**。本包通过后，距离首次受监督自用仍需：真实原生只读协作验证，再用三角色完成一张低风险代码任务——两步都未完成前，不得宣称「MAEF 已能开发 MAEF」。
