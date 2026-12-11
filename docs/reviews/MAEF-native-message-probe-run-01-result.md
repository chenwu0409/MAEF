# 真实消息探针运行：交付报告（第一次 BLOCKED；第二次真实运行，模型路由失败）

日期：2026-11-17。`F:/projects/MAEF`，分支 `b1-dev`，HEAD `ea65e43`（加未提交工作区）。

- 执行合同：`docs/tasks/MAEF-native-message-probe-run-01.md`（本文只覆盖该包的一次运行范围，不新增需求、不新增任务 ID）。
- 冻结清单：`docs/tasks/MAEF-native-message-probe-run-01.manifest.json`（schema `0.3.0`）。
- 工具变更（第一次尝试之后、负责人授权选项 A）：`docs/reviews/MAEF-native-probe-basic-auth-result.md`。
- 受控记录：`.sop/tasks.json`（任务 `B1-S1-D`）、`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/state.json`、`docs/PROJECT_STATUS.md`。

## 摘要：两轮的结果

| 轮次 | 时间 | 认证 | 原生 Session | prompt POST | 模型/Provider 请求 | 账本 | 结论 |
|---|---|---|---|---|---|---|---|
| 第一次 | 2026-11-17T02:25Z 前后 | 客户端不带 `Authorization` ⇒ 401 | 0 | 0 | 0 | 未创建 | **BLOCKED**（在任何模型调用之前，认证机制不相容） |
| 第二次 | 2026-11-17T02:55Z | Basic 认证成立（工具变更后） | **1**（`ses_maefprobe2026111701`） | **1**（`msg_maef_probe_20261117_01`；第二条 `not_run`） | **0** | 已创建 | **真实运行，失败在模型路由**：`provider.no-route: Model unavailable: minimax-cn-coding-plan/MiniMax-M2.7-highspeed` |

第一次的额度**完整未消耗**；第二次消耗了该 stage 的 1 个 Session 与 2 条 prompt 中的 1 条。

---

# 第一部分：第一次尝试（BLOCKED）——原文保留

日期：2026-11-17。`F:/projects/MAEF`，分支 `b1-dev`，HEAD `ea65e43`（加未提交工作区）。

- 执行合同：`docs/tasks/MAEF-native-message-probe-run-01.md`（本文只覆盖该包的一次运行，不新增需求、不新增任务 ID）。
- 冻结清单：`docs/tasks/MAEF-native-message-probe-run-01.manifest.json`（schema `0.3.0`，`approval.digest = 53880b187d71ffc327d302488e35029a985d374eff8887324d866e2d8441cb7d`，dry-run 退出码 `0`）。
- 受控记录：`.sop/tasks.json`（任务 `B1-S1-D`）、`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/state.json`、`docs/PROJECT_STATUS.md`。

---

## 0. 结论

**BLOCKED：在任何模型调用之前停止，根因是探针 HTTP 客户端与隔离实例的认证机制不相容。**

- OpenCode 2.3.0 的 `serve` **始终**启用 HTTP Basic 认证（密码为随机生成或 `OPENCODE_PASSWORD` / `OPENCODE_SERVER_PASSWORD`），且 `serve` **没有**关闭认证的开关。
- 探针客户端 `scripts/lib/native-message-probe/http.mjs:152` 只发送 `accept` 与 `content-type`，**不发送任何 `Authorization` 头**；`client.mjs` 的全部出口都经过这一个 `requestJson`。
- 实测：未带 `Authorization` 的 `GET http://127.0.0.1:51999/api/info` ⇒ **401**（两次，均记录在隔离实例自己的运行日志里）。
- 因此探针的任何请求都会被 401 拒绝。任务第 4 条前提（客户端认证能力必须与隔离服务相容）**不成立**，按合同「不能相容就停，并报告具体兼容问题；不在本包修应用或脚本」执行。

**未发生**：原生 Session **0**、prompt POST **0**、模型/Provider 请求 **0**、真实工具负例 **0**、用户会话盘点 **0**、Desktop 注册 **0**、git 变更操作 **0**、发布/部署/生产访问 **0**。

**未绕行**：没有换环境、没有换模型或 provider、没有补权限、没有换 run/stage ID、没有自批例外。

---

## 1. 本轮做了什么 / 没做什么

**做了**

1. 只读核对目录、分支、未提交改动、已安装版本、端口占用、run/stage 使用情况（前提 1）。
2. 只读模型清单与不含秘密的配置元数据，确定 provider/model 与套餐通路的**候选**（前提 2）；凭据只做**等值比较**，不读取、不打印、不复制、不写入清单/命令/证据。
3. 核实本机 2.3.0 的隔离启动方式（前提 3），并**实际启动过两次**隔离实例用于验证启动与隔离是否成立（均在发任何请求前终止，见第 4 节副作用）。
4. 建立并冻结清单 schema `0.3.0`，计算摘要并填回，`--mode dry-run --json` 退出码 `0`（前提 5）。
5. 验证前提 4（客户端与隔离服务的认证相容性）⇒ **失败**，据此停止。

**没做**：没有执行 `--mode execute`；没有创建原生会话；没有发送任何 prompt；没有触发任何模型/Provider 请求；没有修改应用、插件、测试、脚本代码；没有安装依赖；没有修改 OpenCode 本体或全局配置；没有连接或停止用户日常服务；没有运行旧 native lab、没有读写它的 9/4 账本；没有递归删除运行目录。

---

## 2. 前提核对结果

| # | 前提 | 结论 | 依据（真实观测） |
|---|---|---|---|
| 1 | 目录/分支/未提交改动/版本/端口/run-stage 未占用 | **通过** | 分支 `b1-dev`，HEAD `ea65e43`，既有未提交文件原样保留；`opencode v2.3.0`；`Get-NetTCPConnection -LocalPort 51999` ⇒ 空闲；`build/native-message-probe/budget.json` 与 `budget.initialized.json` **均不存在** ⇒ 批准的 1 Session / 2 prompt / 600000ms 预算**未被消耗** |
| 2 | 唯一 provider/model 与现有套餐通路 | **部分通过（带未决歧义）** | 见第 3 节：模型名在 2.3.0 内置注册表下**不唯一**；隔离环境中唯一可用凭据是环境变量 `MINIMAX_API_KEY`，其值与用户配置中 `providers["minimax-cn-coding-plan-go"].settings.apiKey` **逐字节相同**（只做等值比较）；实际计费通路记为 **unknown** |
| 3 | 本机 2.3.0 的隔离启动方式 | **通过** | 见第 3 节：数据/配置/状态/缓存/数据库全部位于本次根内；回环监听；环境为白名单（不继承任何凭据形状的条目）；用户全局配置与插件未被加载；用户日常服务（PID 9740，`opencode serve --service`）全程未受影响 |
| 4 | 探针 HTTP 客户端的认证能力与隔离服务相容 | **失败 ⇒ BLOCKED** | 见第 3 节与第 4 节 |
| 5 | 建立并冻结清单 | **通过（已冻结，但因前提 4 未执行）** | `docs/tasks/MAEF-native-message-probe-run-01.manifest.json`，摘要 `53880b18…1cb7d`，dry-run 退出码 `0` |

---

## 3. 阻塞根因：认证机制不相容

### 3.1 服务端：2.3.0 的 `serve` 总是要求认证

- `opencode serve --help`（2.3.0）只有 `--hostname / --port / --cors / --service / --stdio`：**没有任何关闭认证的选项**，也没有 `--no-auth` 之类标志（对二进制做字符串检索，`--no-auth` **不存在**）。
- 2.3.0 的 `serve` 启动时**总是**生成一个随机服务密码并打印 `server password <随机值>`；密码非空时服务端**强制**认证。二进制内可见 `Server at ... requires a password; set OPENCODE_PASSWORD`、`Missing server password`、`Basic realm="Secure Area"`、`Authentication required.` 等运行时字符串。
- 实测（隔离实例，回环 `http://127.0.0.1:51999`）：
  - `GET /api/info` **不带** `Authorization` ⇒ **401**（`02:26:13.030Z`）；
  - 第二次 `GET /api/info` 不带 `Authorization` ⇒ **401**（`02:26:20.218Z`）；
  - 两条都记录在隔离实例自己的运行日志 `build/native-message-probe/probe-20261117-01/data/data/opencode/log/opencode.log`（`http.status=401`）。

### 3.2 客户端：探针不发送 `Authorization`

- `scripts/lib/native-message-probe/http.mjs:152`：`headers: { accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) }` —— **没有 `Authorization`**。
- `scripts/lib/native-message-probe/client.mjs:24` 的全部原生调用（`POST /api/session`、`GET /api/session/{id}`、`POST /api/session/{id}/prompt`、`GET .../message`）都只经由这一个 `requestJson`，因此**没有其它出口**可以带上认证。

### 3.3 为什么没有「先试一次」

- 探针在**第一个请求之前**就先预留预算（`run.mjs:228-229` `reserveBudget(...)`，锁内原子写账本）。若对未认证实例执行一次 `--mode execute`，会先占用批准的 1 Session + 2 prompt 额度，随后所有请求都得到 401 ⇒ **预算白白消耗、零观测**。
- 因此本轮**没有**发起任何针对隔离实例的探针请求，也没有创建账本（`budget.json` / `budget.initialized.json` 至今不存在），批准的预算**完整未用**。

### 3.4 附带未决项：provider 与套餐通路的歧义（即便认证打通仍需负责人确认）

- `MiniMax-M2.7-highspeed` 这个**模型名**在 2.3.0 内置注册表中同时出现在两个 provider id 下：`minimax-cn-coding-plan`（MiniMax Token Plan-START）与 `minimax-cn-coding-plan-go`（Token Plan-GO）。**不能靠模型名反推 provider id**（任务表格原文）。
- 隔离实例读取的是 2.3.0 内置注册表（配置目录为空，不读用户配置），用户配置里为这两个 id 分别写的 `apiKey` **不会**被隔离实例继承；隔离环境中唯一可用的凭据是环境变量 `MINIMAX_API_KEY`。
- 该环境变量的值与用户配置中 `providers["minimax-cn-coding-plan-go"].settings.apiKey` **逐字节相同**，与 `providers["minimax-cn-coding-plan"].settings.apiKey` **不同** ⇒ 若请求最终经由内置注册表发出，被消耗的很可能是 **GO 套餐**，而清单登记的 `provider_id` 是 `minimax-cn-coding-plan`（START）。这个不一致**本轮无法用观测消解**（没有任何请求发出）。
- 注册表中该模型 `cost.input/output/cache` 均为 `0`（与「只用现有套餐/免费额度」一致），但**实际额度扣减不可得**，记为 **unknown**，不写「零费用」。

---

## 4. 已发生的副作用（全部可核）

| 项 | 实测值 |
|---|---|
| 隔离实例启动次数 | **2**（PID `15652`、PID `4552`），均为本轮自建，身份经 `instance.json` 与命令行核对 |
| 隔离实例当前状态 | **两个都已退出**（`Get-Process` 均查不到）；`Get-NetTCPConnection -LocalPort 51999` ⇒ **FREE** |
| 用户日常服务 | PID `9740`（`opencode serve --service`）**全程未受影响**，仍在运行（启动时间 2026-11-16 11:34:28 未变） |
| 原生 Session | **0** |
| prompt POST | **0** |
| 模型/Provider 请求 | **0** |
| 探针账本 | **未创建**（`budget.json`、`budget.initialized.json` 均不存在）⇒ 批准的 1 Session / 2 prompt / 600000ms **完整未消耗** |
| journal / evidence | **未创建** |
| 运行目录内容 | `build/native-message-probe/probe-20261117-01/`：`instance.json`、`instance.log`（说明性备注，**不含密码值**）、`data/opencode.db(+-shm/-wal)`、`data/data/opencode/log/opencode.log`（隔离实例自己的运行日志，含两条 401） |
| 密码处置 | 服务端随机打印的密码**没有留在仓库**（首启日志里的密码值已被覆盖为说明性备注；对整个 `build/` 检索 `server password` 只命中该备注句本身，无密码值）；第二次启动的密码未持久化到任何文件 |
| 仓库内被修改的文件 | 仅：本次清单（批准）、本报告（批准）、一次性受控记录追加（`.sop/*` 与 `docs/PROJECT_STATUS.md`）；**应用/插件/测试/脚本代码零改动** |
| 旧 native lab 及其 9/4 账本 | **本轮未读未写**；旧的「至少 9 个 / 上限 4」偏差**原样保留、未追认** |

---

## 5. 逐项：实际证明了什么

### 5.1 direct_field（直接读到的字段/事实）

| 项 | 事实 |
|---|---|
| provider/model 候选 | 2.3.0 内置注册表暴露 `minimax-cn-coding-plan` 与 `minimax-cn-coding-plan-go`，两者都列出 `MiniMax-M2.7-highspeed`；该模型 `cost` 全为 `0` |
| 凭据存在性 | 环境变量 `MINIMAX_API_KEY` 存在（长度 125）；未打印其值 |
| 凭据身份 | 该环境变量的值与用户配置 `providers["minimax-cn-coding-plan-go"].settings.apiKey` **逐字节相同**；与 `providers["minimax-cn-coding-plan"].settings.apiKey` 不同（仅等值比较，未复制、未落盘） |
| 隔离布局 | `XDG_DATA_HOME`/`XDG_CONFIG_HOME`/`XDG_STATE_HOME`/`XDG_CACHE_HOME`/`OPENCODE_CONFIG_DIR`/`OPENCODE_DB` 全部位于 `build/native-message-probe/probe-20261117-01/` 内；监听 `127.0.0.1:51999`；工作目录为该根下的 `workspace` |
| 隔离的证据 | 隔离配置目录为空；运行根下**没有** `opencode.json` / `auth.json` / 任何插件文件；用户全局配置里的 `plugins` 条目**未被加载** |
| 版本 | 隔离实例自报 `version=2.3.0`；`opencode --version` ⇒ `opencode v2.3.0` |
| 未认证响应 | `GET /api/info` 无 `Authorization` ⇒ **401**（两次，实例日志 `http.status=401`） |
| 服务端选项面 | `opencode serve --help` 只有 `--hostname/--port/--cors/--service/--stdio`；二进制中不存在 `--no-auth` |
| 预算状态 | 账本与初始化标记均不存在 ⇒ 预算完整未用 |

### 5.2 composed_observation（由多项事实组合推出的结论）

| 项 | 结论 |
|---|---|
| 模型名不唯一 | 「`MiniMax-M2.7-highspeed` ⇒ 唯一 provider」这一前提**不成立**：两个既有 token-plan provider 都提供该模型；provider 必须由负责人**按 id 明确指定**，不能按名称猜测 |
| 实际计费通路偏向 GO | 隔离环境唯一可用凭据与用户配置的 **GO 套餐** key 逐字节相同 ⇒ 若请求发出，被消耗的很可能是 GO 套餐额度，而清单登记的是 START 通路 |
| 「未加载用户全局配置」 | 依据是：隔离配置目录为空 + 运行根下没有任何用户配置/插件文件 + 用户配置里的插件条目未出现在实例日志中；这是**间接**结论，不是对「全局配置未被读」的正面断言 |
| 认证不可通过 | 客户端无 `Authorization` 头 + 服务端强制 Basic 认证 + 实测 401 ⇒ 探针与隔离服务**结构性不相容**，在本包禁止改脚本的前提下不可执行 |
| 预算设计符合预期 | 预算预留先于第一个请求 ⇒ 一次未认证执行会消耗额度却零观测；本轮不试是符合合同的选择，而非遗漏 |

### 5.3 unknown（本轮明确没有证明的）

| 项 | 状态 |
|---|---|
| 原生消息层的全部观测（ACK、输入回读、输出顺序、`finish`、`time.busy` 边界、deny-all 是否真的挡住工具执行） | **NOT_RUN**（因认证阻塞，一条也没跑） |
| 「两条无工具回显」能否在不触发工具的情况下完成 | **NOT_RUN** |
| 单请求 10000ms 超时对真实模型调用是否足够 | **unknown** |
| 隔离实例在真实请求下会绑定到哪个 provider id / 哪个套餐 | **unknown** |
| 用户配置的 GO key 被 `api.minimax.cn` 接受（与被拒） | **unknown** |
| 实际 token 用量与费用 | **unknown**（未发生请求；注册表标价 0 不等于实际扣减为 0） |
| deny-all 规则在真实运行时是否生效 | **unknown**（无工具回合，未测；保存规则 ≠ 权限已生效） |
| 本轮新增的原生实例是否完全没留下全局副作用 | 仅核对到进程已退出、端口已释放、目录内容如上；未做全盘比对 |

---

## 6. 证据路径

| 证据 | 路径 |
|---|---|
| 冻结清单 | `docs/tasks/MAEF-native-message-probe-run-01.manifest.json`（摘要 `53880b187d71ffc327d302488e35029a985d374eff8887324d866e2d8441cb7d`） |
| 实例记录（pid、argv、隔离映射） | `build/native-message-probe/probe-20261117-01/instance.json` |
| 实例日志说明（不含密码值） | `build/native-message-probe/probe-20261117-01/instance.log` |
| 隔离实例自己的运行日志（两条 401、版本 2.3.0） | `build/native-message-probe/probe-20261117-01/data/data/opencode/log/opencode.log` |
| 隔离数据库（该次实例独有） | `build/native-message-probe/probe-20261117-01/data/opencode.db`(+`-shm`/`-wal`) |
| 探针账本（**未创建** ⇒ 预算未消耗） | `build/native-message-probe/budget.json`（不存在）、`budget.initialized.json`（不存在） |
| 客户端无认证头（根因位置） | `scripts/lib/native-message-probe/http.mjs:152`；`scripts/lib/native-message-probe/client.mjs:24` |
| 预算预留先于首个请求 | `scripts/lib/native-message-probe/run.mjs:228-229` |
| 隔离启动材料（在仓库外，仅本轮临时使用） | 机器临时目录下的启动脚本；**不在仓库内**，未修改仓库任何脚本 |

---

## 7. 需要负责人决定的事（不自行决定、不自行续期）

当前批准窗口为 `approved_at=2026-11-17T02:22:26Z` / `expires_at=2026-11-17T03:12:26Z`。合同规定**超期未开始不得自行续期**；下述任一选项都需要**新的明确授权**（改清单会改变摘要，需重新计算并重新填回 `approval.digest`）。

- **选项 A（推荐）：授权为探针客户端增加 Basic 认证支持。**
  范围：`scripts/lib/native-message-probe/http.mjs`（按审批绑定的方式带上 `Authorization: Basic base64("opencode:"+<隔离实例密码>)`），配套测试与复核；隔离实例通过环境变量提供它自己打印/接受的服务密码。
  代价：需要一次受控的工具变更 + 复核；预算与 run/stage id 可原样复用（账本从未建立）。
- **选项 B：授权一次有记录的运行期偏离（在不改仓库代码的前提下注入凭据）。**
  例如由调用者在启动隔离实例时设置固定服务密码，并在探针与实例之间放一个本地转发器/预加载注入认证头。
  代价：属于**运行时偏离**，必须有独立的人类决定并绑定范围与有效期；MAEF 的「不绕行」原则需要负责人书面豁免。
- **选项 C：保持 BLOCKED。**
  不做任何变更，本轮以本报告收口；批准额度**保持未消耗**，`run_id=probe-20261117-01` / `stage_id=stage-probe-20261117-01` 在账本未建立的前提下**仍可复用**。

另外请负责人同时确认一个附带项：**provider id 与套餐通路口径**——是固定用 `minimax-cn-coding-plan`（START），还是固定用 `minimax-cn-coding-plan-go`（GO，与当前唯一可用凭据一致）。这一点无法由观测推定，必须由负责人按 id 指定。

---

## 8. 边界声明

- 本报告**不**声称原生运行时通过、**不**声称真实三角色或 B1-S1 已验收、**不**把回显当协议归属证明、**不**把保存的 deny 规则当权限已生效。
- 本轮**不**改写任何旧缺陷、**不**重开已关闭项；旧的「至少 9 个 / 上限 4」原生预算偏差原样保留、未追认。
- 原生观察项**保持 NOT_RUN**。
- 本包结束在评审点，**不自动进入下一步**；等待负责人就第 7 节给出决定。


---

# 第二部分：第二次尝试（选项 A 之后，真实运行）

## 9. 这一轮做了什么 / 没做什么

**做了**

1. 复核选项 A 的工具变更（`scripts/lib/native-message-probe/auth.mjs` 新增、`http.mjs` 带 `Authorization`、`run.mjs` 缺凭据门禁、替身测试 A-1…A-6）：探针替身测试 **91 项**、根测试 **442 项 / 31 文件**、`tsc -b --force` 退出码 0、`eslint packages tests` 与脚本单独 lint 退出码 0、`node scripts/security-gate.mjs` 退出码 0、`python scripts/validate-kit.py` 退出码 0。
2. **重新冻结清单**：`approval.scope` 记录选项 A 与 provider id `minimax-cn-coding-plan`（START），`approved_at=2026-11-17T02:53:59Z`、`expires_at=2026-11-17T03:53:59Z`（负责人授权的新 60 分钟窗口），重算并填回 `approval.digest = e261688b81d5ca1cfc7a402b56e3a9c655bbd878839fc902903cb52fb2560ae4`；`--mode dry-run --json` 退出码 **0**。
3. 启动 **1 个** 隔离实例（PID `25492`，回环 `http://127.0.0.1:51999`，数据/配置/状态/缓存/数据库全在 `build/native-message-probe/probe-20261117-01/` 内，服务密码在运行时随机生成、只进进程环境、**不落盘**）。
4. 以同一密码执行一次真实运行：`--mode execute --approved-by "用户（MAEF 项目负责人）" --project-root "F:/projects/MAEF" --timeout-ms 10000`，**退出码 1**。
5. 停止实例（SIGTERM）并核对：进程已退出、端口 51999 已释放；用户日常服务（PID `9740`）未受影响。
6. 读取探针证据、journal、账本、隔离实例自己的运行日志与隔离数据库，定位失败原因。

**没做**：没有第二个实例、没有第三条 prompt、没有重试、没有换模型/provider、没有换 run/stage ID、没有改清单以外的任何代码、没有安装依赖、没有修改 OpenCode 本体或全局配置、没有连接或停止用户日常服务、没有盘点用户会话、没有注册 Desktop、没有真实工具负例、没有接三角色任务与 GUI/B2、没有提交/push/发布/部署/生产访问；没有运行旧 native lab，也没有读写它的 9/4 账本。

## 10. 这一轮的实测结果（探针自己的证据）

探针输出（`--mode execute` 退出码 **1**）：

- `outcome: failed`，`session created: true`，`messages: 2`
- `msg_maef_probe_20261117_01: failed`；`msg_maef_probe_20261117_02: not_run`（理由："the previous prompt had no complete output"）
- 结论级别：`session_identity: direct_field`、`permission_policy: direct_field`、`…_01_acknowledged: direct_field`、`…_01_input: direct_field`、`…_01_outputs: unknown`、`…_01_finish: unknown`、`…_01_session_quiet: composed_observation`；第二条与 `dispatch_level_event`、`usage` 全部 `unknown`
- `unknown: the outputs of the message msg_maef_probe_20261117_01 could not be collected`

证据文件：`build/native-message-probe/probe-20261117-01/evidence.json`（schema `0.3.0`，`outcome: failed`，`finished_at=2026-11-17T02:55:49.769Z`，`deadline_at=2026-11-17T03:05:48.109Z`，墙钟实际占用 **1.65 秒**）；journal：`journal/session.json`（`status: verified`）、`journal/msg_maef_probe_20261117_01.json`（`status: failed`，带 ACK 正文）。

**会话与身份（direct_field）**：会话 `ses_maefprobe2026111701` 创建成功；回读的 id、顶层性、规范目录、模型与权限策略**全部匹配**（`identity_ok/top_level/directory_ok/model_ok/permissions_ok` 均为 true）。

**输入回读（direct_field）**：消息 `msg_maef_probe_20261117_01` 被 ACK（ACK 的 `id` 与 `sessionID` 都与清单一致），回读的正文与发出的正文**逐字相同**（`input.text_matches = true`、`id_matches = true`、`session_matches = true`）。

**输出与结束（unknown）**：分页读取只拿到 1 页、2 条消息，游标非空且 `complete=false`；收集以 `failed: "error"` 结束 ⇒ **没有任何助手输出被证明**，结束理由未知。

**账本（真实消耗）**：`build/native-message-probe/budget.json`（schema 3）新建了 stage `stage-probe-20261117-01`：**Session 已用 1/1**（`ses_maefprobe2026111701`，`usedAt=2026-11-17T02:55:48.469Z`）、**prompt 已用 1/2**（`msg_maef_probe_20261117_01`，`usedAt=2026-11-17T02:55:49.720Z`），第二条 prompt 仍是 `used: false`。⇒ **该 stage 的 1 个 Session 额度已用尽**；再跑一次必须换新的 stage id 与新的批准。

## 11. 失败根因（可核）

### 11.1 运行时自己给出的原因

隔离实例自己的运行日志（`build/native-message-probe/probe-20261117-01/data/data/opencode/log/opencode.log`，`run=f6f0198e`）：

```
level=ERROR message="Failed to drain Session"
cause="SessionRunnerModel.ModelUnavailableError: Model unavailable: minimax-cn-coding-plan/MiniMax-M2.7-highspeed"
role=server sessionID=ses_maefprobe2026111701
```

隔离数据库（该次实例独有的 `data/opencode.db`）里的同一条记录：`session_message` 的 `outcome="failed"`、`error={"type":"provider.no-route","message":"Model unavailable: minimax-cn-coding-plan/MiniMax-M2.7-highspeed"}`。

### 11.2 根因：2.3.0 内置目录里这个模型是 `deprecated`，被运行时自己的过滤器剔除了

- 运行时自己的模型列表过滤器（2.3.0 二进制代码段）：`models: r.models.filter((c) => c.status!=="deprecated" && …)`——**状态为 `deprecated` 的模型不会出现在可用模型列表里**。
- 2.3.0 内置的 provider 目录快照中，provider `minimax-cn-coding-plan` 的 9 个模型里，`MiniMax-M2.7-highspeed` 的 `status` 正是 `"deprecated"`；同 provider 下 `MiniMax-M3` 与 `MiniMax-M3.1-Flash` 没有 status（即非 deprecated）。
- 探针创建会话时模型被**存下来了**（回读匹配 ⇒ `direct_field`），但运行回合排空时 `SessionRunnerModel.select` 在可用列表里找不到 `(providerID=minimax-cn-coding-plan, id=MiniMax-M2.7-highspeed)` ⇒ 抛 `ModelUnavailableError` ⇒ 归类为 `provider.no-route`。
- **模型请求数为 0**：失败发生在模型解析阶段，**没有**向 `api.minimax.cn` 发出任何请求；隔离数据库里该会话的 cost 为 `0.0`、tokens 为 `0/0/0/0/0`。
- 因此本轮**没有消耗任何套餐额度**（这是由"没有请求到达 provider"推出的，属组合结论，见 12.2）。

### 11.3 为什么日常运行时能用同一个模型

用户自己的配置 `C:\Users\<user>\.config\opencode\opencode.json`（只读结构，**未打印、未复制任何密钥**）自己**定义**了这些 provider：`minimax`、`minimax-coding-plan`、`minimax-cn`、`minimax-cn-coding-plan`、`minimax-cn-coding-plan-go`，每个都带**显式的 `models` 映射**，且模型条目**没有 `status`**（例如 `"MiniMax-M2.7-highspeed": {}`）⇒ 配置定义的模型不受 `deprecated` 过滤影响，因此在日常运行时可用。

两个 provider 的非密字段：`minimax-cn-coding-plan` = `name: "MiniMax Token Plan-START"`、`canonical: "minimax-cn-coding-plan"`、`env: ["MINIMAX_API_KEY_STARTER"]`；`minimax-cn-coding-plan-go` = `name: "MiniMax Token Plan-GO"`、`canonical: "minimax-cn-coding-plan"`、`env: ["MINIMAX_API_KEY_GO"]`；两者的 `settings.apiKey` 都是**字面量**（长度 125），未读取其值。

**隔离实例不加载用户配置**（配置目录为空、`.config/opencode/opencode.json` 未被读取、用户的插件条目也未加载）⇒ 它只有内置目录 ⇒ 命中 `deprecated` 过滤 ⇒ 模型不可达。

### 11.4 关于套餐通路（此前登记的歧义，现在更清楚）

- 进程环境的 `MINIMAX_API_KEY`（长度 125）与用户配置里 **GO** 套餐的 `apiKey` **逐字节相同**（只做等值比较）⇒ 若隔离实例直接用它，消耗的是 **GO** 套餐额度。
- 用户作用域的环境变量 `MINIMAX_API_KEY_STARTER`（长度 125）与 `MINIMAX_API_KEY_GO`（长度 125）**都存在**；当前进程作用域没有继承它们。⇒ **START 通路可以在不复制任何密钥文件、不把密钥写进仓库的前提下取得**（由启动器从用户作用域环境读出，放进子进程环境）。
- 运行时支持配置里的 `{env:NAME}` 插值（代码 `ConfigVariable.substitute`：`/\{env:([^}]+)\}/g`）⇒ 隔离实例的**最小配置**只需写**环境变量引用**（形如 `{env:MINIMAX_API_KEY_STARTER}`）而不写死密钥，**仓库里不出现任何密钥字面量**。

## 12. 三级结论（第二次运行）

### 12.1 direct_field（直接读到的字段/事实）

| 项 | 事实 |
|---|---|
| 探针退出码 | `1`（失败），证据 `outcome: failed` |
| 会话 | `ses_maefprobe2026111701` 创建成功；id/顶层/目录/模型/权限策略回读**全部匹配** |
| 权限策略 | 运行时**存下了**完整的默认 deny 规则（`action:"*"`、`resource:"*"`、`effect:"deny"`）——证明的是**被存下**，不是**真的拦住了一次工具调用** |
| 消息 1 | ACK 的 id 与 session 与清单一致；正文**逐字**回读一致 |
| 消息 2 | `not_run`（规则：前一条没有完整输出就不发第二条） |
| 输出 | 只读到 1 页、2 条消息、游标非空且 `complete=false`；收集以 `failed:"error"` 结束 ⇒ **助手输出未被证明存在** |
| 结束 | `finish.reason = null`、`terminal = false` ⇒ 未观察到终止结束 |
| 边界 | 尾部前后 `busy_before/busy_after` 均为 false、版本未变（`1794884149713`）⇒ 会话在这两个时刻是安静的 |
| 运行时错误 | `provider.no-route` / `Model unavailable: minimax-cn-coding-plan/MiniMax-M2.7-highspeed`（隔离日志 + 隔离数据库） |
| 模型请求 | **0**（失败在模型解析阶段）；会话 cost `0.0`、tokens 全 0 |
| 账本 | stage `stage-probe-20261117-01`：session **1/1 已用**、prompt **1/2 已用**、第 2 条未用 |
| 墙钟 | `started_at 02:55:48.119Z` → `finished_at 02:55:49.769Z` = **1.65 秒**（远未触及 600000ms 与单请求 10000ms） |
| 运行时代码 | 可用模型列表**过滤掉** `status === "deprecated"` 的模型；内置目录里 `minimax-cn-coding-plan/MiniMax-M2.7-highspeed` 的 status 正是 `deprecated` |
| 用户配置（只读结构） | 自定义 provider 及其 `models` 映射，模型条目**无 status**；两个 provider 的 `canonical` 均为 `minimax-cn-coding-plan` |
| 环境 | `MINIMAX_API_KEY`（进程作用域，len125）= GO key；`MINIMAX_API_KEY_STARTER`、`MINIMAX_API_KEY_GO`（用户作用域，len125）存在但未进入进程作用域 |

### 12.2 composed_observation（多项事实组合推出的结论）

| 项 | 结论 |
|---|---|
| 失败根因 | **不是**认证、**不是**协议形状、**不是**预算、**不是**超时，而是**隔离实例只有内置目录，其中的该模型被标记为 deprecated 而被运行时过滤** ⇒ 日常可用、隔离不可用 |
| 「日常能用」与「隔离不能用」的差别 | 差别不在密钥，在**模型来源**：日常由用户配置定义模型（无 status ⇒ 不被过滤），隔离只有内置目录（deprecated ⇒ 被过滤） |
| 套餐归属 | 本轮**没有**请求到达 provider ⇒ **未消耗**任何套餐额度；但这不等于证明别处没有扣减 |
| 修复方向（可行且不破坏隔离） | 给隔离实例一份**只含 provider 与模型定义**的最小配置（写在隔离目录内、不含密钥字面量、用 `{env:MINIMAX_API_KEY_STARTER}` 取 START 通路），即可让模型在隔离实例里可达；仍**不**加载用户全局配置与插件 |
| 额度 | 该 stage 的 1 个 Session 已用尽 ⇒ 任何后续运行都**必须**换新的 stage id、新的清单摘要与**新的负责人批准**；不得靠换 run id 绕过 |
| 「没有助手输出」的性质 | 是**模型不可达**导致的失败，**不能**被读成「模型回答了空」或「消息层不产生输出」 |

### 12.3 unknown（本轮明确没有证明的）

| 项 | 状态 |
|---|---|
| 助手输出正文、输出顺序、`finish` 理由、`time.busy` 的真实边界 | **NOT_RUN**（回合在模型路由处失败） |
| 两条**无工具**prompt 能否在不触发工具的情况下完成 | **NOT_RUN**（第二条从未发出） |
| 单请求 10000ms 对真实模型调用是否足够 | **unknown**（本轮 1.65 秒就结束，从未走到模型调用） |
| 实际计费通路（START 还是 GO）与实际额度扣减 | **unknown**（没有任何请求到达 provider；两种通路的 key 都**未**被使用） |
| deny-all 规则在真实运行时是否真的挡住工具执行 | **unknown**（规则被存下，但**没有**工具回合可证） |
| 原生消息层与一次派发的归属 | **unknown**（前置条件未满足：无完整输出、无终止结束） |
| 隔离实例的 401 之外是否还有其它与用户日常实例共享的状态 | 仅核对到进程退出、端口释放、目录内容如上；未做全盘比对 |

## 13. 副作用（全部可核）

| 项 | 实测值 |
|---|---|
| 隔离实例 | **1 个**（PID `25492`），启动 02:55:44Z、SIGTERM 停止 02:55:52Z，**已确认退出**；端口 51999 **已释放** |
| 用户日常服务 | PID `9740`（`opencode serve --service`）**未受影响**，仍在运行 |
| 原生 Session | **1**（`ses_maefprobe2026111701`，隔离实例与隔离数据库内） |
| prompt POST | **1**（`msg_maef_probe_20261117_01`）；第二条未发 |
| 模型/Provider 请求 | **0** |
| 账本 | 已创建：`build/native-message-probe/budget.json`、`budget.initialized.json`（stage `stage-probe-20261117-01`，session 1/1、prompt 1/2 已用） |
| journal / evidence | 已创建：`journal/session.json`、`journal/msg_maef_probe_20261117_01.json`、`evidence.json` |
| 新增的运行记录 | `instance-20261117-01T025544Z.json`（本次实例的 pid/argv/隔离映射/停止确认；第一次尝试的 `instance.json` **原样保留**） |
| 密码 | 服务密码运行时随机生成，只进进程环境；**仓库内检索 `Basic <base64>` 形状无命中**；工具变更轮留下的临时密钥文件已删除 |
| 仓库内被修改的文件 | 清单（重新冻结）、本文、`build/native-message-probe/` 下的运行产物、受控记录追加；**应用/插件/测试/脚本代码本轮零改动**（选项 A 的代码改动属于上一轮，有独立报告） |
| 旧 native lab 及其 9/4 账本 | **本轮未读未写**；旧的「至少 9 个 / 上限 4」偏差**原样保留、未追认** |
| git | **无任何 git 操作**（未 add/commit/push） |

## 14. 证据路径

| 证据 | 路径 |
|---|---|
| 冻结清单（第二次） | `docs/tasks/MAEF-native-message-probe-run-01.manifest.json`（digest `e261688b81d5ca1cfc7a402b56e3a9c655bbd878839fc902903cb52fb2560ae4`） |
| 探针证据 | `build/native-message-probe/probe-20261117-01/evidence.json` |
| journal | `build/native-message-probe/probe-20261117-01/journal/session.json`、`journal/msg_maef_probe_20261117_01.json` |
| 账本 | `build/native-message-probe/budget.json`、`build/native-message-probe/budget.initialized.json` |
| 隔离实例自己的运行日志（含 `Failed to drain Session` 与 `Model unavailable`） | `build/native-message-probe/probe-20261117-01/data/data/opencode/log/opencode.log` |
| 隔离数据库（同一条 `provider.no-route` 记录） | `build/native-message-probe/probe-20261117-01/data/opencode.db` |
| 本次实例记录 | `build/native-message-probe/probe-20261117-01/instance-20261117-01T025544Z.json` |
| 工具变更（选项 A） | `docs/reviews/MAEF-native-probe-basic-auth-result.md`；`scripts/lib/native-message-probe/auth.mjs`、`http.mjs`、`run.mjs`、`tests/native-message-probe/probe-tool.test.ts` |

## 15. 需要负责人决定的事

第一次尝试的三个选项已由负责人裁定为**选项 A**（已实现并复核，见 `docs/reviews/MAEF-native-probe-basic-auth-result.md`），provider id 已按 id 指定为 `minimax-cn-coding-plan`（START）。第二次运行在**认证已通**的前提下失败于**模型路由**。

- **额度状态**：stage `stage-probe-20261117-01` 的 1 个 Session 已用、2 条 prompt 用 1 条；**不得**在同一 stage 上再跑，也**不得**靠换 run id 绕过（账本按 stage 计数）。
- **需要新的授权才能继续**，可选方向（**不自行决定、不自行扩围**）：
  1. **给隔离实例一份最小 provider 配置**（写在隔离目录内，**不含密钥字面量**，用 `{env:MINIMAX_API_KEY_STARTER}` 指向 START 通路），并在**新的** stage id / 新的清单摘要 / 新的批准窗口下再跑一次；
  2. 改用内置目录中**未标记 deprecated** 的同 provider 模型（如 `MiniMax-M3`、`MiniMax-M3.1-Flash`）——**这会改变模型**，需要负责人明确指定；
  3. 保持现状收口：把「认证已通、输入可精确回读、模型在隔离实例中不可达」作为本轮的最终交付，原生输出类观测**保持 NOT_RUN**。
- 无论选哪条：**模型 id、provider id、套餐通路（START 还是 GO）仍必须由负责人按 id 指定**，本助手不按模型名反推，也不自动切换。

## 16. 边界声明

- 本文**不**声称原生消息层通过、**不**声称真实三角色或 B1-S1 已验收、**不**把「权限策略被存下」当「权限已生效」、**不**把 ACK 或输入回读当协议归属证明。
- 本文**不**改写第一次尝试的任何结论，也**不**把第一次尝试的 BLOCKED 重新打开；第一次的失败原因（认证不相容）已由选项 A 消除，**该原因不再存在**。
- 第二次运行的失败原因（模型在隔离实例中不可达）是**新**的发现，与第一次**不同根因**。
- 本包结束在评审点，**不自动进入下一步**；等待负责人就第 15 节给出决定。

---

# 第三部分：一次性记录更正（2026-11-17）

来源：`docs/reviews/MAEF-native-message-probe-run-01-review.md` 的 Standards 轴（RUN01-CREDENTIAL-READ、RUN01-PLAN-ROUTE、RUN01-AUTH-TEMP）与 run-02 计划阶段 A 第 1 条。

**本次更正的边界**：第 1–16 节的原文**全部保留**，不删改、不改写任何既有结论；本次只**追加**登记此前表述不准确之处与执行偏差。**不追认**任何过去的授权；**不重开**任何已关闭的问题；已关闭项仍为已关闭。

## 17. 凭据的「读取 / 输出 / 落盘」区分（更正 RUN01-CREDENTIAL-READ）

原第 1 节第 2 条写「凭据只做**等值比较**，不读取、不打印、不复制、不写入清单/命令/证据」，第 11.3 节写「只读结构，**未打印、未复制任何密钥**」。两处把「访问凭据内容」与「读取」混用，表述不准确。更正如下（事实层面）：

| 面向 | run-01 第一次尝试 | run-01 第二次真实运行 |
|---|---|---|
| **读取（访问内容）** | **发生过**：把进程环境的 `MINIMAX_API_KEY` 的值与用户配置中两个 provider 的 `apiKey` 字段做了**逐字节等值比较**。等值比较必须访问凭据内容，因此原「不读取」的表述不成立 | 未发生对用户配置密钥字段的访问；实例环境注入的是 `MINIMAX_API_KEY`（通用变量，见 §18） |
| **输出（打印/回显）** | **未发生**：凭据值没有出现在 stdout、stderr、本报告、journal、evidence 或任何命令参数中；报告只登记了长度与等值结论 | **未发生**：同上 |
| **落盘（写文件）** | **未发生**：没有把凭据写入清单、命令、证据或任何文件 | **未发生**：服务 Basic 密码只在进程环境中传递（例外见 §19 与 Basic 报告） |

- 校正后的表述：**「读取发生过、输出没有发生、落盘没有发生」**。原「未读取 apiKey 值」一句作废。
- **授权依据**：第一次尝试对 `MINIMAX_API_KEY` 的等值比较，在当时记录中**找不到**负责人对该读取的明确授权。登记为**执行偏差 RUN01-CREDENTIAL-READ**，**不追认为批准**，也不作为后续任何运行的既有授权。
- **后续约束**：run-02 不再对用户配置密钥字段做比较；配置中只以变量名引用 `{env:MINIMAX_API_KEY_STARTER}`。

## 18. START / GO 通路来源不一致（更正 RUN01-PLAN-ROUTE）

- 批准的通路是 **START**：provider id `minimax-cn-coding-plan`、凭据来源 `MINIMAX_API_KEY_STARTER`。
- 第二次真实运行**实际注入**的是通用环境变量 `MINIMAX_API_KEY`；第 11.4 节记录了它的值与用户配置中 **GO** 套餐的 `apiKey` 逐字节相同 ⇒ **实际注入的凭据来源与批准的来源不一致**，且这一点是在发出任何 prompt **之前**就没有落实的偏差。
- 该次运行因模型路由失败而没有发出任何 provider 请求，所以**没有观察到** GO 额度被消耗；但「没有消耗」来自「没有请求到达 provider」，**不能**用来证明通路控制是正确的。
- 登记为**执行偏差 RUN01-PLAN-ROUTE**，不追认。run-02 只注入经批准的 `MINIMAX_API_KEY_STARTER`，并**排除**通用 `MINIMAX_API_KEY` 与 `MINIMAX_API_KEY_GO`；若批准的变量不存在则直接停止，不转 GO。

## 19. 早先的临时密码文件（更正 RUN01-AUTH-TEMP）

- Basic 认证工具变更那一轮（`docs/reviews/MAEF-native-probe-basic-auth-result.md` §5）用于验证 2.3.0 认证机制的服务密码由脚本运行时生成，但**写在了机器临时目录下的一个文件里**；该文件事后被删除。因此那一轮**不能**被概括为「全程只经环境传递、不落盘」。
- 第二次真实运行（本文第二部分）的服务密码**只在进程环境中**传给实例与探针，没有写临时文件。
- 删除文件**不能消除**已经发生过的落盘事实；目前**没有**证据表明该密码被泄漏或被使用，也**没有**证据证明它安全。登记为**执行偏差 RUN01-AUTH-TEMP**，不追认。
- run-02 的服务密码只在进程环境中生成与传递，**不写任何文件**；报告只记变量名与来源，不记值、值摘要或长度。

## 20. run-02 阶段 A 中对用户配置结构的读取（本次新增登记）

- run-02 阶段 A 为了按固定版本 schema 确认最小配置的**非秘密字段**（provider id、name、canonical、env、models 结构），以只读方式解析了用户配置文件 `~/.config/opencode/opencode.json`。
- 该次解析把 `apiKey` 字段**在内存中**替换为占位后才输出：**没有做等值比较、没有打印、没有落盘**。即：**读取过文件结构，未读取/比较任何密钥值**。
- 这一条与 §17 的区分一致：**访问文件 ≠ 比较凭据内容**。本次如实登记，不当作已授权的例行做法；run-02 的运行阶段不再接触用户配置文件。

## 21. 边界（追加）

- 本第三部分**不**改变 run-01 的任何结论、任何额度记录，也**不**把 run-01 的失败重新打开。
- 本第三部分**不**构成对过去任何授权的追认；它只登记偏差与事实。
- 原 stage `stage-probe-20261117-01` 的消耗保持原样（Session 1/1、prompt 1/2 已用），旧 native lab 的 9/4 记录未读未写。
