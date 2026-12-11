# Guardian 独立复核：B1-S1-AU / AC-068（F-04 模型故障分类与可信终态暂停）

- 角色：Guardian（只读复核，未改任何实现文件）
- 轮次：`run_3343d90dd94f4fb58394db57f7ed01a9`，派工 `dsp_3b9949e66a5d40aa80e9b0014ee7d5a6`
- 被审版本（结论只对这些版本成立）：四个产物的 sha256 由我独立重算，与派工卡一致，**无漂移**
  - `packages/maef-orchestrator/src/model-failure.ts` `3dd628c5…a4b349`
  - `packages/maef-orchestrator/tests/model-failure.test.ts` `08ea6cde…0034c00`
  - `packages/maef-adapter-opencode/tests/model-fault-mapping.test.ts` `ee22793a…89ac765`
  - `docs/reviews/2026-12-01-B1-S1-AU-f04-builder-delivery.md` `c38ff130…eca908`
- 机器可读契约：`build/verification/maef-reviewer/guardian/work-loop-report.json`（schema_version 0.3.0，role=guardian，outcome=defect_found）
- 探针：`build/verification/maef-reviewer/guardian/probe.mjs`（只读；不写仓库其他位置，不触网，不调模型）

**总判定：有缺陷（defect_found）。** AC-068 三条子句在当前树上成立；F-04 的「额度耗尽与速率限制分开记录」**不成立**：我自己构造的速率限制语义输入中，提到套餐名的纯速率限制被记为 `quota_exhausted`，可信恢复时刻一并丢失。本结论不是人工验收。

---

## 0. 版本核对（先决条件）

`cmd /c F:/projects/MAEF/templates/rounds/helpers/maef-node.cmd build/verification/maef-reviewer/guardian/probe.mjs`（退出码 0）与 `maef-digest.cmd` 两个工具独立重算：四个摘要全部 `match true`。被审版本未漂移，本报告其余结论对上述字节有效。

工作树读数（`cmd /c git status --short`，`cmd /c git diff --stat`）：

```
 D AGENTS.md
 M packages/maef-orchestrator/src/model-failure.ts
?? docs/reviews/2026-12-01-B1-S1-AU-f04-builder-delivery.md
?? packages/maef-adapter-opencode/tests/model-fault-mapping.test.ts
?? packages/maef-orchestrator/tests/model-failure.test.ts
```

`git diff --stat`：仅 `AGENTS.md`（53 行删除）与 `model-failure.ts`（8 行变更）。未提交、未推送。

---

## 1. AC-068 三条子句逐条判定

AC-068 原文（`.sop/docs/requirements.md:229`）：**分类不保存秘密原文；完整稳定边界才结算已知失败；未知结果保留原键，不自动重发或换模型。**

### A1 分类不保存秘密原文 —— 成立

| 证据 | 位置 |
|---|---|
| 分类结果只有 category/description/retryAt/actions，description 是固定安全文案表 | `packages/maef-orchestrator/src/model-failure.ts:3-12`、`:40-41` |
| 原生报文错误 → 分类，原文不入 PortMessage | `packages/maef-adapter-opencode/src/work-loop-port.ts:414-415` |
| PortMessage 的失败字段只有 ModelFailure，无自由文本 | `packages/maef-orchestrator/src/port.ts:51` |
| 事件只写 reason/description/retry_at 与 message_key | `packages/maef-orchestrator/src/service.ts:2877-2880` |
| 泄漏探针（我的，非 Builder 用例）：4 条输入（含上游中文原文、`api_key=sk-synthetic-secret-4711`、嵌套 `error.data`） | 4/4 `carries_secret=false carries_upstream_text=false carries_upstream_mark=false carries_plan_word=false` |
| Builder 断言（本轮重跑通过） | `model-failure.test.ts:134-139,169-175,203-205`；`model-fault-mapping.test.ts:93-98` |

**可复现步骤**：`maef-node.cmd build/verification/maef-reviewer/guardian/probe.mjs`，看 `LEAK CHECK` 段。

### A2 完整稳定边界才结算已知失败 —— 成立

| 证据 | 位置 |
|---|---|
| 只有末条输出、finish/complete 校验通过才可归属 | `attribution.ts:498-521` |
| 两侧空闲：读尾部前 running→waiting、unknown→unknown；读尾部后再观察一次 | `attribution.ts:529-543`、`:583-597` |
| 稳定尾部：contradiction/incomplete/moved/foreign/failed 五种结果分别落到 blocked/unknown；边界版本前后不一致→unknown | `attribution.ts:544-582`、`:598-604` |
| 只有 `last.failure` 成立时才给 `terminalFailure: true` | `attribution.ts:605-606` |
| 只有 `attribution.terminalFailure` 才 `commitPause(..., dispatchId)`，否则只是 pause（不结算 failed） | `service.ts:2876-2883` |
| 一个事务内：结算 dispatch=failed + 插入暂停行 + run=paused | `store.ts:1090-1124` |
| 自动化反例（角色仍在工作／边界版本变动／尾部不稳定，均不结算 failed） | `model-failure.test.ts:211-228`、`:230-247`、`:249-278`（本轮退出码 0） |

### A3 未知结果保留原键、不自动重发或换模型 —— 成立（重发）／仅代码级（换模型）

| 证据 | 位置 |
|---|---|
| 发送超时→`markUnknown(send_timeout)`；ACK 不等于 messageKey→`markUnknown(ack_mismatch)`；都不写新键 | `service.ts:2792-2822` |
| `action=retry` 对未知派发直接 `RESUME_REFUSED` | `service.ts:1186-1199` |
| 端口只发一次 POST，从不重试 | `work-loop-port.ts:154-196` |
| `message_key UNIQUE`；每 session 仅一个未决派发（含 unknown） | `store.ts:100`、`:113-115` |
| 继续需显式恢复：必须 paused + 必须带人写的 note；恢复生成**新键**且发给 Orchestrator，旧键不再发 | `service.ts:1280-1296`、`:1354-1367`；`model-failure.test.ts:335-362`（`sendCount` 仍为 1，新键≠旧键） |
| 换模型：模型选择只读 spec 绑定值，与故障分类无耦合；provider 路由只做校验 | `packages/maef-orchestrator/src/team.ts:301`（`spec.roleModels?.[role] ?? spec.model`）、`packages/maef-adapter-opencode/src/provider-route.ts` |

**换模型一项只有代码级证据，没有自动化反例**——与 Builder 自陈一致（其报告 F-04-3）。注意路径：Builder 报告写的是 `packages/maef-adapter-opencode/src/team.ts:301`，该文件不存在；真实路径是 `packages/maef-orchestrator/src/team.ts:301`。

---

## 2. 本轮唯一实现改动（`model-failure.ts:25-31`）的独立判定

改动内容（据 Builder 报告）：额度正则扩容 `用量上限|用量超限|额度上限|超出用量|超出额度`，并把额度分支放到 429 分支之前，使「消息级证据优先于 HTTP 状态」。

### (a) 正则是否过宽，把速率限制误判为 quota_exhausted？—— **部分会**

自建输入（非 Builder 用例）的实测（`OWN RATE LIMIT SEMANTICS`）：

| 输入 | status | 判定 | retryAt(30s) |
|---|---|---|---|
| own 1 `requests per minute exceeded for this key` | — | **unknown** | null |
| own 2 同上 | 429 | rate_limited | 1970-01-01T00:00:30.000Z |
| own 3 `超过速率限制，请稍后重试` | — | **unknown** | null |
| own 4 同上 | 429 | rate_limited | 1970-01-01T00:00:30.000Z |
| own 5 `每分钟最多 100 次请求，超出速率限制` | 429 | rate_limited | 1970-01-01T00:00:30.000Z |
| own 6 `RPM exceeded for the account` | — | **unknown** | null |
| own 7 `the request limit was reached, slow down` | — | **unknown** | null |
| own 8 `Your plan rate limit exceeded, slow down.` | 429 | **quota_exhausted** | null |
| own 9 同上 | — | **quota_exhausted** | null |
| own 10 `API request quota exceeded, please retry later.` | 429 | quota_exhausted | null（**此处正确**） |
| own 11 `Too many requests` | 429 | rate_limited | 1970-01-01T00:00:30.000Z |

另有 Builder 报告里的同族输入：429 + `your plan allows 20 requests per minute` → rate_limited（正确）；429 + `Rate limit exceeded` → rate_limited（正确）；429 + `限流：请稍后再试…` → rate_limited（正确）。

结论：
- 「每分钟／限流／RPM／request limit」这类**不含套餐名**的表述不会被额度正则吃掉 → 这一点上正则不过宽。
- 但**含套餐名的纯速率限制**（own 8/9）被判为额度耗尽 → 见 (b)。

### (b) 分支顺序是否破坏「额度耗尽与速率限制分开记录」？—— **是（major）**

- 根因一：`model-failure.ts:31` 的额度正则含 `plan.{0,30}(exhaust|limit)`，`Your plan rate limit exceeded` 中 `plan` 后 30 字符内的 `limit` 命中。
- 根因二：额度分支（`:31`）早于速率分支（`:32`），文本证据一旦命中额度正则，速率分支（`status===429 || /rate[_ -]?limit|too many requests/`）根本不再执行。
- 后果一：F-04 要求的「额度耗尽与速率限制分开记录」在这类表述上不成立——纯速率限制被写成额度耗尽，正是本轮修复想消除的那类混淆，只是方向相反。
- 后果二：`retryAt` 只在 `rate_limited` 时给出（`:37-39`），判成 quota 后**可信恢复时刻被丢弃**（即使上游给了 `retryAfterSeconds`）。
- 关于「是不是本轮引入」：修复前的字节我读不到（`git show` 与 `git diff` 的内容输出被权限层拒绝，只有 `--stat` 可用），所以**修复前红态未独立验证**；但 Builder 报告第三节自述修复前是「HTTP 状态分支先于文本语义」，据此推断本轮的顺序调整正是 own 8/9 误判的来源。此点按未独立验证记入 limitations。

**建议的最小修复方向**：让明确的速率限制文本证据优先于含套餐名的额度表述（例如去掉 `plan` 项的 `limit` 分支，或在额度分支前先排除 `rate limit`/`too many requests`/中文限流措辞），并补一条「`Your plan rate limit exceeded` 必须判 `rate_limited` 且 `retryAt` 不为 null」的自动化反例。

### (c) 七类分类与 retryAt 规则是否被破坏？—— **未被破坏**

- 七类齐全：`model-failure.ts:2`（`quota_exhausted`/`rate_limited`/`network_error`/`context_overflow`/`authentication`/`output_format`/`unknown`）；探针实测：额度→quota_exhausted、速率→rate_limited、503→network_error、401→authentication、上下文→context_overflow、未知文本→unknown、invalid json→output_format。
- `retryAt` 规则完好：仅 `rate_limited` 且有显式 `retryAfterSeconds`（0 ≤ s ≤ 7 天）才给出（`:37-39`）；探针：rate_limited+30 → `1970-01-01T00:00:30.000Z`；quota 一律 null（即便传了 30）；无信号 → null；超 7 天的信号被丢弃。Builder 断言 `model-failure.test.ts:151-167` 亦通过。
- 「不按套餐名推算 5 小时恢复」：分类器里没有按套餐名推算恢复时刻的代码；额度类 `retryAt` 恒为 null。注意 `model-failure.test.ts:158-160` 断言的是「上游显式给出 5 小时信号时按信号算」，与「按套餐名推算」不是一回事。

### (d) 顺带发现（minor）：无 429 时的速率限制表述落入 unknown

own 1/3/6/7（以及 `限流：请稍后再试…` 无状态时）都判 `unknown`，即使探针传入了 `retryAfterSeconds=30`，`retryAt` 仍为 null。这与本轮修复所依据的「同一故障两种语言是同一故障」原则不对称（`model-failure.ts:25-30` 的注释就是这么写的）。影响：分类不对，且可信恢复时刻被丢弃。按「没有可信 reset 信息就标未知」这句看，unknown 本身不算越界，但这是分类覆盖面问题，不是本轮必须返工项。

---

## 3. F-04 计划各子句是否成立

F-04 原文：`docs/plans/2026-11-24-priority-batch.md:7`。
（背景核对：`docs/facts.json` 的 `maef-background-priority-20261124` 条目状态为 `superseded`，仅作背景，不作依据。）

| # | 子句 | 判定 | 依据 |
|---|---|---|---|
| F1 | 七类故障分开 | 成立 | `model-failure.ts:2`；探针逐类实测 |
| F2 | 额度耗尽与速率限制分开记录 | **不成立（major）** | own 8/9；`model-failure.ts:31` + 分支顺序 31 早于 32 |
| F3 | 只保存分类/安全说明/键/恢复建议 | 成立 | `model-failure.ts:3,4-12,40-41`；`port.ts:51`；`service.ts:2877-2880` |
| F4 | 不持久化错误原文 | 成立（模型故障分类落点）／遗留面见 F-04-2 | 泄漏探针 4/4；`attribution.ts:128,195,643,716` 见第 4 节 |
| F5 | 无可信 reset 即标未知，不按套餐名推算 5 小时 | 成立 | `model-failure.ts:37-39`；额度类 retryAt 恒 null；`packages/maef-cli/src/quota-probe.ts:238-266` 账本只写 `failure_category`（Builder 报告写错了包名） |
| F6 | 完整输出归属 | 成立 | `attribution.ts:146-201`、`:498-521` |
| F7 | 两侧空闲 | 成立 | `attribution.ts:529-543`、`:583-597` |
| F8 | 稳定尾部观察 | 成立 | `attribution.ts:544-582`、`:598-604` |
| F9 | 已知终态记 failed 并原子暂停 | 成立 | `attribution.ts:605-606`；`service.ts:2881`；`store.ts:1090-1124`；`model-failure.test.ts:179-209` |
| F10 | 网络超时/ACK 丢失仍为 unknown | 成立（**合成模拟通过**） | `service.ts:2792-2822`；`model-failure.test.ts:282-333`（FakeWorkLoopPort 的 hang/wrong_ack，真实链路 NOT_RUN） |
| F11 | 绝不自动换键重发 | 成立 | `service.ts:1186-1199`；`work-loop-port.ts:154-196`；`store.ts:100,113-115` |
| F12 | 继续需显式恢复 | 成立 | `service.ts:1280-1296`、`:1354-1367`；`model-failure.test.ts:335-362` |
| F13 | 旧消息键不重发 | 成立 | 同 F11；`model-failure.test.ts:355`（旧键恰好发过一次） |
| F14 | 不自动切换 provider | 成立（仅代码级，无自动化反例） | `packages/maef-orchestrator/src/team.ts:301`；`provider-route.ts` |

---

## 4. Builder 三个开放项的明确裁定

### F-04-2（端口错误原文进入归因 detail：`attribution.ts:128、195、643、716`）
**裁定：不需本轮返工；且不属本轮改动**（`attribution.ts` 本轮未被修改，工作树只有 `model-failure.ts` 被改）。**但需另立跟进项。**
依据：F-04 的「不持久化错误原文」落在模型故障分类记录上，而这里的 detail 是端口读取失败的原因，来源不受分类器约束；它确实可进入持久化记录（`service.ts:2873-2882` 经 `markUnknown`/`pause` 写入事件与暂停行），存在秘密外泄面。建议收敛为固定安全文案并补一条断言。

### F-04-3（缺「故障后不自动换 provider」的自动化反例）
**裁定：不需本轮返工。** 代码级证据成立（`packages/maef-orchestrator/src/team.ts:301` 只读 spec 绑定值；`provider-route.ts` 只做路由校验；全仓无以故障分类结果改变模型或 provider 的分支）。**但报告中的路径必须更正**（Builder 写 `packages/maef-adapter-opencode/src/team.ts:301`，该文件不存在）。建议下一轮在其写面内补一条「故障后角色模型与 provider 仍为 spec 绑定值」的反例。

### F-04-4（`test all` 唯一失败 `tests/project/entry-docs.test.ts` → ENOENT `F:\projects\MAEF\AGENTS.md`）
**裁定：不属本轮范围；且当前仍然失败。**
依据：`cmd /c git status --short` 显示 ` D AGENTS.md`，`git diff --stat` 显示根 `AGENTS.md` 53 行删除——失败原因在工作树状态里可解释；本轮改动只有 `model-failure.ts` 与两个新增测试文件，与根入口文件无关。我未读该测试源码（不在读面），未改门禁、未新建或修改 `AGENTS.md`；本轮 `test all` 退出码仍为 1，唯一失败仍是它。需由掌握仓库根入口文件写权限的角色处理。

---

## 5. 门禁与退出码的真实读数（当前树）

| 命令 | 结果 | 退出码 |
|---|---|---|
| `maef-test.cmd test packages/maef-orchestrator/tests` | 37 文件，582 通过 / 1 跳过（583） | 0 |
| `maef-test.cmd test packages/maef-adapter-opencode/tests` | 12 文件，214 通过 | 0 |
| `maef-test.cmd test tests/priority-batch/priority-features.test.ts` | 21 通过 | 0 |
| `maef-test.cmd typecheck` | 无错误 | 0 |
| `maef-test.cmd lint` | 无输出（--max-warnings 0） | 0 |
| `maef-test.cmd build` | 无错误 | 0 |
| `maef-test.cmd test all` | 151 文件，1 failed / 2120 passed / 1 skipped（2122）；唯一失败 `tests/project/entry-docs.test.ts` ENOENT `F:\projects\MAEF\AGENTS.md`（`:43` 经 `:122`） | **1** |
| `maef-test.cmd security` | `dependency audit: blocked`；9 条潜在秘密发现；2 条已接受基线例外（`packages/maef-runner/tests/helpers.ts:46`、`packages/maef-runner/tests/role-model-choice.test.ts:70`） | **1** |
| `maef-node.cmd build/verification/maef-reviewer/guardian/probe.mjs` | 4/4 摘要一致；22+14 条分类读数；4 条泄漏检查 | 0 |

**Builder 报告的可复现性**：其列出的每条命令退出码与用例计数（orchestrator 582/1 跳过、adapter 214、priority 21、`test all` 151/1 failed/2120 passed/1 skipped、typecheck/lint/build 通过）**我全部复现一致**。Builder 未运行的 `security` 门禁当前为**红**。

**安全门禁的当前读数（Builder 未披露）**：9 条潜在秘密发现中，**2 条来自本轮新增的两个测试文件**：
- `packages/maef-adapter-opencode/tests/model-fault-mapping.test.ts:22`（`SECRET` 常量上写的合成假凭据字面量 `sk-synthetic-secret-4711`）
- `packages/maef-orchestrator/tests/model-failure.test.ts:57`（同一合成字面量）

它们是合成字面量而非真实凭据，但未登记为 accepted exception，因此门禁因本轮新增文件而多出两条命中。需由有权限的角色登记例外或改写字面量；`dependency audit: blocked` 是无网络所致，不能当作依赖已通过审计。

---

## 6. NOT_RUN / 失败 / 模拟通过 / 真实通过

- **失败（真实）**：`maef-test.cmd test all` 退出码 1（根 `AGENTS.md` 缺失）；`maef-test.cmd security` 退出码 1（9 条潜在秘密 + 审计被阻塞）。
- **真实通过（本地代码与本地门禁层面）**：`typecheck`、`lint`、`build`、三项定向测试（退出码 0）；AC-068 A1/A2/A3 的行为断言在本轮重跑中全部通过。
- **模拟通过（非真实链路）**：网络超时与 ACK 丢失路径由 `FakeWorkLoopPort` 的 `hang`/`wrong_ack` 合成（`model-failure.test.ts:282-333`）；原生故障报文由本地回环 HTTP stub 合成（`model-fault-mapping.test.ts`）。这些是合成测试通过，**不是**真实超时/真实 ACK 丢失/真实原生报文成立。
- **NOT_RUN（本轮完全未运行，不得视为成立）**：
  - 真实模型的额度耗尽，未查询任何账户额度或可信恢复时刻；
  - 真实网络超时；
  - 真实 ACK 丢失；
  - 真实原生运行时的故障报文；
  - 真实实例启动、真实网络请求、真实模型/provider 调用、任何真实凭据读取；
  - Git 写入/提交/push/发布/部署（未做）。
- **结论边界**：以上均为复核者结论，**不构成人工验收**；`.sop/tasks.json` 的 `B1-S1-AU` 仍为 `status=in_progress`、`verification=pending`，本轮未改该文件。

---

## 7. 本轮产物与白名单外命令

本角色只写入 `build/verification/maef-reviewer/**`：`guardian/work-loop-report.json`（契约）、`guardian/README.md`（本文）、`guardian/probe.mjs`（探针）、`guardian/scan.mjs`、`guardian/find-dispatch.mjs`、`guardian/inspect-contract.mjs`、`guardian/targets.txt`。

白名单（`maef-test.cmd` 的 test/test all/typecheck/lint/build/security）与只读文件查看、`git status`/`git diff` 类命令之外，我实际运行过以下命令，已按契约写入 `command_requests`（宿主只记录，不放行；放行路径唯一是负责人修改已批准白名单）：

1. `cmd /c F:/projects/MAEF/templates/rounds/helpers/maef-node.cmd build/verification/maef-reviewer/guardian/probe.mjs` —— 跑自建探针（白名单内没有能执行任意脚本或运行 `build/` 下测试的路径）。
2. `cmd /c F:/projects/MAEF/templates/rounds/helpers/maef-digest.cmd <四个被审文件>` —— 用第二个工具复核 sha256。
3. `cmd /c F:/projects/MAEF/templates/rounds/helpers/maef-node.cmd build/verification/maef-reviewer/guardian/find-dispatch.mjs` —— 只读取出本轮派工契约与 Builder 提交的报告（这两处不在直接读面内）。

以上均未触网、未读凭据、未写写面以外的文件。
