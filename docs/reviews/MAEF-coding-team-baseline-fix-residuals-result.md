# 底座修复残留（CTB-02、CTB-03）交付结果

2026-11-17；项目目录 `F:/projects/MAEF`；分支 `b1-dev`；HEAD `ea65e438f4471e2ed972761e00bb12cb83e0542c` 加现有未提交工作区（全部改动保留，未做 Git 写入/commit/push）。

执行依据：负责人转交的执行合同 `docs/tasks/MAEF-coding-team-baseline-fix-residuals.md`（转交即签发本地修复）。
复核依据：`docs/reviews/MAEF-coding-team-baseline-fix-review.md`（独立复核报告，登记两个残留）。

本报告只交付两个未闭合路径（CTB-02、CTB-03）与复核报告中的一条非阻塞元数据记录。**不重述已闭合项**（CTB-01、CTB-04 及 NWL-01…NWL-11）：它们只跑了受影响回归，未改动语义，也未在本报告中重复登记。

**结论**：两个残留均已修复，并有与复核反例一一对应的合成反例作为证据；本包**未**签发真实运行，**未**扩大 release 范围，**未**自签验收。交付停在独立复核点。

---

## CTB-02 —— 核对未知结果的入口漏掉绑定守卫

### 根因

绑定守卫（`baselineMismatch(run)`：底座三元组 + 每角色 `contract_sha256` / `view_sha256`）此前只挂在推进入口 `step()` 上。恢复入口 `reconcile()` 是另一条路径：它自己读会话、做归属结算，并直接调用 `handleIntent` / `handleReport`，而这两个处理函数当时各自**没有**守卫。

结果是：**重启后底座、契约或项目材料发生变化的运行，恢复入口仍会在运行从未收到的规范下结算旧派发、接受报告并准备下一派发**；而推进入口会阻塞，于是同一条运行在不同入口上表现不一致——这正是复核报告记录的口径问题（"不是先提交再靠后续 advance 发现"，而是恢复入口根本没有守卫）。

复核报告给出的忠实观测（修复前）：重启后 `reconcile` 返回 `converged`，派发从 `[unknown]` 变为 `[completed, prepared]`，`blocked=null`，`sendCount` 仍为 1。没有重发，但已经产生不该产生的状态推进与新派发准备。

### 修复

1. **共享绑定守卫**：`baselineMismatch(run)` 成为唯一的绑定判定，被三处共用——`reconcile()` 的归属循环之前、`handleIntent()`、`handleReport()`。判定内容不变：底座三元组（`baseline_id` / `baseline_version` / `baseline_sha256`）与每个角色的 `contract_sha256` / `view_sha256`。
2. **失配明确阻塞，且发生在写业务状态之前**：`reconcile()` 在守卫处写事件 `run.binding_mismatch`（含失配原因、在途派发清单），随后 `pause(reason="baseline_version_mismatch")`，返回 `outcome="still_unknown"`。守卫在归属结算、报告接受、下一派发准备、终态改变**之前**，所以失配时没有任何结算、没有报告被接受、没有新派发被准备。
3. **不把不匹配的回答当成已认可报告**：失配路径不写报告行；守卫在 `parseIntent` / `parseReport` 之前，因此不匹配正文既不会被解析也不会被登记。
4. **保留不改变业务状态的原始观察**：`dispatch.late_observation`（迟到结果）等观察路径保持原样，它们不改变运行状态。
5. **终态保护优先**：守卫分支只在 `run.state` 不是 `completed` / `failed` 时写入；终态运行不写事件、不写暂停、不改状态。
6. **绝对期限优先**：`reconcile()` 的期限判定仍在守卫之前（先 `wall_clock_exhausted`，再绑定守卫），期限不会被守卫覆盖。
7. **阻塞原因可见**：`status()` 中，运行处于 `paused` 且最后一条暂停为 `baseline_version_mismatch` 时，`blockedReason` 取 `baseline_version_mismatch`（优先于 `unknown_outcome`）；既有 `unknown_outcome` 断言不受影响。

### 反例（合成，与复核反例一一对应）

新增 `packages/maef-orchestrator/tests/baseline-residuals.test.ts`，CTB-02 共 **9 项**，全部通过：

| 反例 | 覆盖点 |
| --- | --- |
| 重启后项目材料变化时拒绝 reconcile unknown 派发 | 阻塞、`still_unknown`、派发仍 `unknown`、0 报告、`run.binding_mismatch` 事件、未重发 |
| 重启后底座资产变化时拒绝 reconcile unknown 派发 | 同上（资产侧） |
| 重启后契约变化时拒绝 reconcile unknown 派发 | 同上（契约侧） |
| 项目材料变化时拒绝接受 Builder 报告 | 报告未写入、派发仍 `unknown` |
| 项目材料变化时拒绝接受 Guardian 报告 | 报告未写入、派发仍 `unknown` |
| 项目材料变化时拒绝结算 `sent` 派发 | 派发仍 `sent`、未重发、无报告 |
| 绑定仍成立时收敛且不重发 | `outcome="converged"`、`[completed, prepared]`、同一消息键只发 1 次 |
| 终态运行保持终态 | `nothing_open`、状态/暂停/派发不变 |
| 绝对期限保持 | 期限原因 `wall_clock_exhausted` 优先、派发仍 `unknown` |

关键覆盖点：重启后底座/契约/项目材料三种变化；`unknown` 与 `sent` 两种在途状态；Orchestrator 意图与 Builder/Guardian 报告三种回答形态；正确绑定仍能收敛且不重发；终态保护与绝对期限保持。

### 忠实性验证（复现复核记录）

为确认反例不是"测试自证"，本轮临时回退了三处守卫（`reconcile` 循环前、`handleIntent`、`handleReport`）与 CTB-03 的真实目标检查，同一测试文件随即 **9 项红**（CTB-02 六项 + CTB-03 三项），与复核报告描述的缺陷行为一致。临时探针打印出的修复前观测：

```
BEFORE {"dispatches":["orchestrator:unknown"],"blocked":"unknown_outcome","sends":1}
AFTER  {"outcome":"converged","dispatches":["orchestrator:completed","builder:prepared"],"blocked":null,"sends":1,"reports":0}
```

与复核报告原文一致（`converged`、`[completed, prepared]`、`blocked=null`、`sendCount` 仍为 1）。随后按备份**还原**实现并复跑为绿；临时探针文件已删除，工作区无残留。

### 限制

- 反例全部基于**合成替身**（脚本化角色），只证明**宿主**如何结算、拒绝和写入，**不证明**真实模型会遵守绑定，也不证明真实三角色互操作成立。
- 守卫覆盖的是宿主进程内的判定；它**不能**阻止运行期间在磁盘上被换掉的底座资产本身被别的主体读取。

---

## CTB-03 —— 读取项目材料的路径检查可被目录链接绕过

### 根因

`readOne` 只用 `resolve` / `relative` 做**词法字符串**检查（绝对路径、`..` 越界），随后 `statSync` / `readFileSync` **跟随链接**读取。名称留在项目内、真实目标在项目外的材料因此被交付：复核反例中，获准项目的 `.sop` 是指向同一临时根内 `outside` 目录的 junction，读取返回 `accepted=true`、`outsideContentDelivered=true`，虚构的另一项目正文进入角色视图。属于新增读取器中的不完整边界实现。

### 修复

策略一句话：**材料的真实目标必须在授权项目的真实根之内。**

1. **真实根**：`readProjectRuleViews` 先 `realpathSync(projectDir)` 得到 `realRoot`——授权项目**真正指向**的目录。项目通过别名到达时按 `realRoot` 判定：别名既不扩大范围，也不会让宿主把一个项目误认成另一个项目。
2. **词法检查在前**：绝对路径引用与 `..` 越界仍在读取前拒绝（保留原口径）。
3. **真实目标检查**：`readOne` 对材料路径 `realpathSync(path)` 得 `realTarget`；用 `relative(realRoot, realTarget)` 判定越界（`""` / 以 `..` 开头 / `isAbsolute` 一律拒绝）。**跨卷目标**无法落在根内，`isAbsolute` 分支以同一理由拒绝。
4. **统一覆盖**：目录 junction、文件链接、祖先链接（链接在持有材料的目录上）在 `realpath` 处收敛为同一个真实目标，因此**同一策略**覆盖三类链接。
5. **从被检查的目标读取**：交付的字节来自**已核对的 `realTarget`**，而不是名字所指的那个路径。
6. **项目内的链接不被误伤**：真实目标仍落在 `realRoot` 内的链接是同一项目的同一份内容，正常交付。

### 反例（合成，纯合成材料）

新增测试文件中 CTB-03 共 **7 项**（6 通过 + 1 条因本机权限跳过），另加 **1 项 CLI 负例**：

| 反例 | 覆盖点 |
| --- | --- |
| 目录 junction 越出项目 | 拒绝（`is outside the authorized project`） |
| 祖先目录链接越出项目 | 拒绝 |
| 文件链接越出项目 | 拒绝（本机 `EPERM`，条件跳过，见限制） |
| 通过别名到达的项目正常交付 | 别名按真实根处理，正文是**本项目**的 |
| 别名不会误认另一项目 | 交付 PROJECT A，不含 PROJECT B 正文 |
| 项目内链接正常交付 | 真实目标在根内 ⇒ 交付 |
| `start` 在材料越界时不写运行 | 无活动运行、0 发送 |
| **CLI 负例**（`tests/integration/work-loop-cli.test.ts`） | 拒绝码 `INVALID_INPUT`、**0 会话创建**、**0 prompt**、**无 `work-loop.db`** |

### 限制

- **文件链接用例在本机被跳过**：本机 `symlinkSync(..., "file")` 与目录 symlink 创建失败（`EPERM`，无 `SeCreateSymbolicLink` 权限）；只有 junction 可创建。该用例以 `it.skipIf(!FILE_LINK_SUPPORTED)` 条件跳过，**同类策略由 junction 与祖先链接反例覆盖**，但**文件链接路径本机未被实际执行**。这是一条如实登记的未覆盖路径，不是通过。
- **跨卷策略未被实测**：本机无第二个卷可用；跨卷目标在 `relative(...)/isAbsolute` 判定上被拒绝，但**没有实测**跨卷材料。
- **检查与读取之间的窗口**：`realpath` 检查与 `readFileSync` 之间，目标理论上可被替换（TOCTOU）。本包未引入句柄级固定，属已知残余风险。
- 全部反例使用**纯合成材料**（临时目录中的样例项目）；**未读取任何真实外部资料**来证明缺陷。

---

## 非阻塞记录：批准元数据未逐字段比较

复核报告的记录：CTB-01 的来源批准日期/批准原文与锚点未逐字段比较。

本轮采用复核给出的两个可选口径中的**后者——校验重复字段**（不新增审批产品）：`packages/maef-orchestrator/src/baseline.ts` 的 `approvalProblems` 现在**逐字段**比较资产副本与锚点：

- `source.approved_on` ↔ 锚点 `approved_on`
- `source.approval` ↔ 锚点 `approval`

不一致即拒绝加载。**锚点仍是唯一记录**，资产里的副本不得讲另一个故事。**未自动生成任何批准，未改动规范正文，未新增依赖。**

反例 3 项（`baseline-residuals.test.ts`）：真实资产与锚点一致；资产副本日期不同 ⇒ 拒绝；资产副本批准原文不同 ⇒ 拒绝。

---

## 证据

### 改动文件（SHA-256）

| SHA-256 | 文件 |
| --- | --- |
| `512acd3561b106461591b09c0ff2ad157359091db002a591a9a0ab4b34e206cd` | `packages/maef-orchestrator/src/service.ts` |
| `315105575e1113dd1b329a185de82a767365f89515c7b4a35706b7cf74ff0188` | `packages/maef-orchestrator/src/project-rules.ts` |
| `c1cdf92e417d094e925aab98f62f2d34137e15199c36da7c1d26d37799309451` | `packages/maef-orchestrator/src/baseline.ts` |
| `deba989778f9b4dae1d1e42030d1b142f1731e08ab7d08c8d9ffaa7d2c548379` | `packages/maef-orchestrator/src/fakes/fake-port.ts` |
| `ca3ae42e6faa92e365f186040a7df32ecb63df0edd41277445dd6190c575e08c` | `packages/maef-orchestrator/tests/baseline-residuals.test.ts`（新增） |
| `094f702a8f7b6c2ab03a424210ef2b9d3f9591c0008e457cc0b01e85b4401786` | `tests/integration/work-loop-cli.test.ts` |

`fake-port.ts` 只新增一个替身选项 `wrongAckFromSend`（第 N 次及以后的发送返回错误 ACK），用来**忠实复刻**复核反例，不改变被测语义。

### 本轮实测退出码

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `pnpm run typecheck` | 0 | — |
| `pnpm run lint` | 0 | — |
| `pnpm run test` | 0 | **40 文件 / 626 通过 + 1 跳过 = 627**（本包前 39 / 607） |
| `pnpm run test:integration` | 0 | **7 文件 / 70 项**（本包前 69） |
| `pnpm run security` | 0 | — |
| `pnpm run verify` | 0 | typecheck → lint → test → security → integration → plugin:typecheck → plugin:build |
| `python scripts/validate-kit.py` | 0 | 13 schema / 13 正例 / 108 负例 / **16 任务卡** / 17 必需 AC / 依赖无环；`runtime_tests`、`sop_L4`、`human_approvals` 仍 `NOT_RUN` / `PENDING` |
| `python .sop/runtime/sop.py sync --stage L2` | 0 | — |
| `python .sop/runtime/sop.py audit --stage L2` | 0 | — |
| `python .sop/runtime/sop.py check --stage L2` | 0 | — |
| `python .sop/runtime/sop.py guard --stage L2` | 0 | — |
| `python .sop/runtime/sop.py verify` | **1、1、1、0、0** | 前 3 次失败的是 `test` 门禁，第 4、5 次通过；见下 |

**固定 SOP `verify` 的真实结果（如实登记，不只报 0）**：`verify` 连续 **5** 次实测退出码为 **1、1、1、0、0**——前 3 次失败的都是 `test` 门禁，第 4、5 次退出 0；失败用例为 `plugins/maef-desktop-panel/tests/native-deadline.test.ts`（250 ms 预算内走了另一条消息分支，得到 `did not answer` 而非期望的 `stopped answering`）与 `tests/integration/cli-process.test.ts`（60 s 用例超时）。这两个用例**都不在本包改动范围**（本包未改 Desktop 插件源码，也未改该 CLI 进程用例），且都是**时间敏感**用例：同一命令 `pnpm run test` **单独运行**退出码 **0**（40 文件 / 626 通过 + 1 跳过 = 627），该插件用例**单独运行**为 **4/4** 通过。因此该失败应读作**门禁负载下的既有不稳定**，而**不是**本包引入的回归；但**不得据此宣称门禁稳定通过**——`verify` 本轮实测退出码为 **1、1、1、0、0**，不得只报 0，是否单独立包修复这两个时间敏感用例由负责人决定。本轮**未**为迎合门禁改写 `target_stage`、`.sop/sync.json`、固定 SOP 引擎、超时配置或任何测试用例。

新测试文件单独复跑：**19 项 = 18 通过 + 1 跳过**（CTB-02 九项；批准元数据三项；CTB-03 七项，其中文件链接一项跳过）。CLI 集成文件：**42/42 通过**（本包前 41）。

### 受信边界（本包新增，原样报告）

**原生 Session 0；原生会话实例 0；模型/Provider 请求 0；真实提示 0；真实凭据读取 0；Desktop 注册 0；新增依赖 0；会话盘点 0。**

合成通过 **≠** 真实模型遵守 / 真实三角色能力 / 权限隔离 / 套餐容量成立。本包未做、也不声称做过：真实三角色无工具协作、工具回合负例、deny-all 的真实本地拦截观测、套餐容量观测、release 范围扩大。

### 明确未做

- 未签发真实运行；未启动真实三角色测试；未创建原生 Session；未调用真实模型或 provider；未读取真实凭据；未盘点会话；未注册 Desktop；未改全局配置；未动旧预算账本；未做 Git 写入/commit/push；未发布/部署/生产访问。
- 未改获批规范正文，未改资产规范含义，未改 provider 路线；`release.required_task_ids` 仍为 `["B1-S1"]`，B1-S1 仍 `blocked/blocked`；旧 9/4 原生预算偏差原样保留未追认；NWL-01…NWL-11 保持关闭。
- 获批审阅原文 `docs/proposals/CODING_TEAM_BASELINE-0.1-review.md`（SHA-256 `dfb318a1790f5f413083c55f2e11d7373dfe928c22ec62d9e9d4e34b3671143e`，字节未变）；资产规范内容摘要 `56f177aa64b2dfeb3b8e4401cd3baf85dfd810acee87e9008b5ffcf73aba7ef3`；资产文件摘要 `10f38048610d664b874e05a9f4cde3faaffb97858e2a5cf24aa3ac0f12a10ac2`；批准锚点文件摘要 `b463456095ea33cf122237e01f82da261b2cc9db48a91e48552312b393f9a014`——本包**未改动**资产与锚点。

---

## 待负责人决定（沿用上一包待决项，本包未答复）

1. 真实三角色互操作（严格 5 次派发）的签发范围；
2. 工具回合负例与 deny-all 真实拦截观测的签发范围；
3. 套餐容量观测的签发范围；
4. 是否把本包纳入 release 验收范围；
5. 未来版本的批准锚点流程。

本报告**不**代替以上任何一项的批准。
