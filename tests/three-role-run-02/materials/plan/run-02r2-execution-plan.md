# run-02r2 运行包（同内容的新一次尝试，用于验证 R-FIX-24 修复；材料准备，未执行）

2026-11-18。项目 `{{REPO_ROOT}}`，分支 `b1-dev`。本包是**准备材料**：它**不启动**任何实例、Session 或模型，**不读取**凭据，**不修改**任何数据库，**不做**任何 Git 写入。运行本身**必须**先有负责人的一次书面批准。

> ## 本轮说明（run-02r2 = 与 run-02r1 **同内容的新一次尝试**）
>
> 1. **依据**：负责人本轮的书面指令「你重跑run-02r1吧」（转录见 `docs/approvals/2026-11-18-run-02r2-owner-approval.json`）；被验证的修复见 `docs/reviews/MAEF-three-role-skill-address-fix-result.md`（风险登记 `R-FIX-24`）。
> 2. **为什么换标识而不是重跑同一个 `run-02r1`**：执行器对**一次尝试只允许一次**。`run-02r1` 的账本 `…\maef-run-02r1\attempt-ledger\run-02r1-attempt.json` 已被消费（`reserved_at = 2026-11-18T10:01:31.130Z`），`check_attempt` 会拒绝再次预留，`check_ownership` 也拒绝在**非空**的 `run`/`evidence`/`core-data` 目录上再跑。账本**不得删除或重置** ⇒ 唯一合规路径是**新的尝试标识**。
> 3. **材料内容**：本包与 `build/three-role-live/run-02r1/` 的材料**逐字相同**，只有标识串按 `run-02r1 → run-02r2`（及派生的 `02r1 → 02r2`，例如 `three-role-live-02r2`、`three-role-live-fixture-02r2`、`maef.run-02r2.execution.v1`）再标识，可逐行复核；**任务正文、三条业务事实、模型、端口、预算、墙钟、范围与门禁一律不变**。
> 4. **run-02r1 的目录、批准、数据库、会话、证据与已消费的账本一律保留、只读、不可复用、不可重置**；`run-02` 那一轮同样原样保留。
> 5. **§7 的离线读数是 `run-02r1` 那一轮的**（当时 50 文件 / 908 通过 / 1 跳过 / 0 失败）。修复 `R-FIX-24` 后新增 3 条用例，当前 HEAD 的 `pnpm exec vitest run` 为 **50 文件 / 911 通过 / 1 跳过 / 0 失败**；`pnpm run lint`、`pnpm run build` 为 `0`，`pnpm run security` 仍为 `1`（失败项只有依赖审计，HEAD 既有，保持红），`python scripts/validate-kit.py` 为 `0`。
> 6. **§3 的对照表左列仍是最早的 `run-02`**；`run-02r1` 与本轮 `run-02r2` 的关系以本说明为准。

依据：`docs/reviews/MAEF-three-role-environment-fix-review.md`（本轮唯一驱动依据）、`docs/reviews/MAEF-three-role-environment-fix-closure-result.md`（本轮修复与反例的结果）、`docs/reviews/MAEF-three-role-live-run-02-result.md`（run-02 的事实报告与更正记录 C1–C3）、`docs/reviews/MAEF-three-role-environment-fix-result.md`（上一轮交付，口径已在本轮更正）。

执行器：`scripts/three-role-run-02/`（任务专用小执行器）。本轮只做了**离线验证**（语法检查、包静态核对、合成与替身测试），**没有启动任何真实实例**。

> **旧轮次保持原样**：`build/three-role-live/run-02/`（目录、配置、批准、数据库、会话、证据）、`{{HOME_WIN}}\AppData\Local\Temp\opencode\maef-run-02\`（当次数据、日志）与已消费的账本 `…\maef-run-02\attempt-ledger\run-02-attempt.json` **一律保留，不覆盖、不删除、不重置**。本包是**另一个**标识、**另一个**临时根、**另一个**账本。

---

## 0. 一页实际就绪检查（启动前逐条核对）

| # | 检查项 | 判定方式 | 当前状态 |
|---|---|---|---|
| A1 | 端口 `52021`（实例）与 `52111`（Core）空闲 | 执行器 `check_ports` 的真实连接探测 | **动态**（运行前探测；被占用即停止，不结束别人的进程） |
| A2 | 凭据变量 `MINIMAX_API_KEY_GO` 在**用户作用域**存在且非空 | 只查存在性，不打印、不落盘 | **动态** |
| A3 | 合成 fixture 已复制到**仓库外**目录 | 只读存在性检查 | **静态可证**：内容见 `fixture/`，复制目标见 §2 |
| A4 | 隔离实例的 provider 配置就位且只有**已批准的最小 provider** | 读 `instance-config/opencode.json` | **静态可证**（§3.1） |
| A5 | 实例 `/api/config` 自报的**配置目录**等于 `scope.global_config_dir` | 运行时只读 GET | **动态**（失败关闭） |
| A6 | 实例 `/api/command` 的条目只有三个固定原生候选 | 运行时只读 GET + 安装物 marker | **静态可证 + 动态** |
| A7 | 实例 `/api/plugin`、`/api/skill` 的每个条目都能落到**三种接受依据之一**或被拒绝 | 运行时只读 GET + 安装物注册地址 | **动态**：接受依据只有 ①固定原生契约（插件 `source.type === "builtin"`）、②人工按名批准、③**被钉住的安装物字节真正持有该条目的注册地址**；没有依据即拒绝并留存类别与计数 |
| A8 | 实例 `/api/config` 的**每个文档**都能与**某个具体获批文件**建立来源对应 | 运行时只读 GET | **动态**：文档无路径 / 路径在批准根外 / 在批准根内但不是获批文件 ⇒ 一律拒绝（`IS-15`），不借用整份批准声明 |
| A9 | 三个会话的 `location.directory` **回读**等于 `scope.directory`，**模型回读**等于批准组合 | 运行时只读 GET | **动态**（宿主代码强制） |
| A10 | 模型目录就绪门禁：`GET /api/model?location[directory]=…` 带 Basic 认证、URI 编码正确、返回目标模型且 `status=active` **且** `enabled=true` | 执行器 `readiness_gate` | **动态**（失败即停） |
| A11 | 运行配置的 12 项范围检查全 ok | `maef work-loop start` 的前置检查 | **动态** |
| A12 | 指令来源核对在**首条 prompt 之前**完成 | 宿主代码保证 | **静态可证**（§5.3） |
| A13 | 执行包自检：无占位 Core 身份、无占位口令、真实 `readWorkLoopConfig` 可读、外部来源集合为空 | `run-02.mjs --mode plan`（退出码 0）+ 替身测试 | **静态可证**（本轮已跑，§7） |
| A14 | 批准记录**完整**且**只绑定本次材料**：`scope=run-02r2`、`status=approved`、人类答复来源、`package_digest` 与 `scope_facts` 相符、`accepted_risks` 恰为 `R-FIX-01`/`R-FIX-08`、`accepted_dependency_exception` 恰为 `R-FIX-04` | 执行器 `read_approval` | **动态**（负责人书写；`--mode plan` 打印所需值） |
| A15 | 本次运行的**唯一一次尝试**未被预留，账本路径链无链接 | 执行器 `check_attempt` / `reserve_attempt`（`…\maef-run-02r2\attempt-ledger\run-02r2-attempt.json`，独占创建、**不重置**） | **动态**（旧账本已消费且**不复用**） |
| A16 | 实际安装物的字节摘要等于合同固定值 `38153a…6917` | 执行器 `verify_installation`（进程启动之前实读） | **静态可证 + 动态**（本机只读实测一致，§7） |

> **「动态」= 运行后才能确认的事实，不得写成代码完成证据。**

---

## 1. 入口与准确命令

顺序固定；**任何一步失败即停止并交回**，不重跑、不换模型/通路、不扩预算。

### 1.1 离线自检（不需要批准，可随时执行）

```powershell
node {{REPO_ROOT_WIN}}\scripts\three-role-run-02\run-02.mjs --mode plan
```

该命令读取**本轮**运行包（`build/three-role-live/run-02r2/`）并输出：包核对结论、步骤清单、`package_digest` 与 `scope_facts`。**它不启动进程、不开端口、不读凭据、不写文件。** 退出码 `0` = 包与合同一致；`1` = 有偏差（逐条列出）。

### 1.2 真实运行（**必须**先有负责人的书面批准记录）

批准记录（负责人自己写，执行器不写、不签）：

```json
{
  "scope": "run-02r2",
  "status": "approved",
  "approved_by": "<批准人>",
  "approved_at": "<过去的 ISO 时间，距今不超过 24 小时>",
  "expires_at": "<未来的 ISO 时间>",
  "answer_source": "<负责人在本轮评审中给出的书面答复>",
  "package_digest": "<run-02.mjs --mode plan 打印的 package_digest>",
  "scope_facts": { "<run-02.mjs --mode plan 打印的 scope_facts>": "..." },
  "accepted_risks": ["R-FIX-01", "R-FIX-08"],
  "accepted_dependency_exception": "R-FIX-04"
}
```

`package_digest`、`scope_facts` 与 `accepted_dependency_exception` 由 `--mode plan` 打印，缺一即拒绝；`scope_facts` 必须与固定范围**逐字段相等**。`accepted_risks` 必须**恰好**是 `R-FIX-01`（非 OS 隔离）与 `R-FIX-08`（执行器只经离线与替身验证），定义见 `.sop/docs/risk.md`。`accepted_dependency_exception` 必须**恰好**是 `R-FIX-04`：`security` 门禁的依赖审计在本提交上是红的（HEAD 既有），负责人必须**书面接受**这条**限定**的依赖风险例外；执行器只核对「记录写明了该条款」，**不签发、不代签、不改门禁**。

> **旧批准不可复用**：`docs/approvals/2026-11-18-run-02-owner-approval.json` 是 **run-02 的**批准，已经**被消费**（账本 `reserved_at = 2026-11-18T07-47:02.278Z`）且其 `package_digest` 与本轮材料**不匹配**（旧 `20f1711…` vs 本轮 `8b5a0514…`）。它**不是**「当前时间过期」，而是**已消费且材料摘要失配**；本轮**不得**复用、**不得**改写它。

```powershell
node {{REPO_ROOT_WIN}}\scripts\three-role-run-02\run-02.mjs --mode execute `
  --approval <批准记录路径>
```

退出码：`0` = 全部步骤通过；`1` = 某一步失败；`3` = **拒绝启动**。

执行器内部执行的命令链（等价形式，供人工复核；**不得**手工逐条执行）：

1. `node packages/maef-cli/dist/cli.js core start --data-dir build/three-role-live/run-02r2/core-data --run-dir build/three-role-live/run-02r2/run --allowed-root <临时根>\project --port 52111`（**后台常驻子进程**，由执行器托管）
2. `node packages/maef-cli/dist/cli.js work-loop start --config build/three-role-live/run-02r2/config/work-loop.config.json`
3. `node packages/maef-cli/dist/cli.js work-loop status --run-id <运行 id> --run-dir build/three-role-live/run-02r2/run`（只读留证）

实例进程由执行器直接启动：`<native_binary> serve --hostname 127.0.0.1 --port 52021`，工作目录 = `<临时根>\project`，隐藏窗口，环境由执行器重建（§3.3）。

### 1.3 固定步骤与失败即停

步骤表与 run-02 一致（`verify_package` → `read_approval` → `verify_installation` → `check_attempt` → `check_ports` → `check_ownership` → `reserve_attempt` → `prepare_workspace` → `read_credential` → `check_instance_env` → `start_instance` → `readiness_gate` → `start_core` → `read_core_discovery` → `run_work_loop` → `finally` 停止三个子进程 → `verify_*_port` → `verify_user_service` → `write_evidence`）。**唯一变化**：每一步的路径与标识都指向本轮（§2），其余语义完全不变；`run-02` 的执行计划 `build/three-role-live/run-02/plan/run-02-execution-plan.md` 仍是未改动部分的完整依据。

---

## 2. 绝对路径表（本轮）

| 用途 | 绝对路径 | 在 Git 仓库内 |
|---|---|---|
| 授权临时根（本轮一切外部产物） | `{{HOME_WIN}}\AppData\Local\Temp\opencode\maef-run-02r2` | 否 |
| 合成 fixture（会话工作目录） | `…\maef-run-02r2\project` | 否 |
| 隔离实例配置目录（`scope.global_config_dir`） | `…\maef-run-02r2\instance-data\config\opencode` | 否 |
| 隔离实例数据/状态/缓存 | `…\maef-run-02r2\instance-data\{data,state,cache}` | 否 |
| 隔离实例数据库 | `…\maef-run-02r2\instance-data\opencode.db` | 否 |
| 最小 provider 配置文件 | `…\maef-run-02r2\instance-data\config\opencode\opencode.json` | 否 |
| 隔离家目录（运行时找全局配置/插件/技能的地方） | `…\maef-run-02r2\instance-data\home` | 否 |
| 运行配置 | `{{REPO_ROOT_WIN}}\build\three-role-live\run-02r2\config\work-loop.config.json` | 是（`build/` 已忽略） |
| 运行账本（只读留证） | `{{REPO_ROOT_WIN}}\build\three-role-live\run-02r2\run\work-loop.db` | 是（`*.db` 已忽略） |
| Core 数据目录 / 发现记录 | `{{REPO_ROOT_WIN}}\build\three-role-live\run-02r2\core-data` / `…\run\core.json` | 是（忽略） |
| 角色底座（唯一正式资产） | `{{REPO_ROOT_WIN}}\policies\coding-team.json` | 是（**只读**） |
| 协议 schema（只读） | `{{REPO_ROOT_WIN}}\schemas` | 是（**只读**） |
| 原生安装物 | `{{HOME_WIN}}\AppData\Roaming\npm\node_modules\@opencode\cli\bin\opencode.exe` | 否 |
| 执行器（任务专用） | `{{REPO_ROOT_WIN}}\scripts\three-role-run-02\` | 是（源码） |
| 端口 | 实例 `127.0.0.1:52021` / Core `127.0.0.1:52111` / 用户日常服务 `127.0.0.1:28894`（只观察） | — |
| **本轮**唯一一次尝试的账本（独占创建、**永不删除**） | `{{HOME_WIN}}\AppData\Local\Temp\opencode\maef-run-02r2\attempt-ledger\run-02r2-attempt.json` | 否 |
| **旧轮次**（保留、只读） | `…\maef-run-02\`、`build\three-role-live\run-02\`、`…\maef-run-02\attempt-ledger\run-02-attempt.json`（已消费） | 部分 |

> `build/` 与 `*.db` 在 `.gitignore` 内 ⇒ 运行产物不会进入 Git；仓库内不产生任何 Git 写入。

---

## 3. 与 run-02 的差异（**只有路径与标识**）

| 项 | run-02（保留） | run-02r2（本轮） |
|---|---|---|
| 标识 / 批准 scope | `run-02` | `run-02r2` |
| 授权临时根 | `…\maef-run-02` | `…\maef-run-02r2` |
| 尝试账本 | `…\maef-run-02\attempt-ledger\run-02-attempt.json`（**已消费**） | `…\maef-run-02r2\attempt-ledger\run-02r2-attempt.json`（**未预留**） |
| 材料目录 | `build/three-role-live/run-02/` | `build/three-role-live/run-02r2/` |
| 工作库 / 证据目录 / Core 数据目录 | `…\run-02\{run,evidence,core-data}` | `…\run-02r2\{run,evidence,core-data}` |
| `run_dir` / `core_data_dir` / 发现记录 | `…\run-02\run` / `…\run-02\core-data` | `…\run-02r2\run` / `…\run-02r2\core-data` |
| 团队键 / 任务号 / 项目号 | `three-role-live-run-02` / `three-role-live-02` / `three-role-live-fixture-02` | `three-role-live-run-02r2` / `three-role-live-02r2` / `three-role-live-fixture-02r2` |
| 证据文件名 / schema | `run-02-execution-<时间戳>.json` / `maef.run-02.execution.v1` | `run-02r2-execution-<时间戳>.json` / `maef.run-02r2.execution.v1` |
| 端口 / 模型 / 预算 / 墙钟 / 请求超时 | `52021` / `52111` / `minimax-cn-coding-plan-go` / `MiniMax-M2.7-highspeed` / `9` / `900000` / `60000` | **相同**（端口在运行时探测，占用即拒绝） |
| 接受依据（来源判定） | 分类即信任 | **固定原生契约 / 人工按名批准 / 被钉住的安装物持有注册地址**（§4） |
| 文档归属 | 目录内即借用整份声明 | **与具体获批文件严格对应**（§4） |

模型、任务正文与三条业务事实**完全不变**（只把任务号改为 `three-role-live-02r2`），三角色统一使用 GO 套餐。

---

## 4. 来源观测并入本次获批实例（不另开诊断实例）

上一轮报告里「另开一个最小无模型诊断实例」的请求**已被本方案取代**：来源观测在**下一次同一个获批实例**里完成，**不另开**诊断实例，也不消耗第二次批准。

**并入的观测点**（宿主在首条 prompt 之前只读采集，随证据留存）：

1. `/api/skill` 每个条目的 `path` **原样留存**（不做归一化、不做脱敏以外的改写）与**类别计数**（`runtime-embedded` / `runtime-installation` / `approved-root` / `unapproved` / `unknown`）；
2. `/api/plugin` 每个条目的 `source` 字段与 `source.type === "builtin"` 的判定结果；
3. `/api/config` 每个文档的 `path` 与**归属结果**（对应到哪个获批文件 / 因何被拒）；
4. `/api/config` 中 provider 凭据投影的形状：**原始声明**（`{env:…}` 引用）还是**展开后的值**（两者都不记录值本身，只记录形状）。

**门槛**：来源不满足原门禁，就**不发提示**——即宿主在核对失败时按既有设计失败关闭（`FORBIDDEN`，零 run 行 / 零派发 / 零 prompt），而不是先跑一轮再报错。

**已知的口径更正**（不得在报告里写成别的意思）：

- `IS-04`/`IS-13` 的**原生展开语义仍未实测**：不能写成「误报已证实」，也不能写成「展开值一定违规」。
- 旧批准是**已消费且材料摘要失配**，不是「当前已经时间过期」。
- 技能总数：用户全局 npm 包 `@qingchencloud/openclaw-zh`（`2026.3.13-zh.1`）内的 `SKILL.md` 共 **64** 个 = `skills/` **53** + `extensions/` **10** + 嵌套 `node_modules` **1**；此前「53 + 8 = 61」是**误算**。**数量接近不构成来源证据**，61 项技能的逐项来源仍为 `unknown`。
- 家目录测试**只证明环境变量构造**，不能宣称真实原生发现已完全隔离。

---

## 5. 预算、失败即停、退出核验、证据保留

### 5.1 预算

`budget = 9` = 成功路径 5 次派发 + **一轮完整返工 4 次**。不覆盖两轮返工（需 13 次）。

### 5.2 单实例规则

一次批准只允许启动 **1 个**实例进程；实例异常退出或需要重启 ⇒ **停止并交回**，不自动重启。

### 5.3 停点（代码事实）

指令来源核对唯一位于 `ensureTeam` 成功之后、`service.start` 之前（`packages/maef-cli/src/work-loop-commands.ts` 的 `checkInstructionSourcesOfRun`）。失败 ⇒ 抛 `FORBIDDEN`：

- **零** run 行、**零**派发、**零**宿主 prompt、**零**模型请求、**零**预算消耗；
- **三个会话与 `work-loop.db` 文件已经存在**（会话创建是核对的前置条件）——必须**分别**如实记录。

模型回读核对（`verifyTeamModels`）同样位于任何 run 行、派发与宿主 prompt **之前**。

### 5.4 失败即停

包核对不通过 / 无批准 / 批准不完整 / 唯一尝试已被预留 / 账本路径链有链接 / 安装物摘要不符 / 端口被占 / 目标目录属于上一轮 / 凭据缺失 / 实例启动失败 / 就绪门禁超时 / 12 项范围检查不过 / **指令来源核对不通过** / **模型回读不一致** / 运行中 `paused` / 预算或墙钟耗尽 / 角色报告结构非法 ⇒ 全部**停止交回**：不重跑、不换模型、不扩预算、不结束别人的进程、不删除旧目录与旧证据。

### 5.5 退出与核验（执行器的 `finally`）

1. 分别停止**自建**的 work loop 子进程、Core 子进程与原生实例；身份核对用 **OS 报告的进程出生时间**，读不到或不一致 ⇒ **不杀**，如实登记清理失败。
2. 用户日常服务 `28894` 的进程**绝不**结束。
3. 核验 `52111` 与 `52021` **都已释放**。
4. 核验用户日常服务 `28894` 的监听进程 id 前后一致（只观察）。
5. 脱敏：本轮产物的**每一个字符串**（含键名、含子进程 stdout/stderr）都按口令与凭据值替换；写入前再做一次**更严的字节扫描**，命中即**不写文件、不返回载荷**。

### 5.6 证据保留

| 证据 | 位置 |
|---|---|
| run-01 的全部证据（冻结、只读） | `build/three-role-live/run-01/` |
| **run-02 的目录、批准、数据库、会话、证据（保留、只读）** | `build/three-role-live/run-02/` |
| **run-02 的临时根与已消费账本（保留、只读）** | `{{HOME_WIN}}\AppData\Local\Temp\opencode\maef-run-02\` |
| 本轮运行包 | `build/three-role-live/run-02r2/{config,instance-config,fixture,tasks,examples,plan}/` |
| 本轮执行的证据（**新文件，不覆盖**） | `build/three-role-live/run-02r2/evidence/run-02r2-execution-<时间戳>.json` |
| 本轮运行账本（只读提取） | `build/three-role-live/run-02r2/run/work-loop.db` |
| 事实报告 | `docs/reviews/MAEF-three-role-live-run-02r2-result.md`（跑完后再写） |

> **24 小时是批准的时效，不是删除期限**：证据保留到独立复核完成。

---

## 6. 残余风险（如实登记，不得写成已解决）

| # | 残余 | 说明 |
|---|---|---|
| R-1 | **非 OS 隔离** | 实例以用户身份运行；`deny_all` 只约束**角色工具通道**。对应 `R-FIX-01`。 |
| R-2 | **实例自带默认载体可能触发失败关闭** | 若真实实例的 `/api/config` 文档自带非空的原生默认，当前策略会在发首条 prompt 前**拒绝运行**。这是设计上的失败关闭，不是误报。 |
| R-3 | **无法前置取得最终指令快照** | 上下文在组装 prompt 时才生成；首条 prompt 前拿不到服务端最终快照。 |
| R-4 | **依赖限定风险** | `security` 门禁已知失败（依赖审计：`picomatch` ReDoS / `minimatch` DoS，HEAD 既有）。本包未新增依赖、未升级依赖、未改门禁规则。对应限定例外 `R-FIX-04`，由负责人书面接受。 |
| R-5 | **`goal` 插件的默认启用性未完全静态闭合** | 已保守纳入候选集。 |
| R-6 | **真实模型不保证给出合格成果** | 成果只交标题是**测试结果**，按有限预算与证据处理。 |
| R-7 | **本机 Node 的目录删除被环境拦截** | 本机 `fs.rmSync` 的删除不生效。执行器**从不删除目录**：已存在的运行目录一律保留并拒绝在其上运行。 |
| R-8 | **路径核对与写入之间仍有竞态（TOCTOU）** | 未消除该窗口。 |
| R-9 | **本包只经离线与替身验证** | 真实实例路径未经真实运行验证。对应 `R-FIX-08`。 |
| R-10 | **进程身份核对依赖 OS 出生时间可读** | 读不到时**不杀**并登记清理失败。 |
| R-11 | **上一轮 61 项技能的逐项来源仍为 `unknown`** | 只做**只读取证**与合成分类；`/api/skill` 的契约只给 `path`，来源只能靠 `path` 推断，须由**本次真实运行**读回 `path` 才能确认。**未确认前不得标为内置或加白名单**。 |
| R-12 | **`/api/config` 的凭据投影语义（原始声明 vs 展开值）仍需真实运行确认** | 本轮的门禁对**已对应**的文档按已核实原生语义解释展开值，对**未对应**的文档一律拒绝；哪条路径在 2.3.0 真实生效仍需读回确认。 |
| R-13 | **来源判定的三条依据在本轮首次同时生效** | ①固定原生契约、②人工按名批准、③被钉住的安装物持有注册地址；其中③依赖安装物字节**确实含有** `skill://<name>/SKILL.md` 形式的注册地址。若真实安装物不含该形式的地址，则**所有**技能条目都会被拒绝，本轮将在发首条 prompt 前失败关闭——这是**设计上的失败关闭**，不是缺陷，但必须如实登记。 |

---

## 7. 本轮的离线验证（未启动任何真实实例）

| 检查 | 方式 | 结果 |
|---|---|---|
| 执行器语法 | `node --check`（入口与 7 个模块） | 通过 |
| 包静态核对 | `node scripts/three-role-run-02/run-02.mjs --mode plan` | 退出码 `0`，无偏差项；打印 `package_digest` 与 `scope_facts`（见本轮收口报告 §5） |
| 合成反例与正例 | `npx vitest run packages/maef-adapter-opencode/tests/instruction-attribution.test.ts packages/maef-adapter-opencode/tests/instruction-policy.test.ts packages/maef-cli/tests/instruction-sources.test.ts tests/integration/work-loop-cli.test.ts` | 通过（含未证明的 skill URI、程序旁的未核验技能文件、同名不同来源、无来源文档＋同名 provider＋另一份字面凭据、批准目录内的另一份未批准文档，以及各条合法正例） |
| 全量测试 | `npx vitest run` | 50 文件 / 908 通过 / 1 跳过 / 0 失败 |
| 类型与 lint | `pnpm run build`（`tsc -b tsconfig.build.json`）；`pnpm run lint` | 退出码均为 `0` |
| 包校验与门禁 | `python scripts/validate-kit.py`；`pnpm run security` | `validate-kit` 0（13/13/108/17/17）；**`security` 1**，失败项**只有**依赖审计（HEAD 既有） |

> 这些是**本地静态与替身**结果。真实实例、真实 Session、真实模型、真实凭据读取均为 **0**；`/api/config`、`/api/skill`、`/api/plugin`、套餐扣减等动态事实仍为**未知**，只能由**下一次获批的真实运行**读回。
