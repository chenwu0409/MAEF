# 修复包 1 复审：主要旧路径已修，仍有收口缺口

日期：2026-11-17，Asia/Shanghai。F:/projects/MAEF，b1-dev，HEAD ea65e43 加当前未提交/未跟踪工作区。依据修复包 1 合同及结果报告。本助手与两个并行源码评审者参与；不是 MAEF 产品 Guardian 验收。

**结论：限定接受已关闭路径，不能接受“全部缺陷均已关闭”；当前工作流暂不连接真实端口。** 进入 `docs/tasks/MAEF-work-loop-repair-2.md` 集中收口。独立原生协议探针可准备，但需另外明确实例/模型/预算，其协议结论不能代替工作流修复。

## 已确认的改善与复跑

旧的范围前缀绕过、自有属性校验、并发 send claim、接管 prepared 发送、start 原子创建、完成释放团队均已有实质修复；通用 unknown retry 已拒绝，当前报告引用及 Builder/Guardian 闭环闸门已加强；正常 pause→重启→continue 已有测试。GUI 两项 P2 保持通过。不重复报这些已修路径。

独立复跑 build、lint、插件 typecheck/build、security 退出 0；Vitest **301/301，28 文件**；kit **11 schema / 11 正例 / 77 反例 / 9 任务 / 17 required AC**。未重复单跑已包含的插件/集成测试，未运行 SOP 写入型同步/审批，不把通过解释为真实原生能力验证。

## Standards 轴

### S7 / P1：初始预算零仍可派发

policy 允许 budget=0，`packages/maef-orchestrator/src/store.ts:299` 的 startRun 在 357 起直接插入 cost=1 初始派发并预留，没有 prepareDispatch 的预算检查。纯合成实测：`total=0,reservedAtStart=1,sent=1`。违反修复合同 F 的初始预算失败一致性与派发上限。初始成本需在同一事务内检查，拒绝时零运行/所有权/派发。

### S8 / P1：运行截止没有约束整个读取与结果应用

`service.ts:1178` 返回完整 requestTimeoutMs；`attribute` 将它重复用于输入查询、各分页及执行状态。collect/handleIntent 在结果回来后不复核持久 deadline；reconcile 也可应用超期结果。模拟时钟在最终回复读取中越过截止后，实测仍 `completed,afterDeadline=true`。应使用绝对截止和剩余期限，应用结果前再次核对。单次请求限时不等于整轮限时。

### S9 / P2：汇总/暂停提交断点不能恢复

`service.ts:751` 先 insertIntent、updateDispatch(completed)，再 finishRun/pauseWithIntent。中途停止后，planNext 928 对非 dispatch 意图直接返回，advance 无进展循环后仍 active。需原子完成语义状态，或确定、幂等地回放本地转换，不重新发模型。

本轴 3 项，最严重 P1。

## Spec 轴

### R8 / P1：会话仍在执行时已接收输出

`attribution.ts` 的 decide 对最后一条 complete+stop 直接 completed，不查询 executionState。纯替身设置 state=running，实测 `result=completed,stateReads=0`。违反修复合同 C“仍在执行不能被先前 stop 掩盖”。需要支持的静止/运行边界证据；idle 仍只能辅助，不能单独证明归属与完成。状态 unknown/读取失败时不接受为成功。

### R9 / P1：运行墙钟边界失守

同 S8。特别覆盖多分页累计越界、reconcile 超期与跨截止迟到最终回复。超期可以保存原始观察/证据，但不能据此继续派发、接受流程推进或完成并释放团队。

### R10 / P1：已完成派发的 pause/summarize 不能恢复

同 S9。使用已有 directPassScript，在第五个派发 updateDispatch(completed) 已提交后注入中断，重开新 owner 直接 advance：`state=active,open=0,blockedReason=null,lastDispatch=completed,sendCount=5`。这是本地状态不一致/不可推进，不是重复发送。故障注入只修改内存方法封装，未写源代码或运行真实模型。

### R11 / P2：精确输入正文核对仍是可选的

`attribution.ts` 的 checkInput 只在 decodeEnvelope 成功且 kind=assignment 时比较 dispatch_id。任意正文、错 run/task 的 contract/control 或错输入角色，仍可能以同键同 Session 通过。修复合同 C 要求输入正文引用与允许角色核对。给归属函数传持久化的期望正文/摘要并严格匹配，而非依赖能解码才检查。

### R12 / P2：非法 resume action 当成 continue

`service.ts` resumeLocked 仅分支 retry/abandon，其余任意值走 continue。TypeScript 联合类型不能验证运行时 JSON/JavaScript 输入。应先严格参数校验，未知/缺失 action 不修改状态、不预留预算、不发送。

本轴 5 项，最严重 P1；两轴重叠，不相加为独立缺陷数。

## 复现边界与指纹

复现使用当前模块、纯内存端口、自己创建且路径校验后清理的临时目录；无原生 Session、Provider、用户实例/凭据、真实工程写入或外部副作用。停止中途仅证明指定持久断点可达，不宣称做了断电测试。

- service.ts SHA256：BE076A39250B4A7B47F3326D62BFAF8E68F91D14472AEFEA924152F7F0D5A10A。
- store.ts：F5F8BBB4C8D4B0BFB2F93AEA25D88E09456EE3D72583A2FBBC5E544471C13D24。
- attribution.ts：53AA94327E303DB67B1DB16E1E17080947C68D45ADEA9D9C30A1D927A31F74BA。

旧 9/4、BR-08、B1 blocked 与未授权真实调用保持不变。没有改代码、状态、审批或 Git 历史；仅新增评审及下一任务文档。
