# 执行交接单：轮次运行器的一次性产品化（B1-S1-T）

日期：2026-11-19。交接人：需求/规格/证据协作方（本会话）。执行者：**OpenCode 编码执行者会话**（**新建会话**，不是本会话，不是只读角色探针）。

---

## 0. 四件事必须先说清（AGENTS.md 要求）

| 项 | 内容 |
|---|---|
| **项目目录** | `F:/projects/MAEF`（**MAEF**，不是 `F:/projects/MAEF-lab`） |
| **会话** | **新建**一个编码执行者会话；不是延续本会话（本会话是需求/规格/证据侧，**不写实现代码**） |
| **执行者角色** | **编码执行者**（可以写 `packages/**`、`schemas/**`、`scripts/validate-kit.py` 与测试）；**不是**只读的角色探针会话 |
| **允许改动范围** | 见 §3，**只有这四项**，其余一律只读 |

---

## 1. 开工前必须读的五份材料

1. `AGENTS.md`（项目宪法与本文件的硬边界）
2. `docs/tasks/MAEF-runner-productization.md`（**实现任务书**，九节：文件清单、契约要点、E1–E8 等价表、四项必修项、三个命令、验收判据、不做什么、开工前缺口）
3. `docs/plans/2026-11-19-owner-decisions-and-runner-build.md`（**run spec 的 JSON Schema 草案** ＋ 等价性表 ＋ 任务书骨架 ＋ 验收判据）
4. `docs/plans/2026-11-19-harness-productization-and-self-write.md`（产品化设计 ＋ 自举写面七条规则 ＋ §2.6 的四项必修项）
5. `docs/reviews/MAEF-run-13-host-side-closure-review.md`（**取证全文**：四项必修项的由来、写面检查的四个缺陷、越界归属的三方分离）

另外两份决定记录（**只读**）：`docs/approvals/2026-11-19-owner-decisions-round-order.json`（负责人六项决定）、`docs/approvals/2026-11-19-owner-harness-productization-approval.json`（产品化 ＋ 自举写面的范围变化批准）。

---

## 2. 为什么做这件事（两笔已付过的代价）

- **run-08**：任务书超长 1258 个字，第一次派发就被协议拒，**一整轮白费**——因为每轮都重抄脚本，没人写那句「长度检查」。
- **run-13**：活干完了，收尾时程序自己崩了，**证据文件一个没留下**，根因也查不出来（原始报错被 `safeReason` 换成一句固定话）。

⇒ 「每轮手抄一份跑轮次的脚本」这件事已经抄了十几轮，**现在把它收成一份**。

---

## 3. 允许改动的范围（**只有这四项**）

```
packages/maef-runner/**        新包（九个源文件 ＋ 本包测试）
schemas/round-spec.schema.json  新契约（run spec 的结构）
examples/round-spec.json        该 schema 的正例（验证器要求正例文件）
scripts/validate-kit.py         新 schema 的正例/反例（计数 13 → 14）
```

**外加**（负责人 D2 已定）：`packages/maef-cli/**` 里新增 `maef work-loop plan|run|resume` 三个命令——**只许新增**，不许改该包已有的命令与行为。

**只读、不得改动**：
- `scripts/three-role-run-02…13/**`（**冻结的历史证据**，D3）
- `packages/maef-orchestrator/**`、`packages/maef-gui/src/render-progress.ts`
- `plugins/maef-desktop-panel/src/{core-access.ts,main.ts,node-fs.ts}`、`plugins/maef-desktop-panel/{vite.config.ts,tsconfig.json}`
- `packages/maef-desktop-panel/src/panel-view.ts`（D5 图例改动**属于下一轮**，不在本次范围）
- `policies/coding-team.json`、`packages/maef-gui/**`、其余 `schemas/**`
- `.sop/tasks.json`（**账本只有一个写者＝本交接方**，实现者只读）
- 依赖与锁文件（`package.json` / `pnpm-lock.yaml`：**不改**）
- `~/.maef/panel-scope.json`、桌面插件注册、Git 写入（commit/push/stash/reset/checkout）、发布、部署、生产访问

**绝对禁止**：读 `MINIMAX_API_KEY_GO` 之外的凭据；把凭据放进任何模型消息或落盘；代替负责人签署人工验收。

---

## 4. 必须逐条做到的事（缺一不可）

### 4.1 门禁语义等价（E1–E8，每条都要有**测试**）

| # | 门禁语义 | 今天的出处 | 必须等价的行为 | 测试形态 |
|---|---|---|---|---|
| E1 | 凭据闸门在**账本预留之前** | `scripts/three-role-run-13/lib/run-13-runner.mjs` 的 `onBeforeRun` 顺序 | 凭据不存在 ⇒ **不预留尝试**、不启动任何进程 | 注入缺失凭据 |
| E2 | 端口占用即拒，**不结束外来进程** | `scripts/three-role-run-02/lib/lifecycle.mjs` | 端口被占 ⇒ 拒绝启动，**不得**杀掉占用者 | 占用端口 |
| E3 | 目录归属：对 `run-N` 拒绝 `run-N-execution-*` 族 | `scripts/three-role-run-02/lib/workspace.mjs` | 证据目录必须落在本轮 `evidence_dir` 内 | 越界路径 |
| E4 | 指令文件按**摘要**复原 | `run-13-runner.mjs` 的 `restoreInstructionFile` | 取出前记摘要，复原后摘要必须相等才写回 | 含摘要不符 |
| E5 | 证据导出前**洗白** | `scripts/three-role-run-02/lib/redact.mjs` | 导出内容不得含秘密；命中即**不写** | 注入假密钥 |
| E6 | 任务书长度闸门（≤ 20000 字符） | `run-13-runner.mjs` 的 `TASK_INPUT_MAX_CHARS` | 超长 ⇒ `plan` 阶段就报，**不浪费一轮尝试** | 超长任务书 |
| E7 | 一次性尝试账本 | `attempt-ledger` | 同一 `run_id` 不得预留两次 | 重复预留 |
| E8 | 摘要绑定 | `package_digest` | spec 与四份材料的摘要必须与批准记录一致 | 改一个字节 |

### 4.2 四项必修项（run-13 取证的直接产出，各配一个**可跑的负例**）

1. **收尾每一步都有保护 ＋ 原始错误落进证据文件 ＋ 证据先于 dump 写出**。今天**没有**保护的三处必须补：`openLedger` 的回退分支（`run-13-runner.mjs:865`）、`exportDumps`（`:1719`）、两次 `waitPortReleased`（`:1584`/`:1592`）。证据文件里必须有**原始**的 `failure{type,message,step,stack}`，不许只留 `safeReason` 的固定句。
2. **写面检查重写**：以「**本轮写面**」为基准集合（不是全仓库）；**删除必须可见**；**写面内必须可见并计数**；比**内容摘要**而不只是 mtime。
3. **运行期规则**：run 活着期间宿主不得写仓库 ⇒ 运行器提供开关并**拒绝并记录**（含 `sop.py sync/check/audit/guard` 这类会落盘的门禁命令）。
4. **SOP 同步指纹排除运行期产物目录**（`build/three-role-live/**`、db 与边车文件）。

### 4.3 三个命令

```
maef work-loop plan   --spec <file> --approval <file>
maef work-loop run    --spec <file> --approval <file>
maef work-loop resume --spec <file> --approval <file> --note "<负责人原话>"
```

`resume` ＝ **人的决定入口**（闭合 GAP-11-2）：同一 `run_id`、同一 `work-loop.db`、同一尝试账本、**不重跑**。

---

## 5. 交回什么（执行者必须产出的东西）

1. **代码**：§3 列出的文件（含本包自带测试）。
2. **逐条对照表**：E1–E8 每一行给出「实现位置（文件:行）＋ 测试位置（文件:行）＋ 实测结果」。
3. **四项必修项的负例**：每个负例的**实际运行输出**（退出码 ＋ 关键输出），不是「应该会失败」。
4. **门禁实测**（真实退出码）：`python scripts/validate-kit.py`（计数应为 **14** schema / 14 正例）、`python .sop/runtime/sop.py sync|check|audit|guard --stage L2`。
5. **改动清单**：每个文件一行，写清「新增 / 修改」与一句话用途。
6. **没有证明的事**：如实列出（例如「未做真实运行」「某条只做了静态核对」）。

---

## 6. 验收判据（两段，缺一不可）

**机械部分（执行者自检 ＋ 本交接方独立复核，任一不过 ⇒ 失败即停、保留现场、不自动重试）**：
① 材料摘要绑定；② 写面核对**越界 0**；③ 门禁存在性（凭据 / 账本 / 端口 / 归属 / 指令文件 hold-restore 各一）；④ 秘密不落盘。

**人工部分（必须负责人本人做）**：
① 三个命令的行为是否符合预期（尤其 `resume` 能否把人的原话接回同一 run、同一账本、同一尝试）；② 收尾失败时证据文件是否真的留下**原始错误**；③ 写面检查的四个负例是否都会失败即停；④ `scripts/three-role-run-02…13/**` 是否一字未动。

> **本卡属控制机制 ⇒ 永不判定为低风险，每次都必须由负责人人工验收并签署（R4）。Morgan 不得代签，助手不得代签。**

---

## 7. 执行者**不要**做的事

- 不要改 `.sop/tasks.json`（账本只有一个写者）。
- 不要改 `scripts/three-role-run-02…13/**`。
- 不要碰 D5 的图例改动（`plugins/maef-desktop-panel/src/panel-view.ts`）——那是下一轮。
- 不要 Git 写入、不要改依赖与锁文件、不要注册桌面插件、不要签任何验收。
- 不要在没跑出真实输出前写「已通过」。

---

## 8. 下一轮（run-14）还缺的（由本交接方准备，不归执行者）

run-14 的**轮次批准记录**（绑定该轮 spec 的 `package_digest`、写面清单、风险例外、有效期）＋ 新标识 / 新端口（候选 52290、52390）/ 新尝试账本。**须负责人书面批准**，助手与 Morgan 均不得代签。
