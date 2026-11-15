# 三角色 Bootstrap 候选配置

> **状态更新（2026-11-16，B1-00）：** 本候选配置中的 `maef-builder`/`maef-guardian` 以 OpenCode 原生 `subagent` 承载的路线**已退出主线**，仅作历史比较与兼容性回归样本。不得激活为 MAEF 主架构。MAEF 目标为由 MAEF 管理的三个独立角色 Session。本目录 JSON 保持未激活且未修改。

状态：未激活；仅 V2 官方文档形状核对和 JSON 解析，未通过本机 OpenCode/官方 config schema/权限执行实测。当前 PATH 未找到 OpenCode。本目录不是新项目初始化器。

`opencode.json` 设置 maef-orchestrator 为 primary/default，maef-builder 与 maef-guardian 为 subagent；主角色仅允许调用这两个子角色。三个角色只读、不能 shell/edit；因此这是一轮团队规划试验，不能完成开发或测试执行。模型未硬编码，需要选定本机可用且支持所需工具调用的 provider/model；凭据由用户通过运行时配置，不进入项目文件。

阅读 docs/team-bootstrap.md 完成版本、模型、有效合并配置和隔离环境核验后，在隔离项目副本根目录放置此配置，再启动**新** OpenCode Session 并确认默认角色。不要和原 opencode.v2.readonly.example.json 或同名 Markdown profiles 混合激活。既有会话不因 default_agent 改变自动换角色。

把 START_PROMPT.md 交给 Orchestrator，观察真实 Builder/Guardian 子会话及其返回。子 Agent 新上下文、独立权限；只允许顺序派发是当前协调约定，硬并发限制尚未实现。全局/管理/父目录规则和插件可能影响有效行为，项目文件不能代替 OS 权限/网络限制。

正式开发需要另行评审有边界的执行配置和 B1 实现任务：Orchestrator 治理写入，Builder 业务实现写入，Guardian 独立测试/报告写入，以及实际测试命令。当前不自动放宽权限或安装/启动任何软件。
