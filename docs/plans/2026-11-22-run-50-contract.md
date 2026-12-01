# run-50 合同（EB-W10 · `B1-S1-AF` · F-27 **运行期观察轮**）

- 轮次：**run-50**（`base_run = run-49`）。任务卡：**`B1-S1-AF`**。需求组：`RG-2026-11-20-DW`。执行批次：**EB-W10**。
- 日期：2026-11-22。定案人：**Morgan**（依负责人 2026-11-19／2026-11-20 的**常设授权**：「以后都是授权给你，并由Morgan定夺，不用再问我了」）；宿主（OpenCode）只**备料、跑门禁、留证、轮末独立复算**，不代写实现、不代签人工验收、不代写复核结论。
- 长清单：`build/three-role-live/run-50/core/run-50-core.md`（写面、禁区、只读面、命令白名单、intent 形态硬约束、逐角色交付）。任务书：`build/three-role-live/run-50/tasks/task-input.md`。
- 上一轮正本：`docs/reviews/2026-11-21-run-49-result.md`（run-49＝实现轮）。

---

## 1. 本轮是什么（背景，逐条有出处）

1. **需求 F-27（负责人 2026-11-21 书面，逐字）**：「defect_found，应该在本轮里把问题修复，即走正常的MAEF的bug修复流程，而不应该停止本轮，交会宿主重启下一轮。」
2. **run-49（实现轮）已完成并经宿主侧独立复核**（正本 `docs/reviews/2026-11-21-run-49-result.md`）：实现面**恰好 2 个文件变**（`packages/maef-orchestrator/src/service.ts` ＋ `packages/maef-orchestrator/tests/workflow.test.ts`），编排器套件 **399 → 404 passed／1 skipped**（＝**恰好 +5** 条必测用例），CLI 套件 **129 → 129**，既有 **25** 条 `it` 一条未删、断言一条未改，两个事件 kind `rework.dispatched`／`rework.exhausted` 在源码存在，**角色写面外落盘 0**、**Git 写入 0**、协议面零改动。
3. **但 run-49 不构成 F-27 收口**：轮以退出码 1、`state = paused`（`reason = incomplete_stream`，**复核者 Claire 的输出流因 token 窗口耗尽而中断**）收尾 ⇒ **没有复核结论、没有 `summarize`**；且**运行中的 Core 用的是旧的 `dist`** ⇒ 轮内**无 `rework.*` 事件** ⇒ **F-27 的运行期效果至今未被证明**。
4. **run-50 的唯一职责**：在**真实一轮**里走通「复核报缺陷 ⇒ **本轮内**派返工 ⇒ 再送审 ⇒ `approved` ⇒ `summarize`」，并把这条链**钉进两条专属用例**。

---

## 2. 本轮的前提（宿主已在开跑前完成）

1. **宿主已重建 `dist`**：`pnpm run build` 退出码 **0**（`tsc -b tsconfig.build.json`）；`packages/maef-orchestrator/dist/service.js` 内容变化，实测含 `rework.dispatched` ×2、`rework.exhausted` ×1、`MAX_REWORK_ROUNDS` ×5、`rework_exhausted` ×4 ⇒ **本轮运行中的 Core 用的是 run-49 的实现**。`dist/` 在 `.gitignore` 内，不进 Git 面。
2. **额度已探**（`R-FIX-107` 未闭合）：`/models` 200 ＋ 一次小调用 200；凭据只从环境读，**值未打印、未落盘**。
3. **账本更新在开跑前完成**：`.sop/tasks.json` 的 run-50 状态**已在开跑前**回填 ⇒ **轮窗口内宿主对仓库（含账本）零写入**（run-49 的 `R49-3` 就是宿主在轮内写账本，本轮不再重演）。
4. **`R-FIX-115` 已在本轮落地**（见第 3 节定案⑥）。

---

## 3. Morgan 的定案（run-50）

### 定案①（轮次性质）

run-50 是 **F-27 的运行期观察轮**：**不改协议面、不改 `schemas/**`、不改返工语义**。本轮**允许**改动的实现面只有两个文件（`service.ts`、`workflow.test.ts`），且**只有阶段二的返工真的暴露了实现缺陷时**才允许改 `service.ts`；阶段一**只**改测试文件。

### 定案②（整卡验收：四条 AC）

复核者按**整卡**验收（**不是**按阶段验收）；宿主轮末独立复算同四条。

- **AC-50-1（运行期返工链）**：本轮账本证明——复核者交 `defect_found`（或 `needs_rework`）⇒ 编排者**在本轮内**派构建者返工（信封 `kind = "assignment"`，`prior_reports` **整段等于**该控制消息最外层的 `required_reports` 且**含**那份缺陷报告）⇒ 事件 **`rework.dispatched` ≥ 1**（`target_role = "builder"`）⇒ 构建者交出**新**报告 ⇒ 复核者交 **`approved`** ⇒ 编排者 **`summarize`** ⇒ run **`state = "completed"`**；**`rework.exhausted` 不出现**；**暂停 0**。
- **AC-50-2（两条专属用例）**：`packages/maef-orchestrator/tests/workflow.test.ts` **新增**两条 `it`，**不得删改既有 `it` 的断言**：
  - **① 返工计数不随服务重建而变**：同一本账本（同一 `runDir`）上**第二个独立的 `WorkLoopService` 实例**（＝宿主重建）对**已用尽 2 次返工**的运行再请求返工时，**仍**得到 reason **逐字** `rework_exhausted` 的暂停——**若计数只存在进程内存，第二个实例会放行**，故此断言正是「计数从账本推导」的可观测证据。
  - **② 重建路径（`planNext`）仍写返工事件**：当编排者的返工派发是由**宿主重建后的 `planNext` 路径**产生（而不是由正常答复路径产生）时，账本里**仍**出现 `rework.dispatched`，其 `review_report_id` **指向那份 `defect_found` 复核报告**、`target_role = "builder"`。
  - 两条都必须有**可数的 `expect`**；「只有标题没有断言」**不算成立**。
- **AC-50-3（零协议面改动 ＋ 卫生）**：`schemas/**`、`packages/maef-orchestrator/src/{protocol,types,task-contract,store,contracts,attribution,checkpoint,baseline,project-rules}.ts`、`policies/**`、根 `package.json` 与锁文件**逐字未变**；**角色写入全部落在写面内**（写面外落盘 0）；删除 **0**；`AGENTS.md` 复原；两端口释放；**Git 写入 0**；**`packages/*/dist/**` 轮内零变更**。
- **AC-50-4（形态纪律）**：每份 `decision = "dispatch"` 的 intent **只写**契约允许的 **9** 个字段（`known_state`／`unknown_effects`／`next_steps`／`evidence` 四个 pause 专用字段**一律省略**）；**`intent.accepted` ＝ 意图总数**；**两份报告体整串均 ≤ 4000**（目标 ≤ 3000）。

### 定案③（两阶段交付——本轮**故意**分两段，**已对三角色明写**）

1. **阶段一**（Morgan 的第一条派工指令）：Leo **只**交付 **AC-50-2①**；**AC-50-2② 明确不在阶段一的范围内**。
2. **阶段一的复核**：Claire 按**整卡**核对 ⇒ **AC-50-2② 缺失**、**AC-50-1 的运行期链尚未成立** ⇒ 复核结论**必然**是 **`defect_found`**。**这是真实的未完成（卡片要求两条，阶段一只有一条），不是编造的缺陷，也不是「为了让返工发生而制造的缺陷」。** 本卡的阶段划分对三角色**完全公开**（长清单第八节、任务书第一节、合同本节），复核者知道整卡要求什么，因此它的 `defect_found` 是**如实**结论。
3. **阶段二（返工派发，在本轮内）**：Morgan 用 `decision = "dispatch"` ＋ `target_role = "builder"` 派**返工**（**不是 `pause`**——这正是 F-27 的要求本身）⇒ Leo 交付 **AC-50-2②**（以及阶段一暴露的真实实现缺陷，若有）⇒ Claire 第二次复核（整卡）⇒ **`approved`** ⇒ Morgan **`summarize`** 收口。
4. **本轮不得以 `pause` 收场**；若 Morgan 在阶段一之后 `pause`，则 **F-27 的运行期效果本轮未被证明**，须在报告与收口封里如实写明。

### 定案④（返工派发的形态：沿用 run-49 第 3 节八项定案，**不改形态**）

复用 `decision = "dispatch"` ＋ `target_role = "builder"` ＋ `instruction` ＋ `prior_reports`；派出去的信封仍是 `kind = "assignment"`；**不新增任何顶层字段 ⇒ 不改 `schemas/`**。`prior_reports` **必须整段等于**该控制消息最外层的 `required_reports`（＝**最新构建者报告** ＋ **最新复核者报告** 两份，**顺序照抄**；缺一份或顺序错 ⇒ 框架按 `invalid_intent` 拒绝，**不要**猜）。`instruction` **必须**写清：复核者报了什么缺陷、这次要补什么、AC-50-2② 的验收点是什么。

### 定案⑤（轮次信封预算；依常设授权修订，理由留痕）

- **整轮信封总量 ≤ 180000**（run-49 为 140000；本轮比 run-49 多走一整轮「构建→复核」，**必须**留出余量，否则返工链会在体量门禁上被掐断）。
- **单封 ≤ 40000**（不变）。
- **派发 ≤ 10 封**（run-49 任务书已是 10 封口径；本轮预期 **9 封派发 + summarize**）。
- **报告体 ≤ 4000**（目标 ≤ 3000）（`R-FIX-103` 口径不变；run-49 的 `R49-1` 就是构建者交了 4244 字符的报告体——本轮**两份报告体都必须 ≤ 4000**）。

### 定案⑥（`R-FIX-115` 的落地：白名单与「`dist/**` 零变更」自洽）

run-49 的缺陷 `R49-2`＝**宿主备料**：`packages/maef-orchestrator/tsconfig.json` 声明了 `"tsBuildInfoFile": "dist/.tsbuildinfo"`，白名单里的 `tsc --noEmit` 因此**机械重写** `dist/.tsbuildinfo`（实测 mtime 变化），与「`dist/**` 零变更」互相矛盾。**处置**：本轮白名单里的类型检查**改为**

```
pnpm exec tsc -p packages/maef-orchestrator/tsconfig.json --noEmit --tsBuildInfoFile build/three-role-live/run-50/evidence/tsbuildinfo-orchestrator.json
pnpm exec tsc -p packages/maef-cli/tsconfig.json --noEmit --tsBuildInfoFile build/three-role-live/run-50/evidence/tsbuildinfo-cli.json
```

⇒ 产物落在**本轮写面内**，`packages/*/dist/.tsbuildinfo` 的 **mtime 不变**（宿主已实测：两处均 `true`）⇒ 「`dist/**` 零变更」与白名单**自洽**，角色**不再**因执行白名单原串命令而越界。（`--incremental false` **不可用**：composite 工程报 `TS6379`。）宿主**轮前已跑过一次**类型检查（基线退出码 0），**轮后再跑一次**并把结果记进正本。

### 定案⑦（判据 E1′–E6′：宿主轮末独立复算，不采信角色自述）

| 判据 | 内容 |
|---|---|
| **E1′** | 运行期事件 `rework.dispatched` **≥ 1**，其 `target_role = "builder"`、`review_report_id` **指向那份 `defect_found` 复核报告** |
| **E2′** | 返工后有**新**报告：构建者报告 **≥ 2** 份，第二份对应**返工**派发 |
| **E3′** | 再送审取得 **`approved`**：复核者报告 **≥ 2** 份，第二份 `outcome = "approved"` |
| **E4′** | 收口：`summarize` 收口封存在、run **`state = "completed"`**、`run.completed` **1** 条、**暂停 0** |
| **E5′** | **`rework.exhausted` 不出现**（本轮只走一次返工，不该触顶） |
| **E6′** | 卫生：**角色**写面外落盘 **0**、删除 **0**、禁区零变更、`AGENTS.md` 复原、两端口释放、**Git 写入 0**、**两份报告体均 ≤ 4000**、`packages/*/dist/**` 轮内零变更 |

**E1′–E6′ 全部成立 ⇒ F-27 收口**（宿主在正本里逐条写明成立／不成立与证据；不成立则如实写不成立）。

### 定案⑧（明确排除出判据的项——**不得判为缺陷**）

1. **F-19 依赖项**（「框架核验覆盖度」、「写侧拒绝路径证据」）＝L3 缺口，不在本组。
2. **`R-FIX-109`**（类型门禁不覆盖 `tests/`）⇒ 本轮**新增用例的类型正确性未经类型门禁证明**，须如实写进 `limitations`。
3. **`R-FIX-96`**（口径扩展）、**`R-FIX-107`**（额度面）⇒ 非本轮判据。
4. **阶段二的源码改动不在本轮运行期生效**：本轮运行中的 Core 用的是 **run-49 的实现**（`dist` 是宿主开跑前重建的）。因此**运行期效果证明的是 run-49 的实现**；若阶段二真的改了 `service.ts`，该改动**本轮不生效**，须在报告与收口封里写明，并**另立观察轮**验证。
5. **人工验收**（负责人签）——三角色与宿主**都不得代签**。
6. **「没有别的缺陷」**——任何一轮都不证明这一点。

### 定案⑨（停止条件）

L1（报告／intent 被拒、命令逐字不符）与 L2（证据脚本跑不出、账本读不到、交付物写不出）**本轮内解决**，上限各 **3** 次；同一处返工 ≥ 3 次仍不通过 ⇒ 停并如实写进 `open_items`。L3（触碰禁区／必须改 `schemas/**` 或协议面／必须做 F-19 的框架核验／必须写 `dist`／超预算／超墙钟／**返工轮次用尽**）⇒ `pause`，写清缺什么、需要谁决定。**失败即停：保留现场、不重跑、不扩权。**

---

## 4. 口径与纪律（宿主写死）

- 命令白名单**整串匹配**（长清单第五节，**16** 条）：**不许改写、不许加参数、不许 `background`、不许 `Select-String`／`rg`／`git grep`／管道**。哈希命令是无引号形态，stdout 必须匹配 64 位十六进制。白名单里**没有 `tsc -b`**、**没有 `pnpm run build`** ⇒ **不许写 `dist`**。
- **intent 形态硬约束**（run-47 的教训，仍是最高优先级）：`decision = "dispatch"` 的 intent **只写 9 个字段**；**数组就是数组，字符串就是字符串**；答复里**只放那一个 JSON 对象**；`files` **只写当轮真正要写的路径**（信封 `allowed_write_paths` 的来源就是编排者 intent 的 `files`，写宽了会把写面开宽——run-48 的 D-3）。
- **模型**：`minimax-cn-coding-plan` / `MiniMax-M2.7-highspeed`（START 通路）；凭据只走 `MINIMAX_API_KEY_STARTER`；**网络 0**。
- **报告体**＝报告体 JSON 整串，**≤ 4000**（目标 ≤ 3000），**交之前先数长度**，长结论写进证据正本。

## 5. 边界（本轮不做什么）

- 不改 `schemas/**`、不改协议面、不改 `policies/**`、不改根 `package.json` 与锁文件、**不写 `dist/**`**。
- **不**为了让测试通过而**删改既有 `it(...)` 的断言**。
- 不做 Git 写入、发布、部署、生产访问；不注册桌面插件。
- 宿主**不代写实现、不代签人工验收、不代写复核结论、不签发风险例外**。
