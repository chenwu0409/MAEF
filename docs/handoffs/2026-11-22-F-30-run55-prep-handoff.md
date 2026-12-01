# 交接：F-30 甲方案（两条路径各补跑一轮）的当前状态 —— run-55 已备料并过门禁，**尚未开跑**

- 日期：2026-11-22。任务卡：`B1-S1-AJ`（F-30）。批次：EB-W13。
- 本文件性质：**状态交接**。它不构成验收结论、不构成对比结论、不构成任何批准。

---

## 一、一句话现状

**负责人 2026-11-22 选定了「甲：两条路径各补跑一轮」。** **路径 B 的补跑轮（run-55）材料已备齐、额度已探、四道门禁已过，但**尚未开跑**；**路径 A（run-53）**已重新备料、**等 run-55 跑完并做隔离之后**才开跑。**F-27 的人工验收已由负责人本人签署，F-27 已收口。**

## 二、已完成的事（可核对）

| 事项 | 状态 | 出处 |
|---|---|---|
| run-52（路径 B 第一次尝试）收尾落档 | 完成 | `docs/reviews/2026-11-22-run-52-result.md` |
| run-52 的台账回填（5 处） | 完成 | 任务账本／风险台账（第三十九次）／状态块／需求池／批次计划 |
| **F-27 人工验收**：负责人书面答复「签署 F-27 人工验收通过」→ 逐字转录 | 完成 | `docs/approvals/2026-11-22-F-27-owner-acceptance.json`（`self_signed = false`） |
| 负责人定案「甲」→ 登记进台账 | 完成 | 任务账本 `B1-S1-AJ`、需求池 F-30 定案节、风险台账（第四十次）、状态块 |
| **run-55（路径 B 补跑轮）材料** | 完成 | `build/three-role-live/run-55/`（长清单／任务书／执行计划／三个证据脚本／`tools/charcount.mjs`／`baseline/baseline.md`） |
| **run-53（路径 A）材料（重新备料）** | 完成 | `build/three-role-live/run-53/` |
| 额度探测（开跑前） | 完成：**HTTP 200、无 2056** | 凭据只走 `MINIMAX_API_KEY_STARTER`，值未打印、未落盘 |
| run-55 四道门禁 | 完成：`validate-kit.py` 0／**GATE3 PASS**／**GATE4 PASS**（8 封／138917／最大 33457） | 批准记录 `docs/approvals/2026-11-22-run-55-owner-approval.json`（`self_signed = false`，摘要 `d22055f6…`） |
| run-52 交付物隔离 | 完成：已归档到 `build/three-role-live/run-52/evidence/` 与仓库外，仓库里那个文件已清空 | `isolate55.mjs` |

## 三、下一步（**按顺序执行，不要跳步**）

1. **开跑 run-55（路径 B 补跑轮）**：
   ```
   node "C:\Users\<user>\AppData\Local\Temp\opencode\maef-attr\round.mjs" sup  "C:\Users\<user>\AppData\Local\Temp\opencode\maef-attr\r55.recipe.json"
   node "C:\Users\<user>\AppData\Local\Temp\opencode\maef-attr\round.mjs" launch "C:\Users\<user>\AppData\Local\Temp\opencode\maef-attr\r55.recipe.json"
   ```
   监控用：`node "C:\Users\<user>\AppData\Local\Temp\opencode\maef-attr\wait5x.mjs" run-55 3600`（**开跑后不要写仓库**；轮窗口内宿主对仓库零写）。
2. **run-55 收尾**：宿主独立复算 → 落档正本 → 台账回填（这四份材料是 `docs/plans/2026-11-22-F-30-comparison-contract.md`、`docs/reviews/…-run-55-result.md`）。
3. **做隔离（run-55 → run-53 之间）**：把 run-55 的交付物 `docs/compatibility-tests-plain.md` 归档到仓库外并把仓库里那个文件清空（参照 `isolate55.mjs`，写一个 `isolate55b.mjs`）；**run-53 的只读面不得含 run-52／run-55 的任何产物**（现在的配方已保证：只读面＝run-51 的历史面 ＋ 本轮目录 ＋ 三份只读输入 ＋ 交付物）。
4. **开跑 run-53（路径 A）**：先 `node baseline.mjs run-53`（**隔离之后**再取基线）→ `round.mjs gen r53b.recipe.json` → `approve` → `gate` → `gateb` → `sup` → `launch`。
   **注意**：run-53 的材料在第一版冻结之后**又被重新写过一次**（加了「交付物可读／数字符／基线」三句）⇒ `package_digest` 变了 ⇒ **必须重新 `approve`**（新的批准记录仍是 `self_signed = false`，只转录负责人书面答复）。
5. **两轮跑完**：宿主独立复算 AC-F30-1 – AC-F30-10 → 盲评（`blind.mjs` prepare→打分→reveal）→ 落档 `docs/reviews/…-run-53-result.md` → 风险台账追加 → 任务账本／状态块／需求池／批次计划回填 → 跑 `python scripts/validate-kit.py`。

## 四、本轮修掉的三处宿主缺陷（`R-F30-7`／`8`／`9`）

1. **交付物进三角色只读面**——run-52 停摆的直接原因（只给了写权限，复核者读不到）。做法：配方里 `added_read` 加 `docs/compatibility-tests-plain.md`；长清单 §四与任务书同步写明。
2. **白名单加数字符命令**——`node build/three-role-live/{{RUN}}/tools/charcount.mjs docs/compatibility-tests-plain.md`（输出 JSON：字符数／行数／字节数）。「≤8000 字符」从此**实测**，不估算。白名单由 7 条变 **8 条**（长清单与配置逐字同序同数，GATE3 已验）。
3. **开跑前留基线快照**——`build/three-role-live/{{RUN}}/baseline/baseline.md`（HEAD、`git status --short` 行数、只读输入与交付物的哈希与字符数、`AGENTS.md` 哈希），角色可读，用来独立判断「哪些变化是本轮造成的」。

## 五、必须知道的已知偏差与限制（如实写明，不要在结论里抹掉）

- **轮次号与先后顺序不一致**：路径 B 补跑用 **run-55**（较大），路径 A 仍用 **run-53** ⇒ **先跑 run-55、后跑 run-53**（这样后一轮的只读面才不会被前一轮污染）。这是准备阶段的同日更正，**不是事后改写**。
- **任务书变长**：路径 B 803→**928** 字符、路径 A 2020→**2180** 字符（各多三句）。薄契约阈值由 800 放宽到 928（Morgan 依常设授权定案，**负责人可推翻**）。
- **每路径只 1 次、只 1 类任务（文档改写，不是代码实现）⇒ 只给方向，无统计意义**；**不得推广到别的任务类型**。
- **token 口径**：合同里记的是「不可得 ⇒ 不下省 token 结论」。**新观察（尚未验证能否用于本组）**：额度探测时服务商的直连返回体里**带 `usage.total_tokens`**（本次 207）。这**不等于**轮次账本里有 token 口径；轮末复算时应先查轮次账本／事件里有没有 token 字段，再决定 M5 能不能记。**查不到就仍记「未能验证」**，不得臆算。
- **`R-F30-10`**：run-52 轮窗口内 `.git/objects` 多出 5 个游离 blob（已核实是既有文件内容，无提交／无分支改动／无暂存）⇒ 卫生结论只能写「有游离对象写入，但无提交、无分支改动、无暂存」，**不得写「Git 写入 0」**。
- 框架**没有**自然语言需求规划通道、轮内**不能**先审计划再执行（`R-FIX-92`）⇒ 两轮的「负责人事前确认计划再执行」这一段**本组依旧不验证**。
- **不得说的话**：不推广单样本、不说省 token、不说少一层必然更快更省；每份材料**明写「这次没证明什么」**。

## 六、仍然未闭合的（一条也没有因为本次工作而闭合）

`R-FIX-107`（额度面，每次开跑前仍须探额度）／`R-FIX-116`／`R-FIX-109`／白名单 glob 通配位（归 `B1-S1-AH`）；F-19 依赖项是 **L3 缺口，不得判为缺陷**；**「没有别的缺陷」**（任何一轮都不证明这一点）。

## 七、纪律（不变）

凭据只走 `MINIMAX_API_KEY_STARTER`（不读值／不打印／不落盘）；批准记录只转录负责人书面答复、`self_signed = false`、绑本轮 `package_digest`、24h 内有效；**每轮新标识／新端口／新临时根／新尝试账本／新批准记录／新 `package_digest`**；**失败即停、保留现场、不重跑同一轮、不扩权**；**无 Git 写入／发布／部署／生产访问**；宿主不代签人工验收、不自签批准、不签发风险例外；不切 provider、不降级模型；`.sop/tasks.json` 是唯一任务账本。
