# 原生探针客户端：Basic 认证支持（负责人授权选项 A）——交付报告

日期：2026-11-17。`F:/projects/MAEF`，分支 `b1-dev`，HEAD `ea65e43`（加未提交工作区）。

- 授权来源：负责人在本轮评审点上的明确选择——**选项 A「为探针客户端增加 Basic 认证支持」**，并指定 provider id 为 **`minimax-cn-coding-plan`（Token Plan-START）**。
- 阻塞来源与第一次尝试的交付：`docs/reviews/MAEF-native-message-probe-run-01-result.md`（第 1 次尝试在**任何模型调用之前** BLOCKED，根因是客户端与 2.3.0 隔离实例的认证机制不相容）。
- 受控记录：`.sop/tasks.json`（任务 `B1-S1-D`）、`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/state.json`、`docs/PROJECT_STATUS.md`。

---

## 0. 本轮做了什么、没做什么

**做了**：为原生消息探针的 HTTP 客户端增加 **HTTP Basic 认证支持**，并在预算预留**之前**加一道**缺凭据即拒绝**的门禁；配套替身测试 6 项（A-1…A-6）；用一次真实隔离实例验证了 2.3.0 的认证机制。

**没做（本轮仍为 NOT_RUN）**：原生 Session **0**、prompt POST **0**、模型/Provider 请求 **0**、用户会话盘点 **0**、Desktop 注册 **0**、git 变更操作/提交/push **0**、发布/部署/生产访问 **0**。本轮**没有**发出任何模型请求。

**证据的性质**：替身测试证明的是**工具行为**；对 2.3.0 真实服务的一次 `GET /api/info` 证明的是**服务端的认证机制**。两者都**不**证明原生消息层的行为。

---

## 1. 2.3.0 的认证机制（先核实，后写代码）

**来源**：本机 2.3.0 二进制 `…\@opencode\cli\bin\opencode.exe` 的只读字符串与代码段（未修改本体）。

| 事实 | 出处（二进制中的代码） |
|---|---|
| 服务端有独立的认证配置层，**用户名被固定为 `opencode`** | `@opencode/ServerAuthConfig`：`static configLayer(e){return Ot(this,this.of({...e,username:"opencode"}))}` |
| 密码来自环境，先 `OPENCODE_PASSWORD`，再回退 `OPENCODE_SERVER_PASSWORD` | `var Gpe=VG("OPENCODE_PASSWORD").pipe(YR(()=>VG("OPENCODE_SERVER_PASSWORD")),Oa(void 0))` |
| 认证开启的条件是密码非空；密码为空时服务端**自己生成随机密码**并在启动时打印 | `CM(e){return He(e.password)&&e.password.value!==""}`；启动输出 `server password <随机值>` |
| 比较用名称+密码，且**名称必须相等** | `DM(e,a){if(ue(a.password)||e.username!==a.username)return!1; …}` |
| 请求头形式是 `Authorization: Basic <base64>`，解析后按第一个 `:` 切分名称与密码 | `BM(e)`：`/^Basic\s+(.+)$/i.exec(e.headers.authorization??"")` → `I1` |
| 无凭据时返回 401（对非浏览器请求不带 `WWW-Authenticate`） | `Og(e)`：`{_tag:"UnauthorizedError",message:"Authentication required"}`，状态 401 |
| 这两个环境变量**不会**被继承给子进程 | `NW()`：过滤掉 `OPENCODE_PASSWORD` 与 `OPENCODE_SERVER_PASSWORD` |

**实测（真实 2.3.0，一次隔离实例，`GET /api/info`）**：

| 请求 | 结果 |
|---|---|
| 不带 `Authorization` | **401** |
| `Basic base64("opencode:<错密码>")` | **401** |
| `Basic base64("opencode:<环境变量中的密码>")` | **200**，正文 `{"version":"2.3.0","pid":…,"urls":["http://127.0.0.1:51999"],…}` |

⇒ 结论：**设置 `OPENCODE_PASSWORD` 后，服务端使用该密码**（而不是随机密码），且用户名的固定值 `opencode` 与上面的代码一致。机制成立，无需绕行。

---

## 2. 代码改动（受控、最小）

| 文件 | 改动 | 位置 |
|---|---|---|
| `scripts/lib/native-message-probe/auth.mjs` | **新增**：读取服务端凭据并构造 `Authorization` 头 | `SERVER_USERNAME="opencode"`；`PASSWORD_ENV_NAMES=["OPENCODE_PASSWORD","OPENCODE_SERVER_PASSWORD"]`（与运行时同序）；`readServerAuth(env)`；`basicAuthHeader(auth)` |
| `scripts/lib/native-message-probe/http.mjs` | 请求带上认证头 | `requestJson` 新增 `auth` 参数；未显式给出时读环境；`headers` 增加 `authorization`（`http.mjs:152` 附近） |
| `scripts/lib/native-message-probe/run.mjs` | **预算预留之前**的缺凭据门禁 | 新增第 7 步：`readServerAuth()===null` ⇒ 抛 `ProbeError("missing_credentials")` ⇒ **退出码 3、零请求、零写入**；其后各步编号顺延（8…13） |
| `tests/native-message-probe/probe-tool.test.ts` | 替身可要求认证；新增 A-1…A-6；测试进程默认带一个运行时构造的密码（真实调用者也必须带） | `StubMode.requireAuth`、`StubNative.authorizations`、`runProbeTool(args, env?)` |

**为什么要有第 7 步那道门禁**：探针**先预留预算、后发第一个请求**。没有凭据时服务端只回 `401`，一次这样的执行会白白占用批准的 1 Session / 2 prompt 额度却零观测。门禁放在**预算预留之前**，退出码 3（拒绝、零请求、零写入），额度不受影响。

**密码的处置规则**（写进 `auth.mjs` 的文件头）：只从**进程环境**读取；**不**进清单、**不**进 journal、**不**进证据、**不**进 stdout/stderr、**不**打印。请求头只用于这一次请求，不被记录。退一步说，`redact.mjs` 本就把 `Basic <base64>` 形状的值当作凭据形状脱敏（`CREDENTIAL_VALUE` 第 5 项），属于双保险。

---

## 3. 行为证据（真实退出码）

替身可要求 Basic 认证（用户固定 `opencode`），未通过时按 2.3.0 的形状回 401。

| ID | 场景 | 结果 |
|---|---|---|
| **A-1** | 环境 `OPENCODE_PASSWORD` = 正确密码 | **exit 0**；替身看到的**每一个**请求头都是 `Basic base64("opencode:<密码>")`；prompt 请求 **2** |
| **A-2** | 只有 `OPENCODE_SERVER_PASSWORD` | **exit 0**（第二个名字可用，与运行时同） |
| **A-3** | 两个名字都在 | **exit 0**，用的是**第一个**名字的值（与运行时同序） |
| **A-4** | 环境里**没有**任何密码 | **exit 3**；stderr 说明缺哪个环境项；**替身收到 0 个请求**；**账本未创建**（预算未预留）、**证据未创建** |
| **A-5** | 密码**错误** | **exit 1**；`outcome != "completed"`；`session.created=false`；**prompt 请求 0**（不产生成功结论） |
| **A-6** | 正确密码 | **exit 0**；stdout、stderr、journal、evidence、账本中**都找不到**该密码 |

**回归**：根测试 **442 项 / 31 个文件**通过（上一包 436 项 / 31 文件，**+6**）；探针替身测试 **91 项**（上一包 85 项，+6）；`npx tsc -b tsconfig.build.json --force` 退出码 0；`npx eslint packages tests --max-warnings 0` 与新脚本单独 lint 退出码 0；`node scripts/security-gate.mjs` 退出码 0；`python scripts/validate-kit.py` 退出码 0（11 schema / 11 正例 / 80 负例）。

**测试替身的一处必要改动**：旧用例直接把工具 spawn 出去、环境里没有密码，第 7 步的门禁按设计拒绝了它们（exit 3）。因此测试进程现在**默认带一个运行时构造的密码**（不进仓库），`T2-11` 直接 spawn 的子进程也显式带上——这与真实调用者必须带密码的事实一致，不是为绕过门禁而放宽门禁。

---

## 4. 限制与仍未证明的事

- **替身通过 ≠ 原生通过**：A-1…A-6 证明的是**工具行为**；对真实 2.3.0 的一次 `GET /api/info`（200/401/401）证明的是**服务端的认证机制**。**原生消息层的一切观测仍然 NOT_RUN**。
- **客户端侧的机制**在真实实例上只验证到「`GET /api/info` 能过认证」这一层；`POST /api/session`、`prompt`、`message` 这些路由在带认证时是否仍按固定 2.3.0 的 wire 形状回答，**要等真实运行才知道**。
- **用户名固定为 `opencode`** 是 2.3.0 的行为（见第 1 节），不是本工具的选择；若将来换版本，认证机制要**重新核实**，不得沿用。
- **凭据错时的行为**：预算**已经**被预留（凭据存在但不对），运行 exit 1，额度被消耗。这是「凭据存在但错误」与「凭据缺失」的本质差别，本轮不隐藏。
- **口令的生成与保管**仍属调用者责任：本工具**不**生成、**不**存储、**不**打印服务密码。
- 「deny-all 是否在真实运行时生效」「单请求 10000ms 对真实模型调用是否足够」「实际费用与额度扣减」**依旧 unknown**。

---

## 5. 本轮的副作用（全部可核）

| 项 | 实测 |
|---|---|
| 隔离原生实例启动 | **1 次**（PID `16652`，认证机制验证用）：数据/配置/状态/缓存/数据库全在 `build/native-message-probe/probe-20261117-01/` 内、回环 `127.0.0.1:51999`、环境白名单、只发 `GET /api/info` **3 次**（401/401/200），**无 Session、无 prompt、无模型请求** |
| 该实例的当前状态 | **已停止并确认退出**（`Get-Process` 查不到），端口 51999 **已释放** |
| 用户日常服务 | PID `9740`（`opencode serve --service`）未受影响，仍在运行 |
| 探针账本 / journal / evidence | **未创建**（探针工具本轮未执行） |
| 仓库内被修改的文件 | `scripts/lib/native-message-probe/auth.mjs`（新增）、`http.mjs`、`run.mjs`、`tests/native-message-probe/probe-tool.test.ts`、本报告，以及受控记录追加；**应用与插件代码零改动**，**无依赖安装**，**无 git 操作** |
| 密码 | 验证用密码由脚本运行时随机生成，**只写在机器临时目录**，**未写入仓库**；实例的 `OPENCODE_PASSWORD` 亦被 2.3.0 过滤，不会传给孙进程 |
| native lab 及其 9/4 账本 | **本轮未被读写**；旧的「至少 9 个 / 上限 4」偏差**原样保留、未追认** |

---

## 6. 下一步

本包只交付**工具侧**的变更。真实运行的清单需要重新冻结（授权范围变了 ⇒ 摘要变了 ⇒ 需要负责人对新摘要的批准），并在批准后由调用方以同一密码启动隔离实例并执行一次真实运行。**本轮不自动进入下一步**，停在此处等待负责人复核。

---

## 7. 一次性记录更正（2026-11-17，依据 run-01 复核与 run-02 计划阶段 A）

来源：`docs/reviews/MAEF-native-message-probe-run-01-review.md` 的 RUN01-AUTH-TEMP（并与 RUN01-CREDENTIAL-READ、RUN01-PLAN-ROUTE 交叉）。

**边界**：第 0–6 节的原文全部保留；本次只**追加**登记。**不追认**任何过去的授权，**不重开**已关闭的问题。

### 7.1 临时密码文件（原 §5「密码」行的更正）

原 §5 写「验证用密码由脚本运行时随机生成，**只写在机器临时目录**，**未写入仓库**」。这句话本身是事实，但它与第 2 节「密码的处置规则」（只从进程环境读取、不进清单/journal/证据/输出）描述的是**两件不同的事**：

- **工具代码的规则**（第 2 节）：`scripts/lib/native-message-probe/auth.mjs` 只从进程环境读取服务密码，不打印、不写盘——**这一条成立且未被违反**。
- **本轮验证脚本的行为**（第 5 节）：用于验证 2.3.0 认证机制的那次脚本，把运行时生成的服务密码**写进了机器临时目录下的一个文件**，事后删除。

⇒ 本轮**不能**被概括为「全程只经进程环境传递、不落盘」。登记为**执行偏差 RUN01-AUTH-TEMP**：落盘确实发生过，文件已删除；目前**没有**证据表明该密码被泄漏或被使用，也**没有**证据证明它安全。**不追认**为合规做法。

### 7.2 与凭据读取相关的事实（交叉引用）

- run-01 第一次尝试曾把进程环境的 `MINIMAX_API_KEY` 与用户配置的 `apiKey` 做**逐字节等值比较**：这意味着**访问过凭据内容**（但没有打印、没有落盘）。原报告里「不读取」的表述已由 `docs/reviews/MAEF-native-message-probe-run-01-result.md` 第 17 节更正为「读取发生过、输出没有发生、落盘没有发生」。
- 本工具变更轮**没有**读取用户配置的密钥字段，也没有发出任何模型请求。

### 7.3 对后续运行的约束

- 服务密码只在进程环境中生成与传递，**不写临时文件、不写仓库**；报告只记变量名与来源，不记值、值摘要或长度。
- 探针客户端从进程环境读取密码这一行为**保持不变**（`auth.mjs` 未被本轮修改）；本轮**没有**改动应用、插件、测试或脚本代码。
