# 业务仓常设授权档的 6 处改动（改前 / 改后逐字）

日期：2026-12-03。文件：`F:/projects/meetusmvp/meet-us/maef/standing-grants.json`（档号 `meetus-year-normalize-unify-v3`）。

**为什么改**：本轮 `meetus-004-r9` 要取 N1（计数包装命令「被调用一次、被拒绝一次」的运行时留痕）这条读数，
而原档里「厂商调用数＝0」且没有任何计数包装命令；N1 取不到。同时原档的读面没有 `maef-tools/**`，
本轮两个探针要读的那几条固定命令住在 `maef-tools/` 下，读不到就跑不了。

**谁改的**：助手代改，依据是负责人 2026-12-03 第三轮答复里对两个探针的明确批准（逐字记录在
`docs/approvals/2026-12-03-owner-replies-consolidated-round.json`）。改前副本留在
`C:/Users/<user>/AppData/Local/Temp/opencode/grant-before*.json`（三份：最初、加天花板、加读面各一份）。

**改后没有再动这个档**：本轮任务书里写明「本轮不再改这个档」。以下 6 处是本轮开跑前一次性改完的。

## 改动清单

| # | 位置 | 改前 | 改后 |
|---|---|---|---|
| 1 | `roles.builder.commands` 末尾 | 无 | `cmd /c F:/projects/MAEF/templates/rounds/helpers/vendor-call.cmd --grant F:/projects/meetusmvp/meet-us/maef/standing-grants.json --role builder --key llm-ping` |
| 2 | `roles.builder.vendor_bearing_commands` | 该键不存在 | 新增一条：`key = llm-ping`、`max_calls_per_round = 1`、`vendor_command`＝原始 curl 最小 ping（`max_tokens:1`、正文只有一个 `ping` 字样、**不带任何业务数据**） |
| 3 | `not_granted[0]` | `任何云厂商调用（ASR、LLM、报告）：本轮厂商调用数＝0` | `任何云厂商调用（ASR、LLM、报告）：本轮最多 1 次，且只经计数包装命令 cmd /c F:/projects/MAEF/templates/rounds/helpers/vendor-call.cmd --grant F:/projects/meetusmvp/meet-us/maef/standing-grants.json --role builder --key llm-ping 到达；除此之外不得有任何厂商调用` |
| 4 | `roles.builder.read` 与 `roles.guardian.read` 末尾 | 两处都只到 `Flutter/ios/**` | builder 增加 `maef-tools/**`、`maef/standing-grants.json`；guardian 增加 `maef-tools/**`；两处都再增加 `Java/meetus-api/target/maef-targeted-tests.txt`、`Java/meetus-api/target/maef-requests/digest.json`、`Java/meetus-api/target/maef-requests/search.json` |
| 5 | `ceiling.files` / `ceiling.commands` | 天花板只到 `Flutter/ios/**`、只到 `cmd /c git diff --stat` | `ceiling.files` 末尾加 `maef-tools/**`、`maef/standing-grants.json`；`ceiling.commands` 末尾加与改动 1 相同的那条计数包装命令 |
| 6 | `note_on_read_grants` | `读面必须是业务项目内的相对路径（程序只认相对路径）。` | `读面必须是业务项目内的相对路径（程序只认相对路径）。本轮新增的两行读面（maef-tools/** 与 maef/standing-grants.json）只读不写；写面仍以 roles.builder.write 与 roles.guardian.write 为准。` |

**说明两点**：

- 改动 2 里的原始 curl **不在任何命令面**（`roles.*.commands` 与 `ceiling.commands` 里都没有它）。
  它只作为「被计数包装命令执行的那条厂商命令」写进 `vendor_bearing_commands`，
  由 `templates/rounds/helpers/vendor-call.cmd` 在计数通过之后才执行。
  备料环节的核对结果：`grant_within = true`、`grant_differences = []`、`grant_outside_ceiling = []`。
- 改动 4 里的五条读面**都只读**：写面仍然只有 `roles.builder.write`（业务源码与文档）与
  `roles.guardian.write`（`Java/meetus-api/src/test/java/maef/guardian/**`）。

## 没有改的东西（明说）

- 写面没有扩大：复核者的写面仍是 `Java/meetus-api/src/test/java/maef/guardian/**`，修改者的写面仍是业务源码与文档。
- 厂商调用的次数上限只有这一次（`max_calls_per_round = 1`），且只有它经计数包装命令可达。
- 没有改数据库结构、没有改接口契约、没有改业务仓的 `.sop/**` 三件套。
- 本轮轮次**没有**提交这个文件（提交等负责人说「提交」）。

## 与本轮读数的关系

- 改动 1／2／3／5 → N1（计数包装命令「被调用一次、被拒绝一次」的运行时留痕）的前置条件。
- 改动 4 → G1（复核者拿到自己那三类用例的单独定向读数）与 A5 探针（读业务仓路径）的前置条件。
