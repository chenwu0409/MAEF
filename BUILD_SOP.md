# MAEF Build SOP 0.2.0 — 实施准备基线

> 启动顺序修订：按用户最新方向，先建立最小 MAEF Bootstrap，Orchestrator 主角色自主组织 Builder（Designer+Developer）和 Guardian（测试+核心安全）；详见 docs/team-bootstrap.md。本文旧版“当前建设单 Agent、假 Runtime 先行”的产品顺序已被替代。单写者、固定来源、受控 SOP 状态、外部验证和人工审批底线不变。原生角色配置不等于 MAEF 执行门禁已实现；当前仅准备未激活只读规划候选。

> 本地迁入说明（2026-11-15）：用户已授权把准备文件迁入 `F:/projects/MAEF` 并继续起草需求/规约/宪法。该授权取代本文旧版“不写入此目标目录”的准备材料限制；应用编码、Git 写入、部署、发布和生产访问仍未获授权。先读 docs/PROJECT_STATUS.md。当前建设工作继续单 Agent；新增设计草案不代表已接受的架构决定。

日期：2026-11-15。状态：Proposed；来源锁见 docs/source-lock.json。此包完善对话中的 0.1.0 草案，供后续 OpenCode 按 Phase 0–1 启动；不是已实现框架或已通过 SOP L4 的项目。

## 1. 权威与约束
用户边界优先。Vibe SOP 主线锁定 0.3.7/f70a8d66c0faa4f02762f6e6d4f734957f16aa45；分支 0.3.4 为比较材料，未合并。本地桌面 0.3.3 不作为执行基线。保留原 SOP 和仓库；当前只在独立准备目录产出，不初始化/修改/提交任何仓库。部署、发布、Git push、生产访问均禁止。未来架构/安全例外和发布动作必须人工批准，Agent 不能代签。

## 2. 术语与阶段
Vibe 的 S/M/L 是项目裁剪档位；L 档仍是单 Agent/单工作区，不代表多 Agent 支持。risk=high 与复杂度分开。

| Vibe 阶段 | 含义 | 准备包对应 |
|---|---|---|
| L0 | 建立边界/宪法 | Phase 0 权限、来源、环境、初始化预案 |
| L1 | 澄清需求/原型 | Phase 0–1 故事/AC 与失败场景 |
| L2 | 技术设计 | Phase 1 协议、ADR、Threat Model |
| L3 | 准备实现 | Phase 1 交接与后续实施计划 |
| L4 | 编码、验证交付 | 后续获授权实施；当前不进入应用编码 |

Phase 是 MAEF 产品建设里程碑，不是 SOP 状态。不得把 Phase 1 等同于 L1，也不为每个 JSON 文件/端点建独立故事。七份 schema 是同一协议故事的 checklist。每个故事必须有可观察结果、AC、实现落点、tests、evidence 和 verification。

## 3. 架构约束与提案
沿用用户架构意图：Framework / Project Instance / Runtime 三层；Core 与 Coding Agent 解耦；OpenCode 是首选适配器；Console 可选，先监控后控制；Orchestrator/Builder/Guardian 三逻辑角色；目标并发默认 2、硬上限 3。这些是 MAEF 设计要求，不是原 SOP 或 OpenCode 的自动能力。当前建设本身单 Agent，直到调度、文件所有权、隔离及账本串行写入已实现并验收，才允许后续受控并发。禁止并行 Agent 直接改同一账本。

`.sop/tasks.json` 是工程状态唯一权威；plan 是解释。MAEF Agent Run 只表达执行状态，运行成功不等于 SOP task done。工作区路径、项目 ID、任务 ID、角色和 Session 必须绑定；恢复前逐项验证。路径隔离须有 OS/容器与网络控制，Session 和 worktree 本身不构成安全边界。

技术栈 TypeScript、Node LTS、pnpm、Fastify、SQLite WAL、Ajv、Vitest 仅是待评审候选；本阶段不安装或锁定为既成决定。正式版本在 Phase 0 核验并写 ADR-0002。GUI SDK 当前官方存在但 Experimental，留到后续，不成为 Core 依赖。

## 4. OpenCode 能力边界
已核实的官方 V2 文档：网络使用 @opencode/client；@opencode/sdk 是嵌入式内存宿主；/api/... HttpApi 与 GUI Plugin 为 Experimental；实时事件不提供自动重连/通用持久重放。详见 docs/opencode-capabilities.md。官方最新列出 2.3.0 不等于本机已安装，也不等于文档与某二进制完全兼容。

MAEF 的 Run、Handoff、审批记录、持久事件、去重、重试、SOP 状态推进和并发限制均为自行建设的协议。不可将 getRunStatus/requestApproval 等 MAEF 方法当作官方 API。所有 Native 调用必须按锁定 OpenAPI 和客户端声明逐一映射并通过合成工作区测试；缺失能力返回 CAPABILITY_UNAVAILABLE。

## 5. Phase 0：可复核的执行前置
顺序执行 P0-001→P0-002→P0-003。只读记录来源/版本/差异和工具环境；运行离线兼容检查；在后续隔离测试环境核对认证、Session 绑定、权限拒绝、事件断线和中断。当前没有本机 OpenCode 运行证据，所有集成项 NOT_RUN。网络不可达或工具缺失归为 ENV，不写成代码失败或通过。

原版/分支上传文本不可取回时，记录具体缺口；仓库 main/branch 是替代核对来源，不声称是同一附件。Phase 0 来源核对不得静默跳过此项。初始化命令只作为预案，先验证冲突；SOP init 遇到 AGENTS/.sop 拒绝覆盖。授权写入新项目后先 init，再审阅合并准备包，不反向先复制 `.sop` 再运行 init。

退出：来源锁有证据，运行版本/配置/API 快照可追溯，必要兼容性测试有结果，未验证项有负责人，初始化方案可审阅；未满足则保留 blocked，不进入依赖它的集成实现。

## 6. Phase 1：架构与协议准备
P1-001 统一设计七契约；P1-002 九份 ADR；P1-003 Threat Model；P1-004 独立交接。schema 的 required、additionalProperties:false、错误类别、版本拒绝和正反例必须验证。运行时跨记录语义见 docs/protocols.md，不能依赖 JSON Schema 验证替代权限控制。审阅源 SOP 对全量 verify/定向门禁的局部措辞差异，采用最新 README 与验证手册 05 的风险规则：共享协议/安全变化跑全量；静态独立材料可定向；最终发布仍全量。

退出：正常/失败验收齐全；状态机、所有权、幂等和恢复策略无歧义；Threat→控制→测试可追踪；架构/安全重要决定由人审阅；运行/GUI 未测不得标实测通过；交接列明 Phase 2 文件范围、依赖与风险。停止于 Phase 2 授权门。

## 7. 故事验证与状态同步
本包 validate-kit 只验证材料结构和契约，不等于 SOP guard/check。初始化之后使用锁定 runtime：新故事运行 guard（可 guard --task）；阶段/范围变更运行 check；按影响跑测试。涉及接口/安全/权限等跑全量 verify，独立静态材料可 verify --gate；保存真实日志、run ID、指纹、数量、跳过项与 cleanup。

故事完成时同步 tasks、plan/development/validation/risk；audit→sync→当前阶段 check。在未来获得仓库写入授权后，才审阅差异、建立含故事 ID 的本地提交并 checkpoint --task。内部 checklist 不重复生命周期。当前准备阶段不执行 Git 写入，因此不伪造 checkpoint。done 需实现、测试、真实证据和 passed 同时成立；待人工或平台验证保持 in_progress/blocked。

最终实施交付另需新鲜全量 verify、required 真实平台/环境、attest（适用时）、L4 audit/sync、治理提交与当前 HEAD checkpoint、最终 check --stage L4、handover 和人工验收。发布门禁通过仍不授权实际发布。当前准备包 ZIP 只是可恢复材料快照，不是 SOP 发布通过证据。

## 8. 后续路线（未授权）
Phase 2 Core 最小纵向切片；Phase 3 OpenCode Adapter；Phase 4 受控调度/交接；Phase 5 只读 Console；后续独立安全/可靠性验证再考虑控制和发布治理。各阶段先 AC、威胁与失败测试，再应用代码。部署、云端公开暴露、生产数据和发布保持关闭，直到另有明确的人类授权。
