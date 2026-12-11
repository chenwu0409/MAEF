# run-02 环境修正包：真实原因、已改动、仍未知的部分与下一次补跑方案

日期：2026-11-18。项目 `F:/projects/MAEF`，分支 `b1-dev`，HEAD `6358b93` + 未提交工作区。
执行者：OpenCode（普通 Build 会话）。驱动依据：独立复核 `docs/reviews/MAEF-three-role-live-run-02-independent-review.md`（本轮唯一驱动材料），以及上一次真实运行的主证据 `build/three-role-live/run-02/evidence/run-02-execution-2026-11-18T07-47-15-407Z.json`（SHA256 `dab09f8112ee2acb6f45cc50c7dfae71900c3fae706af345268e97fb53e54fca`）。

本报告只做三件事：说明**上一次到底为什么被拦下**（按证据层级分开）、说明**本轮改了什么以及为什么够用**、说明**下一次真实运行还需要确认什么**。本轮**没有**启动任何原生实例、Session 或模型，**没有**重跑 run-02，**没有**做任何 Git 写入。

---

## 更正记录（2026-11-18，第二轮，独立复核之后）

本报告的**部分结论被独立复核指出口径不准**，并由复核驱动做了**一次收口修正**（修正后的实现与反例见 `docs/reviews/MAEF-three-role-environment-fix-closure-result.md`）。以下更正**不删除**任何历史叙述，只把不准确的口径改正并在原地标注；历史 SHA、历史读数与已关闭的 E1–E5 **不批量刷新**。

| 编号 | 原文口径 | 更正后 |
|---|---|---|
| **C4** | 「**IS-04/IS-13 是误报**：运行时返回的是已展开的凭据值，而检查器按"原始声明"理解」 | **原生展开语义至今未实测**。安装物内存在 `{env:…}` 替换逻辑只能说明「**可能**展开」，不能证明 2.3.0 在 `/api/config` 上**实际**展开。因此原句里的「是误报」**不成立**，只能写成「**判定层的缺陷是已证的，但『运行时确实展开了』这一前提未证实**」。同样地，也**不得**写成「展开后的值一定违规」——那条旧判定已被本轮移除。 |
| **C5** | 「用户全局 npm 树中 `@qingchencloud/openclaw-zh` 含 **64** 个 `SKILL.md`（53 skills + 8 extensions）」 | **64** 个是对的，但**拆分是错的**：`skills/` **53** + `extensions/` **10** + 嵌套 `node_modules` **1** = **64**。「53 + 8 = 61」是**误算**。 |
| **C6** | U-5：「数量相近（53 + 8 = 61）不等于同一批」 | 结论方向不变但理由要改：**61 这个数字本身来自误算**（见 C5）；而且**数量接近本来就不构成来源证据**——即使用对了拆分，64 与 61 也仍然只是数量接近。61 项技能的**逐项来源仍为 `unknown`**。 |
| **C7** | 「旧的 `docs/approvals/2026-11-18-run-02-owner-approval.json` 已消费、**已过期**，不得复用」 | 它是 **已消费**（账本 `reserved_at = 2026-11-18T07-47:02.278Z`）**且** `package_digest` 与当时材料**失配**（旧 `20f1711…`）。**不是**「当前时间过期」——它的记录有效期到 2026-11-19 15:41。不得复用、不得改写。 |
| **C8** | 「如果 61 项确实来自用户家目录 ⇒ **家目录隔离后它们不再出现**」 | **家目录测试只证明环境变量构造**（`HOME`/`USERPROFILE`/`HOMEDRIVE`/`HOMEPATH` 被指向隔离根，且独立审计通过），**不能**宣称真实原生发现已被完全隔离。是否真的不再出现，只能由**下一次真实运行**读回。 |
| **C9** | §4「最小无模型诊断实例批准请求」 | **已被本轮取代**：来源观测**并入下一次同一个获批实例**完成，**不另开**诊断实例、**不消耗第二次批准**。本节保留为历史记录，不再生效。 |

---

## 0. 先用直白的话回答五个问题

### ① 真正的拦截原因是什么？证据到什么层级？

**一句话：上一次不是"用户配置污染"被证实，而是「适配器把原生 API 的投影读错了」+「实例确实可能触达用户家目录」两件事叠加。**

分开说，因为这两件事的证据强度完全不同：

| 结论 | 证据层级 | 依据 |
|---|---|---|
| 门禁确实拒绝了运行，且拒绝发生在**首条提示之前** | **已证事实** | 主证据 `failure` 字段：`FORBIDDEN`，`the instruction sources of the roles are not approved`；失败步骤 `run_work_loop`；`work_loop_dispatches`=0、`session_message`=0 |
| 拒绝内容是 3 类问题码：`[IS-04]`×1、`[IS-13]`×1、`[IS-08]`×**61** | **已证事实** | 主证据原始 stderr 中 `[IS-08]` 出现 **61** 次（上一版报告写 60，是计数错误，已按原始证据更正） |
| **IS-04/IS-13 的判据本身读错了**：检查器把 API 投影一律当"原始声明"理解，而运行时**可能**已经把 `{env:…}` 展开 | **已证缺陷（判定层）；前提未证实**（**C4**） | 契约 `@opencode/schema` 与安装物内 `{env:…}` 替换逻辑；run-02 的声明文件 `build/three-role-live/run-02/instance-config/opencode.json` 里，`apiKey` 字段的值是**环境变量引用** `{env:MINIMAX_API_KEY_GO}`，不是字面量。**注意：原生展开语义至今未实测**，所以**不得**写成「误报已证实」，也**不得**写成「展开值一定违规」 |
| **IS-08 的 61 项是适配判定缺陷**：适配器丢弃了 `/api/skill` 返回的 `path` 并一律标 `builtin:false`，于是**无法区分**"运行时自带的技能"和"别人目录里的技能" | **已证缺陷（判定层）** | `Skill.Info` 契约含 `path`；旧 `skillEntriesOf` 不保留 `path` |
| 61 项技能**究竟来自哪里** | **仍然 `unknown`** | `/api/skill` 的契约里**没有 source 字段**，只有 `path`；本轮不得启动实例，因此逐项归属必须靠下一次真实运行读回 `path` |
| 用户全局配置是否真被合并进实例 | **仍然 `unknown`**（上一版报告的"污染"归因**未证实**） | 主证据没有保留配置条目的来源元数据；本轮也没有启动实例做对照实验 |

**所以：门禁当时的拒绝在"规则"意义上是对的（发现了不认识的来源就拒），在"事实"意义上有两条判据本身读错了。** 本轮修的是这两条判据，加上把"可能触达用户家目录"的通道关掉；**没有**放宽门禁、**没有**把技能加白名单、**没有**把未知来源标成内置。

### ② 改了什么？为什么这些改动足以解决对应的问题？

> **【第二轮更正 · 本节描述的修法已被收口轮取代】** 收口轮把下面第 1 项**从「分类即信任」降级为「分类只是诊断」**，并把第 2 项的「按整份声明回退」改成「**与具体获批文件严格对应**」。因此本节**只保留为历史记录**，当前实现与反例以 `docs/reviews/MAEF-three-role-environment-fix-closure-result.md` 为准。

改了三个地方，各自对应一个问题：

1. **来源判定（有原生语义偏差 ⇒ 已修）**：`/api/skill` 的 `path`、`/api/plugin` 的本地源 `path` 现在被**保留**下来，并按**位置**分类为五个封闭类别：`runtime-embedded`（`skill://<name>/SKILL.md`）、`runtime-installation`（在运行钉住的安装物目录内）、`approved-root`（在本次运行批准的目录内）、`unapproved`（别人的地方）、`unknown`（没有位置信息）。诊断按**类别聚合计数**输出（附 reason 与前 8 个安全 id），而不是列 61 行哈希。
   ⇒ 这条直接解决"无法区分自带技能与外来技能"的缺陷：**有 `path` 才能判来源；只有名字时只能判 `unknown` 并拒绝**（保持失败关闭，不猜测）。

2. **凭据判定（有原生语义偏差 ⇒ 已修）**：凭据的判据改成**已批准的声明文件**（运行自己写进 `global_config_dir` 的 `opencode.json(c)`）。
   - API 里显示 `{env:VAR}` 引用 ⇒ 按 API 判（是引用，合法）；
   - API 里显示**展开后的值** ⇒ 按**声明文件**判（声明里是引用，合法）；
   - 声明文件里根本没有该 provider ⇒ 拒绝。
   ⇒ 这条解决 IS-04/IS-13 的**判据缺陷**（**C4**：不写成「误报已证实」），同时**不读取、不输出、不落盘**任何凭据值；**展开后的值不会被当成新的凭据来源批准**（它只是"值"，判据始终是声明里的**变量名**）。

3. **实例来源隔离（原环境策略缺口 ⇒ 已修）**：子进程环境新增 `HOME` / `USERPROFILE` / `HOMEDRIVE` / `HOMEPATH` ⇒ 全部指向**本次运行的隔离家目录** `<instance-data>\home`（该目录由 `prepare_workspace` 在实例启动前建好），并在 `check_instance_env` 步骤用 `auditHomeIsolation` **独立复核**；任何一项不等于隔离根 ⇒ 失败码 `env_not_isolated`，**不启动实例**。
   ⇒ 这条把"继承用户家目录"这条通道**从构造上关掉**（OpenCode 2.3.0 的全局配置在 `~/.config/opencode/opencode.json(c)`，插件与技能的部分发现路径相对于家目录）。

**为什么够用**：本轮要解决的是"下次运行时，实例不会**静默继承**用户日常环境，且门禁**能说清楚**为什么拒绝"。这两点现在都由**构造 + 合成测试**保证；而"61 项到底来自哪里"不是一个可以靠改代码猜出来的命题，只能靠真实运行读回 `path`（见 ④）。

### ③ 还有没有会阻止下一次模拟的具体问题？

**有一个，而且它不是代码问题，是"授权与材料"问题**：

- **必须由负责人做三个决定**（执行器不代签、不重签旧批准）：
  1. **批准一次新的运行**（旧的 `docs/approvals/2026-11-18-run-02-owner-approval.json` **已消费**、且其 `package_digest` 与当时材料**失配**，**不是**「时间过期」；不得复用，也不得改写；**C7**）；
  2. **处置已消费的尝试账本**：`run-02-attempt.json` 已于 `2026-11-18T07-47:02.278Z` 预留并保留。执行器**不重置、不删除**它；下一次补跑必须用**新的尝试标识与新的独立目录**（方案见 ⑤）；
  3. **写明一个最小诊断实例的批准**（见下条），否则 61 项的来源只能靠补跑顺带确认。（**C9**：该请求**已被取代**，来源观测并入下一次获批实例。）

除此之外，**代码层面没有已知的、必然再次触发同一门禁的缺陷**：
- IS-04/IS-13：判据已改为声明式，合法声明**不会**再被误拒；
- IS-08：如果 61 项确实来自用户家目录 ⇒ 家目录隔离后它们**可能**不再出现（**C8**：家目录测试**只证明环境变量构造**，不证明真实原生发现已被完全隔离；若它们来自**别处**（例如全局 npm 包提供的插件所带来的技能）⇒ 门禁**仍会拒绝**，但这次的诊断会**按类别聚合计数**并给出 `path` 归属，人能直接看出该批条目住在哪个目录，而不是再看到 61 行哈希。
- **仍然会被拒绝的情形是设计意图**：真正来自未批准地方的外来指令源，本来就应该被拒绝；本轮**没有**、也**不会**为了让它跑过去而放宽。

### ④ 哪些必须靠下一次真实运行才能确认？

以下四项目前是 `unknown`，本轮**没有**、也**不能**用合成数据替代（合成数据只能证明"规则按设计工作"，不能证明"运行时就是这样"）：

1. **61 项技能的逐项来源**：`/api/skill` 的每一条 `path` 的真实值 → 分类后各占多少（`runtime-embedded` / `runtime-installation` / `approved-root` / `unapproved` / `unknown`）。
2. **内置技能 `path` 的确切形状**：契约说 `Skill.Info.path` 是字符串，但运行时对"自带技能"到底给 `skill://…` 还是磁盘路径，**静态读不出来**（安装物里只找到 3 个 `skill://` 形状的字符串：browser / opencode / report）。
3. **`/api/config` 返回的到底是原始声明还是已展开值**：安装物里有 `{env:…}` 替换逻辑，**倾向于**展开，但**未证实**。本轮门禁对两种情形都能判（双路径），但"哪条路径真实生效"要靠真实读回。
4. **用户全局配置是否真被合并进实例**：需要对照读回 `/api/config` 的**每一个文档的 `path`**（`Config.Document.path`）与 `Config.Directory.path`，看有没有批准根之外的条目。

### ⑤ 补跑方案（新尝试标识、独立目录、材料摘要、准确命令）

见 §5。核心：**保留旧 run-02 的一切**（证据、已消费账本、三个会话、旧批准记录均不改不删），下一次用**新标识** `run-02r1`、**新目录** `…\maef-run-02r1`、**新账本** `run-02r1-attempt.json`，模型与任务不变（最多 9 次派发、15 分钟、单请求 60 秒、只用现有套餐）。

---

## 1. 证据分层：已证事实 / 已修缺陷 / 仍未知

### 1.1 已证事实（有只读取证或原始证据支撑）

| # | 事实 | 证据来源 |
|---|---|---|
| F-1 | 固定安装物 `opencode.exe` 为 257,553,288 字节，SHA256 `38153a142354634c82b5cfe6c00b19df15a71e6cf8c17ef5f5c1a4cc684a6917` | 只读实测（`Get-FileHash`）+ 单测复核 |
| F-2 | 安装物内含**可读的 bundled JS**，其中全局配置路径取 `XDG_CONFIG_HOME` 或 `~/.config`，且 `OPENCODE_CONFIG_DIR` 可覆盖 | 只读扫描安装物，导出片段存于只读证据目录 `…\opencode\binscan\`（`global-config-0.txt`、`doc-region.txt`） |
| F-3 | 安装物内嵌的官方文档写明：全局配置在 `~/.config/opencode/opencode.json(c)`；**项目配置**从 Location 目录**逐级向上直到文件系统根**搜索并合并 | 同上（`doc-region.txt` 中的官方文档正文） |
| F-4 | `@opencode/schema` 的 `Skill.Info = {id, name, description?, autoinvoke?, path, content}`；`GET /api/skill` 只返回 `Skill.Info[]`，**没有 source 字段** | 契约包只读读取 |
| F-5 | `@opencode/schema` 的 `Config.Document = {type:"document", path?: AbsolutePath, info}`、`Config.Directory = {type:"directory", path}`；插件内置判定为 `source.type === "builtin"` | 契约包只读读取 |
| F-6 | 安装物内含 `{env:…}` 替换逻辑 ⇒ 运行时**可能**在加载配置时展开环境变量引用 | 只读扫描（`env-ref-*.txt`） |
| F-7 | run-02 的声明文件里，`apiKey` 字段写的是**合法引用** `{env:MINIMAX_API_KEY_GO}`（不是字面量） | `build/three-role-live/run-02/instance-config/opencode.json` |
| F-8 | 上一轮 stderr 中 `[IS-08]` 实为 **61** 项 | 主证据原始 stderr |
| F-9 | 用户侧只读元数据：`~/.config/opencode/` 存在（含 `plugins`、`opencode.json`）；`~/.opencode/` 仅有 `plan`；用户全局 npm 树中 `@qingchencloud/openclaw-zh`（`2026.3.13-zh.1`）含 **64** 个 `SKILL.md` = `skills/` **53** + `extensions/` **10** + 嵌套 `node_modules` **1**（**C5**：原文写的「53 + 8」是误算） | 定点存在性检查（**未**读取用户配置正文，**未**扫描整个用户目录） |
| F-10 | 隔离实例库只读查询：instruction_\* / credential / account / event 均 **0** 行 | 只读 SQLite 查询 |
| F-11 | 安装物内 `skill://` 形状的字符串只有 3 个（browser / opencode / report） | 只读扫描（`skill-scan-*.txt`、`skill-list-*.txt`） |

### 1.2 已定位并修复的缺陷

| # | 缺陷 | 类型 | 修法 |
|---|---|---|---|
| D-1 | 适配器丢弃 `/api/skill` 的 `path`、一律标 `builtin:false` ⇒ 无法区分来源，61 项全被判为"未批准" | **适配判定缺陷** | 保留 `path`/`autoinvoke`，按位置分五类；未证明安装物时不接受任何安装物内的条目 |
| D-2 | 凭据判据用 API 投影的"是否引用"⇒ 运行时**可能**展开后被判成"字面凭据"（IS-04/IS-13；**C4**：不写成「误报已证实」） | **适配判定缺陷** | 判据改为**已批准声明文件**；API 引用 / API 展开值两条路径都能判；声明无该 provider 即拒 |
| D-3 | 配置文档没有归属判定 ⇒ 无法发现"批准根之外的配置文档" | **判定缺口** | 新增问题码 `IS-15`；无 `path` 的文档以运行声明为准并在证据里写明"无法归属" |
| D-4 | 子进程继承 `HOME`/`USERPROFILE`/`HOMEDRIVE`/`HOMEPATH` ⇒ 存在触达用户家目录（全局配置/插件/技能）的通道 | **原环境策略缺口** | 四个变量显式指向 `<instance-data>\home`；`auditHomeIsolation` 独立复核；不符 ⇒ `env_not_isolated` 拒绝启动 |
| D-5 | 诊断只列哈希 id，不说明"失败来源"，61 行不可行动 | **可诊断性缺口** | 按**类别聚合计数**（count + category + reason + 前 8 个 ids），路径与名字一律不写入诊断 |

### 1.3 仍然未知的部分（如实保留 `unknown`，不写成确定根因）

| # | 未知项 | 为什么本轮不能确认 |
|---|---|---|
| U-1 | 61 项技能的**逐项来源** | 只能由真实运行读回 `/api/skill` 的 `path`；本轮不得启动实例 |
| U-2 | 内置技能 `path` 的确切形状 | 静态只找到 3 个 `skill://` 样本，不足以归纳 |
| U-3 | `/api/config` 是原始声明还是已展开值 | 需要真实读回；F-6 只是"可能"的机制证据 |
| U-4 | 用户全局配置是否真被合并进实例 | 需要真实读回 `/api/config` 每个文档的 `path` |
| U-5 | `@qingchencloud/openclaw-zh` 的 64 个 `SKILL.md` 与那 61 项的**映射关系** | **61 这个数字本身来自误算**（**C5**/**C6**：真实拆分是 53 + 10 + 1 = 64）；而且**数量接近本来就不构成来源证据**，即使用对了拆分也仍然只是数量接近。本轮只做了存在性与计数检查，未逐项比对 |

> **U-5 的写法很关键**：**数量接近只是一个假设，不是映射证据**；而本轮连这个数量都算错了（C5）。在真实运行读回 `path` 之前，不得把"61 项来自某个全局 npm 包"写成结论，也不得据此把该包的技能加白名单。

---

## 2. 本轮的改动（逐文件）

### 2.1 适配器：`packages/maef-adapter-opencode/`

| 文件 | 改动 |
|---|---|
| `src/instruction-sources.ts` | `NativeInstructionEntry` 增 `path` / `autoinvoke`；新增 `NativeSourceCategory`、`classifySource`、`SourceAnchors`、`ApprovedProviderDeclaration`、`ApprovedConfigurationDocument`；检查选项增 `sourceAnchors` / `approvedProviders` / `approvedDocuments`；新增问题码 `IS-15`；凭据改为「API 引用 / 声明回退」双路径判定；目录清单改为**按类别聚合计数**诊断 |
| `src/team-gateway.ts` | `skillEntriesOf` 保留 `path` / `autoinvoke`；`pluginEntriesOf` 保留本地源的 `path` |

### 2.2 CLI：`packages/maef-cli/`

| 文件 | 改动 |
|---|---|
| `src/work-loop-commands.ts` | 新增并导出 `readApprovedProviderDeclarations`、`parseConfigDocument`、`stripJsonComments`、`approvedRootsOf`、`installationRootOf`；`checkInstructionSourcesOfRun` 把来源锚点、已批准声明、已批准文档传进检查 |

### 2.3 执行器：`scripts/three-role-run-02/`

| 文件 | 改动 |
|---|---|
| `lib/env.mjs` | 新增 `HOME_ENV_KEYS`、`isolatedHomeEnv`、`auditHomeIsolation`；子进程环境白名单新增这四个变量 |
| `lib/run-02-runner.mjs` | 实例与 Core 的环境注入隔离家目录并**独立审计**；不符 ⇒ `env_not_isolated`（**不启动实例**） |
| `lib/workspace.mjs` | `prepare_workspace` 创建 `<instance-data>\home` |
| `lib/contract.mjs` | `CHILD_ENV_OVERRIDE_KEYS` 增加 `HOME` / `USERPROFILE` / `HOMEDRIVE` / `HOMEPATH` |

### 2.4 测试（全部通过）

| 文件 | 数量 | 覆盖 |
|---|---|---|
| `packages/maef-adapter-opencode/tests/instruction-attribution.test.ts`（**新增**） | 14 | 五类来源分类、安装物"已证明/未证明"两种结果、用户目录技能拒绝、**61 条聚合计数**、`IS-15` 文档归属、凭据"引用/展开值"两案、provider 覆盖拒绝 |
| `packages/maef-cli/tests/approved-declaration.test.ts`（**新增**） | 9 | JSON / JSONC（注释、尾逗号）解析、不可解析返回 `null`、批准根推导 |
| `tests/three-role-run-02/home-isolation.test.ts`（**新增**） | 5 | 隔离家目录覆盖、用户家目录被覆盖、审计拒绝、**无隔离根**时拒绝、隔离家目录由运行自己创建 |
| `packages/maef-adapter-opencode/tests/instruction-policy.test.ts`（改） | — | 改为声明式凭据判据 |
| `packages/maef-adapter-opencode/tests/instruction-contract.test.ts`（改） | — | 技能投影保留 `path` |
| `packages/maef-cli/tests/instruction-sources.test.ts`（改） | — | 新诊断文案（`ids=` / `category=unknown`） |
| `tests/integration/work-loop-cli.test.ts`（改） | — | 新增 `<global_config_dir>/opencode.json` 声明夹具 |

### 2.5 文档

| 文件 | 改动 |
|---|---|
| `docs/reviews/MAEF-three-role-live-run-02-result.md` | 文首「更正记录」**C1**（61 项）、**C2**（A5/A7 读数未留存 ≠ 请求未发生）、**C3**（"全局配置污染"归因标为未证实）；并同步修正 §0⑤、§3、§4 未知项、§5 R-RUN-02 / R-RUN-04 的具体表述。**历史叙述保留，不删改** |
| `build/three-role-live/run-02/plan/run-02-execution-plan.md` | §0 A5/A7 行与注（读数口径）、§3.3 环境表（隔离家目录 + 审计）、§6 第 4 条（留存 `path` 与类别计数）、§7 新增 R-11 / R-12、§8 测试读数 |
| 本报告 | 新增 |

---

## 3. 为什么这些改动足以解决对应问题（对照验收项）

| 验收项 | 覆盖方式 | 结果 |
|---|---|---|
| 合成用户目录存在额外配置/插件/技能时，批准实例不会意外继承 | `tests/three-role-run-02/home-isolation.test.ts`（隔离家目录 + 审计）；适配器 `instruction-attribution.test.ts`（`unapproved` 类别的技能/插件被拒） | **通过**；且"无法证明时拒绝"由"安装物未证明 ⇒ 拒绝安装物内条目"一例覆盖 |
| 合法原生配置投影可正确核对 | `instruction-attribution.test.ts`（声明归属 + 展开凭据被接受）；`approved-declaration.test.ts`（JSONC 解析） | **通过** |
| 真实未批准来源与 provider 路线覆盖仍被拒 | `instruction-attribution.test.ts`（`unapproved` 技能、provider 覆盖、变量不符）；`maef-cli/tests/instruction-sources.test.ts`（未批准插件/命令） | **通过** |
| 凭据变量名/来源证明与实际凭据值分开处理，输出与证据不含秘密 | 判据只用**变量名**（`credentialEnv` / `credentialIsLiteral`），不读值；断言"展开值不出现在 problems 与 evidence"；仓库密钥扫描 `no obvious secret findings` | **通过** |
| 新诊断信息能说明失败来源而非只列哈希 | 类别聚合计数（`category=` / `ids=` / reason） | **通过** |
| 旧门禁与已关闭执行器问题只做受影响回归 | 旧执行器修复（`R-FIX-*`）**未重做**；只跑受影响路径的回归 | **通过** |

### 3.1 本轮实测读数

| 检查 | 结果 |
|---|---|
| `pnpm exec tsc -b tsconfig.build.json --force` | 退出码 `0` |
| `pnpm exec eslint packages tests --max-warnings 0` | 退出码 `0` |
| `pnpm exec vitest run` | **50 文件 / 896 通过 / 1 跳过 / 0 失败** |
| `python scripts/validate-kit.py` | 退出码 `0`（13 schema / 13 正例 / 108 反例 / 17 卡 / 17 AC；`runtime_tests: NOT_RUN`、`sop_L4: NOT_RUN`、`human_approvals: PENDING`） |
| `pnpm run security` | 退出码 `1` — **失败项只有依赖审计**（`picomatch` / `minimatch`，**HEAD 既有**，限定例外 `R-FIX-04`）；密钥扫描 `no obvious secret findings` |

> `security` 的红项**如实保留**，不为追加本报告反复追绿；限定依赖例外 `R-FIX-04`、`R-FIX-01`、`R-FIX-08` 由负责人接受，执行器只核对、不代签。

---

## 4. 最小无模型诊断实例批准请求（本轮不自行启动）

> **【已被取代 · C9】** 本节的「另开一次最小诊断实例」请求**不再是**下一次运行的组成部分：**来源观测并入下一次同一个获批实例**完成（宿主在首条 prompt 之前只读采集 `/api/skill` 的 `path` 与类别计数、`/api/plugin` 的 `source`、`/api/config` 每个文档的 `path` 与归属结果、provider 凭据投影的**形状**），**不另开**诊断实例、**不消耗第二次批准**。本节**保留为历史记录**，其"若负责人不批准"的分支不再适用。取代方案见 `build/three-role-live/run-02r1/plan/run-02r1-execution-plan.md` §4 与 `docs/reviews/MAEF-three-role-environment-fix-closure-result.md`。

本轮已用"合成可证 + 诊断可区分"把可做的都做完了。剩下的 ①U-1、②U-3、④U-4 **本质上必须观察真实实例**。若负责人希望**在下一次正式补跑之前**先把这几项查清，需要批准一次**最小诊断实例**。

**请求内容（具体、最小、无模型调用）**：

| 项 | 内容 |
|---|---|
| 目的 | 只回答"来源在哪、投影是声明还是展开值"，**不做任何模型调用**、不派发任务、不发首条提示 |
| 动作 | 启动一次隔离实例（`serve`，端口用 **52031**，与 run-02 的 52021/52111 分开），随后只发 4 个**只读 GET**：`/api/config`、`/api/plugin`、`/api/command`、`/api/skill` |
| 环境 | 与 run-02 相同的环境重建，并**带上**本轮的隔离家目录（`HOME`/`USERPROFILE`/`HOMEDRIVE`/`HOMEPATH` → `<instance-data>\home`）；凭据**不传**，或只传**已批准的那一个变量**且**只查存在性** |
| 输出 | 只保存**非秘密元数据**：条目数、每个条目的 `id`/`name`/`path` 的**分类结果**（不保存原始路径全文，只保存类别与安全 id）、配置文档的 `path` **类别**、provider 的 `apiKey` 是"引用"还是"值"的**布尔事实**（不保存值） |
| 禁止 | 不调用模型、不写库、不改用户任何配置/插件/技能、不读取用户全局配置正文、不读环境变量值、不启动用户日常服务（28894） |
| 停止 | 读完后立即停止实例并释放端口；失败即停并交回 |
| 时限 | 一次；不重试 |

**为什么需要负责人批准**：这仍然会启动一个原生进程并向它发请求，属于"真实实例行为观测"，超出本轮"不得启动任何新的原生 OpenCode/Core 实例、Session 或模型"的授权边界。**执行器不自行启动，也不代签批准。**

**如果负责人不批准**：这四项就留到下一次正式补跑时一并读回（方案见 §5）——代价是补跑若仍被拒，来源仍需再等下一轮；但补跑本身已经会**留存** `path` 分类与聚合计数，所以信息不会再次丢失。

---

## 5. 下一次补跑方案（新尝试标识、独立目录、材料摘要、准确命令）

### 5.1 新尝试标识与独立目录（**不得复用**旧 run-02）

| 项 | 旧（已消费，保留不动） | 新 |
|---|---|---|
| 尝试标识 | `run-02` | **`run-02r1`** |
| 临时根目录 | `C:\Users\<user>\AppData\Local\Temp\opencode\maef-run-02` | **`C:\Users\<user>\AppData\Local\Temp\opencode\maef-run-02r1`** |
| 尝试账本 | `…\maef-run-02\attempt-ledger\run-02-attempt.json`（已消费，**不重置、不删除**） | **`…\maef-run-02r1\attempt-ledger\run-02r1-attempt.json`** |
| 实例 / Core 端口 | 52021 / 52111（已释放） | **52021 / 52111**（端口可复用；本轮已确认释放且用户服务 28894 前后同为 pid 9740） |
| 模型 | `minimax-cn-coding-plan-go` / `MiniMax-M2.7-highspeed` | **不变** |
| 预算 | 9 次派发 / 15 分钟 / 单请求 60 秒 / 仅现有套餐 | **不变** |
| 任务正文 | `build/three-role-live/run-02/tasks/task-input.md` | **不变** |

> **【第二轮更正】** 这两个常量**已经**在收口轮按 §5 的方案改为 `run-02r1`（`contract.mjs` 新增 `RUN_ID` 并派生临时根、账本、批准 scope 与证据 schema），**不需要**负责人再单独批准这次改动本身；但**下一次真实运行仍然需要负责人新的书面批准**（新 scope、新材料摘要）。旧账本与旧目录**未重置、未删除**。

### 5.2 材料摘要（负责人批准时需要一并确认的清单）

| # | 材料 | 状态 |
|---|---|---|
| M-1 | `build/three-role-live/run-02/config/work-loop.config.json`（运行配置，`scope` 12 项） | **沿用**，仅需把 `project_dir` / `provider_config_path` / `run_dir` 指向新临时根 |
| M-2 | `build/three-role-live/run-02/instance-config/opencode.json`（已批准的最小 provider，凭据是 `{env:MINIMAX_API_KEY_GO}` 引用） | **沿用**（这是本轮判定"合法声明"的判据来源） |
| M-3 | `build/three-role-live/run-02/fixture/`（合成 fixture） | **沿用**（复制到新临时根的 `project`） |
| M-4 | `build/three-role-live/run-02/tasks/task-input.md`（任务正文与场景） | **沿用** |
| M-5 | `build/three-role-live/run-02/examples/`（成果正负例） | **沿用** |
| M-6 | `build/three-role-live/run-02/plan/run-02-execution-plan.md`（运行计划，本轮已更新） | **已更新**，作为补跑依据 |
| M-7 | 新的批准记录（`status=approved`、人类答复来源、`package_digest` 与 `scope_facts` 相符、`accepted_risks` 恰为 `R-FIX-01`/`R-FIX-08`、`accepted_dependency_exception` 恰为 `R-FIX-04`） | **待负责人书写**（旧记录 `docs/approvals/2026-11-18-run-02-owner-approval.json` **不复用、不改写**） |
| M-8 | 安装物固定摘要 `38153a142354634c82b5cfe6c00b19df15a71e6cf8c17ef5f5c1a4cc684a6917` | **沿用**（本轮只读实测一致） |

### 5.3 准确命令

> **材料摘要已变**：本轮更新了运行计划（§3.3、§6、§7、§8），因此 `package_digest` 与上一次运行的 `20f1711…` **不再相同**；**本节当时的读数**是 `8b5a0514e16a62ea9faac0e579e36ac3fe37eff697ac376e5d4058ba84d990f9`（只读实测，退出码 `0`，未启动任何进程）。
>
> **【第二轮更正】** 该值**如今已再次变化**：收口轮把运行标识改为 `run-02r1`、材料目录改为 `build/three-role-live/run-02r1/`，因此 `--mode plan` 现在打印的 `package_digest` 是 `20680cb3c960318548fa92e638e9b668329c63699a97b8fa57132192a7d769b0`，`scope_facts` 全部指向 `…\maef-run-02r1`（退出码 `0`）。**新的批准记录必须抄当前值**；抄 `20f1711…` 或 `8b5a0514…` 一律拒绝启动。

```powershell
# 步骤 1（无需批准，随时可跑）：打印本次材料摘要与包摘要
#   输出的 package_digest / scope_facts 必须逐字抄进新的批准记录
node F:\projects\MAEF\scripts\three-role-run-02\run-02.mjs --mode plan

# 步骤 2（需要步骤 1 的输出 + 负责人新写的批准记录）：
node F:\projects\MAEF\scripts\three-role-run-02\run-02.mjs --mode execute `
  --approval <新的批准记录路径>
```

退出码含义沿用不变：`0` = 全部步骤通过；`1` = 某一步失败（JSON 写 stdout，失败原因写 stderr）；`3` = **拒绝启动**（无批准/批准不完整/包不一致/批准与材料不符/端口被占/目标已被上一轮占用/凭据缺失）。

**补跑时必须留存的读数**（本轮门禁缺失的正是这些）：

1. `/api/config` 每个**文档**的 `path` 归属类别与每个**目录**的 `path`（判定是否合并了用户配置）；
2. `/api/skill` 每个条目的 `path` 与**分类结果**，按类别的**聚合计数**；
3. `/api/plugin` 每个条目的 `path` 与 `source.type`；
4. provider 的 `apiKey` 是"引用"还是"展开值"的**布尔事实**（不保存值）。

---

## 6. 本轮明确**没有**做的事（边界自查）

- **没有**启动任何原生 OpenCode/Core 实例、Session 或模型；**没有**重跑 run-02；**没有**重置或改写已消费的尝试账本与历史证据。
- **没有**关闭任何 IS 检查；**没有**把技能加白名单；**没有**把未知来源标为内置；**没有**把展开后的凭据值当作新的凭据来源批准。
- **没有**读取或输出用户全局配置的凭据正文；**没有**扫描整个用户目录；**没有**改动用户全局配置/插件/技能；**没有**读取真实环境变量值。
- **没有**新增依赖；**没有**改动安全门禁规则、底座、schemas 或 Orchestrator 业务；**没有**重做已关闭的执行器修复。
- **没有**任何 Git 写入（未 commit / push / stash / reset / clean），HEAD 仍为 `6358b93`，分支 `b1-dev`。
- **没有**代签任何批准，**没有**批量刷新历史 SHA，**没有**把 `unknown` 写成已证实结论。

---

## 7. 交回与下一步

本报告与本轮代码改动交回**独立复核**。请复核按以下顺序核对：

1. 本报告 §1 的证据分层是否与只读证据一致（尤其 **61** 项、`skill://` 样本数、全局 npm 包里 `SKILL.md` 的计数）。
2. §2 的改动是否**只**落在授权范围内，且没有放宽门禁、没有白名单、没有把未知标为内置。
3. §3 的验收对照是否与新增/修改的合成测试一一对应。
4. §5 的新尝试标识、独立目录、材料摘要与命令是否与执行器当前的固定常量**一致地描述**（若 `contract.mjs` 尚未改，则 §5.1 已如实说明"需负责人批准后改"）。

复核期间执行器**停止**：不重跑、不启动实例、不做 Git 写入。
