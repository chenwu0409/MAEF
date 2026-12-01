# 三角色独立模型实现交接（2026-11-24）

## 给负责人看的结果

现在 Morgan、Leo、Claire 可以分别指定 provider 和模型。Build 会询问三组选择；明确说本项目以后沿用才保存，换 Build 会话仍能读取。也可明确指定三人相同。默认本次，一次性改选不覆盖已保存默认。旧统一设置需要重新确认，不自动迁移；本轮没有替负责人选定或保存任何真实模型。

项目内桌面插件现在从每个角色的会话回读证明显示 provider/model，并显示核对时间；旧快照没有证据时显示未知，不把配置默认值冒充实际。外置 Web 看板此前只显示模型 ID，经负责人明确答复「允许这一处显示修改」后，现改为读取存储中的 providerID/id 一起显示。没有启动、重启或操作任何看板进程；已运行的 Web 进程需重新启动才加载新脚本，OpenCode Desktop 需重新加载插件才能显示新构建。未做真实界面目视验收。

## 使用方式

完整流程与角色映射格式：docs/plans/2026-11-23-role-model-selection.md。Build 固定入口 AGENTS.md 已改为指向该文档。标准入口为：

```text
node F:/projects/MAEF/packages/maef-cli/dist/cli.js model status --project-root <业务项目绝对目录>
node F:/projects/MAEF/packages/maef-cli/dist/cli.js work-loop prepare --spec <草案> --request <需求> --role-models <三角色映射JSON> --choice-source <实际答复引用>
```

仅负责人明确授权项目沿用时加 `--remember-model`。`maef model forget --project-root <目录>` 撤销整个项目沿用。改一个角色时，Build 读取原映射后按本次明确答复更新该角色、提交完整三组；缺角色拒绝，不由其他角色补齐。参数输入固化在 Build 项目入口规范与 CLI 准备流程，不是原生 GUI 新增弹窗。

## 实现与范围

- adapter/role-models.ts：三角色完整映射及严格解析；沿用已有核实路线表，不复制路线规则。
- runner/model-choice.ts：项目偏好 v2（按真实项目路径隔离）；旧 v1 不自动视为三角色授权。偏好目录已忽略提交。答复引用由操作者转录，不等于密码学人类认证；偏好不是执行、费用、预算、扩权或发布批准。
- runner/prepare.ts / round-spec.ts 与根 schema：冻结三角色映射、每条路线的凭据变量名、配置、scope、选择来源；同 provider 多模型合并，不互相覆盖。provider 旧字段仅兼容主角色，role_models 是新准备的完整选择；新旧材料不可混配，变更需新摘要和批准。
- runner/run.ts：所有选中路线凭据存在才占用尝试；仅向子进程提供所选路线变量，逐角色模型就绪检查。本轮测试只有合成字符串，不读取实际凭据。
- CLI / orchestrator/team.ts：创建、意图记录、原生回读与恢复逐角色核对；已绑定的模型不能通过改配置热切换，不一致拒绝，无自动重建或回退。无 role_models 的历史冻结包保留兼容，旧模拟恢复缺模型时不虚构模型证明。
- progress 快照 / GUI / Desktop：使用 nativeProof 的 provider/model 和 verifiedAt，绝不把整轮一个值填给三人。
- 外置 Web 脚本 C:/Users/<user>/Desktop/MAEF面板/maef-live-panel.mjs：仅一处解析行替换，显示实际存储的两个字段；缺任一项显示 unknown。修改前后摘要与窄范围片段见 build/role-model-web-panel-change.json。最初修改被自动审批拒绝，未执行；负责人随后明确批准，才执行成功。

## 验证读数

- 最终完整回归：1469 项，1468 通过、0 失败、1 跳过；退出 0。证据 build/codex-role-model-final-20261124.json。
- 失败路径与功能覆盖：三角色不同模型（含两个 provider ID、同 provider 两个模型）、实际 HTTP 创建参数、逐角色回读证明及看板快照、scope 不符零创建/零派发、模型回读不符零提示、项目跨进程沿用、旧统一记录需确认、缺失角色拒绝、缺第二路线凭据不占尝试、只注入已选变量、配置/冻结值不符拒绝、模型未知不伪造。
- typecheck 0，build 0，改动代码与新测试定向 eslint 0；桌面插件 typecheck/build 均 0；外置 Web `node --check` 0。构建提示 inlineDynamicImports 弃用告警，未据此改依赖。
- validate-kit 0：14 schema / 14 正例 / 125 反例 / 50 卡 / 17 release 必需 AC；runtime/L4 NOT_RUN、人类验收 pending。
- L2 audit 0；guard 1：既有 risk 未就绪、同步过期及本轮 requirements/design 范围变化。未重绑人工复核摘要来追绿。整库 lint 与安全依赖审计未在本包重新运行，不宣称全局门禁全绿。

过程中第一次全量回归出现 3 个旧模拟恢复测试失败：新核对要求模型，但旧模拟历史恢复没有模型字段。最终保留历史无 role_models 包的兼容，未知值不生成模型证明；所有新版 role_models 包仍严格要求逐角色模型及原绑定一致。新旧边界一起复跑通过；未删测试或跳过新检查。

唯一跳过仍为 Windows 文件符号链接权限案例，不算通过；没有真实模型能力或完整 OS 隔离的声明。

## 边界与后续

当前路线表只核实 MiniMax START/GO 两个 provider ID，支持三角色分别选取它们及不同模型；这不代表其他供应商路线已经验证。新增 provider 须核实登记，不能自动套用凭据。

真实团队运行、模型是否胜任角色、实际套餐扣量、已运行看板的重新加载及目视验收未执行；没有新模型请求、真实凭据读取、业务仓库修改、Git 写入、push、部署、发布或生产访问。根 policies/coding-team.json 正文字节未改。规范与模型实例配置继续分离。B1-S1-AS 保持 in_progress/pending，release 必需列表不变，未自签产品验收。
