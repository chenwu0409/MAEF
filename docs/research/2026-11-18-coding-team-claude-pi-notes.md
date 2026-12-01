# Coding Agent 团队机制调研：Claude、Pi、DeepSeek Harness

核验日期：2026-11-18。只读官网和官方仓库；没有安装、启动、调用模型或改动 MAEF 实现。本文是研究记录，不是实施授权。来源为当日在线文档及可变 main/master，不代表本机固定版本具备同样能力；未锁定发布包与提交摘要。

## 给负责人的判断

现有产品至少有三条路：主 Agent 派生专职助手；若干会话组成团队并共享任务板；外部程序直接控制多个 coding session。它们可以叠加。独立上下文不代表独立工作目录，持久聊天不代表文件回滚，工具白名单不代表操作系统隔离。MAEF 继续由宿主管运行、角色作决策有参考依据；不能因看到别人的 Team 按钮，就认定自己的恢复、安全和交付质量问题已经解决。

## Claude Code：subagent 和 Agent Teams 必须分开

官方当前有两套机制。Subagent 有自己的上下文、系统提示、工具及权限，用来把搜索、验证等局部工作移出主会话；请求仍计入同一账户限额。[Subagents 官方文档](https://code.claude.com/docs/en/sub-agents)

Agent Teams 是实验功能，默认关闭：lead 协调独立 Claude Code 实例，成员有自己的上下文，能互发消息，并通过共享任务表协调。任务领取有文件锁；邮箱写成功才报告发送成功。适合可独立推进的研究、复核、模块工作，串行依赖和同文件修改未必划算。官方明确其 token 开销更高。关键限制：SDK / 非交互 `-p` 不生成 teammate；会话恢复不恢复 in-process teammates，lead 固定，不能嵌套 team。不能把“SDK 能调 subagent”写成“SDK 已直接提供完整 Teams”。[Agent Teams 官方文档](https://code.claude.com/docs/en/agent-teams)

Claude Agent SDK 可以在 `query()` 的 `agents` 参数定义专职 subagent，也可使用文件定义；提供模型、提示、工具限制等配置。它是可编程执行底座，业务级交付规则仍需应用定义。[SDK Subagents](https://code.claude.com/docs/en/agent-sdk/subagents)

SDK 会话自动持久化，支持 continue、按 ID resume、fork。官方特别区分：恢复会话保存的是对话，并不是文件系统快照；文件回滚属于另一套 checkpoint 能力。[SDK Sessions](https://code.claude.com/docs/en/agent-sdk/sessions)

权限由 hooks、deny/ask/allow 规则、模式和 `canUseTool` 等共同处理，不能仅靠角色提示词授权。[SDK Permissions](https://code.claude.com/docs/en/agent-sdk/permissions)

## Pi：小内核，团队通过扩展和宿主组合

用户所指“Py”按后续澄清为 Pi。旧 `badlogic/pi-mono` 链接目前重定向到 `earendil-works/pi`。核心 CLI 支持多 provider/model、skills、extensions；不是默认固定三角色团队。[官方 coding-agent README](https://github.com/earendil-works/pi/tree/main/packages/coding-agent)

官方仓库自带 subagent 扩展示例：每个助手独立 `pi` 进程，提供 single、parallel、chain 三种方式，示例角色为 scout/planner/reviewer/worker；可给角色指定模型和工具，不指定模型则继承当前模型。项目级角色提示默认不自动信任。链路在失败步停止，返回错误与已发生的部分用量。该示例的子用量不自动加进父会话总用量，不能只看主窗口估算团队成本。这是可参考的扩展示例，不是完整生产编排保证。[官方 Subagent Example](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/examples/extensions/subagent/README.md)

SDK 提供 `createAgentSession`、持久化 SessionManager、prompt/steer/followUp、abort 和事件。`agent_settled` 比单个 `agent_end` 更适合宿主判断不会再自动继续；后者之后仍可能恢复或处理排队工作。宿主可显式供应 model、tools、resourceLoader，少依赖隐式全局发现。[官方 SDK](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/sdk.md)

压缩保存 CompactionEntry、保留边界和近期消息；原始条目仍在存储，下一轮模型只见摘要加保留部分。压缩不是原文无损继续。可通过扩展参与摘要，但重要任务/决策仍应另存可查资产。[官方 Compaction Reference](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/compaction.md)

## DeepSeek Harness：插件化运行时，Team 当前是任务板层

确认为 DeepSeek 官方 `deepseek-ai/deepseek-harness`，并非第三方同名封装。README 明确 developer preview、允许兼容性破坏；本调研不视为稳定替换建议。[官方仓库](https://github.com/deepseek-ai/deepseek-harness)

当前 master 的 Team 包在已有 subagent 树上增加持久共享任务板；任务以 revision 做 compare-and-set，依赖成 DAG。默认 Team off；文件 writeScopes 只是提示，成员共享 checkout，不提供跨进程协调、合并、文件锁或自动释放 owner。成员联系和恢复仍交给 subagent runtime。旧 `packages/experimental/agent-team/README.md` 路径已不存在，不能拿旧页面当当前协议。[当前 Team 包 README](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/team/agent-team/README.md)

任务状态改变不会自动唤醒等待成员，需要显式消息。运行身份以真实 Session ID 为准，历史 roster 不授予权限，任务记录可重放为客户端视图。这些设计区分了“任务板改了”和“Agent 收到可执行输入”。[Agent Teams 子系统](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/agent-team.md)

subagent 统一管理本地可继续会话与外部执行；能力标记校验请求支持情况，提供结构化输出、取消、精确 activation 清理、冷恢复和消息来源。外部执行不必支持追问；不能假设各种 backend 行为等价。名称用于模型引用，Session ID 才是路由/持久化/授权身份。[Subagent 子系统](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/subagent.md)

另有 workflow：模型写编排脚本，宿主引擎启动子 Agent；返回值区分 completed/cancelled/error，必须 dispose 等待清理。官方说明 PTC engine 无总体 elapsed deadline，不能直接借用就宣称有墙钟硬上限。[Workflow 子系统](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/workflow.md)

工具目录显示 workflow、ralph、subagent control、Team task board、worktree 都是分离插件能力。插件安装可能运行构建脚本，须有对应授权；不是 Agent 可以任意自行补能力。[官方工具目录](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/tool-catalog.md)

官方安全说明直言尚未安全审计，不可当安全或生产就绪；审批/沙箱不保证隔离，建议最小权限与一次性独立环境。[官方 Safety](https://github.com/deepseek-ai/deepseek-harness/blob/master/SAFETY.md)

## 对 MAEF 的可借鉴项（建议，不新增当前任务）

1. 固定角色资产与每次任务分开：实例化角色，再发送有边界的任务；保持目前唯一规范来源。
2. 宿主保存任务、身份、消息及恢复事实，Agent 给计划/报告；不要让 LLM 自己宣称任务板已正确持久化。
3. 默认单源码写入者；多 Builder 时先做工作区隔离、任务所有权和合并责任，不能只有多个上下文。
4. 压缩前后都从资产恢复关键约束；保留原始会话定位与精简交接，别把每轮完整日志复制给所有人。
5. 模型用量按整个团队统计；上下文分窗不会增加同一套餐的额度。
6. 可参考 Team UI、CAS 任务与显式唤醒，但先完成 MAEF 的最小真实闭环；不因此插入迁移或重新选底座。

未验证：上述线上功能在用户 Windows 环境的实际行为、当前发布包版本、额度耗尽后的恢复承诺、跨 provider 无损切换。没有将文档支持写成实测通过。
