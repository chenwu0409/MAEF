# F-28 内测包：构建与资源清单（人类可读版）

日期：2026-12-01 ｜ 包：`maef-0.1.0-f28-beta.11-win-x64` ｜ 平台：Windows x64

机器可读的版本：`build/release/build-manifest.json`（构建身份）、包内 `manifest/freeze.json`、`manifest/build.json`、`manifest/resources.json`。
本文件是它们的**可读版**，不是另一份权威；两者不一致时以机器可读的那份为准。

---

## 一、这个包是用什么打出来的

| 项 | 值 |
|---|---|
| 包名 | `maef-0.1.0-f28-beta.11-win-x64.zip` |
| 大小 | 8,172,064 字节 |
| SHA-256 | `e65c01831166465b596e6e5eca706704ddf98f6d7df1e43bfa41d2c87acfe394` |
| 程序版本 | 0.1.0（发行标记 `0.1.0-f28-beta.11`） |
| 源码提交 | `6358b939c08f15df5e0faa82a622ef220e121594` |
| 分支 | `b1-dev` |
| 构建时间 | 2026-12-01T03:09:38.512Z |
| Node | v24.13.0（ABI 137） |
| OpenCode | 2.3.0（**外部依赖**，不随包捆绑、不修改） |
| 目标平台 | `win32-x64`，要求 Node ≥ 24.13.0 |
| 包内容摘要 | `e5728fcab8dc8361d6f38e9a3b772c147944820cf3fca8af0e1fdafbda556215` |

前十版包 `maef-0.1.0-f28-beta.1-win-x64.zip`（8,069,128 字节）、`maef-0.1.0-f28-beta.2-win-x64.zip`（8,082,009 字节）、`maef-0.1.0-f28-beta.3-win-x64.zip`（8,118,770 字节）、`maef-0.1.0-f28-beta.4-win-x64.zip`（8,126,500 字节）、`maef-0.1.0-f28-beta.5-win-x64.zip`（8,128,289 字节）、`maef-0.1.0-f28-beta.6-win-x64.zip`（8,134,093 字节）、`maef-0.1.0-f28-beta.7-win-x64.zip`（8,134,635 字节）、`maef-0.1.0-f28-beta.8-win-x64.zip`（8,146,479 字节）、`maef-0.1.0-f28-beta.9-win-x64.zip`（8,153,491 字节）与 `maef-0.1.0-f28-beta.10-win-x64.zip`（8,163,100 字节） 保留原样，供负责人对照复核。

**工作区是脏的**：46 个已跟踪改动 + 423 个未跟踪文件。**未提交的改动计入了这次构建的身份**——构建过程没有提交、没有清理、没有 stash，工作区原样保留，Git 写入 0 次。

差异摘要：`diff HEAD` 的 SHA-256 记在 `manifest/freeze.json` 的 `diff_head_sha256`；改动的文件清单（46 个已跟踪 + 423 个未跟踪）逐条记在 `manifest/build.json` 的 `git.modified_tracked` / `git.untracked`。

### 1.1 这次构建是从哪些输入来的（逐文件内容摘要）

负责人核查指出：更早的版本只记了未跟踪文件的**路径**，没有记**内容**，无法完整追溯。之后补上了逐文件的内容摘要，但**漏掉了程序源码本身**（见 1.2）。**beta.3 起，这三样齐了**：参与构建的文件**逐文件**记下路径、类别、大小与 SHA-256，**包含六个包的源码**。

| 项 | 值 |
|---|---|
| 构建输入文件数 | **200**（其中**程序源码 111 个**） |
| 构建输入总字节 | **2,599,111** |
| 构建输入总摘要 | `b5267e09369c3ff1a3b2822a9884731a33a5f6d53e143af3da63d6c1880e44b3` |

按类别的分布：源码 111 个 / 1,936,325 字节，资源 43 个 / 255,415 字节，契约 18 个 / 147,308 字节，构建器 11 个 / 171,396 字节，清单 8 个 / 4,013 字节，构建配置 8 个 / 2,067 字节，锁文件 1 个 / 82,587 字节；另有 20 个被排除的文件（读作输入、但不随包发布）。

**程序源码 111 个文件按包分布**：`@maef/orchestrator` 32、`@maef/runner` 26、`@maef/cli` 26、`@maef/adapter-opencode` 10、`@maef/core` 9、`@maef/gui` 8。（比 beta.10 多 1 个：**编排者包新增 `stage-reading.ts`**，那是这一版新增的「阶段读数」实现。）

逐文件明细在 `build/release/build-manifest.json` 的 `build_inputs.files`（机器可读），每个文件都带 `path` / `kind` / `bytes` / `sha256` / `excluded`。**编译产物与安装好的依赖不算构建输入**——它们是这次构建的结果，不是输入。

### 1.2 上一版漏了什么（打包器的缺陷，已修，本版有新的读数）

**如实登记：beta.2 的构建输入清单里没有程序源码本身。**

beta.2 的 76 个文件是契约、模板、固定入口、构建配置和被排除的资源；**编译进那个包的每一行程序代码（`packages/*/src/**`）都不在里面**。原因是打包器的目录过滤写错了：它想在 `packages` 下只留各包的 `src`，实际效果是把 `packages` 下的**所有**包目录都跳过了。清单读起来像「记了源码」，其实没有——这是**打包器**的缺陷，不是那次构建的读数。

已修（`scripts/pack/pack-release.mjs`）：构建输入现在逐个列出六个工作区包的 `src`（连同各包的 `package.json` 与 `tsconfig.json`），并给每个输入标出类别（源码／契约／资源／构建器／清单／构建配置）与「是否随包发布」。同时新增一条自动检查（`tests/packaging/build-inputs.test.ts`，5 条）守住这件事：源码一个不能少、编译产物与测试不能混进来、每个摘要必须与磁盘上的文件一致。

**自 beta.3 起的读数（本包 beta.11 同此）**：200 个构建输入，其中**程序源码 111 个**（见 1.1），已按上面六包逐一列出。

**从这一版起，「构建输入清单」可以作为源码可追溯的证据**；beta.2 的 76 项清单不再被引用为源码证据。切包的时机也记在这里：上一版之所以拖到那一轮真实轮次收工（16:03）之后才切，是因为此刻切包会把那个轮次**改到一半的代码**打进发行包。

### 1.3 四份清单各覆盖什么（别把它们混成一份）

| 清单 | 覆盖 | 不覆盖 |
|---|---|---|
| `build_inputs`（构建清单） | **参与构建的文件**的内容摘要（**含 111 个程序源码文件**，见 1.1） | 编译产物、依赖 |
| `manifest/resources.json` | **包内每一个文件**的路径、大小与 SHA-256（打包后的结果） | 源码 |
| `manifest/resources.json:dependencies` | 生产依赖的版本与许可证 | 源码 |
| ZIP 的 SHA-256 | **压缩包本身**，逐字节 | 内部结构 |

`build-manifest.json` 的 `coverage` 段把同样的说明写成了机器可读的形式。

---

## 二、包里有什么

```
maef-0.1.0-f28-beta.11-win-x64/
├─ bin/                      8 个固定入口（.cmd）
│                             doctor / start / status / stop /
│                             panel / panel-stop / panel-open / maef
├─ app/
│  ├─ packages/              6 个工作区包的编译产物 + package.json
│  ├─ node_modules/          生产依赖闭包（扁平 + 版本冲突嵌套）＋ @maef/* 桩
│  ├─ schemas/               18 个契约（JSON Schema）
│  ├─ policies/              2 个文件：唯一角色资产 + 批准锚点
│  ├─ templates/             18 个文件：轮次指令与固定辅助命令
│  ├─ tools/maef-web/        3 个文件：只读看板
│  ├─ tools/maef-runtime/    包内固定运行时（maef-runtime.mjs）
│  └─ assets/team-avatars/   看板用的头像（4 个文件）
├─ manifest/                 build.json / freeze.json / resources.json
├─ LICENSE
├─ VERSION
└─ README.md                 运行说明（源文件：docs/releases/…/RUNBOOK.md）
```

### 2.1 编译产物（6 个包）

| 包 | 文件数 | 作用 |
|---|---|---|
| `@maef/core` | 37 | 存储、HTTP 控制面、发现记录与鉴权停止 |
| `@maef/adapter-opencode` | 41 | 与 OpenCode 后台的对话 |
| `@maef/gui` | 33 | 界面层 |
| `@maef/orchestrator` | 125 | 三角色编排、契约、策略、角色资产加载 |
| `@maef/runner` | 105 | 轮次准备、任务卡绑定、材料装配 |
| `@maef/cli` | 105 | 命令行入口 |

包内**保持工作区布局**，并在 `node_modules/@maef/*` 放一个指向 `packages/<dir>/dist/index.js` 的桩。这样包之间的相对引用（例如 `../../maef-adapter-opencode/dist/…`）不会断，同一个模块也只会存在一份。

### 2.2 生产依赖

| 依赖 | 版本 | 许可证 |
|---|---|---|
| `better-sqlite3` | 12.11.1 | MIT |
| `fastify` | 5.12.8 | MIT |

连同它们的传递依赖，包内共 **91 个生产依赖，21,728,097 字节**。逐个的版本、许可证与清单摘要记在 `manifest/resources.json` 的 `production_dependencies`。

- 依赖是**闭包安装**的：版本冲突的第二个版本装在需要它的那一个包里面，不会两个版本共用一个目录；
- **没有**复制开发用的 `node_modules`（`.pnpm`、`.bin` 都不在包里）；
- `better-sqlite3` 是原生模块：它的版本必须与目标机的 Node ABI 对得上。本包在 Node v24.13.0（ABI 137）上**实测**能建表、能写入（诊断里的数据库检查）。换 Node 大版本可能需要重装这个原生模块——这一点包不会自动替你做。

### 2.3 资源

| 资源 | 文件数 | 为什么在里面 |
|---|---|---|
| `schemas` | 18 | 轮次规格与三个角色答案的契约 |
| `policies` | 2（另排除 1） | **唯一**角色资产 `coding-team.json` ＋ 它的批准锚点 `coding-team.approval.json` |
| `templates` | 18（另排除 19） | 轮次指令与固定辅助命令 |
| `tools/maef-web` | 3 | 只读看板 |
| `tools/maef-runtime` | 1 | 包内固定运行时 |
| `assets/team-avatars/cartoon-v1/panel` | 4 | 看板的头像 |

包内资源共 **497 个文件 / 4,092,928 字节**（不含生产依赖目录；内容摘要 `e5728fca…a556215`）。逐文件的路径、大小与 SHA-256 记在 `manifest/resources.json`；它的 `digest` 是这一串摘要的再摘要（`d9ddf427…70d5e`）。

角色资产的副本是**只读**的（`chmod 444`）：它是唯一权威，副本不构成第二份可编辑规范。

---

## 三、包里**没有**什么（以及为什么）

| 没带的东西 | 为什么 |
|---|---|
| `policies/build-assistant.md` | 开发团队 Build 助手的工作规范，写着作者机器上的目录；包不需要它 |
| `templates/rounds/standing-grants.json` | 开发机的常设授权档，带着它的项目路径与实验室目录 |
| `templates/rounds/standing-grants-maef.json` | 仓库自用的那份常设授权档，同样带着本机项目路径与实验室目录（本轮新增排除） |
| `templates/rounds/helpers/run-app-upload-e2e.cmd` | 绑定某个业务 App 上传链路的固定命令 |
| `templates/rounds/helpers/check-app-upload-db.mjs` | 绑定某个业务项目的数据库检查，写死了开发机的 MySQL 路径与上传目录 |
| `templates/rounds/helpers/file-digest.cmd` | 取指纹命令的包装，写死了业务项目的工程根目录 |
| `templates/rounds/helpers/search.cmd` | 检索命令，写死了业务项目的工程根目录和源码仓库自身的路径 |
| `templates/rounds/helpers/build-and-restart.cmd` | 绑定某个业务后端的构建与重启 |
| `templates/rounds/helpers/check-backend-env.cmd` | 同上，后端环境预检 |
| `templates/rounds/helpers/start-backend.cmd` | 同上，起后端 |
| `templates/rounds/helpers/start-backend-detached.ps1` | 同上，Detached 起后端 |
| `templates/rounds/helpers/stop-backend.ps1` | 同上，停后端 |
| `templates/rounds/helpers/tail-backend-log.cmd` | 同上，后端日志 |
| `templates/rounds/helpers/surefire-summary.cmd` / `.mjs` | 同上，测试报告摘要 |
| `templates/rounds/helpers/verify-all.cmd` / `verify-target.cmd` | 同上，跑测试套件 |
| `templates/rounds/helpers/write-e2e-defines.ps1` | 作者机器上的**密钥文件** |
| `templates/rounds/helpers/reparse-llm-capture.cmd` / `ReparseLlmCapture.java` | 某个业务项目的抓包文件 |

除以上之外，包里**不含**：任何凭据或密钥、任何个人配置、任何历史批准、任何业务数据、开发测试、临时库、历轮证据、开发用 `node_modules`。

这些排除项逐条写在 `manifest/build.json` 的 `excluded_resources`（含原因），并且由仓库内的自动检查 `tests/packaging/release-bundle.test.ts` 守着。

**编译代码里也不再有开发机路径**：这一版把编译后程序里残留的历史实验目录默认值删掉了，改成「有数据根就用数据根，没有就明确拒绝」。搬迁验证的第 26 项专门扫描编译后的代码（上一版这项漏检，正是默认目录残留没被发现的原因）。

---

## 四、这个包**不带**什么（使用者的前置条件）

| 需要自己准备的 | 说明 |
|---|---|
| **Node.js ≥ 24.13.0** | 包不带 Node，也不带任何运行时 |
| **OpenCode 2.3.0 后台** | 包不带 OpenCode，也不修改它；这是明确版本的外部依赖 |
| **你自己的常设授权档** | 发行包不带开发机那份；它写着你自己的项目路径 |
| **你自己的项目** | 包里没有业务代码 |
| **凭据** | 只以环境变量名进入程序；值不进包、不进日志 |

---

## 五、怎么重打一遍

```cmd
pnpm run build
node scripts\pack\pack-release.mjs --tag 0.1.0-f28-beta.11
node scripts\pack\verify-release.mjs --zip build\release\maef-0.1.0-f28-beta.11-win-x64.zip
```

- `pack-release.mjs`：**先冻结**（版本、提交、工作区状态与逐条改动清单、**逐文件的构建输入摘要**、Node/OpenCode 版本、生产依赖）→ **再组装**（程序、依赖、资源、角色资产只读化、排除项、清单）→ **最后写 ZIP**。它不启动团队、不读凭据、不写仓库里 `build/` 之外的地方、不碰 Git。
- `verify-release.mjs`：把包解压到**带空格与中文**的路径，起一个**隔离的** OpenCode 后台，诊断、启动、查状态、核对数据落点、核对包自身零写入、核对没有回读源码仓库与历史实验目录、停止、核对没有残留进程、核对机器日常服务未被触碰；再补**统一启动（核心＋看板）、重复启动复用、打开看板入口、看板单独重启、端口冲突时零请求、看板先退、看板不答话、统一停止、无模型材料链、临时目录归属、无数据根时的拒绝、编译代码无开发机路径、诊断识破假服务、诊断拒绝重定向、五条归属反例（陈旧记录／同一程序另一实例／路径只出现在别的程序参数里／缺启动时间）**；beta.4 再补**三条三根目录的检查（安装目录零变化／整轮产物都在运行数据根且不在项目与安装目录／轮次号只出现一次）**；**beta.5 再补**三条真实链路的检查（不给「依赖例外」时备料写出的规格仍合合同且能冻结／冻结被拒时说清是哪个字段／执行计划没写时计划阶段说清缺哪个文件）**；**beta.6 再补**一条（复核者的验证命令把输出写成项目内的绝对路径时，计划阶段在花掉一次尝试之前就拒绝，并说出那条路径）**。**50 项检查**，逐项写进 `build/release/verification-<时间戳>.json`。

重打包后**必须**重跑验证，并在报告里写**这一次**的读数；旧的 `latest.json` 或旧报告不能代替本包的证据。
