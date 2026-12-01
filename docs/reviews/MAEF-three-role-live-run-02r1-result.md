# run-02r1 真实运行事实报告

日期：2026-11-18。项目 `F:/projects/MAEF`，分支 `b1-dev`，HEAD `6358b93` + 未提交工作区。
执行者：OpenCode（普通 Build 会话）。**唯一驱动依据**：负责人在本轮会话中实际转交的书面指令（下称「本轮指令」），其绑定材料为
`docs/reviews/MAEF-three-role-environment-fix-final-closure.md`（最终独立复核）与
`docs/reviews/MAEF-three-role-environment-fix-final-snapshot.json`（代码快照），固定材料摘要 `20680cb3…769b0`。

**本轮结果：运行在门禁处失败关闭（fail-closed）。** 实例、Core、三个顶层 Session **都已真实建立**，但**首条提示没有发出**：
宿主在派发前因 **3 项技能的来源未获批准**（`[IS-08]`）拒绝了这次协作。因此**没有**任何协作成果产生。

本轮**没有**重跑、没有第二次尝试、没有自动重启/换模型/扩预算；**没有**任何 Git 写入、提交、推送、发布、部署或生产访问；
**没有**改动应用、脚本、测试或运行材料；**没有**改用户全局环境或配置；**没有**读取 `MINIMAX_API_KEY_GO` 以外的任何凭据，
**没有**读取用户全局配置正文。

---

## 0. 先用直白的话回答五个问题

### ① 三个角色是否自动创建并实际收到任务？

**创建了；没有收到任务。**

- **创建：确实自动创建了 3 个顶层 Session**（`orchestrator` / `builder` / `guardian`），三个都被**读回核实**过，工作目录都指向隔离工程目录
  `…\maef-run-02r1\project`，模型都固定为 `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed`，权限都是**全拒绝**
  （`{"action":"*","resource":"*","effect":"deny"}`）。Session id：`ses_maef_b754…1010c6`（orchestrator）、`ses_maef_c841…bf805f`（builder）、
  `ses_maef_2df2…f1dcbf9`（guardian），建立时刻 10:01:38。
- **收到任务：没有。** 派发数 **0**，会话消息 **0**，意图 **0**，角色视图 **0**，报告 **0**，暂停 **0**，事件 **0**；三个 Session 的
  `tokens_input/output/reasoning/cache` 全为 **0**、`cost` 全为 **0**、无任何模型推理发生。
- 原因：**宿主在发出第一条提示之前**被自己的指令来源门禁拦住（见 ②）。Session 是「先建后拦」，拦下来时还没有任何角色被交过活。

### ② Builder 是否交出三个完整场景正文？

**没有。** Builder 从未收到提示，因此**从未产出任何正文**。

> **必须澄清一点**：材料包里的 `build/three-role-live/run-02r1/examples/scenarios-three-complete.md`（以及两份 report-builder 样例）
> 是**本次运行之前就准备好的合成 fixture**，**不是** Builder 的成果。**不得**把它们当作协作证据。

### ③ Guardian 是否逐条核查正文？

**没有。** 没有正文可核查：Guardian 的角色视图 **0** 行、findings **0** 条、报告 **0** 份。
（Guardian 的**职责**本身也没有走到「拒绝成果」这一步——它根本没被唤醒。）

### ④ Orchestrator 如何决定？

**它没有做任何决定。** 编排角色没有收到任务、没有思考、没有裁决。
**做出拒绝决定的是宿主（执行器/CLI 侧的门禁）**，不是 Orchestrator：门禁在第一条提示之前判定「角色的指令来源未获批准」，
于是 `FORBIDDEN` 终止这次运行。失败关闭**不是**协作完成，**也不是**协作失败——协作**从未开始**。

### ⑤ 实际派发次数、失败或暂停原因、清理结果？

| 项 | 读数 |
|---|---|
| **逻辑派发次数** | **0**（`work_loop_dispatches` = 0 行；无任何提示发出） |
| **失败原因** | 步骤 `run_work_loop` 失败：工作循环**以退出码 1** 结束；stderr 为 `{"error":{"code":"FORBIDDEN","message":"the run may not start: the instruction sources of the roles are not approved: [IS-08] …"}}` |
| **具体问题码** | **只有 `[IS-08]` 一条**：`the instance holds 3 additional skill(s) of a source that no human approved (category=runtime-embedded, reason=the place of the entry is not the address that the runtime gives to a skill of itself, and no installation registers it, ids=3af0e55ccc96,b6ce788d9786,d31de1a5c5c8)` |
| **没有出现的问题码** | **没有** `[IS-04]`（凭据）、**没有** `[IS-13]`（凭据投影）、**没有** `[IS-15]`（文档归属）——本轮这三类检查**全部通过** |
| **暂停** | 没有「暂停」语义：门禁是**失败关闭**（拒绝并退出），不是挂起等待 |
| **超时** | 无：工作循环**不是**超时退出（`timed_out: false`），退出已确认 |
| **清理结果** | **全部确认**：工作循环进程、Core 进程、实例进程**均确认退出**；端口 **52021** 与 **52111** **已释放**；用户日常服务 **28894** 仍是**同一个进程 9740**（运行前后一致）；本次**没有**留下任何自建进程 |

---

## 1. 执行链路 / 成果质量 / 人工验收：三个层次分开说

| 层次 | 结论 | 依据 |
|---|---|---|
| **执行链路（宿主 ↔ 运行时）** | **本轮首次真实验证，大体成功**：包核对 → 批准核对 → 安装物摘要核对 → 尝试占用 → 端口 → 归属 → 保留尝试 → 准备工作区 → 读取批准通路 → 实例环境审计 → **启动实例** → **就绪门通过（模型 1 次尝试即被提供）** → **启动 Core** → **读回 Core 发现记录** → **建立 3 个顶层 Session** → 失败关闭 → **全部清理确认** | 证据文件 21 个步骤中 **20 个 ok**、仅 `run_work_loop` 失败；见 §2 |
| **成果质量** | **不存在成果**：没有正文、没有 Guardian 核查、没有 Orchestrator 裁决，因此**没有**任何质量结论 | 0 消息 / 0 角色视图 / 0 报告 / 0 token |
| **人工验收** | **未进行，也不由本轮代劳**：本报告是**事实报告**，**不是**验收结论；验收仍须负责人/复核方另行做出 | 执行器不代签验收 |

**R-FIX-08（执行器只经离线与替身验证）的部分解除**：本轮**首次真实验证**了「实例启动 → 就绪门 → Core 启动 → 发现读回 → Session 建立 → 失败关闭 → 清理」这条**执行器路径**，
但**协作路径（派发 → 成果 → 核查 → 裁决）仍未经真实运行验证**，R-FIX-08 **不能**视为已解除。

---

## 2. 运行证据（真实读数，全部非秘密）

### 2.1 执行前只读核对（三项，全部一致）

| 核对项 | 方法 | 结果 |
|---|---|---|
| **材料摘要** | `node scripts/three-role-run-02/run-02.mjs --mode plan`（只读，不启动进程/不读凭据/不写文件） | 退出码 **0**、`ok=true`、`problems=[]`、**15 步**、`package_digest = 20680cb3c960318548fa92e638e9b668329c63699a97b8fa57132192a7d769b0` —— **与本轮指令给定的摘要逐字相同** |
| **代码快照** | 对 `docs/reviews/MAEF-three-role-environment-fix-final-snapshot.json` 的 13 个文件逐一 SHA-256 | **13/13 全部 MATCH**（`instruction-sources` `6caf9960`、`CLI` `2a2b28fe`、`contract` `37f98f61`、`runner` `1b7a4e87`、两个执行器测试文件等） |
| **新尝试未占用** | 只读查看临时根、账本、新输出目录 | `…\maef-run-02r1` **不存在**；`build/three-role-live/run-02r1/{run,core-data,evidence}` **不存在**；端口 52021/52111 **空闲** |

> 一致，**没有**修改任何材料来迎合批准，**没有**自行重签。

### 2.2 批准登记（如实转录，非执行者自批）

`docs/approvals/2026-11-18-run-02r1-owner-approval.json`：

| 字段 | 值 |
|---|---|
| `scope` | `run-02r1` |
| `status` | `approved` |
| `approved_by` | `用户（MAEF项目负责人）` |
| `approved_at` / `expires_at` | `2026-11-18T10:00:28.898Z` / `2026-11-19T10:00:28.898Z`（**指令实际收到时刻 + 24 小时**） |
| `package_digest` | `20680cb3…769b0`（与 §2.1 实测逐字相等） |
| `scope_facts` | **当前 plan 输出的 `scope_facts` 原样**（逐字段核对相等） |
| `accepted_risks` | `R-FIX-01`、`R-FIX-08` |
| `accepted_dependency_exception` | `R-FIX-04` |
| `answer_source` / `owner_decision` / `owner_instruction_verbatim` | 指向本轮指令，**保留原话** |

执行器侧的批准核对**通过**（步骤 2 `read_approval` ok）。

### 2.3 凭据处理（只走一条批准通路）

- 凭据**不在**执行进程环境里，只在**用户作用域**存在；按本轮指令允许的方式，**把同一个变量注入本次执行子进程环境**。
- 该值**没有**被打印、**没有**落盘、**没有**进入命令行参数或载荷；**没有**读取其他任何凭据，**没有**读取用户全局配置正文。
- 实例加载的配置文档里**只有变量引用**、**没有**值：
  `build/three-role-live/run-02r1/instance-config/opencode.json` 与实例实际加载的
  `…\maef-run-02r1\instance-data\config\opencode\opencode.json` **字节完全相同**（SHA-256 相等）。该文档的形状是：
  `providers` 下唯一的那个 provider 的 `env` 数组里列着**批准通路的变量名**，`settings.apiKey` 的值是**对同一个环境变量的引用**（`{env:…}` 形式）；
  **文档里没有任何值**。（此处不复写变量名与引用串本身，避免把名称与字面量并列成看似凭据的行。）
- 步骤 9 `read_credential` ok（“the approved credential MINIMAX_API_KEY_GO is present”）、步骤 10 `check_instance_env` ok（“the environment of the instance carries no entry of the user”）。
- **运行结束后只读复查**：本次运行产物（`build/three-role-live/run-02r1/` 与临时根 `…\maef-run-02r1/`）、批准记录、事实报告**四处根目录逐文件字节比对**，
  **命中 0 处**该凭据的值（值全程只在内存中，未打印、未落盘、未进命令行参数或载荷）。

### 2.4 运行时间线与步骤（证据文件）

- 证据文件：`build/three-role-live/run-02r1/evidence/run-02r1-execution-2026-11-18T10-01-44-621Z.json`
  （schema `maef.run-02r1.execution.v1`，**4578 字节**，无凭据值）。
- 时间：`started_at = 2026-11-18T10:01:31.130Z` → `ended_at = 2026-11-18T10:01:44.621Z`，**历时 13.49 秒**（远未触及 15 分钟墙钟）。
- **21 个步骤，20 ok / 1 失败**：

| # | 步骤 | 结果 | 读数 |
|---|---|---|---|
| 1–8 | `verify_package` / `read_approval` / `verify_installation` / `check_attempt` / `check_ports` / `check_ownership` / `reserve_attempt` / `prepare_workspace` | ok | 包匹配合同；批准被接受；安装物摘要与合同一致（`38153a…6917`）；本次尝试此前未用；端口空闲；无更早轮次占用目标；**尝试已保留**；工作区就绪于仓库之外 |
| 9–10 | `read_credential` / `check_instance_env` | ok | 批准通路存在；**实例环境不含任何用户条目** |
| 11 | `start_instance` | ok | 隔离实例进程 **12700** |
| 12 | `readiness_gate` | ok | **模型 1 次尝试即被提供** |
| 13 | `start_core` | ok | Core 常驻进程 **43736** |
| 14 | `read_core_discovery` | ok | Core 写入身份 `store_0fc636200bbf4d1cad51dade42aaf81e/epoch_mwlybv7j_xqw`（pid 43736） |
| 15 | **`run_work_loop`** | **FAIL** | 工作循环**退出码 1**；stdout 空；stderr 为上面的 `FORBIDDEN` + `[IS-08]` |
| 16–21 | `stop_work_loop` / `stop_core` / `stop_instance` / `verify_core_port` / `verify_instance_port` / `verify_user_service` | ok | 工作循环进程**本已退出**；Core 进程**确认退出**；实例进程**确认退出**；**52111 已释放**；**52021 已释放**；**28894 仍是同一进程 9740**（前后一致） |

- 补充核对（运行后**只读**）：端口 52021/52111 当前**无监听者**；进程 12700 与 43736 **均已不存在**；
  本机现存的 `opencode.exe` 全部创建于 **2026/11/16**（用户日常服务与桌面端），**没有**本次运行遗留的进程。

### 2.5 数据库读数（只读查询，未修改）

| 库 | 读数 |
|---|---|
| `build/three-role-live/run-02r1/run/work-loop.db` | `work_loop_runs` **0**、`work_loop_dispatches` **0**、`work_loop_intents` **0**、`work_loop_events` **0**、`work_loop_reports` **0**、`work_loop_pauses` **0**、`work_loop_role_views` **0**、`work_loop_sessions` **0**、**`work_loop_bindings` 3**（三角色各一，`state=ready`，各自注明「session 已被读回」「顶层 session」「在隔离工程目录工作」「模型固定」） |
| `build/three-role-live/run-02r1/core-data/maef-core.db` | `core_epochs` 1、`store_identity` 1；`operations` **0**、`steps` **0**、`requests` **0**、`role_bindings` **0**、`audit_log` **0**、`instances` **0**、`projects` **0** |
| 实例侧 `opencode.db`（只读） | `session_v2` **3** 行（= 三个顶层 Session，`permission` 全为 deny-all，模型固定，`cost=0`，四类 token 全 0）；`session_message` **0** 行；`session_part` **0** 行；`kv` 仅有 `models-dev:v2:catalog`（模型目录缓存，与技能/插件来源无关） |

### 2.6 尝试账本（已消费，保留）

`…\maef-run-02r1\attempt-ledger\run-02r1-attempt.json`：`scope=run-02r1`、`package_digest=20680cb3…769b0`、
`accepted_risks=[R-FIX-01, R-FIX-08]`、`reserved_at = 2026-11-18T10:01:31.130Z`。
**未重置、未删除**；按本轮指令**不自动重跑**。

### 2.7 旧 run-02 保留情况

`build/three-role-live/run-02/`（**27 个文件 / 503700 字节**）、旧批准 `docs/approvals/2026-11-18-run-02-owner-approval.json`、
旧账本 `…\maef-run-02\attempt-ledger\run-02-attempt.json` **全部保留，未删除、未重置、未覆盖**。

---

## 3. 来源判定证据（非秘密）

### 3.1 本轮实际观测到的来源事实

| 载体 | 观测结果 | 判定 |
|---|---|---|
| **配置文档** | 实例呈现的**唯一**配置文档是**获批文件本身**（与获批声明字节相同）；**未**出现 `[IS-15]` | **已归属**、通过 |
| **凭据** | 声明里是**变量引用**，实例加载的文档里**没有**值；**未**出现 `[IS-04]` / `[IS-13]` | **通过** |
| **技能** | 实例持有 **3 项**技能条目，类别 `runtime-embedded`；**逐项被拒**，`reason` 为「该条目的所在地**不是**运行时给同名牌子的地址，且没有安装物注册它」 | **未获批准 ⇒ 拒绝** |

### 3.2 由观测**可以**确定的（事实）

1. **本轮实例只持有 3 项技能条目**，上一轮 run-02 记录的 **61 项没有再出现**。
2. 这 3 项的 `path` **形状**是 `skill://<某段>/SKILL.md`（否则不会被归为 `runtime-embedded`）。
3. 这 3 项的 `path` **不等于** `skill://<它们自己的名字>/SKILL.md`——否则拒绝理由会是另一条（「被钉住的安装物不持有该条目的注册」）。
4. 因此 **R-RUN-02 的第三条接受依据（被钉住的安装物持有该条目注册地址）在本次运行中对这些条目不可达**：
   不是「安装物没注册」，而是**地址形式本身不匹配**，根本进不到那一步。

> **【2026-11-18 后续只读取证 · 根因已定位】** 上面第 3、4 条**已被钉住安装物的字节证据与 id 反解证实**（见 §3.5）：
> 这 3 项就是运行时的**三个内置技能**，其原生地址按 **`id`** 构造，而本项目按**显示名**构造 ⇒ 形式不匹配。

### 3.5 根因的**字节级证据**（运行后只读取证，未启动任何实例）

**取证的材料**：被钉住的安装物 `…\@opencode\cli\bin\opencode.exe`（摘要与合同一致，`38153a…6917`），**只读**扫描其字节。

**(a) 原生地址是按 `id` 构造的**（安装物字节里的实现）：

```
QN=(e,f)=>f?`skill://${e}/${f}`:`skill://${e}`      // 地址构造式
rse=(e,f)=>{ let L = vz(e.path) ? QN(e.id) : HL.dirname(e.path); … }
                                                  // 原生自己就是用 e.id 造地址
```

**(b) 三个内置技能的声明**（安装物字节里）：

| `id` | `name`（显示名） | `path`（原生地址） |
|---|---|---|
| `opencode` | `OpenCode` | `skill://opencode/SKILL.md` |
| `report` | `Report` | `skill://report/SKILL.md` |
| `browser` | `Browser` | `skill://browser/SKILL.md` |

**(c) 本轮被拒的 3 个安全 id 就是这三条的**显示名**（`safeId` = sha256 前 12 位）：

| 安全 id（本轮拒绝行原文） | = `safeId(显示名)` | = `safeId(id)` |
|---|---|---|
| `3af0e55ccc96` | `safeId("OpenCode")` ✔ | `safeId("opencode")` = `62f8e1ec095e` ✘ |
| `b6ce788d9786` | `safeId("Report")` ✔ | `safeId("report")` = `845e91831319` ✘ |
| `d31de1a5c5c8` | `safeId("Browser")` ✔ | `safeId("browser")` = `d4c3e8a11256` ✘ |

⇒ **这 3 项被拒的技能已被逐项确认**（不再 unknown）：`OpenCode` / `Report` / `Browser`，
它们的原生地址分别是 `skill://opencode/SKILL.md`、`skill://report/SKILL.md`、`skill://browser/SKILL.md`。

**(d) 安装物字节里「有 id 版地址、无 name 版地址」**：

| 字符串 | 是否出现在安装物字节中 |
|---|---|
| `skill://opencode/SKILL.md` | **true** |
| `skill://report/SKILL.md` | **true** |
| `skill://browser/SKILL.md` | **true** |
| `skill://OpenCode/SKILL.md` | **false** |
| `skill://Report/SKILL.md` | **false** |
| `skill://Browser/SKILL.md` | **false** |

⇒ **第三条接受依据本身是对的、也是可达的**：只要地址按 `id` 构造，被钉住安装物的字节**确实持有**这三个注册地址；
按显示名构造的地址在字节里**根本不存在**，所以 marker 永远命中不了。

**(e) 本项目的两处缺陷（缺陷点已定位）**：

| 位置 | 缺陷 |
|---|---|
| `packages/maef-adapter-opencode/src/team-gateway.ts:587-624`（`skillEntriesOf`） | `/api/skill` 的答复里**带 `id`**（该函数**读到了 `id` 并校验它非空**，否则抛 `CAPABILITY_UNAVAILABLE`），但构造 `NativeInstructionEntry` 时**把 `id` 丢掉了**——`NativeInstructionEntry` 里**没有 `id` 字段** |
| `packages/maef-adapter-opencode/src/instruction-sources.ts:2078`（`runtimeSkillAddress`）+ `:2090`（`runtimeAddressOf`）+ `packages/maef-cli/src/work-loop-commands.ts:1647`（`registrationMarkersOf`） | 三处都**按显示名 `name`** 构造原生地址 `skill://${name}/SKILL.md`；原生用的是 `id` ⇒ ①地址比对必不成立；②向安装物索取的 marker 在字节里不存在 ⇒ marker 路线也必不成立 |

**(f) 由此得到的完整因果链**：

```
/api/skill 答复带 id+name+path（id="opencode", name="OpenCode", path="skill://opencode/SKILL.md"）
   └─ skillEntriesOf 丢弃 id（只留 name/path）
        └─ runtimeSkillAddress(name) ⇒ "skill://OpenCode/SKILL.md"   ← 错：用显示名
             ├─ runtimeAddressOf: path("skill://opencode/SKILL.md") ≠ 地址 ⇒ undefined
             │    └─ refusalReasonOf ⇒ "the place of the entry is not the address that the runtime gives to a skill of itself, and no installation registers it"
             └─ registrationMarkersOf ⇒ marker "skill://OpenCode/SKILL.md" 在安装物字节中不存在
                  └─ installation.markers.includes(address) 恒为 false（即便地址算对，marker 也取不到）
                       └─ 3 项内置技能全部落入 IS-08 ⇒ FORBIDDEN ⇒ 首条提示前失败关闭
```

**结论**：**根因是本项目把技能的显示名当成原生地址里的标识符**；原生 2.3.0 用的是 `id`。
这不是「安装物没注册」，也不是「来源不明」，而是**判定层把 `id` 丢掉后用 `name` 重建地址**造成的**自伤**——
**门禁按自己的错误假设拒绝了运行时自带的、真正内置的三个技能**。

### 3.3 由观测**不能**确定的（**unknown**，不猜）

| 未知项 | 为什么仍然是 unknown |
|---|---|
| ~~这 3 项技能的确切名字与 `path` 值~~ | **【已由 §3.5 证实，不再 unknown】**：三项即 `OpenCode` / `Report` / `Browser`，原生地址为 `skill://opencode/SKILL.md` / `skill://report/SKILL.md` / `skill://browser/SKILL.md`（字节证据 + 安全 id 反解）。**仍未知的**只剩：实例的 `/api/skill` 答复在**运行时**的逐字原文（本次证据没持久化），以及**别的**技能条目若存在时的形式 |
| 「61 → 3」的**原因** | 两个候选解释都成立但**都未证实**：①家目录隔离这次真正生效；②上一轮 61 项里大部分是**适配判定缺陷**（当时丢弃 `path`、一律标 builtin:false ⇒ 逐条记为未批准）。**数量差本身不构成来源证据**（沿用 C5/C6 的口径）。**本轮新增的事实**：这 3 项是运行时的内置技能，且本轮实例**没有**任何其他技能条目——这**缩小**了问题范围，但**没有**证明上一轮 61 项的来源 |
| `/api/config` 是**原始声明**还是**已展开值** | 本轮**没有**触发任何凭据类问题码，**没有**产生关于投影语义的证据；仍 unknown |
| 用户全局配置是否会被合并 | **本轮实例内**的观测：配置目录里**只有**获批那一份、**未**出现 `[IS-15]` ⇒ **本实例未被合并**；但这只是**本实例、本次**的结论，不外推 |
| 被钉住的安装物是否含任何 `skill://` 形式的注册地址 | **【部分回答】**：安装物字节**确实**含 `skill://opencode/SKILL.md`、`skill://report/SKILL.md`、`skill://browser/SKILL.md` 三个注册地址（§3.5(d)）；**不**含按显示名拼的三个地址。**仍 unknown**：是否还含有别的 `skill://` 形式的注册、以及别的运行时版本的形式 |
| 套餐扣减 / 上游请求次数 | **无任何读数**：三个 Session 的 `cost` 与全部 token 均为 0，但这只是**本地账**；**套餐扣减与上游请求总数仍为 unknown** |

### 3.4 计划中承诺的「来源观测」**没有完全兑现**（如实登记）

运行计划承诺「留存 `/api/skill` 每个条目的 `path` 与类别计数、`/api/plugin` 的 `source`、每个配置文档的 `path` 与归属结果」。
**实际只兑现了一部分**：类别、计数与安全 id 进了拒绝行；**逐条 `path`、`/api/plugin` 的 `source`、每个文档的 `path` 都没有被持久化**。
因此 §3.3 的第一行（3 项技能的确切名字与路径）**仍是 unknown**。这是本轮实现的**缺口**，不是观测结论。

---

## 4. 与既有结论的关系（哪些被推翻、哪些被证实、哪些仍然开放）

| 既有编号 | 上一轮口径 | 本轮实测后 |
|---|---|---|
| **C4**（原生展开语义未实测） | 不写「误报已证实」 | **仍然成立**：本轮未触发凭据类问题码，**没有**产生投影语义证据 |
| **C5/C6**（64 的拆分 / 数量接近不构成来源证据） | 谨慎归因 | **仍然成立**：本轮 61→3 的变化**没有**被用来当作来源结论 |
| **C8**（家目录测试只证明环境变量构造） | 不宣称真实发现已被隔离 | **部分推进**：本轮实例只持有 3 项技能且实例环境无用户条目；**但**「是否为家目录隔离所致」**未证实**，仍 unknown |
| **R-FIX-04**（依赖限定例外） | 待负责人接受 | 本轮**已由负责人实际接受**（限定于本次无工具合成模拟）；**安全门禁仍是红的**，见 §5 |
| **R-FIX-01**（非 OS 隔离） | 待负责人接受 | 本轮**已由负责人实际接受**；实例仍以用户身份运行 |
| **R-FIX-08**（执行器只经离线与替身验证） | 待负责人接受 | 本轮**已由负责人实际接受**；执行器路径**首次真实验证**，**协作路径仍未验证** ⇒ 风险**部分**消解、**未**关闭 |
| **R-FIX-21**（技能接受依赖安装物字节含注册地址） | 预测「若安装物不含该地址 ⇒ 全部技能被拒 ⇒ 失败关闭」 | **失败关闭确实发生了**，且**触发原因已查明**：不是「安装物没注册」，而是**本项目按显示名造地址**（原生按 `id`）⇒ 地址比对必不成立、marker 在字节中**根本不存在**。这条按 **R-FIX-24** 改写 |
| **R-FIX-22**（文档严格对应可能命中真实实例自带文档） | 真实实例若自带非获批文档 ⇒ 失败关闭 | **本轮未触发**：实例只呈现获批那一份文档 ⇒ 该风险**未被证伪也未被证实**，只是**这次没碰到** |
| **R-FIX-23**（来源观测与放行耦合） | 若门禁先失败关闭，观测可能缺失 | **确实缺失**：门禁失败关闭 ⇒ 逐条 `path` 没被留住（§3.4） |

---

## 5. 安全门禁与例外

- `pnpm run security` 的**依赖审计红项保持红**（`picomatch` / `minimatch`，HEAD 既有），**不因本次例外改绿**；密钥扫描无发现。
- 本轮**没有**新增依赖、**没有**改门禁规则；`R-FIX-04` 是**负责人限定接受**的一次性例外，**不是**执行者自签。
- **没有**扩大 release 范围；**没有**自签验收；**没有**自签运行批准以外的东西。

---

## 6. 本轮新增、须下一轮处理的登记

| # | 登记 | 说明 |
|---|---|---|
| **R-FIX-24** | **【已证实】根因：判定层丢弃 `id` 后用显示名重建原生地址（显示名 vs `id` 错配）** | 原生按 **`id`** 造地址，本项目按显示名造 ⇒ **门禁自伤**。证据见 §3.5。**最小正确修法**：保留 `/api/skill` 的 `id`，**按 `id`** 构造地址与 marker；**不得**放宽地址匹配、**不得**加白名单、**不得**关闭检查；并评估「用户技能与内置技能 `id` 撞车」的边缘情形。**本轮未实施**（未授权改代码） |
| **R-FIX-25** | **来源观测的持久化缺口（已部分关闭）** | 3 项技能已由字节证据 + 安全 id 反解**逐项确认**（`OpenCode`/`Report`/`Browser`）；但**运行时的逐字答复原文仍未落盘**。下一轮若要一次读回，仍**必须先把落盘补上** |
| **R-FIX-26** | **证据文件的 `failure` 字段为 null，但运行失败** | 本轮 `ok=false` 而 `failure=null`：失败是**步骤失败**（工作循环退出码 1），不是异常，故未走 `failure` 分支；拒绝原文只在 `work_loop.stderr` 里。口径影响：**读证据的人不能只看 `failure`** |

---

## 7. 本轮**没有**做的事（边界自查）

- **没有**重跑、**没有**第二次尝试、**没有**自动重启实例、**没有**换模型、**没有**换套餐、**没有**扩预算；失败后**停止并交回**。
- **没有**改动应用、脚本、测试或运行材料（`build/three-role-live/run-02r1/` 与 `scripts/`、`packages/`、`tests/` **零改动**）。
- **没有**安装依赖；**没有**改用户全局环境或配置；**没有**读取用户全局配置正文；**没有**扫描整个用户目录。
- **没有**保存凭据值、完整配置秘密或无关用户资料；报告与证据中只有**引用**、**安全 id** 与**计数**。
- **没有**做任何 Git 写入（未 commit / push / stash / reset / clean）；HEAD 仍 `6358b93`，分支 `b1-dev`。
- **没有**代签验收、**没有**扩大 release、**没有**把 `unknown` 写成结论。

---

## 8. 一处对上一份报告的**口径更正**（如实登记）

`docs/reviews/MAEF-three-role-environment-fix-closure-result.md` §5.2 写「步骤表 16 步」，**实测为 15 步**
（`verify_package` → `write_evidence` 共 15 个计划步骤；本次**执行**记录了 21 个步骤，因为执行还会记录环境审计、发现读回、
停止与端口核对等步骤）。已在该文件就地更正为 **15 步**并注明。该更正**不涉及**材料摘要（`package_digest` 只覆盖材料包本身，
不覆盖 `docs/reviews/`），§2.1 已实测摘要**未变**。

---

## 9. 交回

本次运行与本报告完成后**停在独立复核点**。执行器**不再尝试第二次**，等待负责人/复核方就以下三项给出决定：

1. 是否接受本报告的事实口径（含 §6 的三条新登记与 §8 的更正）；
2. 下一轮若要再跑，**是否先补** R-FIX-24（按 `id` 造地址与 marker，并评估 `id` 撞车边缘情形）与 R-FIX-25（观测持久化）——否则同类失败会原样重现；
3. `R-FIX-01` / `R-FIX-08` / `R-FIX-04` 的一次性限定接受**已用于本次**，下一轮如需再跑**须新的书面批准**（本次批准的 scope 与有效期只覆盖这一次）。

---

## 10. 后续登记（2026-11-18 实施轮）：R-FIX-24 已在代码层修复，**本报告的事实与证据未被改写**

> §7「没有改动应用、脚本、测试或运行材料」描述的是**本报告所记录的那一次运行**（2026-11-18 上午），**该句为真**。其后**另有一轮**经负责人授权的实施轮改了 `packages/` 与 `tests/` 的**三个源文件与相关测试**（**未**改 `scripts/three-role-run-02/`、**未**改运行材料与材料包、**未**重跑、**未**做 Git 写入）。本报告的**运行证据、时间线、诊断原文与全部读数一律未改**。

| 项 | 状态 |
|---|---|
| **R-FIX-24** | **已在代码层修复（未经真实运行验证）**：`NativeInstructionEntry` 增加**可选** `id`；`skillEntriesOf` **保留** `/api/skill` 的 `id`；`runtimeSkillAddress`/`runtimeAddressOf` 与 `registrationMarkersOf` **按 `id`** 造原生地址与安装物 marker。核心约束「`entry.path` 必须**恰等于**按 `id` 拼出的地址」一字未动；**未**放宽地址匹配、**未**加白名单、**未**关闭检查。**「`id` 撞车」边缘情形已被既有约束封住**（用户技能与内置技能同名同 `id` 但住在用户目录 ⇒ 路径逐字不等 ⇒ 无地址 ⇒ 拒绝），本轮**未**因此新增任何放宽或收紧 |
| **R-FIX-25** | **仍未修**：逐条 `path` / `plugin.source` / 每文档 `path` **仍未落盘**；下一轮若要一次读回仍**必须先补落盘** |
| **R-FIX-26** | **仍未修**（属证据可读性问题，与本次根因无关） |
| 修复的证据 | `docs/reviews/MAEF-three-role-skill-address-fix-result.md`（事实报告）＋ `docs/reviews/MAEF-three-role-skill-address-fix-snapshot.json`（6 文件 SHA-256） |
| 实测读数 | `vitest` 0（50 文件 / 911 通过 / 1 跳过）、`lint` 0、`build` 0、`security` **1**（**只有**依赖审计，HEAD 既有，**保持红**）、`validate-kit` 0、`--mode plan` 0 且 `package_digest` **逐字未变** |
| 边界 | **未**重跑 `run-02r1`（**须负责人新的书面批准**；新尝试账本已消费且不重置）；**未**启动原生实例、**未**创建原生 Session、**未**发模型请求、**未**读真实凭据；**未**做 Git 写入；**未自签**验收、运行批准或安全例外；release 范围未扩大 |
