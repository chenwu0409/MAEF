# 18 项回归失败限定修复交付

本轮只修改合成测试回答和三处过时断言；没有修改框架业务代码、schema、审批或权限。负责人授权原话：「你操作吧，我授权」。具体原因见 `docs/reviews/2026-11-23-eighteen-test-failures-diagnosis.md`。

## 四个根因的修复

- TEST-DRIFT-01：NativeService 的模拟回答按收到的 schema_version 生成，不再一律写0.1.0；报告数组字段具备正确类型；0.2.0使用带路径、种类和合成版本的结构化成果。没有伪造执行命令，test_evidence为空，并明确标注只是合成回答。
- TEST-DRIFT-02：保留原始任务不丢失的验收，改为检查任务全文文件与原文逐字相同、消息引用其路径与SHA256，不强求正文重复粘进消息。
- TEST-DRIFT-03：精确检查顶层必填字段与该版本附加字段的完整集合，不再错误地认为两者永远相同。
- TEST-DRIFT-04：运行根目录仅增加允许的 tasks/contracts 两个固定名称；其他非work-loop名称仍被拒，不取消目录约束。

## 范围与证据

仅三个测试文件有代码改动：`tests/fixtures/native-service.ts`、`tests/integration/work-loop-native.test.ts`、`tests/integration/work-loop-fake.test.ts`。另更新维护任务 B1-S1-AQ 和本次事实文档，不变更 release 必需任务及AC列表。产品实现、底座、schema、审批、面板和业务仓库均未修改。

新增一项回归测试先复现红色（实际0.1.0、契约要求0.2.0），再验证新回答与收到的版本一致且能通过解析；故意填错数组、退回旧字符串成果的反例继续被拒。原有缺角色规范、外来输入、监督者发现缺陷、预算不足等测试保留，并已在三文件80项定向回归中通过。定向退出码0，三份改动文件eslint退出码0。

文件符号链接反例继续由原 skipIf 条件控制；未改Windows权限设置，不用目录junction通过冒充该项已验证。全量测试最终结果与源码摘要见后续实测补记。

未调用真实模型／Provider，未连接业务数据库，未启动真实三角色运行，未做Git暂存／提交／推送、发布或部署。测试中的临时合成服务不属于生产或真实模型运行。本轮不处理已有全局lint、依赖审计或SOP材料阻塞，也不自签验收。

## 最终真实读数

- 全量 Vitest：1451项，1450通过、0失败、1跳过，退出码0。证据 `build/codex-test-drift-fix-final-20261123.json`。
- 三份相关集成测试：80通过，退出码0。
- 三份改动测试文件的 eslint：退出码0。
- 新增回归先红：模拟回答版本0.1.0与收到的0.2.0不符；修复后该用例及其中两类非法格式负例通过。
- 唯一跳过项仍为文件符号链接越界案例，原因是文件链接创建权限EPERM；未把它改为通过或删除条件。
- 这只代表测试回归已清零；不代表既有全局lint、依赖安全审计、SOP风险材料或人工验收已完成。

## 修复文件摘要

- `tests/fixtures/native-service.ts`：`9022025979a99cc235d28daac82a3b36c704c81b6961940bc23dd6b723f23b01`
- `tests/integration/work-loop-native.test.ts`：`f317c6fe6423e3d33d324de489f6541d81fa841d72b8719f3dfe0cb9b57a8b8e`
- `tests/integration/work-loop-fake.test.ts`：`451a1e6d2901ba6d0f641e1d5fad0b887015e920037f6ba6c34bf41cc27f3eee`

## 治理末次读数

材料校验0（14 schema／14正例／125反例拒绝／48任务／17必需AC）；SOP audit L2为0。task verify将本维护卡置为in_progress/passed，未标done或签产品验收。sync L2仍退出1，原因为既有risk材料阻塞；未改风险结论或重绑人工复核追绿。
