# run-02最终修复包：宿主通过部分与执行器阻塞

2026-11-18，F:/projects/MAEF，b1-dev，HEAD6358b93加工作区。对照原最终合同及统一模型增补，完整核对当前实现与新增执行器。没有启动原生实例、访问凭据或调用模型。

结论：原PF-01指定的实际路线、warming严格false、未知字段脱敏、空外部集合、配置目录、虚构Core身份，以及统一模型参数/三角色核对主体已落实，可结束这些旧修复。新增任务执行器尚不能安全运行。以下一次列全，要求在同一局部修复内完成，不再加架构/规划阶段。

## 执行器阻塞清单

### E1 批准、范围和单次使用未真正约束

readApproval仅检查scope、approved_by和未来expires_at；明确status=denied仍接受。validatePackage没有固定9次/900000ms/60000ms/deny_all等硬边界。主审临时JSON反例：budget=99且deny_all=false，包检查仍ok=true。

批准也未绑定当前配置/任务/来源包摘要、实际批准时间或限定风险接受；没有持久化单次尝试预留。相同批准可再执行，prepareWorkspace重新删原生库后重启并生成新9次运行，违反一次实例/不重跑。

只需任务专用、最小实现：核对批准为approved、实际人类答复来源、完整固定范围、批准/过期时间和本次材料摘要；拒绝denied/pending/不完整/错包。固定执行次数/时间/deny-all/目标模型/端口/路径与运行包一致。启动前原子预留一次尝试并保存，不因错误或重启自动重置；已有记录拒绝，变更材料后旧批准不通用。不得造通用审批平台或自签批准。

### E2 就绪读取没有硬截止；禁用模型可误认为可用

readiness.mjs await fetch没有AbortSignal或整体超时约束，正文json也无限等；默认跟随重定向。迟到200在返回前不再检查截止。主审内存反例将json返回时钟推进到截止之后，仍ok=true。需覆盖响应头/正文的绝对deadline、拒绝redirect、迟到即失败、终止挂起并进入finally；不能只在循环末尾查时间。

固定ModelInfo还有enabled:boolean。当前就绪与gateway.models均丢弃enabled，active+enabled=false仍可通过。补启用状态正负例；缺字段不可假定启用。这是此前模型目录审查漏检，不是新需求。真实语义以固定类型和已有处理器为准。

### E3 子进程退出控制不符合“只停自己”

runChildToCompletion在成功exit/error时没有清除定时器，后续超时仍kill旧PID。主审内存EventEmitter与假计时器反例：成功exit后推进时钟，仍调用killImpl(旧PID)。stopChild仅process.kill(pid,0)后kill(pid)，没有比较startedAt/入口，报告中“PID+启动时间核实”不成立。

所有结算路径清计时器/监听器，一次结算；已退出子进程不再按PID操作。活进程使用可核对的自建子进程身份，无法确认拒绝终止并报告清理失败；不能用当前时钟冒充OS出生时间。超时后等待真正退出；work-loop子进程也应由finally托管，不能只管理Core/原生实例。启动失败、异步spawn error及失败清理要有接收者，单次清理失败不能跳过其它自建进程或证据保存。

### E4 文件准备会破坏运行与证据，删除根检查不全

prepareWorkspace在端口/旧执行状态检查之前删除project/instance-data；重入可能在旧实例仍运行时删库，也会抹掉应保留的原生会话/指令证据。新名的JSON执行摘要不能代替原生库保留。

verifyRemovalTarget只检查root以下的链，未检查授权root及祖先；root本身是junction时realRoot与realTarget一起跳出预期根仍通过。主审临时junction反例accepted=true，只调用验证，没有实际删除。

先核对一次尝试/端口/所有权再写或删；旧运行存在即拒绝或留存，不自动清理。校验授权绝对根本身及链接祖先，不允许被重定向；首次创建路径也不能绕过检查。build下run/evidence/core-data等写入目标同样避免链接到外部。证据写入当前是exists检查后普通write，须改为排他创建，避免并发覆盖；不能仅靠预检查宣称不覆盖。所有验证用纯合成目录；不递归删旧证据。已知TOCTOU残余保持，不增加OS隔离产品。

### E5 环境传递和拒绝回显有确定错误

实例收到GO key，但Core/work-loop使用coreEnv，buildRunEnv剔除了该key、覆盖项又未加入。CLI providerConfigCheck要求MINIMAX_API_KEY_GO有值，因此work-loop会确定性拒绝。给真正需要该值的子进程传最小批准变量，继续排除其它通路；同时把API配置来源检查连接到真实过程，不仅测实例env。

leaks检测命中时，executeRun拒绝写文件却返回未脱敏steps/evidence；run-02.mjs仍JSON打印它们。该拒绝分支会泄漏其声称阻止的内容。所有成功/失败/异常/拒绝出口统一脱敏，命中后不返回原始负载；拒绝证据也只保留安全原因。配置解析错误、子进程错误及清理错误不能绕过。started_at当前在结束时才取值，也应记录真实开始/结束时间。

## 独立证据

- build和validate-kit退出0（13/13/108、17任务/17AC）。
- 全量Vitest退出0：46文件，797通过、1跳过，共798；没有将此当执行器安全证明。
- 纯临时JSON/内存HTTP与时钟/假PID信号、临时junction反例：denied批准接受、99次+放权包接受、迟到响应接受、成功退出后仍kill旧PID、授权根junction接受，均独立复现。未发送真实进程信号、未删除目录、未联网。
- 当前安全审计失败保留，旧/新verify不替代本轮独立检查；没有为文档追加重复全量验证。

两轴完整源码复核支持上述结论；本轮问题主要在新写的7模块执行器，不要求推翻三角色运行程序。实际端点动态状态、模型成果、非OS隔离等原残余不增加成新功能。

## 直接执行的有限修复合同

负责人转交本报告，OpenCode在F:/projects/MAEF、b1-dev现有普通Build直接修E1–E5；范围仅scripts/three-role-run-02/及对应本地合成测试、gateway/CLI模型enabled必要投影、run-02配置/计划和事实文档。保留已经通过的模型选择与原PF修复。

每组须有忠实反例和正常路径：拒绝/待批/错摘要/过期/重用/并发；改预算/权限；挂起头/正文、迟到、redirect、enabled=false；成功退出后的假PID复用、错误启动和清理失败；授权根/祖先/输出目录链接、旧证据、端口占用零写入；实际work-loop子环境含GO且不含其它通路；泄漏拒绝出口不含虚构秘密。执行器替身必须检查真实边界，不只回固定成功。

不新增依赖，不改底座/schema/Core/Orchestrator业务或安全门禁；不写新的通用调度/审批系统。不启动真实实例/Session/模型、不读取凭据/用户会话、不改全局配置/Desktop/旧账本，不Git写入/commit/push/stash/restore/reset/clean、发布/部署/生产。

一次交付docs/reviews/MAEF-run-02-executor-fix-result.md与准确运行命令。执行中在本范围内完整核查所有退出路径，不将同链路遗漏留下一包。定稿后合成回归及一次必要验证，security失败如实记录。未批准运行与风险例外；交回独立复核，通过后转一次真实run-02批准，不再加规划功能。
