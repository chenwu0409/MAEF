# B1-S1-B 临时接管修复结果

日期：2026-11-16。接管基线 HEAD `6cd628b`；保留 OpenCode 已暂存的 16 个路径修改，在其基础上继续修复，没有回滚或重做。原外部评审对象为 `ce34a41`。

## 授权与结论

用户在本对话明确回复“允许临时接管现有修复”。该授权仅使本助手临时承担当前 B1-S1-B 修复与测试，不改变整体角色架构，也不授权 GUI/B2、模型派发、架构/安全例外、push、发布、部署或生产访问。

本地 Core/CLI 的关键修复及回归验证已完成；**整个 B1-S1 仍 blocked，不是 done/passed**。OpenCode 2.3.0 公开契约未提供本设计所需的可靠持久数据实例身份，Adapter 失败关闭，原生初始化/恢复未通过。本轮未调用模型、未访问共享 OpenCode 服务、未新增真实 Session、未读取或输出服务密码/运行令牌。

## 修复与评审对应

| 评审项 | 当前处理 | 证据位置 |
|---|---|---|
| S1 单实例 | 专用 SQLite 文件持有 EXCLUSIVE 事务，分别锁实际 store 和发现目录；竞争失败不删除原锁，异常退出由 OS 释放 | runtime.test.ts；cli-process.test.ts 同 store 不同 runDir 的子进程竞争 |
| S2 安全停止 | CLI 经认证 HTTP 核对 store/epoch；停止请求携带预期身份，响应 finish 后关闭并排空请求；不按发现 PID 杀进程 | cli-process.test.ts 旧 epoch 拒绝、正常停止；http.test.ts 错目标拒绝 |
| S3 安全门 | 依赖审计解析结构化报告，执行/解析失败为 unavailable；秘密检查不因 spread 或无关文案跳过整文件 | security-gate.test.ts；真实 security 门禁 |
| S4 Windows ACL | 对运行目录和文件设置并核对当前用户权限，失败关闭；使用 Windows PowerShell 的 .NET ACL API 避免继承的 PSModulePath 导致模块不兼容 | Windows 上实际合成 Core/CLI 测试 |
| S5 Origin | 未批准 Origin 精确拒绝，非浏览器 CLI 保持可用；监听强制 127.0.0.1 | http.test.ts 与 core-http.test.ts |
| R1 原生身份 | 删除地址、主机名和 PID 派生身份；有效 2.3.0 probe 仍返回身份能力不可确认，create/get 在写入前拒绝 | identity.test.ts；下节固定官方来源；native 路径保持阻塞 |
| R2 绑定 | 创建后核对角色/目录/顶层/身份/互异 ID，不符即 unknown 且不重发；查询/复用检查持久绑定一致性，对账串行化 | recovery.test.ts、core.test.ts |
| R3 项目作用域 | 查询/resume 校验项目与操作归属，错项目拒绝 | core-http.test.ts |
| R4 控制契约 | 根 control-api.schema.json 定义请求、版本和响应；HTTP 从同一来源执行请求校验与响应序列化；未知字段拒绝 | http.test.ts；准备包校验 8 Schema / 8 正例 / 42 反例 |
| R5 集成 | 新增真实 CLI 子进程经 HTTP/Core/SQLite 的测试；verify 与 SOP 都使用 test:integration，不再将缺测试当成功 | cli-process.test.ts + core-http.test.ts；共 4 项集成测试 |
| R6 查询入口 | 实现项目默认 status 路由，修正 Core start 返回 URL；CLI 请求核对发现身份及 API 版本 | cli-process.test.ts、http.test.ts |
| R7 恢复 | 初始槽位/intent 同事务；持久库重开将旧在途步骤保守置 unknown 并 fence 旧 epoch；明确失败可显式恢复；本地提交失败不重建；首次明确失败状态闭合 | recovery.test.ts、core.test.ts |

各测试位于 `packages/maef-core/tests/`、`packages/maef-adapter-opencode/tests/`、`tests/integration/`。跨进程测试只停止本次创建且持有 ChildProcess 句柄的合成子进程。

终态与当前验证的区别：已成功的初始化作为历史事实保留；后来绑定无法确认时，当前实例进入 reconciliation_required，查询/复用/恢复不再返回成功形状，要求显式对账。只有完整对账重新通过，才释放当前实例 hold；不重写历史初始化结论，不自动创建替代会话。

## 原生身份能力缺口的依据

固定官方 OpenCode tag v2.3.0 对应 `a6b15d33daf6ab7d35569f6d711fdb630b9f04e7`。已检查公开 ServerInfo、Session、Project 契约及相关实现：

- [ServerInfo](https://github.com/anomalyco/opencode/blob/a6b15d33daf6ab7d35569f6d711fdb630b9f04e7/packages/protocol/src/groups/server.ts#L5)：版本、PID、hostname、URLs、临时目录和能力标志，没有可证明持久存储身份的字段。
- [服务实现](https://github.com/anomalyco/opencode/blob/a6b15d33daf6ab7d35569f6d711fdb630b9f04e7/packages/server/src/handlers/server.ts#L22)：这些是进程/连接观测，不能作为持久数据域证明。
- [Project 实现](https://github.com/anomalyco/opencode/blob/a6b15d33daf6ab7d35569f6d711fdb630b9f04e7/packages/core/src/project.ts#L156)：clone 可共享 project ID，也可能源自 remote/根提交/目录 hash；不是数据库 ID。

本轮准确结论是“已核验的公开接口不提供此证明”，不是断言所有内部表都不存在身份。不能通过人为 metadata UUID、配置字符串或临时路径把未知伪装成已验证。需负责人后续评审可信桥接/受控数据域等具体设计；当前没有批准例外。

## 实际验证与限制

- 类型构建与 lint（包含 packages 和 tests）通过。
- 全量现有及新增测试 **60 项通过**，其中 4 项集成测试也由独立集成入口复跑。
- 真实依赖审计达到既有 high/critical 阻断策略；本地明显秘密模式扫描通过。不是全量渗透或安全认证，未新增风险接受审批。
- `validate-kit.py`：8 Schema、8 正例、42 反例拒绝、8 任务卡、17 required AC、无环依赖；不代表产品 AC 全通过。
- 失败过程：原锁“竞争失败后删除所有者锁”的回归先失败后修复；新 resume 校验揭示旧测试更换了外部运行时，改为保留同一 fake runtime 后验证；Windows ACL 最初因 PowerShell 模块路径兼容失败，已改用标准 ACL API 并实跑；正式验证发现 `vitest --dir tests/integration` 无测试，修为有效筛选，未将空测试算成功。
- 正式 SOP verify 原始日志及本轮来源清单保存于 `.sop/evidence/`；当前匹配的命令结果以 `.sop/evidence/latest.json` 为准。门禁通过仅证明当前所执行的本地检查，不消除原生身份、GUI 与整故事验收阻塞。
- 两个独立审查调用分别复核规范/安全与契约，发现的对账并发、旧绑定返回和空摘要等边界已修复并补测。这些调用共享父模型和工作区，不算独立产品 Guardian 验收。
- 没有真实 OpenCode 创建、服务重启/换库故障注入、GUI 演示、模型质量评估、生产或发布验证。原先摘要中的 native 成功不升级为当前身份校验通过。

## 接续入口与尚需决定

项目仍为 `F:/projects/MAEF`。OpenCode 可恢复时，在原普通 Build 会话先读取本报告、原评审与交接说明，重新核对最新 HEAD、工作区及真实证据；不得从接管前“16 个暂存路径”快照直接提交旧版本。

当前任务账本已通过固定 SOP 的 task block 记录原生身份能力缺口，保留当前 release 及历史任务，不假 done。下一次产品推进前，先评审原生身份策略；GUI/B2 不自动开始。模型兜底及自动 handover 仍是另外的未来议题，不夹入本次修复。

本助手临时接管到本段修复交付为止；后续 Coding 分工与具体实施继续按用户指令。现有禁止 push/发布/部署/生产规则持续有效。
