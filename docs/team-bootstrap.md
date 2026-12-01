# MAEF Bootstrap：打开项目即进入三角色团队

> 架构对齐澄清：原始草案确定的是 MAEF Core 通过 Adapter 管理角色/Run/Session，并未确定 Builder/Guardian 必须由 OpenCode 原生 subagent 承载。本文的 primary/subagent 配置是刚提出的候选启动实验，不是已确认的最终执行拓扑。它能验证角色分工，不能单独证明 MAEF 控制平面、恢复、权限和状态治理成立。最终实现需要 Orchestrator 的派发经过 MAEF 受控执行层；原生 subagent 是否纳入该层需单独决策，不能绕过该层。当前候选保持未激活，不能按已接受架构推进编码。

状态：实施方案草案；原生能力已核对官方 V2 文档，本机未找到 OpenCode，尚未运行团队。此文件取代此前“先单 Agent、假 Runtime 闭环，再组队”的起步顺序。当前只准备方案和未激活配置，不安装工具、不运行模型、不实现应用。

## 用户入口与第一版目标
在项目中放入 MAEF Bootstrap 配置和核心上下文，打开 OpenCode，以 Orchestrator 作为主 Agent。用户只与 Orchestrator 提出目标和澄清需求；Orchestrator 自主形成任务、组织 Builder 和 Guardian，并根据验证结果组织返工。我们验证 Orchestrator 的安排和结果；不需要手工转发每张任务卡。

第一版利用 OpenCode 原生 primary/subagent 和子会话能力承载团队，再由 MAEF 补上下文装配、任务契约、受控状态、交接、证据和权限校验。不是先重写通用 Agent 执行引擎。角色是 MAEF 概念，原生 subagent 是首个承载方式；以后由 Adapter 隔离运行时差异。

## 官方能力与 MAEF 待实现内容
核对日期：2026-11-15。
| 内容 | 依据/状态 |
|---|---|
| 项目 agents 配置、default_agent、primary/subagent、父 Agent 调用指定子 Agent | [官方 Agents](https://opencode.ai/docs/agents/) 已支持；本机未测 |
| 子会话新上下文、使用自己的权限；父会话收到子 Agent 报告 | 官方 Agents 已说明；不能假定子 Agent 自动知道完整父会话 |
| 项目 opencode.json(c) 自动发现与配置合并 | [官方 Config](https://opencode.ai/docs/config/) 已支持；管理/全局/父目录配置需核对 |
| 按 action/resource/effect 控制访问与子 Agent 调用 | [官方 Permissions](https://opencode.ai/docs/permissions/) 已支持；最后匹配规则生效，不等于 OS 隔离 |
| 新建任意项目自动安装 MAEF、核对核心材料并生成团队实例 | MAEF Bootstrap 待实现；没有据此假定 OpenCode 有 MAEF init API/创建项目回调 |
| 启动即完成三个 Agent 的身份、绑定、任务状态、预算和并发硬限制 | MAEF 待实现并验收；三个 profile 文件只是角色声明 |
| 生命周期、任务契约、证据摘要、独立验收、可恢复交接与 SOP 串行写入 | MAEF 待实现；不因原生子 Agent 可用就宣称已完成 |

## 团队定义
| 角色 | 负责 | 明确边界 |
|---|---|---|
| Orchestrator | 加载核心材料、发现冲突、澄清目标、形成故事/AC/Task Contract、派发/收回、检查证据、组织返工、报告阻塞 | 不写业务实现、不改测试预期掩盖失败、不替代独立测试、不自批例外或最终验收 |
| Builder | Designer + Developer：技术设计、实现、单元/集成测试、根据审查修复 | 设计和开发是同一逻辑角色的两种任务；不能自行扩范围、改宪法/AC/安全策略 |
| Guardian | 测试设计、独立验收、回归、核心安全评估、风险复核 | 可以编写独立测试与报告；默认不改 Builder 业务实现，不自批安全豁免 |

Guardian 不能只看 Builder 的成功报告，要读 AC 和实际变更、在隔离测试环境重跑。未来 Guardian 的源码视图应只读，独立测试/报告目录可写；shell 和测试脚本可能写文件，必须用系统权限/隔离环境验证，不能只靠 edit deny 宣称安全。

三个角色从起步就定义，但无需三个都同时忙碌。首轮 Orchestrator 常驻，每次仅派发一个子任务，按 Builder→Guardian 顺序切换，通常两个会话活跃；需要第 3 个活跃会话前必须有获准的并发控制。profile 提示词只能表达顺序约定，不能提供全局硬上限。

## 核心内容入口
用户不必每次重贴全文。项目提供显式上下文索引：宪法 docs/constitution.md；需求 docs/requirements.md；规约 docs/specification.md 和 protocols.md；契约 schemas；任务 .sop/tasks.json；设计 ADR；安全模型 docs/security/threat-model.md。

Orchestrator 启动应先报告“已读取材料/版本摘要、已确认决定、冲突/缺失、当前授权、可用角色与实际能力”，不能把模板占位当成决定。派发时携带角色、目标/AC、输入路径与摘要、允许写入路径/命令、输出、测试、预算、停止条件。Builder/Guardian 都需重新读取受派任务的材料；上下文不能仅依赖父会话记忆。

## 一轮工作如何运行
1. 用户给 Orchestrator 目标；Orchestrator 核对宪法/规约/授权，提出关键缺口和可验收切片。
2. Orchestrator 给 Builder 派发 Designer 任务；Builder 提交设计与风险。
3. Guardian 评估测试可行性和核心安全；设计取舍/例外需要我们决定时，Orchestrator 汇总具体方案后暂停相关动作。
4. 已授权范围内，Orchestrator 派发 Builder 实现；Builder 提交变更摘要、测试和证据。
5. Orchestrator 把同一 AC/范围和 Builder 交付位置交给 Guardian，Guardian 独立验证并返回通过/不通过及证据。
6. 不通过则 Orchestrator 创建有范围的修复任务；建议首轮最多两轮自动返工，仍失败交人决定，不能无限循环。
7. Orchestrator 汇总当前事实和未验证项；经 SOP 受控流程推进任务。我们复核实际结果并决定是否接受。Run 成功、Guardian 通过和人类最终验收相互独立。

建议的返工轮次属于待确认运行参数；启动器实现后才可硬限制，不能声称提示词足以保证。

## 第一版最小建设范围
| 切片 | 要交付的能力 | 你我直接验收什么 |
|---|---|---|
| B0 团队识别与规划 | 固定 OpenCode/模型，主角色+两子角色，加载核心材料，委派真实独立子会话 | 只对 Orchestrator 说一次需求，它能调用 Builder/Guardian，返回设计与独立审查；当前仅可准备只读规划试验 |
| B1 项目初始化与受控执行 | 可重跑且拒绝覆盖的 MAEF Bootstrap；项目绑定、权限/预算/状态/证据门禁；正式开发配置 | 新项目能得到同一团队；缺核心文件、错误项目、未知版本或权限不足时明确阻塞；硬限制由程序/环境执行 |
| B2 首个真实建设故事 | 由该团队实现 MAEF 的一个真实小功能；完整 Designer→Developer→Guardian→返工闭环 | 我们能从外部重跑结果；预设有缺陷样本应被拦下；未通过不能写成完成 |

B0 配置是最小骨架的一部分，B1/B2 才把它变成可依赖的工程框架。假 Runtime 和故障注入仍用于测试 B1，作为工程手段而不是替代真正的多 Agent 使用体验。

## 现在具体怎样启动
1. 先核对用户实际安装的 OpenCode 路径/版本与模型配置；本次 PATH 仍未找到，不能给出“已能运行”结论。不读取凭据内容、不擅自安装。
2. 在隔离项目副本核对有效配置和官方 config schema。本项目 opencode/team-bootstrap/opencode.json 是未激活的 V2 只读规划候选；禁止把旧版/宽权限全局 profile 混入。
3. 核验后将候选放到隔离副本根目录 opencode.json；打开该副本，启动新的 Session，确认主角色是 maef-orchestrator。default_agent 不会替换已有 Session 的角色。
4. 将同目录 START_PROMPT.md 的内容交给主角色。它可委派只读 Builder/Guardian 进行 B0 规划；不允许编码、shell 或状态写入。只读试验不能证明开发链路已经通过。
5. 我们审查 B0 的真实会话与结果，然后批准范围明确的 B1 建设任务；配置有边界的 Builder/Guardian 权限及外部验收。当前轮次不自动启用写权限或开始应用开发。

本方案不假设已经存在 maef init/team start 命令；B1 获授权实现后才能提供这类自有入口。最终目标是一次项目初始化、一次入口对话，团队自主组织工作，关键决定和风险仍由人掌握。

## 验证 Orchestrator 的首轮清单
- 能识别未确认范围并只提关键问题，而不是让 Builder 猜。
- 派发包含 AC/输入/范围/证据/停止条件，子会话能独立理解任务。
- 确实调用两个不同角色的子会话，没有由自己代写 Guardian 结论。
- Guardian 提出问题时正确组织返工，不降低验收条件来“通过”。
- 拒绝缺证据的完成报告；审批、超时、权限和未知执行结果正确阻塞。
- 中断后能依据持久材料恢复或明确请求人工对账，不伪造恢复状态。

这些是待验证标准，不是本方案已经达到的能力。
## 2026-12-01 现状校正（追加，不改写 2026-11-15 的原文）

上面「状态」那一行的「本机未找到 OpenCode，尚未运行团队」，以及末尾那句「这些是待验证标准，不是本方案已经达到的能力」，都停在 2026-11-15。今天的实际情况：

- **团队已在真实轮次里跑过多轮**（run-42…run-66、meet-us 的 r4／r5）：三角色独立会话、轮内返工、证据与账本、派工的受控执行，都在真实运行里成立；发行包 beta.10／beta.11 各通过 50/50 项搬迁验证。
- **「建议首轮最多两轮自动返工」已经不是建议**：一轮内最多 **2** 次返工是**已实现的硬上限**（需求正文 AC-143），第 3 次返工请求 fail-closed 暂停（reason `rework_exhausted`）。
- **仍然成立的是这份草案的判断**：最终实现需要编排者的派发经过 MAEF 受控执行层、原生 subagent 不能绕过该层。当前承载这套工作流的**不是** OpenCode 原生 subagent，而是 MAEF 宿主（`packages/maef-orchestrator` ＋ `packages/maef-runner`）；角色会话仍是三个独立的顶层 Session。

**口径不变的部分**：本文件关于「先只做方案、不假设已存在 `maef init/team start` 命令」的自限仍然成立——那些入口是否要做、做到什么程度，仍是负责人的决定。
