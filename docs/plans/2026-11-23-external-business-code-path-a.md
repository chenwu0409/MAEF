# 路径甲方案 v2：让 MAEF 去开发外部业务代码（改运行器做「两个根」→ 在负责人自己的仓库里试跑一轮）

日期：2026-11-23。性质：**准备方案**（含实现改动清单，不含授权）。

- **v1**（同日早些时候）＝ 只写了两条适配路线与试跑对象选择，**没有**定案。**v1 原文保留在本文第 2 节**（历史事实，不删改）。
- **v2 依据**：负责人本轮三条指示（逐字见 `docs/approvals/2026-11-23-external-business-code-trial-decisions.json`）：① 试跑优先 **Java／小程序／Flutter**，**命令白名单可以开**（已批准）；② 问「**改运行器还是造适配壳的区别**」（见第 2 节，本节已用大白话回答）；③ **可以用他自己的仓库** `F:\projects\meetusmvp\meet-us`，但**「MAEF 框架运行的文件和代码，不要混在项目文档里」**。

---

## 〇、结论与要您拍板的事

**结论**：因为您的第 ③ 条要求，**「造适配壳」这条路直接作废**（它就等于把 MAEF 的程序和每轮产物塞进您的仓库）。**只剩「改运行器」**，而且要改的不是别的，是**让 MAEF 记住两个位置**：

| 位置 | 是什么 | 在哪 |
|---|---|---|
| **框架根** | MAEF 自己的程序、每轮产物、证据、会话账本 | `F:\projects\MAEF`（**您的仓库里一个字节都不进**） |
| **业务项目根** | 角色真正读写的业务代码 ＋ 三件套 | `F:\projects\meetusmvp\meet-us` |

**要您拍板的事（本轮只剩这三条）**：

1. **同意改 MAEF 的运行器做「两个根」改造吗？** 改动清单在**第 7 节**（5 处，其中 1 处是 schema、1 处是本仓库的校验脚本）；改完要重跑框架自带测试做回归对照（当前基线：**`packages` 60 个测试文件／881 通过／1 跳过，全绿**）。
2. **您的仓库里会多 3 个文件**（`.sop/docs/constitution.md`、`.sop/tasks.json`、`docs/facts.json`）——**这是框架的硬性要求**（缺任一个就拒绝开跑），而且它们是**项目自己的文件**（宪法／任务账本／事实清单），不是 MAEF 的程序。**能接受吗？** 若不能接受，就要再加一个「规则根」概念（改动更大）。
3. **第一轮试跑挑哪个栈、做什么任务？** 三个栈的勘察结果在 `docs/reviews/2026-11-23-meet-us-trial-target-survey.md`；本方案的建议是**先跑小程序**（验证最轻：`node --test`，不装依赖、不联网），再 Java，再 Flutter。

---

## 1. 这一步到底要证伪什么（保留 v1 原文）

现在关于「MAEF 能开发外部业务代码」的说法，全部来自**在 MAEF 自己的仓库里跑通**。这句话可能有三种错法：

| 可能的错法 | 怎么被证伪 |
|---|---|
| 机制只在 MAEF 自己的仓库形状里成立 | 在**另一个仓库**里跑一张真实任务，看能不能走到收口 |
| 三件套要求会让外部项目根本开不了跑 | 在外部项目里放上模板，看是否还报错 |
| 外部项目的技术栈根本不在命令白名单里 | 用目标栈的真实构建/测试命令试一次，看是被拒还是跑通 |

**只有真的开一轮，才知道是哪一种。**

> **v2 更正**：第三行的说法已被读码更正——**命令不是写死的清单**，每轮材料写清楚就能跑目标栈的命令（见第 2.1 节）。所以这一轮要验的主要是**前两行**（换个仓库还能不能跑、三件套够不够）。

---

## 2. 两条适配路线（v1 原文保留）＋ **本轮定案**

### 甲-1 路：改运行器

- 改什么：`packages/maef-runner/src/round-spec.ts` 里写死的路径（命令行入口取 `仓库根/packages/maef-cli/dist/cli.js`、产物目录取 `build/three-role-live/<轮次号>`）；顺带可能要处理 `packages/maef-runner/src/lib/workspace.ts` 的路径比较（现在统一按 Windows 风格转小写）。
- 好处：外部项目是**干净**的，不用为了迁就 MAEF 而长出一层壳；产物落点也能按项目约定走。
- 代价：改的是框架代码；改完要重跑框架自带测试确认没回归。

### 甲-2 路：造一层「适配壳」

- 做法：在外部业务仓库里（或旁边）准备一层最小结构，让写死的路径在那边成立：命令行入口的位置、产物目录的位置、以及三件套文件的位置。
- 好处：**零实现代码改动**，符合当时的授权；可以**当天就准备出来**。
- 代价：外部仓库会长出「不是它自己需要的东西」；产物落进业务仓库也需要负责人认这个安排。

### 2.1 两条路的区别，用大白话讲（负责人 2026-11-23 明确要求解释）

**打个比方**：MAEF 现在像一个只认「自家户型」的装修队。

- **甲-2（造适配壳）**＝**不改装修队，改您的房子**：在您的仓库里腾出一块地方，摆进一份 MAEF 的程序（编译后的命令行工具和它的依赖），再腾一块地方当「工地」（每轮的会话记录、证据、产物都堆在那里）。房子能装修了，**但您的家里从此住着别人的工具和一堆施工垃圾**。
- **甲-1（改运行器）**＝**让装修队能去别处**：MAEF 自己改一改，学会两件事——「我的工具在我自己那儿」（程序、每轮记录、证据全留在 `F:\projects\MAEF`）和「工地是您指定的业务仓库」（角色在那儿读写业务代码）。**您的仓库里只剩业务代码，和那 3 个框架硬性要求的项目文件。**

**具体差别（落到您的仓库上）**：

| | 甲-2 造适配壳 | 甲-1 改运行器 |
|---|---|---|
| 您的仓库里会多出什么 | ① **一份 MAEF 的程序**（命令行工具＋它的依赖，约等于把 MAEF 编译产物拷进去）② **每轮运行目录**（`build/three-role-live/<轮次号>/`：会话库 `work-loop.db`、证据、角色产物）③ 三件套 | **只有 3 个文件**（三件套）——其余 MAEF 的东西**一个字节都不进** |
| 每轮要做的准备 | 每次都要把 MAEF 程序拷/链过去 | 不用 |
| 您的代码与 MAEF 程序会不会互相干扰 | 会（同一个仓库、目录名可能撞、`.gitignore` 要额外加规则，否则可能被误提交） | 不会（两个根完全分开） |
| 要改 MAEF 的代码吗 | 不用 | **要**（5 处，清单见第 7 节） |
| 违反您的第 ③ 条要求吗 | **违反**（「MAEF 框架运行的文件和代码混进项目文档」） | 不违反 |

**⇒ 定案：走甲-1（改运行器）。** 理由就是您的第 ③ 条要求。

### 2.2 顺带更正一条我此前的说法（v1 原文保留）

- **v1 原文**：「命令白名单只覆盖 JavaScript/TypeScript 这一套」。
- **更正**：**角色能跑的命令不是代码里写死的工具清单**，而是**每轮由人批准的清单**（写全命令、不能带通配符）；**真正被代码硬拒的是「网络」**（角色权限层 ＋ 轮次规格校验两处）。**所以 Java／小程序／Flutter 不需要「开白名单」这种代码改动**（每轮材料写清楚即可），**第一轮全程离线就连网络策略都不用动**。详见评估底稿 `docs/reviews/2026-11-23-external-business-code-readiness-assessment.md` §〇之二。

---

## 3. 试跑对象：**您自己的仓库**（2026-11-23 定）

- 目标仓库：**`F:\projects\meetusmvp\meet-us`**（负责人指定）。
- 勘察结果（只读，详见勘察文档）：**17 593 个文件**；栈＝**Java/Maven**（`Java/meetus-api`）、**微信小程序**（`miniapp/`）、**Flutter**（`Flutter/`，3.16.9）、Vue 前端、Python ASR 服务；现有 CI（`.github/workflows/ci.yml`）里就是最权威的验证命令；本机工具齐全（JDK 21.0.12、Maven 3.9.12、Flutter 3.16.9、Node 24.13.0），依赖缓存齐全（Maven 1 239 MB、Pub 缓存 770 MB、`Vue/node_modules` 存在）⇒ **离线可跑**；Git 工作区干净；**没有**三件套。
- 三个栈的验证命令（照抄 CI）：

| 栈 | 验证命令 | 目录 |
|---|---|---|
| 小程序 ＋ Vue 契约 | `node --test "Vue/test/*.test.mjs" "miniapp/test/*.test.js"` | 仓库根 |
| Java | `mvn --batch-mode --no-transfer-progress -o -Dmeetus.allow.real.external.tests=0 clean verify`（`-o`＝离线，用本机 Maven 缓存） | `Java/meetus-api` |
| Flutter | `flutter test`、`flutter analyze`（**CI 里没有 Flutter 作业**，命令需本地确认） | `Flutter` |

- **第一个跑哪个？** 本方案建议**先跑小程序**（最轻：不装依赖、不联网、一条 `node --test` 就能验；且它的契约测试已经在 CI 里跑着），**再 Java**，**再 Flutter**（Flutter 作业最重、CI 里还没有先例）。**具体顺序与「第一轮做什么任务」请负责人定**（第 6 节 P5）。

---

## 4. 判据（写在 `.sop/docs/requirements.md`，唯一真相源）

**沿用 v1 的 AC-049…AC-053**（试跑那一轮的机械判据：能开跑不被拒／真的改了业务代码且写面受控／测试真的被执行／走到收口／开跑前后状态可对比）。

**v2 新增（AC-054…AC-057）**：

| 编号 | 判定内容 | 怎么核对 |
|---|---|---|
| AC-054 | **两个根真的分开了**：MAEF 的程序、每轮产物、证据、会话账本**全部留在 `F:\projects\MAEF`**；业务项目里**除三件套外没有 MAEF 的文件**（按文件名与摘要逐项核对） | 轮后对业务项目做「新增文件清单」核对 |
| AC-055 | **试跑跑的是负责人自己的仓库**，且改的是**真业务代码**（不是 demo、不是脚手架） | 写面清单 ＋ 交付物内容 |
| AC-056 | **用的是目标栈自己的验证命令**（小程序 `node --test`／Java `mvn verify`／Flutter `flutter test`），不是框架兜底的 `pnpm exec vitest run …` | 轮次里执行过的命令 |
| AC-057 | **全程离线可完成**（不联网也能跑通验证命令） | 命令与依赖缓存证据 |

**不包含**：代码质量好坏（要对照实验）、发布能力、跨电脑运行、性能。

---

## 5. 停止条件（跑之前先定死）

1. 开跑前缺任何一项前置条件 ⇒ **不开跑**（缺什么如实报什么）。
2. 轮中若出现**写面越界、删除、Git 写入、禁区变更**任意一项 ⇒ **当场停轮**，如实记录。
3. 轮中若框架以 `POLICY_VIOLATION` 拒绝 ⇒ **不靠改框架代码绕过去**，如实记为「机制不成立」。
4. 预算：沿用现有每轮 18 的上限口径；**超限即停**。
5. **对 `F:\projects\meetusmvp\meet-us` 的额外红线**：**不许 `git commit`／`push`／`checkout`／`reset`／`clean`**；**不许删文件**；写面只限本轮任务卡里点名的目录；每轮前后各留一份「文件清单 ＋ 摘要」供比对。
6. 本轮**不做**：发布、部署、生产访问、读取凭据值、改 `schemas/**` 以外的设计（schema 改动若必需，走第 7 节的最小改动）。

---

## 6. 试跑那一轮的前置条件清单

| 编号 | 前置条件 | 归谁 | 状态 |
|---|---|---|---|
| P1 | **同意「两个根」改造**（第 7 节 5 处改动） | 负责人 | **待点头**（第 1 条已给方案与代价） |
| P2 | 接受业务项目里多 3 个三件套文件 | 负责人 | 待确认 |
| P3 | 试跑栈与任务选定（建议：先小程序；任务从该仓库自己的 `docs/` 里挑，如 `docs/p1-hardening-plan.md` 的某一条） | 负责人 | 待定 |
| P4 | 三件套按模板写成**这个项目**的内容（不能照抄模板占位符） | 准备侧（可先做） | 可先做 |
| P5 | 业务仓库的**轮前基线快照**（文件清单 ＋ 摘要）与写面清单 | 准备侧 | 可先做 |
| P6 | 新一轮次号、新批准记录（`self_signed = false`、绑摘要）、额度探测 | 准备侧（批准需负责人） | 待批准 |
| P7 | 试跑命令清单写进轮次材料（**每条写全命令、不能带通配符**） | 准备侧 | 可先做 |

---

## 7. 「两个根」改造的改动清单（**改实现代码，需负责人点头**）

> **状态更新（2026-11-23）**：负责人已**点头**（「同意改运行器方案」，逐字见 `docs/approvals/2026-11-23-two-roots-runner-change-owner-approval.json`）⇒ **本节 5 处改动已实施**，实施中**又查出 2 处**（第 6、7 处：运行时的状态会落进业务仓库）⇒ 实改 **7 处 ＋ 1 处核对不改 ＋ 1 处说明**。逐条见下面的 **§7.1**。

| # | 文件 | 改什么 | 风险 |
|---|---|---|---|
| 1 | `packages/maef-runner/src/round-spec.ts`（`resolveRoundPaths`） | 命令行入口从**框架根**取（`F:\projects\MAEF\packages\maef-cli\dist\cli.js`），每轮产物目录（`build/three-role-live/<轮次号>`）也放**框架根**下 | 低（纯路径推导） |
| 2 | `packages/maef-runner/src/round-spec.ts`（`checkScopeFacts`） | 证据目录的规则从「必须在项目目录内」改成「必须在**框架根**内」 | 中（这是**放宽**一条安全规则，需要连带看 `scripts/validate-kit.py` 的同名检查） |
| 3 | `schemas/round-spec.schema.json` | 增加可选字段 `framework_root`（默认＝仓库根，向后兼容） | 低 |
| 4 | `scripts/validate-kit.py` | 同步第 2 条的检查口径（否则本仓库校验会与运行器不一致） | 低 |
| 5 | `packages/maef-runner/src/run.ts` | 角色会话的**工作目录**＝业务项目根（现在＝`paths.repoRoot`，改造后正好指向业务仓库）；**宿主在轮次期间不许写盘**的守望范围＝业务项目根 | 中（要确认守望范围没被放宽到整个磁盘） |

**可能还有第二、三处写死没排查到**（本方案只确认了上面这几处）⇒ 改造完要**重跑框架自带测试**（基线：`packages` 全绿 60 文件／881 通过／1 跳过）＋ **在业务仓库里实跑一轮**才算数。

**改造的产出**：`F:\projects\MAEF` 里多一个「两个根」的配置项与一份说明；**业务仓库里除了那 3 个文件，一个字节都不多**。

### 7.1 **实施记录（2026-11-23，实际改了什么）**

读码后确认了方案 v2 的 5 处，**又查出 2 处漏网的写死**（这 2 处正好是「MAEF 的东西落进业务仓库」的那条红线）：

| # | 文件 | 实际改了什么 | 为什么 |
|---|---|---|---|
| 1 | `packages/maef-runner/src/round-spec.ts` | `RoundSpec` 增可选字段 `framework_root?`；`RoundPaths` 增 `frameworkRoot`；`resolveRoundPaths` 的 `packageRoot`（每轮产物）与 `cliFile`（运行器程序）改取**框架根**；`repoRoot` **仍是业务项目根** | 方案第 1 条 |
| 2 | `packages/maef-runner/src/round-spec.ts` | `checkScopeFacts`：证据目录的规则改成「在**框架根**内」。**缺省 `framework_root`＝项目根 ⇒ 规则与文案之外的判断逐字不变** | 方案第 2 条 |
| 3 | `packages/maef-runner/src/round-spec.ts` | `scopeFactsOf`：**只有**规格里写了 `framework_root` 时才把它放进范围事实 | **超出方案的一条**：若无条件加入，55 份**历史批准记录**的范围事实与重算值不再逐字相同（那些轮次已跑完、账本已占，但记录会被作废）。改成「有才写」后，老轮次的范围事实**逐字不变** |
| 4 | `schemas/round-spec.schema.json` | 新增可选 `framework_root`（`additionalProperties:false` 之下必须显式列出） | 方案第 3 条 |
| 5 | `scripts/validate-kit.py` | 语义检查与负例文案同步为「not inside the framework directory」；**框架根＝`framework_root` 或（缺省）`project_dir`** | 方案第 4 条 |
| 6 | `packages/maef-cli/src/work-loop-commands.ts` ＋ `packages/maef-orchestrator/src/{store,types,service}.ts` | **新增可选 `state_dir`**：运行时的**状态**（团队租约、进度快照、工作循环账本目录）落在 `<state_dir>/.maef/`。运行记录新增 `state_dir` 一列（含数据库迁移 `addColumnIfMissing`），**进度面板按运行记录里的状态目录找快照**；缺省＝项目目录 ⇒ **老行为逐字不变** | **方案 v2 未列的第 6 处**：`teamLeasePath`（`team.ts:171`）与 `progressSnapshotPath` 等原本都按**项目目录**拼 ⇒ 两个根模式下会在业务仓库里留下 `.maef/`（**违反负责人的红线**） |
| 7 | `packages/maef-orchestrator/src/team.ts` | 只改**说明**：租约按「运行时状态目录」定位 | 第 6 处的连带 |
| 8 | `packages/maef-runner/src/run.ts` | **核对后不改**：角色会话工作目录（`cwd`）、`--allowed-root`、readiness 的 `directory`、写面快照与守望范围**本来就取 `paths.repoRoot`（＝业务项目根）** ⇒ 改造后自动指向业务仓库；`cliFile` 随第 1 处自动落到框架根 | 方案第 5 条的前提成立 ⇒ **不需要改代码** |
| 9 | `packages/maef-gui/src/progress-view.ts` | **未改（已知限制）**：桌面面板按「项目根」读快照；两个根模式下要让面板读**状态目录**。**CLI 路径已修**（`statusWorkLoopText` 按运行记录的 `state_dir` 找） | 试跑走 CLI／终端路径，**不阻塞**；面板这条留作后续 |

**实测（2026-11-23）**：

- `npx vitest run packages` ⇒ **62 文件／888 通过／1 跳过**（改造前基线 60／881／1；**新增 2 个测试文件 ＋ 7 条用例，全绿**，老用例一条没少）。
- 新增用例：`packages/maef-runner/tests/two-roots.test.ts`（5 条：两个根的路径来源／证据必须在框架根内／范围事实绑框架根／**一个根的老轮次逐字不变**）、`packages/maef-cli/tests/state-dir.test.ts`（2 条：状态落状态目录且**业务仓库干净**／不写 `state_dir` 时老位置不变）。
- `python scripts/validate-kit.py` ⇒ 退出码 **0**（14 schema／14 正例／**125 负例被拒**／**46 张任务卡**／17 条必需 AC／依赖无环），与改造前**逐项相同**。
- **未**宣称集成测试通过：`tests/integration` 现有 **18 条失败**，**改造前就红**（已定位其一与本次改造无关：运行目录里除 `work-loop*` 外还有 `contracts/`、`tasks/`，是断言过时）；**本次不修，也不隐瞒**。
- **未**动：业务仓库（本轮**零文件**改动）、发布／部署／生产访问、Git 写入、凭据值、`release.required_ac_ids`。


### 7.2 **MySQL 起服可行性探测（2026-11-23 追加，环境侧；**未跑任何业务代码**）**

**为什么做**：负责人的试跑任务第一句是「**能把数据库和后台 Java 跑起来**」⇒ 先探明本机 MySQL 到底能不能起、能不能被 Spring 连上。**本节全部动作都在 `F:\projects\MAEF\build\trial-db\` 与本机 MySQL 程序目录内**，**没有在业务仓库里跑过任何命令**。

**根因一（此前我自己的判断有误，此处更正）**：「TCP 3306 起不来」**不是**「有别的 ini／持久化变量覆盖」，而是 **`skip-grant-tables` 本身**。三组对照实测：

| 组 | 配置 | 实测结果 |
|---|---|---|
| A | `min.ini`（只有 `basedir`／`datadir`／`port`） | 启动日志 `port: 3306`；`Get-NetTCPConnection -LocalPort 3306` ⇒ **Listen**；客户端 `select @@port, @@skip_networking` ⇒ **`3306 / 0`**；`current_user()` ⇒ `root@localhost` ⇒ **连得上** |
| B | 同 A ＋ `--skip-grant-tables` | `Plugin mysqlx reported: 'All I/O interfaces are disabled, X Protocol won't be accessible'` ⇒ `port: 0` ⇒ `ERROR [MY-010131] TCP/IP, --shared-memory, or --named-pipe should be configured on NT OS` ⇒ **Aborting** ⇒ 随后 InnoDB assertion `trx0sys.cc:643` 崩溃 |
| C | 负责人自有 `my.init` 派生（**含** `skip-grant-tables`） | 与 B 相同 ⇒ 起不来 |

⇒ **MySQL 8.0.33 在 Windows 上开 `skip-grant-tables` 会把网络关掉**（`skip_networking = ON`、`port = 0`），而 Windows 上「TCP／shared-memory／named-pipe」三选一都没有时服务端直接 Abort。**此前我把 `--skip-networking=0` 当解法是错的**：该参数是 `networking` 的取反写法，命令行上再写它仍然是「关网络」。

**根因二（配置写法坑）**：MySQL 读 `.ini` 时把**反斜杠当转义符**——`F:\projects\MAEF\build\trial-db\data` 里的 `\b`（退格）、`\t`（制表）被吃掉 ⇒ 路径变成 `F:\projects\MAEF<BS>uild<TAB>rial-db\data` ⇒ 报「the designated data directory ... is unusable」。**负责人自己的 `my.init` 里是 `\d`（`\d` 不是合法转义）才碰巧没事**。本轮所有 ini 改用**正斜杠**。

**已经做到的（实测，不是推断）**：在 **MAEF 自己的目录**里起了一个**隔离实例**——`datadir = F:/projects/MAEF/build/trial-db/data`（`mysqld --initialize-insecure` 新建；root 为**空口令**、只监听 `127.0.0.1:3306`）⇒ 实测可连、`@@port = 3306`、`@@skip_networking = 0`。探测用的 `mysqld` 进程已全部停止。

**刻意没做的**：**没有建任何业务库表、没有导入任何业务 DDL、没有导入任何业务数据、没有创建任何业务账号**。理由：业务仓库自带的 `docs/runtime-acceptance-plan-20261114.md` 明确要求「**仅批准的新建空库**」＋ A1–A5 清单（run_id、独立库名与账号、目录绝对路径、端口、清理名单）**先由负责人填并批准**，且该文档自称「仅准备未执行」；`SQL/it/000_sys_user_base.sql` 也写着「Must be empty and explicitly approved」。**这一步要负责人点头，不能由本助手自行代批。**

**副作用（如实披露，不隐瞒）**：探测早期有几次是以负责人**既有数据目录** `F:\devenvironment\mysql-8.0.33-winx64\data` 起服的 ⇒ 该目录**新增了 binlog `000013`–`000018`**、`binlog.index` 被追加（时间戳 2026-11-23 12:00–12:04）。**业务表数据未被改动、没有删过任何文件**；既有 binlog `000011`／`000012` 未被覆盖。

**这一节没证明什么**：业务表能否在隔离库建起来（**未执行任何 DDL**）；Java 能否起服（**未在业务仓库跑过任何命令**）；`POST /users/login` 能否通（**未验**）；`DB_PASSWORD`／`MEETUS_JWT_SECRET`／`MEETUS_LOGIN_PASSWORD_SALT` **仍无值**（**未读、也不会读凭据值**）。另：本机 `~/.m2` 里已有 `mysql-connector-j`（8.0.33 等四个版本）⇒ **离线**具备 JDBC 驱动的可能性，但**未实测**。

**据此给负责人的两个选项（待拍板，不代选）**：① **由宿主起隔离实例**（本机已有可用的隔离实例方案：不去碰负责人既有 data 目录；库名按业务侧要求取 `meetus_it_<run_id>`；账号与口令**本轮现场生成、不入库、不复用负责人任何既有口令**）；② **由负责人人工起 MySQL 并注入凭据**（本轮就绪度取决于负责人何时起、起在哪个 datadir）。**两者都要求负责人先批准「隔离库 ＋ 独立账号」这一步**（业务侧 A1／A2 门禁）。

### 7.3 **试跑备料完成（2026-11-23 追加；负责人四项决定已落档，轮次仍未开跑）**

**负责人的四个决定（逐字，见 `docs/approvals/2026-11-23-trial-prep-owner-decisions.json`，`self_signed = false`）**：① **数据库由宿主起隔离实例并自造账号**；② **接受业务仓库里多 3 个三件套文件**；③ **暂不开跑，先备料**；④ 本机既有 data 目录里探测期新增的 binlog **先不动**。

**备料产物（全部在 `F:\projects\MAEF\build\trial-prep\`，**业务仓库零改动**）**：

| 产物 | 内容 | 状态 |
|---|---|---|
| `three-files/.sop/docs/constitution.md` | 本项目宪法（10 条规则 C-001…C-010，含业务侧合同：禁固定口令／禁默认管理员／禁未批库上 DDL／禁读凭据值／禁厂商调用／禁 Git 写入／资源归属以服务端登记为准／失败 fail-closed） | 写好，**未进业务仓库** |
| `three-files/.sop/tasks.json` | 本项目任务账本（`MEETUS-001` 一张卡：写面＝`Java/meetus-api/{src/main/java,src/main/resources,src/test}`，命令＝三个栈各自的验证命令，AC-001…003） | 写好，**未进业务仓库** |
| `three-files/docs/facts.json` | 本项目事实清单（7 条，全部指向仓库里**真实存在**的 `docs/`、`SQL/` 文件；未登记 `.sop/**` 那两份——框架禁止重复登记） | 写好，**未进业务仓库** |
| `baseline/files-before.tsv` ＋ `summary-before.json` | **轮前基线快照**：业务仓库 **17 593 个文件**、4 433 595 806 字节，逐文件 路径 ＋ SHA-256 ＋ 字节数 ＋ mtime | 已生成 |
| `commands.md` | **逐条写全的命令清单**（A 小程序/Vue 契约 2 条、B Java 3 条、C Flutter 4 条、D 登录接口 3 条）＋「明确不跑的命令」清单（Git 写入／联网装包／真实厂商／非隔离库／DROP） | 写好 |
| `db/ddl-order.md` ＋ `db/sql-sha256.tsv` ＋ `db/setup-db.mjs` ＋ `db/check-schema.sql` | 隔离库边界、ini 三点、**DDL 逐步执行结果**、12 个 SQL 文件的 SHA-256、建库脚本、结构核对 SQL | 写好 |

**隔离库实测（不是推断）**：在 **MAEF 自己的** datadir（`F:/projects/MAEF/build/trial-db/data`）起实例 ⇒ `127.0.0.1:3306` 可连；按业务侧 `docs/runtime-acceptance-plan-20261114.md` §预检第 3 条的顺序，在**新建空库** `meetus_it_maef_prep_01` 上**逐步**执行 9 个业务 SQL ＋ 1 个按列差异补齐的 `alter_interview_extraction_result.sql` ⇒ **每步退出码 0、无一行错误输出**；结构核对＝**30 张表**，与代码里 **30 个实体 `@TableName` 逐项一一对应**；`sys_user` 列齐（含 `password`／`user_type`／`role`／`last_login_at`）、`elder_interview` 列齐（含 `created_by_user_id`／`deleted`／撤回审计／`transcription_time`／`analysis_time`／`extraction_result`）。**零业务数据、零业务账号行**（`sys_user` 为空表）。业务侧自己登记的两处静态差距（`status` 旧枚举、缺 `transcribed_text`／`transcription_file`）经 grep 全部 `*.java` 与 mapper `*.xml` ⇒ **代码 0 引用**，故**不补**（属业务侧结构决策，不在本轮范围）。

**这一节没证明什么**：**没证明** Java 能构建（**未在业务仓库跑过任何命令**）；**没证明**后台能起服；**没证明**登录接口能通；**没证明**离线构建可行（只查到 `~/.m2` 里有 `mysql-connector-j` 等依赖）；**没证明**试跑可行（**那一轮仍未开**）；**没证明**「一轮内跑起 DB ＋ 登录接口」（**这仍是原目标，尚未成立**）。

---

## 8. 引用

- 现状评估（含本轮的更正）：`docs/reviews/2026-11-23-external-business-code-readiness-assessment.md`
- 目标仓库勘察：`docs/reviews/2026-11-23-meet-us-trial-target-survey.md`
- 外部项目三件套模板：`templates/external-project/`
- 负责人本轮三条决定（逐字）：`docs/approvals/2026-11-23-external-business-code-trial-decisions.json`
- 验收清单（唯一真相源）：`.sop/docs/requirements.md`（AC-048…AC-057）
- 唯一任务账本：`.sop/tasks.json`
