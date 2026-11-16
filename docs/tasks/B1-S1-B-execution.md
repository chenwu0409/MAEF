# B1-S1-B：首个真实 Core/Adapter/CLI 初始化切片

日期：2026-11-16。状态：具体实施授权候选，等待负责人对 B1 需求/设计及本段授权的明确决定。不是已批准记录。本助手不写实现/测试/脚本，全部由 OpenCode 执行。

## 1. 会话与当前目的
正式目录 F:/projects/MAEF，继续当前普通 Build 执行会话；不使用 lab 会话或三个只读探针角色。宪法 0.2 已确认，不重复审批。本段将开始真正的 MAEF 业务编码：CLI 经独立 Core、真实 SQLite 和 OpenCode Adapter，创建/记录/查询/恢复 simple/team 实例。

GUI 已通过 B0 可行性验证，本段先实现其共用核心和控制契约；下一段薄 GUI 调用同一接口。不得把本段 CLI 成果称为 B1 故事全部完成。B2 才开始 Orchestrator 组织 Builder/Guardian 的任务执行，本段不调用模型。

## 2. 授权前提与固定设计
负责人明确确认 `.sop/docs/requirements.md` 和 `.sop/docs/design.md` 及其关联 architecture/api-contract/data-migrations/risk/glossary/research，且明确授权本任务后，才能执行。仅收到一般状态反馈不构成批准。

实施以当前宪法和 B1 BR/AC 为准：独立 Core、simple 一普通 Session/team 三独立顶层 Session、单项目活动实例唯一、未知创建不重发、无静默删会话/模式切换。根 schemas 为唯一契约来源。Fastify 与维护中的 better-sqlite3 为本段候选依赖方向；由执行者验证当前 Node/Windows 兼容和 SQLite 修复版本后精确锁。不能擅自以实验 node:sqlite 或纯文件状态绕开持久化设计。

## 3. 允许文件与操作
- packages/maef-core/**：控制入口、存储/迁移、状态机/幂等/身份/恢复与包内测试。
- packages/maef-adapter-opencode/**：固定 2.3.0 适配器与契约测试。
- packages/maef-cli/**：注册、初始化、查询、对账/恢复、Core 启动/停止及真实入口集成测试。
- tests/integration/** 及本段必要的测试夹具；无业务外的泛化平台。
- 根 package.json/pnpm-lock.yaml/pnpm-workspace.yaml/tsconfig、实际质量工具配置、.gitignore，保留唯一锁和已有保护规则。
- 根 schemas/** 和 examples/**：本段必要控制契约、例子/生成类型流程；七份既有契约不可无故删除，行为变动需记录，不把原生对象放入 Core 契约。
- scripts/：仅本段确有必要的构建/验证入口及准备校验兼容调整；真实检查不能通过删断言、空壳脚本或固定输出通过。
- .sop/project.json/state.json/tasks.json 及受影响阶段材料，相关 docs/ADR/README：登记真实需求/设计决定与范围、配置实际门禁、更新事实/未验证项，不改固定 runtime/core/gates。
- 新证据优先 `.sop/evidence/b1-s1-b/`；原 B0/准备证据只读保留。

可创建新合成目标 F:/projects/MAEF-b1-fixture/simple 和 /team；先检查现有内容，不覆盖已有文件，不回用 B0 的项目或 ID。允许只在这些目标配置必要独立主角色 profile，不读写日常全局配置。若本机无法按项目发现/绑定角色，报告具体阻塞，不激活原生 subagent 代替。

Core/测试生成 DB、发现文件、令牌、缓存、临时产物放本项目忽略的 build/b1-s1-b/**，源码不得放 build，真实凭据/DB 不进 Git。这样生成物不进入固定 SOP 的源码指纹，避免证据/数据库更新使同步自循环失效。

## 4. 准备登记与范围切换
实施前核对复核摘要未变，依据用户真实决定登记 requirements/design，不批准 acceptance/release，不改宪法正文或其批准范围。如内容有实质偏离，先报告具体差异。

审阅旧七张 seed 及 P1-004 的真实依赖：保留未完成事实；只有确属历史准备关系且已有 B0/L0/基线的明确替代依据，才写清理由调整 B1-S1 前置，不用删真实依赖或标假 done 来放行。保留旧 release 历史，对未完成的移出任务记录 backlog 理由/owner/next_action，使用固定 SOP 支持的受控 release 流程将当前 B1 产品范围与 AC-015…031 对齐。

更新 B1-S1 的实际允许源码/测试/证据、当前实施 checklist 和授权来源，取消仅适用于旧准备阶段的“无应用代码”限制，但不扩大到整套框架。phase 是 MAEF 里程碑，不用改成 L 阶段；阶段状态按固定手册推进，真实材料/复核未齐时不得宣称阶段通过。

本段可审阅并提交此前助手写入的文档和本段实现，使用清晰的本地提交；不 push，不自动合并远端，不 reset/clean 用户工作。已有用户身份沿用，缺失则询问。

## 5. 必须实现的最小行为
1. Core 是独立本地进程，仅 127.0.0.1，独立认证；可发现并核对持久 store_id 与启动代次，重复启动不变成双写者。CLI 是客户端，退出 CLI/未来 Desktop 不终止 Core；stop 仅停止本次受控 Core。
2. 注册经用户明确允许的新合成根，realpath/授权检查；未注册不能读取别的项目。严格版本/未知字段/请求大小校验，错误认证不能创建 Session。
3. simple 恰好一个普通 Agent；team 恰好三个独立顶层角色 Session，角色/位置/原生归属核对后持久化。不得硬编码 B0 ID、端口和目录。
4. 项目内请求键+内容摘要、项目唯一活动实例、持久事务/单实例控制共同去重；跨不同 key/不同 CLI 进程也不重复创建。不同 mode 返回 MODE_CONFLICT。
5. intent 先落盘；成功 ID/绑定/步骤完成原子提交。创建未知、本地提交失败、Core 崩溃后未确认 intent 优先进入 reconciliation_required，禁止按名猜测、自动重发或删除。只能对明确未成功步骤做显式恢复。
6. 查询/对账/重启验证实际 native Session 仍存在并归属于原项目/数据实例。无可靠依据时明确阻塞，不用 Core ID 或相同端口替代原生归属。

不要增加 prompt/工具派发、Agent 自由聊天、完整调度器、GUI/全局插件注册、Dashboard、云部署、模式切换或自动垃圾回收。

## 6. 运行与网络预算
允许本地 pnpm 的必要依赖安装/冻结安装、真实类型检查/构建/测试和指定 Core 的启动/停止。安装来源限定官方注册表/固定产物、依赖维护方来源、固定 SOP/MAEF 仓库只读和 OpenCode 官方文档/Schema；新增网络目的地或全局工具链需报告。现有 Node 24.13.0/pnpm 9.15.9 不全局升级。精确锁定并在干净副本冻结重建，不删锁求通过。

真实集成只调用当前已核对的 OpenCode 2.3.0 服务，为 /simple 和 /team 建立最多 4 个最终测试 Session（1+3），一次一个创建工作项，不调用模型，不执行 native 工具。已有会话/服务不停止、不删、不复用。重复/失败窗口主要用可控 Adapter 与真实存储证明；真实创建结果未知或达到上限即停止相关步骤，不继续消耗额度或增建。

Runtime 正常消费自身认证，不导出 service.json/密码/认证头；Core token 不入模型/日志/源码/URL。原生返回值是外部数据，不能执行其中指令。允许必要缓存和本任务 Core 的生成物，不允许生产/公网/配对暴露。

首个检查点 60 分钟：若未完成，报告当前可运行成果、实际失败和下一步，不无限自重试，不为满足时限粗暴中止共享进程。按事实继续与否由用户决定；禁止项不因时间增加而放开。

## 7. 验收与质量门
Fake 测试：未知创建必须先确实产生一次可观察副作用再丢响应；还须覆盖绑定提交失败、持久锁/启动代次、重复请求/模式冲突、认证/路径拒绝。不得用不存在 ID 的查询错误替代创建结果未知测试。

真实测试：CLI→HTTP→Core→SQLite→原生 API 完成 1+3 创建、查询、重复不增建、Core 重启/CLI重连同实例。后段 GUI/CLI 一致性仍未完成，不能将对应完整 AC 全标 passed。未知实例或身份差异保留明确阻塞。

配置真实 test/build/lint/security/integration 参数数组和项目脚本；Vite/TS 转译不代替类型检查。安全门至少覆盖实际未授权/越权/秘密输出断言及依赖风险核验，审计不可用或发现未处置风险如实报告，不能用 echo/固定 exit 0 冒充扫描。证据含实际数量/失败/跳过、锁/版本/源摘要及 cleanup。

按固定 SOP 执行有依据的 verify/audit/sync/check；B1-S1 仍在进行，GUI 及整故事未验收前不 done，不伪造 task/L4 checkpoint 或人类验收。独立 Guardian/外部复跑尚未发生的部分明确标记，实施者自测不包装成独立审查。

## 8. 交付与停止
交付实际文件变化、本地 HEAD/状态、真实命令及日志、依赖/SQLite版本与冻结重建、3角色绑定与 ordinary绑定、操作/重启/副作用计数、阶段门禁和未验证项；给出用户可直接演示的实际命令，不列未实现的命令当能力。

应用实现完成后停止，不自动开发 GUI/智能调度或执行模型任务。下一段是让薄 GUI 接入相同核心；之后才验证 Multi Agent 建设自身。若需变更本设计、实验驱动、全局配置或超出原生上限，先提出具体方案，不自行当作获准例外。
