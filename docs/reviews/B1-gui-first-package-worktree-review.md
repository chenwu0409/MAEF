# 第一包工作区复审：GUI 边界与最小协作合同

日期：2026-11-16。项目 F:/projects/MAEF；b1-dev；HEAD ea65e43。
对象：HEAD 之后的未提交修改及未跟踪实现、测试、合同文件；不是仅审 HEAD 的提交差异。评审者：本助手及两个并行源码评审者；不是产品 Guardian 验收。没有应用代码修复、Git 提交、原生实例、原生 Session、模型调用或真实凭据读取。

**结论：部分接受，第一包尚未满足全部完成标准。** 令牌移至 main、异步控制器、绑定暂停优先等修复接受；跨项目调用方授权与嵌套目录映射仍需修复。下一包合同有影响结果归属和中断恢复的缺口，不能原样签发实施。可继续修复和准备最小工作流，不以完整 Dashboard 为前置。

## Standards 轴

### S1 / P1：已知窗口不等于获准访问该项目

位置：`plugins/maef-desktop-panel/src/main.ts:18`、`src/bridge.ts:47`。

main 只检查 caller.window 是否存在；桥接随后信任任意非空 directory。realpath 与注册关系只能证明目录属于某个已注册项目，不能证明该窗口获准查看它。合法窗口可提交另一个已注册项目的目录并取得状态。

依据：`docs/tasks/MAEF-first-self-hosting-next.md` 第一包修复标准 1–2，要求绑定调用方上下文、无法安全取得当前上下文时失败关闭。交付报告 §7 已诚实披露无法独立判断当前会话；这项披露不替代门禁，不构成负责人批准安全例外。

修复：使用经核验的宿主可信上下文或主进程持有的、经人明确授权的项目能力范围；不能由本次窗口参数自行授予。若公开接口无法支持原要求，交付具体限制与替代行为，默认拒绝依赖该保证的状态读取。不得自造宿主 API，也不要改 OpenCode 本体。现有“方法数/字段数”测试不证明授权；增加合法窗口冒报另一个项目的行为负例。

### S2 / P2：嵌套注册取首个匹配，显示父项目团队

位置：`plugins/maef-desktop-panel/src/core-access.ts:119`。

resolveProject 按注册列表顺序返回第一个包含目录的根。先注册父 A，再注册子 B，查询 B 的精确根仍会返回 A。Core 没有禁止嵌套注册。应明确精确根优先、最具体规范根或歧义拒绝规则，不依赖注册顺序；增加交换注册顺序与 junction/别名负例。

依据：第一包修复标准 3、AC-026 当前项目范围。此为功能错误，不能因为使用 realpath 而视为成立。

本轴 2 项，最严重 P1；无另列风格气味。

## Spec 轴

### R1 / P1：IPC 项目授权仍未完成

同 S1。任务明确要求无法安全获得调用方当前项目时失败关闭；当前只确认窗口存在，故不能放行真实 Desktop 加载并声称已满足此约束。

### R2 / P2：当前目录可映射为父项目

同 S2。已用纯函数与合成路径复现，非真实用户目录扫描。

### R3 / P1（合同）：回复归属规则没有被原生协议证明

位置：`docs/tasks/MAEF-minimal-work-loop-draft.md:63`、104、117。

草案要求按 inbox 用户消息的原 ID 找到对应 assistant 回复，却没有定义两者如何关联。固定客户端类型中 SessionInboxUser 与 SessionMessageAssistant 各有自己的 id；assistant 类型没有提供该用户 ID 的明确关联字段。类型不能支持“assistant.id 等于 prompt.id”，也不足以证明另一个可靠关联规则。wait/idle 与 session.execution 事件的 sessionID 只能反映会话状态，不能单独识别某次派发结果。

先提供可引用的原生实现/契约依据，定义输入消息、实际执行、输出集合、终止结果的归属；真实语义仍标 NOT_RUN。在此之前用替身测试只能证明提议的算法，不能证明 OpenCode 就如此工作。

### R4 / P2（合同）：响应丢失后没有原生消息键可查

位置：草案 100–104、113–117。

草案只在 ACK 后保存 messageID，却承诺无 ACK 时按原 ID 核对。输入 SessionPromptInput 已有可选 id。应在发送前持久化经过格式核验的调用方原生消息键，并发送该键；或提出另一种有依据的核对机制。恢复只读核对，不把支持自定义 ID 推导成安全重放或 exactly-once。

### R5 / P2（合同）：权限查询接口的输入混用

位置：草案 67。

固定客户端：permission.list({sessionID}) 返回 PermissionRequest[]；permission.request.list({location?}) 返回 {location,data}。草案把后一输入类型赋给前一接口。按真实客户端与路由逐项更正，注明来源和未运行范围。

本轴 5 项，最严重 P1。两轴重叠，不将其相加成独立缺陷数。

## 接受的修复与独立验证

- 文件读取、Core 凭据和 HTTP 调用路径已从 setup 移到 main；窗口返回值不再包含全局项目列表。没有发现真实令牌外泄证据。
- 控制器同步捕获目录、切换即清空、代次丢弃旧回复、卸载抑制回包已实现并有行为测试；不再将这些已解决问题重新列为阻塞。
- 查询项目之前已核对 store/epoch；未注册目录没有 initializations 请求。内部仍有最小注册元数据查询，不是零请求。
- 当前 binding.reconciliation_required 优先于历史 succeeded 已实现。
- 独立复跑：`pnpm run build`、`pnpm run lint`、插件独立 typecheck/build、`python scripts/validate-kit.py` 全部退出 0。
- `pnpm exec vitest run`：**139/139，16 文件**，含插件 27 项及集成 7 项。未重复单跑同一套集成。部分交付账本写 17 文件，应同步为实际结果，不改变通过数量。
- `pnpm run security` 联网只读审计：依赖 passed，扫描无明显秘密形态，退出 0。并非独立审计插件所有单独锁定依赖的承诺。
- 没有重跑 SOP sync/修改审批或任务状态；不把以上验证写成 L3/L4、人类验收或真实 Desktop 通过。

### 两项小型复现

未新增测试/脚本文件；用现有 TypeScript 模块执行内存替身：

1. 已知窗口 1 对 status 提交合成 B 目录，桥接将其交给 access 并返回 B。输出 `knownWindow=1, suppliedDirectory=F:/synthetic-project-B, returnedProject=B`。证明桥接自身没有调用方到项目的授权绑定；并未操作真实 Desktop。
2. resolveProject 输入 A=F:/synthetic、B=F:/synthetic/child，目录为 B、realpath 为恒等替身，返回 A。预期 B。证明注册顺序导致错误映射；不读实际磁盘目录。

## 下一包合同必须补齐的实施口径

除 R3–R5 外，集中修订一次，避免实现者重新猜设计：

1. 将“已验证原生”改为准确的“固定 SDK/源码可查，运行时 NOT_RUN”；每项附确切包版本、文件、符号/路由与必要摘要。类型支持不等于端到端通过。
2. 删除“无查询 Session 原生项目/目录的一等 API”的错误缺口：本机 SessionGetInput/SessionGetOutput 已支持 session.get，SessionInfo 含 projectID/location，现有 Adapter 也一直精确回读。区分“可查某 Session 归属”与“主进程不能可信获知某窗口当前选中的 Session”，后者才是 S1 的问题。
3. 独立 Core 经 Adapter/客户端或 HTTP 调消息；不要假定它拥有插件 ctx。明确执行模块的实际落点与接口，交负责人评审，不让人凭空选择两个包名。
4. 运行记录的持久化要明确原子更新、并发锁、崩溃恢复以及权威位置；单说写 run.json 不等于已有事务保证。工程账本仍唯一，不让模型直接推动 SOP 完成状态。DONE 明确区分运行结束与人类验收。
5. 先选一张具体低风险任务并写精确文件/AC，再签发实现合同。Guardian 不得为满足“至少一条意见”而编造缺陷；如需验证返工，使用明确标记的受控故障夹具或实际发现的问题，不能故意在正式产品保留缺陷。
6. 预算按完整消息序列推导，计入 Orchestrator 组织、返工、汇总及错误调用；固定 6 次当前未证明足够。分别定义只读演练/代码演练预算，实际 provider/model 与模型网络目的地由真实批准确定，不把“本地 API 调用”当成模型不联网。旧 9/4 账本不改。
7. 未实际盘点所有现有会话，就不能断言“既有会话全部是 B0 探针”；此前也有 B1 合成会话，但可能已清理。可复用与否必须核实存活、用途、归属与新授权，不在本次擅自查询用户实例。

## 推进意见

可以继续最小协作实现的合同准备；修正后下一实施目标仍是单任务、串行三角色工作流的替身验证。无需先做完整 Dashboard，也不必为修工具再消耗原生 Session。

GUI 的 S1/S2 没解决前不放行真实加载；如果宿主上下文确有能力缺口，应把该 GUI 路径失败关闭，另交具体替代方案，而不是反复用更多测试包装同一信任假设。协作工作流可保留 Terminal 兜底，不把 GUI 实验性限制变成所有研发工作的无限前置。

### 工作区关键文件指纹（评审时）

| 文件 | SHA256 |
|---|---|
| plugins/maef-desktop-panel/src/bridge.ts | A9D8BC8F2643D2CE7718ACAA90AB1D3683E9C96497928E62C878238A4D01AD07 |
| plugins/maef-desktop-panel/src/core-access.ts | 2BF985617DD731A72B47206D73CD7417C7CD8305ABFF0A26B4FD01136DF7F88E |
| plugins/maef-desktop-panel/src/panel-controller.ts | F79CE3F55060B181E49026788B1733809D71741BF4C8F51F3DF51095071E4823 |
| docs/tasks/MAEF-minimal-work-loop-draft.md | 2959EECB07025E14859029B73CE39B62AC7DDAECDCAF120349BC10F51788CCB8 |
