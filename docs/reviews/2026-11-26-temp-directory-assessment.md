# Temp 中 MAEF 文件积累的只读核查

日期：2026-11-26。用户报告今日约 20GB，本次未独立确认该体积或累计磁盘写入量。未删除任何原始目录，未启动测试、模型或实例。

## 已证实

- `C:/Users/<user>/AppData/Local/Temp` 顶层有 93,866 个 `maef*` 条目，其中 33,276 个目录/条目的修改日期为今天。修改日期不是创建日期，不等于今日新增数。
- 截图目录名直接对应测试源码的 `mkdtempSync(tmpdir())` 前缀：`store.test.ts` 的 `maef-work-loop-store-`、`runtime-notice-run.test.ts` 的 `maef-work-loop-notice-`、runner 测试 helpers 的 `maef-runner-test-`、CLI round 测试的 `maef-cli-round-test-`、CLI 集成夹具的 `maef-cli-project-`。
- 抽查：一个 store 目录只有 `work-loop.db`（135,168字节）；一个 runner 目录11文件、7,542字节，包含合成批准、spec和模拟账本；一个 CLI round 目录9文件、16,461字节；一个 native probe 目录6文件、14,696字节；一个 usage 目录的模拟数据库20,480字节。小目录的大量积累与少数大文件应分别调查。
- 前缀计数：runner-test 8,392；native-probe 3,931；work-loop-repair2 3,400，另有同数量 repair2-project；cli-project与cli-run各2,905。不是Token文本产生如此多目录，而是运行测试与夹具创建。
- `packages/maef-runner/tests/helpers.ts` 与 `packages/maef-cli/tests/round-commands.test.ts` 中清理函数捕获删除异常后不报告，注释写“留给操作系统”。Windows进程退出不保证清理这些目录。
- `packages/maef-cli/tests/model-usage.test.ts` 创建 `maef-usage-*` 临时夹具，但本次检查未见 afterEach/afterAll/rmSync 清理。
- 部分其他测试有 afterEach 删除，残留可能来自删除失败、测试/进程中断或其他路径；本次未验证每个目录的残留原因。
- `Temp/opencode` 本次单独统计文件逻辑大小约18.46MB（其中 ctx-measure约3.46MB），不是该子目录占20GB的证据；其他 OpenCode 前缀目录与整个 Temp 未做完整体积归因。

## 限制与处置建议

全量递归体积统计因目录数量巨大，主动停止，未取得总量；不能把用户报告的20GB写成独立实测。进程信息访问受限，本次未确认这些目录是否全部无人使用。没有读取合成配置/批准正文中的秘密，也没有查询凭据。

这些目录可能由任何执行相同测试的进程产生，包括OpenCode Build和Codex此前的复跑，不能全部归因于一个Agent。

先修复测试资源关闭与finally清理、报告清理失败，统一测试根并记录本次创建目录；再在明确当前活动目录与证据保留范围后清理已结束的合成夹具。不得全删Temp或按maef前缀直接删，不得清除真实轮次、未知结果现场或仍运行的数据库。该报告不是清理授权。
