# 标准启动与自动收尾接线交付

已把上一包的文档流程接进正常 CLI 启动链：**批准前自动带上 Morgan 主导任务的要求，启动前检查冻结内容，运行后自动保存汇总**。Build 的项目入口也已指向这条路线。本包不启用数字分身审批，不改 Web／Desktop 面板，不启动真实团队或模型。

## 负责人关心的实际变化

1. Build 每次读 `AGENTS.md` 就能看到标准流程，按固定 prepare 命令准备，不必再手写一套 harness。
2. prepare 把默认要求与原始需求组合，生成新的任务文件、实际配置和 spec；三份新文件放本轮框架产物的 managed 目录。原文件保留，新内容进入本轮材料摘要，**先生成再批准**，不在批准后偷偷追加提示。
3. 标准 CLI plan/run 检查默认要求是否完整、配置里的实际 task_input 是否与冻结文件逐字相同；不符在调用 runner 前拒绝，不创建团队或发提示。原人工批准、权限、预算和一次性尝试检查仍照常执行。
4. 对走索引的长任务，首条消息正文仍直接提示“先读完整任务书，首条 reason 给出方案、拆分与验证路径”；完整正文在消息引用的任务文件里。测试走真实服务消息生成路径，并比对实际发送的信封和文件，不只是检查模板存在。
5. 正常 run/resume 返回前自动保存新的 closure 汇总，答案中有内容和文件路径。失败不变成功，拒绝启动不额外生成 closure。材料摘要在收尾前变了就拒写；不使用被替换 spec 的新位置随意落文件。任务账本不会因此自动标 done，也不会签验收。

## 标准操作（OpenCode 接收后执行）

项目 `F:/projects/MAEF`，继续原普通 Build 会话。正常任务按这个顺序：

```powershell
pnpm run build
node packages/maef-cli/dist/cli.js work-loop prepare --spec <草案spec文件> --request <原始需求文本文件>
# 使用返回的 spec_file、package_digest 请求并绑定新的实际批准。
node packages/maef-cli/dist/cli.js work-loop plan --spec <返回的spec_file> --approval <新批准文件>
node packages/maef-cli/dist/cli.js work-loop run --spec <返回的spec_file> --approval <新批准文件>
```

收到 run/resume 的结果后查看 `closure.file`。无需再执行一套临时 recount、另写汇总脚本。只读查询依然可用：`work-loop report --spec <返回的spec_file>`。

prepare 不签批准、不消费运行次数、不启动进程／网络／模型、不读取凭据。重复准备或已消费尝试拒绝，不覆盖、删除或重置旧资料。I/O 失败产生的半成品会保留并拒绝重写，需要人工检查，不自动清理。

**原轮次的批准不因 prepare 自动延用**；材料摘要变化意味着需要新批准。旧 run-58 只读报告可照常查看，本包没有重跑。resume 延续已持久化的原任务，不在在途运行里注入新的任务要求。

## 改动落点与真实保证

- `templates/rounds/morgan-led-instructions.md`：每轮协作指令的唯一正文；不复制三角色底座规范。
- `packages/maef-runner/src/prepare.ts`：组合、冻结、独占创建与一致性核对。
- `packages/maef-cli/src/round-commands.ts`：标准 plan/run 检查、run/resume 自动收尾。
- `packages/maef-cli/src/cli.ts`：prepare 命令与帮助。
- `packages/maef-runner/src/report.ts`：自动保存汇总与摘要复核；继续只读账本。
- `packages/maef-orchestrator/src/service.ts`：仅在托管任务首轮摘要里带出任务自身的短提示，完整任务仍按既有索引机制传输。
- `AGENTS.md`、流程文档和输入模板：把正常操作接上上述入口。

角色规范与批准锚点仍只有原资产，字节未修改；本包没有修改原生 API、增加依赖、改消息 schema 或授予任何新工具权限。

**强制范围是标准 CLI plan/run**。底层 `work-loop start` 及导出的 runner API 仍供诊断、测试和历史兼容；这不是 OS 级禁止绕路脚本的机制。正常新团队应按 AGENTS 使用标准入口。源码单元／集成测试可使用底层原语，不因此被改写。

**程序证明要求已送达，不证明模型必然理解或遵守。** 第一条 reason 是否真的构成合格方案，需要看模型实际内容及独立复核。当前计划原文可在运行账本／现有编排决定视图里查看；全局 `morgan-plan-index.md` 的内容提取与更新仍由 Build 做，未冒充已自动化。

## 验证与未运行项

新增测试包括：冻结内容和原始请求逐字一致、旧批准不能套用新材料、重复／已消费尝试拒绝、遗漏要求或配置不一致拒绝、真实服务消息送达、编译 CLI 准备与拒绝路径、run/resume 自动汇总、拒绝不写汇总、失败不掩盖、运行期间材料变化时拒写。

所有模型回答均为合成替身，不证明真实模型遵守或节省时间。测试启动临时 CLI 和合成服务，不能写“进程启动 0”；真实 OpenCode 原生实例、Session、Provider 请求、业务数据库操作和凭据读取均未发起。没有 Git 暂存／提交／推送、发布、部署或生产操作。构建产物正常更新，旧轮次材料不改。

本次续接的是同一任务 `B1-S1-AP`，状态仍 in_progress/pending，不自签 done／验收或受托批准。后续只需在下一次已经获批的真实任务中验证使用效果；本包没有授权该次运行。

## 最终真实读数

- `pnpm run typecheck`：0。
- 定向 runner／round CLI 回归：22 文件、91 项全部通过；补首条可见提示后，针对冻结、送达、编译 CLI、自动收尾及底座不变的 15 项再次通过。
- 全量最终回归：1450 项，1431 通过、18 失败、1 跳过，退出 1。证据 `build/codex-managed-startup-final-20261123.json`。失败分布仍为 work-loop-cli 11、work-loop-fake 1、work-loop-native 6；不宣称整库无缺陷。
- 新 prepare/report/CLI 接线与新增测试的定向 eslint：0；新增首轮提示所在 service.ts 仍有上包记录的未用类型导入问题，未为了追绿清理无关代码。全局 lint 上包实测 7 个既有报错，本包不宣称全局 lint 通过。
- `validate-kit.py`：最终 0，14 schema／14 正例／125 反例拒绝／47 任务／17 必需 AC，依赖无环；runtime_tests、sop_L4 仍 NOT_RUN，human_approvals 仍 PENDING。一次中途校验因本报告尚未落盘而失败，创建报告后复核通过，未修改校验标准。
- SOP `audit --stage L2 --json`：0。起始 guard 已有风险材料、过期同步和人工复核范围变化阻塞；本包没有重绑人工复核追绿，也没有全量 verify／L4 通过声明。

## 本包源码与指令摘要

- `AGENTS.md`：`5c03f86280780a7ac3395627ea81f37f4ea3dc3b7a2c6418d87e75678bc34ca0`
- `templates/rounds/morgan-led-instructions.md`：`1e947dc5f2fb0390ad3023ae0992e6aadd168a4a548967f6bcd8251ed8ed691b`
- `packages/maef-runner/src/prepare.ts`：`a5ab49bcf340793ec6af947bcd8d171c0da2faa1abfb72fdc1712cd4b66a369b`
- `packages/maef-runner/src/report.ts`：`577241c5bde93aec2d7040f5bf376e1d3487bd143e88f6319a8497198b3567e0`
- `packages/maef-runner/src/index.ts`：`c47e57d453f227a058c77e6d59550d84e67411aac1042f4047c691d56dd361bf`
- `packages/maef-cli/src/round-commands.ts`：`31f59752334c2eed35bcdaeedc92fd7c0e975f4b74eb84a411af4560d32ad09b`
- `packages/maef-cli/src/cli.ts`：`efaee882999cb409f5c3cf7e1b597208ca2edb08848c7e800416fa66d102b335`
- `packages/maef-orchestrator/src/service.ts`：`92dfe2f9116ebaa8a93e54562d16b2e00ab298c3a7d28e5b1c5f3730a14d2b76`
- `packages/maef-runner/tests/prepare.test.ts`：`c80de85df1dec4ff39452abdf55d7632273969ed02c0dc293cb9b43d929e4bc8`
- `packages/maef-runner/tests/managed-delivery.test.ts`：`01d4f803ff7bf2c80823eb5e0dfd2c284790895de34d1e6fac7aba9ccd33ddc4`
- `packages/maef-cli/tests/managed-round.test.ts`：`2a210e5417f6ed2846d75cdee488b394a40eeaa432d28525d5c14c94a5daaf96`
