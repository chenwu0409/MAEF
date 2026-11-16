# 数据与迁移

> 用法：有数据库的项目必填。DDL 以迁移文件为唯一来源；本文记录理由、顺序、验证和恢复边界。

## 数据模型与约束

设计提案，不是已存在 DDL。持久事实包括 store_id、project 的 canonical root、request key/有效请求摘要、operation 状态/执行代次、步骤 intent/原生 Session ID/归属核验、实例 mode 与角色绑定、追加审计。摘要/显示状态为可重新计算的派生结果。

已实施（`packages/maef-core/src/migrations.ts`）：v1 `initial-store` 建 store_identity/projects/requests/operations/steps/role_bindings/instances/audit/core_epochs；v2 `session-binding-evidence` 为 steps 增加 `native_session_id`，重建 role_bindings（去掉 `data_instance_id`，改为 `native_project_id`/`native_created_at`/`binding_status`），旧行迁移为 `unverified`。v1 遗留绑定没有回读证据，不得被静默信任，按待对账处理。当前 schema 版本 2。

项目规范根唯一，请求 (project_id,client_request_id) 唯一，项目最多一个活动/成功/partial/unknown 初始化实例。角色绑定在实例内唯一，team 的三个 Session 必须互异且无父会话；simple 只有 ordinary_agent。Core DB 不保存 SOP task status、模型正文、API Key/token/服务密码。默认不自动删除会话、运行历史或 DB。

## 迁移与初始化

迁移唯一 DDL 来源放 packages/maef-core 的 migrations，实施时新增实际文件；元数据记录版本/已应用迁移，空库初始化和重复启动受测。首段仅允许新的合成目标，无真实业务迁移，种子只用合成输入；未知/不支持 DB 版本拒绝写入。命令由实现者在真实源码后建立，不用手工改表或假脚本代替。

## 事务与并发

单 Core 进程写库，DB 唯一约束兜底；记录请求/抢占项目名额为短事务；记录 intent（含每角色唯一原生会话 ID）为短事务；外部创建在事务外；绑定/步骤完成原子提交。并发冲突返回原操作或明确冲突，不容许两入口各建实例。Core 单实例锁/执行代次防止两个写入者；SQLite 不假定支持行锁。晚到响应与恢复写入要校验代次。租约过期不证明 native 调用未发生，未知仍阻塞。

重复 ID 创建在固定 2.3.0 下返回既有记录且不保证采用新参数，因此创建返回必须与 intent 比对、再做精确回读后才提交绑定。回读只在“存在且角色/目录/顶层关系一致”时把步骤标记为已确认；一次 404 只说明当前可见数据域没有该记录，不证明原创建未执行，也不证明不会晚到创建，未知步骤保持阻塞且不自动重发。

集成测试必须测 create 成功但返回丢失、本地提交失败、重启以及跨进程并发；不能用一个不存在 Session ID 的查询失败替代创建窗口测试。WAL 只允许本机存储，驱动及嵌入 SQLite 版本需核验维护/修复状态与恢复行为，不在网络文件系统使用。

## 备份恢复与回退

实验前保存可恢复源码/清单与 DB 备份，使用 SQLite 支持的一致备份或停止本 Core 后完整备份，不能运行时只复制主 DB 忽略 WAL。备份后在新合成位置验证恢复。迁移失败保留旧库和现场，不删库求通过；未知 native 结果先对账。首版不做破坏性/不可逆迁移；若后续需要，另交具体前向/回退方案与人类决定。不得回退用户 OpenCode 数据库或使用 reset/clean 清除证据。
