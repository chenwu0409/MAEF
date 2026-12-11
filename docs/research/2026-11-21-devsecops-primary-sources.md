# 精简 DevSecOps 官方来源核对

核对日期：2026-11-21。性质：**讨论来源笔记，不是实施任务、配置变更、工具安装、模型调用或运行授权**。仅浏览官方来源和读取项目材料；未安装/运行下列扫描器，所有 MAEF 集成效果均为 NOT_RUN。本文不复制或修改角色职责，角色规则仍只以 `policies/coding-team.json` 为权威。

## 标准分工与状态（Verified-source）

| 来源 | 已核实事实 | 对 MAEF 的建议（Proposed） |
|---|---|---|
| [NIST SSDF 1.1](https://csrc.nist.gov/pubs/sp/800/218/final) | SP 800-218 最终版，2022-02 发布；提供可融入生命周期的安全开发实践。 | 用作过程基线，连接需求、设计、验证、漏洞响应和证据；不把一次扫描称为 SSDF 合规认证。 |
| [NIST SSDF 1.2 初始公开草案](https://csrc.nist.gov/pubs/sp/800/218/r1/ipd) | SP 800-218r1 页面仍明确标 Initial Public Draft，发布 2025-12-17，意见期 2026-01-30 截止。意见期结束不等于最终版发布。 | 跟踪差异，不静默取代 1.1 最终基线。 |
| [OWASP SAMM](https://owaspsamm.org/model/) | v2 模型为五个业务功能、十五项安全实践；用于评估改进安全过程；内容许可 CC BY-SA 4.0。 | 按短板逐步改进，不为初期项目铺设全量成熟度项目。 |
| [OWASP ASVS](https://asvs.owasp.org/) | 官网列 5.0.0 为稳定版，发布 2025-05-30；面向 Web 应用和服务的安全要求与验证。 | 选择适用认证、授权、输入处理、日志和 API 项；CLI/文件系统/进程权限另做专项威胁验证，不能宣称 ASVS 覆盖全部本地框架风险。 |
| [OWASP Agentic Top 10 发布](https://genai.owasp.org/2025/12/09/owasp-genai-security-project-releases-top-10-risks-and-mitigations-for-agentic-ai-security/)、[2026 项目更新](https://genai.owasp.org/2026/09/01/owasp-genai-security-project-unveils-2026-top-10-for-llm-applications-new-agent-control-standard-and-sponsors-as-community-tops-30000-members/) | 官方提供 Agentic 风险及缓解指引；2026 更新还宣布 LLM Top 10 2026、ACS 加入项目。 | 用作威胁库：目标劫持、工具误用、身份权限、动态供应链、记忆污染、跨 Agent 消息、级联失效。不要把通用清单或新标准公告视作本项目控制已实现的证据。 |

## 工具能力、边界与数据流（Verified-source + 明示建议）

| 工具/材料 | 官方能力与限制 | 精简采用建议（Proposed，需后续授权） |
|---|---|---|
| [Gitleaks CLI](https://github.com/gitleaks/gitleaks) | MIT；提供 git、dir、stdin 模式，git 模式读取提交补丁，支持 baseline、JSON/SARIF、redact。`--max-target-megabytes` 等选项会产生跳过面。[官方 Action](https://github.com/gitleaks/gitleaks-action/blob/master/README.md?plain=1) 为另一许可，自 v2 起改变，组织仓库另需其许可 key；不能把 CLI 的 MIT 推及 Action。 | 首选锁定 CLI 本地扫描；覆盖工作区及历史，另核对生成证据/日志是否被默认忽略。输出脱敏并人工抽查报告；baseline 只压制旧告警，不代表泄漏失效；真实泄漏必须另行处理凭据轮换。不要用全目录豁免掩盖 `.maef`/`build` 的实际风险。 |
| [OSV-Scanner V2 支持清单](https://google.github.io/osv-scanner/supported-languages-and-lockfiles/)、[用法](https://google.github.io/osv-scanner/usage/)、[许可](https://github.com/google/osv-scanner/blob/main/LICENSE) | Apache-2.0；支持 `pnpm-lock.yaml`，从包信息匹配已知漏洞；支持输出文件。`fix` 可能触发包管理器脚本及外部 registry，不等同只读扫描。 | 在现有依赖审计之外做一次对照验证即可，不立即替换既有门禁；固定版本、锁文件摘要、数据库时间、完整性和原始结果。不要自动修复。 |
| [OSV 离线模式](https://google.github.io/osv-scanner/usage/offline-mode/) | `--offline` 使用预下载数据库，不发送项目/依赖信息，不自动更新；无数据库则报错。`--offline-vulnerabilities` 只让漏洞匹配离线，其他功能仍可能联网。 | 若要求不外传包清单，应选完整离线模式并单独批准数据库更新；数据库过期/缺失记为未充分检查，不能标绿。在线扫描前确认依赖名称/版本等数据流。 |
| [Semgrep CE 语言支持](https://docs.semgrep.dev/semgrep-ce-languages)、[metrics](https://docs.semgrep.dev/metrics) | JS/TS CE 为社区支持、单函数分析；跨文件等属 Semgrep Code 的额外能力。CE 引擎 LGPL-2.1；只读本地规则默认不发 metrics，Registry 或已登录默认可发；可显式 `--metrics off`。文档把 metrics 与 AppSec Platform 连接数据分开。 | 先用少量本地锁定规则试点，关闭 metrics、不登录云平台；只声称所选规则覆盖，不能以 CE 通过证明跨文件授权/路径/进程边界安全。不能把关闭 metrics 解释为任何使用方式都无网络。 |
| [Semgrep Rules License](https://semgrep.dev/legal/rules-license/) | 规则许可与 CE 引擎许可不同；该许可限定内部业务使用，不允许分发规则或将其作为服务提供；不同来源规则仍需逐项核对。 | **对 MAEF 这类未来可分发框架尤其相关**：内部扫描项目与把第三方规则打包进产品是不同用途；避免直接将规则库装入产品分发物。未做法律适用结论。 |
| [CycloneDX SBOM](https://cyclonedx.org/capabilities/sbom/)、[pnpm 项目说明](https://github.com/CycloneDX/cyclonedx-node-pnpm) | SBOM 表达组件、版本和依赖关系。旧 `cyclonedx-node-pnpm` 官方仓库已停止维护，说明功能移入上游 pnpm。 | 项目固定 pnpm 9.15.9 的兼容性 **NOT_RUN**；不能假定新版 pnpm 的原生命令已在该版本存在，也不应为 SBOM 单独升级包管理器。后续先核对候选生成器对当前锁文件/工作区的直接、传递、开发及可选依赖覆盖。SBOM 本地保存，审核其中私有包名/路径/源地址再决定分享。SBOM 不是安全通过报告。 |
| [SLSA v1.2](https://slsa.dev/spec/v1.2/) | 当前规范版本页面标 Approved，区分 Build/Source track，并提供 provenance、制品生产与验证规范；[v1.1 页面](https://slsa.dev/spec/v1.1/levels) 标 Retired。 | 先记录输入摘要、工具/环境、实际命令、输出摘要及可验证关联；本地自述/普通 SHA 清单不能自动宣称达到某级别。SBOM 回答组成，provenance 回答构建来源，二者互补。签名/托管构建/公开证明服务后续另议，不因这份笔记开展发布。 |
| [ZAP Baseline](https://www.zaproxy.org/docs/docker/baseline-scan/) | 默认 spider 1 分钟，再等待被动扫描；不做主动攻击扫描，但确实向目标发网络请求；告警默认 WARN，可配置 FAIL/IGNORE。 | 暂后置到已有授权、可复现的合成 HTTP 测试环境；先限制目标/请求范围、超时与清理。**推论**：被动分析不等于零副作用，爬虫可能触发有副作用的端点；不得据官方“可用于生产”建议越过本项目生产禁令。 |

## 建议的最小落点（Proposed）

1. 先定义固定快照、检查范围、工具/规则/数据库版本、原始输出、退出码、跳过项和复核结论的共同证据格式；不先扩展平台。
2. 先补密钥扫描和依赖漏洞证据，再用少量 SAST 规则验证高价值缺陷；后续才考虑 SBOM/provenance，动态扫描留到合成接口具备时。
3. 原始检查失败与人工处置决定分开：存在已批准、限定范围/期限的风险接受，也不改写原始红色结果；未知、未执行、解析失败或覆盖不足不写成通过。
4. 任何现有角色规则变更只在唯一权威资产中按既有流程审议；这里不产生新角色、不变更运行权限、不指派新实施任务、不新增第二任务账本。

## 本次验证与未验证项

- 已读取项目入口材料；`python scripts/validate-kit.py` 实际退出码 0：14 schema、14 正例、125 反例、37 任务卡、17 required AC，依赖无环。该命令是材料校验，不是以上工具验证，也不是 SOP L4、安全认证或人工批准。
- 未安装/运行任何候选工具；未运行服务、模型、远程 CI；未改应用/配置/账本；未触碰凭据或执行 Git 写入。
- 尚需授权后验证：工具版本与 Windows 可用性、规则许可适用、pnpm9 锁文件/SBOM 兼容性、离线数据更新、报告脱敏、误报率、耗时、基线范围与失败语义。本次不估算企业价格或承诺无成本运营。
