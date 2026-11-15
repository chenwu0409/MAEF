# B1 最小产品切片（修订版）：团队初始化

日期：2026-11-15。状态：**计划草案（按 R1–R9 修订），待评审与显式实施授权**。未编写应用/插件/测试/脚本代码，未修改项目配置/Schema/任务状态/Git。

依据：`docs/plans/B1-plan-review.md`（R1–R9）、`docs/B0-acceptance.md`、`docs/EXECUTION_SOP.md` §6.2、`docs/requirements.md`（US-B1-01）、`docs/team-bootstrap.md`、`docs/constitution.md`（C-01…C-10）、`docs/protocols.md`、`docs/development-safety.md`（R1–R5）、`docs/opencode-capabilities.md`。技术选择均为待验证建议，非已批准决定。

---

## 0. 本切片的用户结果（单一可演示故事）

**故事 B1-S1：在新的合成目标中完成简单/团队模式的首次初始化、重复、查询/恢复与双入口一致。**

用户在 GUI 或等价 CLI 中，针对一个**新注册的合成项目目录**，选择简单或团队模式；MAEF 创建并持久化对应绑定；重复请求不重复创建；能够查询与恢复；失败后保留准确状态与恢复方法；双入口结果一致。

**不包含**：完整智能调度、审批产品、Dashboard、预算分析、真实多任务并发（>1）、发布/部署、**真正的模式切换**（后置为独立故事）。

---

## 0.1 澄清吸收（2026-11-16，B1-revised-plan-disposition §1）

1. **未知创建结果**：崩溃后若不能证明请求未发出，无法区分未调用与已调用未落盘；保守进入 `reconciliation_required`，不自动重发。“不存在 ID 的 GET 失败”只验证查询错误，不能验证创建成功但响应丢失。B1-S1 必须覆盖后者及本地绑定提交失败，明确模拟位置/副作用计数/对账证据。
2. **状态与幂等**：只要存在 unknown，操作状态优先为 `reconciliation_required`，不能同时按 `partial` 自动续跑；步骤至少区分未开始、执行中、完成、明确失败、结果未知。simple 使用 `ordinary_agent` 步骤，不使用 orchestrator 名称。请求 key 作用域与模式冲突规则必须一致；项目级活动实例唯一约束需覆盖模式，不能只在各 `(project,mode)` 内唯一。未知/partial 实例占有活动名额，不能新 key 再建。
3. **运行时身份分开**：MAEF 核心/存储的稳定身份与 OpenCode Session 所属数据实例不是同一种身份。不能用新生成的 Core ID 代替对 OpenCode 数据归属的确认；不能唯一核实时阻塞，不猜测。
4. **收窄输出范围**：原允许清单无 Task Contract 落盘位置；`opencode.json` 为严格 JSON，不能随意加“状态/注释”字段。使用 `docs/tasks/B1-S1.md` 作为待执行故事说明；`opencode/team-bootstrap/README.md` 标记历史候选，原 JSON 保持未激活且不改。正式 SOP 登记后才生成可派发机器合同，不把准备文档称为已签发运行合同。不得复制任务完成状态到新文档。

## 1. R1：单一契约来源

- **唯一权威**：仓库根目录 `schemas/`。不新增 `docs/schemas` 或 `packages/shared/schemas` 作为第二份可编辑权威。
- 生成类型/分发产物可以另放（如构建输出），但**不得手改**；所有契约变更必须先改 `schemas/`，再重新生成/校验。
- `examples/` 与 `schemas/` 必须同步更新；`scripts/validate-kit.py` 继续作为结构校验入口。
- 项目目录清单描述职责与必要文件，**不要求实现前把所有空目录搭齐**。

## 2. R2：干净安装保留锁文件

**正确顺序**（不删除锁文件）：

1. 在开发环境审阅并同步 `package.json` 与锁文件（`package-lock.json` 或 `pnpm-lock.yaml`）。
2. 复制源文件与锁到新的验证目录，**不带 `node_modules`**。
3. 按锁安装：
   - npm：`npm ci`
   - pnpm：`pnpm install --frozen-lockfile`
4. 核对安装**没有改锁**（diff 锁文件）。
5. 再做类型检查/测试/构建。

**诊断重新解析**（删除锁重新解析）须另立记录，**不能替代**冻结安装结果。最终只选择一种正式包管理器。`@opencode/plugin` 固定为精确 `2.3.0`（B0-B 评审要求）。

## 3. R3：初始化状态机（闭合）

区分**操作状态**与**步骤进度**。

**操作状态**（互斥，单向转换）：
```
pending → in_progress → succeeded
                      → partial
                      → failed
                      → reconciliation_required
```
- `succeeded` 不自动转 `failed`；终止态不可逆（`succeeded`/`failed` 终态不可变）。
- `partial`：部分 Session 已创建，可恢复。
- `reconciliation_required`：外部结果未知，需对账。

**步骤进度**（单独记录，不混入操作状态）：
```
steps: { orchestrator: done|pending|failed,
         builder:     done|pending|failed,
         guardian:    done|pending|failed }   # team 模式
# simple 模式仅 orchestrator/agent 步骤
```

**允许转换表**：

| 当前 | 可转至 | 条件 |
|---|---|---|
| pending | in_progress | 获得操作锁 |
| in_progress | succeeded | 所有步骤 done 且绑定落盘 |
| in_progress | partial | 部分步骤 done，部分 failed/unknown |
| in_progress | failed | 全部步骤 failed 且无已完成 |
| in_progress | reconciliation_required | 任一步骤结果未知（超时/断线） |
| partial | in_progress | 用户触发恢复 |
| reconciliation_required | in_progress | 对账完成后 |
| reconciliation_required | partial | 对账确认部分完成 |
| reconciliation_required | failed | 对账确认全部失败 |

**恢复路径**：
- **已知创建失败**（明确错误响应）：`partial`，保留已完成 Session，恢复从失败步骤继续，不删除。
- **未知外部结果**（超时/断线/无响应）：`reconciliation_required`，查询原 Session 对账；确认前禁止自动重建、按同名猜测绑定、自动删除。

## 4. R4：去重（跨入口/请求/进程）

三层机制，缺一不可：

1. **请求幂等键** `(project_id, mode, client_request_id)`：同 key 同请求返回原 `operation_id`；同 key 异请求 → `CONFLICT`。
2. **项目活动实例唯一约束**：同一 `(project_id, mode)` 已有活动/成功实例时，不同 key 的请求返回**已有** `operation_id`/实例，不新建。
3. **操作并发锁/事务**：同一项目初始化必须串行化；锁持久化（DB 行锁/文件锁），**不使用单进程内存锁**；崩溃后锁可恢复/过期释放，恢复规则明确。

**并发上限**：B1 阶段实际并发始终为 1（R4 前不启用 >1），但这是调度限制，**不是**初始化锁的替代。

## 5. R5：未知创建结果的处理

**创建前/中/后顺序**：

1. 创建前：写入 `intent` 记录（project_id、mode、role、idempotency_key、timestamp）。
2. 调用 Adapter 创建 Session。
3. 创建后：**先落盘 Session ID 与绑定**，再标记步骤 done；落盘与状态转换原子提交。
4. 崩溃窗口：
   - 崩溃在步骤 1 与 2 之间：intent 存在但无 Session → 恢复时可安全重试。
   - 崩溃在步骤 2 与 3 之间：Session 可能已创建但未落盘 → 标记 `reconciliation_required`，查询 Adapter 对账；**禁止**自动重建/按同名猜测/自动删除。
   - 崩溃在步骤 3 之后：绑定已落盘 → 恢复为 `partial` 或 `succeeded`。

**验证 2.3.0 是否支持**：请求幂等字段或精确查询关联（如 session metadata/tags）。不臆造字段/保证；若不支持，`reconciliation_required` 为必需验收路径，提供人工对账动作。

**必需验收**：对专用不存在 Session ID 做受控请求，确认显示 unknown/error 且可刷新恢复；不得删除现有测试 Session。

## 6. R6：项目注册入口与受限访问

- **新建项目注册流程**：GUI 提供显式注册/初始化入口；用户选择/确认允许目录后，才为其注册并创建 Session。**不能**把 B0“非目标项目不显示任何入口”的固定夹具规则照搬产品。
- **未注册项目**：不能读取其他项目的团队数据；非目标项目清空旧数据、不查询。
- **路径输入**：绝对路径作为项目根目录是**合法输入**，经规范化（realpath）/授权校验后接受。Task Contract 中的项目内相对路径才禁止绝对/逃逸输入。
- **测试**：不存在目录、越权根目录、junction 逃逸、合法新目录。

## 7. R7：独立 MAEF 核心进程与身份

- **MAEF Core 是独立本地进程**（Node），提供回环控制入口（Fastify 候选）与存储；CLI 与 GUI 都接同一进程。Core 与 OpenCode Server 是两种服务，身份不能混淆。
- **发现**：进程启动时写入可发现的端点（端口/Unix socket）与稳定身份文件；CLI/GUI 通过该文件发现，而非硬编码端口。
- **启动/退出**：Core 随用户会话启动；Desktop 退出后 Core 可继续运行（Terminal 接管），或按策略退出；行为明确文档化。
- **回环认证**：Core 本地 API 使用回环绑定 + 本地令牌（非 OpenCode 密码）；不暴露 0.0.0.0。
- **存储**：本地 SQLite（候选），单 Core 写入；不放网络共享目录。
- **端口冲突**：自动选择可用端口或报错，不静默覆盖。
- **稳定身份**：URL/端口/版本/PID **不足以证明**是同一运行时数据实例；需验证可用的稳定身份依据（如 Core 实例 ID + 存储 fingerprint + 启动时间）与重启边界。无法确认时阻塞恢复，不误绑新服务。
- **binding_digest**：仅证明字节一致性，**不能单独证明来源可信或防篡改**；不给无外部信任锚的 SHA256 赋予认证能力。

## 8. R8：模式冲突与故事粒度

- **首个可交付故事**：支持 simple/team 的**首次初始化**、重复、查询/恢复、双入口一致。
- **模式冲突**：一个项目已有活动模式时，请求另一模式返回 `MODE_CONFLICT`，保持原实例；**不**隐含改变活动实例。真正模式切换后置为独立故事（需规定旧 Session 停用/历史/在途任务处理）。
- **故事拆分**：原六张技术卡合为一个用户故事的实现/验收 checklist；仅在确有独立交付价值时才拆故事。契约修订属于故事准备步骤，不必为每个 schema/内部步骤再走完整生命周期。
- **B1-00**：可用作无应用代码的环境/规约准备工作包，但不能代替可演示的产品结果。

## 9. R9：Git/SOP 与事实来源

- **Git 接入**：`git init` 本身不覆盖准备文件；风险在于 clone 到非空目录、无审阅合并、覆盖文件、错误暂存。已有远端 LICENSE 必须保留。
- **安全接入方法**（授权后）：
  1. 在当前 `F:/projects/MAEF` 目录执行 `git init`（不覆盖文件）。
  2. 保留所有现有准备文件；手工暂存，审阅 diff。
  3. 新库无 HEAD 时才可 `baseline --commit-initial`；已有干净 HEAD 用 `baseline`。
  4. 不 push；远端 LICENSE 保留。
- **固定 SOP 接入**：在 staging 初始化后逐项合入当前已有 `.sop`，保留现有任务/AC 历史及入口；列出实际文件冲突处理，不盲目覆盖。
- **B1 AC/任务登记**：在实施前登记，执行时按实际证据更新，不能等 B1 完成才建立任务。
- **检查门禁**：若检查尚不能过，明确阻塞，不填假门禁。
- **OpenAPI/config 快照、依赖诊断、任务整理**：可由已获范围授权的 OpenCode 完成；固定版本/来源/摘要；取快照不等于批准任意联网或安装依赖。

---

## 10. 单一用户故事 B1-S1 的实施/验收清单

### 10.1 AC（验收条件）

| AC | 描述 |
|---|---|
| AC-1 | 给定新注册合成目录，GUI 或 CLI 可选择 simple/team；选择后 MAEF 创建对应绑定记录 |
| AC-2 | simple 模式不创建团队 Session；team 模式创建三个互异 Session |
| AC-3 | 重复初始化返回既有绑定，Session 数不增加 |
| AC-4 | 同 key 异请求 → `CONFLICT` |
| AC-5 | 不同 key 对同一目标已有活动/成功实例 → 返回已有实例，不新建 |
| AC-6 | 并发请求串行化，仅创建一组 Session |
| AC-7 | 部分失败保留已完成 Session，状态 `partial`，恢复从失败步继续 |
| AC-8 | 未知结果标记 `reconciliation_required`，不自动重建/删除/猜测 |
| AC-9 | 查询既有绑定返回真实 Session 状态；不存在 → `reconciliation_required` |
| AC-10 | 绑定 digest 校验；篡改/过期拒绝 |
| AC-11 | GUI 与 CLI 返回一致结果（相同 `operation_id`/状态） |
| AC-12 | 非目标/未注册项目清空旧数据、不查询 |
| AC-13 | 新项目注册流程：用户确认允许目录后才注册/创建 |
| AC-14 | 绝对路径作为项目根目录合法，经 realpath/授权校验 |
| AC-15 | 错误目录/越权根目录/junction 逃逸被拒绝，无 Session 创建 |
| AC-16 | 模式冲突返回 `MODE_CONFLICT`，保持原实例 |
| AC-17 | Core 独立进程发现/启动/退出行为明确且可验证 |

### 10.2 实现 checklist（按顺序）

1. **准备（无应用代码）**：修订 `schemas/project-manifest.schema.json` 的 `current_mode` 为 `simple`/`team` 枚举；同步 `examples/project-manifest.json`；更新团队候选配置注释/状态；编写 B1-S1 Task Contract。
2. **Core 进程与存储**：独立 Node 进程、回环入口、SQLite 存储、稳定身份。
3. **Adapter**：health、create/get session、agent 解析、能力探测。
4. **初始化状态机与幂等/锁**：操作状态 + 步骤进度、三层去重、恢复路径。
5. **注册与绑定**：新项目注册流程、绑定持久化、digest。
6. **GUI**：项目范围校验、注册入口、异步刷新、非目标不查询。
7. **CLI**：等价命令，共用 Core。
8. **验收**：按 §10.3 执行。

### 10.3 验收演示步骤

1. 启动 Core 进程，记录稳定身份（实例 ID + 存储 fingerprint）。
2. GUI/CLI 注册新合成目录（用户确认）。
3. 选择 simple 模式 → 绑定记录，无团队 Session。
4. 选择 team 模式（新项目） → 三个互异 Session。
5. 重复初始化 → 返回既有绑定，Session 数不变。
6. 并发初始化 → 串行化，仅一组 Session。
7. 部分失败（受控） → `partial`，恢复从失败步继续。
8. 未知结果（受控） → `reconciliation_required`，不自动重建。
9. 查询/恢复 → 真实状态；digest 篡改 → 拒绝。
10. 非目标/未注册项目 → 清空、不查询。
11. 绝对路径合法目录 → 接受；越权/junction → 拒绝。
12. 模式冲突 → `MODE_CONFLICT`。
13. Core 重启 → 身份校验，不误绑；失败则阻塞恢复。
14. GUI/CLI 双入口 → 相同 `operation_id`/状态。
15. 干净安装验证 → `npm ci`/`pnpm install --frozen-lockfile`，锁文件未变更。

### 10.4 证据要求

每次运行记录：命令、时间、退出码/HTTP 状态、Session ID 列表、绑定 digest、Core 实例 ID、脱敏日志。不记录凭据。失败/跳过数量必须记录。

## 11. 需要用户决定的事项

1. **包管理器最终选择**：npm vs pnpm（影响 `npm ci` vs `--frozen-lockfile`）。
2. **Core 进程生命周期**：Desktop 退出后 Core 是否继续运行（Terminal 接管）。
3. **模式枚举命名**：`simple`/`team` 是否接受。
4. **GUI 注册方式**：沿用已验证的全局注册 + 具体变更清单，还是等待项目级方案。
5. **合成 fixture 路径**：`F:/projects/MAEF-b1-fixture`（建议新建）。
6. **Git 基线时机**：B1 实施前是否先建立（建议是，需授权）。
7. **B1 实施授权范围**：允许创建/修改的文件、命令、网络目的地、预算、停止条件。

## 12. 阻塞项

| 阻塞 | 原因 | 下一步 |
|---|---|---|
| 技术栈/存储未锁定 | ADR-0002 待审 | 评审 ADR |
| Git 基线未建立 | 未授权 | 授权后按 §9 |
| 依赖版本未固定 | `^2.3.0` vs 锁不一致 | 修为精确值 + 干净安装验证 |
| OpenAPI/config 快照缺失 | 需人工网络步骤 | 获取并锁定摘要 |
| 团队候选配置未校验 | 仅 JSON 解析 | schema 校验 + 运行时验证 |
| SOP 未初始化 | seed 状态 | 授权后按 bootstrap-plan |
| Core 稳定身份依据未验证 | 2.3.0 能力未知 | Adapter 能力探测 |

## 13. 首个实施任务（准确范围）

**任务**：`B1-00 (准备)：契约修订 + B1-S1 任务卡 + 环境/规约准备包`

**允许修改文件**：
- `schemas/project-manifest.schema.json`（`current_mode` 枚举修订）
- `examples/project-manifest.json`（同步）
- `opencode/team-bootstrap/opencode.json`（注释/状态，不激活）
- `.maef/evidence/b1-prep-*.json`（新增证据，不覆盖）
- `docs/plans/B1-team-initialization.md`（如授权更新）

**禁止**：应用代码、测试代码、脚本、Git 初始化/提交、依赖安装、全局配置、OpenCode 本体修改。

**允许命令/网络**：
- `python scripts/validate-kit.py`（本地，无网络）
- 读取官方文档（HTTPS，仅查阅，不下载/安装）
- 不运行模型探针、不启动服务、不安装依赖

**验收演示**：
1. `validate-kit.py` 通过，schema 枚举更新后仍 meta-valid。
2. B1-S1 Task Contract 可被 OpenCode 执行者独立理解（AC/测试/证据/停止条件齐全）。
3. 无应用代码生成；无 Git 变更。

**停止条件**：
- 任何需要修改 OpenCode 本体或全局配置的步骤。
- 任何需要安装依赖或启动服务的步骤。
- 任何无法通过公开扩展点完成的能力。

**需要用户批准的具体动作**：
1. 确认模式枚举命名（`simple`/`team`）。
2. 确认包管理器最终选择（npm/pnpm）。
3. 确认 Core 进程生命周期策略（Desktop 退出后是否继续）。
4. 授权 B1-00 准备包执行（无应用代码）。
5. 授权后续 B1-S1 实施任务（单独授权，含文件/命令/网络/预算/停止条件）。

---

> 本修订计划为准备文档，不代表已授权 B1 实施。技术选择为待验证建议。完成评审后，用户需显式授权具体实施任务。