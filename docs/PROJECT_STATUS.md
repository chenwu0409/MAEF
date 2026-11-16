# MAEF 当前项目状态

本轮更新（2026-11-16，OpenCode 普通 Build 会话，范围=负责人转交的评审 `docs/reviews/B1-session-binding-b0e8ef4-review.md` 与负责人明确批准的薄 GUI 切片“可以有条件推进下一步：开始准备‘在桌面上看见团队状态’的薄 GUI 切片”）：**本轮未新增任何原生会话、未启动原生实验实例、未重跑原生 lab、未调用原生模型或工具**；只做实验工具残留修复、薄 GUI 切片实现与记录。实验工具残留（对 `b0e8ef4` 的两项 P2 意见）：删除实验目录前，`scripts/lib/lab-support.mjs` 的 `verifyLabRootOnDisk()` 对 `root`→`build`→`build/b1-session-binding-lab`→本次 run 目录逐级 `lstat`（任一级是链接/联接点即拒绝）并要求 realpath 仍位于项目根内，`mayRemoveLabRoot()` 另要求本次自建进程全部确认退出，否则保留数据、记录原因、退出码 2；预算方面 `AUTHORITATIVE_BUDGET_CEILING = 4` 硬编码，`MAEF_LAB_EVIDENCE_DIR`/`MAEF_LAB_BUDGET_FILE`/`MAEF_LAB_BUDGET_LIMIT` 只在非原生模式（预检/测试）生效，正常实验固定使用项目内权威账本路径，账本或环境声明的更大上限在内存中截断到 4（不改写文件），截断与被忽略的覆盖项写入证据的 `labSettings`。薄 GUI 切片：新增 `packages/maef-gui`（无第三方依赖：纯读模型 `view-model.ts`、只读 Core 读取器 `reader.ts`、共享渲染器 `render.ts`），`maef status --format text` 与桌面面板插件 `plugins/maef-desktop-panel`（Solid JSX + `@opencode/plugin/gui` 2.3.0，官方 `gui()` vite 插件构建 `dist/gui-experimental.cjs`）共用同一读模型与同一渲染器，因此 GUI 与 CLI 在结构上不可能漂移；面板只读，不宿主 Core、不建 Session、不派发任务、不写库，Core token 只在读取器内部用于回环请求。验证：`pnpm run verify` 退出码 0，`pnpm test` **111 项通过 / 13 个文件**（新增 GUI 读模型 11 项、实验工具残留 9 项、GUI/CLI 一致性 3 项），`pnpm run test:integration` 7 项通过 / 3 个文件，`scripts/validate-kit.py` 8 schema/8 正例/42 反例，SOP `doctor`/`sync`/`audit`/`check`/`guard`/`verify` 均退出码 0。**NOT_RUN**：面板未加载到用户 OpenCode Desktop（需负责人批准全局插件注册）、真实团队创建的 GUI 验收（需负责人明确实例与新预算）、修订后的实验脚本对真实原生运行时的重跑。修复映射、切片内容与未运行项见 `docs/reviews/B1-session-binding-gui-slice-result.md`。B1-S1 仍为 blocked/blocked；未 push、未发布、未部署、未进入 B2。

本轮更新（2026-11-16，OpenCode 普通 Build 会话，范围=负责人转交的 `docs/tasks/B1-session-binding-review-fixes.md`，修复对象=评审 `docs/reviews/B1-session-binding-b1cc141-review.md`）：**本轮未新增任何原生会话、未启动原生实验实例、未重跑原生 lab、未调用原生模型或工具**；只做评审修复、替身测试与记录更正。Standards 修复（S1…S4）：实验脚本的原生会话预算改为持久账本（`.sop/evidence/b1-session-binding/budget.json`，跨 run-id/跨失败/跨重跑共用，创建意图先占额度，清理不退还，耗尽/未知/损坏即在任何原生写入前拒绝，退出码 3）；失败检查、异常与不能确认的清理一律非零退出（0 成功 / 1 检查失败或异常 / 2 清理未确认 / 3 拒绝），外层不再覆盖失败码；清理必须确认进程真实退出并核对拟删绝对路径与 realpath 边界后才删除，确认删除后才写成功；子进程环境改为白名单继承并排除固定原生配置/认证入口，只用替身断言，不读取或输出真实凭据。Spec 修复（R1/R2）：Core 的未知收敛区分“其他角色占用该 ID”与“本角色自己已落盘的绑定”（后者以已落盘绑定为基线核对后只回读收敛，不重建、不新增副作用）；已确认且非空的 `nativeProjectId`/`nativeCreatedAt` 参与后续比较，变化或缺失保持待对账，首次未知创建不捏造基线。计数更正：本轮累计原生会话**至少 9 个**（失败轮 4 + 成功轮 4 + 预检 1），上限为 4，偏差如实记录、不追认授权；原因与防再发生控制见 `docs/reviews/B1-session-binding-lab-result.md` 第 4 节。修订后的实验脚本**未被重跑**，旧 17 项检查只是旧脚本版本的观察。验证：`pnpm run verify` 退出码 0（typecheck/lint/test/security/integration），`pnpm test` 88 项通过（11 个文件，含新增 `tests/lab/lab-tooling.test.ts` 11 项替身测试），`scripts/validate-kit.py` 8 schema/8 正例/42 反例。修复映射与剩余问题见 `docs/reviews/B1-session-binding-review-fixes-result.md`。B1-S1 仍为 blocked/blocked；未 push、未发布、未部署、未进入 GUI/B2。

本轮更新（2026-11-16，OpenCode 普通 Build 会话，范围=负责人转交的 `docs/tasks/B1-session-binding-execution.md`）：原生身份缺口按负责人决定重构为**会话绑定**，不再声称也不伪造持久数据实例身份。实现侧：每个角色在创建前生成唯一原生会话 ID（`ses_` 前缀、随机、不含凭据）并随 intent 原子落盘（Core store schema v2）；创建后先与 intent 比对返回记录（固定 2.3.0 的重复 ID 创建返回既有记录、不保证采用新参数），再做精确回读，只有角色/目录/顶层关系/互异 ID 全部相符才提交绑定；未知步骤只按已落盘 ID 回读收敛（存在且一致才算确认，404/异常/不符保持 reconciliation_required）；Core 与原生运行时重启后按原 ID 重连，重复初始化不新增会话；遗留无回读证据的绑定保持 unverified，不被静默信任。Adapter 不再伪造身份，只报 `datastoreIdentity: unproven`；根契约 `schemas/control-api.schema.json` 升到 `api_version` 1.1.0，显式区分会话绑定证据与未提供的持久数据实例身份。

验证侧：`pnpm test` 74 项通过（10 个文件）、typecheck/lint/build/security 退出码 0、`scripts/validate-kit.py` 8 schema/8 正例/42 反例。真实原生验证在隔离实验 `scripts/b1-session-binding-lab.mjs`（自建 OpenCode 2.3.0，隔离 XDG/OPENCODE_DB/合成密码/回环端口，不读写用户日常服务与配置，不发送提示词、不调用模型或工具）：17/17 项检查通过，覆盖创建+回读、重复初始化不增会话、Core 重启与原生重启后按原 ID 重连、重复 ID 创建返回既有记录且不新建、换数据域 404 且不新建；证据 `.sop/evidence/b1-session-binding/2026-11-16T08-39-33-849Z-37fcd1.json`，隔离目录在取证后已删除。**计数更正（2026-11-16 评审修复轮）**：本轮实际累计创建**至少 9 个**唯一原生会话 ID——失败轮 `2026-11-16T08-38-19-801Z-7121ab` 已创建 4 个（失败发生在创建之后的“等待 Core 退出”步骤），成功轮另创建 4 个，实验前 API 形状预检 1 个（`ses_labprobe0001`，位于一次性数据根，已随该目录删除，不属于任何 MAEF 绑定）；原记录写的“5 个”漏计失败轮的 4 个，已按评审 S1 更正，证据保留不改写，偏差不追认为已授权。此前的原生探针（研究轮，1 个会话，位于已删除的一次性临时数据根）另列，不混入本轮 9 个。原实验脚本在运行后又被修改（随机合成密码前缀），**未重跑实验**，因此原生会话总数不变；该事实也写入证据文件的 `postRunScriptChanges`。

更正记录：`docs/plans/B1-native-identity-options.md` 与 `docs/reviews/B1-S1-B-opencode-receipt.md` 的过强结论按评审 R1…R8 更正（原记录保留不删），接收记录中“Adapter 以 NATIVE_DATA_IDENTITY_UNAVAILABLE 失败关闭”的描述已标注为历史事实。持久数据实例身份（完整 DB 复制/备份还原/历史回滚）按负责人决定**明确未证明**，本地开发阶段不承诺检测，也不得延伸到生产/发布。B1-S1 仍为 blocked/blocked：AC-025 双入口、独立产品 Guardian、L3/L4 与整故事验收未完成。本地提交、不 push。

SOP 复核范围变更登记（2026-11-16）：本轮对 `.sop/docs/requirements.md`、`design.md`、`glossary.md`、`architecture.md`、`api-contract.md`、`data-migrations.md`、`risk.md` 的改动，使固定 SOP 记录的 requirements/design 复核 scope 发生变化，`check`/`guard` 因此按规则阻塞并要求登记新范围。登记由 OpenCode 执行者按固定 SOP 格式完成，依据是负责人实际转交的决定（`docs/tasks/B1-session-binding-execution.md` 第 2 节的 4 条产品边界），变更明细与新 SHA 逐条列在 `.sop/reviews/requirements.md` 与 `.sop/reviews/design.md`；acceptance/release 复核保持 pending，未授予 GUI/B2、push、发布、部署与生产访问。登记后 L2 `doctor`/`audit`/`sync`/`check`/`guard` 与固定 SOP `verify`（build/lint/test/security/integration 全跑）均为退出码 0。

接收更新（2026-11-16，OpenCode 普通 Build 会话）：已完成本轮接收核验——HEAD `3cb63e9`，`2c70bd0`/`3cb63e9` 均为其祖先，工作区干净，基线到 HEAD 只有文档差异；交付证据（60 项测试 / 4 项集成 / build / lint / security）与本轮在当前 HEAD 上的独立复跑一致，L2 audit/sync/check/guard 通过。原生身份缺口已只读复核：公开 2.3.0 契约与本机二进制均无持久数据实例身份（失败关闭保留），但确认原生数据域可由 `XDG_DATA_HOME` 重定向、`session.create` 接受调用方指定 Session ID、换库可由回读 404 检出。方案提案见 `docs/plans/B1-native-identity-options.md`（推荐“会话归属级证明”，仅提案未实现未批准），接收记录见 `docs/reviews/B1-S1-B-opencode-receipt.md`。B1-S1 仍为 blocked/blocked，任务状态与验收未改动；GUI/B2、模型兜底与自动 handover 未进入。本轮未提交 Git。

移交更新（2026-11-16）：临时修复已保存为本地提交 2c70bd0，本助手结束 Coding 接管，交回 OpenCode 执行。当前接收范围为修复证据核验与原生身份策略提案；以 docs/handoffs/B1-S1-B-model-switch-handoff.md 当前有效章节及同目录 OPENCODE-B1-S1-B-RESUME-PROMPT.md 为准。B1-S1 保持 blocked，不自动进入 GUI/B2。

更新：2026-11-16。用户因模型额度耗尽明确允许本助手临时接管现有 B1-S1-B 修复。接管前“12 项全修复、37 测试通过”仅是实施者声明，复核发现锁、身份与恢复仍有缺陷；已继续修复与补测。OpenCode 2.3.0 公开契约未提供可证明的持久数据实例身份，Adapter 现失败关闭，不再使用地址、PID 或项目 ID 假冒；真实原生初始化/恢复保持阻塞。GUI/B2、完整 B1 验收与独立产品 Guardian 未完成，不进入下一段。详见 docs/reviews/B1-S1-B-takeover-result.md 及当前真实 SOP 证据。

2026-11-15 基线：本地准备与需求评审；尚未授权应用编码。

2026-11-16 更新：B1 修订版已归档 docs/plans/B1-team-initialization-revised.md。主要评审意见已吸收，进入限定 B1-00 契约/任务说明准备；精确范围与剩余语义澄清见 docs/plans/B1-revised-plan-disposition.md。应用、Git 写入、依赖安装和运行服务仍须具体实施授权；本助手持续不参与 Coding。

B1-00 已由 OpenCode 完成并提交准备证据，模式 Schema 已改为 simple/team，旧模式拒绝和既有回归记录齐全，待实施故事已落盘。接受其限定准备结果，不代表产品已实现。本助手提供下一段具体授权候选 docs/tasks/B1-S1-A-execution.md；只有用户转交确认后，OpenCode 才能在该范围接入本地 Git/SOP 和安装验证依赖，当前没有自动执行这些动作。

B1-S1-A 已由用户转交 OpenCode 实施，Git 原历史/两次本地提交、固定 SOP 文件及最小 TypeScript 依赖已接入；产品实现仍未进行。只读核验发现实际 SOP 宪法仍是空模板、产品任务仍未进入当前 release scope，详见 docs/B1-S1-A-review.md。本助手已在文档协作范围填好唯一宪法正文 .sop/docs/constitution.md（0.2 待负责人复核），没有登记 approved。sync 并非按代码规则必须等人工批准，后续应由执行者保存真实运行结果。当前工作区含本助手的新文档改动，未自动提交。

2026-11-16：项目负责人在本对话明确回复“确认宪法 0.2”。真实决定与复核文档/实际范围摘要已整理于 .sop/reviews/constitution.md；确认后只读复核仍与该范围一致。人工决定已经给出，无需重复请求；state 中的受控登记与 sync/check 尚待 OpenCode 执行。其他阶段审批、应用实现和发布权限未因此放开。

最新：OpenCode 已完成宪法登记与 L0 sync/check/guard，本助手只读确认本地 HEAD=11379ba 且工作区原先干净。现在本助手已把既有 B1 需求、术语/调研、设计及 architecture/api/migrations/risk 归并为固定 SOP 实际读取的具体正文，消除模板和旧 subagent 口径，未改宪法/配置/审批/账本或应用代码。需求/设计仍待负责人复核；首个真实编码任务候选为 docs/tasks/B1-S1-B-execution.md。当前存在这些未提交文档变更；待具体授权后由 OpenCode 登记真实决定和审阅实施，不重复申请“是否进入阶段”。

## 最新实验进展（以具体切片授权为准）
B1 初版计划已由 OpenCode 起草在用户 Plan 目录，本助手按文档协作范围归档至 docs/plans/B1-team-initialization.md。评审意见见 docs/plans/B1-plan-review.md：方向接受，状态机、去重/未知创建结果、项目入口、单一契约和干净安装等需集中修订；尚未批准应用实施或本地 Git 写入。技术栈/模式命名等建议已列明，不把执行者能处理的普通准备事项全部交给用户。
B0-B.1 的 GUI 查询语义、项目/服务范围、一次真实失败及禁用恢复已有实现和用户见证；bundle 摘要与本地文件一致。B0 现在接受限定功能结论并冻结，见 B0-acceptance.md。依赖锁根声明尚未同步、干净安装未验证，带入正式 B1 环境接入，不再扩展实验探针。当前进入 B1 计划准备，尚未授权整个框架实施；旧的“等待 B0-B.1 收口”是历史状态。
B0-A 已由用户转交 OpenCode 在独立 MAEF-lab 实施，三个独立角色 Session/短消息与用户见证的双入口对账具备证据；见 B0-A-review.md。B0-B GUI 探针已由 OpenCode 在该 lab 实现构建，用户批准了全局插件注册并确认面板/刷新可见。GUI 可扩展性已具实证；当前仅观察 Session 元数据，不代表 MAEF 团队运行状态或调度治理完成。项目/服务范围限制、错误/清理负例与交付记录仍需 B0-B.1 收口，详见 B0-B-review.md。

此前关于 OpenCode 未安装、Desktop 未运行或 GUI 未加载的说明均为当时快照，不再代表当前实验进展。正式 MAEF 应用仍未实现；lab 的特定验证授权不自动扩大为整个框架、Git 写入或发布授权。本助手持续只负责文档、规约和证据评估，不参与 Coding。

## 当前推进入口与职责（最新）
以 EXECUTION_SOP.md 为当前启动执行入口。用户负责环境/授权/验收；本助手负责需求、规约、实施说明与证据评估，不参与任何 Coding；OpenCode 承担全部应用、插件、测试和脚本实现。

当前主线明确采用三个独立角色执行实例/Session，由 MAEF 管理；原生 subagent 配置退出主线，仅留作历史比较。简单模式使用普通 Agent；团队模式由 Orchestrator 组织 Builder（Designer+Developer）及 Guardian（测试+核心安全）。GUI 首选、Terminal 兜底，共用独立 MAEF 核心。先扩展官方安装版，不先 checkout 或修改 OpenCode 本体。下文及 team-bootstrap.md 中仍存在的原生 subagent 起步描述均为旧候选，不能据其实施。

本轮只形成 SOP 文档，不安装软件、不连接模型、不生成实现代码或自动变更 Git。因骨架尚不存在，最初引导工作需由用户直接启动 OpenCode 执行者，人工介入必须记录；骨架验收后切到 MAEF 自主组织自身建设。根目录 SHA256SUMS.txt 是此前静态快照，随本轮文档调整已不再代表当前全目录清单；后续执行者需在归档时重建，不能沿用为新结果证明。

## 最新启动路线
架构状态澄清：三角色及 Orchestrator 自主组织是已明确的目标；使用 OpenCode primary/subagent 作为承载只是候选，不是原始设计既定结论。原始 Core→Adapter→角色 Session 的执行/治理所有权保持不变。不得仅凭原生委派演示宣称已验证 MAEF 框架，或据候选配置直接开始实现。
根据用户最新方向，第一步建立最小 MAEF Bootstrap：OpenCode 的 Orchestrator 主角色组织 Builder（Designer+Developer）和 Guardian（测试+核心安全）；我们验证 Orchestrator。详见 team-bootstrap.md。本路线取代此前“单 Agent/假 Runtime 作为产品首里程碑、人逐项传递任务”的建议。受控的多 Agent 团队从起步参与建设，外部验证与硬权限限制继续保留；未验证程序不成为唯一的验收与授权依据。

当前提供的是方案与未激活只读规划配置，仍未安装/启动 OpenCode 或运行模型。应用编码、Git 写入、发布和生产访问未在本轮执行。旧启动包及来源记录保留历史状态；发生路线冲突时以本节和 team-bootstrap.md 为准。现有 Manifest schema 中 single_agent 等旧提案字段应在 B1 契约审查时修订，不能据此把三角色团队实例标为已初始化。

## 当前有效授权
用户已授权把必备启动文件迁入 `F:/projects/MAEF`，并在这里准备下一步清单、需求、规约和宪法。此次使用复制，原始目录与 ZIP 保留不变。此授权取代旧包中“不得写入 F:/projects/MAEF”的迁移限制，仅放开本项目准备材料写入；不放开应用实现、Git 初始化/提交/推送、部署、发布或生产访问。

## 如何读材料
1. `team-bootstrap.md`：当前三角色团队启动与最小框架方案；`next-steps.md` 保留先前评估记录。
2. `constitution.md`：建设底线与变更机制草案。
3. `requirements.md`：用户结果与首个里程碑的验收草案。
4. `specification.md`：正常、失败、恢复和状态所有权草案。
5. `development-safety.md`：外部验证、分阶段试用与成熟度门槛。
6. 根目录 BUILD_SOP.md、schemas、ADR 与安全模型：上一阶段的完整设计准备材料，仍需审阅。

上述五份新文档是 Draft，不代表用户已经批准全部产品取舍；既有明确禁止项持续有效。不以生成文档或 JSON Schema 通过替代正确性、安全隔离或人工验收。

## 基线与仍缺少的条件
- 迁入启动包 61 个文件，迁入时逐文件 SHA256 一致；之后本项目入口和准备材料已按新授权调整。原包 SHA 清单保留在 source-review/original-kit-SHA256SUMS.txt。
- source-lock.json 记录 2026-11-15 上一次只读调查，保留其历史观察；不把“本地空目录”视为当前状态。
- `.sop/tasks.json` 是 Phase 0–1 的待执行 seed；没有 `.sop/runtime`、project/state，因此尚非初始化的 SOP 项目，不可声称 guard、verify、L4 通过。
- 未创建本地 Git 基线，未执行应用代码或 SDK 兼容测试。上一阶段 PATH 未找到 OpenCode；下次环境核验需重新确认。
- 两份上传文本未取得；已比较来源仓库主线/分支。需要取得文件或由负责人明确确认以固定仓库来源替代。
- 当前只读 OpenCode profile 不允许写文件/跑 shell；正式编码前需另行配置有边界的 Builder，并验证有效权限。

## 执行边界
先核验环境并验证 B0 团队规划，再明确授权 B1 受控执行骨架、B2 真实建设故事。Orchestrator 自主组织已授权范围内的分工，关键决定/最终验收由我们掌握；框架不能自批例外或成为唯一的正确性判断依据。
