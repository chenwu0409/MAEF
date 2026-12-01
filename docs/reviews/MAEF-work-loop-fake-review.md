# 最小工作流替身实现复审

日期：2026-11-16（Asia/Shanghai）。项目 F:/projects/MAEF，b1-dev，HEAD ea65e43，含未提交与未跟踪代码。依据 `docs/tasks/MAEF-work-loop-fake-implementation.md`。评审者为本助手及两个并行源码评审者，不是产品 Guardian 验收。

**结论：当前不放行真实原生探针。** 接受已建立的包、权威契约、持久存储与替身测试基础，以及 GUI 两项 P2 修复；但工作流边界有可复现缺陷，先执行 `docs/tasks/MAEF-work-loop-repair-1.md`。所有问题均发生在当前控制层，不需要消耗原生 Session 来复现。

## Standards 轴

1. **S1 / P1：意图范围前缀可绕过。** `packages/maef-orchestrator/src/policy.ts:93`、104。只对初始人类策略检查安全形状，模型请求直接用前缀比对。授权 `packages/x` 接受 `packages/x/../../outside`；授权 `pnpm run test` 接受 `pnpm run test && echo synthetic_no_execution`。均已用纯函数验证，返回零违规，未执行该命令。违反任务 §4：每条意图必须是批准范围子集。意图自身先校验，再作规范化范围比较；命令默认完整白名单精确匹配。
2. **S2 / P1：并发推进导致重复 send。** `service.ts:202`、488、500。prepared 未被原子 claim 就 await port.send，两次 advance 可看到同一 prepared。合成阻塞 ACK 实测 **同键 send=2**。数据库一条派发行不等于一次外部调用。
3. **S3 / P1：接管后直接 advance 绕过恢复门禁。** `service.ts:488` 未检查派发 ownerEpoch；检查只在 reconcile 260。创建 prepared、关闭旧 owner、以新 epoch 打开直接 advance，实测 **send=1**，应为零并保持需核对。违反任务 §6。
4. **S4 / P1：完成后永久占用团队。** `service.ts:625` 置 completed 未 releaseSessions，释放仅见 start 异常路径。实测第一任务 completed，第二任务复用该团队得到 SESSION_BUSY。活动所有权没有按生命周期释放。
5. **S5 / P2：start 非事务，失败遗留活动槽位。** `service.ts:163` 分别提交 run、Session 所有权和初始派发；失败只释放部分 Session，不回滚活动 run。上述第二任务失败后留下 active 孤儿，后续再 start 被阻塞。运行创建需一致提交，终态与释放也需一致。
6. **S6 / P2：严格 Schema 的未知字段可穿透。** `schema.ts:267` 使用 `properties[name]` 继承查找。JSON 自有 `__proto__` 命中 Object.prototype，被当作空子 schema，绕过 additionalProperties=false。最小 schema 下实测违规为空。此非全局原型污染证明；应使用自有属性语义并检查引用/required 等相同模式。

本轴 6 项，最严重 P1；未另报风格气味。

## Spec 轴

1. **R1 / P1：未知结果换键重试。** `service.ts:303–367` 的 retry 将 unknown 关闭为 failed，换键发送原正文；这没有证明原操作已停止或未执行，违反任务 §6 的 UNKNOWN 只核对、不新键重发。正文还含旧 dispatch_id，Builder/Guardian 正确回报时会与新派发 ID 不符。人工一次 retry 参数不是核对副作用的证据。
2. **R2 / P1：旧报告可以冒充当前依据。** `service.ts:862` 只检查报告存在且同 run，不要求引用当前 control 信封要求的确切报告。Guardian 要求返工后，Orchestrator 仍可引用旧 Builder 报告跳过最新复核。违反 §4/§8 过期引用拒绝。
3. **R3 / P1：无 Builder/Guardian 也可 completed。** `service.ts:625` 初始 summarize 即运行 completed。三角色任务应核验当前交付和独立 Guardian 的相应结论，Orchestrator 终止意图不能自己证明闭环完成。提前停止可有明确非完成状态，不得标三角色完成。
4. **R4 / P1：输出归属与完成误判。** `attribution.ts:117` 以 complete 或 cursor=null 任一为真就结束；130 取第一条 assistant，未校验 input.id/输入 Session/输出 Session，也未判完整工具回合与后续失败。实测：错 Session 输出、第一条 stop 后有 error、不完整页但 cursor=null，均 completed；工具调用后已有正常最终回复却 blocked。违反 §5 完整性、归属、终止要求。
5. **R5 / P1：请求/运行期限缺失。** service 与 port 没有墙钟/请求期限/取消传播；policy 只有派发次数。await send/find/read/execution 可以无限挂起，512 次循环不限制单次 await。违反任务 §7；这是进入原生前必须解决的可用性与未知副作用边界。
6. **R6 / P2：初始化失败遗留无恢复入口。** 同 S5。
7. **R7 / P1：并发 advance 重复发送。** 同 S2，数据库排他没有覆盖异步服务入口。

另有必须一并收口的恢复缺口：resume 只接受 unknown；Orchestrator 正常 pause、policy/budget 暂停并无可用继续入口。不能用危险 retry 冒充所有暂停的恢复。

本轴 7 项，最严重 P1；两轴有重叠，不相加为独立缺陷总数。

## 测试证据的可信边界

- 独立复跑 build、lint、插件 typecheck/build、security 均退出 0；Vitest **260/260、27 文件**；kit **11 schema / 11 正例 / 65 反例 / 9 任务 / 17 required AC**。
- 两个 GUI P2 已实现整份 scope 校验和覆盖响应体的 deadline，相关测试通过，不重报旧问题。
- `FakeWorkLoopPort.sendMode=throw` 在 88 行先抛异常，尚未创建输入/模拟实际副作用；不能支持“已受理并产生副作用，响应才丢失”的交付结论。
- 替身把调用方 messageKey 映射到另一个生成的 input.id（fake-port.ts:98），掩盖了精确 ID 语义错误。测试必须忠实保持 input.id=K，并单独注入错误输入。
- 现有测试多为一条 assistant 和配合的分页；没有覆盖本次实测的反例。数量通过不能替代这些边界。
- 没有独立重跑 SOP 写入型命令，不新增审批。当前并未触及原生模型或用户实例；不能把这些缺陷说成已经发生的真实外部破坏。

## 小型合成复现记录

未新增应用/测试脚本文件；以内存端口和自己创建的临时目录执行现有模块，检查路径后清理。没有真实工具副作用。

| 场景 | 实际结果 | 应有结果 |
|---|---|---|
| 两个 advance 等同一 ACK | sendCallsBeforeAck=2 | 最多一次 |
| 新 epoch 直接 advance 旧 prepared | sendCalls=1 | 不发送，核对 |
| 第一任务完成后同团队第二任务 | completed → SESSION_BUSY；孤儿 active 存在 | 可正常接下一任务，无孤儿 |
| 输出 sessionId 不符 | completed | 拒绝/暂停 |
| 第一 assistant stop，后续 assistant error | completed，选 first | 不可由早期回复掩盖失败 |
| complete=false、cursor=null | completed | 不完整，暂停/核对 |
| tool-calls 后有正常最终回复 | blocked | 按完整合法回合核验 |
| 路径穿越/命令串接 | 零违规 | 意图拒绝，零派发 |
| JSON 未知 __proto__ 字段 | 零违规 | 严格拒绝 |

指纹：service.ts SHA256 `9C6238EFAA0FB9A2A96C37A9D2BD17967550DA751470E2860DF2A15A740B62F9`；store.ts `332FCD7D14305A392F3D8D0C06BA138A4D0614752C034DF5E7FE5F9B5A3290D7`；attribution.ts `9A13CAFDDE954F6A7D388BDE57BEB3AD15E71650D9CADA1ACE7BEBAE62A6C816`；policy.ts `10D1D73E586DCB97F3C22DFCE5BF4F471910A8A70CDCCED54BB130BE77DA28A1`。均为本次工作区版本，不是 HEAD 内容声明。

## 推进决定

先修复现有替身工作流，不新增原生探针、模型/会话预算或 GUI 工作。下一包不再扩功能：通过上述反例后重新评审，才制定真实 Adapter/最小原生只读协作的精确授权。旧 9/4、BR-08、B1 blocked 与主干禁止发布边界不变。
