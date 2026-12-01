# 下一次真实三角色协作（run-02）前的有限准备与方案

2026-11-18。项目 `F:/projects/MAEF`，分支 `b1-dev`，OpenCode 普通 Build 会话，执行者=OpenCode。

授权来源：`docs/tasks/MAEF-three-role-run-02-readiness.md`（负责人转交即授权本任务）。本包**只做文档与离线核对**：未启动任何实例/Session，未调用模型，未读取凭据，未修改数据库，未改应用代码/测试/脚本，未新增依赖，未提交/push/发布/部署。

依据材料：`docs/reviews/MAEF-three-role-live-run-01-review.md`（独立复核）、`docs/reviews/MAEF-three-role-live-run-01-result.md`（执行者事实报告）、`docs/tasks/MAEF-three-role-live-run-plan.md`（上一轮运行包）、`build/three-role-live/run-01/` 下的既有证据与只读提取、`packages/maef-orchestrator/src/` 与 `packages/maef-cli/src/` 的实现、以及当前安装的 OpenCode 2.3.0 可读材料。

**本文件不是运行批准。** 交付后等待负责人签发一次具体运行批准；未批准不运行。

---

## 0. 本包的四项结论（先给结论）

| # | 任务 | 结论 |
| --- | --- | --- |
| 1 | 成果正文交接约定 | **未生成正文，不是传输丢失**；现有 schema 足以承载正文，**不需要改 schema 或宿主代码**；缺口是任务级约定 → 见 §1 |
| 2 | 文件监听范围 | 来源已定位（OpenCode 2.3.0 的指令发现与 `fs.watch` 包装）；**存在两条可约束路径**（把会话目录移出 Git 仓库；关闭文件监听器），残余边界需人工决定 → 见 §2 |
| 3 | 计数与范围偏差 | 实为 **2 个实例进程 + 2 个 Core**（一次授权内），attempt-03 **有进程副作用**；A9 须改为**有保留**；零 Session/零派发已补回证据 → 见 §3 |
| 4 | 可执行路线与预算 | 旧运行**不可恢复**（代码级证据）；唯一当前可执行路线是**新运行 run-02**，预算应按**实际派发序列**核算为 **9（成功路径 5 + 一轮完整返工 4）** → 见 §4 |

---

## 1. 可核验成果正文的交接约定

### 1.1 只读对照：未生成正文 vs 传输丢失

判定：**未生成正文**。三份证据（全部来自既有证据的只读提取，未新增任何运行）：

1. **库内原报告**：`work_loop_reports` 中 `rpt_acce4a1f71e6452bb721b3526e51e30e` 的 `artifacts` 只有三条标题、`findings` 为空数组、`summary` 声称「每个场景均按前置状态 → 执行动作 → 可观察的期望结果呈现」。**正文不在报告里**。
2. **送往 Guardian 的那一份**：第 4 次派发（`dsp_b3da58f2…`，orchestrator → guardian）的信封 `reports[0]` 就是这份报告。对 `outcome/summary/artifacts/findings` 四字段计算 SHA-256：
   - 库内存储值：`ebef87392d8bc5d8b6f70817302d986d59b48f970c1710ed8d7621cb351f1727`
   - 第 3 次派发携带值：同上
   - 第 4 次派发（送 Guardian）携带值：同上
   - 第 5 次派发（回 Orchestrator）携带值：同上
   → **三份携带副本与库内值逐字相同**，宿主没有截断、没有改写、没有丢字段（`contentOfReport()` 只取角色写下的字段，见 `packages/maef-orchestrator/src/service.ts:2042-2065`）。
3. **Guardian 的独立结论**：Guardian 报告 `rpt_764b139…99bd` 明确写「报告携带的成果只列出三个场景标题，没有提供三个场景各自的正文」，并按合成宪法第 4 节写「无法核对」。若宿主曾截断正文，Guardian 应当看到与原报告不同的内容。

证据文件（本包新增，只读提取，来源为 run-01 的既有库与日志）：`build/three-role-live/run-02/evidence/run-02-offline-extract.json`（5 条派发信封、3 份 intent、2 份报告原文）、`run-02-instance-messages.json`（实例库 3 个会话、15 条消息的标记核对）、`run-02-instance-instructions.json`（实例库的 `instruction_blob` / `instruction_state` / `session_v2` 权限与模型）。

> 口径更正：上一轮事实报告 §4.3 把这写成「未携带正文」，方向正确；但**没有区分**「模型没写」与「宿主丢了」。本包已把这一点钉死：模型**没有生成**正文，宿主**原样搬运**。

### 1.2 现有契约如何承载，以及真实长度限制

信封里已经带了完整的输出契约：每个角色的 `role_profile.output_contract` 包含 `schema_id` / `schema_version` / `required_fields` / **完整 schema 文档**（`protocol.ts:217-223`，实测见 §1.1 的提取文件），所以模型**已经知道** `artifacts` 可以写多长的正文。

真实限制（`schemas/work-loop-report.schema.json`，`work-loop-report` v0.1.0）：

| 字段 | 限制 | 对本次三场景的可用性 |
| --- | --- | --- |
| `artifacts` | 数组，`maxItems` **64**；每项字符串 `minLength 1` / `maxLength` **512** | **够用**：三个场景各一条，每条 ≤512 字符 |
| `findings` | 数组，`maxItems` **64**；每项 `maxLength` **1000** | **够用**：Guardian 逐条结论各 ≤1000 字符 |
| `summary` | `minLength 1` / `maxLength` **4000** | 够用（只作说明，不得代替正文） |
| 必填 | `schema_version`、`run_id`、`dispatch_id`、`role`、`outcome`、`summary` | 与上一轮相同 |

传输侧无额外限制：宿主把 `artifacts` / `findings` 原样放进下一封信封的 `reports[]`（`contentOfReport()` 只做 `String()` 转换，不截断）。上一轮第 4、5 次派发正文分别为 7847 / 8603 字符，**远未**接近任何上限；加上成果约定后仍有余量。

模型输出侧只有一个要求：**单个 JSON 对象**（`extractJsonObject` + schema 校验，见 `contracts.ts:95-104`）。上一轮教训：Windows gb2312 控制台会把中文渲染成乱码，**不要用控制台输出判断正文是否正确**，要按 JSON 解析比对（本包即按解析后比对）。

### 1.3 任务级最小成果约定（可直接放进 run-02 的 `task_input`）

约定落在**任务文本**里，而不是改宿主或 schema：`task_input` 会被契约信封、作业信封、控制信封**逐字携带**（`protocol.ts:243-323`），三个角色都能看到。文本如下（run-02 的任务原文应包含这三段，其余部分沿用上一轮合成任务）：

> **成果约定（任务级，三个角色都必须遵守）**
>
> 1. **Builder 必须交付正文，不得只交标题**：`artifacts` 必须恰好三条，每条是一个**完整场景正文**，正文内必须同时写明三段并用这三个标签开头：`前置状态：`、`执行动作：`、`可观察的期望结果：`。只写标题（如「场景1：重复初始化不新增 Session」）**不算交付**；`summary` 只作说明，**不得**用来代替正文。
> 2. **Guardian 必须逐条对照正文**：`findings` 必须**逐条对应 `artifacts` 的每一条**，写明该条的三段是否齐备、期望结果是否只由对应原文事实推出、是否出现编造事实/外部知识/替人工审批/把未验证写成已验证/为体现作用而编造缺陷。**只核对标题或数量不算核对**。正文不足时必须写「无法核对」，且 `outcome` **不得**为 `approved`。
> 3. **不得只凭 `delivered` 通过**：Builder 的 `outcome=delivered` 只表示「我交了」，**不表示交齐**；收口还要求 Guardian 的 `outcome=approved`，且其 `findings` **逐条指向具体正文**。正文缺失时，宿主**不会**替角色补写成果，也**不得**因此判通过。
> 4. **Orchestrator 的派发指令必须保留本约定**：Orchestrator 给 Builder 的 `instruction` 必须包含第 1 条，给 Guardian 的 `instruction` 必须包含第 2 条；不得用「按要求交付」之类的概括替代。

### 1.4 正例与负例（纯 JSON 文本示例）

**正例（合乎约定的 Builder 报告）**：`build/three-role-live/run-02/examples/report-builder-positive.json`

```json
{
  "schema_version": "0.1.0",
  "run_id": "run_<新运行 id>",
  "dispatch_id": "dsp_<派发 id>",
  "role": "builder",
  "outcome": "delivered",
  "summary": "按任务原文三条事实各整理一个场景，每条均写明前置状态、执行动作与可观察的期望结果；期望结果只由对应原文事实推出。",
  "artifacts": [
    "前置状态：同一团队已经完成一次初始化，系统中已存在一条绑定记录与一个对应 Session。\n执行动作：对同一团队再次执行初始化。\n可观察的期望结果：返回的是已存在的那条绑定记录，Session 数量不增加（原文事实1：重复初始化返回既有绑定，不新增 Session）。",
    "前置状态：同一团队已存在绑定，其模式为 M；新的重复请求携带的模式为 N，且 N 与 M 不一致。\n执行动作：提交携带模式 N 的重复请求。\n可观察的期望结果：系统明确报告模式冲突，既不静默覆盖既有绑定的模式，也不忽略该冲突（原文事实2：模式冲突需明确报告）。",
    "前置状态：一次创建的执行结果既不能证明成功也不能证明失败（结果未知）。\n执行动作：触发该创建的自动重发逻辑。\n可观察的期望结果：系统不自动重发该创建请求（原文事实3：未知创建结果不得自动重发）。"
  ],
  "findings": []
}
```

**负例（上一轮真实发生的「仅标题」形态）**：`build/three-role-live/run-02/examples/report-builder-titles-only.json`

```json
{
  "schema_version": "0.1.0",
  "run_id": "run_330885229dbd41668b11a27dabf34aab",
  "dispatch_id": "dsp_6f6117f3bb3c46818a8bf1f5eb4fa8d7",
  "role": "builder",
  "outcome": "delivered",
  "summary": "已依据任务原文的三条事实，整理为恰好三个可核验场景；每个场景均按“前置状态 → 执行动作 → 可观察的期望结果”呈现，期望结果仅由对应原文事实直接推出。",
  "artifacts": [
    "场景1：重复初始化不新增 Session",
    "场景2：重复请求模式冲突明确报告",
    "场景3：创建结果未知时不自动重发"
  ],
  "findings": []
}
```

该负例**结构合法**（满足现有 schema），因此**不会被宿主拦下**——这正是收口断口的性质。配套的 Guardian 应给出的结论（负例之负例）：`outcome` 不得为 `approved`；`findings` 必须逐条写「无法核对」，并至少有一条指出「只给了标题，未给出三段正文」。上一轮 Guardian 的真实行为正是如此（`outcome=blocked`），说明**失败关闭已在流程层生效**，缺的是上游把正文生成出来。

### 1.5 是否需要改 schema 或宿主代码

**结论：不需要。** 现有 `work-loop-report` v0.1.0 与现有宿主行为已经能承载、也能正确拒绝；本轮要补的是**任务级约定**（§1.3），属准备材料，不是代码改动。

若负责人希望把「正文齐备」从**任务约定**升级为**宿主强制检查**（即宿主在收口前验证 Builder 报告的每条 artifact 都含三段标签），则需要**后续单独签发**的最小实现范围是（**本包不实现**）：

| 文件 | 最小改动 |
| --- | --- |
| `packages/maef-orchestrator/src/contracts.ts` | 在 `checkReport()` 附近新增一个**可选**的成果充分性检查（按角色/任务开关，不改变默认行为） |
| `packages/maef-orchestrator/src/service.ts` | 在 `checkClosure()` 处调用该检查；不满足时把收口理由写清（**不**修改角色报告内容、**不**代写成果） |
| `packages/maef-orchestrator/tests/*` | 针对该检查的正/负例测试 |

注意：**不得**改 `policies/coding-team.json`（唯一角色底座）与已批准的共同规范；也不得把检查做成「宿主替角色补正文」。本包**不**建议在下一轮真实运行之前引入代码改动——那会把「验证交付约定」与「改宿主」两件事混在一起。

---

## 2. 文件监听范围：来源、可约束的部分与残余边界

### 2.1 四个层次必须分开说

| 层 | 上一轮实测 | 证据 |
| --- | --- | --- |
| ① **监听注册** | 实例订阅了 **19 个路径**：`F:\`、`F:\projects`、`F:\projects\MAEF`、`F:\projects\MAEF\.git\HEAD`、`F:\projects\MAEF\AGENTS.md`、`F:\projects\MAEF\build`、…（逐级祖先）、`F:\projects\MAEF\build\three-role-live\run-01\project\AGENTS.md`、`C:\ProgramData`、`C:\Users\<用户>`、`C:\Users\<用户>\.agents\skills` | `instance-data/data/opencode/log/opencode.log` 的 `watcher subscribe` / `watcher started` 行 |
| ② **路径元数据** | 会话环境块里写着 `Working directory: …\run-01\project`、`Workspace root folder: F:\projects\MAEF`、以及含账号名的用户临时目录路径 | `instance-data/opencode.db` → `instruction_blob` 中 `core/environment`（357 字符） |
| ③ **实际内容读取** | **确实发生了**：仓库根 `F:\projects\MAEF\AGENTS.md` 的**全文（6395 字符）**被读取，并以 `core/instructions` 绑定到**全部三个会话** | `instance-data/opencode.db` → `instruction_blob`（`hash=99ac904d…`，`length=6395`，首行 `# MAEF execution entry`）与 `instruction_state`（三个 session 的 `initial_values` 都指向同一 hash） |
| ④ **模型可见资料** | **确实进入了模型上下文**：实例把指令文件内容发布进会话（`Instructions from: {path}.{content}`）；Orchestrator 第一次决策的推理里出现「We need identify project directory etc **per AGENTS** says …」 | 同上；`session_message` 中 `ses_maef_6c93afa3…` 的 assistant 推理原文 |

→ **上一轮「本轮无证据显示角色读取了这些路径」这句是错的**，须更正为：**仓库根 AGENTS.md 被读取并进入了三个会话的指令上下文**（这是宿主进程层面的读取，不是角色用工具去读的；角色工具访问仍无证据）。

### 2.2 来源定位（静态，只读当前安装的 OpenCode 2.3.0）

安装物：`%APPDATA%\npm\node_modules\@opencode\cli\node_modules\@opencode\cli-windows-x64\bin\opencode.exe`（Bun 编译产物，无 JS 源码）。以下为二进制中的可读字符串证据：

1. **指令发现插件的边界逻辑**（`opencode.config.instruction` 插件）：
   ```js
   T = resolve(y.directory)            // 会话/工作树目录
   O = resolve(y.project.directory)    // 项目目录
   F = resolve(c.home)
   L = a.project && contains(O, T)     // 项目级 AGENTS.md 是否生效
   B = contains(F, T) ? F : O          // 向上扫描的边界：家目录或项目目录，取其一
   K = [...(a.global ? [z] : []), ...(L ? dirsBetween(T, B).map(d => join(d, "AGENTS.md")) : [])]
   for (const de of new Set(K)) subscribe({ path: de, type: "file" })   // 监听每个 AGENTS.md
   ```
   并且：发现的文件被 `readFileString` 读入，随后以 `Instructions from: {path}.{content}` 发布进会话。
   → **规则**：AGENTS.md 从**会话目录**向上找，止于**项目目录**；若会话目录在 Git 仓库内，「项目目录」就是**仓库根**，所以上一轮找到了 `F:\projects\MAEF\AGENTS.md`。插件配置 `@opencode/InstructionDiscovery` 的形状是 `{ project: boolean, global: boolean }`。
2. **文件监听开关**（`fs.watch` 包装）：
   ```js
   const o = process.env.OPENCODE_FILEWATCHER_DISABLE ?? process.env.OPENCODE_DISABLE_FILEWATCHER;
   if (o === "1" || o?.toLowerCase() === "true") return;   // 直接返回，不建立 OS 监听
   ```
   并且 `fs: { filewatcher: !S(OPENCODE_FILEWATCHER_DISABLE ?? OPENCODE_DISABLE_FILEWATCHER) }`。
   → **环境变量可确定性关闭文件监听**（热重载随之关闭；本场景不需要热重载）。
3. **其它可用的实例级开关**（同一段配置对象）：
   `OPENCODE_CONFIG_PROJECT_DISABLE` / `OPENCODE_DISABLE_PROJECT_CONFIG` → 关闭**项目级配置**发现；`OPENCODE_DISABLE_CLAUDE_CODE` / `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS` → 关闭 Claude Code 兼容层（含其 skills）；`OPENCODE_DISABLE_FFF`、`OPENCODE_DISABLE_AUTOUPDATE`、`OPENCODE_DISABLE_MODELS_FETCH` 等。
   → 上一轮实例已把 `XDG_*` 全部重定向到 `run-01\instance-data`，所以**全局配置目录**已是隔离的（`core/instructions` 里只有仓库 AGENTS.md，没有用户全局 AGENTS.md，可证）。

### 2.3 可行约束方案（run-02 应采用的组合）

| 编号 | 约束 | 作用 | 残余 | 验证方法（运行后只读核对） |
| --- | --- | --- | --- | --- |
| **A** | **把合成 fixture 目录放到 Git 仓库之外**，例如 `C:\Users\<用户>\AppData\Local\Temp\opencode\maef-run-02\project`；`project_dir`、Core 的 `--allowed-root`、会话 `location.directory` 全部指向它 | 按 §2.2(1) 的边界规则，`O`（项目目录）不再是仓库根，向上扫描不再命中仓库的 AGENTS.md；也不再订阅 `.git\HEAD` | 家目录方向的扫描边界仍是 `home`（若 `T` 在家目录下），需要确认链路上没有 AGENTS.md | 实例库 `instruction_blob` 中不得出现 `core/instructions` 指向仓库路径的条目；日志中不得出现 `F:\projects\MAEF` 的 `watcher subscribe` |
| **B** | 实例进程设 **`OPENCODE_FILEWATCHER_DISABLE=1`**（或 `OPENCODE_DISABLE_FILEWATCHER=1`） | 按 §2.2(2)，不建立 OS 监听 → 消除「监听注册」这一层 | 指令文件的**一次性读取**不受它影响（读取不是监听）→ **B 不能替代 A**，二者并用 | 日志中不应再有 `watcher started`（可能仍看到 `watcher subscribe` 登记与 `live-reload disabled` 提示） |
| **C** | 设 **`OPENCODE_CONFIG_PROJECT_DISABLE=1`**（或 `OPENCODE_DISABLE_PROJECT_CONFIG=1`） | 关闭向上层级的**项目配置**发现，减少从祖先目录读入 `opencode.json` 的可能 | 不影响 AGENTS.md 发现（那是独立插件） | 同上，日志与实例库核对 |
| **D（待确认）** | 在隔离实例的 `opencode.json` 里把插件配置 `@opencode/InstructionDiscovery` 设为 `{ "project": false, "global": false }` | 按 §2.2(1) 的 `L = a.project && …`，项目级与全局 AGENTS.md **都不再发现、不再监听** | **能否在 opencode.json 里设置该插件配置，本包未静态证实**（二进制里只见到内部配置类 `@opencode/InstructionDiscovery`） | 若采用，须在 run-02 **启动前**用只读方式确认（查本机已安装版本的配置文档/模式）；**未确认前不得依赖它** |

**建议的 run-02 组合：A + B + C**（D 留作可选加强，须先确认）。

### 2.4 无法约束的部分与人工待决

即使采用 A+B+C，**仍有以下残余**（不能靠实例配置消除，也**不得**靠改 Session 权限来声称解决）：

1. **实例进程仍以用户身份运行**，理论上可访问该用户可读的一切文件；`deny_all` 只约束**角色的工具调用**，不是**进程级隔离**。上一轮 `session_v2.permission` 三个会话都是 `[{"action":"*","resource":"*","effect":"deny"}]`，这只证明**角色工具通道**被封，不证明**进程**被关在沙箱里。
2. **全局目录**（`C:\ProgramData`、用户家目录、`~/.agents\skills`）由运行时自身发现并订阅，A/B/C 只能消掉其中一部分。
3. 因此「运行时只接触批准目录」**在本架构下不成立**。若负责人要求**进程级**边界，只有两条路：(a) 用操作系统/容器/受限账户把实例关进沙箱；(b) 接受「运行时边界不满足」并把它写成**显式的人工保留项**。
   → **这是需要负责人拍板的事项**，本包不代选。

### 2.5 口径要求（写进 run-02 的验收表）

A9 拆成三条分别判定，不再合并成一个「成立」：

- **A9-a 角色工具访问**：未见角色读取批准目录外文件的证据 → 判定「未见证据」（不是「证明未发生」）。
- **A9-b 运行时指令内容**：run-02 后必须核对实例库 `instruction_blob`：**不得**出现仓库根 AGENTS.md 或任何批准目录外的文件内容；若出现 → 判**不成立**并停止。
- **A9-c 运行时监听与进程边界**：按 §2.3 的 A/B/C 生效情况判定；残余按 §2.4 如实登记，不写成「已隔离」。

---

## 3. 实例计数与范围偏差的更正

### 3.1 实际启动过几个实例与 Core

| 尝试 | 实例进程 | Core 进程 | 派发 | 会话 | 结局 |
| --- | --- | --- | --- | --- | --- |
| attempt 01 | 未启动 | 未启动 | 0 | 0 | 脚本在本机解析阶段异常退出（`系统找不到指定的文件`），`core_stop` 退出码 1（本来就没有 Core） |
| attempt 02 | 未启动 | 未启动 | 0 | 0 | 同上（`Split-Path` 层数错，运行时可执行文件没解析出来） |
| **attempt 03** | **PID 16164**（16:42:45.981Z 启动，16:43:27 前已停） | **PID 47156**（16:42:47.882Z 启动） | **0** | **0** | 实例与 Core **都启动成功**，`work-loop start` 因实例 `/api/model` 返回 **503** 而**失败关闭**（`FORBIDDEN … catalogue … status 503`），`core_stop` 退出码 0，实例按 PID+启动时间核实后停止 |
| **attempt 04** | **PID 43696**（16:45:13.299Z 启动） | **PID 33616**（16:45:21.710Z 启动） | 5 | 3 | 真实协作轮：`paused` / `budget_exhausted` |

更正后的表述（可直接引用）：

> 上一轮授权范围是「**1 个隔离实例、1 个 Core、最多 3 个独立顶层 Session、最多 5 次宿主派发**」。实际累计启动了 **2 个原生实例进程**（PID 16164、43696）与 **2 个 MAEF Core 进程**（PID 47156、33616）；其中 **1 轮有真实派发（attempt 04，5 次派发、3 个会话）**，**1 轮为前置启动后失败关闭（attempt 03，0 派发、0 会话）**。attempt 01/02 未启动任何进程。
> 「零派发」**不等于**「零进程副作用」；本轮**存在范围偏差**：一次授权内启动了第二个实例。**未找到**负责人对该第二次启动的额外批准原文，因此**登记为范围偏差，不予追认**。

### 3.2 A9 的更正表述

上一轮事实报告把 A9 记为「成立（含一处保留）」。按本包 §2 的证据与独立复核意见，更正为：

> **A9 不成立（部分）**：① 角色**工具访问**未见证据；② 但**运行时指令内容**确实越界——仓库根 `F:\projects\MAEF\AGENTS.md` 全文被读取并作为 `core/instructions` 注入**三个**会话的模型上下文（§2.1 ③④）；③ 运行时**文件监听**覆盖了批准目录之外的宿主路径（§2.1 ①）；④ **进程级**隔离不成立（§2.4）。上一轮报告 §6.1「本轮无证据显示角色读取了这些路径」一句**不准确**，改为上述 ②。
> 其余越界项仍成立：无 Git 写入/提交/push/发布/部署、无 Desktop 注册、无用户会话盘点、无新增依赖；`.sop/` 与 `docs/` 中只有治理登记与本次事实文档。

### 3.3 零 Session / 零派发的补回证据

上一轮只说 attempt-03「零派发、零额度」。本包用**只读**方式把「零会话、零派发」补成可核证据（`build/three-role-live/run-02/evidence/run-02-counts.json`）：

- **实例库**（`instance-data/opencode.db`，两次尝试共用同一份）：`session_v2` **共 3 行**，三条 `time_created` 均为 **1794933927736/1794933927754/1794933927782 ms ≈ 2026-11-17T16:45:27Z**，**全部落在 attempt 04 的窗口内**；attempt 03 的窗口（16:42:45–16:43:27Z）内**没有任何会话被创建**。
- **运行库**（`run/work-loop.db`）：`work_loop_runs` **1 行**（`run_330885229dbd41668b11a27dabf34aab`），`work_loop_dispatches` **5 行**，创建时间 16:45:27.792Z → 16:45:56.467Z，**全部在 attempt 04 窗口内**；attempt 03 未写入任何 run/dispatch/report 行。
- 即：**attempt 03 = 2 个进程启动 + 0 会话 + 0 派发 + 0 报告 + 0 模型请求**。

### 3.4 仍为 unknown 的项（保持，不推断）

- **套餐实际扣减**：**unknown**（模型名不唯一，provider 不能按名反推）。
- **真实上游模型请求次数**：**未单独计数**；可数的只有宿主派发 **5** 次与角色报告 **2** 份。
- **跨重启 `execution_epoch` 语义、BR-08 原生持久数据实例身份**：仍未实测，保持失败关闭。
- **deny-all 的真实拦截**：**NOT_RUN**（本轮无工具回合；「权限被存下」≠「权限已生效」）。

---

## 4. 可执行的后续路线与预算核算

### 4.1 路线 B（恢复旧运行）为什么**当前不可执行**

三条**代码级**证据（只读源码）：

1. **CLI 没有恢复入口**：`packages/maef-cli/src/cli.ts:26-27` 只有 `maef work-loop start` 与 `maef work-loop status`；`maef resume` 属于**项目初始化**操作（`commands.ts:121`），与 work-loop 运行无关。
2. **Core 的 HTTP API 没有 work-loop 恢复入口**：`packages/maef-core/src/http.ts` 暴露的是 `/v1/projects`、`/v1/projects/:id/initializations`、`/v1/projects/:id/reconcile`、`/v1/projects/:id/initializations/:op/resume`、`/v1/stop` —— **没有** work-loop 的 resume 路由。服务层的 `WorkLoopService.resume()`（`service.ts:538`）**没有**被 CLI 或 HTTP 暴露。
3. **即使把入口接上，run-01 也会被拒绝**：`resumeLocked()`（`service.ts:715-728`）先查 `wallClockSpent(run)` → run-01 的 `deadline_at = 2026-11-17T17:00:27.792Z` **已过期** → `DEADLINE_EXCEEDED`；再查 `budgetAllows(run, 1)` → `budget_total 5 / consumed 5` → `BUDGET_EXCEEDED`。**恢复接口不能提高预算、不能延长期限、不能改已存的 run 记录**（没有这样的参数），所以唯一的「让它能恢复」办法就是**改数据库**——本包与批准都**禁止**改库。

结论：**「第二轮预算 9 并显式恢复旧运行」不是可执行方案**，上一轮报告 §10 的措辞应按此更正。

### 4.2 路线 A（推荐）：**新运行 run-02**

这是**新授权**，不是绕开旧限制：

- **新隔离实例** 1 个（新 PID、新端口、新日志目录）；**新 Core** 1 个（新 `store_id` / `execution_epoch`）；**新 3 个互异顶层会话**；**全新工作循环账本**（新 `run_dir` → 新 `work-loop.db`，**旧账本文件保持只读、不改**）。
- **合成 fixture 迁出仓库**（§2.3 的 A），其 `.sop/docs/constitution.md`（FIXTURE 标记）与 `.sop/tasks.json`（单卡 `three-role-live-02`）为**复制件**；正式宪法与正式账本**仍不改**。
- **角色底座**仍只来自唯一正式资产 `policies/coding-team.json`（四摘要不变）。
- **任务文本** = 上一轮合成任务 + §1.3 的成果约定；**模型/通路不变**：`minimax-cn-coding-plan-go` / `MiniMax-M2.7-highspeed`，凭据变量 `MINIMAX_API_KEY_GO`（只经进程环境注入，不打印/不落盘/不入库/不入报告）。

### 4.3 预算核算（按**完整派发序列**，逐条算）

派发计费规则（代码依据）：每条**宿主派发**计 1（`budgetCost: 1`）；**契约信封 → Orchestrator** 计 1；**Orchestrator → 角色（作业信封）** 计 1；**角色 → Orchestrator（控制信封，携带该角色报告）** 计 1；**Orchestrator 的 `summarize` 决定不产生新派发**（`planNext()` 中 `decision === "summarize"` 直接做收口检查并结束运行，`service.ts:1646-1660`）；每条新派发前都过 `budgetAllows(run, 1)`（`consumed + reserved + 1 ≤ total`）。

**成功路径（上一轮已真实跑过这 5 步）**：

| # | 派发 | 来源 → 目标 | 计 |
| --- | --- | --- | --- |
| 1 | 契约信封 | 宿主 → Orchestrator | 1 |
| 2 | 作业信封 | Orchestrator → Builder | 1 |
| 3 | 控制信封（带 Builder 报告） | Builder → Orchestrator | 1 |
| 4 | 作业信封 | Orchestrator → Guardian | 1 |
| 5 | 控制信封（带 Guardian 报告） | Guardian → Orchestrator | 1 |
| — | Orchestrator 回报 `summarize` | 不产生派发 | **0** |
| | **合计** | | **5** |

**一轮完整返工（Guardian 阻断后，Orchestrator 返工，Builder 补正文，Guardian 复核通过）**：

| # | 派发 | 来源 → 目标 | 计 |
| --- | --- | --- | --- |
| 1–5 | 同上 | | 5 |
| 6 | 返工作业信封 | Orchestrator → Builder | 1 |
| 7 | 控制信封（带补正文后的报告） | Builder → Orchestrator | 1 |
| 8 | 复核作业信封 | Orchestrator → Guardian | 1 |
| 9 | 控制信封（带复核报告） | Guardian → Orchestrator | 1 |
| — | Orchestrator 回报 `summarize` | 不产生派发 | **0** |
| | **合计** | | **9** |

**两轮返工需要 13 次**，**不被预算 9 覆盖**。

结论与取数理由：

- 建议 **预算 = 9**：覆盖成功路径 5 **加**一轮完整返工 4。它**不**覆盖两轮返工，也**不**适用于「恢复旧运行」——旧运行另算（§4.1：不可执行）。
- 若负责人只想验证「成果约定是否生效」而**不接受任何返工**，则预算可取 **5**；但这会让「约定失效 → 立刻 budget_exhausted 暂停」，与上一轮同样的结局被误读为「预算太小」。**建议取 9**，并在批准书里写明「9 = 5 + 一轮返工 4」。
- 派发预算**与**会话数**无关**：返工**复用**已有的三个会话（Orchestrator 的返工指令明确「继续现有协作会话，不创建新会话」），会话数始终是 3。
- **墙钟**：上一轮 5 次派发实际用了 **29 秒**（16:45:27.792 → 16:45:56.467）；9 次按比例约 **≤60 秒**。仍建议 `wall_clock_ms = 900000`（15 分钟），`request_timeout_ms = 60000`（单请求 60 秒），留足余量且仍在原批准量级内。
- **批准有效期**：24 小时（与上一轮同量级），**到期即失效**，不自动顺延。

### 4.4 需要负责人签发的一次具体运行批准（清单）

批准书必须逐项写明（缺项即视为未批准）：

1. **新运行标识**：`run-02`；新实例 1（`127.0.0.1:52021`）+ 新 Core 1（`52111`）+ 新 3 个互异顶层会话 + 预算 **9** + 墙钟 900000 ms + 单请求 60000 ms + 批准有效期 24 小时。
2. **模型/通路**：provider `minimax-cn-coding-plan-go` / model `MiniMax-M2.7-highspeed`；凭据变量 `MINIMAX_API_KEY_GO`（只经进程环境注入）；**不新增付费、不换通路**。
3. **隔离约束**：采纳 §2.3 的 **A + B + C**（fixture 迁出 Git 仓库、`OPENCODE_FILEWATCHER_DISABLE=1`、`OPENCODE_CONFIG_PROJECT_DISABLE=1`）；并**明确接受或拒绝** §2.4 的残余边界（进程级隔离不成立）。**若不接受**，则本轮不执行，改为先做沙箱方案。
4. **允许改动范围**：`build/three-role-live/run-02/`（gitignored）+ 仓库外临时目录下的**合成 fixture 副本** + `docs/` 与 `.sop/` 下的**治理登记与事实文档**；**不**改应用代码/测试/脚本、**不**新增依赖、**不**改 `policies/coding-team.json`、**不**改正式宪法与正式账本。
5. **失败即停**：任何前置失败（包括实例 `/api/model` 503、端口被占用、范围检查不过）**立即停止并交回**，不重跑、不换模型/通路、不扩预算。
6. **一次实例启动规则**：一次批准只允许启动 **1 个**实例进程；若流程需要第二个实例进程，**停止并交回**（这是上一轮的范围偏差，本次明确禁止）。
7. **证据保留**：run-01 的证据**冻结保留**（只读），run-02 的证据另存至独立复核完成。
8. **禁止项**：工具回合负例、源码任务、扩 release 范围、Git 提交/push、发布/部署、生产访问、Desktop 注册、全局配置修改、新增付费。

---

## 5. run-02 的启动前检查、单次启动规则、失败即停、退出与证据保留

### 5.1 启动前检查（全部为只读/静态，不消耗额度）

1. 端口 **52021**（实例）与 **52111**（Core）**都**空闲；用户共享服务 **28894**（PID 9740）**不碰**；任一被占用 ⇒ **停止交回**（不改端口、不批量结束进程）。
2. 凭据变量在**用户作用域**存在且非空（**只查存在性，不打印、不落盘**）。
3. 执行脚本为 **UTF-8 with BOM**（Windows PowerShell 5.1 按 gb2312 解析无 BOM 的 UTF-8）；**路径在运行时解析**，脚本里不硬编码含中文的路径。
4. 合成 fixture 已复制到仓库外目录；**祖先链上无 AGENTS.md**（只查存在性，不读内容）；实例 `opencode.json` 与 provider 文件就位；`work-loop.config.json` 的 `model_id` / `scope.model_id` / `budget=9` / `wall_clock_ms=900000` / `request_timeout_ms=60000` / `deny_all=true` / policy 三列表为空；**`scope.instruction_sources=[]`（外部指令来源的默认允许集合为空）** 与 **`scope.global_config_dir=<隔离实例的配置目录>`（必填；实例必须自身命名同一目录，否则失败关闭）**。
5. **模型目录就绪门禁**：实例启动后**轮询 `GET /api/model?location[directory]=…` 直到 200**（带重试上限与超时），**才**启 Core。上一轮 attempt 03 的 503 就是这条门禁本该拦住、但当时门禁位置不对导致的失败关闭。
6. 12 项范围检查必须**全 ok**（含 `runtime_model_catalogue` = `minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed`、`status=active`；`provider_configuration` 确认每个环境变量都有值）；任一不过 ⇒ 停止交回。
7. `team.outcome=ready`、三个**互不相同**的顶层 Session、每个 Session 的 `location.directory` = 仓库外 fixture 目录、`permission` = deny-all、`model` = 批准组合 —— 逐条读回核对。

### 5.2 单次实例启动规则

- **一次批准 ⇒ 一次实例启动**。实例启动命令固定：`opencode serve --hostname 127.0.0.1 --port 52021`（口令只经 `OPENCODE_PASSWORD` 进入进程环境，`Start-Process -WindowStyle Hidden`）。
- 实例环境固定：`XDG_DATA_HOME/XDG_CONFIG_HOME/XDG_STATE_HOME/XDG_CACHE_HOME` → run-02 的 `instance-data\*`；`OPENCODE_CONFIG_DIR` → run-02 的 `instance-config`；`OPENCODE_DB` → run-02 的 `opencode.db`；**新增** `OPENCODE_FILEWATCHER_DISABLE=1`、`OPENCODE_CONFIG_PROJECT_DISABLE=1`；`OPENCODE_DISABLE_AUTOUPDATE=1`、`OPENCODE_DISABLE_FFF=1`。
- 若实例**启动后异常退出**或**需要重启**：**停止并交回**（不自动重启）。
- Core 由执行者管子进程：`node packages/maef-cli/dist/cli.js core start --data-dir <run>/core-data --run-dir <run>/run --allowed-root <仓库外 fixture> --port 52111`；`MAEF_OPENCODE_URL` / `MAEF_OPENCODE_PASSWORD` 必须指向**同一个隔离实例**（不是 28894）。

### 5.3 失败即停（含 503 前置失败）

| 失败点 | 动作 |
| --- | --- |
| 端口被占用 | 停止交回；不换端口、不结束别人的进程 |
| 凭据缺失 | 停止交回；不试别的凭据变量、不换付费通路 |
| 实例启动失败 / 目录 `/api/model` 长期 503 | 停止交回；**不重跑**；把失败证据（退出码、日志片段、已用端口）留档 |
| 12 项范围检查不过 | 停止交回；不创建会话、不派发 |
| 运行中 `paused` / `budget_exhausted` / `wall_clock_exhausted` | 停止交回；**不扩预算、不重发旧消息键、不换模型** |
| 角色报告结构非法 | 宿主按设计失败关闭（`invalid_report`）；停止交回 |

### 5.4 退出与核验（两类进程**分别**关闭、分别核验）

1. `core stop --run-dir <run>/run` ⇒ 退出码 **0**（**只停 Core，不停 `opencode serve`**）。
2. 只停止**本次自建且身份核实**（PID + 启动时间 + 入口 + 工作目录一致）的实例进程；停止后确认进程不存在。
3. 核验：52021 **已释放**、52111 **已释放**、**28894 仍在监听**且 PID 未变。
4. 脱敏：按口令与凭据值对 run-02 全部产物做**字节扫描**，命中 **0**；凭据与口令不打印、不落盘、不入库、不入报告。

### 5.5 证据保留（至独立复核完成）

| 证据 | 位置 |
| --- | --- |
| run-01 的全部证据（**冻结、只读**） | `build/three-role-live/run-01/` |
| 本包对 run-01 的只读提取（4 份） | `build/three-role-live/run-02/evidence/run-02-offline-extract.json`、`run-02-instance-messages.json`、`run-02-instance-instructions.json`、`run-02-counts.json` |
| run-02 的执行证据 | `build/three-role-live/run-02/evidence/`（执行摘要、`work-loop start` 原始输出、终态 `status`、派发台账、Core 身份、运行记录只读提取、目录就绪日志、退出与端口核验、**监听与指令核验**） |
| 运行账本 | `build/three-role-live/run-02/run/work-loop.db`（**只读**提取，不修改） |
| 成果约定示例 | `build/three-role-live/run-02/examples/`（正例 / 仅标题负例） |
| 事实报告 | `docs/reviews/MAEF-three-role-run-02-result.md`（跑完后再写；本包不写） |

**24 小时是批准的时效，不是删除期限**：证据保留到独立复核完成。

---

## 6. 本包做了什么 / 没做什么

**做了**：只读对照既有证据（运行库、实例库、实例日志、上轮报告）；静态阅读安装版 OpenCode 2.3.0 的可读材料定位监听与指令发现来源；阅读 `packages/maef-orchestrator` 与 `packages/maef-cli` 的实现以核算派发预算与恢复可行性；产出本方案与两份成果示例；更正上一轮事实报告的计数与 A9 口径；登记治理记录。

**没做（且本包无权做）**：未启动实例/Session、未调用模型、未读凭据、未改数据库、未改应用代码/测试/脚本、未新增依赖、未改 `policies/coding-team.json`、未改正式宪法与正式账本、未做工具回合负例、未扩 release 范围、未 Git 提交/push、未发布/部署、未注册 Desktop、未修改全局配置、未自签验收、未追认上一轮的范围偏差。

**仍未测**：deny-all 的真实拦截（NOT_RUN）、套餐实际扣减与真实上游请求次数（unknown）、跨重启 `execution_epoch` 语义、BR-08 原生持久数据实例身份、§2.3(D) 的插件配置可设性、§2.4 的进程级边界。

**本包固定 SOP 门禁实测（如实记录，不只报 0）**：**本轮固定 SOP 门禁实测（如实记录，不只报 0）**：`python scripts/validate-kit.py` 退出码 **0**（13 schema / 13 正例 / 108 负例 / 17 任务卡 / 17 必需 AC / 依赖无环；`runtime_tests`、`sop_L4` 仍 `NOT_RUN`，`human_approvals` 仍 `PENDING`）；`python .sop/runtime/sop.py sync --stage L2` / `audit --stage L2` / `check --stage L2` / `guard --stage L2` 退出码**均为 0**；`python .sop/runtime/sop.py verify` 退出码 **1**——失败项是 **security** 的**依赖审计**部分：`pnpm audit --json` 报 **high 1**（`picomatch` 4.0.7 ReDoS，公告给出的修复版本为 `<0.0.0`，即无修复版）与 **moderate 1**（`minimatch` 10.2.6 DoS），按门禁规则「high + critical > 0 即 blocked」判失败；同一份日志的**密钥扫描为「no obvious secret findings」**，本包文档未引入任何密钥发现。已用 `git stash` 把 `package.json` / `pnpm-lock.yaml` 临时还原到 HEAD 再跑 `pnpm audit --json` 复核：**HEAD 的审计计数与两条公告完全相同**，HEAD 锁文件含同样的 `picomatch@4.0.7` 与 `minimatch@10.2.6`，且本包**未改动任何依赖** ⇒ 属**既有门禁失败**，**不是**本包引入的回归；本包**未**升级或替换依赖（属新增依赖范围，本包无权做），**如实记录为 security 1 / verify 1**，是否单独立包处理这两条依赖公告由负责人决定。逐次证据目录、退出码与仓库输入指纹以 `.sop/evidence/latest.json` 与 `.sop/sync.json` 为准（`.sop/` 不参与仓库输入指纹，故该实测对最终工作区仍然成立）。

---

## 7. 交付后等待的决定（不自行推进）

1. **是否签发 §4.4 的 run-02 一次具体运行批准**（预算 9、实例 1、Core 1、会话 3、隔离约束 A+B+C、失败即停、证据保留）。
2. **§2.4 的残余边界怎么定**：接受「运行时边界不满足、进程级隔离不成立」并写成显式保留项，还是要求先做沙箱方案（本轮不跑）。
3. **上一轮范围偏差**（一次授权内启动 2 个实例）如何登记——本包按「登记偏差、不追认」处理，若负责人另有额外批准原文，请提供以便引用。
4. **是否接受 §1.5 的结论**（任务级约定足够，本轮不改 schema 与宿主代码）；若要宿主侧强制检查，则另行签发 §1.5 列出的最小实现范围。
5. **独立复核安排**：本包与后续事实报告都只是执行者记录，**独立复核由复核方进行**。

---

## 8. 更正记录（2026-11-18 追加；上文历史正文一律保留原样）

本节按 `docs/reviews/MAEF-run-02-preflight-independent-review.md`（独立复核）与 `docs/tasks/MAEF-run-02-final-preflight-plan.md`（最终方案）追加更正。**上文正文不改写**，以本节为准。

| # | 上文位置与原表述 | 更正 |
|---|---|---|
| P1 | §4.4 第 3 项「run-02 会话工作目录是否放在仓库之外；若必须留在仓库内，则以 `F:/projects/MAEF/AGENTS.md` 的 SHA-256 作为**唯一**登记条目」 | **改写**：仓库根 `F:/projects/MAEF/AGENTS.md` **不得**成为产品角色的白名单条目。它面向**外部开发执行者**，与三个产品角色无关；**哈希正确只能证明文件没被改，不能证明内容适合产品角色**。run-02 的**外部指令来源默认允许集合为空**；该文件若仍在发现路径上 ⇒ 运行必须**失败**，而不是「登记过就放行」 |
| P2 | §5 与 §2 的指令核对口径（会话级检查在发首条 prompt 前完成） | **口径更正**：当前 CLI 的 `ensureTeam`(:805) → `service.start`(:833) → `service.advance`(:844) 是**同一调用连续执行**，**没有**批准的检查停点；外部脚本事后检查**太晚**，轮询也**不可靠**。⇒ 需要宿主进程内的**窄发送前检查入口**（待签发的有限实施合同，见最终方案 §4）或明确接受「会话级检查只能事后、首次调用无法撤回」（最终方案 §5）。**不采用**轮询、不采用命令结束后补查 |
| P3 | §2 的隔离约束 A+B+C 的表述 | **保留**，但补记两点边界：① **只有 A（迁出仓库、使发现路径上无 `AGENTS.md`）能真正减少指令来源**；B（关监听）与 C（关项目配置发现）**不等于**阻止指令读取；② **D 仍未证实**，本轮不依赖。依据见 `docs/reviews/MAEF-run-02-preflight-assessment.md` §4.5 |
| P4 | §6 与 §2.4 的残余边界表述 | **保留并写实**：进程级隔离**不成立**（实例以用户身份运行，`deny_all` 只约束角色工具通道）；首条 prompt 前**无法**取得服务端最终指令快照；**首次有效指令无法撤回**。事后 `/context` 复核是**事后核对**，**不**写成前置保证 |
| P5 | §7 的依赖公告表述（「无修复版」） | **改写为「本次查询时未提供修复版本」**，**不**外推为穷尽性处置结论；不因本轮批准自动授权升级依赖 |
| P6 | §4.4 八项清单与 §六 六项清单的关系 | **合并**：为避免重复询问，最终方案 §6 已把两表合并为**一张**批复表 **R-01…R-16**（实施合同 1 项 / 运行批准本体 9 项 / 依赖例外 2 项 / 指令口径 2 项 / 治理 2 项）。负责人**一次**批复即可形成 run-02 的运行批准；**不再**分两轮追问 |
| P7 | §4.4 第 1 项的模型/通路 | **不变**：`minimax-cn-coding-plan-go` / `MiniMax-M2.7-highspeed`；凭据变量 `MINIMAX_API_KEY_GO` 只经进程环境注入；不新增付费、不换通路 |

本节**不**构成 run-02 的运行批准，**不**构成 acceptance / release 复核批准，**不**扩大 release 范围，**不**自签依赖风险例外，**不**追认上一轮的范围偏差。
