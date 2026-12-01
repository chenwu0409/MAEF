# 底座修复残留：CTB-02、CTB-03

负责人转交本任务即签发本地修复。F:/projects/MAEF，b1-dev，继续现有OpenCode普通Build会话，OpenCode为执行者。保留全部未提交改动。

读取 docs/reviews/MAEF-coding-team-baseline-fix-review.md 和原修复合同。本包只处理两个未闭合路径；CTB-01/04及NWL关闭项仅跑受影响回归。

1. CTB-02：reconcile在任何有业务效果的归属结算、报告接受、下一派发准备或终态改变前，共用运行规范/契约/项目视图绑定守卫。失配应明确阻塞，不能先提交再靠后续advance发现。可以保留不改变业务状态的原始观察，但不得把不匹配回答当成已认可报告。覆盖重启后底座、契约、项目材料变化；unknown与sent，Orchestrator意图与Builder/Guardian报告；正确绑定仍能核对收敛且不重发。保持终态保护和绝对期限。

2. CTB-03：读取前核对授权项目真实根与文件真实目标，明确目录junction、文件链接、祖先链接及跨卷的策略，拒绝真实目标越出授权根。不要只用字符串前缀判断。测试使用纯合成材料：链接出项目必须拒绝；正常真实根与项目内材料通过；项目根是合法别名时按明确真实根规则处理，不误认另一项目。CLI负例验证零会话/零发送/无不完整运行库。不得读取真实外部资料证明缺陷。

非阻塞元数据一致性可用锚点作为唯一批准信息展示来源，或校验重复字段；不得自动生成批准或改规范正文。

允许修改：orchestrator的service/project-rules及必要存储守卫、针对性测试/受影响集成测试、必要CLI前置调用、对应报告与既有任务/SOP事实记录。不得重构整个框架、新增依赖、改获批规范含义或provider路线。

执行本地合成测试、build/typecheck/lint/security/verify、validate-kit、固定SOP L2流程，记录真实退出码。禁止原生实例/Session/模型/provider、真实凭据/会话盘点、Desktop/全局配置、旧预算账本、Git写入/commit/push、发布/部署/生产。不得扩大release或自签验收。

完整核查两项和受影响路径后，新建 docs/reviews/MAEF-coding-team-baseline-fix-residuals-result.md，逐原ID交付根因/修复/反例/证据/限制，一次交回独立复核。无需重述已闭合问题，不启动真实三角色测试。
