# run-61 原轮接续：只用固定接口

项目：`F:/projects/MAEF`。继续当前普通 OpenCode Build 会话，执行者是薄 Build 助手。先读 `policies/build-assistant.md`；允许按原批准调用固定 report/resume，不新增业务权限、模型选择、预算或时限，不修改冻结材料，不写脚本、不研究恢复源码。Codex 已完成本次框架维护并构建，不需重建 OpenCode。

## 本轮修正

未执行的越权派工申请会被退回 Morgan，最多两次，费用计入原派发预算；不会把不合规命令发给 Leo/Claire。预算不足、到期、重复不合规等才暂停。恢复原有 policy_violation 时，宿主自动把拒绝原因、原权限、现有报告和继续说明交给 Morgan，沿用原 run 与三会话。不能把恢复理解为授权执行被拒的操作。

run-61 已知失败：Morgan 申请本轮不允许的 tags/analyze/report，network 填写了完整 URL。要求它重新提交符合原许可的方案；不要扩大命令白名单，不重新做 prepare/run，不新建 run-62，不释放未知操作。

## 固定接口协议

输入仅需：原冻结 spec、原 approval、负责人实际继续说明 note。report 的 `resume_protocol` 会返回固定命令及必填字段；这只是调用协议，不是新批准。原批准、包摘要、原 deadline、预算、绑定与会话必须仍通过检查。到期或未知效果需要新决定时，交回一个具体异常，不能改原账本或更换轮次规避。

```powershell
node packages/maef-cli/dist/cli.js work-loop report --spec build/three-role-live/run-61/managed/round-spec.json --format json
node packages/maef-cli/dist/cli.js work-loop resume --spec build/three-role-live/run-61/managed/round-spec.json --approval docs/approvals/2026-11-24-run-61-owner-approval.json --note "负责人要求继续原run-61，在原授权内修正未执行的派工申请；不得执行本轮禁止的tags/analyze/report。network按原授权主机名填写。保留已有成果，不扩大权限、预算或时限。"
```

第二条仅在负责人实际要求执行接续后使用。运行器会重启必要的宿主/原生进程并挂载原数据；这不是新建业务轮或重发旧消息。原生会话丢失、端口被占、租约仍在、绑定不一致或期限失效时，按固定结果交回，不自行修复环境。

结果无变化不反复看库。固定 resume 返回后读取其 closure；需补充状态才再读一次 report。completed 不等于业务验收，业务结论引用 Claire 原报告。不能执行时只交回具体错误码、已保存成果和待决事项。

本说明未启动任何真实进程、会话、模型或业务测试，未修改 run-61 账本或原批准。
