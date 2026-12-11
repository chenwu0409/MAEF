# 接线修复收口：五项全部关闭，等待独立复核

> **2026-11-17 更正（由 `docs/reviews/MAEF-native-work-loop-adapter-two-paths-result.md` 登记；原文保留，未删改）**：
> 1. 下面 §2 中 **NWL-05** 与 **NWL-11** 的「已关闭」**当时不成立**。其后的独立复核（`docs/reviews/MAEF-native-work-loop-adapter-repair-closure-review.md`）在**同一根因**下补出两条嵌套路径：**模型条目内部**的路线覆盖未被核对（NWL-05），以及**「批准复查」被扩大成「批准创建」**（NWL-11，上一轮新增的人工入口把绑定写成了唯一允许 create 的状态 `planned`）。这两条已由补齐包 `docs/reviews/MAEF-native-work-loop-adapter-two-paths-result.md` 关闭。
> 2. 本报告其余三项（NWL-06、NWL-07、NWL-09）经该复核**确认关闭**，本轮**未重做**、**未降低保护**，只做受影响路径回归。
> 3. 本报告 §3 的实测数字（539 项测试）记录的是**本包当时**的状态；补齐包之后的实测为 **36 文件 / 548 项**。
> 4. 复核方的判断「两条收口后，接线修复应退出队列」是**复核方的意见**，不是本执行方的结论，**未代负责人决定**；真实三角色互操作、工具回合负例、Token Plan 容量与统一底座仍**未签发**。
> 5. 5/9 仍是**宿主逻辑派发预算**，**不等于** provider 实际请求数、内部重试数或套餐扣量。

日期：2026-11-17。执行合同：`docs/tasks/MAEF-native-work-loop-adapter-repair-closure.md`（负责人本轮实际签发）。
复核依据：`docs/reviews/MAEF-native-work-loop-adapter-repair-review.md` 及其同目录 `MAEF-native-work-loop-adapter-repair-review-evidence.json` / `-review-snapshot.json`。
执行者：OpenCode（普通 Build，继续现有会话）；复核：本助手（需求/规格/证据协作角色）。

**状态：实现完成，等待独立复核。本报告不是人工验收，不批准真实三角色运行，不落地统一底座，不改 release 必需列表，不动 B1-S1 状态。**

---

## 1. 给负责人看的

### 1.1 这一轮修好了什么（五项，各一句）

- **NWL-05（假 canonical 仍能通过）**：配置检查不再只看「canonical 非空且不自指」。现在按**本仓库已核实**的路线核对：canonical 必须是 2.3.0 注册表里**已核实存在**的 id，且必须是该路线**已核实的 canonical**；provider 条目**不得携带未核实的字段**（自带 package/端点一律失败关闭）；凭据必须来自**该路线已批准的变量**。**目录 active 不再代替这项检查**——目录只回答「实例说它能提供什么」，不回答「package 与端点是不是获准的那条」。
- **NWL-06（拒绝非法 URL 时回显密码）**：拒绝行为一字未改（非法 origin 仍然被拒），但**错误里不再出现地址本身**：check 结果、异常 message、异常 details、CLI 输出都不再回显 userinfo/query/fragment；诊断里只出现**脱敏后的地址**。
- **NWL-07（初始化失败后租约不释放）**：从**成功取得租约那一刻起**，构造端口、打开工作循环文件、建队、跑循环**全部**在租约的保护之下；任何异常路径都会把租约还回去。损坏 DB、已有 writer、正常结束三种情形分别验证；**长驻进程不再依赖进程退出自动解锁**。
- **NWL-09（非法 project_ref 在建会话后才被拒）**：把**与实际 start 完全同一份**输入校验（`checkStartFacts`）提到一切持久化/创建/派发之前。`project_ref="bad/ref"` 现在**零会话、零派发、连工作循环文件都不落地**。
- **NWL-11（ready 绑定无法持久化 conflict）**：绑定状态允许 **ready → conflict** 并**持久化冲突与证据**；冲突不会因为「回读看起来又正常了」而自动清除；只有**明确的人工决定**（`approveBindingConflictResolution`，带备注）才能让它重新被看一眼。**ready 仍禁止回退到创建意图**。

### 1.2 这一轮**没有**动什么

- **NWL-01、02、03、04、08、10 保持关闭**，不重做、不重新列为未修：角色档案与信封 0.2.0、未知创建不自动重发、分页上限明确失败、尾部读穿状态记录、status 真只读、原生必需字段严格验证——**保护全部保留**，并做了受影响路径回归（见 §3 的逐文件结果）。
- **没有**落地统一底座、**没有**动 `docs/proposals/CODING-TEAM-BASELINE-0.1-review.md`、**没有**新增命令面（`approveBindingConflictResolution` 与既有 `approveBindingRecovery` 一样只是库函数，**未**接命令行）、**没有**改 release 必需列表、**没有**动 B1-S1 状态、**没有**提交/push/发布/部署/访问生产。

### 1.3 仍然不能证明的

- **全部证据仍是合成的**：本轮用的是本机合成 HTTP 服务 + 合成替身角色。真实实例上的三角色闭环、真实模型是否遵守角色档案、`deny-all` 的真实拦截、真实计费/额度/**Token Plan 容量**、原生持久数据实例身份（BR-08）**一律 NOT_RUN**。
- **NWL-05 的核实范围是有限的**：本轮把 provider 路线**收窄**到本仓库**已核实**的 Minimax Token Plan 路线（别名 `minimax-cn-coding-plan-go` → canonical `minimax-cn-coding-plan` → 凭据变量 `MINIMAX_API_KEY_GO`）。**别的 provider 一律失败关闭**，直到取得同等的核实证据并登记进白名单。这是一次**能力收窄**，换来的是「不再把未经核实的路由说成合法」。
- **冲突的人工恢复未接命令行**：`approveBindingConflictResolution` 需要人工决定 + 备注，负责人目前只能在库层调用它（与 `approveBindingRecovery` 同一处境）。
- **派发次数不是上游请求次数**：本报告里的任何次数都是**宿主逻辑派发次数**，不等于 provider 实际请求数、内部重试数或套餐扣量。

### 1.4 对上一份报告的更正（「全部关闭」不成立）

`docs/reviews/MAEF-native-work-loop-adapter-repair-result.md` 写着「把复核登记的十个根因（NWL-01…NWL-10）逐一关掉」。**这句话不成立**：独立复核在其后登记了 NWL-05/06/07/09 的残留与修复引入路径，并发现了前轮漏检的 NWL-11。原报告**原文保留**，更正登记在原报告文首（见 §6 的落点清单）。本报告是那五项的收口记录。

### 1.5 来源归类（不把旧账算到本轮头上）

| ID | 来源归类 | 说明 |
| --- | --- | --- |
| NWL-05 | **上一包的残留** | 上一包把「canonical 非空且非自指」当成路由核验；假 canonical 因此仍能通过。本轮**收紧**该检查。 |
| NWL-06 | **上一包修复引入** | `native-url.ts` 是上一包新增的；回显是它引入的拒绝路径问题。本轮**移除回显**，保留拒绝。 |
| NWL-07 | **上一包修复引入** | 团队租约是上一包新增的；「取租约 → 打开服务 → 才进 finally」的结构也是上一包写的。本轮把释放范围扩到**取租约之后的一切**。 |
| NWL-09 | **上一包的残留** | 上一包把检查前移了，但 `project_ref` 的格式校验仍留在 `service.start`（建会话之后）。本轮把**同一份**校验前移。 |
| NWL-11 | **既有问题（复核方前轮漏检）** | 该逻辑在**上一轮原始 store 中就已存在**（`store.ts` 的 ready 守卫），**不是本轮新引入**，也不是本轮新需求。**如实按既有缺陷跟踪，不改名包装成新要求。** |

---

## 2. 逐项：NWL-05 / 06 / 07 / 09 / 11

> 每项：**根因与来源 → 代码落点 → 忠实反例 → 红/绿 → 受影响回归 → 未运行**。
> **红证据口径**：本包**先复现失败再改实现**；凡实现先于反例落地的，本报告明确标出，不冒称「先红后绿」。

### NWL-05 假 canonical 仍能通过配置检查

- **根因（上一包残留）**：`providerConfigCheck()` 只要求 `canonical` 非空且 `canonical !== provider_id`。运行实例的模型目录核对只回答「实例说它能提供 (providerID, modelID)」，**不回答**「这个 provider id 背后解析到哪个 package、走哪个端点、用哪个凭据」——于是 `canonical="not-a-registered-canonical"` + 同名 active 目录的组合全部通过。
- **代码落点**：
  - **新增** `packages/maef-adapter-opencode/src/provider-route.ts`：
    - `VERIFIED_PROVIDER_ROUTES`：本仓库**已核实**的路线表（别名 id、canonical、凭据变量、名称、**证据出处**）；
    - `VERIFIED_REGISTERED_PROVIDER_IDS`：从 2.3.0 二进制读出的 Minimax 家族注册 id（`minimax` / `minimax-cn` / `minimax-coding-plan` / `minimax-cn-coding-plan`）；
    - `checkProviderRoute()`：canonical 必须是**注册表里已核实存在**的 id **且**是该路线**已核实的 canonical**；provider 条目**只允许已核实的字段** `{name, canonical, env, settings, models}`，出现别的字段（自带 package / 端点等）**失败关闭**；`settings` 同理只允许 `apiKey`；凭据必须是 `{env:<该路线已批准的变量>}` 且该变量在 `env` 名单里；**未登记的 provider id 一律失败关闭**。
    - 依据事实来源：`docs/reviews/MAEF-native-message-probe-run-05-result.md`（run-04 自指 canonical ⇒ package 为空 ⇒ `UnsupportedPackageError`，**在任何上游请求之前**失败；run-05 只改 canonical 即成功）与 `docs/reviews/MAEF-native-message-probe-run-01-result.md`（负责人自己配置里的非密字段：别名、canonical、凭据变量）。
  - `packages/maef-cli/src/work-loop-commands.ts`：`providerConfigCheck()` 改为**调用** `checkProviderRoute()`，自身只保留「provider 携带本次模型」与「每个环境变量确有值」两项；**没有**复制第二份规则。
  - `packages/maef-adapter-opencode/src/index.ts`：导出新模块。
  - **未新增任何 API、未发任何模型请求、未读真实凭据**；检查纯本地、无网络。
- **忠实反例（`tests/integration/work-loop-cli.test.ts`，新增 5 项）**：
  1. 「refuses a canonical that the runtime never registered」：目录里同名模型 **active**，canonical 写成 `not-a-registered-canonical` ⇒ `provider_configuration.ok=false`、**0 会话**；
  2. 「refuses a provider that declares an endpoint of its own」：条目多一个 `npm` 字段 ⇒ 拒绝、**0 会话**；
  3. 「refuses a credential that does not come from the approved variable」：凭据指向另一套餐的变量 ⇒ 拒绝、**0 会话**，且诊断里点明是 **credential**；
  4. 「refuses a provider that is not a route of the approved list」：换一个没登记过的 provider id ⇒ 拒绝、**0 会话**；
  5. 「accepts the route that this repository has verified」（**正例**）：run-05 那副形状 ⇒ **14 项检查全 ok**。
- **红/绿**：红 = 本包实跑（第一次红跑）：「**the entry point did not refuse the run**」×2（假 canonical、自带端点）、「expected 'the environment variables MINIMAX_API…' to match /credential/」（凭据来源）、「expected true to be false」（未登记路线）。绿 = 入口点测试 **32/32 通过**（退出码 0），其中新增 5 项。
- **受影响回归**：端口 24/24、团队 19/19、归属 24/24、原生闭环 9/9、替身闭环 4/4、根 **539 项全绿**。
- **未运行**：真实实例上这条路线能否解析到 package、真实额度、真实端点是否与内置目录一致——**一律 NOT_RUN**，本轮只做**配置形状与已核实事实**的一致性核对。

### NWL-06 拒绝非法 URL 时错误回显其中的密码

- **根因（上一包修复引入）**：`native-url.ts` 的每个问题串都插入了**完整 baseUrl**；端口/网关把它放进异常 message 与 details，CLI 又把 `config.base_url` 放进检查明细——非法地址带 userinfo 时，**拒绝它的同时把密码回显出来**。
- **代码落点**：
  - `packages/maef-adapter-opencode/src/native-url.ts`：**问题串不再包含地址**，只说「地址带了用户名或口令 / 带了路径 / 带了查询 / 带了片段 / 不是回环 / 协议是什么 / 不是地址」；新增 `redactNativeBaseUrl()`：**去掉 userinfo、query、fragment** 后的地址，只有它允许出现在诊断里；`origin` 本身就只含 scheme+host。
  - `packages/maef-adapter-opencode/src/work-loop-port.ts`、`team-gateway.ts`：拒绝时 details 由 `{baseUrl: 原始地址}` 改为 `{address: 脱敏地址}`，message 用不带地址的问题串。
  - `packages/maef-cli/src/work-loop-commands.ts`：`instance_is_local` 检查在**失败**时只报问题串（**不报地址**），成功时只报 origin。
  - **拒绝行为一字未改**：非法 origin 仍然被拒；**没有**为了消除回显而放行 userinfo；`redirect: "manual"` 与 3xx 即失败保持不变。
- **忠实反例**：
  - `packages/maef-adapter-opencode/tests/work-loop-port.test.ts`「never writes the secret of an address into the refusal」：虚构口令 `synthetic-secret-of-the-address` ⇒ `checkNativeBaseUrl` 的 problems、端口异常、网关异常的 **message 与 details** 全部**不含该口令**，同时三者**仍然拒绝**；
  - `tests/integration/work-loop-cli.test.ts`「never writes the secret of an address into the refusal」：同法检查 CLI 的**异常 message 与 details**；
  - 「第二服务仍收到 0 请求」由既有的两个重定向反例继续保证（A 回答 307/308 指向 B ⇒ **B 的 requests/creates/prompts 全为 0**），本轮未削弱。
- **红/绿**：红 = 本包实跑：CLI 侧「expected 'the run does not stay inside the scope…' **not to contain** 'synthetic-secret-of-the-address'」（回显确实发生）、适配器侧同形断言失败。绿 = 适配器端口测试 **24/24**、入口点测试 **32/32**（退出码均为 0）。
- **受影响回归**：既有「refuses an address that carries a path, a query or a user name」与「refuses an address that is not an origin」保持通过 ⇒ **拒绝没有被放宽**。
- **未运行**：真实实例是否会发重定向（真实运行才知）；本轮只证明**不跟随**且**不回显**。

### NWL-07 取得团队租约后，初始化失败未释放租约

- **根因（上一包修复引入）**：CLI 的顺序是「取租约 → 构造端口 → `WorkLoopService.open` → 才进入 `try`」，而 `lease.release()` 写在 `finally` 里。**打开失败（损坏 DB、已有 owner）会跳过释放**：同一长驻进程里再也取不到这把租约，团队的会话被一个已经不在运行的宿主锁住。
- **代码落点**：`packages/maef-cli/src/work-loop-commands.ts`——**从取得租约起**，构造端口、打开工作循环文件、建队、启动与推进循环**全部**在 `try` 内；内层 `finally` 关服务，外层 `finally` **无条件**还租约。**未取得租约的路径不受影响**（仍在取租约失败时直接抛 `CONFLICT`）。
- **忠实反例（`tests/integration/work-loop-cli.test.ts`，新增 2 项）**：
  1. 「gives the lease of the team back when the file of the run is broken」：在工作循环文件里写**无效 SQLite** ⇒ 入口点失败 ⇒ **同一进程内 `TeamLease.acquire` 必须拿得到租约**；
  2. 「gives the lease of the team back when another owner holds the file of the run」：用 `CoreInstanceLock` 占住该运行目录的工作循环锁（模拟已有 writer）⇒ 入口点失败（`OWNER_EXISTS`）⇒ 租约必须已归还。
  - 另在既有成功用例里**显式**断言「运行结束后租约已归还」（正常结束路径）。
- **红/绿**：红 = 本包实跑（第二次红跑，实现临时回退到上一包形状）：**两项都是「expected null not to be null」**——失败之后**租约再也拿不到**（即泄漏被忠实复现）。绿 = 入口点测试 **32/32**（退出码 0）。
- **受影响回归**：既有「refuses a second host that drives the same team」「refuses a second host in another process…」「refuses a second host that uses another directory of the run」保持通过 ⇒ **活跃互斥没有被削弱**（失败方仍 **0 创建、0 派发**）。
- **未运行**：真实实例上的并发驱动（真实运行才知）；跨机器不在范围。

### NWL-09 非法 project_ref 仍在创建三个会话后才被拒绝

- **根因（上一包残留）**：上一包把 Core 身份、TaskPolicy、信封契约前移了，但**真正的引用格式校验**仍在 `service.start` 的 `validateStartInput` 里，而 `start` 在 `ensureTeam` **之后** ⇒ `project_ref="bad/ref"` 会**先建三个原生会话**再抛 `INVALID_INPUT`。信封预检不含 `project_ref`，所以拦不住它。
- **代码落点**：
  - `packages/maef-orchestrator/src/service.ts`：把 start 输入里**不依赖团队**的那部分抽成**导出的** `checkStartFacts(facts)`（引用格式、Core 身份、任务正文、TaskPolicy），`validateStartInput()` **调用同一份**（不是抄一份）。契约规则与正则一字未改（`IDENTIFIER`）。
  - `packages/maef-cli/src/work-loop-commands.ts`：在**建库/建会话/派发之前**调用 `checkStartFacts()`，不合格即抛 `INVALID_INPUT`。
  - 顺序现在是：配置 → 范围（14 项）→ Core 身份 → TaskPolicy → **start 事实（含 project_ref/task_ref）** → 信封契约 → 租约 → 建库 → 建会话 → 派发。
- **忠实反例（`tests/integration/work-loop-cli.test.ts`，新增 2 项）**：
  1. 「refuses a project reference that is not a reference before anything is created」：`project_ref="bad/ref"` ⇒ `INVALID_INPUT`、**0 会话、0 提示**、**`work-loop.db` 根本没落地**；
  2. 「refuses a task reference that is not a reference before anything is created」：`task_ref="bad ref"` ⇒ 同样零副作用（此条在上一包已被信封预检拦下，本轮把**引用格式**统一到同一条规则下）。
- **红/绿**：红 = 本包实跑（第二次红跑，实现临时回退）：「**expected 3 to be +0**」——**三个会话确实被创建了**，与复核记录 `session_create_calls: 3` 一致。绿 = 入口点测试 **32/32**（退出码 0）。
- **受影响回归**：既有「creates nothing when the identity of the Core is missing」「refuses a task whose scope is not a list of names」「refuses a run whose budget does not pay for its first dispatch」保持通过；工作循环包自带的 start 校验测试（`workflow.test.ts` 8/8）保持通过 ⇒ **start 的判定没有被放宽**。
- **未运行**：真实运行中的引用冲突（真实运行才知）。

### NWL-11 ready 绑定无法持久化 conflict

- **根因（既有问题，复核方前轮漏检）**：`store.ts` 的写入守卫是「当前为 ready 且新状态不是 ready ⇒ 不写」。原意是**防止已核验的绑定回退到创建意图**，却把**合法的 conflict** 一起挡掉了：于是「已就绪的绑定在回读时发现目录/模型不符」虽然 `ensureTeam` 返回 conflict，**数据库里仍是 ready**；等事实看起来恢复正常，宿主就**自动继续**，绕过了「冲突不得自修」的约定。
- **代码落点**：
  - `packages/maef-orchestrator/src/store.ts`：`putBinding()` 的守卫改为——**ready → 任何非 ready 状态仍然拒绝**（含 planned/creating/unknown），**但 ready → conflict 允许并落盘**。
  - `packages/maef-orchestrator/src/team.ts`：
    - 所有绑定写入**合并旧证据**（`history`），冲突的证据与之前的证据**并存**，**不抹除**；
    - `ensureTeam()` 在读到**已持久化的 conflict** 时**先于任何回读**返回 conflict ⇒ **不会**因为「回读看起来正常」而自动清除；
    - 新增 **`approveBindingConflictResolution(bindings, teamKey, role, note)`**：**只有**人工决定 + 备注才能把 conflict 放回 `planned`；备注写入证据；绑定不是 conflict 时**直接拒绝**。
- **忠实反例**：
  - `packages/maef-orchestrator/tests/store.test.ts`（新增 2 项）：「writes a conflict over a binding that was ready」⇒ 落盘状态为 **conflict** 且证据在；「does not let a binding that was ready fall back to an intent」⇒ ready→planned **仍然被拒**（保护未被放宽）。
  - `packages/maef-orchestrator/tests/team.test.ts`（新增 4 项）：「keeps the conflict of a binding that was ready」；「does not continue by itself when the facts look normal again」（回读恢复正常后**仍停在 conflict**、**0 次创建**、证据仍在）；「lets a human decide that a conflict may be looked at again」（人工决定后**才能**再看一次，证据里同时有冲突记录与人工备注）；「refuses the resolution of a conflict that does not exist」。
  - 替身的一处**如实加强**：`team.test.ts` 的 `FakeRuntime.read()` 现在按**当前**形状回答回读（此前形状只在创建时生效，因此「已就绪的会话后来变了」无法被表达）。这是**替身能力的补齐**，不是放宽。
- **红/绿**：红 = 本包实跑：存储层「**expected 'ready' to be 'conflict'**」；团队层（第二次红跑）「expected 'ready' to be 'conflict'」×2 与「expected true to be false」（**自动继续**）。绿 = 存储测试 **18/18**、团队测试 **19/19**（退出码均为 0）。
- **受影响回归**：既有「does not repair a conflict by itself」「does not create the session again when the answer of the create was lost」「lets a human decide that an unknown binding may be tried again」「refuses a recovery of a binding that needs none」保持通过 ⇒ **未知创建仍不自动重发、恢复仍需人工**。
- **未运行**：真实实例上的绑定冲突与人工恢复（真实运行才知）；`approveBindingConflictResolution` **未接命令行**。

---

## 3. 本轮实际验证（真实退出码，不预填数量）

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `pnpm run typecheck` | **0** | — |
| `pnpm run lint` | **0** | `eslint packages tests --max-warnings 0` |
| `pnpm run security` | **0** | `dependency audit: passed`；`no obvious secret findings` |
| `pnpm run test` | **0** | **35 个文件 / 539 项通过**（本轮前 35 / 522，**+17**） |
| `python scripts/validate-kit.py` | **0** | 12 schema / 12 正例 / 87 负例 / **12** 任务卡 / 17 必需 AC / 依赖无环 |
| `pnpm run verify` | **0** | 含插件 typecheck/build |

**逐文件（各自退出码 0）**：

| 文件 | 本轮前 | 本轮后 | 覆盖 |
| --- | --- | --- | --- |
| `tests/integration/work-loop-cli.test.ts` | 22 | **32** | NWL-05（5）、NWL-06（1）、NWL-07（3）、NWL-09（2）+ 旧路径回归 |
| `packages/maef-adapter-opencode/tests/work-loop-port.test.ts` | 23 | **24** | NWL-06（1）+ NWL-03/10 回归 |
| `packages/maef-orchestrator/tests/team.test.ts` | 15 | **19** | NWL-11（4）+ NWL-02 回归 |
| `packages/maef-orchestrator/tests/store.test.ts` | 16 | **18** | NWL-11（2）+ NWL-08 回归 |
| `packages/maef-orchestrator/tests/attribution.test.ts` | 24 | 24 | NWL-04 回归（未改动） |
| `packages/maef-orchestrator/tests/workflow.test.ts` | 8 | 8 | start 校验回归（`checkStartFacts` 抽取后） |
| `tests/integration/work-loop-native.test.ts` | 9 | 9 | NWL-01 回归（未改动） |
| `tests/integration/work-loop-fake.test.ts` | 4 | 4 | 替身闭环回归（未改动） |

固定 SOP 门禁（**均带显式 `--stage L2`**；`verify` 本身无 `--stage` 选项，按其 CLI 实际形状调用）：

| 命令 | 退出码 | 输出 |
| --- | --- | --- |
| `python .sop/runtime/sop.py sync --stage L2` | **0** | `状态同步完成: L2 / <指纹>` |
| `python .sop/runtime/sop.py audit --stage L2` | **0** | `L2 audit 通过` |
| `python .sop/runtime/sop.py check --stage L2` | **0** | `L2 检查通过` |
| `python .sop/runtime/sop.py guard --stage L2` | **0** | `L2 guard 通过` |
| `python .sop/runtime/sop.py verify` | **0** | build / lint / test / security / integration 五个门禁全部自动检查通过 |

### 3.1 红证据的两轮说明（如实）

**第一轮红跑**（实现未改，只加了反例）：**14 项失败**，分三类：

| 类别 | 数量 | 失败内容 | 是否忠实 |
| --- | --- | --- | --- |
| NWL-05 | 4 | 「the entry point did not refuse the run」×2（假 canonical、自带端点）、「expected 'the environment variables MINIMAX_API…' to match /credential/」（凭据来源）、「expected true to be false」（未登记路线） | **忠实** |
| NWL-06 | 2 | CLI 侧「expected 'the run does not stay inside the scope…' **not to contain** 'synthetic-secret-of-the-address'」；适配器侧同形断言 | **忠实** |
| NWL-11（存储层） | 1 | 「expected 'ready' to be 'conflict'」 | **忠实** |
| NWL-07 | 2 | 失败点是「expected SqliteError{…} to be an instance of MaefError」——损坏 DB 抛的是 `SqliteError`，**断言把真正的缺陷挡住了** | **不忠实（被挡住）** |
| NWL-09 | 1 | 失败点是「expected WorkLoopError: the project reference is not… to be an instance of MaefError」——同样被挡住 | **不忠实（被挡住）** |
| NWL-11（团队层） | 4 | 3 项因**本轮反例的前提不成立**（替身的形状只在**创建时**生效，读回不随之改变，「已就绪的会话后来变了」无法被表达）＋ 1 项因人工解决入口**尚不存在**（缺导出） | **不忠实** |

**第二轮红跑**（把断言改成「拒绝即可 + 检查具体后果」，补齐替身读回形状，并**把实现临时回退**到上一包的状态：去掉 start 事实预检、把 `lease.release()` 放回内层 `finally`、恢复 store 的 ready 守卫）→ **6 项忠实红**：

- NWL-07 ×2：「**expected null not to be null**」——失败之后**同一进程内再也拿不到团队租约**（泄漏被忠实复现）；
- NWL-09 ×1：「**expected 3 to be +0**」——**三个会话确实被创建了**，与复核记录 `session_create_calls: 3` 一致；
- NWL-11（团队层）×3：「expected 'ready' to be 'conflict'」×2（冲突未落盘）与「expected true to be false」（**回读恢复正常后自动继续**）。

**随后实现按备份还原**（`git status` 与逐文件测试均确认），复跑为绿：入口点 32、存储 18、团队 19 全通过。

因此：**五项都有本包亲自跑出的红**；其中 NWL-07、NWL-09、NWL-11（团队层）的红是**回退旧实现后**跑出来的，不是「先改实现后补反例」。第一轮里被断言挡住的失败**如实记录为不忠实**，不冒充红证据。

---

## 4. 受影响的旧路径与未运行项

**受影响的旧路径（均有回归断言）**：
- `checkNativeBaseUrl` 的问题串**不再含地址**（调用方：端口、网关、CLI 检查）；
- 端口/网关的拒绝 details 由 `baseUrl` 改为**脱敏 `address`**；
- `WorkLoopStore.putBinding` 新增 **ready → conflict** 允许（其余 ready → 非 ready 仍拒绝）；
- `team.ts` 的绑定写入**合并证据**（历史不再被覆盖）；
- `ensureTeam` 新增**人工解决冲突**入口 `approveBindingConflictResolution`；
- `service.validateStartInput` 改为调用**导出的** `checkStartFacts`（判定规则未变）；
- CLI 入口点新增 **start 事实预检**、**租约保护范围扩大**；
- 隔离 provider 的检查改为**调用已核实路线表**（`providers` 形状、canonical、字段白名单、凭据变量、模型、环境变量）。

**未运行（本包明令禁止或不在范围内）**：
真实 OpenCode 实例、真实原生 Session、真实提示、真实模型/Provider 调用、真实凭据读取、用户会话盘点、Desktop 注册、工具回合权限负例、真实三角色任务、源码写入任务、Git 写入/提交/push、发布/部署/生产访问、旧 native lab 及其 9/4 账本、run-01…run-05 的账本与原始 evidence/journal、统一底座资产的落地。
**本轮新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、用户会话盘点 0、Desktop 注册 0、真实工具负例 0、底座代码落地 0。**

---

## 5. 边界与需要负责人决定的事

- **不自行进入下一阶段**：本包停在独立复核点；**不**自动进入统一底座、**不**自动跑真实团队测试。
- **仍需负责人另行签发**：真实三角色无工具互操作（预算候选仍是**严格 5** 或 **9**，见 `docs/reviews/MAEF-native-work-loop-adapter-repair-result.md` §5；**5/9 是宿主逻辑派发预算，不等于上游请求数或套餐扣量**）、工具回合负例（`deny-all` 的真实拦截）、Token Plan 容量观测。
- **需要负责人知道的能力收窄**：provider 路线目前只承认本仓库已核实的那一条；新增其它路线需要**核实证据 + 登记**（代码改动 + 复核），不会自动放行。
- **需要负责人知道的操作事实**：绑定冲突与未知创建的人工恢复目前**只在库层**（`approveBindingConflictResolution` / `approveBindingRecovery`），**没有**命令行入口；若真实运行中出现冲突，负责人需要知道这条恢复路径存在。

---

## 6. 落点清单（受影响路径）

**新增**：
- `packages/maef-adapter-opencode/src/provider-route.ts`（已核实路线表与路线核对）
- `docs/reviews/MAEF-native-work-loop-adapter-repair-closure-result.md`（本文件）

**修改**：
- `packages/maef-adapter-opencode/src/native-url.ts`（问题串不再含地址；新增脱敏）
- `packages/maef-adapter-opencode/src/work-loop-port.ts`、`team-gateway.ts`（拒绝 details 脱敏）
- `packages/maef-adapter-opencode/src/index.ts`（导出新模块）
- `packages/maef-cli/src/work-loop-commands.ts`（路线核对、start 事实预检、租约保护范围、检查明细脱敏）
- `packages/maef-orchestrator/src/service.ts`（导出并复用 `checkStartFacts`）
- `packages/maef-orchestrator/src/store.ts`（ready → conflict 允许落盘）
- `packages/maef-orchestrator/src/team.ts`（证据合并、`approveBindingConflictResolution`）
- `packages/maef-adapter-opencode/tests/work-loop-port.test.ts`、`packages/maef-orchestrator/tests/store.test.ts`、`packages/maef-orchestrator/tests/team.test.ts`、`tests/integration/work-loop-cli.test.ts`
- `docs/reviews/MAEF-native-work-loop-adapter-repair-result.md`（**文首更正，原文保留**）
- `.sop/tasks.json`、`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/state.json`、`docs/PROJECT_STATUS.md`（固定 SOP 的必要事实同步）

**未新增或升级任何依赖。**
