# B1 设计 复核记录

决定日期：2026-11-16（Asia/Shanghai）。

复核人：本对话用户，MAEF 项目负责人。记录整理者：本助手；不是由助手作出批准。

## 真实决定与出处

用户在本项目推进对话中明确列出确认对象：

> 我确认当前 B1 需求与设计：
> - .sop/docs/requirements.md
> - .sop/docs/design.md
> - 设计所引用的 architecture、api-contract、data-migrations、risk、glossary、research 正文

## 复核对象与范围

- 文件：`.sop/docs/design.md`（主），及设计引用的
  `.sop/docs/architecture.md`、`.sop/docs/api-contract.md`、`.sop/docs/data-migrations.md`、
  `.sop/docs/risk.md`、`.sop/docs/glossary.md`、`.sop/docs/research.md`。
- 复核时文件 SHA256（与 requirements 复核记录一致，见该文件）：
  - design.md `95bbd7e78359d7926d23d810a9f99b5b4152bf26548354fa436beca753193717`
  - architecture.md `80177fb6e02ea470db4c8df403a46c0c498fa17ae508340074604814c18beb5c`
  - api-contract.md `48c3b2166b2d1c99887f325bcfe5d743c3a9198d1d959bdfc95e8b8306f0364b`
  - data-migrations.md `5e9d4d50222ded8de236de13b9e2f81bcdd7b6fe5b2e8a4fdd768eecf8a5a724`
  - risk.md `2092d818f899a80fff9ec35b6328c3c46077e9a0df2bc029847c2017b5d68a00`
  - glossary.md `bf8f327cf726d802e75b28904918b3d4b014d553905f3c18d97644f4eb370d11`
  - research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`
- 固定 SOP 输出的 design scope_sha256：`63f4009458cfab386bf1a4caa93d6812205be51fdbd74662a215ba6dce06eaf7`

范围包括：架构与模块（独立 Core / Adapter / CLI / 后段 GUI）、契约与状态（registerProject、initialize、
get/reconcile/resume、info/stop；操作状态与步骤状态；请求键与活动实例唯一性）、数据与迁移
（store_id、项目、请求、操作、步骤 intent、角色绑定、审计）、外部依赖边界（OpenCode 2.3.0、
Fastify 候选、SQLite/better-sqlite3 候选、TS/Node/pnpm）、目标平台与构建边界、质量与验证方案、
决策与宪法对照。

## 明确未授予的权限

本确认不批准 acceptance 复核、不批准 release 复核、不批准 push、发布、部署、生产访问，
不批准以实验 node:sqlite 绕过持久化设计，也不批准改变本设计或全局配置。依赖精确版本由执行者核验后锁定，
无法兼容先报告。

## 登记说明

由 OpenCode 执行者按固定 SOP 实际格式登记到 `state.reviews.design`；
`state.reviews.acceptance` 与 `state.reviews.release` 保持 pending。若正文变化导致 scope 不一致，
先报告具体差异。

## 范围变更登记（2026-11-16，会话绑定范围）

变更依据：负责人实际转发的决定，出处是 `docs/tasks/B1-session-binding-execution.md` 第 2 节（“我确认本段按以下规则推进”的 4 条产品边界）。本节由 OpenCode 执行者按固定 SOP 实际格式登记；登记依据是负责人的转交原文，**不是**助手自述，也**不是**该任务文件本身构成批准。

本次范围变化对应的正文变更（逐项列出，未夹带其他改动）：

- `design.md`：契约与状态表中的 initialize/get-reconcile-resume 行补入会话 ID 随 intent 落盘、未知只按已落盘 ID 回读收敛；数据与迁移段改为“创建前生成并落盘唯一原生会话 ID → 核对返回记录 → 精确回读 → 全部相符才原子提交绑定”，并写明固定 2.3.0 的重复 ID 创建返回既有记录这一实测事实；外部依赖行的原生验证状态改为已按固定上游源码核对并由隔离实验复现；验证段新增 `scripts/b1-session-binding-lab.mjs` 的真实原生验证路径与 4 会话上限。
- `architecture.md`：原生“归属”表述改为会话记录级（按落盘 ID 精确回读并核对角色/目录/顶层关系），明确公开契约不提供持久数据实例身份且不与 store_id/epoch 混用；跨组件切片段记录已实测的首段跨层切片与尚未实现的后段 GUI 切片。
- `api-contract.md`：记录根契约 `api_version` 1.1.0、`datastoreIdentity` 恒为 `unproven`、步骤 `nativeSessionId` 与会话绑定证据字段；幂等段补“未知步骤只按已落盘会话 ID 精确回读收敛”。
- `data-migrations.md`：数据模型段记录已实施的 v1/v2 迁移与旧行迁移为 `unverified`；事务段补重复 ID 返回既有记录必须与 intent 比对、回读只在“存在且一致”时确认、一次 404 不证明未执行。
- `risk.md`：风险表新增“换库/还原/回滚不可检出”“回读语义误读”两行；验证段记录 2026-11-16 隔离原生实验已实测项及其不覆盖范围。
- `requirements.md`、`glossary.md`：见 `.sop/reviews/requirements.md` 的范围变更登记。
- `constitution.md`、`research.md`：未改动，SHA256 沿用上文登记值。

改动只转述已转交的决定、实现已发生的迁移事实与验证结果，未新增架构方向、未放宽安全边界；“明确未授予的权限”一节仍然成立。

复核时文件 SHA256（本次变更后）：

- design.md `2a5c768bc58a36eab2f153ce068891468c613538c56a98df9a77d675c4fa2f5c`
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`
- risk.md `ff3c62956bd88400a2deacb4154a5077ba429adf664d6e7ec96cc346418c3540`

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `ed85c23116b2be7b7f5668f206b30f8612f9d3f47b9a3940ac0b6bc45d35a706`

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、GUI 或 B2、模型兜底、整故事验收批准；也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。执行者对实现与实测的主张另见 `docs/reviews/B1-session-binding-lab-result.md`，不构成本复核的批准内容。

## 范围变更登记（2026-11-16，评审修复轮）

变更依据：负责人实际转交的修复交接 `docs/tasks/B1-session-binding-review-fixes.md`（修复对象为评审 `docs/reviews/B1-session-binding-b1cc141-review.md` 的 Standards S1…S4 与 Spec R1/R2）。该交接第 7 行明确允许“当前 Core/相关测试、原生 lab 脚本及其 fake/执行器替身测试、相关 docs 和真实 SOP 证据的必要修改”。本节由 OpenCode 执行者按固定 SOP 实际格式登记；登记依据是负责人的转交原文，**不是**助手自述，也**不是**该任务文件本身构成批准。

本次范围变化对应的正文变更（逐项列出，未夹带其他改动）：

- `design.md`：数据与迁移段补写未知收敛的两种占用区分——同一原生 ID 已绑定到**其他角色**时拒绝接管、保持待对账；已是**本角色自己的绑定**时以已落盘绑定为基线与 live 记录逐项核对（含已确认且非空的 `nativeProjectId`/`nativeCreatedAt`），核对通过后只回读收敛、不重建、不新增副作用，首次未知创建无基线时不捏造基线。质量与验证段把原先单句的“会话总数上限 4”改写为该实验脚本自身受四项约束（跨运行持久的会话预算账本与创建前占额度/清理不退还/耗尽即拒绝、失败检查与异常与未确认清理的非零退出且外层不覆盖失败码、进程真实退出与绝对路径/realpath 边界核对后才删除并确认后才写成功、子进程环境白名单与固定原生配置/认证入口排除），并声明该脚本版本未被重跑、旧 17 项检查只是旧脚本版本的观察。
- `risk.md`：风险表新增三行——“自己已提交的绑定被当成他人占用”（控制：区分其他角色占用与本角色已有绑定）、“实验预算被重置/失败轮不继承”（控制：持久账本、创建意图先占额度、清理不退还、耗尽/未知/损坏即拒绝原生写入）、“验证结论失真”（控制：失败检查/异常/未确认清理一律非零退出且外层不覆盖，删除与退出确认后才写成功，未知如实记录）。验证与残余风险段补记本轮实际累计至少 9 个原生会话的计数更正、超过整轮上限 4 的偏差事实（不追认为已授权）、以及修订后脚本未重跑的适用范围。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：未改动，SHA256 沿用上文登记值。

改动只转述已转交修复范围内已实现并已由替身测试覆盖的控制与已发生的计数事实，未新增架构方向、未放宽安全边界、未声称任何未证明的原生身份能力；“明确未授予的权限”一节仍然成立。

复核时文件 SHA256（本次变更后）：

- design.md `54764605322bf75e8cbe9a34bbc241926f7b5d80af5ea02025486513eef0c8ec`
- risk.md `2ece624660a8870c7d524137c25383beb717375810635c484c90690666a614f4`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `0754da9cb4da6bfbc1afb0b048449713f46fc4dca5e203250387ce007623ac7a`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、GUI 或 B2、模型兜底、整故事验收批准；不追认本轮原生会话超额（至少 9 个 vs 上限 4），也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。执行者对实现与实测的主张另见 `docs/reviews/B1-session-binding-review-fixes-result.md`，不构成本复核的批准内容。
## 范围变更登记（2026-11-16，评审修复轮二 + 薄 GUI 切片）

变更依据：负责人实际转交的评审 `docs/reviews/B1-session-binding-b0e8ef4-review.md`（对 `b0e8ef4` 的两项 P2 实验工具意见）以及负责人明确回复“可以有条件推进下一步：开始准备‘在桌面上看见团队状态’的薄 GUI 切片”。本节由 OpenCode 执行者按固定 SOP 实际格式登记；登记依据是负责人的转交原文，**不是**助手自述。本轮未新增原生会话、未重跑原生实验、未做原生模型或工具调用。

本次范围变化对应的正文变更（逐项列出，未夹带其他改动）：

- `design.md`：（a）架构与模块段补写薄 GUI 切片的落地形态——`packages/maef-gui`（无第三方依赖：纯读模型 `view-model.ts`、只读 Core 读取器 `reader.ts`、共享渲染器 `render.ts`）与桌面面板插件 `plugins/maef-desktop-panel`（独立 npm 包，不进 pnpm 工作区），并写明面板只读、不宿主 Core、不建 Session、不派发任务、不写库，token 只在读取器内部用于回环请求、不进 UI 与日志，GUI/CLI 用同一读模型与同一渲染器因而在结构上不可能漂移；原“后段 GUI”措辞随之改为已实现的薄切片，实验脚本段改写为已实现的四项约束，并新增两项实验工具保护（删除前逐级 `lstat` + realpath 边界 + 全部自建进程确认退出，否则保留数据、记录原因、退出码 2；证据目录/账本/上限的覆盖项只在非原生模式生效，正常实验固定权威账本路径与硬编码上限 4，账本或环境声明的更大上限被截断）；平台/构建/质量三行的“尚未执行”与“真实编译/打包入口”按本轮实际填实（桌面插件本地构建通过、加载到用户 Desktop 未运行、真实团队创建验收未运行）。
- `risk.md`：风险表新增六行——“实验清理越界/误删”（拟删目录是指向项目外的链接/联接点或自建进程仍在运行）、“实验预算被配置绕过”（用环境变量换账本或抬高上限）、“GUI 显示与真实状态不一致”（面板与 CLI 各写一套渲染）、“面板越权/宿主化”（面板自己起 Core、写库、建 Session），并补记本轮实测范围与未运行项（面板加载、真实团队创建的 GUI 验收、面板与真实原生会话联动、修订后脚本对真实原生运行时的重跑）。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：未改动，SHA256 沿用上文登记值。

改动只转述已转交范围内已实现并已由替身/集成测试覆盖的控制与已发生的测试事实，未新增架构方向、未放宽安全边界、未声称任何未证明的原生身份能力；“明确未授予的权限”一节仍然成立。

复核时文件 SHA256（本次变更后）：

- design.md `693ae57723987f9ccc5d01309382dfd5112b07e133f85e6ec06e7ec95ff1605a`
- risk.md `850af47a9ee29d338fcc9d2471fa48ad28652bcd1275a3907b4e7ca9e6825a28`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `c4ad39567a06f74cefb88cd78d6842dc3a5c573fd87ebb1e61c8bb8137aea4e0`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、整故事验收批准或把 B1-S1 标记为已完成；不追认本轮原生会话超额（至少 9 个 vs 上限 4），也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。执行者对实现与实测的主张另见 `docs/reviews/B1-session-binding-gui-slice-result.md` 与 `docs/reviews/B1-session-binding-review-fixes-result.md`，不构成本复核的批准内容。
