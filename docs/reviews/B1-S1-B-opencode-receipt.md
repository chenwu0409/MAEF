# B1-S1-B OpenCode 接收记录

日期：2026-11-16。执行者：OpenCode（普通 Build 会话，非 MAEF-lab、非历史探针角色）。项目：`F:/projects/MAEF`，分支 `b1-dev`。
授权来源：`docs/handoffs/OPENCODE-B1-S1-B-RESUME-PROMPT.md` 与 `docs/handoffs/B1-S1-B-model-switch-handoff.md`「本次移交给 OpenCode（当前有效）」章节。
本轮范围：接收核验、已有测试复跑、原生身份策略研究、交付接收记录与提案。未新增应用/测试/脚本实现、依赖、真实原生 Session 或全局配置。

## 1. 结论摘要

- 交付基线 `2c70bd0` 与交接文档提交 `3cb63e9` 都是当前 HEAD `3cb63e9` 的祖先，工作区干净；基线到 HEAD 的差异只有文档与 `.sop/state.json`，没有代码漂移。
- 交付证据（`.sop/evidence/20261116T063427-de9d107c/`）存在且内容自洽：60 项测试、4 项集成、构建/lint/安全门通过。日志是交付时事实，其源摘要 `74fdb5e2…` 不覆盖之后新增的交接文档，本记录不把它当作当前全量验证。
- 本轮在当前 HEAD 上独立复跑：`build`/`lint`/`test`(60)/`test:integration`(4)/`security` 全部退出码 0；`sop.py guard --stage L2 --json` 返回 `ready: true`、无阻塞。未安装或升级依赖。
- 原生身份缺口已用只读方式复核并进一步量化：**公开 2.3.0 契约确实没有原生数据实例身份**；但同时确认了两条此前未记录的事实——原生数据存放位置可由调用方通过 `XDG_DATA_HOME` 决定，且 `session.create` 接受调用方指定的 Session ID。因此缺口可以通过设计选择闭合，而不需要伪造身份。
- B1-S1 仍为 `blocked/blocked`；Adapter 的 `NATIVE_DATA_IDENTITY_UNAVAILABLE` 失败关闭行为保留未改。本记录不构成任何故事完成、验收或发布结论。

## 2. 实际基线与工作区核对

| 项 | 交接声明 | 实际核对 | 结论 |
|---|---|---|---|
| 项目目录 | `F:/projects/MAEF` | 一致 | 通过 |
| 分支 | `b1-dev` | `b1-dev` | 通过 |
| HEAD | 不要求等于 `2c70bd0`，允许后续纯文档提交 | `3cb63e971326db860f5435db33639d64a7188c43` | 一致 |
| `git merge-base --is-ancestor 2c70bd0 HEAD` | 要求为祖先 | 退出码 0 | 通过 |
| `git merge-base --is-ancestor 3cb63e9 HEAD` | — | 退出码 0 | 通过 |
| `2c70bd0..HEAD` 差异 | 允许纯文档/同步提交 | 仅 `.sop/state.json`、`AGENTS.md`、`docs/PROJECT_STATUS.md`、两份 handoff 文档 | 通过 |
| 工作区 | 移交时干净；接收以实际为准，不 reset/clean | `git status --short` 无输出 | 通过 |
| 并行写入者 | 需确认旧执行器未继续写入 | 进程枚举中无 MAEF Core、无 `sop.py` runtime、无 MAEF CLI 进程；只有 OpenCode 宿主与无关桌面运行时 | 通过 |

未做 `reset`、`clean`、`checkout`、`stash`，未覆盖任何已有改动。

## 3. 交付证据核对

读取 `.sop/evidence/b1-s1-b/result.json`、`.sop/evidence/20261116T063427-de9d107c/report.json` 及同目录 `build/lint/test/security/integration` 日志：

| 门禁 | 证据记录 | 本轮复跑 | 判定 |
|---|---|---|---|
| build | exit 0 | exit 0 | 一致 |
| lint | exit 0 | exit 0 | 一致 |
| test | 8 文件 / 60 项通过 | 8 文件 / 60 项通过 | 一致 |
| integration | 2 文件 / 4 项通过 | 2 文件 / 4 项通过 | 一致 |
| security | 依赖审计通过、无明显秘密命中 | 同 | 一致 |

本轮复跑命令（合成本地测试，未接触共享 OpenCode 服务，未创建原生 Session）：

```
pnpm run build
pnpm run lint
pnpm run test
pnpm run test:integration
pnpm run security
python .sop/runtime/sop.py guard --stage L2 --json   # {"stage":"L2","ready":true,"blockers":[]}
```

注意两点如实标注：

1. 交付日志中的源摘要 `74fdb5e2ff40a12301b87a51ade25e3b9e99f6e458c37c6c4da920169e04bcb3` 是在交接文档写入前计算的，不能当作当前树的全量指纹；当前全量一致性由本轮复跑与随后的 L2 sync 覆盖。
2. `.sop/evidence/b1-s1-b/` 目录此前只有 `result.json`，没有任何原生创建/重启的原始证据；本轮也没有补做真实原生初始化（见第 5 节），该缺口仍在。

## 4. 原生身份能力研究（只读 + 受控合成探针）

### 4.1 官方来源复核（只读）

| 来源 | 核对结论 |
|---|---|
| `packages/protocol/src/groups/server.ts`（v2.3.0） | `ServerInfo` 只有 `version`、`pid`、`hostname`、`urls`、`paths.tmp`、`capabilities.persistentPty`。**无持久数据实例身份字段。** |
| `packages/protocol/src/groups/session.ts`（v2.3.0） | `session.create` 的 payload 含 `id?: Session.ID`（**调用方可指定 ID**，需以 `ses` 开头）；`session.list`/`session.get` 为只读记录查询；无数据实例身份。 |
| `packages/schema/src/session.ts`（v2.3.0） | `Session.Info` 含 `id`、`projectID`、`agent`、`location`、`time.created`；`SessionID` 约束为以 `ses` 开头。 |
| `packages/core/src/project.ts`（v2.3.0） | project id 来自 git remote / 缓存文件 / root commit / 目录哈希；克隆共享同一 project id；**不是数据库身份**。 |
| `packages/core/src/database/database.ts`（v2.3.0） | 原生数据域是**单个 SQLite 文件**，相对路径挂在全局 data 根下。 |
| `packages/util/src/global.ts`（v2.3.0） | 全局 data 根 = `XDG_DATA_HOME/opencode`；config 根 = `XDG_CONFIG_HOME/opencode`，可用 `OPENCODE_CONFIG_DIR` 覆盖。 |
| `packages/server/src/auth.ts`（v2.3.0） | 服务端为单一密码鉴权，未授权请求被拒。 |

结论与交接一致：**已核验的公开接口不提供本设计所需的持久数据实例身份**；这不等于断言原生内部不存在任何可用标识。

### 4.2 本机二进制与受控合成探针

本机 `opencode --version` = `2.3.0`（与固定版本一致）。`opencode debug paths` 读出：

- 默认安装：data 根 `<user profile>/.local/share/opencode`，db 文件 `<user profile>/.local/share/opencode/opencode.db`。
- 在设置隔离 `XDG_DATA_HOME/XDG_CONFIG_HOME/XDG_STATE_HOME/OPENCODE_CONFIG_DIR` 后：db 文件随之为 `<temp>/…/data/opencode/opencode.db`。**即原生数据存放位置由调用方环境决定，可重定向到调用方拥有的数据域。**

受控探针（全部在一次性临时目录 + 回环端口 + 合成密码内，不接触用户实例、不产生模型调用）观察到：

1. 隔离实例的 `GET /api/info` 仅返回 `version/pid/hostname/urls/paths.tmp/capabilities`——**已安装二进制与公开契约一致，没有数据实例身份**。
2. 隔离实例只创建一个 SQLite 文件；其 `kv` 表为空，`migration` 表只有迁移号——**原生未在静态状态中持久化任何实例身份**。
3. `POST /api/session` 携带调用方指定 ID（`ses_maefprobe…001`）被接受，并作为原生行主键落库（`session_v2.id`），同行含 `project_id`、`directory`、`agent`、`time_created`。
4. `GET /api/session` 列出该记录；project id 为目录哈希，非数据实例 id。
5. **同一数据根重启后该记录仍在**（跨重启持久）。
6. **另一数据根的隔离实例对同一 session id 返回 404**——即“换库/换实例”可由“记录缺失”检出。
7. 探针结束后两个监听进程已停止、两个临时数据根已删除；未在用户实例中创建任何 Session。

这组事实把缺口从“无解”推进为“有三种可选设计，其中至少两种不需要伪造身份”。详见 `docs/plans/B1-native-identity-options.md`。

### 4.3 明确未做/未验证

- 未在用户真实 OpenCode 实例中创建 Session，因此真实 1+3 初始化、真实重启恢复、真实换库故障注入仍未验证。
- 未观测用户正在运行的 background service / Desktop 实例实际使用的数据根（只读了默认安装布局）。
- 未运行模型调用、质量评估、GUI 演示或产品 Guardian 验收。

## 5. 未决与阻塞（原样保留）

- `.sop/tasks.json` 中 B1-S1 = `blocked/blocked`，本轮**未修改**任务状态、验收、release scope 或审批。
- Adapter 仍对 `NATIVE_DATA_IDENTITY_UNAVAILABLE` 失败关闭；创建/读取路径仍以身份为前置条件。本轮**未**放宽该设计。
- 不得再以 URL、端口、PID、hostname、版本、project id 或自写 metadata UUID 充当原生身份——本轮研究没有引入任何此类做法。
- GUI/AC-025、独立产品 Guardian、L3/L4、完整 B1 验收：均未开始。

## 6. 交付物

- `docs/reviews/B1-S1-B-opencode-receipt.md`（本文件）
- `docs/plans/B1-native-identity-options.md`（原生身份方案提案，仅提案，不批准、不实现）
- `.sop/evidence/b1-s1-b/handover-20261116T072125Z-reception.json`（本轮原始事实记录，已脱敏）

交回负责人评审；本轮不进入 GUI/B2，不实现模型兜底或自动 handover。

## 7. 更正说明（2026-11-16，负责人转交决定后追加）

本节是追加记录，**上文第 1、4、5 节保留为当时的历史事实，不删改**。上文描述的是接收当轮的实现状态；此后负责人转交了新的取舍（`docs/tasks/B1-session-binding-execution.md` 第 3 节），实现随之改变。两处需要特别更正：

| 上文位置 | 当时的表述 | 现在的状态（更正后） |
|---|---|---|
| 第 1 节末条、第 5 节第 2 条 | “Adapter 的 `NATIVE_DATA_IDENTITY_UNAVAILABLE` 失败关闭行为保留未改”“Adapter 仍对 `NATIVE_DATA_IDENTITY_UNAVAILABLE` 失败关闭” | 该失败关闭行为**已按负责人决定移除**：原生侧保证改为**会话绑定**（按创建前落盘的唯一原生会话 ID 精确回读并核对角色/目录/顶层关系）。Adapter 不再要求任何“原生持久身份”才能创建，改为在探测结果中显式声明 `datastoreIdentity: { status: "unproven" }`。**仍然没有**任何被当作身份使用的替代标识：URL、端口、PID、hostname、版本、project id、会话 ID 及其 hash 都不参与身份判定。 |
| 第 4.2 节第 6 条 | “另一数据根的隔离实例对同一 session id 返回 404——即‘换库/换实例’可由‘记录缺失’检出” | 更正：404 只说明**当前可见数据域**内没有该记录；一次 404 **不能**证明原创建请求没有执行，也不能证明不会晚到创建。因此换库/还原/回滚的检出能力按负责人决定**明确未证明**，只作为非保证记录（BR-08）。 |

另外更正两点上文的过强推断：

- 第 4.2 节第 3～5 条说明原生数据存放位置可重定向、调用方可指定 Session ID、记录跨重启持久——这些**属实**，但“单个 SQLite 文件”不证明它未被复制/还原，文件身份不等于原生身份。
- 第 4.1 节结论“公开接口不提供本设计所需的持久数据实例身份”**仍然成立且未被推翻**：本轮只是把 B1 的原生侧保证从“持久数据实例身份”收窄为“会话绑定”，并未声称该身份已被证明。

本轮的实现与实测（含 17/17 项隔离原生检查、4 个原生会话）见 `docs/reviews/B1-session-binding-lab-result.md`；证据 `.sop/evidence/b1-session-binding/2026-11-16T08-39-33-849Z-37fcd1.json`。B1-S1 仍为 `blocked/blocked`，本更正不构成验收或批准。
