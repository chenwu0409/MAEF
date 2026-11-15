# 初始化预案（当前不执行）
当前用户禁止编辑任何仓库。以下命令仅供后续明确授权在全新独立目标使用，绝不指向已有 F:/projects/MAEF。

先确认源副本 VERSION=0.3.7、HEAD=f70a8d66c0faa4f02762f6e6d4f734957f16aa45、无未审阅修改。使用从该提交获得的完整 SOP 源副本，而不是改其 VERSION 或覆盖原仓库。目标必须不存在 `.sop`，入口使用 SOP-AGENTS.md 避免冲突。

```powershell
python F:\projects\vibe-coding-sop\sop.py init C:\MAEF-implementation-sandbox --name MAEF --profile L --risk high --stack full-stack --module research --module regression --module development --agent-file SOP-AGENTS.md
```

init 将创建本地 Git 和 SOP runtime；这属于后续授权动作。先 init 后逐文件审阅合入本包，禁止整包覆盖 `.sop`。保留生成的 project/state/core/runtime/tests 和阶段手册必需标题；合入任务/AC/准备文档时保留字段与原规则。AGENTS.md 显式引用 SOP-AGENTS.md；不要丢弃任何入口。

配置真实 test/build/lint/security/integration 参数数组与 release_gates，禁止空壳 echo/exit 0。准备阶段没有应用 build/integration，不得伪造为通过；正式实施时补齐。审阅目标目录全部变更和密钥，手工选择文件暂存；新库无 HEAD 时才可 baseline --commit-initial，已有干净 HEAD 用 baseline。当前不执行上述提交。随后 guard/check 得到真实阻塞，按 L0→L1→L2→L3 路由完成材料。

本准备包 `.sop/tasks.json` 为 seed，不是可直接 init 的项目。现有初始化项目应对比合并，不能覆盖自己的任务、release 或证据。
