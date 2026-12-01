# 修复包 2 复审：接受主要修复，带两项 P2 推进独立探针准备

日期：2026-11-17（Asia/Shanghai）。项目 F:/projects/MAEF，b1-dev，HEAD ea65e43 加当前未提交/未跟踪工作区。依据修复包 2 合同。评审者：本助手及两个并行源码评审；非产品 Guardian 验收。

**结论：限定接受修复包 2 的主要结果。** 未发现预算、持久截止、事务恢复、输入正文、resume 参数这些已修路径的新确认 P1。输出边界仍有两项可复现 P2，作为下一包的小补丁一并收口；可以开始独立原生协议探针的准备，不再退回泛化计划阶段。当前不授权实际原生调用，不把工作流接入真实端口。

## Standards 轴

S7：startRun 在同一事务、写入行之前检查首派发预算。S8：绝对 deadline 传递至输入/分页/执行查询及应用阶段，提交时核对。S9：commitIntent/commitReport 将结果、派发结算与后续转换纳入事务，暂停/恢复也有一致提交。旧的失败窗口与零预算绕过已见对应修复。

本轴本轮新增确认问题 **0**；不代表全系统无缺陷或断电恢复已验证。

## Spec 轴

### P2-A：尾部分页矛盾仍被接受

位置：`packages/maef-orchestrator/src/attribution.ts` readTail（约 529–532 行）。主分页拒绝 complete=true/cursor非空，但尾部只查消息为空和 complete，忽略 cursor。以内存端口返回 `{messages:[],complete:true,cursor:"next"}`，归属实际为 completed。

修复：尾部也要求完整性与游标一致；只有合法空尾且 cursor=null 可作稳定证据。不能因 limit=1 忽略矛盾。

### P2-B：尾部读取期间执行状态改变未被检测

位置：同文件 decide（约 473–496 行）。先查询 idle，再读尾部，再直接 completed。合成端口在尾部读取时将执行状态改成 running，返回尚无新输出的空尾，实际仍 completed，执行状态只读一次。

修复：完成观察过程中复核支持的执行状态/边界版本；若发生变化则等待或 unknown，禁止接受。至少覆盖 idle→尾部查询→running，及末次状态查询失败。有限次轮询不是所有未来事件的保证，原生必须结合专用 Session、唯一在途输入、无竞争写者等范围验证，不能宣传永远静止。

R9–R12 主要修复接受：贯穿读取与应用的绝对截止、原子本地转换及恢复、期望输入正文、恢复参数严格验证均已落实。没有重复列旧问题。

本轴新增 **2 项 P2**，无新增确认 P1。它们需收口，但不阻塞独立探针的零副作用准备。

## 独立复跑与复现

build、lint、插件 typecheck/build、security 退出 0；Vitest **338/338，29 文件**；kit **11 schema / 11 正例 / 80 反例 / 9 任务 / 17 required AC**。未重复单跑已包含的插件/集成测试，未运行 SOP 写入型同步/复核登记。

两项纯内存复现：tail_cursor → completed/stateReads=1；state_changed → completed/stateReads=1/finalState=running。没有源码/测试文件修改、外部服务、原生 Session 或模型调用。

## 原生能力判断的口径更正

`docs/tasks/MAEF-native-message-probe-draft.md` §3 把“没有原生派发 ID 关联事件”直接推成“探针全通过也必然只能降级”，结论过早。不存在单一原生信号，不等于不能由严格限定条件组成足够的观测证据。

下一步要测的是：专用且由 MAEF 独占的 Session、一次一个在途输入 K、精确回读、完整有序输出、没有外来输入、明确终态和稳定会话静止能否共同满足本地开发的归属需求。必须区分直接协议字段、受控条件下的组合判据与尚未证明的竞争/重启场景。

现在不要求负责人先接受模糊“降级”。先准备有明确正反例与结论等级的探针；若证据确实不足，才提出具体残余风险、适用范围与替代设计。不得削弱既有门禁或把模型回显标记当真实性证明。

旧 9/4、BR-08、B1 blocked、原生调用和 Desktop NOT_RUN 保持。下一入口：`docs/tasks/MAEF-native-probe-preparation.md`。本次仅新增评审/任务文件，未修改应用或 Git 历史。
