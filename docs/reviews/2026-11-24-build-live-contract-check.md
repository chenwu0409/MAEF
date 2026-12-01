# Build 当前执行职责核对

核对日期：2026-11-24；观察截止约 19:38（北京时间）。只读检查运行记录、公开工具动作和运行材料；不读取或引用模型内部推理，不打断团队，不修改运行材料。

## 结论

部分遵守，尚未达到约定的薄 Build 工作方式。已读新规范、使用标准入口，未发现本次观察中的 Build 直接修改业务源码或替 Claire 出具验收；但暂停后重新展开恢复源码研究，并使用逐轮材料生成脚本，仍存在主路径膨胀。

## 已核实

- 当前 Build 会话仍为 `ses_e206db3aeffeSjqp7FNdMbeJN1`。18:28:18 读取新交接说明，18:28:25 读取 `policies/build-assistant.md`，所以不能归因于完全没有收到规范。
- 18:58 起使用固定 `work-loop prepare`；19:27:20 使用 plan，19:27:25 使用 run。未用临时脚本替换整个团队运行器。
- run-61 首条真实信封已包含 `dispatch_scope`，指令目标 4000、上限 5200，角色读写及命令范围随信封传入。新机制实际进入了本轮。
- run-61：`run_36a8fa509cc6479fabc802801ca4b6f8`，19:30:04 暂停，`policy_violation`，消费 1/16 派发、角色报告 0。Leo 和 Claire 尚无派发。
- 暂停证据：Morgan 请求 `chain-probe.mjs tags/analyze/report`，不在本轮命令许可内；网络请求写成 `http://127.0.0.1:8790/v1`，该字段要求主机名。前者亦与本轮需求明确“不跑 tags/analyze/report”相冲突。不能通过放宽权限把它变绿。
- 暂停后 19:30—19:38，Build 多次解析导出的派发/事件/暂停内容，查看业务任务卡与旧轮材料，并读取/检索 runner 的 resume/run/report、CLI 与 orchestrator 恢复实现，查看旧 `chain-probe.mjs`。观察期间未见它调用固定 resume；当前证据不足以声称恢复已执行。
- Build 新建 run-60/61 的 `make-package.mjs`、`make-request.mjs`、`make-approval.mjs` 等材料辅助脚本。其中 make-package 说明其用于消除 run-60 手写摘要失配。它们不是业务测试，也不是新的完整运行器，但仍增加了每轮人工维护路径。

## 判断与处理建议

1. 首轮派发越界是 Morgan 的输出与本轮许可不一致；仅凭本次取证不能判定由模型、提示正文或上下文混淆中的哪一项造成。它不是 Token 套餐耗尽，也不是 5200 字上限问题。
2. Build 读暂停证据属于职责；长时间继续追查已存在的恢复实现、旧脚本与整批事件，超出“固定 report → 明确异常 → 固定恢复或交回”的目标。未发现它代写业务实现或独立复核，因此不把问题扩大表述为全面越权。
3. 后续应保留同一 run 的证据，先用固定 report 解释唯一异常；能由现有机制合法纠正则走固定恢复，不能则交回一个具体决定或单列维护缺口。不为本轮扩大 tags/analyze/report 的授权，不重放旧消息，不另写恢复脚本。
4. 当前 Build 规范主要依靠 Agent 遵循，尚未成为禁止任意 shell 行为的程序强制边界。此前实现降低了固定入口使用成本，不能据此宣称 Build 必然不再重复研究。

## 核对来源

- `policies/build-assistant.md`
- `build/three-role-live/run-61/tasks/owner-request.md`
- `build/three-role-live/run-61/run/work-loop.db`（只读）
- run-60/61 的 plan 与材料辅助脚本
- 本机 OpenCode 数据库中指定 Build 会话的工具名称、路径、命令与时间元数据（只读；未复制凭据或内部推理）

这是观察窗口内的事实核对，不是对后续行为的持续监控或整故事验收。未运行模型、测试、恢复命令或业务接口，未做 Git 写入。
