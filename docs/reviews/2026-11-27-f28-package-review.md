# F-28 Windows 内测包独立核查

日期：2026-11-27。结论：包已成形，但当前不建议连接真实业务项目验收；先集中修复下列运行边界问题，再对同一候选包复验。不是正式发布或人工验收。

## 固定对象与实测

- ZIP：`build/release/maef-0.1.0-f28-beta.1-win-x64.zip`，8,069,128字节。
- SHA256：`79f36f8f94de0b3762544b6e43eb3fbb4114ef4938a335567c30639ba8ecaa84`，开始与结束核对一致。
- 隔离解压：`build/release-review/79f36f8f94de/maef-0.1.0-f28-beta.1-win-x64`。未修改原ZIP或其staging。
- 3,370个ZIP条目，无路径逃逸或链接条目；`manifest/resources.json`列出的481个资源逐项摘要均匹配。
- 执行者最新验证JSON的ZIP摘要与对象一致，20项均标PASS。但其覆盖范围不能证明完整Coding路径可用。
- 独立合成反例：`build/release-review/probe-release.mjs`；结果 `build/release-review/probe-results.json`。仅启动自建普通HTTP服务、无关哨兵Node进程和包的doctor/只读CLI/panel-stop；合成口令、隔离配置、隔离USERPROFILE，不读用户凭据，不启动OpenCode或模型。finally关闭自建服务与进程。
- 初次本机回环探测被受限环境返回EACCES，未据此判断产品失败；经工具批准在限制外复跑，普通HTTP服务被doctor接受的缺陷复现。脚本exit 0表示复现完成，不表示产品行为通过。

## 集中问题清单

### PKG-01 P1 停止程序只相信PID，可能结束其他进程

类型：新增发布入口缺陷；阻塞安全试用。

位置：包内 `app/tools/maef-runtime/maef-runtime.mjs:435`（panelStop），同文件361起的stop兜底有同类所有权缺口。

panel-stop读取pid文件后直接process.kill，没有核对进程启动时间、可执行路径或实例身份。Core认证停止返回失败时，stop仍可能对旧PID做强制结束。写入的started_at没有被用于所有权验证。

复现：写入一个过期的panel pid记录，PID指向复核方自己创建的普通Node哨兵，启动时间写2000年；panel-stop退出0，`unrelated_synthetic_process_killed=true`。没有结束用户进程。

修复方向：身份不符或不能证明归属时拒绝强杀；停止失败不能仅因pid文件存在就升级为kill。对PID复用、陈旧记录、身份不明与认证失败增加反例。

### PKG-02 P1 完整CLI与固定启动入口使用不同Core定位根

类型：发布接线遗漏；阻塞完整CLI使用。

位置：包内runtime的104、456附近；`app/packages/maef-core/dist/runtime.js:6`。

maef-start在 `MAEF_HOME/run` 写发现记录，maef-status读同处；但maef.cmd直接透传完整CLI，只传MAEF_HOME/WORKSPACE等环境，没有把运行目录接进去。Core发现默认仍是 `USERPROFILE/.maef/run`，没有读取MAEF_HOME。因而固定status可以显示运行，而同包maef info/register/init等默认命令找不到它，或误连接旧目录下另一Core。

证据：源码两条路径可直接核对；合成空环境的cli info返回“no running MAEF Core found”，该单独结果仅为辅助，不冒充已启动Core的全链复现。本次未启动真实Core或原生实例。

修复方向：统一运行目录解析，覆盖固定入口与完整CLI；需要验证非默认MAEF_HOME下start→普通info/register→stop都定位同一store/epoch，并不回读旧发现记录。

### PKG-03 P1 doctor把普通TCP监听当成兼容OpenCode

类型：发布诊断缺陷；阻塞“诊断通过即可开始”承诺。

位置：包内runtime的115、202附近。

probePort只对127.0.0.1的端口做TCP连接，没有请求OpenCode API、校验认证、版本或必要能力；MAEF_OPENCODE_URL的主机/协议也未据此被验证。Node检查只判断major<24，与声明的最低24.13及本包支持组合不一致。

复现：自建HTTP服务只返回普通文本“not an OpenCode server”，doctor仍exit0、ok=true、无problems。该服务没有OpenCode API。

修复方向：用有界、无模型副作用的协议探测验证版本/认证/必要能力，限制并验证地址，错误信息不泄露口令；版本条件与实际支持矩阵一致。

### PKG-04 P2 编译代码仍保留开发机实验目录默认值

类型：搬迁策略遗漏；首轮任务前必须处理。

位置：包内 `app/packages/maef-cli/dist/round-materials.js:334`；README第110行明确承认此默认值。

`work-loop package`未给temp-root时回退 `C:/Users/Public/maef-trial`，而不是MAEF_HOME。要求用户记住一个参数不能替代运行包的数据根隔离；路径可能不存在、不可写，或混入其他历史实验。该问题未写入任何数据，本次只静态核对。

修复方向：发行入口把所有派生运行路径绑定到选定数据根，或缺配置时在写入前明确拒绝，不能落入开发机默认路径；测试同时扫描编译程序，而不仅是templates等资源。

### PKG-05 验证缺口：20项PASS尚未覆盖完整使用链

这是验收证据缺口，不与上述根因重复计缺陷。

- 验证没有启动/停止Web面板，没有测端口占用、启动失败、陈旧PID。
- 没有覆盖普通CLI定位Core及package→prepare的无模型材料准备路径。
- V13标题写“资源解析在包内”，实际只检查data_dir字符串以dataHome开头，不能证明全部模块/资源没有回读原仓库。
- 路径扫描V12没有覆盖app/packages的编译代码，故漏掉PKG-04。
- 尚未执行经批准的三角色小Coding与暂停接续验收。该真实模型阶段本次不执行，不要求用修复包自行批准。

先补无模型接线/失败路径的验证，再集中请求一次真实Coding验收；不要以原20项重新全绿代替覆盖缺口。

### PKG-06 P2 冻结清单无法完整追溯未跟踪源文件

类型：构建来源记录缺口，不影响ZIP本身摘要核对。

`scripts/pack/pack-release.mjs:170`起记录HEAD、已跟踪diff摘要及未跟踪路径列表，没有给未跟踪输入内容逐文件摘要；当前417项未跟踪路径包含实际新增源码。481项资源摘要覆盖打包后的资源/编译产物，不等于源代码输入清单。生产依赖主要记版本/许可证，README“每个文件的SHA”也比现有resources清单范围更宽。

修复方向：冻结实际参与构建的源码、配置、锁文件及入口的内容摘要；说明源码身份、运行包资源清单、依赖清单与ZIP摘要各自覆盖什么。无需为此做Git提交，也不要求公开源码或推送。

## 可以保留的成果与边界

运行资源、生产依赖、角色资产、固定入口和清单均已形成；481个资源摘要检查没有异常。没有发现需要推倒打包方案的证据。不因这些问题重开F-01/F-06等旧验收。

本次没有做整个依赖树的安全审计或逐个二进制敏感扫描，不能承诺绝无秘密/漏洞；没有独立复跑全量测试或直接执行现有verify-release（它会启动原生实例）。未改产品代码、正式状态、批准或原ZIP，未做Git写入。
