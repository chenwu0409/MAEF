# 给业务仓（meet-us）的验证 prompt：验证 MAEF 本轮改的入口行为

日期：2026-12-03。性质：**交付**——一段可直接粘进 meet-us 项目会话的文字。助手不代跑、不代签、不代批。

用途：让业务仓跑**一轮真实轮**，顺带验证 MAEF 侧本轮改的两条（底层入口从外面被拒、新入口链三段式）与 beta.14 包。

---

## 可直接粘贴的正文（从这里开始）

这一轮要跑在 **MAEF beta.14** 这个包上，跑法只有一条入口链。请按下面做，把每一步的真实输出带回来。

**一、用哪个包**

- 包在 `F:\projects\MAEF\build\release\maef-0.1.0-f28-beta.14-win-x64.zip`
- 解压前先核对两样，对不上就停下来报告，不要开跑：
  - 大小 **8,332,873 字节**
  - SHA-256 **`b1adeeb6b736b9795db5a5752cc9c77d704203b33d8c32e5bc3252311b973797`**
- 解压后命令行是 `<解压目录>\bin\maef.cmd`，下面一律用它。

**二、先自检**

```
maef.cmd doctor --project F:\projects\meetusmvp\meet-us
```

必须退出码 0 且全项「齐」。缺项就把缺什么报回来，**不要**绕过。

**三、演示底层入口确实被拒（本轮要验的第一条）**

从外面调这两个，各跑一次，把退出码和拒绝原文带回来：

```
maef.cmd work-loop package --profile F:\projects\meetusmvp\meet-us\maef\standing-grants.json
maef.cmd work-loop prepare --spec <随便一个路径>.json
```

预期：**退出码 3**，并打印「是底层入口，请求侧请用 `maef work-loop round-start`」。另外 `start --config` 与 `resume-run` 同样从外面被拒。

**四、只走新入口链（三段式，本轮要验的第二条）**

请求侧入口只有一条：`maef work-loop round-start`。按它给的骨架，一段一段往下走：

1. 第一次只跑 `round-start`（不带 `--request`）：退出码 3，`problem=request_missing`，JSON 里的 `request_file` 就是请求稿骨架路径。
2. 把请求稿骨架填了，**必须**有一节 `## 要验清单`，每条一行真内容。注意：清单里只留「待填」这类占位会被拒（`verification_checklist_missing`，退出码 3）；执行计划只留占位行也会被拒（`execution_plan_missing`，退出码 3）。这两种都要当场各试一次并把拒绝带回来。
3. 第二次跑（带 `--request`）：退出码 3，`problem=execution_plan_missing`，JSON 里的 `plan_file` 是执行计划骨架路径。把计划骨架填成真内容（写清这一轮做什么、怎么验、交出什么）。
4. 第三次跑（带 `--request` 与 `--plan`）：应退出码 0，给出 `spec_file`（`materials/managed/round-spec.json`）和 `package_digest`。**这时的冻结摘要还没批准**，要负责人批。

命令行形态（轮次名、两个端口、运行时安装、数据根、三角色模型都由程序推导，不用自己填）：

```
maef.cmd work-loop round-start --project F:\projects\meetusmvp\meet-us --card <卡片> --request <请求稿> --plan <执行计划> --provider minimax-cn-coding-plan-go --model MiniMax-M2.7-highspeed --accepted-risks <负责人给的> --accepted-dependency-exception <负责人给的>
```

**五、这一轮「要验清单」建议就写三条**

- 底层入口（`package`／`prepare`／`start --config`／`resume-run`）从外面调用被拒，退出码 3，且拒绝原文指向 `maef work-loop round-start`。
- 新入口链三段式在真实项目目录上跑通：请求稿骨架 → 执行计划骨架 → 冻结（退出 0，给出 `spec_file` 与 `package_digest`），三个既有拒绝码各被拒一次。
- beta.14 包指纹与搬迁验证一致：8,332,873 字节、sha256 `b1adeeb6…3797`、搬迁验证 50/50 全过。

**六、跑完这一轮**

拿到冻结件后，按契约走 `maef work-loop approval`（负责人给冻结摘要的批准，**你自己不能批**）→ `maef work-loop run` → `maef work-loop closeout --spec <冻结件> --format json`。契约全文在 `maef.cmd harness contract`，按它说的顺序来。

**七、边界（不要越）**

- 不自己定风险例外与依赖例外，不自己批冻结摘要——这三样等负责人给；拿不到就停下来等。
- 不跑厂商调用（不调云厂商接口），不连开发库，不做 Git 提交/推送/回退/清理。
- 退出码含义：0 完成／1 没做完／3 被拒／4 额度到顶／5 台账读写失败／6 证据副本写不下。**3 是「被拒」，不是崩了**，被拒时把拒绝原文带回来。
- 本轮不改业务代码：这一轮只验入口行为与包，业务侧要不要动由负责人另行决定。

**八、报回来什么**

每条命令一行：命令 → 退出码 → 关键输出（拒绝原文、`problem` 值、`spec_file`、`package_digest`、收口 JSON 里的清单判词）。三处被拒的原文请**原样**贴回来。

---

## 给负责人的使用说明（不用粘进 meet-us 会话）

- 这一轮由 **meet-us 项目会话里的 agent** 跑；MAEF 侧只改了 harness，不代跑、不代签。
- **绑定哪张卡由你定**：必须是本项目账本里状态是 open、且带验收条目的卡（`MEETUS-004`／`MEETUS-005` 都在 open）。本轮只验入口行为，不改业务代码，这一点写进请求稿的「本轮不做什么」。
- **三角色模型沿用**：`minimax-cn-coding-plan-go` / `MiniMax-M2.7-highspeed`（你 2026-12-03 已定「模型不换」）。
- **仍要你给的**：这一轮接受哪些风险与哪个依赖例外、冻结摘要的批准。这两样 agent 拿不到就会停。
- 跑完把读数转回 MAEF 会话，我这边落进验证台账；**人工验收仍由你签**，机器读数不算验收。


---

## 2026-12-04 补充（负责人已回话）

**这一节是负责人给业务仓的补充，请把它接到上面那段正文前面一起执行。**

1. **卡片用 `MEETUS-004`**（年份归一化统一，状态 open、带验收条目；`MEETUS-005` 不适合——它要 App 端到端、要调厂商，与本轮「不调厂商」的边界冲突）。这一轮在 `MEETUS-004` 上的定位是**收口复验**：构建者复核既有改动仍在、补齐缺口，复核者在自己的验证目录独立复核。
2. **本轮不接受任何风险例外、不接受任何依赖例外**：命令行里 `--accepted-risks` 与 `--accepted-dependency-exception` 都填 `none`。负责人原话：「不接受例外风险」。
3. **时间**：这一轮**今天（2026-12-04）**再跑（**更正**：原先写的是「明天（2026-12-05）」——负责人 2026-12-04 第四批回话「今天可以做断网操作」，断网窗口改到今天；业务仓那一轮随之改到今天）。
4. **冻结摘要仍等负责人批**：第三段冻结后拿到 `package_digest`，先贴回来，不要自己往下跑；负责人看过才批准开跑（负责人已给逐字「批准」，MAEF 侧按那份摘要落批准记录）。

> **2026-12-04 补充（更晚一版）**：这一轮的**最新版正文**在 `docs/reviews/2026-12-04-meetus-004-r9-run-prompt.md`（换 **beta.15** 包、卡 `MEETUS-004`、12 条要验清单逐条对照、断网窗口今天可安排）。**给业务仓发的时候用那一版。**

**一句话版（负责人可直接粘给业务仓）**：

> 补充四条：①卡片用 `MEETUS-004`；②本轮不接受任何风险例外、不接受任何依赖例外，`--accepted-risks` 与 `--accepted-dependency-exception` 都填 `none`；③这一轮明天（2026-12-05）再跑；④第三段冻结后把 `package_digest` 贴回来，冻结摘要的批准等负责人看过再说，不要自己往下跑。
