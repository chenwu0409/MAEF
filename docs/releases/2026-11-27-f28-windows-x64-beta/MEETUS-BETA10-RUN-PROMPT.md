# beta.10 真跑 prompt（给 meet-us 会话里的 agent 用）

日期：2026-11-30 ｜ 性质：**交付物**（一段可直接粘贴到 meet-us 项目会话里的文字）。助手不代跑、不代签、不代批；**这一轮由 meet-us 项目的 agent 跑**，MAEF 那边只改 harness。

---

## 给负责人的使用说明（不用粘进 meet-us 会话）

- 这段 prompt 里有**两件事**：①在 meet-us 上用 **beta.10** 真跑一轮（主任务）；②发行包自身的演示项目验收（**可选**，需要你给三个角色的模型与预算）。
- **为什么换到 beta.10**：上一轮（`meetus-004-r4`，用 beta.9 的包）**没有做成**——不是代码的问题，是**框架自己的守卫把轮次掐死了**。beta.10 修的就是这一条（见下面第五节）。**beta.9 的包不要再用了**。
- 第①件事里有一条**你已经定过的事**：「陈旧 surefire 报告**跑前清空**」——它写进 prompt 里了，meet-us 那边照做即可，**不需要你再拍一次**。
- 第①件事里**还要向你要的**：三个角色用什么模型、这一轮接受哪些风险与哪个依赖例外、冻结摘要的批准。这三样**只能你给**；agent 拿到就停。
- 跑完之后，**结果可以转给 MAEF 助手**（prompt 末尾列了要带回来的读数清单）。
- 助手这边同步做的事：把 harness 侧该记的都记进账本（见 `.sop/docs/risk.md`、`.sop/docs/validation.md`、`docs/PROJECT_STATUS.md`、`.sop/tasks.json`），**没有再动 meet-us 的任何文件**。

---

## 从这里开始复制

你要在 **meet-us** 项目上用**已经发布好的 MAEF 内测包（Windows x64，beta.10）**跑一次真实轮次。这一轮除了业务结果，还要**验证 beta.10 的新规则**与 beta.9 的四处行为在真实项目里成立。

**你只改 meet-us 这一边的事**；MAEF 的程序、规则、授权档都不要改。授权档是负责人的文件，**你不要自己改**。

### 一、硬前提（缺一样就停下来报告，不要自己造）

1. **Node.js 24.13.0 或更新**（`node --version` 自查）。包不带 Node。
2. **OpenCode 2.3.0 后台**在跑（外部依赖，不随包捆绑）：

   ```cmd
   opencode serve --hostname 127.0.0.1 --port 4096
   ```

   后台口令只走环境变量 `MAEF_OPENCODE_URL` / `MAEF_OPENCODE_PASSWORD`，或放在 `%USERPROFILE%\.config\opencode\service.json`。**口令不进任何文件、不进日志、不进仓库。**
3. **包**：`F:\projects\MAEF\build\release\maef-0.1.0-f28-beta.10-win-x64.zip`
   - 大小 **8,163,100 字节**；SHA-256 `89648b457145639fa9c8b514ebe7b49f6a22bc07dc3ae4629873179def3c336a`。
   - 解压到**源码仓之外**的目录，记作 `<PKG>`（例如 `F:\maef-beta10`）。**先核对 SHA-256，对不上就停下报告。**
4. 三个根目录必须分开：

   | 根目录 | 设成什么 | 说明 |
   |---|---|---|
   | 安装目录 | `<PKG>\app` | **只读**，可整体换掉。程序、契约、角色资产、模板都在这里 |
   | 业务项目目录 | `F:\projects\meetusmvp\meet-us` | 被改的代码、测试、资料、任务账本都在这里 |
   | 运行数据根 | `F:\maef-runtime`（**必须在项目之外**） | 这一轮的全部产物：材料、运行记录、实例数据、证据、快照、日志 |

5. **先诊断**：`<PKG>\bin\maef-doctor.cmd`（只读）。缺什么它会直接说。

> **运行数据根就是 `F:\maef-runtime` 本身**，**不要**再在后面加一层 `meetus`。程序会在它下面自己建 `projects\meetus\runs\<轮次号>\`。

### 二、开工前必须向负责人要到的（要不到就停，不要替负责人决定）

1. **三个角色用什么模型**（编排者／构建者／复核者）。上一轮真跑的是 `minimax-cn-coding-plan-go` / `MiniMax-M2.7-highspeed`（凭据环境变量 `MINIMAX_API_KEY_GO`）；备料文件 `role-models-run-70r2.json` 里写的是 `minimax-cn-coding-plan` / `MINIMAX_API_KEY_STARTER`。**两份不一致，以负责人说的为准**，别默默选一份。
2. **这一轮接受哪些风险、哪个依赖例外**。上一轮是风险 `R-FIX-01,R-FIX-08` 与依赖例外 `R-FIX-153`；这一轮由负责人定，**不确定就写「none」**。
3. **冻结摘要的批准**（第 4 步之后呈报，负责人点头才写批准记录）。

### 三、负责人已经定过的事（**不用再问，照做**）

1. **授权档已经是合法的**（负责人 2026-11-28 改过）：复核者的输出路径是「项目内相对路径 `Java/meetus-api/target`」＋「项目外绝对路径 `C:/Users/Public/maef-trial/logs/verify-*.log`」；五条验证辅助命令指向**项目内**的 `F:\projects\meetusmvp\meet-us\maef-tools\`；上一级目录那份 `AGENTS.md` 已被批准（`instruction_sources`，摘要 `473f37b4…abf1`）。
   → **所以不要为这些停下来。** 但**核对**：以磁盘上的授权档为准，`package` / `plan` 的退出码必须看；对不上再把**那条路径**报给负责人。
2. **陈旧 surefire 报告：跑前清空**（负责人 2026-11-30 定）。见下面第 0 步，**照做，不要自己改口径**。
3. **祖先目录 `AGENTS.md` 的搬走扩展**：负责人决定**挂起不做**。这一轮**上级目录那份文件不会被搬走**，这是已知且已批准的状态，**不是缺陷**，不要当故障报。

### 四、第 0 步（开跑前）：把报告目录清空，并让「清空」变成常设动作

**为什么要做**：上一轮（`meetus-004-r3`，2026-11-28）汇总工具报 **640** 条测试，Maven 自己输出 **626** 条。差的 14 条来自**两份源码已删、但旧报告还留在目录里**的测试类。两个数都是真的，只是不该同时出现。负责人的口径是：**每次跑之前清空报告目录**。

**做两件事**：

1. **宿主侧清一次**（在 `package` 之前）：清掉 `F:\projects\meetusmvp\meet-us\Java\meetus-api\target\surefire-reports` 里的旧报告（目录本身留着）。
2. **让清空成为常设动作**：在项目自己的辅助脚本里各加一步——`maef-tools\verify-all.cmd` 与 `maef-tools\verify-target.cmd`，**在各自调用 Maven 之前**清空同一个目录（`Java\meetus-api\target\surefire-reports`）。

**三条硬约束**：

- **只清 `surefire-reports` 这一个目录**，**不要**用 `mvn clean`、**不要**清整个 `target`：`target\maef-targeted-tests.txt` 是定向用例的清单，**它在写面里**，清掉会改变这一轮要跑哪些用例。
- 这些脚本是**负责人项目里的文件**，改动属于 meet-us 那边；**在报告里写明改了什么、改在哪一行**。
- 在轮次**之外**改（轮次期间宿主不能写仓库）；改完再 `package`。

**清空在轮次里会被记成什么**：**产物目录**（`target` 等）里的删除**不算违约**，只会被记进证据的 `write_face.derived`。所以「跑前清空」在轮次里做也不会让整轮判失败——但既然口径是「跑前」，就放在跑前，别放到轮次里。

### 五、这一版修的是什么（**上一轮为什么没做成，beta.10 修了哪一条**）

**上一轮（`meetus-004-r4`，用 beta.9 的包）是怎么失败的**：框架在项目里有一份「事实清单」（`docs/facts.json`），把几份文档登记成**角色拿到的规则的来源文件**。这一轮的任务书允许修改者更新那份现状文档（`docs/year-normalization-unification-2026-11-27.md`）——它**恰好**就是清单里登记的来源文件之一。修改者按派工去更新它，框架重读清单发现内容变了，就判「角色拿到的规则与现在不一样」，**当场暂停整轮**；续跑也走不通（续跑跑的是同一道守卫）。所以那一轮**一个角色报告都没有交**，验收是「未评估」。

**beta.10 的新规则**：

- 一份事实的**来源文件的内容变了**，只要那份文件**在这一轮的写面之内**（这一轮授权档里修改者能写的路径，例如 `docs/**`），就按**派生轨变更**处理：**记进这一轮的账本**（写明改了哪个文件、绑定时的摘要与现在的摘要），**轮次继续往下走**。
- **清单本身变了**（条目增删、状态从 `current` 变走、来源指向换了）仍然会拦停整轮——那是规则变了，要人决定。
- **来源文件不在这轮写面之内**却被改，仍然拦停，而且**暂停记录会点名是哪个文件**，并写明「这一轮不可续跑」。

**对这一轮意味着什么**：任务书里如果允许修改者改 `docs/year-normalization-unification-2026-11-27.md`（**本轮就允许**），改了**不会再**把整轮掐死；变化会出现在账本的派生轨变更里。这是正常的，**不要当故障报**。

### 六、命令顺序（**顺序错了会失败**）

```
清报告目录 → package → 写执行计划 → prepare → approval（等负责人批准后）→ plan → 取额度读数（快照进证据）→ run → report / evidence
```

#### 第 1 步：package

```cmd
<PKG>\bin\maef.cmd work-loop package ^
  --profile "F:\projects\meetusmvp\meet-us\maef\standing-grants.json" ^
  --run-id meetus-004-r5 ^
  --project-dir "F:\projects\meetusmvp\meet-us" ^
  --project-ref meetus ^
  --runtime-root "F:\maef-runtime" ^
  --install-root "<PKG>\app" ^
  --instance-port 52740 ^
  --core-port 52741 ^
  --provider <负责人定的 provider id> ^
  --model <负责人定的 model id> ^
  --native-binary "C:\Users\<user>\AppData\Roaming\npm\node_modules\@opencode\cli\bin\opencode.exe" ^
  --instruction-file "F:\projects\meetusmvp\meet-us\AGENTS.md" ^
  --task-ref MEETUS-004 ^
  --accepted-risks <负责人本轮接受的风险，逗号分隔> ^
  --accepted-dependency-exception "<负责人本轮接受的依赖例外，没有就写 none>" ^
  --budget 16
```

- 端口两个互不相同，**都别用 4096**（那是机器日常后台）。
- 轮次号**只追加一次**（`meetus-004-r5`）；目录由程序算成 `F:\maef-runtime\projects\meetus\runs\meetus-004-r5\`。
- 输出 JSON 里有 `specFile` / `configFile` / `roleModelsFile` / `baselineFile` / `factsFile` 与 **`planFile`**——**把这几个路径记下来**。

#### 第 2 步：写这一轮的执行计划（**必须在 prepare 之前**）

把 `planFile`（`…\materials\plan\meetus-004-r5-execution-plan.md`）写好：这一轮做什么、三个角色各做什么、怎么算做完、什么情况下停。**不能是空的**；只写「这一轮怎么做」，**不替三个角色写业务方案**，不新增任何授权。

> 写执行计划时可以写明：修改者**允许**更新 `docs/year-normalization-unification-2026-11-27.md`（它在写面里）。**不要**写「不许改事实清单 `docs/facts.json`」这种自设限制来绕开问题——beta.10 修的就是这件事，绕开就验不到新规则。

#### 第 3 步：prepare

```cmd
<PKG>\bin\maef.cmd work-loop prepare ^
  --spec "F:\maef-runtime\projects\meetus\runs\meetus-004-r5\materials\spec\round-spec.json" ^
  --request "F:\projects\meetusmvp\meet-us\maef-data\prep\owner-request-run-70r3.md" ^
  --role-models "F:\projects\meetusmvp\meet-us\maef-data\prep\role-models-run-70r2.json" ^
  --choice-source "<负责人确认三角色模型的原话出处>"
```

成功后会报出**冻结规格**的路径与**材料摘要**（`package_digest`）。

#### 第 4 步：呈报冻结摘要，等负责人批准 → 落批准记录

把**冻结摘要、范围事实（provider／model／三个角色的模型／预算／墙钟／写面）、执行计划要点**原样呈报负责人。**负责人没点头，不写批准记录。**

```cmd
<PKG>\bin\maef.cmd work-loop approval ^
  --spec "<冻结规格>\round-spec.json" ^
  --owner-words "<负责人的原话文件>" ^
  --answer-source "<这段批准出自哪里>" ^
  --out "F:\maef-runtime\approval-meetus-004-r5.json" ^
  --accepted-risks <与冻结规格一致的风险，逗号分隔>
```

- 负责人的原话**逐字**写进 `--owner-words`；`--answer-source` 必须是**人**的出处，不能写机器。
- 依赖例外**不用再写**（自动沿用冻结规格里的那一个；写了别的值会当场拒绝）。

#### 第 5 步：plan（无副作用：不起进程、不开端口、不读凭据、不写文件）

```cmd
<PKG>\bin\maef.cmd work-loop plan --spec "<冻结规格>\round-spec.json" --approval "<批准记录.json>"
```

**退出码必须看**：0 = 可以开跑；3 = 有问题，**不要去跑**（它会说出是哪一条路径不合规矩）。

#### 第 5 步之二：开跑前取一次额度读数，把副本放进这一轮的证据

```cmd
<PKG>\bin\maef.cmd quota probe ^
  --provider <负责人定的 provider id> ^
  --model <负责人定的 model id> ^
  --endpoint https://api.minimax.cn/v1/chat/completions ^
  --credential-env <凭据的环境变量名> ^
  --ledger "F:\maef-runtime\quota-ledger.jsonl" ^
  --snapshot "F:\maef-runtime\projects\meetus\runs\meetus-004-r5\evidence\quota-reading.json"
```

- 读数**一直只落在轮次目录之外**的那本账里，事后对不上账。`--snapshot` 把读数**复制**一份进这一轮的证据目录；**账本照旧写**（落点与写法都不变）。
- 端点必须是 **https 的 chat-completions 形态**；地址不对就是「读不出」（退出码 `3`），**不要自己猜别的地址**重试，把读数与退出码报给负责人。
- **凭据只走环境变量名**（`--credential-env`），不读凭据文件、不打印凭据值，**快照里也不含凭据**。
- **退出码**：`0` 可用 ／ `4` 额度触顶 ／ `3` 读不出可信读数 ／ `5` 账本读写有问题 ／ **`6` 读数取到了但副本写不进这一轮的证据**（**当失败报给负责人**，不要静默放过）。
- 这一版**不做额度闸门**（读数只是读数，不会拦住这一轮）；这一步**不写业务仓库、不写安装目录**。

#### 第 6 步：run

```cmd
<PKG>\bin\maef.cmd work-loop run --spec "<冻结规格>\round-spec.json" --approval "<批准记录.json>"
```

**跑失败时看两处**：输出的 `reason` 与 `code`（固定码，例如 `MAEFRUN-WKL-001`；超时是 `MAEFRUN-TMO-001`）；子进程原文在证据文件的 `work_loop.stderr`（已脱敏）——**原文不会被抄进理由与步骤**，把它连同 `reason`、`code` 一起报给负责人。

#### 第 7 步：收口

```cmd
<PKG>\bin\maef.cmd work-loop status --run-id meetus-004-r5
<PKG>\bin\maef.cmd work-loop report --spec "<冻结规格>\round-spec.json"
<PKG>\bin\maef.cmd work-loop evidence --spec "<冻结规格>\round-spec.json"
```

### 七、这一轮要**验**的几处（**这是本轮的重点**）

| 要验的 | 怎么判 | 不成立的样子 |
|---|---|---|
| **beta.10：改一份被清单登记为来源文件、且在写面内的文档，不再掐死轮次** | 账本里出现**派生轨变更**事件（`run.derived_view_change`），里面**点名了那个文件**（形如「the fact meetus-year-normalize-two-paths (docs/year-normalization-unification-2026-11-27.md) carried other content than it carried before」）；**整轮没有**因此暂停 | 整轮又因「事实/规则变了」暂停（`baseline_version_mismatch`）→ **当缺陷报出来**，并把暂停记录里的原文与证据带回来 |
| **构建产物目录里的删除不算违约** | 证据 JSON 的 `write_face`：`removed` 为空，或只含**产物目录**下的文件；`write_face.derived` 列出这一轮被记在案的产物 | `removed` 里出现**源码**路径，或整轮 `ok:false` 的唯一失败步是写面核对 |
| **额度读数进轮次证据** | `evidence\quota-reading.json` 在、里面没有凭据；与 `F:\maef-runtime\quota-ledger.jsonl` 里对应那一行对得上 | 文件不在，或退出码是 `6` |
| **被拒的派工带原因**（上一轮**未验证**，这一轮要**制造一个样本**） | 这一轮 `run\` 下的派工表：被拒的那一行**有 `reject_reason`**（机器可判的固定码，例如 `knowledge_reference_invalid`；**不是**子进程原文） | 被拒的行 `reject_reason` 是空的 → **当缺陷报出来**。**如果这一轮根本没有派工被拒，就如实写「本轮 0 次被拒，仍未验证」，不要写成通过** |
| **测试条数不再两个数**（上一轮**未验证**） | 清空之后，汇总工具报的条数应当与 Maven 自己输出的条数**一致**（上一轮是 640 vs 626）。这一轮**要跑全量**，不然还是验不到 | 不一致就如实写出来 |

**另外两条**（这一轮顺带看）：

- **整轮的结论**：这一轮若仍然失败，失败步**不是**写面核对、也不是「事实/规则变了」，就说明还有别的问题，如实报。
- **三个角色的报告**：上一轮一份都没交（复核者没上场）。这一轮要拿到**几份**报告、验收结论是什么，如实报。

### 八、必须停下来问负责人的点

1. 三个角色的模型（第二节）。
2. 这一轮接受哪些风险、哪个依赖例外（第二节）。
3. 冻结摘要的批准（第 4 步）。
4. 跑的过程中出现**越界写入、凭据值落盘、需要白名单外的命令、需要新增依赖**——停下来问，不要自己决定。
5. 需要**改授权档**才能跑时——停下来问（授权档是负责人的文件）。
6. 整轮又因「事实/规则变了」暂停——**停下来报告**，不要靠改文件绕过。

### 九、停止条件（命中任一条即停，并如实写明停在哪一步）

1. 派发预算用尽（16 次）或墙钟到 3 小时；
2. 任一角色连续两次模型调用失败，或厂商额度不足；
3. 出现越界写入（改动超出本卡 `implementation` 点名的路径，或写进了复核者的验证目录）；
4. 凭据值出现在文件、日志或报告里；
5. 需要白名单外的命令、需要改角色规范、需要改三件套、需要 Git 写入；
6. 框架拒绝（任何一条拒绝）：**逐字把拒绝信息报给负责人，不要改文件绕过**；
7. 负责人叫停。

### 十、这一轮要交出来的东西（缺一项就要说缺）

| 证据 | 怎么取 |
|---|---|
| 每条命令的退出码与 JSON 输出 | 备料／冻结／批准／计划／额度读数／开跑／报告，逐条记 |
| **安装目录前后零变化** | 备料前后各列一次 `<PKG>\app` 的文件清单与摘要，对比 |
| **这一轮产物全在运行数据根** | 列出 `F:\maef-runtime\projects\meetus\runs\meetus-004-r5\` 下的全部内容 |
| **业务项目目录零混入** | 对比本轮前后 meet-us 仓库的文件清单（**本轮允许的改动**：本卡写面内那些 + 第 0 步的辅助脚本改动 + 清空报告目录） |
| 三个角色的原始报告 | 原样收下，**不要**替他们复述成「已通过」 |
| 复核者的独立判定 | 复核者自己写的测试与结论；**不采信修改者的自述** |
| 未验证项 | 明确写「未验证」，不写成「通过」 |

**结论用业务口径写**：这一轮的目标达成了没有、哪条验收条目成立/不成立/未验证、哪些事没做、哪里需要负责人决定。**不要**用内部编号当业务表述。

### 十一、结果怎么交回来（交给 MAEF 助手）

跑完（或停下）之后，把下面这些**具体读数**告诉 MAEF 助手，助手好把账记准：

1. 每一步的**退出码**与**轮次号**；`package_digest`；冻结摘要；
2. 整轮 `ok` 与**失败步的名字**（有失败就写失败步与它的 `reason`／`code`）；
3. `write_face`：`removed`、`derived` 两个列表；
4. **账本里有没有派生轨变更事件**（beta.10 的新规则）：有就把它写的原文带回来（里面会有改了哪个文件）；没有就写「没有」；
5. 派工表：派了几次、完成几次、失败几次、**被拒几次**，以及被拒那几行的 `reject_reason`（**0 次被拒就写 0，不要含糊**）；
6. 额度读数：退出码、`quota-reading.json` 在不在；
7. 测试条数：Maven 输出的条数 与 汇总工具报的条数（各是多少，是否一致；**跑的是定向还是全量**）；
8. 报告份数与验收条目的结论（通过／不通过／未验证）；
9. 预算用了多少；停在哪一步（如果停了）；
10. 第 0 步的两个辅助脚本改动：改了哪一行。

---

## 第二部分（可选）：发行包自身的演示项目验收

**只有在负责人明确要做、并给出三个角色的模型与预算时才做这一部分。** 材料都已备好：

- 运行请求：`F:\projects\MAEF\docs\releases\2026-11-27-f28-windows-x64-beta\RUN-REQUEST.md`（含任务卡 `DEMO-001`、改动内容、允许写面、预算与停止条件）；
- 验收链设计：同目录 `acceptance\CHAIN.md`；验收条目的正文在 `acceptance\CHANGE.md`；
- 演示项目：`F:\projects\MAEF\docs\releases\2026-11-27-f28-windows-x64-beta\acceptance\demo-project`（**一次性、可回滚**：删掉目录即回到原状；不含任何真实业务数据）；
- 怎么给一个新项目备材料：`F:\projects\MAEF\docs\releases\2026-11-27-f28-windows-x64-beta\NEW-PROJECT-PROMPT.md`（**项目自己的授权档要由使用者按它的形状写**，发行包**不带**任何开发机的授权档与历史批准）。

这一部分要证明的是：**一台没有 MAEF 仓库、没有开发依赖的机器，连上一个已有的 OpenCode 后台，就能让三个真实角色完成一次真实编码任务**（三个角色都上场、构建者真改了代码并自测、复核者独立验证、这一轮能暂停也能接续、结束后没有留下垃圾）。**不要**用 meet-us 的真实业务数据替代它。

结果同样按第十一节的方式交回来。
