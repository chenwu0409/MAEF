# 薄Build、派工及恢复修正交付（2026-11-24）

负责人明确要求Codex直接修改。本包已实施并完成本地验证；没有运行真实模型或Metas业务测试，没有修改run-59账本、旧批准或其他仓库。

## 给负责人看的结果

|要求|实际改动|证据与边界|
|---|---|---|
|4000不应一超就拒|instruction目标4000、硬5200，根intent及assignment契约同步；不改报告summary或整封消息的独立上限|4000/4543/5200均5次派发完成合成三角色闭环，0补正；5201仍拒|
|只读Claire应该能复核|files明确是申请写入；新read_files只引用既有读面；首封dispatch_scope把实际角色读/写/命令上限送Morgan，以后不重复整份|Guardian files=[]且read_files引用源码可接收；混淆时在原授权内有界补正，Builder只执行一次；外部读写仍拒，不增加Claire源码写权限|
|Build从关键路径移走|唯一规范policies/build-assistant.md，由精简后的AGENTS先读；正常只转达需求、调用固定入口、读取原报告和呈现授权/偏离异常|不在业务轮探索API/二进制、写专属harness或代做技术结论。规范不等于OS级禁用通用Build shell；模型真实遵守待下一窗口验证|
|恢复不再临场写脚本|标准runner的readRunOf默认实现接真实只读旧run查询；CLI先核对原消息，完成可接续、未知明确待决；固定report附暂停类别/下一步|新增真实临时SQLite默认resume测试，未注入readRunOf；ACK丢失但输出已完成则同run收敛，无旧键重发；结果未知则0额外发送、无自动release|

Build是外围个人助手，不能把自己生成的文字当负责人批准或Claire结论。有限受托审批仍按具体委托，未知副作用/架构安全/费用发布不自动获批。角色规范没有重写，policies/coding-team.json及其批准锚点本包未改。

## 代码和规范落点

- 根schemas/work-loop-intent.schema.json、work-loop-envelope.schema.json：上限、字段语义和新增只读引用/能力快照。兼容增量不意味着可用旧运行的绑定摘要；运行自身守卫仍拒失配。
- orchestrator/src/dispatch-scope.ts：生成真实角色范围；service.ts接入、校验read_files、处理只读混淆、修正补正提示。发现旧补正提示曾遗漏/禁止合法可选字段，现允许字段直接从根schema生成，避免提示与契约打架。protocol.ts/contracts.ts承载相应字段。
- runner/src/recovery-state.ts、run.ts：固定只读恢复查找，空库/损坏/多run不猜，不建库或迁移。活跃旧run允许先对账；不假装active代表进程存活。
- CLI work-loop-commands.ts：恢复前核对原键；未知结果返回RECOVERY_REQUIRES_DECISION，无自动释放；接续意见留run.recovery_requested事件，不因对账后已active而丢失审计来源。
- runner/report.ts：固定、只读、脱敏的recovery分类提示；不返回原报告/凭据正文，不代写业务结论。
- policies/build-assistant.md唯一Build规范；AGENTS由长历史限制收敛为当前路由/约束/按需读取；旧历史文件保留。正常启动说明与模板同步引用规则，docs/facts.json把本批背景设为current，旧批次背景保留为superseded。

## 本地验证（真实读数）

- `pnpm run build` 0；最终 `pnpm run typecheck` 0。
- 本批相关源码/测试定向eslint 0。
- 目标文件及恢复CLI合计18用例通过，其中本包新增测试14项（独立文件12项、旧恢复测试文件新增2项）。
- 最终全量：**96文件，1526通过、0失败、1环境跳过，退出0**。证据build/thin-host-20261124/final-full.json。
- 唯一跳过仍为文件符号链接越界的环境权限案例，不写成PASS。
- 标准resume新用例先因fixture固定相同时刻导致证据文件同名而失败；恢复时推进合成时钟1秒后通过，没有放宽证据拒绝覆盖。新增ACK测试最初错误预期故障后paused，实际active+unknown，已改为精确断言真实active+unknown再验证恢复/零重放，不更改被测实现换绿。
- 第一次全量1524通过是补充ACK恢复2项之前的读数，最终以1526为准。
- 全局lint仍退出1，6条在未修改的历史测试；本包移除了所触及service的一条旧未用类型导入，没有禁用lint。
- security退出1：依赖审计unavailable，历史run14文档2处及runner测试2处共4个潜在凭据字面量告警；没有输出其值、删历史材料或签例外。不能称全绿。
- SOP audit L2为0；guard L2仍为1（risk材料、同步过期、requirements/design范围变化），没有为追绿改历史SHA/人工review。SOP verify本包未跑，分项/全量Vitest不冒充verify或L4。
- validate-kit最终15schema/15正例/131反例、57卡、17必需AC，无环；runtime/L4未验收。

## 任务、运行和剩余边界

B1-S1-AZ登记本次范围，AC-073…076。旧闭合需求不重开，release.required_task_ids/required_ac_ids不变，状态唯一在.sop/tasks.json；本包不自签done或真实运行验收。实际源码摘要见build/thin-host-20261124/final-source.json。

本批不读取真实凭据、不启动OpenCode实例/模型、不调用业务供应商、不变更模型默认、不改Web/插件、不做Git写入/发布/部署/生产访问。所有可写数据库测试均为合成临时目录，真实run59及业务代码没有本包写入。

已知限制：通用Build的工具还受其宿主自身控制，MAEF规范不能当OS沙箱；完全隔离Guardian任意脚本仍未实现。业务parse结果0和缺独立复核仍是业务未完成，不能用本包框架测试通过抵消。未知副作用不能自动接受，超时/失配要明确返回异常，不再由Build探接口绕路。

下一窗口指引仅一页：docs/handoffs/2026-11-24-thin-host-next-run.md。建议新Build会话先读当前AGENTS和唯一规范，按固定prepare/plan/run/report执行；本次契约与模板已变，须新批准绑定，不能旧run59冻结材料硬续或重置账本。接续原业务成果，避免重复已有验证/供应商调用；真实行为由届时实际报告和事件核验。
