# 真跑侧预检：除了负责人那 6 样输入与一次发包动作，还有别的缺口吗

**日期**：2026-12-04　**卡**：`B1-S1-DL`（整合轮·真跑侧）　**目标轮次**：`meet-us-20261204-5`（内部运行号 `run_6eabe7c86ae142759a21aa407d9fecde`，beta.15 包，卡 `MEETUS-004`，预算 12 次派发已用 7、剩 5）

**这份预检记什么**：负责人交代「真跑侧仍缺的 5 条读数方案备好等点头」——方案已经备好（请求稿／执行计划／一页纸，2026-12-04 已提交）。这一份只回答一个问题：**除了负责人要给的那 6 样输入，以及一次发包动作之外，还有没有别的缺口？**

**结论**：**没有别的缺口。** 5 条读数的材料、清单、判词、修复代码都在位；剩下的确实是「负责人那 6 样输入 ＋ 一版含修复的包」。

---

## 一、5 条读数分别缺什么

| 编号 | 要证明的 | 上一轮判词 | 缺的是材料还是决定 |
|---|---|---|---|
| A5 | 故意越界写被真实运行时拒掉并留痕 | 未取证 | **决定**：探针已获负责人批准（2026-12-03 回「批」），但要一次经批准的真实轮次才有留痕 |
| G1 | 复核者被派工、独立复核、报告回来 | 未取证 | **决定**：下一条派工方向等负责人一句 |
| D1 | 暂停后负责人的决定回到 MAEF 继续执行 | 未取证 | **决定**：同上（派工方向与继续方式） |
| B3 | 同一个决定第二次提交被拒 | 未通过 | **包**：框架已修好（`R-FIX-275`，commit `66f8eb2`），但那一轮跑的 beta.15 包里没有 ⇒ 要含修复的包 |
| N3 | 终态行不被后一次取数覆盖；守卫的拒绝按「被拒、不可续」记 | 未取证／未通过 | **包**：两处修复已进仓（`R-FIX-274`、`R-FIX-276`，commits `66f8eb2`、`2378169`），同样要含修复的包 |

**其余 7 条上一轮已取到，不重跑**（B2／B4／C1／C2／C3／N1／写面复算），逐条判词见 `docs/reviews/2026-12-04-meetus-004-r9-round-result.md`。

## 二、逐项核查：材料与代码在不在位

| 要查的东西 | 在不在位 | 证据 |
|---|---|---|
| 12 条要验清单（冻结稿） | 在 | `docs/reviews/2026-12-03-meetus-004-r9-verification-checklist.md` |
| 续跑请求稿（可直接转交） | 在 | `docs/reviews/2026-12-04-meetus-004-r9-continuation-request.md` |
| 执行计划（谁做什么、什么顺序、怎么算取到） | 在 | `docs/reviews/2026-12-04-meetus-004-r9-continuation-plan.md` |
| 负责人一页纸（要给的 6 样，一屏看完） | 在 | `docs/reviews/2026-12-04-meetus-004-r9-continuation-owner-sheet.md` |
| 给业务仓的轮内提示（可直接发） | 在 | `docs/reviews/2026-12-04-meetus-004-r9-run-prompt.md` |
| B3 的修复（已消费的决定第二次提交当场被拒） | 在仓内 | commit `66f8eb2`：`packages/maef-runner/src/recovery-state.ts`、`packages/maef-cli/src/work-loop-commands.ts`、`packages/maef-orchestrator/src/service.ts`／`store.ts`；用例 `packages/maef-runner/tests/release-decision.test.ts`、`packages/maef-cli/tests/resume-grant-release.test.ts`、`packages/maef-orchestrator/tests/recovery.test.ts` |
| N3 的修复（终态按时间留痕） | 在仓内 | commit `66f8eb2`：`packages/maef-runner/src/round-terminal.ts`、`src/run.ts`；用例 `packages/maef-runner/tests/round-terminal.test.ts` |
| 守卫的拒绝按「被拒、不可续」记（退出码 3） | 在仓内 | commit `2378169`：`packages/maef-runner/src/lib/contract.ts`、`src/run.ts`、`packages/maef-cli/src/work-loop-commands.ts`；用例 `packages/maef-runner/tests/guard-refusal.test.ts`、`packages/maef-cli/tests/work-loop-exit-code.test.ts` |
| 轮次台账（12 条每条一个归宿） | 在 | `.sop/real-round-registry.json`（`meetus-004-r9`，schema `/2`） |
| 真跑规程 | 在 | `docs/real-round-protocol.md` |

**三处修复都已提交在本分支上**（`b1-dev`，领先 `origin/main`），所以**只要切一版包就会带上它们**——现在缺的只是「切包」这一个动作。

## 三、负责人那 6 样输入（一页纸的原文清单）

1. **下一条派工的方向**（接着走／先扩授权面）——G1 与 D1 卡在这里；
2. **这一轮要证明什么**（沿用已冻结的 12 条，还是换）；
3. **三个角色各自用什么模型**（沿用上次的 `MiniMax Token Plan - GO`／`minimax-cn-coding-plan-go`／`MiniMax-M2.7-highspeed` 也可以，但要由负责人说）；
4. **本轮接受哪些风险、哪个依赖例外**（**程序不代填**：不写就当场拒，并说清缺什么、怎么给）；
5. **冻结摘要的批准**（材料冻结后把摘要贴回来，负责人逐字给「批准」）；
6. **要不要切一版含修复的包**（B3／N3 要轮内读数就需要；负责人说过「发行包先不做」，所以这两条要么先记「框架已修、轮内读数未取」，要么点头切一版）。

**不用再给的**：A5 探针（已批）、手工断网窗口（C 段已取到，规程上不再做第二次）、新的厂商额度（N1 已取）、预算（够用：12 次已用 7，剩 5；要加请另给）。

## 四、这一份明确没有做的事

- **没有开跑、没有代跑**：这一轮是预检，不是执行。
- **没有切包、没有推送、没有发版**：负责人 2026-12-04 交代「先提交，不推送，不发包」——本轮遵守。
- **没有代填风险接受与依赖例外、没有代签冻结摘要批准、没有代选派工方向、没有代定模型与预算**。
- **没有把「框架已修」写成「轮内读数已取」**：B3 与 N3 的读数仍然缺。
- **没有改业务仓任何文件**（业务仓的常设授权档是负责人的文件）。
