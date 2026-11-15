# 准备包计划

## 范围与顺序
唯一任务账本 ../tasks.json；Phase 0→Phase 1。每个故事的 checklist 是内部步骤，不单独建任务、提交或 checkpoint。架构与安全故事可独立评审，但当前由一个执行 Agent 顺序维护账本。

## Quickstart
按 README 在解压目录验证、盘点。这里没有 SOP runtime、project.json 或 state.json，因此不是已初始化 SOP 项目，不可直接宣称 guard/L4 已通过。

## 开发落点
任务 implementation 数组列计划交付路径；tests 数组列脚本或人工步骤。任务 evidence 数组列未来证据路径，初始不存在且不可通过 task verify。任何结果必须存实测日志，不能使用 examples 中的伪哈希。

## 状态
所有任务 planned/pending。本次只制作准备材料；没有任何 MAEF 应用代码。Phase 2 需后续授权与设计/安全审查。新 SOP 项目中按来源手册补齐其余材料、同步与命名 Git 基线；当前包不伪装成 L4 成品。

## 本地迁入更新（2026-11-15）
用户已授权准备材料迁入 F:/projects/MAEF；原包保留。新增产品需求/宪法/规约和安全方案见 docs/PROJECT_STATUS.md。任务状态不因迁入而推进；未执行 SOP init 或任何 Git 写入。
