# 轮次运行器的一次性产品化（故事：B1-S1-T）

日期：2026-11-19。作者：OpenCode（编码执行者）。状态：**材料已备妥，待负责人书面批准 run-14 的轮次批准记录后才开工**。

> 本文是**实现任务书**（做什么、做成什么样、怎么验收），不是批准。批准记录是另一份文件，且**必须由负责人签署**。

---

## 一、要解决的问题（一句话）

今天每跑一轮 MAEF，都要**手抄一份**跑轮次的脚本（`scripts/three-role-run-02…13/**`，十几轮抄了十几遍），每抄一遍就改几个常量、几个文件路径、几个安全码。**代价已经付过两次**：

- **run-08**：任务书超长 1258 个字，第一次派发就被协议拒了，**一整轮白费**——因为每轮都重抄，没人写那句「长度检查」。
- **run-13**：活干完了，收尾时程序自己崩了，**证据文件一个没留下**，根因也查不出来（原始报错被换成一句固定话）。

⇒ 目标：**把「跑一轮」这件事只写一次**。以后新开一轮 = 一份说明书 ＋ 一份批准记录，**不再写新代码**。

---

## 二、要交付什么（文件清单）

```
packages/maef-runner/
  src/round-spec.ts      读 spec，校验结构与范围事实
  src/digest.ts          材料摘要（算法与今天相同：四份材料 sha256 按序拼行）
  src/approval.ts        轮次批准记录读取与绑定校验
  src/plan.ts            plan 模式：无副作用的核对与打印
  src/run.ts             run 模式：门禁序列与真实运行
  src/resume.ts          resume 模式：同一 run、同一账本、把人的话送回 Morgan
  src/lib/{env,lifecycle,readiness,redact,workspace}.ts   从 scripts/three-role-run-02/lib/*.mjs 复制提升
packages/maef-cli/src/…   `maef work-loop plan|run|resume`
schemas/round-spec.schema.json                                run spec 的结构契约（新）
scripts/validate-kit.py                                       新 schema 的正例与反例（计数 13 → 14）
packages/maef-runner/tests/…                                  本包自带测试
```

**三条硬约束**：

1. `scripts/three-role-run-02…13/**` **一份都不动**（不删、不改、不重写）——它们是历史证据。
2. 新包**不得 import** 旧脚本；门禁原语是**复制**过去的，文件头注明「提升自 `scripts/three-role-run-02/lib/<name>.mjs`，原件留档未改」。
3. 范围**不许扩**：不碰 `packages/maef-orchestrator/**`、`packages/maef-gui/src/render-progress.ts`、`plugins/maef-desktop-panel/src/{core-access.ts,main.ts,node-fs.ts}`、依赖与锁文件、`~/.maef/panel-scope.json`、桌面插件注册、Git 写入。

---

## 三、契约：run spec（范围事实的唯一来源）

**完整字段表与可直接落地的 JSON Schema 草案**在 `docs/plans/2026-11-19-owner-decisions-and-runner-build.md` §3.2（负责人 D2 已定：spec 进 `schemas/`）。要点：

- `schema_version`、`run_id`、`project_dir`、`instance_port` / `core_port`、`provider{id,model,credential_env,config_path,native_binary{path,sha256}}`、`limits{budget,wall_clock_ms,request_timeout_ms}`、`materials{config,instance_config,task_input,plan}`、`roles{orchestrator,builder,guardian}`（每个角色 `{read[],write[],commands[],network[]}`）、`evidence_dir` / `temp_root` / `instance_data_dir` / `attempt_ledger`、`instruction_file{path,sha256}` / `hold_instruction_file{path}`、`accepted_risks[]` / `accepted_dependency_exception`。
- `additionalProperties: false`；`schema_version` 枚举 `["0.1.0"]`。
- **绑定对象变了**：`package_digest` 从「四份材料」扩展为「四份材料 ＋ spec」；批准记录仍然必须绑定该轮自己的摘要、范围事实、风险例外与有效期——**机制不变**，只是范围事实的来源从脚本常量变成 spec 文件。

---

## 四、门禁语义必须**逐条等价**（E1–E8）

今天靠人肉对齐的部分，改成一张可测的表。每条都要有**测试**（不是「看着像」）：

| # | 门禁语义 | 今天的出处 | 必须等价的行为 | 测试形态 |
|---|---|---|---|---|
| E1 | 凭据闸门在**账本预留之前** | `run-13-runner.mjs` 的 `onBeforeRun` 顺序 | 凭据不存在 ⇒ **不预留尝试**、不启动任何进程 | 注入缺失凭据 |
| E2 | 端口占用即拒，**不结束外来进程** | `lifecycle.mjs` `isPortFree` / `waitForPortReleased` | 端口被占 ⇒ 拒绝启动，**不得**杀掉占用者 | 占用端口 |
| E3 | 目录归属：对 `run-N` 拒绝 `run-N-execution-*` 族 | `workspace.mjs` `verifyRootChain` | 证据目录必须落在本轮 `evidence_dir` 内 | 越界路径 |
| E4 | 指令文件按**摘要**复原 | `restoreInstructionFile` | 取出前记摘要，复原后摘要必须相等才写回 | 含摘要不符 |
| E5 | 证据导出前**洗白** | `redact.mjs` `redactDeep` / `leaks` | 导出内容不得含秘密；命中即**不写** | 注入假密钥 |
| E6 | 任务书长度闸门 | `TASK_INPUT_MAX_CHARS = 20000` | 超长 ⇒ `plan` 阶段就报，**不浪费一轮尝试** | 超长任务书 |
| E7 | 一次性尝试账本 | `attempt-ledger` | 同一 `run_id` 不得预留两次 | 重复预留 |
| E8 | 摘要绑定 | `package_digest` | spec 与四份材料的摘要必须与批准记录一致 | 改一个字节 |

---

## 五、run-13 取证的**四项必修项**（缺一不可，各配一个可跑的负例）

### 必修一：收尾每一步都要有保护，原始错误必须落进证据文件

run-13 的收尾抛了未捕获异常，而 `safeReason`（`scripts/three-role-run-02/lib/run-02-runner.mjs:115`）只在 `details.safe === true` 时保留原始 message，否则换成固定句 ⇒ **异常的类型、消息、堆栈全部丢失**，进程只留一句固定话和一个退出码，**连一份证据文件都没写出来**。

必须做到：
1. 收尾路径**每一步**都有保护——今天**没有**保护的三处：`openLedger` 的回退分支（`run-13-runner.mjs:865`）、`exportDumps`（`:1719`）、两次 `waitPortReleased`（`:1584` / `:1592`）。
2. 证据文件里必须有**原始**的 `failure{type,message,step,stack}`，不许只留固定句。
3. **写不出证据文件就不许去导 dump**（证据先于 dump）。

### 必修二：写面检查必须重写

今天 `compareFiles`（`run-13-runner.mjs:981-1003`）有四个结构性缺陷：

| # | 现状 | 后果 | 新实现 |
|---|---|---|---|
| 1 | 只遍历 `after` | **被删除的文件永远不被报告** ⇒ 角色删掉禁区文件也报「一切正常」 | 比对集合必须含「`before` 有、`after` 没有」的文件 |
| 2 | 写面目录同时被排除在 `before` 与 `after` 之外 | 写面**内**的写入永远不可见 ⇒ `insideWriteFace` 恒为 0 | 写面内必须可见**并计数** |
| 3 | 只比 `mtimeMs` | 内容变了但 mtime 保留 ⇒ 不可见 | 比**内容摘要** |
| 4 | 比对范围是**整个仓库** | **宿主的任何并发写入都被算成角色的越界**（run-13 里 `verify_write_face` 必然 `ok:false` 的直接原因） | 以「**本轮写面**」为基准集合 |

### 必修三：运行期规则——宿主在 run 活着期间不得写仓库

run-13 期间助手自己写了 6 个仓库文件，**全部被算成了角色的越界**。⇒ 运行器提供「运行期只读」开关：run 活着期间宿主侧写仓库、或跑会落盘的门禁命令（`sop.py sync/check/audit/guard` 会写 `.sop/sync.json` 与 `.sop/state.json`）⇒ **拒绝并记录**，不是默默放过。运行期若必须记事实，写在仓库外。

### 必修四：SOP 的同步指纹必须排除运行期产物目录

同步指纹覆盖全仓库，而活的 run 一直在改仓库 ⇒ `guard` 在运行期间**必然**报「同步记录已过期」。⇒ 指纹排除 `build/three-role-live/**`、db 与其边车文件，或改为「只比对被绑定的那批材料」。

---

## 六、三个命令

```
maef work-loop plan   --spec <file> --approval <file>               # 无副作用核对
maef work-loop run    --spec <file> --approval <file>               # 一次尝试
maef work-loop resume --spec <file> --approval <file> --note "<负责人原话>"
```

**`resume` 进 CLI 就是「人的决定入口」**（闭合 **GAP-11-2**）：今天 `resume` 只在服务层（`packages/maef-orchestrator/src/service.ts:612`），CLI 只有 `start|status`，所以 run-12 只能作废。产品化之后，暂停中的运行可以被人的原话接上——**同一 `run_id`、同一 `work-loop.db`、同一尝试账本、不重跑**。

---

## 七、验收判据

**机械部分（宿主侧独立核对，任一不过 ⇒ 失败即停、保留现场、不自动重试）**：
① 材料摘要绑定（spec 与四份材料的摘要与批准记录一致）；② 写面核对**越界 0**；③ 门禁存在性（凭据 / 账本 / 端口 / 归属 / 指令文件 hold-restore 各一）；④ 秘密不落盘。

**人工部分（必须负责人本人做）**：
① 三个命令的行为是否符合预期（尤其 `resume` 能否把人的原话接回同一 run、同一账本、同一尝试）；② 收尾失败时证据文件是否真的留下**原始错误**；③ 写面检查的四个负例是否都会失败即停；④ `scripts/three-role-run-02…13/**` 是否一字未动。

> **本卡属控制机制 ⇒ 永不判定为低风险，每次都必须由负责人人工验收并签署（R4）。Morgan 不得代签，助手不得代签。**

---

## 八、不做什么

不碰协议/schema 的**必填结构**（那是 `B1-S1-V` 的范围，下一轮）；不碰产品面板与 Core；不改依赖与锁文件；不注册桌面插件；不做 Git 写入；不替负责人签验收；不自举生效（第 N 轮写出的产物只能从第 N+1 轮起生效，R2）。

---

## 九、开工前还缺什么（须负责人书面批准）

1. run-14 的**轮次批准记录**：绑定该轮 spec 的 `package_digest`、写面清单、风险例外、有效期。
2. 新标识 / 新端口（候选 **52290**、**52390**）/ 新尝试账本。
3. 若本轮要一并做 D5（面板图例「编排者」→「摩根」），需把 `plugins/maef-desktop-panel/src/panel-view.ts` 写进该轮 `write_files`。

**参考**：`docs/plans/2026-11-19-harness-productization-and-self-write.md`（设计与七条自举规则、§2.6 必修项）、`docs/plans/2026-11-19-owner-decisions-and-runner-build.md`（契约草案、等价性表、任务书骨架、验收判据）、`docs/reviews/MAEF-run-13-host-side-closure-review.md`（取证全文）、`docs/approvals/2026-11-19-owner-decisions-round-order.json`（负责人六项决定）。
