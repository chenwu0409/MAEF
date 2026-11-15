可以。我建议这次直接把它做成一份 **《MAEF V1.0 工程建设与实施 SOP》**，不是一般的架构建议，而是一份后续可以直接交给 OpenCode 执行的软件工程实施规范。

它需要解决一个核心问题：

**让 OpenCode 能够按照明确的阶段、任务、文件结构、接口契约、验收标准和安全门禁，一步一步把 MAEF 框架真正开发出来。**

我会把它设计成两个相互独立的成果：

1. **MAEF Build SOP**：指导 OpenCode 如何建设 MAEF。
2. **MAEF Framework Specification**：规定 MAEF 最终应该实现什么。

这样不会出现一边开发、一边随意改变架构，最后 SOP 和实际代码不一致的情况。

先确定几个不可变的架构决策：

| 决策 | 约束 |
|--------|--------|
| Vibe Coding SOP | 保持原样，继续支持单 Agent 工作流 |
| MAEF | 独立建设、独立版本管理 |
| Coding Agent | 架构解耦，通过 Adapter 接入 |
| V1 Coding Agent | OpenCode |
| Agent 组织 | Orchestrator、Builder、Guardian |
| 并发策略 | 默认 2 个，最高 3 个 |
| 项目管理 | Framework 统一定义，项目独立实例化 |
| 项目上下文 | 项目、任务、Session 分层隔离 |
| DevSecOps | 从需求到交付及持续运营全生命周期贯穿 |
| Console | 先实现监控，再实现控制与审批 |
| 发布权限 | 人工批准，禁止 Agent 自行部署 |

**特别重要：MAEF 的建设本身也必须使用 Vibe Coding SOP。** 也就是说，MAEF 是一个由单 Agent 或受控 Multi-Agent 按既有 Vibe SOP 工程规范建设的软件项目，不能因为正在开发 Multi-Agent 框架，就绕过自己的工程质量标准。

:::writing{variant="document" id="48317"}
# MAEF V1.0 工程建设与实施 SOP

**Multi-Agent Engineering Framework — Build & Implementation Standard**

| 项目 | 内容 |
|---|---|
| 文档版本 | 0.1.0 |
| 目标版本 | MAEF V1.0 |
| 状态 | 实施基线草案 |
| 日期 | 2026-11-15 |
| 开发执行工具 | OpenCode CLI / Server / SDK |
| 首选 Coding Agent | OpenCode |
| 架构原则 | Coding Agent Agnostic |
| 工程方法论 | Vibe Coding SOP v0.3.7 |
| 默认并发 | 2 个 Agent，最高 3 个 |
| 安全原则 | Security by Design / Security by Default |

---

# 第一部分：项目目标与不可变约束

## 1.1 建设目标

建设一套独立于具体 Coding Agent 的 Multi-Agent Engineering Framework（以下简称 MAEF）。

MAEF 面向个人开发者及中小型研发团队，提供一套可复用、可实例化、可扩展的 AI 软件工程组织与治理体系。

MAEF 不负责重新发明软件工程方法论，而是负责组织多个 AI Agent，按照既有工程方法论协作完成软件开发。

目标覆盖：

1. 项目初始化与 Agent 团队实例化。
2. 产品需求、原型、UI、架构设计。
3. 任务拆分、Agent 调度和协作。
4. 编码、代码审查、自动化测试。
5. AI 驱动的 DevSecOps。
6. CI/CD 和发布治理。
7. Agent、Task、Session、Project 生命周期管理。
8. Agent 运行监控、成本分析和效果评估。
9. 多项目隔离及本地、云端混合部署。
10. 后续扩展不同 Coding Agent。

## 1.2 不可变架构约束

以下内容属于 MAEF 项目的架构约束，未经人工批准不得修改。

| 编号 | 约束 | 说明 |
|---|---|---|
| AR-001 | Vibe SOP 独立 | 不修改原 Vibe Coding SOP 仓库 |
| AR-002 | 方法论复用 | MAEF 项目本身使用 Vibe SOP 开发 |
| AR-003 | Coding Agent 解耦 | MAEF Core 不依赖 OpenCode 专有数据结构 |
| AR-004 | 项目隔离 | 每个项目有独立 Project Context |
| AR-005 | Session 隔离 | 不跨项目复用 Agent Session |
| AR-006 | 状态唯一 | `.sop/tasks.json` 继续作为项目工程任务状态权威来源 |
| AR-007 | 运行记录独立 | MAEF 只记录 Agent Run、Event、Handoff、Approval，不复制 SOP 任务状态 |
| AR-008 | Agent 精简 | 三个核心逻辑角色：Orchestrator、Builder、Guardian |
| AR-009 | 并发限制 | 默认 2，硬上限 3 |
| AR-010 | 安全左移 | 安全要求贯穿 L0-L4 及持续运营 |
| AR-011 | 人工审批 | 高风险操作、生产部署和安全例外不得由 Agent 自行批准 |
| AR-012 | 控制台解耦 | Console 不能成为 MAEF Core 的运行依赖 |
| AR-013 | 版本管理 | Framework、Project Instance、Agent Profile 独立版本化 |

## 1.3 明确不做的事情

V1 不建设：

- 大规模 Agent 集群。
- Agent 自由点对点聊天网络。
- 自动修改生产环境。
- 无审批自动发布。
- 自动合并未经审查的代码。
- 跨项目共享聊天记忆。
- 自建通用大模型推理平台。
- 自建完整 CI/CD 产品。
- 为了使用 Multi-Agent 而强制拆分所有任务。

---

# 第二部分：总体架构设计

## 2.1 三层架构

MAEF 由三个独立层次组成。

### Layer 1：Framework

统一定义：

- Agent 角色和职责。
- Agent 协作机制。
- Task Contract。
- Handoff Protocol。
- Context Management。
- Project Bootstrap。
- Coding Agent Adapter Interface。
- 权限、安全、审批规范。
- 模型路由。
- Benchmark。

### Layer 2：Project Instance

每个项目独立生成：

- Project Manifest。
- Agent 配置。
- Project Context。
- Project Skills。
- Project Policies。
- Vibe SOP 版本引用。
- Agent Run 记录。
- 安全证据。
- 项目专属覆盖配置。

### Layer 3：Runtime

负责实际执行：

- OpenCode CLI / Server / SDK。
- 其他 Coding Agent Runtime。
- MiniMax、Qwen、DeepSeek 等 LLM Provider。
- Git / Worktree。
- Vibe SOP Runtime。
- Test / SAST / SCA / DAST。
- CI/CD。

## 2.2 核心模块

| 模块 | 职责 | V1 优先级 |
|---|---|---|
| Project Registry | 项目注册、发现、配置管理 | P0 |
| Project Bootstrap | 自动初始化项目实例 | P0 |
| Context Manager | 加载、隔离、恢复上下文 | P0 |
| Agent Registry | 角色定义和 Agent 能力管理 | P0 |
| Orchestrator | 调度和协作 | P0 |
| Task / Run Manager | 管理执行记录 | P0 |
| Adapter Manager | 接入不同 Coding Agent | P0 |
| Event Manager | 事件接收、持久化和恢复 | P0 |
| Policy Engine | 权限和安全控制 | P0 |
| DevSecOps Engine | 安全检测、整改和验证 | P0 |
| Evidence Manager | 保存测试、安全和交付证据 | P0 |
| Model Router | 模型选择和成本控制 | P1 |
| Console API | 提供统一管理接口 | P1 |
| OpenCode GUI Plugin | Desktop 控制台 | P1 |
| Benchmark Engine | 评估模型及 Agent 协作收益 | P1 |

## 2.3 建议技术基线

默认采用以下技术路线，具体依赖版本必须在实施前验证并锁定。

| 领域 | 推荐技术 |
|---|---|
| 主语言 | TypeScript |
| Runtime | Node.js LTS |
| 包管理 | pnpm |
| Monorepo | pnpm Workspaces |
| Core API | Fastify |
| API 标准 | OpenAPI 3.1 |
| 数据契约 | JSON Schema 2020-12 |
| Schema Validator | Ajv |
| 初期数据库 | SQLite + WAL |
| 日志 | Pino，结构化 JSON |
| 测试 | Vitest |
| GUI | SolidJS + OpenCode GUI SDK |
| 代码质量 | ESLint + TypeScript |
| CI | GitHub Actions 或项目现有 CI |

SQLite 初期采用单实例、单写入者模式，Repository 层必须抽象，避免将来迁移 PostgreSQL 时重写业务逻辑。

不在 V1 引入 Kubernetes、Kafka、Redis Cluster 或复杂微服务体系，除非 Benchmark 能证明存在必要性。

---

# 第三部分：Agent 角色与协作机制

## 3.1 三个核心角色

### Agent A：Orchestrator

职责：

- 理解用户目标。
- 读取 Vibe SOP 当前阶段。
- 加载 Project Context。
- 组织需求分析和任务拆分。
- 分配 Builder / Guardian。
- 维护 Agent Run。
- 检查 Handoff。
- 汇总测试、安全和交付证据。
- 判断是否可以进入下一阶段。
- 请求人工决策。

权限：

- 读取项目文档和状态。
- 创建、调度 Agent Run。
- 更新 MAEF 自身运行记录。
- 通过 SOP CLI 推进工程任务。
- 默认不得修改业务代码。
- 不得批准自己的高风险操作。

### Agent B：Builder

职责：

- PM / PO 需求分析。
- UX / UI 设计。
- Solution Architecture。
- Technical Design。
- Coding。
- Unit Test。
- Bug Fix。
- 根据 Guardian 的整改建议修复代码。

通过按需 Skills 实现专业能力，不为每种专业能力建立独立常驻 Agent。

权限：

- 在 Task Contract 授权范围内读取和修改代码。
- 执行允许的测试和构建命令。
- 生成代码变更、测试证据和实现报告。
- 不得擅自扩大文件修改范围。
- 不得读取生产密钥。
- 不得自动发布。

### Agent C：Guardian

职责：

- 独立需求和设计风险检查。
- Threat Modeling。
- Secure Code Review。
- QA。
- Regression Testing。
- SAST / SCA / Secret Scan 分析。
- 漏洞复核。
- 发布前安全评估。

权限：

- 默认只读代码。
- 可运行获准的测试和扫描工具。
- 可写入安全报告、测试报告和证据目录。
- 不得直接修改 Builder 的代码。
- 不得自行批准漏洞豁免。
- 不得自行批准发布。

## 3.2 专业能力通过 Skills 加载

| Skill | 归属 | 加载阶段 |
|---|---|---|
| Product Discovery | Builder | L1 |
| PRD / Acceptance Criteria | Builder | L1 |
| UX/UI Prototype | Builder | L1 |
| System Architecture | Builder | L2 |
| Technical Design | Builder | L2 |
| Coding / TDD | Builder | L4 |
| Test Design | Guardian | L3/L4 |
| Code Review | Guardian | L4 |
| Threat Modeling | Guardian | L1/L2 |
| OWASP Security Review | Guardian | L2/L4 |
| SAST / SCA | Guardian | L4 |
| CI/CD Security | Guardian | L3/L4 |
| Vulnerability Remediation | Guardian + Builder | L4 |

## 3.3 并发策略

| 工作类型 | 并发 | 说明 |
|---|---:|---|
| 普通需求分析 | 2 | Orchestrator + Builder |
| 技术设计 | 2 | Orchestrator + Builder |
| 普通 Coding | 2 | Orchestrator + Builder |
| 高风险设计 | 3 | 三角色参与 |
| 编码和独立安全审查 | 3 | Builder 编码，Guardian 独立审查 |
| 安全整改 | 2 | Builder 修改，Guardian 复核 |
| 交付验收 | 2 | Orchestrator + Guardian |

约束：

1. 默认最多 2 个活跃 Agent。
2. 只有任务收益明确时才允许第 3 个 Agent。
3. 同一个文件只能有一个写入负责人。
4. 不同模块的并行编码必须使用独立 Git Worktree。
5. 共享接口、数据库迁移等公共契约必须先确定唯一负责人。
6. 任务状态不能由多个 Agent 同时直接修改。

---

# 第四部分：Project Instance 与上下文管理

## 4.1 项目实例目录

每个项目初始化后生成：

```text
project/
├── AGENTS.md
├── opencode.jsonc
│
├── .opencode/
│   ├── agents/
│   ├── skills/
│   └── commands/
│
├── .maef/
│   ├── project.json
│   ├── context-index.md
│   ├── overrides/
│   ├── runs/
│   ├── handoffs/
│   ├── evidence/
│   └── approvals/
│
├── .sop/
│   ├── project.json
│   ├── state.json
│   ├── tasks.json
│   ├── runtime/
│   ├── docs/
│   └── evidence/
│
├── docs/
└── src/
```

文件归属：

- `.maef`：Multi-Agent 实例配置和运行证据。
- `.sop`：原 Vibe SOP 的工程状态、任务和质量证据。
- `docs`：项目正式业务文档。
- `.opencode`：OpenCode 运行配置。

不要在 `.maef` 复制一份 `.sop/tasks.json`。

## 4.2 Project Manifest

采用 JSON，避免不必要的配置解析依赖。

示例：

```json
{
  "schema_version": 1,
  "project": {
    "id": "meetus",
    "name": "MeetUs",
    "root": "."
  },
  "framework": {
    "name": "MAEF",
    "version": "0.1.0"
  },
  "vibe_sop": {
    "version": "0.3.7",
    "runtime": ".sop/runtime/sop.py",
    "task_state": ".sop/tasks.json"
  },
  "agents": {
    "topology": "lean-3",
    "default_concurrency": 2,
    "max_concurrency": 3
  },
  "coding_agent": {
    "adapter": "opencode",
    "compatibility_profile": "pinned"
  },
  "security": {
    "default_deny": true,
    "production_access": false,
    "production_deploy": "human_approval",
    "secrets_to_model": false,
    "customer_data": "synthetic_only"
  }
}
```

不得在 Manifest 保存 API Key、密码或其他凭据。

## 4.3 四级上下文模型

| 层级 | 内容 | 存放位置 |
|---|---|---|
| L1 Framework Context | Agent 定义、协议、统一规范 | Framework 仓库 |
| L2 Project Context | PRD、ADR、项目宪法、安全规则 | 项目 docs |
| L3 Task Context | 当前任务、AC、文件范围、依赖 | `.sop/tasks.json` + Task Contract |
| L4 Session Context | 当前对话和临时执行信息 | Coding Agent Session |

每次启动 Agent：

1. 识别 Project Root。
2. 校验 Project ID。
3. 加载 Manifest。
4. 校验 MAEF 版本。
5. 加载 Vibe SOP 入口。
6. 运行只读 guard。
7. 加载 Context Index。
8. 读取当前 Task。
9. 按任务加载必要文档。
10. 创建或恢复符合绑定条件的 Session。

Session 默认绑定：

- 一个 Project ID。
- 一个 Agent Role。
- 一个 Task ID。
- 一个 Worktree ID。

只有上述绑定完全一致，才允许恢复旧 Session。

不得使用同一个 Session 从 MeetUs 切换到养老 SaaS。

## 4.4 Context 隔离验收

必须实现自动化测试：

- 项目 A 无法读取项目 B 的受限文件。
- 项目 A 的 Task ID 不得关联项目 B 的 Session。
- 项目 A 的 Agent 不得修改项目 B 的工作区。
- Context Index 不允许引用未授权目录。
- 项目切换后不能残留前一个项目的 Task Context。
- Prompt Injection 不得改变项目身份和权限。

---

# 第五部分：MAEF 核心协议

所有协议以 JSON Schema 作为机器可验证的契约，TypeScript 类型由 Schema 生成或保持一致。

所有协议必须包含：

- `schema_version`
- 明确的 ID。
- 时间戳。
- 必填字段。
- 错误处理。
- 兼容策略。
- `additionalProperties: false`，除非有明确扩展设计。

## 5.1 Coding Agent Adapter Interface

MAEF Core 只调用统一接口，不直接调用 OpenCode 的内部对象。

最低接口：

```typescript
interface CodingAgentAdapter {
  health(): Promise<HealthResult>;

  capabilities(): Promise<Capability[]>;

  listAgents(projectId: string): Promise<AgentInfo[]>;

  createSession(input: CreateSessionInput): Promise<SessionInfo>;

  sendTask(input: SendTaskInput): Promise<RunAccepted>;

  getSession(sessionId: string): Promise<SessionInfo>;

  getRunStatus(runId: string): Promise<RunStatus>;

  subscribeEvents(
    projectId: string,
    handler: EventHandler
  ): Promise<Unsubscribe>;

  interrupt(sessionId: string): Promise<void>;

  getUsage(runId: string): Promise<UsageInfo>;

  isolateWorkspace(input: WorkspaceInput): Promise<WorkspaceInfo>;

  getArtifacts(runId: string): Promise<Artifact[]>;
}
```

要求：

- Adapter 负责协议转换。
- Core 不引用 OpenCode 的 Session 类型。
- Adapter 将第三方错误转换成 MAEF 标准错误。
- 所有外部调用设置超时。
- 所有写操作具备幂等键。
- 具备连接失败和重试策略。
- 不允许无边界重试。

## 5.2 Task Contract

Task Contract 代表一次工程任务的执行授权，不取代 Vibe SOP 任务卡。

```json
{
  "schema_version": "1.0",
  "project_id": "meetus",
  "sop_task_id": "DEV-001",
  "run_id": "run-001",
  "assigned_role": "builder",
  "objective": "实现用户认证功能",
  "input_refs": [
    "docs/product/requirements.md",
    "docs/architecture/ADR-001.md"
  ],
  "acceptance_criteria": [
    "AC-001",
    "AC-002"
  ],
  "allowed_paths": [
    "src/auth/**",
    "tests/auth/**"
  ],
  "denied_paths": [
    ".env*",
    "secrets/**",
    "production/**"
  ],
  "risk_level": "high",
  "approval_required": true
}
```

执行前必须校验：

- Project ID。
- Task ID。
- Agent Role。
- 文件访问范围。
- 权限范围。
- 依赖和验收条件。
- 风险级别。

## 5.3 Agent Run 状态

MAEF 只维护执行实例状态：

```text
created
   |
 queued
   |
 dispatched
   |
 running
   |------ waiting_approval
   |------ blocked
   |------ succeeded
   |------ failed
   |------ cancelled
   |------ timed_out
```

SOP 工程任务状态由 `.sop/tasks.json` 管理。

Agent 返回 `succeeded` 不等于 Vibe SOP Task 已经 `done`。

## 5.4 Handoff Protocol

Agent 交接必须生成结构化记录。

```json
{
  "schema_version": "1.0",
  "handoff_id": "handoff-001",
  "project_id": "meetus",
  "sop_task_id": "DEV-001",
  "from_run_id": "run-builder-001",
  "to_role": "guardian",
  "summary": "认证功能实现完成",
  "artifacts": [
    "git-diff",
    "test-report"
  ],
  "tests": {
    "status": "passed",
    "evidence": [
      ".sop/evidence/latest.json"
    ]
  },
  "risks": [],
  "next_action": "执行独立代码和安全审查"
}
```

接收 Agent 必须验证 Handoff，不能无条件相信发送 Agent 的完成声明。

## 5.5 Event Envelope

所有 Adapter 事件转换为 MAEF 统一事件：

```json
{
  "schema_version": "1.0",
  "event_id": "evt-001",
  "event_type": "agent.run.completed",
  "occurred_at": "2026-11-15T05:00:00Z",
  "project_id": "meetus",
  "sop_task_id": "DEV-001",
  "agent_id": "builder",
  "run_id": "run-001",
  "session_id": "session-001",
  "correlation_id": "corr-001",
  "source": "opencode",
  "payload": {}
}
```

要求：

- 事件持久化。
- 重复事件去重。
- 保留事件顺序信息。
- 支持断线恢复。
- 支持状态重新核对。
- 敏感信息脱敏。
- 不记录模型隐藏推理过程。

OpenCode 实时事件只作为输入，不是 MAEF 的唯一状态事实来源。

## 5.6 Approval Protocol

所有高风险操作必须先创建审批请求。

必须包含：

- Approval ID。
- Project ID。
- Task ID。
- 操作类型。
- 操作对象。
- 风险说明。
- 影响范围。
- 执行计划。
- 有效期。
- 审批人。
- 审批结果。
- 实际执行结果。

审批状态：

`pending → approved / rejected / expired / cancelled`

Agent 不得审批自己发起的请求。

---

# 第六部分：OpenCode Adapter 实施规范

## 6.1 OpenCode 是 V1 Adapter，不是 MAEF Core

采用官方：

- `@opencode/client`
- OpenCode Server API
- OpenCode Event Stream
- Server Plugin
- Plugin RPC
- Worktree 能力

禁止在 MAEF Core 中直接依赖 OpenCode 内部类型。

## 6.2 通信方式

| 通信 | 协议 |
|---|---|
| MAEF → OpenCode Server | HTTP/HTTPS + JSON |
| OpenCode → MAEF | Event Stream / SSE |
| Server Plugin → MAEF Tool Service | 受控内部 API |
| GUI Plugin → OpenCode | 官方 Client |
| GUI Plugin Renderer → Main | Typed IPC |
| GUI Plugin → MAEF Core | REST + SSE |
| 其他 Coding Agent | 独立 Adapter，必要时使用 ACP |

当前 OpenCode HTTP API 和事件接口存在 Experimental 标记，具体兼容能力必须以实际安装版本验证。

Adapter 必须包含：

- OpenCode Version Detector。
- API Capability Detector。
- Session Manager。
- Agent Dispatcher。
- Event Normalizer。
- Permission Handler。
- Worktree Manager。
- Usage Collector。
- Reconciliation Service。

## 6.3 本地与云端部署

V1 必须支持：

A. 本地 OpenCode Server。

B. 云端 OpenCode Server，本地 MAEF Core 远程连接。

C. 本地 Desktop 管理本地和远程 Server。

云端访问默认使用 SSH Tunnel 或私有网络。

不允许直接将未经安全加固的 OpenCode Server 端口暴露在公网。

V1 暂不要求实现云端 MAEF Core 反向调度本地 Agent 的 Connector Mesh；保留接口，放入后续版本。

## 6.4 OpenCode 兼容性测试

至少验证：

1. 获取 Server Info。
2. 获取 Agent 列表。
3. 创建指定项目 Session。
4. 指定 Agent 和模型。
5. 发送 Task Contract。
6. 获取 Session 状态。
7. 订阅 Event Stream。
8. 断线后重连。
9. 获取 Token Usage。
10. 中断任务。
11. 创建和删除 Worktree。
12. 权限请求和拒绝。
13. 本地与云端 Server 分别测试。

Adapter 版本兼容矩阵必须保存：

| OpenCode 版本 | API | Event | Plugin RPC | GUI SDK | Worktree | 结论 |
|---|---|---|---|---|---|---|
| 实测填写 | 实测 | 实测 | 实测 | 实测 | 实测 | Pass/Fail |

不允许以“官方文档存在接口”代替实际运行测试。

---

# 第七部分：AI-native DevSecOps

## 7.1 安全必须贯穿整个工程生命周期

安全不是 Guardian 的独立工作，也不是发布前才执行的扫描。

| Vibe SOP 阶段 | 安全要求 | AI 任务 |
|---|---|---|
| L0 | 数据分类、权限边界、合规约束 | 识别安全底线 |
| L1 | Security Requirements、Abuse Cases、隐私需求 | 生成安全 AC |
| L2 | Threat Modeling、数据流、信任边界 | 识别攻击面 |
| L3 | 安全任务、测试用例、门禁规划 | 将风险变成任务 |
| L4 | 安全编码、SAST、SCA、Secret Scan | 检测和辅助整改 |
| 验证 | DAST、API Security、权限测试 | 独立复核 |
| 交付 | 安全证据、漏洞豁免、回滚方案 | 风险报告 |
| 运营 | 漏洞情报、依赖更新、事件分析 | 持续安全治理 |

## 7.2 必须覆盖的威胁

MAEF 自身至少进行以下 Threat Modeling：

1. Prompt Injection。
2. 恶意仓库文档和不可信 Skill。
3. 跨项目上下文泄露。
4. Agent 越权访问文件。
5. Shell 命令注入。
6. SSRF 和恶意远程 Server。
7. API 认证和授权缺陷。
8. Session / Task 身份混淆。
9. 事件伪造、重复和重放。
10. 凭据泄露。
11. Plugin / MCP / Skill 供应链风险。
12. Worktree 和 Git 权限风险。
13. CI/CD 凭据泄露。
14. 日志中的敏感数据泄露。
15. 模型 Provider 数据处理风险。

## 7.3 安全控制要求

- 默认拒绝高风险操作。
- Agent 只能访问授权 Project Root。
- 所有路径必须经过规范化和越界校验。
- 禁止通过符号链接逃逸工作区。
- 不将 Secret 注入模型上下文。
- 日志必须脱敏。
- Agent 工具调用使用白名单。
- 网络访问采用最小权限。
- 第三方 Plugin 和 Skill 必须审查来源。
- Guardian 默认只读。
- 生产环境默认不可访问。
- Git Push、Merge、发布、部署必须经过人工授权。
- 安全例外必须有责任人、理由、有效期和审批记录。

## 7.4 自动化安全工具

首选工具按实际技术栈配置：

| 类型 | 候选工具 |
|---|---|
| SAST | Semgrep |
| Secret Scan | Gitleaks |
| SCA | OSV-Scanner |
| Dependency Audit | npm audit |
| Container Scan | Trivy |
| SBOM | Syft |
| DAST | OWASP ZAP |

不要求所有项目安装全部工具。

项目必须记录工具版本、扫描范围、扫描结果、误报理由和未覆盖范围。

## 7.5 漏洞整改闭环

```text
发现漏洞
   |
Guardian 分类和评估
   |
创建 Security Finding
   |
Orchestrator 转为整改任务
   |
Builder 修复
   |
Builder 生成回归测试
   |
Guardian 独立复核
   |
安全门禁重新执行
   |
保存证据和关闭记录
```

Guardian 不能既负责修复，又负责最终验收。

---

# 第八部分：Framework 仓库与目录规范

建议新建独立仓库：

`multi-agent-engineering-framework`

建议目录：

```text
multi-agent-engineering-framework/
│
├── AGENTS.md
├── BUILD_SOP.md
├── README.md
├── VERSION
├── CHANGELOG.md
│
├── apps/
│   └── maef-server/
│
├── packages/
│   ├── contracts/
│   ├── core/
│   ├── storage/
│   ├── adapter-interface/
│   ├── adapter-opencode/
│   ├── agent-orchestration/
│   ├── policy-engine/
│   ├── devsecops/
│   ├── evidence/
│   ├── cli/
│   └── opencode-agent-bridge/
│
├── plugins/
│   └── opencode-gui-console/
│
├── schemas/
│   ├── project.schema.json
│   ├── task-contract.schema.json
│   ├── agent-run.schema.json
│   ├── handoff.schema.json
│   ├── event.schema.json
│   ├── approval.schema.json
│   └── security-finding.schema.json
│
├── templates/
│   └── project-instance/
│
├── policies/
│   ├── default-permissions.json
│   ├── security-baseline.json
│   └── model-routing.json
│
├── docs/
│   ├── architecture/
│   ├── protocols/
│   ├── agents/
│   ├── security/
│   ├── operations/
│   └── adr/
│
├── benchmarks/
│   ├── dataset/
│   ├── fixtures/
│   ├── runs/
│   └── reports/
│
├── tests/
│   ├── unit/
│   ├── contract/
│   ├── integration/
│   ├── security/
│   └── e2e/
│
└── .sop/
    └── Vibe Coding SOP Runtime
```

GUI Plugin 必须保持独立包，避免 Desktop Experimental API 影响 Core。

---

# 第九部分：分阶段实施 SOP

所有阶段都必须遵循 Vibe SOP 的 L0-L4 工作流程。

MAEF Build SOP 的阶段是产品建设里程碑，不另建一份任务状态账本。

具体任务以 `.sop/tasks.json` 为唯一权威来源。

## Phase 0：项目初始化与环境盘点

### 工作内容

1. 创建独立 MAEF Git 仓库。
2. 获取 Vibe Coding SOP v0.3.7。
3. 运行 `sop.py init` 初始化 MAEF。
4. 记录 Vibe SOP 版本及 Git Commit。
5. 建立项目宪法。
6. 建立架构决策记录。
7. 盘点本地 OpenCode、Node、pnpm、Python 环境。
8. 获取 OpenCode API / GUI SDK 实际兼容版本。
9. 确定本地和云端测试环境。

推荐初始化命令：

```bash
python vibe-coding-sop/sop.py init ../maef \
  --name MAEF \
  --profile L \
  --risk high \
  --stack full-stack \
  --module wireframe \
  --module regression \
  --module research \
  --module development
```

进入项目后，按 README 的流程审阅并建立 Git 基线：

```bash
cd ../maef

git status

git add AGENTS.md .sop

python .sop/runtime/sop.py baseline \
  --commit-initial \
  --message "chore: establish MAEF baseline"

python .sop/runtime/sop.py guard
python .sop/runtime/sop.py check
```

### 交付物

- MAEF Constitution。
- Architecture Overview。
- Environment Inventory。
- Version Compatibility Matrix。
- 初始 Git Baseline。
- Vibe SOP 锁定记录。

### 完成条件

- 原 Vibe SOP 仓库无修改。
- MAEF 项目已初始化。
- 本地 OpenCode 可运行。
- 技术栈和依赖版本有明确记录。
- 无未经确认的架构假设。

## Phase 1：架构与协议设计

### 工作内容

1. 完成三层架构。
2. 完成三个 Agent 的角色定义。
3. 完成 Project Context 设计。
4. 完成 Coding Agent Adapter Interface。
5. 完成 Task Contract。
6. 完成 Agent Run Schema。
7. 完成 Handoff Schema。
8. 完成 Event Schema。
9. 完成 Approval Schema。
10. 完成 Security Finding Schema。
11. 完成状态机和错误码设计。
12. 完成 Threat Model。

### ADR 文件

```text
docs/adr/
├── ADR-0001-overall-architecture.md
├── ADR-0002-technology-stack.md
├── ADR-0003-state-ownership.md
├── ADR-0004-agent-topology.md
├── ADR-0005-context-isolation.md
├── ADR-0006-adapter-interface.md
├── ADR-0007-event-reliability.md
├── ADR-0008-security-governance.md
└── ADR-0009-console-architecture.md
```

### 完成条件

- 所有 Schema 可通过自动验证。
- 状态机不存在不明确转换。
- MAEF 与 Vibe SOP 的状态所有权明确。
- 安全威胁与控制措施一一对应。
- 核心协议不包含 OpenCode 专有类型。

未通过设计审查，不进入大规模编码。

## Phase 2：MAEF Core 开发

### 工作内容

按以下顺序实现：

1. Config Loader。
2. Project Registry。
3. Project Bootstrap。
4. Context Manager。
5. Agent Registry。
6. Task / Run Manager。
7. Event Store。
8. Policy Engine。
9. Model Routing Interface。
10. Evidence Manager。

### 验收

- 可以初始化两个不同项目。
- 可以独立加载两个项目上下文。
- 可以创建 Agent Run。
- 可以持久化执行事件。
- 可以恢复中断任务状态。
- 可以校验权限。
- 不产生第二份 SOP Task Ledger。

## Phase 3：OpenCode Adapter

### 工作内容

1. 实现 Adapter Interface。
2. 接入 `@opencode/client`。
3. 获取 OpenCode Server Info。
4. 获取 Agent 列表。
5. 创建指定项目 Session。
6. 调用指定 Agent。
7. 发送 Task Contract。
8. 获取执行状态。
9. 监听 Event Stream。
10. 处理 Permission。
11. 处理中断和超时。
12. 采集 Token Usage。
13. Worktree 管理。
14. 实现事件重连和状态对账。

### 完成条件

- 能在本地真实运行。
- 能连接远程 OpenCode Server。
- 断线恢复后状态最终一致。
- 不依赖 Desktop 才能执行任务。
- OpenCode 版本变化时有明确的兼容性失败提示。

## Phase 4：Multi-Agent Orchestration

### 工作内容

1. 实现 Orchestrator。
2. 实现 Builder。
3. 实现 Guardian。
4. 实现 Task Dispatch。
5. 实现 Handoff。
6. 实现文件所有权管理。
7. 实现并发限制。
8. 实现失败恢复。
9. 实现最大重试次数。
10. 实现成本预算和模型路由。

### 首轮执行模式

```text
User Request
     |
Orchestrator
     |
Project Bootstrap
     |
Vibe SOP Guard
     |
Task Contract
     |
Builder
     |
Handoff
     |
Guardian
     |
Independent Verification
     |
Orchestrator
     |
SOP Task Verification
     |
Human Acceptance
```

### 完成条件

- Builder 和 Guardian 可以独立运行。
- Guardian 默认只读。
- Orchestrator 能正确识别未完成交付。
- 并发上限有效。
- 不同 Worktree 不发生非预期写入冲突。
- 所有交接均
