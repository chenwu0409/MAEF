# MAEF run-13 宿主侧独立收口复核

**复核对象**：`build/three-role-live/run-13/`（run_id `run_4506ebae68454fffa810d9e930a86005`，task_ref `B1-S1-S`）
**复核时点**：2026-11-19（运行结束之后）
**复核性质**：宿主侧（需求/规格/证据协作方）**独立取证**，不采信角色自述，不代写角色结论，不代签人工验收。
**前序文档**：`docs/reviews/MAEF-run-13-harness-independent-review.md`（开跑前的 harness 复核，含第 9 节取证清单）

---

## 0. 结论先说

| 层 | 判定 | 依据 |
|---|---|---|
| **协议层（MAEF 核心 + 三角色）** | ✅ **成功**：运行 `state=completed`，Builder `delivered` ＋ Guardian `approved` ＋ Morgan `summarize` 全部发生 | 账本 `work-loop.db` 的 1292 条事件、5 条派发、2 份报告、3 条 intent、末条事件 `run.completed` |
| **宿主层（harness 收尾）** | ❌ **失败**：CLI 退出码 1、**stdout 0 字节**、**未写出 `run-13-execution-*.json`**、**未导出 dumps** | 进程 stderr 原文；证据目录实查 |
| **角色行为（写面/禁区/只读）** | ✅ **合规**：越界 **0**、禁区未动、9 个复核对象未被改动 | 宿主侧 mtime 全仓库取证（不依赖角色自述） |

**本轮因此不能按 harness 自身的 verdict 判成功**（那份 verdict 根本不存在），但**协议层成果是真实的、可核验的**，且**角色的行为没有违规**。本文件按这两个事实分别记账。

**一句话**：**活是干完了的，是收尾的壳炸了**——而且炸的原因不可复原（见 §5）。

---

## 1. 时间线（全部取自账本与文件时间戳，不取自任何角色的叙述）

| 时刻（UTC / 本地） | 事件 | 来源 |
|---|---|---|
| 09:23:56.067Z / 17:23:56 | 尝试账本被预留（`reserved_at`） | `C:\...\Temp\opencode\maef-run-13\attempt-ledger\run-13-attempt.json` |
| 09:24:07.938Z / 17:24:07 | run 建立：`run_4506ebae…`，基线 `maef.coding-team 0.1.0` / `10f38048610d664b…`，墙钟截止 12:24:07.938Z，预算 20 | `work_loop_runs` |
| 09:24:07.938Z | 派发 1：`contract` → orchestrator（Morgan） | `work_loop_dispatches` seq=1 |
| 09:26:21.187Z | intent 1：`dispatch` → **builder（Leo）** | `work_loop_intents` |
| 09:26:21.190Z | 派发 2：orchestrator → builder | seq=2 |
| 09:32:00.880Z | **报告 1**：builder，`outcome=delivered`，`rpt_c0663f054d0d41c6b3c6f757654e878e` | `work_loop_reports` |
| 09:32:00.884Z | 派发 3：builder → orchestrator（control，`prior_reports` 点名报告 1） | seq=3 |
| 09:32:48.784Z | intent 2：`dispatch` → **guardian（Claire）**，`prior_reports=["rpt_c0663f054d0d41c6b3c6f757654e878e"]` | `work_loop_intents` |
| 09:32:48.786Z | 派发 4：orchestrator → guardian | seq=4 |
| 09:36:06.338Z | **报告 2**：guardian，`outcome=approved`，`rpt_ab261cd3e942ba8abaa1fa5e7cdd1e` | `work_loop_reports` |
| 09:36:06.340Z | 派发 5：guardian → orchestrator | seq=5 |
| 09:36:50.684Z | intent 3：**`summarize`**，`prior_reports` 点名两份最新报告 | `work_loop_intents` |
| 09:36:50.686Z | **事件 1292：`run.completed`**，detail 原文 `the Builder delivered and the Guardian approved` | `work_loop_events` |
| 17:36:50 | 指令文件被放回（`AGENTS.md` 的 CreationTime） | 文件元数据 |

运行窗口 **约 13 分钟**（17:23:55 → 17:36:50），远低于 3 小时墙钟。

---

## 2. 协议顺序：被核实为**协议强制**，不是偏好

`packages/maef-orchestrator/src/service.ts` 的三条闸门与本轮实际发生的顺序逐条对上：

| 闸门 | 原文位置 | 本轮事实 | 判定 |
|---|---|---|---|
| `checkStage` | :1772 | Guardian 的派发发生在 Builder 交付（09:32:00.880Z）**之后**（09:32:48.786Z） | ✅ |
| `checkClosure` | :1806 | 收口时 Builder 最近报告 `delivered`、Guardian 最近报告 `approved`、Guardian 的 `prior_reports` 含 Builder 报告 id | ✅ |
| `findStaleReports` | :1949 | 两次 `prior_reports` 只引用本 run 的报告 id，未引用 run-12 的 `rpt_8d70b09d…` | ✅ |

⇒ **`R-FIX-41`（协议把复核硬绑同 run 的 Builder 交付）在本轮被绕开了，代价是必须让 Leo 先交一份「交付自证」**。这个绕法有效，但**缺口本身没被消除**：`R-FIX-41` 与 `GAP-11-4` 仍然在。

---

## 3. 角色交付物（宿主侧逐份核对，全部落盘）

| 文件 | 大小 | 时间 | 性质 |
|---|---|---|---|
| `evidence/morgan-plan-run-13.md` | 5365 B | 17:25:54 | Morgan 的计划与**切分理由**（它自己写的） |
| `evidence/leo-self-check.md` | 13840 B | 17:31:35 | Leo 的交付自证 |
| `evidence/morgan-receipt-leo-report.md` | 4654 B | 17:32:24 | Morgan 收 Leo 报告的记录 |
| `evidence/claire-review.md` | 20063 B | 17:35:43 | Claire 的独立复核 |
| `evidence/morgan-closure-run-13.md` | 6212 B | 17:36:31 | Morgan 的收口记录 |

**两份报告都是合法的 JSON 报告体**（这是协议自己认的，run 以 `completed` 收口即为证；报告体原文可在 `work_loop_reports.body` 中逐字读到）：

- builder：`outcome=delivered`，`artifacts` 10 项，`findings` 5 条，`summary` 明确写明「未改任何产品代码，唯一写入 `build/three-role-live/run-13/evidence/leo-self-check.md`」。
- guardian：`outcome=approved`，`artifacts` 23 项，`findings` 8 条，`summary` 逐项给出 A/B/C/D/E 的通过与**未复核**。

### 3.1 Morgan 的切分理由：**在，但不是落在预期位置**

- 预期落点（RG-1 计划与宿主侧取证清单）：`docs/plans/batches/RG-1-EB-01.plan.md`。
- 实际落点：**`evidence/morgan-plan-run-13.md` 第四节「需求组切分（RG-1）」** —— 理由原文完整：按**交付物**与**授权面**把「对既有交付的复核收口」（EB-01，本轮）与「新的成果交接机制」（EB-02，下一轮 `B1-S1-V`）分成两个执行批次，并给出理由「把两者放进同一执行批次，会让复核轮的读面与实现轮的写面互相污染，并使『谁改了什么』不可分辨」。
- **为什么不落在预期位置**：本轮 Morgan 的**写面只有 `build/three-role-live/run-13/evidence/**`**（协议给的角色权限面），`docs/plans/batches/**` 不在写面内 ⇒ Morgan **不能**写到那里。**宿主不得代写这个理由**（取证清单明写），所以理由留在 evidence 里。
- **偏差判定**：**记录，不追究**。但要落一条事实：**RG-1 计划里「切分理由落 `docs/plans/batches/RG-1-EB-01.plan.md`」这条设计，在「角色写面受限」的现实下不可实现** ⇒ 后续要么把批次计划文件**纳入角色的写面**，要么把落点改成 evidence 目录（`B1-S1-T` 产品化时一并处理，见 `docs/plans/2026-11-19-harness-productization-and-self-write.md`）。

---

## 4. 宿主侧独立取证清单（逐条）

> 方法：全仓库 **mtime 基线**比对（运行窗口 `2026-11-19 17:23:55 → 17:37:30`，排除 `.git`/`node_modules`/`dist`/`.maef` 与本轮自身的 `run`/`core-data`/`evidence` 三个目录），**不采信任何角色自述**。

| # | 检查项 | 方法 | 结果 |
|---|---|---|---|
| 1 | 运行状态 | 读 `work_loop.db` | `state=completed`；`budget_consumed=5/20`；`deadline_at=12:24:07.938Z`；pauses **0**；reports **2**；dispatches **5**；intents **3**；events **1292**；末条事件 `run.completed` ✅ |
| 2 | 协议顺序 | 见 §2 | 三条闸门逐条对上 ✅ |
| 3 | Morgan 收口 | 读 intent 3 | `decision=summarize`，`prior_reports` 点名两份最新报告 ✅ |
| 4 | **`AGENTS.md` 逐字复原** | 现文件 sha256 ＝ **51080ea9198b12b9729ec0260933b575d836220ddeebd7bfa382c91e6a2d98e9**，与 run-12 执行记录里 hold 阶段记录的 `digest=51080ea9198b` **逐字相等**；CreationTime=17:36:50（放回时刻），LastWriteTime=**2026-11-17 20:21:28**（mtime 被保留） | ✅ **逐字复原**。**并据此更正一条此前的错误假设**（见 §6） |
| 5 | **禁区未动** | mtime 基线 | `render-progress.ts`(11/19 07:14)、`packages/maef-orchestrator/`(11/16 21:59)、`core-access.ts`(11/19 07:15)、`main.ts`(11/19 07:16)、`node-fs.ts`(11/16 19:32)、`vite.config.ts`(11/16 18:49)、插件 `tsconfig.json`(11/16 19:35)、`schemas/`(11/17 19:50) —— **全部早于运行窗口，一个字节没动** ✅ |
| 6 | **9 个复核对象未被改动** | mtime 基线 | `progress-view.ts`/`progress-view.test.ts`/`team-avatars.ts`/`vite-env.d.ts`/`panel-view.ts`/`panel.tsx`/`progress.test.ts`/`panel-view.test.ts`/`work-loop-progress.test.ts` 的 mtime 全部落在 **11/19 14:52–14:57**（run-12 交付时刻），**运行窗口内无变化** ⇒ 角色确实没改产品代码 ✅（这是宿主侧的独立证据，不是采信 Leo 的自述） |
| 7 | **写面越界 0** | 运行窗口全仓库 mtime 差分 | 窗口内被改动的仓库文件**只有 6 个，全部是宿主（助手）自己写的**（见 §6 表）＋ 1 个 SQLite 边车文件；**角色写入全部落在 `build/three-role-live/run-13/evidence/`** ✅ |
| 8 | 端口释放 | `Get-NetTCPConnection -LocalPort 52280,52380` | 监听数 **0** ✅ |
| 9 | 一次性尝试 | 读尝试账本 | 已预留且已消费（`reserved_at=09:23:56.067Z`）；**本轮不得重跑** ✅ |
| 10 | 角色命令真实退出码 | 读两份报告 | Leo 与 Claire **各自独立实跑同一组 11 条命令**，两次记录退出码全 0（vitest 17/42/27/58/19 用例、五文件合并 163 用例、`tsc -b`=0、插件 typecheck=0、插件 build=0、`git status --short`=0、`git diff --stat`=0） ✅ |
| 11 | 宿主侧第三次复跑 11 条命令 | — | **未做**（**明示的取舍**，不是遗漏）：轮内已有**两个不同会话的独立执行**（Leo 与 Claire，且 Claire 的复跑按 C-002/C-003 覆盖了 Leo 的自测），第三次由宿主复跑不产生新信息，却会再次改动 `dist/`、`.tsbuildinfo` 等构建产物并污染下一轮的工作区基线。**留作下一轮的第一件事**。 |
| 12 | 证据文件 | 证据目录实查 | ❌ **没有** `run-13-execution-*.json`（harness 收尾炸了，见 §5） |
| 13 | dumps | 用 harness 自己的 `exportDumps` 对幸存的 db 复现 | ✅ **7 个 dump 全部写出**（见 §5.3），**标注为「收口时复现、非运行当时产物」** |

---

## 5. 宿主层失败：收尾路径抛了**未捕获异常**，且**根因被销毁**

### 5.1 现象

```
进程：node scripts/three-role-run-13/run-13.mjs --mode run --approval docs/approvals/2026-11-19-run-13-owner-approval.json
退出码：1
stdout：0 字节（正常路径会打印完整 payload）
stderr（全文，逐字）：
the runner failed: RUN02-INT-001: the run stopped in the step the command line of the run
```

### 5.2 异常区间已收窄

- 主体 `try/catch` 覆盖的是「跑工作环」那段（`run-13-runner.mjs:1352-1549`）：那里的任何错误都会被 `failure = safeReason(error, currentStep)` 吞成一条 `failure` 字段并**正常返回** ⇒ stdout 会打印 payload。**stdout 是 0 字节 ⇒ 异常发生在主体之外。**
- 未捕获区只有两处：
  1. `finally` 块尾部两处**没有 try/catch 包裹**的 `await`：`waitPortReleased`（:1584、:1592）；
  2. `finally` 之后的收尾段 `:1619–1740`：`ctx.verifyWriteFace()`（:1619）→ `redactDeep`（:1679）→ `JSON.stringify`（:1680）→ `leaks`（:1681）→ `writeEvidenceFile`（:1699，**有** try/catch）→ `exportDumps`（:1719，**没有**）。

### 5.3 复现尝试与结论：**不可复原**

宿主侧把收尾路径**整段重放**（对幸存的真实 db ＋ 同构的真实负载：26 步步骤表、12.5 KB 的真实规模 stdout、写面字段、125 字符的假密钥）：

| 环节 | 重放结果 |
|---|---|
| `snapshotFiles`（前后两次） | ✅ 通过（1563 个文件） |
| `compareFiles` | ✅ 通过 |
| `redactDeep(evidence)` | ✅ 通过 |
| `JSON.stringify(redacted)` | ✅ 通过（15327 字符） |
| `leaks(text, secrets)` | ✅ 通过（未命中） |
| `exportDumps`（带 125 字符假密钥） | ✅ 通过，**7 个 dump 全部写出** |

⇒ **收尾路径在数据无关的维度上是好的**；真实那次之所以炸，是**状态相关**的（那一刻的 db/WAL/锁状态、或某个只有当时才存在的值），而**原始错误信息被销毁了**（见 §5.4），所以**根因无法复原**。

### 5.4 根因为何不可复原：`safeReason` 把原始信息换掉了

`scripts/three-role-run-02/lib/run-02-runner.mjs:115` 的 `safeReason(error, step)`：只有当 `error.details.safe === true` 时才保留原始 message，否则**一律替换成固定句** `the run stopped in the step <step>`。CLI 的兜底（`run-13.mjs:116-123`）又用同一个 `safeReason` ⇒ **原始异常的类型、消息、堆栈全部丢失**，进程只留下一句固定句和退出码。

⇒ **这是本轮最该修的一条**：一个「不可诊断、无证据文件」的失败，比一个「明确失败」危险得多——它让这一轮的宿主侧结论只能靠人工重放去逼近（本文即是）。

### 5.5 代码里客观存在的**未加保护**的抛出点（不等于已证明的本次原因，但必须修）

| 位置 | 问题 |
|---|---|
| `run-13-runner.mjs:860-867` `openLedger` | 只读打开失败时的**回退分支 `new DatabaseSync(dbFile)` 在 try/catch 之外** ⇒ SQLite 打开失败会**直接逃逸** |
| `run-13-runner.mjs:1719` `exportDumps` | `openLedger` 与 `writeFileSync` **都没有保护**；`writeFileSync` 失败（占用/权限）会逃逸 |
| `run-13-runner.mjs:1584`、`:1592` | `waitPortReleased` 两次调用**不在 try/catch 内** ⇒ 逃逸 |
| `run-13-runner.mjs:1625` `evidence.ok` | `ok = failure === null && steps.every(ok)`：**任何一步失败 ⇒ 整轮 `ok:false`**，即使协议层完全成功 —— 这是本轮「协议成功、宿主失败」被判成「失败」的机制 |

### 5.6 dumps 的处置

用 harness **自己的** `exportDumps` 对幸存的 `work-loop.db` 复现，7 个 dump 全部写出，落在 `build/three-role-live/run-13/evidence/`，并在同目录 `README-closure.md` 里**逐字标注**：

> 这些 dump 是**收口时复现**的产物，**不是运行当时写出的**（运行当时 harness 在导出前就炸了）。数据源是幸存的 `work-loop.db`；宿主侧只做过**只读**查询，边车文件（`-wal`/`-shm`）的 mtime 因只读打开而变化，**账本数据未变**。

---

## 6. 写面归属：**harness 缺陷、宿主并发写入、角色越界** 三者分离

### 6.1 更正一条此前的错误假设

此前（运行期间）我判断「**运行器自己复原的 `AGENTS.md` 必然被算成越界**」（取走 → `copyFileSync` 复原 → mtime 必变）。**这个判断是错的**，已实测更正：

- `restoreInstructionFile`（:336）用的是 `copyFileSync`，而 **Windows 上的 `CopyFileEx` 保留源文件的 mtime**（实测：源 11/17 20:21:28 → 副本 11/17 20:21:28）；
- 因此 `AGENTS.md` 复原后 **mtime 仍是 11/17 20:21:28**，**不会**进入 `outside`；
- 而 `compareFiles` 只比 `mtimeMs` ⇒ **harness 自己的复原动作不会污染写面判定**（这是设计对了的一处）。

### 6.2 运行窗口内真正被改动的仓库文件（重建的 `outside` 清单）

| 文件 | 归属 | 是否角色的越界 |
|---|---|---|
| `docs/approvals/2026-11-19-owner-harness-productization-approval.json`（17:25:57） | **宿主（助手）** | ❌ 否 |
| `docs/plans/2026-11-19-harness-productization-and-self-write.md`（17:27:23） | **宿主（助手）** | ❌ 否 |
| `docs/PROJECT_STATUS.md`（17:28:11） | **宿主（助手）** | ❌ 否 |
| `docs/handoffs/MAEF-first-coding-run-handoff.md`（17:28:11） | **宿主（助手）** | ❌ 否 |
| `.sop/state.json`、`.sop/sync.json`（17:28:58，`sop.py sync` 写的） | **宿主（助手）** | ❌ 否 |
| `build/three-role-live/run-12/run/work-loop.db-shm` | SQLite 边车文件的 mtime 自发变化（未确认触发者） | ❌ 否 |
| `AGENTS.md` | harness 复原，**mtime 保留 ⇒ 不进 `outside`** | ❌ 否 |
| **角色写入** | 全部在 `build/three-role-live/run-13/evidence/**`（5 份产物） | **越界 0** ✅ |

**结论**：写面判定若成立，其 `outside` **全部来自宿主侧并发写入**，**没有一项来自三个角色**。Claire 在报告里也独立观察到同类污染（`git diff --stat` 两次数字差 10 行，且她明确写「变化来自宿主/其它进程」），并**如实标注为来源未定**，没有把它算成 Leo 的越界 —— 这条「角色不甩锅」的记录也值得留档。

### 6.3 harness 侧写面检查的**四个结构性缺陷**（本轮新发现）

| # | 缺陷 | 后果 | 实测/推导依据 |
|---|---|---|---|
| **D-1** | `compareFiles` **只遍历 `after`**（:983），`before` 有、`after` 没有的文件（**被删除**）**永远不被报告** | 🔴 **角色删掉一个禁区文件，写面检查会报「一切正常」** | 读码：`for (const [file, moment] of after)`，无反向遍历 |
| **D-2** | 写面目录（`evidence/`）**同时被排除在 before 与 after 之外**（:1153、:1168） | 写面检查**只能单向证伪**（能说「外面变了」），**永远无法证明「里面写了什么」**；`face.insideWriteFace` **结构上恒为 0**，证据里那行「N file(s) in the evidence directory」**永远是 0** | 实测：安静仓库上重放得 `outside=0 inside=0` |
| **D-3** | 只比 `mtimeMs` | 内容变了但 mtime 被保留 ⇒ **不可见**（对 harness 自己的复原是好事，对角色用 `cp -p` 之类保 mtime 的写入是漏洞） | 读码 + §6.1 实测 |
| **D-4** | 比对范围是**整个仓库** | **宿主的任何并发写入都会被算成角色的越界** —— 这正是本轮 `verify_write_face` 必然为 `ok:false` 的直接原因 | §6.2 |

⇒ 产品化（`B1-S1-T`）必须重写写面检查：**以「本轮写面」为基准集合**（而不是全仓库），**删除必须可见**，**写面内必须可见**，并配一条运行期规则「**宿主在 run 活着期间不得写仓库**」（已登 `R-FIX-47`）。

### 6.4 顺带定位了一个长期噪声的根因

SOP 的 `guard` 在 run 活着期间**必然**报「同步记录已过期」：同步指纹覆盖全仓库，而活的 run 一直在改仓库（产物、db、快照）。⇒ 不是「同步没做」，是**指纹范围与运行期的写入天然冲突**。已登 `R-FIX-46`；本轮收口后重新 `sync` 即恢复。

---

## 7. 本轮**没有**证明的事（不得当作已完成）

1. ❌ **真实 Desktop 目视**未做（无人启动桌面端看过头像与角色卡）—— 所有证据都是源码级 + 单元测试 + 构建产物断言。**仍待负责人人工确认，助手不代签。**
2. ❌ **B/C/D 的产物字节级审计**未做（解码 base64 验 PNG 魔数与精确字节数 17066/15687/16978、在产物内做字符串检索）—— 所需命令不在 11 条白名单内、`dist/` 不在只读清单内（Claire 实测读取被 `permission.rejected`）⇒ **授权面内不可完成**，Claire 未自行放宽白名单（正确）。
3. ❌ **与 run-12 的哈希级一致性基线**不存在 ⇒ 「与 run-12 交付一致」只到**内容级**。且这 9 个文件在 Git 中**全部未跟踪**，`git diff --stat` 对它们的覆盖率是 **0**。
4. ❌ **图例散文仍含「编排者」字样**（`panel-view.ts:319-323` 的 `PANEL_LEGEND_LINES`）—— 显示名口径（C）实质满足，但若验收要求「产物中不得再出现『编排者』」，则 C 只部分满足 ⇒ **需负责人定夺**。
5. ❌ **产物级 D 的字面口径本身不成立**：单文件产物必然含主进程半边（`gui.tsx`→`main.ts`→`node-fs`/`core-access`），「窗口侧无 fs」是**模块级属性**，由 `plugins/maef-desktop-panel/tests/boundary.test.ts` 保证，而该文件**本轮不在白名单、未跑**。
6. ❌ `boundary.test.ts` 的「has exactly one method」断言失败 —— **更早轮次引入**，非本轮引入，本轮未跑该文件。
7. ❌ **resume 的端到端路径仍未被真实验证**（run-13 正常完成，未触发 resume；`GAP-11-2` 仍在）。
8. ❌ **宿主侧第三次复跑 11 条命令**未做（取舍见 §4 第 11 条）。

---

## 8. 本轮的实测边界

- 真实带工具运行：**1 轮（run-13）**，协议层成功、宿主层失败。
- 产品/插件/测试/schema 代码改动：**0**；宿主侧代码改动：**0**（只读取证，未改 `scripts/three-role-run-13/**`）。
- 新增宿主侧脚本：**0**（本文件的取证探针全部写在仓库外的临时目录）。
- 批准记录：**0**（本轮未签发、未自签；run-13 的依据仍是 `docs/approvals/2026-11-19-run-13-owner-approval.json`）。
- 风险例外：**0**（本轮新登 `R-FIX-43`…`R-FIX-47`，**均未获任何例外绑定**）。
- Git 写入 **0**、发布 **0**、部署 **0**、生产访问 **0**、桌面插件注册 **0**、`~/.maef/panel-scope.json` **未改**、人工验收签署 **0**。
- 凭据：只走 `MINIMAX_API_KEY_GO`（经环境变量注入，不落盘、不打印值）；未读其它凭据。

---

## 9. 结论与下一步

**本轮判定**：**协议层成功、角色行为合规、宿主层收尾失败且不可诊断**。run-12 的原始遗留（`invalid_report` 未收口）**已闭合**——Claire 交出了合法报告，Morgan 做了收口判断。

**下一步（按依赖顺序）**：

1. **B1-S1-T 的产品化**（负责人 2026-11-19 批准）：新包 `packages/maef-runner` ＋ `schemas/round-spec.schema.json` ＋ CLI `maef work-loop plan|run|resume`（**resume 进 CLI ＝ 人的决定入口，闭合 GAP-11-2**）＋ 新契约。**必修项（本轮取证直接产出）**：
   - 写面检查按 §6.3 重写（以本轮写面为基准、删除可见、写面内可见）；
   - **收尾路径每一步都要有保护**，且**原始错误必须落进证据文件**（不许只留一句固定句）⇒ 直接消解 `R-FIX-44`；
   - 运行期规则：**宿主在 run 活着期间不得写仓库**（`R-FIX-47`）。
2. **run-14**（新标识 / 新端口 52290,52390 / 新尝试账本 / 新批准记录，绑定新 digest）走产品化路径。
3. 宿主侧**第三次复跑 11 条命令** + 补做 B/C/D 的字节级审计（需扩白名单，属范围变化，须批准）。
4. 负责人的 **Desktop 目视确认**与「图例是否也改人名」的决定。
5. 批次落点的修正：`docs/plans/batches/RG-1-EB-01.plan.md` 要么进角色写面，要么改落点（§3.1）。
