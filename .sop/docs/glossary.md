# 领域术语

> 用法：术语冲突、多实体或多人/Agent 协作时使用。先查需求与真实代码；概念统一后再约定名称，避免无目的全库改名。

## 实体与命名
| 业务名称 | 定义/职责 | 代码名称与位置 | 旧别名/迁移策略 |
|---|---|---|---|
| 项目 | 经用户确认允许根目录后注册的隔离工作对象，有 MAEF project_id；不等同 OpenCode 原生 projectID | Project；实际代码在实施任务指定 | 两种 ID 分开持久化，不按目录名猜测身份 |
| 团队实例 | 项目当前活动模式及角色绑定；simple 为普通单角色，team 为三角色 | Instance/RoleBinding | 不等同原生 subagent 树 |
| 初始化操作 | 一次持久化的初始化工作及步骤进度；重复请求可返回既有 operation | InitializationOperation | 不等同工程故事完成 |
| 请求 | GUI/CLI 发给同一核心的输入，具有请求 key 与内容摘要 | Request | 请求 key 不代替项目活动实例唯一约束 |
| 角色 | Orchestrator 组织；Builder=Designer+Developer；Guardian=独立测试/核心安全 | Role | 独立角色不要求独立进程或不同模型 |
| Session | 原生执行会话，由 Adapter 绑定角色和项目；团队成员不得是派生子会话 | NativeSession | 原生字段只留在 Adapter/绑定边界，不流入 Core 契约 |
| 会话 ID | 每个角色会话在创建前生成并与 intent 一起落盘的原生会话标识，用作精确回读与重连的查找键 | steps.native_session_id / role_bindings.session_id | 是记录引用，不是凭据、不是来源认证；不重新生成，不编入凭据 |
| 会话绑定证据 | 精确回读后确认的角色、目录、顶层关系、互异 ID 与原生项目 ID/创建时间等有界事实 | bindingStatus / nativeProjectId / nativeCreatedAt | 只支撑本实例的一致性核对，不证明数据库唯一性 |
| 持久数据实例身份 | 某个原生运行时正在服务的持久数据库的唯一身份 | 无（Adapter 恒报 `unproven`） | 公开 2.3.0 契约不提供；本地开发阶段不承诺检测换库/还原/回滚 |

## 关系与状态
一个项目最多一个活动初始化/实例，覆盖 mode；partial 和未知结果不释放名额。一个实例绑定一个普通 Session 或三个独立角色 Session。操作状态 pending/in_progress/succeeded/partial/failed/reconciliation_required；步骤状态 not_started/in_progress/completed/explicitly_failed/unknown。详见 design.md，不在术语表复制状态转换。

## 配置与契约引用
schemas/ 是契约唯一来源；requirements.md 是需求/AC 正文，tasks.json 是工程状态权威。Core 的用户级控制令牌与 OpenCode 服务认证不同；两者都不记录值。Core 持久身份、Core 进程启动代次和 OpenCode 数据实例分别校验；URL/PID/版本不是持久数据身份。当前版本把三者拆开表述：Core store_id（持久身份）、epoch（启动代次）、原生会话绑定证据（记录级核对）；原生持久数据实例身份按 BR-08 记为未提供。

## 冲突与决定
原生 subagent 起步、GUI 后置及 single_agent 模式字段是旧提案，已被独立三实例、GUI 首选/Terminal 兜底、simple/team 取代。查询成功不是 Agent 完成；Run succeeded 不是 SOP task done。当前无新的术语冲突；实现发现新冲突先报告，不新增同义字段。
