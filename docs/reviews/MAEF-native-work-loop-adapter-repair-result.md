# 真实工作流接线：一次集中修复的交付报告

> **2026-11-17 更正（由 `docs/reviews/MAEF-native-work-loop-adapter-repair-closure-result.md` 登记；原文保留，未删改）**：
> 1. 下面 §1.1 的「**把复核登记的十个根因（NWL-01…NWL-10）逐一关掉**」**不成立**。其后的独立复核（`docs/reviews/MAEF-native-work-loop-adapter-repair-review.md`）在原十项之外登记了 **NWL-05、06、07、09 的残留/修复引入路径**，并新增了 **NWL-11**（复核方**前轮漏检**的既有问题，**不是**本轮新引入）。
> 2. **确认关闭并保持关闭的是六项**：NWL-01、02、03、04、08、10（复核方明确不再重复列为未修，本轮也未重做，只做受影响路径回归）。
> 3. 上述五项已在收口包 `docs/tasks/MAEF-native-work-loop-adapter-repair-closure.md` 中关闭，落点与红/绿证据见 `docs/reviews/MAEF-native-work-loop-adapter-repair-closure-result.md`。该包**收窄**了能力：provider 路线现在只承认本仓库**已核实**的 Minimax Token Plan 路线，其它 provider **失败关闭**。
> 4. 本报告 §3 的实测数字（522 项测试、10 项「先改实现后加反例」的红证据口径）与 §4 的未运行项**继续有效**；收口包的实测见其 §3（**539 项**）。
> 5. 本报告 §5 的下一步（真实三角色无工具互操作、预算候选 5 或 9）**仍未签发**；**5/9 是宿主逻辑派发预算，不等于 provider 实际请求数、内部重试数或套餐扣量**。

日期：2026-11-17。执行合同：`docs/tasks/MAEF-native-work-loop-adapter-repair.md`（负责人实际转交）。
复核依据：`docs/reviews/MAEF-native-work-loop-adapter-review.md` 及其 `review-evidence.json` / `review-snapshot.json`。
执行者：OpenCode（普通 Build）；复核：本助手（需求/规格/证据协作角色）。

**状态：实现完成，等待独立复核。本报告不是人工验收，也不批准真实三角色运行。**

---

## 1. 给负责人看的：修好了什么，还剩什么不能证明

### 1.1 修好了什么

这一包把复核登记的十个根因（NWL-01…NWL-10）逐一关掉，全部落点都在接线包自己的代码里，没有新增产品功能，没有重开任何已关闭的旧问题：

- **角色现在真的知道自己该做什么**：每一条发给角色的消息里都带一份**角色档案**——固定职责、明确禁止事项、以及**根 `schemas/` 里那份权威的输出契约原文**（不是摘要，不是替身预置的知识）。合成服务不再靠会话标题猜角色、也不再靠自己的记忆拼格式：它**从收到的档案里读出角色和契约**，按那份契约作答；宿主不发档案，替身就答不出合法契约，运行直接暂停。
- **结果未知的创建不再自动重来**：绑定状态现在区分「**未尝试**」（planned）与「**可能已尝试**」（creating / unknown）。丢 ACK → 404 → 重启/再调用，绑定停在 unknown，**create 计数不再增加**；只有**人工批准的恢复决定**（`approveBindingRecovery`，带备注、写入证据）才允许再试一次。
- **分页到上限不再把前缀当全集**：原生端口达到自己的页上限而运行时仍指向下一页时，**明确报「分页不完整」**，宿主把它记成 `pagination_incomplete`（阻塞），不再返回一段前缀却声称完整；游标成环也会被抓住。
- **尾部状态记录不再遮住未读的消息**：尾部读取会**穿过 idle/state 记录一直读到真正末尾**（共用同一绝对截止）；后面藏着外来输入 → 阻塞 `foreign_input`；藏着第二个回答 → `boundary_not_stable`；游标成环 → `pagination_incomplete`。不再是「只看 limit=1 的那一页」。
- **配置检查认得真实形状**：隔离 provider 文件按 **OpenCode 2.3.0 的真实形状**（`providers` / `canonical` / `env` / `settings.apiKey` 的 `{env:NAME}` 引用 / `models`）核对，并**新增一项对运行实例模型目录的核对**——文件里写了模型不算数，**实例自己说它能提供什么**才算数（模型不在目录里、或被标记 deprecated，一律拒绝）。
- **原生传输不再跟随重定向**：端口与网关都用 `redirect: "manual"`，任何 3xx 都是失败；地址按**完整 origin** 校验（scheme、回环、userinfo、path、query、fragment）。回环服务模拟 307/308 时，**第二个服务收到的请求为 0**，任务正文不会离开被批准的目标。
- **一个团队只有一个驱动者**：新增**团队租约**（跨目录、跨进程），失败方**零创建、零派发**。
- **status 真正只读**：以只读方式打开工作循环文件，**不建表、不迁移、不重建索引、不接管执行权**；活动运行旁查询、不存在的 run、旧结构文件都查得了，且**文件结构、owner、预算、事件数一字未变**。
- **所有检查都在副作用之前**：配置 → 范围（含实例模型目录）→ **Core 身份** → **TaskPolicy** → **信封契约** → 团队租约 → 才建库、才建会话、才派发；缺 Core 身份/预算无效/数组不是字符串数组时，**零会话、零派发，连工作循环文件都不落地**。顺带修好了 `listOf` 的**问题收集晚于抛错**的顺序缺陷。
- **原生必需字段严格验证**：缺 `time.created` 或时间不可实现时**不再补 1970/当前时间**，而是「没有时间」；宿主据此拒绝，绝不把坏数据变成完成证据。同时**没有**给 assistant 消息强加它本来就没有的 session 字段——归属仍来自已核验的绑定。

### 1.2 还剩什么不能证明

- **全部证据仍是合成的**：本包用的是本机合成 HTTP 服务，说的是 2.3.0 的线格式。真实实例上的三角色闭环、真实模型的作答、真实 `deny-all` 拦截、真实计费与额度、真实上游请求次数——**一律 NOT_RUN**，本包不发起任何真实原生调用。
- **角色档案是被"送达"了，不是被"遵守"了**：合成服务按档案作答，证明的是**宿主真的把规则送到了角色手里**；真实模型是否遵守仍需真实运行证明。
- **模型目录检查只证明实例此刻这么说**：它不证明上游有额度，也不证明模型在真实回合里可用。
- **租约锁在项目目录里**：`<项目目录>/.maef/work/teams/<hash>.lock`。同一团队键 + 同一项目目录的所有驱动者互斥；**换项目目录**虽然仍被绑定核对挡住（目录不一致即冲突），但锁的位置随目录变化——这是"可限定并绑定权威运行目录"的取舍，不是新的持久原生实例身份。
- **`approveBindingRecovery` 只有库函数，没有命令行**：它需要**人工决定 + 备注**，本包**不新增**用户可见命令面；接线到 CLI 需要负责人另行批准。

### 1.3 原报告的两处过度声明（已更正，原文保留）

| 原报告的说法 | 更正 |
| --- | --- |
| 「13 项检查**全部在创建前**完成」 | **不成立**。修复前：`ensureTeam`（建会话）在 `coreIdentity`（Core 身份）之前，且 TaskPolicy 校验在 `start` 之后 ⇒ 缺 Core 身份时会**先建三个原生 Session 再报错**。修复后：范围核对（**14 项**，新增实例模型目录检查）→ Core 身份 → TaskPolicy → 信封契约 → 租约 → 才建库/建会话/派发。 |
| 「预算候选 **6** = 一次返工余量」 | **不成立**。成功路径是 **5 次派发**；**多 1 次只是多一次派发，不等于一整轮返工**。一轮完整返工 = Builder 返工 → Orchestrator 再分派 → Guardian 再审 → 最终汇总 = **再 4 次**，合计 **9 次**（替身层实测同样是 5 / 9）。候选因此是：**严格 5（缺陷即暂停）** 或 **9（允许一轮返工）**；**6 两者都不是**。 |

### 1.4 模型与套餐通路（按负责人本轮指示更新）

负责人已把 LLM 换成 **MiniMax Token Plan - GO / MiniMax - M3.1 - Flash**（provider id `minimax-cn-coding-plan-go`，model id `MiniMax-M3.1-Flash`）。本包**代码与配置里凡涉及模型名的地方都已改成这一组**（CLI 测试的隔离 provider 配置、合成服务目录、交付报告的命令与配置样例）；**旧历史文档、清单与证据（run-01…run-05）一律未改**，它们记的是当时真实发生的事。

---

## 2. 逐项：NWL-01 … NWL-10

> 每项记：**根因 → 代码落点 → 反例 → 红/绿 → 旧路径回归 → 未运行项**。
> **红证据的口径**：标「复核记录」的是复核方在 `review-evidence.json` 里的实测观察（原始数值见该文件）；标「本包红」的是本包在修实现前跑出来的失败。

### NWL-01 角色职责/限制/权威输出契约必须真正送达角色

- **根因**：`protocol.ts` 的信封只有 `task_input` 与报告正文，**没有任何角色规则**；`service.ts:247` 的首条信封同样如此；合成服务 `native-service.ts` 靠**会话标题**挑角色、靠自己脑子里的格式作答 ⇒ 真实默认模型拿不到自己的输出契约（复核记录）。
- **落点**：
  - `packages/maef-orchestrator/src/protocol.ts`：新增 `RoleProfile` / `RoleOutputContract`、`ROLE_DUTY` / `ROLE_FORBIDDEN` / `ROLE_OUTPUT_SCHEMA`（三个角色的固定职责与禁止事项），`roleProfileOf(role, document)` **携带根 schema 原文**（`$id` + `required` + 完整 `document`）；三种信封**都必须**带 `role_profile`；`profileProblems()` 校验档案完整且**属于收信的那个角色**（契约给 Orchestrator 的不能发给 Guardian）。
  - `packages/maef-orchestrator/src/service.ts`：`roleProfile(role)` 从 `SchemaRegistry` 读根 schema，四处信封构造（契约、控制×2、指派×2）都写入对应角色的档案。
  - `schemas/work-loop-envelope.schema.json` + `examples/work-loop-envelope.json`：**契约版本 0.1.0 → 0.2.0**（新增必填 `role_profile`）。**兼容处理**：宿主只写 0.2.0、**拒绝其它版本**（失败关闭）；仓库内无其它消费者，`work-loop-intent`/`work-loop-report`（角色**输出**契约）**仍是 0.1.0 不变**。
  - `tests/fixtures/native-service.ts`：`scriptedAnswer` **从收到的档案读角色与契约**并按契约填字段；没有档案 ⇒ 答不出合法契约。
- **反例（忠实）**：`tests/integration/work-loop-native.test.ts`
  - 「hands the rules of the role to every role」：抓取**实际发送的 5 条正文**，逐条断言档案存在、职责非空、禁止事项非空、`output_contract.schema_id` 指向 intent/report、必填字段与 `document.required` 一致；并断言 Orchestrator 3 条 / Builder 1 条 / Guardian 1 条且各自契约正确。
  - 「pauses the run when a role does not get its rules」：把档案从信封里去掉 ⇒ 替身答不出契约 ⇒ 运行 **paused**、**0 份报告**（宿主不伪造）。
- **红/绿**：红 = 复核记录（信封里没有角色规则，替身靠标题作答）；绿 = `work-loop-native.test.ts` **9/9 通过**（退出码 0），其中新增 2 项。**本项的实现先于反例落地，本包没有在旧实现上重跑红**。
- **旧路径回归**：替身包的 165 项工作流相关测试、根 522 项全绿。
- **未运行**：真实模型是否遵守档案；真实模型给出的答案是否符合契约（真实运行才知）。

### NWL-02 未尝试 vs 可能已尝试：一次 404 不得触发自动重建

- **根因**：`team.ts` 的 `creating`/`unknown` 绑定在「读回为 null」后**继续走创建路径**；确定性 Session id 被当成了"不会重复发送"的保证（复核记录：丢 ACK + read=null，两次 `ensureTeam` → unknown/unknown，**createCalls=2**）。
- **落点**：
  - `packages/maef-orchestrator/src/types.ts`：`BindingState` 增加 **`planned`**（未尝试）；注释写明 `creating`/`unknown` = 可能已尝试。
  - `packages/maef-orchestrator/src/team.ts`：创建前**两次落盘**——先 `planned`（未尝试），紧接 `creating`（可能已尝试）**再**调运行时；读回为 null 且状态不是 `planned` ⇒ **不创建**，落 `unknown` 并写证据「create 可能已到达运行时，宿主不重建」。
  - `packages/maef-orchestrator/src/team.ts`：**`approveBindingRecovery(bindings, teamKey, role, note)`**——只有**人工决定 + 备注**才能把 `unknown`/`creating` 放回 `planned`；备注写入证据。绑定不缺该决定时直接抛错。
- **反例（忠实）**：`packages/maef-orchestrator/tests/team.test.ts`
  - 「does not create the session again when the answer of the create was lost」：create 抛错且读回为 null ⇒ 第二次 `ensureTeam` 仍 `unknown`，**`runtime.creates` 不变**，绑定状态 `unknown`，证据含「may have reached the runtime」。
  - 「lets a human decide that an unknown binding may be tried again」：无人工决定 ⇒ create 计数不变；`approveBindingRecovery` 之后 ⇒ 团队建成（+3 次创建）。
  - 「refuses a recovery of a binding that needs none」：已就绪的绑定拒绝恢复。
- **红/绿**：红 = 复核记录（createCalls=2）；绿 = `team.test.ts` **15/15 通过**（退出码 0），新增 3 项。**实现先于反例落地，本包未在旧实现上重跑红**。
- **旧路径回归**：`team.test.ts` 原有 12 项全绿（重复绑定幂等、丢 ACK 回读、读回优先、冲突不自修、顶层性/目录/模型/权限策略冲突）。
- **未运行**：真实实例上丢 ACK 的复现（真实运行才知）；`approveBindingRecovery` 未接命令行。

### NWL-03 达到页上限仍有 next ⇒ 必须明确不完整

- **根因**：`work-loop-port.ts` 的 `listAll` 读满 64 页后**直接返回已读到的部分**，`readMessages` 再据此算出 `complete=true`、`cursor=null`（复核记录：rawPages=64、reportedComplete=true、reported_cursor=null）⇒ 第 65 页里的错误/外来输入被藏掉。
- **落点**：
  - `packages/maef-adapter-opencode/src/work-loop-port.ts`：`MAX_NATIVE_PAGES=64` 成为**显式边界**——到达上限而运行时仍指向下一页 ⇒ 抛 `MaefError`，`details.reason="pagination_incomplete"`、`details.detail` 说明「读了 N 页仍未结束」；游标成环（不再只是自环）也拒绝。
  - `packages/maef-orchestrator/src/attribution.ts`：`paginationProblem(error)` 把该错误映射成**阻塞 `pagination_incomplete`**，而不是笼统的 read_failed。
- **反例（忠实）**：
  - `packages/maef-adapter-opencode/tests/work-loop-port.test.ts`「refuses to answer with a prefix when the pages do not end」：合成服务的每一页都带 next ⇒ 端口**抛错**且 `details.reason === "pagination_incomplete"`。
  - `packages/maef-orchestrator/tests/attribution.test.ts`「reports the pagination as incomplete and not as an answer」：端口抛该错误 ⇒ 归属结果 `blocked / pagination_incomplete`。
  - 正常终止仍然通过：「reads a session whose pages really end」⇒ `complete=true`、`cursor=null`。
- **红/绿**：红 = 复核记录（reportedComplete=true）；绿 = 端口测试 **23/23**、归属测试 **24/24**（退出码均为 0）。**实现先于反例落地**。
- **旧路径回归**：端口原有 14 项（含游标/方向互斥、多页游标遍历）全绿；替身包的分页判据测试全绿。
- **未运行**：真实实例上超过 64 页的会话（真实运行才知）。

### NWL-04 状态记录不得遮住已知未读页

- **根因**：`attribution.ts` 的尾部只读 `limit=1` 的一页；**即使 `complete=false` 且仍带 cursor**，只要本页全是 idle/state 就返回 `stable`（复核记录：attribution kind=completed）⇒ 下一页里的外来输入被遮住。这是本包对尾部保证的**确定回归**。
- **落点**：`packages/maef-orchestrator/src/attribution.ts` 的 `readTail()` 改为**循环**：
  - 一页不是 state 记录 ⇒ 外来输入 → `foreign`（阻塞 `foreign_input`，带证据）；否则是输出 → `moved`（`boundary_not_stable`）；
  - 一页全是 state 记录**且不是末尾** ⇒ **继续读下一页**（共用同一绝对截止，游标成环 ⇒ `pagination_incomplete`）；
  - 到达末尾（`complete=true`）⇒ `stable`；
  - 超过页数上限或超时 ⇒ `incomplete`/`failed` ⇒ 阻塞。
- **反例（忠实）**：`packages/maef-orchestrator/tests/attribution.test.ts`（新增 4 项）
  - 「reads through the state records to the real end」：尾页是 idle + cursor，下一页才是末尾 ⇒ **completed**。
  - 「refuses a foreign input that hides behind a state record」⇒ **blocked / foreign_input**，证据含那条外来输入。
  - 「refuses a second answer that hides behind a state record」⇒ **unknown / boundary_not_stable**。
  - 「refuses a tail whose cursor comes back a second time」⇒ **blocked / pagination_incomplete**。
- **红/绿**：红 = 复核记录（kind=completed）；绿 = 归属测试 **24/24**（退出码 0）。**实现先于反例落地**。
- **旧路径回归**：归属原有 19 项（工具回合、终态、版本漂移、边界前后核对等）全绿；替身包的「执行静止/边界」测试全绿。
- **未运行**：真实实例上尾部带状态记录的读法（真实运行才知）。

### NWL-05 配置检查须认真实形状 + 运行时有效目录

- **根因**：`work-loop-commands.ts` 的 provider 检查**只认 `provider`（单数）**，而真实 run-05 成功配置顶层是 **`providers`**；`settings.apiKey` 在真实形状里是**字符串插值** `"{env:NAME}"`，旧检查却按对象 `{env:NAME}` 读；`canonical` 仅以「非自指」判合法，未核对 canonical/package、模型状态与真实凭据引用（复核记录：把 run-05 非秘密配置交给检查器 ⇒ `carries no provider`）。
- **落点**：`packages/maef-cli/src/work-loop-commands.ts`
  - `providerConfigCheck()` 按**已验证形状**核对：`providers` → 目标 provider 条目 → `canonical`（非空且**不自指**，run-04 的空 package 根因被挡）→ `models` 含本次模型 → `settings.apiKey` **必须是 `{env:NAME}` 引用**（写死的值、对象形状、缺失一律拒绝）→ `env` 名字列表 → 每个环境变量在进程里**确实有值**。
  - **新增 `runtimeModelCheck()`**：向**运行中的实例**读 `GET /api/model?location[directory]=…`（2.3.0 的 deepObject 形状），要求本次 `(providerID, modelID)` **在目录里**且**不被标记 deprecated**。这一步在**建任何会话之前**。
  - `packages/maef-adapter-opencode/src/team-gateway.ts`：新增 `models(directory)` 读目录。
- **反例（忠实）**：`tests/integration/work-loop-cli.test.ts`（provider 段 6 项）
  - 「refuses a file that holds its providers under another name」（旧形状 `provider`）→ 拒绝，**0 会话**。
  - 「refuses a credential that is written down」→ 拒绝。
  - 「refuses a provider that names itself as its own canonical name」→ 拒绝。
  - 「refuses a provider whose model is not the model of the run」→ 拒绝。
  - 「refuses a model that the instance does not offer」/「refuses a model that the instance marks as deprecated」→ 拒绝，**0 会话**（文件里写着模型不算数）。
  - 正例：「makes the team, runs the loop and ends it」用**真实形状**（`providers` + `canonical: minimax-cn-coding-plan` + `{env:…}` + `MiniMax-M3.1-Flash`）通过，**14 项检查全 ok**。
- **红/绿**：红 = **本包红**：改 fixture 之前 `work-loop-cli.test.ts` 退出码 1、3 项失败，错误为「holds its providers under `provider`」（正是复核记录的那条）；绿 = **22/22 通过**（退出码 0）。
- **旧路径回归**：CLI 原有 8 项（跑完闭环、状态可读、重复启动不重复建会话、越界/缺凭据/坏配置被拒）改写后仍全绿。
- **未运行**：真实实例的目录与真实额度（真实运行才知）；上游是否可达不在本包证明范围。

### NWL-06 原生传输拒绝重定向 + 严格回环 origin

- **根因**：`team-gateway.ts` 与 `work-loop-port.ts` 的 `fetch` **未禁止重定向**（复核记录：两条 transport 都是 `default-follow`）；CLI 只查回环 hostname，未约束 origin/协议/URL 组成 ⇒ 回环服务的 307/308 可把**创建或 prompt 的正文**转发到未批准 origin。
- **落点**：
  - 新增 `packages/maef-adapter-opencode/src/native-url.ts`：`checkNativeBaseUrl()` 校验 **scheme（http/https）、回环 host、无 userinfo、无 path、无 query、无 fragment**；`isRedirectStatus()`。
  - `work-loop-port.ts` 与 `team-gateway.ts`：`fetch(..., { redirect: "manual" })`，任何 3xx ⇒ 抛错（**不重发、不转发**）；构造时地址不合法 ⇒ 直接拒绝。
  - `packages/maef-cli/src/work-loop-commands.ts`：`instance_is_local` 检查改为**整个 origin**。
- **反例（忠实）**：
  - `packages/maef-adapter-opencode/tests/work-loop-port.test.ts`「never follows a redirect of the runtime」（端口）与「the gateway of the sessions → never follows a redirect of the runtime」（网关）：两个本机合成服务，A 回答 307/308 指向 B ⇒ **B 的 requests/creates/prompts 全为 0**，A 侧抛「redirect」。
  - 「refuses an address that is not an origin」（端口与网关各一）。
  - `tests/integration/work-loop-cli.test.ts`「refuses an address that carries a path, a query or a user name」：四种地址全部拒绝，**0 会话**。
- **红/绿**：红 = 复核记录（`default-follow`）；绿 = 端口测试 **23/23**、CLI **22/22**（退出码均为 0）。**实现先于反例落地**。
- **旧路径回归**：端口原有 14 项（含 ACK、读回、401/429、超时）全绿。
- **未运行**：真实实例是否会发重定向（真实运行才知）；本包只证明**不跟随**。

### NWL-07 同一组角色会话只能有一个驱动者

- **根因**：CLI 允许不同 `run_dir`；`team.ts` 只按 teamKey/role 生成同一 Session id；`service.ts` 只锁**各自目录** ⇒ 两个宿主用不同运行目录各持一把锁即可驱动同一组 Session（复核记录）。
- **落点**：
  - `packages/maef-orchestrator/src/team.ts`：**`teamLeasePath(projectDir, teamKey)`** + **`TeamLease`**（复用 `@maef/core` 的 `CoreInstanceLock`，进程死即释放、活锁不删）。租约在**项目目录**下，不随运行目录变化 ⇒ 换目录、换进程都撞同一把锁。
  - `packages/maef-cli/src/work-loop-commands.ts`：`startWorkLoopCommand` 在**建库/建会话之前**取租约；取不到 ⇒ 抛 `CONFLICT`（"another host drives the sessions of the team"），**零创建、零派发**；`finally` 释放。
- **反例（忠实）**：`tests/integration/work-loop-cli.test.ts`「the ownership of a team」3 项
  - 同进程持租约 ⇒ 第二个宿主被拒，`service.creates === 0`、`prompts` 为 0。
  - **另起真实子进程**（`tests/fixtures/lock-holder.ts`，`--import tsx`）持同一把锁 ⇒ 父进程被拒，**0 创建、0 提示**（跨进程证据）。
  - 另一个 `run_dir` ⇒ 同样被拒。
- **红/绿**：红 = 复核记录（两个宿主各持一把锁）；绿 = CLI **22/22**（退出码 0）。**实现先于反例落地**。
- **旧路径回归**：CLI 其余项全绿；替身包的跨进程排他测试全绿（`work-loop-concurrency.test.ts`）。
- **未运行**：真实实例上的并发驱动（真实运行才知）；租约锁文件的**残留**由操作系统释放，跨机器不在范围。

### NWL-08 status 真正只读

- **根因**：`statusWorkLoopCommand` 无锁打开**可写**的 `WorkLoopStore`，其构造器会 `DROP/CREATE` 索引并跑迁移 ⇒ 查一个不存在的 run 就能把 `schema_version` 从 **14 改成 16**（复核记录）。
- **落点**：
  - `packages/maef-orchestrator/src/store.ts`：构造器接受 `options.readOnly`；**`WorkLoopStore.openReadOnly(file)`** 用 `new Database(file, { readonly: true, fileMustExist: true })` 打开 ⇒ **不建表、不迁移、不写索引**；`claim()` 与 `assertOwner()` 在只读文件上直接拒绝（`READ_ONLY`）。
  - 只读读取对**旧结构**友好：缺表 ⇒ 空列表（`hasTable()` 守卫），缺列 ⇒ 空值，文件形状**一字不改**。
  - `packages/maef-cli/src/work-loop-commands.ts`：`statusWorkLoopCommand` 改用 `WorkLoopStore.openReadOnly`。
- **反例（忠实）**：`tests/integration/work-loop-cli.test.ts`「the status of a run」3 项
  - 「reads the file and changes nothing in it」：查完前后 **`schema_version`、owner epoch、预算、事件数全等**。
  - 「reads a file of an older structure without changing it」：自建**旧结构** DB（无 `task_input`/`started_at`/`deadline_at`、无派发表）⇒ 读得出 `completed`，`schema_version` 不变，owner 不变。
  - 「refuses a run that does not exist without touching the file」：查不存在的 run ⇒ 抛错，**文件三要素不变**。
- **红/绿**：红 = **本包红**：旧结构用例在改实现前退出码 1（`no such table: work_loop_dispatches`，随后 `work_loop_events`）；绿 = CLI **22/22**（退出码 0）。
- **旧路径回归**：替身包与 GUI/插件的 store 相关测试全绿（根 522 项）。
- **未运行**：真实运行中并行查询（真实运行才知；合成层已覆盖"活动运行旁查询"的文件不变性）。

### NWL-09 完整检查必须在建库/建会话/派发之前

- **根因**：CLI `:572` 先 `ensureTeam`、`:609` 才 `coreIdentity` ⇒ **缺 Core 身份时先建三个原生 Session 再报错**；TaskPolicy 校验在 `start` 内；`listOf` 的问题**收集晚于抛错**（数组不是字符串数组时静默通过）。
- **落点**：`packages/maef-cli/src/work-loop-commands.ts`
  - 顺序改为：**配置 → 范围核对（14 项，含实例模型目录）→ Core 身份 → TaskPolicy（`validateTaskPolicy`）→ 信封契约预检（`checkEnvelopeContract`：三种信封各按根 schema 校验一遍）→ 团队租约 → 才 `WorkLoopService.open`（建库）→ `ensureTeam`（建会话）→ `start`（派发）**。
  - `readWorkLoopConfig`：**先把三个列表读出来再抛错**，数组不是字符串数组会**明确报错**。
  - `packages/maef-orchestrator/src/protocol.ts`：新增 **`checkEnvelopeContract(schemaDir, {taskRef, taskInput})`**（宿主侧预检，不建库即可发现契约不成立）。
- **反例（忠实）**：`tests/integration/work-loop-cli.test.ts`「the order of the checks」3 项
  - 「creates nothing when the identity of the Core is missing」⇒ 拒绝，**0 会话、0 提示，且 `work-loop.db` 根本没落地**。
  - 「refuses a task whose scope is not a list of names」（`files: [42]`）⇒ 拒绝（这条**修复前会被静默接受**），0 会话。
  - 「refuses a run whose budget does not pay for its first dispatch」（budget 0）⇒ 拒绝，0 会话。
- **红/绿**：红 = 复核记录（先建 Session 再报错）+ `listOf` 顺序缺陷；绿 = CLI **22/22**（退出码 0）。**实现先于反例落地**。
- **旧路径回归**：根 522 项全绿。
- **未运行**：真实 Core 缺失/发现失败的现场（真实运行才知）。

### NWL-10 原生必需字段严格验证，不补造缺失时间

- **根因**：`work-loop-port.ts` 把缺失 `time.created` 映射成 **`1970-01-01`**（看起来合法的成功证据）；固定 2.3.0 的 `user.time.created` 是**必需字段**（客户端 `types.d.ts:1487`）（复核记录：`invented_created_at=1970-01-01T00:00:00.000Z`，attribution kind=completed）。
- **落点**：`packages/maef-adapter-opencode/src/work-loop-port.ts` 的 `toPortMessage()`：`time.created` 缺失、不是有限数、非正数或**不可实现的时刻** ⇒ `createdAt = ""`（**没有时间**），宿主据此 `input_timestamp_invalid` / `output_timestamp_invalid` 拒绝；**不再**补 1970/当前时间。同时**没有**给 assistant 强加 session 字段——归属仍来自已核验绑定（`sessionID` 缺失时用绑定推导），不要求原生消息带它本来没有的字段。
- **反例（忠实）**：`packages/maef-adapter-opencode/tests/work-loop-port.test.ts`
  - 「does not invent a moment of creation」：合成服务去掉 `time.created` ⇒ 读回的消息 `createdAt === ""`（不是 1970）。
  - 「does not invent a moment out of an impossible one」：`time.created = 1e20`（没有这样的时刻）⇒ 同样 `""`，**且端口不抛异常**。
  - 「reads a legal moment of creation」：正常数据 ⇒ 合法 ISO 时刻（回归保护）。
- **红/绿**：红 = 复核记录（1970 被当成完成证据）；绿 = 端口测试 **23/23**（退出码 0）。**实现先于反例落地**。
- **旧路径回归**：端口原有 14 项、归属 24 项全绿。
- **未运行**：真实实例上缺时间的消息（真实运行才知）。

---

## 3. 本包的实际验证（真实退出码，不预填数量）

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `pnpm run typecheck` | **0** | — |
| `pnpm run lint` | **0** | `eslint packages tests --max-warnings 0` |
| `pnpm run test` | **0** | **35 个文件 / 522 项通过**（修复前 35 / 489，**+33**） |
| `pnpm run security` | **0** | `dependency audit: passed`；`no obvious secret findings` |
| `python scripts/validate-kit.py` | **0** | 12 schema / 12 正例 / **87 负例** / **11 任务卡** / 17 必需 AC / 依赖无环 |
| `pnpm run verify` | **0** | 含插件 typecheck/build |

固定 SOP 门禁（**均带显式 `--stage L2`**；`verify` 本身无 `--stage` 选项，按其 CLI 实际形状调用）：

| 命令 | 退出码 | 输出 |
| --- | --- | --- |
| `python .sop/runtime/sop.py sync --stage L2` | **0** | `状态同步完成: L2 / <指纹>`（指纹记录在 `.sop/state.json` 的 `last_sync`） |
| `python .sop/runtime/sop.py audit --stage L2` | **0** | `L2 audit 通过` |
| `python .sop/runtime/sop.py check --stage L2` | **0** | `L2 检查通过` |
| `python .sop/runtime/sop.py guard --stage L2` | **0** | `L2 guard 通过` |
| `python .sop/runtime/sop.py verify` | **0** | build / lint / test / security / integration 五个门禁全部自动检查通过 |

**单项测试文件（各自退出码 0）**：
`packages/maef-adapter-opencode/tests/work-loop-port.test.ts` **23/23**；
`packages/maef-orchestrator/tests/team.test.ts` **15/15**；
`packages/maef-orchestrator/tests/attribution.test.ts` **24/24**；
`tests/integration/work-loop-native.test.ts` **9/9**；
`tests/integration/work-loop-cli.test.ts` **22/22**。

**本包亲自跑出的红**（改实现之前，退出码 1）：
- NWL-05：`work-loop-cli.test.ts` **3 项失败**——`the file of the isolated provider holds its providers under 'provider'`；
- NWL-08：旧结构用例失败——`no such table: work_loop_dispatches` / `work_loop_events`。

**没有本包红证据的项**：NWL-01/02/03/04/06/07/09/10 —— 这些项是**先改实现、后加忠实反例**；它们的红证据引用复核方的 `review-evidence.json` 实测值（本报告 §2 每项均标出）。**这一点不隐瞒**：本包不能声称这些项"先红后绿"。

---

## 4. 受影响的旧路径与未运行项

**受影响的旧路径（均有回归断言）**：
信封契约版本 0.1.0 → **0.2.0**（三种信封新增必填 `role_profile`；宿主拒绝其它版本）；
`PortMessage.createdAt` 在无时间时为 `""`（不再 1970）；
绑定状态新增 `planned`；
`WorkLoopStore` 构造器新增只读形态；`store.ts` 新增 `READ_ONLY` 错误码；
`verifyWorkLoopScope` 变为**异步**并新增 `runtime_model_catalogue` 检查（**14 项**）；
CLI 入口新增租约与前置检查；替身服务的角色来源改为**档案**而非标题。

**未运行（本包明令禁止或不在范围内）**：
真实 OpenCode 实例、真实原生 Session、真实提示、真实模型/Provider 调用、真实凭据读取、用户会话盘点、Desktop 注册、工具回合权限负例、真实三角色任务、源码写入任务、Git 写入/提交/push、发布/部署/生产访问、旧 native lab 及其 9/4 账本、run-01…run-05 的账本与原始 evidence/journal。
**本包新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、真实提示 0、真实凭据读取 0、用户会话盘点 0、Desktop 注册 0、真实工具负例 0。**

---

## 5. 下一步：真实三角色无工具互操作（**需负责人另行签发**）

- **模型/通路**：**MiniMax Token Plan - GO / MiniMax - M3.1 - Flash**（provider `minimax-cn-coding-plan-go`，model `MiniMax-M3.1-Flash`），凭据来源变量 `MINIMAX_API_KEY_GO`，隔离 provider 配置按 §1.4 的形状（`canonical: minimax-cn-coding-plan`）。
- **预算（按真实派发序列算，不沿用旧数字）**：
  - 成功路径 = **5** 次派发（契约 → Builder → 控制 → Guardian → 控制/收口）= **5 次模型往返**；
  - 一轮完整返工 = **再 4** 次（Builder 返工 → Orchestrator 再分派 → Guardian 再审 → 最终汇总）⇒ 合计 **9** 次；
  - **候选：严格 5（缺陷即暂停）或 9（允许一轮返工）**；**6 两者都不是**，原报告的「6 = 一轮返工余量」已在 §1.3 更正。
- **命令**（与原报告 §8 同形，配置按 §1.4 更新）：
  ```
  maef work-loop start --config <work-loop.config.json>
  maef work-loop status --run-id <run_id> --run-dir <run_dir>
  ```
  配置样例见原报告 §8.3，模型与 provider 配置按 §1.4 替换。
- **负责人要在签发前定的事**：①预算取 5 还是 9；②实例、目录、有效期与额度；③是否同时授权**工具回合负例**（`deny-all` 的真实拦截，本包**未**做）；④**Token Plan 容量测试**的口径——每次派发＝一次模型往返，故 5 次＝5 次往返、9 次＝9 次往返，容量观测随该预算一并产生，本包**不自行发起**。

---

## 6. 落点清单（受影响路径）

**新增**：`packages/maef-adapter-opencode/src/native-url.ts`、
`docs/reviews/MAEF-native-work-loop-adapter-repair-result.md`（本文件）

**修改**：`packages/maef-orchestrator/src/{protocol,attribution,team,store,service,types,errors}.ts`、
`packages/maef-adapter-opencode/src/{work-loop-port,team-gateway,index}.ts`、
`packages/maef-cli/src/work-loop-commands.ts`、
`schemas/work-loop-envelope.schema.json`、`examples/work-loop-envelope.json`、
`packages/maef-adapter-opencode/tests/work-loop-port.test.ts`、`packages/maef-orchestrator/tests/team.test.ts`、
`packages/maef-orchestrator/tests/attribution.test.ts`、`tests/integration/work-loop-native.test.ts`、
`tests/integration/work-loop-cli.test.ts`、`tests/fixtures/native-service.ts`、
`docs/reviews/MAEF-native-work-loop-adapter-result.md`（更正，原文保留）、
`.sop/tasks.json`、`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`docs/PROJECT_STATUS.md`

**未新增或升级任何依赖**（仍只有工作区内的 `@maef/orchestrator` 链接）。
