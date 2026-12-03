# 给业务仓 Agent 的改名 prompt（复核者的验证目录统一到一个名字）

日期：2026-12-03 ｜ 性质：**交付物**。这一段文字交给**业务仓自己的 Agent** 去执行；MAEF 那边**没有代改业务仓任何一个文件**，也不该代改。

---

## 给负责人的使用说明（不用粘进业务仓会话）

- 下文「**从这里开始复制**」之后是 prompt 全文，粘到 `F:\projects\meetusmvp\meet-us` 项目的会话里即可。
- 这件事很小：**只改业务仓里三处**（一处 helper、一处遗留空目录、一处授权档里的注释文字），不改任何业务代码、不改任何测试、不改授权档的实质内容。
- 负责人已经定过口径：**复核者的验证目录只留一个名字**——`Java/meetus-api/src/test/java/maef/guardian`（旧名 `com/meetus/guardian` 不用了）。
- 为什么是这个方向：旧名 `com/meetus/guardian` 在业务包 `com/meetus/**` 里面，而 `com/meetus/**` 是**修改者（施工角色）的写面**；框架硬性要求**复核者的写面与修改者的写面不重叠**，否则整轮被拒。所以复核者的验证目录必须住在 `maef/guardian` 这棵树上。现行常设授权档 `maef/standing-grants.json` 已经是这个新名。
- 业务仓那边**不用改**的：`maef-data/prep/standing-grants-v1.json` 里的旧名是 2026-11-27 的历史快照，**历史不改写**。

---

## 从这里开始复制

你在 **meet-us** 业务仓里做一件很小的事：**把复核者的验证目录统一到一个名字**。只改下面列出的地方，别的都不动。

### 一、为什么要做（背景，一句话）

复核者的独立验证目录历史上用过两个名字：旧名 `Java/meetus-api/src/test/java/com/meetus/guardian/`、现名 `Java/meetus-api/src/test/java/maef/guardian/`。**现在实际在用的是现名**（现行常设授权档 `maef/standing-grants.json` 写的就是 `Java/meetus-api/src/test/java/maef/guardian`）。旧名有两个问题：一是它在业务包 `com/meetus/**` 里面，而那是**施工角色的写面**，两边的写面重叠会让整轮被框架拒掉；二是两个名字并存，helper 找请求文件时会先看旧名，读的人也会以为复核者的验证目录在业务包里。

### 二、要改的三处（只这三处）

1. **helper 的候选路径去掉旧名**
   - 文件：`maef-tools/maef-request.mjs`
   - 现状：`requestCandidates` 里同时列了旧名（`.../src/test/java/com/meetus/guardian/maef-requests/<name>.json`）与现名（`.../src/test/java/maef/guardian/maef-requests/<name>.json`）。
   - 要做：**删掉旧名那一项**，只留现名；文件顶部的注释也一并改掉（注释里那两行「guardian 在哪个目录」要只写现名，并把「旧目录」的说明删掉或改写成「现在只有这一个位置」）。
   - **不要改这个文件的行为**：查找顺序（先找修改者的 `Java/meetus-api/target/maef-requests/`、再找复核者的 `maef/guardian/maef-requests/`）、「取最新那个」「在输出里点名用的是哪个文件」这三件事一个字都不动。

2. **删掉磁盘上遗留的空旧目录**
   - 目录：`Java/meetus-api/src/test/java/com/meetus/guardian/`
   - 现状：它**已经是空目录**（里面没有文件，Git 也不跟踪空目录，所以它在 `git status` 里看不见）。
   - 要做：把这个空目录删掉。**如果它里面还有任何文件，先停下来报告，不要删文件。**

3. **常设授权档里那行提到旧名的注释**
   - 文件：`maef/standing-grants.json`，字段 `roles.guardian` 附近的 `note_on_helper_request_files`（一行说明「helper 认这两个位置（旧目录 …）」的那句）。
   - 要做：**只改这一句注释文字**，把它提到旧目录的地方改成就说现在这一个位置。
   - **一个字都不许动这个档的其它部分**：路径清单、命令清单、额度、读面、写面、厂商调用上限、`verification_root` —— 全部原样保留。这个档是负责人的文件，**实质内容改了就是越权**。

### 三、不要动的地方（列出来是为了不踩）

- **业务源码与测试**：`Java/meetus-api/src/main/java/**`、`Java/meetus-api/src/test/java/**` 下一律不改（`maef/guardian/` 下的复核用例也不动）。
- **`maef-data/prep/**`**：这是历史备料件，`standing-grants-v1.json` 里的旧名是 2026-11-27 当时的历史快照，**原样保留**（改历史记录就是改证据）。
- **`.sop/**`、`maef/**` 里除上面第 3 条以外的内容**、Flutter 侧、SQL 侧、文档侧：一律不动。
- **MAEF 仓（`F:\projects\MAEF`）**：一个字都不动。
- **不做 Git 写入**：不 `commit`、不 `push`、不 `add`、不 `reset`、不 `clean`、不 `stash`。改动留在工作区即可，交给负责人自己看。
- **不调任何云厂商**（ASR／LLM／报告一概不调）、**不连开发库**、**不跑模拟器用例**。

### 四、怎么验（只跑业务仓自己的固定命令）

跑完改动后，在业务仓根目录依次跑：

```
cmd /c maef-tools\verify-all.cmd
cmd /c maef-tools\surefire-summary.cmd
cmd /c git status --short
cmd /c git diff --stat
```

要报回来的读数（**报数字与原文，不报「应该没问题」**）：

1. `verify-all.cmd` 的退出码与结尾那行 `Tests run: …, Failures: …, Errors: …, Skipped: …`；
2. `surefire-summary.cmd` 的 `totals`（tests／failures／errors／skipped）与 `green`；
3. **用例数与汇总数是否一致**（两个数不一样就是有陈旧报告，把差额的来路说清楚）；
4. 报告里出现的测试类里**还有没有旧包名 `com.meetus.guardian.*`**；如果有，说明 `Java/meetus-api/target/surefire-reports/` 里还留着旧名的陈旧报告文件——按负责人已经定过的规矩「跑前清空」，**只清这一个目录**，不要 `mvn clean`，然后把清理前后的文件数报出来；
5. `git status --short` 与 `git diff --stat` 的原文（应当只看到上面第 1、3 条改动；第 2 条是空目录，Git 看不见，属正常）。

### 五、结论怎么写（给负责人看的）

按这个顺序写，每条一行：

- **改了什么**（第 1／2／3 条逐条写清改前是什么、改后是什么）；
- **没改什么**（把上面第三节列的东西逐条确认「未改」）；
- **读数**（第四节那五条，逐条给数字或原文）；
- **发现的问题**（有没有发现别的口径不一致；发现了就如实报，**不要自己顺手改**——先报给负责人）。

### 六、边界（最后一句）

**这一轮只做改名。** 不改业务行为、不改测试断言、不改授权档的实质内容、不做 Git 写入、不调厂商。任何一处你判断「该不该改拿不准」，就**停在那里报告**，由负责人裁定——不要自己决定。
