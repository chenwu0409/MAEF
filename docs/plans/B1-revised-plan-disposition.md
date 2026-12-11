# B1 修订版计划处理结论与 B1-00 范围澄清

日期：2026-11-16。评审结论：主要意见已吸收，可进入限定的契约/任务说明准备；不再退回整份重写。尚不表示批准 B1 应用实施、本地 Git 写入、安装依赖或全局配置变更。

修订版已归档 docs/plans/B1-team-initialization-revised.md，用户 Plan 原件保留。本助手只做文档归档与评估，不编写代码或修改 Schema。

## 1. B1-00 内一并澄清，不再增加规划轮次
1. **未知创建结果**：原计划 R5 的“intent 存在但无 Session→可安全重试”并不总成立。崩溃后若不能证明请求未发出，就无法区分未调用与已调用未落盘；保守进入 reconciliation_required，不自动重发。“不存在 ID 的 GET 失败”只验证查询错误，不能验证创建成功但响应丢失。B1-S1 必须覆盖后者及本地绑定提交失败，明确模拟位置/副作用计数/对账证据。
2. **状态与幂等**：只要存在 unknown，操作状态优先为 reconciliation_required，不能同时按 partial 自动续跑；步骤至少区分未开始、执行中、完成、明确失败和结果未知。simple 使用 ordinary_agent 步骤，不使用 orchestrator 名称。请求 key 的作用域与模式冲突规则必须一致；项目级活动实例唯一约束需覆盖模式，不能只在各 (project,mode) 内唯一。未知/partial 实例占有活动名额，不能新 key 再建。
3. **运行时身份分开**：MAEF 核心/存储的稳定身份与 OpenCode Session 所属数据实例不是同一种身份。不能用新生成的 Core ID 代替对 OpenCode 数据归属的确认；不能唯一核实时阻塞，不猜测。
4. **收窄 B1-00 输出范围**：原允许清单没有 Task Contract 落盘位置，且 opencode.json 是严格 JSON，不能向其随意加“状态/注释”字段。增加 docs/tasks/B1-S1.md 作为待执行故事说明，使用 opencode/team-bootstrap/README.md 标记历史候选，原 JSON 保持未激活且不改。正式 SOP 登记后才生成可派发机器合同，不把这个准备文档称为已签发运行合同。不得复制任务完成状态到新文档。

## 2. 本轮技术取舍建议
供用户转交任务时采用的准备基线：模式 simple/team；正式项目优先沿用已观测 Node/TypeScript/pnpm 环境，具体依赖在安装验证后固定；独立本地 Core 在 Desktop 关闭后继续运行，由 GUI/CLI 共用，明确显式退出方法。上述建议不需要本轮安装或启动服务，也不为后续架构/安全例外代签。

SQLite/回环入口框架等仍应在正式实施任务中以具体依赖和恢复证据验证。新建 B1 合成目标与 GUI 正式注册变更也不在 B1-00 自动执行范围。

## 3. B1-00 精确允许文件
- schemas/project-manifest.schema.json：仅 current_mode 从旧 const 改为 simple/team 枚举，保持其余约束；记录这是未发布草案修订，不假装已迁移部署实例。
- examples/project-manifest.json：同步为合法示例；为现有校验入口验证两模式与非法旧模式时可临时变更该夹具，结束恢复声明的最终示例，保留脱敏结果。
- opencode/team-bootstrap/README.md：显著标记旧 subagent 候选退出主线、不激活，不改配置 JSON。
- docs/tasks/B1-S1.md：待实施故事、正常/失败 AC、数据/状态/去重、文件范围、验证/证据/停止要求和前置依赖，不伪造 runtime 合同或已完成状态。
- docs/plans/B1-team-initialization-revised.md：仅同步本结论所列澄清，不重写已确认方向。
- .maef/evidence/b1-prep-*.json：新增准备证据，不覆盖已有。

禁止本轮修改脚本、应用/测试代码、`.sop/tasks.json`、运行时 Manifest 或根启动配置；不执行模型调用、服务启动、Git 写入、依赖安装或全局配置变更。现有 scripts/validate-kit.py 可在已具备依赖下运行；缺依赖报告阻塞，不擅自安装或改测试来通过。

## 4. 准备验收与后续入口
Schema 元验证与现有契约回归保持通过；simple/team 合法、single_agent/未知模式拒绝的实际结果可追溯；故事明确 simple 恰好一个普通 Agent、team 恰好三个独立 Session；没有应用代码、运行实例或假审批产生。当前无 .git，使用允许文件清单与前后摘要说明修改，不能伪造 git diff。

B1-00 完成后不再新增准备故事。下一次评审直接形成 B1-S1 首段实施授权：本地 Git/固定 SOP 接入、真实门禁/任务登记、依赖固定与干净安装，然后最小 Core/Adapter/GUI/CLI 实现。按实际范围批准，不一口气授权整个 MAEF，也不再无边界扩展探针。
