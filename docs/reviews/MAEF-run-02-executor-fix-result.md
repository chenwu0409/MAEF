# run-02 执行器阻塞 E1–E5 修复结果（一次交回独立复核）

2026-11-18，项目 `F:/projects/MAEF`，分支 `b1-dev`，HEAD `6358b93` 加工作区（未提交）。

依据：`docs/reviews/MAEF-run-02-executor-independent-review.md`（本轮唯一驱动文件，第 52–60 行「直接执行的有限修复合同」）。范围：`scripts/three-role-run-02/` 及对应本地合成测试、gateway/CLI 的 `enabled` 必要投影、run-02 配置与计划、事实文档。已通过的模型选择工作与原 PF 修复**未动**。

**本轮没有启动任何原生实例、Session 或模型，没有读取任何真实凭据，没有 Git 写入，没有改底座正文 / `schemas/` / Core 与 Orchestrator 业务 / 安全门禁，没有新增依赖。** 交付物是**离线与替身**验证的修复，不是运行批准，也不是安全例外。

---

## 1. 授权范围与本轮不做的事

| 项 | 状态 |
|---|---|
| E1–E5 的代码修复 | **已做**（见 §2） |
| 每组的忠实反例 + 正常路径 | **已做**（57 例替身测试，见 §3） |
| 一次合成回归 + 一次必要验证 | **已做**（§4） |
| `pnpm run security` | **保持红**（退出码 1，失败项只有依赖审计；门禁脚本未改，例外未签） |
| run-02 的真实运行 | **未运行**（无实例、无 Session、无模型请求、无凭据读取） |
| 运行批准 / 验收 / 风险例外 | **未签**（交付后停在独立复核点） |
| Git 写入 / commit / push / stash / restore / reset / clean | **0** |

**不造通用审批平台**：批准、摘要、范围事实的判定全部落在 `scripts/three-role-run-02/lib/run-02-runner.mjs` 一个模块内，模块数仍为 **7**（`contract` / `env` / `lifecycle` / `readiness` / `redact` / `workspace` / `run-02-runner`），没有新增通用调度或审批系统。

---

## 2. 逐条修复

### 2.1 E1 批准、范围和单次使用未真正约束

**复核记录的问题**：`readApproval` 只检查 `scope`/`approved_by`/未来 `expires_at`，`status=denied` 仍被接受；`validatePackage` 没有固定 9 次 / 900000ms / 60000ms / `deny_all` 的硬边界（主审反例：`budget=99` 且 `deny_all=false` 仍 `ok=true`）；批准未绑定当前材料摘要、实际批准时间或限定风险接受；没有持久化的一次尝试预留，相同批准可再执行。

**修复**：

1. `validatePackage`（`run-02-runner.mjs`）逐项固定：预算 `9`、墙钟 `900000`、请求超时 `60000`、`deny_all=true`、`allowed_instruction_sources="empty"`、外部指令来源为空、provider/model、实例与 Core 端口、`base_url`、`password_env`、原生安装物路径与摘要、`project_dir`/`provider_config_path` 落在授权临时根内、配置**不含**手写的 Core 身份。任一偏差 ⇒ `ok=false` 并逐条列出。
2. `readApproval` 收紧为**只接受一份完整的人类批准**：`scope="run-02"`、`status="approved"`（`denied`/`pending`/缺字段一律拒绝）、非空 `approved_by`、ISO `approved_at`（不得在未来，**年龄 ≤ 24 小时**）、未来的 ISO `expires_at`、`answer_source` 非空且**不在机器来源名单**内（`auto`/`agent`/`self`/`runner`/`machine`/`model`/`script`/`cli`/`opencode`/`none`）、`package_digest` 与本次材料的摘要**相等**、`scope_facts` 与固定范围**深度相等**、`accepted_risks` **恰好**是 `["R-FIX-01","R-FIX-08"]`（多一个、少一个或换成别的名字都拒绝）。
3. `packageDigest(paths)`（sha-256，覆盖 `config/work-loop.config.json` + `fixture/**` + `instance-config/opencode.json` + `tasks/task-input.md` + `plan/run-02-execution-plan.md`）与 `fixedScopeFacts(paths, config)` 由 `--mode plan` 打印，负责人据此写批准；材料一改，摘要即变，**旧批准不通用**。
4. 单次使用：`reserveAttempt` 以 **排他创建**（`openSync(file,"wx")`）写入 `<授权临时根>\attempt-ledger\run-02-attempt.json`，**从不删除**、**不因错误或重启重置**；`attemptReserved` 只读判存在。预留是**本次运行的第一次写入**，发生在任何进程启动之前。
5. 步骤顺序改为 `verify_package → read_approval → check_attempt → check_ports → check_ownership → reserve_attempt → prepare_workspace → …`，即**先核对、后写入**。

**忠实反例（修复前成立、修复后被拒）**：

| 反例 | 修复前 | 修复后 |
|---|---|---|
| 批准 `status="denied"` | 被接受 | 拒绝：`the approval record of the run is not an approval` |
| 批准 `status="pending"` / 无 `status` | 被接受 | 同上拒绝 |
| 包 `budget=99` + `deny_all=false` | `ok=true` | `ok=false`，问题含「does not fix the budget」与「does not deny every action」 |
| 批准绑定旧的材料摘要 | 被接受 | 拒绝：`…was written for other materials of the run` |
| 批准 `approved_at` 在未来 / 早于 24 小时 | 被接受 | 分别拒绝：`lies in the future` / `older than a day` |
| 批准 `expires_at` 已过 | 被接受 | 拒绝：`has expired` |
| 批准 `answer_source="auto"` | 被接受 | 拒绝：`does not carry an answer of a human` |
| 批准 `scope_facts` 与固定范围不同 | 被接受 | 拒绝：`not the fixed scope of this run` |
| 批准 `accepted_risks` 少一个 / 多一个 | 被接受 | 拒绝：`does not accept the risk …` / `accepts a risk that this run does not name` |
| 同一批准执行第二次 | 再次执行（并先删原生库） | 拒绝：`the one attempt of this run was already reserved` |
| 两个执行器同时抢同一次尝试 | 两者都能启动 | **只有一个**预留成功（`reserve_attempt` 排他创建） |

**正常路径**：`accepts a complete approval of a human`；`matches the contract of the run`；`plans the run without starting anything`（打印 `package_digest` 与 `scope_facts`）；`refuses to start a second time with the same approval`；`reserves the one attempt only once when two runs race`。

### 2.2 E2 就绪读取没有硬截止；禁用模型可误认为可用

**复核记录的问题**：`await fetch` 无 `AbortSignal` 与整体超时，正文 `json()` 无限等，默认跟随重定向，迟到 200 在返回前不再检查截止（主审反例：把 `json` 返回时钟推进到截止之后，仍 `ok=true`）；`ModelInfo.enabled` 被就绪门禁与 `gateway.models` 同时丢弃，`active + enabled=false` 仍可通过。

**修复**：

1. `waitForModelReadiness` 用 **一个绝对截止** 覆盖**响应头与正文**：每次尝试用 `AbortController` + `setTimeout(remaining)`，`remaining = deadline - now()`；挂起的请求被 abort；`redirect:"manual"`，3xx 一律拒绝（`isRedirectStatus`）；**收到 200 后在解析正文之前与之后都再查一次截止**，迟到即失败（`the answer of the isolated instance arrived after the deadline of the readiness gate`）。
2. `catalogueHasTarget` 要求 `providerID` 匹配、`id` 匹配、`status === "active"` **且 `enabled === true`**；**缺 `enabled` 字段不视为启用**。
3. 投影到宿主：`NativeModelFacts` 增加 `readonly enabled: boolean`，`NativeTeamGateway.models` 投影 `enabled: record.enabled === true`（**从不猜测**）；`runtimeModelCheck`（`packages/maef-cli/src/work-loop-commands.ts`）在 `enabled !== true` 时失败关闭，明写「a model that the runtime does not enable is not usable」。
4. 替身夹具同步：`tests/fixtures/native-service.ts` 的 `NativeCatalogModel` 增加 `enabled?: boolean`，默认目录项 `enabled: true`；`tests/integration/work-loop-cli.test.ts` 的三处模型条目补上 `enabled`。

**忠实反例（修复前成立、修复后被拒）**：

| 反例 | 修复前 | 修复后 |
|---|---|---|
| 响应头挂起（`fetch` 永不 resolve） | 无限等待 | 拒绝：`…did not offer the approved model before the deadline` |
| 响应体挂起（`json()` 永不 resolve） | 无限等待 | 同上（正文在同一个 abort 信号下） |
| 迟到 200（时钟推进到截止之后才返回） | `ok=true` | 拒绝：`…arrived after the deadline of the readiness gate` |
| 302/307 重定向 | 跟随到别的地址 | 拒绝：`…answered with a redirect; the request was not repeated to another address` |
| 目录项 `enabled=false` + `status=active` | 通过 | 不接受（`catalogueHasTarget` 假） |
| 目录项**缺** `enabled` | 通过 | 不接受（缺字段不等于启用） |
| `status` 非 `active` | 通过 | 不接受 |

**正常路径**：`asks with the deep object query and the Basic credential`（`location[directory]=` + URI 编码 + Basic 头）；`does not accept a model that is not active`；`does not accept a model that the runtime does not enable`；`builds the URL of the fixed client`。

### 2.3 E3 子进程退出控制不符合「只停自己」

**复核记录的问题**：`runChildToCompletion` 在成功 `exit`/`error` 时**没有清除定时器**，后续超时仍 `killImpl(旧PID)`（主审反例：成功 exit 后推进时钟，仍调用 `killImpl(旧PID)`）；`stopChild` 只 `process.kill(pid,0)` 后 `kill(pid)`，**没有比较 `startedAt`**，「PID+启动时间核实」不成立；work-loop 子进程未被 `finally` 托管；启动失败与异步 spawn error 无接收者。

**修复**：

1. **一次结算**：`runChildToCompletion` 用 `settled` 标志 + `cleanup()`，在 `exit`/`error`/超时三条路径上**都**清掉区间定时器与退出等待定时器，并摘掉 `exit`/`error`/`stdout`/`stderr` 监听器。已退出的子进程**不再按 PID 操作**。
2. **身份 = PID + OS 出生时间**：`readProcessBirthTime(pid)` 用 PowerShell CIM 查 `Win32_Process` 的 `CreationDate.ToUniversalTime()`，**绝不用执行器自己的时钟冒充 OS 出生时间**（执行器的 `now()` 只作事实记录）。`verifyProcessIdentity` 比较启动时记录值与当前值：读不到、记录缺失、或值不同 ⇒ **不杀**，返回清理失败原因（`…belongs to another process now; the run does not end it`）。
3. **超时后等真正退出**：超时路径先按身份终止，再等真实退出（`exitWaitMs`），退出未确认即记 `exit_confirmed=false` 与 `timed_out=true`。
4. **work-loop 纳入 `finally`**：`finally` 中依次 `stop_work_loop` / `stop_core` / `stop_instance`，**每个独立 try**，一个清理失败**不跳过**其它自建进程，也不跳过证据保存。
5. **接收者**：`startChild` 挂 `child.on("error", …)` 记录 `spawnError`；`runChildToCompletion` 监听 `error` 并把消息写进证据；实例/Core 的 `spawn` 同步抛错由 `executeRun` 的 `catch` 接住。

**忠实反例（修复前成立、修复后被拒）**：

| 反例 | 修复前 | 修复后 |
|---|---|---|
| 子进程成功 `exit` 后推进时钟越过超时 | 仍 `killImpl(旧PID)` | **不再 kill**（`never ends a process that already exited`：只杀 4100/4101 两个仍活着的子进程，**不含**已退出的 4102） |
| PID 被别的进程复用（OS 出生时间变了） | 按 PID 直接 kill | 拒绝终止，登记 `…belongs to another process now` |
| OS 出生时间读不到 | 仍按 PID kill | 拒绝终止，登记 `…does not end a process whose identity it cannot confirm` |
| work-loop 异步 spawn error | 无接收者（可能拖垮执行器） | 证据里如实记录 `synthetic spawn failure` |
| 一个子进程的清理抛错 | 后续清理被跳过 | 其它两个子进程**仍然**被清理，证据仍写出 |
| work-loop 超出墙钟不退出 | 无托管 | 被终止并等退出，证据 `timed_out=true`、`exit_confirmed=false` |

**正常路径**：`starts the instance before the Core, stops both and verifies the ports`（`start_instance` 在 `start_core` 之前；三项 `stop_*` 与两项 `verify_*_port` 都在）。

### 2.4 E4 文件准备会破坏运行与证据，删除根检查不全

**复核记录的问题**：`prepareWorkspace` 在端口/旧执行状态检查**之前**删除 `project`/`instance-data`；`verifyRemovalTarget` 只检查 root 以下的链，**未检查授权 root 及其祖先**（主审反例：root 本身是 junction 时仍 `accepted=true`）；证据写入是 `exists` 检查后普通 `write`，并发下可覆盖。

**修复**：

1. **不删任何东西**：`prepareWorkspace` 不再删除；若目标目录已存在 ⇒ **拒绝**（「a directory of this run already exists; the run does not delete it and does not run on top of it」），旧证据、旧库、旧指令证据一律**保留**。
2. **根链与祖先链**：`verifyRootChain(root)` 逐级检查从盘符根到授权临时根的**每一个分量**，任何 `lstat` 判定为符号链接/联接点即拒绝；`verifyNoLinkComponents` 对输出目标链做同样检查（`verifyWritableTarget` 用于 `run/`、`evidence/`、`core-data/`）。因此「root 是 junction ⇒ realRoot 与 realTarget 一起跳出预期根仍通过」被关闭。
3. **排他创建**：`writeEvidenceFile` 与 `reserveAttempt` 都用 `openSync(file,"wx")`——检查与创建是**一次操作**，并发下不可能互相覆盖；同名证据文件是**拒绝**，不是理由去替换它。
4. **先核对后写入**：`check_attempt` → `check_ports` → `check_ownership` 全部在 `reserve_attempt`（本次运行的第一次写入）之前；端口被占或旧轮占用 ⇒ **零写入**（连账本都没有）。

**忠实反例（修复前成立、修复后被拒）**：

| 反例 | 修复前 | 修复后 |
|---|---|---|
| 端口被占 | 先删库再发现端口被占 | `refused`，**零写入**（账本不存在、证据目录不存在、无进程启动） |
| 上一轮的 `run/` 非空 | 叠加/先删 | `refused`：`…of an earlier round is not empty; the run does not delete it`，旧文件内容逐字保留 |
| 授权根是联接点 | `accepted=true` | `verifyRootChain` 拒绝（`passes through the link …`） |
| 根下的目标是联接点 | 通过 | `verifyRemovalTarget` 拒绝 |
| 输出目标（`evidence/` 等）是联接点 | 未检查 | `verifyWritableTarget` 拒绝 |
| 已存在的同名证据文件 | 覆盖 | 拒绝（`never overwritten`），旧文件内容不变 |
| 旧证据 + 新一轮运行 | — | 旧证据**保留**，新证据写成**新文件名** |
| 尝试账本已存在 | 无此机制 | `already reserved`，**不重置** |

**正常路径**：`copies the fixture into a fresh workspace`；`permits a directory inside the approved root`；`never overwrites an evidence file`；`reserves the one attempt of the run only once`；`keeps the evidence of an earlier round and writes a new file`。

**保留的残余**：路径**先核对后写入**之间的竞态（TOCTOU）**未消除**——这是复核合同明确要求保留的事实，本轮只把可核对的部分（根链、祖先链、输出目标链）全部核对。

### 2.5 E5 环境传递和拒绝回显有确定错误

**复核记录的问题**：实例收到了 GO key，但 Core/work-loop 用 `coreEnv`，`buildRunEnv` 剔除了该 key、覆盖项又未加入 ⇒ CLI 的 `providerConfigCheck` 要求 `MINIMAX_API_KEY_GO` 有值，**work-loop 会确定性拒绝**；`leaks` 命中时 `executeRun` 拒绝写文件却**返回未脱敏的 steps/evidence**，`run-02.mjs` 仍把它们 JSON 打印出来——**该拒绝分支会泄漏它声称阻止的内容**；`started_at` 在结束时才取值。

**修复**：

1. `coreEnv`（Core **和** work-loop 子进程共用）显式带上 `[APPROVED_CREDENTIAL_ENV]: credential`，同时仍带 `MAEF_OPENCODE_URL` / `MAEF_OPENCODE_PASSWORD` / `OPENCODE_PASSWORD`；`auditRunEnv(coreEnv, CHILD_ALLOWED_SECRET_KEYS)` 审计通过才启动。其它通路（`MINIMAX_API_KEY`、`MINIMAX_API_KEY_STARTER`、`OPENCODE_API_KEY`）**不出现**在子进程环境里——这就是「把 API 配置来源检查接到真实过程」：work-loop 进程里 `providerConfigCheck` 读到的就是已批准的那一个变量。
2. **统一脱敏**：新增 `redactDeep(value, secrets)`，对**任意深度**的字符串**和键名**做替换；`executeRun` 的**每一个出口**（成功、步骤失败、异常、拒绝）都经过 `redactDeep`。
3. **泄漏即拒绝且不回显**：`leaks()` 被改成**比 `redact()` 更严**（大小写不敏感），因此一个以其它形状到达输出的密钥也会被命中。命中时：**不写文件**、**不返回 evidence**、只返回一句不含密钥的拒绝理由与（若安全）脱敏后的步骤；`run-02.mjs` 只打印**已脱敏**的载荷。
4. **真实起止时间**：`started_at` 在运行开始时取值，`ended_at` 在收尾后取值。

**忠实反例（修复前成立、修复后被拒）**：

| 反例 | 修复前 | 修复后 |
|---|---|---|
| work-loop 子进程环境 | 无 `MINIMAX_API_KEY_GO` ⇒ CLI 确定性拒绝 | 含已批准的 GO key，且不含 `MINIMAX_API_KEY`/`MINIMAX_API_KEY_STARTER`/`OPENCODE_API_KEY` |
| 密钥以**另一种大小写**进入 stdout | 逃过替换，写进证据 | `leaks` 命中 ⇒ `refused`、`evidence=null`、`file=null`，返回体中**不含**该密钥（大小写不敏感断言） |
| work-loop stdout 含密钥（正常大小写） | 写入证据 | 被替换为 `[REDACTED]` |
| `started_at` | 结束时才取 | 运行开始时取，与 `ended_at` 不同 |

**正常路径**：`gives the work loop the approved credential and no other route`；`removes the secret of the output of the work loop from the evidence`；`reports a secret that survived the replacement in another shape`；`removes a secret at every depth of a payload`。

**另加的收紧**：拒绝信息**不回显**批准记录里读到的取值（`status` 的值、未被接受的风险名）——记录是不可信文本，拒绝理由只说「不是批准」「接受了本次运行未命名的风险」。

---

## 3. 改动清单（本轮授权切片）

| 文件 | 改动 |
|---|---|
| `scripts/three-role-run-02/lib/contract.mjs` | 新增 `RUN_BUDGET=9` / `RUN_WALL_CLOCK_MS=900000` / `RUN_REQUEST_TIMEOUT_MS=60000` / `APPROVAL_MAX_AGE_MS=24h` / `REQUIRED_ACCEPTED_RISKS=["R-FIX-01","R-FIX-08"]` / `MACHINE_ANSWER_SOURCES` / `ATTEMPT_LEDGER_NAME="run-02-attempt.json"` |
| `scripts/three-role-run-02/lib/workspace.mjs` | 不再删除；`verifyRootChain` / `verifyNoLinkComponents` / `verifyWritableTarget`；`writeEvidenceFile` 与 `reserveAttempt` 排他创建（`wx`）；`attemptReserved` |
| `scripts/three-role-run-02/lib/lifecycle.mjs` | `readProcessBirthTime`（OS 出生时间）、`verifyProcessIdentity`、`terminateChild`（先核身份再杀）、`stopChild`（等真实退出）、`startChild` 挂 `error` 接收者 |
| `scripts/three-role-run-02/lib/readiness.mjs` | 绝对截止覆盖响应头与正文、`AbortController`、`redirect:"manual"`、3xx 拒绝、迟到即失败、`enabled===true` 必需 |
| `scripts/three-role-run-02/lib/redact.mjs` | 新增 `redactDeep`；`leaks` 改为**比 `redact` 更严**（大小写不敏感） |
| `scripts/three-role-run-02/lib/run-02-runner.mjs` | `packageDigest` / `fixedScopeFacts` / `deepEqual` / 严格 `readApproval`；`validatePackage` 固定边界；新步骤顺序；`runChildToCompletion` 一次结算；`checkOwnership`；`coreEnv` 带 GO key；全部出口脱敏；真实 `started_at`/`ended_at` |
| `scripts/three-role-run-02/run-02.mjs` | 只打印**已脱敏**的载荷 |
| `scripts/three-role-run-02/README.md` | 批准记录的新形状、一次尝试账本、新的步骤顺序、验证与限制 |
| `packages/maef-adapter-opencode/src/team-gateway.ts` | `NativeModelFacts.enabled` + `NativeModelRecord.enabled`；`enabled: record.enabled === true` |
| `packages/maef-cli/src/work-loop-commands.ts` | `runtimeModelCheck` 在 `enabled !== true` 时失败关闭 |
| `tests/fixtures/native-service.ts` | `NativeCatalogModel.enabled`；默认目录项 `enabled: true` |
| `tests/integration/work-loop-cli.test.ts` | 三处模型条目补 `enabled` |
| `tests/three-role-run-02/run-02-runner.test.ts` | **重写为 57 例**替身测试（覆盖 E1–E5 的全部反例与正常路径） |
| `build/three-role-live/run-02/plan/run-02-execution-plan.md` | 批准记录形状、步骤表、检查项 A14/A15、残余 R-8/R-9/R-10、验证读数 |
| `docs/reviews/MAEF-run-02-executor-fix-result.md` | 本文件 |

**未改**：底座 `policies/coding-team.json`、`schemas/`、Core 与 Orchestrator 业务、GUI、`scripts/security-gate.mjs`、`package.json`/`pnpm-lock.yaml`（无新增依赖）、`build/three-role-live/run-02/config/work-loop.config.json`（预算 9 / 墙钟 900000 / 请求 60000 / `deny_all` 本来就是固定值）、`.sop/docs/design.md` 与 `.sop/reviews/design.md`（本轮**未**编辑设计正文；`.sop/state.json` 由 `sop.py sync` 按当前内容写入摘要，见 §4.1）。

**治理记录的写入**（各一次，不重复）：`.sop/tasks.json`（B1-S1-L 的 checklist 第 18 项 `completed`、`status_note` 与 `next_action` 前置、`implementation`/`implementation_scope.allowed`/`evidence` 增列本交付物）、`.sop/docs/risk.md`（新一节：R-FIX-09/10/11 与收紧后的 R-FIX-01/08）、`docs/PROJECT_STATUS.md`（新一节）。三份文件保持 CRLF、JSON 有效、无 U+FFFD。

---

## 4. 实测读数（代码与文档定稿后运行一次）

工作目录 `F:\projects\MAEF`。命令与**真实**退出码：

| 命令 | 退出码 | 说明 |
|---|---|---|
| `node scripts/three-role-run-02/run-02.mjs --mode plan` | **0** | 打印 `package_digest` 与 `scope_facts`；不启动进程、不开端口、不读凭据、不写文件 |
| `npx vitest run tests/three-role-run-02/run-02-runner.test.ts` | **0** | **57 例通过**（E1–E5 的反例与正常路径） |
| `npx vitest run` | **0** | **46 文件 / 832 通过 / 1 跳过 / 0 失败** |
| `npx tsc -b tsconfig.build.json --force` | **0** | 类型检查 |
| `npx eslint packages tests --max-warnings 0` | **0** | 包与测试的 lint |
| `npx eslint scripts/three-role-run-02` | **0** | 执行器的 lint |
| `python scripts/validate-kit.py` | 见下方 §4.1 | 包校验 |
| `pnpm run security` | **1** | **保持红**：失败项**只有依赖审计**（`picomatch` ReDoS high / `minimatch` DoS moderate，HEAD 既有）；密钥扫描无发现；门禁脚本未改，例外**未签** |
| `python .sop/runtime/sop.py sync --stage L2` / `check --stage L2` / `audit --stage L2` / `guard --stage L2` | 见下方 §4.1 | 固定 SOP 门禁 |
| `python .sop/runtime/sop.py verify` | **1** | 失败项**只有** `security` 的依赖审计；`build`/`lint`/`test`/`integration` 均 0 |

### 4.1 治理读数与指纹说明

以下是本轮**实际运行**的门禁读数（工作目录 `F:\projects\MAEF`）：

| 命令 | 退出码 | 读数 |
|---|---|---|
| `python scripts/validate-kit.py` | **0** | `schemas_meta_valid=13`、`positive_fixtures=13`、`negative_mutations_rejected=108`、`task_cards=17`、`required_acs=17`、`dependencies=acyclic`、`runtime_tests=NOT_RUN`、`sop_L4=NOT_RUN`、`human_approvals=PENDING` |
| `python .sop/runtime/sop.py sync --stage L2` | **0** | 「状态同步完成: L2 / `0df5716508866d8eb7405f8947937dff87c2e4de97b37d07e3904f14c7558c78`」 |
| `python .sop/runtime/sop.py check --stage L2` | **0** | 「L2 检查通过」 |
| `python .sop/runtime/sop.py audit --stage L2` | **0** | 「L2 audit 通过」 |
| `python .sop/runtime/sop.py guard --stage L2` | **0** | 「L2 guard 通过」 |
| `pnpm run security` | **1** | 「dependency audit: blocked」＋「security gate: no obvious secret findings」；失败项**只有依赖审计**（HEAD 既有的 `picomatch` ReDoS high / `minimatch` DoS moderate），门禁脚本未改、例外**未签** |
| `python .sop/runtime/sop.py verify` | **1** | `run_id=20261118T061728-e5fa1b9f`、`source_sha256=892453c64eed1648f6e1614f32e44a120800e7483098c85a430d1f4805ae5530`、`source_unchanged=true`；`build=0`、`lint=0`、`test=0`、`security=1`、`integration=0` —— 失败项**只有** `security` 的依赖审计 |

**关于 `sop.py sync` 的副作用（如实登记）**：本轮运行的 `sync --stage L2` 把 `.sop/state.json` 里的 `last_sync.fingerprint` 更新为 `0df5716508866d8eb7405f8947937dff87c2e4de97b37d07e3904f14c7558c78`，并把其中对 `.sop/docs/design.md`（`sha256=a4e12f05dc1e5851dbaab096323337d5004b756e3495864aa538a89199d61b87`）与 `.sop/reviews/design.md`（`scope_sha256=a88e6c6654cec8bd642bf6c561ddb0e99679071bd5e3db820fb41219789a158c`）的摘要**重绑到这两个文件的当前内容**。这两个设计文件**不是本轮改的**（其工作区改动早于本轮），本轮**未**编辑设计正文；重绑是 `sync` 命令按当前内容写入的既定行为，随后的 `check`/`audit`/`guard` 均以退出码 `0` 通过。

**关于 `verify` 的两次调用**：本轮先后跑了两次 `verify`。第一次（`run_id=20261118T061609-f79a816c`，`source_sha256=a8042c28194afbf2126d8deffdf1b6fa26ec0498e4e8a96fe35f537ab90ef51b`）退出码同样是 `1`、`source_unchanged=**false**`，即「自动检查失败或输入在执行时变化」；第二次（表中那一行）`source_unchanged=true`。**本文件采用第二次的读数**，因为它是在本轮全部文件改动完成之后、在没有并发改动的情况下取得的。第一次为何报「输入在执行时变化」**未确认**（门禁的指纹覆盖仓库内除 `.git`/`.sop`/`dist`/`build`/`node_modules` 外的全部文件；运行期间可能被集成测试产生的文件改动）。这是**如实登记**，不是已解释的现象。

> **口径**：`verify` 的指纹覆盖 `docs/**`；本文件本身在写完之后才补录读数，因此「最终一次 `verify`」的 `source_sha256` 与补录后仓库状态的指纹**必然不同**。这不影响失败项的构成（`security` 依赖审计），但**不能**把这里的 `source_sha256` 说成「补录后状态的指纹」。

---

## 5. 只能在真实运行后确认的项（动态，未验证）

1. 真实 OpenCode 2.3.0 的 `/api/model` 响应里 `enabled` 字段的**真实取值**与缺失情况；本轮只用替身证明「缺字段不当作启用」。
2. 真实实例的目录项里目标模型是否同时满足 `status=active` **且** `enabled=true`。
3. 真实实例是否会把重定向指向别处（本轮只证明「不跟随」，未证明真实实例会重定向）。
4. 真实进程的 OS 出生时间读取（PowerShell CIM）在真实实例进程上的耗时与可靠性；读不到时本轮的设计是**不杀并登记失败**。
5. 真实 `netstat` 输出里 `28894` 的监听进程解析。
6. 真实 work-loop 进程内 `providerConfigCheck` 读到 `MINIMAX_API_KEY_GO` 后的**完整**通过情况（其余 12 项范围检查本轮未动）。
7. 真实凭据读取是否成功、真实模型请求、真实成果合格与否、套餐实际扣减。
8. 第一次真实运行中 `<授权临时根>\attempt-ledger\run-02-attempt.json` 被创建后，**第二次**运行确实被拒绝（真实文件系统上的排他创建）。

以上全部 **NOT_RUN / unknown**。

---

## 6. 残余风险（如实登记，不写成已解决）

| # | 残余 | 说明 |
|---|---|---|
| R-FIX-01 | **非 OS 隔离** | 隔离实例以用户身份运行；`deny_all` 只约束**角色工具通道**，不关住进程，可访问该用户可读的一切文件。**负责人必须在批准记录里明确接受它。** |
| R-FIX-08 | **执行器只经离线与替身验证** | 真实实例路径（真实口令、真实进程回收、真实端口释放、真实 `netstat` 解析）未经真实运行验证；首次真实运行须逐项读回。**负责人必须在批准记录里明确接受它。** |
| R-FIX-09 | **TOCTOU 残余保留** | 路径策略先核对、后写入，核对与写入之间仍有窗口。本轮只把可核对的部分全部核对，**未**消除该窗口（复核合同要求保留）。 |
| R-FIX-10 | **身份不可确认 ⇒ 不杀** | OS 出生时间读不到时执行器**不终止**该进程并登记清理失败（失败关闭）。代价：一次异常收尾会留下进程，需人工处置。 |
| R-FIX-11 | **批准与材料绑定 ⇒ 材料一改即需重新批准** | 任何对配置/fixture/实例配置/任务正文/计划的改动都会改变 `package_digest`，旧批准随即失效。这是刻意的（负责人批准的是一份具体材料），代价是准备阶段的每次改动都要重签。 |
| R-FIX-04 | **依赖限定风险（门禁已知红）** | `pnpm run security` = 1，失败项**只有依赖审计**（`picomatch` ReDoS high / `minimatch` DoS moderate，HEAD 既有）。本轮**未**新增依赖、未升级依赖、未改锁文件、未改门禁规则，**未自签例外**。 |
| R-FIX-02 | **实例自带默认载体可能触发失败关闭** | 沿用前轮结论，未变。 |
| R-FIX-03 | **无法前置取得最终指令快照** | 沿用前轮结论，未变。 |
| R-FIX-06 | **真实模型不保证给出合格成果** | 沿用前轮结论，未变。 |

> **`R-FIX-01` 与 `R-FIX-08` 是执行者在允许范围内替负责人拟定的常量**：它们是两条**必须由负责人书面接受**的风险，`REQUIRED_ACCEPTED_RISKS` 只**核对**记录里有没有这两条，**不代签**、不生成批准。负责人若不接受，执行器只能拒绝启动。

---

## 7. 交回独立复核

复核对象：本轮授权切片的**全部**改动与受影响路径（§3 表格），重点：

1. E1–E5 五组是否真的闭合，反例是否**忠实**（不是回固定成功）。
2. 是否存在**任何**能在无批准 / 批准不完整 / 材料不符时启动实例或进程的路径。
3. 是否存在**任何**会覆盖旧证据、删除旧目录、或删除不属于本次运行的进程的路径。
4. 全部出口（成功 / 失败 / 异常 / 拒绝）是否都脱敏；泄漏拒绝分支是否**真的**不返回载荷。
5. 步骤顺序与 §4 的读数是否属实；本文件有没有把未运行的写成已验证。

**本轮到此为止**：不运行 run-02、不签发运行批准或验收、不签安全例外、不做 Git 写入。复核通过后，由负责人对**一次** run-02 真实运行批准作出答复。
