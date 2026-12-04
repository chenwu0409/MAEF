
# 批次批准之后自动起下一轮（接线已做完）——`R-FIX-184` 闭合

**日期**：2026-12-04　**卡**：`B1-S1-DK`（整合轮·本地侧）　**验收条目**：`AC-212`
**写面**：`packages/maef-cli/src/**`、`packages/maef-orchestrator/src/**`、`schemas/**`、`docs/**`、`.sop/**`（批次 `EB-2026-12-03-01` 的批准范围）
**没有做**：没有代跑那一轮、没有代签人工验收、没有代批、没有改业务仓任何文件、没有推送、没有发布部署。

## 一、这一件是什么

负责人 2026-12-04 的指示是「优先完成 harness 核心功能」。这件事是 harness 核心功能里一直缺的一段：**负责人批准一个批次之后，MAEF 自己往下做**——不是算出下一张任务就停住，而是把那张任务变成一轮真的开跑起来的轮次。

- **改前**：批次批准之后，MAEF 能算出「下一张任务是什么」，但那张任务不会自己开跑（缺口 GAP-11-1）。断点是「负责人的决定停在一次会话里」。
- **改后**：一条固定入口 `maef work-loop batch start-next --plan <批次计划> --approval <批次批准> --project <项目目录>` 一次做完：推出下一张任务 → 备料 → 冻结 → 由批次批准转录出这一轮的批准 → 起跑 → 把这一轮的读数写回批次状态。

## 二、八条口径（本批定稿，每条都能在代码里指出地方）

| # | 口径 | 落在哪儿 | 不满足时的读法 |
|---|---|---|---|
| 1 | 批次批准必须覆盖计划摘要 | `approvalCoversPlan()` | 拒 `batch_approval_does_not_cover`（退出码 3） |
| 2 | 批准必须是**人**的决定，且带负责人的原话 | `decision.actor_type === "human"` 且 `decision.reason` 非空 | 拒 `batch_approval_not_human`／`batch_approval_without_words`（退出码 3） |
| 3 | 本轮接受哪些风险：批次计划新增的 `accepted_risks` 与 `accepted_dependency_exception`（任务级优先，批次级为默认；`none`＝不接受任何依赖例外）。**程序一律不代填** | `acceptedRisksOf()`／`acceptedDependencyExceptionOf()` | 拒 `accepted_risks_missing`（退出码 3） |
| 4 | 这一轮要证明什么：批次计划任务级的 `verification_checklist`；没有就取卡上的 `verification_plan.expected` | `verificationChecklistOf()`／`cardProofs()` | 拒 `verification_checklist_missing`（退出码 3） |
| 5 | **一次批准批次代替逐轮批准**：这一轮的批准记录由批次批准**逐字转录**（`answer_source=human`、`self_signed=false`、`approved_by`＝批次批准的 `actor_id`、`expires_at`＝批次批准的到期） | `approvalRecord()`（新增 `approvedBy`／`expiresAt`） | 运行器自己读这份记录时**不拒**（定向用例证明） |
| 6 | 写面按任务收窄：常设授权档收窄成这张任务的写面（复核者的写面与验证命令**不收窄**——那是这一轮交报告的机器） | `narrowedGrantForTask()` | 拒 `task_scope_outside_grant`（退出码 3） |
| 7 | 任务写面超出批次批准范围 | `checkScopeSubset()` | 拒 `task_scope_outside_approval`（退出码 3） |
| 8 | 批次停在可数停止条件／卡不在本项目账本／卡已关闭 | `advanceBatch()`／`readTaskBinding()` | 拒 `batch_stopped`／`task_card_missing`／`task_card_closed`（退出码 3） |

**四项必须人给的一样都没有被自动化**：业务判据来自负责人的批次计划或他签过的卡；三角色模型来自项目常设的模型选择；本轮接受的风险来自负责人的批次计划；冻结摘要的批准来自负责人的批次批准。程序不写、不代填、不代签。

## 三、机器读数（全部是本地的）

### 3.1 定向用例（`packages/maef-cli/tests/batch-start.test.ts`，8 条）

| 用例 | 它证明什么 |
|---|---|
| 把派生出来的那张任务变成一轮已经备好料的真实轮 | 接线走得通：任务 → 请求稿 → 执行计划 → 冻结件 → 这一轮自己的批准记录 |
| 一次批准批次代替每张任务各自的批准：运行器读这一轮的批准记录时不拒 | 转录出来的批准记录**运行器自己读得出来**（摘要与范围事实用的是运行器自己的算法） |
| 这一轮的写面是批次任务的写面：常设授权档被收窄，收窄不出来就拒 | 写面按任务收窄；收窄不出来时拒 `task_scope_outside_grant` |
| 要验清单从已经写下来的地方来：卡上的 `verification_plan.expected` | 没有计划级清单时，清单取自卡 |
| 没有写风险接受就停在说清缺什么的地方：一个轮次都不起 | 缺风险接受时**一个轮次都不起**，并说清缺什么、怎么补 |
| 批次批准不覆盖这个计划的时候，一个轮次都不起 | 批准不覆盖摘要时拒 |
| 批次停在可数停止条件上的时候，一个轮次都不起 | 可数停止条件生效 |
| 卡不在本项目的账本里的时候，一个轮次都不起 | 卡不在账本时拒 |

### 3.2 对着现有批次计划的一次实测

| 命令 | 读数 |
|---|---|
| `maef work-loop batch validate --plan docs/plans/batches/EB-2026-12-03-01.json --approval docs/plans/batches/EB-2026-12-03-01.approval.json` | 退出码 **0**，摘要 `9a8941a2…e775`（批次计划与批次批准本身是通的） |
| `maef work-loop batch start-next --plan … --approval … --project . --format json` | 退出码 **3**，理由 `accepted_risks_missing`：**一个轮次都没起** |

**这一条不是缺陷**：批次批准绑着计划摘要，而「本轮接受哪些风险」是负责人的事。现有批次计划 `EB-2026-12-03-01.json` 与它的批准**一个字未改**——改了会改掉计划摘要、废掉负责人已经给的那一次批准——所以它现在停在说清缺什么的地方。**要自动起跑，需要负责人出一版带 `accepted_risks` 的批次计划并重新批准。** 助手不代填、不代批。

### 3.3 门禁（这一批跑过的命令与退出码）

| 命令 | 读数 |
|---|---|
| `npx tsc -b tsconfig.build.json --force` | 退出码 **0**（无输出） |
| `npx vitest run packages` | **142** 个测试文件、**1604** 条通过、**1** 条跳过、0 失败 |
| `npx vitest run tests/project` | **9** 个测试文件、**65** 条通过、0 失败 |
| `python scripts/validate-kit.py` | 退出码 **0**（任务卡 118、风险分流行 139） |

## 四、这一批明确没有做的事（如实登记）

- **没有代跑那一轮、没有代签人工验收、没有代批**：四项必须人给的东西一项都没有被自动化。
- **没有改现有批次计划与它的批准**（改了会改掉计划摘要、废掉负责人已经给的那一次批准）。
- **没有把本地用例当轮内实况**：读数来自本地定向用例与本地全量用例。
- **没有做发行包、没有动桌面看板**：这两件是负责人明确排在后面的。

## 五、落账清单（一次改动落多处）

① 需求正本 `.sop/docs/requirements.md`（新增 `AC-212`）；② 读数正本 `.sop/docs/validation.md`（第六十四节）；③ 风险正本 `.sop/docs/risk.md`（本批一节）；④ 分流台账 `.sop/docs/risk-triage.md`（`R-FIX-184` 由「待修」改判为**已闭合**）；⑤ 任务账本 `.sop/tasks.json`（卡 `B1-S1-DK`：`ac_ids` 加 `AC-212`、实现与用例加三个文件、新增一条清单项）；⑥ 计划正本 `docs/roadmap.md`；⑦ 接口协议正本 `docs/interfaces.md`（`I-43` 与批次计划的新字段）；⑧ 需求池视图 `docs/requirements/MAEF-followup-backlog.md`；⑨ 项目状态 `docs/PROJECT_STATUS.md`；⑩ 入口文件 `docs/START-HERE.md`（10.1 三条指纹重算、10.3 补一段）；⑪ 本底稿。
