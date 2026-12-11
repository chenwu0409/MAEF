# B1 薄 GUI 切片与实验工具残留修复结果（b0e8ef4 → 本轮）

日期：2026-11-16。执行者：OpenCode（普通 Build 会话，非 MAEF-lab，非历史探针角色）。项目：`F:/projects/MAEF`，分支 `b1-dev`。
授权来源：负责人转交的评审 `docs/reviews/B1-session-binding-b0e8ef4-review.md`（对 `b0e8ef4` 的两项 P2 实验工具意见）以及负责人明确回复“可以有条件推进下一步：开始准备‘在桌面上看见团队状态’的薄 GUI 切片”。

本记录是实施与验证的事实记录，**不构成**故事完成、验收、发布或人类批准；不代签验收。B1-S1 仍是 `blocked` / `verification: blocked`。

## 1. 本轮边界（先说没做什么）

- **未新增任何原生会话**，**未启动新的原生实验实例**，**未重跑原生 lab**，**未调用原生模型或工具**。
- 本轮原生会话预算剩余额度仍为 **0**，且不可通过换 run-id、换数据根、清理后重跑或“预检”重置；账本 `.sop/evidence/b1-session-binding/budget.json` 记录 **9 个已创建会话 vs 上限 4** 的既有偏差，本轮原样保留，未追认授权。
- 验证只用仓库内的 fake Adapter、可控的真实 MAEF Core（真实 HTTP + SQLite）、实验脚本的替身与 `--preflight` 模式。
- 未 push、未发布、未部署、未访问生产；未做全局插件注册；未进入 B2；未修改 OpenCode 本体、全局配置或其他仓库。

## 2. 实验工具残留修复映射（对应评审的两项 P2）

| 评审项 | 要求 | 落点 | 证明方式 | 状态 |
|---|---|---|---|---|
| **S3（残留）** 删除目录前只做字符串路径比较；自建进程未确认退出也可能删目录 | 删除前必须真正核对磁盘上的路径，并确认本次自建进程全部退出 | `scripts/lib/lab-support.mjs`：`verifyLabRootOnDisk()`（对 `root` → `build` → `build/b1-session-binding-lab` → 本次 run 目录逐级 `lstat`，任一级是符号链接/联接点即拒绝；再比较 `realpath` 必须位于项目根 realpath 之内）、`mayRemoveLabRoot()`（路径未验证或存在未确认退出的自建进程即拒绝删除）；`scripts/b1-session-binding-lab.mjs`：清理前调用两者，结论写入 `cleanup.labRootPathVerification` 与 `cleanup.labRootRemoval.reason` | 替身测试（真实临时目录、真实 junction）：真实目录通过；lab 目录为 junction 时拒绝；父目录为 junction 时拒绝；run-id 不匹配时拒绝；模拟一个未确认退出的自建进程时拒绝删除并给出原因 | 已修复（替身层面）；脚本修订版**未对真实原生运行时跑过** |
| **S1（残留）** 环境变量可替换账本、可抬高上限 | 正常实验不得通过配置换掉账本或抬高上限 | `scripts/lib/lab-support.mjs`：`AUTHORITATIVE_BUDGET_CEILING = 4`（硬编码）、`capBudgetLimit()`、`resolveLabSettings()`（`MAEF_LAB_EVIDENCE_DIR` / `MAEF_LAB_BUDGET_FILE` / `MAEF_LAB_BUDGET_LIMIT` 仅在非原生模式（预检/测试）生效；正常模式固定使用项目内权威证据目录与账本，并把被忽略的覆盖项记录下来）；`scripts/b1-session-binding-lab.mjs`：`readBudgetLedger()` 对声明更大上限的账本在内存中截断到 4（不改写文件），证据中写入 `labSettings`（上限、请求值、是否截断、被忽略的覆盖项、实际路径） | 替身测试：正常模式忽略全部三个环境覆盖项；请求 99 被截断为 4；声明上限 99 的账本在预检中被截断；把脚本复制到临时项目根后以环境覆盖项运行正常模式 → 退出码 3、配置目录**完全未被创建**，拒绝证据写在复制项目的权威目录里 | 已修复（替身层面）；脚本修订版**未对真实原生运行时跑过** |

## 3. 薄 GUI 切片内容

目标：在桌面上看见 MAEF 团队状态。范围限定为**只读视图**，不建会话、不派发任务、不宿主 Core。

### 3.1 共享读模型与渲染器（`packages/maef-gui`，无第三方依赖）

| 文件 | 职责 |
|---|---|
| `src/view-model.ts` | 纯读模型 `buildStatusView()`：把控制 API 已有的 `project` / `operation` / `binding` / `core` 载荷投影成团队状态视图。区分 `not_initialized` / `initializing` / `ready` / `needs_reconciliation` / `failed` / `unknown`；角色状态区分 `bound` / `unverified` / `pending` / `failed` / `unknown`。**未确认的值一律显式标 unknown**，不臆造状态；`recovered` 表示操作由更早的 Core 代次落盘、本次只是重连 |
| `src/render.ts` | 共享渲染器 `renderStatusView()`：项目、模式、状态、操作、代次、角色绑定、问题、错误、未知项 |
| `src/reader.ts` | 只读 Core 读取器：读发现记录 `~/.maef/run/core.json` 与 token 文件；**只发 GET**；请求前校验 `/v1/info` 的 `storeId`/`executionEpoch` 与发现记录一致，不一致即拒绝（陈旧记录不得显示为当前状态）；无 Core 时抛 `CORE_UNAVAILABLE` 而不是给一个空团队 |

### 3.2 GUI/CLI 一致性的实际范围

`maef status --project <id> [--format json|text]`（默认仍是 json）用**同一个读模型 + 同一个渲染器**输出文本。因此**相同输入**渲染出相同文本；集成测试对同一个真实 Core 逐字比对过这一点。

但两者的**取数路径不同**：CLI 走自己的控制客户端（`@maef/core` 的发现记录 + 令牌），桌面面板走它自己的只读读取器。因此这只保证渲染一致，不保证两处读到的数据在任意时刻都相同（Core 状态变化、发现记录陈旧等都会让两者看到不同事实）。本文件此处原先写的“在结构上不可能漂移”超出了证据能支持的范围，已按 2026-11-16 复审意见改正。

### 3.3 桌面面板插件（`plugins/maef-desktop-panel`）

- 独立 npm 包，**不进 pnpm 工作区**（避免把 GUI 依赖混进主仓依赖锁）；自带 `package-lock.json`。
- Solid JSX + `@opencode/plugin/gui` 2.3.0，使用官方 `gui()` vite 插件构建，产物 `dist/gui-experimental.cjs`（约 9.7 kB；`solid-js`、`@opencode/plugin/gui`、`node:*` 保持 external）。`dist/` 是产物目录，不入 Git。
- 面板只读：不宿主 Core、不建 Session、不派发任务、不写库、不改全局配置。Core token 只在读取器内部用于回环请求，不进 UI、不进日志。
  （2026-11-16 复审后已修订：凭据读取与全部 HTTP 已移到**主进程**，窗口只经受限 Ipc 拿当前项目的脱敏状态，详见 `docs/reviews/B1-gui-boundary-fix-result.md`。本节保留为当时切片的事实记录。）
- 面板显示：当前项目与模式、普通 Agent 或三个角色的会话绑定、初始化中/恢复/待对账/错误状态。

## 4. 命令、退出码与实际数

| 命令 | 退出码 | 实际结果 |
|---|---|---|
| `pnpm run typecheck` | 0 | `tsc -b tsconfig.build.json --force` 通过（含新的 `packages/maef-gui`） |
| `pnpm run lint` | 0 | `eslint packages tests --max-warnings 0` 通过 |
| `pnpm run test` | 0 | **111 项通过 / 13 个文件**（上一轮 88 项 / 11 个文件；本轮新增 23 项：GUI 读模型 11 项、实验工具残留 9 项、GUI/CLI 一致性 3 项） |
| `pnpm run security` | 0 | 依赖审计通过；无明显密钥形态命中（测试用 token 已改为 `synthetic-gui-token` 以满足安全闸门） |
| `pnpm run test:integration` | 0 | **7 项通过 / 3 个文件**（新增 `tests/integration/gui-parity.test.ts` 3 项） |
| `pnpm run verify` | 0 | typecheck + lint + test + security + integration 全跑通过 |
| `python scripts/validate-kit.py` | 0 | 8 schema / 8 正例 / 42 反例 / 8 任务 / 17 required AC |
| `npm run build`（`plugins/maef-desktop-panel`） | 0 | `dist/gui-experimental.cjs` 构建通过（约 9.70 kB） |
| `python .sop/runtime/sop.py doctor` | 0 | 环境前置诊断通过 |
| `python .sop/runtime/sop.py sync --stage L2` | 0 | 正文变更后重新同步 |
| `python .sop/runtime/sop.py audit --stage L2` | 0 | L2 audit 通过 |
| `python .sop/runtime/sop.py check --stage L2` | 0 | 设计复核范围重新登记后通过 |
| `python .sop/runtime/sop.py guard --stage L2` | 0 | 无阻塞项（B1-S1 本身仍为 blocked/blocked） |
| `python .sop/runtime/sop.py verify` | 0 | 固定 SOP 全量验证通过（build/lint/test/security/integration 全跑） |

测试数量口径：上一轮 88 项（11 个文件）；本轮新增 **23 项**——GUI 读模型与渲染器 11 项（`packages/maef-gui/tests/view-model.test.ts`，全部用合成数据）、实验工具残留 9 项（`tests/lab/lab-tooling.test.ts`，真实临时目录与真实 junction、模拟未退出进程、声明更高上限的账本、被忽略的环境覆盖）、GUI/CLI 一致性 3 项（`tests/integration/gui-parity.test.ts`，对同一个真实 Core 比对面板读取器与 `maef status --format text` 的文本逐字一致）。合计 **111 项**。未删除任何既有测试以迁就旧数量。

## 5. 证据路径

| 路径 | 内容 |
|---|---|
| `packages/maef-gui/src/{view-model,reader,render,index}.ts` | 共享读模型、只读 Core 读取器、共享渲染器 |
| `packages/maef-gui/tests/view-model.test.ts` | 11 项合成数据测试（团队/简单模式、初始化中、失败、待对账、未回读绑定、未初始化、恢复、原生数据身份未证明、渲染确定性） |
| `tests/integration/gui-parity.test.ts` | 3 项：团队模式与简单模式的 GUI/CLI 文本逐字一致；无 Core 时拒绝读取 |
| `plugins/maef-desktop-panel/src/gui.tsx` | 桌面面板（只读） |
| `tests/lab/lab-tooling.test.ts` | 实验工具替身测试共 20 项（含本轮新增 9 项） |
| `scripts/lib/lab-support.mjs` | `AUTHORITATIVE_BUDGET_CEILING`、`capBudgetLimit`、`resolveLabSettings`、`verifyLabRootOnDisk`、`mayRemoveLabRoot` |
| `scripts/b1-session-binding-lab.mjs` | 使用上述保护；证据新增 `labSettings` 与 `cleanup.labRootPathVerification` |
| `.sop/evidence/b1-session-binding/budget.json` | 权威预算账本（上限 4，已创建 9，偏差保留） |
| `.sop/evidence/latest.json` | 固定 SOP `verify` 的真实输出 |

## 6. 未运行与未证明（NOT_RUN）

1. **面板未加载到用户的 OpenCode Desktop**：加载需要全局插件注册，属负责人授权范围，本轮未做，故面板的实际呈现效果**未被见证**。
2. **真实团队创建的 GUI 验收未运行**：需要负责人明确实例与新的原生会话预算；本轮只用合成数据与可控 Core 验证。
3. **修订后的实验脚本未对真实原生运行时跑过**：本轮的两项实验工具保护只在替身/预检层面被证明。
4. **持久数据实例身份仍明确未证明**（BR-08）：完整 DB 复制/备份还原/历史回滚不可检出，不得延伸到生产/发布。
5. **B1-S1 仍未完成**：AC-025 双入口一致（面板侧未见证）、独立产品 Guardian 复核、L3/L4 与整故事验收均未完成；B1-S1 保持 `blocked`/`blocked`，未标记为整故事完成。

## 7. HEAD 与工作区

本轮改动构成一个本地提交序列（实现 → `gov:` 范围登记 → `chore(sop): sync L2 state`），全部位于分支 `b1-dev`，**未 push**。提交哈希与提交后的工作区状态见本轮交付消息。

未创建标签、未改写历史、未 reset/clean；上一轮提交 `b0e8ef4` 及其证据原样保留。

## 8. 本轮明确未做

未 push、未发布、未部署、未访问生产；未做全局插件注册；未新增原生会话、未重跑原生实验、未调用原生模型或工具；未修改 OpenCode 本体与全局配置；未删除或改写旧证据与旧记录；未修改固定 SOP runtime 与 gates；未代签验收、未把 B1-S1 标成整故事完成、未进入 B2。
