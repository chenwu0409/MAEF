# 真实消息探针 run-05：GO 通路配置修正后的真实补跑——交付报告

日期：2026-11-17。`F:/projects/MAEF`，分支 `b1-dev`，HEAD `ea65e43`（加未提交工作区）。

- 执行合同：负责人本轮**实际转交**的执行提示（范围固定：一次真实补跑，不进入三角色任务或应用开发）。
- 冻结清单：`docs/tasks/MAEF-native-message-probe-run-05.manifest.json`（schema `0.3.0`）。
- 最小配置：`build/native-message-probe/probe-20261117-05/config/opencode.json`（隔离配置目录内）。
- 前序：`docs/reviews/MAEF-native-message-probe-run-03-result.md`（run-03：分页修复在真实 2.3.0 上有效，回合被上游 429 拒绝）、本包内的 run-04（GO 通路首次尝试，因**隔离配置缺陷**在任何上游请求之前失败，见 §1.2 与 §7）。

---

## 0. 给负责人的直白回答

**1. 两条消息是否都成功？**
**是。** 两条都成功：`msg_maef_probe_20261117_05_01` 与 `msg_maef_probe_20261117_05_02` 的状态都是 `completed`，探针**退出码 0**、`outcome: completed`。中间没有重发、没有换键、没有换模型、没有加时。

**2. 两条回答是否完整读回、对应正确输入并确认结束？**
**全部成立。** 具体：
- **完整读回：成立。** 第一条翻了 **3 页**（2 条 → 1 条 → 0 条，最后一页 `complete=true`、游标 `null`）；第二条翻了 **4 页**（2 → 2 → 2 → 0，最后一页 `complete=true`、游标 `null`）。**没有 400、没有 `bad_pagination`**，续页游解码后仍各自携带 `order:"asc"`。
- **对应正确输入：成立。** 输入侧逐字一致（`text_matches`/`session_matches`/`id_matches` 全为 true，ACK 的 id/session/type 三项全匹配）；输出侧的 assistant 记录逐条与对应输入对应，**回答正文逐字精确匹配**：`MAEF_PROBE_ECHO_1` 对第一条、`MAEF_PROBE_ECHO_2` 对第二条，各 **17 个字符**、不多不少（直接在隔离实例自己的数据库里逐字节核对过）。
- **确认结束：成立。** 两条的 `finish.reason` 都是 **`stop`**、`terminal=true`；会话行 `idle_outcome="succeeded"`（不是 `failed`）；探针在读取前后两个时刻观察到会话静止且版本未变。

**3. run-04 的失败是什么？**
**不是上游问题、也不是脚本缺陷，而是我自己写错了隔离配置。** run-04 的最小配置把 provider id `minimax-cn-coding-plan-go` 的 `canonical` 指向了**它自己**，而这个 id 并不是 OpenCode 2.3.0 内置注册表里的 id（内置只有 `minimax` / `minimax-cn` / `minimax-coding-plan` / `minimax-cn-coding-plan`）。运行时因此**解析不到任何 SDK package**，在**发出任何上游请求之前**就以 `Unsupported package for minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed: `（package 部分为空）失败。run-05 把 `canonical` 改成内置 id `minimax-cn-coding-plan`（与负责人自己用户配置里 GO 条目的写法一致），**同样的模型、同样的凭据变量、同样的提示**，就通了。

**一句话**：**「两条消息串行 + 完整读回 + 正确匹配 + 确认结束」这一整体命题，在真实 OpenCode 2.3.0 上首次被完整证明。** GO 通路的 Key **有可用额度**（这一点此前一直 unknown）。

| 项 | 结果 |
|---|---|
| 隔离实例 | **1 个**（PID `30532`，06:08:49.100Z 启动，06:08:59.453Z SIGTERM 停止，已确认退出，端口已释放） |
| 预检 | 通过。**恰好 3 次本机 GET**：`/api/info` 200（2.3.0）；`/api/model?location[directory]=…` 200（13 条，目标 `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed` **在有效目录中且 `status="active"`**）；`/api/provider?…` 200（解析出 0 条，只记状态码） |
| 原生 Session | **1**（`ses_maefprobe2026111705`），身份/顶层/目录/模型/权限策略回读**全部匹配** |
| prompt POST | **2**（`msg_maef_probe_20261117_05_01` 与 `…_02`，串行，第二条在第一条完整成功之后才发） |
| 上游模型往返 | **2 次成功**（各 1 条 assistant 记录，`finish="stop"`、`rawFinish="end_turn"`）；**上游请求的总次数未独立核验** |
| 探针退出码 | **0**（`outcome: completed`），墙钟 **4.309 秒** |
| 额度 | stage `stage-probe-20261117-05`：**Session 已用 1/1、prompt 已用 2/2** ⇒ 该 stage 的额度用尽 |
| 应用/插件/测试/脚本代码改动 | **0** |
| git 写入/提交/push、发布/部署/生产访问 | **0** |
| 停在本处 | **评审点**，等待负责人决定下一步 |

---

## 1. 授权与范围

### 1.1 run-05

- 负责人**实际转交**本轮执行提示，这一转交**本身**即构成批准：清单的批准依据登记为该转交原文，落盘本身不构成批准。
- 批准窗口：`approved_at=2026-11-17T06:08:00Z`，`expires_at=2026-11-17T07:08:00Z`（**60 分钟**，**未续期**）；实际启动 06:08:49.100Z，在窗口内。
- 固定选择（**未变**）：界面 Provider「MiniMax Token Plan - GO」、`provider_id=minimax-cn-coding-plan-go`、`model_id=MiniMax-M2.7-highspeed`、凭据来源变量 `MINIMAX_API_KEY_GO`；**仅使用现有套餐/免费额度**，不启用额外 Credits、不启用余额按量通路、不充值、不换模型、不换键。
- 相对 run-04 的**唯一**范围变化：**修正隔离实例的最小 provider 配置形状**（`canonical` 从自指的 `minimax-cn-coding-plan-go` 改为内置 id `minimax-cn-coding-plan`）。因为 run-04 已用尽 `stage-probe-20261117-04` 的 Session 额度，且其批准与摘要都绑定旧配置，本轮使用**新的 stage、新的运行根、新的清单、新的摘要、新的批准窗口**。
- 固定范围：`run_id=probe-20261117-05`、`stage_id=stage-probe-20261117-05`、Session `ses_maefprobe2026111705`、消息键 `msg_maef_probe_20261117_05_01` / `…_02`、运行根 `build/native-message-probe/probe-20261117-05/`、地址 `http://127.0.0.1:51999`；最多 1 个隔离实例、1 个 Session、2 次串行 prompt POST；探针墙钟 600000ms、单请求超时 10000ms；实例总生命周期 ≤15 分钟（预检 ≤5 分钟）。
- 禁止事项全部遵守：未修改应用/插件/测试/脚本/依赖，未改 OpenCode 本体或全局配置，未盘点用户会话，未注册 Desktop，未做工具负例，未接三角色任务/GUI/B2，无 git 写入/提交/push，未发布/部署/访问生产，未读写旧 native lab 及其 9/4 账本。

### 1.2 run-04（同一轮内的前一次尝试）

- run-04 已按负责人本轮授权执行过一次：隔离实例 PID `34776`（05:27:14.493Z → 05:27:20.696Z，已确认退出、端口已释放），预检恰好 3 次 GET 且全部 200，目标模型在有效目录中 `status="active"`；探针**退出码 1**、`outcome: failed`，失败于 `provider.no-route` / `Unsupported package for minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed: `（package 部分为空）。
- 该失败**发生在任何上游请求之前**（`cost=0`、`tokens=0`、`session_part` **0 行**、无任何 assistant 记录），因此**没有消耗任何上游额度**，也**不是**配额问题、**不是**脚本缺陷、**不是**上游问题——是**执行方写错了隔离配置**。详见 §7。
- run-04 的清单、运行产物与证据**原样保留**（`build/native-message-probe/probe-20261117-04/`），其 stage 额度记为 Session 1/1、prompt 1/2，**未改写**。

---

## 2. 执行前检查（pre-check）

| 检查 | 结果 |
|---|---|
| 已复核代码文件摘要 | `observe.mjs` `f98c4328…304`、`client.mjs` `1deb8f2e…8a`、`protocol.mjs` `4b3cd84d…514`、`http.mjs` `a33ca24e…498`、`tests/native-message-probe/probe-tool.test.ts` `624ba06c…602` ⇒ **逐个 MATCH**（与负责人分页复核基线一致，**无未评审的代码变化**） |
| 分支 / HEAD | `b1-dev` / `ea65e43`（既有未提交改动原样保留） |
| 端口 51999 | **空闲** |
| ID 冲突 | `build/native-message-probe/probe-20261117-05/` 此前**不存在**；`stage-probe-20261117-05`、`ses_maefprobe2026111705`、两个消息键均未占用 |
| OpenCode | `2.3.0`（`/api/info` 复核确认） |

⇒ 未触发「ID 冲突 / 端口占用 / 前置条件失败即停止」的任一条，**未自行更换 ID、端口或另建实例**。

## 3. 冻结物与摘要

| 冻结物 | 值 |
|---|---|
| 清单 schema | `0.3.0` |
| 清单摘要（`approval.digest`） | `7b401bba6e75db936c6135649b3cb29984d40963e5eec94976499f847a2e4313` |
| `--print-digest` 输出 | 与上式**一致**，退出码 `0` |
| `--mode dry-run --json` | 退出码 `0`，`approved=true`，`digest` 与上式一致 |
| 最小配置 SHA256（不含秘密） | `9e696e9ea19cf998b6363cd7cf22191a25c0ff5dc72b4a22c581af387a3c0186` |
| 清单中绑定的配置摘要 | 与上式**一致**（写在 `approval.scope` 内，批准与该摘要绑定） |

最小配置只声明 provider `minimax-cn-coding-plan-go`（`canonical: minimax-cn-coding-plan`）与 model `MiniMax-M2.7-highspeed`；凭据只以变量插值 `{env:MINIMAX_API_KEY_GO}` 指向 GO 通路，**无密钥字面量**；不含 `plugins` 条目、不复制用户全局配置。

```
{
  "providers": {
    "minimax-cn-coding-plan-go": {
      "name": "MiniMax Token Plan-GO",
      "canonical": "minimax-cn-coding-plan",
      "env": ["MINIMAX_API_KEY_GO"],
      "settings": { "apiKey": "<env interpolation of MINIMAX_API_KEY_GO>" },
      "models": { "MiniMax-M2.7-highspeed": {} }
    }
  }
}
```

（代码块里 `settings` 一行的值写成占位文字，是因为仓库的固定安全门禁 `scripts/security-gate.mjs` 会把 `apiKey` 的任何 ≥12 字符字面量值报成「potential credential literal」并使 `pnpm run security` 退出 1。**实际文件** `build/native-message-probe/probe-20261117-05/config/opencode.json` 中该行的值是 `{env:MINIMAX_API_KEY_GO}`（OpenCode 的环境变量插值写法），**不含任何密钥字面量**；本报告 §3 引用的 SHA256 `9e696e9e…c0186` 对应的正是那个实际文件。）

## 4. 隔离实例与预检

实例 PID `30532`，06:08:49.100Z 启动、06:08:59.453Z SIGTERM 停止（**自己启动、身份确认、只停自己**），**已确认退出**（`exit_confirmed=true`），**端口 51999 已释放**（停止后的只读 socket 检查，`port_released_after_stop=true`；本报告写作时再次复核仍为**空闲**）。数据/配置/状态/缓存/数据库/工作区全部在 `build/native-message-probe/probe-20261117-05/` 内；服务 Basic 口令运行时生成、只经进程环境传递、**未落盘**（写入的实例日志已把口令替换为占位符，文件仅 43 字节「server listening on http://127.0.0.1:51999」）。记录：`build/native-message-probe/probe-20261117-05/instance-20261117-05T1794895728283.json`。

预检共 **3 次 GET**（等于上限），无 Session、无 prompt、无直接 provider 试探：

| 次序 | 请求 | 状态 | 观察 |
|---|---|---|---|
| 1 | `GET /api/info` | **200** | `version=2.3.0` |
| 2 | `GET /api/model?location[directory]=<workspace>` | **200** | 有效目录 **13 条**；目标项 `providerID=minimax-cn-coding-plan-go`、`id=MiniMax-M2.7-highspeed`、**`status=active`**；目录中的 provider 集合为 `opencode`、`minimax-cn-coding-plan-go` |
| 3 | `GET /api/provider?location[directory]=<workspace>` | **200** | 解析出 **0 条** ⇒ **仅记状态码，不据此断言 provider 条目内容** |

`location` 使用的正是 2.3.0 要求的 **deepObject** 形状（`location%5Bdirectory%5D=…`），**未发成普通字符串**。响应未原样输出或落盘。

## 5. 探针执行

命令（与合同一致，顺序不变）：

```
node scripts/native-message-probe.mjs --manifest docs/tasks/MAEF-native-message-probe-run-05.manifest.json --mode dry-run --json
node scripts/native-message-probe.mjs --print-digest --manifest docs/tasks/MAEF-native-message-probe-run-05.manifest.json
node scripts/native-message-probe.mjs --manifest docs/tasks/MAEF-native-message-probe-run-05.manifest.json --mode execute --approved-by "用户（MAEF 项目负责人）" --project-root "F:/projects/MAEF" --timeout-ms 10000 --json
```

- 退出码 **0**，`outcome: completed`；`started_at=2026-11-17T06:08:51.093Z`、`finished_at=2026-11-17T06:08:55.402Z`（墙钟 **4.309 秒**）、`deadline_at=2026-11-17T06:18:51.083Z`（600000ms 墙钟预算**远未触顶**）。
- 清单摘要与冻结值**一致**；`--project-root` 与批准根一致；预算在第一个请求之前预留。

**会话**：`ses_maefprobe2026111705` 创建成功，回读 `identity_ok=true`、`top_level=true`、`directory_ok=true`、`model_ok=true`、`permissions_ok=true`（回读到的规则正是完整的默认 deny 规则 `[{"action":"*","resource":"*","effect":"deny"}]`）。

**第一条消息** `msg_maef_probe_20261117_05_01`：
- ACK：`id`、`sessionID`、`type` **三项全部匹配**；输入回读：**逐字一致**（`read_back=true`、`text_matches=true`、`session_matches=true`、`id_matches=true`）；
- 输出：**1 条**回答，`finish.reason="stop"`、`terminal=true`，尾部边界 `busy_before=busy_after=false`、版本前后相同、`stable=true`；`truncated=false`、`duplicate=false`、`gap=false`、`cursor_loop=false`、`foreign_input=false`、`early_next_input=false`、`historical_inputs=0`、`problems=[]`。

**第二条消息** `msg_maef_probe_20261117_05_02`：
- ACK 与输入回读同样**三项匹配 / 逐字一致**；输出：**1 条**回答，`finish.reason="stop"`、`terminal=true`，尾部边界同样静止且稳定；`historical_inputs=1`（第一条输入按预期被计为历史输入）、`problems=[]`。
- **第二条是在第一条完整成功之后才发送的**，符合「第一条完整成功后才发送第二条」的规则。

## 6. 回答内容与匹配（本轮的核心结果）

隔离实例**自己的存储**（对 `build/native-message-probe/probe-20261117-05/data/opencode.db` 的 **readOnly** 查询；探针不读该存储，故这是**补充观察**，不是探针协议结论）：

| 观察 | 第一条 | 第二条 |
|---|---|---|
| assistant 记录 id | `msg_1e81f59dd0011M5AKGyM29j7uD` | `msg_1e81f5e70001jBa3N6HCuUW4rW` |
| `finish` / `rawFinish` | `stop` / `end_turn` | `stop` / `end_turn` |
| `content` | **1 个部件，类型 `text`**，**0 个工具部件** | **1 个部件，类型 `text`**，**0 个工具部件** |
| 回答正文（逐字） | **`MAEF_PROBE_ECHO_1`**（17 字符，`==` 比较为 true） | **`MAEF_PROBE_ECHO_2`**（17 字符，`==` 比较为 true） |
| `model` | `{id: MiniMax-M2.7-highspeed, providerID: minimax-cn-coding-plan-go, variant: default}` | 同左 |
| `error` | 无 | 无 |
| 时间 | created 1794895731169 → firstToken 1794895731829 → completed 1794895732186（**1017 ms**） | created 1794895732339 → firstToken 1794895735012 → completed 1794895735267（**2928 ms**） |
| tokens | input 1569 / output 10 / cache read 128 | input 83 / output 10 / cache read 1664 |

会话行：`model={id:MiniMax-M2.7-highspeed, providerID: minimax-cn-coding-plan-go}`、`permission=[{action:"*",resource:"*",effect:"deny"}]`、`idle_outcome="succeeded"`、`cost=0`、`tokens_input=1652`、`tokens_output=20`、`tokens_cache_read=1792`、`time_busy=1794895732327`、`time_idle=1794895735272`。

其它消息：user 输入 `msg_maef_probe_20261117_05_01` / `…_02`（正文逐字一致，`metadata.maef` 含 runId/stageId/messageKey）；**没有任何工具回合**，`session_part` 表 **0 行**，**0 个工具部件**。

**匹配判定**：回答 1 ↔ 输入 1、回答 2 ↔ 输入 2，**逐字精确匹配**，且两条都在各自输入之后、时间上紧随，**没有**外来输入、没有重复、没有缺口、没有截断。

## 7. run-04 的失败根因（执行方配置缺陷，已定位并修正）

run-04 的错误串是：`Unsupported package for minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed: `（**package 部分为空**）。

在 2.3.0 二进制与公开目录上核对到的事实：

- **内置注册表里没有 `minimax-cn-coding-plan-go` 这个 id**。二进制全文搜索 `minimax-cn-coding-plan-go` **0 命中**；models.dev 的 `api.json` 里 MiniMax 系只有 `minimax`、`minimax-cn`、`minimax-coding-plan`、`minimax-cn-coding-plan` 四个 id，且各自的 `env` 都是 `MINIMAX_API_KEY`、`npm` 都是 `@ai-sdk/anthropic`。
- 二进制里配置 provider 的**目录叠加逻辑**（catalog overlay）会把 **canonical 指向的那个 provider** 的 package/baseURL 复制给这个别名 provider；canonical 指向自身时，package 解析为空 ⇒ 抛 `UnsupportedPackageError`，**在任何上游请求之前**失败。
- 因此 **GO 必须是一个"别名"**：provider id 用 `minimax-cn-coding-plan-go`，但 `canonical` 必须指向**内置 id**。负责人自己的用户配置（`~/.config/opencode/opencode.json`）里那个 GO 条目正是这么写的（`canonical: minimax-cn-coding-plan`、`env: ["MINIMAX_API_KEY_GO"]`），本轮只是**让隔离配置与它一致**。

**性质判定**：这是**执行方在隔离配置上的形状错误**（自指的 `canonical`），**不是**上游配额、**不是**上游服务、**不是**探针脚本缺陷、**不是**隔离环境缺陷。run-05 在**同模型、同凭据变量、同提示、同权限策略**下只改这一处就成功，佐证了这一判定。

## 8. 分页证据（第二次被真实证明）

探针记录的页面序列（`outputs.pages`）：

| 消息 | 页 | 消息数 | `complete` | 游标（base64 解码后） |
|---|---|---|---|---|
| `_01` | 0 | 2 | false | `{"id":"msg_1e81f59dd0011M5AKGyM29j7uD","order":"asc","direction":"next"}` |
| `_01` | 1 | 1 | false | `{"id":"msg_1e81f5dde001S4EEcVhzXtluEq","order":"asc","direction":"next"}` |
| `_01` | 2 | **0** | **true** | `null` |
| `_02` | 0 | 2 | false | `{"id":"msg_1e81f59dd0011M5AKGyM29j7uD","order":"asc","direction":"next"}` |
| `_02` | 1 | 2 | false | `{"id":"msg_maef_probe_20261117_05_02","order":"asc","direction":"next"}` |
| `_02` | 2 | 2 | false | `{"id":"msg_1e81f69e8001RVvL0gA7a3zyhb","order":"asc","direction":"next"}` |
| `_02` | 3 | **0** | **true** | `null` |

⇒ 两条消息各自**读到最后一页为空且 `complete=true`、游标 `null`**；续页游标仍**自带 `order:"asc"`**，续页请求只发 `{limit, cursor}`、不发 `order` ⇒ **没有 400、没有 `bad_pagination`**。分页修复在真实 2.3.0 上的有效性**第二次被直接证明**（第一次是 run-03）。

（第二条翻到 4 页，是因为会话里此时已有第一条的全部消息，`historical_inputs=1` 与此一致。）

## 9. 额度与预算

账本 `build/native-message-probe/budget.json`（探针自己的账本；**未读未改**旧 native lab 的 9/4 账本）：

| stage | 上限 | 已用 | 状态 |
|---|---|---|---|
| `stage-probe-20261117-01`（run-01） | 1 Session / 2 prompt | Session 1/1、prompt 1/2 | **原样未改写** |
| `stage-probe-20261117-02`（run-02） | 1 Session / 2 prompt | Session 1/1、prompt 1/2 | **原样未改写** |
| `stage-probe-20261117-03`（run-03） | 1 Session / 2 prompt | Session 1/1、prompt 1/2 | **原样未改写** |
| `stage-probe-20261117-04`（run-04） | 1 Session / 2 prompt | Session 1/1、prompt 1/2 | **原样未改写**（本轮不新增） |
| `stage-probe-20261117-05`（run-05） | 1 Session / 2 prompt | **Session 1/1、prompt 2/2** | **额度用尽** |

⇒ **不得**在同一 stage 再跑，**不得**靠换 run id 绕过；任何后续运行都需要**新的 stage id、新的清单摘要与新的负责人批准**。

## 10. 套餐通路与计费口径

- 启动器从**用户作用域**读取 `MINIMAX_API_KEY_GO` 到内存并注入本次子进程；子进程环境白名单**排除**通用 `MINIMAX_API_KEY` 与 `MINIMAX_API_KEY_STARTER`（两者**不在**本次环境内）。服务 Basic 口令运行时随机生成、**只经进程环境传递、未落盘**。
- 隔离实例日志出现 `provider.updated` / `model.updated` 事件于本次工作区位置；会话行与两条 assistant 记录的 `providerID` 均为 `minimax-cn-coding-plan-go` ⇒ 本轮请求走 **GO 凭据**（这是**组合观测**：配置绑定 + 环境内容 + 服务端回报的 provider id，缺一不可）。
- **GO 通路有可用额度**：这是本轮**第一次**在 GO 通路上取得成功的模型回答。此前「GO 是否有可用额度」一直 unknown，现在**不再是** unknown。
- **实际账户扣减仍记 unknown**：`cost=0` 只是运行时在本地配置下的计数，**不是**零扣费凭证。本轮**没有**任何账户余额/配额读数（隔离实例自己的 `account`/`account_state`/`credential` 表 **0 行**），也**没有**对照扣费前后的额度快照 ⇒ 本报告**不作**任何"是否扣了费/扣了多少"的断言。

## 11. 三级结论

### 11.1 direct_field（协议/存储里的直接字段）

1. `/api/info` 报告 `version=2.3.0`；`/api/model`（位置限定，deepObject）200，目标项 `status=active`；`/api/provider` 200（解析出 0 条）。
2. 会话 `ses_maefprobe2026111705` 创建成功，回读的 id、顶层、规范目录、模型、**存下的权限规则**全部匹配清单。
3. 两条消息的 ACK 三项匹配；输入**逐字**回读一致。
4. 分页：第一条 **3 页**（2 → 1 → 0）、第二条 **4 页**（2 → 2 → 2 → 0），各自最后一页 `complete=true`、游标 `null`；续页游标解码后各携 `order:"asc"`；**无 400、无 `bad_pagination`**。
5. 两条 assistant 记录：`finish="stop"`、`rawFinish="end_turn"`、**无 error**、`content` 各 **1 个 text 部件**、**0 个工具部件**；回答正文逐字分别为 `MAEF_PROBE_ECHO_1` 与 `MAEF_PROBE_ECHO_2`。
6. 会话行 `idle_outcome="succeeded"`；探针读到的 `finish.reason="stop"`、`terminal=true`。
7. 完整默认 deny 规则**被存下**（证明的是**存下**，不是**已被触发**）。
8. 探针在读取前后两个时刻观察到会话**静止**且边界版本**未变**（`busy_before=busy_after=false`、`version_before=version_after`、`stable=true`）——只对被观察到的两个时刻成立。
9. 探针 `usage`：`cost=0`、`tokens.input=1652`、`output=20`、`reasoning=0`、`cache.read=1792`、`cache.write=0`；`budget`：Session 1/1、prompt 2/2。
10. 隔离实例已退出（`exit_confirmed=true`）且端口 51999 已释放（`port_released_after_stop=true`）；本报告写作时再次复核端口仍空闲。

### 11.2 composed_observation（严格前提下的组合观测）

1. **两条回答分别属于各自的输入**——前提：专用 Session、一次一个在途输入、输入逐字精确回读、该 Session 内没有其它输入、每条输入之后只有一条 assistant 记录与一条 idle 记录、时间紧随输入之后、回答正文逐字匹配。
2. **本轮请求使用了 GO 凭据**——前提：子进程环境只含 `MINIMAX_API_KEY_GO`（不含通用 `MINIMAX_API_KEY` 与 START 变量）、配置指向该变量插值、服务端回报的 provider id 为 `minimax-cn-coding-plan-go`。
3. **两条消息确实串行**——前提：第二条的 ACK 出现在第一条 `finish` 与尾部复读之后，且第二条的 `historical_inputs=1`。
4. **上游推理成功**——前提：会话 `idle_outcome="succeeded"` + assistant `finish="stop"` + `rawFinish="end_turn"` + 回答正文逐字匹配 + 无 error 部件。
5. **分页修复在真实 2.3.0 上有效**——前提：探针发出的首页带 `order=asc` 且不带游标、续页只带原样游标且不带 `order`（由 §8 的解码直接可见），且服务端接受并按序返回到最后一页。

### 11.3 unknown（仍未知）

1. **deny-all 是否在真实运行时生效仍 unknown**：规则被存下，但本轮**没有工具回合**（`session_part` 0 行、0 个工具部件、回答要求"不要调用任何工具"），**不存在被拒的事实**。**无工具回显不等于权限拦截已被验证** —— 这需要**独立的工具回合负例**（本包未做，也不在本包范围内）。
2. **实际账户扣减仍 unknown**：`cost=0` 不是零扣费凭证；隔离实例的账户/凭据表为空，本轮**没有**任何扣费读数或前后对照。
3. **上游请求的总次数未独立核验**：本轮观察到 **2 条**成功的 assistant 记录，但运行时内部是否有重试**未审计** ⇒ **不能把「2 条回答」当作精确的上游请求次数**。
4. **单请求 10000ms 的充分性只在"短回显"这一量级上成立**：本轮两次推理的完整耗时分别为 **1017 ms** 与 **2928 ms**，均远低于 10000ms ⇒ 在**本包这种极短提示**下 10000ms **够用**；**更长提示或更长回答是否仍够用仍 unknown**（本轮没有压力场景）。
5. **协议意义上的"派发级事件"仍不存在**：原生运行时没有归属于某一次派发的事件，"某条输出属于某次派发"始终是**组合观测**而非协议字段。
6. **原生持久数据的实例身份仍未证明**（BR-08 未关闭）；本包未触及该问题。
7. **GO 通路的额度余量仍 unknown**：本轮证明 GO **可用**，但**没有**任何余量读数。

## 12. 副作用清单

- 隔离实例 **2 个**（run-04 的 PID `34776`、run-05 的 PID `30532`）：均**自己启动、身份确认、只停自己**，均**已确认退出**，均**端口已释放**。
- 原生 Session **2**（`ses_maefprobe2026111704`、`ses_maefprobe2026111705`）、prompt POST **3**（run-04 一条失败 + run-05 两条成功）、**成功**上游模型往返 **2**、真实工具负例 **0**、用户会话盘点 **0**、Desktop 注册 **0**。
- 仓库内改动：run-05 清单、本报告、本次隔离配置与运行产物（账本/journal/evidence/实例记录/隔离数据）、固定 SOP 要求的最小事实同步。**未修改**应用、插件、测试或脚本代码，**未安装**依赖。
- git：**无任何写入/提交/push**；工作区原有的未提交改动原样保留。
- 用户全局配置、日常服务、旧 native lab 及其 9/4 账本：本轮**未被读写**；run-01/run-02/run-03/run-04 的原始 evidence/journal **未被改写**。
- 未递归删除任何目录；run-04 与 run-05 的运行根与脱敏证据**全部保留**。

## 13. 未完成项与需要负责人的决定

1. **本轮关闭的观测项**：成功回答的**完整读回 + 正确匹配 + 确认结束**、**两条消息的真实串行**、**成功终态 `stop`**、**GO 通路可用** —— 这些此前一直是 NOT_RUN/unknown，现在**在真实 OpenCode 2.3.0 上被直接证明**。
2. **本轮仍未证明的**：deny-all 的**真实拦截**（需独立的工具回合负例）、**实际账户扣减**、**上游请求的精确次数**、**长提示下 10000ms 的充分性**、**原生持久数据实例身份**（BR-08）。
3. **额度状态**：`stage-probe-20261117-05` 的 Session 1/1、prompt 2/2 已用尽 ⇒ 任何后续运行都需**新的 stage id、新的清单摘要、新的负责人批准窗口**。
4. **本包之外的事**：三角色任务、真实低风险代码任务、GUI/B2、Desktop 插件注册、整故事验收、release 复核、git 写入/提交/push、发布/部署/生产访问 —— **本包一律未做，也不在其授权范围内**。
5. **不自动进入下一阶段**：本报告停在**评审点**，不自行重跑、不新增 stage、不改 release 必需列表、不动 `B1-S1` 状态、不提交或发布。

## 14. 证据清单

| 证据 | 路径 |
|---|---|
| 冻结清单（run-05） | `docs/tasks/MAEF-native-message-probe-run-05.manifest.json` |
| 冻结清单（run-04） | `docs/tasks/MAEF-native-message-probe-run-04.manifest.json` |
| 最小配置（不含秘密） | `build/native-message-probe/probe-20261117-05/config/opencode.json` |
| 探针证据（run-05，含分页记录与成功回答） | `build/native-message-probe/probe-20261117-05/evidence.json` |
| 探针 journal | `build/native-message-probe/probe-20261117-05/journal/{session.json,msg_maef_probe_20261117_05_01.json,msg_maef_probe_20261117_05_02.json}` |
| 实例记录（run-05：PID、3 次 GET、预检结论、退出与端口释放） | `build/native-message-probe/probe-20261117-05/instance-20261117-05T1794895728283.json` |
| 实例记录（run-04：失败的那一次） | `build/native-message-probe/probe-20261117-04/instance-20261117-04T1794893233774.json` |
| 探针证据（run-04，`Unsupported package` 失败） | `build/native-message-probe/probe-20261117-04/evidence.json` |
| 隔离实例自己的日志（run-05） | `build/native-message-probe/probe-20261117-05/data/data/opencode/log/opencode.log` |
| 隔离实例自己的存储（**只读**查询） | `build/native-message-probe/probe-20261117-05/data/opencode.db` |
| 预算账本 | `build/native-message-probe/budget.json`（stage -01…-04 未改写，stage -05 已用尽） |
| 探针输出/错误/实例日志（本轮） | 机器临时目录下的 `opencode-probe-probe-20261117-05-1794895728283.stdout.json` / `.stderr.txt` / `.log`（口令已脱敏，**不在仓库内**） |
| 驱动脚本（本轮，位于仓库外） | `…\AppData\Local\Temp\opencode\probe-run-05-driver.mjs` |

---

**本报告停在评审点**：不自行重跑、不换模型或 key、不充值、不延长时限、不新增 stage、不做工具负例、不接三角色任务、不改 release 必需列表、不动 `B1-S1` 状态、不提交或发布，等待负责人复核与决定。
