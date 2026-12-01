# 三角色分别选择模型（2026-11-23，2026-11-24 已实现，真实运行待单独批准）

负责人澄清：Morgan 重推理与拆解，Leo 重编码与执行，Claire 重独立验证与安全。三人应各自可指定 provider 和模型，也允许负责人明确指定相同配置。上一版统一模型实现是阶段状态，不是最终约束。

## 使用方式

Build 确定项目后读取三角色设置。没有有效沿用授权就一次询问三人的 provider/model，可只补问缺失角色。默认本次；明确授权项目沿用才保存，换 Build 会话同样可读；按角色改选、取消可用。现有统一选择须经人确认三角色对应后再迁移。Build 自身模型不代表团队模型。保存偏好不批准任务、费用或增加预算；不自动换模型/套餐，不热改在途运行。

## 最小实施范围

1. 将当前唯一的模型配置从整轮一组扩展为以 orchestrator/builder/guardian 为键的三组设置，贯通 prepare、冻结材料、批准范围、凭据环境引用、有效模型目录检查、会话创建、现有绑定回读和发送。每角色核对其自身配置，不能把一组默认补给缺失角色。多 provider 时合并实例配置，避免同 provider 下不同模型互相覆盖；只接受已有核实路线，新增路线另核实。
2. 继续使用现有底座，不在角色正文中复制模型设置；角色与模型实例配置分离。历史冻结运行和批准保持可查，不改写旧证据；新角色配置变动重新准备和批准。
3. 看板逐人显示 provider 与模型。数据来自各角色会话创建后的回读确认，并带核对时间；仅有配置时明确写为配置值/未核对，读取不到写 unknown。不能再把整轮配置给三人填同一值。检查 Desktop 与 Web 的实际数据链路和展示，复用已有字段即可，不顺带重做 UI。

## 验收

- 合成服务收到三组不同配置，分别对应三个角色；同 provider 不同模型及不同 provider 两种组合均验证；消息派发不意外覆盖会话配置。
- 保存/新会话沿用/只改一个角色/取消/缺失/旧统一设置迁移均按上述范围工作；模型不匹配拒绝，其他角色不能代填。
- 看板三个角色分别呈现回读确认的两项参数，配置与实际不符和不可查有明确提示，不显示伪造确认。
- 定向测试与必要回归；无需为此调用真实模型。真实运行另用负责人批准，不扩大现有风险例外。

## 本次核查事实

team.ts 的 TeamSpec.model 与 CLI config.provider_id/model_id 当前是统一配置。CLI sessionsOfTeam 把同一 model 参数填给所有绑定；Desktop panel-view.ts 的 sessionStatsText 有模型标签，但不能据此认定已逐角色显示实际 provider/model。Web 本次未核实，不声称已经支持。启动模型选择上一轮技术测试通过，不等于本次新目标实现。

任务状态仍以 .sop/tasks.json 为准，本文件不是另一份任务账本；本次实现已由负责人明确授权 Codex 修改代码；未启动真实团队、未调用模型。

## Build 执行入口（当前）

1. 确定目标项目后运行 `node F:/projects/MAEF/packages/maef-cli/dist/cli.js model status --project-root <业务项目绝对目录>`。
2. 若 requires_confirmation=true，询问负责人 Morgan、Leo、Claire 各自的 provider/model；可一次回答三行，也可明确三人同一组。旧统一偏好不会自动变成新版授权。项目沿用须明确同意；默认本次。不要从 Build 会话自身模型推断。
3. Build 把答复写成下列角色映射文件，字段键使用内部角色名；只含 ID，不写凭据。凭据只由 runner 按已核实路线从运行环境取得，不在对话读取或输出。

```json
{
  "orchestrator": { "provider_id": "<负责人指定的provider ID>", "model_id": "<负责人指定的模型ID>" },
  "builder": { "provider_id": "<负责人指定的provider ID>", "model_id": "<负责人指定的模型ID>" },
  "guardian": { "provider_id": "<负责人指定的provider ID>", "model_id": "<负责人指定的模型ID>" }
}
```

```text
node F:/projects/MAEF/packages/maef-cli/dist/cli.js work-loop prepare --spec <草案路径> --request <原始需求路径> --role-models <角色映射文件> --choice-source <实际用户答复引用>
```

只有明确授权项目以后沿用时才加 `--remember-model`。保存的是整个三角色映射；要改其中一个角色，先读取原映射、按负责人的新答复修改该角色，再提交完整映射，不改另外两人的值。撤销整个项目沿用使用 `maef model forget --project-root <目录>`。一次性改选不覆盖已保存的默认；不热切换已经冻结或在途运行。

4. 新 Build 会话读取同一项目设置，告知三个沿用值；prepare 自动取有效设置，不再重复询问。无效或损坏时重新问。偏好仅是默认设置，操作者转录的 source 不是密码学身份认证，不批准任务、花费、扩权或发布。
5. 使用 prepare 返回的新 spec/digest，按既有流程审批和 plan/run。新参数不能套用旧批准。正常准备总是写完整 role_models；旧冻结轮次无此字段时保留旧行为，不改写历史证据。

当前路线能力仍仅为仓库已核实的 MiniMax START/GO 两个 provider ID；分别配置的机制已通，但这不表示任意新供应商路线都已验证。其他 provider 必须先核实登记，不自动借用某个套餐。运行实例会逐角色检查模型目录、路由和回读，缺一个角色的凭据也在占用尝试前拒绝。

偏好保存在 MAEF 工具根 `.maef/preferences/models/` 下，按业务项目真实路径分开；已忽略提交。规范正文仍只有 policies/coding-team.json 一份，模型是实例设置，不复制角色规范。

桌面插件显示各角色会话回读得到的 provider/model 及核对时间；旧快照没有核对时间明确显示未知，不用整轮默认值补齐。外置 Web 脚本经负责人另行批准，只改读取到的原生会话 providerID/id 显示，不等于新增运行功能。
