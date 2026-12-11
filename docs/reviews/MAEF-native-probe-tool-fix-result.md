# 原生探针工具修复：交付报告（T1 / T2 / T3 / T4 / U2 / U3 / U4 / U5）

日期：2026-11-17。F:/projects/MAEF，分支 `b1-dev`，HEAD `ea65e438f4471e2ed972761e00bb12cb83e0542c` 加未提交工作区。

- 修复合同：`docs/tasks/MAEF-native-probe-tool-fix.md`（第 0 节「统一验收附录」是本轮唯一的 8 行清单；后文 A–E 是详细要求，冲突时以附录为准）。
- 评审入口：`docs/reviews/MAEF-native-probe-preparation-rereview.md`（本轮不新增问题 ID，`U1` 是 `T1` 的别名，不重复计数）。
- 实施前固定的回归场景：`docs/reviews/MAEF-native-probe-tool-fix-scenarios.md`（8 组共 51 个场景，先写场景后写实现）。
- 受控记录：`.sop/tasks.json`（任务 `B1-S1-D`）、`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/state.json`、`docs/PROJECT_STATUS.md`。

## 0. 本轮做了什么、没做什么

**做了**：重写/新增探针工具的 10 个模块与 CLI，使 8 个既有根因在**替身层**上有确定的行为；把 51 个回归场景写成 69 项可执行测试（`tests/native-message-probe/probe-tool.test.ts`，本地合成 HTTP 服务 + 真实文件出口）。

**没做（本轮一律 NOT_RUN）**：启动原生实例 **0**、创建原生 Session **0**、真实提示 **0**、模型/Provider 请求 **0**、用户会话盘点 **0**、读取真实凭据 **0**、注册 Desktop **0**、扩展 `SessionAdapter` 或原生 `WorkLoopPort` **0**、git commit/push **0**、发布/部署/生产访问 **0**。

**证据的性质**：本报告的每一条「通过」都由两类证据支撑——(a) 本地合成 HTTP 替身（逐端点返回固定 2.3.0 的原始 wire 形状，并对错误请求体严格拒绝）；(b) 工具真正写出的持久出口（journal 文件、`evidence.json`、`budget.json` 账本、stdout/stderr）。**替身测试证明的是工具的行为，不是原生运行时通过。**

## 1. 逐 ID 结论（复用原 ID）

| ID | 结论 | 主要代码位置 | 行为证据（真实退出码） |
|---|---|---|---|
| **T1** | 通过 | `protocol.mjs:50,55,141,254,261`；`manifest.mjs:354`；`run.mjs:331-351` | T1-1/2/3/4/5 → **exit 1**，替身 prompt 请求计数 **0**；T1-6 → **exit 2**，零请求；T1-7 → **exit 1**，替身记录到创建体被拒的原因 |
| **T2** | 通过 | `budget.mjs:24,53,140,192,229,297,343,372`；`run.mjs:634,673`；`manifest.mjs:35,97` | T2-1 → **exit 3**；T2-2 → **exit 3**（账本自称 99 不得抬高上限）；T2-3 → **exit 3**；T2-4 → 首次 **exit 0**、换 run-id 再跑 **exit 3**；T2-5 → **exit 0**（账本 + 初始化标记都生成）；T2-6 → **exit 3**（账本丢失）；T2-7 → **exit 3**（账本损坏）；T2-8 两个进程合计预留不超上限、至多一个成功；T2-9 首个请求发生时账本已有 3 条预留；T2-10 写失败抛 `write_failed`；T2-11 被杀的运行**仍占用**预算，同阶段下一次 **exit 3** || **T3** | 通过 | `manifest.mjs:97,184,439,567,589`；`run.mjs:144-164,213`；`http.mjs:62`；`paths.mjs:81,123`；CLI `native-message-probe.mjs:53,79,162,183,215` | T3-1 → **exit 3**，零请求零写入；T3-2 → **exit 3**；T3-3 → **exit 2**（摘要不符）；T3-4 过期/日期非法 → **exit 3** ×2；T3-5（`--base-url`/`--run-root`/`--evidence`）→ **exit 3** ×3；T3-6 junction 越界 → **exit 3**，零写入 |
| **T4** | 通过 | `http.mjs:37,62,113`；`manifest.mjs:119,421,439` | T4-1（307）→ **exit 1**，转发计数 **0**；T4-2（308）→ **exit 1**，转发计数 **0**；T4-3（301/302/303）→ **exit 1** ×3，转发计数 **0**；T4-4（userinfo）→ **exit 2**，stdout/stderr 均不含该串，零请求；T4-5（非 http scheme → **exit 2**；带 path → **exit 3**；带 query → **exit 3**）零请求；T4-6（非批准 origin）→ **exit 3**，零请求，未访问外部主机 |
| **U2** | 通过 | `observe.mjs:38,171,222`；`protocol.mjs:231,248`；`run.mjs:418-475,478-495,498-545,553-585` | U2-1/2/3（ACK 不符、输入正文不符、输入属于别的会话）→ **exit 1**，prompt 计数 **1**；U2-4（finish=length）→ **exit 1**；U2-5（只有工具回合）→ **exit 1**，有界等待到截止，prompt 计数 **1**；U2-6 正常路径 → **exit 0**，替身请求顺序为 `session → message → session`，边界 `stable=true`；U2-7（版本变化）→ **exit 1**，`stable=false`；U2-8（版本缺失）→ **exit 1**，`stable=null`；U2-9（外来输入）→ **exit 1**，`foreign_input=true` |
| **U3** | 通过 | `protocol.mjs:100,141,159,174`；`client.mjs:27,41,55,68,82,97` | U3-1 → **exit 0**，创建体恰为 `{id,title,location.directory,model:{providerID,id},permissions}`，无 `modelID`；U3-2（裸包）→ **exit 1**，prompt 计数 **0**；U3-3（回读裸包）→ **exit 1**，prompt 计数 **0**；U3-4（消息裸包）→ **exit 1**；U3-5（prompt 裸包）→ **exit 1**；U3-6 → **exit 0**，`limit=2`、`order=asc`、第二页带 `cursor`；错误体（404 `_tag`）不解包 → **exit 1**，prompt 计数 **0** |
| **U4** | 通过 | `run.mjs:362-606,712-800`；`redact.mjs:40,65,96`；`observe.mjs:38` | U4-1 → **exit 0**，证据 `prompts.length=2`；U4-2 → **exit 0**，每条含 ack/input/outputs/finish/boundary/failures；U4-3 → **exit 1**，第二条 `not_run` 且带原因，prompt 计数 **1**；U4-4（第二页失败）→ **exit 1**，`_outputs` 结论 `unknown`；U4-5（截断）→ **exit 1**，`truncated=true`；U4-6（游标自环）→ **exit 1**，`cursor_loop=true`；U4-7（缺输入）→ **exit 1**，`_input` 结论 `unknown`；U4-8（空输出）→ **exit 1**，`_finish` 结论 `unknown`；U4-9 → **exit 0**，journal 的 `messageKey`/`text` 未被状态更新覆盖，`status` 由 `prepared` 变 `completed`；U4-10 → **exit 0**，证据保留 `ses_…`、`msg_…`、数字 `tokens`/`cost`；U4-11 → **exit 0**，合成秘密在 journal、证据、stdout 三处都不可见，journal 与证据中以 `[redacted]` 出现 |
| **U5** | 通过 | `run.mjs:209-210`；`http.mjs:113`；`budget.mjs:192,229` | U5-1 → **exit 1**，运行在截止 + 余量内结束；U5-2 → **exit 1**，截止后替身请求计数不再增长；U5-3（发送中超时）→ **exit 1**，prompt 计数 **1** 且用的是原键，状态 `unknown`；U5-4（迟到结果）→ **exit 1**，无迟到结果带来的成功结论；U5-5（同一阶段再执行）→ 首次 **exit 0**、再次 **exit 3** 且零请求 |

**8 个 ID 全部通过**（在本轮固定的完成标准下、由替身与文件出口证明）。没有任何一条以「降低标准」的方式通过；每条都保留了自己的限制，见第 4 节。

## 2. 每个 ID 的实现要点与限制

### T1 — 前置回读与有依据的完整拒绝策略

- 清单里的权限策略**必须**是完整的默认拒绝策略 `[{action:"*",resource:"*",effect:"deny"}]`，否则清单无效（`manifest.mjs:354`，T1-6 → exit 2）。策略的**来源被写进代码**：`protocol.mjs:55` 记录官方 `packages/core/src/permission.ts` 的 commit `a6b15d33daf6ab7d35569f6d711fdb630b9f04e7` 与行号（第 20 行 `missingAgentPermissions`、第 94 行 `evaluate`、第 106 行 `merge`、第 169–173 行 `configured`、第 176 行 `denied`、第 184–187 行 `evaluateInput`），并写明「会话规则排在最后 ⇒ 会话 deny 覆盖 agent 规则」。
- 创建后**回读**会话，逐一核对 id、顶层（无 `parentID`）、规范绝对目录、模型 `{providerID,id}` 与存下的规则集（`run.mjs:331-345`）。任一不符 ⇒ **零 prompt**，证据写明拒绝原因，exit 1。
- **限制**：`permissions_ok=true` 只证明**规则被存下**，不证明运行时因此拒绝了工具调用；这一区分写在证据结论里（`run.mjs:733-750`），本轮也**没有**新增任何真实权限探测。

### T2 — 唯一账本、原子预留与最小上限

- 账本路径**固定**为 `<项目根>/build/native-message-probe/budget.json`，CLI 不接受任何能移动它的参数（`--ledger` 被拒 → exit 3）。
- 账本按**审批阶段**计数（`budget.mjs:140`）。有效上限取**代码硬上限、批准上限、账本自称上限、清单阶段上限**的最小值（`budget.mjs:192`）；账本自称 99 只会把上限**压低**，不会抬高。预留按**有效上限**判定（`budget.mjs:229`）。
- 预留**先于第一个请求**、在排他锁内、以「临时文件 + rename」原子写入（`budget.mjs:297,343`；T2-9 在替身收到首个 prompt 时读到的账本已有 3 条预留）。
- 首次初始化写 `budget.initialized.json` 标记；标记在而账本丢失 ⇒ 失败关闭（`budget.mjs:372`，exit 3）；账本损坏（非法 JSON / 版本不符）⇒ 失败关闭（exit 3）。
- 同一阶段换 run-id **不重置**预算；被杀的进程**仍然占用**额度（T2-11：杀掉运行后账本仍有 1 session + 2 prompt 预留，同阶段下一次 exit 3）。
- **限制**：进程被杀时锁文件可能残留，之后该阶段的运行会以「账本被锁」失败关闭（exit 3），需要人工确认后清理；这是刻意的失败关闭，不是自动恢复。

### T3 — 冻结 effective 参数、真实审批与路径边界

- 审批绑定一份**冻结的清单**：`approval.digest` = 对清单（排除 `approval.status` 与 `approval.digest` 本身）的规范化 JSON 的 SHA-256（`manifest.mjs:75,97`）。清单在冻结后被改动 ⇒ 摘要不符 ⇒ 清单无效（exit 2）。
- 审批必须带**人名、scope、时间、有效期、阶段、limits、目标地址**，且 `--approved-by` 必须与清单的 `approved_by` **完全一致**（`manifest.mjs:567,589`；`run.mjs:144`）。省略或冒用 ⇒ exit 3，零请求零写入。
- 目标地址、账本、run root、证据**都不可由命令行改变**：`--base-url/--ledger/--run-root/--evidence` 一律被拒（CLI 第 53、79、162 行）；execute 模式 exit 3，dry-run 模式 exit 2。
- 路径越界与 junction 逃逸在**请求与写入之前**被拒（`paths.mjs:81`；T3-6 → exit 3）。
- **计划不谎称生命周期**：`plan.mjs` 把「启动/停止实例」明确标为**调用方**的责任（步骤 `external-lifecycle` 与 `external-stop` 带 `owner: the caller of the tool`），工具自身从不启停进程。

### T4 — 目标 URL 与重定向

- 只接受**回环**地址；拒绝 userinfo、路径、query、fragment、非 http(s) scheme 与非批准 origin（`http.mjs:37,62`；`manifest.mjs:119,439`）。
- 任何 3xx（301/302/303/307/308）都**不转发**：请求用 `redirect: "manual"`（`http.mjs:113`），替身侧的转发计数为 **0**。

### U2 — 串行提示与真实观测算法

- 第二条消息**只在第一条被确认完整之后**才发：ACK 的 id/session/type 相符、输入按消息键精确回读且正文逐字相符、输出完整有序无重复无缺口无外来输入、最后一条 assistant 的 `finish` 为 `stop`、尾部两侧会话都非 busy 且边界版本未变（`run.mjs:418-585`）。
- busy 判定固定：`time.busy` 缺失 ⇒ 非 busy；有 busy 无 idle ⇒ busy；两者都有 ⇒ `idle < busy` 为 busy（`protocol.mjs:231`）。边界版本 = `time.updated`（`protocol.mjs:248`）。
- **缺版本不等于未变**：两次观察的版本缺失时 `stable = null`（不是 `true`），该条结论记 `unknown`（U2-8）。
- 任何失败、未知、错误终态、外来输入或版本变化 ⇒ 第二条记 `not_run` 且带原因，prompt 请求计数保持 **1**。

### U3 — 固定 2.3.0 的逐端点协议形状

- 逐端点固定请求与原始回包形状（`protocol.mjs:100`）：`session.create` / `session.get` / `session.prompt` / `message.get` 为 `{data:{…}}`，`message.list` 为 `{data:[…],cursor:{…}}`，**错误体不解包**（404 的 `{_tag:"SessionNotFoundError"}` 原样进入证据）。
- 形状不符 ⇒ **协议失败**，绝不强行转换（`protocol.mjs:174`；U3-2/3/4/5 → exit 1）。
- 创建体用 `model:{providerID,id}`（`ModelRef`），目录是规范绝对路径；替身对错误创建体（`modelID`、缺 `providerID`、相对目录、多余字段）严格 400（T1-7）。
- 出处可查：仓库内固定的 `@opencode/client` 2.3.0（`contract-qdgaygb4.js` 第 249/273/330/479/1032 行，`types.d.ts` 第 589/3221 行），以及本项目的合成原生 wire 证据 `.sop/evidence/b1-session-binding/2026-11-16T08-39-33-849Z-37fcd1.json`（`POST /api/session` → `{data:{…}}`，`GET /api/session` → `{data:[…],cursor:{…}}`，`GET /api/session/{id}` 404 → 未包装错误体）。

### U4 — 证据与结论

- 每条 prompt 一条记录：ack / input / outputs / finish / boundary / failures / unknown；未发送的记 `not_run` 并带原因（`run.mjs:362,608`）。
- 后页失败、截断、游标自环、缺输入、正文不符、空输出或错误终态都**不产生成功结论**，且退出码非 0；结论 id 为 `prompt_<key>_acknowledged|_input|_outputs|_finish|_session_quiet`，失败时一律 `unknown`（`run.mjs:712-800`）。
- **结论在任何失败路径上也会生成**（`run.mjs:119` 的 `finalize`），失败运行同样说清「没有证明什么」。
- journal 的状态更新**不覆盖**已写入的键与正文（`run.mjs:88`，U4-9）。
- 脱敏保留非秘密的 `ses_…`/`msg_…` 与数字 `tokens`/`cost`，隐藏凭据形状的值与用户主目录（`redact.mjs:40,65`）；合成秘密经 ACK 回包**真正进入** journal 与证据，再断言三处出口都不可见（U4-11）。

### U5 — 全流程绝对截止

- 整次执行共享**一个绝对截止**（`run.mjs:209`）；每次请求的超时取 `min(剩余时间, 请求上限)`（`run.mjs:210`、`http.mjs:113`）。
- 截止之后不再发请求；发送中超时保留 `unknown` 与**原键**，不换键重发（U5-3：prompt 计数 1，键仍是 `msg_maef_probe_test_01`）；迟到结果不推进状态（U5-4）。
- 同一阶段重新执行**不重置**预算（U5-5：第二次 exit 3、零请求）。

## 3. 门禁与真实退出码

| 门禁 | 命令 | 退出码 | 结果 |
|---|---|---|---|
| 根仓测试 | `npx vitest run` | **0** | **420 项 / 31 文件通过**（修复前 369 项 / 31 文件，**+51**；探针替身测试由 18 项增至 69 项） |
| 类型 | `npx tsc -b tsconfig.build.json --force` | **0** | 无错误 |
| 规范 | `npx eslint packages tests --max-warnings 0` | **0** | 无告警 |
| 规范（新脚本） | `npx eslint scripts/native-message-probe.mjs "scripts/lib/native-message-probe/**/*.mjs" --max-warnings 0` | **0** | 无告警 |
| 安全 | `node scripts/security-gate.mjs` | **0** | 无明显秘密命中；依赖审计通过 |
| 套件校验 | `python scripts/validate-kit.py` | **0** | 11 schema / 11 正例 / 80 负例；依赖无环 |
| 插件 | `npm --prefix plugins/maef-desktop-panel run typecheck` / `build` / `test` | **0** / **0** / **0** | 插件测试 **52 项 / 5 文件通过** |
| 探针 dry-run | `node scripts/native-message-probe.mjs --manifest scripts/lib/native-message-probe/example-manifest.json` | **0** | 只打印计划；零进程、零套接字、零凭据、零写文件 |
| 探针摘要 | `node scripts/native-message-probe.mjs --print-digest --manifest …/example-manifest.json` | **0** | 输出 `eed8a673dd26b096eaaac943bfc2f838b4a1c998ec467bd5f30afb4f18bc4b47`（示例清单的摘要；**不批准任何事**） |
| 固定 SOP | `python .sop/runtime/sop.py sync/audit/check/guard --stage L2`、`verify` | **0** ×5 | L2 同步、审计、检查、门禁与全量 verify 均通过 |

探针套件的 69 项测试在最近 4 次连续运行中全部通过（T2-11 的崩溃场景修好了一个「退出事件先于监听器挂上」的竞态）。

## 4. 仍然未知 / NOT_RUN（不得当作已证明）

1. **原生运行时的一切观测仍是 NOT_RUN**：消息键的原样受理与精确回读、`cursor` 的真实形状与语义、assistant 的 `finish`/工具形状、会话 `time.busy/idle` 的推进、**权限规则的匹配语义**（客户端包只给出 `action: string`；服务端在本机是编译二进制）。
2. **原生没有派发级事件**：输出归属只能由「直接字段 + 组合观测」承担；本包**不预判**结论级别（见第 5 节口径更正）。
3. **组合判据的前提尚未由真实运行验证**：专用且独占的 Session、一次一个在途输入、精确回读、完整有序输出、无外来输入、明确终态、两侧静止且版本未变。
4. **工具回合的权限效果未测**：本轮候选的两条消息都是纯回显；`deny` 规则是否真的阻止了默认授权的工具，只能由运行时实测证明。
5. **控制层拒绝 ≠ 操作系统级工具隔离**；**「规则被存下」≠「规则已生效」**。
6. **ACK 丢失的未运行路径不重试不换键**，不得据此推断自动安全重放。
7. **并发写者 / 进程重启 / 真实崩溃后的人工恢复**：本轮只测到「被杀后额度仍被占用、下一次被拒」；残留锁文件的人工清理流程没有自动化。
8. 探针账本是**自己的**持久文件，位于 gitignored 的 `build/` 下；本轮仓库内 `build/native-message-probe/` **不存在**（测试全部使用临时项目根）。native lab 及其 9/4 账本本轮**未被读写**。

## 5. 对上一份准备包交付报告的口径更正

`docs/reviews/MAEF-native-probe-preparation-result.md` 里的以下表述在本轮收紧：

- 原写法「**不预先宣布必须降级**」暗示最终必然落到某个较低级别。新写法是**不预判结论级别**：每条结论按 `direct_field` / `composed_observation` / `unknown` 三级如实记录，**最终级别由真实运行的证据决定**，不由文档预先决定。
- 上一份报告说工具「准备到可审状态」时，命令示例仍带 `--base-url/--ledger/--run-root/--evidence`；这些参数**在本轮已被拒绝**（它们正是 T3/T4 的漂移入口）。`docs/tasks/MAEF-native-message-probe-draft.md` §2.2 已按现行 CLI 重写。
- 上一份报告未说明清单版本变化；本轮清单 schema 为 **0.2.0**（新增 `stage_id`、审批的 `expires_at`/`stage_id`/`limits`/`target`/`digest`），`scripts/lib/native-message-probe/example-manifest.json` 已按 0.2.0 重写并附摘要。

## 6. 本轮相对上一包的文件差异（仅本包范围）

新增：`scripts/lib/native-message-probe/protocol.mjs`、`paths.mjs`、`observe.mjs`；重写：`manifest.mjs`（0.1.0→0.2.0）、`budget.mjs`（账本 v1→v2）、`http.mjs`、`client.mjs`、`redact.mjs`、`run.mjs`、`plan.mjs`、`scripts/native-message-probe.mjs`、`example-manifest.json`；测试重写：`tests/native-message-probe/probe-tool.test.ts`（18 → 69 项）；文档：`docs/reviews/MAEF-native-probe-tool-fix-scenarios.md`（新增）、本报告（新增）、`docs/tasks/MAEF-native-message-probe-draft.md`（更新）、`docs/reviews/MAEF-native-probe-preparation-result.md`（口径更正）。

未触碰：OpenCode 本体、固定 SOP 引擎（`.sop/runtime/`）、native lab 目录与其他仓库；未新增第三方依赖。

## 7. 停止点

修复包完成，交付停在这里，等待负责人复审。**下一步若要真实执行一次原生探针，需要负责人单独给出批准**（填齐 `docs/tasks/MAEF-native-message-probe-draft.md` §3 的实例/provider/model/审批与用量上限），并自行决定 §5 的每个待定项。本轮不提交、不发布、不部署。

---

# 追加（2026-11-17）：五项残留的收口报告（T2 / T3 / U2 / U4 / U5）

本节**只报告本轮五项残留的逐 ID 通过/未通过**。上面的第 1–7 节是上一包（8 个根因）的交付记录，**原文保留、不改写**；已关闭的 T1 / T4 / U3 本轮只做正常回归，不重修、不重复列问题。

- 范围依据：`docs/tasks/MAEF-native-probe-tool-fix.md` §「当前执行范围：只收口五项残留」。
- 复审依据：`docs/reviews/MAEF-native-probe-tool-fix-review.md`（唯一开放的 5 个根因；T2 与 T3 共用同一项「绑定批准的实际根」的措施，不重复造预算系统）。
- **反例先行**：16 个复审反例先写进**原 ID** 的场景表（`docs/reviews/MAEF-native-probe-tool-fix-scenarios.md`：T2-12、T3-7…T3-10、U2-10…U2-16、U4-12、U5-6…U5-8），再集中修复；没有新增 ID，也没有新增产品需求。
- 场景总数：实施前固定 51 + 复审反例 16 = **67 个场景**；可执行测试 `tests/native-message-probe/probe-tool.test.ts` **85 项**（上一包 69 项，**+16**）。
- 根仓测试：**436 项 / 31 个文件**通过（上一包 420 项 / 31 文件，**+16**）。
- 本轮**新增原生 Session 0、原生运行时实例 0、模型/Provider 请求 0、用户会话盘点 0、真实提示 0、真实凭据读取 0、Desktop 注册 0**；未提交、未 push、未发布、未部署、未访问生产；**native lab 及其 9/4 账本本轮未被读写**。

## 8.1 逐 ID 结论

| ID | 结论 | 主要代码位置 | 行为证据（真实退出码） |
|---|---|---|---|
| **T2** | **通过** | `manifest.mjs:32,536,566,581`；`paths.mjs:165`；`budget.mjs:26,40,75,380,406`；`run.mjs:171,196,249,719,760` | T2-12（同一批准、同一 run、同一 stage 换根 B）→ **exit 3**，替身请求计数 **0**，B 下**没有** `build/native-message-probe/budget.json`；账本 schema 升到 **3** 并带 `projectRoot`，根不符 ⇒ 失败关闭；T2-1…T2-11 全部仍通过（回归） |
| **T3** | **通过** | `manifest.mjs:32,536,566,581,623`；`paths.mjs:67,113,165,236`；`run.mjs:171,178-184` | T3-7（area 自身是 junction）→ **exit 3**，零请求零写入；T3-8（`build` 祖先是 junction）→ **exit 3**，零请求，**目标目录外**无账本；T3-9（跨卷：`relative` 返回绝对路径）→ 路径模块抛 `path_escape`；T3-10（`--project-root` 与批准根不同）→ **exit 3**，零请求、零写入；T3-1…T3-6 全部仍通过（回归） |
| **U2** | **通过** | `observe.mjs:45,101,106,121,144,150,159,321-345`；`run.mjs:385-386,552-553,568-586` | U2-10（`finish=stop` 且带 error）→ **exit 1**，K2 计数 **0**，证据 `reason=output_error`；U2-11 → **exit 1**，`missing_completion`；U2-12 → **exit 1**，`invalid_time` / `out_of_order`；U2-13 → **exit 1**，`session_conflict`；U2-14（K2 提前出现）→ **exit 1**，`early_next_input`（列入计划**不豁免**）；U2-15（其它 synthetic 输入）→ **exit 1**，`foreign_input`；U2-16（回归护栏：两条串行 + 工具回合）→ **exit 0**，两条 `completed` |
| **U4** | **通过** | `observe.mjs:45,66,101,144`；`run.mjs:64,568-586`；`redact.mjs:65` | U4-12（错误输出真正进入 `evidence.json`）→ 该 prompt `status=failed`、结论 `unknown`、总退出码 **≠0**、第二条 `not_run`；证据含 `problems[].code/detail` 与逐条 `finish`/`error`/创建与完成时刻/`content` 结构摘要/页与游标；journal 正文、非秘密 `ses_…`/`msg_…`、数字 `tokens`/`cost` 与秘密脱敏**继续正常**（U4-9…U4-11 回归通过） |
| **U5** | **通过** | `http.mjs:146,159,164`；`run.mjs:640-668` | U5-6（**直接调用实际 `requestJson`**，注入忽略 abort、在 body 解析时把时钟从 0 推到 11，`deadlineAt=10`）→ `ok=false`、`timedOut=true`、`expired=true`，**不是 ok**；U5-7（最后一次 usage 读取迟到）→ `outcome != "completed"`、`usage=null`、退出码 **≠0**，且**两条 prompt 都已 `completed`**（失败点在读用量，不在更早处）；U5-8（回归护栏：超时保留原键 `unknown`、不换键重发、同阶段重执行）→ 首次 **exit 1**、同阶段再执行 **exit 3** 且零请求 |

**五项全部通过**（在本轮固定的完成标准下，由替身与真实文件出口证明）。没有任何一条以「降低标准」的方式通过；每条的限制见第 8.4 节。

## 8.2 T2 / T3 — 绑定批准的实际根（同一项措施，两个 ID 各自验收）

**措施**：批准的冻结清单新增 `approval.target.project_root`（**一个绝对的真实项目根**），并进入摘要。

- `manifest.mjs:536` `parseApprovalTarget` 现在接受 `base_url` 与 `project_root` 两个字段；`project_root` 必须是绝对路径（`manifest.mjs:566` `isAbsolutePath`，同时识别 Windows 盘符与 UNC），否则清单无效。
- `manifest.mjs:32` 清单 schema **0.2.0 → 0.3.0**；`project_root` 是**未填的槽**时算作未解析槽（`manifest.mjs:581` `unresolvedSlots`），`approvalComplete`（`manifest.mjs:598`）与 `approvalCovers`（`manifest.mjs:623`）都要求它已被填入且是绝对路径。
- **执行时核对**：`run.mjs:171` 调 `paths.mjs:165` `assertApprovedProjectRoot`，比较**批准根与 `--project-root` 的 realpath**（Windows 下按盘符与大小写归一）。不一致 ⇒ **exit 3、零请求、零写入**，且**在预算预留之前**发生。
- **账本归属**：账本 schema **2 → 3**（`budget.mjs:26`），账本带 `projectRoot`（`budget.mjs:40`）；缺该字段的旧账本按损坏处理、失败关闭（`budget.mjs:75`）；`budget.mjs:380` `assertLedgerProjectRoot` 在预留前核对账本归属的根与运行的根一致（`run.mjs:719`）。因此**同一批准、同 run、同 stage 换根拿不到第二份预算**。
- **逐级路径核对**：`paths.mjs:113` `assertInsideProject` 从**批准根**出发，逐组件向下检查：任何组件是链接或 junction 即拒绝；目标不存在时按最近存在的祖先求 realpath 再比较；比较用 `paths.mjs:67` `isInside`，该函数**拒绝** Windows 跨卷时 `relative` 返回的绝对路径。`run.mjs:178-184` 对 area、run root、session 目录、journal、ledger、evidence 逐个检查。
- **证据**：证据新增 `project_root`（`run.mjs:249`），是实际核对的 realpath。
- **摘要与示例**：`scripts/lib/native-message-probe/example-manifest.json` 升到 **0.3.0**，新增 `<absolute project root>` 槽位，摘要更新为 `2afac9d7b161d95518437ba4ec93cab12169ce2e3e91a4f860b34a0e7f214289`（旧 `eed8a673…` 已**作废**）；`--print-digest` 打印的也是新摘要。

**证据（真实退出码）**：T2-12 → **exit 3**、替身请求计数 0、B 下无账本；T3-7/T3-8 → **exit 3**、零请求零写入；T3-9 → 直接调用路径模块抛 `path_escape`；T3-10 → **exit 3**、零请求、零写入。

> **关于 junction 的可执行性**：本环境**可以**创建 junction，所以 T3-7 / T3-8 是**实际跑出来的**结果，不是源码断言。测试里保留了 `ctx.skip()` 分支，**只**用于受限环境；若某处跳过，该场景必须报 **BLOCKED**，**不得**记 PASS。

## 8.3 U2 — 输出的合法性判定（按固定 2.3.0 协议）

判定集中在 `observe.mjs:144` `evaluateOutputs`，每条输出先做一条**有界观察**（`observe.mjs:101` `observeOutput`），问题码固定为 `observe.mjs:45` 的七项：`output_error` / `missing_completion` / `invalid_time` / `out_of_order` / `session_conflict` / `early_next_input` / `foreign_input`。

规则（顺序即优先级）：

1. **错误优先**：输出带 `error` ⇒ 失败（`output_error`）。**finish 不能覆盖 error**——`finish=stop` 且带 error 依然失败。
2. **归属**：固定 2.3.0 的 `SessionMessageAssistant`（`plugins/maef-desktop-panel/node_modules/@opencode/client/dist/promise/generated/types.d.ts` 第 3715–3742 行）**没有 sessionID 字段**。因此只在运行时**确实带**该字段且与探针会话不同时才算冲突（`session_conflict`）；**字段缺失时 `session_checked: null`**（"未核对"），**不编造字段**，也不把"没有冲突"当成"已核对通过"。
3. **时间**：`time.created` 必须存在（否则 `invalid_time`）；`time.completed` 不得早于 `time.created`；相邻输出的 `created` 不得后退（否则 `out_of_order`）。
4. **完成依据**：最后一条输出必须带 finish 理由**或** `time.completed`，否则 `missing_completion`。
5. **输入分类**（`observe.mjs:321-345`）：在当前 K 之后出现的其它 `user`/`synthetic` 输入——**先前键** = 历史输入（计数，不算失败）；**后面计划键**（K2 等）= `early_next_input`（**列入计划不构成豁免**）；**其它** = `foreign_input`。

**证据（真实退出码）**：U2-10…U2-15 全部 **exit 1** 且 K2 发送计数 **0**，证据的 `reason` 分别为 `output_error` / `missing_completion` / `invalid_time` / `out_of_order` / `session_conflict` / `early_next_input` / `foreign_input`；U2-16（回归护栏）→ **exit 0**，两条 `status=completed`，第一轮的**工具回合**仍在（工具名 `read` 出现在结构摘要里），既有的等待与边界机制不回归。

## 8.4 U4 — 有界、可复核的输出证据

- 每次输出只保存**判据需要的事实**：id、type、finish、error（名字 + 截断到 240 字符的文本）、`created`、`completed`、`session_checked`、content 的**结构摘要**（`count` / `kinds` / `tools`，**不含正文与工具参数**）、页号与游标（`observe.mjs:66` `summarizeContent`、`observe.mjs:101`）。**不保存完整对话、工具正文或隐藏思考链**。
- 每条 prompt 的记录带上 `problems` 与 `observations`（`run.mjs:568-586`），证据 schema **0.2.0 → 0.3.0**（`run.mjs:64`）。失败路径同样生成结论（`run.mjs:120` `finalize`）。
- 脱敏保持不变：`ses_…`/`msg_…` 与数字 `tokens`/`cost` 保留，凭据形状的值不可见；`redact.mjs:65` 另把**数字统计键下的 null 保留为 null**，以便证据能区分「未知」与「0」。

**证据（真实退出码）**：U4-12 → 该 prompt `status=failed`、结论 `unknown`、总退出码 **≠0**、第二条 `not_run`；证据中可定位 `problems[].code=output_error` 与 detail（含 `ProviderError`），并保留逐条的 finish / error / 时刻 / content 结构 / 页与游标。U4-9…U4-11 仍通过（journal 正文与原键未丢、非秘密 ID 与用量保留、合成秘密在 journal / 证据 / stdout 三处都不可见）。

## 8.5 U5 — 成功返回前再核对截止

- **传输层**（`http.mjs:146,159,164`）：`requestJson` 在 `fetch` 之后**与** `response.text()` 之后各核对一次「计时器已 expired」或「绝对 clock 已越过 deadline」。越界的 200 一律变成 `timedOut/expired`，**不会被当成有效观察**。
- **交付层**（`run.mjs:640-668`）：最后一次 usage 读取失败/迟到 ⇒ `usage = null`、`outcome = "unknown"`、退出码 **≠0**；在宣布完成之前再核对一次 `clock() >= deadlineAt`，越界同样按 unknown 收口。**不追加任何后续副作用**。

**证据（真实退出码）**：U5-6 直接调用实际 `requestJson`（注入的 200 在 body 解析时把时钟从 0 推到 11，`deadlineAt=10`）→ `ok=false`、`timedOut=true`、`expired=true`；U5-7（最后一次 usage 迟到）→ `outcome != "completed"`、`usage=null`、退出码 ≠0，且**两条 prompt 都已 `completed`**（证明失败点在读用量，而不是更早的环节）；U5-8（回归护栏）→ 发送超时保留原键 `msg_maef_probe_test_01` 与 `unknown` 状态、不换键重发，同阶段重执行 **exit 3** 且零请求。

## 8.6 本轮门禁与真实退出码

| 门禁 | 命令 | 退出码 | 结果 |
|---|---|---|---|
| 根仓测试 | `npx vitest run` | **0** | **436 项 / 31 文件通过**（上一包 420 项 / 31 文件，**+16**；探针替身测试由 69 项增至 **85 项**） |
| 探针套件 | `npx vitest run tests/native-message-probe/probe-tool.test.ts` | **0** | **85 项 / 1 文件通过**；其中本轮新增 16 项全部通过 |
| 类型 | `npx tsc -b tsconfig.build.json --force` | **0** | 无错误 |
| 规范 | `npx eslint packages tests --max-warnings 0` | **0** | 无告警 |
| 规范（新脚本） | `npx eslint "scripts/lib/native-message-probe/*.mjs" "scripts/native-message-probe.mjs" --max-warnings 0` | **0** | 无告警 |
| 安全 | `node scripts/security-gate.mjs` | **0** | 无明显秘密命中；依赖审计通过 |
| 套件校验 | `python scripts/validate-kit.py` | **0** | 11 schema / 11 正例 / 80 负例；依赖无环 |
| 插件 | `npm --prefix plugins/maef-desktop-panel run typecheck` / `build` / `test` | **0** / **0** / **0** | 插件测试 **52 项 / 5 文件通过** |
| 探针 dry-run | `node scripts/native-message-probe.mjs --manifest scripts/lib/native-message-probe/example-manifest.json` | **0** | 只打印计划；零进程、零套接字、零凭据、零写文件 |
| 探针摘要 | `node scripts/native-message-probe.mjs --print-digest --manifest …/example-manifest.json` | **0** | 输出 `2afac9d7b161d95518437ba4ec93cab12169ce2e3e91a4f860b34a0e7f214289`（**不批准任何事**） |
| 固定 SOP | `python .sop/runtime/sop.py sync/audit/check/guard --stage L2`、`verify` | **0** ×5 | L2 同步、审计、检查、门禁与全量 verify 均通过 |

## 8.7 仍然未知 / NOT_RUN（不得当作已证明）

1. **原生运行时的一切观测仍是 NOT_RUN**：消息键的原样受理与精确回读、`cursor` 的真实形状与语义、assistant 的 `finish`/工具形状、会话 `time.busy/idle` 的推进、**权限规则的匹配语义**（客户端包只给出 `action: string`；服务端在本机是编译二进制）。
2. **原生没有派发级事件**：输出归属只能由「直接字段 + 组合观测」承担；**不预判**结论级别。
3. **2.3.0 的 `SessionMessageAssistant` 不带 sessionID**：因此本轮的归属判定在原生上**只能**核对到「请求目标 + 专用 Session」这一前提；`session_checked: null` 如实记为"未核对"，**不是**"已核对通过"。原生是否另有归属字段，仍需真实运行才能知道。
4. **工具回合的权限效果未测**：候选的两条消息都是纯回显；`deny` 规则是否真的阻止默认授权的工具，只能由运行时实测证明。
5. **控制层拒绝 ≠ 操作系统级工具隔离**；**「规则被存下」≠「规则已生效」**。
6. **ACK 丢失的未运行路径不重试不换键**，不得据此推断自动安全重放。
7. **并发写者 / 进程重启 / 真实崩溃后的人工恢复**未测；进程被杀后可能残留锁文件，该阶段此后**失败关闭**（exit 3），人工清理流程未自动化。
8. **跨卷场景的覆盖范围**：T3-9 以**路径模块的直接调用**证明「跨卷 `relative` 返回绝对路径 ⇒ 拒绝」，**没有**在真实的多盘符文件系统上跑一次完整的 execute（替身环境只有一个卷）。
9. 探针账本是**自己的**持久文件，位于 gitignored 的 `build/` 下；本轮仓库内 `build/native-message-probe/` **不存在**（测试全部使用临时项目根）。native lab 及其 9/4 账本本轮**未被读写**。

## 8.8 本轮相对上一包的文件差异（仅本包范围）

- 改写：`scripts/lib/native-message-probe/paths.mjs`（根锚定、逐级链接检查、跨卷拒绝）、`manifest.mjs`（0.2.0→0.3.0，`approval.target.project_root`）、`budget.mjs`（账本 v2→v3，带 `projectRoot`）、`http.mjs`（await 后的截止复核）、`observe.mjs`（输出合法性判定、输入分类、有界观测）、`run.mjs`（根绑定、问题与观测入证据、迟到用量的 unknown 收口）、`plan.mjs`（0.3.0、根候选与待决项）、`redact.mjs`（数字统计键下的 null 保留为 null）、`scripts/native-message-probe.mjs`（帮助文本）、`scripts/lib/native-message-probe/example-manifest.json`（0.3.0 + 新摘要）。
- 测试：`tests/native-message-probe/probe-tool.test.ts`（69 → **85** 项；新增替身模式 `outputError` / `missingCompletion` / `invalidTime` / `outOfOrder` / `conflictingSession` / `earlyNextKey` / `syntheticInput` / `lateFinalUsageAfter`+`lateFinalUsageMs` 与 junction 辅助 `tryJunction`）。
- 文档：本报告（本节）、`docs/reviews/MAEF-native-probe-tool-fix-scenarios.md`（16 个复审反例 + 计数）、`docs/tasks/MAEF-native-message-probe-draft.md`（§2.2 与 schema 0.3.0）、`docs/PROJECT_STATUS.md`、受控 SOP 记录（`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/tasks.json`、`.sop/state.json`）。

未触碰：OpenCode 本体、固定 SOP 引擎（`.sop/runtime/`）、native lab 目录与其他仓库；未新增第三方依赖。

## 8.9 停止点

五项残留收口完成，交付停在这里，**等待负责人复审**。真实原生探针运行**仍需负责人单独批准**（填齐 `docs/tasks/MAEF-native-message-probe-draft.md` §3 的实例/provider/model/审批与用量上限），本轮不提交、不发布、不部署、不执行真实原生运行，也**没有**自填任何真实运行批准。
