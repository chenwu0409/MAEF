# B1 会话绑定评审修复结果（b1cc141 → 本地提交）

日期：2026-11-16。执行者：OpenCode（普通 Build 会话，非 MAEF-lab，非历史探针角色）。项目：`F:/projects/MAEF`，分支 `b1-dev`。
授权来源：负责人转交的 `docs/tasks/B1-session-binding-review-fixes.md`。修复对象：评审 `docs/reviews/B1-session-binding-b1cc141-review.md`（Standards S1…S4、Spec R1/R2）。
本记录是修复与验证的事实记录，**不构成**故事完成、验收、发布或人类批准；不代签验收，B1-S1 仍是 blocked/blocked。

## 1. 本轮边界（先说没做什么）

- **未新增任何原生会话**；**未启动新的原生实验实例**；**未重跑原生 lab**；**未调用原生模型或工具**。
- 本轮原生会话预算剩余额度为 **0**，且不可通过新 run-id、换模型、清理后重跑或“预检”重置；账本 `.sop/evidence/b1-session-binding/budget.json` 已按事实记录 **9 个已创建会话 vs 上限 4**，当前状态下实验在任何原生写入前必然拒绝（退出码 3）。
- 验证只使用仓库内的 fake Adapter、合成 MAEF Core/CLI 子进程和实验脚本的替身/预检模式。
- 未 push、未发布、未部署、未访问生产；未进入 GUI/B2；未修改 OpenCode 本体、全局配置或其他仓库。

## 2. 修复映射（逐项对应评审）

| 评审项 | 要求 | 落点 | 证明方式 | 状态 |
|---|---|---|---|---|
| **S1** 累计至少 9 个原生会话，失败重跑不继承预算 | 预算跨失败/重跑持久保存；创建意图先占额度；清理不退还；耗尽/未知/损坏即拒绝原生写入 | `scripts/lib/lab-support.mjs`（账本、`reserveBudget`、`parseBudget`、`BudgetError`）；`scripts/b1-session-binding-lab.mjs`（启动闸门 + 先占额度后写入）；`.sop/evidence/b1-session-binding/budget.json` | 替身测试：跨 run-id 共用同一账本、失败后不退还、损坏账本拒绝、证据中的 ID 可被收回；脚本级：`--preflight` 与完整运行在预算耗尽时退出码 3 且 `nativeSessionsCreated=0` | 已修复；计数已更正为 ≥9 并记录偏差 |
| **S2** 失败检查可能以退出码 0 结束 | 失败检查/异常/未确认清理必须非零；外层不得覆盖失败码 | `scripts/lib/lab-support.mjs` `labExitCode`（0 成功 / 1 检查失败或异常 / 2 清理未确认 / 3 拒绝）；脚本 `main()` 显式返回退出码，`.then` 不再用 `code ?? 0` 覆盖 | 替身测试逐分支断言四个退出码；脚本级三条拒绝路径（预算耗尽、账本损坏、预检通过）断言真实子进程退出码 | 已修复 |
| **S3** 清理失败被吞、删除前先写成功 | 等待进程真实退出；核对拟删绝对路径/realpath 边界；确认删除后才写成功；未知如实报告 | `stopAndConfirm()`（确认退出，未确认即 `stopped=false`）、`isLabRootInside()`（边界核验）、清理结论在删除后写回；失败路径的证据写 `result`/`cleanup` | 替身测试：边界只接受本轮解析路径；退出码映射；`labExitCode` 不把未确认清理当成功 | 已修复；**旧实验的 17 项检查未重跑**，旧证据的 `cleanup` 字段仍按原样保留，不改写 |
| **S4** 子进程继承父环境（待补证） | 按固定原生配置入口限制继承环境；用替身断言排除额外配置/认证入口；不读取/输出真实凭据 | `scripts/lib/lab-support.mjs`：`INHERITED_ENV_ALLOWLIST`、`CREDENTIAL_KEY_PATTERN`、`FORBIDDEN_NATIVE_ENV_KEYS`、`buildChildEnv`、`auditChildEnv`、`assertChildEnv`；脚本所有子进程改用白名单环境 | 替身测试：注入 `OPENCODE_API_KEY`/`OPENCODE_SERVER_PASSWORD`/`OPENCODE_SESSION_ID`/`OPENCODE_CONFIG*`/第三方密钥后断言均被丢弃；`auditChildEnv` 报告未允许的凭据入口 | 已修复（证据为替身断言，不涉及真实凭据） |
| **R1** 自己已提交的绑定被当成他人占用 | 未知收敛区分“其他角色占用”与“本角色已有绑定”；后者核对后可收敛，不重建 | `packages/maef-core/src/core.ts`：`convergeByReadBack()` 的 own-binding 分支、`persistedBindingProblem()`；`packages/maef-core/src/store.ts`：新增 `markStepCompleted()` | 测试：让本地提交**先真实生效再抛异常**，随后只回读恢复 → 收敛成功、`create:` 调用数仍为 1、副作用计数不增加；另一角色的 ID 仍被拒绝 | 已修复 |
| **R2** 已保存的项目标识/创建时间未参与比较 | 已确认且非空的 `nativeProjectId`/`nativeCreatedAt` 参与后续比较；变化/缺失保持待对账；首次未知创建不捏造基线 | `packages/maef-core/src/core.ts`：`bindingProblem()` 接受可选 `baseline`；`persistedBindingProblem()` 以已落盘绑定为基线；`executeOperation()`、`reconcileInternal()` 应用 | 测试：同 ID 记录带**不同的** project id / created at 重新出现 → 仍待对账；带**相同**证据恢复 → 通过 | 已修复 |

## 3. 命令、退出码与实际数量

| 命令 | 退出码 | 实际结果 |
|---|---|---|
| `pnpm run typecheck` | 0 | `tsc -b tsconfig.build.json --force` 通过 |
| `pnpm run lint` | 0 | `eslint packages tests --max-warnings 0` 通过 |
| `pnpm run build` | 0 | 通过 |
| `pnpm run test` | 0 | **88 项通过 / 11 个文件**（修复前为 74 项 / 10 个文件；本轮新增 14 项 = Core 侧 3 项 + 实验工具侧 11 项，另有 1 项既有测试按 R2 语义改写） |
| `pnpm run security` | 0 | 依赖审计通过；无明显密钥形态命中 |
| `pnpm run test:integration` | 0 | 4 项通过 / 2 个文件 |
| `pnpm run verify` | 0 | typecheck+lint+test+security+integration 全跑通过 |
| `python scripts/validate-kit.py` | 0 | 8 schema / 8 正例 / 42 反例 / 8 任务 / 17 required AC |
| `node scripts/b1-session-binding-lab.mjs --preflight` | **3** | 预算 9/4 → `preflight-refused`，`nativeWrite=false`、`nativeSessionsCreated=0`、环境问题 0；证据 `.sop/evidence/b1-session-binding/2026-11-16T09-32-25-398Z-e80025.preflight.json` |
| `node scripts/b1-session-binding-lab.mjs` | **3** | 预算 9/4 → 在启动任何原生进程前拒绝（`result: "refused"`）；证据 `.sop/evidence/b1-session-binding/2026-11-16T09-32-32-929Z-bbdbe1.failed.json` |
| `python .sop/runtime/sop.py doctor` | 0 | 环境前置诊断通过 |
| `python .sop/runtime/sop.py audit --stage L2` | 0 | L2 audit 通过 |
| `python .sop/runtime/sop.py sync --stage L2` | 0 | 同步记录刷新（正文变更后重跑） |
| `python .sop/runtime/sop.py check --stage L2` | 0 | 设计复核范围重新登记后通过 |
| `python .sop/runtime/sop.py guard --stage L2` | 0 | 无阻塞项（除 B1-S1 本身仍为 blocked/blocked） |
| `python .sop/runtime/sop.py verify --stage L2` | 0 | 固定 SOP 全量验证通过，证据 `.sop/evidence/latest.json` |

测试数量口径：修复前 74 项；本轮新增 **14 项**（Core 侧 3 项：自己绑定收敛、他角色 ID 仍被拒绝、变化的项目标识/创建时间保持待对账；实验工具侧 11 项），另有 1 项既有恢复测试按 R2 的基线语义改写（同一证据恢复通过）。合计 **88 项**。未删除任何既有测试以迁就旧数量。

## 4. 计数更正与偏差记录

- 更正后的事实：本轮累计原生会话 **至少 9 个**——失败轮 `2026-11-16T08-38-19-801Z-7121ab` 创建 4 个（失败发生在“等待 MAEF Core 进程退出”，即创建之后，证据中已有 8 项检查含 4 个创建/列表结果）、成功轮 `2026-11-16T08-39-33-849Z-37fcd1` 另创建 4 个、实验前 API 形状预检 1 个（`ses_labprobe0001`）。原记录写的“5 个”漏计失败轮的 4 个。
- 更正落点：`docs/reviews/B1-session-binding-lab-result.md` 第 4 节（以更正段落追加，原证据文件未改写）、`docs/PROJECT_STATUS.md` 顶部、`.sop/docs/risk.md` 风险与验证段、`.sop/tasks.json` `status_note`。
- 偏差原因：原实验脚本**没有任何跨运行的会话预算控制**——每次运行新建自己的数据根并从零计数，失败轮与重跑轮互不可见；清理删除实验目录也不退还已发生的创建。因此失败轮创建的 4 个会话没有进入成功轮的计数。
- 防止再发生的控制：持久预算账本（跨 run-id/失败/重跑共用）、创建意图先占额度、清理不退还、耗尽/未知/损坏即拒绝原生写入（退出码 3），以及本轮以替身验证这些分支。控制只验证到“拒绝路径真实生效”，**未**再次消耗额度。
- 偏差**不追认为已授权**：整轮累计 9 > 上限 4 的事实保留在案；更早一轮研究探针（1 个会话）另列，不混入 9 个；未删除、未改写任何原证据。

## 5. 证据路径

| 路径 | 内容 |
|---|---|
| `.sop/evidence/b1-session-binding/budget.json` | 持久预算账本：上限 4，9 条已创建记录（8 个来自两次实验证据 + 1 个预检探针） |
| `.sop/evidence/b1-session-binding/2026-11-16T09-32-25-398Z-e80025.preflight.json` | 预检证据：`nativeWrite=false`、`nativeSessionsCreated=0`、环境问题 0、预算 9/4、拒绝原因 |
| `.sop/evidence/b1-session-binding/2026-11-16T09-32-32-929Z-bbdbe1.failed.json` | 完整运行在原生写入前被拒的证据：`result: "refused"`、`checks: []`、`nativeCalls: []` |
| `.sop/evidence/b1-session-binding/2026-11-16T08-39-33-849Z-37fcd1.json` | 旧成功轮证据（17 项检查）——**旧脚本版本的观察，未重跑** |
| `.sop/evidence/b1-session-binding/2026-11-16T08-38-19-801Z-7121ab.failed.json` | 旧失败轮证据（8 项检查、已创建 4 个会话）——保留不改写 |
| `tests/lab/lab-tooling.test.ts` | 新增替身测试 11 项（预算跨 run-id/失败、损坏账本、证据 ID 回收、环境白名单、清理边界、退出码、脚本级三条拒绝路径） |
| `packages/maef-core/tests/session-binding.test.ts` | R1：提交先生效再抛错 → 只回读恢复；他角色 ID 仍被拒绝 |
| `packages/maef-core/tests/recovery.test.ts` | R2：同证据可恢复；项目标识/创建时间变化则保持待对账 |
| `.sop/evidence/latest.json` | 固定 SOP `verify` 的真实输出 |

## 6. 剩余问题与未证明项

1. **修订后的实验脚本未被真实原生运行时执行过**：预算闸门、退出码、清理边界、环境白名单只在替身/预检层面被证明；旧 17 项检查只认证旧脚本版本。若要认证新脚本，需要负责人另行给出具体隔离实验范围与**新预算**。
2. **本轮原生会话预算已耗尽且超额**（9 个 vs 上限 4）：账本处于拒绝态，任何新的原生写入都会在写入前失败。
3. **持久数据实例身份仍明确未证明**（BR-08）：完整 DB 复制/备份还原/历史回滚不可检出，不得延伸到生产/发布；本次修复不改变也不声称该能力。
4. **B1-S1 仍未完成**：AC-025 双入口一致、独立产品 Guardian 复核、L3/L4 与整故事验收均未完成；B1-S1 保持 blocked/blocked，未标记为整故事完成。
5. 失败轮实验目录由人工通配删除（非脚本），已在实验结果记录中如实标注；旧失败证据的 `cleanup` 字段不支持“已清理”结论，未补写。
6. 子进程环境白名单只覆盖本机二进制中可枚举的 `OPENCODE_*` 入口；它不构成 OS 级安全边界（同 OS 用户的广泛宿主权限仍是残余风险）。

## 7. HEAD 与工作区

- 本轮改动构成一个本地提交序列（实现与记录 → 复核范围登记与 SOP 状态同步 → 仅同步 SOP 状态的收口提交），全部位于分支 `b1-dev`，**未 push**。
- 提交哈希与提交后的工作区状态见本轮交付消息；本文件与修复内容在同一提交序列中。
- 未创建标签、未改写历史、未 reset/clean，原提交 `b1cc141` 及其证据原样保留。

## 8. 本轮明确未做

未 push、未发布、未部署、未访问生产；未新增原生会话、未重跑原生实验、未调用原生模型或工具；未修改 OpenCode 本体与全局配置；未删除或改写旧证据与旧记录（更正以追加段落形式落盘）；未修改固定 SOP runtime 与 gates；未代签验收、未把 B1-S1 标成整故事完成。
