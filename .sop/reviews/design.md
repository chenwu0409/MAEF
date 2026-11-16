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
