# 待人工验收的材料包（负责人签字用）

> 这一份把**当前哪些东西可以签、哪些还不能签**摆清楚，并把每一件的结论、证据出处与「明确不覆盖什么」写出来。**签字只能由负责人本人做**；助手不代签、不自签、不代批（上一轮的先例：`docs/approvals/2026-11-22-F-27-owner-acceptance.json` 里 `self_signed = false`，助手只当记录者）。

## 一、总览：现在有六件在等人签，**其中三件已经处理完毕**（两件材料齐、已签；伞卡那 17 条按负责人给的签字范围签了 14 条、留白 3 条）

| # | 事项 | 材料齐了吗 | 机器判词 | 现在能不能签 |
|---|---|---|---|---|
| 1 | **业务轮人工验收 `MEETUS-AC-009`**（合并轮 `meetus-004-r6`） | **齐** | 复核者独立判定「成立」 | **已签**（2026-12-02；转录见第六节） |
| 2 | **真实业务轮的规程**（按批次开／要验清单／真跑发现固定成本地回归集） | **齐** | 本地门禁读数全绿 | **已签**（2026-12-02；转录见第六节） |
| 3 | 阶段四演示验收（发行包在无源码机器上跑完一次演示 ＋ 插件加载 ＋ 签字） | **不齐**（演示没跑） | 无 | **不能签**（材料见 `docs/releases/2026-11-27-f28-windows-x64-beta/DEMO-ACCEPTANCE.md`；缺的三样负责人输入见 `R-FIX-266`） |
| 4 | `AC-068` 运行期的模型故障分类与可信终态暂停（F-04） | **不齐**（没有真实故障发生） | 本地机制有用例守着，**真实读数缺** | **不能签** |
| 5 | F-19 复核者独立验证目录与派发权限收窄 | **不齐**（隔离执行器未完成） | 无 | **不能签**（结构性缺口，不该签） |
| 6 | **伞卡 `B1-S1` 的 17 条验收条目**（`AC-015`…`AC-031`） | **部分齐**（14 条有材料，3 条没有） | 见第六节逐条 | **按范围签**：负责人 2026-12-02 逐字「14 条签、3 条留白」⇒ **签 14 条**（`AC-015`…`AC-021`、`AC-023`、`AC-026`…`AC-031`），**留白 3 条**（`AC-022`、`AC-024`、`AC-025`） |

**第 3／4／5 件不是「漏签」，是材料还不存在**——把它们写成「等签字」会误导人，所以如实分开。**第 6 件不是「全签」**：留白的 3 条不因这次签字变成通过（理由逐条写在第六节）。

## 二、第 1 件：业务轮人工验收 `MEETUS-AC-009`

**范围**：合并轮 `meetus-004-r6`（业务项目 meet-us，业务上收口「年份归一化统一」这一项）。

**机器判词（复核者独立给出，不是助手的转述）**：**成立**。复核者的 8 条发现＝6 条要求成立 ＋ 2 条非阻塞观察。

**这一轮的整体读数**：派工 5 次全部完成；构建者交付、复核者批准；预算 24 次里用了 5 次；**厂商调用 0 次**；暂停 0 次；失败 0；被拒 0；轮内运行时违规 0；写面越界 0；只读面变更 0；Git 写入 0。

**18 条要验读数**：10 条成立（A1、A2、A3、A4、A6、B1、D1、D2、D4、D5）、1 条部分成立（D3：同运行接续成立，预算预警分支未触发）、**7 条未取证**（A5、B2、B3、B4、C1、C2、C3——那一轮没有暂停、也没有网络故障，负责人的手工断网窗口没有用上）。

**证据（转录时实测摘要）**：

| 材料 | sha256 |
|---|---|
| `docs/reviews/2026-12-02-meetus-004-r6-round-result.md` | `f8a0acbabd0a5fe15b434e4d3ee8700dde319e8e8e7fd6e2636a0ff0a05c163b` |
| `docs/reviews/2026-12-02-real-round-merge-evaluation.md` | `ed5a2bf2d97c6c346934ef06dab841d96bb02e8d919cc2e298dd891f59ee1885` |
| `.sop/real-round-registry.json` | `b8fbc2171d93e7b8b95eb25fad6a7387dbfcb39e55db9b72dc14c71e91fa8cc6` |

**这一签**明确**不覆盖**什么（照抄事实，不夸大）：

- **不覆盖**那 7 条未取证的读数（A5、B2、B3、B4、C1、C2、C3）——它们仍是「未取证」，不是「通过」；
- **不覆盖**「入库前归一化的真实落库效果」——那一轮**没有连开发库、没有执行 DDL、没有跑端到端链路**；
- **不覆盖**业务仓全量套件里那次无关的偶发失败（`AudioToolProcessTest.timeoutCleansParentAndChild`，已单开跟进项 `B1-S1-DB`，归属业务仓 ASR 工具链责任方）；
- **不覆盖**复核者那条「把 `maef.guardian` 用例加入定向清单」的申请（`R-FIX-262`，等负责人改业务仓常设授权档）；
- **不构成**发布／部署／生产访问授权，**不扩** release 范围，**不解除**任何既有禁制；
- **不能证明这个系统没有别的缺陷**——任何一轮都证明不了这一点。

**负责人要做的**：看一眼上面的范围与证据，答复一句「签」或「不签」即可。助手据此**如实转录**一份 `docs/approvals/2026-12-02-MEETUS-AC-009-owner-acceptance.json`（含 `self_signed: false`、答复原话、范围、绑定材料摘要），**并在转录后把 `MEETUS-AC-009` 的状态改成已验收**。

## 三、第 2 件：真实业务轮的规程

**范围**：`B1-S1-CY` 那一件——**规程本身**（`docs/real-round-protocol.md`）、**轮次台账**（`.sop/real-round-registry.json`）、**机器检查**（`tests/project/real-round-registry.test.ts`，9 条）、**两个模板**（`templates/rounds/morgan-led-task.md`、`templates/rounds/morgan-led-instructions.md`）、以及**框架侧真的会拒**（准备阶段读不到要验清单就以 `verification_checklist_missing` 退出码 3 拒开）。

**机器判词**：9 条检查全部通过；对**故意改坏的副本**判红（把一条本地用例指向不存在的用例名即判红）；框架侧拒开已用真实业务轮的任务书原文实测（读出 18 条，与台账一致）。

**证据（转录时实测摘要）**：

| 材料 | sha256 |
|---|---|
| `docs/real-round-protocol.md` | `12ff4251bf25b8d4dac67ce9d55f5ca309f4c0336f2bed67a9d914c579b1c1b5` |
| `.sop/real-round-registry.json` | `b8fbc2171d93e7b8b95eb25fad6a7387dbfcb39e55db9b72dc14c71e91fa8cc6` |
| `tests/project/real-round-registry.test.ts` | `e42e607032f0550c504de13aa952e6ab1fa7233d6d4f53be483f37559fc55d66` |
| `templates/rounds/morgan-led-task.md` | `524116b96b37f873296f36d0a1928686d38bdcc1a4fdbe17f9de636859e76321` |
| `templates/rounds/morgan-led-instructions.md` | `b2d8fcf2778203d5ec54e36b6a957b0db485c96a821793863151b84fabf0b472` |

**这一签**明确**不覆盖**什么：

- **不覆盖**「本地回归集已补齐」——仍开放的欠修里还有一条「本地用例待补」（`R-FIX-254`）；
- **不覆盖**「每一轮真跑都会发生」——台账里只有已经跑过的那几轮；
- **不覆盖**任何一条**人工验收**（业务轮的验收另见第二节）。

**负责人要做的**：答复一句「签」或「不签」；签了就按上一轮的先例转录成 `docs/approvals/2026-12-02-real-round-protocol-owner-acceptance.json`。

## 四、第 3／4／5 件：材料还不存在（如实登记，不做成「等签字」）

| # | 缺什么 | 关闭路径 |
|---|---|---|
| 3 | 一次**真跑**的演示（发行包在无源码机器上）、插件在真实 Desktop 加载、演示的验收清单读数 | 负责人批 `RUN-REQUEST.md`（含三个角色模型与预算）＋ 批准全局插件注册 ＋ 跑一轮 → 材料在 `docs/releases/2026-11-27-f28-windows-x64-beta/DEMO-ACCEPTANCE.md` 的清单里 |
| 4 | 一次**真实模型故障**（额度耗尽／限速／网络超时／报文格式）的分类事件与可信终态暂停的读数 | 需要一轮真的发生故障的轮次；负责人可本人**手工断网**制造（办法与代价见 `docs/reviews/2026-12-02-next-real-round-request.md`） |
| 5 | 复核者的**操作系统级隔离执行器** | 本机没有 docker／podman／Windows 沙箱；这是结构性缺口，**不能靠签字闭合**，也不该签 |

## 五、助手会怎么转录（负责人给了话之后）

按上一轮的先例（`docs/approvals/2026-11-22-F-27-owner-acceptance.json`）：

1. 新建 `docs/approvals/<日期>-<事项>-owner-acceptance.json`，字段照旧：`record_kind`、`task_id`、`requirement_id`、`run_scope`、`state`、`approved_by`、`approved_at`、**`self_signed: false`**、`answer_source`（**负责人的原话逐字**）、`owner_decision`、`scope_of_acceptance.accepted` / `.not_claimed_by_this_acceptance`、`residuals_accepted_as_open`、`bound_artifacts`（各行 sha256 为**转录时实测值**）、`not_done`；
2. 把账本里相应卡片的状态与验收条目改成**已验收**（只改这一处，不顺手改别的）；
3. 把读数、风险、状态文档里的「人工验收待签字」改成「已由负责人于 <日期> 签字」，并写明**范围**；
4. **不改**任何机器判词，**不把**未取证写成通过。

**助手不代签、不自签、不代批、不扩权。**

## 六、第 6 件：伞卡 `B1-S1` 的 17 条验收条目——负责人 2026-12-02 给的签字范围与转录

**这一件已经处理完毕。** 负责人 2026-12-02 在看过伞卡 17 条的材料现状后，逐字答复「**14 条签、3 条留白**」（同一轮另有一句「按你的建议来」）。助手据此**如实转录**成 `docs/approvals/2026-12-02-B1-S1-AC-015-AC-031-owner-acceptance.json`（`self_signed = false`，验收人仍是负责人本人，助手只当记录者）。

### 一、签的 14 条

| 验收条目 | 一句话内容 | 支撑材料（转录时实测 sha256） |
|---|---|---|
| `AC-015` | 新注册合成目录，GUI 或 CLI 可选择 simple/team，选择后创建对应绑定记录 | `packages/maef-core/src/core.ts`（`e9770d08…`）、`packages/maef-core/tests/core.test.ts`（`84bc97b5…`，22 条全过） |
| `AC-016` | simple 恰好一个普通 Agent Session；team 恰好三个互异顶层角色 Session、无父会话 | 同上（core.test.ts 的两条：恰好 1 个普通 Agent／恰好 3 个互异顶层且 `parentId` 为 null） |
| `AC-017` | 重复初始化返回既有绑定，Session 数不增加 | 同上（重复初始化 session 数 4→4、`reused=true`） |
| `AC-018` | 同 key 不同内容 → CONFLICT | 同上（同 key 异内容 → CONFLICT） |
| `AC-019` | 异 key 同 mode 复用原实例；异 mode → MODE_CONFLICT；unknown 仍占活动名额 | 同上（另见 `.sop/evidence/b1-s1-b/result.json` `018dff16…`） |
| `AC-020` | 并发请求串行化，仅创建一组 Session | 同上（`exclusive()` 串行化；`store.transaction` 占活动名额） |
| `AC-021` | 已知部分失败保留已完成 Session，状态 partial；显式恢复仅续做确认未成功的步骤 | 同上（partial 保留已完成步骤、显式恢复只重试失败步） |
| `AC-023` | 查询既有绑定返回真实 Session 状态；不存在 → reconciliation_required | 同上（查询返回真实状态；reconcile 报问题转 `reconciliation_required`；状态派生时 `reconciliation_required` 优先于 `partial`） |
| `AC-026` | 非目标／未注册项目清空旧数据、不查询 | `plugins/maef-desktop-panel/src/core-access.ts`（对未注册目录返回 `unregistered` 且不发团队状态请求） |
| `AC-027` | 新项目注册流程：用户确认允许目录后才注册／创建 | `packages/maef-core/tests/core.test.ts`（注册绝对项目根且幂等） |
| `AC-028` | 绝对路径作为项目根目录合法，经 realpath／授权校验 | 同上（`canonicalize` 跟随 junction；Windows 的 8.3 短名与长名是同一处，短名不被展开成另一处） |
| `AC-029` | 错误目录／越权根目录／junction 逃逸被拒绝，无 Session 创建 | 同上（拒收相对根、`allowedRoot` 越界根、不存在的根） |
| `AC-030` | 模式冲突返回 MODE_CONFLICT，保持原实例 | 同上（异 mode → MODE_CONFLICT，原实例保留） |
| `AC-031` | Core 独立进程可发现／认证；Desktop 关闭后 CLI 可查询，重启核对持久身份；错误服务／令牌被拒 | `tests/integration/cli-process.test.ts`（1 条）、`tests/integration/core-http.test.ts`（3 条）、`.sop/evidence/b1-session-binding/2026-11-16T08-39-33-849Z-37fcd1.json`（`d368b031…`，20 条实测全过：原生 2.3.0、simple／team 各一条持久 session、Core 重启换 epoch 后按持久 id 重新接上且不新增 session、另一数据域同 id 返回 404 且 listLength=0） |

**另附 GUI 侧的读数**（属 `AC-025` 的支撑材料，**不作为 `AC-025` 通过的依据**）：`packages/maef-gui/tests/view-model.test.ts`（`06dabac1…`，14 条）、`tests/integration/gui-parity.test.ts`（`13010676…`，16 条）、`docs/reviews/B1-session-binding-gui-slice-result.md`（`9b93b8ee…`）、`docs/reviews/B1-gui-boundary-fix-result.md`（`843bd62f…`）、`docs/reviews/B1-gui-review-fixes-result.md`（`ace0a038…`）。

### 二、留白的 3 条（**不因这次签字变成通过**）

| 验收条目 | 为什么留白（照抄事实） |
|---|---|
| `AC-022` | 结果未知的真实故障窗口**复跑**没做，独立复核者对这一条的**复核**也没做；本地用例守着机制本身，但本地用例不能替真实故障窗口签字。 |
| `AC-024` | 「换库检出」（整库复制／备份还原／历史回滚后的身份一致性）**按既有裁定不在本阶段范围**，**永远不得声称**已通过——这条留白是口径约束，不是待办。 |
| `AC-025` | 图形面板与命令行**双入口一致**未做完：桌面插件从未在真实 Desktop 里加载过（全局插件注册未获批），web 面板与 CLI 的口径统一尚未验证完毕。 |

### 三、这一签明确**不覆盖**什么

- **不覆盖**上面留白的 3 条；
- **不覆盖**「伞卡整卡已交付」——卡片状态仍是 `in_progress`／`partial`，`delivery_disposition=backlog` 与延后理由**一个字未改**；签字 ≠ 整卡交付；
- **不覆盖**原生持久数据实例身份（换库检出）——**永远不得声称**；
- **不覆盖**独立复核者隔离执行器（F-19）——那是**结构性缺口**，**不能靠签字闭合**；
- **不覆盖**`AC-068` 的真实故障分类读数；
- **不构成**发布／部署／生产访问授权，**不扩** release 范围，**不解除**任何既有禁制；
- **不能证明这个系统没有别的缺陷**。

### 四、这一签**没有**做的（如实登记）

助手**只转录**：写答复原话、范围、绑定材料摘要（`self_signed = false`）；**不改**任何机器判词；**不把**留白的 3 条写成通过；**不代签**、**不自签**、**不代批**、**不扩权**。
