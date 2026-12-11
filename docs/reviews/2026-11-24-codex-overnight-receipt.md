# Codex隔夜实施接收报告（2026-11-24）

接收方：OpenCode（本会话）。范围：2026-11-23 22:09 后 Codex 接续实施的五项优先需求、打薄与标准启动接线、18 项测试失败修复、三角色独立模型、Web 两表。
**本报告是实施者交付的接收记录，不是独立 Guardian 验收。** 未自签任何验收，未签发安全例外，未扩大授权。

## 一、本轮做了什么 / 没做什么

做了：读源码与既有报告、读唯一任务账本 `.sop/tasks.json`、定向复跑门禁（test / lint / security / validate-kit / SOP audit+guard）、核对落地文件存在性、逐份对照 6 份实施报告与 2 份方案、实测面板接口读数。

没做（按指令）：不自行修复任何问题、不启动真实模型或 Provider、不读凭据值、不做任何 Git 操作、不改面板、不跑新一轮。

## 二、已确认（附本轮实测读数）

### 2.1 门禁与回归（全部为本轮实跑）

| 项 | 命令 | 退出码 | 实测 |
|---|---|---|---|
| 全量测试 | `pnpm run test` | 0 | 94 文件 / **1503 通过 / 0 失败 / 1 跳过**，71.6s |
| 全局 lint | `pnpm run lint` | 1 | **7 条**（见下） |
| 安全门禁 | `pnpm run security` | 1 | 依赖审计 **passed**；秘密扫描 **4 处** |
| 结构校验 | `python scripts/validate-kit.py` | 0 | 15 schema / 15 正例 / 131 反例拒绝 / 56 任务卡 / 17 必需 AC / 依赖无环；runtime、L4 = NOT_RUN，human_approvals = PENDING |
| SOP 语义审计 | `sop.py audit --stage L2 --json` | 0 | ready=true，无 issues |
| SOP 流程导航 | `sop.py guard --stage L2 --json` | 1 | 4 blockers（见 2.5） |

唯一跳过仍是「文件符号链接越界」反例（环境无对应权限），未被写成 PASS。

lint 7 条明细：`packages/maef-orchestrator/src/service.ts:104` 未用类型导入 `TaskInputIndexEntry`；`tests/checkpoint.test.ts:67` 未用 `OTHER_DIGEST`；`tests/contract.test.ts:1435` prefer-const；`tests/progress.test.ts:37` 显式 any；`tests/workflow.test.ts:1253/1286` 非空断言可选链、:1837 未用 port。

security 4 处（**只报文件名与行号，未打印任何值**）：`docs/reviews/2026-11-19-run-14-readiness-failure-review.md:21` 与 `:89`（2026-11-19 历史材料）、`packages/maef-runner/tests/helpers.ts:31`（含 fake/secret 关键词，无 `sk-` 长串）、`packages/maef-runner/tests/role-model-choice.test.ts:70`（无占位关键词）。

### 2.2 五项优先需求：代码存在且口径与源码一致

落地文件全部存在：`packages/maef-orchestrator/src/{model-failure,budget,output-check,facts}.ts`、`packages/maef-adapter-opencode/src/guardian-workspace.ts`、`schemas/{budget-grant,round-spec}.schema.json`、`tools/maef-web/business-view.mjs`、`templates/rounds/morgan-led-instructions.md`、`build/priority-batch-verified-20261124.json`、`build/priority-batch-source-snapshot-20261124.json`。

- **F-04**：`model-failure.ts:2` 分类枚举为 `quota_exhausted | rate_limited | network_error | context_overflow | authentication | output_format | unknown` 七类，与方案 `docs/plans/2026-11-24-priority-batch.md` 的 F-04 段一致。
- **F-03**：`budget.ts` 的 `parseBudgetGrant` 走 `budget-grant` 权威 schema 校验，过期或零追加即抛 `INVALID_INPUT`；批准人/来源/时效/追加次数/延长时长均在结构内。与「授权接续 ≠ 费用批准、不自动放大外层墙钟」的表述一致。
- **F-32**：`output-check.ts` 提供字符/码点/UTF-8 字节与字段上限计量，不回显正文；`maef work-loop check-output --role builder --file <draft.json>` 可执行入口存在。报告未称其为「自动插入每轮一次额外模型往返」，口径诚实。
- **F-19**：`packages/maef-adapter-opencode/src/guardian-workspace.ts:1` 注释自述「不假装 shell 是 OS 隔离」，`:16` 在 guardian 有 commands/network 时明确拒绝，理由为「需要独立验证过的隔离执行器」。**本机只读检查未发现 docker / podman / Windows Sandbox**，故 F-19 整项不得标完成——账本 AX = `in_progress / partial` 与源码一致。
- **F-10**：`facts.ts` 头注释与实现口径一致（缺清单/解析失败/越界即拒绝而非静默跳过；同 class 不得有两个 current；非 current 仍交付但标注状态）。

### 2.3 打薄与标准启动接线

- `packages/maef-runner/src/prepare.ts:17` 读取 `templates/rounds/morgan-led-instructions.md`，把 Morgan 主导协作要求与原始需求组合后冻结。
- `packages/maef-cli/src/round-commands.ts:275-280`：拒绝启动不写 closure；失败不改成功；closure 写失败计入退出码。
- `packages/maef-runner/src/report.ts:135-153` 落 `<run>-closure-<uuid>.json`。
- CLI 帮助文本（`cli.ts:47/49`）暴露 `work-loop prepare --role-models --choice-source [--remember-model]` 与 `maef model status|forget --project-root`，与 `docs/reviews/2026-11-24-role-model-selection-result.md` 的用法一致。

### 2.4 18 项测试失败修复

`docs/reviews/2026-11-23-test-contract-drift-fix-result.md` 的四个根因（TEST-DRIFT-01…04）与源码一致：改动面限于 `tests/fixtures/native-service.ts`、`tests/integration/work-loop-native.test.ts`、`tests/integration/work-loop-fake.test.ts` 三个测试文件，未改产品审批规则；负例未删。**本轮全量复跑 1503/0/1 与「18 项已修复」一致，未复现任何失败。**

### 2.5 三角色独立模型 / Web 两表 / 任务账本

- `packages/maef-adapter-opencode/src/role-models.ts` 与 `packages/maef-runner/src/model-choice.ts` 存在；`prepare.ts:53` 缺角色即 `model_selection_required` 拒绝，不代其他角色补齐。
- Web 两表：`tools/maef-web/business-view.mjs` 存在需求→任务父子关联与逐角色 `workMs` 计算（`:52 workFor`、`:104-163` 任务/阶段/角色状态），非 current 时长不借用 Session 总时长。定向测试文件 `tests/web-business/business-view.test.ts` 与 `tests/priority-batch/priority-features.test.ts` 均在库。
- 任务账本 `.sop/tasks.json` 共 **56 卡**；本批 10 张卡 AP/AQ/AR/AS/AT/AU/AV/AW/AX/AY **全部 `in_progress`**，仅 AQ `verification=passed`、AX `verification=partial`。**无自签 done、无人工验收**——与交接说明口径一致。
- 面板实测（只读 HTTP）：`GET /api/state?round=run-58` → sessions=3（orchestrator 15 条消息 / builder 18 / guardian 9）、dispatches=6、intents=3、reports=2、timeline=18、budget 6/14、state=completed。

## 三、不一致或遗漏（集中列明，本轮未修）

1. **报告与实测口径不一致：依赖审计。** `docs/reviews/2026-11-24-priority-batch-result.md:49` 写「`pnpm run security`：1，**依赖审计不可用**」；本轮实跑同一命令输出为「**dependency audit: passed**」，仍以 4 处秘密扫描告警退出 1。属报告读数已过期（当时审计不可用，现可用），非代码缺陷；但该行应更正，否则「只有依赖红」的错误印象会留在交接材料里。
2. **两套时长算法未对齐。** Web 两表报告给出 run-58 观测时长 **241,932 / 176,310 / 76,740 ms**；面板自身接口给出 **241,967 / 176,311 / 76,749 ms**，差 **35 / 1 / 9 ms**。两者算法不同（两表按 session+输入键的 assistant 活动区间合并；面板按自身计时口径），量级一致但**未做过口径对账**；面板上展示的数字目前无法说明是哪一个口径。
3. **lint 7 条的归属被表述为「既有」。** `2026-11-23-thin-build-handoff.md:57` 称这 7 条「本次没有编辑」；但 `packages/maef-orchestrator/src/service.ts:104` 属后续批次触碰过的文件（managed-startup 包「仅在托管任务首轮摘要里带出短提示」即改在此文件）。**「既有、与本批无关」这一表述对 1 条不成立**，其余 6 条在既有测试文件。
4. **面板进程沿革与报告叙述对不上。** `2026-11-24-web-business-overview-result.md:7` 称「旧 PID 32328 → 新 PID 15584」；当前 52700 监听进程为 **PID 32328**（上一轮按负责人指令修实例路径时重启所得，PID 回落）。文件内容包含该包的全部改动，但**进程号沿革需重述**以便追溯。
5. **仓库未整理。** HEAD 仍为 `6358b93`，Codex 与本轮之前的所有 MAEF 改动**全部未提交未 push**；`git status --short` 为 41 个已跟踪文件 modified + **340 项 untracked**（含 `packages/maef-orchestrator/`、`packages/maef-runner/`、`tools/`、`templates/`、`schemas/budget-grant.schema.json`、`schemas/round-spec.schema.json`、`examples/budget-grant.json` 等）。另有**早于 Codex 窗口的宿主残留**：`o.txt`…`o10.txt`、`out.txt`…`out8.txt`（2026-11-23 10:32–10:55，run-58 期 shell 重定向残留）与 `Microsoft/` 目录（2026-11-21）。这些一旦整体提交会把垃圾带入历史，且 `build/` 被 gitignore 之外仍有大批未跟踪产物。
6. **F-19 的安全缺口被正确留白，但仍是能力缺口。** 报告未夸大；但在缺口补齐前，Guardian 不得承担「执行任意验证脚本」的职责，这一约束目前只存在于源码注释与文档，**未固化为运行期可判定的门禁**。
7. **本批 10 张任务卡状态未推进。** 实现与验证读数已具备，卡片仍全部 `in_progress`（AQ=passed、AX=partial）。这符合「不代签」的纪律，但也意味着**账面进度落后于实际交付**；下一轮计划若以卡片状态为输入会低估已完成量。
8. **`sop.py verify` 本批未运行**，报告已如实声明，本轮亦未运行；因此「全量门禁」不存在可引用的单一结论。

## 四、遗留项是否影响下一步

| 遗留项 | 是否阻塞下一步 | 说明 |
|---|---|---|
| F-19 隔离执行器缺失 | **只阻塞 Guardian 执行独立验证脚本**；不阻塞其余四项，也不阻塞普通 Build 轮次 | 在补齐前 Guardian 的角色权限必须收窄到「仅读文件＋只读目录检查」，不得声称隔离 |
| 真实模型遵守未验（全部测试用合成替身） | 不阻塞，但**下一轮真实运行前不能声称「Morgan 主导已生效」** | prepare/冻结/首条提示送达、逐角色模型核对均只在替身上验过 |
| F-03 真实接续未验 | 不阻塞编码，**阻塞「预算追加后同 run 继续」的功能性结论** | `resume-run --budget-grant` 未在真实 run 走过；grant 数据不是密码学身份验证，不能让模型自写自用 |
| F-04 真实额度耗尽未验 | 不阻塞 | 无套餐/账户额度查询源；恢复时刻无信号时明确未知，不按套餐名推算 |
| F-32 自检使用效果未验 | 不阻塞 | 未证明真实模型会用该命令或省时 |
| lint 7 / security 4 / guard 4 blockers | **阻塞「整体验收通过」的表述与任何发布口径**；不阻塞本地功能开发 | 三类互相独立：lint 是代码规范、security 是历史与测试材料的疑似字面量、guard 是治理材料滞后 |
| 数字分身代批 | 不阻塞，**未启用** | 仍是草案；Build 不得代批新增权限 |
| 面板两表时长口径差（35/1/9 ms） | 不阻塞，但**影响观测可信度**：面板与报告数字对不上 | 需要一次口径说明或算法统一 |
| R-F30-49（桌面插件面板只按项目根读 `progress.json`） | 不阻塞，**会让桌面面板显示旧轮次** | 实测 `.maef/work/progress.json` 仍是 run-57 快照；修它需动 `packages/**`，需新卡＋新批准 |
| run-58 遗留授权点 | 不阻塞 | `miniapp/app.js:7` 的 `API_BASE` 仍为 `http://localhost:8081`（run-58 写面未含 8082）；Java `mvn clean verify` 未跑（AC-056 部分成立）；真端到端在 `Flutter/integration_test/e2e_test.dart`，需 `emulator-5554` + `10.0.2.2:8082` + `.runtime/e2e_defines.json` |
| R-F30-50（run-58 期间 mysqld 被静默 terminate，根因未定位） | 不阻塞但**属未闭合风险** | 环境稳定性未知，重跑真实轮次时可能复现 |
| 仓库 340 项未跟踪 + 宿主残留文件 | **阻塞任何提交动作** | 需先清理残留再谈提交；提交动作本身需另行授权 |

## 五、建议优先任务（按依赖顺序，均需负责人拍板后才动手）

1. **决定 F-19 的隔离执行环境**：是否投入 docker / podman / Windows Sandbox（安装系统组件需单独授权与安全评审）。不投入则把 Guardian 权限正式收窄并写进规范，F-19 以「明确不做」结案，而不是长期挂 partial。
2. **授权一次真实模型运行**（实例、provider/model、预算、时限、真实运行轮次号），目标是验证 F-03/F-04/F-10 的真实路径与「Morgan 主导输入」是否真被遵守；没有这次，F-03/F-04/F-10 都只是「合成通过」。
3. **处置 lint 7 / security 4**：二选一——修（其中 `service.ts:104` 一行可立刻消除）或登记为带负责人签名的风险例外；security 那 4 处中 2 处是历史 review 文档、2 处是测试材料，需确认是否以「豁免 + 改写为占位」方式收敛。**不接受「既不修也不例外」长期挂着。**
4. **执行 guard L2 的 sync 与 requirements/design 复核范围更新**，明确由谁做；复核范围已变（`scope_sha256` requirements=8dc9f9d7…、design=ab47566e…），不能靠旧复核意见追绿。
5. **仓库整理与提交**（需单独授权）：先删/归置 `o*.txt`/`out*.txt`/`Microsoft/` 残留，再按 packages / schemas / tools / templates / docs 分批提交，保留 `build/` 忽略；提交前把 10 张卡片状态与实际交付对齐（仍需负责人确认，不由我自签）。
6. **开新卡处理 R-F30-49**（桌面面板按 `state_dir` 读快照）与 **run-58 遗留授权点**（新轮次号、写面加 `miniapp/app.js`、白名单加 `mvn … clean verify` 与 `flutter test integration_test/e2e_test.dart -d emulator-5554 --dart-define-from-file=…`、写面点名 `Flutter/.flutter-plugins-dependencies`）。
7. **面板时长口径统一**：要么在面板显示处标注口径与来源，要么把 business-view 的算法作为唯一口径；不需要改面板代码即可先在文档里写清两者差异。

## 六、须负责人拍板的点

1. F-19 隔离执行环境是否投入（docker / podman / Windows Sandbox）。
2. 真实模型接续运行的实例、模型、预算、时限与轮次号授权。
3. lint 7 条与 security 4 处：修，还是登记风险例外。
4. guard L2 的 `sop.py sync` 与 requirements/design 复核范围更新由谁执行。
5. 是否开新卡处理 R-F30-49 与 run-58 遗留授权点。
6. 是否授权仓库整理与提交（含残留文件处置）。
7. 外置面板的本次修复（上一轮）是否登记进风险台账与任务账本。

## 七、如实披露：面板改动的时间线

**上一轮**（本轮「不改面板」指令**之前**），按负责人明确指令修改了仓库外的只读观察工具 `C:\Users\<user>\Desktop\MAEF面板\maef-live-panel.mjs`：改为「spec 优先（`spec/round-spec.json` 的 `instance_data_dir`）、约定兜底」，并用 spec 的 `temp_root` 修磁盘占用统计。备份 `maef-live-panel.mjs.bak-2026-11-23-r58-instance-path`（原文件未删）。修后重启面板进程，run-58 三个会话在刷新页面即可见，无需跑新一轮。

**本轮**：未再改动面板任何文件，未启动、未重启任何面板进程，只做了只读 HTTP 观测。

## 八、结论

- 五项优先需求的**本地实施部分**（F-04/F-03/F-32/F-10 全量本地落地，F-19 仅控制层）**与源码一致，全量回归 1503/0/1 通过**；打薄与标准启动接线、三角色独立模型接线、Web 两表投影**均已在源码中落地且可执行**。
- 但**不能称全部验收通过**：lint 7、security 4、guard 4 仍红，F-19 隔离执行器缺失，真实模型路径未验，任务卡未推进。
- 本报告只陈述**已复现的读数**与**已对照的源码**；凡未实测者一律标为未验，不作推测。
