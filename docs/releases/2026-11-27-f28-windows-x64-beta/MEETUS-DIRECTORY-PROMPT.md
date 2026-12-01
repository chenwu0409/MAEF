# 目录安排口径 prompt：在 meet-us 上按当前的三根目录跑一次

日期：2026-11-28 ｜ 性质：**交付物**（一段可直接粘贴到 meet-us 项目会话里的文字）。助手不代批、不代签、不代裁；负责人自己跑、自己回答。

---

## 给负责人的使用说明（不用粘进 meet-us 会话）

- 这一段专门**锁定目录口径**：三个根目录各是哪、每样东西落在哪、哪些目录是空的别去找、哪些是越界。
- 完整流程、证据清单、停止条件在同目录的 `MEETUS-TEST-PROMPT.md`；**这一段可以单独贴**（命令顺序与要点都写全了），也可以**贴在完整 prompt 前面**，用来先定住目录。
- **这一轮有更新的合并版 prompt**：`MEETUS-BETA11-RUN-PROMPT.md`（2026-12-01）——它把 beta.11 的真跑步骤、**跑前清空**、beta.11 新规则的核对方法与停止条件写在一起；**这一轮建议直接用它**，下面这份是它的前身（专门锁目录口径，可以单独贴，也可以贴在合并版前面）。**注意：beta.10 的包不要再用**——最新的是 beta.11。
- 包是 **beta.11**：`build/release/maef-0.1.0-f28-beta.11-win-x64.zip`，8,172,064 字节，SHA-256 `e65c01831166465b596e6e5eca706704ddf98f6d7df1e43bfa41d2c87acfe394`。解压目录**必须在源码仓之外**（例如 `F:\maef-beta11`），记作 `<PKG>`。

---

## 从这里开始复制

你要在 **meet-us** 项目上用**已经发布好的 MAEF 内测包（Windows x64，beta.11）**跑一次真实测试。这一轮除了业务结果，还要**验证目录安排**是否落对了地方。下面的目录口径是**确定的**，不要自己改。

### 一、三个根目录（各管各的，不要混）

**① MAEF 安装目录**（只读、可整体替换）

```
<PKG>\                      例：F:\maef-beta11
├─ app\                     程序、契约、角色资产、模板（只读）
├─ bin\                     启动入口：maef.cmd / maef-doctor.cmd / maef-start.cmd /
│                            maef-status.cmd / maef-stop.cmd / maef-panel.cmd 等
├─ manifest\                版本及摘要：resources.json（内容摘要）、build.json（构建身份）、
│                            freeze.json（冻结摘要）
├─ README.md                即运行说明书（RUNBOOK）
└─ VERSION / LICENSE
```

- 这一层**只读**：跑完前后它必须**一个字节都不变**。
- 程序本体是 `<PKG>\app`，`<PKG>\app\tools\maef-runtime\` 是固定入口。

**② 业务项目目录**（项目的长期资产，跟着代码走）

```
F:\projects\meetusmvp\meet-us\
├─ src\ tests\ ...           业务代码与测试（这一轮被改的东西）
├─ docs\                     需求、设计、测试方案、交付说明
├─ .sop\                     项目任务与治理资料（任务账本、项目说明）
└─ .maef\                    框架唯一主动写进项目目录的地方
   └─ work\
      ├─ progress.json         当前轮次进度快照
      ├─ rounds\<轮次号>.json  每一轮各留一份
      ├─ index.json            轮次索引
      └─ latest-round.json     当前轮次指针
```

- `.maef\` **只放这些**。框架**只读** `src`／`tests`／`docs`／`.sop`，不往里写自己的东西。
- 改动落在任务卡点名的业务路径（那是修改者的活）和 `.maef\work\`（那是框架的成果索引）。
- **`meet-us\maef-data\` 不能当运行数据根**。那一轮的材料会落进业务仓库，框架会拒。`meet-us\maef-data\prep\` 里的备料文件（需求书、模型文件）是**输入**，只读。

**③ MAEF 运行数据根**（持久保存，**不当临时缓存删**）

```
F:\maef-runtime\                       ← 运行数据根就是它本身
├─ core\                               宿主公共运行数据
│  ├─ data\    ├─ run\    └─ reviewer\
└─ projects\meetus\runs\<轮次号>\
   ├─ materials\    冻结材料与批准引用
   │  ├─ spec\ round-spec.json（备料产出的那份）
   │  ├─ config\ work-loop.config.json
   │  ├─ plan\ <轮次号>-execution-plan.md（执行计划）、baseline-before.json、package-facts.json
   │  ├─ tasks\、instance-config\、held-instruction-file\
   ├─ run\          工作流账本（SQLite 与派工账本）
   ├─ instance\     OpenCode 独立会话库及状态（home/data/config/state/cache）
   ├─ evidence\     原始执行证据（<轮次号>-execution-<时间戳>.json）
   ├─ snapshots\    空目录
   └─ logs\         空目录
```

**三个必须记住的点：**

1. **运行数据根就是 `F:\maef-runtime` 本身**，**不要**再在后面加一层 `meetus`。程序会自己在它下面建 `projects\meetus\runs\<轮次号>\`。写成 `F:\maef-runtime\meetus` 就会多出一层 `meetus`，路径就不对了。**这台机器上的常设根就是它**，命令里显式写出来；它是**持久保存**的，**不要**当缓存清。
2. **进度快照在业务项目目录的 `.maef\work\`**，不在运行数据根的 `snapshots\`；**子进程的输出与错误在证据 JSON 里的 `work_loop.stdout`／`work_loop.stderr` 两个字段**（脱敏后）。**`snapshots\` 与 `logs\` 这两个目录是空的**，不要去那里找进度或日志，也不要因为它们空就说「这一轮没有进度」。
3. **轮次号只出现一次**：目录是 `F:\maef-runtime\projects\meetus\runs\<轮次号>\`，程序自己算，不要自己拼第二层。

### 二、命令（顺序错了会失败）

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

**第 1 步：package**（按授权档把材料生成出来）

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

- 端口两个互不相同，**都别用 4096**（那是机器日常后台）。
- 输出 JSON 里有 `specFile` / `configFile` / `roleModelsFile` / `baselineFile` / `factsFile`，以及 **`planFile`**——**都记下来**。

**第 1 步之二：写执行计划**（**必须在 prepare 之前**）

把 `planFile`（`F:\maef-runtime\projects\meetus\runs\<轮次号>\materials\plan\<轮次号>-execution-plan.md`）写好：这一轮做什么、三个角色各做什么、怎么算做完、什么情况下停。

- 它是被摘要算进去的材料之一；**冻结之后补写，摘要就变了，负责人那份批准就对不上材料**，程序会拒绝开跑。
- **不能是空的**；只写「这一轮怎么做」，不替三个角色写业务方案，不新增授权。

**第 2 步：prepare**（冻结受管任务）

```cmd
<PKG>\bin\maef.cmd work-loop prepare ^
  --spec "F:\maef-runtime\projects\meetus\runs\<轮次号>\materials\spec\round-spec.json" ^
  --request "F:\projects\meetusmvp\meet-us\maef-data\prep\owner-request-run-70r3.md" ^
  --role-models "F:\projects\meetusmvp\meet-us\maef-data\prep\role-models-run-70r2.json" ^
  --choice-source "<负责人确认三角色模型的原话出处>"
```

**第 3 步：呈报冻结摘要，等负责人批准**（冻结摘要、范围事实 provider／model／三个角色模型／预算／墙钟／写面、执行计划要点）。**负责人没点头，不写批准记录。**

**第 4 步：approval**（只落负责人说过的话）

```cmd
<PKG>\bin\maef.cmd work-loop approval ^
  --spec "<冻结规格>\round-spec.json" ^
  --owner-words "<负责人的原话文件>" ^
  --answer-source "<这段批准出自哪里>" ^
  --out "F:\maef-runtime\approval-<轮次号>.json" ^
  --accepted-risks <与冻结规格一致的风险，逗号分隔>
```

- 负责人的原话**逐字**写进 `--owner-words`；`--answer-source` 必须是**人**的出处。
- 依赖例外**不用再写**，批准记录自动沿用冻结规格里的那一个；写了别的值会当场拒绝。

**第 5 步：plan**（无副作用：不起进程、不开端口、不读凭据、不写文件）

```cmd
<PKG>\bin\maef.cmd work-loop plan --spec "<冻结规格>\round-spec.json" --approval "<批准记录.json>"
```

**退出码必须看**：0 = 可以开跑；3 = 有问题，**不要去跑**。这一版起 `plan` 也判**复核者的写面**：授权档里复核者的验证命令如果把输出写成**项目内的绝对路径**，`plan` 当场拒绝并**把那条路径说出来**。**meet-us 现在的授权档已经改过**（负责人 2026-11-28：输出路径改成「项目内相对路径 `Java/meetus-api/target`」＋「项目外绝对路径 `C:/Users/Public/maef-trial/logs/*`」），**踩不到这条规矩**——所以 `plan` 这次**应当**是 0；万一不是，把拒绝信息里那条路径报给负责人。

这一版起 `plan` **也判指令源**：项目目录或它的某一级上级目录里有 `AGENTS.md` 而没有人批准过，就在 `plan` 阶段拒绝（退出码 3，问题码 `IS-12`，并说得出是第几级）。跟开跑时的拒绝是同一条规矩，只是提前说，不白花一次尝试。

> **`--instruction-file` 只能指向项目自己的 `AGENTS.md`**（`F:\projects\meetusmvp\meet-us\AGENTS.md`），**不要**指向项目宪法 `.sop\docs\constitution.md`——宪法是框架自己的规则材料，框架在轮次期间会把它搬走。
>
> 项目目录的**上一级**也有 `AGENTS.md`（`F:\projects\meetusmvp\AGENTS.md`），它也进检查范围。**负责人 2026-11-28 已经在授权档里批准了它**（`instruction_sources`，摘要 `473f37b4…abf1`），所以这条**现在不再是阻塞**。判定的是**当时磁盘上**的授权档：若那份文件内容变了（摘要对不上），`package`／`plan` 仍会拒绝——那时把拒绝信息报给负责人。**授权档是负责人的文件，不要自己改。**

**第 5 步之二：开跑前先取一次额度读数，把副本放进这一轮的证据**（这一版新增）

```cmd
<PKG>\bin\maef.cmd quota probe ^
  --provider <负责人定的 provider id> ^
  --model MiniMax-M2.7-highspeed ^
  --endpoint https://api.minimax.cn/v1/chat/completions ^
  --credential-env <凭据的环境变量名> ^
  --ledger "F:\maef-runtime\quota-ledger.jsonl" ^
  --snapshot "F:\maef-runtime\projects\meetus\runs\<轮次号>\evidence\quota-reading.json"
```

- `--snapshot` 把读数**复制**一份进这一轮的证据目录；**账本照旧写**（落点与写法不变）。
- 端点必须是 **https** 的 chat-completions 形态；**凭据只走环境变量名**，快照里不含凭据。
- **地址不对时的样子**：读数是「读不出」（退出码 `3`），**不要自己猜别的地址**重试，把读数与退出码报给负责人。
- **退出码**：`0` 可用 ／ `4` 额度触顶 ／ `3` 读不出 ／ `5` 账本问题 ／ **`6` 副本写不进这一轮的证据**（当失败报给负责人，不要静默放过）。
- 这一步**不写业务仓库、不写安装目录**：只写那本账与这一轮的证据目录。

**第 6 步：run**

```cmd
<PKG>\bin\maef.cmd work-loop run --spec "<冻结规格>\round-spec.json" --approval "<批准记录.json>"
```

**跑失败时看两处**：输出里的 `reason` 与 `code`（固定码，例如 `MAEFRUN-WKL-001`；超时是 `MAEFRUN-TMO-001`），以及**证据文件里的 `work_loop.stderr`**（脱敏）。子进程的原文**不会**被抄进理由与步骤——它可能带着凭据。把脱敏后的那段连同 `reason`、`code` 一起报给负责人。

**第 7 步：收口**

```cmd
<PKG>\bin\maef.cmd work-loop status --run-id <轮次号>
<PKG>\bin\maef.cmd work-loop report --spec "<冻结规格>\round-spec.json"
<PKG>\bin\maef.cmd work-loop evidence --spec "<冻结规格>\round-spec.json"
```

### 三、这一轮要**验**的目录口径（这是本轮的重点）

| 要验的 | 怎么取 | 通过的样子 |
|---|---|---|
| **安装目录前后零变化** | 跑前跑后各列一次 `<PKG>\app` 与 `<PKG>\manifest` 的文件清单与摘要，对比 | 一模一样 |
| **运行数据根的落点** | 列出 `F:\maef-runtime\core\` 与 `F:\maef-runtime\projects\meetus\runs\<轮次号>\` 的全部内容 | 材料、账本、实例、证据都在运行数据根里；**没有**第二层 `meetus`；轮次号只出现一次 |
| **业务项目目录零混入** | 对比跑前跑后 `F:\projects\meetusmvp\meet-us\` 的文件清单 | 只多两类东西：任务卡写面内的业务改动，以及 `.maef\work\` 下的 progress.json／rounds／index.json／latest-round.json。**出现别的（尤其是 `maef-data\` 下面新增、材料、账本）就是越界** |
| **材料与冻结件的位置** | 按上面的树核对 `materials\spec`、`materials\plan`、`materials\managed` 的实际文件 | 与上面写的路径一致 |
| **证据文件** | 在 `evidence\` 里找 `<轮次号>-execution-*.json` | 里面有 `work_loop.stdout`／`work_loop.stderr`（脱敏） |
| **进度快照** | 在业务项目 `.maef\work\` 里看 | `progress.json` 与 `rounds\<轮次号>.json` 都在；**运行数据根的 `snapshots\` 是空的，属正常** |
| **额度读数的副本** | 打开 `F:\maef-runtime\projects\meetus\runs\<轮次号>\evidence\quota-reading.json` | 在、里面没有凭据；对照 `F:\maef-runtime\quota-ledger.jsonl` 里对应那一行 |
| **被拒的派工带原因** | 看这一轮 `run\` 下的派工表 | 被拒的那一行**有 `reject_reason`**（固定码，不是子进程原文）；空的就当缺陷报出来 |
| **构建产物目录里的删除** | 看证据 JSON 的 `write_face` | `removed` 为空或只含**产物目录**下的文件（`target`、`build`、`dist`、`out`、`coverage`、`obj`、`node_modules`、`.dart_tool`、`.next`、`.nuxt`、`.svelte-kit`、`.gradle`、`.venv`、`__pycache__`、`.pytest_cache`、`.mypy_cache`）**不算违约**；`write_face.derived` 列出记在案的产物 |

### 四、必须停下来问负责人的点（要不到就停）

1. **三角色模型**：备料文件写的是 `minimax-cn-coding-plan`／`MINIMAX_API_KEY_STARTER`，上一轮真跑的却是 `minimax-cn-coding-plan-go`／`MINIMAX_API_KEY_GO`——**以负责人说的为准**，别默默选一份。
2. **这一轮接受哪些风险、哪个依赖例外**（上一轮是 `R-FIX-01,R-FIX-08` 与 `R-FIX-153`；不确定就说「none」）。
3. **冻结摘要的批准**。
4. 出现**越界写入、凭据值落盘、需要白名单外的命令、需要新增依赖**——停下来问。

> **关于授权档（核对现状，不是等负责人改）**：负责人 **2026-11-28** 已经修订过 `F:\projects\meetusmvp\meet-us\maef\standing-grants.json`（文件修订时间 2026-11-28T03:59:52Z）。现在复核者的输出路径是「项目内相对路径 `Java/meetus-api/target`」＋「项目外绝对路径 `C:/Users/Public/maef-trial/logs/*`」，五条验证辅助命令指向**项目自己目录内**的 `F:\projects\meetusmvp\meet-us\maef-tools\`（目录确实存在），并且授权档已批准上一级目录那份 `AGENTS.md`。所以这一轮**不必**为这些停下来。**但要核对**：以磁盘上的授权档为准，`package`／`plan` 的退出码必须看；对不上再把**那条路径**报给负责人。**授权档是负责人的文件，你不改。**

### 五、停止条件（命中任一条即停，并如实写明停在哪一步）

派工预算用尽（16 次）或墙钟到 3 小时；任一角色连续两次模型调用失败或厂商额度不足；出现越界写入；凭据值出现在文件、日志或报告里；需要白名单外的命令、改角色规范、改三件套或 Git 写入；**框架拒绝**（逐字把拒绝信息报给负责人，**不要**改文件绕过）；负责人叫停。

### 六、交出来的东西

- **目录口径读数**：第三节那张表逐行回答（成立／不成立／未验证）。
- 每条命令的**退出码**与 JSON 输出（package／prepare／approval／plan／run／report 逐条记）。
- 三个角色的**原始报告**（原样收下，**不要**复述成「已通过」）；复核者的独立判定（**不采信修改者的自述**）。
- 未验证项明确写「未验证」。
- **结论用业务口径写**：目标达成了没有、哪条验收条目成立／不成立／未验证、哪些事没做、哪里需要负责人决定。**不要**用内部编号当业务表述。

