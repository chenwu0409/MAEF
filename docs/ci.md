# CI / CD：同一套步骤，本地默认跑，可以切到 GitHub Actions Runner 跑

这份文档回答三件事：**这套步骤是什么**、**本地怎么跑**、**怎么切到 GitHub 上跑**。

## 一句话

步骤只有一套，写在 `scripts/ci/` 下；开关决定它**在哪里跑**、**结果怎么报**。默认在本地跑。

```powershell
pnpm run ci              # 本地跑（默认）
pnpm run ci:github      # 同一套步骤，切到 GitHub 的报告方式
node scripts/ci/run.mjs --target github    # 等价的写法
node scripts/ci/run.mjs --list             # 看有哪些步骤
node scripts/ci/run.mjs --only sast,dast   # 只跑其中两步
```

开关的读取顺序：**命令行 `--target`** → **环境变量 `MAEF_CI_TARGET`** → **默认 `local`**。

## 步骤清单

| 步骤 | 做什么 | 门禁性质 |
|---|---|---|
| `environment` | 报出 Node 版本、提交号、分支、工作树是否干净 | 记录，不拦 |
| `typecheck` | `tsc -b` 全量编译，类型必须过 | 拦 |
| `lint` | `eslint packages tests --max-warnings 0` | 拦 |
| `test` | `vitest run` 全量用例 | 拦（已知未修的失败单独记账，见下） |
| `sast` | **静态门禁**：依赖审计 + 密钥扫描 + 产品源码静态规则 | 拦 |
| `dast` | **动态门禁**：真的起一个 Core 控制面，用 HTTP 打它 | 拦 |
| `package` | 打包发布件（CD）：`scripts/pack/pack-release.mjs` | 拦 |

每次跑完都会写一份报告：`build/ci/report-local.json` 或 `build/ci/report-github.json`。

## SAST（静态门禁）

`scripts/ci/sast.mjs`，三部分：

1. **依赖审计**：`pnpm audit --json`，high/critical 出现即红；判词与 `scripts/security-gate.mjs` 用的是同一个函数。
2. **密钥扫描**：扫**已入库**的文件（`git ls-files`），命中写死的凭据字面量即红；负责人已接受的例外写在 `security-baseline.json`（带失效日期，过期后重新计数）。
3. **产品源码静态规则**：`packages/`、`plugins/`、`tools/` 的源码里不允许 `eval(`、`new Function(`、shell 字符串执行；另外**任何已入库文件里的本地路径都不允许出现中文账号名**（`C:\Users\<名字>\...`）——这条就是脱敏的守门人，以后再写回真名会当场变红。

## DAST（动态门禁）

`scripts/ci/dast.ts`，不用任何 mock：真的起一个 MAEF Core 在回环地址上，然后像一个攻击者那样去打它的 HTTP 面。13 条探针，每条都断言**该拒的必须拒**：

- 不带令牌 → 401；令牌错 → 401；令牌前缀 → 401；
- 伪装 Origin → 403；不支持的契约版本 → 400；
- 授权后 `/v1/info` → 200 且带契约版本号；
- 契约外的字段 → 400；相对路径的项目根 → 400；超大请求体 → 413；
- 路径穿越 → 404/400；停掉别人的 Core → 409；
- 拒答里不许出现机器路径、栈帧、stack 字段；
- 未知路由 → 404。

## 测试那一步怎么算过

仓库里有几条**先前轮次就存在**的失败（本机环境相关：PowerShell 权限、超时、git 调用方式），不能因为它们让整条 CI 永远是红的，也不能假装它们不存在。

做法是记账：`ci/known-failures.json` 逐条写明「哪个文件、哪条用例、为什么还开着、什么时候复审」。CI 的判词是：

- 出现**不在账上**的新失败 → 红灯；
- 只有账上的老失败 → 绿灯，但每条都会打印出来（`known failure (still open)`），GitHub 上也会作为 annotation 出现在 PR 里。

账上的失败一旦修好，请从账本里删掉对应条目。

## GitHub 上怎么跑

`.github/workflows/ci.yml` 已经写好，两个 job：

- `build and cases`：`environment,typecheck,lint,test,package`，跑完把发布件作为 artifact 上传；
- `static and dynamic gate`：`sast,dast`。

两个 job 调的都是同一份 `scripts/ci/run.mjs`，只是 `--target github` 和 `--only` 不同。**步骤本身没有第二份实现**，所以本地绿了，GitHub 上不会跑出另一套结果。

Runner 用 `windows-latest`：这个程序的目标平台就是 Windows x64。

## 要不要真的卡住合并

工作流本身只是「跑起来并报结果」。**要不要让 PR 必须绿了才能合并，是仓库设置里的分支保护规则**，那属于负责人对仓库的决定，助手不代设。负责人同意后，在 Settings → Branches → 分支保护规则里，把 `build and cases` 和 `static and dynamic gate` 设为必需检查即可。

## 已知限制（如实记录）

- 本机没有 Docker，DAST 不是用容器化的扫描器打的，而是针对本项目真实控制面写的黑盒探针；
- `package` 这一步依赖仓库自带的打包器，它会把工作树里未提交的改动算进构建身份里；
- 已知失败账本 `ci/known-failures.json` 里的条目都会带失效日期，到期后 CI 会重新把它们算成新的失败，需要负责人复审。
