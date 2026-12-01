# 宿主侧代码的一次性产品化 与 MAEF 自举写面（负责人 2026-11-19 决定）

**决定出处**：负责人 2026-11-19 的书面答复（逐字）：「第2个问题：①一次性产品化 ②允许MAEF自行编写」。
**书面记录**：`docs/approvals/2026-11-19-owner-harness-productization-approval.json`（**助手如实转录，非自签**）。
**适用范围**：`B1-S1-T` 的范围变化 ＋ 自举写面的最小规则。本文是**设计与规则**，不是实现；实现仍走「准备材料 → 绑定摘要 → 轮次批准记录 → 真实运行」的既有流程。

---

## 0. 口径变化（必须说清）

旧口径：**MAEF 不能改写守着自己那道门的东西**（因为门禁代码由外部编码执行者写、独立复核由另一方做）。

新口径（负责人已定）：**MAEF 可以写门，但不能批准门，也不能在被自己写的那一轮里使用它。**

三条推论，贯穿全文：

1. 「谁写」不再是能力问题，而是**审批问题**——MAEF 本来就能写（Leo 就是 MAEF 的角色会话），缺的是「写完谁负责点头」。
2. 独立性的来源从「**换个人写**」改成「**角色分离 ＋ 人的验收**」：同一轮内 Leo 写 → Claire 复核 → Morgan 收口，协议已经强制这个顺序（`checkStage` 要求 Guardian 在 Builder 交付之后才可被派发；`checkClosure` 要求 Guardian 的 `prior_reports` 含 Builder 那份报告）。
3. **控制机制类产物永远不是低风险**：已采纳的低风险五条规则第一条是「不改 MAEF 控制机制」，而宿主侧运行器、门禁、协议、schema 正是控制机制 ⇒ 每一件自举产物都必须由**负责人人工验收并签署**，Morgan 不得代签。

---

## 1. 为什么必须产品化（已付过账的成本）

run-02…run-13 一路手写复制了十二份宿主侧 harness，每轮都要人肉对齐：契约常量、门禁序列、`--mode plan|run|resume`、安全码前缀、摘要算法、证据命名族。run-13 又新增了 `--mode resume`，复制成本当场再涨一次。

产品化之后：**门的逻辑只实现一次、只被独立复核一次**；此后每轮只做「spec vs 固定契约」的机械比对——这正是今天已经在做的 `package_digest` 绑定，只是把「被比对的东西」从「脚本里的常量」换成「一份 spec 文件」。

---

## 2. 产品化的目标形态

### 2.1 一个新包：`packages/maef-runner`

把今天散在 `scripts/three-role-run-02/lib/*.mjs`（`env` / `lifecycle` / `readiness` / `redact` / `workspace`）与 `scripts/three-role-run-13/lib/*.mjs`（契约常量、摘要、批准记录校验、归属、写面、证据导出、指令文件 hold/restore）里的**门禁语义**提升为包的正式实现：

```
packages/maef-runner/
  src/round-spec.ts      读 spec，校验结构与范围事实
  src/digest.ts          材料摘要（算法与今天相同：四份材料 sha256 按序拼行）
  src/approval.ts        轮次批准记录读取与绑定校验
  src/plan.ts            plan 模式：无副作用的核对与打印
  src/run.ts             run 模式：门禁序列与真实运行
  src/resume.ts          resume 模式：同一 run、同一账本、把人的话送回 Morgan
  src/lib/{env,lifecycle,readiness,redact,workspace}.ts   从脚本库提升的门禁原语
```

**门禁语义必须逐条等价**，用一张「等价性测试表」固定（例如：凭据闸门在账本预留之前、端口占用即拒且不结束外来进程、目录归属对 run-N 拒绝 `run-N-execution-*` 族、指令文件按摘要复原、证据导出前洗白）。

### 2.2 一份契约：`schemas/round-spec.schema.json`

`package_digest` 的**绑定对象从「四份材料」扩展为「四份材料 ＋ spec」**，范围事实来自 spec：

| 字段 | 说明 |
|---|---|
| `schema_version` | spec 结构版本 |
| `run_id` | 每轮新标识 |
| `project_dir` | 工作目录 |
| `instance_port` / `core_port` | 每轮新端口 |
| `provider` | id、model、`credential_env`、`config_path`、`native_binary{path,sha256}` |
| `limits` | `budget`、`wall_clock_ms`、`request_timeout_ms` |
| `materials` | 四份冻结材料的路径（config / instance_config / task_input / plan） |
| `write_files[]` / `read_files[]` / `commands[]` / `network[]` | 三个角色各自的权限面 |
| `evidence_dir` / `temp_root` / `instance_data_dir` / `attempt_ledger` | 轮次的落点与一次性账本 |
| `instruction_file` / `hold_instruction_file` | 指令文件的取走与复原 |
| `accepted_risks[]` / `accepted_dependency_exception` | 每轮重新绑定的风险例外 |

**不变的部分**：批准记录仍然必须绑定该轮自己的摘要、范围事实、风险例外与有效期；机制不变，只是范围事实的**来源**从脚本常量变成 spec。

### 2.3 三个命令（`packages/maef-cli`）

```
maef work-loop plan   --spec <file> --approval <file>      # 无副作用核对
maef work-loop run    --spec <file> --approval <file>      # 一次尝试
maef work-loop resume --spec <file> --approval <file> --note "<负责人原话>"
```

**`resume` 进 CLI 就是「人的决定入口」**（闭合 **GAP-11-2**）：今天 `resume` 只在服务层 `packages/maef-orchestrator/src/service.ts:612`，CLI 只有 `start|status`，所以 run-12 只能作废。产品化之后，暂停中的运行可以被人的原话接上——同一 `run_id`、同一 `work-loop.db`、同一尝试账本、不重跑。

### 2.4 迁移路线

1. **阶段一（本次批准覆盖的那一轮）**：新包实现三模式；`scripts/three-role-run-02…13/**` **保持冻结不动**（历史产物，不删不改不重写）；**run-14 起改走产品化路径**。
2. **阶段二**：脚本库的门禁原语提升进包；提升之后**旧脚本仍能跑**（不点它们的 import，避免动历史证据）。
3. **阶段三**：`scripts/three-role-run-NN/**` 只作为历史证据保留，**不再新增**。

### 2.5 验证面

- 新包自带单元/集成测试（env 审计、账本一次性、摘要、归属、写面、拒绝码）。
- `scripts/validate-kit.py` 增加新 schema 的正例与反例（schema 计数 13 → 14）。
- 每次真实运行后，宿主侧仍做独立取证（写面核对、禁区未动、`AGENTS.md` 逐字复原、端口释放、命令独立复跑、报告合法性、切分理由落盘）。

---

## 2.6 run-13 取证产出的**必修项**（2026-11-19 收口轮追加）

run-13 真实跑完一轮协议流程，但**宿主层收尾炸了**，留下四条必须在新运行器里改掉的东西。取证全文：`docs/reviews/MAEF-run-13-host-side-closure-review.md`。

**必修一：收尾路径每一步都要有保护，且原始错误必须落进证据文件。**

run-13 的收尾抛了未捕获异常，而 `safeReason`（`scripts/three-role-run-02/lib/run-02-runner.mjs:115`）只在 `error.details.safe === true` 时保留原始 message，否则一律换成固定句 ⇒ **异常的类型、消息、堆栈全部丢失**，进程只留一句「the run stopped in the step …」和一个退出码，**连一份证据文件都没写出来**。

⇒ 新运行器必须：①收尾的**每一步**都有保护（现状：`openLedger` 的回退分支 `run-13-runner.mjs:865`、`exportDumps`（`:1719`）、两次 `waitPortReleased`（`:1584`/`:1592`）**都没有保护**）；②**原始错误（类型 / 消息 / 步骤）写进证据文件**，不许只留固定句；③**证据文件先于 dump 写出**（写不出证据就不许去导 dump）。

**必修二：写面检查必须重写。** 现状（`compareFiles`，`run-13-runner.mjs:981-1003`）有四个结构性缺陷：

| # | 现状 | 后果 | 新运行器 |
|---|---|---|---|
| 1 | 只遍历 `after` | **被删除的文件永远不被报告** ⇒ 角色删掉禁区文件也会报「一切正常」 | 比对集合必须包含「`before` 有、`after` 没有」的文件 |
| 2 | 写面目录同时被排除在 `before` 与 `after` 之外 | 写面**内**的写入永远不可见 ⇒ `insideWriteFace` 结构上恒为 0，证据里那行「N file(s) in the evidence directory」永远是 0 | 写面内必须可见且被计数 |
| 3 | 只比 `mtimeMs` | 内容变了但 mtime 被保留 ⇒ 不可见 | 比对内容摘要（必要时比对大小＋摘要） |
| 4 | 比对范围是**整个仓库** | **宿主的任何并发写入都会被算成角色的越界**（run-13 里 `verify_write_face` 必然为 `ok:false` 的直接原因） | 以「**本轮写面**」为基准集合，而不是全仓库 |

**必修三：运行期规则——宿主在 run 活着期间不得写仓库。**

run-13 期间助手自己写了 6 个仓库文件（`docs/` 四个 ＋ `.sop/sync.json`/`.sop/state.json`），**全部被算成了角色的越界**。⇒ 新运行器配一条硬规则：**run 活着期间，宿主不得写仓库**；连 `sop.py sync/check/audit/guard` 这类会落盘的门禁命令也不许跑（它们写 `.sop/sync.json` 与 `.sop/state.json`）。运行期若必须记事实，写在**仓库外**。

**必修四：SOP 的同步指纹必须排除运行期产物目录。**

现状下同步指纹覆盖全仓库，而活的 run 一直在改仓库 ⇒ `guard` 在运行期间**必然**报「同步记录已过期」，看起来像「同步没做」，实则是指纹范围与运行期写入天然冲突。⇒ 指纹应排除 `build/three-role-live/**`、db 与其边车文件，或改为「只比对被绑定的那批材料」。

**另外一条实现层的观察**：批次计划文件的落点。run-13 里 Morgan 的切分理由只能落在 `evidence/`，因为它的写面受限 ⇒ 「切分理由落 `docs/plans/batches/RG-1-EB-01.plan.md`」这条设计在「角色写面受限」的现实下**不可实现**。⇒ 新运行器要么把批次计划文件**纳入角色的写面**，要么把落点改成 evidence 目录。
## 3. 这条路线闭合了哪些缺口

| 缺口 | 本路线如何回应 |
|---|---|
| **GAP-11-2**（无人的决定入口） | `maef work-loop resume --note` 进 CLI |
| **GAP-11-3**（读/跑面开跑前固定） | spec 是被批准的、被摘要绑定的文件，读面/写面在开跑前就固定 |
| **GAP-11-5**（批准记录按 run 绑定） | 不变，且 spec 让「按轮次重新绑定」变成机械步骤 |
| **R-FIX-42**（run↔resume 之间改账本 ⇒ resume 被拒） | **本路线不直接解决**；但它把「改账本」从「宿主随手写」变成「有门禁的流程」，是解法的前置 |
| 每轮手写 harness 的成本 | 本路线的主目标 |

---

## 4. 自举写面 ＋ 独立复核的最小规则（负责人授权助手定义）

**MAEF 可以在某一轮里写下一轮的宿主侧代码。** 七条规则，全部是硬约束：

| # | 规则 | 谁来执行 |
|---|---|---|
| **R1** | **写面必须显式**：自举产物的路径必须在本轮批准的 `write_files` 内。越界由运行器的写面检查**机械拒绝**（不是靠自觉） | 运行器（写面快照比对） |
| **R2** | **不自我生效**：MAEF 在第 N 轮写出的产物，**只能从第 N+1 轮起生效**。第 N 轮的门禁仍然是上一轮已验收的运行器 | 运行器（spec 绑定摘要）＋ 轮次批准记录 |
| **R3** | **角色内分离**：同一轮内 **Leo 写 → Claire 复核 → Morgan 收口**。Claire 的 `prior_reports` 必须点名 Leo 那份报告 id（协议已强制：`checkStage` / `checkClosure`） | 协议闸门 |
| **R4** | **控制机制 ⇒ 必须人工验收**：宿主侧运行器、门禁、协议、schema 属控制机制，**永不判定为低风险**；每次都必须由**负责人**人工验收并签署。**Morgan 不得代签，助手不得代签** | 负责人 |
| **R5** | **不得扩权**：自举产物**只能收紧**（写面、命令、预算、墙钟、凭据路线、网络）。任何放宽＝范围变化＝负责人**单独一轮**书面批准 | 范围变化流程 |
| **R6** | **机械复核不可省**：产物生效前，宿主侧做四项机械核对——①材料摘要绑定；②写面核对（越界 **0**）；③门禁存在性（凭据 / 账本 / 端口 / 归属 / 指令文件 hold-restore 各一）；④秘密不落盘。任一不过 ⇒ **失败即停**，保留现场，**不自动重试** | 宿主侧（复用 §2.5 的取证清单） |
| **R7** | **边界不变**：自举写面不解除任何既有禁令——不写 `~/.maef/panel-scope.json`、不注册桌面插件、不做 Git 写入、不读第二个凭据、不把凭据放进模型消息、不代替负责人签署人工验收 | 常设约束 |

**R2 是关键**：它把「自己写的门给自己开门」在**时间上**切断——写门的那一轮，门是旧的；新门要等下一轮、且要先过 R3/R4/R6。

---

## 5. 残余风险（诚实记录，不粉饰）

- **R-FIX-43（草案，待登记进 `.sop/docs/risk.md`）**：门禁的 bug 现在**可以由被检查者自己写的门产生** ⇒ 一次越界可能长得像合法通道。R2/R4/R5/R6 是缓解，**不能消除**。人仍然是最终验收者——这是这条路线**不能省掉**的那一环。
- **复核的独立性换了来源**：Claire 的复核提供的是**角色分离**（不同角色、不同上下文、不同职责），不是「不同的人」。同源模型 + 同源提示 + 同一份上下文仍可能产生同向偏差 ⇒ **Claire 的复核不能替代 R4 的人工验收**。
- **R-FIX-42 仍在**：改账本会让 resume 被拒。产品化不解决它，只是不再让它更容易被误踩。

---

## 6. 顺序建议（负责人可推翻）

1. **run-13 正在跑**（不干预；跑完按 `docs/reviews/MAEF-run-13-harness-independent-review.md` 第 9 节取证）。
2. **B1-S1-T 的第一轮（产品化）由外部编码执行者交付 ＋ 独立复核**（走 ①）。
3. **MAEF 自举写面（②）的第一次演练放在 T 之后**，落在**低风险产物**上（例如某轮的 spec/材料包生成器），**不直接写运行器核心**。

理由：②依赖①——自举写面需要一个**已产品化、已验收**的运行器来当那一轮的门；而如果第一次自举就写运行器核心，等于「用旧门写新门」，把最危险的一次练习放在最前面。**若负责人要反过来（T 由 MAEF 自举写），需要单独书面确认。**

---

## 7. 未决点（下一轮前需要定的）

1. **包名**：`packages/maef-runner` 是否合适（备选：并入 `packages/maef-cli`、或 `packages/maef-lab-runner`）。
2. **spec 是否进 `schemas/`**：进 ⇒ 验证器的 schema 计数 13 → 14，需同步更新 `scripts/validate-kit.py` 与门禁清单；不进 ⇒ spec 无结构契约，靠人工核对（不建议）。
3. **`scripts/three-role-run-02/lib/*.mjs` 的归属**：提升进包后旧脚本仍保留一份，还是保留为「被提升的原语」并在文档里标注来源。
4. **B1-S1-V（T1）与 B1-S1-T 的先后**：已定的顺序是 V→T→U；若采纳第 6 节的建议（先 T），需要负责人一句确认。

---

## 8. 本轮实测边界

真实带工具运行 **0** 轮（本轮只写设计与批准记录）；产品/插件/测试/schema 代码改动 **0**；新增宿主侧代码 **0**；批准记录 **+1**（`docs/approvals/2026-11-19-owner-harness-productization-approval.json`，转录非自签）；风险例外 **0**；Git 写入 0；发布/部署/生产访问 0；插件注册 0；人工验收签署 0。`.sop/tasks.json` 与 `.sop/docs/constitution.md` **本轮未改**（**`R-FIX-42`**：run-13 活着期间不得改），因此 `B1-S1-T` 卡片的范围变化落档**推迟到 run-13 收口之后**。

## 9. 负责人已定（2026-11-19 晚）：第七节的四个未决点全部结清

**依据**：负责人书面答复（逐字）「好的，我知道了，按你的建议来」——答复对象是助手用大白话列出的 6 件待定夺事项（每件附建议）。转录：`docs/approvals/2026-11-19-owner-decisions-round-order.json`（**非自签**）。

| 第七节的未决点 | 负责人采纳的建议 |
|---|---|
| 1. 包名 | **`packages/maef-runner`**（不并入 CLI，也不叫 `maef-lab-runner`） |
| 2. spec 是否进 `schemas/` | **进**（`schemas/round-spec.schema.json`），验证器 schema 计数 **13 → 14** |
| 3. `scripts/three-role-run-02/lib/*.mjs` 的归属 | **复制**进 `packages/maef-runner/src/lib/`，**原件原地留档、一字不动**；新包**不得 import** 旧脚本 |
| 4. V 与 T 的先后 | **先 T 后 V**（V→T→U 的原顺序被替换）；自举写面的第一次演练放在 T 之后、落在低风险产物上 |

另外两项同批决定：**D5** 面板图例里的「编排者」**改成「摩根」**（由编码执行者在下一轮实施，纳入该轮 `write_files`）；**D4** **不扩**命令白名单与只读清单，B/C/D 的产物字节级审计**单独开一轮**。**D6**（负责人在真实 Desktop 的目视确认）**仍未完成**，助手不得代做。

实现准备材料（run spec 契约草案 ＋ 门禁语义等价性测试表 E1–E8 ＋ 四项必修项的实现条目 ＋ 任务书骨架 ＋ 验收判据）见 `docs/plans/2026-11-19-owner-decisions-and-runner-build.md`。
