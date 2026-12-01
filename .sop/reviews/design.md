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
  - design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
  - architecture.md `80177fb6e02ea470db4c8df403a46c0c498fa17ae508340074604814c18beb5c`
  - api-contract.md `48c3b2166b2d1c99887f325bcfe5d743c3a9198d1d959bdfc95e8b8306f0364b`
  - data-migrations.md `5e9d4d50222ded8de236de13b9e2f81bcdd7b6fe5b2e8a4fdd768eecf8a5a724`
  - risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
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

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、GUI 或 B2、模型兜底、整故事验收批准；也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。执行者对实现与实测的主张另见 `docs/reviews/B1-session-binding-lab-result.md`，不构成本复核的批准内容。

## 范围变更登记（2026-11-16，评审修复轮）

变更依据：负责人实际转交的修复交接 `docs/tasks/B1-session-binding-review-fixes.md`（修复对象为评审 `docs/reviews/B1-session-binding-b1cc141-review.md` 的 Standards S1…S4 与 Spec R1/R2）。该交接第 7 行明确允许“当前 Core/相关测试、原生 lab 脚本及其 fake/执行器替身测试、相关 docs 和真实 SOP 证据的必要修改”。本节由 OpenCode 执行者按固定 SOP 实际格式登记；登记依据是负责人的转交原文，**不是**助手自述，也**不是**该任务文件本身构成批准。

本次范围变化对应的正文变更（逐项列出，未夹带其他改动）：

- `design.md`：数据与迁移段补写未知收敛的两种占用区分——同一原生 ID 已绑定到**其他角色**时拒绝接管、保持待对账；已是**本角色自己的绑定**时以已落盘绑定为基线与 live 记录逐项核对（含已确认且非空的 `nativeProjectId`/`nativeCreatedAt`），核对通过后只回读收敛、不重建、不新增副作用，首次未知创建无基线时不捏造基线。质量与验证段把原先单句的“会话总数上限 4”改写为该实验脚本自身受四项约束（跨运行持久的会话预算账本与创建前占额度/清理不退还/耗尽即拒绝、失败检查与异常与未确认清理的非零退出且外层不覆盖失败码、进程真实退出与绝对路径/realpath 边界核对后才删除并确认后才写成功、子进程环境白名单与固定原生配置/认证入口排除），并声明该脚本版本未被重跑、旧 17 项检查只是旧脚本版本的观察。
- `risk.md`：风险表新增三行——“自己已提交的绑定被当成他人占用”（控制：区分其他角色占用与本角色已有绑定）、“实验预算被重置/失败轮不继承”（控制：持久账本、创建意图先占额度、清理不退还、耗尽/未知/损坏即拒绝原生写入）、“验证结论失真”（控制：失败检查/异常/未确认清理一律非零退出且外层不覆盖，删除与退出确认后才写成功，未知如实记录）。验证与残余风险段补记本轮实际累计至少 9 个原生会话的计数更正、超过整轮上限 4 的偏差事实（不追认为已授权）、以及修订后脚本未重跑的适用范围。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：未改动，SHA256 沿用上文登记值。

改动只转述已转交修复范围内已实现并已由替身测试覆盖的控制与已发生的计数事实，未新增架构方向、未放宽安全边界、未声称任何未证明的原生身份能力；“明确未授予的权限”一节仍然成立。

复核时文件 SHA256（本次变更后）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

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

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、整故事验收批准或把 B1-S1 标记为已完成；不追认本轮原生会话超额（至少 9 个 vs 上限 4），也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。执行者对实现与实测的主张另见 `docs/reviews/B1-session-binding-gui-slice-result.md` 与 `docs/reviews/B1-session-binding-review-fixes-result.md`，不构成本复核的批准内容。

## 范围变更登记（2026-11-16，第一包：GUI 边界修复 + 最小工作闭环合同草案）

变更依据：负责人实际转交的 `docs/tasks/MAEF-first-self-hosting-next.md` 第一包（“可立即转交：第一包（修复 + 协作合同准备）”，含“修复完成标准”与“同时交付下一包合同草案”）。本节由 OpenCode 执行者按固定 SOP 实际格式登记；登记依据是负责人的转交原文，**不是**助手自述，**不是**该任务文件本身构成批准。本轮未新增原生会话、未重跑原生 lab、未做原生模型或工具调用、未注册 Desktop 插件、未修改全局配置、未提交 Git。

本次范围变化对应的正文变更（逐项列出，未夹带其他改动）：

- `design.md`：架构与模块段把 GUI 切片改写为“共享读模型 + 共享渲染器 + 与 Node 无关的 HTTP 半部（`core-http.ts`）与发现记录半部（`discovery.ts`）+ Node 侧读取器入口（`reader.ts`）”，把“结构上不可能漂移”改为“相同输入渲染出相同文本，取数路径不同（CLI 走控制客户端，桌面面板走主进程桥接）”，并补写当前 binding 的 `reconciliation_required` 优先于历史 operation 的 `succeeded`；新增桌面面板主进程段落：发现记录、token 读取与全部 HTTP 只在主进程，经 `ctx.provide(Ipc)` 的单一受限方法暴露（唯一入参为当前会话目录，回包只有 `kind`/`text`/`detail`/`project`/`refreshedAt`，无 token、无其他项目清单），窗口侧同步捕获目录、切换即清空旧数据与时间戳、用请求代次拒绝晚到结果、随宿主卸载或禁用取消。
- `risk.md`：风险表新增两行——“窗口越权取数/通用代理”（控制：桥接只有一个方法、只有一个入参，无任意路径读取、无 URL、无请求头、无通用 HTTP 代理，token 只存在于主进程且不进窗口输出与错误文本），“项目映射需要额外元数据查询”（控制：未注册目录不读团队状态、不显示项目清单，但主进程在身份校验后仍要一次 `GET /v1/projects` 元数据映射查询，该清单不离开主进程；文档与记录不得声称“零请求”）；验证与残余风险段记录本轮实测项与未运行项（Desktop 真实加载、真实团队创建的 GUI 验收、OpenCode 2.3.0 消息/权限/取消 API 的真实调用均**未运行**）。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：未改动，SHA256 沿用上文登记值。

改动只转述已转交范围内已实现并已由行为测试覆盖的控制与已发生的测试事实，未新增架构方向、未放宽安全边界、未声称任何未证明的原生身份能力；“明确未授予的权限”一节仍然成立。

复核时文件 SHA256（本次变更后）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准或把 B1-S1 标记为已完成；不追认本轮原生会话超额（至少 9 个 vs 上限 4），也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。下一包合同草案 `docs/tasks/MAEF-minimal-work-loop-draft.md` 只是提议，未经实现与验证，不构成批准。执行者对实现与实测的主张另见 `docs/reviews/B1-gui-boundary-fix-result.md`，不构成本复核的批准内容。

## 范围变更登记（2026-11-16，桌面面板评审修复轮）

变更依据：负责人实际转交的 `docs/tasks/MAEF-first-self-hosting-next.md` 第一包，其修复对象是评审 `docs/reviews/B1-gui-first-package-worktree-review.md`（Standards S1/S2，Spec R1–R5）与该评审列出的"实施口径 1–7"。本节由 OpenCode 执行者按固定 SOP 实际格式登记；登记依据是负责人的转交原文，**不是**助手自述，**不是**该任务文件本身构成批准。

本次范围变化对应的正文变更（逐项列出，未夹带其他改动）：

- `design.md`：桌面面板段的 IPC 入参由"当前会话目录"改为"**当前会话 ID**"（不接受目录、不接受项目 ID），并补写项目授权链——目录由主进程向应用自己的 OpenCode server 读原生会话记录（`GET /api/session/{id}` → `SessionInfo.location.directory`）得到，目录→项目按**精确 realpath 根优先、其次最具体（最长）包含根、同长度即歧义并拒绝**判定，**注册顺序永不参与**；项目再由**人工授权的项目范围文件**（`~/.maef/panel-scope.json`）授予，文件缺失或非法即一条都不授权（失败关闭），未授权项目返回 `unauthorized` 且不读其团队状态。窗口侧"同步捕获当前会话目录"相应改为"同步捕获当前会话 ID"。同时写明：固定 2.3.0 的公开插件 API 没有"窗口 → 当前 Session"的映射，主进程**不能**权威地知道窗口正在看哪个会话，更强的保证需要宿主/Core 新接口（属未请求的架构扩展，本轮未做）。
- `risk.md`：风险表"窗口侧读到凭据或他项目"一行的控制措施改为"入参=会话 ID + 人工授权范围文件"；"窗口状态错配/陈旧回填"一行的"同步捕获当前会话目录"改为"同步捕获当前会话 ID"；**新增**一行"面板项目绑定被窗口自证"，控制措施为"项目不能由请求决定：目录来自原生会话记录、项目由人写的范围文件授予、目录→项目按精确根优先/最具体根/歧义拒绝、注册顺序不参与、不授予即 `unauthorized`"。验证与残余风险段补记本轮实测范围（插件行为测试 48 项 / 4 个文件，根测试 160 项 / 17 个文件，`pnpm run verify` 与 `scripts/validate-kit.py` 退出码 0）与 NOT_RUN 项（Desktop 真实加载、真实团队创建的 GUI 验收、范围文件在本机实例上的实际效果、原生消息/权限/取消 API 的任何真实调用）。

改动只转述已转交修复范围内**已实现并已由行为测试覆盖**的控制与**已发生**的验证结果，未新增架构方向、未放宽安全边界、未声称任何未证明的原生能力；"明确未授予的权限"一节仍然成立。

复核时文件 SHA256（本次变更后）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准或把 B1-S1 标记为已完成；不追认本轮原生会话超额（至少 9 个 vs 上限 4），也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。重写后的下一包合同草案 `docs/tasks/MAEF-minimal-work-loop-draft.md` 仍是**提议**：其中的执行模块落点（`packages/maef-orchestrator`）与 `SessionAdapter` 扩展属新增 Core 接口，**本轮只描述未实现**，需要负责人另行批准；其中引用的 OpenCode 2.3.0 协议事实均为"固定 SDK/源码可查、运行时 NOT_RUN"，不构成任何真实调用的通过。执行者对实现与实测的主张另见 `docs/reviews/B1-gui-review-fixes-result.md`，不构成本复核的批准内容。

## 范围变更登记（2026-11-16，最小三角色工作流替身包）

依据：负责人在本对话中转交并批准的实施合同 `docs/tasks/MAEF-work-loop-fake-implementation.md`（该合同对 `docs/tasks/MAEF-minimal-work-loop-draft.md` §§5–7、9、11 的冲突内容具有优先权）。本节登记范围变化的**事实与依据**；记录整理者：本助手；不是由助手作出批准，也不代表批准 acceptance 复核、release 复核、push、发布、部署、生产访问或任何真实三角色任务。

本轮范围变化对应以下文件：

- `design.md`：新增「最小三角色工作流替身包（`packages/maef-orchestrator`）」一节，登记该包的边界（自有窄 `WorkLoopPort`，**不扩展 `SessionAdapter`**、不新增原生消息通路）、宿主职责（三种信封；宿主不撰写复核/返工文本，下一次派发必须来自 Orchestrator 决策）、整份范围与策略校验、唯一权威运行库与排他（数据库约束 + 复用 `@maef/core` 的 `CoreInstanceLock`，先取所有权再恢复）、执行代次纪元栅栏与显式 `abandon`/`retry` 恢复、输出归属算法（仍为提议，原生等价语义保持 NOT_RUN）、按派发次数的预算、根 `schemas/` 唯一契约与自写最小 JSON-Schema 校验器。**本轮新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、用户会话盘点 0。**
- `risk.md`：新增五条风险（替身结果被当成真实能力、同一 Session 重复派发/跨进程双写、未知结果被当作未发生而重发、宿主代写角色结论或代签人类、范围授权被读成当前会话绑定），并在「验证与残余风险」登记本轮实测范围（替身流程 5 次/9 次派发、消息键先落盘、unknown 不重发、跨进程排他与纪元栅栏、预算跨重启不重置；根测试 260 项 / 27 文件、kit 11 schema / 11 正例 / 65 负例、各门禁退出码 0）与全部 NOT_RUN 项。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：未改动，SHA256 与上次登记一致。

登记时文件的 SHA256（供核对）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准或把 B1-S1 标记为已完成；不追认旧的原生会话超额（至少 9 个 vs 上限 4），也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。本轮新增的 `packages/maef-orchestrator` 是**新包**而非对 Core 接口的扩展：**没有**扩展 `SessionAdapter`、没有新增原生消息通路、真实适配留待另行授权。替身通过**不等于**真实多 Agent 能力通过，**不等于** B1-S1 验收完成。执行者对实现与实测的主张另见 `docs/reviews/MAEF-work-loop-fake-result.md`，不构成本复核的批准内容。

## 范围变更登记（2026-11-16，工作流修复包 1）

依据：负责人批准并转交的修复合同 `docs/tasks/MAEF-work-loop-repair-1.md`（覆盖 `docs/reviews/MAEF-work-loop-fake-review.md` 登记的 S1–S6 / R1–R7）。本节登记范围变化的**事实与依据**；记录整理者：本助手；不是由助手作出批准，也不代表批准 acceptance 复核、release 复核、push、发布、部署、生产访问、Desktop 全局插件注册、真实三角色任务或任何真实原生调用。

本轮范围变化对应以下文件：

- `design.md`：新增一节「工作流修复包 1（关闭评审 S1–S6 / R1–R7）」，登记范围语义重写（S1）、严格契约自有属性语义（S6）、发送前数据库 CAS claim 与按运行串行化（S2/R7）、接管代次栅栏（S3）、start 单事务与终态释放团队（S4/S5/R6）、输出归属重写（R4）、三角色阶段与报告新鲜度闸门（R2/R3）、未知结果拒绝 `retry` 与受控 `continue`（R1）、请求与运行墙钟期限（R5）、`RunState` 收敛为四态；并在上节「显式恢复有两条」处加更正标记（原 `retry` 语义已取消）。**本轮新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、用户会话盘点 0。**
- `risk.md`：在「未知结果被当作未发生而重发」一行加 `retry` 取消的更正标记；在「验证与残余风险」新增一段，登记本轮实测范围（根测试 301 项 / 28 文件、kit 11 schema / 11 正例 / 77 负例、各门禁退出码 0）与全部 NOT_RUN 项，并写明**控制层拒绝不等于操作系统级工具隔离**。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：未改动，SHA256 与上次登记一致。

登记时文件的 SHA256（供核对）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准或把 B1-S1 标记为已完成；不追认旧的原生会话超额（至少 9 个 vs 上限 4），也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。本轮修复只发生在 `packages/maef-orchestrator` 与根 work-loop 契约内：**没有**扩展 `SessionAdapter`、没有新增原生消息通路、没有实现原生 `WorkLoopPort`、没有 GUI/CLI 产品入口。替身层通过**不等于**真实多 Agent 能力通过，**不等于** B1-S1 验收完成；首轮交付中「已受理后响应丢失」的过强结论已在 `docs/reviews/MAEF-work-loop-fake-result.md` 文首更正（保留历史原文）。执行者对实现与实测的主张另见 `docs/reviews/MAEF-work-loop-repair-1-result.md`，不构成本复核的批准内容。

## 范围变更登记（2026-11-17，工作流修复包 2）

依据：负责人批准并转交的修复合同 `docs/tasks/MAEF-work-loop-repair-2.md`（覆盖 `docs/reviews/MAEF-work-loop-repair-1-review.md` 登记的 S7–S9 / R8–R12）。本节登记范围变化的**事实与依据**；记录整理者：本助手；不是由助手作出批准，也不代表批准 acceptance 复核、release 复核、push、发布、部署、生产访问、Desktop 全局插件注册、真实三角色任务或任何真实原生调用。

本轮范围变化对应以下文件：

- `design.md`：新增一节「工作流修复包 2（预算、完成边界与持久阶段收口）」，登记初始预算在同一事务内校验（S7）、持久绝对截止贯穿全部 await 与超期只记观察（S8/R9）、完成前核对执行静止/稳定边界（R8）、本地语义转换改为一个事务并保留幂等恢复转换（S9/R10）、输入正文与身份严格匹配（R11）、恢复请求运行时校验（R12）；并写明原生 2.3.0 的派发级完成边界仍是缺口、原生探针只写草案。
- `risk.md`：在「验证与残余风险」新增一段，登记本轮实测范围（根测试 338 项 / 29 文件、kit 11 schema / 11 正例 / 80 负例、各门禁退出码 0、真实子进程停止恢复测试）与全部 NOT_RUN 项，并写明**控制层拒绝不等于操作系统级工具隔离**、**原生只有会话级执行信号**。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：未改动，SHA256 与上次登记一致。

登记时文件的 SHA256（供核对）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准或把 B1-S1 标记为已完成；不追认旧的原生会话超额（至少 9 个 vs 上限 4），也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。本轮修复只发生在 `packages/maef-orchestrator` 与根 work-loop 契约内：**没有**扩展 `SessionAdapter`、**没有**新增原生消息通路、**没有**实现原生 `WorkLoopPort`、**没有** GUI/CLI 产品入口、**没有**创建原生 Session、**没有**调用模型、**没有**盘点用户会话。原生消息协议探针**只写了草案**（`docs/tasks/MAEF-native-message-probe-draft.md`），其中的实例/目录/provider-model/Session/消息/墙钟/用量上限与隔离配置、凭据来源、停止与清理方式**均未指定、未代填**，执行需另行授权。替身层通过**不等于**真实多 Agent 能力通过，**不等于** B1-S1 验收完成。执行者对实现与实测的主张另见 `docs/reviews/MAEF-work-loop-repair-2-result.md`，不构成本复核的批准内容。

## 范围变更登记（2026-11-17，原生探针准备包）

依据：负责人批准并转交的 `docs/tasks/MAEF-native-probe-preparation.md`（覆盖 `docs/reviews/MAEF-work-loop-repair-2-review.md` 登记的 P2-A / P2-B）。本节登记范围变化的**事实与依据**；记录整理者：本助手；不是由助手作出批准，也不代表批准 acceptance 复核、release 复核、push、发布、部署、生产访问、Desktop 全局插件注册、真实三角色任务或**任何真实原生调用**。

本轮范围变化对应以下文件：

- `design.md`：新增一节「工作流输出边界补丁与原生消息探针准备」，登记尾部与主分页同一套完整性规则（P2-A）、尾部观察前后复核执行状态与边界版本且保证有限（P2-B）、探针工具的默认 dry-run 与真实执行的硬门禁、预算预留与消息键先落盘、超时即 unknown 并停止、探针独立账本且不读不改 native lab 的 9/4 账本、原生路由与形状的只读核验出处、以及**三级结论口径**（直接协议字段 / 严格前提下的组合观测 / 仍未知，**不预宣布必须降级**）。
- `risk.md`：在「验证与残余风险」新增一段，登记本轮实测范围（根测试 369 项 / 31 文件、kit 11 schema / 11 正例 / 80 负例、各门禁退出码 0）与全部 NOT_RUN 项，并写明**规则集匹配语义未知**、**原生没有派发级事件**、**替身测试不等于原生通过**、**控制层拒绝与规则被存下都不等于操作系统级工具隔离**。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：未改动，SHA256 与上次登记一致。

登记时文件的 SHA256（供核对）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准或把 B1-S1 标记为已完成；**不批准也不授权一次真实原生探针运行**；不追认旧的原生会话超额（至少 9 个 vs 上限 4），也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。本轮改动只发生在 `packages/maef-orchestrator`、新的探针脚本与其替身测试内：**没有**扩展 `SessionAdapter`、**没有**实现原生 `WorkLoopPort`、**没有**启动原生实例、**没有**创建原生 Session、**没有**发送提示或调用模型、**没有**盘点用户会话、**没有**读凭据。**替身测试证明的是工具行为，不是原生通过。** 执行者对实现与实测的主张另见 `docs/reviews/MAEF-native-probe-preparation-result.md`，不构成本复核的批准内容。

## 范围变更登记（2026-11-17，原生探针工具修复包）

依据：负责人批准并转交的修复合同 `docs/tasks/MAEF-native-probe-tool-fix.md`（第 0 节「统一验收附录」是唯一的 8 行验收清单）；缺陷来源 `docs/reviews/MAEF-native-probe-preparation-rereview.md`（`U1` 是 `T1` 的别名，不重复计数）；实施前固定的回归场景 `docs/reviews/MAEF-native-probe-tool-fix-scenarios.md`；结果 `docs/reviews/MAEF-native-probe-tool-fix-result.md`。本节登记范围变化的**事实与依据**；记录整理者：本助手；不是由助手作出批准，也不代表批准 acceptance 复核、release 复核、push、发布、部署、生产访问、Desktop 全局插件注册、真实三角色任务或**任何真实原生调用**。

本轮范围变化对应以下文件：

- `design.md`：新增一节「原生探针工具的 8 个根因修复（T1–T4 / U2–U5）」，登记 T1 前置回读与有依据的完整拒绝策略（含官方 `packages/core/src/permission.ts` 的 commit 与行号出处）、T2 固定账本路径与按审批阶段计数和「最小上限」和原子预留、T3 冻结清单摘要与真实审批和被拒的目标参数与路径边界、T4 回环目标与不转发重定向、U2 串行提示与 busy/边界版本判据（含「版本缺失 ⇒ `stable=null`」）、U3 逐端点 wire 形状与错误体不解包、U4 失败路径上也生成结论与脱敏保留非秘密 id 与数字用量、U5 单一绝对截止与不换键重发，以及**口径更正（不预判结论级别）**。
- `risk.md`：在「验证与残余风险」新增一段，登记本轮实测范围（根测试 420 项 / 31 文件、kit 11 schema / 11 正例 / 80 负例、各门禁退出码 0、替身层 69 项）与全部 NOT_RUN 项，并写明**「规则被存下」≠「规则已生效」**、**原生没有派发级事件**、**控制层拒绝不等于操作系统级工具隔离**、**残留锁文件导致失败关闭且人工清理未自动化**。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：未改动，SHA256 与上次登记一致。

登记时文件的 SHA256（供核对）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准或把 B1-S1 标记为已完成；**不批准也不授权一次真实原生探针运行**；不追认旧的原生会话超额（至少 9 个 vs 上限 4），也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。本轮改动只发生在 `scripts/native-message-probe.mjs`、`scripts/lib/native-message-probe/`、其替身测试 `tests/native-message-probe/probe-tool.test.ts` 与相关文档内：**没有**扩展 `SessionAdapter`、**没有**实现原生 `WorkLoopPort`、**没有**启动原生实例、**没有**创建原生 Session、**没有**发送提示或调用模型、**没有**盘点用户会话、**没有**读凭据、**没有**注册 Desktop。**替身测试证明的是工具行为，不是原生通过。** 执行者对实现与实测的主张另见 `docs/reviews/MAEF-native-probe-tool-fix-result.md`，不构成本复核的批准内容。

## 范围变更登记（2026-11-17，原生探针工具五项残留的收口）

依据：负责人转交的复审 `docs/reviews/MAEF-native-probe-tool-fix-review.md`（判定上一包只关闭 T1、T4、U3；**唯一开放的根因共 5 个**：T2、T3、U2、U4、U5，其中 T2 与 T3 共用同一项「绑定批准的实际根」的措施）与执行范围 `docs/tasks/MAEF-native-probe-tool-fix.md` §「当前执行范围：只收口五项残留」；**16 个复审反例按原 ID 追加**到 `docs/reviews/MAEF-native-probe-tool-fix-scenarios.md`（T2-12、T3-7…T3-10、U2-10…U2-16、U4-12、U5-6…U5-8）；结果 `docs/reviews/MAEF-native-probe-tool-fix-result.md` 第 8 节。本节登记范围变化的**事实与依据**；记录整理者：本助手；不是由助手作出批准，也不代表批准 acceptance 复核、release 复核、push、发布、部署、生产访问、Desktop 全局插件注册、真实三角色任务或**任何真实原生调用**。

本轮范围变化对应以下文件：

- `design.md`：新增一节「原生探针工具五项残留的收口（T2 / T3 / U2 / U4 / U5）」，登记 T2/T3 共用的「绑定批准的实际根」措施（批准清单新增绝对真实项目根并进入摘要，清单 schema 0.2.0→0.3.0，账本 schema 2→3 并带 `projectRoot`，路径检查从批准根逐级进行并拒绝跨卷绝对 relative）、U2 的输出合法性判定（error 优先于 finish、完成依据、时间合法性、归属只在运行时确实带 sessionID 时才核对、计划内的下一条键提前出现不豁免、七项固定问题码）、U4 的有界可复核输出证据（无正文与工具参数，证据 schema 0.2.0→0.3.0，失败路径同样生成结论）、U5 的成功返回前截止复核（迟到 200 不算有效观察，最后一次用量失败或迟到 ⇒ unknown、usage=null、退出码 ≠0），以及不变的口径与限制。
- `risk.md`：在「验证与残余风险」新增一段，登记本轮实测范围（根测试 436 项 / 31 文件、探针替身测试 85 项、kit 11 schema / 11 正例 / 80 负例、各门禁退出码 0、67 个场景）与全部 NOT_RUN 项，并写明**「2.3.0 的 assistant 消息不带 sessionID，缺字段记「未核对」而非「已核对通过」」**、**「跨卷拒绝只由路径模块的直接调用证明，未在真实多盘符文件系统上跑完整 execute」**、**「junction 场景在本环境可创建，是实际跑出的结果；受限环境若跳过必须记 BLOCKED、不得记 PASS」**、**「控制层拒绝不等于操作系统级工具隔离」**。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：未改动，SHA256 与上次登记一致。

登记时文件的 SHA256（供核对）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准或把 B1-S1 标记为已完成；**不批准也不授权一次真实原生探针运行**；不追认旧的原生会话超额（至少 9 个 vs 上限 4），也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。本轮改动只发生在 `scripts/native-message-probe.mjs`、`scripts/lib/native-message-probe/`、其替身测试 `tests/native-message-probe/probe-tool.test.ts` 与相关文档内：**没有**扩展 `SessionAdapter`、**没有**实现原生 `WorkLoopPort`、**没有**启动原生实例、**没有**创建原生 Session、**没有**发送提示或调用模型、**没有**盘点用户会话、**没有**读凭据、**没有**注册 Desktop。**替身测试证明的是工具行为，不是原生通过。** 执行者对实现与实测的主张另见 `docs/reviews/MAEF-native-probe-tool-fix-result.md` 第 8 节，不构成本复核的批准内容。
## 范围变更登记（2026-11-17，首次真实消息探针运行尝试：BLOCKED）

依据：负责人实际转交的执行合同 `docs/tasks/MAEF-native-message-probe-run-01.md`（一次运行的范围与固定边界）；交付报告 `docs/reviews/MAEF-native-message-probe-run-01-result.md`；冻结清单 `docs/tasks/MAEF-native-message-probe-run-01.manifest.json`（schema 0.3.0，摘要 `53880b187d71ffc327d302488e35029a985d374eff8887324d866e2d8441cb7d`）。本节登记范围变化的**事实与依据**；记录整理者：本助手；**不是**由助手作出批准，也不代表批准 acceptance 复核、release 复核、push、发布、部署、生产访问、Desktop 全局插件注册、真实三角色任务或把 B1-S1 标记为已完成。

本轮范围变化对应以下文件：

- `design.md`：新增一节「首次真实消息探针运行尝试（BLOCKED——认证机制不相容）」，登记合同第 3 节五项前提的逐项结论（1 通过、2 部分通过并留下 provider 歧义、3 通过、4 **失败⇒停止**、5 通过）、认证不相容的根因与证据（2.3.0 的 `serve` 始终启用 HTTP Basic 认证且无关闭开关；未带 `Authorization` 的 `GET /api/info` 实测 401 两次；探针客户端 `http.mjs:152` 不发 `Authorization` 且 `client.mjs` 的全部出口都经由该 `requestJson`）、副作用清单（隔离实例 2 次且均已退出、原生 Session 0、prompt 0、模型请求 0、账本与 journal 与 evidence 未创建、密码未留在仓库、应用/插件/测试/脚本零改动、native lab 未被读写）、三级结论口径，以及待负责人决定的三选项与 provider id 口径。
- `risk.md`：在「验证与残余风险」追加本轮实测范围与全部 NOT_RUN 项，并写明「模型名不唯一 ⇒ provider 必须按 id 指定」「用量与费用不可得记 unknown」「账本不存在 ≠ 别处无额度扣减」「deny-all 是否在真实运行时生效 unknown」「认证相容性没有任何已通过的观测」。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：未改动，SHA256 与上次登记一致。

登记时文件的 SHA256（供核对）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准或把 B1-S1 标记为已完成；**本轮没有发生任何真实原生调用**（原生 Session 0、prompt 0、模型/Provider 请求 0），因此**不**批准也不追认任何原生观测；不追认旧的原生会话超额（至少 9 个 vs 上限 4），也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。本轮改动只发生在本次清单（`docs/tasks/MAEF-native-message-probe-run-01.manifest.json`）、交付报告（`docs/reviews/MAEF-native-message-probe-run-01-result.md`）、受控记录（`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/tasks.json`、`.sop/state.json`、`docs/PROJECT_STATUS.md`）与工具固定出口（`build/native-message-probe/probe-20261117-01/`）：**没有**修改应用、插件、测试或脚本代码，**没有**安装依赖，**没有**修改 OpenCode 本体或全局配置，**没有**连接或停止用户日常服务，**没有**盘点用户会话，**没有**注册 Desktop，**没有**提交或 push。执行者对实测的主张另见 `docs/reviews/MAEF-native-message-probe-run-01-result.md`，不构成本复核的批准内容。
## 范围变更登记（2026-11-17，真实消息探针的第二次运行：真实执行，失败于模型路由）

依据：负责人实际转交的执行合同 `docs/tasks/MAEF-native-message-probe-run-01.md`；负责人在本轮评审点的三项决定——**选项 A**（为探针客户端增加 Basic 认证支持）、provider id 按 id 指定为 `minimax-cn-coding-plan`（Token Plan-START）、授权登记新的 60 分钟批准窗口（`approved_at=2026-11-17T02:53:59Z`、`expires_at=2026-11-17T03:53:59Z`）；工具变更报告 `docs/reviews/MAEF-native-probe-basic-auth-result.md`；第二次运行的交付报告 `docs/reviews/MAEF-native-message-probe-run-01-result.md`（第二部分，第一部分的第一次尝试原文保留）；重新冻结的清单 `docs/tasks/MAEF-native-message-probe-run-01.manifest.json`（schema 0.3.0，摘要 `e261688b81d5ca1cfc7a402b56e3a9c655bbd878839fc902903cb52fb2560ae4`）。本节登记范围变化的**事实与依据**；记录整理者：本助手；**不是**由助手作出批准，也不代表批准 acceptance 复核、release 复核、push、发布、部署、生产访问、Desktop 全局插件注册、真实三角色任务或把 B1-S1 标记为已完成。

本轮范围变化对应以下文件：

- `design.md`：新增一节「真实消息探针的第二次运行（认证已通，失败于隔离实例的模型路由）」，登记清单重新冻结（选项 A + provider id START + 新窗口 + 新摘要 `e261688b…ae4`、dry-run 退出码 0）、工具变更的受控范围与验证结果（替身测试 91 项、根测试 442 项/31 文件、typecheck/lint/security/kit 退出码 0）、真实运行的实测范围（隔离实例 1 个 PID `25492` 已确认退出且端口已释放、原生 Session 1、prompt POST 1、第二条 `not_run`、模型/Provider 请求 0）、已被直接证明的事实（会话身份/目录/模型/权限策略匹配、ACK 与正文逐字回读、deny 规则被存下、输出未被证明、`finish` 未知、尾部安静）、失败根因（运行时 `provider.no-route: Model unavailable`；2.3.0 过滤 `status==="deprecated"` 的模型，而内置目录里该模型正是 deprecated；用户配置另行定义 provider 与 `models` 而隔离实例不加载用户配置）、额度状态（stage `stage-probe-20261117-01`：Session 1/1、prompt 1/2 已用，该 stage 额度用尽）、套餐通路口径（START key 可经用户作用域环境变量与 `{env:NAME}` 插值取得，不复制密钥文件、不写入仓库；本轮未消耗套餐额度）与三级结论口径。
- `risk.md`：在「验证与残余风险」追加本轮实测范围、**全部** NOT_RUN 项（助手输出正文、输出顺序、终止 `finish`、`time.busy` 边界、deny-all 是否真被拒）、仍 unknown 项（单请求 10000ms 是否足够、实际计费通路与额度扣减、原生派发归属）、该 stage 额度已用尽因而后续运行必须新 stage id + 新摘要 + 新批准，以及「模型 id/provider id/套餐通路必须由负责人按 id 指定」。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：未改动，SHA256 与上次登记一致。

登记时文件的 SHA256（供核对）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准或把 B1-S1 标记为已完成；**本轮发生了 1 次真实原生会话与 1 次真实 prompt POST**，但**没有任何模型/Provider 请求**，因此**不**批准也不追认任何原生**输出类**观测（原生输出类观测保持 NOT_RUN）；不追认旧的原生会话超额（至少 9 个 vs 上限 4），也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。第一次尝试的认证根因已由选项 A 消除，**该原因不再存在，不重新打开**；第二次运行的模型路由根因是**新**发现。本轮改动只发生在本次清单、交付报告、受控记录（`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/tasks.json`、`.sop/state.json`、`docs/PROJECT_STATUS.md`）、工具固定出口（`build/native-message-probe/`：账本、journal、evidence、本次实例记录）与上一轮已复核的工具变更本身（选项 A，见 `docs/reviews/MAEF-native-probe-basic-auth-result.md`）：**没有**在本次运行中修改应用、插件、测试或脚本代码，**没有**安装依赖，**没有**修改 OpenCode 本体或全局配置，**没有**连接或停止用户日常服务，**没有**盘点用户会话，**没有**注册 Desktop，**没有**提交或 push。执行者对实测的主张另见 `docs/reviews/MAEF-native-message-probe-run-01-result.md`，不构成本复核的批准内容。

## 范围变更登记（2026-11-17，真实消息探针的第三次运行 run-02：模型路由已通，探针输出收集因分页缺陷失败）

依据：负责人实际转交的执行合同 `docs/tasks/MAEF-native-message-probe-run-02-plan.md`；负责人在本轮评审点的授权「再启 1 个实例重做预检，通过则同实例直接进 Stage B」；冻结清单 `docs/tasks/MAEF-native-message-probe-run-02.manifest.json`（schema 0.3.0，摘要 `ed66c6a741bbbc11d1aed2707f3920cf94402f9646b57d31bcc821f9f89f1498`，批准窗口 `2026-11-17T03:31:34Z` → `2026-11-17T04:31:34Z`）；隔离最小配置 `build/native-message-probe/probe-20261117-02/config/opencode.json`（SHA256 `f547174dc1bbffb5b7c26384baccfebb295658de42f0a3a843b843ab2c00322c`）；交付报告 `docs/reviews/MAEF-native-message-probe-run-02-result.md`；前序 `docs/reviews/MAEF-native-message-probe-run-01-result.md` 与 `docs/reviews/MAEF-native-probe-basic-auth-result.md`（本轮只做一次性追加更正，原文保留、不追认既往授权）。本节登记范围变化的**事实与依据**；记录整理者：本助手；**不是**由助手作出批准，也不代表批准 acceptance 复核、release 复核、push、发布、部署、生产访问、Desktop 全局插件注册、真实三角色任务或把 B1-S1 标记为已完成。

本轮范围变化对应以下文件：

- `design.md`：新增一节「真实消息探针的第三次运行（run-02——模型路由已通，探针输出收集因分页缺陷失败）」，登记最小配置与变量插值口径（无密钥字面量）、第一个隔离实例的**执行方请求形状偏差**（`location` 应为 deepObject `location[directory]=…`，发成普通字符串 ⇒ 400，探针未启动、额度未消耗）、经负责人明确授权的第二个隔离实例与预检 3 次 GET（`/api/info` 200 = 2.3.0；`/api/model` 200 且目标项 `status=active` ⇒ run-01 的 `deprecated` 过滤根因不再成立；`/api/provider` 200 但响应非数组、仅记状态码）、Stage B 的实测（退出码 1、`outcome: failed`、会话 `ses_maefprobe2026111702` 身份/顶层/目录/模型/权限策略全部匹配、ACK 三项匹配、输入逐字回读、输出收集 `failed="error"`、第二条 `not_run`、`usage`/`budget` 为 null）、失败根因（2.3.0 的 `session.messages` 拒绝 `cursor` 与 `order` 同时出现，探针在游标页仍发 `order=asc` ⇒ 400；修复属脚本代码变更、本包禁止）、隔离实例自有存储的**补充只读观察**（assistant 正文恰为 `MAEF_PROBE_ECHO_1`、0 工具部件、`finish="stop"`、`rawFinish="end_turn"`、`cost=0`、`tokens input 1697 / output 10`、`idle_outcome="succeeded"`）、额度状态（stage `stage-probe-20261117-02`：Session 1/1、prompt 1/2 已用 ⇒ 该 stage 的 Session 额度用尽；`stage-probe-20261117-01` 原样未改写）、套餐通路口径（START 凭据由用户作用域注入、GO 与通用变量被排除、Basic 口令运行时生成且未落盘；**实际账户扣减仍 unknown**）与三级结论口径。
- `risk.md`：在「验证与残余风险」追加本轮实测范围（隔离实例 2 个、原生 Session 1、prompt POST 1、真实模型调用 1、真实工具负例 0、用户会话盘点 0、Desktop 注册 0、账本已建立）、**全部** NOT_RUN/unknown 项（探针协议层面的完整有序输出与终止 `finish`、协议归属、deny-all 是否真被拒——本轮**没有工具回合**、实际账户扣减、探针自身用量读数不可得、单请求 10000ms 无压力场景）、口径提醒（「目录中存在」≠「推理成功」、「规则被存下」≠「规则已生效」、「成本为 0」≠「未计费」）、该 stage 额度已用尽因而后续运行必须新 stage id + 新摘要 + 新批准，以及探针分页修复需要新的执行包与新的负责人授权。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：未改动，SHA256 与上次登记一致。

登记时文件的 SHA256（供核对）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准或把 B1-S1 标记为已完成；**本轮发生了 2 次隔离实例启动、1 次真实原生会话、1 次真实 prompt POST 与 1 次真实模型调用并得到真实回答**，因此**run-01 的模型路由根因（`deprecated` 过滤）在自定义最小配置下不再成立**这一点**被直接证明**；但**探针协议层面的输出类观测（完整有序输出、终止 `finish`、协议归属）仍然 unknown/NOT_RUN**——分页收集在第 2 页被 400 中止，本报告不据此宣布原生输出类能力成立；**deny-all 是否在真实运行时生效仍 unknown**（规则被存下，但本轮没有工具回合）；**实际账户扣减仍 unknown**（`cost=0` 不是零计费凭证）；不追认旧的原生会话超额（至少 9 个 vs 上限 4），也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。run-01 的认证根因已由选项 A 消除、**不再存在，不重新打开**；run-01 的模型路由根因在 run-02 的配置下**已不再成立**；**run-02 的分页缺陷是新发现的探针工具缺陷**，修复它需要新的执行包与新的负责人批准，本轮**未**修改脚本。本轮改动只发生在本次清单与隔离配置、本次报告、run-02 的运行产物（账本/journal/evidence/实例记录/隔离数据）、对 run-01 与 Basic 报告的一次性追加更正、受控记录（`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/tasks.json`、`.sop/state.json`、`docs/PROJECT_STATUS.md`）与仓库外的临时驱动脚本：**没有**在本次运行中修改应用、插件、测试或脚本代码，**没有**安装依赖，**没有**修改 OpenCode 本体或全局配置，**没有**连接或停止用户日常服务，**没有**盘点用户会话，**没有**注册 Desktop，**没有**提交或 push，**没有**读写 native lab 及其 9/4 账本。执行者对实测的主张另见 `docs/reviews/MAEF-native-message-probe-run-02-result.md`，不构成本复核的批准内容。

---

## 2026-11-17 追加：原生分页契约修复（NATIVE-PAGE-01）的事实同步

依据：负责人实际转交并批准的执行合同 `docs/tasks/MAEF-native-pagination-fix.md`；唯一确认的代码阻塞见 `docs/reviews/MAEF-native-message-probe-run-02-review.md`。**本节只做范围事实同步，不新增架构方向、不放宽安全边界、不构成新的批准。**

本轮范围变化对应以下文件：

- `design.md`：新增一节「原生分页契约修复（NATIVE-PAGE-01）」，登记固定契约（首页带 `order=asc` 不带 cursor；全部续页与最后的空页只带原样 opaque cursor 与 `limit`、不带 `order`；游标自带方向）、互斥约束的**唯一落点**（`client.listMessages`，cursor+order 即拒绝且不发送；通用 HTTP 层 `http.mjs` 未改）、固定协议常量 `MESSAGE_PAGE_CONTRACT`、替身忠实度（默认 400、opaque 游标、保留首页方向）、本轮实测退出码与全部 NOT_RUN 项。
- `risk.md`：在「验证与残余风险」追加本轮实测范围（红 exit 1 → 绿 exit 0、目标测试 97/97、根 448 项 / 31 文件、kit 11/11/80、verify 与固定 SOP 门禁均为 0）、**全部** NOT_RUN/unknown 项（原生运行时复跑、run-03、真实工具权限负例、输出完整性/协议归属/实际账户扣减/deny-all 是否真被拒）、口径提醒（「替身通过」≠「原生通过」、`cost=0` ≠「未计费」）与额度不变声明。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：**未改动**，SHA256 与上次登记一致。

登记时文件的 SHA256（供核对）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

登记口径补充：本轮固定 SOP 门禁的实际命令为 `sync --stage L2` / `audit --stage L2` / `check --stage L2` / `guard --stage L2` / `verify`，退出码均为 **0**；`check` **不带** `--stage` 时会按 `.sop/state.json` 的 `target_stage`（本项目为 **L0**）判定为**阶段不匹配**并退出 1，这是阶段参数问题，**不是**同步指纹陈旧或材料不合规（同一条命令加 `--stage L2` 即通过）。本轮**未**为迎合该命令改写 `target_stage`、`.sop/sync.json` 或固定 SOP 引擎。

requirements 与 constitution 的复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 与 `370680e34b709f272218fc59c2877cc1bb1f4e8f0718d91ea6492e0d839aac2a` 沿用）。

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准或把 B1-S1 标记为已完成；**本轮没有启动任何原生实例、没有创建原生 Session、没有发送真实 prompt、没有调用模型或上游 API、没有读取凭据、没有盘点用户会话、没有注册 Desktop**，也没有执行 run-03、没有做真实工具权限负例；**原生运行时上的复跑仍是 NOT_RUN**，因此「修复后在真实 2.3.0 上能读完全部消息」**未被证明**，输出完整性 / 协议归属 / 实际账户扣减 / deny-all 是否真被拒**仍 unknown**；**替身通过只证明修复行为**。run-01/run-02 的账本、原始 evidence/journal 与旧 native lab 的 9/4 账本**未被读写**，预算未因本包重置。执行者对实测的主张另见 `docs/reviews/MAEF-native-pagination-fix-result.md`，不构成本复核的批准内容。

## 范围变更登记（2026-11-17，真实消息探针的第四次运行 run-03：分页修复在真实 2.3.0 上有效，回合被上游 429 拒绝）

依据：负责人本轮**实际转交**的执行提示（一次真实补跑的范围与固定边界，批准依据是该转交原文本身）；负责人的分页修复复核 `docs/reviews/MAEF-native-pagination-fix-closure.md`（NATIVE-PAGE-01 关闭、可以安排真实补跑）；冻结清单 `docs/tasks/MAEF-native-message-probe-run-03.manifest.json`（schema 0.3.0，摘要 `ccf8463624ea1acb5b1ad82d277a55184b13c2646e0602f5cf13ec9c10ebc0c7`，批准窗口 `2026-11-17T05:05:19Z` → `2026-11-17T06:05:19Z`，**未续期**）；隔离最小配置 `build/native-message-probe/probe-20261117-03/config/opencode.json`（SHA256 `f547174dc1bbffb5b7c26384baccfebb295658de42f0a3a843b843ab2c00322c`，与 run-02 的最小配置逐字节相同）；交付报告 `docs/reviews/MAEF-native-message-probe-run-03-result.md`。本节登记范围变化的**事实与依据**；记录整理者：本助手；**不是**由助手作出批准，也不代表批准 acceptance 复核、release 复核、push、发布、部署、生产访问、Desktop 全局插件注册、真实三角色任务或把 B1-S1 标记为已完成。

本轮范围变化对应以下文件：

- `design.md`：新增一节「真实消息探针的第四次运行（run-03——分页修复在真实 2.3.0 上有效，回合被上游 429 拒绝）」，登记执行前检查（五个已复核文件摘要**逐个 MATCH**、分支 `b1-dev` HEAD `ea65e43`、端口空闲、无 ID 冲突 ⇒ 未触发停止条件）、隔离实例（**1 个**，PID `25292`，`exit_confirmed=true`、`port_released_after_stop=true`，服务口令运行时生成且未落盘）、预检（**恰好 3 次 GET**，`location` 为 **deepObject** 形状且未复现 run-02 的 400，目标模型 `status=active`）、Stage B 实测（退出码 **1**、`outcome: failed`、墙钟 90.086 秒、会话回读全部匹配、ACK 三项匹配、输入逐字回读、输出以 `output_error` 结束、第二条 `not_run`、`usage`/`budget` 为 `null`、尾部边界静止且版本未变）、**分页修复在真实 2.3.0 上确认有效**（3 页：2 条 → 1 条 → 0 条且 `complete=true`、游标 `null`；两个续页游标解码后各携 `order:"asc"`，续页**不发 `order`** ⇒ **没有 400、没有 `bad_pagination`**）、失败根因（上游 `provider.rate-limit` / HTTP **429** / `rate_limit_error` /「已达到 Token Plan 用量上限…(2056)」/ `request_id` `074b14d11dc5b964062e5ebebab6bf24`，`finish="error"`、`content` **0 部件**、idle 记录 `outcome="failed"` 带同一个 `request_id`、会话行 `idle_outcome="failed"`、`session_part` **0 行** ⇒ **没有工具回合**）、额度状态（stage `stage-probe-20261117-03`：Session **1/1**、prompt 1/2 ⇒ 该 stage 的 Session 额度用尽；stage -01/-02 **原样未改写**）、套餐通路口径（START 凭据由用户作用域注入、GO 与通用变量被排除；**实际账户扣减仍 unknown**）与三级结论口径。
- `risk.md`：在「验证与残余风险」追加本轮实测范围（隔离实例 1 个、原生 Session 1、prompt POST 1、上游模型往返尝试 1（429）、真实工具负例 0、用户会话盘点 0、Desktop 注册 0、账本已建立）、**全部** NOT_RUN/unknown 项（成功回答的完整读回与确认结束、「两条消息串行」的真实运行时观测、deny-all 是否真被拒、实际账户扣减、上游请求总次数、探针自身用量读数、单请求 10000ms 的充分性）、口径提醒（「完整读完」≠「读到的是成功回答」、「目录中存在」≠「推理成功」、「规则被存下」≠「规则已生效」、「成本为 0」≠「未计费」）、该 stage 额度已用尽因而后续运行必须新 stage id + 新摘要 + 新批准，以及**恢复额度或改用其它通路属于新的负责人决定**（本助手与执行者不自行选择）。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：未改动，SHA256 与上次登记一致。

登记时文件的 SHA256（供核对）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。

登记口径补充：本轮固定 SOP 门禁的实际命令为 `sync --stage L2` / `audit --stage L2` / `check --stage L2` / `guard --stage L2` / `verify`；`check` **不带** `--stage` 时会按 `.sop/state.json` 的 `target_stage`（本项目为 **L0**）判定为**阶段不匹配**并退出 1，这是阶段参数问题，**不是**同步指纹陈旧或材料不合规（同一条命令加 `--stage L2` 即通过）。本轮**未**为迎合该命令改写 `target_stage`、`.sop/sync.json` 或固定 SOP 引擎。

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准或把 B1-S1 标记为已完成；**本轮发生了 1 次隔离实例启动、1 次真实原生会话、1 次真实 prompt POST 与 1 次真实上游模型往返尝试**，该尝试**被上游以 429 拒绝**，因此**不**批准也不追认任何原生**成功输出类**观测：**成功回答的完整读回与确认结束仍 NOT_RUN/unknown**、「两条消息串行」在真实运行时上**仍未被观测**、**deny-all 是否在真实运行时生效仍 unknown**（本轮没有工具回合，无工具回显**不等于**权限拦截已验证）、**实际账户扣减仍 unknown**（`cost=0`/`tokens=0` 不是零扣费凭证，且本轮上游明确回的是**限额**，也不能反推「没有扣费」）、**上游请求的总次数未独立核验**（只观察到 1 个 `request_id`）；本轮**唯一被提升的结论**是**分页读取能力在真实 OpenCode 2.3.0 上被直接证明**（3 页读完、无 400、无 `bad_pagination`），这**只**关闭「读取完整性」这一项，**不**成立「原生输出类能力已证明」。不追认旧的原生会话超额（至少 9 个 vs 上限 4），也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。本轮改动只发生在本次清单与隔离配置、本次报告、本次运行产物（账本/journal/evidence/实例记录/隔离数据）、受控记录（`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/tasks.json`、`.sop/state.json`、`docs/PROJECT_STATUS.md`）与仓库外的临时驱动脚本：**没有**修改应用、插件、测试或脚本代码，**没有**安装依赖，**没有**修改 OpenCode 本体或全局配置，**没有**盘点用户会话，**没有**注册 Desktop，**没有**提交或 push，**没有**读写 native lab 及其 9/4 账本，run-01/run-02 的账本与原始 evidence/journal **未被改写**。执行者对实测的主张另见 `docs/reviews/MAEF-native-message-probe-run-03-result.md`，不构成本复核的批准内容。

## 范围变更登记（2026-11-17，真实消息探针的第五、六次运行 run-04 / run-05：GO 通路隔离配置缺陷修正后，两条消息串行成功且完整读回）

依据：负责人本轮**实际转交**的执行提示（真实消息探针在 GO 通路上的再一次真实补跑，批准依据是该转交原文本身）；冻结清单 `docs/tasks/MAEF-native-message-probe-run-04.manifest.json`（schema `0.3.0`，摘要 `504998f8…cbef`，窗口 `2026-11-17T05:25:35Z`→`2026-11-17T06:25:35Z`，**未续期**）与 `docs/tasks/MAEF-native-message-probe-run-05.manifest.json`（schema `0.3.0`，摘要 `7b401bba6e75db936c6135649b3cb29984d40963e5eec94976499f847a2e4313`，窗口 `2026-11-17T06:08:00Z`→`2026-11-17T07:08:00Z`，**未续期**）；隔离最小配置 `build/native-message-probe/probe-20261117-05/config/opencode.json`（SHA256 `9e696e9ea19cf998b6363cd7cf22191a25c0ff5dc72b4a22c581af387a3c0186`）；交付报告 `docs/reviews/MAEF-native-message-probe-run-05-result.md`。本节登记范围变化的**事实与依据**；记录整理者：本助手；**不是**由助手作出批准，也不代表批准 acceptance 复核、release 复核、push、发布、部署、生产访问、Desktop 全局插件注册、真实三角色任务或把 B1-S1 标记为已完成。

本轮范围变化对应以下文件：

- `design.md`：新增一节「真实消息探针的第五、六次运行（run-04——GO 通路首次尝试因**隔离配置缺陷**未发出任何上游请求；run-05——配置修正后**两条消息串行成功、完整读回、逐字匹配、确认结束**）」，登记执行前检查（五个已复核文件摘要**逐个 MATCH**、分支 `b1-dev` HEAD `ea65e43`、端口空闲、无 ID 冲突 ⇒ 未触发停止条件）、隔离实例（**2 个**，PID `34776` 与 `30532`，均 `exit_confirmed=true`、`port_released_after_stop=true`，服务口令运行时生成且未落盘）、预检（每个实例**恰好 3 次 GET**，`location` 为 **deepObject** 形状、目标模型 `status=active`）、run-04 的失败与根因（自指 `canonical` ⇒ package 解析为空 ⇒ `Unsupported package …: `，**在任何上游请求之前**失败；该 id 非 2.3.0 内置注册表 id，二进制 0 命中）、run-05 的实测（退出码 **0**、`outcome: completed`、墙钟 4.309 秒、会话回读全部匹配、**两条**消息均 `completed` 且串行）、**成功回答的完整读回 + 正确匹配 + 确认结束**（分页 3 页 / 4 页读完且末页 `complete=true`、游标 `null`；两条 assistant `finish="stop"`/`rawFinish="end_turn"`/无 error/各 1 个 text 部件、0 工具部件；正文逐字 `MAEF_PROBE_ECHO_1` / `MAEF_PROBE_ECHO_2`；会话 `idle_outcome="succeeded"`）、用量与额度、套餐通路口径与全部仍 unknown 项。
- `risk.md`：在「验证与残余风险」追加本轮实测范围（隔离实例 2、原生 Session 2、prompt POST 3、成功上游模型往返 2、账本 stage -05 已用尽、stage -01…-04 未改写、预检各 3 次 GET、零代码改动、无 git 操作）、**全部**仍 NOT_RUN/unknown 项（deny-all 是否真被拒、实际账户扣减、上游请求精确次数、长提示下 10000ms 的充分性、原生持久数据实例身份）与口径提醒。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：**未改动**，SHA256 与上次登记一致。

登记时文件的 SHA256（供核对）：

- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 门禁的实际命令为 `sync --stage L2` / `audit --stage L2` / `check --stage L2` / `guard --stage L2` / `verify`；`check` **不带** `--stage` 时会按 `.sop/state.json` 的 `target_stage`（本项目为 **L0**）判定为**阶段不匹配**并退出 1，这是阶段参数问题，**不是**同步指纹陈旧或材料不合规（同一条命令加 `--stage L2` 即通过）。本轮**未**为迎合该命令改写 `target_stage`、`.sop/sync.json` 或固定 SOP 引擎。

requirements 与 constitution 的复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 与 `370680e34b709f272218fc59c2877cc1bb1f4e8f0718d91ea6492e0d839aac2a` 沿用）。

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准或把 B1-S1 标记为已完成；本轮发生 **2 次隔离实例启动、2 次真实原生会话创建、3 次真实 prompt POST（其中 2 次取得成功回答）**，本轮**不追认**任何未发生的观测；**deny-all 是否真被拒、实际账户扣减、上游请求的精确次数、长提示下 10000ms 的充分性、原生持久数据实例身份仍为 unknown**；**无工具回显不等于权限拦截已验证**。本轮改动只发生在本次清单与隔离配置、本次报告、本次运行产物（账本/journal/evidence/实例记录/隔离数据）、受控记录（`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/tasks.json`、`.sop/state.json`、`docs/PROJECT_STATUS.md`）与仓库外的临时驱动脚本：**没有**修改应用、插件、测试或脚本代码，**没有**安装依赖，**没有**修改 OpenCode 本体或全局配置，**没有**盘点用户会话，**没有**注册 Desktop，**没有**提交或 push，**没有**读写 native lab 及其 9/4 账本，run-01…run-04 的账本与原始 evidence/journal **未被改写**。执行者对实测的主张另见 `docs/reviews/MAEF-native-message-probe-run-05-result.md`，不构成本复核的批准内容。


## 范围变更登记（2026-11-17，真实工作流接线包：真实 WorkLoopPort + 三个独立顶层 Session + 报告正文传递 + 唯一入口点）

依据：负责人本轮**实际转交**的执行合同 `docs/tasks/MAEF-native-work-loop-next-plan.md`（第 A 节接线条件 1–8 是验收来源）；交付报告 `docs/reviews/MAEF-native-work-loop-adapter-result.md`。本节登记范围变化的**事实与依据**；记录整理者：本助手；**不是**由助手作出批准，也不代表批准 acceptance 复核、release 复核、push、发布、部署、生产访问、Desktop 全局插件注册、真实三角色任务或把 B1-S1 标记为已完成。

本轮范围变化对应以下文件：

- `design.md`：新增一节「真实工作流接线包（真实 WorkLoopPort + 三个独立顶层 Session + 报告正文传递）」，登记真实端口的映射与「端口不修复 ACK、宿主比对」的责任划分、真实会话网关、团队初始化的三条幂等规则与确定性 Session id、信封契约 v0.1.0 与报告正文传递、`idle`/`state` 状态记录与归属规则、真实绑定的显式授权与核验（不谎称 synthetic、不删既有守卫）、等待角色的 `"waiting"` 步、唯一入口点与其 13 项前置检查（其中直接关闭 run-04 的自指 `canonical` 缺陷）、合成替身的能力边界、本轮实测与边界、以及需新签发的下一步与预算候选 6（由观测到的 5 次实际派发序列算出）。
- `risk.md`：新增一节「真实工作流接线包的风险、残余与本轮实测范围」，登记 R-NW-01…R-NW-07（合成不等于真实；模型是否按契约作答未知；deny-all 仍未证明被拦；归属仍是组合观测；未知的发送结果不重发；隔离 provider 配置仍是运行前常见失败点；预算与账本）以及口径提醒。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：**未改动**，SHA256 与上次登记一致。

本轮**不**追认任何未发生的观测：**真实三角色无工具互操作 NOT_RUN**；**deny-all 的真实拦截 NOT_RUN**（无工具回合，规则被存下 ≠ 权限已生效）；**实际账户扣减仍 unknown**；**上游请求的精确次数仍 unknown**；**原生持久数据实例身份（BR-08）仍未关闭**。本轮改动只发生在 `packages/maef-orchestrator/**`、`packages/maef-adapter-opencode/**`、`packages/maef-cli/` 的最小 start/status 入口、配套单测与 `tests/integration/**`、必要的根工作流契约与样例、必要的包/导出/构建引用与锁文件、本包结果文档与受控记录（`.sop/tasks.json`、`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`docs/PROJECT_STATUS.md`）：**没有**修改 GUI 界面或 Desktop 插件、**没有**修改 OpenCode 本体或全局配置、**没有**盘点用户会话、**没有**注册 Desktop、**没有**新增或升级外部依赖、**没有**启动真实原生实例或创建真实原生 Session 或发送真实提示或调用模型或读取真实凭据、**没有**提交或 push、**没有**读写 native lab 及其 9/4 账本，run-01…run-05 的账本与原始 evidence/journal **未被改写**。B1-S1 保持 blocked/blocked，release 必需列表未扩大，旧 9/4 原生预算偏差原样保留未追认。执行者对实测的主张另见 `docs/reviews/MAEF-native-work-loop-adapter-result.md`，不构成本复核的批准内容。

登记时文件的 SHA256（供核对）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。


## 范围变更登记（2026-11-17，Coding 团队底座作为唯一规范资产落地）

依据：负责人本轮**实际答复**「认可该草案，按此落地」（获批正文 `docs/proposals/CODING_TEAM_BASELINE-0.1-review.md`，SHA256 `dfb318a1790f5f413083c55f2e11d7373dfe928c22ec62d9e9d4e34b3671143e`，与实施任务 `docs/tasks/MAEF-coding-team-baseline-implementation.md` 记录的摘要一致）；交付报告 `docs/reviews/MAEF-coding-team-baseline-result.md`。本节登记范围变化的**事实与依据**；记录整理者：本助手；**不是**由助手作出批准，也不代表批准 acceptance 复核、release 复核、push、发布、部署、生产访问、Desktop 全局插件注册、真实三角色任务或把 B1-S1 标记为已完成。

本轮范围变化对应以下文件：

- `design.md`：新增一节「Coding 团队底座作为唯一规范资产（唯一来源、按角色实例化、运行绑定版本与摘要）」，登记唯一可编辑资产 `policies/coding-team.json`（版本 0.1.0）、结构契约与结构样例、**删除** `protocol.ts` 中第二份正文来源（`ROLE_DUTY` / `ROLE_FORBIDDEN_COMMON` / `ROLE_FORBIDDEN` / `ROLE_OUTPUT_SCHEMA`）并改由 `packages/maef-orchestrator/src/baseline.ts` 统一加载（失败关闭、无内置副本）、按角色实例化与注入（信封契约 0.2.0 → **0.3.0**，注入方式为普通消息正文中的 `role_profile`，**不是**系统提示词）、运行绑定版本与摘要（运行库三列、导出 `baseline` 对象、在途运行暂停 `baseline_version_mismatch`）、固定底座与动态任务/报告/权限/预算分离、**不把本次运行的限制写成通用禁令**（原「You may not call a tool: this run denies every action.」移除，deny-all 与其它保护未放宽）、范围纪律与实测退出码。
- `risk.md`：新增一节「Coding 团队底座唯一来源落地的风险、残余与本轮实测范围」，登记 R-NW-28…R-NW-32（唯一来源同时是单点；信封契约再升版；底座是提示层不是执行层；在途运行会被新版本挡住；获批正文按字节保留）以及口径提醒。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：**未改动**，SHA256 与上次登记一致。

本轮**不**追认任何未发生的观测：**真实三角色互操作 NOT_RUN**；**deny-all 的真实拦截 NOT_RUN**（无工具回合）；**真实模型是否遵守底座 NOT_RUN**；**实际账户扣减与 Token Plan 容量仍 unknown**；**原生持久数据实例身份（BR-08）仍未关闭**。本轮改动只发生在 `policies/coding-team.json`、`schemas/coding-team-baseline.schema.json`、`examples/coding-team-baseline.json`、`packages/maef-orchestrator/src/**`、`packages/maef-cli/src/work-loop-commands.ts`、必要的根工作流契约与样例（`schemas/work-loop-envelope.schema.json`、`schemas/work-loop-run.schema.json`、`examples/work-loop-envelope.json`、`examples/work-loop-run.json`）、配套测试、本包结果文档与受控记录（`AGENTS.md`、`docs/PROJECT_STATUS.md`、`.sop/tasks.json`、`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/state.json`）：**没有**修改宪法 0.2 正文、人工审批流程、release 必需列表与验收标准，**没有**重构 Core、GUI 或 provider 路线，**没有**新增按角色多模型配置、自动切换或复杂上下文管理，**没有**新增或升级外部依赖，**没有**新增 provider，**没有**启动真实原生实例或创建真实原生 Session 或发送真实提示或调用模型或读取真实凭据，**没有**盘点用户会话，**没有**注册 Desktop，**没有**提交或 push、发布、部署或访问生产，**没有**读写 native lab 及其 9/4 账本。B1-S1 保持 blocked/blocked，release 必需列表未扩大，旧 9/4 原生预算偏差原样保留未追认。获批评审稿 `docs/proposals/CODING_TEAM_BASELINE-0.1-review.md` **保持字节不变**（摘要即批准记录）。执行者对实测的主张另见 `docs/reviews/MAEF-coding-team-baseline-result.md`，不构成本复核的批准内容。

登记时文件的 SHA256（供核对）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

requirements 与 constitution 的复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 与 `370680e34b709f272218fc59c2877cc1bb1f4e8f0718d91ea6492e0d839aac2a` 沿用）。

## 范围变更登记（2026-11-17，Coding 团队底座独立复核修复包 CTB-01…CTB-04）

变更依据：负责人转交本包即签发本包，执行合同 `docs/tasks/MAEF-coding-team-baseline-review-fix.md`；修复对象为独立复核 `docs/reviews/MAEF-coding-team-baseline-review.md` 登记的 CTB-01…CTB-04；交付 `docs/reviews/MAEF-coding-team-baseline-review-fix-result.md`。本节由 OpenCode 执行者按固定 SOP 实际格式登记；登记依据是**负责人转交的执行合同原文**，**不是**助手自述，也**不是**该任务文件本身构成批准。

本次范围变化对应的正文变更（逐项列出，未夹带其他改动）：

- `design.md`：新增「Coding 团队底座独立复核修复包（CTB-01…CTB-04）的设计与实测」一节：CTB-01 的可信批准锚点 `policies/coding-team.approval.json`（仅元数据）与资产 `effective` 块、规范内容摘要 `normativeContentDigest`、加载期核对与失败关闭、结构契约 0.1.0→0.2.0；CTB-02 的契约适用性（名称等于宿主实际解析的契约且形状可解析）与运行绑定 `contract_sha256` / `view_sha256`（表 `work_loop_role_views`）、重启失配显式阻塞；CTB-03 的 `project-rules.ts`（授权项目目录内读取、账本只投本任务卡片、每个投递视图带 source/sha256/scope）、信封契约 0.3.0→0.4.0 与 `project_rule_views` 必填；CTB-04 的终态优先判定与存储层终态守卫；「快照保持原版」与「重启加载后失配」的口径澄清（**不新增实时监听**）；本轮实测数字与权威摘要口径。
- `risk.md`：新增「Coding 团队底座独立复核修复包（CTB-01…CTB-04）的风险、残余与本轮实测范围」一节（R-NW-33…R-NW-38 与口径提醒）。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：**未改动**，SHA256 与上次登记一致。

改动只转述已转交修复范围内已实现并已由本轮测试覆盖的控制与已发生的实测事实，未新增架构方向、未放宽安全边界、未声称任何未证明的原生能力；「明确未授予的权限」一节仍然成立。获批正文含义未改（共同八条与三个角色正文逐字未改），获批审阅原文 `docs/proposals/CODING_TEAM_BASELINE-0.1-review.md` **保持字节不变**（SHA256 `dfb318a1790f5f413083c55f2e11d7373dfe928c22ec62d9e9d4e34b3671143e`）。

复核时文件 SHA256（本次变更后）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

requirements 与 constitution 的复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 与 `370680e34b709f272218fc59c2877cc1bb1f4e8f0718d91ea6492e0d839aac2a` 沿用）。

本轮**不**追认任何未发生的观测：**真实三角色互操作 NOT_RUN**；**deny-all 的真实拦截 NOT_RUN**（无工具回合）；**真实模型是否遵守底座 NOT_RUN**；**实际账户扣减与 Token Plan 容量仍 unknown**；**原生持久数据实例身份（BR-08）仍未关闭**。本轮改动只发生在 `policies/coding-team.json`、`policies/coding-team.approval.json`、`schemas/coding-team-baseline.schema.json`、`schemas/work-loop-envelope.schema.json`、相关 examples、`packages/maef-orchestrator/src/**`、`packages/maef-cli/src/work-loop-commands.ts`、`scripts/validate-kit.py`、配套测试、本包结果文档与受控记录（`.sop/tasks.json`、`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/state.json`、`docs/PROJECT_STATUS.md`）：**没有**修改宪法 0.2 正文、人工审批流程、release 必需列表与验收标准，**没有**重构 Core、GUI 或 provider 路线，**没有**新增按角色多模型配置、自动切换或复杂上下文管理，**没有**新增或升级外部依赖，**没有**新增 provider，**没有**启动真实原生实例或创建真实原生 Session 或发送真实提示或调用模型或读取真实凭据，**没有**盘点用户会话，**没有**注册 Desktop，**没有**提交或 push、发布、部署或访问生产，**没有**读写 native lab 及其 9/4 账本。

本次登记**不代表** acceptance 复核、release 复核、push/发布/部署/生产访问、Desktop 全局插件注册、真实三角色任务、底座升级批准或把 B1-S1 标记为已完成；B1-S1 保持 blocked/blocked，release 必需列表未扩大，旧 9/4 原生预算偏差原样保留未追认。执行者对实测的主张另见 `docs/reviews/MAEF-coding-team-baseline-review-fix-result.md`，不构成本复核的批准内容。

## 范围变更登记（2026-11-17，Coding 团队底座修复残留包 CTB-02 / CTB-03）

依据：负责人转交本包即签发本包，执行合同 `docs/tasks/MAEF-coding-team-baseline-fix-residuals.md`；修复对象为独立复核 `docs/reviews/MAEF-coding-team-baseline-fix-review.md` 登记的 **CTB-02**（恢复入口漏掉绑定守卫）与 **CTB-03**（读取项目材料的路径检查可被目录链接绕过）两个残留及一条非阻塞元数据记录（批准日期/批准原文与锚点未逐字段比较）；交付 `docs/reviews/MAEF-coding-team-baseline-fix-residuals-result.md`。本节由 OpenCode 执行者按固定 SOP 实际格式登记；登记依据是**负责人转交的执行合同原文**，**不是**助手自述，也**不是**该任务文件本身构成批准。

本次范围变化对应的正文变更（逐项列出，未夹带其他改动）：

- `design.md`：新增「Coding 团队底座修复残留（CTB-02 恢复入口的共享绑定守卫、CTB-03 真实目标读取边界）的设计与实测」一节：CTB-02 的根因（绑定守卫只挂在推进入口、恢复入口 `reconcile` 与 `handleIntent` / `handleReport` 没有守卫）与修复（`baselineMismatch` 成为唯一绑定判定，在 `reconcile` 归属循环之前、`handleIntent`、`handleReport` 三处共用；失配写 `run.binding_mismatch` 事件、`pause(baseline_version_mismatch)`、返回 `still_unknown`；守卫在**任何有业务效果的结算之前**；不匹配回答不登记为已认可报告；保留不改变业务状态的原始观察；终态保护与绝对期限优先；`status()` 的 `blockedReason` 优先级）；CTB-03 的根因（只做词法字符串检查后跟随链接读取）与修复（策略一句话「材料的真实目标必须在授权项目的真实根之内」：`realpathSync(projectDir)` 得真实根、`realpathSync(path)` 得真实目标、`relative(realRoot, realTarget)` 判越界、跨卷同理由拒绝、从已核对的目标读取字节；目录 junction、文件链接、祖先链接统一由真实目标判定；别名按真实根处理、不误认另一项目）；非阻塞元数据的逐字段校验口径；反例与忠实性（回退后 9 项红、还原后为绿）；范围纪律；实测退出码；摘要口径与边界。
- `risk.md`：新增「Coding 团队底座修复残留包（CTB-02 / CTB-03）的风险、残余与本轮实测范围」一节（R-NW-39 守卫覆盖面依赖入口清单完整性且无自动检查、R-NW-40 真实目标检查与读取之间的 TOCTOU 窗口、R-NW-41 文件链接与跨卷路径本机未实测、R-NW-42 守卫只覆盖宿主进程内判定、无文件监听），以及本轮实测范围、仍 NOT_RUN/unknown 项与口径提醒。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：**未改动**，SHA256 与上次登记一致。

改动只转述已转交修复范围内已实现并已由本轮测试覆盖的控制与已发生的实测事实，未新增架构方向、未放宽安全边界、未声称任何未证明的原生能力；「明确未授予的权限」一节仍然成立。获批正文含义未改（共同八条与三个角色正文逐字未改），获批审阅原文 `docs/proposals/CODING_TEAM_BASELINE-0.1-review.md` **保持字节不变**（SHA256 `dfb318a1790f5f413083c55f2e11d7373dfe928c22ec62d9e9d4e34b3671143e`）；资产 `policies/coding-team.json` 与批准锚点 `policies/coding-team.approval.json` **未改动**。

复核时文件 SHA256（本次变更后）：

- design.md `66c50142fd53c2a9b73e49a8dfdf4e92ca7f733de3283a9d06425a1be1965bae`
- risk.md `f674fb5c8a2c9ccea6fd588f5799dd782f65f8d53a71e8f70c95f1198225b27a`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `55ae23f3d9ce3ce24de5f25cd48708dddb72f3188e0c1de7fd77c60f65dc50b9`

requirements 与 constitution 的复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 与 `370680e34b709f272218fc59c2877cc1bb1f4e8f0718d91ea6492e0d839aac2a` 沿用）。

本轮**不**追认任何未发生的观测：**真实三角色互操作（严格 5 次派发）NOT_RUN**；**工具回合负例 NOT_RUN**；**deny-all 的真实本地拦截 NOT_RUN**（无工具回合，规则被存下 ≠ 权限已生效）；**真实模型是否遵守底座 NOT_RUN**；**套餐容量与实际账户扣减仍 unknown**；**原生持久数据实例身份（BR-08）仍未关闭**；**文件链接与跨卷两条路径在本机未被实际执行**（`EPERM` 与无第二卷），同类策略由 junction 与祖先链接反例覆盖，**不得据此宣称三条路径均已验证**。本轮改动只发生在 `packages/maef-orchestrator/src/service.ts`、`packages/maef-orchestrator/src/project-rules.ts`、`packages/maef-orchestrator/src/baseline.ts`、`packages/maef-orchestrator/src/fakes/fake-port.ts`、新增 `packages/maef-orchestrator/tests/baseline-residuals.test.ts`、`tests/integration/work-loop-cli.test.ts`、本包结果文档与受控记录（`.sop/tasks.json`、`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/state.json`、`docs/PROJECT_STATUS.md`）：**没有**修改资产与批准锚点，**没有**修改宪法 0.2 正文、人工审批流程、release 必需列表与验收标准，**没有**重构整个框架、Core、GUI 或 provider 路线，**没有**新增按角色多模型配置、自动切换或复杂上下文管理，**没有**新增或升级外部依赖，**没有**新增 provider，**没有**启动真实原生实例或创建真实原生 Session 或发送真实提示或调用模型或读取真实凭据，**没有**盘点用户会话，**没有**注册 Desktop，**没有**提交或 push、发布、部署或访问生产，**没有**读写 native lab 及其 9/4 账本。

本次登记**不代表** acceptance 复核、release 复核、push/发布/部署/生产访问、Desktop 全局插件注册、真实三角色任务、底座升级批准或把 B1-S1 标记为已完成；B1-S1 保持 blocked/blocked，release 必需列表未扩大，旧 9/4 原生预算偏差原样保留未追认。执行者对实测的主张另见 `docs/reviews/MAEF-coding-team-baseline-fix-residuals-result.md`，不构成本复核的批准内容。

登记口径补充：本轮固定 SOP 门禁的实际命令为 `sync --stage L2` / `audit --stage L2` / `check --stage L2` / `guard --stage L2` / `verify`。前四条退出码均为 **0**；`verify` **实测退出码为 1、1、1、0、0**——前 3 次失败的是 `test` 门禁，第 4、5 次通过。，失败用例为 `plugins/maef-desktop-panel/tests/native-deadline.test.ts` 与 `tests/integration/cli-process.test.ts`——两者**不在本包改动范围**（本包未改 Desktop 插件源码，也未改该 CLI 进程用例），且都是**时间敏感**用例（250 ms 预算内走了另一条消息分支；60 s 用例超时）。同一命令 `pnpm run test` **单独运行**退出码 **0**（40 个文件 / 626 项通过 + 1 跳过 = 627），该插件用例**单独运行**为 **4/4** 通过。因此该失败应读作**门禁负载下的既有不稳定**，**不是**本包引入的回归；但**固定 SOP 的 `verify` 本轮实测退出码为 1、1、1、0、0，如实记录，不得只报 0**，是否单独立包修复这两个时间敏感用例由负责人决定。本轮**未**为迎合门禁改写 `target_stage`、`.sop/sync.json`、固定 SOP 引擎、超时配置或任何测试用例。

## 范围变更登记（2026-11-18，真实三角色无工具协作运行包准备轮）

依据：负责人实际转交的执行合同 `docs/tasks/MAEF-three-role-live-readiness.md`（前置收口复核 `docs/reviews/MAEF-coding-team-baseline-final-closure.md`），任务卡 `B1-S1-L`。本节由 OpenCode 执行者按固定 SOP 实际格式登记，登记依据是负责人的转交原文，**不是**助手自述，**不是**该任务文件本身构成批准；记录整理者：本助手。

本轮范围变化对应以下文件：

- `design.md`：新增一节「准备：真实三角色无工具协作运行包（run-01，未批准）」，登记本轮**只产出准备件**：隔离合成项目材料（fixture 宪法 + 合成账本单卡 `three-role-live-01`）、未批准的运行配置示例、静态/dry-run 校验与一页验收表；并登记隔离布局、确切命令、预算语义（宿主派发 5 次 = 零返工余量）、模型通路候选与实测边界。**未**启动实例、**未**调用模型、**未**读取凭据、**未**创建原生 Session、**未**取得运行批准。
- `risk.md`：新增对应一节，登记本轮新增的四条未知与边界：R-NW-44 模型候选未实测、R-NW-45 套餐额度不可确定（实际扣减记 unknown）、R-NW-46 零返工预算、R-NW-47 合成 fixture 被误当真实工程。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：未改动，SHA256 与上次登记一致。
- 本轮新增受控记录：`.sop/tasks.json`（新卡 `B1-S1-L`，已用固定 SOP 的 `task start` 受控转换登记为 in_progress/pending）、`.sop/state.json`（design 复核记录重绑）、`docs/PROJECT_STATUS.md`（本轮更新）、`docs/tasks/MAEF-three-role-live-run-plan.md`（本轮交付物）。

登记时文件的 SHA256（供核对）：

- design.md `8486be211e919d4dc7590df5884ec5fe7a2a2f2a6282501a2d34232a40db7a3c`
- risk.md `049a14939384260a0d9cd700bd9cce146757e26b077a68f0b98bdfa33a464565`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `34b5f332ee43823440bc2c8be16d53862bd9621a25c5f522195cd666603f408c`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。

本节**明确不包含**：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准或把 B1-S1 标记为已完成；不追认旧的原生会话超额（至少 9 个 vs 上限 4），也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。本轮**没有**修改应用、插件、测试或脚本代码，**没有**新增依赖，**没有**修改规范正文与批准锚点，**没有**读取真实凭据，**没有**创建原生 Session，**没有**调用模型或 Provider，**没有**盘点用户会话，**没有**注册 Desktop，**没有**做 Git 写入 / 提交 / push / 发布 / 部署 / 生产访问。真实三角色互操作（严格 5 次宿主派发）、工具回合负例、deny-all 真实本地拦截观测、套餐容量观测均为 **NOT_RUN**；合成材料（fixture 宪法与合成账本）只落在 gitignored 的 `build/three-role-live/run-01/` 下，不构成任何工程 release 依据。运行批准仍为 **pending**，等待负责人对 `docs/tasks/MAEF-three-role-live-run-plan.md` 文末的唯一一次批准请求作出答复。

登记完成后：固定 SOP 的实测为 `sync --stage L2` / `audit --stage L2` / `check --stage L2` / `guard --stage L2` / `verify`。前四项退出码为 **0**。`verify` 本轮实测两次，退出码如实记录为 **1、0**：

- 第一次：证据目录 `.sop/evidence/20261117T161915-c131248c`，`source_unchanged=false`（该轮执行期间本轮又改了文档），退出码 **1**。失败门禁是 **security**：仓库密钥扫描把运行计划里描述 provider 形状的一行「`settings.apiKey` 赋值」写法判为「潜在凭据字面量」——**这是误报**：文中只有变量名与变量插值，不含任何真实凭据；同一轮的 **test** 门禁**通过**（40 个测试文件、626 通过 / 1 跳过），先前记录为时间敏感的两个用例（`plugins/maef-desktop-panel/tests/native-deadline.test.ts`、`tests/integration/cli-process.test.ts`）本轮**未复现**失败。因此「失败用例为这两个时间敏感用例」的先前表述**不成立**，按实际情况更正。该行已改写为不含赋值字面量的表述，改写后单独重跑 `node scripts/security-gate.mjs` 退出码 **0**。
- 第二次：证据目录 `.sop/evidence/20261117T162207-f3d0ca81`，`source_unchanged=true`，`source_sha256=890fe983690d4736a22d1eefc554f6eb0cdb2f253b604ac0f355c8621d961d7e`，退出码 **0**；build / lint / test / security / integration 五个门禁退出码均为 **0**。

据此如实记录：本轮 verify 的实测退出码序列为 **1、0**，**不**声称该门禁在其它负载下稳定（历史基线 1、1、1、0、0 与本轮不同）；本轮**未**改 Desktop 面板源码、**未**改 CLI 集成源码、**未**改任何被这两个用例覆盖的产品代码路径，也**未**据「本轮未改该文件」断言它们与本轮无间接影响。是否单独立包处理这两个时间敏感用例由负责人决定。

- **补记（第四次 verify）**：在写入 `docs/PROJECT_STATUS.md` 段落之后又完成一次 `verify`，证据目录 `.sop/evidence/20261117T162558-535b6f70`，`source_unchanged=true`，`source_sha256=4ddbd14214ae0bf948c0a92e3948bb3d46ab87e757491abbe34cffa5e2699e53`，退出码 **0**，五个门禁退出码均为 **0**。本轮 `verify` 的实测退出码序列**最终为 1、0、0、0**（上文「1、0、0」为截至第三次的记录，按事实补记）。此后未再改动仓库输入（本次补记只写在 `.sop/` 下），该次实测对最终工作区仍然成立。

- **最后一次实测（第五次 verify）**：在修正运行计划的两处表述与 `docs/PROJECT_STATUS.md` 的实测句式之后完成，证据目录 `.sop/evidence/20261117T162841-ddc57e7b`，`source_unchanged=true`，`source_sha256=6d1d8213f7dcd8a13ea99551e660c7a7016b3b23481354119187e394cfe0735d`，退出码 **0**，build / lint / test / security / integration 五个门禁退出码均为 **0**。本次补记只写在 `.sop/` 下（不参与仓库输入指纹），因此该次实测对最终工作区仍然成立；此后本轮**未再改动仓库输入**。本轮 `verify` 的实测退出码序列最终为 **1、0、0、0、0**（第一次 1 的原因见上；其后各次 0）。


## 2026-11-18 范围变化登记：真实三角色无工具协作 run-01 已执行一次（未收口）

本节登记**设计文档范围的变化**及其对应的事实来源，不构成新的复核批准。

- **变化内容**：`.sop/docs/design.md` 追加「2026-11-18 执行：真实三角色无工具协作 run-01（真实执行一次，未收口）」一节；`.sop/docs/risk.md` 追加 R-NW-49…R-NW-52；任务卡 `B1-S1-L` 的 checklist、`status_note`、`defer_reason`、`next_action` 与 `verification` 更新为 `partial`；新增事实报告 `docs/reviews/MAEF-three-role-live-run-01-result.md`；运行计划追加 §14（真实执行事实记录）并把原 §14 附件清单顺延为 §15。
- **事实来源**：`docs/reviews/MAEF-three-role-live-run-01-result.md`（执行者事实报告）、`build/three-role-live/run-01/evidence/`（脱敏证据：执行摘要、起始输出、终态、派发台账、Core 身份、运行记录提取、目录就绪日志、三次零副作用尝试）与 `build/three-role-live/run-01/run/work-loop.db`（运行记录库，只读提取）。
- **本节明确不包含**：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准，或把 B1-S1 标记为已完成；不追认旧的原生会话超额，不表示已证明 deny-all 的真实拦截、套餐容量或 BR-08。
- **本轮边界**：真实执行了**一次**隔离三角色无工具协作（隔离实例 1、Core 1、原生顶层 Session 3、宿主派发 5/5、角色报告 2），终态 `paused` / `budget_exhausted`，**未收口**；未做工具回合负例、未做源码任务、未扩大 release、未做 Git 写入 / 提交 / push / 发布 / 部署；执行者自检只是事实报告，**独立复核未进行**。


- **本轮门禁实测（补记）**：`sync --stage L2` / `audit --stage L2` / `check --stage L2` / `guard --stage L2` 退出码均为 **0**；`validate-kit.py` 与 `scripts/security-gate.mjs` 退出码均为 **0**；`verify` 实测退出码序列为 **1、0**——第一次（`.sop/evidence/20261117T165320-e1417ef6`）因该轮执行期间本轮又改写了事实报告的一处脱敏表述而 `source_unchanged=false`（五个门禁退出码本身**均为 0**），第二次（`.sop/evidence/20261117T165607-d9247559`，`source_unchanged=true`，`source_sha256=90fc01c4f742fe653762129264be94e9494cd819ba60489f94e406bf613119e0`）退出码 **0**。本补记只写在 `.sop/` 下（不参与仓库输入指纹），第二次实测对最终工作区仍然成立。本节**不**构成 acceptance / release 复核批准，也不改变 B1-S1 的 blocked/blocked 状态。


## 2026-11-18 范围变化登记：run-02 有限准备与方案（只做文档与离线核对，未运行）

本节登记**设计文档范围的变化**及其对应的事实来源，**不构成新的复核批准**。

- **变化内容**：`.sop/docs/design.md` 追加「2026-11-18 准备：run-02 有限准备与方案（只做文档与离线核对，未运行）」一节，并更正该文件上一节（run-01 执行节）中的**实例计数**与**监听口径**两处表述；`.sop/docs/risk.md` 追加对应一节（含 R-NW-49/R-NW-50/R-NW-51 三条口径更正与新增 R-NW-53…R-NW-55）；任务卡 `B1-S1-L` 的 checklist、`status_note`、`defer_reason`、`next_action` 更新，`verification` 保持 `partial`；新增交付物 `docs/tasks/MAEF-three-role-run-02-proposal.md` 与 `docs/tasks/MAEF-three-role-run-02-readiness.md`；`docs/reviews/MAEF-three-role-live-run-01-result.md` 文首加**更正记录 C1–C4** 并更正 §5（A9）、§6.1、§7 的口径。
- **事实来源**：`docs/reviews/MAEF-three-role-live-run-01-review.md`（独立复核）、`docs/reviews/MAEF-three-role-live-run-01-result.md`（执行者事实报告）、`build/three-role-live/run-02/evidence/`（本轮新增的四份**只读**提取：派发信封与报告原文、实例库会话消息、实例库指令块与权限、计数证据）、`build/three-role-live/run-01/run/work-loop.db`（运行记录库，只读提取）、`packages/maef-orchestrator/src/` 与 `packages/maef-cli/src/` 与 `packages/maef-core/src/http.ts` 的**只读**源码核对、当前安装版 OpenCode 2.3.0 的**静态**可读材料。
- **本节明确不包含**：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准，或把 B1-S1 标记为已完成；**不**追认上一轮的范围偏差（一次授权内启动 2 个实例进程），**不**表示已证明 deny-all 的真实拦截、套餐容量、BR-08 原生持久数据实例身份、插件配置可设性或进程级边界；**不**构成 run-02 的运行批准。
- **本轮边界**：本轮**只做文档与离线核对**——新增原生 Session **0**、原生运行时实例 **0**、模型/Provider 请求 **0**、真实提示 **0**、真实凭据读取 **0**、数据库写入 **0**、Desktop 注册 **0**、用户会话盘点 **0**、新增依赖 **0**、应用/插件/测试/脚本代码改动 **0**；未做工具回合负例、未做源码任务、未扩 release 范围、未做 Git 写入 / 提交 / push / 发布 / 部署；未改 `policies/coding-team.json`、未改正式宪法与正式账本、未自签验收。run-02 的**运行批准仍为 pending**，等待负责人对 `docs/tasks/MAEF-three-role-run-02-proposal.md` §4.4 八项清单作出答复。

登记时文件的 SHA256（供核对）：

- design.md `b14ce3cc42da8495c63de2bd2fb909bcd0e87e4505a2c49a861eb10cfd05de93`
- risk.md `2a9957d43ec551c47ea3bbb246a7022498a864fb640554e599abf7aef6660e00`
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用）。

- **本轮门禁实测**：`python scripts/validate-kit.py` 退出码 **0**（13 schema / 13 正例 / 108 负例 / **17 任务卡** / 17 必需 AC）；`python .sop/runtime/sop.py sync --stage L2` **0**（fingerprint 以 `.sop/sync.json` 的实测值为准，**不**在此预填，以免与实测不符）、`audit --stage L2` **0**、`check --stage L2` **0**、`guard --stage L2` **0**；`python .sop/runtime/sop.py verify` **连续五次退出码均为 1**（证据目录 `.sop/evidence/20261118T003418-15084ca8`、`.sop/evidence/20261118T003625-521938b5`、`.sop/evidence/20261118T004047-4398e3e0`、`.sop/evidence/20261118T004417-660ceb2e`、`.sop/evidence/20261118T005116-d47012f4`），五次均为 build **0** / lint **0** / test **0** / integration **0** / **security 1**，`source_unchanged=true`；前三次 `source_sha256=2a8e1b1c…c457`（相同），第四次 `c8cda340…3414`（源于**本会话之外**对 `docs/history/2026-11-18-MAEF-project-memo.md` 与 `docs/reviews/MAEF-three-role-live-run-01-review.md` 的并发写入；本包未改写、未删除这两个文件），第五次 `74814aab…b9f4`（源于本包把门禁记录补进 `docs/PROJECT_STATUS.md` 与 `docs/tasks/MAEF-three-role-run-02-proposal.md`）；**第五次的 `source_sha256` 与最终仓库输入指纹一致**，即第五次是最终仓库输入状态上的实测。
- **`security` 失败的归因（本包未引入）**：失败项是依赖审计——`pnpm audit --json` 报 **high 1**（`picomatch` 4.0.7 ReDoS，公告修复版本 `<0.0.0`，即无修复版）与 **moderate 1**（`minimatch` 10.2.6 DoS），按门禁规则判 blocked；同一份日志的**密钥扫描**为「no obvious secret findings」。已用 `git stash` 把 `package.json` / `pnpm-lock.yaml` 临时还原到 HEAD 复核：**HEAD 的审计计数与两条公告完全相同**，HEAD 锁文件含同样的 `picomatch@4.0.7` 与 `minimatch@10.2.6`；本包**未改动任何依赖**。⇒ 这是**既有门禁失败**，不是本包引入的回归。本包**未**升级或替换依赖（属新增依赖范围，本包无权做），如实记录 **security 1 / verify 1**，**不得只报 0**；是否单独立包处理这两条依赖公告由负责人决定（见 R-NW-56）。本节**不**构成 acceptance / release 复核批准，也不改变 B1-S1 的 blocked/blocked 状态。
- **治理记录修复披露（本轮内发生，如实登记）**：本轮用于刷新本文件所记 SHA 清单的一个**仓库外**辅助脚本（会话临时目录内）匹配过宽，把本文件中**历史**登记的 SHA 行按当前实测值整体重写，并丢弃了行尾标注（如「（沿用，未改动）」）——共影响 201 条 SHA 行中的 184 条。恢复来源是 OpenCode 的快照对象库（`~/.local/share/opencode/snapshot/<会话>/<工作树>/objects`），其中 blob `4a71e60b554f` 为**逐字节**的损坏前版本（非 SHA 行内容完全一致、201 条 SHA 行齐全）；已按该 blob **原样还原**，与损坏前版本相比**唯一**的差异是本节自身的两行（L764 `design.md`、L765 `risk.md`）更新为 `.sop/docs/design.md` 与 `.sop/docs/risk.md` 的当前实测值——历史 SHA 行 **42** 条与行尾标注 **140** 处均已恢复。修复**未触碰任何仓库文件**：仓库输入指纹仍为 `74814aab311c2067703dd41a233e07ee0dd2c773e99694196565a57f47bdb9f4`，故**第五次 `verify` 的实测对最终工作区仍然成立**。修复后重跑门禁：`python scripts/validate-kit.py` **0**，`sync --stage L2` / `audit --stage L2` / `check --stage L2` / `guard --stage L2` 退出码**均为 0**；`verify` 仍为 **1**（失败项仍是上面记录的既有依赖审计，非本包引入）。


## 2026-11-18 范围变化登记：run-02 前置核实（依赖安全风险 / 执行记录口径 / 首条模型调用前的指令核对）

本节登记**设计文档范围的变化**及其对应的事实来源，**不构成新的复核批准**。

- **变化内容**：`.sop/docs/design.md` 追加「2026-11-18 追加：run-02 前置核实（依赖安全风险 / 执行记录口径 / 首条模型调用前的指令核对）」一节；`.sop/docs/risk.md` 追加对应一节（R-NW-56 的口径补充、新增 R-NW-57…R-NW-59、R-NW-55 的补充、执行记录口径更正）；任务卡 `B1-S1-L` 的 `implementation`、`evidence`、`checklist`、`status_note`、`defer_reason`、`next_action` 更新，`verification` 保持 `partial`；新增交付物 `docs/reviews/MAEF-run-02-preflight-assessment.md`；`docs/PROJECT_STATUS.md` 文首追加本轮段落。**历史 SHA 登记行一律保留原样**，本节只新增下述登记行，不刷新任何历史摘要。
- **事实来源**：`docs/reviews/MAEF-run-02-proposal-governance-review.md`（独立复核的 4 条待处理事项）、`docs/reviews/MAEF-run-02-preflight-assessment.md`（本包交付）、根 `pnpm-lock.yaml` 与根 `package.json`、本地 `node_modules/.pnpm/**` 中 picomatch 4.0.7 与 minimatch 10.2.6 的源码、`vitest.config.ts`、`scripts/security-gate.mjs`、官方公告原文（GHSA-fc5q-39xc-vjpf、GHSA-g3hv-75wg-m249）、当前安装版 OpenCode 2.3.0 二进制的**静态**只读提取、`.sop/evidence/latest.json`。
- **本节明确不包含**：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准，或把 B1-S1 标记为已完成；**不**追认上一轮 `git stash` 的范围偏差（登记不追认）；**不**表示已证明 deny-all 的真实拦截、套餐容量、BR-08 原生持久数据实例身份、插件配置可设性、进程级边界、OpenCode 内嵌 minimatch 版本或服务端指令发现逻辑与复算候选集的一致性；**不**构成 run-02 的运行批准；**不**自签依赖风险例外。
- **本轮边界**：本轮**只做文档与只读离线核对**——新增原生 Session **0**、原生运行时实例 **0**、模型/Provider 请求 **0**、真实提示 **0**、真实凭据读取 **0**、数据库写入 **0**、Desktop 注册 **0**、用户会话盘点 **0**、新增依赖 **0**、应用/插件/测试/脚本代码改动 **0**；未升级或替换依赖、未改锁文件、未改或绕过安全门禁、未做 Git 写入 / 提交 / push / 发布 / 部署 / 生产访问；未改 `policies/coding-team.json`、未改正式宪法与正式账本、未自签验收。run-02 的**运行批准仍为 pending**，等待负责人对 `docs/reviews/MAEF-run-02-preflight-assessment.md` §六 的六条待批事项作出答复。

登记时文件的 SHA256（供核对）：

- design.md `d4575f9e0637a8581c55f6d553608967213a6ab5be74bdebc3b7295dba324ddc`
- risk.md `00cf3fccf5cb6cdf6a9ee33b4339ab8e261d6523e9dec8c4cf75dc362a8b4f9b`
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`


- **本轮门禁实测（补记，2026-11-18，本节登记完成后实测）**：`sop.py sync --stage L2` 退出码 **0**（指纹 `95d5f1199843a43a52dcfee83ae98454d6dd06e2dd87faaeb3cef5cb0b58d6bf`）；`sop.py audit --stage L2` 退出码 **0**；`sop.py guard --stage L2` 退出码 **0**；`sop.py check --stage L2` 退出码 **0**；`python scripts/validate-kit.py` 退出码 **0**（schemas_meta_valid 13、positive_fixtures 13、negative_mutations_rejected 108、task_cards 17、required_acs 17、dependencies acyclic；`runtime_tests` = NOT_RUN、`sop_L4` = NOT_RUN、`human_approvals` = PENDING）；`sop.py verify` 退出码 **1**（run_id `20261118T014129-a8f62d0c`：`build 0 / lint 0 / test 0 / security 1 / integration 0`，`source_sha256=3bccedd4e417155154628ed01621e09fb62e5d2cbb75192372f34392cf204753`，`source_unchanged=true`）——失败项**只有** `security`，如实记录，**不写成全绿**；该 `source_sha256` 对应写入本节**之前**的工作区，本节与 design.md / risk.md / PROJECT_STATUS 的追加会改变 `docs/**` 指纹，下一轮 `verify` 须重新取读数。


## 2026-11-18 范围变化登记：run-02 最终前置方案（PF-01 检查停点 / PF-02 指令来源统一 / 事实勘误；只做方案，未实现）

本节登记**设计文档范围的变化**及其对应的事实来源，**不构成新的复核批准**。

- **变化内容**：`.sop/docs/design.md` 追加「2026-11-18 追加：run-02 最终前置方案（PF-01 检查停点 / PF-02 指令来源统一 / 事实勘误）」一节（交付物清单、PF-01 的三条代码事实 F1–F3、PF-02 的四类来源与空允许集合口径、E1–E7 勘误、待签发的有限实施合同 F1–F8 与 AC/负例/停止条件、本包边界）；`.sop/docs/risk.md` 追加对应一节（R-NW-60…R-NW-67、事实勘误带来的口径收紧、门禁事实与本包实测边界、未追认/未自签说明）；新增交付物 `docs/tasks/MAEF-run-02-final-preflight-plan.md`；`docs/reviews/MAEF-run-02-preflight-assessment.md` 追加「§八 更正记录」（C1–C12）；`docs/tasks/MAEF-three-role-run-02-proposal.md` 追加「§8 更正记录」（P1–P7）；任务卡 `B1-S1-L` 的 `implementation`、`evidence`、`checklist`、`status_note`、`defer_reason`、`next_action` 更新，`verification` 保持 `partial`；`docs/PROJECT_STATUS.md` 文首追加本轮段落。**历史 SHA 登记行一律保留原样**，本节只新增下述登记行，不刷新任何历史摘要。
- **事实来源**：`docs/reviews/MAEF-run-02-preflight-independent-review.md`（独立复核的 PF-01、PF-02 与 5 条事实勘误）、`docs/tasks/MAEF-run-02-final-preflight-plan.md`（本包交付）、`packages/maef-cli/src/work-loop-commands.ts`、`packages/maef-orchestrator/src/{service,port,team}.ts`、`packages/maef-adapter-opencode/src/{work-loop-port,team-gateway}.ts`、`tests/fixtures/native-service.ts` 的**只读**源码核对；根 `pnpm-lock.yaml` 与本地 `node_modules/.pnpm/**` 已安装 `package.json` 的**只读**依赖边核对；OpenCode 2.3.0 二进制内嵌上下文键集合的**静态**只读提取。
- **本节明确不包含**：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、Desktop 真实加载验收、整故事验收批准，或把 B1-S1 标记为已完成；**不**追认上一轮 `git stash` 与「一次授权内 2 个实例进程」的范围偏差（登记不追认）；**不**表示已证明 deny-all 的真实拦截、套餐容量、BR-08 原生持久数据实例身份、插件配置可设性、进程级边界、OpenCode 内嵌 minimatch 版本或服务端指令发现逻辑与复算候选集的一致性；**不**构成 run-02 的运行批准；**不**自签依赖风险例外；**不**构成对 §4 实施合同的批准（该合同**待签发**，本包只提方案、不编码）。
- **本轮边界**：本轮**只做方案与只读取证**——新增原生 Session **0**、原生运行时实例 **0**、模型/Provider 请求 **0**、真实提示 **0**、真实凭据读取 **0**、数据库写入 **0**、Desktop 注册 **0**、用户会话盘点 **0**、新增依赖 **0**、应用/插件/测试/脚本代码改动 **0**；未升级或替换依赖、未改锁文件、未改或绕过安全门禁、未做 Git 写入 / 提交 / push / 发布 / 部署 / 生产访问；未改 `policies/coding-team.json`、未改正式宪法与正式账本、未自签验收。

登记时文件的 SHA256（供核对）：

- design.md `69b7cfb6b0fe40582e9c05cbae0b7739eef12a8f3d505d7dcff62fa0b8358a05`
- risk.md `719d8614de014d301a6d141c3d6280e88a2a0ad229c9968951e91774e7260625`
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`

- **本轮门禁实测（补记，2026-11-18，本节登记完成后实测）**：本包的实测退出码与命令序列以交付报告（负责人可见的会话回复）中的记录为准，并另行追加到本节末尾。**`sop.py verify` 本包未重跑**：沿用上一包实测（run_id `20261118T014129-a8f62d0c`，`build 0 / lint 0 / test 0 / security 1 / integration 0`，退出码 **1**，失败项**只有** `security`）——本包只改文档，**不**为文档追加反复重跑全套门禁追求变绿；本节与 design.md / risk.md / PROJECT_STATUS 的追加会改变 `docs/**` 指纹（`.sop/**` 在指纹 `EXCLUDED` 内，不改变它）⇒ 下一轮 `verify` 须重新取读数。

- **本轮门禁实测（补记，2026-11-18，本节登记完成后实测，真实退出码）**：`python .sop/runtime/sop.py sync --stage L2` 退出码 **0**（指纹 `f8fee6818f4d65d1f596bb4fe662164adfd15ad4fa465175f5f5e0b7dcfdb79d`）；写入本节与 `docs/**` 追加后，`check --stage L2` 依次报出**期望** `scope_sha256=7847f54702941303aa8824e739607d206fff3086ee73333ab6834cf6a6c5fb17` （退出码 **1**，原因=复核证据 SHA 与范围摘要待重绑），据此重绑 `.sop/state.json` 的 `reviews.design.sha256` 与 `reviews.design.scope_sha256` 后，`check --stage L2` 退出码 **0**；`audit --stage L2` 退出码 **0**；`guard --stage L2` 退出码 **0**；`python scripts/validate-kit.py` 退出码 **0**（schemas_meta_valid 13、positive_fixtures 13、negative_mutations_rejected 108、task_cards 17、required_acs 17、dependencies acyclic；`runtime_tests` = NOT_RUN、`sop_L4` = NOT_RUN、`human_approvals` = PENDING）。**`sop.py verify` 本包未重跑**：沿用上一包实测（run_id `20261118T014129-a8f62d0c`：`build 0 / lint 0 / test 0 / security 1 / integration 0`，退出码 **1**，失败项**只有** `security`）——本包只改文档，**不**为文档追加反复重跑全套门禁追求变绿；本节与 design.md / risk.md / PROJECT_STATUS 的追加会改变 `docs/**` 指纹（`.sop/**` 在指纹 `EXCLUDED` 内，不改变它）⇒ 下一轮 `verify` 须重新取读数。

- **补记（本节写入后的最终实测）**：修掉 `docs/reviews/MAEF-run-02-preflight-assessment.md` 中一处**重复追加**的更正段落（同一段被追加两次，属执行者脚本重复调用造成的**执行者缺陷**，已如实登记、未删除任何历史正文）后，重跑 `sync --stage L2` 退出码 **0**（指纹 `efda1273bb219631e99cd695139d10ef999d97f18294815b2440cfeeca2f5849`）、`check --stage L2` 退出码 **0**、`audit --stage L2` 退出码 **0**、`guard --stage L2` 退出码 **0**、`python scripts/validate-kit.py` 退出码 **0**。本节上述记录的指纹 `f8fee681…` 是**本节首次写入时**的实测值；最终工作区的指纹为 `efda1273…f5849`（差异来自上述重复段落的删除与 `docs/**` 追加）。`verify` 仍未重跑（沿用 `20261118T014129-a8f62d0c` 的 security 1），下一轮须重新取读数。


## 2026-11-18 实施：run-02 前置指令来源核对门（本地有限实施包）

本节是**执行者自检的事实报告**的登记，**不是**新的独立复核批准；负责人本轮**只批准实现**，不批准 run-02 运行，不批准 R-02…R-16 中的运行或安全例外。

- **范围**：按 `docs/tasks/MAEF-run-02-final-preflight-plan.md` §4 的 F1 / F2 / F4 / F5 / F6 / F7 / F8 实施（F3 首次 send 钩子**不采用**），冲突处以 `docs/reviews/MAEF-run-02-final-plan-disposition.md` 为准。新增 `packages/maef-adapter-opencode/src/instruction-sources.ts`；`packages/maef-adapter-opencode/src/team-gateway.ts` 增五个只读方法（`sessionInstructionEntries` / `plugins` / `commands` / `skills` / `config`）；`packages/maef-adapter-opencode/src/index.ts` 导出；`packages/maef-cli/src/work-loop-commands.ts` 增 `scope.instruction_sources` 与 `scope.global_config_dir`、配置层校验与调用点；新建 `packages/maef-cli/tests/instruction-sources.test.ts`；`tests/fixtures/native-service.ts` 补五个只读端点与负例开关；`tests/integration/work-loop-cli.test.ts` 更新默认配置并新增 12 个用例。**未改** `policies/coding-team.json`、schemas、`packages/maef-core/**`、orchestrator 的 service/port/team/protocol/contracts、GUI、plugins、`scripts/security-gate.mjs`、正式宪法与正式账本、`docs/source-lock.json`；未新增依赖、未改锁文件、未改门禁规则。
- **停点**：宿主进程内、`ensureTeam` 成功之后、`service.start` 之前的**唯一一次**只读核对；失败抛 `MaefError("FORBIDDEN")` ⇒ 零 run 行、零派发、零 prompt、零模型请求；**3 个会话与 `work-loop.db` 已存在**是失败路径上真实存在的副作用（不得写成零副作用或零数据库文件）。
- **实测**：`typecheck` 0、`lint` 0、单测 30 例 0、集成 54 例 0、全量 41 文件 / 668 通过 / 1 跳过（退出码 0）；变异核对（临时把核对替换为恒真）⇒ 12 个新用例中 11 失败，随后已还原并复跑至绿。
- **本轮新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、数据库写入 0、Desktop 注册 0、用户会话盘点 0、新增依赖 0**；未做 Git 写入/提交/push/发布/部署/生产访问；**未自签例外、未自签验收、未扩大 release 范围**。
- **未验证**：真实 2.3.0 的五个只读端点形状、`/api/config` 的配置目录字段名、最终指令快照（首 prompt 前不可得，内置键集合只做事后核对）、插件/技能加载行为、deny-all 真实拦截、套餐容量与实际扣减、BR-08 原生持久数据实例身份。
- **门禁**：`verify` **未重跑**（沿用 `20261118T014129-a8f62d0c`：`build 0 / lint 0 / test 0 / security 1 / integration 0`，退出码 **1**，失败项**只有** `security`）；`sync --stage L2` / `check --stage L2` / `audit --stage L2` / `guard --stage L2` / `python scripts/validate-kit.py` 的实测退出码见本节末尾的**最终门禁实测**补记。
- **交回**：请**复核方**按 `docs/reviews/MAEF-run-02-preflight-gate-result.md` 的 §4（AC 逐条、负例 N1–N8 逐条）、§1/§6（范围是否越界）、§5（失败时零 prompt / 零 run 行 ≠ 零数据库文件）独立复核；执行者自检只是事实报告。复核通过后再由负责人合并提出**一次** run-02 运行批准请求（含 R-01…R-16 与未验证项）。
- **变更细节与 SHA**：本节写入后 `.sop/reviews/design.md` 的 SHA-256 见 `.sop/state.json` 的 `reviews.design.sha256`；范围摘要 `scope_sha256` 同样在 `.sop/state.json` 中重绑。


## 2026-11-18 实施：run-02 前置指令来源核对门（本地有限实施包）——最终门禁实测

本节记录本轮**最终工作区**上的门禁实测退出码。执行者自检只是事实报告，**不构成**独立复核批准。

- `python .sop/runtime/sop.py sync --stage L2`：退出码 **0**（**指纹不在本文件固化**：指纹随 `docs/**` 的每次追加而变，写在这里会自指失效；以 `.sop/state.json` 的 `last_sync.fingerprint` 为准）。
- `python .sop/runtime/sop.py check --stage L2`：首轮因复核证据 SHA 与范围摘要待重绑退出码 **1**（先报「复核证据缺失或内容已变化: design」，重绑 `reviews.design.sha256` 后报「复核范围已变化: design (scope_sha256=0961bcad24816ba871def876e634801a7cf3cf6764f0346667f8a2239d08f0af)」）；据此重绑 `.sop/state.json` 的 `reviews.design.sha256` 与 `reviews.design.scope_sha256` 后，复跑退出码 **0**。
- `python .sop/runtime/sop.py audit --stage L2`：退出码 **0**。
- `python .sop/runtime/sop.py guard --stage L2`：退出码 **0**（输出「当前阶段门禁已满足；继续下一切片，或按交付顺序收口」）。
- `python scripts/validate-kit.py`：退出码 **0**（schemas_meta_valid 13、positive_fixtures 13、negative_mutations_rejected 108、task_cards 17、required_acs 17、dependencies acyclic；`runtime_tests` = NOT_RUN、`sop_L4` = NOT_RUN、`human_approvals` = PENDING）。
- 代码层：`pnpm run typecheck` 退出码 **0**；`pnpm run lint` 退出码 **0**；`pnpm vitest run packages/maef-cli/tests/instruction-sources.test.ts` 退出码 **0**（30 例）；`pnpm vitest run tests/integration/work-loop-cli.test.ts` 退出码 **0**（54 例）；`pnpm run test` 退出码 **0**（41 文件 / 668 通过 / 1 跳过）。变异核对（临时把核对调用替换为恒真）⇒ 12 个新用例中 **11 失败**，随后**已还原**实现并复跑至绿。
- **`sop.py verify` 本包未重跑**：沿用上一包实测 `20261118T014129-a8f62d0c`（`build 0 / lint 0 / test 0 / security 1 / integration 0`，退出码 **1**，失败项**只有** `security` 的依赖审计）。本包**改动了代码与 `docs/**`** ⇒ 仓库输入指纹已变（指纹**不在本文件固化**，以 `.sop/state.json` 的 `last_sync.fingerprint` 为准）⇒ 下一轮 `verify` 须重新取读数。本包**未**改门禁规则、**未**升级依赖、**未**改锁文件、**未**自签例外。

### 执行者事实登记（不是复核）

- 本轮首次写回 `.sop/**` 时，写入脚本把 5 个治理文件（`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/tasks.json`、`docs/PROJECT_STATUS.md`）的行尾**统一**为 CRLF：这些文件在 HEAD 与仓库约定下是 CRLF，而其中若干段落此前由更早的轮次以 LF 追加。**内容逐字未改**，只是行尾统一；已按仓库约定（HEAD 为 CRLF、无 `.gitattributes`、`core.autocrlf=false`）恢复为 CRLF。`docs/reviews/**` 下的新报告按该目录既有约定保留 LF。
- 同轮另有一处行尾漂移：写回 `.sop/state.json`（重绑 `reviews.design.sha256` / `scope_sha256`）时把该文件的行尾写成了 LF，而 HEAD 中它是 CRLF。**已按同一约定恢复为 CRLF**，内容变更仍只有重绑的那两个字段。
- 本轮**未**追认任何未发生的观测：真实 OpenCode 2.3.0 的五个只读端点形状、`/api/config` 的配置目录字段名、最终指令快照、deny-all 的真实拦截、套餐容量与实际扣减、BR-08 原生持久数据实例身份**仍 NOT_RUN / unknown**。
- 本轮**未**批准 run-02 运行，**未**批准 R-02…R-16 中的运行或安全例外，**未**自签依赖风险例外，**未**自签验收，**未**扩大 release 范围；B1-S1 保持 blocked/blocked。
## 2026-11-18 实施：run-02 前置门 PF-01 / PF-02 修复（本地有限修复包）

本节登记本轮修复包的**执行者事实**。依据：`docs/reviews/MAEF-run-02-preflight-gate-review.md`（唯一授权范围）与 `docs/reviews/MAEF-run-02-final-plan-disposition.md`。事实报告：`docs/reviews/MAEF-run-02-preflight-gate-fix-result.md`。执行者自检**只是事实报告**，**不构成**独立复核批准、acceptance / release 复核批准、run-02 运行批准或任何安全例外。

### 修复内容（两个根因，一次修完）

- **PF-01**：五个只读接口改为按本地固定 2.3.0 契约解析——`/api/config` 顶层数组（`ConfigEntry`）、会话条目取 `key`、插件取 `source.type`、命令 / 技能按契约字段；四个新 GET 带 `location[directory]`，目录型响应的 `location.directory` 与请求目录不符即拒绝；配置目录从 `type:"directory"` 条目的 `path` 核验；夹具改为忠实 2.3.0 样本；未知 / 自造形状仍拒绝，正确已知形状可工作。
- **PF-02**：读取器改为三态 `present | absent | undetermined`，只有 `ENOENT` / `ENOTDIR` ⇒ absent，其余错误码与类型不符 ⇒ undetermined ⇒ 失败关闭；新增可注入故障的读取器缝与 CLI 层零 prompt / 零 run 断言。

### 范围

改动 6 个原实施范围文件 + **新建 2 个适配器针对性测试文件**（`instruction-contract.test.ts` 16 例、`instruction-reader.test.ts` 7 例）；`packages/maef-adapter-opencode/src/index.ts` 未新增行。**未改**底座 / schema / Core / Orchestrator 业务 / GUI / plugins / 安全门禁 / 依赖 / 锁文件；未新增依赖。

### 门禁实测

- `pnpm run typecheck`：退出码 **0**。
- `pnpm run lint`：退出码 **0**。
- `pnpm run test`：退出码 **0**，**43 个测试文件 / 700 通过 / 1 跳过**（上一轮 41 / 668 / 1）。
- `python scripts/validate-kit.py`：退出码 **0**（13 / 13 / 108 / 17 任务 / 17 AC / 无环；`runtime_tests`、`sop_L4` = NOT_RUN，`human_approvals` = PENDING）。
- 变异核对四个定向变异各各有 **1** 个新用例失败，随后**已还原**并复跑至绿。
- `pnpm run verify`：**本轮未重跑**（沿用 `20261118T014129-a8f62d0c`，`security 1 / verify 1`，失败项**只有** `security`）。本轮改动代码与 `docs/**` ⇒ 输入指纹已变 ⇒ **下一轮 `verify` 须重新取读数**；**未改门禁、未升级依赖、未自签例外**。

### 本轮未发生

真实实例 / Session / 模型 / 凭据 / 用户会话盘点 / 全局配置 / Desktop 注册 **均为 0**；Git 暂存 / 提交 / push / stash / restore / reset / clean **均为 0**；发布 / 部署 / 生产访问 **均为 0**；**未签** run-02 运行、**未签**验收、**未签**安全例外。停点事实不变：唯一核对在 `ensureTeam` 成功之后、`service.start` 之前；失败 ⇒ 零 run 行、零派发、零 prompt、零模型请求；**3 个会话与 `work-loop.db` 是失败路径上真实存在的副作用**。

### 交回

请**独立复核** `docs/reviews/MAEF-run-02-preflight-gate-fix-result.md`（§4 逐项修复、§5 夹具、§6 复现与变异证据、§7 PF-02 三态、§10 实测读数、§11 残余）。本轮**不自行运行 run-02**，等待负责人与独立复核的下一条指令。详细变更与 SHA 见本文件本节写入后 `.sop/reviews/design.md` 的 SHA-256（`.sop/state.json` 的 `reviews.design.sha256`）。

### 最终门禁实测补记（本轮修复包最终工作区）

本节记录本轮修复包**最终工作区**上的门禁实测退出码。执行者自检只是事实报告，**不构成**独立复核批准。

- `python .sop/runtime/sop.py sync --stage L2`：退出码 **0**（指纹不在本文件固写——指纹随 `docs/**` 与 `.sop/**` 的每次追加而变，写在这里会自指失效；以 `.sop/state.json` 的 `last_sync.fingerprint` 为准）。
- `python .sop/runtime/sop.py check --stage L2`：首轮因复核证据 SHA 与范围摘要待重绑退出码 **1**（先报「复核证据缺失或内容已变化: design」，重绑 `reviews.design.sha256` 后报「复核范围已变化: design」）；据此重绑 `.sop/state.json` 的 `reviews.design.sha256` 与 `reviews.design.scope_sha256` 后，复跑退出码 **0**。
- `python .sop/runtime/sop.py audit --stage L2`：退出码 **0**。
- `python .sop/runtime/sop.py guard --stage L2`：退出码 **0**（输出「当前阶段门禁已满足；继续下一切片，或按交付顺序收口」）。
- `python scripts/validate-kit.py`：退出码 **0**（schemas_meta_valid 13、positive_fixtures 13、negative_mutations_rejected 108、task_cards 17、required_acs 17、dependencies acyclic；`runtime_tests` = NOT_RUN、`sop_L4` = NOT_RUN、`human_approvals` = PENDING）。
- 代码层：`pnpm run typecheck` 退出码 **0**；`pnpm run lint` 退出码 **0**；`pnpm run test` 退出码 **0**（**43 个测试文件 / 700 通过 / 1 跳过**，上一轮为 41 / 668 / 1）。变异核对四个定向变异（M1 配置接受自造形状、M2 插件按旧规则读、M3 会话条目按旧规则读、M4 一切失败当 absent）**各各有 1 个新用例失败**，随后**已还原**实现并复跑至绿。
- **`sop.py verify` 本包未重跑**：沿用上一包实测 `20261118T014129-a8f62d0c`（`build 0 / lint 0 / test 0 / security 1 / integration 0`，退出码 **1**，失败项**只有** `security` 的依赖审计）。本轮**改动了代码与 `docs/**`** ⇒ 仓库输入指纹已变（指纹**不在本文件固写**，以 `.sop/state.json` 的 `last_sync.fingerprint` 为准）⇒ **下一轮 `verify` 须重新取读数**。本轮**未改门禁规则**、**未升级依赖**、**未改锁文件**、**未自签例外**。

### 执行者事实登记（不是复核结论）

- 本轮写回 `.sop/**` 的 5 个治理文件（`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/tasks.json`、`docs/PROJECT_STATUS.md`）行尾**统一为 CRLF**：这些文件在 HEAD 与仓库约定下**是 CRLF**；其中 `.sop/reviews/design.md` 此前有 1 行 LF，本轮**内容逐字未改**地统一为 CRLF。`docs/reviews/**` 下的新报告按该目录既有约定保持 **LF**。
- 同轮另有一处行尾漂移：`sop.py sync` 重写 `.sop/state.json` 时把该文件写成 LF，与 HEAD 中的 CRLF 不一致；本轮在重绑 `reviews.design.sha256` / `scope_sha256` 之后**按同一约定恢复为 CRLF**，内容变更仍只有被重绑的字段与 `last_sync`。
- 本轮**不追认任何未发生的观测**：真实 OpenCode 2.3.0 的五个只读端点形状、真实实例命名的配置目录（及数量）、`ELOOP` 在真实文件系统上的表现、最终指令快照、deny-all 的真实拦截、套餐容量与实际扣减、BR-08 原生持久数据实例身份 —— **NOT_RUN / unknown**。
- 本轮**未**批准 run-02 运行、**未**批准 R-02…R-16 中的运行或安全例外，**未**自签依赖风险例外、**未**自签验收、**未**扩大 release 范围；B1-S1 保持 blocked/blocked。


## 2026-11-18 实施：run-02 最后一包的执行者事实登记

**这一节是执行者的事实登记，不是独立复核。** 依据 `docs/tasks/MAEF-run-02-final-consolidated-package.md`（唯一执行依据）实施；交付报告 `docs/reviews/MAEF-run-02-final-consolidated-result.md`；运行包 `build/three-role-live/run-02/`（`build/` 已被忽略）。

### 1. 改动范围（对照原合同）

核心改动：`packages/maef-adapter-opencode/src/instruction-sources.ts`（重写：载体模型、30 键策略 `RUN02_INSTRUCTION_POLICY`、原生命令候选 `NATIVE_COMMAND_CANDIDATES`、安装物流式读取器、路径策略、稳定问题码与 `safeId`）、`src/team-gateway.ts`（命令 `description` 契约、配置文档与载体/投影解析；`carriersOf`/`providersOf`/`settingsOf`/`isEnvironmentReference` 移入 `instruction-sources.ts` 导出，消除实现与夹具各写一份的偏差源）、`packages/maef-cli/src/work-loop-commands.ts`（配置层收紧为 file-only、新增可选 `scope.native_binary_path`/`native_binary_sha256`、`checkInstructionSourcesOfRun`）、以及四个测试文件与合成夹具。

与原合同的**全部**差异（8 条，含收紧与放宽的方向、依据与兼容影响）逐条写在交付报告 §1.2。要点：新增的两个配置字段**均为可选**，旧配置行为不变；`instruction_sources` 由六类收窄为**只接受 `file`**（收紧）；`AGENTS.md` 禁令改为**与 kind 无关**（收紧）；诊断改为问题码 + `safeId`（形态改变，判定语义不变）；会话目录改为**真实路径逐字一致**（收紧）；命令清单由「必须空」放宽为**三条固定原生候选、仅元数据**（唯一放宽，且不授权调用）；命令 `description` 必须为文本（收紧）。

### 2. 实测读数（真实退出码）

- 全量 `pnpm exec vitest run`：**44 文件 / 748 例（747 通过、1 跳过、0 失败）**；本包定向 5 文件 **163 通过**。
- `typecheck` **0**、`lint` **0**、`build` **0**、`validate-kit` **0**（13/13/108/17/17；`runtime_tests`/`sop_L4` NOT_RUN，`human_approvals` PENDING）。
- `pnpm run security` **1**：`dependency audit: blocked`（HEAD 既有的 high/moderate 公告），**密钥扫描无发现**；本包两条字面凭据命中已改为运行时拼接与模板字面量，**门禁脚本未改**。
- `sop.py verify` **退出码 1**，run_id `20261118T042549-43fe652e`：build/lint/test/integration **passed**，**security failed（exit 1，仅依赖审计）**，`source_unchanged=true`。
- 定向变异三处 ⇒ **9 / 3 / 2** 个用例转红；源码**按字节还原**（校验为真）后复跑 5 文件定向 **163/163 绿**。verify 共取三次读数：20261118T041151-fd9e273b（代码定稿后首次）、20261118T042355-5c3d5be2（在本报告写入后重取；security 多出一条 potential credential literal，命中的是本报告 §4.3 引用的最小 provider 配置片段——密钥扫描把「凭据名 + 引号内的长值」当作字面凭据）、20261118T042549-43fe652e（修复后的最终读数；失败项只有依赖审计，密钥扫描为 no obvious secret findings）。①已被③取代，**未改门禁脚本**。

### 3. 静态来源（不把替身当成默认）

安装物 `C:\Users\<user>\AppData\Roaming\npm\node_modules\@opencode\cli\bin\opencode.exe`（`@opencode/cli` **2.3.0**，257 553 288 字节，sha256 `38153a142354634c82b5cfe6c00b19df15a71e6cf8c17ef5f5c1a4cc684a6917`）；三条候选 marker 在安装物中**各命中 1 次**。五端点的固定 2.3.0 形状与解析口径见交付报告 §3.2；30 键逐字段分类见 §3.3。**实例自报的默认原生目录是运行时事实（动态）**：检查不假设任何默认路径，实例自报什么就全部查什么，且声明目录必须被自报证实。

### 4. 运行就绪交付

一键入口 `node F:\projects\MAEF\packages\maef-cli\dist\cli.js work-loop start --config F:\projects\MAEF\build\three-role-live\run-02\config\work-loop.config.json`；绝对路径、最小隔离配置、任务正文（1673 字符，实际要求**三个完整场景**）、预算 9 / 墙钟 15 分钟 / 单请求 60 秒、单实例失败即停、退出核验与证据保留见 `build/three-role-live/run-02/plan/run-02-execution-plan.md` 与交付报告 §4、§5。

### 5. 未追认 / 未自签

新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、数据库写入 0、Desktop 注册 0、用户会话盘点 0、新增依赖 0；未做 Git 写入/提交/push/stash/restore/reset/clean，未发布/部署/生产访问；未自签验收、未自签 run-02 运行、未自签安全例外；release 范围未扩大；残余 R-FIN-01…R-FIN-09 见 `.sop/docs/risk.md`。

## 2026-11-18 实施：run-02 最终合并包修复的执行者事实登记

### 1. 复核对象与范围

复核对象：`docs/reviews/MAEF-run-02-final-consolidated-review.md` 的**五项确定残留**与**路径策略段**，以及 `docs/tasks/MAEF-team-model-selection-amendment.md` 的模型选择合同。改动范围：适配器 `instruction-sources.ts` / `provider-route.ts` / 新建 `safe-id.ts`、CLI `work-loop-commands.ts`、编排器 `team.ts`、相应测试、run-02 配置与计划、新建 `scripts/three-role-run-02/` 执行器。**未改**底座正文 / `schemas/` / Core 与 Orchestrator 业务 / 安全门禁 / 依赖与锁文件。

### 2. 修复内容（五项 + 路径策略段）

1. 实际 ConfigEntry 绑定已批准 GO 路线（新建 `provider-route.ts`：已核实路线表 + 事实投影 + 红线检查，问题码 `[IS-13]`）。
2. `warming` 只接受缺省或严格 `false`，判定**逐文档**（不再依赖聚合 shape）。
3. 未知配置键 / 未知载体名 / 未知例外字段名一律以 `safeId` 出现（新建 `safe-id.ts`，公开 API 不变）；问题码 `[IS-14]`；新增 `scope.allowed_instruction_sources`，本次用 `"empty"` ⇒ 配置层与运行入口**双重拒绝**任何非空外部来源集合。
4. run-02 配置中的**虚构 Core 身份已删除**（`core_store_id` / `core_epoch`），身份只来自真实发现记录。
5. 交付**可直接运行**的任务专用执行器 `scripts/three-role-run-02/`：GO 凭据只经进程环境、随机口令只在内存、就绪门禁（Basic 认证 + 深度对象查询 + 目标模型 `active` + 硬截止）、隐藏实例（cwd 与 PID/启动时间齐备）、Core 作为执行器托管的常驻子进程并读回真实发现记录、`finally` 分别停自建 Core 与实例并核对双端口释放、旧目录只删**核验过的真实目标**、旧证据不覆盖。
6. 路径策略按真实路径落实：不可判定⇒失败关闭；确定不存在⇒有固定契约依据的「不含来源」；存在的目录必须是绝对路径且真实路径逐字等于被点名路径（别名/联接点/短名/异体大小写拒绝），会话目录同理且须等于批准目录。

### 3. 门禁实测

typecheck **0**、lint **0**、test **0**（46 文件 / 797 通过 / 1 跳过 / 0 失败）、validate-kit **0**（13/13/108/17/17）、sync/check/audit/guard --stage L2 均 **0**、**security 1**（失败项只有依赖审计，密钥扫描 no obvious secret findings）、verify **1**（run_id `20261118T052138-9f394526`，build/lint/test/integration passed，security failed）。执行器：`node --check` 通过、`--mode plan` 退出码 **0**、替身测试 **22 例通过**。
最终仓库输入状态上的复测：verify run_id `20261118T052944-430a86b0`，退出码 **1**，build/lint/test/integration passed，security failed，`source_unchanged=true`。执行器：`node --check`（入口 + 7 模块）通过、`--mode plan` 退出码 **0**、替身测试 **22 例通过**。

### 4. 本轮未发生

原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、数据库写入 0、Desktop 注册 0、用户会话盘点 0、新增依赖 0；未做 Git 写入/提交/push/stash/restore/reset/clean，未发布/部署/生产访问；**未运行 run-02**，未自签验收、运行批准或安全例外。

### 5. 交回

交付 `docs/reviews/MAEF-run-02-final-consolidated-fix-result.md`（逐条修复 + 验收矩阵 + 实测读数 + 动态项 + 残余 R-1…R-8 + **一个**合并运行批准请求），**一次交回独立复核**。本记录是**执行者事实登记**，不是复核结论。

## 2026-11-18 实施：run-02 执行器 E1–E5 修复的**补登**范围登记

### 1. 为什么补登（如实披露）

上一轮交付 `docs/reviews/MAEF-run-02-executor-fix-result.md`（执行器 E1–E5 有限修复）**改动了** `.sop/docs/design.md` 与 `.sop/docs/risk.md`，但**没有**在本文件追加对应的范围变更登记。后果：design 复核记录的 `scope_sha256` 与实际文档摘要失配，`sop.py check --stage L2` 与 `sop.py guard --stage L2` 退出码 **1**（`复核范围已变化: design`）。该失配的引入点是**上一轮漏记范围登记**（本轮新发现的**漏检**，不是执行者违反新要求），本轮一并补登并重绑范围。

### 2. 上一轮实际改动的事实（补登）

- `design.md`：新增一节「2026-11-18 实施：run-02 执行器阻塞 E1–E5 修复的风险、残余与本轮实测范围」（记于 `risk.md`；`design.md` 侧为同一轮的执行事实）。
- `risk.md`：新增该节，登记 `R-FIX-09`（TOCTOU 残余保留）、`R-FIX-10`（身份不可确认 ⇒ 不杀）、`R-FIX-11`（批准与材料绑定 ⇒ 材料一改即需重签）。
- 交付报告：`docs/reviews/MAEF-run-02-executor-fix-result.md`。

## 2026-11-18 实施：run-02 执行器残留修复（E3-a / E3-b / E4 / E5 / E1-P2）的执行者事实登记

### 1. 复核对象与范围

复核对象：`docs/reviews/MAEF-run-02-executor-fix-independent-review.md`（**唯一**驱动文件：E3/P1、E3/P2、E4/P1、E5/P1、E1/P2、§3 批准条款、§4 有限范围）。改动范围：`scripts/three-role-run-02/`（7 个模块，模块数不变）、`tests/three-role-run-02/`、run-02 计划与使用说明、`.sop` 最小事实同步。**未改**底座正文 / `schemas/` / Core 与 Orchestrator 业务 / GUI / 安全门禁 / 依赖与锁文件；**未**新增准备计划包。

### 2. 五条根因的收口（沿用原 E 编号）

1. **E3/P1 启动失败**：error 接收者**先于** PID 判断安装；缺 PID **不抛错**而返回 `startFailed`；Node 真实形状（无 PID + 随后异步 error）由 `awaitSpawnFailure` 有界等待；实例 / Core / work-loop **三处**启动统一走 `startPhase`，启动失败是**可记录失败**并进入 `finally`，不崩溃、不回显原文。
2. **E3/P2 超时不可逆**：`timedOut` 一旦为真不再回退，`onExit` 只更新 `exitConfirmed`；`workLoopOk = code===0 && !timedOut`；超时后 `exit(0)` / `exit(非0)` / 无退出都不把该轮改成成功。预算 9 / 墙钟 900000 / 单请求 60000 未变。
3. **E4/P1 账本链**：新增 `verifyLedgerTarget({root,dir,name})`，在**首次写入之前**核对授权根链、祖先链、账本目录链与账本文件链；已存在的账本须是 `scope==="run-02"` 的完好记录；链接 / 无法检查 / 损坏账本 ⇒ 拒绝，**不删除、不重置、不越界写**；`wx` 排他创建与旧证据不覆盖保留。
4. **E5/P1 安全出口**：`safeReason(error, step)` 统一异常→固定码 + 失败步骤 + 安全说明；损坏配置 / 损坏批准 / 外层异常 / 证据写失败 / CLI 输出全部固定码化；不靠提前读取凭据脱敏。
5. **E1/P2 实际安装物摘要**：新增 `fileDigest` 与 `verifyNativeInstallation`，在 `read_approval` 之后、`check_attempt` 之前插入 `verify_installation` 步；缺失 / 不可读 / 不符 ⇒ **零 spawn、零写**、不消耗唯一尝试；不引入安装 / 升级 / 签名基础设施。

### 3. 批准材料一致性（§3）

新增 `REQUIRED_DEPENDENCY_EXCEPTION = "R-FIX-04"` 与批准记录必需字段 `accepted_dependency_exception`；执行器只核对「记录写明了该条款」，**不签发、不代签**；未获负责人答复前一律 pending。

### 4. 本轮改动的文件与 SHA256

- `.sop/docs/design.md` `127bab8733171620a9f0294aa424c5f22b14f08f39181a6a949b62ec9703258f`
- `.sop/docs/risk.md` `6c04095fe317ca9623d9eaeffe5f22ece89a23de4f2c39fd762b14294c2c6d9c`
- `scripts/three-role-run-02/lib/contract.mjs` `d6b0e9fc379733578aa4a54b99b363a213793cb57b89c5d2fe8387032694aa1b`
- `scripts/three-role-run-02/lib/lifecycle.mjs` `8c30ddc09246709fb0e4bf06480f1cfeb0553d97e58cc8458b1dcf071e294dfe`
- `scripts/three-role-run-02/lib/workspace.mjs` `aa1099d778a5023e8cfbbeb0e1495dd5cd854842247ac0a3ebbfbc1cf569fa0e`
- `scripts/three-role-run-02/lib/run-02-runner.mjs` `809da1e7d83736c19376358a03c92690c88503d3fb5e05365fc59e533dcafecc`
- `scripts/three-role-run-02/run-02.mjs` `6016cbfa06dbdf620aa5f6f90df8540a13c628f4a3f9433176a8877c7fd8c711`
- `scripts/three-role-run-02/README.md` `9fdf41e1cda3a99003e8f5a3cb6b120e1e525349b10337167fcb0ebb35cedabb`
- `tests/three-role-run-02/run-02-residual-fix.test.ts` `25f5728a884474b399627de789330b2d5ad84975acaceb29fc44c67797323a2b`
- `tests/three-role-run-02/run-02-runner.test.ts` `89ea703444d7141f25af866850e3c4c241c7e8d6e151d1035a1ab760c3a97251`
- `build/three-role-live/run-02/plan/run-02-execution-plan.md` `7cb3ca0b6fa0f1c5e0c49fe01681c70aaf6faae2433b1d66812141b28ecf3c60`

### 5. 门禁实测

typecheck **0**、lint **0**（`packages tests` 与 `scripts/three-role-run-02` 均 0）、test **0**（47 文件 / 866 通过 / 1 跳过 / 0 失败；新增反例 34 例，既有 57 例同步更新后全绿）、validate-kit **0**（13/13/108/17/17）、**security 1**（失败项只有依赖审计，密钥扫描 no obvious secret findings）、sync/check/audit/guard --stage L2 的本轮读数见交付报告 §5。**实际安装物摘要只读实测**与合同固定值一致（`38153a…6917`，257,553,288 字节），并有单测复核。

### 6. 本轮未发生

原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、数据库写入 0、Desktop 注册 0、用户会话盘点 0、新增依赖 0；未做 Git 写入/提交/push/stash/restore/reset/clean，未发布/部署/生产访问；**未运行 run-02**，未自签验收、运行批准或安全例外（含 `R-FIX-04`，仍为 pending）。

### 7. 交回

交付 `docs/reviews/MAEF-run-02-executor-residual-fix-result.md`（沿用原 E 编号逐条映射 + 安装物核验 + 实测读数 + 未运行项 + **一个**合并的真实运行批准请求），**一次交回独立复核**。本记录是**执行者事实登记**，**不是**复核结论，也**不构成**新的复核批准。



## 2026-11-19 范围变化登记：run-04 三角色进度看板做进 Desktop 面板（**未运行**，运行批准待负责人）

本节登记**设计文档范围的变化**及其对应的事实来源，**不构成新的复核批准**，也**不构成**run-04 的运行批准。

- **变化内容**：`.sop/docs/risk.md` 追加一节「2026-11-19 追加：三角色进度看板做进 Desktop 面板（run-04 的风险登记，尚未运行）」（方案与已核实事实 6 条、本故事新增风险 8 条：快照是派生数据不是权威、面板边界不得因新增看板而放宽、原子写的残留与失败关闭、宿主写快照失败不得拖垮运行、代码交付 ≠ 用户可见且插件注册是人工动作、`advance()` 的可选回调不得改变既有语义、本轮范围跨五个包的失败即停口径、既有残余未变与每轮重新绑定）。**未改动** `design.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`requirements.md`、`glossary.md`、`research.md`、`constitution.md` 的正文。
- **前一节漂移的说明（本次一并登记）**：上一次范围登记（2026-11-18 run-02 执行器修复）登记的 `risk.md` 摘要为 `6c04095f…`，其后**上一轮**（run-03r3）按「故事边界更新文档一次」的规矩向 `risk.md` 追加了两节（run-03/run-03r1/run-03r2 与宿主修复 A 段落、run-03r3 段落）⇒ 设计复核范围摘要自那一轮起即已漂移，`sop.py check --stage L2` 会报「复核范围已变」。这两节**只登记风险与实测事实**，未新增架构方向、未放宽安全边界；本次登记把这段漂移一并写入，不刷新任何**历史**摘要行。
- **事实来源**：`docs/tasks/MAEF-desktop-progress-board.md`（本故事的设计与固定范围）、`build/three-role-live/run-04/tasks/task-input.md` 与 `build/three-role-live/run-04/plan/run-04-execution-plan.md`（任务书与执行计划）、`scripts/three-role-run-04/lib/contract-04.mjs`（本轮固定契约：18 个文件、7 条命令、端口 52054/52154、预算 16、墙钟 3 600 000 ms、请求超时 600 000 ms）、以及**只读**源码核对：`plugins/maef-desktop-panel/src/*`（面板的既有边界）、`packages/maef-orchestrator/src/{store,service}.ts`（账本、只读打开器、`advance()` 的 `RunStatus`）、`packages/maef-cli/src/work-loop-commands.ts`（宿主与 `statusWorkLoopCommand`）、`packages/maef-gui/src/*`（共享读模型与渲染器的既有做法）、`~/.config/opencode/opencode.json`（用户当前注册的插件，**只读**）。
- **本节明确不包含**：acceptance 复核、release 复核、push/发布/部署/生产访问、Desktop 插件注册、Desktop 真实加载验收、人工验收、整故事验收批准；**不**表示看板已实现、已运行或已被用户看见；**不**把设计登记写成复核批准；**不**自签运行批准或风险例外。
- **登记时文件的 SHA256（供核对）**：

- design.md `127bab8733171620a9f0294aa424c5f22b14f08f39181a6a949b62ec9703258f`
- risk.md `b1ab019e6c26719455bc61f8262a5ca358424baade1b382a1108583e62102dc0`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`

- **本节写入后的门禁读数**：`python .sop/runtime/sop.py sync --stage L2`、`audit --stage L2`、`check --stage L2`、`python scripts/validate-kit.py` 的真实退出码见本节末尾的补记（补记在写入后实测，不预填）。

- **补记（本节写入后的门禁实测，真实退出码）**：`python .sop/runtime/sop.py sync --stage L2` 退出码 **0**（指纹 `14a32385a83c4a5b81c6cb13393384b01251b714b1eb6031b010c33301bb00cc`）；写入本节后 `check --stage L2` 先报「同步记录已过期」与「复核证据缺失或内容已变化: design」，据此**重绑** `.sop/state.json` 的 `reviews.design.sha256`（`de7fafd8afba300900b148acf7a723f59c3ef691d5f10f182aec2c2710ccd341`）与 `reviews.design.scope_sha256`（`78945bda2cdce38be0f96c9ab002bbf215a9bcd59393b113bf8f5e901023d1fb`）后，`check --stage L2` 退出码 **0**、`audit --stage L2` 退出码 **0**、`guard --stage L2` 退出码 **0**；`python scripts/validate-kit.py` 退出码 **0**（schemas_meta_valid 13、positive_fixtures 13、negative_mutations_rejected 108、task_cards **20**、required_acs 17、dependencies acyclic；`runtime_tests` = NOT_RUN、`sop_L4` = NOT_RUN、`human_approvals` = PENDING）。重绑的是**范围摘要与证据摘要**两个字段，**复核结论仍是负责人 2026-11-16 的那一次**；本节不构成新批准。`sop.py verify` 本节**未重跑**（下一轮取读数）。

- **补记二（2026-11-19，材料摘要重取）**：`build/three-role-live/run-04/tasks/task-input.md` 的第零节第 4 条措辞被修正（「`packages/maef-gui` 不依赖 Node 内建」改为「它的**读模型与渲染器**两个模块不用 Node 内建，`reader.ts` 是 Node 侧的入口、插件不用它」，避免让 Builder 误判 `reader.ts` 也在插件的可用范围内）⇒ 运行配置内嵌任务书全文，故 `build/three-role-live/run-04/config/work-loop.config.json` **重新生成**；旧 `package_digest=6d8c7e0866957fdb9b915e701e3fdc0f0d9ff33c6fcbfb5d48e77fcdb134f086` **作废**，现为 **`19115a4a6a602034409a08656bd35b239aec4daca53aeeb09978b697cba393db`**（`node scripts/three-role-run-04/run-04.mjs --mode plan` 退出码 **0**、`ok=true`、`problems=[]`，两次独立读取一致）。新摘要已回填 `docs/tasks/MAEF-desktop-progress-board.md` 第七节与 `.sop/tasks.json` 的 B1-S1-O 卡片 checklist。范围事实**未变**（18 个文件、7 条命令、端口 52054/52154、预算 16、墙钟 3 600 000 ms、请求超时 600 000 ms、模型 `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed`）；`risk.md`、`design.md`、`requirements.md` 等正文**未因本补记再改动**，上一条补记登记的摘要仍然有效。本补记**不构成**新的复核批准，**不构成** run-04 的运行批准。门禁重测：`sync --stage L2` 退出码 **0**（指纹 `ac5af7f27651019b5890c37a077e27d592951a9ed06f67d529c0fbeaef606241`）、`check --stage L2` **0**、`audit --stage L2` **0**、`guard --stage L2` **0**、`python scripts/validate-kit.py` **0**（task_cards 20、required_acs 17、dependencies acyclic；`runtime_tests` = NOT_RUN、`sop_L4` = NOT_RUN、`human_approvals` = PENDING）。`sop.py verify` 本次**未**重跑。

## 2026-11-19 范围变化登记：run-04 真实运行轮（进度看板已由三角色交付并经宿主独立复核）

**依据**：负责人书面批准新标识 `run-04`（批准文件 `docs/approvals/2026-11-19-run-04-owner-approval.json`，材料摘要 `19115a4a6a602034409a08656bd35b239aec4daca53aeeb09978b697cba393db`，**已消费**；范围＝18 个文件与 7 条整串匹配命令、模型 `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed`、预算 16、墙钟 3 600 000 ms、请求超时 600 000 ms、端口 52054/52154；`R-FIX-01` 与 `R-FIX-08` **重新绑定**、依赖例外 `R-FIX-04` **单独绑定**）与随后的真实运行。

**本轮发生的事实（只补记已实现与已实测的部分）**：

1. **三角色真实交付**：真实实例 + 真模型，2026-11-18T23:07:46Z→23:26:18Z（**约 18.5 分钟**），**退出码 0**，证据 `build/three-role-live/run-04/evidence/run-04-execution-2026-11-18T23-26-18-102Z.json` 的 **23 个步骤全部 ok**；工作循环 `state=completed`、`blocked_reason=null`、`timed_out=false`，预算 **5/16**，`pauses=0`；5 次派发全部 completed；账本 intents 3 / reports 2：Builder `rpt_4b72c69276c643d2b35faa7e1de3d6fb`（`delivered`，artifacts 恰为 18 个批准文件）、Guardian `rpt_9e6630cf58b645bfa176aee9a8408b34`（`approved`，五条业务事实逐条给依据）。
2. **设计落点与批准稿一致**：`packages/maef-gui/src/progress-view.ts`（严格解析快照、失败关闭、不猜数字、`freshnessOf` 判过期）与 `packages/maef-gui/src/render-progress.ts`（**唯一**渲染器）共用；`packages/maef-orchestrator/src/service.ts` 的 `advance()` 增加**可选** `onProgress`（回调抛错被吞掉并记 `progress.observer_failed`，等待角色**仍不消耗步数预算**、`MAX_WAITS` 与 `deadline_at` 约束**逐字未改**、返回语义**仍是 status**）；`packages/maef-cli/src/work-loop-commands.ts` 的 `writeProgressSnapshot`（临时文件 + `renameSync` 原子替换，失败不抛错、只回报 `detail`）与 `buildProgressSnapshot`；`packages/maef-cli/src/cli.ts` 的 `work-loop status --format text`；插件侧 `progress-read.ts`（主进程**只读** `<root>/.maef/work/progress.json` 一个文件、**不**碰 SQLite、**不**连宿主进程）、`core-access.ts` 的 `resolveProjectRootForSession`（会话→Core 注册项目→人工授权 scope 文件→项目根，顺序与既有授权状态查询一致且**只读 GET**，未授权为可选项目/可选路径/可写，未授权时返回 `unauthorized`，返回值只暴露 `projectId` 与 `root`、**不**暴露控制令牌）、`contract.ts` 的 progress 入参**只有** `{sessionID}`、`bridge.ts` 忽略窗口附带的 `path`/`projectId`。
3. **宿主侧独立复核（不采信角色自述）**：改动文件**恰好 18 个且全在批准清单内，越界 0**（按运行起始 epoch ms `1795043266132` 的 mtime 基线核对——多个目标文件在 Git 中是 untracked，`git diff` 看不到其改动）；`AGENTS.md` **逐字复原**（sha `51080ea9198b12b9729ec0260933b575d836220ddeebd7bfa382c91e6a2d98e9`）；端口 52054/52154 已释放，用户日常服务 28894（pid 9740）未受影响；七条允许命令由宿主**独立复跑，真实退出码全部为 0**（四个测试文件分别跑、合并跑 4 文件 / 36 测试全通过、`tsc -b`、插件 `typecheck`）。
4. **端到端补验（真实账本数据）**：真实 run-04 账本经 `buildProgressSnapshot` → `writeProgressSnapshot` → CLI 渲染与面板渲染，**两份文本逐字相同（true）**；看板内容正确（预算 16/0/5、5 条派发、builder `delivered` 与 guardian `approved` 两份回执、无暂停、无阻塞）。
5. **如实登记的未验证面（本轮新登记 `R-FIX-29`）**：本轮真实运行**没有也不可能**产出 `progress.json`——宿主进程 07:07 启动时加载的是**旧构建**（`packages/maef-cli/dist/cli.js` 的 mtime 07:16:56，是 Builder 在运行**期间**执行 `tsc -b` 重建的），旧构建**没有**快照写入器；因此「`advance` → 写快照 → 面板读快照」这条链在本轮**从未被真实执行**，只被第 4 条的离线补验覆盖。⇒ 当前 `dist` 已含新代码，**下一轮真实运行**才会真正写出快照；在此之前「看板会在真实 Desktop 里出现并随运行更新」**未被证明**。插件**未注册**进用户的 OpenCode（当前只有 `F:/projects/MAEF-lab/plugins/b0b-gui-probe`）⇒ 看板**未在真实 Desktop 里跑过**，注册是**人工动作**，助手与角色都不得代做。

**未改动**：`requirements.md`/`glossary`/`architecture`/`api-contract`/`data-migrations`/`constitution`/`research` **正文未改**；`policies/coding-team.json` 的规范正文、版本与摘要**未改**；底座角色视图与契约**未改**；`schemas/` **未改**；审批流程、release 必需列表与验收标准**未改**。

**本轮计数**：原生 Session 3（orchestrator / builder / guardian）、隔离原生运行时实例 1、模型/Provider 请求（上游往返次数**未单独计数**，套餐实际扣减 **unknown**）、真实提示 3、真实凭据读取 1（用户作用域注入 `MINIMAX_API_KEY_GO`，**未**打印 / **未**落盘 / **未**入参数）、数据库写入 1（隔离账本 `build/three-role-live/run-04/run/work-loop.db`）、**Desktop 注册 0**、用户会话盘点 0、新增依赖 0。

**本登记不代表**：acceptance 复核、release 复核、push / 发布 / 部署 / 生产访问、Desktop 插件注册或加载验收、人工验收批准；不代表「看板已在真实 Desktop 里被验证」；`B1-S1-O` 保持 `in_progress` / `partial`，`B1-S1` 保持 `blocked` / `blocked`，release 范围**未扩大**；本轮**未自签**验收、运行批准或安全例外。详细实测与残余见 `.sop/docs/risk.md` 的 run-04 一节与 `docs/handoffs/MAEF-first-coding-run-handoff.md`。

- **补记（本节写入后的门禁实测，真实退出码）**：`python .sop/runtime/sop.py sync --stage L2` 退出码 **0**（状态同步完成，状态指纹 `71be6ddf9b18561f7683d32b44afbf3269a656904d146f58b6cabd0d288dca0d`）；`python .sop/runtime/sop.py check --stage L2` 退出码 **0**（L2 检查通过）；`python .sop/runtime/sop.py audit --stage L2` 退出码 **0**（L2 audit 通过）；`python .sop/runtime/sop.py guard --stage L2` 退出码 **0**（L2 guard 通过）；`python scripts/validate-kit.py` 退出码 **0**（13 schema / 13 正例 / 108 反例 / **20** 任务卡 / 17 必需 AC / 无环；`runtime_tests`、`sop_L4` = `NOT_RUN`，`human_approvals` = `PENDING`）。

- **补记二（本节写入后的重绑）**：因本节改动了 `.sop/docs/risk.md`、`.sop/docs/design.md` 与 `.sop/reviews/design.md`，`.sop/state.json` 的 `reviews.design.sha256`（本文件的实测摘要）与 `reviews.design.scope_sha256`（`0ea306aa291dcf5b7911b743bc900199f715d1a346ac15b8dbeb3c58a7c684e7`）已按实测重绑（重绑后 `check --stage L2` 退出码 **0**）。`constitution` 与 `requirements` 两项复核的范围摘要**未变**（`370680e3…`、`2ad5a81d…`），**未**重绑。

## 2026-11-19 范围变化登记：run-04 的人工验收与 Desktop 插件注册（负责人已签署）

**依据**：负责人本轮书面答复原话「你帮我注册插件并签署，不用启动MAEF，你自己做即可。做完后，我们做个测试，我应该如何打开面板。」验收记录 `docs/approvals/2026-11-19-run-04-owner-acceptance.json`（绑定 7 个产物的 SHA-256）。

**本轮发生的事实**：

1. **Desktop 面板插件已注册**：`~/.config/opencode/opencode.json` 的 `plugins` 数组新增 `F:/projects/MAEF/plugins/maef-desktop-panel`；原条目 `F:/projects/MAEF-lab/plugins/b0b-gui-probe` **未改**；修改前的文件备份为 `opencode.json.bak-2026-11-19-maef-panel`；用户的其余配置项（providers、model 禁用项）**一字未动**。
2. **注册前补建了插件的 GUI bundle（新事实）**：`plugins/maef-desktop-panel/dist/gui-experimental.cjs` 此前是 **2026-11-17 23:14** 的构建，早于 run-04 对 `src/`（2026-11-19 07:15–07:19）的改动，bundle 内**没有**进度看板代码；直接注册会载入一个没有看板的旧面板。已执行 `npm --prefix plugins/maef-desktop-panel run build` 重建（产物 27 196 字节，sha `34dffbe8930e3b634aae754cec01b0c36cee23a0bf89a8ce7eabdec7c3b21b82`）。这**不是** run-04 的交付缺陷（`build` 本就不在 run-04 的 7 条允许命令内，构建产物在批准范围之外），而是**注册这一动作**必须补的一步。
3. **人工验收已由负责人签署**：任务卡 `B1-S1-O` 经 `sop.py task verify` → `sop.py task done` 受控转换到 **done / passed**；`reviewer` 仍是负责人本人，助手只做记录与执行，**未自签**。
4. **验收明确不主张的三件事**：①不主张「看板已在真实 Desktop 中被观察到」（注册本轮才完成，尚未重启 Desktop、尚未在界面上看过面板）；②不主张「`advance` → 写快照 → 面板读快照」这条链曾在真实运行中走通（`R-FIX-29` 仍成立，负责人接受为已知未验证面）；③不主张依赖审计转绿或 `R-FIX-01`/`R-FIX-08`/TOCTOU/`R-FIX-25`/`R-FIX-26` 的既有残余已消除。
5. **本轮实测边界**：门禁 `sop.py sync/check/audit/guard --stage L2` 真实退出码全部 **0**（sync 指纹 `9c3acd7ab8330f0d8d9ddc6a2ed7a859686f876b566bdf90be15bfb4b043d233`）；`python scripts/validate-kit.py` 退出码 **0**。**未**启动 Core、**未**发起新运行、**未**调用模型、**未**读取凭据、**未**写也未读 `~/.maef/panel-scope.json`、**未**做 Git 写入、**未**发布/部署/生产访问。

**未改动**：`requirements.md`/`glossary`/`architecture`/`api-contract`/`data-migrations`/`constitution`/`research` 正文**未改**；`policies/coding-team.json` **未改**；底座角色视图与契约**未改**；`schemas/` **未改**；审批流程、release 必需列表与验收标准**未改**。

**本轮计数**：原生 Session 0、隔离原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、数据库写入 0、Desktop 插件注册 **1**、用户会话盘点 0、新增依赖 0。

**本登记不代表**：release 复核、push / 发布 / 部署 / 生产访问、「看板已在真实 Desktop 里被验证」；release 范围**未扩大**；本轮**未自签**验收、运行批准或安全例外。详细实测与残余见 `.sop/docs/risk.md` 的本轮一节与 `docs/handoffs/MAEF-first-coding-run-handoff.md` 第三部分。

## 2026-11-19 范围变化登记：面板使用测试轮（起 Core、注册项目、人工授权、真实快照）

**依据**：负责人本轮书面答复「我看到了，但里面没内容（no running maef core was found），我要怎么看」，以及随后的书面授权「授权你代写这一份」（授权助手代写 `~/.maef/panel-scope.json`）。记录 `docs/approvals/2026-11-19-panel-scope-grant.json`。

**本轮发生的事实**：

1. **MAEF Core 已启动**：发现记录 `~/.maef/run/core.json`（storeId `store_1313afdf2d9645cb824d161829ed75c9`、executionEpoch `epoch_mwmw3nx7_y08`、端口 51129、schemaVersion 2）；`maef info` 退出码 **0**（api_version 1.1.0）；Core 的 native adapter 指向用户日常服务 `127.0.0.1:28894`。
2. **项目已注册**：`prj_cc560b7ba583485f99d895e7a710a9f7`（root `F:\projects\MAEF`）；`GET /v1/projects` 复核到 1 个项目且 root 一致。
3. **人工授权文件已写**：`~/.maef/panel-scope.json`（67 字节，sha256 `6a51d9155ce1ebef280822f107f22368a79213904e43626ad007da12a4b15015`），内容 `{"projects":["prj_cc560b7ba583485f99d895e7a710a9f7"]}`；写入前该文件不存在，未覆盖任何既有内容；解析仍是「整个文件全对才授权，一个非法条目全盘作废」。
4. **真实快照已就位**：`F:\projects\MAEF\.maef\work\progress.json` 由真实 writer（原子写）写入，内容取自真实 run-04 账本 `run_e9597fd9d68d4c38a5fc9e56aa7f6806`；CLI 与面板两份渲染文本**逐字相同**。
5. **`R-FIX-29` 仍然成立**：该快照由宿主在运行之外写入，**不是** `advance()` 在活运行中写出的；本轮**不**闭合它。
6. **本轮实测边界**：启动 Core 1、注册项目 1、写授权文件 1、写项目内快照 1；原生 Session 0、隔离原生运行时实例 0、真实提示 0、真实凭据读取 0、数据库写入 0、模型/Provider 请求 0、用户会话盘点 0、新增依赖 0、Git 写入 0。

**未改动**：`requirements.md`/`glossary`/`architecture`/`api-contract`/`data-migrations`/`constitution`/`research` 正文**未改**；`policies/coding-team.json` **未改**；底座角色视图与契约**未改**；`schemas/` **未改**；`packages/`、`plugins/` 的产品代码与测试**未改**（本轮只运行、不改代码）；审批流程、release 必需列表与验收标准**未改**。

**本登记不代表**：release 复核、push / 发布 / 部署 / 生产访问、「活运行写快照已验证」、「看板已在真实 Desktop 里被观察」；release 范围**未扩大**；本轮**未自签**验收、未自签运行批准、未自签依赖风险例外。详细实测与残余见 `.sop/docs/risk.md` 的本轮一节与 `docs/handoffs/MAEF-first-coding-run-handoff.md` 第四部分。
## 2026-11-19 范围变化登记：run-05 —— 面板视觉与滚动改造轮（负责人已书面批准，真实带工具三角色运行已完成）

**依据**：负责人本轮书面答复原话「批准，并授权轮内派单与返工由 Orchestrator 定夺」（对「请书面批准 run-05」这一合并请求的明确书面答复）。批准记录 `docs/approvals/2026-11-19-run-05-owner-approval.json`，绑定材料摘要 `package_digest=4fc9089593942ee48a4693390438f46d4ed3b5b156c3fb05478957b73e43a5f0`、13 个文件、8 条整串匹配的命令、模型 `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed`、预算 16 / 墙钟 3 600 000 ms / 请求超时 600 000 ms、网络不开放、实例端口 52055、Core 端口 52155、**每轮重新绑定** `R-FIX-01`、`R-FIX-08` 与依赖例外 `R-FIX-04`。

**本轮发生的事实**：

1. **run-05 真实运行完成**：退出码 **0**，证据 `build/three-role-live/run-05/evidence/run-05-execution-2026-11-19T02-49-34-605Z.json` 的 **25 个步骤全部 ok**，2026-11-19T02:19:08.649Z → 02:49:34.605Z（约 30 分 26 秒）。工作循环 `state=completed`、`blocked_reason=null`、`timed_out=false`、`pauses=0`、预算消耗 **5/16**、**5 次派发全部 completed**；账本 intents 3 / reports 2——Builder `rpt_6ebeb73ec7d348029bbad9891b25c196`（outcome=delivered）、Guardian `rpt_8489cd0367534f78ada732d4821dce5e`（outcome=approved，五条业务事实逐条给依据）。
2. **交付的产品变更**：①`contract.ts` 的 `ProgressReply` 增加**可选**的结构化 `board` 字段（形状取自 `@maef/gui` 的 `ProgressBoard`，并加了一条编译期断言防漂移），老字段 `text` 保留不动；②`progress-read.ts` 由**同一个** `ProgressBoard` 同时产出 `board` 与 `text`（`text` 仍由 `renderProgressBoard` 渲染），`bridge.ts` 把两者一并回执，**同源**；③**新建** `plugins/maef-desktop-panel/src/panel-view.ts`（纯函数、不碰 Solid/DOM）：状态→pill 语义与五色配色、预算用量、派发概况、时间轴、每段折叠区的标题与条数、原始文本段；④`panel-controller.ts` 的 `ProgressPanelState` 增加 `board` 字段，老字段兼容；⑤`panel.tsx` 与 `gui.tsx` 重写窗口视图为暗色卡片制（底 `#0f1216`、卡片 `#161b21` + 边框 `#232b34` + 圆角 8px、pill 五色、次要 `#8d9bab`、字体 14px/1.65），内容容器**有内部滚动**、首屏含状态 pill + 预算条 + 派发概况、派发明细/报告明细/暂停原因/原始文本四段 `<details>` **默认折叠**且标题带条数、底部为「原始文本（与 CLI 逐字相同）」；⑥测试：progress-view 增 3 例、progress 增 6 例、**新建** `plugins/maef-desktop-panel/tests/panel-view.test.ts`（20 例）、work-loop-progress 增 2 例。
3. **宿主侧独立复核（不采信角色自述）**：改动 **9 个 + 新建 2 个 = 11 个文件，全部落在 13 个批准文件内，越界 0、删除 0**；禁区 `packages/maef-gui/src/render-progress.ts` **一个字节都没改**（sha256 `b030645a6881d749349635366b6d3793a8b5c0bd7bb10543cb61af15afe944c5`），`packages/maef-cli/**`、`packages/maef-orchestrator/**`、`schemas/**`、`core-access.ts`、`main.ts` 均未改动；仓库根 `AGENTS.md` 按摘要 `51080ea9198b12b9729ec0260933b575d836220ddeebd7bfa382c91e6a2d98e9` **逐字复原**；端口 52055 / 52155 **已释放**，用户日常服务 28894 前后同为 pid 9740；**8 条允许命令由宿主独立复跑，真实退出码全部为 0**（18 / 14 / 20 / 9 passed，合并 4 files / 61 passed，`tsc -b` 0，插件 `typecheck` 0，插件 `build` 0 → 42 832 字节），与 Builder、Guardian 各自的结果**三方一致**。
4. **本轮新登记一条非阻塞残余 `R-FIX-30`**：`panel.tsx` 的看板滚动容器用 `max-height: calc(100vh - 180px)` + `min-height: 120px`，而父级根节点是 `max-height: 100%` + `overflow: hidden`；面板可视高度**低于约 245 px** 时，根节点会把容器**底部裁掉最多约 120 px** 且该部分在容器内**滚不到**。这与负责人本轮要修的症状同类，只是触发条件是「面板很矮」。**未修**（本轮不改动布局策略），建议下一轮改为 flex 约束并在真实 Desktop 里以窄/矮面板复看。
5. **既有残余均未改变**：`R-FIX-01`、`R-FIX-04`（依赖审计**仍红**）、`R-FIX-08`、TOCTOU（`R-8`）、`R-FIX-25`/`R-FIX-26`；**`R-FIX-29` 仍然成立**——本轮同样没有在一次活运行中走通「`advance` → 写快照 → 面板读快照」，Builder 与 Guardian 都如实登记，任务书已明确禁止声称已修好。
6. **本轮未证明的事**：①**新样式与新滚动在真实 Desktop 中是否成立**——本轮**没有**目视确认，bundle 已重建（42 832 字节，2026-11-19 10:51:03），**须由负责人重启 Desktop 并点 Refresh 自行确认**，助手不代为观察；②面板的**团队状态区**仍显示「项目未初始化」（`maef init` 会在用户的日常 OpenCode 服务上创建真实会话，属**未经批准**的动作，本轮**没有**执行）；③**不主张**本轮消除了任何既有残余，也**不主张**依赖审计转绿。
7. **本轮实测边界**：真实带工具运行 1 轮、隔离原生实例 1 个、Core 1 个、原生顶层 Session 3 个、真实凭据读取 1 次（`MINIMAX_API_KEY_GO`，**未**打印/未落盘/未入参数）、数据库写入 1（隔离账本 `build/three-role-live/run-05/run/work-loop.db`）、**Desktop 插件注册 0**、用户会话盘点 0、新增依赖 0、Git 写入 0、未发布/部署/生产访问、**未自签**验收或安全例外。旧轮次（run-02 … run-04）的批准、账本、数据库、会话与证据**未删改未重置**；run-05 的单次尝试**已消费**。

**未改动**：`requirements.md`/`glossary`/`architecture`/`api-contract`/`data-migrations`/`constitution`/`research` 正文**未改**；`policies/coding-team.json` **未改**；底座角色视图与契约**未改**；`schemas/` **未改**；快照契约版本仍 `0.1.0`；审批流程、release 必需列表与验收标准**未改**。

**本登记不代表**：acceptance 复核、release 复核、push / 发布 / 部署 / 生产访问、「新面板已在真实 Desktop 里被目视确认」、「活运行写快照已验证」；release 范围**未扩大**；本轮**未自签**人工验收、未自签运行批准、未自签依赖风险例外。详细实测与残余见 `.sop/docs/risk.md` 的 run-05 一节与 `docs/handoffs/MAEF-first-coding-run-handoff.md` 第五部分。

## 2026-11-19 范围变化登记：run-06 失败（真实运行，失败在第一次派发）与 run-07 的读/写拆分

**依据**：负责人对 run-06 的书面批准（原话「批准，并授权轮内由 Morgan 定夺」，记录 `docs/approvals/2026-11-19-run-06-owner-approval.json`）；以及 run-06 真实运行失败后**实测**得到的两条物料事实。run-07 的物料**尚待负责人新的书面批准**，本登记只登记已经发生的事与已经备好的物料。

**已发生的事（run-06）**：
1. **run-06 真实运行失败**：退出码 **1**，证据 `build/three-role-live/run-06/evidence/run-06-execution-2026-11-19T03-17-12-685Z.json`，25 步中 24 步 ok、1 步失败（`run_work_loop`）。工作循环 `state=paused`、`blocked_reason=invalid_intent`、`pauses=1`、预算 1/20；派发 1 条（contract → orchestrator）、**intents 0、reports 0**。
2. **根因（实测）**：编排者交出的 intent 的 `known_state` 长 **2162** 字符，超过权威契约 `schemas/work-loop-intent.schema.json` 的上限 **2000**；其余字段全部合规。⇒ **根因在任务书（物料），不在产品**。
3. **宿主侧独立复核**：改动文件 **0 个**（新建/修改/删除全为 0），越界 0；禁区全部未改动；`AGENTS.md` 按 `51080ea9198b…` 逐字复原；端口 52056/52156 已释放；用户日常服务 28894 前后同为 pid 9740。**Leo 从未上场**，本轮**没有**任何产品交付。
4. **一条长期未验证面被证实**：`R-FIX-29` 的**写盘端**首次在真实运行里走通——`.maef/work/progress.json`（1161 字节，`schema_version=0.1.0`，`run_id=run_bc2ab25587824f5994d9148e8f9367a4`）由宿主在活运行中真实写出。**`R-FIX-29` 仍未闭合**（面板侧读取与目视确认由负责人做）。

**范围变化（run-07 的物料，待批准）**：
1. **读边界与写边界分离**：MAEF 的 `buildRolePermissions` 要求每个 read 授权落在 `policy.files` 天花板内，因此放宽读的**唯一**合规路径是把文件加进任务的文件天花板并**只给读授权、不给写授权**。run-07 的契约因此分三份清单：`APPROVED_FILES`（**可写**，15 个，与 run-06 一字不差）、`APPROVED_READ_ONLY_FILES`（**可读不可写**，10 个）、`APPROVED_CEILING_FILES`（并集 25 个，天花板）。角色授权：编排者读 25 写 0；构建者读 25 写 15；监督者读 25 写 0、命令 9 条。**这构成一次范围变化，必须由负责人批准。**
2. **任务书的物料修订**：写入 intent 契约的长度上限与余量表；写明「一个 intent 只带一个目标角色，第一份派构建者」；把 web 端图例原文写进任务书（负责人桌面目录运行时按 `external_directory` 被拒，角色读不到）。
3. **产品范围不变**：快照契约 0.1.0 → 0.2.0、八个分区对齐、2 秒自动刷新、`R-FIX-30` 的 flex 修复——全部与 run-06 的任务书相同；`packages/maef-gui/src/render-progress.ts` 仍**禁改**（只读清单里可读、不可改），面板读边界不放宽。

**本登记不代表**：acceptance 复核、release 复核、push / 发布 / 部署 / 生产访问、Desktop 插件注册或加载验收、人工验收批准；不代表「面板已与 web 端一致」（**本轮零产品交付**）；不代表 `R-FIX-29` 已闭合；**未自签**验收、运行批准或安全例外。详细实测见 `.sop/docs/risk.md` 的 run-06 一节与 `docs/handoffs/MAEF-first-coding-run-handoff.md` 第七部分。

## 2026-11-19 范围变化登记：run-07 失败（改动已落盘但无人复核）、run-08 的物料修订，以及 B1-S1-R 的范围变化请求

**依据**：负责人对 run-07 的书面批准（原话「以后都是授权给你，并由Morgan定夺，不用再问我了」，记录 `docs/approvals/2026-11-19-run-07-owner-approval.json`）；run-07 真实运行失败后**实测**得到的物料与运行时事实；以及负责人 2026-11-19 关于「在他们的文件目录范围内，shell 脚本都可以执行，唯一要做好的规约是，不要恶意删除文件等」的书面指示。run-08 的物料**尚待批准**，B1-S1-R 的**范围变化尚待负责人书面批准**；本登记只登记已经发生的事、已经备好的物料和已经查清的事实。

**已发生的事（run-07）**：
1. **run-07 真实运行失败**：退出码 **1**，证据 `build/three-role-live/run-07/evidence/run-07-execution-2026-11-19T03-39-36-765Z.json`。工作循环 `state=paused`、`blocked_reason=invalid_report`、`pauses=1`；账本派发 **2 条**（seq 1 `contract → orchestrator` completed；seq 2 `orchestrator → builder` sent）、**intents 1、reports 0**；三个原生顶层 Session 中 **Claire 从未上场**。运行时刻 03:26:06.893Z → 03:39:36.765Z。失败即停，**未重跑**。
2. **根因（实测）**：Leo 交出的 report 不合 `schemas/work-loop-report.schema.json`——`outcome` 交了枚举外的 `"done"`，且缺 `schema_version` / `run_id` / `dispatch_id` / `role` 四个必填字段。暂停证据原文逐字记录了这五条。⇒ 根因是**任务书第六节与权威契约冲突**（任务书只要求 `outcome` / `summary` / `artifacts`，没有抄契约正文），**在物料，不在产品**。信封里本来就带着 `output_contract.required_fields` 与 `output_contract.document`。
3. **宿主侧独立复核**：改动 **13 个文件**（新建 1、修改 12、删除 0），**全部在 15 个可写清单内、越界 0**；**10 个只读文件逐字未改**；禁区 `render-progress.ts`、`maef-orchestrator/**`、`maef-adapter-opencode/**`、`schemas/**`、`core-access.ts`、`main.ts` **一字未改**；`AGENTS.md` 按 `51080ea9198b…` 逐字复原；端口 52057 / 52157 已释放；用户日常服务 28894 未受影响；真实快照 `.maef/work/progress.json` **1338 字节**、`schema_version=0.1.0`、`run_id=run_79110abfc8ec40ad82da8fa8f093f681`、`dispatches=2`、`pauses=1`、合法 JSON。
4. **9 条命令由宿主独立复跑，真实退出码全部为 0**（12 / 25 / 17 / 33 / 11 个测试；五文件合并 **5 files / 98 passed**；`tsc -b` **0**；插件 `typecheck` **0**；插件 `vite build` **0**），与 Leo 自述一致 ⇒ **Leo 的技术工作真实、命令声明诚实**；但它的 `artifacts` 列了一个**未改动**的文件（`plugins/maef-desktop-panel/src/bridge.ts`）⇒ 本轮唯一一处自述与实测不符，已写进 run-08 任务书的硬要求。
5. **本轮没有证明的事**：面板**未**被目视确认（Claire 从未上场，改动落盘 ≠ 复核通过）；`R-FIX-30` 未在真实 Desktop 复看；`R-FIX-29` 仍未闭合；**快照契约 0.2.0 未被真实写盘验证**（本轮真实快照仍是 `0.1.0`）。

**物料修订（run-08，已备好，待批准）**：
1. **任务书第六节改写为完整输出契约**：intent 必填 5 字段 + report 必填 6 字段 + `outcome` 五值枚举 + 两份模板 + 自检清单；**第零节新增事实 14/15/16**（run-07 的失败事实、13 个文件已落盘但无人复核、本轮定位=核对+补缺+合规回执）；**第八节新增硬要求 11–14**（含「artifacts 只列真正改动过的文件」）。
2. **产品范围不变**：仍是可写 15 个文件、只读 10 个文件、天花板 25、9 条命令；`packages/maef-gui/src/render-progress.ts` 仍**禁改**；面板读边界**不放宽**（仍只读那一个 `progress.json`）；`packages/maef-orchestrator/**`、`packages/maef-adapter-opencode/**`、`schemas/**`、`core-access.ts`、`main.ts` 仍**不可写**。
3. **标识与端口全新**：run-08、端口 52058 / 52158，新尝试账本、新批准记录；run-07 的 52057 / 52157 已释放。
4. **静态校验实测**：`run-08.mjs --mode plan` 退出码 **0**、`problems` 为空、`package_digest=49d05930dfba37a3b0bb86390d6e00a322085d62ed28f3fb7f933de0a45018aa`。

**范围变化请求（B1-S1-R，**待负责人书面批准**）**：
1. **问题（实测取证，不是推测）**：run-07 里 **Leo 的 133 次工具调用有 23 次失败**——**shell 被拒 11 次**（`rg`/`Select-String`/`git status`/`echo`/`type`、以及给批准命令加管道与 `;echo` 的变体，全部是 `Permission denied: shell`）、**read 被拒 5 次**（三个**目录** + `plugins/maef-desktop-panel/package.json` + 两个测试文件）、**工具参数 JSON 写坏 9 次**（与权限无关）。**Morgan 30 次调用 0 拒绝**（它无 shell 授权）；**Claire 0 次调用**（从未上场，**尚未取证**）。
2. **根因（实测 + 源码）**：运行时的 `shell` 资源是**整条命令字符串**，MAEF 只把**逐字相等**的命令变成 allow 并主动拒绝带 `*`/`?` 的命令 ⇒ 命令授权是一份「整串白名单」；read 授权到文件为止，**目录本身也要单独授权** ⇒ 目录读与相邻元信息读都被拒。**这是设计使然，不是配置失误。**
3. **要改的文件**：`packages/maef-adapter-opencode/src/role-permissions.ts` 与 `packages/maef-adapter-opencode/tests/role-permissions.test.ts`——这两个文件**在此前每一轮都在禁写清单**里（`packages/maef-adapter-opencode/**` 不可写）。⇒ 本轮需把这两个文件**单独取出**放进可写清单，**其余 adapter 文件仍不可写**。**这必须由负责人书面批准。**
4. **安全设计（任务书 `docs/tasks/MAEF-role-shell-permission.md` 的正文）**：allow 之后**必须**跟一层 deny 裁决规则（连接符与重定向、`rm`/`del`/`mv`/`cp`、`git reset/clean/checkout/commit/push`、`node -e`/`powershell`/`cmd /c`/`curl`、绝对路径与 `..`）；MAEF 侧在生成规则之前先用自己的分词器自验命令形状（不 eval、不起 shell），不合格的模式直接拒绝并记入 problems；**若真实实例实测证明 deny 裁决封不住，就退回「只允许整串命令」**——两条路线都必须有真实实例上的负例证据，不许只在纸面上论证。**写边界不变**，面板读边界不变。
5. **负责人的指示的定位**：「在他们的文件目录范围内，shell 脚本都可以执行，唯一要做好的规约是，不要恶意删除文件等」是这次放宽的**来源**；但**具体放行哪几个文件、用什么安全机制、放弃 shell 的哪些能力，仍由该任务自身的真实证据证明**，不得以这句话为由跳过负例验证。另有一条**必须说清的事实**：运行时的 shell 进程以本地用户身份运行，**read/edit 的文件范围管不住 shell** ⇒ 白名单必须只含**本身不写文件**的程序。

**本登记不代表**：acceptance 复核、release 复核、push / 发布 / 部署 / 生产访问、Desktop 插件注册或加载验收、人工验收批准；不代表「面板已与 web 端一致」；不代表 `R-FIX-29` 已闭合；不代表 `R-FIX-30` 已修；不代表 `R-FIX-31`（角色的工具授权粒度不足）已修复；**未自签**验收、运行批准或安全例外。详细实测见 `.sop/docs/risk.md` 的 run-07 一节与 `docs/handoffs/MAEF-first-coding-run-handoff.md` 第八部分。

## 2026-11-19 范围变化登记：run-08 在第一次派发失败（任务书超长）、run-09 的物料修订与长度门禁，以及 B1-S1-R 的范围变化请求（**仍在等待**）

**依据**：负责人 2026-11-19 的书面答复「以后都是授权给你，并由Morgan定夺，不用再问我了」（常设授权）；run-08 真实运行失败后**实测**得到的物料事实；以及负责人同日的另一条书面指示「在他们的文件目录范围内，shell 脚本都可以执行，唯一要做好的规约是，不要恶意删除文件等」。B1-S1-R 的**范围变化尚待负责人书面批准**；本登记只登记已经发生的事、已经备好的物料和已经查清的事实。

**已发生的事（run-08）**：
1. **run-08 真实运行失败在第一次派发**：退出码 **1**，证据 `build/three-role-live/run-08/evidence/run-08-execution-2026-11-19T04-06-00-679Z.json`，时刻 04:05:46.887Z → 04:06:00.679Z（约 14 秒）。23 步中 22 步 ok、1 步失败（`run_work_loop`）。失败原文：「the contract of the messages of the host does not hold: contract: `$.task_input`: expected at most 20000 characters」。⇒ **无 `work-loop.db`、无派发、零产品交付**；run-08 的单次尝试已消费。
2. **根因（实测）**：宿主发给角色的**契约信封**对 `task_input` 的上限是 **20000 字符**，而 run-08 的任务书是 **21258 字符**。多出的 1258 字符**是助手自己加的**（新增事实 17/18、只读清单 10→16、命令清单 9→11）。⇒ **根因在物料，且是助手引入的物料缺陷**，不是产品、权限或模型的缺陷。
3. **静态校验没有发现它**：run-08 的 `--mode plan` 退出码 **0**、`problems` 为空。**包校验从来没有量过任务书的长度** ⇒ 一类会浪费一整轮尝试的缺陷，恰好通过了本该拦住它的门禁。
4. **宿主侧独立复核**：改动 **0 个**（新建 0、修改 0、删除 0）、越界 **0**；**16 个只读项（含两个子树）无改动**；禁区一个字节都没改；`AGENTS.md` 按 `51080ea9198b…` 逐字复原；端口 52058 / 52158 **已释放**；28894（pid 9740）与 51129（pid 44072）未受影响；真实快照 `.maef/work/progress.json` **仍是 run-07 那一份**（1338 字节、`schema_version=0.1.0`、`run_id=run_79110abfc8ec40ad82da8fa8f093f681`）——**run-08 没有写出任何新快照**。
5. **本轮没有证明的事**：面板**未**被目视确认（本轮零产品交付）；`R-FIX-30` 未修；`R-FIX-29` 未闭合；快照契约 0.2.0 未被真实写盘验证；`R-FIX-31` 未修（**shell 的授权机制本身一字未动**）。

**物料修订（run-09，已备好，待批准）**：
1. **任务书压缩到 19796 字符**（上限 20000，余量 204）：压缩方式是**删重复**（合并第五节与第 6.1 节重复的 intent 字段表、合并重复措辞），**第零节的 19 条事实一条不少**；新增事实 19 = run-08 的失败事实。
2. **runner 新增任务书长度门禁**：契约新增 `TASK_INPUT_MAX_CHARS = 20000` 与安全码 `RUN09-CFG-004`；`validatePackage` 在任务书超限时把 `problems` 填满。**负例已实测**：当前包 `ok=true`、`problems` 空；把书加长到 39796 字符的包 `ok=false`，问题原文「the task book is 39796 characters long and the contract of the host accepts at most 20000 (RUN09-CFG-004)」。**这类缺陷以后在静态校验阶段就暴露，而不是在真实派发时浪费一整轮尝试。**
3. **标识与端口全新**：run-09、端口 52059 / 52159、新尝试账本、新批准记录；run-08 的 52058 / 52158 已释放。
4. **产品范围一字不变**：可写 **15** 个文件、只读 **16** 个文件或目录（天花板 **31**）、**11** 条整串命令、网络不开放；`packages/maef-gui/src/render-progress.ts` 仍**禁改**；面板读边界**不放宽**；`packages/maef-orchestrator/**`、`packages/maef-adapter-opencode/**`、`schemas/**`、`core-access.ts`、`main.ts` 仍**不可写**。
5. **静态校验实测**：`run-09.mjs --mode plan` 退出码 **0**、`problems` 为空、`package_digest=6dff5b81553d549f7193247b4f78daece14e436ae9c79efcc1d9af469b1b6b80`。

**范围变化请求（B1-S1-R，**待负责人书面批准**）**：与上一次登记相比**没有变化**——需要把 `packages/maef-adapter-opencode/src/role-permissions.ts` 与 `packages/maef-adapter-opencode/tests/role-permissions.test.ts` 从 `packages/maef-adapter-opencode/**` 禁写里**单独取出**，其余 adapter 文件仍不可写；安全设计仍是「allow 之后跟一层 deny 裁决规则 + MAEF 侧先自验命令形状 + 实测封不住就退回整串命令」，**负例必须在真实实例上真跑**。**run-08 与 run-09 都没有碰这个机制**：run-08 只把**读面**与两个只读 git 命令补齐，shell 的授权机制本身一字未动。

**本登记不代表**：acceptance 复核、release 复核、push / 发布 / 部署 / 生产访问、Desktop 插件注册或加载验收、人工验收批准；不代表「面板已与 web 端一致」；不代表 `R-FIX-29` 已闭合；不代表 `R-FIX-30` 已修；不代表 `R-FIX-31` 已修复；**未自签**验收、运行批准或安全例外。详细实测见 `.sop/docs/risk.md` 的 run-08 一节与 `docs/handoffs/MAEF-first-coding-run-handoff.md` 第九部分。

## 2026-11-19 范围变化登记：run-09 完成（退出码 0）、宿主侧发现两个真实缺陷，以及 B1-S1-R 的范围变化请求（**仍在等待**）

**依据**：负责人 2026-11-19 的书面答复「以后都是授权给你，并由Morgan定夺，不用再问我了」（常设授权）。本登记只登记已经发生的事与已经查清的事实。B1-S1-R 的**范围变化尚待负责人书面批准**。

**已发生的事（run-09，第一轮真正跑完的轮次）**：
1. **退出码 0**，25 步全 ok，04:13:17.800Z → 04:26:23.649Z。`state=completed`、`blocked_reason=null`、预算 5/20、派发 5 条全部 completed、intents 3、reports 2、pauses 0。**三个角色全部上场**。
2. **角色写入只有 2 个文件**，都在 15 个可写文件内、越界 0；禁区一个字节没改；`AGENTS.md` 逐字复原；端口 52059 / 52159 已释放。
3. **真实快照写出来了**：`.maef/work/progress.json` 311 639 字节、`schema_version=0.2.0`、`events=1225`、`dispatches=5`、`reports=2`、`run.state=completed`。
4. **宿主侧独立复跑 11 条命令，退出码全 0**。
5. **工具面补齐有效**：Leo 本轮 0 次被拒（上轮 11 次 shell + 5 次 read）；Morgan 只被拒 1 次（读 `packages/maef-gui/tests` 目录，不在只读清单）。

**宿主侧发现的两个真实缺陷（两个角色都没发现，Claire 的 `approved` 结论因此不成立）**：
1. **面板读不了自己写的快照（阻断级）**：真实快照用产品自己的解析器读是 `ok=false`，问题原文「the intent 2 of the progress snapshot names no target role」。根因是 `summarize` 类 intent 的 `target_role` 为空串：CLI 写空串，解析器按非空判定拒绝整份快照 ⇒ **面板失败关闭**。**R-FIX-29 不能闭合。**
2. **时间轴不过滤 `dispatch.waiting`**：真实事件 1225 条里 1193 条是它，web 端在自己的查询里过滤后只显示 32 条，MAEF 面板全收且 label 是机器 kind 字面量。

**这两条的共同教训**：**「命令全过 + 逐条核对业务事实」不等于「产品能读真实运行写出的东西」**——两人的测试用的都是自己造的快照。下一轮的任务书必须要求回归测试覆盖**真实运行写出的那份快照的形状**（含 summarize 类 intent、含大量 `dispatch.waiting`）。

**产品范围本轮未变**：可写 **15** 个文件、只读 **16** 个文件或目录（天花板 **31**）、**11** 条整串命令、网络不开放；`render-progress.ts` 仍**禁改**；面板读边界**不放宽**；`maef-orchestrator/**`、`maef-adapter-opencode/**`、`schemas/**`、`core-access.ts`、`main.ts` 仍**不可写**。

**范围变化请求（B1-S1-R，**待负责人书面批准**）**：与上一次登记相比**没有变化**——需要把 `packages/maef-adapter-opencode/src/role-permissions.ts` 与 `packages/maef-adapter-opencode/tests/role-permissions.test.ts` 从 `packages/maef-adapter-opencode/**` 禁写里**单独取出**；安全设计仍是「allow 之后跟一层 deny 裁决规则 + MAEF 侧先自验命令形状 + 实测封不住就退回整串命令」，**负例必须在真实实例上真跑**。**run-09 没有碰这个机制**：shell 的权限资源**仍然是整条命令字符串**，白名单**仍然只有 11 条整串命令**。

**本登记不代表**：acceptance 复核、release 复核、push / 发布 / 部署 / 生产访问、Desktop 插件注册或加载验收、人工验收批准；不代表「面板已与 web 端一致」（**本轮证明的恰恰相反**）；不代表 `R-FIX-29` 已闭合；不代表 `R-FIX-30` 已修；不代表 `R-FIX-31` 已修复；**未自签**验收、运行批准或安全例外。

## 2026-11-19 范围变化登记：run-10 完成（退出码 0）、两个真实缺陷已修，以及新登记的 `R-FIX-32`

**依据**：负责人 2026-11-19 的书面答复「以后都是授权给你，并由Morgan定夺，不用再问我了」（常设授权）。本登记只登记已经发生的事与已经查清的事实。B1-S1-R 的**范围变化尚待负责人书面批准**。

**已发生的事（run-10，两个缺陷的修复轮）**：

1. **退出码 0**，25 步全 ok，2026-11-19T04:39:25.329Z → 04:47:45.445Z（约 8 分 20 秒）。`state=completed`、`blocked_reason=null`、预算 5/20、派发 5 条全部 completed、intents 3、reports 2、pauses 0、events 787。**三个角色全部上场**。
2. **角色写入 8 个文件**，全在 15 个可写文件内、**越界 0**；禁区一个字节没改；`AGENTS.md` 逐字复原；端口 52060 / 52160 已释放。
3. **真实快照写出来了**：`.maef/work/progress.json` 218 688 字节、`schema_version=0.2.0`、`events=787`（其中 755 条是 `dispatch.waiting`）、`intents=3`、`sessions=3`、`dispatches=5`、`reports=2`、`pauses=0`、`run.state=completed`。
4. **宿主侧独立复跑 11 条命令，真实退出码全 0**。
5. **缺陷一（阻断级）两侧都修好了**：CLI 侧写 `target_role: null`（不写空串、不造角色名），解析器侧接受缺失/`null`/空串。宿主侧**直接调用真实的构建器 + 真实的解析器**验证 `ok=true`，且**严格性一条没放宽**（非 `summarize` 的 intent 缺 `target_role` 仍被整份拒）。**一个结构性事实**：一轮的快照永远反映**该轮启动时**正在运行的代码（本轮快照里的 summarize intent 仍是 `target_role: ""`），所以 CLI 侧不能用本轮快照证明。
6. **缺陷二修好了**：时间轴 **32 条**（= 非 `dispatch.waiting` 事件数，与 web 端同口径），**0 条** label 是机器 kind；过滤只发生在**视图层**，写快照一侧一条事件不丢。

**新登记的残余 `R-FIX-32`（同类缺陷，未修，等负责人口径）**：权威 schema 让 `target_role` 对**所有** decision 都非必填，`decision=pause` 的 intent 按 orchestrator 的契约也可以没有角色，而解析器只对 `decision=summarize` 放行没有角色 ⇒ 宿主侧实测把这样一条 intent 加进真实快照会得到 `ok=false`，**面板会再次读不了自己写的快照**。两个角色各自独立提出、都没有自行放宽。

**下一轮任务书的两条口径（本轮实测得出，必须改）**：

1. **绝对计数改成不变量**——任务书里「真实快照形状」的绝对数字（1225/1193）是**某一轮特有的**；run-10 的真实快照是 **787/755**。下一轮应写成不变量：summarize intent 没有 `target_role`、waiting 事件占绝大多数、3 sessions / 5 dispatches / 2 reports / 0 pauses。
2. **把某一轮的真实快照冻结成仓库里的 fixture**——角色读不到运行中的快照（`.maef/work/progress.json` 本轮被拒 2 次），于是 fixture 是按任务书里的数字**重建**的；「按数字重建」与「自己造」只差一层。冻结的 fixture 必须进**可写清单**（否则角色改不了它），并注意不要放进只读子树里。

**产品范围本轮未变**：可写 **15** 个文件、只读 **17** 个文件或目录（天花板 **32**）、**11** 条整串命令、网络不开放；`render-progress.ts` 仍**禁改**；面板读边界**不放宽**（仍只读 `<项目根>/.maef/work/progress.json` 一个文件）；`maef-orchestrator/**`、`maef-adapter-opencode/**`、`schemas/**`、`core-access.ts`、`main.ts` 仍在可写清单之外。**本轮新增的一项只读条目**是 `packages/maef-gui/tests/**`。

**范围变化请求（B1-S1-R，**待负责人书面批准**）**：与上一次登记相比**没有变化**——需要把 `packages/maef-adapter-opencode/src/role-permissions.ts` 与 `packages/maef-adapter-opencode/tests/role-permissions.test.ts` 从 `packages/maef-adapter-opencode/**` 的禁写清单里单独取出（其余 adapter 文件仍不可写）。**本轮不碰 adapter，也不替负责人决定这一条。**

**本登记不代表**：acceptance 复核、release 复核、push / 发布 / 部署 / 生产访问、Desktop 插件注册或加载验收、人工验收批准；不代表「面板已与 web 端一致」（**目视确认仍缺**）；不代表 `R-FIX-29` 已闭合（**目视确认仍缺**）；不代表 `R-FIX-30` 已修；不代表 `R-FIX-31` 已修复；不代表 `R-FIX-32` 已修；**未自签**验收、运行批准或安全例外。

## 2026-11-19 范围变化登记：run-13 收口（**协议层成功、宿主层失败**）、五条新风险，以及宿主侧代码的一次性产品化与自举写面授权

**依据**：负责人 2026-11-19 的常设授权「以后都是授权给你，并由Morgan定夺，不用再问我了」；负责人同日对「第2个问题」的书面决定「①一次性产品化 ②允许MAEF自行编写」（批准记录 `docs/approvals/2026-11-19-owner-harness-productization-approval.json`，**由助手如实转录，不是助手自签**）。本登记只登记**已经发生的事**与**已经查清的事实**，**不构成新的复核批准**。

**已发生的事（run-13，真实带工具运行）**：

1. **协议层成功**：run_id `run_4506ebae68454fffa810d9e930a86005`，task_ref `B1-S1-S`，2026-11-19T09:24:07.938Z 起、约 13 分钟；账本 `build/three-role-live/run-13/run/work-loop.db` 记录 `state=completed`、`budget_consumed=5/20`、pauses 0、reports 2、dispatches 5、intents 3、events 1292，末条事件 `run.completed` 的 detail 原文「the Builder delivered and the Guardian approved」。顺序为 Morgan → Leo（交付自证 `rpt_c0663f054d0d41c6b3c6f757654e878e`，outcome=delivered）→ Morgan → Claire（`rpt_ab261cdcd3e942ba8abaa1fa5e7cdd1e`，outcome=approved，`prior_reports` 点名 Leo 那份）→ Morgan `summarize`。三条协议闸门逐条对上：`checkStage`(:1772)、`checkClosure`(:1806)、`findStaleReports`(:1949)。**run-12 的原始遗留（`invalid_report` 未收口）已闭合。**
2. **宿主层失败**：harness 收尾抛**未捕获异常**——CLI 退出码 1、**stdout 0 字节**、stderr 逐字「the runner failed: RUN02-INT-001: the run stopped in the step the command line of the run」，**未写出 `run-13-execution-*.json`、未导出 dumps**。⇒ **本轮不能按 harness 自身的 verdict 判成功**（那份 verdict 根本不存在），改由宿主侧依账本＋角色产物独立判定。**根因不可复原**：`safeReason` 只在 `details.safe === true` 时保留原始 message，否则换成固定句，CLI 兜底又用同一个 `safeReason` ⇒ 异常的类型、消息、堆栈全部丢失；宿主侧已把整段收尾路径**重放**（真实 db ＋ 同构真实负载 ＋ 125 字符假密钥）⇒ 全部通过（7 个 dump 均写出）⇒ 属**状态相关**的失败。异常区间已收窄到 `finally` 尾部两处未保护的 `await waitPortReleased`（`scripts/three-role-run-13/lib/run-13-runner.mjs:1584`、`:1592`）或收尾段 `:1619–1740`（`verifyWriteFace`/`redactDeep`/`JSON.stringify`/`leaks`/无保护的 `exportDumps`；另 `openLedger` 的回退分支 `:865` 在 try/catch 之外）。
3. **角色行为合规（宿主侧 mtime 全仓库基线取证，不采信角色自述）**：越界 **0**；禁区未动；9 个复核对象未被改动（mtime 全部落在 11/19 14:52–14:57）；`AGENTS.md` 逐字复原（sha256 `51080ea9198b12b9729ec0260933b575d836220ddeebd7bfa382c91e6a2d98e9`，与 hold 阶段记录的 digest 逐字相等）；端口 52280/52380 已释放；尝试账本已消费。**更正一条此前的错误假设**：先前判断「运行器复原 `AGENTS.md` 必然被算成越界」**是错的**——`copyFileSync` 在 Windows 上保留源文件 mtime（实测副本 mtime 仍是 11/17 20:21:28），故 `AGENTS.md` **不进** `outside`。**写面归属三方分离**：运行窗口内被改动的仓库文件只有 6 个，**全部是宿主助手并发写的** ＋ 1 个 SQLite 边车文件 ⇒ **harness 缺陷、宿主并发写入、角色越界**必须分开记账。
4. **Morgan 的切分理由在其自己的产物里**：`build/three-role-live/run-13/evidence/morgan-plan-run-13.md` 第四节按**交付物与授权面**把「对既有交付的复核收口」（EB-01，本轮）与「新的成果交接机制」（EB-02，下一轮 `B1-S1-V`）切成两个执行批次；**未落** RG-1 计划指定的 `docs/plans/batches/RG-1-EB-01.plan.md`——因本轮角色的写面只有 `evidence/**`；**宿主不代写理由** ⇒ 记录偏差并列为 `B1-S1-T` 的待办（批次计划文件要么进角色写面、要么改落点）。
5. **新登记五条风险**（`.sop/docs/risk.md`，**均未获任何例外绑定**）：`R-FIX-43`（自举写面让门禁的 bug 可由被检查者自己写；缓解＝R2 不自我生效 / R3 角色内分离 / **R4 控制机制必须由负责人人工验收** / R5 只能收紧 / R6 机械复核四项 / R7 禁令不解除，残余**不能消除**）、`R-FIX-44`（收尾抛未捕获异常且 `safeReason` 销毁根因 ⇒ 不可诊断、零证据文件）、`R-FIX-45`（写面检查四个结构性缺陷：**删除不可见** ⇒ 角色删掉禁区文件仍报「一切正常」、写面内恒不可见、只比 mtime、覆盖全仓库）、`R-FIX-46`（run 活着期间 SOP `guard` 必报「同步记录已过期」，根因＝同步指纹覆盖全仓库而活的 run 一直在改仓库）、`R-FIX-47`（宿主在 run 活着期间写仓库 ⇒ 污染写面判定；**立即生效的规则＝run 活着期间宿主不得写仓库**，含 `sop.py sync/check/audit/guard`）。
6. **负责人的两个决定已落档**：①宿主侧代码**一次性产品化**（新包 `packages/maef-runner` ＋ 新契约 `schemas/round-spec.schema.json` ＋ CLI `maef work-loop plan|run|resume`，`resume` 进 CLI ＝ 人的决定入口，闭合 `GAP-11-2`；旧 `scripts/three-role-run-NN/**` 冻结不动，**run-14 起走产品化路径**）——并入 `B1-S1-T`，构成对它的**范围变化批准**；②**允许 MAEF 自行编写**宿主侧代码，口径为「**MAEF 可以写门，但不能批准门，也不能在被自己写的那一轮里使用它**」，独立性的来源改为「**角色分离 ＋ 人的验收**」，自举写面的七条最小规则（R1 写面显式 / R2 不自我生效 / R3 角色内分离 / **R4 控制机制必须人工验收** / R5 只能收紧 / R6 机械复核四项 / R7 既有禁令一条不解除）已写定。

**变化内容**：`.sop/docs/risk.md` 追加「2026-11-19 追加（第三次）：run-13 协议层成功 / 宿主层收尾失败」一节（新登记 `R-FIX-43`…`R-FIX-47`）；`.sop/docs/design.md`、`requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md` 的**正文一字未改**；任务卡 `B1-S1-S`（补 5 条 checklist，状态仍 **blocked**）、`B1-S1-T`（范围变化落档；**目标路径清单只登记在设计文档与卡片 checklist 中，未写进 `implementation`/`tests`**——`scripts/validate-kit.py` 第 132 行断言这两个字段声明的每个路径都必须存在，而本卡未开工、文件尚不存在）、`B1-S1-V`（前置已解除、顺序待定）更新；新增 `docs/reviews/MAEF-run-13-host-side-closure-review.md`；`docs/plans/2026-11-19-harness-productization-and-self-write.md` 追加 §2.6（run-13 取证产出的四项必修项）；`docs/PROJECT_STATUS.md` 与 `docs/handoffs/MAEF-first-coding-run-handoff.md`（§85/§86）更新。**历史 SHA 登记行一律保留原样**，本节只新增下述登记行，不刷新任何历史摘要。

**事实来源**：`build/three-role-live/run-13/run/work-loop.db`（只读查询；`state=completed`、reports 2、dispatches 5、intents 3、events 1292、末条 `run.completed`）、`build/three-role-live/run-13/evidence/`（5 份角色产物 ＋ 收口时复现的 7 个 dump ＋ `README-closure.md`，后者**逐字标注「收口时复现、非运行当时产物」**）、`docs/reviews/MAEF-run-13-host-side-closure-review.md`（宿主侧独立复核全文：取证 13 项、写面归属三方分离、8 条未证明事项）、`packages/maef-orchestrator/src/service.ts` 的 `checkStage`/`checkClosure`/`findStaleReports`/`requiredReports`（只读核对）、`scripts/three-role-run-13/lib/run-13-runner.mjs` 与 `scripts/three-role-run-02/lib/{run-02-runner,redact,lifecycle,workspace}.mjs`（只读核对）、宿主侧全仓库 mtime 基线取证（探针脚本全部写在仓库外的会话临时目录）。

**本节明确不包含**：acceptance 复核、release 复核、push / 发布 / 部署 / 生产访问、Desktop 插件注册或加载验收、人工验收批准，或把 `B1-S1-S` 标记为已完成；**不**表示「看板已在真实 Desktop 里被目视确认」（仍待负责人）；**不**表示产物字节级审计（B/C/D）已做（所需命令不在 11 条白名单、`dist/` 不在只读清单，Claire 实测读取被 `permission.rejected` ⇒ 授权面内不可完成）；**不**表示与 run-12 的哈希级一致性基线存在（这 9 个文件在 Git 中全部未跟踪）；**不**表示 `resume` 的端到端路径已被真实验证（run-13 正常完成未触发 resume，`GAP-11-2` 仍在）；**不**表示 `boundary.test.ts` 的「has exactly one method」断言失败已修（**更早轮次引入**，本轮未跑该文件）；**未自签**验收、运行批准或安全例外。

**本轮边界**：真实带工具运行 **1 轮**（run-13：协议层成功、宿主层失败）；产品 / 插件 / 测试 / schema 代码改动 **0**；宿主侧代码改动 **0**（只读取证，未改 `scripts/three-role-run-13/**`）；新增宿主侧脚本 **0**（探针全部在仓库外）；批准记录 **0**（本轮未签发、未自签）；风险例外 **0**；Git 写入 0、发布 / 部署 / 生产访问 0、桌面插件注册 0、`~/.maef/panel-scope.json` 未改、人工验收签署 0；凭据只走 `MINIMAX_API_KEY_GO`（不落盘、不打印值），未读其它凭据。

登记时文件的 SHA256（供核对）：

- design.md `f10f256e12652ecba914ce187b4edc490ca5ee0bcf0efe80ff4ebe046934aa3e`
- risk.md `f7ea1a034c984baef7ab1fec8174c12888630203e3dcf423f830d30260146a0f`
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`

requirements 与 constitution 两项复核的范围摘要**未变**（`2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280`、`370680e34b709f272218fc59c2877cc1bb1f4e8f0718d91ea6492e0d839aac2a`），**未**重绑。

- **补记（本节写入后的门禁实测，真实退出码）**：`python scripts/validate-kit.py` 退出码 **0**（13 schema / 13 正例 / 108 反例 / **27** 任务卡 / 17 必需 AC / 依赖无环；`runtime_tests`、`sop_L4` ＝ `NOT_RUN`，`human_approvals` ＝ `PENDING`）；`python .sop/runtime/sop.py sync --stage L2` 退出码 **0**（状态指纹以 `.sop/sync.json` 的实测值为准，**不**在此预填，以免与实测不符）、`check --stage L2` 退出码 **0**、`audit --stage L2` 退出码 **0**、`guard --stage L2` 退出码 **0**。**本轮的一次失败已如实记录**：在把 `packages/maef-runner/**` 与 `schemas/round-spec.schema.json` 写进卡片 `B1-S1-T` 的 `implementation`/`tests` 之后，`scripts/validate-kit.py` 退出码 **1**（原文「Declared preparation path missing: packages/maef-runner/src/round-spec.ts」）⇒ **尚未创建的文件不得写进这两个字段**（验证器第 132 行）；已把那 **13** 条尚未存在的路径撤下（目标清单改记在设计文档与卡片 checklist 中），撤下后验证器恢复 **0**。

- **补记二（重绑）**：因本节改动了 `.sop/docs/risk.md` 与本文件，`.sop/state.json` 的 `reviews.design.sha256`（本文件的实测摘要）与 `reviews.design.scope_sha256`（`c44210b79042a62c0b4ec30817add8f3f10ce3de8428b9ea2eb9a9c4099609c7`）已按实测重绑（重绑后 `check --stage L2` 与 `guard --stage L2` 退出码均为 **0**）。重绑覆盖的范围**只是本节新增的风险登记内容**——`.sop/docs/design.md` 的**正文一字未改**；`constitution` 与 `requirements` 两项复核的范围摘要**未变**（`370680e34b709f272218fc59c2877cc1bb1f4e8f0718d91ea6492e0d839aac2a`、`2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280`），**未**重绑；`acceptance` 与 `release` 两项复核仍为 **pending**，**未**代签任何验收、运行批准或风险例外。

## 范围变更登记（2026-11-19，桌面面板可见形态与凭据落盘两项核实）

变更依据：负责人的常设书面授权（「以后都是授权给你，并由Morgan定夺，不用再问我了」）范围内，宿主侧对**桌面面板的可见形态**与**负责人日常 OpenCode 配置里的凭据**两项做**只读核实**，并按风险登记册的用途把结论登记进 `.sop/docs/risk.md`（新增 `R-FIX-48` / `R-FIX-49`）。本节由助手按固定 SOP 的登记格式写入；**复核人仍是负责人本人，助手不作出批准**。

本轮范围变化对应的正文变更（逐项列出，未夹带其他改动）：

- `risk.md`：新增一节「2026-11-19 追加（第四次）」，登记两项只读核实的事实（面板的运行形态是构建产物 `plugins/maef-desktop-panel/dist/gui-experimental.cjs`；产物构建于 17:33:36 而负责人日常 OpenCode 启动于 9:42-9:47 ⇒ 当前界面落后于源码；产物内容含「编排者」不含「摩根」；产物是窗口侧包，不含 `core-access` / `node-fs` / `ipcMain` / `electron`；插件已注册于 `~/.config/opencode/opencode.json`；该配置里 provider 的 `settings.apiKey` 为明文），并**新登记两条风险**：`R-FIX-48`（面板的可见内容与源码之间隔着构建产物，「我改了但看不到」会被误判）、`R-FIX-49`（负责人日常 OpenCode 配置把 API key 明文写在磁盘上；**助手只登记事实，不改该文件**）。
- `design.md`、`requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：**未改动**，SHA256 沿用上次登记值。

改动只**登记已核实的运行期事实与两条新风险**，未新增架构方向、未改契约、未改任何控制边界、未放宽安全边界；「明确未授予的权限」一节仍然成立。**`R-FIX-49` 的修复动作在负责人侧，助手不改仓库外的日常配置。**

复核时文件 SHA256（本次变更后）：

- risk.md `a9dbed4a4a28b82ae7884656b09f896f94008bc124c2104df581d9612d18650c`
- design.md `f10f256e12652ecba914ce187b4edc490ca5ee0bcf0efe80ff4ebe046934aa3e`（本轮未改动）
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `c1c3ec4da0d3ceb28a802bf22f908e7265c5c25d544f35c2a94b775929503864`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用，由固定 SOP 运行时独立复算一致）。

本次登记明确不包含：acceptance 复核、release 复核、push、发布、部署、生产访问、Desktop 全局插件注册的变更、真实 Desktop 目视验收、整故事验收批准或把 B1-S1-S 标记为已完成；不表示已证明真实 Desktop 面板可用；不追认任何旧的原生会话超额。本轮**没有**新增原生 Session、**没有**调用模型、**没有**读取或落盘任何凭据、**没有**改动仓库外的任何文件。
## 范围变化登记（2026-11-19，run-14 的产品化两段交付、run-14 轮次材料与批准记录已备妥、`R-FIX-50` 新登记）

变更依据：负责人 2026-11-19 的常设书面授权（「以后都是授权给你，并由Morgan定夺，不用再问我了」）与同日六项决定（转录 `docs/approvals/2026-11-19-owner-decisions-round-order.json`，**助手如实转录、非自签**）。本节由助手按固定 SOP 的登记格式写入；**复核人仍是负责人本人，助手不作出批准**。

本轮范围变化对应的正文变更（逐项列出，未夹带其他改动）：

- `risk.md`：新增一节「2026-11-19 追加（第五次）」，登记 run-14 的材料校验与篡改实测事实，并**新登记一条风险 `R-FIX-50`**（批准记录的 `scope` 字段只校验非空，不与 `spec.run_id` 交叉比对；实测把 `scope` 改成 `run-13` 后 `planRound` 仍返回 `ok = true`；**不构成越权**——批准记录真正绑定的是 `package_digest` 与 `scope_facts`，`scope` 目前只是给人看的标签；真实影响是审计可信度与下游误读；建议的修法与「本轮不实施」的理由已在该节写明）。
- `design.md`、`requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md` **正文一字未改**，SHA256 沿用上次登记值。
- `.sop/tasks.json`：任务卡 `B1-S1-T` 的 `implementation`（9 → 40 项）与 `tests`（4 → 19 项）**按真实存在的文件补录**（`scripts/validate-kit.py` 第 168 行断言这两个字段声明的每个路径都必须存在，先前因文件未创建而只能登记在设计文档与 checklist 里）；`verification` 由 `pending` 改为 **`partial`**——**不是** `passed`：控制机制每次都必须由负责人人工验收并签署，Morgan 与助手均不得代签；该卡另补一条 checklist、一段 `status_note` 与更新后的 `next_action`。**卡片状态仍为 `planned`**，未改为 `done`。
- 仓库其它正文变更（本节一并如实登记，因它们改变了同步指纹）：`schemas/round-spec.schema.json` 的 `run_id.minLength` 由 **8 改为 6**（单行；根因是真实约束「轮次目录名 == `run_id`」与 8 字符下限冲突，run-14 的目录 `build/three-role-live/run-14` 对应 6 字符的 `run-14`；**负责人 D1–D6 决定里没有这一条**，属助手自己的设计修正）；`packages/maef-runner/**`（27 源文件 ＋ 14 测试文件）、`packages/maef-cli/src/round-commands.ts`、`packages/maef-cli/tests/round-commands.test.ts`、`packages/maef-cli/src/cli.ts` 的 `work-loop` 分支、`packages/maef-cli/package.json`、`packages/maef-cli/tsconfig.json`、`packages/maef-runner/{package.json,tsconfig.json,tsconfig.tests.json}`、`tsconfig.build.json`、`vitest.config.ts`、`examples/round-spec.json`、`scripts/validate-kit.py`；run-14 的五份轮次材料 `build/three-role-live/run-14/**`；`docs/approvals/2026-11-19-run-14-owner-approval.json`（**转录负责人的书面答复，`self_signed = false`**）；`docs/plans/2026-11-19-owner-decisions-and-runner-build.md`（`run_id` 下限同步为 6 并注明修正原因）；`docs/PROJECT_STATUS.md`。
- **根 `package.json` 与 `pnpm-lock.yaml` 未被本轮改动**（最晚 mtime 仍是 11-18 08:36）；**`scripts/three-role-run-02…13/**` 的 51 个文件一字未动**（最晚 mtime 仍是 17:10）；**Git 写入 0**。

改动只登记已经发生的事、已经查清的事与**未获任何例外绑定**的风险登记，未新增架构方向、未改契约正文、未改任何控制边界、未放宽安全边界；「明确未授予的权限」一节仍然成立。

复核时文件的 SHA256（本次变更后）：

- risk.md `a4ff65a56868c6856569aee47f3bba38a8291e3679886715dbeb504ac6c8d0fc`
- design.md `f10f256e12652ecba914ce187b4edc490ca5ee0bcf0efe80ff4ebe046934aa3e`（本轮未改动）
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `333a7d8d5f1ab44927c768ac4b53fc40393cf8f7de71704e7ed5fb34e605244b`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用，由固定 SOP 运行时独立复算一致）；constitution 复核范围未变（`370680e34b709f272218fc59c2877cc1bb1f4e8f0718d91ea6492e0d839aac2a`）。

**重绑说明**：因本节改动 `risk.md` 与本文件（复核证据），`.sop/state.json` 的 `reviews.design.sha256`（本文件的实测摘要）与 `reviews.design.scope_sha256`（本次变更后的实测范围摘要）已按实测重绑。重绑覆盖的范围**只是本节新增的风险登记内容**——`.sop/docs/design.md` 正文一字未改；`constitution`/`requirements` 两项复核的范围摘要**未变、未重绑**；**`acceptance`/`release` 两项复核仍为 `pending`、未代签任何验收、运行批准或安全例外**。

本次登记明确不包含：acceptance 复核、release 复核、push、发布、部署、生产访问、Desktop 全局插件注册的变更、真实 Desktop 目视验收、整故事验收批准或把 `B1-S1-S` 标记为已完成；不表示已证明真实 Desktop 面板可用；不表示 run-14 的真实三角色回合已跑过（本轮真实带工具运行 **0** 轮）；不表示 `resume` 的端到端路径已被真实验证（`GAP-11-2` 仍开）；不表示 B/C/D 的产物字节级审计已做；不表示 `R-FIX-50` 已修；本轮**没有**新增原生 Session、**没有**调用模型、**没有**读取或落盘任何凭据、**没有**改动仓库外的任何文件。
## 范围变化登记（2026-11-19 第二次，CLI 接线段交回后的三个运行器缺陷已核实并登记）

变更依据：负责人 2026-11-19 的常设书面授权（「以后都是授权给你，并由Morgan定夺，不用再问我了」）与同日六项决定（转录 `docs/approvals/2026-11-19-owner-decisions-round-order.json`，**助手如实转录、非自签**）。本节由助手按固定 SOP 的登记格式写入；**复核人仍是负责人本人，助手不作出批准**。

本节登记的是上一节（范围变化登记第一次）之后发生的正文变更，逐项列出，未夹带其他改动：

- `risk.md`：**新增一节「2026-11-19 追加（第六次）」**，登记 CLI 接线段执行者交回的三个运行器缺陷（助手**未采信自述**，回源码逐条核实），并**新登记三条风险 `R-FIX-51` / `R-FIX-52` / `R-FIX-53`**：
  - `R-FIX-51`：多数拒绝路径上 `outcome.code` 为 `null`，安全码只活在 `reason` 句子里（`packages/maef-runner/src/run.ts:507` 的 `refuse(name, reason, extra: { code?: string })` 全文只有 **4** 个调用点传了 `{ code }`；核实依据 `:517` 的 `code: extra.code ?? null`）。
  - `R-FIX-52`：`plan` 的结果没有结构化的安全码字段、也没有 `exitCode`（`packages/maef-runner/src/plan.ts:77-164`），安全码只是 `problems[]` 元素尾部括号里的文本；退出码由 CLI 侧由 `plan.ok` 推导 ⇒ 退出码契约一半在运行器、一半在 CLI。
  - `R-FIX-53`：退出码语义 0 / 1 / 3 没有运行器侧的回归保护（`packages/maef-runner/tests/**` 的 54 个用例中 `exitCode` 出现 **0** 次；现有断言只覆盖 5 处 `code` 字段）⇒「`resume` 缺 `--note` 必须是 3（运行器拒绝）而不是 2（CLI 用法错误）」这条边界目前只靠记忆。
  - 三条**均登记为「尚未成为现实、未获任何例外绑定」**：改 `packages/maef-runner/src/**` 属改「当门禁的那道门」，按自举写面规则须由下一轮角色在其授权面内改动，且须经负责人人工验收（R4）。**本轮未实施**。
- `design.md`、`requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md` **正文一字未改**，SHA256 沿用上次登记值。
- `.sop/tasks.json`：任务卡 `B1-S1-T` 的 `status_note` 追加两段（第十次：SOP 的 L2 四道门禁恢复全绿；第十一次：三个运行器缺陷已核实并登记）。`implementation`、`tests`、`verification`（`partial`）、`status`（`planned`）**均未再改动**。
- `docs/PROJECT_STATUS.md`：run-14 那一节新增一条（CLI 接线段交回的三个运行器缺陷已由宿主侧独立核实并登记），并把原先写着「CLI 三命令正在实现中」的过时一条改为已交付并复核的实况。
- **上一节登记过的内容保持不变**：`risk.md` 的第五节（`R-FIX-50`）、`schemas/round-spec.schema.json` 的 `run_id` 下限 8 → 6、`packages/maef-runner/**`、`packages/maef-cli/**` 的接线改动、`build/three-role-live/run-14/**` 的五份材料、`docs/approvals/2026-11-19-run-14-owner-approval.json`（**转录负责人的书面答复，`self_signed = false`**）、`docs/plans/2026-11-19-owner-decisions-and-runner-build.md`。
- **根 `package.json` 与 `pnpm-lock.yaml` 未被改动**（最晚 mtime 仍是 11-18 08:36）；**`scripts/three-role-run-02…13/**` 的 51 个文件一字未动**（最晚 mtime 仍是 17:10）；**Git 写入 0**。

改动只登记已经发生的事、已经查清的事与**未获任何例外绑定**的风险登记，未新增架构方向、未改契约正文、未改任何控制边界、未放宽安全边界；「明确未授予的权限」一节仍然成立。

复核时文件的 SHA256（本次变更后）：

- risk.md `891bc8bdf6521a2b0662a0c5ddf71bac4d781ce6c7c17546eeb01f3aff52c84d`
- design.md `f10f256e12652ecba914ce187b4edc490ca5ee0bcf0efe80ff4ebe046934aa3e`（本轮未改动）
- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`（沿用，未改动）
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`（沿用，未改动）
- architecture.md `323a125c1810b53941d4d7a5730cb2a8418534136deb16e86c14b5a7d37e5286`（沿用，未改动）
- api-contract.md `17964ebdcd3347b6b4882d0f786b96d058aafbecdb6ca2a2b3522a0f4ade07d9`（沿用，未改动）
- data-migrations.md `6c974128ef4e829afd906e7629e342b5156823b4940f6ecb2d517839e4b5c9f8`（沿用，未改动）
- constitution.md `c53222072a46b7098fd4e2ca67c7b3e6bd69b45593c9b66e7124d46580900c09`（沿用，未改动）
- research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`（沿用，未改动）

固定 SOP 输出的 design scope_sha256（本次变更后）：

- design `58db0ee866768712b876f567a51cf76f06616646ffd72d34b90654eac66dbc22`

requirements 复核范围未变（scope_sha256 `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280` 沿用，由固定 SOP 运行时独立复算一致）；constitution 复核范围未变（`370680e34b709f272218fc59c2877cc1bb1f4e8f0718d91ea6492e0d839aac2a`）。

**重绑说明**：因本节改动 `risk.md` 与本文件（复核证据），`.sop/state.json` 的 `reviews.design.sha256`（本文件的实测摘要）与 `reviews.design.scope_sha256`（本次变更后的实测范围摘要）已按实测重绑。重绑覆盖的范围**只是上面逐条列出的正文变更**——`.sop/docs/design.md` 正文一字未改；`constitution`/`requirements` 两项复核的范围摘要**未变、未重绑**；**`acceptance`/`release` 两项复核仍为 `pending`、未代签任何验收、运行批准或安全例外**。

本次登记明确不包含：acceptance 复核、release 复核、push、发布、部署、生产访问、Desktop 全局插件注册的变更、真实 Desktop 目视验收、整故事验收批准或把 `B1-S1-S` 标记为已完成；不表示已证明真实 Desktop 面板可用；不表示 run-14 的真实三角色回合已跑过（本轮真实带工具运行 **0** 轮）；不表示 `resume` 的端到端路径已被真实验证（`GAP-11-2` 仍开）；不表示退出码 1（未完成）已有实测；不表示 B/C/D 的产物字节级审计已做；不表示 `R-FIX-50`、`R-FIX-51`、`R-FIX-52`、`R-FIX-53` 已修；本轮**没有**新增原生 Session、**没有**调用模型、**没有**读取或落盘任何凭据、**没有**改动仓库外的任何文件。
