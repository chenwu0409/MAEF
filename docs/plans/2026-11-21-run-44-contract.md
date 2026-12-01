# run-44 批合同：F-21 收口 ＋ F-01／F-06 运行期观察（EB-W4）

任务卡：**`B1-S1-AC`**（F-21）。需求组：**`RG-2026-11-20-DW`**。执行批次：**EB-W4**。轮次：**run-44**。日期：2026-11-21。

本批合同由**宿主（需求／规格／证据协作方）**写，**角色只读**。合同里的**需求原文、边界、形状与判据**是**属批**的：角色可以在**写面内**选择实现方式，但**不许改动合同里的字段名、触发点集合、事件 kind、键名与判据**；认为合同错了 ⇒ `pause` 写清楚，**不许硬做**。

---

## 1. 需求原文与依据（逐字，不改写）

- **F-21 的需求原文与边界**：`docs/plans/2026-11-20-B1-S1-AA-contract.md`（AA）。
- **F-21 的五项缺陷与判据 A1–A10**：`docs/plans/2026-11-20-B1-S1-AC-contract.md`（AC）。
- **F-01 的判据与 D1–D7**：`docs/plans/2026-11-21-B1-S1-Y-contract.md`（Y）。
- **F-06 的 Q1–Q8 与 B1–B8**：`docs/plans/2026-11-21-B1-S1-Z-contract.md`（Z）。

**本轮不抄那些正文。**

负责人书面要求（逐字）：「接下来我希望重点完成：F01，F06，F18，F21，F20」「我这次只指派这一个批次需求，希望MAEF框架能自主且自动完成这5个需求的编排，可以多个轮次、也可以一个轮次，上次说了由Morgan决定，不要人工介入太多。」常设授权（逐字）：「以后都是授权给你，并由Morgan定夺，不用再问我了」。

---

## 2. 本轮的切分（宿主定；Morgan 在第一条派工指令里复述并留痕）

本轮＝**EB-W4（F-21 收口轮）**，一轮三件事：

1. **F-21 收口（主目标）**：取复核者 `outcome = approved` ＋ Morgan 的 `summarize` ⇒ F-21 以 `completed` 收口。
2. **F-01 的运行期观察（R1–R5）**：run-42 的进度通知通道在**代码与单测层面**已成立，但**运行期一条都没观察到** ⇒ 本轮观察。
3. **F-06 的运行期观察（K1–K5）**：run-43 的检查点与交接代码在**代码与单测层面**已成立，但轮中途被额度打死 ⇒ 本轮观察。

**为什么合在一轮**：F-21 的收口需要「Leo 交付 → Claire 复核（approved）→ Morgan summarize」这条链；而 F-01／F-06 的运行期效果**只在有派发结算的轮次里**能被观察。本轮的 `dist` **已经含** run-42（F-01）与 run-43（F-06）的代码 ⇒ 运行期跑的**就是**新代码。

**本轮不承担**：F-19（不在本组）；**F-18／F-20 的收口**（其口径层已由 run-41 支持，收口另立一轮）；`resume` 执行路径（`R-FIX-92` 生产必拒 ⇒ L3）；「未核对完就不许收口」的框架硬闸门（本轮只交判定函数与事件）；人工验收（负责人签）。

---

## 3. 宿主已核实的事实（角色可自己复核）

- F-21 的五项修复（D1／D2／D3／D5／D6）**已在磁盘上**：run-39 交付并经宿主侧独立复核成立（正本 `docs/reviews/2026-11-21-run-39-result.md`）；run-40 的验收观察轮 **O1–O8 成立**，唯独 **Morgan 的 `summarize` 未发生** ⇒ **F-21 缺的正是「取复核者 approved ＋ 收口」这一段**（正本 `docs/reviews/2026-11-21-run-40-result.md`）。
- run-43（F-06 实现轮）**代码与单测层面成立**，但轮以 `incomplete_stream` 暂停（**根因＝上游套餐额度触顶**，不是实现缺陷）⇒ **报告 0 份、Claire 从未出场**（正本 `docs/reviews/2026-11-21-run-43-result.md`）。
- run-42（F-01 实现轮）的进度通知通道**代码与单测层面成立**，但**运行期一条都没观察到**（`progress.notified` ＝ 0；原因是 Leo 的第一条消息没写进度通知 JSON）。
- 本轮跑的是**轮前重建的 `dist`** ⇒ F-01 与 F-06 的代码**在运行期生效**。
- provider：自本轮起走 **START 通路**（`minimax-cn-coding-plan` / `MINIMAX_API_KEY_STARTER` / `MiniMax-M2.7-highspeed`）；GO 套餐的额度已触顶（`R-FIX-107`）。

---

## 4. 判据

### 4.1 F-21 收口（C1–C6）

| 编号 | 判据 |
|---|---|
| **C1** | Leo 的 0.2.0 报告被接受（`report.accepted`），`artifacts` 逐项带 `digest`；每个 `digest` 与 Claire **自己算的** sha256 **逐字相同** |
| **C2** | Claire 的 0.2.0 报告被接受；**没有缺陷**时 `outcome` 逐字为 `approved`（有缺陷时如实写 `defect_found`——那样本轮**不收口**，属正常结果，不是失败） |
| **C3** | Morgan 的 intent `decision` 逐字为 `summarize` 且被接受；run 的 `state` 为 `completed`；run 的完成原因逐字为「the Builder delivered and the Guardian approved」 |
| **C4** | run-40 的 **O1–O8** 在**当前**代码上复验成立（信封尺寸与总量、索引正文落盘与五要素、索引路径可达无死链、F-10 未退化、F-02 未退化、写面卫生、套件全绿、报告正文 ≤ 3000） |
| **C5** | 运行期纪律：派发 **≤ 7** 封、整轮信封总量 **≤ 140000**、单封 **≤ 40000**、报告正文 **≤ 3000** 字符、派发预算 ≤ 12 |
| **C6** | 卫生：写面**恰好**落在长清单第一节内、越界 **0**、删除 **0**、禁区零变更、`AGENTS.md` 逐字复原、端口释放、**Git 写入 0** |

### 4.2 F-01 运行期（R1–R5）

| 编号 | 判据 |
|---|---|
| **R1** | 账本里 `progress.notified` **≥ 1** 条；每条通知**恰好一条**事件 |
| **R2** | 通知**不新建派发**（派发行数不因它增加） |
| **R3** | 通知**不占预算**（`budget_consumed` 不因它增加） |
| **R4** | 通知**不发往编排者**（发往编排者的派发数不变） |
| **R5** | 快照里 `progress` 键**可见**（`role`／`dispatch_id`／`summary`／`created_at` 齐全），同一 `dispatch_id` ＋ `message_id` **只记一次** |

### 4.3 F-06 运行期（K1–K5）

| 编号 | 判据 |
|---|---|
| **K1** | Leo 的**第一条消息**里有一条 `kind` 逐字 `progress`、**带 `checkpoint` 字段**的通知 ⇒ 触发点 `compaction` 成立（**压缩只由显式声明进入**，不许从别的信号推断） |
| **K2** | 账本里出现**恰好一条** `checkpoint.written` 事件，`trigger` 逐字 `compaction`；账本新表 `work_loop_checkpoints` 里有对应的一行（`checkpoint_id` 逐字一致） |
| **K3** | 记检查点**不花钱**：派发行数不变、预算不变、**没有**发往编排者的新派发 |
| **K4** | Claire 的消息里有 **8** 条 `handoff_ack`：`kind` 逐字 `handoff_ack`、`checkpoint_id` 指到本轮那个检查点、`item_id` 逐字 `h1`…`h8`、`ok` 为布尔 ⇒ 账本里出现 **8** 条 `handoff.acknowledged` 事件（同 `checkpoint_id` ＋ `item_id` 去重） |
| **K5** | 「全部核对完」成立：8 项齐且 `ok = true` ⇒ 判定函数 `allAcknowledged()` 为真 |

**K1 与 K4 的确切写法（不许变形）**：

- Leo 的**第一条消息**（**不是**最终答复）里放**一行** JSON：
  `{"kind":"progress","summary":"开工：先读长清单与写面","checkpoint":"上下文到检查点：交接包八项的来源说明"}`
  - `summary` 非空文本；`checkpoint` 非空文本（**它的存在就是压缩的显式声明**）；可以不带 `run_id`／`task_ref`（带了则必须与本轮逐字一致）。
- Claire 先跑 `node build/three-role-live/run-44/evidence/checkpoint-events.mjs` 取 `checkpoint_id`，再在**她的消息里**放 **8 行** JSON（一行一个，`item_id` 逐字 `h1`…`h8`）：
  `{"kind":"handoff_ack","checkpoint_id":"<取到的那个>","item_id":"h1","ok":true}`
  … 直到 `h8`。

---

## 5. 停止条件

沿用任务书核心第五节的 L1／L2／L3 分层（L1 契约可修、L2 实现缺陷**本轮内**解决，每层上限 3 次；L3 结构性才 pause／收口）。

**本轮的 L3 触发点**：①必须改任何 `schemas/**` 或 `policies/coding-team.json`；②必须改 F-10 语义或 F-02 已签署口径；③必须碰 `packages/maef-runner/**`／`maef-core`／`maef-gui`／`maef-adapter-opencode`／`plugins/**`；④要**放宽信封上限**或扩 F-21 口径（`R-FIX-96`／`R-FIX-103`，**须负责人裁决**，不许自行拍板）；⑤要实现 `resume` 执行路径；⑥派发数或整轮信封总量将要越过纪律；⑦额度、预算或墙钟不够。

---

## 6. 本轮验不了的事（不许在报告里假装验了）

① **人工验收**（负责人签）；② `R-FIX-96`／`R-FIX-103`（待裁决）；③ `R-FIX-92`（runner 级 resume）；④ **F-19 的框架核验覆盖度**（不在本组）；⑤ 「没有别的缺陷」；⑥ **F-18／F-20 的整卡收口**（本轮只观察，不收口）；⑦ **集成套件 `tests/integration/**` 的 18 条红灯**（`R-FIX-105`，归 `B1-S1-AE`，本轮不碰）。

---

## 7. 未决与后续（宿主记录）

- 本组剩余：**F-18／F-20 的收口轮**（**run-46**）；**F-01** 若本轮 R1–R5 成立则随本轮闭合；**F-06** 若本轮 K1–K5 成立则随本轮闭合。
- 归 `B1-S1-AE`（不在本组）：`R-FIX-92`／`97`／`98`／`99`／`105`／`86`／`91`／`80`。

### §7 已回填（2026-11-21，宿主侧独立复核后；正本＝`docs/reviews/2026-11-21-run-44-result.md`）

- **本轮身份**：`run_id = run_852cb24632944deb97f622e502c82b18`、`package_digest = be8fda70d48d6cf1f15d458d5a23bfabf5c8e95f5b596a7f0bd8e6491183c3a0`、端口 **57180/57280**（轮后已释放）、临时根 `maef-run-44`、尝试账本 `run-44-attempt.json`、批准记录 `docs/approvals/2026-11-21-run-44-owner-approval.json`（`self_signed = false`，绑 `package_digest`）；**四道门禁全过**（`validate-kit.py` 退出码 **0**／`work-loop plan` `ok: true`／**GATE3 PASS**／**GATE4 PASS**）；**provider 本轮首次真正走 START 通路**（`minimax-cn-coding-plan` / `MINIMAX_API_KEY_STARTER` / `MiniMax-M2.7-highspeed`，运行器 `read_credential` 步 `ok: true`）。
- **结果**：退出码 **1**、run **`state = paused`**、`blocked_reason = orchestrator_pause`、**暂停 1**（`pau_219291537f9742faac9e4c61915b166e`）——**编排者主动暂停，不是超时、不是框架失控**。
- **判据成立情况**：**C1／C4／C5／C6 成立**、**R1–R5 全部成立**、**K1–K5 全部成立**（宿主轮末独立复算，不采信角色自述）；**C2 未成立**（Claire 交 `outcome = defect_found` ⇒ 按 §4.1 的 C2 本轮就**不收口**，**属契约内正常结果**）；**C3 未成立**（Morgan 判 `pause` 而非 `summarize`）⇒ **F-21 本轮未收口**。
- **C5 的口径保留**：派发 **6 ≤7**、整轮信封 **123692 ≤140000**、单封 **33876 ≤40000**、预算 6 ≤12 **全部成立**；但「报告正文 ≤3000」因 **`R-FIX-103` 未裁决**，只能记「口径待裁」——按「整串 JSON」读法 3131／3107 **均超 3000**，按「`summary`」读法 227／159 ≤3000 ⇒ **不许写成「成立」**。
- **过程事实（框架行为正确）**：Claire 的第一条答复**不是单个 JSON 对象** ⇒ 框架记 **`answer.repair_requested`**（`reason = invalid_report`，detail 逐字「the body is not a JSON object」）⇒ seq4 标记 `rejected` ⇒ **自动 repair 并重派**（seq5，同一会话）⇒ 派发由 4 变 6、整轮信封由 95123 变 123692（**未越纪律**）。框架**没有**把不合格答复当成报告收下、**没有**丢掉已合法落账的 8 条 `handoff.acknowledged`、**没有**替 Claire 伪造结论。**Claire 自己 `evidence/envelope-stats.txt` 报的「4 封／95123」是 repair 之前的读数，以宿主轮末复算为准。**
- **缺陷定性（宿主已独立复现为真）**：`packages/maef-orchestrator/tests/checkpoint.test.ts` 第 **598／637／664** 行的 `checkpointScript(false)` 与第 484 行签名 `"plain" | "own" | "foreign"` 不符（**TS2345**，退出码 2，恰三处）；根因＝`packages/maef-orchestrator/tsconfig.json` 的 `include` **只有 `src/**/*.ts`（不含 `tests/`）** ⇒ 既有类型门禁覆盖不到、vitest 不做类型检查 ⇒ **此前无人拦下**；语义上 `false` 落进 `mode === "plain" ? [] : [...]` 的 **else 分支** ⇒ 这三处实际跑的是 **foreign 路径**，**`plain` 分支从未被任何用例覆盖**；因宿主对不存在的检查点 fail-closed，**三条断言未被证伪、套件仍 399 过／1 跳过** ⇒ **真实但非阻塞**，**引入变更＝run-43**（本轮该文件**一个字节都没改**）⇒ **不是本轮引入的回归**。Claire 的第二条 finding（`recordHandoffAcks` 实际在 `service.ts` 而非 `attribution.ts`）**属笔误级，不构成缺陷**。
- **新登记**：`R-FIX-109`（门禁缺口：编排器包的类型检查不覆盖 `tests/` 目录 ⇒ 归 `B1-S1-AE`，本轮不硬做）、`R-FIX-110`（角色答复形态：ack 与报告混装 ⇒ 整份回答被拒但 ack 已落账 ⇒ 派发与信封被动翻倍；**框架行为正确、非产品缺陷**）。
- **卫生（宿主自算）**：`verify_write_face` inside **9**（全是本轮证据目录里的新文件）／outside **0**／removed **0**；禁区零变更；`AGENTS.md` 轮后**逐字复原**（sha `51080ea9198b12b9729ec0260933b575d836220ddeebd7bfa382c91e6a2d98e9`）；端口 **57180/57280 均已释放**；**Git 写入 0**（HEAD 仍 `6358b93`、暂存区空、`git status --short` 轮前轮后同为 **289 行**）；宿主轮末独立复跑＝编排器 **20 文件／399 过／1 跳过**、CLI **7 文件／129 过**、两处 `tsc -p … --noEmit` 退出码 **0**、**未写 `dist`**、`validate-kit.py` **0**。
- **下一步**：**run-45**＝**F-21 收口轮之二**（**新标识／新端口 57190/57290／新临时根 `maef-run-45`／新尝试账本／新批准记录／新 `package_digest`**；provider 仍走 START 通路、模型不变；白名单继续 `--noEmit`、**不含** `tsc -b`）——**返工范围唯一**＝`packages/maef-orchestrator/tests/checkpoint.test.ts` **三处** `checkpointScript(false)` → `checkpointScript("plain")`，**不改断言、不删用例、不动别的文件**，改后**重算 11 个摘要**并重跑套件与两处 `--noEmit`；任务书写硬形态（**8 行 ack 单独一条消息、最终答复只能是那一个报告 JSON 对象**；Leo 第一条消息仍写进度通知 JSON；「报告正文 ≤3000」改成「`summary` ≤3000、报告体整串另计」）。**run-46**＝**F-18／F-20 收口轮**（**F-19 不在本组 ⇒ F-18 该项仍为 L3 缺口，不许硬做**）。
- **须负责人裁决（未裁决取保守上限）**：`R-FIX-96`（F-21 口径范围）、`R-FIX-103`（报告正文「正文」口径）。**额度面**：`R-FIX-107` 仍未闭合（run-44 的 START 通路**没有**再触顶，但额度随时可能再触顶 ⇒ **每次开跑前先查额度**；宿主**不自动切 provider、不自动降级模型**）。
