# 18 项失败和 1 项跳过的具体归因

> 后续修复已完成：当前结果见 `docs/reviews/2026-11-23-test-contract-drift-fix-result.md`。以下保留原诊断事实。

结论：不是 18 个独立的产品缺陷。17 项受到同一个合成回答生成器的格式问题影响，其中两项在格式问题消除后还暴露旧断言；另 1 项是运行目录布局的旧断言。1 项跳过是本机无法创建文件符号链接。此次只诊断，没有修复或修改源码／测试文件，也没有关闭缺陷或签验收。

## 完整分组

| 诊断编号 | 根因 | 原失败涉及范围 | 证据 |
|---|---|---|---|
| TEST-DRIFT-01 | 合成回答的 buildAnswer 对未知必填字段填空字符串，但当前契约要求数组。建设者的 ac_refs/test_evidence/limitations/open_items 首先被拒；修正后监督者 artifacts 也需要数组默认值 | work-loop-cli 11 项＋work-loop-native 6 项，共17项；不是17条不同的业务功能各自失效 | 最小复现暂停原因为 invalid_report；证据明确四字段 expected array，建设者没交出合法报告，监督者尚未出场 |
| TEST-DRIFT-02 | 旧测试要求监督者收到的 task_input 与原始全文逐字相等；当前采用摘要＋索引传输 | 上述17项中的 native 成果传递测试，格式问题后才触达 | 临时诊断改为核对索引引用、全文文件逐字相同及索引 SHA256，保持原始任务不丢失的要求 |
| TEST-DRIFT-03 | 旧测试把顶层 JSON schema.required 与按版本计算的 required_fields 当成永远相等；报告0.2.0有额外5项版本必需字段 | 上述17项中的 native 角色档案测试，格式问题后才触达 | protocol.requiredFieldsOf 明确合并顶层要求与版本要求；临时诊断按该版本的完整字段集合精确比对 |
| TEST-DRIFT-04 | 旧目录断言要求每个根条目都以 work-loop 开头；当前合法创建 contracts/ 和 tasks/ | work-loop-fake 1 项 | 实际临时运行目录只有 contracts、tasks 和 work-loop 数据库／锁文件；临时诊断明确允许这两个合法目录，没有取消写面保护 |

15项仅修正合成回答类型即可通过；另外两项还要修正对应旧断言；目录旧断言另1项。该计数按原18项去重，不把同一项重复计成多个失败。

## 实测过程

1. 原始最小测试 `work-loop-native.test.ts -t "runs the loop from the contract to the summary"`：1 failed，paused≠completed，确认原症状。
2. 一次性临时服务直接读到：invalid_report；builder 报告中四个数组字段被填成字符串，补正仍重复同样错误，所以暂停。并非真实额度耗尽、认证、真实模型报错。
3. 内存中仅给模拟回答补四个合法数组类型：三份原测试79项中62通过／17失败。随后只增加监督者缺少的 artifacts 数组默认值：76通过／3失败。说明报告类型问题的两层都需要处理，不能只修建设者后宣布全关。
4. 再在内存中按现行行为调整三处断言：79通过／0失败，退出0。原断言不是被直接删除：任务传递改为全文＋摘要核对，字段按版本完整集合核对，目录只增加两个确定的合法名称。
5. 上述变换仅发生在 Vitest 加载时，没有写回源码；四份相关文件前后 SHA256 相同。诊断结果不能当成正式修复完成，原仓库仍保留18个失败。

诊断输出：
- `build/diagnose18-fixture-types-20261123.json`
- `build/diagnose18-fixture-types-complete-20261123.json`
- `build/diagnose18-current-contract-20261123.json`
- 原始全量：`build/codex-managed-startup-final-20261123.json`（1431 passed／18 failed／1 skipped）。

## 1 项跳过

`packages/maef-orchestrator/tests/baseline-residuals.test.ts` 的“拒绝指向项目之外的文件符号链接”反例使用 `skipIf(!FILE_LINK_SUPPORTED)`。同环境独立临时探针实际得到 EPERM，证实当前进程不能创建该种文件链接；不是测试主动关闭保护。目录 junction 是另一种能力，不能用它的通过冒充本文件链接案例通过。该项仍属于环境未验证；未来在允许文件符号链接的 Windows 开发者环境或支持该能力的 CI 中补跑，不需要为当前诊断擅自改系统设置。

## 对继续工作的影响

这些结果支持“当前失败主要是测试夹具和断言没有跟上现有契约”，不支持“框架没有其他缺陷”。它们不是 MiniMax 额度问题，也不直接推翻 run-58 的真实运行证据；但红色回归会掩盖以后真正的回归，不能长期带着走。

建议独立一小包：更新合成回答生成器使其符合当前契约和版本；更新三处断言，保留真实越界和不合法报告的负例；补充模拟器输出契约校验。不要降低 schema、放松生产检查或修改业务代码来换绿色。真实模型是否遵守任务、文件权限隔离等仍按既有证据分别判断。

具体引入提交未定位。工作区有大量未提交历史变化，本次没有借助 reset/stash 或回退它们做归因；这些是对已有失败首次完成的具体诊断，不重开已关闭的产品缺陷。
