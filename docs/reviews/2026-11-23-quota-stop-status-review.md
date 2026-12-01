# 额度暂停时的项目现状核对

核对日期：2026-11-23，现场进程读数约北京时间 13:37。执行者：Codex，需求／证据协作者。此次只读扫描并更新需求文档，不接管实现、不启动服务或模型、不修改任务账本、不做 Git 写入。以下为当前状态盘点，不是整库代码质量审计或人工验收。

## 负责人先看

MAEF 已经能真实协作、修改自身并在一轮内返工；最新可确认运行仍是 run-57。现在尚未由 MAEF 在 MeetUs 上完成实际业务任务。额度耗尽前，普通 Build 最近在准备数据库；不能把这部分环境排查当成团队完成业务开发。

框架目录与业务目录分离的改造已有实现，Build 报告包内回归通过，但外部业务实跑尚未验证。下一步是确认专用测试环境，随后让团队执行最小业务任务，而不是再证明三角色能不能互相说话。

## 各层证据

| 核对对象 | 可确认情况 | 限制 |
|---|---|---|
| MAEF 工作区 | HEAD `6358b93`，只读 Git 状态返回 351 条记录 | 大量历史未提交内容，不是本次新增 351 文件；不能用 HEAD 单独代表已运行版本 |
| 最近团队运行 | run-57 数据库只读查询为 completed，预算 18 消耗 11；Builder delivered → Guardian defect_found → Builder delivered → Guardian approved | 不代表整框架验收或 MeetUs 已完成 |
| 目录适配 | 已有 framework_root／project_dir 分离及 state_dir 实现，任务 AO partial | Build 报告包内 888 通过／1 跳过、18 项集成失败；本次未独立重跑，不宣称全绿 |
| MeetUs 业务仓库 | `git --no-optional-locks` 只读核对：HEAD `ca872d4`，status 无输出 | 只证明当前无未提交改动，不证明数据库或环境无副作用 |
| 业务试跑 | AN planned/pending，尚无新的业务团队运行证据 | 数据库、业务启动、登录联调、客户端端到端未完成 |
| MiniMax 额度 | 负责人报告额度耗尽 | 未读凭据、未查账户；不知道确切余额、恢复时间及执行者是否仍在等待 |

## 数据库现场与最后记录不一致

Build 最新记录说诊断实例已停止。但现场只读进程／监听检查发现：mysqld PID 27124、34328，约 13:13 启动；34328 在 `::` 的 3306、33060 监听。不能确认它们使用哪个数据目录、由谁启动；没有停止或连接数据库，也没有读取进程命令行或凭据。`::` 不是仅回环绑定的证据；外部实际可达性和防火墙状态未测。

OpenCode 后台 PID 26692 在 `0.0.0.0:4096` 监听，与旧记录 28894 不同。此处只记现场，不推断更换原因或是否可被外部访问。另有 Node 进程监听回环 52700，仅凭元数据不能认定它就是 MAEF Core。

Build 披露过一次原有 MySQL 数据目录启动副作用：新增 binlog 000013～000018 并追加索引。这是已有报告中的事实，本次没有独立核对业务表、没有删日志，也不认定“没有业务数据变动”。报告又记录了独立 trial-db 的 TCP 可用性，但无业务 DDL、账号、导入、Java 启动和登录验证。正式业务试验应使用已确认的独立空测试库及授权身份；不能把 root 空口令诊断当成正式方案。

## 需求池更新

`docs/requirements/MAEF-followup-backlog.md` 新增当前进展视图，逐组覆盖 F-01～F-36，修正 F-30／F-36 总览，旧排序明确标为历史，保留既有批准与结论。F-35 现行决定不再要求每份计划事前人工批准，旧流程文字已同步；新范围或安全例外仍需负责人决定。

已验收范围：F-01、02、06、21、27；F-18、20 仅职责／复核口径层。F-30 对比工作已收束，负责人选择 Morgan 主导，但样本不足、无省 token 结论，不再补样本。F-36 是当前主线，尚未业务试跑。打包、GitHub 提交边界及多角色扩容等没有因此完成。

任务账本 46 卡，状态为 done 13／in_progress 18／blocked 10／planned 5；verification 为 passed 16／partial 13／blocked 8／pending 9。这是历史工程记录，不是产品完成百分比。本次不改状态、不补签验收。

## 下一步建议

1. 先核实现场 MySQL 的所属目录、启动者和测试用途。确认专用测试库及业务操作范围，保留历史副作用记录；未经授权不做 DDL、清理或停服务。
2. 恢复执行时，把“环境已准备”与“MAEF 团队真实执行”分开：Build 准备入口，由 Morgan 组织、Builder 执行、Guardian 验证最小 MeetUs 任务。
3. 根据这轮结果处理阻塞；不要把面板、发布包和整套需求池同时塞入试跑。接口／数据库联调与真实小程序或 Flutter UI 测试分别报告。

## 来源索引

- `docs/PROJECT_STATUS.md` 最新数据库诊断段。
- `.sop/tasks.json`：B1-S1-AJ、AK、AL、AM、AN、AO 及已有任务状态。
- `docs/plans/2026-11-23-external-business-code-path-a.md` §7.1。
- `docs/plans/morgan-plan-index.md`；`build/three-role-live/run-57/run/work-loop.db`（只读）。
- `build/three-role-live/run-57/evidence/run-57-execution-2026-11-23T01-44-50-821Z.json`。
- `docs/reviews/2026-11-22-F-30-run-53-and-comparison.md`。
- `docs/approvals/2026-11-22-F-30-owner-decision.json` 与既有逐项验收记录。

本次校验：`python scripts/validate-kit.py` 退出码 0：14 schema、14 正例、125 反例拒绝、46 任务卡、17 必需 AC、依赖无环；runtime_tests／sop_L4 仍 NOT_RUN，human_approvals 仍 PENDING。它只校验材料结构，不能替代业务运行、全套测试或 SOP 验收。
