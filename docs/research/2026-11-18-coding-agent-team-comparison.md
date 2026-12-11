# Coding Agent Team 调研：MAEF 可以借什么，哪些仍须自己做

日期：2026-11-18。对象经负责人澄清为 OpenCode、Claude Code / Claude Agent SDK、Codex、Deep Agents、Pi、DeepSeek Harness。只研究面向软件开发的协作路径；Deep Agents 仅取其 coding 产品与可用于 coding 的委派机制。

本文件是研究与候选建议，不是实施合同、架构变更或运行批准。未安装软件、运行目标项目、启动 Agent、调用模型、读取凭据或做 Git 写入。官方文档、源代码与维护者的产品说明属于静态证据；本轮未复跑其宣称的功能，更不等于对 MAEF 的运行验证。

## 先给负责人看的结论

**在 OpenCode 上做 coding team 有技术依据，也已有社区实现。MAEF 不必把所有东西从零再造。** 但官方的“一个主 Agent 派子 Agent”与我们选定的“三个独立会话、由宿主管理”有区别，不能把示例搬来就声称 MAEF 团队已完成。

这批项目主要有三条路线：

1. **主 Agent 带助手**：主 Agent 调用专职子 Agent，收回结果，再继续自己的工作。OpenCode 原生、Codex、Claude SDK、Pi 示例和 Deep Agents 同步委派都能看到这种做法。优点是容易启动；不自动具备独立团队的持久任务板、人工验收与未知结果恢复。
2. **有共享任务板和通信的团队**：Claude Code Agent Teams、DeepSeek Harness 的 Teams，以及部分 OpenCode 社区项目，把角色之间的任务认领、通知、报告放到明确的协作结构里。名字都叫 Team，也不代表文件隔离、恢复与权限保证相同。
3. **外部宿主驱动多个会话**：程序控制启动、发送、等待、记录、预算与恢复，LLM 负责理解与决策。MAEF 当前属于这条；OpenCode HTTP client 与社区独立会话 swarm 是直接参照，Deep Agents 异步线程也是很有价值的近似参照。

**我的建议：保留当前 MAEF 方向，完成一个小闭环；研究结果作为后续取舍依据，不插入一轮重构。** 多 Agent 的价值要用同一任务下的质量、返工、耗时和套餐消耗证明，不能只看角色数量。

## 证据与版本口径

- OpenCode 主站当前页面是 V2，但 `/docs/sdk/`、`/docs/server/`、`/docs/ecosystem/` 本次访问跳转到 V1。V1 配置或客户端例子不能当作 2.3.0 接口。当前 V2 client 页见下文。
- `dev` / `main` 和在线文档属于滚动内容；本文件的“已查到”指调研当日的文档/源码，**不声明每个特性都在本机 OpenCode 2.3.0 或所装 Codex 版本中存在**。接入前仍要固定版本、对照类型与做最小兼容验证。
- Claude / Pi / DeepSeek 的更细源码位置和限制，见同目录 `2026-11-18-coding-team-claude-pi-notes.md`。本轮未锁定这些滚动来源的提交摘要；不得把旧宣传页面与新实现拼成同一个版本。
- 下文“值得借鉴”是评估意见；“官方说明”不等于本轮实测，更不等于无缺陷证明。

## 1. OpenCode 官方：有分工示例，有会话接口，未查到等同 MAEF 的完整官方范例

### 确认到什么

官方 Agents 页直接提供只读 reviewer 的示例：角色正文、模型偏好、权限组成一个 profile，主 Agent 可启动它。primary 是会话主角色；subagent 在子会话中用新上下文工作并回报。**这是明确的 coding 分工示例**，不是三位独立同级队员的完整产品。角色可以配置模型；主角色选择与会话所存模型是两个概念，不能只换角色名就认为换了模型。[官方 Agents](https://opencode.ai/docs/agents/)

官方 V2 JavaScript client 提供创建会话、发送 prompt、事件订阅和本地后台服务管理的例子。事件订阅是实时流，文档明确无历史重放或自动重连；外部宿主恢复后须重新同步事实。[官方 V2 client](https://opencode.ai/docs/build/client/)

本轮查看官方文档和仓库，没有找到可以直接复用、同时实现“三个顶层独立角色 + MAEF 单一任务账本 + 人类批准 + 故障恢复 + 独立验收”的官方完整工程。这是检索范围内的结论，不是证明官方绝无此类项目。仓库内独立 Agent 协作的 feature issue 也只能作为需求讨论，不能算已发布能力。[官方仓库中的协作需求讨论](https://github.com/anomalyco/opencode/issues/57191)

### MAEF 可以借什么

- 用官方原生能力承载会话、模型、工具和消息；MAEF 补任务合同、角色交接、验收与恢复。
- profile 与模型参数显式区分；团队本轮统一模型也必须进真实原生参数，而不是仅写在提示词里。
- 断连先查会话/消息/运行记录，不把“没收到事件”当作“没有发生”。

### 关于压缩

官方 V2 文档明确压缩有损，保留摘要与近期内容，旧消息仍存储；固定指令和工具定义占满窗口时，压缩也无法解决。它提供保留近期内容与摘要模型等配置，但本轮未核实这些选项在本机固定版本中的每项行为。[官方 Compaction](https://opencode.ai/docs/compaction/)

这支持我们把原始交付物和决策落盘，但不支持“有压缩就不会丢关键信息”的承诺。

## 2. Claude Code / Claude Agent SDK：必须分清两种协作

Claude Code 的 Agent Teams 与普通 subagents 是两种机制：前者面向可互相通信、共享任务的独立队员；后者主要是主 Agent 委派后收结果。Teams 当前官方文档仍标实验性；SDK 能力不应直接套用 Teams 的产品描述。详见配套笔记的官方来源与逐项限制。[官方 Agent Teams](https://code.claude.com/docs/en/agent-teams)、[官方 SDK subagents](https://code.claude.com/docs/en/agent-sdk/subagents)

**评估**：Teams 的任务认领、队员消息、主负责人协调很贴近我们要的组织方式；SDK 的角色定义、工具边界与结构化结果适合作为接口参考。不能因 CLI 有 Teams 就认为 SDK 自动替我们提供完整同级团队。

对 MAEF 的启发：Orchestrator 是负责组织工作的 Agent；具体启动、交付和状态仍由运行程序承载。保留每个角色自己的上下文，但不要让每位成员重复读完全部历史。

## 3. Codex：主线程组织子线程；多个写入任务要另外管理文件工作区

官方 subagents 文档说明，主线程可派发、跟进、等待和收集子 Agent；建议先并行做阅读、探索、测试与分析，提醒多方同时修改代码会产生冲突。子线程承担噪声较多的工作，给主线程回摘要；这能减轻主上下文污染，但总 token 使用可能增加。[官方 Subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents)

官方 worktrees 将多个聊天的文件修改分到各自 checkout，底层仍共享 Git 历史。它解决文件互相踩踏，不是 OS 安全隔离，也不是把团队任务验收自动做完。[官方 Worktrees](https://learn.chatgpt.com/docs/environments/git-worktrees)

官方 App Server 将 thread、turn、事件、错误和批准作为可供客户端处理的协议。它能区分 contextWindowExceeded 与 usageLimitExceeded；可借鉴“明确状态和事件，由程序呈现给人”的思路，不能据此认为 OpenCode 同名 API 或套餐查询存在。[官方 App Server](https://learn.chatgpt.com/docs/app-server)

**评估**：MAEF 近期继续一个 Builder 写源码、Guardian 读和验证，最符合控制复杂度的目标。以后多个 Builder 才引入任务作用域不相交与独立 worktree；不会因为换成 worktree 就自动没有合并风险。

## 4. Deep Agents：最值得借鉴的是上下文与运行状态分离

这里指 LangChain 的 Deep Agents。它是可泛用的 harness，因此只把官方 coding 入口 **Deep Agents Code (`dcode`)** 和相关协作机制纳入 coding 比较。Code 官方提供模型切换、skills、持久记忆、子任务、审批和压缩的产品说明。[Deep Agents Code](https://docs.langchain.com/oss/deepagents/code/overview)

同步 subagent 使用专门的说明、工具和模型，详细中间工作不全部回灌主 Agent；一般由主 Agent 等它返回结果。异步 subagent 则有自己的服务器线程，可更新、取消和检查，适合长任务。二者不是简单改一个 parallel 开关。[同步 Subagents](https://docs.langchain.com/oss/python/deepagents/subagents)、[异步 Subagents](https://docs.langchain.com/oss/python/deepagents/async-subagents)

**很关键的设计**：异步任务的 id、状态等放在单独的 `async_tasks` 状态通道，而非只存在工具消息里，官方直接解释这是为了防止多次压缩后丢掉任务身份。异步执行需要相应 Agent Server / Agent Protocol 环境，不能当作任意本地 SDK 自动具备的后台服务。[异步任务状态说明](https://docs.langchain.com/oss/python/deepagents/async-subagents)

长工具内容可转存文件并留下检索指针；skills 分层加载，先名称和描述、用到时才读正文与资料。人工暂停/恢复需 checkpointer，文档中的内存示例不等于跨进程持久恢复，生产存储仍须自行选择。[Context engineering](https://docs.langchain.com/oss/python/deepagents/context-engineering)、[Skills](https://docs.langchain.com/oss/python/deepagents/skills)、[Human-in-the-loop](https://docs.langchain.com/oss/python/deepagents/human-in-the-loop)

**评估**：这些思想可以留在 MAEF 的 TypeScript/OpenCode 方案里实现，不代表要引入 LangChain 或改技术栈。任务、批准、版本、派发身份是程序状态；聊天摘要只是帮助下一位 Agent 看懂状态的材料。

## 5. Pi：小内核，把协作做成扩展

Pi 官方项目采取可扩展的 coding agent 路线。官方 subagent 示例由扩展启动独立 Pi 子进程，演示单任务、并行、链式执行；这是官方示例，不是内核默认已经配置完整研发团队。源码与上下文/压缩口径见配套笔记。[官方 Pi](https://github.com/earendil-works/pi)

**评估**：值得借鉴的是小接口和少量固定工具、明确的任务输入输出。不要把任何专业 Agent 都扩成长期持有全项目历史的“大 Agent”。MAEF 的三类职责可以保持稳定，实例与任务按需建立。对当前主线的直接代码复用价值低于同为 OpenCode 的社区项目。

## 6. DeepSeek Harness：团队任务板建立在执行运行时之上

DeepSeek 官方 Harness 基于插件架构，有 coding 与团队协作入口；当前源码的 Teams 与旧实验性页面有演进差异。配套笔记按当日源码检查共享任务、认领、通信、checkout 与恢复限制，不能把旧截图当新保证。[官方产品](https://www.deepseek.com/harness/en/)、[官方仓库](https://github.com/deepseek-ai/deepseek-harness)

当前 Team 包是在已有 subagent 树上加持久任务板，支持 revision 条件更新与依赖；不是 MAEF 的三个独立顶层会话。成员共享 checkout，writeScopes 只是提示，任务变化不自动唤醒队员，也不自动释放 owner。所以上层“有任务板”与底层“正确执行和恢复”确实是两件事。[当前 Team 包](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/team/agent-team/README.md)、[Team 子系统](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/agent-team.md)

**评估**：任务板的认领/状态比较交换、插件化能力、报告与文件位置很有价值；它不自动证明同一目录内多个写入者安全，也不证明进程崩溃后 owner 必然被正确释放。应学习其接口和取舍，而非只照搬“Agent Teams”名字。

## 7. 更直接的参照：OpenCode 社区项目

这些是项目维护者的源码/说明，**不是 OpenCode 官方功能**；本轮不安装、不审计其全量安全、不验证 2.3.0 兼容。

### 7.1 ZaxbyHub/opencode-swarm：研发流程最接近

项目定位为 architect 组织 coder、reviewer、测试、安全等分工；强调阶段门禁、保存 `.swarm/` 状态，允许并行写入时使用不相交作用域与独立 worktree。README 还描述上下文预算与技能治理。这些是维护者宣称的机制，不把“生产可用”宣传当测试结论。[项目 README](https://github.com/ZaxbyHub/opencode-swarm)

**候选借鉴**：有明确验收与返工上限的 coding 流程、不同职责分别报告、失败经验回流。先研究小模块，不引入它的完整角色阵容或安装器修改全局配置。

### 7.2 ibraheem-111/opencode-swarm：承载结构最接近

注意这是另一个同名项目。README 描述外部 orchestrator 经 SDK HTTP API，为每位 Agent 建会话；SQLite 存消息、共享记忆与状态，支持中断后 resume。其费用上限是按报告成本触发的软限制，cost=0 的 provider 不会触发，且说明自动重试部分错误。**这几项恰好不能直接拿来当 MAEF 的安全保证**。[项目 README](https://github.com/ibraheem-111/opencode-swarm)

**候选借鉴**：会话到角色映射、队员信箱、事件日志、共享状态、从另一个入口查询。未知发送不自动重发、人工扩预算、批准与凭据约束仍须按 MAEF 自己的合同处理。

### 7.3 Oh My OpenCode：需要先确认改名后的当前形态

本次访问原维护者 `code-yeongyu/oh-my-opencode` 跳转到 `code-yeongyu/oh-my-openagent`。搜索结果里许多旧 fork 仍展示 Sisyphus/Prometheus 老架构，不能把 fork 旧说明当作当前官方代码。因此本轮只记为候选，不据旧页面断言当前运行机制，也不推荐直接安装。[当前跳转目标](https://github.com/code-yeongyu/oh-my-openagent)

## 8. 对照 MAEF：已有方向是否合理

| MAEF 的选择 | 外部参照 | 本轮判断 |
|---|---|---|
| 宿主管进程/会话/状态，Orchestrator管理解与决策 | OpenCode client、Codex App Server、外部 swarm | 合理。LLM不是可靠的进程监管器 |
| 独立会话而非必须 native 子 Agent | Claude Teams、Deep Agents异步线程、独立会话swarm | 是可行路线，但实现代价高于普通subagent |
| 唯一底座、按角色实例化 | profile/system/agent定义与skills | 合理。我们的一份资产/批准/摘要机制属于自身治理设计，不能宣称别家全都如此 |
| `.sop/tasks.json`唯一任务账本 | 各产品共享任务板/状态通道 | 合理；未来运行索引只能引用任务，不再另起一份可编辑状态 |
| Builder交付、Guardian独立核查 | coding swarm分工、只读reviewer | 合理；不同角色名不保证独立，仍须同一产物和具体证据 |
| 限额暂停，请负责人决定 | HITL/错误事件/成本软刹车 | 合理；暂停应保留可恢复状态，不能把额度耗尽当作任务完成 |
| 先单Builder，再多Builder | Codex写入冲突提示、worktree隔离 | 合理；目前无需先做复杂并行执行器 |

这里是设计比较，不是对现有 MAEF 代码通过验收的补充声明。run-02 的阻塞、已有评审ID和批准要求保持原状。

## 9. 上下文与套餐：真正能改进什么

**各角色有自己的上下文，不代表各自有独立的套餐额度。** 若共用账号/通路，是否共享窗口要按 provider 套餐事实判断；多开三个 Agent 没有任何本轮来源能证明会把五小时可用额度变成三倍。我们也没有据这些文档核实 MiniMax 的实际扣量公式。

**拆 Agent 可能减少主会话的噪声，也可能增加总消耗。** 重复加载规约、全量报告广播、多个角色来回确认、自动重试和压缩本身都可能增加请求。不能承诺多 Agent 一定更省钱。[Codex 对额外消耗与主上下文的说明](https://learn.chatgpt.com/docs/agent-configuration/subagents)、[Deep Agents 对上下文隔离的说明](https://docs.langchain.com/oss/python/deepagents/subagents)

对 MAEF 的候选改进，按价值排序：

1. **恢复靠事实包**：任务ID、固定约束引用、代码快照、已完成/待做、原始报告位置、已派发消息键、未知副作用、剩余额度。摘要不能覆盖权威记录。
2. **资料按需给**：共同底线+本角色规范固定；只给本任务相关设计与差异。日志和大文件留存，传摘要和可定位指针。
3. **任务做小**：每次要求一个可验收交付物；达到交付标准就汇报，而不是按每几分钟报完整历史。
4. **计量分开**：主上下文占用、输入/输出/缓存tokens、逻辑派发次数、已知费用、套餐剩余/恢复时间分别展示；未知就未知。
5. **换模型先交接**：保存状态、查清在途请求、绑定新模型后重新加载必要事实。任何加价/provider变更沿用人类决策规则。

这些记为后续候选，不把它们全塞进当前真实三角色无工具演练。

## 10. 后续如何把这份研究用起来

**现在**：继续当前执行器有限修复及 run-02 的复核/批准，不改团队拓扑、不安装上述项目、不新增通用框架。

**闭环跑通后**：从已存在需求池挑一个小项，优先“交付正文完整性检查”或“恢复事实包”，由 MAEF 团队自己实施，保留人工验收。做同任务单 Agent 对照，记录可核对结果、返工次数、墙钟和provider用量，成本未知不记零。

**再往后**：把消息信箱、skills最小集合、模型选择、上下文恢复、并行工作区逐项拆合同。此文件不重复创建任务状态；正式排期仍进唯一任务账本。

选择复用方案前，另核对许可证、固定发行版、实际API、Windows兼容、全局配置副作用、失败恢复与成本口径。本轮没有这些项目的实测选型结论，因此不建议现在替换OpenCode或重写MAEF。
