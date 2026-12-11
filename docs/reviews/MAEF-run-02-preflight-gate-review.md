# 发送前指令检查：独立实现复核

2026-11-18；F:/projects/MAEF，b1-dev，HEAD6358b93加现有工作区。依据final-preflight-plan §4及final-plan-disposition，审完整7文件实现及影响路径。结论：停点位置正确，暂不通过，两个实现根因一次列全。属于本次新实现，不重开CTB/NWL。

## PF-01 / P1：适配器与夹具没有遵守固定2.3.0契约

固定本地契约来源：plugins/maef-desktop-panel/node_modules/@opencode/client/dist/promise/generated/types.d.ts 与 dist/chunks/contract-qdgaygb4.js。

| 接口 | 固定契约 | 新代码/夹具错误 |
|---|---|---|
| /api/config | ConfigGetOutput为ConfigEntry数组；目录条目type=directory/path，文档条目type=document/path/info | gateway.config假定answer.data为对象，并猜configDir/config_dir等字段；真实合法响应必拒绝 |
| 会话instructions/entries | data数组条目为key/value | instructionNamesOf要求name；合法非空条目变不可解析，无法准确辨别 |
| /api/plugin | data条目用id、source.type表示来源，含state/features；原始输出含location | 用name与builtin布尔值；真实合法插件条目被拒，自造builtin=true却可通过 |
| /api/command、/api/skill | 各自专用字段；command有name，skill有id/name/path/content/description，没有通用builtin布尔值 | 统一目录解析器赋予未证实的builtin字段授权意义；不能以它作固定协议来源判定 |

这些不是“尚未实测所以未知”：对应静态类型已经可读。新增GET还应按这些接口的固定输入携带location[directory]，否则读取的是未限定到团队目录的事实。配置目录须从实际ConfigEntry来源核验，不能由测试编造字段。

根因是照自己实现制作夹具，替身与实现一致却偏离上游。独立用内存fetch/Response喂合法形状，无套接字：config数组→CAPABILITY_UNAVAILABLE not an object；key/value条目与id/source插件→names nothing。配置该反例已足以证明正常实例无法通过本门禁，不能再花真实预算才发现。

修复一次覆盖所有5接口，取自固定类型/处理器的忠实样本做正负例；默认内建与额外分类只依已证实字段，不猜来源、不把未知当内建。未知形状拒绝仍保留；正确的已知形状必须能工作。

## PF-02 / P1：文件检查把不可访问当不存在

instruction-sources.ts的nodeInstructionSourceReader.fileExists使用existsSync/statSync，并在catch时返回false。于是祖先或全局AGENTS.md检查可能将EACCES/EPERM等无法核实的状态当成“无文件”，继续放行。违背不可判定失败关闭。directoryExists=false会阻塞，不能补救祖先候选单文件错误被吞的问题。

修复读取器以不存在/存在/不可判定区分，或对非确定不存在抛受控错误；只将确定缺失视为干净。权限不足、I/O故障、异常目标类型/链接不可解析等不能当不存在。补可注入故障测试与CLI零prompt/零run断言，不为检查而读取未批准文件正文。保持正常无文件、批准目录事实核对与原有租约释放。

## 独立验证及限制

build退出0；validate-kit退出0（13/13/108、17任务、17AC）；本包单测+CLI集成84项全通过；全量Vitest退出0（41文件、668通过、1跳过）。所以测试规模与报告一致，但未覆盖以上契约/文件错误路径。

两轴源码复核用于需求与边界交叉核对。没有改应用/测试/脚本；真实实例/Session/模型/凭据调用0；未重新跑联网安全审计，不宣称security已绿。旧verify对应旧输入指纹不能外推为本包全项通过。

事后内置键检查函数未接入运行路径已如实披露，不作为本包额外阻塞；未来运行仍需明确的事后核对与停止安排。固定候选原生键不代表可任意启用Skill。无需开发额外策略平台或重跑已关闭历史缺陷。

## 下一执行包

负责人转交本报告即签发上述PF-01/02的本地修复，项目F:/projects/MAEF，b1-dev，继续现有普通OpenCode Build。允许7文件原实施范围及实际需要的适配器针对性测试文件；不得新增依赖、改底座/schema/Core/Orchestrator业务、改安全门禁。

先忠实复现，再一次修完5端点和文件不可判定路径，完整检查受影响入口，按原AC与新增反例交付docs/reviews/MAEF-run-02-preflight-gate-fix-result.md；必要SOP只登记事实，不签验收/运行/例外。禁止真实实例/Session/模型/凭据/用户会话、全局配置/Desktop、旧账本、Git暂存/提交/push/stash/restore/reset/clean、发布/部署/生产。最终交回独立复核，不自行run-02。
