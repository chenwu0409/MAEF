# 负责人决策建议、需求池评审意见与 run-11 计划

日期：2026-11-19。状态：**建议与计划，未签发实施**。

本文只写建议、依据、待确认项和下一轮的任务书要点。它不写产品代码、不写插件代码、不写测试代码、不注册桌面插件、不代签人工验收、不做任何 Git 写操作。

文中事实的来源：run-06…run-10 的真实运行证据、`.sop/tasks.json`（唯一账本）、`.sop/docs/risk.md`（含 `R-FIX-32`）、`docs/tasks/MAEF-role-shell-permission.md`、权威 schema，以及本轮宿主侧只读核对（只读，未写任何文件）。

---

## 一、三件决策事项的建议方案

### 决策一：`R-FIX-32` 的口径 —— `decision=pause` 的工单能不能没有目标角色

**已核实的事实（不是推测）**

1. 权威 schema `schemas/work-loop-intent.schema.json`：`required` 只有 `schema_version`/`run_id`/`task_ref`/`decision`；`decision` 的枚举是 `dispatch` / `pause` / `summarize`；`target_role` 的枚举只有 `builder` / `guardian`。**schema 本身就没有说「任何 decision 都必须有 target_role」**。
2. 编排者契约（`packages/maef-orchestrator`）对 `decision=pause` 只要求 reason / unknown_effects / next_steps / evidence，**不要求 target_role**。
3. 解析器 `packages/maef-gui/src/progress-view.ts:534` 只对 `decision=summarize` 放行无角色，其余一律判 `the intent N of the progress snapshot names no target role`。
4. 宿主侧实测（run-10 后）：把一条 `decision=pause` 且无 `target_role` 的 intent 加进真实快照 ⇒ `ok=false` ⇒ **面板会再次读不了自己写的快照**。
5. Leo（第 12 条 finding）与 Claire（第 10 条）**各自独立**提出同一条，都标为非阻断，都**没有自行放宽**。

**建议口径（推荐）**

> **目标角色只在 `decision=dispatch` 时必需。`decision=pause` 与 `decision=summarize` 都允许没有目标角色**（缺键、`null`、空串三者等价）。

理由：口径应当来自权威 schema，而不是来自读取端的方便。schema 说 `target_role` 只在派工给 builder/guardian 时有意义；`pause` 是「暂停并说明」，`summarize` 是「收口」，两者本来就不派给谁。

**落地位置（两处，都在既有可写范围内）**

- 解析器 `packages/maef-gui/src/progress-view.ts`：把第 534 行的「`decision !== "summarize"` 才要求角色」改成「`decision === "dispatch"` 才要求角色」。`packages/maef-gui/src/render-progress.ts` 是禁区，本口径**不碰它**。
- 写盘端 `packages/maef-cli/src/work-loop-commands.ts`：对本来就没有角色的 intent 统一写 `target_role: null`（与 run-10 已修的 summarize 同一手法），**不写空串、不造角色**。

**不放宽的部分（必须逐条保住）**

- `decision=dispatch` 且缺 `target_role` ⇒ 仍然 `ok=false`，错误原文保持 `the intent N of the progress snapshot names no target role`；
- `target_role` 不是文本（数字、对象、数组）⇒ 仍然被拒；
- 其余严格性（缺 decision、缺 next_steps、缺 unknown_effects 等）一律不变。

**为什么不选备选方案**

- 备选 A「只改写盘端，不动解析器」：**不可行**。`optionalTargetRole`（`progress-view.ts:639`）把 `null` 与空串都归一成「无角色」，解析器随后按 decision 判定 ⇒ 写盘端写 `null` 仍会被拒。
- 备选 B「改 schema，把 `target_role` 加进 required」：**拒绝**。`schemas/**` 在禁区；而且它与编排者契约直接冲突（pause 工单本来就没有角色），会逼着写盘端造角色 —— 正是缺陷一刚修掉的毛病。
- 备选 C「解析器对所有 decision 都放行」：**拒绝**。那会让 dispatch 工单不再指名派给谁，正是我们上一轮花力气保住的那条不变量。

**需要负责人确认的一句**：是否采纳「目标角色只在 `decision=dispatch` 时必需」这一口径。若同意，本口径在下一轮（run-11）的任务书里作为唯一修复口径写死，角色不得自行选择别的宽度。

---

### 决策二：`B1-S1-R`（安全放开命令面）的范围变化是否批准

**建议：批准，但把「批准范围」与「批准机制」分开，并附三个条件。**

**批准的内容**：把 `packages/maef-adapter-opencode/src/role-permissions.ts` 与 `packages/maef-adapter-opencode/tests/role-permissions.test.ts` 从 `packages/maef-adapter-opencode/**` 禁写清单里**单独取出**放进可写清单；**其余 adapter 文件仍不可写**；写边界、面板读边界、命令清单、依赖例外都不变。

**不批准的内容**：安全机制的具体形态仍由任务书第四节的**真实证据**决定 —— 先在隔离实例上实测运行时语义（allow 规则是否跨 `&&`、后置 deny 能否否决先前的 allow、模式是否匹配到「命令 + 参数」），负例必须真跑（`echo hi && del x`、`echo hi; del x`、`echo hi > file`、`cat ../../secret`、`git reset --hard`、`rm -rf .`、`node -e "…"`、`curl http://…` 全部必须被拒）；**实测封不住就退回整串命令清单**，带着已知洞发布是不可接受的。

**三个条件**

1. **不与 run-11 合并**。run-11 改的是面板读端与外观；`B1-S1-R` 改的是权限面。混在一轮会让「改动文件集合」与「授权面变化」互相掩盖，独立复核的噪音会变大。两轮串行，各自有清楚的 mtime 基线。
2. **头像素材不由角色转换**。缩略图与 base64 素材由宿主在准备阶段生成并作为**只读物料**提供；这样本轮不需要为了做头像而提前放开 shell，`B1-S1-R` 的批准就不成为面板轮的前置。
3. **批准是这一轮的**。范围变化、风险例外（`R-FIX-01`、`R-FIX-08`、依赖例外 `R-FIX-04`）每一轮重新绑定到那一轮自己的 `package_digest` 与范围事实，不写进常设授权。

**若暂不批准**：面板轮（run-11）与 `B1-S1-R` 互不阻塞，可各自前进；`B1-S1-R` 保持 `blocked`（不是 `in_progress`），不假装在推进。

---

### 决策三：真实 Desktop 目视确认怎么做

**前置条件（本轮已核实）**

- `~/.maef/panel-scope.json` 存在，授权项目 `prj_cc560b7ba583485f99d895e7a710a9f7`（**由负责人书写，助手不代写**）。
- `.maef/work/progress.json` 存在（run-10 真实快照，218688 字节，sha `e0849f73…`）。
- 端口在位：web 面板 52700（pid 18288）、开发 Core 51129（pid 44072）、用户日常 OpenCode 28894（pid 9740）；run-10 的 52060/52160 已释放。

**检查清单（人工执行，助手不代签）**

| # | 检查项 | 期望 | 关联 |
|---|---|---|---|
| 1 | 在 MAEF 项目的会话里打开面板，点 Refresh | 面板出现且不是「没有可用的进度」 | `R-FIX-29` |
| 2 | 八个分区 | 都有内容（运行头部/图例/时间轴/派发表/工单/回执/暂停/三张角色卡） | B1-S1-Q |
| 3 | 头部运行号 | `run_905a081f143b4f90a47b62ef88dab00d` | — |
| 4 | 时间轴 | 32 条（run-10 真实快照中非 `dispatch.waiting` 的事件数），且没有任何一条的 label 是机器 kind 字面量 | 缺陷二 |
| 5 | 2 秒自动刷新 | 刷新时间戳自己在走 | B1-S1-P |
| 6 | 把面板拉矮 | 底部不被裁、容器内能滚到底 | `R-FIX-30` |
| 7 | 三张角色卡 | 显示 Morgan / Leo / Claire 与各自头像，副行仍是系统标识 | run-11 之后 |
| 8 | 暂停区 | 显示「没有暂停」（run-10 的 pauses 为 0） | — |

**失败即停**：任一项不符 ⇒ 不重跑、不改口径、把现象写回 `R-FIX-29` / `R-FIX-30`，由负责人决定是否另开一轮。**注意**：run-11 之前，面板第一次有可能读出真实快照（缺陷一已修）—— 若读不出，先核对 `decision=pause` 那条（`R-FIX-32`），不要在 UI 层找原因。

---

## 二、对《需求池与后续迭代：负责人评审稿》的评审意见

### 2.1 同意的部分

- 「当前收尾 → 第一批（交付清楚）→ 第二批（中断可续）→ 第三批（效率体验）→ 按需扩展 → 最后」的分批方向正确；
- 「下一张优先 F-02」的方向正确；
- 「不签发实施、不改正式任务状态」的处理正确；
- 「优先级不等于同时启动」「不根据历史 Build 会话 50 分钟直接估算工期」正确。

### 2.2 需要修正的五处（附依据）

**修正一：「当前收尾」批次漏了 `R-FIX-32`（面板读端），它比 F-09 的目视确认更靠前。**
依据：run-10 之后面板仍会读不了自己写的快照（宿主侧实测 `ok=false`）。目视确认若在读端修好之前做，看到的就是「没有可用的进度」，验收无法区分是读端坏了还是显示坏了。**建议把「修复读端口径」并入当前收尾的第一项**，并与面板外观改动同一轮做（同一批文件）。

**修正二：F-02 的最小形态，建议先做「把某一轮真实快照冻结成仓库 fixture」。**
依据：run-10 里 Leo 与 Claire **各被拒 1 次**读 `.maef/work/progress.json`（实时快照是活文件），两人**各自**按 run-09 的形状**重建**了 fixture —— 这正是 F-02「成果可核验」缺失的具体表现。冻结一份真实快照（脱敏后）放进仓库，两个角色就能对**同一份真实字节**复核，而不是各自重建。**这比先做通用成果平台便宜得多，且直接服务下一轮。**

**修正三：任务书里的绝对计数应改成不变量。**
依据：run-09 是 1225 事件 / 1193 waiting，run-10 真实快照是 **787 事件 / 755 waiting**，`.maef/work/progress.json` 每轮覆盖。**绝对数字只属于 fixture 自身**，不应作为「真实快照长这样」的任务书断言。任务书应写不变量：summarize 工单没有 `target_role`、waiting 事件占绝大多数、三角色各一张卡、dispatch 工单必须指名派工对象。

**修正四：F-13 提前采纳它的零成本部分。**
依据：run-10 的客观数据已经存在 —— 真实耗时约 **8 分 20 秒**（04:39:25 → 04:47:45）、工具调用 **94 次**、其中 **8 次错误**（6 次权限拒绝 + 1 次入参 JSON + 1 次 Leo 的空改写）、预算 **5/20** 派发。把这四个数写进每一轮的证据里，就是 F-13 的最小可用版本，**不需要建平台**。建议把它作为固定的一行写回 `docs/handoffs/MAEF-first-coding-run-handoff.md`。

**修正五：F-12 在本项目的最小形态是「插件产物替换与回退说明」，不是升级平台。**
依据：本项目的产品就是自己，插件产物 `plugins/maef-desktop-panel/dist/gui-experimental.cjs` 由 `npm --prefix plugins/maef-desktop-panel run build` 产出，由负责人在 Desktop 里注册/加载。真正需要的是一页说明：构建 → 替换 → 重启 Desktop → 出问题怎么退回上一份产物 + 怎么回滚注册。**先写说明，再谈平台。**

### 2.3 我建议的串行顺序（不排日历日期）

| 步骤 | 内容 | 出口条件 |
|---|---|---|
| 1 | **run-11（面板一轮）**：`R-FIX-32` 读端口径 + 头像与角色显示名 + 冻结真实快照 fixture | 命令全部退出码 0；宿主复核改动文件全在可写清单；fixture 与真实快照口径一致 |
| 2 | **负责人目视确认**（决策三的 8 项） | 闭环 `R-FIX-29`、`R-FIX-30`；头像与名字在真 Desktop 里被看见 |
| 3 | **F-02 最小成果交接**（以 run-11 的 fixture 与交付模板为准） | 下一轮的成果可被 Guardian 直接核对，不再各自重建 |
| 4 | **`B1-S1-R`**（权限面，串行，不与面板轮混） | 负例真跑被拒、正例真跑通过 |
| 5 | F-06 最小检查点 / F-03 预算待决展示 / F-10 资料引用 | 各自独立成轮 |

F-01（粒度与汇报）当前已由每轮任务书的合同形式承载，**暂不另开卡**；F-13 只做记录；F-07/F-11/F-16/F-17 保持需求池状态，不进本批。

---

---

## 三、run-11 固定下来的范围、口径与验收（开跑前写死，Morgan 未改动）

### 3.1 目标（一句话）

在**同一轮**里让桌面面板做到三件事：① 读得出自己写的快照（`R-FIX-32` 口径落地）；② 三张角色卡带头像并显示 Morgan / Leo / Claire；③ 把一份真实快照脱敏后冻结成仓库 fixture，让下一轮的复核者面对同一份真实字节。

### 3.2 范围与口径（任务书写死的部分）

**头像素材**：来源固定为 `assets/team-avatars/cartoon-v1/` 的 `morgan.png` / `leo.png` / `claire.png`（各约 1.9 MB，1254×1254 RGB，另有 `generation-prompts.json`）。本轮把这一目录整棵加进**只读清单**；**未**生成 96×96 缩略图（本轮授权里没有任何新建文件的位置，宿主未在仓库内生成派生素材）。

**窗口侧不得读文件系统**（`plugins/maef-desktop-panel/tests/boundary.test.ts` 强制：窗口源文件里不得出现 `node:fs`/`node:path`/`core-access`/`node-fs`）⇒ 头像只能以 **data URL** 形式进包，不能是运行时读盘，也不能是外链 URL。

**头像落地方案的方向**（口径，不指定实现方法）：以 Vite 资产导入 + `?inline` 把三张 PNG 内联为 data URL，产物仍是**单个** `dist/gui-experimental.cjs`，窗口侧不碰文件系统。若该路径在真实构建里不可行，退回 base64 内联。**本轮授权的可写清单里没有任何新建文件**，因此实现方式若需要新建模块或类型声明文件，属于「新增可写文件」，须负责人另行决定（见第四节 Morgan 的提问）。

**显示名口径**（负责人已审阅同意的方向）：
- 角色卡主标题：`Morgan` / `Leo` / `Claire`；
- 副行小字保留系统标识（快照里的真实 role 值）；
- **表格式分区（派发表 / 工单 / 回执）继续显示系统标识** `orchestrator`/`builder`/`guardian` —— 那些是快照里的机器事实，不做人名映射；
- 头像圆形显示，配 `alt` 文本。

**`R-FIX-32` 口径**（负责人已同意）：目标角色只在 `decision=dispatch` 时必需；`pause` 与 `summarize` 允许没有目标角色（缺键/null/空串等价）；`dispatch` 缺角色仍必须被拒且错误原文不变；非文本的 `target_role` 仍被拒。

**fixture 口径**
- 来源：run-10 真实快照 `.maef/work/progress.json`（218688 字节，787 事件 / 755 waiting）；
- 位置：`plugins/maef-desktop-panel/tests/fixtures/`（新建目录 ⇒ **需要新增可写文件**，本轮未授权）；
- 用途：只给测试读；**产品代码不得读它**。

### 3.3 本轮实际生效的固定契约（`scripts/three-role-run-11/lib/contract-11.mjs`）

- 新标识：`run-11`；新端口：实例 **52260** / Core **52360**；新尝试账本 `run-11-attempt.json`；新批准记录 `docs/approvals/2026-11-19-run-11-owner-approval.json`（绑定该轮 `package_digest = ee5cf1848932ebf789792c4998583c38eb3a93de5d6d5093d05f248a038ff5a1`）；安全码 `RUN11-*`；
- 风险例外每轮重绑：`R-FIX-01`、`R-FIX-08`，依赖例外 `R-FIX-04`（依赖审计仍红，不升级依赖、不改锁文件）；
- **可写清单 15 项**（与 run-10 相同，**不含任何新建文件**）：`packages/maef-cli/src/work-loop-commands.ts`、`packages/maef-gui/src/progress-view.ts`、`packages/maef-gui/src/index.ts`、`plugins/maef-desktop-panel/src/{contract,bridge,progress-read,panel-controller,panel-view}.ts`、`plugins/maef-desktop-panel/src/{panel,gui}.tsx`、`packages/maef-cli/tests/progress-snapshot.test.ts`、`packages/maef-gui/tests/progress-view.test.ts`、`plugins/maef-desktop-panel/tests/{progress,panel-view}.test.ts`、`tests/integration/work-loop-progress.test.ts`；
- **只读清单 18 项（天花板 33）**：run-10 的只读项照旧，**新增** `assets/team-avatars/cartoon-v1/**`（本轮唯一新增的读取面）；
- **禁区不变**：`packages/maef-orchestrator/**`、`packages/maef-adapter-opencode/**`、`schemas/**`、`packages/maef-gui/src/render-progress.ts`、`plugins/maef-desktop-panel/src/core-access.ts`、`plugins/maef-desktop-panel/src/main.ts`；
- **命令清单**：run-10 的 11 条整串命令（测试 6 条、`tsc -b`、`npm --prefix … typecheck`、`npm --prefix … build`、`git status --short`、`git diff --stat`）；
- **面板读边界不变**：只读 `<项目根>/.maef/work/progress.json` 一个文件。

### 3.4 验收（宿主侧独立复核 + 角色复核）

| 编号 | 验收项 |
|---|---|
| A1 | 解析器：`decision=pause` 无 `target_role` ⇒ `ok=true`；`decision=dispatch` 缺 `target_role` ⇒ `ok=false` 且错误原文不变；非文本 `target_role` 仍被拒；其余严格性回归全绿 |
| A2 | 写盘端：无角色的 intent 写 `target_role: null`（不是空串、不造角色）；dispatch 写角色名 |
| A3 | 三张角色卡显示 Morgan / Leo / Claire + 各自头像；副行仍有系统标识；表格式分区仍显示系统标识 |
| A4 | 窗口侧仍无 `node:fs`/`node:path`（`boundary.test.ts` 全绿）；插件构建成功，且产物字节里确有 3 个 `data:image/png;base64` |
| A5 | fixture 与真实快照口径一致（不变量成立）；产品代码不读 fixture |
| A6 | 宿主侧独立复核：改动文件**恰好**落在可写清单内（越界 0）、禁区未动、`AGENTS.md` 逐字复原、端口 52260/52360 已释放、11 条命令独立复跑退出码全 0 |
| A7 | Claire 的独立复核结论与 Leo 的交付结论**分别**给出，不得互相代替；两个角色若读不到 `.maef/work/progress.json`，**改读 fixture** 并在报告里写明用的是 fixture 而不是实时快照 |

### 3.5 风险与停止条件

- **失败即停**：任一步失败 ⇒ 保留现场、不重跑、不扩权、不改契约，记入证据；
- **不得**升级依赖、不得改锁文件（`R-FIX-04` 仍红，靠当轮批准记录承担，不靠"顺手修"）；
- **不得**注册桌面插件、不得改 `~/.maef/panel-scope.json`、不得代签人工验收；
- **不得**做布局改动（`R-FIX-30` 只核对不修）；
- `R-FIX-01`（权限由运行时执行、非 OS 隔离）照旧登记。

### 3.6 本轮不做

- 不改 web 端面板（`packages/maef-gui/src/render-progress.ts` 在禁区）；
- 不照搬 web 端三样（占盘、轮次下拉框、会话实时活动流）；
- 不做 `B1-S1-R` 的任何部分；
- 不做 `maef init`；
- 不做 Git 写操作、提交、发布、部署。

---

## 四、run-11 的实际执行（2026-11-19）与 Morgan 自己的计划

### 4.1 本轮的工作方式（负责人 2026-11-19 的书面指示）

> 「下一项任务由 Morgan 真正负责理解和组织，不再由当前普通 Build 会话先拆好，再让 Morgan 转发执行。」

于是本轮的分工是：需求、已知事实与已批准边界由助手交给 Morgan；**Morgan 理解需求、提出必要澄清、形成自己的计划**，交负责人确认；获批后宿主程序执行；Morgan 依 Leo 的交付与 Claire 的真实结论决定继续 / 返工 / 暂停 / 汇总。助手只做启动支持、材料核对与故障排查，不充当第二个 Orchestrator。

### 4.2 交给 Morgan 的材料（已备齐）

| 材料 | 位置 | 说明 |
|---|---|---|
| 需求交接件 | `build/three-role-live/run-11/tasks/task-input.md`（7484 字符） | 负责人原始需求（逐字）、协议事实、已知事实（带来源）、已批准边界、相关历史与当前状态、负责人要 Morgan 交什么。**不含工作拆分、派发顺序、实现方法。** |
| 固定契约 | `scripts/three-role-run-11/lib/contract-11.mjs` | 写 15 / 只读 18 / 天花板 33 / 命令 11 / 网络 0 / 端口 52260,52360 / 安全码 `RUN11-*` |
| 运行配置 | `build/three-role-live/run-11/config/work-loop.config.json`、`instance-config/opencode.json` | 与契约逐项一致（门禁核对） |
| 宿主侧执行计划 | `build/three-role-live/run-11/plan/run-11-execution-plan.md` | 只写宿主做什么，不写这项工作的拆法 |
| 批准记录 | `docs/approvals/2026-11-19-run-11-owner-approval.json` | 绑定该轮 `package_digest`、范围事实、模型、预算、端口与风险例外；如实转录负责人书面答复，未自签 |
| 门禁 | `node scripts/three-role-run-11/run-11.mjs --mode plan` | `ok=true`、`problems=[]`、`package_digest=ee5cf184…` |

### 4.3 运行经过（事实，取自证据与运行库）

- 证据：`build/three-role-live/run-11/evidence/run-11-execution-2026-11-19T06-05-54-840Z.json`；24 步中 23 步 ok，唯一失败步是 `run_work_loop`（退出码 1）——**这不是崩溃，而是运行按协议停在 `paused`**。
- `run_id = run_89ccfb7e4ed64032a495460ee8ade72e`，`state = paused`，`blocked_reason = orchestrator_pause`，`task_ref = B1-S1-S`，预算 20 用了 1。
- 团队会话：编排者 `ses_maef_93a4770e5ec976e918363d32`、构建者 `ses_maef_7cb14231ba0722de9f144671`、监督者 `ses_maef_f744a560858a4a01f3eb03f6`；Core 身份 `store_012ce4cd3116436d9330ac4341c0fe8f / epoch_mwn5ado0_tok`。
- 派发：只有 1 条（seq 1，source=contract，target=orchestrator，completed）；**报告 0 份**。也就是说：**Morgan 提出计划这一步真实发生了，Leo 与 Claire 还没有开工**。
- 收尾：实例 52260 / Core 52360 已释放；用户的日常 OpenCode 服务 28894 前后都是 pid 9740；`AGENTS.md` 逐字复原（digest `51080ea9198b`）。
- **本轮的尝试账本已消费 ⇒ 不得重跑。**续跑只能对同一 `run_id` 走 `resume(action="continue")`。

### 4.4 Morgan 提出的计划（原文）

Morgan 的计划是它的第一条 intent（`decision = pause`，无 `target_role`），原文已逐字落盘：
`build/three-role-live/run-11/evidence/morgan-plan-run-11.md`（由运行库 `work_loop_intents` / `work_loop_pauses` 直接导出，未改写）。

计划的骨架（摘自原文，措辞未动）：

- **目标与拆分理由**：目标是三张角色卡带头像并把显示名改成 Morgan/Leo/Claire，同时按已同意的口径修好 `R-FIX-32`；「这两件事互不依赖（一个在 `packages/maef-gui` 的解析器，一个在桌面面板的视图层），但同属本卡 B1-S1-S、都要过宿主门禁和 Claire 独立复核，所以合并成一次给 Leo 的派工，再单独派 Claire 复核，最后由我依据两份真实报告判断继续、返工或收口。」并写明「我不指定实现方法，只给目标、范围、验收口径和依赖」。
- **已核实的事实**：列了 9 条，其中包含它自己读过的源码位置（`panel-view.ts:283-290` 的 `PANEL_ROLE_NAMES`、`panel.tsx:562-581` 的 `SessionCard`、`progress-view.ts:534` 的判定、`optionalTargetRole(639-643)` 的归一化），也包含它读不到的文件（`plugins/maef-desktop-panel/vite.config.ts` 与本文档，因为两者不在本轮只读清单里）。
- **工作拆分**：第一次派工给 Leo，内容为 W1 解析器口径 + W2 头像与改名，并给 Leo 划定范围与禁区；第二次派工给 Claire，只读不改实现，要求独立验证 boundary 仍绿、`dispatch` 缺角色仍按原错误原文拒绝、非文本 `target_role` 仍被拒、四个测试文件与 `tsc`/`typecheck`/`build` 全部真实通过；然后由它自己依据两份真实报告决定返工或收口。
- **资源**：预计 4 次派发以内（Leo 1 + Claire 1 + 可能返工 1 + 收口 1），上限 20；「不需要新增文件、命令、网络、预算或风险例外，除上面两条澄清外不向负责人反复请示」。
- **未知效果**：5 条，包括「头像字节如何进入窗口尚无已批准路径」、base64 内联会让源文件增加约 7.6 MB 文本、`.maef/work/progress.json` 是活文件读不到因此 fixture 只能是重建件、无法目视确认、以及「我这一条 pause 本身就是第一条不带 `target_role` 的真实 intent；在 Leo 修好解析器之前，面板读这份快照仍会失败——这是本轮预期暴露的缺陷，不是回归，也不是宿主侧的故障」。

### 4.5 Morgan 提请负责人决定的两件事（原话要点）

1. **头像交付路径**，它给了三个选项并推荐先做 A：
   - **A（零新增授权）**：Leo 在可写的 `panel-view.ts` 里以 Vite 资源导入引用只读 `assets` 里的三张 PNG，视图模型给每张角色卡带 `avatarUrl`，`panel.tsx` 用 `<img>` 渲染。风险由它自己写明：「vite 可能把 1.9MB PNG 输出成 `dist/assets` 下的独立文件而插件包未必分发这些文件，真实 Desktop 可能加载不出，本轮只能以构建产物间接证明。」
   - **B**：把 `plugins/maef-desktop-panel/vite.config.ts` 加入可读 + 可写，让图片内联为 base64（可能另需一个 `.d.ts` 声明）。
   - **C**：负责人提供 ≤256px 的小图（每张 <100KB）、批准其可写，并批准一条生成 base64 的命令。
   - 它的处置原则：「我推荐先做 A；若 A 的构建证据显示资源无法随包分发，我立刻 pause 请示 B 或 C，不自行扩权。」
2. **角色卡标题是否用纯名 Morgan/Leo/Claire**（它推荐纯名，依据是「都改成他们的名字」）；卡片第二行仍保留 `orchestrator`/`builder`/`guardian` 系统标识，表格式分区仍显示机器 `role`。

### 4.6 助手这一轮实际做的事（不含产品实现）

准备材料与门禁（任务交接件、固定契约、运行包、批准记录、`--mode plan` 绿）、真实启动与收尾、证据落盘、运行库读取、把 Morgan 的计划原样导出、以及本轮的宿主侧独立核对。**没有**替 Morgan 写计划、派发顺序或判断；**没有**改任何产品代码、插件代码、测试代码；**没有**重跑（尝试账本已消费）。

---

## 五、已核实的接口缺口（本轮不静默绕过）

| 编号 | 缺口 | 事实依据 | 本轮处理 |
|---|---|---|---|
| GAP-11-1 | 没有「计划」这个动作 | `packages/maef-orchestrator/src/contracts.ts:18-19` 与 `schemas/work-loop-intent.schema.json`：`decision` 只有 `dispatch`/`pause`/`summarize`，`target_role` 只有 `builder`/`guardian`；`pause` 要求 reason/known_state/next_steps/unknown_effects/evidence | 计划只能作为一次 `pause` 表达。语义是「停」而不是「提交计划」，属协议的表达力缺口 |
| GAP-11-2 | 没有「负责人的决定」入口 | 服务里有 `resume` 的 `continue` 动作（`packages/maef-orchestrator/src/service.ts:700-836`，会把人的 note 作为 control 信封送回编排者），但 CLI 只有 `maef work-loop start|status`（`packages/maef-cli/src/cli.ts:27-28`），**没有把人的决定送进暂停中的运行的产品命令或 Core 路由** | 负责人确认后的「继续」只能由宿主侧运行包做一次受控桥接（属宿主侧支持，不是产品代码改动）；**应单独立项**（CLI + Core 路由） |
| GAP-11-3 | 角色的读/跑面在开跑前固定 | 契约里的文件清单与命令清单在 `service.start()` 时写死；角色若需要更多，只能在计划里提出 | 正是 Morgan 提出 A/B/C 的原因；范围变化须负责人决定 |
| GAP-11-4 | 阶段闸门限制派发顺序 | `packages/maef-orchestrator/src/service.ts` 的 `checkStage`：先有 Leo 交付才可派 Claire；有交付待复核时不得再派 Leo（除非 Claire 要求返工） | 这是协议闸门，**不是宿主排的顺序**；对本轮的观察是好事 |

### 5.1 助手对头像路径的补充事实（只读核对，未改任何文件）

- `plugins/maef-desktop-panel/vite.config.ts` 只挂 `@opencode/plugin/gui/vite` 的 `gui({ entry, outFile })`；该插件（`node_modules/@opencode/plugin/dist/gui/vite.js`）把构建设成 Vite **library 模式**（`formats: ["cjs"]`、`inlineDynamicImports: true`、单文件 `dist/gui-experimental.cjs`）。
- Vite 的 `?inline` 查询会**强制**把资产转成 base64 data URL，不受 `assetsInlineLimit`（默认 4096 字节）限制（`node_modules/vite/dist/node/chunks/node.js` 的 `shouldInline`：`if (inlineRE.test(id)) return true;`）。
- 但 `plugins/maef-desktop-panel/tsconfig.json` 的 `types` 只有 `["node"]`，**没有** `vite/client`；`vite/client.d.ts` 里确实声明了 `*?inline` 与 `*.png`。所以静态导入 `*.png` / `*.png?inline` 在本插件里**会报 TS2307**，除非新增一个类型声明文件或改 `tsconfig.json` —— 而这两处**都不在本轮可写清单里**。也就是说：Morgan 的选项 A 若走静态导入，需要负责人放行一个新建文件（或 `tsconfig.json`）；走 `new URL(..., import.meta.url)` 则 TS 无需声明，但 Vite 大概率把 1.9MB 的 PNG 输出成 `dist/assets` 下的独立文件（超过默认内联上限），而插件的 `package.json` 只导出 `./dist/gui-experimental.cjs` 一个产物。
- 结论（供负责人判断，不代替 Morgan 的决定）：**在本轮现有授权内，选项 A 只有在 Leo 能绕开 TS 声明问题的写法下才成立**；把它交给 Morgan 由它按构建证据定夺是合理的，但负责人若希望本轮必定拿到产物，可提前决定放行哪个新建文件。

---

## 六、需要负责人决定的事项

1. **确认或修改 Morgan 的计划**（第四节 4.4 的原文已落盘）。计划本身与负责人的指示一致：它先提计划、先请确认再派工。
2. **Morgan 提的两件事**：(a) 头像交付路径 A / B / C（或给出别的指示）；(b) 角色卡标题是否用纯名 Morgan/Leo/Claire。
3. **是否扩写面**：若选 A 走静态导入、或选 B、或选 C，都需要**新增可写文件**（类型声明、缩略图、可选 fixture 目录）。扩写面属于范围变化 ⇒ 需负责人批准；本轮已消费的尝试账本意味着**扩面后也要另起新标识的新一轮**（或按负责人决定的方式处理）。
4. **批准本轮的宿主侧「继续」桥接**：用同一 `run_id` 调 `resume(action="continue")` 把负责人的决定送回 Morgan，再 `advance` 让它派工。这是宿主侧支持，不是产品代码改动；同时同意把 GAP-11-2（CLI/Core 缺「人的决定」入口）与 GAP-11-1（协议缺「计划」动作）登记为产品缺口任务。

---

## 七、本文没有证明的事

- run-11 **没有**产出任何产品代码改动：本轮停在 Morgan 的计划，`Leo` 与 `Claire` 一次都没有开工（0 份报告）；
- `R-FIX-32` **未修**，头像**未出现**，显示名**未改**，fixture **未落地**；
- 面板**仍未**在真实 Desktop 里目视确认（`R-FIX-29` / `R-FIX-30` 未闭合）；
- 头像能否随插件分发**未验证**（第五节 5.1 是静态核对，不是构建证据）；
- 第二节的需求池排序**仍是建议**；`B1-S1-R` 的范围变化**仍未获批准**；
- 本文的第五节与第四节的事实来自运行库与证据文件，可复算；其余为待负责人定夺项。

## 八、负责人 2026-11-19 的第四点决定：把「暂停后负责人的决定回到 MAEF 继续执行」做成 MAEF 的产品功能

### 8.1 决定原文（逐字，不改写）

> 「要的，把第4点做成MAEF的功能，如果停住了，应该由Morgan报给宿主，我或宿主（我授权下）决定后再返回MAEF框架继续执行。
> 你把这个决定记住，等Morgan小组完成正在执行的任务后再和其他任务一并派发下去。」

### 8.2 这条决定改变的是什么

第四点原本指的是「宿主侧 continue 桥接」与「把两个接口缺口登记为产品缺口任务」两件事，负责人当时答复「我没懂什么意思」。经解释后，负责人给出的正式答复把它从**宿主侧的一次性支持**升级为**MAEF 的产品功能**：

- **停住时的报告义务**：运行因 Morgan 的 `pause` 或其它原因停住时，**由 Morgan 报给宿主**（不是由某个外部进程自动读取运行库）。
- **决定权归属**：**负责人本人**，或者**负责人在授权下**指定的宿主代表。MAEF 不自行决定，也不把决定权交给任何一个角色。
- **回归路径**：决定作出后，**回到 MAEF 框架继续执行**（而不是由宿主代跑剩余工作）。
- **派发时机**：负责人明确要求「**等 Morgan 小组完成正在执行的任务后再和其他任务一并派发下去**」。因此本卡**只登记，不立即开工**，也不在 run-12 期间动手。

### 8.3 与已核实缺口的对应

| 编号 | 缺口 | 负责人这条决定覆盖的部分 |
|---|---|---|
| GAP-11-2（主） | 没有「负责人的决定」入口：服务层有 `resume` 的 `continue`（`packages/maef-orchestrator/src/service.ts:700-836`，会把人的 note 作为 control 信封送回编排者），但 CLI 只有 `maef work-loop start|status`（`packages/maef-cli/src/cli.ts:27-28`），**没有把人的决定送进暂停中的运行的产品命令或 Core 路由** | 正是本条要做的功能：**把「暂停 → Morgan 报给宿主 → 人（或经授权的宿主）决定 → 决定回到 MAEF 继续执行」做成产品命令与 Core 路由**，而不是宿主侧脚本手工桥接 |
| GAP-11-1（辅） | 协议没有「计划」动作：`decision` 只有 `dispatch`/`pause`/`summarize` | 「停住时的报告义务」需要 Morgan 能把「报告」表达成协议里的一等动作；本卡评估是否新增动作（含协议与 schema 的版本化变更） |
| GAP-11-3 | 角色的读/跑面在开跑前固定 | 本卡不解决；若「报告」需要新的读面，按范围变化处理 |
| GAP-11-4 | `checkStage` 阶段闸门 | 本卡不解决；闸门只管派发顺序，不管人的决定入口 |

### 8.4 本卡不做、只登记的事

- **run-12 不实现**任何东西：run-12 的写面 17 项里没有 CLI、orchestrator、schema 的任何一项；run-12 的产品范围是「头像 + 显示名 + R-FIX-32」。
- **不改** `packages/maef-orchestrator/**`、`packages/maef-adapter-opencode/**`、`schemas/**`（这些在 run-12 属禁区）。
- **不改**协议版本号；若最终要新增动作，须另起一轮、按版本化变更处理，并重新取得负责人的批准。
- **不代签**任何验收；MAEF 自己做的部分也要走宿主门禁与负责人复核。
- **不在**本卡里顺手修 `B1-S1-R` 的范围变化（仍未获批准）。

### 8.5 落地时要守住的边界（登记，供将来开工时遵守）

1. **决定权不可下放**：MAEF 的任何角色（包括 Morgan）都不能代替人作出「继续 / 返工 / 终止」的决定；没有人的决定，运行只能保持 `paused`。
2. **决定必须落到运行库**：决定不是一段聊天文本，要成为运行库里的持久事实（有 ID、有时间、有来源、有内容），使「决定 → 继续」可复算、可审计。
3. **决定只能作用于一个明确的运行**：命令必须绑定 `run_id`；对不存在的、已结束的或已取消的运行的决定必须被拒绝。
4. **不得借决定扩大权限面**：人的决定只解除「停住」，不自动新增可写文件、命令、网络、预算或风险例外；这些仍然是范围变化。
5. **失败即停**：把决定送回 Morgan 的过程中若出现结果未知（超时、连接断开、响应丢失），不得重复投递决定；必须先按 ID 回读运行库确认是否已生效。
6. **审计**：谁（人或被授权的宿主代表）在何时对哪个运行作出了什么决定，必须在运行库里可查。
7. **人与代理的界限要显式**：当决定由「经授权的宿主」代为作出时，必须记录授权来源；无授权来源的决定不被接受。

### 8.6 状态

本卡在 `.sop/tasks.json` 登记为 `B1-S1-T`，`status = planned`，`depends_on = ["B1-S1-S"]`。**等 Morgan 小组完成正在执行的任务（B1-S1-S / run-12）后，与其他任务一并派发。**

## 九、run-12 的执行实况与本卡的登记结果（2026-11-19）

- **run-12 是由 Morgan 真正组织的第一轮**：run-11 由 Morgan 提出计划并停在 `paused` 等负责人的决定；负责人 2026-11-19 的四条答复随交接件交给 Morgan，本轮 Morgan **不必重提计划**，直接组织派工。
- **实况**：Morgan 第一条 intent 就是 `dispatch` 给 Leo（builder），理由里写明三件事（W1 解析器口径、W2 头像与改名、W3 冻结 fixture）；Leo 交付 `rpt_8d70b09df6db4769add3a5dfad0fb5f2`（`outcome=delivered`）；Morgan 第二条 intent 仍是 `dispatch`，但目标角色改成 **Claire（guardian）**，理由原文含「Leo 已交付……按 C-002/C-003，Builder 自测不等于独立验证，因此本轮把……整包交给 Claire，由她只读复核、给出独立的结论；**我不代写她的结论，也不替她签人工验收**」。
- **Claire 没有形成合法报告**：运行按协议停下，`state=paused`、`blocked_reason=invalid_report`，暂停记录原文：「the guardian did not answer with a report: $ the body is not a JSON object」；`next_steps` 写明「a human reads the session of the role and decides whether the dispatch may be tried again」「an explicit resume is needed; the message key of the old dispatch is never sent again」。
- **因此本轮无法收口**：Morgan 没有做出「继续/返工/暂停/汇总」的最终判断（它只到「派 Claire 复核」这一步，Claire 的结论不存在）。**这不等于 Morgan 组织失败**——组织链（拆解、派工、依据已交付事实决定下一位复核者）成立且是真的；缺的是 Claire 的回复格式与人的收口决定。
- **B1-S1-T 的登记结果**：负责人第 4 点的正式答复（逐字）已写入 `docs/plans/2026-11-19-owner-decisions-and-run-11-plan.md` 第八节；本卡在 `.sop/tasks.json` 登记为 `B1-S1-T`（`status=planned`、`depends_on=[B1-S1-S]`），**只登记不实现**，等本轮任务完成后与其他任务一并派发。
- **本卡开工时要守住的边界**（7 条，见第八节 8.5）：决定权不可下放；决定必须成为运行库里的持久事实；命令必须绑定 `run_id`；决定只解除「停住」不扩权；投递结果未知时不得重复投递；决定可审计；经授权的宿主代作时必须记录授权来源。
