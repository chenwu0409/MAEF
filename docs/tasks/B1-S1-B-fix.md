# B1-S1-B 修复任务：基础性缺陷与回归补强

日期：2026-11-16。状态：**待实施修复任务 / 未签发运行合同**。依据 `docs/reviews/B1-S1-B-ce34a41-review.md`（Standards 5 项 + Spec 7 项）。

本文件是修复任务说明，不修改已确认宪法、不批准 acceptance/release、不标假完成。所有实现/测试由 OpenCode 执行者完成；本助手继续外部评审。

## 1. 修复范围与优先级

按评审报告的 P1/P2 分级，P1 优先。

### Standards（规范与安全）

| # | 级别 | 问题 | 文件 | 修复要求 |
|---|---|---|---|---|
| S1 | P1 | 单实例锁为空实现 | `packages/maef-core/src/runtime.ts` (lockExclusive/unlockExclusive) | 真正的 OS 级排他锁或等效；两个进程争用同一 store，第二方返回已核验实例或冲突；失败方不改 token/discovery/epoch；异常退出后受控恢复 |
| S2 | P1 | stop 只凭 PID 杀进程 | `packages/maef-cli/src/core-commands.ts:85`；`packages/maef-core/src/http.ts:124` | 经认证入口核对 store/epoch 后安全退出；伪造/残留 PID 不触发；HTTP /v1/stop 实现真实停止；不停止用户 OpenCode 服务 |
| S3 | P1 | 安全门禁在检查不可用时仍可能通过；秘密扫描因 `...` 等豁免整文件 | `scripts/security-gate.mjs:16,52` | 区分审计发现/不可用/执行异常；局部例外有依据；用合成标记验证拒绝 |
| S4 | P2 | Windows 令牌权限未设置/验证 | `packages/maef-core/src/runtime.ts:105` | 设置或验证 ACL；无法保证时拒绝启动或报告阻塞；不打印令牌 |
| S5 | P2 | 未实现 Origin 拒绝 | `packages/maef-core/src/http.ts:42` | 合法非浏览器 CLI 保持可用；未知/不允许 Origin 被拒绝且无 native 副作用 |

### Spec（需求与实现）

| # | 级别 | 问题 | 文件 | 修复要求 |
|---|---|---|---|---|
| R1 | P1 | 原生数据身份使用被禁止的地址派生值 | `packages/maef-adapter-opencode/src/index.ts:67` | 分别定义并核验原生项目归属与数据实例身份；公开证据不足时保持阻塞；版本不兼容 fail-closed |
| R2 | P1 | 创建与对账未核对期望角色及项目 | `packages/maef-adapter-opencode/src/index.ts:121`；`packages/maef-core/src/core.ts:314,397` | Adapter 不用请求值补齐缺失 agent；Core 比对返回目录/角色/parent/digest；错误目录/角色/非顶层/重复 ID 不可 succeeded；必要时记录为待核对 |
| R3 | P1 | HTTP 路径中的项目 ID 没有绑定操作 | `packages/maef-core/src/http.ts:108,120` | 项目存在性与操作归属同时检查；拒绝时 Adapter 无调用/无副作用 |
| R4 | P1 | 新控制接口未落实单一 Schema 和严格输入约束 | `packages/maef-core/src/http.ts:86` | 明确版本机制并从根契约执行校验；对 initialize/resume/reconcile/stop 实际输入验证；不新建第二份手工权威 Schema |
| R5 | P1 | 必需的集成验证被空门禁放行 | `scripts/integration-gate.mjs:12`；`package.json`；`.sop/project.json` commands | 至少提供可复跑的真实 CLI→HTTP→Core→SQLite 集成（可控 Adapter），同一命令供 verify/SOP 使用；缺测试明确失败或未就绪 |
| R6 | P2 | 默认 status 命令调用不存在的路由 | `packages/maef-cli/src/commands.ts:78` | 运行真实 CLI 入口验证 start/status/query/resume/reconcile/stop；`core-commands.ts:63` 的 start 返回 baseUrl 仅为 `http://` 也需修正 |
| R7 | P1 | 重启后的在途操作和失败操作缺乏受控接管恢复 | `packages/maef-core/src/server.ts:53`；`packages/maef-core/src/store.ts:105`；`packages/maef-core/src/core.ts:415` | 旧 in_progress intent → reconciliation_required；已确认失败步骤可显式接管恢复；旧执行者晚到写被拒绝；deriveStatus 对首角色失败+后续 not_started 闭合 |

## 2. 验证要求

- **Fake 测试**：未知创建必须先产生一次可观察副作用再丢响应；覆盖绑定提交失败、持久锁/启动代次、重复请求/模式冲突、认证/路径拒绝。不得用不存在 ID 的查询错误替代创建结果未知测试。
- **真实测试**：CLI→HTTP→Core→SQLite→OpenCode 完成 1+3 创建、查询、重复不增建、Core 重启/CLI 重连同实例。后段 GUI/CLI 一致性未完成，不将对应完整 AC 全标 passed。
- **质量门**：真实 test/build/lint/security/integration 参数数组；Vite/TS 转译不代替类型检查。安全门覆盖实际未授权/越权/秘密输出断言及依赖风险核验。
- **SOP**：按固定 SOP 执行 verify/audit/sync/check；B1-S1 仍在进行，GUI 及整故事未验收前不 done。

## 3. 停止条件

- 任何需要修改 OpenCode 本体或全局配置的步骤
- 任何需要安装依赖或启动服务的步骤（未授权）
- 任何无法通过公开扩展点完成的能力
- 跨项目访问、未知副作用、证据无法核对
- 原生数据身份公开接口不足 → 报告 CAPABILITY_UNAVAILABLE/具体阻塞，不以假身份放行

## 4. validate-kit.py 问题

评审报告指出 `validate-kit.py` 本轮出现 JSON 解析失败（trailing comma），扫描范围仅排除 `.venv`，依赖安装后会覆盖 node_modules 等非准备输入。执行者需诊断并修正真实扫描边界，保留契约/任务断言。不降低失败标准。

## 5. 交付要求

- 每项修复映射到具体文件/函数
- 真实命令/退出码/数量及日志路径
- 未验证项
- 依赖/源码/锁的对应关系
- 当前 HEAD/工作区
- SOP 真实检查结果
- 本地提交（不 push）

## 6. 需要用户批准的具体动作

1. 确认本修复任务进入 OpenCode 执行（原 B1-S1-B 范围内，不扩展 GUI/B2/模型兜底）
2. 确认原生数据身份策略：若公开接口不足，接受 CAPABILITY_UNAVAILABLE 阻塞
3. 确认 Windows ACL 方案：设置权限或报告阻塞

---

> 本文件为修复任务说明，不代表已授权实施。用户需明确转交后 OpenCode 执行者方可开始修复。