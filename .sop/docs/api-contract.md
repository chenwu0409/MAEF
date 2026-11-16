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
