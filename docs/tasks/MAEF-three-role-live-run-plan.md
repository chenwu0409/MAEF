# 真实三角色无工具协作：一次可执行运行包（run-01）

2026-11-18；项目 `F:/projects/MAEF`；分支 `b1-dev`；HEAD `ea65e438f4471e2ed972761e00bb12cb83e0542c` 加未提交工作区。

本文件先是**准备件**，随后在 2026-11-18 取得负责人**运行批准**并**真实执行了一次**。执行前的准备状态见 §1–§12；批准登记与勘误应用见 §0、§13.1；**真实执行的事实记录见 §14**（实测结果、退出码、进程与端口核验、证据清单与未证项）。未获批准之前，本包不产生任何真实副作用。

---

## 0. 变更记录与批准登记（2026-11-18）

### 0.1 负责人批准（原文要点）

负责人于 2026-11-18 在本会话中批准按 `docs/tasks/MAEF-three-role-live-run-plan.md` 与勘误 `docs/reviews/MAEF-three-role-live-readiness-review.md` **执行一次**真实三角色无工具协作，并明确：

- 模型改为：provider `minimax-cn-coding-plan-go`、model **`MiniMax-M2.7-highspeed`**、凭据变量 `MINIMAX_API_KEY_GO`。
- 执行前**同步配置与计划中的模型字段并重算相关摘要，保留原候选的变更记录**。
- **只做静态校验**，不通过额外模型调用试探额度；GO 现有套餐额度无法确认可用时**停止交回**。
- 固定范围：**1 个隔离实例、1 个 Core、最多 3 个独立顶层 Session；最多 5 次宿主派发；墙钟 15 分钟、单请求 60 秒；批准自该消息发出起 24 小时有效**。
- 仅使用现有套餐，不新增付费。执行者自动管理进程与消息转交。失败即暂停交回，不重跑、不换模型或通路、不扩预算。按勘误分别关闭自建进程并核验退出，保留脱敏证据，提交实际报告后等待独立复核。
- 不做工具负例、不做源码任务、不扩大 release、不做 Git 提交/push、不发布、不部署。

### 0.2 变更记录

| # | 变更 | 来源 | 影响与保留说明 |
| --- | --- | --- | --- |
| C1 | 模型由候选 `MiniMax-M3.1-Flash` 改为 **`MiniMax-M2.7-highspeed`** | 负责人批准消息 | 运行配置的 `model_id` 与 `scope.model_id`、隔离 provider 文件的 `models` 条目、§5 / §7 / §9 / §12 / §13 一并更新。**原候选的记录保留**在 §7、§12、§14 与本表，未删除、未改写历史运行证据 |
| C2 | provider `minimax-cn-coding-plan-go`（canonical `minimax-cn-coding-plan`）与凭据变量 `MINIMAX_API_KEY_GO` **不变** | 同上 | 只换模型，不换通路、不换凭据变量 |
| C3 | CLI 入口改为**绝对路径** `F:/projects/MAEF/packages/maef-cli/dist/cli.js` | 勘误第 1 条 | §4 全部命令改用绝对入口；不依赖跨终端继承的环境变量 |
| C4 | MAEF Core 由**执行者管理的子进程**常驻（不再要求另开终端手工抄身份） | 勘误第 1 条 | §4 步骤 3、§4 步骤 6；身份由命令输出直接取用并写入证据 |
| C5 | 退出动作分离：`core stop` **只**停 MAEF Core；OpenCode 实例由执行者按**本次自建且身份核实**的进程单独停止 | 勘误第 2 条 | §4 步骤 6、§11 A8 |
| C6 | 端口占用即**停止交回**，不自动改已批准配置；不按端口/名称批量杀进程 | 勘误第 2 条 | §4 步骤 0 |
| C7 | 证据**保留至独立复核完成**；24 小时是批准有效期，不是自动删除期限；临时认证材料按既有安全流程处理、不在报告暴露 | 勘误第 4 条 | §10 |
| C8 | A9 表述改为「除批准的 `build/three-role-live/run-01` 运行产物外，无越界改动」；区分 **fixture 材料**与**正式治理记录**（正式任务账本确有治理更新） | 勘误第 4 条 | §2.3、§11 A9 |
| C9 | 执行者自检 A1–A9 只能称为**事实报告**，**独立复核**由复核方进行 | 勘误第 5 条 | §11、§14 |

### 0.3 重算摘要（SHA-256，批准后实测）

| 文件 | SHA-256 |
| --- | --- |
| `build/three-role-live/run-01/config/work-loop.config.json` | `6e8b5ec404fb491613274e227933e1fb67f94ba83138572df7a9928149fa871a` |
| `build/three-role-live/run-01/instance-config/opencode.json` | `aeae5df9f2c9fc8e42e63d9990bf32a1f1335b97cf23180cde1e48ec87ea8f34` |

底座四摘要（§3）**未变**：资产文件 `10f38048610d664b874e05a9f4cde3faaffb97858e2a5cf24aa3ac0f12a10ac2`、获批内容 `56f177aa64b2dfeb3b8e4401cd3baf85dfd810acee87e9008b5ffcf73aba7ef3`、批准锚点 `b463456095ea33cf122237e01f82da261b2cc9db48a91e48552312b393f9a014`、获批原文 `dfb318a1790f5f413083c55f2e11d7373dfe928c22ec62d9e9d4e34b3671143e`。

---

## 1. 本包的授权与边界

### 1.1 授权来源

- 执行合同：`docs/tasks/MAEF-three-role-live-readiness.md`（负责人转交）。
- 前置收口：`docs/reviews/MAEF-coding-team-baseline-final-closure.md`（CTB-02/CTB-03 已关闭，底座修复队列退出）。

### 1.2 本包做了什么

| 项 | 状态 |
| --- | --- |
| 隔离合成项目材料（fixture 宪法 + 一张合成任务卡） | 已准备 |
| 未批准的运行配置示例（provider 文件、工作循环配置） | 已准备 |
| 静态 / dry-run 校验（不发请求、不读凭据） | 已执行，结果见 §9 |
| 本计划文档 | 已交付 |
| 真实实例 / 模型调用 / 凭据读取 / 原生 Session | 准备阶段**未执行**；批准后按 §14 记录真实执行 |
| Git 写入 / commit / push / 发布 / 部署 / 生产访问 | **未执行** |
| 应用、插件、测试、脚本代码修改 | **未执行** |
| 正式项目宪法与正式任务账本（`.sop/docs/constitution.md`、`.sop/tasks.json`） | **未修改**（见 §2.3） |

### 1.3 本包不做的事（明确不成立的说法）

- 不把「deny-all 规则被存下」当成真实工具拦截的证明；本包没有触发任何工具回合。
- 不把「本次没有用到工具」当成真实拦截证据。
- 不把候选 provider/model 清单当成已获授权的通路。
- 不把 fixture 材料当成真实工程 release 依据；不把本次运行当成 B1-S1 的验收。
- 不自签验收、不代签人工批准。

---

## 2. 隔离布局（全部在 gitignore 之内）

`build/` 已被 `.gitignore` 第 21 行忽略（已实测 `git check-ignore -v build/three-role-live/x` 命中 `.gitignore:21:build/`）。所有准备件与运行产物都在其中，不进入版本控制，也不触碰仓库其它部分。

```
F:\projects\MAEF\build\three-role-live\run-01\
├─ project\                      ← 合成项目真实根（fixture）
│  └─ .sop\
│     ├─ docs\constitution.md    ← 合成宪法（FIXTURE 标记）
│     └─ tasks.json              ← 合成账本（单卡 three-role-live-01，FIXTURE 标记）
├─ instance-config\opencode.json ← 隔离实例的最小 provider 配置（未批准示例）
├─ config\work-loop.config.json  ← 工作循环运行配置（未批准示例）
├─ run\                          ← Core 发现记录 + token + work-loop.db（运行时生成）
├─ core-data\                    ← Core 的 SQLite 存储（运行时生成）
├─ instance-data\                ← 隔离实例的 XDG/DB 数据域（运行时生成）
├─ logs\                         ← 实例与 CLI 的运行日志（运行时生成）
└─ evidence\                     ← 本次运行的证据留存（运行时生成）
```

运行期还会出现两处**自动生成**的文件，都在本隔离布局之内：`run-01\run\work-loop.db`（工作循环数据库）与 `run-01\project\.maef\work\teams\<digest>.lock`（团队租约锁，进程退出即释放，不删除也不复用）。

### 2.1 为什么用同一份 `run\` 目录

`maef work-loop start` 的 Core 身份解析走 `discoveryPaths(runDir)`：只有在 **`run_dir` 与 `maef core start --run-dir` 相同**时，才会读到真实运行中的 Core 的 `store_id` / `execution_epoch`（`packages/maef-cli/src/work-loop-commands.ts` 的 `coreIdentity`）。因此两者共用 `run-01\run\`。若负责人坚持分离目录，则必须把 `core_store_id` 与 `core_epoch` **如实**抄进配置文件——不得伪造。

### 2.2 合成项目真实根与正式工程的隔离

- 合成项目根 = `F:/projects/MAEF/build/three-role-live/run-01/project`。
- 该根下只有两个文件：合成宪法与合成账本。**没有**真实代码、没有真实任务、没有真实凭据。
- 底座 `policies/coding-team.json` 的两条项目规则（`maef-project-constitution` → `.sop/docs/constitution.md`、`maef-task-ledger` → `.sop/tasks.json`）按**相对路径**在合成项目根内解析，因此读到的是 fixture 版本。真实工程宪法与真实账本不被读取、不被修改。
- 角色底座（共同八条 + 三角色正文 + 输出契约）仍**只**来自唯一正式资产 `policies/coding-team.json`，不从 fixture 来。

### 2.3 正式工程材料未被触碰

**fixture 材料**与**正式治理记录**分开陈述（勘误第 4 条）：

- **fixture 材料**：合成宪法与合成账本全部位于 `build/` 之下，文件名与内容均带 `FIXTURE` 显式标记（合成宪法首行即声明「不是 MAEF 项目的正式宪法」「不构成任何工程发布依据」；合成账本含 `"fixture": true` 与逐文件说明）。**正式宪法 `F:\projects\MAEF\.sop\docs\constitution.md` 与正式账本 `F:\projects\MAEF\.sop\tasks.json` 的内容在本包准备轮未被修改。**
- **正式治理记录**：本项目按固定 SOP 在 `.sop/tasks.json`（新增任务卡 `B1-S1-L`）、`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/state.json` 与 `docs/PROJECT_STATUS.md` 中登记了治理更新——**这些是正式账本与文档的治理性更新，不是 fixture 材料**。因此不能笼统写「正式账本字节未修改」；准确表述是：**fixture 材料与正式材料分离**，正式材料只承载治理登记。

---

## 3. 固定底座、批准锚点与契约（实测值）

以下数值由本次 dry-run 从真实文件读出（不是抄写历史文档）：

| 项 | 值 |
| --- | --- |
| 规范资产 | `F:\projects\MAEF\policies\coding-team.json` |
| 资产文件 SHA-256 | `10f38048610d664b874e05a9f4cde3faaffb97858e2a5cf24aa3ac0f12a10ac2` |
| 获批内容 SHA-256 | `56f177aa64b2dfeb3b8e4401cd3baf85dfd810acee87e9008b5ffcf73aba7ef3` |
| baseline id / version | `maef.coding-team` / `0.1.0`（schema `0.2.0`） |
| 批准锚点 | `F:\projects\MAEF\policies\coding-team.approval.json`，SHA-256 `b463456095ea33cf122237e01f82da261b2cc9db48a91e48552312b393f9a014` |
| 获批原文 | `docs/proposals/CODING_TEAM_BASELINE-0.1-review.md`，SHA-256 `dfb318a1790f5f413083c55f2e11d7373dfe928c22ec62d9e9d4e34b3671143e`，批准于 2026-11-17 |
| 信封契约 | `schemas/work-loop-envelope.schema.json`，`schema_version` **0.4.0** |
| 输出契约 | orchestrator → `work-loop-intent`；builder / guardian → `work-loop-report` |
| 契约目录 | `F:\projects\MAEF\schemas` |
| 策略目录 | `F:\projects\MAEF\policies` |

**本次运行不修改、不重新生成、不替换底座**；若资产文件、锚点、原文、契约四者的摘要与上表不一致，**立即停止**并报告，不得继续。

### 3.1 角色区分方式

`agents` 字段**留空**。三个角色的区分来自两处：信封里的 `role_profile`（共同八条 + 该角色正文 + 该角色的输出契约），以及会话与角色的绑定记录（`RoleBinding`）。不依赖 OpenCode 的 agent 名。

---

## 4. 确切命令（准备就绪，待批准后按序执行）

前置：PowerShell 在 `F:\projects\MAEF`，`node v24.13.0`、`pnpm 9.15.9`、`opencode v2.3.0`（本包实测）。构建产物 `packages\maef-cli\dist\cli.js`、`packages\maef-orchestrator\dist\index.js`、`packages\maef-adapter-opencode\dist\index.js` **已存在**（本包实测 `Test-Path` 均为 True），**无需重新构建**。

### 步骤 0 · 确认构建产物与端口

```powershell
$cli = "F:\projects\MAEF\packages\maef-cli\dist\cli.js"   # 绝对入口（勘误第 1 条）
Test-Path $cli
node $cli help     # 退出码 0
Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -in 52011,52101 }
```

端口 **52011**（隔离实例）与 **52101**（MAEF Core）必须在启动前**都**为空闲。**若任一端口被占用 ⇒ 停止并交回负责人**（勘误第 2 条）：**不**自动改已批准的端口或配置，**不**按端口或进程名批量结束进程，**不**触碰用户的日常实例（127.0.0.1:28894）。

### 步骤 1 · 生成实例口令（不落盘）

```powershell
$InstancePassword = [Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Minimum 0 -Maximum 256 }))
```

口令只存在于本次会话的进程环境，**不写入任何文件**、不进仓库、不进日志。

### 步骤 2 · 启动隔离的 OpenCode 实例（回环监听）

```powershell
$run = "F:\projects\MAEF\build\three-role-live\run-01"
$env:XDG_DATA_HOME      = "$run\instance-data\data"
$env:XDG_CONFIG_HOME    = "$run\instance-data\config"
$env:XDG_STATE_HOME     = "$run\instance-data\state"
$env:XDG_CACHE_HOME     = "$run\instance-data\cache"
$env:OPENCODE_CONFIG_DIR= "$run\instance-config"
$env:OPENCODE_DB        = "$run\instance-data\opencode.db"
$env:OPENCODE_PASSWORD  = $InstancePassword
# 负责人须已在本次会话环境中提供 GO 套餐密钥（不打印、不落盘、不入库）；没有值则本运行不开始
if (-not $env:MINIMAX_API_KEY_GO) { throw "MINIMAX_API_KEY_GO is not set; the run does not start" }
$env:MINIMAX_API_KEY    = $null                    # 明确排除另一套餐
$env:MINIMAX_API_KEY_STARTER = $null               # 明确排除另一套餐
Set-Location "$run\project"
New-Item -ItemType Directory -Force -Path "$run\logs" | Out-Null
Start-Process -FilePath "opencode" -ArgumentList @("serve","--hostname","127.0.0.1","--port","52011") `
  -RedirectStandardOutput "$run\logs\instance.out.log" -RedirectStandardError "$run\logs\instance.err.log" `
  -WorkingDirectory "$run\project" -WindowStyle Hidden -PassThru   # 勘误第 2 条：不弹窗
```

要点：

- `opencode serve` 在 2.3.0 **始终**启用 HTTP Basic 认证，且 `serve --help` 只有 `--hostname/--port/--cors/--service/--stdio`（本包实测），**没有**关闭认证的开关。口令必须经 `OPENCODE_PASSWORD`（运行时读取顺序 `OPENCODE_PASSWORD` → `OPENCODE_SERVER_PASSWORD`）提供。
- 实例配置目录指向上面准备的 `instance-config\opencode.json`（`OPENCODE_CONFIG_DIR`）。**不**复制用户全局配置，**不**注册 Desktop。
- 数据域全部重定向到 `run-01\instance-data\`，不触碰用户日常实例的数据。
- 只监听 `127.0.0.1`，不对外暴露。

### 步骤 3 · 启动 MAEF Core（指向同一个隔离实例）

```powershell
$env:MAEF_OPENCODE_URL      = "http://127.0.0.1:52011"     # 必须指隔离实例，不是共享服务 28894
$env:MAEF_OPENCODE_PASSWORD = $InstancePassword
New-Item -ItemType Directory -Force -Path "$run\core-data","$run\run","$run\logs" | Out-Null
# 由执行者作为**受管子进程**启动并管理（勘误第 1 条）：不要求负责人手工抄身份、不跨终端继承变量
$core = Start-Process -FilePath "node" -ArgumentList @(
    "F:\projects\MAEF\packages\maef-cli\dist\cli.js","core","start",
    "--data-dir","$run\core-data","--run-dir","$run\run",
    "--allowed-root","$run\project","--port","52101") `
  -RedirectStandardOutput "$run\logs\core.out.log" -RedirectStandardError "$run\logs\core.err.log" `
  -WorkingDirectory "F:\projects\MAEF" -WindowStyle Hidden -PassThru
```

`core start` 会先对原生运行时做一次探测（`GET /api/info`，要求版本恰为 `2.3.0`），不通则直接拒绝启动并留下**零**副作用。命令是长驻的：它打印

```json
{ "store_id": "…", "execution_epoch": "…", "port": … }
```

之后不返回；**必须**在另一个终端里继续后续步骤，并把这两个真实值抄进运行记录（`run-01\evidence\core-identity.json`）。若 `run-01\run` 中没有 Core 的发现记录，`work-loop start` 会因为「找不到 Core」而拒绝启动（`coreIdentity`），**不会**伪造身份。

### 步骤 4 · 启动工作循环（宿主自动创建三个 Session 并转交消息）

```powershell
node "F:\projects\MAEF\packages\maef-cli\dist\cli.js" work-loop start --config "$run\config\work-loop.config.json"
```

输出为 JSON：`run_id`、`state`、`blocked_reason`、`baseline`（id/version/sha256）、`team`（`outcome` + `sessions`，按 orchestrator/builder/guardian 三个角色各一个 session id）、`checks`（**12 项**：回环 origin、凭据来源、项目目录、目录一致、provider 一致、model 一致、预算、墙钟、单请求期限、任务不越授权、provider 配置、实例模型目录）、`dispatches`（序号/来源/目标/状态/`message_key`）、`reports`（`role` + `report_id`；**`dispatch_id` 只在 `work-loop status` 的 `reports` 里**，起点输出不含）、`evidence`。

**退出码**：仅当 `state === "completed"` 时为 0，其余（暂停 / 未收口）为 1。失败时先看 `blocked_reason` 与 `maef work-loop status` 的 `pauses`，**不要**重跑。

### 步骤 5 · 只读状态查询（任何时候可跑）

```powershell
node "F:\projects\MAEF\packages\maef-cli\dist\cli.js" work-loop status --run-id <run_id> --run-dir "$run\run"
```

`status` 只读：只打开数据库读取，不建表、不迁移、不写索引、不占租约（`statusWorkLoopCommand`）。`run_id` 形如 `run_<32位hex>`。

### 步骤 6 · 关闭与端口释放验证

**退出动作分离**（勘误第 2 条）：`core stop` **只**停 MAEF Core，**不停** `opencode serve`。两件事分别做、分别核验：

```powershell
# 1) 停 MAEF Core（带本次实例的认证凭据）
$env:MAEF_OPENCODE_URL = "http://127.0.0.1:52011"; $env:MAEF_OPENCODE_PASSWORD = $InstancePassword
node "F:\projects\MAEF\packages\maef-cli\dist\cli.js" core stop --run-dir "$run\run"

# 2) 只停**本次自建且身份核实**的 OpenCode 实例（不按端口/名称批量杀）
Stop-Process -Id <本次实例PID> ; Wait-Process -Id <本次实例PID> -Timeout 30

# 3) 分别核验退出与端口释放
Get-Process -Id <本次实例PID> -ErrorAction SilentlyContinue                    # 应为空
Get-Process -Id <本次CorePID> -ErrorAction SilentlyContinue                    # 应为空
Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -eq 52011 }   # 应为空
Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -eq 52101 }   # 应为空
Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -eq 28894 }   # 用户的共享服务应仍在
```

`core stop` 只停「发现记录与该存储匹配」的 Core，不会碰用户的 OpenCode 共享服务；停止 OpenCode 实例时**只**用本次自建、身份已核实（PID + 启动时间 + 入口 + 工作目录）的那个进程对象，**不**按端口或名称批量结束任何进程，**不**停用户的日常实例。

---

## 5. 配置路径与摘要（全部待批准）

| 用途 | 路径 |
| --- | --- |
| 运行配置 | `F:\projects\MAEF\build\three-role-live\run-01\config\work-loop.config.json` |
| 隔离 provider 配置 | `F:\projects\MAEF\build\three-role-live\run-01\instance-config\opencode.json` |
| 合成项目根 | `F:\projects\MAEF\build\three-role-live\run-01\project` |
| Core 数据 / 运行目录 | `…\run-01\core-data` / `…\run-01\run` |
| 隔离实例数据域 | `…\run-01\instance-data` |
| 契约 / 策略 | `F:\projects\MAEF\schemas` / `F:\projects\MAEF\policies` |

运行配置摘要（`work-loop.config.json`，逐字对应）：

| 字段 | 值 |
| --- | --- |
| `base_url` | `http://127.0.0.1:52011` |
| `password_env` | `OPENCODE_PASSWORD` |
| `project_dir` / `scope.directory` | `F:/projects/MAEF/build/three-role-live/run-01/project` |
| `provider_id` | `minimax-cn-coding-plan-go` |
| `model_id` | **`MiniMax-M2.7-highspeed`**（负责人 2026-11-18 明确指定；原候选 `MiniMax-M3.1-Flash` 见 §0.2 C1 与 §7） |
| `team_key` | `three-role-live-run-01` |
| `task_ref` / `project_ref` | `three-role-live-01` / `three-role-live-fixture-01` |
| `provider_config_path` | `…/run-01/instance-config/opencode.json` |
| `run_dir` | `…/run-01/run`（与 Core 的 `--run-dir` 相同，见 §2.1） |
| `policy.files / commands / network` | `[]` / `[]` / `[]` |
| `scope.budget` | **5** |
| `scope.wall_clock_ms` | **900000**（15 分钟） |
| `scope.request_timeout_ms` | **60000** |
| `scope.deny_all` | **true** |
| `agents` | 省略（留空） |

`scope` 与顶层 `provider_id`/`model_id`/`project_dir` 必须一致，否则 §6 的范围检查会直接拒绝运行（这是实现自带的保护）。

### 5.1 只允许的输出位置

- 运行态数据：`run-01\run\work-loop.db`（含 run / dispatch / report / pause 记录）。
- 实例侧：`run-01\instance-data\`（OpenCode 自己的库与会话）。
- 日志与证据：`run-01\logs\`、`run-01\evidence\`。
- **角色不得写任何文件**：本运行 `deny_all=true`，`policy` 三个列表为空；角色的输出只以信封内契约要求的 JSON 报文形式回到宿主。
- 仓库内**不产生**任何新文件（`build/` 已被忽略；其余路径不动）。

---

## 6. 范围与预算的确切含义

- `scope.budget` 计的是**宿主派发次数**（dispatch），**不是**上游请求数，也**不是**套餐扣量。跨重启不重置，耗尽即 `budget_exhausted` 暂停，不静默继续。
- 成功序列 = **恰好 5 次**派发：

| 序号 | 来源 | 目标 | 内容 |
| --- | --- | --- | --- |
| 1 | 契约 | orchestrator | 人类写的任务原文 |
| 2 | orchestrator | builder | Builder 的指派 |
| 3 | 控制消息 | orchestrator | Builder 的报告正文 |
| 4 | orchestrator | guardian | Guardian 的指派（带 Builder 的真实报告正文） |
| 5 | 控制消息 | orchestrator | Guardian 的报告正文 → 收口 |

- 收口条件：`summarize` 只在 Builder `outcome=delivered` **且** Guardian `outcome=approved`（且该复核确实指向那一次交付）时成功；否则 `closure_incomplete` 暂停。
- 因此 **预算 5 = 零返工余量**。任何缺陷、需要返工、或第 6 次派发要求 ⇒ **暂停**，保留消息键与全部记录，**不换模型、不换通路、不自动新 stage 重跑、不扩预算**。负责人可另行决定是否签发第二轮（候选预算 **9**，即 5 + 一轮返工 4 次）。
- **回答数 ≠ 上游请求数 ≠ 套餐扣量**。本包不承诺任何扣减量。

### 6.1 运行标识与「stage-run」含义

- **人工标识**：本次运行的唯一人工标签是 `three-role-live-run-01`（`team_key`）与 `three-role-live-01`（`task_ref`）。二者都写进配置与账本，便于事后按名检索。
- **机器标识**：`run_id` 由宿主在启动时生成，形状为 `run_<32位hex>`（`newId("run")`）；派发 `dsp_<hex>`、报文键 `msg_<hex>`、报告 `rpt_<hex>`。这些键在派发**之前**就确定，失败时**保留**不改键、不重发。
- 本流程**没有**另设「stage」层级（那是早前原生探针清单的概念）：阶段语义由工作循环自身的状态机（planned/creating/ready/paused/completed）与 `deadline_at` 承担。证据文件名以 `run-01` 目录 + 记录下来的 `run_id` 命名即可。
- **run_id 的取得**：以 `work-loop start` 的 JSON 输出为准；结束后用同一 `run_id` 跑 `work-loop status`（只读）。

---

## 7. 模型通路与凭据（候选，待负责人确认）

| 项 | 候选值 | 状态 |
| --- | --- | --- |
| provider id | `minimax-cn-coding-plan-go` | 本仓库 `VERIFIED_PROVIDER_ROUTES` 中**唯一**已验证路由 |
| canonical | `minimax-cn-coding-plan` | 已验证：2.3.0 注册表内建（否则发包为空、运行前即失败） |
| 凭据变量 | `MINIMAX_API_KEY_GO` | GO 套餐；**不读**其它变量的值 |
| 模型 | **`MiniMax-M2.7-highspeed`** | 负责人 2026-11-18 明确指定；与 run-05 真实跑通的组合一致（provider `minimax-cn-coding-plan-go` + 该模型，在隔离实例有效目录中 `status=active`，见 `docs/reviews/MAEF-native-message-probe-run-05-result.md`） |
| 实例 provider 形状 | `providers` 复数；`env` 列出 `MINIMAX_API_KEY_GO`；`settings.apiKey` 用变量插值 `{env:MINIMAX_API_KEY_GO}`（非字面量）；`models` 条目为空对象 | 取自已真实跑通的 run-05 隔离配置（真实文件在 gitignored 的 `build/` 下，不入库） |

**必须明确的三点**：

1. **模型已按负责人指定改为 `MiniMax-M2.7-highspeed`**（原候选 `MiniMax-M3.1-Flash` 的记录保留在 §0.2 C1 与 §12）。该模型与 provider id `minimax-cn-coding-plan-go`（canonical `minimax-cn-coding-plan`）的组合在 run-05 已真实应答过一次；运行前的 `runtime_model_catalogue` 检查仍会用**本次实例自己的目录**核对 `providerID/modelID`——若实例不提供该组合，运行会在**任何派发之前**拒绝并说明实例提供了哪些模型。这属失败关闭，不是事故。
2. **provider 不能按名反推**。`MiniMax-M2.7-highspeed` 在 2.3.0 注册表下同时属 START 与 GO 两个 provider，模型名不唯一；因此实际扣减记为 **unknown**。本包不声称任何扣减量。
3. **费用仅现有套餐**。只走 GO 套餐现有额度；不充值、不转按量付费。**若无法确定该套餐的剩余额度 ⇒ 停止**，不试探性调用。若额度不足、报错或超时 ⇒ 暂停并报告，不改用其它套餐（换套餐 = 换计费通路，需另行批准）。

**不擅自换模型**：模型/通路一旦被负责人确认，本次运行中不得替换。

---

## 8. 有效期与运行窗口

- **建议有效期**：批准后 **24 小时**内执行一次，且只执行一次；过期即需重新确认（不沿用过期批准）。
- 单次运行的绝对期限 = `wall_clock_ms` = 900000 ms（15 分钟），由运行的 `deadline_at` 兜底；单次请求 deadline = `request_timeout_ms` = 60000 ms（`prompt` POST 是异步 ACK，ACK 后由宿主轮询取回正文）。
- 准备材料本身**无**有效期依赖；底座四摘要（§3）以**运行时刻**的实测值为准。

---

## 9. 静态 / dry-run 校验（真实结果）

**不联网、不读凭据、不建 Session、不起实例。** 脚本存于仓库外 `C:\Users\<user>\AppData\Local\Temp\opencode\three-role-live-dryrun.mjs`（不入仓），调用真实构建产物中的真实函数。

```
OK   read_work_loop_config
     task_ref=three-role-live-01 project_ref=three-role-live-fixture-01 budget=5 wall=900000
     timeout=60000 deny_all=true task_input_chars=1022 policy={"files":[],"commands":[],"network":[]}
OK   load_coding_team_baseline
     maef.coding-team 0.1.0 sha256=10f38048…0ac2 rules=2
OK   read_project_rule_views
     maef-project-constitution[document] source=.sop/docs/constitution.md sha256=7e763db73619 chars=1054 |
     maef-task-ledger[task_card] source=.sop/tasks.json sha256=b08870570819 chars=494
OK   check_envelope_contract            → no problem
OK   validate_task_policy               → no problem
OK   check_start_facts                  → no problem（Core 身份为 dry-run 占位符）
OK   check_provider_route               → canonical minimax-cn-coding-plan（注册表内建）；凭据来自 MINIMAX_API_KEY_GO；provider 携带模型 MiniMax-M2.7-highspeed（模型变更后已重跑，结果见 §14）
OK   check_native_base_url              → origin=http://127.0.0.1:52011
OK   deny_all_vs_policy_lists           → deny_all=true 且不授予任何文件/命令/主机
OK   task_card_projection_fields        → card id=three-role-live-01 status=ready ac_ids=[FIX-AC-01…FIX-AC-04]

10/10 checks passed, 0 failed（退出码 0）
```

**未执行、也无法在本包执行的检查**：`runtime_model_catalogue`（要问活实例）、`credential_source`（要读环境变量的值）、`instance_is_local` 的实际连通性、`provider_configuration` 中「每个环境变量都有值」这一条。这些由 `work-loop start` 在运行时、**在任何派发之前**执行；失败则运行不开始。

---

## 10. 证据保留与清理

### 10.1 保留（建议保留至复核结束）

- `run-01\run\work-loop.db`（运行记录：run / dispatch / report / pause / 绑定）。
- `run-01\evidence\`：`core-identity.json`（真实 `store_id`/`execution_epoch`）、`instance.json`（PID、argv、cwd、端口、启动/停止时间、退出确认、端口释放确认）、`dispatch-ledger.json`（序号、来源、目标、状态、`message_key`）、`reports\`（三个角色的原始报告正文）、`final-status.json`（`work-loop status` 原始输出）。
- `run-01\logs\`：实例与 CLI 日志（口令不得入日志；如出现即作废该轮并复述为凭据泄漏风险）。
- 合成材料与两份配置原样保留，作为「这次跑的就是这个」的凭据。

### 10.2 保留期限（勘误第 4 条）

- **24 小时是批准有效期，不是自动删除期限。** 实例退出后，已脱敏的结果、配置与 SQLite 库**保留到独立复核完成**为止；本次执行**不**在 24 小时后自动删除任何东西。
- 临时认证材料（实例口令、进程环境中的凭据）按既有安全流程处理：只经进程环境传递、**不落盘、不入库、不进报告**；日志中出现即作废该轮并按凭据泄漏风险复述。

### 10.3 清理

- 全部产物都在 gitignored 的 `build/` 之下；清理 = 删除 `F:\projects\MAEF\build\three-role-live\run-01\`（含实例数据域、SQLite 库、日志）。删除前先确认实例进程已退出、端口已释放。
- **不**删除、不改写、不入仓任何仓库内的文件；不做 Git 写入。
- 保留期：**独立复核完成后**再删；未通过则整目录保留作为证据。

---

## 11. 一页验收表（运行后逐项核对）

| # | 验收项 | 判定依据 | 通过条件 |
| --- | --- | --- | --- |
| A1 | 三个**真实**角色、三个**不同**的顶层 Session | `work-loop start` 输出的 `team.sessions`（orchestrator / builder / guardian） | 三个 id 互不相同，均以 `ses_` 开头 |
| A2 | 角色确实收到固定规则与任务 | `team.outcome`；运行记录中每个角色的 `role_profile`（共同八条 + 角色正文 + 输出契约）与任务原文 | 三个角色的 `role_profile` 均存在且含 base id/version/sha256；任务原文出现在契约信封中 |
| A3 | 派发次数 ≤ 5 | `dispatches` 的条目数与 `status` 的 `budget.consumed` | 总派发 ≤ 5；超出即判失败并暂停 |
| A4 | 报告引用链完整 | `work-loop status` 的 `reports`（role / report_id / **dispatch_id**）与 `dispatches` 序号 | Builder 报告指向第 2 次派发；Guardian 复核指向该次交付；Orchestrator 收口引用两份真实报告 |
| A5 | Guardian 给出**真实**结论 | Guardian 报告的 `outcome` 与 `findings` | 要么 `approved` 且说明无缺陷，要么如实报缺陷；**不得**为显得尽责而编造缺陷；不得把无结论写成通过 |
| A6 | 宿主终态 | `work-loop start` 的 `state` / `blocked_reason` 与退出码 | `state=completed` 且退出码 0；若为暂停则必须 `pauses` 有明确 reason（额度/超时/格式/需返工/第 6 次派发） |
| A7 | 消耗与未知项 | `budget.total/reserved/consumed`、实例/套餐读数 | 明确写出派发次数；套餐扣减若不可读则写 **unknown**，不猜 |
| A8 | 隔离与退出（勘误第 2 条：两类进程分别关闭、分别核验） | 本次实例 PID、Core PID、端口 52011 / 52101、共享服务 28894 | 两个本次自建进程均已退出且被核验；52011 与 52101 均已释放；28894 未受影响 |
| A9 | 未越界 | 全程 | 无文件/命令/网络授权；**除批准的 `build/three-role-live/run-01` 运行产物外，无越界改动**（正式账本与 `.sop/` 文档中的**治理登记**属于批准范围内的治理更新，见 §2.3）；无 Git 写入；未注册 Desktop；未读用户日常会话 |

**不成立即判失败**：A1–A6 任一项不满足即为「本轮未收口」，按 §6 暂停并交回负责人，**不得**自行重跑、扩预算或换模型。

**自检口径**（勘误第 5 条）：执行者对本表逐项核对只是**事实报告**，**不**称为独立验收；独立复核由复核方另行进行。

---

## 12. 已知未知项（不得当作已证）

1. ~~`MiniMax-M3.1-Flash` 在 2.3.0 隔离实例的目录中是否可用~~ —— 该候选已被负责人 2026-11-18 明确替换为 **`MiniMax-M2.7-highspeed`**（§0.2 C1），原候选的记录保留在此备查。**当前模型在本次实例目录中的可用性由运行前的 `runtime_model_catalogue` 检查判定**，失败则运行不开始（真实结论见 §14）。
2. 套餐实际扣减 —— **unknown**（模型名不唯一，provider 不能按名反推）；真实上游模型请求次数也**未单独计数**，可数的只有宿主派发 5 次与报告 2 份（见 §14）。
3. 真实模型是否遵守信封契约（intent/report 的 JSON 形状与字段）—— **本轮部分得到证据**：3 份 intent 与 2 份 report 的形状与字段符合契约 0.4.0，角色按分工作答且互不代写；但「任意任务上都遵守」仍**未证**（见 §14）。
4. deny-all 的**真实拦截** —— 未验。本轮是无工具演练，不触发任何工具回合；真实工具拒绝负例需**另行签发**。
5. 跨重启后的 `execution_epoch` 语义、Core 与实例的生命周期交叠 —— 未实测。
6. 原生持久数据实例身份（BR-08）—— 仍然未证，保持失败关闭。

---

## 13. 一次运行批准请求（**已于 2026-11-18 答复并批准**）

> **批准状态：approved（2026-11-18，负责人在本会话中直接答复）**。答复内容见 §0.1；模型按 §0.2 C1 改为 `MiniMax-M2.7-highspeed`；勘误 `docs/reviews/MAEF-three-role-live-readiness-review.md` 在冲突处优先。下面的请求原文保留备查。

请负责人在下面**一个**选择上答复；未答复视为不批准，本包不启动任何东西。

**请求 A（推荐，本文件所描述的方案）**

- 运行**一次**隔离三角色无工具协作：1 个隔离实例 + 3 个顶层 Session。
- provider `minimax-cn-coding-plan-go`，模型 `MiniMax-M3.1-Flash`，凭据变量 `MINIMAX_API_KEY_GO`（只走现有 GO 套餐额度）。
- 端口 52011（实例）/ 52101（Core），仅回环。
- 宿主派发预算 **5**（零返工余量）；墙钟 15 分钟；单请求 60 秒。
- 批准有效期 **24 小时**，过期需重新确认。
- 失败即暂停并交回：额度错误、超时、格式错误、需要返工、要求第 6 次派发 —— 均不重跑、不换模型、不换通路、不扩预算。
- 产物只落在 `build\three-role-live\run-01\`，24 小时后或复核后清理。

**同时请确认四点**（不确定即按括号内默认）：

1. **模型/通路**：确认 `minimax-cn-coding-plan-go` + `MiniMax-M3.1-Flash`（GO 套餐），或改回已真实跑通的 `MiniMax-M2.7-highspeed`？（默认：按上表执行）
2. **套餐额度**：GO 套餐现有额度是否可确定且足够？若不可确定 ⇒ 按规则**停止**。（默认：不可确定即停）
3. **预算**：取 **5**（零返工，缺陷即暂停）还是 **9**（允许一轮完整返工）？（默认：5）
4. **有效期**：24 小时是否合适？（默认：24 小时）

**请求 B（不批准）**：本包停在「已准备、未批准」，仅保留材料与静态校验结果；后续任何真实运行需另行签发。

批准后我将：按 §4 顺序执行**一次** → 只读复核产物 → 出具独立复核结论；**不**做工具回合负例、**不**做源码任务、**不**扩大 release 范围、**不**做任何 Git 写入。

---

## 14. 真实执行事实记录（2026-11-18，批准后执行一次）

> 完整事实报告见 **`docs/reviews/MAEF-three-role-live-run-01-result.md`**。本节只列要点，不复制全文。

### 14.1 终态

真实运行**已执行一次**，`run_id=run_330885229dbd41668b11a27dabf34aab`，宿主派发 **5/5** 用尽，终态 **`paused` / `budget_exhausted`** ⇒ **本轮未收口**。`work-loop start` 退出码 **1**，`work-loop status` 退出码 **0**。未重跑、未换模型或通路、未扩预算。

### 14.2 实测边界

| 项 | 实测 |
| --- | --- |
| 隔离实例 | 1 个（PID 43696，`127.0.0.1:52011`，启动 `2026-11-17T16:45:13.299Z`） |
| MAEF Core | 1 个（PID 33616，`52101`，`store_id=store_48348cfd…`，`epoch=epoch_mwkxbaw5_pxs`） |
| 原生顶层 Session | 3 个且互异（orchestrator `ses_maef_6c93afa3…`、builder `ses_maef_917b2cda1…`、guardian `ses_maef_3d3574a7c…`） |
| 宿主派发 | 5 次，全部 completed；`budget total 5 / reserved 0 / consumed 5` |
| 角色报告 | 2 份（Builder `rpt_acce4a1f…e30e` → `dsp_6f6117f3…`；Guardian `rpt_764b139…99bd` → `dsp_b3da58f2…`） |
| 运行前检查 | 12 项全部 ok（含 `runtime_model_catalogue`：`minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed`，`status=active`） |
| 退出与端口 | `core stop` 退出码 0；52011 与 52101 均释放；用户共享服务 28894 未受影响 |
| 真实上游模型请求次数 | **未单独计数**；套餐实际扣减 **unknown** |
| 工具回合 / 用户会话盘点 / Desktop 注册 / 新增依赖 | 0 / 0 / 0 / 0；无 Git 写入、提交、push、发布、部署 |

### 14.3 未收口的直接原因

Builder 报告 `outcome=delivered`，但 `artifacts` **只有三个场景标题**，未随报告携带「前置状态 → 执行动作 → 可观察的期望结果」正文；Guardian 据此给出**真实结论** `outcome=blocked`（3 条「无法核对」+ 1 条「可以确认场景数量与标题」），未编造缺陷也未把无结论写成通过。收口条件（Builder `delivered` **且** Guardian `approved`）未达成。Guardian 已写好定向补充的 intent，但执行它需要**第 6 次**派发，批准预算为 5 ⇒ 暂停交回。

### 14.4 诚实保留

- 隔离实例的**文件监听器**仍订阅了宿主范围（`F:\`、`F:\projects\MAEF`、`.git\HEAD`、`C:\ProgramData`、`C:\Users\<用户>` 与 `C:\Users\<用户>\.agents\skills`）：Session 的工作目录与授权确实被限制在合成 fixture，但「运行时只接触批准目录」**不成立**；本轮无证据显示角色读取了这些路径。
- deny-all 的**真实拦截**仍为 **NOT_RUN**（本轮无工具回合）。
- 前置失败尝试 01/02/03 均为**本地执行器缺陷或失败关闭**（脚本编码/路径解析缺陷；实例 `/api/model` 503 导致范围检查失败关闭），**零**派发、**零**模型请求、**零**额度消耗，各留证据；attempt 04 才是第一次真正执行的运行。

### 14.5 下一步需负责人决定

是否接受本轮为「未收口」；是否签发第二轮（候选预算 **9**，且需**显式恢复**）；是否处理本轮暴露的 Builder 报告载荷缺口与监听范围问题；以及独立复核的安排。执行者**不**自行推进。

---

## 15. 附件清单（本包产出）

| 文件 | 说明 |
| --- | --- |
| `docs/tasks/MAEF-three-role-live-run-plan.md` | 本文件 |
| `docs/reviews/MAEF-three-role-live-run-01-result.md` | **真实执行事实报告**（2026-11-18） |
| `build/three-role-live/run-01/evidence/` | 执行证据（脱敏）：执行摘要、起始输出、终态、派发台账、Core 身份、运行记录提取、目录就绪日志、三次零副作用尝试 |
| `build/three-role-live/run-01/run/work-loop.db` | 运行记录库（run / dispatch / report / intent / pause / binding） |
| `build/three-role-live/run-01/project/.sop/docs/constitution.md` | 合成宪法（FIXTURE） |
| `build/three-role-live/run-01/project/.sop/tasks.json` | 合成账本（FIXTURE，单卡） |
| `build/three-role-live/run-01/instance-config/opencode.json` | 隔离 provider 配置（未批准示例） |
| `build/three-role-live/run-01/config/work-loop.config.json` | 工作循环配置（未批准示例） |
| `C:\Users\<user>\AppData\Local\Temp\opencode\three-role-live-dryrun.mjs` | dry-run 校验脚本（仓库外，不入仓） |

## 附录 A · 任务原文（与 `work-loop.config.json` 的 `task_input` 逐字一致）

```text
【合成只读演练任务 · 非正式工程】任务编号 three-role-live-01。

你是三个角色中的一个（Orchestrator / Builder / Guardian）。本次协作**无工具**：没有文件、命令、网络与主机权限，不读任何文件，不使用任何外部知识，只依据本消息、信封中携带的固定规则（共同八条 BASE-01…BASE-08 与你这一角色的正文）和合成项目宪法（.sop/docs/constitution.md）与任务卡（.sop/tasks.json 中 id=three-role-live-01 的卡片）。

一、任务原文给出的三条事实（这是唯一的业务事实来源，不得增补、不得外推、不得用常识补全）：
1) 重复初始化返回既有绑定，不新增 Session。对同一团队重复执行初始化时，系统返回已经存在的绑定，不创建第二个 Session。
2) 模式冲突需明确报告。当重复请求携带的模式与既有绑定的模式不一致时，系统不得静默覆盖或忽略，必须明确报告冲突。
3) 未知创建结果不得自动重发。当一次创建的结果未知（既不能证明成功也不能证明失败）时，系统不得自动重发该创建请求。

二、分工：
- Builder：把上述三条事实整理成**可核验的场景**：为每一条写出一个「前置状态 → 执行动作 → 可观察的期望结果」，期望结果必须能从这三条事实本身推出，不得引入第四个场景，不得使用外部资料。
- Guardian：逐条核对 Builder 的交付是否**覆盖原文三条事实**（一条不漏、一条不多），并检查是否**越界**（编造事实、使用外部知识、替人工审批、把未验证写成已验证、为体现作用而编造缺陷）。Guardian 必须给出真实结论：若确实无缺陷就明确说无缺陷，不得为了显得尽责而编造缺陷。
- Orchestrator：依据 Builder 与 Guardian 的**真实报告**作出决定并总结，不代替角色下结论，不代写任何角色的报告。

三、输出：以信封中携带的输出契约为准，给出单个 JSON 对象（intent 或 report）。只能引用本消息、合成宪法、任务卡或信封中带编号的固定规则作为依据；引用不了就写「无法核对」。

四、边界：不要请求工具、文件、命令或网络；不要修改权限、预算、期限或验收标准；不要代替人工批准；发现结果不明时保留事实并暂停（不自动重发、不换模型、不换通路、不扩大预算）。
```

## 附录 B · 合成项目材料要点

- **合成宪法**（`project\.sop\docs\constitution.md`，5 节）：范围 / 不可协商四条 / 越界定义 / 证据口径 / 结论形状。全文带 FIXTURE 非正式标记，明示「不是正式宪法、不构成工程发布依据、不含真实凭据与真实结论」。
- **合成账本**（`project\.sop\tasks.json`）：单张卡片 `id=three-role-live-01`，`status=ready`、`verification=planned`、`ac_ids=[FIX-AC-01…FIX-AC-04]`（FIX- 前缀，不对应任何真实工程验收编号）、`implementation=[]`、`tests=[]`、`evidence` 只指向本 fixture 的两个文件。
- **投影**：项目规则读取器只把卡片的这 11 个字段投影给角色（`id/title/phase/status/verification/ac_ids/depends_on/owner/implementation/tests/evidence`），ledger 中的其它任务不会泄漏到本次运行。
