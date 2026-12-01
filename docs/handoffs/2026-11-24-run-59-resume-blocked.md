# run-59 续跑阻塞交接（2026-11-24）

## 一句话

run-59 的第 2 次续跑把框架的**第二个真实缺陷**暴露出来了：暂停时未结算的
open dispatch 让同一 session 无法再接新派工，续跑被 `SESSION_BUSY` 挡住。
本轮没有越过它，轮次状态保持 `paused`、写面零变更、厂商新增调用 0。

## 1. 现在的账本事实（`build/three-role-live/run-59/run/work-loop.db`）

| 项 | 值 |
| --- | --- |
| run_id | `run_76a9ff3f1bd54901917a8e12a5205d54` |
| state | `paused`（暂停原因 `knowledge_reference_invalid`，pause_id `pau_dc2579d7604c4d8b996c5e0107b65e03`） |
| deadline_at | `2026-11-24T06:09:31.577Z`（墙钟，非暂停期间暂停） |
| budget | total 14 / consumed 1 / reserved 1 |
| dispatch seq1 | `dsp_f242d219ac10462da91cb21a148c5457` → `rejected`（第一份 intent 顶层字段越契约，被拒） |
| dispatch seq2 | `dsp_fafe56f2c4e345568ac0568e6ff966ac` → **`sent`（未结算）**，target session `ses_maef_daf34e83b895f2411fd92f02`（Morgan/orchestrator） |
| intents / reports | 0 / 0 |

## 2. 三次尝试与各自结论

| 尝试 | 入口 | 结果 |
| --- | --- | --- |
| 1 | `maef work-loop run`（标准） | 22/26 步 ok，退出码 1；契约拒 → 暂停；写面变更 0、越界 0、厂商新增调用 0。证据 `evidence/run-59-execution-2026-11-24T03-21-50-894Z.json` |
| 2 | `maef work-loop resume --spec … --approval … --note …` | `MAEFRUN-RSM-002`：**框架缺陷①** `packages/maef-runner/src/run.ts:221` 的 `readRunOf` 默认实现恒返回 `null` → spec 路线必然拒绝 |
| 3 | 宿主脚本 `C:\Users\Public\maef-trial\run-59\resume-run-59.mjs`（调用运行器自己的 `resumeRound`，只注入 `readRunOf`） | 全部闸门通过（read_run / ports / hold_instruction_file / instance / readiness / core / discovery），`run_work_loop` 退出码 1，stderr `{"error":{"code":"CONFLICT","message":"the session ses_maef_daf34e83b895f2411fd92f02 already has an open dispatch"}}`。证据 `evidence/run-59-execution-2026-11-24T03-33-46-930Z.json` |

第 3 次尝试**没有**修改框架源码、没有绕过任何闸门：attempt 额度、baseline、墙钟、
写面校验、scope、证据、dumps、closure 全部仍由运行器自己执行。唯一注入的是那个
缺失的读取依赖（从本轮账本读 `meetus` 项目里 paused 的 run）。

## 3. 阻塞的因果链（已逐行核对源码）

1. `packages/maef-orchestrator/src/service.ts:2855-2858`：intent 的
   `knowledge_refs` 校验失败 → `this.pause(run, dispatch, "knowledge_reference_invalid", …)`。
2. `service.ts:3862-3870` 的 `pause()` → `store.commitPause(pauseRecord)`，**没有**传
   `terminalFailureDispatch`（对比 `service.ts:2450` 的失败路径会传）。
3. `packages/maef-orchestrator/src/store.ts:1064-1080` `commitPause`：只有带
   `terminalFailureDispatch` 时才把 dispatch 结算成 `failed`。所以 seq2 停在 `sent`。
4. `store.ts:394` 的唯一索引 `work_loop_one_open_dispatch_per_session`
   （`status IN ('prepared','claimed','sent','acknowledged','unknown')`，按
   `target_session_id`）→ seq2 仍算 open。
5. 续跑的 `service.resume(runId,{action:"continue"})` → `service.ts:1215`
   `commitResume` → `store.ts:1102` `insertDispatchRow` → `store.ts:1576`
   抛 `SESSION_BUSY`（同 session 已有 open dispatch）。

## 4. 框架内是否有既定的和解路径（结论：没有）

| 候选 | 判定 |
| --- | --- |
| `resume` action = `continue` | 冲突点本身（往同一 session 插新派工） |
| `resume` action = `abandon` | `service.ts:1135` 要求 dispatch 状态为 `unknown`；seq2 是 `sent`，被拒。且 abandon 会把 dispatch 留在 `unknown`——按索引仍算 open，不解冲突 |
| `resume` action = `retry` | `service.ts:1111-1123` 永远拒绝（不换 message key 重发） |
| `service.reconcile(runId)` | `service.ts:935` 会重取 seq2 的答案 → 重新进 `handleIntent` → 又因同样的 `knowledge_refs` 再次 `knowledge_reference_invalid` 暂停；dispatch 依旧不结算 → 死循环 |
| 派工到别的 session | 会违反"续跑复用原会话"与角色的会话绑定，不做 |

⇒ 判定为**框架缺陷②**：暂停路径（`knowledge_reference_invalid` / `policy_violation` /
`stale_reference` / `stage_violation` 等一整类 `pause(run, dispatch, …)`）不结算
dispatch，导致该 run 无法被同一 session 续跑。派工被拒是 fail-closed 的正确表现，
缺陷在"暂停后无法再继续"。

## 5. 下次接手的两个先决问题（都要先查清再动手）

### (a) 结算 seq2 的合法方式

候选：直接调用框架自己的 store API 结算（语义上最贴近 `requestRepair` 的做法，
`service.ts:3121` 就把被拒的答复置为 `rejected`）：

- `WorkLoopStore.open(...).claim(ownerId)` → `updateDispatch(seq2, { status: "rejected" })`
  → `store.ts:1625-1634` 自动把 reserved 1 转 consumed 1，并写 `dispatch.updated` 事件。
- 这会让本轮 budget 变成 consumed 2 / reserved 0（总额 14 仍够），并让
  `commitResume` 能对同一 session 插入新派工。
- 前提：**这是宿主对账本的一次记账操作，必须作为证据写下来**（事件 + 交接文档 + 复核报告），
  并在最终报告里明确标注"由宿主结算、不是框架自动路径"。
- 待查：`store.ts` 的 `open`/`claim` 与 `service.ts` 的 epoch 语义
  （`store.ts:425-444` claim 换 owner_epoch；`service.ts:2384` 校验 epoch）
  → 用新 epoch 打开旧账本是否会被 `assertOwner` 拒绝，需要先读懂再动。

### (b) 契约本身是否要改（这决定是继续 run-59 还是开 run-60）

负责人原话只允许两种做法：引用 `docs/facts.json` 中 `status=current` 的四个 id
（`meetus-login-credential`、`meetus-runtime-acceptance-plan`、`meetus-sql-readme`、
`meetus-ci-readiness`），**或者**把 `knowledge_refs` 整个去掉。

- 若 Morgan 的角色契约/任务书里**没有**列出这四个合法 id（原样话没有让角色知道
  合法集合），那么单纯"续跑 + 转达原话"很可能再次撞同一个 fail-closed 暂停
  ——这就需要改 `managed/task-input.md` 或角色视图，改了会改 `package_digest`
  （当前 `384e039a54a29873061385f22ff3ac38e614993b1145393bf32db7a7ea436d5c`），
  于是需要**新的批准记录**，并且已冻结的 spec 也不再适用 → 更可能走 run-60。
- 下次第一件事：读 `build/three-role-live/run-59/managed/task-input.md` 与
  `policies/coding-team.json`，确认 `knowledge_refs` 的合法 id 集合在角色可见材料里
  有没有出现过。

## 6. 时间约束

墙钟 `2026-11-24T06:09:31.577Z`（约本地 14:09）。超时后 `commitResume` 的
`assertDeadline` 会直接拒；`read_run` 闸门也会以 `wall_clock_exhausted` 拒绝续跑。
若接手时间已过该点，则 run-59 只能以"暂停+零变更"结案，需要新的轮次与新批准。

## 7. 本轮已确认的零变更事实（可复核）

- 业务仓库写面变更 0、删除 0、越界 0；MAEF 侧 runtime_violations 0。
- 厂商新增调用 0（ASR 0、LLM 0）；`llm-capture/` 本轮未新增。
- 业务仓库本轮只由宿主改过 `.sop/docs/constitution.md` 与 `.sop/tasks.json`（三件套，
  宿主维护）；角色未改三件套。
- MAEF 仓库改动全部未提交未 push（HEAD `6358b93`）。

## 8. 待登记的 MAEF 侧缺陷清单

1. `packages/maef-runner/src/run.ts:221`：`readRunOf` 默认实现恒 `null` →
   `maef work-loop resume --spec` 这条标准路线不可用（本次用注入依赖的宿主脚本绕过）。
2. `packages/maef-orchestrator/src/service.ts:2857` 等暂停路径不结算 dispatch
   （`store.ts:1064-1080` `commitPause` 只有 `terminalFailureDispatch` 才结算）
   → 同一 session 的续跑必然 `SESSION_BUSY`。
3. 角色契约未告知 `knowledge_refs` 的合法 id 集合 → 可预期的 fail-closed 暂停
   （本轮不改；但建议后续把合法集合写进角色视图）。

三条本轮均不修，只登记。
