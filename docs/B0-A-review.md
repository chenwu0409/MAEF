# B0-A 证据评估与 B0-B 交接

日期：2026-11-15。评估者：本助手（只读核对材料，不参与 Coding）。

## 结论
B0-A 的独立角色 Session 与基本消息调用具备本地证据支持；Desktop/Terminal 一致性有用户见证记录。可以进入 B0-B GUI 能力验证准备。这不表示 MAEF 调度、治理、安全隔离或角色能力已验收。

## 本轮核对的事实
读取 MAEF-lab/evidence 中的绑定表、三个 session-get 响应、三个 messages 响应和两份 Markdown 记录。三个运行时响应的 data.agent 分别为 orchestrator/builder/guardian，location.directory 均指向合成目录，Session ID 互异。原始响应未包含 parentID 字段；绑定表将其规范化为 null，不能声称原始响应显式返回 null。创建记录声明未提供 parentID，未使用 fork/subagent。

每个 messages 文件有一条 assistant 消息，未见 type=tool 的内容块。该结果证明此次未调用工具，不证明 deny 规则经过了真实负例测试。Desktop 对账依据用户实际查看及 reconciliation.md 的记录，本助手没有独立操作 Desktop。

## 不影响继续准备、但需补齐的记录
1. b0a-run-log.md 仍写 Desktop pending，而 desktop-terminal-reconciliation.md 已登记用户确认。由执行者追加带时间的完成记录，不删除历史。
2. 日志记载曾误建一个额外 Session，后以 DELETE 删除并确认不存在；最终总结未说明。由执行者补该 ID、原因、请求结果/删除后查询证据（能补则补，无法恢复就标缺失），不要把这次执行写成“全程只创建三个且无偏差”。当前三个目标 Session 的功能结论不因此自动作废。
3. 本次验证不是权限/隔离验收，不标记完整 B0 或 SOP L4 通过；不推进原准备包任务为 done。

## B0-B 必须修订的点
- 项目级插件发现不保证 Desktop GUI 已加载。官方 GUI 文档说明 Desktop 从自己的后台服务加载 GUI，并说明全局 opencode.json(c) 注册方式；先核实 2.3.0 的实际加载路径，不能直接修改日常全局配置。
- plugin.use 属于 policies 中的插件使用控制，不是凭空添加到 Agent permissions 的普通工具授权；只在确认有效策略确实阻塞时提出最小调整。
- 优先将候选插件放在 MAEF-lab/plugins/b0b-gui-probe（非自动扫描目录），避免源码未完成时被自动加载。正式注册前列明加载范围和可恢复变更。
- 最小面板只读取本次三个真实 Session 的最新状态，明确数据来源/时间/未知或过期状态，不发模型请求，不派发任务、不改权限，不代替 MAEF 团队调度。
- 插件自身运行权限不能用三个 Agent 的 read-only 规则来担保。评审其运行位置、文件/网络行为及卸载清理；不修改 OpenCode 本体。

## 下一步
OpenCode 完成记录补齐、最小 GUI 插件实现与本地构建，附实际文件/依赖/验证和加载变更清单。若加载需日常全局注册或服务操作，在执行前请求用户对具体变更批准；不为一般实验无限索要授权，不将本轮授权扩为框架实现或发布。

## 官方依据（2026-11-15 查阅）
- [GUI 加载范围](https://opencode.ai/docs/build/plugins/gui/)
- [插件使用策略](https://opencode.ai/docs/policies/)

以上文档能力与本机实测分开记录；项目根目录 SHA256 清单仍是早期快照，不表示包含本轮评估文档。
