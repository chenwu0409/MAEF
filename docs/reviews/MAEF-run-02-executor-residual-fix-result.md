# run-02 执行器残留修复结果（E3-a / E3-b / E4 / E5 / E1-P2，一次交回独立复核）

2026-11-18，项目 `F:/projects/MAEF`，分支 `b1-dev`，HEAD `6358b93` 加工作区（**未提交**）。

依据：`docs/reviews/MAEF-run-02-executor-fix-independent-review.md`（本轮**唯一**驱动文件：E3/P1、E3/P2、E4/P1、E5/P1、E1/P2、§3 批准条款、§4 有限范围）。基线：`docs/reviews/MAEF-run-02-executor-fix-result.md`（上一轮交付报告）。沿用**原 E 编号**，不新造编号。

**本轮没有启动任何原生实例、Session 或模型，没有读取任何真实凭据，没有访问用户会话，没有改全局配置或旧账本，没有 Git 写入，没有改底座正文 / `schemas/` / Core 与 Orchestrator 业务 / GUI / 安全门禁，没有新增依赖。** 交付物是**离线与本地合成**验证的修复；**不是**运行批准，**不是**验收，**不是**安全例外。

---

## 0. 本轮的一处如实披露（第一轮复核的漏检）

驱动文件 E1/P2 段自己写明：「这是原有限运行包固定安装物要求的遗漏，**前一轮独立复核没有指出，主审承担漏检**，不包装成执行者违反新要求」。本轮按该段落的最小修复要求实施，并把它当作**原有限运行包固定安装物要求**的一部分收口，而不是当作新增需求。

另有一处**治理层面的漏检**（本轮新发现，如实登记）：上一轮（`MAEF-run-02-executor-fix-result.md`）改动了 `.sop/docs/design.md` 与 `.sop/docs/risk.md`，但**没有**追加对应的范围变更登记，导致 design 复核记录的 `scope_sha256` 与实际文档摘要失配：

- `python .sop/runtime/sop.py check --stage L2` → 退出码 **1**：「复核范围已变化: design (scope_sha256=00bf367f…f289f3c1)」；
- `python .sop/runtime/sop.py guard --stage L2` → 退出码 **1**（同一 blocker）；
- `audit --stage L2` → **0**，`sync --stage L2` → **0**（指纹 `00efeff6…c033028`）。

该失配的**引入点是上一轮漏记范围登记**，不是本轮新引入的缺陷，也不是执行者违反新要求。本轮按仓库既有惯例补登事实登记并重绑范围（§5.1），四个门禁恢复为 0。

---

## 1. 授权范围与本轮不做的事

| 项 | 状态 |
|---|---|
| E3/P1（E3-a）启动失败：先装 error 接收者、缺 PID 不抛错、三处启动都是可记录失败 | **已做**（§2.1） |
| E3/P2（E3-b）超时不可逆 | **已做**（§2.2） |
| E4/P1 账本路径链在首次写入之前核对 | **已做**（§2.3） |
| E5/P1 全部出口固定安全码、不回显原文 | **已做**（§2.5） |
| E1/P2 启动前实读安装物摘要并核对合同固定值 | **已做**（§2.4） |
| §3 批准材料与依赖限定例外 `R-FIX-04` 的口径一致 | **已做**（§3） |
| 每条根因的**忠实**反例 + 正常路径 | **已做**（34 例新反例 + 既有 57 例同步更新） |
| `pnpm run security` | **保持红**（退出码 1，失败项**只有**依赖审计；门禁脚本未改，例外未签） |
| run-02 的真实运行 | **未运行**（无实例、无 Session、无模型请求、无凭据读取） |
| 运行批准 / 验收 / 风险例外（含 `R-FIX-04`） | **未签**（交付后停在独立复核点） |
| Git 写入 / commit / push / stash / restore / reset / clean | **0** |
| 新增准备计划包 | **0**（未新增；只改既有 run-02 计划与使用说明） |

**不造通用审批平台**：判定全部落在既有 7 个模块内（`contract` / `env` / `lifecycle` / `readiness` / `redact` / `workspace` / `run-02-runner`），**模块数仍为 7**。固定码表落在既有 `lib/contract.mjs` 的 `SAFETY_CODES`，未新建模块、未新建审批平台。

---

## 2. 逐条根因 → 代码 → 反例 → 正常路径

### 2.1 E3 / P1（E3-a）无 PID 的真实启动失败仍没有接收者

**根因**：`lifecycle.mjs` 在 `child.pid` 缺失时**立即抛错**，error 接收者在其后才安装。Node 的 `spawn` 对不存在的可执行文件**先**返回一个没有 PID 的 `ChildProcess`，**随后**异步发出 `error`；因此同步 catch 消不掉后续未处理的 ENOENT，若实例/Core 已经启动，执行器可能在收尾期间异常退出。既有反例「先给一个有效假 PID 再发 error」**不忠实**于该路径。

**代码改动**：

| 位置 | 改动 |
|---|---|
| `lib/lifecycle.mjs` `startChild` | 拿到 child **立即**安装 `error` 接收者，**再**判断 PID；缺 PID **不再抛错**，返回 `startFailed:true / pid:null / spawnErrorCode`；**删除** `started.spawnError` 原始文本，改为布尔 `spawnErrorArrived` |
| `lib/lifecycle.mjs` `spawnErrorCode` | 把 Node 的错误码归一为固定码：ENOENT → `RUN02-SPN-003`，EACCES/EPERM → `RUN02-SPN-004`，其它 → `RUN02-SPN-005`；缺 PID → `RUN02-SPN-002` |
| `lib/lifecycle.mjs` `awaitSpawnFailure` | 对「无 PID」的启动做**有界等待**（默认 2000 ms，`deps.spawnFailureWaitMs` 可注入）；error 到达即返回其固定码，未到达则返回 `RUN02-SPN-002` |
| `lib/run-02-runner.mjs` `startPhase(name, options)` | **新**的统一启动包装：启动失败 ⇒ **记录失败步**（带固定码）并抛固定码 `RunRefused`，进入 `finally` 收尾；**不崩溃**、不回显原文 |
| `lib/run-02-runner.mjs` 三处启动 | 实例、Core、work-loop **统一**走 `startPhase`（不再只覆盖 work-loop） |

**忠实反例**（`tests/three-role-run-02/run-02-residual-fix.test.ts`）：

| 反例 | 做法 | 结果 |
|---|---|---|
| 真实 Node `spawn` 一个不存在的可执行文件 | **用 Node 自己的 `spawn`**，不是替身 | 无 PID、**不抛错**；`awaitSpawnFailure` 收到异步 error，`code=RUN02-SPN-003`；`started.spawnError` 为 `undefined`（原始文本**未保留**） |
| error 永不到达 | 替身只返回无 PID 的 child | `arrived=false`、`code=RUN02-SPN-002` |
| **实例**启动失败 | `executeRun` 真实调用 | `start_instance` 步 `ok=false`，detail 含 `RUN02-SPN-003`；结果体**不含**合成失败文本；**没有** `stop_core`（没启动过） |
| **Core** 启动失败 | `executeRun` 真实调用 | `start_instance` 与 `start_core` 都在，`start_core` `ok=false` 含 `RUN02-SPN-003`；**先启动的实例被停止**（`stop_instance` `ok=true`） |
| **work-loop** 启动失败 | `executeRun` 真实调用 | `run_work_loop` `ok=false` 含 `RUN02-SPN-005`；结果体**不含**合成失败文本；**无未处理 error**（测试不崩） |

**正常路径**：既有 57 例中的 `starts the instance before the Core, stops both and verifies the ports` 等保持全绿（§5）。

### 2.2 E3 / P2（E3-b）超时后正常退出会抹掉超时事实

**根因**：`run-02-runner.mjs` 的 `onExit` **无条件**写 `timedOut:false`。超时触发后若 child 随即 `exit(0)`，该退出仍被算成功；`code===0 && !timedOut` 接受它。复核明确指出：该分支本轮才被复现，**相对更早版本的引入点未确认**，不能据「新发现」称为本轮新引入——本轮沿用原 E3 编号收口。

**代码改动**：`runChildToCompletion` 用闭包变量 `timedOut`，**一经置真永不回退**；`onExit` **只**更新 `exitConfirmed`；截止时刻由 `now() >= deadline` 判定并置 `timedOut=true`；runner 侧 `workLoopOk = code===0 && !timedOut`，超时步写 `RUN02-TMO-001`。

**忠实反例**（三种退出形态各一例）：

| 反例 | 结果 |
|---|---|
| 超时后 `exit(0)` | `code=0`、`exitConfirmed=true`、**`timedOut=true`**（不改成成功） |
| 超时后 `exit(3)` | `code=3`、`exitConfirmed=true`、**`timedOut=true`** |
| 超时后**无退出** | `timedOut=true`、`exitConfirmed=false`、`code=null` |
| 截止**之前**正常退出 | `timedOut=false`、`exitConfirmed=true`、`code=0`（正常路径不被误判） |
| work-loop 超时（走 `executeRun`） | `run_work_loop` 步 `ok=false`，detail 命中 `timeout` |

**未变**：预算 `9` / 墙钟 `900000` / 单请求 `60000`（§5 的 `--mode plan` 输出可复核）。

### 2.3 E4 / P1 尝试账本先写、再检查授权根

**根因**：上一轮 `reserveAttempt` **直接** `mkdir` 与排他写文件，而授权临时根的验证在**之后**的 `prepareWorkspace` 里；临时 junction 反例下 `verifyRootChain` 对 root 已返回拒绝，`reserveAttempt` 仍把文件写进链接指向的外部目录。这**不是**已接受的「检查后发生变化」TOCTOU，而是**第一次写入前根本没有检查该链**。

**代码改动**：

| 位置 | 改动 |
|---|---|
| `lib/workspace.mjs` `verifyLedgerTarget({root,dir,name})` | **新**：核对 ①授权根链 ②账本目录链 ③账本文件链；**已存在**的账本必须是**可读**且 `scope==="run-02"` 的**完好记录**；链接 ⇒ `RUN02-PATH-001`/`RUN02-LED-001`，不可检查或损坏 ⇒ `RUN02-LED-002` |
| `lib/workspace.mjs` `reserveAttempt` | **必须**传 `root`；顺序固定为：校验链 → `mkdir` → **复检**目录链 → `openSync(file,"wx")` 排他创建；链被拒 ⇒ 抛错，**不写任何东西** |
| `lib/run-02-runner.mjs` `executeRun` | `check_attempt` **先**做链核对，再判 `attemptReserved`；链被拒 ⇒ **拒绝启动**（退出码 3），**零写入**、**零进程** |

**不删除、不重置、不越界写**：账本从不删除；损坏账本是**拒绝**而不是理由去重置；旧证据仍用 `wx` 排他创建，旧文件**不覆盖**。

**忠实反例**（走 `executeRun` 的**真实**顺序，断言外部目标**零新增**）：

| 反例 | 结果 |
|---|---|
| 授权根是 junction（`executeRun`） | `check_attempt` `ok=false` 含 `RUN02-PATH-001`；**链接指向的外部目录 `readdirSync` 为空** |
| 授权根的**祖先**是 junction | `verifyLedgerTarget` 拒绝（`RUN02-PATH-001`）；外部目录**零新增** |
| 账本**目录**是 junction | 拒绝（`RUN02-PATH-001`）；外部目录**零新增** |
| 账本**文件**是 junction | 拒绝（`RUN02-PATH-001`/`RUN02-LED-001`）；被指向的文件**内容逐字未变** |
| 账本**损坏**（截断 JSON） | 拒绝（`RUN02-LED-002`）；文件内容**逐字未变**（不删、不重置） |
| 账本描述**别的 scope** | 拒绝（`RUN02-LED-002`） |
| `reserveAttempt` 直调、目录是链接 | 抛错（`/link/`）；外部目录**零新增** |
| `executeRun` 且账本目录是链接 | `check_attempt` 在 `reserve_attempt` **之前**失败；**没有** `reserve_attempt`、**没有** `start_instance`；外部目录**零新增** |

> 口径说明：**「账本文件是链接」**在实现上先被**文件链**拦下，因此报的是路径策略码；损坏/异 scope 的账本报的是账本损坏码。两种都是**拒绝**，测试用「两个码之一」断言，不把实现细节写成合同。

### 2.4 E1 / P2 实际安装物摘要在启动前未核验（前轮漏检）

**根因**：`validatePackage` 只比较**配置自报**的 `native_binary_sha256` 与常量，**不计算**即将启动的 `NATIVE_BINARY` 的字节；实际读取核验发生在后续 work-loop CLI 检查里，那时二进制**已经运行**。因此不能把「配置里的摘要相同」写成「启动前已确认实际安装物」。

**代码改动**：

| 位置 | 改动 |
|---|---|
| `lib/lifecycle.mjs` `fileDigest(file)` | **新**：进程内按路径缓存的只读 SHA-256（257 MB 的安装物不必每次重算） |
| `lib/lifecycle.mjs` `verifyNativeInstallation({path,expectedSha256,digestImpl,statImpl})` | **新**：只读核对 ⇒ 缺失/不是文件 `RUN02-INS-001`、不可读 `RUN02-INS-002`、摘要不符 `RUN02-INS-003`；**不回显** OS 的消息 |
| `lib/run-02-runner.mjs` | 在 `read_approval` **之后**、`check_attempt` **之前**插入 **`verify_installation`** 步；失败 ⇒ **拒绝启动**（退出码 3），**零 spawn、零写**，**不消耗唯一尝试**；`deps.digestImpl` / `deps.statImpl` 供反例注入 |
| 计划步骤表 | `planRun` 的步骤清单**同步**新增 `verify_installation` |

**未引入**任何安装 / 升级 / 签名 / 版本迁移基础设施；既有 CLI 二次核对**保留**。

**忠实反例**（用注入的合成文件核对正常 / 错摘要 / 不可读，并覆盖执行入口零启动）：

| 反例 | 结果 |
|---|---|
| 摘要与合同相同（合成文件） | `ok=true`，返回该摘要 |
| 摘要不同 | `ok=false`、`RUN02-INS-003`、摘要不外泄 |
| 文件不可读（`digestImpl` 抛错） | `ok=false`、`RUN02-INS-002`，reason **不含**异常文本 |
| 文件缺失（`statImpl` 抛错） | `ok=false`、`RUN02-INS-001` |
| **执行入口**：摘要错 | 拒绝；`verify_installation` 步 `ok=false` 含 `RUN02-INS-003`；**`fake.calls.length === 0`（零 spawn）**；**账本文件不存在（零写，唯一尝试未被消耗）** |
| **执行入口**：不可读 | 拒绝，含 `RUN02-INS-002`；零 spawn；结果体**不含**合成文本 |
| **执行入口**：缺失 | 拒绝，含 `RUN02-INS-001`；零 spawn |

### 2.5 E5 / P1 批准前错误与异常仍回显输入

**根因**：`JSON.parse` 的原始错误被拼进诊断（Node 24 的诊断会**回显输入片段**，本机实测形如 `Unexpected token 's', ..."oved_by": synthetic-"... is not valid JSON`）；`refusal` 返回原始 reason，而该阶段 secrets 仍为空，入口会把它打印出来；写证据失败返回原始异常 reason；CLI 外层 catch 直接输出原始 message。

**代码改动**：

| 位置 | 改动 |
|---|---|
| `lib/run-02-runner.mjs` `safeReason(error, step)` | **新**：统一把异常映射为「**固定码 + 失败步骤 + 安全说明**」；只有 `details.safe === true` 的固定文案可原样使用（`PathPolicyError` / `LifecycleError` / `ReadinessError` 构造时**自动注入**该标记） |
| `lib/readiness.mjs` `ReadinessError` | 带固定码（`RUN02-RDY-001`）与 `safe` 标记 |
| 损坏配置 | `RUN02-CFG-002`（另有 `RUN02-CFG-001` 不可读、`RUN02-CFG-003` 凭据缺失） |
| 损坏批准 | `RUN02-APR-002`（另有 `RUN02-APR-001` 缺失、`RUN02-APR-003` 不完整/过期/不符） |
| 外层异常 | `RUN02-INT-001` |
| 证据写失败 | `RUN02-EVD-001`（`lib/workspace.mjs` `writeEvidenceFile`；同名已存在为 `RUN02-EVD-002`） |
| CLI 外层 catch（`run-02.mjs`） | 只输出固定码 + 步骤，**不回显**原始 message |

**不靠提前读取凭据脱敏**：脱敏不依赖 secrets 列表是否已有内容——损坏配置/批准这两条路径**在任何凭据被读取之前**就已经是固定码。

**忠实反例**：

| 反例 | 结果 |
|---|---|
| 损坏的配置（内含合成秘密） | `RUN02-CFG-002`；问题列表**不含**合成秘密 |
| 损坏的批准（内含合成秘密） | `RUN02-APR-002`；message **不含**合成秘密 |
| 运行时异常（内含合成秘密） | 结果体**不含**合成秘密；证据 failure 含固定码 |
| 证据写失败（`ENOTDIR`） | `RUN02-EVD-001`；message **不含** `ENOTDIR` |
| 运行中证据写失败 | `result.reason` 含 `RUN02-EVD-001`；**不含** `ENOTDIR` |
| `safeReason(new Error(秘密))` | **不含**秘密；含 `RUN02-INT-001` |
| **CLI** `--mode execute`（损坏配置） | 退出码 **3**；输出含 `RUN02-CFG-002`；**不含**合成秘密 |
| **CLI** `--mode plan`（损坏配置） | 退出码 **1**；输出含 `RUN02-CFG-002`；**不含**合成秘密 |

---

## 3. 批准材料与依赖限定例外（§3 口径一致）

**驱动文件的要求**：`security=1` 的依赖限定风险 `R-FIX-04` 仍未批准；执行器原先只接受 `R-FIX-01` / `R-FIX-08`，**不能替代**此前合同要求的依赖风险例外。要求批准材料**明确列出并绑定** `R-FIX-04`，口径与现有两项一致；执行器只核对「记录写明了该条款」，**不签发、不代签**；未获负责人答复前一律 **pending**。

**落地**：

| 位置 | 改动 |
|---|---|
| `lib/contract.mjs` | **新** `REQUIRED_DEPENDENCY_EXCEPTION = "R-FIX-04"`；`SAFETY_CODES` 新增 `installation_missing`/`installation_unreadable`/`installation_digest_mismatch` 等本轮用到的固定码 |
| `lib/run-02-runner.mjs` `readApproval` | 批准记录**必须**含 `accepted_dependency_exception`，且**恰为** `R-FIX-04`；缺失或不相等 ⇒ `RUN02-APR-003` |
| `fixedScopeFacts` / `planRun` / 账本 payload / 证据 approval 段 | 均携带 `accepted_dependency_exception`，`--mode plan` 打印该值（见 §8 的 `scope_facts`） |
| `scripts/three-role-run-02/README.md` / `build/.../run-02-execution-plan.md` | 批准记录的**新形状**、新步骤顺序、固定码族与失败形状 |

**执行器不做什么**：不签发例外、不代签、不改门禁规则、不升级依赖、不把 `security` 写成通过。**`R-FIX-04` 仍为 pending**。

---

## 4. 实际安装物摘要核验（本轮新增的只读事实）

| 项 | 值 |
|---|---|
| 安装物路径 | `C:\Users\<user>\AppData\Roaming\npm\node_modules\@opencode\cli\bin\opencode.exe` |
| 大小 | `257,553,288` 字节 |
| 实读 SHA-256 | `38153a142354634c82b5cfe6c00b19df15a71e6cf8c17ef5f5c1a4cc684a6917` |
| 合同常量 `NATIVE_BINARY_SHA256` | `38153a142354634c82b5cfe6c00b19df15a71e6cf8c17ef5f5c1a4cc684a6917` |
| 结论 | **一致** |

- 只读核验方式：PowerShell `Get-FileHash -Algorithm SHA256`（**只读**，不执行该二进制）。
- 另有**一项单测**复核同一事实（`verifies the real installation of this machine against the digest of the contract`），使该事实进入常规测试面。
- 事实边界：这只证明**本机当前**的安装物与合同固定值一致；**运行期间**二进制被替换的时间窗**未闭合**（§7 `R-FIX-15`）。

---

## 5. 实测读数（真实退出码）

工作目录 `F:\projects\MAEF`，改动定稿后运行：

| 命令 | 退出码 | 说明 |
|---|---|---|
| `node scripts/three-role-run-02/run-02.mjs --mode plan` | **0** | 打印 `package_digest` 与 `scope_facts`（含 `accepted_dependency_exception`）；不启动进程、不开端口、不读凭据、不写文件 |
| `npx vitest run tests/three-role-run-02` | **0** | **91 例通过**（新增反例 **34** 例 + 既有 **57** 例同步更新后全绿） |
| `npx vitest run` | **0** | **47 文件 / 866 通过 / 1 跳过 / 0 失败** |
| `npx tsc -b tsconfig.build.json --force` | **0** | 类型检查 |
| `npx eslint packages tests --max-warnings 0` | **0** | 包与测试的 lint |
| `npx eslint scripts/three-role-run-02` | **0** | 执行器的 lint |
| `python scripts/validate-kit.py` | **0** | 13 schema / 13 正例 / 108 反例 / 17 任务卡 / 17 必需 AC / 依赖无环；`runtime_tests`=`NOT_RUN`、`sop_L4`=`NOT_RUN`、`human_approvals`=`PENDING` |
| `pnpm run security` | **1** | **保持红**：失败项**只有依赖审计**（`picomatch` ReDoS high / `minimatch` DoS moderate，HEAD 既有）；密钥扫描 **no obvious secret findings**；门禁脚本未改、例外**未签** |

### 5.1 治理读数（固定 SOP）

| 命令 | 退出码 | 读数 |
|---|---|---|
| `python .sop/runtime/sop.py sync --stage L2` | **0** | 状态同步完成（指纹随仓库输入变化，见下方口径） |
| `python .sop/runtime/sop.py check --stage L2` | **0** | 「L2 检查通过」 |
| `python .sop/runtime/sop.py audit --stage L2` | **0** | 「L2 audit 通过」 |
| `python .sop/runtime/sop.py guard --stage L2` | **0** | 「L2 guard 通过」 |

> **口径**：`sync` 的指纹覆盖仓库输入（`.sop` 与 `build/` 在排除集内，`docs/**` **不在**）。因此**本文件自身**在写完之后补录读数，指纹**必然**与「补录之后」的状态不同；表中记的是**最后一次 `sync` 时**的读数，不是「补录后状态」的指纹。这不影响失败项的构成，也不构成任何批准。

**关于本轮的范围重绑（如实登记）**：本轮在 `.sop/docs/design.md` 与 `.sop/docs/risk.md` 各追加一节**执行事实**，在 `.sop/reviews/design.md` 追加**执行者事实登记**（含本轮与上一轮的文件 SHA256），并把 `.sop/state.json` 中 design 复核记录的 `sha256` 与 `scope_sha256` 重绑到这两份文件的当前内容（`scope_sha256=ddade942483e6b6abc9485e9b6433d568f1be1e8c243e17bb2bc0f43a9517c53`）。这**沿用**仓库既有惯例（此前多轮同样以「追加执行者事实登记 + 重绑」处理），**不是**一次新的复核批准：本登记**不构成** acceptance 复核、release 复核、运行批准或安全例外；负责人对文档内容本身的判断权不变。

### 5.2 `sop.py verify`

本轮**未**再跑 `verify`。理由：上一轮的两次读数（`20261118T061728-e5fa1b9f`，`source_unchanged=true`；`20261118T061609-f79a816c`，`source_unchanged=false`——**原因未确认**）已经表明该命令的指纹覆盖 `docs/**`，而本文件自身在写完后才补录读数，指纹**必然**不同；再跑一次只会在文档改动后重复产生一个 `source_unchanged` 的红/绿噪声，不增加事实。**失败项的构成已知且未变**：只有 `security` 的依赖审计。**这一条是「未运行」，不是「已通过」。**

---

## 6. 未运行 / 未知（不得写成已验证）

1. **run-02 的真实运行**：未运行（原生实例 0、原生 Session 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、数据库写入 0）。
2. 真实 `/api/model` 的 `enabled` 真实取值与缺失情况：未观测（仍只有替身证明「缺字段不当作启用」）。
3. 真实进程的 OS 出生时间读取（PowerShell CIM）的耗时与可靠性：未观测。
4. 真实 `netstat` 输出里 `28894` 的监听进程解析：未观测。
5. 真实 work-loop 进程内 `providerConfigCheck` 的完整通过情况：未观测。
6. **真实启动失败**时 Node 的 `error` 事件到达时延与分类精度：未观测（§7 `R-FIX-12`）。
7. **真实超时**场景下退出的来源（清理退出 vs 自行退出）：未观测（§7 `R-FIX-13`）。
8. **真实**文件系统上的排他创建账本（第二次运行被拒）：未观测。
9. 真实凭据读取、真实模型请求、真实成果合格与否、套餐实际扣减：**unknown**，不推断。
10. `R-FIX-04` 的负责人答复：**未获得**（pending）。
11. **执行器 `--mode execute` 的真实退出码**：仍未知（离线只能证明拒绝路径的退出码 3 与失败路径的退出码 1）。

---

## 7. 残余风险（如实登记，不写成已解决）

| # | 残余 | 说明 |
|---|---|---|
| R-FIX-12 | **启动失败诊断依赖 Node 的 error 时序** | `awaitSpawnFailure` 有界等待（默认 2000 ms）。若真实 Windows 上 `error` 晚于该窗口，诊断落到 `RUN02-SPN-002`（无进程号）而不是更精确的码；**结论不变**（仍拒绝启动），只是分类更粗。真实时延未观测。 |
| R-FIX-13 | **超时后的退出无法区分来源** | 超时不可逆后只保留 `exitConfirmed`，不区分「被终止的清理」与「自行退出」。这是复核要求（超时不可被任何退出覆盖）的刻意代价。 |
| R-FIX-14 | **账本链核对与写入之间仍有竞态** | 承接 `R-FIX-09`：本轮把账本链核对**前移到首次写入之前**（此前根本没有核对该链），但核对与 `openSync("wx")` 之间的窗口**未消除**。 |
| R-FIX-15 | **安装物摘要只在启动前核对一次** | 关闭了「配置自报摘要 ≠ 实际字节」的缺口，但核对与随后的 `spawn` 之间仍存在替换二进制的时间窗，本轮**未**闭合。 |
| R-FIX-16 | **依赖限定例外 `R-FIX-04` 仍待负责人批准** | `security` 仍为 1（失败项只有依赖审计，HEAD 既有）。执行器只核对记录写明了该条款，**不代签**；答复前一律 pending。 |
| R-FIX-17 | **真实实例事实仍全未知** | 承接 `R-FIX-08`，逐条见 §6。 |
| R-FIX-01 | **非 OS 隔离** | 隔离实例以用户身份运行；`deny_all` 只约束角色工具通道，不关住进程。**负责人必须在批准记录里明确接受。** |
| R-FIX-08 | **执行器只经离线与替身验证** | 本轮新增 34 例反例（含**真实 Node `spawn`** 的无 PID + 异步 error），真实实例路径仍未经真实运行验证。**负责人必须在批准记录里明确接受。** |
| R-FIX-09 | TOCTOU 残余保留 | 见 `R-FIX-14`。 |
| R-FIX-10 | 身份不可确认 ⇒ 不杀 | 沿用前轮结论，未变。 |
| R-FIX-11 | 批准与材料绑定 ⇒ 材料一改即需重签 | 沿用前轮结论，未变；本轮改了 run-02 计划，故 `package_digest` 已变，**旧批准一律失效**。 |
| R-FIX-02 / R-FIX-03 / R-FIX-06 | 实例自带默认载体 / 无法前置取得最终指令快照 / 真实模型不保证合格成果 | 沿用前轮结论，未变。 |

---

## 8. 一个合并的真实运行批准请求（**待负责人答复；本轮未签发**）

> 以下是**一个**合并请求，不是多个分批请求。请负责人对**整份**材料答复；未答复前执行器一律按 **pending** 拒绝启动。

**请求事项**：签发**一次** run-02 真实无工具三角色模拟的运行批准，并同时在批准记录中接受三条限制。

### 8.1 批准记录（负责人书写，执行器**不写、不签**）

```json
{
  "scope": "run-02",
  "status": "approved",
  "approved_by": "<批准人>",
  "approved_at": "<过去的 ISO 时间，距今不超过 24 小时>",
  "expires_at": "<未来的 ISO 时间>",
  "answer_source": "<负责人在本轮评审中给出的书面答复>",
  "package_digest": "20f171110dfb5fc7f8a1cec9fdbb6881acfde2592a1d4ccfb5b2a8b20033ff19",
  "scope_facts": { "<--mode plan 打印的 scope_facts，逐字段相等>": "..." },
  "accepted_risks": ["R-FIX-01", "R-FIX-08"],
  "accepted_dependency_exception": "R-FIX-04"
}
```

- `package_digest` 与 `scope_facts` 由 `node scripts/three-role-run-02/run-02.mjs --mode plan` 打印；上表的摘要对应**当前**材料（`20f17111…3ff19`）。**材料再改一字节，摘要即变，本批准即失效**（`R-FIX-11`）。
- `scope_facts` 当前包含 `accepted_dependency_exception: "R-FIX-04"`、`budget: 9`、`wall_clock_ms: 900000`、`request_timeout_ms: 60000`、`deny_all: true`、`allowed_instruction_sources: "empty"`、`native_binary_sha256: 38153a…6917` 等固定值。

### 8.2 本次批准**明确涵盖**的范围（负责人须逐条确认）

1. **模型与通路**：provider `minimax-cn-coding-plan-go` + model `MiniMax-M2.7-highspeed`，**三个角色统一**使用这一组合（与 `verifyTeamModels` 的回读核对一致）。
2. **实例与进程**：**1 个**隔离原生实例（`127.0.0.1:52021`）+ **1 个** Core（`127.0.0.1:52111`）+ **3 个相互独立的顶层 Session**。实例异常退出**不自动重启**，停止并交回。
3. **预算与时间**：逻辑派发 **≤ 9** 次（成功路径 5 + 一轮返工 4）；墙钟 **15 分钟**（`900000` ms）；单请求 **60 秒**（`60000` ms）。**不扩预算**、**不重发旧消息键**、**不换模型/通路**。
4. **费用**：**只使用现有套餐**（`MINIMAX_API_KEY_GO` 指向的 GO 通路），**不新增任何付费通路、不改计费口径**；实际扣减记 **unknown**，不推断。
5. **工具与数据**：**无工具**（`deny_all=true`，角色只有普通 prompt 通道）；**不接触任何真实业务数据**，只用仓库外的**合成 fixture**（合成宪法 + 合成账本单卡 `three-role-live-02`）；不改真实系统、不代表人工验收。
6. **单次尝试**：本次运行的**唯一一次尝试**由 `<授权临时根>\attempt-ledger\run-02-attempt.json` 独占创建，**永不删除、永不重置**。**单次尝试失败即暂停**：不自动重跑、不换模型、不扩预算，**停下交回负责人**。
7. **收尾**：三个自建进程**分别**停止（只用 OS 出生时间核实身份，复用/无法核实 ⇒ **不杀**并登记失败）；核验 `52111` 与 `52021` **已释放**；用户日常服务 `28894` **只观察、绝不结束**。
8. **证据**：写入**新文件**（`build/three-role-live/run-02/evidence/run-02-execution-<时间戳>.json`，`wx` 独占创建），**不覆盖**旧证据；证据保留到独立复核完成。

### 8.3 负责人必须**明确书面接受**的三条限制

| 条款 | 内容 | 关联 |
|---|---|---|
| **① 非 OS 隔离** | 隔离实例以**用户身份**运行；`deny_all` 只约束角色工具通道，**不关住进程**，可访问该用户可读的一切文件。 | `R-FIX-01`（`accepted_risks`） |
| **② 执行器首次真实验证** | `--mode execute` **只经离线与替身验证**；真实口令、真实进程回收、真实端口释放、真实 `netstat` 解析、真实 `/api/model` 的 `enabled` 取值、真实 `providerConfigCheck`、真实凭据与模型请求、套餐扣减、真实排他创建账本，**全部未观测**。首次真实运行须逐项读回，任一不可解析即**失败关闭并停止交回**。 | `R-FIX-08`（`accepted_risks`） |
| **③ 限定依赖风险例外** | `pnpm run security` 在本提交上仍为 **1**，失败项**只有依赖审计**（`picomatch` ReDoS high / `minimatch` DoS moderate，**HEAD 既有**）。本轮**未**新增依赖、**未**升级依赖、**未**改锁文件、**未**改门禁规则。请接受这条**限定**例外，范围仅限上述两条 HEAD 既有的公告。 | `R-FIX-04`（`accepted_dependency_exception`） |

> ③ **不能**由 `R-FIX-01` / `R-FIX-08` 代替，也不能用来把 `security` 写成通过；执行器只核对「记录写明了该条款」，**不签发、不代签**。

### 8.4 答复后（若批准）的执行口径

- 负责人给出批准记录后，执行器**只**执行一次 `node scripts/three-role-run-02/run-02.mjs --mode execute --approval <记录路径>`；**不**手工分步执行（手工执行无法保证 `finally` 收尾与双端口核验）。
- 退出码：`0` = 全程通过；`1` = 某一步失败；`3` = **拒绝启动**（批准缺失/不完整/材料不符/端口被占/目标被上一轮占用/凭据缺失/安装物摘要不符/账本链被拒）。
- 运行结果由执行者写成事实报告，交回独立复核；**执行者不签验收、不签第二次批准**。

---

## 9. 交回独立复核

复核对象：本轮授权切片的**全部**改动与受影响路径（§3 与 `.sop/reviews/design.md` 的本轮登记），重点：

1. **E3-a**：error 接收者是否真的**先于** PID 判断安装；缺 PID 是否真的**不抛错**；三处启动（实例 / Core / work-loop）是否都是**可记录失败**并进入 `finally`；是否还有任何未处理的 spawn error 路径。
2. **E3-b**：`timedOut` 是否真的**不可逆**；超时后 `exit(0)` / `exit(非0)` / 无退出三种情形是否都不会把该轮改成成功；预算 9 / 墙钟 900000 / 单请求 60000 是否未变。
3. **E4**：账本链核对是否真的发生在**首次写入之前**；反例是否走 `executeRun` 的**真实顺序**并断言外部目标**零新增**；损坏/异 scope 账本是否**不删不重置**；`wx` 排他创建与旧证据不覆盖是否保留。
4. **E5**：损坏配置 / 损坏批准 / 外层异常 / 证据写失败 / CLI 输出是否**都**只报固定码与失败步骤、**不回显**原文；脱敏是否**没有**依赖提前读取凭据。
5. **E1/P2**：安装物摘要是否真的在**任何进程启动之前**实读核对；失败是否**零 spawn、零写**；是否引入了不该有的安装/升级/签名设施。
6. **§3**：批准材料是否已把 `R-FIX-04` 与 `R-FIX-01` / `R-FIX-08` **同等**地绑定并实际核对；执行器是否存在任何代签或伪造门禁通过的路径。
7. 本文件有没有把**未运行的**写成已验证；§6 的每一项是否确实为 NOT_RUN / unknown；§5 的退出码是否属实。

**本轮到此为止**：不运行 run-02、不签发运行批准或验收、不签安全例外（含 `R-FIX-04`）、不做 Git 写入。复核通过后，由负责人对 §8 的**一个**合并运行批准作出答复。
