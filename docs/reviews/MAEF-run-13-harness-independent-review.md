# MAEF run-13 宿主侧 harness 独立复核（编码执行者交付的第一次复核）

日期：2026-11-19。复核对象：`scripts/three-role-run-13/{run-13.mjs,lib/contract-13.mjs,lib/run-13-runner.mjs}`（编码执行者产出）。复核者：需求/规格/证据协作方（宿主侧），**不采信执行者自己的结论**。

## 1. 复核方法

1. **不采信交付报告**：所有关键结论由本方**独立重跑**或**直接读源码**得到。
2. **改动面核对**：`git status` ＋ 今日 mtime 基线（`packages/**`、`plugins/**`、`schemas/**`、`docs/**`、`.sop/**`）。
3. **冻结材料核对**：重算 `package_digest` 与批准记录逐字比较。
4. **门禁核对**：逐条读源码（凭据、尝试账本、端口、归属、写面、证据、指令文件 hold/restore、秘密洗白）。

## 2. 独立重跑结果（逐字）

```
node scripts/three-role-run-13/run-13.mjs --mode plan --approval docs/approvals/2026-11-19-run-13-owner-approval.json
EXIT=0
ok=true  problems=[]  package_digest=a68931a68f1de190aa127527897745939652d8cb533b5e59d3beeee48a14d418
attempt_ledger=C:\Users\<user>\AppData\Local\Temp\opencode\maef-run-13\attempt-ledger\run-13-attempt.json
scope_facts: instance_port=52280 core_port=52380 budget=20 wall_clock_ms=10800000 request_timeout_ms=600000
             files=37 commands=11 write_files=["build/three-role-live/run-13/evidence/**"]
```

```
node scripts/three-role-run-13/run-13.mjs --mode run --approval docs/approvals/2026-11-19-run-13-owner-approval.json
EXIT=3
refused=true  reason="the approved credential is not in the environment; no other route is tried (RUN13-CFG-003)"
steps: verify_package ok → read_approval ok → verify_installation ok → read_credential FAIL
```

**结论与执行者的报告一致**，且本方独立确认：`package_digest` 与批准记录逐字相等；`scope_facts` 与契约常量逐项相等；`plan` 模式未启动进程、未读凭据、未写文件。

## 3. 改动面核对

| 类别 | 结果 |
|---|---|
| 新增（允许面内） | `scripts/three-role-run-13/run-13.mjs`、`scripts/three-role-run-13/lib/contract-13.mjs`、`scripts/three-role-run-13/lib/run-13-runner.mjs`；`build/three-role-live/run-13/evidence/run-13-credential-refusal.json` |
| 产品代码 | **未动**：`packages/**`、`plugins/**`、`schemas/**` 今日 mtime 最新为 15:10（早于本轮 17:0x） |
| 冻结材料 | **逐字未动**：重算摘要 = `a68931a6…`，与批准记录相等 |
| Git 写入 | 无（`git status` 无新增暂存/提交；HEAD 未变） |
| 禁区 | `render-progress.ts`、`maef-orchestrator/**`、`maef-adapter-opencode/**`、`schemas/**`、`core-access.ts`、`main.ts` 均未动 |
| 凭据 | 只读 `MINIMAX_API_KEY_GO`；**未**读 `MINIMAX_API_KEY`；凭据进 `secrets` 洗白列表，未落任何文件 |

> 说明（诚实记录）：本方在复核时**重跑过一次材料生成脚本**（幂等，字节相同、摘要未变），因此 `config/work-loop.config.json` 与 `instance-config/opencode.json` 的 mtime 被刷新到 17:12。**内容未变**（摘要为准），但 mtime 不再是「17:02」。

## 4. 逐条门禁核对（读源码）

| 门禁 | 实现位置 | 判定 |
|---|---|---|
| 批准记录绑定 | `readApproval`（`:524`）＋ `verify_package` | 与摘要、范围事实、风险例外、有效期逐项比对；不等即拒 |
| 凭据 | `runWithInstances`（`:1115`） | 只认 `MINIMAX_API_KEY_GO`；缺失即拒，**不试其它路径** |
| 尝试账本（一次性） | `readAttemptLedger`（`:811`）、`reserveAttempt`（`:1322`） | 真实运行**在起进程之前**预留；已预留即拒（`ledger_reserved`） |
| 端口 | `:1305` | 52280/52380 必须空闲；**不结束外来进程**；28894 只观察 |
| 目录归属 | `checkOwnership`（`:723`） | `run/`、`core-data/` 必须不存在或为空；实例数据目录不得存在 |
| 写面 | `verifyWriteFace`（`:1167`） | 运行前后快照比对，越界文件逐个列出 |
| 指令文件 | `holdInstructionFile`（`:258`）/ `restoreInstructionFile`（`:313`） | 运行前取走、运行后按摘要复原 |
| 秘密 | `secrets` 列表 | 证据与输出前洗白 |
| 证据导出 | `exportDumps`（`:887`） | 脱敏后落 `evidence/**` |

## 5. 执行者主动披露的两处偏离 —— 本方判定

**偏离 1：凭据闸门前置于账本预留。** 缺失凭据时**不**消耗本轮唯一一次尝试，人补齐环境变量后可重跑。
本方判定：**接受**。理由：闸门在「任何状态被创建」之前就停了，本轮没有产生任何副作用；「一次尝试」保护的是**真实运行**不被静默重放，而重放保护由**账本**（真实运行前预留）＋**执行证据存在即拒**共同承担，两者都仍在。**但它与偏离 2 是耦合的**，必须一起看。

**偏离 2：证据目录归属检查对 run-13 收窄**（run-12 是「目录非空即拒」，run-13 只拦 `run-13-execution-*` 族）。
本方判定：**接受，且是必需的**。因为偏离 1 会先落一份 `run-13-credential-refusal.json` 到证据目录——在 run-12 的规则下，**这份拒绝记录本身会永久堵死本轮**。收窄后不变式仍然成立：真实运行过一次 ⇒ 账本已消费 ＋ `run-13-execution-*.json` 在场 ⇒ 两种路径都拒绝第二次运行。

**本方补充的一条约束**：`--mode resume` 必须**读到**已存在的账本才允许（`:1816`，缺账本即 `resume_ledger_missing`），即 resume 永远跟在一次真实运行之后、且不会二次预留账本。这条是本轮新增能力的正确形状。

## 6. 本次复核**新发现**的事实（此前各轮均未登记）

**`.sop/tasks.json` 与 `.sop/docs/constitution.md` 是「项目规则」，被摘要进角色视图（`policies/coding-team.json` 的 `project_rules`）**：

- `project_rules`＝`maef-project-constitution`（`.sop/docs/constitution.md`）＋ `maef-task-ledger`（`.sop/tasks.json`，取**本 run 的 taskRef 那张卡**：`B1-S1-S`）。
- 角色视图在 run 建立时被绑定（`roleViewRecords`），`service.viewMismatch`（`packages/maef-orchestrator/src/service.ts`）在**每次处理 intent** 时比对。
- 同一进程内视图被缓存 ⇒ **运行途中**改账本不会当场被发现；**但 resume 是新进程**，会重新从磁盘读取并与 run 绑定的摘要比对 ⇒ **`run` 与 `resume` 之间若改动了 `.sop/tasks.json`（含 `B1-S1-S` 那张卡）或 `.sop/docs/constitution.md`，resume 会被拒**（原文：`the view of the <role> of the run <id> changed since the run was bound to it`）。

**这正好和宿主的习惯冲突**：宿主在 run 暂停后最想做的事，就是把这一轮的结果写进账本。⇒ **运行期规则：run-13 活着（跑完到 resume 完成）之间，宿主不得改 `.sop/tasks.json` 与 `.sop/docs/constitution.md`；所有账本更新推迟到 resume 窗口关闭之后。** 已登记为 **`R-FIX-42`**。

## 7. 未知（本方不猜）

1. **真实运行整体未发生**：无模型调用、无三角色会话、无 work-loop 记录 ⇒ 真实回合时长、真实证据形状、`verifyWriteFace` 的真实产出**未知**。
2. **resume 的端到端路径未被真实执行**：执行者只在 run-12 的**副本**上离线验证过（`readRunOf`/`readSessionsOf`/`service.resume`/`service.advance` 走通）。⇒ 真实 resume **未证明**。且执行者在该离线验证中**观察到 `baseline_version_mismatch` 触发**——原因**未确认**（与 §6 的视图绑定一致，但副本本身不是一次真实绑定，不能据此判定真实 run-13 会失败）。**这是一个必须在真实运行里验证的项。**
3. 11 条命令的真实退出码与耗时**未知**（真实运行后由宿主侧独立复跑取证）。
4. `node:sqlite` 在 Node v24.13.0 属实验特性，会打 stderr 警告（不影响 stdout 的纯 JSON）。

## 8. 结论

- **harness 交付可接受**：改动面、摘要绑定、门禁序列、秘密处理、账本语义均经独立核对；两处偏离已披露且判定为可接受（并已写明耦合关系）。
- **run-13 尚未开跑**，且**被一个环境事实挡住**：`MINIMAX_API_KEY_GO` 不在当前环境。执行者已让 `--mode run` 以 `RUN13-CFG-003` **失败关闭**并留证，**尝试账本未被消费**（临时根本身都未创建），人补齐环境变量后可直接重跑。
- **本方要求的三件事**：①提供 `MINIMAX_API_KEY_GO`（只经环境变量）；②run 开始后**不要改 `.sop/tasks.json`**（见 §6 / `R-FIX-42`）；③真实 run-13 跑完后，宿主侧按 §9 取证。

## 9. 真实运行后宿主侧必做的独立取证（逐字清单）

1. mtime 基线核对：改动文件恰在 `build/three-role-live/run-13/evidence/**` 内，越界 **0**。
2. 禁区未动；`AGENTS.md` 逐字复原（digest 比对）。
3. 端口 52280 / 52380 已释放；28894 仍由原进程监听且未被触碰。
4. 11 条命令**独立复跑**，退出码逐条记录（与角色报告里的退出码对照）。
5. Claire 的报告是**合法 JSON**、含真实退出码、含「未复核的部分」。
6. Morgan 的 `summarize` 收口；其切分理由落到 `docs/plans/batches/RG-1-EB-01.plan.md`（**宿主不代写理由**）。
7. `service.resume` 的真实路径**必须被真实验证一次**（在墙钟内），否则本轮的新增能力仍是「未证明」。
