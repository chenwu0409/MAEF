# 冻结的真实快照 fixture（run-11）

这个文件是**真实运行写出的快照**的脱敏副本，不是任何人手造的样本。

- **来源**：`.maef/work/progress.json`（run-11 真实写出），原始 sha256 `0729ffc5cdad3e9b08f8c2610330a899230b70cbd93f1c038f926be61634b0f8`，原始字节数 55401
- **写入时间**：`2026-11-19T06:05:51.136Z`；`run_id` = `run_89ccfb7e4ed64032a495460ee8ade72e`；`schema_version` = `0.2.0`
- **真实计数**：events 175、intents 1、sessions 3、dispatches 1、reports 0、pauses 1
- **为什么是 run-11 的快照**：它含**一条没有 `target_role` 的 `decision=pause` intent**（`intent.accepted` 的 `target_role` 是 `null`）。在 `R-FIX-32` 修好之前，**产品自己的解析器读它会失败**（原文「the intent 0 of the progress snapshot names no target role」）。⇒ 它正是这一轮要修的那个缺陷的**真实字节**。
- **脱敏清单**（只改字符串，**不改结构、不改计数、不改事件顺序**）：
  - `无绝对路径出现`
  - 除上述绝对路径外，**没有任何字段被删除或改写**。
- **用途**：只给测试读。**产品代码不得读它**（面板在真实运行时只读 `<项目根>/.maef/work/progress.json`）。
- **不可改**：这个文件在运行期间是**只读**的；任何角色改它都属于越界。回归测试应当断言**不变量**（无 `target_role` 的 pause 仍能读；`dispatch` 缺角色仍被拒且错误原文不变；非文本 `target_role` 仍被拒），而不是断言某一轮的绝对计数。
