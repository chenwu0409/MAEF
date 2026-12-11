# MAEF proposed contracts 0.1.0
Seven independent JSON Schema 2020-12 contracts. These are MAEF design proposals, not OpenCode native payloads. `$id` uses the reserved `.invalid` domain and validation is offline. Unknown properties are rejected; explicit `runtime.observed` payload is only a redacted summary and digest, never an unrestricted native object. Breaking changes require a new schema_version; reject unsupported versions rather than silently coercing fields.

Schemas validate structure, enums, formats and selected conditional requirements. They do NOT authenticate humans, enforce expiry, bind real files, prevent path traversal after symlinks, enforce uniqueness across records, authorize commands, or advance SOP tasks. The implementation must enforce those semantics; see docs/protocols.md. Example timestamps/digests and UNVERIFIED versions are fixtures only. Never copy them into live records.
# B1 控制接口补充（2026-11-16）

`control-api.schema.json` 是本段新增控制契约，请求/响应和版本均由此定义，原七份提案保留。HTTP 使用该来源执行校验与序列化；CLI 发送 `x-maef-api-version: 1.0.0`，服务拒绝不支持的显式版本，缺省按 v1 解释以保留本次已有调用兼容。每个控制响应包含 `api_version`。

初始化 body 仅允许 `mode`、`client_request_id`；注册仅允许 `root`、`name`；reconcile/resume 为空对象（无 body 等同空对象）；stop 必须包含 `store_id`、`execution_epoch` 且与认证目标相符。未批准 Origin 拒绝；非浏览器 CLI 不要求 Origin。

这是 MAEF 自有契约，不是 OpenCode 原生 API。原生数据实例身份未能验证时 Adapter 会阻塞，不能由控制接口的 Core store_id 替代。
## Status correction (2026-12-01, appended)

"Seven independent JSON Schema 2020-12 contracts" above describes the 2026-11-15 proposal baseline and is kept as history. The repository now holds **17** schemas under `schemas/`: `agent-run`, `approval`, `batch-approval`, `batch-plan`, `budget-grant`, `coding-team-baseline`, `control-api`, `event-envelope`, `handoff`, `project-manifest`, `round-spec`, `security-finding`, `task-contract`, `work-loop-envelope`, `work-loop-intent`, `work-loop-report`, `work-loop-run` — with versions 0.1.0, 0.2.0, 0.3.0, 0.6.0 and 1.0.0 (`work-loop-envelope` 0.6.0, `task-contract` 0.3.0, `work-loop-report` 0.3.0, `coding-team-baseline` 0.2.0, `batch-plan` / `batch-approval` 1.0.0; `work-loop-intent` and `work-loop-report` carry no `schema_version` const yet). The runtime semantics of these contracts are recorded in `.sop/docs/design.md`; what they do **not** cover is written in `docs/protocols.md`.
