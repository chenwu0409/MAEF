# MAEF B1 初始化设计 — 负责人复核稿

2026-11-16。设计已具体化，尚未 approved，无应用实现。B1 先完成 Core/Adapter/CLI，再由薄 GUI 接同一 Core；最终故事仍需两入口全部验收。不是另一份总体规划。

## 架构与模块
用户→GUI/CLI→独立本地 MAEF Core→OpenCode Adapter→原生顶层 Session；Core→本地 SQLite。GUI 不宿主 Core、不直写 DB、不自行建 Session。Core 不引用原生 Session 类型。

Core Interface 只暴露项目注册、初始化、查询、对账/显式恢复、info/受控停止。内部负责授权、去重、项目活动实例唯一性、步骤 intent、事务与恢复；调用者不自行拼状态和锁。

代码职责为 packages/maef-core（含本地控制入口/存储）、maef-adapter-opencode、maef-cli、maef-gui（后段薄 GUI 切片），桌面面板插件在 `plugins/maef-desktop-panel`（独立 npm 包，不进 pnpm 工作区，避免污染主仓依赖锁）；不再叫 GUI probe，不拷贝 B0 的固定绑定。契约在根 schemas 唯一维护，测试在包内 tests 和根 tests/integration；按具体实施创建文件，不预建空架构。

薄 GUI 切片（2026-11-16 实施）：`packages/maef-gui` 无第三方依赖，分为纯读模型（view-model.ts）、共享渲染器（render.ts）、与 Node 无关的 HTTP 半部（core-http.ts）与发现记录半部（discovery.ts），以及 Node 侧的读取器入口（reader.ts）。读模型只投影控制 API 已有的载荷（project/operation/binding/core），未确认的值一律显式标记 unknown，不臆造状态；当前 binding 的 `reconciliation_required` 优先于历史 operation 的 `succeeded`，绑定处于待核对时界面不显示 ready。HTTP 半部只发 GET，请求前校验发现记录与 `/v1/info` 的 store/epoch 一致性，拒绝陈旧记录。CLI 的 `maef status --format text` 与桌面面板用同一个读模型和同一个渲染器，因此**相同输入**渲染出相同文本；两者的取数路径不同（CLI 走自己的控制客户端，桌面面板走主进程桥接），这是渲染一致性的保证，不是取数一致性的保证。

桌面面板的凭据与网络访问只在主进程（2026-11-16 实施）：`plugins/maef-desktop-panel` 用 Solid JSX + `@opencode/plugin/gui` 2.3.0，产物 `dist/gui-experimental.cjs`（dist 为产物，不入 Git）。插件的 `main` 半部经 `ctx.provide(Ipc)` 提供一个受限桥接，`setup` 半部经 `ctx.main(Ipc)` 调用它；桥接只有一个方法、只有一个入参（**当前会话 ID**，不接受目录、不接受项目 ID），没有文件、URL、请求头或通用 HTTP 代理能力。发现记录、token 读取与全部 HTTP 请求都在主进程；窗口只收到当前项目的一份脱敏状态，不含 token、不含其他项目清单。面板只读：它不宿主 Core、不建 Session、不派发任务、不写库。窗口侧同步捕获当前会话 ID，切换即清空旧数据与时间戳，用请求代次拒绝晚到结果，并随宿主卸载/禁用取消；token 不进 UI、不进日志、不进任何离开主进程的文本。

桌面面板的项目授权与目录映射（2026-11-16 评审修复轮实施）：**项目不能由窗口的请求决定**。主进程用应用自己的 OpenCode server（`ctx.serverEndpoints.get("sidecar")`）读 `GET /api/session/{sessionID}`，取 `SessionInfo.location.directory` 作为该会话的真实目录（窗口只能提供会话 ID，提供目录或项目 ID 一律不是入参）；随后按**嵌套规则**把目录映射到注册项目——先匹配 realpath 后**完全相等**的项目根；否则取包含该目录的**最具体（最长）**项目根；同一长度出现多个候选即**歧义并拒绝**；**注册顺序永不参与判定**。最后应用**人工授权的项目范围文件**（`~/.maef/panel-scope.json`，形如 `{"projects":["<projectId>"]}`）：文件缺失或非法即**一条都不授权**（失败关闭），未列入范围的项目返回 `unauthorized` 且不读其团队状态。该范围文件只由人写入，面板与窗口都不写；窗口不能自证授权，因此"窗口声称别的项目"必然被拒。主进程在身份校验后仍会做一次 `GET /v1/projects` 元数据查询用于目录→项目映射（该清单不离开主进程），未注册目录不读团队状态——诚实说法是**不是零请求**。

## 契约与状态
| 接口/行为 | 输入及约束 | 成功输出 | 错误/权限 | 副作用/幂等/兼容性 | AC/权威定义 |
|---|---|---|---|---|---|
| registerProject | 已认证、用户确认允许的绝对目录，realpath/权限校验 | project_id 与根绑定 | PATH_INVALID/POLICY_DENIED | 只登记，不调用 OpenCode | AC-027…029 |
| initialize | project_id、simple/team、client_request_id | 原/新 operation 与实例及步骤 | CONFLICT/MODE_CONFLICT/CAPABILITY_UNAVAILABLE | intent 先落盘（含每角色唯一原生会话 ID），再调用 Adapter；同项目唯一活动名额 | AC-015…022 |
| get/reconcile/resume | 已授权项目/操作；resume 为显式动作 | 已知结果或明确待对账 | 绑定/摘要/证据不符拒绝 | 未知结果不重发，只按已落盘 ID 精确回读收敛；恢复只续明确未成功步 | AC-021…024 |
| info/stop | 本 Core 身份/认证、显式停止 | 持久身份/启动代次、安全退出结果 | 错令牌/错实例拒绝 | 不停止 OpenCode、不删除 Session/DB | AC-031 |

表中是 MAEF 自有行为，不是同名原生 API。实施者在根 schemas 为命令/响应建立必要契约；已有七份提案 Schema 不等于已实现状态机。

操作状态 pending→in_progress；in_progress→succeeded（全部完成落盘）、partial（部分完成且其余明确失败）、failed（无成功且无未知）、reconciliation_required（任一未知，优先）。partial 经显式 resume 回 in_progress；未知经可靠对账可转 succeeded/partial/failed 或保持未知，不能自动重发。步骤为 not_started/in_progress/completed/explicitly_failed/unknown；simple 仅 ordinary_agent，team 为三角色。终态不原地改写，保留历史。

请求键 (project_id,client_request_id)，有效请求内容含 mode 等并参与摘要。先判断同 key 异内容冲突，再处理活动实例：不同 key/同 mode 返回原实例和原 operation；另一 mode 报 MODE_CONFLICT。partial/unknown 仍占名额。

## 数据与迁移
实体是 CoreStoreIdentity、Project、Request、InitializationOperation、RoleStep/Intent、RoleBinding、追加审计记录，细节见 data-migrations.md。工程故事状态不写入运行库。

单 Core 写入与执行初始化队列，加 DB 唯一约束和 Core 单实例锁，不能只用单进程内存互斥。SQLite 不假定有 PostgreSQL 式行锁；外部网络调用不长期占用写事务。更新核对操作/启动代次，防止旧执行者晚到响应覆盖恢复结果。

创建前原子记录 intent/in_progress，每个角色同时生成并落盘一个唯一原生会话 ID（`ses_` 前缀、随机、不含凭据），再调用 Adapter 以该 ID 创建；拿到返回后先核对返回记录本身（重复 ID 会返回既有记录，不保证采用新参数），再做精确回读，只有角色、目录、顶层关系、互异 ID 全部相符才原子提交绑定与 completed。未确认 intent 崩溃后即为未知，除非可靠证明未发出；过期租约不等于可重发。未知步骤只能按已落盘 ID 回读收敛（存在且一致才算确认）；找不到、不可用或不一致一律保持 reconciliation_required。收敛时区分两种占用：同一原生 ID 已绑定到**其他角色**时拒绝接管，步骤保持待对账；同一原生 ID 已是**本角色自己的绑定**时不视为冲突，而是把已落盘绑定作为基线与 live 记录逐项核对（角色、目录、顶层关系，以及已确认且非空的 `nativeProjectId`/`nativeCreatedAt`），核对通过后只回读收敛、不重建、不新增副作用，核对不通过仍保持待对账。第一次未知创建没有基线时不捏造基线值。原生关联/幂等能力已按 2.3.0 固定源码与隔离实测核对：重复 ID 创建返回既有记录。禁止同名猜测。

迁移首先仅面向新合成 DB。区分 Core store_id、每次启动 epoch、OpenCode Session 数据实例。URL/版本/PID 不当永久身份；原生数据归属无法核实就拒绝旧绑定恢复。binding_digest 只做一致性核对，不提供来源认证。本地开发阶段不承诺检测完整数据库复制、备份还原或历史回滚（BR-08），根契约显式区分“会话绑定证据”与“未提供的持久数据实例身份”，后者状态恒为 `unproven`。

## 外部依赖
| 依赖/用途 | 官方契约/版本/核验日期 | 鉴权配置名 | 超时/限额 | 重试条件/幂等/降级 | 实测与未验证 |
|---|---|---|---|---|---|
| OpenCode 2.3.0 | 官方 /api、本机类型及 B0 实测；会话 ID 约束与重复 ID 语义按固定上游源码核对（`packages/schema/src/session-id.ts`、`packages/core/src/session.ts`），并由 2026-11-16 隔离实验实测复现 | 受控运行时认证，不复制/输出密码 | 每步超时、操作总预算 | 查询可有限重试；未知创建不重试、不降级 subagent | 隔离实例实测：创建/回读/重复 ID/换库 404 均已复现；薄 GUI 读模型与面板插件已实现，桌面加载仍未运行 |
| Fastify 候选 | 官方当前受维护且兼容 Node 的精确版本 | MAEF 控制令牌 | 大小/超时限制、仅回环 | 未认证拒绝，不凭 localhost 授权 | 安装与真实入口待验证 |
| SQLite/better-sqlite3 候选 | 官方维护/修复版本与 Windows/Node 支持核验后精确锁 | 本地 OS 权限 | 有界 busy/事务 | 迁移失败停止，不静默退回实验 node:sqlite | 驱动、嵌入 SQLite 版本、恢复未实测 |
| TS/Node/pnpm 与测试/契约库 | 已观测 5.9.3/24.13.0/9.15.9；新增库官方兼容后固定 | 无应用凭据 | 冻结安装不改锁 | 不全局升级绕过问题 | 仅最小 TS 环境已冻结安装 |

首段不调用模型、不派发工具。原生会话创建只用于本任务合成目标；不能宣称在 B1 已验证 Designer/Developer/Guardian 专业能力。

## 目标平台与构建边界
适用于小程序、浏览器、移动端、桌面端、插件、游戏引擎和其他有独立编译/打包器的项目；纯脚本项目写“不适用”及理由。

| 项目 | 事实/决定 | 核验方式与结果 |
|---|---|---|
| 目标平台/版本/入口配置 | Windows 本地 Core/CLI；Desktop 2.3.0 面板插件（`plugins/maef-desktop-panel`） | 面板 bundle 本地构建通过；加载到用户 Desktop 需全局插件注册，未授权、未运行 |
| 平台实际扫描的源码根目录 | 正式 packages 源码与构建清单，不含缓存/lab/证据 | 实施时按真实文件维护 source_paths，禁止指向尚不存在路径 |
| 保留目录/文件名及忽略/包含规则 | dist/build 为产物；node_modules/.maef/work 为依赖/缓存；DB/token 不入 Git/包 | 核对真实产物清单，本次不发布 |
| 真实编译/打包入口 | 实现者建立真正 TS/插件构建与单独类型检查 | 主仓 `tsc -b` 覆盖 packages（含 maef-gui）；面板为独立 npm 包，用官方 `@opencode/plugin/gui/vite` 构建 |
| 尚未执行的平台验证 | CLI→HTTP→Core→SQLite→真实 OpenCode；桌面插件加载、真实团队创建验收、退出恢复 | 实施未授权均为未运行；桌面加载需负责人批准全局插件注册，真实团队创建需负责人明确实例与新预算 |

Core 使用任务指定的运行目录保存发现信息/私有令牌，访问限当前用户；GUI 经受限主进程桥接，不把 token 交给模型、renderer 存储、URL 或控制台。只监听 127.0.0.1，拒绝未授权/未知 Origin，CORS 不代替鉴权。Desktop 关闭不杀 Core；重复启动返回已核验实例或冲突，不起第二写入者。显式 stop 先持久化在途状态，绝不停止用户 OpenCode 服务。

## 质量与验证
| NFR/风险 | 设计措施 | 验证方法/测试位置 | 接受标准 |
|---|---|---|---|
| 一致性/恢复 | intent+事务/唯一约束+启动代次检查 | 可控 Adapter 故障/延迟、真实存储重启、多进程重复 | 一组实例，未知不自动重发，副作用计数可核对 |
| 跨层路径 | 双入口走独立 Core 和真实 DB/Adapter | CLI→真实 HTTP→SQLite→OpenCode 实测，后段 GUI | Fake 不替代真实路径，不能复用 B0 ID 假装产品初始化 |
| GUI/CLI 一致 | 同一读模型 + 同一渲染器，GUI 只读 | 合成数据单测 + 对同一可控 Core 比对面板与 CLI 文本一致 | 面板与命令行逐字一致；未确认值显式 unknown |
| 授权/项目 | realpath、显式注册、token、严格契约 | 错 token/未知字段/跨项目/junction/过期响应 | 拒绝时 Runtime 未调用，无秘密回显 |
| 交付可信 | 外部复跑、范围/来源绑定 | 类型检查、单元/契约/集成、冻结安装与产物/证据摘要 | 实测数量/失败/跳过/范围齐全；最终全量 verify |

Fake 可模拟“创建成功响应丢失”和本地提交失败，但需证明 Fake 已产生一次外部副作用、重试被禁止。真实 OpenCode 集成至少覆盖实际创建/查询/绑定；不故障注入日常服务、不删除已有 Session。详细威胁见 risk.md。

真实原生验证在 `scripts/b1-session-binding-lab.mjs`：自建隔离运行时（独立 XDG/OPENCODE_DB/合成密码/回环端口）跑真实 CLI→HTTP→Core→SQLite→OpenCode 链路，断言 ID 已落盘且互异、重复初始化不增会话、Core 与原生重启后按原 ID 重连、重复 ID 创建不新建记录、换数据域 404 不新建。证据在 `.sop/evidence/b1-session-binding/`。

该实验脚本自身受以下约束（2026-11-16 评审修复轮实现）：

- **会话预算跨运行持久化**：账本在 `.sop/evidence/b1-session-binding/budget.json`，跨 run-id、跨失败、跨重跑共用；创建意图在第一次原生写入之前先占额度，清理不退还；额度耗尽、账本缺失且无法由既有证据重建、或账本损坏时，在任何原生写入之前拒绝运行（退出码 3）。上限为整轮累计 4 个唯一原生会话，跨所有数据根。
- **退出码不得被覆盖**：失败检查、异常、不能确认的清理都非零退出（0 成功 / 1 检查失败或异常 / 2 清理未确认 / 3 拒绝），外层不再用 `code ?? 0` 覆盖失败码；证据文件的 `result` 字段与退出码一致。
- **清理结论必须真实**：等待进程真实退出、核对拟删目录的解析后绝对路径与 realpath 边界之后才删除，实际删除确认后才写“已删除”；未知或失败如实记录并保留证据。
- **子进程环境隔离**：子进程只继承固定白名单中的普通系统变量，固定原生配置/认证入口（`OPENCODE_API_KEY`、`OPENCODE_SERVER_PASSWORD`、`OPENCODE_SESSION_ID`、`OPENCODE_CONFIG*` 等）全部排除，实验自设 `OPENCODE_CONFIG_DIR`/`OPENCODE_DB`/合成密码；验证只用替身断言，不读取或输出真实凭据。

该脚本版本**未被重跑**：本轮不新增原生会话、不启动原生实验实例。既有 17 项检查只证明实际运行的旧脚本版本。

2026-11-16 复审后补齐的两项实验工具保护（仍只用替身与 `--preflight` 验证，未启动原生实例）：

- **删除前的真实路径与进程门禁**：字符串路径比较不够用，删除前对 `root`→`build`→`build/b1-session-binding-lab`→本次 run 目录逐级做 `lstat`（链接/联接点一律拒绝），再核对 realpath 仍位于项目根内；同时要求本次自建进程全部确认退出（未确认即保留数据并记录原因）。未同时满足时退出码 2，目录不删。
- **预算不可由配置替换或提高**：证据目录、账本文件与上限只允许在非原生模式（预检/测试）由环境变量指定；正常实验一律使用项目内权威账本路径，硬编码上限 4，任何账本或环境声明的更大上限都被截断到 4（账本文件本身不因此改写）。截断与被忽略的覆盖项写入证据。

## 决策与宪法对照
ADR-0002 本轮选择建议：沿用 Node/TS/pnpm，用独立回环控制进程与本地 SQLite，采用维护中的非实验驱动候选；执行者核实精确依赖与修复版本并测试后锁定。不把 node:sqlite 实验导入当批准依据。Fastify/SQLite 比纯文件增加依赖，换取统一控制入口与事务恢复；无法兼容安装先报告，不擅改架构。

C-001…003 对应模式/三独立角色；C-004 对应双入口独立核心；C-005…006 对应 Adapter/账本；C-007…010 对应身份、幂等、并发与数据；C-011…014 对应真实验证、上游保护与受控自用。当前无申请例外。本稿等待负责人需求/设计确认，不批准 push、部署、生产或整体应用实施。

官方核验入口：https://fastify.dev/docs/latest/Reference/LTS/ 、https://github.com/WiseLibs/better-sqlite3 、https://sqlite.org/wal.html 、https://opencode.ai/docs/api 。文档依据不等于本机实现证据。

## 2026-11-16 追加：最小三角色工作流替身包（packages/maef-orchestrator）

依据：负责人转交的实施合同 `docs/tasks/MAEF-work-loop-fake-implementation.md`（本节只登记该合同范围内的实现事实，不扩大到真实三角色、原生消息通路、提交或发布）。

- **包与边界**：新包 `packages/maef-orchestrator` 实现「单任务、三角色、串行、可持久化、可恢复」的工作流宿主。宿主只通过**本包自己的窄接口 `WorkLoopPort`**（`send`、按消息键精确查询输入、分页读消息、可观测执行状态）与外部交互，**不扩展 `SessionAdapter`**、不新增任何可调用的原生消息通路；原生适配留待后续单独授权与预算。本轮**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、用户会话盘点 0**。
- **职责分离**：宿主只写三种信封（`contract`、`control`（只引用报告）、`assignment`），**永不自己撰写复核或返工任务文本**；下一次派发必须来自 Orchestrator 的结构化 `dispatch` / `pause` / `summarize` 决策。Builder/Guardian 报告必须来自各自独立角色的输出，模型文本不能代签另一角色或人类批准。机器运行结束与人类验收分离，不生成 ACCEPTED/approved。
- **策略与范围**：目标文件、命令、网络必须是**人给任务策略**的子集，整份范围逐项校验（任一越界即拒绝该决策），未知字段、来源角色不符、引用过期、run/task 不匹配一并拒绝。授权集合的语义是**人批准的项目集合授权**，不是宿主证明当前选中 Session；集合内可能查询其他获准会话，未列项目一律拒绝。人工范围文件 `~/.maef/panel-scope.json` 缺失或非法即**一条都不授权**（失败关闭），该文件只由人写入。
- **持久化与排他**：唯一权威运行库是宿主显式传入的受控私有目录下的 `work-loop.db`（better-sqlite3），另有 `work-loop.lock`；`.sop/evidence/` 只是脱敏导出与测试证据，`run.json` 是导出物而非并行账本。本轮只在合成临时目录创建，不触碰 `~/.maef`、不改现有 Core DB。排他由**数据库约束**保证（一个项目一个活动运行、一个 Session 一个未完成派发、`work_loop_sessions` 主键保证一个 Session 一个 owner），跨 run-id、跨进程成立；生命周期排他**复用 `@maef/core` 的 `CoreInstanceLock`**（直接调用，不复制、不以死亡 PID 删除锁、不以 PID/URL 充当身份），**先取得权威库写入所有权再读恢复状态**。
- **纪元与恢复**：执行代次（`owner_epoch`）写入前断言所有权，陈旧代次写入返回 `STALE_EPOCH`；派发行携带其 owner 的纪次，因此被接管后的「已准备未发送」派发变为 unknown，**不会产生第二次 send**。派发意图、调用方消息键、目标 Session、输入/策略摘要、前序版本与预算预留**在同一次提交中落盘**，之后才调用端口。ACK 不符、超时或发送异常一律记为 UNKNOWN，恢复时**只核对、不新建键、不重发**；对账只在完整且可归属的输出上收敛。显式恢复有两条：`abandon`（关闭并交回 Orchestrator）与 `retry`（新派发、新消息键，必须先关闭旧派发）。〔**2026-11-16 修复包 1 更正**：该 `retry` 语义已取消，见下节「工作流修复包 1」〕
- **归属算法（仍为提议）**：按消息键精确定位输入，读取完整分页与明确边界；遇其他 user/synthetic/会改变执行归属的输入、并发占用、游标缺页、顺序不确定、角色或 Session 不符时**暂停而不是猜**。`finish=tool-calls`、未完成流、length/content-filter/error/unknown 终态、仅有 idle 事件都**不构成成功报告**。原生 API 能否提供同等语义保持 NOT_RUN；证明不了时真实通路必须保持禁用。
- **预算**：按**派发次数**计量（含 Orchestrator 本身，被拒绝或结果未知的发送做保守预留）；完成时预留转消耗，结果未知或被拒时已花的钱不退还，跨失败与重启不重置。合成示例：一次返工为 9 次派发（O→B→O→G→O→B→O→G→O），测试策略设 12 以留有限余量；这只是合成测试值，不构成将来真实预算的授权。墙钟与请求期限由测试时钟/短期限控制；不实现成本计量，不声称硬封顶，不实现自动换模型。
- **契约**：意图/报告/运行三份契约在根 `schemas/` 唯一维护，`examples/` 给出正例；包内自写最小 JSON-Schema 子集校验器（遇到不支持的关键字直接抛错、支持跨文件 `$ref`），不引入新的第三方依赖。新包依赖仅 `@maef/core: workspace:*` 与 `better-sqlite3: 12.11.1`，未升级任何既有第三方版本。
- **本轮事实**：替身脚本确定性可复现（直接通过 5 次派发、一次返工 9 次派发）。新增测试 100 项，根测试 260 项 / 27 文件通过；typecheck、lint、security、kit（11 schema / 11 正例 / 65 负例）与插件 typecheck/build/test 退出码均为 0。**替身通过不等于真实多 Agent 能力通过，也不等于 B1-S1 验收完成**；真实原生只读协作验证、Desktop 插件加载、真实团队创建 GUI 验收、独立 Guardian 复跑与 L3/L4 均 NOT_RUN。

## 2026-11-16 追加：工作流修复包 1（关闭评审 S1–S6 / R1–R7）

依据：负责人批准的修复合同 `docs/tasks/MAEF-work-loop-repair-1.md`；缺陷来源 `docs/reviews/MAEF-work-loop-fake-review.md`；结果 `docs/reviews/MAEF-work-loop-repair-1-result.md`。本节只登记该合同范围内的实现事实；**不扩大到真实三角色、原生消息通路、提交或发布**；本轮**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、用户会话盘点 0**。

- **范围语义重写（S1）**：`policy.ts` 不再对模型请求做前缀比对。请求值**先按自身形状校验**（拒绝绝对路径、根路径、UNC、穿越、Windows 流与歧义），**再**与授权范围做规范化比较。路径规则三态：`dir/**` 子树、`dir/*` 直接子项、裸路径精确；命令默认**完整白名单精确匹配**（拒绝串接、重定向、换行与额外参数）；主机精确匹配，除非以显式 `*.` 授予。**这里证明的是控制层拒绝，不是操作系统级工具隔离。**
- **严格契约（S6）**：自写校验器改用**自有属性**语义（`hasOwn()`），`properties`/`required`/`$ref` 指针查找一致，不再走原型链；未知 `__proto__`/`constructor` 与普通未知字段同样被拒；不支持的关键字仍失败关闭。
- **发送前 claim、代次与串行化（S2/S3/R7）**：可发送派发先在权威库用事务/CAS claim 为 `claimed`（同 epoch、run 活动）并**先落库**，之后才 `port.send`；同一运行的 advance/reconcile/resume 由进程内锁串行化；新 owner 直接 advance 旧派发**零发送**并转为 unknown（原因 `owner_changed_before_send`）；崩溃后 claimed 不当作「从未发送」重放。开放派发唯一索引重建为含 `claimed`。
- **归属重写（R4）**：输入消息 id 必须**等于调用方消息键 K**；逐条校验输出的 Session/角色/唯一 id/时间顺序；完整读取分页且游标实际参与协议；矛盾 complete/cursor、重复页、循环游标、缺页、插入他人输入一律保守暂停；**最后**一条输出定论；工具回合后有真实最终回复可接受，先 stop 后 error 暂停（`terminal_state`）。替身输入 id 忠实等于 K，并单独注入错误输入做反例。
- **三角色阶段与报告新鲜度（R2/R3）**：控制信封携带 `required_reports`（每角色最新报告），与历史 `prior_reports` 分离；决策必须逐条引用全部必需报告（否则 `invalid_intent`），引用本运行不存在的报告为 `stale_reference`。闭环闸门要求最新 Builder 报告 `delivered` + 最新 Guardian 报告 `approved`，且 Guardian 的派发意图引用了那份确切的 Builder 报告；否则 summarize 暂停 `closure_incomplete`。宿主不自己写复核或返工文本。
- **未知结果与恢复（R1）**：`retry` **被拒绝**（`RESUME_REFUSED`，零派发、零发送，事件 `dispatch.retry_refused`）；`abandon` 不改名释放：派发保持 unknown、记录暂停 `unknown_effect_accepted`、会话仍绑定本运行；新增 `continue`：仅对已暂停运行且带非空人类备注生效，为 Orchestrator 准备**新**控制派发（新消息键，不复用旧 `dispatch_id`）。预算不得自动加大。
- **一致事务与团队生命周期（S4/S5/R6）**：`start` 在**一个事务**内提交 run + 三个角色 owner + 首条派发 + 预算，冲突整体回滚、不留孤儿 active run；终态与团队释放在**一个事务**内完成，仅当本运行没有开放派发（含 unknown）时释放，同一团队随后可接下一任务。报告落盘按 `dispatch_id` 幂等（唯一索引 + 幂等插入），宿主本地提交失败后下次只写一次。
- **期限与取消（R5）**：新增 `src/deadline.ts`（`withDeadline`：AbortController + race，迟到结果丢弃）；`TaskPolicy` 增 `wallClockMs`/`requestTimeoutMs`（策略违规字段 `wall_clock`）；运行持久化 `started_at`/`deadline_at`，重启不重置；send 超时按「可能已受理」进入 unknown，**不因超时新发**；旧代次/迟到回调按代次丢弃。
- **状态收敛**：`RunState` 收敛为 `active|paused|completed|failed` 四态（删除 `terminated`），根运行契约枚举一致并新增负例固定。
- **替身忠实性**：`sendMode` 拆为 `answer`/`reject_before_accept`/`accept_lost_ack`/`hang`/`late_ack`/`wrong_ack`/`empty_ack`；移除**伪证**的 `throw` 模式（调用前抛异常无法支持「已受理后响应丢失」的结论）。首轮交付的该过强结论已在 `docs/reviews/MAEF-work-loop-fake-result.md` 文首更正并保留历史原文。
- **本轮事实**：评审 9 行复现与合同新增 6 类全部转成行为测试；根测试 **301 项 / 28 文件**通过（修复前 260 项 / 27 文件，+41），kit **11 schema / 11 正例 / 77 负例**（+12），typecheck、lint、security、插件 typecheck/build/test（52 项）退出码均为 0。更正了 4 条与合同冲突的旧断言并说明理由，未删除任何正例或旧负例。**替身层通过仍不等于真实多 Agent 能力通过，也不等于 B1-S1 验收完成**；B1-S1 保持 blocked/blocked，release 必需列表未扩大，旧 9/4 原生预算偏差原样保留未追认。

## 2026-11-17 追加：工作流修复包 2（预算、完成边界与持久阶段收口）

依据：负责人批准并转交的修复合同 `docs/tasks/MAEF-work-loop-repair-2.md`；缺陷来源 `docs/reviews/MAEF-work-loop-repair-1-review.md`（S7–S9 / R8–R12）；结果 `docs/reviews/MAEF-work-loop-repair-2-result.md`。本节只登记该合同范围内的实现事实；**不扩大到真实三角色、原生消息通路、提交或发布**；本轮**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、用户会话盘点 0**。

- **初始预算（S7）**：`store.startRun` 在**同一事务内、写入任何行之前**校验首派发成本与可用额度；`budget=0` 或成本大于额度时**不产生**运行/Session owner/派发/预留（错误 `BUDGET_EXCEEDED`，携带 `runId` 便于核对「什么都没写」）。存储入口自身守住预算：`prepareDispatch` 的额度检查移入事务；`updateRun` 拒绝 `reserved+consumed>total`；`finishRun` 拒绝仍有开放派发的运行。根运行契约的 `budget.total` 收紧为 `minimum: 1`（一条运行至少要付得起首派发）。
- **持久绝对截止贯穿全部 await（S8/R9）**：`src/deadline.ts` 增 `withDeadlineAt` 与 `remainingMs`/`deadlineSpent`；每次端口调用的上限取**请求期限与运行剩余时间的较小者**；一次读取轮次（输入查询 → 全部分页 → 执行状态 → 尾部复读）**共享同一个绝对截止**，每次 await 前后重新核对，到期后不再为下一页/下一操作重新获得完整期限。服务在**接收输出、应用意图/报告、预留派发、`finishRun` 之前**核对截止与 owner/当前状态：超期的迟到结果只记 `dispatch.late_observation` 观察并暂停 `wall_clock_exhausted`，**不推进流程、不接受流程推进、不完成并释放团队**，保留原消息键与已知/未知状态，**零自动重发**。`reconcile` 与 `advance` 使用同一门禁。重启不重置截止（`started_at`/`deadline_at` 仍在盘上）。
- **完成必须核对执行边界（R8）**：最后一条 `complete+stop` **不再是唯一充分条件**。接收前向端口确认当前执行静止/稳定边界：`running` → 等待（`role_still_running`）；`unknown`/状态读取失败或超时 → **不接受为成功**（`execution_state_unknown`）；`idle` 后再做一次**尾部复读**，若答案之后又出现新消息 → **边界不稳定**（`boundary_not_stable`）。静止只是**必要的辅助证据**，仍需输入一致、输出归属、分页完整与合法终态；**没有**改成「idle 就完成」。未静止或状态不明时**不接收报告、不生成下一派发、不释放 owner**。这是**替身协议下**的保证，原生是否提供等价稳定边界继续 NOT_RUN（见 `docs/tasks/MAEF-native-message-probe-draft.md`）。
- **本地语义转换原子且可恢复（S9/R10）**：意图、派发完成/预算结算、运行完成或暂停/下一阶段改为**一个事务**（`store.commitIntent`/`commitReport`/`commitPause`/`commitResume`，better-sqlite3 嵌套事务用 SAVEPOINT）；因此「意图落盘后 / dispatch completed 后 / finishRun 前 / pause 前 / 报告完成后下一 control 创建前」的中间状态**不再存在**，崩溃窗口被事务回滚关闭。另保留**幂等本地恢复转换** `planNext`：从已存的意图/报告重建下一步（覆盖 dispatch / summarize / pause 三个分支），只写不发送。`advance` 的 512 次上限**未调大**，但「无进展」不再伪装成推进：`planNext` 返回是否真的前进一步；运行**活跃、无开放派发、无阻塞原因**时写入 `no_progress` 暂停，给出明确阻塞。
- **输入正文与身份（R11）**：归属检查现在**必须**拿到存储中的期望正文（`expectedBody` 必填；空 ⇒ `expected_body_missing` 拒绝）；输入消息必须**逐字**等于该正文（否则 `input_body_mismatch`），且该正文必须能解码（否则 `expected_body_unreadable`，**不再「无法解码就跳过」**），并命名正确的 run/task/角色/派发（`input_run_mismatch`/`input_task_mismatch`/`input_role_mismatch`/`input_dispatch_mismatch`）。原始正文是**不可信文本**，核对它**不升级为授权**。
- **恢复请求运行时校验（R12）**：`resume` 先**严格校验**整个请求再动作：action 只能是合同枚举 `abandon|retry|continue`（未知/缺失/非字符串 ⇒ `INVALID_INPUT`，**不走 continue**）；`dispatchId`/`note` 必须是字符串；请求中**不得有**合同未命名的字段（按**自有属性**语义处理，`__proto__`/`constructor` 等一律视为未知字段）。被拒绝的请求**不写事件、不改状态、不动预算**。`retry` 继续拒绝、`abandon` 继续保留 unknown 与占用、`continue` 的人工备注与状态条件不放宽。
- **本轮事实**：评审 8 行复现（budget0 发 1→0；stop+running 被 completed→不得 completed；最终回复跨截止 completed→保留暂停/未知；汇总提交后中断 active 无工作→明确收敛）全部转成行为测试，另加 E/F 负例与多断点/分页/状态交错测试；新增 `packages/maef-orchestrator/tests/repair2.test.ts`（34 项）与一条**真实子进程**停止恢复测试（集成）。根测试 **338 项 / 29 文件**通过（修复包 1 后 301 项 / 28 文件，**+37**），kit **11 schema / 11 正例 / 80 负例**（+3），typecheck、lint、security、插件 typecheck/build/test（52 项）退出码均为 0。**替身层通过仍不等于真实多 Agent 能力通过，也不等于 B1-S1 验收完成**；B1-S1 保持 blocked/blocked，release 必需列表未扩大，旧 9/4 原生预算偏差原样保留未追认。**原生消息协议探针只写了草案**（`docs/tasks/MAEF-native-message-probe-draft.md`），**未执行、未创建原生 Session、未调用模型、未盘点会话**。

## 2026-11-17 追加：工作流输出边界补丁与原生消息探针准备

依据：负责人批准并转交的 `docs/tasks/MAEF-native-probe-preparation.md`；缺陷来源 `docs/reviews/MAEF-work-loop-repair-2-review.md`（P2-A / P2-B）；结果 `docs/reviews/MAEF-native-probe-preparation-result.md`。本节只登记该合同范围内的事实；**不扩大到真实原生调用**；本轮**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、用户会话盘点 0、真实提示 0**。

- **P2-A 尾部与主分页同一套完整性规则**：`attribution.ts` 的 `readTail` 现在与主分页一样检查「complete 与 cursor 是否自洽」——`complete=true` 且 cursor 非空 ⇒ `pagination_contradiction`；`complete=false` 且 cursor 为空 ⇒ 矛盾；`complete=false` 且无消息 ⇒ `pagination_incomplete`；**只有「消息为空 + complete=true + cursor=null」才是稳定边界**。不再因 `limit=1` 忽略矛盾。
- **P2-B 尾部观察前后复核执行状态与边界版本**：`decide` 在尾部读取**前后各观察一次**；`running` ⇒ 等待（`role_still_running`）；状态 unknown / 读取失败 / 读取超时 ⇒ **不接受为成功**（`execution_state_unknown`）；两次观察之间**边界版本变化** ⇒ 不接受（`boundary_version_changed`）。两次观察与尾部读取**共享同一绝对截止预算**，没有重试循环。窄端口类型改动只有一处：`PortExecutionState` 增可选 `version`。**保证是有限的**：它是对**被观察到的两个时刻**的陈述，不是「此后永远安静」的承诺。
- **探针工具（默认不执行）**：新增 `scripts/native-message-probe.mjs` 与 `scripts/lib/native-message-probe/`（清单解析、独立预算账本、脱敏、回环 HTTP 客户端、原生 API 调用、计划、运行）。**默认 dry-run** 只解析本地合成清单并打印计划：零进程、零套接字、零凭据、零写文件。真实执行需要：清单 `approval.status=approved` 且有 `approved_by`/`scope`/`approved_at`、`--approved-by` 与清单一致、provider/model **无槽位**、`--base-url` 必须是**回环**；缺一项 ⇒ 退出码 3，零请求零写入。
- **探针的硬纪律（代码里）**：**预算在第一个请求之前**预留（硬上限 1 个 Session / 2 条 prompt / 600000 ms）；**消息键在发送之前**写进 journal；send 超时 ⇒ 结果 unknown ⇒ **立即停止**（不换键重试、不另起环境）；同一 run-id 再执行被拒（账本持久，跨 run-id 也**不重置**）；账本是探针**自己的**文件，**不读不改** native lab 的 9/4 账本；清单拒绝未知字段，权限策略只接受 **deny**，消息键必须 `msg_` 前缀，预算超上限即拒绝；证据一律脱敏（凭据形状的值不写入）。
- **原生路由与形状只读核验**：`POST /api/session/{id}/prompt`（body 含 `id`）、`GET /api/session/{id}/message/{messageID}`、`GET /api/session/{id}/message`（query `limit/order/cursor/type`）、`GET /api/session/{id}`（`SessionInfo` 含 `permissions`、`time.busy/idle/updated`）、`POST /api/session`（body 含 `permissions`）——均来自仓库内固定的 `@opencode/client` 2.3.0（`contract-qdgaygb4.js` 第 249/273/330/479/1032 行起；types.d.ts 第 3221 行起；`@opencode/schema/dist/permission.js`、`session-message.js`）。**规则集的匹配语义不在可读源码内**（服务端在本机是编译二进制），因此「deny 规则确实阻止了默认授权的工具」**只能由运行时实测证明**。
- **口径更正（不预宣布降级）**：探针结论分三级——**直接协议字段**（K 的精确回读、被存下的规则集、分页形状、`finish` 取值）、**严格前提下的组合观测**（输出归属：专用 Session + 一次一个在途输入 + 精确回读 + 完整有序输出 + 无外来输入 + 明确终态 + 两侧静止且版本未变）、**仍未知**（原生无派发级事件、规则匹配语义、并发/重启场景、顶层消息数与内部调用数的换算）。**不预先宣布必须降级**，也不把位置推断冒充原生关联字段、**不把模型回显标记当作真实性证明**。
- **本轮事实**：新增 `packages/maef-orchestrator/tests/repair3.test.ts`（13 项）与 `tests/native-message-probe/probe-tool.test.ts`（18 项，本地合成 HTTP 服务）；根测试 **369 项 / 31 文件**通过（准备前 338 项 / 30 文件，+31），既有 351 项**一条未改**。typecheck、lint、security、kit、插件 typecheck/build/test（52 项）退出码均为 0；新脚本文件单独过 lint。**替身测试证明的是工具行为，不是原生通过；本轮没有任何原生观测。** B1-S1 保持 blocked/blocked，release 必需列表未扩大，旧 9/4 原生预算偏差原样保留未追认，native lab 及其账本**未被本轮读写**。

## 2026-11-17 追加：原生探针工具的 8 个根因修复（T1–T4 / U2–U5）

依据：负责人批准并转交的修复合同 `docs/tasks/MAEF-native-probe-tool-fix.md`（第 0 节「统一验收附录」是唯一的 8 行验收清单）；缺陷来源 `docs/reviews/MAEF-native-probe-preparation-rereview.md`（`U1` 是 `T1` 的别名，不重复计数）；实施前固定的回归场景 `docs/reviews/MAEF-native-probe-tool-fix-scenarios.md`（8 组 51 个场景，**先写场景后写实现**）；结果 `docs/reviews/MAEF-native-probe-tool-fix-result.md`。本节只登记该合同范围内的事实；**不扩大到真实原生调用、提交或发布**；本轮**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、用户会话盘点 0、真实提示 0、真实凭据读取 0、Desktop 注册 0**。

- **T1 前置回读与有依据的完整拒绝策略**：清单里的权限策略必须**恰好**是完整的默认拒绝策略 `[{action:"*",resource:"*",effect:"deny"}]`，少一条、多一条、换成 allow 一律拒绝（清单无效，退出码 2）。策略**来源写进代码**：`protocol.mjs` 记录官方 `packages/core/src/permission.ts` 的 commit `a6b15d33` 与行号（第 20/94/106/169–173/176/184–187 行），并写明「会话规则排在最后 ⇒ 会话 deny 覆盖 agent 规则」。创建后**回读**会话，逐一核对 id、顶层（无 `parentID`）、规范绝对目录、模型 `{providerID,id}` 与存下的规则集；任一不符 ⇒ **零 prompt**，证据写明拒绝原因，退出码 1。**「规则被存下」≠「规则已生效」**，该区分写进证据结论。
- **T2 唯一账本、原子预留与最小上限**：账本路径**固定**为 `<项目根>/build/native-message-probe/budget.json`（CLI 不接受任何能移动它的参数），按**审批阶段**计数；有效上限取**代码硬上限（1 session / 2 prompt / 600000 ms）、批准上限、账本自称上限、清单阶段上限**的最小值——账本自称 99 只会把上限**压低**。预留**先于第一个请求**、在排他锁内、以「临时文件 + rename」原子写入。首次初始化写 `budget.initialized.json` 标记；标记在而账本丢失、或账本非法/版本不符 ⇒ 失败关闭（退出码 3）。同一阶段换 run-id **不重置**预算；被杀的进程**仍占用**额度，同阶段下一次退出码 3；被杀时可能残留锁文件，之后该阶段失败关闭（**刻意的失败关闭，不是自动恢复**）。
- **T3 冻结 effective 参数、真实审批与路径边界**：审批绑定一份**冻结的清单**——`approval.digest` 是对清单（排除 `approval.status` 与 `approval.digest` 本身）的**规范化 JSON（键排序）**的 SHA-256；冻结后改动 ⇒ 摘要不符 ⇒ 清单无效（退出码 2）。审批必须带人名、scope、时间、**有效期**、**阶段**、**limits**、**目标地址**与摘要，`--approved-by` 必须与清单 `approved_by` **完全一致**（execute 模式必填），省略或冒名 ⇒ 退出码 3、零请求零写入。**目标不由命令行决定**：`--base-url`/`--ledger`/`--run-root`/`--evidence` 一律被拒（execute 退出码 3，dry-run 退出码 2），`--project-root` 只用于解析清单里**已批准的相对路径**。所有写入前做 realpath / junction 检查，越界 ⇒ 退出码 3、零写入。清单 schema 升到 **0.2.0**（新增 `stage_id`；审批新增 `expires_at`/`stage_id`/`limits`/`target`/`digest`）。
- **T4 目标 URL 与重定向**：只接受**回环**地址；拒绝 userinfo、路径、query、fragment、非 http(s) scheme 与非批准 origin。任何 3xx（301/302/303/307/308）**不转发**（请求用 `redirect: "manual"`）。
- **U2 串行提示与真实观测算法**：第二条消息**只在第一条被完整确认之后**才发——ACK 的 id/session/type 相符、输入按消息键精确回读且正文逐字相符、输出完整有序无重复无缺口无外来输入、最后一条 assistant 的 `finish` 为 `stop`、尾部两侧会话都**非 busy**且边界版本未变。busy 判定固定：`time.busy` 缺失 ⇒ 非 busy；有 busy 无 idle ⇒ busy；两者都有 ⇒ `idle < busy` 才算 busy。边界版本 = `time.updated`；**版本缺失 ⇒ `stable = null`**，**不当作「未变」的证明**。任何失败、未知、错误终态、外来输入或版本变化 ⇒ 第二条记 `not_run` 并带原因。
- **U3 固定 2.3.0 的逐端点协议形状**：`session.create`/`session.get`/`session.prompt`/`message.get` 为 `{data:{…}}`，`message.list` 为 `{data:[…],cursor:{…}}`，**错误体不解包**（404 的 `{_tag:"SessionNotFoundError"}` 原样进入证据）。形状不符 ⇒ **协议失败**，绝不强行转换。创建体用 `model:{providerID,id}`，目录是规范绝对路径。出处：仓库内固定的 `@opencode/client` 2.3.0，以及本项目的合成原生 wire 证据 `.sop/evidence/b1-session-binding/2026-11-16T08-39-33-849Z-37fcd1.json`。
- **U4 证据与结论**：每条 prompt 一条记录（ack / input / outputs / finish / boundary / failures / unknown），未发送的记 `not_run` 并带原因；后页失败、截断、游标自环、缺输入、正文不符、空输出或错误终态都**不产生成功结论**且退出码非 0。**结论在任何失败路径上也会生成**（`finalize()`），失败运行同样说清「没有证明什么」。journal 的状态更新**不覆盖**已写入的键与正文。脱敏保留非秘密的 `ses_…`/`msg_…` 与数字 `tokens`/`cost`，凭据形状的值被隐藏——合成秘密经 ACK 回包**真正进入** journal 与证据，再断言三处出口都不可见。
- **U5 全流程绝对截止**：整次执行共享**一个绝对截止**；每次请求的超时取 `min(剩余时间, 请求上限)`；截止之后不再发请求；发送中超时保留 `unknown` 与**原键**，不换键重发；迟到结果不推进状态；同一阶段重新执行**不重置**预算。
- **口径更正（不预判结论级别）**：探针结论分三级——**直接协议字段**、**严格前提下的组合观测**、**仍未知**。**最终级别由真实运行的证据决定**，文档不预先决定；不把位置推断冒充原生关联字段，不把模型回显标记当作真实性证明。
- **本轮事实**：`tests/native-message-probe/probe-tool.test.ts` **69 项**（替身层：本地合成 HTTP 服务 + 真实文件出口），覆盖 8 个 ID 的 51 个实施前固定场景与 3 个实施期间补充场景（T2-9 预留先于请求、T2-10 写失败、T2-11 崩溃后额度不被退还）；根测试 **420 项 / 31 个文件**通过（修复前 369 项 / 31 文件，+51），kit **11 schema / 11 正例 / 80 负例**，typecheck、lint（新脚本单独过）、security、插件 typecheck/build/test（52 项）退出码均为 0，固定 SOP 的 sync/audit/check/guard/verify 均退出码 0。**替身层通过证明的是工具行为，不是原生运行时通过**；**原生的一切观测保持 NOT_RUN**。B1-S1 保持 blocked/blocked，release 必需列表未扩大，旧 9/4 原生预算偏差原样保留未追认，native lab 及其账本**未被本轮读写**。

## 2026-11-17 追加：原生探针工具五项残留的收口（T2 / T3 / U2 / U4 / U5）

依据：负责人转交的复审 `docs/reviews/MAEF-native-probe-tool-fix-review.md`（判定上一包只关闭 T1、T4、U3；**唯一开放的根因共 5 个**：T2、T3、U2、U4、U5，其中 T2 与 T3 共用同一项「绑定批准的实际根」的措施）与执行范围 `docs/tasks/MAEF-native-probe-tool-fix.md` §「当前执行范围：只收口五项残留」；反例先写进**原 ID** 的场景表（`docs/reviews/MAEF-native-probe-tool-fix-scenarios.md`：T2-12、T3-7…T3-10、U2-10…U2-16、U4-12、U5-6…U5-8，共 **16** 个），再集中修复；逐 ID 结果见 `docs/reviews/MAEF-native-probe-tool-fix-result.md` 第 8 节。本节只登记该合同范围内的事实；**不扩大到真实原生调用、提交或发布**；本轮**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、用户会话盘点 0、真实提示 0、真实凭据读取 0、Desktop 注册 0**。

- **T2/T3 绑定批准的实际根（同一项措施）**：冻结清单新增 `approval.target.project_root`（**一个绝对的真实项目根**）并进入摘要；清单 schema **0.2.0 → 0.3.0**，该字段是空槽时算未解析槽，**未填则整份清单不能被批准**。execute 时把 `--project-root` 的**真实路径**与批准根的真实路径比较（Windows 按盘符与大小写归一），不一致 ⇒ **退出码 3、零请求、零写入**，且发生在预算预留**之前**。账本 schema **2 → 3** 并带 `projectRoot`；根不符 ⇒ 失败关闭。因此**同一批准、同 run、同 stage 换根拿不到第二份预算**。路径检查改为**从批准根出发逐级进行**（项目 → `build` → 区域 → run/journal/账本/证据）：根以下任何一级是链接或 junction 即拒绝；目标不存在时按最近存在的祖先求真实路径再比较；Windows 上跨卷时 `relative` 返回的**绝对路径**一律拒绝。示例清单升到 0.3.0，摘要更新为 `2afac9d7…`（旧 `eed8a673…` **作废**）。
- **U2 输出合法性（按固定 2.3.0 协议）**：每条输出按固定顺序判定——**error 优先**（`finish` 不能覆盖 error）、**完成依据**（finish 理由**或** `time.completed`）、**时间**（`time.created` 必填、`completed ≥ created`、相邻 `created` 不后退）、**归属**。固定 2.3.0 的 `SessionMessageAssistant` **不携带 sessionID**，因此**只在运行时确实带该字段且与探针会话不同时**才算冲突；字段缺失时记 `session_checked: null`（「未核对」），**不编造字段**、也不把「没有冲突」当成「已核对通过」。当前 K 之后出现的其它 `user`/`synthetic` 输入按**三类**处理：**先前键**= 历史输入、**后面的计划键**（K2 等）= **提前出现，不因列入计划而豁免**、其它 = **外来输入**。问题码固定七项（`output_error`/`missing_completion`/`invalid_time`/`out_of_order`/`session_conflict`/`early_next_input`/`foreign_input`）。既有等待与两侧边界机制保留，不回归。
- **U4 有界、可复核的输出证据**：每条输出只保存判据需要的事实（id、type、finish、error 名字与截断文本、创建与完成时刻、归属核对结果、content 的**结构摘要**（count/kinds/工具名，**无正文与参数**）、页号与游标），**不保存完整对话、工具正文或隐藏思考链**；每条 prompt 的记录带问题码与逐条观察，证据 schema **0.2.0 → 0.3.0**，失败路径同样生成结论。脱敏保持不变（`ses_…`/`msg_…` 与数字 `tokens`/`cost` 保留、凭据形状不可见），另把**数字统计键下的 null 保留为 null**，以便区分「未知」与「0」。
- **U5 成功返回前再核对截止**：传输层在 `fetch` 之后**与**读取正文之后各核对一次「计时器已过期」或「绝对 clock 已越界」，越界的 200 **不算有效观察**；交付层把**失败或迟到的最后一次用量读取**收口为 `unknown`（`usage=null`、退出码 ≠0），并在宣布完成前再核对一次截止，**不追加任何后续副作用**。
- **口径与限制（不变）**：结论分三级（直接协议字段 / 严格前提下的组合观测 / 仍未知），**最终级别由真实运行的证据决定**，文档不预先决定；**原生的一切观测保持 NOT_RUN**；「规则被存下」≠「规则已生效」；控制层拒绝 ≠ 操作系统级工具隔离。跨卷拒绝由**路径模块的直接调用**证明，**未**在真实多盘符文件系统上跑完整 execute（替身环境只有一个卷）。junction 在本环境**可创建**，故 T3-7/T3-8 是实际跑出的结果；若在受限环境跳过，该场景必须记 **BLOCKED**，**不得**记 PASS。
- **本轮事实**：`tests/native-message-probe/probe-tool.test.ts` **85 项**（上一包 69 项，**+16**；新增替身模式 `outputError`/`missingCompletion`/`invalidTime`/`outOfOrder`/`conflictingSession`/`earlyNextKey`/`syntheticInput`/`lateFinalUsageAfter`）；根测试 **436 项 / 31 个文件**通过（上一包 420 项 / 31 文件，+16），kit **11 schema / 11 正例 / 80 负例**，typecheck、lint（新脚本单独过）、security、插件 typecheck/build/test（52 项）、探针 dry-run 与 `--print-digest` 退出码均为 0。**替身层通过证明的是工具行为，不是原生运行时通过**。B1-S1 保持 blocked/blocked，release 必需列表未扩大，旧 9/4 原生预算偏差原样保留未追认，native lab 及其账本**未被本轮读写**。
## 2026-11-17 追加：首次真实消息探针运行尝试（BLOCKED——认证机制不相容）

依据：负责人实际转交的执行合同 `docs/tasks/MAEF-native-message-probe-run-01.md`（一次运行的范围与固定边界，不是新任务账本，也不是新产品需求）。本节只登记**本轮实际发生的事实**，不改已批准正文、不改 release 范围、不代签人工验收。交付报告：`docs/reviews/MAEF-native-message-probe-run-01-result.md`。

- **前提 1（只读环境核对）通过**：分支 `b1-dev`、HEAD `ea65e43`、既有未提交文件原样保留；`opencode v2.3.0`；端口 51999 空闲；`build/native-message-probe/budget.json` 与 `budget.initialized.json` **均不存在** ⇒ 批准的 1 Session / 2 prompt / 600000ms 预算**未被消耗**。
- **前提 2（provider/model 与现有套餐通路）部分通过并留下未决歧义**：2.3.0 内置注册表把 `MiniMax-M2.7-highspeed` 同时暴露在 `minimax-cn-coding-plan`（Token Plan-START）与 `minimax-cn-coding-plan-go`（Token Plan-GO）两个 provider id 下 ⇒ **模型名不唯一，provider 不能按名称反推**；隔离实例读内置注册表（隔离配置目录为空），用户配置里两个 id 各自的 `apiKey` 不会被继承，隔离环境中唯一可用凭据是环境变量 `MINIMAX_API_KEY`，其值与用户配置 `providers["minimax-cn-coding-plan-go"].settings.apiKey` **逐字节相同**（只做等值比较，未打印、未复制、未落盘）⇒ 实际计费通路偏向 **GO 套餐**，而清单登记的是 **START** 通路；本轮无请求发生，实际扣减记 **unknown**，不写「零费用」。该口径必须由负责人**按 id 指定**。
- **前提 3（隔离启动方式）通过**：数据/配置/状态/缓存/数据库全部位于 `build/native-message-probe/probe-20261117-01/` 内；回环 `http://127.0.0.1:51999`；环境为白名单且不继承任何凭据形状的条目；用户全局配置及其中的插件条目**未**被加载；用户日常服务（PID 9740，`opencode serve --service`）全程未受影响。
- **前提 4（探针客户端的认证能力与隔离服务相容）失败 ⇒ 停止**：2.3.0 的 `serve` **始终**启用 HTTP Basic 认证，`serve --help` 只有 `--hostname/--port/--cors/--service/--stdio`（二进制中不存在 `--no-auth`）；实测未带 `Authorization` 的 `GET /api/info` ⇒ **401**（两次，记录在隔离实例自己的运行日志里）；探针客户端 `scripts/lib/native-message-probe/http.mjs:152` 只发 `accept`/`content-type`，**不发 `Authorization`**，且 `client.mjs` 的全部出口都经由这一个 `requestJson` ⇒ **结构性不相容**。合同禁止在本包修脚本，故按前提 4 停止。
- **前提 5（冻结清单）完成**：清单 schema `0.3.0`，摘要 `53880b187d71ffc327d302488e35029a985d374eff8887324d866e2d8441cb7d`，`--mode dry-run --json` 退出码 `0`；`--mode execute` **未**执行。
- **副作用（全部可核）**：隔离实例启动 **2** 次（PID 15652、4552，均已确认退出、端口已释放）；原生 Session **0**、prompt POST **0**、模型/Provider 请求 **0**、账本与 journal 与 evidence **未创建**；服务端随机打印的密码**未留在仓库**；仓库内只改了本次清单、本报告与受控记录追加；应用/插件/测试/脚本代码**零改动**；native lab 及其 9/4 账本**未被读写**。
- **口径与限制（不变）**：原生的一切观测**保持 NOT_RUN**；「预算未消耗」只由账本文件不存在证明，**不等于**证明任何额度未被别处扣减；**不绕行**（不换环境、不换模型/provider、不补权限、不换 run/stage ID、不自批例外）；本包停在评审点，等负责人决定。
- **待负责人决定（三选一，另加一项口径）**：**A** 授权为探针客户端增加 Basic 认证支持（推荐：受控工具变更 + 复核；账本从未建立，故 run/stage 与额度可复用）；**B** 授权一次有记录的运行期偏离（凭据注入或本地转发器，需独立的人类决定并绑定范围与有效期）；**C** 保持 BLOCKED（额度完整未用）。附带口径：provider id 固定用 `minimax-cn-coding-plan`（START）还是 `minimax-cn-coding-plan-go`（GO，与当前唯一可用凭据一致）。当前批准窗口 `approved_at=2026-11-17T02:22:26Z` / `expires_at=2026-11-17T03:12:26Z`，**超期未开始不得自行续期**；任何清单改动都会改变摘要，需重新计算并重新填回 `approval.digest`。
## 2026-11-17 追加：真实消息探针的第二次运行（认证已通，失败于隔离实例的模型路由）

依据：负责人实际转交的执行合同 `docs/tasks/MAEF-native-message-probe-run-01.md`；负责人在本轮评审点选择**选项 A**（为探针客户端增加 Basic 认证支持）并按 id 指定 provider 为 `minimax-cn-coding-plan`（Token Plan-START）、授权登记新的 60 分钟批准窗口；工具变更报告 `docs/reviews/MAEF-native-probe-basic-auth-result.md`；第二次运行的交付报告 `docs/reviews/MAEF-native-message-probe-run-01-result.md`（第二部分）。本节只登记**本轮实际发生的事实**，不改已批准正文、不改 release 范围、不代签人工验收。

- **清单重新冻结**：`approval.scope` 记录选项 A 与 provider id（START），`approved_at=2026-11-17T02:53:59Z`、`expires_at=2026-11-17T03:53:59Z`，摘要重算并填回 `e261688b81d5ca1cfc7a402b56e3a9c655bbd878839fc902903cb52fb2560ae4`；`--mode dry-run --json` 退出码 `0`。
- **工具变更（选项 A，已复核）**：新增 `scripts/lib/native-message-probe/auth.mjs`（用户名固定 `opencode`、密码只从环境 `OPENCODE_PASSWORD`/`OPENCODE_SERVER_PASSWORD` 读取、不进清单/journal/证据/输出），`http.mjs` 带 `Authorization`，`run.mjs` 在**预算预留之前**加缺凭据门禁（缺密码 ⇒ 退出码 3、零请求、零写入）；替身测试 A-1…A-6；替身测试 91 项、根测试 442 项/31 文件、typecheck/lint/security/kit 退出码均为 0。
- **真实运行（第二次）**：隔离实例 **1 个**（PID `25492`，回环 `127.0.0.1:51999`，数据/配置/状态/缓存/数据库全在 `build/native-message-probe/probe-20261117-01/` 内，服务密码运行时随机生成、只进进程环境、不落盘），02:55:44Z 启动、02:55:52Z SIGTERM 停止、**已确认退出**、端口已释放；探针 `--mode execute` **退出码 1**、`outcome: failed`。
- **已被直接证明的事实**：会话 `ses_maefprobe2026111701` 创建成功且回读的 id/顶层/目录/模型/权限策略**全部匹配**；消息 `msg_maef_probe_20261117_01` 被 ACK（id 与 session 一致）且正文**逐字**回读一致；完整 deny 规则**被存下**（证明的是存下，不是拦住工具）；第二条 prompt `not_run`；输出**未被证明**（只读到 1 页、2 条消息、`complete=false`，收集以 `failed:"error"` 结束）；`finish.reason=null`、`terminal=false`；尾部前后会话安静（`composed_observation`）。
- **失败根因（运行时自述 + 运行时代码）**：隔离实例日志与隔离数据库都记录 `provider.no-route: Model unavailable: minimax-cn-coding-plan/MiniMax-M2.7-highspeed`；2.3.0 的可用模型列表**过滤掉** `status==="deprecated"` 的模型，而内置目录里该模型在 provider `minimax-cn-coding-plan` 下正是 `deprecated`；用户自己的配置另行**定义**了这些 provider 及其 `models`（条目无 `status`），而隔离实例**不加载**用户配置 ⇒ 日常可用、隔离不可达。失败发生在模型解析阶段 ⇒ **模型/Provider 请求 0**，会话 cost `0.0`、tokens 全 0。
- **额度**：账本 `build/native-message-probe/budget.json` 已建立 stage `stage-probe-20261117-01`：**Session 已用 1/1**、**prompt 已用 1/2**（第 2 条未用）⇒ 该 stage 的额度已用尽，后续运行必须**新的 stage id、新的摘要、新的负责人批准**，不得靠换 run id 绕过。
- **套餐通路**：进程环境的 `MINIMAX_API_KEY` 与用户配置的 **GO** key 逐字节相同；用户作用域存在 `MINIMAX_API_KEY_STARTER` 与 `MINIMAX_API_KEY_GO`（均 len125，未进入进程作用域）；运行时支持配置里的 `{env:NAME}` 插值 ⇒ START 通路可在**不复制密钥文件、不把密钥写进仓库**的前提下取得。**本轮未消耗任何套餐额度**（没有请求到达 provider），但"别处没有扣减"未被证明。
- **口径与限制（不变）**：原生输出类观测（助手输出正文、输出顺序、终止 `finish`、`time.busy` 边界、deny-all 是否真被拒）**保持 NOT_RUN**；"权限策略被存下" ≠ "权限已生效"；ACK/输入回读 ≠ 协议归属证明；第一次尝试的认证根因已由选项 A 消除，**不再存在**（不重新打开已关闭结论）；本包停在评审点，等负责人就报告第 15 节决定，不自行扩围。

## 2026-11-17 追加：真实消息探针的第三次运行（run-02——模型路由已通，探针输出收集因分页缺陷失败）

依据：负责人实际转交的执行合同 `docs/tasks/MAEF-native-message-probe-run-02-plan.md`；负责人在本轮评审点的授权「再启 1 个实例重做预检，通过则同实例直接进 Stage B」；冻结清单 `docs/tasks/MAEF-native-message-probe-run-02.manifest.json`（schema `0.3.0`，摘要 `ed66c6a741bbbc11d1aed2707f3920cf94402f9646b57d31bcc821f9f89f1498`，批准窗口 `2026-11-17T03:31:34Z` → `2026-11-17T04:31:34Z`）；交付报告 `docs/reviews/MAEF-native-message-probe-run-02-result.md`；前序 `docs/reviews/MAEF-native-message-probe-run-01-result.md` 与 `docs/reviews/MAEF-native-probe-basic-auth-result.md`（本轮只做**一次性追加更正**，不改写原文、不追认既往授权）。本节只登记**本轮实际发生的事实**，不改已批准正文、不改 release 范围、不代签人工验收。

- **最小配置**：隔离配置目录 `build/native-message-probe/probe-20261117-02/config/opencode.json` 只声明 provider `minimax-cn-coding-plan` 与 model `MiniMax-M2.7-highspeed`（SHA256 `f547174dc1bbffb5b7c26384baccfebb295658de42f0a3a843b843ab2c00322c`，与清单 `approval.scope` 内写明的绑定一致）；凭据只以变量插值 `{env:MINIMAX_API_KEY_STARTER}` 指向 START 通路，**无密钥字面量**；不含 `plugins` 条目、不复制用户全局配置。`--print-digest` 与 `--mode dry-run --json` 退出码均为 `0`。
- **第一个隔离实例（执行方偏差，如实登记）**：PID `6416`，03:34:32.068Z 启动、03:34:37.069Z SIGTERM 停止、已确认退出、端口 51999 已释放；`GET /api/info` 200（2.3.0），`GET /api/model?location=<路径>` **400** ⇒ 探针**未启动**（Session 0、prompt 0、模型请求 0，账本未建立该 stage，额度未消耗）。根因只读自本机 2.3.0 二进制与仓库内固定 SDK 源码：2.3.0 的位置参数是 **deepObject**（`LocationQuery = { location: { directory: string } }`，SDK 序列化为 `location[directory]=…`），执行方驱动脚本把 `location` 发成**普通字符串** ⇒ schema 校验 400。**这是执行方的请求形状错误，不是「模型不存在/仍被过滤」的证据**。
- **第二个隔离实例（经负责人明确授权）**：PID `34904`，03:40:33.782Z 启动、03:40:43.889Z SIGTERM 停止、**已确认退出**、端口 51999 已释放；用户日常服务 PID `9740` 未受影响。预检共 **3 次 GET**（等于计划上限），无 Session、无 prompt、无直接 provider 试探：`/api/info` 200（`version=2.3.0`）；`/api/model?location[directory]=<workspace>` 200，有效目录 15 条，目标项 `providerID=minimax-cn-coding-plan`、`id=MiniMax-M2.7-highspeed`、**`status=active`**；`/api/provider?…` 200 但响应不是数组，**仅记状态码、不据此断言 provider 条目内容**。⇒ **run-01 的模型路由根因不再成立**（自定义 provider/model 不带 `status`，覆盖了内置目录里 `deprecated` 的同名条目）。
- **探针 Stage B（同一实例、同一份清单）**：`--mode execute --approved-by "用户（MAEF 项目负责人）" --project-root F:/projects/MAEF --timeout-ms 10000`，退出码 **1**、`outcome: failed`，03:40:36.164Z → 03:40:39.834Z（墙钟 3.67 秒；600000ms 墙钟预算未触顶）。会话 `ses_maefprobe2026111702` 创建成功，回读 `identity_ok`/`top_level`/`directory_ok`/`model_ok`/`permissions_ok` **全部 true**；消息 `msg_maef_probe_20261117_02_01` 的 ACK 三项匹配、输入**逐字**回读一致；输出收集以 `failed="error"` 结束（第 0 页读到 2 条消息、`complete=false`、带游标，第 1 页请求被服务端 400 拒绝）；第二条 `msg_maef_probe_20261117_02_02` **`not_run`**（原因：前一条没有完整输出）；`usage` 与 `budget` 读数为 `null`。**探针自己观察到**尾部边界静止且版本未变（`busy_before=busy_after=false`、`version_before=version_after`、`stable=true`——只对被观察到的两个时刻成立），并在第 0 页**读到**那条 assistant 的有界事实（`finish="stop"`、`error` 不存在、`content` 1 个 text 部件、**0 工具部件**）；但**整页序列不完整** ⇒ 「完整有序输出」与「该轮次终态」两个**结论**仍不成立。
- **失败根因（探针工具缺陷，只读自本机 2.3.0 二进制的服务端处理器）**：2.3.0 的 `session.messages` 处理器开头即 `if (s.query.cursor && s.query.order !== void 0) return new og({ message: "Cursor cannot be combined with order" })`；运行时代码自身的用法也印证（翻页 `{limit, cursor}`、首页 `{limit, order:"asc"}`）。探针侧 `observe.mjs` 每页都传 `order: "asc"`、翻页时只加 `cursor` 不去掉 `order`，`client.mjs` 把 `{limit, order, cursor}` 一并交给 `http.mjs` 逐个写入 URL ⇒ 第 2 页实际发出 `?limit=2&order=asc&cursor=…` ⇒ **400**（隔离实例自己的日志记录该 400）。**性质**：探针对 2.3.0 契约的缺陷（run-01 因更早的模型路由失败而未触达该路径），不是隔离环境、模型或额度的问题；修复它属于**脚本代码变更**，本包范围明确禁止 ⇒ 执行方不改脚本、不绕行、不重试。
- **隔离实例自有存储的补充只读证据**（对实例自己的 `data/opencode.db` 做 readOnly 查询，探针不读该存储，故为**补充观察**而非探针协议结论）：assistant 消息 `msg_1e797a00f001IeIEqL28qnnHrJ`，`model={id: MiniMax-M2.7-highspeed, providerID: minimax-cn-coding-plan, variant: default}`，`content=[{type:"text", text:"MAEF_PROBE_ECHO_1"}]`、**0 个工具部件**，`finish="stop"`、`rawFinish="end_turn"`、`error` 不存在，`cost=0`、`tokens={input:1697, output:10}`；会话行 `permission=[{action:"*",resource:"*",effect:"deny"}]`、`idle_outcome="succeeded"`；**没有**其它 user/synthetic 输入。⇒ 模型在隔离实例中**真实可达且真实作答**（这解除了 run-01 的路由根因），但探针协议意义上的「完整有序输出」与协议归属**仍是 unknown**；deny-all **未被触发过**（没有工具回合）；`cost=0` **不是**零计费凭证。
- **额度**：账本 `build/native-message-probe/budget.json` 已建立 stage `stage-probe-20261117-02`：**Session 已用 1/1**、**prompt 已用 1/2** ⇒ 该 stage 的 Session 额度用尽；`stage-probe-20261117-01` 原样未改写。后续任何运行都需**新的 stage id、新的清单摘要与新的负责人批准**，不得靠换 run id 绕过。
- **套餐通路口径**：启动器从**用户作用域**读取 `MINIMAX_API_KEY_STARTER` 到内存并注入子进程；子进程环境白名单**排除**通用 `MINIMAX_API_KEY` 与 `MINIMAX_API_KEY_GO`；服务 Basic 口令运行时随机生成、只经进程环境传递、**未落盘**（临时日志已脱敏）。隔离实例日志出现 `provider.updated`/`model.updated` 事件于本次工作区位置，回答由 provider `minimax-cn-coding-plan` 产生 ⇒ 本轮请求走 **START 凭据**（**组合观测**：配置绑定 + 环境内容 + 服务端回报的 provider id，缺一不可）。**实际账户扣减仍记 unknown**（`cost=0` 只是运行时在本地配置下的计数）。
- **口径与限制**：探针协议层面的输出类结论（完整有序输出、终止 `finish`、协议归属）**保持 unknown/NOT_RUN**；"权限策略被存下" ≠ "权限已生效"；"目录中存在" ≠ "推理成功"（后者由交付报告 `docs/reviews/MAEF-native-message-probe-run-02-result.md` §7 的真实回答证明）；"成本为 0" ≠ "未计费"。本包停在评审点，**不**自行修脚本、**不**新增 stage、**不**重跑、**不**改 release 必需列表、**不**动 `B1-S1` 状态、**不**提交或发布。

## 2026-11-17 追加：原生分页契约修复（NATIVE-PAGE-01）

依据：负责人实际转交的执行合同 `docs/tasks/MAEF-native-pagination-fix.md`；唯一确认的代码阻塞见 `docs/reviews/MAEF-native-message-probe-run-02-review.md`。交付报告：`docs/reviews/MAEF-native-pagination-fix-result.md`。

- **固定契约（只读自本机 2.3.0 二进制与固定客户端包）**：`GET /api/session/{sessionID}/message` 的 query 是 `{limit, order, cursor, type}`（`contract-qdgaygb4.js:1032`）；处理器开头 `if (s.query.cursor && s.query.order !== void 0) return new og({ message: "Cursor cannot be combined with order" })` ⇒ **400**；运行时代码自身翻页时只发 `{limit, cursor}`，首页才发 `{limit, order:"asc"}`。⇒ **首页**无 cursor、带 `limit` 与 `order=asc`；**全部续页与最后的空页**只带**原样 opaque cursor** 与 `limit`，URL 中**不得**出现 `order`；游标自带方向，调用者**猜不出**其内容。
- **实现落点（一个清晰落点，不加通用分页框架）**：`scripts/lib/native-message-probe/client.mjs` 的 `listMessages` 是页请求的**唯一构造入口**，也是互斥约束的**唯一守卫**：cursor 与 order 同时给出 ⇒ 抛 `ProbeError("bad_pagination")` 且**不发送**；无 cursor 且无 order ⇒ 同样拒绝（方向会丢失）。通用 HTTP 层 `http.mjs` 的 query 序列化**未改**（不偷删任意参数）。`scripts/lib/native-message-probe/observe.mjs` 的 `collectOutputs` 按「首页 `{limit, order:"asc"}` / 续页 `{limit, cursor}`」构造页；构造违反契约时**失败关闭**（记 `failed="pagination"` 与问题码 `bad_pagination`，不当作成功）。`scripts/lib/native-message-probe/protocol.mjs` 新增固定契约常量 `MESSAGE_PAGE_CONTRACT`。
- **替身忠实度（不允许「忽略 order」换绿色）**：本地替身**默认**在 cursor 与 order 同时出现时返回与原生相符的 **400**（`BadRequestError` / "Cursor cannot be combined with order"）；游标是 opaque token（`cur_<32 hex>`，落点由替身自己保存）；替身**保留首页的方向**，续页省略 order 时**不回退**成 desc；可构造末尾空页与「运行时未签发的游标」。
- **实测（本轮真实退出码）**：先失败后通过的契约反例——红 `pnpm vitest run tests/native-message-probe/probe-tool.test.ts` **exit 1**（35 失败 / 62 通过，共 97 项）、绿 **exit 0**（**97/97**）；`pnpm exec eslint`（4 个改动文件）**exit 0**；`pnpm run verify` **exit 0**（根 **448 项 / 31 个文件**，集成 19 项 / 5 个文件）；`python scripts/validate-kit.py` **exit 0**（11 schema / 11 正例 / 80 负例）；固定 SOP `sync --stage L2` / `audit --stage L2` / `check --stage L2` / `guard --stage L2` / `verify` 各 **exit 0**（`check` 不带 `--stage` 会按 `state.json` 的 `target_stage`（本项目为 L0）判定为阶段不匹配并退出 1，**不是**指纹陈旧；本轮**未**为迎合它改写 `target_stage`、`.sop/sync.json` 或 SOP 引擎）。新增场景 **P1-1…P1-6**（场景表 67 → **73**）；旧场景的既有断言**一条未删**（且**没有**旧断言与原生契约矛盾，故无需逐条更正）。
- **边界**：本包**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、用户会话盘点 0、Desktop 注册 0**；**未执行** run-03、**未做**真实工具权限负例；run-01/run-02 的账本、journal、evidence 与旧 native lab 的 9/4 账本**未被读写**。**原生运行时上的复跑仍是 NOT_RUN** ⇒ 替身通过**只证明修复行为**，**不证明**原生通过，**不改变**任何结论级别（输出完整性/协议归属/实际账户扣减仍 unknown）。本包停在评审点，**不**自行发起补跑、**不**新增 stage、**不**改 release 必需列表、**不**动 `B1-S1` 状态、**不**提交或发布。

## 2026-11-17 追加：真实消息探针的第四次运行（run-03——分页修复在真实 2.3.0 上有效，回合被上游 429 拒绝）

依据：负责人本轮**实际转交**的执行提示（一次真实补跑的范围与固定边界）；负责人的分页修复复核 `docs/reviews/MAEF-native-pagination-fix-closure.md`（NATIVE-PAGE-01 关闭、可以安排真实补跑）；冻结清单 `docs/tasks/MAEF-native-message-probe-run-03.manifest.json`（schema `0.3.0`，摘要 `ccf8463624ea1acb5b1ad82d277a55184b13c2646e0602f5cf13ec9c10ebc0c7`，批准窗口 `2026-11-17T05:05:19Z` → `2026-11-17T06:05:19Z`，**未续期**）；隔离最小配置 `build/native-message-probe/probe-20261117-03/config/opencode.json`（SHA256 `f547174dc1bbffb5b7c26384baccfebb295658de42f0a3a843b843ab2c00322c`，与 run-02 的最小配置**逐字节相同**）；交付报告 `docs/reviews/MAEF-native-message-probe-run-03-result.md`。本节只登记**本轮实际发生的事实**，不改已批准正文、不改 release 范围、不代签人工验收。

- **执行前检查**：已复核的五个文件摘要（`observe.mjs` `f98c4328…304`、`client.mjs` `1deb8f2e…8a`、`protocol.mjs` `4b3cd84d…514`、`http.mjs` `a33ca24e…498`、`tests/native-message-probe/probe-tool.test.ts` `624ba06c…602`）**逐个 MATCH**（无未评审的代码变化）；分支 `b1-dev` HEAD `ea65e43`；端口 51999 空闲；run-03 目录与全部 ID 未占用 ⇒ 未触发停止条件，**未自行更换 ID、端口或另建实例**。`--print-digest` 与 `--mode dry-run --json` 退出码均为 `0`，摘要与冻结值一致。
- **隔离实例（1 个）**：PID `25292`，05:09:09.937Z 启动、05:10:46.875Z SIGTERM 停止（**自己启动、身份确认、只停自己**），`exit_confirmed=true`、`port_released_after_stop=true`；数据/配置/状态/缓存/数据库/工作区全部在 `build/native-message-probe/probe-20261117-03/` 内；服务 Basic 口令运行时生成、只经进程环境传递、**未落盘**（写入的实例日志已脱敏，43 字节）。
- **预检（恰好 3 次本机 GET，等于上限；无 Session、无 prompt、无直接 provider 试探）**：`/api/info` 200（`version=2.3.0`）；`/api/model?location[directory]=<workspace>` 200（**deepObject 形状**，未发成普通字符串，run-02 的 400 形状错误未复现），有效目录 15 条，目标项 `providerID=minimax-cn-coding-plan`、`id=MiniMax-M2.7-highspeed`、**`status=active`**；`/api/provider?…` 200 但解析出 **0 条** ⇒ **仅记状态码，不据此断言 provider 条目内容**。响应未原样输出或落盘。
- **探针 Stage B（同一实例、同一份清单）**：`--mode execute --approved-by "用户（MAEF 项目负责人）" --project-root F:/projects/MAEF --timeout-ms 10000`，退出码 **1**、`outcome: failed`，05:09:12.748Z → 05:10:42.834Z（墙钟 **90.086 秒**；600000ms 墙钟预算**未触顶**）。会话 `ses_maefprobe2026111703` 创建成功，回读 `identity_ok`/`top_level`/`directory_ok`/`model_ok`/`permissions_ok` **全部 true**；消息 `msg_maef_probe_20261117_03_01` 的 ACK 三项匹配、输入**逐字**回读一致；输出收集以问题码 `output_error` 结束；第二条 `msg_maef_probe_20261117_03_02` **`not_run`**（原因：前一条没有完整输出）；`usage` 与 `budget` 读数为 `null`。**探针自己观察到**尾部边界静止且版本未变（`busy_before=busy_after=false`、`version_before=version_after`、`stable=true`——只对被观察到的两个时刻成立）。
- **分页修复在真实 2.3.0 上确认有效（本轮唯一的正向结果）**：页面序列为 **3 页**——第 0 页 **2 条**消息（带游标）、第 1 页 **1 条**消息（带游标）、第 2 页 **0 条**消息且 `complete=true`、游标 `null`；两个游标按 base64 解码后各自携带 `{"id":…,"order":"asc","direction":"next"}` ⇒ 续页只发 `{limit, cursor}`、**不发 `order`** ⇒ **没有 400、没有 `bad_pagination`**（与 run-02「第 2 页被 400 拒绝、收集中断」完全不同）。这把 NATIVE-PAGE-01 从**替身层证据**提升为**原生运行时上的直接证据**。
- **失败根因（上游配额，不是脚本缺陷）**：那条 assistant 记录 `msg_1e7e8c0010014JKQgFEtPsZjMF` 的 `finish="error"`、`error.name=provider.rate-limit`、`status=429`、错误正文「已达到 Token Plan 用量上限：请升级 Token Plan 套餐或购买积分补充用量。 (2056)」，上游错误体 `{"type":"error","error":{"type":"rate_limit_error",…},"request_id":"074b14d11dc5b964062e5ebebab6bf24"}`；`content` **0 个部件**、**0 个工具部件**；idle 记录 `msg_1e7ea1ebb001KKW5DTHOLH0Z33` 的 `outcome="failed"` 携带**同一个** `request_id`；会话行 `idle_outcome="failed"`、`cost=0`、`tokens_input=0`、`tokens_output=0`、`permission=[{action:"*",resource:"*",effect:"deny}]`、`model={id:MiniMax-M2.7-highspeed, providerID:minimax-cn-coding-plan}`；`session_part` **0 行** ⇒ 本轮**没有工具回合**。合同禁止在限额时换键、切 GO、换模型、充值或延长时限 ⇒ 执行方**未做任何绕行**，按停止纪律立即停止后续派发。
- **额度**：账本 `build/native-message-probe/budget.json` 已建立 stage `stage-probe-20261117-03`：**Session 已用 1/1**、**prompt 已用 1/2** ⇒ 该 stage 的 Session 额度用尽；`stage-probe-20261117-01` 与 `-02` **原样未改写**。后续任何运行都需**新的 stage id、新的清单摘要与新的负责人批准**，不得靠换 run id 绕过。
- **套餐通路口径**：启动器从**用户作用域**读取 `MINIMAX_API_KEY_STARTER` 到内存并注入子进程；子进程环境白名单**排除**通用 `MINIMAX_API_KEY` 与 `MINIMAX_API_KEY_GO`；隔离实例日志出现 `provider.updated`/`model.updated` 事件于本次工作区位置，会话与 assistant 记录的 `providerID` 均为 `minimax-cn-coding-plan` ⇒ 本轮请求走 **START 凭据**（**组合观测**：配置绑定 + 环境内容 + 服务端回报的 provider id，缺一不可）。**实际账户扣减仍记 unknown**（`cost=0`/`tokens=0` 只是运行时在本地配置下的计数；本轮上游明确回的是**限额**，也**不能**反推「没有扣费」）。
- **口径与限制**：**「完整有序输出」的读取能力已被真实证明**（3 页读完、无 400），但**「成功回答的完整读回 + 正确匹配 + 确认结束」仍未成立**（没有成功的回答正文，`finish.reason=null`、`terminal=false`、`idle_outcome="failed"`）；**「两条消息串行」在真实运行时上仍未被观测**（第二条从未发送）；**deny-all 是否在真实运行时生效仍 unknown**（规则被存下，但本轮**没有工具回合**，无工具回显**不等于**权限拦截已验证）；**上游请求的总次数未独立核验**（只观察到 **1 个** `request_id`，运行时内部重试未审计）⇒ **不能把 1 次尝试当作精确的上游请求次数**；**单请求 10000ms 对真实模型调用是否足够仍 unknown**（本轮未走到一次成功的推理，未观察到超时，也没有压力场景）；"目录中存在" ≠ "推理成功"（本轮推理被上游拒绝）；"成本为 0" ≠ "未计费"。本包停在评审点，**不**自行重跑、**不**新增 stage、**不**改 release 必需列表、**不**动 `B1-S1` 状态、**不**提交或发布。


## 2026-11-17 追加：真实消息探针的第五、六次运行（run-04——GO 通路首次尝试因**隔离配置缺陷**未发出任何上游请求；run-05——配置修正后**两条消息串行成功、完整读回、逐字匹配、确认结束**）

依据：负责人本轮**实际转交**的执行提示（真实消息探针在 GO 通路上的再一次真实补跑，批准依据是该转交原文本身）；冻结清单 `docs/tasks/MAEF-native-message-probe-run-04.manifest.json`（schema `0.3.0`，摘要 `504998f8…cbef`，窗口 `2026-11-17T05:25:35Z`→`2026-11-17T06:25:35Z`，**未续期**）与 `docs/tasks/MAEF-native-message-probe-run-05.manifest.json`（schema `0.3.0`，摘要 `7b401bba6e75db936c6135649b3cb29984d40963e5eec94976499f847a2e4313`，窗口 `2026-11-17T06:08:00Z`→`2026-11-17T07:08:00Z`，**未续期**）；隔离最小配置 `build/native-message-probe/probe-20261117-05/config/opencode.json`（SHA256 `9e696e9ea19cf998b6363cd7cf22191a25c0ff5dc72b4a22c581af387a3c0186`）；交付报告 `docs/reviews/MAEF-native-message-probe-run-05-result.md`。本节只登记**本轮实际发生的事实**，不改已批准正文、不改 release 范围、不代签人工验收。

- **执行前检查**：已复核的五个文件摘要（`observe.mjs` `f98c4328…304`、`client.mjs` `1deb8f2e…8a`、`protocol.mjs` `4b3cd84d…514`、`http.mjs` `a33ca24e…498`、`tests/native-message-probe/probe-tool.test.ts` `624ba06c…602`）**逐个 MATCH**（无未评审的代码变化）；分支 `b1-dev` HEAD `ea65e43`；端口 51999 空闲；run-05 目录与全部 ID 未占用 ⇒ 未触发停止条件，**未自行更换 ID、端口或另建实例**。`--print-digest` 与 `--mode dry-run --json` 退出码均为 `0`，摘要与冻结值一致。
- **隔离实例（本轮 2 个，各自自己启动、身份确认、只停自己）**：run-04 的 PID `34776`（05:27:14.493Z→05:27:20.696Z）与 run-05 的 PID `30532`（06:08:49.100Z→06:08:59.453Z），均 `exit_confirmed=true`、`port_released_after_stop=true`；数据/配置/状态/缓存/数据库/工作区全部在各自的 `build/native-message-probe/probe-20261117-0N/` 内；服务 Basic 口令运行时生成、只经进程环境传递、**未落盘**（写入的实例日志已脱敏，43 字节）。
- **预检（每个实例恰好 3 次本机 GET，等于上限；无 Session、无 prompt、无直接 provider 试探）**：`/api/info` 200（`version=2.3.0`）；`/api/model?location[directory]=<workspace>` 200（**deepObject 形状**，未发成普通字符串），有效目录 13 条，目标项 `providerID=minimax-cn-coding-plan-go`、`id=MiniMax-M2.7-highspeed`、**`status=active`**；`/api/provider?…` 200 但解析出 **0 条** ⇒ **仅记状态码，不据此断言 provider 条目内容**。响应未原样输出或落盘。
- **run-04 的失败与根因（执行方的隔离配置缺陷，不是上游、不是脚本）**：探针退出码 **1**、`outcome: failed`，05:27:16.574Z→05:27:16.676Z；错误为 `provider.no-route` / `Unsupported package for minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed: `（**package 部分为空**）；发生在**任何上游请求之前**（`cost=0`、`tokens=0`、`session_part` **0 行**、无任何 assistant 记录），第二条 `not_run`。根因：run-04 的最小配置把 provider id `minimax-cn-coding-plan-go` 的 `canonical` 指向了**它自己**，而该 id **不是** OpenCode 2.3.0 内置注册表 id（内置只有 `minimax` / `minimax-cn` / `minimax-coding-plan` / `minimax-cn-coding-plan`；二进制全文搜索 `minimax-cn-coding-plan-go` **0 命中**）；2.3.0 的目录叠加逻辑（catalog overlay）把 **canonical 指向的那个 provider** 的 package/baseURL 复制给别名 provider，canonical 自指 ⇒ package 解析为空 ⇒ 抛 `UnsupportedPackageError`。GO 因此必须是一个**别名**：provider id 用 `minimax-cn-coding-plan-go`，`canonical` 指向**内置 id** `minimax-cn-coding-plan`（与负责人自己用户配置里的 GO 条目写法一致）。run-05 只改这一处即成功，佐证该判定。
- **run-05 的实测（成功）**：`--mode execute --timeout-ms 10000` 退出码 **0**、`outcome: completed`，06:08:51.093Z→06:08:55.402Z（墙钟 **4.309 秒**，600000ms 预算远未触顶）；会话 `ses_maefprobe2026111705` 创建成功，回读 `identity_ok`/`top_level`/`directory_ok`/`model_ok`/`permissions_ok` **全部 true**；**两条**消息 `msg_maef_probe_20261117_05_01`、`msg_maef_probe_20261117_05_02` **均 `completed`**，ACK 三项匹配、输入**逐字**回读一致，第二条在第一条完整成功之后才发送（`historical_inputs=1`）。
- **成功回答的完整读回 + 正确匹配 + 确认结束（此前一直 unknown，本轮首次在真实 2.3.0 上被直接证明）**：第一条**分页 3 页**（2 条 → 1 条 → 0 条，最后一页 `complete=true`、游标 `null`），第二条**分页 4 页**（2 → 2 → 2 → 0，最后一页 `complete=true`、游标 `null`）；续页游标解码后仍各携 `order:"asc"`，续页**不发 `order`** ⇒ **没有 400、没有 `bad_pagination`**（分页修复**第二次**被真实证明）；两条 assistant 记录 `finish="stop"`、`rawFinish="end_turn"`、**无 error**、`content` 各 **1 个 text 部件**、**0 个工具部件**，回答正文**逐字**分别为 `MAEF_PROBE_ECHO_1` 与 `MAEF_PROBE_ECHO_2`（各 17 字符，逐字节比对为 true）；会话行 `idle_outcome="succeeded"`；探针读到的 `finish.reason="stop"`、`terminal=true`、尾部边界静止且版本未变。
- **用量与额度**：`usage` 为 `cost=0`、`tokens.input=1652`、`output=20`、`reasoning=0`、`cache.read=1792`、`cache.write=0`；两次推理的完整耗时分别为 **1017 ms** 与 **2928 ms**（均远低于单请求 10000ms）；账本 stage `stage-probe-20261117-05` **Session 1/1、prompt 2/2** ⇒ 该 stage 额度用尽，`stage-probe-20261117-01`…`-04` **原样未改写**。
- **套餐通路与计费口径**：启动器从**用户作用域**读取 `MINIMAX_API_KEY_GO` 到内存并注入子进程，环境白名单排除通用 `MINIMAX_API_KEY` 与 `MINIMAX_API_KEY_STARTER`；实例日志出现 `provider.updated`/`model.updated`，会话与两条 assistant 记录的 `providerID` 均为 `minimax-cn-coding-plan-go` ⇒ 本轮请求走 **GO 凭据**（组合观测）；**GO 通路有可用额度**（此前一直 unknown，本轮不再是 unknown）。**实际账户扣减仍记 unknown**：`cost=0` 不是零扣费凭证，隔离实例的 `account`/`account_state`/`credential` 表 **0 行**，本轮**没有**任何扣费读数或前后对照 ⇒ 不作任何扣费断言。
- **仍未证明 / 仍 unknown**：**deny-all 是否在真实运行时生效仍 unknown**（规则被存下，但本轮**没有工具回合**，`session_part` 0 行、0 工具部件，**无工具回显不等于权限拦截已验证**，真实拦截另需**独立的工具回合负例**）；**上游请求的总次数未独立核验**（观察到 2 条成功回答，运行时内部重试未审计 ⇒ **不能把「2 条回答」当作精确的上游请求次数**）；**单请求 10000ms 的充分性只在"极短回显"这一量级上成立**（本轮两次推理 1017 ms / 2928 ms，更长提示或更长回答是否仍够用仍 unknown）；**原生持久数据的实例身份仍未证明**（BR-08 未关闭）；原生运行时**没有派发级事件**，「输出归属」始终是组合观测而非协议字段。
- **边界**：本轮**新增原生 Session 2、原生运行时实例 2、prompt POST 3（run-04 一条失败 + run-05 两条成功）、成功上游模型往返 2、真实工具负例 0、用户会话盘点 0、Desktop 注册 0、真实凭据读取 2（用户作用域注入，不打印/不落盘/不入参数）**；本轮**应用/插件/测试/脚本代码零改动**、无 git 写入/提交/push、未发布/部署/访问生产、**未读写** native lab 及其 9/4 账本、未改写 run-01…run-04 的账本与原始 evidence/journal、未递归删除任何目录（两个运行根与脱敏证据全部保留）。**本轮关闭的观测项**：成功回答的完整读回与正确匹配、成功终态、两条消息的真实串行、GO 通路可用；**本轮未关闭的**：deny-all 的真实拦截、实际账户扣减、上游请求的精确次数、长提示下的超时充分性、原生持久数据实例身份。本包停在评审点，**不**自行重跑、**不**新增 stage、**不**改 release 必需列表、**不**动 `B1-S1` 状态、**不**提交或发布。


## 2026-11-17 追加：真实工作流接线包（真实 WorkLoopPort + 三个独立顶层 Session + 报告正文传递）

依据：负责人实际转交的执行合同 `docs/tasks/MAEF-native-work-loop-next-plan.md`（第 A 节接线条件 1–8 是验收来源）；交付报告 `docs/reviews/MAEF-native-work-loop-adapter-result.md`。本节只登记该合同范围内的事实；**不扩大到真实原生调用、提交或发布**；本轮**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、用户会话盘点 0、Desktop 注册 0、真实工具负例 0**。

- **真实端口（`packages/maef-adapter-opencode/src/work-loop-port.ts`）**：`send` / `findInput` / `readMessages` / `executionState` 映射到固定 2.3.0 契约。沿用**调用方消息键**（发送体的 `id` 即宿主自己选的消息键）；ACK 校验 `id` / `sessionID` / `type` 三项，**端口不修复**ACK、不符即原样交宿主比对（宿主在 `service.ts` 比对 `ackId` 与 `messageKey`，不符即 `ack_mismatch` / unknown）；`findInput` 用 `GET /api/session/{id}/message/{key}` **逐字**读回输入，原生 `404` 映射为「输入不存在」→ null（不是端口失败）；`readMessages` 自己走原生游标页并把**不透明令牌**交给宿主，**游标与方向不同时给出**（2.3.0 对此返回 400）；`executionState` 由 `time.busy` / `time.idle` / `time.updated` 组合判定 busy/idle；**零内建重发**（一次尝试＝一次请求，结果未知由宿主处置）。
- **真实会话网关（`packages/maef-adapter-opencode/src/team-gateway.ts`）**：按宿主决定的 id 创建**顶层** Session（体 `{ id, title, location:{directory}, model:{providerID,id}, permissions }`；宿主不知道 agent 名时**不**发 agent 字段），读回 Session；`DEFAULT_DENY_POLICY` 为完整拒绝策略 `{action:"*",resource:"*",effect:"deny"}`。
- **团队初始化（`packages/maef-orchestrator/src/team.ts` 的 `ensureTeam`）**：三条规则保证「一个角色一个会话」——**已持久化的绑定一律先读回**；**意图先落盘**（state=`creating`）后再调运行时，故重启后先读回而不重复创建；**只有运行时不持有的会话才创建**，且 Session id 由团队键**确定性派生**（`ses_maef_<sha256(teamKey|role)[0:24]>`）⇒ 重复尝试问的是同一个会话；**冲突永不由宿主自修**（目录/模型/权限策略/顶层性/持久化不一致 ⇒ `conflict`，交人工）。
- **信封契约 v0.1.0（`packages/maef-orchestrator/src/protocol.ts` + 根 `schemas/work-loop-envelope.schema.json` + `examples/work-loop-envelope.json`）**：宿主写三种信封且只写这三种——**契约**（人类写的任务原文 `task_input`）、**控制消息**（此前报告，**携带报告正文** `reports[]`）、**指派**（Orchestrator 决定的指令）。根 `schemas/` 仍是唯一权威；带显式 `schema_version: "0.1.0"`，其它版本失败关闭。**报告以正文传递**（不再只给 id），这正是 A-5 的落点。
- **状态记录 ≠ 输出 ≠ 外来输入（`src/port.ts` + `src/attribution.ts`）**：`PortMessage.kind` 增加 `"idle"`（原生状态记录：回合结束）与 `"state"`（其它会话记录）；二者**都不是**输出，也**永不**被读成外来 user/synthetic 输入；尾部只数真实输出。
- **真实绑定的守卫（`src/types.ts` + `src/service.ts`）**：`RoleBinding.synthetic=false` 且带 `nativeProof`（读回证据：目录、顶层性、模型、权限策略、时间）；真实模式**显式授权并核验绑定**，**不**把真实会话谎称为 synthetic，**不**删除既有守卫；替身入口与真实模式**区分**保留。
- **等待角色与 ACK 比对（`src/service.ts`）**：`advance` 增加 `waitForRoles` / `pollIntervalMs` 与一个**独立的 `"waiting"` 步**（角色仍在工作就等它，不假装推进）；ACK 与派发消息键不符即 `ack_mismatch`/unknown，**不重发**。
- **唯一入口点（`packages/maef-cli/src/work-loop-commands.ts` + `src/cli.ts`）**：`maef work-loop start --config <file>` / `maef work-loop status --run-id <id>`。负责人只写一份配置并启动一条命令；宿主依次做：`verifyWorkLoopScope` 的 **13 项具名检查**（回环实例、凭据环境变量有值、项目目录存在、目录即被批准目录、provider/模型即被批准者、预算/墙钟/请求期限均在批准值内、deny-all 时任务未越权授予、隔离 provider 的 `canonical ≠ provider id` 且携带该模型且其环境变量有值——**直接关闭 run-04 的自指 canonical 缺陷**）→ 建或复用三个角色绑定 → 提交契约 → 按宿主校验过的决定派发 → 收集**真实**报告 → 输出完成或**暂停**（`blocked_reason`）。**负责人不再手工创建 Session、不复制 Session id、不在角色之间转述消息。** 宿主**不写**任何角色的判断或报告；模型文本**不得**扩大批准范围（Orchestrator 的决定要过 `checkScopeSubset` 与 `validateTaskPolicy`）；Guardian 可以 `approved` 通过，宿主**不**替它编造缺陷。
- **合成替身（`tests/fixtures/native-service.ts`）**：说 OpenCode 2.3.0 线格式（幂等创建、`{data:…}` 包裹、游标+方向⇒400、`idle` 记录、assistant 消息**不带** `sessionID`），并提供故障旋钮（`promptStatus` / `promptFailures` / `promptDelayMs` / `ackIdOverride` / `ackTypeOverride` / `ackSessionOverride` / `createStatus` / `injectForeignInput` / `pageSize` / `setBusy`）。**它证明宿主如何驱动真实线路，不证明真实运行时或模型的行为。**
- **本轮实测（真实退出码）**：四个新测试文件单独跑退出码均为 0（端口 **14/14**、团队 **12/12**、原生闭环 **7/7**、入口点 **8/8**）；`pnpm run typecheck` **0**；`pnpm run lint` **0**；`pnpm run test` **0**（**35 个文件 / 489 项**通过）；`pnpm run security` **0**（无秘密发现）；`python scripts/validate-kit.py` **0**（12 schema / 12 正例 / **87** 负例 / **10** 任务卡 / 17 必需 AC / 依赖无环）；`pnpm run verify` **0**。
- **边界**：本轮**未**启动真实原生实例、**未**创建真实原生 Session、**未**发真实提示、**未**调用模型或上游 API、**未**读真实凭据、**未**盘点用户会话、**未**注册 Desktop、**未**做工具回合权限负例；**未**新增或升级任何外部依赖（只加了工作区内的 `@maef/orchestrator` 链接）；**未**提交/push/发布/部署/访问生产；**未**读写 native lab 及其 9/4 账本；**未**改写 run-01…run-05 的账本与原始 evidence/journal。**合成通过不等于真实多 Agent 能力通过**；B1-S1 保持 blocked/blocked，release 必需列表未扩大，旧 9/4 原生预算偏差原样保留未追认。
- **下一步（需新的负责人签发）**：真实三角色无工具互操作——报告第 8 节给出完整的隔离 provider 配置、`work-loop.config.json` 与命令；**预算候选 6**（= 观测到的 **5** 次实际派发序列 + 1 次返工余量；最低值 5），该数字**由实际派发序列算出**，不是沿用历史值；deny-all 的真实拦截另需**独立的工具回合负例**。


## 2026-11-17 追加：真实工作流接线的集中修复包（NWL-01…NWL-10）

依据：负责人实际转交的执行合同 `docs/tasks/MAEF-native-work-loop-adapter-repair.md`；复核 `docs/reviews/MAEF-native-work-loop-adapter-review.md` 及其 `review-evidence.json` / `review-snapshot.json`；交付报告 `docs/reviews/MAEF-native-work-loop-adapter-repair-result.md`。本节只登记该合同范围内的事实；**不扩大到真实原生调用、提交或发布**；本轮**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、用户会话盘点 0、Desktop 注册 0、真实工具负例 0**。

- **NWL-01（角色档案真正送达角色）**：信封契约 **0.1.0 → 0.2.0**，三种信封**必填** `role_profile`＝{固定职责、禁止事项、根 `schemas/` 的权威输出契约原文（`$id` + `required` + 完整 `document`）}；契约给 Orchestrator 的档案不得发给 Guardian；宿主拒绝其它版本（失败关闭），角色**输出**契约（intent / report）仍是 **0.1.0**。合成服务**从收到的档案**读角色与契约并按契约作答（不再靠会话标题、也不再靠自己脑子里的格式）；宿主不发档案 ⇒ 替身答不出合法契约 ⇒ 运行暂停、0 报告。
- **NWL-02（未尝试 vs 可能已尝试）**：绑定状态新增 **`planned`**（未尝试）；`creating` / `unknown` ＝ 可能已尝试。创建前**两次落盘**（planned → creating）**再**调运行时；读回为 null 且状态非 planned ⇒ **不创建**、落 unknown 并写证据；只有**人工批准**的 `approveBindingRecovery(teamKey, role, note)` 才能放回 planned（备注写入证据；本包**未**接命令行）。
- **NWL-03（页上限即不完整）**：原生端口的 64 页上限成为**显式边界**——到上限而运行时仍指向下一页 ⇒ 抛错并标 `details.reason="pagination_incomplete"`；宿主映射为**阻塞** `pagination_incomplete`，不再返回前缀当全集；游标成环（不再只是自环）拒绝。
- **NWL-04（尾部读穿状态记录）**：`readTail` 改为**循环**，穿过 `idle`/`state` 一直读到真正末尾（与本轮共享同一绝对截止）：藏着外来输入 ⇒ 阻塞 `foreign_input`；藏着第二个回答 ⇒ unknown `boundary_not_stable`；游标成环 ⇒ `pagination_incomplete`；超时/超页 ⇒ 不完整。
- **NWL-05（真实配置形状 + 实例有效目录）**：provider 检查按**已验证的真实形状**核对（顶层 **`providers`**、`canonical` 非空且**不自指**、`env` 名字列表、`settings.apiKey` 必须是**字符串插值** `"{env:NAME}"`、`models` 含本次模型、每个环境变量确有值）；**新增运行实例模型目录核对**（`GET /api/model?location[directory]=…`，2.3.0 的 deepObject 形状）：模型不在目录里或被标 `deprecated` ⇒ 拒绝，**文件里写着模型不算数**。
- **NWL-06（拒绝重定向 + 严格 origin）**：新增 `packages/maef-adapter-opencode/src/native-url.ts`：地址按**完整 origin** 校验（scheme http/https、回环 host、无 userinfo、无 path、无 query、无 fragment）；端口与网关一律 `redirect: "manual"`，任何 3xx 视为失败、**不重发也不转发正文**；CLI 的实例检查改为整 origin。
- **NWL-07（一个团队一个驱动者）**：新增**团队租约**（`TeamLease` / `teamLeasePath`，落在**项目目录**下，不随运行目录变化；复用 `@maef/core` 的 `CoreInstanceLock`）：换运行目录、换进程都撞同一把锁；取不到 ⇒ 抛 `CONFLICT`，**零创建、零派发**。
- **NWL-08（status 真正只读）**：新增 `WorkLoopStore.openReadOnly(file)`（`new Database(file, { readonly: true, fileMustExist: true })`）：**不建表、不迁移、不写索引、不接管 owner**；只读路径对**旧结构**友好（缺表 ⇒ 空列表、缺列 ⇒ 空值），文件形状**一字不改**；`status` 改走该路径。
- **NWL-09（检查全部前置）**：顺序改为 配置 → 范围核对（**14 项**，新增实例模型目录检查）→ **Core 身份** → **TaskPolicy** → **信封契约预检** → 团队租约 → 才建库/建会话/派发；缺 Core 身份等情形下**连工作循环文件都不落地**；修正 `listOf` **问题收集晚于抛错**的顺序缺陷。
- **NWL-10（原生必需字段严格验证）**：缺失、非法或**不可实现**的 `time.created` **不再补 1970/当前时间**，改为「没有时间」由宿主拒绝（`input_timestamp_invalid` / `output_timestamp_invalid`）；**不**为 assistant 强加它本来没有的 session 字段——归属仍来自已核验绑定。
- **更正原交付报告的两处过度声明**：「13 项检查全部在创建前完成」**不成立**（修复前缺 Core 身份会先建三个原生 Session 再报错）；「预算 6 = 一轮返工余量」**不成立**（成功路径 **5** 次；一轮完整返工＝**再 4** 次 ⇒ 合计 **9** 次；候选应为**严格 5** 或 **9**）。原文保留，更正登记在原报告文首。
- **模型与套餐通路（按负责人本轮指示）**：代码与配置中的模型改为 **MiniMax Token Plan - GO / MiniMax - M3.1 - Flash**（provider `minimax-cn-coding-plan-go`、model `MiniMax-M3.1-Flash`、凭据来源变量 `MINIMAX_API_KEY_GO`）；历史文档、清单与 run-01…run-05 的原始 evidence/journal **一律未改**。
- **本轮实测（真实退出码）**：端口 **23/23**、团队 **15/15**、归属 **24/24**、原生闭环 **9/9**、入口点 **22/22**（各文件单独跑退出码均为 0）；`pnpm run typecheck` **0**、`pnpm run lint` **0**、`pnpm run security` **0**、`python scripts/validate-kit.py` **0**（12 schema / 12 正例 / 87 负例 / **11** 任务卡 / 17 必需 AC）、`pnpm run verify` **0**、根测试 **35 个文件 / 522 项通过**（修复前 489，**+33**）。**本包亲自跑出的红只有两项**（NWL-05 的入口点测试 3 项失败、NWL-08 的旧结构查询缺表）；其余八项是**先改实现后加忠实反例**，红证据引用复核方的实测值，本包**未**在旧实现上重跑红。
- **边界**：本轮**未**新增或升级任何依赖；**无** git 写入/提交/push，未发布/部署/访问生产；**未**读写 native lab 及其 9/4 账本；**未**改写 run-01…run-05 的账本与原始 evidence/journal。**合成通过不等于真实多 Agent 能力通过**；B1-S1 保持 blocked/blocked，release 必需列表未扩大，旧 9/4 原生预算偏差原样保留未追认。


## 2026-11-17 追加：接线修复收口（NWL-05/06/07/09 四项残留 + NWL-11 既有问题）

依据：负责人本轮实际签发的执行合同 `docs/tasks/MAEF-native-work-loop-adapter-repair-closure.md`；复核 `docs/reviews/MAEF-native-work-loop-adapter-repair-review.md` 及其 `MAEF-native-work-loop-adapter-repair-review-evidence.json` / `-review-snapshot.json`；交付报告 `docs/reviews/MAEF-native-work-loop-adapter-repair-closure-result.md`。本节只登记该合同范围内的事实；**不扩大到真实原生调用、底座落地、提交或发布**；本轮**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、用户会话盘点 0、Desktop 注册 0、真实工具负例 0、底座代码落地 0**。

- **来源归类（不把旧账算到本轮）**：NWL-05、09 是**上一包的残留**（上一包的路由核验与检查前移都不完整）；NWL-06、07 是**上一包修复引入**（`native-url.ts` 的回显、租约的释放范围）；**NWL-11 是既有问题**（上一轮原始 store 中就已存在，复核方**前轮漏检**），**不是本轮新引入**，也不改名包装成新要求。
- **NWL-01/02/03/04/08/10 确认关闭并保持关闭**：本轮不重做、不重新列为未修，只做受影响路径回归（归属 24/24、workflow 8/8、原生闭环 9/9、替身闭环 4/4、适配器端口 24/24、存储 18/18、团队 19/19）。
- **NWL-05（假 canonical 仍能通过）**：新增 `packages/maef-adapter-opencode/src/provider-route.ts`——本仓库**已核实**的路线表（别名 `minimax-cn-coding-plan-go` → canonical `minimax-cn-coding-plan` → 凭据变量 `MINIMAX_API_KEY_GO`，每条附证据出处）与从 2.3.0 二进制读出的 Minimax 家族注册 id（`minimax` / `minimax-cn` / `minimax-coding-plan` / `minimax-cn-coding-plan`）。核对规则：canonical 必须**已核实注册**且是该路线**已核实的 canonical**；provider 条目**只允许已核实字段**（自带 package/端点等**失败关闭**）；`settings` 只允许 `apiKey`；凭据必须是 `{env:<该路线已批准的变量>}` 且该变量在 `env` 名单里；**未登记的 provider id 一律失败关闭**。**目录 active 不代替此检查**；不猜 API、不以真实模型调用试错。**能力因此收窄**：其它路线需取得同等核实证据并登记后才会放行。
- **NWL-06（拒绝路径回显口令）**：`native-url.ts` 的问题串**不再插入地址**，只说「带了用户名或口令 / 带了路径 / 带了查询 / 带了片段 / 不是回环 / 协议是什么 / 不是地址」；新增 `redactNativeBaseUrl()`（去掉 userinfo、query、fragment）；端口与网关的拒绝 details 由 `baseUrl` 改为脱敏 `address`；CLI 的 `instance_is_local` 检查在**失败**时不报地址、成功时只报 origin。**拒绝行为未放宽**（非法 origin 仍被拒），`redirect: "manual"` 与 3xx 即失败保持不变。
- **NWL-07（租约未释放）**：从**成功取得租约**起，构造端口、打开工作循环文件、建队、启动与推进循环**全部**在 `try` 内；内层 `finally` 关服务、外层 `finally` **无条件**归还租约。损坏 DB、已有 writer、正常结束三种情形分别有断言；**活跃互斥未被削弱**（失败方仍零创建零派发）；长驻进程不再依赖进程退出自动解锁。
- **NWL-09（引用格式校验太晚）**：`service.ts` 把 start 输入里**不依赖团队**的部分抽成**导出的** `checkStartFacts()`（引用格式、Core 身份、任务正文、TaskPolicy），`validateStartInput()` **调用同一份**（规则与正则未改）；CLI 在建库/建会话/派发**之前**调用它。`project_ref="bad/ref"` 现在**零会话、零派发、工作循环文件不落地**。
- **NWL-11（ready→conflict）**：`store.putBinding` 的守卫改为——ready 回退到任何非 ready 状态**仍然拒绝**，但 **ready→conflict 允许并落盘**；`team.ts` 的绑定写入**合并旧证据**（冲突证据不被抹除）；`ensureTeam` 在读到**已持久化的 conflict** 时**先于任何回读**返回 conflict（不因「回读看起来正常」自动清除）；新增 `approveBindingConflictResolution(bindings, teamKey, role, note)`——**仅**人工决定 + 备注可把冲突放回 `planned`，**未接命令行**（与 `approveBindingRecovery` 同一处境）。
- **红证据（两轮，如实）**：第一轮 14 项失败中，NWL-05（4）、NWL-06（2）、NWL-11 存储层（1）为**忠实**红；NWL-07（2）与 NWL-09（1）的失败被「错误类型必须是 MaefError」的断言**挡住**，未展示真正的缺陷。改写断言并**临时回退实现**（去掉 start 事实预检、把 `lease.release()` 放回内层 `finally`、恢复 store 的 ready 守卫）后，第二轮得到 **6 项忠实红**：NWL-07「expected null not to be null」×2（租约泄漏）、NWL-09「expected 3 to be +0」（三个会话被创建，与复核记录 `session_create_calls: 3` 一致）、NWL-11「expected 'ready' to be 'conflict'」×2 与「expected true to be false」（自动继续）。随后实现按备份**还原**并复跑为绿。
- **实测（真实退出码）**：入口点 **32/32**、适配器端口 **24/24**、存储 **18/18**、团队 **19/19**、归属 **24/24**、workflow **8/8**、原生闭环 **9/9**、替身闭环 **4/4**（各文件单独跑退出码均为 0）；`pnpm run typecheck` **0**、`pnpm run lint` **0**、`pnpm run security` **0**、`python scripts/validate-kit.py` **0**（12 schema / 12 正例 / 87 负例 / **12** 任务卡 / 17 必需 AC）、`pnpm run verify` **0**、根测试 **35 个文件 / 539 项通过**（本轮前 522，**+17**）。
- **更正**：上一份报告「十个根因逐一关掉」**不成立**——确认关闭的是六项（NWL-01/02/03/04/08/10），其余五项由本包关闭；原报告**原文保留**，更正登记在文首。
- **边界**：本轮**未**新增或升级任何依赖；**无** git 写入/提交/push，未发布/部署/访问生产；**未**读写 native lab 及其 9/4 账本；**未**改写 run-01…run-05 的账本与原始 evidence/journal；**未**落地统一底座。**合成通过不等于真实多 Agent 能力通过**；B1-S1 保持 blocked/blocked，release 必需列表未扩大，旧 9/4 原生预算偏差原样保留未追认。


## 2026-11-17 追加：接线修复的两条补齐路径（NWL-05 模型条目覆盖、NWL-11 批准复查≠批准创建）

依据：负责人本轮实际签发的范围（**仅 NWL-05、NWL-11**），来自 `docs/reviews/MAEF-native-work-loop-adapter-repair-closure-review.md` 最后一节「给 OpenCode 的最小后续范围」；上一轮交付 `docs/reviews/MAEF-native-work-loop-adapter-repair-closure-result.md`；本轮交付 `docs/reviews/MAEF-native-work-loop-adapter-two-paths-result.md`。本节只登记该范围内的事实；**不扩大到真实原生调用、底座落地、提交或发布**；本轮**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、用户会话盘点 0、Desktop 注册 0、真实工具负例 0、底座代码落地 0、新增依赖 0、新增 provider 0**。

- **来源归类**：NWL-05 是**上一轮的残留**（**同一根因的嵌套路径**：上一轮核对了 provider 顶层与 settings 字段，**没有**核对 `models` 内部）；NWL-11 是**上一轮修复引入**（上一轮新增的 `approveBindingConflictResolution` 把绑定写成 `planned`，而 `planned` 是**唯一**允许 create 的状态，于是「批准复查」被放大成「批准创建」）。两条都在**同一根因**下登记，**不新增 ID**。
- **NWL-05（模型条目内部按已核实形状核验）**：固定 2.3.0 客户端在模型条目上支持 `modelID / package / settings / headers / body / variants` 等字段，顶层路线合法**不能**排除模型级把实际运行路径换掉，同名 active 目录也**不能**证明该覆盖是获准的。`checkProviderRoute()` 增加 `models` 一层的形状核对：`models` 必须是模型定义的映射；每个条目必须是**对象**；每个条目**不得携带任何字段**——本仓库只核实过**空的模型定义**，故**只有空定义被接受**；拒绝按**形状**做（任何字段都拒），不是按字段名黑名单，因此 `package`/`settings`/`headers`/`body`/`variants`/`modelID`/`id`/`name` 及将来任何字段一律被拒。**未**新增 provider、**未**新增依赖、**未**新增网络请求（检查纯本地）；CLI **未改动**，自动获得该层核对。
- **NWL-11（批准复查不等于批准创建）**：新增绑定状态 **`recheck`**（`BindingState`；`state` 列是 TEXT 且无 CHECK 约束 ⇒ **无需迁移**）。语义：「人工批准**再看一次已有的那条记录**」，**不是**创建许可。批准后的行为：**404 ⇒ 继续阻塞、零 create**、绑定保持 `recheck`；**原记录完整匹配 ⇒ 恢复为 `ready`**；**不匹配 ⇒ 仍为 `conflict`**；**历史证据保留**。`approveBindingConflictResolution` 的目标状态由 `planned` 改为 `recheck`，证据文字写明「该决定不批准任何创建」；`approveBindingRecovery` 对 `recheck` 绑定**明确拒绝**（「批准再看一下」与「批准重建」是两个决定，后者不在本包内）⇒ **批准复查无法被升级成创建**。附带把**冲突原因**写入绑定证据（原先只有读回的事实），使人工复查有据。`store.ts` **未改动**：既有守卫「ready 只可写成 ready 或 conflict」原样有效（`recheck` 属非 ready，被拒）⇒ **ready 不回退意图的保护未放宽**。
- **红证据（先复现后改实现）**：NWL-05——新测试 `provider-route.test.ts` **4 项红**「expected true to be false」（检查器接受了模型级覆盖）+ CLI 端到端 **1 项红**（入口点未拒绝）；NWL-11——「does not create a session when a human only approved a re-check」**红**「expected true to be false」（`after.ok=true`，宿主**真的创建了会话**，与复核方观测到的 `outcome=ready / extraCreates=1` 一致），另 2 项红于「冲突原因未落盘」。
- **实测（真实退出码）**：`provider-route.test.ts` **5/5**（新文件）、团队 **22/22**、入口点 **33/33**、适配器端口 **24/24**、存储 **18/18**、归属 **24/24**、workflow **8/8**、原生闭环 **9/9**、替身闭环 **4/4**（各文件单独跑退出码均为 0）；`pnpm run typecheck` **0**、`pnpm run lint` **0**、`pnpm run security` **0**、`python scripts/validate-kit.py` **0**（12 schema / 12 正例 / 87 负例 / **13** 任务卡 / 17 必需 AC）、`pnpm run verify` **0**、根测试 **36 个文件 / 548 项通过**（本轮前 35 / 539，**+1 文件 / +9 项**）。
- **其余九项保持关闭**：NWL-01/02/03/04/06/07/08/09/10 **不重做、不重新列为未修、不降低保护**，只做受影响路径回归。
- **更正**：上一份收口报告中 NWL-05 与 NWL-11 的「已关闭」**当时不成立**；原报告**原文保留**，更正登记在文首。
- **边界**：本轮**未**新增 provider、依赖、重建功能或恢复命令行；**无** git 写入/提交/push，未发布/部署/访问生产；**未**读写 native lab 及其 9/4 账本；**未**改写 run-01…run-05 的账本与原始 evidence/journal；**未**落地统一底座。**合成通过不等于真实多 Agent 能力通过**；B1-S1 保持 blocked/blocked，release 必需列表未扩大，旧 9/4 原生预算偏差原样保留未追认；**5/9 是宿主逻辑派发预算，不等于上游请求数或套餐扣量**。


## 2026-11-17 追加：Coding 团队底座作为唯一规范资产（唯一来源、按角色实例化、运行绑定版本与摘要）

依据：负责人本轮**实际答复**「认可该草案，按此落地」（获批正文 `docs/proposals/CODING-TEAM-BASELINE-0.1-review.md`，SHA256 `dfb318a1790f5f413083c55f2e11d7373dfe928c22ec62d9e9d4e34b3671143e`，与实施任务记录的摘要一致）；执行合同 `docs/tasks/MAEF-coding-team-baseline-implementation.md`；交付报告 `docs/reviews/MAEF-coding-team-baseline-result.md`。本节只登记该合同范围内的事实；**不扩大到真实原生调用、工具负例、提交或发布**；本轮**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、用户会话盘点 0、Desktop 注册 0、真实工具负例 0、新增依赖 0、新增 provider 0**。

- **唯一可编辑来源**：新增 `policies/coding-team.json`（`baseline_id=maef.coding-team`，`baseline_version=0.1.0`，`schema_version=0.1.0`）：共同规则 **BASE-01…BASE-08** 与三个角色（Orchestrator / Builder / Guardian）的**职责、必须做到、禁止、最低交付**，以及**引用**（不是复制）根 `schemas/` 的输出契约与项目规则（`.sop/docs/constitution.md`、`.sop/tasks.json`）。结构契约 `schemas/coding-team-baseline.schema.json` + 结构样例 `examples/coding-team-baseline.json`。
- **删除第二份正文来源**：`protocol.ts` 中的 `ROLE_DUTY` / `ROLE_FORBIDDEN_COMMON` / `ROLE_FORBIDDEN` / `ROLE_OUTPUT_SCHEMA` **删除**；改为 `packages/maef-orchestrator/src/baseline.ts` 的**统一加载器**（`loadCodingTeamBaseline` / `roleBaselineView` / `baselineBinding` / `sameBaseline`）：按根契约校验，并额外要求**恰好 BASE-01…BASE-08**、三个角色齐备、`output_contracts` 指向的根 schema **真实存在**；任一不满足 ⇒ **失败关闭**，**没有**内置副本可退化（代码里**不再**有第二份正文）。
- **按角色实例化与注入**：宿主从资产生成角色视图＝「共同八条＋该角色正文＋权威输出契约」，连同 `baseline_id / baseline_version / baseline_sha256` 写进每条发给该角色的信封 `role_profile`；信封契约 **0.2.0 → 0.3.0**（新增必填 `baseline_id/baseline_version/baseline_sha256/common_rules/title/duty/must_do/minimum_delivery/project_rules`，宿主拒绝其它版本）。**注入方式如实记录**：普通消息正文里的 `role_profile`，**不是**系统提示词。
- **运行绑定版本与摘要**：运行库新增三列（`baseline_id / baseline_version / baseline_sha256`，TEXT，默认空，**无需迁移**）；运行导出携带 `baseline` 对象；底座变更后在途运行**暂停**（`baseline_version_mismatch`），检查点在 `step()`（**发送之前**）与 `resumeLocked()` 两处；恢复需**原版资产仍可读**，否则明确阻塞，**不静默换版**。
- **固定底座与动态内容分开**：底座只含规则与引用；任务正文、报告、权限策略、预算与期限留在运行与信封（信封的 `task_input / reports / files / commands / network` 仍是动态部分）。
- **不把本次运行的限制写成通用禁令**：原「You may not call a tool: this run denies every action.」**从固定规则中移除**；**当前运行的 deny-all 与其它保护未放宽**——工具权限仍由运行时**完整拒绝策略**（`DEFAULT_DENY_POLICY`）与配置核对（`scope.deny_all`）保证。
- **范围纪律**：未新增按角色多模型配置、自动切换或复杂上下文管理；未改宪法 0.2 正文、人工审批、release 必需列表与验收标准；未重构 Core、GUI 或 provider 路线；NWL-01…NWL-11 保持关闭，只做受影响回归。
- **实测（真实退出码）**：新增 `baseline.test.ts` **23/23**、`baseline-delivery.test.ts` **3/3**（读取宿主写进三个会话的**实际正文**并逐项比对规则、角色身份与输出契约），入口点 **35/35**（本轮前 33）；`pnpm run typecheck` **0**、`pnpm run lint` **0**、`pnpm run security` **0**、`python scripts/validate-kit.py` **0**（**13** schema / **13** 正例 / **96** 负例 / **14** 任务卡 / 17 必需 AC）、`pnpm run verify` **0**、根测试 **38 个文件 / 576 项通过**（本轮前 36 / 548，**+2 文件 / +28 项**）。
- **边界**：**合成通过不等于真实模型遵守底座、真实三角色能力、权限隔离或套餐容量成立**；获批评审稿**保持字节不变**（摘要即批准记录，未在文首追加运行时来源标记）；B1-S1 保持 blocked/blocked，release 必需列表未扩大，旧 9/4 原生预算偏差原样保留未追认。

## 2026-11-17 追加：Coding 团队底座独立复核修复包（CTB-01…CTB-04）的设计与实测

依据：执行合同 `docs/tasks/MAEF-coding-team-baseline-review-fix.md`；独立复核 `docs/reviews/MAEF-coding-team-baseline-review.md`（CTB-01…CTB-04）；交付 `docs/reviews/MAEF-coding-team-baseline-review-fix-result.md`。本节只登记该合同范围内的事实；**不扩大到真实原生调用、工具负例、提交或发布**；本轮**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、用户会话盘点 0、Desktop 注册 0、真实工具负例 0、新增依赖 0、新增 provider 0**。

- **CTB-01 批准锚点（生效核对）**：新增 `policies/coding-team.approval.json`（**仅元数据**：`baseline_id`、`approved_version`、`approved_content_sha256`、`approval_document`、`approval_document_sha256`、`approved_on`、`approval` 原文；**不含任何规则正文**）。资产 `policies/coding-team.json` 新增 `effective` 块（`approved_version` / `content_sha256` / `anchor`）；结构契约 `schemas/coding-team-baseline.schema.json` `schema_version` **0.1.0 → 0.2.0**。`baseline.ts` 新增 `normativeContentDigest`（对 `baseline_id / baseline_version / common_rules / output_contracts / project_rules / roles` 的规范化 JSON 求 SHA-256，**元数据不参与**）、`loadBaselineApproval`（锚点缺失/不可读/非 JSON/字段缺失/摘要格式非法 ⇒ 拒绝）、`approvalProblems`（资产 id、版本、声明摘要、**实读规范摘要**、`source.document` 与 `source.sha256` 必须与锚点一致）。未知内容版本、同版本改写共同条款或角色正文、元数据或摘要不符、锚点缺失或损坏**一律拒绝**；**没有默认副本**可退化。宿主**从不写锚点、从不自算批准**；夹具自写锚点只存在于测试夹具。
- **CTB-02 契约适用性与固定视图身份**：契约仍唯一维护在根 `schemas/`；角色映射只保存必要元数据。`contracts.ts` 的 `INTENT_SCHEMA_NAME` / `REPORT_SCHEMA_NAME` 成为**宿主实际解析的契约**的唯一来源；`baseline.ts` 的契约检查由「文件存在」升级为「名称 == 宿主为该角色解析的契约 **且** 形状可解析」（Orchestrator 须 `required.decision` 且 `decision.enum` 含 `dispatch/pause/summarize`；report 须 `required` 含 `role/outcome/summary` 且 `properties` 声明 `artifacts`/`findings`）。运行库新增表 `work_loop_role_views`（`run_id, role, contract_schema, contract_sha256, view_sha256, created_at`）：`contract_sha256 = sha256(canonicalJson(契约文档))`、`view_sha256 = sha256(canonicalJson(role_profile))`；重启恢复时重新读取并逐一比对，**不一致即显式阻塞**，不静默采用已变化的契约或视图。
- **CTB-03 项目规则实际送达**：新增 `packages/maef-orchestrator/src/project-rules.ts`。宿主在**已授权项目目录内**读取材料并校验：越界引用（`..`）、绝对路径、材料不存在、不是文件、超长（> 20000 字符）⇒ `POLICY_VIOLATION` 失败关闭。`kind = document` 送达全文（`.sop/docs/constitution.md`）；`kind = task_ledger` **只投递给本任务的卡片**（`.sop/tasks.json` 中 `id == task_ref` 的那一张，字段白名单 `id/title/phase/status/verification/ac_ids/depends_on/owner/implementation/tests/evidence`），其余任务卡片与其它项目资料**不投递**。每个投递视图带 `source`（项目内相对路径）、`sha256`（所投递内容摘要）、`scope`（`document` / `task_card`）与 `content`。资产 `project_rules` 每项新增必填 `kind`；信封契约 **0.3.0 → 0.4.0**（`role_profile` 新增必填 `project_rule_views`，`project_rules` 项新增 `kind`），`protocol.ts` 的 `profileProblems` 要求**资产声明的每条项目规则都必须有已投递材料**（只声明不投递 ⇒ 拒绝）。角色**没有**新增任何文件/网络工具权限，注入方式仍是**普通消息正文里的 profile**，不是系统提示词。
- **CTB-04 终态优先**：`service.ts` 的 `resumeLocked` **先判终态**（`completed` / `failed` ⇒ 立即拒绝且**零写入**：不写 pause/resume/事件/派发、不占预算、不改团队 owner），随后才做底座与视图失配检查；`store.ts` 的 `commitPause` / `commitResume` / `commitIntent` / `commitReport` 各加终态守卫 `assertNotFinal`；`planNext` 对终态运行**不重建**。合法暂停运行遇失配仍阻塞且**零发送**；合法原版恢复仍通过。
- **口径澄清（不新增实时监听）**：同一宿主持有已加载快照时，磁盘资产变化**不会**自动刷新、不会自动暂停、不会改变已发出的消息；失配检测只发生在**加载另一份资产**（显式 `policy_dir` 或重启）与**重启后恢复在途运行**两处，且都在发送之前。**没有**文件监听、轮询或 mtime 比较；「实时侦测磁盘变化」不是本包能力。
- **范围纪律**：未改获批正文含义（共同八条与三个角色正文逐字未改，仅新增结构性元数据 `effective` 与 `project_rules[].kind`）；获批审阅原文 `docs/proposals/CODING_TEAM_BASELINE-0.1-review.md` **保持字节不变**；未改宪法 0.2 正文、人工审批、release 必需列表与验收标准；未重构 Core、GUI 或 provider 路线；未新增或升级外部依赖；未新增 provider；NWL-01…NWL-11 保持关闭。
- **实测（真实退出码）**：新增 `packages/maef-orchestrator/tests/baseline-fix.test.ts` **24/24**（CTB-01 8 项、CTB-02 5 项、CTB-03 8 项、CTB-04 3 项）；入口点 `tests/integration/work-loop-cli.test.ts` 新增「the refusals of the asset and of the project rules」**6 项**（被拒时零会话、零 prompt、无 `work-loop.db`）；根测试 **39 个文件 / 607 项通过**（本轮前 38 / 576）；集成测试 **7 个文件 / 69 项通过**；`pnpm run typecheck` **0**、`pnpm run lint` **0**、`pnpm run security` **0**、`pnpm run verify` **0**、`python scripts/validate-kit.py` **0**（**13** schema / **13** 正例 / **108** 负例（本轮前 96）/ **14** 任务卡 / **17** 必需 AC）。
- **摘要口径（权威）**：获批审阅原文 `dfb318a1790f5f413083c55f2e11d7373dfe928c22ec62d9e9d4e34b3671143e`（字节未变）；资产**规范内容**摘要 `56f177aa64b2dfeb3b8e4401cd3baf85dfd810acee87e9008b5ffcf73aba7ef3`；资产**文件**摘要 `10f38048610d664b874e05a9f4cde3faaffb97858e2a5cf24aa3ac0f12a10ac2`（复核报告记录的旧值 `683fa2d0…` 与本轮中间态 `c7453e20…` **均已作废**）；批准锚点文件摘要 `b463456095ea33cf122237e01f82da261b2cc9db48a91e48552312b393f9a014`。
- **边界**：**合成通过不等于真实模型遵守底座、真实三角色能力、权限隔离或套餐容量成立**；真实三角色互操作、deny-all 的真实拦截、真实模型遵守、实际账户扣减与 Token Plan 容量观测、BR-08 **仍 NOT_RUN**；B1-S1 保持 blocked/blocked，release 必需列表未扩大，旧 9/4 原生预算偏差原样保留未追认。

## 2026-11-17 追加：Coding 团队底座修复残留（CTB-02 恢复入口的共享绑定守卫、CTB-03 真实目标读取边界）的设计与实测

依据：负责人转交本包即签发本地修复，执行合同 `docs/tasks/MAEF-coding-team-baseline-fix-residuals.md`；独立复核 `docs/reviews/MAEF-coding-team-baseline-fix-review.md`（登记两个残留 CTB-02、CTB-03 与一条非阻塞元数据记录）；交付 `docs/reviews/MAEF-coding-team-baseline-fix-residuals-result.md`。本节只登记该合同范围内的事实；**不扩大到真实原生调用、工具负例、提交或发布**；本轮**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、用户会话盘点 0、Desktop 注册 0、真实工具负例 0、新增依赖 0、新增 provider 0**。

- **CTB-02 共享绑定守卫（恢复入口漏掉绑定检查的根因与修复）**：绑定守卫此前只挂在推进入口 `step()`；恢复入口 `reconcile()` 自己读会话、做归属结算并直接调用 `handleIntent` / `handleReport`，而这两个处理函数当时各自**没有**守卫 ⇒ 重启后底座、契约或项目材料变化的运行，恢复入口会在运行从未收到的规范下结算旧派发、接受报告并准备下一派发（复核观测：`reconcile` 返回 `converged`，派发 `[unknown]`→`[completed, prepared]`，`blocked=null`，`sendCount` 仍为 1）。修复：`baselineMismatch(run)` 成为**唯一**的绑定判定（底座三元组 `baseline_id` / `baseline_version` / `baseline_sha256` ＋ 每角色 `contract_sha256` / `view_sha256`），被**三处共用**——`reconcile()` 的归属循环之前、`handleIntent()`、`handleReport()`；失配时写事件 `run.binding_mismatch`（含失配原因与在途派发清单）、`pause(reason="baseline_version_mismatch")`、返回 `outcome="still_unknown"`。守卫位于**任何有业务效果的结算之前**（归属结算、报告接受、下一派发准备、终态改变），因此失配时**不结算、不接受报告、不准备下一派发**，且不匹配回答**不**被登记为已认可报告（守卫在 `parseIntent` / `parseReport` 之前）。保留不改变业务状态的原始观察（`dispatch.late_observation`）。**终态优先**：守卫分支只在 `run.state` 不是 `completed` / `failed` 时写入（终态运行零写入）。**绝对期限优先**：`reconcile()` 的期限判定仍在守卫之前。阻塞原因可见：`status()` 在 `paused` 且最后一条暂停为 `baseline_version_mismatch` 时 `blockedReason` 取 `baseline_version_mismatch`（优先于 `unknown_outcome`，既有 `unknown_outcome` 断言不受影响）。
- **CTB-03 真实目标读取边界（路径检查可被目录链接绕过的根因与修复）**：`readOne` 原先只做**词法字符串**检查（`resolve` / `relative`，绝对路径与 `..` 越界），随后 `statSync` / `readFileSync` **跟随链接**读取 ⇒ 名称在项目内、真实目标在项目外的材料被交付（复核反例：项目 `.sop` 是 junction，读取返回 `accepted=true`、`outsideContentDelivered=true`）。策略一句话：**材料的真实目标必须在授权项目的真实根之内**。`readProjectRuleViews` 先 `realpathSync(projectDir)` 得**真实根** `realRoot`；`readOne` 在词法检查之后 `realpathSync(path)` 得**真实目标** `realTarget`，用 `relative(realRoot, realTarget)` 判越界（`""` / 以 `..` 开头 / `isAbsolute` 一律拒绝；**跨卷目标无法落在根内**，`isAbsolute` 分支以同一理由拒绝）；最后**从已核对的 `realTarget` 读取字节**。目录 junction、文件链接、祖先链接（链接在持有材料的目录上）在 `realpath` 处收敛为同一真实目标 ⇒ **同一策略**覆盖三类链接。项目通过别名到达时按 `realRoot` 判定：别名不扩大范围、不把一个项目误认成另一个项目；真实目标仍在根内的链接是同一项目的同一份内容，正常交付。
- **非阻塞元数据（批准信息不重复）**：复核记录「批准日期/批准原文与锚点未逐字段比较」。本轮采用复核给出的**校验重复字段**口径（不新增审批产品）：`baseline.ts` 的 `approvalProblems` 逐字段比较 `source.approved_on` ↔ 锚点 `approved_on`、`source.approval` ↔ 锚点 `approval`，不一致即拒绝加载。**锚点仍是唯一记录**；**未自动生成任何批准，未改动规范正文，未新增依赖**。
- **反例与忠实性**：新增 `packages/maef-orchestrator/tests/baseline-residuals.test.ts`（**19 项 = 18 通过 + 1 条件跳过**）：CTB-02 九项（重启后底座/契约/项目材料三种变化 × `unknown` 与 `sent` 在途状态 × Orchestrator 意图与 Builder/Guardian 报告；正确绑定仍收敛且不重发；终态保护；绝对期限）、批准元数据三项、CTB-03 七项（junction、祖先链接、文件链接〔本机 `EPERM` 条件跳过〕、别名交付、别名不误认另一项目、项目内链接交付、启动时零运行零发送）。CLI 负例追加于 `tests/integration/work-loop-cli.test.ts`：材料经 junction 越出项目 ⇒ 拒绝码 `INVALID_INPUT`、**零会话创建**、**零 prompt**、**无 `work-loop.db`**。忠实性验证：临时回退三处守卫与真实目标检查后同一测试文件 **9 项红**（CTB-02 六项 ＋ CTB-03 三项），临时探针打印修复前观测 `BEFORE {"dispatches":["orchestrator:unknown"],"blocked":"unknown_outcome","sends":1}` / `AFTER {"outcome":"converged","dispatches":["orchestrator:completed","builder:prepared"],"blocked":null,"sends":1}`，与复核记录一致；随后按备份**还原**实现并复跑为绿，临时探针文件已删除。替身新增选项 `wrongAckFromSend`（第 N 次及以后的发送返回错误 ACK），只用于忠实复刻复核反例，不改被测语义。
- **范围纪律**：未改获批规范正文含义（共同八条与三个角色正文逐字未改）；未改资产 `policies/coding-team.json` 与批准锚点 `policies/coding-team.approval.json`；未改宪法 0.2 正文、人工审批流程、release 必需列表与验收标准；未重构整个框架、未新增或升级外部依赖、未新增 provider、未改 provider 路线；CTB-01/CTB-04 与 NWL-01…NWL-11 只跑受影响回归，语义未改；未改 Core、GUI 与 Desktop 插件。
- **实测（真实退出码）**：`pnpm run typecheck` **0**、`pnpm run lint` **0**、`pnpm run security` **0**、`pnpm run verify` **0**；`pnpm run test` **0**（**40 个文件 / 626 项通过 + 1 跳过 = 627**，本包前 39 / 607）；`pnpm run test:integration` **0**（**7 个文件 / 70 项**，本包前 69；`work-loop-cli.test.ts` **42/42**，本包前 41）；`python scripts/validate-kit.py` **0**（**13** schema / **13** 正例 / **108** 负例 / **16** 任务卡 / **17** 必需 AC / 依赖无环；`runtime_tests`、`sop_L4` 仍 `NOT_RUN`，`human_approvals` 仍 `PENDING`）。
- **摘要口径（权威，本包未改动这些文件）**：获批审阅原文 `dfb318a1790f5f413083c55f2e11d7373dfe928c22ec62d9e9d4e34b3671143e`（字节未变）；资产**规范内容**摘要 `56f177aa64b2dfeb3b8e4401cd3baf85dfd810acee87e9008b5ffcf73aba7ef3`；资产**文件**摘要 `10f38048610d664b874e05a9f4cde3faaffb97858e2a5cf24aa3ac0f12a10ac2`；批准锚点文件摘要 `b463456095ea33cf122237e01f82da261b2cc9db48a91e48552312b393f9a014`。本包改动文件摘要：`service.ts` `512acd3561b106461591b09c0ff2ad157359091db002a591a9a0ab4b34e206cd`、`project-rules.ts` `315105575e1113dd1b329a185de82a767365f89515c7b4a35706b7cf74ff0188`、`baseline.ts` `c1cdf92e417d094e925aab98f62f2d34137e15199c36da7c1d26d37799309451`、`fakes/fake-port.ts` `deba989778f9b4dae1d1e42030d1b142f1731e08ab7d08c8d9ffaa7d2c548379`、`tests/baseline-residuals.test.ts` `ca3ae42e6faa92e365f186040a7df32ecb63df0edd41277445dd6190c575e08c`、`tests/integration/work-loop-cli.test.ts` `094f702a8f7b6c2ab03a424210ef2b9d3f9591c0008e457cc0b01e85b4401786`。
- **边界**：**合成通过不等于真实模型遵守底座、真实三角色能力、权限隔离或套餐容量成立**；真实三角色互操作（严格 5 次派发）、工具回合负例、deny-all 的真实本地拦截、套餐容量观测 **仍 NOT_RUN**；文件链接与目录 symlink 反例在本机因无 `SeCreateSymbolicLink` 权限（`EPERM`）**未被执行**（同类策略由 junction 与祖先链接反例覆盖）；跨卷策略**未实测**（本机无第二卷）；B1-S1 保持 blocked/blocked，release 必需列表未扩大，旧 9/4 原生预算偏差原样保留未追认。

- **固定 SOP 门禁的实际结果**：`python .sop/runtime/sop.py sync --stage L2` **0**、`audit --stage L2` **0**、`check --stage L2` **0**、`guard --stage L2` **0**；`verify` **1、1、1、0、0**（连续 **3** 次退出 1，第 **4、5** 次退出 0）。失败的是 `test` 门禁，失败用例为 `plugins/maef-desktop-panel/tests/native-deadline.test.ts` 与 `tests/integration/cli-process.test.ts`——两者**都不在本包改动范围**（本包未改 Desktop 插件源码，也未改该 CLI 进程用例），且都是**时间敏感**用例：失败形态分别是「250 ms 预算内走了另一条消息分支（得到 `did not answer` 而非 `stopped answering`）」与「60 s 用例超时」。同一命令 `pnpm run test` **单独运行**退出码 **0**（**40 个文件 / 626 项通过 + 1 跳过 = 627**），该插件用例**单独运行**为 **4/4** 通过。如实登记：**固定 SOP 的 `verify` 本轮实测为 1、1、1、0、0**，不得只报 0；该失败的归因是**门禁负载下的既有不稳定**，不是本包引入的回归，但**不得据此宣称门禁稳定通过**。


## 2026-11-18 准备：真实三角色无工具协作运行包（run-01，未批准）

依据执行合同 `docs/tasks/MAEF-three-role-live-readiness.md` 与收口复核 `docs/reviews/MAEF-coding-team-baseline-final-closure.md`；交付物 `docs/tasks/MAEF-three-role-live-run-plan.md`；任务卡 `B1-S1-L`。本节由 OpenCode 执行者按固定 SOP 实际格式登记，登记依据是负责人的转交原文，**不是**助手自述，**不是**该任务文件本身构成批准。

本轮范围变化对应以下文件：

- `design.md`：新增本节，登记本轮**只产出准备件**——隔离合成项目材料、未批准的运行配置示例、静态/dry-run 校验与一页验收表。**未**启动实例、**未**调用模型、**未**读取凭据、**未**创建原生 Session、**未**取得运行批准。
- `risk.md`：新增对应一节，登记本轮新增的四条未知与边界（模型候选未实测、套餐额度不可确定、零返工预算、合成 fixture 被误当真实工程）。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：未改动，SHA256 与上次登记一致。

本轮的具体设计事实：

- **隔离布局**：全部准备件与运行产物落在 gitignored 的 `build/three-role-live/run-01/`（`.gitignore` 第 21 行 `build/`）。合成项目真实根 `…/run-01/project` 只含 fixture 宪法与合成账本（单卡 `three-role-live-01`），与正式宪法、正式账本完全隔离；底座仍只来自唯一正式资产 `policies/coding-team.json`（资产文件 SHA-256 `10f38048610d664b874e05a9f4cde3faaffb97858e2a5cf24aa3ac0f12a10ac2`、获批内容 `56f177aa64b2dfeb3b8e4401cd3baf85dfd810acee87e9008b5ffcf73aba7ef3`、锚点 `b463456095ea33cf122237e01f82da261b2cc9db48a91e48552312b393f9a014`），**未**修改规范正文、锚点或获批原文。
- **确切命令**：实例 `opencode serve --hostname 127.0.0.1 --port <n>`（2.3.0 无关闭认证的开关，口令只经 `OPENCODE_PASSWORD` 进入进程环境）；Core `node packages/maef-cli/dist/cli.js core start --data-dir <run>/core-data --run-dir <run>/run --allowed-root <run>/project --port <n>`（须以 `MAEF_OPENCODE_URL` / `MAEF_OPENCODE_PASSWORD` 指向**同一个隔离实例**，不是共享服务 28894）；驱动 `… work-loop start --config <run>/config/work-loop.config.json`；只读状态 `… work-loop status --run-id <id> --run-dir <run>/run`；收尾 `… core stop --run-dir <run>/run`。构建产物 `packages/maef-cli/dist/cli.js` 等**已存在**，本轮未重新构建。
- **预算语义**：`scope.budget` 计**宿主派发次数**，跨重启不重置，耗尽即 `budget_exhausted` 暂停。成功序列恰为 **5** 次（契约→Builder→控制→Guardian→控制/收口），故取 **5** = 零返工余量；候选 **9** 允许一轮完整返工。**回答数 ≠ 上游请求数 ≠ 套餐扣量**。收口要求 Builder `delivered` 且 Guardian `approved`（且复核指向那次交付）。
- **模型通路（候选，待负责人确认）**：provider `minimax-cn-coding-plan-go`（canonical `minimax-cn-coding-plan`，`VERIFIED_PROVIDER_ROUTES` 中唯一已验证路由）+ 凭据变量 `MINIMAX_API_KEY_GO`；模型 `MiniMax-M3.1-Flash` 为负责人指定候选，本轮**未**实测其在该实例目录中可用，运行前的 `runtime_model_catalogue` 检查失败即在任何派发之前拒绝。
- **静态校验实测**：仓库外脚本调用真实构建产物的真实函数，**10/10** 通过且退出码 0（配置读取、底座加载与摘要、项目规则读取与卡片投影、信封契约 0.4.0、任务策略、起始事实、provider 路由白名单、回环 origin、deny_all 与空授权一致）。未执行且本轮无法执行的是 `runtime_model_catalogue` 与凭据取值检查。
- **边界**：本轮**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、Desktop 注册 0、用户会话盘点 0、新增依赖 0**；真实三角色互操作、工具回合负例、deny-all 真实拦截观测、套餐容量观测均仍为 **NOT_RUN**；B1-S1 仍 blocked/blocked，release 范围未扩大，未自签验收，旧 9/4 原生预算偏差未追认。

- **补记（第四次 verify）**：在写入上一段与 `docs/PROJECT_STATUS.md` 段落之后又完成一次 `verify`，证据目录 `.sop/evidence/20261117T162558-535b6f70`，`source_unchanged=true`，`source_sha256=4ddbd14214ae0bf948c0a92e3948bb3d46ab87e757491abbe34cffa5e2699e53`，退出码 **0**，build / lint / test / security / integration 五个门禁退出码均为 **0**。因此本轮 `verify` 的实测退出码序列**最终为 1、0、0、0**；上文「1、0、0」是截至第三次的记录，按事实补记。此后本轮**又**改了两处文档表述（运行计划的步骤 4 输出形状说明与验收表 A4 的 `dispatch_id` 出处），并重写了 `docs/PROJECT_STATUS.md` 的实测句式以免预填与实测不符；因此第四次实测不再对应最终工作区，已由最后一次实测取代（见下）。

- **最后一次实测（第五次 verify）**：在修正运行计划的两处表述与 `docs/PROJECT_STATUS.md` 的实测句式之后完成，证据目录 `.sop/evidence/20261117T162841-ddc57e7b`，`source_unchanged=true`，`source_sha256=6d1d8213f7dcd8a13ea99551e660c7a7016b3b23481354119187e394cfe0735d`，退出码 **0**，build / lint / test / security / integration 五个门禁退出码均为 **0**。本次补记只写在 `.sop/` 下（不参与仓库输入指纹），因此该次实测对最终工作区仍然成立；此后本轮**未再改动仓库输入**。本轮 `verify` 的实测退出码序列最终为 **1、0、0、0、0**（第一次 1 的原因见上；其后各次 0）。


## 2026-11-18 执行：真实三角色无工具协作 run-01（真实执行一次，未收口）

依据负责人 2026-11-18 的**一次运行批准**（要点登记于 `docs/tasks/MAEF-three-role-live-run-plan.md` §0.1）与执行说明勘误 `docs/reviews/MAEF-three-role-live-readiness-review.md`（冲突处优先）；事实报告 `docs/reviews/MAEF-three-role-live-run-01-result.md`。

- **模型与摘要**：负责人明确把模型改为 provider `minimax-cn-coding-plan-go` + model `MiniMax-M2.7-highspeed`（原候选 `MiniMax-M3.1-Flash` 的记录保留在计划 §0.2 C1 与 §7）；执行前同步配置与计划的模型字段并重算摘要——工作循环配置 `6e8b5ec404fb491613274e227933e1fb67f94ba83138572df7a9928149fa871a`、隔离 provider 文件 `aeae5df9f2c9fc8e42e63d9990bf32a1f1335b97cf23180cde1e48ec87ea8f34`；底座四摘要**未变**（资产文件 `10f38048…0ac2`、获批内容 `56f177aa…7ef3`、批准锚点 `b4634560…a014`、获批原文 `dfb318a1…1143e`）。
- **实测边界（2026-11-18 更正计数）**：隔离实例**进程累计 2**（attempt 03 PID 16164、attempt 04 PID 43696，`127.0.0.1:52011`）、MAEF Core **进程累计 2**（PID 47156、PID 33616，`52101`，`store_id=store_48348cfd…`，`execution_epoch=epoch_mwkxbaw5_pxs`），其中**只有 attempt 04 有真实派发**；原生顶层 Session **3**、宿主派发 **5**（预算 5/5）、角色报告 **2**；真实上游模型请求次数**未单独计数**，套餐实际扣减 **unknown**；工具回合 0、用户会话盘点 0、Desktop 注册 0、新增依赖 0；无 Git 写入 / 提交 / push / 发布 / 部署。**范围偏差**：批准范围是「1 个隔离实例、1 个 Core」，实际启动过 2 个实例进程与 2 个 Core ⇒ **登记为范围偏差，不予追认**（未找到负责人对第二次启动的额外批准原文）。
- **运行前检查**：12 项全 ok（含 `runtime_model_catalogue` = `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed`，`status=active`；`provider_configuration` 确认「每个环境变量都有值」）；`team.outcome=ready`，三个互异顶层 Session，回读证据 15 条（顶层、目录、模型、权限策略均匹配）。
- **终态**：**`paused` / `budget_exhausted`**（`work-loop start` 退出码 **1**、`work-loop status` 退出码 **0**）。未收口的直接原因：Builder 报告 `outcome=delivered`，但 `artifacts` **只有三个场景标题**、未携带「前置状态 → 执行动作 → 可观察的期望结果」正文；Guardian 据此给出**真实结论** `outcome=blocked`（3 条「无法核对」+ 1 条「可以确认场景数量与标题」），**未**编造缺陷、**未**把无结论写成通过；补齐需第 6 次派发，而批准预算为 5 ⇒ 按批准暂停交回，不重跑、不换模型或通路、不扩预算。
- **退出与隔离**：`core stop` 退出码 **0**（只停 Core，不停 `opencode serve`）；实例按 **PID + 启动时间 + 入口 + 工作目录**核实身份后单独停止；52011 与 52101 均释放；用户共享服务 28894 未受影响；日志按口令与凭据值扫描，命中 **0** 处。
- **保留意见（不掩盖）**：隔离实例的**文件监听器**仍订阅宿主范围（`F:\`、`F:\projects\MAEF`、`.git\HEAD`、`C:\ProgramData`、`C:\Users\<用户>`、`C:\Users\<用户>\.agents\skills`）——Session 的工作目录与授权确实被限制在合成 fixture，但「运行时只接触批准目录」**不成立**。**更正（2026-11-18，依据 `docs/reviews/MAEF-three-role-live-run-01-review.md` 与 `build/three-role-live/run-02/evidence/run-02-instance-instructions.json` 的只读核对）**：本条原写的「无证据显示角色读取了这些路径」**不准确**——仓库根 `AGENTS.md` 的全文（6395 字符）**被读取**，并以 `core/instructions` 绑定到**全部三个会话**（宿主进程层面的读取，不是角色用工具去读；**角色工具访问仍无证据**）；会话环境块另含 `Workspace root folder: F:\projects\MAEF` 与含账号名的用户路径（**路径元数据**暴露）。deny-all 的**真实拦截**仍为 **NOT_RUN**；真实模型遵守信封契约**只得到部分证据**（3 份 intent、2 份 report 的形状与字段符合契约 0.4.0，角色按分工作答且互不代写）。
- **前置失败尝试 01/02/03**：均为**本地执行器缺陷或失败关闭**（PowerShell 5.1 按 gb2312 解析无 BOM 的 UTF-8 脚本、`Split-Path` 层数错误、实例 `/api/model` 在刷新目录期间 503 导致范围检查失败关闭），**零**派发、**零**模型请求、**零**额度消耗，各留证据；attempt 04 才是第一次真正执行的运行。
- **收口状态**：本轮停在「已执行、未收口」；执行者自检只是**事实报告**，**独立复核未进行**，未自签验收、未扩大 release 范围、未追认旧的 9/4 原生预算偏差。


- **本轮固定 SOP 门禁实测（run-01 执行后的收尾）**：`sync --stage L2` / `audit --stage L2` / `check --stage L2` / `guard --stage L2` 退出码均为 **0**；`validate-kit.py` 退出码 **0**（13 schema / 13 正例 / 108 负例 / 17 任务卡 / 17 必需 AC）；`scripts/security-gate.mjs` 退出码 **0**。
- **`verify` 实测退出码序列为 1、0**：第一次（证据目录 `.sop/evidence/20261117T165320-e1417ef6`）退出码 **1**，但 build / lint / test / security / integration 五个门禁退出码**均为 0**，`source_unchanged=false`——原因是该轮执行期间本轮又改写了事实报告的一处脱敏表述（**并非门禁失败**，是「输入在执行时变化」）；第二次（证据目录 `.sop/evidence/20261117T165607-d9247559`，`source_unchanged=true`，`source_sha256=90fc01c4f742fe653762129264be94e9494cd819ba60489f94e406bf613119e0`）退出码 **0**，五个门禁退出码均为 **0**。本条补记只写在 `.sop/` 下（不参与仓库输入指纹），因此第二次实测对最终工作区仍然成立。


## 2026-11-18 准备：run-02 有限准备与方案（只做文档与离线核对，未运行）

依据执行合同 `docs/tasks/MAEF-three-role-run-02-readiness.md`（负责人转交即授权本任务）、独立复核 `docs/reviews/MAEF-three-role-live-run-01-review.md` 与任务卡 `B1-S1-L`；交付物 `docs/tasks/MAEF-three-role-run-02-proposal.md`。本节由 OpenCode 执行者按固定 SOP 实际格式登记，登记依据是负责人的转交原文，**不是**该任务文件本身构成批准。

本轮范围变化对应以下文件：

- `design.md`：新增本节，登记本轮**只产出文档与只读提取**——成果正文交接约定（含正例与「仅标题」负例）、宿主文件监听四层与可行约束、实例计数与范围偏差更正、可执行路线与预算核算、启动前检查与失败即停与退出与证据保留清单。**未**启动实例、**未**调用模型、**未**读取凭据、**未**修改数据库、**未**取得运行批准。
- `risk.md`：新增对应一节，登记本轮新增的风险与未知（R-NW-53…R-NW-55 及既有条目的口径更正）。
- `requirements.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`constitution.md`、`research.md`：未改动，SHA256 与上次登记一致。
- 本轮新增受控记录：`.sop/tasks.json`（卡 `B1-S1-L` 的 checklist / `status_note` / `defer_reason` / `next_action` / `verification` 更新为 `partial`）、`.sop/reviews/design.md`（本轮范围变化登记）、`.sop/state.json`（design 复核记录重绑）、`docs/PROJECT_STATUS.md`（本轮更新）、`docs/reviews/MAEF-three-role-live-run-01-result.md`（文首更正记录 C1–C4 与 §6.1 / §7 的口径更正）。

本轮的具体设计事实：

- **成果正文交接约定落在任务级，不改 schema 与宿主代码**：只读对照确认上一轮 Builder 报告**未生成正文**（不是传输丢失）——库内存储值与第 3/4/5 次派发携带的三份副本在 `outcome/summary/artifacts/findings` 四字段上的 SHA-256 **逐字相同**（`ebef8739…f1727`），宿主 `contentOfReport()` 只取角色写下的字段、不截断。现有 `work-loop-report` v0.1.0 已能承载正文（`artifacts` 64 项 × ≤512 字符、`findings` 64 项 × ≤1000 字符、`summary` ≤4000 字符），缺口是**任务文本约定**。约定正文与完整正例 / 负例分别见 `docs/tasks/MAEF-three-role-run-02-proposal.md` §1.3–§1.4 与 `build/three-role-live/run-02/examples/`（`report-builder-positive.json` / `report-builder-titles-only.json`）。**本轮未改** `schemas/`、`packages/` 或任何应用/测试/脚本代码；「把正文齐备升级为宿主强制检查」的最小实现范围只在 §1.5 **列出供后续签发**，本包不实现。
- **监听来源已静态定位，残余边界人工待决**：安装版 OpenCode 2.3.0 的可读材料显示，AGENTS.md 从**会话目录**向上找、止于**项目目录**（会话目录在 Git 仓库内时即仓库根）；`OPENCODE_FILEWATCHER_DISABLE` / `OPENCODE_DISABLE_FILEWATCHER` = 1 可关闭 OS 文件监听；`OPENCODE_CONFIG_PROJECT_DISABLE` / `OPENCODE_DISABLE_PROJECT_CONFIG` 可关闭项目配置发现。run-02 建议组合 **A+B+C**（合成 fixture 迁出 Git 仓库、关闭文件监听器、关闭项目配置发现），**D**（插件配置 `@opencode/InstructionDiscovery` 的 `{project,global}` 形状）**未静态证实可设**，只作可选加强。**进程级隔离不成立**（实例仍以用户身份运行；`deny_all` 只约束角色工具通道，不是进程沙箱）⇒ 该残余**交负责人决定**，本包不代选、不把改 Session 权限当进程隔离。
- **计数与范围偏差更正**：上一轮授权范围是「1 个隔离实例、1 个 Core、最多 3 个顶层 Session、最多 5 次宿主派发」，实际累计启动 **2 个实例进程与 2 个 Core**，其中 attempt 03 有进程副作用（**0 派发、0 会话、0 报告、0 模型请求**），attempt 01/02 未启动任何进程 ⇒ 「三次零副作用」与「本包实例 1 个」的表述**不准确**，已更正为「两次零副作用、一次有进程副作用」；**未找到**对第二次实例启动的额外批准原文 ⇒ **登记为范围偏差，不予追认**。零 Session / 零派发已用只读证据补回（`build/three-role-live/run-02/evidence/run-02-counts.json`：实例库 `session_v2` 3 行且 `time_created` 全部落在 attempt 04 窗口；运行库 1 run / 5 dispatches 全部在 attempt 04 窗口）。套餐实际扣减与真实上游请求次数保持 **unknown**。
- **可执行路线与预算核算**：旧运行**不可恢复**——CLI 只有 `work-loop start/status`、Core HTTP 无 work-loop 路由、`resumeLocked()` 对已过期期限（`deadline_at 2026-11-17T17:00:27.792Z`）与预算 5/5 分别抛 `DEADLINE_EXCEEDED` / `BUDGET_EXCEEDED`，且恢复接口不能提预算、不能延长期限、不能改库 ⇒ 唯一当前可执行路线是**新运行 run-02**（新实例 1 + 新 Core 1 + 新 3 顶层会话 + 新账本，旧账本只读）。预算按**完整派发序列**核算：成功路径 = **5** 次（契约→Orch、Orch→Builder、Builder→Orch、Orch→Guardian、Guardian→Orch；Orch 的 `summarize` 决定**不**产生派发）；一轮完整返工 = **9**；两轮返工 = **13**。建议新预算 **9 = 5 + 一轮返工 4**（**不**覆盖两轮返工，**不**适用于恢复旧运行）；返工**复用**会话，会话数始终 3。
- **启动前检查与失败即停**：端口 52021 / 52111 空闲且用户共享服务 28894 不碰；凭据变量只查存在性；脚本 UTF-8 **with BOM**、路径运行时解析；fixture 已迁出仓库且祖先链无 AGENTS.md；实例 `/api/model` 轮询至 **200** 才启 Core（这是 attempt 03 的 503 前置失败本该拦住、当时门禁位置不对的那一条）；12 项范围检查全 ok；**一次批准只允许 1 个实例进程**，需要第二个即停止交回；任何前置失败**立即停止并交回**，不重跑、不换模型或通路、不扩预算；退出时 `core stop` 与实例**分别**停止并核验端口与 28894，凭据字节扫描 0 命中；证据保留至独立复核完成。
- **本轮边界**：本轮**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、数据库写入 0、Desktop 注册 0、用户会话盘点 0、新增依赖 0、应用/插件/测试/脚本代码改动 0**；未做工具回合负例、未做源码任务、未扩 release 范围、未做 Git 写入 / 提交 / push / 发布 / 部署 / 生产访问、未改 `policies/coding-team.json`、未改正式宪法与正式账本、未自签验收、未追认上一轮的范围偏差。deny-all 的**真实拦截**仍 **NOT_RUN**；跨重启 `execution_epoch` 语义与 BR-08 原生持久数据实例身份仍未实测；§2.3(D) 的插件配置可设性与 §2.4 的进程级边界仍未实测。
- **收口状态**：本轮停在「准备完成、等待一次具体运行批准」；`docs/tasks/MAEF-three-role-run-02-proposal.md` §4.4 的八项清单为批准请求本体，**未批准不运行**；执行者记录只是事实陈述，**独立复核待复核方进行**。

- **本轮固定 SOP 门禁实测（run-02 准备轮收尾）**：`python scripts/validate-kit.py` 退出码 **0**（13 schema / 13 正例 / 108 负例 / **17 任务卡** / 17 必需 AC / 依赖无环；`runtime_tests`、`sop_L4` 仍 `NOT_RUN`，`human_approvals` 仍 `PENDING`）；`python .sop/runtime/sop.py sync --stage L2` **0**（fingerprint 以 `.sop/sync.json` 的实测值为准，**不**在此预填，以免与实测不符）、`audit --stage L2` **0**、`check --stage L2` **0**、`guard --stage L2` **0**；`python .sop/runtime/sop.py verify` **连续五次退出码均为 1**（证据目录 `.sop/evidence/20261118T003418-15084ca8`、`.sop/evidence/20261118T003625-521938b5`、`.sop/evidence/20261118T004047-4398e3e0`、`.sop/evidence/20261118T004417-660ceb2e`、`.sop/evidence/20261118T005116-d47012f4`），五次均为 build **0** / lint **0** / test **0** / integration **0** / **security 1**，`source_unchanged=true`。**指纹变化的来源（如实登记）**：前三次为 `source_sha256=2a8e1b1c…c457`（三次相同）；第四次变为 `c8cda340…3414`——原因是**本会话之外**有两个文件被并发写入（`docs/history/2026-11-18-MAEF-project-memo.md`18800 字节 08:43:37、`docs/reviews/MAEF-three-role-live-run-01-review.md` 08:18:06），这两个文件**不是本包产出**，本包**未**改写、**未**删除它们（只登记事实）；第五次变为 `74814aab…b9f4`——原因是本包把本轮门禁记录补进 `docs/PROJECT_STATUS.md` 与 `docs/tasks/MAEF-three-role-run-02-proposal.md`（这两个文件参与仓库输入指纹）。**第五次的 `source_sha256=74814aab…b9f4` 与本次登记时的仓库输入指纹完全一致**，即第五次是**最终仓库输入状态**上的实测；`.sop/` 下的登记不参与仓库输入指纹，故该次实测对最终工作区仍然成立。
- **`security` 门禁失败的归因（本包未引入）**：失败项是 `node scripts/security-gate.mjs` 的**依赖审计**部分——`pnpm audit --json` 报 **high 1**（`picomatch` ReDoS，锁定版本 `4.0.7`，公告给出的修复版本为 `<0.0.0`，即无修复版）与 **moderate 1**（`minimatch` DoS，`10.2.6`），按门禁规则「high + critical > 0 即 blocked」判失败；同一份日志的**密钥扫描**部分为「no obvious secret findings」，**本包的文档未引入任何密钥发现**。已用 `git stash` 把 `pnpm-lock.yaml` 与 `package.json` 临时还原到 HEAD 再跑 `pnpm audit --json` 核对：**HEAD 的计数与两条公告完全相同**（high 1 / moderate 1，模块与标题一致），且 HEAD 的 `pnpm-lock.yaml` 含同样的 `picomatch@4.0.7` 与 `minimatch@10.2.6` 条目；本包**未改动任何依赖**（`git diff --stat` 显示 `package.json` / `pnpm-lock.yaml` 的改动全部来自此前已提交的 `packages/maef-orchestrator` 工作区接入，不属于本包）。⇒ 该失败是**既有依赖漏洞公告导致的既有门禁失败**，不是本包引入的回归；本包**未**升级或替换依赖（升级依赖属新增依赖范围，本包无权做），如实记录为 **security 1 / verify 1**，**不得只报 0**。是否单独立包处理这两条依赖公告由负责人决定。


## 2026-11-18 追加：run-02 前置核实（依赖安全风险 / 执行记录口径 / 首条模型调用前的指令核对）

依据：负责人本轮实际转交的执行提示（来源 `docs/reviews/MAEF-run-02-proposal-governance-review.md` 的 4 条待处理事项）。交付：`docs/reviews/MAEF-run-02-preflight-assessment.md`。本节只登记该范围内的事实与口径更正，**不**重开已关闭的底座/CTB/NWL 问题，**不**签发 run-02 运行批准，**不**自签例外或验收。边界：本轮新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、数据库写入 0、Desktop 注册 0、用户会话盘点 0、新增依赖 0、应用/插件/测试/脚本代码改动 0；未升级依赖、未改锁文件、未改或绕过安全门禁、未做 Git 暂存/提交/push。

- **依赖引入链（已验证）**：picomatch@4.0.7 只经开发工具链进入根锁——`tinyglobby@0.2.17 → fdir@6.5.0 → picomatch@4.0.7`，而 tinyglobby 又被 `vitest@5.1.0`、`vite@8.3.8`、`@typescript-eslint/typescript-estree@8.72.2` 依赖（vite/vitest 亦直接依赖 picomatch）；minimatch@10.2.6 由 `@typescript-eslint/typescript-estree@8.72.2` 引入（该包声明 `minimatch: ^10.2.2`）。根 `package.json` 的 `dependencies` 只有 `better-sqlite3@12.11.1` 与 `fastify@5.12.8`；MAEF 源码（packages/、plugins/*/src、scripts/、tests/）对 picomatch/minimatch/glob/micromatch/fast-glob/tinyglobby **零 import**，路径匹配只用 `readdirSync` + `endsWith`。锁内另有 `minimatch@3.1.5`（eslint 链），**低于公告下限 7.0.0，不在受影响范围**。`plugins/maef-desktop-panel` 是独立 npm 包与独立锁（minimatch 10.2.5 / picomatch 4.0.7 / glob 13.0.5），**不在** pnpm 审计范围，本包**未**扩大范围。
- **触发条件与本次演练的可达性（已验证）**：picomatch（GHSA-fc5q-39xc-vjpf / CVE-2026-112366，High，`introduced 0 → last_affected 4.0.7`，**无修复版**）需攻击者提供**单分支重复 extglob**（如 `+(*)`、`+(*a)`）；本地核对 4.0.7 的 `analyzeRepeatedExtglob` 只在 `branches.length > 1` 时判 risky，单分支落到 `return { risky: false }` → 保留嵌套量词正则 → 对短字符串指数回溯。minimatch（GHSA-g3hv-75wg-m249 / CVE-2026-118764，Moderate，`introduced 7.0.0 → fixed 11.0.1`）需攻击者可控模式**且** `optimizationLevel >= 2`；本地核对 10.2.6 的 `firstPhasePreProcess`/`secondPhasePreProcess` **仅在 `optimizationLevel >= 2` 时调用**，而 typescript-estree 的实际调用是 `minimatch(filePath, pattern, { dot: true })`（默认 level 1）→ **漏洞函数不可达**。仓库内相关模式全是**固定字面量**（`vitest.config.ts` 的 `include`/`exclude`、eslint 对本仓库配置的匹配），**不存在**模型或用户可控的 glob 输入路径；演练为**无工具**回合，vitest/vite/eslint 链不在演练进程内 ⇒ **本次演练的执行路径上不可达**。但这**不是**「风险已消除」：`security` 门禁仍 blocked，且后续**带工具**回合会引入新的输入路径。
- **未纳入结论的未知项**：OpenCode 2.3.0 二进制**自带**一份 minimatch（位于 Bun 内嵌 Node 的 `internal/fs/glob`，`createMatcher` 固定 `optimizationLevel: 2`），其 `firstPhasePreProcess` 形态与 10.x 一致且**未见** 11.0.1 形态的防护；应用层另有 `s.glob({ cwd, pattern, hidden, limit })` 调用点，其 `pattern` 来自工具入参。**二进制内嵌 minimatch 的确切版本查不到**（无版本元数据），该调用点是否可达亦**未实测** ⇒ 记为**未知**（既未证实、也未证伪），列为带工具运行前必须先处置的项，**不**写入「已可利用」结论。
- **最小处理建议（待人工批准，本包不执行）**：候选 A（推荐）**限定风险例外 + 门禁保持红**——范围仅限根锁的 picomatch@4.0.7（无修复版）与 minimatch@10.2.6（开发链），不覆盖桌面面板独立锁与 OpenCode 自带副本；期限至「依赖升级/工具链变更、run-02 改为带工具回合、OpenCode 升级、picomatch 发布修复版、minimatch 可升到 ≥11.0.1」任一先到者；停止条件为「出现模型或用户可控的 glob 输入路径、picomatch 出修复版、minimatch 可升 11.0.1、演练改带工具回合、审计新增其他 high/critical」。候选 B（后续包）minimatch → 11.0.1：typescript-estree 声明 `^10.2.2` **不接受** 11.x，需 override 或等上游放宽，属**改锁文件**，需单独授权；验证含 lint、typecheck、根测试、`pnpm audit --json` 计数变化、`verify` 全项退出码。候选 C：picomatch **无上游修复版**，只能等 4.0.8+ 或更换 vitest/vite 大版本。候选 D（改门禁豁免）**不推荐且本包未做**。**本包不升级依赖、不改锁文件、不改门禁；例外保持待负责人批准，不自签。**
- **首条模型调用前的指令核对（静态已验证）**：当前安装版 OpenCode 2.3.0（`%APPDATA%\npm\node_modules\@opencode\cli\bin\opencode.exe`，257,553,288 字节，Bun 编译）内嵌 JS 显示：指令来源由配置层插件 `opencode.config.instruction`（`ConfigInstructionPlugin.read/globalSource/projectSource/match`）产出，会话层服务 `@opencode/InstructionDiscovery` 暴露 `InstructionDiscovery.list/load`，上下文键 `core/instructions` 渲染为 `Instructions from: {path}\n{content}`，事件 `instruction-discovery.updated`。**项目来源**为 `up({ targets: ["AGENTS.md"], start: 会话目录, stop: 用户主目录（会话目录在主目录内时）否则项目目录 })`；**全局来源**为全局配置目录下的 `AGENTS.md`；**内容在上下文组装（prompt 组装）时才被读取**；`project`/`global` 默认**都为开**，且**未找到** `opencode.json` 中与之对应的可设键 ⇒ §2.3(D) 仍未证实，本包**不依赖**它。
- **接口面的肯定与否定结论**：只读可用——`GET /api/fs/read/{path}`、`/api/fs/list`、`/api/fs/find`、`/api/location`、`/api/config`、`/api/plugin`、`/api/command`、`/api/skill`，以及 `GET /api/experimental/session/{sessionID}/instructions/entries`（该会话上**由 API 管理**的持久指令条目，应为空）。**否定结论**——**不存在**任何能在首条 prompt 之前返回该会话「有效指令集合（来源+内容）」的只读接口；`GET /api/session/{sessionID}/context` 只能在首条 prompt **之后**显示实际投递内容 ⇒ **事后核对**，**不得**当作前置保证；`/api/v2/instructions` 是 **OpenCode Console 远端**端点、**不是**本地接口；`/api/rpc/{rpcID}/{method}` 只派发**插件** RPC；`InstructionDiscovery.list/load` 是模型侧工具，调用它本身就需要一次模型调用。
- **建议的前置核对口径（待批准）**：会话创建后、**发首条 prompt 之前**做输入侧**重建式**核对——确认会话目录与项目目录（`/api/location`）与配置（`/api/config`）、枚举发现路径上**不存在**未登记的 `AGENTS.md`、逐字节读取候选文件并记 SHA-256 与白名单比对、会话的 API 管理指令条目为空、插件/命令/技能清单逐条核对；**发现未批准指令即停止，不调用模型**；首条 prompt 之后用 `/context` 做一次**事后**复核。
- **四种控制的区分**（不得混为一谈）：**关闭监听**（`OPENCODE_DISABLE_FILEWATCHER=1` / `OPENCODE_FILEWATCHER_DISABLE=1`）只关 OS 文件监听，**不阻止**指令读取与注入；**关闭配置发现**（`OPENCODE_CONFIG_PROJECT_DISABLE=1` / `OPENCODE_DISABLE_PROJECT_CONFIG`）只关**项目 opencode.json** 发现，**不关** `AGENTS.md` 发现；**阻止指令读取**在静态上**没有已证实的开关**（`{project:false,global:false}` 未证实可设），唯一可靠办法是让发现路径上**不存在**可读指令文件（会话工作目录放到**仓库与全局配置目录之外**）；**进程隔离**在本架构下**不成立**（实例仍以用户身份运行，`deny_all` 只约束角色工具通道），只能作为人工保留项。
- **执行记录口径更正（三条，保留历史、只做追加）**：① 上一轮为复核依赖审计基线所用的 `git stash`（把 `package.json` / `pnpm-lock.yaml` 临时还原到 HEAD）属 **Git 状态写入**，而当时该包授权为只读核对 ⇒ **登记为范围偏差，不予追认**（无额外批准原文）；历史只逐字记录了 `git stash` 与其后的 `pnpm audit --json`，**恢复用的具体命令未登记**（`stash pop` 与 `apply`+`drop` 无法区分），**不臆造**；影响范围**无法逐项确定**（`git stash` 作用于整个工作区，是否含未跟踪文件当时未登记）；**已有恢复证据**只有：当前 `git stash list` 为空、当前这两份文件相对 HEAD 的工作区改动仍在（`git diff --stat`：`package.json +5/-1`、`pnpm-lock.yaml +15`）；**不得**凭状态项数量（此前记录 152、当前实测 153）或「空 stash 列表」宣称所有文件逐字恢复无损——本包**没有** stash 前的全量字节清单。② 「修改了 `.sop` 文件」与「没有改变 SOP 计算的仓库输入指纹」是**两件事**：`.sop/runtime/sop.py` 的 `EXCLUDED` 集合含 `".git"`、`".sop"` 等，指纹计算按该集合排除 ⇒ 本包对 `.sop/**` 的追加**不改变** `source_sha256`，而 `docs/**` 的改动**会**改变它。③ 最新 `verify` **仍为失败**：`.sop/evidence/latest.json`（run_id `20261118T005116-d47012f4`）逐项为 build 0 / lint 0 / test 0 / **security 1** / integration 0，`source_unchanged=true`；**不得**把「历史某次恢复成功」或「密钥扫描 no obvious secret findings」写成「全部门禁通过」。


## 2026-11-18 追加：run-02 前置核实轮的门禁实测

- `verify` 实测：run_id `20261118T014129-a8f62d0c`，退出码 **1**；逐项 `build 0 / lint 0 / test 0 / security 1 / integration 0`；`source_sha256=3bccedd4e417155154628ed01621e09fb62e5d2cbb75192372f34392cf204753`，`source_unchanged=true`。失败的**只有** `security`（依赖审计命中 picomatch / minimatch 两条公告），与本节结论一致：门禁仍红，**不得**写成全绿。
- 该 `source_sha256` 对应**写入本节之前**的工作区；本节与 risk.md / reviews / PROJECT_STATUS 的追加会改变 `docs/**` 指纹（`.sop/**` 在指纹 `EXCLUDED` 内，不改变它）⇒ 该读数**不再对应最终工作区**，下一轮 `verify` 须重新取读数。
- 本轮未改门禁规则、未升级依赖、未改锁文件；`security` 的处置动作见本节「最小处理建议」的候选 A / B / C，**均待负责人批准，本包不自签**。


## 2026-11-18 追加：run-02 最终前置方案（PF-01 检查停点 / PF-02 指令来源统一 / 事实勘误）

本节登记**本包**（只做方案与勘误，不实现、不运行）的设计与事实，**不构成新的复核批准**，**不**构成 run-02 的运行批准。

### 1. 交付物

- `docs/tasks/MAEF-run-02-final-preflight-plan.md`（**本包主交付**）：PF-01 的可执行检查停点方案、PF-02 的统一指令来源口径、E1–E7 事实勘误、待签发的有限实施合同（§4）、备选口径（§5）、**一次**批复用的合并批准表 **R-01…R-16**（§6）。
- `docs/reviews/MAEF-run-02-preflight-assessment.md` **§八 更正记录**（C1–C12）：追加更正，**历史正文保留原样**。
- `docs/tasks/MAEF-three-role-run-02-proposal.md` **§8 更正记录**（P1–P7）：同上。

### 2. PF-01：检查停点的设计事实（只读核对，2026-11-18）

真实代码路径（本包**只读**核对，未改任何代码）：

| 步骤 | 位置 | 事实 |
|---|---|---|
| 既有 12 项范围检查 | `packages/maef-cli/src/work-loop-commands.ts:653`（`verifyWorkLoopScope`） | 在任何副作用之前；失败抛 `FORBIDDEN` |
| 创建三个会话 | `work-loop-commands.ts:805`（`ensureTeam`）→ `packages/maef-orchestrator/src/team.ts:277` | 会话由 `NativeTeamGateway.create`（`team-gateway.ts:107`）创建，body 带 `location.directory` |
| 既有会话事实核对 | `team.ts:219-255`（`verifyNativeBinding`） | 已核对目录 / agent / 模型 / 权限策略 |
| 写 run 与首条派发 | `work-loop-commands.ts:833`（`service.start`）→ `packages/maef-orchestrator/src/service.ts:262,320-337` | run、角色绑定、首条派发（prepared，未发）、预算在**同一事务**写入 |
| 真正发送（prompt 唯一出口） | `service.ts:1101-1119`（`claimDispatch` → `port.send`）→ `packages/maef-adapter-opencode/src/work-loop-port.ts:143-185` | `POST /api/session/{sessionID}/prompt` |

由此得到三条**设计事实**：

- **(F1)** 在 `ensureTeam` 成功之后、`service.start` 之前：**会话已存在、零 prompt、零 run、零预算消耗**。⇒ 该位置是**确定存在**的「会话已建、首条 prompt 未发」窗口。
- **(F2)** 三个会话的首条 prompt 在时间上**分开**（编排器第 1 条、Builder 第 2 条、Guardian 第 4 条派发）⇒ 一次核对早于全部三条，但后两条的窗口更大。
- **(F3)** `WorkLoopService.open({epoch: randomUUID()})`（`work-loop-commands.ts:784`）每进程一个新纪元；`service.ts:1104-1107` 规定 prepared 派发若属别纪元 ⇒ `markUnknown("owner_changed_before_send")` ⇒ **跨进程拆分「准备/发送」两段不可行**。

**被明确排除的三个备选**（理由写在交付物 §1.4，避免方案里出现不存在的插入点）：**轮询抢时间**（只能观测已发生的事，不能阻止发生）、**命令结束后补查**（首条 prompt 已发、首次调用无法撤回）、**拆成两个命令**（受 F3 约束，需持久化纪元 + 新运行状态 ⇒ 与「最小」相悖，本轮不采用）。

**推荐落点**：宿主进程内在 `ensureTeam` 成功之后、`service.start` 之前插入**一次**指令来源核对；失败抛 `MaefError("FORBIDDEN")` ⇒ 无 run、无派发、无预算、无 prompt、无模型请求。

### 3. PF-02：统一指令来源口径

四类来源与处置（交付物 §2.1）：① **MAEF 通过消息注入的已批准底座与 fixture**——允许；② **必要的原生内置提示**——按**键集合**登记的例外类别（`core/codemode`、`core/date`、`core/environment`、`core/reference-guidance`、`core/skill-guidance`、`core/mcp-guidance`、`core/packages/gaxios`；`core/instructions` **不在**此列；出现集合外的未知内置键 ⇒ **不可判定 ⇒ 失败关闭**）；③ **额外发现的文件指令**（任何位置的 `AGENTS.md`）——**默认不允许**；④ **额外发现的插件/命令/技能/会话指令条目/配置条目**——**默认不允许**。

**外部指令来源的默认允许集合为空。** 例外必须逐项列全（绝对路径 + SHA-256 + 用途 + 有效期 + 停止条件 + 待批状态），**本包不代批任何例外**。

**本节明确更正**：仓库根 `F:/projects/MAEF/AGENTS.md` **不得**成为产品角色的白名单条目（它面向外部开发执行者；哈希正确只能证明文件没被改，不能证明内容适合产品角色）；用户全局 `AGENTS.md`、未知插件/技能或其它未批准指令**不得自动放行**。任一未知、额外或不匹配来源 ⇒ **停止**，不发模型请求。

### 4. 事实勘误（E1–E7，详见交付物 §3）

E1 发送前读取只**缩小** TOCTOU 窗口、不能消除；E2 删除 `parent-module@1.0.1 → picomatch` 的错误依赖边（真实依赖为 `callsites@^3.0.0`）；E3 picomatch 的真实引入边＝`vitest@5.1.0`/`vite@8.3.8` 直接依赖 + `tinyglobby@0.2.17` 直接依赖（并经 `fdir@6.5.0` 的 peer 解析）+ `typescript-estree` 经 `tinyglobby`；E4「不可达」仅限已检查的具体调用路径，OpenCode 内嵌副本**未知保留**；E5「当前公告未提供修复版本」**不**外推为穷尽性处置结论；E6 `source_unchanged=true` 只覆盖该次 verify 期间的输入；E7 保留 `security`/`verify` 失败及证据，**不改门禁、不自动批准例外**。

删掉一条错误依赖边（E2）**不改变**主要判断：picomatch 仍只经开发工具链进入根锁、MAEF 源码零引用、仓库内 glob 模式仍全是固定字面量、**本次无工具演练的执行路径仍不可达**（按 E4 限定后的表述）。

### 5. 待签发的有限实施合同（**本包只提方案，不编码**）

交付物 §4 给出可签发合同：文件范围 F1–F8（新建 `packages/maef-adapter-opencode/src/instruction-sources.ts`；`team-gateway.ts` 增 5 个只读方法；`work-loop-port.ts` 增**可选** `preSendCheck?`（默认不做）；`index.ts` 导出；`work-loop-commands.ts` 增 `scope.instruction_sources` / `scope.global_config_dir` 与调用点；新建 `packages/maef-cli/tests/instruction-sources.test.ts`；`tests/fixtures/native-service.ts` 补 5 个只读端点；`tests/integration/work-loop-cli.test.ts` 更新默认配置）。**明确不改**：`policies/coding-team.json`、schemas、`packages/maef-core`、orchestrator 的 service/port/team/protocol/contracts、GUI、plugins、`scripts/security-gate.mjs`、正式宪法与正式账本。

AC：AC-PF01-1…5、AC-PF02-1…4；负例 N1–N8（含「形状不可解析即失败关闭」「策略含仓库 AGENTS.md 即配置层失败」「干净时通过且核对先于第一个 prompt POST」）；停止条件 6 条；复核安排：实施后由**复核方**独立复核，执行者自检只是事实报告。

### 6. 本包边界

**只做方案与只读取证**：未启动实例/Session、未调用模型、未读凭据、未改数据库、**未改应用/插件/测试/脚本代码**、未新增依赖、未改锁文件、未改门禁规则、未自签例外或验收、未扩大 release 范围、未做 Git 暂存/提交/push/发布/部署/生产访问。

**仍未测 / 未知**：OpenCode 内嵌 minimatch 的确切版本与文件搜索调用点可达性；服务端指令发现逻辑与本包复算候选集的一致性；`/api/experimental/session/{id}/instructions/entries` 的实际响应形状（合同要求形状不可解析即失败关闭）；插件/技能在会话创建时的加载行为；deny-all 的真实拦截；§2.3(D) 插件配置可设性；进程级边界；首次有效指令无法前置快照、首次调用无法撤回。


## 2026-11-18 实施：run-02 前置指令来源核对门（本地有限实施包，已编码，未运行）

本节登记**已编码**的实施包。负责人本轮**只批准实现**：不批准 run-02 运行，不批准 R-02…R-16 中的运行或安全例外。依据：`docs/tasks/MAEF-run-02-final-preflight-plan.md` §4（F1–F8、AC-PF01-1…5 / AC-PF02-1…4、负例 N1–N8）与 `docs/reviews/MAEF-run-02-final-plan-disposition.md`（**冲突以处置文件为准**）。事实报告：`docs/reviews/MAEF-run-02-preflight-gate-result.md`。

### 1. 停点与实际调用顺序

唯一停点＝**宿主进程内**、`ensureTeam` 成功之后、`service.start` 之前的一次核对（`packages/maef-cli/src/work-loop-commands.ts:969`）。顺序：配置读取与配置层校验 → 既有 12 项范围检查 → 团队租约 → `WorkLoopService.open`（**建立 `work-loop.db`**）→ `ensureTeam`（**创建 3 个顶层会话**、写 `work_loop_bindings`）→ **本包新增的一次只读核对**（`GET /api/session/{id}`、`GET /api/experimental/session/{id}/instructions/entries`、`GET /api/plugin`、`GET /api/command`、`GET /api/skill`、`GET /api/config`）→ `service.start`（run 行与首条 prepared 派发同事务）→ `advance` ⇒ 首条 prompt。核对失败 ⇒ 抛 `MaefError("FORBIDDEN")`：零 run 行、零派发、零 prompt、零模型请求；**3 个会话与数据库文件是失败路径上真实存在的副作用**（不得写成「零副作用」或「零数据库文件」）。

### 2. 固定契约（判定口径）

- **原生内建 vs 额外条目**：清单条目只有自身携带 `builtin === true` 才算运行时内建，其余为额外条目 ⇒ 未经人工批准即失败（处置文件第 2 条）。
- **配置目录**：实例 `GET /api/config` 必须**自身**命名配置目录且与 `scope.global_config_dir` 一致；不命名 ⇒ **缺必要事实，失败关闭**（不信任调用方单方声明）。
- **文件候选只查存在性**；未批准文件**不读正文**；已批准的 file 条目才读并比对 sha256。
- **允许集合默认空**；`scope.instruction_sources` 为允许来源数组，`scope.global_config_dir` **必填**。
- **内置键集合只做事后检查**：`checkBuiltInContextKeys` 是独立函数，**未**接入首 prompt 之前的路径（首 prompt 前没有可读的最终上下文快照）⇒ 最终指令快照**明确留作事后核对**，本包**未**产生任何「已验证」的结论。

### 3. 范围与差异

F1 `packages/maef-adapter-opencode/src/instruction-sources.ts`（新建）、F2 `packages/maef-adapter-opencode/src/team-gateway.ts` 五个只读方法、F4 `packages/maef-adapter-opencode/src/index.ts` 导出、F5 `packages/maef-cli/src/work-loop-commands.ts` 配置字段与调用点、F6 `packages/maef-cli/tests/instruction-sources.test.ts`（新建）、F7 `tests/fixtures/native-service.ts` 五个只读端点与负例开关、F8 `tests/integration/work-loop-cli.test.ts` 默认配置与新增 12 个用例。**F3（首次 send 钩子）本包不采用**。未改 `policies/coding-team.json`、schemas、`packages/maef-core/**`、orchestrator 的 service/port/team/protocol/contracts、GUI、plugins、`scripts/security-gate.mjs`、正式宪法与正式账本、`docs/source-lock.json`；未新增依赖、未改锁文件、未改门禁规则。

与合同的差异（D1–D8）：① AC-PF02-2 的字面表述「清单非空即失败」按处置文件的固定契约收窄为「额外条目失败、内建条目按 `builtin === true` 区分」；② AC-PF02-3 只实现为事后函数，未接入运行路径；③ 配置层拒绝**任何**名为 `AGENTS.md` 的 file 条目（比 AC-PF02-1 更严）；④ `scope.global_config_dir` 由「可选」改为**必填**；⑤ F3 不实现；⑥–⑧ 真实端点形状与配置目录字段名**未观测**，按窄契约实现，真实运行一旦不可解析即失败关闭。

### 4. 本轮实测边界

新增原生 Session **0**、原生运行时实例 **0**、模型/Provider 请求 **0**、真实提示 **0**、真实凭据读取 **0**、Desktop 注册 **0**、用户会话盘点 **0**、新增依赖 **0**；未做 Git 写入/提交/push/发布/部署/生产访问；未自签例外或验收、未扩大 release 范围。合成层：`typecheck` 退出码 0、`lint` 退出码 0、单测 30 例退出码 0、集成 54 例退出码 0、全量 41 文件 / 668 通过 / 1 跳过（退出码 0）；变异核对（临时把核对调用替换为恒真）⇒ 12 个新用例中 **11 失败** ⇒ 新用例确实咬住门，随后**已还原**实现并复跑至绿。`sop.py verify` **本包未重跑**（沿用 `20261118T014129-a8f62d0c`：`build 0 / lint 0 / test 0 / security 1 / integration 0`，退出码 **1**，失败项**只有** `security`）——本包改动了代码与 `docs/**` ⇒ 仓库输入指纹已变 ⇒ 下一轮 `verify` 须重新取读数。
## 2026-11-18 实施：run-02 前置门 PF-01 / PF-02 修复（本地有限修复包，已编码，未运行）

本节登记**已编码**的修复包。负责人本轮**只批准修复**：依据 `docs/reviews/MAEF-run-02-preflight-gate-review.md`（本轮唯一授权范围 PF-01 / PF-02）与 `docs/reviews/MAEF-run-02-final-plan-disposition.md`（固定契约与失败口径优先依据）。事实报告：`docs/reviews/MAEF-run-02-preflight-gate-fix-result.md`。本节**只登记事实**：不签验收、不签 run-02 运行、不签任何安全例外。

### 1. 两个根因（复现于修复前）

**PF-01：夹具与实现互相自洽地偏离固定 2.3.0 契约。** 修复前的实现按自己假设的形状写解析器，夹具按实现写响应，于是「替身与实现一致」掩盖了「两者都不是上游形状」。用固定契约的**合法**形状喂修复前的解析器：`GET /api/config` 报 `configuration that is not an object`，会话 `instructions/entries` 报 `names nothing`，`GET /api/plugin` 报 `names nothing`；而**自造**形状（`configDir` 对象、`builtin:true`）反而**通过**。`command` / `skill` 因契约里恰好也有 `name` 而「碰巧读通」，但读出的 `builtin` 布尔值是自造字段，它承担授权判定却不来自契约。

**PF-02：文件检查把不可访问当成不存在。** `nodeInstructionSourceReader.fileExists` 用 `existsSync`/`statSync` 并在 `catch` 中返回 `false`，于是 `EACCES`/`EPERM`/`EIO`/`ELOOP` 等不可核实的状态一律被说成「这里没有文件」，继续放行。

### 2. 固定契约（本轮采用的解析口径）

- `GET /api/config?location[directory]=…` ⇒ 响应体**顶层就是数组** `ConfigEntry`：`type:"directory"` 条目的 `path` 是配置目录，`type:"document"` 条目的 `info.instructions` 是声明的指令条目；**不是**对象，也没有 `configDir` 之类的字段。
- `GET /api/experimental/session/{id}/instructions/entries` ⇒ 体 `{data:[{key,value}]}`；条目取 **`key`**，**不读 `value`**。
- `GET /api/plugin|command|skill?location[directory]=…` ⇒ 体 `{location:{directory},data:[...]}`；响应的 `location.directory` 与请求目录不符 ⇒ **拒绝**（读取的是未限定到团队目录的事实）。
- 插件内建**只**依 `source.type === "builtin"` 这一个已证实字段；命令与技能的契约**没有任何来源字段** ⇒ 其条目**一律**是额外条目（`builtin` 恒为 `false`）。不猜来源、不把未知当内建。
- **未知形状仍拒绝**（`CAPABILITY_UNAVAILABLE`），但**正确的已知形状必须能工作**。
- 配置目录从实际 `ConfigEntry` 来源核验：运行声明的目录必须是**实例自己命名的目录之一**；实例不命名 ⇒ **缺必要事实** ⇒ 失败关闭。

### 3. PF-02 口径（不可判定失败关闭）

读取器改为三态 `present | absent | undetermined`。只有 `ENOENT` / `ENOTDIR` ⇒ `absent`；其余错误码（`EACCES`/`EPERM`/`EIO`/`ELOOP`/`ENAMETOOLONG`/未知）与**目标类型不符**（目录当文件、文件当目录）⇒ `undetermined` ⇒ **失败关闭**。未批准文件**只查存在性、不读正文**；已批准的 file 条目才读正文并比对 sha256。文件候选、已批准文件、会话目录、配置目录四条路径全部按三态走查。

### 4. 范围与差异

**改动**：`packages/maef-adapter-opencode/src/team-gateway.ts`、`packages/maef-adapter-opencode/src/instruction-sources.ts`、`packages/maef-cli/src/work-loop-commands.ts`、`tests/fixtures/native-service.ts`、`packages/maef-cli/tests/instruction-sources.test.ts`、`tests/integration/work-loop-cli.test.ts`；**新建**：`packages/maef-adapter-opencode/tests/instruction-contract.test.ts`（16 例）、`packages/maef-adapter-opencode/tests/instruction-reader.test.ts`（7 例）——本轮明确允许的「适配器针对性测试文件」。`packages/maef-adapter-opencode/src/index.ts` **未新增行**（`export *` 已覆盖新导出）。

**未改**：`policies/coding-team.json`；`schemas/**`；`packages/maef-core/**`；`packages/maef-orchestrator/src/**`（service / port / team / protocol / contracts 业务）；`packages/maef-gui/**`；`plugins/**`；`scripts/security-gate.mjs`；`docs/source-lock.json`；正式宪法与正式账本；`package.json` / `pnpm-lock.yaml`（**未新增依赖**）。**未改**首条 send 钩子（F3 仍不采用，与处置文件一致）。未改门禁规则、未自签例外或验收、未扩大 release 范围。

**API 面变化**：`NativeInstructionConfig` ⇒ `configDirs` / `instructionEntries` / `kinds`；`NativeInstructionEntry.builtin` 语义收紧为「契约可证」；新增 `InstructionSourceState`、导出 `stateOfFailure`；`InstructionSourceReader` 的 `fileExists`/`directoryExists` ⇒ `fileState`/`directoryState`；新增 `WorkLoopStartOptions.instructionReader`（故障注入缝）；`plugins`/`commands`/`skills`/`config` 四个方法新增 `directory` 参数。

**停点未动**：唯一核对仍是宿主进程内、`ensureTeam` 成功之后、`service.start` 之前的一次核对（`packages/maef-cli/src/work-loop-commands.ts:980`）。失败抛 `MaefError("FORBIDDEN")` ⇒ 零 run 行、零派发、零 prompt、零模型请求；**3 个会话与 `work-loop.db` 是失败路径上真实存在的副作用**（不得写成「零副作用」或「零数据库文件」）。

### 5. 本轮实测边界

新增原生 Session **0**、原生运行时实例 **0**、模型 / Provider 请求 **0**、真实提示词 **0**、真实凭据读取 **0**、数据库写入 **0**、Desktop 注册 **0**、用户会话盘点 **0**、新增依赖 **0**；未做 Git 写入 / 提交 / push / 发布 / 部署 / 生产访问；**未自签例外、未自签验收、未签 run-02 运行**。

合成层：`pnpm run typecheck` 退出码 **0**；`pnpm run lint` 退出码 **0**；`pnpm run test` 退出码 **0**（**43 个测试文件 / 700 通过 / 1 跳过**，上一轮为 41 / 668 / 1）；`python scripts/validate-kit.py` 退出码 **0**（13 schema / 13 夹具 / 108 变异 / 17 任务 / 17 任务 AC / 无环；`runtime_tests`、`sop_L4` = NOT_RUN，`human_approvals` = PENDING）。变异核对四个定向变异（M1 配置接受自造形状、M2 插件按旧规则读、M3 会话条目按旧规则读、M4 一切失败当 absent）**各各有 1 个新用例失败**，随后**已还原**并复跑至绿。

**`sop.py verify` 本轮未重跑**：沿用上一包读数 `20261118T014129-a8f62d0c`（`security 1 / verify 1`，失败项**只有** `security` 的依赖审计）。本轮**改动了代码与 `docs/**`** ⇒ 仓库输入指纹已变 ⇒ **下一轮 `verify` 须重新取读数**。本轮**未改门禁规则、未升级依赖、未改锁文件、未自签例外**。

**仍未观测 / NOT_RUN**：真实 OpenCode 2.3.0 实例的五个只读端点形状（本轮依据本地固定静态类型与固定客户端实现推断）；`ELOOP`（链接不可解析）在本机无法造出真实环链接，映射以代码级测试记录；最终指令快照（内置键集合仍只做事后核对）；deny-all 的真实拦截；套餐容量与实际扣减；BR-08 原生持久数据实例身份。


## 2026-11-18 实施：run-02 最后一包（配置载体全查全、允许集合收口、原生命令候选、诊断脱敏）与真实运行就绪交付

本节登记**已编码**的最后一包。负责人转交 `docs/tasks/MAEF-run-02-final-consolidated-package.md`（本包唯一执行依据，§1–§7）即签发本地实现。事实报告：`docs/reviews/MAEF-run-02-final-consolidated-result.md`。本节**只登记事实**：不签验收、不签 run-02 运行、不签任何安全例外。

### 1. 本包做了什么（四条根因收口）

**根因一：配置来源覆盖不全。** 配置不是只有 `instructions`。本包以固定 `@opencode/client` 2.3.0 的 `ConfigEntry` 与安装物静态证据为依据，对 **30 个键**逐字段分类，写成唯一的载体策略 `RUN02_INSTRUCTION_POLICY`（id `run-02-minimal-v1`）：approved = `providers`（仅已批准的最小投影）；forbidden 须空 = `instructions`、`agents`、`default_agent`、`commands`、`skills`、`plugins`、`mcp`、`references`、`permissions`、`policies`、`experimental`；`warming` 须 absent/false；其余 **17** 键（`$schema`、`shell`、`model`、`update`、`share`、`enterprise`、`username`、`timezone`、`snapshots`、`watcher`、`formatter`、`lsp`、`media`、`tool_output`、`compaction`、`websearch`、`worktree`）不参与本次指令检查。**策略未命名的键即拒绝**（没人读过的载体不是没有内容的载体）。配置文档的 `info` 不再被丢弃：文档的 `path` 保留来源，无 `path` 的文档也照样判定其载体。

**根因二：允许条目的身份语义不足。** 配置层现在**只接受** `kind === "file"`；其余五种（`plugin`/`command`/`skill`/`session_entry`/`config_entry`）显式「不支持」（它们的 sha256 无法被消费，接收即等于忽略）。`file` 必填 sha256、须绝对路径、非 URI、不得是 `AGENTS.md`。`AGENTS.md` 的禁令**按 basename 判定、与 kind 无关**，因此把仓库根 `AGENTS.md` 登记成 `config_entry` 也不再能绕过。未批准的文件**只查存在性、不读正文**；只有已批准的 `file` 条目才被读取并比对 sha256。

**根因三：目录与会话事实未关联。** 实例 `/api/config` 自报的**每一个**目录都是 `AGENTS.md` 候选，且必须**包含**声明的 `scope.global_config_dir`；会话目录须**回读**得到、须是绝对路径、`realPath` 与词法路径须逐字一致（别名与联接点拒绝）、且**等于**批准目录；会话的祖先链上的 `AGENTS.md` 一律进入候选。

**根因四：诊断未脱敏。** `problems` / `evidence` / CLI 错误不再拼接来源名、instruction 地址、查询串或配置提示原文：稳定问题码 `[IS-01]…[IS-12]` + 种类 + 计数 + 安全标识 `safeId(value)=sha256(value).slice(0,12)`；来源以 `safeId` 标识，凭据值与配置正文**永不回显**。

### 2. 原生命令候选（本包新增的有限规则）

复核方只读检查安装版 `opencode.exe` 发现原生注册了默认命令。本包把它收成一个**明确、可审阅**的候选规则，而不是放宽成「所有内建都允许」：候选集固定为**三条** —— `init`（`guided AGENTS.md setup`）、`review`（`review changes [commit|branch|pr], defaults to uncommitted`）、`goal`（`keep working until an objective is met [pause|resume|clear]`）。判定需要三条同时成立：运行时 `/api/command` 的该条命令 **name 精确匹配**、**description 逐字相同**、**安装物 marker 命中**；**未提供安装物证据 ⇒ 所有命令一律拒绝**；服务端自造的 `builtin` 布尔值**不被采信**。`schedule` **不是**候选（只在 `experimental.schedules` 打开时注册，而策略禁止该开关）。候选**只是原生可见元数据，不授权调用**：run-02 不调用 `/init`、`/review`、`/goal` 或任何命令执行入口，角色保持 `deny-all`、只走普通 prompt 通道。

为此配置新增**两个可选**字段 `scope.native_binary_path` 与 `scope.native_binary_sha256`：旧配置不带它们时行为不变（命令按「无证明 ⇒ 全部拒绝」处理）。其余既有字段的语义与校验**未放宽**；`instruction_sources` 的收紧（只接受 `file`）是**收紧**而非放宽，差异与依据逐条写在交付报告 §1.2。

### 3. 停点与失败口径（未改）

唯一核对仍在 `ensureTeam` 成功之后、`service.start` 之前（`packages/maef-cli/src/work-loop-commands.ts` 的 `checkInstructionSourcesOfRun`）。失败抛 `FORBIDDEN` ⇒ **零** run 行、**零**派发、**零**宿主 prompt、**零**模型请求、**零**预算消耗；**但** 3 个会话与 `work-loop.db` 文件**已经存在**（会话创建是核对的前置条件）⇒ 不得写成「零副作用」。事后函数 `checkBuiltInContextKeys` **未**接入首 prompt 之前的路径（既有保守口径保留）。状态读取只读、不迁移、不接管。

### 4. 实测读数（真实退出码）

- 全量 `pnpm exec vitest run`：**44 文件 / 748 例（747 通过、1 跳过、0 失败）**；本包定向 5 文件 **163 通过**（`instruction-policy` 30 + `instruction-contract` 17 + `instruction-reader` 7 + `instruction-sources` 52 + 集成 57）。
- `pnpm run typecheck` **0**；`pnpm run lint` **0**；`pnpm run build` **0**；`python scripts/validate-kit.py` **0**（13 schema / 13 正例 / 108 负例 / 17 任务卡 / 17 必需 AC / 依赖无环；`runtime_tests`、`sop_L4` 仍 NOT_RUN，`human_approvals` 仍 PENDING）。
- `pnpm run security` **1（失败）**：`dependency audit: blocked`（`picomatch` ReDoS high、`minimatch` DoS moderate，HEAD 既有，本包未新增/未升级依赖、未改门禁规则）；密钥扫描为 **`no obvious secret findings`**（本包两条字面凭据命中已改为运行时拼接与模板字面量，门禁脚本本身未改）。
- `sop.py verify` 退出码 **1**，run_id **`20261118T042549-43fe652e`**：build / lint / test / integration **passed**，**security failed（exit 1，仅依赖审计）**，`source_unchanged=true`。
- 定向变异核对三处（命令判定恒不生效、载体策略放宽、会话目录不比较）分别让 **9 / 3 / 2** 个用例转红，源码已**按字节还原**（还原校验为真）并复跑至绿。

### 5. 本包未做

新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、数据库写入 0、Desktop 注册 0、用户会话盘点 0、新增依赖 0；未升级依赖、未改锁文件、未改或绕过安全门禁、未改底座正文 / `schemas/` / Core 与 Orchestrator 业务 / GUI、未做 Git 写入/提交/push/stash/restore/reset/clean、未发布/部署/生产访问；**不自签**验收、运行批准与安全例外。

## 2026-11-18 实施：run-02 最终合并包修复（五项残留 + 路径策略段）与可执行执行包

依据：`docs/reviews/MAEF-run-02-final-consolidated-review.md`（独立复核的五项确定残留与路径策略段）、`docs/tasks/MAEF-team-model-selection-amendment.md`（模型选择合同）。交付：`docs/reviews/MAEF-run-02-final-consolidated-fix-result.md`。本轮**只实现与准备**，**未运行 run-02**。

### 1. 五项残留与路径策略段的收口

1. **实际 ConfigEntry 绑定已批准 GO 路线**：新建 `packages/maef-adapter-opencode/src/provider-route.ts`，把仓库已核实的路线（canonical、凭据来源变量**名**、模型 id、唯一被接受为空定义的模型条目、未命名字段即拒绝）固化为表；新增 `providerRouteFactsOf()`（安全投影）与 `checkProviderRouteFacts()`（红线），`checkProviderRoute()` 委托之。诊断只输出固定码 `[IS-13]`、种类与计数，未知项一律 `safeId`。调用方本地文件检查**不再**替代实际条目的一致性核对。
2. **预热只接受缺省或严格 `false`**：`NativeConfigCarrier.strictlyOff` 只对布尔 `false` 为真；`null`、空串、空对象、数组、`true` 全部拒绝；载体判定改为**逐文档**，不再依赖聚合 shape。
3. **未知键脱敏 + 空外部集合不可旁路**：新建 `packages/maef-adapter-opencode/src/safe-id.ts`（`safeId`/`safeIds`，同时打破导入环；`instruction-sources.ts` 再导出，公开 API 不变）；未知配置键、未知载体名、未知例外字段名一律以 safe id 出现；新增问题码 `[IS-14]`；新增 `scope.allowed_instruction_sources`（`"empty" | "declared"`，默认 `"declared"`），本次 run-02 用 `"empty"` ⇒ 配置层与运行入口**双重拒绝**任何非空外部来源集合。
4. **虚构 Core 身份已删除**：`build/three-role-live/run-02/config/work-loop.config.json` 不再写 `core_store_id`/`core_epoch`；身份只来自同 `run_dir` 的真实发现记录。
5. **执行计划已是可直接运行的命令链**：交付任务专用执行器 `scripts/three-role-run-02/`（入口 `run-02.mjs` + `lib/{contract,env,readiness,workspace,lifecycle,redact,run-02-runner}.mjs`），计划改写为与执行器一致的命令链。
6. **路径策略按真实路径落实**：目录三态区分「不可判定」（失败关闭）与「确定不存在」（有固定契约依据，记为不含来源）；存在的目录必须是绝对路径且**真实路径逐字等于**被点名的路径，别名/联接点/短名/异体大小写一律拒绝；会话目录同样按真实路径比对且须等于批准目录。

### 2. 模型选择合同

顶层 `provider_id`/`model_id` 为**唯一主输入**，`scope` 内为派生副本，冲突即拒绝（`derivedSelection`），id 由 `PROVIDER_ID_PATTERN`/`MODEL_ID_PATTERN` 校验；模型写入**三个**角色的真实 `session.create` 参数（`packages/maef-orchestrator/src/team.ts`）；CLI 在 `ensureTeam` 之后、任何 run 行/派发/prompt **之前**执行 `verifyTeamModels`（检查名 `the_models_of_the_roles_are_the_selected_ones`）逐会话回读核对；失败 ⇒ 零 run 行、零派发、零宿主 prompt，而**已创建的会话与已生成的账本文件**作为两项独立副作用如实记录。第二组**纯合成** id 仍能装配（证明未硬编码；不声称真实支持）。

### 3. 执行器的设计事实

- `lib/contract.mjs`：授权临时根、端口、唯一凭据变量名、provider/model、安装物路径与摘要等**事先写死**的值；执行器只读不选。
- `lib/env.mjs`：子进程环境**重建**（只继承纯系统项、丢弃全部凭据形状项）+ 启动前审计（任何原生配置/认证入口即拒绝）。
- `lib/readiness.mjs`：Basic 认证 + 固定客户端的 `location[directory]=` 深度对象查询（目录值 URI 编码）+ 目标 provider/model 且 `status=active` + **硬截止**（超时抛错，不放行）。
- `lib/workspace.mjs`：目标必须在授权临时根内；删除前 `verifyRemovalTarget` 沿链检查无链接且真实路径仍在根内；**先删后验**（删不掉即拒绝继续）；证据写新名，同名即拒绝，**不覆盖旧证据**。
- `lib/lifecycle.mjs`：隐藏启动、记录 `pid`+`startedAt`、按身份停止自建进程、端口释放核对、`netstat` 读取监听进程（用户日常服务只观察）。
- `lib/run-02-runner.mjs`：固定步骤链 + `finally` 中**分别**停止 Core 与实例 + 双端口释放核对 + 证据脱敏扫描（命中即拒绝写入）。
- 两种模式：`--mode plan`（离线自检，不启动/不读凭据/不写文件）与 `--mode execute`（**必须**有负责人书面批准记录，否则拒绝启动）。

### 4. 实测读数（真实退出码）

- `pnpm run typecheck` **0**；`pnpm run lint` **0**；`pnpm run test` **0**（**46 文件 / 797 通过 / 1 跳过 / 0 失败**；本轮新增执行器替身测试 22 例）。
- `python scripts/validate-kit.py` **0**（13 schema / 13 正例 / 108 负例 / 17 任务卡 / 17 必需 AC / 依赖无环；`runtime_tests`、`sop_L4` 仍 NOT_RUN，`human_approvals` 仍 PENDING）。
- `sop.py sync --stage L2` / `check --stage L2` / `audit --stage L2` / `guard --stage L2` 均 **0**（同步指纹 `fc36ef6f…fd62d`）。
- `pnpm run security` **1（预期保持红）**：失败项**只有依赖审计**（`picomatch` ReDoS high / `minimatch` DoS moderate，HEAD 既有）；密钥扫描 **no obvious secret findings**；未升级依赖、未改锁文件、未改门禁。
- 执行器：`node --check`（入口 + 7 模块）通过；`run-02.mjs --mode plan` 退出码 **0**（包核对无偏差）。
- `sop.py verify` **1**（run_id `20261118T052944-430a86b0`，证据目录 `.sop/evidence/20261118T052944-430a86b0/`）：build **0** / lint **0** / test **0** / **security 1** / integration **0**，`source_unchanged=true`；失败项**只有** `security`（依赖审计：`picomatch` ReDoS high / `minimatch` DoS moderate，HEAD 既有）。该次实测在**最终仓库输入状态**上完成；此后本轮只再写 `.sop/**`（不在 SOP 的仓库输入指纹排除集之外的部分，SOP 指纹的 `EXCLUDED` 含 `.sop`，故不改变 `source_sha256`），**未再改动任何仓库输入**。

### 5. 本包未做

新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、数据库写入 0、Desktop 注册 0、用户会话盘点 0、新增依赖 0；未改底座正文 / `schemas/` / Core 与 Orchestrator 业务 / GUI、未改或绕过安全门禁、未做 Git 写入/提交/push/stash/restore/reset/clean、未发布/部署/生产访问；**未运行 run-02**，**不自签**验收、运行批准与安全例外。

## 2026-11-18 实施：run-02 执行器残留修复（E3-a / E3-b / E4 / E5 / E1-P2）与实际安装物摘要核验

依据：`docs/reviews/MAEF-run-02-executor-fix-independent-review.md`（本轮**唯一**驱动文件：E1/E3/E4/E5 与 §3 批准条款、§4 有限范围）、`docs/reviews/MAEF-run-02-executor-fix-result.md`（上一轮基线报告）。交付：`docs/reviews/MAEF-run-02-executor-residual-fix-result.md`。本节**只登记事实**：不签验收、不签 run-02 运行批准、不签任何安全例外。

**披露**：上一轮（`MAEF-run-02-executor-fix-result.md`）改了 `.sop/docs/design.md` 与 `risk.md`，但**没有**追加对应的范围变更登记，因此 design 复核的 `scope_sha256` 与绑定值失配（`check`/`guard` 退出码 1）。该失配的引入点是上一轮**漏记范围登记**，不是本轮新引入的缺陷；本轮一并补登事实并重绑范围。

### 1. 五条根因与收口

1. **E3-a 启动失败：先装 error 接收者，再判断 PID。** `lib/lifecycle.mjs` 的 `startChild` 取得 child 后**立即**安装 `error` 接收者，然后才读 `child.pid`。缺 PID 时**不再抛错**，而是返回 `startFailed:true / pid:null / spawnErrorCode`；Node 真实形状（先返回无 PID 的 ChildProcess、随后异步发 `error`）由 `awaitSpawnFailure(started,{waitMs})` 有界等待并归一为固定码（`RUN02-SPN-002` 无进程号 / `RUN02-SPN-003` ENOENT / `RUN02-SPN-004` EACCES·EPERM / `RUN02-SPN-005` 其它）。原始 `spawnError` 文本**不再保留**，只留布尔标记与固定码。`lib/run-02-runner.mjs` 新增 `startPhase(name, options)`：实例、Core、work-loop **三处**启动统一走它；启动失败**记为失败步骤**并抛固定码 `RunRefused`，进入 `finally` 收尾，**不崩溃**、不回显原文。
2. **E3-b 超时不可逆。** `runChildToCompletion` 的闭包变量 `timedOut` 一旦在截止时刻置真**永不回退**：`onExit` 只更新 `exitConfirmed`，不再写 `timedOut:false`；`workLoopOk = code===0 && !timedOut`。超时后 `exit(0)`、`exit(非0)`、无退出三种情形都**不得**把该轮改成成功（超时 `RUN02-TMO-001`）。预算 9 / 墙钟 900000 / 单请求 60000 **未变**。
3. **E4 账本路径链在首次写入之前核对。** `lib/workspace.mjs` 新增 `verifyLedgerTarget({root,dir,name})`：核对授权根链、账本目录链、账本文件链，并要求**已存在**的账本必须是可读且 `scope==="run-02"` 的完好记录。`reserveAttempt` 现在**必须**传 `root`：先校验 → `mkdir` → 复检目录链 → `openSync(file,"wx")` 排他创建。链接 / 无法检查 / 损坏账本 ⇒ **拒绝**（`RUN02-PATH-001` / `RUN02-LED-001` / `RUN02-LED-002`），**不删除、不重置、不越界写**；旧证据与旧账本仍不覆盖。
4. **E5 所有出口固定码。** `safeReason(error, step)` 统一把异常映射为「固定码 + 失败步骤 + 安全说明」；只有 `details.safe === true` 的固定文案可原样使用（`PathPolicyError` / `LifecycleError` / `ReadinessError` 构造时自动注入该标记）。损坏配置（`RUN02-CFG-002`）、损坏批准（`RUN02-APR-002`）、外层异常（`RUN02-INT-001`）、证据写失败（`RUN02-EVD-001`）、CLI 外层 catch（`run-02.mjs`）全部改为固定码，**不回显原文**，也**不靠提前读取凭据**脱敏。
5. **E1/P2 实际安装物摘要在启动前实读核对。** `lib/lifecycle.mjs` 新增 `fileDigest(file)`（进程内按路径缓存）与 `verifyNativeInstallation({path,expectedSha256,digestImpl,statImpl})`；`lib/run-02-runner.mjs` 在 `read_approval` 之后、`check_attempt` 之前插入 **`verify_installation`** 步：缺失（`RUN02-INS-001`）、不可读（`RUN02-INS-002`）、摘要不符（`RUN02-INS-003`）⇒ **零 spawn、零写**，**不消耗唯一尝试**。未引入任何安装 / 升级 / 签名 / 版本迁移基础设施；现有 CLI 二次核对**保留**。

### 2. 批准材料与依赖限定例外（R-FIX-04）的一致性

`lib/contract.mjs` 新增 `REQUIRED_DEPENDENCY_EXCEPTION = "R-FIX-04"`，批准记录**新增必需字段** `accepted_dependency_exception`。执行器只核对「记录写明了该条款」（`readApproval` 中缺失或不相等即 `RUN02-APR-003`），并把该字段写入 `fixedScopeFacts`、plan 输出、账本 payload 与证据 approval 段。口径与 `R-FIX-01` / `R-FIX-08` 一致：执行器**不签发、不代签、不伪造 security 通过**；负责人未答复前一律 pending。

### 3. 实测读数（真实退出码）

- `npx vitest run` **0**（**47 文件 / 866 通过 / 1 跳过 / 0 失败**）；其中新增 `tests/three-role-run-02/run-02-residual-fix.test.ts` **34 例**（E3-a / E3-b / E4 / E5 / E1），既有 `run-02-runner.test.ts` **57 例**同步更新后仍全绿。
- `npx tsc -b tsconfig.build.json --force` **0**；`npx eslint packages tests --max-warnings 0` **0**；`npx eslint scripts/three-role-run-02` **0**。
- `python scripts/validate-kit.py` **0**（13 schema / 13 正例 / 108 负例 / 17 任务卡 / 17 必需 AC / 依赖无环；`runtime_tests`、`sop_L4` 仍 NOT_RUN，`human_approvals` 仍 PENDING）。
- `pnpm run security` **1（预期保持红）**：失败项**只有依赖审计**（`picomatch` ReDoS high / `minimatch` DoS moderate，HEAD 既有）；密钥扫描 **no obvious secret findings**；未升级依赖、未改锁文件、未改门禁规则。
- **实际安装物摘要（只读实测）**：`C:\Users\<user>\AppData\Roaming\npm\node_modules\@opencode\cli\bin\opencode.exe`，257,553,288 字节，SHA256 = `38153a142354634c82b5cfe6c00b19df15a71e6cf8c17ef5f5c1a4cc684a6917`，与合同常量 `NATIVE_BINARY_SHA256` **一致**；另有一项单测复核该事实。
- `sop.py sync/check/audit/guard --stage L2` 的本轮读数见交付报告 §5；`sop.py verify` 的读数见交付报告 §5.1。

### 4. 本包未做

原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、数据库写入 0、Desktop 注册 0、用户会话盘点 0、新增依赖 0；未改底座正文 / `schemas/` / Core 与 Orchestrator 业务 / GUI、未改或绕过安全门禁、未做 Git 写入/提交/push/stash/restore/reset/clean、未发布/部署/生产访问；**未运行 run-02**，**不自签**验收、运行批准与安全例外（含依赖限定例外 `R-FIX-04` 仍为 **pending**）。

## 2026-11-19 实施：run-04 真实运行轮（三角色进度看板做进 Desktop 面板的设计落点与实测）

**范围与授权**：负责人书面批准新标识 `run-04`（批准文件 `docs/approvals/2026-11-19-run-04-owner-approval.json`，材料摘要 `19115a4a6a602034409a08656bd35b239aec4daca53aeeb09978b697cba393db`，**已消费**）；范围＝18 个文件与 7 条整串匹配命令、模型 `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed`、预算 16 次派发、墙钟 3 600 000 ms、请求超时 600 000 ms、端口 52054/52154；`R-FIX-01` 与 `R-FIX-08` **重新绑定**、依赖例外 `R-FIX-04` **单独绑定**。

### 1. 设计落点（与批准稿一致，交付后复核确认）

1. **数据通道：宿主写快照 + 面板只读文件**。插件运行时**没有** better-sqlite3 ⇒ 插件**不得**直读 SQLite。宿主在 `advance()` 期间把进度快照原子写到 `<项目根>/.maef/work/progress.json`（先写 `progress.json.tmp-<pid>-<ts>-<rand>`，再 `renameSync` 替换）；面板主进程**只读这一个文件**。
2. **唯一读模型与唯一渲染器**：`packages/maef-gui/src/progress-view.ts`（严格解析：缺字段、类型不符、数字写成文本**一律拒绝**并给出 `problems`，**绝不猜数字**；`buildProgressBoard` 产出运行标识、写入时刻、预算、派发时间线、报告回执、暂停与阻塞原因，并由快照自身判定 `freshness`）与 `packages/maef-gui/src/render-progress.ts`（**唯一**渲染器 `renderProgressBoard` / `renderProgressUnavailable`）。两者**纯函数**：无 Node 内建、无第三方依赖。CLI 的 `maef work-loop status --format text` 与桌面面板**共用** ⇒ 同一快照**同一段文本**。
3. **宿主两处小改动**：`packages/maef-orchestrator/src/service.ts` 的 `advance()` 增加**可选** `onProgress(status: RunStatus)`（回调抛错被吞掉并记 `progress.observer_failed`；等待角色**仍不消耗步数预算**、`MAX_WAITS` 与 `deadline_at` 约束**逐字未改**、返回语义**仍是 status**）；`packages/maef-cli/src/work-loop-commands.ts` 的 `writeProgressSnapshot`（失败**不抛错**、只回报 `detail`，运行照常推进）与 `buildProgressSnapshot`，以及 `packages/maef-cli/src/cli.ts` 的 `--format text`。
4. **面板边界不放宽**：窗口**只能**报 `sessionID`（`contract.ts` 的 progress 入参**只有** `{sessionID}`；`bridge.ts` **忽略**窗口附带的 `path`/`projectId`）；路径由 `core-access.ts` 的 `resolveProjectRootForSession` 按「会话 → Core 注册项目 → 人工授权 scope 文件 → 项目根」推导，顺序与既有授权状态查询一致且**只读 GET**；未授权时返回 `unauthorized`；返回值只暴露 `projectId` 与 `root`，**不**暴露控制令牌；`~/.maef/panel-scope.json` 仍由**人**写，助手与角色都不写。

### 2. 实测事实（宿主侧独立复核）

- 运行：2026-11-18T23:07:46Z→23:26:18Z（**约 18.5 分钟**），**退出码 0**，证据 `build/three-role-live/run-04/evidence/run-04-execution-2026-11-18T23-26-18-102Z.json` 的 **23 个步骤全部 ok**；`state=completed`、`pauses=0`、预算 **5/16**；5 次派发全部 completed；Builder `rpt_4b72c69276c643d2b35faa7e1de3d6fb`（**delivered**，artifacts **恰为 18 个批准文件**）、Guardian `rpt_9e6630cf58b645bfa176aee9a8408b34`（**approved**，五条事实逐条给依据、未要求返工）。
- 宿主独立复核（**不采信角色自述**）：改动文件**恰好 18 个且全在批准清单内、越界 0**（按运行起始 epoch ms `1795043266132` 的 mtime 基线核对——多个目标文件在 Git 中是 untracked，`git diff` 看不到其改动）；`AGENTS.md` **逐字复原**（sha `51080ea9198b12b9729ec0260933b575d836220ddeebd7bfa382c91e6a2d98e9`）；端口 52054/52154 已释放，用户日常服务 28894（pid 9740）**未受影响**；七条允许命令**由宿主独立复跑，真实退出码全部为 0**（合并跑 4 文件 / 36 测试全通过、`tsc -b`、插件 `typecheck`）。
- 端到端补验（**真实账本数据**）：`buildProgressSnapshot` → `writeProgressSnapshot` → CLI 渲染与面板渲染，**两份文本逐字相同（true）**；看板正确显示预算 16/0/5、5 条派发、builder(delivered) 与 guardian(approved) 两份回执、无暂停、无阻塞。

### 3. 如实登记的未验证面

- **端到端快照路径在本轮从未被真实执行**（新登记 `R-FIX-29`）：宿主进程 07:07 启动时加载的是**旧构建**（`packages/maef-cli/dist/cli.js` 的 mtime 07:16:56 是 Builder 在运行**期间**执行 `tsc -b` 重建的），旧构建**没有**快照写入器 ⇒ 本轮真实运行**没有也不可能**产出 `progress.json`；上述端到端结论**只**来自离线补验。**当前 `dist` 已含新代码，下一轮真实运行才会真正写出快照**。
- **看板在真实 Desktop 中从未运行过**：用户的 OpenCode 配置当前只注册了 `F:/projects/MAEF-lab/plugins/b0b-gui-probe`，**未**注册 MAEF 面板插件 ⇒ 注册是**人工动作**，助手与角色都不得代做。
- **人工验收待负责人签署**；助手**未自签**验收、运行批准或安全例外。`B1-S1-O` 保持 `in_progress` / `partial`；`B1-S1` 保持 `blocked` / `blocked`；release 范围**未扩大**；`requirements.md`/`glossary`/`architecture`/`api-contract`/`data-migrations`/`constitution`/`research` 正文**未改**，`policies/coding-team.json` **未改**，`schemas/` **未改**。


## 2026-11-23 Build 打薄临时接续（B1-S1-AP）

只读 report 复用既有 round spec 路径，按一次只读事务汇总 work_loop_runs/dispatches/reports/intents；不新增审批、派发、迁移或任务状态写入。流程与委托草案见交接报告，既有角色规范唯一来源不变。


### 2026-11-23 标准启动与自动收尾接线

后续接线：prepare 将唯一的任务协作指令与原始需求组合，写入新 managed 材料；标准CLI plan/run核对其与配置一致，批准仍绑定新摘要。run/resume在固定runner清理完成后自动生成closure，落盘前复核运行材料摘要。底层start/API仍为诊断与历史兼容，不宣称OS强制。

## 2026-11-23 启动模型选择最小切片（B1-S1-AR）

按负责人本轮要求实现统一 provider/model 输入与显式授权的项目沿用。流程见 docs/plans/2026-11-23-model-choice-startup.md，事实与限制见 docs/reviews/2026-11-23-model-choice-startup-result.md。技术回归1458通过/0失败/1权限跳过，不表示真实模型验收；未授权真实运行或新增付费，未保存真实默认。任务状态以 .sop/tasks.json 为准，既有复核与安全阻塞保持。

## 2026-11-24 三角色独立模型（B1-S1-AS）

负责人明确授权 Codex 修改代码，替代上一版统一参数目标：三角色分别指定 provider/model；项目沿用须明确授权，新会话读取同一设置，旧统一记录需重新确认；配置、目录、会话回读按角色核对，任一路由凭据缺失即停。桌面快照只显示原生回读证据及核对时间；外置Web脚本仅按额外明确批准补provider/model显示。未改角色规范正文、未发真实模型请求或保存实际默认、未做Git写入；路线仍只承认既有核实表，真实界面与模型验收未运行。事实报告 docs/reviews/2026-11-24-role-model-selection-result.md，流程 docs/plans/2026-11-23-role-model-selection.md；任务状态仅在 .sop/tasks.json。既有门禁与复核阻塞不追认通过。

## 2026-11-24 Web 需求—任务—角色关联（B1-S1-AT）

按负责人明确要求执行 Web-only 切片：需求输入包、Morgan 实际分拆放行的开发任务、父子关联、逐项状态和三角色状态，只读既有运行账本；不把复核派发重复算为开发任务，不猜人工批准/验收。未结构化的历史业务条目及尚在文字计划中的分拆不虚构数量。Web新增区域在原时间轴及会话之外；五段旧读取/渲染/刷新代码逐字节保持；插件看板没有本轮改动。11项定向测试通过，真实run58 HTTP验证显示需求1/任务1/时间轴18/会话3，52700 Web进程已单独重载。方案与口径 docs/plans/2026-11-24-web-business-overview.md；交付 docs/reviews/2026-11-24-web-business-overview-result.md。无模型请求、团队重启、凭据读取、业务库写入或Git写入；未代签验收，状态以.sop/tasks.json为准。

## 2026-11-24 Web 两表呈现增补（仍为B1-S1-AT）

按负责人要求，将需求和任务改为两表，任务表以关联需求编号链接；各角色列展示状态和对应消息活动工作时长。只读原生消息头，按session+输入key计算到下一输入之间的assistant活动区间、合并重叠，不算空闲或拿Session总时长替代。缺证据显示未知，当前可观察进行中红色，空闲/未进行灰色。原时间轴、会话刷新和插件不改。定向14测试通过；真实run58三角色观测时长分别241932/176310/76740ms（00:04:01/00:02:56/00:01:16）。未重跑团队，无模型请求、凭据读取、业务数据写入或Git写入。交付 docs/reviews/2026-11-24-web-business-tables-result.md。

## 2026-11-24 F-04/F-03/F-32/F-19/F-10 批次

故障分类在Adapter转为窄失败观测，经完整归属和稳定边界后宿主原子暂停；未知消息不重发。预算grant使用根schema，绑定run/原总额/原deadline，SQLite事务幂等写入并记录；resume前应用，不直接派发。自检CLI与根输出parser共用。Guardian可选独立验证根，派发权限不超过角色上限；严格文件工具模式拒绝任意shell/network，不能当OS沙箱。知识正文默认current，Morgan可选knowledge_refs，宿主核源摘要并按id+摘要增量投送，状态目录有独立绑定。详细设计与边界见 docs/plans/2026-11-24-priority-batch.md。

## 2026-11-24 薄Build与派工恢复修正（B1-S1-AZ）

负责人明确授权：根intent与assignment instruction目标4000/硬5200；files仅写入申请，read_files仅引用既有读面。首次Morgan信封交付持久化policy生成的dispatch_scope，不反复投送整份权限；只读误填写入可有界补正，真正越权仍停。标准resume默认读取真实旧run并先对原消息对账，未知副作用返回明确待决；固定report返回暂停类别和下一步。Build规范唯一在policies/build-assistant.md，AGENTS已路由；历史文档不覆盖新授权。

## 2026-11-24 原轮内派工纠错与固定接续（B1-S1-AZ 续修）

负责人明确要求Codex实施：执行前不合规派工整份拒绝，退回Morgan最多两次，计入原预算，不向工作角色发送不合规申请；纠错失败或预算/期限不足才暂停。原policy_violation的固定resume自动投送拒绝证据、原dispatch_scope与实际继续说明，同run/同会话接续，未知副作用保护不变。固定report新增resume_protocol，不授予执行批准。Build暂停后只读固定报告并执行已有入口；不查源码/旧脚本或另起一轮。交接见docs/handoffs/2026-11-24-run-61-fixed-resume.md。真实run-61与原批准未写入，真实接续待负责人另行启动。
## 2026-12-01 补记：阶段规则、返工上限、合法引用 id、派生轨的实际落点（与需求正文 2026-12-01 一节同源）

本节只追加，不改写上面任何一行的正文。本节把**已经在生效、但上文没有落点描述**的六条行为写清楚：各自是什么规则、由谁定、落在哪个文件、触顶或违反时是什么码、真实轮次里的读数是什么。对应的验收条目是 AC-142…AC-147（需求正文 2026-12-01 一节）。

### 一、六条规则与落点

| 规则 | 规则内容（业务口径） | 谁定的 | 落在哪 | 触顶／违反时的码 | 真实轮次读数 |
|---|---|---|---|---|---|
| 阶段规则 | 先由施工角色交付、再由审查角色评审；没有交付不得派评审；交付未被评审不得再派施工；同一份交付不得重复送审；评审结论不是「要求返工」时不得再派施工（下一步是收口决定） | run-49 合同第 3 节 Morgan 的设计定案（负责人常设授权下作出，run-49 已获负责人批准） | `packages/maef-orchestrator/src/service.ts` 的 `checkStage`（派工前判定；返回值能区分拒绝理由并带下一步） | `stage_violation` | r5：编排者跳过施工角色直接派审查角色，被拒（`paused:stage_violation`） |
| 返工上限 | 一轮内最多 **2** 次返工派发；计数从账本推导（重启后仍成立） | run-49 合同定案③（框架级常量 `MAX_REWORK_ROUNDS = 2`，与 `MAX_REPAIRS_PER_ROLE = 2` 并列） | `packages/maef-orchestrator/src/stage-reading.ts`（常量与读数渲染）、`service.ts`（计数与暂停） | `rework_exhausted`（独立 reason） | run-50／run-51：返工 1 次（`rework.dispatched` 恰好 1 条，`rounds_used = 1/2`），整轮 `completed` |
| 合法引用 id | `knowledge_refs` 只能填项目事实（`docs/facts.json`）里 `status=current` 的条目 id；角色资产 id、草稿／已废条目与不存在的 id 不合法 | 负责人 2026-11-24 批次指令（`docs/plans/2026-11-24-priority-batch.md`）＋ `docs/development-safety.md` 的知识口径 | `service.ts` 的 `legalKnowledgeIdsOf`／`knowledgeReferenceFailure` | `knowledge_reference_invalid`（fail-closed 暂停） | r5：填角色资产 id 被拒；run-59：填 AC 编号／宪法条款号被拒 |
| 阶段类暂停说下一步 | 每一类阶段拒绝带专属的下一步（该派谁／写什么／能否续跑），写在暂停记录的前几步 | 负责人对修法 A 的裁定（r5 缺陷报告） | `service.ts`（`StageRefusal.nextSteps`、`pause()`／`pauseRecord()`、`handleIntent`） | — | beta.11 已含；**真实轮次读数尚未取得** |
| 阶段读数随消息送达 | 宿主自己读阶段，在编排者做决定前把「阶段规则／当前该谁上／合法 id 清单」随每一条消息送到；承载＝契约信封的 `note` ＋ 任务输入里的「阶段读数（宿主自有读数）」一节；读数不含任何角色的判断 | 负责人对修法 C 的裁定 | `packages/maef-orchestrator/src/stage-reading.ts`（`renderStageReading`）、`task-contract.ts`（`stageReading` 与 `renderTaskInput`）、`protocol.ts`（`ContractEnvelope.note?`） | — | beta.11 已含；**真实轮次读数尚未取得** |
| 派生轨 | 事实清单登记的来源文件，其**内容**在本轮**写面内**被改＝派生轨变更（记账、轮次继续）；清单本身变了仍拦停；来源文件在写面外被改仍拦停并点名文件；构建产物目录里的删除只记账不判违约 | r4 的窄修法（已闭合，见 `risk.md` 的 R-FIX-236） | `service.ts`（`run.derived_view_change` 事件、`factMismatch`／`changedFactSources`／`mayWriteSource`）、`view-tracks.ts`、`packages/maef-runner/src/lib/write-face.ts`（`isDerivedArtifact`） | `baseline_version_mismatch`（清单变了／写面外被改） | r5：**2,242** 条派生轨事件、整轮未因此暂停；**133** 个被删文件全在 `Java/meetus-api/target/**` |

### 二、为什么这些规则由宿主执行，而不是写进角色规范正文

前五条的共同点是：**它们是框架的结构约束，不是角色可以自行判断的取舍**。角色规范资产 `policies/coding-team.json`（0.2.0，2026-11-25 批准）里，编排者的职责正文只写到「围绕人类目标组织一张可验证任务……判断继续、返工、结束或暂停」，**没有**阶段规则与返工上限的字样；资产本身没有被私改（规范子集的摘要 `fb20967bd2eb71da82d57996d984e9e5d547cd1133b311017ebfbeb6ce99057f` 与 `policies/coding-team.approval.json` 的 `approved_content_sha256` 实测一致）。

r5 暴露的是这件事的另一半：**规则由宿主执行，但角色不知道规则就会猜**，猜错一次轮次就被拦停（一次 attempt、2/16 预算、约 2.5 分钟模型调用作废，还要人先给一句话才走得下去）。因此 beta.11 的处置是「宿主在编排者做决定之前把读数送到它手里」（AC-146），而不是改角色规范正文。**要不要把阶段规则写进角色规范正文（资产升版 0.2.0 → 0.3.0 并重新走批准）是结构取舍，本节不代裁**，登记在 `risk.md` 的 R-FIX-247。

### 三、这次没有改的东西

- 没有改任何代码与测试，没有跑真实轮次：本次是正文与文档的审查与补记。
- 没有改角色规范资产、没有改账本的发布范围（两件都属负责人的裁定范围）。
- 没有代裁修法 B（`R-FIX-240`）；没有把「真实轮次读数尚未取得」写成通过。
