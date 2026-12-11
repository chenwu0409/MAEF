# API 契约

> 用法：full-stack 项目必填。OpenAPI、类型定义或协议文件是字段唯一来源；本文件记录决策和验证位置，不复制整份契约。

## 契约唯一来源

根 schemas/ 为唯一契约正文，已有七契约是未发布提案。新增注册/初始化/查询/恢复/健康/停止的控制契约由获授权执行者在该目录编写；生成类型/分发产物不得手改。语义以 design.md 为准，CLI/HTTP 共同校验，不维护各自字段副本。当前已有 scripts/validate-kit.py 只证明准备契约，正式控制契约测试在实施时补齐。

## 接口清单与错误模型

拟议 MAEF 本地控制 API：GET /v1/info；POST /v1/projects；POST /v1/projects/{project_id}/initializations；GET /v1/projects/{project_id}/initializations/{operation_id}；POST 同操作路径下的 reconcile/resume；POST /v1/stop。它们是待实现的自有 API，不是 OpenCode 现成路由。

控制契约根文件 `schemas/control-api.schema.json` 当前 `api_version` 为 `1.1.0`（相对 1.0.0 的变化：会话绑定证据字段与 `datastoreIdentity`）。步骤返回 `nativeSessionId`（创建前落盘、原生回读的查找键），会话返回 `bindingStatus`（`verified`/`unverified`）、`nativeProjectId`、`nativeCreatedAt`；`GET /v1/info` 的 `adapter` 返回 `datastoreIdentity`，其 `status` 当前恒为 `unproven`（BR-08：公开契约不提供持久数据实例身份，不以 URL/PID/版本/project id/会话 ID 派生）。`datastoreIdentity` 只允许 `unproven`，避免接口暗示可换取身份证明。

统一请求/响应包含支持版本、项目/operation 标识；初始化含 mode、client_request_id。错误至少为输入/版本错误、未认证/越权、CONFLICT、MODE_CONFLICT、BINDING_MISMATCH、CAPABILITY_UNAVAILABLE、VERSION_MISMATCH、RECONCILIATION_REQUIRED。同步接受/返回已有结果可为 200，创建登记 201，在途 202，输入 400，认证/权限 401/403，不存在 404，冲突或需对账 409，原生不可用 503；具体 HTTP 编码在根控制 Schema 中落实并一致测试。

不暴露无限制列表、任意文件读取、任意 URL 代理或模型执行接口。响应只含本项目操作/绑定及脱敏错误，不返回令牌、认证头、原生对话或任意堆栈。初段不需要分页/排序接口，明确不适用。

## 鉴权与幂等

本地回环与独立 Core token 共同校验，不凭 localhost/CORS 自动授权。令牌存在当前用户受限的运行文件，不写业务 DB/仓库；发现文件不含明文秘密。GUI 后段通过受限主进程桥接，不把 token 交给模型/renderer 存储。启动/退出/轮换策略和失效测试由实现验证，错误身份拒绝，不读取其他项目。

请求键作用域是项目，不把 mode 放进键以逃避同 key 异内容冲突。不同 key 同项目已有活动实例也返回原操作；partial/unknown 不释放唯一名额。查询可有界重试；创建未知绝不自动重发，未知步骤只能按已落盘会话 ID 精确回读收敛（存在且约束一致才算确认，404/异常/不符继续待对账）。相关唯一约束/步骤 intent 见 design.md 和 data-migrations.md。

## 兼容性与契约测试

不支持版本/未知字段拒绝；未发布草案的变化记录来源并同步例子/类型/测试，不假装已迁移历史部署。计划测试位置为各包 tests 和 tests/integration；实际 package scripts 在有代码后配置，当前没有真实产品命令。需测错误认证、跨项目、冲突、并发、未知创建窗口；真实 OpenCode 创建/查询验证不得仅用 Mock 取代。日常共享服务不做破坏性故障注入。

## 2026-12-01 接口协议正本（B1-S1-CV）

本文件记录**决策与验证位置**；**每个接口的可读说明书**在 `docs/interfaces.md`（2026-12-01 新增）。

分工：**字段的唯一来源仍是根 `schemas/` 的契约文件与代码**；`docs/interfaces.md` **不复制字段清单**，只写每个接口的名字、输入参数、输出参数、失败与拒收码、幂等与重试语义、实现位置、覆盖测试与已有的真实轮次读数，并指向唯一的字段来源。本文件上面的「接口清单与错误模型」一节写的是**决策**（鉴权、幂等键作用域、错误码集合、兼容策略）；两者不冲突：**决策在这里，可调用的说明书在 `docs/interfaces.md`**。

**防漂移**：仓库里有机械检查 `packages/maef-orchestrator/tests/interface-drift.test.ts`——① 控制 API 的每条路由、核心宿主的每个公开方法、编排服务的每个公开方法、会话端口与会话适配器的每个方法、根目录的每份契约，都必须在 `docs/interfaces.md` 里被点名；② 提示词与角色规范正文**不得写死接口的数值上限**，只能引用契约；③ 正本里引用的数值与代码常量一致。

**两份正本不在固定门禁的受检文档清单里**（文字类状态与账本的一致性没有机器检查），已如实登记为 R-FIX-249。

## 2026-12-01 接手入口正本（B1-S1-CW）

本文件记录**决策与验证位置**；**接手入口正本**在 `docs/START-HERE.md`（2026-12-01 新增），它与 `docs/interfaces.md`（接口协议正本）一起构成接手者的第一读。

分工不变：**字段的唯一来源仍是根 `schemas/` 的契约文件与代码**。`docs/START-HERE.md` **不写任何接口的数值上限**，只写**规则的位置与名字**——这与 `docs/interfaces.md` 的分工一致：接口的说明书在 `docs/interfaces.md`，入口文件只说「接口规则只写一次，提示词只引用」，并指向正本与契约。

**防漂移**：`tests/project/entry-docs.test.ts` 断言入口文件**不含**任何接口数值上限（4000／5200／20000／80638／508009），且入口地图里每条路径都存在、`docs/` 下每份顶层文档与每个目录都在地图里、两个顶层入口的指针未被覆盖。

**三份正本都不在固定门禁的受检文档清单里**（文字类状态与账本的一致性没有机器检查），已如实登记为 R-FIX-250（与 R-FIX-249 合并考虑同一批处理）。

## 2026-12-01 正本与账本同代对账（B1-S1-CX）

本文件记录**决策与验证位置**。本轮新增的**同代对账检查**（`tests/project/canonical-sync.test.ts`）与**入口正本**（`docs/START-HERE.md` 第十节）共同保证：接口协议正本 `docs/interfaces.md` 与账本 `.sop/tasks.json` 在**同一代**。

**分工不变**：字段的唯一来源仍是根 `schemas/` 的契约文件与代码。入口文件与同代对账检查**都不写任何接口的数值上限**，只比对**指纹与事实**——指纹是 sha256，不是接口规则。

**新增的两处比对**：① 入口文件记录的三份指纹（`.sop/tasks.json`／`docs/roadmap.md`／`docs/interfaces.md`）与仓库当前状态一致；② 计划正本里每个阶段声明的卡数 == 它列出的卡数，且账本每张卡在正本里恰好出现一次。接口正本若被改动而入口未更新，接手者拿到的入口就是过期的——这正是要判失败的情形。

**仍未纳入固定门禁受检清单的部分**（正本里的文字类内容），已如实登记为 R-FIX-251（等负责人裁定）。
