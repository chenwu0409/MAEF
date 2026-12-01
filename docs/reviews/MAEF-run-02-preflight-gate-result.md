# run-02 前置指令来源核对门：本地有限实施包结果报告

2026-11-18。项目 `F:/projects/MAEF`，分支 `b1-dev`，工作区 HEAD `6358b93`（会话外提交），本包全部改动**未 commit / 未 push**，未做 stash / restore / reset / clean。

依据：`docs/tasks/MAEF-run-02-final-preflight-plan.md` §4（F1–F8、AC-PF01-1…5 / AC-PF02-1…4、负例 N1–N8）与 `docs/reviews/MAEF-run-02-final-plan-disposition.md`（**冲突以处置文件为准**）。本消息**只批准实现**：不批准 run-02 运行，不批准 R-02…R-16 中的运行或安全例外。

本报告是**执行者自检的事实报告**，**不是**独立复核结论，也不构成 acceptance / release 复核批准。

---

## 1. 本包做了什么

在 `ensureTeam` 成功之后、`service.start` 之前加入**一次**指令来源核对；核对失败抛 `MaefError("FORBIDDEN")`，此时**没有** run 行、**没有**派发、**没有**prompt、**没有**模型请求；**已创建 3 个会话**与**已建立的工作循环数据库文件**是失败路径上真实存在的副作用，如实登记（见 §5）。

| # | 合同项 | 落点 | 状态 |
|---|---|---|---|
| F1 | 新建指令来源模块 | `packages/maef-adapter-opencode/src/instruction-sources.ts`（新建，446 行） | 已实现 |
| F2 | 网关 5 个只读方法 | `packages/maef-adapter-opencode/src/team-gateway.ts:218/233/238/243/255`（+ 解析辅助函数） | 已实现 |
| F3 | 首次 send 钩子 | `packages/maef-adapter-opencode/src/work-loop-port.ts` | **本包不采用**（负责人明确不采用，且处置文件把内置键检查划为事后） |
| F4 | 导出面 | `packages/maef-adapter-opencode/src/index.ts:270` | 已实现 |
| F5 | CLI 配置字段 + 调用点 | `packages/maef-cli/src/work-loop-commands.ts:86/94`（字段）、`:277/:292`（读取）、`:382` 起（配置层校验）、`:969`（调用点）、`:1051`（事实读取） | 已实现 |
| F6 | 合成单测 | `packages/maef-cli/tests/instruction-sources.test.ts`（新建，30 个用例） | 已实现 |
| F7 | 夹具 5 个只读端点 + 负例开关 | `tests/fixtures/native-service.ts`（端点、目录/条目/不可用/不可解析开关） | 已实现 |
| F8 | 集成测试配置与用例 | `tests/integration/work-loop-cli.test.ts`（默认配置 + 新增 `describe` 12 个用例） | 已实现 |

**未改动**（合同 §4.1「明确不改」逐条遵守）：`policies/coding-team.json`；`schemas/**`；`packages/maef-core/**`；`packages/maef-orchestrator/src/{service,port,team,protocol,contracts}.ts`；`packages/maef-gui/**`；`plugins/**`；`scripts/security-gate.mjs`；正式宪法与正式账本；`docs/source-lock.json`。未新增依赖、未改锁文件、未改门禁规则、未自签例外或验收、未扩大 release 范围。

---

## 2. 实际调用顺序（代码事实）

一次 `maef work-loop start` 的顺序如下（行号为本次工作区实测）：

1. `readWorkLoopConfig`（`work-loop-commands.ts:208`）——配置层校验：`scope.global_config_dir` 必填；`scope.instruction_sources` 默认空数组，kind 必须是固定六类（`file`/`plugin`/`command`/`skill`/`session_entry`/`config_entry`），`file` 必须带 64 位十六进制 sha256，**任何** `AGENTS.md` 的 file 条目在**配置层**即被拒绝，未知字段被拒绝。
2. `verifyWorkLoopScope`（`:468`）——既有 12 项范围检查，语义未变。
3. `TeamLease.acquire`（`:882` 附近）——取得团队租约。
4. `WorkLoopService.open`（`:909` 附近）——**打开/建立 `work-loop.db`**（失败路径上该文件已存在）。
5. `ensureTeam`（`:955` 附近）——**创建 3 个顶层会话**（`POST /api/session` × 3），写入 `work_loop_bindings`。
6. **【本包新增，唯一一次】** `checkInstructionSourcesOfRun`（`:969`）——只读 GET：
   - 每个会话：`GET /api/session/{id}`（读回真实目录）、`GET /api/experimental/session/{id}/instructions/entries`；
   - 实例：`GET /api/plugin`、`GET /api/command`、`GET /api/skill`、`GET /api/config`。
   - 任一读取失败 ⇒ 记入 `unreadable` ⇒ 失败关闭；形状不可解析 ⇒ `CAPABILITY_UNAVAILABLE` ⇒ 失败关闭。
   - 判定通过 ⇒ 追加检查项 `instruction_sources_are_allowed`，证据并入结果 `evidence`；判定失败 ⇒ 抛 `FORBIDDEN`。
7. `service.start`（`:987`）——run 行与首条 prepared 派发在同一事务。
8. `service.advance` ⇒ `POST /api/session/{id}/prompt`（首条 prompt）。

**核对早于首条 prompt** 已由集成测试用请求顺序断言（`tests/integration/work-loop-cli.test.ts` 的「reads the sources of the instance before the first prompt」：最后一次指令来源读取的下标 < 第一条 prompt POST 的下标）。

---

## 3. 固定契约（本包采用的判定口径）

1. **原生内建 vs 额外条目**：清单条目**只有**在自身携带 `builtin === true` 时才算运行时内建；其余一律为额外条目，额外条目未被人工批准即失败。理由见处置文件第 2 条（清单接口中的原生内建条目与用户/插件额外条目按固定契约区分，不得把未知条目全部称为内建）。
2. **配置目录不由调用方单方声明**：`GET /api/config` 必须**自身**命名配置目录，且与 `scope.global_config_dir` 一致；实例不命名 ⇒ **缺必要事实**，失败关闭（不降级为通过，也不信任调用方声明）。
3. **文件候选只查存在性**：候选 `AGENTS.md` 只查存在性，**不读未批准文件的正文**；只有被批准的 file 条目才读正文并比对 sha256（内容变化 ⇒ 该批准失效）。
4. **允许集合默认空**；`scope.instruction_sources` 是允许来源数组，`scope.global_config_dir` 是声明目录。
5. **内置上下文键集合只做事后检查**：`checkBuiltInContextKeys` 是**独立的事后函数**（键集合 + 未知键失败关闭，`core/instructions` 不在允许集合），**未**接入首 prompt 之前的路径——因为首 prompt 之前不存在可读的最终上下文快照（处置文件第 1 条）。**最终指令快照明确留作事后核对，本包不伪造「已验证」。**

---

## 4. AC 与负例映射

### 4.1 验收标准

| AC | 断言 | 本包落点与证据 | 结论 |
|---|---|---|---|
| AC-PF01-1 | `ensureTeam` 之后、`service.start` 之前**唯一一次**核对；失败抛 `FORBIDDEN`；`work_loop_runs` / `work_loop_dispatches` 无新增行；零 prompt POST；零模型请求 | `work-loop-commands.ts:969`；集成用例断言 `error.code === "FORBIDDEN"`、`rowsOf("work_loop_runs") === 0`、`rowsOf("work_loop_dispatches") === 0`、`service.prompts` 长度 0 | 合成层**通过**（真实实例未跑） |
| AC-PF01-2 | 只用只读 GET；不创建会话；不改权限；不写实例状态 | 核对只发 5 类 GET；`service.creates` 在失败用例中恰为 **3**（全部来自 `ensureTeam`），核对自身不再创建会话 | 合成层**通过** |
| AC-PF01-3 | 允许集合缺省为空；未登记的 plugin / command / skill / 会话指令条目 / 指令文件 / 配置 `instruction` 条目一律失败 | 单测「refuses a plugin/command/skill/session entry/config entry that no human approved」；集成用例对 plugin / command / skill / session entry / config entry 各有一条 | 合成层**通过** |
| AC-PF01-4 | 合成测试覆盖 §4.4 的正负例，且断言失败时 prompt POST 计数为 0 | 单测 30 例 + 集成 12 例；每个失败用例都断言 `service.prompts` 长度 0 | 合成层**通过** |
| AC-PF01-5 | 既有行为回归；既有 12 项范围检查语义不变 | `pnpm run test`：**41 文件 / 668 通过 / 1 跳过**，退出码 **0**（含 `tests/integration/work-loop-cli.test.ts` 既有 42 例与 `packages/maef-orchestrator/tests/**`）；`verifyWorkLoopScope` 未改动 | **通过** |
| AC-PF02-1 | 策略中出现仓库内 `AGENTS.md`（或任何 `AGENTS.md`）必须判失败 | 配置层拒绝**任何**名为 `AGENTS.md` 的 file 条目（单测「refuses a file source that is named AGENTS.md」） | **通过**（口径比 AC 更宽，见 §6 差异 D3） |
| AC-PF02-2 | run-02 的允许集合为空：实例的 plugin / command / skill 清单非空即失败 | **按处置文件的固定契约收窄**：只有 `builtin === true` 的条目不视为额外条目；额外条目一律失败 | **部分符合，差异已声明**（见 §6 差异 D1） |
| AC-PF02-3 | 内置类别按键集合登记；七个允许键之外的未知内置键（含 `core/instructions`）判不可判定并失败 | `checkBuiltInContextKeys`（键集合 + 未知键失败关闭 + 空集合失败关闭 + `core/instructions` 不在允许集合），单测 4 例 | **仅事后函数，未接入运行路径**（见 §6 差异 D2） |
| AC-PF02-4 | 「外部指令默认允许集合为空」写进代码注释与运行配置样例，不依赖口头约定 | 代码注释：`instruction-sources.ts` 模块头、`WorkLoopScope.instruction_sources` 注释、`instructionSourcesOf` 注释；运行配置样例：`docs/tasks/MAEF-three-role-run-02-proposal.md` §5.1 第 4 条补 `instruction_sources=[]` 与 `global_config_dir` | **通过** |

### 4.2 负例

| # | 负例 | 本包落点 | 期望行为是否满足 |
|---|---|---|---|
| N1 | 实例存在未登记插件 | 集成用例「refuses a run whose instance holds a plugin that nobody approved」 | 满足（FORBIDDEN，prompt 0，run 0，dispatch 0，creates 3） |
| N2 | 会话上有非空的 API 管理指令条目 | 集成用例「refuses a run whose sessions carry an instruction entry」 | 满足（同上） |
| N3 | 会话目录向上**任一级**存在 `AGENTS.md` | 单测「refuses the instruction file of the runtime in an ancestor of the session」与「…in the directory of a session」；祖先链从会话目录**上溯到盘符根**（两种边界假设的并集上界） | 满足（合成层；真实机器的祖先链洁净性见 §7） |
| N4 | 全局配置目录内存在 `AGENTS.md` | `checkInstructionSources` 第 4 节（配置目录内 `AGENTS.md` 候选） | 满足（合成层；该分支由单测覆盖） |
| N5 | 配置里出现 `instruction` 条目 | 集成用例「refuses a run whose configuration declares an instruction entry」 | 满足 |
| N6 | 只读端点返回不可解析形状 / 404 | 集成用例「refuses a run whose sources cannot be read at all」（404）与「refuses a run whose catalogue is not a list」（不可解析）；解析辅助函数对非列表、无数值名条目抛 `CAPABILITY_UNAVAILABLE` | 满足（失败关闭，未降级为通过） |
| N7 | 策略中登记了仓库 `AGENTS.md` | 配置层拒绝（`instructionSourcesOf`） | 满足 |
| N8 | 允许集合为空且一切干净 | 集成用例「reads the sources of the instance before the first prompt」＋「accepts a plugin that the runtime itself marks as one of its own」 | 满足（通过，且顺序断言成立） |

---

## 5. 失败路径的副作用口径（不得误称）

失败（`FORBIDDEN`）时**真实发生**的事：

- **3 个顶层会话已创建**（`ensureTeam` 的实际副作用，核对无法撤销）；
- **`work-loop.db` 文件已建立**（`WorkLoopService.open` 在 `ensureTeam` 之前打开该文件）；
- `work_loop_bindings` 可能已有绑定行。

失败时**确实为零**的事（分别断言，不合并表述）：

- `work_loop_runs` 新增行 **0**；
- `work_loop_dispatches` 新增行 **0**；
- prompt POST **0**；
- 模型请求 **0**（首条 prompt 未发出）。

⇒ 本报告**不**称「零副作用」，也**不**称「零数据库文件」。

---

## 6. 与合同的差异（范围差异如实登记）

| # | 差异 | 原因与依据 | 影响 |
|---|---|---|---|
| D1 | AC-PF02-2 的字面表述是「plugin / command / skill 清单非空即失败」；本实现按**处置文件的固定契约**区分：只有条目自身携带 `builtin === true` 才算原生内建，其余为额外条目并失败 | 用户指令「冲突以处置文件为准」；处置文件第 2 条 | 若真实 2.3.0 的清单条目不带 `builtin` 字段，**真实运行会失败关闭**（不可判定即失败），须停止交回，**不得**为通过而把未知条目称为内建 |
| D2 | AC-PF02-3 只实现为**事后函数** `checkBuiltInContextKeys`，**未**接入首 prompt 之前的运行路径 | 处置文件第 1 条：首 prompt 前没有最终上下文快照，不能伪造事前已验证的键集合 | 内置键集合的**真实**核对仍属事后项，本包只做合成验证 |
| D3 | 配置层拒绝**任何**名为 `AGENTS.md` 的 file 条目（AC-PF02-1 的字面要求只提「仓库内」） | 负责人要求「仓库根 `AGENTS.md` 不得放行」；本包取更严口径，配置层根本写不进这类批准 | 更严，无副作用；但**允许集合里的 file 类在当前候选集下实际不可用**（唯一可发现的指令文件名就是 `AGENTS.md`）——已在 §8 登记 |
| D4 | `scope.global_config_dir` **必填**（合同 §4.1 F5 写的是「可选」） | 处置文件：隔离配置目录不能只靠调用方声明，缺必要事实失败关闭 ⇒ 缺字段直接 `INVALID_INPUT` | 既有集成测试配置已同步补齐；**run-02 的配置样例必须补该字段** |
| D5 | F3（首次 send 钩子）**不实现** | 负责人明确「F3 首次 send 钩子本包不采用」 | TOCTOU 窗口只能压到一次读取，残余窗口登记为残余风险（见 §8） |
| D6 | 5 个只读端点的**真实响应形状未观测**（禁止真实实例） | 合同要求形状不可解析即失败关闭 | 解析函数按「窄契约」实现：条目无 `name` 即 `CAPABILITY_UNAVAILABLE`；真实形状若不同，真实运行会**失败关闭**并停止交回 |
| D7 | `GET /api/config` 的配置目录字段名按 `configDir` / `config_dir` / `configDirectory` / `config_directory`（及 `config.*` 嵌套）查找，**未观测**真实字段名 | 同上 | 真实实例若用别的字段名 ⇒ 视为「未命名」⇒ 失败关闭 |
| D8 | 新增 2 个配置字段属**必填**变更，既有运行配置若未补会直接 `INVALID_INPUT` | D4 的连带结果 | 已在 `docs/tasks/MAEF-three-role-run-02-proposal.md` §5.1 第 4 条同步样例 |

---

## 7. 未验证项（NOT_RUN / unknown）

1. **真实 OpenCode 2.3.0 的响应形状**：`/api/config`、`/api/plugin`、`/api/command`、`/api/skill`、`/api/experimental/session/{id}/instructions/entries` 的实际 JSON **均未观测**（本包禁止真实实例）。
2. **真实实例下 `/api/config` 是否命名配置目录**：未知。若不命名，按「缺必要事实」失败关闭 ⇒ 真实 run-02 需人工决定（属设计后果，不是缺陷）。
3. **最终指令快照**：首 prompt 前的最终上下文**无法前置取得**；内置键集合与最终注入内容**留作事后核对**，本包**未**产生任何「已验证」的结论。
4. **祖先链洁净性依赖本机环境事实**：本机实测 `C:\`、`C:\Users`、`C:\Users\<用户>`、`AppData`、`Local`、`Temp`、`F:\`、`F:\projects` 与 `F:\projects\MAEF\AGENTS.md` **均不存在**；集成测试的「干净」用例在本机**确定性成立**，但这是**环境事实**而非产品保证——若机器上出现任一 `AGENTS.md`，真实运行会被拒绝（这是期望行为）。
5. **插件/技能在会话创建时的加载行为**：未观测（真实实例）。
6. **deny-all 的真实本地拦截**、套餐容量与实际账户扣减、OpenCode 内嵌 minimatch 的确切版本与可达性：**仍 NOT_RUN / unknown**（沿用既有登记）。
7. **门禁**：`sop.py verify` **本包未重跑**（沿用上一包实测 `20261118T014129-a8f62d0c`：`build 0 / lint 0 / test 0 / security 1 / integration 0`，退出码 **1**，失败项**只有** `security` 的依赖审计）。本包**不改门禁规则、不升级依赖、不改锁文件、不自签例外**；本包改动涉及 `docs/**` 与代码 ⇒ 仓库输入指纹已变 ⇒ 下一轮 `verify` 须重新取读数。

---

## 8. 本轮实测与残余

### 8.1 真实退出码

| 命令 | 退出码 | 读数 |
|---|---|---|
| `pnpm run typecheck` | **0** | `tsc -b tsconfig.build.json --force` 无错误 |
| `pnpm run lint` | **0** | `eslint packages tests --max-warnings 0` 无输出 |
| `pnpm vitest run packages/maef-cli/tests/instruction-sources.test.ts` | **0** | 30 用例全部通过 |
| `pnpm vitest run tests/integration/work-loop-cli.test.ts` | **0** | 54 用例全部通过（其中本包新增 12） |
| `pnpm run test` | **0** | 41 文件 / **668 通过** / 1 跳过（669） |
| 变异核对（临时把核对调用替换为恒真，再复跑集成） | **1** | 12 个新用例中 **11 失败 / 1 通过**（通过的那条是配置层用例，不依赖运行时核对）⇒ 新用例**确实咬住**门；随后**已还原**实现并复跑至绿 |
| `python .sop/runtime/sop.py sync --stage L2` | **0** | 退出码 0；**指纹不写在本文件**：指纹随 `docs/**` 变化而变，写在这里会自指失效 ⇒ 以 `.sop/state.json` 的 `last_sync.fingerprint` 为准 |
| `python .sop/runtime/sop.py check --stage L2` | **0** | 首轮因待重绑报 1，重绑后为 0 |
| `python .sop/runtime/sop.py audit --stage L2` | **0** | |
| `python .sop/runtime/sop.py guard --stage L2` | **0** | 输出「当前阶段门禁已满足；继续下一切片，或按交付顺序收口」 |
| `python scripts/validate-kit.py` | **0** | schemas_meta_valid 13 / positive_fixtures 13 / negative_mutations_rejected 108 / task_cards 17 / required_acs 17；`runtime_tests` = NOT_RUN、`sop_L4` = NOT_RUN、`human_approvals` = PENDING |
| `pnpm run verify` | **未重跑** | 沿用 `20261118T014129-a8f62d0c` 的 **security 1 / verify 1**（见 §7 第 7 条） |

> 本节门禁读数的**逐条实测记录**另见 `.sop/reviews/design.md` 末节「——最终门禁实测」（含复核证据 SHA 重绑前后的两次 `check` 输出、执行者事实登记与未追认事项）。

### 8.2 残余风险（新增，随实现登记）

- **残余 R-1（TOCTOU）**：核对读到的是**首 prompt 之前**的来源状态；核对完成到首 prompt 发出之间仍存在可改写窗口。发送前读取**只缩小**窗口、**不能消除**它。
- **残余 R-2（进程级隔离不成立）**：沿用 R-NW-54；核对本身是宿主进程内的只读检查，**不是**沙箱。
- **残余 R-3（首次有效指令无法撤回）**：沿用 R-05 口径；一旦首条 prompt 已发出，未批准指令**无法撤回**。
- **残余 R-4（真实形状未知）**：见 §7 第 1–2 条；真实运行一旦出现不可解析形状即**停止交回**。
- **残余 R-5（file 类允许项在当前候选集下不可用）**：见差异 D3；这是**有意**的更严口径，不是遗漏。

---

## 9. 治理登记与交回

- 最小事实登记：`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`（本轮 SHA 块）、`.sop/tasks.json`（任务卡 `B1-S1-L`）、`.sop/state.json`（重绑 `reviews.design.sha256` 与 `scope_sha256`）、`docs/PROJECT_STATUS.md`（文首事实）。
- **未改**验收标准、宪法、release 范围、正式账本、`policies/coding-team.json`。
- **未批准**：run-02 运行、R-02…R-16 中的任何运行或安全例外；**不自签**依赖风险例外；**不自签**验收。

**交回独立复核**：请复核方按 §4 的 AC 逐条、§4.2 的负例逐条、§1/§6 的范围是否越界、以及 §5「失败时 prompt POST 计数为 0」与「零 run 行 ≠ 零数据库文件」的关键口径复核。执行者自检只是事实报告，不构成复核。复核通过后，再由负责人合并提出**一次** run-02 运行批准请求（含 R-01…R-16 与 §7 的残余）。
