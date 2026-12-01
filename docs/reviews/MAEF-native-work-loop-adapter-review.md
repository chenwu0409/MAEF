# 真实工作流接线包：完整复核

日期：2026-11-17。结论：**暂不通过，不批准真实三角色运行；先完成一个集中修复包。**

对象为 `docs/tasks/MAEF-native-work-loop-next-plan.md` 第 A 节及负责人实际转交的接线实现范围。固定基线 HEAD `ea65e438f4471e2ed972761e00bb12cb83e0542c` 加当前工作区；逐文件摘要见同目录 `MAEF-native-work-loop-adapter-review-snapshot.json`。历轮大量未提交文件不全部归因于本包，不重审已关闭问题。

## 已经完成的实质工作

真实端口、团队初始化、CLI 入口和报告正文传递确已实现；Guardian 可以收到原始任务及 Builder 的实际报告内容。独立会话绑定不再假装 synthetic。不是只有文档或模拟界面。

但脚本化替身预先知道协议，覆盖不到以下真实接线与失败窗口，因此不能凭测试绿色签发真实运行。

## Standards：执行边界与单写入者

| ID | 优先级 | 具体问题、证据与影响 |
|---|---|---|
| NWL-05 | P1 | `work-loop-commands.ts:440` 只识别 `provider`，真实 run-05 成功配置顶层是 `providers`。本助手将该非秘密配置交给新检查器，得到 `provider_configuration.ok=false / carries no provider`。交付报告 §8.2 的配置也没有沿用已验证形状。`:458` 仅以 canonical 非自指判定合法，不能证明 canonical/package、模型状态、实际凭据引用与当前运行实例一致；字符串插值和对象 env 也不能未经固定契约核对就混用 |
| NWL-06 | P1 | `team-gateway.ts:135`、`work-loop-port.ts:389` 的 fetch 未禁止重定向；CLI 只查回环 hostname，未完整约束 origin/协议/URL 组成。实际截获两条新 transport 调用均为 default-follow。回环服务的 307/308 可将创建或 prompt 的 POST 正文转发到未批准 origin；不能假定 Authorization 一定随跨域转发，但任务正文仍可越界 |
| NWL-07 | P1 | CLI `:538` 允许不同 runDir；`team.ts:142` 仅按 teamKey/role 生成同一原生 Session ID；`service.ts:179` 只锁各自目录。两个宿主用不同运行目录即可各持一把锁并驱动同一组 Session，绕过本应跨运行成立的独占控制。这是新 CLI 接线路径，不是重开旧单库事务缺陷 |
| NWL-08 | P2 | `statusWorkLoopCommand:663` 无锁打开可写 `WorkLoopStore`；构造器 `store.ts:289` 会 DROP/CREATE 索引及执行迁移。只查询一个不存在的 run，本助手在自建临时 DB 上观察到 schema_version **14→16**。查询不应在另一宿主运行时改结构；新 status 调用把原先写入者构造器用于只读路径 |
| NWL-09 | P2 | CLI `:572` 先 ensureTeam，`:609` 才 coreIdentity。缺失 Core 身份/发现记录时可先建三个原生 Session，再报错；TaskPolicy 校验也在后续 start 内，部分 listOf 校验晚于 problems 的抛错点。与“所有前置检查在创建任何东西之前完成”的交付声明不符。需将完整输入、现有身份及契约核验提前，不以副作用代替检查 |

没有要求新增完整审批产品、PKI 或发布流程。真实 B 包仍需负责人实际批准并冻结任务、目标、预算、有效期、配置与运行目录；CLI 内 scope 字段彼此比较不能单独证明人类已批准。此项是既有运行前提与交付表述边界，不额外扩出第十一项产品需求。

## Spec：真实协议、角色交接与恢复

| ID | 优先级 | 具体问题、证据与影响 |
|---|---|---|
| NWL-01 | P1 | `service.ts:247` 的首次信封只有 task_input 等内容；`protocol.ts` 没有实际送入角色职责、输出 JSON 契约或限制说明。CLI 默认 agents 为空，报告 §8.3 的样例也没有补齐 profile。合成服务 `native-service.ts:427` 根据标题选择预写的 scriptedAnswer，自带格式知识，真实默认模型却没有。对应 A6：角色的输入/输出规则必须真正抵达模型，不能只在宿主本地做输出校验 |
| NWL-02 | P1 | `team.ts:263–315,332`：已有 creating/unknown 意图，回读一次 null/404 后再次 create。本助手以纯内存网关模拟丢 ACK、read=null，连续两次 ensureTeam 得到 unknown/unknown，**createCalls=2**。404 不能证明前次未执行；确定性 ID 不等于没有重复发送。该新路径违反已约定的未知结果不自动重发 |
| NWL-03 | P1 | `work-loop-port.ts:274–317` 读满 64 页仍有 next 也直接返回部分数组；readMessages 再按这个前缀计算 complete。本助手截获 fetch 合成 64 个非终止页，结果为 **rawPages=64、reportedComplete=true、reportedCursor=null**。第 65 页的失败或外来输入可因此被藏掉 |
| NWL-04 | P1 | `attribution.ts:690–698` 新 idle/state 处理只看 limit=1 的尾页；即使 complete=false、仍有 cursor，只要本页都是状态记录也会返回 stable。本助手合成“主读结束、尾部只返回 idle 但还有下一页”，实际 attributeOutput **kind=completed**。下一页可有外来输入；两侧版本相等也不能替代把已知未读尾部看完。这是本包对尾部保证的确定回归 |
| NWL-10 | P1 | `work-loop-port.ts:334–356` 将缺失 time.created 映射为 1970-01-01，看起来成为合法时间。本助手构造原生 user 无 time、assistant 只有 completed 和 finish，经过真实新适配器及归属器，实际返回 **completed**。固定 2.3.0 的 user.time.created 为必需字段（客户端 types.d.ts:1487），不可补造。原生必需字段应严格验证，不能由类型强转和默认值制造成功证据；不存在的 assistant Session 字段则应按已接受绑定推导，不要求其凭空出现 |

以上十个根因一次列全。NWL-01/02/03/05/06/07/08/09/10 均出现在本包新增线路或新调用方式；NWL-04 是新增状态记录处理导致的已确认回归。没有将旧探针已修好的 cursor/order 问题再次列为未关闭。

## 独立验证与反例证据

- `pnpm run build`：退出码 0。
- 新四个测试文件：**41/41**，退出码 0。
- 根 Vitest：**489/489，35 文件**，退出码 0。
- `validate-kit.py`：退出码 0，12 schema、12 正例、87 负例、10 任务、17 required AC。
- 附加内存检查确实复现 NWL-02/03/04/10；截获请求确认 NWL-06 默认重定向；仅用自建临时 SQLite 复现 NWL-08；NWL-05 使用已有不含密钥字面量的隔离配置复现，检查器在读取 env 值之前即因顶层字段错误拒绝。复核未读取真实凭据。
- 附加检查没有启动原生 OpenCode、创建真实 Session、发真实提示或模型请求；没有盘点日常会话、改应用代码、操作旧 native lab 9/4 账本或重跑历史 stage。

“测试全部通过”是事实，但不覆盖本次反例；不能把额外检查失败改成测试环境问题。原始反例结果摘要见 `MAEF-native-work-loop-adapter-review-evidence.json`。

## 下一步

按 `../tasks/MAEF-native-work-loop-adapter-repair.md` 一次集中修复上述十项，先增加会失败的忠实反例，再修实现并保留原保护。修完只交回独立复核，不跑真实三角色、不加工具负例。

真实运行候选需修正报告的“预算 6 等于一次返工余量”：成功路径为 5 次；多 1 次只能多一次派发，通常不足以完成 Builder 返工→Orchestrator 再分派→Guardian 再审→最终汇总的完整链。可选严格 5 次、缺陷即暂停，或据真实允许路径明确计算预算；不为此新增代码功能。

本助手仅写本评审、快照、证据摘要与修复任务文档；不代改任务状态/审批/代码，不提交、push、部署或发布。
