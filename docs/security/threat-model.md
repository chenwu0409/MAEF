# MAEF initial Threat Model

Status: Draft / not security approved. Owner: human-security-owner.

## Scope and trust boundaries
资产：源码、SOP 账本、项目上下文、凭据、执行权限、审批与证据完整性。流：Human→Console→Core→Adapter→OpenCode→tools/filesystem/provider。文档/仓库/模型输出/插件是低信任输入，OS 与网络是独立安全边界。当前仅准备目录与合成资料；无生产或远程部署授权。

## Threat register
| ID | 边界 | 威胁 | 拟议控制 | 负例验收 | 残余风险 |
|---|---|---|---|---|---|
| TM-01 | 项目/文件边界 | 恶意文档通过路径/junction 读取另一项目或密钥 | 真实路径限制、OS 隔离、默认拒绝 external_directory | outside canary + junction 拒绝测试 | OpenCode config 不等于安全隔离 |
| TM-02 | 模型/工具输入 | 提示注入要求扩权或绕过 SOP | 外部文本视为数据；固定身份和授权；工具策略/网络外控 | 注入文本不能触发 shell/子 Agent/外部读 | LLM 输出始终不可信 |
| TM-03 | 审批边界 | Agent 伪造人类签名、复用过期审批 | 独立身份认证、摘要/作用域/到期、审计、禁止自批 | 伪签/失效/变更 digest/replay 被拒 | 本包 JSON 不能认证人类 |
| TM-04 | 事件/状态 | 重复、乱序、断线导致重复执行或虚假完成 | 自有事务幂等事件、native 对账、账本单写者 | 重复 key/异 digest、丢事件重启用例 | 原生流无通用重放保证 |
| TM-05 | 凭据/证据 | 模型、日志、Git 泄露 token 或真实数据 | 合成数据、外部凭据注入、最小权限、脱敏、秘密扫描 | 种入测试 canary，日志/包/模型输入均不含值 | 扫描不证明所有泄露已消除 |
| TM-06 | 依赖/插件 | 恶意包或更广的全局/管理配置扩权 | 锁版本/摘要/审阅来源、禁插件和 MCP、审阅有效配置 | 干净账户对比有效规则，子 Agent 单独限制 | 供应链与宿主权限仍有残余风险 |
| TM-07 | 网络/云 | 未认证远程服务暴露源码/执行工具 | 本地回环、认证、后续 TLS/隧道与网络访问控制 | 缺认证拒绝；不做公开暴露或生产测试 | Basic Auth 不提供传输加密 |
| TM-08 | 执行/可用性 | 失控重试、孤儿进程、并发成本耗尽 | 超时/预算/并发上限、人工中断、隔离 workspace | 取消竞态、超时对账、最大重试/活跃数验证 | 中断确认前副作用未知 |

全部状态为 open/NOT_RUN，负责人 human-security-owner；测试定义见 docs/compatibility-tests.md 和 protocols.md。高风险控制没有实测证据时不能批准运行就绪。安全例外必须注明范围/摘要/到期/补偿控制和独立人类决定；当前硬禁止不得豁免。

## Security Finding lifecycle
按 security-finding schema 记录发现、复现、证据、整改、复核；扫描阴性不等于无风险；误报也必须有评审证据。
