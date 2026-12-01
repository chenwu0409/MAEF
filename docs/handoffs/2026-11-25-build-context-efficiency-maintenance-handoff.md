# Build 接续包（2026-11-25T14:23:52.880Z）

目标：批次 G 常设授权档修正（负责人原话「都批准」）＋ Build 上下文效率维护（薄读数、按任务读账本、程序生成接续包）
任务：B1-S1-BX 批次 G 常设授权档修正（负责人原话「都批准」）＋ Build 上下文效率维护（薄读数、按任务读账本、程序生成接续包）（in_progress／验证 partial）
验收条目：AC-113、AC-114
授权：meetus-verify-rhythm-v1（2026-11-25），来源 templates/rounds/standing-grants.json
验证：fail
  失败：security（exit 1）日志 .sop/evidence/20261118T061728-e5fa1b9f/security.log

已完成：
  - 2026-11-25 两件事并作一卡。① **授权档修正**（依据负责人原话「都批准」，来源 `docs/proposals/2026-11-25-standing-grant-batch-g-amendment.md`）：三条固定命令 `search.cmd`／`surefire-summary.cmd`／`file-digest.cmd` 同时进 `ceiling.commands`／`roles.builder.commands`／`roles.guardian.commands`，并同步进 `roles.guardian.verification_commands`（`output_paths` 为空：三条只读不写，请求文件由角色用自己的文件工具写在自己的写面里）；写面 `Java/meetus-api/target` → `Java/meetus-api/target/**`（`ceiling.files` 与 `roles.builder.write` 两处）；`amendments` 登记原话、日期与来源，`decided_on`／`approved_at`／`approval_source` 同步。**两套写面语义统一**（R-FIX-147）：运行器不再有自己的前缀语义，改用框架同一条路径规则语言（`packages/maef-runner/src/lib/write-face.ts` 调用 `packages/maef-orchestrator/src/policy.ts` 的 `parsePathRule`／`isInsideScope`；裸路径＝该路径本身、`a/*`＝直接子项、`a/**`＝子树）。② **Build 上下文效率维护**（AC-113）：`maef build-gate`（薄读门禁，默认只给结论／失败要点／完整性标志／证据目录，`--full` 才带完整报告）、`maef build-context`（按 `--task`／`--ac` 读卡／验收条目／风险／阶段／最新状态小节，每项带来源路径与 sha256）、`maef build-handoff`（由程序从既有记录生成接续包：目标、任务与验收条目、授权引用、已完成项、修改文件与版本、验证结果、阻塞、下一步、原消息键、未知副作用；未知副作用**不得**自动重发）。实测读数
…（中段省略 1216 字；完整原文见账本该卡的此字段）…
`（方向涉及规约固化与写面口径，**需负责人裁定，助手不代裁**）。2026-11-25 ④ **实测暴露的缺陷已修**（`R-FIX-158`）：固定读数入口把卡片的叙述字段原样回显且无上界——`build-context` 回显 `status_note`／`next_action`，`build-handoff` 把整段 `status_note` 塞进 `completed`、整段 `next_action` 塞进 `next_steps`；修前最大卡 `B1-S1-L` 输出 60,446 字（`status_note` 34,102／`next_action` 6,839），最大观测 93,499 字，比它要回答的问题大一个量级。**方向判定**：实测叙述字段的插入顺序既有前插也有后接（24 张有叙述的卡里 6 张尾部更新、1 张头部更新），**只留尾部会切掉最新事实**。**修法**：新增 `boundNarrative`（`packages/maef-cli/src/build-context.ts`），按 2,000 字上界保留**首尾两段**，中段以「中段省略 N 字；完整原文见账本该卡的此字段」显式标注并给出账本原文长度；`build-handoff` 的 `completed`／`next_steps` 注明字段已截断及原文长度；**风险识别仍从原文读取**（被省略中段里的风险编号不会漏）。**修后实测**：最大卡 60,446→**23,694** 字，`B1-S1-D` 28,409→**10,437** 字，40 张在办卡合计 440,872→**253,397** 字。**负例**：`packages/maef-cli/tests/build-context.test.ts` 13 例→**18 例**（含「中段里的风险仍被读到」「接续包声明已截断」）。**门禁（真实退出码）**：build 0／typecheck 0／lint 0／`vitest run packages` 0（86 文件／**1102 通过**／1 跳过）／`validate-kit.py` 0（15 schema／15 正例／180 负例／80 卡／17 必需 AC／**24 条分流**）／`sop.py audit` 0／`sync` 0／`guard` 0。
（叙述字段已截断：原文 3216 字，完整原文见账本该卡）
  - 证据登记：docs/proposals/2026-11-25-standing-grant-batch-g-amendment.md
  - 证据登记：templates/rounds/standing-grants.json
  - 证据登记：.sop/docs/validation.md
  - 证据登记：.sop/docs/risk.md
  - 证据登记：.sop/docs/risk-triage.md
  - 证据登记：docs/PROJECT_STATUS.md
  - 证据登记：docs/reviews/2026-11-25-build-context-efficiency-maintenance-result.md
  - 证据登记：docs/reviews/2026-11-25-context-management-measurement.md

阻塞：
  - R-FIX-138：待负责人裁定（待负责人裁定口径；助手未改写需求正文）

下一步：
  - 请负责人裁定三件事：① 上下文管理的方向——`R-FIX-159`（固定入口只覆盖读取量的 3.7%，主要病灶是源码重读与 shell 倾倒；候选：按符号／检索结果的定向读、shell 不再倾倒整文件、对短期重复整读的抑制）、`R-FIX-160`（纯浪费整读 64 次／466,698 字）、`R-FIX-161`（每条风险重复输出完整来源引用，改动会变更既有输出形状）；② 提案 §1.3（复核者定向验证能力：甲／乙／丙）点名一个选项；③ 仍开放的 `owner_decision`（R-FIX-138／141／149／152／154）逐条裁定。助手不代签、不代批、不扩权。
  - 请负责人裁定 R-FIX-138

接续前须重新核验：
  - 源码是否变化：本包只记 digest，接续前按 digest 比对
  - 权限是否仍然有效：授权档与本轮 spec 的范围可能已被修改
  - 运行状态：账本 active 不证明进程存活，未知副作用不得自动重发
接续包是派生材料，不是新的权威账本；先读本包，只对变化或缺失的事实补查。
