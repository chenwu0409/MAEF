# 需求池现状核实与 MeetUs 下一轮前置评估（2026-11-24）

范围：核实 `docs/requirements/MAEF-followup-backlog.md` 顶部「2026-11-24 全量需求状态核对」表（36 项）；评估「用 MAEF 继续开发 meetusmvp」的前置条件与依次顺序。
依据：`.sop/tasks.json`（56 卡）、`docs/approvals/*`（负责人批准/验收记录）、各轮交付报告、MAEF 与业务仓库源码与运行现场实测。
**本文件是宿主准备文档，不是任务状态账本，不是验收，不自签任何状态。**

---

## 一、Codex 需求池现状表的核实结果

### 1.1 算术与结构：全部核对通过

| 核对项 | Codex 的说法 | 实测 | 结论 |
|---|---|---|---|
| 覆盖项数 | F-01…F-36 全覆盖 | 表体 36 行，F-01…F-36 连续无缺 | ✅ |
| 三态计数 | 8 已收口 / 21 部分完成或待验证 / 7 未正式实施 | 按表体 `核对状态` 列复算：已收口 8、部分完成 21、未正式实施 7 | ✅ |
| 优先级分布 | 高 19 / 中 14 / 低 3 | 按表体 `优先级` 列复算：高 19、中 14、低 3 | ✅ |
| 表体自洽 | 「已收口」只指当时约定范围 | 表首已声明，且每行「剩余缺口」列保留了未覆盖项（F-06 三个触发点、F-18/F-20 只含口径层） | ✅ |

### 1.2 逐行与唯一账本/批准记录对照

**「已收口」8 项 —— 7 项有负责人人工验收记录，1 项只有卡状态**

| 需求 | 关联卡（账本实测） | 人工验收记录 | 判定 |
|---|---|---|---|
| F-01 | B1-S1-Y `done/passed` | `2026-11-22-F-01-owner-acceptance.json` | ✅ 口径完整 |
| F-02 | B1-S1-V `done/passed` | `2026-11-20-F-02-owner-acceptance.json` | ✅ |
| F-06 | B1-S1-Z `done/passed` | `2026-11-22-F-06-owner-acceptance.json` | ✅ |
| F-18 | B1-S1-AB `done/passed` | `2026-11-22-F-18-owner-acceptance.json` | ✅ |
| F-20 | B1-S1-AB `done/passed` | `2026-11-22-F-20-owner-acceptance.json` | ✅ |
| F-21 | B1-S1-AA/AC/AD 三卡均 `done/passed` | `2026-11-22-F-21-owner-acceptance.json` | ✅ |
| F-27 | B1-S1-AF `done/passed` | `2026-11-22-F-27-owner-acceptance.json` | ✅ |
| **F-35** | B1-S1-AK `done/passed`、AL `done/passed` | **无 `*-owner-acceptance.json`**；只有 `2026-11-22-F-35-owner-change.json`／`-owner-decision.json`、`2026-11-23-F-35-owner-duty-adjust.json`／`-owner-confirm-and-approve.json` | ⚠️ **性质不同**：F-35 的「已收口」是**卡状态＋方向决定**口径，不是负责人对交付物的人工验收口径。表首「F-01/02/06/18/20/21/27 有负责人验收记录」的措辞其实已经把它排除在外，但「8 项已收口」这一计数会让人误读。建议表里把 F-35 标注为「卡口径收口（无人工验收记录）」。 |

**「部分完成／待验证」21 项 —— 状态描述与账本一致，3 处关联列需修正**

| 需求 | 账本实测 | 判定 |
|---|---|---|
| F-03 / F-04 / F-10 / F-19 / F-32 / F-05 / F-09 / F-16 / F-30 / F-34 / F-36 | AV/AU/AY/AX/AW/AR·AS/O·P·Q·T·W·AT/B1-S1·T/AJ·AP/AI/AM·AN·AO 与表体描述一致 | ✅ |
| **F-22** | 关联卡写作 `B1-S1-AF`，但 AF 实测 `done/passed`，**AF 是 F-27 的卡**；F-22 自己没有卡 | ⚠️ 关联列指向一张已收口的**别的需求**的卡，易被读成「F-22 已验证」。表体判「部分完成／待验证」是保守且正确的 |
| **F-13** | 关联卡写作 `B1-S1-AG`，实测 `planned/pending`，且 AG 的标题是「F-31／F-32／F-33 备料能力优化与运行期验证轮」；而「派发及部分时长可查」实际由 `B1-S1-Q`／`B1-S1-AT` 承载 | ⚠️ 关联列不精确 |
| **F-23** | 关联卡 `B1-S1-S` 实测 **`blocked/partial`**（不是 in_progress） | ⚠️ 表体未体现 blocked 状态 |
| **F-16** | 关联卡 `B1-S1` 实测 **`blocked/blocked`** | ⚠️ 表体只写「初始化已有」，未体现该卡 blocked |
| 其余 15 项 | — | ✅ 描述与账本、源码、报告一致 |

**「未正式实施」7 项 —— 核对无误**

F-08 / F-11 / F-12 / F-17 / F-28 / F-29 在账本中确无对应卡；F-15 只有 `B1-S1-AP` 的「仅草案部分」，与「数字分身代批未启用」的源码事实一致（`packages/maef-runner/src/prepare.ts` 只写模型偏好，不生成任何受托批准）。

### 1.3 结论

- **Codex 这张表的整体口径成立**：8/21/7 与高/中/低 19/14/3 全部复算一致，36 行逐行与唯一账本无实质冲突，表首「已收口只指当时约定范围」的免责写得到位。
- **需在表里点名的 5 处**：① F-35 无人工验收记录（口径不同）；② F-22 关联卡是 F-27 的卡；③ F-13 关联卡指向不对；④ F-23 的卡是 blocked；⑤ F-16 的卡是 blocked。
- 这 5 处都是**表述层面**的，不推翻任何一项状态结论。

---

## 二、MeetUs 下一轮的前置条件评估

结论先行：**36 项里真正的「需求级硬前置」只有 1 项（F-05 的三角色模型选择）；其余阻塞全部来自三类「输入」（负责人输入、宿主环境资产、业务仓库材料），不是来自需求编号。**

### 2.1 P1 负责人输入（开跑前必须拿到，缺一不可）

| 输入 | 现状（实测） | 依据 |
|---|---|---|
| **三角色 provider/model** | **无项目沿用记录**：`.maef/preferences/models/` 目录不存在（按业务项目真实路径 `F:\projects\meetusmvp\meet-us` 的 sha256 键查）。`prepare.ts:52-53` 在无选择时返回 `model_selection_required` 并拒绝 prepare | `AGENTS.md` 标准团队启动；`docs/plans/2026-11-23-role-model-selection.md` |
| 本轮一次性批准 | 新轮次 = 一次尝试（尝试账本、批准记录逐轮唯一），**不能重跑**；批准需绑定 spec 摘要 | `docs/host-operations.md` 规则四 |
| 本轮范围与写面 | 需新建业务项目任务卡（`MEETUS-002`），明确写面、白名单、AC、报告形态 | 业务仓库 `.sop/tasks.json` 现只有 `MEETUS-001`（done） |

**依据 AGENTS.md，一次性答复不等于许可记忆**：若你不想每轮重答，可以明确说「本项目沿用」并允许 `--remember-model`；否则每次都要问。

### 2.2 P2 宿主环境资产（业务仓库外；run-58 收尾时已按设计拆除）

实测当前状态：

| 资产 | 现状 | 影响 |
|---|---|---|
| MySQL 实例 | **未运行**：3306/33060 无监听，无 mysqld 进程，无 Windows 服务；**二进制与数据目录仍在** `F:\devenvironment\mysql-8.0.33-winx64\{bin,data}` | 隔离库 `meetus_it_r24` 需重建/校验；这也是 R-F30-50（run-58 期间 mysqld 被静默 terminate，根因未定位）的复现面 |
| 后端凭据文件 | **`app.properties` 已删除**（run-58 的 `start-backend.cmd` 明写「round 结束即删除」，实测 `C:\Users\Public\maef-trial` 下已无此文件） | 起服必需（库口令、JWT 密钥、口令盐）。角色不得读，**由宿主重建** |
| 后端服务 | 8082 未监听 | 探针类验收需先起服 |
| 可复用脚本 | **仍在** `C:\Users\Public\maef-trial\run-58\`：`build-backend.cmd`、`start-backend.cmd`、`login-probe.mjs`、`run-flutter-test.cmd`、`file-digest.mjs`、`maven-settings.xml` | 可直接继承；建议复制到新轮次目录并**改名/改路径**（旧路径含 run-58 字样，且轮次材料摘要要绑定新路径） |
| Flutter 真端到端 | `.runtime/` **为空**，缺 `.runtime/e2e_defines.json`；`adb`/`emulator` 不在 PATH，但**在** `F:\devenvironment\asdk\{platform-tools\adb.exe, emulator\emulator.exe}`，AVD `Medium_Phone.avd`（API 36.1）存在 | 真 E2E 可行，但需要：生成 e2e_defines、起模拟器、把 adb 目录写进脚本的环境变量 |
| 工具链 | `mvn` → `F:\devenvironment\apache-maven-3.9.12-bin\...\mvn.cmd`；`flutter` → `F:\devenvironment\flutter_windows_3.16.9-stable\flutter\bin\flutter.bat` | ✅ 可用 |

**这正是「打薄清单第③项：环境一次性资产化」**：把 DB 起停、空库重置、`app.properties` 生成、后端起服、探针、构建、flutter 测试固化成**一组固定脚本 + 一次重置动作**，每轮只做「重置 + 起服务」，否则会重演 run-58 的 3.5 小时备料空档。

### 2.3 P3 业务仓库材料（实测**已就绪**，不需要额外前置）

| 材料 | 实测 |
|---|---|
| 三件套 | `.sop/docs/constitution.md`（11,003 B）、`.sop/tasks.json`（11,417 B）、`.sop/docs/` 存在 |
| F-10 事实清单 | `docs/facts.json` 存在，4 条全为 `current`，**四个来源文件全部存在**（`docs/login-credential-contract.md`、`docs/runtime-acceptance-plan-20261114.md`、`SQL/README.md`、`docs/ci-readiness.md`）⇒ facts 的 fail-closed 检查可通过 |
| 权威验证命令 | `.github/workflows/ci.yml` 存在（facts 清单指明它是权威来源） |
| 仓库干净度 | `git status --short` 只有 3 项：run-58 改的 `Java/meetus-api/src/main/resources/application.yml`，以及宿主加的未跟踪 `.sop/`、`docs/facts.json` ⇒ 写面基线可精确建立 |
| Java 测试 | `Java/meetus-api/src/test/` 下 60+ 测试文件存在；`pom.xml:131-133` 的 surefire **默认排除** `LlmExtractPipelineRealTest`、`LlmModelRealTest`、`MiniMaxLongAudioRealTest`（真实外部测试需 `-P real-external-tests`＋`MEETUS_ALLOW_REAL_EXTERNAL_TESTS=1`）⇒ **`mvn clean verify` 可离线跑**，AC-056 的阻塞其实已经解除，只差把命令写进白名单 |

### 2.4 run-58 遗留项的现状复核（两条旧结论需要更正）

| 旧记录 | 本轮实测 | 结论 |
|---|---|---|
| 「`miniapp/app.js:7` 的 `API_BASE` 仍是 `http://localhost:8081`」 | `miniapp/app.js:14` 的 `globalData.apiBase` **已是 `http://127.0.0.1:8082`**；`8081` 只剩两处**兜底常量**：`miniapp/services/api.js:7`、`miniapp/pages/onboarding/bind-device.js:92`（`app.globalData.apiBase \|\| 'http://localhost:8081'`），在 globalData 已设时不生效 | **旧结论已过期**；兜底值本身无害，但若要做小程序端真机联调，值得顺手统一为 8082 |
| 「Java `mvn clean verify` 未跑（Tests are skipped.）」 | surefire 排除真实外部测试后，该命令可离线执行 | 阻塞点从「环境不支持」变成「白名单没这条命令」 |

---

## 三、逐项需求的前置判定

| 判定 | 需求 | 理由 |
|---|---|---|
| **硬前置（不做不能开跑）** | **F-05** | 三角色模型选择是 AGENTS.md 的开跑前提；本项目无沿用记录，prepare 会直接拒绝 |
| **准前置（必须与第一轮一起做，否则验不到）** | **F-10** | facts 装配只有真实投送才能观察（run-58 只到控制层） |
| | **F-32** | `check-output` 必须作为**固定形态命令进白名单**，否则角色用不了＝没验 |
| | **F-03 / F-04** | 预算追加接续、额度故障分类只有真实触发才验；F-03 的追加授权需你当场决定 |
| | **F-19（弱前置）** | **不阻塞**：Guardian 沿用 run-58 的「只跑白名单整串命令」即可保持独立性；只有要让 Guardian 跑**任意**验证脚本时才需要隔离执行器 |
| **不前置（可后置）** | F-01 / F-02 / F-06 / F-18 / F-20 / F-21 / F-27 | 已收口，不重复打开 |
| | F-30 / F-34 / F-35 | 流程规范已生效（标准入口接线 AP 待复核，正好在第一轮验） |
| | F-09 / F-23～F-26 | 面板显示类，与能否开发无关；R-F30-49 单独开卡 |
| | F-11 / F-12 / F-14 / F-15 / F-16 / F-17 / F-08 | 未实施或局部类 |
| | F-28 / F-29 | 发布包与提交边界；**不插队，但第一次整理提交前必须做** |

---

## 四、建议的依次顺序（一轮一卡一尝试，不并轮）

### 第 0 步（宿主，轮前；不消耗额度）
1. **环境资产化**：在 `C:\Users\Public\maef-trial\run-XX\` 固化脚本组 —— `reset-db.cmd`（起 MySQL + 重置空库 `meetus_it_r24`）、`gen-app-properties.cmd`（生成库口令/JWT 密钥/口令盐，**不落业务仓库、轮末销毁**）、`build-backend.cmd`、`start-backend.cmd`、`verify-java.cmd`（`mvn -o -s <settings> clean verify`，**离线**，排除真实外部测试）、`run-flutter-test.cmd`、`login-probe.mjs`、`file-digest.mjs`。目标：**轮前备料 ≤ 30 分钟**。
2. **业务任务卡 MEETUS-002** 落 `.sop/tasks.json`（需你批准范围），明确：写面、白名单、AC、流程、报告形态。
3. **写面基线**：对写面文件逐项固化 SHA-256（轮末逐项比对是「实现是否真落盘」的唯一判据）。

### 第 1 轮（真实运行，目标最小且可判）
- 目的：补齐 run-58 未闭合的 AC，同时验 F-10、F-32、F-04/F-03 的真实路径，并**首次在真实 run 上使用标准入口**（`prepare → plan → run`，即 B1-S1-AP 的待复核项）。
- 建议范围：Java `mvn clean verify` 真实跑通（AC-056）+ 小程序/Flutter 登录链路回归 + 把 `check-output` 用进交付前自检（F-32）+ 观察 facts 投送（F-10）。
- 写面建议：`Java/meetus-api/**`（受控子集）、`miniapp/services/api.js`、`miniapp/pages/onboarding/bind-device.js`（兜底 8081→8082，若同意）、`Java/meetus-api/target`、`Flutter/.flutter-plugins-dependencies`（`flutter test` 自身产物，需点名）。
- 白名单新增：`cmd /c C:/Users/Public/maef-trial/run-XX/verify-java.cmd`、`cmd /c node .../maef-cli/dist/cli.js work-loop check-output --role builder --file <固定草稿路径>`、`cmd /c git status --short`（已有）。
- **真 E2E 不放第 1 轮**：需要模拟器与 `e2e_defines.json`，属环境资产，放第 2 轮。

### 第 2 轮
- Flutter 真端到端（`emulator-5554` + `10.0.2.2:8082` + `.runtime/e2e_defines.json`）＋ Vue 端；仍不插 F-19 隔离执行器。

### 第 3 轮
- **F-03/F-04/F-13 真实暂停—预算追加—接续**：需要额度耗尽或人为触发暂停，你要提前准备一次「追加授权」决定与 `budget-grant` 文件；同时补 F-13 的可信额度/费用（目前只有派发数与时长）。

### 第 4 轮及以后
- **F-19**：决定是否投入隔离执行环境（docker / podman / Windows Sandbox）；不投入就把 Guardian 权限正式收窄写进规范并结案。
- **F-33**（glob 扩展）、**F-34**（报告可读性验收收口）、**R-F30-49**（桌面面板 `state_dir`）、**F-30** 直连接口。
- **F-29 / F-28**：发布前必做。

### 顺序理由
先用最小、可判、无需模拟器的真实轮次把「标准入口 + facts 投送 + 篇幅自检 + Java 真实测试」四件事一次验掉；把需要模拟器和额度耗尽的分别隔离成单独轮次，避免一轮失败就吃掉一次尝试；F-19 因为要引入系统组件，单独决策、单独轮次。

---

## 五、需要你拍板的事项（按阻塞程度排序）

1. **三角色 provider/model**（硬前置）：Morgan / Leo / Claire 各用哪个 provider+model；是否「本项目沿用」（可 `--remember-model`，否则每轮重问）。
2. **本轮范围与写面**：是否采纳第 1 轮建议范围（含 `miniapp` 两处兜底 8081→8082 的改动？含 `Flutter/.flutter-plugins-dependencies` 写面点名？）。
3. **预算与时限**：逻辑预算（run-58 是 14）、墙钟（run-58 是 3 小时）、是否允许一次「预算追加」演练。
4. **额度现状**：MiniMax 套餐当前是否可用？F-04 未接账户额度查询，恢复时刻只能靠你告知；额度不足会直接停轮。
5. **F-19**：是否投入隔离执行环境（不投入则本轮 Guardian 权限固定为「只跑白名单整串命令」）。
6. **需求池那 5 处表述修正**是否由我改（只改 `docs/requirements/MAEF-followup-backlog.md` 文字，不动任务状态）。
7. **仓库整理与提交**：是否授权（含 `o*.txt`/`out*.txt`/`Microsoft/` 残留处置）——这是 F-29 的前置。
