# PF修复包独立复核：PF-02关闭，PF-01事实来源残留

2026-11-18，F:/projects/MAEF，b1-dev，HEAD6358b93加工作区。核对当前修复全部影响路径、固定2.3.0类型与实现，并独立跑合成验证。

结论：PF-02关闭；PF-01端点形状、location查询及夹具修复有效，但事实来源关联/配置指令覆盖仍不完整，暂不批准run-02。以下是本轮完整问题清单，统一沿用PF-01，不再拆新编号。

## PF-01残留（一次修完）

1. **多个配置目录只检查任意匹配的一项。** instruction-sources.ts约403行用configDirs.some与调用方声明目录匹配，随后只查声明目录的AGENTS.md。ConfigEntry目录不带“唯一全局目录”标记，任意成员不能证明涵盖所有实际来源。内存反例：返回safe和global两个配置目录，声明safe，global/AGENTS.md存在且不在会话祖先链，结果ok=true，global候选从未检查。检查所有相关实际配置目录的候选，或用已核实事实证明唯一来源；歧义拒绝。不得读取未批准正文。
2. **遗漏配置自带的角色系统提示。** team-gateway.ts configOf仅提取document.info.instructions；固定SDK types.d.ts约3335行还有info.agents[*].system。合法配置agents.build.system='SYNTHETIC_EXTRA_RULE'被解析为空指令集合，随后ok=true。自定义系统指令不能因不在instructions字段而放行。按固定类型覆盖这一载体与不可解析负例，防止模型提示正文进入输出或错误日志；记录来源标识即可。该载体上一轮复核遗漏，明确由复核方承担漏检，不称新增需求。
3. **已读回的会话目录与目录表查询未关联。** checkInstructionSourcesOfRun读取session.directory，但插件/命令/技能/config统一查询scope.directory，不拒绝已观察到的差异。应将每个回读目录与批准目录核对；不同立即拒绝，不能拿一个目录的清单为另一目录的会话证明干净。这不是要求消除发送前后所有TOCTOU，而是不能忽略已经读到的不一致。

前两项主审使用当前编译产物、纯内存fetch/读盘替身复现，输出accepted=true；无真实网络、文件内容或模型。第三项为两轴源码核对确认的具体调用关联缺口。

## 已确认通过

逐端点config数组、instruction key、PluginSource.type及location读取已修；命令/技能无来源字段默认额外是既定保守策略，不算本包缺陷。PF-02的present/absent/undetermined区分、非确定缺失时拒绝、CLI零prompt/零run保护已落实，不再重复修复。

独立build退出0、validate-kit退出0（13/13/108、17任务、17AC）；全量Vitest退出0（43文件、700通过、1跳过，共701）。没有重新联网审计，也没有把旧verify当当前全绿。残余实际接口未观测、指令快照只能事后、进程无OS隔离仍按原边界保留。

## 有限后续执行范围

负责人转交本报告授权OpenCode在F:/projects/MAEF、b1-dev现有普通Build会话修复以上PF-01三条及对应测试，范围限原7文件、适配器针对性测试与必要事实报告。PF-02及旧CTB/NWL不重做，只做影响回归。完整修复后一次交付docs/reviews/MAEF-run-02-preflight-gate-fix-2-result.md。

先以固定契约忠实反例验证，再修改；多个配置目录、配置agents.system、会话目录不一致都须在CLI层证明零prompt/零run/零派发，保留已建会话与库文件的真实副作用说明。用合成资料不接触真实用户指令。禁止通过移除检查、默许额外来源、猜字段或扩批准范围换绿。

不得新增依赖、改底座/schema/Core/Orchestrator业务或安全门禁；不启动实例/Session/模型、不读凭据或用户会话、不改全局配置/Desktop/旧账本、不做Git写入/提交/push/stash/restore/reset/clean、发布/部署/生产。完成后独立复核，不自行run-02或签风险例外。

## 关于下一次真实运行

命令/技能目录非空未获批准就拒绝，这是当前策略；真实是否非空仍以实际证据为准，不能只据静态类型说必然发生。不得为了躲开拒绝自动将所有条目放行。修复通过后，需将这一可能阻塞与允许例外（若确有必要）一次纳入具体运行决定，不再混入代码缺陷清单。
