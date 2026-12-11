# 固化提速点：验证节奏与常设授权档

日期：2026-11-24。性质：harness（模板/规范/材料）改动 + 一次性权限审批请求，不含真实模型运行。

背景：run-61 的一次 builder 轮次用掉 92 分钟（191 次工具调用，其中 25 次被拒；工具 58.6 分钟、模型 23.3 分钟）。其中 `restart-backend.cmd` 调 19 次共 27.3 分钟，`verify-backend-all.cmd` 调 21 次共 25.5 分钟，`build-backend.cmd` 调 16 次共 4.0 分钟；重新打包时后端仍在运行，jar 被占用导致构建失败被误当成源码有问题。定位根因所需的读面（运行日志、初始化脚本、测试报告）当时不在授权内，25 次被拒的读取就来自这里。证据：`build/three-role-live/run-61/evidence/`、`build/three-role-live/run-61/plan/leo-tool-timeline.mjs`。

负责人的要求（本轮）：把提速点固化在 harness 里，以后按这个执行；需要审批的权限一次性给，不再逐轮重问。

## 一、harness 侧改了什么

| 文件 | 改动 |
|---|---|
| `templates/rounds/morgan-led-instructions.md` | 注入每轮的固定节奏：改动期间只跑定向用例、全量测试只在最后跑一次、每处改动只重启一次；判定失败前先读日志/建表脚本/测试报告/编译产物，读不到才作推断；只用已授权的固定命令，不复制历史轮次脚本。补一条排工要求：读面缺口在首条 reason 里一次性上交，不靠试探被拒的读取发现缺面。 |
| `templates/rounds/morgan-led-task.md` | 每轮输入新增四个必填项：根因证据读面、验证节奏、常设授权引用（档号与本轮差异）、以及已有的事实索引与授权栏。 |
| `policies/build-assistant.md` | 新增「准备本轮时」一节：写原始需求文件时必须填全根因证据读面与验证节奏；已获一次性批准的常设授权档直接沿用，不再逐轮重问同一组权限，差异项一次性上交；沿用常设档不改变 prepare→批准→plan/run 的固定路线。 |
| `templates/rounds/standing-grants.json` | 新增常设授权档 `meetus-verify-rhythm-v1`：读面、固定命令、验证节奏、未授权项与前置条件。 |
| `templates/rounds/helpers/*` | 新增常设辅助命令（一份，不再每轮复制）：`build-and-restart.cmd`（先停后端再打包，再启动，停止等待有界）、`verify-target.cmd`（定向用例）、`verify-all.cmd`（全量，只在末轮跑一次）、`tail-backend-log.cmd`（读后端日志与错误行）、`stop-backend.ps1`、`start-backend.cmd`、`start-backend-detached.ps1`、`maven-settings.xml`。 |

角色规范没有变动：三个角色的职责/禁止/最低交付仍只在 `policies/coding-team.json`，这里没有复制角色正文。

常设档的机械校验（真实运行，不是纸面声明）：

```text
node --input-type=module -e "import {readFileSync} from 'node:fs';import {buildRolePermissions} from './packages/maef-adapter-opencode/dist/role-permissions.js';const p=JSON.parse(readFileSync('templates/rounds/standing-grants.json','utf8'));console.log(buildRolePermissions(p.roles,{files:p.ceiling.files,commands:p.ceiling.commands,network:p.ceiling.network}).problems)"
```

结果：常设档的全部读/写/命令授权都被运行时接受（`problems` 为空）；档内读引用（`SQL/init.sql`、`target/surefire-reports/**`）在监督者读面内通过，越权写入仍被拒绝。

## 二、需要负责人一次性批准的权限（一个批次）

以下就是「常设授权档」的全部内容。批准后，后续轮次直接沿用，不再逐轮重问；每轮仍按固定 prepare 冻结、按实际批准 plan/run，差异项一次性上报。

1. **根因证据读面**（新增，最大的一处）：
   - `SQL/**`（含 `SQL/init.sql` 与全部建表/初始化脚本）
   - `Java/meetus-api/target/surefire-reports/**`（测试报告）
   - `Java/meetus-api/target/classes/**`（已编译产物）
   - `Java/meetus-api/src/main/resources/**`（配置）
   - 三个角色都读 `.sop/docs/constitution.md`、`.sop/tasks.json`、`docs/facts.json`、`SQL/README.md`、`Java/meetus-api/pom.xml`、`Java/meetus-api/src/main/java/**`（与 run-61 同）
2. **常设固定命令**（新增）：
   - `cmd /c F:/projects/MAEF/templates/rounds/helpers/build-and-restart.cmd`
   - `cmd /c F:/projects/MAEF/templates/rounds/helpers/verify-target.cmd`
   - `cmd /c F:/projects/MAEF/templates/rounds/helpers/verify-all.cmd`
   - `cmd /c F:/projects/MAEF/templates/rounds/helpers/tail-backend-log.cmd`
3. **业务探针命令**（沿用 run-61 已批的字符串，逐字不变）：`chain-probe.mjs login / parse / readback / state`、`db-check.mjs all`、`file-digest.mjs <VoiceServiceImpl.java>`、`git status --short`。其中 `parse` 每轮最多 1 次并在报告里写明次数；监督者没有任何会触发供应商的命令。
4. **写入面**（与 run-61 相同，不扩大）：builder 四个已知源文件 + `Java/meetus-api/target`；guardian 只写 `Java/meetus-api/src/test/java/com/meetus/guardian/**`；orchestrator 零写入零命令。

仍然不在授权内（与此前一致）：ASR 与上传/录音转译路径（本轮 ASR 计数必须为 0）、`tags/analyze/report` 一类命令、任何 DDL 或建表改动、Git 写入、删除、凭据值的读取与打印、业务仓库 `.sop/tasks.json` 与三件套的改动。

## 三、两个不能靠这个批次解决的待决事项

1. **`elder_health.diagnosis_year` 的 YEAR→VARCHAR**：列是 MySQL `YEAR`，取到的值是 14 字自由文本，严格模式报 `Data truncated for column 'diagnosis_year' at row 1`，整条 INSERT 失败并被逐维度的 try/catch 吞掉。build 侧已在 `VoiceServiceImpl.java` 只改写面、不改结构地修好；**改列类型属于 DDL 和业务侧决定**，不在本批次内，需要负责人单独决定。
2. **run-61 的收尾**：Guardian 的复核没有登记成功（框架自身拒绝继续投递：消息量 551221 > 上限 508009），所以 AC-004/005/006 的最终验收没有取得，run-61 只能按「复核未登记＝未验证」记录，不能自签通过。收尾方式（按现状收尾 / 新开一轮终审 / 先修消息量缺陷）仍是负责人的决定。

## 四、前置条件与边界

- `C:/Users/Public/maef-trial/secrets.cmd` 必须存在（宿主持有，仓库外）：后端启动需要其中的签名密钥与盐。常设启动脚本按 `%MAEF_SECRETS_CMD%` 读取它，取不到时以用户域环境变量启动；仓库里不写任何凭据值。
- 业务探针材料仍在 `C:/Users/Public/maef-trial/run-59/`，常设档里的业务命令逐字指向它；材料目录一旦移动，就是本轮差异项。
- 读面只能是业务项目内的相对路径（程序只认相对路径）；项目之外的材料（后端日志、供应商抓包）走已授权的固定命令去读，不新增读面。
- 本轮没有真实模型运行、没有新的供应商调用、没有 Git 写入、没有对业务仓库 `.sop/tasks.json` 的改动。

## 五、2026-11-24／25 修订（本档的第一次增补）

负责人对 Morgan 交来的五条待裁定事项逐条点选，落到本档（`templates/rounds/standing-grants.json` 的 `amendments`）：

| 事项 | 决定 | 落点 |
|---|---|---|
| ① AC-005 报告子条件 | 用 report 探针 | `roles.builder.vendor_bearing_commands` 增 `chain-probe.mjs report`，`max_calls_per_round: 1` |
| ② DDL 统一 `diagnosis_year` 类型 | **未授权**（维持「不动 DDL，改代码规范入库值」） | `not_granted` 原样保留 |
| ③ 改写面外钉住 `status=success` 的既有单测 | 授权 | `ceiling.files` 增 `Java/meetus-api/src/test/java/com/meetus/**`；角色写面先给 `service/**` 与 `config/InternalDetailLeakGuardTest.java` |
| ④ 补「单列跳过→其余入库」合成单测 | 授权 | 角色写面 `Java/meetus-api/src/test/java/com/meetus/service/**` |
| ⑤ 离线重解析归因 98 vs 124 | 授权（不再调厂商） | 新固定命令 `reparse-llm-capture.cmd` |

新增固定命令（两个角色都可跑）：

```
cmd /c F:/projects/MAEF/templates/rounds/helpers/reparse-llm-capture.cmd
```

它读 `C:/Users/Public/maef-trial/run-59/llm-capture/capture-*.json`（厂商**已经给出**的响应），用业务仓编译产物里的真实 `com.meetus.llm.LlmResponseParser` 重解析，输出每个文件的 `withRepair` / `withoutRepair` 条数、`embeddedQuote` 计数与字段集合差异。**不调厂商、不写任何文件**（单文件 Java 源模式，源码就在 helper 目录里）。

2026-11-25 真实运行的结果（`cmd /c .../reparse-llm-capture.cmd`，退出码 0）：

```text
capture-001 ... rawFieldKeys=123 withRepair=elems:124 withoutRepair=null embeddedQuote=1 distinctFields=124
capture-002 ... withRepair=elems:0  withoutRepair=elems:0
capture-003 ... withRepair=elems:8  withoutRepair=elems:8   (need/source/confidence 结构)
capture-004 ... rawFieldKeys=158 withRepair=null withoutRepair=null   (数组未闭合，深度不平衡)
capture-005 ... withRepair=elems:0  withoutRepair=elems:0
capture-006 ... withRepair=elems:10 withoutRepair=elems:10  (need/source/confidence 结构)
capture-007 ... rawFieldKeys=98  withRepair=elems:98 withoutRepair=elems:98 distinctFields=97
TOTAL files=7 withRepairElems=240 unparsedFiles=1 fieldArrayFiles=2
FIELDSET a=capture-001 b=capture-007 common=84 onlyA=40 onlyB=13
```

据此得到的归因（不是解析丢失）：

- 宪法记录的 **124** 条来自 `capture-001`；该响应的 key 内嵌 `="` 畸形有 **1 处**，不修复则 `extractJsonArray` 返回 `null`（与宪法第八节记载一致）。
- run-61 实测的 **98** 条来自 `capture-007`，是**另一次**厂商响应：它与 001 共有 84 个字段，只有 001 有 40 个，只有 007 有 13 个。98 vs 124 是两次不同响应的差异，不是同一响应的解析丢失。
- `capture-004` 是三类失败样本之一：真实解析器同样取不出数组（正文里 `<think>` 之后数组未闭合，括号深度不平衡），因此「解析器取不出」在真实数据上确实会发生。
- `capture-002/005` 是非 field 数组，`capture-003/006` 是 need/source/confidence 结构，都不是字段抽取响应。

本档同时记下一处**未成立的前提**（`known_gaps`）：「钉住顶层 `status=success` 的既有单测」在 2026-11-25 的全树检索中没有定位到——业务仓 `Java/meetus-api/src/test` 下 70 个测试文件里没有一条断言解析/提交响应的顶层 `status`；唯一对主源码改动敏感的守卫是 `config/InternalDetailLeakGuardTest.java`（扫描主源码里的裸 `throw new RuntimeException`）。run-61 记录的「改顶层 status → 586/1」其失败用例名未被任何留存物记录（全量单测的 surefire 报告是最后一次全绿那次，覆盖了更早的失败报告）。因此该写面按「定位后按定位结果写」给出：下一轮构建者须先用一次全量单测定位到具体文件与用例名并如实登记；若确认没有任何用例钉住顶层 status，就登记该事实，不得编造。

**2026-11-25 负责人裁定（第二轮）**：该项**撤回**——顶层 status 维持现状语义（顶层 success、失败信息走 remark），不为它改语义也不新写断言单测；本档 builder 写面里为它专设的 `config/InternalDetailLeakGuardTest.java` 一并撤回。`known_gaps` 第一条已改写为「已裁定、不再是下一轮待办」。同一轮另定：`diagnosis_year` 维持不授权 DDL（只走代码归一化，遗留登记）；下一轮业务轮（run-62）沿用本档并用 report 探针补齐 AC-005 的报告子条件；全局 lint 的 6 条既存报错授权清理（已清理，`eslint packages tests --max-warnings 0` 退出 0）。

## 六、2026-11-25 业务轮 run-62：本档的第一次实跑

run-62 是**本档生效后的第一个业务轮**，它按固定路线（prepare → 负责人批准 → plan → run）开跑。

**与本档的差异只有两条**（逐条写进任务书第五节，其余逐字沿用）：

1. **构建者命令去掉字段抽取探针** `chain-probe.mjs parse`——run-59／run-61 的 98 条抽取结果与其入库数据已在库中，本轮只跑报告探针；报告子条件只需要报告探针。
2. **轮次身份**：run-62；实例端口 `58051`、Core 端口 `58111`；临时根 `C:/Users/Public/maef-trial/run-62`；证据目录 `build/three-role-live/run-62/evidence`；尝试账本 `…/run-62/attempt-ledger/run-62-attempt.json`。

**机械核对（真实读数）**：run-62 的 `spec.roles` 与本档 `roles` 逐条比较——三个角色的 read／write 差异为空，commands 差异只有被去掉的那一条抽取探针；`buildRolePermissions` 对该包 `problems` 为空；任务书正文 8 908 字符，加上冻结的协作前缀共 **9 895 字符**（上限 20 000）；固定 `prepare` 退出码 **0**，冻结摘要 **495a57d766c5268ad498576a70e6be341b3b3edbd61e47b4345a66044936c81d**；固定 `plan` 退出码 **0**、`problems` 为空、材料齐备、尝试未占用。

**本档的模型选择口径**：负责人同轮说明「Build 自身已换用 MiniMax M3.1，MAEF team 不变」——按本项目的角色模型选择规范，**Build 自身模型不代表团队模型**，故三角色沿用 `minimax-cn-coding-plan-go` / `MiniMax-M2.7-highspeed`，且 `reuse=once`（仅本轮，不作项目沿用）。

**批准与执行分开**：批准记录 `docs/approvals/2026-11-25-run-62-owner-approval.json` 是**如实转录负责人答复**（`self_signed=false`、`transcribed_by` 助手），摘要与范围事实由程序从冻结包读出，不是手抄；业务结果以复核者报告原文为准，宿主轮末独立复算，人工验收不代签。
