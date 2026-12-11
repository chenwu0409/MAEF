# 原生消息探针准备包复审

日期：2026-11-17，Asia/Shanghai。F:/projects/MAEF，b1-dev，HEAD ea65e43 加当前未提交工作区。依据 `docs/tasks/MAEF-native-probe-preparation.md`。评审者：本助手及两个并行源码复审者，非产品 Guardian 验收。

**结论：工作流两项尾部补丁接受；新探针工具暂不具备真实执行批准条件。** 暂不决定 provider/费用或接受权限残余风险，先修探针自身的门禁和事实判断。下一任务 `docs/tasks/MAEF-native-probe-tool-fix.md`，仍为零原生调用。

2026-11-17 评审过程自检补记（负责人要求）：历次发现并非全部由修复新引入。部分为原问题未修完整或首轮漏查，尤其期限与输出完成边界曾分轮补查、换编号，不应使其看起来像不断新增的需求；这部分评审完整性不足由评审者承担。另一部分确属新实现，例如事务化 startRun 后的初始预算遗漏、新增尾部复读路径、新增探针工具。既有记录保留，不改写历史。今后同根因沿用问题ID，新增发现明确来源，关闭项不重复列为待修；本报告T1/U1是同一根因的两轴观察，不是两个独立问题。规则已记入根AGENTS.md；本补记不新增开发要求、不改变当前修复范围或验收门槛。

## 已接受与独立复跑

P2-A：尾部分页矛盾拒绝；P2-B：尾部前后查询执行状态/版本，变化或 unknown 不成功。已通过源码及既有行为测试复核，不再重开旧工作流缺陷。

独立复跑：build、lint、插件 typecheck/build、security、kit、默认 dry-run 均退出 0；Vitest **369/369，31 文件**；kit **11 schema / 11 正例 / 80 反例 / 9 任务 / 17 required AC**。没有执行真实模式、原生服务、模型、用户会话查询或凭据读取。默认 dry-run 与真实执行准备程度是两个结论。

## Standards 轴

### T1 / P1：前置核验失败不阻止发提示

`scripts/lib/native-message-probe/run.mjs:287–304` 只记录 location_ok/permissions_match，再无条件发送。模拟服务返回错误目录和空权限，仍收到两次 prompt；程序最后 exit=0/completed。违反任务“无法验证有效配置就不发 prompt”。仅规定每条规则是 deny，也不能证明它覆盖全部允许工具。

应在创建/回读的 Session、目录、顶层归属、模型和有效权限满足明确前提后才发第一个 prompt；不匹配、缺失、未知先停。先建立完整默认拒绝及权限合并依据，不能让人先接受模糊风险替代此门禁。

### T2 / P1：账本可被替换、抬高且没有跨进程原子预留

CLI 167 允许 --ledger 指向新文件，run 176–200 读/改/覆盖账本没有排他事务。两个进程可各自读到未用额度，均执行；损坏写入也可能丢记录。parseLedger 接受 99 上限，reserve 按此数计算；纯函数实测账本可预留 2 Session，超过声称的硬上限 1。

应固定授权阶段的账本身份、按代码/批准/账本最小上限执行，先持久原子预留再任何请求。测试可注入合成目录，真实执行不能通过换路径/run-id 绕过。账本丢失不能无条件变成新授权额度。

### T3 / P1：审批没有绑定实际目标和参数

manifest.approvalCovers（415–419）只查 approved、非空 scope/name；不验证日期/有效期/清单内容，--approved-by 可省略。CLI 176–178 又把目标换成任意回环 --base-url。回环不证明它是被批准的隔离实例，可能指向日常服务；路径覆盖同样未绑定。

真实人类批准要绑定具体有效清单、版本/目标/目录/权限/预算/有效期，CLI effective 参数改变必须拒绝或使批准失效。文件声明/摘要不是独立身份认证，不要求引入 PKI，但不能声称程序已证明真人批准。

### T4 / P2：重定向绕过回环约束

http.mjs requestJson 只检查初始 baseUrl，fetch 默认跟随 redirect。回环 307 可将 POST 正文转发到非回环，违反网络约束。应拒绝重定向或逐跳严格验证；当前客户端没有认证头，不能据此声称已发生凭据泄漏。

本轴 4 项，最严重 P1。

## Spec 轴

### U1 / P1：权限/目录核验只是记录，不是门禁

同 T1；直接违反准备任务 §4。失败路径应该 zero prompt，不能仅加 unknown 文案后照常执行。

### U2 / P1：第一条没结束就可发第二条

run 389–418 两次相邻 getSession，中间没有尾部读取、没有等待合法终态、没有核验稳定结果；即使 boundary.stable=false，仍进入下一 prompt。违反“一次一个在途消息，第一条确认结束才送第二条”。ACK 只代表受理。需有界轮询、完整输出和静止/尾部复读，失败或未知停止而不追加输入。

### U3 / P2：模型字段与固定 SDK 不符

run 247 使用 `model:{providerID,modelID}`；本机固定 @opencode/client 2.3.0 generated/types.d.ts 的 SessionCreateInput（约4207起）要求 `{providerID,id,variant?}`。严格服务应拒绝，宽松服务也可能没选中获批模型；替身忽略 model 掩盖了问题。按实际协议构造并精确回读模型，不依赖容错。

### U4 / P2：失败观测可写成功证据

collectOutputs.failed/truncated 没有保存进 record；buildConclusions 只看首条、只看 duplicate/gap 就宣称完整页；ACK 不符、正文不符、空输出/错误终态/边界不稳定均不阻止末尾 completed/0。分页过程中超时、未读完或外来输入也不能被“数组没重复”推成无缺口。

每条 prompt 各自给出支持/失败/未知和证据，所有必要条件成立才成功；不能只评 first。采集完成与协议验证通过分开，不把 error/NOT_RUN 藏在 exit0 后面。两侧 Session GET 不是“夹住尾部”的观测。

### U5 / P2：十分钟仅在清单中，未作累计期限

run 给每个请求重复完整 timeout，最多32页/消息，但没有绝对截止/剩余预算；可超过批准的总时长后仍继续创建/发送。需全流程共享绝对截止，含等待、分页、第二条发送前检查，晚到结果保留未知。

本轴 5 项，最严重 P1；两轴重叠，不相加为独立缺陷数。

## 源码事实更正：权限匹配实现可读

“客户端只有字符串，所以服务端匹配源码不可得”不成立。固定官方仓库版本已有 [permission.ts evaluate](https://github.com/anomalyco/opencode/blob/a6b15d33daf6ab7d35569f6d711fdb630b9f04e7/packages/core/src/permission.ts#L94)：使用通配匹配并取最后匹配规则；[configured/evaluateInput](https://github.com/anomalyco/opencode/blob/a6b15d33daf6ab7d35569f6d711fdb630b9f04e7/packages/core/src/permission.ts#L169) 展示 Agent/Session 规则合并及配置 deny 的处理顺序。

这些源码证明可检查实现逻辑，不等于本机编译二进制与源码完全等价，也不证明每项工具都受控。应继续核验固定版本、工具调用检查路径、插件/默认授权来源及有效配置，必要时另设无模型的权限验证，不先请求人放宽边界。新加验证若需真实会话也仍须后续批准。

## 小型合成复现

只注入 fetchImpl、使用合成清单和校验后清理的临时目录，无套接字、真实原生或 Provider：

- 错目录、permissions=[]、错 ACK/正文、空输出且会话 running → `promptPosts=2,exitCode=0,outcome=completed`。
- 创建请求实际 model 字段为 `{providerID:"synthetic-provider",modelID:"synthetic-model"}`。
- 人工测试用清单 approved_at 非日期仍可解析并通过本地门禁；不代表真实人类批准。
- 账本 limit=99 可预留2个 Session。此仅函数复现，未创建真实会话。

原生预算、旧9/4、B1 blocked、BR-08、Desktop NOT_RUN 均不变。下一包只修探针及替身；工作流尾部补丁不再扩范围。修改/新增评审与任务文档不构成真实运行授权。
