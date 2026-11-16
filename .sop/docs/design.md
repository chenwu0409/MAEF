# MAEF B1 初始化设计 — 负责人复核稿

2026-11-16。设计已具体化，尚未 approved，无应用实现。B1 先完成 Core/Adapter/CLI，再由薄 GUI 接同一 Core；最终故事仍需两入口全部验收。不是另一份总体规划。

## 架构与模块
用户→GUI/CLI→独立本地 MAEF Core→OpenCode Adapter→原生顶层 Session；Core→本地 SQLite。GUI 不宿主 Core、不直写 DB、不自行建 Session。Core 不引用原生 Session 类型。

Core Interface 只暴露项目注册、初始化、查询、对账/显式恢复、info/受控停止。内部负责授权、去重、项目活动实例唯一性、步骤 intent、事务与恢复；调用者不自行拼状态和锁。

代码职责为 packages/maef-core（含本地控制入口/存储）、maef-adapter-opencode、maef-cli、maef-gui（后段薄 GUI 切片），桌面面板插件在 `plugins/maef-desktop-panel`（独立 npm 包，不进 pnpm 工作区，避免污染主仓依赖锁）；不再叫 GUI probe，不拷贝 B0 的固定绑定。契约在根 schemas 唯一维护，测试在包内 tests 和根 tests/integration；按具体实施创建文件，不预建空架构。

薄 GUI 切片（2026-11-16 实施）：`packages/maef-gui` 无第三方依赖，分为纯读模型（view-model.ts）、只读 Core 读取器（reader.ts）与共享渲染器（render.ts）。读模型只投影控制 API 已有的载荷（project/operation/binding/core），未确认的值一律显式标记 unknown，不臆造状态；读取器只发 GET，请求前校验发现记录与 `/v1/info` 的 store/epoch 一致性，拒绝陈旧记录；CLI 的 `maef status --format text` 与桌面面板用同一个读模型和同一个渲染器，因此两处显示的信息在结构上不可能漂移。面板只读：它不宿主 Core、不建 Session、不派发任务、不写库；`plugins/maef-desktop-panel` 用 Solid JSX + `@opencode/plugin/gui` 2.3.0，产物 `dist/gui-experimental.cjs`（dist 为产物，不入 Git）。GUI 不直接持有 Core token 的展示位：token 只在读取器内部用于回环请求，不进 UI、不进日志。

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
