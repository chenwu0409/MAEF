# run-02 评审：模型调用成功，分页工具需要最小修复

2026-11-17。评审范围为 run-02 交付、留存证据及其分页读取路径；`b1-dev`，基线 HEAD `ea65e43` 加当前工作区。本助手未启动实例、调用模型、读取用户凭据、修改代码或操作旧 native lab 9/4 账本。

## 结论

接受本轮真实失败的交付与“目标模型已可用”的结论。**真实消息探针整体验收未通过；唯一确认的代码阻塞为 NATIVE-PAGE-01。** 保持输出完整性/协议归属 unknown、第二条 not_run 是正确处理。

这是既有兼容缺陷，不是 run-02 引入：本轮没有改分页脚本。最早引入版本未追溯；此前替身不校验该非法查询组合，本助手的静态复核也漏检了服务端互斥约束。不能把本次发现说成新增验收要求。其余已关闭项不重开。

## Standards 轴

第二个隔离实例在交付报告 §1 单列了负责人追加授权；数量与原因未隐藏。不把“2 个实例”按原单实例限制直接判违规，也不把这次追加授权外推为以后自动重启权限。

本次消息失败后未发第二条、未修改禁止变更的脚本、未自动重试，与授权边界一致。

证据措辞沿用既有 U4 原则收紧：报告所列一条 assistant 回答证明有真实推理成功，不独立证明 provider HTTP 请求恰好一次（未审计内部重试）。可写“观察到一次成功回答，上游请求总次数未独立核验”，无需为补次数另做请求。零 cost 也不证明零账户扣减。不另开缺陷 ID。

## Spec 轴：NATIVE-PAGE-01

`scripts/lib/native-message-probe/observe.mjs:247` 的每页请求均携带 `order: "asc"`，续页另加 cursor；`client.mjs:listMessages` 原样转发。原生处理器拒绝同时存在 cursor 与 order；游标自身携带顺序。报告 §6 的处理器代码段与实际 400 一致。

测试替身 `tests/native-message-probe/probe-tool.test.ts:listMessages` 仅按 cursor 截取消息，未拒绝非法组合；U3-6 只断言首请求 order 和下一请求有 cursor，没断言后者没有 order。因此测试通过没有证明这一项原生兼容性。

一个最小修复包即可覆盖：首页、全部续页、最后空页、两条输入各自的完整读取，以及真实约束下的替身请求断言。无需修改通用 HTTP 序列化、放宽完整性标准或改框架架构。详见 `../tasks/MAEF-native-pagination-fix.md`。

## 本助手实际核对

- 留存 `build/native-message-probe/probe-20261117-02/evidence.json`：failed，Session 五项匹配，首条输入受理/精确回读通过，首输出页 complete=false，输出收集 error，第二条 not_run。
- 隔离实例自己的 SQLite 以 `mode=ro` 打开，仅查询该合成 Session：user、assistant、idle；assistant.content 恰为 `[{type:"text",text:"MAEF_PROBE_ECHO_1"}]`，finish=stop、rawFinish=end_turn、无 error，tokens.input=1697、output=10。没有工具部件。读取没有启动服务、模型或修改 DB。
- 留存日志对应消息读取请求 http.status=400。没有重启原库或对旧 Session 发新请求。
- 本轮没有重复执行现有替身全套；当前缺陷恰是替身缺少原生约束，重复绿色结果不能代替修复后的反例验证。交付的全量门禁为执行者报告，不冒称本助手复跑。

评审时文件 SHA256：observe.mjs `69db26fc4c5693df4a2027c2da3ef41ea43fdfc9bd17866a77f31593b7ed40ae`；client.mjs `3bbdbe4fc51f870527418ed668df1fac24d19c90eb8fbed2d9e7b4870f7c8a8f`；protocol.mjs `6aea436a0df223dda7c1a158ce95a979dc2919ef69b8ada980ea736fb31ede3e`；probe-tool.test.ts `15cb6dc249ad7a3e5fcd73bdd2673d337b4e479fe9b7bc0409731c65ec4e0d85`。

## 下一步顺序

1. 签发分页最小修复，只做离线/合成验证；一次修复并复核全部受影响路径。
2. 修复通过后再签发 run-03：沿用 START/M2.7-highspeed、最小配置和认证方式，新 stage/清单/批准，最多 1 Session、2 prompt、10 分钟。不能复用已耗尽 stage，也不把旧 DB 的回答当作新探针通过。
3. 真实工具权限负例不加入本次分页包。它应在允许真实 Builder 执行工具和源码任务之前独立签发，使用无敏感数据、无破坏性的合成目标。纯无工具协作验证不以它为前置。

分页与真实消息验证通过后，进入实际 WorkLoopPort 适配和三个独立顶层 Session 的只读闭环；再经工具权限验证及受控任务授权，才进行第一个低风险 MAEF 源码任务。GUI 和完整 Dashboard 不作为该最小闭环的前置。
