# B1 GUI/桌面面板评审修复轮 — 结果与证据

日期：2026-11-16。起点 `ea65e43`（`b1-dev`）。执行者：OpenCode 普通 Build 会话（单一代码写入者）。范围：负责人转交的 `docs/tasks/MAEF-first-self-hosting-next.md` 第一包，修复对象为评审 `docs/reviews/B1-gui-first-package-worktree-review.md`（Standards S1/S2，Spec R1–R5）与其"实施口径 1–7"。

**本轮未新增任何原生会话、未启动原生实验实例、未重跑原生 lab、未调用原生模型或工具、未注册 Desktop 插件、未修改全局配置、未提交 Git、未 push。** 既有原生预算偏差（至少 9 个 / 上限 4）原样保留，不追认。

---

## 1. 评审项 → 修复 → 验证 映射

### S1 / R1（P1）：窗口请求自证项目（调用方 → 项目授权未完成）

**问题**：上一版桥接的入参是"当前会话目录"，项目由窗口给的目录映射得到；桥接自身没有"调用方 → 项目"的授权绑定，任何已知窗口都能为任意目录取到项目状态。

**修复**（`plugins/maef-desktop-panel/src/`）：

| 层 | 改动 |
|---|---|
| `contract.ts` | IPC 方法的入参改为 `{ sessionID: string }`；回包仍只有 `kind`/`text`/`detail`/`project`/`refreshedAt` |
| `bridge.ts` | 只校验"调用方是本应用的窗口"+"入参是会话 ID"；不再接受目录或项目 ID |
| `core-access.ts` | 目录**不再来自请求**：主进程用 `ctx.serverEndpoints.get("sidecar")` 得到的应用自己的 OpenCode server 走 `GET /api/session/{sessionID}`，取 `SessionInfo.location.directory`；再按嵌套规则映射目录→项目；最后套**人工授权的项目范围文件** |
| `discovery.ts`（`packages/maef-gui/src/`） | 新增 `panelScopePath()`（`~/.maef/panel-scope.json`）与 `parsePanelScope()`：文件缺失/非法 ⇒ 授权集合为空 ⇒ 失败关闭 |
| `gui.tsx` | 窗口只上报当前会话 ID（`ctx.sessions.current()?.id`），不再出现目录/项目字样 |

**项目不能由窗口的请求决定**：目录来自原生会话记录，项目来自**人写的范围文件**。范围文件只由人写入（助手不代写），面板与窗口都不写；因此默认拒绝一切，"窗口声称别人的项目"必然被拒。

**验证**（`plugins/maef-desktop-panel/tests/bridge.test.ts`）：

- "refuses a known window that names the session of another project"：授权范围只有 `proj_a`，窗口报 `proj_b` 的会话 ⇒ 回包 `unauthorized`，且只读了 `/v1/info` 与 `/v1/projects`，**未读** `proj_b` 的团队状态。
- "shows nothing when no human granted the panel"（范围文件缺失 ⇒ `unauthorized`）。
- "refuses a window when the scope file is not valid"（范围文件非法 ⇒ `unauthorized`）。
- "takes the directory from the runtime and not from the request"。
- 另有：合成 token 不出现在窗口输出与错误文本；未注册会话；未知会话 ⇒ `unregistered` 且 0 次请求；store/epoch 不符 ⇒ 只读 `/v1/info`；非窗口调用方被拒；空会话 ID 被拒；sidecar 未知；Core 不存在。

### S2 / R2（P2）：嵌套注册按注册顺序取首个匹配

**问题**：`resolveProject` 按注册列表顺序返回第一个包含目录的根，先注册父项目时，子项目的精确根会被解析成父项目。

**修复**（`core-access.ts` 的 `resolveProject`）：改为返回 `{ kind: "resolved" | "ambiguous" | "none" }`：

1. 先比较 **realpath 后的完全相等**（精确根优先）；
2. 否则取包含该目录的**最长（最具体）**项目根；
3. 同长度出现多个候选 ⇒ **歧义并拒绝**（`ambiguous`）；
4. **注册顺序永不参与判定**；目录 realpath 失败 ⇒ `none`。

**验证**：

- `tests/bridge.test.ts`："reads the child project when the parent was registered first" 与 "…when the child was registered first" ⇒ 两种注册顺序都得到 `proj_child`。
- `tests/project-resolution.test.ts`（11 项）：精确根、歧义拒绝、无归属、不存在目录，以及真实 junction 的正向（指向项目内的链接解析到该项目）与负向（从项目内指向项目外的链接解析为 `none`）、项目根本身是链接时按 real 根匹配。

### R3 / R4 / R5（合同）：回复归属、响应丢失后的原生消息键、权限接口输入

已在 `docs/tasks/MAEF-minimal-work-loop-draft.md` 整体重写（逐条对照见该文 §4、§5、§6、§11）：

| 项 | 处理 |
|---|---|
| **R3** 回复归属无原生协议证明 | 新增 §5：先列出**类型级事实**（`SessionMessageAssistant` 无父/用户消息字段；`session.execution.*` 事件只带 `sessionID`；`SessionInboxUser.id` 与 assistant 的 `id` 是不同对象），因此**不能**由类型推出 assistant↔user 关联；归属规则写成**提议算法**（按调用方消息键 + `GET /api/session/{id}/message` 有序数组的位置），并显式声明"位置判定这一步没有类型级证据、运行时 NOT_RUN"，须由第一阶段真实只读演练验证一次 |
| **R4** 响应丢失后没有可查的原生消息键 | 新增 §6.2 步骤 2–3：**发送前**生成并**原子落盘**调用方自选消息键 `K = msg_maef_<runId>_<dispatchId>`（形状核验 + 原生 `msg_` 前缀约束），发送时把它作为 `POST /api/session/{id}/prompt` 的 body `id`；回包 `id` 不一致 ⇒ `ackMismatch` ⇒ `UNKNOWN`；恢复时用 `GET /api/session/{id}/message/{messageID}` 精确回读 `K`。**不**据此宣称 exactly-once 或安全重放 |
| **R5** 权限查询接口输入混用 | §4.4 更正为：`permission.list({sessionID})`、`permission.get({sessionID, requestID})`、`permission.reply({sessionID, requestID, decision})`，并注明 `permission.request.list({location?})`（`GET /api/permission/request`）是**另一个** API、本合同不使用。同时删除了上一版不存在的 `ctx.message.list`（插件 `Context` 没有 `message` 域），改用 HTTP 路由 `GET /api/session/{id}/message` |

### 实施口径 1–7

| 口径 | 处理（章节见合同草案） |
|---|---|
| 1 标签改为"固定 SDK/源码可查（版本/文件/符号/路由），运行时 NOT_RUN" | §0 定义新标签；§4 每条都注明包版本、文件、行号/符号/路由；删除旧的"已验证原生"表述 |
| 2 删除"无 session.get API"的错误缺口，区分"可查会话归属"与"主进程不能可信获知窗口当前会话" | §4.3 明确 `session.get`→`SessionInfo{projectID, location, cost, tokens}` 成立，并列表区分两种命题；后者是 GUI S1 的真问题，已用人工授权范围文件失败关闭处理 |
| 3 执行模块只选一个落点 | §6.1 定为 **`packages/maef-orchestrator`**（唯一落点）；说明独立 Core 没有插件 `ctx`，只能走 HTTP 路由；给出 `SessionAdapter` 追加三方法的**接口方案**（`sendPrompt`/`readMessages`/`cancelSession`），标明属新增 Core 接口、本轮只描述不实现 |
| 4 运行记录：原子更新、并发锁、崩溃恢复、权威位置、DONE≠人类验收 | §7 给出五条硬要求：权威位置 `.sop/evidence/<runId>/run.json`；原子写 = 临时文件 + fsync + rename，状态与 payload 同一次提交；并发锁 = `run.lock`（`O_CREAT|O_EXCL`）独占、第二个写者拒绝写；崩溃恢复 = 扫描未完成态改判 `UNKNOWN` 并暂停、残留锁判定存活、`.tmp` 残留忽略并记录；`DONE` 只代表机器流程结束，人类验收是另一个状态 `ACCEPTED`，只能由人写 |
| 5 先选一张具体低风险任务并写精确文件/AC；Guardian 不得编造缺陷 | §9 选定"读模型区分 `partial` 与 `failed`"：白名单 4 个文件（`view-model.ts`、`render.ts`、其测试、`tests/integration/gui-parity.test.ts`）、AC-W1…AC-W6；明确 Guardian 若无真实缺陷必须出"未发现缺陷"结论、**不得**编造缺陷、**不得**在产品里故意留缺陷，要演示返工只用**明确标记的受控故障夹具** |
| 6 预算按完整消息序列推导；只读与代码演练分开；模型网络目的地由真实批准确定；旧 9/4 不动 | §11：**废止"固定 6 次模型调用"**（该数字未被证明）；给出 turn 级消息序列下界（无返工 4 / 含一次返工 6）与三条计量（turn 级、墙钟、`SessionInfo.cost`/`tokens` 读回）；只读演练 ≤5 turn / ≤20 分钟 / 0 改动，代码演练 ≤8 turn / ≤45 分钟 / ≤5 文件；明确"走本地回环 ≠ 模型不联网"，模型目的地由人批准指定；旧 9/4 账本原样保留 |
| 7 不得断言"既有会话全部是 B0 探针" | §11.7：明确**本轮未盘点用户实例**、也未作该断言；已知只有账本里至少 9 个（含失败轮与预检轮）、其中有 B1 合成会话且可能已清理；复用前须经人批准的只读盘点（存活/用途/归属/授权四项），不复用旧账本 ID、不复用用途未知或他项目会话；本轮不查询用户实例 |

---

## 2. 本轮改动的文件

| 文件 | 改动 |
|---|---|
| `plugins/maef-desktop-panel/src/core-access.ts` | 会话→目录解析、嵌套规则、范围文件闸门、`resolveProject` 三态返回 |
| `plugins/maef-desktop-panel/src/bridge.ts` | 入参改为会话 ID；调用方校验 |
| `plugins/maef-desktop-panel/src/contract.ts` | IPC 入参类型改为 `{ sessionID }` |
| `plugins/maef-desktop-panel/src/gui.tsx` | 窗口只上报会话 ID；注释改写（不再出现目录/项目字样） |
| `plugins/maef-desktop-panel/src/panel-controller.ts` | 类型修正（`subscribe` 返回类型标注） |
| `packages/maef-gui/src/discovery.ts` | `panelScopePath()`、`parsePanelScope()` |
| `plugins/maef-desktop-panel/tests/bridge.test.ts` | 16 项（新增越权项目、缺范围文件、非法范围文件、目录来自运行时、嵌套两种注册顺序等） |
| `plugins/maef-desktop-panel/tests/project-resolution.test.ts` | 11 项（含真实 junction/别名正负例） |
| `plugins/maef-desktop-panel/tests/panel-controller.test.ts` | 12 项 |
| `plugins/maef-desktop-panel/tests/boundary.test.ts` | 9 项（窗口源码不得出现目录/项目字面量） |
| `docs/tasks/MAEF-minimal-work-loop-draft.md` | 按 R3/R4/R5 + 口径 1–7 **整体重写** |
| `.sop/docs/design.md`、`.sop/docs/risk.md` | 面板段落与风险行同步为"入参=会话 ID + 人工授权范围 + 嵌套规则" |
| `.sop/reviews/design.md`、`.sop/state.json`、`.sop/tasks.json`、`docs/PROJECT_STATUS.md` | 范围变更登记、状态与账本同步（见 §5） |

---

## 3. 真实验证结果（命令与退出码）

| 命令 | 结果 | 退出码 |
|---|---|---|
| `npm --prefix plugins/maef-desktop-panel run typecheck` | `tsc --noEmit` 无错 | **0** |
| `npm --prefix plugins/maef-desktop-panel run build` | `vite build` 成功，`dist/gui-experimental.cjs` **15.98 kB**（gzip 5.69 kB），13 个模块 | **0** |
| `npm --prefix plugins/maef-desktop-panel run test` | **48 项通过 / 4 个文件**（bridge 16、project-resolution 11、panel-controller 12、boundary 9） | **0** |
| `pnpm run test`（根 vitest，含插件测试） | **160 项通过 / 17 个文件** | **0** |
| `pnpm run test:integration` | **7 项通过 / 3 个文件** | **0** |
| `pnpm run verify` | typecheck → lint → test → security → integration → plugin:typecheck → plugin:build 全部通过 | **0** |
| `python scripts/validate-kit.py` | `schemas_meta_valid 8`、`positive_fixtures 8`、`negative_mutations_rejected 42`、`task_cards 8`、`required_acs 17`、`dependencies acyclic`；`runtime_tests NOT_RUN`、`sop_L4 NOT_RUN`、`human_approvals PENDING` | **0** |
| `python .sop/runtime/sop.py sync --stage L2` | 状态同步完成（L2） | **0** |
| `python .sop/runtime/sop.py audit --stage L2` | `L2 audit 通过` | **0** |
| `python .sop/runtime/sop.py check --stage L2` | `L2 检查通过` | **0** |
| `python .sop/runtime/sop.py guard --stage L2` | `L2 guard 通过` | **0** |
| `python .sop/runtime/sop.py verify` | build / lint / test / security / integration 全跑并自动检查通过 | **0** |

说明：SOP `verify` 跑的是 `build`、`lint`、`test`、`security`、`test:integration`；插件的 typecheck/build 走根 `verify` 脚本，插件的**行为测试**由根 `vitest run` 一并执行（根 `vitest.config.ts` 的 `include` 含 `plugins/**/tests/**/*.test.ts`），所以插件 48 项已经包含在根的 160 项里。

说明：`pnpm` 在 Windows 上会打印一段 `node.exe :` 的 stderr 噪声块（PowerShell 对原生命令 stderr 的包装），**退出码仍为 0**，不是失败。

**计数更正**：本轮实际为 **根 160 项 / 17 个文件**、**插件 48 项 / 4 个文件**。上一轮结果文档写的"139 项 / 17 个文件"与 Codex 评审写的"139/139，16 文件"都是当时那一轮的真实数字；本轮文档只写本轮实测数字。

**测试不能替代的部分**（诚实声明）：
- 纯投影测试**不**替代窗口/IPC 验证——本轮两者都有（`boundary.test.ts` 检查窗口源码，`bridge.test.ts` 以替身主进程驱动真实桥接与访问层）。
- **构建成功 ≠ Desktop 加载成功**：面板 bundle 构建通过，但**未**加载到用户的 OpenCode Desktop。
- 桥接测试用的"应用自己的 OpenCode server"是**替身**（注入 `fetch`/HTTP 替身），不是用户实例；真实实例联动 **NOT_RUN**。

---

## 4. NOT_RUN 与未完成项

1. **Desktop 插件真实加载**：需负责人批准全局插件注册（未做）。`dist/gui-experimental.cjs` 是产物，不入 Git。
2. **真实团队创建的 GUI 验收**：需负责人明确实例与新预算（未做）。
3. **人工授权范围文件在本机实例上的实际效果**：该文件（`~/.maef/panel-scope.json`）**由人写**，助手不代写（自授权）。文件缺失时面板**拒绝一切**——这是设计上的失败关闭，不是缺陷。
4. **OpenCode 2.3.0 消息/权限/取消 API 的任何真实调用**：本轮只做类型/路由/文档核对，运行时语义 NOT_RUN。
5. **回复归属算法的运行时验证**：位置判定无类型级证据，须由第一阶段真实只读演练验证一次。
6. **既有会话盘点**：本轮未查询用户实例（§11.7）。
7. **`packages/maef-orchestrator` 与 `SessionAdapter` 扩展**：本轮**只描述未实现**；属新增 Core 接口与新包，需负责人批准。
8. **B1-S1 验收**：仍 `blocked` / `verification: blocked`（AC-025 GUI 双入口、独立产品 Guardian、L3/L4 与整故事验收未完成）。
9. **持久原生数据库身份**：仍为 `unproven`（BR-08），不外推。
10. **原生会话预算**：既有 9/4 偏差未追认、未修改。

---

## 5. 治理同步（受控写入者：OpenCode 执行者）

- `.sop/docs/design.md`、`.sop/docs/risk.md`：面板段落与风险行改为"入参=会话 ID + 人工授权范围文件 + 精确根优先/最具体根/歧义拒绝"，并补记本轮实测范围与 NOT_RUN。
- `.sop/reviews/design.md`：新增"范围变更登记（2026-11-16，评审修复轮）"，列出正文变更与新 SHA256。
- `.sop/state.json`：`reviews.design` 的 `sha256`/`scope_sha256` 更新为本次登记值，`decision` 追加本次范围变更依据（负责人转交的评审文件，**不是**助手自述）。
- `.sop/tasks.json`：B1-S1 增加本轮清单项与状态说明；**任务状态仍为 `blocked`**，`verification` 仍为 `blocked`。
- `docs/PROJECT_STATUS.md`：追加本轮状态段落（含真实数字与 NOT_RUN）。

**未登记、未发生的事**：acceptance 复核、release 复核、push/发布/部署/生产访问、全局插件注册、整故事验收批准、原生会话预算追认、任何人类对合同草案的批准。

---

## 6. 剩余需负责人决定的事项

1. 是否签发合同草案 §9 的具体任务（`partial`/`failed` 区分）作为第一张真实任务。
2. 真实阶段的实例、目录、provider/model、turn 上限、用量上限与原生 Session 预算批准。
3. 是否批准扩展 `SessionAdapter`（`sendPrompt`/`readMessages`/`cancelSession`）与新建 `packages/maef-orchestrator`。
4. 是否批准对既有原生会话做一次只读盘点。
5. 是否允许注册 Desktop 插件并做真实加载验收。
6. 合同草案是否作为下一次实现包的授权来源。
