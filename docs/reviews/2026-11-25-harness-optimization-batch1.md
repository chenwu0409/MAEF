# 2026-11-25 第一批 harness 提效优化（框架侧）：实现、验证与边界

本文件是负责人 2026-11-25 指令中「第一批 harness 提效优化」三项的**唯一汇总复核记录**。它只记真实发生的事：做了什么、真实测试结果是什么、哪些部分**没有**形成强制约束。

---

## 一、做了什么

### 目标 1：薄 Build 控制入口接线（真实报告／真实审批来源／固定 resume）

| 事项 | 落点 | 行为 |
|---|---|---|
| 能力边界（TypeScript 正式实现） | `packages/maef-cli/src/build-control.ts` | 只有两个动作：`report` 与 `resume`。请求里出现 shell／路径／argv／retry／release／policy 等字段一律 `CONTROL_INVALID_REQUEST`；目标（run_id＋package_digest）在创建时绑定，请求无法指向别的轮次。 |
| 真实只读报告 | `packages/maef-cli/src/build-control-adapters.ts` → `readRoundReport({specFile, runId})`（`packages/maef-runner/src/report.ts`） | 复用标准只读报告，不新写复算脚本、不读角色正文、不返回原始报错。 |
| 真实审批来源 | `readApprovalDecision()`（只读 `docs/approvals/`）＋`findRoundApproval()`（按 scope＋digest 找**该轮已有**的批准记录） | 决定必须来自真实批准目录下的文件，字段必须齐：status=approved、action=continue_existing、原 run_id/package_digest、观察指纹、source、note、expires_at；**任何额外字段都拒绝**（权限/预算变更无法夹带）。 |
| 固定 resume | `resumeRoundCommand()`（`packages/maef-cli/src/round-commands.ts` → runner `resumeRound`） | 继续走标准 runner：原批准、原 deadline、原绑定、原预算、原租约与未知效果检查都由既有 runner 继续执行；本包没有另写进程/会话生命周期代码。 |
| 跨进程重复消费 | `consumeDecisionOnce()`（独占创建标记文件 `wx`） | 决定只会被花掉一次；第二个进程拿到同一个决定时被拒（`CONTROL_DECISION_CONSUMED`），且**不自动重试**。 |
| 状态变化与原轮绑定 | 控制体内 | 执行前**再读一次**报告，指纹变了或决定过期 → `CONTROL_STATE_CHANGED`；报告里的 run_id 与绑定的 run_id 不一致 → `CONTROL_RUN_MISMATCH`；属于别的轮次/别的包的决定 → `CONTROL_DECISION_REQUIRED`。 |
| 命令行入口 | `maef build-control report｜resume｜decision-draft` | `decision-draft` 只写**草稿**（status=draft、source/note 为空），草稿本身不是批准。 |

### 目标 2：每轮材料由程序生成，并与常设授权档做差异检查

- `maef work-loop package`（`packages/maef-cli/src/round-materials.ts`）从常设授权档＋轮次身份生成 spec／config／instance-config／role-models／baseline-before／package-facts，运行时摘要与指令文件摘要**从磁盘读**，不手抄。
- **差异检查由程序做**：`compareWithGrant()`／`compareSpecWithGrant()` 逐项比较本轮 read／write／commands／network 与常设授权档，输出 `removed`／`added`／`excluded_by_owner`；并检查每个条目是否落在授权档的 ceiling 之内。命令行：`maef work-loop grant-check --spec <file> --profile <grant.json> [--facts <file>]`。
- `maef work-loop approval`（从冻结包＋负责人答复生成批准记录）与 `maef work-loop recompute`（轮末写面复算）已在此前批次实现，本轮补齐了基线形状：`baseline-before.json` 改为 `{roots, files}`（旧的扁平 map 仍可读），复算改用 `readBaseline()`，新增空目录里的新文件不再看不见。
- Build 侧只提供原始需求、项目与本轮差异，不复制历史脚本、不预写 Morgan 的实现方案；新增权限/模型/费用/预算仍按实际批准处理。

### 目标 3：最小效率统计

- `maef efficiency --evidence <dir> [--package-root <dir>] [--approval <file>]`（`packages/maef-cli/src/efficiency-stats.ts`）**只读既有证据**（`dump-events.json` 等），不新增模型调用、不轮询、不启动进程。
- 按阶段分列：准备（材料写入时间跨度）、负责人决定（材料→批准记录）、团队执行（完成态派工的发送→完成窗口）、等待（被拒派工窗口＋派工之间的空档）、纠错（`answer.repair_requested`→下一次派工发送）、恢复（有暂停事件才给）、收尾（最后一次答复→`run.completed`）、Build 活动（运行期间宿主写下的文件数）。
- **无证据即 unknown**（`known:false`、`ms:null`），不用 0 冒充。
- **派发次数只报次数**（prepared/claimed/sent/completed/failed/rejected + 答复计数），并附固定说明：这不是 Token 数，也不是套餐扣量。

---

## 二、真实测试结果（本轮实际执行的命令）

| 命令 | 结果 |
|---|---|
| `npx tsc -b tsconfig.build.json --force` | 退出码 **0** |
| `npx eslint packages tests --max-warnings 0` | 退出码 **0** |
| `npx vitest run`（全量） | **103 个文件通过 / 1583 通过 / 1 跳过**（此前为 99 文件 / 1555 通过 / 1 跳过；本轮新增 4 个文件、28 项测试） |
| `npx vitest run packages/maef-cli/tests/build-control.test.ts` | **12/12 通过** |
| `npx vitest run packages/maef-cli/tests/build-control-cli.test.ts` | **5/5 通过** |
| `npx vitest run packages/maef-cli/tests/grant-comparison.test.ts` | **6/6 通过** |
| `npx vitest run packages/maef-cli/tests/efficiency-stats.test.ts` | **5/5 通过** |
| `maef work-loop grant-check`（run-63 的 spec × 常设授权档 × package-facts） | 退出码 **0**；唯一差异＝负责人自己撤掉的 `chain-probe.mjs parse`（`excluded_by_owner`），`outside_ceiling` 为空 |
| `maef efficiency --evidence build/three-role-live/run-62/evidence --package-root build/three-role-live/run-62 --approval docs/approvals/2026-11-25-run-62-owner-approval.json` | 退出码 **0**；墙钟 2 150 298 ms；准备 52 860 ms、负责人决定 68 024 ms、团队执行 1 597 404 ms、等待 552 811 ms、纠错 551 ms、收尾 0 ms；恢复 **unknown**（run-62 没有暂停事件）；派工 9（完成 5／拒绝 4） |

`maef work-loop package` 已用新代码重跑 run-63 的备料（未启动）：`baseline-before.json` 为新形状（249 个文件、4 个 root），`package-facts.json` 内含程序算出的差异。

**未跑的**：`pnpm run verify` 未整体执行（`security` 仍红为 HEAD 既有的 `picomatch`／`minimax` 公告；`integration`／`plugin` 未跑）。**没有真实模型运行、没有供应商调用、没有 Git 写入、没有 DDL、没有改业务仓任何文件。**

**顺带修好的既有问题**：`examples/work-loop-envelope.json` 的 `output_contract` 缺上一批加进 schema 的两个必填字段（`field_limits`／`enums`），`python scripts/validate-kit.py` 因此失败。已补齐（该示例文档没有 `maxLength`／`enum`，故两处为空对象，与 `limitsAndEnumsOf()` 的输出一致），修后 `validate-kit.py` 退出 0（schemas 15/15、正例 15、反例 131、任务卡 62、依赖无环）。

---

## 三、尚未形成强制约束的部分（如实报告）

1. **普通 Build 仍可绕过这个入口**。薄入口是「可用且受约束的路径」，不是「唯一的路径」：本包明确禁止改全局 OpenCode 配置，因此无法阻止普通 Build 直接调用通用工具或另写脚本。预览版 README 第 5 条即已声明这一点，本轮**没有**改变它。任何「Build 已被隔离」的表述都不成立。
2. **观察指纹不是数据库版本号**。指纹是收窄报告的摘要，不是账本版本；「再读一次」与真正执行之间仍有竞态窗口，最终状态检查与租约仍由既有 runner 负责。
3. **决定消费锁的语义是「先花后执行」**：锁在 resume 之前建立。若 resume 本身失败，决定视为已花掉，需要负责人给出**新的**决定，程序不自动重放（这是有意的：避免重复执行未知副作用）。
4. **差异检查只覆盖四个面**（read／write／commands／network）与 ceiling 的覆盖关系；不比较材料正文，也不校验批准记录之外的口头授权。
5. **效率统计拆不出「角色在干活」与「宿主在等」**：账本没有角色侧时钟，统计里只能把在飞窗口整体归给某一侧并写明这一点。**Build 自身的时间无处可查**（只有它写下的文件是证据），所以该项在无文件证据时是 `unknown`。
6. **依赖审计门禁仍红**（HEAD 既有），`R-FIX-04` 例外仍需每轮重签；基线化方案（`security-baseline.json`）未实现。
7. **严格 Guardian shell 隔离未验证**（O-10，卡 `B1-S1-AX`）；`diagnosis_year` 类型不一致、顶层 status 恒 success、厂商侧 98 条仅构建者单方实测等已知限制**未**因本包而根治。

---

## 四、下一次小任务如何验证提效

建议下一个**小**任务用同一个固定命令链走一遍，并只比较三组数字（不新增统计口径）：

1. **每轮准备**：跑 `maef work-loop package` → `prepare` → `plan`，记录本文件「目标 2」中的准备阶段毫秒数与本轮手写脚本数（预期：**0 个手写 `make-*`**）。
2. **每轮纠错**：用 `maef efficiency` 读同一轮的 `answer.repair_requested` 计数与「等待」毫秒（预期：相对 run-62 的 4 次退回、552 811 ms 等待有下降；`dispatch_scope` 的 network 投影与输出契约的 `field_limits`/`enums` 应各消掉一类退回——**注意：这两个字段只在本轮之后的轮次可见效果**）。
3. **薄入口**：在 run-63 之类的小轮上，让 Build 只用 `maef build-control report` 取状态；用 `maef build-control decision-draft` 生成草稿、由负责人填成批准后 `maef build-control resume` 继续；验收点是**同一个决定第二次被拒**（`CONTROL_DECISION_CONSUMED`）、**状态变化被拒**（`CONTROL_STATE_CHANGED`）、**别的轮次的决定被拒**（`CONTROL_DECISION_REQUIRED`）。

口径固定：这三组数字都由 `maef efficiency` 与 `maef work-loop grant-check` 产出，不由人复述。

---

## 五、这一包没有做的事

- 没有启动任何新的真实团队任务（run-63 只备料，未 prepare/plan/run）。
- 没有代签验收：run-61／run-62 的 `acceptance` 仍是 `not_assessed`；业务结论仍由 Morgan 组织、Leo 实现自测、Claire 独立复核。
- 没有改业务仓三件套与业务仓 `.sop/tasks.json`；没有改角色规范正文（`policies/coding-team.json` 未动）。
- 没有 Git 写入、没有发布、没有部署、没有新增依赖、没有改全局 OpenCode 配置。

---

## 六、独立复核的六项发现与一次性修正（2026-11-25，卡 B1-S1-BG）

独立复核原文：`docs/reviews/2026-11-25-harness-batch1-independent-review.md`。该复核指出本文件第一～三节的三项目标**尚不能作为可信默认路径**，并给出六个根因。本节逐项记录**修法、行为证据与真实退出码**；原复核文件**一字未改**。

| 发现 | 根因（复核原文） | 修法 | 行为证据（真实读数） |
|---|---|---|---|
| **H1-01** 审批来源仍由调用者选定 | CLI 允许任意 `--approvals-dir`；适配器只读目录里的 JSON，`source` 非空即可，`approved`＋自述来源能通过校验 | 删除 `--approvals-dir`（出现即退出 2）；可信目录固定为 `repositoryRoot()/docs/approvals`，请求只能命名决定；决定复用 **runner 的 `readApproval`** 做七项核验＋`scope` 等于绑定轮次；可信源落在本轮写面内 ⇒ `CONTROL_APPROVAL_SOURCE_UNSAFE` | `repro-decision-after-fix.mjs`：合成记录被拒（`the approval record does not name the scope of the run (MAEFRUN-APR-003)`），真实记录被接受；`build-control-cli.test.ts` 断言带 `--approvals-dir` 退出 2 |
| **H1-02** 同一实际决定换文件名可再次消费 | 消费标记依据 decisionId 文件名 | 身份改为**内容派生**（12 项批准绑定字段的 sha256，不含文件名与 note）；标记按身份摘要**独占创建**且**不删除** | 跨进程并发：两个子进程调用已构建的适配器，1 胜 1 负（`CONTROL_DECISION_CONSUMED`）；别名重放：`repro-decision-after-fix.mjs` 的 `copy_under_another_name` 被拒 |
| **H1-03** 材料可被静默覆盖 | 备料／批准／复算直接覆盖同名文件 | 四类写入（材料包／批准记录／复算结果／决定草稿）全部**先查存在性再独占写入**；半包失败回滚本轮自建文件 | `repro-package.mjs`（原反例保留）：第二次 `packageRound` 失败，脚本随后因 `baselineFile` 为 null 抛 TypeError、退出码 1；`repro-package-after-fix.mjs`：`second=false`、`baselineChanged=false`、`newFileNowInBefore=false` |
| **H1-04** 复算的写面判定与执行期不一致 | 复算自己拼前缀，把 bare path 当目录 | 改用 `@maef/orchestrator` 的 `parsePathRule`／`isInsideScope`，区分精确路径／单层 `/*`／递归 `/**` | `repro-materials.mjs` 的 `BARE_PATH`：`outsideWriteFace` 含 `src/unapproved.txt`；另有相邻前缀、穿越、越界反例，以及一条与 `checkScopeSubset` 逐项比对的用例 |
| **H1-05** 缺角色／缺基线仍可返回「无越界」 | 比较与复算对缺失输入宽容 | `compareWithGrant` 缺任一角色即 `ok=false`；复算新增 `coverage`／`conclusion`，缺角色或基线不覆盖任何目录即失败，旧扁平基线标 `shape="flat"` | `repro-materials.mjs`：`MISSING_ROLES=false`、`EMPTY_ROOTS` 为 `ok=false`＋`conclusion="unknown"`；CLI 复算只在 `conclusion==="clean"` 时退出 **0**，其余退出 **3** |
| **H1-06** 统计编造未知 | 无证据写 0；文件写入跨度被称为工作时间；纠错阶段起止不明 | 阶段改名 `material_write_span_*`（只称 WRITE SPAN）；恢复由 `run.paused`→`run.resumed` **实测**，缺 resume 即 `unknown`；`PhaseStat` 增 `from`／`to`／`overlaps`／`partial`；新增 `phases_note` | `repro-materials.mjs` 的 `RECOVERY`：`known=true, ms=100000`；另有「有 pause 无 resume ⇒ unknown」用例；**未新增**任何模型轮询或计时系统 |

**真实退出码（逐条进程读数，`build/reviews/harness-batch1-20261125/cli-h1-evidence.json`）**：请求指定批准来源 ⇒ **2**；草稿覆盖已存在文件 ⇒ **3**（原文件逐字未变）；账本缺失时的 report ⇒ **3**（`CONTROL_UNAVAILABLE`，什么都没启动）；复算发现写面外变更 ⇒ **3**；复算基线不覆盖任何目录 ⇒ **3**；读完整且写面外无变更 ⇒ **0**。

**本轮读数**：`npx tsc -b tsconfig.build.json --force` 退出 **0**；`npx eslint packages tests --max-warnings 0` 退出 **0**；`npx vitest run` 全量 **104 文件 / 1611 通过 / 1 跳过**（修正前 103／1583／1）；定向 5 文件 **56/56**；`python scripts/validate-kit.py` 退出 **0**；SOP `sync`／`check`／`guard` 退出 **0**（L0）。

**这一节没有闭合的**：可信批准目录 `docs/approvals/` **仍在仓库之内**——请求不能自选来源了，但**存储**仍在可写范围里；本轮只加了一层「可信源不得落在本轮写面内」的检查，**没有**把它移出仓库、**没有**建立签名体系；**普通 Build 仍可绕过薄入口**（禁止改全局 OpenCode 配置，`R-FIX-117` 仍开放）；观察指纹非账本版本号（`R-FIX-118`）；依赖审计门禁仍红（`R-FIX-04`）；薄入口的真实续跑路径**仍未在真实轮次上跑过**；本轮**没有**真实模型运行、没有供应商调用、没有 Git 写入、没有改业务仓任何文件、没有改角色规范正文，**未代签验收**。
