# run-02 真实三角色模拟：一次真实运行的事实报告

日期：2026-11-18。项目 F:/projects/MAEF，分支 b1-dev，HEAD 6358b93 + 未提交工作区。
执行者：OpenCode（普通 Build 会话）。驱动材料：负责人答复 `docs/approvals/2026-11-18-run-02-owner-approval.json`（由助手如实转录）；独立复核 `docs/reviews/MAEF-run-02-executor-residual-closure.md`。

本报告只记录这次运行实际发生的事，不追加准备功能、不自签验收、不扩大 release 范围。

> **更正记录（2026-11-18，本轮由独立复核 `docs/reviews/MAEF-three-role-live-run-02-independent-review.md` 指出，执行者据原始证据更正；正文保留原始叙述，不删除历史）**
>
> - **C1：技能条目数是 61 项，不是 60 项。** 依据：本次主证据的原始 stderr `build/three-role-live/run-02/evidence/run-02-execution-2026-11-18T07-47-15-407Z.json` 中 `[IS-08]` 实际出现 **61** 次。原文 §0⑤、§3、§5（R-RUN-02）与任务卡中写的“60 项”一律按 **61 项** 读。
> - **C2：A5/A7 的读数“未留存/未持久化”，不等于“这些 GET 没有发生”。** 依据：`checkInstructionSourcesOfRun` 的实现会先收集会话条目、插件、命令、技能与配置，**再**统一判定；因此本轮门禁在 provider 判定处失败，不等于 `/api/config`、`/api/plugin`、`/api/skill` 三个只读请求没有发出。原文 §5 R-RUN-04 中“未取得读数”的口径改为“**读数未留存/未独立确认**”，不再断言请求未发生。
> - **C3（证据层级标注，不是口径更正）**：§3 与 §5 中“隔离实例的生效配置被用户全局配置污染”的**归因**在本轮仍是**未证实**的推断 —— 本轮主证据没有保留配置条目的来源元数据，也没有排除“API 投影已展开 `{env:…}`”这一原生语义解释。独立复核已要求收紧该口径。后续取证与修正见 `docs/reviews/MAEF-three-role-environment-fix-result.md`；**本段不删改原文，只标明其证据层级**。

---

## 0. 先用直白的话回答五个问题

**① 三个角色是否自动启动并完成协作？**
没有。三个角色的**原生会话确实被自动创建了**（orchestrator / builder / guardian 三个独立顶层 Session，都在批准目录 `…\maef-run-02\project`，模型都是 `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed`，逐个回读核对通过）。但**协作一步都没发生**：宿主在发出第一个提示之前就拒绝了整轮运行（`FORBIDDEN`），所以没有任何一个角色收到任务、产出成果或做决定。执行器退出码 **1**（步骤失败，不是拒绝启动）。

**② Builder 是否交出三个完整场景正文？**
没有，一条也没有。运行库 `work_loop_reports` / `work_loop_intents` 行数为 0；隔离实例库 `session_message` / `session_part` 行数为 0，即**没有向任何角色发送过提示**。Builder 从未被派发。

**③ Guardian 是否针对正文作真实核查？**
没有。Guardian 会话被创建并核对通过，但从未收到 Builder 的正文，也没有任何 `findings` 记录。

**④ Orchestrator 最终如何决定？**
没有做出任何决定。工作库 `work_loop_runs` / `work_loop_dispatches` / `work_loop_pauses` 全部为 0 行。

**⑤ 实际派发次数、暂停原因、进程退出与证据位置？**
- 实际逻辑派发次数：**0**（上限 9，预算未消耗）。
- 暂停原因：宿主在首提示前的“指令来源批准”门禁上失败关闭，固定问题码 `[IS-04]`、`[IS-13]`、`[IS-08]`×61（**C1 更正**：原文写 60，原始 stderr 实为 61 项），详见 §3。按合同这是**暂停交回**，不重跑、不换模型、不扩预算、不重置账本。
- 进程退出：隔离实例（pid 27080）与 Core（pid 42732）均已确认退出；端口 `52021` / `52111` 均已释放；用户日常服务 `28894`（pid 9740）运行前后完全一致，**从未结束**。现场复核后无本次遗留进程（现存 opencode 进程均于 2026-11-16 启动，属用户日常环境）。
- 证据位置：`build/three-role-live/run-02/evidence/run-02-execution-2026-11-18T07-47-15-407Z.json`（9,902 字节）；一次性账本 `C:\Users\<user>\AppData\Local\Temp\opencode\maef-run-02\attempt-ledger\run-02-attempt.json`（359 字节，`reserved_at = 2026-11-18T07:47:02.278Z`，**本次唯一一次尝试已消费**）。

---

## 1. 执行前的只读核对（全部一致，故未停止）

| 核对项 | 结果 |
|---|---|
| 批准有效期 | `approved_at = 2026-11-18T07:41:20Z`，`expires_at = 2026-11-19T07:41:20Z`；核对时刻本地 `2026-11-18T15:46:12+08:00`（= `07:46:12Z`），**在有效期内** |
| 材料摘要 | `package_digest = 20f171110dfb5fc7f8a1cec9fdbb6881acfde2592a1d4ccfb5b2a8b20033ff19`，与批准记录**逐字相同**；`--mode plan` 输出 `ok = true`、`problems = []` |
| 范围事实 | 批准记录 `scope_facts` 与当前 `--mode plan` 输出的 `scope_facts` 逐字段相同（provider/model/budget 9/墙钟 900000/单请求 60000/deny_all/端口 52021·52111/临时根/安装物路径与摘要/依赖例外 R-FIX-04） |
| 执行代码摘要 | `run-02-runner.mjs` = `809da1e7…`、`lifecycle.mjs` = `8c30ddc0…`、`workspace.mjs` = `aa1099d7…`、`run-02.mjs` = `6016cbfa…`，与独立复核快照**逐一相同**（无漂移） |
| 风险接受 | 批准 `accepted_risks = [R-FIX-01, R-FIX-08]` 与当前 `required_accepted_risks` 相同；`accepted_dependency_exception = R-FIX-04` 与 `required_dependency_exception` 相同 |
| 端口 / 账本 | `52021`、`52111` 空闲；`28894` 为用户日常服务（只观察）；一次性账本目录此前不存在 |
| 安装物 | `…\@opencode\cli\bin\opencode.exe` 实读字节，SHA-256 `38153a14…6917`，与合同 `NATIVE_BINARY_SHA256` 一致（执行器在首次写入与首次 spawn 之前自行核验通过） |

**凭据处置（如实披露）**：`MINIMAX_API_KEY_GO` 存在于**用户作用域**环境变量，但**未继承到本次执行进程**。执行器只认自身进程环境（合同唯一通路）。因此由助手在启动命令内把用户作用域值注入该子进程环境（不经命令行参数、不打印、不落盘、不进任何载荷或证据）。这是本次唯一的凭据通路，未尝试第二种取法。证据文件写入前执行器已做字节扫描（命中即拒写），本次写入成功且未命中。

---

## 2. 执行事实

命令（一次，仅一次）：

```
node F:/projects/MAEF/scripts/three-role-run-02/run-02.mjs --mode execute --approval F:/projects/MAEF/docs/approvals/2026-11-18-run-02-owner-approval.json
```

- 真实退出码：**1**（语义：`1` = 某一步失败；`3` = 拒绝启动。本次不是拒绝启动，`refused = false`）。
- 起止：`2026-11-18T07:47:02.278Z` → `2026-11-18T07:47:15.407Z`，约 **13.1 秒**（工作流墙钟上限 900 秒，实际远未用满；未发生超时，`timed_out = false`）。

步骤读数（证据原文）：

| 步骤 | 结果 | 事实 |
|---|---|---|
| verify_package / read_approval / verify_installation | ok | 材料、批准、安装物摘要均通过 |
| check_attempt / check_ports / check_ownership | ok | 账本未用、端口空闲、无先前运行占用 |
| reserve_attempt / prepare_workspace | ok | 一次性账本排他创建；工作区落在批准的临时根 |
| read_credential / check_instance_env | ok | 凭据在位；子进程环境审计无用户条目 |
| start_instance | ok | 隔离实例 pid **27080** |
| readiness_gate | ok | **1 次**尝试内实例给出已批准的 provider/model 且 enabled |
| start_core / read_core_discovery | ok | Core pid **42732**；真实发现记录 `store_1d3ecfb279d74d6c903c08f2d61e68c9` / `epoch_mwltixta_wz0`，端口 `52111` |
| **run_work_loop** | **失败** | 退出码 1；宿主拒绝（见 §3） |
| stop_work_loop / stop_core / stop_instance | ok | 工作循环已自行退出；Core 与实例均确认退出 |
| verify_core_port / verify_instance_port | ok | `52111`、`52021` 均已释放 |
| verify_user_service | ok | 用户日常服务前后同为 pid **9740** |
| write_evidence | ok | 新证据文件，未覆盖旧证据 |

**数据库直读（只读查询，本次运行的运行库与隔离实例库）**

- `work_loop.db`：`work_loop_meta` 1 行；`work_loop_bindings` **3 行**（orchestrator / builder / guardian，各自带模型、目录、顶层性与权限策略的回读证据）；`work_loop_runs`、`work_loop_sessions`、`work_loop_dispatches`、`work_loop_reports`、`work_loop_intents`、`work_loop_pauses`、`work_loop_events` **全部 0 行**。
- 隔离实例 `opencode.db`：`session_v2` **3 行**（标题 `MAEF orchestrator` / `MAEF builder` / `MAEF guardian`，`parent_id = null` 即顶层，工作目录为批准目录）；`session_message` **0 行**；`session_part` **0 行**；`session_inbox` **0 行**。

即：**会话建成了，提示一条没发，成果零份，派发零次**。

---

## 3. 失败原因（宿主原话，固定码，无秘密）

工作循环 stderr 原文（已由执行器脱敏；无凭据值、无路径秘密）：

```
{"error":{"code":"FORBIDDEN","message":"the run may not start: the instruction sources of the roles are not approved:
[IS-04] a provider of the configuration carries a credential that is not a reference to an environment variable (count=1);
[IS-13] the credential of the provider minimax-cn-coding-plan-go is not a reference to an environment variable;
[IS-08] the instance holds an additional skill that no human approved (id=3af0e55ccc96);  … 共 61 条 …"}}
```

三类问题：

1. **`[IS-04]`（count=1）与 `[IS-13]`**：实例的**生效配置**里存在凭据不是环境变量引用的 provider，且点名的正是已批准的 `minimax-cn-coding-plan-go`。
2. **`[IS-08]`×61**：实例持有 **61** 项没有人批准过的**技能**（C1 更正；目录里只有哈希 id，原文未泄露）。

**取证到的相关事实（只读）**

- 本次隔离实例自带的 `instance-config/opencode.json` 里，`minimax-cn-coding-plan-go` 的凭据写的是 `"{env:MINIMAX_API_KEY_GO}"`，**是**环境变量引用。
- 用户全局配置 `~/.config/opencode/opencode.json` 同样声明了 `minimax-cn-coding-plan-go` 与 `minimax-cn-coding-plan`，二者 `settings.apiKey` 是**字面量**（非 `{env:…}` 引用），且该文件还声明了插件路径 `F:/projects/MAEF-lab/plugins/b0b-gui-probe`。
- 结论（**原文写“有证据的部分”，但按 C3 该归因本轮仍属未证实推断**）：**隔离实例的生效配置被用户的全局配置污染**——尽管执行器把实例的 `XDG_*` / `OPENCODE_CONFIG_DIR` 全部指向了批准目录 `…\maef-run-02\instance-data\config\opencode`，用户全局配置的 provider 与插件仍然进入了实例，于是 `[IS-04]`/`[IS-13]` 触发。**（C3 标注：该推断未由本轮证据证实；另一种同样未排除的解释是 `/api/config` 返回的是运行时**已展开**后的投影，检查器按“原始声明”理解而误判。后续取证见 `docs/reviews/MAEF-three-role-environment-fix-result.md`。）**
- **未取证的部分（如实记为未知）**：61 项技能究竟来自安装物内置、全局插件目录还是其它位置，**本轮未取证**；已检索 `~/.config`、`~/.opencode`、`%APPDATA%/opencode`、`~/.claude` 与该插件目录，均未发现 `SKILL.md`，安装物目录下也没有 `skills` 目录。**数量口径已由独立复核按原始 stderr 更正为 61 项**（见文首 C1）；**来源仍为 unknown**，且“检索未发现 `SKILL.md`”本身不足以证明来源——安装物内含**运行时自带的技能内容**（`skill://` 地址），其清单可由 `/api/skill` 直接给出而无需在磁盘上找到 `SKILL.md` 文件。来源的逐项确认见 `docs/reviews/MAEF-three-role-environment-fix-result.md`。
- 执行计划 `build/three-role-live/run-02/plan/run-02-execution-plan.md` 的 A7/A8 明确要求“实例 `/api/plugin`、`/api/skill` 无额外条目”“providers 只有已批准的最小投影”，并规定失败关闭。**本次是门禁按设计拦下的**，不是门禁失效。

---

## 4. 三个层次分开说

| 层次 | 结论 | 依据 |
|---|---|---|
| **执行链路成功** | **部分成功，随后失败关闭** | 实例启动、就绪门禁（1 次尝试内）、Core 启动与真实发现记录、**三个独立顶层 Session 的创建与逐个回读**、预算 9 / 墙钟 900s / 请求 60s 全部就位；**“派发→三角色产出→收口”一段没有发生**，退出码 1 |
| **成果合格** | **无法判定（无成果可判）** | Builder 三条场景正文 0 份、Guardian findings 0 条、Orchestrator 决定 0 条；`work_loop_reports`/`work_loop_intents` 0 行 |
| **人工验收** | **未开始，且本报告不自签** | 验收与 release 复核仍为 `pending`；本报告不构成 B1-S1 验收、风险例外或发布批准 |

**未知项（无证据即写 unknown）**

- **套餐扣减：`unknown`**。本次没有向模型发出任何推理请求（`session_message`/`session_part` 为 0），但计费侧无任何读数，不据此推断“无扣减”。
- **上游请求次数：角色侧为 0（实测）**；实例侧只发生本地 HTTP 与模型目录读取；**上游供应商侧的总请求数 `unknown`**（无遥测证据）。
- **61 项技能的来源：`unknown`**（见 §3；数量口径见文首 C1）。
- **实例实际自报的生效配置目录是否等于批准目录：`unknown`**（本轮门禁在 provider 判定处即失败关闭，该读数**未留存/未独立确认**；**C2 更正**：这不等于 `/api/config` 等只读请求没有发生，见 §5 R-RUN-04）。
- `/api/model` 的 `enabled` 取值语义、`providerConfigCheck` 的内部判定细节：本轮**未观测到**具体取值，不复述任何未发生的观测。

**已知红项（保留，不因本次运行改绿）**

- `pnpm run security` 仍为**红**：失败项只有依赖审计（picomatch ReDoS / minimatch DoS，HEAD 既有）。负责人已在批准记录中接受依赖限定例外 **R-FIX-04**（执行器只核对、不代签）。
- **R-FIX-01（非 OS 隔离）**：本次实测**证实了该担忧的一个具体面**——隔离实例确实读到了用户全局配置里的 provider 与插件；本轮**未**因此放宽任何边界，失败关闭按设计生效。
- **R-FIX-08（首次真实运行动态行为）**：本次取得真实动态读数，结果为**首提示前失败**，见 §3。

**边界遵守情况**

未改应用、脚本、测试或运行材料；未做 Git 写入 / commit / push / stash / reset / clean；未发布、部署或访问生产；未新增付费；未自签验收、运行批准或安全例外；release 范围未扩大；账本未删除未重置；未重跑、未换模型、未扩预算；只核实并清理了本次自建的实例与 Core 两个进程，未触碰用户任何进程。

---

## 5. 本次新增的残余事实（提交独立复核决定，不自行处置）

| 编号 | 事实 | 状态 |
|---|---|---|
| R-RUN-01 | 隔离实例的生效配置包含用户全局配置的 provider（字面量凭据）与插件，导致宿主在首提示前以 `IS-04`/`IS-13` 失败关闭；`OPENCODE_CONFIG_DIR`/`XDG_*` 覆盖**不足以**隔离 | 新发现，引入点为执行器的实例配置覆盖策略（未取证是否另有加载路径） |
| R-RUN-02 | 隔离实例持有 **61** 项未批准技能（C1 更正），来源未取证 | 新发现，来源 unknown |
| R-RUN-03 | 一次性尝试账本已消费（`reserved_at = 2026-11-18T07:47:02.278Z`）。再次运行需要负责人新的批准，以及关于“如何作废/另立一次尝试”的明确决定；执行器**不得**自行重置 | 事实登记，等待人工决定 |
| R-RUN-04 | 门禁在 provider 判定处即失败关闭，导致计划中的 A5（实例自报配置目录）与 A7（插件/技能目录）读数**未留存/未独立确认**。**C2 更正**：核对代码是先收集后判定，故**不能据此断言这些只读 GET 未发生**；本条只说读数未留存 | 事实登记 |

处置建议仅供独立复核参考，本轮**未**执行任何修复：让隔离实例不再加载用户全局配置与插件（例如以独立 HOME/用户目录与空全局配置启动），并把“技能目录必须为空或逐项人工批准”落成可验证的实例自检；在负责人给出新的一次尝试决定前，不再发起任何 run-02。

---

## 6. 交付物与证据索引

| 产物 | 路径 |
|---|---|
| 本报告 | `docs/reviews/MAEF-three-role-live-run-02-result.md` |
| 本次运行证据（主） | `build/three-role-live/run-02/evidence/run-02-execution-2026-11-18T07-47-15-407Z.json` |
| 一次性尝试账本 | `C:\Users\<user>\AppData\Local\Temp\opencode\maef-run-02\attempt-ledger\run-02-attempt.json`（保留，不删除） |
| 运行库（工作循环） | `build/three-role-live/run-02/run/work-loop.db`（3 绑定、0 run/0 派发/0 成果） |
| 运行库（Core 发现） | `build/three-role-live/run-02/run/core.json`（`store_1d3ecfb279d74d6c903c08f2d61e68c9` / `epoch_mwltixta_wz0`） |
| 隔离实例库与日志 | `C:\Users\<user>\AppData\Local\Temp\opencode\maef-run-02\instance-data\opencode.db`、`…\data\opencode\log\opencode.log` |
| 运行计划 | `build/three-role-live/run-02/plan/run-02-execution-plan.md` |
| 批准记录 | `docs/approvals/2026-11-18-run-02-owner-approval.json`（未修改） |
| 独立复核（本轮驱动） | `docs/reviews/MAEF-run-02-executor-residual-closure.md` |

---

## 6.1 本轮治理读数与改动面（如实登记）

治理读数（真实退出码）：`sop.py sync --stage L2` 0 → `check --stage L2` 0 → `guard --stage L2` 0 → `audit --stage L2` 0；`python scripts/validate-kit.py` 0（13 schema / 13 正例 / 108 反例 / 17 卡 / 17 AC；runtime/L4 仍 `NOT_RUN`，人工批准仍 `PENDING`）；**`pnpm run security` 1**（失败项只有依赖审计 `picomatch` / `minimatch`，HEAD 既有；密钥扫描无发现）。`sop.py verify` 本轮**未运行**，登记为**未运行**而非已通过。

本轮在仓库内只改了准备材料，未改应用、插件、测试或运行材料：

- 新增 `docs/reviews/MAEF-three-role-live-run-02-result.md`（本报告）。
- `.sop/tasks.json` 的 B1-S1-L 卡：`status_note` / `defer_reason` / `next_action` 各追加本轮事实段，`implementation_scope.allowed` 追加本报告路径，并把 `excluded` 中的“真实原生实例/Session/提示/模型/Provider 调用”一条改为**“未经负责人逐次运行批准”**的表述（本次该类调用由 `docs/approvals/2026-11-18-run-02-owner-approval.json` 明确授权一次）。
- `docs/PROJECT_STATUS.md` 追加本轮一节。
- `.sop/state.json` 由受控的 `sop.py sync --stage L2` 刷新同步指纹（退出码 0）。
- 未改 `.sop/docs/design.md` 与 `.sop/docs/risk.md`（避免未经复核的范围漂移与 scope 重绑）；本轮新增残余 R-RUN-01…04 先登记在本报告与任务卡，等待独立复核决定其正式落位。

---

## 7. 交回

本轮到此为止：一次真实运行已执行、已取证、已如实记录，**未达成三角色协作**。按固定范围与负责人授权，本次**暂停交回**，等待独立复核对 §3 失败原因与 §5 残余事实的决定；在负责人给出新的运行批准与一次尝试的处置决定之前，不重跑、不换模型、不扩预算、不重置账本。
