# 试跑目标勘察：F:\projects\meetusmvp\meet-us（2026-11-23，只读）

性质：**只读勘察记录**。本轮**没有**在这个仓库里写入任何文件、**没有**运行任何构建或测试、**没有** Git 写入。目的：确认「能不能用这个仓库试跑」与「试跑用什么命令」。

---

## 〇、一句话

**这个仓库正好装着您说的三个栈（Java 后端、微信小程序、Flutter App，另有 Vue 前端与一个 Python 服务），本机的构建工具和依赖缓存都齐全 ⇒ 离线可跑；它**没有** MAEF 要的三件套（项目宪法／任务账本／事实清单），需要补。**

---

## 一、仓库里有什么（实测）

| 位置 | 是什么 | 备注 |
|---|---|---|
| `Java/meetus-api/` | Maven 项目（`pom.xml` ＋ `src/main`、`src/test`），Spring Boot 形态 | 已有 `target/`（构建产物） |
| `miniapp/` | 微信小程序（`app.json`、`project.config.json`、`pages/`、`components/`、`services/`） | 自带契约测试 `miniapp/test/login-contract.test.js` |
| `Flutter/` | Flutter App（`pubspec.yaml`，包名 `meetus`），含 `android/`、`ios/`、`test/`、`integration_test/` | 已有 `pubspec.lock`、`.dart_tool/` |
| `Vue/` | 前端（有 `node_modules/`、`test/`） | |
| `asr-server/` | Python 服务（`requirements.txt`） | |
| `SQL/`、`scripts/`、`docs/`、`InterviewData/` | 数据脚本、工程脚本、项目文档（`docs/` 里有 11 份文档） | `docs/` **不是** MAEF 的三件套清单 |
| `.github/workflows/ci.yml` | 现有 CI，**里面就是最权威的构建/测试命令** | 见第二节 |

- 文件总数（排除 `.git`）：**17 593** ⇒ 这是一个**大仓库**，试跑时的「允许写范围」必须收得很窄。
- Git：`HEAD = ca872d4`（`test(asr): 原子发布跨平台进程夹具就绪信号`），工作区**干净**（`git status` 无输出）。
- **没有** `.sop/`、**没有** `docs/facts.json`、**没有** `docs/constitution.md` ⇒ 三件套一件都没有。

## 二、这个仓库「自己的」验证命令（照抄 CI，最可靠）

| 栈 | 命令（来自 `.github/workflows/ci.yml`） | 在 `Java/meetus-api` 或根目录跑 |
|---|---|---|
| Java | `mvn --batch-mode --no-transfer-progress -Dmaven.repo.local=<本地仓库> -Dmeetus.allow.real.external.tests=0 clean verify`，之后 `python3 scripts/ci/verify-test-reports.py target/surefire-reports` | `Java/meetus-api` |
| 小程序 ＋ Vue 契约 | `node --test 'Vue/test/*.test.mjs' 'miniapp/test/*.test.js'` | 仓库根 |
| Vue 组件测试 | `npm run test:components --prefix Vue` | 仓库根 |
| Vue 构建 | `npm run build --prefix Vue` | 仓库根 |
| Flutter | **CI 里没有 Flutter 作业** ⇒ 本地自行决定（`flutter test` ＋ `flutter analyze` 是常规做法） | `Flutter` |
| Python（ASR） | **CI 里没有该服务的作业** | `asr-server` |

> 注意：CI 是在 Linux 上跑的，且**会联网**下载 Maven 依赖与 npm 依赖。本机跑时按第二节末的缓存情况可离线。

## 三、本机工具与依赖缓存（实测 ⇒ 第一轮可以不联网）

| 工具 | 位置 | 版本 |
|---|---|---|
| JDK | `F:\devenvironment\microsoft-jdk-21.0.12-windows-x64\jdk-21.0.12+8` | **21.0.12**（与 CI 的 `temurin 21.0.12` 同版本线） |
| Maven | `F:\devenvironment\apache-maven-3.9.12-bin\apache-maven-3.9.12\bin\mvn.cmd` | **3.9.12**（CI 用 3.9.5，接近） |
| Flutter / Dart | `F:\devenvironment\flutter_windows_3.16.9-stable\flutter\bin\` | **Flutter 3.16.9** |
| Gradle | **未安装**（但 `Flutter/android/gradlew.bat` 存在，可用仓库自带的 wrapper） | — |
| Node / pnpm / npm | 系统 PATH | Node `24.13.0`（与 CI 相同） |

依赖缓存（本机现状，**不是仓库的保证**）：

| 缓存 | 状态 |
|---|---|
| Maven 本地仓库 `~\.m2\repository` | **18 176 个文件 / 约 1 239 MB** ⇒ Java 可离线 `mvn -o` |
| Dart/Flutter 缓存 `%LOCALAPPDATA%\Pub\Cache` | **43 014 个文件 / 约 770 MB** ⇒ Flutter 可离线 |
| `Vue/node_modules/` | **存在** ⇒ Vue 可离线 `npm run build` |

⇒ **第一轮试跑可以全程不联网**（这很重要：MAEF 目前的角色权限**完全拒绝网络**，不联网就不用改网络策略）。

## 四、要把 MAEF 放进来，这个仓库会多出什么（这是要请您确认的那一点）

| 会落进仓库的东西 | 是什么 | 能不能不要 |
|---|---|---|
| `.sop/docs/constitution.md` | 项目的宪法（框架硬性要求，必须在项目根） | **不能**（除非再改框架，加一个「规则根」概念） |
| `.sop/tasks.json` | 任务账本（同上） | 同上 |
| `docs/facts.json` | 事实清单（同上） | 同上 |
| MAEF 的程序、每轮产物、证据 | —— | **能不要**（这正是「两个根」改造要解决的：全部留在 `F:\projects\MAEF`） |

**结论**：按您的要求「MAEF 框架运行的文件和代码不要混在项目文档里」，可执行的方案是**改 MAEF 的运行器**（框架根 ＋ 业务项目根），让您的仓库里**只多上面那 3 个项目自己的文件**，MAEF 的程序与每轮运行产物一个字节都不进去。

## 五、这次没证明什么

- **没有**在这个仓库里跑过任何构建或测试（**一条命令都没执行**）⇒ 「离线能跑」是**根据缓存与命令推断**，**未实测**。
- **没有**验证 Java 测试在本机是否依赖 ffmpeg／外部服务（CI 里设了 `FFMPEG_PATH`、`FFPROBE_PATH`，且有 `-Dmeetus.allow.real.external.tests=0` 开关）。
- **没有**验证 `flutter test` 在本机的耗时与结果。
- **没有**在这个仓库里创建、修改、删除任何文件；**没有** Git 写入。
- **没有**证明 MAEF 能在这个仓库里跑起来（那需要框架改造 ＋ 一轮试跑）。

## 六、引用

- 路线与判据：`docs/plans/2026-11-23-external-business-code-path-a.md`
- 现状评估：`docs/reviews/2026-11-23-external-business-code-readiness-assessment.md`
- 负责人本轮决定：`docs/approvals/2026-11-23-external-business-code-trial-decisions.json`
