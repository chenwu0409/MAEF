# 六条核心原则整改施工单（2026-11-25）

日期：2026-11-25。状态：**批次 A（第 1／3／4 项）与批次 B（第 6／10 项＋裁定①申请通道）已执行并登记；批次 C／D 未开始**。
本文件是施工计划，不是执行授权；**人工验收结论仍待负责人给出，助手不代签**。
批次 A 的建卡与执行记录：卡 `B1-S1-BJ`（`in_progress`／`partial`）、`B1-S1-BK`（`done`／`passed`）、`B1-S1-BL`（`done`／`passed`）；
读数见 `.sop/docs/validation.md` 同名一节，风险见 `R-FIX-134`…`R-FIX-138`。
批次 B 的建卡与执行记录：卡 `B1-S1-BM`（第 6 项）、`B1-S1-BN`（第 10 项）、`B1-S1-BO`（裁定①申请通道），
三者均为 `in_progress`／`partial`（正例判据需一轮真实轮次取证，本轮未授权）；读数见 `.sop/docs/validation.md` 同名一节，
风险见 `R-FIX-139`…`R-FIX-144`。
全程未做 Git 写入、未运行真实模型轮次、未重复真实 App 上传、未发布／部署／访问生产。

依据：负责人 2026-11-25 提出的六条核心原则；本助手与 Codex 两份独立只读评估（`docs/reviews/2026-11-25-harness-six-principles-assessment.md` 为 Codex 落盘件）。两份评估的结论已互相交叉核对，本单只收录**有仓库事实支撑**的条目。

范围：负责人 2026-11-25 决定"第 8 项 Dashboard 以后再考虑"，其余九项推进。第 8 项（F-37 多项目控制台）**不在本单**，本文不写 Dashboard 的实施内容。

---

## 0. 全局约束（适用于本单每一项）

- **批准与执行分开**：本单获批后，先按 `.sop/runtime/sop.py` 建任务卡，再逐项执行；每项的验收结论引用实际运行读数，助手不代签。
- **不扩权**：本单任何一项都不得扩大角色写面、命令面、网络面、预算或厂商调用额度。新增的能力面一律走既有授权档（`templates/rounds/standing-grants.json`）的 amendment。
- **不改既有结论**：本单不重开已关闭的卡，不改写既有验收记录，不动 F-36/F-35/F-30 的收口结论。
- **R2 生效时点**：任何改动自身写成的门禁，**只对改动之后的轮次生效**；不得据此宣称改动当轮已受约束。
- **验收判据的形式**：每项必须给出可复核的读数（退出码、文件路径、行号、负例计数），不接受"已实现""已修复"这类无读数的结论。
- **风险登记**：每项在 `.sop/docs/risk.md` 追加一条，编号续 `R-FIX-134` 起（先核对该文件当前最大编号，编号不得与既有条目冲突）。

---

## 1. Guardian 写面隔离从"可声明"变为"必生效"

### 事实
- `packages/maef-adapter-opencode/src/guardian-workspace.ts:6-16` 的检查要求：guardian 有独占验证写面、该写面在验证根之下、与 builder 写面不重叠、且 guardian 不得有 shell/network（native file-tool 模式不提供经独立验证的隔离执行器）。
- `packages/maef-cli/src/work-loop-commands.ts:477-481`：**只有当 run spec 显式声明 `guardian_verification_root` 时才调用该检查**；未声明即整段跳过。
- run-14…run-63 的全部 `build/three-role-live/*/spec/round-spec.json` **都没有声明** `guardian_verification_root`（已逐个核对）⇒ 这道检查**一次都没有执行过**。
- run-63 实例：guardian 写面 `Java/meetus-api/src/test/java/com/meetus/guardian/**`，命令面含 `verify-target.cmd`／`verify-all.cmd`（会写 `Java/meetus-api/target`）；builder 写面含 `Java/meetus-api/target` ⇒ **Claire 的 shell 命令写入 Leo 的写面这一事实成立**。

### 要做的
1. `packages/maef-cli/src/work-loop-commands.ts`：guardian 有写面时，`guardian_verification_root` **必须存在**，否则该轮配置不可用（报明确问题，不静默跳过）。声明存在时，检查**逐条执行**（现状已具备，改为不可绕过）。
2. `packages/maef-cli/src/round-materials.ts`（spec 生成处，`:309-343` 构造 spec、`:271-275` 构造三角色面）：由常设授权档派生默认验证根并写入 spec，不再依赖人工在配置里手写。
3. `templates/rounds/standing-grants.json`：为 guardian 增"独立验证根"条目（业务仓内的一个专属目录，如 `Java/meetus-api/src/test/java/com/meetus/guardian/**`），并从 builder 写面中剔除该路径。
4. **Claire 的执行器语义**（见 §11 决策 D1）：确定后按其结论调整 guardian 的命令面。

### 判据
- 负例：guardian 有写面但 spec 未声明验证根 → prepare 阶段即失败，错误信息指名缺什么。
- 负例：guardian 写面与 builder 写面重叠 → 失败。
- 正例：声明齐备且不重叠 → prepare 通过；随后用一轮真实轮次证明该检查**确实执行**（当前无任何一轮执行过）。
- `python scripts/validate-kit.py` 退出码 0；`python .sop/runtime/sop.py audit`（L0）退出码 0。

### 不做
- 不引入操作系统级隔离（`guardian-workspace.ts:1` 已明确不假装 shell 是 OS 隔离）。
- 不扩大任何角色的写面或命令面；本项只把既有规则跑起来。

### 代价与依赖
小-中。依赖 §11 决策 D1。本项是第 2 项（Skill 授权面）的前置。

---

## 2. Skill 授权面：把"规程"与"权限"分开，并给出可核验的批准通道

### 事实
- `packages/maef-cli/src/work-loop-commands.ts:767-772`：`instructionSourcesOf` 对 `kind !== "file"` 一律拒绝（理由：内容不可读、不可比对）。`kind=skill` 在类型里（`:795-803`），在批准层被拒。
- `packages/maef-cli/src/round-materials.ts:368-369`：生成器写死 `allowed_instruction_sources: "empty"`、`instruction_sources: []` ⇒ **所有真实轮次都不允许任何外部指令来源**。
- `packages/maef-adapter-opencode/src/instruction-sources.ts:1380-1432`：适配层**会**枚举并分类 skill 目录项，未批准者被归为未批准；`:2101 runtimeSkillAddress` 给出 `skill://<id>/SKILL.md` 形态。⇒ **存在"检查并拒绝"，不存在"批准并注入"**。
- 现有 `android-app-e2e` 位于全局 harness `C:\Users\<user>\.agents\skills\android-app-e2e\SKILL.md`，靠 `C:\Users\<user>\.config\opencode\AGENTS.md` 与 `F:\projects\MAEF\AGENTS.md` 的文字引用生效 ⇒ 不在 MAEF 授权面与审计面内。
- 全部 run spec 中**没有任何一轮**把 `run-app-upload-e2e.cmd` 写进角色命令面 ⇒ 2026-11-25 的 App 端真实上传不在 Leo/Claire 的受控执行链上。

### 要做的（三段分开，见 §11 决策 D2）
1. **规程段**：MAEF harness 内自管 Skill 目录（如 `skills/<name>/SKILL.md`），每个 Skill 带机器可读的头（名称、版本、适用范围：项目/流程/角色、依赖的固定命令清单）。
2. **批准段**：`instruction_sources` 增可核验的 skill 形态——携带 Skill 的**内容摘要**与**适用范围**；宿主核对"摘要＝实际字节"、"适用范围覆盖本轮角色与项目"，并在派工信封中记录 `skill_ref + 版本 + 摘要`。**批准一个 Skill ≠ 允许它做的事**：可执行动作仍由 `policy.roles.*.commands` 单独授权。
3. **执行段**：角色调用 Skill 指定的固定命令时，命令必须已在该角色的命令面内（既有 `role-permissions.ts` 整串匹配语义复用），结果关联到 run/dispatch/role/skill/命令/产物。

### 判据
- 负例：Skill 摘要与实际字节不符 → 拒绝，且不读取未批准内容以外的东西。
- 负例：Skill 的适用范围不覆盖本轮项目或角色 → 拒绝。
- 正例：一个 Skill 被批准后，其固定命令**未**进入角色命令面时仍被拒绝（规程≠权限）。
- 一轮真实轮次的证据链可从信封追到 Skill 版本与命令。

### 不做
- 不改 OpenCode 运行时；不新增 skill 协议外的 kind。
- 不把 Skill 变成绕过命令面的通道。

### 代价与依赖
中。依赖第 1 项（执行器语义）与第 4 项（固定命令可被安全重试）。

---

## 3. `android-app-e2e` 适用范围收窄，触发条件按项目/流程判定

### 事实
- `C:\Users\<user>\.config\opencode\AGENTS.md` 与 `F:\projects\MAEF\AGENTS.md` 要求"任何涉及 Android 模拟器"都加载 `android-app-e2e` 并走 `templates/rounds/helpers/run-app-upload-e2e.cmd`。
- 该命令把用例写死：`templates/rounds/helpers/run-app-upload-e2e.cmd:84` 是 `flutter test integration_test/upload_test.dart`；`:36` 的 `MEETUS_PROJECT_ROOT` 默认指向 meet-us。
- ⇒ 其他项目的 Android 测试会被路由到 meet-us 的上传用例。**这是可指出的错路由**，不只是"范围过宽"。

### 要做的
1. 全局 `AGENTS.md` 与仓库 `AGENTS.md`：触发条件从"任何涉及 Android 模拟器"改为"满足（项目 × 流程 × 角色）匹配时"，并写明不匹配时怎么办。
2. Skill 头部补"适用范围"字段（与第 2 项的规程段同一格式）：项目=meetus、流程=App 端上传、角色=builder/guardian、命令=固定命令清单。
3. Skill 正文区分两段：**通用设备能力**（模拟器二进制、AVD、JDK、启动方式、等待、清理）与**项目用例**（meet-us 的 upload_test、elder 归属、撤回步骤、落库预期）。

### 判据
- 一个非 meet-us 的 Android 任务，按新触发条件**不会**命中该 Skill。
- meet-us 的 App 端上传任务仍命中，且指向同一条固定命令。

### 不做
- 不删除该 Skill；不改变已验证过的设备参数与命令内容。

### 代价
小。

---

## 4. 固定命令硬化：重试判定、设备归属与互斥、总超时、清理结果

### 事实（`templates/rounds/helpers/run-app-upload-e2e.cmd`）
- `:88-96`：失败后只要日志含 `not found` 就整机重跑整条用例。`:91` 的 `findstr` **只**匹配这一串字，**不区分**"用例尚未执行业务动作"与"可能已经上传、只是设备断了"。⇒ 存在重复业务写入的路径（未发生，属静态风险）。
- `:137` 无条件 `adb emu kill` 杀掉任何现存实例，无归属检查 ⇒ Leo 与 Claire 抢同一设备会互相杀掉。
- `:emu_wait_gone`／`:emu_wait_device`／`:emu_wait_boot` 三个循环**都没有计数器上限**（只有 `:emu_wait_ip` 有 `TRIES GEQ 30`，`:157`）⇒ 设备真死机会无限等待。
- 全仓无任何设备/资源租约机制（grep `lease|mutex|resource_lock|互斥` 只命中 `build-control` 的"决定一次性消费"注释）。

### 要做的
1. **重试判定分级**：区分"用例未开始（安装/启动阶段失败）"与"可能已产生业务写入"。后者**先核对结果**（`check-app-upload-db.mjs` 已有只读回查），再决定是否重跑；核对不通过则按"结果未知"上报，不自动重放。
2. **设备归属与互斥**：以仓外状态目录下的独占标记记录本轮占用（与 `build-control-adapters.ts:21,241` 的"决定一次性消费"同型机制），占用期间他人不得 `emu kill`。
3. **总超时**：三个等待循环统一加截止上限，超时按"设备不可用"上报并给出已发生的阶段。
4. **清理结果**：脚本结束时明确输出"设备已释放/未能释放"，不留悬空占用。

### 判据
- 合成故障注入：设备在业务动作之后断开 ⇒ 脚本**不**自动重放，转为结果核对路径。
- 两个并发调用 ⇒ 第二个被拒或排队，且不发生 `emu kill` 互杀。
- 设备不出现 ⇒ 在有界时间内失败退出，不无限等待。

### 不做
- 不再跑一次真实上传来验证（本项用**合成故障**验证，不触发业务写入、不调厂商）。真实上传需另行授权。
- 不改 App 用例与后端接口。

### 代价与依赖
小-中。依赖第 2 项的"执行段"落地形态。

---

## 5. Build 正常模式与维护模式分离

### 事实
- `policies/build-assistant.md:33` 自述：薄入口"是受限入口，不是强制隔离……不得据此宣称 Build 已被约束在入口内"。
- `packages/maef-build-control-preview/README.md:31`：接入条件 5 明确"当前没有修改 OpenCode 全局配置，也没有阻止普通 Build 绕开本模块调用通用工具"。
- 盘点件已登记该缺口：`docs/plans/2026-11-25-framework-optimization-inventory.md:89`（O-11，未闭合）。
- 真实轮次的证据只在 `build/three-role-live/run-*/run/work-loop.db`（gitignored）⇒ 换机即失（O-9），与"Build 自己去捞"的行为互为因果。

### 要做的
1. `policies/build-assistant.md` 增两段：**正常模式**（只做需求转达、状态查看、受控操作、证据呈现）与**维护模式**（源码研究、脚本编写、框架维护），并写明进入维护模式需要一个显式的维护任务卡。
2. 程序侧给出"当前处于哪种模式"的判据并写入每次 Build 报告的抬头（**不改全局 OpenCode 配置**，不宣称 OS 级禁用）。
3. 把"读源码/扫二进制/写恢复脚本"这类动作在正常模式下列为**不作为**，并在薄入口 `maef build-control` 的能力面上体现（能做的是查看/决定/接续）。

### 判据
- 一次真实轮次的 Build 报告抬头能显示模式，且模式由程序判据决定而非自述。
- 正常模式下 Build 的动作集合可在报告里逐条对上"未做源码研究/未写临时脚本"。

### 不做
- 不修改 OpenCode 全局配置；不宣称"Build 已被强制约束"（那需要另一项授权与更强机制）。

### 代价
中。

---

## 6. Claire 的发现可结构化、可驱动下一步，并留出自出挑刺路线的表达面

### 事实
- `schemas/work-loop-report.schema.json`：`findings` 至今是**纯字符串数组**（items 为 string，maxItems 64）；`ac_refs` 只在报告级；`additionalProperties: false` ⇒ 无法表达"这条发现对应哪个 AC、什么严重度、建议什么动作、我打算用哪条不同的验证路线"。
- F-22（逐发现分类驱动后续）在 `docs/requirements/MAEF-followup-backlog.md` 里仍是"部分完成／待验证"。
- 规范侧已有边界：`policies/coding-team.json` guardian `must_do` 含"能复现才判定缺陷，没有真实问题就明确通过，不为体现作用而编造缺陷" ⇒ **"为了独立而制造缺陷"本就被禁止**，缺的是表达面不是意愿。

### 要做的
1. `schemas/work-loop-report.schema.json` 增字段（结构化发现 + 验证计划），**并按该 schema 自身声明的两版本约定升版**（`:5` 的 0.1.0/0.2.0 语义），由宿主按报告自报版本解析（不代角色写版本）。
2. 每条发现至少携带：被审版本、对应 AC、严重度、可复现证据、建议动作、状态。
3. 增"验证计划"字段：Claire 自述的攻击假设与额外验证路线（**非必填但可被宿主要求**），使"自出挑刺路线"从姿态变成可留痕项。
4. `packages/maef-orchestrator/src/service.ts` 的 `checkClosure`（`:3932`）不因本项改变判定口径（避免把"有发现"变成"不通过"）；分类只用于**驱动下一步**（返工建议、是否需要人决定）。

### 判据
- 负例：缺 `ac_refs` 或缺证据的发现被结构校验拒绝。
- 正例：一轮真实轮次的 Claire 报告能按发现逐条追到 AC 与证据。
- `python scripts/validate-kit.py` 退出码 0（负例计数上升，schema 升版与负例同步）。

### 不做
- 不把"发现数多"做成通过条件；不改变"没有真实问题就明确通过"。

### 代价与依赖
中。涉及 schema 升版 ⇒ 与第 10 项同批做，避免两次改同一份 schema。

---

## 7. 安全与 Ops 归 Claire（**不新增第四角色**）

### 事实
- 全仓无 `ops`/`oncall`/`release_manager`/运维 角色定义；角色枚举在三处固定为三（`packages/maef-orchestrator/src/types.ts:10`、`packages/maef-core/src/types.ts:13`、`schemas/coding-team-baseline.schema.json:141-145`）。
- 安全目前是**契约常量与审批类型**，不是角色：`schemas/task-contract.schema.json:215-236`（`default_deny`/`production_access`/`deploy`/`publish`/`git_push` 全为 `const:false`）、`schemas/approval.schema.json:36-42`（`architecture_exception`/`security_exception`/`future_release`）、`schemas/security-finding.schema.json` 无 `role` 字段。
- `policies/coding-team.json` guardian 已有："涉及权限、敏感数据、外部调用、依赖、迁移等风险时，在合同要求的设计节点先审查"；forbidden 含"代替负责人批准架构/安全例外和发布"。

### 要做的
1. `policies/coding-team.json` 的 guardian `must_do` 增：发布前验证、运行健康与回滚条件检查、风险按触发条件先审后验（现文本已近，改为可对照的清单式条目）。
2. 明确三方边界：**Claire**＝风险审查/发布前验证/回滚条件检查；**Leo 或受控执行器**＝实施已批准的变更；**负责人**＝批准生产权限、重大例外与发布。Claire 不得同时是生产变更执行者与自己的最终批准者。
3. 保持三角色枚举不变（不改 schema 的 role enum），因此本项**不牵动** 9 处枚举。

### 判据
- 规范文本里能逐条读出上述三方边界，且与 `coding-team-baseline.schema.json` 的结构校验一致。
- `python scripts/validate-kit.py` 退出码 0（含基线摘要锚点的重新计算与 `policies/coding-team.approval.json` 的更新流程）。

### 不做
- 不新增角色；不改任何 role enum；不授予生产/发布权限（那仍是负责人的动作，且当前一律不授予）。

### 代价与依赖
小（但触及基线资产的摘要锚点，审批记录要重出）。

---

## 9. 宿主自身的权限面（`HOST-` 规则）

### 事实
- 全仓**无** `HOST-` 前缀 AC、无 host 角色枚举、无宿主权限模型。
- 宿主权威只散在四份文档：`.sop/docs/constitution.md:37-44`（协作边界表）、`docs/host-operations.md:1`（宿主操作规范）、`docs/protocols.md:11`、`policies/build-assistant.md`。
- 代码里宿主是**驱动角色的进程**，不是角色：`packages/maef-orchestrator/src/protocol.ts:203 roleProfileOf` 等是"宿主把角色档案交给角色"，`packages/maef-orchestrator/src/contracts.ts:479` 明写"the host never writes the judgment of a role"。
- 术语漂移（Codex 指出、成立）：仓库文档里"宿主侧 Build"把助手与程序混称。

### 要做的
1. 在 `.sop/docs/requirements.md` 增 `HOST-` 前缀的验收条件：宿主能做什么、绝不能做什么（不代签验收、不写角色结论、不扩权、不做第二本账本、不读未批准内容）。
2. 增一份权威文件（如 `policies/host-role.md`），把四份现有文档里散落的宿主条款收成一处，并**统一术语**：Build＝助手（个人数字分身），宿主＝确定性程序。
3. 在 `AGENTS.md` 的入口指向该文件（与第 5 项的正常/维护模式同处一个入口改）。

### 判据
- 能从一份文件读全宿主边界；`AGENTS.md` 入口指向它。
- 四份旧文档中不再出现把 Build 称作"宿主"的自述（至少加一句术语说明）。

### 不做
- 不给宿主造 role 枚举（它不是 agent）；不写"宿主是团队第四个角色"。

### 代价
中（要动 requirements 编号空间与 constitution 交叉引用）。

---

## 10. Morgan 的方案结构化，Leo 保留细化设计

### 事实
- `schemas/work-loop-intent.schema.json` 的 `additionalProperties: false`，字段里**没有 plan/方案**；现状是方案写在 `reason` 自由文本里（`templates/rounds/morgan-led-instructions.md:3` 要求首条 reason 给出方案、拆分、验证路径）。
- ⇒ "方案是否被实现"没有机器可对照的判据，只能靠 Claire 人工读。
- 角色规范已把细化设计分给 Leo：`policies/coding-team.json` builder duty 是"承担 Designer＋Developer"，must_do 含"涉及重大设计取舍或安全边界时提交决定点"。Codex 指出"不能所有技术细节都塞给 Morgan"——**与现有基线一致**，需要的是把分工写进方案结构，不是改基线。

### 要做的
1. `schemas/work-loop-intent.schema.json` 增结构化方案字段（目标理解／任务拆分／验证路径／预期产物），**按该 schema 的版本约定升版**；宿主按自报版本解析（与第 6 项同一机制）。
2. `templates/rounds/morgan-led-instructions.md` 同步：Morgan 给**路线与拆分**，细化设计由 Leo 在派工内承担并在其报告的产物里交代；Morgan 不替 Leo 做设计。
3. 报告侧（`artifacts`）与方案侧建立可对照关系（方案里的预期产物 ↔ 报告里的实际产物）。

### 判据
- 一轮真实轮次：Morgan 的结构化方案可与 Leo 的实际产物逐项对照。
- 负例：方案缺验证路径 → 被拒。

### 不做
- 不规定方案的内容深度；不要求 Morgan 写代码级设计。

### 代价与依赖
中。与第 6 项同批（同一批 schema 升版）。

---

## 11. 负责人技术决策（2026-11-25 已裁定）

以下四项改变角色的能力面或授权面，由负责人本人裁定，助手不代决。

| 决策 | 裁定 | 落地含义 |
|---|---|---|
| **D1** Claire 的验证执行器形态 | **(b) 受限 shell 白名单** | guardian 可发命令，但命令须逐条落在负责人批准的验证命令白名单内；guardian 的文件写面仍限验证根内。**保留 Claire 自出挑刺路线的能力**（不再要求"无 shell"）。须新增一层命令分类，并在规范与风险登记中写明：这**不是**操作系统级隔离。 |
| **D2** Skill 授权面形态 | **(b) 登记并注入** | MAEF harness 内自管 Skill 目录；宿主把经摘要核对的规程文本注入角色上下文（机制同 `role_profile`）。规程来源受控、可审计。 |
| **D3** Build 正常/维护模式判据归属 | **(c) 卡上定模式 ＋ 薄入口按模式开放** | 每轮任务卡写明业务轮/维护轮，宿主从卡读取；`maef build-control` 按模式开放能力。**不改 OpenCode 全局配置**，因此 O-11 只闭合一半，本单不宣称 Build 被强制约束。 |
| **D4** Guardian 独占验证根落点 | **仓内业务仓测试目录** | 取 `Java/meetus-api/src/test/java/com/meetus/guardian`（现状写面已是该目录，只需从 builder 写面语义上排除）。证据入库、可审计；代价是 Claire 的测试产物写进业务仓。 |

裁定后各批次的依赖已解除：第 1 项按 D1(b) 实施，第 1、4 项按 D4 实施，第 2 项按 D2(b) 实施，第 5 项按 D3(c) 实施。

### 11.1 D1(b) 带来的额外约束（必须写进实现，不得省略）

`guardian-workspace.ts:16` 原本的理由是"shell 能跑项目代码就能写超出工具权限的面，拒绝这个假保证"。按 D1(b) 改为白名单后，宿主能保证的与不能保证的必须分开写：

- **能保证**：guardian 的**文件工具写面**在验证根内、且与 builder 写面不相交；guardian 的**命令**逐条在负责人批准的白名单内；guardian 的**网络**一律为空。
- **不能保证**：白名单命令的**写足迹**是负责人的声明，不是宿主验证的事实（宿主无法静态判定一个 `.cmd` 会写哪里）。固定验证命令可能写进共享构建产物目录（如 `Java/meetus-api/target`）。
- 因此白名单条目须**同时声明输出路径**（`output_paths`），该声明进账本事实，供审计；宿主校验"声明的输出路径不与 guardian 自己的写面冲突"，**不**宣称已验证。

### 11.2 原决策选项（存档，便于追溯取舍理由）

以下四项不是我能代决的（它们改变角色的能力面或授权面），其余各项的细节我按现有基线办。

**D1. Claire 的验证执行器形态（阻塞第 1 项）**
现状矛盾：`guardian-workspace.ts:16` 规定 guardian 有 shell 即拒绝；但 Claire 必须跑测试（run-63 就有 `verify-target.cmd`/`verify-all.cmd`）。选项：
 (a) **Claire 无 shell**：只读产物 + 只写验证根；由宿主固定命令执行验证，Claire 拿到的是执行结果与产物，不自己发命令。⇒ 最符合现有隔离规则，但 Claire 失去"自己设计并发起验证路线"的能力，与原则 4 的"自出挑刺"直接冲突。
 (b) **受限 shell 白名单**：guardian 可发命令，但仅限一批"只读/只写验证根"的固定验证命令，且每次发命令前由宿主核对。⇒ 保留自出挑刺路线，需新增一层命令分类。
 (c) **独立验证执行器**：guardian 的 shell 在一个经独立验证的隔离执行器里跑（真正隔离，需另立工程）。⇒ 最强，代价最大、周期最长。

**D2. Skill 授权面的形态（阻塞第 2 项）**
 (a) **只登记不注入**：MAEF 记录 Skill 的版本与摘要，派工信封携带引用，实际规程文本仍由角色自己读（全局 Skill）。⇒ 审计链有了，规程来源仍不受控。
 (b) **登记并注入**：MAEF harness 内自管 Skill 目录，宿主把**经摘要核对**的规程文本注入角色上下文（像 `role_profile` 那样）。⇒ 规程来源受控，但宿主开始承担"向角色注入文本"这一新职责。
 (c) **登记＋规程作为附件**：规程以受管文件形式挂进信封，角色按需读取（走 `read_files` 与既有读面）。⇒ 折中，注入面小，但规程进入角色上下文不再是自动的。

**D3. Build 正常/维护模式的判据归属（阻塞第 5 项）**
 (a) 判据在**薄入口**（`maef build-control` 的子命令区分模式，报告抬头写明）。⇒ 不改全局配置，但普通 Build 仍可绕开（O-11 只闭合一半）。
 (b) 判据在**任务卡**（每轮卡上写明本轮是业务轮还是维护轮，宿主从卡里读）。⇒ 宿主可判定，Build 绕不过"卡的模式"，但 Build 的**工具**仍不受限。
 (c) 二者叠加：卡上定模式，薄入口按模式开放能力。⇒ 最完整，改动面最大。

**D4. 第 1 项的验证根落点**
guardian 的独占验证根放在业务仓内（如 `Java/meetus-api/src/test/java/com/meetus/guardian/**`，现状）还是仓外（`C:/Users/Public/maef-trial/run-XX/guardian-verify/**`，仓内不留痕、换机即失）。仓内可审计但会把测试产物写进业务仓；仓外干净但证据不入库。

### 11.3 负责人 2026-11-25 第二轮三项裁定（已落地）

| 裁定 | 负责人原话／要点 | 落地含义 | 状态 |
|---|---|---|---|
| **D5** 白名单外命令的**申请通道**（裁定①） | 「复核者**可申请**超权限 shell 执行权——不应该为了限制而限制」⇒ 白名单外命令须有一条申请通道 | 白名单外命令**既不静默吞掉、也不自动放行**：复核者在报告里写一条申请（`command_requests`：`command`／`purpose` 必填，`expected_outputs` 可选）。**宿主只做三件事**：校验申请、记事件 `role.command_requested`、把申请随报告内容交给编排者与负责人。**宿主明确不做**：不运行申请的命令、不因申请写权限规则、不因申请把轮次当作已批准。**批准的路径唯一**：负责人改 `templates/rounds/standing-grants.json` 的 `roles.guardian.verification_commands`，**下一轮**生效。申请通道**只在报告 0.3.0 开放**；任务契约升版 0.3.0 并新增 `command_request_channel`，**只写给复核者** | **已落地**（卡 `B1-S1-BO`／`AC-104`，`in_progress`／`partial`）。**未闭合**：通道本身未经真实轮次观察（`R-FIX-141`）；负责人处理申请的规程（谁看、怎么批、多久回）**尚未确立** |
| **D6** 真实轮次取证的推进 | 同意推进 `B1-S1-BJ` 的真实轮次取证 | 批次 A 第 1 项的"真实轮次证明该检查确实执行"获授权推进；**批次 B 的真实轮次仍需单独授权**（本轮只同意了 BJ） | **BJ 取证获授权**（`B1-S1-BJ` 仍为 `in_progress`／`partial`）；批次 B 取证**未授权**（`R-FIX-143`） |
| **D7** 真机复跑 | 暂时无真机，以后再看 | 第 4 项（`B1-S1-BL`）在真机真模拟器上的复跑**暂缓**，不阻塞已完成的合成故障验证 | `R-FIX-136`／`R-FIX-137` **保持开放**；批次 A 第 4 项的其余读数不变 |

---

## 12. 批次与顺序（建议）

- **批次 A（地基，不扩权、不跑模型）**：第 1 项（含 D1、D4）、第 3 项、第 4 项。
  判据：使已写好的约束真正生效；第 4 项用合成故障验证，不触发业务写入。
  **状态（2026-11-25）：批次 A 已执行并登记**——第 1 项＝卡 `B1-S1-BJ`（`in_progress`／`partial`，真实轮次取证未做）、
  第 3 项＝卡 `B1-S1-BK`（`done`／`passed`）、第 4 项＝卡 `B1-S1-BL`（`done`／`passed`）。
  读数见 `.sop/docs/validation.md` 同名一节，风险见 `R-FIX-134`…`R-FIX-138`。
  **未闭合**：BJ 的"真实轮次取证"**已获授权推进**（D6）；`AC-071` 与 D1(b) 的口径冲突待负责人裁定。
- **批次 B（规程与表达面，同批改 schema）**：第 6 项 + 第 10 项（一次 schema 升版）＋裁定①的申请通道。
  **状态（2026-11-25，代码落地）**：第 6 项＝卡 `B1-S1-BM`、第 10 项＝卡 `B1-S1-BN`、裁定①申请通道＝卡 `B1-S1-BO`。
  读数见 `.sop/docs/validation.md` 同名一节，风险见 `R-FIX-139`…`R-FIX-144`；AC 见 `.sop/docs/requirements.md`
  的 `AC-102`／`AC-103`／`AC-104`。
  **批次级读数（退出码）**：`pnpm vitest run packages` **0**（84 文件／1065 通过／1 跳过）、
  `pnpm run typecheck` **0**、`pnpm run lint` **0**、`python scripts/validate-kit.py` **0**（167 负例／71 卡）、
  `python .sop/runtime/sop.py audit`（L0）**0**、`sync --stage L0` **0**、`guard`（L0）**0**。
  **状态（2026-11-25，真实轮次取证回填）**：负责人第四轮对 run-65 冻结摘要答复「可以」，**run-65 已跑完**
  （退出码 0、`state=completed`、`acceptance=not_assessed`、派发 8／报告 2／意图 3／事件 1321、厂商调用 0、Git 写入 0、
  运行器写面越界 0）。终态：**第 6 项＝`B1-S1-BM`（`done`／`passed`）**、**第 10 项＝`B1-S1-BN`（`done`／`passed`）**、
  **裁定①申请通道＝`B1-S1-BO`（维持 `in_progress`／`partial`）**。
  **未闭合**：AC-104 的正例判据在真实轮次里**未成立**——申请通道**未被走到**（两份报告 0 条 `command_requests`、
  1321 条事件 0 条 `role.command_requested`），断点是"派工信息未告知通道"＋"编排者在派工指令里禁止申请"
  （`R-FIX-145`，需负责人裁定）；`task_ref` 绑错卡导致本轮业务目标零执行（`R-FIX-146`）；
  两套宿主写面检查语义不一致（`R-FIX-147`）；plan 深度口径张力（`R-FIX-149`）；
  `AC-071` 与 D1(b) 的口径冲突**仍未裁定**（`R-FIX-138`，裁定①未改写 `AC-071` 正文）。
  批次 C／D 未开始。
- **批次 C（授权面）**：第 2 项（依赖批次 A 的执行器语义）。
- **批次 D（治理与术语）**：第 5 项（含 D3）+ 第 7 项 + 第 9 项。
- **批次 E（第五轮三项裁定落地，与本单的 A／B／C／D 并列但独立）**：裁定①申请通道写进复核者自己的角色规范、
  裁定②宿主显式指定任务卡＋准备阶段核对＋任务书声明遗留项、裁定③plan 深度不设门槛（只改 schema 措辞）。
  **状态（2026-11-25，代码落地）**：裁定①＝卡 `B1-S1-BP`（`AC-105`）、裁定②＝卡 `B1-S1-BQ`（`AC-106`）、
  裁定③＝卡 `B1-S1-BR`（`AC-107`），三张卡均为 **`in_progress`／`partial`**。
  读数见 `.sop/docs/validation.md` 同名一节，风险见 `R-FIX-150`…`R-FIX-152`；AC 见 `.sop/docs/requirements.md`
  的 `AC-105`／`AC-106`／`AC-107`。
  **批次级读数（退出码）**：`pnpm vitest run packages` **0**（84 文件／1071 通过／1 跳过）、
  `pnpm run typecheck` **0**、`pnpm run lint` **0**、`python scripts/validate-kit.py` **0**（180 负例／74 卡）、
  `python .sop/runtime/sop.py audit`（L0）**0**、`sync --stage L0` **0**、`guard`（L0）**0**。
  **未闭合**：`AC-105` 的正例需一轮真实轮次（`R-FIX-151`）；裁定②的**验收条目子集收窄**未实现（`R-FIX-150`）；
  plan 深度的口径张力（`R-FIX-149`／`R-FIX-152`）待负责人裁定；`AC-071` 与 D1(b) 的冲突仍未裁定（`R-FIX-138`）。

- **批次 F（账本增列「本轮验收集子」＋一轮真实轮次取证）**：账本新增列 `round_acceptance_ac_ids`（非空＝本轮验收集子，须 ⊆ 卡片 `ac_ids`，否则准备阶段 `task_acceptance_subset_invalid`），运行时契约投影按子集收窄（`packages/maef-orchestrator/src/project-rules.ts`，越界＝`POLICY_VIOLATION`）。
  **状态（2026-11-25）**：卡 `B1-S1-BS`（`AC-108`）／`B1-S1-BT`（真实轮次取证），均为 **`in_progress`／`partial`**。
  读数见 `.sop/docs/validation.md` 同名一节，风险见 `R-FIX-150`／`R-FIX-154`／`R-FIX-155`；AC 见 `.sop/docs/requirements.md` 的 `AC-108`。
  **run-66r2 已跑完**（退出码 0、`state=completed`、预算 16 消耗 5、5 派发全完成、报告 2、`acceptance=not_assessed`、厂商调用 0、Git 写入 0）；
  **`AC-105` 正例成立**（复核者 2 条 `command_requests`／事件 2 条 `role.command_requested`，宿主未运行未放行）、**`AC-108` 正例成立**（角色看到的卡片投影只含本轮子集）。
  **未闭合**：`recompute` 退出 3（`changes_outside_write_face`）——144 条越界**全部**在 `Java/meetus-api/target/**`，根因是该写面条目是**裸路径**（仅该路径本身）而非 `target/**`（`R-FIX-155`，需负责人一次性批准改常设授权档）；两套写面检查语义不一致（`R-FIX-147`）；摘要必须晚于执行计划（`R-FIX-154`）。
- **批次 G（校验能力固化为 CLI／申请通道外环／风险裁定分流）**：负责人 2026-11-25 的裁定原文为 G-1「重点要优化的，固化的、要重复使用的命令，那么就用CLI来实现。要检索MAEF harness里是否还有类似的命令，可以一并处理」、G-2「要做」、G-3「暂时不采纳，需要全覆盖」、G-4「要做」。
  **状态（2026-11-25，代码落地）**：G-1＝卡 `B1-S1-BU`（`AC-110`）、G-2＝卡 `B1-S1-BV`（`AC-111`）、G-4＝卡 `B1-S1-BW`（`AC-112`），三张卡均为 **`in_progress`／`partial`**；**G-3 按裁定未做**。
  读数见 `.sop/docs/validation.md` 同名一节，风险见 `R-FIX-155`…`R-FIX-157`；AC 见 `.sop/docs/requirements.md` 的 `AC-110`／`AC-111`／`AC-112`。
  **批次级读数（退出码）**：`pnpm run build` **0**、`pnpm vitest run packages` **0**（85 文件／1079 通过／1 跳过）、
  `pnpm run typecheck` **0**、`pnpm run lint` **0**、`python scripts/validate-kit.py` **0**（180 负例／79 卡／20 条分流）、
  `python .sop/runtime/sop.py audit`（L0）**0**、`sync --stage L0` **0**、`guard`（L0）**0**。
  **未闭合**：三条新命令**尚未对角色生效**（改常设授权档须负责人一次性批准，`R-FIX-156`）；写面裸路径修正未擅自改档（`R-FIX-155`）；
  负责人的**申请处理规程**未定（`R-FIX-141`）；8 条 `owner_decision` 待负责人逐条裁定。

**跨批次不变量**：每批独立走建卡→执行→读数→登记；每批单独追加 `R-FIX-*`；不合并验收；不由助手代签任何一项。

---

## 13. 本单不做的事（明确声明）

- 不跑任何真实模型轮次来"证明"约束生效（除第 1、6、10 项需要一轮真实轮次取证外，且须另行授权并按既有节奏）。
- 不重复真实 App 上传来验证重试逻辑（第 4 项用合成故障）。
- 不新增角色、不改 role enum、不扩大任何角色的写面/命令面/网络面。
- 不授予生产、发布、部署、push、生产访问；不读凭据值；不改 Git 状态。
- 不动 Dashboard（第 8 项）与 F-37 的既有规划内容。
- 不把本单的执行写成"已通过"——每项的结论以实际读数为准。
