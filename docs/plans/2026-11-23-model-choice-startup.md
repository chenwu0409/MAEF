# 启动时确认 provider 和模型

> 负责人后续澄清（2026-11-23）：本文件下文的统一模型是上一版已实现行为，已被新目标替代，尚未完成新实现。目标为 Morgan、Leo、Claire 各自一组 provider/model；Build 首次分别询问，可明确选择三人相同；只有负责人明确授权的项目角色设置才能跨会话沿用。已有统一偏好不得静默升级成三角色的新授权。新需求详见 docs/plans/2026-11-23-role-model-selection.md。

Build 对话负责向负责人确认两个参数：provider 与模型。三个角色统一使用这组参数；Build 个人助手本身的模型不自动成为团队模型。当前只支持已核实的 MiniMax START／GO 路由，不静默放开其他 provider。

## Build 的固定步骤

1. 先确定目标项目。只读查询 `maef model status --project-root <业务项目目录>`；正常 MAEF 工具目录由程序定位，测试或独立框架目录可显式传 `--framework-root`。
2. 没有有效沿用设置时，向负责人提出一次简短问题：“这次三个角色用哪个 provider 和模型？默认仅本次；如需本项目后续沿用，可一起授权。”收到答复才继续。可展示已核实的名称与ID对应，不靠猜测把一个模型或套餐换成另一个。
3. 负责人只指定两个参数时，只用于本次。明确说本项目以后沿用时，才能加 `--remember-model`。`--choice-source` 是实际用户答复的引用，由Build如实记录，不需要用户手填技术参数；不能伪造一条用户答复。
4. 已有有效沿用授权时，Build 告知“沿用已授权的 provider／模型”即可，不重复询问。prepare 会读取同一份项目设置，新 Build 会话也能用；不是靠旧会话聊天记忆。
5. 改选时重新确认两项与本次／继续沿用的范围。只改本次不会覆盖原先的项目默认。取消沿用执行 `maef model forget --project-root <目录>`；以后又要询问。

这是 Build 对话里的确认，不是新增 Desktop 弹窗。程序在没有明确选择或有效项目沿用设置时，会返回 model_selection_required 和问句，并在写运行材料／发起模型请求之前停止。

## 使用方法

```powershell
node F:/projects/MAEF/packages/maef-cli/dist/cli.js model status --project-root <业务项目绝对目录>
# 收到真实答复后，将两个参数传给准备入口；默认仅本次。
node F:/projects/MAEF/packages/maef-cli/dist/cli.js work-loop prepare --spec <草案> --request <原始需求文件> --provider <实际provider-id> --model <实际model-id> --choice-source <实际用户答复引用>
# 只有明确授权以后沿用时，在同一命令追加 --remember-model。
# 后续已有有效设置，无需重复指定参数：
node F:/projects/MAEF/packages/maef-cli/dist/cli.js work-loop prepare --spec <新草案> --request <新需求文件>
# 取消沿用：
node F:/projects/MAEF/packages/maef-cli/dist/cli.js model forget --project-root <业务项目绝对目录>
```

prepare 返回 model_selection，显示实际参数、来源、是否沿用；这些参数写入实际配置、范围、轮次说明和最小 provider 配置，之后的材料摘要和原有运行批准绑定它们。原生三角色 Session 创建及回读使用同一组参数，模型不存在／不可用仍由原有目录和运行时检查拒绝，绝不自动切换。

## 沿用设置的范围

设置在框架目录 `.maef/preferences/models/` 下，按目标项目真实路径的摘要隔离。只存非秘密的两个参数与答复引用、沿用标志和时间；不存API Key，不另建任务状态。损坏、撤销或指向链接的设置一律视为没有有效沿用授权，重新问，不采用草案里残留的模型。

本机设置由操作者依据真实答复维护，不是密码学签名的身份凭证，也不能代替绑定摘要的执行批准。模型沿用不授权新增任务、权限、金额或付费渠道；START／GO的凭据变量依现有已核实路由确定，不复制凭据值。

改选或取消只影响后续准备，不热切换在途 Agent，也不改已冻结的任务。若已生成材料后要换模型，保留旧材料，按既有新材料／新摘要／新批准流程处理。错误、额度耗尽时不自动改默认或切套餐。

本次只是实现选择机制，未替负责人选择任何实际默认模型，也未创建真实项目的沿用授权。

## 2026-11-24 实现已升级

当前入口已改为三角色独立选择。本文的统一参数只是明确选择三人相同时的兼容方式，旧版统一沿用记录需要重新确认。现行使用说明以 [角色模型选择](2026-11-23-role-model-selection.md) 为准。
