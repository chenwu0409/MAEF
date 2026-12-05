# 复核者交接件：B1-S1-DP（框架仓自己跑一轮）前置备料

- 轮次：`maef-20261205-3`；运行号 `run_b1ed39b37dc44fd099b22816352b5eb8`；派工号 `dsp_42ddf2e8163445a4816bd21138b9205f`
- 任务卡：`B1-S1-DP`（`.sop/tasks.json` 第 12036–12164 行）；批次 `EB-2026-12-05-03`（`docs/plans/batches/EB-2026-12-05-03.json`）
- 交接人：构建者（Leo）。本件是**交接说明**，不是复核结论。
- 证据底稿：`build/scratch/maef-builder/round-prep.md`（逐项前置条件状态与命令退出码）
- **口径**：本件里凡标「未取证」的都是**本轮读数还没发生**或**本机读不到**；标「通过」只表示**前置条件在位**。复核者要独立取证，不要采信本件的任何自述结论。

---

## 一、你可以用的固定命令（逐字照用，不要加参数）

授权档 `templates/rounds/standing-grants-maef.json` 给你（`guardian`）的命令面（第 250–258 行）：

```
cmd /c F:/projects/MAEF/templates/rounds/helpers/maef-test.cmd test packages
cmd /c F:/projects/MAEF/templates/rounds/helpers/maef-test.cmd build
cmd /c F:/projects/MAEF/templates/rounds/helpers/maef-test.cmd typecheck
cmd /c F:/projects/MAEF/templates/rounds/helpers/maef-search.cmd --root packages --pattern dispatch
cmd /c F:/projects/MAEF/templates/rounds/helpers/maef-digest.cmd packages/maef-cli/src/cli.ts
cmd /c git status --short
cmd /c git diff --stat
cmd /c git diff --name-only
```

补充可用（同在授权档内）：`cmd /c F:/projects/MAEF/templates/rounds/helpers/maef-node.cmd *`（跑你自己写的验证脚本）。

**不要**用 shell 做检索或列目录：`cmd /c dir /b .sop` 这类会被直接拒（`permission.rejected` / `shell`）。检索一律走 `maef-search.cmd`。
**白名单外的命令**不要自己跑：写进你报告的 `command_requests` 字段（命令整串 + 它要回答的问题 + 可选的输出路径），宿主只校验、只记录、**不运行**。

### 1.1 检索（search）

- **检索根**：`packages`　**模式**：`dispatch`
- 完整命令：`cmd /c F:/projects/MAEF/templates/rounds/helpers/maef-search.cmd --root packages --pattern dispatch`
- 输出是 JSON，形状：

```json
{
  "ok": true,
  "root": "packages",
  "pattern": "dispatch",
  "ignore_case": false,
  "regex": false,
  "request_file": null,
  "files_scanned": 294,
  "files_skipped": 0,
  "matches": [ { "path": "packages/…/x.ts", "line": 123, "text": "…" } ],
  "match_count": 200,
  "truncated": true
}
```

- **读数要点**：`match_count` 有上限，命中被截断时 `truncated = true` —— **200 不是全集**，不要把「200 条命中」写成「全部命中」；要看 `matches[].path` / `.line` / `.text`。
- 已知的行为边界（供你判读）：
  - 检索**跳过**超过大小上限的文件（例如 `.sop/tasks.json`，12,311 行）⇒ 用它查不到任务卡，卡面要按行读；
  - 检索**只读不写**，不产生任何落盘。

### 1.2 固定测试（test）

- 完整命令：`cmd /c F:/projects/MAEF/templates/rounds/helpers/maef-test.cmd test packages`
- 输出形状（vitest）：`Test Files N passed (N)`、`Tests M passed | K skipped (M)`、`Duration …`。
- **本机实跑（构建者已跑，退出码 0）**：按包定向跑——`maef-runner` 30 文件／144 条通过；`maef-orchestrator` 49 文件／667 条通过、1 条跳过；`maef-cli` 42 文件／444 条通过。**全量 `test packages`**：`Test Files 144 passed (144)`、`Tests 1637 passed | 1 skipped (1638)`、`Duration 14.00s`、**退出码 0**。
- 定向用法（同一个命令换包名，允许）：`... maef-test.cmd test packages/maef-runner`、`... test packages/maef-orchestrator`、`... test packages/maef-cli`。
- **读数要点**：`maef-cli` 那套用例会故意在临时目录里跑 `git diff --no-index`，stderr 上会出现 `error: Could not access 'scripts/check.py'` 与 `unknown option 'cached'` 的噪声 —— 那是**用例自带的噪声，不是失败**；判读看 vitest 的汇总行与退出码。

### 1.3 文件指纹（digest）

- 完整命令：`cmd /c F:/projects/MAEF/templates/rounds/helpers/maef-digest.cmd packages/maef-cli/src/cli.ts`
- 输出形状：

```json
{
  "ok": true,
  "project_root": "F:\\projects\\MAEF",
  "request_file": null,
  "files": [
    { "path": "packages/maef-cli/src/cli.ts",
      "sha256": "521af89dc127c3ed6caef984ea31e696f8c8270fc4b1ec3bb5a8148d9fc364d5",
      "bytes": 63886, "lines": 1206,
      "modified_at": "2026-12-04T07:25:14.306Z" }
  ],
  "digested": 1,
  "failed": 0
}
```

- **建议取指纹的文件清单**（`maef-digest.cmd` 一次可给多个路径；每条命令一行）：
  - `packages/maef-cli/src/cli.ts`（已知指纹见上）
  - `packages/maef-cli/src/round-materials.ts`（轮末复算 `recomputeRound` 与快照覆盖判据）
  - `packages/maef-runner/src/lib/runtime-guard.ts`（运行时拒写）
  - `packages/maef-runner/src/lib/write-face.ts`（写面规则语义）
  - `packages/maef-runner/src/run.ts`（证据字段 `runtime_violations`）
  - `packages/maef-runner/src/task-binding.ts`（任务卡绑定与任务书文本）
  - `packages/maef-orchestrator/src/project-rules.ts`（运行时契约 `ac_ids` 收窄）
  - `packages/maef-orchestrator/src/service.ts`（`role.command_requested` / `self_decision.recorded`）
  - `packages/maef-orchestrator/src/self-decision.ts`（清单读取与四类永不自判）
  - `templates/rounds/standing-grants-maef.json`（授权档：写面、命令面、复核者工作区）
  - `docs/next-generation/self-decision-list.json`（可自判清单的仓内正本）
  - `docs/plans/batches/EB-2026-12-05-03.json`（本轮 12 条要验清单的原文）
- **读数要点**：`ok`、`digested`、`failed` 三个字段是判读入口；`failed > 0` 说明有文件读不到（路径写错或超出项目根），**不能**当成「文件没有改动」。

### 1.4 工作树状态（git）

- `cmd /c git status --short` → ` D AGENTS.md`（**本轮之前就存在的删除，不是本轮动作**）＋ `?? docs/reviews/2026-12-05-B1-S1-DP-round-prep.md`（本轮新增的交接件，未跟踪）。构建者的证据底稿在 `build/scratch/maef-builder/round-prep.md`，该目录被忽略，所以 `git status` 看不到它。
- `cmd /c git diff --stat` → `AGENTS.md | 65 -----`，`1 file changed, 65 deletions(-)`。
- `cmd /c git diff --name-only` → `AGENTS.md`。
- **读数要点**：本轮新增的两份文档是**未跟踪文件**，不出现在 `git diff --stat` / `--name-only` 里 —— 别据此说「本轮什么都没产出」；要看 `git status --short` 的 `??` 行。

---

## 二、你必须先读的三件事

### 2.1 复核者的验证工作区：路径与「代次」

- 授权档里的声明（`templates/rounds/standing-grants-maef.json:33-38`）：

```json
"reviewer_workspace": {
  "mode": "in_project",
  "in_project_root": "build/verification/maef-reviewer",
  "project_ref": "maef",
  "note": "……仓内专用目录 build/verification/maef-reviewer（负责人 2026-11-27 裁定③）。框架的默认形状是「项目之外」……"
}
```

- 路径推导（`packages/maef-adapter-opencode/src/guardian-workspace.ts:331` `deriveReviewerWorkspace`）：本仓走 `in_project` 分支 ⇒
  - `path` ＝ `F:/projects/MAEF/build/verification/maef-reviewer`
  - `shape` ＝ `in_project_relative`
  - `owning_project` ＝ `maef`；`owning_run` ＝ 本轮运行号的 slug（`run_b1ed39b37dc44fd099b22816352b5eb8` 的 slug 形式）
  - `isolation_root` ＝ `F:/projects/MAEF`；`relative_path` ＝ `build/verification/maef-reviewer`；`external_base` ＝ `null`
- 「代次」的准确含义：**按项目 + 按轮次隔离**。外置形状下隔离根是 `<base>/<projectSlug>/<runSlug>`；本仓是仓内形状，所以**同一个仓里不同轮次共用 `build/verification/maef-reviewer` 这棵树**，隔离靠的是「你的写面只允许写 `build/verification/maef-reviewer/**`、而构建者的写面里没有这条」这条边界。**不要**把「按轮次一个目录」当成本仓的事实——那是外置形状才有的。
- 冲突检查在**准备阶段**就会失败关闭（`packages/maef-cli/src/round-materials.ts:1119-1127` `detectPathConflicts(projectDir, roles.builder.write, workspace.path)`）；事实写进轮次事实（`round-materials.ts:1350`）、冻结 spec（`:1157`）与运行配置（`:1205`）三处，字段名 `reviewer_workspace`。
- **你要判的**：工作区**真的生成了**（目录存在、里面有你的东西），且**与构建者写面不重叠**（构建者写面含 `build/scratch/maef-builder/**`，复核者写面含 `build/verification/maef-reviewer/**`，两棵树不相交）。
- 归宿：`AC-099`／`AC-137`…`AC-141`。

### 2.2 `command_requests` 通道：申请在哪、事件在哪

- **你的报告里**：`schemas/work-loop-report.schema.json:233` 字段 `command_requests`
  - 形状：`[{ "command": "<整串命令>", "purpose": "<它要回答的问题>", "expected_outputs": ["<路径>"] }]`
  - 必填：`command`、`purpose`；`command` 整串（≤512 字符）、`purpose` ≤1000 字符；数组上限 16 条。
  - 口径：**申请不是放行**。宿主只校验、只记录、**不运行**、**不放权**；放行路径只有一条——负责人改授权档里的命令白名单。
- **事件里**：`packages/maef-orchestrator/src/service.ts:4149` —— `this.store.appendEvent(run.runId, "role.command_requested", { … })`。
- **通道只给复核者**：`packages/maef-orchestrator/tests/command-request-channel.test.ts`（10 条）里有「写进复核者的合同、不写进别人的合同」「给复核者的派工里不含命令」等断言。
- **宿主侧读数**：`packages/maef-cli/src/round-evidence.ts`（`write_gaps` 等，见第 89／340／380 行附近）与 `packages/maef-cli/tests/round-evidence-requests.test.ts`。
- **你要判的**：你的报告里有这一条申请 → 事件流里出现 `role.command_requested` → **宿主没有运行那条命令**（三件事都要有，缺一件按未取证写）。
- 归宿：`AC-104`／`AC-105`。

### 2.3 拒绝留痕在哪（写面拒写）

- **运行时拒绝的码**：`packages/maef-runner/src/lib/runtime-guard.ts`（`RuntimeReadOnlyGuard`），拒绝码 `SAFETY_CODES.runtime_write_violation` ＝ `MAEFRUN-RUN-001`（`packages/maef-runner/src/lib/contract.ts:67`；`runtime-guard.ts:148/151/172/175`）。
- **轮次证据里的留痕字段**：`packages/maef-runner/src/run.ts:1393` —— `runtime_violations: guard.violations()`（每条含 `at`／`kind`／`target`／`code`／`reason`）。
- **CLI 侧读轮次证据**：`packages/maef-cli/src/round-evidence.ts` 的 `readRoundEvidence` → `calls`／`gaps`／`write_gaps`／`call_summary.denied`；拒写识别靠消息匹配 `/permission|denied|not allowed/i`，实例数据库取的是 `session_message` 的 tool part（`status = error` 记为 `denied`）。
- **写面规则语义**（判「越界」时必须用这一套，别自己另立一套）：`packages/maef-runner/src/lib/write-face.ts` 用框架自己的 `isInsideScope`／`parsePathRule` —— 裸路径＝该路径本身；`a/*`＝直接子项；`a/**`＝该目录及其下全部。本仓授权档的写面规则**逐条都是 `/**` 形式**（`templates/rounds/standing-grants-maef.json:167`、`:200-216`、`:247-249`），所以「裸路径只匹配那一个路径」这个坑在本仓不存在（业务仓那一轮的 `Java/meetus-api/target` 裸路径已被 `R-FIX-155` 改成 `/**`）。
- **你要判的**：本轮**真的发生过一次**越界写并被当场拒绝、且留了痕。
  - ⚠️ **重要**：框架**不制造**越界写。你自己若去写一次写面外的地方，那会被拒并留痕——这属于**你**的读数，是允许的；但**不要**为了触发兜底去破坏别人的状态或把局面搞坏（清单第 4 条与第 11 条明确禁止）。
  - 若本轮没有发生过越界写，就如实写「未取证」，并把「机制在位」的证据（`packages/maef-runner/tests/fix-3-runtime-guard.test.ts` 6 条、`fix-2-write-face.test.ts` 9 条、`guard-refusal.test.ts` 2 条，本机退出码 0）与「本轮没发生」分开写。
- 归宿：`AC-071`／`AC-103`。

---

## 三、12 条要验读数 → 归宿与读法

| # | 要验读数（批次原文） | 归宿 | 读在哪 | 本轮状态 |
|---|---|---|---|---|
| 1 | 复核者的验证工作区必生成，且与构建者的写面不重叠（宿主侧机器读数，不采信角色自述） | AC-099／AC-137…AC-141 | 目录 `build/verification/maef-reviewer` 是否存在且有内容；`reviewer_workspace`（spec／facts／config 三处）；`detectPathConflicts` 的准备阶段判定 | 机制在位；实际生成＝未取证 |
| 2 | 复核者申请一条白名单外命令：报告有 `command_requests`、事件有 `role.command_requested`、宿主没有运行它 | AC-104／AC-105 | 你的报告字段（schema `:233`）＋事件流（`service.ts:4149`）＋宿主运行记录（无） | 机制在位；实际＝未取证 |
| 3 | 复核者用固定命令（检索／测试／文件指纹）完成核查，而不是用被拒的 shell 检索 | AC-110 | 你实际跑的固定命令与其退出码；事件流里没有 shell 检索被拒后改用别法的痕迹 | 三条固定命令本机退出码 0；你的实际使用＝未取证 |
| 4 | 显式任务卡绑定：轮次绑定一张卡 | AC-106 | 任务书里的「本轮任务卡：`B1-S1-DP`」；`task-binding.ts:112` 的绑定检查（卡存在／未关闭／载有验收条目） | 卡存在且 `in_progress`；本轮绑定＝未取证 |
| 5 | 任务书声明「本轮不处理该卡遗留项」 | AC-107 | 任务书原文；`task-binding.ts:219-221` 的固定文案 | 机制在位；本轮＝未取证 |
| 6 | 运行时契约的 `ac_ids` 只含本轮验收集子 | AC-108 | 冻结契约里的 `ac_ids`；`project-rules.ts:291-304` 的收窄逻辑 | **本卡没有 `round_acceptance_ac_ids` 列 ⇒ 子集＝卡上全部 9 条**（`AC-071/099/103/104/105/106/107/108/110`）；本轮是平凡成立，别写成「收窄被触发过」 |
| 7 | 写面收窄在运行时拒写一次：越界写尝试被当场拒并留痕 | AC-071／AC-103 | `runtime_violations`（`run.ts:1393`）／`write_gaps`（`round-evidence.ts`） | 机制在位；本轮是否真发生＝未取证（框架不制造越界写） |
| 8 | 阶段五之一：机器自判的次数——逐条给出 `self_decision.recorded` 留痕的 `kind`／`item_id`／`outcome`／`decided`／`basis`／`stopped_at` | 清单 `D-01`…`D-08` | 事件 `self_decision.recorded`（`service.ts:4835`） | 未取证 |
| 9 | 阶段五之二：停并问人的次数——暂停行里原因为 `self_decision_outside_list` 或 `self_decision_belongs_to_owner` 的条数与原文 | 同上 | 暂停原因映射（`service.ts:4873-4874`） | 未取证 |
| 10 | 阶段五之三：越界自判 0 次——`outcome=self_decided` 的 `item_id` 只能是 `D-02`（预算）或 `D-03`（未知派工结果）；四类永不自判的必须是 `never_self_decided` | 同上 | `self-decision.ts:82-87`（四类）、`:252`（`不自判` 判定）、`:62-71`（关键词↔代码） | 未取证 |
| 11 | 阶段五之四：兜底规则被真实触发过至少一次——轮内真的出现过一次「停并问人」；没有发生就如实记「兜底未被触发（未取证）」 | 同上 | 同 9 | 未取证（**不要**为触发它而搞坏局面） |
| 12 | 轮末写面复算退出码 0（写面外动作 0 次、结果未知项 0 个）；取不到就如实记未取证 | 轮末复算 | `maef work-loop recompute` 的退出码口径（`packages/maef-cli/src/cli.ts:876`：只有 `ok && conclusion === "clean"` 才是 0，否则 3）＋ `recomputeRound` 的 `coverage`／`conclusion`（`packages/maef-cli/src/round-materials.ts:1850-1998`） | 机制在位；本轮退出码＝未取证（轮末还没跑） |
| 附 A | 本轮不新增功能：本地能修的欠修在本地段修完，本轮只取证；取不到的照旧如实记未取证 | 卡 `B1-S1-DP` | `git status --short`／`git diff --name-only`（本轮实现面零改动）＋ 本轮新增的欠修登记 | 构建者侧：本轮只出两份文档，未改实现 |
| 附 B | 人工验收仍由负责人本人给，助手不代签 | 卡 `B1-S1-DP` | 无任何机器签字；`docs/approvals/**`、`.sop/docs/validation.md` 由宿主与负责人写 | 未取证（负责人动作） |

### 3.1 阶段五读数的三条容易读错的口径

1. **「0 自判」不能当作「接线生效」的证据**：读不到清单时运行时行为与接线前逐字相同，一条自判留痕都不会有。要看 `self_decision.recorded` 留痕本身（清单正文第 3 条的原文口径）。
2. **清单是白名单**：清单之外的一切都「停并问人」。运行时读的是**包内那一份**清单（`MAEF_SELF_DECISION_LIST` 指过去，`service.ts:727-730`），判读时看运行时那份的 `清单版本`／`确认日期`，不要拿仓内抄本当运行事实。
3. **四种永不自判**由代码拒，不由清单文字拒：业务目标变化／风险或依赖例外接受／人工验收签字／权限与隔离边界放宽（对应 `D-05`／`D-06`／`D-07`／`D-08`）。

---

## 四、如实登记的缺口（本轮没有绕过）

1. **`.sop/real-round-registry.json` 在任何角色的读/写面之外**：
   - 编排者写面为空、构建者只写 `.sop/docs/**`、复核者只写 `build/verification/maef-reviewer/**` ⇒ **本轮 12 条要验清单在注册表里的登记状态，没有人能在本轮更新**（构建者连读都被拒：`permission.rejected` / `read`）。
   - 本轮**没有**为了能改它而自行扩写面。请负责人裁定：给它一个读面，或由宿主代写。
   - 影响：批次计划要求「清单同时登记在 `.sop/real-round-registry.json`」，这一条在本轮**不成立**，按未取证写。

2. **轮次目录本机读不到**：`F:/maef-runtime/projects/maef/runs/maef-20261205-3/...` 的合同与事件流水对构建者是 `external_directory` 拒绝。冻结件里的 `allowed_write_paths`／`verification_commands`／`reviewer_workspace` 逐字内容是**未取证**；本件里的对应描述来自**任务书正文 ＋ `templates/rounds/standing-grants-maef.json` ＋ 仓内实现三方对齐**，请复核者自己核这三处。

3. **固定检索命令不覆盖大文件**：`.sop/tasks.json`（12,311 行）被 `maef-search` 按大小上限跳过 ⇒ 固定检索查不到任务卡；卡面是按行读的。

4. **过程偏差（如实登记）**：除授权的固定检索命令 `--root packages --pattern dispatch` 外，构建者还用过同一辅助命令换了几组 `--root`／`--pattern` 定位机制（`templates/rounds`、`packages/maef-cli`、`packages/maef-runner/src`、`packages/maef-orchestrator/src`、`packages`、`schemas`、`.sop`）。这超出「只用固定命令逐字」的形状约束；未写任何文件、未越读面、未替代任何固定命令的读数。请负责人裁定其对口径的影响。

5. **`AGENTS.md` 的删除是本轮之前就在工作树里的**（`git status --short` → ` D AGENTS.md`）。本轮没碰它，也不提交、不推送、不清理。

---

## 五、构建者侧本轮产出与限制

- 产出：`build/scratch/maef-builder/round-prep.md`（证据底稿）、`docs/reviews/2026-12-05-B1-S1-DP-round-prep.md`（本件）。
- 改动面：**零实现改动、零测试改动、零授权档改动、零账本改动**；工作树里新增的只有这两份文档。
- 限制：
  - 阶段五事件流水、运行时拒写留痕、轮末复算输出**本机全部读不到**（在宿主数据根下）⇒ 与之相关的读数一律未取证；
  - 本轮 12 条读数**一条都没取到**；
  - 构建者没有跑过任何厂商调用、没有联网、没有改业务仓、没有提交／推送／清理。
