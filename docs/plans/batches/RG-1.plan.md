# RG-1 需求组记录与批次计划（过渡形态）

需求组 id：`RG-1`；名称：**交付清楚**（F-02 可核验的成果交接 ＋ B1-S1-S 交付的独立复核收口）。

日期：2026-11-19。**这是负责人一次批准的需求组记录，不是执行授权的执行件。** 每张任务仍各自开轮次、各自签发批准记录（绑定该轮 `package_digest` 与范围）。

> **形态说明（必读）**：本文是**过渡形态**。产品里还没有「需求组级批准记录」这个对象——现行批准记录按 run 绑定（`scope: "run-12"`、`package_digest`、`accepted_risks`），这是 **GAP-11-5**，要等 `B1-S1-U` 才产品化。因此本文用**文档 + 摘要**承载需求组级的批准内容，宿主在每张任务派发前按第 6 节逐条核对；协议扩展留到验证成立之后。

---

## 1. 批准（负责人 2026-11-19，逐字）

> 「批准 T1 合同，A，确认」

- `approved_by`：用户（MAEF 项目负责人）
- `approved_at`：2026-11-19（答复时刻）
- `expires_at`：2026-11-26（建议 7 天；到期即整组暂停，等负责人决定是否延长）
- 批准范围：**本组的需求、范围并集、预算、验收依据、停止条件、风险例外一次绑定**；组内每张任务**不再单独签批**，但每张任务仍各自开轮次并签发绑定该轮摘要的批准记录。

## 2. 本组的需求

| 需求 | 内容 | 依据 |
|---|---|---|
| `F-02` | 可核验的成果交接：交付含实际成果/产物引用、版本、对应 AC、测试证据、限制、未决项；缺材料不验收 | `docs/requirements/MAEF-followup-backlog.md` |
| `B1-S1-S`（收口） | run-12 已交付的 9 个文件需要一个**独立复核结论**才算收口 | 任务账本 `B1-S1-S`（run-12 停在 `paused`/`invalid_report`） |

**验收依据（负责人 2026-11-19 定）**：**交付物是否符合需求**。任务级内部核查与批次末统一验收**同一依据**。

## 3. 范围并集（RG-1 的上限；每张任务只能取子集）

**写面（并集）**：

- `build/three-role-live/run-13/evidence/**`（EB-01）
- `schemas/work-loop-report.schema.json`、`schemas/work-loop-envelope.schema.json`（EB-02）
- `packages/maef-orchestrator/src/{contracts,protocol,service}.ts`（EB-02）
- `packages/maef-cli/src/work-loop-commands.ts`（EB-02）
- `packages/maef-orchestrator/tests/{contract,workflow}.test.ts`、`packages/maef-cli/tests/progress-snapshot.test.ts`、`tests/integration/work-loop-progress.test.ts`（EB-02）
- `examples/work-loop-report.json`、`examples/work-loop-envelope.json`、`scripts/validate-kit.py`（EB-02）

**只读面**：项目根内除写面外的一切；另加 `build/three-role-live/run-12/**`、`build/three-role-live/run-13/**`、`plugins/maef-desktop-panel/tests/fixtures/**`、`assets/team-avatars/cartoon-v1/**`。

**命令（并集 13 条；每张任务只用自己那份）**：

- EB-01（11 条，与 run-12 相同）：`vitest` 单文件 ×5、合并跑、`tsc -b`、插件 typecheck、插件 build、`git status --short`、`git diff --stat`。
- EB-02（9 条，见 `docs/plans/2026-11-19-B1-S1-V-contract.md` 第 4 节）：orchestrator 契约/流程/恢复 ×3、CLI 快照、集成进度、`tsc -b`、`validate-kit.py`、orchestrator 进度。

**网络 0；模型同源同模型；凭据只走 `MINIMAX_API_KEY_GO`。**

## 4. 预算（派发次数是硬约束）

| 层级 | 上限 | 说明 |
|---|---|---|
| 每张任务 | 20 派发 | EB-01 与 EB-02 各自 20 |
| 每个执行批次 | 20 派发 | |
| 需求组 | **40 派发** | 达 70%（28）由 Morgan 汇报；达 100% 整组暂停 |

模型用量与墙钟是另外两种预算，分别计数。墙钟：**EB-01 = 3 小时**（负责人确认）；EB-02 的墙钟在它自己的轮次批准里定（建议同样 3 小时）。

## 5. 执行批次（**由 Morgan 切分，切分理由必须记录**）

| EB | 任务 | 范围子集 | 验收方式 | 状态 |
|---|---|---|---|---|
| EB-01 | run-13：Leo 交付自证 → Claire 独立复核 run-12 的 9 个文件 → Morgan 收口（**顺序由协议闸门强制**：`checkStage` 禁止 Guardian 在 Builder 交付前被派发，`checkClosure` 要求 Builder `delivered` ＋ Guardian `approved` 且 Guardian 的 `prior_reports` 含 Builder 的报告 ⇒ 不能「首派 Claire」） | 仅 `build/three-role-live/run-13/evidence/**` | 内部核查（Guardian 独立复核 ＋ Morgan 判定）＋ 宿主侧独立复核 | **待 Morgan 在派工指令里给出切分理由**（run-13 的第一次派工） |
| EB-02 | run-14：实现 F-02 最小成果交接（`B1-S1-V`，13 项写面） | 第 3 节写面里的 13 项 | **需人工验收**（命中低风险规则 ②：改协议/schema 必填结构） | 待 run-13 收口后开 |

**切分理由与任务清单**由 Morgan 在 EB-01 的第一次派工指令里给出，宿主取原文落到 `docs/plans/batches/RG-1-EB-01.plan.md`（**不得由宿主代写理由**）。

## 6. 宿主在每张任务派发前必须核对（失败关闭）

1. 该任务的**范围子集 ⊆ 该 EB 的范围 ⊆ RG 的并集范围**；
2. 该任务的**派发预算未超**，且 `Σ task.budget ≤ eb.budget ≤ rg.budget`；
3. 任务依赖**无环**；
4. `acceptance = human_required` 时必须写明 `human_acceptance_reason`；
5. `expires_at` 未过期；
6. 摘要与本组批准记录**绑定一致**。

任一不满足 ⇒ **拒绝派发**。

## 7. 停止条件

| 层级 | 条件 | 动作 |
|---|---|---|
| 任务 | 返工 ≥ **2** 次；结果未知；判定为需人工验收而人未验收；出现范围外动作 | 停：保留现场，汇报（已完成/未完成/需要什么决定） |
| 执行批次 | 该 EB 派发用尽；需要扩权/改需求/加预算；模型或额度不可用且无可信恢复信号 | 该 EB 暂停并汇报，**不自动跳过继续** |
| 需求组 | 总派发 ≥ 40 或 ≥ 100%；有效期到期；风险例外失效；出现需人决定的例外 | **整组暂停**，等负责人决定 |

## 8. 风险例外与依赖例外

- `accepted_risks`：`R-FIX-01`、`R-FIX-08`（组内一次绑定，每张任务继承）。
- `dependency_exception`：`R-FIX-04`（依赖门禁红；不升级依赖、不改锁文件）。
- **不接受的例外**：扩权限、改需求、超预算上限、Git 写入、发布/部署、插件注册、`~/.maef/panel-scope.json`、代签人工验收。

## 9. 本组**不闭合**的历史未决项（不因本组收口而自动闭合）

- `R-FIX-29`（真实 Desktop 目视未做）、`R-FIX-30`（矮面板裁切）、`R-FIX-31`、`R-FIX-33`（快照 rename EPERM，根因未确认）、`R-FIX-34`/`R-FIX-35`/`R-FIX-36`/`R-FIX-37`（设计期风险，尚未成为现实）、`R-FIX-38`/`R-FIX-39`/`R-FIX-40`（T1 自带风险）、`R-FIX-41`（阶段闸门把「复核」绑在同一 run 的 Builder 交付上，收口轮每轮都要靠任务书绕开）。

## 10. 批准记录（负责人一次批准的内容，逐字在此）

```
批准 T1 合同，A，确认
```

- 「A」＝ run-12 收口方案 A：**开 run-13**（新标识 / 端口 / 尝试账本 / 批准记录），任务＝让 Claire 对 run-12 已交付的文件做独立复核，墙钟 3 小时。
- 「确认」＝ 确认 **T1 合同**（`docs/plans/2026-11-19-B1-S1-V-contract.md`）**与墙钟 3 小时**。
