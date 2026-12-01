# NATIVE-PAGE-01：原生分页契约最小修复

状态：**待负责人签发；本文落盘不构成执行授权**。日期：2026-11-17。

## 位置、执行者与目的

`F:/projects/MAEF`，`b1-dev`，继续现有 OpenCode 普通 Build 执行会话。不是 MAEF-lab 或只读角色会话。OpenCode 编码，本助手复核。

只修探针对 OpenCode 2.3.0 的分页请求组合，保留完整性、身份、失败关闭与预算标准。依据 `docs/reviews/MAEF-native-message-probe-run-02-review.md` 的唯一代码阻塞 NATIVE-PAGE-01。不扩展真实 WorkLoopPort、GUI 或多角色功能。

## 完整验收清单（本包一次列全）

1. **首页**：无 cursor，发送 `limit=2, order=asc`；不存在 cursor 空字符串占位。
2. **全部续页与最后的空页**：仅携带原样 opaque cursor 和支持的 limit；URL 中不得存在 order，不解码并重写 cursor，不重新开始首页。读取全部消息，不添加 type 过滤隐藏外来输入；固定 MessageListInput 没有 location，不新增目录查询参数。
3. **替身忠实**：默认在 cursor 与 order 同时出现时返回与原生相符的 400；先保留一个失败复现，再修实现。游标是不可由调用者猜测其内容的 token；在替身中保留最初的 asc 方向，不因续页省略 order 回退成 desc。不能用“替身忽略 order”让测试通过。
4. **完整请求序列测试**：至少一次首页、两次非首页分页、最后空页；断言真实 query 参数、cursor 原样传递、跨页顺序、无漏项无重复。K1/K2 分别完整读取，前一条成功才发后一条。数据少时不人为假设必定多页，应构造足够消息的合成用例。
5. **负例与旧保证不变**：续页失败/错误 cursor、重复或循环 cursor、缺输入/外来输入/提前出现 K2、错误输出/未终止、边界变化/期限耗尽，仍然不接受不完整结果、不发 K2、不重试或换键、不释放为成功。既有断言保留；与原生契约矛盾的旧断言须逐条解释更正，不能删除旧场景来凑绿色。
6. **调用方直接使用的行为明确**：在 client.listMessages 的接口或其唯一构造入口落实互斥约束，避免只修某一条调用而遗漏直接调用。不要在通用 HTTP 层偷偷删除任意参数；固定协议说明补充 cursor/order 互斥。选择一个清晰落点，不增加通用分页框架。
7. **结论不越界**：合成回放和替身通过只证明修复行为；不改写 run-02 的原始失败与证据，不把数据库补充观察转换成探针 PASS，不重开旧已关闭问题。run-02 报告将“恰好 1 次上游请求”改为证据可支持的“一次成功回答；上游总请求次数未独立核验”，保留更正记录。
8. **真实预算不变**：本包不启动任何原生实例，不创建原生 Session，不发送真实 prompt，不读凭据，不盘点用户会话，不调用上游 API，不注册 Desktop。run-01/run-02 账本和原始 evidence/journal 不改写；旧 native lab 与 9/4 账本不读写。不能以恢复原库为由自动追加一次真实运行。

## 允许文件

- `scripts/lib/native-message-probe/observe.mjs`
- `scripts/lib/native-message-probe/client.mjs`
- `scripts/lib/native-message-probe/protocol.mjs`：只补固定契约/必要接口说明
- `tests/native-message-probe/probe-tool.test.ts`
- `docs/reviews/MAEF-native-pagination-fix-result.md`：新增结果
- `docs/reviews/MAEF-native-message-probe-run-02-result.md`：上述证据措辞更正，保留历史
- 现有探针任务/场景说明与固定 SOP 要求的最小事实同步：沿用已有任务关联，不另设第二账本、不代签人工验收、不扩大 release。

通用 `http.mjs` 无需为本缺陷改变 query 序列化；应用、插件、依赖、schema 版本、全局配置、OpenCode 本体不在本包范围。保留所有既有未提交文件，不操作 Git 写入/提交/push，不发布/部署/访问生产。

## 验证与停止点

仅执行既有本地工具，不安装升级依赖：目标 Vitest（包括先失败后通过的契约反例）、脚本 ESLint、根 `pnpm run verify`、`python scripts/validate-kit.py`，固定 SOP 的 sync/audit/check/guard/verify 按实际变更完成一次。合成服务测试可使用回环监听与测试子进程，不启动原生 OpenCode，不调用模型。

报告列出验收 1–8 对应代码/测试、真实退出码、先失败后通过证据、受影响路径、未运行项；不得预填测试数量或代写独立 Guardian 结论。预算/审批/原始证据不因修复而重置。

**完成后交回本助手复核。** 不执行 run-03。分页修复获确认后，下一项直接是沿用当前环境方案的一次新批准真实探针，不再要求额外通用准备包。真实工具负例另行签发，不加入本包。
