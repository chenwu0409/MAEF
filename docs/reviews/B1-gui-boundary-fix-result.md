# B1 桌面面板边界修复轮结果（ea65e43 → 本轮）

日期：2026-11-16。执行者：OpenCode（普通 Build 会话，非 MAEF-lab，非历史角色探针）。项目：`F:/projects/MAEF`，分支 `b1-dev`，起点 `ea65e43`。
授权来源：负责人转交的评审 `docs/reviews/B1-gui-ea65e43-review.md` 与限定任务 `docs/tasks/MAEF-first-self-hosting-next.md`（“可立即转交：第一包”）。

本记录是实施与验证的事实记录，**不构成**故事完成、验收、发布或人类批准；不代签验收。B1-S1 仍是 `blocked` / `verification: blocked`。本轮**未**把 B1-S1 标记为整体验收通过，也**未**宣称已具备 Multi-Agent 开发 MAEF 的条件。

## 1. 本轮边界（先说没做什么）

- **新增原生会话 0**，**原生模型调用 0**，未启动原生实验，未运行原生 lab。
- 既有原生预算偏差（`.sop/evidence/b1-session-binding/budget.json`：已创建 9 / 上限 4）**原样保留**，未重置、未追认。
- 未加载 Desktop 插件，未做全局插件注册，未修改全局配置，未读取真实用户凭据（本轮只用合成令牌 `synthetic-gui-token` 与临时目录）。
- 未修改 OpenCode 本体、固定 SOP runtime 与 gates、其他仓库；未 push、未发布、未部署、未访问生产；未做 Git 提交（本包无提交授权）。
- 验证只用仓库内替身 + 本机真实回环 HTTP 服务 + 真实 Core（`FakeAdapter`）；**未**把构建成功当作 Desktop 加载成功。

## 2. 评审意见 → 修复 → 验证映射

| 评审项 | 要求 | 落点 | 验证 | 状态 |
|---|---|---|---|---|
| **Standards S1（P1，凭据落在窗口侧）** | 发现记录、令牌读取、HTTP 移到官方 2.3.0 支持的主进程侧；窗口只拿脱敏的当前项目状态 | `plugins/maef-desktop-panel/src/main.ts`（`provideTeamStatus`，`ctx.provide(Ipc)`）、`src/core-access.ts`（发现记录 + 令牌 + GET）、`src/node-fs.ts`（主进程才取 `node:fs`）、`src/contract.ts`（受限 Ipc）、`src/gui.tsx`（窗口侧 `ctx.main(Ipc)`）；`packages/maef-gui/src/{core-http,discovery}.ts` 把 HTTP 半部与发现半部拆成无 Node 依赖的模块，`reader.ts` 保留 Node 侧入口 | `plugins/maef-desktop-panel/tests/bridge.test.ts`：“reads the Core with the control token and never returns it”“keeps the token out of an error the window would show”；`tests/boundary.test.ts`：“does not read the file system or the Core”“holds no credential of its own”“keeps the Core access in the main-process module alone” | 已修复（源码与替身/回环层面）；Desktop 实际加载 **NOT_RUN** |
| **Standards S2（P2，异步刷新与项目/生命周期脱节）** | 同步捕获当前会话/目录；请求代次或等价机制拒绝晚到结果；随宿主卸载/取消 | `src/panel-controller.ts`（`sync()` 同步捕获目录、`generation` 代次、`dispose()`、`options.signal`）、`src/gui.tsx`（`createEffect` 内同步读 `ctx.sessions.current()?.directory` 后再请求） | `tests/panel-controller.test.ts`：“clears the old data as soon as the session changes to another project”“drops the reply of the previous project when the session changes”“keeps the newest reply when the answers arrive out of order”“shows the newest answer of two consecutive refreshes”“drops a reply that arrives after the panel went away”“drops a reply that arrives after the plugin was disabled” | 已修复 |
| **Standards S3（P2，取到并展示其他项目清单）** | 未注册项目不读团队状态、不展示全局项目列表；内部注册判定由受限桥接完成 | `src/core-access.ts`（`resolveProject()` 用 realpath 注册映射；未注册即返回 `unregistered`，不发团队状态请求）；窗口不再持有项目清单（`src/panel.tsx` 无清单渲染） | `tests/bridge.test.ts`：“does not read the team status of a directory that is not registered”（断言服务端只收到 `/v1/info` 与 `/v1/projects`，没有 `initializations` 请求）；`tests/panel-controller.test.ts`：“shows that the directory is not a registered project and no team status” | 已修复；**口径说明**：为把目录解析成注册项目，主进程在身份校验后额外做一次 `GET /v1/projects` 元数据查询，该清单不离开主进程，**不是零请求** |
| **Spec R1（P1，切项目残留旧团队）** | 切项目后不得残留上一个项目的 ready/text | `src/panel-controller.ts`（`sync()` 变更即清空 text/detail/refreshedAt） | `tests/panel-controller.test.ts`：“clears the old data as soon as the session changes to another project”“drops the reply of the previous project when the session changes” | 已修复 |
| **Spec R2（P2，晚到结果与卸载未设防）** | 覆盖 A→B→A、乱序响应、关闭/禁用后回包 | 同上（代次 + `dispose()` + `signal`） | `tests/panel-controller.test.ts`：A→B→A 两项、乱序一项、连续刷新一项、卸载后回包一项、禁用后回包一项 | 已修复 |
| **Spec R3（P2，未注册项目展示全局项目列表）** | 窗口不得收到其他项目数据 | `src/core-access.ts` / `src/bridge.ts`（回包 schema 只有 `kind/text/detail/project/refreshedAt`） | `tests/boundary.test.ts`：“answers with the status of one project and no credential”“takes a directory and nothing else”“has exactly one method” | 已修复 |
| **Spec R4（P2，投影忽略当前绑定暂停状态）** | 当前 binding 的 `reconciliation_required` 优先于历史 `succeeded` | `packages/maef-gui/src/view-model.ts`（`needsReconciliation` 同时看 operation 与 binding；新增 `bindingStatus` 字段与“当前绑定正在等待对账”问题项） | `packages/maef-gui/tests/view-model.test.ts`：“prefers the pause of the current binding over a historical success”（负例：operation=succeeded、binding=reconciliation_required → 状态 `needs_reconciliation`，渲染含 `binding: reconciliation_required`） | 已修复（投影边界）。**说明**：这是投影层修复，未声称当前端点已能返回该组合 |
| **措辞项（“共用渲染器所以不可能漂移”）** | 改为测试实际支持的表述 | `packages/maef-gui/src/render.ts` 文件头、`packages/maef-gui/src/reader.ts` 文件头、`.sop/docs/design.md` 第 12 行、`docs/reviews/B1-session-binding-gui-slice-result.md` §3.2 | `tests/integration/gui-parity.test.ts` 仍对同一真实 Core 逐字比对 GUI 文本与 `maef status --format text` 文本（渲染一致），取数路径不同的事实写进文档 | 已改写为“相同输入渲染出相同文本；两处取数路径不同” |

## 3. 现在的进程边界（实际实现）

```
窗口（renderer）                          主进程（Electron main）
──────────────────────────────────────    ────────────────────────────────────────────
setup(ctx)                                main(ctx)
  ctx.main(Ipc).status({directory})  ──▶  ctx.provide(Ipc, { status })
                                            ├─ 调用方校验：window id 必须是本应用的窗口
                                            ├─ 读发现记录 ~/.maef/run/core.json（主进程）
                                            ├─ 读令牌文件（主进程，仅用于 Authorization 头）
                                            ├─ GET /v1/info：校验 storeId/executionEpoch（不符即停）
                                            ├─ GET /v1/projects：目录 → 注册项目的 realpath 映射
                                            │    （未注册 ⇒ 不读团队状态，不返回清单）
                                            └─ GET /v1/projects/<id>/initializations/
                                                 ⇒ 只回一个项目的脱敏状态
  渲染器只拿到 kind/text/detail/project/refreshedAt
```

- 受限 Ipc 只有一个方法 `status`，入参只有 `directory` 一个字段：**没有**文件、URL、请求头、请求体或通用 HTTP 代理能力。
- 窗口侧代码不导入 `node:fs`、`node:path`、Core 访问或读取器（`tests/boundary.test.ts` 静态断言）；`node:fs` 只在主进程调用时以 `process.getBuiltinModule("node:fs")` 取用，构建产物中它是惰性求值，渲染器加载 bundle 不会触发它（已在 `dist/gui-experimental.cjs` 中核对：`require("node:fs")` 不在顶层）。
- 令牌不出现在回包、错误文本或任何离开主进程的字符串里（主进程出口统一做 `[redacted]` 替换，并有断言）。
- 目录→项目的映射基于 realpath 包含关系（不是小写字符串比较）；Windows 上仅对 realpath 结果做大小写归一。

## 4. 行为测试（本轮新增 28 项；替换了“只测纯投影”的做法）

| 文件 | 项数 | 覆盖 |
|---|---|---|
| `plugins/maef-desktop-panel/tests/bridge.test.ts` | 8 | 主进程侧，对**真实回环 HTTP 服务**：当前项目状态、令牌只进请求头不进回包、未注册目录不读团队状态、store/epoch 不符时只发 `/v1/info`、非法调用方被拒且零请求、空目录被拒、无 Core 时不请求、错误文本去令牌 |
| `plugins/maef-desktop-panel/tests/panel-controller.test.ts` | 11 | 窗口侧控制逻辑：显示当前目录状态、切项目立即清空、丢弃上一个项目的回包、乱序回包、连续刷新、卸载后回包、禁用后回包、未注册目录、无会话时不发请求、状态字段集合只有五个、订阅者收到状态变化 |
| `plugins/maef-desktop-panel/tests/boundary.test.ts` | 8 | 进程边界的形状：窗口不读文件系统/Core、窗口不持凭据、窗口不自己发连接、Core 访问只在主进程模块、Ipc 只有一个方法、入参只有 directory、回包字段固定、Ipc id 位于插件 id 之下 |
| `packages/maef-gui/tests/view-model.test.ts` | +1（12 项） | 当前 binding 暂停优先于历史 succeeded 的负例 |

保留：`tests/integration/gui-parity.test.ts`（3 项，对同一真实 Core 比对面板文本与 `maef status --format text` 文本）。

**插件进入质量闸门**：`package.json` 新增 `plugin:typecheck` / `plugin:build` / `plugin:test`，`pnpm run verify` 现在包含插件类型检查与插件构建；插件行为测试既在 `pnpm run test` 中（`vitest.config.ts` 纳入 `plugins/**/tests/**`），也有插件自己的入口 `npm --prefix plugins/maef-desktop-panel run test`。未新增任何依赖：插件沿用它自己的 `node_modules`，类型检查/测试使用主仓已固定的 `typescript@5.9.3` 与 `vitest@5.1.0`。

## 5. 命令、退出码与实际结果

| 命令 | 退出码 | 实际结果 |
|---|---|---|
| `pnpm run typecheck` | 0 | `tsc -b tsconfig.build.json --force` 通过 |
| `pnpm run lint` | 0 | `eslint packages tests --max-warnings 0` 通过（插件目录不在主仓 lint 范围内，未新增） |
| `pnpm run test` | 0 | **139 项通过 / 16 个文件**（上一轮 111 / 13；本轮新增 28 项：插件 27 项 + 投影负例 1 项） |
| `pnpm run security` | 0 | `dependency audit: passed`；`security gate: no obvious secret findings` |
| `pnpm run test:integration` | 0 | **7 项通过 / 3 个文件** |
| `pnpm run verify` | 0 | typecheck + lint + test + security + integration + 插件类型检查 + 插件构建，全跑通过 |
| `npm --prefix plugins/maef-desktop-panel run typecheck` | 0 | `tsc --noEmit -p tsconfig.json` 通过（`src` + `tests`） |
| `npm --prefix plugins/maef-desktop-panel run build` | 0 | `dist/gui-experimental.cjs` **13.35 kB**（gzip 4.99 kB；上一轮 9.70 kB），13 modules transformed |
| `npm --prefix plugins/maef-desktop-panel run test` | 0 | **27 项通过 / 3 个文件** |
| `python scripts/validate-kit.py` | 0 | 8 schema / 8 正例 / 42 反例 / 8 任务卡 / 17 required AC；`runtime_tests: NOT_RUN`、`sop_L4: NOT_RUN`、`human_approvals: PENDING` |
| `python .sop/runtime/sop.py doctor` | 0 | 环境前置诊断通过（6 项 passed） |
| `python .sop/runtime/sop.py sync` | 0 | 状态同步完成（L0 一次、L2 一次；L2 指纹以 `.sop/sync.json` 为准，每次同步后随文档改动更新） |
| `python .sop/runtime/sop.py audit` | 0 | L0 audit 通过；L2 audit 通过 |
| `python .sop/runtime/sop.py check` | 0 | L0 检查通过；L2 检查通过 |
| `python .sop/runtime/sop.py guard --stage L2` | 0 | 同步到 L2 后无阻塞项（B1-S1 本身仍 blocked/blocked）；在同步到 L2 之前该命令退出码为 1（同步记录过期 + design 复核范围变化），两者都已在本轮解决 |
| `python .sop/runtime/sop.py verify` | 0 | 固定 SOP 全量验证通过（build/lint/test/security/integration 全跑） |

说明：`pnpm run verify` 输出中的 `node.exe :` 段落是 pnpm 在 Windows 上转发 stderr 的噪音，不是失败；verify 退出码为 0。

## 6. 未运行与未证明（NOT_RUN）

1. **面板未加载到用户的 OpenCode Desktop**：加载需要全局插件注册，属负责人授权范围，本轮未做。**构建成功不等于加载成功**，面板的实际呈现效果未被见证。
2. **真实团队创建的 GUI 验收未运行**：需要负责人明确实例与新的原生会话预算。
3. **面板与真实原生会话的联动未运行**：本轮用合成令牌与可控 Core。
4. **持久数据实例身份仍明确未证明**（BR-08）：完整 DB 复制/备份还原/历史回滚不可检出，不得延伸到生产/发布。
5. **B1-S1 仍未完成**：AC-025 双入口一致（面板侧未见证）、独立产品 Guardian 复核、L3/L4 与整故事验收均未完成。
6. **原生 lab 脚本修订版仍未对真实原生运行时跑过**（沿用上一轮结论）。
7. **OpenCode 2.3.0 的消息发送 / 读取结果 / 权限 / 取消 API 未被真实调用过**：下一包合同草案 `docs/tasks/MAEF-minimal-work-loop-draft.md` 只引用了本机固定的 `@opencode/plugin` 与 `@opencode/client` 2.3.0 类型声明和官方文档中的协议事实，并明确标注为“已验证原生能力（类型与文档）”与 NOT_RUN；本轮没有发出任何提示、没有触发任何权限流程、没有中断任何会话。
8. **最小三角色工作闭环只是合同草案**：没有实现、没有运行时、没有真实三角色演练；其中“派发意图先落盘”“按原 messageID 核对且不自动重发”“不宣称 exactly-once”“限额或故障后落盘已知状态并显式恢复”等均为提议，未经任何代码或实验验证。

## 7. 剩余阻塞与需要负责人决定的事项

| 事项 | 需要谁 | 内容 |
|---|---|---|
| Desktop 面板实际加载见证 | 负责人 | 需要全局插件注册（或等效的明确注册方式）与恢复动作；本轮只给出准确差异，未执行 |
| 真实团队创建 + GUI 验收 | 负责人 | 需要明确的实例、目录、模型与**新的**原生会话预算；既有 9/4 偏差不得用来规避这次批准 |
| 桥接的残余口径 | 负责人 | 窗口只能按目录请求“已注册项目”的状态；主进程无法从公开 SDK 得知某个窗口当前路由到哪个会话，因此“窗口只能问当前项目”目前靠窗口侧诚实上报 + 主进程 realpath 注册映射 + 只回一个项目来限制。若要求主进程独立裁定“这必须是该窗口当前的目录”，需要新增 Core/宿主接口或架构决定，本轮未提出该扩展 |
| A→B→A 在真实 Desktop 中的表现 | 负责人 | 替身层面已覆盖；真实窗口路由行为需在获准加载后见证 |

## 8. 文件改动（工作区未提交）

| 文件 | 改动 |
|---|---|
| `packages/maef-gui/src/core-http.ts`（新） | 无 Node 依赖的 HTTP 半部：`request` / `listProjects` / `fetchStatus` / `API_VERSION` / `GuiError`；支持外部 signal 与 15s 超时 |
| `packages/maef-gui/src/discovery.ts`（新） | 无 Node 依赖的发现半部：`parseDiscovery` / `parseCoreEndpoint` / `readCoreEndpointFrom`（注入文件读取）/ `defaultRunDir` |
| `packages/maef-gui/src/reader.ts` | 改为组合上面两个半部；保留 `readCoreEndpoint` / `readTeamStatus` 供 CLI 侧集成测试使用 |
| `packages/maef-gui/src/view-model.ts` | 当前 binding 的 `reconciliation_required` 优先；新增 `bindingStatus` 字段与“当前绑定正在等待对账”问题项 |
| `packages/maef-gui/src/render.ts` | 新增 `binding:` 行；文件头改为“相同输入渲染一致，取数路径不同” |
| `packages/maef-gui/src/index.ts` | 导出新增模块 |
| `packages/maef-gui/tests/view-model.test.ts` | +1 项：当前绑定暂停优先的负例 |
| `plugins/maef-desktop-panel/src/contract.ts`（新） | 受限 Ipc 定义：一个方法、一个人参、回包 schema |
| `plugins/maef-desktop-panel/src/core-access.ts`（新） | 主进程侧的 Core 访问：发现记录 + 令牌 + 身份校验 + realpath 注册映射 + 单项目状态；出口去令牌 |
| `plugins/maef-desktop-panel/src/bridge.ts`（新） | 调用方校验与请求范围校验，回包只含脱敏状态 |
| `plugins/maef-desktop-panel/src/panel-controller.ts`（新） | 窗口侧控制器：同步捕获目录、代次淘汰、卸载/禁用取消、清空旧数据 |
| `plugins/maef-desktop-panel/src/panel.tsx`（新） | 只读视图，无项目清单 |
| `plugins/maef-desktop-panel/src/main.ts`（新） | 主进程半部，唯一接触 Core 的模块 |
| `plugins/maef-desktop-panel/src/node-fs.ts`（新） | 主进程才取 `node:fs`（`process.getBuiltinModule`），渲染器加载不触发 |
| `plugins/maef-desktop-panel/src/gui.tsx` | 改为 `main` + `setup` 两半；窗口侧只经 `ctx.main(Ipc)` |
| `plugins/maef-desktop-panel/tests/*.test.ts`（新 3 个） | 27 项行为测试 |
| `plugins/maef-desktop-panel/package.json` / `tsconfig.json` | 新增 `typecheck`/`test` 脚本；tsconfig 纳入 `src/**/*.ts` 与 `tests/**` |
| `vitest.config.ts` | 纳入 `plugins/**/tests/**` |
| `package.json` | 新增 `plugin:typecheck` / `plugin:build` / `plugin:test`，并接入 `verify` |
| `.sop/docs/design.md` / `.sop/docs/risk.md` | 按实际实现改写 GUI 切片描述；新增两条风险；修正漂移表述 |
| `.sop/reviews/design.md` / `.sop/tasks.json` / `docs/PROJECT_STATUS.md` | 本轮范围登记（design scope_sha256 更新为 `7ce50f3975708c763d917f17b3958ea406e6c9b86bb6ad0a46d55ce48091f098`）、账本记录与状态更新 |
| `docs/tasks/MAEF-minimal-work-loop-draft.md`（新） | 下一包最小三角色工作闭环**合同草案**（仅提议，未实现、未授权） |

## 9. 工作区状态

- 分支 `b1-dev`，HEAD 仍为 `ea65e43`（本轮**未提交**：本包没有提交授权）。
- 原有未跟踪文件 `docs/reviews/B1-gui-ea65e43-review.md`、`docs/tasks/MAEF-first-self-hosting-next.md` **原样保留**。
- 本轮新增/修改的文件全部留在工作区，未 reset、未 clean、未改写历史、未创建标签。
- `sop.py sync --stage L2` → `audit --stage L2` → `check --stage L2` → `guard --stage L2` → `verify` 全部退出码 0；`guard --stage L2` 在最终同步后无阻塞项；B1-S1 保持 `blocked` / `blocked`。
