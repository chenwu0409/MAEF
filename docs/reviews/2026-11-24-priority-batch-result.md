# 五项优先需求实施报告（2026-11-24）

负责人原话：「接下来的需求执行清单：F-04，F-03，F-32，F-19，F-10，没什么特别的事不用找我，我默认审批通过你的申请」。本轮由Codex在MAEF本地实施，未调用MAEF团队或实际模型；属于编码实现及合成验证，不是独立Guardian验收。

## 负责人先看

|需求|本轮做到了什么|实际验证与仍缺什么|
|---|---|---|
|F-04 故障处理|额度、限速、网络、上下文、认证、格式、未知分开记录；有证据的模型错误终态原子暂停，保留原消息键；网络未知结果不自动重发或换模型|合成错误及恢复验证通过；没有真实耗尽套餐实验，没接账户额度/恢复时刻查询，恢复时间无信号时明确未知|
|F-03 预算接续|余量≤2记录预警；不用LLM也能查看状态；明确追加授权可在同run继续，旧消息不重发；追加/审计同事务且同ID幂等|真实SQLite+合成工作流通过；不等于token充值或费用批准，不自动延长外层runner时限；实际原生接续尚未运行|
|F-32 篇幅自检|提供提交前计量与契约检查命令，与宿主交付解析共用；给出字段上限、字符/码点/字节，不回显正文|CLI与边界测试通过；没有自动新增shell权限，角色使用需将固定草稿路径命令纳入已批准命令；没证明真实模型使用或省时效果|
|F-19 独立验证|新增可选Guardian验证目录，独立写面、角色权限上限和派发收窄；严格模式拒绝未隔离shell/network|只完成文件工具模式与控制层检查；**完整隔离执行器、独立脚本实际运行及原生越界拒绝还没完成，整项不得标完成**|
|F-10 知识装配|默认只投current正文，草稿/旧版本只列状态；Morgan按需选current，来源可锁摘要，每角色按id+摘要增量收资料|实际发送的合成信封验证通过；来源变化仍按绑定拒绝或暂停，不静默升级；未证明真实模型理解正确|

F-19是本轮唯一必须留为能力缺口的整项：本机未发现docker、podman或WindowsSandbox命令，未安装/启用系统组件。原生文件工具的允许/拒绝规则不能限制任意测试脚本的副作用，不能用提示词冒充系统沙箱。保留现有执行方式，只有显式配置guardian_verification_root时才启用严格文件工具模式；不把旧运行材料偷偷改成已隔离。

## 代码落点

- F-04：orchestrator/model-failure.ts、port.ts、attribution.ts、service.ts、store.ts，adapter/work-loop-port.ts。原消息/运行记录继续持久化；安全故障事件不保存错误原文。稳定边界失败时不会把错误包装成成功报告。
- F-03：orchestrator/budget.ts、store.ts、service.ts；CLI cli.ts/work-loop-commands.ts；runner run.ts/digest.ts/round-spec.ts；根schemas/budget-grant.schema.json、round-spec.schema.json。批准数据由可信操作者经现有入口提交；不是密码学身份验证，不能让模型自写自用。examples/budget-grant.json明确是合成示例，不能作为实际批准。
- F-32：orchestrator/output-check.ts、CLI。只计量和验证，不截断、重写或派发。
- F-19：adapter/guardian-workspace.ts；orchestrator/policy.ts/types.ts/service.ts和CLI配置检查。派发请求仍必须同时满足总任务及角色上限。
- F-10：orchestrator/facts.ts/contracts.ts/service.ts、根work-loop-intent.schema.json；docs/facts.json登记当前指南和本批背景的摘要。旧背景标superseded而未改历史正文。
- 所有路径均在packages/maef-*的src下；唯一规范正文policies/coding-team.json未改。完整相关源码清单及摘要另见build/priority-batch-source-snapshot-20261124.json。

## 可执行入口

在项目根构建后使用以下命令；尖括号是待操作者填写的实际路径，不能照抄示例冒充授权。

```text
node packages/maef-cli/dist/cli.js work-loop budget-status --run-id <已有run> --run-dir <已有run目录>
node packages/maef-cli/dist/cli.js work-loop check-output --role builder --file <草稿JSON>
node packages/maef-cli/dist/cli.js work-loop resume-run --config <原配置> --run-id <原run> --budget-grant <明确批准的追加JSON> --note <负责人继续意见>
```

预算追加契约要求run_id、expected_total、expected_deadline、additional_dispatches、extend_ms，以及批准人/来源/备注/有效期和唯一ID；仅paused运行可追加，不改任务文件/命令/网络权限。同ID异内容拒绝，过期/旧总额/旧期限拒绝；未知消息仍须先核对，追加不替代核对。在标准runner恢复时可把grant文件放入materials.budget_grant并冻结摘要，走原审批入口；外层时限需要在新批准内。

F-32字符数遵循现有宿主JS字符串长度，同时提供Unicode码点与UTF8字节数。文件输入上限4MB，坏输入固定错误码，不回显正文。检查通过不等于人类验收。

## 测试真实读数

- `pnpm run build`：0。
- 定向tests/priority-batch/priority-features.test.ts：21通过，0失败。
- 最终全量：**94个测试文件，1503通过、0失败、1跳过，退出码0**，原始JSON：build/priority-batch-verified-20261124.json。
- 唯一跳过：baseline-residuals.test.ts文件符号链接越界反例，环境无对应权限；不写成PASS。
- 前一次全量1502通过/1失败/1跳过：两个同名快照比较用例中第二个未固定时钟，两次取时差1毫秒导致断言失败。现两处均只固定Date并finally恢复，原比较断言保留，最终全量已确认通过。第一次修正只覆盖了同名用例之一，属于本轮测试修正遗漏，不隐藏为“无失败”。
- F-10改变了默认投送draft正文的旧行为，旧view-tracks测试调整为核对状态目录而不是要求送draft正文；该调整有本次需求依据，不称“旧断言一条未改”。
- 全局`pnpm run lint`：**1，7条**（service未用类型导入及既有checkpoint/contract/progress/workflow测试规范问题）；本批定向lint通过。没有因单项通过宣称全局全绿。
- `pnpm run security`：**1**，依赖审计不可用，秘密扫描有4处告警（历史run14报告2处、runner测试helpers/role-model-choice各1处）；未输出可能的凭据内容，未自行删除历史材料/关闭门禁或签例外。不能声称“只有依赖红、秘密扫描通过”。
- `sop.py audit --stage L2 --json`：0、ready=true；`guard --stage L2 --json`：1，risk材料、同步过期、requirements/design复核范围变化。未修改历史复核意见或代签新批准以换绿。
- 结构校验最终读数以validate-kit实际输出为准，记录见下方补记。`sop.py verify`本批未运行，不能把分项结果写成verify通过；当前全局lint/security本就失败。

## 任务和范围

唯一状态仍在.sop/tasks.json：B1-S1-AU(F04)、AV(F03)、AW(F32)、AX(F19)、AY(F10)，前四项/知识实现不冒充人工验收，F19明确partial。旧F10卡B1-S1-X保留原记录，新切片不重开已闭合根因。requirements追加AC-068…072；release必需任务/AC列表原样保留，未扩大。

本轮对AGENTS只补当前具体实施授权和入口，对development-safety补工具使用，不复制三角色规范。仅追加受控设计/计划/开发/验证/风险事实，没有改历史SHA记录或自签review。未改Web/插件看板、未启动真实团队/实例、未读真实凭据、未调用模型或新增付费、未新增依赖、未做Git写入/提交/push/发布/部署/生产访问。

下一步：先独立复核本地实现；真实运行另行明确实例/模型及预算。F19需要可用且经验证的隔离执行环境后再开放独立脚本，其他四项不必因此停止。默认日常实施批准不替代实际运行费用、扩权、安全例外或人工验收。

## 最终结构校验补记

`python scripts/validate-kit.py`退出码0：15 schema、15正例、131反例拒绝、56任务卡、17必需AC、依赖无环；runtime/L4仍NOT_RUN，human_approvals仍PENDING。账本及报告路径均已存在。
