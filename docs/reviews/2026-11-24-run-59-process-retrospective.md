# run-59 流程复盘：时间与 token 去了哪里，以及下一轮怎么省

日期：2026-11-24｜范围：**流程复盘**，不含实现｜数据来源：run-59 账本、
`build/three-role-live/run-59/evidence/`、隔离实例的 `opencode.db`、仓库外宿主资产目录。

## 0. 一句话结论

这一轮**没有跑到业务**——Leo（构建者）一次都没被派工，Claire（复核者）也没有。
所有消耗都花在**让 Morgan 产出第一份合规 intent** 上，而它卡在了两个本该由框架
自动处理、却都升级成"暂停找负责人"的点上。您的判断是对的：**"Morgan 没按契约
返回"是角色可以自行修复的事情，不该惊动您**；框架里本来就有这条自动通道
（`requestRepair`），只是 `knowledge_refs` 的校验被归到了"暂停"那一类。

## 1. 事实基线：这一轮到底做了什么、没做什么

| 角色 | 会话 | 是否被派工 | token（input / output / reasoning） | cache_read |
| --- | --- | --- | --- | --- |
| Morgan（编排者） | `ses_maef_daf34e83b895f2411fd92f02` | **是，2 次** | **225,495 / 10,945 / 30,233** | **2,243,181** |
| Leo（构建者） | `ses_maef_cbc1212979cab8b7d1185316` | **否（0 次）** | 0 / 0 / 0 | 0 |
| Claire（复核者） | `ses_maef_047c2512d06782472c3863b3` | **否（0 次）** | 0 / 0 / 0 | 0 |

- 账本：dispatch 2 条（seq1 `rejected`、seq2 `sent` 未结算），intents **0**、reports **0**。
- 厂商调用：ASR 0、LLM 0。
- 写面变更 0、越界 0、删除 0。
- 轮次墙钟：`03:09:31Z` 起，`deadline_at 06:09:31Z`（3 小时额度），
  **实际用到 `03:21:35Z` 暂停 ⇒ 有效运行 12 分 04 秒**，占额度 6.7%。

结论：**轮次本身很省时；贵的是"跑了但没产出业务"**——12 分钟、25 万输入 token，
只换来 0 份报告、0 条 intent。

## 2. 时间与 token 的去向（逐轮实测）

Morgan 的 27 个 assistant 回合（`session_message` 逐条读出）：

| 阶段 | 回合 | 时间 | token | 干了什么 |
| --- | --- | --- | --- | --- |
| 读材料 | seq5–91 | +0s → +36s | in≈65k | 读 `PortraitServiceImpl`、`LlmResponseParser`、`VoiceServiceImpl`、controller、mapper… |
| **反复确认"缺陷 2 是不是死代码"** | seq105–297 | +40s → +464s | in≈80k | **同一个问题问了 12 遍**：`savePortrait` 无调用方是"设计上不调用"还是"漏了接线" |
| 压缩上下文 | seq309 | +617s | — | 发生了一次 compaction |
| 拼 JSON | seq312–348 | +673s → +704s | in≈22k | 反复猜"MAEF 期望什么格式"，最后自己纠正"去掉 dispatch_id、commands_f…" |

**最大的单点浪费：`savePortrait` 那 12 个回合（约 8 分钟、约 8 万输入 token）。**
原因是它**没有 grep/glob 工具**——它自己在推理里写了"I don't have a grep tool
(only read)"，于是只能用"逐个 read 目录、再 read 文件"的方式找调用方，
每读一次就重来一遍整个问题。

**第二个浪费：格式猜错。** seq336–348 才开始猜输出格式，猜错两次
（多出 `dispatch_id`、`commands_f…` 顶层字段）⇒ seq1 被 `rejected`，
走了一次自动 repair（`answer.repair_requested`）⇒ 又重来一遍。

**第三个浪费：`knowledge_refs` 的合法取值从未被告知。**
实测：`managed/task-input.md`（4386 字符）里 `knowledge_refs` **一次都没出现**，
四个合法 fact id **一次都没出现**（`meetus-login-credential` 等）。角色只能猜，
猜了就撞 fail-closed。

**第四个浪费（宿主侧）：为"让角色能干"而写的工具链过重。**
仓库外 `C:\Users\Public\maef-trial\run-59\` 89 个文件，其中**分析脚本就有 7 个**
（`analyze-capture` / `analyze-quotes` / `analyze-json-errors` / `analyze-key-shape` /
`analyze-malformed-counts` / `analyze-repair-loop` / `msg-shape` 等），单看名字就知道
是**一次性诊断脚本**，不是可复用资产。诊断畸形 key 的结论（1 处 `{"field="community_participation"}`）
其实一个脚本就够了。

## 3. 您的判断落到代码上：框架本来就有"自动让角色重答"这条通道

`packages/maef-orchestrator/src/service.ts:3048` `requestRepair(...)`：

- 用途：**"答案不符合角色契约的形状，不是决定"** ⇒ 宿主**不问人**，
  直接给同一个角色补发一条带 note 的消息，让它重答。
- 上限：`MAX_REPAIRS_PER_ROLE = 2`（`service.ts:158`）——第三次才暂停，
  所以不会无限问。
- 注释里写得很清楚（`service.ts:3024-3046`）：
  > "An answer that does not satisfy the form of the contract of the role is not a
  > decision: the host asks the same role for the answer again and the run goes on."
  > "The refusal of the meaning of an answer is not a repair."

**问题就在这句分界线上：`knowledge_refs` 被归到了"意义"那一侧。**
`service.ts:2855-2858`：

```ts
if (intent.decision === "dispatch" && intent.knowledge_refs !== undefined) {
  try { this.factViewsOf(run, intent.knowledge_refs); }
  catch { this.pause(run, dispatch, "knowledge_reference_invalid", …); return "stop"; }
}
```

一个**引用了不存在的知识 id**的 intent，性质上与"多了一个顶层字段"是同一类：
**形状不对**，而且宿主**知道正确答案是什么**（合法 id 只有 4 个，宿主手里就有）。
它既不需要负责人，也不需要"暂停"——它需要的是一句 note：
"knowledge_refs 只能填 `docs/facts.json` 里 status=current 的 id：…；或者整个去掉。"

⇒ **本轮真正该发生、却没发生的事**：Morgan 第二份 intent 填错 knowledge_refs 之后，
宿主自动补发一条 note 让它自己改，第三份 intent 直接合规，轮次继续往下走，
**全程不需要问您**。实际发生的是：暂停 → 我向您汇报 → 您给决定 → 我再想办法续跑，
中间还撞了两个框架缺陷。

## 4. 三个建议（按收益排序，均为待批建议，本轮未实施）

### 建议 A（最高收益）：`knowledge_refs` 校验失败改为自动 repair，不暂停

- **改哪里**：`service.ts:2855-2858`，把 `pause(...)` 换成 `requestRepair(...)`，
  并把 `requestRepair` 的 `reason` 联合类型加上 `"knowledge_reference_invalid"`。
- **note 里带什么**：合法 id 的完整清单（宿主手里就有 `facts.json` 的 current 集）
  ＋"或者把 knowledge_refs 整个去掉（允许为空）"。
- **边界怎么守**：repair 次数仍受 `MAX_REPAIRS_PER_ROLE = 2` 约束；
  两次仍不改正 → 暂停找负责人（这时才值得惊动您）。
- **为什么这不削弱底线**：`factViewsOf` 仍然是唯一的准入闸口，
  非法 id 照样进不来；改的只是**谁来告诉角色"你填错了、正确的填法是什么"**。
  这与 F-10「Morgan 的 knowledge_refs 选择当前材料，宿主检查」的既有要求一致，
  只是把"检查后暂停"改成"检查后自动纠正一次"。
- **顺带修**：把合法 id 清单写进角色可见材料（`task-input.md` 或角色视图），
  让 Morgan 第一次就填对——这一步连 repair 都不需要。

### 建议 B：给角色最小的检索能力，别让它们用 read 模拟 grep

Morgan 那 12 个回合的根因是**没有 grep**。两条路：

- **B1（轻）**：在角色的可执行命令白名单里加一条整串命令
  （如 `cmd /c git grep -n <pattern> -- Java/meetus-api/src/main/java`），
  走现有的"整串命令白名单"机制，不新增机制。
- **B2（重）**：给角色视图加"检索工具"。机制更重，**本轮不建议**。

您说过"不希望 Build Agent 的功能太重"——**B1 正好符合这个取向**：
一条命令，不是新工具、不新协议、不扩大权限面。

### 建议 C：把"诊断"从轮次里挪到轮次之前

这一轮的**真实缺陷定位**（畸形 key 的形状、124 条可解析）是我在**宿主侧**用
一次性脚本做的，做完才写进任务卡给角色。角色因此要重新验证一遍
（Morgan 那 12 个回合就是在做这件事）。

- **C1**：宿主在轮前把"缺陷是什么、证据在哪、修复方向是什么"写成**结论**，
  角色的任务书只保留"验证这个结论并实现"，**不再要求角色独立重新判定**。
  Morgan 只该做**编排**（决定谁做什么），不该做**技术侦查**。
- **C2**：验收标准（AC-005）里"或者 Morgan 书面判定 `savePortrait` 是死代码并给出依据"
  这一条，把**技术判定**留给 Leo（构建者）去做，Morgan 只检查依据是否成立。
  现在的写法把最重的技术判断压给了最不该做它的角色。

## 5. 时间与 token 的账（一个粗但可核的模型）

| 段 | 时长 | token 量级 | 是否有产出 |
| --- | --- | --- | --- |
| 轮前备料（宿主） | ≈38 分钟（10:31→11:09） | 宿主侧，不计角色 token | ✅ DB/账号/探针/抓包/白名单/任务卡全部就绪 |
| 第 1 次 run | 12 分 04 秒 | ≈25.7 万 in + 4.1 万 reasoning | ❌ 0 intent、0 report、0 厂商调用 |
| 续跑尝试 1（spec 路线） | ≈1 分钟 | 0 | ❌ `MAEFRUN-RSM-002`（框架缺陷①） |
| 续跑尝试 2（注入依赖） | ≈1 分钟 | 0 | ❌ `SESSION_BUSY`（框架缺陷②） |
| 复盘与落档 | ≈20 分钟 | 宿主侧 | ✅ 本文档 + 交接 + 状态块 |

**若建议 A + B + C 落地，同样这一轮应有的形态**：
Morgan 一次 intent 就合规（或一次自动 repair 后合规）⇒ Leo 被派工做技术工作 ⇒
Claire 复核 ⇒ 轮末我独立复算。**同一轮里不再需要您做任何决定。**

## 6. 还没做完的（诚实列出）

- **run-59 仍 `paused`，业务一轮都没跑成**。AC-004/005/006 全 pending。
- 轮末独立复算（库行数增量／写面逐文件比对／`llm-capture` 逐条核对）**未做**，
  因为没有结果可算。
- 三个框架缺陷（`readRunOf` 恒 null／暂停不结算 dispatch／角色不知合法 id）
  **只登记未修**。
- 本文档**不含任何实现**；建议 A/B/C 都还没动代码。

## 7. 需要您决定的两件事

1. **建议 A（`knowledge_refs` 改为自动 repair）要不要现在做**——
   它落在已授权批次 F-04（故障暂停）附近，但 F-04 的原文讲的是"模型故障"，
   `knowledge_refs` 的形状错误是否算进 F-04，需要您一句确认；
   若不算，建议单开一项（例如 F-33「引用校验失败走自动纠正」）。
2. **建议 B1（给角色加一条 grep 整串命令）要不要进白名单**——
   这会改写面与命令清单，属于白名单变更，需要您明确授权。

其余部分（B、C 的准备性工作、缺陷登记）我可以在不惊动您的前提下先做。
