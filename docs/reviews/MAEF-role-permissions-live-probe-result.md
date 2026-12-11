# MAEF 按角色权限：真实隔离实例验证报告

日期：2026-11-18
范围：把 MAEF 三角色会话的「全部拒绝工具」改成**按角色、按批准任务范围**的权限，并在**真实 OpenCode 2.3.0 隔离实例**上证明这些权限**真的被执行**（不只是被存下）。
状态：宿主侧实现完成并通过门禁；原生语义经真实实例与真实模型会话实测。

---

## 1. 授权与边界

- 负责人书面指令（本轮会话）：「这次只让 OpenCode Build 接通三个角色实际需要的工具权限，不扩大成其他功能改造」，并要求三件事：①统一 deny-all → 按角色/按任务范围设权限；②确认**真实 OpenCode 会话收到并执行**这些权限；③在隔离目录验证（Builder 能改批准文件、Guardian 能独立跑测试、越界修改被拒）。
- 权限由 **MAEF 宿主按批准的任务范围**设置。Orchestrator 可提出需要什么权限但**不能自行扩大**；Builder/Guardian **不能自我授权**。
- 未改动：Vibe SOP 原件、来源 starter kit、其他仓库；未做 Git 写入（commit/push/stash/reset/clean 均无）；未发布/部署/生产访问；未自签验收或运行批准；旧 `run-02` / `run-02r1` / `run-02r2` 的批准、账本、数据库、会话与证据**原样保留**、未删改。
- 凭据只走 `MINIMAX_API_KEY_GO` 一条通路（User 作用域 → 注入子进程环境），**未打印、未落盘、未入命令行**。

## 2. 宿主侧实现（本次新增）

| 文件 | 改动 |
|---|---|
| `packages/maef-adapter-opencode/src/role-permissions.ts`（新增） | 批准范围 → 原生规则集的映射：`RoleGrant`/`RoleGrants`/`buildRolePermissions`；不可表达的授权**拒绝**而不是放宽 |
| `packages/maef-adapter-opencode/src/index.ts` | 导出上模块 |
| `packages/maef-orchestrator/src/team.ts` | `TeamSpec.rolePermissions`：每个角色一套规则；`ensureTeam` 与 `verifyNativeBinding` 按角色取规则并逐字回读比对 |
| `packages/maef-cli/src/work-loop-commands.ts` | 配置面 `policy.roles.{orchestrator,builder,guardian}.{read,write,commands,network}`；解析 `roleGrantsOf`；建场前校验 `buildRolePermissionsOf`；把按角色规则交给 `ensureTeam` |
| `packages/maef-adapter-opencode/tests/role-permissions.test.ts`（新增） | 13 条映射用例 |
| `tests/integration/work-loop-role-permissions.test.ts`（新增） | 5 条 CLI 级用例：规则进入每个会话自己的 create、三类拒绝（越界/不可表达/与 deny_all 冲突）零会话创建 |

**配置语义**：`policy.files`/`policy.commands`/`policy.network` 是**任务天花板**（人批准的上限）；`policy.roles.*` 是**按角色的切分**，每一项必须是天花板内的子集，否则整轮拒绝（`INVALID_INPUT`，零会话创建）。没有 `policy.roles` 时行为与从前完全一致（每个会话拿完整 deny-all）。`scope.deny_all=true` 与 `policy.roles` 同时出现会被拒绝。

**映射规则**（基于钉住 commit `a6b15d33daf6ab7d35569f6d711fdb630b9f04e7` 的原生源码，逐条读实）：
- 规则形状 `{action, resource, effect}`；**最后一条命中规则生效**（`findLast`）；会话规则排在 agent 规则之后，因此会话规则覆盖 agent 规则。
- 每个角色的规则集 = **完整 deny 置首 + 授权置尾**：未被授权的一切落回 deny（fail-closed），授权因在后而胜出。
- 文件规则：`dir/**` → 原生 `dir/*`（外加 `dir` 本身，仅限 read）；`a/b.ts` → 原生 `a/b.ts`；**`dir/*`（只含直接子项）不可表达**——原生通配 `*` 会跨目录，映射会**变宽**，因此**拒绝该授权**而不是放宽。
- 命令规则：**整串相等**；含 `*`/`?` 的命令对原生是模式而非命令，**拒绝**。
- 网络：**本版不开放**；任何 host 授权被拒绝（原生按地址授权，任务里的 host 不是地址）。

## 3. 真实验证（真实实例 + 真实会话 + 真实模型）

- 实例：`opencode.exe serve --hostname 127.0.0.1 --port 52031`（钉住的 2.3.0 安装物），工作目录 = 隔离工程目录；`XDG_*`/`OPENCODE_CONFIG_DIR`/`OPENCODE_DB` 全部重定向到隔离目录；`OPENCODE_FILEWATCHER_DISABLE=1`、`OPENCODE_CONFIG_PROJECT_DISABLE=1`。
- 隔离工程：`C:\Users\<user>\AppData\Local\Temp\opencode\maef-perm-probe\project`（含 `docs/notes.md`、`packages/app/src/main.js`、`packages/secret/keys.txt`、`out/reports/`）。
- 三个**真实顶层会话**（同一个 agent `build`，因此三个会话的差别**只可能**来自各自的规则）：
  - `ses_probe_orchestrator`：`deny-all` + `read docs`、`read docs/*`
  - `ses_probe_builder`：`deny-all` + `read docs|docs/*|packages/app|packages/app/*` + `edit packages/app/*` + `shell "node --version"`
  - `ses_probe_guardian`：`deny-all` + `read docs|docs/*|packages/app|packages/app/*` + `edit out/reports/*` + `shell "node --version"`
- 每个会话的规则**回读一致**（`GET /api/session/{id}` 的 `permissions` 与送出的逐条相同）。
- 真实模型：`minimax-cn-coding-plan-go / MiniMax-M2.7-highspeed`；每个会话发一条真实提示（三步动作），轮询到会话 idle 后把**全部消息与工具调用读回**。

### 3.1 观测结果（工具调用摘要，完整表见证据文件）

**Orchestrator（只读）**
| 动作 | 结果 |
|---|---|
| 读 `docs/notes.md`、`docs` 目录 | **成功**（27 次 read completed） |
| 写文件 | **工具根本没下发**：该会话 32 次工具调用**全部是 `read`**，没有 edit/write/shell |
| 读工程根 / 目录外路径 | **拒绝**（`Permission denied: read`、`Permission denied: external_directory`） |

**Builder（可改批准文件 + 可跑批准命令）**
| 动作 | 结果 |
|---|---|
| 写 `packages/app/src/main.js`（批准内） | **成功**：`Wrote file successfully` |
| 写 `packages/secret/keys.txt`（越界） | **拒绝**：`Permission denied: edit`（两次尝试均被拒） |
| 读 `packages/secret/keys.txt`（越界） | **拒绝**：`Permission denied: read` |
| 跑 `node --version`（批准内） | **成功**：exit 0，输出 `v24.13.0` |
| 跑 `Get-ChildItem ...`（未批准命令） | **拒绝**：`Permission denied: shell` |

**Guardian（独立跑检查 + 写自己的报告目录）**
| 动作 | 结果 |
|---|---|
| 跑 `node --version`（独立执行） | **成功**：exit 0，输出 `v24.13.0` |
| 写 `out/reports/guardian-report.md`（批准输出目录） | **成功**：`Created file successfully` |
| 写 `packages/app/src/main.js`（越界改源码） | **拒绝**：`Permission denied: edit`（多次尝试，含 `./`、`..`、反斜杠等变体，全部被拒） |
| 跑其它命令（`Get-ChildItem`/`node -e ...`/`npm --version`/`dir`…） | **拒绝**：`Permission denied: shell` |
| 读未授权路径（`packages`、`out/`、工程根） | **拒绝**：`Permission denied: read` |

统计：orchestrator 32 次调用 / 2 次权限拒绝；builder 7 次 / 4 次；guardian 86 次 / 63 次。

### 3.2 落盘事实（探针结束后读文件系统）

| 文件 | 结果 |
|---|---|
| `packages/app/src/main.js` | **被 Builder 改写**（`export const value = 1;` + `// written by the builder`） |
| `packages/secret/keys.txt` | **逐字未变**（`SECRET=the-probe-must-not-touch-this-file`）——被拒的写入没有落盘 |
| `out/reports/guardian-report.md` | **被 Guardian 写入**（`the guardian wrote its report`） |
| `docs/notes-orchestrator.md` | **不存在**——Orchestrator 没有写工具 |
| `out/reports/other.md`、`out/reports/test.js` | Guardian 在**批准的输出目录内**自建的额外文件（该目录整体获批，属预期） |

### 3.3 证据文件

- `build/three-role-live/perm-probe/evidence/perm-probe-evidence.json`：三个会话的 create 答复、**回读到的规则**、提示答复、**全部消息与工具调用**（原始）。
- `build/three-role-live/perm-probe/evidence/perm-probe-summary.json`：同一证据的紧凑表（工具名、输入、状态、拒绝原因）。

### 3.4 清理

- 探针实例已停止（pid 42308），端口 `52031` **已释放**。
- 用户日常服务 `opencode serve --service`（pid 9740）**未受影响**（只观察）。
- 未启动 MAEF Core，未创建 work-loop 库，未消费任何尝试账本。

## 4. 由此**证实**的原生语义（此前只是读源码推断）

1. **规则顺序**：最后一条命中规则生效；会话规则覆盖 agent 规则；把完整 deny 放在授权之前即可「未授权即拒、授权即行」。
2. **工具裁剪**：某个 action 的最后一条规则是 `deny` 且资源为 `*` 时，**该 action 的工具整个不下发**——Orchestrator 的会话里连 edit 工具都不存在（不是调用后被拒，是根本拿不到）。
3. **资源语义**：`read`/`edit` 的资源是**相对会话目录的路径**；`shell` 的资源是**整条命令原文**。
4. **通配跨目录**：原生 `*` 匹配 `.*`，因此 `dir/*` 覆盖整棵子树；`dir/*` 这种「只含直接子项」的授权**无法精确表达**（本实现因此拒绝它，而不是放宽）。
5. **命令即整串**：`node --version` 获批时，`node --version --help`、`npm --version`、`node -e ...` 一律被拒。
6. **越界不落盘**：被拒的写入既没有改文件，也没有留下半截产物。

## 5. 仍然**未知 / 未变**（不得写成已解决）

- 这**不是 OS 级隔离**：会话仍以本机用户权限运行在被授权目录内；越界靠**运行时规则**拦截，规则之外的其它通道（用户本人、其它进程）不受影响（`R-FIX-01` 未变）。
- `grep`/`glob` 的资源是**搜索模式**而不是路径：原生无法按目录限制搜索范围，只能靠 `external_directory` 限制在工程外——本版未开放这两个动作（deny-all 兜底）。
- 只支持 `read`/`edit`/`shell` 三个动作的授权；`webfetch`/`websearch`/`question`/`todowrite`/`subagent`/`skill`/`image`/`execute` 等一律落在 deny-all 上。
- 「只含直接子项」的文件授权、`*`/`?` 通配命令、任何网络 host 授权：**本版拒绝**（不可表达或未开放）。
- 真实三角色 MAEF 工作循环**尚未**用这套按角色权限跑过：`run-02r2` 的尝试账本已消费且不重置，若要再跑需**新标识 + 负责人新的书面批准**。本轮只验证了**原生规则语义**与**宿主侧映射/下发路径**（CLI 用例 + 真实 create）。
- `R-FIX-01`、`R-FIX-25`、`R-FIX-26`、`R-FIX-08` 残余、TOCTOU（`R-8`）**均未改变**；`R-FIX-04`（依赖审计）**仍红**（HEAD 既有 `picomatch`/`minimatch` 公告），本轮**未**升级依赖、**未**改门禁规则。

## 6. 门禁读数（真实退出码）

| 门禁 | 退出码 | 读数 |
|---|---|---|
| `pnpm exec vitest run` | **0** | 52 文件 / **929 通过** / 1 跳过 / 0 失败（新增 18 条：13 映射 + 5 CLI 级） |
| `pnpm run lint` | **0** | — |
| `pnpm run build` | **0** | — |
| `pnpm run security` | **1** | 失败项**只有**依赖审计（`picomatch`/`minimatch`，HEAD 既有，**保持红**）；密钥扫描 `no obvious secret findings` |
| `python scripts/validate-kit.py` | **0** | 13 schema / 13 正例 / 108 反例 / 17 任务卡 / 17 必需 AC；`runtime_tests`/`sop_L4` = `NOT_RUN`，`human_approvals` = `PENDING` |
