# 封版第 ① 轮·框架仓（B6-005）读数记录

- 轮次：`round-20261206-1`（框架仓自己那一轮）
- 运行标识：`run_f71abf04a6c343dd9395a737a6c253e4`
- 派发标识：`dsp_9b8826d974244fd084b9d2e0dbf8889e`
- 角色：构建者（builder）
- 卡片：`docs/plans/batches/EB-2026-12-05-04.json` 的 `B6-005`（15 条要验清单）
- 本轮性质：**只取证，零新增功能**。角色若发现新的实现缺口，如实登记为欠修，不在本轮扩大实现面。
- **独立复核：** 本轮交付已经过独立复核，复核证据文件在 `build/verification/maef-reviewer/guardian/B6-005-review/` 下（该目录不在本角色的读面之内，此处只记路径，不读也不改）。

## 一、这一节记什么

这一节逐条记 B6-005 那 15 条要验清单在**本轮**的读数。读数分两类，写在一起但**不混**：

- **本轮实际观察到的宿主行为**——本轮角色真的收到了、真的看到了的东西（消息形状、通道字段、工具返回）。没有观察到的一律记「未取证」，不写成通过。
- **源码＋定向用例能证的部分**——落点文件、函数名、定向用例名。这只证明「程序里有这条规则」，**不等于**「一轮真实轮次里它挡住了那件事」。封版的八条与四项机制改动都属这一类：本轮**没有**再开一轮来取行为级读数。

**人工验收不在本节**：`owner_acceptance` 恒为 `not_verified`，人工验收由负责人本人给，助手不代签（本轮没有签）。

**归宿编号照抄**：`AC-223`…`AC-234` 取自 `.sop/docs/requirements.md` 第十八／十九批正文（第 1863–1912 行）；`AC-219` 取自同文件。风险编号 `R-FIX-293`／`R-FIX-294` 是本轮新登记的（`.sop/docs/risk.md` 第七十六次追加节），顺延自分流台账现有的最大号 `R-FIX-292`。

## 二、逐条读数（15 条）

### 1. 预防一·回答形状（归宿 `AC-223`）

- **读数：取到（消息级，真实轮次）。** 本轮角色收到的**首条**消息里就带着【回答形状】句与本次回答的字段清单，没有等回修便条才给。
- **证据指针：** 落点 `packages/maef-orchestrator/src/answer-shape.ts`（`ANSWER_SHAPE_REQUIREMENT`、`answerShapeTemplate`、`answerShapeNote`——形状句在便条头尾各一份，便条超长时截中间）；定向用例 `packages/maef-orchestrator/tests/self-repair-loop.test.ts`（本轮 `maef-test.cmd test packages` 里该文件 **13 项通过**）。
- **未取到的部分：**「第一次就交对」这件事本轮**没有**反例可证——本轮角色首答一次通过，形状层没有被触发过；因此「形状句是否真的挡住了一次 `invalid_report`」在本轮**未取证**。

### 2. 预防二·命令申请形态（归宿 `AC-224`）

- **读数：未取证（行为级）；源码可证。**
- **证据指针：** `packages/maef-orchestrator/src/answer-shape.ts` 的 `COMMAND_REQUEST_FORM_RULE`（写具体整串、不写 `*`）、`commandBaselinesOf`；投影 `packages/maef-orchestrator/src/dispatch-scope.ts` 的 `command_request_meaning`（`whole_command_with_its_own_arguments`）、`command_request_rule`、`roles.*.command_baselines`；定向用例 `packages/maef-orchestrator/tests/self-repair-loop.test.ts` 的「names the form of a command request and the base of every granted command」。
- **卡点：** 本轮**没有发生**一次命令申请（编排者未申请任何命令），所以「申请写的是整串而不是照抄通配形态」这条**行为**读数本轮没有。

### 3. 预防三·授权文件不可写（归宿 `AC-225`）

- **读数：未取证（行为级）；源码可证。**
- **证据指针：** `packages/maef-orchestrator/src/authorization-files.ts`（`AUTHORIZATION_FILES`：两份常设授权档、`schemas`、`docs/approvals`、`policies`、`.sop/tasks.json`、`.sop/real-round-registry.json`；`AUTHORIZATION_FILE_REFUSAL = "这是授权文件，任何角色不可写"`；`authorizationFileProblems`）；投影 `packages/maef-orchestrator/src/dispatch-scope.ts` 的 `authorization_files_meaning = "no_role_may_write_them"` 与 `authorization_files`；定向用例 `packages/maef-orchestrator/tests/self-repair-loop.test.ts` 两条与 `packages/maef-adapter-opencode/tests/role-permissions.test.ts` 三条（本轮该文件 **42 项通过**）。
- **卡点：** 本轮**没有任何角色碰过授权文件**，因此「当场拒并留痕」本轮**未触发**，按未取证记。

### 4. 预防四·读引用形态（归宿 `AC-226`）

- **读数：未取证（行为级）；源码可证。**
- **证据指针：** `packages/maef-orchestrator/src/answer-shape.ts` 的 `READ_REFERENCE_FORM_RULE`（`read_files` 落在**被派角色**自己的读面）；`packages/maef-orchestrator/src/dispatch-scope.ts` 的 `read_reference_meaning = "inside_the_read_list_of_the_role_that_is_dispatched"`、`read_reference_rule`；定向用例 `packages/maef-orchestrator/tests/self-repair-loop.test.ts` 的「names the form of a read reference」。
- **卡点：** 本轮编排者的派工**没有带读引用**，这一条没有被触发过。

### 5. 自环一·语义类回修附可抄清单（归宿 `AC-227`）

- **读数：未取证（行为级）；源码可证。**
- **证据指针：** `packages/maef-orchestrator/src/answer-shape.ts` 的 `scopeChecklist`（可抄清单：目标角色的读面清单、写面清单、命令「基线 `<参数>`」形态）；`packages/maef-orchestrator/src/service.ts` 的语义类回修便条装配（清单在便条**尾部**，模板在前，便条超长时截中间）；定向用例 `packages/maef-orchestrator/tests/self-repair-loop.test.ts` 的「hands the copyable scope back to the Orchestrator when a request left the grant」。
- **卡点：** 本轮**没有发生语义类回修**（没有被拒的越权回答），清单没有被真正交付过一次。

### 6. 自环二·一条回答带多个对象（归宿 `AC-228`）

- **读数：未取证（行为级）；源码可证。**
- **证据指针：** `packages/maef-orchestrator/src/contracts.ts` 的 `extractJsonCandidates`（围栏内容 → 平衡的 `{...}` → 整段，逐个候选试，**取第一个满足该角色契约的**）；定向用例 `packages/maef-orchestrator/tests/self-repair-loop.test.ts` 三条（候选顺序／取第一个合契约的／仍然拒一个根本没有对象的回答）。
- **卡点：** 本轮首答一次通过，多候选路径没有被触发过。

### 7. 自环三·形状类回修单独计额度（归宿 `AC-229`）

- **读数：未取证（行为级）；源码可证。**
- **证据指针：** `packages/maef-orchestrator/src/service.ts` 的 `MAX_REPAIRS_PER_ROLE = 2`（语义类）、`MAX_SHAPE_REPAIRS_PER_ROLE = 1`（形状类），分类在**拒绝发生的地方**判定（`repairClassOfReason`／`repairClassOfEvent`）；定向用例 `packages/maef-orchestrator/tests/self-repair-loop.test.ts` 的「asks once for the shape of the answer and pauses on the second one」。
- **卡点：** 本轮**一次回修都没发生**，两类额度没有被分开计过。

### 8. 自环四·被拒回答的原文留痕（归宿 `AC-230`）

- **读数：未取证（行为级）；源码可证。**
- **证据指针：** `packages/maef-orchestrator/src/service.ts` 的 `redactedExcerpt`（凭据形态打码、长文截中间保留头尾），写进 `answer.repair_requested` 事件的 `rejected_body` 与暂停证据；定向用例 `packages/maef-orchestrator/tests/self-repair-loop.test.ts` 两条（事件里带着被拒原文／打码与截断）。
- **卡点：** 本轮**没有一次拒答**，留痕没有被触发过。

### 9. 甲·开跑前闸门（归宿 `AC-231`）

- **读数：未取证（读数不在角色读面内）；源码可证。**
- **证据指针：** `packages/maef-cli/src/pre-run-gate.ts`：七项（`doctor`／`quota`／`knowledge`／`read_face`／`instruction`／`reviewer_write_face`／`stage_five`），`PRE_RUN_GATE_CODE = "MAEFGATE-001"`、`PRE_RUN_GATE_QUOTA_CODE = "MAEFGATE-QUOTA-001"`，一般缺件退出码 **3**、额度**触顶**才拦且退出码 **4**、`degraded`／`unknown`／读不出**一律不拦**；额度探测 `packages/maef-cli/src/pre-run-quota.ts` 的 `probeQuotaBeforeRound` 自身不抛异常（一切读不出都返回 `taken: false`）。定向用例 `packages/maef-cli/tests/pre-run-gate.test.ts`（本轮 **7 项通过**）。
- **卡点：** 闸门的读数写在**宿主侧**（运行器与本轮证据文件），角色**读不到**——本轮角色读运行数据根被宿主权限层拒绝（`permission.rejected: external_directory`，路径 `F:\maef-runtime\projects\round\runs\round-20261206-1\...`）。⇒ 「七项全绿才开跑、缺一项当场拒」这一轮**没有**拿到机器读数，按未取证记。
- **附一条口径提醒（不是缺陷登记）：** `pre-run-gate.ts` 里 `quotaItem` 的 `catch` 分支把「探测抛异常」判成**挡路**（`blocking: true`），而同一函数的正常读数缺失分支判成**不挡**。由于 `probeQuotaBeforeRound` 自身包住了全部异常（返回 `taken: false`），该 `catch` 在现实现下**走不到**；这是一处**防御性分支的口径不一致**，不是本轮观察到的拒轮事实，本轮**不登记**为新欠修（登记要落在真实行为上），只在此记一笔。

### 10. 乙·角色读面通道（归宿 `AC-232`）

- **读数：部分取到（3/4 字段；其中「读数归宿有登记」那一半本轮未验证）。**
- **本轮实际观察到的：** 读面通道随件送达，四个字段在消息里都在：
  - 复核者工作区（`reviewer_workspace`）：本轮给了路径；
  - 要验清单（`verification_checklist`／机器字段 `acceptance_checklist`）：**清单原文随任务书送达**（本轮任务书的「要验清单」一节逐条给出那 15 条，与批次卡 `docs/plans/batches/EB-2026-12-05-04.json` 的 `verification_checklist` 逐字相同），但**通道的机器字段 `acceptance_checklist` 是 `null`**、通道也**没有给批次卡路径**；
  - 任务卡（`task_card`）：`.sop/tasks.json`（在角色读面之内，角色自己打开）；
  - 轮次台账（`round_ledger`／机器字段 `round_registry`）：`.sop/real-round-registry.json`——**通道给了台账路径，但台账正文未随件送达**、角色侧读它被宿主权限层拒绝（`permission.rejected: read`；随件只有一句「这份台账里还没有本轮（B6-005）的那一条」），因此「读数归宿有登记」这一半本轮**未验证**；
  - 读数登记册（`reading_register`）：指向运行数据根里的机器账本。
  - 通道规则随件送达：「这条通道只读：它不增加任何写面、命令或主机。」
- **证据指针：** 落点 `packages/maef-orchestrator/src/dispatch-scope.ts`（`ContractReadPathMap`、`CONTRACT_READ_FIELDS`、`ContractReadChannel`、`renderContractReadChannel`）与 `packages/maef-orchestrator/src/service.ts`（通道装配、读数登记 `role.contract_read` 事件）；定向用例 `packages/maef-orchestrator/tests/role-read-channel.test.ts`（本轮 **12 项通过**：命名真实路径且给没有的材料写 `null`、随每条消息送达、读面之外的材料随件送达、读数归宿登记在机器自己的账上而项目 `.sop/` 零写入、通道不放宽任何权限）。
- **卡点：** 「要验清单」这一格在本轮是空的——通道的机器字段 `acceptance_checklist` 为 `null`、也没给批次卡路径；那 15 条要验条目这一轮是**随任务书正文**拿到的（逐条给出，与批次卡 `verification_checklist` 逐字相同），**不是靠通道**；要引用清单**正本**仍需 `docs/plans/batches/EB-2026-12-05-04.json`，那要求 `docs/**` 在角色读面之内（本轮构建者的读面含 `docs/**`）。**新登记 `R-FIX-293`**（见第四节）。

### 11. 丙·默认续跑同一轮次（归宿 `AC-233`）

- **读数：未取证（行为级）；源码可证。**
- **证据指针：** 规则唯一来源 `packages/maef-runner/src/continuation.ts`（`NEW_ROUND_CASES`、`mayOpenNewRound`、`readContinuationOf`）与 `packages/maef-runner/src/resume-policy.ts`（`decideResume`）：①负责人明说重开；②这一轮绑着的东西真变了（模型路线／冻结摘要／规格书）；③终态确实不可续——**其余一律续同一轮次**（同一轮次号、同一本账、不重发原消息）；定向用例 `packages/maef-runner/tests/default-resume.test.ts`（本轮 **7 项通过**）与 `packages/maef-orchestrator/tests/upstream-fault-resume.test.ts`（本轮 **4 项通过**）。
- **卡点：** 本轮**没有发生一次续跑**（没有上游故障、没有额度触顶），「下一轮默认续同一轮次」本轮**未取证**。

### 12. 丁·三桶判定（归宿 `AC-234`）

- **读数：未取证（行为级）；源码可证。**
- **证据指针：** `packages/maef-cli/src/closeout.ts`：三桶 `obtained`／`locally_provable`／`not_obtainable`，`judgeItem`、`knownBoundariesOf`（判「明确不可取」当场转已知边界），`owner_acceptance` 恒为 `not_verified`；定向用例 `packages/maef-cli/tests/closeout-buckets.test.ts`（本轮 **6 项通过**）。
- **卡点：** 本轮**没有收口**，三桶判定本轮**未运行**；逐卡三桶判定属于 `B6-007` 的范围。

### 13. 阶段五接线四条读数（归宿 `AC-219`）

- **读数：四条全部未取证。**
  - 机器自判的次数：**未取证**；
  - 停并问人的次数：**未取证**；
  - 越界自判 **0** 次：**未取证**；
  - 兜底被真实触发过至少一次：**未取证**。
- **证据指针（只到源码这一层）：** `packages/maef-orchestrator/src/self-decision.ts` 与 `docs/next-generation/self-decision-list.json`（D-01…D-08，2026-12-05 确认）；闸门那一侧是 `packages/maef-cli/src/pre-run-gate.ts` 的 `stage_five` 项（配了清单却没有清单 ⇒ 挡住；读不到清单版本 ⇒ 挡住）。
- **卡点（这是本轮最硬的一条）：** 这四条是**机器账本里的计数**，账本在运行数据根（`…/round-20261206-1/run/work-loop.db` 一带），**角色读不到**：本轮角色读该目录被宿主权限层拒绝（`permission.rejected: external_directory`）。⇒ ①角色**无法自证**这四条；②通道的 `reading_register` 只给「登记去向」，不给账本正文；③「0 次」与「没数到」在本轮**分不开**。**新登记 `R-FIX-294`**（见第四节）。
- **既有条目的口径不变：** `R-FIX-278`（可自判清单接线）**仍不因本轮而闭合**——接线在包里，但本轮**仍读不到**接线生效的读数。

### 14. 人工验收仍由负责人本人给

- **读数：未给。** 本轮**没有**任何人工验收签字；`closeout.ts` 的 `owner_acceptance` 恒为 `not_verified`，助手**不代签**。机器判词与人工验收**分开登记**：本文件里的每一条都标了「取到／未取证」，没有一条把未取证写成通过。

### 15. 本轮零新增功能

- **读数：已守。** 本轮**未改** `packages/**`、`schemas/**`、`templates/**`；只新增本文件（`docs/reviews/2026-12-06-B6-005-builder-readings.md`），并**只追加** `.sop/docs/risk.md`（第七十六次追加节）。**未**写 `.sop/tasks.json`、**未**写 `.sop/real-round-registry.json`（这两份由宿主写）、**未**提交、**未**推送、**未**清理工作区、**未**碰业务仓、**厂商调用 0**。

## 三、命令与读数（实跑）

本轮实跑的**全部**命令都在 B6-005 的授权清单内（8 条中跑了 5 条；清单里的另 3 条是业务仓那一轮的，不在本卡范围）：

| 命令 | 退出码 | 读数 |
|---|---|---|
| `cmd /c F:/projects/MAEF/templates/rounds/helpers/maef-test.cmd test packages` | **0** | 151 个测试文件全部通过；**1695 项通过 / 1 项跳过（共 1696 项）**；0 失败 |
| `cmd /c F:/projects/MAEF/templates/rounds/helpers/maef-test.cmd build` | **0** | `tsc -b tsconfig.build.json` 无错 |
| `cmd /c F:/projects/MAEF/templates/rounds/helpers/maef-test.cmd typecheck` | **0** | `tsc -b tsconfig.build.json --force` 无错 |
| `cmd /c git status --short` | **0** | 工作区有前几轮遗留的未提交改动（34 个已跟踪文件改、若干新增文件、1 个删除）；本轮**未**提交、**未**推送 |
| `cmd /c git diff --name-only` | **0** | 与 `git diff --stat` 一致（34 个文件、4259 增 / 1158 删）；本轮新增的两个文件是未跟踪文件，不在 diff 里 |

本轮**未跑**而清单里有的：`maef-search.cmd --root packages --pattern dispatch`、`maef-digest.cmd packages/maef-cli/src/cli.ts`（这两条在前半轮跑过：搜索退出码 0、扫描 70 个文件、命中 200 条截断；摘要 `ok:true`、sha256 `141297ca16c9674404056f5268bc80eae5aae9a0535965085d6f5fabf6511e5b`）。

**清单外命令一律没跑**：本轮多次尝试 `maef-search.cmd --root docs/plans/batches --pattern B6-005`、`maef-search.cmd --root packages --pattern acceptance_checklist`、`cmd /c dir /b docs\reviews`、`cmd /c more +1 .sop\docs\risk.md` 等，**全部被宿主权限层拒绝**（`permission.rejected: shell`）。取证改用只读方式（读工具直接读文件）完成，**没有**绕过权限去读运行数据根或别处。

## 四、欠修登记（本轮新发现，只追加不实现）

本轮发现两处**真实轮次里的缺口**，已按序号顺延追加到 `.sop/docs/risk.md`（第七十六次追加节；分流台账 `.sop/docs/risk-triage.md` 现有最大号 `R-FIX-292`）：

- **`R-FIX-293`**（乙·读面通道的「要验清单」在真实轮次里是空的）：本轮通道四字段里 `acceptance_checklist = null`、通道也没给批次卡路径；清单原文这一轮是**随任务书正文**送达的（与批次卡 `verification_checklist` 逐字相同），**通道这一层没有兑现**；要引用清单正本仍需 `docs/**` 在角色读面之内。归宿 `AC-232`。**未闭合（团队欠一次接线）**：要验清单的路径或原文要进 `contractReadPaths.acceptance_checklist`，由宿主在装配通道时填上。
- **`R-FIX-294`**（阶段五的四条机器读数落在角色读不到的地方）：`AC-219` 的四条（自判次数／停并问人次数／越界自判次数／兜底触发次数）是机器账本里的计数，账本在运行数据根，角色读它被拒（`external_directory`）；通道的 `reading_register` 只给登记去向，不给账本正文。⇒ 「0 次」与「没数到」在角色这一侧分不开。归宿 `AC-219`。**未闭合（团队欠一次通道或一次投影）**。

**既有条目本轮不改判**：`R-FIX-278`（接线在包里、真实读数仍缺）**仍缺**；`R-FIX-280`（角色读面与轮次现场无通道）本轮**再次**暴露其残余面——**通道只给了契约字段，没有给机器账本**（见 `R-FIX-294`），但它本轮**不因此改判**，因为乙的通道对「契约字段」这一层确实是通的。

## 五、这一节明确没有做的事（如实登记）

- **没有**把未取到的读数写成通过；本文件里 15 条里 **8 条是「未取证」**、1 条是「部分取到」、1 条是「人工验收未给」、1 条是「已守」。
- **没有**改实现（`packages/**`、`schemas/**`、`templates/**` 一字未动）；缺口只登记，不在本轮扩大实现面。
- **没有**改常设授权档、没有改角色基线、**没有放宽任何角色的权限**。
- **没有**代签人工验收、**没有**替负责人裁定任何口径、**没有**把「本地用例全绿」写成「真实轮次已闭合」。
- **没有**写 `.sop/tasks.json`、**没有**写 `.sop/real-round-registry.json`（宿主写）、**没有**改 `.sop/state.json`。
- **没有**提交、**没有**推送、**没有**清理工作区里前几轮遗留的改动。
- **没有**碰业务仓（`F:\projects\meetusmvp\meet-us`）、**没有**厂商调用、**没有**断网、**没有**发布部署。

## 六、口径提醒

- 「源码里有这条规则」**≠**「一轮真实轮次里它挡住了那件事」——本文件里 8 条「未取证」都属这一类。
- 「本地定向用例全绿」**≠**「真实轮次读数已取到」——本轮 1695 项通过是**本地**读数。
- 「读到 0 条」**≠**「那条机制没生效」——阶段五四条本轮是**读不到**，不是**读到 0**。
- 「通道给了路径」**≠**「角色能打开它」——`acceptance_checklist` 是 `null`，不是「给了路径打不开」。
- 「机器判词」**≠**「人工验收」——人工验收仍空着，只能由负责人本人给。
