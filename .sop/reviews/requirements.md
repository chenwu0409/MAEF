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

## 范围变更登记（2026-11-16，会话绑定范围）

变更依据：负责人实际转发的决定，出处是 `docs/tasks/B1-session-binding-execution.md` 第 2 节——该节以“我确认本段按以下规则推进”开头，逐条给出 4 条产品边界。本节由 OpenCode 执行者按固定 SOP 实际格式登记；登记依据是负责人的转交原文，**不是**助手自述，也**不是**该任务文件本身构成批准。

转交原文要点（逐条对应需求正文新增项）：

1. 每个角色会话先生成唯一且兼容的随机编号，与创建意图先持久化；随后按编号精确回读，并核对角色、顶层关系、项目/目录等真实约束；重复初始化不多建一组。
2. 确认的是会话绑定，不是原生数据库唯一身份；不得再用 Session ID、URL、PID、版本、project ID、metadata UUID 或它们的 hash 冒充持久数据库身份；Core 自身 store_id 和 epoch 的含义不变。
3. 本地开发暂不承诺检测完整数据库复制、备份还原、历史回滚，不防御同权限攻击者重写记录；该范围不得自动延伸到生产、跨设备、多租户或未来发布。
4. 查询到记录且约束全部一致可以确认创建结果；404、查询异常、记录不符仍是待核对，不能推断原请求没执行或以后不会执行，不能自动换编号重建/重放未知创建。

本次范围变化对应的正文变更（逐项列出，未夹带其他改动）：

- `requirements.md`：新增“会话绑定保证范围（负责人 2026-11-16 转交决定）”一节，含 BR-07（会话绑定）、BR-08（持久数据实例身份未证明）、BR-09（未知结果的收敛）；在 B1-S1 AC 表后补一段，说明该故事原生侧范围由 BR-07…BR-09 界定，AC-025 双入口、AC-022 真实故障窗口复跑与独立 Guardian 复核未完成，B1-S1 保持 blocked。
- `glossary.md`：新增“会话 ID”“会话绑定证据”“持久数据实例身份”三个术语条目；配置与契约引用段把身份表述拆为 Core store_id（持久身份）、epoch（启动代次）、会话绑定证据（记录级核对）与未提供的持久数据实例身份。
- `constitution.md`、`research.md`：未改动，SHA256 沿用上文登记值。

改动只转述已转交的决定及其直接后果，未新增、未删除、未放宽任何既有业务规则；“明确未授予的权限”一节仍然成立。

复核时文件 SHA256（本次变更后）：

- requirements.md `adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8`
- glossary.md `9d178418127d6d333ac28e4baa219e61d63af165754d357cd11c4285c858a78a`

固定 SOP 输出的 scope_sha256（本次变更后）：

- requirements `2ad5a81d3ee38e5b987b1a688c6104905218c66b1933697e1f4bff0a8249d280`

本次登记明确不包含：acceptance 复核、release 复核、push/发布/部署/生产访问、GUI 或 B2、模型兜底、整故事验收批准；也不表示已证明原生持久数据实例身份（BR-08 明确其未证明）。执行者对实现与实测的主张另见 `docs/reviews/B1-session-binding-lab-result.md`，不构成本复核的批准内容。
