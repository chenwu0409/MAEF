# F-04 交付报告：模型故障分类与可信终态暂停（2026-12-01）

- 任务卡：B1-S1-AU（`status=in_progress`，`verification=pending`，`ac_ids=["AC-068"]`）。本轮不修改该卡状态字段，也不签署人工验收。
- 需求来源：`.sop/docs/requirements.md:229`（AC-068）、`docs/plans/2026-11-24-priority-batch.md:7`（F-04 权威语义）。
- 性质：Builder 侧本地实现与合成验证。未调用真实模型、未读取真实凭据、未发起真实网络调用、未做任何 Git 写入。本报告不构成人工验收，也不表示任何真实模型持有或真实套餐耗尽已被观察到。

## 一、AC-068 逐条判定

AC-068 原文：分类不保存秘密原文；完整稳定边界才结算已知失败；未知结果保留原键，不自动重发或换模型。

| # | AC-068 子句 | 判定 | 行级证据 |
|---|---|---|---|
| A1 | 分类不保存秘密原文 | 成立 | `packages/maef-orchestrator/src/model-failure.ts:3-12`（只输出 category/description/retryAt/actions，description 为固定安全文案表）；`packages/maef-adapter-opencode/src/work-loop-port.ts:391-419`（原生报文错误 → `classifyModelFailure`，原文不入 PortMessage）；`packages/maef-orchestrator/src/port.ts:51`（`PortMessage.failure?: ModelFailure`，无自由文本字段）；新增测试 `packages/maef-orchestrator/tests/model-failure.test.ts:135-139,169-175,203-205` 与 `packages/maef-adapter-opencode/tests/model-fault-mapping.test.ts:94-98` 断言密钥/上游原文不出现 |
| A2 | 完整稳定边界才结算已知失败 | 成立 | `packages/maef-orchestrator/src/attribution.ts:498-604`（尾部不完整/边界移动/分页矛盾先返回 blocked/unknown）、`605-607`（仅在 `last.failure` 且边界全部满足时给出 `terminalFailure: true`）；`packages/maef-orchestrator/src/service.ts:2876-2883`（只有 `attribution.terminalFailure` 才走 `commitPause(..., dispatchId)`，其余只 pause 不结算 failed）；`packages/maef-orchestrator/src/store.ts:1090-1125`（结算 failed + 暂停行 + run=paused 同一事务）；测试 `model-failure.test.ts:179-278`（角色仍在工作、边界版本变动、尾部不稳定三种反例均不结算 failed） |
| A3 | 未知结果保留原键 | 成立 | `packages/maef-orchestrator/src/service.ts:2792-2814`（发送失败/超时/ACK 不匹配 → `markUnknown`，不写新键）、`2820-2822`（ack 不等于 messageKey → unknown）；`packages/maef-orchestrator/src/store.ts:100`（`message_key UNIQUE`）；测试 `model-failure.test.ts:282-333`（send hang 与 wrong_ack 两条路径 `dispatch.messageKey` 等于首次发送键） |
| A4 | 不自动重发 | 成立 | `packages/maef-orchestrator/src/service.ts:1186-1198`（`action=retry` 对未知派发直接 `RESUME_REFUSED`）；`packages/maef-adapter-opencode/src/work-loop-port.ts:154-196`（单次 POST，不重试）；测试 `model-failure.test.ts:300-311`（resume retry 抛错且 `sendCount` 仍为 1）、`351-356`（旧键只发过一次） |
| A5 | 不自动换模型 | 成立（代码级） | `packages/maef-adapter-opencode/src/team.ts:301`（模型选择只读 `spec.roleModels?.[role] ?? spec.model`，与故障分类无耦合）；`packages/maef-adapter-opencode/src/provider-route.ts`（只校验路由，不因故障切换）；本轮无故障驱动的 provider 切换路径。**本轮没有专门的自动化反例测试**，见 finding F-04-3 |

## 二、F-04 计划逐条判定

F-04 原文（`docs/plans/2026-11-24-priority-batch.md:7`）：模型故障分为额度耗尽、速率限制、网络、上下文容量、认证、输出格式和未知。只保存分类、安全说明、原session/message键与恢复建议，不持久化错误原文。没有可信 reset 信息就标未知，不按套餐名字推算5小时恢复。已知错误终态须经过完整输出归属、两侧空闲和稳定尾部观察，才将该派发记 failed 并原子暂停；网络超时/ACK 丢失仍为 unknown，绝不自动换键重发。继续需显式恢复，旧消息键不重发，不自动切换 provider。

| # | F-04 子句 | 判定 | 行级证据 |
|---|---|---|---|
| F1 | 七类故障分开 | 成立 | `model-failure.ts:2`（`quota_exhausted` / `rate_limited` / `network_error` / `context_overflow` / `authentication` / `output_format` / `unknown`）；测试 `model-failure.test.ts:126-139` 七类各一断言 |
| F2 | 额度耗尽与速率限制分开记录 | **本轮修复后成立**（修复前不成立） | 修复前：上游中文「已达到 Token Plan 用量上限…」既不含英文 quota 词，被判 `unknown`；带上 429 又被判 `rate_limited`。修复：`model-failure.ts:31` 扩大量度正则（`用量上限|用量超限|额度上限|超出用量|超出额度`），且消息文本证据优先于 HTTP 状态（quota 分支在 429 分支之前，`:31` 早于 `:32`）。红→绿见第三节 |
| F3 | 只保存分类/安全说明/键/恢复建议 | 成立 | `model-failure.ts:3,4-12,40-41`；`port.ts:51`；`service.ts:2877-2880`（事件只写 reason/description/retry_at 与 message_key） |
| F4 | 不持久化错误原文 | 成立 | 同 A1 证据链；测试 `model-failure.test.ts:203-205`（`JSON.stringify(status.events)`/`status.pauses` 不含密钥）、`model-fault-mapping.test.ts:94-98` |
| F5 | 无可信 reset 就标未知，不按套餐名推算 5 小时 | 成立 | `model-failure.ts:37-39`（`retryAt` 只在 `rate_limited` 且有显式 `retryAfterSeconds`（≤7 天）时给出；quota 一律 null）；`packages/maef-orchestrator/src/quota-probe.ts:238-266`（账本只存 category，`remaining: null`）；全仓扫描未发现按套餐名/plan 名推算恢复时刻的代码。测试 `model-failure.test.ts:151-167`（quota 即使带 retryAfterSeconds 也为 null；超长信号被丢弃） |
| F6 | 完整输出归属 | 成立 | `attribution.ts:146-201`（按 input.id 起读、逐页归属、游标一致）、`498-521`（末条输出才可归属、finish/complete 校验） |
| F7 | 两侧空闲 | 成立 | `attribution.ts:529-543`（读尾部前观察，running→waiting，unknown→unknown）、`583-597`（读尾部后再观察一次，running→waiting，unknown→unknown） |
| F8 | 稳定尾部观察 | 成立 | `attribution.ts:544-582`（`readTail` 的 contradiction/incomplete/moved/foreign/failed 五种结果分别落到 blocked/unknown）、`598-604`（边界版本前后不一致→unknown） |
| F9 | 已知终态记 failed 并原子暂停 | 成立 | `attribution.ts:605-606`（`terminalFailure: true`）、`service.ts:2881`（`commitPause(..., dispatchId)`）、`store.ts:1090-1125`（一个事务内 settle failed + 插入暂停行 + run=paused）；测试 `model-failure.test.ts:179-209`（run.state=paused、dispatch.status=failed、blockedReason=`model_quota_exhausted`） |
| F10 | 网络超时/ACK 丢失仍为 unknown | 成立 | `service.ts:2792-2822`（timeout→`markUnknown(send_timeout)`、ack 不匹配→`markUnknown(ack_mismatch)`）、`model-failure.ts:35`（超时/连接类归 network_error）；测试 `model-failure.test.ts:282-333` |
| F11 | 绝不自动换键重发 | 成立 | `service.ts:1186-1198`；`work-loop-port.ts:154-196`；`store.ts:100,113-115`（message_key UNIQUE + 每 session 仅一个未决派发，含 unknown）；测试 `model-failure.test.ts:300-311,351-356` |
| F12 | 继续需显式恢复 | 成立 | `service.ts:1200-1216`（abandon 要求明确 dispatch 且状态为 unknown）、`1234-1278`（continue 必须带 note）、`1280-1368`（continue 生成新派发键并发往 Orchestrator）；`store.ts:1199-1240`（`commitRelease` 事务）；测试 `model-failure.test.ts:335-362`（resume 后 run 变 active、新键 ≠ 旧键、旧键只发过一次、目标为 orchestrator 会话） |
| F13 | 旧消息键不重发 | 成立 | 同 F11 |
| F14 | 不自动切换 provider | 成立（代码级） | `team.ts:301`、`provider-route.ts`；见 finding F-04-3 |

## 三、本轮唯一实现缺口与红→绿

### 缺口（medium，已修）

上游真实文本「已达到 Token Plan 用量上限：请升级 Token Plan 套餐或购买积分补充用量。 (2056)」在本轮修改前：

- 纯文本入参 → `classifyModelFailure` 判为 `unknown`（中文额度/用量词不在原正则内），违反 F-04「额度耗尽与速率限制分开记录」；
- 与 429 状态同时出现 → 判为 `rate_limited`（HTTP 状态分支先于文本语义），同样把额度耗尽错记为速率限制，两者恢复路径不同。

### 失败用例先行（红）

先加反例测试，再改实现：

| 用例 | 文件 | 修改前实际输出 | 退出码 |
|---|---|---|---|
| 上游额度文本必须判 `quota_exhausted` | `packages/maef-orchestrator/tests/model-failure.test.ts`（"reads the exhaustion of a quota in the wording of the provider"） | `expected 'unknown' to be 'quota_exhausted'` | 1 |
| 原生报文的 `provider.rate-limit` 名称 + 额度文本必须判 `quota_exhausted` | `packages/maef-adapter-opencode/tests/model-fault-mapping.test.ts` | `expected 'rate_limited' to be 'quota_exhausted'` | 1 |

### 最小修复（绿）

`packages/maef-orchestrator/src/model-failure.ts:25-31`：把量度表达（`用量上限|用量超限|额度上限|超出用量|超出额度`）并入额度正则，并保持额度分支早于 429 分支，使「消息级证据优先于 HTTP 状态」。未改动分类其余六类、未改动 retryAt 规则、未改动任何既有断言。

### 自陈的一处自身错误

我在 `model-failure.test.ts` 中曾断言「旧键不出现在任何发送里」，与实现不符（恢复时旧键确曾以首次派发发出一次）。改为断言「旧键恰好发送一次」并保留对 `sendCount` 与目标角色的断言；属断言修正，未删除或放宽任何标准。

## 四、测试与门禁真实读数

命令统一通过 `cmd /c F:/projects/MAEF/templates/rounds/helpers/maef-test.cmd ...` 执行，退出码为底层工具的真实退出码。

| 命令 | 结果 | 退出码 |
|---|---|---|
| `maef-test.cmd test packages/maef-orchestrator/tests` | 37 个文件，582 通过 / 1 跳过（583 用例） | 0 |
| `maef-test.cmd test packages/maef-adapter-opencode/tests` | 12 个文件，214 通过 | 0 |
| `maef-test.cmd test tests/priority-batch/priority-features.test.ts` | 21 通过 | 0 |
| `maef-test.cmd test all` | 151 个文件，1 失败 / 2120 通过 / 1 跳过（2122 用例） | 1 |
| `maef-test.cmd typecheck` | 通过 | 0 |
| `maef-test.cmd lint` | 通过（中途因我引入的未用导入 `FakeScript` 报过一次 exit 1，修正后通过） | 0 |
| `maef-test.cmd build` | 通过 | 0 |

`test all` 的唯一失败为 `tests/project/entry-docs.test.ts` → `ENOENT F:\projects\MAEF\AGENTS.md`：仓库根 `AGENTS.md` 本轮即不存在，与本次改动无关（改动文件只有 `model-failure.ts` 与两个新测试文件）。该失败如实记录，不计为通过，也不改动门禁。

## 五、改动清单与摘要

| 文件 | 性质 | sha256 |
|---|---|---|
| `packages/maef-orchestrator/src/model-failure.ts` | 修改（额度正则扩容，行 25-31） | `3dd628c51d5077ae5af6cc44fd7b7733b687512c7001c022cd617acd55a4b349` |
| `packages/maef-orchestrator/tests/model-failure.test.ts` | 新增（17 用例，F-04 分类/终态/未知/恢复） | `08ea6cde8ba513f25f8adb1c7e53201d6abc21fe55a8350c644c9b06b0034c00` |
| `packages/maef-adapter-opencode/tests/model-fault-mapping.test.ts` | 新增（1 用例，本地回环 http stub 的原生故障映射） | `ee22793a97d45a52b938768c6cbaeb0196f0fbb604bc86cdf33e4d50489ac765` |
| `docs/reviews/2026-12-01-B1-S1-AU-f04-builder-delivery.md` | 新增（本报告） | — |

未改动：`policies/coding-team.json`、`schemas/**`、`.sop/**`、`docs/facts.json`、F-03/F-32/F-19/F-10 相关的任何实现面；未新增依赖；未做 Git 写入/提交/push/发布。

## 六、未做与未验证（NOT_RUN / NOT_VERIFIED）

- 未做真实模型/真实 provider 的额度耗尽实验；未查询任何账户额度或可信恢复时刻；因此「真实套餐耗尽时的分类」在真实链路上未验证。
- 未制造真实网络超时或真实 ACK 丢失；相关路径用 `FakeWorkLoopPort` 的 `hang` / `wrong_ack` 合成。
- 未捕获真实原生运行时的故障报文；`model-fault-mapping.test.ts` 用本地回环 HTTP stub 合成原生报文结构。
- 未做故障驱动的 provider 切换反例测试（仅有代码级证据，见 finding F-04-3）。
- 未做 Git 写入、提交、推送、发布、部署；未读取任何真实凭据；未扩展文件/命令/网络/付费权限。
- `maef-test.cmd security` 本轮未运行（其历史读数不可作为当前树结论）。
- 本报告不构成人工验收；AC-068 的最终判定仍需独立复核与负责人签字。

## 七、findings

- F-04-1（medium，已修）：上游中文额度耗尽表述「已达到 Token Plan 用量上限…」未被识别为额度耗尽，纯文本判 `unknown`、带 429 判 `rate_limited`，违反 F-04「额度耗尽与速率限制分开记录」。已在 `packages/maef-orchestrator/src/model-failure.ts:25-31` 修复，并以先红后绿的两个反例测试留证。
- F-04-2（low，开放未修）：读取会话失败时，端口错误原文仍会进入归因 detail（`packages/maef-orchestrator/src/attribution.ts:128`、`195`、`643`、`716`）。该 detail 属于读取失败原因，不属于模型故障分类，本轮未改以免扰动既有断言；按 F-04「不持久化错误原文」的严格读法，后续应收敛为固定文案。
- F-04-3（low，开放未修）：本轮没有针对「故障不得触发 provider 切换」的自动化反例测试；结论 `packages/maef-adapter-opencode/src/team.ts:301` 与 `provider-route.ts` 目前只有代码阅读证据。
- F-04-4（low，开放未修）：全量 `test all` 存在一项与本次改动无关的既有失败 `tests/project/entry-docs.test.ts`（仓库根缺 `AGENTS.md`），本轮未修，也不计为通过。
