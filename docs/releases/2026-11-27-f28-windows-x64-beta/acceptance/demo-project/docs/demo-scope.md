# 演示轮的范围（事实）

- **本轮只做一件事**：在演示项目上给算术工具加一个 `multiply(a, b)`，并让三个真实角色走完一轮。
- **改动落点**：`src/calc.js`（新增 `multiply`，`add` 与 `subtract` 的行为一个字不动）与 `test/calc.test.js`（新增一条 `multiply` 用例，正数、负数各覆盖一次）。
- **写面**：只有上面两个文件。复核者只在自己的验证目录 `build/verification/maef-reviewer/` 里写证据；编排者零写入。
- **验证方式**：唯一验证命令 `node --test test/calc.test.js`；修改者自己跑一次，复核者**独立**再跑一次。
- **不碰**：`.sop/**`、`maef/standing-grants.json`、`package.json`、项目之外的任何路径；不做 Git 写入；不调云厂商；不访问生产环境。
- **判据**：三条验收条目（DEMO-AC-001／002／003）各有三态结论；拿不到可核对证据的一律写「未验证」，不写「通过」。
- **判据原文**：`docs/criteria/` 下有三份判据原文的副本（`DEMO-ACCEPTANCE.md`＝12 条要验清单，`CHAIN.md`＝四个环节、暂停接续六条、清理核对十二条，`CHANGE.md`＝改动本身与三条验收条目的正文）。副本与发行目录里的原文同源同内容，角色按 `docs/**` 读面读它们。
- **签字**：轮末的人工验收由负责人本人签，助手不代签。
