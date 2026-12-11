# 探针工具修复交付复审

日期：2026-11-17，Asia/Shanghai。F:/projects/MAEF，b1-dev，HEAD ea65e43 加当前未提交工作区。依据 `MAEF-native-probe-tool-fix.md` 的固定8行验收矩阵，不扩大标准。

本轮工作区文件指纹见同目录 `MAEF-native-probe-tool-fix-review-snapshot.json`，用于区分同一HEAD下的未提交实现。

**结论：部分接受；实际原生探针仍不执行。** 状态收敛为：T1、T4、U3关闭；T2、T3、U2、U4、U5修复不完整。没有新增ID，没有重开已关闭工作流问题。以下只解释剩余5项，已完成部分不要求重做。

## Standards 轴

### T2 / P1（未修完整；与T3共用修复）

CLI接受 `--project-root`，据此重新派生权威账本，但批准清单/摘要未绑定实际绝对项目根。相同批准、run、stage换一个空根即可重新预留。拒绝旧 --ledger 参数尚未关闭“换位置恢复额度”的原根因。

实测：对同一合成approved清单注入两个不同临时project root，第一次、第二次均能越过预算门禁、各发出一次合成创建请求（随后故意返回500停止）。requestsTotal由1变2。无真实HTTP/Session/模型，fetchImpl为内存替身。

### T3 / P1（未修完整）

除了上述实际根未绑定，`paths.mjs:assertInsideArea` 把area自身的realpath作为可信根，遍历从area以下开始；area/build祖先是junction时，两边可一起跳出项目而仍满足比较。`isInside`没有拒绝Windows跨盘符 relative 返回绝对路径的情况。

这些属于原已列“实际根与junction边界、CLI有效参数绑定”，不是新增安全要求。应明确批准绝对real project root，再逐级核对project/build/area及派生路径，并拒绝跨卷绝对relative结果。T2无需另造第二套修复。

本轮对junction复现的尝试因受限临时环境未成功，未据此记PASS；上面路径结论为源码确认。测试套件现有junction用例覆盖的是area内的链接，不能证明祖先已核对。

本轴：2项开放P1。其他本轴项已关闭，不展开。

## Spec 轴

### U2 / P1（未修完整）

`observe.mjs:collectOutputs` 接受K之后assistant集合，却未验证错误、顺序、完整性与归属冲突；把未来K2也列为ownKeys，因此在K1中提前出现K2时不算foreign。`run.mjs` 只用最后finish=stop判定输出合法，随后可发K2。

合成实测：K1后有assistant `finish=stop` 且带error、冲突sessionID、缺完成时间，collectOutputs仍ok=true；提前出现K2也ok=true/foreign=false。真实原生assistant若本来不携带sessionID，应据请求目标与专用Session前提说明可证范围，不能强行编造字段或忽略实际冲突。

原验收要求正确归属、完整非错误终态与一次一个在途输入。已有等待/两侧状态/尾部机制保留，只补这些未执行的校验。

### U4 / P2（未修完整）

`run.mjs:525–538` 的输出持久记录只有ID/数量/页等，丢弃assistant error、content/tool结构、逐消息finish、创建/完成时刻等必需观察。故U2的错误输出还可能变成无法复核原因的成功证据。

原任务已要求这些输出事实；补充有界、脱敏的可复核结构及失败结论即可，不要求保存全部对话/隐藏思考链。已完成的journal、ID/数字用量保留与脱敏不重新要求修复。

### U5 / P2（未修完整）

`http.mjs:requestJson` await fetch/body后未再次检查timer expired或绝对clock，直接把晚到200作为ok。注入时钟在response.text中从0推进到11，deadlineAt=10，实测仍ok=true。它可接受迟到观察，最终usage读取也可能越界后仍completed。

现有U5-4是遵守abort的延迟服务，没有覆盖此原任务明确要求的“迟到成功结果”。需在每次await后/成功返回前核对到期，交付层据此保留unknown，不推进成功或增加下一次副作用。

本轴：3项开放（P1一项、P2两项）。唯一开放根因总数5，T2/T3之间共用根绑定措施而不重复工作。

## 复跑与证据

独立复跑：Vitest **420/420，31文件**；build、lint、插件typecheck/build、security退出0；kit **11 schema/11正例/80反例/9任务/17 required AC**。不重复单跑已包含套件。未运行SOP写入型同步，不代签审批。

源码/场景检查涵盖CLI及10模块、配置/协议/路径/账本/观测/证据出口和69项测试。当前问题均是已列验收行的未完整实现，不增加其他产品目标。

本次合成复现只使用内存端口、自己创建的临时根，清理时核验目标；没有访问用户API/真实凭据/Provider或原生。零新增原生实例/Session/提示。旧9/4、BR-08及B1 blocked保持。

下一任务仍是同一文件 `docs/tasks/MAEF-native-probe-tool-fix.md`，以新增“本轮只修五项”段为当前执行范围。五项满足后才评审具体真实运行候选；不因本报告自动批准模型/provider、权限例外或真实预算。
