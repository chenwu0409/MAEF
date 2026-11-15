# 来源与差异核对
核对日期 2026-11-15，Asia/Shanghai。

## 已核实来源
- [SOP 主线提交](https://github.com/chenwu0409/vibe-coding-sop/commit/f70a8d66c0faa4f02762f6e6d4f734957f16aa45)，VERSION=0.3.7，主线 HEAD 经 GitHub 连接器 GET 核实；本地 F:/projects/vibe-coding-sop 的 HEAD ref 同值。sop.py 本地 SHA256 见 source-lock。工作区是否干净未证实：git 只读 status 被权限拒绝；未提权或写入。
- [分支](https://github.com/chenwu0409/vibe-coding-sop/tree/91e5703aeb8e853a727324fa5707a6dd6eb377f3)，VERSION=0.3.4。GET compare 分支→主线为 diverged：主线相对分支 ahead=2、behind=18，并非可简单当成旧主线。比较涉及 workflow/protocol、任务/计划模板、阶段手册、sop.py 与回归测试；不合并、不迁移源仓库。
- [MAEF 基线](https://github.com/chenwu0409/MAEF/tree/ff551e87610cd467838c52e6abc396985e2757f0) 仅 LICENSE；本地 F:/projects/MAEF 为空。本包未写入该路径。
- 桌面快照 VERSION=0.3.3，README 还称 0.3.0，不能代替当前主线。

## 与 MAEF 草案的修订
L 档不是 Multi-Agent 档；L0–L4 不是 Phase 0–4，L3=准备实现，L4 包含编码/验证。当前建设串行，目标默认并发 2/上限 3 是 MAEF 待实现约束。
任务按用户故事或独立缺陷组织，schema/端点/文件是 checklist。tasks v2 必须保留 release.required_task_ids/required_ac_ids 和 implementation/tests/evidence/verification 数组/状态。普通源码迭代不机械重做所有人工复核，语义/契约/required AC 变化按实际影响重审。
0.3.7 README/05-validation 对定向和全量门禁规定更细；workflow 较早段仍有“故事结束全量”的宽泛措辞。对共享协议/安全本包采用全量，独立静态材料采用定向并明确其不能代替发布全量。最终发布仍绑定当前全量证据、真实平台/环境和人工审查。
OpenCode V2 网络客户端/嵌入 SDK、配置、API、认证和 GUI Experimental 边界见 docs/opencode-capabilities.md。原草案示例不能直接当本机已验证 API。

## 仍缺失的原始材料
read_thread 返回 5 个近期 turns、attachments=[]；草案仅 20,000 字符预览，保留在 conversation-build-draft-preview.md，不能声称全文复核。两份上传文本没有返回，当前核对的是用户补充链接后的仓库主线/分支原文，不是附件逐字节比较。P0-001 仍须取得两文件并记录哈希/差异，或由负责人明确确认仓库替代基线。没有把该项写为通过。

## 能力证据等级
Verified-source = 查阅官方文档或锁定源码；Proposed = MAEF 设计；NOT_RUN = 本机/远程未实测。所有 OpenCode 执行、SDK 编译、认证、权限与 GUI 集成检查目前 NOT_RUN。结构验证仅覆盖本包，不是 SOP L4 通过或安全认证。
