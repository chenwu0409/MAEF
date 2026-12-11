# 常设授权档一次性修正请求：批次 G（白名单新增三条命令 ＋ 写面 `target/**`）

> **状态：已批准（2026-11-25，负责人原话「都批准」）——§1.1 与 §1.2 已生效；§1.3 未生效（见文末批示栏）。**
>
> 常设授权档 `templates/rounds/standing-grants.json` 是**已批准的授权面**；改它＝改授权，助手**不得**擅自改，也**不得**把自己写的这份提案当成批准。本文件是那次批准的来源：负责人写下**原话**，助手把它逐字登记进授权档的 `amendments`。
>
> - 批准人：负责人（MAEF 项目所有者）。
> - 批准日期：2026-11-25。
> - 批准来源：负责人原话「都批准」。
> - 关联风险：`R-FIX-155`（写面裸路径）、`R-FIX-156`（检索能力缺口）、`R-FIX-147`（两套写面语义不一致）、`R-FIX-135`（白名单写足迹宿主不可验证）。

---

## 1. 要改的是哪几行

文件：`templates/rounds/standing-grants.json`（`profile_id: meetus-verify-rhythm-v1`）。

### 1.1 白名单：新增三条命令（`roles.builder.commands` 与 `roles.guardian.commands` 各加三条）

理由：这三条是**机械化、可复跑、参数走请求文件**的命令，角色跑的是**一条整串命令**，因此白名单**只需一条**，而不是每条参数组合一条。

| 拟新增的命令整串 | 作用 | 参数从哪来 |
|---|---|---|
| `cmd /c F:/projects/MAEF/templates/rounds/helpers/search.cmd` | 检索项目内的文本（根目录＋模式＋是否大小写敏感＋是否正则＋扩展名过滤＋条数上限） | 请求文件 `search.json` |
| `cmd /c F:/projects/MAEF/templates/rounds/helpers/surefire-summary.cmd` | 读 surefire 报告，出每类用例的计数、总数与失败清单 | 环境变量（报告目录） |
| `cmd /c F:/projects/MAEF/templates/rounds/helpers/file-digest.cmd` | 读请求文件里的若干文件，出 sha256／字节数／行数（**绝不打印文件内容**） | 请求文件 `digest.json` |

**请求文件写在各角色自己的写面里**（这是复核者也能用的关键）：

- 构建者：`<project>/Java/meetus-api/target/maef-requests/<name>.json`
- 复核者：`<project>/Java/meetus-api/src/test/java/com/meetus/guardian/maef-requests/<name>.json`（在其验证根内，满足 D1(b)／D4）

命令读**最新**的那个请求文件，并在输出里**写明用的是哪个文件**；一个都没有时以退出码 2 拒绝并打印两个候选位置。

### 1.2 写面：`Java/meetus-api/target` → `Java/meetus-api/target/**`

**现状**：`roles.builder.write` 里写的是裸路径 `Java/meetus-api/target`。`parsePathRule` 把裸路径判为 `exact`（`packages/maef-orchestrator/src/policy.ts:118`），`nativeResources` 对 `exact` 只给该路径本身（`packages/maef-adapter-opencode/src/role-permissions.ts:204`）。**它不包含其下的任何文件。**

**实锤读数（run-66r2）**：

- builder 往 `target/` 写文件被 runtime 拒 **8** 次（`maef-targeted-tests.txt`、`zz-probe.txt`、`surefire-reports/zz.txt`、`target/classes/zz.txt` 等）；
- builder 被迫改由 Maven 运行期里的**测试类代写** `target/maef-targeted-tests.txt`——写足迹因此不落在角色的工具轨迹里，宿主无法核对；
- 轮末 `work-loop recompute` 退出码 **3**（`changes_outside_write_face`），`files_before` 803 → 825，`outside_write_face` **144 条全部**在 `Java/meetus-api/target/**` 下（surefire 报告、jar、class 等构建产物）；`coverage.complete=true`。

**这不是越界，是授权档的表达错误。** 拟改为子树语义 `Java/meetus-api/target/**`，与运行器 `verify_write_face` 的前缀语义（`packages/maef-runner/src/lib/write-face.ts`）一致。

**需要负责人裁定的部分**：把 `target/**` 整体交给构建者，等于把构建输出目录（含 Maven 产出的 class／jar／报告）开放为可写。这符合「构建者本来就在造这些东西」的意图，但**确实扩大了写面**——因此要负责人明确批准，而不是助手顺手改。

### 1.3 复核者的定向验证能力（可选，负责人可只批准上面两项）

run-66r2 复核者的第二条申请是「定向只跑**我自己那一类**测试」：白名单里 `verify-target.cmd` 已在，但目标清单文件 `Java/meetus-api/target/maef-targeted-tests.txt` 由**构建者的测试类**在 Maven 运行期写入，**复核者没有 `target/` 写面**，于是它无法指定自己要跑哪一类。

可选修法（择一或都不采）：

- **甲**：把 `Java/meetus-api/target/maef-targeted-tests.txt` 单独给复核者可写（**只此一个文件**，不是整个 `target/**`）；
- **乙**：给 `roles.guardian.write` 加 `Java/meetus-api/target/**`，让复核者能自己写目标清单（**扩大面更大**）；
- **丙**：不加写面，改为在 `verify-target.cmd` 里读一个**复核者验证根内**的目标清单（需要改脚本，改动面比前两者大）。

助手**不推荐**在没有负责人意见的情况下自行选定，因此只把三种选项摆出来。

---

## 2. 明确**不**请求的东西

| 不请求 | 理由 |
|---|---|
| 网络面（任何角色的 `network`） | 本批不需要；run-66r2 厂商调用 0 是既有事实 |
| 复核者的**任何**源码写面（除上面 1.3 择一） | 复核者只应写自己的验证根 |
| `git status --short` 以外的任何 Git 命令 | Git 写入仍然**不授予**；`not_granted` 里那条保持原样 |
| 凭据的读取或打印 | 保持 `not_granted` |
| ASR／上传转译路径、tags／analyze | 保持 `not_granted` |
| 删除操作、DDL 改动 | 保持 `not_granted` |
| 任何**角色自带参数**的检索命令（`findstr`／`Select-String`／`dir /s` 等） | 换命令面而非放宽白名单；检索能力由 `search.cmd` 提供 |

---

## 3. 批准之后，宿主会做什么（**不会**做什么）

**会**：

1. 把上面三处改动写进 `templates/rounds/standing-grants.json`，并在 `amendments` 里登记负责人的**原话**、日期与批准来源（本文件的路径）；
2. 相应更新本提案的状态为「已批准」，并在 `.sop/docs/risk.md` 的 `R-FIX-155`／`R-FIX-156` 与 `.sop/docs/risk-triage.md` 里把分类从 `owner_decision` 改为闭合（分类变更**由负责人原话驱动**，助手不自行改）；
3. 在下一轮真实轮次里验证：角色**用 `search.cmd` 而不是被拒的 shell 检索**；builder 能正常写 `target/`；轮末 `recompute` 不再因 `target/**` 报 144 条越界。

**不会**：

- 不会因为「命令已批准」而自动通过轮次的验收（验收是负责人的判断）；
- 不会替负责人裁定本提案之外的任何 `owner_decision` 条目；
- 不会在批准前把任何一条命令提前放进白名单。

---

## 4. 负责人批示（**已写下原话**）

- 裁定（批准全部／批准部分／不批准，逐条说明）：**批准全部**——§1.1（白名单新增三条命令）与 §1.2（写面 `target/**`）已按本文件落进 `templates/rounds/standing-grants.json`，并登记进 `amendments`。
- 若只批准部分，具体是哪几项：（不适用）
- 若 1.3 择一，选哪一个（甲／乙／丙／都不）：**未点名，故未生效**。§1.3 的三个选项互斥，原话「都批准」没有指名其中一个；且甲、乙都要把复核者的写面放到它的验证根之外，与 2026-11-25 裁定 D1(b)／D4（复核者写面限于自己的验证根）冲突，程序会拒绝该轮次。助手不代选、不扩大写面；丙（改 `verify-target.cmd` 读复核者验证根内的目标清单）仍可用，等负责人点名。
- 负责人原话（已被逐字登记进常设授权档的 `amendments`）：**「都批准」**
- 日期：**2026-11-25**

---

*本提案由助手 2026-11-25 依据批次 G 的裁定与 run-66r2 的真实轮次读数写成；同日负责人在此写下原话「都批准」，助手据此修改了常设授权档并逐字登记了那条原话。助手未代签，未代批，未扩大提案之外的任何面；§1.3 未生效，等负责人点名。*
