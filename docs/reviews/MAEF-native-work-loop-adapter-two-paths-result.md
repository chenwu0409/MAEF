# 接线修复的两条补齐路径：NWL-05 与 NWL-11 关闭，等待独立复核

日期：2026-11-17。执行依据：`docs/reviews/MAEF-native-work-loop-adapter-repair-closure-review.md` 最后一节「给 OpenCode 的最小后续范围」（负责人本轮实际签发，**仅限 NWL-05、NWL-11**）。
上一轮依据：`docs/tasks/MAEF-native-work-loop-adapter-repair-closure.md`；交付：`docs/reviews/MAEF-native-work-loop-adapter-repair-closure-result.md`。
执行者：OpenCode（普通 Build，继续现有会话）；复核：本助手（需求/规格/证据协作角色）。

**状态：两条补齐路径完成，停在独立复核点。本报告不是人工验收，不批准真实三角色运行，不落地统一底座，不改 release 必需列表，不动 B1-S1 状态。**

---

## 1. 给负责人看的

### 1.1 这一轮补齐了什么（两条，各一句）

- **NWL-05（模型条目内部的路线覆盖）**：路线核对现在**下探到模型条目**。固定 2.3.0 客户端支持的模型级 `modelID / package / settings / headers / body / variants` 等字段——本仓库**只核实过「空的模型定义」**，所以**只有空定义被接受**，任何未核实的模型级覆盖**一律失败关闭**（按**形状**拒绝，不按字段名黑名单）。顶层 provider 合法、目录同名 active，都**不能**再让一条被换掉路线的模型条目通过。**未新增任何 provider、依赖或功能面。**
- **NWL-11（批准复查被扩大成批准创建）**：新增绑定状态 **`recheck`**——「人工批准**再看一下已有的那条记录**」，**不是**「批准重建」。批准后的行为：**404 ⇒ 继续阻塞、零 create**；**原记录完整匹配 ⇒ 恢复为 ready**；**不匹配 ⇒ 仍是 conflict**；**历史证据（含冲突原因与人工备注）保留**。批准复查**不能**被升级成创建：通用恢复函数 `approveBindingRecovery` 对 `recheck` 绑定**明确拒绝**（「批准再看一下」与「批准重建」是两个决定）。**本包未新增重建功能，也未新增任何命令行。**

### 1.2 这一轮**没有**动什么

- **NWL-01/02/03/04/06/07/08/09/10 保持关闭**：不重做、不重新列为未修、不降低任何保护，只做受影响路径回归（见 §3）。
- **未**新增 provider、**未**新增依赖、**未**新增重建功能、**未**新增恢复命令行、**未**落地统一底座、**未**改 release 必需列表、**未**动 B1-S1 状态、**未**提交/push/发布/部署/访问生产。

### 1.3 仍然不能证明的

- **全部证据仍是合成的**：本轮用的是本机合成 HTTP 服务与合成替身网关。真实实例上的三角色闭环、真实模型是否遵守角色档案、`deny-all` 的真实拦截、真实计费/额度/**Token Plan 容量**、原生持久数据实例身份（BR-08）**一律 NOT_RUN**。
- **模型级覆盖的核实范围**：本轮只承认**空模型定义**。若将来取得某模型级字段的核实证据，可在登记后放行；**在此之前一律拒绝**。
- **`recheck` 的边界**：批准复查**只**允许「看已有记录」。若那条记录已经不在了，绑定会一直停在 `recheck`（阻塞），**没有**任何路径能把它变成「重建」——那是另一个决定，**本包不实现**。
- **派发次数不是上游请求次数**：本报告中的任何次数都是**宿主逻辑派发次数**，不等于 provider 实际请求数、内部重试数或套餐扣量。

### 1.4 对上一份报告的更正（两条「已关闭」当时并不完整）

`docs/reviews/MAEF-native-work-loop-adapter-repair-closure-result.md` 写着 NWL-05 与 NWL-11 已关闭。**这句话当时不成立**：独立复核在同一根因下找到了两个嵌套路径——**模型条目内部**的覆盖没被核对（NWL-05），以及**批准复查被扩大成批准创建**（NWL-11）。原报告**原文保留**，更正登记在文首（见 §6）。

### 1.5 来源归类

| ID | 来源归类 | 说明 |
| --- | --- | --- |
| NWL-05 | **上一轮的残留（同一根因的嵌套路径）** | 上一轮核对了 provider 顶层与 `settings`，**没有**核对 `models` 内部；复核方在同一根因下补出这一层。本轮**不新增 ID**，只补这一层。 |
| NWL-11 | **上一轮修复引入** | `approveBindingConflictResolution` 是上一轮新增的人工入口，它把绑定写成 `planned`——而 `planned` 正是**唯一**允许 create 的状态，于是「批准复查」被放大成「批准创建」。本轮**收紧**该入口，不新增重建功能。 |

---

## 2. 逐项：NWL-05 / NWL-11

> 每项：**根因与来源 → 代码落点 → 忠实反例 → 红/绿 → 受影响回归 → 未运行**。

### NWL-05 模型条目内部的路线覆盖

- **根因（上一轮残留，同一根因的嵌套路径）**：`checkProviderRoute` 限制了 provider 顶层字段与 `settings` 字段，CLI 只确认 `models` 里**存在**本次模型的键——**没有**核对模型条目**内部**。固定 2.3.0 客户端在模型条目上支持 `modelID / package / settings / headers / body / variants` 等字段；顶层路线合法**不能**排除模型级把实际运行路径换掉。同名 active 目录也**不能**证明该覆盖是获准的。
- **代码落点**：
  - `packages/maef-adapter-opencode/src/provider-route.ts`：`checkProviderRoute()` 增加 `models` 一层的核对——
    - `models` 必须是**模型定义的映射**（不是字符串、不是 null、不是数组）；
    - 每个模型条目必须是**对象**（不是字符串、null、数字、数组）；
    - 每个模型条目**不得携带任何字段**：本仓库只核实过**空的模型定义**，所以**空定义是唯一被接受的形状**；
    - 拒绝是**按形状**做的（任何字段都拒），不是按字段名黑名单，因此 `package` / `settings` / `headers` / `body` / `variants` / `modelID` / `id` / `name` 以及将来出现的任何字段**一律**被拒。
  - **未**新增 provider、**未**新增依赖、**未**新增网络请求：检查纯本地。
  - `packages/maef-cli/src/work-loop-commands.ts`：**未改动**——它调用同一个 `checkProviderRoute`，因此 CLI 自动获得这一层核对（顶层 `providers` 形状、canonical、字段白名单、凭据变量、模型存在性、环境变量有值的检查全部保留）。
- **忠实反例**：
  - **新增** `packages/maef-adapter-opencode/tests/provider-route.test.ts`（5 项）：
    1. 「accepts the route that this repository has verified」——**合法形状仍然通过**（正例）；
    2. 「refuses a model entry that replaces the package and the endpoint」——**复核方那条反例逐字复现**：顶层合法、`package: "unverified-package"` + `settings.baseURL` ⇒ `ok=false`，问题里点出 `package` 与 `settings`；
    3. 「refuses a model entry that carries any other override」——`headers` / `body` / `variants` / `modelID` / `id` / `name` 六种覆盖**逐一**被拒（证明拒绝的是形状，不是示例字符串）；
    4. 「refuses a model entry that is not a definition at all」——字符串 / null / 数字 / 数组一律被拒；
    5. 「refuses a provider whose models are not a map of definitions」——`models` 形状不对一律被拒。
  - `tests/integration/work-loop-cli.test.ts`「refuses a model entry that replaces the route of that model」（端到端）：目录里同名模型 active、顶层合法、模型条目带覆盖 ⇒ **入口点拒绝**、**0 会话**、诊断里点名该模型。
- **红/绿**：红 = 本包实跑（先加反例、未改实现）：`provider-route.test.ts` **4 项失败**「expected true to be false」（**检查器接受了模型级覆盖**），CLI 端到端 1 项失败（**入口点没有拒绝**）。绿 = `provider-route.test.ts` **5/5**、CLI **33/33**（退出码均为 0）。
- **受影响回归**：适配器端口 **24/24**（NWL-03/NWL-06/NWL-10 保护不变）、团队 22/22、存储 18/18、归属 24/24、workflow 8/8、原生闭环 9/9、替身闭环 4/4、根 **548 项全绿**。
- **未运行**：真实实例上带模型级覆盖的配置会怎样（真实运行才知）；真实路由是否可达——本轮只做**配置形状与已核实事实**的一致性核对。

### NWL-11 批准复查不等于批准创建

- **根因（上一轮修复引入）**：`approveBindingConflictResolution` 的说明写的是「把已存在的会话再读回一次」，备注也写着「may be looked at again」，但它把绑定写成 **`planned`**——而 `planned` 是**唯一**允许 create 的状态。于是 `ensureTeam` 看到 `planned` + 回读为 404，就按「从未尝试」处理并**调用 create**。
- **代码落点**：
  - `packages/maef-orchestrator/src/types.ts`：`BindingState` 新增 **`recheck`**（并写入状态语义的说明）：「人工批准**再看一次已有的那条记录**；不是创建许可；会话不在时绑定继续阻塞」。
  - `packages/maef-orchestrator/src/team.ts`：
    - `ensureTeam()`：状态为 `recheck` 且回读为 **404** ⇒ **阻塞**（outcome `unknown`）、**绑定保持 `recheck`**、**不向运行时请求任何东西**（**零 create**）；
    - 回读**有**记录且**完整匹配** ⇒ 写回 `ready`（按获准复查恢复），**证据合并**（冲突证据与人工备注都还在）；
    - 回读**有**记录但**不匹配** ⇒ 写回 `conflict`（仍是冲突），**证据不被抹除**；
    - `approveBindingConflictResolution()`：目标状态由 `planned` 改为 **`recheck`**，证据文字明确写「**该决定不批准任何创建**（the decision approves no create）」；
    - `approveBindingRecovery()`：**明确拒绝** `recheck` 绑定（「批准再看一下」与「批准重建」是两个决定，后者不在本包内）⇒ **批准复查无法被升级成创建**；
    - **冲突证据现在带原因**：写 conflict 时，证据里除了读回的事实，还写入**冲突的原因**（`checked.problems`）——冲突的原因不在盘上，人工就无从复查。
  - `packages/maef-orchestrator/src/store.ts`：**未改动**——`state` 列是 TEXT 且无 CHECK 约束，新状态**不需要迁移**；既有守卫「ready 只可被写成 ready 或 conflict」**原样有效**（`recheck` 属非 ready，被拒）⇒ **ready 不回退意图的保护未被放宽**。
  - **未**新增重建功能、**未**新增恢复命令行。
- **忠实反例**（`packages/maef-orchestrator/tests/team.test.ts`，新增 3 项）：
  1. 「does not create a session when a human only approved a re-check」——**逐条复现复核方的五步**：建队成功 → 回读模型变错 ⇒ 持久 conflict → **从替身里删掉该会话** → 以「只复查已有记录，不批准创建」的备注调用人工入口 → 再 `ensureTeam` ⇒ **阻塞（非 ready）、`runtime.creates` 不变（零 create）**；盘上仍看得到冲突原因与人工备注；
  2. 「restores the binding when the record of the runtime matches again」——同一批准下，**记录仍在且匹配** ⇒ 恢复为 `ready`、**零 create**、**历史证据保留**；
  3. 「keeps the conflict when the record of the runtime does not match」——同一批准下，**记录不匹配** ⇒ **仍是 conflict**、证据保留。
- **红/绿**：红 = 本包实跑（先加反例、未改实现）：第 1 项失败「**expected true to be false**」——`after.ok` 为 **true**，即**宿主真的创建了会话**并回到 ready（与复核方观测到的 `outcome=ready / extraCreates=1` 一致）；第 2、3 项失败于证据里没有冲突原因（暴露了「冲突原因未落盘」）。绿 = 团队测试 **22/22**（退出码 0）。
- **受影响回归**：既有「does not repair a conflict by itself」「keeps the conflict of a binding that was ready」「does not continue by itself when the facts look normal again」「lets a human decide that a conflict may be looked at again」「does not create the session again when the answer of the create was lost」「lets a human decide that an unknown binding may be tried again」「refuses a recovery of a binding that needs none」全部保持通过 ⇒ **未知创建仍不自动重发、恢复仍需人工、冲突仍不自修**。存储测试 **18/18**（ready→conflict 落盘与 ready→planned 仍被拒均保持）。
- **未运行**：真实实例上的绑定冲突与人工复查（真实运行才知）；`approveBindingConflictResolution` **未接命令行**。

---

## 3. 本轮实际验证（真实退出码，不预填数量）

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `pnpm run typecheck` | **0** | — |
| `pnpm run lint` | **0** | `eslint packages tests --max-warnings 0` |
| `pnpm run security` | **0** | `dependency audit: passed`；`no obvious secret findings` |
| `pnpm run test` | **0** | **36 个文件 / 548 项通过**（本轮前 35 / 539，**+1 文件 / +9 项**） |
| `python scripts/validate-kit.py` | **0** | 12 schema / 12 正例 / 87 负例 / 13 任务卡 / 17 必需 AC / 依赖无环 |
| `pnpm run verify` | **0** | 含插件 typecheck/build |

**逐文件（各自退出码 0）**：

| 文件 | 本轮前 | 本轮后 | 覆盖 |
| --- | --- | --- | --- |
| `packages/maef-adapter-opencode/tests/provider-route.test.ts` | —（新文件） | **5** | NWL-05（5） |
| `packages/maef-adapter-opencode/tests/work-loop-port.test.ts` | 24 | 24 | NWL-03/06/10 回归（未改动） |
| `packages/maef-orchestrator/tests/team.test.ts` | 19 | **22** | NWL-11（3）+ NWL-02/NWL-11 旧路径回归 |
| `packages/maef-orchestrator/tests/store.test.ts` | 18 | 18 | NWL-08/NWL-11 旧路径回归（未改动） |
| `packages/maef-orchestrator/tests/attribution.test.ts` | 24 | 24 | NWL-04 回归（未改动） |
| `packages/maef-orchestrator/tests/workflow.test.ts` | 8 | 8 | start 校验回归（未改动） |
| `tests/integration/work-loop-cli.test.ts` | 32 | **33** | NWL-05 端到端（1）+ 旧路径回归 |
| `tests/integration/work-loop-native.test.ts` | 9 | 9 | NWL-01 回归（未改动） |
| `tests/integration/work-loop-fake.test.ts` | 4 | 4 | 替身闭环回归（未改动） |

固定 SOP 门禁（**均带显式 `--stage L2`**；`verify` 本身无 `--stage` 选项，按其 CLI 实际形状调用）：

| 命令 | 退出码 | 输出 |
| --- | --- | --- |
| `python .sop/runtime/sop.py sync --stage L2` | **0** | `状态同步完成: L2 / <指纹>` |
| `python .sop/runtime/sop.py audit --stage L2` | **0** | `L2 audit 通过` |
| `python .sop/runtime/sop.py check --stage L2` | **0** | `L2 检查通过` |
| `python .sop/runtime/sop.py guard --stage L2` | **0** | `L2 guard 通过` |
| `python .sop/runtime/sop.py verify` | **0** | build / lint / test / security / integration 五个门禁全部自动检查通过 |

### 3.1 红证据

- **NWL-05**：本包先加反例、未改实现 ⇒ `provider-route.test.ts` **4 项红**「expected true to be false」（检查器接受了模型级覆盖）+ CLI 端到端 **1 项红**（入口点未拒绝）⇒ 改实现后 **5/5 + 33/33 绿**。
- **NWL-11**：本包先加反例、未改实现 ⇒ 「does not create a session when a human only approved a re-check」**红**「expected true to be false」（`after.ok=true`，宿主**真的创建了会话**，与复核方 `outcome=ready / extraCreates=1` 一致）；另 2 项红于「冲突原因未落盘」⇒ 改实现后 **22/22 绿**。
- 两项都是**先复现失败再改实现**，无「先改实现后补反例」的情形。

---

## 4. 受影响的旧路径与未运行项

**受影响的旧路径（均有回归断言）**：
- `checkProviderRoute` 新增 `models` 一层的形状核对（只接受空模型定义）；
- `BindingState` 新增 **`recheck`**（TEXT 列，**无迁移**）；
- `ensureTeam` 新增 `recheck` 分支：404 ⇒ 阻塞、零 create、状态保持 `recheck`；
- `approveBindingConflictResolution` 的目标状态由 `planned` 改为 `recheck`，证据文字写明「不批准任何创建」；
- `approveBindingRecovery` 对 `recheck` 绑定**明确拒绝**；
- 冲突写入的证据**新增冲突原因**（`checked.problems`），历史证据不被抹除；
- CLI **未改动**（自动获得模型级核对）。

**未运行（本包明令禁止或不在范围内）**：
真实 OpenCode 实例、真实原生 Session、真实提示、真实模型/Provider 调用、真实凭据读取、用户会话盘点、Desktop 注册、工具回合权限负例、真实三角色任务、源码写入任务、Git 写入/提交/push、发布/部署/生产访问、旧 native lab 及其 9/4 账本、run-01…run-05 的账本与原始 evidence/journal、统一底座资产的落地。
**本轮新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、用户会话盘点 0、Desktop 注册 0、真实工具负例 0、底座代码落地 0、新增依赖 0、新增 provider 0。**

---

## 5. 边界与需要负责人决定的事

- **不自行进入下一阶段**：本包停在独立复核点；**不**自动进入统一底座、**不**自动跑真实团队测试。复核方的结论「两条收口后，接线修复应退出队列」是**复核方的判断**，本执行方只把它如实转述，**不代负责人决定**。
- **仍需负责人另行签发**：真实三角色无工具互操作（预算候选仍是**严格 5** 或 **9**，**宿主逻辑派发预算，不等于上游请求数或套餐扣量**）、工具回合负例（`deny-all` 的真实拦截）、Token Plan 容量观测。
- **需要负责人知道的能力边界**：模型条目目前**只接受空定义**；`recheck` 状态下**没有任何重建路径**（按本包范围刻意如此）。

---

## 6. 落点清单（受影响路径）

**新增**：
- `packages/maef-adapter-opencode/tests/provider-route.test.ts`（NWL-05 的忠实反例）
- `docs/reviews/MAEF-native-work-loop-adapter-two-paths-result.md`（本文件）

**修改**：
- `packages/maef-adapter-opencode/src/provider-route.ts`（模型条目一层的形状核对）
- `packages/maef-orchestrator/src/types.ts`（新增绑定状态 `recheck` 及其语义）
- `packages/maef-orchestrator/src/team.ts`（`recheck` 分支、批准复查的目标状态与证据、恢复函数的拒绝、冲突证据带原因）
- `packages/maef-orchestrator/tests/team.test.ts`（NWL-11 的三条忠实反例）
- `tests/integration/work-loop-cli.test.ts`（NWL-05 的端到端反例）
- `docs/reviews/MAEF-native-work-loop-adapter-repair-closure-result.md`（**文首更正，原文保留**）
- `.sop/tasks.json`、`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/state.json`、`docs/PROJECT_STATUS.md`（固定 SOP 的必要事实同步）

**未新增或升级任何依赖；未新增 provider；未新增重建功能；未新增命令行。**
