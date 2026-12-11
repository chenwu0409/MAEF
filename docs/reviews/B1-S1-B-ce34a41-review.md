# B1-S1-B 外部代码与契约评审

日期：2026-11-16。固定交付 HEAD：`ce34a41`；前置基线：`11379ba`；比较：`git diff 11379ba...ce34a41`。实现提交 `bffb9b6`，治理提交 `ce34a41`。

结论：已形成可运行的 Core/Adapter/CLI 初稿；当前不接受为完成本段所要求的可靠执行基础。先修复本报告的已确认问题，再复跑，不进入 GUI/B2。不将问题归因于 MiniMax 或 Beam：缺少模型切换的实际分界证据，不能判断由哪个模型引入。

本助手仅审阅与复跑已有检查，未修改项目源码、测试、配置、SOP 状态或 Git。下述修复是交接建议，不是由本助手执行 Coding。

归档更正（2026-11-16）：本报告属于 B1-S1-B 正式研发 SOP 的外部评审与修复交接记录，权威存档为 `F:/projects/MAEF/docs/reviews/B1-S1-B-ce34a41-review.md`。此前误存于项目外，现已复制迁入并核对迁入前后 SHA256 一致；项目外旧文件仅作历史副本，不再维护。此项不是未来课题讨论，不应因避免工作区变化而排除在项目档案之外。

本次归档新增项目文档，会改变固定 SOP 的源码指纹和 Git 工作区状态。执行者应在后续修复收口时按真实范围审阅、提交并重新运行适用的验证及 sync/check；不得沿用旧同步记录声称当前已通过。新增评审记录本身不等于需求/设计变更，不自动取消原批准，也不新增批准、推进任务状态或授予实施权限。

## Standards：规范与安全（5 项）

### S1 [P1] 单实例锁为空实现

位置：`F:/projects/MAEF/packages/maef-core/src/runtime.ts:179`，相关 `:128`、`F:/projects/MAEF/packages/maef-core/src/server.ts:42`。

`lockExclusive()` 仅执行 `void fd`，所谓排他 marker 并未创建；锁文件以 `a+` 打开也不提供排他性。两次启动都能取得所谓锁，成为两个可写 Core，并覆盖同 runDir 的 discovery/token。锁还须与实际 store 所有权绑定，不能只通过不同 runDir 绕开。

依据：任务 §5.1、设计单 Core 写入及重复启动约束。修复验收：真实两个独立进程争用同一 store，第二个返回已核验实例或冲突；失败方不改 token/discovery/epoch，不影响第一写入者。验证异常退出后的受控恢复，不能只用同进程内存锁。

### S2 [P1] stop 只凭 PID 杀进程

位置：`F:/projects/MAEF/packages/maef-cli/src/core-commands.ts:85`；HTTP `/v1/stop` 在 `F:/projects/MAEF/packages/maef-core/src/http.ts:124` 只返回标志。

停止命令仅确认 discovery 中 PID 存活就发送 SIGTERM，未认证 Core、核对 store/epoch。残留发现文件遇 PID 重用可能停止无关进程。HTTP stop 则未实现真实停止。

依据：任务 §5.1、设计受控停止，不停止用户 OpenCode。修复验收：经认证入口核对预期身份后安全退出，保存/处理在途状态；伪造或残留 PID 不触发杀进程。使用本段创建的无业务合成进程验证，禁止对日常共享服务做破坏性测试。

### S3 [P1] 安全门禁在检查不可用时仍可能通过

位置：`F:/projects/MAEF/scripts/security-gate.mjs:16`、`:52`。

依赖审计发生命令启动、网络等错误且输出不匹配 severity 文本时，会被描述成 moderate/low 并返回成功。秘密扫描又因整个文件任何位置存在 `example`、`REDACTED` 或 `...` 就豁免该文件；包含 spread 语法的正常 TypeScript 文件也可能整体跳过。

依据：任务 §7 与 C-011。修复验收：区分审计发现、审计不可用和执行异常，不能把未知写成安全；允许的例外必须局部、有依据。用明确的无效审计输入及合成秘密标记验证拒绝行为，不使用真实秘密。

### S4 [P2] Windows 私有令牌权限未设置或验证

位置：`F:/projects/MAEF/packages/maef-core/src/runtime.ts:105`。

Windows 分支直接返回，理由是 runDir 位于用户 profile，但本任务支持 F: 项目下自定义 runDir。没有依据证明继承权限仅限当前用户，不能声称 user-only。

依据：设计运行目录与令牌权限条款。修复验收：设置或验证当前 Windows 环境可接受的 ACL，无法保证时拒绝启动或报告明确阻塞；不把令牌内容打印为证据。

### S5 [P2] 未实现明确要求的 Origin 拒绝

位置：`F:/projects/MAEF/packages/maef-core/src/http.ts:42`。

只检查 token，不拒绝未知 Origin。此问题不表示攻击者无需 token 即可调用 API；它是已要求的浏览器边界缺失。

依据：设计与 risk 的明确 Origin 条款。修复验收：合法非浏览器 CLI 保持可用，未知/不允许 Origin 被拒绝且无 native 副作用。

## Spec：需求与实现（7 项）

### R1 [P1] 原生数据身份使用被禁止的地址派生值

位置：`F:/projects/MAEF/packages/maef-adapter-opencode/src/index.ts:67`。

`dataInstanceId` 是 `opencode-2.3.0-${baseUrl}`；未使用可靠原生归属，probe 对实际版本也未拒绝不兼容。相同地址换数据存储仍生成相同身份。执行者已披露此项，但披露不等于架构例外获准。

依据：任务 §5.6“无可靠依据时明确阻塞，不用 Core ID 或相同端口替代原生归属”。修复验收：将原生项目归属与数据实例身份分别定义并核验，不能默认 projectID 就是整个存储实例 ID；公开证据不足时保持明确阻塞，不能发明官方字段或放宽当前设计。版本不兼容应失败关闭。

### R2 [P1] 创建与对账未核对期望角色及项目

位置：`F:/projects/MAEF/packages/maef-adapter-opencode/src/index.ts:121`；`F:/projects/MAEF/packages/maef-core/src/core.ts:314`、`:397`。

Adapter 在原生未返回 agent 时用请求值补齐，Core 未比对返回目录/角色与期望项目/角色就写入。reconcile 将 live 目录与已保存目录比较，遗漏原期望项目、角色、parent 和 digest 等一致性检查；错误目录可先被持久化，再与自身比较通过。

依据：任务 §5.3、AC-024。修复验收：错误目录、错误/缺失角色、非顶层、重复角色 Session ID、归属不符均不可成为 succeeded；必要时将“创建已发生但不符合绑定”记录为待核对，不能自动重建造成额外会话。

### R3 [P1] HTTP 路径中的项目 ID 没有绑定操作

位置：`F:/projects/MAEF/packages/maef-core/src/http.ts:108`、`:120`。

查询和 resume 仅用 operationId；使用 A 项目甚至不存在的项目路径，配 B 的操作 ID，仍能读 B 或恢复 B 的创建。它是项目/操作绑定错误，不应夸大为突破不同用户权限的证据。

依据：BR-04/06 与 API 响应仅含本项目。修复验收：项目存在性与操作归属同时检查，拒绝时 Adapter 无调用/无副作用。

### R4 [P1] 新控制接口未落实单一 Schema 和严格输入约束

位置：`F:/projects/MAEF/packages/maef-core/src/http.ts:86`。

初始化只读取 mode/key，忽略其他字段；未见支持版本的验证；根 schemas 仍仅七份旧提案，控制接口手写验证没有对应权威契约。

依据：任务 §3/§5.2 与 API 契约“根 schemas 唯一正文、未知字段/不支持版本拒绝”。修复验收：明确版本机制并从根契约执行校验，对初始化、resume、reconcile、stop 等实际输入验证，不新建第二份手工权威 Schema。

### R5 [P1] 必需的集成验证被空门禁放行

位置：`F:/projects/MAEF/scripts/integration-gate.mjs:12`；根 package.json 与 `.sop/project.json.commands.integration`。

不存在集成测试时以 exit 0 放行；pnpm verify 调该空门禁，而 SOP 调另一条 test:integration。即使输出诚实描述“没有测试”，仍不能形成集成通过的结论。

依据：任务 §3/§7 禁止空检查代替真实链路。修复验收：至少提供可复跑的真实 CLI→HTTP→Core→SQLite 集成（可控 Adapter），同一命令同时供 verify/SOP 使用，缺测试应明确失败或未就绪。原生日常服务不做破坏性注入；保留最多 4 个真实 Session 的原授权上限，不因修复刷新额度。

### R6 [P2] 默认 status 命令调用不存在的路由

位置：`F:/projects/MAEF/packages/maef-cli/src/commands.ts:78`。

未指定 operationId 的项目 status 调用集合 GET 路径，但 HTTP 没有注册此路由，默认使用路径返回 404。另 `core-commands.ts:63` 的 start 返回 baseUrl 仅为 `http://`，也是明确的返回值缺陷，需核对实际使用路径。

依据：任务要求可运行查询与准确命令。修复验收：运行真实 CLI 入口验证 start/status/query/resume/reconcile/stop 的可观察结果，而非只调用内部函数。

### R7 [P1] 重启后的在途操作和失败操作缺乏受控接管恢复

位置：`F:/projects/MAEF/packages/maef-core/src/server.ts:53`、`F:/projects/MAEF/packages/maef-core/src/store.ts:105`、`F:/projects/MAEF/packages/maef-core/src/core.ts:415`。

startEpoch 仅追加新 epoch；没有把旧 in_progress intent 变成 unknown/reconciliation_required，也没有已确认失败步骤的安全 epoch 接管。重启后的旧操作仍绑定旧 epoch，resume 写入被拒绝；若中断于在途创建且无绑定，reconcile 只遍历已有绑定，可得到空 problems 而没有识别未确认步骤。已有“explicit resume”测试实际上只断言新 epoch 被拒绝，不能证明成功恢复。

依据：任务 §5.5、§7、AC-021…024。修复验收：真实持久 DB 重开后，在途 intent 保守待对账、无重复创建；已确认未成功步骤能够显式接管并恢复；旧执行者晚到写被拒绝。另检查首角色明确失败、后续 not_started 时 deriveStatus 返回 in_progress 的状态闭合问题。不得仅移除 epoch 比较求通过。

## 本轮独立复跑与证据限制

- `pnpm exec vitest run`：Core 22 通过；HTTP 12 首次因回环连接 EACCES 失败，属于本次环境限制，不能据此归为产品错误。
- 在允许回环连接的环境中原样复跑现有 `packages/maef-core/tests/http.test.ts`：12 通过。结合前项，本轮确认已有 34 项测试可通过，不表示覆盖了本报告新增失败场景。
- `pnpm run lint`：退出 0。
- `python .sop/runtime/sop.py guard --stage L2 --json`：ready=true；该命令本身明确不代替业务验收。
- `python scripts/validate-kit.py`：本轮退出 1，根目录递归 JSON 解析遇到 trailing comma。当前扫描排除仅 `.venv`，依赖安装后会覆盖 node_modules 等非准备输入。未定位具体文件前不声称坏的是业务 Schema；需执行者诊断并修正真实扫描边界，保留契约/任务断言。
- 未重跑全量 build/security/audit，未启动实际 Core 或访问 OpenCode，未创建 Session、读取令牌/服务密码、改依赖或 Git。
- 本地 `.sop/evidence/b1-s1-b/` 观察为空；没有可独立核对的本轮真实创建/重启日志。用户贴出的成功摘要保留为实施者报告，不能替代当前可读原始证据；若日志另存，执行者应提供脱敏路径、版本和实际结果。
- 已有代码中的假 Adapter 响应丢失测试有真实计数思路，但尚不覆盖本地提交失败、跨进程锁、崩溃接管、真实 CLI 等全部要求。
- 原代码评审轮次前后 `git status --short` 为空，本助手当时未改动仓库；后续本次归档新增本报告，当前状态以实际 Git 输出为准。

## 给 OpenCode 的修复交接建议

项目：`F:/projects/MAEF`。会话：继续原普通 Build 执行会话；不是 MAEF-lab，不启动三角色智能派发。执行者：OpenCode，实现与测试由其承担，本助手继续做外部评审。

范围：沿用 `docs/tasks/B1-S1-B-execution.md` 原授权的 Core/Adapter/CLI、必要根契约/质量门与测试、真实证据及受影响 SOP/交付说明；不自动开 GUI/B2，不实现新讨论的模型兜底或 handover 产品。保留原提交，按问题补修，不 reset/clean。禁止 push、发布、部署、生产与全局配置修改持续有效。

先核查上述每项，给出接受/反证与回归场景，再在原范围内修复。原生身份能力若公开接口不足，报告 CAPABILITY_UNAVAILABLE/具体阻塞，不以假身份放行、不请求泛化安全例外。新增测试要证明失效前提和副作用计数，不能将缺失/跳过改写为通过；不再默认允许额外原生 Session，遇上限或未知创建即停并对账。

交付：每项修复映射、真实命令/退出码/数量及日志路径、未验证项、依赖/源码/锁的对应关系、当前 HEAD/工作区、SOP 真实检查结果。需求/设计若需实质改变先提出差异；普通修复不重复请求已给定的宪法批准。完成后停止，交回独立评审，仍不声称完整 B1 通过。

轴内结论：Standards 5 项，最严重为单实例锁空实现；Spec 7 项，最严重为原生归属校验与重启恢复不满足约定。两轴分开判断，不以测试通过抵消任一轴的问题。
