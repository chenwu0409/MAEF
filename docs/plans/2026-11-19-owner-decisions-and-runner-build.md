# 负责人决定落档与「轮次运行器」实现准备（2026-11-19 晚）

**决定出处**：负责人 2026-11-19 的书面答复（逐字）：「好的，我知道了，按你的建议来」——答复的对象是助手用大白话列出的 6 件待定夺事项（每件附建议）。
**书面记录**：`docs/approvals/2026-11-19-owner-decisions-round-order.json`（**助手如实转录，非自签**）。
**上位文档**：`docs/plans/2026-11-19-harness-productization-and-self-write.md`（产品化设计 ＋ 自举写面七条规则 ＋ §2.6 的四项必修项）。
**本文性质**：**决定落档 ＋ 实现准备材料**。**不是**实现授权；实现仍走「准备材料 → 绑定摘要 → 轮次批准记录 → 真实运行」的既有流程。

---

## 1. 六项决定（逐条）

| # | 事项 | 负责人采纳的建议 | 落到哪张卡 |
|---|---|---|---|
| **D1** | 先干哪一件 | **先 T（产品化）→ 后 V（成果交接机制）→ 再 U（批次续做）**；此前已定的 V→T→U **被替换** | `B1-S1-T` 先开工，`B1-S1-V` 顺延一轮，`B1-S1-U` 顺延 |
| **D2** | 新包叫什么、spec 放不放 `schemas/` | 包名 **`packages/maef-runner`**；spec 进 **`schemas/round-spec.schema.json`**；验证器 schema 计数 **13 → 14** | `B1-S1-T` |
| **D3** | 旧手抄脚本怎么办 | `scripts/three-role-run-02…13/**` **一份都不动**；门禁原语**复制**进新包，原件留档并标注来源 | `B1-S1-T` |
| **D4** | 要不要扩命令权限做字节级审计 | **本轮不扩**（命令白名单与只读清单均不变，`plugins/maef-desktop-panel/dist/` 仍不可读）；**单独开一轮**再做 | `B1-S1-S` 的遗留项 |
| **D5** | 面板图例里的「编排者」 | **改**成「摩根」，纳入下一轮写面，由**编码执行者**实施 | `B1-S1-S` 的补丁轮 |
| **D6** | 桌面版目视确认 | 负责人**未**承诺已做，**未**授权助手代做 | `B1-S1-S` 的唯一硬阻塞（仍在） |

---

## 2. 顺序与依赖（按 D1）

```
        ┌──────────────────────────────────────────────┐
        │ B1-S1-T  产品化（先）                        │
        │  · packages/maef-runner（新包）              │
        │  · schemas/round-spec.schema.json（新契约）   │
        │  · maef work-loop plan|run|resume（三命令）  │
        │  · 验证器 schema 13 → 14                     │
        │  · 落实 run-13 取证的**四项必修项**            │
        │  ✋ 控制机制 ⇒ **必须负责人人工验收并签署**    │
        └───────────────┬──────────────────────────────┘
                        │ 依赖：自举写面需要一道「已验收的门」
        ┌───────────────▼──────────────────────────────┐
        │ B1-S1-V  成果交接机制（T1 契约 0.2.0）        │
        │  ✋ 改协议/schema 必填结构 ⇒ 永远需人工验收     │
        └───────────────┬──────────────────────────────┘
                        │
        ┌───────────────▼──────────────────────────────┐
        │ B1-S1-U  批次续做（自动续做）                 │
        └──────────────────────────────────────────────┘
```

**自举写面（MAEF 自己写宿主侧代码）的第一次演练**：放在 **T 之后**，落在**低风险产物**上（例如某轮的 spec/材料包生成器），**不直接写运行器核心**；R2 仍然生效——第 N 轮写出的产物只能从第 N+1 轮起生效。

---

## 3. B1-S1-T 的实现准备材料

### 3.1 目标形态（D2、D3）

```
packages/maef-runner/
  src/round-spec.ts      读 spec，校验结构与范围事实
  src/digest.ts          材料摘要（算法与今天相同：四份材料 sha256 按序拼行）
  src/approval.ts        轮次批准记录读取与绑定校验
  src/plan.ts            plan 模式：无副作用的核对与打印
  src/run.ts             run 模式：门禁序列与真实运行
  src/resume.ts          resume 模式：同一 run、同一账本、把人的话送回 Morgan
  src/lib/{env,lifecycle,readiness,redact,workspace}.ts   从 scripts/three-role-run-02/lib/*.mjs **复制**提升（D3：原件不动）
schemas/round-spec.schema.json                            新契约（spec 的结构）
packages/maef-cli/src/…  `maef work-loop plan|run|resume`（`resume` 进 CLI ＝ 人的决定入口，闭合 GAP-11-2）
scripts/validate-kit.py                                   新 schema 的正例与反例（计数 13 → 14）
```

**冻结清单（D3）**：`scripts/three-role-run-02…13/**` **不删、不改、不重写**；新包**不得 import** 旧脚本（避免动历史证据，也避免旧脚本随新包变化）。原件来源在 `packages/maef-runner/src/lib/` 的文件头注明（「提升自 `scripts/three-role-run-02/lib/<name>.mjs`，原件留档未改」）。

### 3.2 run spec 契约草案（D2 决定落地）

**字段表**（范围事实的**唯一来源**；批准记录绑定 spec 的摘要，而不是脚本里的常量）：

| 字段 | 类型 | 说明 |
|---|---|---|
| `schema_version` | string | spec 结构版本，枚举 `["0.1.0"]` |
| `run_id` | string | 每轮新标识；**下限 6 字符**（2026-11-19 修正：原写 8，与「轮次目录名 == `run_id`」这条真实约束冲突——run-14 的目录 `build/three-role-live/run-14` 对应的标识就是 6 字符的 `run-14`） |
| `project_dir` | string | 工作目录 |
| `instance_port` / `core_port` | integer | 每轮新端口（run-14 候选：52290 / 52390） |
| `provider` | object | `id`、`model`、`credential_env`、`config_path`、`native_binary{path,sha256}` |
| `limits` | object | `budget`、`wall_clock_ms`、`request_timeout_ms` |
| `materials` | object | 四份冻结材料的路径：`config` / `instance_config` / `task_input` / `plan` |
| `roles` | object | 三个角色各自的权限面：`orchestrator` / `builder` / `guardian`，每项 `{read[], write[], commands[], network[]}` |
| `evidence_dir` / `temp_root` / `instance_data_dir` / `attempt_ledger` | string | 轮次落点与一次性尝试账本 |
| `instruction_file` / `hold_instruction_file` | object | 指令文件的取走与复原（含摘要校验） |
| `accepted_risks[]` / `accepted_dependency_exception` | array / string | 每轮**重新绑定**的风险例外 |

**JSON Schema 草案（交给编码执行者落地为 `schemas/round-spec.schema.json`）**：

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "maef.round-spec/0.1.0",
  "title": "MAEF 轮次说明书",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "schema_version", "run_id", "project_dir", "instance_port", "core_port",
    "provider", "limits", "materials", "roles",
    "evidence_dir", "temp_root", "instance_data_dir", "attempt_ledger",
    "instruction_file", "hold_instruction_file",
    "accepted_risks", "accepted_dependency_exception"
  ],
  "properties": {
    "schema_version": { "const": "0.1.0" },
    "run_id": { "type": "string", "minLength": 6, "pattern": "^[A-Za-z0-9._-]+$" },
    "project_dir": { "type": "string", "minLength": 1 },
    "instance_port": { "type": "integer", "minimum": 1024, "maximum": 65535 },
    "core_port": { "type": "integer", "minimum": 1024, "maximum": 65535 },
    "provider": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "model", "credential_env", "config_path", "native_binary"],
      "properties": {
        "id": { "type": "string", "minLength": 1 },
        "model": { "type": "string", "minLength": 1 },
        "credential_env": { "type": "string", "minLength": 1 },
        "config_path": { "type": "string", "minLength": 1 },
        "native_binary": {
          "type": "object",
          "additionalProperties": false,
          "required": ["path", "sha256"],
          "properties": {
            "path": { "type": "string", "minLength": 1 },
            "sha256": { "type": "string", "pattern": "^[0-9a-f]{64}$" }
          }
        }
      }
    },
    "limits": {
      "type": "object",
      "additionalProperties": false,
      "required": ["budget", "wall_clock_ms", "request_timeout_ms"],
      "properties": {
        "budget": { "type": "integer", "minimum": 1 },
        "wall_clock_ms": { "type": "integer", "minimum": 60000 },
        "request_timeout_ms": { "type": "integer", "minimum": 1000 }
      }
    },
    "materials": {
      "type": "object",
      "additionalProperties": false,
      "required": ["config", "instance_config", "task_input", "plan"],
      "properties": {
        "config": { "type": "string", "minLength": 1 },
        "instance_config": { "type": "string", "minLength": 1 },
        "task_input": { "type": "string", "minLength": 1 },
        "plan": { "type": "string", "minLength": 1 }
      }
    },
    "roles": {
      "type": "object",
      "additionalProperties": false,
      "required": ["orchestrator", "builder", "guardian"],
      "properties": {
        "orchestrator": { "$ref": "#/definitions/roleFace" },
        "builder": { "$ref": "#/definitions/roleFace" },
        "guardian": { "$ref": "#/definitions/roleFace" }
      }
    },
    "evidence_dir": { "type": "string", "minLength": 1 },
    "temp_root": { "type": "string", "minLength": 1 },
    "instance_data_dir": { "type": "string", "minLength": 1 },
    "attempt_ledger": { "type": "string", "minLength": 1 },
    "instruction_file": {
      "type": "object",
      "additionalProperties": false,
      "required": ["path", "sha256"],
      "properties": {
        "path": { "type": "string", "minLength": 1 },
        "sha256": { "type": "string", "pattern": "^[0-9a-f]{64}$" }
      }
    },
    "hold_instruction_file": {
      "type": "object",
      "additionalProperties": false,
      "required": ["path"],
      "properties": {
        "path": { "type": "string", "minLength": 1 }
      }
    },
    "accepted_risks": { "type": "array", "items": { "type": "string", "minLength": 1 } },
    "accepted_dependency_exception": { "type": "string", "minLength": 1 }
  },
  "definitions": {
    "roleFace": {
      "type": "object",
      "additionalProperties": false,
      "required": ["read", "write", "commands", "network"],
      "properties": {
        "read": { "type": "array", "items": { "type": "string", "minLength": 1 } },
        "write": { "type": "array", "items": { "type": "string", "minLength": 1 } },
        "commands": { "type": "array", "items": { "type": "string", "minLength": 1 } },
        "network": { "type": "array", "items": { "type": "string", "minLength": 1 } }
      }
    }
  }
}
```

**验证器配套**：`scripts/validate-kit.py` 增 1 个 schema 的**正例**与**反例**（缺失必填字段、`instance_port` 与 `core_port` 相同、`network` 非空、`sha256` 格式错、`additionalProperties` 里塞未知键等），schema 计数由 **13 → 14**。

### 3.3 门禁语义**等价性测试表**（今天靠人肉对齐的部分，改成一张可测的表）

| # | 门禁语义 | 今天的出处 | 新实现必须等价的行为 | 测试形态 |
|---|---|---|---|---|
| E1 | 凭据闸门在**账本预留之前** | `run-13-runner.mjs` 的 `onBeforeRun` 顺序 | 凭据不存在 ⇒ **不预留尝试**、不启动任何进程 | 单元测试（注入缺失凭据） |
| E2 | 端口占用即拒，**不结束外来进程** | `lifecycle.mjs` `isPortFree` / `waitForPortReleased` | 端口被占 ⇒ 拒绝启动，**不得**杀掉占用者 | 单元测试（占用端口） |
| E3 | 目录归属：对 `run-N` 拒绝 `run-N-execution-*` 族 | `workspace.mjs` `verifyRootChain` / 归属检查 | 证据目录必须落在本轮 `evidence_dir` 内 | 单元测试（越界路径） |
| E4 | 指令文件按**摘要**复原 | `restoreInstructionFile` | 取出前记摘要，复原后摘要必须相等；相等才写回 | 单元测试（含摘要不符） |
| E5 | 证据导出前**洗白** | `redact.mjs` `redactDeep` / `leaks` | 导出内容里不得出现秘密；命中即**不写** | 单元测试（注入假密钥） |
| E6 | 任务书长度闸门 | `TASK_INPUT_MAX_CHARS = 20000` | 超长 ⇒ `plan` 阶段就报，**不浪费一轮尝试** | 单元测试（超长任务书） |
| E7 | 一次性尝试账本 | `attempt-ledger` | 同一 `run_id` 不得预留两次 | 单元测试（重复预留） |
| E8 | 摘要绑定 | `package_digest` | spec 与四份材料的摘要必须与批准记录一致 | 单元测试（改一个字节） |

### 3.4 run-13 取证的**四项必修项** → 实现条目（缺一不可）

| 必修项 | 实现条目 | 验收方式 |
|---|---|---|
| **必修一** 收尾每步有保护、原始错误落进证据文件、证据先于 dump 写出 | ①收尾路径每一步包 `try/catch`（`openLedger` 回退分支、`exportDumps`、`waitPortReleased` 三处**今天都没有**）；②证据文件里必须有 `failure{type,message,step,stack}` 原始字段，**不许**只留固定句；③**写不出证据文件就不许去导 dump** | 注入一个收尾异常 ⇒ 必须留下带原始 message 的证据文件，且进程退出码 ≠ 0 且**有**证据文件 |
| **必修二** 写面检查重写 | ①比对集合 = 「本轮写面」为基准，**不是全仓库**；②**删除必须可见**（`before` 有、`after` 没有 ⇒ 报告）；③**写面内必须可见并计数**；④比**内容摘要**而不是只比 mtime | 四条各一个负例：删禁区文件、写在面内、改内容保 mtime、宿主并发写入 |
| **必修三** 运行期宿主不得写仓库 | 运行器提供「运行期只读」开关：run 活着期间宿主侧写仓库或跑会落盘的门禁命令 ⇒ **拒绝并记录**（不是默默放过） | 一条集成测试 |
| **必修四** SOP 同步指纹排除运行期产物目录 | `sop.py` 的同步指纹排除 `build/three-role-live/**`、db 与其边车文件（或改为「只比对被绑定的那批材料」） | 跑一轮后 `guard --stage L2` 不再报「同步记录已过期」 |

### 3.5 实现轮次的任务书骨架（给编码执行者）

1. **先读**：`docs/plans/2026-11-19-harness-productization-and-self-write.md`（§2.1–§2.6）、本文 §3.1–§3.4、`.sop/docs/constitution.md`、`.sop/docs/requirements.md`。
2. **产物**：`packages/maef-runner/**`、`schemas/round-spec.schema.json`、`packages/maef-cli` 的三个命令、`scripts/validate-kit.py` 的新 schema 用例、本包自带测试。
3. **不许动**：`scripts/three-role-run-02…13/**`、`packages/maef-orchestrator/**`、`packages/maef-gui/src/render-progress.ts`、`plugins/maef-desktop-panel/src/{core-access.ts,main.ts,node-fs.ts}`、依赖与锁文件。
4. **每一步都要有证据**：等价的门禁语义逐条对应 E1–E8；四项必修项逐条有可跑的负例。
5. **不替负责人做**：控制机制类产物**永不**自签验收（R4）。

### 3.6 验收判据

**机械部分（R6，宿主侧独立核对，任一不过即失败即停）**：
① 材料摘要绑定（spec 与四份材料的摘要与批准记录一致）；② 写面核对**越界 0**；③ 门禁存在性（凭据 / 账本 / 端口 / 归属 / 指令文件 hold-restore 各一）；④ 秘密不落盘。

**人工部分（R4，必须负责人亲自做）**：
① 三个命令的行为是否符合预期（尤其 `resume` 能把人的原话接回同一 run、同一账本、同一尝试）；② 收尾失败时证据文件是否真的留下原始错误；③ 写面检查的四个负例是否都会失败即停；④ `scripts/three-role-run-02…13/**` 是否一字未动。

**归属**：本卡属控制机制 ⇒ **每次都必须人工验收并签署**；Morgan 不得代签，助手不得代签。

### 3.7 本卡**不做**什么

不碰协议/schema 的**必填结构**（那是 `B1-S1-V` 的范围）；不碰产品面板/Core；不改依赖与锁文件；不注册桌面插件；不做 Git 写入；不替负责人签验收。

---

## 4. D5 的下一轮写面补充（图例）

`plugins/maef-desktop-panel/src/panel-view.ts` 的 `PANEL_LEGEND_LINES`（319-323 行附近）里的「编排者」改为「摩根」，并同步该文件相关的测试期望。**由编码执行者在下一轮实施**（本轮助手**不改产品代码**）。该改动属**低风险**（不改控制机制、不改 schema 必填结构、不引入依赖、无不可逆外部动作、可回退），但仍按 R6 做机械复核。

### 4.1 D5 的**精确触点**（2026-11-19 宿主侧只读核对，实测）

D5＝把面板图例里的「编排者」改成「摩根」。宿主侧**只读**核对了真实文件，触点**只有两处**：

| # | 文件 | 行 | 现状 | 改成 |
|---|---|---|---|---|
| 1 | `plugins/maef-desktop-panel/src/panel-view.ts` | 321 | `…：编排者先派工单，收完构建者的回执再派下一单，收完监督者的回执再收口，所以"编排者"会出现 3 次。` | 「编排者」→「摩根」（**两处**：句首与引号内） |
| 2 | `plugins/maef-desktop-panel/src/panel-view.ts` | 322 | `· intent＝编排者交回的派工单（…）。report＝构建者/监督者交回的回执（…）。` | 「编排者」→「摩根」（一处） |
| 3 | `plugins/maef-desktop-panel/tests/panel-view.test.ts` | 490 | `expect(view.legend.lines[2]).toContain("intent＝编排者交回的派工单");` | 同步改成「摩根」 |

**不要误改的**：`panel-view.test.ts:658-660` 的 `expect(session.title).not.toContain("编排者")` 讲的是**会话标题里不许出现角色词**，与图例无关，**保持原样**。`PANEL_LEGEND_LINES` 共 3 行（319-323），行数不变。

### 4.2 `boundary.test.ts` 断言失败的**根因**（2026-11-19 宿主侧实测）

**实测命令**：`npx vitest run plugins/maef-desktop-panel/tests/boundary.test.ts` ⇒ 9 个测试里 1 个失败，真实断言原文：

```
AssertionError: expected [ 'status', 'progress' ] to deeply equal [ 'status' ]
  FAIL  plugins/maef-desktop-panel/tests/boundary.test.ts > the contract of the bridge > has exactly one method
```

**根因（与之前的记录不同）**：**不是边界被破，也不是缺陷**——是**断言过时**。`bridge.ts` 的 `createTeamIpc` 现在暴露两个方法：`status`（团队状态）与 `progress`（进度看板）。`progress` 是更早那轮（B1-S1-O 进度看板）**按设计**加的，`bridge.ts` 的文件头（第 14-16 行）写明它**遵守同一条边界**：「窗口只报会话 id，主进程自己决定项目并读该项目的快照，窗口只拿到渲染好的看板」；`createProgressMethod` 的实现（`bridge.ts:79-…`）里，项目根目录由主进程从会话解析（`resolved.root`），窗口仍然不能指定路径、项目或 url。

⇒ 修复方式应是**把断言更新为 `['status', 'progress']`**（或断言为这两个已知安全的方法），**不是**删掉 `progress` 方法。**这一条属于产品测试代码，必须由编码执行者改**（`plugins/maef-desktop-panel/tests/boundary.test.ts` 不在 run-13 的 11 条命令白名单内，需另行纳入写面）。

**这一条不构成 `B1-S1-S` 的安全阻塞**：`B1-S1-S` 剩余的硬阻塞仍然只有**负责人在真实 Desktop 的目视确认**（D6）。
## 5. D4 的遗留项（B/C/D 字节级审计，单独一轮）

产物字节级审计（解码 base64 验 PNG 魔数与精确字节数 17066/15687/16978、在产物内做字符串检索）**本轮不扩权限**。需要：`plugins/maef-desktop-panel/dist/` 进只读清单 ＋ 多允许两条命令 ⇒ 属**范围变化**，届时**单独开一轮**申请。

## 6. 下一轮（run-14）还需要的东西（**须负责人书面批准**）

1. run-14 的**轮次批准记录**（绑定该轮 spec 的 `package_digest`、写面清单、风险例外、有效期）。
2. run-14 的新标识 / 新端口（候选 52290、52390）/ 新尝试账本。
3. 若 run-14 要把 D5 的图例改动一并做掉，需把 `plugins/maef-desktop-panel/src/panel-view.ts` 写进该轮 `write_files`。

## 7. 本轮实测边界

真实带工具运行 **0** 轮；产品 / 插件 / 测试 / schema 代码改动 **0**；新增宿主侧代码 **0**；批准记录 **+1**（`docs/approvals/2026-11-19-owner-decisions-round-order.json`，转录非自签）；风险例外 **0**；Git 写入 0；发布 / 部署 / 生产访问 0；插件注册 0；人工验收签署 0；桌面插件注册 0。
