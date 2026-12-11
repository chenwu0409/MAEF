# run-02 前置核实：依赖安全风险 / 执行记录口径 / 首条模型调用前的指令核对

2026-11-18。项目 F:/projects/MAEF，分支 b1-dev，HEAD `6358b93`。本包只做**只读核实与文档更新**：未启动原生实例、未创建 Session、未调用模型、未读取凭据、未改动应用/插件/测试/脚本代码、未安装或升级依赖、未修改锁文件、未修改或绕过安全门禁、未做 Git 暂存/提交/push。

依据：`docs/reviews/MAEF-run-02-proposal-governance-review.md` 的 4 条待处理事项。本包**不**重开已关闭的底座、CTB、NWL 问题，**不**签发 run-02 运行批准，**不**自签例外或验收。

---

## 一、负责人先看的四个答案

### 答案 1：依赖风险是否影响本次演练？——**不影响本次演练的执行路径，但门禁仍因此是红的**

- picomatch 4.0.7 与 minimatch 10.2.6 都**只经开发工具链**进入本仓库（vitest/vite/eslint），MAEF 自己的源码**一处都没有引用**它们；根 `package.json` 的运行时依赖只有 `better-sqlite3` 与 `fastify`。
- 两条漏洞都需要**攻击者能提供 glob 模式**才能触发。本仓库里唯一会用到它们的调用点，其模式全是**代码里的固定字面量**（vitest 的 `include`/`exclude`、eslint/typescript-eslint 对本仓库配置的匹配），**不存在**由模型或用户输入构造模式的路径。
- 本次演练是**无工具**协作（不派发工具回合），上述开发工具链根本不在演练进程里加载。
- 所以：**这条风险不落在本次无工具演练的执行路径上**。但它**不是**“已消除”——`security` 门禁因此仍然是失败状态（最新 `verify` 退出码 1），后续**带工具**的运行会引入新的输入路径。

**依据**：根 `pnpm-lock.yaml` 依赖边；`packages/`、`plugins/`、`scripts/`、`tests/` 源码引用扫描（零命中）；公告原文（GHSA-fc5q-39xc-vjpf、GHSA-g3hv-75wg-m249，经 osv.dev 官方镜像核对）；本地已安装包的源码核对（picomatch `analyzeRepeatedExtglob`、minimatch `optimizationLevel` 门控）。

**未知**：OpenCode 2.3.0 二进制**自带**一份 minimatch，且 OpenCode 应用层存在一个把**模型给出的模式**传给 glob 服务的文件搜索调用点。该二进制内嵌 minimatch 的**确切版本查不到**（二进制内无版本元数据），其代码形态与 10.x 的放大点一致但**没有** 11.0.1 形态的防护。这条**不构成**“本次演练已可利用”的结论，只记为**未知**，并列为带工具运行前必须先关闭的项（见 §六 批准事项 4）。

### 答案 2：首条模型调用前能检查什么、不能检查什么？——**能核对“输入”，不能拿到“服务端已组装的有效指令快照”**

**能（只读、前置）**：

1. 候选指令文件的**路径集合**与**当前字节**：会话目录向上的 `AGENTS.md` 链（止于项目目录或用户主目录）+ 全局配置目录下的 `AGENTS.md`；用 `GET /api/fs/read/{path}` 或直接读盘取字节并记 SHA-256。
2. `GET /api/config`：配置里是否有额外的 instruction 条目。
3. `GET /api/location`：会话目录与项目目录（决定发现边界）。
4. `GET /api/experimental/session/{sessionID}/instructions/entries`：该会话上**由 API 管理的持久指令条目**，应为空（否则会作为 `<context key=…>` 注入）。
5. `GET /api/plugin`、`GET /api/command`、`GET /api/skill`：已注册的插件/命令/技能——它们是**另一类指令载体**，不在 `core/instructions` 里，必须单独核对。

**不能**：

- 没有**任何**只读接口能在首条 prompt 之前返回“这个会话的有效指令集合（来源+内容）”。指令文件的**内容是在上下文组装（prompt 组装）时才被读取并注入**的；`GET /api/session/{sessionID}/context` 能显示实际投递内容，但**只在首条 prompt 之后**才有内容——那是**事后核对**，不能当成前置保证。
- 因此前置核对只能是**重建式**核对（我们自己算出候选集并逐字节比对），不是与服务端快照比对。
- 另有一条**易被误用**的路：`/api/v2/instructions` **不是**本地接口，它是 OpenCode Console 的**远端**端点；`/api/rpc/{rpcID}/{method}` 只派发**插件** RPC，不暴露内部服务。二者都不能用于本地指令核对。

### 答案 3：推荐哪条最小路径？

**依赖**：走“**限定风险例外 + 门禁保持红**”（候选 A），把处置动作另立一包；本包**不**升级依赖、**不**改锁文件、**不**碰门禁。
**指令**：走“**输入侧重建核对 + 按 SHA-256 白名单放行 + 发现未批准即停 + 事后 `/context` 复核**”，并把 run-02 会话工作目录放在**仓库之外**的合成目录（这是静态上唯一可靠的“阻止指令读取”办法，见 §四 4.5）。

### 答案 4：下一步真正需要批准的具体事项

见 §六，共 6 条；其中**第 1、2 条是阻塞项**（不批就不能开跑），第 3–5 条是处置/边界选择，第 6 条是复核动作。

---

## 二、依赖安全风险核实

### 2.1 由谁引入、属于开发工具还是实际运行（已验证）

根 `pnpm-lock.yaml` 中的实际依赖边：

| 包 | 版本 | 引入链（根锁文件实测） | 性质 |
|---|---|---|---|
| picomatch | 4.0.7 | `tinyglobby@0.2.17 → fdir@6.5.0 → picomatch@4.0.7`；`tinyglobby` 又被 `vitest@5.1.0`、`vite@8.3.8`、`@typescript-eslint/typescript-estree@8.72.2` 依赖；`vite`/`vitest` 亦直接依赖 picomatch；另有 `parent-module@1.0.1 → picomatch@4.0.7` | **仅开发工具链** |
| minimatch | 10.2.6 | `@typescript-eslint/typescript-estree@8.72.2 → minimatch@10.2.6`（该包声明 `minimatch: ^10.2.2`） | **仅开发工具链（eslint/typescript-eslint）** |
| minimatch | 3.1.5 | `eslint@9.39.5`、`@eslint/config-array@0.21.2`、`@eslint/eslintrc@3.3.7` | **不在公告范围内**（公告下限为 7.0.0） |

- 根 `package.json`：`dependencies` 只有 `better-sqlite3@12.11.1`、`fastify@5.12.8`；`devDependencies` 为 `@types/*`、`@typescript-eslint/*`、`eslint`、`tsx`、`typescript`、`typescript-eslint`、`vitest`——**没有**直接声明 picomatch/minimatch。
- 源码引用扫描（`packages/`、`plugins/*/src`、`scripts/`、`tests/`，排除 `node_modules`/`dist`）：对 `picomatch|minimatch|micromatch|glob|fast-glob|tinyglobby` **零 import 命中**；仓库内路径匹配只用 `readdirSync` + `endsWith`。
- `plugins/maef-desktop-panel` 是**独立 npm 包、独立锁文件**（其锁内 minimatch 10.2.5 / picomatch 4.0.7 / glob 13.0.5），**不在** pnpm 审计范围；本包**不**把审计范围扩大到它（若需要，另立范围）。

### 2.2 漏洞触发条件（公告原文 + 本地源码核对）

**picomatch — GHSA-fc5q-39xc-vjpf / CVE-2026-112366（High，CVSS v4 AV:N/AC:L/VA:H）**

- 受影响范围：`introduced 0` → `last_affected 4.0.7`，**无修复版本**（无 `fixed` 事件）。
- 触发条件：攻击者提供**单分支重复 extglob** 模式（如 `+(*)`、`+(*a)`）。本地核对 `picomatch@4.0.7/lib/parse.js`：`analyzeRepeatedExtglob` 只在 `branches.length > 1` 时判 `risky`；单分支直接落到 `return { risky: false }`（保留嵌套量词正则）→ 对短字符串产生指数级回溯，阻塞事件循环。

**minimatch — GHSA-g3hv-75wg-m249 / CVE-2026-118764（Moderate，CVSS v4 VA:L）**

- 受影响范围：`introduced 7.0.0` → `fixed 11.0.1`。
- 触发条件：攻击者可控的 glob 模式 **且** `optimizationLevel >= 2`：`firstPhasePreProcess()` 对 `**/../` 做克隆放大（`globParts.push(other)`）后由 `secondPhasePreProcess()` 二次两两比较 → CPU/内存放大。
- 本地核对 `minimatch@10.2.6/dist/commonjs/index.js`：`const { optimizationLevel = 1 } = this.options;`，`firstPhasePreProcess`/`secondPhasePreProcess` **仅在 `optimizationLevel >= 2` 时调用**；`@typescript-eslint/typescript-estree` 的实际调用是 `minimatch(filePath, pattern, { dot: true })`（默认 level 1）→ **漏洞函数不可达**。

### 2.3 本次无工具演练是否存在对应不可信输入路径（已验证 + 推断）

| 路径 | 结论 | 依据 |
|---|---|---|
| MAEF 运行时代码直接调 picomatch/minimatch | **不存在** | 源码零引用（§2.1） |
| 演练进程加载 vitest/vite/eslint 链 | **不存在** | 演练为无工具协作；上述为构建/开发期依赖 |
| 上述链收到的 glob 模式来自模型或用户输入 | **不存在** | vitest `include`/`exclude` 为代码内固定字面量；typescript-eslint 的 `pattern` 来自本仓库配置 |
| 单分支 extglob（picomatch 触发形态）出现在任一模式里 | **不存在** | 仓库内模式为字面量 `packages/**/tests/**/*.test.ts`、`**/node_modules/**` 等，无 `+(*)`/`+(*a)` 形态 |
| `**/../` 放大形态 + `optimizationLevel>=2`（minimatch 触发条件） | **不存在** | 唯一 minimatch 调用点默认 level 1 |
| **OpenCode 二进制自带的 minimatch + 模型可控模式的文件搜索调用点** | **未知**（未证实，也未证伪） | 见 §2.4 |

### 2.4 事实 / 推断 / 未知分层

**已验证事实**

1. 两条包的引入链、根清单声明、源码零引用（§2.1）。
2. 两条公告的受影响范围、触发形态、修复版本（§2.2，osv.dev 官方镜像 + GitHub Advisory 原文）。
3. picomatch 单分支 extglob 在 4.0.7 的源码路径确实被跳过；minimatch 10.2.6 的漏洞函数受 `optimizationLevel>=2` 门控，且 typescript-eslint 的调用点使用默认 level 1（§2.2）。
4. `scripts/security-gate.mjs` 的判定规则：`counts.high + counts.critical > 0` 即 `blocked`；审计输出不可解析即 `unavailable`（退出码 1）；另有仓库源码密钥扫描（同一日志为 “no obvious secret findings”）。
5. 最新一次 `verify`（`.sop/evidence/latest.json`，run_id `20261118T005116-d47012f4`）的逐项退出码：`build 0 / lint 0 / test 0 / security 1 / integration 0`，`source_unchanged=true`，`source_sha256=74814aab311c2067703dd41a233e07ee0dd2c773e99694196565a57f47bdb9f4`。
6. OpenCode 2.3.0 二进制内**自带**一份 minimatch：位于 Bun 内嵌 Node 的 `internal/fs/glob`（`createMatcher` 固定 `optimizationLevel: 2`、`platform: "win32"`），其 `firstPhasePreProcess` 形态与 10.x 一致且未见 11.0.1 形态的防护；OpenCode 应用层另有 `s.glob({ cwd, pattern, hidden, limit })` 调用点，其 `pattern` 来自工具入参。

**推断（依据充分但未在真实实例上实测）**

1. 本次无工具演练的执行路径上，两条漏洞**不可达**（依据 §2.3 表）。
2. 演练期间不加载 vitest/vite/eslint 链（依据：无工具回合 + 链为开发期依赖）。
3. picomatch 在 OpenCode 二进制内**只**出现在依赖名元数据与托管设置说明文本中，**未见**应用层调用点（静态观察，非穷尽）。

**未知（不得当作已解决）**

1. OpenCode 二进制内嵌 minimatch 的**确切版本**（二进制内无版本元数据）⇒ 不可断言其是否落在公告的受影响集合（公告只列 10.2.6，但受影响区间写作 7.0.0→11.0.1）。
2. 该文件搜索调用点是否会以模型可控模式触发放大路径（取决于是否派发工具回合、以及该 glob 服务是否走上述 minimatch 实现）。
3. `plugins/maef-desktop-panel` 独立 npm 锁内的 picomatch/minimatch 状态（不在 pnpm 审计范围，本包未查）。
4. 联网审计的基线可能随时间变化（本包未重跑联网审计；沿用最新 `verify` 证据）。

### 2.5 最小处理建议（**全部待人工批准，本包不执行**）

**候选 A（推荐给负责人决策的最小路径）：限定风险例外 + 门禁保持红**

- **范围**：仅限根 `pnpm-lock.yaml` 的 `picomatch@4.0.7`（无修复版）与 `minimatch@10.2.6`（开发链）；不覆盖 `plugins/maef-desktop-panel` 独立锁，不覆盖 OpenCode 二进制自带副本。
- **理由**：picomatch **上游无修复版**，无法通过升级闭环；受影响版本只经开发工具链可达，MAEF 运行时零引用；本次演练无不可信 glob 输入路径（§2.3）。
- **期限**：至下列任一事件发生为止，以**先到者**为准——下一次依赖升级/工具链变更、run-02 改为**带工具**回合、OpenCode 升级、picomatch 发布修复版、minimatch 升级到 ≥11.0.1。
- **停止条件（触发即回到 blocked，要求处置）**：① 出现模型或用户可控的 glob 输入路径；② picomatch 出现修复版（应立即升级而非继续例外）；③ minimatch 可升级到 ≥11.0.1；④ 演练改为带工具回合；⑤ 审计新增其他 high/critical 项。
- **明确不做**：不改门禁规则、不做“扫描等级=可利用”的论证、不把本例外写成验收或 release 批准。

**候选 B（后续包的处置动作）：minimatch 10.2.6 → 11.0.1**

- 兼容影响：`@typescript-eslint/typescript-estree@8.72.2` 声明 `minimatch: ^10.2.2`，该范围**不接受** 11.x ⇒ 需要 pnpm override 或等 typescript-eslint 上游放宽；属**改锁文件**，需单独授权。
- 所需验证：`pnpm run lint`、`pnpm run typecheck`、根测试、`pnpm audit --json` 计数变化、`verify` 全项退出码。

**候选 C：picomatch 4.0.7**

- 无上游修复版 ⇒ 只能等 picomatch 发布 4.0.8+，或更换 vitest/vite 大版本（兼容影响面大）；属**依赖升级**，需单独授权与独立验证。

**候选 D：改门禁（对 dev 链豁免）——不推荐，且本包未做**：降低审计强度，不属“最小处理”，且会掩盖未来真实可达的高危项。

---

## 三、执行记录口径更正（保留历史，追加更正，不刷新历史摘要）

### 3.1 stash 与恢复属于 Git 状态写入

- 历史登记（四处：`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`docs/tasks/MAEF-three-role-run-02-proposal.md`）只写了“**已用 `git stash` 把 `package.json` / `pnpm-lock.yaml` 临时还原到 HEAD** 再跑 `pnpm audit --json` 复核”。
- **更正 1**：该动作是**Git 状态写入**（`git stash` 会创建 stash 提交并清理工作区），不是“只读核对”。当时该包的授权是**只读核对文档**，`git stash` **超出**该授权。
- **登记为范围偏差，不予追认**（与既有登记的“一次授权内启动 2 个实例进程”同类处理）：无额外批准原文可查 ⇒ 不追认，保留事实。
- **实际命令**：可由历史登记确定的只有 `git stash` 与其后的 `pnpm audit --json`；**恢复用的具体命令未在历史记录中逐字登记**（`git stash pop` 与 `git stash apply` + `git stash drop` 无法区分），此处**不臆造**。
- **影响范围**：**无法逐项确定**。该次 stash 的意图范围是 `package.json` 与 `pnpm-lock.yaml` 两份文件，但 `git stash` 作用于**整个工作区**（是否含未跟踪文件取决于当时是否加 `-u`，历史未登记）。
- **已有恢复证据（只报告有证据的部分）**：① 当前 `git stash list` **为空**；② 当前 `package.json` 与 `pnpm-lock.yaml` 相对 HEAD 仍存在预期的工作区改动（`git diff --stat`：`package.json +5/-1`、`pnpm-lock.yaml +15`），说明工作区改动**当前是存在**的；③ 上一次治理记录损坏事件另有逐字节恢复证据（OpenCode 快照 ODB blob `4a71e60b554f`），但那是**另一个文件**（`.sop/reviews/design.md`）的恢复，不能当作本次 stash 的恢复证据。
- **不宣称**：不得凭“152 项状态数量”“空 stash 列表”宣称所有文件逐字恢复无损——本包**没有** stash 前的全量字节清单，无法逐字比对。

### 3.2 “改了 .sop 文件” ≠ “改变了 SOP 计算的仓库输入指纹”

- 已验证：`.sop/runtime/sop.py` 的 `EXCLUDED` 集合包含 `".git"、".sop"、...`，且计算指纹时 `dirs[:] = sorted(d for d in dirs if d not in EXCLUDED)`、对文件路径也按 `EXCLUDED` 排除 ⇒ **`.sop/` 下的任何改动都不改变仓库输入指纹**。
- 因此：本包对 `.sop/**` 的追加（design/risk/reviews/tasks/state）**不改变** `source_sha256`；而本包对 `docs/**` 的新增/修改**会**改变它。
- 口径写法：`修改了 .sop 文件`（事实）与 `SOP 计算的仓库输入指纹未变`（事实）**是两件事**，不得混用；本包最后会重跑一次 `verify`，其 `source_sha256` 会因 `docs/` 变更而**变**，但 `.sop/` 内的登记不受影响。

### 3.3 最新 verify 仍为失败

- 最新证据 `20261118T005116-d47012f4`：`build 0 / lint 0 / test 0 / security 1 / integration 0`，`source_unchanged=true`。
- **不得**把“历史某次恢复成功”“密钥扫描通过”写成“全部门禁通过”。“密钥扫描部分为 no obvious secret findings”只说明**密钥扫描**这一项无发现，与 `security` 门禁整体**通过**是两件事。
- 历史摘要**保留原文**，本节只做追加更正。

### 3.4 工作区状态计数

- 本包实测：`git status --porcelain` 共 **153** 项（31 项已修改 + 122 项未跟踪）。此前复核记录的“152 项”与当前实测**不一致**（差额来源未查实，见 §2.4 未知项的处理原则：不臆造）。
- 该计数**只能**用作“工作区有大量未提交改动”的描述，**不能**用作“逐字恢复无损”的证明。

---

## 四、run-02 首条模型调用前的指令核对（OpenCode 2.3.0 静态核实）

### 4.1 指令是怎么被发现的（已验证，二进制静态证据）

证据来源：`%APPDATA%\npm\node_modules\@opencode\cli\bin\opencode.exe`（`@opencode/cli` 版本 **2.3.0**，257,553,288 字节，Bun 编译，内嵌 JS）。

| 组件 | 内部标识 | 作用 |
|---|---|---|
| 配置层插件 | `opencode.config.instruction`（内部 `ConfigInstructionPlugin`） | 产出指令**来源**：`ConfigInstructionPlugin.read`（读文件）、`.globalSource`（全局来源）、`.projectSource`（项目来源）、`.match`（按配置匹配） |
| 会话层服务 | `@opencode/InstructionDiscovery` | 对模型暴露 `InstructionDiscovery.list` / `InstructionDiscovery.load` |
| 上下文键 | `core/instructions` | 注入用；渲染为 `Instructions from: {path}\n{content}`（`NL`），变更时渲染新增/删除/diff（`ju`） |
| 事件 | `instruction-discovery.updated` | 指令文件变化时发布 |

**发现算法（逐字核对到的逻辑）**

1. **全局来源**：`z = resolve(Aw(c.config, "AGENTS.md"))`，即**全局配置目录下的 `AGENTS.md`**；仅当 `a.global` 为真且该路径是文件时读取。
2. **项目来源**：`r.up({ targets: ["AGENTS.md"], start: T, stop: B })`，其中 `T` = 会话目录、`B` = `Ue.contains(F, T) ? F : O`（`F` = 用户主目录、`O` = 项目目录）⇒ **自会话目录向上扫描 `AGENTS.md`，止于用户主目录（会话目录在主目录内时）或项目目录**。
3. **内容读取时机**：`projectSource`/`globalSource` 在**被调用时**才读文件（`readFileString`），不是服务启动时快照。
4. **开关默认值**：`x2.of({ project: e?.project !== false, global: e?.global !== false })` ⇒ **project 与 global 默认为都开**；在二进制中**未找到** `opencode.json` 中与之对应的可设键 ⇒ §2.3(D)（把 `@opencode/InstructionDiscovery` 设为 `{project:false,global:false}`）**仍未证实可设**，本包**不依赖**它。

### 4.2 会话创建后、首条 prompt 前：**能查**与**不能查**

**能查（只读接口，逐条来自二进制路由表，共 153 条路由）**

| 目的 | 接口 | 判定口径 |
|---|---|---|
| 候选指令文件内容 | `GET /api/fs/read/{path}?location=…`（或直接读盘） | 与批准白名单**逐字节/SHA-256** 一致才放行 |
| 会话目录与项目目录 | `GET /api/location` | 确定发现边界（§4.1 的 `T`/`B`） |
| 目录枚举 | `GET /api/fs/list`、`GET /api/fs/find` | 确认发现路径上**没有**未登记的 `AGENTS.md` |
| 配置里的额外指令条目 | `GET /api/config` | 关注 `instruction` 相关键（**本机实测该键不存在**，见 §4.4） |
| 会话上的 API 管理指令条目 | `GET /api/experimental/session/{sessionID}/instructions/entries` | 应为空；非空即逐条核对 `key` 与内容 |
| 其它指令载体 | `GET /api/plugin`、`GET /api/command`、`GET /api/skill` | 插件/命令/技能**不在** `core/instructions` 内，须单独核对 |

**不能查（明确的否定结论）**

1. **没有**任何只读接口能在首条 prompt 之前返回该会话的“有效指令集合（来源+内容）”。内容是在上下文组装时读取并注入的。
2. `GET /api/session/{sessionID}/context` 虽能返回实际投递的上下文消息，但**只在首条 prompt 之后**才有内容 ⇒ **事后核对**，不是前置保证（不得把事后检查说成前置保证）。
3. `/api/v2/instructions` 是 **OpenCode Console 远端**端点（源码中作为远端 URL 出现），**不是**本地指令查询接口。
4. `/api/rpc/{rpcID}/{method}` 只派发**插件**注册的 RPC，不暴露 `InstructionDiscovery` 等内部服务。
5. `InstructionDiscovery.list` / `.load` 是**模型侧工具**；调用它们本身就需要一次模型调用 ⇒ 不能作为“调用模型前”的前置检查手段。

### 4.3 检查时点、证据位置、允许内容与拒绝条件

**检查时点（建议顺序，全部在首条 prompt 之前、且在会话创建之后）**

1. 实例就绪、**尚未发出任何 prompt** 时：核对会话目录/项目目录（`/api/location`）与配置（`/api/config`）。
2. 会话创建后：核对 `GET /api/experimental/session/{sessionID}/instructions/entries` 为空；核对插件/命令/技能清单。
3. **紧邻发首条 prompt 之前**：读取候选 `AGENTS.md` 的字节并计算 SHA-256，与白名单比对（消除“核对后、写 prompt 前”被改动的 TOCTOU 窗口）。
4. 发首条 prompt **之后**（事后，不作为前置保证）：读 `GET /api/session/{sessionID}/context`，确认实际投递的指令块与白名单一致；不一致即**中止该会话**，不再派发。

**证据位置**

- 本包静态证据：OpenCode 2.3.0 二进制（路径与版本如 §4.1）、路由表与处理器代码片段；依赖证据见 `pnpm-lock.yaml`、本地 `node_modules/.pnpm/**` 源码；公告证据见 osv.dev 官方镜像。
- 建议的 run-02 证据落盘位置：`build/three-role-live/run-02/evidence/`（沿用既有证据目录约定），逐项记录：接口、请求、响应摘要、文件 SHA-256、时间戳、退出码。**本包未启动实例，故此处尚无实测证据。**

**允许内容**

- 仅：已登记的仓库指令文件（如 `F:/projects/MAEF/AGENTS.md`，本包实测 SHA-256 `51080ea9198b12b9729ec0260933b575d836220ddeebd7bfa382c91e6a2d98e9`）、全局配置指令文件（若存在且经登记）、配置中登记的 instruction 条目、以及明确登记的插件/命令/技能条目。
- 本包实测现状：`C:/Users/<user>/.config/opencode/AGENTS.md` **不存在**；`F:/projects/AGENTS.md`、`F:/AGENTS.md` **不存在**；仓库根 `F:/projects/MAEF/AGENTS.md` **存在**（6314 字节）。

**拒绝条件（发现即停止，不调用模型）**

1. 发现路径上存在**未登记**的 `AGENTS.md`（或任何 `instruction` 条目、插件提供的指令）。
2. 已登记文件的内容/SHA-256 与白名单**不一致**。
3. 会话上的 API 管理指令条目**非空**且未逐条批准。
4. 目录/项目边界与预期不一致（发现范围比预期大）。
5. 指令来源不可读或状态为 unavailable（例如文件被拒绝访问）。

### 4.4 本机环境的现状事实（只读核对，未改任何配置）

- 全局配置 `C:/Users/<user>/.config/opencode/opencode.json` 的顶层键只有 `$schema`、`plugins`、`providers`：**没有** `instruction` 条目；`plugins` 指向 `F:/projects/MAEF-lab/plugins/b0b-gui-probe`；`providers` 段**未读取**（可能含凭据，按边界不读）。
- `C:/Users/<user>/.config/opencode/plugins/` 下存在 `orca-opencode-status.js` 与 `orca-opencode-status-tui/tui.js` 两个插件文件（是否被加载、以及是否注入指令内容，须在实例内用 `/api/plugin` 核对）。
- 仓库内 `F:/projects/MAEF/opencode.json`、`F:/projects/MAEF/.opencode/`、`.claude/`、`.cursor/`、`CLAUDE.md` **均不存在**。

### 4.5 四种控制的区分（不得混为一谈）

| 控制 | 手段 | 实际作用（静态核实） | 不能做到的事 |
|---|---|---|---|
| **关闭监听** | `OPENCODE_DISABLE_FILEWATCHER=1` 或 `OPENCODE_FILEWATCHER_DISABLE=1` | 关 OS 文件监听（配置项 `fs.filewatcher`）；指令文件变化不再自动触发更新 | **不能**阻止指令被读取与注入；首条 prompt 的内容仍会照读 |
| **关闭配置发现** | `OPENCODE_CONFIG_PROJECT_DISABLE=1` 或 `OPENCODE_DISABLE_PROJECT_CONFIG` | 关**项目 `opencode.json` 配置**发现 | **不关** `AGENTS.md` 指令发现（发现代码不读该开关）；`OPENCODE_DISABLE_CLAUDE_CODE(_SKILLS)` 关的是 Claude Code 兼容层，本二进制中 `CLAUDE.md` 只出现在托管设置说明与 `/init` 提示文本里，未见其作为指令来源的代码路径（静态观察） |
| **阻止指令读取** | — | **静态上未找到任何已证实的开关**（`{project:false,global:false}` 未证实可设，默认都是开） | 唯一可靠办法是**让发现路径上不存在可读指令文件**——即把会话工作目录放到**仓库与全局配置目录之外**的合成目录（这正是既有 A 项控制“迁出 Git 仓库”的真实含义） |
| **进程隔离** | — | run-02 的隔离实例**仍以用户身份运行**，`deny_all` 只约束**角色工具调用通道**，不是进程沙箱（已登记为 R-NW-54） | **不能**作为“运行时只接触批准目录”的保证；要进程级边界只有 OS/容器/受限账户或写成人工保留项 |

### 4.6 事实 / 推断 / 未知（§4 小结）

**已验证事实**：§4.1 的发现算法与开关默认值；§4.2 的接口清单与**否定结论**；§4.4 的本机现状；§4.5 前两行的作用范围（源码可见）。

**推断**：若会话目录位于仓库之外的合成目录且全局配置目录无 `AGENTS.md`，则**项目与全局指令来源均为空**（依据 §4.1 的路径算法，未经真实实例实测）。

**未知**：① 二进制内嵌 minimatch 版本与其在文件搜索调用点上的实际可达性（§2.4）；② 插件（`orca-opencode-status`、MAEF-lab 的 `b0b-gui-probe`）是否注入指令或影响指令组装（须在实例内用 `/api/plugin` 与 `/context` 核对）；③ 服务端发现逻辑与我们复算的候选集是否**完全一致**（只做了静态核对，未在真实实例比对）；④ “首条 prompt 之后 `/context` 里能看到指令块”这一推断未实测。

---

## 五、推荐采取的最小路径（合起来是一条）

1. **依赖**：按候选 A 走“限定风险例外 + 门禁保持红”，把升级/替换另立一包；本包不动锁文件、不动门禁。
2. **指令**：把 run-02 的会话工作目录放在**仓库之外**的合成目录（A），并在发首条 prompt 前完成 §4.3 的 1–3 步（输入侧重建核对 + SHA-256 白名单 + 拒绝即停），首条 prompt 之后用 `/context` 做一次事后复核（不作为前置保证）。关闭监听（B）只作为“降低中途变化面”的辅助，不作为“阻止读取”的手段；关闭项目配置发现（C）只减少配置类指令来源，不影响 `AGENTS.md`。**不依赖**未证实的 D。
3. **门禁口径**：所有后续材料一律写“`security 1 / verify 1`”，直到依赖公告被处置；历史摘要不改写。
4. **交付节奏**：本包只交这份核实与口径更正，**不签发运行批准**；下一步由负责人对 §六 逐条批复。

---

## 六、下一步真正需要批准的具体事项

| # | 事项 | 类型 | 不批准的后果 |
|---|---|---|---|
| 1 | **是否接受依赖风险例外（候选 A）**：范围=根锁的 picomatch@4.0.7 / minimatch@10.2.6（仅开发链）；期限与停止条件见 §2.5；例外**保持待批准**，本包不自签 | 阻塞 | `security` 继续红，无法形成可执行的 run-02 批准包 |
| 2 | **run-02 的指令核对口径**：采用 §4.3 的“输入侧重建核对 + SHA-256 白名单 + 拒绝即停 + 事后 `/context` 复核”，并确认**不把**事后检查当作前置保证、**不依赖**未证实的 D | 阻塞 | 首条模型调用前无法给出可执行的前置条件 |
| 3 | **run-02 会话工作目录是否放在仓库之外**（使发现路径上无 `AGENTS.md`）；若必须留在仓库内，则以 `F:/projects/MAEF/AGENTS.md` 的 SHA-256 `51080ea9…d98e9` 作为**唯一**登记条目 | 边界选择 | 指令来源范围无法固定，前置核对不可判定 |
| 4 | **带工具运行前是否先处置 OpenCode 内嵌 minimatch 的未知项**（二进制自带副本版本未知 + 存在模型可控模式的 glob 调用点） | 处置 | 带工具回合可能引入新的可达输入路径（本包**未**证实，也**未**证伪） |
| 5 | 是否另立一包执行依赖升级（候选 B：minimatch → 11.0.1 需 override/上游更新；候选 C：picomatch 无上游修复） | 处置 | 门禁红持续；升级涉及改锁文件，需单独授权 |
| 6 | **本包的独立复核**（含 §3 的口径更正是否被接受为“不追认的登记”） | 复核 | 事实与口径未获独立确认 |

---

## 七、证据出处

- 依赖：`pnpm-lock.yaml`（依赖边与版本）、根 `package.json`、`node_modules/.pnpm/{picomatch@4.0.7,minimatch@10.2.6,fdir@6.5.0,tinyglobby@0.2.17}/**` 源码、`vitest.config.ts`、`packages/**`/`plugins/**/src`/`scripts/**`/`tests/**` 引用扫描、`scripts/security-gate.mjs`。
- 公告：GHSA-fc5q-39xc-vjpf（CVE-2026-112366）、GHSA-g3hv-75wg-m249（CVE-2026-118764），经 osv.dev 官方镜像与 GitHub Advisory 页面只读核对。
- 运行时：`%APPDATA%\npm\node_modules\@opencode\cli\bin\opencode.exe`（`@opencode/cli` 2.3.0）内嵌 JS 的静态字符串/代码提取（路由表、指令发现插件、会话指令条目服务、内嵌 minimatch）。
- 门禁：`.sop/evidence/latest.json`（run_id `20261118T005116-d47012f4`）、`.sop/sync.json`、`.sop/runtime/sop.py`（`EXCLUDED` 集合）。
- 本包实测环境：`F:/projects/MAEF/AGENTS.md`（6314 字节，SHA-256 `51080ea9198b12b9729ec0260933b575d836220ddeebd7bfa382c91e6a2d98e9`）、全局配置目录与 `plugins/` 目录清单、`git status --porcelain`（153 项）、`git stash list`（空）。

本节与 §2.4、§4.6 的分层一致：**已验证事实 / 推断 / 未知**分开写，未把“既有依赖”“扫描等级”当作风险判断，也未把未证实项写成结论。

---

## 八、更正记录（2026-11-18 追加；上文历史正文一律保留原样）

本节按 `docs/reviews/MAEF-run-02-preflight-independent-review.md`（独立复核）的 **PF-01 / PF-02 与 5 条事实勘误**追加更正。**上文正文不改写**，以本节为准。完整方案见 `docs/tasks/MAEF-run-02-final-preflight-plan.md`（下称「最终方案」）。

### 8.1 PF-02 相关更正（影响 §4.3 允许内容、§六第 3 项）

| # | 上文位置与原表述 | 更正 |
|---|---|---|
| C1 | §4.3 第 5 项「允许内容」把 `F:/projects/MAEF/AGENTS.md` 列为**可接受指令**（含实测 SHA-256 `51080ea9…d98e9`） | **该文件不得成为产品角色的白名单条目。** 它面向**外部开发执行者**（本仓库里的 OpenCode 会话），与三个产品角色无关；**哈希正确只能证明文件没被改，不能证明内容适合产品角色**。run-02 的**外部指令来源默认允许集合为空**，该文件**不在**其中 |
| C2 | §六第 3 项「若必须留在仓库内，则以 `F:/projects/MAEF/AGENTS.md` 的 SHA-256 作为**唯一**登记条目」 | **改写**：默认**不**把仓库内任何 `AGENTS.md` 登记为允许指令（迁出仓库是 `docs/tasks/MAEF-three-role-run-02-proposal.md` §2.3 的 A 项，已是既定目标）；若负责人另行批准保留该文件，**仍不得**把它登记为允许指令，只能登记为「已知存在且未批准」并据此判定运行必须失败 |
| C3 | §4.3 第 5 项「全局配置指令文件（若存在且经登记）」 | **改写**：用户全局 `AGENTS.md` **不得自动放行**。要放行必须按最终方案 §2.2 的例外格式**逐项列全**（绝对路径 + SHA-256 + 用途 + 有效期 + 停止条件 + 待批状态）并获负责人批准 |
| C4 | §4.3 第 6 项「明确登记的插件/命令/技能条目」 | **保留语义、补齐处置**：任何**未知、额外或不匹配**的插件/命令/技能/会话指令条目/配置 `instruction` 条目，**一律停止**，不发模型请求；不因「登记过路径」而自动放行（最终方案 §2.1 的四类来源划分） |

### 8.2 PF-01 相关更正（影响 §4.3 第 3 步与 §5）

| # | 上文位置与原表述 | 更正 |
|---|---|---|
| C5 | §4.3 第 3 步「**消除**『核对后、写 prompt 前』被改动的 TOCTOU 窗口」 | **改写为「缩小」**：发送前读取**只能缩小**窗口，**不能消除**。剩余窗口登记为残余风险；**不承诺绝对隔离**（最终方案 §1.6） |
| C6 | §4.3/§5 的「发首条 prompt 前完成核对」 | **口径更正**：当前 `work-loop-commands.ts` 的 `ensureTeam`(:805) → `service.start`(:833) → `service.advance`(:844) 是**同一调用连续执行**，**没有**批准检查的停点或回调；外部脚本在命令返回后检查**已经太晚**（首条 prompt 已发、模型已被调用），轮询也不能可靠抢在首次发送之前。⇒ 会话级核对**要么**由宿主在进程内插入一个窄的发送前检查入口（**待签发的实施合同**，最终方案 §4），**要么**明确接受「会话级检查只能事后、首次调用无法撤回」（最终方案 §5）。**不得**在运行计划里描述不存在的可靠插入点 |

### 8.3 事实勘误

| # | 上文位置与原表述 | 更正与依据 |
|---|---|---|
| C7 | §2.1 表中「`parent-module@1.0.1 → picomatch@4.0.7`」 | **删除该依赖边**（关系错误）。依据：`pnpm-lock.yaml:1051-1053,2094` 与已安装 `node_modules/.pnpm/parent-module@1.0.1/node_modules/parent-module/package.json` —— `parent-module@1.0.1` 依赖 `callsites@^3.0.0`，**不依赖 picomatch**。删掉这条错误边**不改变**「仅开发链、本次无工具演练路径不可达」的判断 |
| C8 | §2.1 表中 picomatch 的引入链表述 | **修正后的真实引入边**：`vitest@5.1.0`、`vite@8.3.8` **直接**依赖 `picomatch@^4.0.7`；`tinyglobby@0.2.17` **直接**依赖 `picomatch@^4.0.4` **与** `fdir@^6.5.0`，`fdir@6.5.0` 的 **peer** 解析到 `picomatch@4.0.7`；`@typescript-eslint/typescript-estree@8.72.2` 经 `tinyglobby` 引入 |
| C9 | §2.4 第 1 项「本次无工具演练的执行路径上，两条漏洞**不可达**」 | **限定适用范围**：该结论**仅限已审查的仓库开发调用点与本次无工具演练路径**，**不外推**到整个 OpenCode 二进制；「没有直接 import」**不等于**「没有传递调用」。**OpenCode 内嵌 minimatch 的确切版本与其在文件搜索调用点上的可达性继续保留为未知**；deny-all 的真实拦截**未实测**，保持 NOT_RUN |
| C10 | §2.2「受影响范围：`introduced 0` → `last_affected 4.0.7`，**无修复版本**（无 `fixed` 事件）」；§2.5「picomatch **上游无修复版**」；§六第 5 项「候选 C 上游无修复版」 | **改写为「本次查询时未提供修复版本」**：公告内容随时间变化，「查询时未提供修复版本」**不是**穷尽性的处置结论。§2.5 的「无上游修复版 ⇒ 只能等 4.0.8+」**不据此**作为处置结论，**不**由本轮批准自动授权升级 |
| C11 | §3.4 工作区状态计数（153 项）与 `git stash list` 为空 | **保留但重申口径**：状态项数量与空 stash 列表**不得**当作「逐字恢复无损」的证明（无 stash 前全量字节清单）；执行者自检只是事实报告 |
| C12 | §3.3 / §2.1 的门禁事实 | **保留**：最新 `verify` 仍为 **security 1 / verify 1**（run_id `20261118T014129-a8f62d0c`；build/lint/test/integration 0）。本包与后续包**不改门禁规则、不自动批准风险例外、不升级依赖、不改锁文件** |

### 8.4 本节不改变的结论

- 「依赖风险不落在本次无工具演练的**已审查调用路径**上，但 `security` 门禁仍红」——**成立**（按 C9 限定后的表述）。
- 「不存在可在首条 prompt 前返回**已组装**指令快照的只读接口」——**成立**；输入侧重建核对与事后 `/context` 复核仍分别是**事前**手段与**事后**手段，二者都**不得**写成绝对隔离保证。
- 门禁失败证据保留，处置另立一包（候选 A/B/C）**待负责人批准**，本包**不自签**。

本节**不**构成 run-02 的运行批准，**不**构成 acceptance / release 复核批准，**不**扩大 release 范围。
