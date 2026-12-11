# 开发落地说明（DD）

> 用法：先读 .sop/core/stages/03-planning.md。按项目/子系统维护，回答“改哪里、遵守哪个契约、怎么验证”，不重复完整设计或测试脚本。

## 功能到代码
| 功能/AC | 入口/页面 | 核心逻辑文件 | 数据/外部适配 | 依赖方向 |
|---|---|---|---|---|
| TODO | TODO | TODO | TODO | TODO |

TODO: 目录、分层、命名和组件复用约定；已有仓库优先引用真实路径。尚未创建标“拟建”。

## 数据与接口落点
TODO: 迁移/SQL 路径和执行顺序；内部 API 的契约/类型定义位置、鉴权和错误映射；外部接口引用 design 的规范与适配位置。UI 变更引用原型、路由和设计系统。无对应部分写原因。

## 关键实现约束
TODO: 状态转换、不变量、事务/幂等、默认值、输入边界、资源释放和日志脱敏的实现责任位置。说明哪些行为不能改变，不预写全部代码。

## 验证与未决事项
TODO: 单元/集成/入口测试位置及命令来源，AC→测试映射引用 validation；本次完成定义和影响面。尚未解决的问题标 NEEDS CLARIFICATION 并注明阻塞范围；无则明确写无。


## 2026-11-23 Build 打薄临时接续（B1-S1-AP）

实现位置 packages/maef-runner/src/report.ts、src/index.ts 与 packages/maef-cli/src/cli.ts；新增两份针对性测试。人工批准校验、角色规范、底座 schema、业务项目不改。


### 2026-11-23 标准启动与自动收尾接线

接线补齐：packages/maef-runner/src/prepare.ts、report.ts 与 packages/maef-cli/src/round-commands.ts、cli.ts；入口AGENTS和协作指令单一模板已连接。


### 2026-11-23 回归测试漂移修复（B1-S1-AQ）

只改 tests/fixtures/native-service.ts 与两份集成断言；模拟报告按收到的版本生成结构化成果和数组，原非法格式／越界保护不改。

## 2026-11-23 启动模型选择最小切片（B1-S1-AR）

按负责人本轮要求实现统一 provider/model 输入与显式授权的项目沿用。流程见 docs/plans/2026-11-23-model-choice-startup.md，事实与限制见 docs/reviews/2026-11-23-model-choice-startup-result.md。技术回归1458通过/0失败/1权限跳过，不表示真实模型验收；未授权真实运行或新增付费，未保存真实默认。任务状态以 .sop/tasks.json 为准，既有复核与安全阻塞保持。

## 2026-11-24 三角色独立模型（B1-S1-AS）

负责人明确授权 Codex 修改代码，替代上一版统一参数目标：三角色分别指定 provider/model；项目沿用须明确授权，新会话读取同一设置，旧统一记录需重新确认；配置、目录、会话回读按角色核对，任一路由凭据缺失即停。桌面快照只显示原生回读证据及核对时间；外置Web脚本仅按额外明确批准补provider/model显示。未改角色规范正文、未发真实模型请求或保存实际默认、未做Git写入；路线仍只承认既有核实表，真实界面与模型验收未运行。事实报告 docs/reviews/2026-11-24-role-model-selection-result.md，流程 docs/plans/2026-11-23-role-model-selection.md；任务状态仅在 .sop/tasks.json。既有门禁与复核阻塞不追认通过。

## 2026-11-24 Web 需求—任务—角色关联（B1-S1-AT）

按负责人明确要求执行 Web-only 切片：需求输入包、Morgan 实际分拆放行的开发任务、父子关联、逐项状态和三角色状态，只读既有运行账本；不把复核派发重复算为开发任务，不猜人工批准/验收。未结构化的历史业务条目及尚在文字计划中的分拆不虚构数量。Web新增区域在原时间轴及会话之外；五段旧读取/渲染/刷新代码逐字节保持；插件看板没有本轮改动。11项定向测试通过，真实run58 HTTP验证显示需求1/任务1/时间轴18/会话3，52700 Web进程已单独重载。方案与口径 docs/plans/2026-11-24-web-business-overview.md；交付 docs/reviews/2026-11-24-web-business-overview-result.md。无模型请求、团队重启、凭据读取、业务库写入或Git写入；未代签验收，状态以.sop/tasks.json为准。

## 2026-11-24 F-04/F-03/F-32/F-19/F-10 批次

新增故障分类、预算grant、自检计量、Guardian独立验证目录和当前知识选择；接入Adapter/宿主/CLI/runner摘要。无新增依赖、实际模型调用或凭据读取。两个相同名称的快照比较测试固定Date，解决1毫秒跨取时偶发失败，断言未降低；历史draft正文投送断言按F-10新标准改为状态目录引用。

## 2026-11-24 薄Build与派工恢复修正（B1-S1-AZ）

新增dispatch-scope.ts和只读recovery-state.ts，接入宿主/CLI/runner/report；没有新增依赖、全局模型配置或业务harness。三角色规范不变，外围Build有独立唯一规范。旧active恢复测试改为验证旧prepared消息零发送、CONFLICT；保护不降低。新标准resume测试没有注入readRunOf，以临时SQLite证明默认路径；fixture第二次时钟前进1秒避免同名证据，未放宽拒绝覆盖。
