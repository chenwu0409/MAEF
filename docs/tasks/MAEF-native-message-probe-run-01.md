# 首次真实消息探针：运行候选与转交指令

状态：**PENDING，未签发、未执行**。日期：2026-11-17。
模型与费用偏好已由负责人确认；真实执行仅在负责人实际转交本文执行指令后授权。仅阅读本文、模型偏好答复或助手生成文件都不构成批准。本文是既有探针的一次运行范围，不是新任务账本或新产品需求。

## 执行位置

- 项目：`F:/projects/MAEF`，分支 `b1-dev`。
- 继续现有的 **OpenCode 普通 Build 执行会话**；不要在 MAEF-lab、B0 只读角色会话或三个产品角色会话中发送本任务。
- 执行者：OpenCode；本助手只负责规约和复核。
- 保留全部既有未提交文件；不提交、reset、clean 或覆盖他人文件。

## 一次运行的固定边界

| 项目 | 范围 |
|---|---|
| 原生版本 | 已安装 OpenCode 2.3.0；不升级或修改本体 |
| 模型 | 负责人所选 `MiniMax-M2.7-highspeed`；只允许映射到现有配置中唯一对应的 provider/model；不得凭名称猜 provider ID |
| 费用 | 仅现有套餐/免费额度；不得充值、新增付费、另用按量付费 API 或自动切换模型/provider |
| 实例 | 最多一个新建隔离原生实例；固定回环 `http://127.0.0.1:51999`；端口已占用即停止，不连占用者、不自行改端口 |
| 运行标识 | `run_id=probe-20261117-01`；`stage_id=stage-probe-20261117-01`；不得换 ID 重置预算 |
| 数据/配置/工作区 | 均在 `F:/projects/MAEF/build/native-message-probe/probe-20261117-01/`；不加载用户项目文件、全局插件或用户日常服务数据库 |
| 原生会话 | 最多 1 个专用新 Session；固定候选 ID `ses_maefprobe2026111701`；存在冲突即停止，不另创 |
| 输入消息 | 最多 2 次 prompt POST，串行；键 `msg_maef_probe_20261117_01` 与 `msg_maef_probe_20261117_02`；正文使用现有示例的两条无工具回显提示 |
| 时限 | 探针总墙钟 600000ms、单请求超时 10000ms；不延长、不循环重跑 |
| 权限 | 使用既有示例 deny-all 规则；不允许文件、shell、工具、subagent 或额外真实权限实验 |
| 保留 | 保留运行目录、账本、journal 与脱敏证据；本包不递归删除，不修改旧 native lab 及其 9/4 账本 |

**两条 prompt 不等于两次内部模型请求，也不构成 token/金额硬上限。** 模型调用可继续消耗现有套餐；如无法确认该通路不会新增付费，必须在模型请求前停止。用量不可得时记 unknown，不能写零费用。无工具回显也不能证明 deny 规则阻止真实工具执行。

## 先核对再执行，不增加一次准备修复循环

实际转交本任务后，先完成以下核对。能在授权边界内确认的常规参数由执行者填写；不再让负责人手写技术清单。

1. 只读确认目录、分支、未提交改动与已安装版本。检查端口未占用、本次 run/stage 尚未使用；现有探针账本按工具规则处理，不清空、不迁移、不改预算上限。
2. 只读取模型清单或不含秘密的元数据，确认唯一 provider/model 与现有套餐通路。不得读取、打印、复制凭据文件或把密钥写入清单/命令/证据。若隔离实例无法使用已授权的现有认证机制，报告具体阻塞；不复制用户认证目录，不打开备用付费 API。
3. 确认本机 2.3.0 的隔离启动方式：所有数据、配置、状态、缓存与数据库定位均限定本次根内，回环监听，不继承用户全局插件或危险权限。可查已验证的隔离实验启动材料，但**不运行旧 lab 脚本、不读写其预算账本**。隔离环境中敏感环境变量只采用已确认必需的机制，不输出值。
4. 现有探针 HTTP 客户端的认证能力必须与隔离服务相容。不得为了通过探针删除用户认证、修改安全策略或绕过认证。不能相容就停，并报告具体兼容问题；不在本包修应用或脚本。
5. 从 `scripts/lib/native-message-probe/example-manifest.json` 建立 `docs/tasks/MAEF-native-message-probe-run-01.manifest.json`，使用 schema 0.3.0，填入上述固定范围和核对后的精确 provider/model。只在收到负责人实际转交授权时登记 approval；依据须引用该次转交原文，不能把本文件当自批准。

若任一前提不满足，输出一个具体 BLOCKED 原因、缺失信息及已发生副作用，立即结束；不通过另建环境、改模型、补权限或更换运行 ID 绕行。前提满足即可按本包继续一次运行，不另造准备包。

## 批准登记与准确命令

负责人实际转交本任务后，`approved_by` 登记“用户（MAEF 项目负责人）”，同时保留授权原文引用；`approved_at` 绑定实际转交时间，`expires_at` 不超过该时间后 60 分钟。超期未开始不得自行续期。approval.scope 必须包含本文模型、仅现有额度、隔离实例、1 Session/2 prompt/600000ms、不得重试或自动扩围等边界。批准的 target.project_root 必须是实际规范根，target.base_url 固定为上述地址。

先填全清单再计算摘要；`approval.digest` 本身及 status 不进入摘要，不需要因为填回 digest 而反复计算。其它批准字段或目标变化后必须重新计算。

```powershell
Set-Location F:/projects/MAEF
node scripts/native-message-probe.mjs --manifest docs/tasks/MAEF-native-message-probe-run-01.manifest.json --mode dry-run --json
node scripts/native-message-probe.mjs --print-digest --manifest docs/tasks/MAEF-native-message-probe-run-01.manifest.json
# 填回 approval.digest 并核对最终范围后，才启动已核实的隔离实例。
# 只操作本包创建且身份已确认的进程；不得连接或停止日常服务。
node scripts/native-message-probe.mjs --manifest docs/tasks/MAEF-native-message-probe-run-01.manifest.json --mode execute --approved-by "用户（MAEF 项目负责人）" --project-root "F:/projects/MAEF" --timeout-ms 10000
```

本文件不提供未经核实的原生启动参数；执行者沿用固定版本已核实的启动方式，写下实际命令（敏感值不得出现在命令记录中）。`--base-url/--ledger/--run-root/--evidence` 不是现行入口，禁止使用。工具不负责启动/停止原生进程，生命周期由本次执行者负责；只停止自己启动且身份已确认的子进程，不能证明退出时记录并保留数据。

## 允许修改与禁止事项

允许：本任务 manifest、`docs/reviews/MAEF-native-message-probe-run-01-result.md`；工具固定的 `build/native-message-probe/` 出口；按固定 SOP 要求一次性追加事实/证据引用，不改变已批准正文或 release 范围、不代签人工验收。

禁止：应用、插件、测试、脚本代码；依赖安装或升级；修改 OpenCode 本体/全局配置；用户会话盘点；连接日常服务；Desktop 注册；真实工具负例；三角色任务；GUI/B2；Git 变更操作/提交/push；发布、部署、生产访问。架构/安全例外须另行人类批准。

## 完成后交回评审

交付只写一次结果：精确 provider/model 与套餐确认依据（脱敏）、版本/隔离根/自建进程、冻结清单摘要、预算预留与实际消耗、退出码和 evidence/journal 路径；按 `direct_field / composed_observation / unknown` 逐项说明实际证明的内容。失败/限额/超时/unknown 都停止，保留原消息键和证据，**不自动重试、换键、换模型或新建 Session**。

只记录真实数据，不把回显当协议归属证明，不把保存规则当权限已生效，不声称真实三角色或 B1-S1 已验收。不要改写旧缺陷，不重开已关闭项；只有具体回归才引用原 ID。本包结束后停在评审点，不自动进入下一步。
