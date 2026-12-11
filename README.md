# MAEF implementation starter kit — 2026-11-15

> **接手这个项目，先读 [`docs/START-HERE.md`](docs/START-HERE.md)。** 那是接手入口正本：阅读顺序、文档地图、三条不变量、读者能做什么不能做什么、一次改动要落在哪几处、门禁命令。它指向另外两份正本：[`docs/roadmap.md`](docs/roadmap.md)（整体到哪儿算哪儿）与 [`docs/interfaces.md`](docs/interfaces.md)（每个接口的名字、输入、输出、失败码、幂等语义）。**不局限于某个助手**——换任何 Agent 或任何人来接手，都从这三份开始。

> **架构与流程图：** [MAEF 顶层架构与团队工作流程](docs/architecture.md)。先看此图理解宿主、Orchestrator、Builder、Guardian 和 Desktop 的关系；图中标明目标流程与已验证范围。实际研发状态见 [项目状态](docs/PROJECT_STATUS.md)，下方早期准备说明保留作历史记录。

> 2026-11-16 当前研发说明：本项目已有 Core/Adapter/CLI 实现，以下启动包文字是历史准备记录。用户已允许本助手临时接管 B1-S1-B 修复，见 [续接说明](docs/handoffs/B1-S1-B-model-switch-handoff.md) 与 [本轮修复结果](docs/reviews/B1-S1-B-takeover-result.md)。目前原生 OpenCode 数据实例身份无法通过已核验公开 API 可靠确认，Adapter 会明确阻塞，不能把 native 初始化标为通过；GUI/B2 尚未进入。

当前本地验证命令（项目目录执行）：`pnpm run verify`、`python scripts/validate-kit.py`。测试仅创建临时合成 Core/进程，不调用模型或共享 OpenCode。`node packages/maef-cli/dist/cli.js --help` 查看真实 CLI；正式 native `core start` 当前会报告身份能力缺口，不应绕过。

> **当前操作入口：** [启动与研发推进 SOP](docs/EXECUTION_SOP.md)。用户准备环境，助手只推进需求/规约与交付评估，全部 Coding 由 OpenCode 承担。主线是三个独立角色 Session、GUI 首选/Terminal 兜底；旧 subagent 配置不激活。先使用官方安装版与独立插件，不先改 OpenCode 本体。当前根目录校验清单对应此前阶段快照，不代表本轮文档更新后的全目录摘要。

> **最新方向：** 先建立最小 MAEF Bootstrap，由 Orchestrator 主角色组织 Builder（Designer+Developer）和 Guardian（测试+核心安全），我们验证协调与交付。当前方案见 [团队启动](docs/team-bootstrap.md)，未激活的只读规划配置见 `opencode/team-bootstrap/`。旧版单 Agent/假 Runtime 优先顺序已修订，当前尚未运行 OpenCode 团队。

> **当前本地项目入口：** 启动包已由用户授权复制到 `F:/projects/MAEF`，原包保留。先读 [当前状态](docs/PROJECT_STATUS.md) 和 [下一步评估清单](docs/next-steps.md)。当前允许本项目准备材料修改，尚未进入应用编码；下方“不要覆盖 F:/projects/MAEF”描述原始解压约束，不禁止本次已授权迁入。迁入后的流程以当前状态及 AGENTS.md 为准。

新增共同评审材料：[宪法](docs/constitution.md)、[产品需求](docs/requirements.md)、[行为规约](docs/specification.md)、[开发风险控制](docs/development-safety.md)。均为待审草案，当前任务卡未自动标记完成。

在本项目目录可运行：
```powershell
Set-Location -LiteralPath 'F:\projects\MAEF'
python scripts/validate-kit.py
```
此命令只验证准备材料，不执行 MAEF、OpenCode 或 SOP 门禁。源包清单见 `source-review/original-kit-SHA256SUMS.txt`；当前本地静态文件清单见根目录 `SHA256SUMS.txt`。

独立的实施准备包：BUILD_SOP、OpenCode 执行入口、7 份 JSON Schema、Phase 0–1 故事卡、9 份 Proposed ADR、安全模型、只读配置和环境检查。没有 MAEF 应用代码，没有 SOP runtime，也没有初始化或修改任何仓库。

## 先看状态
来源：Vibe SOP main 0.3.7/固定 commit；分支 0.3.4 已比较仓库资料，但两份上传文本无法从引用取回。对话草案是截断预览。详见 source-review/verification.md。OpenCode 官方 V2 文档已核实；本机二进制、SDK、认证、权限、GUI 和远程兼容性均 NOT_RUN。所有设计与 ADR 为 Proposed，所有任务 planned/pending。本包不是 SOP L4 通过结果。

## 解压后精确命令（PowerShell）
在一个新的独立目录解压 ZIP，打开该目录终端。不要解压覆盖 F:/projects/MAEF 或任何现有仓库。以下命令仅写本包内的新证据；inventory 只调用工具版本。

```powershell
python --version
python scripts/validate-kit.py
python scripts/inventory.py --output .maef/evidence/inventory-local.json
```

validate-kit 需要 Python 3.10+ 与 jsonschema 4.26.0。若缺依赖，先在解压目录建立专用环境并审阅安装（不更改全局或仓库依赖）：
```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-prep.txt
.\.venv\Scripts\python.exe scripts/validate-kit.py
```
后续命令可用该环境 python 替代 python。安装需要网络；离线未具备依赖时保持 blocked，不把未运行写为通过。本包不要求 npm/pnpm install，也不会安装 OpenCode。

按 docs/compatibility-tests.md 取得选定版本的官方 OpenAPI/config schema 快照后：
```powershell
python scripts/check-compat.py --openapi .maef/evidence/openapi.json --config-schema .maef/evidence/config-schema.json --output .maef/evidence/compatibility-local.json
python scripts/validate-config.py --schema .maef/evidence/config-schema.json --config opencode/opencode.v2.readonly.example.json
```
这些只做离线结构检查，C03–C10 的运行时步骤仍须实测。输出路径已存在时脚本拒绝覆盖，使用新文件名。记录所有缺口和负责人。

## 交给 OpenCode
先读 AGENTS.md→BUILD_SOP.md→source-review/verification.md；从 P0-001 逐故事执行。配置样例在 opencode/，默认不激活。按 opencode/README.md 在隔离副本核对版本/有效配置后，由人类选择只读 profile 并输入 opencode/START_PROMPT.md。只读 Agent 负责审阅和提出具体变更，准备脚本由人执行；未来允许写入的 builder 配置需另行审阅，不自动放宽。

## 后续初始化顺序
当前不运行 init/git/commit。负责人后续授权新项目写入后，按 docs/bootstrap-plan.md：先使用固定 SOP init 全新独立目标→保留生成规则和 runtime→逐文件合入此包故事/AC/文档→配置真实门禁→审阅建立命名基线→guard/check。先复制此包 .sop 再 init 会冲突，不要这样操作。已有仓库不能整包覆盖。

## 文件导航
- docs/START-HERE.md / docs/roadmap.md / docs/interfaces.md：接手入口、计划正本、接口协议正本（先读这三份）。
- BUILD_SOP.md / AGENTS.md：过程与执行边界。
- .sop/tasks.json / .sop/docs/：任务唯一账本、需求和计划种子。
- schemas/ / examples/：MAEF 提案契约与合成正例；假哈希和时间不作证据。
- docs/adr/ / docs/security/ / docs/protocols.md：决策、威胁与运行时语义/失败测试。
- docs/opencode-capabilities.md / docs/source-lock.json：官方能力和固定来源。
- scripts/ / templates/：本包验证、环境盘点、兼容性检查和待填矩阵。
- docs/acceptance.md / docs/phase1-handoff.md：人工验收与下一阶段门禁。

## 不可越过的边界
不修改原 SOP 文件/仓库或任何已有仓库，不实现应用，不部署、不发布、不 Git push、不访问生产。架构/安全例外必须独立人类审批；未来发布动作另需明确人工批准。本包中的审批样例不能解除当前禁令。运行准备包验证不授权 Phase 2。
