# B1-S1-V 正式合同：最小可核验成果交接（F-02 最小面）

日期：2026-11-19。状态：**待负责人批准**。批准前不得开工、不得开新一轮、不得签发批准记录。

- 任务编号：`B1-S1-V`（任务账本 `.sop/tasks.json`）
- 需求依据：`docs/requirements/MAEF-followup-backlog.md` 的 **F-02（可核验的成果交接）**；负责人 2026-11-19 已确认「下一张优先 F-02 最小成果交接」并同意实现顺序 **V → T → U → 批次验证**。
- 验收依据（负责人 2026-11-19 定）：**交付物是否符合需求**。本卡的「需求」＝ F-02 及其在 `docs/plans/2026-11-19-project-continuation-mechanism.md` 第八节写定的最小字段集合。
- 机制依据：同文第七节（低风险五条规则）、第十一节（三层模型）、第十一节 11.4（批次计划模板）；`.sop/docs/risk.md` 的 `R-FIX-36`、`R-FIX-37`。

---

## 0. 这张卡要解决什么（可核对的现状）

现行报告契约 `schemas/work-loop-report.schema.json` 的必填只有 `schema_version`、`run_id`、`dispatch_id`、`role`、`outcome`、`summary`；`artifacts` 与 `findings` 是**可选的自由文本数组**。因此一次交付**不可核对**五点（run-12 的真实交付体已逐字引用在机制文档 8.1）：

1. 没有版本标识 → 无法核对复核方读到的是不是**同一份字节**；
2. `artifacts` 只是字符串 → 无法核对它真的存在、真是本轮产物；
3. 没有对应 AC → 无法核对「这次交付对应哪条验收条件」；
4. 没有结构化测试证据 → 「11 条命令退出码全 0」只是散文，无法核对哪条命令覆盖了哪个改动；
5. 没有「限制/未决项」 → run-12 里白名单 11 条命令**实跑 9 条**、两条 `git` 只看输出没跑，这件事今天只能藏在散文里。

本卡把这五点变成报告体的最小结构，并让**缺必填字段的报告在宿主侧被拒**（错误原文固定，随版本固定），使「缺材料」与「有缺陷」两类问题不混在一起。

---

## 1. 字段定义（合同正文，逐字约束）

### 1.1 报告体（`schema_version = "0.2.0"`）

必填（在**宿主侧**按版本强制，缺失即拒收）：

| 字段 | 类型 | 约束 |
|---|---|---|
| `schema_version` | string | `"0.2.0"` |
| `run_id` / `dispatch_id` / `role` / `outcome` / `summary` | 同 0.1.0 | 不变 |
| `artifacts` | array | **≥ 1 项**；每项必须是对象（0.1.0 的字符串形式在 0.2.0 下**不被接受**） |
| `ac_refs` | array of string | **≥ 1 项**；每项是 AC 编号（如 `AC-013`）或需求编号（如 `F-02`） |
| `test_evidence` | array | 数组本身**必填**（可为空数组＝本任务没有可复跑的命令）；每项 `{command, exit_code, covers[]}` |
| `limitations` | array of string | 数组本身**必填**（可为空数组＝明确声明「无限制」）；写「未跑的命令 / 未目视 / 未联网 / 未验的部分」 |
| `open_items` | array of string | 数组本身**必填**（可为空数组＝无未决项）；写未决事项及其归属 |

可选：`session_id`（沿用 0.1.0 语义）、`findings`（沿用：缺陷描述）。

`artifacts[]` 元素：

```json
{ "kind": "file", "path": "packages/maef-gui/src/progress-view.ts",
  "version": "sha256:9f2c…", "digest": "9f2c…" }
```

| 子字段 | 必填 | 约束 |
|---|---|---|
| `kind` | 是 | `enum: ["file","dir","test","other"]` |
| `path` | 是 | 项目根相对路径，`minLength 1`、`maxLength 512`；`kind=file` 时必须是**本轮写面内**的相对路径 |
| `version` | 是 | 自由文本 `maxLength 200`；**推荐**写 `sha256:<摘要>`，使「同一版本」可被机器核对 |
| `digest` | 否（但 `kind=file` 时**建议必填**） | 64 位小写十六进制 |

`test_evidence[]` 元素：`{ "command": "<整串命令>", "exit_code": <整数>, "covers": ["<被覆盖的改动或 AC>"] }`；`covers` 可为空数组。

### 1.2 兼容规则（硬性）

- **0.1.0 报告仍必须可读**：历史运行（run-01…run-12）的报告体、快照与运行导出**不得因为本卡而无法校验**。因此报告 schema 的 `schema_version` 取 `enum ["0.1.0","0.2.0"]`，`artifacts` 元素类型取 `["string","object"]`（0.1.0 的字符串形态仍合法）。
- **版本相关的必填性由宿主侧代码强制**（`packages/maef-orchestrator/src/contracts.ts` 的 `checkReport`），不靠 schema 的条件关键字——原因见 §2.1 的 D1。
- 0.1.0 与 0.2.0 的报告**可以在同一运行里共存**（例如旧轮次的报告与新轮次的报告），宿主按各自版本处理。

### 1.3 固定的错误原文（拒收时逐字一致）

宿主拒收一份 0.2.0 报告时，`pauses.known_state` 的文本必须与下列模板一致（`<role>` 与缺失字段按实际替换）：

```
the <role> did not answer with a report: $.<field> the required property is missing
```

- `<role>` ∈ {`builder`, `guardian`}；
- `<field>` ∈ {`artifacts`, `ac_refs`, `test_evidence`, `limitations`, `open_items`}；
- 多个字段缺失时按上述顺序以 `; ` 连接；
- `artifacts` 元素形状错误时追加：`$.artifacts[0].path the required property is missing`（同一体积规则）；
- 0.1.0 报告的拒收文本**保持现状不变**（`the body is not a JSON object` 等）。

**这些原文必须写进测试断言**（`packages/maef-orchestrator/tests/contract.test.ts`），任何改动都要改测试、改合同、重新取批准。

---

## 2. 实现方式（已核实的约束，不是偏好）

### 2.1 D1：为什么**不**新增第二个 schema 文件

- MAEF 的验证器只实现一组关键字白名单（`packages/maef-orchestrator/src/schema.ts` 的 `SUPPORTED_KEYWORDS`）：`type, const, enum, properties, required, additionalProperties, items, minItems, maxItems, minimum, maximum, minLength, maxLength, pattern, format, $ref, $defs, definitions`。**没有 `oneOf` / `anyOf` / `if-then`**，未实现的关键字会直接报错（`the schema keyword … is not implemented`）。
- `schemas/work-loop-run.schema.json` 通过 `$ref: "work-loop-report.schema.json"` 嵌入报告体；运行导出（`service.exportRun`）会用它校验。若把 0.2.0 拆成新文件，`$ref` 只能指向一个，`oneOf` 又不可用 ⇒ **0.2.0 的报告体在运行导出时无法通过校验**。
- 因此采用：**一个报告 schema 文件 + `schema_version` 枚举 + 宿主侧版本化必填检查**。这同时满足「0.1.0 仍可读」与「0.2.0 缺字段被拒」。

### 2.2 D2：envelope 契约必须同步（协议面版本化）

- `schemas/work-loop-envelope.schema.json` 的 `$defs/report` 把 `artifacts` 定义为字符串数组；宿主把报告内容交给其它角色时用的正是它（`service.contentOfReport` 当前把对象压成 `"[object Object]"`）。本卡必须让 envelope 承载**结构化成果**，否则「读到同一版本」在跨角色交接处就断了。
- 后果：`envelope` 的 `schema_version` **0.4.0 → 0.5.0**，`packages/maef-orchestrator/src/protocol.ts` 的 `ENVELOPE_SCHEMA_VERSION` 同步，示例 `examples/work-loop-envelope.json` 同步。
- **不做**的事：不改 `work-loop-intent.schema.json`（intent 面不变）、不改 `work-loop-run.schema.json`（其 `$ref` 指向被改的报告 schema，自动跟随）、不改 `policies/coding-team.json`（该资产只按名引用权威 schema，不维护第二份 schema ⇒ **基线摘要与版本不变**，运行绑定不受影响）。

### 2.3 D3：角色必须被告知 0.2.0 的必填集合（否则角色交不出来）

- 角色收到的 `role_profile.output_contract.required_fields` 由宿主从 schema 的 `required` 组装（`protocol.ts`）。若报告 schema 的 `required` 只保留 0.1.0 的集合，**角色看不到新字段**，会在第一次交付就被拒 ⇒ 反复拒收烧预算。
- 因此宿主必须按**交付版本**注入必填集合：0.2.0 时注入 `schema_version, run_id, dispatch_id, role, outcome, summary, artifacts, ac_refs, test_evidence, limitations, open_items`，并在 `output_contract.document` 中给出 0.2.0 的字段说明。
- 任务书（run 的 `task_input`）**同时**逐字段写明要求（双保险；宿主组装不是唯一依赖）。

---

## 3. 改动白名单（**范围变化**，须负责人批准后才生效）

### 3.1 MAEF 团队（Leo/Morgan）的写面（13 项）

| # | 文件 | 改动性质 |
|---|---|---|
| 1 | `schemas/work-loop-report.schema.json` | `schema_version` 枚举化；新增 `artifacts` 对象形态与 `ac_refs`/`test_evidence`/`limitations`/`open_items` |
| 2 | `schemas/work-loop-envelope.schema.json` | `$defs/report` 同步结构化成果；`schema_version` 0.4.0→0.5.0 |
| 3 | `packages/maef-orchestrator/src/contracts.ts` | 版本化必填检查 + **固定错误原文** + `checkReport` 扩展 |
| 4 | `packages/maef-orchestrator/src/protocol.ts` | `ENVELOPE_SCHEMA_VERSION` 0.5.0；`output_contract` 注入 0.2.0 必填集合 |
| 5 | `packages/maef-orchestrator/src/service.ts` | `contentOfReport` 透传结构化成果；缺字段 → 拒收并 `pause(reason="invalid_report")`；快照/导出同步 |
| 6 | `packages/maef-cli/src/work-loop-commands.ts` | 快照 `progress.json` 输出新字段（结构化 artifacts / ac_refs / test_evidence / limitations / open_items） |
| 7 | `packages/maef-orchestrator/tests/contract.test.ts` | 版本化必填、错误原文断言、0.1.0 兼容回归 |
| 8 | `packages/maef-orchestrator/tests/workflow.test.ts` | 拒收→暂停→（人工决定）→继续的流程断言 |
| 9 | `packages/maef-cli/tests/progress-snapshot.test.ts` | 快照字段断言 |
| 10 | `tests/integration/work-loop-progress.test.ts` | 面板只读面与新字段的集成断言 |
| 11 | `examples/work-loop-report.json` | 正例夹具（0.2.0）与 0.1.0 兼容例 |
| 12 | `examples/work-loop-envelope.json` | 夹具同步到 0.5.0 与结构化成果 |
| 13 | `scripts/validate-kit.py` | 覆盖新结构的负例变异（缺 `path`、错 `kind`、错 `exit_code` 类型等） |

### 3.2 宿主侧文档面（**不属于团队写面**，由宿主在轮次结束后写）

`docs/requirements/MAEF-followup-backlog.md`（F-02 条目）、`docs/plans/2026-11-19-project-continuation-mechanism.md`、`.sop/tasks.json`、`.sop/docs/risk.md`、`docs/PROJECT_STATUS.md`、`docs/handoffs/MAEF-first-coding-run-handoff.md`、本合同文件。

### 3.3 禁区（**本卡不得触碰**，触碰即停止）

`packages/maef-adapter-opencode/**`、`plugins/maef-desktop-panel/src/core-access.ts`、`plugins/maef-desktop-panel/src/main.ts`、`packages/maef-gui/src/render-progress.ts`、`packages/maef-orchestrator/src/store.ts`、`packages/maef-orchestrator/src/types.ts`、`packages/maef-orchestrator/src/index.ts`、`packages/maef-gui/src/progress-view.ts`、`plugins/maef-desktop-panel/**`、`policies/coding-team.json`、`schemas/work-loop-intent.schema.json`、`schemas/work-loop-run.schema.json`、`schemas/approval.schema.json`、`examples/` 中除上表两项以外的文件、`.sop/**`、`docs/**`、`scripts/` 中除上表一项以外的文件。

> 若实现发现**必须**触碰禁区（例如 `store.ts` 必须改才能持久化新字段），**停止并用 `pause` 说明缺口**，由负责人决定是否扩范围；不得自行放宽。

### 3.4 只读面

项目根内除写面外的一切（既有规则）+ 明确新增可读：

- `docs/requirements/MAEF-followup-backlog.md`（F-02 条目原文）
- `docs/plans/2026-11-19-project-continuation-mechanism.md`（第七/八节：口径与 F-02 最小面）
- `docs/plans/2026-11-19-B1-S1-V-contract.md`（本合同的只读投影）
- `build/three-role-live/run-12/evidence/*.json`（run-12 的真实交付体与暂停记录，只读）

---

## 4. 命令白名单（整串匹配，共 9 条）

1. `pnpm exec vitest run packages/maef-orchestrator/tests/contract.test.ts`
2. `pnpm exec vitest run packages/maef-orchestrator/tests/workflow.test.ts`
3. `pnpm exec vitest run packages/maef-orchestrator/tests/recovery.test.ts`
4. `pnpm exec vitest run packages/maef-cli/tests/progress-snapshot.test.ts`
5. `pnpm exec vitest run tests/integration/work-loop-progress.test.ts`
6. 上述五条的合并跑
7. `pnpm exec tsc -b tsconfig.build.json`
8. `python scripts/validate-kit.py`
9. `pnpm exec vitest run packages/maef-orchestrator/tests/progress.test.ts`

> 已核实：`packages/maef-orchestrator/tests/` 下不存在 `service.test.ts`（现有 16 个测试文件，含 `contract`/`workflow`/`recovery`/`progress`/`store` 等）；清单里不列不存在的命令，也不得临时换成未列出的命令。

> **整串匹配**：不得拼接、不得加参数、不得换目录、不得改写。团队需要跑的命令不在清单里 ⇒ 用 `pause` 说明，由负责人另行批准；不得自行放宽。

---

## 5. 资源上限（本轮）

| 项 | 值 | 依据 |
|---|---|---|
| 写面 | 13 个文件（§3.1） | 本卡范围 |
| 只读面 | 项目根其余 + §3.4 四项 | 既有规则 |
| 命令 | 9 条（§4） | 本卡 |
| 网络 | **0** | 常设约束 |
| 模型 | 与现运行同源同模型（`minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed`），**不得换模型** | 常设约束 |
| 凭据 | 只走 `MINIMAX_API_KEY_GO`，不得读其它凭据、不得把凭据写进任何产物 | 常设约束 |
| 派发预算 | **20**（每次派发计 1） | 负责人 2026-11-19 定的「每张任务 20 派发」 |
| 墙钟 | **3 小时**（建议值，比 run-12 的 90 分钟宽；理由见 §7.2） | 本卡建议，须负责人确认 |
| 端口 | **新端口**（建议 52280 / 52380），不得复用已用端口，不得跨批次复用 | 常设约束 |
| 标识 / 尝试账本 / 批准记录 | **全部新**（新 `run_id`、新尝试账本、新批准记录，绑定该轮 `package_digest` 与本白名单） | 常设约束 |
| 成本 | 沿用现行模型与额度 | 常设约束 |

---

## 6. 验收方式与判据

### 6.1 验收方式

按负责人 2026-11-19 已采纳的**低风险五条规则**逐条判定：

| 规则 | 本卡是否满足 | 结论 |
|---|---|---|
| ① 不改 MAEF 控制机制（权限/预算/状态机/批准记录/凭据路径） | 满足 | — |
| ② 不改协议/schema 的必填结构 | **不满足**（改的就是报告与 envelope 的必填结构） | — |
| ③ 不引入新依赖、不改锁文件 | 满足 | — |
| ④ 无不可逆外部动作 | 满足 | — |
| ⑤ 改动可回退且有明确还原点 | 满足 | — |

⇒ **本卡判定为「需人工验收」**（命中规则 ②）。判定由 Morgan 在开工时按现场证据复核并**留痕**（判定人、依据哪几条、结论）；若 Morgan 依据现场证据改判，须写明改判理由。本卡由**负责人**验收通过后，`B1-S1-U` 才允许依赖它进入实现。

### 6.2 验收判据（事实级）

| # | 判据 | 取证 |
|---|---|---|
| A1 | 0.2.0 报告缺 `artifacts`/`ac_refs`/`test_evidence`/`limitations`/`open_items` 任一 ⇒ **宿主侧拒收**，且暂停记录的原文与 §1.3 逐字一致 | 契约测试断言 + 真实运行记录 |
| A2 | 0.1.0 报告**仍被接受**；run-12 的历史报告与运行导出**仍能通过校验**（回归） | 契约测试 + 历史运行导出复核 |
| A3 | 角色收到的 `output_contract` 含 0.2.0 必填集合与字段说明（不靠任务书单点依赖） | 信封快照（真实运行抓取） |
| A4 | 跨角色交接里成果**保持结构**（`artifacts[].path/version` 不被压成字符串） | 信封快照 + 快照 JSON |
| A5 | 快照 `progress.json` 含新字段结构；面板**只读**边界不变（仍只读 `<项目根>/.maef/work/progress.json`） | 快照 + 面板测试 |
| A6 | 真实运行中 Leo 交出合规 0.2.0 报告 ⇒ Claire 的复核**读到同一版本**（`artifacts[].version`/`digest` 可定位到文件） | 两次信封 + 宿主侧摘要复算 |
| A7 | 宿主侧独立复核：本轮改动文件**恰好**落在写面 13 项内、越界 0、禁区未动、`AGENTS.md` 逐字复原、端口释放 | mtime 基线 + 字节核对（宿主侧，不依赖团队自述） |
| A8 | §4 的命令由**宿主侧独立复跑**，退出码全 0（含 `validate-kit.py`） | 宿主侧复跑记录 |
| A9 | 交付里 `limitations`/`open_items` 如实写明未做的事（对照 run-12 的真实缺口：白名单 11 条实跑 9 条、2 条 git 未跑、未目视） | 交付体逐字核对 |

### 6.3 证据要求

- 本轮运行证据 JSON（沿用 run-12 的 24 步体例：每步 ok/refused/耗时，**不含任何凭据**）；
- 运行库导出（`runs` / `intents` / `reports` / `dispatches` / `pauses` / `events`）；
- 快照 `progress.json`（含 `written_at`）；
- `package_digest`、批准记录与其绑定关系；
- mtime 基线与越界核对表；
- 宿主侧命令复跑的逐条退出码；
- 本卡在 `.sop/tasks.json` 与 `.sop/docs/risk.md` 的状态更新。

---

## 7. 停止条件与不做的事

### 7.1 停止条件（分层，命中即停，保留现场，不重跑、不扩权）

| 层级 | 条件 | 动作 |
|---|---|---|
| 任务级 | 同一处返工 **≥ 2** 次；结果未知；需人工验收而人未验收；出现范围外动作 | 停：保留现场，汇报（已完成/未完成/需要什么决定） |
| 批次/组级 | 派发预算 ≥ **70%** ⇒ 汇报；≥ **100%** ⇒ 停；需扩权/改需求/加预算 | 停并等负责人决定 |
| 协议级 | 实现发现必须触碰 §3.3 禁区 | `pause` 说明缺口，等负责人 |

### 7.2 关于墙钟（本卡建议 3 小时的理由）

run-12 的墙钟是 90 分钟，而「Morgan 组织 → Leo 交付 → Claire 独立复核 → Morgan 收口」实测约 17 分钟，且**一旦某一步要求人决定**（例如 Claire 的报告被判无效、需要人来定），剩余时间不足以走完「人决定 → 回到 MAEF → 继续」。本卡建议 **3 小时**，让「拒收 → 暂停 → 人决定 → 继续」这条路径在真实运行里可被走完。**这是建议值，须负责人确认。**

### 7.3 本卡明确不做

- 不做批次层、跨任务自动续做、批准记录批量化（属 `B1-S1-U`）；
- 不做「人的决定」产品入口（属 `B1-S1-T`）；本卡的「拒收→暂停」用现有 `pause` 语义；
- 不改协议动作枚举（`dispatch/pause/summarize` 不变）、不改 intent schema；
- 不改 `policies/coding-team.json`（基线摘要与版本不变）；
- 不改面板 UI（`progress-view.ts`、`render-progress.ts` 不在本卡写面；面板如何展示新字段由后续卡处理）；
- 不注册桌面插件、不写 `~/.maef/panel-scope.json`；
- 不做 Git 写入（不 add/commit/push）、不发布、不部署、不访问生产；
- 不升级依赖、不改锁文件（依赖门禁仍红：`R-FIX-04` 由本轮批准记录承担）；
- 不代签人工验收、不自签批准、不签发风险例外。

---

## 8. 与后续卡的关系

- `B1-S1-T`（人的决定入口）：本卡的「缺必填字段被拒 → `pause`」会制造更多「需要人决定」的节点 ⇒ T 的入口是本卡的直接下游。
- `B1-S1-U`（批次续做）：本卡提供跨任务可核验的成果面（GAP-11-6），是 U 的硬前提；U 依赖本卡**先**由人验收通过。
- 两任务批次验证（机制文档第三节，A1–A7）：在 V、T、U 都落地后进行。

---

## 9. 本卡自带的风险登记（开工前写入 `.sop/docs/risk.md`）

- **`R-FIX-38`（报告契约升级可能让历史运行无法再校验）**：缓解＝`schema_version` 枚举化 + 0.1.0 保持可读 + 回归测试 A2；**未缓解前不得改 schema**。
- **`R-FIX-39`（角色收不到 0.2.0 的必填集合 ⇒ 首次交付被拒、反复烧预算）**：缓解＝D3 的宿主侧注入 + 任务书逐字段写明 + 固定错误原文让失败可诊断。
- **`R-FIX-40`（`digest` 复算不一致 ⇒ 误判「同一版本」失败）**：缓解＝宿主侧复算**只覆盖本轮写面内、本轮实际改动的文件**，不一致时如实呈报而**不自动拒收**；`digest` 保持可选。

---

## 10. 负责人需要批准的内容（一句话版）

> 批准本卡的**范围变化**（改 `schemas/work-loop-report.schema.json`、`schemas/work-loop-envelope.schema.json`、`packages/maef-orchestrator/src/{contracts,protocol,service}.ts`、`packages/maef-cli/src/work-loop-commands.ts`、4 个测试文件、2 个示例夹具、`scripts/validate-kit.py` 共 13 个文件）、9 条命令白名单、网络 0、模型同源、派发预算 20、墙钟 3 小时、新端口、新标识、新尝试账本、新批准记录，以及 §1 的字段定义与 §1.3 的固定错误原文。

批准记录另按轮次单独签发（绑定该轮 `package_digest` 与上述范围），**不得由助手自签**。
