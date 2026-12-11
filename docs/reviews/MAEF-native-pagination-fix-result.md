# NATIVE-PAGE-01：原生分页契约最小修复——交付报告

日期：2026-11-17。`F:/projects/MAEF`，分支 `b1-dev`，HEAD `ea65e43`（加未提交工作区）。

- 执行合同：`docs/tasks/MAEF-native-pagination-fix.md`（负责人实际转交的执行范围；本文落盘本身不是批准）。
- 依据：`docs/reviews/MAEF-native-message-probe-run-02-review.md`（唯一确认的代码阻塞 **NATIVE-PAGE-01**）。
- 受控记录：`.sop/tasks.json`（任务 `B1-S1-D`）、`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/state.json`、`docs/PROJECT_STATUS.md`；场景表 `docs/reviews/MAEF-native-probe-tool-fix-scenarios.md`（追加 P1 节）。

---

## 0. 结论摘要

**只修了 NATIVE-PAGE-01：探针的首页带 `order=asc` 且不带 cursor，全部续页与最后的空页只带原样 opaque cursor 与 `limit`、不带 `order`。修复在替身层被先失败后通过的契约反例证明；原生运行时**未**再被跑过，原生证据仍为 NOT_RUN。**

| 项 | 结果 |
|---|---|
| 修复的缺陷 | **NATIVE-PAGE-01**（既有兼容缺陷，**非** run-02 引入：run-02 没有改过分页脚本；最早引入版本未追溯） |
| 改动文件 | **4 个**：`observe.mjs`、`client.mjs`、`protocol.mjs`、`tests/native-message-probe/probe-tool.test.ts`（+ 4 份文档与受控 SOP 记录） |
| 新增场景 | **P1-1…P1-6**（6 项）；场景表 67 → **73** |
| 先失败后通过 | 红：**exit 1**（35 失败 / 62 通过，共 97 项）→ 绿：**exit 0**（**97/97** 通过） |
| 根测试 | 442 → **448 项 / 31 个文件**（`pnpm run verify` exit 0） |
| kit 校验 | `python scripts/validate-kit.py` **exit 0**（11 schema / 11 正例 / 80 负例） |
| 原生实例 / Session / prompt / 模型或上游请求 / 凭据读取 / 会话盘点 / Desktop 注册 | **0 / 0 / 0 / 0 / 0 / 0 / 0** |
| git 写入、提交、push、发布、部署、生产访问 | **0** |
| 预算 | **未变**：run-01/run-02 的账本、journal、evidence 一律未改写；旧 native lab 与 9/4 账本未读写 |
| 停在本处 | **评审点**：未执行 run-03、未加工具负例、未进入下一阶段 |

**三句话版本**：

1. **缺陷位置**：原生 2.3.0 的 `session.messages` 处理器拒绝 `cursor` 与 `order` 同时出现（400），而探针 `observe.mjs` 在**每一页**都发 `order: "asc"`，续页只是**额外**加 `cursor` ⇒ 第 2 页被拒。
2. **修复方式**：`observe.mjs` 首页发 `{limit, order:"asc"}`、续页只发 `{limit, cursor}`；互斥约束落在**唯一构造入口** `client.listMessages`（不满足即**拒绝**，不静默删参数）；`http.mjs` 的通用 query 序列化**未改**；`protocol.mjs` 补上固定契约 `MESSAGE_PAGE_CONTRACT`。
3. **证据边界**：替身现在**像原生一样**拒绝 `cursor+order`（400），并使用调用者**猜不出内容**的 opaque 游标、保留首页的 asc 方向；红→绿两跑是**真实退出码**。但这**只证明修复行为**，**不证明**原生运行时通过——原生复跑需要新的 stage、新的摘要与新的批准，本包**没有**做。

---

## 1. 授权与范围

- 负责人转交 `docs/tasks/MAEF-native-pagination-fix.md`，批准范围仅限：`scripts/lib/native-message-probe/observe.mjs`、`client.mjs`、`protocol.mjs`（只补固定契约/必要接口说明）、`tests/native-message-probe/probe-tool.test.ts`、本报告、run-02 报告的**措辞更正**、现有探针任务/场景说明与固定 SOP 要求的**最小事实同步**。
- 本包**未**触及：应用、插件、依赖、schema 版本、全局配置、OpenCode 本体、通用 `http.mjs`、`run.mjs`/`budget.mjs`/`manifest.mjs`/`paths.mjs`/`plan.mjs`/`protocol` 之外的其它模块、任何 Git 写入。
- 本包**未**执行：run-03、真实工具权限负例、任何原生实例或原生 Session、任何真实 prompt、任何模型或上游调用、任何凭据读取、任何用户会话盘点、任何 Desktop 注册。
- 既有未提交改动**全部保留**；本包只在上表列出的文件上追加/修改。

## 2. 修复所依据的固定契约（只读自本机 2.3.0 二进制与固定客户端包）

| 事实 | 出处 |
|---|---|
| `GET /api/session/{sessionID}/message` 的 query 是 `{limit, order, cursor, type}` | `plugins/maef-desktop-panel/node_modules/@opencode/client/dist/chunks/contract-qdgaygb4.js:1032` |
| 处理器开头：`if (s.query.cursor && s.query.order !== void 0) return new og({ message: "Cursor cannot be combined with order" })` ⇒ **400** | 本机 2.3.0 二进制（只读） |
| 运行时代码自身的用法：翻页 `message.list({sessionID, limit, cursor})`（**不带** `order`），首页 `message.list({sessionID, limit, order:"asc"})` | 同上 |
| 游标自身携带顺序与方向 | 同上；run-02 的 400 即其外部表现 |

⇒ **首页**：无 cursor，发 `limit=2&order=asc`；**全部续页与最后的空页**：只有原样 opaque cursor 与 `limit`，URL 中**不得**出现 `order`。

## 3. 改动清单

| 文件 | 改动 | 评审时的 SHA256（前） | 本次完成后 SHA256（后） |
|---|---|---|---|
| `scripts/lib/native-message-probe/observe.mjs` | 每页的 query 改为：首页 `{limit, order:"asc"}`，续页 `{limit, cursor}`；对「构造页时违反契约」的异常**失败关闭**（记 `failed="pagination"` + 问题码 `bad_pagination`，不当作成功） | `69db26fc4c5693df4a2027c2da3ef41ea43fdfc9bd17866a77f31593b7ed40ae` | `f98c4328c03b8b01cb1827711278ff93c4617291ee58291fbe753382b4ded304` |
| `scripts/lib/native-message-probe/client.mjs` | `listMessages` 成为**互斥约束的唯一落点**：cursor 与 order 同时给出 ⇒ 抛 `ProbeError("bad_pagination", …)`，**不发送**；无 cursor 且无 order ⇒ 同样拒绝（方向会丢失）；通用 HTTP 层不删参数 | `3bbdbe4fc51f870527418ed668df1fac24d19c90eb8fbed2d9e7b4870f7c8a8f` | `1deb8f2e5540b047a33ed8e75f1d80da49846a966f872ce961b94663dff54b8a` |
| `scripts/lib/native-message-probe/protocol.mjs` | 新增固定契约 `MESSAGE_PAGE_CONTRACT`（首页/续页的形状、互斥、拒绝文案与出处），并把 `message.list` 的 provenance 补上「运行时拒绝 cursor+order」 | `6aea436a0df223dda7c1a158ce95a979dc2919ef69b8ada980ea736fb31ede3e` | `4b3cd84dee249e3ca255f43a4e023cd7a9aae06c4cb0d7428b0b8a13a0374514` |
| `tests/native-message-probe/probe-tool.test.ts` | 替身改为**忠实**：默认拒绝 `cursor+order`（400，与原生同文案）、opaque 游标（`cur_<32 hex>`，由替身自己保存落点）、保留首页方向、补足「最后空页」「未知游标」「多余消息」三种形态；新增 P1-1…P1-6 | `15cb6dc249ad7a3e5fcd73bdd2673d337b4e479fe9b7bc0409731c65ec4e0d85` | `624ba06c82f5cd85d7d243319a419128358a82bcd04543f4fe97f8942f796602` |

**未改动**：`scripts/lib/native-message-probe/http.mjs`（通用 query 序列化保持原样，SHA256 `a33ca24e3afc445a84156ce996419c05c536f2fdcc7c68bb6569bbb514ae1498`）、`run.mjs`、`budget.mjs`、`manifest.mjs`、`paths.mjs`、`plan.mjs`、`redact.mjs`、`auth.mjs`、`scripts/native-message-probe.mjs`、应用、插件、依赖、全局配置。

## 4. 验收 1–8 逐项对照（合同 `docs/tasks/MAEF-native-pagination-fix.md`）

| # | 验收项 | 落点（代码 / 测试） | 结果 |
|---|---|---|---|
| 1 | **首页**无 cursor、发 `limit=2&order=asc`，无 cursor 空字符串占位 | `observe.mjs`：`cursor === null ? { limit, order: "asc" } : { limit, cursor }`；`client.listMessages` 首屏**不带** cursor 键；`http.mjs` 只跳过 `undefined/null` | **通过**（P1-1：首个请求 `limit=2`、`order=asc`、`cursor` 缺省） |
| 2 | **全部续页与最后的空页**只带原样 opaque cursor 与 limit；URL 无 `order`；不解码/重写 cursor；不重新开始首页；不加 type 过滤；不新增目录参数 | `observe.mjs` 续页 query 仅 `{limit, cursor}`；游标原样透传（`http.mjs` 只做 `searchParams.set`）；未新增 `type`/`location` 任何参数 | **通过**（P1-1 逐页断言 `order` 缺省且 cursor 等于上一页 `cursor.next`；P1-2 断言跨页顺序、无漏项无重复、末页为空） |
| 3 | **替身忠实**：默认拒绝 `cursor+order`（400）；先保留失败复现再修实现；opaque 游标；保留最初 asc 方向；不得「忽略 order」 | 替身 `listMessages`：cursor 与 order 同时出现 ⇒ `400 {"_tag":"BadRequestError","message":"Cursor cannot be combined with order"}`；游标 `cur_<32 hex>` 且落点由替身保存；`session.listOrder` 在首页定下方向、续页沿用（省略 order **不**回退 desc）；红跑在实现修改**之前**留下（§5） | **通过**（P1-1…P1-6；红→绿见 §5） |
| 4 | **完整请求序列测试**：≥1 首页、≥2 非首页分页、末页为空；断言真实 query、cursor 原样、跨页顺序、无漏无重；K1/K2 各自完整读取且前一条成功才发后一条；消息不足时构造足够合成消息 | 替身新增 `extraMessages`（构造 7 条消息）与 `emptyLastPage`（末尾空页）；P1-1/P1-2/P1-3 | **通过**（P1-2 实测 5 页：1 首页 + 3 续页 + 1 空页；P1-3 断言 K1 的末次列表请求下标 < 第二条 prompt 请求下标，且两次读取都从无 cursor 的首页开始） |
| 5 | **负例与旧保证不变**：续页失败/错误 cursor、循环 cursor、缺输入/外来输入/提前 K2、错误输出/未终止、边界变化/期限耗尽；旧断言保留，矛盾者逐条更正 | 既有 U2-9…U2-16、U3-6、U4-4…U4-12、U5-1…U5-8 **一条未删**，全部仍绿；新增 P1-5（替身给出**它没有签发**的游标 ⇒ 该页被拒 ⇒ 不接受不完整结果、不发第二条、不释放为成功） | **通过**（**没有**旧断言与原生契约矛盾：旧 U3-6 只断言首页 `order` 与续页「有 cursor」，本就不声称续页带 order；故本包**无需**逐条更正旧断言） |
| 6 | **调用方直接使用的行为明确**：互斥落在 `client.listMessages` 的接口或唯一构造入口；不在通用 HTTP 层偷删参数；固定协议说明补充互斥；一个清晰落点，不加通用分页框架 | `client.mjs:listMessages` 的接口守卫（抛错、不发送）；`protocol.mjs:MESSAGE_PAGE_CONTRACT`；`http.mjs` **未改**；无新增框架 | **通过**（P1-4 直接调用 `client.listMessages` 的三条断言） |
| 7 | **结论不越界**：不改写 run-02 原始失败与证据；不把数据库补充观察转成探针 PASS；不重开旧已关闭问题；run-02 报告的「恰好 1 次上游请求」改为「一次成功回答；上游总请求次数未独立核验」并保留更正记录 | run-02 报告新增 §14「一次性证据措辞更正」（原文保留、更正对照、理由与边界）；§0 摘要行与 §10.3 第 6 条按该更正改写；run-01/run-02 的失败叙述、证据、账本**未改** | **通过** |
| 8 | **真实预算不变**：不启动原生实例、不建原生 Session、不发真实 prompt、不读凭据、不盘点会话、不调上游 API、不注册 Desktop；run-01/run-02 账本与原始 evidence/journal 不改写；旧 native lab 与 9/4 账本不读写；不自动追加真实运行 | 本包未发起任何原生调用；`build/native-message-probe/` 下的既有账本与产物**未被写入**（测试全部使用临时项目根）；未读 native lab | **通过** |

## 5. 先失败后通过的契约反例（真实退出码）

**红（替身先改成忠于原生，实现尚未修）**：

```
$ pnpm vitest run tests/native-message-probe/probe-tool.test.ts
 Test Files  1 failed (1)
      Tests  35 failed | 62 passed (97)
EXIT=1
```

失败的用例覆盖旧场景与新场景两类，摘录（全部 35 项见红跑日志）：

- `U3-6 reads the list with its own shape and does not unwrap an error`
- `U2-9 / U2-10 / U2-11 / U2-12 / U2-13 / U2-14 / U2-15 / U2-16`（外来输入、提前 K2、错误输出、未终止等旧保证）
- `U4-1 / U4-2 / U4-5 / U4-6 / U4-9 / U4-10 / U4-11 / U4-12`
- `U5-5 / U5-7`、`A-1 / A-2 / A-3 / A-6`、`T2-4 / T2-5 / T2-9 / T2-12`
- `P1-1 … P1-6`（新增契约场景）

失败的直接原因：替身像原生一样以 **400** 拒绝「cursor + order」，而未修的探针在续页仍发 `order=asc` ⇒ 第 2 页失败 ⇒ 收集以 `failed="error"` 结束。**这正是 run-02 在真实原生实例上看到的同一失败形状。**

**绿（实现修好后，同一条命令）**：

```
$ pnpm vitest run tests/native-message-probe/probe-tool.test.ts
 Test Files  1 passed (1)
      Tests  97 passed (97)
EXIT=0
```

> 说明：红跑**不是**删除旧断言换来的绿色；旧场景的断言**一条未删**，红绿之间变的是探针的请求组合与替身的忠实度。

## 6. 门禁与真实退出码（本轮实跑）

| 命令 | 退出码 | 结果 |
|---|---|---|
| `pnpm vitest run tests/native-message-probe/probe-tool.test.ts`（红） | **1** | 35 失败 / 62 通过（97 项） |
| `pnpm vitest run tests/native-message-probe/probe-tool.test.ts`（绿） | **0** | **97/97** 通过 |
| `pnpm exec eslint scripts/lib/native-message-probe/observe.mjs scripts/lib/native-message-probe/client.mjs scripts/lib/native-message-probe/protocol.mjs tests/native-message-probe/probe-tool.test.ts --max-warnings 0` | **0** | 无告警 |
| `pnpm run verify`（typecheck + lint + test + security + integration + plugin typecheck/build） | **0** | 根测试 **448 项 / 31 个文件**通过；集成 **19 项 / 5 个文件**通过 |
| `python scripts/validate-kit.py` | **0** | 11 schema / 11 正例 / 80 负例；`task_cards=9`、`required_acs=17`、`dependencies=acyclic`；`runtime_tests=NOT_RUN`、`sop_L4=NOT_RUN`、`human_approvals=PENDING`（如实） |
| 固定 SOP `sync --stage L2` / `audit --stage L2` / `check --stage L2` / `guard --stage L2` / `verify` | 见 §6.1 | 按实际变更各跑一次，退出码均为 **0** |

### 6.1 固定 SOP 门禁

| 命令 | 退出码 | 说明 |
|---|---|---|
| `python .sop/runtime/sop.py sync --stage L2` | 0 | 指纹写入 `.sop/sync.json` 与 `.sop/state.json` 的 `last_sync`（**最终指纹以 `.sop/sync.json` 为准**；本报告任何后续文字改动都会改变该指纹，须再次 `sync --stage L2`——`verify` 之后再次 `check --stage L2` / `audit --stage L2` / `guard --stage L2` 仍均为 0，说明门禁复跑本身不会使同步记录失效） |
| `python .sop/runtime/sop.py audit --stage L2` | 0 | `L2 audit 通过` |
| `python .sop/runtime/sop.py check --stage L2` | 0 | `L2 检查通过`（含设计复核范围核对：design/risk 变更后重算 `scope_sha256` 并同步 `.sop/reviews/design.md` 与 `.sop/state.json`） |
| `python .sop/runtime/sop.py guard --stage L2` | 0 | `L2 guard 通过`（无阻塞项；`B1-S1` 本身仍为 blocked/blocked） |
| `python .sop/runtime/sop.py verify` | 0 | build / lint / test / security / integration 全跑；`source_unchanged=true`，自动检查通过 |

**关于 `check` 不带 `--stage` 的说明（避免误读为失败）**：`python .sop/runtime/sop.py check`（不带 `--stage`）会采用 `.sop/state.json` 的 `target_stage`（本项目当前为 **L0**），而本轮的同步记录写在 **L2**，因此它按「阶段不匹配」报「同步记录已过期」并**退出码 1**。这是**阶段参数**问题，**不是**指纹陈旧、也**不是**材料不合规：同一条命令加 `--stage L2` 即 `L2 检查通过`、退出码 **0**（`guard --stage L2` 与 `audit --stage L2` 同样通过）。本轮**没有**为了让它变绿而改写 `target_stage`、改写 `.sop/sync.json` 或改动固定 SOP 引擎。

> 复核人仍是**负责人**；本包只做**事实同步**（改了哪些文件、实测了什么、哪些 NOT_RUN），**没有**代签人工验收，**没有**扩大 release 必需列表，**没有**动 `B1-S1` 的状态，**没有**新建第二本账。

## 7. 受影响路径

- `scripts/lib/native-message-probe/observe.mjs` → `collectOutputs()` 的**每页请求构造**（唯一构造点）。
- `scripts/lib/native-message-probe/client.mjs` → `listMessages()`（对外接口即互斥守卫）。
- `scripts/lib/native-message-probe/protocol.mjs` → `MESSAGE_PAGE_CONTRACT` 与 `ENDPOINTS["message.list"].provenance`。
- `tests/native-message-probe/probe-tool.test.ts` → 替身的 `listMessages`/游标/方向/额外消息/末尾空页，以及 P1-1…P1-6。
- 文档：`docs/reviews/MAEF-native-pagination-fix-result.md`（本文件）、`docs/reviews/MAEF-native-message-probe-run-02-result.md`（§14 措辞更正）、`docs/reviews/MAEF-native-probe-tool-fix-scenarios.md`（P1 节与计数）、受控 SOP 记录、`docs/PROJECT_STATUS.md`。
- **未受影响**：`http.mjs`、`run.mjs`、`budget.mjs`、`manifest.mjs`、`paths.mjs`、`plan.mjs`、`redact.mjs`、`auth.mjs`、`scripts/native-message-probe.mjs`、应用与插件、`schemas/**`。

## 8. 未运行项（NOT_RUN）与未越界的结论

**本包 NOT_RUN（不是 PASS，也不是 FAIL）**：

1. **原生运行时的复跑**：未启动任何原生实例、未创建原生 Session、未发送真实 prompt、未调用模型或上游 API ⇒ 「修复后在真实 2.3.0 上能读完全部消息」**未被证明**，原生证据仍为 NOT_RUN。
2. **run-03**：未执行；它需要新的 stage id、新的清单摘要与新的负责人批准。
3. **真实工具权限负例（deny-all 的真实拦截）**：未做（另行签发，不是本包前置条件）。
4. **输出完整性 / 协议归属 / 实际账户扣减**：仍 **unknown**（run-02 的结论级别**未**因本次修复而改变）。
5. **`usage=null`、单请求 10000ms 的压力场景**：仍未观察。
6. **L3/L4、release 复核、acceptance 复核、Guardian 独立复跑、真实三角色任务、GUI 验收**：全部未做。

**未越界的说明**：

- 替身通过**只**证明**修复行为**，**不**证明原生运行时通过，**不**证明多 Agent 协作能力成立，**不**等于 `B1-S1` 验收完成。
- run-02 的**原始失败与证据未改写**；只更正了一处**措辞**（§14），并保留原文对照。
- run-01/run-02 的账本、journal、evidence 与旧 native lab 的 9/4 账本**未被读写**。
- `cost=0` 仍**不**证明零账户扣减。

## 9. 需要负责人决定的下一步（停在此处）

1. 是否认可本包对 NATIVE-PAGE-01 的修复（逐项见 §4，红→绿见 §5）。
2. 若认可：按 `docs/reviews/MAEF-native-message-probe-run-02-review.md` 的顺序，下一步是**新的** stage id / 新的清单摘要 / 新的批准窗口下的**一次**真实补跑（≤1 Session、2 prompts、10 分钟），以取得「完整有序输出 + 终态 finish」的**探针协议级**证据；本助手**不自行**发起。
3. 真实工具权限负例另行签发，**不**作为本次无工具协作验证的前置条件。
4. 在补跑通过后，再进入真实 WorkLoopPort 适配与三条独立顶层 Session 的只读循环。

---

**本报告停在评审点**：不执行 run-03、不追加工具负例、不自动进入下一阶段、不改写历史证据与预算、不提交或发布，等待负责人复核与决定。
