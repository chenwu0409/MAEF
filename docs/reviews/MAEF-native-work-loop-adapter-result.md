# 真实工作流接线包：交付报告

> **2026-11-17 更正（由 `docs/reviews/MAEF-native-work-loop-adapter-repair-result.md` 登记；原文保留，未删改）**：
> 1. 本报告 §2.2「13 项检查**全部在创建前**完成」**不成立**。修复前 `ensureTeam`（建会话）在 `coreIdentity`（Core 身份）之前、TaskPolicy 校验在 `start` 之后 ⇒ 缺 Core 身份时**先建三个原生 Session 再报错**；`listOf` 的问题收集还晚于抛错。修复后顺序为：范围核对（**14 项**，新增运行实例模型目录检查）→ Core 身份 → TaskPolicy → 信封契约 → 团队租约 → 才建库/建会话/派发。
> 2. 本报告 §8.1「预算候选 **6**＝一次返工余量」**不成立**。成功路径是 **5 次派发**；**多 1 次只是多一次派发，不等于一整轮返工**。一轮完整返工＝再 4 次（Builder 返工 → Orchestrator 再分派 → Guardian 再审 → 最终汇总）⇒ 合计 **9** 次。候选应为**严格 5** 或 **9**。
> 3. 本报告 §8.2/§8.3 的示例配置与模型已过期：负责人已把 LLM 换成 **MiniMax Token Plan - GO / MiniMax - M3.1 - Flash**（provider `minimax-cn-coding-plan-go`，model `MiniMax-M3.1-Flash`）；隔离 provider 文件的真实形状是 **`providers`**（不是 `provider`）、`settings.apiKey` 是**字符串插值** `"{env:NAME}"`。
> 4. 信封契约版本已由 **0.1.0 升到 0.2.0**（新增必填 `role_profile`：角色职责、禁止事项、根 `schemas/` 的权威输出契约原文）；宿主拒绝其它版本（失败关闭）。角色**输出**契约（intent / report）仍是 0.1.0。
> 5. 复核方在其后登记了 NWL-01…NWL-10 十个根因并**暂不批准真实运行**；本报告 §4 的「13 项」「6 次预算」等表述以本次更正为准。

- 交付包：真实工作流接线（替身闭环 → 真实 `WorkLoopPort` + 三个独立顶层 Session）
- 执行合同：`docs/tasks/MAEF-native-work-loop-next-plan.md`（第 A 节的接线条件 1–8 是验收来源）
- 执行者：OpenCode（普通 Build）；复核：本助手（需求/规格/证据协作角色）
- 分支：`b1-dev`，HEAD `ea65e43`，仓库整体未提交（无 commit / reset / clean / push）
- 本报告状态：**实现已完成，等待负责人复核**。本报告不是人工验收，也不代表 B1-S1 已通过。

---

## 1. 本包加了什么（做了什么、落在哪里）

### 1.1 新增的运行时通路（真实原生绑定）

| 落点 | 作用 |
| --- | --- |
| `packages/maef-adapter-opencode/src/work-loop-port.ts` | 真实 `WorkLoopPort`：`send` / `findInput` / `readMessages` / `executionState` 映射到 OpenCode 2.3.0 固定契约 |
| `packages/maef-adapter-opencode/src/team-gateway.ts` | 真实会话网关：按宿主决定的 id 创建顶层 Session、读回 Session |
| `packages/maef-orchestrator/src/team.ts` | `ensureTeam`：意图先落盘、读回优先、冲突不自修的三角色初始化 |
| `packages/maef-orchestrator/src/protocol.ts` | 宿主信封契约 **v0.1.0**：携带 `task_input` 与**真实报告正文** `reports[]` |
| `packages/maef-orchestrator/src/attribution.ts` | 输出归属：`idle` / `state` 记录**不是**外来输入；尾部只数真实输出 |
| `packages/maef-orchestrator/src/port.ts` | `PortMessage.kind` 增加 `"idle"`（原生状态记录）与 `"state"`（其它会话记录） |
| `packages/maef-orchestrator/src/types.ts` | `NativeBindingProof`、`RoleBinding.synthetic` / `nativeProof`、`BindingState`、`BindingRecord`、`RunRecord.taskInput` |
| `packages/maef-orchestrator/src/store.ts` | `work_loop_bindings` 表（`getBinding` / `listBindings` / `putBinding`）、`task_input` 列迁移 |
| `packages/maef-orchestrator/src/service.ts` | 原生绑定守卫、信封正文传递、等待角色（`"waiting"` 步）、ACK 与派发消息键比对 |
| `packages/maef-cli/src/work-loop-commands.ts` | **唯一入口点**：`readWorkLoopConfig` / `verifyWorkLoopScope` / `startWorkLoopCommand` / `statusWorkLoopCommand` |
| `packages/maef-cli/src/cli.ts` | 分发 `maef work-loop start|status`，USAGE 更新 |
| `schemas/work-loop-envelope.schema.json` + `examples/work-loop-envelope.json` | 根 `schemas/` 仍是**唯一权威契约**；信封带显式 `schema_version: "0.1.0"` 与兼容性处理 |

### 1.2 测试与替身

| 落点 | 项数 | 作用 |
| --- | --- | --- |
| `packages/maef-adapter-opencode/tests/work-loop-port.test.ts` | 14 | 原生端口：ACK、分页规则、状态记录、404→null、无内建重发、迟到回包、401/429 |
| `packages/maef-orchestrator/tests/team.test.ts` | 12 | 团队初始化：三个独立顶层 Session、幂等重绑、读回优先、冲突不自修 |
| `tests/integration/work-loop-native.test.ts` | 7 | 三角色真实线路闭环、报告正文传递、宿主不伪造、外来输入、预算耗尽 |
| `tests/integration/work-loop-cli.test.ts` | 8 | 入口点：一次命令跑完、状态可读、重复启动不重复建会话、越界/缺凭据/坏配置被拒 |
| `tests/fixtures/native-service.ts` | — | 说 OpenCode 2.3.0 线格式的**合成**服务（可注入故障旋钮） |

### 1.3 依赖与构建引用

- `packages/maef-adapter-opencode` 依赖 `@maef/orchestrator`（**仅工作区链接**，未新增或升级任何外部依赖）；`packages/maef-cli` 依赖 `@maef/orchestrator`。
- `pnpm-lock.yaml` 已相应更新；`vitest.config.ts` 增加 `@maef/cli` 别名（指向 `packages/maef-cli/src/index.ts`）。

---

## 2. 唯一入口点：负责人只启动一条命令

```
maef work-loop start --config <配置文件>
maef work-loop status --run-id <运行 id> [--run-dir <目录>]
```

**负责人要做的只有两件事**：

1. 写一份配置文件（下面第 8 节给出真实运行的完整样例）；
2. 启动一条命令。

**负责人不再做的事**：不手工创建 Session、不复制 Session id、不在角色之间转述消息。

### 2.1 配置文件（`readWorkLoopConfig` 强制字段）

| 字段 | 含义 |
| --- | --- |
| `base_url` | 隔离实例地址（必须回环） |
| `password_env` | **环境变量名**（不是凭据本身；凭据永不写进文件） |
| `project_dir` | 角色工作目录 |
| `provider_id` / `model_id` | 批准的 provider 与模型 |
| `provider_config_path` | **必填**：隔离 provider 配置文件（启动前核对 canonical/package、模型、凭据来源） |
| `team_key` / `task_ref` / `project_ref` | 团队键与任务/项目引用 |
| `task_input` | **人类写的任务原文**（契约信封正文） |
| `core_store_id` + `core_epoch` | Core 身份；缺省时从运行中的 Core 发现（发现不到即拒绝） |
| `policy` | 任务本身的授予范围（files / commands / network） |
| `scope` | **人工批准的**范围：budget / wall_clock_ms / request_timeout_ms / directory / provider_id / model_id / deny_all |

### 2.2 自动化的步骤（宿主做的，负责人不参与）

1. **范围核对**（`verifyWorkLoopScope`，13 项具名检查，**在任何东西被创建之前**）：实例在回环、凭据环境变量有值、项目目录存在、目录即被批准目录、provider 即被批准 provider、模型即被批准模型、预算/墙钟/请求期限均在批准值内、deny-all 时任务未越权授予、隔离 provider 配置 **canonical ≠ provider id**（关闭 run-04 的自指缺陷）、provider 携带该模型、provider 的环境变量都有值。
2. **团队初始化**（`ensureTeam`）：三个**独立顶层** Session，id 由宿主按 `team_key` 确定性决定（`ses_maef_<sha256(teamKey|role)[0:24]>`）；**已持久化的绑定一律先读回**；只有运行时**不持有**的 Session 才创建；**冲突永不由宿主自修**。
3. **提交契约**给 Orchestrator。
4. **按宿主校验过的决定派发**给 Builder / Guardian。
5. **收集真实报告**回到 Orchestrator（正文随信封传递，不是只给 id）。
6. **收口**：输出完成，或在失败 / 未知 / 超限 / 权限冲突时输出暂停原因（`blocked_reason`）。

### 2.3 宿主**不做**的事（边界）

- 宿主**不写**任何角色的判断或报告；每条报告都来自会话里那条 assistant 消息（集成测试逐条比对 JSON 全文）。
- 宿主**不把**真实会话谎称为 `synthetic`；真实模式**显式授权并核验绑定**（`nativeProof`），既有守卫保留未删。
- 模型文本**不得**扩大批准范围：Orchestrator 的决定要过 `policy` 的 `checkScopeSubset` 与 `validateTaskPolicy` 门禁。
- 宿主**不重发**结果未知的发送；未知即暂停/记 unknown。
- 宿主**不**替 Guardian 编造缺陷：Guardian 可以 `approved` 通过。

---

## 3. 验收对照：next-plan 第 A 节接线条件 1–8

| # | 条件 | 本包落点 | 状态 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | 四方法映射到 2.3.0 固定契约；沿用调用方消息键、ACK 校验、完整分页、期限、结果未知不重发 | `work-loop-port.ts`；端口**不修复**ACK，原样交宿主比对（`service.ts` 比对 `ackId` 与 `messageKey`，不符即 `ack_mismatch`/unknown） | 已实现（合成验证） | `work-loop-port.test.ts`（ACK 三项、页游标互斥、404→null、无内建重发、迟到回包） |
| 2 | native user/assistant/idle 等的处理；idle 是状态记录，不伪造成外来输入；不漏掉真正外来输入；模型缺失的 role / Session 字段不能自证 | `port.ts` 新增 `"idle"` / `"state"`；`attribution.ts` 状态记录排除在尾部与外来判定之外 | 已实现（合成验证） | `work-loop-port.test.ts`（idle 记为 state record）、`work-loop-native.test.ts`（外来 user → `foreign_input` 暂停） |
| 3 | 原生时间/finish/error/内容部件按固定契约转换；不伪造 exactly-once 或永久静止 | 端口只映射，不合成「恰好一次」；`executionState` 由 busy/idle/updated 组合判定 | 已实现（合成验证） | `work-loop-port.test.ts`（busy/idle 判定） |
| 4 | 现有宿主拒绝 `synthetic !== true`；真实模式必须显式授权并核验绑定，不能谎称 synthetic，也不能删掉所有保护 | `RoleBinding.synthetic=false` + `nativeProof`（读回证据）；替身入口与真实模式区分保留 | 已实现（合成验证） | `team.test.ts`（三个 binding 均 `synthetic===false` 且 `nativeProof.topLevel===true`） |
| 5 | 三个角色的**报告内容**必须能真正传递；合同提供原文；宿主可传递并核验原文，不能代写 | 信封 v0.1.0 携带 `reports[]`（含正文）；`contentOfReport` / `reportContents` | 已实现（合成验证） | `work-loop-native.test.ts`（Guardian 摘要含 Builder 摘要全文；envelope 的 `reports[0].summary` 等于报告正文） |
| 6 | 每角色明确输入格式/输出 JSON 契约/可见材料/禁止事项；Guardian 必须独立 Session，且收到原始任务与 Builder 实际报告 | Guardian 是独立顶层 Session；信封同时带 `task_input` 与 Builder 报告正文 | 已实现（合成验证） | `work-loop-native.test.ts`（`envelope.task_input` 等于原任务；Guardian `approved` 且引用交付物） |
| 7 | 复用已验证的隔离 provider 配置与环境机制；启动前核对 canonical/package、模型状态、有效工作区与凭据来源 | `verifyWorkLoopScope` 的 `provider_configuration` 检查（canonical ≠ provider id、模型在列、环境变量有值）+ 其余 12 项 | 已实现（合成验证） | `work-loop-cli.test.ts`（自指 canonical 被拒、模型不符被拒、缺凭据被拒、越界目录被拒） |
| 8 | 合成验证覆盖成功、错误报告、外来输入、400/429/超时、未知发送结果、迟到回包、恢复；保留单写入者/事务/owner/预算/报告引用门禁；宿主不得伪造报告 | 见第 4 节测试矩阵 | 已实现（合成验证） | 四个新测试文件 |

**口径**：条件 1–8 的**实现**已就位；其**证据全部来自合成服务**，条件 8 明文要求的就是合成覆盖。真实运行时上的等价证据尚未取得（见第 7 节）。

---

## 4. 实际跑过的测试（本轮真实退出码）

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `pnpm run typecheck` | **0** | — |
| `pnpm run lint` | **0** | `eslint packages tests --max-warnings 0` |
| `pnpm run test` | **0** | **35 个文件 / 489 项通过**（Duration 36.75s） |
| `pnpm run security` | **0** | `dependency audit: passed`；`security gate: no obvious secret findings` |
| `python scripts/validate-kit.py` | **0** | 12 schema / 12 正例 / **87 负例** / **10 任务卡** / 17 必需 AC / 依赖无环 |
| `pnpm run verify` | **0** | 含插件 typecheck/build |

固定 SOP 门禁（**均带显式 `--stage L2`**；`verify` 本身无 `--stage` 选项，按其 CLI 实际形状调用）：

| 命令 | 退出码 | 输出 |
| --- | --- | --- |
| `python .sop/runtime/sop.py sync --stage L2` | **0** | `状态同步完成: L2 / <指纹>`（指纹记录在 `.sop/state.json` 的 `last_sync`，此处不复制，避免报告自身改动使指纹陈旧） |
| `python .sop/runtime/sop.py audit --stage L2` | **0** | `L2 audit 通过` |
| `python .sop/runtime/sop.py check --stage L2` | **0** | `L2 检查通过` |
| `python .sop/runtime/sop.py guard --stage L2` | **0** | `L2 guard 通过`（提示：当前阶段门禁已满足） |
| `python .sop/runtime/sop.py verify` | **0** | build / lint / test / security / integration 五个门禁全部自动检查通过 |

新增测试的**单项**结果（各文件单独跑，退出码均为 0）：

- `npx vitest run packages/maef-adapter-opencode/tests/work-loop-port.test.ts` → **14/14**
- `npx vitest run packages/maef-orchestrator/tests/team.test.ts` → **12/12**
- `npx vitest run tests/integration/work-loop-native.test.ts` → **7/7**
- `npx vitest run tests/integration/work-loop-cli.test.ts` → **8/8**

### 4.1 条件 8 的覆盖矩阵（合成）

| 场景 | 断言 | 落点 |
| --- | --- | --- |
| 完整成功 | 5 次派发、2 份报告、状态 `completed` | `work-loop-native.test.ts` |
| 三个独立 Session、不重复创建 | `creates===3`、三个 id 互异、重复启动 `creates` 不变 | `work-loop-native.test.ts` / `work-loop-cli.test.ts` |
| 恢复（意图先落盘、读回优先） | 第二次 `ensureTeam` 读回优先，`runtime.requested` 无新 id | `team.test.ts` |
| 错误报告（Guardian 发现缺口） | 暂停 `closure_incomplete` | `work-loop-native.test.ts` |
| 外来输入 | 暂停 `foreign_input` | `work-loop-native.test.ts` |
| 400（cursor+order） | 替身按原生返回 400；端口的页构造不触发 | `native-service.ts` + `work-loop-port.test.ts` |
| 429 | 端口把状态码抛给宿主，不重发 | `work-loop-port.test.ts` |
| 超时 / 迟到回包 | 一次请求、迟到回包无效果、消息键保留 | `work-loop-port.test.ts` |
| 未知发送结果 | 端口零内建重发；ACK 不匹配 → 宿主记 unknown | `work-loop-port.test.ts` + `service.ts` |
| 预算耗尽 | 预算 3 → 暂停 `budget_exhausted` | `work-loop-native.test.ts` |
| 宿主不伪造 | 每条报告正文 == 会话里那条 assistant 消息的 JSON | `work-loop-native.test.ts` |

---

## 5. 只有合成验证的部分（诚实边界）

**以下全部由 `tests/fixtures/native-service.ts` 证明，替身不是真实运行时：**

- 真实 OpenCode 2.3.0 实例上，三个 Session 的创建、模型路由、真实回答、真实 idle/finish/error 记录；
- 真实模型能否按意图/报告 JSON 契约作答（替身的脚本化角色**必然**作答）；
- `deny-all` 是否在真实运行时**真的拦住**工具 —— 本包**没有**做工具回合负例；
- 真实上游计费与额度；
- 长提示/长回答下的请求期限充分性；
- 真实会话的持久化实例身份（BR-08 仍未关闭）。

**合成替身说 OpenCode 2.3.0 线格式**（幂等创建、`{data:…}` 包裹、`cursor+order` 返回 400、`idle` 记录、无 `sessionID` 的 assistant 消息），这些形状本身来自 run-05 的**真实**证据，但**行为**仍是替身的。

---

## 6. 口径与限制（不变的部分）

- 「替换测试通过」**不等于**真实多 Agent 能力通过；本包**不**代表 B1-S1 验收完成。
- 「权限规则被存下」**不等于**「权限已生效」；本包**未**做工具回合负例。
- 「回答条数」**不等于**「上游请求次数」。
- 本轮**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、用户会话盘点 0、Desktop 注册 0**。
- 本轮**无** git 写入/提交/push/发布/部署/生产访问；未读写 native lab 及其 9/4 账本；未改写 run-01…run-05 的账本与原始 evidence/journal。
- 未新增或升级任何外部依赖（只加了工作区内的 `@maef/orchestrator` 链接）。
- `release.required_task_ids` **未**扩大；`B1-S1` 保持 blocked/blocked。
- 根 `schemas/` 仍是唯一权威；信封带显式 `schema_version: "0.1.0"`，遇到其它版本失败关闭。

---

## 7. 未关闭项（下一轮真实运行才能关闭）

| 项 | 为什么本轮关不掉 |
| --- | --- |
| 真实三角色闭环在真实 2.3.0 上的等价证据 | 本包禁止真实原生调用（真实 Session 创建、真实提示、模型/API 调用） |
| 模型是否真的按意图/报告 JSON 契约作答 | 需真实模型 |
| `deny-all` 的真实拦截 | 需**独立**的工具回合负例（另需签发） |
| 实际账户扣减 | 需真实计费读数 |
| 原生持久数据实例身份（BR-08） | 需真实实例证据 |

---

## 8. 下一次真实三角色无工具互操作的**确切命令**与预算候选

### 8.1 预算候选的来历

合成闭环观测到的**完整派发序列是 5 次**：

| 序号 | 来源 | 目标 | 内容 |
| --- | --- | --- | --- |
| 1 | 契约 | orchestrator | 人类写的任务原文 |
| 2 | orchestrator | builder | Builder 的指派 |
| 3 | 控制消息 | orchestrator | Builder 的报告正文 |
| 4 | orchestrator | guardian | Guardian 的指派（带 Builder 的真实报告正文） |
| 5 | 控制消息 | orchestrator | Guardian 的报告正文 → 收口 |

- **最低预算 = 5**（恰好覆盖观测到的序列，无任何余量）。
- ~~**建议预算候选 = 6**（5 次 + 1 次返工余量）。这是**从实际派发序列算出的**，不是沿用历史数字。~~ **（2026-11-17 更正：不成立）** 多 1 次只是多**一次派发**，不足以走完一轮返工（Builder 返工 → Orchestrator 再分派 → Guardian 再审 → 最终汇总＝**再 4 次**）。正确的候选是：**严格 5**（缺陷即暂停）或 **9**（允许一轮返工）。
- 预算按**派发次数**计，跨重启不重置；耗尽即暂停 `budget_exhausted`，不静默继续。

### 8.2 隔离 provider 配置（2026-11-17 更正：run-05 已证明的真实形状 + 负责人本轮指定的模型）

```json
{
  "$schema": "https://opencode.ai/config.json",
  "providers": {
    "minimax-cn-coding-plan-go": {
      "name": "MiniMax Token Plan-GO",
      "canonical": "minimax-cn-coding-plan",
      "env": ["MINIMAX_API_KEY_GO"],
      "settings": { "apiKey": "<env interpolation of MINIMAX_API_KEY_GO>" },
      "models": { "MiniMax-M3.1-Flash": {} }
    }
  }
}
```

（`canonical` **必须**指向内置 id `minimax-cn-coding-plan`；自指即 run-04 的失败根因，本包的前置检查会拒绝它。顶层是 **`providers`**（复数），`settings.apiKey` 是**字符串插值**（真实文件里该行的值是 `{env:MINIMAX_API_KEY_GO}`，此处写成占位文字是因为仓库的固定安全门禁会把 `apiKey` 的任何 ≥12 字符字面量值报成「potential credential literal」；**不含任何密钥字面量**）。模型按负责人本轮指示改为 **MiniMax-M3.1-Flash**。）

### 8.3 配置文件（`work-loop.config.json`）

```json
{
  "base_url": "http://127.0.0.1:51999",
  "password_env": "OPENCODE_SERVER_PASSWORD",
  "project_dir": "F:/projects/MAEF",
  "provider_id": "minimax-cn-coding-plan-go",
  "model_id": "MiniMax-M3.1-Flash",
  "provider_config_path": "F:/projects/MAEF/build/native-work-loop/config/opencode.json",
  "team_key": "maef-b1-real-loop-01",
  "task_ref": "task-b1-real-loop-01",
  "project_ref": "project-b1-real-loop-01",
  "task_input": "写出该任务的三个验收场景，不做任何别的事。",
  "run_dir": "F:/projects/MAEF/build/native-work-loop/run",
  "core_store_id": "<core store id>",
  "core_epoch": "<core execution epoch>",
  "policy": { "files": [], "commands": [], "network": [] },
  "scope": {
    "budget": 5,
    "wall_clock_ms": 600000,
    "request_timeout_ms": 10000,
    "directory": "F:/projects/MAEF",
    "provider_id": "minimax-cn-coding-plan-go",
    "model_id": "MiniMax-M3.1-Flash",
    "deny_all": true
  }
}
```

### 8.4 命令

```
# 1) 由负责人启动隔离实例（不在本包范围内）
#    实例口令由负责人导出为 OPENCODE_SERVER_PASSWORD，模型凭据导出为 MINIMAX_API_KEY_GO

# 2) 一条命令，跑完三角色闭环
maef work-loop start --config F:/projects/MAEF/build/native-work-loop/work-loop.config.json

# 3) 事后读状态（不需要运行时）
maef work-loop status --run-id <上一步输出的 run_id> --run-dir F:/projects/MAEF/build/native-work-loop/run
```

**本包不自行发起这一步**：真实实例启动、真实 Session 创建、真实提示、真实模型调用都在本包的禁止清单里；需负责人另行签发（含预算、实例、目录、权限策略与有效期）。

### 8.5 这一轮真实运行要盯的四件事

1. 三个 Session 是否真的是三个**独立顶层** Session（`nativeProof.topLevel`）；
2. Guardian 是否**真的**收到原始任务 + Builder 的**实际**报告正文（不是只有 id）；
3. 宿主是否**没有**代写任何判断（报告正文 == 会话里的 assistant 消息）；
4. `deny_all: true` 时**没有**任何工具回合发生 —— 若发生工具回合，说明 deny 未生效，须记 unknown 而非「已拦截」。

---

## 9. 落点清单（受影响路径）

**新增**：
`packages/maef-adapter-opencode/src/work-loop-port.ts`、`packages/maef-adapter-opencode/src/team-gateway.ts`、
`packages/maef-adapter-opencode/tests/work-loop-port.test.ts`、`packages/maef-orchestrator/tests/team.test.ts`、
`packages/maef-cli/src/work-loop-commands.ts`、
`tests/fixtures/native-service.ts`、`tests/integration/work-loop-native.test.ts`、`tests/integration/work-loop-cli.test.ts`、
`schemas/work-loop-envelope.schema.json`、`examples/work-loop-envelope.json`、
`docs/reviews/MAEF-native-work-loop-adapter-result.md`（本文件）

**修改**：
`packages/maef-orchestrator/src/{protocol,port,attribution,types,store,team,service}.ts`、
`packages/maef-orchestrator/src/index.ts`、
`packages/maef-adapter-opencode/src/index.ts`、`packages/maef-adapter-opencode/package.json`、`packages/maef-adapter-opencode/tsconfig.json`、
`packages/maef-cli/src/{cli,index}.ts`、`packages/maef-cli/package.json`、`packages/maef-cli/tsconfig.json`、
`vitest.config.ts`、`pnpm-lock.yaml`、
`.sop/tasks.json`、`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`docs/PROJECT_STATUS.md`

---

## 10. 复核点

本包停在复核点。负责人需要决定：

1. 是否认可 A 节条件 1–8 的实现与合成证据；
2. 是否签发**下一次真实三角色无工具互操作**（第 8 节的命令与预算候选 6）；
3. 是否另行签发**工具回合负例**（`deny-all` 的真实拦截），或接受该项继续记 unknown；
4. 是否把本包纳入 B1 的原生证据基线。

在负责人给出上述决定前：**不**启动真实运行、**不**改 release 必需列表、**不**动 `B1-S1` 状态、**不**提交或发布。
