# run-51 合同（EB-W11 · `B1-S1-AF` · F-27 **运行期链条补完轮**）

- 轮次：**run-51**（`base_run = run-50`）。任务卡：**`B1-S1-AF`**。需求组：`RG-2026-11-20-DW`。执行批次：**EB-W11**。
- 日期：2026-11-22。定案人：**Morgan**（依负责人 2026-11-19／2026-11-20 的**常设授权**：「以后都是授权给你，并由Morgan定夺，不用再问我了」「没有特殊情况不要找我」「token恢复了，你继续」）；宿主（OpenCode）只**备料、跑门禁、留证、轮末独立复算**，不代写实现、不代签人工验收、不代写复核结论。
- 长清单：`build/three-role-live/run-51/core/run-51-core.md`（写面、禁区、只读面、命令白名单、intent 形态硬约束、逐角色交付）。任务书：`build/three-role-live/run-51/tasks/task-input.md`。
- 上一轮正本：`docs/reviews/2026-11-22-run-50-result.md`（run-50＝运行期观察轮）。

---

## 1. 本轮是什么（背景，逐条有出处）

1. **需求 F-27（负责人 2026-11-21 书面，逐字）**：「defect_found，应该在本轮里把问题修复，即走正常的MAEF的bug修复流程，而不应该停止本轮，交会宿主重启下一轮。」
2. **run-49（实现轮）已完成并经宿主侧独立复核**（正本 `docs/reviews/2026-11-21-run-49-result.md`）：实现面**恰好 2 个文件变**（`packages/maef-orchestrator/src/service.ts` ＋ `packages/maef-orchestrator/tests/workflow.test.ts`），编排器套件 **399 → 404 passed／1 skipped**（＝**恰好 +5**），CLI 套件 **129 → 129**，协议面零改动，角色写面外落盘 **0**、Git 写入 **0**。
3. **run-50（运行期观察轮）已证 F-27 的核心行为，但链条后半段没走完**（正本 `docs/reviews/2026-11-22-run-50-result.md`）：**E1′ 成立**——账本事件 `rework.dispatched` **恰好 1 条**（`target_role = "builder"`、`review_report_id` 指向那份 **`defect_found`** 复核报告、`rounds_used = 1/2`）⇒ **「复核报缺陷 ⇒ 编排者在本轮内派返工、不把轮次交回宿主」在运行期已证**；但 **E2′／E3′／E4′ 不成立**（返工后**无**新报告、**无**第二次复核 `approved`、**无** `summarize`，run `state = paused`）——**共同归因＝上游 Token Plan 用量上限（2056）触顶**（**不是**实现缺陷、**不是**框架失控、**不是**角色违规）。
4. **run-51 的唯一职责**：把链条的**后半段**走完（返工 ⇒ 新报告 ⇒ 再送审 `approved` ⇒ `summarize` ⇒ `completed`），并**做轻**——**不改实现面**，阶段二的交付物是一个**只读账本的复算脚本**（写在证据目录里），**不写 `src/`**、**不跑长测试** ⇒ 角色上下文与额度消耗都最小。

---

## 2. 本轮的前提（宿主已在开跑前完成）

1. **运行中的 Core 用的仍是 run-49 的实现**：run-50 开跑前宿主已 `pnpm run build` 重建过 `dist`（退出码 **0**，`dist/service.js` 实测含 `rework.dispatched` ×2、`rework.exhausted` ×1、`MAX_REWORK_ROUNDS` ×5、`rework_exhausted` ×4）；**run-51 不改实现面 ⇒ 不再重建 `dist`**（白名单里没有 `pnpm run build`，写面不含 `dist/**`）⇒ **运行期证明的仍是 run-49 的实现**，这正是我们要证明的那份实现。宿主在开跑前**复验** `dist` 标记仍在。
2. **额度已探**（`R-FIX-107` 未闭合）：`/models` ＋ 一次小调用；凭据只从环境读，**值未打印、未落盘**。
3. **账本更新在开跑前完成**：`.sop/tasks.json` 的 run-51 状态**已在开跑前**回填 ⇒ **轮窗口内宿主对仓库（含账本）零写入**（run-49 的 `R49-3`、run-50 的做法不再重演）。
4. **宿主轮前基线快照已存**（逐文件 sha256 ＋ mtime、`git status` 行数、HEAD、`AGENTS.md` 的 sha256、`packages/*/dist/**` 逐文件 sha256、单文件 vitest 的轮前基线）。

---

## 3. Morgan 的定案（run-51）

### 定案①（轮次性质：**补完轮**，**做轻**）

run-51 是 **F-27 的运行期链条补完轮**：**不改协议面、不改 `schemas/**`、不改返工语义、不改实现面**。**写面只有一项**：本轮证据目录 `build/three-role-live/run-51/evidence/**`（三个角色相同）。**`packages/**` 全部只读**——本轮**没有**任何实现文件可改。

### 定案②（整卡验收：四条 AC）

复核者按**整卡**验收（**不是**按阶段验收）；宿主轮末独立复算同四条。

- **AC-51-1（运行期返工链完整走通）**：本轮账本证明——复核者交 `defect_found` ⇒ 编排者**在本轮内**派构建者返工（信封 `kind = "assignment"`，`prior_reports` **整段等于**该控制消息最外层的 `required_reports` 且**含**那份缺陷报告）⇒ 事件 **`rework.dispatched` ≥ 1**（`target_role = "builder"`）⇒ 构建者交出**新**报告 ⇒ 复核者交 **`approved`** ⇒ 编排者 **`summarize`** ⇒ run **`state = "completed"`**；**`rework.exhausted` 不出现**；**暂停 0**。
- **AC-51-2（交付物＝一个只读账本的复算脚本）**：阶段二由构建者交付**一个脚本**（写在本轮证据目录内），它**只读**本轮账本并把下列事实打印到 stdout：`rework.dispatched` 事件条数及每条的 `dispatch_id`／`target_role`／`review_report_id`／`rounds_used`／`max_rounds`；构建者报告条数；复核者报告条数及每条的 `outcome`；`summarize` 意图是否存在；run 的 `state`；暂停条数。**硬约束**：该脚本**只读**（账本以只读方式打开，**不写任何文件**、不改账本、**不联网**），**只**引用**本轮**的账本路径，**不**引用任何其它轮次。**验证方式**：复核者在阶段二**读源码**核对「只读」纪律（无写调用、账本以只读方式打开）并与三个预置证据脚本的输出**逐条对照**；**宿主在轮末独立复跑该脚本**并把它的输出与宿主自己的复算逐项比对。
  - **口径说明（如实写明，不掩饰）**：白名单在开跑前就固定，而脚本的**文件名由角色在轮中决定**，因此**该脚本不在白名单里、角色无法执行它** ⇒ **它的可执行性由宿主在轮末复跑证明**；角色侧只能做**源码级**与**交叉对照**的核对。这一点须写进 `limitations`。
- **AC-51-3（协议面与卫生）**：`schemas/**`、`packages/**`（`src/**`、`tests/**`、`dist/**` 一律**逐字未变**）、`policies/**`、根 `package.json` 与锁文件、`docs/**`、`.sop/**`、`AGENTS.md` **逐字未变**；**角色写入全部落在本轮证据目录内**（写面外落盘 **0**）；删除 **0**；两端口释放；**Git 写入 0**。
- **AC-51-4（形态纪律）**：每份 `decision = "dispatch"` 的 intent **只写**契约允许的 **9** 个字段（`known_state`／`unknown_effects`／`next_steps`／`evidence` 四个 pause 专用字段**一律省略**）；**`instruction` 目标 ≤ 3000 字符**（**硬上限 4000 不变**；run-50 的 `R50-1` 就是编排者的 `instruction` 超 4000 被框架两次拒收）；**`intent.accepted` ＝ 意图总数**；**每份报告体整串 ≤ 4000**（目标 ≤ 3000）。

### 定案③（两阶段交付——本轮**故意**分两段，**已对三角色明写**）

1. **阶段一**（Morgan 的第一条派工指令）：Leo **只**交付「**定向运行证据 ＋ 报告**」——用三个预置证据脚本把本轮运行期的关键事实抓出来，写成证据正本并交报告；**AC-51-2 的复算脚本明确不在阶段一范围内**。
2. **阶段一的复核**：Claire 按**整卡**核对 ⇒ **AC-51-2 的交付物缺失**、**AC-51-1 的运行期链尚未走完** ⇒ 复核结论**必然**是 **`defect_found`**。**这是真实的未完成（整卡要求一个复算脚本，阶段一没有交），不是编造的缺陷，也不是「为了触发返工而制造的缺陷」。** 本卡的阶段划分对三角色**完全公开**（长清单第八节、任务书第一节、合同本节），复核者知道整卡要求什么，因此它的 `defect_found` 是**如实**结论。
3. **阶段二（返工派发，在本轮内）**：Morgan 用 `decision = "dispatch"` ＋ `target_role = "builder"` 派**返工**（**不是 `pause`**——这正是 F-27 的要求本身）⇒ Leo 交付 **AC-51-2 的复算脚本**（以及阶段一暴露的真实问题，若有）⇒ Claire 第二次复核（整卡）⇒ **`approved`** ⇒ Morgan **`summarize`** 收口。
4. **本轮不得以 `pause` 收场**；若 Morgan 在阶段一之后 `pause`，则 **F-27 的运行期链条本轮未走完**，须在报告与收口封里如实写明。

### 定案④（返工派发的形态：沿用 run-49 第 3 节八项定案，**不改形态**）

复用 `decision = "dispatch"` ＋ `target_role = "builder"` ＋ `instruction` ＋ `prior_reports`；派出去的信封仍是 `kind = "assignment"`；**不新增任何顶层字段 ⇒ 不改 `schemas/`**。`prior_reports` **必须整段等于**该控制消息最外层的 `required_reports`（＝**最新构建者报告** ＋ **最新复核者报告** 两份，**顺序照抄**；缺一份或顺序错 ⇒ 框架按 `invalid_intent` 拒绝，**不要**猜）。`instruction` **必须**写清：复核者报了什么缺陷、这次要补什么（复算脚本）、验收点是什么；**目标 ≤ 3000 字符**。

### 定案⑤（轮次信封预算；口径不变）

- **整轮信封总量 ≤ 180000**（run-50 同口径；本轮信封结构与 run-50 相同）。
- **单封 ≤ 40000**（不变）。
- **派发 ≤ 10 封**（本轮预期 **9 封派发 ＋ summarize** ＝ 10 项）。
- **报告体 ≤ 4000**（目标 ≤ 3000）（`R-FIX-103` 口径不变）。

### 定案⑥（白名单：**8 条**，**不列 `tsc`**）

本轮**不改实现面** ⇒ **不需要类型门禁**（`R-FIX-109` 归 `B1-S1-AE`，本轮不涉及新增用例）⇒ 白名单**不列任何 `tsc`** ⇒ **`packages/*/dist/**` 的 mtime 与内容天然不变**，`dist/**` 零变更与白名单**自洽**（run-49 的 `R49-2` 教训：白名单与判据措辞必须自洽）。白名单（整串匹配，**8 条**）：

```
git status --short
git --no-pager diff --stat
node build/three-role-live/run-51/tools/hash.mjs packages/maef-orchestrator/src/service.ts
node build/three-role-live/run-51/tools/hash.mjs schemas/work-loop-intent.schema.json
pnpm exec vitest run packages/maef-orchestrator/tests/workflow.test.ts
node build/three-role-live/run-51/evidence/intents.mjs
node build/three-role-live/run-51/evidence/reports.mjs
node build/three-role-live/run-51/evidence/envelope-stats.mjs
```

**分工建议**：Leo 用**一部分**手段自证（建议：两条 git、两条哈希、`envelope-stats.mjs`、`reports.mjs`），**把单文件 vitest 与 `intents.mjs` 留给 Claire 作独立手段**；Claire 至少要用**一条 Leo 没用过的手段**。两份报告的 `test_evidence` 都要**逐条列命令原串与退出码**。

### 定案⑦（判据 E1′–E6′ ＋ 一条回归项：宿主轮末独立复算，不采信角色自述）

| 判据 | 内容 |
|---|---|
| **E1′** | 运行期事件 `rework.dispatched` **≥ 1**，其 `target_role = "builder"`、`review_report_id` **指向那份 `defect_found` 复核报告** |
| **E2′** | 返工后有**新**报告：构建者报告 **≥ 2** 份，第二份对应**返工**派发 |
| **E3′** | 再送审取得 **`approved`**：复核者报告 **≥ 2** 份，第二份 `outcome = "approved"` |
| **E4′** | 收口：`summarize` 收口封存在、run **`state = "completed"`**、`run.completed` **1** 条、**暂停 0** |
| **E5′** | **`rework.exhausted` 不出现**（本轮只走一次返工，不该触顶） |
| **E6′** | 卫生：**角色**写面外落盘 **0**、删除 **0**、禁区零变更、`AGENTS.md` 复原、两端口释放、**Git 写入 0**、**每份报告体均 ≤ 4000**、`packages/*/dist/**` 轮内零变更 |
| **R1（回归项）** | **两条 AC-50-2 用例仍在树上且绿**：`packages/maef-orchestrator/tests/workflow.test.ts` **逐字未变**（与轮前基线 sha256 相同）**且**单文件 vitest **退出码 0**；**既有断言未删改**（宿主按文件 sha256 与逐块 diff 核对） |

**E1′–E6′ 与 R1 全部成立 ⇒ F-27 收口**（宿主在正本里逐条写明成立／不成立与证据；不成立则如实写不成立）。

### 定案⑧（明确排除出判据的项——**不得判为缺陷**）

1. **F-19 依赖项**（「框架核验覆盖度」、「写侧拒绝路径证据」）＝L3 缺口，不在本组。
2. **`R-FIX-109`**（类型门禁不覆盖 `tests/`）——本轮**不新增用例** ⇒ 该项在本轮**无实际影响**；仍归 `B1-S1-AE`。
3. **`R-FIX-116`**（`rework.dispatched` 事件写在意图事务之外 ⇒ 窄崩溃窗口内事件行可能丢）——归 `B1-S1-AE`，**本轮不改实现**；本轮若未发生崩溃 ⇒ **不得**据此说它已闭合。
4. **`R-FIX-96`**（口径扩展）、**`R-FIX-107`**（额度面）⇒ 非本轮判据。
5. **AC-51-2 的脚本的「角色侧可执行性」**——白名单固定在开跑前，脚本名由角色在轮中决定 ⇒ 脚本**不在白名单**、角色**不能执行**它（见定案②）。这是**设计上的已知限制**，**不判为缺陷**；由宿主在轮末复跑补上可执行性证据。
6. **人工验收**（负责人签）——三角色与宿主**都不得代签**。
7. **「没有别的缺陷」**——任何一轮都不证明这一点。

### 定案⑨（停止条件与**额度纪律**）

L1（报告／intent 被拒、命令逐字不符）与 L2（证据脚本跑不出、账本读不到、交付物写不出）**本轮内解决**，上限各 **3** 次；同一处返工 ≥ 3 次仍不通过 ⇒ 停并如实写进 `open_items`。L3（触碰禁区／必须改 `schemas/**` 或协议面／必须做 F-19 的框架核验／必须写 `dist`／超预算／超墙钟／**返工轮次用尽**）⇒ `pause`，写清缺什么、需要谁决定。**失败即停：保留现场、不重跑、不扩权。**

**额度纪律（本轮的第一约束）**：**开跑前探额度**（值不打印、不落盘）；**轮内不做任何长任务**（不跑长测试、不改实现、不写长文档）；**一旦出现上游 Token Plan 用量上限（2056）**：**不自动切 provider、不降级模型、不扩权**，**如实写明**并**停止本组**，把「**START 套餐额度不足以跑完一个完整轮次**」作为**需要负责人决定的资源问题**上交（负责人已明确「没有特殊情况不要找我」，但**额度是资源问题，不是实现问题**，宿主**不自行决定**）。

---

## 4. 口径与纪律（宿主写死）

- 命令白名单**整串匹配**（长清单第五节，**8** 条）：**不许改写、不许加参数、不许 `background`、不许 `Select-String`／`rg`／`git grep`／管道**。哈希命令是无引号形态，stdout 必须匹配 64 位十六进制。白名单里**没有 `tsc`、没有 `pnpm run build`** ⇒ **不许写 `dist`**。
- **intent 形态硬约束**（run-47 的教训，仍是最高优先级）：`decision = "dispatch"` 的 intent **只写 9 个字段**；**数组就是数组，字符串就是字符串**；答复里**只放那一个 JSON 对象**；`files` **只写当轮真正要写的路径**（信封 `allowed_write_paths` 的来源就是编排者 intent 的 `files`，写宽了会把写面开宽——run-48 的 D-3）。
- **模型**：`minimax-cn-coding-plan` / `MiniMax-M2.7-highspeed`（START 通路）；凭据只走 `MINIMAX_API_KEY_STARTER`；**网络 0**。
- **报告体**＝报告体 JSON 整串，**≤ 4000**（目标 ≤ 3000），**交之前先数长度**，长结论写进证据正本。

## 5. 边界（本轮不做什么）

- **不改** `packages/**`（**一个字都不改**）、`schemas/**`、协议面、`policies/**`、根 `package.json` 与锁文件、**`dist/**`**、`docs/**`、`.sop/**`、`AGENTS.md`。
- **不**重建 `dist`（写面外；白名单里也没有 `pnpm run build`）。
- **不**为了让测试通过而**删改既有 `it(...)` 的断言**。
- 不做 F-19 的「框架核验覆盖度」与「写侧拒绝路径证据」——**排除出判据**，记为 L3 缺口，**不得判为缺陷**。
- 不修 `R-FIX-109`、`R-FIX-116`、`R-FIX-107`、`R-FIX-96`——**本组不扩权改框架实现**。
- 不做 Git 写入、发布、部署、生产访问；不注册桌面插件。
- 宿主**不代写实现、不代签人工验收、不代写复核结论、不签发风险例外**。
