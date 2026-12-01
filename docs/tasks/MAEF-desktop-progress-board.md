# MAEF 进度看板：Desktop 面板里的三角色实时进度（故事卡 B1-S1-O）

日期：2026-11-19。作者：OpenCode（编码执行者）。状态：**待负责人批准**，批准前不写任何产品代码。

## 一、负责人要的东西（一句话）

「这个看板能不能做到 Desktop 里，把需求派给 Orchestrator，让 MAEF 去做，用 MAEF 做 MAEF」。

本文回答两件事：**能不能**（能，方案见第三节）与**怎么让 MAEF 去做**（用 MAEF 自己的三角色工作循环去做，本轮标识 `run-04`，需要负责人一次书面批准，见第七节）。

## 二、已核实的事实（不是推测）

| 事实 | 依据 |
| --- | --- |
| MAEF 有自己的 Desktop 面板插件，且边界已经立好 | `plugins/maef-desktop-panel/src/`：`main.ts`（唯一持有 Core 的地方）、`bridge.ts`（窗口只能报会话 ID）、`core-access.ts`（只发 GET、令牌不出主进程、项目要人工授权）、`panel-controller.ts`、`panel.tsx`、`gui.tsx` |
| 工作循环账本与只读打开器都在 | `packages/maef-orchestrator/src/store.ts`：`work_loop_runs/dispatches/intents/reports/pauses/events/bindings`；`WorkLoopStore.openReadOnly(file)` 已被 `packages/maef-cli/src/work-loop-commands.ts` 的 `statusWorkLoopCommand` 使用 |
| 宿主进程的 `advance()` 会一直等到角色回答，且 `RunStatus` 已经装着看板要的全部事实 | `packages/maef-orchestrator/src/service.ts`：`advance()`、`status()`（run/dispatches/reports/pauses/events/outstanding/blockedReason） |
| GUI 与 CLI 共用读模型与渲染器是本项目已有的规矩 | `packages/maef-gui/src/view-model.ts` + `render.ts`（partial/failed 故事确立），插件用相对路径引入 |
| 桌面临时面板能显示派发/报告/时间轴，但它**直读 SQLite** | `C:\Users\<user>\Desktop\MAEF面板\maef-live-panel.mjs` |
| 插件跑在用户的 OpenCode Desktop 进程里，没有 better-sqlite3 | `plugins/maef-desktop-panel/package.json` 只有 `@opencode/plugin`；插件只用 `node:fs`（`src/node-fs.ts`） |
| 用户的 Desktop 还没注册 MAEF 面板插件 | `~/.config/opencode/opencode.json` 的 `plugins` 只有 `F:/projects/MAEF-lab/plugins/b0b-gui-probe` |

## 三、方案：看板怎么进 Desktop

### 3.1 数据通道（为什么不直读账本）

桌面临时面板直读 SQLite，所以它好看但搬不进产品：Electron 里的原生模块（better-sqlite3 的 Node ABI 预编译产物）在 Desktop 的运行时里装不上。

于是数据通道改成三段：

```
工作循环宿主（packages/maef-cli，跑在 advance 期间）
   └─ 原子写 <项目根>/.maef/work/progress.json   ← 进度快照（派生数据，不是权威）
MAEF Core（既有控制 API，面板已经信任它）
   └─ 会话 → 项目 → 人工授权 ~/.maef/panel-scope.json（既有边界，不放宽）
Desktop 面板主进程（plugins/maef-desktop-panel/src/core-access.ts）
   └─ 只读 <项目根>/.maef/work/progress.json → 共享读模型 → 共享渲染器
窗口（panel-controller.ts / panel.tsx）
   └─ 只拿到渲染好的文本，拿不到路径、令牌、别的项目
```

- 账本（`work-loop.db`）仍是唯一权威；快照是它的**派生投影**，宿主每步刷新一次（临时文件 + rename，原子）。
- 面板**不读 SQLite、不连宿主进程、不接受窗口传来的路径**：路径从**已授权项目的根目录**推导。
- 快照缺失 / 不可读 / 非法 / 过期 ⇒ 面板显示「没有可用的进度」并说明原因，**不显示猜测的数字**。

### 3.2 共享读模型与渲染器

放在 `packages/maef-gui`（纯函数、无 Node 内建、无第三方依赖，插件的渲染器可用）：

- `progress-view.ts`：快照的输入类型、快照的**严格**解析（不合法就返回空）、看板视图。
- `render-progress.ts`：渲染器。

CLI 的 `maef work-loop status --format text` 与 Desktop 面板走同一份读模型与同一个渲染器 ⇒ 同一份快照 ⇒ 同一段文本。

### 3.3 宿主侧的两处小改动

- `packages/maef-orchestrator/src/service.ts`：`advance()` 增加一个**可选**的进度回调（只读地拿到 `RunStatus`）。既有语义不变：等待角色仍然不消耗步数预算、`MAX_WAITS` 与 `deadline_at` 约束不变、回调失败不影响推进。
- `packages/maef-cli/src/work-loop-commands.ts`：宿主在运行期间原子写快照；`status` 增加 `--format text`。

### 3.4 观察者看不到「正在进行」以外的猜测

快照自带运行标识与写入时刻，面板照实显示；快照比当前运行旧 ⇒ 明说是旧的。

## 四、故事卡（B1-S1-O）

| 字段 | 值 |
| --- | --- |
| 标题 | 把三角色工作循环的实时进度做进 MAEF 的 Desktop 面板 |
| 阶段 | B1-S1（自举） |
| 依赖 | B1-S1-N（首个真实带工具三角色闭环）、B1-S1（GUI 双入口） |
| 验收事实 | 见任务书第一节的五条（看板内容、只读与失败关闭、GUI/CLI 同文本、快照原子写与时刻、路径由授权项目推导） |
| 执行方式 | MAEF 自己的三角色工作循环（`run-04`），Orchestrator 派单、Builder 交付、Guardian 独立复核 |
| 人工验收 | 负责人签署，助手不代签 |
| 负责人前置动作 | 把 `F:/projects/MAEF/plugins/maef-desktop-panel` 注册进 `~/.config/opencode/opencode.json` 的 `plugins`，否则功能代码交付也不会出现在用户的 Desktop 里 |

## 五、范围（写进本轮固定契约，执行时不得放宽）

**文件（18 个）**：产品代码 14 个（`packages/maef-orchestrator/src/service.ts`、`packages/maef-gui/src/{progress-view.ts,render-progress.ts,index.ts}`、`packages/maef-cli/src/{work-loop-commands.ts,cli.ts}`、`plugins/maef-desktop-panel/src/{contract.ts,bridge.ts,core-access.ts,main.ts,panel-controller.ts,panel.tsx,gui.tsx,progress-read.ts}`），测试 4 个新建文件。

**命令（7 条，整串匹配）**：四个定向 vitest + 一条合并 vitest + `pnpm exec tsc -b tsconfig.build.json` + `npm --prefix plugins/maef-desktop-panel run typecheck`。

**边界**：不改权限控制、批准机制、账本表结构、依赖与其他模块；不做 Git 写操作；不写 `~/.maef/panel-scope.json`；不注册插件；不碰用户全局配置；不代签验收。

## 六、风险（每一轮重新绑定，不沿用）

- `R-FIX-01`：会话权限由 OpenCode 运行时执行，不是操作系统沙箱。
- `R-FIX-08`：沿用前几轮的残余。
- `R-FIX-04`：依赖审计红项（picomatch/minimatch，基线既有）。本轮不改门禁、不升级依赖、不代签例外。

## 七、唯一一次批准请求（合并）

请负责人对以下**一份**合并请求给出书面答复（可直接回复「批准」，或逐项改）：

1. **新标识**：`run-04`（临时根 `C:/Users/<user>/AppData/Local/Temp/opencode/maef-run-04`、实例端口 52054、Core 端口 52154、运行目录 `build/three-role-live/run-04/run`、一次尝试，旧的 run-02…run-03r3 全部保留不删改）。
2. **新批准文件**：`docs/approvals/2026-11-19-run-04-owner-approval.json`，绑定材料摘要 `19115a4a6a602034409a08656bd35b239aec4daca53aeeb09978b697cba393db` 与本节的固定范围事实。
3. **模型与通路**：`minimax-cn-coding-plan-go/MiniMax-M2.7-highspeed`，凭据只经环境变量 `MINIMAX_API_KEY_GO`，不打印、不落盘、不进命令行。
4. **预算**：16 次派发、墙钟 3 600 000 ms（60 分钟）、单请求 600 000 ms。
5. **风险**：接受 `R-FIX-01` 与 `R-FIX-08`，并接受依赖例外 `R-FIX-04`。
6. **范围**：第五节的 18 个文件与 7 条命令。
7. **登记**：`AGENTS.md` 在运行期间被临时持有（复制 → 校验摘要 → 删原件 → 运行后按摘要放回），理由是 MAEF 的指令来源检查会拒绝任何持有 `AGENTS.md` 的项目目录；这是历轮已批准的做法。
8. **附带的前置动作**（人工，不属于本轮）：负责人把面板插件注册进 `~/.config/opencode/opencode.json`，并在 Desktop 里看一眼看板。

未获批准前，本轮不启动实例、不建会话、不调模型、不改产品代码。

## 八、这一轮做不完怎么办

本轮预算比上一轮宽（16 次派发、60 分钟），因为任务跨五个包。仍然按失败即停处理：预算用尽或角色报告不被契约接受 ⇒ 以 `paused` 结束、保留全部证据、不重跑；下一轮必须用新标识 + 新批准。
