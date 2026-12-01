# 固定入口与薄Build执行路线

当前Build职责只在 [policies/build-assistant.md](../../policies/build-assistant.md) 维护。业务方案与分拆由团队按唯一角色规范产生，Build只转达、调用程序和呈现证据/异常；不每轮另写harness，不在业务轮中临场研究恢复接口或OpenCode内部。

## 新任务

按[三角色模型选择](2026-11-23-role-model-selection.md)使用实际批准的三组选择或明确启用的项目沿用。先准备原始需求、资料索引与已授权范围。

```text
node packages/maef-cli/dist/cli.js work-loop prepare --spec <草案> --request <原始需求文件>
node packages/maef-cli/dist/cli.js work-loop plan --spec <返回的冻结spec> --approval <对应新批准>
node packages/maef-cli/dist/cli.js work-loop run --spec <冻结spec> --approval <对应批准>
```

prepare冻结当前模板及输入，不签批准；plan/run强制一致性核对。三角色规范仍只有policies/coding-team.json，不手抄角色规范进任务正文。

## 结果和接续

run/resume自动保存closure；固定只读查询：

```text
node packages/maef-cli/dist/cli.js work-loop report --spec <同一spec> --format json
node packages/maef-cli/dist/cli.js work-loop resume --spec <同一冻结spec> --approval <仍有效的对应批准> --note <实际负责人继续意见>
```

程序按已有消息键先对账，已知完成不重放，未知结果不自动释放；RECOVERY_REQUIRES_DECISION返回明确异常，Build据此交人，不编写绕路恢复脚本。时间到期需合法新批准/追加；材料或契约版本变化不能默用旧冻结运行，也不能改旧证据/重置尝试。

report只表示读取了什么，不是技术验收。质量结论引用实际Claire报告，Leo自测不能冒充独立通过。数据、账号、外部请求与资源清理依各自具体授权，不自动重置库或每轮重跑全链。

## 当前边界

固定CLI路线有程序检查；Build在通用OpenCode会话里的全部工具并非由MAEF控制，AGENTS规范不是OS沙箱。未知副作用接受、数字分身超范围审批、任意Guardian脚本隔离仍不在本次通用授权内。恢复缺口单列维护任务，业务轮停在已保存证据处。
