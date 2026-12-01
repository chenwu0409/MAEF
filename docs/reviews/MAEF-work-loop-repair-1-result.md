# 工作流修复包 1 结果：关闭已复现边界

日期：2026-11-16（Asia/Shanghai）。项目 F:/projects/MAEF，b1-dev，HEAD `ea65e43` + 当前未提交/未跟踪实现。执行者：OpenCode（唯一代码写入者）。范围依据：`docs/tasks/MAEF-work-loop-repair-1.md`（负责人批准的修复合同）。缺陷来源：`docs/reviews/MAEF-work-loop-fake-review.md`（S1–S6 / R1–R7）。

本轮未提交、未 push、未部署、未发布、未访问生产、未新增第三方依赖。

## 0. 结论

- 本包关闭了评审中**全部 13 条编号缺陷的可复现路径**（Standards 轴 S1–S6、Spec 轴 R1–R7，其中 S5/R6、S2/R7 是同一处根因的两个编号），每条都有**行为测试**与**真实退出码**。
- 评审 §"小型合成复现记录" 的 9 行反例已逐行转成测试；合同 §4 新增的 6 类（暂停→重启→受控继续、未知拒绝重试、过期/缺失报告拒绝、初始 summarize 不完成、永不返回端口期限、迟到回调）也已转成测试。
- **这仍然是替身（合成）层的通过，不等于三角色真实协作验收。** 本轮新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、用户会话盘点 0。
- B1-S1 仍 `blocked/blocked`，`release.required_task_ids` 未扩大，未代签任何人类批准或安全例外；旧的原生会话预算偏差（9/4）原样保留、未追认。

## 1. 本轮改动面

| 类别 | 文件 | 说明 |
|---|---|---|
| 策略范围 | `packages/maef-orchestrator/src/policy.ts` | 重写：请求自身先过安全形状，再做规范化范围比较（S1） |
| 严格契约 | `packages/maef-orchestrator/src/schema.ts` | 导出 `hasOwn()`；`properties`/`required`/`$ref` 指针查找不再走原型链（S6） |
| 输出归属 | `packages/maef-orchestrator/src/attribution.ts` | 重写：输入 id 必须等于消息键 K，完整分页，最后一条输出定论（R4） |
| 期限 | `packages/maef-orchestrator/src/deadline.ts` | 新增：`withDeadline`（AbortController + race，迟到结果丢弃）（R5） |
| 宿主 | `packages/maef-orchestrator/src/service.ts` | 重写：发送前 claim、代次栅栏、阶段/闭环闸门、恢复语义、期限（R1–R5） |
| 存储 | `packages/maef-orchestrator/src/store.ts` | 事务化 start、`claimDispatch` CAS、`finishRun`、报告幂等、期限列、开放派发索引重建（S4/S5/R6） |
| 类型/错误 | `src/types.ts`、`src/errors.ts` | `RunState` 去掉 `terminated`；新增 `wallClockMs`/`requestTimeoutMs` |
| 协议 | `src/protocol.ts` | 控制信封新增 `required_reports`（与 `prior_reports` 历史分离）（R2） |
| 替身 | `src/fakes/fake-port.ts`、`src/fakes/scripts.ts` | 忠实模式与新脚本（见 §4） |
| 根契约 | `schemas/work-loop-run.schema.json`、`examples/work-loop-run.json` | 运行契约扩展：`wall_clock_ms`/`request_timeout_ms`（必填）、`started_at`/`deadline_at`、派发状态 `claimed` |
| 包内测试 | `packages/maef-orchestrator/tests/{repair,recovery,attribution,policy,contract,store,workflow}.test.ts` | 新增 `repair.test.ts`（19 项）；`attribution`/`policy`/`contract`/`recovery` 扩展或重写 |
| 集成 | `tests/integration/work-loop-concurrency.test.ts`、`tests/fixtures/work-loop-host.ts` | 跨进程 claim CAS、团队释放后复用；夹具新增 `claim`/`finish` 命令，输入 id = 消息键 |
| 契约校验 | `scripts/validate-kit.py` | 新增 12 条负例（65 → 77） |

未触及：`SessionAdapter`、固定 SOP 引擎、其他包的应用代码、GUI/CLI 产品入口、`~/.maef`、全局插件注册。

## 2. 逐项映射：S1–S6 / R1–R7

证据列的测试均在 `npx vitest run` 中通过（退出码 0，301/301）。

### Standards 轴

| 编号 | 根因 | 本轮修复 | 行为测试 |
|---|---|---|---|
| **S1 / P1** 意图范围前缀可绕过 | 只对人类策略校验安全形状，模型请求直接前缀比对 | `policy.ts` 重写：请求先按自身形状校验（拒绝绝对路径、根路径、UNC、穿越、Windows 流与歧义），再做规范化范围比较。路径规则三态：`dir/**` 子树、`dir/*` 直接子项、裸路径精确；命令默认完整白名单精确匹配（拒绝串接/重定向/换行/额外参数）；主机精确匹配，除非以显式 `*.` 授予 | `policy.test.ts`（25 项：refuses a path that leaves the granted directory / refuses a path that only shares a prefix / refuses a command that only shares a prefix / refuses a command that chains another command / refuses a host that only ends with the granted name …）、`repair.test.ts`「refuses a path that leaves the granted scope」「refuses a command that chains another command」（均断言 `port.sendCount === 1`，即只有派发本身、没有再发给角色） |
| **S2 / P1** 并发推进重复 send | prepared 未原子 claim 就 `await port.send` | `store.claimDispatch` 做 CAS（`prepared`→`claimed`，同 epoch、run 活动），**先落库再 `port.send`**；`service.ts` 增加按运行的进程内锁 `withRunLock`；索引 `work_loop_one_open_dispatch_per_session` 重建为含 `claimed` | `repair.test.ts`「sends every dispatch exactly once when two advances run at the same time」（同键 send 唯一）；集成「lets exactly one process claim a dispatch」（两个真实子进程，只一个 claim 成功） |
| **S3 / P1** 接管后直接 advance 绕过恢复门禁 | 未在发送前校验派发 `ownerEpoch` | 发送前校验 epoch/run 状态；旧代次回调按 CAS 丢弃；新 owner 直接 advance 时旧派发转为 `unknown`（原因 `owner_changed_before_send`），**零发送** | `repair.test.ts`「sends nothing when a new owner advances the run of the old owner」（`port.sendCount === 0`）；`recovery.test.ts`「does not send a dispatch of the old owner again」 |
| **S4 / P1** 完成后永久占用团队 | 置 completed 未 `releaseSessions` | `store.finishRun` 在**一个事务**内置终态并释放团队；仅当本运行没有开放派发（含 unknown）时释放 | `repair.test.ts`「gives the team back when a task ended and takes it again for the next task」（同三会话跑第二张任务）；集成「gives the team back after a task ended, so that the next task may use it」（两个真实子进程） |
| **S5 / P2** start 非事务，失败遗留活动槽位 | run / session owner / 初始派发分别提交 | `store.startRun` 在**一个事务**内提交 run + 3 个 session owner + 首条派发 + 预算；任一冲突整体回滚，不留孤儿 active run | `repair.test.ts`「leaves no active run behind when the start of a task fails」（第二/第三个 session 冲突 → 抛错且 `getActiveRunByProject`/`getRun` 均为空） |
| **S6 / P2** 严格 Schema 未知字段可穿透 | `properties[name]` 走继承查找，`__proto__` 命中 `Object.prototype` | `schema.ts` 改用自有属性语义（导出 `hasOwn()`），`properties`/`required`/`$ref` 指针一致；未知 `__proto__`/`constructor` 与普通未知字段同样被拒；不支持的关键字仍然失败关闭 | `contract.test.ts`「refuses a document with a field the prototype chain carries」「refuses a document with a field that only the prototype carries」（并断言 `({}).polluted === undefined`）；`scripts/validate-kit.py` 新增 3 条 `__proto__`/`constructor` 负例（run/intent/report） |

### Spec 轴

| 编号 | 根因 | 本轮修复 | 行为测试 |
|---|---|---|---|
| **R1 / P1** 未知结果换键重试 | `retry` 把 unknown 关闭为 failed 并换键重发同正文 | `resume` 动作 `retry` **被拒绝**（`RESUME_REFUSED`）：零派发、零发送，事件 `dispatch.retry_refused`。`abandon` **不再**改名释放：派发保持 `unknown`，记录暂停 `unknown_effect_accepted`，会话仍绑定本运行。新增动作 `continue`：仅对已暂停运行 + 非空人类备注生效，为 Orchestrator 准备一条**新**控制派发（新消息键，不复用旧 `dispatch_id`） | `recovery.test.ts`「refuses to send the dispatch again with a new key」「records that a human accepted the unknown effect and keeps the dispatch unknown」「continues a paused run with a fresh dispatch and a new key」「refuses a continue without the note of the human」；`repair.test.ts`「continues a paused run after a restart」 |
| **R2 / P1** 旧报告可以冒充当前依据 | 只检查报告存在且同 run | 控制信封携带 `required_reports`（每角色最新报告），与历史 `prior_reports` 分离；意图必须逐条引用全部必需报告，否则暂停 `invalid_intent`；引用不存在的报告暂停 `stale_reference` | `repair.test.ts`「refuses a decision that does not name the report the host asked for」（`stale_citation` 脚本：跳过最新 Guardian 复核 → 暂停）、「refuses a decision that leans on an old report」（引用本运行不存在的报告 → 暂停） |
| **R3 / P1** 无 Builder/Guardian 也可 completed | 初始 summarize 即置 completed | 闭环闸门 `checkClosure`：需最新 Builder 报告 `delivered` + 最新 Guardian 报告 `approved`，且 Guardian 的派发意图**引用了那份确切的 Builder 报告**；否则 summarize 暂停 `closure_incomplete`。宿主不自己写复核/返工文本 | `repair.test.ts`「does not close a run that no Builder and no Guardian delivered」（初始 summarize → 暂停）、「does not close a run that the Guardian did not review」（`early_summarize` 脚本：Builder 已交付但无 Guardian → 暂停） |
| **R4 / P1** 输出归属与完成误判 | 以 complete 或 cursor=null 任一为真即结束；取第一条 assistant；不校验 id/Session | `attribution.ts` 重写：输入 id 必须等于调用方消息键 K；校验 Session/角色/唯一 id/时间顺序；完整分页且游标实际参与协议；矛盾/重复/循环/缺页/插入他人输入 → 保守暂停；**最后**一条输出定论；工具回合后有真实最终回复 → 接受；先 stop 后 error → 暂停 `terminal_state` | `attribution.test.ts`（19 项，含「refuses an input whose id is not the key of the dispatch」「refuses an output that belongs to another session」「refuses an earlier answer that was followed by a failure」「accepts a tool turn that is followed by the real answer」「refuses a page that says it is complete and names a cursor」「reads every page of a long answer and takes the last output」）；`repair.test.ts`「refuses an output of another session」「refuses an answer that a later failure follows」「refuses pages that contradict themselves」「accepts a role that answers after a tool turn」 |
| **R5 / P1** 请求/运行期限缺失 | 无墙钟/请求期限/取消传播 | 新增 `src/deadline.ts`（`withDeadline`：AbortController + race，迟到结果丢弃）；`TaskPolicy` 增加 `wallClockMs`/`requestTimeoutMs`（违规字段 `wall_clock`）；运行持久化 `startedAt`/`deadlineAt`，重启不重置；send 超时按「可能已受理」进入 `unknown`，**不因超时新发**；旧代次/迟到回调按代次丢弃 | `repair.test.ts`「pauses when the wall clock of the run is over」「drops an answer that comes after the deadline of the request」「keeps the deadline of a run over a restart」；`recovery.test.ts`「ends as unknown when the send runs into the deadline of the request」（原因 `send_timeout`） |
| **R6 / P2** 初始化失败遗留无恢复入口 | 同 S5 | 同 S5（事务化 start）；普通暂停另有 `continue` 恢复入口（R1 条） | `repair.test.ts`「leaves no active run behind when the start of a task fails」「continues a paused run after a restart」 |
| **R7 / P1** 并发 advance 重复发送 | 同 S2 | 同 S2（DB CAS + 进程内串行化） | 同 S2 |

### 补充关闭项（评审「另有必须一并收口的恢复缺口」）

- `RunState` 收敛为 `active|paused|completed|failed`，**删除 `terminated`**（`src/types.ts`、`store.finishRun(runId, "completed"|"failed", reason)`）；根 `schemas/work-loop-run.schema.json` 的 `state` 枚举本就四态，本轮新增负例 `state: terminated` 拒绝。
- 报告落盘幂等：`work_loop_one_report_per_dispatch` 唯一索引 + `insertReport` 按 `dispatch_id` 幂等；宿主本地提交失败后**下次只写一次**。

## 3. 新增/改写的测试清单

### 3.1 新文件 `packages/maef-orchestrator/tests/repair.test.ts`（19 项，逐条对应评审反例）

| 测试 | 对应评审行 |
|---|---|
| sends every dispatch exactly once when two advances run at the same time | 「两个 advance 等同一 ACK」 |
| sends nothing when a new owner advances the run of the old owner | 「新 epoch 直接 advance 旧 prepared」 |
| gives the team back when a task ended and takes it again for the next task | 「第一任务完成后同团队第二任务」 |
| leaves no active run behind when the start of a task fails | 「start 冲突无孤儿」 |
| refuses an output of another session | 「输出 sessionId 不符」 |
| refuses an answer that a later failure follows | 「第一条 stop，后续 assistant error」 |
| refuses pages that contradict themselves | 「矛盾分页」 |
| accepts a role that answers after a tool turn | 「tool-calls 后有正常最终回复」 |
| does not close a run that no Builder and no Guardian delivered | 「初始 summarize 不完成」 |
| refuses a decision that does not name the report the host asked for | 「Guardian 依据过期报告」 |
| does not close a run that the Guardian did not review | 「漏 Guardian」 |
| refuses a decision that leans on an old report | 「过期引用」 |
| refuses a path that leaves the granted scope | 「路径穿越」 |
| refuses a command that chains another command | 「命令串接」 |
| pauses when the wall clock of the run is over | 「运行期限缺失」 |
| drops an answer that comes after the deadline of the request | 「迟到回调」 |
| writes a report once when the local commit of the host fails first | 「本地落盘失败」 |
| keeps the deadline of a run over a restart | 「重启不重置墙钟」 |
| continues a paused run after a restart | 「正常 pause→重启→受控继续」 |

### 3.2 其他新增/改写

- `attribution.test.ts` 重写为 19 项（原 12 项），覆盖 id≠K、错 Session、旧输出、插入他人输入、工具回合后终答、矛盾/不完整/重复/循环/缺页分页、最后一条输出定论。
- `policy.test.ts` 扩展为 25 项，新增路径三态规则、命令精确匹配、主机通配语义。
- `contract.test.ts` 新增 2 项（原型链字段）；既有 17 项保留未弱化。
- `recovery.test.ts` 13 项（新增「已受理但 ACK 丢失」「send 期限」「受控继续」「retry 拒绝」）。
- `store.test.ts` 14 项、`workflow.test.ts` 8 项（见 §4 更正说明）。
- 集成 `work-loop-concurrency.test.ts` 7 项（新增跨进程 claim、跨进程团队复用）；`work-loop-fake.test.ts` 4 项（运行文档断言扩展到新字段）。
- `scripts/validate-kit.py`：负例 65 → **77**。

### 3.3 数量变化（如实报告）

| 项 | 修复包前 | 修复包后 |
|---|---|---|
| 全仓 Vitest | 260 项 / 27 文件 | **301 项 / 28 文件**（+41） |
| 其中工作流相关 | 包内 78 + 集成 9 = 87 | 包内 117 + 集成 11 = **128**（+41） |
| kit 负例 | 65 | **77** |
| kit 正例 / schema | 11 / 11 | 11 / 11（未变） |

**新增反例没有靠删除或弱化旧断言变绿**：所有旧正例与旧负例仍在（`policy`、`contract`、`store`、`workflow` 的既有断言逐条保留），变化的只有 §4 列出的、**本来就与合同冲突**的旧断言。

## 4. 更正的旧断言与理由

合同 §4 要求「旧行为本来违反合同的测试应明确说明更正理由」。以下 4 处旧断言被更正，全部是**旧实现违反合同**，不是为了让新实现变绿：

1. **替身 `sendMode: "throw"` 被移除。** 旧替身在调用前就抛异常，既没有创建输入也没有模拟副作用，**不能**支持「已受理并产生副作用、只是响应丢失」的结论（评审 §"测试证据的可信边界"已指出）。新替身按合同 §3 拆分为互斥模式：`answer` / `reject_before_accept`（确认未受理就失败）/ `accept_lost_ack`（已受理、输入 K 与副作用计数已保存、ACK 丢失）/ `hang`（send 未结束且不遵守取消）/ `late_ack`（迟到 ACK）/ `wrong_ack`（ACK 不符）/ `empty_ack`（空 ACK）。旧测试「ends as unknown and is not sent again」改为 `reject_before_accept`，并额外断言 `port.accepted` 为空；新增「ends as unknown when the answer of the session was lost after the acceptance」断言 `accepted === 1`、`sideEffects === 1`、状态 `unknown`、事件原因 `send_failed`。
2. **`retry` 语义更正。** 旧测试「closes an unknown dispatch and asks the Orchestrator again」与「tries the dispatch again with a new key」断言未知派发可以换键重发；合同 §E 明确取消该行为（UNKNOWN 只核对、不新键重发）。旧断言被替换为「records that a human accepted the unknown effect and keeps the dispatch unknown」（派发保持 `unknown`、运行暂停、三个会话仍绑定、零再发送）与「refuses to send the dispatch again with a new key」（抛错、零派发、事件 `dispatch.retry_refused`）。恢复入口改由新动作 `continue` 提供，并带人类备注校验。
3. **伪造 Guardian 报告体移除 `task_ref`。** `src/fakes/scripts.ts` 的伪造报告曾带 `task_ref` 字段，导致暂停原因是「契约字段不合法」而不是「角色不符」。移除该字段后，测试断言的暂停原因回到真正的缺陷语义（`workflow.test.ts`「refuses a report that speaks for another role」）。
4. **`RunState` 去掉 `terminated`。** 旧类型含第五态，根运行 schema 枚举只有四态，两边不一致；现收敛为四态，`finishRun` 只接受 `completed|failed`，并新增 kit 负例固定该边界。

## 5. 命令与真实退出码（本轮实测，代码定稿后重跑）

| 命令 | 结果 | 退出码 |
|---|---|---|
| `npx vitest run` | 28 个测试文件 / **301 项全部通过** | 0 |
| `npx tsc -b tsconfig.build.json --force` | 成功 | 0 |
| `npx eslint packages tests --max-warnings 0` | 无告警 | 0 |
| `node scripts/security-gate.mjs` | dependency audit passed；no obvious secret findings | 0 |
| `python scripts/validate-kit.py` | `schemas_meta_valid=11, positive_fixtures=11, negative_mutations_rejected=77, task_cards=9, required_acs=17`，`runtime_tests=NOT_RUN`、`sop_L4=NOT_RUN`、`human_approvals=PENDING` | 0 |
| `npm --prefix plugins/maef-desktop-panel run typecheck` | 成功 | 0 |
| `npm --prefix plugins/maef-desktop-panel run build` | 成功（`node.exe :` stderr 块为 Windows/pnpm 已知噪声） | 0 |
| `npm --prefix plugins/maef-desktop-panel run test` | 5 文件 / **52 项**通过 | 0 |
| 固定 SOP：`sync --stage L2` → `audit --stage L2` → `check --stage L2` → `guard --stage L2` → `verify` | 全部通过；`verify` 的全量闸门（build/lint/test/security/integration）全部 passed、`source_unchanged=true`；证据 `.sop/evidence/latest.json`（本次运行的 `run_id` 与各闸门日志以该文件为准） | 0 |

### 关键文件指纹（SHA256，工作区版本，非 HEAD 声明）

`src/service.ts` `BE076A39250B4A7B47F3326D62BFAF8E68F91D14472AEFEA924152F7F0D5A10A`；`src/store.ts` `F5F8BBB4C8D4B0BFB2F93AEA25D88E09456EE3D72583A2FBBC5E544471C13D24`；`src/attribution.ts` `53AA94327E303DB67B1DB16E1E17080947C68D45ADEA9D9C30A1D927A31F74BA`；`src/policy.ts` `39CCCC4F3B99792E465BB3873A146F816BED31C829EA1235D624B5A14822D1DB`；`src/schema.ts` `44C4A353260428800CEE6C55E822B2D15F660F72254DB7AAF6AB1EFBA2890F47`；`src/deadline.ts` `B1287424A6ABEBC60B5A1626DC6B55476427BE408FD8727FF139B6C92A45D381`。

### 5.1 受控记录更新（SOP 侧）

| 记录 | 本轮变更 |
|---|---|
| `.sop/tasks.json` | 任务卡 `B1-S1-D` 追加修复包 1 的实现/测试/证据条目与 checklist 项，`status_note` 追加本轮事实，`defer_reason`/`next_action` 指向本结果文档；`release.required_task_ids`/`required_ac_ids` **未变**，`B1-S1` 仍 `blocked` |
| `.sop/docs/design.md` | 新增「工作流修复包 1（关闭评审 S1–S6 / R1–R7）」一节；上节已取消的 `retry` 语义加更正标记 |
| `.sop/docs/risk.md` | 「未知结果被当作未发生而重发」一行加更正标记；新增本轮实测范围与全部 NOT_RUN 段落 |
| `.sop/reviews/design.md` | 新增「范围变更登记（2026-11-16，工作流修复包 1）」，登记各文件 SHA256 与新的 design `scope_sha256` |
| `.sop/state.json` | `reviews.design` 的 `sha256`/`scope_sha256` 与 `decision` 追加本轮登记 |
| `docs/PROJECT_STATUS.md` | 顶部追加本轮状态段落 |

## 6. 本轮 NOT_RUN（不改写成 PASS）
- **真实原生只读协作验证**：没有任何原生 Session / 原生消息 API / 权限 API / 取消 API 的真实调用。归属算法在原生 2.3.0 上能否提供同等语义（分页游标、`input.id` 与消息键的关系、`assistant` 回合结构）**保持 NOT_RUN**；若将来证明不了，真实通路必须保持禁用。
- **OS 级工具隔离**：本轮证明的是**控制层拒绝**（范围比较、命令精确匹配、契约拒绝），**没有**提供操作系统级沙箱或文件系统隔离。
- **Desktop 插件加载与真实 GUI 验收**：需要负责人批准全局插件注册并明确实例与预算。
- **人工授权范围文件在本机实例上的实际效果**：`~/.maef/panel-scope.json` 由人写入，助手不代写；本轮只验证「缺失或非法即一条都不授权」。
- **持久原生数据实例身份（BR-08）**：仍未证明，也不得延伸为生产/发布保证。
- **L3/L4、acceptance/release 复核、独立产品 Guardian 复跑**：均未进行。
- **真实成本/用量**：本包不实现成本计量，不声称硬封顶；不实现自动换模型。
- **预算/墙钟的跨机器时钟基准**：`started_at`/`deadline_at` 以本机时钟为准，跨机器漂移未测。

## 7. 未改变的边界

- 未改初始化幂等/迁移、安全鉴权、Core 原数据库格式、现有 CLI 控制命令、GUI 授权接口；`SessionAdapter` 未扩展，未实现原生 `WorkLoopPort`。
- 未写入用户 `~/.maef`、未注册插件、未改全局配置、未修改固定 SOP 引擎、未修改其他仓库。
- `.sop/tasks.json` 只登记本包工程任务卡；`release.required_task_ids` / `required_ac_ids` 未扩大；`B1-S1` 仍为 `blocked/blocked`。
- 旧的原生会话预算偏差（累计 9 个 vs 上限 4）原样保留、未追认；`.sop/evidence/b1-session-binding/budget.json` 未改。

## 8. 剩余缺口与需要负责人决定的事项

1. 复审本包结果（S1–S6 / R1–R7 映射是否可信、旧断言更正的 4 条理由是否接受）。
2. 真实原生只读协作探针的授权与具体形态（下一候选：只读地确认「按消息键回读输入 + 分页读输出」在固定 OpenCode 2.3.0 上是否可得；**本轮不执行**）。
3. 真实 Adapter 扩展（`WorkLoopPort` → 原生）的接口授权与预算。
4. 面板全局插件注册授权与真实团队创建验收所需的实例/预算。
5. 剩余的 owner 决定项（签署早期草案 §9 任务；实例/目录/provider-model/turn 与用量上限/Session 预算；只读盘点现有原生会话；Desktop 插件注册与加载验收等）仍未决。

## 9. 停止点

本包完成后**停止并交回评审**，不提交、不 push、不发布、不部署。到复审通过为止，距离首次受监督自用仍需：真实原生只读协作验证，再用三角色完成一张低风险代码任务——两步都未完成前，不得宣称「MAEF 已能开发 MAEF」。
