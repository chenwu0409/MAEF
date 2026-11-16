# B1 会话绑定：实现与隔离原生实验结果

日期：2026-11-16。执行者：OpenCode（普通 Build 会话，非 MAEF-lab，非历史探针角色）。项目：`F:/projects/MAEF`，分支 `b1-dev`。
授权来源：负责人转交的 `docs/tasks/B1-session-binding-execution.md`（该任务提示本身即本轮实际范围记录）。
本记录是实现与实测的事实记录，**不构成**故事完成、验收、发布或人类批准。

## 1. 结论摘要

- 负责人转发的两项取舍已按原意落实：原生侧保证是**会话绑定**（按创建前落盘的唯一原生会话 ID 精确回读并核对），**不是**持久数据实例身份；本地开发阶段不承诺检测完整 DB 复制/备份还原/历史回滚，该项按要求显式记为未证明。
- 真实原生验证已完成：隔离 OpenCode 2.3.0 实例上 17/17 项检查通过，覆盖创建+回读、重复初始化不增会话、Core 重启与原生运行时重启后按原 ID 重连、重复 ID 创建返回既有记录且不新建、换数据域 404 且不新建。该结论只适用于实际运行的旧脚本版本；脚本在评审修复轮被修改且未重跑。
- 本轮累计原生会话 ID **至少 9 个**（失败轮 4 + 成功轮 4 + 预检 1），超过本轮“整轮累计最多 4 个”的上限；该偏差不追认为已授权，详见第 4 节的更正与偏差记录。
- 持久数据实例身份（copy/restore/rollback）**仍未证明**，根契约与 Adapter 都以 `unproven` 显式表达；不得据此推断“换库可检出”之外的保证，也不得延伸到生产/发布。
- B1-S1 仍为 blocked/blocked：AC-025 双入口一致、独立产品 Guardian、L3/L4 与整故事验收未完成。

## 2. 实现内容（按文件）

| 关注点 | 落点 | 行为 |
|---|---|---|
| 会话 ID 生成 | `packages/maef-core/src/util.ts` `newNativeSessionId()` | `ses_` + 24 位十六进制，随机、不含凭据；每个 intent 生成一次 |
| 落盘 | `packages/maef-core/src/migrations.ts` v2 `session-binding-evidence` | `steps.native_session_id`；`role_bindings` 去掉 `data_instance_id`，改为 `native_project_id`/`native_created_at`/`binding_status`；v1 遗留行迁移为 `unverified` |
| 创建与提交 | `packages/maef-core/src/core.ts` `executeOperation()` | 预生成 ID → 用该 ID 创建 → 与 intent 比对返回记录 → 精确回读 → 原子提交绑定 |
| 未知收敛 | `core.ts` `convergeByReadBack()` | 只按已落盘 ID 回读；存在且一致才算确认，404/异常/不符保持 `reconciliation_required` |
| 对账 | `core.ts` `reconcileInternal()` | 先收敛未确认步骤，再逐个核对角色/目录/顶层/互异/证据状态 |
| 角色映射与目录比较 | `core.ts` `agentForRole()` / `sameDirectory()` / `bindingProblem()` | 角色→原生 agent（`ordinary_agent`→`build`，team 用角色名）；目录两侧 realpath 后比较 |
| 适配器 | `packages/maef-adapter-opencode/src/index.ts` | `POST /api/session` 带调用方 ID；404 回读返回 `null`；`datastoreIdentity` 恒为 `unproven`；不做策略判断 |
| 根契约 | `schemas/control-api.schema.json`、`examples/control-api.json` | `api_version` 1.0.0 → 1.1.0，新增 `datastoreIdentity`、`nativeSessionId`、会话绑定证据字段 |
| 隔离运行时凭据 | `packages/maef-cli/src/client.ts` `readNativeRuntimeConfig()` | `MAEF_OPENCODE_PASSWORD` 存在时完全不读取用户共享服务凭据文件 |
| 隔离实验脚本 | `scripts/b1-session-binding-lab.mjs` | 自建隔离原生实例 + 真实 CLI 链路，产出可复跑证据 |

实现刻意保留的边界：Adapter 只报告原生事实，不做“是否可接受”的判断；Core 不引用原生类型；原生身份字段从不参与绑定可信度判定。

## 3. 隔离原生实验

命令：`node scripts/b1-session-binding-lab.mjs`
证据：`.sop/evidence/b1-session-binding/2026-11-16T08-39-33-849Z-37fcd1.json`（含全部 CLI 命令与退出码、逐条原生请求/响应、检查结论、清理记录）

> 适用范围声明：下列 17 项检查是**实际运行的旧脚本版本**的观察。2026-11-16 的评审修复轮修改了实验脚本（预算闸门、非零退出码、子进程环境白名单、清理结论的真实写法），**该版本未被重跑**，因此 17/17 只证明旧脚本，不认证新脚本；新脚本的控制只用替身与 `--preflight` 验证，详见 `docs/reviews/B1-session-binding-review-fixes-result.md`。

隔离方式（每次实验新建，不复用）：
- 独立 `XDG_DATA_HOME` / `XDG_CONFIG_HOME` / `XDG_STATE_HOME` / `XDG_CACHE_HOME` / `OPENCODE_CONFIG_DIR` / `OPENCODE_DB`；
- 合成密码经 `OPENCODE_PASSWORD` 注入，证据中一律记为 `[REDACTED]`；
- 仅回环 `127.0.0.1` + 随机端口；Core 的 `--allowed-root` 限定在实验目录内的合成项目根；
- 不读写用户日常 OpenCode 配置/服务，未启动、未停止、未提示用户的任何会话；不发送提示词，不调用模型或工具。

| # | 检查 | 结果 |
|---|---|---|
| 1 | 原生运行时报告固定版本 2.3.0 | PASS |
| 2 | simple 初始化把一个 `ses_` ID 随 intent 落盘 | PASS |
| 3 | simple 绑定为 `verified` | PASS |
| 4 | 绑定目录等于注册的项目根 | PASS |
| 5 | team 初始化每角色一个互异 `ses_` ID | PASS |
| 6 | team 三个绑定均为 `verified` | PASS |
| 7 | 重复初始化（不同 request id）不新增原生会话 | PASS（计数 4→4，`reused=true`） |
| 8 | 原生运行时只持有被绑定的 4 个会话 | PASS |
| 9 | Core 重启后进入新的执行代次、同一 store | PASS |
| 10 | 重启后按落盘 ID 重连 simple 会话 | PASS（`problems=[]`） |
| 11 | 重启后按落盘 ID 重连三个 team 会话 | PASS（`problems=[]`，三角色均 verified） |
| 12 | Core 重启不新增原生会话 | PASS（仍为 4） |
| 13 | 原生运行时同端口同数据根重启后仍是同 4 个 ID | PASS |
| 14 | 对重启后的原生运行时对账无问题 | PASS |
| 15 | 重复 ID 创建返回既有记录（agent/title/directory 不变） | PASS |
| 16 | 重复 ID 创建不新增会话 | PASS（仍为 4） |
| 17 | 另一数据域中同一 ID 为 404 且不创建会话 | PASS |

补充上游核验（固定提交 `a6b15d33daf6ab7d35569f6d711fdb630b9f04e7`）：
- `packages/schema/src/session-id.ts`：会话 ID 只要求 `ses` 前缀；
- `packages/core/src/session.ts` `create`：`store.get(sessionID)` 命中即返回既有记录，**不**应用新参数；并发投影冲突时同样由既有记录胜出。这与实验第 15/16 项一致。

## 4. 原生会话计数与清理（2026-11-16 更正）

> 更正依据：`docs/reviews/B1-session-binding-b1cc141-review.md` 的 S1。本节保留原始记录的事实内容，但把累计数从 5 更正为 **至少 9**，并补记偏差原因与防止再发生的控制。原证据文件未删除、未改写。

- 实验体内创建 4 个原生会话：simple 1 + team 3；实验结束时原生实例中的会话数仍为 4。
- 实验前为确认 API 形状做过一次预检，创建 1 个会话 `ses_labprobe0001`，位于一次性数据根 `build/b1-session-binding-lab/probe`，该目录已删除；该 ID 不参与任何 MAEF 绑定。
- **此前漏记：失败轮 `2026-11-16T08-38-19-801Z-7121ab` 已经创建了 4 个原生会话**（simple 1 + team 3），失败发生在“等待 MAEF Core 进程退出”，即创建之后；其证据 `.sop/evidence/b1-session-binding/2026-11-16T08-38-19-801Z-7121ab.failed.json` 的 8 项检查中已含 4 个创建/列表结果。该轮的 4 个 ID：`ses_0bd23b66119ac84ff91f804e`、`ses_826beaf1ca707394a14ef170`、`ses_5734c81046723b5083a2aa8a`、`ses_e69da951bf8ece2e387a05d5`。
- 成功轮 `2026-11-16T08-39-33-849Z-37fcd1` 另有 4 个不同 ID：`ses_8acb4706198aeb4dc1a33eb1`、`ses_eea82257d0f1b8c6f50c7701`、`ses_55d9b116bbdb4de2d9151bd8`、`ses_311c55735253d9ae293bf3a2`。
- 因此**本轮累计原生会话 ID 至少 9 个**（失败轮 4 + 成功轮 4 + 预检 1），而不是本记录原先写的 5，也不是实验末尾列表里的 4。
- 更早一轮（原生身份研究）的探针实际也创建过 1 个原生会话，位于已删除的一次性临时数据根；该轮当时禁止新增原生会话，属范围偏差，如实记录，不追认为已授权（详见 `docs/reviews/B1-native-identity-options-review.md` 第 4 节）。该探针**不计入**上述 9 个。
- 偏差原因（为何失败重试没有继承预算）：本轮实验脚本**没有任何跨运行的会话预算控制**。每次运行都新建自己的数据根并从零开始计数，失败轮与重跑轮彼此不可见；清理删除实验目录也不会退还已发生的创建。因此失败轮已创建的 4 个会话没有进入成功轮的计数，原记录只统计了成功轮与预检。
- 防止再发生的控制（本轮修复轮已实现，见 `docs/reviews/B1-session-binding-review-fixes-result.md`）：
  1. 预算持久化在 `.sop/evidence/b1-session-binding/budget.json`，跨 run-id、跨失败、跨重跑共用；创建意图在第一次原生写入**之前**先占额度，清理不退还；
  2. 额度耗尽、预算文件缺失且无法从既有证据重建、或预算文件损坏时，实验在任何原生写入之前拒绝运行（退出码 3）；
  3. 预算账本已按事实写入 9 条已创建记录，上限 4，因此当前状态下实验必然拒绝；
  4. 该控制只用替身与预检验证，**未重跑原生实验**，也未新增任何原生会话。
- 实验运行之后，实验脚本里“每轮生成的合成密码”写法由固定前缀改为纯随机前缀（`lab-<随机 hex>`），原因是仓库秘密扫描器会把 `scripts/` 下的凭据形状字面量报成风险项。该改动不改变行为，**未重跑实验**，因此本轮原生会话总数不变；该事实也写入证据文件的 `postRunScriptChanges`。
- 清理：只终止本实验启动的进程（Core、原生实例 A、原生实例 B）；实验目录在证据复制后删除，绝对路径记录在证据的 `cleanup.labRootAbsolutePath`。用户日常 OpenCode 服务未被读取、重启或停止。
- **失败轮的实验目录不是被脚本删除的**：该目录由人工通配删除（`Remove-Item build\b1-session-binding-lab\*`）清除，脚本当时在“等待 Core 进程退出”处抛错，未走到删除步骤。失败证据中的 `cleanup` 字段因此不能支持“已清理”的结论；此处如实记录，不补写成功结论。

## 5. 按 R1…R8 更正的既有结论

原提案与接收记录中的过强结论已更正（原文保留，未删除历史）：

| 编号 | 原结论的问题 | 更正后的表述 |
|---|---|---|
| R1 | 把“回读成功”当作原生持久身份 | 回读只证明记录存在且相符；数据实例身份未证明 |
| R2 | 重复 ID 创建按“会冲突”设想 | 实际返回既有记录，不保证冲突也不保证采用新参数 → 必须核对返回对象 |
| R3 | 404 等价于“从未创建” | 404 只说明当前可见数据域未找到；一次 404 不能证明原请求未执行，也不能证明不会晚到创建 |
| R4 | 手写 ID / 把 ID 当凭据 | 随机生成、每个 intent 一次、先落盘、不含凭据、不把不可猜测当鉴权 |
| R5 | 按 ID 排序分页 | 列表按更新时间排序并带游标，不能按 ID 假设顺序 |
| R6 | 文件即身份 | 单个 DB 文件不证明未被复制/还原 |
| R7 | 上游 UUID 可防复制 | 上游 ID 由上游生成，不能证明本地副本唯一 |
| R8 | 断言 Desktop 不可见 / 空 `kv` 表可定论 | 不作此断言；空表只能支持有界结论 |

接收记录 `docs/reviews/B1-S1-B-opencode-receipt.md` 中“Adapter 以 `NATIVE_DATA_IDENTITY_UNAVAILABLE` 失败关闭”的描述已追加更正说明：那是当时的实现状态，本轮按负责人决定改为会话绑定，Adapter 不再伪造身份，只声明 `unproven`。

## 6. 未证明与残余风险

- 持久数据实例身份：完整 DB 复制、备份还原、历史回滚不可检出；同权限攻击者复制/重写原生记录不在本轮防御范围。这是**已知的非保证**，不是待修复缺陷，也不得在生产/发布语境中被引用为能力。
- 一次“未找到”永远不足以判定原创建未执行；因此未知步骤一律保持对账状态，不重建、不删除、不猜测。
- 角色→原生 agent 使用 MAEF 自有命名（`build`/`orchestrator`/`builder`/`guardian`）；本轮不向会话发送提示词，故未验证这些 agent 名在真实提示链路上的行为。
- 同 OS 用户的广泛宿主权限仍是残余风险；会话/权限配置不构成完整隔离。

## 7. 遗留事项与责任人

| 项 | 状态 | 责任人 | 下一步 |
|---|---|---|---|
| AC-025 GUI/CLI 双入口一致 | 未实现 | OpenCode（需单独授权） | 在同一 Core 上建薄 GUI 切片后复跑对账 |
| 独立产品 Guardian 复核 | 未开始 | 项目负责人 | 复核本记录与证据包 |
| L3/L4 阶段推进 | 未运行 | OpenCode | 负责人复核后再申请 |
| 数据实例身份 | 明确未证明 | 项目负责人 | 若将来需要，另立具体要求与决定；本轮不自动延伸 |

## 8. 本轮未做的事

未 push、未发布、未部署、未访问生产；未修改 OpenCode 本体、全局配置或其他仓库；未向任何原生会话发送提示词；未引入模型兜底或 Orchestrator 自主性；未删除用户既有会话或数据；未把本记录当作验收或批准。
