# 下一窗口：按薄Build规范实跑

项目F:/projects/MAEF。推荐新建普通OpenCode Build会话；若继续旧会话，先重读AGENTS和policies/build-assistant.md，不能从压缩后的旧聊天继续即兴恢复研究。执行者是薄Build助手，正常允许范围是本轮材料/实际批准转录、固定命令和报告，框架维修另立授权，不改旧run59账本或业务记录。

先看docs/reviews/2026-11-24-thin-host-fix-result.md，只有异常才读引用的详细证据。MAEF程序已构建，OpenCode本体/插件看板没有改动，无需重建OpenCode。

## 按固定路线接入

1. 使用实际获批的三角色模型或明确启用的项目沿用；不从Build当前模型推断。此实施包没有替负责人保存新默认，也没有签发真实运行/额外费用批准。
2. 本轮intent/envelope契约和模板已更新。不要直接用旧run59的冻结批准硬续：准备新的受控任务材料并让prepare冻结，再依实际批准plan/run。旧成果/消息/报告都保留，以引用接续，不能把新轮次当抹去旧失败或重置预算。
3. 原始目标仍来自负责人，方案与任务拆分交Morgan；已保存的解析器修复、14条解析器测试、586项JUnit结果及Leo正式报告可复用。业务parse results=0仍是未通过，Claire必须能看到原始要求及同版证据，不以HTTP200或单元测试代替业务成功。需要再调供应商、写验证脚本或新增读面时按具体批准，不能因“继续”默认扩张。

```text
node packages/maef-cli/dist/cli.js work-loop prepare --spec <新草案spec> --request <原始需求文件>
node packages/maef-cli/dist/cli.js work-loop plan --spec <返回的冻结spec> --approval <对应实际批准>
node packages/maef-cli/dist/cli.js work-loop run --spec <冻结spec> --approval <对应批准>
node packages/maef-cli/dist/cli.js work-loop report --spec <冻结spec> --format json
```

## 这次框架修正要看到的结果

- 4543或5200字符instruction不因篇幅被拒；5201才越硬上限，报告其他字段上限不变。
- Morgan收到实际dispatch_scope；只读审查files=[]、待读源码用read_files，不再复制Leo写面给Claire。误填只能在既有权限内有界补正，不能扩大授权；Claire若要独立写测试只能使用实际获批验证目录，完整OS隔离仍未完成。
- 标准resume不需要宿主自定义readRunOf；原消息已完成则对账接续、不重发，未知则返回RECOVERY_REQUIRES_DECISION并保留原键。这个异常交负责人，不能临时写释放/改库脚本。
- 任务由Morgan组织，Leo自测交付，Claire实际复核；Build展示固定closure/report和授权/偏离异常，不代做角色结论，不展开二进制/API探索。报告中区分框架流程通过与业务结果仍不合格。

恢复仍只在有效批准/时限内调用同一冻结spec的固定resume；时限失效或契约绑定改变先返回明确异常。不要为了证明新恢复能力而在真实业务环境主动制造崩溃；本地合成中断与ACK丢失已测试。

若遇新问题，只交回一个具体失败点、原消息/报告引用和下一步，不重做整轮取证或翻读所有历史文档。全局lint/security及SOP遗留阻塞见实施报告，未代签例外/验收。下一真实运行的实际行为是最终证据，不凭本地测试冒充模型已经遵守。
