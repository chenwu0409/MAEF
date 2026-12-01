# 原生消息协议探针（准备到可审状态，默认不执行）

状态：**工具已修复并准备就绪，默认 dry-run；真实执行须另行批准**。依据 `docs/tasks/MAEF-native-probe-preparation.md`（负责人批准的准备包）与 `docs/reviews/MAEF-work-loop-repair-2-review.md` 的口径更正；2026-11-17 按 `docs/tasks/MAEF-native-probe-tool-fix.md` 修复了 8 个根因（交付报告见 `docs/reviews/MAEF-native-probe-tool-fix-result.md`）。
本轮**没有**执行探针：**未启动原生实例、未创建 Session、未发送提示、未调用模型、未盘点用户会话、未读凭据、未注册 Desktop**。
探针的替身测试全部针对**本地合成 HTTP 服务**：它们证明工具的行为，**不证明原生通过**。

## 0. 结论分级（本轮更正的口径）

上一版草案把「没有原生派发 ID 关联事件」直接推成「探针全通过也必然只能降级」，结论过早。现按三级记录，每条结论都必须落在其中一级：

| 级别 | 含义 | 例子 |
|---|---|---|
| **直接协议字段** | 由协议的一个字段直接证明 | 消息键 K 可按 ID 精确回读且正文一致；会话回读中存有探针写入的 deny 规则；分页的 `cursor.next` 与 `data` 的形状；assistant 消息的 `finish` 取值 |
| **严格前提下的组合观测** | 只在明确前提下成立的前提组合，不是一个字段 | 「输出属于这次派发」：前提=专用且 MAEF 独占的 Session + 一次一个在途输入 K + 精确回读成功 + 有序输出完整无外来输入 + 明确终态 + 观察两侧会话静止且边界版本未变 |
| **仍未知/不支持** | 本轮不证明 | 原生没有派发级事件；规则集**匹配语义**（客户端包只给出 `action: string`）；并发写者/重启场景；顶层消息数与内部模型调用数的换算 |

**不预判结论级别**：每条结论按 `direct_field` / `composed_observation` / `unknown` 三级**如实记录**，**最终级别由真实运行的证据决定**，不由文档预先决定。若组合判据的前提在真实运行中成立，则本地开发的归属需求可由「直接字段 + 组合观测」满足；若不成立，探针会给出**具体的**残余风险与适用范围，而不是一句「降级」。
**也不把位置推断冒充原生关联字段**，**不把模型回显标记当作真实性证明**（标记只是归属线索）。

## 1. 固定 2.3.0 的协议事实（只读核验，来源可查）

来源：本仓库 `plugins/maef-desktop-panel/node_modules/@opencode/client`（client 与 plugin 均为 **2.3.0**），以及本机已安装的 `opencode v2.3.0`（只读 `--version`）。

| 事实 | 出处 |
|---|---|
| `POST /api/session/{sessionID}/prompt`，body 含 `id`/`text`/`files`/`agents`/`skills`/`metadata`/`delivery` | `.../@opencode/client/dist/chunks/contract-qdgaygb4.js` 第 330–346 行 |
| `GET /api/session/{sessionID}/message/{messageID}` | 同文件第 479–487 行 |
| `GET /api/session/{sessionID}/message`，query `{limit, order, cursor, type}` | 同文件第 1032–1041 行 |
| `GET /api/session/{sessionID}` → `SessionInfo` | 同文件第 273–280 行 |
| `POST /api/session`，body `{id?, parentID?, title?, agent?, model?, location?, metadata?, permissions?}` | 同文件第 249–262 行 |
| `SessionInfo.permissions?: PermissionRuleset`、`SessionInfo.time.{created,updated,busy?,idle?}`、`cost`、`tokens` | `.../promise/generated/types.d.ts` 第 3221–3247 行 |
| `PermissionRuleset = Array<PermissionRule>`，`PermissionRule = {action: string, resource: string, effect}`，`PermissionEffect = "allow"｜"deny"｜"ask"` | types.d.ts 第 1457 行；`@opencode/schema/dist/permission.js` |
| `Permission.Reply = "once"｜"always"｜"reject"` | `@opencode/schema/dist/permission.js` |
| 原生消息键必须以 `msg_` 开头 | `@opencode/schema/dist/session-message.js` 第 19 行 |

**只读核验仍缺的部分（不得猜）**：规则集的**匹配语义**（`action`/`resource` 是否支持通配、存在哪些 action 名）**不在可读的客户端包内**——服务端实现在本机是编译后的二进制。因此「deny 规则确实阻止了工具执行」**只能由运行时的实测证明**，不能由类型声明推出。

## 2. 工具与命令

工具：`scripts/native-message-probe.mjs` + `scripts/lib/native-message-probe/`（清单解析、独立预算账本、脱敏、回环 HTTP 客户端、原生 API 调用、计划、运行）。
清单 schema：**0.3.0**（`stage_id`、审批的 `expires_at`/`stage_id`/`limits`/`target`（`target` 含 `base_url` 与 **`project_root`**）/`digest`）。账本 schema：**3**（带 `projectRoot`）。证据 schema：**0.3.0**。
替身测试：`tests/native-message-probe/probe-tool.test.ts`（**85 项**，本地合成 HTTP 服务 + 本地文件出口）。

### 2.1 默认 dry-run（不执行任何真实动作）

```powershell
node scripts/native-message-probe.mjs --manifest scripts/lib/native-message-probe/example-manifest.json
```

只做三件事：解析本地合成清单、打印计划（步骤/写入/请求/预算/待定项）、返回 0。**不启动进程、不开套接字、不读凭据、不写文件。**
退出码：`0` 计划已出 · `2` 清单不可用（逐条列出问题）· `3` 带了被拒参数。

摘要命令（**不批准任何事**，只打印绑定清单的摘要）：

```powershell
node scripts/native-message-probe.mjs --print-digest --manifest scripts/lib/native-message-probe/example-manifest.json
# -> 2afac9d7b161d95518437ba4ec93cab12169ce2e3e91a4f860b34a0e7f214289
```

> 示例清单的 `approval.target.project_root` 是**未填的槽**（`<absolute project root>`），因此该槽参与摘要；填入真实绝对根后摘要会变，需按同样方式迭代到不再变化。旧的 `eed8a673…` 摘要**已作废**（对应 0.2.0 的清单）。

### 2.2 后续真实执行（**本包未执行**；执行需负责人另行批准并填齐 §3 的槽）

**目标不由命令行决定**：地址、账本、run root、证据都来自**清单 + 项目根**。`--base-url`、`--ledger`、`--run-root`、`--evidence` 一律被拒（execute 模式退出码 **3**，dry-run 模式 **2**，零请求零写入）。

```powershell
# 1) 负责人把 provider/model/审批写进清单（approval.status = "approved"，并填齐
#    approved_by / scope / approved_at / expires_at / stage_id / limits /
#    target.base_url / target.project_root）
#    target.project_root 必须是**该次批准的绝对真实项目根**（例如 F:/projects/MAEF），
#    它是空槽时整份清单不能被批准。
# 2) 用下面的命令算出清单摘要并填回 approval.digest（填完摘要会变，需迭代到不再变化）
node scripts/native-message-probe.mjs --print-digest --manifest <approved-manifest.json>
# 3) 启动自建隔离实例（由调用方负责生命周期），取得回环地址与端口
# 4) 执行探针（--project-root 必须与清单里批准的那个根是同一个真实目录）：
node scripts/native-message-probe.mjs `
  --manifest <approved-manifest.json> `
  --mode execute `
  --approved-by "<the name of the owner>" `
  --project-root "F:/projects/MAEF" `
  --timeout-ms 10000
```

要点：

- `--approved-by` 在 execute 模式下**必填**，且必须与清单 `approval.approved_by` **完全一致**；省略或冒名 ⇒ 退出码 3，零请求零写入。
- **`--project-root` 现在被批准绑定**：`--project-root` 的**真实路径**必须与清单 `approval.target.project_root` 的真实路径相同（Windows 下按盘符与大小写归一）。不一致 ⇒ **退出码 3、零请求、零写入**，且发生在预算预留**之前**。因此**同一份批准、同一个 run、同一个 stage 换到另一个根，拿不到第二份预算**。
- `--project-root` 同时用于解析清单里已批准的相对路径（run root / 数据根 / 配置目录 / 会话目录）；它不能移动目标地址，也不能移动账本。
- 清单里的 `network.base_url` 与 `approval.target.base_url` 必须**一致且都是回环地址**；带 userinfo、路径、query、fragment 或非 http(s) scheme 一律拒绝。
- 审批过期、日期非法、`expires_at ≤ approved_at`、`approved_at` 在将来 ⇒ 退出码 3。
- 清单在冻结（写入 `approval.digest`）之后被改动 ⇒ 摘要不符 ⇒ 清单无效，退出码 2。
- 工具**永不**自行启动或停止实例：进程的生命周期属于调用方（只有它知道自己启动的是哪个进程）。dry-run 的计划里，`external-lifecycle` / `external-stop` 两步明确标注 `owner: the caller of the tool`。

固定出口（不可由参数改变）：

| 出口 | 路径 |
|---|---|
| 账本 | `<项目根>/build/native-message-probe/budget.json` |
| 账本初始化标记 | `<项目根>/build/native-message-probe/budget.initialized.json` |
| run root | `<项目根>/build/native-message-probe/<run id>` |
| 会话目录 | `<项目根>/build/native-message-probe/<run id>/workspace` |
| journal | `<项目根>/build/native-message-probe/<run id>/journal/<message key>.json` |
| 证据 | `<项目根>/build/native-message-probe/<run id>/evidence.json` |

所有写入前都做 realpath / junction 检查，越界即拒绝（退出码 3，零写入）。检查**从批准的项目根出发逐级进行**（项目 → `build` → 区域 → run/journal/账本/证据）：根以下的任何一级是链接或 junction 即拒绝；目标不存在时按最近存在的祖先求真实路径再比较；Windows 上跨卷时 `relative` 返回的**绝对路径**一律拒绝（不算「在里面」）。

### 2.3 恢复说明（结果未知时）

- **超时 = 未知**：send/prompt 超时 → 工具把该次记为 `unknown` 并**立即停止**，**不换键重试**、**不另起一套环境再试**；该键留在账本与 journal 里，且**不重发**。
- **同一 run-id 不能重来**：账本是持久的；已用过的 run-id 再执行会被拒绝（退出码 3），换 run-id **也不能把预算重置**：新 run-id 在**同一审批阶段**的账本里会**再花一份**额度，额度用尽即拒绝。
- **提交失败 / 进程被杀**：账本在**第一个请求之前**就已落盘（临时文件 + rename 原子写），因此崩溃**不会**留下「没花过额度」的运行；被杀的运行**仍然占用**额度，同阶段下一次执行退出码 3。
- **残留锁**：进程被杀时锁文件可能残留，之后该阶段的运行会以「账本被锁」失败关闭（退出码 3）。这是**刻意的失败关闭**，不是自动恢复；需要人工确认后再清理该锁。
- **账本丢失 / 损坏**：初始化标记在而账本丢失，或账本不是合法 JSON / 版本不符 ⇒ 失败关闭，退出码 3。
- **清理不确定**：只停止自己启动且能确认归属的进程；退出未确认或 realpath 不符时**保留目录并如实报告**，不得伪报已清理。

## 3. 完整运行候选（待审，非运行授权）

| 项 | 候选值 | 依据 / 状态 |
|---|---|---|
| 实例可执行文件 | `opencode`，版本 **2.3.0**（清单 `instance.executable` / `instance.version`） | 本机只读 `opencode --version` → `opencode v2.3.0`；与仓库内固定客户端 2.3.0 一致 |
| run root | `build/native-message-probe/<run id>`（清单 `instance.run_root`，**相对项目根**） | 固定路径；越界 / junction 逃逸在写入前被拒 |
| **批准的项目根** | 清单 `approval.target.project_root` = **该次批准的绝对真实项目根**（槽位 `<absolute project root>`） | execute 时必须与 `--project-root` 的**真实路径**一致；不一致 ⇒ 退出码 3、零请求零写入，且发生在预算预留之前；因此同一批准/run/stage 换根拿不到第二份预算 |
| 隔离数据根 | 清单 `instance.data_home`（相对项目根，位于 run root 之内） | 与已执行过的 native lab 同一组隔离参数（`XDG_DATA_HOME`/`XDG_CONFIG_HOME`/`XDG_STATE_HOME`/`XDG_CACHE_HOME`） |
| 隔离配置目录 | 清单 `instance.config_dir`（`OPENCODE_CONFIG_DIR`） | 同上；空目录 + 显式 deny 规则，不继承用户全局配置 |
| 数据库 | 由调用方按同一组隔离参数指向 run root 内的 `native/work-loop.db`（`OPENCODE_DB`） | 独立于用户日常数据域 |
| 端口 | 清单 `instance.port`（`0` = 由运行时选空闲端口），绑定 `127.0.0.1` | 工具**只接受回环地址**，其它地址一律拒绝 |
| 子进程环境 | 仅 allowlist 系统项（复用 `scripts/lib/lab-support.mjs` 的 `buildChildEnv`），显式移除 `OPENCODE_API_KEY`/`OPENCODE_SERVER_PASSWORD`/`OPENCODE_CONFIG*`/`OPENCODE_SESSION_ID` 等 | 该模块已在本仓被 native lab 使用；**本包未修改它** |
| Session | **1 个**专用合成 Session，id `ses_maefprobe00000001`（清单 `session.session_id`），目录 `build/native-message-probe/<run id>/workspace`（清单 `session.directory`，**相对项目根**） | 合成目录，不指向真实工程 |
| provider / model | **槽位**：`<provider>` / `<model>`，真实运行前由负责人点名 | 工具不猜测可用性；未填 → 拒绝执行（`unresolved_slot`） |
| 权限 | `session.create` 带 `permissions: [{action:"*", resource:"*", effect:"deny"}]`；**回读** `SessionInfo.permissions` 确认存的就是这份 | 清单只接受**完整的**默认拒绝策略（少一条、多一条、换成 allow 一律拒绝）；客户端包只证明 `PermissionRuleset` 的**形状**；**匹配语义仍未知**，见 §4 |
| 顶层 prompt | **最多 2 条**，严格串行（第 1 条结束并读回后才发第 2 条） | 用于验证同 Session 连续输入与输出边界；键必须 `msg_` 前缀且互不重复 |
| 墙钟 | 最多 **10 分钟**（`budget.wall_clock_ms`）；单次请求上限 `--timeout-ms`（默认 10 s，且不超过剩余墙钟） | 超时 = 未知 → 停止；整次执行共享**一个绝对截止** |
| 用量 | `SessionInfo.cost`/`tokens` **只观测**，不承诺硬封顶 | 真实用量/费用上限由人另定；顶层消息数 ≠ 内部模型调用数 |
| 消息内容 | 仅合成短回显标记（`MAEF_PROBE_ECHO_1/2`）+「不要读文件/执行命令/调用工具」 | 标记是**归属线索**，不是认证或完成证明 |
| 网络 | 仅回环；只读官方源码/文档的 HTTPS；审计只读 registry | 本包实际网络使用：**0** |
| 停止与清理 | 调用方停止自己启动的实例并确认退出；删除前核对 realpath；不确定则保留并报告 | 与 native lab 的 `verifyLabRootOnDisk`/`mayRemoveLabRoot` 同一纪律 |

### 3.1 工具的硬门禁（代码里，不是文字）

- 默认 dry-run：不启动、不联网、不写文件。
- `--mode execute` 需要：清单 `approval.status = "approved"`，且 `approved_by`/`scope`/`approved_at`/`expires_at`/`stage_id`/`limits`/`target`/`digest` 齐全；`--approved-by` 与清单一致；provider/model 无槽位；`network.base_url` 与 `approval.target.base_url` 一致且是回环；`approval.stage_id` 与 `stage_id` 一致。缺一项 → **退出码 3**，零请求、零写入。
- 账本路径**固定**（`build/native-message-probe/budget.json`），CLI 不接受任何能移动它的参数；有效上限取**代码硬上限（1 session / 2 prompt / 600000 ms）、批准上限、账本自称上限、清单阶段上限**的最小值——账本自称 99 只会把上限**压低**。
- 预算在**第一个请求之前**预留；账本是探针**自己的**文件，**不读不改** native lab 的 9/4 账本。
- 消息键在**发送之前**写进 journal（`<run root>/journal/<key>.json`）。
- 清单拒绝未知字段；权限策略只接受**完整的**默认拒绝策略；消息键必须 `msg_` 前缀；预算超过硬上限即拒绝。
- 任何 3xx 重定向**不转发**（请求用 `redirect: "manual"`）；非批准 origin 一律拒绝。
- **项目根被批准绑定**：`--project-root` 的真实路径必须等于 `approval.target.project_root` 的真实路径；账本带自己的 `projectRoot`，与运行的根不符 ⇒ 失败关闭。
- **输出的合法性按固定 2.3.0 协议核对**：每条输出检查 error（finish 不能覆盖 error）、完成依据（finish 理由或 `time.completed`）、时间（`created` 必填、`completed ≥ created`、顺序不后退）、归属（**只有运行时确实带 sessionID 时才核对冲突**；2.3.0 的 `SessionMessageAssistant` 不带该字段，缺字段记为「未核对」，不编造字段）；当前 K 之后出现的**计划内下一条键**同样算「提前出现」，不豁免。
- **成功返回前再核对绝对截止**：`fetch` 与读取正文之后各核对一次；迟到或越界的 200 **不算有效观察**；最后一次用量读取失败/迟到 ⇒ 结果 `unknown`、`usage=null`、退出码 ≠0。

## 4. 探针要验证什么（§5 合同，逐条对应实现）

| # | 要验证的 | 工具怎么验 | 结论级别（目标） |
|---|---|---|---|
| 1 | K 是否原样受理、可否按 ID 精确回读、正文/Session 是否一致 | `GET /api/session/{id}/message/{K}`，比对正文与 sessionID；回包 ACK 的 id 与 K 比对 | 直接字段 |
| 2 | 多页是否真的出现、cursor 是否被正确消费、合并后无重复/缺失/错序、K1/K2 边界不串 | `limit=2` 逐页消费 `cursor.next`，记录每页条数、重复、缺口；每条消息按自身 id 归到 K 之前/之后 | 直接字段 |
| 3 | assistant 的工具/文本形状、error/finish/完成时间、会话状态与事件 | 记录每条 assistant 的 `id/type/finish/error/hasContent/time.created`；会话的 `time.busy/idle/updated` | 直接字段（形状）+ 未知（事件流） |
| 4 | Session 是否专用、静止观测前后是否变化 | 观察前后各读一次 `SessionInfo`：两侧都**非 busy**（`time.busy` 缺失即非 busy；两者都有时 `idle < busy` 才算 busy）且 `time.updated` 未变 → 边界稳定（`stable=true`）；**版本缺失时 `stable=null`，不当作「未变」的证明**；**有限保证**，不宣称永远静止 | 组合观测 |
| 5 | 结论分级 | 证据文件里每条结论带 `level`：`direct_field` / `composed_observation` / `unknown`；**任何失败路径上也会生成结论**，失败运行同样说清「没有证明什么」 | — |

**「存下」≠「生效」**：回读确认了 `SessionInfo.permissions` 里存的就是那份 deny 规则，这**只**证明规则被存下，**不**证明运行时因此拒绝了工具调用；这一区分写在证据结论里。

**ACK 丢失的「未运行」路径标 NOT_RUN**：工具不重试、不换键；若 send 超时即 unknown 并停止，**不得**据此推断自动安全重放。

**没有工具权限 ≠ 测过工具回合**：本候选的两条消息都要求纯回显，**工具回合场景保持 NOT_RUN**（需要另一个有工具的批准范围）。

## 5. 仍需负责人决定的具体值

1. **provider 与 model 的具体值**（本工具拒绝猜测；名称 + 费用影响由人判断）。
2. **真实运行的使用量/费用上限**（工具只观测 `cost`/`tokens`）。
3. **清理策略**：run root 删除还是保留（工具两个都支持，由调用方决定并报告）。
4. **是否批准一次真实运行**，以及批准的 scope 与有效期（写进清单 `approval`：`approved_by`、`scope`、`approved_at`、`expires_at`、`stage_id`、`limits`、`target`、`digest`）。
5. **规则集匹配语义如何处置**：若真实运行不能证明 deny 规则确实阻止了默认授权的工具，需要决定是「限定到无工具代理的会话」还是「接受该残余风险并写明范围」。**本工具不会替这个决定下结论。**
6. **原生 2.3.0 没有派发级事件**：本地开发的归属只能由「组合判据」承担；是否接受这一口径由人决定，探针会给出前提是否成立的**证据**，而不是结论。**本轮不预判结论级别**（见 §0）。

## 6. 停止点

工具已就绪且默认不执行。**不启动实例、不创建 Session、不发送提示、不调用模型、不盘点会话、不注册 Desktop。**
下一步需要负责人对 §3 的候选与 §5 的每个值给出明确决定后，才谈真实执行。

本轮的 8 个根因修复与交付见 `docs/reviews/MAEF-native-probe-tool-fix-result.md`；实施前固定的回归场景见 `docs/reviews/MAEF-native-probe-tool-fix-scenarios.md`。**替身测试证明的是工具的行为，不是原生运行时通过。**
