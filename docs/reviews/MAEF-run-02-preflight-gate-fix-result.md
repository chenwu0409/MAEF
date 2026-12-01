# run-02 前置指令来源核对门：PF-01 / PF-02 修复结果报告

2026-11-18。项目 `F:/projects/MAEF`，分支 `b1-dev`，工作区 HEAD `6358b93`（会话外提交），本包全部改动**未 commit / 未 push**，未做 stash / restore / reset / clean。

依据：`docs/reviews/MAEF-run-02-preflight-gate-review.md`（本轮**唯一授权范围**：PF-01、PF-02）与 `docs/reviews/MAEF-run-02-final-plan-disposition.md`（固定契约与失败口径优先依据）。授权允许 7 文件原实施范围及实际需要的适配器针对性测试文件；**不得**新增依赖、改底座 / schema / Core / Orchestrator 业务、改安全门禁。

本报告是**执行者自检的事实报告**，**不是**独立复核结论，**不构成** acceptance / release 复核批准，**不签发** run-02 运行、验收或任何安全例外。本轮**未运行 run-02**，**未启动任何真实 OpenCode 实例**。

---

## 1. 结论摘要

| 项 | 状态 | 证据位置 |
|---|---|---|
| PF-01 五个只读接口按本地固定 2.3.0 契约解析 | **已修复**（含自造形状反例仍被拒、正确已知形状可工作） | §4、§6 |
| PF-01 夹具改为忠实 2.3.0 样本 | **已修复** | §5 |
| PF-01 新增 GET 携带 `location[directory]` | **已修复**（config / plugin / command / skill 四个） | §4.6、§6.3 |
| PF-01 配置目录从实际 `ConfigEntry` 来源核验 | **已修复**（`type:"directory"` 条目的 `path`，取自真实响应而非测试编造字段） | §4.5 |
| PF-02 读取器区分「不存在 / 存在 / 不可判定」 | **已修复**（三态 + 仅 `ENOENT`/`ENOTDIR` ⇒ absent） | §7 |
| PF-02 权限不足 / I-O 故障 / 异常目标类型 / 链接不可解析不得当成不存在 | **已修复**（其余错误码 ⇒ undetermined ⇒ 失败关闭） | §7 |
| PF-02 可注入故障测试 + CLI 零 prompt / 零 run 断言 | **已修复**（2 个集成用例） | §6.3 |
| 原有停点、权限、预算、租约与脱敏保护 | **未改动**（唯一核对仍在 `ensureTeam` 成功后、`service.start` 之前） | §3、§9 |
| 新增依赖 / 改底座 / 改 schema / 改 Core / 改 Orchestrator 业务 / 改安全门禁 | **均未发生** | §2 |
| 真实实例 / Session / 模型 / 凭据 / 用户会话盘点 / 全局配置 / Desktop 注册 / 旧账本 / Git 写入 / 发布 / 部署 / 生产访问 | **均为 0 次** | §10 |

---

## 2. 本包改动的文件（全部在授权范围内）

| 文件 | 性质 | 属于 |
|---|---|---|
| `packages/maef-adapter-opencode/src/team-gateway.ts` | 修改：5 个只读方法 + 契约解析辅助 | F2（原范围） |
| `packages/maef-adapter-opencode/src/instruction-sources.ts` | 修改：三态读取器 + 判定辅助 + `NativeInstructionConfig` 形状 | F1（原范围） |
| `packages/maef-cli/src/work-loop-commands.ts` | 修改：调用点接线 + `instructionReader` 缝 | F5（原范围） |
| `packages/maef-adapter-opencode/src/index.ts` | 未新增行：`export * from "./instruction-sources.js"` 已覆盖本轮新增导出 | F4（原范围） |
| `tests/fixtures/native-service.ts` | 修改：夹具改为忠实 2.3.0 样本 | F7（原范围） |
| `packages/maef-cli/tests/instruction-sources.test.ts` | 修改：随接口形状更新 + 新增 5 个三态用例（现 36 例） | F6（原范围） |
| `tests/integration/work-loop-cli.test.ts` | 修改：随夹具形状更新 + 新增断言与 2 个故障注入用例（现 57 例） | F8（原范围） |
| `packages/maef-adapter-opencode/tests/instruction-contract.test.ts` | **新建**（16 例）：适配器契约测试 | 本轮明确允许的「适配器针对性测试文件」 |
| `packages/maef-adapter-opencode/tests/instruction-reader.test.ts` | **新建**（7 例）：读取器三态测试 | 本轮明确允许的「适配器针对性测试文件」 |

**未改动**：`policies/coding-team.json`；`schemas/**`；`packages/maef-core/**`；`packages/maef-orchestrator/src/**`（service / port / team / protocol / contracts 业务逻辑）；`packages/maef-gui/**`；`plugins/**`；`scripts/security-gate.mjs`；`docs/source-lock.json`；正式宪法与正式账本；`package.json` / `pnpm-lock.yaml`（**未新增依赖**）。本轮**没有**修改 `packages/maef-orchestrator/src/work-loop-port.ts`（首条 send 钩子仍不采用，与处置文件一致）。

---

## 3. 停点事实（未改变，须继续保持）

唯一核对仍是**宿主进程内**、`ensureTeam` 成功之后、`service.start` 之前的一次核对，落点 `packages/maef-cli/src/work-loop-commands.ts:980`（`checkInstructionSourcesOfRun` 调用点）。核对失败抛 `MaefError("FORBIDDEN")`，此时：

- **零** `work_loop_runs` 行；
- **零** `work_loop_dispatches` 行（零派发）；
- **零** prompt POST；
- **零**模型请求；
- **但**：3 个顶层会话与 `work-loop.db` 文件已建立——这是失败路径上**真实存在的副作用**，本报告明确登记，**不写成「零副作用」或「零数据库文件」**。

本轮新增的失败用例（§6.3）把上述断言**分别**进行（零 run 行 / 零派发 / 零 prompt 各一条断言），并单独断言 `service.creates === 3` 与 `work-loop.db` 仍存在。

---

## 4. PF-01 逐项修复

### 4.1 根因

夹具与实现互相自洽地偏离了固定 2.3.0 契约：实现按自己假设的形状写解析器，夹具按实现写响应，于是「替身与实现一致」掩盖了「两者都不是上游形状」。复核指出对应静态类型本地可读，因此这不是「尚未实测所以未知」。

### 4.2 固定契约来源（本地可读静态资产）

- `plugins/maef-desktop-panel/node_modules/@opencode/client/dist/promise/generated/types.d.ts`
- `plugins/maef-desktop-panel/node_modules/@opencode/client/dist/chunks/contract-qdgaygb4.js`

已核实：客户端 `request()` 返回 JSON 顶层；`appendQuery` 产生 `location[directory]=` 形式的查询参数；各端点的 path 与 query 约定见 §4.6。

### 4.3 契约对照表（修复前 → 修复后）

| 接口 | 固定 2.3.0 契约 | 修复前的实现 | 修复后的实现（`team-gateway.ts`） |
|---|---|---|---|
| `GET /api/config` | 响应体**顶层就是数组** `ConfigGetOutput = Array<ConfigEntry>`；条目 `{type:"document", path?, info}` 或 `{type:"directory", path}`；`info.instructions?: Array<string>` | 假定 `answer.data` 是对象，并在其中猜 `configDir` / `config_dir` / `configDirectory` / `config_directory` 字段 | `config()`（`:270`）→ `configOf()`（`:575`）：要求顶层是数组；`type:"directory"` 条目的 `path` ⇒ `configDirs`；`type:"document"` 条目的 `info.instructions` ⇒ `instructionEntries`；其余条目类型 ⇒ 拒绝 |
| `GET /api/experimental/session/{id}/instructions/entries` | 体 `{data: Array<InstructionEntryInfo>}`；条目 `{key, value}`（**无** `name`） | 要求每条目有 `name` | `sessionInstructionEntries()`（`:223`）→ `instructionKeysOf()`（`:421`）：只取 `key`；**不读 `value` 入证据** |
| `GET /api/plugin` | 体 `{location:{directory}, data:[...]}`；`PluginInfo = {id?, source, features, state}`；`PluginSource.type ∈ {builtin, package, local, sdk}`（**无**通用 `builtin` 布尔） | 用 `name` + `builtin` 布尔值 | `plugins()`（`:241`）→ `pluginEntriesOf()`（`:454`）：`source.type` 只接受四种契约取值；`builtin === true` **仅当** `source.type === "builtin"`；缺 `id` 时按来源类型命名（`package:<target>` / `local:<path>` / 类型名） |
| `GET /api/command` | 体 `{location:{directory}, data:[...]}`；`CommandInfo = {name, description?}`；**无来源字段** | 统一目录解析器，凭自造 `builtin` 布尔值赋予授权意义 | `commands()`（`:246`）→ `commandEntriesOf()`（`:516`）：取 `name`；契约无来源 ⇒ `builtin: false` ⇒ 一律额外条目 |
| `GET /api/skill` | 体 `{location:{directory}, data:[...]}`；`SkillInfo = {id, name, description?, autoinvoke?, path, content}`；**无来源字段** | 同上，凭自造 `builtin` 布尔值 | `skills()`（`:251`）→ `skillEntriesOf()`（`:540`）：取 `name`（条目须有 `id`）；契约无来源 ⇒ `builtin: false` ⇒ 一律额外条目 |

**失败关闭口径保留**：未知形状一律拒绝（`CAPABILITY_UNAVAILABLE`），不会被当成空清单；**正确的已知形状现在必须能工作**（见 §6.1 的正例）。

### 4.4 「内建 vs 额外」的判定收紧

- 插件内建**只**依 `source.type === "builtin"` 一个已证实字段；不猜来源、不把未知当内建。
- 命令与技能的 2.3.0 契约**没有任何来源字段**，因此其条目**一律**是额外条目，`builtin` 恒为 `false`。
- `NativeInstructionEntry.builtin` 的语义随之收紧为「**契约可证**」，而非「运行时自称」。
- 判定逻辑落点：`instruction-sources.ts:462-484`——`entry.builtin` 为真 ⇒ 记证据「实例持有其自有的 <kind> <name>」；否则须在允许集合中命中，否则判为「额外条目」⇒ 失败。

### 4.5 配置目录从实际来源核验

`NativeInstructionConfig` 由 `configDir: string | null` + `fields` 改为 `configDirs: readonly string[]` + `instructionEntries` + `kinds`（`instruction-sources.ts:94`）。判定逻辑（`instruction-sources.ts:384-418`）：

1. 运行声明的 `scope.global_config_dir` 为空 ⇒ 失败；
2. 该目录的状态为 `undetermined` ⇒ 失败（不可判定）；
3. 该目录的状态为 `absent` ⇒ 失败（确实不存在）；
4. **实例自己没有命名任何配置目录**（`configDirs` 为空）⇒ 失败（缺必要事实，不信任调用方单方声明）；
5. 实例命名的目录中**不含**声明的目录 ⇒ 失败（列出实例命名的事实与运行声明）；
6. 命中 ⇒ 记证据「实例使用配置目录 <declared>」，并对该目录下的 `AGENTS.md` 做候选判定。

**实例可以命名多个配置目录**（真实实例是否如此未知）；运行声明的目录只要是其中之一即通过——这是「声明 ∈ 实例命名集合」的口径，不是「必须完全相等」。

### 4.6 固定输入携带 `location[directory]`

`config` / `plugin` / `command` / `skill` 四个 GET 现在都带 `location[directory]=<团队目录>`（`team-gateway.ts:270/241/246/251`，`encodeURIComponent` 编码）；会话 `instructions/entries` 按契约**不带** location（其 path 形如 `/api/experimental/session/{id}/instructions/entries`）。

此外，三个目录型接口的响应体中带 `location.directory`，适配器**核对该目录与请求目录一致**（`locationOf()`，`team-gateway.ts:381`），不一致 ⇒ 拒绝（「读取的是未限定到团队目录的事实」这一缺口被显式关闭）。比较用 `resolve()` + 平台大小写规则（`sameDirectory()`，`:408`）。

请求绑定的目录取自 `scope.directory`（CLI 接线：`work-loop-commands.ts:1103-1111`），即团队工作目录。

---

## 5. 夹具改为忠实 2.3.0 样本

`tests/fixtures/native-service.ts`：

- `/api/config` 现在返回**顶层数组**：`{type:"directory", path}` 条目（来自 `configDirs`）+ 一个 `{type:"document", path?, info:{instructions:[…]}}` 条目（来自 `configInstructions`）。
- `/api/plugin`、`/api/command`、`/api/skill` 现在返回 `{location:{directory}, data:[…]}`，其中 `location.directory` 取自请求的 `location[directory]`。
- 字段改名：`configDir: string | null` ⇒ `configDirs: string[]`；`configInstructions` 由 `unknown[]` 收窄为 `string[]`（契约中 `instructions` 是字符串列表）。
- 插件 / 命令 / 技能 / 会话条目在集成测试中一律改用**忠实样本**：插件 `{id, source:{type}, features, state}`；命令 `{name}`；技能 `{id, name, path, content}`；会话条目 `{key, value}`。

夹具不再制造任何契约里不存在的字段。

---

## 6. 忠实复现与反例证据

### 6.1 复现（先复现，再修复）

复现脚本在**仓库外**的一次性目录（`%TEMP%/opencode/repro_pf01_pf02.mjs`），把修复前的解析器逐字复制出来，用固定 2.3.0 的合法形状喂它：

```
PF-01: 合法形状喂修复前实现
  GET /api/config:              REFUSED -> CAPABILITY_UNAVAILABLE: the runtime answered with a configuration that is not an object
  session instructions/entries: REFUSED -> CAPABILITY_UNAVAILABLE: ... an entry of the session ses_1 that names nothing
  GET /api/plugin:              REFUSED -> CAPABILITY_UNAVAILABLE: ... an entry of the plugins that names nothing
  GET /api/command:             READ -> [{"name":"review","builtin":false}]
  GET /api/skill:               READ -> [{"name":"review","builtin":false}]

PF-01: 修复前实现自造的形状反而通过
  GET /api/config (自造):        READ -> {"configDir":"F:/config","fields":["configDir","instructions"]}
  GET /api/plugin (自造):        READ -> [{"name":"extra","builtin":true}]
```

判读：`config` / `plugin` / 会话条目三个接口对**合法**响应直接拒绝；`command` / `skill` 因为契约里恰好也有 `name` 而「碰巧读通」，但读出的 `builtin` 布尔值是自造字段——它承担了授权判定却不来自契约。反过来，**自造形状**（`configDir` 对象、`builtin:true`）在旧实现里**通过**。这正是复核所述「正常实例无法通过本门禁，而自造形状却能通过」。

PF-02 复现：修复前的 `fileExists` 在 `catch` 中返回 `false`，对 `EACCES` / `EPERM` / `EIO` / `ELOOP` 一律回答「这里没有文件」；修复后的映射为 `undetermined`：

```
EACCES: 旧 -> "there is no file there", 新 -> "undetermined"
EPERM:  旧 -> "there is no file there", 新 -> "undetermined"
EIO:    旧 -> "there is no file there", 新 -> "undetermined"
ELOOP:  旧 -> "there is no file there", 新 -> "undetermined"
```

**限制**：本机不允许造出「无法解析的链接」，`symlinkSync` 双环在本机失败、`statSync` 返回 `ENOENT`。因此 `ELOOP` 一类**以代码级模拟**记录（见 §7.2 的 `stateOfFailure` 直接测试），**未**在真实文件系统上观测。

### 6.2 修复后的正例（正确已知形状必须能工作）

`packages/maef-adapter-opencode/tests/instruction-contract.test.ts`（16 例，内存 `fetch`/`Response`，**不开套接字、不启动实例**）：

- 配置：顶层数组 ⇒ `configDirs:["F:/config"]`、`instructionEntries:["F:/config/notes.md"]`、`kinds:["directory","document"]`；请求 URL 含 `location[directory]=F:/projects/team`。
- 插件：`{id:"core-plugin", source:{type:"builtin"}}` ⇒ `builtin:true`；`{id:"extra-plugin", source:{type:"package",target:"extra-plugin@1.0.0"}}` ⇒ `builtin:false`。
- 命令：`{name:"review"}` ⇒ `{name:"review", builtin:false}`。
- 技能：`{id,name,path,content}` ⇒ `{name:"review", builtin:false}`。
- 会话条目：`{key:"first", value:"…"}` ⇒ `["first"]`。

### 6.3 修复后的反例（未知形状 / 自造形状仍被拒）

同一文件中的拒绝用例：

| 反例 | 结果 |
|---|---|
| `/api/config` 返回自造的 `{data:{configDir,instructions}}` | 拒绝（`not a list of entries`） |
| `/api/config` 条目 `type:"directory"` 缺 `path` | 拒绝（`names no path`） |
| `/api/config` 条目类型为 `section` | 拒绝（`of a kind that this adapter does not understand`） |
| `/api/config` 文档的 `info.instructions` 含空串 | 拒绝（`names nothing`） |
| 插件缺 `source` | 拒绝（`names no source`） |
| 插件 `source.type:"unknown"` | 拒绝（`of a kind that this adapter does not understand`） |
| 目录型接口响应的 `location.directory` 与请求目录不符 | 拒绝（`not about the directory`） |
| 目录型接口响应缺 `location` | 拒绝（`names no location`） |
| 命令缺 `name` | 拒绝（`names nothing`） |
| 技能缺 `id` | 拒绝（`names no id`） |
| 会话条目用自造的 `{name:"first"}`（无 `key`） | 拒绝（`names nothing`） |

集成层新增/更新的断言（`tests/integration/work-loop-cli.test.ts`）：

- 「reads the catalogues of the instance for the directory of the team」：对 `/api/config`、`/api/plugin`、`/api/command`、`/api/skill` 四个请求逐一断言 query 含 `location[directory]=<directory>`。
- 「refuses a run whose file system cannot answer for a path」：注入「一切状态不可判定」的读取器 ⇒ `FORBIDDEN`，且 `service.creates === 3`、`work_loop_runs` 0 行、`work_loop_dispatches` 0 行、`service.prompts` 长度 0、`work-loop.db` 仍存在。
- 「refuses a run whose instruction file cannot be read」：目录可读但 `AGENTS.md` 状态不可判定 ⇒ `FORBIDDEN`，消息含 `could not be determined`，零 run 行、零 prompt。
- 五个目录型拒绝用例（plugin / command / skill / 会话条目 / 配置条目）现在都用**忠实样本**，并各自断言零 run 行、零派发、零 prompt 与 `service.creates === 3`。

### 6.4 变异核对（新增测试确实咬得住）

对修复后的代码做四个定向变异，逐个确认**至少有一个新用例失败**，随后全部还原并复跑至绿：

| 变异 | 内容 | 失败用例数 | 失败用例 |
|---|---|---|---|
| M1 | 配置解析接受「修复前实现自造的形状」 | 1 | `refuses the shape that the adapter made up itself` |
| M2 | 插件按修复前的规则读（取 `name`） | 1 | `reads a plugin of the fixed contract and knows the one of the runtime itself` |
| M3 | 会话条目按修复前的规则读（取 `name`） | 1 | `refuses the shape that the adapter made up itself` |
| M4 | 文件系统的一切失败都读成「不存在」 | 1 | `leaves every other failure undetermined` |

---

## 7. PF-02 逐项修复

### 7.1 三态读取器

`InstructionSourceReader`（`instruction-sources.ts:174`）由「两个布尔」改为「两个三态」：

```ts
export type InstructionSourceState = "present" | "absent" | "undetermined";
export interface InstructionSourceReader {
  fileState(path: string): InstructionSourceState;
  directoryState(path: string): InstructionSourceState;
  ancestorsOf(directory: string): readonly string[];
  fileDigest(path: string): string | null;
}
```

`nodeInstructionSourceReader`（`:192`）用一次 `statSync` 定状态：

- 成功且种类相符 ⇒ `present`；
- 成功但**种类不符**（目录当文件 / 文件当目录）⇒ `undetermined`（**不是**「不存在」）；
- 失败 ⇒ 由 `stateOfFailure(code)` 决定。

### 7.2 失败映射

`stateOfFailure`（`instruction-sources.ts:236`，**导出**以便直接测试）：

| 错误码 | 状态 | 理由 |
|---|---|---|
| `ENOENT` | `absent` | 路径本身缺失，确定不存在 |
| `ENOTDIR` | `absent` | 父路径不是目录，确定不存在 |
| `EACCES` / `EPERM` | `undetermined` | 权限不足，状态不可核实 |
| `EIO` | `undetermined` | I-O 故障 |
| `ELOOP` | `undetermined` | 链接不可解析 |
| `ENAMETOOLONG` | `undetermined` | 名称无法承载 |
| 其它 / `undefined` | `undetermined` | 未知失败一律不可判定 |

**失败关闭**：`undetermined` 一律产生 problem ⇒ 判定失败 ⇒ 抛 `FORBIDDEN`；绝不放行。

### 7.3 受影响入口的完整检查

检查函数 `checkInstructionSources` 的每一条路径都已按三态走查：

| # | 路径 | `present` | `absent` | `undetermined` |
|---|---|---|---|---|
| 1 | 运行声明的全局配置目录 | 进入下一步 | 失败（目录不存在） | 失败（目录不可读） |
| 2 | 实例命名的配置目录集合 | 与声明比对 | — | — |
| 3 | 已批准的 file 条目 | 读正文比对 sha256 | 失败（文件不在） | 失败（存在性不可判定） |
| 4 | 已批准的指令文件（有 sha256） | 比对 sha256 | — | 失败（正文读不出） |
| 5 | 会话目录 | 遍历祖先 | 失败（目录不存在） | 失败（目录不可读） |
| 6 | 祖先 / 配置目录下的 `AGENTS.md` 候选 | 未批准 ⇒ 失败（该目录持有指令文件） | 跳过（确实没有） | 失败（存在性不可判定） |

### 7.4 「不为检查而读取未批准文件正文」保持

- 未批准的候选文件**只查存在性**；正文（`fileDigest`）**只在已批准的 file 条目**上读取（`instruction-sources.ts` 的已批准文件分支与 `judgeInstructionFile()`）。
- 单元用例「never reads the content of a file that no human approved」用一个会记录调用参数的读取器断言 `asked` 为**空数组**。
- 未批准的指令文件即使被读取器判为 `present`，也**不会**触发 `fileDigest`（`judgeInstructionFile()` 在 `approval === undefined` 时直接判失败，不读正文）。

### 7.5 正常无文件、批准目录事实核对、租约释放

- **正常无文件**：目录与候选文件都 `absent` ⇒ 照常通过（既有集成用例「accepts a run whose instance holds nothing that nobody approved」等仍绿）。
- **批准目录事实核对**：实例必须**自己**命名与运行声明一致（或其一）的配置目录，核对逻辑见 §4.5 第 4/5 条。
- **租约释放**：核对抛 `FORBIDDEN` 时，团队租约按既有 `finally` 路径释放；本轮**未改动**租约代码路径，既有租约断言全部通过。

---

## 8. API 面变化（本轮新增 / 变更）

| 符号 | 变化 |
|---|---|
| `NativeInstructionConfig` | `configDir: string \| null` + `fields` ⇒ `configDirs: readonly string[]` + `instructionEntries` + `kinds` |
| `NativeInstructionEntry.builtin` | 语义收紧为「契约可证」；命令 / 技能恒为 `false` |
| `InstructionSourceState` | 新增导出：`"present" \| "absent" \| "undetermined"` |
| `InstructionSourceReader` | `fileExists`/`directoryExists` ⇒ `fileState`/`directoryState`（三态） |
| `stateOfFailure(code)` | 新增导出：失败码 ⇒ 三态的映射 |
| `WorkLoopStartOptions.instructionReader` | 新增：可注入的文件系统读取器（测试缝） |
| `NativeTeamGateway.plugins/commands/skills/config` | 新增参数 `directory`；`config()` 的返回类型变更 |

---

## 9. 与原 AC 的关系

本轮**未修改**原 AC 的口径，只把它们从「旧实现的事实」修正为「固定契约的事实」。逐条对照：

| 原 AC | 本轮后的状态 | 说明 |
|---|---|---|
| AC-PF01-1（唯一一次核对、失败抛 `FORBIDDEN`、零 run 行 / 零派发 / 零 prompt） | **保持**（合成层通过） | 停点未动；失败断言在集成层分别进行 |
| AC-PF01-2（只用只读 GET；核对自身不创建会话） | **保持** | `service.creates` 恒为 3，全部来自 `ensureTeam` |
| AC-PF01-3（允许集合缺省为空；未登记条目一律失败） | **保持并收紧** | 分类只依契约可证字段；命令 / 技能恒为额外条目 |
| AC-PF01-4（覆盖 §4.4 正负例；失败时 prompt 计数为 0） | **保持并扩充** | 新增 16 + 7 个适配器用例；集成 57 例 |
| AC-PF02-1（只查存在性；不读未批准正文；只对已批准文件比对 sha256） | **保持** | §7.4 |
| AC-PF02-2（不可判定 ⇒ 失败关闭） | **本轮才真正成立**（修复前被 `catch{return false}` 吞掉） | §7.2 |
| AC-PF02-3（配置目录须由实例自身命名） | **本轮才真正成立**（修复前从自造字段猜） | §4.5 |
| AC-PF02-4（目录 / 文件检查区分不存在与不可判定） | **本轮新增** | §7.1 |

**后三条在修复前是「名义上写着、实际不成立」**：这是复核指出的两个根因的直接后果，本轮用反例逐条钉死。

---

## 10. 实测读数（本轮）

| 命令 | 结果 |
|---|---|
| `pnpm run typecheck` | 退出码 **0**（无输出） |
| `pnpm run lint` | 退出码 **0**（`eslint packages tests --max-warnings 0` 无告警） |
| `pnpm run test` | 退出码 **0**；**43 个测试文件通过**；**700 个用例通过**，**1 个跳过**（共 701），耗时约 37.6 s |
| `python scripts/validate-kit.py` | 退出码 **0**；`schemas_meta_valid=13`、`positive_fixtures=13`、`negative_mutations_rejected=108`、`task_cards=17`、`required_acs=17`、`dependencies=acyclic`；`runtime_tests=NOT_RUN`、`sop_L4=NOT_RUN`、`human_approvals=PENDING` |
| `pnpm run verify` | **本轮 NOT_RUN**（见 §10 限制） |

SOP 门禁（本轮最终工作区）：

| 命令 | 结果 |
|---|---|
| `python .sop/runtime/sop.py sync --stage L2` | 退出码 **0**（指纹以 `.sop/state.json` 的 `last_sync.fingerprint` 为准，不在本文件固写） |
| `python .sop/runtime/sop.py check --stage L2` | 首轮退出码 **1**（复核证据 SHA 与范围摘要待重绑）→ 重绑 `reviews.design.sha256` 与 `reviews.design.scope_sha256` 后复跑退出码 **0** |
| `python .sop/runtime/sop.py audit --stage L2` | 退出码 **0** |
| `python .sop/runtime/sop.py guard --stage L2` | 退出码 **0** |

对比上一轮读数：41 文件 / 668 通过 / 1 跳过 ⇒ **本轮 43 文件 / 700 通过 / 1 跳过**（新增 2 个测试文件、32 个用例）。

分项用例数：

| 文件 | 用例数 |
|---|---|
| `packages/maef-adapter-opencode/tests/instruction-contract.test.ts`（新建） | 16 |
| `packages/maef-adapter-opencode/tests/instruction-reader.test.ts`（新建） | 7 |
| `packages/maef-cli/tests/instruction-sources.test.ts` | 36 |
| `tests/integration/work-loop-cli.test.ts` | 57 |

**未运行 / 未观测**（如实登记）：

- **真实 OpenCode 2.3.0 实例**：0 次。本轮全部依据本地固定静态类型契约推断真实形状；**真实运行时的行为未被观测**。
- **`pnpm run security` / `pnpm run verify`**：本轮未跑联网依赖审计，因此**不宣称 security 已绿**。上一次读数（`20261118T014129-a8f62d0c`）对应**旧的输入指纹**，不能外推到本包；本轮改动已改变输入指纹，下一轮须重取读数。该次失败项只有 `security`（依赖审计），**本轮未改门禁、未升级依赖、未自签例外**。
- **`ELOOP`（链接不可解析）**：本机无法造出真实环链接，映射以代码级测试记录（`stateOfFailure` 直接断言），未在真实文件系统上观测。
- **SOP 运行期测试（`runtime_tests`）与 `sop_L4`**：仍为 `NOT_RUN`；**人工批准**仍为 `PENDING`。

---

## 11. 残余风险与后续口径

1. **真实形状未被观测**：五个接口的形状依据的是本地固定静态类型与固定客户端实现，不是真实实例的运行证据。若真实 2.3.0 实例的形状与固定类型不符，本轮实现会**失败关闭**（拒绝）而不是误放行——这是期望方向，但真实阶段仍须在**第一次真实运行之前**用一次受控读取确认形状，否则会浪费一次真实预算才发现。
2. **命令 / 技能必然是额外条目**：2.3.0 契约里 command 与 skill **没有来源字段**，因此本包无法把它们证明为「运行时内建」。在允许集合默认为空的真实运行里，**任何真实实例的 command / skill 清单都会导致拒绝**。这是按处置文件第 2 条的失败关闭口径，**不是**本轮的判断失误；真实阶段要么人工批准这些条目，要么扩充允许集合——**需要负责人决定**，本轮不代为放宽。
3. **插件内建的判定只认 `source.type === "builtin"`**：若真实实例用别的字段表达「内建」，本包会把它当额外条目 ⇒ 拒绝（安全方向）。
4. **配置目录是「声明 ∈ 实例命名集合」**：真实实例若只命名一个目录而运行声明了另一个 ⇒ 拒绝。
5. **内置上下文键的事后检查仍未接入运行路径**：`checkBuiltInContextKeys` 仍是独立的事后函数（处置文件第 1 条），**最终指令快照留作事后核对**，本轮**没有**伪造「已验证」。

---

## 12. 边界声明（不追认）

- 本轮**没有**签发 run-02 运行；**没有**自签验收；**没有**自签任何安全例外；**没有**改安全门禁；**没有**升级依赖或改锁文件。
- 本轮**没有**启动真实 OpenCode 实例，**没有**创建真实 Session，**没有**调用模型，**没有**读取凭据，**没有**盘点用户会话，**没有**读全局配置或注册 Desktop，**没有**碰旧账本。
- 本轮**没有** Git 暂存 / 提交 / push / stash / restore / reset / clean；工作区改动保持未提交状态。
- 本轮**没有**发布 / 部署 / 生产访问。
- 本报告**不**证明不存在其它缺陷；它只报告本轮授权范围内两个根因的修复与其证据。
- `.sop/**` 与 `docs/PROJECT_STATUS.md` 的写回**只登记事实**，不含验收 / 运行 / 例外签发。写回的文件：`.sop/docs/design.md`、`.sop/docs/risk.md`、`.sop/reviews/design.md`、`.sop/tasks.json`（任务卡 `B1-S1-L` 的 implementation / evidence / checklist / status_note / next_action）、`.sop/state.json`（仅重绑 `reviews.design.sha256` 与 `reviews.design.scope_sha256`）、`docs/PROJECT_STATUS.md`。

---

## 13. 交付与下一步

**交付物**：`docs/reviews/MAEF-run-02-preflight-gate-fix-result.md`（本文件）。

**下一步**：**一次交回独立复核**（复核对象：本轮 PF-01 / PF-02 修复的完整切片 + 受影响路径）。复核前请注意 §10 的「未运行 / 未观测」清单与 §11 的残余风险。

**本轮不自行运行 run-02**，等待负责人与独立复核的下一条指令。
