# run-02：隔离模型配置与一次真实消息验证计划

状态：**待负责人批准，未执行**。2026-11-17。

## 目的和执行位置

补齐 run-01 暴露的隔离环境模型路由前提，保持模型变量不变，取得完整助手输出证据。项目 `F:/projects/MAEF`，分支 `b1-dev`；继续现有 **OpenCode 普通 Build 执行会话**，由 OpenCode 执行。不是 MAEF-lab、只读角色会话或产品 Orchestrator 会话。

负责人实际转交本计划的执行指令，才构成下述新预算、最小配置及凭据环境注入的批准。本文落盘本身不是批准。

## 固定选择，无需重新询问已经决定的项目

- provider：`minimax-cn-coding-plan`；model：`MiniMax-M2.7-highspeed`；套餐通路：**START**，沿用前轮指定。
- 仅现有套餐/免费额度，不新增付费，不启用额外 Credits、余额按量通路或备用付费接口。配置目录 cost=0 不作为计费证明；套餐范围不能确认时，在请求模型前停。
- `run_id=probe-20261117-02`，`stage_id=stage-probe-20261117-02`，Session 候选 `ses_maefprobe2026111702`；消息键 `msg_maef_probe_20261117_02_01`、`msg_maef_probe_20261117_02_02`。发生冲突即停，不换 ID。
- 回环固定 `http://127.0.0.1:51999`；最多启动一个新隔离实例。端口占用即停，不连接占用者。
- 新增预算：最多 **1 Session、2 次串行 prompt POST、600000ms 探针墙钟**；单请求 10000ms，保持不变。实例从启动到退出不超过 15 分钟，其中预检不超过 5 分钟。无自动重试、无备用模型、无第二个实例。
- run 根：`build/native-message-probe/probe-20261117-02/`；数据、配置、缓存、状态、DB 与会话工作区均在该根内。保留产物，不递归删除。
- 原 stage 的消耗和旧 native lab 9/4 记录保持原样；只使用现有探针账本机制登记新批准 stage，不人为改写账本或补额度。

## 阶段 A：同一包内先落实配置与前置条件

1. 核对版本 2.3.0、工作区、端口、实例隔离；保留全部未提交文件。依 `../reviews/MAEF-native-message-probe-run-01-review.md` 一次性更正本次报告的凭据、通路、临时密码与证据表述，保留历史原文和偏差，不追认过去授权。不由此扩展应用修复。
2. 在**本次隔离 config 目录内**写最小 provider/model 定义。按固定版本官方 schema/已核对的非秘密定义确认字段、协议和套餐端点；只含此次 provider 和 model，不复制用户全局配置、插件或认证文件，不修改本体内置目录。
3. 配置的密钥只能引用 `{env:MINIMAX_API_KEY_STARTER}`。负责人批准本计划后，启动器才可将现有用户作用域的该变量读入内存并注入子进程；不得打印、比对用户配置密钥、写临时文件、写命令参数或证据。此项是明确限定的凭据处理授权，不再使用“处理但没读取”的矛盾表述。不存在就停，不转 GO。
4. 子进程环境用白名单，排除通用 `MINIMAX_API_KEY`、GO 等备用凭据和非必需配置；服务 Basic 密码运行时生成，只经进程环境传给自建实例和探针。不得落盘。报告只记变量名和来源，不记值、值摘要或密钥长度。
5. 最小配置没有“强制激活已退役模型”的保证；不得修改内置 deprecated 标记、绕过服务端拒绝或引入不明 endpoint。只验证正常自定义模型配置是否恢复既有路由。
6. 记录不含秘密的最小配置 SHA256；建立独立 `docs/tasks/MAEF-native-message-probe-run-02.manifest.json`，schema 0.3.0，approval.scope 引用本计划并绑定该配置摘要、精确 provider/model、START 变量来源与新预算。不得向严格 schema 塞未支持的字段。批准登记绑定实际用户转交原文与时间，有效期最多 60 分钟；摘要冻结后才能启动实例。
7. 同一新实例中先查认证与元数据：`GET /api/info`；按固定 SDK 的 location 参数查询本次工作区的 `GET /api/model`，必要时 `GET /api/provider`。最多 3 次 GET，不创建 Session、不发送 prompt、不直接试探 provider；只提取版本/目标 provider/model/状态等必要字段，响应可能含秘密时不原样输出或落盘。
8. 确认有效目录中该 provider/model 确实存在、未被 deprecated 过滤且位置匹配。目录不存在、模型仍不可用、认证失败、套餐通路不明、读取错误或超时都停止；不消耗 Session 预算，不现场换模型或加一次试调用。

本地目录通过只能证明本地路由前提，不证明 provider 认证、套餐额度或模型可推理。以上 A 与 B 在同一个批准包内串行完成；前提全部满足可继续 B，不再产出一层准备包请求重复批准。

## 阶段 B：只执行一次既有探针

先用既有 dry-run 和摘要命令确认冻结清单；然后在同一自建实例上执行：

```powershell
Set-Location F:/projects/MAEF
node scripts/native-message-probe.mjs --manifest docs/tasks/MAEF-native-message-probe-run-02.manifest.json --mode dry-run --json
node scripts/native-message-probe.mjs --print-digest --manifest docs/tasks/MAEF-native-message-probe-run-02.manifest.json
node scripts/native-message-probe.mjs --manifest docs/tasks/MAEF-native-message-probe-run-02.manifest.json --mode execute --approved-by "用户（MAEF 项目负责人）" --project-root "F:/projects/MAEF" --timeout-ms 10000
```

沿用既有两条无工具回显正文与 deny-all 规则；第一条完整成功才发第二条。模型不可用、权限请求、工具动作、429、超时、ACK/回读/分页不一致等失败或未知状态立即停，保留原键，不重发、不换 provider、不延长时限。只停止自己启动且身份确认的进程，记录退出和端口释放；无法确认就记录残留，不误杀其它进程。

## 修改范围与禁止事项

允许：本次隔离配置及运行产物、run-02 manifest、新 `docs/reviews/MAEF-native-message-probe-run-02-result.md`；更正 run-01 与 Basic 交付报告的上述记录；固定 SOP 要求的一次事实同步。最终报告保存批准来源、配置摘要、最小目录预检、探针证据和停止记录，不改 release 范围或代签人类验收。

禁止：应用/插件/测试/脚本代码、依赖安装升级、OpenCode 本体或全局配置、用户配置密钥字段、日常服务/会话盘点、GUI 注册、真实工具负例、三角色任务、Git 写入/提交/push、发布/部署/生产访问。需要改变模型、通路、预算、脚本或安全边界时停止，交由负责人决定；不自行签发例外。

## 验收与下一阶段

成功须有：冻结配置与有效目录匹配；1 Session 和两个输入的精确身份/正文回读；完整有序助手输出、终止理由及前后执行边界；没有其它输入；未请求工具；预算与真实用量观测如实记录。各项按直接字段、组合观测、未知分类。

失败同样是有效交付，但不记 PASS。保留具体失败位置与已有错误分类；没有网络/计费审计不能用 tokens/cost=0 宣称直接证明零请求或零扣费。无工具回显不证明 deny 规则实拦工具。

运行结束停在评审点；原生真实消息验证通过后再签发实际 WorkLoopPort 适配与三独立角色只读闭环，随后才签发低风险 MAEF 源码任务。本包不自动进入后两步。
