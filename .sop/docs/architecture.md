# 系统架构

> 用法：仅在 `.sop/project.json` 的 `stack` 为 `full-stack` 或显式启用 `architecture` 时使用。先画最小跨层闭环，不为了模板拆微服务。

## 系统边界与运行单元

设计提案 2026-11-16，未实现。独立 Node MAEF Core 仅回环 HTTP、拥有本地 SQLite 与初始化执行；CLI/后段 Desktop GUI 为客户端；OpenCode Server 为既有原生执行环境。源码拟在 packages/maef-core、maef-adapter-opencode、maef-cli、后段 maef-gui。完整 Interface/状态定义见 design.md。

项目注册是显式用户动作，允许合法新合成根；未注册窗口不得读取其他项目。Core 运行目录/端点可配置，身份以持久存储 ID/启动代次和原生归属分别验证，不能按当前固定端口猜测。原生侧的“归属”当前只到会话记录级：按创建前落盘的唯一会话 ID 精确回读并核对角色/目录/顶层关系；公开契约不提供持久数据实例身份，该项恒记为未证明（BR-08），不与 Core store_id、启动代次混用。

## 组件职责与调用方向

GUI/CLI→Core（验证/授权/去重/事务）→Adapter（原生协议转换）→OpenCode；Core→SQLite。调用者看 MAEF 标准结果，原生 Session 类型和认证留在 Adapter。GUI 不直接读 DB/建原生会话，CLI 不起第二套内存核心。工程任务只在 SOP，运行绑定与操作进度只在 Core。

## 环境与配置边界

开发源码在 F:/projects/MAEF；产品测试在新合成目录，临时库/端点/令牌与日常服务隔离。Core 的端点、store_id 为发现信息，token 是秘密且不得入 Git/日志/URL/模型；OpenCode 认证由受控通道使用，不复制用户 service.json。生产/staging 部署不在范围。Desktop 关闭后 Core 继续；只允许用户显式停止已核验的 Core，不停止 OpenCode 共享服务。

## 跨组件切片与验证

首段 CLI→实际回环 API→初始化逻辑→SQLite→Adapter→真实 OpenCode 顶层 Session→持久绑定→CLI 查询；后段 GUI 用同样 API/operation 验证。重启 Core 后仍能找到同一实例；并发重复不建第二组；实际副作用未知明确阻塞。Fake 用于失败窗口，不替代真实跨层测试。B0 GUI 探针只是可行性依据，不是正式产品验收。

2026-11-16 已用隔离原生运行时实测首段跨层切片（真实 CLI→HTTP→Core→SQLite→OpenCode 2.3.0）：会话 ID 落盘且互异、重复初始化不增会话、Core 与原生分别重启后按原 ID 重连、重复 ID 创建不新建记录、换数据域 404 不新建。后段 GUI 切片与独立 Guardian 复核仍未实现。
## 2026-12-01 现状校正（追加，不改写 2026-11-16 的原文）

本文件是 2026-11-16 的架构提案快照。它的两处表述已经不成立：

1. 「设计提案 2026-11-16，未实现」——此后工作流已接线，并在真实轮次跑通（run-42…run-66、meet-us 的 r4／r5）。
2. 「源码拟在 packages/maef-core、maef-adapter-opencode、maef-cli、后段 maef-gui」——今天的包结构是：`maef-core`（回环 HTTP 与本地存储）、`maef-adapter-opencode`（原生适配）、`maef-orchestrator`（工作流主体：契约、阶段规则、派工、账本）、`maef-runner`（轮次执行与写面判定）、`maef-cli`（入口）、`maef-gui`（面板）、`maef-build-control-preview`（Build 侧预览）。

**未变的边界（仍然成立）**：Core 的端点与 `store_id` 只是发现信息、token 不入 Git／日志／URL、不部署生产、Desktop 关闭后 Core 继续、原生持久数据实例身份恒记为未证明（BR-08）、GUI 不直接读 DB、不起第二套内存核心、配置文件工具的严格模式不等于操作系统沙箱。
