# B1 最小产品切片：团队初始化（Team Initialization）

日期：2026-11-15。状态：**计划草案，待评审与显式实施授权**；未编写任何应用/插件/测试/脚本代码，未修改 Schema/任务状态/Git。

来源：`docs/B0-acceptance.md` §“下一步 B1”、`docs/EXECUTION_SOP.md` §6.2、`docs/requirements.md`（US-B1-01）、`docs/team-bootstrap.md`、`docs/constitution.md`（C-01…C-10）、`docs/protocols.md`、`docs/development-safety.md`（R1–R5）、`docs/opencode-capabilities.md`、B0-A/B 证据与评审。

## 0. 本切片的用户结果

用户在**一个新的合成目标**中，通过最小 GUI 入口或等价 CLI，选择：
- **简单模式**：获得一个普通 Agent，不创建 Orchestrator/Builder/Guardian 团队实例。
- **团队模式**：获得由 MAEF 记录与管理的三个独立 Session（Orchestrator / Builder / Guardian），具备可重复初始化、查询/恢复既有绑定、失败后保留准确状态与恢复方法。

**不在本切片内**：完整智能调度、审批产品、Dashboard 分析、预算分析、真实多任务并发（>1）、发布/部署。真实 Orchestrator→Builder→Guardian 受控工作闭环留待 **B2**。

## 1. 建设团队与产品初始化团队的区分（避免错绑）

| 维度 | 建设团队（MAEF 开发） | 产品初始化测试团队（B1 验收） |
|---|---|---|
| 用途 | 开发/测试 MAEF 本身 | 验证产品初始化流程 |
| Session 来源 | 人工启动的 OpenCode 会话（Orchestrator/Builder/Guardian），固定版本 | 由 MAEF 通过 Adapter 创建并记录的 Session |
| 数据 | MAEF 仓库与合成 fixture | 仅合成目录（如 `MAEF-lab` 或新建 `MAEF-b1-fixture`） |
| 身份 | 本助手/OpenCode 执行者身份 | 产品运行时生成的 `project_id`/`team_id`/`run_id` |
| 绑定 | 不写入产品状态库 | 必须持久化到 MAEF Core 状态 |
| 禁止 | 不把建设会话 ID 写成产品绑定；不把 B0 探针的固定 Session ID 拷入产品 | 不复用 B0 的三个 Session 作为产品初始化结果 |

**硬规则**：产品初始化不得硬编码任何 lab Session ID；所有身份必须在运行时通过 Adapter 查询并持久化；建设团队与产品团队的 Session 必须可区分（`origin=development` vs `origin=product_init`）。

## 2. 架构与职责

```
┌──────────────────────────────────────────────────────┐
│  GUI (最小面板)  │  CLI (等价命令)   │  共用 MAEF Core │
├──────────────────────────────────────────────────────┤
│  MAEF Core：项目/团队绑定、初始化状态机、幂等、恢复  │
├──────────────────────────────────────────────────────┤
│  OpenCode Adapter：原生 Session/Agent/健康检查封装    │
├──────────────────────────────────────────────────────┤
│  OpenCode v2.3.0（固定版本）共享后台服务              │
└──────────────────────────────────────────────────────┘
```

- **MAEF Core**：拥有项目/团队绑定与初始化操作状态（C-01：`.sop/tasks.json` 仍是工程任务账本，Core 不复制任务状态；Core 只管理运行时绑定/初始化状态）。
- **OpenCode Adapter**：封装原生调用（health、createSession、prompt、interrupt、get session），隐藏原生对象；缺失能力返回 `CAPABILITY_UNAVAILABLE`，版本不兼容返回 `VERSION_MISMATCH`。
- **GUI**：仅入口与展示；不成为 Core 宿主；异步刷新必须处理在途请求、项目/服务切换、过期响应、卸载清理（B0-B 评审要求）。
- **CLI**：与 GUI 共用 Core，命令语义与 GUI 操作一致，避免双重派发。

## 3. 提议的文件范围（评审用，最终路径以 B1 任务卡为准）

> 技术栈为 ADR-0002 候选（TypeScript/Node LTS/pnpm），**尚未锁定**；以下路径为建议，不创建文件。

```
packages/
  maef-core/                 # Core：绑定、状态机、幂等、恢复
    src/
      project/               # 项目注册与绑定
      team/                  # 团队实例（simple/team 模式）
      init/                  # 初始化状态机与幂等键
      recovery/              # 恢复与对账
      storage/               # 持久化抽象（SQLite 候选）
    tests/                   # 单元/契约测试（假 Adapter）
  maef-adapter-opencode/     # OpenCode Adapter
    src/
      health.ts
      session.ts             # create/get/prompt/interrupt
      agent.ts               # agent 解析与角色映射
      capability.ts          # 能力探测与版本校验
    tests/
  maef-cli/                  # CLI 入口（等价操作）
    src/
      commands/
        init.ts
        status.ts
        bind.ts
  maef-gui-probe/            # 最小 GUI 插件（复用 B0-B 结构，升级为项目范围）
    src/
      bindings.ts            # 项目/服务身份校验，非目标不查询
      gui.tsx
      refresh.ts             # 在途请求/过期响应处理
    package.json             # @opencode/plugin 精确版本
  shared/
    schemas/                 # MAEF 契约（与 docs/schemas 对齐/修订）
```

**禁止**：在 B1 中实现完整调度器、审批产品、Dashboard 分析；不修改 OpenCode 本体；不把 B0 探针的固定 Session ID 写入产品代码。

## 4. 模式与初始化行为

### 4.1 简单模式（Simple Agent）
- 不创建 Orchestrator/Builder/Guardian 团队实例。
- 记录 `mode=simple`，绑定一个普通 Agent Session（如用户当前默认 Agent）。
- 幂等：重复初始化返回既有绑定，不重复创建。

### 4.2 团队模式（Team）
- 创建/绑定三个独立 Session：`orchestrator`、`builder`、`guardian`。
- 三个 Session 必须互异；不得使用 fork/subagent；`parentID` 为空/未提供。
- 角色→Session 映射持久化；Agent 名称来自配置，不硬编码 lab ID。
- 幂等：重复初始化返回既有三元组，不重复创建；部分已存在时按“恢复”分支处理（见 4.4）。

### 4.3 重复与并发初始化
- **幂等键**：`(project_id, mode, idempotency_key)`；同 key 同内容返回原绑定；同 key 异内容 → `CONFLICT`。
- **并发**：同一项目并发初始化请求必须串行化（单写者）；第二个请求等待或返回 `IN_PROGRESS` 状态，不得创建重复 Session。
- **并发上限**：B1 阶段实际并发始终为 1（R4 前不启用 >1）。

### 4.4 部分失败
- 初始化状态机：`pending → creating_orchestrator → creating_builder → creating_guardian → bound → failed`。
- 任一步骤失败：保留已完成的 Session ID 与失败步骤；状态标记 `partial`；提供恢复入口（重试从失败步骤继续，不删除已创建 Session）。
- **禁止**：失败后自动删除已创建 Session；失败后静默重试；把未知结果当作成功。
- 未知执行结果（超时/断线）：标记 `reconciliation_required`，查询原 Session 对账，不自动重发。

### 4.5 错误目录 / 非目标项目
- GUI/CLI 必须校验项目/服务身份；非目标项目或未知身份：**默认不查询、不显示实验入口**，清空旧项目数据（B0-B 评审要求）。
- 路径校验：所有项目相对路径经 realpath 解析，拒绝 drive/UNC/absolute/traversal/symlink/junction 逃逸（protocols.md）。
- 错误目录初始化：拒绝并返回 `BINDING_MISMATCH`/`PATH_INVALID`，不调用 Runtime。

### 4.6 模式切换
- 简单↔团队切换视为**新初始化操作**，不原地改写既有绑定；保留历史绑定记录。
- 切换前校验无在途初始化；切换失败保留原模式与状态。
- 不允许在团队模式下静默降级为简单模式。

### 4.7 GUI/CLI 双入口一致性
- 两者调用同一 Core API；操作去重由 Core 的幂等键保证，不由入口各自实现。
- GUI 异步刷新处理：在途请求取消/忽略过期响应；项目/服务切换重新校验；卸载后不提交状态。
- CLI 与 GUI 对同一操作返回相同 `operation_id` 与最终状态。

## 5. 身份绑定与持久化

### 5.1 绑定对象
- `project_id`（MAEF 生成，不等于目录名或 lab ID）
- `team_id` / `mode`（simple/team）
- `role_bindings`: `{ orchestrator: session_id, builder: session_id, guardian: session_id }`（team 模式）
- `service_identity`: `{ base_url, port, version }`（来自 Adapter health，不硬编码）
- `binding_digest`：绑定记录的 SHA256，用于恢复时校验
- `created_at`、`updated_at`、`origin`（development/product_init）

### 5.2 持久化
- Core 自有状态存储（SQLite 候选，ADR-0002 待决）；不写入 `.sop/tasks.json`。
- SOP 任务账本保持独立；Core 运行状态不得被误写为 SOP task done（C-01）。
- 恢复：重新读取绑定记录，经 Adapter 校验 Session 仍存在且归属同一项目/服务；不一致则标记 `reconciliation_required`。

### 5.3 禁止硬编码
- 禁止在代码中写入任何 lab Session ID、固定端口、固定目录。
- 所有 ID/URL/路径必须运行时获取并持久化；测试夹具 ID 仅存在于测试数据，不进入产品代码。

## 6. 共用状态与操作去重的验收方法

| 场景 | 验收方法 | 期望 |
|---|---|---|
| GUI 与 CLI 同操作 | 同一合成项目，GUI 发起初始化，CLI 查询状态 | 返回相同 `operation_id`、`team_id`、状态 |
| 重复点击/命令 | GUI 连续两次初始化 | 第二次返回既有绑定，Session 数不增加 |
| 并发请求 | CLI 与 GUI 同时初始化 | 串行化，仅创建一组 Session |
| 部分失败恢复 | 模拟 Builder 创建失败（受控） | 状态 `partial`，保留 Orchestrator ID，恢复从失败步继续 |
| 断线后恢复 | 初始化中途断开，重连查询 | 状态 `reconciliation_required` 或 `partial`，不自动重发 |
| 非目标项目 | 在非目标项目窗口打开 GUI | 不查询、不显示入口、清空旧数据 |
| 错误目录 | 指向不存在/越界目录 | 拒绝，无 Session 创建 |
| 模式切换 | 团队→简单 | 保留历史绑定，新建简单绑定，原团队绑定不变 |

**证据**：每次运行记录命令、时间、退出码/HTTP 状态、Session ID 列表、绑定 digest、脱敏日志；不记录凭据。

## 7. 旧材料协调方案

### 7.1 subagent 候选配置（`opencode/team-bootstrap/opencode.json`）
- 保持**未激活**；在 B1 契约审查时决定：修订为 MAEF 管理的独立 Session 模型，或移除 native subagent 拓扑。
- 不在 B1 中激活该 JSON 作为主架构；不得用原生 subagent 偷换最终拓扑。

### 7.2 Manifest `single_agent` 字段
- `schemas/project-manifest.schema.json` 的 `execution.current_mode` 从 `const: "single_agent"` 修订为枚举：`simple_agent` / `team_orchestrator`（或等价命名），在 B1 契约审查时同步 `examples/project-manifest.json`。
- 修订必须保留 `additionalProperties: false` 与 required 字段；变更需 ADR 记录。

### 7.3 准备包任务 seed（`.sop/tasks.json`）
- 保持 seed 状态；不把 B0/B1 结果写成 `done`；B1 实现任务完成后由 SOP 受控流程推进，不由本计划自动标记。
- B1 完成后新增/更新任务卡需经用户授权，遵循 SOP guard/check。

### 7.4 B0 探针资产
- B0 探针的固定 Session ID/目录/插件仅作兼容性回归样本，不拷入产品代码。
- B0-B GUI 插件的项目范围限制经验（非目标不查询）必须继承到正式 GUI。

## 8. 本地 Git 基线与固定 SOP 接入（无覆盖）

- **当前不执行** Git 初始化/提交/推送。
- 方案（授权后）：
  1. 在**全新独立目标目录**（非 `F:/projects/MAEF`）或经用户明确确认后，在现有目录建立基线；现有目录已有准备文件，**不得** `git init` 覆盖或整包 clone 覆盖。
  2. 使用固定 SOP 源副本（VERSION=0.3.7, commit=f70a8d66…）执行 `sop.py init`，入口使用 `SOP-AGENTS.md` 避免冲突；先 init 再审阅合并准备包，**不**先复制 `.sop` 再 init。
  3. 保留生成的 `project/state/core/runtime/tests` 与阶段手册必需标题；合入任务/AC/准备文档时保留字段与原规则。
  4. 配置真实 test/build/lint/security/integration 参数数组与 release_gates，禁止空壳 `echo/exit 0`。
  5. 审阅目标目录全部变更与密钥；手工暂存；新库无 HEAD 时才可 `baseline --commit-initial`，已有干净 HEAD 用 `baseline`。
  6. 随后运行 guard/check 得到真实阻塞，按 L0→L1→L2→L3 路由完成材料。
- 当前 `.sop/tasks.json` 是 seed，不是可直接 init 的项目；现有初始化项目应对比合并，不能覆盖自己的任务/release/证据。

## 9. 依赖与干净安装验证

- **固定版本**：`@opencode/plugin` 必须使用精确版本 `2.3.0`（B0-B 评审发现 `^2.3.0` 与锁文件实际解析不一致），锁文件与 `package.json` 必须同步。
- **不得凭现有 `node_modules` 宣称可重建**：必须在干净环境（无 `node_modules`）执行安装并验证。
- **验证步骤**（授权后）：
  1. 删除 `node_modules` 与锁文件（在隔离目录）；
  2. 使用固定包管理器与版本重新安装；
  3. 运行类型检查与测试，记录失败/跳过数量；
  4. 保存安装日志、锁文件摘要、Node/pnpm 版本为证据。
- **Node/pnpm 版本**：Node v24.13.0、pnpm 9.15.9（已观测）；正式锁定需 ADR 确认。
- **OpenCode 版本**：固定 2.3.0；升级必须先跑契约与故障测试，不跟随 latest。

## 10. 故事与 AC

### Story B1-01：项目注册与模式选择
- **AC-1**：给定合成目录，用户可通过 GUI 或 CLI 选择简单/团队模式；选择后 MAEF 创建对应绑定记录。
- **AC-2**：简单模式不创建团队 Session；团队模式创建三个互异 Session。
- **AC-3**：非目标项目/错误目录被拒绝，无 Session 创建。
- **测试**：正常/非法目录/路径逃逸/非目标项目。
- **证据**：绑定记录 JSON、Session ID 列表、脱敏日志。
- **停止条件**：任何 Session 创建在拒绝路径下发生。

### Story B1-02：幂等与并发初始化
- **AC-1**：重复初始化返回既有绑定，Session 数不增加。
- **AC-2**：同 key 异内容返回 `CONFLICT`。
- **AC-3**：并发请求串行化，仅创建一组 Session。
- **测试**：重复、并发、冲突。
- **证据**：操作 ID、时间线、Session 计数。
- **停止条件**：出现重复 Session 或账本冲突。

### Story B1-03：部分失败与恢复
- **AC-1**：任一步骤失败保留已完成 Session，状态 `partial`。
- **AC-2**：恢复从失败步骤继续，不删除已创建 Session。
- **AC-3**：未知结果标记 `reconciliation_required`，不自动重发。
- **测试**：受控失败注入、断线恢复。
- **证据**：状态转换记录、恢复日志。
- **停止条件**：自动删除 Session 或静默重试。

### Story B1-04：查询、恢复与对账
- **AC-1**：查询既有绑定返回真实 Session 状态；Session 不存在标记 `reconciliation_required`。
- **AC-2**：绑定 digest 校验；篡改/过期拒绝。
- **AC-3**：GUI 与 CLI 返回一致结果。
- **测试**：正常查询、篡改、过期、跨项目。
- **证据**：查询响应、digest 校验记录。
- **停止条件**：跨项目访问成功或 digest 校验被绕过。

### Story B1-05：模式切换
- **AC-1**：团队→简单保留历史绑定，新建简单绑定。
- **AC-2**：切换失败保留原模式。
- **AC-3**：无在途初始化时才允许切换。
- **测试**：正常切换、失败切换、并发切换。
- **证据**：绑定历史、状态转换。
- **停止条件**：原绑定被覆盖或丢失。

### Story B1-06：GUI/CLI 共用 Core 与去重
- **AC-1**：GUI 与 CLI 调用同一 Core API。
- **AC-2**：操作去重由 Core 幂等键保证。
- **AC-3**：GUI 异步刷新处理在途/过期/卸载。
- **测试**：双入口一致性、非目标项目、禁用/重开清理。
- **证据**：入口对比记录、用户见证（GUI）。
- **停止条件**：GUI 独立实现逻辑导致行为不一致。

## 11. 需要用户决定的事项

1. **技术栈锁定**：是否接受 TypeScript/Node LTS/pnpm/Fastify/SQLite 为 B1 实现栈（ADR-0002 待审）。
2. **存储选型**：Core 状态存储使用 SQLite WAL 还是其他（影响恢复与并发）。
3. **模式命名**：`simple_agent`/`team_orchestrator` 是否接受，或使用其他枚举值。
4. **GUI 插件注册方式**：继续全局注册（用户此前批准的测试配置）还是项目级；冻结后是否允许用户在 Desktop 禁用以减少干扰。
5. **合成 fixture 路径**：确认 `F:/projects/MAEF-b1-fixture` 或复用 `MAEF-lab`（建议新建以隔离 B0 资产）。
6. **Git 基线时机**：在 B1 实施前是否先建立命名 Git 基线（建议是，但需用户授权）。
7. **依赖版本固定**：`@opencode/plugin` 是否固定为精确 `2.3.0`（B0-B 评审要求）。
8. **B1 实施授权范围**：允许创建/修改的文件、命令、网络目的地、预算、停止条件。

## 12. 当前阻塞项

| 阻塞 | 原因 | 负责人 | 下一步 |
|---|---|---|---|
| 技术栈/存储未锁定 | ADR-0002 待审 | 用户/架构 | 评审 ADR 后锁定 |
| Git 基线未建立 | 未授权 | 用户 | 授权后按 §8 执行 |
| 依赖版本未固定 | `^2.3.0` vs 锁文件不一致 | OpenCode 执行者 | 修为精确值并干净安装验证 |
| 官方 OpenAPI/config 快照缺失 | 需人工网络步骤 | 用户 | 获取并锁定摘要 |
| 团队候选配置未校验 | 仅 JSON 解析 | OpenCode 执行者 | schema 校验与运行时验证 |
| B0 探针资产未冻结 | 仍为测试夹具 | 用户 | 冻结并记录回归样本 |
| SOP 未初始化 | seed 状态 | 用户授权后 | 按 bootstrap-plan 执行 |

## 13. 建议首张实施任务

**任务**：`B1-00 (准备)：B1 契约修订与实施任务卡`  
**范围**：修订 `project-manifest` schema 的 `current_mode` 枚举；更新 `opencode/team-bootstrap` 候选配置的注释/状态；编写 B1-01…B1-06 的详细 Task Contract（AC、测试、证据、停止条件）；不编写应用代码。  
**前置**：用户确认模式命名与技术栈。  
**验收**：schema 校验通过、Task Contract 可被 OpenCode 执行者独立理解、无应用代码生成。  
**停止条件**：任何需要修改 OpenCode 本体或全局配置的步骤。

---

> 本计划为准备文档，不代表已授权 B1 实施。完成评审后，用户需显式授权具体实施任务，OpenCode 执行者方可开始编码。