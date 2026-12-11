# MAEF 框架待优化点盘点（2026-11-25）

盘点依据：run-62 的真实运行与独立复算、run-61 的终审记录、以及已有的两份评审（`docs/reviews/2026-11-24-build-bottleneck-audit.md`、`docs/reviews/2026-11-24-build-live-contract-check.md`）。本文只列**有实测证据**的点，并给可执行方案；已记过的事不重复发明。

> **2026-11-25 落地状态（本文件其余部分保持盘点原样）**：O-6 已变成框架固定命令（`maef work-loop package｜approval｜recompute｜grant-check`）；O-4（`dispatch_scope` 补 network）与 O-5（`output_contract` 补 `field_limits`／`enums`）已在代码与 schema 中就位（**只在本轮之后的轮次可见效果**，改常量的那一轮跑的是旧值）；另新增两项负责人指令的实现——薄 Build 控制入口接线（O-11 的可做部分）与最小效率统计。**O-11 仍未闭合**：普通 Build 仍可绕开薄入口（不改全局 OpenCode 配置），只能做到「可用且受约束的路径」。汇总记录见 `docs/reviews/2026-11-25-harness-optimization-batch1.md`，风险条目见 `.sop/docs/risk.md` 的 R-FIX-117…R-FIX-121。

证据强度分三档：**实测**（本轮或前轮跑出来的数字）、**结构性**（读代码与材料即可判定）、**已知**（此前已登记，本文只做定位）。

---

## 一、我引入的两个缺陷（已修好，但它们暴露了一类模式）

### O-1 helper 的顺序是「先破坏、后验证」

**实测**：run-61 结束时后端 8082 **在听**。run-62 的构建者调 `build-and-restart.cmd`，该脚本**先停后端再打包**，而重启要的凭据文件路径写错（默认 `%MAEF_TRIAL_DIR%\secrets.cmd` 不存在，真件在 `%MAEF_TRIAL_DIR%\run-59\secrets.cmd`）⇒ **把在跑的服务停掉且起不来**（实测 8082 由在听变为不在听）。构建者 3 次复现同一失败，报 `Could not resolve placeholder 'MEETUS_JWT_SECRET'`。整轮因此零厂商调用、报告子条件未闭合。

**已做**：新增 `check-backend-env.cmd` 前置校验——在停任何东西之前先确认变量可解析，只打印**缺失的变量名**、不打印值；`start-backend.cmd` 改为按「显式路径 → trial 根 → run-59 材料目录」顺序解析凭据文件。实测：缺件时退出 1 且**不停后端**；正常时后端恢复监听。

**方案（建议）**：把「先验证可恢复、再破坏」写成所有 helper 的统一纪律，并加一条机械断言——**任何以 stop 开头的 helper 必须先有对应的 preflight 步骤**，由 `scripts/validate-kit.py` 或一条新测试守住。

### O-2 助手依赖会话里被重定向的 `%USERPROFILE%`

**实测**：隔离会话把 `USERPROFILE`/`HOME`/`HOMEDRIVE`/`HOMEPATH` 指向实例家目录（`packages/maef-runner/src/lib/env.ts` 的 `HOME_ENV_KEYS`）。`reparse-llm-capture.cmd` 用 `%USERPROFILE%` 找 maven 仓库 ⇒ 角色里必然 `no-slf4j-api-jar`。构建者换 4 个工作目录复现一致，**诊断方向被误导**（真因是环境重定向，不是工作目录）。

**已做**：改用操作系统接口 `[Environment]::GetFolderPath('UserProfile')` 取真实用户目录（会话里仍拿得到），`MAEF_M2_REPO` 可覆盖。实测：重定向 `USERPROFILE` 下退出码 0、归因输出逐字不变。

**方案（建议）**：把这条写成助手编写规范并加机械检查——扫描 `templates/rounds/helpers/**`，凡用 `%USERPROFILE%`／`%HOME%` 的行必须成对出现一次「用 OS 接口取真实目录」的替代。

---

## 二、每轮都在重复付出的代价（结构性）

### O-3 业务仓三件套的命令表与常设授权档**互相矛盾**

**实测**：run-61 与 run-62 的**第一次**派工都被整份拒绝，原因相同——编排者申请了业务仓宪法第八节里的**旧命令**（`run-59/build-backend.cmd` 等），而本轮获准的是 MAEF 侧新 helper。程序实测：run-62 宪法命令表里的 **11 条** build/test/probe 命令**没有一条**在本轮获准范围内。

**为什么贵**：拒绝是「整份退回」而不是「裁剪可用部分」，每轮多耗一次派工（预算 1 次）＋数分钟，而且发生在轮子的最前面。

**方案（建议，三选一，按代价排序）**：
1. **最小**：任务书加一句「宪法第八节的命令表是上一轮的，本轮以本任务书第 X 节为准」。零改动，但靠文字约定。
2. **中**：框架把 `dispatch_scope` 里的获准命令**写进宪法投影**——即每轮给三件套的副本打上本轮的命令表（写入业务仓仍需单独授权）。
3. **彻底**：三件套不再承载命令表，命令表只由常设授权档＋任务书承载，宪法只留规则。

### O-4 `dispatch_scope` 不是获准范围的完整投影

**实测**：`dispatchScopeOf()`（`packages/maef-orchestrator/src/dispatch-scope.ts`）只投影 read／write／commands，**不投影 network**；而 `network` 是策略的三个维度之一。后果：编排者无从判断「network 是空的」还是「没写」，于是每轮都可能申请未获准的 network——run-61 申请 `127.0.0.1`、run-62 申请 `api.minimax.cn`，两次都是整份退回。

**方案（建议）**：在 `dispatch_scope` 里补 `network`（空数组即「未授予」）与一句 `network_meaning`。改动面小（1 个文件＋1 条 schema），直接消掉一类每轮固定支出。

### O-5 输出契约的长度上限与枚举取值只在**事后**才显形

**实测**：run-62 复核者两次被退回——一次 `artifacts[1].kind`／`artifacts[3].kind` 不在契约枚举内、且 `test_evidence[0].result` 是契约外字段；一次 `summary` 超过 4000 字符。run-61 同类：`$.instruction expected at most 5200 characters`、`$.summary expected at most 4000 characters`。

**为什么贵**：角色在**回答之前**拿不到生效的边界（枚举取值、字符上限），只能靠被退回来学。每轮每个角色都要交一次学费。

**方案（建议）**：`output_contract` 里补两个显式字段——`field_limits`（每字段的生效字符上限）与 `enums`（枚举字段的取值），像 `instruction_target`／`instruction_max` 那样在信封里直接给出。

### O-6 每轮仍要手写材料脚本

**实测**：本轮又写了 `make-package.mjs`／`make-approval.mjs`／`recompute-after.mjs` 三个宿主侧脚本；两轮累计 6 个 `make-*`（`build/` 下累计 781 个文件、140 MB）。它们不是业务测试，但每轮都要维护；run-60 的失败（手抄 sha256 失配）正是它们要防的病。

**方案（建议）**：把三件事变成框架固定命令——`maef work-loop package`（从常设授权档＋轮次身份生成 spec／config／role-models）、`maef work-loop approval`（从冻结包＋负责人答复生成批准记录）、`maef work-loop recompute`（轮末写面复算）。**收益**：每轮从「手写脚本」变成「调命令」，并且摘要失配这一类缺陷从根上消失。

### O-7 风险台账已经不可用

**实测**：`.sop/docs/risk.md` 现有 **114 节／115 个 R-FIX 编号／479 KB**，且是逐轮追加的散文；没有「当前开放项」这一层可执行视图（`risk.md` 里同一个 `R-FIX-04` 在多轮被反复重写）。

**方案（建议）**：拆成两份——`risk.md` 只留**结构化开放项表**（编号／状态／责任人／闭合条件／证据），逐轮叙事另存 `docs/reviews/YYYY-MM-DD-<轮次>-risk-narrative.md`。否则新风险只会继续沉底。

### O-8 仓库自检不是全绿，`R-FIX-04` 每轮重签一次

**实测**：`pnpm run verify` 里 `pnpm run security` 仍红（依赖审计 `picomatch`／`minimatch`，HEAD 既有）。因此每轮都要重新接受一次「依赖限定例外」，批准记录里每轮重写一遍同一句。

**方案（建议，两选一）**：
1. 升级这两个依赖（需要依赖变更授权）。
2. 把「已知公告」做成**基线文件**（`security-baseline.json`，列出被接受的公告与其到期日），门禁按基线判定 ⇒ 例外不再逐轮重签，而是到期才重签。

### O-9 轮次证据只存在于本机磁盘

**实测**：`build/` 在 `.gitignore` 里 ⇒ 60 多轮的证据 JSON、冻结包、批准记录副本**都不进版本库**；`docs/approvals/` 未被忽略但也未提交（本项目全程无 Git 写入）。一次 `git clean` 或换机，全部轮次证据归零。

**方案（建议）**：把每轮的**证据摘要**（不是全部原始文件）落到一个可提交的目录（`docs/rounds/<run-id>/evidence-summary.json`：run_id、摘要、账本读数、报告 outcome、复算结果），原始大文件仍留本机。

---

## 三、已知的结构性残余（此前已登记，本次只做定位）

- **O-10 Guardian 的 shell 隔离未验证**：`checkGuardianWorkspace` 在声明了 `guardian_verification_root` 时会直接拒绝复核者的 shell／network；run-62 与 run-61 都没有声明它，所以复核者带着命令在跑——**这正是「严格复核者隔离」尚未闭合的证据**。相关卡 `B1-S1-AX`。
- **O-11 Build 规范靠自觉**：`policies/build-assistant.md` 是规范文本，程序不强制。两份评审（`build-bottleneck-audit`、`build-live-contract-check`）都指出：Build 仍会临场读源码、查二进制、写恢复脚本。相关卡 `B1-S1-AP`／`B1-S1-AZ`。
- **O-12 轮次材料不入版本库**（见 O-9）。

---

## 四、建议的优先级与代价

| 编号 | 事项 | 代价 | 收益 | 证据 |
|---|---|---|---|---|
| O-4 | `dispatch_scope` 补 network | 极小 | 消掉每轮 1 次整份退回 | 实测（2 轮） |
| O-3.1 | 任务书声明「宪法命令表是上一轮的」 | 极小 | 消掉每轮 1 次整份退回 | 实测（2 轮） |
| O-5 | `output_contract` 补字段上限与枚举 | 小 | 消掉复核者每轮 1–2 次退回 | 实测（2 轮） |
| O-1/2 | helper 纪律（已修）＋机械守卫 | 小 | 防同类复发 | 实测 |
| O-6 | 三件事变成框架固定命令 | 中 | 每轮省掉手写脚本 | 实测（2 轮 6 脚本） |
| O-9 | 轮次证据摘要落可提交目录 | 小 | 证据不随磁盘归零 | 实测 |
| O-8 | 依赖审计基线化或升级 | 小/中 | 例外不再逐轮重签 | 实测 |
| O-7 | 风险台账拆表＋叙事另档 | 中 | 风险不再沉底 | 实测 |
| O-10 | 复核者隔离 | 大 | 严格复核的硬条件 | 已知（AX 卡） |
| O-11 | Build 行为程序化 | 大 | 根治「Build 抢活」 | 已知（AP/AZ 卡） |

---

## 五、这一轮没有做、也不该由我单方面做的事

- 没有改业务仓三件套（`constitution.md` 等）——那是业务仓的资产，需负责人单独授权。
- 没有改 `policies/coding-team.json` 的正文、没有改角色规范。
- 没有 Git 写入、没有提交、没有发布。
- 没有代签人工验收：run-61 与 run-62 的 `acceptance` 仍是 `not_assessed`。
- 没有为 run-62 的失败编造业务结论：**报告子条件未闭合**，这是事实。
