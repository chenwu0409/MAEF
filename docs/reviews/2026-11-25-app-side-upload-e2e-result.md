# App 端真实上传：Android 模拟器上由 Flutter App 走完上传链路（2026-11-25）

**结论**：`upload_test.dart` 在 Android 模拟器上**跑通了**，`flutter-exit=0`，日志尾行为
`00:21 +1: All tests passed!`。上传是 App 自己发起的（真实登录 → 真实 multipart → 真实
`POST /interviews/upload` → 回查落库 → 撤回），不是宿主脚本直调后端。

**为什么值得单独记一轮**：MAEF 以往轮次里的「上传」是宿主侧 `chain-probe.mjs upload` 直调
`POST /voices/upload`，App 端从未参与。App 端这条链路此前**没有**任何一轮验证过。

---

## 1. 授权

`templates/rounds/standing-grants.json`（profile `meetus-verify-rhythm-v1`）新增第 3 条
amendment（2026-11-25，负责人裁定四项）：授权「Android 模拟器上由 Flutter App 真实完成上传
录音」这一条验证路径（**不含 ASR**），并明确写面（新增 `elder_interview` 行、新增
`sys_voice_resource` 行、`uploads/` 新文件、撤回为逻辑删除）、两处用例参数裁定、以及本条
**不含**真实麦克风录音／新增 integration_test／ASR／Git 写入／DDL／凭据值读取。

## 2. 用例的两处参数裁定（业务仓唯一改动）

`Flutter/integration_test/upload_test.dart`：

| 位置 | 原值 | 现值 | 原因 |
|---|---|---|---|
| `_elderId` | `93b5eb34-1b57-4908-a19d-58504adbfd7d` | `deec907b-6b2a-4a96-ba64-241c3af5029a` | `elder_assignment` 里 maef_e2e(id=6) 仅对后者是 `primary`；原值不在可写范围，`requireWrite` 必 403 |
| 第 7 步撤回密码 | 硬编码 `'123456'` | `_password`（`String.fromEnvironment('E2E_PASSWORD')`） | 后端按 token 用户名的 `sys_user.password` 校验；密钥值由宿主侧 runner 从仓库外 `secrets.cmd` 注入，不入库不打印 |

`elder_assignment` 实测只有一行：`deec907b… / user 6 / primary / active`。

## 3. 固定命令（本轮新增，属于常设 helper）

| 文件 | 作用 |
|---|---|
| `templates/rounds/helpers/run-app-upload-e2e.cmd` | 一条命令跑完：构建 → 起模拟器 → 等设备 → 注入凭据 → `flutter test`；退出码 = flutter 的退出码；设备丢失时重试一次 |
| `templates/rounds/helpers/write-e2e-defines.ps1` | 从仓库外 `secrets.cmd` 读值，写 JSON define 文件，**只打印文件路径**；用 `--dart-define-from-file` 传给 flutter，密钥值不进命令行、不进日志、不进仓库 |
| `templates/rounds/helpers/check-app-upload-db.mjs` | 只读回查：`elder_interview` / `sys_voice_resource` / `uploads/` |

日志：`C:\Users\Public\maef-trial\logs\app-upload-e2e.log`（运行）、`app-upload-e2e-build.log`（构建）。

## 4. 真实读数

**命令**：`cmd /c F:\projects\MAEF\templates\rounds\helpers\run-app-upload-e2e.cmd`
**退出码**：`0`
**运行日志尾**：`00:18 +1: (tearDownAll)` → `00:21 +1: All tests passed!`
**构建**：`Running Gradle task 'assembleDebug'... 127.4s` → `Built build\app\outputs\flutter-apk\app-debug.apk`
**安装**：`Installing build\app\outputs\flutter-apk\app-debug.apk... 26.7s`
**模拟器**：`wlan0` 取到 `inet 10.0.2.16/24`（宿主侧 `10.0.2.2:8082` 可达）

**服务端日志（`C:\Users\Public\maef-trial\logs\backend.log`，独立于 App 的证据）**

```
11:34:07  LoginService  登录成功: account=m***e, userType=both, role=staff
11:34:09  VoiceResourceService  录音资源已登记: resourceId=a36cecde-… filename=238043a0-….wav ownerUserId=6
11:34:09  VoiceController      原始文件名=e2e_tone.wav, 落盘文件名=238043a0-….wav, URL=/voices/files/238043a0-….wav
11:34:09  VoiceResourceService  录音资源已登记: resourceId=1321fbf1-… filename=a1074824-….wav ownerUserId=6
11:34:09  VoiceController      原始文件名=e2e_tone.wav, 落盘文件名=a1074824-….wav
11:34:09  InterviewServiceImpl  访谈上传 elderId=deec907b-… interviewType=首次 sourceType=录音转录 statusValue=pending
11:34:09  InterviewServiceImpl  生成 id=20bcfd9e-d3ac-4a59-be17-6f2019962d70, interviewNo=INT1795577649770
11:34:11  WARN  PasswordVerifyException   ← 用例第 6 步：错误密码被拒（预期）
11:34:12  InterviewServiceImpl  撤回成功 interviewId=20bcfd9e-…
```

**落库回查（跑前 → 跑后）**

| 对象 | 跑前 | 跑后 | 差 |
|---|---|---|---|
| `elder_interview` 总行数 | 8 | 9 | **+1** |
| 其中 `deec907b…` | 5 | 6 | +1 |
| 新行 | — | `20bcfd9e-d3ac-4a59-be17-6f2019962d70`，`status=pending`，`created_by_user_id=6`，`source_file=/voices/files/a1074824-….wav`，`created_at=2026-11-25 11:34:10`，**`deleted=1`**（被第 7 步撤回软删） | — |
| `sys_voice_resource` 总行数 | 2 | 4 | **+2**（id 3、4，`owner_user_id=6`，均 `active`） |
| `uploads/` 新文件 | — | `238043a0-b298-467e-a666-073ee50a577e.wav`、`a1074824-5003-46ed-a6cb-7e85bf93e8b1.wav`，各 8044 字节 | +2 |

两文件字节完全相同（8 kHz 单声道 16 bit 正弦，first5 = 0/7720/14638/19979/23014，maxabs 32768），
即 App 端 `_writeTestWav()` 生成的合成波形**原样到达服务端**。

**厂商调用：0 次。** 上传路径不调厂商——`uploadInterview` 把音频置 `pending`，ASR 只在
`POST /interviews/parse` 触发，本轮没有调 `parse`。11:34 的后端日志里也没有任何 ASR/LLM 调用。

**Git 写入：0 次。** 两仓 HEAD 均未变，业务仓改动只有 `upload_test.dart` 一个文件（未提交），
`uploads/` 被 `.gitignore` 忽略。

## 5. 失败与修复（本轮真实踩过的坑，都已写进固定命令与 Skill）

| 现象 | 根因 | 修法 |
|---|---|---|
| `adb: device 'emulator-5554' not found` → `TestDeviceException: Unable to start the app` | 模拟器是**上一轮 shell 会话**起的，长构建期间它自己崩了（stderr 尾部是 emulator 的退出配置转储，无致命 qemu 报错） | 改为**先构建 APK、再由本脚本自己起模拟器**，并在设备丢失时重试一次 |
| `qemu: could not load PC BIOS 'bios-256k.bin'` | 用了 `%LOCALAPPDATA%\Android\Sdk\emulator`（缺 `lib/pc-bios`）或非 `Start-Process` 的启动路径 | 固定 `F:\devenvironment\asdk\emulator` + `ANDROID_AVD_HOME=F:\devenvironment\avdhome` + `Start-Process` |
| `timeout` 报「不支持输入重定向」 | 非交互 session 下 `timeout /t N /nobreak >nul` 不可用 | 改用 `ping -n <N+1> 127.0.0.1 >nul` |
| 构建用 JDK 21 失败 | 机器级 `JAVA_HOME` 指向 JDK 21 | 固定命令用 `MEETUS_JAVA_HOME` 覆盖为 JDK 17 |
| **外层脚本「成功」却什么也没做**（exit=0，日志停在 build） | cmd 里调用另一个 `.bat` 没有 `call`，控制流不会返回 | 全部改为 `call "%FLUTTER%" …`；同批还把块内变量展开（`%TRIES%`）改成 label 流程 |

## 6. 边界与仍未闭合

- 本轮**没有**真实麦克风录音（模拟器保持 `-no-audio`）；`recorder_test.dart` 需要去掉该参数并
  `adb shell pm grant … RECORD_AUDIO`，且它只产出本地文件、不上传。
- 本轮**没有**新增 integration_test 文件，**没有**调 ASR/parse，**没有** DDL，**没有** Git 写入，
  **没有**读凭据值（值由脚本从仓库外文件读入并直接传给 flutter，未打印、未入库）。
- 撤回是**逻辑删除**（`deleted=1`），负责人开发库 `meetus` 里留下一条已撤回的访谈行和 2 条
  `sys_voice_resource` 行——这是本轮授权写面的预期结果，不是脏数据，也不是缺陷。
- **没有**代签人工验收；验收结论仍待负责人裁定。
- 模拟器**仍可能中途崩溃**：本轮用「先构建 + 自持模拟器 + 一次重试」把成功率拉上来，但
  崩溃本身没有被根治（emulator 进程稳定性问题，超出本轮授权范围）。

## 7. 复用入口

全局 Skill `android-app-e2e`（`C:\Users\<user>\.agents\skills\android-app-e2e\SKILL.md`，由负责人
2026-11-25 指示建立）：后续任何一次「用模拟器跑 App 端上传」都先读它，再执行同一条固定命令。

## 8. 负责人裁定（2026-11-25，当天）

| 事项 | 裁定 |
|---|---|
| 人工验收 | **暂不裁定，保持待验收**——本轮未代签，卡 `B1-S1-BH` 记 `acceptance=not_assessed` |
| F 视图表刷新 | **已按指示刷新** `docs/requirements/MAEF-followup-backlog.md` 的 F-36 行（只记实测事实，不表示验收通过） |
| 真实麦克风录音轮次 | **暂不放行**——模拟器保持 `-no-audio`，无新授权、无新用例 |
| 防漂移规约 | **已写入 harness 规约**——MAEF `AGENTS.md` 新增专节、全局 `~/.config/opencode/AGENTS.md` 新建、Skill 本体新增触发分支节：任何涉及 Android 模拟器的任务先加载 `android-app-e2e`，并走那一条固定命令 |

裁定后未产生新的写面：业务仓仍是 `upload_test.dart` 两处参数、Git 写入仍为 0。
