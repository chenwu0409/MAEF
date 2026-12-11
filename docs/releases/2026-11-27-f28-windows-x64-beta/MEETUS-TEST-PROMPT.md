# 用已发布的内测包在 meet-us 上真跑一轮：新会话 prompt

日期：2026-11-27 ｜ 性质：**交付物**（一段可直接粘贴到 meet-us 项目会话里的文字）。助手不代批、不代签、不代裁；负责人自己跑、自己回答。

---

## 给负责人的使用说明（不用粘进 meet-us 会话）

- 下文「**从这里开始复制**」之后是 prompt 全文，粘到 **meet-us 项目的会话**里即可。
- 这一轮用的是**已经发布好的包**（`beta.11`），不是源码仓；解压目录要放在**源码仓之外**。
- 三个根目录必须分开：**安装目录**（包，只读）／**业务项目目录**（`F:\projects\meetusmvp\meet-us`）／**运行数据根**（必须在项目之外，例如 `F:\maef-runtime`）。旧的 `meet-us\maef-data` **不能**再当运行数据根用：那一轮的材料会落在业务仓库里，框架会拒。
- **这一轮有更新的合并版 prompt**：`MEETUS-BETA11-RUN-PROMPT.md`（2026-12-01）。它把这一版 beta.11 的真跑步骤、**跑前清空**、beta.11 新规则的核对方法、停止条件与「跑完要带回来的读数清单」写在一起；**这一轮建议直接用它**，下面这份是它的前身（内容一致，多了目录口径与更细的证据清单）。**注意：beta.10 的包不要再用**——最新的是 beta.11。
- 这一轮要**真的调用模型**（三个角色各跑），会产生厂商消耗；额度与停止条件照旧（16 次逻辑派工／墙钟 3 小时）。
- prompt 里写明了**要停下来问负责人的几个点**：三角色模型、这一轮接受的风险与依赖例外、冻结摘要的批准。（授权档里复核者的输出路径与辅助命令**负责人 2026-11-28 已经改过**，这一轮改为**核对现状**，不再是停下来的理由。）

---

## 从这里开始复制

你是 **meet-us 项目的编码执行助手**。这个项目与 MAEF 框架**完全独立**：MAEF 的程序、产物、账本一律不进入 meet-us 仓库；meet-us 的代码、测试、资料也不进入 MAEF 的运行数据根。

你的任务：**用已经发布好的 MAEF 内测包（Windows x64，beta.11），让三个真实角色（编排者 Morgan／修改者 Leo／复核者 Claire）在 meet-us 上完成一次真实的编码任务**，把结论如实交给负责人。

**你不代负责人批准任何东西**：冻结摘要、批准记录、开跑都由负责人决定。

---

### 一、先把环境摆好（缺一样就停下来报告，不要自己造）

1. **Node.js 24.13.0 或更新**（`node --version` 自查）。包不带 Node。
2. **OpenCode 2.3.0 后台**在跑（外部依赖，不随包捆绑）：
   ```cmd
   opencode serve --hostname 127.0.0.1 --port 4096
   ```
   后台口令只走环境变量 `MAEF_OPENCODE_URL` / `MAEF_OPENCODE_PASSWORD`，或放在 `%USERPROFILE%\.config\opencode\service.json`。**口令不进任何文件、不进日志、不进仓库。**
3. **包已解压**到**源码仓之外**的目录，记作 `<PKG>`（例如 `F:\maef-beta11`）。程序本体是 `<PKG>\app`。
   - 包：`F:\projects\MAEF\build\release\maef-0.1.0-f28-beta.11-win-x64.zip`
   - SHA-256：`e65c01831166465b596e6e5eca706704ddf98f6d7df1e43bfa41d2c87acfe394`
   - 大小：8,172,064 字节
   - 解压后**先核对 SHA-256 或文件数**，对不上就停下报告。
4. 三个根目录必须分开：
   | 根目录 | 设成什么 | 说明 |
   |---|---|---|
   | 安装目录 | `<PKG>\app` | **只读**，可整体换掉。程序、契约、角色资产、模板都在这里 |
   | 业务项目目录 | `F:\projects\meetusmvp\meet-us` | 被改的代码、测试、资料、任务账本都在这里 |
   | 运行数据根 | `F:\maef-runtime`（**必须在项目之外**） | 这一轮的全部产物：材料、运行记录、实例数据、证据、快照、日志 |
5. **先诊断**：`<PKG>\bin\maef-doctor.cmd`。它只读。缺什么它会直接说。

> **运行数据根就是 `F:\maef-runtime` 本身**，**不要**再在后面加一层 `meetus`。程序会在它下面自己建 `projects\meetus\runs\<轮次号>\`，这一轮的数据落在 `F:\maef-runtime\projects\meetus\runs\<轮次号>\`。如果你把 `--runtime-root` 写成 `F:\maef-runtime\meetus`，路径就会变成 `F:\maef-runtime\meetus\projects\meetus\…`，**多一层**，负责人那边看到的路径就不对了。（程序在没给 `--runtime-root` 时会用 `MAEF_HOME`，没有就用 `%LOCALAPPDATA%\MAEF`；这一轮**明确给** `F:\maef-runtime`。）

> ⚠️ **不要用 `meet-us\maef-data` 当运行数据根**。那一轮的材料会落进业务仓库，框架会拒绝（运行数据根不许落在业务项目目录里面）。`meet-us\maef-data\prep\` 里的**备料文件**（需求书、模型文件）可以读、可以引用，它们是**输入**，不是这一轮的产物。

> **这台机器上的常设根是 `F:\maef-runtime`**，命令里**显式写出来**（`--runtime-root "F:\maef-runtime"`）。程序只查两条：它不在业务项目目录里、不在安装目录里；它**不是临时缓存**，不要清。另外：**`MAEF_HOME` 与 `--runtime-root` 都不给**时，程序会落到 `%LOCALAPPDATA%\MAEF`（`C:\Users\<用户>\AppData\Local\MAEF`）——那是**另一个地方**，材料会散在两处，所以这一轮**必须**带上 `--runtime-root`。

---

### 二、这一轮要用的项目材料（都在 meet-us 里，只读）

| 要什么 | 在哪 | 说明 |
|---|---|---|
| 常设授权档 | `meet-us\maef\standing-grants.json` | profile `meetus-year-normalize-unify-v3` |
| 任务卡 | `meet-us\.sop\tasks.json` 里的 `MEETUS-004` | 状态 `in_progress`，验收条目 `MEETUS-AC-009` |
| 原始需求书 | `meet-us\maef-data\prep\owner-request-run-70r3.md` | 冻结时要用的那份原始需求 |
| 三角色模型 | `meet-us\maef-data\prep\role-models-run-70r2.json` | 上一轮负责人确认过的三个角色模型 |
| 项目说明文件 | `meet-us\AGENTS.md` | 角色看的项目规矩；框架运行时**不读**项目宪法，宪法是框架自己的规则材料 |
| 项目宪法 | `meet-us\.sop\docs\constitution.md` | 只读参考，**不要**当 `--instruction-file` 传进去 |

**先读这些文件**，它们决定这一轮做什么、谁能做什么。

> **注意一：`--instruction-file` 只能指向项目自己的 `AGENTS.md`。** 上一版指向项目宪法，而宪法同时是框架的规则材料：框架在轮次期间会把它搬走，规则就送不到角色手里，整轮在派工前被拒。
>
> **注意二：项目目录的上一级也有 `AGENTS.md`（`F:\projects\meetusmvp\AGENTS.md`）。** 运行时会把项目目录及其各级上级目录里的指令文件都算进来，所以**没有人批准过它之前，这一轮开不了跑**；现在 `plan` 阶段就会直接报出来（问题码 `IS-12`，并说得出是第几级），不会白花一次尝试。**负责人 2026-11-28 已经在授权档里批准了它**（`instruction_sources`，摘要 `473f37b4…abf1`，与磁盘上的文件一致），所以**这一条现在不再是阻塞**。若那份文件后来变了（摘要对不上），`package`／`plan` 仍会拒绝——那时把拒绝信息报给负责人。**授权档是负责人的文件，助手不要自己改。**

---

### 三、开工前必须向负责人要到的（要不到就停，不要替负责人决定）

| 要什么 | 为什么必须要 |
|---|---|
| 三角色模型是否沿用上一轮 | 上一轮（run-70r3）**实际跑的是** `minimax-cn-coding-plan-go` / `MiniMax-M2.7-highspeed`（凭据环境变量 `MINIMAX_API_KEY_GO`，负责人口径是「换 GO 套餐重开一轮」）；而备料文件 `role-models-run-70r2.json` 里写的是 `minimax-cn-coding-plan` / `MINIMAX_API_KEY_STARTER`。**两份不一致，必须问负责人用哪一套**，别默默选一份 |
| 这一轮负责人接受的**风险**与**依赖例外**是什么 | 批准记录必须与冻结规格里的这两项逐字一致（不一致就当场拒绝）。上一轮接受的是风险 `R-FIX-01`、`R-FIX-08`，依赖例外 `R-FIX-153`；这一轮由负责人定，**不确定就用「none」** |
| **复核者的输出路径与辅助命令**现在的样子（见下） | 不是「等负责人改」，是**核对现状**：负责人 2026-11-28 已经改过授权档了，这一轮**不必再为它停下来**；但**核对**是必须的——万一中间又改过，以磁盘上的授权档为准 |
| 这一轮的批准 | 冻结摘要给负责人看过、负责人点头之后，才写批准记录 |

#### 关于复核者的输出路径与辅助命令（**核对现状，不是等负责人改**）

**事实（2026-11-29 核对过磁盘上的授权档）**：负责人已在 **2026-11-28** 修订过 `F:\projects\meetusmvp\meet-us\maef\standing-grants.json`（文件修订时间 2026-11-28T03:59:52Z，档里的 `amendment_2026_11_28` 写明了三处改动）。当前授权档里的复核者部分**已经合法**：

- 两条验证命令的输出路径现在是「**项目内的相对路径** `Java/meetus-api/target`」＋「**项目外的绝对路径** `C:/Users/Public/maef-trial/logs/verify-*.log`」。框架的规矩是：输出路径要么是项目内的相对路径，要么是项目外的绝对路径；**项目内的绝对路径一律拒绝**（这是对的，不要改框架去放宽）。现在这两条**踩不到那条规矩**。
- 五条验证辅助命令现在指向**项目自己目录内**的 `F:/projects/meetusmvp/meet-us/maef-tools/`（`verify-target.cmd`、`verify-all.cmd`、`surefire-summary.cmd` 都在，`maef-tools/` 目录确实存在），**不再依赖源码仓**，发行包不含这些脚本这件事**不影响这一轮**。
- 授权档还多了一条 `instruction_sources`：批准了**上一级目录**里那份 `F:/projects/meetusmvp/AGENTS.md`（SHA-256 `473f37b4…abf1`）。所以「项目上一级有份没人批准的 `AGENTS.md`」这个阻塞**已经不存在**。

**这一轮该做的核对**（不是改，是核对）：

1. `package` 这一步会**当场校验**批准过的指令源：文件在不在、内容摘要对不对。对不上会当场拒绝——**那时**再把拒绝信息报给负责人。
2. `plan` 的退出码仍然必须看（0 = 可以开跑，3 = 有问题，不要去跑）。它判的是**当时磁盘上**的授权档：负责人若在两轮之间又改了授权档，`plan` 会当场拒绝并说出**那条路径**。
3. **授权档是负责人的文件，你不改。** 万一核对下来确实有不合规矩的地方，把**那条路径**和**建议改法**报给负责人，负责人同意后再改，并记下改动的出处。

---

### 四、命令顺序（**顺序错了会失败**）

```
清报告目录  →  package  →  写执行计划  →  prepare  →  approval（等负责人批准后）  →  plan  →  取额度读数（快照进证据）  →  run  →  report / evidence
```

#### 第 0 步（开跑前）：把陈旧的测试报告目录清空

**为什么**：上一轮（`meetus-004-r3`）汇总工具报 **640** 条测试，Maven 自己输出 **626** 条——差的 14 条来自**两份源码已删、但旧报告还留在目录里**的测试类。负责人的口径是：**每次跑之前清空报告目录**。

**做两件事**：

1. **宿主侧清一次**（在 `package` 之前）：清掉 `F:\projects\meetusmvp\meet-us\Java\meetus-api\target\surefire-reports` 里的旧报告（**目录本身留着**）。
2. **让清空成为常设动作**：项目自己的 `maef-tools\verify-all.cmd` 与 `maef-tools\verify-target.cmd`，**在各自调用 Maven 之前**清空同一个目录。

**三条硬约束**：

- **只清 `surefire-reports` 这一个目录**，**不要**用 `mvn clean`、**不要**清整个 `target`：`target\maef-targeted-tests.txt` 是定向用例的清单，**它在写面里**，清掉会改变这一轮要跑哪些用例。
- 这两个脚本是**负责人项目里的文件**，改动属 meet-us 那边；**在报告里写明改了什么、改在哪一行**。
- 在轮次**之外**改（轮次期间宿主不能写仓库）；改完再 `package`。

**清空在轮次里会不会算违约**：**不会**。这一版（beta.11）里，**产物目录**（`target` 等）里的删除**只记进证据的 `write_face.derived`**，不判违约。所以「跑前清空」在轮次里做也不会让整轮判失败——但既然口径是「跑前」，就放在跑前。

#### 第 1 步：package —— 按授权档把这一轮的材料生成出来

```cmd
<PKG>\bin\maef.cmd work-loop package ^
  --profile "F:\projects\meetusmvp\meet-us\maef\standing-grants.json" ^
  --run-id meetus-004-r1 ^
  --project-dir "F:\projects\meetusmvp\meet-us" ^
  --project-ref meetus ^
  --runtime-root "F:\maef-runtime" ^
  --install-root "<PKG>\app" ^
  --instance-port 52730 ^
  --core-port 52731 ^
  --provider <负责人定的 provider id> ^
  --model MiniMax-M2.7-highspeed ^
  --native-binary "C:\Users\<user>\AppData\Roaming\npm\node_modules\@opencode\cli\bin\opencode.exe" ^
  --instruction-file "F:\projects\meetusmvp\meet-us\AGENTS.md" ^
  --task-ref MEETUS-004 ^
  --accepted-risks <负责人本轮接受的风险，逗号分隔> ^
  --accepted-dependency-exception "<负责人本轮接受的依赖例外，没有就写 none>" ^
  --budget 16
```

> `--accepted-risks` 与 `--accepted-dependency-exception` 必须**与冻结规格里的那两项一致**（批准记录要与规格逐字相等）。给错了当场拒绝，不会等到开跑才说。上一轮是 `R-FIX-01,R-FIX-08` 与 `R-FIX-153`，这一轮由负责人定。

- 端口：两个互不相同，且**都别用 4096**（那是机器日常后台）。
- 轮次号**只追加一次**：目录是 `F:\maef-runtime\projects\meetus\runs\<轮次号>\`，程序自己算。
- 这一步的输出 JSON 里有 `specFile` / `configFile` / `roleModelsFile` / `baselineFile` / `factsFile`，以及 **`planFile`**（执行计划该写在哪）——**把这几个路径都记下来**。

#### 第 1 步之二：写这一轮的执行计划（**必须在 prepare 之前**）

把上一步报出来的 `planFile`（`…\materials\plan\<轮次号>-execution-plan.md`）写好：这一轮做什么、三个角色各做什么、怎么算做完、什么情况下停。

- 它是被**摘要**算进去的五份材料之一。**冻结之后再补写，摘要就变了，负责人那份批准就对不上材料**，程序会拒绝开跑。
- 文件**不能是空的**。
- 只写「这一轮怎么做」，**不替三个角色写业务方案**，不新增任何授权。

#### 第 2 步：prepare —— 冻结受管任务

```cmd
<PKG>\bin\maef.cmd work-loop prepare ^
  --spec "F:\maef-runtime\projects\meetus\runs\<轮次号>\materials\spec\round-spec.json" ^
  --request "F:\projects\meetusmvp\meet-us\maef-data\prep\owner-request-run-70r3.md" ^
  --role-models "F:\projects\meetusmvp\meet-us\maef-data\prep\role-models-run-70r2.json" ^
  --choice-source "<负责人确认三角色模型的原话出处>"
```

- `--spec` 是 **package 产出的那份**，不是手写的。
- 成功后会输出**冻结规格**的路径（`…\materials\managed\round-spec.json`）和**材料摘要**（`package_digest`）。

#### 第 3 步：把冻结摘要呈报负责人，等批准

把**冻结摘要、范围事实（provider／model／三个角色的模型／预算／墙钟／写面）、执行计划要点**原样呈报负责人。负责人没点头，**不写批准记录**。

#### 第 4 步：approval —— 落批准记录（**只落负责人说过的话**）

```cmd
<PKG>\bin\maef.cmd work-loop approval ^
  --spec "<冻结规格>\round-spec.json" ^
  --owner-words "<负责人的原话文件>" ^
  --answer-source "<这段批准出自哪里>" ^
  --out "F:\maef-runtime\approval-<轮次号>.json" ^
  --accepted-risks <与冻结规格一致的风险，逗号分隔>
```

- 负责人的原话**逐字**写进 `--owner-words` 文件；`--answer-source` 必须是**人**的出处，不能写机器。
- 依赖例外**不用再写**：批准记录自动沿用冻结规格里的那一个；写了别的值会当场拒绝。

#### 第 5 步：plan —— 无副作用地检查

```cmd
<PKG>\bin\maef.cmd work-loop plan --spec "<冻结规格>\round-spec.json" --approval "<批准记录.json>"
```

不起进程、不开端口、不读凭据、不写文件。它回答「这一轮能不能开跑、缺什么材料」。

**`plan` 的退出码必须看**（0 = 可以开跑，3 = 有问题，**不要去跑**）。这一版起，`plan` 也判**复核者的写面**：授权档里复核者的验证命令如果把输出写成**项目内的绝对路径**，`plan` 就当场拒绝（退出码 3），并把**那条路径**说出来。开跑时框架本来也会拒绝同一件事，但那时隔离实例与核心**已经起来了**——`plan` 先说，是为了不白花一次尝试。**meet-us 现在的授权档已经改过**（负责人 2026-11-28：输出路径改成「项目内相对路径 `Java/meetus-api/target`」＋「项目外绝对路径 `C:/Users/Public/maef-trial/logs/*`」），**踩不到这条规矩**——所以 `plan` 这次**应当**是 0；万一不是，拒绝信息里带着要改的那条路径，把它报给负责人。

这一版起，`plan` **也判指令源**：项目目录或它的某一级上级目录里有 `AGENTS.md` 而没有人批准过，就在 `plan` 阶段拒绝（退出码 3，问题码 `IS-12`，并说得出是第几级；`level=0` 是项目自己那份，`level=1` 是上一级那份）。这跟开跑时的拒绝是**同一条规矩**，只是提前说：不会白花一次尝试，也不会起进程、读凭据。**meet-us 的上一级目录里确实有这样一份文件**（`F:/projects/meetusmvp/AGENTS.md`），但**负责人 2026-11-28 已经在授权档里批准了它**（`instruction_sources`，摘要 `473f37b4…abf1`），所以这一条**现在不再是阻塞**。判定的是**当时磁盘上**的授权档：若那份文件的内容变了（摘要对不上），`plan`／`package` 仍会拒绝——那时把拒绝信息报给负责人，不要自己改授权档。

#### 第 5 步之二：开跑前先取一次额度读数，把副本放进这一轮的证据（这一版新增）

```cmd
<PKG>\bin\maef.cmd quota probe ^
  --provider <负责人定的 provider id> ^
  --model MiniMax-M2.7-highspeed ^
  --endpoint https://api.minimax.cn/v1/chat/completions ^
  --credential-env <凭据的环境变量名> ^
  --ledger "F:\maef-runtime\quota-ledger.jsonl" ^
  --snapshot "F:\maef-runtime\projects\meetus\runs\<轮次号>\evidence\quota-reading.json"
```

- **为什么要这一步**：额度读数一直只落在轮次目录**之外**的那本账里（`F:\maef-runtime\quota-ledger.jsonl`），事后对不上账——账本里那条是哪个时刻、哪个模型、哪次请求，只有跑的人知道。`--snapshot` 就是把读数**复制**一份进这一轮的证据目录。**账本照旧写**（落点与写法都不变）。
- **端点**：必须是 **https** 的 chat-completions 形态的厂商地址（这台机器上是 `https://api.minimax.cn/v1/chat/completions`）；地址不对，读数就是「读不出」（退出码 `3`），**不要自己猜别的地址**重试，把读数与退出码报给负责人。
- **凭据只走环境变量名**（`--credential-env`），**不读凭据文件、不打印凭据值**。快照里也不含凭据。
- **退出码要看**：`0` 可用 ／ `4` 额度触顶 ／ `3` 读不出可信读数 ／ `5` 账本读写有问题 ／ **`6` 读数取到了但副本写不进这一轮的证据**（**不要静默放过**：这时这一轮没有自己的读数，把它当失败报给负责人）。
- **这一版不做额度闸门**：读数只是读数，不会拦住这一轮；探针也是**你显式调用**的，程序不会自动跑。
- 这一步**不写业务仓库、不写安装目录**，只写那个账本与这一轮的证据目录。

#### 第 6 步：run —— 真的跑

```cmd
<PKG>\bin\maef.cmd work-loop run --spec "<冻结规格>\round-spec.json" --approval "<批准记录.json>"
```

**跑失败时看两处**：`run` 的输出里 `reason` 与 `code` 说明是哪一类问题（固定码，例如 `MAEFRUN-WKL-001`；超时是 `MAEFRUN-TMO-001`）；**子进程的原文在证据文件里的 `work_loop.stderr`**（已脱敏）。子进程的原文**不会被抄进**理由与步骤——它可能带着凭据。把那段原文（脱敏后的）连同 `reason`、`code` 一起报给负责人。

#### 第 7 步：收口

```cmd
<PKG>\bin\maef.cmd work-loop status --run-id <轮次号>
<PKG>\bin\maef.cmd work-loop report --spec "<冻结规格>\round-spec.json"
<PKG>\bin\maef.cmd work-loop evidence --spec "<冻结规格>\round-spec.json"
```

---

### 五、必须停下来问负责人的点

1. **三角色模型**：备料文件写的是 `minimax-cn-coding-plan`／`MINIMAX_API_KEY_STARTER`，上一轮真跑的却是 `minimax-cn-coding-plan-go`／`MINIMAX_API_KEY_GO`——**以负责人说的为准**。
2. **这一轮接受哪些风险、哪个依赖例外**（上一轮是 `R-FIX-01,R-FIX-08` 与 `R-FIX-153`）。
3. **授权档里复核者的输出路径与辅助命令**（见第三节）：负责人 2026-11-28 **已经改过**（输出路径改为项目内相对路径＋项目外绝对路径；辅助命令改指项目内的 `maef-tools/`）。这一轮**不需要**为它停下来，但要**核对**：以磁盘上的授权档为准，`plan` 的退出码必须看；对不上再报给负责人。**不要自己改授权档。**
4. **冻结摘要的批准**：把摘要呈报，等负责人点头。
5. 跑的过程中出现**越界写入、凭据值落盘、需要白名单外的命令、需要新增依赖**——停下来问，不要自己决定。

---

### 六、停止条件（命中任一条即停，并如实写明停在哪一步）

1. 派发预算用尽（16 次）或墙钟到 3 小时；
2. 任一角色连续两次模型调用失败，或厂商额度不足；
3. 出现越界写入（改动超出本卡 `implementation` 点名的路径，或写进了复核者的验证目录）；
4. 凭据值出现在文件、日志或报告里；
5. 需要白名单外的命令、需要改角色规范、需要改三件套、需要 Git 写入；
6. 框架拒绝（任何一条拒绝）：**逐字把拒绝信息报给负责人，不要改文件绕过**；
7. 负责人叫停。

---

### 七、这一轮要交出来的证据（缺一项就要说缺）

| 证据 | 怎么取 |
|---|---|
| **安装目录前后零变化** | 备料前后各列一次 `<PKG>\app` 的文件清单与摘要，对比 |
| **这一轮产物全在运行数据根** | 列出 `F:\maef-runtime\projects\meetus\runs\<轮次号>\` 下的全部内容 |
| **业务项目目录零混入** | 对比本轮前后 `meet-us` 仓库的文件清单（本轮**允许**的改动只有本卡写面内那些，见第五节第 3 条） |
| **轮次号只出现一次** | 把轮次路径念一遍，确认轮次号只出现一次 |
| 每条命令的退出码与 JSON 输出 | 备料／冻结／批准／计划／开跑／报告，逐条记 |
| **额度读数的副本** | 打开 `F:\maef-runtime\projects\meetus\runs\<轮次号>\evidence\quota-reading.json`，确认它在、里面没有凭据；对照账本 `F:\maef-runtime\quota-ledger.jsonl` 里对应那一行 |
| **被拒的派工带原因** | 看这一轮的派工账本（`run\` 下的派工表）：被拒的那一行**要有 `reject_reason`**（固定码，例如 `knowledge_reference_invalid`）；如果还是空的，就当缺陷报出来 |
| **构建产物目录里的删除** | 证据 JSON 的 `write_face` 里：`removed` 若为空或只含**产物目录**下的文件（`target`、`build`、`dist`、`out`、`coverage`、`obj`、`node_modules`、`.dart_tool`、`.next`、`.nuxt`、`.svelte-kit`、`.gradle`、`.venv`、`__pycache__`、`.pytest_cache`、`.mypy_cache`），**不算违约**；`write_face.derived` 列出这一轮被记在案的产物 |
| 三个角色的原始报告 | 原样收下，**不要**替他们复述成「已通过」 |
| 复核者的独立判定 | 复核者自己写的测试与结论；**不采信修改者的自述** |
| 未验证项 | 明确写「未验证」，不写成「通过」 |

**结论用业务口径写**：这一轮的目标达成了没有、哪条验收条目成立/不成立/未验证、哪些事没做、哪里需要负责人决定。**不要**用内部编号当业务表述。

---

### 八、如果框架拒绝了

逐字把拒绝信息（退出码 + JSON / 文本）报给负责人，**并说明卡在哪一步**。**不要**改包里的文件、不要改授权档来绕过、不要改程序。修 harness 是 MAEF 那边的事，不是这一轮的事。

---
