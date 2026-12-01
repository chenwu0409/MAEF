# MAEF 多项目控制台：需求拆解与开源底座初筛

日期：2026-11-25。负责人提出六类页面，并要求先调研GitHub上可商用开源项目。本次仅查官方仓库、LICENSE和官方文档；不安装、不部署、不调用账户，不修改主干需求账本。建议待负责人评审后再由唯一账本写入者登记，不视为实施批准。

## 建议方向

做“MAEF多项目控制台”：前端展示与操作经宿主API，宿主继续负责权限、批准、运行和证据；不另建第二套Agent编排/任务权威账本。首选评估Refine Core作为管理界面框架，备选OpenChamber作为更完整的编码工作台。候选均未在本机安装或做运行兼容测试，不宣称开箱覆盖六项要求。

## 六页功能拆解

1. 项目入口：顶部项目总数/进行中/阻塞/待决定/待验收，支持时间范围和更新时间。项目卡含名称、业务简介、主要阶段、当前轮次、Morgan/Leo/Claire状态、阻塞点、下一动作和文档入口；支持搜索/筛选/归档。多项目可同时存在，不表示已经验证并行执行安全。
2. 生命周期：立项、需求、方案、开发、验证、安全、验收、交付/维护的里程碑视图；阶段显示负责人/角色、状态、判据、文档、证据、最新决定。阶段可并行/返工，不能强制线性。文档引用带版本与有效状态，缺失明确显示；不复制维护第二份正文。
3. 研发工作台：需求表和任务表用编号关联；需求→任务→轮次→派发→代码版本→测试/安全结果→交付→人工验收可追溯。角色列包含实际角色模型、活动/等待/暂停/空闲及可证明的时长；保留既有时间轴和会话报文。程序completed、Guardian approved和负责人验收三者分别显示。
4. 成本：按项目、阶段、轮次、角色（含Build）汇总墙钟/可观察活动/工具执行/等待/纠错/恢复。输入/输出/缓存Token分列，分别标模型回报值、估算或未知，附来源、覆盖率与时间。估价用有版本的价格表；订阅实际支出与按量等价值分开，不把派发数换成Token。跨项目共用Build会话只有明确归属的消息可分摊，未归属单列；同一账户套餐不能跨项目重复求和。
5. 复盘与框架优化：发现→证据→建议→评审→优先级→实施→验证效果，分MAEF机制改进/工程实践改进/业务需求。记录触发项目/轮次、根因、影响、关联旧条目、负责人决定及前后可比指标；跨项目问题归到MAEF框架需求池，业务项目仅引用，不各自复制状态。建议不自动成为已批准修改。
6. 设置：项目级三角色provider/model配置；全局默认可作候选，项目覆盖必须明确。保存显示配置版本和“下一新轮生效”，在prepare冻结；当前运行、已冻结材料不热改，旧会话历史仍显示实际绑定。无法支持的provider路线要明确标记，不因模型目录存在就承诺可运行。凭据仅后端引用，不进浏览器。Skills按全局安装目录/项目选择/角色分配/本轮实际可用或使用分别呈现；包含来源、版本或摘要、作用范围、工具权限、批准及生效轮次，禁用不能代替撤销已经发生的操作。MCP/插件作为独立能力类型展示，不与Skill混为一谈。

全局必需但第一期保持轻量：项目访问边界、可信文档打开、刷新失败/数据陈旧提示、审批与配置变更追踪、备份/导出。文档通过受限标识映射允许目录，不允许浏览器任意读取本机路径。普通看板查询不触发LLM调用；复盘生成仅在明确任务中运行，避免刷新本身消耗模型额度。

## 数据与架构

控制台 → MAEF查询/控制API → 项目注册/现有任务账本/运行库/证据/规则/模型配置。聚合索引可缓存以提速，但不能变成第二份任务状态权威。需求和方案等项目业务内容仍在业务项目；跨项目运行索引由MAEF管理；令牌与认证由服务端持有。外接观测系统也只投影现有标识，不接管派发或批准。

## GitHub候选（按官方主源初筛）

| 候选 | 定位与核实能力 | 许可证核对 | 对MAEF的判断（本次推断） |
|---|---|---|---|
| Refine Core | React管理框架，数据/认证/授权/实时更新适配能力 | 根LICENSE为MIT | 最适合按六页定制；不是现成项目管理系统，MAEF数据适配与各页面仍要开发 |
| React-admin | React/TS的REST/GraphQL管理前端 | 开源核心MIT；企业扩展不能据此一概当MIT | 管理界面的备选，与Refine择一，不同时引入 |
| OpenChamber | OpenCode工作台，项目/会话，Web与移动访问 | 根LICENSE为MIT | 更贴近编码工作台；必须避免其自动续跑与MAEF争夺编排，不自动复用其运行后端。主分支web包声明Node>=24.14、OpenCode>=2.2.4，本机旧清单Node24.13尚不满足前者；没有升级或兼容实测 |
| Plane | 项目工作项、周期、模块、文档等 | Community为AGPL-3.0，另有商业版本 | 项目管理侧较完整，但要接MAEF并处理第二账本问题。AGPL不禁止商用，修改/网络提供服务等场景需履行相应源码提供义务，不等于可直接当宽松闭源底座 |
| Vibe Kanban | 编码Agent工作区、任务与差异审查 | Apache-2.0 | 可参考交互，但官方已宣布sunsetting/社区维护，不作为本次长期底座首选 |
| Langfuse | 模型调用观测、Token与成本统计 | 核心MIT，ee等指定目录另有许可 | 后续成本观测的可选组件，不能单独覆盖六页，也不应现在为看板引入整套额外基础设施 |

商用初筛以已查看的根许可为依据，不代表已审计所有依赖、主题、商标、商业插件或某一锁定发行包。实际选择时固定版本/提交并核对所用组件，不以项目名推断整仓同一许可。

来源：

- Refine：[仓库](https://github.com/refinedev/refine)、[MIT](https://raw.githubusercontent.com/refinedev/refine/main/LICENSE)、[实时适配](https://refine.dev/core/docs/realtime/live-provider/)、[授权适配](https://refine.dev/core/docs/authorization/access-control-provider/)。
- React-admin：[仓库](https://github.com/marmelab/react-admin)、[MIT](https://raw.githubusercontent.com/marmelab/react-admin/master/LICENSE.md)。
- OpenChamber：[仓库](https://github.com/openchamber/openchamber)、[MIT](https://raw.githubusercontent.com/openchamber/openchamber/main/LICENSE)、[web包运行要求](https://raw.githubusercontent.com/openchamber/openchamber/main/packages/web/package.json)、[其自身目标续跑机制](https://raw.githubusercontent.com/openchamber/openchamber/main/packages/docs/content/docs/session-goals.mdx)。
- Plane：[仓库](https://github.com/makeplane/plane)、[许可](https://raw.githubusercontent.com/makeplane/plane/preview/LICENSE.txt)、[官方版本说明](https://github.com/makeplane/developer-docs/blob/master/docs/self-hosting/editions-and-versions.md)。
- Vibe Kanban：[仓库](https://github.com/BloopAI/vibe-kanban)、[Apache-2.0](https://raw.githubusercontent.com/BloopAI/vibe-kanban/main/LICENSE)、[官方维护转变公告](https://www.vibekanban.com/blog/shutdown)。
- Langfuse：[仓库](https://github.com/langfuse/langfuse)、[分目录许可](https://raw.githubusercontent.com/langfuse/langfuse/main/LICENSE)、[Token/成本](https://langfuse.com/docs/observability/features/token-and-cost-tracking)。

## 套餐额度

已在MiniMax官方FAQ看到公开用量API示例：国内GET https://www.minimax.cn/v1/token_plan/remains，Bearer订阅Key认证。官方CLI类型已声明5小时/周窗口的剩余比例、数量、窗口起止及倒计时；其quota解析器兼容usage_count历史语义差异，应优先核对明确剩余比例。官方说明套餐跨工具共享，文本模型受5小时与周窗口限制；旧Token Plan保留原权益。START/GO旧套餐的响应字段和账户兼容没有调用实测，不能保证接口给出所需全部窗口/重置字段。查询由后端执行并缓存，浏览器只收窄显示官方值和更新时间；缺字段标未知，不推算“精确剩余Token”。原始key、原始认证信息与敏感账户响应不进前端。

这是账户级指标，不能归为单项目独占；MAEF自身Token是任务归因数据，二者分别展示。[官方FAQ](https://platform.minimax.cn/docs/m-plan/faq)。详细接口核查见同目录 `2026-11-25-dashboard-quota-sources.md`。

## 建议实施顺序

1. 先确定页面原型和数据字段；用已有项目/轮次做只读投影，核对项目隔离，不启新业务轮。
2. 最小可用：项目卡/生命周期文档/需求任务两表/原有时间轴会话；设置先显示实际配置与下一轮配置，两者清楚分开。
3. 再接安全的设置修改与批准、MiniMax官方额度查询、成本口径。配置改动不得绕过冻结/批准机制，不能让浏览器直接写数据库。
4. 最后复盘改进闭环、成本趋势及手机适配增强。每步用真实来源验证，缺数据不画假完成率。

建议保留现有Web看板作为过渡；不同时维护两套任务账本，不先重构MAEF宿主，也不把更换控制台解释成更换Agent Team。
