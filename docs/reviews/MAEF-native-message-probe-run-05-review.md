# run-05 最终复核：真实消息验证通过

2026-11-17。范围：run-04/05 交付与 run-05 原始证据；`b1-dev`，HEAD `ea65e43` 加未提交工作区。分页修复文件摘要与已复核版本一致，无新代码需要因本次运行重审。

## 决定

**接受 run-05：在本次隔离 OpenCode 2.3.0、GO 凭据、M2.7-highspeed、专用 Session 和串行无工具输入范围内，真实消息验证通过。** 不再要求重复回显探针；下一步是实际工作流接线及三个角色的无工具协作。

该通过不等于真实三角色已协作，不等于工具权限已实测，不等于 B1-S1 整体或发布验收通过。其余已关闭项不重开。

## Standards 轴：授权与范围

本助手在本次评审中向负责人核对：是否明确批准改 GO 和 run-04、run-05 的新预算。负责人实际回复：**“两次运行和换 GO 都已明确批准”**。因此接受这两次运行和 GO 切换的授权，不把清单的自报 approved 当作人类决定，也不把 run-03 的 START 授权自动外推到 GO。

报告分列两次运行、各自失败/成功、实例/Session/prompt 数量和独立 stage，没有用最终成功抹去 run-04 的失败。本次未发现需要撤回技术结果的执行越界证据。

记录澄清沿用既有批准与 U4 证据原则处理，不新增代码修复包：

- run-04/05 冻结 scope 的“不启用余额按量通路之外的付费”有歧义；以后统一写 **“不启用额外 Credits，不启用余额按量付费，不充值、不新增付费”**。历史冻结清单及摘要不改，追加记录说明以负责人既有费用边界为准，不能倒签新批准。
- “GO 有可用额度”限于 **GO 凭据在本次能成功完成请求**。没有账户/配额与扣费读数，不能认定一定扣套餐、剩余额度多少或零额外扣费。无需为补数再发模型请求。
- run-04 的本地 package 解析错误、零 token/cost 支持“在调用模型前停止”的判断，未独立核验的网络/账单总量仍不能写成直接审计事实。

## Spec 轴：本助手核对结果

直接读取 `build/native-message-probe/probe-20261117-05/evidence.json`：

| 项 | 结果 |
|---|---|
| 整体 | outcome=completed；06:08:51.093Z→06:08:55.402Z，4.309 秒 |
| Session | created、identity_ok、top_level、directory_ok、model_ok、permissions_ok 全 true |
| 两条输入 | completed，正文/id/Session 精确回读匹配 |
| 第一条输出 | 3 页（2、1、0），完整，末页无游标；finish=stop、terminal=true |
| 第二条输出 | 4 页（2、2、2、0），完整，末页无游标；finish=stop、terminal=true |
| 边界 | 两次读取的前后 busy=false，版本各自未变，stable=true |
| 合法性 | 两次输出 problems 为空、duplicate=false、cursor_loop=false，无新增确认阻塞 |
| 用量 | 运行时提供 token/cache 与 cost 计数；这不是账户账单 |

另以 SQLite `mode=ro` 读取本次合成 Session：顺序恰为 K1→assistant→idle(succeeded)→K2→assistant→idle(succeeded)。两条 assistant 文本分别为 `MAEF_PROBE_ECHO_1`、`MAEF_PROBE_ECHO_2`，finish=stop、无 error、无工具部件。没有其它输入。未启动服务或重新发送任何请求。

因此输出归属可在“专用独占 Session、一次一个输入、精确回读、完整有序输出、无外来输入、明确结束、有限静止观察”前提下成立。这是**组合观测**，不虚构原生派发关联字段，也不承诺未来多写者/并发或任意工具回合都成立。

本助手本轮没有运行模型、读取密钥、修改代码、操作旧 native lab 9/4 账本或重复跑未变代码的全量测试；报告的 448 项与固定 SOP 全绿为执行者交付，不混称本助手复跑。

## 下一步

见 `../tasks/MAEF-native-work-loop-next-plan.md`。不再做“第六次相同回显”。先实现真实 WorkLoopPort 接线并以固定 wire 合成测试验证，再签发一次三个独立 Session 的无工具工作流。真实工具权限负例在开放工具/源码写入前单独批准；GUI 不作为最小闭环的前置。

本轮仅新增评审与下一步计划文档，不改 .sop 任务状态、审批、release 或应用代码，不提交/push、发布、部署。
