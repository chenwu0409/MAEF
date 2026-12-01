# 改动说明：F-02 最小可核验成果交接（2026-11-20 结项）

> 这是「代码改动说明和测试保存实际结果」这一类事实的**权威来源**。它是事实清单（`docs/facts.json`）里 `change_note` 类的一条事实；别的文档不重复它的内容。

## 改了什么

| 文件 | 现在的 sha256 | 改动 |
|---|---|---|
| `packages/maef-orchestrator/src/contracts.ts` | `7253daaf7948b0d6cd23789a95f6a4fbfc5e05dfa3bd9603f92c1623f1b18e2b` | 报告体的**按版本必填检查**（0.2.0 的五个字段）与固定错误原文；0.1.0 报告仍可读 |
| `packages/maef-orchestrator/src/protocol.ts` | `063f9b8c2296e243cc440737b11e96b3d233e2e7c72376fb331f1d76974788ec` | 信封版本 `0.5.0`：交接带**结构化 artifacts**（`kind`/`path`/`version`/`digest`）与四个可核验字段 |
| `packages/maef-orchestrator/src/service.ts` | `901440d2da4dfc4d78db03beb953dba1ab2068c7c917a1ba29cd7e2fc19c959e` | 交接层：把交付**原样**交给下一个角色（`contentOfReport`／`artifactListOf` 只写真实存在的键） |
| `packages/maef-orchestrator/tests/contract.test.ts` | `e1dbe276f8f20d0b798ff2e48219c1fde3a165b00b37b8b43e39ef8d3949f425` | 版本化必填、错误原文、0.1.0 兼容与「无 `digest` 的 artifact 也过得了信封契约」的断言 |
| `packages/maef-orchestrator/tests/workflow.test.ts` | `05870a0fc09b65003d0dae9f1b9b2ee2b1963ee2cde49d0a224f3c9dceeb3fa1` | 端到端：交接信封带四个可核验字段；`digest` 缺失时仍能过契约 |

## 跑过的测试与实际结果

- `pnpm exec vitest run packages/maef-orchestrator/tests/contract.test.ts` → 退出码 0。
- `pnpm exec vitest run packages/maef-orchestrator/tests/workflow.test.ts` → 退出码 0。
- `python scripts/validate-kit.py` → 退出码 0（`schemas_meta_valid 14`、`positive_fixtures 14`、`negative_mutations_rejected 125`）。

## 真实运行的证据

- run-28（实现轮）、run-29（交接层补齐）、run-30（宿主崩溃修复）、run-31（验收轮·第四次，`run.completed`，退出码 0）。
- 宿主侧独立复核正本：`docs/reviews/2026-11-20-run-31-result.md`。

## 人工验收与遗留

- **人工验收已签**：负责人 2026-11-20 的书面答复「签署 F-02 人工验收通过」，记录 `docs/approvals/2026-11-20-F-02-owner-acceptance.json`（`self_signed = false`）。
- **本轮之后仍未实现（已决待实现，排入 F-10）**：`R-FIX-72`(b)「0.2.0 的 `artifacts` 至少 1 项」与 D3「按交付版本注入 0.2.0 的必填集合」。
- **与本改动无关的既有遗留**：`R-FIX-29`／`30`／`31`／`33`／`34`–`40`／`41`／`55`／`56`／`59`／`76`／`77`／`78`／`79`／`80`；F-03 的 `resume` note 通路未通。
