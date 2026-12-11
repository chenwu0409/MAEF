# 接线修复收口：只处理五项，不混入底座

2026-11-17。状态：待负责人实际转交签发。项目 `F:/projects/MAEF`，`b1-dev`，继续现有 OpenCode 普通 Build，会话不切到MAEF-lab或产品角色。

依据 `docs/reviews/MAEF-native-work-loop-adapter-repair-review.md`、同目录 evidence/snapshot。原 NWL-01/02/03/04/08/10 确认关闭，保持关闭；下面五项集中完成，不重做全部十项，也不修改底座草案或将其写入代码。

| ID | 必须修复与验证 |
|---|---|
| NWL-05 | 原生配置形状虽正确，假canonical仍能通过。依据固定版本已核实的合法canonical/package、端点和批准凭据引用做一致性核验，未知/错误不宣称合法。目录active不代替此检查；不猜不存在API、不以真实模型调用试错。构造“假canonical＋同名active目录”先失败；合法已核实形状仍通过；错端点/凭据来源也有明确检查或失败关闭 |
| NWL-06 | 保留origin/userinfo拒绝和manual重定向。非法URL中的秘密不得出现在check结果、异常message/details、CLI输出或日志。测试用虚构秘密同时扫描各出口，第二服务仍收到0请求；不得为消除回显而允许非法地址 |
| NWL-07 | 从成功取得租约起，所有后续构造/初始化/打开/运行路径都受释放保护。损坏DB、已有writer、构造抛错、正常结束后能按规则释放；活跃时其它驱动者仍零创建/零派发。长驻调用场景不得依赖进程退出自动解锁 |
| NWL-09 | 将与实际start一致的完整输入校验放到一切持久化/创建/派发之前，尤其project_ref、task_ref等引用格式。复现bad/ref：应拒绝且零Session、零派发、无工作流文件，不只添加特定字符串黑名单或另抄不一致校验器 |
| NWL-11 | 允许ready→conflict并持久化真实冲突和证据；仍禁止ready回退创建意图。成功初始化→回读模型/目录不匹配→持久conflict→即使回读恢复正常仍停在conflict，直到明确人类决定。不得自动重建、清冲突或抹除证据。该项是复核方前轮漏检，不记为本轮新引入 |

允许改动限上述接线相关 CLI、native-url/transport错误、team/store 及对应合成测试/fixtures、必要契约引用与结果文档。保留所有未提交内容，不新增升级依赖，不扩大架构/安全边界。需要取舍时报告具体问题，不自批例外。

先以忠实反例复现这五项再修，实现后运行相关回归、根verify与validate-kit，固定SOP显式指定阶段。无需回退已通过的六项来补历史红证据；维持其保护并做受影响路径回归。

交付到 `docs/reviews/MAEF-native-work-loop-adapter-repair-closure-result.md`：逐ID根因、代码、反例和实际红/绿结果、来源归类、回归、NOT_RUN。更正原报告“全部关闭”；保留历史，不代改过去结果。派发次数与上游请求/套餐扣量分开陈述。

本包禁止：真实原生实例/Session/prompt/模型/provider调用、真实凭据读取、会话盘点、Desktop注册、旧native lab9/4账本、原始运行证据和预算修改、工具负例、真实源码任务、GUI、统一底座资产落地、Git写入/提交/push、发布/部署/生产访问。执行者自身Coding会话不属于产品探针。

只做固定SOP必要事实同步，不代签人工验收或改变release。完成后交回独立复核，不自动进入底座或真实团队测试。
