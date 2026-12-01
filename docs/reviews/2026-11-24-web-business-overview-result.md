# Web 看板需求—任务—三角色关联交付（2026-11-24）

## 结果与入口

已执行负责人本轮 Web-only 要求，并记录到需求池 F-09 和唯一任务账本 B1-S1-AT。打开 http://127.0.0.1:52700/ 刷新，新区域位于旧会话与时间轴上方：需求包数量与摘要/状态 → 所属开发任务数量、摘要/状态 → 每项 Morgan、Leo、Claire 的工作状态及会话观测。

已单独重载经过 PID、创建时间、完整命令和监听端口核对的 Web 看板，旧 PID 32328 → 新 PID 15584，仍只监听 127.0.0.1:52700。没有重启 OpenCode、Core 或 Agent 团队；没有改变原两秒刷新周期。

## 实现

- 仓库内 tools/maef-web/business-view.mjs：只读 SQLite 投影、需求包与工单父子关系、派发/回执驱动的阶段和角色状态、转义浏览器渲染器。DB 只读事务；缓存包含 DB 和 WAL 的变化；仅取 intent.accepted/report.accepted 事件。
- 外置 C:/Users/<user>/Desktop/MAEF面板/maef-live-panel.mjs：仅四处接线（模块导入、API 增 businessOverview、浏览器渲染函数、新区域），没有复制一套应用状态。
- tests/web-business/business-view.test.ts：11 项针对性测试。

所有需求和任务状态来自既有 work-loop.db 记录，本模块不写数据库、不改业务 .sop 账本、不代签审批、不让 Build 接管 Morgan 的拆分。阶段包括设计、待编码、编码、待验证、验证、受阻/暂停、待收口及团队流程完成。会话空闲/停止另列，不等同任务完成。

## 计数、关联与诚实边界

1. 需求按当前项目的实际传入需求包/轮次计数；不是从自然语言猜出独立业务条数。历史输入无稳定业务需求 ID，因此跨轮重复输入可能重复计数，页面写明；缺输入正文不算已确认需求。尚停留在 Build 聊天、尚未进入运行账本的需求不在统计里。
2. 已放行开发任务＝Morgan 接受的派工决定 + 对应 Leo assignment，绑定到同轮需求标识。Claire 复核通过明确报告引用关联回原工单，不再计一个开发任务；返工明确引用原报告才合并，不凭时序猜未知复核属于哪一项。尚在 Morgan 文本计划中、未形成可核实工单的 T1/T2 不虚构为已批准任务，方案摘要可展开查看。
3. 「宿主契约校验放行」与「人类审批」分开显示，不能把 intent.accepted 说成人类签字。「已完成」是独立复核 approved + 运行完成与总结证据，另标人工验收未核实；产品是否被负责人接受仍由负责人决定。
4. 当前角色状态指该项工作阶段；非当前轮会话显示历史，读不到显示未知，运行实例已停就明确说已停。

## 保护范围与证据

五段旧代码逐字节保持：原生会话/历史读取、buildTimeline、refresh 请求与选轮、原会话/时间轴/回执渲染、refresh/setInterval。摘要与原脚本完整备份见 build/web-business/deployment-change.json 和 maef-live-panel.before-business-view.mjs。本轮 OpenCode 插件源文件/产物无改动；插件 panel-view.ts 与上一包源快照摘要一致。

## 验证（真实读数）

- 定向 vitest：11 通过、0 失败，退出0，build/web-business-targeted.json。覆盖父子关联、设计/编码/验证、独立复核完成闸门、暂停、逐角色状态、跨项目、拒绝/错关联不计数、返工、HTML转义、常见敏感字面量隐藏、真实SQLite只读前后字节一致、缓存刷新。
- 新模块/测试 eslint 退出0；外置脚本 node --check 退出0；实际生成的浏览器脚本 node --check 退出0。
- 临时 52710 端口启动真实页面、只读真实 run-58，验证需求1/任务1、三角色、旧时间轴/会话/provider-model存在；只停止自建测试进程。证据 build/web-business/live-readonly-smoke.json。
- 正式 52700 重载后 HTTP 200，run-58 返回需求1/任务1、时间轴18、会话3，证据 live-panel-reload.json。
- 取正式页面脚本和实际API数据，在受控DOM替身内运行页面 refresh：业务区与原会话区均正确生成，轮询仍2000ms。证据 live-client-render-smoke.json。这不是浏览器像素/布局目视验收。
- validate-kit 退出0（14 schema/14正例/125反例/51卡/17必需AC）；audit L2退出0。guard L2退出1（risk既有未就绪、同步过期及requirements/design范围变化），未代签重绑来追绿。
- 本包未重跑整库回归或依赖审计：只新增独立Web读模型/渲染，不改运行核心和插件，采用定向行为、真实账本、实际页面脚本验证；不把上一包整库绿当成本包绿，不宣称全局门禁全绿。

## 未做

未启动真实任务、未请求模型、未读真实凭据、未写业务仓库或运行数据库，未做Git暂存/提交/push，未发布、部署或访问生产。负责人目视验收仍 pending；B1-S1-AT保持in_progress/pending，release必需列表未扩。

使用口径与步骤见 docs/plans/2026-11-24-web-business-overview.md。新增模块由外置Web脚本从MAEF目录导入；移动MAEF工具目录时须一起更新导入路径，这是已有脚本固定仓库根的同一约束。
