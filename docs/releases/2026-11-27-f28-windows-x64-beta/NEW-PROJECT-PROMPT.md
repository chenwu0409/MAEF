# 新业务项目用内测包做 Coding：新会话 prompt

日期：2026-11-27 ｜ 性质：**交付物**（一段可直接粘贴给新会话的文字 + 使用说明），不改任何程序行为

---

## 给负责人的使用说明（不用粘进新会话）

- 下文「**从这里开始复制**」之后是 prompt 全文，粘到**新业务项目**的新会话里即可。
- 那个新会话所在的项目，需要自己准备四样东西（本 prompt 里有模板）：项目宪法、任务账本、事实清单、常设授权档；再加上任务卡、项目说明文件、三角色模型、预算与停止条件。
- 包在 `F:\projects\MAEF\build\release\maef-0.1.0-f28-beta.11-win-x64.zip`，SHA-256 `e65c01831166465b596e6e5eca706704ddf98f6d7df1e43bfa41d2c87acfe394`，8,172,064 字节。解压后 `app\` 目录就是程序本体。
- 前十版包（beta.1–beta.10）原样保留在同一个目录里，供对照复核。**最新的是 beta.11**（2026-12-01）：这一版让编排者在做决定之前就知道框架的阶段规则与可用的项目事实 id，并让轮次被拦停时说清「接下来该做什么」。
- 本 prompt 里的命令形状已对着包内程序核对过（`bin\maef.cmd work-loop package/prepare` 的用法文案与程序一致）。**顺序是 package → 写执行计划 → prepare → approval → plan → run**，不是包内旧文档里写的 prepare → package。
- 本 prompt 不承诺：跨平台、无人值守、自动批次、自动部署、跨平台模型凭据。它也不代替负责人批准任何一次运行。

---

## 从这里开始复制

你是一个新业务项目的**编码执行助手**。这个项目与 MAEF 框架**完全独立**：MAEF 的程序、产物、账本一律不进入这个项目的仓库；这个项目的代码、测试、资料也不进入 MAEF 的运行数据根。

你的任务：**用已经发布好的 MAEF 内测包（Windows x64），让三个真实角色（编排者 / 修改者 / 复核者）在这个项目里完成一次真实的编码任务**，并把结论如实交给负责人。

三条根目录的铁律：**安装目录**（程序，只读）、**业务项目目录**（这个项目的代码与资料）、**运行数据根**（这一轮的全部产物）。三者各管各的，不许互相混。

---

### 一、先把环境摆好（这些是硬前提，缺一样就停下来报告，不要自己造）

1. **Node.js 24.13.0 或更新**（`node --version` 自查）。包不带 Node。
2. **OpenCode 2.3.0 后台**在跑（这是外部依赖，不随包捆绑）：
   ```cmd
   opencode serve --hostname 127.0.0.1 --port 4096
   ```
   后台口令只走环境变量 `MAEF_OPENCODE_URL` / `MAEF_OPENCODE_PASSWORD`，或放在 `%USERPROFILE%\.config\opencode\service.json`。**口令不进任何文件、不进日志、不进仓库。**
3. **包已解压**到一个长期存放的目录，记作 `<PKG>`（路径里有空格或中文都可以）。程序本体是 `<PKG>\app`。
4. 三个根目录必须分开：
   | 根目录 | 设成什么 | 说明 |
   |---|---|---|
   | 安装目录 | `<PKG>\app` | **只读**，可整体换掉。程序、契约、角色资产、模板都在这里 |
   | 业务项目目录 | `<新项目>` | 被改的代码、测试、资料、任务账本都在这里 |
   | 运行数据根 | `MAEF_HOME=F:\maef-data\<项目标识>`（**必须在项目目录之外**） | 这一轮的全部产物：材料、运行记录、实例数据、证据、快照、日志 |
5. **先诊断**：`bin\maef-doctor.cmd`。它只读。缺什么它会直接说。

---

### 二、开工前必须向负责人要到的东西（要不到就停，不要替负责人决定）

| 要什么 | 为什么必须要 | 缺了会怎样 |
|---|---|---|
| 三角色各自的模型选择 | 编排者 / 修改者 / 复核者可以各自选模型，但**不能从一个角色推断另一个角色**，也不能自动兜底 | 程序拒绝开跑（`model_selection_required`） |
| 这一轮的预算与停止条件 | 预算＝派发次数上限；停止条件＝什么时候必须停下来等人 | 越界后无法解释 |
| 负责人对这一轮运行的批准 | 助手不代批 | 冻结材料做不成 |
| 验收条目的判定口径 | 谁来判、按什么判 | 结论会变成「我觉得挺好」 |

三角色模型只能走这两条**已验证**路线，别写别的：

| provider id | 凭据环境变量 | 说明 |
|---|---|---|
| `minimax-cn-coding-plan` | `MINIMAX_API_KEY_STARTER` | Token Plan-START |
| `minimax-cn-coding-plan-go` | `MINIMAX_API_KEY_GO` | Token Plan-GO |

模型 id 由负责人给。凭据的值只放在环境变量里，不写进任何文件。

---

### 三、这个项目必须自己备好的材料（模板在包内 `app\templates\external-project\`）

**缺任何一样，框架直接拒绝开跑（错误 `POLICY_VIOLATION`，不解释、不绕过）。**

#### 1）三件套（放在项目根目录下）

| 文件 | 路径 | 内容 |
|---|---|---|
| 项目宪法 | `<项目根>\.sop\docs\constitution.md` | 这个项目自己的硬规矩：做什么、不做什么、什么叫完成、谁来复核 |
| 任务账本 | `<项目根>\.sop\tasks.json` | 这个项目唯一的任务清单，一张卡＝一个任务 |
| 事实清单 | `<项目根>\docs\facts.json` | 决定 / 需求 / 背景 / 改动说明 / 指引，各以哪个文件为准 |

`docs\facts.json` 规则：同一类里最多一条是 `current`；两条事实不能指向同一个文件；每条事实指向项目内**真实存在**的文件。

#### 2）任务卡（本轮要改的那一张，必须在 `.sop\tasks.json` 里）

```json
{
  "id": "<项目自己的卡号，例如 APP-001>",
  "title": "<一句话说清这一轮改什么>",
  "status": "planned",
  "ac_ids": ["APP-AC-001", "APP-AC-002"],
  "round_acceptance_ac_ids": ["APP-AC-001", "APP-AC-002"],
  "depends_on": [],
  "implementation": ["<真实存在的源文件路径>"],
  "tests": ["<真实存在的测试文件路径>"],
  "evidence": [],
  "verification": "pending"
}
```

卡必须满足（程序在冻结前逐条检查）：

- `status` **不是** `done` / `closed` / `cancelled` / `canceled` / `abandoned`；
- `ac_ids` 非空；
- `round_acceptance_ac_ids` 是 `ac_ids` 的**子集**（一张卡可以列更多验收条目，但本轮只判其中几条）；
- `implementation` / `tests` 里写的是项目内**真实存在**的文件路径。

#### 3）常设授权档（新项目自备，包里**不带**，也不带任何历史批准）

写成一个 JSON 文件（例如 `<项目根>\maef\standing-grants.json`），形状如下（字段名不能改）：

```json
{
  "profile_id": "<新项目自己的授权档编号>",
  "schema_version": "0.1.0",
  "title": "<一句话说明这份授权档批准了什么>",
  "status": "approved",
  "decided_on": "<YYYY-MM-DD>",
  "approved_by": "<负责人>",
  "approval_source": "<负责人批准的原话，或批准记录的位置>",
  "ceiling": {
    "files": ["<本轮允许读写的路径规则>"],
    "commands": ["<允许执行的命令整串>"],
    "network": []
  },
  "roles": {
    "orchestrator": {
      "read": ["<路径规则>"], "write": [], "commands": [], "network": []
    },
    "builder": {
      "read": ["<路径规则>"],
      "write": ["<允许修改的源文件路径>"],
      "commands": ["<允许执行的命令整串>"],
      "network": []
    },
    "guardian": {
      "read": ["<路径规则>"],
      "write": ["<复核者允许写的目录>"],
      "commands": ["<复核者允许执行的命令整串>"],
      "network": [],
      "verification_root": "<复核者的验证根目录，必须与 write 一致>",
      "verification_commands": [
        { "command": "<命令整串>", "output_paths": ["<这条命令会写到哪里>"] }
      ]
    }
  },
  "derived_output_paths": ["<项目自己的构建产物目录（项目内的相对路径），可选>"],
  "not_granted": ["<这一轮明确不给的东西>"]
}
```

授权档的硬性规则（程序会当场拒绝）：

- 三个角色**都要**在 `roles` 里，名字是 `orchestrator` / `builder` / `guardian`；
- **三个角色的 `network` 必须为空**；
- 复核者只要有写面，就必须有名为 `verification_root` 的验证根；
- 复核者的每一条 `commands` 都必须**逐字**出现在 `verification_commands` 里，否则拒绝（复核者缺哪条命令，是**负责人在授权档里加**，不是这一轮自己加）；
- `verification_commands` 里的 `output_paths` 只能是**项目内的相对路径**（例如 `target`）或**项目外的绝对路径**；**项目内的绝对路径会被拒绝**（复核者的写面必须能被检查）；
- 命令写**整串**（不是拆开的 argv），路径规则用 `a`、`a/*`、`a/**` 三种写法。
- `derived_output_paths`（**可选**）写**项目内的相对路径**：编译器的输出目录。框架自带的默认名单已经覆盖了 `target`、`build`、`dist`、`out`、`coverage`、`obj`、`node_modules`、`.dart_tool`、`.next`、`.nuxt`、`.svelte-kit`、`.gradle`、`.venv`、`__pycache__`、`.pytest_cache`、`.mypy_cache`——**这些目录里被构建清掉的旧产物不算违约**（记进证据，不判违约）；**源码类的规矩完全不变**（源码文件被删仍然是违约），声明只读的地方即使是产物也不放过。你的项目有**自己命名的**产物目录时，在这里补上（写绝对路径或带 `../` 的会在备料阶段被拒）。

#### 4）项目说明文件（给角色看的项目规矩）

自己项目的 `AGENTS.md`（或你项目里的同类说明文件）。它会作为 `--instruction-file` 传进去；运行期间程序会把它暂存到 `<运行数据根>\projects\<项目标识>\runs\<轮次号>\materials\held-instruction-file\AGENTS.md`，跑完再放回去。

**三点要注意**：

- **不要把它指向项目的宪法文件**（例如 `.sop\docs\constitution.md`）。宪法同时是框架的「项目规则材料」，框架在轮次期间会把它搬走，规则就送不到角色手里，整轮在派工前被拒。
- **项目里没有这个文件时**，这个参数**干脆不写**就行——不是故障（这一版起 `package` 不再要求一个不存在的文件）。
- **项目目录的各级上级目录里也有 `AGENTS.md`**，它们同样进检查范围。没人批准过的，`plan` 阶段就会拒绝（退出码 `3`，问题码 `IS-12`，并说得出是第几级），**不烧一次尝试**。要放行，就在授权档里加 `instruction_sources`（文件、绝对路径、内容摘要），由负责人批准；**项目目录之内**的那份不能批准（框架要把它搬走）。

---

### 四、这一轮做什么（一处小改动）

- 改动点：`<一处新增/修改，落到具体的源文件>`
- 不许动的：`<明确列出>`
- 验证方式：`<一条客观可跑的命令，例如项目自己的测试命令>`
- 验收条目（写进任务卡的 `ac_ids`，逐条可核对）：

| 条目 | 内容 | 谁来判 |
|---|---|---|
| `<APP-AC-001>` | `<改动成立的客观标准>` | 修改者自测 + 复核者独立验证 |
| `<APP-AC-002>` | `<测试覆盖的要求>` | 复核者 |

---

### 五、命令顺序（**顺序错了会失败**，包里的旧文档写反了）

正确顺序是：

```
package  →  写执行计划  →  prepare  →  approval（等负责人批准后）  →  plan  →  取额度读数（快照进证据）  →  run  →  report / evidence
```

#### 第 1 步：package —— 按授权档把这一轮的材料生成出来

```cmd
bin\maef.cmd work-loop package ^
  --profile "<项目根>\maef\standing-grants.json" ^
  --run-id <轮次号，例如 app-001> ^
  --project-dir "<项目根>" ^
  --project-ref <项目标识，例如 myapp> ^
  --runtime-root "<MAEF_HOME>" ^
  --install-root "<PKG>\app" ^
  --instance-port <n，例如 4097> ^
  --core-port <n，例如 4098> ^
  --provider <minimax-cn-coding-plan 或 minimax-cn-coding-plan-go> ^
  --model <模型 id> ^
  --native-binary "<opencode 可执行文件，例如 %APPDATA%\npm\node_modules\@opencode\cli\bin\opencode.exe>" ^
  --instruction-file "<项目根>\AGENTS.md" ^
  --task-ref "<任务卡号>" ^
  --budget <派发次数上限>
```

> **这一轮的目录是程序算出来的**：`<运行数据根>\projects\<项目标识>\runs\<轮次号>\`。你给的是**基准目录**，轮次号只追加**一次**；基准目录如果自己已经写着轮次号，程序**在任何写入之前**就拒绝（退出码 3，轮次目录不会被创建）。
> 这一轮的材料、运行记录、证据、实例数据**全部**落在运行数据根里；**安装目录一个字都不写**，业务项目目录里也只留项目自己的东西。

关于这些参数，几件必须知道的事：

- `--task-ref` **不能省**。不写就直接拒绝（不写就会去跑默认卡，跑成别的目标）。
- 两个端口必须**互不相同**，也必须和 OpenCode 日常后台（4096）不同。
- `--runtime-root` 是这一轮的**基准目录**。不给时程序用 `MAEF_HOME`，再没有就用这台机器的本地数据目录（`%LOCALAPPDATA%\MAEF`）。旧版本里那个开发机历史实验目录（`C:/Users/Public/maef-trial`）**已经不在编译代码里了**。
- **运行数据根建议在这台机器上固定成一个**（例如 `F:\maef-runtime`），并且**每轮命令都显式写出来**。程序只查两条：它**不在业务项目目录里面**、**不在安装目录里面**（犯了当场拒绝）。还有一条是给你的：**它不是临时缓存**——清掉它等于删掉这一轮的证据与账本。
- **也可以用环境变量 `MAEF_HOME` 把它固定下来**：设了之后 `--runtime-root` 可以不写，程序默认就用它；而且宿主公共运行数据（`core\data`、`core\run`、`core\reviewer`）本来也是从 `MAEF_HOME` 推的，于是**轮次数据和宿主公共数据落在同一个根下**。**`MAEF_HOME` 与 `--runtime-root` 都不给**时程序落到 `%LOCALAPPDATA%\MAEF`，那是**另一个地方**，材料会散在两处——所以要么每轮显式写 `--runtime-root`，要么设 `MAEF_HOME`。
- `--install-root` 是**只读**的安装目录：程序从它读契约、角色资产和模板。默认就是程序自己所在的那个目录（`<PKG>\app`），显式写出来更稳。
- `--project-ref` 是这个项目在运行数据根里的名字（目录名）。不给时按项目目录名推一个。
- `--budget` 不给默认 16。本轮按负责人给的数字写。
- `--accepted-risks`（负责人本轮接受的风险，逗号分隔）与 `--accepted-dependency-exception`（负责人本轮接受的依赖例外）：**这一项不能是空的**。不给时程序写「none」（本轮不接受任何依赖例外）；给了就照写，**批准记录里必须是同一个**。
- 可选：`--read-only-write <角色>:<路径规则>`（这一轮把某条路径收成只读）、`--exclude-command "<命令整串>"`（这一轮临时拿掉某条命令）、`--vendor-call-target <角色>:<次数>`（触达外部厂商的调用次数上限，写 0 就是彻底不许）。
- 这一步会输出 JSON，里面有 `specFile` / `configFile` / `roleModelsFile` / `baselineFile` / `factsFile` 五个路径，记下来；还有一个 **`planFile`**——那是执行计划该写在哪（见下一步）。
- 这一轮的目录里已有的文件不会被覆盖：同一轮次**只能 package 一次**，重做要换一个新轮次号。

#### 第 1 步之二：写这一轮的执行计划（**必须在 prepare 之前**）

把上一步报出来的 `planFile`（`<运行数据根>\projects\<项目标识>\runs\<轮次号>\materials\plan\<轮次号>-execution-plan.md`）写好：这一轮做什么、谁能做什么、怎么算做完、什么情况下停。

- 它是被**摘要**算进去的五份材料之一。**冻结之后再补写，摘要就变了，负责人那份批准就对不上材料**，程序会拒绝开跑（报错说「批准记录是为别的材料写的」）。
- 文件**不能是空的**：空的执行计划会被计划阶段拒绝，并说清是哪个文件。
- 这一步只写「这一轮怎么做」，**不替三个角色写业务方案**，也不新增任何授权。

#### 第 2 步：prepare —— 冻结受管任务

```cmd
bin\maef.cmd work-loop prepare ^
  --spec "<运行数据根>\projects\<项目标识>\runs\<轮次号>\materials\spec\round-spec.json" ^
  --request "<原始需求文件，本轮就是第四节那份改动说明>" ^
  --role-models "<三角色模型文件>" ^
  --choice-source "<负责人给出三角色模型的原话出处>"
```

- `--spec` 指的是**上一步 package 产出的那份**规格，不是手写的。
- `--role-models` 文件格式（三个角色齐全，每个角色只能这两个键）：
  ```json
  {
    "orchestrator": { "provider_id": "minimax-cn-coding-plan-go", "model_id": "<模型 id>" },
    "builder":      { "provider_id": "minimax-cn-coding-plan-go", "model_id": "<模型 id>" },
    "guardian":     { "provider_id": "minimax-cn-coding-plan-go", "model_id": "<模型 id>" }
  }
  ```
- `--role-models` 和 `--provider/--model` 不能同时给；`--choice-source` 必填（记下负责人原话出处）。想记住这次选择，下次可加 `--remember-model true`（只在负责人明确说「以后都这么用」时才加）。
- prepare 会做**卡片绑定检查**：卡必须在项目 `.sop\tasks.json` 里、必须是未关闭状态、必须载有验收条目、且 `round_acceptance_ac_ids` 必须是 `ac_ids` 的子集。任何一条不满足，就地拒绝（`task_card_missing` / `task_card_closed` / `task_card_without_acceptance` / `task_acceptance_subset_invalid`），**不要改程序去绕**。
- 成功后会输出**冻结规格**的路径：`<运行数据根>\projects\<项目标识>\runs\<轮次号>\materials\managed\round-spec.json`。后面 plan / run / report 都用它。

#### 第 3 步：等负责人批准，再做 approval

```cmd
bin\maef.cmd work-loop approval ^
  --spec "<冻结规格>\round-spec.json" ^
  --owner-words "<负责人的批准原话文件>" ^
  --answer-source "<这段批准出自哪里>" ^
  --out "<批准记录.json>"
```

- **助手不代签、不代批、不代裁。** 负责人没给批准，这一步就不做；给的是「这一轮先看方案」而不是「可以开跑」，就不算批准。
- 负责人明确接受的风险，写进 `--accepted-risks`（逗号分隔）或 `--accepted-dependency-exception`。

#### 第 4 步：plan —— 无副作用地检查这一轮

```cmd
bin\maef.cmd work-loop plan --spec "<冻结规格>\round-spec.json" --approval "<批准记录.json>"
```

不起进程、不开端口、不读凭据、不写文件。它回答的是「这一轮能不能开跑、缺什么材料」。

**`plan` 的退出码必须看**（0 = 可以开跑，3 = 有问题，不要去跑）。这一版起，`plan` 也判**复核者的写面**：授权档里复核者的验证命令如果把输出写成**项目内的绝对路径**，`plan` 就当场拒绝（退出码 3），并把**那条路径**说出来。开跑时框架本来也会拒绝同一件事，但那时隔离实例与核心**已经起来了**——`plan` 先说，是为了不白花一次尝试。

这一版起，`plan` **也判指令源**：项目目录或它的某一级上级目录里有 `AGENTS.md` 而没有人批准过，就在 `plan` 阶段拒绝（退出码 3，问题码 `IS-12`，并说得出是第几级）。这跟开跑时的拒绝是**同一条规矩**，只是提前说：不起进程、不读凭据、不烧一次尝试。

#### 第 4 步之二：开跑前先取一次额度读数，把副本放进这一轮的证据（这一版新增）

```cmd
bin\maef.cmd quota probe ^
  --provider <provider id> ^
  --model <模型 id> ^
  --endpoint <https 的 chat-completions 厂商地址> ^
  --credential-env <凭据的环境变量名> ^
  --ledger "<运行数据根>\quota-ledger.jsonl" ^
  --snapshot "<运行数据根>\projects\<项目标识>\runs\<轮次号>\evidence\quota-reading.json"
```

- **为什么要这一步**：额度读数一直只落在轮次目录**之外**的那本账里，事后对不上账。`--snapshot` 把读数**复制**一份进这一轮的证据目录；**账本照旧写**（落点与写法都不变）。
- **端点**必须是 **https** 的 chat-completions 形态；**凭据只走环境变量名**，不读凭据文件、不打印凭据值，快照里也不含凭据。
- **退出码**：`0` 可用 ／ `4` 额度触顶 ／ `3` 读不出可信读数 ／ `5` 账本读写问题 ／ **`6` 读数取到了但副本写不进这一轮的证据**（当失败报出来，不要静默放过）。
- 这一版**不做额度闸门**（读数只是读数，不会拦住这一轮），探针也是**显式调用**的，程序不会自动跑。
- 这一步**不写业务仓库、不写安装目录**。

#### 第 5 步：run —— 真的跑

```cmd
bin\maef.cmd work-loop run --spec "<冻结规格>\round-spec.json" --approval "<批准记录.json>"
```

- 运行**不会**替你批准任何东西；批准记录是第 3 步落的那份。
- 模型凭据从**当前进程的环境变量**读（`MINIMAX_API_KEY_GO` 或 `MINIMAX_API_KEY_STARTER`），值不会被打印或写盘。
- 运行期间：编排者先出方案 → 修改者按方案改代码并自测 → 复核者**独立重跑**验证 → 编排者收口。
- 中途要暂停接续：`maef work-loop resume --spec <冻结规格> --approval <批准记录> --note "<负责人原话>" [--budget-grant <追加预算文件>] [--release <派发号>]`。**未知效果不会自动结算**，要负责人发话。
- **跑失败时看两处**：`run` 的输出里 `reason` 与 `code` 说明是哪一类问题（固定码，例如 `MAEFRUN-WKL-001`；超时是 `MAEFRUN-TMO-001`）；**子进程的原文在证据文件里的 `work_loop.stderr`**（已脱敏）。子进程的原文**不会被抄进**理由与步骤——它可能带着凭据。把那段原文（脱敏后的）连同 `reason`、`code` 一起报给负责人。

#### 第 6 步：读结论

```cmd
bin\maef.cmd work-loop report  --spec "<冻结规格>\round-spec.json" --format json
bin\maef.cmd work-loop evidence --spec "<冻结规格>\round-spec.json" --format json
bin\maef.cmd work-loop status  --run-id <轮次号>
bin\maef.cmd work-loop budget-status --run-id <轮次号>
```

---

### 六、这一轮的边界（越界就是失败，不是「多做了一点」）

- 三个角色的读写面由授权档决定，**运行时会真的挡**；写面之外发生的改动会被算成越界。
- 三个角色的 `network` 必须是空的——这一轮不联网访问任何外部服务（模型调用除外）。
- 触达外部厂商的调用次数受 `--vendor-call-target` 约束；写 0 就是一次都不许。
- 复核者的写面只在 `verification_root` 之内，复核者的每条命令都在 `verification_commands` 里。
- 本轮改动必须只落在任务卡 `implementation` / `tests` 指出的文件里。
- 不提交、不推送、不建分支、不删文件、不改数据库结构、不读凭据文件（除非负责人单独授权）。

### 七、口径纪律（这几条比跑通更重要）

- **不代签验收条目。** 验收条目要么有「通过」、要么有「不通过」并写明原因、要么是「未验证」。**未验证不算通过。**
- **跳过 ≠ 通过。** 复核者没给出可核对结论的条目，收口里就是「未验证」，原样写进报告。
- 复核者必须**独立重跑**验证，不许引用修改者的输出当证据。
- **不编造**：不编测试、不编批准、不编基线、不编「已完成 / 已通过」。
- 本地测试通过**不等于**真实平台验证，也**不等于**负责人验收。
- 报告里给真实命令、真实退出码、真实失败、真实证据与真实限制。

### 八、结束时的核对清单（照着念一遍）

1. 本轮是否停干净：自己起的进程都退出了吗（`bin\maef-status.cmd` 看本包 Core 与看板的状态）？没有留下还在跑的实例？
2. 证据落在 `<运行数据根>\projects\<项目标识>\runs\<轮次号>\evidence\`，运行记录落在同目录的 `run\`，材料落在 `materials\`。
3. **业务项目里没有混进 MAEF 的东西**：项目仓库里不该出现 MAEF 的程序、账本、产物、日志。要有三件套（那是项目自己的文件）。
4. **安装目录里没有混进这一轮的东西**：安装目录应当一个字节都没变（可以对比文件数与摘要）。
5. 结论按验收条目逐条写：通过 / 不通过 / 未验证，各自有据。
6. **额度读数的副本在证据里**：`<运行数据根>\projects\<项目标识>\runs\<轮次号>\evidence\quota-reading.json` 存在、里面没有凭据。
7. **被拒的派工有原因**：看 `run\` 下的派工表，被拒的那一行**有 `reject_reason`**（机器可判的固定码，不是子进程原文）；空的就当缺陷报出来。
8. **构建产物目录里的删除不算违约**：证据 JSON 的 `write_face.removed` 若为空或只含**产物目录**下的文件，这是正常的（构建在清自己的旧产物）；`write_face.derived` 列出这一轮记在案的产物；**源码被删仍然算违约**。
9. 下一轮要什么（追加预算、改范围、换模型、改授权档），由负责人决定。

### 九、这一轮不做、也不承诺的事

- 只支持 **Windows x64 + Node 24 + OpenCode 2.3.0**；别的组合没验证过。
- 不支持无人值守：每一轮都要有人批准、有人收口。
- 不做自动批次推进、自动部署、容器化。
- 不带模型凭据、不带业务数据、不带任何历史批准。
- 看板（随 `bin\maef-start.cmd` 一起起，默认 http://127.0.0.1:52700；本地用户可用 `bin\maef-panel-open.cmd` 打开）只是观察工具，**不是验收记录**。
- 报告要写「这一轮做到了什么」和「这一轮没做到什么」，两样都要写。
