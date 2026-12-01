# 原生探针准备包结果：两项输出边界补丁 + 默认 dry-run 的探针工具

日期：2026-11-17（Asia/Shanghai）。项目 F:/projects/MAEF，b1-dev，HEAD `ea65e43` + 当前未提交/未跟踪工作区。执行者：OpenCode（唯一代码写入者）。范围依据：负责人批准并转交的 `docs/tasks/MAEF-native-probe-preparation.md`。缺陷来源：`docs/reviews/MAEF-work-loop-repair-2-review.md`（P2-A / P2-B）。

> **2026-11-17 更正（保留历史原文，见 `docs/reviews/MAEF-native-probe-tool-fix-result.md` 第 5 节）**：本报告 §3.4 的命令示例里的 `--base-url` / `--ledger` / `--run-root` / `--evidence` **在本轮工具修复后已被拒绝**（execute 模式退出码 3、dry-run 模式退出码 2），目标只来自**清单 + 项目根**；清单 schema 已升到 **0.2.0**（新增 `stage_id`，审批新增 `expires_at`/`stage_id`/`limits`/`target`/`digest`）。**现行命令见 `docs/tasks/MAEF-native-message-probe-draft.md` §2.2**。此外本报告的「不预先宣布必须降级」口径已收紧为「**不预判结论级别**」——**只有这三处措辞被就地收紧**，其余原文一律保留、不做改写。

本轮未提交、未 push、未发布、未部署、未访问生产、未新增第三方依赖、未修改 OpenCode 本体或固定 SOP 引擎、未修改既有 native lab。
**本轮新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、用户会话盘点 0、真实提示 0**；未读任何真实凭据，未注册 Desktop，**未实现集成原生 `WorkLoopPort`**。

## 0. 结论

- 评审的两项 **P2 输出边界**（P2-A 尾部分页矛盾、P2-B 尾部观察期间执行状态变化）**已关闭**，各有行为测试与真实退出码；**其余门禁未削弱**（既有 351 项工作流与全仓回归全部保持通过）。
- 探针工具**已准备到可审状态且默认不执行**：默认 dry-run 只解析本地合成清单、打印计划、零进程/零套接字/零凭据/零写文件；真实执行模式需要审批、已填槽位与回环地址，缺一项即拒绝（退出码 3）。
- **替身测试证明的是工具的行为，不是原生通过。** 本轮**没有**任何原生观测：原生 2.3.0 的消息键回读、分页游标形状、静止信号、权限匹配语义**全部 NOT_RUN**。
- **不预判结论级别**：草案按「直接协议字段 / 严格前提下的组合观测 / 仍未知」三级如实记录结论，并写明组合判据的前提；**最终级别由真实运行的证据决定**，是否接受由负责人决定。
- B1-S1 仍 `blocked/blocked`，`release.required_task_ids`/`required_ac_ids` 未扩大，未代签任何人类批准；旧的原生会话预算偏差（至少 9 个 / 上限 4）原样保留、未追认；**native lab 的 9/4 账本未被本轮读写**（有专门断言）。

## 1. 接收快照

- HEAD `ea65e438f4471e2ed972761e00bb12cb83e0542c`，分支 `b1-dev`；接收时工作区已有 21 个修改文件与 36 个未跟踪路径（修复包 1/2 的实现 + 另一条线的 GUI/插件改动），**全部保留**，未 `reset`/`clean`/`checkout`。
- 评审指纹核对一致：`service.ts` `d50f5429…b2cde`、`store.ts` `0bc407c8…8dad`、`attribution.ts` `e7c2fe7f…6506f`（本轮修改前的值）。

## 2. 两项输出边界补丁（P2-A / P2-B）

### 2.1 P2-A：尾部分页矛盾仍被接受

| 项 | 内容 |
|---|---|
| 根因（评审实测） | `attribution.ts` 的 `readTail` 只检查「消息为空」与「complete」，**忽略 cursor**。内存端口返回 `{messages:[],complete:true,cursor:"next"}` 时归属为 `completed`。 |
| 修复 | 尾部是同一次分页的一页，**与主分页使用同一套完整性规则**：`complete=true` 且 cursor 非空 ⇒ 矛盾（`pagination_contradiction`）；`complete=false` 且 cursor 为空 ⇒ 矛盾；`complete=false` 且无消息 ⇒ 不完整（`pagination_incomplete`）；只有「消息为空 + complete=true + cursor=null」才是稳定边界。**不再因 limit=1 忽略矛盾。** |
| 行为测试 | `packages/maef-orchestrator/tests/repair3.test.ts`「refuses a tail that says it is complete and names a cursor」「refuses a tail that says it is incomplete and names no cursor」「refuses a tail that names a cursor but carries no message」「refuses a tail that carries a new message」「accepts a legal empty tail」；宿主级「pauses the run when the tail of the session contradicts itself」（暂停 `pagination_contradiction`、零报告、三个 owner 仍在） |

### 2.2 P2-B：尾部读取期间执行状态改变未被检测

| 项 | 内容 |
|---|---|
| 根因（评审实测） | `decide` 先查一次 `idle`，再读尾部，然后直接 `completed`；合成端口在尾部读取时把状态改成 `running`，归属仍为 `completed`，执行状态**只读一次**。 |
| 修复 | **尾部观察前后各观察一次**：观察内容=执行状态 + **边界版本**。`running` ⇒ 等待（`role_still_running`）；状态 unknown/读取失败/读取超时 ⇒ **不接受为成功**（`execution_state_unknown`）；两次观察之间**边界版本变化** ⇒ 不接受（`boundary_version_changed`）。两次观察与尾部读取**共享同一绝对截止预算**，没有任何重试循环。端口类型窄改：`PortExecutionState` 增可选 `version`（`src/port.ts`）。 |
| 有限保证的声明 | 写进模块头与结果文档：这是**对被观察到的两个时刻的陈述**，**不是**「会话此后永远安静」的承诺，不得当作后者使用。 |
| 行为测试 | `repair3.test.ts`「waits when the role starts working again while the answer is observed」「refuses the answer when the last read of the state fails」「refuses the answer when the last read of the state never answers」「refuses the answer when the version of the boundary moved」「accepts the answer when the version of the boundary stayed」「keeps the answer of a role that used a tool」；宿主级「waits for the role when it starts working again while the answer is observed」（运行仍 active、派发仍 sent、零报告、owner 仍在） |

**没有削弱既有门禁**：归属的输入/正文/分页/终态检查原样保留；`repair.test.ts`、`repair2.test.ts`、`attribution.test.ts` 等既有断言**一条未改**，全部保持通过。

## 3. 探针工具（默认不执行）

### 3.1 文件清单与指纹（SHA256，工作区版本）

| 文件 | SHA256 |
|---|---|
| `scripts/native-message-probe.mjs` | `35b70a6179e5514732915948ea8754c9281947061c6c7bb8963f413d23e63b99` |
| `scripts/lib/native-message-probe/manifest.mjs` | `3f3364e7ab7b87433b6504d71a0917bcd3e1b7f7dec5dacb18544b11b84e5a80` |
| `scripts/lib/native-message-probe/budget.mjs` | `5ac3b3b08c07b758c1df8f2eb09391f836e52bbd73800ff1cfbe39da2f56d8d9` |
| `scripts/lib/native-message-probe/redact.mjs` | `1b16d63172e967790017b49702916bbcd09403e4329eef94059b574aa6cee980` |
| `scripts/lib/native-message-probe/http.mjs` | `515688c4ee568166528968aed379668a8c595c013beb43dec608a0947a46e948` |
| `scripts/lib/native-message-probe/client.mjs` | `6e8e4a278eb509bd39103be273b735b92e4ae79450f11719c02486d2f6589ac4` |
| `scripts/lib/native-message-probe/plan.mjs` | `c6a198314c7bcee145271439b25f2970709aded686dcc2458265dc23318f37bb` |
| `scripts/lib/native-message-probe/run.mjs` | `2c5ddf3cbfcc00286f0b82b2ed67803e008c0a8943dc28c93ed7776d8308e2c7` |
| `scripts/lib/native-message-probe/example-manifest.json` | `e208ed9cdb5830a704fdd6811929a27c7ed9e0aa35e279fda80187079621a49e` |
| `tests/native-message-probe/probe-tool.test.ts` | `e17b97d7ef4f1877691342da181391ee0a12c38b8c20876daccf1f58b1e6a692` |
| `packages/maef-orchestrator/src/attribution.ts`（改后） | `9dc6355dd9f56eac6772e34f9b9cf3a8b5e6376756bdec21ff0e105ef309ec29` |
| `packages/maef-orchestrator/src/port.ts`（改后） | `22ebe8d7bd715e9a0a4412ec795be6314932eaf365c60fd69e3ad5be29cd37f1` |
| `packages/maef-orchestrator/src/fakes/fake-port.ts`（改后） | `c64e3f3f49ca67559ff6b9a1fc30ff63820c76102af88b1fe320d8114356a47f` |
| `packages/maef-orchestrator/tests/repair3.test.ts`（新） | `36fae2169586f4cec14619c2ca9c3cfe98dcf6ec329bb83681be1c8a42c8f44c` |

### 3.2 替身测试（18 项，本地合成 HTTP 服务，**非原生**）

| 组 | 测试要点 |
|---|---|
| dry run（6 项） | 打印计划且**零请求/零文件**；拒绝未知字段；拒绝超上限预算；拒绝非回环地址；拒绝非 deny 权限策略；拒绝无 `msg_` 前缀的消息键 |
| 拒绝（3 项） | 无审批 → 退出码 3、零请求、零账本；provider 仍是槽 → 拒绝；非回环地址 → 拒绝 |
| 执行（9 项） | **首个请求到达运行时之前预算已落盘**；**消息键在发送前已写进 journal**；同一 run-id 二次执行被拒且零请求；send 超时 ⇒ 结果 unknown ⇒ 停止且只用了一个键；多页被 cursor 正确消费、合并无重复无缺口；结论按级别记录（`direct_field`/`composed_observation`/`unknown`）；凭据形状的值不进入证据；**native lab 的 9/4 账本逐字节未变**；探针写自己的账本与自己的计数 |

**这些测试不证明原生通过**：被测对象是工具与它的替身服务。

### 3.3 默认 dry-run 输出（实际执行，退出码 0）

```powershell
node scripts/native-message-probe.mjs
```

输出（节选，完整见 `docs/tasks/MAEF-native-message-probe-draft.md` §2.1 的格式）：

```
run: probe-example-01
mode: dry-run
approved: no

steps:
  - preflight: check the isolated binary and its version
      command: opencode --version
  - reserve: reserve the session and the prompts in the budget ledger
  - start: start the isolated instance with its own data, config and loopback port
      command: opencode serve --hostname 127.0.0.1 --port 0
  - create-session: create the one synthetic session with the deny permission policy
      network: POST /api/session
  - verify-session: read the session back and check the stored permission policy
  - journal-msg_maef_probe_example_01 / send-… / read-… / observe-…
  - journal-msg_maef_probe_example_02 / send-… / read-… / observe-…
  - evidence: write the redacted evidence
  - cleanup: stop the instance, confirm its exit and clean the run root

candidate:
  resources: 1 session(s), 2 prompt(s), 600000 ms of wall clock
  ceiling: {"sessions":1,"prompts":2,"wallClockMs":600000}
  instance: opencode 2.3.0 (port 0)
  permissions: [{"action":"*","resource":"*","effect":"deny"}]
  network: http://127.0.0.1:0

still open:
  - the provider of the probe: the slot is not filled in
  - the model of the probe: the slot is not filled in
  - the approval of the run: the manifest says pending
  - the usage limit and the cost limit of a real run: the tool only observes them
  - the executable and the version of the isolated instance
  - the cleanup of the run root: keep or remove

not done in this run:
  - no instance was started
  - no session was created
  - no message was sent
  - no model was called
  - no session of the user was read
  - no credential was read
```

### 3.4 后续真实执行的准确命令（**本包未执行**）

```powershell
node scripts/native-message-probe.mjs `
  --manifest <approved-manifest.json> `
  --mode execute `
  --base-url http://127.0.0.1:<port> `
  --approved-by "<the name of the owner>" `
  --ledger .sop/evidence/native-message-probe/budget.json `
  --run-root build/native-message-probe/<run id> `
  --evidence .sop/evidence/native-message-probe/<run id>.json `
  --timeout-ms 10000
```

退出码：`0` 成功 · `1` 检查失败或结果未知 · `2` 清单不可用 · `3` 被拒绝。
恢复：超时⇒unknown⇒**停止**（不换键重试、不另起环境）；同一 run-id 再执行被拒；崩溃后账本已占额度，下一轮须另起 run-id 并接受再占一份。

## 4. 完整运行候选（待审，不是运行授权）

| 项 | 候选 | 状态 |
|---|---|---|
| 可执行文件 / 版本 | `opencode` **2.3.0** | 本机只读 `opencode --version` → `v2.3.0`；与仓库内固定 client/plugin 2.3.0 一致 |
| 隔离数据根 | `build/native-message-probe/<run id>/xdg/{data,config,state,cache}` + `OPENCODE_CONFIG_DIR` + `OPENCODE_DB` | 与已执行过的 native lab 同一组参数（**本包未修改 lab**） |
| 端口 / 绑定 | `0`（运行时选空闲端口），绑定 `127.0.0.1` | 工具只接受回环地址 |
| 子进程环境 | allowlist 系统项（复用 `scripts/lib/lab-support.mjs` 的 `buildChildEnv`），移除 `OPENCODE_API_KEY`/`OPENCODE_SERVER_PASSWORD`/`OPENCODE_CONFIG*`/`OPENCODE_SESSION_ID` | 该模块未改；探针只**调用**它 |
| Session | 1 个专用合成 Session（id 由清单给定），目录在 run root 下 | 不指向真实工程 |
| provider / model | **槽位**，真实运行前由负责人点名 | 工具不猜测；未填即拒绝 |
| 权限 | `session.create` 带 deny 规则集，并**回读** `SessionInfo.permissions` 比对 | 形状可查；**匹配语义未知**（见 §6） |
| prompt | 最多 2 条，严格串行 | 用于验证同 Session 连续输入/输出边界 |
| 墙钟 / 单请求 | ≤ 10 分钟 / `--timeout-ms`（默认 10 s，且不超过墙钟） | 超时=未知→停止 |
| 用量 | `cost`/`tokens` **只观测** | 不承诺硬封顶；上限由人另定 |
| 消息内容 | 仅合成回显标记 | 标记是归属线索，**不是**认证或完成证明 |
| 网络 | 仅回环 + 官方只读 HTTPS | 本包实际网络使用 **0** |
| 停止与清理 | 调用方停自己启动的进程并确认退出；删前核对 realpath；不确定则保留并报告 | 与 lab 同纪律 |

## 5. 只读核验的固定协议事实（来源可查）

| 事实 | 出处 |
|---|---|
| `POST /api/session/{sessionID}/prompt`（body 含 `id`） | `@opencode/client/dist/chunks/contract-qdgaygb4.js` 第 330–346 行 |
| `GET /api/session/{sessionID}/message/{messageID}` | 同文件第 479–487 行 |
| `GET /api/session/{sessionID}/message`（query `limit/order/cursor/type`） | 同文件第 1032–1041 行 |
| `GET /api/session/{sessionID}` → `SessionInfo`（含 `permissions`、`time.busy/idle/updated`、`cost`、`tokens`） | 同文件第 273–280 行；types.d.ts 第 3221–3247 行 |
| `POST /api/session`（body 含 `permissions`） | 同文件第 249–262 行 |
| `PermissionRuleset = Array<{action, resource, effect}>`，`effect ∈ allow/deny/ask` | types.d.ts 第 1457 行；`@opencode/schema/dist/permission.js` |
| 原生消息键必须 `msg_` 前缀 | `@opencode/schema/dist/session-message.js` 第 19 行 |

## 6. 仍未知（NOT_RUN，不得写成已验证）

- **原生的一切观测**：K 的原样受理与精确回读、cursor 的真实形状与语义、assistant 的 `finish`/工具形状、会话 `time.busy/idle` 的实际推进、权限规则的**匹配语义**——全部 **NOT_RUN**。
- **规则集匹配语义**：客户端包只给出 `action: string`；`"*"` 是否为通配、存在哪些 action 名，**不在可读源码内**（服务端在本机是编译二进制）。因此「deny 规则确实阻止了默认授权的工具执行」**只能由运行时实测证明**，不能由类型推出。探针会记录实测到的 assistant 内容（含工具调用）与被存下的规则集，供人判断。
- **没有派发级原生事件**：输出归属只能由「直接字段 + 组合观测（专用 Session + 一次一个在途输入 + 精确回读 + 完整有序输出 + 无外来输入 + 明确终态 + 两侧静止且版本未变）」承担。**本包不预判结论级别**（最终级别由真实运行的证据决定）；探针会给出前提是否成立的证据。
- **工具回合场景**：本候选的两条消息都是纯回显，**没有**工具权限，因此**没有**测过工具回合；该场景保持 NOT_RUN。
- **ACK 丢失的未运行路径**：工具不重试、不换键；超时即 unknown，**不得**据此推断自动安全重放。
- **并发写者 / 进程重启 / 崩溃**场景：未测。
- **OS 级工具隔离**：本包证明的是控制层拒绝与 deny 规则**被存下**，**没有**操作系统级沙箱。

## 7. 命令与真实退出码（本轮实测，代码定稿后重跑）

| 命令 | 结果 | 退出码 |
|---|---|---|
| `npx vitest run` | 31 个测试文件 / **369 项全部通过**（准备前 338 项 / 30 文件，**+31**：`repair3` 13 项 + 探针 18 项） | 0 |
| `npx tsc -b tsconfig.build.json --force` | 成功 | 0 |
| `npx eslint packages tests --max-warnings 0` | 无告警 | 0 |
| `npx eslint scripts/lib/native-message-probe scripts/native-message-probe.mjs tests/native-message-probe --max-warnings 0` | 无告警（**本包新文件单独过 lint**；仓库既有 `scripts/*.mjs` 有两处**先前存在**的 lint 告警，不在既有门禁 `eslint packages tests` 范围内，本包未改它们） | 0 |
| `node scripts/security-gate.mjs` | dependency audit passed；no obvious secret findings | 0 |
| `python scripts/validate-kit.py` | `schemas_meta_valid=11, positive_fixtures=11, negative_mutations_rejected=80, task_cards=9, required_acs=17`，`runtime_tests=NOT_RUN`、`sop_L4=NOT_RUN`、`human_approvals=PENDING` | 0 |
| `npm --prefix plugins/maef-desktop-panel run typecheck` / `build` / `test` | 成功（5 文件 / 52 项通过） | 0 |
| `node scripts/native-message-probe.mjs`（默认 dry-run） | 打印计划 | 0 |
| 固定 SOP：`sync --stage L2` → `audit --stage L2` → `check --stage L2` → `guard --stage L2` → `verify` | 见 §8 | 0 |

## 8. 受控记录更新（SOP 侧）

| 记录 | 本轮变更 |
|---|---|
| `.sop/tasks.json` | 任务卡 `B1-S1-D` 追加本包的文件/测试/证据条目与 checklist 项，`status_note`/`defer_reason`/`next_action` 追加本轮事实；`release.required_task_ids`/`required_ac_ids` **未变**，`B1-S1` 仍 `blocked` |
| `.sop/docs/design.md` | 新增「工作流输出边界补丁与原生探针准备」一节 |
| `.sop/docs/risk.md` | 新增本轮实测范围与全部 NOT_RUN 段落（含「规则集匹配语义未知」「组合判据的前提」） |
| `.sop/reviews/design.md` | 新增范围变更登记（各文件 SHA256 与新的 design `scope_sha256`） |
| `.sop/state.json` | `reviews.design` 的 `sha256`/`scope_sha256` 与 `decision` 追加本轮登记 |
| `docs/PROJECT_STATUS.md` | 顶部追加本轮状态段落 |
| `docs/tasks/MAEF-native-message-probe-draft.md` | **重写**：三级结论口径（不预判结论级别）、只读核验的协议事实与出处、准确的 dry-run/执行命令与恢复说明、完整运行候选、仍需负责人决定的值 |

## 9. 仍需负责人决定的具体值

1. **provider 与 model 的具体值**（工具拒绝猜测）。
2. **真实运行的使用量/费用上限**（工具只观测 `cost`/`tokens`；顶层消息数 ≠ 内部模型调用数）。
3. **清理策略**：run root 删除还是保留（工具两者都支持，由调用方决定并报告）。
4. **是否批准一次真实运行**，以及批准的 scope 与有效期（写进清单 `approval`；工具拒绝没有审批的执行）。
5. **规则集匹配语义如何处置**：若真实运行不能证明 deny 规则确实阻止了默认授权的工具，需要决定是「限定到无工具代理的会话」还是「接受该残余风险并写明范围」。**本包不替这个决定下结论。**
6. **原生没有派发级事件**：本地开发的归属由组合判据承担；是否接受这一口径由人决定，探针负责给出前提是否成立的**证据**。
7. 其余 owner 决定项（签署早期草案 §9 任务；只读盘点现有原生会话；Desktop 插件注册与加载验收等）仍未决。

## 10. 停止点

本包完成后**停止并交回评审**：不提交、不 push、不发布、不部署。
**真实执行须另获批准。** 在真实探针给出证据之前，不得把「组合判据可行」写成「已验证」，也不得把替身测试当作原生通过。
