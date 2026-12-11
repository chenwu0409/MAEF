# 需求合同：B1-S1-X 批次（F-10 ＋ F-01 ＋ F-02 承接两项）

**这是「需求按批」的载体：一份需求合同，跨轮次复用。** 轮次任务书（`build/three-role-live/run-<n>/tasks/task-input.md`）只写**本轮增量**（写面、命令白名单、资源上限、验收执行、停止条件、各角色交付）＋**对本文的索引**。

需求组：`RG-2026-11-20-DH`（F-02 / F-01 / F-10 / F-06）。本卡：`B1-S1-X`。合同日期：2026-11-20。

**权威顺序**：本文与 `schemas/**` 冲突时以 `schemas/**` 为准；本文与轮次任务书冲突时以轮次任务书为准（它是本轮增量）。

---

## 第 1 节　这一批要交的三件事（需求按批，实现按轮次）

| # | 需求 | 内容 | 轮次 |
|---|---|---|---|
| 1 | **F-10** | 决策、任务背景与开发指南的准确交付：每类事实一个权威来源，宿主核验可读性、状态、版本并交付；Guardian 必须拿原始要求及同版成果 | 本卡各轮 |
| 2 | **F-01** | 任务粒度、检查点与汇报频率：目标/范围/完成条件/证据/汇报触发点写进任务契约；进度、阻塞、交付三类消息分开 | 本卡各轮 |
| 3 | **F-02 承接两项** | ① `R-FIX-72`(b)：0.2.0 报告的 `artifacts` 至少 1 项；② D3：按交付版本把 0.2.0 的必填集合注入 `output_contract.required_fields` | 本卡各轮 |

**为什么 1 与 2 在同一批**：它们共用 `packages/maef-orchestrator/src/{protocol,service}.ts` 与同一张「角色收到什么」的契约面。分开做就是同一批文件被两个轮次各改一次、复核者难以按需求切分、任务书要写两遍。**第 3 节把它们的耦合点写死，正是为了让「同一批」安全。**

---

## 第 2 节　需求原文与验收方向（逐字）

### 2.1 F-10 项目知识的准确交付

> **来源：** “决策在文档、背景在 Issue/PR、经验在指南，Agent 才读得到”的讨论。
>
> ADR 保存为何如此选择；任务合同保存需求/范围/验收；代码改动说明和测试保存实际结果；开发指南保存可复用做法。每类事实一个权威来源，Orchestrator 选择相关资料，宿主核验可读性、状态、版本并交付。Guardian 必须拿原始要求及同版成果，不仅是 Builder 摘要。
>
> **验收方向：** 过期、草稿、被替代决定不会无声生效；运行中变更影响明确通知。Issue/PR 以后接入时明确与本地账本的权威关系，不维护两份任务状态。已有部分规则视图与版本绑定，不等于完整知识装配已实现。

### 2.2 F-01 任务粒度、检查点与汇报频率

> **来源：** 负责人询问真实开发派发是否会很多，明确粒度和汇报应由任务约定。
>
> Builder 接一个完整小切片，自主设计、编码、自测后交付；不为每次读文件或执行命令请示。合同明确目标、范围、完成条件、证据、中途汇报触发条件及必要风险检查点。进度通知、阻塞请求、正式交付三类消息分开；进度通知不必每次调用 Orchestrator 模型。
>
> **验收方向：** 同一任务既能自主推进，也能在扩权、歧义、超时/超预算前汇报；完成条件可核对。现有宿主有任务和派发，完整的粒度/进度产品机制未验收。

---

## 第 3 节　边界与不变量（**这一节是本批的安全带**）

### 3.1 F-10：载体、装配落点与核验规则（宿主已定案，实施方式归实现者）

- **载体**＝项目内事实清单 `docs/facts.json`（**宿主备好，只读**）。每条事实：`id`／`class`／`status`／`version`／`source`／`note`；`class` ∈ {`decision`,`requirement`,`background`,`change_note`,`guide`}；`status` ∈ {`current`,`draft`,`superseded`}；`version` 不得为空；`source` 是项目内相对路径。顶层 `{"schema_version":"0.1.0","facts":[…]}`。
- **清单不存在 ⇒ 宿主拒绝开跑**（未知能力 fail-closed）；确实没有事实的项目写空清单 `facts: []`。
- **装配落点**＝`role_profile.project_rule_views`（信封 schema 的**既有封闭通道**：`kind`/`scope` 取既有枚举 `document`/`document`）⇒ **不许改 `schemas/work-loop-envelope.schema.json`**。每条事实一条视图：`id`＝事实 id；`reference`＝`docs/facts.json#<id>`；`source`＝来源路径；`sha256`＝宿主算的摘要；`content`＝**来源正文本身**；`note`＝**`class=<class>; status=<status>; version=<version>; <事实自己的 note>`**（状态与版本**显式可见**）。
- **宿主核验（fail-closed，不是静默跳过）**：清单存在且可解析；每条事实 `id` 唯一；**同一 `source` 不得被两条事实占用**；**同一 `class` 下不得有两条 `status = current`**；`source` 在项目内、是文件、可读；单条来源正文 **≤ 20000 字符**；**清单不得把 `.sop/tasks.json` 或 `.sop/docs/constitution.md` 再登记一遍**。
- **运行绑定**：核验结果落 `packages/maef-orchestrator/src/store.ts` 的**新表**（与既有 `work_loop_role_views` 同型）；运行中清单或来源变了，由既有 `viewMismatch` 绑定机制**显式挡住**。
- **可照抄的范式**：`packages/maef-orchestrator/src/project-rules.ts` 的 `readProjectRuleViews`（宿主读材料 ＋ 算摘要 ＋ 长度上限）——**只读**，照它的写法实现即可，**不要改它**。

**F-10 的三段交付**：①事实清单的权威来源表；②每类事实的可读性／状态／版本核验（不合规**拒绝**）；③装配进**每个角色**的角色视图 ＋ 运行绑定落库 ＋ 运行中变更被显式发现。

### 3.2 F-01：宿主已核实的事实（可自己复核）

- **`schemas/task-contract.schema.json` 已经存在**，字段覆盖 `objective`（目标）、`ac_ids`、`inputs`、`allowed_write_paths`／`allowed_commands`／`network`（范围）、`expected_outputs`（完成条件）、`verification_commands`（证据）、`budget`、`security`（风险面）；`schema_version` 为 `"0.1.0"`，`$id` 带版本段。**但代码里没有任何地方使用它**（`packages/**` 中搜不到引用）⇒ **它今天是一张死 schema**，F-01 的落点就是让它变成真载体。
- 该 schema **没有**「中途汇报触发条件」字段。
- 三类消息的现状：**阻塞请求＝`pause` 这个 intent**、**正式交付＝report**，两者都已有；**进度通知没有通道**。
- 既有可用的进度通路：`.maef/work/progress.json`（`packages/maef-cli/src/work-loop-commands.ts` 的 `progressSnapshotPath`；`packages/maef-gui/src/progress-view.ts` 渲染它）；对应测试 `packages/maef-cli/tests/progress-snapshot.test.ts` 与 `tests/integration/work-loop-progress.test.ts`。

### 3.3 F-01 的交付要求与边界

1. **宿主在派发时构造一份任务契约**，用既有 `schemas/task-contract.schema.json` 校验（**0.1.0 本轮不改**），并把契约**送达角色**，使角色看得见目标、范围、完成条件、证据、风险检查点。
2. **中途汇报触发条件必须落在契约里**（不许只写一句自然语言）。若要放进契约对象 ⇒ **只允许**改 `schemas/task-contract.schema.json` **这一个** schema 文件，版本 `0.1.0` → `0.2.0`（`$id` 版本段同步），并同步 `examples/task-contract.json`（validate-kit 的正例）使 `python scripts/validate-kit.py` 仍退出码 0。**其余 `schemas/**` 只读。** 若你认为不必改 schema，就把它放在契约对象之外的**另一份交付物**里，并说明它怎么被机器校验。
   - **两个坑，务必避开**：①项目自己的校验器只认一小部分 JSON Schema 关键字（`type`/`const`/`enum`/`properties`/`required`/`additionalProperties`/`items`/`minItems`/`maxItems`/`minimum`/`maximum`/`minLength`/`maxLength`/`pattern`/`format`/`$ref`/`$defs`）——**用了不认识的 keyword 会被判为错误**（`schema.ts` 的 `assertSupported`），别写 `if/then`、`dependentRequired` 之类；②`SchemaRegistry` 按**文件名**找 schema（不按版本段找），所以改版本段**不会**让读取器找不到它，但正例文件里的 `schema_version` 必须同步改。
3. **三类消息分开**：进度通知**不得**为此新增一次编排者模型调用；**不得**改 `schemas/work-loop-intent.schema.json`／`schemas/work-loop-report.schema.json`／`schemas/work-loop-envelope.schema.json`（**运行中的宿主是轮前构建的 `dist`，改这三个会自伤**）。进度通知走既有进度快照／事件通路即可。**若你认为非改这三个不可 ⇒ 那是 L3 结构性缺口，用 `pause` 写清楚，不许硬做。**
4. **自证**：写 `evidence/leo-selfcheck.mjs`（Claire 写 `evidence/claire-selfcheck.mjs`）：用**项目自己的**校验器（`packages/maef-orchestrator/dist/schema.js` 的 `SchemaRegistry`）把契约按 `schemas/task-contract.schema.json` 校验一遍并打印可读结果。**隔离实例里没有 `jsonschema` 模块，`python scripts/validate-kit.py` 本轮角色跑不了**（`R-FIX-56`）⇒ 由宿主在轮前轮后各跑一遍。

### 3.4 F-02 承接两项（宿主决策）

- **① `R-FIX-72`(b)**：**0.2.0 的报告 `artifacts` 至少 1 项**。落点＝`packages/maef-orchestrator/src/contracts.ts` 的**按版本感知**的报告检查。**不许**在报告 schema 上加无条件 `minItems`（那会让历史 0.1.0 报告失效，违反 F-02 合同「0.1.0 报告仍必须可读」与验收 A2）。固定原文：`the <role> did not answer with a report: $.artifacts at least one artifact is required`。
- **② D3**：按**交付版本**把 0.2.0 的必填集合注入 `role_profile.output_contract.required_fields`（落点 `packages/maef-orchestrator/src/protocol.ts`）：0.2.0 时 11 项（`schema_version, run_id, dispatch_id, role, outcome, summary, artifacts, ac_refs, test_evidence, limitations, open_items`）；**0.1.0 的契约不变**（那六项）。

### 3.5 跨需求的耦合点与处置（**本批的安全带**）

已核实：`packages/maef-orchestrator/src/service.ts` 的派工信封构造段里，**F-01 的自然落点 `task_input`（1757 行）与 F-10 的落点 `role_profile`（1759 行）相距两行**；监督者那份在 1965–1980 行是同一段。⇒ **两个需求必然落在同一文件、同一函数的相邻区域。**

由此定三条规则（**本批的既定边界，违反即不合格**）：

| # | 规则 | 为什么 |
|---|---|---|
| **R1** | **F-01 的任务契约不与 F-10 的事实通道混用**：契约由宿主独立构造、按 schema 校验，送达走 `task_input`；**不得**把契约作为 `requirement` 类事实塞进 `project_rule_views` | 否则 F-10 的核验规则（同 class 不得两条 current、来源唯一、清单不得再登记任务账本）会作用在 F-01 的契约事实上 ⇒ 两个需求互相污染 |
| **R2** | **每个需求的断言必须互相独立**：不共用 fixture、不共用同一个 test case。断言的是**性质本身**，不是「跑绿就算」 | 一个需求的实现若破坏另一个需求的性质，必须表现为**一条红灯**，而不是「说不清」 |
| **R3** | **F-10 的装配通道与字段约定是既定边界，F-01 不得替换它**（`role_profile.project_rule_views`、`kind`/`scope` 取既有枚举、字段约定见 3.1） | 若 F-01 替换了 F-10 的机制本身，复核者就读不出「事实有没有装进角色视图」⇒ 那才是真的无法验证 |

**R3 的例外**：F-01 若认为**必须**替换 ⇒ 那是 **L3 结构性缺口**（见 `build/three-role-live/core/task-book-core.md` 第六节），用 `pause` 写清楚缺什么、需要谁决定，**不许硬做**。

**什么不算问题**：实现需求 2 时改到了需求 1 的代码区。复核者按**需求**切分**断言**，不按 diff 切分；「落地了没有」由 artifact 清单＋digest 回答。**需求之间的冲突是需求冲突，按验证标准如实报缺陷**，不是「无法验证」的借口。

---

## 第 4 节　验收判据（**属批，不属轮**；每一轮都要对它取证）

- **A1** 真实运行中**两份** 0.2.0 报告都被宿主接收；
- **A2（F-10）** 事实清单的三段交付真实落盘：宿主侧重建 `dist` 后做**真实复现实验**（真实 `SchemaRegistry` ＋ 真实清单 `docs/facts.json` 起一次运行，核对派工信封的 `role_profile.project_rule_views`）：每条事实都在、`source` 对得上、`sha256` 对得上、`note` 里**显式写着 `status=` 与 `version=`**；不合规的清单**被拒绝**（阴性对照）；
- **A3（F-10）** 过期/草稿/被替代的事实**显式可见而不是无声生效**：清单里 `status = draft` 与 `status = superseded` 的两条在交付视图里都能看到状态；宿主侧断言这两条**没有**被当成 current 交付；
- **A4（F-01）** 宿主在派发时构造**任务契约**并用既有 `schemas/task-contract.schema.json` 校验通过；契约送达角色（角色看得见目标、范围、完成条件、证据、风险检查点、**中途汇报触发条件**）；契约内容与 `docs/facts.json`／`.sop/tasks.json` **不矛盾**；
- **A5（F-01）** 三类消息分开：阻塞请求（`pause`）与正式交付（report）走既有通道；**进度通知不新增编排者模型调用**（宿主侧查派发计数与模型调用记录）；进度在既有进度快照／事件通路上可见；
- **A6（承接①）** 0.2.0 的报告 `artifacts` 为空数组时被拒，原文逐字为 `the <role> did not answer with a report: $.artifacts at least one artifact is required`；**0.1.0 的报告仍被接受**（回归）；
- **A7（承接②）** 角色收到的 `output_contract.required_fields` 含 0.2.0 的必填集合（11 项），**0.1.0 的契约仍是那六项**（回归）；
- **A8** 写面**恰好**落在轮次任务书「写面」一节内、越界 **0**、禁区未动、`AGENTS.md` 逐字复原、端口释放；**没有**改 `schemas/work-loop-*`、没有改 `policies/**`；
- **A9** 轮次任务书「命令白名单」一节的命令**宿主侧独立复跑**，退出码全 0（含 `validate-kit.py`）；
- **A10** Claire **自己算出的 sha256** 与 Leo 报告里的 `digest` **逐字相同**；
- **A11** 交付里的 `limitations`／`open_items` 如实写明未做的事；**每个需求各自有断言**（R2）；
- **A12** 核验结果落进了 `store.ts` 的新表（宿主侧查运行导出／数据库）。

**验不了的（不许在报告里假装验了）**：**人工验收**（若 Morgan 判定需人工验收）**由负责人签**，助手与 Morgan 都不得代签 ⇒ 写进 `limitations`；**真实 Desktop 目视**未做；**新代码在真实运行中的信封效果**要等宿主重建 `dist` 之后的下一轮（验收观察轮）才能观察。

---

## 第 5 节　停止条件（**属批**）

| 层级 | 条件 | 动作 |
|---|---|---|
| 轮内 | **L1 契约可修复**（报告/intent 被拒、命令逐字不符、哈希输出不可见） | **本轮内重新派发**，上限 3 次 |
| 轮内 | **L2 实现缺陷**（测试红、行为不符验收判据） | **本轮内返工**（在写面内改），上限 3 次；改完重跑白名单命令 |
| 轮内 | 同一处返工 ≥ 3 次仍不通过，或结果未知 | 停：保留现场，如实写进 `open_items` |
| 结构 | **L3 结构性**（必须触碰禁区含 `work-loop-*` 三个 schema、宿主缺陷、协议缺口、超派发预算、超墙钟） | **pause 或收口**：写清缺什么、需要谁决定；由**宿主编排下一个轮次**或**先记录** |
| 批次 | 需要扩权／改需求／加预算 | 停并等负责人决定 |

---

## 第 6 节　本批明确不做

- 不改 `schemas/work-loop-envelope.schema.json`、`schemas/work-loop-intent.schema.json`、`schemas/work-loop-report.schema.json`；`schemas/task-contract.schema.json` 只有轮次任务书允许时才可改
- 不改 `policies/coding-team.json`、不改协议动作枚举；不改 `packages/maef-runner/**`、`packages/maef-core/**`、`packages/maef-gui/**`
- 不改面板 UI、不注册桌面插件、不改 `~/.maef/panel-scope.json`；不做 Git 写入、不发布、不部署、不访问生产；不升级依赖、不改锁文件
- 不代签人工验收、不自签批准、不签发风险例外；不改 `docs/**`（除宿主写的本合同与轮次材料）、`.sop/**`（**`docs/facts.json` 是宿主备好的，只读**）

---

## 第 7 节　索引：本合同在轮次任务书里的对应

| 合同小节 | 内容 | 轮次任务书里的落点 |
|---|---|---|
| 第 1 节 | 这一批交三件事 | 「这一轮是什么」一节（只写本轮做哪几件） |
| 第 2 节 | 需求原文 | 「本轮要交的事」一节**链接到第 2 节**（不抄原文） |
| 第 3.1 节 | F-10 的边界与定案 | 「本轮要交的事」一节链接 |
| 第 3.2–3.3 节 | F-01 的已核实事实与交付要求 | 「本轮要交的事」一节链接 |
| 第 3.4 节 | F-02 承接两项 | 「本轮要交的事」一节链接 |
| **第 3.5 节** | **跨需求耦合点与 R1/R2/R3** | 「本轮要交的事」一节**必须重复 R1/R2/R3 三条**（本轮边界，不许只靠链接） |
| 第 4 节 | 验收判据 A1–A12 | 「验收判据」一节链接 ＋ 本轮的取证方式 |
| 第 5 节 | 停止条件 | 「停止条件」一节链接 |
| 第 6 节 | 本批明确不做 | 「本轮明确不做」一节链接 ＋ 本轮追加的 |
