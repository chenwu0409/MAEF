# 派工交接单：把产品化运行器接到 CLI（第二段）

日期：2026-11-19。项目目录：`F:/projects/MAEF`（**只在**这个目录里改）。分支 `b1-dev`。**不做任何 Git 写入**（不 add / commit / push）。

授权依据：负责人 2026-11-19 的常设书面授权（「以后都是授权给你，并由Morgan定夺，不用再问我了」）＋ `docs/approvals/2026-11-19-owner-decisions-round-order.json`（六项决定）＋ `docs/tasks/MAEF-runner-productization.md`（实现任务书）。

---

## 一、这一段要做什么

第一段已经交付了产品化运行器 **`packages/maef-runner`**（27 个源文件 ＋ 14 个测试文件 / 54 例 ＋ `schemas/round-spec.schema.json` ＋ `examples/round-spec.json` ＋ `scripts/validate-kit.py` 的新用例），宿主侧已独立复核通过（13 文件 / 54 例全过；`python scripts/validate-kit.py` exit 0，14 schema / 14 正例 / 118 反例）。

**这一段只做一件事**：让负责人能用**一条命令**开一轮。

```
maef work-loop plan   --spec <file> --approval <file>                # 无副作用核对
maef work-loop run    --spec <file> --approval <file>                # 一次尝试
maef work-loop resume --spec <file> --approval <file> --note "<负责人的原话>"
```

现在的 CLI（`packages/maef-cli/src/cli.ts`）只有 `maef work-loop start|status`：**没有**这三个。任务书第六节（`docs/tasks/MAEF-runner-productization.md:104-112`）要求把它们接上。

**运行器的源码一行都不许改**（`packages/maef-runner/src/**` 是这一段读的门禁本体；改它＝改守着自己那道门的东西）。发现运行器有缺陷 ⇒ **报告并停**，不要顺手改。

---

## 二、运行器的真实导出（宿主侧已核对，照此接线）

`packages/maef-runner/src/index.ts` 导出全部入口。三个入口的真实签名：

```ts
// packages/maef-runner/src/plan.ts:68
planRound({ specFile: string, approvalFile: string, now?: () => number }): PlanResult

// packages/maef-runner/src/run.ts:1140
runRound({ specFile: string, approvalFile: string,
           env?: Record<string, string | undefined>, deps?: RunDeps }): Promise<RunOutcome>

// packages/maef-runner/src/resume.ts:23
resumeRound({ specFile: string, approvalFile: string, note?: string,
              env?: Record<string, string | undefined>, deps?: RunDeps }): Promise<RunOutcome>
```

`PlanResult`：`ok, run_id, problems[], package_digest, scope_facts, approval, attempt_ledger, attempt_reserved, evidence_dir, instance_port, core_port, temp_root, missing_materials[], task_input_chars, steps[]`。

`RunOutcome`：`ok, refused, reason, code, mode("run"|"resume"), run_id, package_digest, steps[], evidence, file, dumps[], failures[], violations[], exitCode`。
**退出码语义（照抄，不要自创）**：拒绝 = **3**，未完成 = **1**，成功 = **0**。

`resume` **没有 `--note` 直接拒**（`MAEFRUN-RSM-001`，`resumeRound` 自己返回 `refused: true, exitCode: 3`）——CLI 不得把它变成别的行为。

---

## 三、允许写的文件（**只有这些**）

| # | 文件 | 改什么 |
|---|---|---|
| 1 | `packages/maef-cli/src/round-commands.ts` | **新增**：三个命令的实现（文件名可改，但要在交回报告里说明） |
| 2 | `packages/maef-cli/src/cli.ts` | **改**：`work-loop` 分支加 `plan` / `run` / `resume` 三个子命令 ＋ `USAGE` 文本。**既有 `start` / `status` 与其它命令一个字都不许动**（run-06…run-13 的宿主脚本在调它们） |
| 3 | `packages/maef-cli/tests/round-commands.test.ts` | **新增**：三个命令的测试（文件名可改） |
| 4 | `packages/maef-cli/tsconfig.json` | **改**：加对 `../maef-runner` 的 project reference（接线必需，见第五节） |
| 5 | `packages/maef-runner/tsconfig.json` ＋（必要时）`packages/maef-runner/tsconfig.tests.json` | **改**：让运行器**能产出可被消费的 JS**（第五节）；测试的类型检查要另有出处，别丢 |
| 6 | `packages/maef-runner/package.json` | **改**：只许补 `main` / `types` / `exports`（指向 `dist/`）这类**元数据**；**不许加 dependencies** |
| 7 | `tsconfig.build.json` | **改**：加 `{"path": "./packages/maef-runner"}` |
| 8 | `vitest.config.ts` | **改**：**只许**加一条别名，把运行器的**源码**指给测试用（例如把 `maef-runner/dist/index.js` 指到 `packages/maef-runner/src/index.ts`）。**既有五条别名不许动** |

## 四、禁止改的（**越界即失败**）

- **`packages/maef-runner/src/**`** —— 一行都不许改（见第一节）。
- **`package.json`（根）与 `pnpm-lock.yaml`** —— **一个字都不许改**。这是任务书第八节写死的约束（「不改依赖与锁文件」）。已经核实过：新包缺锁文件条目**不会**让 `pnpm install --frozen-lockfile` 失败（pnpm 9 判定「Lockfile is up to date」），所以**没有**必须动锁文件的理由。
- `packages/maef-runner/tests/**`（54 例已通过，别动）、`packages/maef-core/**`、`packages/maef-gui/**`、`packages/maef-orchestrator/**`、`packages/maef-adapter-opencode/**`、`plugins/**`、`schemas/**`（除了已存在的 `schemas/round-spec.schema.json` 也不许动）、`policies/**`、`scripts/three-role-run-02…13/**`（**一份都不许动**，原件留档）、`docs/**`、`.sop/**`、`build/**`、`examples/**`、`scripts/validate-kit.py`。
- **不许安装任何依赖**（不跑 `pnpm install` / `npm install`），**不许访问网络**，**不许读凭据**（`MINIMAX_API_KEY_GO` 等一律不读、不打印、不落盘）。
- **不许真的跑一轮**：`run` / `resume` 的真实路径会启动隔离实例、起 Core、调用模型 —— **禁止执行**。只允许跑 `plan`（无副作用）与**拒绝路径**（缺参数、缺 `--note`、批准记录不匹配等）。

---

## 五、接线：一条硬约束与推荐做法（宿主侧已核实的关键事实）

**硬约束**：不许改 `package.json` / `pnpm-lock.yaml` ⇒ **不能**把 `@maef/runner` 写成 `@maef/cli` 的 workspace 依赖（那要改依赖 ＋ 锁文件 ＋ 建 junction）。

**推荐做法（宿主侧已核实可行，照此做）**：

1. 让 `packages/maef-runner` **能产出 JS**：它现在的 `tsconfig.json` 是 `noEmit: true, composite: false, rootDir: "."`，**不产出任何可消费的 JS**。改成能编译到 `dist/` 的构建配置（`composite: true`、`rootDir: "src"`、`outDir: "dist"`、`include: ["src/**/*.ts"]`），**测试不要进这个构建**（测试另用一个 `noEmit` 的 tsconfig 保类型检查）。
2. 把它加进根 `tsconfig.build.json` 的 references，**并**加进 `packages/maef-cli/tsconfig.json` 的 references（保证 `tsc -b` 的构建顺序：运行器先，CLI 后）。
3. `packages/maef-cli/src/round-commands.ts` 用**相对路径**引运行器的**构建产物**，例如 `import { planRound, runRound, resumeRound } from "../../maef-runner/dist/index.js";`
   —— **同一个说明符既用于编译也用于运行**（编译时解析到运行器的 `dist/index.d.ts`，运行时解析到 `dist/index.js`）。**不要**用 `@maef/runner` 这种裸包名（运行期解析不到）。
4. 测试环境用 `vitest.config.ts` 的别名把上面那个相对路径**指回源码**（`packages/maef-runner/src/index.ts`），这样测试不必先构建。
5. `packages/maef-cli/src/index.ts` 若是对外的出口，按现有风格把新命令一并导出（可选，但别破坏既有导出）。

**如果第 3 步在 `tsc -b` 下走不通**（例如 rootDir / declaration 的冲突），**先报告再换方案**，并在报告里写清你换成了什么、为什么。可接受的替代方案（按优先级）：
- (a) 相对路径引构建产物（上面的推荐做法）；
- (b) 运行器自己带一个 `bin`，CLI 的三个子命令**转发**过去（会多一次进程调用，**不优先**）；
- (c) 把三个命令**实现在运行器包里**、CLI 侧不再引（**这会改掉负责人可见的命令面 `maef work-loop …`，属于设计变更，必须先报告**）。

---

## 六、验收判据（宿主侧会**独立复跑**，不采信你的自述）

机械部分（**任一不过 ⇒ 失败即停、保留现场、不自动重试**）：

1. `pnpm run build`（＝ `tsc -b tsconfig.build.json`）**退出码 0**；产物 `packages/maef-cli/dist/cli.js` 存在且可执行。
2. `node packages/maef-cli/dist/cli.js work-loop plan --spec <真实 spec> --approval <真实批准记录>` **退出码 0**，输出里能读到 `run_id` 与 `package_digest`，且 `problems` 为空。
3. 把批准记录的 `package_digest` **改一个字节**再跑 ⇒ **退出码 3**，输出里能读到拒绝原因（绑定不成立）。
4. `maef work-loop resume` **不带 `--note`** ⇒ **退出码 3**，理由是「resume 需要负责人的原话」（`MAEFRUN-RSM-001`）。
5. `maef work-loop plan` **不带 `--spec`** 或 **不带 `--approval`** ⇒ 退出码 **2**（用法错误，与既有 CLI 的风格一致）或 **3**（拒绝）—— 你选哪个都行，但**要在报告里写明选了哪个**。
6. `npx vitest run packages/maef-cli` **全过**；`npx vitest run packages/maef-runner` **仍是 13 文件 / 54 例全过**（不许回归）。
7. `python scripts/validate-kit.py` **退出码 0**（14 schema / 14 正例 / 118 反例 / 27 卡）。
8. `npx tsc -b tsconfig.build.json --force` **退出码 0**。
9. **写面越界 0**：除第三节白名单外没有文件被改（宿主侧用 mtime 基线核对；`scripts/three-role-run-02…13/**` 的 51 个文件必须一字未动）。
10. **秘密不落盘**：新增/改动的文件里扫描 0 命中（`sk-…`、明文 `apiKey`、`Bearer …` 等）。

**人工部分（负责人本人做，你不得代做、不得代签）**：三个命令的行为是否符合预期、`resume` 能否把人的原话接回同一 run / 同一账本 / 同一尝试。

---

## 七、交回报告要写什么

1. **改动清单**：逐个文件 ＋ 一句话用途（新增 / 修改分别标明）。
2. **接线方式**：你最后用的是第五节的哪一种、为什么；运行器是怎么被消费（相对路径的准确写法）。
3. **六条判据的逐条实测**：命令原文 ＋ **真实退出码** ＋ 输出要点。**不许写「应该通过」；没跑的写成「未跑」**。
4. **越界核对**：你改了哪些文件、怎么核对的（不许只写「无越界」而不给依据）。
5. **没有证明的事**：如实列出。特别是：**有没有跑过真实的 `run` / `resume`**（正确答案是**没有**）、**有没有读过凭据**（正确答案**没有**）、`dist/` 里的产物是不是真的被构建过。
6. **发现的缺陷**：如果你在运行器里看到任何问题，**报告原文与位置**，**不要改**。

---

## 八、你不能做的事（再强调一遍）

- 不签发批准、不签验收、不代负责人做任何决定（常设授权里「由Morgan定夺」指的是**摩根**这个角色会话，不是助手；**助手与摩根都不代签人工验收**）。
- 不做 Git 写入、不发布、不部署、不访问生产、不注册桌面插件、不改 `~/.maef/panel-scope.json`。
- 不改运行期规则：**下一轮 run 活着期间宿主不得写仓库**（`R-FIX-47`，含 `sop.py sync/check/audit/guard`）。**这一段的工作发生在 run 之外**，不受此限。
- 不扩命令白名单、不扩只读清单（`plugins/maef-desktop-panel/dist/` 本轮仍不可读；B/C/D 的字节级审计**单独开一轮**）。
