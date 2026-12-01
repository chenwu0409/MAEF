# run-02 最终前置方案：可执行的检查停点、统一的指令来源与事实勘误

2026-11-18。项目 `F:/projects/MAEF`，分支 `b1-dev`，HEAD `6358b93`。本包**只做方案与勘误**：未启动实例/Session、未调用模型、未读取凭据、未改数据库、未改应用/插件/测试/脚本代码、未新增依赖、未改锁文件、未做 Git 暂存/提交/push。

依据：`docs/reviews/MAEF-run-02-preflight-independent-review.md`（独立复核的 PF-01、PF-02 与 5 条事实勘误）、`docs/reviews/MAEF-run-02-preflight-assessment.md`（上一包核实）、`docs/tasks/MAEF-three-role-run-02-proposal.md`（上一包方案）、以及本包对 `packages/maef-cli/src/work-loop-commands.ts`、`packages/maef-orchestrator/src/{service,port,team}.ts`、`packages/maef-adapter-opencode/src/{work-loop-port,team-gateway}.ts`、`tests/fixtures/native-service.ts` 的**只读**核对。

**本文件不是运行批准。** 它给出方案、一份待签发的有限实施合同，以及在实施与独立复核之后**一次**批复用的合并批准请求。

---

## 0. 一页纸结论（大白话）

### 0.1 推荐方案是什么，为什么选它

**推荐：把「首条 prompt 之前的指令来源核对」做成宿主进程内的一处窄检查，插在「三个会话已建好」与「第一条消息发出」之间；同时把 run-02 的外部指令允许集合定为**空**。**

为什么是它：

1. 真实代码里，**会话只在 `ensureTeam` 里创建，prompt 只经 `port.send` 发出**（§1.1）。因此「会话已存在、prompt 尚未发出」在代码上是一个**确定存在的窗口**，插进去的检查**必然**早于首条 prompt，不需要抢时间、不需要轮询、也不需要外部脚本配合。
2. 外部脚本**做不到**这件事：CLI 的一条命令内部连续完成建会话→起 run→发第一条 prompt，命令返回时第一条 prompt 已经发出；命令结束后再查就是**事后**（PF-01 的核心）。所以「检查必须由宿主自己执行」是代码事实，不是偏好。
3. 允许集合定为空，是把 PF-02 变成**可判定**的：只要运行时自己发现了一条我们没登记的指令（仓库里的 `AGENTS.md`、用户全局 `AGENTS.md`、某个插件、技能、命令、会话指令条目），运行就**停止**，而不是「登记过路径就放行」。上一轮 run-01 的事实正好说明为什么：仓库根 `AGENTS.md` 全文被读入并注入三个会话，而当时没人登记过它。
4. 代价是**诚实**的：这一层只保证「我们登记过的东西」和「我们没发现别的东西」，**不保证**运行时最终组装的指令快照——那个快照在首条 prompt 时才生成，且**我们无法前置取得**。这一点写进残余风险，不写成隔离承诺。

### 0.2 是否需要最小代码变更

**需要，且只需要一处窄改动。** 不改产品架构、不改协议、不改 schema、不改角色底座、不改门禁。

| 需要改 | 为什么必须改 |
|---|---|
| 宿主（CLI）在 `ensureTeam` 之后、`service.start` 之前调用一次「指令来源核对」，失败即拒绝 | 这是**唯一**能保证「会话已建、首条 prompt 未发」的停点；外部脚本无法插入（§1.4） |
| 适配器增加几个**只读**的原生读取方法（会话指令条目 / 插件 / 命令 / 技能 / 配置） | 现有网关只有 `create` / `read` / `models`，没有读指令载体的方法 |
| 一个新模块承载「允许集合 + 核对逻辑」，纯函数、可注入 | 让规则可单测、可合成验证，不散落成 if 语句 |
| 合成测试与测试夹具补 4 个只读端点 | 现有集成测试用假原生服务；新增的只读调用必须由夹具提供，否则既有测试会因「端点 404 ⇒ 判失败关闭」而变红 |

**不需要**改的：`policies/coding-team.json`、schemas、`packages/maef-core`、GUI、桌面面板、协议信封、预算与派发逻辑、门禁规则。

### 0.3 若需要，给出完整可签发的有限实施合同

见 **§4**（文件范围、AC、负例、证据、停止条件、复核安排）。本包**只提出**，不实现。

### 0.4 实施并独立复核后，合并成一次运行批准请求的确切内容

见 **§6**：把上一包的「六项」与提案的「八项」合并为**一张单批复复表**（R-01…R-16），负责人**一次**批复即可形成 run-02 的运行批准；每项带默认建议与不批准的后果，不再分两轮追问。

---

## 1. PF-01：确实可执行的检查停点

### 1.1 真实代码路径（只读核对，2026-11-18）

| 步骤 | 位置 | 事实 |
|---|---|---|
| 范围检查 | `packages/maef-cli/src/work-loop-commands.ts:653`（`verifyWorkLoopScope`） | 12 项检查，**在任何副作用之前**；失败 → 抛 `FORBIDDEN`，无会话、无派发、无 run |
| 创建三个会话 | `work-loop-commands.ts:805`（`ensureTeam`）→ `packages/maef-orchestrator/src/team.ts:277` | 会话由 `NativeTeamGateway.create`（`team-gateway.ts:107`，`POST /api/session`，body 带 `location.directory`）创建 |
| 会话事实核对 | `team.ts:219-255`（`verifyNativeBinding`） | **已经**核对：目录、agent、模型、权限策略；不一致 → 冲突，团队不成立 |
| 写 run 与首条派发 | `work-loop-commands.ts:833`（`service.start`）→ `packages/maef-orchestrator/src/service.ts:262,320-337` | run、角色绑定、**第一条派发（prepared，未发）**与预算在**同一事务**写入 |
| 驱动 | `work-loop-commands.ts:844`（`service.advance`）→ `service.ts:342` | 循环步进，直到结束/等待 |
| 真正发送 | `service.ts:1101-1119`（`claimDispatch` → `this.port.send`）→ `packages/maef-adapter-opencode/src/work-loop-port.ts:143-185` | **唯一**的 prompt 出口：`POST /api/session/{sessionID}/prompt`（body `{id, text, metadata}`） |

**由此得到三个硬事实：**

- **(F1)** 在 `ensureTeam` 返回之后、`service.start` 之前，**会话已存在、还没有任何 prompt、还没有任何 run、还没有任何预算消耗**。
- **(F2)** 一个会话的**首条 prompt** 只可能由 `port.send` 发出；编排器是第 1 条派发（`service.ts:328-336`），Builder 是第 2 条，Guardian 是第 4 条 ⇒ **三个会话的首条 prompt 在时间上是分开的**，Builder/Guardian 的首条 prompt 距建会话更远。
- **(F3)** `WorkLoopService.open({epoch: randomUUID()})`（`work-loop-commands.ts:784`）每次进程一个新纪元；`service.ts:1104-1107` 规定：prepared 派发若属别的纪元 ⇒ `markUnknown("owner_changed_before_send")` ⇒ **不可再发**。⇒ **跨进程拆分「准备 / 发送」两段不可行**（除非持久化纪元并新增「已准备未启动」状态，改动面与风险都显著变大）。

### 1.2 第一类：可以在启动 work-loop **之前**完成的检查

这些都不需要会话存在，全部是只读；执行时点＝**实例已启动、`maef work-loop start` 尚未执行** ⇒ 此时**零 Session、零 prompt、零模型请求、零额度消耗**。

| # | 检查 | 手段 | 判定 | 现状 |
|---|---|---|---|---|
| A1 | 端口空闲、凭据存在性、配置合法、fixture 已复制 | 既有 12 项范围检查 + 脚本 | 任一不过 → 停止 | 已有 |
| A2 | **指令发现链静态判定**：从会话目录（＝`config.project_dir`，宿主在 create 里写入 `location.directory`）**向上每一级直到盘符根**是否存在 `AGENTS.md` | 只查存在性，**不读内容** | **必须为 0** | **新增**（外部脚本，零代码改动） |
| A3 | **全局来源**：隔离实例的全局配置目录（`OPENCODE_CONFIG_DIR`）内是否存在 `AGENTS.md` | 只查存在性 | **必须为 0** | **新增** |
| A4 | **实例级指令载体清单**：`GET /api/plugin`、`GET /api/command`、`GET /api/skill`、`GET /api/config` | 只读 GET | 必须**逐条命中批准集合**（run-02 ＝ 空） | **新增** |
| A5 | 实例工作目录与模型目录 | `GET /api/location`、`GET /api/model?location[directory]=…` | 与批准一致 | 部分已有（`runtime_model_catalogue`） |
| A6 | 合成 fixture 的祖先链（`F:\projects\MAEF` 一侧） | 只查存在性 | 链上不得有 `AGENTS.md` | 已有（proposal §5.1 第 4 项） |

> **A2 为什么用「向上到盘符根」而不是「止于项目目录 / 家目录」**：静态证据显示边界规则是 `stop = 家目录（会话目录在家目录内时）否则 项目目录`（`AGENTS.md` 从会话目录向上找）。边界规则本身在不同安装/目录布局下**未实测**，而 A2 取的是**两种假设的并集上界** ⇒ 只要 A2 为 0，两种边界下都必然为 0。**这是更强的条件，不是更弱的近似。**

### 1.3 第二类：必须等三个会话创建后才能完成的检查

| # | 检查 | 为什么必须等会话 | 手段 | 现状 |
|---|---|---|---|---|
| B1 | **会话的 API 管理指令条目**必须为空 | 条目按会话存放 | `GET /api/experimental/session/{sessionID}/instructions/entries` | **新增**（唯一真正新增的会话级检查） |
| B2 | 会话事实：目录 / agent / 模型 / 权限 | 会话记录在创建后才有 | `GET /api/session/{sessionID}` | **已有**（`verifyNativeBinding`，`team.ts:219-255`） |
| B3 | 指令文件**内容**的最后一次读取与哈希比对 | 内容可能在检查之后被改 | 直接读盘（同一台机器） | **新增**（缩小窗口，不消除，见 §1.6） |
| B4 | 插件/技能在**会话创建后**的最终清单 | 插件可能在会话创建时初始化 | 复用 A4 的只读 GET，再查一次 | **新增**（同一实现，两个调用点） |

### 1.4 第二类检查如何**可靠地**发生在首条 prompt 之前

**结论：B 类检查必须由宿主进程内的一段代码执行，插在 `work-loop-commands.ts` 的 `ensureTeam` 成功分支之后、`service.start`（第 833 行）之前。**

**为什么这样就「可靠」：**

- 由 (F1)：该位置会话已存在、**没有任何 prompt 被发出过**（prompt 的唯一出口是 `port.send`）。
- 由 (F2)：编排器的首条 prompt 在 `advance` 内、`service.start` 之后才发 ⇒ 核对必然早于它；Builder/Guardian 的首条 prompt 更晚 ⇒ 核对也早于它们，但**窗口更大** ⇒ 这两类会话再叠加 §4 合同里的「首次发送前复检」（B3'，可选加强）。
- 由 (F3)：这是**唯一**不需要跨进程、不需要新状态机、不需要持久化纪元的可靠停点。

**为什么其它三种做法被排除（逐一说明，避免方案里出现不存在的插入点）：**

| 备选 | 为什么不行 |
|---|---|
| **轮询抢时间**（外部脚本在实例起来后不停查「会话是否已建、首条 prompt 是否已发」） | 轮询只能**观测**已经发生的事，不能**阻止**它发生；首条 prompt 与「会话已建」之间的间隔由宿主决定，外部无法插入 ⇒ 可能在轮询命中之前 prompt 已发。**明确不采用。** |
| **命令结束后补查** | 命令返回时第一条 prompt 已经发出、模型已经被调用 ⇒ 只能**事后**发现，且**首次调用无法撤回**。**明确不采用**，只作为事后核对手段保留（§1.6）。 |
| **拆成两个命令**（`work-loop prepare` + `work-loop dispatch`） | 由 (F3)：第二个进程打开同一账本时纪元不同，prepared 派发会被判 `owner_changed_before_send` ⇒ 派发变 unknown、不可再发。要修就得持久化纪元 + 新增「已准备未启动」运行状态 + 新的恢复语义 ⇒ 改动面从「一处窄检查」变成「运行状态机改造」，**与「最小」相悖**。**本轮不采用**；若将来需要「人工在两段之间介入」，应另立一包单独设计。 |

**失败行为（语义必须干净）：** 核对不通过 ⇒ 抛 `MaefError("FORBIDDEN", …)`，**在 `service.start` 之前** ⇒ 此时**没有 run、没有派发、没有预算消耗、没有 prompt、没有模型请求**；已创建的 3 个会话是**既有事实**，必须如实登记（会话创建是核对的前置条件，无法避免）。**不得**把失败降级为「警告后继续」。

### 1.5 推荐最小实现落点

见 **§4**（合同本体）。此处只给骨架：

```
startWorkLoopCommand()                                   packages/maef-cli/src/work-loop-commands.ts
 ├─ verifyWorkLoopScope(config)                          :653   ← 既有 12 项（第一类里 A1/A5）
 ├─ [新增] verifyInstructionSources(...)                 :833 前插入
 │    ├─ 逐会话 GET /api/experimental/session/{id}/instructions/entries   → 必须为空
 │    ├─ GET /api/plugin | /api/command | /api/skill | /api/config        → 必须命中允许集合（默认空）
 │    ├─ 从「会话记录回读到的目录」向上到盘符根，逐级查 AGENTS.md 是否存在   → 必须为 0
 │    ├─ 查隔离实例全局配置目录内的 AGENTS.md                              → 必须为 0
 │    └─ 允许集合中若登记了文件 → 读盘算 SHA-256 与登记值比对
 │    任一不通过 ⇒ throw MaefError("FORBIDDEN")  ⇒ 无 run / 无派发 / 无 prompt / 无模型请求
 ├─ service.start(...)                                   :833   ← 既有
 └─ service.advance(...)                                 :844   ← 既有（第一条 prompt 在这里发出）
```

**可选加强（B3'，把窗口压到「每个会话自己的首条 prompt 前」）**：在 `NativeWorkLoopPort.send()` 里，对**该会话的第一次** `send` 先复检一次允许集合，通过才发 POST；不通过 ⇒ 抛 `FORBIDDEN` ⇒ 该派发被 `service.ts:1136-1143` 记为 `unknown`（`send_failed`）且**永不重发**，run 暂停交回。**注意语义差别**：此时消息**确实没有发出**，但账本只能记成 unknown（宿主分不清「没发」与「可能发了」）⇒ 若采用，须在证据里写明这一点。**默认建议：不采用**（多一处不确定状态），除非负责人要求把 Builder/Guardian 的窗口也压到最小。

### 1.6 残余风险与事后核对（不承诺绝对隔离）

| 残余 | 为什么消不掉 | 缓解 | 事后核对方式（**不作为前置保证**） |
|---|---|---|---|
| 读取与发送之间的 TOCTOU 窗口 | 指令文件内容在**我们读完**与**运行时组装上下文**之间仍可被改 | 把读取放到**发送前一刻**；只允许**静态链上不存在**的 AGENTS.md（这样内容根本无意义） | 读实例库 `instruction_blob` / `instruction_state`，确认 `core/instructions` 未指向仓库路径；读 `GET /api/session/{id}/context` 看实际投递内容 |
| 无法前置取得「服务端最终指令快照」 | 内容在上下文组装（prompt 组装）时才被读取并注入；无只读接口能在首条 prompt 前返回已组装集合 | 输入侧重建核对（枚举候选 + 比对） | 同上（`/context` 与实例库） |
| 插件/技能在运行中加载 | 插件清单可能随实例状态变化 | 发送前再查一次清单 | 实例库 `instruction_blob` 中不得出现未登记内容 |
| 非 OS 级隔离 | 实例仍以用户身份运行；`deny_all` 只约束**角色工具通道** | 人工保留项 | 无（只能如实登记） |
| **首次调用无法撤回** | 一旦发出，模型已经被调用 | 靠 §1.4 的停点把概率降到最低 | 事后若发现未批准指令：**立即停止后续派发**，如实登记已发生的调用 |

**口径要求：** 事后核对**一律不得**写成前置保证；「未发现未批准指令」**不等于**「证明不存在未批准指令」。

---

## 2. PF-02：统一 run-02 允许的指令来源

### 2.1 四类来源与处置

| 类别 | 具体是什么 | run-02 处置 | 依据 |
|---|---|---|---|
| **① MAEF 通过消息注入的已批准底座与 fixture** | 角色底座（`policies/coding-team.json` 的共同八条 + 三角色正文，经唯一正式资产装配）、合成 fixture 的 `.sop/docs/constitution.md` 与任务卡、`task_input` | **允许** | 它们在 **prompt 正文**里，由宿主装配，不是运行时「发现」的指令；且受既有绑定约束（baseline 版本 + SHA-256） |
| **② 必要的原生内置提示** | 运行时自己生成的内置上下文键：`core/codemode`、`core/date`、`core/environment`、`core/reference-guidance`、`core/skill-guidance`、`core/mcp-guidance`、`core/packages/gaxios` | **允许（例外类别）**，但登记方式见 §2.3 | 内容由运行时生成，**无法预先逐字固定**；只能按**键集合**登记。注：`core/instructions` **不在**此列——它正是要被约束的那个 |
| **③ 额外发现的文件指令** | 任何位置的 `AGENTS.md`（仓库根、用户家目录、祖先链、fixture 内） | **默认不允许**（允许集合为空） | PF-02；run-01 的事实（仓库根 AGENTS.md 全文被注入三个会话） |
| **④ 额外发现的插件 / 命令 / 技能 / 会话指令条目 / 配置条目** | `GET /api/plugin`、`/api/command`、`/api/skill`、`/api/experimental/session/{id}/instructions/entries`、配置里的 `instruction` 条目 | **默认不允许**（允许集合为空） | PF-02：「不得自动放行」 |

### 2.2 默认允许集合为空；例外必须具体

- **默认**：③ 与 ④ 的允许集合为**空集**。空集意味着「运行时自己发现的任何文件/插件/技能/条目」都会导致**停止**。
- **例外登记格式（必须逐项列全，缺项即视为未批准）**：绝对路径 **+** SHA-256 **+** 用途（一句话）**+** 有效期（到期即失效，不自动顺延）**+** 停止条件 **+** 待批状态（负责人签字/日期）。本包**不代批任何例外**。
- **run-02 现有例外：无。** 若负责人要放开某一项，按上表逐项列全后再写进运行配置。

### 2.3 明确更正上一包的三处表述

| 上一包（assessment） | 本包更正 |
|---|---|
| §4.3「允许内容」把 `F:/projects/MAEF/AGENTS.md` 列为可接受指令 | **更正**：该文件**不得**成为产品角色的白名单条目。它面向**外部开发执行者**（本仓库的 OpenCode 会话），与三个产品角色无关；**哈希正确只能证明文件没被改，不能证明内容适合产品角色**。run-02 的允许集合为空 ⇒ 该文件**不在**其中 |
| §六第 3 项「若必须留在仓库内，则以该文件 SHA-256 作为唯一登记条目」 | **更正**：默认**不**留在仓库内（fixture 迁出仓库是 proposal §2.3 的 A 项，已是既定目标）；即便留在仓库内，也**不得**把该文件登记为允许指令 |
| §4.3 第 5 项「全局配置指令文件（若存在且经登记）」 | **更正**：用户全局 `AGENTS.md` **不得自动放行**；要放行必须按 §2.2 的例外格式逐项列全并获批 |

**内置提示类别的登记方式**：因内容无法预先固定，登记为「**键集合 + 用途 + 待批状态**」，并**附带一条约束**：核对时若出现**上述七个键以外**的内置键（含 `core/instructions` 指向未登记来源），判为**不可判定 ⇒ 失败关闭**。

### 2.4 与 PF-01 的关系

PF-02 定「**允许什么**」，PF-01 定「**什么时候查、查不到怎么办**」。两者缺一不可：只有 PF-02 没有 PF-01，允许集合会变成一张没人执行的清单；只有 PF-01 没有 PF-02，核对会把仓库根 `AGENTS.md` 这种「哈希正确但角色不适用」的文件当成合法输入放行。

---

## 3. 事实勘误（保留历史，只做追加更正）

| # | 勘误 | 依据 |
|---|---|---|
| E1 | **TOCTOU**：assessment §4.3 第 3 步写「消除『核对后、写 prompt 前』被改动的 TOCTOU 窗口」——**错误**。发送前读取**只能缩小**窗口，**不能消除**。改为：「把窗口压到最小的一次读取；剩余窗口登记为残余风险」 | 独立复核第 1 条；文件读取与运行时组装上下文之间没有任何原子性保证 |
| E2 | **依赖边错误**：assessment §2.1 表中「`parent-module@1.0.1 → picomatch@4.0.7`」——**删除**。真实锁文件与已安装 `package.json`：`parent-module@1.0.1` 依赖 `callsites@^3.0.0`，**不依赖 picomatch** | `pnpm-lock.yaml:1051-1053,2094`；`node_modules/.pnpm/parent-module@1.0.1/.../package.json` |
| E3 | **picomatch 的真实引入边（修正后）**：`vitest@5.1.0`、`vite@8.3.8` **直接**依赖 `picomatch@^4.0.7`；`tinyglobby@0.2.17` **直接**依赖 `picomatch@^4.0.4` **与** `fdir@^6.5.0`，`fdir@6.5.0` 的 **peer** 解析到 `picomatch@4.0.7`；`@typescript-eslint/typescript-estree@8.72.2` 经 `tinyglobby` 引入 | 已安装包 `package.json`（`tinyglobby`/`fdir`/`vite`/`vitest`） |
| E4 | **「不可达 / 不存在输入路径」的适用范围**：只限于**已审查的仓库开发调用点**与**本次无工具演练路径**，**不外推**到整个 OpenCode 二进制。「没有直接 import」**不等于**「没有传递调用」。OpenCode 内嵌 minimatch 的版本与可达性**继续保留为未知**；工具拒绝（deny-all）**未实测** | 独立复核第 3 条；本包仍**未**取得内嵌副本版本 |
| E5 | **公告的穷尽性**：picomatch 公告在**本次查询时未提供修复版本**，而不是「没有修复版」；「只能等 4.0.8 或换大版本」**不是**穷尽性处置结论，不据此自动授权升级 | 独立复核第 4 条；公告内容随时间变化 |
| E6 | **`source_unchanged=true` 的含义**：只证明**该次 verify 期间**输入未变，**不覆盖**之后的 `docs/**` 追加。本包不为此反复重跑全套门禁 | 独立复核第 5 条 |
| E7 | **门禁事实保留**：`security` / `verify` 仍为**失败**（失败项仅 `security` 的依赖审计），证据保留；本包**不改门禁规则、不自动批准风险例外**、不升级依赖、不改锁文件 | 上一包实测（`20261118T014129-a8f62d0c`） |

> 删掉一条错误依赖边（E2）**不改变**主要判断：picomatch 仍只经**开发工具链**进入根锁、MAEF 源码仍零引用、仓库内 glob 模式仍全是固定字面量、**本次无工具演练的执行路径仍不可达**（限于已审查的调用路径，E4）。

---

## 4. 有限实施合同（待签发；本包不实现）

### 4.1 文件范围（逐个说明）

| # | 文件 | 改动 | 说明 |
|---|---|---|---|
| F1 | `packages/maef-adapter-opencode/src/instruction-sources.ts`（**新建**） | 新增 | 承载「允许集合」类型与纯函数 `checkInstructionSources(...)`：输入＝策略 + 只读客户端 + 会话 id 列表 + 会话目录 + 全局配置目录；输出＝`{ok, problems[], evidence[]}`。**默认允许集合为空**；任一未知/额外/不匹配来源 ⇒ `problems` 非空 |
| F2 | `packages/maef-adapter-opencode/src/team-gateway.ts` | 新增**只读**方法 | `sessionInstructionEntries(sessionId)`（`GET /api/experimental/session/{id}/instructions/entries`）、`plugins()`（`/api/plugin`）、`commands()`（`/api/command`）、`skills()`（`/api/skill`）、`config()`（`/api/config`）。**只 GET**；响应形状不可解析 ⇒ 抛 `CAPABILITY_UNAVAILABLE`（**不可判定即失败**）；不打印口令、不落盘 |
| F3 | `packages/maef-adapter-opencode/src/work-loop-port.ts` | **可选**（默认不做） | 若负责人采纳 B3'：新增 `preSendCheck?` 钩子，仅在该会话**首次** `send` 前调用一次；不通过 ⇒ 抛 `FORBIDDEN`，**不发** POST |
| F4 | `packages/maef-adapter-opencode/src/index.ts` | 导出 | 导出 F1/F2 的公开面，保持包的导出风格 |
| F5 | `packages/maef-cli/src/work-loop-commands.ts` | 新增调用点 + 配置字段 | ① `readWorkLoopConfig`：新增**可选** `scope.instruction_sources`（允许集合）与 `scope.global_config_dir`；② `startWorkLoopCommand`：在 `ensureTeam` 成功之后、`service.start`（第 833 行）**之前**调用 F1 的核对；失败 ⇒ 抛 `MaefError("FORBIDDEN")` |
| F6 | `packages/maef-cli/tests/instruction-sources.test.ts`（**新建**） | 合成测试 | 见 §4.4 |
| F7 | `tests/fixtures/native-service.ts` | 补 5 个只读端点 | 假原生服务需提供 `/api/experimental/session/{id}/instructions/entries`、`/api/plugin`、`/api/command`、`/api/skill`、`/api/config`；默认返回**空/已批准**集合，并可切换为「有未登记条目」以做负例 |
| F8 | `tests/integration/work-loop-cli.test.ts` | 更新测试配置 | 默认配置补 `scope.instruction_sources`（空允许集合）与 `scope.global_config_dir`（指向临时目录）；否则既有集成测试会因「缺省即失败关闭」而变红 |

**明确不改**：`policies/coding-team.json`；`schemas/**`；`packages/maef-core/**`；`packages/maef-orchestrator/src/{service,port,team,protocol,contracts}.ts`（**不改**预算、派发、归属、收口逻辑）；`packages/maef-gui/**`；`plugins/**`；`scripts/security-gate.mjs`；正式宪法与正式账本；`docs/source-lock.json`。

### 4.2 验收标准（AC，可判定）

| AC | 断言 |
|---|---|
| AC-PF01-1 | 在 `ensureTeam` 成功之后、`service.start` 之前存在**唯一一次**指令来源核对；核对失败时抛 `FORBIDDEN`，且**运行账本** `work_loop_runs` 与 `work_loop_dispatches` **无新增行**、**零** prompt POST、**零**模型请求 |
| AC-PF01-2 | 核对只使用**只读 GET**；不创建会话（会话由 `ensureTeam` 创建）、不改权限、不写实例状态 |
| AC-PF01-3 | 允许集合**缺省为空**；未登记的 plugin / command / skill / 会话指令条目 / 指令文件 / 配置 `instruction` 条目**一律**失败 |
| AC-PF01-4 | 合成测试覆盖 §4.4 列出的全部正负例，且断言「失败时 prompt POST 次数为 0」（用计数替身，不打真实网络） |
| AC-PF01-5 | 既有行为回归：`tests/integration/work-loop-cli.test.ts` 与 `packages/maef-orchestrator/tests/**` 全部仍通过；既有 12 项范围检查语义不变 |
| AC-PF02-1 | 策略中若出现 `F:/projects/MAEF/AGENTS.md`（或任何仓库内 `AGENTS.md`）**必须**判失败（有专门测试） |
| AC-PF02-2 | run-02 的允许集合为**空**：实例的 plugin / command / skill 清单非空即失败（有专门测试） |
| AC-PF02-3 | 内置类别按**键集合**登记：出现七个允许键之外的未知内置键（含 `core/instructions` 指向未登记来源）⇒ 判**不可判定**并失败 |
| AC-PF02-4 | 外部指令的**默认**允许集合为空这一事实写进代码注释与运行配置样例，不依赖口头约定 |

### 4.3 负例（必须被拒绝，且拒绝发生在发 prompt 之前）

| # | 负例 | 期望行为 |
|---|---|---|
| N1 | 实例存在未登记插件 | 失败关闭；prompt POST 计数 **0**；无 run/派发 |
| N2 | 会话上有非空的 API 管理指令条目 | 同上 |
| N3 | 会话目录向上**任一级**存在 `AGENTS.md`（含仓库根那种情形） | 同上 |
| N4 | 隔离实例全局配置目录内存在 `AGENTS.md` | 同上 |
| N5 | 配置里出现 `instruction` 条目 | 同上 |
| N6 | 只读端点返回**不可解析**的形状 / 404 / 超时 | 判**不可判定** ⇒ 失败关闭（**不得**降级为通过） |
| N7 | 策略中登记了 `F:/projects/MAEF/AGENTS.md` | **配置层**即失败（AC-PF02-1） |
| N8 | 允许集合为空且一切干净 | **通过**，且核对发生在第一条 prompt 之前（断言顺序：核对完成标记先于第一个 prompt POST） |

### 4.4 证据（落盘位置与形式）

| 证据 | 位置 |
|---|---|
| 合成测试输出与退出码 | CI/本地测试输出；测试文件在 `packages/maef-cli/tests/instruction-sources.test.ts` |
| 核对结果 JSON（允许集合、实际来源、判定、problems/evidence） | `build/three-role-live/run-02/evidence/`（run-02 运行时）或 `docs/reviews/`（实施复核时） |
| 代码改动摘要（文件清单 + 行数） | 实施复核报告 |
| 独立复核报告 | `docs/reviews/MAEF-run-02-preflight-gate-review.md`（文件名可另定） |

### 4.5 停止条件（任一命中即停止并交回，不重跑、不换模型/通路、不扩预算）

1. 合成测试任一失败；
2. 核对在真实实例上抛错、形状不可解析或超时（**不可判定**）；
3. 发现任何未登记的指令来源（含仓库根 `AGENTS.md` 被注入）；
4. 实施范围需要超出 §4.1 的文件清单；
5. 需要改 `policies/coding-team.json`、schemas、正式宪法/账本或门禁规则才能成立；
6. 实施引入新的外部依赖。

### 4.6 复核安排

实施完成后由**复核方**独立复核：核对 §4.2 的 AC 逐条、§4.3 的负例逐条、§4.1 的范围是否越界、以及「失败时 prompt POST 计数为 0」这一关键断言。**执行者自检只是事实报告**，不构成复核。

---

## 5. 若不实施最小改动（备选口径，供负责人选择）

**备选：不做代码改动，接受「会话级检查只能事后」。**

- 能做：§1.2 的 A1…A6（全部在启动前，零 Session、零 prompt）。
- 不能做：B1（会话指令条目）、B3（发送前最后一次内容比对）**只能在首条 prompt 之后**核对。
- 后果：**首次模型调用无法撤回**；若发现未批准指令，只能**立即停止后续派发**并如实登记。
- 明确写法：这是**接受残余**，不是「已检查通过」；不得写成前置保证。

**取舍建议：** 实施合同（§4）只动 5 个文件 + 1 个夹具 + 1 个测试文件，且能得到 §1.4 的确定停点；相比之下备选方案放弃的是**唯一**一条能让「未批准指令 → 不发请求」成立的路径。**建议实施**。

---

## 6. 合并成**一次**运行批准请求（实施并独立复核之后批复这一张表）

> 上一包的「六项」（assessment §六）与提案的「八项」（proposal §4.4）合并为下表。负责人**一次**批复即可形成 run-02 的运行批准；不再分两轮追问。每项带**默认建议**与**不批准的后果**。

### 第一部分：本次实施合同（§4）

| # | 事项 | 默认建议 | 不批准的后果 |
|---|---|---|---|
| R-01 | 批准 §4 的有限实施合同（文件范围 F1–F8、AC-PF01-1…5 / AC-PF02-1…4、负例 N1–N8、停止条件 §4.5） | 批准 | 无发送前停点，只能走 §5 备选（会话级检查全部事后） |

### 第二部分：run-02 运行批准本体（提案 §4.4 的八项）

| # | 事项 | 默认建议 | 不批准的后果 |
|---|---|---|---|
| R-02 | 新运行标识 `run-02`；新实例 1（`127.0.0.1:52021`）+ 新 Core 1（`52111`）+ 新 3 个互异顶层会话 + 预算 **9** + 墙钟 900000 ms + 单请求 60000 ms + 批准有效期 24 小时 | 批准 | 无运行批准 |
| R-03 | 模型/通路：`minimax-cn-coding-plan-go` / `MiniMax-M2.7-highspeed`；凭据变量 `MINIMAX_API_KEY_GO`（只经进程环境注入）；不新增付费、不换通路 | 批准 | 无运行批准 |
| R-04 | 隔离约束：proposal §2.3 的 **A+B+C**（fixture 迁出 Git 仓库、`OPENCODE_FILEWATCHER_DISABLE=1`、`OPENCODE_CONFIG_PROJECT_DISABLE=1`）；**不依赖**未证实的 D | 批准 | 仓库根 AGENTS.md 会被再次发现并注入（run-01 已实证） |
| R-05 | **残余边界接受**：进程级隔离不成立（实例以用户身份运行，`deny_all` 只约束角色工具通道）；首条 prompt 前**无法**取得服务端最终指令快照；首次有效指令**无法撤回** | 接受并写成显式保留项 | 本轮不执行，或改为先做沙箱方案 |
| R-06 | 允许改动范围：`build/three-role-live/run-02/`（gitignored）+ 仓库外临时目录下的合成 fixture 副本 + `docs/` 与 `.sop/` 下的治理登记与事实文档；不改应用代码/测试/脚本、不新增依赖、不改 `policies/coding-team.json`、不改正式宪法与正式账本 | 批准 | 无法留证 |
| R-07 | 失败即停：任何前置失败（`/api/model` 503、端口占用、范围检查不过、**指令来源核对不通过**）立即停止并交回，不重跑、不换模型/通路、不扩预算 | 批准 | 失败可能被重试掩盖 |
| R-08 | 一次实例启动规则：一次批准只允许启动 **1 个**实例进程；需要第二个即停止交回 | 批准 | 重演上一轮「一次授权内 2 个实例」的范围偏差 |
| R-09 | 证据保留：run-01 证据冻结只读；run-02 证据另存至独立复核完成 | 批准 | 证据可能被后续覆盖 |
| R-10 | 禁止项：工具回合负例、源码任务、扩 release 范围、Git 提交/push、发布/部署、生产访问、Desktop 注册、全局配置修改、新增付费 | 批准 | 边界不明 |

### 第三部分：依赖风险（assessment §2.5 候选 A）

| # | 事项 | 默认建议 | 不批准的后果 |
|---|---|---|---|
| R-11 | 接受**限定**依赖风险例外：范围＝根锁 `picomatch@4.0.7`（查询时未提供修复版本）与 `minimatch@10.2.6`（开发链），**不覆盖**桌面面板独立锁与 OpenCode 自带副本；期限＝「依赖升级/工具链变更、run-02 改带工具回合、OpenCode 升级、picomatch 出现修复版本、minimatch 可升 ≥11.0.1」任一先到者；停止条件＝「出现模型或用户可控的 glob 输入路径、picomatch 出修复版、minimatch 可升 11.0.1、演练改带工具回合、审计新增其他 high/critical」 | 接受（**仅限本次无工具合成任务**，不得延伸为源码/工具/生产授权） | `security`/`verify` 继续红，无法形成可执行的批准包 |
| R-12 | 处置另立一包（候选 B：`minimatch → 11.0.1` 需 override/上游放宽；候选 C：`picomatch` 上游修复待观察） | 批准另立 | 门禁红持续；**不因本轮批准而自动授权升级** |

### 第四部分：指令来源口径（PF-02）

| # | 事项 | 默认建议 | 不批准的后果 |
|---|---|---|---|
| R-13 | 采纳 §2 的允许来源分类：**外部指令来源默认允许集合为空**；仓库根 `F:/projects/MAEF/AGENTS.md`、用户全局 `AGENTS.md`、未登记插件/技能/命令/会话条目**一律不自动放行**；例外必须按 §2.2 逐项列全并获批 | 批准 | 指令边界不可判定 |
| R-14 | 采纳 §1.4 的停点口径：**核对在宿主进程内、首条 prompt 之前**；不采用轮询、不采用命令结束后补查；不承诺绝对隔离 | 批准 | 方案里会出现不存在的插入点 |

### 第五部分：治理

| # | 事项 | 默认建议 | 不批准的后果 |
|---|---|---|---|
| R-15 | 接受本包及实施包的**范围偏差登记不追认**口径（上一轮 `git stash` 属 Git 状态写入且超授权；本包与实施包均未自签例外/验收） | 接受 | 历史记录口径不一致 |
| R-16 | 独立复核安排：实施包由复核方独立复核；run-02 运行包的事实报告再由复核方复核 | 批准 | 执行者自检被当作复核 |

> **一次批复即可。** 若 R-01…R-16 中任一项被写为「不批准」或「改写」，请直接给出改写后的文字；**不需要**再逐条追问其余项。

---

## 7. 本包边界与实测

**做了**：只读核对 CLI / 编排器 / 适配器 / 测试夹具的实现与行号；只读核对锁文件与已安装包的依赖边（E2/E3）；只读提取 OpenCode 2.3.0 二进制中的内置上下文键集合（§2.1 ②）；产出本方案与对上一包的追加更正；登记治理记录。

**没做**：未启动实例/Session、未调用模型、未读凭据、未改数据库、未改应用/插件/测试/脚本代码、未新增依赖、未改锁文件、未改门禁规则、未自签例外或验收、未扩大 release 范围、未 Git 暂存/提交/push/发布/部署。

**仍未测 / 未知**：OpenCode 内嵌 minimatch 的确切版本与其在文件搜索调用点上的可达性；服务端指令发现逻辑与本包复算候选集的**一致性**（未在真实实例比对）；`/api/experimental/session/{id}/instructions/entries` 的**实际响应形状**（合同要求形状不可解析即失败关闭）；插件/技能在会话创建时的加载行为；deny-all 的真实拦截；§2.3(D) 插件配置可设性；进程级边界。

**本包门禁实测**：见交付报告（负责人可见的会话回复）中的真实退出码；`verify` **未**在本包重跑（上一包实测 `20261118T014129-a8f62d0c`：build/lint/test/integration 0、**security 1**、退出码 **1**），本包只改文档，**不因文档追加而反复重跑门禁追求变绿**。
