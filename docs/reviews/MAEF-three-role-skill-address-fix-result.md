# MAEF 三角色 run-02r1 根因修法实施：原生技能地址按 `id` 构造

**日期**：2026-11-18
**性质**：事实报告（**不是**验收结论，**不是**自签）
**驱动依据**：负责人在本轮会话中的书面指令「你按照你定位的原因针对性修复吧」，随后「好，你继续吧，直到把它修复好为止，确实需要我决策的，才来问我」。
**前置**：根因已由字节证据 + 安全 id 反解**双重证实**，见 `docs/reviews/MAEF-three-role-live-run-02r1-result.md` §3.5 与 `.sop/docs/risk.md` §8。
**绑定材料摘要**：`package_digest = 20680cb3c960318548fa92e638e9b668329c63699a97b8fa57132192a7d769b0`（**本轮未变**，改代码与改文档都不改摘要，已实测）。

---

## 1. 给负责人看的摘要

### 1.1 修好了什么

run-02r1 在首条提示前失败关闭的唯一原因（`[IS-08]`，3 项技能未获批准）已被**针对根因**修复：
判定层此前把原生技能的**显示名**当成原生地址里的标识符，本轮改为**按 `/api/skill` 答复里的 `id`** 构造原生地址与安装物 marker。

- **未**放宽地址匹配、**未**加白名单、**未**关闭任何检查、**未**改判定层的其它接受依据。
- 核心约束一字未动：**条目的 `path` 必须恰等于按 `id` 拼出的地址 ⇒ 该条目有地址；否则无地址 ⇒ 拒绝**。
- 三个内置技能（`id=opencode`/`report`/`browser`）的原生地址 `skill://opencode/SKILL.md` 等，在被钉住的安装物字节中**确实存在** ⇒ 修复后这一条接受依据**可达**。

### 1.2 仍然不能证明什么

- **没有重跑** `run-02r1`。修复**未经真实运行验证**；下一次真实运行**须负责人新的书面批准**（本次批准的 scope/有效期/一次性例外只覆盖已执行的那一次，新尝试账本已消费且不重置）。
- 修复只解决「地址构造错位」这一条根因。`[IS-04]` / `[IS-13]` / `[IS-15]` 本轮**未触发**，其语义**未**被本轮触及。
- **R-FIX-25**（逐条 `path` / `plugin.source` / 每文档 `path` 未持久化）**未**在本轮修：**运行时 `/api/skill` 的逐字答复原文仍未落盘**，下一轮若要一次读回仍**必须先补落盘**。
- 61→3 的原因、`/api/config` 的投影语义、用户全局配置在别的实例下是否合并、套餐扣减与上游请求总数：**仍 unknown**。

---

## 2. 根因与修法逐处对照

| # | 位置 | 修前 | 修后 |
|---|---|---|---|
| 1 | `packages/maef-adapter-opencode/src/instruction-sources.ts`（`NativeInstructionEntry`） | 接口**无 `id` 字段** | 新增**可选** `id` 字段（插件与命令的契约没有 `id`，故为可选） |
| 2 | `packages/maef-adapter-opencode/src/team-gateway.ts`（`skillEntriesOf`） | `/api/skill` 答复**读到并校验了 `id`** 却**丢弃** | **保留 `id`**，与 `name` 并列放进条目 |
| 3 | `packages/maef-adapter-opencode/src/instruction-sources.ts`（`runtimeSkillAddress` / `runtimeAddressOf`） | 按 **`name`** 造地址 `skill://<name>/SKILL.md` | 按 **`id`** 造地址；**`id` 缺失 ⇒ 不产生地址 ⇒ 拒绝**（fail-closed，不猜、不回退到名字） |
| 4 | `packages/maef-cli/src/work-loop-commands.ts`（`registrationMarkersOf`） | 按 **`name`** 造 marker | 按 **`id`** 造 marker（无 `id` 的条目回退到 `name`，该回退**不能**让任何条目通过判定：判定侧仍要求 `id`） |

**未改动**：`classifySource` 的 `runtime-embedded` 仍只是**诊断标签**，不授予任何信任；`NATIVE_COMMAND_CANDIDATES` 的三枚命令 marker（`name:"init"` 一类）是**另一套**机制，未被误伤；`safeId` 的诊断口径不变。

**改动的性质**：判定层从「按显示名猜」变成「按契约里真实存在的 `id` 读」。**判定的严格度未降低**：地址匹配仍是**逐字相等**，安装物仍须**字节持有**该地址才成立。

---

## 3. 「`id` 撞车」边缘情形：已被既有约束封住，无需额外放宽或收紧

**问题**：用户自建技能若与内置技能**同名同 `id`**（例如 `id=browser`），会不会被误当作内置技能放行？

**结论：不会。** 接受仍要求**同一时刻**满足三件事：

1. 条目的 `path` **恰等于**按 `id` 拼出的地址 `skill://<id>/SKILL.md`（逐字相等）；
2. 被钉住的安装物**字节真的持有**该地址；
3. 没有任何其它条件可以替代上面两条。

用户技能住在**用户目录**（磁盘路径），其 `path` 与 `skill://<id>/SKILL.md` **逐字不等** ⇒ **无地址 ⇒ 拒绝**，即便它的 `id` 与内置技能完全相同、即便安装物字节里确实存在那个地址。

因此本轮**没有**新增白名单、**没有**新增黑名单、**没有**放宽相等要求；该边缘情形由既有约束**自然封住**。本轮已补一条**专门用例**把它钉住（§4 反例 3）。

**残余**：`id` 本身是**运行时给的**字符串，本轮**未**校验其形状（小写 slug）。形状不合 ⇒ 地址拼出来在安装物字节里**不存在** ⇒ 该条目被拒 ⇒ **fail-closed**，不构成放行面。

---

## 4. 忠实反例与正例（合成，无原生实例）

| # | 场景 | 期望 | 落点 |
|---|---|---|---|
| 正例 1 | `id=browser` / `name=Browser` / `path=skill://browser/SKILL.md`，安装物持有 `skill://browser/SKILL.md` | **接受** | `packages/maef-adapter-opencode/tests/instruction-attribution.test.ts`（改写后的「accepts a skill whose registration the pinned installation holds」，显示名 ≠ `id`） |
| 正例 2 | 同上，端到端（替身原生服务 + 真实 CLI 入口） | **接受**（运行完成） | `tests/integration/work-loop-cli.test.ts`（新增「accepts a skill whose name differs from the identifier of the registration」） |
| 反例 1 | `id=opencode` / `name=OpenCode` / `path=skill://OpenCode/SKILL.md`（**地址按显示名拼**），安装物也持有该显示名版地址 | **拒绝** | `instruction-attribution.test.ts`（新增「refuses a skill whose place is the address of its name」） |
| 反例 2 | `id=browser` / `name=Browser` / `path=/home/user/.config/opencode/skills/browser/SKILL.md`（**`id` 撞车但住在用户目录**），安装物持有 `skill://browser/SKILL.md` | **拒绝**（`category=unapproved`） | `instruction-attribution.test.ts`（新增「refuses a skill of the same identifier that lives somewhere else」） |
| 反例 3 | 条目**不命名 `id`**，`path` 却恰是 `skill://browser/SKILL.md`，安装物持有该地址 | **拒绝**（**不猜 `id`**） | `instruction-attribution.test.ts`（新增「refuses a skill that names no identifier」） |
| 反例 4 | `id=browser` / `path=skill://browser/SKILL.md`，安装物**不**持有该地址 | **拒绝** | `instruction-attribution.test.ts`（改写后的「refuses a skill of an address that the installation does not register」） |
| 反例 5 | `id=review` / `path=/opt/opencode/bin/skills/review/SKILL.md`（**紧邻二进制**） | **拒绝**（`category=runtime-installation`） | `instruction-attribution.test.ts`（改写后保留） |
| 反例 6 | 未钉住安装物 | **拒绝**（「安装物未被证实」） | `instruction-attribution.test.ts`（改写后保留） |
| 正例 3 | 人工按名批准的技能 | **接受** | `instruction-attribution.test.ts`（未改） |
| 正例 4 | 契约称 `source.type === "builtin"` 的插件 | **接受** | `instruction-attribution.test.ts`（未改） |

**契约层用例**：`packages/maef-adapter-opencode/tests/instruction-contract.test.ts` 改为断言 `/api/skill` 答复的 **`id` 被保留**（此前只断言 `name` 与 `path`）；「答复不命名 `id` 即拒绝」的反例**未改**。

**既有断言同步**：`packages/maef-cli/tests/instruction-sources.test.ts`（精确诊断字符串，含 `IS-08` 拒绝理由文案）与 `packages/maef-adapter-opencode/tests/instruction-policy.test.ts`（命令候选与安装物 marker）**未改即通过** ⇒ 诊断口径与命令机制**未受影响**。

---

## 5. 实测读数（真实退出码）

| 命令 | 退出码 | 读数 |
|---|---|---|
| `pnpm exec vitest run` | **0** | **50 文件 / 911 通过 / 1 跳过 / 0 失败**（修前 908 通过 ⇒ **+3**：归属层 +2、集成层 +1） |
| `pnpm run lint` | **0** | 无告警（`--max-warnings 0`） |
| `pnpm run build` | **0** | `tsc -b` 通过 |
| `pnpm run security` | **1** | 失败项**只有**依赖审计（picomatch / minimatch，**HEAD 既有**）；密钥扫描 `no obvious secret findings` —— **红项如实保持红**，未为本轮追绿 |
| `python scripts/validate-kit.py` | **0** | 13 schema / 13 正例 / 108 反例 / 17 任务卡 / 17 必需 AC；`runtime_tests`/`sop_L4` = `NOT_RUN`，`human_approvals` = `PENDING` |
| `node scripts/three-role-run-02/run-02.mjs --mode plan --approval docs/approvals/2026-11-18-run-02r1-owner-approval.json` | **0** | `package_digest` **逐字未变**（`20680cb3…769b0`）、`scope_facts` 不变；**未**启动进程、**未**开端口、**未**读凭据、**未**写文件 |

**编码卫生**：本轮改动的 6 个文件中 **U+FFFD 命中 0 处**；`.sop/tasks.json`、`.sop/docs/risk.md`、`docs/PROJECT_STATUS.md` 保持 **CRLF**，`packages/` 与 `tests/` 保持 **LF**。

---

## 6. 未运行 / 未观测（如实保留）

- **未**重跑 `run-02r1`；**未**启动原生实例、**未**创建原生 Session、**未**发模型请求、**未**读真实凭据。
- **未**改运行材料（`scripts/three-role-run-02/`）、**未**改材料包（配置 / fixture / 实例配置 / 任务正文 / 计划）、**未**改执行器、**未**改批准记录、**未**重置或删除已消费的尝试账本、**未**删改旧 run-02 的目录/证据。
- **未**做 Git 写入（**未** commit / push / stash / reset / clean）；**未**发布、**未**部署、**未**访问生产。
- **未**自签验收、**未**自签运行批准、**未**自签安全例外；release 范围**未**扩大。
- 修复**未经真实运行验证**；`R-FIX-25`（逐条观测落盘）**未**修。

---

## 7. 边界与待决

1. **修复未经验证**：下一次真实运行**须负责人新的书面批准**（本次批准的 scope=`run-02r1`、有效期至 `2026-11-19T10:00:28.898Z`、一次性限定接受 `R-FIX-01`/`R-FIX-08`/`R-FIX-04` **只覆盖已执行的那一次**；新尝试账本已消费且**不重置**）。
2. **`R-FIX-25` 仍待补**：若下一轮要一次读回逐条来源，**必须先**把 `/api/skill` 的逐字答复原文、`plugin.source`、每文档 `path` **落盘**。
3. **`R-FIX-04` 仍待答复**：`pnpm run security` 的依赖审计红项**保持红**；本轮**未**升级依赖、**未**改锁文件、**未**改门禁规则，执行器只核对记录、不代签。
4. **协作路径仍未验证**（`R-FIX-08`）：派发→成果→核查→裁决整条链路**未**经真实运行验证，修复**不**改变这一点。
5. **`R-FIX-26`**（证据 `failure=null` 但 `ok=false`）**未**修，属证据可读性问题。

---

## 8. 代码快照

见 `docs/reviews/MAEF-three-role-skill-address-fix-snapshot.json`（本轮改动的 6 个文件的 SHA-256，`package_digest` 未变，`head` 未变）。

> 注：`docs/reviews/MAEF-three-role-environment-fix-final-snapshot.json` 记录的 13 文件 SHA-256 中，有 3 个是本轮改动的源文件 ⇒ **该历史快照的对应条目已与当前工作区失配**。该文件是**上一轮的证据**，**本轮不改写**它；失配由本快照记录。
