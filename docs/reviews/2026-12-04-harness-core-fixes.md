# 2026-12-04 harness 核心两处缺陷的修复底稿

> 这一份是本批的**底稿**：改了什么、为什么这么改、读数是什么、哪些东西**没有**做。
> 读数正本在 `.sop/docs/validation.md` 第六十三节；风险账本 `.sop/docs/risk.md` 第六十二次节；分流台账 `.sop/docs/risk-triage.md`。
> 底稿不授予实施、真实模型运行或验收，也**不代签人工验收**。

## 一、这一批从哪里来

负责人 2026-12-04 的指示里有两件落在 harness 自身：

- **第一件事**：守卫拒绝的退出码与终态口径——轮次被规则当场拒绝时，宿主把它记成「失败、可续」，退出码 1，而同一轮的暂停行写的是「本轮不可续」。
- **另一件**：复核者交不出结论——复核者做完自己的探针与定向用例，但写报告时实例侧读会话消息失败，派发停在「未收敛」，报告没交出来，
  而且那一轮**既没有退出码也没有一行终态**，读数的人无法判断这一轮是还在跑还是已经结束。

同时负责人定了三件次序：**发行包先不做**、**桌面看板放后面**（优先完成 harness 核心功能）、**业务仓那一轮不是 harness 下一步的前置条件**。

这一批只做前两件。发行包与桌面看板本批一个字未动。

## 二、第一处：守卫的拒绝按「被拒、不可续」记

### 缺陷是什么

业务仓那一轮（`meet-us-20261204-5`）里，轮次被**绑定守卫**当场拒绝：

- 2026-12-04T02:58:07Z 的 `run.binding_mismatch`（规则源文档 27869 字符整份投递不了）→ 负责人侧看到退出码 **1**；
- 终态行写的是 `state=failed`／`resumable=true`／原因码 `MAEFRUN-WKL-001`；
- 而**同一轮的暂停行**写的是「本轮不可续，需要新的一轮和一个人来决定」
  （`this run may not be continued: the resume runs the same guard of the binding and is refused as well; a new run and a decision of a human are needed`）。

**两个口径互相打架**：同一轮既说「可续」又说「不可续」。读数的人拿到退出码 1 会以为「续跑就能接着走」，
但续跑会撞上同一把守卫、同样被拒。

### 怎么修

1. **退出码**：守卫这类**拒绝**按 **3** 记（不是 1），新增原因码 `MAEFRUN-WKL-002`（与「没做完」的原因码分开）。
2. **终态行**：写 `state=refused`、`resumable=false`，停它的是「绑定守卫」（`the guard of the binding of the run`）。
3. **终态行与暂停行用同一句口径**：那句「本轮不可续……」由运行器与编排者各写一次，**一致性由一条项目级用例守着**（不靠人记得改）。
4. **交接说明**：被拒的轮次写「这一轮被拒、不可续，需新的一轮和人的决定」。
5. **「失败」仍然分得开**：退出码 1 的轮次终态行仍是 `state=failed`／`resumable=true`。

### 落在哪里

| 文件 | 落了什么 |
|---|---|
| `packages/maef-runner/src/lib/contract.ts` | 新增原因码 `SAFETY_CODES.work_loop_refused = "MAEFRUN-WKL-002"`；`RUNNER_EXIT` 分开 `ok`／`failed`／`refused` |
| `packages/maef-runner/src/run.ts` | `isWorkLoopRefusal()`／`workLoopFailureOf()`；末段 `writeTerminal` 按被拒写终态行；退出码 refused→3 |
| `packages/maef-runner/src/round-terminal.ts` | 终态行的语义（谁停的、能不能续、原因码） |
| `packages/maef-cli/src/work-loop-commands.ts` | `workLoopExitCodeOf()`（导出给命令行层） |
| `packages/maef-cli/src/cli.ts` | `work-loop start`／`resume-run` 用它映射退出码 |
| `packages/maef-cli/src/round-commands.ts` | 交接说明的下一步 |

### 机器检查

| 用例 | 条数 | 断言什么 |
|---|---|---|
| `packages/maef-runner/tests/guard-refusal.test.ts` | 2 | 拒绝按 3 记、终态行 `refused`／不可续／停它的是绑定守卫；失败仍按 1 记、终态行 `failed`／可续 |
| `packages/maef-cli/tests/work-loop-exit-code.test.ts` | 4 | 完成 0；守卫拒绝 3；等人的暂停、预算到顶、还在跑都是 1；旧暂停不改变已完成轮次的 0 |
| `tests/project/guard-refusal-wording.test.ts` | 1 | 运行器与编排者那两句是**同一句** |

## 三、第二处：读不回报告时有可判的终态

### 缺陷是什么

复核者跑完了自己的探针与定向用例（当时读数 57 条全过、安全门禁通过），写报告时**实例侧读取会话消息失败**（`fetch failed`），
派发结果停在「未收敛」，**报告未提交**（复核通过计数 0）。

更麻烦的是：那一轮**没有一行可判的终态**——运行停在「还在跑」，读数的人无法判断这一轮是还在跑还是已经结束。

### 怎么修

1. **读会话失败会重读**：默认 3 次尝试、间隔 250 毫秒。实例是机器上的一个进程，忙或重启时会**答错而不是不答**，
   一次读失败不是这一轮的事实。
2. **三次都读不回来时，运行进入可判的暂停**（原因 `session_read_failed`），暂停行写明：
   - 「该角色的报告未提交」；
   - 「派工保持未知：宿主无法判断角色是否做过」；
   - 「这一角色的新派工需要新的一轮和人的决定」。
3. **尝试次数写进事件**（`dispatch.unknown` 的 `attempts`＝3）。
4. 派工的状态仍是 **unknown**——宿主确实无法判断角色做没做，这一点不假装知道。

### 落在哪里

| 文件 | 落了什么 |
|---|---|
| `packages/maef-orchestrator/src/attribution.ts` | `readWithRetry()`／`delay()`；`findInput`／`readMessages` 都重试；尝试次数带出来 |
| `packages/maef-orchestrator/src/service.ts` | `pauseOnReadFailure()`；`markUnknown(extra)` 写 `attempts`；`collectDispatch()`／`reconcile()` 两处调用 |

### 机器检查

| 用例 | 条数 | 断言什么 |
|---|---|---|
| `packages/maef-orchestrator/tests/report-not-delivered.test.ts` | 2 | 首次读失败后重读成功 ⇒ 派工收敛、运行照常往前走、没有多余的暂停行；持续读失败 ⇒ 运行 `paused`、原因 `session_read_failed`、事件里 `attempts=3`、派工仍是 `unknown` |

### 这一条**没有**闭合的部分（如实登记）

**复核者的独立结论仍未产出。** 那一条只能由真实轮次取证——复核者得被派工、得交出报告、结论得被登记。
**助手不代签、不代跑那一轮**，本条在分流台账里仍是「待修」。

**修好的是框架，不是那条独立结论。**

## 四、门禁读数（本批跑过的命令与退出码）

| 命令 | 读数 |
|---|---|
| `npx tsc -b tsconfig.build.json --force` | 退出码 **0**（无输出） |
| `npx vitest run packages` | **141** 个测试文件、**1596** 条通过、**1** 条跳过、0 失败 |
| `npx vitest run tests/project` | **9** 个测试文件、**65** 条通过、0 失败 |
| `python scripts/validate-kit.py` | 退出码 **0** |
| `python .sop/runtime/sop.py sync` ／ `check` ／ `audit` | 退出码均 **0** |

## 五、这一批**没有**做的事（如实登记）

- **没有代跑业务仓那一轮、没有代签人工验收、没有代批、没有改业务仓任何文件、没有推送、没有发布部署**：
  业务仓 `F:/projects/meetusmvp/meet-us` 至今**一个字未改**。
- **没有把本地用例当轮内实况**：两处修复的读数来自**本地定向用例与本地全量用例**；业务仓那一轮跑的是 beta.15 包，
  **不含本批这两处修复**——**修好的是框架，不是那一轮的读数**。
- **没有替负责人选下一条派工的方向**（让那一轮接着走还是先停），也没有代跑续跑。
- **没有做发行包、没有动桌面看板**：这两件是负责人明确排在后面的（看板另立 `R-FIX-273`，等负责人裁定）。
- **没有把复核者的独立结论写成已产出**。
- **没有改任何卡片的 `status` 与 `verification`**：卡 `B1-S1-DK` 仍是 `in_progress`／`partial`；卡 `B1-S1-DL` 一个字未改。

## 六、这次改动落了几处（一次改动落多处的清单）

① 读数正本 `.sop/docs/validation.md`（第六十三节）；② 风险账本 `.sop/docs/risk.md`（第六十二次节）；③ 分流台账 `.sop/docs/risk-triage.md`
（`R-FIX-276` 改判已闭合、`R-FIX-200` 理由更新）；④ 需求正本 `.sop/docs/requirements.md`（第八批节；`AC-210` 末句改成「已实现」＋新增 `AC-211`）；
⑤ 任务账本 `.sop/tasks.json`（卡 `B1-S1-DK`：`AC-211` 挂上、`R-FIX-276` 的清单项改判、新增一条清单项、实现与用例文件路径、下一步与状态说明追加）；
⑥ 计划正本 `docs/roadmap.md`（阶段三的验收条目与缺口、当前规模数字）；⑦ 接口协议正本 `docs/interfaces.md`（退出码口径、`I-34` 的拒绝语义与覆盖测试）；
⑧ 入口文件 `docs/START-HERE.md`（10.1 的三条指纹重算、10.3 的现状）；⑨ 需求池视图 `docs/requirements/MAEF-followup-backlog.md`（规模数字、覆盖条数、第八批追加段）；
⑩ 项目状态 `docs/PROJECT_STATUS.md`（第八批节）；⑪ 真实轮次台账 `.sop/real-round-registry.json`（`R-FIX-276` 由「本地用例待补」改成「本地用例」并指到用例名；
`R-FIX-200` 的注记补「框架已修、该轮读数仍记未取证」）；⑫ 本底稿。

**规模**：验收条目 **211** 条（有效 **205** 条）、任务卡 **118** 张、风险裁定分流 **139** 行
（**已闭合 125／待修 13／等负责人裁定 1**，等裁定的仍只有 `R-FIX-273` 一条）。
