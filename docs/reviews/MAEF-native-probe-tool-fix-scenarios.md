# 原生探针工具修复：8项根因的回归场景（实施前固定）

日期：2026-11-17。F:/projects/MAEF，b1-dev，HEAD ea65e438f4471e2ed972761e00bb12cb83e0542c 加未提交工作区。

本文件按 `docs/tasks/MAEF-native-probe-tool-fix.md` 第0节“统一验收附录”，为 T1、T2、T3、T4、U2、U3、U4、U5 各写出**具体回归场景**。这些场景在实现之前固定，实现之后逐条给出通过/未通过、代码位置、行为证据与真实退出码。

唯一ID：T1（含旧别名U1，不重复计数）、T2、T3、T4、U2、U3、U4、U5，共8项。

2026-11-17 追加：负责人转交的 `docs/reviews/MAEF-native-probe-tool-fix-review.md` 判定上一包只关闭了 T1、T4、U3，T2、T3、U2、U4、U5 的**原验收**未闭合。本轮**不新增 ID、不新增产品需求**，只把该复审的 **16 个反例按原 ID 追加**进下面的表（标注「本轮复审反例」的行），先写场景、再集中修复；T1 / T4 / U3 只做正常回归。逐 ID 结果见 `docs/reviews/MAEF-native-probe-tool-fix-result.md` 第 8 节。

证据来源只有两类，二者必须分开表述：

- **替身（stub）**：本地 HTTP 替身服务，逐端点返回固定 2.3.0 的原始 wire 形状，并断言请求形状。替身只证明工具的行为，不证明原生运行时。
- **持久出口**：journal 文件、证据文件、账本文件、stdout/stderr，即工具真正写出的东西。合成秘密必须真正经过这些出口后再断言不可见。

本包不启动原生实例、不创建 Session、不发送真实提示、不调用产品模型、不访问用户 API/凭据、不盘点会话、不注册 Desktop。原生侧一律记 NOT_RUN。

退出码约定：`0` 成功，`1` 检查失败，`2` 清单/参数无效，`3` 运行被拒（无请求、无写入）。

---

## T1 前置回读与有效权限策略

固定标准：只在准确 Session / 顶层 / 规范目录 / 实际模型 / 有来源依据的完整默认拒绝策略都验证通过后才发 prompt；缺失、错误、未知一律 zero prompt；替身对错误字段严格拒绝。权限源码先核验（只读），不把“规则存储”当“规则生效”，不引入新的真实权限探测。

| 场景 | 输入/故障 | 期望行为 | 断言出口 |
|---|---|---|---|
| T1-1 | 创建成功但回读 `id` 与清单 `session_id` 不同 | 首个 prompt 之前停止 | 替身 `POST /api/session` 与 `POST .../prompt` 计数；prompt 计数=0；exit=1 |
| T1-2 | 回读带 `parentID`（非顶层会话） | 首个 prompt 之前停止 | prompt 计数=0；exit=1；证据 `session.top_level=false` |
| T1-3 | 回读 `location.directory` 不是清单解析出的规范绝对目录 | 首个 prompt 之前停止 | prompt 计数=0；exit=1；证据 `session.directory_ok=false` |
| T1-4 | 回读 `model` 缺失，或 `model.id`/`model.providerID` 与清单不符 | 首个 prompt 之前停止 | prompt 计数=0；exit=1；证据 `session.model_ok=false` |
| T1-5 | 回读 `permissions` 缺失、只存任意 deny 子集、或混入 allow | 首个 prompt 之前停止 | prompt 计数=0；exit=1；证据 `session.permissions_ok=false` |
| T1-6 | 清单权限策略不是完整默认拒绝策略 `[{action:"*",resource:"*",effect:"deny"}]` | 清单无效 | exit=2；零请求；错误信息含“默认拒绝策略” |
| T1-7 | 替身对错误创建请求体（`modelID`、`model` 缺 `providerID`、相对目录、多余字段）严格 400 | 工具不得被“宽容替身”迁就 | 替身断言创建体形状；被拒时 prompt 计数=0；exit=1 |

权限来源（只读核验，固定 commit `a6b15d33daf6ab7d35569f6d711fdb630b9f04e7`）：
`packages/core/src/permission.ts` 第20行 `missingAgentPermissions = [{action:"*",resource:"*",effect:"deny"}]`；第94行 `evaluate` 用 `Wildcard.match` 取最后一条命中规则；第106行 `merge`；第169–173行 `configured = merge(agent?.permissions ?? missingAgentPermissions, session.permissions ?? [])`；第176行 `denied`；第184–187行 `evaluateInput` 先判 deny。`packages/core/src/util/wildcard.ts` 把 `*` 映射为 `.*`。结论：**会话级规则排在最后、会话 deny 覆盖 agent 规则**，因此本探针要求的最小且完整的拒绝策略就是上表那一条。源码支持、配置回读、本机二进制实测、OS 隔离分开表述；本包只做源码核验与配置回读。

## T2 唯一账本、原子预留与上限

固定标准：代码/批准/账本/阶段取最小上限；批准 1 prompt 而计划 2 条必须拒绝；权威账本不可换路径/run-id 复位；首次初始化/丢失/损坏明确；并发、崩溃、写失败下零超额。

| 场景 | 输入/故障 | 期望行为 | 断言出口 |
|---|---|---|---|
| T2-1 | 批准 `limits.prompts=1`，清单含 2 条 prompt | 拒绝 | exit=3；零请求；错误含“上限” |
| T2-2 | 账本自称 `limits.prompt=99` | 不提高 1Session/2prompt 硬上限 | 预留被拒或按 2 上限执行；账本内不得出现 >2 的 prompt 额度 |
| T2-3 | CLI 传 `--ledger` | 拒绝（未绑定的漂移） | exit=3；零请求；零写入 |
| T2-4 | 同一 `stage_id` 换 `run_id` 重跑 | 预算继续累计，不重置 | 账本同 stage 的 prompt 预留累计 ≥ 首次；第二次 exit=3（额度用尽） |
| T2-5 | 账本不存在（首次） | 明确初始化 | 生成账本 + 初始化标记；exit=0；账本含 stage |
| T2-6 | 初始化标记存在但账本丢失 | 失败关闭，不当空账本 | exit=3；零请求 |
| T2-7 | 账本损坏（非法 JSON / 版本不符） | 失败关闭 | exit=3；零请求；错误含“损坏/corrupt” |
| T2-8 | 两个进程并发同一 stage 抢同一额度 | 合计预留不超上限 | 两者合计 prompt 预留 ≤ 有效上限；至多一个成功 |

预留语义：排他锁 + 事务写入（临时文件 + rename）+ **预留先于第一个请求**；预留提交失败则零请求；进程崩溃后账本中的预留仍占用额度。

**实施期间补充的三个场景（2026-11-17 追加，不是实施前固定的部分，单独标出以免与上表混淆）**：

| 场景 | 输入/故障 | 期望行为 | 断言出口 |
|---|---|---|---|
| T2-9（补充） | 替身在收到首个 prompt 时读账本 | 预留已经落盘 | 账本在首个请求发生时已有 1 session + 2 prompt 预留 |
| T2-10（补充） | 账本目录不可创建（同名文件占位） | 失败关闭，不抛裸系统错误 | 抛 `ProbeBudgetError("write_failed")`，消息含“could not be written” |
| T2-11（补充） | 运行途中进程被杀 | 额度仍被占用，同阶段下一次被拒 | 账本仍有 1 session + 2 prompt 预留；同阶段下一次 exit=3、零请求 |

**本轮复审反例纳入 T2（2026-11-17 复审 `docs/reviews/MAEF-native-probe-tool-fix-review.md`，不是新需求，是原验收未完整实现）**：

复审实测：同一份已批准清单 + 同一 run/stage，只把 `--project-root` 换成另一个空根，工具就会在那里**重新派生权威账本**并再次预留额度（两次都越过预算门禁、各发出一次合成创建请求，`requestsTotal` 由 1 变 2）。原根因是「批准清单/摘要未绑定实际绝对项目根」。**因此批准必须绑定实际绝对 real project root**：该值进入冻结清单并进入摘要；execute 时 `--project-root` 必须与批准值指向同一 real 路径，否则零请求零写入；**同一批准/run/stage 换根不能新建账本**。账本本身也记录它所属的项目根。

| 场景 | 输入/故障 | 期望行为 | 断言出口 |
|---|---|---|---|
| T2-12（本轮复审反例） | 根 A 执行成功后，用**同一份批准**（同 run、同 stage）改 `--project-root` 为根 B | 拒绝；不得在 B 下新建账本、不得发请求 | exit=3；B 下无 `build/native-message-probe/budget.json`；替身请求计数=0 |

## T3 冻结 effective 清单、真实审批与路径边界

固定标准：冻结 effective 参数并绑定真实审批来源/日期/有效期/摘要与目标；省略/冒用审批人、改 URL/账本/run-root/evidence、路径或 junction 越界，都在请求与写入之前拒绝；不新增启动器。

| 场景 | 输入/故障 | 期望行为 | 断言出口 |
|---|---|---|---|
| T3-1 | execute 未给 `--approved-by` | 拒绝 | exit=3；零请求；零写入 |
| T3-2 | `--approved-by` 与清单 `approved_by` 不符（冒用） | 拒绝 | exit=3；零请求 |
| T3-3 | 批准后改动 provider/model/目录/prompt（摘要不符） | 清单无效 | exit=2；零请求；错误含“摘要/digest” |
| T3-4 | 批准日期非法 或 已过期 | 拒绝 | exit=3（或清单无效 exit=2）；零请求 |
| T3-5 | CLI 传 `--base-url` / `--run-root` / `--evidence` | 拒绝（未绑定漂移） | exit=3；零请求；零写入 |
| T3-6 | run root 解析到批准区域之外，或经 junction 逃逸 | 拒绝 | exit=3；零写入 |

有效摘要 = 对清单（排除 `approval.status` 与 `approval.digest`）的规范化 JSON 取 SHA-256。摘要用于防漂移，**不是**对真人身份的技术认证。

**本轮复审反例纳入 T3（同一批准绑定实际根的措施，与 T2 共用，不另造第二套修复）**：

复审源码结论：`paths.mjs` 的 `assertInsideArea` 把 area 自身的 realpath 当作可信根、遍历从 area 以下开始，因此 area/`build` 的**祖先**是 junction 时两边可以一起跳出项目而仍满足比较；`isInside` 也没有拒绝 Windows 跨盘符时 `relative` 返回绝对路径的情况。复审对本轮 junction 复现尝试因受限临时环境未成功，**未据此记 PASS**；下面按源码结论写成场景，由实现与替身实际跑出证据。

| 场景 | 输入/故障 | 期望行为 | 断言出口 |
|---|---|---|---|
| T3-7（本轮复审反例） | 区域自身 `build/native-message-probe` 是 junction | 拒绝（不得只信 area 的 realpath） | exit=3；零请求；零写入；错误指向链接 |
| T3-8（本轮复审反例） | 祖先 `build` 是 junction（area 在其下） | 拒绝（逐级核对 project/build/area） | exit=3；零请求；零写入 |
| T3-9（本轮复审反例） | 目标落在另一个盘符（Windows 跨卷 `relative` 返回绝对路径） | 拒绝（绝对 relative 结果不算「在里面」） | 直接调用路径模块抛 `path_escape`；不进入任何写入 |
| T3-10（本轮复审反例） | `--project-root` 指向与批准值不同的 real 路径 | 拒绝（批准绑定实际根） | exit=3；零请求；零写入；错误含 project root |

## T4 目标 URL 与重定向

固定标准：拒绝 redirect、URL userinfo、无关 scheme/path/query 与非批准 origin；合成 307/308 不转发；输出不含 userinfo；测试不访问真实外部目标。

| 场景 | 输入/故障 | 期望行为 | 断言出口 |
|---|---|---|---|
| T4-1 | 替身对 `POST .../prompt` 返回 307 | 不转发 | 替身未收到第二个请求（转发计数=0）；exit=1；证据记 redirect |
| T4-2 | 替身返回 308 | 不转发 | 同上 |
| T4-3 | 替身返回 301/302/303 | 不转发 | 同上 |
| T4-4 | base url 含 userinfo（`http://user:pw@127.0.0.1:port`） | 拒绝 | exit=3；stdout/stderr/证据均不含该 userinfo 串 |
| T4-5 | 非 http/https scheme、含 path/query/fragment | 拒绝 | exit=3；零请求 |
| T4-6 | host/port 与批准的 origin 不同 | 拒绝 | exit=3；零请求；不访问外部主机 |

## U2 串行提示与真实观测算法

固定标准：ACK 匹配、输入一致、完整输出/终态、尾部夹在两侧静止观察内，有限截止中确认 K1 完成才能发 K2；running/unknown/错误/外来输入/版本变化时 K2=0；缺版本不能用 null==null 证明未变。

| 场景 | 输入/故障 | 期望行为 | 断言出口 |
|---|---|---|---|
| U2-1 | ACK 的 `id` 不是请求键 | unknown，停止 | prompt 计数=1；exit=1；证据该条 `status=unknown` |
| U2-2 | 输入回读正文与拟发正文不符 | unknown，停止 | prompt 计数=1；exit=1 |
| U2-3 | 输入回读的 `sessionID` 与会话不符 | unknown，停止 | prompt 计数=1；exit=1 |
| U2-4 | 末条 assistant `finish` ∈ {length, content-filter, error, unknown} | 失败（非成功终态） | prompt 计数=1；exit=1；无成功结论 |
| U2-5 | 只有 `tool-calls`、无终态 | 有界等待到截止后仍 unknown | prompt 计数=1；exit=1 |
| U2-6 | 正常路径 | 静止观察夹住尾部：先 GET session，再读页，再 GET session | 替身记录请求顺序为 `session → message → session`；边界 `stable=true` |
| U2-7 | 两次观察之间 `time.updated` 变化 | 边界不稳定 | prompt 计数=1；exit=1；`boundary.stable=false` |
| U2-8 | 两次观察 `time.updated` 均为 null | 不得判为未变 | `boundary.stable=null/false`；exit=1 |
| U2-9 | 会话中出现非本次键的 user 消息（外来输入） | 停止 | prompt 计数=1；exit=1；证据记 foreign input |

busy 判定（固定）：`time.busy` 缺失 → 非 busy；`busy` 有而 `idle` 缺失 → busy；两者都有 → `idle >= busy` 为非 busy。版本 = `time.updated`。

**本轮复审反例纳入 U2（2026-11-17 复审；原验收未完整实现，不新增产品需求）**：

复审实测：`observe.mjs:collectOutputs` 接受 K 之后的 assistant 集合，却**不**核对错误、顺序、完整性与归属冲突；把未来的 K2 也列进 `ownKeys`，所以「K1 里提前出现 K2」不算外来；`run.mjs` 只用最后一条 `finish=stop` 判定输出合法，随后即可发 K2。复审合成实测：K1 之后有 `finish=stop` 且带 error、冲突 sessionID、缺完成时间的 assistant，`collectOutputs` 仍 `ok=true`；提前出现 K2 也 `ok=true/foreign=false`。

固定 2.3.0 的 assistant 形状（`types.d.ts` 第 3715–3742 行 `SessionMessageAssistant`）：`id`、`time:{created:number, firstToken?, streamed?, completed?}`、`type:"assistant"`、`agent`、`model`、`content[]`、`finish?`、`error?`、`cost?`、`tokens?`。**assistant 消息本身不携带 sessionID**：因此归属只能「有该字段时冲突即拒绝、没有该字段时按请求目标 + 专用 Session 前提说明可证范围」，**不得编造字段，也不得忽略实际冲突**。

| 场景 | 输入/故障 | 期望行为 | 断言出口 |
|---|---|---|---|
| U2-10（本轮复审反例） | 末条 assistant `finish=stop` **但携带 error** | 失败；`finish` 不能覆盖 error | prompt 计数=1（K2 不得发）；exit=1；证据记 `output_error` |
| U2-11（本轮复审反例） | 输出既无 `finish` 也无 `time.completed`（缺完成依据） | 失败 | prompt 计数=1；exit=1；证据记 `missing_completion` |
| U2-12（本轮复审反例） | 输出时间乱序，或 `time.completed < time.created` | 失败 | prompt 计数=1；exit=1；证据记 `out_of_order` / `invalid_time` |
| U2-13（本轮复审反例） | 输出携带与探针会话**冲突**的 sessionID | 失败 | prompt 计数=1；exit=1；证据记 `session_conflict` |
| U2-14（本轮复审反例） | 下一条计划键（K2）在 K1 之前就出现在会话里 | 失败；列入计划不得预先获得豁免 | prompt 计数=1；exit=1；证据记 `early_next_input` |
| U2-15（本轮复审反例） | K1 之后出现**其它 synthetic 输入** | 失败（外来输入） | prompt 计数=1；exit=1；证据记 `foreign_input` |
| U2-16（本轮复审反例，回归护栏） | 正常两条串行；第一轮含工具回合但终答合法 | 不得回归 | exit=0；两条 `status=completed`；K2 计数=1 |

## U3 固定 2.3.0 的逐端点协议形状

固定标准：逐端点核对请求与原始 HTTP 回包；`model` 用 `id`/`providerID`；分别处理 wrapper 与列表，不一律 unwrap；替身不得宽容错误请求；保留来源可追溯的脱敏 wire 夹具。

来源：`plugins/maef-desktop-panel/node_modules/@opencode/client/dist/chunks/contract-qdgaygb4.js`（2.3.0）第249行（session.create，第330行起 prompt，第479行 message.get，第1032行 message.list，第229行 session.list）；`types.d.ts` 第589行 `ModelRef={id,providerID,variant?}`、第3221行 `SessionInfo`；`.sop/evidence/b1-session-binding/2026-11-16T08-39-33-849Z-37fcd1.json` 的原生 wire：`POST /api/session` → `{"data":{...}}`，`GET /api/session` → `{"data":[...],"cursor":{...}}`，`GET /api/session/{id}` 404 → 未包装 `{"_tag":"SessionNotFoundError",...}`。

| 场景 | 端点 | 期望 | 断言出口 |
|---|---|---|---|
| U3-1 | `POST /api/session` | 请求体恰为 `{id,title,location:{directory},model:{providerID,id},permissions}`；不得出现 `modelID` | 替身严格断言；不符 → 400 → 零 prompt |
| U3-2 | `POST /api/session` 回包 | 必须是 `{data:{...}}`；裸包视为协议不符 | 裸包时 exit=1、零 prompt；合规时解包后 id/dir/model/permissions 与请求一致 |
| U3-3 | `GET /api/session/{id}` 回包 | `{data:{...}}` | 同上 |
| U3-4 | `GET .../message/{messageID}` 回包 | `{data:{...}}` | 同上 |
| U3-5 | `POST .../prompt` 回包 | `{data:{...}}` | 同上 |
| U3-6 | `GET .../message` 回包 | `{data:[...],cursor:{...}}`；cursor 逐页消费；错误体不解包 | 替身分页断言；错误体 `_tag` 原样进入证据 |

## P1 原生分页契约（NATIVE-PAGE-01，2026-11-17 分页修复包）

固定标准（固定 2.3.0 的服务端处理器：`if (s.query.cursor && s.query.order !== void 0) return new og({ message: "Cursor cannot be combined with order" })` ⇒ 400）：**首页**不带 cursor、只带 `limit` 与 `order=asc`；**全部续页与最后的空页**只带原样 opaque cursor 与 `limit`，URL 中**不得**出现 `order`，不解码、不重写、不重新开始首页；游标是调用者**猜不出内容**的 token；替身**必须**在 cursor 与 order 同时出现时返回与原生相符的 400，**不得**用「忽略 order」让测试通过；替身保留**首页的方向**，续页省略 order 时**不得**回退成 desc。互斥约束落在 `client.listMessages` 这一个构造入口，**通用 HTTP 层不删参数**。

| 场景 | 输入/故障 | 期望 | 断言出口 |
|---|---|---|---|
| P1-1 | 消息多于两页（合成 7 条） | 首页 `limit=2&order=asc` 且无 cursor；每个续页只带 `limit` 与**原样** cursor、**无** `order` | 探针 exit=0；逐个请求断言 `query.get("order")===null`、`query.get("cursor")` 等于上一页回包里的 `cursor.next` |
| P1-2 | 首页 + ≥2 个续页 + 最后的空页 | 读完全部消息：跨页顺序与运行时一致、**无漏项无重复**、最后一页为空 | 替身记录的分页 id 拼接 == 会话消息 id 序列；`Set` 去重后长度不变；首页方向仍为 `asc` |
| P1-3 | 两条输入（K1/K2） | K1 与 K2 **各自**完整读取；前一条成功后才发后一条；每次读取都从**无 cursor 的首页**开始 | 证据两条 `status=completed` 且 `outputs.complete=true`；K1 的最后一个列表请求的下标 < 第二条 prompt 请求的下标 |
| P1-4 | 直接调用 `client.listMessages` | cursor 与 order 同时给出 ⇒ **拒绝**（不发送）；无 cursor 且无 order ⇒ **拒绝**；只有 cursor ⇒ 允许 | `expect(() => listMessages({...})).toThrow()` 两条；只有 cursor 的调用正常返回 |
| P1-5 | 运行时给出**它自己没有签发**的 cursor | 该页被拒绝；不接受不完整结果、不发第二条、不释放为成功 | exit=1；`outputs.complete=false` 且 `failed` 非空；第二条 `not_run`；prompt 计数=1 |
| P1-6 | 游标的形状 | 游标是 opaque token：**不含**任何消息 id 的片段、**不等于**任何消息 id、逐页不同 | 断言每个已签发游标与全部消息 id 无包含关系且两两不同 |

**旧场景不变**：U2-9…U2-16、U3-6、U4-4…U4-12、U5-1…U5-8 的既有断言**一条未删**；与原生契约**没有**矛盾之处（旧的 U3-6 只断言首页的 order 与续页有 cursor，本就不声称续页带 order），因此本包**无需**逐条更正旧断言。

## U4 证据与结论

固定标准：两条 prompt 分别记录 ACK/body/Session/完整性/错误/稳定边界及 NOT_RUN；后页失败、truncated、游标异常、缺输入/正文不符、空/错误输出不产生成功结论且 exit≠0；journal 状态更新不丢持久正文/原键；脱敏保留非秘密 SessionID 与数字 tokens/cost，合成秘密须真正经过日志/证据/错误出口后不可见。

| 场景 | 输入/故障 | 期望 | 断言出口 |
|---|---|---|---|
| U4-1 | 正常两条 | 两条各有一条记录 | 证据 `prompts.length=2` |
| U4-2 | 正常两条 | 每条含 ack / input / outputs / boundary / failures | 字段齐全断言 |
| U4-3 | 第一条失败 | 第二条记 NOT_RUN | 证据第二条 `status=not_run` 且带原因；替身 prompt 计数=1 |
| U4-4 | 第二页超时 | 记录失败，无成功结论 | exit=1；`conclusions` 无 direct_field 成功项 |
| U4-5 | 页数达到上限（截断） | 记 truncated，无成功结论 | exit=1 |
| U4-6 | 游标自环 | 记 cursor_loop，无成功结论 | exit=1 |
| U4-7 | 缺输入或正文不符 | 无成功结论 | exit=1 |
| U4-8 | 空输出 / 错误终态 | 无成功结论，exit≠0 | exit=1 |
| U4-9 | 状态更新后 | journal 保留原键与正文 | 读 journal 文件：key 与 text 不变，status 由 prepared 变为 sent |
| U4-10 | 正常运行 | 脱敏保留 session id / message key / 数字 tokens / cost | 证据含 `ses_...`、`msg_...`、tokens 数字 |
| U4-11 | 替身回包携带合成秘密 | 经过 journal、证据、stdout 三处持久出口后不可见 | 三处文本均不含该秘密串，且含 `[redacted]` |

**本轮复审反例纳入 U4（2026-11-17 复审；原验收未完整实现）**：

复审源码结论：`run.mjs` 的输出持久记录只有 ID/数量/页等，**丢弃** assistant 的 error、content/tool 结构、逐消息 finish、创建/完成时刻等判定所需事实；因此 U2 的错误输出还可能变成「无法复核原因的成功证据」。补充**有界、脱敏**的可复核结构与失败原因即可；**不要求**保存全部对话、工具敏感正文或隐藏思考链。已完成的 journal、ID/数字用量保留与脱敏**不重新要求修复**。

| 场景 | 输入/故障 | 期望行为 | 断言出口 |
|---|---|---|---|
| U4-12（本轮复审反例） | U2 的输出错误（U2-10） | 错误**真正进入** `evidence.json`，可定位；不得只留下 ID/count 就宣称验证通过 | 证据含该错误的 code 与 detail、逐条 finish/error/创建与完成时刻、content/tool 结构摘要、页与游标引用；该 prompt 结论 `unknown`；exit≠0；第二条 `not_run` |

## U5 全流程绝对截止

固定标准：整次执行共享绝对截止，覆盖等待/分页/状态/第二次发送；超期无追加请求副作用；保留未知及原键；迟到结果不推进；重新执行不重置同一授权阶段预算。

| 场景 | 输入/故障 | 期望 | 断言出口 |
|---|---|---|---|
| U5-1 | 替身极慢（> 截止） | 整个运行在截止内结束 | 运行耗时不越过截止 + 余量；exit=1 |
| U5-2 | 截止到达 | 不再发请求 | 截止后替身请求计数不再增长；零追加副作用 |
| U5-3 | 截止发生在发送中 | 保留 unknown 与原键，不换键重发 | 替身 prompt 计数=1；键为原键；证据 `status=unknown` |
| U5-4 | 迟到 Promise 到达 | 不推进状态 | 证据无迟到结果带来的成功结论 |
| U5-5 | 同一 stage 重新执行 | 预算不重置 | 第二次因额度用尽 exit=3 |

**本轮复审反例纳入 U5（2026-11-17 复审；原验收未完整实现）**：

复审源码结论：`http.mjs:requestJson` 在 `await fetch` 与 `await response.text()` 之后**未再次**检查 timer expired 或绝对 clock，直接把晚到的 200 当作 ok。复审注入时钟在 `response.text` 中从 0 推进到 11（`deadlineAt=10`），实测仍 `ok=true`；于是它可接受迟到观察，**最终 usage 读取也可能越界后仍 `completed`**。现有 U5-4 只覆盖「遵守 abort 的延迟服务」，没有覆盖「迟到成功结果」。

| 场景 | 输入/故障 | 期望行为 | 断言出口 |
|---|---|---|---|
| U5-6（本轮复审反例） | **直接调用实际 `requestJson`**，注入忽略 abort、或在 body 解析时把时钟推过绝对 clock 的 200 响应 | 不得当作有效观察 | 返回 `ok=false`、`timedOut=true`、`expired=true`（超期/unknown），不是 ok |
| U5-7（本轮复审反例） | 交付层：最后一次 usage 读取迟到 | 不得用过期的 usage 把运行转成成功，不追加后续副作用 | 证据 `outcome != "completed"`、`usage=null`、结论不宣称完成；exit≠0 |
| U5-8（本轮复审反例，回归护栏） | 正常超时、迟到 Promise、不换键重发、run 重执行 | 不得回归 | 沿用 U5-1…U5-5 的既有断言 |

---

## 覆盖与不做的事

- 实施前固定 8 组共 **51** 个场景；**本轮复审的 16 个反例按原 ID 追加**（T2-12、T3-7…T3-10、U2-10…U2-16、U4-12、U5-6…U5-8，见各表标注「本轮复审反例」的行），合计 **67 个场景**，全部由本地替身服务与本地文件出口验证；**原生实例、原生 Session、原生提示、产品模型、用户 API、真实凭据、会话盘点、Desktop 注册一律 NOT_RUN**。
- 实施期间另外补充 3 个场景（T2-9/T2-10/T2-11，见 T2 节），最终可执行测试共 **85 项**（上一包 69 项，**+16**）。补充场景只覆盖既有完成标准（预留先于请求、写失败、崩溃后额度不被退还），**没有新增需求**。
- **junction 的可执行性**：本环境可以创建 junction，因此 T3-7 / T3-8 是**实际跑出**的结果，不是源码断言。测试中保留的 `ctx.skip()` 分支**只**用于受限环境；一旦跳过，该场景必须报 **BLOCKED**，**不得**记 PASS。
- T3-9 以**路径模块的直接调用**证明跨卷拒绝（`relative` 返回绝对路径 ⇒ 拒绝），未在真实多盘符文件系统上跑完整 execute（替身环境只有一个卷）。
- 不新增第三方依赖；不修改 OpenCode 本体、固定 SOP 引擎或其他仓库；不提交、不 push、不发布、不部署。
- 既有根仓测试保持通过；本轮为 **436 项 / 31 个文件**（上一包 420 项 / 31 文件）；新脚本单独 lint。
- 替身测试通过**不等于**原生证据通过；结论分三级：`direct_field` / `composed_observation` / `unknown`，不预判降级结论。

**2026-11-17 分页修复包（`docs/tasks/MAEF-native-pagination-fix.md`）追加**：新增 **P1-1…P1-6** 六个场景（见 P1 节），场景合计 **73 个**；`tests/native-message-probe/probe-tool.test.ts` 由 **91 项**增至 **97 项**（**+6**）；根测试由 **442 项 / 31 个文件**增至 **448 项 / 31 个文件**（**+6**）。本包**只修 NATIVE-PAGE-01**（首页带 `order=asc` 不带 cursor；全部续页与最后的空页只带原样 opaque cursor 与 `limit`、不带 `order`），**不新增产品需求**；旧场景的既有断言**一条未删**。本包**未启动任何原生实例、未创建原生 Session、未发送真实 prompt、未调用模型或上游 API、未读凭据、未盘点用户会话、未注册 Desktop**；原生证据仍为 **NOT_RUN**。
