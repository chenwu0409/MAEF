# run-02 最终合并包修复结果（一次交回独立复核）

2026-11-18，项目 `F:/projects/MAEF`，分支 `b1-dev`，HEAD `6358b93` 加工作区。

结论：本轮把 `docs/reviews/MAEF-run-02-final-consolidated-review.md` 列出的**五项确定残留**与**路径策略段**一次修完，并交付一个**可直接运行**的执行包（任务专用小执行器 `scripts/three-role-run-02/`）。**本轮没有运行 run-02**，没有启动任何真实实例，没有创建任何原生 Session，没有发出任何模型请求，没有读取任何真实凭据。

实测边界：原生 Session **0**、原生运行时实例 **0**、模型/Provider 请求 **0**、真实提示 **0**、真实凭据读取 **0**、数据库写入 **0**、Desktop 注册 **0**、用户会话盘点 **0**、新增依赖 **0**；未做 Git 暂存/提交/push/stash/restore/reset/clean，未发布/部署/生产访问；未自签验收、未自签运行批准、未自签安全例外。

---

## 1. 授权范围与本轮不做的事

| 项 | 内容 |
|---|---|
| 依据 | `docs/reviews/MAEF-run-02-final-consolidated-review.md`（复核）、`docs/tasks/MAEF-team-model-selection-amendment.md`（模型选择合同）、负责人在本轮转交的范围 |
| 允许改 | `packages/maef-adapter-opencode/src/`（`instruction-sources.ts`、`provider-route.ts`、新建 `safe-id.ts`）、`packages/maef-cli/src/work-loop-commands.ts`、`packages/maef-orchestrator/src/team.ts`、`tests/fixtures/native-service.ts`、相应测试、`build/three-role-live/run-02/`（配置与计划）、新建 `scripts/three-role-run-02/`、治理与事实记录 |
| 未改 | `policies/coding-team.json`、根 schema、Core 与 Orchestrator 业务逻辑、安全门禁脚本、依赖与锁文件、全局配置、Desktop |
| 明确不做 | 真实实例/Session/模型/凭据调用、用户会话读取、Git 写入、发布部署、`run-02` 的实际启动、任何自签批准或例外 |

---

## 2. 逐条修复

### 2.1 复核第 1 项：实际 provider 没有绑定到已批准的 GO 路线

**问题**：只比较 provider 的 id，丢弃了 canonical / package / 凭据变量 / 模型 `modelID` 与 `package` 等身份；调用方本地文件检查通过 ≠ 实际 ConfigEntry 一致。

**修复**：

- 新增 `packages/maef-adapter-opencode/src/provider-route.ts`：把仓库**已核实**的路线（canonical、凭据来源变量名、模型 id、**唯一被接受为空定义**的模型条目、未被命名的字段即拒绝）固化为一张表；新增 `providerRouteFactsOf()`（把实际 ConfigEntry **投影**为安全事实：canonical、凭据变量**名**、模型 id、未知字段的**名字**）与 `checkProviderRouteFacts()`（红线检查）。
- `checkProviderRoute()` 改为委托给事实检查；诊断只输出固定问题码 `[IS-13]`、种类与计数，**永不**输出凭据值、凭据变量名原文或未知字段名原文（未知项一律 `safeId(value)=sha256(value).slice(0,12)`）。
- 载体判定从「聚合后的 shape」改为**逐文档**判定（`instruction-sources.ts`）。

**证据**：

| 反例 | 用例 |
|---|---|
| 同 id 改 env/apiKey 为 STARTER | `packages/maef-adapter-opencode/tests/instruction-policy.test.ts` → “refuses the actual provider when its credential comes from another variable”；`packages/maef-adapter-opencode/tests/provider-route.test.ts` → “refuses a credential that comes from another variable” |
| provider 自带未批准 `package` | 同上 → “refuses the actual provider when it carries a package of its own”；集成 “refuses an instance whose provider carries a package of its own” |
| 模型条目自带 `modelID`/`package` 覆盖 | 同上 → “refuses the actual provider when a model carries an override of its own”；集成 “refuses an instance whose model carries an override of its own” |
| provider 自称 canonical（别名） | 集成 “refuses a provider that names itself as its own canonical name” |
| provider 自带 endpoint | 集成 “refuses a provider that declares an endpoint of its own” |
| 非批准路线 | “refuses a provider that is not a route of the approved list” |
| 凭据是字面量 | “refuses a provider that carries a literal credential” |

### 2.2 复核第 2 项：预热对象被当成关闭

**问题**：`warming:{}` 经聚合后 shape 变成 empty，被当作「关闭」通过。

**修复**：`warming` 载体只接受**缺省**或**严格布尔 `false`**（`NativeConfigCarrier.strictlyOff` 只对布尔 `false` 为真）；`null`、空字符串、空对象、数组、`true` 全部拒绝。判定**逐文档**进行，不再依赖聚合 shape。

**证据**：`instruction-policy.test.ts` → “refuses a warming carrier that is on” / “accepts a warming carrier that is off or absent”（用例内覆盖 `true`、`{}`、`""`、`null`、`[]` 各形态）。

### 2.3 复核第 3 项：未知配置键仍可带秘密进入日志 + 空外部集合不可旁路

**问题**：未知字段分支直接回显 `carrier=name`；CLI 对未知例外字段名原样回显；本次 run-02 要求「空外部集合」，但 CLI 仍会接受普通 `file+hash`。

**修复**：

- 新增 `packages/maef-adapter-opencode/src/safe-id.ts`（`safeId` / `safeIds`，同时打破 `instruction-sources.ts` ↔ `provider-route.ts` 的导入环；`instruction-sources.ts` 再导出 `safeId`，**公开 API 不变**）。
- 未知配置键、未知载体名、未知例外字段名一律以 `safeId` 出现；已知固定载体名保留字面量。
- 新增问题码 `[IS-14]`（provider 选择）与 `[IS-13]`（provider 路线）。
- 新增 scope 字段 `allowed_instruction_sources`：`"empty" | "declared"`（默认 `"declared"`）。**本次 run-02 用 `"empty"`**：任何非空外部来源集合在配置层与运行入口（`checkInstructionSourcesOfRun`）**双重拒绝**，不存在旁路；`kind` 之外的其它用途函数保留，但本次 profile 不可绕过。

**证据**：`instruction-policy.test.ts` → “names an unknown carrier by its safe identifier and never by its name”、“names a source by its safe identifier and never by its name”；`packages/maef-cli/tests/instruction-sources.test.ts` → 空 profile 与未知 profile 的用例；`packages/maef-cli/tests/model-selection.test.ts` → 选择派生与冲突用例。CLI 出口的脱敏另有断言（未知字段名只出现 `safeId`）。

### 2.4 复核第 4 项：运行配置写入了虚构 Core 身份

**问题**：`work-loop.config.json` 写有 `core_store_id=store-three-role-live-02`、`core_epoch=epoch-three-role-live-02`，`coreIdentity()` 优先这两个值 ⇒ 跳过真实 discovery。

**修复**：两个占位字段**已从配置删除**；同 `run_dir` 走现有的真实发现记录（`readDiscovery`）解析身份。运行包不再携带任何手写身份；执行器的包核对把「配置里带手写 Core 身份」直接列为**拒绝项**。

**证据**：`build/three-role-live/run-02/config/work-loop.config.json`（无该两字段）；`tests/three-role-run-02/run-02-runner.test.ts` → “is read by the real configuration reader of the host”（`readWorkLoopConfig` 真实实现读该配置，且 `core_store_id`/`core_epoch` 为 `undefined`）、“carries no identity of the Core that was written by hand”。

### 2.5 复核第 5 项：执行计划还不是可直接运行的命令链

**问题**：实例口令被设置但 `/api/model` 不带 Basic 认证；轮询结束没有真正抛错；只判 200 不核对目标模型；实例 `Start-Process` 无 cwd/捕获；Core 是前台长驻却继续同终端命令；无真实可执行流程。

**修复**：交付**任务专用小执行器** `scripts/three-role-run-02/`（入口 `run-02.mjs`，模块 `lib/{contract,env,readiness,workspace,lifecycle,redact,run-02-runner}.mjs`），并把计划改写为与执行器一致的命令链（`build/three-role-live/run-02/plan/run-02-execution-plan.md` §1）。执行器具备：

| 复核要求 | 执行器实现 |
|---|---|
| 同进程环境中明确注入批准 GO 变量并排除其它通路 | `buildRunEnv` 只继承纯系统项、丢弃全部凭据形状项；`auditRunEnv` 在启动前拒绝任何原生配置/认证入口；实例子进程只得到 `MINIMAX_API_KEY_GO`（+ 隔离用 XDG/OPENCODE 变量） |
| 本次随机口令仅内存 | `randomBytes(24)` 生成的实例口令只进子进程环境与 Basic 头，**不落盘、不打印、不入库**；证据写入前再做字节扫描，命中即拒绝写入 |
| 有认证、正确 URI 编码、目标模型确认与硬截止的就绪检查 | `waitForModelReadiness`：Basic 认证 + 固定客户端的 `location[directory]=` 深度对象查询（目录值 `encodeURIComponent`）+ 必须命中 **provider+model 且 `status=active`** + **硬截止**（超时抛 `ReadinessError`，不放行） |
| 隐藏后台进程并保留身份 | `startChild`：`windowsHide: true`、明确 `cwd`、记录 `pid` 与 `startedAt` |
| Core 发现记录读回 | Core 作为**执行器托管的常驻子进程**启动；`readCoreDiscovery` 读回真实 `storeId`/`executionEpoch`/`pid`/`port`，且 `pid` 必须等于本次子进程，否则拒绝 |
| `finally` 分别停自建 Core 与原生实例、核对双端口释放 | `finally` 中分别 `stopChild`（按 PID + 启动时间核实身份，只停自建），随后 `waitForPortReleased` 分别核对 `52111` 与 `52021`；**用户日常服务 `28894` 只观察（`netstat` 前后 PID 比对），绝不结束** |
| 不递归清理未知旧目录；旧目录/证据的处理 | `prepareWorkspace`：目标必须**位于授权临时根内**，删除前用 `verifyRemovalTarget` 沿链检查**无链接**且**真实路径仍在授权根内**；删除后复核目录确已消失（删不掉即**拒绝继续**，不在旧目录上叠加）；证据文件写**新名**，同名已存在即拒绝，**不覆盖旧证据** |
| 无占位口令/伪身份/只注释不执行 | 执行器无占位值；失败一律是返回的 `ok:false` 或抛出的具名错误，不存在注释掉的“完成命令” |

**离线验证（未启动真实实例）**：`node --check` 入口与 7 个模块全部通过；`run-02.mjs --mode plan` 退出码 **0**（包核对无偏差，**不启动进程/不开端口/不读凭据/不写文件**）；`tests/three-role-run-02/run-02-runner.test.ts` **22 例通过**（就绪门禁的认证/查询/目标模型/硬截止、路径策略的环境根/链接/越界拒绝、子进程环境隔离、脱敏、批准校验、步骤顺序、以及**就绪失败时仍停掉实例且不启 Core**）。脚本测试只用替身，不调用真实凭据或进程。

### 2.6 复核末段：实际 ConfigEntry 目录的绝对路径与别名规则

**修复**（落在 `instruction-sources.ts`）：目录判定不再只看状态。

- **不可核验**（`undetermined`）⇒ 失败关闭（不写成「没有来源」）。
- **确定不存在**（仅 `ENOENT`/`ENOTDIR`）⇒ 记为「该目录确定不在，因此不含来源」，**依据写明**（文件系统本身的回答），真实缺失与不可判定**不混同**。
- **存在** ⇒ 必须是**绝对路径**、且其**真实路径逐字等于**被点名的路径（别名、联接点、短名、异体大小写一律拒绝）；会话目录同样按真实路径逐字比对，且必须等于批准目录。

**证据**：`instruction-policy.test.ts` → “refuses a session that works in another directory than the approved one”、“refuses a session whose directory is a link to another place”、“reads the instruction file of the runtime of every directory of the configuration”（含确定不存在目录的证据分支）。

---

## 3. 模型选择合同（`MAEF-team-model-selection-amendment.md`）的实现与证据

| 要求 | 实现 | 证据 |
|---|---|---|
| 单一主输入 | 顶层 `provider_id` / `model_id`；`scope` 内为**派生副本**，冲突即拒绝（`derivedSelection`） | `packages/maef-cli/tests/model-selection.test.ts`、`packages/maef-cli/tests/instruction-sources.test.ts`（派生/冲突/非法 id） |
| id 合法性 | `PROVIDER_ID_PATTERN` / `MODEL_ID_PATTERN` | 同上（非法 id 用例） |
| 写入真实 `session.create` 模型 | `packages/maef-orchestrator/src/team.ts`：模型进入**三个**角色的 create 参数 | `packages/maef-orchestrator/tests/team.test.ts`（每个 create 都带模型） |
| 回读三个角色模型并核对 | CLI `verifyTeamModels` 在 `ensureTeam` 之后、任何 run 行/派发/prompt **之前**执行，检查名 `the_models_of_the_roles_are_the_selected_ones` | `packages/maef-cli/tests/model-selection.test.ts`（5 例：一致 / 他模型 / 运行时未命名 / 读不到 / 三个会话全读） |
| 纯合成 id 仍能装配（证明未硬编码） | 第二组纯合成 provider/model id 仍装配出三个 create 参数 | `packages/maef-orchestrator/tests/team.test.ts` 的合成 id 用例；**该用例不声称真实支持** |
| 失败即关闭 | 缺 id、非法 id、scope 冲突、陈旧绑定不一致、模型不可用、实际路线不符 ⇒ 拒绝 | 集成 “refuses a run whose session runs another model” 等 |
| 失败时零副作用 | 失败 ⇒ **零 run 行、零派发、零宿主 prompt**；**已创建的会话与已生成的账本文件**作为**两项独立副作用**如实记录 | `tests/integration/work-loop-cli.test.ts` 的零副作用断言 |

---

## 4. 改动清单（本轮授权切片）

| 文件 | 改动 |
|---|---|
| `packages/maef-adapter-opencode/src/safe-id.ts` | **新建**：`safeId` / `safeIds`（sha256 前 12 位），打破导入环 |
| `packages/maef-adapter-opencode/src/provider-route.ts` | **重写**：已核实路线表、事实投影、红线检查、redacted 诊断 |
| `packages/maef-adapter-opencode/src/instruction-sources.ts` | 重写：逐文档载体判定、`strictlyOff`、路线核对、路径策略（真实路径/别名/确定不存在）、safeId 标签、选择进入载体上下文、`IS-13`/`IS-14` |
| `packages/maef-cli/src/work-loop-commands.ts` | 单一模型输入与冲突拒绝、空外部来源 profile、CLI 出口脱敏、选择进入载体上下文、`verifyTeamModels` |
| `packages/maef-orchestrator/src/team.ts` | 模型写入三个 `session.create` 并逐会话核对 |
| `packages/maef-adapter-opencode/tests/{instruction-policy,provider-route}.test.ts` | 反例与脱敏断言（新增/扩写） |
| `packages/maef-cli/tests/{instruction-sources,model-selection}.test.ts` | 选择派生/冲突/非法 id、空 profile、未知 profile、模型回读 |
| `packages/maef-orchestrator/tests/team.test.ts` | 模型进入每个 create、合成 id 装配 |
| `tests/fixtures/native-service.ts` | 忠实 2.3.0 的 provider 条目 + `providerEntryOverride` / `readBackModel` / `createBodies` |
| `tests/integration/work-loop-cli.test.ts` | create 体带模型、回读检查、会话模型冲突、STARTER/package/modelID 反例与零 run/派发/prompt 断言 |
| `tests/three-role-run-02/run-02-runner.test.ts` | **新建**：执行器的 22 项替身测试 |
| `scripts/three-role-run-02/**` | **新建**：任务专用执行器与 `README.md` |
| `build/three-role-live/run-02/config/work-loop.config.json` | 删除手写 Core 身份；新增 `scope.allowed_instruction_sources: "empty"`；保留单一模型输入 |
| `build/three-role-live/run-02/plan/run-02-execution-plan.md` | **重写**：与执行器一致的可执行命令链、失败即停表、双端口核验、旧目录/旧证据处理、动态项与残余登记 |

---

## 5. 实测读数（代码定稿后运行一次）

| 检查 | 命令 | 退出码 | 备注 |
|---|---|---|---|
| 类型检查 | `pnpm run typecheck` | **0** | `tsc -b tsconfig.build.json --force` |
| 静态检查 | `pnpm run lint` | **0** | `eslint packages tests --max-warnings 0` |
| 全量测试 | `pnpm run test` | **0** | **46 文件 / 797 通过 / 1 跳过 / 0 失败**（本轮新增执行器替身测试 22 例，另扩充 provider 路线与模型选择两组用例；上一轮读数见 `.sop/docs/design.md`） |
| 集成测试 | `pnpm run test:integration` | **0** | **7 文件 / 90 通过 / 0 失败** |
| 包校验 | `python scripts/validate-kit.py` | **0** | 13 schema / 13 正例 / 108 负例 / 17 任务卡 / 17 必需 AC / 依赖无环；`runtime_tests` 与 `sop_L4` 仍 **NOT_RUN**，`human_approvals` 仍 **PENDING** |
| SOP 同步 | `sop.py sync --stage L2` | **0** | 指纹**不在此预填**（写入本行会改变仓库输入指纹）；实测值以 `.sop/sync.json` 与 `.sop/state.json` 的 `last_sync` 为准 |
| SOP 检查 | `sop.py check --stage L2` | **0** | 「L2 检查通过」 |
| SOP 审计 | `sop.py audit --stage L2` | **0** | 「L2 audit 通过」 |
| SOP 门禁 | `sop.py guard --stage L2` | **0** | 「L2 guard 通过」 |
| 安全门禁 | `pnpm run security` | **1（预期保持红）** | 失败项**只有依赖审计**（`picomatch` ReDoS high / `minimatch` DoS moderate，HEAD 既有，本轮**未升级依赖、未改锁文件、未改门禁**）；密钥扫描：**no obvious secret findings** |
| SOP 验证 | `sop.py verify` | **1** | 失败项**只有** `security`；逐项 build **0** / lint **0** / test **0** / **security 1** / integration **0**；`source_unchanged=true`；证据目录见 `.sop/evidence/latest.json`（含每次实测的 `run_id` 与逐门禁日志） |

> `security` 的红项**保持原样**：不改规则、不造绿、不自签例外。
>
> **读数与写入顺序（如实登记）**：上表的 `verify` 读数取自**写入本节之前**的一次实测；本节文字、§2.5 与执行计划里的模块计数更正都落在 `docs/**` 与 `build/**`，会改变仓库输入指纹（`.sop/**` 在 SOP 的指纹排除集内，**不**改变它）。因此**最终工作区**上的对应实测另行运行并登记在 `.sop/docs/design.md` 与 `.sop/docs/risk.md`；复核方可用 `python .sop/runtime/sop.py verify` 复跑核对，**不得**把本表的数字当成「已证明无其它失败」。

---

## 6. 只能在真实运行后确认的项（动态，未验证）

1. 实例 `/api/config` 自报的**配置目录**是否等于 `scope.global_config_dir`；其**每个文档**里被禁载体是否真为空、`warming` 是否严格关闭、`providers` 是否只有已批准的最小投影。
2. 实例 `/api/command` 的实际清单是否只有三个固定候选且 description 逐字一致；`/api/plugin`、`/api/skill` 是否确无额外条目。
3. 三个会话回读的 `location.directory`、`permission`（deny-all）、**模型**是否等于 `minimax-cn-coding-plan-go` / `MiniMax-M2.7-highspeed`。
4. 实例库 `instruction_blob` 的 `core/instructions` 是否指向批准目录之外；日志中是否出现仓库路径的 `watcher subscribe`。
5. deny-all 在工具回合的**真实拦截**（本轮无工具回合 ⇒ `NOT_RUN`）。
6. 套餐实际扣减与真实上游请求次数（`unknown`，不推断）。
7. 执行器的 `execute` 模式在本机上的真实行为（真实实例、真实口令、真实进程回收、真实端口释放）——本轮**只做离线与替身验证**。

---

## 7. 残余风险（如实登记）

| # | 残余 | 说明 |
|---|---|---|
| R-1 | **非 OS 隔离** | 实例以用户身份运行；`deny_all` 只约束**角色工具通道**，不关住进程。 |
| R-2 | **实例自带默认载体可能触发失败关闭** | 若真实实例的配置文档自带非空原生默认，策略会在首条 prompt 前拒绝运行；这是设计后果，处置须逐载体签发修订，**不得**整体放宽。 |
| R-3 | **无法前置取得最终指令快照** | 上下文在组装 prompt 时才生成；首条有效指令无法撤回。 |
| R-4 | **依赖限定风险（门禁已知红）** | `security` 依赖审计失败为 HEAD 既有；本轮未升级依赖、未改锁文件、未改门禁。 |
| R-5 | **`goal` 插件默认启用性未静态闭合** | 保守纳入候选集（不报则无影响；报而缺 marker 则失败关闭）。 |
| R-6 | **真实模型不保证给出合格成果** | 成果只交标题是**测试结果**，按有限预算与证据处理。 |
| R-7 | **本机 Node 的目录删除被环境拦截** | 本机 `fs.rmSync` 对临时目录的递归删除不生效（PowerShell `Remove-Item` 正常）。执行器因此**先删后验**：删除后目录若仍存在即**拒绝继续**，而不是在旧目录上叠加新运行。这是失败关闭，**不是**自动绕过。 |
| R-8 | **执行器只经离线与替身验证** | 真实实例路径（真实口令、真实进程回收、真实端口释放、真实 netstat 解析）未经真实运行验证；首次真实运行须按 §6 逐项读回。 |

---

## 8. 一个合并运行批准请求（**本轮不签、不运行**）

请负责人对下面这一份**合并**请求一次答复（GO / 修改 / 拒绝）。请求内容逐条列明，便于逐条勾选：

| # | 请求项 | 本包的状态 |
|---|---|---|
| 1 | 执行器 `--mode execute` 的运行批准 | 需书面批准记录（`scope=run-02`、`approved_by`、有效期）；执行器无记录即拒绝启动（退出码 3） |
| 2 | 运行范围 | 1 个隔离实例 + 1 个 Core + 3 个顶层 Session；预算 9 次派发；墙钟 15 分钟；单请求 60 秒；批准起 24 小时有效 |
| 3 | 模型与通路 | provider `minimax-cn-coding-plan-go` / model `MiniMax-M2.7-highspeed`；**仅** `MINIMAX_API_KEY_GO` 一条通路；不新增付费 |
| 4 | 原生命令 | `init` / `review` / `goal` **仅作元数据候选**，运行期不调用；角色保持 deny-all |
| 5 | **依赖限定风险例外（接受 `security` 的既有红项）** | 范围＝根锁 `picomatch@4.0.7` / `minimatch@10.2.6` 的既有公告；本轮**未**升级依赖、**未**改锁文件、**未**改门禁；本次运行**无工具演练**，相关模式为固定字面量 |
| 6 | **非 OS 隔离残余（明确接受）** | 实例以用户身份运行；`deny_all` 不构成进程级边界；可访问该用户可读的一切文件 |
| 7 | 无法前置最终指令快照（接受） | 首条有效指令无法撤回；事后只能核对，不能撤回 |
| 8 | 若真实实例自带非空默认载体导致失败关闭 | 另签一份**绑定本次 run-02、逐载体**的策略修订；**不整体放宽** |
| 9 | 证据与旧证据 | 本轮证据写入**新文件**；旧证据一律不覆盖、不删除 |
| 10 | 本轮范围外的禁止项 | 真实凭据/用户会话读取、全局配置与 Desktop 改动、旧账本与 DB 手改、Git 写入、发布部署 —— 本轮**未做**、**不请求** |

> 措辞说明：本包**不**声称「不含安全例外」——第 5 项就是一项**待负责人接受**的有限依赖风险例外；在获得答复前 `human_approvals` 保持 **PENDING**，例外**不自签**。

---

## 9. 交回独立复核

请复核方针对**本轮授权切片的全部改动与受影响路径**逐条复核，重点：

1. §2 的五项 + 路径策略段是否真的闭合（尤其：逐文档 `warming` 判定、实际 ConfigEntry 的红线核对、未知键脱敏、空外部集合无旁路、手写 Core 身份已删）。
2. §3 的模型选择合同是否满足「单一输入 → 三个一致的真实 create 参数 → 逐会话回读核对」，以及失败时的**零 run / 零派发 / 零 prompt** 与两项独立副作用记录是否属实。
3. §5 的实测退出码是否可复现；`security` 是否仍**只**红在依赖审计。
4. §6 的动态项是否被如实留在「未验证」，没有被写成已验证。
5. 执行器（`scripts/three-role-run-02/`）是否存在占位身份、占位口令、注释掉的「完成命令」，或任何可以在无批准时启动实例的路径。

本轮到此**停止**：不运行 run-02，不签发运行批准或安全例外，不做 Git 写入。
