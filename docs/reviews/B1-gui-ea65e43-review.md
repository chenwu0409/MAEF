# ea65e43 薄 GUI 与实验工具复审

日期：2026-11-16。项目 F:/projects/MAEF；分支 b1-dev；基点 b0e8ef4；目标 ea65e43。评审者：本助手，含两个并行源码复审；不是 MAEF 产品 Guardian 验收。

结论：实验工具两项残留接受限定修复结果；薄 GUI 需修订后再进入真实 Desktop 加载。可以立即准备最小协作闭环，不以完善 Dashboard 为前置。B1-S1 不改为完成，不改审批或原生预算。

## Standards 轴

1. **P1：凭据处理落在窗口侧。** `plugins/maef-desktop-panel/src/gui.tsx:30` 的 `setup` 直接调用 `reader.readCoreEndpoint`；`packages/maef-gui/src/reader.ts:72` 读取令牌并返回给窗口侧，随后携带它请求 Core。安装的 @opencode/plugin 2.3.0 `dist/gui/plugin.d.ts` 明确 setup 运行于窗口，main 运行于主进程，并提供 ctx.main IPC。当前没有 main/受限桥接。违反 `.sop/docs/design.md:58`。把发现、令牌读取与 HTTP 留在主进程，窗口仅接收脱敏的当前项目视图；不得通过任意 URL/文件路径/HTTP 代理接口绕过限制。此为源码边界问题，未加载插件不等于已泄露真实令牌。
2. **P2：异步刷新与项目/生命周期脱节。** `gui.tsx:75` 的 effect 启动异步 refresh；当前会话在第一次 await 后的第 53 行才读取。切换项目不能建立此处的同步响应式依赖；没有请求代次或卸载取消，旧请求可以回填。违反当前项目范围及 AC-026。官方 SDK setup 类型说明也要求异步工作绑定生命周期信号。
3. **P2：非目标项目获取并展示其他项目清单。** `gui.tsx:51` 先获取全部项目，167 起在错误/未注册项目展示名称和根目录；`reader.ts:131` 的 listProjects 也未先验证发现记录身份。违反 AC-026 与发现记录核验约束。

本轴 3 项硬约束问题，最严重 P1；无单独风格气味意见。

## Spec 轴

1. **P1：切项目残留旧团队。** `gui.tsx:75` 与第 53 行的异步依赖问题可使 A 项目的 ready/text 留在 B 项目。AC-026 要求“非目标/未注册项目清空旧数据、不查询”。
2. **P2：晚到结果和卸载未设防。** `gui.tsx:38` 的 refresh 不固定请求所属的 session/project，不淘汰旧代次，也不随卸载取消。必须覆盖 A→B→A、乱序响应、关闭/禁用后回包。
3. **P2：未注册项目展示全局项目列表。** `gui.tsx:51`、167 和 reader.listProjects 在确认项目及 store/epoch 之前读取/显示全局列表，与 AC-026 不符。内部解析当前注册关系应由受限桥接完成，窗口不得收到其他项目清单；未注册目录不得继续查询团队状态。若需要最小注册关系查询，应明确其范围并与验收口径一致，不声称零请求。
4. **P2：投影忽略当前绑定暂停状态。** `packages/maef-gui/src/view-model.ts:219` 优先取历史 operation.status；历史 succeeded 与 binding.reconciliation_required 并存时可算出 ready。Core 目前会拦截许多这类查询，尚未证明此组合能由当前端点返回，因此作为投影边界修复项，不声称已实测产品误报。应以当前 binding 的暂停状态优先，补负例。

本轴 4 项，最严重 P1。两轴有重叠，不相加为独立缺陷总数。

## 接受的范围

- 实验清理前逐级 lstat/realpath、全部自建进程退出门禁已接入；正常模式权威预算路径与硬上限已接入。本次仅替身证据，不扩张为真实原生实验通过。
- 共享投影/渲染器有价值；只能保证相同输入的渲染一致。GUI 与 CLI 的取数路径不同，不能据此宣称不会漂移。
- build、lint、插件独立 tsc --noEmit、现有 Vitest **111/111（13 文件）**、validate-kit **8 schema / 8 正例 / 42 反例 / 17 required AC** 已独立复跑通过。测试含 7 项集成；未重复单跑集成。它们未实际挂载 Desktop 插件，不覆盖上述窗口生命周期和安全边界。
- security 首次受限网络复跑返回 `dependency audit: unavailable`、退出 1，未视为通过；允许联网只读复跑后依赖审计 passed、源码秘密扫描无明显发现、退出 0。本次未执行 SOP sync/登记审批/改任务状态。
- 未读取真实凭据，未加载插件，未启动原生服务/创建 Session/调用模型，未写应用代码，未提交或 push。

## 后续入口

见 `docs/tasks/MAEF-first-self-hosting-next.md`。先修边界，再验证最小三角色工作闭环；真实实例、原生会话和模型调用预算必须另行明确，既有 9/4 偏差保留。

响应式事实依据：[Solid createEffect 官方文档](https://docs.solidjs.com/reference/basic-reactivity/create-effect)；SDK 进程边界依据为本机固定 2.3.0 包的 `dist/gui/plugin.d.ts` / `context.d.ts` / `main.d.ts`，它们证明公开类型契约，不证明 Desktop 运行时已加载成功。
