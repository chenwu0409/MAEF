# 五项收口复核：三项关闭，两项同根因路径仍需补齐

日期：2026-11-17。范围为 `docs/tasks/MAEF-native-work-loop-adapter-repair-closure.md` 五项与受影响路径；`b1-dev`，基线 HEAD `ea65e43` 加当前工作区。**暂不签发真实三角色运行，不插入统一底座实施。**

## 结论

| ID | 本轮复核状态 |
|---|---|
| NWL-06 | **关闭**。非法地址继续拒绝，原反例的userinfo虚构密码不再进入check/异常/CLI输出，重定向仍禁止 |
| NWL-07 | **关闭**。取得租约后的构造、开库、建队和执行均在外层finally释放保护内；异常与正常路径有行为验证 |
| NWL-09 | **关闭**。CLI与实际start共用checkStartFacts，项目/任务引用和输入在租约、建库、建会话之前检查 |
| NWL-05 | **尚未完整关闭**。顶层provider/settings覆盖已拒绝，模型条目中的受支持覆盖字段仍未核验 |
| NWL-11 | **尚未完整关闭**。冲突落盘与不自动清除已修复；新人工复查函数却可在404时自动创建 |

旧已关闭项保持关闭。这里不重新解释它们、不扩大功能要求，也不把“真实运行未做”本身登记为缺陷。

## Standards 轴：NWL-05 的模型级覆盖

`provider-route.ts:166` 限制了provider顶层字段、之后也限制settings，却没有检查允许的 `models` 内部定义。CLI `work-loop-commands.ts:496–501` 仅确认存在模型键。

本助手实际调用修复后的 `checkProviderRoute`，提供合法 GO/canonical/env 引用，但模型条目加入：

```json
{
  "MiniMax-M3.1-Flash": {
    "package": "unverified-package",
    "settings": { "baseURL": "https://outside.invalid" }
  }
}
```

结果为 **routeAccepted=true，problems=[]**。检查纯本地，未向该地址发请求。

固定2.3.0客户端 `types.d.ts:3500–3518` 明确支持模型级modelID/package/settings/headers/body/variants等字段，因此这不是猜测未知扩展。顶层路线合法不能排除模型级更换实际运行路径。同名active目录也不能证明该覆盖是已批准的。

这属于NWL-05原先“未核实package/端点不得通过”的同根因嵌套路径；前轮检查未覆盖到这一层，本次补齐，不新增ID、不要求通用provider系统。最小做法是仅接受本路线已验证的空模型定义，未核实的模型覆盖一律失败关闭；今后取得证据再登记更多形状。

## Spec 轴：NWL-11 的“批准复查”扩大为创建

`team.ts:594–600` 说明人工操作是重新回读已有Session，证据文字也是“may be looked at again”；`approveBindingConflictResolution` 在约622行却将绑定改为 `planned`。`ensureTeam` 看到planned加404，按“从未尝试”处理，会调用create。

本助手用内存SQLite和内存网关实际执行：

1. 成功初始化团队；
2. 模型回读变成错误值，进入持久conflict；
3. 删除替身中的该Session；
4. 调用人工函数，虚构备注明确写“只复查已有记录，不批准创建”；
5. 再次ensureTeam。

结果：**priorOutcome=conflict、outcome=ready、extraCreates=1**。这是本地替身，没有创建真实会话。

冲突持久化原反例确实已修好；该新增人工恢复路径没有保持同一授权边界。人工同意“复查”不自动等于同意“重建”。本包只需使复查后404继续阻塞；匹配时可按已批准复查恢复绑定；保留历史。无需增加命令面，也无需本包实现重建功能。

## 独立验证

- build：退出码0。
- 根Vitest：**539/539，35文件，退出码0**。
- validate-kit：退出码0，12 schema、12正例、87负例、12任务卡、17 required AC。
- 两条额外反例均由本助手实际执行，结果如上；未改应用代码、未启动原生实例/Session/模型、未读取真实凭据或旧native lab9/4账本。
- 原报告清楚区分首次不忠实的红证据与修正测试后实际取得的红；本助手不把历史回退过程当作自己见证，也不因如实更正而重复要求整包回退。

本次被审关键文件SHA256：provider-route.ts `48bbba15c005f6689c028569b450849fc91ae855c94b77c0799c1f5255c3418e`；team.ts `2684bdf7526669ef5626d8ccd914c5ab86cd9793e670acb0d2a86ba7950ecb16`；store.ts `8409e4a4d85b0472d7011f4e8f49badd148e9526b76724bca14291201ff17459`；work-loop-commands.ts `21d843ea795d6ff794ab23235cd6d7dc816bc164d7ac443c4e08d987093ac8fa`；native-url.ts `b48b8c73e7f210dc8b7689d08aebd7b7a0f4e576116160afbad89433a1504d94`。

## 给OpenCode的最小后续范围（待负责人转交）

仅补NWL-05、NWL-11，已经关闭的NWL-06/07/09及更早项不重做。

1. 模型条目按已核实形状核验；至少覆盖模型级package/settings/headers/body/variants等绕过，不能只挡示例字符串。可明确只支持已验证空对象，不为此引入新provider或依赖。
2. 区分“允许复查”与“允许创建”。批准复查后404保持阻塞、零create；原记录完整匹配时按获准复查恢复；不匹配仍conflict；历史证据保留。原有未知创建不重发及ready不回退意图的保护不变。
3. 用上述两条忠实反例先红后绿，并覆盖合法配置、正常恢复、未知结果、冲突保留等受影响回归。完成后运行根verify、validate-kit及固定SOP检查；只记录实际数量与退出码。
4. 允许范围为provider-route/配置接线、team/store必要恢复逻辑、相应测试与结果/SOP事实文档；不修改角色底座正文或运行时资产，不新增恢复CLI，不扩大release，不代签人工验收。
5. 不运行真实OpenCode实例、Session、提示或provider调用；不读取凭据/日常会话/旧9/4账本，不改历史原始证据或预算，不提交/push、发布、部署或访问生产。

结果写入 `docs/reviews/MAEF-native-work-loop-adapter-two-paths-result.md`，交回独立复核，不能自动进入底座或真实团队。两条收口后，接线修复应退出队列；下一步再处理负责人待审的唯一底座，不再重复单会话回显。
