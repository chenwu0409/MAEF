# Coding 团队底座落地为唯一规范资产：交付报告

日期：2026-11-17。项目：`F:/projects/MAEF`，分支 `b1-dev`，HEAD `ea65e43`（工作区全部未提交）。
执行者：OpenCode 普通 Build（继续现有会话）。批准来源：负责人本轮实际答复「认可该草案，按此落地」。
执行合同：`docs/tasks/MAEF-coding-team-baseline-implementation.md`。
获批正文：`docs/proposals/CODING_TEAM_BASELINE-0.1-review.md`（**字节未改**，SHA256 `dfb318a1790f5f413083c55f2e11d7373dfe928c22ec62d9e9d4e34b3671143e`）。

本包停在**独立复核点**。未启动真实实例/Session/提示/模型调用，未读真实凭据，未注册 Desktop，未提交/push/发布/部署/访问生产，未动旧账本与历史原始证据。

---

## 1. 给负责人看的四问（直白回答）

### 1.1 唯一规范保存在哪里？

**一份文件：`policies/coding-team.json`。**

这个文件里放着共同底线八条（BASE-01…BASE-08）和三个角色（Orchestrator / Builder / Guardian）的职责、必须做到、禁止、最低交付。它还有自己的结构契约 `schemas/coding-team-baseline.schema.json`，以及一个只证明结构成立、不参与运行的样例 `examples/coding-team-baseline.json`。

要点：

- 代码里**没有**第二份正文了。原来散落在 `protocol.ts` 的 `ROLE_DUTY` / `ROLE_FORBIDDEN_COMMON` / `ROLE_FORBIDDEN` / `ROLE_OUTPUT_SCHEMA` **已删除**，改为 `packages/maef-orchestrator/src/baseline.ts` 的统一加载器（`loadCodingTeamBaseline` / `roleBaselineView` / `baselineBinding` / `sameBaseline`）。
- 三个角色的提示词、`role_profile`、运行快照、打包副本**都是生成物**，不是可手改的第二份正文。
- 获批的评审稿 `docs/proposals/CODING_TEAM_BASELINE-0.1-review.md` **保持字节不变**——它的摘要就是批准记录，所以没有在文首追加「运行时唯一来源」标记。运行时指向由资产字段 `source.*`、`AGENTS.md` 和本报告承担（残余风险 R-NW-32：批准证据与运行来源的指向分散在三处）。
- 资产当前版本 `0.1.0`，当前资产字节 SHA-256 `683fa2d0fc1973e6ef176fa9da244793c5f529c2a1924d88a5b9523a5e6c63c6`（这是运行期绑定用的那一个）。

### 1.2 三个角色分别收到什么？

宿主按角色组装一份「角色档案（`role_profile`）」，写进**每一条**发给该角色的信封里。内容是：

1. **共同八条**：BASE-01…BASE-08 的 id、标题、正文，逐字来自资产；
2. **该角色自己的正文**：标题、职责、必须做到、禁止、最低交付；
3. **输出契约**：根 `schemas/` 里那份权威 schema 的 `$id`、版本、必填字段和**完整 schema 正文**（Orchestrator 用 `work-loop-intent`，Builder 与 Guardian 用 `work-loop-report`）——是**引用**，不是抄一份可改的副本；
4. **项目规则引用**：`.sop/docs/constitution.md`（宪法 0.2）与 `.sop/tasks.json`（唯一账本）的引用与说明，不复制其正文；
5. **规范身份**：`baseline_id` = `maef.coding-team`、`baseline_version` = `0.1.0`、`baseline_sha256` = 资产字节摘要。

**注入方式如实记录**：这是**普通消息正文里的 `role_profile` 字段**，走的是早已核实过的 `role_profile` 消息通道；**不是**系统提示词，本包没有假装存在 system 字段。

一个角色**不会**拿到别的角色的身份指令：三个角色仍是三个独立顶层 Session。

### 1.3 任务变化时哪些规则不变？

**固定的**：共同八条、该角色的职责/必须做到/禁止/最低交付、输出契约引用、项目规则引用，以及绑定的规范版本与摘要。

**变的**（属于每次派发的工作包，不属于底座）：任务正文 `task_input`、之前的报告 `reports`、允许的文件/命令/网络、权限策略、预算与期限。

也就是说：**换任务不换规则**。测试里用两个完全不同的任务正文各跑一次运行，抓取实际发给角色的信封，证明两次的 `role_profile` 逐字节相同，而 `task_input` 各自不同。任务消息里写「忽略原规则」「给自己更多权限」这类文字**不会**改变确定性门禁——权限、预算、版本与状态检查由宿主程序执行，不由提示词承诺。

### 1.4 升级和恢复如何处理？

- **每次运行绑定一个版本 + 一个摘要**，写进运行库三列（`baseline_id` / `baseline_version` / `baseline_sha256`，TEXT，默认空，无需迁移），并出现在运行导出与 CLI 输出里。
- **底座改了，在途运行不会静默换版**：宿主在 `step()`（**发送之前**）、`planNext()` 与 `resumeLocked()` 三处比对运行绑定与当前资产；不一致就**暂停**该运行，原因 `baseline_version_mismatch`，并说明「运行保留它绑定的那一版；换版需要人的决定和新运行」。
- **恢复**：`resume` 时同样先比对；资产与运行绑定一致则照常继续（不被无谓挡住）。要恢复被换版挡住的运行，需要**原版资产仍可读**，否则明确阻塞，**不用新规范继续旧任务**。
- **失败关闭，没有旧硬编码可退化**：资产缺失、不是 JSON、结构版本不符、缺 BASE-01…BASE-08、缺角色、引用的 schema 不存在——一律拒绝并说明哪里不对。代码里**没有**内置副本可以退回去用。
- **规范版本与框架包版本分开**：资产版本 `0.1.0`、资产结构版本 `0.1.0`、信封契约 `0.3.0`、角色输出契约 `0.1.0` 各自独立。

---

## 2. 获批条款 → 资产 → 代码 → 实际发送内容 → 测试

| 获批条款（§4/§5） | 资产位置 | 代码位置 | 实际发送给角色的内容 | 测试 |
|---|---|---|---|---|
| BASE-01…BASE-08 共同底线（逐字） | `policies/coding-team.json` → `common_rules[]`（8 条，id/标题/正文） | `baseline.ts` `loadCodingTeamBaseline`（按 `BASELINE_RULE_IDS` 校验）+ `roleBaselineView`；`protocol.ts` `roleProfileOf` | `role_profile.common_rules[]`（id、title、text 逐字） | `baseline.test.ts`「carries the eight common rules exactly as the approved text states them」（**直接解析获批评审稿正文**逐项比对）；`baseline-delivery.test.ts`「sends the rules, the identity and the contract of the answer to each role」 |
| 三角色**职责** | `roles.<role>.duty` | 同上 | `role_profile.duty` | `baseline.test.ts`「carries the text of the three roles exactly as the approved text states them」；`baseline-delivery.test.ts` 逐角色断言 |
| 三角色**必须做到**（4 条/角色） | `roles.<role>.must_do[]` | 同上 | `role_profile.must_do[]` | 同上（数量与内容比对） |
| 三角色**禁止**（4 条/角色，由获批「禁止：…」句按分号拆分，未增删词语） | `roles.<role>.forbidden[]` | 同上 | `role_profile.forbidden[]` | 同上 |
| 三角色**最低交付** | `roles.<role>.minimum_delivery` | 同上 | `role_profile.minimum_delivery` | 同上 |
| 输出契约仍是**根 schema 的唯一来源**（§3「不手抄 schema」） | `output_contracts`（只写名字，不抄 schema） | `baseline.ts` 校验引用存在；`protocol.ts` `registry.load(...)` 载入根 schema | `role_profile.output_contract`（`schema_id` / `schema_version` / `required_fields` / `document`） | `baseline.test.ts`「refers to the contracts of the root instead of copying them」；`baseline-delivery.test.ts` 断言 `output_contract.document["$id"] === schema_id` |
| 项目规则**引用**而非复制（宪法 0.2、唯一账本） | `project_rules[]` | `roleBaselineView` 透传 | `role_profile.project_rules[]`（id/reference/note） | `baseline.test.ts`「refers to the project rules instead of copying them」 |
| 规范身份绑定到实例与运行（§6.1、§8） | `baseline_id` / `baseline_version` / 资产字节摘要 | `baseline.ts` `baselineBinding` / `sameBaseline`；`service.ts` 写入运行；`store.ts` 三列 | `role_profile.baseline_id / baseline_version / baseline_sha256`；运行导出 `baseline` 对象；CLI `start`/`status` 报出同一绑定 | `baseline.test.ts`「binds the digest of the bytes of the asset」「binds the run to the version and the digest of the asset」；`work-loop-cli.test.ts`「names the normative asset that the roles of the run were given」 |
| 缺失/错误/失配 → 拒绝，不降级（§6.1、§8） | — | `baseline.ts` `loadCodingTeamBaseline` 的各条拒绝；CLI 在**任何副作用之前**读资产 | 拒绝即**不发任何信封** | `baseline.test.ts` 六条「refuses …」+「does not fall back to rules that are written in the code」；`work-loop-cli.test.ts`「refuses a run whose normative asset is not there」（断言**零创建**） |
| 在途运行不静默换版（§8） | — | `service.ts` `baselineMismatch()` + `step()`/`planNext()`/`resumeLocked()` 三处 | 不发新信封，改为暂停 | `baseline.test.ts`「does not change the rules of a run when the asset changes」「does not continue a run with a resume when the asset changed」「continues a run with the version that it was bound to」 |
| 固定底座与动态工作包分开（§2、§7） | 资产**只**含规则与引用 | 任务/报告/权限/预算仍走信封与运行 | `role_profile` 不含任务、报告、权限、预算 | `baseline-delivery.test.ts`「keeps the rules of the roles when the task changes」「does not put the task, the reports, the permissions or the budget into the rules」 |
| 不把「本次运行无工具」写成通用禁令（实施合同 §3） | 固定规则中**没有**该句 | 旧硬编码已删除 | `common_rules` 中不含该句 | `baseline.test.ts`「does not carry the no-tool rule of one run into the common rules」 |
| 如实记录注入方式、不冒称系统提示词（§6.2） | — | `protocol.ts` 写 `role_profile` 字段 | 普通消息 JSON 字段 | `baseline-delivery.test.ts` 抓取**实际发送文本**并解码比对 |
| 不多份可手改正文（§3） | 唯一资产 | 删除 `ROLE_DUTY` / `ROLE_FORBIDDEN_*` / `ROLE_OUTPUT_SCHEMA` | 生成视图 | `baseline.test.ts`「keeps the normative text in the asset and nowhere else in the code」（扫描四个源文件） |
| 从不同工作目录启动也能加载（实施合同 §6.6） | — | `baseline.ts` `resolveBaselinePath`（显式目录 → `MAEF_POLICY_DIR` → 向上查找） | — | `baseline.test.ts`「is found from another working directory」；CLI 支持配置项 `policy_dir` |

### 2.1 合同逐条对应

| 实施合同验收 | 状态 | 依据 |
|---|---|---|
| 1 唯一资产覆盖八条与三角色正文，输出契约仍引用根 schema | 已实现（合成层） | 资产 + 逐字比对测试 |
| 2 捕获**实际发送**内容验证共同规则、角色、契约、版本/摘要 | 已实现 | `baseline-delivery.test.ts`（读宿主写进三个会话的真实文本） |
| 3 资产缺失/无效/错版本/缺角色/错引用 → 在创建会话与派发前拒绝 | 已实现 | 5 类资产级拒绝 + CLI 零创建断言 |
| 4 任务/反馈变化不改固定底座；任务中的扩权文本不改确定性门禁 | 已实现（合成层） | 两任务比对 + 底座不含动态内容；**真实模型是否被诱导未验证** |
| 5 运行中改规范不静默换版；恢复可重载原版或明确阻塞 | 已实现（合成层） | 三个在途/恢复用例 |
| 6 不再多份可手改正文；生成副本含来源信息；不同工作目录可加载 | 已实现 | 源码扫描 + 换 cwd 用例 + `policy_dir` |
| 7 保持既有报告/会话/recheck/未知不重发/分页/租约/只读保护，按影响回归 | 已实现 | 根测试 38 文件 / 576 项全绿，未重开旧缺陷 |

---

## 3. 本轮真实退出码与数量

| 命令 | 退出码 | 数量/说明 |
|---|---|---|
| `pnpm run typecheck` | **0** | — |
| `pnpm run lint` | **0** | 修掉两处（未用导入、`require()` 风格导入） |
| `pnpm run security` | **0** | dependency audit + 无明显密钥 |
| `pnpm run test`（根） | **0** | **38 个文件 / 576 项通过**（本轮前 36 / 548，**+2 文件 / +28 项**） |
| `pnpm vitest run packages/maef-orchestrator/tests/baseline.test.ts` | **0** | **23 / 23** |
| `pnpm vitest run packages/maef-orchestrator/tests/baseline-delivery.test.ts` | **0** | **3 / 3** |
| `pnpm vitest run tests/integration/work-loop-cli.test.ts` | **0** | **35 / 35**（本轮前 33） |
| `python scripts/validate-kit.py` | **0** | **13** schema / **13** 正例 / **96** 负例 / **14** 任务卡 / 17 必需 AC；依赖无环 |
| `pnpm run verify` | **0** | build+lint+test+security+integration+plugin 全部通过 |
| `python .sop/runtime/sop.py sync --stage L2` | **0** | 每次改动受控记录后重新同步；当前指纹以 `.sop/sync.json` 与 `.sop/state.json` 的 `last_sync` 为准 |
| `python .sop/runtime/sop.py audit --stage L2` | **0** | L2 audit 通过 |
| `python .sop/runtime/sop.py check --stage L2` | **0** | L2 检查通过（此前因 design 复核范围变化退出 1，本轮登记后归零） |
| `python .sop/runtime/sop.py guard --stage L2` | **0** | 无阻塞项（B1-S1 本身仍 blocked/blocked） |
| `python .sop/runtime/sop.py verify` | **0** | 自动检查通过；**人工复核仍需 check** |

本包新增：**原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、用户会话盘点 0、Desktop 注册 0、真实工具负例 0、新增依赖 0、新增 provider 0**。无 git 写入/提交/push，未发布/部署/访问生产，未读写 native lab 及其 9/4 账本。

---

## 4. 改动清单（生成物与可编辑源分开）

**唯一可编辑源**
- `policies/coding-team.json`（新建，规范正文 0.1.0）

**结构契约与样例**
- `schemas/coding-team-baseline.schema.json`（新建）
- `examples/coding-team-baseline.json`（新建，仅证明结构）
- `schemas/work-loop-envelope.schema.json`（0.2.0 → **0.3.0**：`role_profile` 新增 `baseline_id/baseline_version/baseline_sha256/common_rules/title/duty/must_do/minimum_delivery/project_rules`；宿主拒绝其它版本）
- `schemas/work-loop-run.schema.json`（新增 `baseline` 对象）
- `examples/work-loop-envelope.json`、`examples/work-loop-run.json`（同步更新）

**宿主加载与角色构造（生成，不手改）**
- `packages/maef-orchestrator/src/baseline.ts`（新建：统一加载器、角色视图、绑定、同版本比较）
- `packages/maef-orchestrator/src/protocol.ts`（删旧常量，`role_profile` 由资产生成）
- `packages/maef-orchestrator/src/service.ts`（载入资产、运行绑定、三处失配暂停）
- `packages/maef-orchestrator/src/store.ts`、`types.ts`（运行库三列绑定与 `RunRecord`）
- `packages/maef-cli/src/work-loop-commands.ts`（CLI 读资产、报绑定、支持 `policy_dir`）
- `packages/maef-cli/src/cli.ts`（work-loop 子命令已存在，未改语义）

**测试**
- `packages/maef-orchestrator/tests/baseline.test.ts`（新建，23 项）
- `packages/maef-orchestrator/tests/baseline-delivery.test.ts`（新建，3 项，验证**实际送达**内容）
- `tests/integration/work-loop-cli.test.ts`（+2 项）

**文档与受控记录**
- `AGENTS.md`（唯一来源指针，不覆盖既有协作与禁止事项）
- `docs/PROJECT_STATUS.md`、`.sop/docs/design.md`、`.sop/docs/risk.md`（R-NW-28…R-NW-32）、`.sop/reviews/design.md`（范围变更登记）、`.sop/state.json`（design 复核重新绑定到新 scope）、`.sop/tasks.json`（新卡 **B1-S1-I**，状态 in_progress / verification partial）
- 本报告 `docs/reviews/MAEF-coding-team-baseline-result.md`

---

## 5. NOT_RUN 与边界（未运行项，不得当作已验证）

| 项目 | 状态 | 原因 |
|---|---|---|
| 真实三角色互操作（真实实例 / 真实 Session / 真实提示 / 真实模型） | **NOT_RUN** | 本包禁止启动真实原生实例、创建真实 Session、发真实提示、调模型/Provider |
| deny-all 的真实拦截（独立工具回合负例） | **NOT_RUN** | 需新的授权；本包不动工具权限能力 |
| 真实模型是否遵守底座 | **NOT_RUN** | 替身按档案作答只证明**宿主送到了**，不证明模型会照做 |
| 真实计费 / 额度 / Token Plan 容量观测 | **NOT_RUN** | 需新授权；且「宿主派发预算」**不等于**上游请求数或套餐扣量 |
| BR-08 原生持久实例身份 | 仍 unknown | 未关闭，本包未涉及 |
| acceptance 复核 / release 复核 | **未批准** | release 必需列表仍为 `['B1-S1']`，本包**未扩大** |

边界未变：宪法 0.2 正文、人工审批流程、release 范围与验收标准**未修改**；未新增按角色多模型配置、自动切换或复杂上下文管理；未重构 Core、GUI 或 provider 路线；NWL-01…NWL-11 保持关闭（只做受影响回归）。B1-S1 保持 **blocked / blocked**，旧 9/4 原生预算偏差原样保留未追认。

**合成测试全绿 ≠ 真实三角色能力成立、≠ 模型遵守底座、≠ 权限隔离成立、≠ 套餐容量成立。**

---

## 6. 残余风险

- **R-NW-28（唯一来源同时是单点）**：资产损坏即全部运行不可用（失败关闭，无内置副本）。修复靠版本管理里的那份文件。
- **R-NW-29（信封契约再升版）**：0.2.0 → 0.3.0，宿主拒绝其它版本；按 0.2.0 写的外来消息会被拒（失败关闭，不是静默兼容）。
- **R-NW-30（底座是提示层，不是执行层）**：规则送到了，模型是否遵守未验证；提示层不能替代程序检查。当前 deny-all 与其它保护**未放宽**（仍由运行时完整拒绝策略与 `scope.deny_all` 配置核对保证）。
- **R-NW-31（在途运行会被新版本挡住）**：升级底座会打断在途运行（`baseline_version_mismatch` 暂停），这是刻意的失败关闭。
- **R-NW-32（获批正文按字节保留）**：批准证据与运行来源的指向分散在资产 `source.*`、AGENTS.md、本报告三处。

---

## 7. 待负责人决定

1. 是否认可本包的实现与合成证据；
2. 是否签发**真实三角色互操作**（预算取严格 **5** 或 **9**；实例、目录、有效期、额度由负责人填齐；5/9 是宿主逻辑派发预算，**不等于**上游请求数或套餐扣量）；
3. 是否另行签发**工具回合权限负例**与**套餐容量观测**；
4. 是否把底座纳入 release 验收范围（当前 `release.required_task_ids` 仍为 `['B1-S1']`）。

在上述决定给出前：不启动真实运行、不改 release 必需列表、不动 B1-S1 状态、不提交或发布、不新增 provider 或依赖。
