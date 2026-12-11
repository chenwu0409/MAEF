# 请求侧启动成本下降：优化计划与修改清单（2026-12-03）

> 这份文件是**实现依据**，不是历史记录。它回答三件事：请求侧现在要准备什么、哪些是规范真正要求人给的、这一轮改什么。
> 落点：`packages/maef-cli/src/**`、`packages/maef-runner/src/**`、`packages/maef-orchestrator/src/**`、`templates/rounds/**`、`schemas/**`、`scripts/**`、`tests/project/**`、`docs/**`、`.sop/**`。
> 执行方式：**路线甲**（本助手直接实现，不新增批次与任务卡；挂现有卡 `B1-S1-DK` 与 `B1-S1-CY`）。
> 边界：**不代签人工验收、不自动接受未知副作用、不做 Git 写入、不改业务仓的常设授权档、不读凭据值**。

---

## 一、请求侧现在要准备什么（实证清单）

这一节是**核对出来的**，不是推测的。每一行都能指到正本或代码。

| # | 请求侧现在要给的 | 谁在要 | 现在为什么还要人给 | 归类 |
|---|---|---|---|---|
| 1 | 这一轮要证明什么（业务判据） | `prepare` 读不到「要验清单」的条目就以 `verification_checklist_missing` 拒开（退出码 3） | 判据是业务事实，只有人能判 | **规范要求人给** |
| 2 | 三角色用什么模型 | `prepareRound` 读不到项目级沿用与显式选择就以 `model_selection_required` 拒 | 已由常设授权固定，但**取值来源**仍要人确认一次 | **规范要求人给**（取值已被常设授权固定） |
| 3 | 本轮接受哪些风险、哪个依赖例外 | `accepted_risks` / `accepted_dependency_exception` 写进 spec 与摘要 | 接受风险是负责人的行为 | **规范要求人给** |
| 4 | 冻结摘要的批准 | `approval` 记录绑 `package_digest` | 批准是负责人的行为 | **规范要求人给** |
| 5 | 轮次号 | `package --run-id` | 机械（可自动推导） | 规范写了但本质机械 |
| 6 | 两个端口 | `package --instance-port/--core-port` | 机械（可自动分配并避让 4096） | 规范写了但本质机械 |
| 7 | opencode 二进制路径 | `package --native-binary` | 机械（PATH → npm 全局目录可推导） | 规范写了但本质机械 |
| 8 | 安装根、运行根 | `package --install-root/--runtime-root` | 机械（有默认值） | 规范写了但本质机械 |
| 9 | 执行计划正文 | `plan` 拒绝空执行计划（`packages/maef-runner/src/plan.ts`） | 内容要人写，但**骨架**可模板化 | 规范写了但本质机械 |
| 10 | 要验清单的每条归宿 | 轮次台账 `checklist_homes` | 归宿编号要人定（指向哪条验收条目／欠修编号） | 半机械：骨架自动，编号要人给 |
| 11 | 上游额度探测的端点与凭据变量名 | `quota probe` 四项必填 | 端点可按 provider 映射；**凭据值**永远不给 | 规范写了但本质机械（值例外） |
| 12 | 收口时十几条读数分别去取 | 十几次只读命令 | 机械（可一条命令读全） | 规范写了但本质机械 |
| 13 | 环境自查（缺什么） | `maef-doctor.cmd`／散落的检查 | 机械（可一条命令） | 规范写了但本质机械 |

**结论**：规范真正要求人给的只有 **1、2、3、4** 四项（其中 2 的取值已被 2026-12-02 常设授权固定，只剩「沿用哪个项目级选择」这一句确认），其余九项本质机械。

---

## 二、三态不混：设计意图 / 规范落差 / 框架自身缺陷

| 态 | 含义 | 本轮处理 |
|---|---|---|
| **设计意图** | 规范就是要人给、要人判 | 一律**不自动化**。自动批准 = 伪造授权 |
| **规范落差**（harness 欠的账） | 规范其实允许机械推导，但界面要求手填 | 本轮**收进**固定入口（路线甲） |
| **框架自身缺陷** | 与规范无关，框架自己造成的返工 | 独立修复并各留一条定向用例（M8） |

框架自身缺陷四条（每条对应一条真实轮次教训）：

| 编号 | 现象 | 教训出处 |
|---|---|---|
| F-1 | 端口撞车（两轮抢同一个端口） | `MAEFRUN-CFG-003`；`R-FIX-203` |
| F-2 | 知识源摘要与其声明版本不符，备料被掐死 | `R-FIX-203`（run-70r1） |
| F-3 | 上游套餐额度到顶，第一个派工即被挡住、**零读数** | `R-FIX-203`（run-70r2） |
| F-4 | 事实清单的来源文件在开跑前就已被改，整轮跑到一半才被 `baseline_version_mismatch` 掐死 | `R-NW-31`；`R-FIX-236`（轮内的窄修法照旧） |

---

## 三、修改清单（M1–M8）与归属

### 路线甲的执行面（不新增批次与任务卡）

| 编号 | 做什么 | 落点 | 归属卡 | 不做什么 |
|---|---|---|---|---|
| **M1** | 一条命令备料：**`maef work-loop round-start`** 自动推导轮次号／端口／二进制／两个根／卡片校验，并走完 package→prepare；请求稿与执行计划以**骨架**写出，等负责人填 | `packages/maef-cli/src/round-identity.ts`、`packages/maef-cli/src/free-port.ts`、`packages/maef-cli/src/round-start.ts`、`packages/maef-cli/src/cli.ts` | `B1-S1-DK` | 不自动写执行计划正文、不自动批准摘要 |
| **M2** | 额度探测内置：provider→端点映射、凭据变量名按已验证路由推导、缺参可省；开跑前自动探测一次 | `packages/maef-cli/src/quota-endpoints.ts`、`packages/maef-cli/src/quota-probe.ts`、`packages/maef-cli/src/cli.ts` | `B1-S1-DK` | **探测结果不作为开跑闸门**；退出码 0/4/3/5/6 语义一字不改；**绝不读凭据值** |
| **M3** | 收口一条命令：`maef work-loop closeout` 一次读全十项读数，缺项写 `not_verified` | `packages/maef-cli/src/closeout.ts`、`packages/maef-cli/src/cli.ts` | `B1-S1-DK` | 不代签人工验收 |
| **M4** | 环境自查一条命令：**`maef doctor`**（`--format text\|json`） | `packages/maef-cli/src/doctor.ts`、`packages/maef-cli/src/cli.ts` | `B1-S1-DK` | 只报凭据变量**名**，绝不读值 |
| **M5** | 角色模型按项目沿用：`prepare` 免 `--role-models`（已有项目级沿用时直接用） | `packages/maef-cli/src/cli.ts`、`packages/maef-runner/src/prepare.ts` | `B1-S1-DK` | 没有沿用且没给时仍以 `model_selection_required` 拒、退出码 3 |
| **M6** | 原始需求与要验清单骨架自动生成 | `packages/maef-cli/src/round-identity.ts`、`templates/rounds/morgan-led-task.md` | `B1-S1-CY` | **不放宽「空清单拒绝」** |
| **M7** | 执行计划正文骨架自动生成 | `packages/maef-cli/src/round-identity.ts` | `B1-S1-CY` | **不放宽「空计划拒绝」**：骨架仍要人填，填不出内容照样拒 |
| **M8** | 框架自身缺陷四条各留一条定向用例，**并在本轮同时修复**（F-1…F-4） | `packages/maef-cli/tests/**`、`packages/maef-runner/tests/**`、`packages/maef-orchestrator/tests/**` | `B1-S1-DK`（并行） | 不放宽任何既有拒绝 |

### 与已安排计划的冲突检查

| 已安排的事 | 冲突？ | 处置 |
|---|---|---|
| 批次 `EB-2026-12-03-01`（CQ→DK→CY→DL，**已批准**，摘要 `9a8941a2…`） | **无冲突**：本计划挂在 DK 与 CY 两张**已存在**的卡上，不新增卡，批次计划文件**一个字不改** | 批次计划保持原样；本计划的读数进两卡 |
| `B1-S1-DK`（本地侧 18 条欠修） | **无冲突**：DK 已闭合 14 条，本计划是**新增能力**，走 AC-188 起的新验收条目 | DK 的 `ac_ids` 增加新条目，状态仍 `in_progress`／`partial` |
| `B1-S1-CY`（要验清单与归宿） | **相容**：M6/M7 生成的骨架正是 CY 要的形态；**CY 的两条机器判定不放宽** | 骨架生成后，空清单照样拒 |
| `B1-S1-DL`（真跑侧 12 条读数） | **无冲突**：M1–M5 是它的前置可用性改进，不改它的读数定义 | DL 的 `planned` 状态不变 |
| `packages/maef-adapter-opencode/**` | **不在本轮写面**：provider→端点映射放 `packages/maef-cli/src/`，`VERIFIED_PROVIDER_ROUTES` **只读参考** | 不改适配器包 |
| 业务仓 `meet-us/maef/standing-grants.json` | **不改**：那是负责人的文件 | 只读 |
| `templates/rounds/standing-grants.json` | **不改**：常设授权档是负责人的东西 | 只读 |

---

## 四、不可自动化的三项（自动化即伪造授权）

1. **三角色模型选择**——常设授权已固定取值（`minimax-cn-coding-plan-go` / `MiniMax-M2.7-highspeed`），但「沿用哪一个项目级选择」仍需负责人一句；框架自动沿用**已存在的**项目级选择（那是负责人此前给出的选择），无沿用且未给时拒开。
2. **本轮接受的风险与依赖例外**——只有负责人能接受。
3. **冻结摘要批准**——只有负责人能签；框架只负责把摘要准备好、把出处记清（出处可以是常设授权记录，**不得写成负责人逐字说过**）。

---

## 五、落账清单（一次改动落六处）

| 落点 | 写什么 |
|---|---|
| `.sop/docs/requirements.md` | 新验收条目（接 AC-188 起） |
| `.sop/tasks.json` | DK／CY 的 `ac_ids`／`implementation`／`tests`／`next_action`／`status_note` 更新（**不新增卡**，roadmap 阶段张数不变） |
| `docs/roadmap.md` | 新条目的阶段定位 |
| `docs/interfaces.md` | 新入口 **`maef work-loop round-start`**／**`maef work-loop closeout`**／**`maef doctor`**（`I-38`…`I-41`） |
| `docs/START-HERE.md` | 三份正本 sha256 对账 |
| `docs/requirements/MAEF-followup-backlog.md` | 四个数 |
| `.sop/docs/validation.md` | 真读数（真命令、退出码、边界） |

门禁：`npx vitest run packages`、`npx vitest run tests/project`、`python scripts/validate-kit.py`、`python .sop/runtime/sop.py sync` → `audit`。

---

## 六、本轮不做（明确留白）

- **不自动批准冻结摘要**：批准记录里写「出处是常设授权」，不写「负责人逐字说过」。
- **不自动接受风险与依赖例外**。
- **不把额度探测变成闸门**：探测只产生读数，不挡开跑。
- **不读凭据值**：只报环境变量名。
- **不开任何一轮真实轮次**：本轮读数全部来自定向用例与本地实测。
- **不做 Git 写入**、不发布部署、不改业务仓授权档、不代签验收。

---

## 七、落地结果（本轮实际做出来的，2026-12-03）

这一节是**上面那份计划做完之后的实况**。入口名以这里为准（第一节与第三节里写的名字是计划期的名字，实际落地时避开了与既有 `maef work-loop start --config` 的撞车）。

### 7.1 三个新入口（实际命名）

| 入口 | 干什么 | 落点 |
|---|---|---|
| **`maef work-loop round-start --project <dir> --card <card> [--request <file>] [--plan <file>] [--profile <grant.json>] [--runtime-root <path>] [--project-ref <id>] [--provider <id> --model <id>] [--budget <n>] [--accepted-risks <id,id>] [--accepted-dependency-exception <id>]`** | 一条命令把轮次备起来：轮次名、两个端口、运行时安装、机器数据根、三角色模型、常设授权档**全部推导**；请求稿与执行计划以**骨架**写出；**两段式**（第一次只写请求骨架并停，**不进 `runs/`**、**不消耗轮次序号**；第二次带 `--request` 备料并写计划骨架） | `packages/maef-cli/src/round-start.ts`、`packages/maef-cli/src/round-identity.ts`、`packages/maef-cli/src/free-port.ts` |
| **`maef work-loop closeout --spec <file> [--run-id <id>] [--format text\|json]`** | 一次读全**十条**收口读数；要验清单**逐条**给判词；缺项写 `not_verified`；**人工验收恒为 `not_verified`** | `packages/maef-cli/src/closeout.ts` |
| **`maef doctor [--project <dir>] [--format text\|json]`** | 开跑前的机器自检；**凭据只报变量名**；**不启动任何东西、不改任何文件**；退出码 0／3 | `packages/maef-cli/src/doctor.ts` |

额度探测：`maef quota probe` 的 `--endpoint` 与 `--credential-env` **可以省**（按 provider 映射，映射表在 `packages/maef-cli/src/quota-endpoints.ts`，每条带证据出处）；`maef work-loop run` 前**自动探测一次**，读数落额度台账与本轮证据副本 `evidence/quota-reading.json`。

### 7.2 M1–M8 逐条对照

| 编号 | 状态 | 落地 |
|---|---|---|
| M1 | **已做** | `round-start` + `round-identity`（轮次名、两个端口、两个根、卡片绑定、常设授权档、模型沿用、运行时二进制） |
| M2 | **已做** | `quota-endpoints`（provider→端点／凭据变量名，带证据）、`quota-probe`（凭据来源可注入 `env`）、`pre-run-quota`（开跑前读数＋证据副本）；**探测结果不作为开跑的闸门**；退出码语义一字未改 |
| M3 | **已做** | `closeout` |
| M4 | **已做** | `doctor`（另含知识源检查项） |
| M5 | **已做** | 角色模型按项目沿用（`readReusedRoleModelChoice`）；**没有沿用且没给时仍以 `model_selection_required` 拒**（退出码 3） |
| M6 | **已做** | 请求骨架（`requestSkeleton`）；模板侧说明补进 `templates/rounds/morgan-led-task.md` |
| M7 | **已做** | 执行计划骨架（`planSkeleton`）；**只有占位行时拒**（`execution_plan_missing`） |
| M8 | **已做，且超出原范围** | 框架缺陷 F-1…F-4 **同时修复**（原来只计划留用例） |

### 7.3 框架自身缺陷四条（本轮同时修复）

| 编号 | 原来的现象 | 本轮怎么修 | 落点 |
|---|---|---|---|
| F-1 | 两轮抢同一个端口 | 保留端口 **4096** 不分配；两个端口**必不相同**；同项目既有轮次冻结 spec 里的 `instance_port`／`core_port` **一律排除** | `free-port.ts`、`round-identity.ts`（`claimedPortsOfProject`） |
| F-2 | 知识源摘要与声明版本不符，**在轮中**被掐死 | 改在**请求侧**拒开：`knowledge_source_mismatch`（退出码 3）；**项目没有事实清单时不拒**（没声明的事实不猜） | `knowledge-preflight.ts`、`round-start.ts` |
| F-3 | 上游套餐额度到顶，第一个派工即被挡住、**零读数** | 开跑前探测一次；读数落额度台账与 `evidence/quota-reading.json`；**凭据变量没有值时记「未取得」，永不挡开跑** | `pre-run-quota.ts`、`quota-endpoints.ts` |
| F-4 | 事实清单的来源文件**在开跑前就已被改**，整轮跑到一半才被绑定守卫掐死（`baseline_version_mismatch`） | 同样改在**开跑前**被问：请求侧拒开（`knowledge_source_mismatch`）；**轮内那条既有规则一字未改**——来源文件在写面之内按派生轨处理、在写面之外被改仍拦停（`R-FIX-236` 的窄修法照旧） | `knowledge-preflight.ts` |

### 7.4 骨架不是后门（收紧，不是放宽）

- 执行计划里**只有占位行**时拒绝，理由是「这一轮的计划没有自己的内容」（`packages/maef-runner/src/plan.ts` 的 `planCarriesContent`）。
- 占位行**不算**「要验清单」条目；**空清单照旧拒**（`verification_checklist_missing`，退出码 3）。
- 既有拒绝**一条都没有被放宽**。

### 7.5 读数

真读数在 `.sop/docs/validation.md` 的「2026-12-03 追加：请求侧启动成本下降（路线甲）的读数」一节：`npx vitest run packages` 退出码 0（134 文件／1559 通过／1 跳过／0 失败）、`npx vitest run tests/project` 退出码 0（7 文件／56 通过）、`python scripts/validate-kit.py` 退出码 0（**118** 张卡／**133** 行分流）、`python .sop/runtime/sop.py sync` → `check` → `audit` 全部退出码 0、`npx tsc -b` 与 `npx eslint` 退出码 0。定向用例：新增 **32 条**（`round-start` 9、`closeout` 5、`doctor` 5、`quota-endpoints` 4、`framework-defects` 9），全通过。

**一处如实登记**：`packages` 那一套用例在本轮重复跑 **9** 次，**8 次全绿**，**1 次**出现 1 条失败——原因是 vitest 报告「worker 终止超时」把一个测试文件从中途掐断，**不是断言红**，而那一次没有把失败用例的名字留下来，所以那一条的归属**未取证**。

**账面**：验收条目由 **187** 条增到 **197** 条（`AC-188`…`AC-197`），**任务卡仍是 118 张**（不新增卡），落在 `B1-S1-DK`（代码面 9 条）与 `B1-S1-CY`（模板面 1 条）。

### 7.6 这一轮明确没有做的

**没有开任何一轮、没有厂商调用、没有断网、没有连开发库、没有 Git 写入、没有改业务仓的常设授权档、没有读凭据值、没有代签人工验收、没有自动接受风险与依赖例外、没有自动批准冻结摘要。** 四样必须人给的（业务判据、三角色模型、本轮接受的风险与依赖例外、冻结摘要批准）**一项都没有被自动化**。

---

## 八、闭环实测与入口收窄（2026-12-03 追加）

### 8.1 为什么补这一节

上面 7.5 的读数**全部来自定向用例与门禁**：它们证明每一步各自成立，**没有证明这条链连起来成立**。补一次**真实命令行**的闭环，是把「一条命令把轮次备起来」这句话从用例里搬到机器上。

### 8.2 闭环怎么跑的（真实命令行，临时数据根）

数据根用临时目录 `C:\Users\<user>\AppData\Local\Temp\opencode\maef-loop2`，**不碰机器真实数据根**（`F:\maef-runtime`）；项目是本仓，卡是 `B1-S1-DK`，常设授权档用本仓那一份（`templates/rounds/standing-grants-maef.json`）。

| 步 | 命令 | 退出码 | 读数 |
|---|---|---|---|
| 1 | `maef work-loop round-start --project … --card B1-S1-DK --profile … --provider minimax-cn-coding-plan-go --model MiniMax-M2.7-highspeed --runtime-root <临时>` | **3** | `request_missing`：写出请求骨架 `requests/maef-20261203-1-request.md`；**没有建 `runs/`**，**没有消耗轮次序号** |
| 2 | 填好请求稿后，同一条命令加 `--request <请求稿>` | **3** | `execution_plan_missing`：备料成功，写出计划骨架 `runs/maef-20261203-1/materials/plan/maef-20261203-1-execution-plan.md`；轮次名仍是 `maef-20261203-1` |
| 3 | 填好执行计划后，同一条命令再加 `--request <请求稿>` | **0** | `ok:true`，冻结件 `runs/maef-20261203-1/materials/managed/round-spec.json`，备料摘要 `deba1595…`，下一步指向 `maef work-loop approval` |
| 4 | 再跑一次同一条命令 | **0** | `ok:true`，**同一份 spec、同一个摘要**；`runs/` 下**只有一个**轮次目录 |
| 5 | `maef work-loop closeout --spec <冻结件> --format json` | **0** | **十条读数**一次读全；「要验清单」三条逐条给判词（`not_taken`，因为这一轮没有真跑）；取不到的读数写 `not_verified` 并说清卡在哪一步（`missing_ledger`）；**人工验收恒为 `not_verified`** |

### 8.3 闭环读出来的真缺陷（已修）

**第一次跑闭环就撞上一个真缺陷**：第 3 步拿到的轮次名变成了 `maef-20261203-2`，计划路径也跟着换了——**上一轮填好的计划根本不是这一次要读的那份**，两段式流程走不下去；每跑一次还多留一个孤儿轮次目录、多消耗一个轮次序号。

根因：`deriveRunId` 每次都去数 `<数据根>/projects/<项目>/runs/` 下的目录，第二次调用已经建了 `runs/maef-20261203-1/`，第三次就推导出 `-2`。**轮次身份不是从「这一轮」推出来的，是从「数据根里已有几个目录」推出来的。**

修法（三处，都在新代码里，不动既有规则）：

1. `runIdOfRequestFile`：**请求稿的文件名**里带着轮次名时（`<项目>-<日期>-<序号>-request.md`），就复用那一个轮次。
2. `runIdOfRequestContent`：**请求稿的内容**认回自己的那一轮——程序把每一轮的请求稿复制进 `<数据根>/projects/<项目>/requests/<轮次>-request.md`，回来的请求稿按内容对上号；**对上多个就不猜**。
3. `existingRoundOf`：已经在那里的轮次**沿用它自己的 spec、两个端口与计划文件**；已经冻结的轮次**读回同一份 spec 与同一个摘要**，不重复冻结。

顺带修掉一处：冻结那一步原来不接收命令行给的模型路线（`prepareRound` 只读项目偏好里的选择），临时数据根下没有偏好 → 冻结直接被拒。现在命令行给的路线按「仅本轮」（`reuse: "once"`）传进冻结，**不写机器的偏好**；项目已有的沿用选择照旧由冻结自己读。

### 8.4 入口收窄（负责人 2026-12-03 追问后的追加）

负责人问：**harness 的接口契约改了，文档更新了吗？后面接手的 Agent 知道新契约吗？入口要收窄，不能靠提示词。**

- **文档**：`docs/interfaces.md` 已补 `I-38`…`I-41`（本次三个新入口与额度读数），本节再补 `I-42`（入口契约）。
- **但光有文档不够**：入口文件 `AGENTS.md` 与 `docs/START-HERE.md` 里**原本一个字都没提**这三个新入口——后面接手的 Agent 从入口读起，读到的还是旧世界。
- **收窄的做法**（四条，都不靠提示词）：
  1. **契约由程序给出**：`maef harness contract`（`text`／`json`）。规则写在 `packages/maef-cli/src/harness-contract.ts` 这一个地方；文档与提示词只**点名**它。
  2. **底层入口被用到时被指回入口**：`package`／`prepare`／`start --config`／`resume-run` 在标准错误上打一行指向；**行为一个字未改**。
  3. **`maef doctor` 的输出末尾写着入口**，`maef --help` 把请求侧的四条放在最前面、底层条目逐条标注。
  4. **机器检查** `tests/project/harness-entry.test.ts`：入口文件、入口文档、任务书模板三处**必须点名**这条入口与这条契约命令，哪一处不点名就判失败。

**四样必须人给的没有被多自动化一件**：契约命令只说「这四样只能人给」，程序一件也不代给。
### 8.5 并行冲突面查出的两处真缺陷（2026-12-03 后半段追加）

**为什么补这一节**：负责人问「同项目另一会话并行跑另一个任务会不会冲突」。把共享面逐条查完之后，**并行冲突面里查出两处真缺陷**——两处都是「程序自以为避开了，其实没有」。两处都已修好，各有定向用例与真实并发实测。

**缺陷一：端口排除读错了路径**（`AC-201`）

- 现象：同项目既有轮次的两个端口**没有被排除**——排除名单实际是空的，程序会把已被占用的端口再分出去，轮次在开跑前就死，错误里一个字都不提端口。
- 根因：排除时读的是 `<轮次>/spec/round-spec.json`，而机器真实写的是 `<轮次>/materials/spec/round-spec.json`（草稿件）与 `<轮次>/materials/managed/round-spec.json`（冻结件）。
- 修法：读真实布局的三处（旧布局**保留兼容**），并把**正在认领、还没写出 spec 的轮次**的端口从认领文件 `requests/.claims/<轮次>.claim` 读出。
- 实测：真实数据根 `F:\maef-runtime` 上，项目 `maef` 的排除数由 `[]` 变为 `[58472, 58572]`，项目 `meetus` 读出 18 个端口。

**缺陷二：轮次名认领不是独占的**（`AC-202`）

- 现象：同一项目的两个会话**同刻**启动，拿到**同一个轮次名**；第二个会话写进第一个会话的轮次目录。
- 根因：轮次名是「数一下数据根里已有几个目录」推出来的（只看 `runs/`），两个会话在同一时刻数到同一个数；名字与端口**分两步**拿，中间有缝。
- 修法：轮次名与两个端口在**一个独占步骤**里认领——项目级文件锁（`projects/<项目>/.round-claim.lock`，死会话留下的锁 60 秒后接管）＋ 以**独占标志**写的认领文件（`requests/.claims/<轮次>.claim`，认领文件里**同时记下该轮的两个端口**）。
- 实测（临时数据根，两个真实 `cmd.exe` 进程并行）：一个会话得 `maef-20261203-1` 与端口 45100／45101，另一个得 `maef-20261203-2` 与端口 45102／45103；两份请求稿各自独立，两份认领文件各记自己的两个端口。

**实现中踩到并修掉的一处**：项目锁最初用同步等待（`Atomics.wait`）实现——那会把事件循环一起冻住，与持锁的会话互相等，并发用例直接死锁 30 秒失败。已改为真正的异步等待。

**落点**：`packages/maef-cli/src/round-identity.ts`（`claimedPortsOfProject`、`claimRoundWithPorts`、`claimOfRound`、`usedRoundNumbers`、`deriveRoundIdentity`）；**用例**：`packages/maef-cli/tests/framework-defects.test.ts`（端口三条）、`packages/maef-cli/tests/round-start.test.ts`（两会话同刻启动一条，共 12 条）。

**这一段没有做**：没有开任何真实轮次、没有厂商调用、没有断网、没有 Git 写入、没有代签人工验收、没有读凭据值（只报变量名）。
