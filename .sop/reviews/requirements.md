# B1 需求 复核记录

决定日期：2026-11-16（Asia/Shanghai）。

复核人：本对话用户，MAEF 项目负责人。记录整理者：本助手；不是由助手作出批准。

## 真实决定与出处

用户在本项目推进对话中明确列出确认对象：

> 我确认当前 B1 需求与设计：
> - .sop/docs/requirements.md
> - .sop/docs/design.md
> - 设计所引用的 architecture、api-contract、data-migrations、risk、glossary、research 正文

该决定批准上述文件的当前内容。没有助手补充或伪造其他批准意见；本记录不提供额外身份认证。

## 复核对象与范围

- 文件：`.sop/docs/requirements.md`、`.sop/docs/design.md`，以及设计引用的
  `.sop/docs/architecture.md`、`.sop/docs/api-contract.md`、`.sop/docs/data-migrations.md`、
  `.sop/docs/risk.md`、`.sop/docs/glossary.md`、`.sop/docs/research.md`。
- 复核时文件 SHA256：
  - requirements.md `9f8f7a4e45af21a13820bd3880387eb35b63e2a8cd5995be2ebd57e7dddb57af`
  - design.md `95bbd7e78359d7926d23d810a9f99b5b4152bf26548354fa436beca753193717`
  - architecture.md `80177fb6e02ea470db4c8df403a46c0c498fa17ae508340074604814c18beb5c`
  - api-contract.md `48c3b2166b2d1c99887f325bcfe5d743c3a9198d1d959bdfc95e8b8306f0364b`
  - data-migrations.md `5e9d4d50222ded8de236de13b9e2f81bcdd7b6fe5b2e8a4fdd768eecf8a5a724`
  - risk.md `2092d818f899a80fff9ec35b6328c3c46077e9a0df2bc029847c2017b5d68a00`
  - glossary.md `bf8f327cf726d802e75b28904918b3d4b014d553905f3c18d97644f4eb370d11`
  - research.md `d798233ec0a6b8cdef77b4d015cfd0706a7ffbd94fa1d69b5483d6ae4125afb9`
- 固定 SOP 输出的 scope_sha256：
  - requirements `6e30c333695dbd88918bc09f600583795a02c1741cf853f44231a65f920e477a`
  - design `63f4009458cfab386bf1a4caa93d6812205be51fdbd74662a215ba6dce06eaf7`

范围包括两种模式与三独立角色、BR-01…BR-06 业务规则、NFR-01…NFR-04、B1-S1 的 AC-015…AC-031，
以及设计中的模块划分、接口契约、状态机与去重语义、数据模型与迁移、外部依赖边界、平台与构建边界、
质量验证与风险控制。

## 明确未授予的权限

本确认不批准 acceptance 复核、不批准 release 复核、不批准 push、发布、部署、生产访问，
也不自动批准整个 B1 或后续阶段的应用实现。实施按用户另行转交的具体任务范围执行。

## 登记说明

由 OpenCode 执行者按固定 SOP 实际格式登记到 `state.reviews.requirements` 与 `state.reviews.desition`；
`state.reviews.acceptance` 与 `state.reviews.release` 保持 pending。若后续正文变化导致 scope 不一致，
先报告具体差异，不把本批准静默套到新范围。
