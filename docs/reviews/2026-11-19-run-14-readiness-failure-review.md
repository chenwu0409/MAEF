# run-14 真实回合失败复核报告（就绪闸门 `MAEFRUN-RDY-001`）

- 日期：2026-11-19
- 复核者：本助手（需求/规格/证据侧；**不是**产品 Guardian 验收，**不是**负责人人工验收）
- 对象：`maef work-loop run` 的第一次真实回合（run-14）
- 结论：**run-14 失败，没有跑完三角色闭环。** 失败点与根因已定位并由实测复现；修复已派工。
- 本报告**不**构成故事完成、验收、发布或人类批准；不代签验收。

## 1. 本轮事实（一句话）

**run-14 在 `start_instance` 之后、就绪闸门这一步失败并退出（exit 1）**：隔离实例在 10 分钟内没有报出已批准的模型 `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed`，因为**运行器从未把 provider 配置复制进隔离实例的配置目录**——实例启动时模型目录里只有 `opencode` 一个 provider，**根本不认识 minimax**。

**凭据不是原因**：证据里 `read_credential` 步骤是 `ok: true`。

## 2. 产物清单（具体文件）

| 产物 | 路径 | 说明 |
|---|---|---|
| 证据（失败记录） | `build/three-role-live/run-14/evidence/run-14-execution-2026-11-19T12-13-30-746Z.json` | 21568 字节；`ok: false`；`failure.code = MAEFRUN-RDY-001`；`failure.type = ReadinessError`；`failure.step = start_instance` |
| 轮次说明书 | `build/three-role-live/run-14/spec/round-spec.json` | 12427 字节；`run_id = "run-14"`；`provider.id = minimax-cn-coding-plan-go`；`provider.model = MiniMax-M2.7-highspeed`；`provider.credential_env = MINIMAX_API_KEY_GO` |
| 隔离实例的 provider 配置（材料） | `build/three-role-live/run-14/instance-config/opencode.json` | 388 字节；`"apiKey": "{env:MINIMAX_API_KEY_GO}"`（env 形式，**不含真实 Key**） |
| 宿主配置 | `build/three-role-live/run-14/config/work-loop.config.json` | 30787 字节；`provider_config_path` 指向 `…/maef-run-14/instance-data/config/opencode/opencode.json` |
| 任务书 | `build/three-role-live/run-14/tasks/task-input.md` | 17665 字节；`check_task_length` 通过（10201 字符） |
| 执行计划 | `build/three-role-live/run-14/plan/run-14-execution-plan.md` | 9454 字节 |
| 批准记录 | `docs/approvals/2026-11-19-run-14-owner-approval.json` | `scope = "run-14"`；绑定摘要 `c637ed4cac676649e060a07525a10936253fa115311a23d586ec5665e658d48f`；`self_signed = false` |
| 尝试账本（已消费） | `C:\Users\<user>\AppData\Local\Temp\opencode\maef-run-14\attempt-ledger\run-14-attempt.json` | `reserved_at = 2026-11-19T12:03:26.132Z`；**run-14 的一次尝试已用掉，不能重跑** |
| 取证探针（仓库外） | `C:\Users\<user>\AppData\Local\Temp\opencode\maef-run-14-e2e\` | `probe-readiness.mjs`（A/B 实测）、`post-run-review.ts`、`baseline-before-run.json`、`post-run-review.json` |
| 隔离实例数据 | `C:\Users\<user>\AppData\Local\Temp\opencode\maef-run-14\instance-data\` | `config/opencode/` **为空**（这是根因的现场）；`opencode.db` 13.5 MB；日志 2382 字节 |

## 3. 失败链（按证据顺序，不推测）

证据文件里的 22 个步骤，前 21 个 `ok: true`、第 22 个 `export_dumps` `ok: false`。关键步骤：

| 步骤 | ok | 说明 |
|---|---|---|
| `read_spec` | ✔ | run-14 的 spec 合契约 |
| `package_digest` | ✔ | `c637ed4cac67…` |
| `read_approval` | ✔ | 批准记录绑定到该摘要 |
| `verify_installation` | ✔ | opencode 二进制摘要匹配 |
| `check_task_length` | ✔ | 任务书 10201 字符 |
| **`read_credential`** | **✔** | **`MINIMAX_API_KEY_GO` 存在**（凭据闸门通过） |
| `check_attempt` | ✔ | 尝试未用过 |
| `check_ports` | ✔ | 52290 / 52390 空闲 |
| `check_ownership` | ✔ | 没有更早的轮次占用目标 |
| `reserve_attempt` | ✔ | 尝试先预留再开跑 |
| `hold_instruction_file` | ✔ | AGENTS.md 暂存（摘要 `51080ea9198b`） |
| `check_instance_env` | ✔ | 实例环境无用户条目 |
| **`start_instance`** | ✔ | 实例起来（进程 42056） |
| **（就绪闸门）** | **✘** | **抛 `ReadinessError`，码 `MAEFRUN-RDY-001`**——注意：**就绪闸门没有留下自己的 step 记录**，它在 `start_instance` 之后、下一条 step 之前抛出 |
| `restore_instruction_file` | ✔ | AGENTS.md 已放回 |
| `stop_instance` | ✔ | 进程确认退出 |
| `verify_core_port` / `verify_instance_port` | ✔ | 52390 / 52290 已释放 |
| `verify_write_face` | ✔ | 写面变更 **0 个文件** |
| `verify_scope` | ✔ | 越界 **0** |
| `write_evidence` | ✔ | 证据已写 |
| `export_dumps` | ✘ | 「账本不存在」——因为回合没进到建账本那一步（**这是结果，不是另一个缺陷**） |

运行时时间：实例 `2026-11-19T12:03:26.563Z` 启动，证据 `started_at = ended_at = 2026-11-19T12:13:30.746Z`（= 闸门等满 `request_timeout_ms = 600000` 的那一刻）。

## 4. 根因（已实测复现，不是推测）

### 4.1 代码缺口（三处，精确到行）

| 文件:行 | 事实 |
|---|---|
| `packages/maef-runner/src/run.ts:285-305` | `runPhasesOfRound()` 给实例进程设了 `OPENCODE_CONFIG_DIR = join(paths.instanceDataDir, "config", "opencode")`、`XDG_CONFIG_HOME = join(paths.instanceDataDir, "config")`，**但没有把 provider 配置复制进去**。 |
| `packages/maef-runner/src/round-spec.ts:257` | `providerConfigSource: resolve(spec.materials.instance_config)` —— **路径已经解析出来了，但没有任何代码用它**。 |
| `packages/maef-runner/src/lib/workspace.ts:434` | `copyFileSync(providerConfigSource, join(instanceConfigDir, "opencode.json"))` —— **复制逻辑存在**，但在 `prepareWorkspace()`（同文件 `:387`）里，而 `prepareWorkspace()` **只被旧测试 `tests/three-role-run-02/run-02-runner.test.ts` 调用**，生产路径从不调用它。 |

### 4.2 现场证据

`C:\Users\<user>\AppData\Local\Temp\opencode\maef-run-14\instance-data\config\opencode\` —— **目录存在，文件为空**。
（旁证：实例日志 `opencode.log` 里只有 1 个 `provider.updated` 与 1 个 `model.updated` 事件，且 `event.data={}`；模型目录里从未出现过 minimax。）

### 4.3 A/B 实测（真实 opencode 实例，同一套 env / 端口 / 认证 / 查询 URL）

探针：`C:\Users\<user>\AppData\Local\Temp\opencode\maef-run-14-e2e\probe-readiness.mjs`（只读仓库，只用临时目录）。

| 变体 | 实例配置目录内容 | 查询 `/api/model?location[directory]=…` 的结果 |
|---|---|---|
| **A** | 有 `opencode.json`（= run-14 的 `instance-config/opencode.json`） | `status=200`，第 **1** 次尝试即返回 `{"providerID":"minimax-cn-coding-plan-go","id":"MiniMax-M2.7-highspeed","status":"active","enabled":true}`；全部 provider：`opencode, minimax-cn-coding-plan-go` |
| **B** | **空**（= run-14 的实际状态） | `status=200`，但全部 provider 只有 **`opencode`**；**没有任何 minimax 条目** ⇒ 就绪闸门必然等满 10 分钟 |

结论：**配置在 ⇒ 闸门秒过；配置不在 ⇒ 闸门必败。** 根因唯一。

## 5. 凭据纪律（本轮的证明）

- Key 来源：**用户级环境变量** `MINIMAX_API_KEY_GO`；由 PowerShell `[Environment]::GetEnvironmentVariable("MINIMAX_API_KEY_GO","User")` 读出注入进程；**长度 125，值从未打印、从未落盘**。
- 仓库内只出现**变量名**：`build/three-role-live/run-14/instance-config/opencode.json` 里是 `"apiKey": "{env:MINIMAX_API_KEY_GO}"`。
- 证据文件的 `read_credential` 步骤 `ok: true` ⇒ **凭据闸门通过，失败与 Key 无关**。
- 后置扫描的 3 处「秘密命中」经逐行核对是 **sha256 摘要误报**：`package_digest`（第 23 行）、`native_binary_sha256`（第 52 行）、`instruction_file_sha256`（第 307 行），不是凭据。

## 6. 后置机械复核（四项，全部已跑）

`C:\Users\<user>\AppData\Local\Temp\opencode\maef-run-14-e2e\post-run-review.ts`（基线在**开跑前**固化，2073 条 path+mtime+size+sha256）：

| 项 | 结果 |
|---|---|
| 仓库被改动的已跟踪文件 | **0** |
| 新增文件 | 2：`build/three-role-live/run-14/evidence/run-14-execution-….json`（写面内）、`docs/plans/2026-11-19-web-panel-parity.md`（**写面外**，但 mtime 20:25:55，**晚于回合结束的 20:13:30**，不在回合存活窗口内） |
| 消失的文件 | 0 |
| 写面外改动 | 1（即上面那个规格文档，且不在回合存活窗口内） |
| 秘密命中 | 3，**全部为 sha256 摘要误报**（见 §5） |
| 含 U+FFFD 替换字符的文件 | **0** |

**回合存活窗口（R-FIX-47）遵守情况**：回合存活期间（20:03:26 – 20:13:30）宿主**未写仓库**（被改动文件 0）。回合结束后才写的规格文档不违反该规则。

## 7. 退出码与命令判据复跑

| 命令 | 期望 | 实测 | 说明 |
|---|---|---|---|
| `work-loop plan`（run-14 原 spec） | 0 | **3** | **正确**：run-14 的一次尝试已在账本消费，`MAEFRUN-LED-003`「the one attempt of this round was already reserved; the round is not run twice」——不是回归 |
| `work-loop plan`（篡改 `limits.budget` 的 spec） | 3 | **3** | 摘要变为 `ee08fd70…`，`MAEFRUN-APR-003`「the approval record was written for other materials of the run」 |
| `work-loop resume`（无 `--note`） | 3 | **3** | `MAEFRUN-RSM-001`「a resume needs the words of the owner」——由**运行器**拒绝（3）而非 CLI 用法错误（2），边界未挪位 |
| `work-loop plan`（缺参） | 2 | **2** | CLI 用法错误「--spec and --approval are required」 |

测试与校验：

| 检查 | 结果 |
|---|---|
| `npx vitest run packages/maef-cli` | **5 文件 / 99 例全绿** |
| `npx vitest run packages/maef-runner` | **14 文件 / 57 例全绿**（含新增 `fix-5-provider-config.test.ts` 3 例） |
| `python scripts/validate-kit.py` | **exit 0**（14 schema / 14 正例 / 118 反例 / 27 卡片） |

## 8. 本轮**没有**证明的事（不粉饰）

- **run-14 没有跑完三角色闭环**：真实带工具的完整轮次仍是 **0 轮**。
- **`resume` 的端到端路径仍未真实验证**（`GAP-11-2` 仍开）：resume 要求账本里的轮次处于 `paused`，而 run-14 从未进入 paused。
- **退出码 1（未完成）仍无实测**：本次 exit 1 来自失败，但**不是**「已开始、未完成」的语义路径。
- **`R-FIX-50`…`R-FIX-53` 未修**。
- **全仓 `vitest run` 仍红**：唯一失败＝`plugins/maef-desktop-panel/tests/boundary.test.ts` 的过时断言（改动前就存在的遗留失败；已由本轮插件改造派工一并修）。
- **B/C/D 的产物字节级审计仍未做**（D4）。
- **真实 Desktop 目视（D6）仍未做**：前置＝先构建 `plugins/maef-desktop-panel/dist/` 再重启 Desktop。
- **修复只经过替身与测试层验证**：修完后必须**再跑一个真实轮次**（run-15）才能证明就绪闸门被跨过。

## 9. 后续动作（本轮已派工）

1. **修运行器**：在生产路径上把 provider 配置装进隔离实例的配置目录（独占语义：内容不同 ⇒ 拒绝，不覆盖；内容相同 ⇒ 已就位），加 `install_provider_config` 步骤记录与回归测试。
2. **开 run-15**：run-14 的一次尝试已消费，**不能重跑**；需要新的 spec/材料/批准记录后再跑一次真实回合，才能证明闸门被跨过。
3. **面板对齐**：见 `docs/plans/2026-11-19-web-panel-parity.md`（24 条差异、轮次下拉框的完整方案、逐条验收判据）。

## 10. 本轮边界

- 真实回合 **1 次**（run-14，失败）；真实带工具完整闭环 **0 轮**。
- 仓库写入：仅新增 `docs/plans/2026-11-19-web-panel-parity.md`（**回合结束后**写）；未改任何产品/插件/测试/schema 代码（本轮只派工，未由本助手落笔）。
- Git 写入 **0**；发布/部署/生产访问 **0**；桌面插件注册 **0**；`~/.maef/panel-scope.json` 未改；人工验收签署 **0**。
- 凭据：只以变量名出现；未打印值、未落盘。
