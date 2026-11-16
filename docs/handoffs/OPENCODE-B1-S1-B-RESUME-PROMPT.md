# 转发给 OpenCode 的接收与下一步研究提示

项目：F:/projects/MAEF；继续原普通 Build 会话，原会话不可用时在同项目新建普通 Build 会话。执行者是 OpenCode；不是 MAEF-lab 或三个历史探针角色。本助手临时 Coding 接管已交付结束。

请先读取 docs/handoffs/B1-S1-B-model-switch-handoff.md 的“本次移交给 OpenCode”当前有效章节，按其中顺序接收。代码交付基线是 2c70bd0，后续可有纯文档/同步提交；核对祖先关系与实际差异，不要求 HEAD 恰好相等，不 reset/clean，不覆盖已有改动。

本次只做接收核验与原生身份策略研究：允许只读检查源码/官方资料、必要时复跑已有合成测试、编写接收记录和具体提案；不编写新的应用/测试/脚本代码，不新增依赖、真实 Session、全局配置或模型任务。

重点核对 docs/reviews/B1-S1-B-takeover-result.md、原 S1…S5/R1…R7 评审、.sop/tasks.json，以及交接文档列明的本机原始日志。代码基线曾通过 60 项测试、4 项集成及全量 SOP verify；这些证据有固定源摘要，不能直接当成新增交接文档之后的当前全量验证。缺失证据或未复跑应如实标注。

B1-S1 目前 blocked。OpenCode 2.3.0 公开 API 未提供当前设计要求的可靠持久数据实例身份，Adapter 故意失败关闭；不要把 NATIVE_DATA_IDENTITY_UNAVAILABLE 当作应绕过的普通错误。不得再用 URL/PID/hostname/版本/Project ID/自写 metadata UUID 伪装身份，不自行放宽原设计。

请交付：
1. docs/reviews/B1-S1-B-opencode-receipt.md：实际基线/工作区、接收确认、原始证据核对、真实命令与结果、未验证和阻塞。没有新代码或证据冲突时不反复跑全套。
2. docs/plans/B1-native-identity-options.md：只读核验后提出 2–3 个可评审方案，逐项说明信任边界、来源、所需能力与权限、重启/换库/崩溃行为、失败关闭、验证方法及维护成本，给出推荐和需要负责人决定的具体事项。仅提案，不批准或实现。

新增证据写 .sop/evidence/b1-s1-b/handover-*。先运行固定 guard --stage L2 --json，收口按适用流程运行 L2 audit/sync/check；允许 sync 更新自身生成记录，不手工修改审批、宪法、release scope 或任务完成状态。

GUI/B2、模型兜底和自动 handover 产品不在本轮。禁止 push、发布、部署、生产访问、修改 OpenCode 本体/其他仓库、导出凭据、自动新增原生 Session或重放未知创建。完成上述两个文档后交回评审，不自动进入实现。
