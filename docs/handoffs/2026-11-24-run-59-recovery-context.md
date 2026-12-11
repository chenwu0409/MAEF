# run-59恢复接收：复用已有能力，限定核查缺口

2026-11-24约16:23北京时间只读快照。本文件是接收指引，不是运行/扩权批准。现有执行者应先读此页，只在状态变化或关键证据缺失时展开所指源码；不重新研究整套恢复架构。

## 当前事实与已处理事项

业务项目F:/projects/meetusmvp/meet-us；框架F:/projects/MAEF；run_id=run_76a9ff3f1bd54901917a8e12a5205d54。现账本active，预算20/consumed3/reserved1，deadline=2026-11-24T10:09:31.577Z（本地18:09）。不是上午paused/预算14的旧快照。

seq1/2均rejected，seq3 Morgan completed；上午seq2占用已被处理，不重做。当前未结的是seq4 Leo sent，message_key=msg_ed125fd11b6c44af9b1e6383cf354cad，session=ses_maef_cbc1212979cab8b7d1185316；正式report0。Leo最后可见记录15:42:40是write streaming，尚未见原生完成证据。16:16系统只读监听表没有本轮57931/57991；不能把账本active当作进程正在执行，也不能把streaming直接判成功或失败。

## 已有恢复能力和入口

- orchestrator/src/service.ts的WorkLoopService.reconcile(runId)：按已有消息键对账；resume/grantBudget处理明确暂停及追加，已有本地测试。先判断派发状态和副作用，不重发旧键，不用新会话逃避不确定结果。
- CLI已有work-loop resume-run --config <原配置> --run-id <原run> --budget-grant <实际批准grant> --note <实际负责人意见>。这是较底层入口，不等同重新派工，也不代替标准运行器的资源/批准/材料核验。
- 正常入口仍是work-loop resume --spec <冻结spec> --approval <原有效批准> --note <实际意见>，实现resumeRound→executeRound。当前runner/src/run.ts默认readRunOf仍是async()=>null，标准入口读取依赖未真正接通；这是具体缺口，不是没有恢复设计。本轮此前宿主已用resume-run-59.mjs注入该读取依赖，读其现成实现即可，不另写harness。
- 对active+sent且无完成证据，不应直接调用只接受paused的resume。先用既有Adapter及reconcile语义确认原消息是否结束；缺哪一个必要事实就只读查询那一个。若不存在可安全处理此状态的已实现路径，列出最小缺口及失败证据，不能自行结算未知派发、删锁/改库或新建会话。

## 不要重新发现的事实

实际seq1 role_profile.project_rule_views已经包含四个合法事实id及_maef_knowledge_catalogue。不是完全没提供资料。字段填错应按已批准的有界补正路线处理，不能重建一套引用规则。当前service源码已出现knowledge_reference_invalid→requestRepair，是否修好需相应用例，不依据上午旧报告重复改。

已验证层级和限制以docs/reviews/2026-11-24-priority-batch-result.md为准：同run追加与继续的本地/合成测试通过，不是原生中断全链路验收；入口依赖和active未完成输出是两处真实需要核实的边界。不能把“有resume”当万能恢复，也不能因此从头探测所有OpenCode API。

## 下一步只有一个判定

用原session/message核定seq4属于“已完成可接收”“仍在执行”“中断且结果未知”哪一种。复用已有read/reconcile/标准恢复路径；准确指出不能覆盖的那一小段。对OpenCode运行时如必须读API，只写明所缺字段、查询目的及查到后的决定，不扩大成API探索项目。禁止用实际prompt试探、重放旧键或用interrupt替代未知结果核对。

Build负责执行入口、状态和批准检查，不把底层恢复路线设计再交Morgan。Morgan继续负责原业务任务编排，接收说明应很短：这是同一业务任务的接续，已完成工作先核对再复用，待Leo交出同版成果后交Claire复核；不重做框架恢复研究、不重开已完成工作。此句仅为下一次合法派发的业务接收要点，本文件不自行发送或新增模型调用。

详细核查证据：docs/reviews/2026-11-24-run-59-time-audit.md；既有标准入口：docs/reviews/2026-11-23-managed-startup-handoff.md。旧暂停交接只作历史。只读接收本文件不要求重跑整库测试、重新扫描全部源码或额外自制轮末核算脚本。
