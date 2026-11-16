# B1-S1-A 文档到 SOP 权威文件映射

日期：2026-11-16。目的：一次性列出现有需求/设计材料与 SOP 权威文件的对应关系及实际缺口，不重新撰写总体规划。

## 1. SOP 权威文件（.sop/）

| SOP 文件 | 角色 | 对应现有材料 |
|---|---|---|
| `.sop/docs/constitution.md` | 宪法正文（唯一） | `docs/constitution.md`（入口引用）、`docs/requirements.md`、`docs/specification.md` |
| `.sop/docs/requirements.md` | 需求/AC 权威 | `docs/requirements.md`、`docs/acceptance.md`、`docs/tasks/B1-S1.md` |
| `.sop/docs/plan.md` | 计划 | `docs/plans/B1-team-initialization-revised.md`、`docs/B0-acceptance.md` |
| `.sop/docs/design.md` | 设计 | `docs/architecture.md`、`docs/adr/`、`docs/opencode-capabilities.md` |
| `.sop/docs/development.md` | 开发 | `BUILD_SOP.md`、`docs/development-safety.md`、`docs/EXECUTION_SOP.md` |
| `.sop/docs/validation.md` | 验证 | `docs/compatibility-tests.md`、`docs/acceptance.md` |
| `.sop/docs/regression.md` | 回归 | `docs/B0-A-review.md`、`docs/B0-B-review.md` |
| `.sop/docs/risk.md` | 风险 | `docs/security/threat-model.md`、`docs/development-safety.md` |
| `.sop/tasks.json` | 唯一工程任务账本 | `docs/tasks/B1-S1.md`、`.sop/tasks.json`（seed） |
| `.sop/project.json` / `state.json` | 项目/状态 | `docs/PROJECT_STATUS.md`、`docs/source-lock.json` |
| `.sop/core/` | 阶段手册 | `docs/EXECUTION_SOP.md`、`BUILD_SOP.md` |
| `.sop/runtime/` | SOP 运行时 | `scripts/validate-kit.py`（准备校验，非 SOP guard） |

## 2. 项目文档入口（docs/）

| 文档 | 内容 | SOP 对应 |
|---|---|---|
| `docs/constitution.md` | 宪法草案入口 | `.sop/docs/constitution.md`（唯一正文） |
| `docs/requirements.md` | 产品需求草案 | `.sop/docs/requirements.md` |
| `docs/specification.md` | 行为规约草案 | `.sop/docs/design.md`、`docs/protocols.md` |
| `docs/protocols.md` | 协议语义 | `.sop/docs/design.md`、`schemas/` |
| `docs/development-safety.md` | 风险控制 | `.sop/docs/risk.md`、`.sop/docs/validation.md` |
| `docs/team-bootstrap.md` | 团队启动 | `.sop/docs/plan.md`、`docs/EXECUTION_SOP.md` |
| `docs/EXECUTION_SOP.md` | 执行 SOP | `.sop/core/`、`.sop/docs/plan.md` |
| `docs/PROJECT_STATUS.md` | 项目状态 | `.sop/state.json`、`.sop/project.json` |
| `docs/plans/*` | 计划草案 | `.sop/docs/plan.md` |
| `docs/tasks/*` | 待实施故事说明 | `.sop/tasks.json`（登记后） |
| `docs/adr/*` | 架构决策 | `.sop/docs/design.md` |
| `docs/security/*` | 安全模型 | `.sop/docs/risk.md` |

## 3. Schemas（唯一契约来源）

根 `schemas/` 为唯一契约来源；`.sop/` 不重复 schema。`examples/` 为正例。

## 4. 实际缺口

1. SOP 阶段材料（`.sop/docs/`）多为模板初始化内容，尚未按 MAEF 实际需求填写（除 constitution 0.2 与 requirements 中的 AC 列表）。
2. `.sop/docs/design.md`、`architecture.md`、`development.md` 等仍为模板，需在 B1 设计阶段按 ADR 填充。
3. `docs/constitution.md` 为入口引用，正文在 `.sop/docs/constitution.md`（已填 0.2）。
4. `docs/requirements.md` 为 Draft，与 `.sop/docs/requirements.md` 需同步（AC-015..AC-031 已追加）。
5. `docs/specification.md` 仍引用旧 subagent 路线，需在 B1 契约审查时修订。
6. `docs/protocols.md` 为 Proposed，运行时规则未实现。
7. `schemas/project-manifest.schema.json` 的 current_mode 已修订为 simple/team（B1-00）。

## 5. 结论

现有需求/设计材料与 SOP 权威文件一一对应，但 SOP 正文多为模板，需在后续阶段逐步填充。不重新撰写总体规划。