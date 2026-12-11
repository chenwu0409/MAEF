# run-02 环境修正包：收口结果（R-RUN-01 / R-RUN-02 的最小修正与忠实反例）

日期：2026-11-18。项目 `F:/projects/MAEF`，分支 `b1-dev`，HEAD `6358b93` + 未提交工作区。
执行者：OpenCode（普通 Build 会话）。**本轮唯一驱动依据**：`docs/reviews/MAEF-three-role-environment-fix-review.md`（限定环境修正包独立复核）。
上一轮交付：`docs/reviews/MAEF-three-role-environment-fix-result.md`（本轮对其做了**口径更正 C4–C9**，未重做已关闭的 E1–E5）。

本轮**没有**启动任何原生 OpenCode/Core 实例、Session 或模型，**没有**读取真实凭据，**没有**重跑 run-02，**没有**重置或删除旧账本，**没有**做任何 Git 写入。

---

## 0. 一句话结论

1. **R-RUN-02 已修**：来源分类**降级为诊断**（五类保留，但分类本身**不授予任何信任**）；接受必须有**三条依据之一**——①固定原生契约（插件 `source.type === "builtin"`；**技能契约没有这个字段，所以技能永不由"答案形状"被接受**）、②人工按名批准、③**被钉住的安装物字节真正持有该条目的注册地址**。没有依据 ⇒ 仍然拒绝。
2. **R-RUN-01 已修**：运行时文档**只有与具体获批文件建立可核对的来源对应**之后，才能按已核实原生语义解释展开值；**不再回退借用整份批准声明**。无 path / 路径在批准根外 / 在批准根内但不是获批文件 ⇒ 三种**不同**的 `IS-15` 拒绝。
3. **口径已更正**（C4–C9）：IS-04/IS-13 **不写成"误报已证实"**；旧批准是**已消费且材料摘要失配**、不是时间过期；**64 = 53 + 10 + 1**，「53+8=61」是误算，且**数量接近本来就不构成来源证据**；家目录测试**只证明环境变量构造**。
4. **补跑材料已备好且一致**：`run-02r1` 标识、`…\maef-run-02r1` 临时根、`build/three-role-live/run-02r1/` 材料目录、`run-02r1-attempt.json` 账本；入口派生路径、配置 `run_dir`、Core 发现目录、工作库、证据目录、临时根、账本、批准 scope **八处一致**（§5）。**未执行**——新运行与三项限定风险**须负责人实际批准**，执行器不代签、不自行启动。

---

## 1. 复核要求 → 实现 → 反例的逐条对应

| 复核要求 | 实现位置 | 忠实反例（测试名） | 状态 |
|---|---|---|---|
| **R-RUN-02**：分类只做诊断，不直接授予信任 | `packages/maef-adapter-opencode/src/instruction-sources.ts`：目录接受判定（`instruction-sources.ts:1401–1432`）、`classifySource`（`:1019`）、`runtimeAddressOf`（`:2090`）、`refusalReasonOf`（`:2104`） | — | 已修 |
| 任意 `skill://<name>/SKILL.md` 不算内置 | 接受分支要求 `installation.markers.includes(address)` 且 `installationProven` | `refuses a skill of an address that the installation does not register`（`instruction-attribution.test.ts:261`） | 已修 |
| 二进制目录下的文件不算已证明安装物 | 同上；`runtime-installation` 只是**分类**，不进入接受分支 | `refuses a skill that lies next to the program without a registration`（`:283`） | 已修 |
| 同名但来源不同 ⇒ 无地址 ⇒ 拒绝 | `runtimeAddressOf` 要求 `entry.path` **恰等于** `skill://<name>/SKILL.md` | `refuses a skill of the same name that lives somewhere else`（`:302`） | 已修 |
| 未证明安装物时不得接受任何安装物内条目 | `installationProven = installation !== null` | `refuses a skill of the installation when no installation is proven`（`:326`） | 已修 |
| 合法正例（已有明确原生依据） | 三条依据各一 | `accepts a skill whose registration the pinned installation holds`（`:238`）、`accepts a skill that a human approved by its name`（`:344`）、`accepts a plugin that the fixed contract calls one of the runtime`（`:360`） | 已修 |
| **R-RUN-01**：文档须与具体获批声明建立来源对应 | `attributeDocument`（`instruction-sources.ts:1610–1655`）、`judgeCarriers`（`:1498+`）、`judgeProvidersOfDocument`（`:1664+`） | — | 已修 |
| 文档无来源路径 ⇒ 拒绝 | `attributeDocument` 第一个分支（`:1618`） | `refuses a document that names no file`（`:445`）、`refuses a document of no source that borrows the declaration of the run`（`:546`） | 已修 |
| 仅在批准目录内却无对应具体批准文档 ⇒ 拒绝 | `attributeDocument` 第三个分支（`:1641`） | `refuses a document of an approved directory that no human approved`（`:469`） | 已修 |
| 路径不匹配 ⇒ 拒绝 | `attributeDocument` 第二个分支（`:1631`） | `refuses a document whose path does not match the approved file`（`:496`）、`refuses a document that comes from a place that no human approved`（`:417`） | 已修 |
| 仅 provider 同名 ⇒ 不得借道 | `judgeProvidersOfDocument` 先查 `context.approvedProviderIds`，再查**文档自身**的声明；run 级 `approvedProviders` **只**用于"文档声明了 run 未批准的 provider"这一检查 | `refuses a provider that the run approved but its declaration does not name`（`:624`） | 已修 |
| 合法正例（来源对应、原生投影语义明确） | — | `judges a document of an approved place against its own declaration`（`:520`）、`accepts the value that the runtime expanded from the approved declaration`（`:581`） | 已修 |
| 保留 canonical / 模型定义 / 请求覆盖 / 凭据变量路线检查 | `checkProviderRouteFacts` 全量保留；`IS-04` 的 request override / unknown settings 分支未动 | `instruction-policy.test.ts` §1 全部 37 例 | 保留 |
| 不读取真实密钥做值比较 | 判据只比较**变量名**（`credentialEnv` / `credentialIsLiteral`）；断言"展开值不出现在 problems 与 evidence" | `instruction-attribution.test.ts:520`、`:546`、`:581` | 保留 |
| 不恢复"所有展开值都违规"的旧判定 | 展开值**只在已归属文档内**按该文档声明解释；未归属文档一律拒绝 | 同上 | 已修 |
| 不建通用技能治理平台、不扩大白名单、不把未知来源改名内置 | 五类类别名一个未改；**没有**新增任何白名单项；`unknown` / `unapproved` 仍拒绝 | `refuses a skill of the daily environment of the user`（`:369`） | 已修 |
| 新尝试不能只改临时根和账本文件名 | `scripts/three-role-run-02/lib/contract.mjs` 新增 `RUN_ID` 并**派生**全部路径/标识；`resolveRunPaths` 全部指向 `build/three-role-live/run-02r1` | `node scripts/three-role-run-02/run-02.mjs --mode plan` → 退出码 `0`，`scope_facts` 八项全部指向 `maef-run-02r1`（§4） | 已修 |
| 来源观测并入下一次同一个获批实例 | 运行计划 §4（不另开诊断实例、不消耗第二次批准） | — | 已备 |
| 不满足门禁就不发提示 | 宿主代码既有设计：核对在首条 prompt **之前**，失败抛 `FORBIDDEN` | `tests/integration/work-loop-cli.test.ts`：拒绝用例断言 `rowsOf("work_loop_runs") === 0` 且 `service.prompts` 为空 | 保留 |

---

## 2. R-RUN-02：来源分类降级为诊断

### 2.1 之前错在哪

上一轮把**分类**当成了**信任**：`classifySource` 把任意 `skill://<name>/SKILL.md` 判为 `runtime-embedded`、把二进制目录下的任意文件判为 `runtime-installation`，而接受分支在安装物摘要已核验后**直接**接受这些分类。于是：

- 从未证明的 `skill://never-approved/SKILL.md` **被接受**（复核反例 `unknown_skill_uri_accepted=true`）；
- 二进制旁的 `skills/extra/SKILL.md` **被接受**（复核反例 `unhashed_sibling_accepted=true`）。

根因：**固定 exe 的 SHA 不覆盖相邻的技能/插件文件；URI 长得像内置，也不是该项属于已核实安装物的证据。**

### 2.2 现在的规则

| 类别 | 诊断含义 | 是否授予信任 |
|---|---|---|
| `runtime-embedded` | 地址形状像运行时内置（`skill://…`） | **否** |
| `runtime-installation` | 位置在运行钉住的安装物目录下 | **否** |
| `approved-root` | 位置在本次运行批准的目录内 | **否** |
| `unapproved` | 别人的地方 | 否（拒绝） |
| `unknown` | 没有位置信息 | 否（拒绝） |

**接受只认三条依据：**

1. **固定原生契约**：插件 `source.type === "builtin"`（契约只有这一处原生判据）。**技能的契约里没有这个字段 ⇒ 技能永不由答案形状被接受**。
2. **人工按名批准**：`allowed` 集合里按 `kind + name` 命中。
3. **被钉住的安装物持有注册地址**：条目的位置**恰为** `skill://<name>/SKILL.md`（`runtimeAddressOf`）**且**被钉住安装物的字节**真的含有**该地址（`installation.markers.includes(address)`，且 `installationProven` 为真）。

其余一律拒绝，并在诊断里带 `category=` 与 `reason=`。**没有**把未知来源改名成内置，**没有**扩大任何白名单，**没有**新建通用技能治理功能。

### 2.3 忠实反例（四条，全部是复核要求的形态）

| # | 反例 | 断言要点 |
|---|---|---|
| 1 | **未证明的 skill URI**：`skill://browser/SKILL.md`，安装物不含该地址 | `IS-08` 出现；`category=runtime-embedded`；`reason` = 该条目**不是**运行时给同名牌子的地址，且没有安装物注册它 |
| 2 | **程序旁新增的未核验技能文件**：`/opt/opencode/bin/skills/review/SKILL.md`，安装物已证明但不含注册地址 | `category=runtime-installation`；`reason` = 该位置**不是**运行时给同名牌子的地址 |
| 3 | **相同名称但来源不同**：名字 `browser`、位置在用户目录；安装物**含** `skill://browser/SKILL.md` | 仍然拒绝：`category=unapproved`；名字不是位置，同名不构成证据 |
| 4 | **未证明安装物**：`skill://review/SKILL.md`，但运行没有钉住安装物 | 拒绝；`reason` = 运行时安装物**未**被证明 |

### 2.4 合法正例

- 技能的地址恰为 `skill://browser/SKILL.md` **且**被钉住安装物字节真的含该地址 ⇒ 接受，证据写明"被钉住的安装物持有该条目的注册地址"。
- 人工按名批准的技能 ⇒ 接受，证据写明"an approved skill"。
- 契约称为运行自带的插件（`builtin`）⇒ 接受，证据写明"holds its own plugin"。

---

## 3. R-RUN-01：文档归属必须与具体获批文件对应

### 3.1 之前错在哪

上一轮对**无 path** 的配置文档返回 `ok=true` 并**使用本地声明**；对**有 path 但只在批准根内、未匹配到具体获批文档**的文档也**回退**到本地声明；并在 API 显示 literal 时用声明里的凭据事实替换运行时的事实。

复核反例：`API 文档 hasPath=false、同名 GO provider 带完全无关的合成字面值、本地另有合法 envGO 声明` ⇒ `ok=true、problems=[]`（`pathless_different_literal_accepted=true`）。这不是"已证明的批准声明被展开"，而是**来源未知的另一份配置被借声明放行**。

### 3.2 现在的规则

`attributeDocument` 三种**不同**的拒绝理由（不再是一个笼统理由）：

| 情形 | `reason` | 问题码 |
|---|---|---|
| 文档**无 path** | `the document names no file, so it cannot be attributed to an approved declaration of the run` | `IS-15` |
| 路径**在批准根之外** | `the document comes from a place that no human approved` | `IS-15` |
| 在批准根**之内**但**不是获批文件** | `the document is not one of the approved documents of the run, although it lies in an approved directory` | `IS-15` |
| **恰为某个获批文件** | —（允许） | 允许 |

只有第四种情形里，**那份文件自己的声明**才是该文档 provider 凭据的真相来源；也只有它可以被按**已核实原生语义**（运行时加载文档时展开 `{env:…}`）解释。

补充规则：文档若只在**未获批**文档里声明 provider，另发一条 `IS-04`：`the configuration declares a provider only in a document that no human approved, so the approved provider cannot be verified`。

`options.approvedProviders`（run 级声明）**保留**，但语义收窄为**只用于**"文档声明了 run 未批准的 provider"这一项检查，**不再用于借用**。

### 3.3 忠实反例（四条）

| # | 反例 | 断言要点 |
|---|---|---|
| 1 | **无来源文档 ＋ 同名 provider ＋ 另一份虚构字面凭据** | `IS-15` 出现，`reason` = 文档**没有名字**；**展开值本身不出现在 problems 与 evidence**（不落盘凭据） |
| 2 | **不匹配的文档路径**（在批准根内但指向别的文件） | `IS-15` 出现；文档**不借用**获批声明 |
| 3 | **批准目录内的另一份未批准文档** | `IS-15` 出现，`reason` = 虽在批准目录内却**不是获批文件**；"住在获批文件旁边不是批准" |
| 4 | 路径在**批准根之外**（用户日常配置） | `IS-15` 出现，`reason` = 来自没有人批准的地方；**路径正文不写入诊断** |

### 3.4 合法正例

- 文档**恰为**获批文件 `…/opencode.json`，其中的 provider 声明是**引用** ⇒ 通过。
- 同一文件、运行时投影为**展开值** ⇒ 通过（判据仍是该文件声明里的**变量名**；展开值不写进证据）。

### 3.5 保留与未恢复的检查

| 检查 | 状态 |
|---|---|
| canonical（provider 规范名） | **保留** |
| 模型定义（声明的模型集合） | **保留** |
| 请求覆盖（request override） | **保留**（`IS-04`） |
| 凭据**变量路线**（必须是批准的变量） | **保留**（`not the approved variable of that route`） |
| 读真实密钥做值比较 | **没有**（判据只用变量名） |
| "所有展开值都违规"的旧判定 | **没有恢复**（已归属文档内按该文档声明解释） |
| 不批准的 provider / 额外声明 | **仍然拒绝**（`names a provider that was not approved`、`the approved document of the run does not declare`） |

---

## 4. 口径更正（C4–C9，已落到上一轮报告）

上一轮报告 `docs/reviews/MAEF-three-role-environment-fix-result.md` 已在文首加入**更正记录**表并就地标注；历史记录、历史 SHA、已关闭的 E1–E5 **未批量刷新**。

| 编号 | 更正 |
|---|---|
| **C4** | IS-04/IS-13：**原生展开语义仍未实测**。安装物内存在 `{env:…}` 替换逻辑只说明"**可能**展开"，不能证明 2.3.0 在 `/api/config` 上**实际**展开。因此**不写**"误报已证实"，也**不写**"展开值一定违规" |
| **C5** | 技能计数：用户全局 npm 包 `@qingchencloud/openclaw-zh`（`2026.3.13-zh.1`）内 `SKILL.md` 共 **64** 个 = `skills/` **53** + `extensions/` **10** + 嵌套 `node_modules` **1**。「53 + 8 = 61」是**误算** |
| **C6** | **数量接近本来就不构成来源证据**（即使用对了拆分，64 与 61 仍然只是数量接近）；61 项技能的逐项来源仍为 `unknown` |
| **C7** | 旧批准 `docs/approvals/2026-11-18-run-02-owner-approval.json` 是**已消费**（`reserved_at = 2026-11-18T07-47:02.278Z`）**且** `package_digest` 与当时材料**失配**（旧 `20f1711…`）；**不是**"当前时间过期"（其记录有效期到 2026-11-19 15:41）。不得复用、不得改写 |
| **C8** | 家目录测试**只证明环境变量构造**（`HOME`/`USERPROFILE`/`HOMEDRIVE`/`HOMEPATH` 指向隔离根且独立审计通过），**不**证明真实原生发现已被完全隔离 |
| **C9** | 上一轮 §4「最小无模型诊断实例批准请求」**已被取代**：来源观测**并入下一次同一个获批实例**，**不另开**诊断实例、**不消耗**第二次批准。该节保留为历史记录并加了指针 |

---

## 5. 补跑材料（`run-02r1`）：准备完毕，**未执行**

### 5.1 标识与路径的一致性（复核第 3 条）

| 项 | 值 | 派生自 |
|---|---|---|
| 运行标识 | `run-02r1` | `contract.mjs` 的 `RUN_ID` |
| 批准 scope | `run-02r1` | `APPROVAL_SCOPE = RUN_ID` |
| 授权临时根 | `C:\Users\<user>\AppData\Local\Temp\opencode\maef-run-02r1` | `APPROVED_TEMP_ROOT`（由 `RUN_ID` 派生） |
| 尝试账本 | `…\maef-run-02r1\attempt-ledger\run-02r1-attempt.json` | `ATTEMPT_LEDGER_NAME`（由 `RUN_ID` 派生） |
| 材料目录 | `build/three-role-live/run-02r1/` | `resolveRunPaths().packageRoot` |
| 配置 `run_dir` | `…/build/three-role-live/run-02r1/run` | 配置**显式**指向新目录 |
| 工作库 / 证据目录 / Core 数据目录 | `…/run-02r1/{run,evidence,core-data}` | `resolveRunPaths()` |
| Core 发现记录 | `…/run-02r1/run/core.json` | 随 `run_dir` |
| 证据文件名 / schema | `run-02r1-execution-<时间戳>.json` / `maef.run-02r1.execution.v1` | `RUN_ID` |
| 计划文件 | `build/three-role-live/run-02r1/plan/run-02r1-execution-plan.md` | `resolveRunPaths().planFile` |
| 团队键 / 任务号 / 项目号 | `three-role-live-run-02r1` / `three-role-live-02r1` / `three-role-live-fixture-02r1` | 配置 |

**旧轮次保留、只读**：`build/three-role-live/run-02/`（目录、配置、批准、数据库、会话、证据）、`…\maef-run-02\`（当次数据、日志）、已消费账本 `…\maef-run-02\attempt-ledger\run-02-attempt.json` —— **未覆盖、未删除、未重置**。

**未执行**的旁证（本轮只读实测）：`build/three-role-live/run-02r1/{run,core-data,evidence}` **均不存在**；`…\maef-run-02r1` **不存在**。因此 `check_ownership`（检查 `run_dir`/`evidenceDir`/`coreDataDir`/`projectDir`/`instanceDataDir` 是否**非空**）**不会**因为旧目录存在而拒绝新运行——旧目录根本不在新运行的检查集合里。

> **【2026-11-18 运行轮的状态更新】** 上面这句是**运行之前**的实测旁证。负责人随后实际批准并执行了**一次** `run-02r1`：运行**在指令来源门禁处失败关闭**（`[IS-08]`，3 项技能未获批准），**已清理并确认端口释放**。
> 事实报告见 `docs/reviews/MAEF-three-role-live-run-02r1-result.md`；**本节其余内容仍是运行前的材料描述**，不作改写。

### 5.2 离线路径核对（**不启动**任何进程）

```
node F:\projects\MAEF\scripts\three-role-run-02\run-02.mjs --mode plan
```

| 项 | 读数 |
|---|---|
| 退出码 | **`0`** |
| `ok` | `true`，`problems` 为**空** |
| `package_digest` | `20680cb3c960318548fa92e638e9b668329c63699a97b8fa57132192a7d769b0` |
| `scope_facts` | `approved_temp_root` / `project_dir` / `instance_data_dir` / `provider_config_path` 四项**全部**指向 `…\maef-run-02r1`；`provider_id`/`model_id`/`budget=9`/`wall_clock_ms=900000`/`request_timeout_ms=60000`/`deny_all=true`/`allowed_instruction_sources=empty`/`instruction_sources=[]`/`host=127.0.0.1`/`instance_port=52021`/`core_port=52111`/`native_binary_sha256=38153a…6917`/`accepted_dependency_exception=R-FIX-04` 均与合同一致 |
| 步骤表 | **15 步**（`verify_package` → `write_evidence`），与 run-02 一致 ｜ **【2026-11-18 运行轮更正】** 原文此处写「16 步」是**误数**，实测 `--mode plan` 打印 **15** 个计划步骤；真实**执行**会记录 **21** 个步骤（多出环境审计、发现读回、停止与端口核对等执行期步骤）。见 `docs/reviews/MAEF-three-role-live-run-02r1-result.md` §8 |
| 副作用 | **无**：不启动进程、不开端口、不读凭据、不写文件 |

### 5.3 真实运行命令（**须负责人先写批准记录**）

```powershell
# 步骤 1（无需批准，随时可跑）：打印 package_digest 与 scope_facts
node F:\projects\MAEF\scripts\three-role-run-02\run-02.mjs --mode plan

# 步骤 2（需要步骤 1 的输出 + 负责人新写的批准记录）
node F:\projects\MAEF\scripts\three-role-run-02\run-02.mjs --mode execute `
  --approval <新的批准记录路径>
```

批准记录必须包含：`scope=run-02r1`、`status=approved`、人类答复来源、`package_digest` 与 `scope_facts` **逐字相等**、`accepted_risks` **恰好** `R-FIX-01`/`R-FIX-08`、`accepted_dependency_exception` **恰好** `R-FIX-04`。抄旧摘要（`20f1711…` 或 `8b5a0514…`）一律拒绝启动。

退出码：`0` 全部通过；`1` 某步失败；`3` **拒绝启动**。

### 5.4 来源观测并入下一次获批实例（不另开诊断实例）

宿主在首条 prompt **之前**只读采集并留存：①`/api/skill` 每个条目的 `path` 与类别计数；②`/api/plugin` 每个条目的 `source` 与 `source.type === "builtin"` 判定；③`/api/config` 每个文档的 `path` 与归属结果；④provider 凭据投影的**形状**（原始声明 vs 展开值，**只记形状，不记值**）。来源不满足门禁 ⇒ **不发提示**（失败关闭）。

---

## 6. 验证读数（**真实退出码**）

| 检查 | 命令 | 结果 |
|---|---|---|
| 全量测试 | `pnpm exec vitest run` | **退出码 0** — 50 文件 / **908 通过** / 1 跳过 / 0 失败 |
| 本轮直接相关测试 | `pnpm exec vitest run packages/maef-adapter-opencode/tests/instruction-attribution.test.ts packages/maef-adapter-opencode/tests/instruction-policy.test.ts packages/maef-cli/tests/instruction-sources.test.ts tests/integration/work-loop-cli.test.ts` | **退出码 0** — 4 文件 / **184 通过** / 0 失败（23 + 37 + 59 + 65） |
| 类型编译 | `pnpm run build`（`tsc -b tsconfig.build.json`） | **退出码 0** |
| Lint | `pnpm run lint`（`eslint packages tests --max-warnings 0`） | **退出码 0** |
| 包校验 | `python scripts/validate-kit.py` | **退出码 0**（13 schema / 13 正例 / 108 反例 / 17 卡 / 17 AC；`runtime_tests: NOT_RUN`、`sop_L4: NOT_RUN`、`human_approvals: PENDING`） |
| 安全门禁 | `pnpm run security` | **退出码 1** — 失败项**只有依赖审计**（`picomatch` / `minimatch`，**HEAD 既有**，限定例外 `R-FIX-04`）；密钥扫描 `no obvious secret findings` |
| 执行器离线自检 | `node scripts/three-role-run-02/run-02.mjs --mode plan` | **退出码 0**（§5.2） |

> `security` 的红项**如实保留**，不为本轮交付追绿。`R-FIX-04`（限定依赖例外）、`R-FIX-01`、`R-FIX-08` 由**负责人**书面接受；执行器只核对记录**写明了**该条款，**不签发、不代签、不改门禁**。

### 6.1 本轮引入并已修复的一处回归（**如实登记**）

把运行标识从 `run-02` 派生为 `run-02r1`（`contract.mjs` 的 `RUN_ID`）之后，**执行器测试里硬编码的 `run-02` 字面量**（批准 scope、账本文件名、材料目录）与之失配，最初造成 **37 例失败**（`run-02-runner.test.ts` 24 例 + `run-02-residual-fix.test.ts` 13 例）。

- **性质**：**本轮新引入**（由 `RUN_ID` 派生引入），**不是**复核指出的 R-RUN-01/02，也不是先前遗漏的缺陷。
- **修法**：两个测试文件改为**从 `contract.mjs` 导入** `APPROVAL_SCOPE` / `ATTEMPT_LEDGER_NAME` / `RUN_ID` 并由其派生期望值，**不再硬编码 `run-02`**；**未**改动被测实现，**未**放宽任何断言，**未**改已关闭的 E1–E5 用例的判定内容。
- **结果**：`pnpm exec vitest run tests/three-role-run-02/` **退出码 0** — 3 文件 / **96 通过** / 0 失败；全量 `pnpm exec vitest run` 回到 **50 文件 / 908 通过 / 1 跳过 / 0 失败**（上表读数即**修复后**的最终读数）。

> 该回归只影响**测试代码与新标识的一致性**，**不影响**门禁实现：门禁实现（`instruction-sources.ts`、`work-loop-commands.ts`）在本轮**未**因派生化改动过。

---

## 7. 本轮**没有**做的事（边界自查）

- **没有**启动任何原生 OpenCode/Core 实例、Session 或模型；**没有**调用模型；**没有**读真实凭据值；**没有**读用户全局配置正文；**没有**扫描整个用户目录；**没有**改用户任何配置/插件/技能。
- **没有**重跑 run-02；**没有**重置、删除或改写旧账本、旧批准、旧目录、旧证据。
- **没有**新增依赖；**没有**改安全门禁规则、底座、schemas、Core 或 Orchestrator 业务；**没有**重做已关闭的 E1–E5。
- **没有**扩大白名单；**没有**把未知来源改名成内置；**没有**恢复"所有展开值都违规"的旧判定。
- **没有**做任何 Git 写入（未 commit / push / stash / reset / clean）；HEAD 仍为 `6358b93`，分支 `b1-dev`。
- **没有**代签任何批准，**没有**启动新运行，**没有**把 `unknown` 写成已证实结论。

---

## 8. 仍为 `unknown`（只能由下一次**获批的**真实运行读回）

| # | 未知项 | 为什么本轮不能确认 |
|---|---|---|
| U-1 | 61 项技能的**逐项来源** | 只能由真实运行读回 `/api/skill` 的 `path`；本轮不得启动实例。**数量接近不构成来源证据**（C5/C6） |
| U-2 | 内置技能 `path` 的确切形状 | 静态只找到 3 个 `skill://` 样本，不足以归纳 |
| U-3 | `/api/config` 是**原始声明**还是**已展开值** | 需要真实读回；安装物内的替换逻辑只是"可能"的机制证据（C4） |
| U-4 | 用户全局配置是否真被合并进实例 | 需要真实读回 `/api/config` 每个文档的 `path` |
| U-5 | 安装物字节是否真的含有 `skill://<name>/SKILL.md` 形式的注册地址 | 若**不含**，则**所有**技能条目都会被拒绝，本轮将在发首条 prompt 前**失败关闭**——这是**设计上的失败关闭**，但必须如实登记 |
| U-6 | 家目录隔离对真实原生发现的实际效果 | 家目录测试**只证明环境变量构造**（C8） |

---

## 9. 须**负责人实际批准**的三项（执行器不代签、不自行启动）

| 风险 | 含义 | 归属 |
|---|---|---|
| **R-FIX-01** | **非 OS 隔离**：实例以用户身份运行，`deny_all` 只约束**角色工具通道** | 负责人书面接受 |
| **R-FIX-08** | **执行器只经离线与替身验证**：真实实例路径未经真实运行验证 | 负责人书面接受 |
| **R-FIX-04** | **限定依赖风险**：`security` 门禁的依赖审计在本提交上是红的（HEAD 既有），本轮未新增/升级依赖、未改门禁规则 | 负责人书面接受 |

此外，**新运行本身**（`run-02r1`）需要一份**新的**书面批准记录（§5.3）；旧记录不复用、不改写。

---

## 10. 交回

本报告与本轮改动交回**独立复核**。复核期间执行器**停止**：不重跑、不启动实例、不做 Git 写入、不代签任何批准。
