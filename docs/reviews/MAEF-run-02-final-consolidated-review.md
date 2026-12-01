# 最终合并包独立复核

2026-11-18，F:/projects/MAEF，b1-dev，HEAD6358b93加工作区。对照final-consolidated-package完整审查代码、测试及运行包，不增加未来功能要求。

结论：大部分原缺口已修，但本包仍未通过，不能按现有准备件启动run-02。统一沿PF-01及同包运行就绪要求列全以下确定问题。PF-02及历史关闭项不重开。

## 一次列全的确定残留

1. **实际provider没有绑定到已批准GO路线。** providersOf只保留ID及计数，丢弃canonical/package/env/具体凭据变量、模型modelID/package等身份。judgeCarriers只比批准ID。主审用当前编译产物、纯内存fetch及文件系统替身复现：标准GO文档通过；同ID改env/apiKey为STARTER仍通过；加入未批准provider.package也通过。调用方本地文件检查通过不能替代实际ConfigEntry的一致性。复用现有已核实路线约束，严格核对实际最小GO/provider/model/凭据来源及禁止覆盖，不新建通用策略引擎。保留安全投影，不能输出凭据。
2. **预热对象被当成关闭。** warming:{}经carrierOf变shape=empty，warming_off只拒绝true/list/map/scalar，于是通过。空对象是固定类型允许的对象形式，不能证明关闭。主审复现accepted=true。每份文档只允许缺省或严格false；null、空字符串、空对象、数组、true等都不应借“空”绕过。不要仅依靠聚合后的shape推断每份原值。
3. **未知配置键仍可带秘密进入日志。** judgeCarriers未知字段分支直接拼carrier=name；CLI的instructionSourcesOf对未知例外字段名也原样回显。未知键必须用safeId/固定问题码，不能回显任意字符串；其它固定载体名可保留。补全问题/证据/CLI出口的虚构秘密断言。另按当前run-02空外部集合要求，在执行入口拒绝所有非空额外file集合；当前CLI虽禁止AGENTS与非file，仍会接受普通file+hash，不得将它当本次已批准来源。无需删除其它未来用途的函数，但本次profile不可旁路。
4. **运行配置写入了虚构Core身份。** build/three-role-live/run-02/config/work-loop.config.json有core_store_id=store-three-role-live-02、core_epoch=epoch-three-role-live-02；coreIdentity优先这两个值，跳过实际discovery，故不是“由真实Core提供身份”。删除这两个占位，让同run_dir走现有发现记录；也可在获批运行时回读真实值，但不得编造。无需改Core或开新身份系统。
5. **执行计划还不是可直接运行的命令链。** plan/run-02-execution-plan.md：设置了实例口令，却调用/api/model不带Basic认证；轮询结束没有实际失败抛错，只有注释；只判200不核对目标模型；实例Start-Process无明确cwd/PassThru捕获，Core是前台长驻却后面继续同终端命令。须一次补成真实可执行的流程：同进程环境中明确注入批准GO变量并排除其它通路；本次随机口令仅内存；有认证、正确URI编码、目标模型确认与硬截止的就绪检查；隐藏后台进程并保留身份；Core发现记录读回；finally分别停自建Core与原生实例、核对双端口释放。不要递归清理未知旧目录，存在旧run-02或链接/目标不符则停止；任何删除都先验证绝对目标处于授权临时根，不覆盖旧证据。可在文档中给完整可执行块，或准备任务专用小执行器，不能交带占位口令/伪身份/只注释不执行的“完成命令”。新执行器仅本地语法/替身验证，不实际启动。

实际ConfigEntry目录的绝对路径和别名规则也需在同包落实：当前judgeDirectory只看状态，未沿用会话的真实路径判断。拒绝相对、不可核验及策略不允许的别名，不让其被解析成另一目录后写“检查通过”。确定不存在的额外搜索目录能否正常忽略须按固定原生契约区分，并给依据；不要把真实缺失与不可判定混同，也不要声称未实际查询的来源已核对。

以上均为本包既定“最小GO实际来源、warming关闭、空外部集合、路径策略、诊断安全、真实可执行就绪包”的未完成部分，不是增加新的研发目标。之前要求检查清楚并不免除指出本次新实现的确定缺陷；本轮不以“最后一包”的称呼把这些问题当PASS。

## 已独立验证的进展

build退出0；validate-kit退出0（13/13/108、17任务/17AC）；全量Vitest退出0（44文件、747通过、1跳过）。全来源目录、会话目录关联、配置agents/commands/skills/MCP等载体、三态读取、拒绝额外来源、固定命令候选及大部分脱敏已落实。goal候选被显式提出且不授权执行，可列入最终运行人类决定，不要求再写一包计划。

真实实例、Session、模型、凭据读取均0；本轮只读SQLite以外无数据库访问，不做Git变更。原依赖审计红保留，未重复审计或宣称安全门禁全绿。两轴源码复核与主审合成反例一致。

## 同一个修复包的交付要求

负责人转交本报告，OpenCode继续F:/projects/MAEF、b1-dev现有普通Build。直接修上述五项，不再交计划等批准。范围为当前instruction-sources/gateway/CLI和相应测试、run-02配置/计划，以及必要任务专用执行准备脚本（若采用，放scripts/three-role-run-02/便于审查，不再依赖仓库外临时辅助脚本）；不新增依赖，不改底座/schema/Core/Orchestrator业务或门禁。

先复现实际GO换STARTER、package/model覆盖、warming各形态、未知配置键泄漏；再修并以CLI计数证明失败零prompt/零run/零派发。保持全部原来正确路径和副作用说明。运行准备新增离线验证：无占位身份；配置能经真实readWorkLoopConfig读取；目标模型/认证/超时失败硬停；进程管理顺序和只停自建；既有证据不覆盖。脚本测试用替身，不调用真实凭据或进程。

最后只交一份docs/reviews/MAEF-run-02-final-consolidated-fix-result.md与可执行运行包，不再一轮规划。全量测试和必要检查只在代码定稿后运行；保留security真实失败。未知动态结果仍归真实模拟，不凭样例写成功。

最终合并批准请求须明确包含“本次无工具演练的限定依赖风险例外和非OS隔离残余接受”；不能一面写“不含安全例外”，一面请求接受security失败。人类批准未取得前保持pending，不自签、不绕门禁。

禁止真实原生实例/Session/模型/凭据/用户会话、全局配置/Desktop、旧预算账本或DB手改、Git暂存/提交/push/stash/restore/reset/clean、发布/部署/生产。修复后独立复核，满足本合同即转真实运行批准，不以未来功能继续扩前置。
