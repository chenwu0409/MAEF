# MAEF Coding 团队底座 0.3（**草案，未批准**）：编排者职责里的阶段规则与返工上限

**状态**：**草案**。本稿**不是**已批准的规范正文，`policies/coding-team.json` **没有**被改动（现在仍是 0.2.0）。批准是负责人的决定（`R-FIX-247`，仍在等裁定）；助手不代裁、不代签。

**本稿要做的事**：把「编排者按什么规则组织派工」这条**写进编排者自己的规范正文**，让角色与框架的口径一致。相对 0.2.0 **只新增两条正文**，别处一字未改——与 0.2 稿的增补方式一样（0.2 稿只新增三条）。

## 0. 负责人答复（**待填**）

- 答复（逐字）：`<待负责人填写>`
- 修订范围（逐字）：相对 0.2.0 **只新增两条规范正文**——① Orchestrator「必须做到」新增第 5 条（按阶段读数组织派工）；② Orchestrator「禁止」新增第 6 条（不得把阶段规则当成可以绕过的建议）。共同底线八条、三个角色的其余条目、最低交付、输出契约引用与项目规则引用**均未改动**。

## 1. 为什么值得升这一版（事实依据）

| 事实 | 出处 |
|---|---|
| 框架有一条硬规则：**先有施工角色交付、再由审查角色评审**；施工角色只有在审查角色要求返工时才能再被派工；一轮的返工次数有上限 | `packages/maef-orchestrator/src/stage-reading.ts`（阶段规则文本与 `MAX_REWORK_ROUNDS`）、`packages/maef-orchestrator/src/service.ts`（`checkStage` 的阶段拒绝） |
| 这条规则**属于框架**，不属于编排者的职责；但编排者恰恰是**做派工决定**的那个角色 | 同上（`stage-reading.ts` 的文件注释就是这句话） |
| beta.11 起，宿主**把阶段读数随每一条要编排者决定的消息送到**（修法 C），所以编排者**知道**规则 | `docs/interfaces.md` 的 I-20；`.sop/docs/validation.md` 读数八 |
| 但**编排者自己的规范正文里没有这一条**——角色与框架的口径仍然不一致 | `policies/coding-team.json` 的 `roles.orchestrator`（现在只有 4 条「必须做到」、5 条「禁止」） |
| 不一致的真实代价（已发生过）：r5 里编排者连错两次（填错 `knowledge_refs`、跳过构建者直接派复核者），被拒两次才走对，代价是一次 attempt、2/16 预算、约 2.5 分钟模型调用作废 | `.sop/docs/risk.md` 的 `R-FIX-238` |

**一句话**：宿主把规则送到了，但**规则没有写进角色自己的说明书**。送到了就够用吗？够用一半——它能照着读数走，但它**不知道自己该守这条规则**，所以它不会在别的场合（例如措辞、解释、边界情形）替自己说话。

## 2. 拟新增的规范正文（逐字）

### 2.1 Orchestrator「必须做到」新增第 5 条

> 按宿主给的阶段读数组织派工：先由施工角色交付、再由审查角色评审；施工角色只有在审查角色要求返工时才能再被派工；一轮能返工几次以阶段读数里给的次数为准。阶段读数随每一条要它决定的消息送到，读数里的规则与计数就是本轮可派工的依据。

### 2.2 Orchestrator「禁止」新增第 6 条

> 把阶段规则当成可以绕过的建议：没有交付就派审查角色、审查角色没有要求返工就再派施工角色、返工次数超过阶段读数给的次数。

**为什么正文里不写「最多 2 次」**：仓库有一条规矩——提示词与角色规范正文**不复述接口的数值上限**，只引用契约与路径（`AC-150`；机械检查 `packages/maef-orchestrator/tests/interface-drift.test.ts`）。返工上限的**唯一来源**是代码里的 `MAX_REWORK_ROUNDS`，规范正文按「以阶段读数里给的次数为准」引用它。

### 2.3 可选附加条（**只在负责人裁定「修法 B 走乙」时才加**）

若负责人同时裁定「本轮无需交付时先交一份说明」（`R-FIX-240` 的方案乙，评估稿见 `docs/reviews/2026-12-02-fix-b-evaluation.md`），建议在 2.1 后再加一条：

> 本轮确实不需要做东西时，先交一份「本轮无需交付」的说明再请审查角色评审；不要用一份没有实质改动的交付冒充交付。

**这一条现在不加**——它依赖一个还没有裁定的决定。

## 3. 一字未动的部分（与 0.2 稿同样写法）

- 共同底线八条（`BASE-01`…`BASE-08`）：**一字未动**。
- Orchestrator：标题、职责（`duty`）、已有的 4 条「必须做到」、已有的 5 条「禁止」、最低交付：**一字未动**。
- Builder 与 Guardian 的全部条目：**一字未动**。
- `output_contracts`（三个角色的输出契约引用）、`project_rules`（项目宪法与任务账本两条引用）：**一字未动**。
- `common_rules` 的顺序与内容、`roles` 的三个键：**不变**。

## 4. 版本与摘要怎么重算（助手已验算过一遍）

**摘要的口径**（读 `packages/maef-orchestrator/src/baseline.ts` 的 `normativeContentDigest`）：只对**承载规则的字段**取 SHA-256——`baseline_id`、`baseline_version`、`common_rules`、`output_contracts`、`project_rules`、`roles`；键序与排版都不影响。**`baseline_version` 在摘要里**，所以版本一升，摘要一定变。

- **现状自检**：按上面的口径重算 0.2.0 的摘要，得 `fb20967bd2eb71da82d57996d984e9e5d547cd1133b311017ebfbeb6ce99057f`，**与资产里声明的值一致**（助手已跑过，见 `.sop/docs/validation.md`）。
- **按本稿 2.1／2.2 逐字文本、`baseline_version = 0.3.0` 算出来的摘要**：`8fbdf90426eb81ff9fc492a04a0526111d80d1d51f6b2432d1d37244fa401489`。
  **正文一改，这个值就作废**，批准前必须重算一次。
- **形状没变**，所以 `schema_version`（资产自身的形状标记）**不动**；`baseline_version` 与 `effective.approved_version` 升到 `0.3.0`。

## 5. 批准之后要落的清单（助手已排好顺序）

1. **资产** `policies/coding-team.json`：`baseline_version` → `0.3.0`、`effective.approved_version` → `0.3.0`、`effective.content_sha256` → 重算值、`source.document` → 本稿的批准版路径、`source.sha256` → 批准稿的摘要、`source.migrated_sections` → 记下这两条增补、`source.normalization` → 「0.3.0 相对 0.2.0 只新增两条规范正文……」。
2. **批准锚点** `policies/coding-team.approval.json`：`approved_version` → `0.3.0`、`approved_content_sha256` → 与资产同一个值、`approval_document` → 批准稿路径、`approval_document_sha256` → 批准稿摘要、`approved_on` / `approval` → 负责人的原话与日期。
3. **批准稿**：把本稿改成批准版（`docs/proposals/CODING_TEAM_BASELINE-0.3-review.md`），并**载明被批准的规范全文**（与 0.1／0.2 稿同样的写法：它是批准记录，不是第二份可编辑正文）。
4. **本地用例**：`packages/maef-orchestrator/tests/baseline.test.ts` 里断言版本的两处（`baseline.version` / `baseline.schemaVersion`）要跟着改；另加一条断言：编排者视图里**出现**新增的阶段规则那一条。
5. **生成的副本与快照**：角色视图、运行快照、打包副本都从资产**生成**，**不手改**（AGENTS.md：「角色视图与打包快照是生成物」）。
6. **文档**：接口协议正本（`docs/interfaces.md` 里角色规范资产那条的读数与版本）、需求正文（`.sop/docs/requirements.md` 追加一条验收条目）、计划正本定位、账本（新增或更新一张卡）、读数正本（`.sop/docs/validation.md`）、状态文档（`docs/PROJECT_STATUS.md`）。
7. **门禁**：`npx vitest run`、`npm run typecheck`、`python scripts/validate-kit.py`、`python .sop/runtime/sop.py sync | check --stage L0 | audit | guard --stage L0`。

## 6. 不批准会怎样（现状仍然能跑）

- 宿主**已经把阶段读数随消息送到**（beta.11 起），编排者照着读数走就能不违反规则；2026-12-02 的合并轮 `meetus-004-r6` 里，编排者**没有**再犯 r5 那种错。
- 所以不升版是**可接受的**：代价是规范正文与框架口径**继续不一致**，以后讲规则时仍要靠「宿主送来的读数」这一层转述。
- `R-FIX-247` 会**继续挂着**（owner_decision），入口文件的「等负责人裁定」清单里一直有它。

## 7. 这一稿助手没做的事（如实登记）

- **没有改** `policies/coding-team.json`（仍是 0.2.0，摘要仍是 `fb20967b…`）、**没有改** `policies/coding-team.approval.json`、**没有**改任何本地用例。
- **没有代裁**是否升版（`R-FIX-247` 等负责人裁定）、**没有代签**批准记录。
- 摘要值是**按本稿文本算出来的**，不是「已批准的摘要」；批准前会重算。
