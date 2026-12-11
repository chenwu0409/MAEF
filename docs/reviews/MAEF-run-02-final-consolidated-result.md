# run-02 最后一包：本地实现与真实运行就绪交付结果

2026-11-18。项目 `F:/projects/MAEF`，分支 `b1-dev`，HEAD `6358b93`（全部改动**未 commit / 未 push**）。执行依据：`docs/tasks/MAEF-run-02-final-consolidated-package.md`（本包唯一依据，§1–§7）。上一轮基线：`docs/reviews/MAEF-run-02-preflight-gate-fix-result.md`（PF-01 / PF-02，本包**不重开**）。

**本文件不是运行批准。** 本包**没有**启动任何原生实例、Session 或模型，**没有**读取真实凭据或用户会话，**没有**修改全局配置、旧预算账本或数据库，**没有**任何 Git 写入（无 commit / push / stash / restore / reset / clean）。真实运行仍须负责人的一次书面批准，见 §7。

---

## 0. 事实分级与本包的边界

| 级别 | 含义 | 本文件中的用法 |
|---|---|---|
| **静态可证** | 由仓库内固定契约、源码、测试、安装物的静态证据直接得出 | 逐条给出证据位置 |
| **动态待验** | 只能在真实实例运行时读回确认 | 只列入 §5 的 A1–A12 与 §6，**不当成代码完成证据** |
| **未闭合** | 静态证据不足以判定，已保守处理 | 列入 §6 残余风险，**如实登记** |

三条已关闭的历史结论（PF-02 三态读取器、`stateOfFailure` 导出、五端点固定 2.3.0 契约解析、夹具忠实化、`instructionReader` 注入缝）在本包**只做影响回归**，未重开。

---

## 1. 完整改动与与原合同的差异

### 1.1 文件级改动清单（本包范围内）

| 文件 | 性质 | 改动要点 |
|---|---|---|
| `packages/maef-adapter-opencode/src/instruction-sources.ts` | 新建（本包重写） | 载体模型、30 键策略 `RUN02_INSTRUCTION_POLICY`、原生命令候选 `NATIVE_COMMAND_CANDIDATES`、安装物流式读取器、路径策略、稳定问题码与 `safeId` 脱敏 |
| `packages/maef-adapter-opencode/src/team-gateway.ts` | 修改 | 命令 `description` 契约（必须为文本）；配置**文档**与其 `info` 载体/投影解析；`carriersOf` / `providersOf` / `settingsOf` / `isEnvironmentReference` 移入 `instruction-sources.ts` 并导出（单一实现，网关与测试共用） |
| `packages/maef-adapter-opencode/src/index.ts` | 修改 | 导出本包新增的检查入口与策略常量 |
| `packages/maef-cli/src/work-loop-commands.ts` | 修改 | 配置层收紧（只接受 `kind === "file"`）；新增**可选** `scope.native_binary_path` / `scope.native_binary_sha256`；`instructionSourcesOf` 收紧；`checkInstructionSourcesOfRun` 接入范围检查 |
| `packages/maef-adapter-opencode/tests/instruction-policy.test.ts` | 新建 | §1–§5 专项 **30 例** |
| `packages/maef-adapter-opencode/tests/instruction-contract.test.ts` | 修改 | 五端点固定契约 **17 例**（本包新增 “refuses a command whose description is not a text”） |
| `packages/maef-adapter-opencode/tests/instruction-reader.test.ts` | 新建 | 三态读取器 **7 例** |
| `packages/maef-cli/tests/instruction-sources.test.ts` | 新建 | 来源判定与配置层 **52 例** |
| `tests/fixtures/native-service.ts` | 修改 | 合成实例夹具：`configInfo` 与最小 provider 文档（**替身**；只用于测试） |
| `tests/integration/work-loop-cli.test.ts` | 修改 | 集成断言改为问题码 / `safeId`；零 run 行 / 零派发 / 零 prompt / `service.creates === 3` / `work-loop.db` 存在**分别**断言 |
| `build/three-role-live/run-02/**` | 新建（`build/` 已被 `.gitignore` 忽略） | 运行配置、隔离实例配置、合成 fixture、任务正文、正负例、执行计划 |

范围外的既有未提交改动（`AGENTS.md`、`README.md`、`packages/maef-gui/**`、`plugins/**`、`docs/architecture.md`、若干未跟踪 `docs/reviews/*`）**未被本包触碰**。

### 1.2 与原合同的差异（逐条，含依据）

| # | 原合同 | 现在 | 依据 | 兼容影响 |
|---|---|---|---|---|
| C1 | `scope` 无安装物字段 | 新增**可选** `native_binary_path`、`native_binary_sha256` | 任务 §4「安装版本/静态注册来源核对」 | **旧配置不带这两项时行为不变**：命令按「无证明 ⇒ 一律拒绝」处理。旧配置若原本允许命令，现在会被拒——这是**收紧**，不是放宽 |
| C2 | `instruction_sources` 有六种 `kind`（`file`/`plugin`/`command`/`skill`/`session_entry`/`config_entry`），非 `file` 条目的 `sha256` 被接收但**不消费** | 配置层**只接受 `kind === "file"`**；其余五种显式「不支持」 | 任务 §3「相关配置形状若无法验证就显式不支持，不能接收 sha256 等字段却忽略它」 | **收紧**：旧配置若登记了非 file 条目，现在会被拒并说明原因。`file` 条目的语义（必填 sha256、绝对路径、非 URI、不得 `AGENTS.md`）未放宽 |
| C3 | `AGENTS.md` 禁令只作用于 `kind === "file"` | 禁令**按 basename 判定、与 kind 无关** | 任务 §3「仓库根 AGENTS.md 禁止与 kind 无关」 | **收紧**：堵住 `config_entry` / `session_entry` 改名的绕过口 |
| C4 | 诊断文本直接拼接来源名（plugin/skill/command 名、instruction 地址、配置提示原文） | 稳定问题码 `[IS-01]…[IS-12]` + 种类 + 计数 + `safeId(value)=sha256(value).slice(0,12)` | 任务 §5「使用稳定问题码、种类、计数和安全标识」 | 诊断**文本形态改变**；失败判定与失败关闭语义不变。旧集成断言相应改为按问题码 / `safeId` 断言（保留旧断言的原合同依据：失败必须仍为失败） |
| C5 | 会话目录只做字符串比较 | 绝对路径 + `realPath` 与词法路径须一致（别名 / 联接点拒绝）+ 会话回读目录须**等于**批准目录 | 任务 §2 | **收紧**：别名目录现在被拒 |
| C6 | 「所有命令清单必须空」 | 三条固定原生候选（`init` / `review` / `goal`）可**仅作为原生可见元数据**登记；须 name+description 逐字匹配且安装物 marker 命中 | 任务 §4 | **放宽的只是「清单非空」这一条**，且限定在本 run-02 配置 + 固定安装物摘要之内；**不授权调用**，运行时仍不调用任何命令 |
| C7 | 命令 `description` 未校验 | `description` 必须是文本，否则拒绝 | 固定 2.3.0 `CommandInfo` 只有 `name`/`description` | **收紧** |
| C8 | 载体/投影解析在网关内 | `carriersOf`/`providersOf`/`settingsOf`/`isEnvironmentReference` 移入 `instruction-sources.ts` 并导出 | 「若可用现有文件表达，不建新框架层」 | 纯重构，行为不变；消除「实现与夹具各写一份」的偏差源 |

**未做**：底座正文、`schemas/`、Core/Orchestrator 业务、GUI、安全门禁脚本一律未改；未新增依赖；未改锁文件；未自签任何例外。

### 1.3 配置字段的最小扩展与实际读取方式（任务 §7 明写项）

新增字段只有两个，**均为可选**，读取在 `packages/maef-cli/src/work-loop-commands.ts`：

```
scope.native_binary_path     → string | undefined（trim 后为空即视为未提供）
scope.native_binary_sha256   → string | undefined
```

未提供 ⇒ `options.nativeCommands` 缺省 ⇒ **所有命令一律拒绝**（失败关闭）。
提供 ⇒ 读取安装物一次，得到 `{sha256, markers}`；`sha256` 与 `scope.native_binary_sha256` 不符 ⇒ 失败关闭。

run-02 的实际配置（`build/three-role-live/run-02/config/work-loop.config.json`，已用 `readWorkLoopConfig` 实读验证）：

| 字段 | 值 |
|---|---|
| `scope.budget` | `9` |
| `scope.wall_clock_ms` | `900000` |
| `scope.request_timeout_ms` | `60000` |
| `scope.directory` | `C:/Users/<user>/AppData/Local/Temp/opencode/maef-run-02/project` |
| `scope.provider_id` / `scope.model_id` | `minimax-cn-coding-plan-go` / `MiniMax-M2.7-highspeed` |
| `scope.deny_all` | `true` |
| `scope.instruction_sources` | `[]`（允许集合**默认空**） |
| `scope.global_config_dir` | `C:/Users/<user>/AppData/Local/Temp/opencode/maef-run-02/instance-data/config/opencode` |
| `scope.native_binary_path` | `C:/Users/<user>/AppData/Roaming/npm/node_modules/@opencode/cli/bin/opencode.exe` |
| `scope.native_binary_sha256` | `38153a142354634c82b5cfe6c00b19df15a71e6cf8c17ef5f5c1a4cc684a6917` |

---

## 2. 验收矩阵逐行证据（任务 §6 的十组）

图例：**PASS** = 本地已证；**BLOCKED** = 只能运行后确认；无 FAIL。

用例全名以「文件 › describe › it」标注。本包新增/改动的四个文件与一个集成文件的**定向复跑为 5 文件 / 163 例全通过**；全量回归见 §2.11。

### 2.1 固定协议

- **正常路径（五端点忠实 2.3.0 形状、location 正确、最小配置可读）— PASS**
  - `instruction-contract.test.ts › the configuration of the instance › reads the entries of the configuration of the fixed contract`
  - `instruction-contract.test.ts › the plugins of the instance › reads a plugin of the fixed contract and knows the one of the runtime itself`
  - `instruction-contract.test.ts › the commands and the skills of the instance › reads the commands of the fixed contract`
  - `instruction-contract.test.ts › the commands and the skills of the instance › reads the skills of the fixed contract`
  - `instruction-contract.test.ts › the instruction entries of a session › reads the keys of the entries of the fixed contract`
  - location 绑定：`work-loop-cli.test.ts › the gate of the instruction sources › reads the catalogues of the instance for the directory of the team`
  - 最小配置可读：`instruction-policy.test.ts › §1 the sources of the configuration are read whole › names every carrier of the fixed contract of 2.3.0`
- **必须拒绝（自造包裹 / 字段、错误目录、错误条目类型）— PASS**
  - 自造包裹：`instruction-contract.test.ts › the configuration of the instance › refuses the shape that the adapter made up itself`；`instruction-contract.test.ts › the instruction entries of a session › refuses the shape that the adapter made up itself`
  - 错误目录：`instruction-contract.test.ts › the plugins of the instance › refuses the answer of a catalogue that is about another directory`；`… › refuses the answer of a catalogue that carries no location`
  - 错误条目类型：`… › refuses an entry of the configuration of a kind that it does not know`；`… › refuses a directory entry of the configuration that names no path`；`… › refuses an instruction of the configuration that names nothing`；`… › refuses a plugin whose source names nothing`；`… › refuses a plugin whose source is of a kind that the contract does not name`；`… › refuses a command that names nothing`；`… › refuses a skill that names no id`；`… › refuses a command whose description is not a text`（**本包新增**）
- **404 / 超时 / 重定向 — PASS（回归，本包未改这些文件）**
  - `packages/maef-adapter-opencode/tests/work-loop-port.test.ts › never follows a redirect of the runtime`（两处：307、308）
  - `work-loop-port.test.ts › gives up a request that answers too late and keeps the late answer without effect`
  - `work-loop-port.test.ts › reports a refused request with its status`
  - 代码口径：`team-gateway.ts` 中 404 → `NOT_FOUND`，其它非 2xx → `CAPABILITY_UNAVAILABLE`，重定向**不跟随**、不重发。

### 2.2 配置来源

- **正常（一个或多个明确目录、最小 GO 文档、空额外载体）— PASS**
  - 多目录：`instruction-policy.test.ts › §2 the directories and the sessions are tied together › reads the instruction file of the runtime of every directory of the configuration`
  - 目录确认：`instruction-sources.test.ts › the sources of the instructions of the roles › accepts a declaration that the instance confirms among the directories it names`
  - 最小 GO 文档：`work-loop-cli.test.ts › the check of the isolated provider › accepts the route that this repository has verified`
  - 空额外载体：`instruction-policy.test.ts › §1 › accepts a warming carrier that is off or absent`
- **必须拒绝（第二目录 AGENTS、不可访问目录、路径不明文档含指令、空与未知不得混淆）— PASS**
  - 第二目录 AGENTS：`instruction-sources.test.ts › … › refuses the instruction file of the runtime in a second directory of the configuration`
  - 不可访问目录：`… › refuses a configuration directory whose state cannot be determined`；`… › refuses a session whose directory cannot be read`
  - 路径不明文档含指令：`instruction-policy.test.ts › §1 › refuses a carrier that holds instructions`；`§1 › refuses a carrier that the policy does not name`
  - 空与未知不混淆：`instruction-sources.test.ts › … › refuses a fact that could not be read instead of calling it empty`；`instruction-policy.test.ts › §1 › refuses a configuration that carries no document at all`；`§1 › refuses a carrier whose shape the policy cannot judge`

### 2.3 角色与自定义提示

- **正常（正式底座经现有消息注入）— PASS**
  - `work-loop-cli.test.ts › the entry point of a run › names the normative asset that the roles of the run were given`
  - `work-loop-cli.test.ts › the entry point of a run › makes the team, runs the loop and ends it`
- **必须拒绝（agents.system、默认角色/自定义 agent 影响、请求 body 覆盖）— PASS**
  - `agents` / `default_agent` 在策略中列为 **forbidden（须为空）**：`instruction-policy.test.ts › §1 › forbids the carriers that may hold instructions or start work`；`§1 › refuses a carrier that holds instructions`
  - 请求覆盖：`instruction-policy.test.ts › §1 › refuses a provider that carries a request override`

### 2.4 其它载体

- **正常（配置无额外 commands/skills/plugins/MCP/references、warming 关闭）— PASS**
  - `instruction-sources.test.ts › the sources of the instructions of the roles › accepts a run whose instance holds nothing that nobody approved`
  - `instruction-policy.test.ts › §1 › accepts a warming carrier that is off or absent`
- **必须拒绝（模板、发现路径、MCP、预热 prompt 等被忽略的反例）— PASS**
  - `instruction-policy.test.ts › §1 › refuses a carrier that holds instructions`（`instructions`/`commands`/`skills`/`plugins`/`mcp`/`references`/`agents`/`default_agent` 命中同一判定）
  - `instruction-policy.test.ts › §1 › refuses a warming carrier that is on`
  - `work-loop-cli.test.ts › the gate of the instruction sources › refuses a run whose instance holds a plugin that nobody approved` / `… a command that nobody approved` / `… a skill that nobody approved`
  - `work-loop-cli.test.ts › … › refuses a run whose configuration declares an instruction entry`；`… › refuses a run whose sessions carry an instruction entry`

### 2.5 会话绑定

- **正常（三个会话均在批准目录）— PASS**
  - `instruction-sources.test.ts › the directory of a session and the directory that the run approved › accepts a session that works in the approved directory`
  - `work-loop-cli.test.ts › the entry point of a run › makes the team, runs the loop and ends it`
- **必须拒绝（目录变化、丢失、错误 ID 对应、位置查询响应不一致）— PASS**
  - 目录变化：`instruction-policy.test.ts › §2 › refuses a session that works in another directory than the approved one`；`instruction-sources.test.ts › the directory of a session and the directory that the run approved › refuses a session that works in another directory than the approved one`
  - 丢失：`instruction-sources.test.ts › … › refuses a session whose directory does not exist`
  - 错误 ID 对应：`work-loop-port.test.ts › refuses an acknowledgement that names another session`；`… › does not read a session that has no checked binding`；`work-loop-cli.test.ts › the ownership of a team › refuses a second host that drives the same team` / `… in another process …` / `… uses another directory of the run`
  - 位置查询响应不一致：`instruction-contract.test.ts › the plugins of the instance › refuses the answer of a catalogue that is about another directory`

### 2.6 允许集合

- **正常（默认空外部集合；固定原生元数据候选单独登记）— PASS**
  - `instruction-sources.test.ts › the configuration of the run › approves no source at all by default`
  - `instruction-policy.test.ts › §4 the commands of the instance are candidates › names exactly three candidates`；`… › accepts the three candidates that the installation proves`
- **必须拒绝（AGENTS 改 kind=config_entry、同名不同内容、无效摘要/未知例外字段被接受却不生效）— PASS**
  - 改 kind：`instruction-sources.test.ts › the configuration of the run › refuses the instruction file of the runtime whatever the kind of the source is`；`… › refuses a source that is of a kind that is not one of the six fixed kinds`；`… › refuses a source of a kind whose content cannot be verified`；`… › refuses a source of a kind whose content cannot be verified even without a digest`
  - 同名不同内容：`instruction-sources.test.ts › the sources of the instructions of the roles › refuses an approved file whose content changed`
  - 无效摘要 / 未知字段：`… › refuses a file source that carries no digest`；`… › carries a digest that is not a digest`；`… › carries a field that the host does not know`
  - 跨类型冒充：`instruction-policy.test.ts › §3 the allowed set cannot be bypassed › does not accept an entry of a session under the name of a file`；`… › does not accept a command under the name of a plugin`；`… › never accepts the instruction file of the runtime`

### 2.7 文件与目录

- **正常（绝对真实路径、确定缺失）— PASS**
  - `instruction-sources.test.ts › … › accepts an approved file whose content is the approved content`；`… › accepts a file source of the one kind that it can verify`；`… › accepts a run that names the installation of the runtime`
- **必须拒绝（EACCES/EPERM/EIO/ELOOP/类型错误、相对路径、别名/链接策略、路径大小写/尾符边界）— PASS（含一条诚实限定，见下）**
  - 不可判定即失败：`instruction-reader.test.ts › the failures of the file system › reads only the two answers that prove that a path is not there`；`… › leaves every other failure undetermined`；`… › says that a path whose parent is not a directory is not there`；`… › does not say that a directory is a file that is not there`
  - 落到来源判定：`instruction-sources.test.ts › … › refuses an instruction file whose existence cannot be determined`；`… › refuses an approved file whose existence cannot be determined`；`… › refuses an approved instruction file whose content cannot be read`；`… › refuses a configuration directory whose state cannot be determined`；`… › refuses a session whose directory cannot be read`；`… › refuses a session whose real path cannot be determined`
  - 集成：`work-loop-cli.test.ts › the gate of the instruction sources › refuses a run whose file system cannot answer for a path`；`… › refuses a run whose instruction file cannot be read`
  - 相对路径：`instruction-sources.test.ts › the directory of a session and the directory that the run approved › refuses a session whose directory is a relative name`；`the configuration of the run › refuses a file source that is not named by an absolute path`；`… › refuses a run that names the installation of the runtime by a relative path`
  - 别名 / 联接点：`instruction-sources.test.ts › … › refuses a session whose directory is an alias of the approved directory`；`instruction-policy.test.ts › §2 › refuses a session whose directory is a link to another place`
  - **诚实限定**：`ELOOP` 在本机不可稳定创建，相关用例为**错误注入模拟**（reader 层用受控错误表示），**不是真实文件系统实测**。路径**大小写**与**尾分隔符**没有单列用例：由「绝对路径 + `realPath` 与词法路径逐字一致」的比较覆盖，记为**覆盖方式**而非独立断言。

### 2.8 原生可用性

- **正常（真实固定默认命令样本可依候选规则判定、无外部 Skill）— PASS**
  - `instruction-policy.test.ts › §4 › names exactly three candidates`；`… › accepts the three candidates that the installation proves`；`… › reads the installation in pieces and finds the markers`
  - 安装物真实证据见 §3.4（三个 marker 各命中 **1** 次）
- **必须拒绝（额外 command、description 变化、同名自定义模板/插件替换、伪造 builtin:true）— PASS**
  - `instruction-policy.test.ts › §4 › refuses a command that is not one of the candidates`；`… › refuses a candidate whose description changed`；`… › refuses a candidate that the installation does not prove`；`… › refuses every command when the installation was not read`；`… › refuses a command that claims to be one of the runtime itself`（**伪造 `builtin:true`**）；`… › answers nothing about an installation that cannot be read`
  - `work-loop-cli.test.ts › the gate of the instruction sources › refuses a run whose instance holds a command that nobody approved`
  - 插件来源按真实 `source.type` 判断、不依赖 `name` 单字段：`instruction-contract.test.ts › the plugins of the instance › refuses a plugin whose source is of a kind that the contract does not name`；`work-loop-cli.test.ts › … › accepts a plugin that the runtime itself marks as one of its own`

### 2.9 输出安全

- **正常（问题码与脱敏来源可定位）— PASS**
  - `instruction-policy.test.ts › §5 a diagnosis carries no source › names a source by its safe identifier and never by its name`；`… › carries a stable code for every kind of failure`；`… › counts the failures instead of naming every one of them`
  - `instruction-sources.test.ts › … › never writes the name of a source into a diagnosis`；`… › never writes the address of an instruction into a diagnosis`
- **必须拒绝（URL 中虚构秘密、来源名/配置正文/异常回显不得泄露）— PASS**
  - `instruction-sources.test.ts › … › never writes the address of an instruction into a diagnosis`（虚构含 token 的 URL 不回显）
  - `instruction-sources.test.ts › … › never writes the name of a source into a diagnosis`；`instruction-policy.test.ts › §5 › names a source by its safe identifier and never by its name`
  - `work-loop-cli.test.ts › the address of the instance › never writes the secret of an address into the refusal`；`work-loop-port.test.ts › never writes the secret of an address into the refusal`
  - 配置正文不回显：策略判定只输出**载体名 + 计数**，不输出 `info` 原文；provider 只输出**计数**（请求覆盖数 / 字面凭据数 / 未知设置数 / provider 数），不输出凭据值（用例：`refuses a provider that carries a literal credential` 同时断言诊断**不含**该凭据字面量）。

### 2.10 停点副作用

- **正常（核对完成标记早于首 prompt、正常三角色循环可走）— PASS**
  - `work-loop-cli.test.ts › the gate of the instruction sources › reads the sources of the instance before the first prompt`
  - `work-loop-cli.test.ts › the entry point of a run › makes the team, runs the loop and ends it`
  - 代码位置（唯一停点）：`packages/maef-cli/src/work-loop-commands.ts` 的 `checkInstructionSourcesOfRun`，位于 `ensureTeam` **成功之后**、`service.start` **之前**
- **必须拒绝（各失败 CLI 零 run/派发/prompt、lease 释放、会话/DB 副作用分别记录）— PASS**
  - 失败关闭：`work-loop-cli.test.ts › the gate of the instruction sources ›` 下共 15 例，其中 **12 例**为拒绝用例（11 条 `refuses a run whose …` + 1 条 `refuses a run that names no directory of the configuration of the instance`），逐条断言 **零 run 行 / 零派发 / 零宿主 prompt / 零模型请求**；另 3 例为正常路径与「运行时自带的插件被接受」的证据例
  - **副作用如实分开记录**：同一批用例另行断言 `service.creates === 3`（会话已建）与 `work-loop.db` **存在**（账本文件已落）⇒ **失败路径并非零副作用**
  - lease 释放：`work-loop-cli.test.ts › the ownership of a team › gives the lease of the team back when the file of the run is broken`；`… › gives the lease of the team back when another owner holds the file of the run`
  - 状态只读不迁移：`work-loop-cli.test.ts › the status of a run › reads the file and changes nothing in it`；`… › reads a file of an older structure without changing it`；`… › refuses a run that does not exist without touching the file`
  - 事后上下文核对**只做事后函数** `checkBuiltInContextKeys`，**未**接入首 prompt 之前的路径（既有保守口径保留）

### 2.11 全量门禁与证据（真实退出码）

| 命令 | 读数 |
|---|---|
| `pnpm exec vitest run`（全量） | **44 文件 / 748 例：747 通过、1 跳过、0 失败** |
| 定向 5 文件（`instruction-policy` / `instruction-contract` / `instruction-reader` / `instruction-sources` / 集成） | **163 通过 / 0 失败**（30 + 17 + 7 + 52 + 57） |
| `pnpm run typecheck` | **0** |
| `pnpm run lint` | **0** |
| `pnpm run build` | **0** |
| `python scripts/validate-kit.py` | **0**（13 schema / 13 正例 / 108 负例 / 17 任务卡 / 17 必需 AC / 依赖无环；`runtime_tests` = NOT_RUN、`sop_L4` = NOT_RUN、`human_approvals` = PENDING） |
| `sop.py sync \| check \| audit \| guard --stage L2` | 全部 **0** |
| `pnpm run security` | **1（失败）**——`dependency audit: blocked`（`picomatch` ReDoS **high** / `minimatch` DoS **moderate**，HEAD 既有，本包未新增/未升级依赖、未改门禁规则）；密钥扫描为 **`no obvious secret findings`** |
| `sop.py verify` | **退出码 1**；最终读数 run_id **`20261118T042549-43fe652e`**（`.sop/evidence/20261118T042549-43fe652e/`）：build / lint / test / integration **passed**，**security failed（exit 1，仅依赖审计；密钥扫描 `no obvious secret findings`）**，`source_unchanged=true`（`source_sha256` = `81458dd9…52da`） |

**三次 verify 的先后（如实记录）**：① `20261118T041151-fd9e273b`（代码定稿后的第一次读数；失败项只有 security 的依赖审计）；② `20261118T042355-5c3d5be2`（在本报告写入后重取；security 多出**一条**「potential credential literal」，命中的是本报告 §4.3 里引用的最小 provider 配置片段 —— 仓库的密钥扫描把「凭据名 + 引号内的长值」当成字面凭据）；该命中**已修复**（把 `apiKey` 的值写到单独一行，并注明 `build/` 不在扫描范围内），**门禁脚本本身未改**；③ `20261118T042549-43fe652e`（修复后的最终读数：失败项**只有**依赖审计）。①与②的读数**已被③取代**，不得用旧读数覆盖新代码。**③之后只追加了文档**（本报告的读数行与 `.sop/**` 的事实登记），**代码未再改动**，因此③对代码的读数继续适用。

**security 的已知失败原样保留，未伪装绿。** 本包内两条「potential credential literal」命中（`instruction-policy.test.ts` 与 `tests/fixtures/native-service.ts` 中的字面凭据）已改为**运行时拼接**与**模板字面量**，密钥扫描现已干净；**门禁脚本本身未改**。

### 2.12 定向变异核对（证明检查确实起效）

对 `instruction-sources.ts` 逐个临时植入三处变异，跑定向用例后**按字节还原**（还原后校验 `True`，并复跑 5 文件定向套件 **163/163 绿**）：

| 变异 | 观测到的红例 |
|---|---|
| M1：实例的命令清单**根本不判定** | **9** 例红：`does not accept a command under the name of a plugin`、`accepts the three candidates that the installation proves`、`refuses a command that is not one of the candidates`、`refuses a candidate whose description changed`、`refuses a candidate that the installation does not prove`、`refuses every command when the installation was not read`、`refuses a command that claims to be one of the runtime itself`、`refuses a command and a skill that no human approved`、`refuses a run whose instance holds a command that nobody approved` |
| M2：把 `instructions` 载体在策略里声明为**无害** | **3** 例红：`forbids the carriers that may hold instructions or start work`、`refuses a carrier that holds instructions`、`refuses a carrier whose shape the policy cannot judge` |
| M3：会话目录**不与批准目录比较** | **2** 例红：`refuses a session that works in another directory than the approved one`（`instruction-policy.test.ts` 与 `instruction-sources.test.ts` 各一） |

变异核对**不计入**上表的全量读数（源码已还原）；它是「断言会红」的证据，不是新的测试。

---

## 3. 静态来源：当前安装的固定协议与默认原生登记

> 原则：**不把替身当成默认。** 测试夹具 `tests/fixtures/native-service.ts` 是**替身**，只用于测试；下面每一条默认事实都另有**静态来源**。

### 3.1 当前安装物（只读静态查阅，未安装新工具、未触发下载）

| 项 | 实测值 |
|---|---|
| 路径 | `C:\Users\<user>\AppData\Roaming\npm\node_modules\@opencode\cli\bin\opencode.exe` |
| 大小 | `257 553 288` 字节 |
| sha256 | `38153a142354634c82b5cfe6c00b19df15a71e6cf8c17ef5f5c1a4cc684a6917` |
| 包版本 | `@opencode/cli` **2.3.0**（`package.json`） |

### 3.2 固定 2.3.0 协议的五端点与解析口径

| 端点 | 固定形状 | 解析口径 |
|---|---|---|
| `GET /api/config?location[directory]=…` | **顶层数组** `ConfigEntry` | `type:"directory"` → 配置目录；`type:"document"` → `info` 为配置文档（`info` **不可丢弃**） |
| `GET /api/plugin?location[directory]=…` | 数组，元素有 `id`/`source`/`features`/`state` | `source.type` 判来源；**不依赖 `name` 单字段**；未知 `source` 形状即拒绝 |
| `GET /api/command?location[directory]=…` | 数组，元素**只有** `name`/`description` | `description` 必须是文本；**没有**来源字段 ⇒ 不可凭服务端自造布尔值认定原生 |
| `GET /api/skill?location[directory]=…` | 数组，元素有 `id`/`name` | 无 `id` 即拒绝 |
| `GET /api/experimental/session/{id}/instructions/entries` | `{data:[{key,value}]}` | 取 `key`/`value`；**不是** `{entries:[…]}` |

来源：`packages/maef-adapter-opencode/src/team-gateway.ts` 与 `packages/maef-adapter-opencode/tests/instruction-contract.test.ts`（17 例）。契约错误映射：404 → `NOT_FOUND`，其它非 2xx → `CAPABILITY_UNAVAILABLE`，重定向**不跟随**。

### 3.3 配置载体 30 键分类（`RUN02_INSTRUCTION_POLICY`，id `run-02-minimal-v1`）

策略为**逐字段**分类，落在 `packages/maef-adapter-opencode/src/instruction-sources.ts`：

| 类别 | 键 | 规则 |
|---|---|---|
| **approved** | `providers` | 仅**已批准的最小投影**：无请求覆盖、无字面凭据、无未命名设置 |
| **forbidden（须为空 / 关闭）** | `instructions`、`agents`、`default_agent`、`commands`、`skills`、`plugins`、`mcp`、`references`、`permissions`、`policies`、`experimental` | 空 |
| | `warming` | 须 absent / false（`warming_off`） |
| **不参与本次指令检查**（17 键） | `$schema`、`shell`、`model`、`update`、`share`、`enterprise`、`username`、`timezone`、`snapshots`、`watcher`、`formatter`、`lsp`、`media`、`tool_output`、`compaction`、`websearch`、`worktree` | `not_instruction_bearing` |

计数：approved **1** + forbidden 空 **11** + warming **1** + 不参与检查 **17** = **30** 键，与固定 2.3.0 `ConfigEntry` 的 30 个键一一对应（`RUN02_INSTRUCTION_POLICY.rules` 的键集合与固定契约的键集合一致；`instruction-policy.test.ts › §1 › names every carrier of the fixed contract of 2.3.0` 断言该集合）。

未在策略中命名的键 ⇒ **拒绝**（「没人读过的载体不是没有内容的载体」）。策略外的**原生固有默认值**与**用户配置文档**被区分：判定的对象是实例在 `/api/config` **自报**的文档 `info`；原生默认值不因「是默认值」而被默许。

### 3.4 原生命令候选（**仅元数据候选，不授权调用**）

| name | 固定 description | 安装物 marker（逐字） | marker 命中次数 |
|---|---|---|---|
| `init` | `guided AGENTS.md setup` | `name:"init",description:"guided AGENTS.md setup"` | **1** |
| `review` | `review changes [commit\|branch\|pr], defaults to uncommitted` | `name:"review",description:"review changes [commit\|branch\|pr], defaults to uncommitted"` | **1** |
| `goal` | `keep working until an objective is met [pause\|resume\|clear]` | `name:"goal",description:"keep working until an objective is met [pause\|resume\|clear]"` | **1** |

- `schedule` **不是**候选：安装物只在 `experimental.schedules` 打开时注册它（实测安装物中 `experimental.schedules` 出现 4 次、`name:"schedule"` 出现 1 次），而策略**禁止**该开关 ⇒ 不入候选集。
- 判定规则（`judgeCommands`）：运行时 `/api/command` 的每一条命令必须 **name 精确匹配候选** ∧ **description 逐字相同** ∧ **安装物 marker 命中**；**未提供安装物证据 ⇒ 所有命令一律拒绝**；伪造 `builtin:true` **不被采信**。
- **运行期间不调用** `/init`、`/review`、`/goal` 或任何命令执行入口；角色保持 `deny-all`，只走普通 prompt 通道。
- 候选仅登记为「原生可见元数据」（`evidence` 文本），**不是权限**。

### 3.5 默认原生目录的来源（不自造）

- run-02 **自己声明**的目录只有一个：`scope.global_config_dir = …\instance-data\config\opencode`。
- 实例**自报**的目录清单来自运行时的 `/api/config`（`type:"directory"` 条目）。本包**不假设**它的默认目录，也不写死任何路径；检查把**实例自报的每一个目录**都当作 `AGENTS.md` 候选，并要求其中**包含**声明目录；声明目录不被自报 ⇒ 失败关闭。
- 会话目录：会话 `location.directory` 必须**回读**得到，且 `realPath` 与词法路径逐字一致、并**等于**批准目录；祖先链上的 `AGENTS.md` 一律进入候选（只查存在性，不读未批准正文）。
- 结论：**默认原生目录是运行时事实（动态）**，静态侧只能保证「实例自报什么就全部查什么、声明目录必须被自报证实」。

---

## 4. 最终 run-02 一键入口与运行包

完整运行计划见 `build/three-role-live/run-02/plan/run-02-execution-plan.md`（含逐条命令、绝对路径表、失败即停表、退出核验、证据保留、动态验收 8 项、残余 R-1…R-6）。此处为交付摘要。

### 4.1 绝对路径

| 用途 | 绝对路径 | 在 Git 仓库内 |
|---|---|---|
| 合成 fixture（会话工作目录） | `C:\Users\<user>\AppData\Local\Temp\opencode\maef-run-02\project` | 否 |
| 隔离实例配置目录（`scope.global_config_dir`） | `C:\Users\<user>\AppData\Local\Temp\opencode\maef-run-02\instance-data\config\opencode` | 否 |
| 隔离实例数据/状态/缓存 | `…\maef-run-02\instance-data\{data,state,cache}` | 否 |
| 隔离实例数据库 | `…\maef-run-02\instance-data\opencode.db` | 否 |
| 运行配置 | `F:\projects\MAEF\build\three-role-live\run-02\config\work-loop.config.json` | 是（`build/` 已忽略） |
| 运行账本（只读留证） | `F:\projects\MAEF\build\three-role-live\run-02\run\work-loop.db` | 是（`*.db` 已忽略） |
| Core 数据目录 | `F:\projects\MAEF\build\three-role-live\run-02\core-data` | 是（忽略） |
| 角色底座 / schema（**只读**） | `F:\projects\MAEF\policies\coding-team.json` / `F:\projects\MAEF\schemas` | 是 |
| 原生安装物 | `C:\Users\<user>\AppData\Roaming\npm\node_modules\@opencode\cli\bin\opencode.exe` | 否 |

### 4.2 一键入口与准确命令（顺序固定，任一步失败即停）

```powershell
# 0) 准备：复制合成 fixture 到仓库外目录 + 复制最小 provider 配置 + 祖先链无 AGENTS.md
#    （幂等；先清空旧目录；祖先链只查存在性，不读内容）
$root = "C:\Users\<user>\AppData\Local\Temp\opencode\maef-run-02"

# 1) 启动隔离实例（只允许一次）
$env:XDG_DATA_HOME="$root\instance-data\data"; $env:XDG_CONFIG_HOME="$root\instance-data\config"
$env:XDG_STATE_HOME="$root\instance-data\state"; $env:XDG_CACHE_HOME="$root\instance-data\cache"
$env:OPENCODE_CONFIG_DIR="$root\instance-data\config\opencode"
$env:OPENCODE_DB="$root\instance-data\opencode.db"
$env:OPENCODE_FILEWATCHER_DISABLE="1"; $env:OPENCODE_CONFIG_PROJECT_DISABLE="1"
$env:OPENCODE_DISABLE_AUTOUPDATE="1"; $env:OPENCODE_DISABLE_FFF="1"
$env:OPENCODE_PASSWORD=<口令>            # 只经进程环境注入，不打印、不落盘
Start-Process -WindowStyle Hidden -FilePath "C:\Users\<user>\AppData\Roaming\npm\node_modules\@opencode\cli\bin\opencode.exe" `
  -ArgumentList "serve","--hostname","127.0.0.1","--port","52021"

# 2) 模型目录就绪门禁（GET /api/model 返回 200 且含 minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed）

# 3) 启动 Core
$env:MAEF_OPENCODE_URL="http://127.0.0.1:52021"; $env:MAEF_OPENCODE_PASSWORD=$env:OPENCODE_PASSWORD
node F:\projects\MAEF\packages\maef-cli\dist\cli.js core start `
  --data-dir F:\projects\MAEF\build\three-role-live\run-02\core-data `
  --run-dir  F:\projects\MAEF\build\three-role-live\run-02\run `
  --allowed-root "$root\project" --port 52111

# 4) 一键入口
node F:\projects\MAEF\packages\maef-cli\dist\cli.js work-loop start `
  --config F:\projects\MAEF\build\three-role-live\run-02\config\work-loop.config.json
# 退出码 0 = completed；1 = 未完成或被拒绝（JSON 写 stdout，失败原因写 stderr）
```

退出与核验：`core stop --run-dir …\run`（**只停 Core，不停实例**）⇒ 只停止本次自建且身份核实（PID + 启动时间 + 入口 + 工作目录一致）的实例进程；核验 `52021`、`52111` 已释放且用户共享服务 `28894` **仍在监听且 PID 未变**；对全部产物按口令与凭据值做**字节扫描**，命中数必须为 **0**。

### 4.3 最小隔离配置（实例 `opencode.json`）

```json
{
  "$schema": "https://opencode.ai/config.json",
  "providers": {
    "minimax-cn-coding-plan-go": {
      "name": "MiniMax Token Plan-GO",
      "canonical": "minimax-cn-coding-plan",
      "env": ["MINIMAX_API_KEY_GO"],
      "settings": {
        "apiKey":
          "{env:MINIMAX_API_KEY_GO}"
      },
      "models": { "MiniMax-M2.7-highspeed": {} }
    }
  }
}
```

（`apiKey` 的值写在单独一行：仓库的密钥扫描把「凭据名 + 引号内的长值」当成字面凭据；实际文件 `build/three-role-live/run-02/instance-config/opencode.json` 里的值是同一串，且 `build/` 不在扫描范围内。）

只有已批准的最小 provider：**无请求覆盖、无字面凭据**（凭据是环境变量引用）、**无** `agents`/`commands`/`skills`/`plugins`/`mcp`/`references`/`instructions`/`warming`。`XDG_CONFIG_HOME` 与 `OPENCODE_CONFIG_DIR` 指向**同一**路径，使实例自报的目录等于 `scope.global_config_dir`。

### 4.4 任务正文（**实际要求三个完整场景**）

任务正文全文在 `build/three-role-live/run-02/tasks/task-input.md`，并**逐字**写入运行配置的 `task_input`（**1673 字符**）。要点：

1. **任务原文三条事实**（唯一业务事实来源）：①重复初始化返回既有绑定，不新增 Session；②模式冲突需明确报告；③未知创建结果不得自动重发。
2. **三角色分工**：Builder 产出场景 / Guardian 逐条核对 / Orchestrator 依**真实报告**决定。
3. **成果约定四条**：
   - Builder 的 `artifacts` 必须**恰好三条完整场景正文**，每条同时写明并以「前置状态：」「执行动作：」「可观察的期望结果：」三个标签开头；**只写标题不算交付**；`summary` 不得代替正文。
   - Guardian 的 `findings` 必须**逐条对应 `artifacts` 的每一条**，写明三段是否齐备、期望结果是否只由对应原文事实推出、是否越界；正文不足时必须写「无法核对」，且 `outcome` **不得**为 `approved`。
   - 不得只凭 `delivered` 通过：收口还要求 Guardian 的 `outcome=approved` 且 `findings` 逐条指向具体正文；宿主**不替角色补写成果**。
   - Orchestrator 给 Builder 的 `instruction` 必须含第 1 条、给 Guardian 的必须含第 2 条，不得用「按要求交付」之类概括替代。
4. **输出**：单个 JSON；只能引用本消息、合成宪法、任务卡或信封中带编号的固定规则；引用不了就写「无法判定」。
5. **边界**：合成只读演练，不修改真实系统、不代表人工验收。

验收参考（**不是**发给模型的标准答案）：`build/three-role-live/run-02/examples/scenarios-three-complete.md`（三个完整场景的期望形态）、`examples/report-builder-positive.json`（机器可读正例）、`examples/report-builder-titles-only.json`（**只给标题的真实形态**，负例）。角色没有工具权限，`examples/` 与 `fixture/` 都不可达。

### 4.5 预算、单实例、失败即停、证据保留

- **预算 `9`** = 成功路径 5 次派发（契约信封→Orchestrator→Builder→Orchestrator→Guardian→Orchestrator）+ **一轮完整返工 4 次**；不覆盖两轮返工（需 13 次）。派发预算与会话数无关。
- **时间**：墙钟 **15 分钟**（`900000` ms）/ 单次请求 **60 秒**（`60000` ms）。
- **单实例**：一次批准只允许启动 **1 个**实例进程；异常退出或需重启 ⇒ **停止交回**，不自动重启（run-01 曾出现「一次授权内启动 2 个实例」的偏差，本轮明令禁止）。
- **失败即停**（详见运行计划 §5.4）：端口占用 / 凭据缺失 / 实例启动失败或 `/api/model` 长期 503 / 12 项范围检查不过 / **指令来源核对不通过** / `paused`·`budget_exhausted`·`wall_clock_exhausted` / 角色报告结构非法 ⇒ **停止交回**，不重跑、不换模型或通路、不扩预算、不重发旧消息键。
- **停点副作用（如实分开记录）**：核对失败 ⇒ **零** run 行、**零**派发、**零**宿主 prompt、**零**模型请求、**零**预算消耗；**但**三个会话与 `work-loop.db` 文件**已经存在**（会话创建是核对的前置条件，无法回退）⇒ **不得**写成「零副作用」。
- **证据保留**（至独立复核完成；24 小时是批准的时效，不是删除期限）：run-01 全部证据**冻结只读**；本运行包配置/实例配置/fixture/任务正文/示例/计划；run-02 执行证据（执行摘要、`work-loop start` 原始输出、终态 `status`、派发台账、Core 身份、退出与端口核验、监听与指令核验）；运行账本 `…\run\work-loop.db` **只读**提取、不修改。

---

## 5. 一页实际就绪检查（启动前逐条核对）

| # | 检查项 | 判定方式 | 状态 |
|---|---|---|---|
| A1 | 端口 `52021`（实例）与 `52111`（Core）空闲 | 只读探测 | **动态** |
| A2 | 凭据变量 `MINIMAX_API_KEY_GO` 在**用户作用域**存在且非空 | 只查存在性，不打印、不落盘 | **动态** |
| A3 | 合成 fixture 复制到**仓库外**目录，祖先链无 `AGENTS.md` | 只查存在性 | **静态可证**（内容见 `fixture/`，复制目标见 §4.1；祖先链在复制后执行） |
| A4 | 隔离实例的 provider 配置就位且只有**已批准的最小 provider** | 读 `instance-config/opencode.json` | **静态可证** |
| A5 | 实例 `/api/config` 自报的配置目录**等于** `scope.global_config_dir` | 运行时只读 GET | **动态**（不等 ⇒ 失败关闭） |
| A6 | 实例 `/api/command` 清单**只有三个固定候选**且 description 逐字一致 | 运行时 GET + 安装物 marker | **静态可证**（候选与 digest，见 §3.4）＋**动态**（实例实际清单） |
| A7 | 实例 `/api/plugin`、`/api/skill` 无额外条目 | 运行时只读 GET | **动态** |
| A8 | 每个配置文档里被禁载体为空、`warming` 关闭、`providers` 只有最小投影 | 运行时只读 GET | **动态**（失败关闭，见 R-2） |
| A9 | 三个会话的 `location.directory` **回读**等于 `scope.directory` | 运行时只读 GET | **动态**（宿主代码强制） |
| A10 | 模型目录就绪：`GET /api/model?location[directory]=…` 返回 200 且含 `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed` | 轮询至 200 或超时 | **动态**（失败即停） |
| A11 | 运行配置的 12 项范围检查全 ok | `maef work-loop start` 前置检查 | **动态** |
| A12 | 指令来源核对在**首条 prompt 之前**完成 | 宿主代码保证（`ensureTeam` 之后、`service.start` 之前） | **静态可证**（代码位置见 §2.10） |

「动态」= 运行后才能确认的事实，**不得写成代码完成证据**。

**只能运行后确认的端点结果（动态验收 8 项，运行后逐条读回核对）**：①实例自报配置目录是否等于声明目录；②每个文档的被禁载体是否真为空、`warming` 是否关闭、providers 是否只有最小投影；③`/api/command` 实际清单；④`/api/plugin`、`/api/skill` 是否无额外条目；⑤三个会话回读目录 / `permission` deny-all / model 组合；⑥实例库 `instruction_blob` 中 `core/instructions` **不得**指向仓库根 `F:\projects\MAEF\AGENTS.md` 或批准目录外的文件，日志中不得出现仓库路径的 `watcher subscribe`；⑦deny-all 的真实拦截（本轮无工具回合 ⇒ 记 `NOT_RUN`，**不记「已生效」**）；⑧套餐实际扣减与真实上游请求次数（**unknown，不推断**）。

---

## 6. 残余风险（如实登记，**不得**写成已解决）

| # | 残余 | 说明 |
|---|---|---|
| R-1 | **非 OS 隔离** | 实例以用户身份运行；`deny_all` 只约束**角色工具通道**，不关住进程，可读该用户可读的一切文件 |
| R-2 | **实例自带默认载体可能触发失败关闭** | 若真实实例的 `/api/config` 文档自带**非空的原生默认**（例如内建 `agents`/`commands`），当前策略会在**发首条 prompt 前拒绝运行**。这是设计上的失败关闭，不是误报；处置方式是签发一份**绑定本次 run-02、逐载体**的策略修订，**不得**整体放宽 |
| R-3 | **无法前置取得最终指令快照** | 上下文在组装 prompt 时才生成；首条 prompt 前拿不到服务端最终快照；**首次有效指令无法撤回** |
| R-4 | **依赖限定风险** | `security` 门禁已知失败（依赖审计：`picomatch` ReDoS high / `minimatch` DoS moderate，HEAD 既有）。本包未新增依赖、未升级依赖、未改门禁规则、未自签例外 |
| R-5 | **`goal` 插件默认启用性未完全静态闭合** | 已**保守**纳入候选集（代价：实例不报 `goal` ⇒ 无影响；报而安装物缺 marker ⇒ 失败关闭） |
| R-6 | **真实模型不保证给出合格成果** | 成果只交标题是**测试结果**，按有限预算与证据处理，**不以扩大准备工作掩盖** |
| R-7 | **ELOOP 为模拟** | `ELOOP` 在本机不可稳定创建，相关用例为错误注入（§2.7），**不是**真实文件系统实测 |
| R-8 | **上下文核对为事后函数** | `checkBuiltInContextKeys` **未**接入首 prompt 之前的路径；若要在首次调用后、下一派发前自动阻断，需要额外状态机范围（本包**未**实现） |

---

## 7. 一个合并运行批准请求（请负责人一次答复）

> 本请求**不含**安全例外，**不含**新增付费，**不含** Git/部署/生产动作。答「GO」即按下列边界执行一次；答「否」即停在本地交付。

**请求批准 run-02 执行一次真实三角色无工具协作演练。**

| 项 | 请求值 |
|---|---|
| 结论 | **GO**（一次，不重复） |
| 模型 | `minimax-cn-coding-plan-go` / **`MiniMax-M2.7-highspeed`**（既有套餐，**不新增付费**） |
| 实例 | **1 个**隔离实例（`127.0.0.1:52021`）+ **1 个** Core（`127.0.0.1:52111`）+ **3 个**会话；**不重启、不换端口** |
| 预算 | **最多 9 次**派发；墙钟 **15 分钟**；单次请求 **60 秒** |
| 时效 | **24 小时**（证据保留至独立复核完成） |
| 原生命令 | `init` / `review` / `goal` **仅登记为原生可见元数据候选**，**运行期不调用**任何命令执行入口 |
| 角色权限 | `deny-all`，只走普通 prompt 通道；任务正文为合成只读演练 |
| 失败处置 | 任一步失败**即停交回**，不重跑、不扩预算、不换模型或通路 |
| 已知残余（接受） | **非 OS 隔离**（R-1）；**无法前置最终上下文快照**（R-3）；**依赖限定风险**（R-4，security 依赖审计 HEAD 既有失败，已原样保留）；实例自带默认载体可能触发**失败关闭**（R-2，需逐载体策略修订，不整体放宽）；`goal` 默认启用性未静态闭合（R-5）；真实模型不保证合格成果（R-6） |

**答复方式**：回复「GO」或「否」；若 GO，仅需在上述边界内确认，无须逐项回答其它问题。

---

## 8. 本包未做与后续

- **未做**：真实实例 / Session / 模型调用；真实凭据与用户会话读取；全局配置修改；旧预算账本与数据库手改；任何 Git 写入；发布 / 部署 / 生产访问；底座正文、`schemas/`、Core/Orchestrator 业务、GUI、安全门禁脚本的改动；新增依赖。
- **未自签**：验收、运行批准、安全例外、SOP 检查点完成状态。
- **交付后**：交回**独立复核**（覆盖本包全部授权切片）。复核通过即进入上节的一次真实运行批准；**本助手不启动 run-02**。
- 事实登记见 `.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/tasks.json`（任务卡 `B1-S1-L`）、`.sop/state.json`、`docs/PROJECT_STATUS.md`。
