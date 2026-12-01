# 批合同：run-45（F-21 收口轮 ＋ F-01／F-06 整卡收口）

- 需求组：`RG-2026-11-20-DW`（F-21 ＋ F-18 ＋ F-20 ＋ F-01 ＋ F-06）
- 执行批次：**EB-W5**（run-45）＝F-21 收口 ＋ F-01／F-06 整卡收口；**EB-W6**（run-46）＝F-18／F-20 收口
- 任务卡：`B1-S1-AC`（F-21 修复轮／收口轮）、`B1-S1-Y`（F-01）、`B1-S1-Z`（F-06）
- 轮次：**run-45**，端口 57190／57290，临时根 `maef-run-45`，尝试账本 `run-45-attempt.json`，批准记录 `docs/approvals/2026-11-21-run-45-owner-approval.json`
- 日期：2026-11-21
- 上一轮：**run-44**（EB-W4）正本 `docs/reviews/2026-11-21-run-44-result.md`

---

## 1. 本轮为什么存在

run-44 的宿主侧独立复核结论：**C1／C4／C5／C6 成立**、**R1–R5 全部成立**、**K1–K5 全部成立**；**C2／C3 未成立** ⇒ F-21 未收口。原因是复核者 Claire 交出 `defect_found`，指向 `packages/maef-orchestrator/tests/checkpoint.test.ts` 第 598／637／664 行的 `checkpointScript(false)` 与第 484 行签名 `"plain" | "own" | "foreign"` 不符（`TS2345`）。

根因不在被审实现，而在门禁缺口：`packages/maef-orchestrator/tsconfig.json` 的 `include` 只有 `src/**/*.ts`，**测试目录不在类型门禁内** ⇒ `fail-closed` ⇒ 断言未被证伪、套件仍全绿 ⇒ 缺陷真实但非阻塞。门禁缺口登记为 `R-FIX-109`，**归 `B1-S1-AE`，本轮不修**。

⇒ 本轮＝**一轮三件事**：

1. **F-21 收口**：做那个**已被算清的最小返工**（只改 3 行），取复核者 `approved`，取 Morgan 的 `summarize`。
2. **F-01 收口**：run-44 的 R1–R5 已成立，本轮只需**复现确认不回归**（回归判据 R1′–R5′）并写进收口封。
3. **F-06 收口**：run-44 的 K1–K5 已成立，本轮同样**复现确认不回归**（K1′–K5′）。

## 2. 最小返工的精确范围（不可扩大）

- **唯一可改文件**：`packages/maef-orchestrator/tests/checkpoint.test.ts`。
- **恰好三处**：`checkpointScript(false)` → `checkpointScript("plain")`（第 598、637、664 行）。**不改断言、不删用例、不改任何其他文件。**
- **返工后的期望 sha256**：`d1a42d7299c83d1814bd2b635612c0e4ef2f7d212cc72773ed08b15dfecb43fa`（轮前基线 `20ae06650a6542bd5e3a2165b870665908d3929ad6c419e416d55082aad578fc`，字节 27356 → 27362）。该期望值由宿主离线计算，写在长清单第六节。
- **其余 10 个文件的 sha256 必须逐字等于轮前基线**（长清单第六节给出 11 项基线）。
- 语义说明（供复核者判断，**不是**要求改代码）：`false` 落进 `else` 分支 ⇒ 实跑的是 **foreign**（ack 指向不存在的检查点），**plain 分支从未被覆盖**；改为 `"plain"` 后这三条用例第一次真正覆盖 plain 语义。检查点的**写入**只取决于声明（`decideTrigger`／`notifications`），与 ack 无关 ⇒ 三条用例的断言语义不变。
- **若返工后套件变红**：这是可在本轮内解决的实现问题（见第 6 节 L2），**不得**把 `false` 改回去（改回去等于把 `TS2345` 装回去）。

## 3. 口径裁决（负责人 2026-11-21，转录，`self_signed = false`）

### 3.1 `R-FIX-103`：**已裁决并闭合** — 报告正文上限 3000 → **4000**

- 负责人原话：「如果 3000 确实小了，可以一定程度上放宽一点，比如 4000，核心目标是不要因为这一点大小，而需要重新跑下一趟 run，综合成本会更高。」
- **「报告正文」＝ 报告体 JSON 整串**（不是 `summary`、不是散文、不是证据正本文件）。**上限 4000 字符。**
- `artifacts`／`test_evidence`／`limitations` **不单独设上限**，按整串计。
- 证据正本文件（如 `claire-review.md`）**不计入**正文上限（它是附件）。
- **不因长度新增一趟 run**：长度只作硬上限，超了当场判不合格，不触发重跑。
- **与信封纪律的联动**：整轮信封总量 **≤ 140000** 是本组的纪律；报告正文在整轮里出现 **7 个信封位** ⇒ 报告正文每多 1000 字符 ≈ 整轮多 7000 字符 ⇒ **目标 ≤ 3000 字符**（软目标），**4000 是硬上限**。GATE4 的投影按 **3000** 计算（`report_chars = 3000`）。
- 这**不触碰**信封侧纪律（单封 ≤ 40000、整轮 ≤ 140000）。
- 历史回看：run-41 Claire 整串 4112（旧口径下违约）→ **现在合规**。

### 3.2 `R-FIX-96`：**本轮不扩口径**（负责人裁决：暂不扩，走完这轮再观察）

- F-21 的「只走摘要与索引」**本轮仍只覆盖规则视图**，**不扩**到 `role_profile.output_contract.document`（≈3542 字符/封）、`common_rules`（≈985 字符/封）、**报告正文整份重发**。
- 后果（已知并接受）：合同 A3「单封 ≤ 26000／整轮 ≤ 110000」**目标值本轮作废**，改按实测基线取**保守上限**继续（单封 ≤ 40000、整轮 ≤ 140000、派发 ≤ 7）。
- **不扩口径意味着不动 `packages/maef-orchestrator/src/protocol.ts`**：`project_rule_views[].content` 属 F-10 语义（`R-FIX-91`），无论如何不得碰。
- 深化（报告正文按需取回）留待 F-21 正式收口后另立一轮。

### 3.3 负责人新提的优化：**登记为后续需求项，本轮不改框架**

- 负责人原话：「`defect_found`，应该在本轮里把问题修复，即走正常的 MAEF 的 bug 修复流程，而不应该停止本轮，交会宿主重启下一轮。」
- 这**改变 MAEF 的合同语义**（编排者在复核者报缺陷后应在本轮内发起返工派发并重新送审，而不是 `pause` 收场），属**需求侧**事项，**不在本轮实施**。
- 登记为需求池新条目 **F-22**「复核发现缺陷时本轮内返工」＋ 任务卡 `B1-S1-AF`（`planned`）；排期在 run-46 之后，**不占用本组任何一轮的写面**。
- 本轮**沿用现有语义**：Claire 报 `defect_found` ⇒ 按第 6 节 L2 在本轮内解决；解决不了 ⇒ `pause` 并如实写进 `open_items`。

## 4. 判据（宿主轮末独立复算，不采信角色自述）

### 4.1 F-21 收口判据

| 编号 | 判据 | 复算方式 |
|---|---|---|
| **D1** | `checkpoint.test.ts` 的 sha256 ＝ `d1a42d72…`；**其余 10 个被读文件的 sha256 逐字等于轮前基线** | 三方比对：长清单基线 ／ Leo 报告自算 ／ Claire 自算 |
| **D2** | `pnpm exec vitest run packages/maef-orchestrator/tests` **全绿**；`pnpm exec tsc -p packages/maef-orchestrator/tsconfig.json --noEmit` 与 `pnpm exec tsc -p packages/maef-cli/tsconfig.json --noEmit` **退出码 0** | 读 Leo 报告的 `test_evidence` ＋ Claire 独立复跑（白名单允许） |
| **D3** | Claire 的报告 `outcome` ＝ **`approved`** | 读报告字段 |
| **D4** | Morgan 的最终 `intent` ＝ **`summarize`**（不是 `pause`），且 run `state` ＝ **`completed`** | 读意图与 run 行 |
| **D5** | 卫生零越界：写面变更全在写面内、**越界 0、删除 0、Git 写入 0**、仓库 `AGENTS.md` **逐字复原**（sha `51080ea9198b12b9729ec0260933b575d836220ddeebd7bfa382c91e6a2d98e9`）、**两个端口释放** | 宿主轮末复算（快照／git status／端口） |
| **D6** | 运行期纪律不回归：派发 **≤ 7**、整轮信封总量 **≤ 140000**、单封 **≤ 40000**、派发预算 **≤ 12**；报告体 ≤ **4000**、**目标 ≤ 3000**（按 §3.1 口径） | 账本复算（`envelope-stats.mjs` ＋ 宿主独立复算） |

### 4.2 F-01 回归判据（R1′–R5′，本轮复现）

- **R1′** 账本里出现 `progress.notified`（**恰好 1 条**，含 `checkpoint` 字段）。
- **R2′** 进度通知**不新建派发**（派发行数不因它增加）。
- **R3′** 进度通知**不占预算**（`budget_consumed` ＝ 派发行数）。
- **R4′** 进度通知**不发往编排者**。
- **R5′** 快照 `.maef/work/rounds/<run_id>.json` **有 `progress` 键**且同一 `dispatch_id`＋`message_id` **只记一次**。

### 4.3 F-06 回归判据（K1′–K5′，本轮复现）

- **K1′** `checkpoint.written` **恰好 1 条**，`trigger` 逐字 `compaction`。
- **K2′** 检查点表 **恰好 1 行**，`checkpoint_id` 逐字一致。
- **K3′** Claire 的消息里**恰好 8 条** `handoff_ack`（`item_id` 逐字 h1…h8，`ok` 为布尔）。
- **K4′** `handoff.acknowledged` **恰好 8 条**，`allAcknowledged()` ＝ **true**。
- **K5′** 记检查点与记 ack **不花钱**（不新建派发、不占预算、不新增编排者调用）。

### 4.4 收口封（Morgan 的 `summarize`）必须逐条指向

F-21（F-21 的实现与 D1–D6）、F-01（R1′–R5′）、F-06（K1′–K5′）**各一句「已完成」**，每句**指到一份复核结论**（Claire 报告中的条目），并写明：切分理由、验证方式、限制、未决项。

## 5. 消息与报告形态（写死，形态不合即不合格）

1. **Leo 的第一条消息必须是进度通知 JSON**（**不是**最终答复）：
   `{"kind":"progress","summary":"开工：读长清单与写面，做三行最小返工","checkpoint":"上下文到检查点：交接包八项的来源说明"}`
2. **Claire 的核对记录**：**单独一条消息**，内含 **8 行**、每行**一个 JSON 对象**（`kind` 逐字 `handoff_ack`、`item_id` 逐字 `h1`…`h8`、`ok` 为布尔、`checkpoint_id` 取 `checkpoint-events.mjs` 输出的**真实值**）。
3. **每个角色的最终答复只能是一个 JSON 对象**（报告体），且：报告体整串 **≤ 4000 字符**（§3.1 口径；**目标 ≤ 3000**），`summary` 非空；`artifacts` 每项带 `digest`＝**自己算的** sha256；`ac_refs` 指到 D1–D6／R1′–R5′／K1′–K5′；`test_evidence` 写真实命令与**退出码**；`limitations`／`open_items` 如实写。
4. **派工指令 ≤ 1200 字符**且**一次成型**（被替换的派发白烧整轮预算）。
5. 上一轮出现过「第一条答复不是单个 JSON 对象」⇒ 被框架记 `answer.repair_requested`（`reason = invalid_report`）并**自动 repair 重派**，派发由 4 变 6、整轮信封由 95123 变 123692。**本轮不得重演**。

## 6. 停止条件

- **L1（契约可修）**：本轮内解决，上限 **3** 次。
- **L2（实现缺陷）**：本轮内解决，上限 **3** 次；同一处返工 ≥ 3 次仍不通过 ⇒ 停并如实写进 `open_items`。
- **L3**（必须触碰禁区、必须改任何 `schemas/**`／`policies/**`、必须碰 `packages/maef-runner/**`、必须写 `dist`、超预算、超墙钟）⇒ `pause` 或收口，写清缺什么、需要谁决定。
- **失败即停：保留现场、不重跑、不扩权。**

## 7. 边界（不做）

- 不做 F-18／F-20 的整卡收口（**run-46**）；不做 F-19（不在本组，F-18 的「框架核验覆盖度」留 L3 缺口）。
- 不修 `R-FIX-109`（测试目录纳入类型门禁）——**归 `B1-S1-AE`**；本轮**不得**改 `tsconfig.json`、**不得**新建 `tsconfig.tests.json`。
- 不改 `schemas/**`、`policies/**`、`package.json`、锁文件、`.sop/**`、`docs/**`。
- 不写 `dist`（白名单无 `tsc -b`）；类型检查只用 `--noEmit`。
- 不注册桌面插件；不改 `~/.maef/panel-scope.json`；无 Git 写入／发布／部署／生产访问；凭据只走 `MINIMAX_API_KEY_STARTER`（不读值、不打印、不落盘）。

## 8. 轮次史

| 轮次 | 日期 | 结果 | 结论 |
|---|---|---|---|
| run-44 | 2026-11-21 | `paused`（`orchestrator_pause`） | C1／C4／C5／C6 成立，R1–R5／K1–K5 全成立；C2／C3 未成立 ⇒ F-21 未收口，缺陷＝`checkpoint.test.ts` 三处 `TS2345`（引入变更＝run-43） |
| **run-45** | 2026-11-21 | **`completed`**（退出码 **0**、暂停 0、`run.completed` 1 条） | **D1–D6 全部成立、R1′–R5′ 全部成立、K1′–K5′ 全部成立** ⇒ F-21、F-01、F-06 三张卡收口（`done`／`passed`）。三行最小返工落地（被改文件 sha256 命中期望值 `d1a42d72…b43fa`，其余 10 个被读文件逐字不变）；复核 `approved` ＋ Morgan `summarize`；派发 5／整轮 104157／单封 32888；越界 0、删除 0、Git 写入 0、`AGENTS.md` 逐字复原、两端口释放。**未闭合**：`R-FIX-109`（类型门禁不覆盖 `tests/`）⇒ `B1-S1-AE`；**宿主材料笔误**：本合同第 3.3 节把新需求写成「F-22」，实为 **F-27**（**已随材料进账本，不改已冻结材料**，在复核正本中如实披露） |
