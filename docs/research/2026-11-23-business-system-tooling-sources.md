# 业务系统开发工具：官方能力核对

核对日期：2026-11-23。用途：为 MAEF 分阶段准备外部业务开发能力提供来源，不是实施授权、环境验收或接入完成声明。本轮只查公开官方资料；未安装工具、未连接用户服务、未读取凭据、未调用用户模型，也未修改实现和任务台账。

## 已核实的工具能力与限制

| 领域 | 官方事实 | 对 MAEF 的含义（评估／建议，尚未实测） |
|---|---|---|
| Figma 设计读取与写入 | 官方 MCP 当前有读设计工具，也有通过 `use_figma`／Plugin API 创建和修改真实设计结构的能力。写画布要求受支持客户端、远程 MCP、文件编辑权及适用计划，仍属 beta。不能沿用“官方 MCP 一律只读”的旧说法。[工具目录](https://developers.figma.com/docs/figma-mcp-server/tools-and-prompts/)、[写画布](https://developers.figma.com/docs/figma-mcp-server/write-to-canvas/) | 可从指定设计和组件库读取约束，再由执行者实现并做截图比对；设计写回应单独界定范围。设计文件可编辑、代码能生成都不等于业务交互已验收。先用副本／草稿，beta 输出仍需复核。 |
| Figma 配额 | 读工具按计划／席位限制；当前 View/Collab 为每月最多 20 次；Professional/Organization 的 Full/Dev 每日最多 200 次，Enterprise 每日最多 600 次；还有限每分钟配额。部分写工具免该读配额；AI 图片／Make 等另有积分规则。官方可调整限制。[访问与配额](https://developers.figma.com/docs/figma-mcp-server/rate-limits-access/) | 配置前核对实际席位、工具清单、文件权限和额度；不能承诺无限调用、永久免费或本机已可写。 |
| Web UI 与 HTTP API | Playwright 可操作浏览器并断言页面状态；`APIRequestContext` 可直接测试 HTTP API、预置状态和检查 UI 操作后的服务端结果。[UI 测试](https://playwright.dev/docs/writing-tests)、[API 测试](https://playwright.dev/docs/api-testing) | 最小后台可先测业务 API，再加入一条“浏览器提交→后端→数据库→页面回显”的真实纵向路径。浏览器环境隔离不能代替服务端数据隔离。 |
| 数据库集成 | Testcontainers Node 可启动可丢弃的实际数据库容器；官方有 PostgreSQL 模块和受支持容器运行时说明。[介绍](https://node.testcontainers.org/)、[PostgreSQL](https://node.testcontainers.org/modules/postgresql/)、[运行时](https://node.testcontainers.org/supported-container-runtimes/) | 适合验证 SQL、迁移、事务、约束等真实数据库行为。需要可用容器运行时、镜像、端口和资源；提前拉取镜像后可规划不访问外网的测试，但容器及本机连接仍须被明确允许。本机是否满足条件未检查。容器数据库不等于生产数据库、云托管服务或真实第三方系统已测。 |
| Flutter 应用 | 官方 `integration_test` 可在真机或模拟器运行；SDK 集成测试无法操作原生权限弹窗、通知或 platform views。官方指出此类交互需额外原生测试方案。[运行指南](https://docs.flutter.dev/testing/integration-tests)、[测试分类与限制](https://docs.flutter.dev/testing/overview) | Flutter 单元／widget 测试之后再选一台模拟器跑关键路径；权限、相机等另设原生交互与真机验收。模拟器通过不能宣称所有真机已通过，也不能把 Flutter Web 当成 Android/iOS 完整替代。 |
| iOS 主机条件 | Flutter iOS 开发流程依赖 Xcode，可运行 iOS Simulator 或物理设备；Apple 的 Xcode 要求表列出适用 macOS。[Flutter iOS 设置](https://docs.flutter.dev/platform-integration/ios/setup)、[Apple 系统要求](https://developer.apple.com/xcode/system-requirements) | 当前 Windows 主机不能独立完成这条原生 iOS 构建／模拟器链路；后续需 Mac／获准远程 Mac 或相应构建测试服务，以及真机所需签名条件。不得报告本机 iOS 已支持。 |
| Android 原生自动化 | Appium UiAutomator2 官方支持 Android 模拟器与真实设备，面向原生及混合应用；底层涉及 UI Automator、ADB，WebView 使用 Chromedriver。[能力](https://appium.github.io/appium-uiautomator2-driver/latest/overview/)、[准备要求](https://appium.github.io/appium-uiautomator2-driver/latest/getting-started/) | 工具路径存在，可按实际目标选 Flutter 集成测试或 Appium；无需一开始都装。需确认 JDK／SDK／驱动／设备授权和定位方式，不能预设所有 Flutter 自绘界面都能直接由普通原生选择器完整识别。 |
| 微信小程序 | 官方发布的 `miniprogram-automator` npm 页面展示 `launch({cliPath, projectPath})`、页面跳转、元素查询及点击；维护者包含 `wechat-miniprogram`。[官方包](https://www.npmjs.com/package/miniprogram-automator) | 说明存在 JS 自动化入口，但不是普通网页 Playwright 测试的等价物。后续应固定开发者工具／SDK／基础库版本，在测试项目验证页面及业务 API，再单独验证真机、登录、支付等必要链路。 |

微信资料获取限制：本次 [官方自动化文档](https://developers.weixin.qq.com/miniprogram/dev/devtools/auto/) 无法打开，npm 页面直开返回 403；仅通过搜索引擎返回的该官方包 README 内容核实上述有限能力。不同 npm 标签页缓存版本不同，因此不把搜索摘要版本号认定为已锁定版本；不依据第三方 MCP 包的宣传主张官方真机能力、当前兼容性、免登录或无人值守能力。真机支持范围和账号／服务端口前置条件均需下一次官方文档及实际环境核对。

## 测试证据应分层表达

- 单元测试：函数／类的业务规则与边界，依赖通常替身化；能很快检查金额、状态流转、权限判定等，但不证明数据库或外部系统联通。[Flutter 官方分类](https://docs.flutter.dev/testing/overview)
- 集成测试：实际组件之间的协作，例如真实服务进程与一次性数据库；应注明哪些仍是替身。运行在模拟器的整应用测试也是集成层证据，但并不自动覆盖真实外部服务。[Flutter 官方分类](https://docs.flutter.dev/testing/overview)、[Testcontainers](https://node.testcontainers.org/)
- 端到端验收：应声明实际经过的页面、服务、数据库和设备／环境；替身化登录、支付、短信只证明测试桩契约下的行为。Playwright 文档明确区分拦截并返回假响应的 mock 与真实网络访问，因此不能把 mock 通过当成对应提供商已接通。[Playwright Mock APIs](https://playwright.dev/docs/mock)
- MCP 是 AI 应用与数据／工具／外部系统连接的标准协议。是否能读写设计、启动模拟器、访问数据库取决于具体服务器、权限和执行环境；MCP 本身不是数据库、设备环境、测试框架或安全隔离边界。[MCP 官方介绍](https://modelcontextprotocol.io/docs/getting-started/intro)

## 建议分片（推断，未授权实施）

1. 先闭合外部仓库适配及允许命令／网络目的地的明确约束，用一个小业务后端验证“改真实业务代码→单元测试→独立复核→可核验证据”。
2. 再接本地真实数据库，验收创建／查询、约束失败、事务回滚和数据清理；需要网络／容器的步骤在授权和环境齐备后执行。
3. 再加 Web 与一条完整 UI→API→数据库链路；Figma 只在确有设计需求时接，不能成为第一轮后端试跑的前置。
4. 小程序、Android、iOS 按产品优先级分别建立工具链和设备证据；第三方账号、登录、支付等进入专用测试环境验收，避免把所有栈同时列为第一阶段必需。

资料存在只支持“技术路线可行”，不支持“MAEF 现已接入／可运行”。本轮仅运行准备材料校验 `python scripts/validate-kit.py`，退出码 0；它不验证上述工具或业务集成。
