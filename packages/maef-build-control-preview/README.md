# Build 控制能力边界：独立预备版

状态：已实现与本地验证，未接入正常启动路径。不是新宿主、不是批准来源、不复制角色规范。

> **2026-11-25 更新（已接线）**：本目录里的 `control.mjs` 是**设计底稿**，保留作历史记录；**现在生效的实现**是 `packages/maef-cli/src/build-control.ts`（能力边界）与 `packages/maef-cli/src/build-control-adapters.ts`（真实只读报告／真实批准来源／固定 resume／跨进程决定消费锁），命令行入口是 `maef build-control report｜resume｜decision-draft`，测试在 `packages/maef-cli/tests/build-control.test.ts` 与 `build-control-cli.test.ts`。下面「后续接入条件」的第 3 条（跨进程消费锁）已由独占标记文件实现；第 4 条（观察摘要不是数据库版本号）与第 5 条（普通 Build 仍可绕开）**仍然成立**，没有被这次接线改变。汇总记录见 `docs/reviews/2026-11-25-harness-optimization-batch1.md`。

## 接口

`createBuildControl({ target, readReport, readDecision, resume, now })` 由可信应用层装配。Agent 不能提供这些适配器，也不能选择可执行程序、工作目录或任意参数。

`target` 在启动时绑定原生 run_id 和冻结 package_digest。`handle` 只接受：

```json
{"operation":"report","previous_fingerprint":"可选的上次64位摘要"}
```

```json
{"operation":"resume","decision_id":"真实继续决定的引用编号"}
```

未知字段、shell/run/retry/release 等操作拒绝。report 返回经过收窄的运行状态、数量、下一动作和观察摘要，不回传原始报错、业务正文或角色结论；相同观察给出 unchanged。active 仅表示账本状态，返回等待或提交具体存活异常，不据此擅自恢复。

resume 仅用于 paused、已知无未收敛派发、有剩余派发额度的原轮。readDecision 必须从实际可信批准来源映射继续决定，不能读取任意 Agent 自写文件就视为批准。必要字段为 status=approved、action=continue_existing、原 run_id/package_digest、观察摘要、实际 source、note、expires_at；禁止附带权限/预算变更。执行前再读一次报告，状态变化或决定过期拒绝。恢复异常只返回固定错误与“先核对原结果”，不自动重试。

## 后续接入条件

1. 在 run-61 结束、确认无执行写入者后再接线；本模块不加载或改变 run-61 文件。
2. readReport 复用标准只读报告；resume 复用标准 runner，不另写进程/会话生命周期代码，仍执行原批准、deadline、绑定、预算、租约和未知效果检查。
3. 真实审批适配器校验委托范围与来源，并解决跨进程重复消费继续决定的持久化问题。该预备版只有单实例请求互斥，不提供跨进程审批消费锁。
4. 观察摘要只是收窄报告的摘要，不是数据库版本号，也不能消除重读后至执行之间的竞态。最终状态检查/租约须由既有 runner 完成；真实集成应补暂停标识或等价的原子前置条件，不能声称本模块已提供 CAS。
5. 给正常 Build 配置真正受限的工具入口；完整开发工具只留给另行授权的维护模式。当前没有修改 OpenCode 全局配置，也没有阻止普通 Build 绕开本模块调用通用工具。
6. 健康检查、预算追加、未知派发对账、完整启动准备不在本预备入口中；这些分支返回明确待决动作，不能自动放宽。它不承诺所有暂停都能自动接续。

测试：`node --test packages/maef-build-control-preview/control.test.mjs`。该目录没有 package.json，不注册工作区包、不加入主构建；根配置和已编译 dist 均未修改。使用新模块仍需实际接线与集成验证。
