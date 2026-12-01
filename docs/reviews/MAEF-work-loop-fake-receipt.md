# 接收快照：本实施包的范围基线

日期：2026-11-16。用途：固定本包起点，使后续范围检查相对接收快照而不是只比 HEAD。

- 项目：F:/projects/MAEF
- 分支：1-dev
- HEAD：ea65e438f4471e2ed972761e00bb12cb83e0542c
- 接收时未提交条目数：35
- 生成时间：2026-11-16T21:44:52+08:00

## 1. 接收时的未提交差异清单（全部保留，不 reset/clean）

`	ext
 M .sop/docs/design.md
 M .sop/docs/risk.md
 M .sop/reviews/design.md
 M .sop/state.json
 M .sop/tasks.json
 M docs/PROJECT_STATUS.md
 M docs/reviews/B1-session-binding-gui-slice-result.md
 M package.json
 M packages/maef-gui/src/index.ts
 M packages/maef-gui/src/reader.ts
 M packages/maef-gui/src/render.ts
 M packages/maef-gui/src/view-model.ts
 M packages/maef-gui/tests/view-model.test.ts
 M plugins/maef-desktop-panel/package.json
 M plugins/maef-desktop-panel/src/gui.tsx
 M plugins/maef-desktop-panel/tsconfig.json
 M vitest.config.ts
?? docs/reviews/B1-gui-boundary-fix-result.md
?? docs/reviews/B1-gui-ea65e43-review.md
?? docs/reviews/B1-gui-first-package-worktree-review.md
?? docs/reviews/B1-gui-review-fixes-result.md
?? docs/reviews/B1-package1-repair-worktree-review.md
?? docs/tasks/MAEF-first-self-hosting-next.md
?? docs/tasks/MAEF-minimal-work-loop-draft.md
?? docs/tasks/MAEF-work-loop-fake-implementation.md
?? packages/maef-gui/src/core-http.ts
?? packages/maef-gui/src/discovery.ts
?? plugins/maef-desktop-panel/src/bridge.ts
?? plugins/maef-desktop-panel/src/contract.ts
?? plugins/maef-desktop-panel/src/core-access.ts
?? plugins/maef-desktop-panel/src/main.ts
?? plugins/maef-desktop-panel/src/node-fs.ts
?? plugins/maef-desktop-panel/src/panel-controller.ts
?? plugins/maef-desktop-panel/src/panel.tsx
?? plugins/maef-desktop-panel/tests/
`

## 2. 关键文件摘要（SHA-256，字节长度）

| 文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| packages/maef-core/src/types.ts | 7835 | 9c9704f0b5b6d50b22bf409d92f9213bc29ddcad8cea6a58465121029b9b1123 |
| packages/maef-core/src/store.ts | 21370 | 30d1eb89c78cd64033ca27f57b0f179c61b1b1ff06c5cd0d452b67da654dceb6 |
| packages/maef-core/src/runtime.ts | 6422 | 2f20b1eebb635351dff00261d0e86482aa4e6184e12c2f79199a830a1dd64690 |
| packages/maef-core/src/migrations.ts | 3486 | 6c37ea31823d85e456d4aa91e3dfa150c88dbc9321af48bdc08fd71d953dd975 |
| packages/maef-gui/src/discovery.ts | 5069 | 26f92c10dfe4a6ac2a5b7fa7ab42f6553e07735678ef36d94aeac1c5fc4d5077 |
| packages/maef-gui/src/core-http.ts | 5424 | 52ce16e09521183edb0c58afd086995313dbe28452f88877a8849f11acc69d46 |
| packages/maef-gui/src/view-model.ts | 9603 | cc8b62db0fb0de83a25477c208bfd15715c007bd686b73e119cf743999d20608 |
| packages/maef-gui/src/render.ts | 2214 | 5d7be16a91d2c27beb3eeeb4a56e3ed8399d481b570ae7f2661e99f51c5bb727 |
| packages/maef-gui/src/reader.ts | 2557 | d6d709beb4834802542970468b825784122a06d70eb44a071cf1bccb33b47a49 |
| plugins/maef-desktop-panel/src/core-access.ts | 14353 | 24316fe734c51f0d8a36f66e7c8423aea3ad641e3fe5e840c70371839442c156 |
| plugins/maef-desktop-panel/src/bridge.ts | 2592 | 7fbf934f07ce4ca2c6426a57fd8ad06a9977562a6ea4878b52e1564578bc2f97 |
| plugins/maef-desktop-panel/src/contract.ts | 1587 | 71fcf14d36aaedfbcdcfb39eaffa6783661ab78c5a0640a1f482e637d891949e |
| plugins/maef-desktop-panel/src/gui.tsx | 3980 | c54697bbbf198ece098c69792b28ba95d5318989782ca2835d049cb172d340a3 |
| plugins/maef-desktop-panel/tests/bridge.test.ts | 15762 | dabf3a0773321fe12700ed44b6719bb4491d36ab71be4d2d0cd0ba019c836b90 |
| packages/maef-gui/tests/view-model.test.ts | 8678 | 7159cba948591d89178df9976120f804f09a0dab3a0d8c8772453567c47070c9 |
| package.json | 1463 | 6bca8389d467f033e86ecec52a6af9add835b08c40c644b6b2ae4f0da53eaa6f |
| pnpm-lock.yaml | 82174 | 926f69896f0e8fcb525e8eb17c9703532b3eb58588d90886e98e5ad87e094b2c |
| pnpm-workspace.yaml | 27 | 0fb360452b0231d114d0b0ad6cc76bb48fe528382f55827cf93739bf64ec79e1 |
| tsconfig.build.json | 210 | cf584a316f1c97754c120879b0736f5ac99ed3a429b4339ad25316d3d246b6e5 |
| tsconfig.json | 244 | 43ff8778b3a1900e89c9a88b47a19a79ddd89f419eabd68f74df6111ea9df9c3 |
| tsconfig.base.json | 603 | f2e7081c4f23e39046c196fbc9372b69f3418dd027871a3bfc3d24a0c5b3078a |
| vitest.config.ts | 872 | ffff0f43b6afb121f82014c9b8688f67b5fbe3e41d8b1ba8f76518f65ad2535b |
| eslint.config.js | 416 | a23175f0c9ac7f5503315ec613072d0fe8e65da2bd61501f56fcfc7da5280d59 |
| scripts/validate-kit.py | 5222 | 1dd4939d2a490f2e27b464c9d46726a149da88d340a4ee7ea4462b025b464b52 |
| .sop/tasks.json | 44617 | d35134f6071c50bacdb2ea1e607a15a43ca969bc26d1a85dc9ffd91c0c757d3d |
| .sop/state.json | 4983 | e3ea2fdf52512f4cc3fc0d9a66e852a95a6885f5b1de55950bbe9ed3934e4d6f |
| .sop/docs/requirements.md | 12411 | adaa41fbadfe50eb4b20afd9fdac49594791cf02fd9a5bb51f2cd1771d63efd8 |
| .sop/docs/design.md | 17360 | 502c5cb9b6384d727867c598a02b46c577255ef3bb69c99852ef4f42f074bd68 |
| .sop/docs/risk.md | 11642 | 42fee20dc911619192fc9f0dff1e0af31cdcf48962e3781f2dc012e44b0fde26 |
| .sop/reviews/design.md | 24842 | 6cd0d03953a77ca1a8b8a494b8b3a77891d0ae7a4ad31b62157ba43663264d29 |
| docs/PROJECT_STATUS.md | 26465 | 63678a3a87569a57af59b8b0da528aa64fb14c142bc7b94592bbdad3858a7561 |
| docs/reviews/B1-package1-repair-worktree-review.md | 6183 | c6b6de14790e4506a51ca86fd5ac892569a588f94054963aa325307614e45073 |
| docs/tasks/MAEF-work-loop-fake-implementation.md | 12795 | 9155eef61ecbf6297a931aebd5a49ec0142d0b712e15276331051bcf2412b6a5 |
| docs/tasks/MAEF-minimal-work-loop-draft.md | 38337 | 3c1f349ad4576dd7327b323e371f4ba77a405e8fc753adb834ad792855461e71 |
| packages/maef-core/src/util.ts | 1746 | a34569e46ff3d972da10d75f2991df82f15c77fc90f98a10dd922e95cb507ea0 |
| packages/maef-core/src/core.ts | 43914 | e9770d084c22db598efc39e34d014b9893e4e34a68930e44d83542719ff60727 |
| packages/maef-gui/src/index.ts | 155 | c89b852c716dc0603d9fe4d9d7558f565023b7cdc297e421bb3e2b19e409fd38 |

## 3. 本包允许改动的位置（与接收快照的差异必须落在此清单内）

- 新增：packages/maef-orchestrator/**
- 新增：schemas/work-loop-*.schema.json、examples/work-loop-*.json
- 修改：packages/maef-gui/src/discovery.ts（仅整份 scope 严格验证）
- 修改：plugins/maef-desktop-panel/src/core-access.ts（仅原生会话 GET 的有界 deadline）
- 修改：packages/maef-gui/tests/**、plugins/maef-desktop-panel/tests/**（对应回归测试）
- 修改：	ests/integration/**（仅合成的工作流/恢复/并发测试与替身夹具）
- 修改：package.json、pnpm-lock.yaml、	sconfig.build.json、itest.config.ts、eslint.config.js、pnpm-workspace.yaml（工作区/构建/测试/ lint 注册，不新增第三方依赖）
- 修改：scripts/validate-kit.py（已知清单与负例扩展，不删已有检查）
- 新增/修改：docs/tasks/**、docs/reviews/**、docs/PROJECT_STATUS.md
- 受控更新：.sop/tasks.json、.sop/docs/**、.sop/reviews/design.md、.sop/state.json、.sop/evidence/**（固定 SOP 引擎 .sop/runtime/** 不修改）

本包之外的任何文件出现在差异中即为越界，需要在本报告中说明。
