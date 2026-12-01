# 接线集中修复包复核：主要修复有效，五项仍需收口

2026-11-17。结论：**暂不签发真实三角色运行，也暂不插入统一底座的代码实施；先集中完成下列五项。**

范围为 NWL 修复任务及其受影响路径。基线 `b1-dev`，HEAD `ea65e43` 加工作区；快照见同目录 `MAEF-native-work-loop-adapter-repair-review-snapshot.json`。本助手未修改实现、运行真实实例或模型、读取真实凭据、操作旧 native lab 9/4 账本。

## 原十项的状态

- **确认关闭：NWL-01、02、03、04、08、10。** 职责和权威schema送达、未知创建不自动重发、分页上限明确失败、尾部穿过状态页、真正只读查询和缺失创建时间不补造等原反例已修复。后续不重复列作未修。
- **仍需收口：NWL-05、06、07、09。** 具体为下面四条残留/修复引入路径，不否认各自主路径已修好。
- **新增 NWL-11：前轮漏检的既有问题。** 在原团队绑定写入代码中已经存在，本助手前轮未发现；不是本轮新增需求或执行者新引入。

## Standards 轴：四项残留

### NWL-05 / P1：假 canonical 仍可通过

真实 `providers` 配置形状与 env 插值已修好，但 `work-loop-commands.ts:483` 仍只要求 canonical 非空且不等于别名。实例目录只确认同名模型及状态，不能证明待核对配置的 canonical/package、端点和凭据引用就是实际获准的路由。

本助手用纯内存目录响应，配置 canonical=`not-a-registered-canonical`，**verifyWorkLoopScope 的所有检查仍通过**。这就是原修复任务要求拒绝的假 canonical 反例，不能以目录 active 代替 SDK 路由核验。

修复必须依据固定版本的已核实注册/配置规则和批准的公开路由信息判断；如果某项只能证明到目录存在，就如实缩小结论，不猜字段、不发一次模型请求试错。不要求新增完整审批系统或不支持的原生API。

### NWL-06 / P2：拒绝含密码地址时，密码进入错误文字

重定向拒绝和合法 origin 校验已修好。新增 `native-url.ts:60–83` 的错误却插入了完整 baseUrl；网关/端口及CLI将其继续放入异常或输出。非法地址带 userinfo 时，拒绝它的同时会把密码回显。

纯本地检查使用虚构标记，不发送网络：地址确被拒绝，**diagnosticContainsSecret=true**。这是修复引入的拒绝路径问题；保留拒绝行为，只移除/脱敏错误、details、日志中的敏感URL片段，不能通过允许 userinfo 来修。

### NWL-07 / P2：取得租约后打开失败，租约不释放

跨运行目录/进程的互斥主路径已修好。但 CLI `:702` 取得 TeamLease，`:723` 打开服务，`:734` 才进入 finally 保护。打开损坏数据库或遇到已有 owner 等异常，会跳过释放。

本助手在自建临时目录写入无效SQLite文件，调用失败后同一长驻进程再取团队租约，**canAcquireAfterFailure=false**。短命CLI退出通常会释放OS锁，但导出的宿主调用不能依赖进程退出处理异常。

取得租约后的全部初始化与运行都须受清理保护。未取得租约、部分初始化、正常结束和异常结束分别验证，不因补释放而削弱活跃互斥。

### NWL-09 / P2：项目编号校验仍在创建之后

Core、TaskPolicy等检查的前移有效，但 `project_ref` 仍只检查非空；预检的信封检查不接收它。真正格式校验仍位于 `service.start/validateStartInput`，已经在 ensureTeam 之后。

本助手用合成 fetch 响应及 `project_ref="bad/ref"` 调用入口，得到 **INVALID_INPUT，但 sessionCreates=3**。仍违反已约定的“前置失败不先创建”。须复用完整输入校验，不只补一个样例字符串黑名单。

## Spec 轴：前轮漏检 NWL-11 / P1

### ready 状态错误地阻止 conflict 落盘

`store.ts:730–733` 的逻辑是：当前为 ready，且新状态不是 ready，就直接返回。原意防止退回创建意图，却也挡住了合法的 conflict。

ensureTeam 发现 ready 绑定回读的目录/模型不符时，虽然返回 conflict，数据库却仍为 ready。随后事实又看起来正常，就能自动继续，绕过已约定“冲突不得自修”。

本助手在内存SQLite上按顺序写 ready、conflict，结果 **returnedState=ready、persistedState=ready**。应持久化冲突及证据，后续即使回读恢复正常也不能自动清除；只有明确人类恢复决定才可改变。不得为修此问题而允许 ready 随意回退 planned 或重新创建。

这条在上一轮原始 store 中已经存在，本助手前轮漏检。今后沿 NWL-11 跟踪，不改名包装为新要求。

## 实际验证

- 独立 `pnpm run build`：退出码0。
- 独立根Vitest：**522/522，35文件，退出码0**。
- 独立validate-kit：退出码0；12 schema、12正例、87负例、11任务卡、17 required AC。
- 五个额外反例均由本助手实际复现，结果见 `MAEF-native-work-loop-adapter-repair-review-evidence.json`。均为本地内存HTTP替身、自建临时/内存DB与团队锁，不连接真实OpenCode服务或provider。

本包如实说明部分测试是先改实现后补反例；没有冒称所有场景都亲自先红后绿。无需为形式回退全部代码，本次把五项新/残留行为先复现再修即可。

报告的固定SOP、security及完整verify为执行者交付，不冒称本助手逐一复跑。新增评审文件会影响后续源码指纹，不以历史门禁作为本轮最新审批或测试证据。

## 模型和预算说明

M3.1-Flash 的变更在合成资料/候选配置中，不是本包新增真实运行。框架角色与规范不可硬绑定某一型号；真实下一次运行仍须以批准的明确provider/model和费用边界冻结。

5/9应表述为宿主逻辑派发预算。不能把每次派发等同于provider实际请求或套餐扣量；回答数量、内部重试及计费口径仍须分开。此为既有证据原则的表述更正，不新增运行或代码根因。

## 底座是否插队

建议顺序保持：**本修复收口 → 独立复核 → 底座正文经负责人审定 → 唯一规范资产落地 → 真实三角色测试。**

`docs/proposals/CODING_TEAM_BASELINE-0.1-review.md` 仍是待批准正文；本次要求复核和准备prompt不自动等于批准整份规范。可以并行评审规范，不把它与这五项修复混在一个实现包，也不提前跑真实团队。

下一任务见 `../tasks/MAEF-native-work-loop-adapter-repair-closure.md`。不扩展工具负例、GUI、模型切换、上下文产品或发布范围。
