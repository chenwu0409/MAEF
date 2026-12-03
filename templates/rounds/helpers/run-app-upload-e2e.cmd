@echo off
rem ---------------------------------------------------------------------------
rem The App-side upload run, as one standing helper command.
rem
rem This is the authorized path, the standing grant and its amendment of
rem 2026-11-25: the Flutter App really uploads a recording from an
rem Android emulator into the business backend. The business case is the
rem existing integration test Flutter/integration_test/upload_test.dart: real
rem login, real multipart upload, real POST /interviews/upload, read back.
rem
rem The order matters, and it is the opposite of the obvious one:
rem   1. the APK is built FIRST - the build needs no device and takes minutes;
rem   2. then the emulator is started by THIS script and waited for;
rem   3. then the test runs.
rem An emulator started before a long build belongs to a session that may be
rem gone by the time the install happens, and it dies mid-run: the first
rem attempt of this command failed exactly there: adb said the device
rem emulator-5554 was not found, and then TestDeviceException followed.
rem
rem Four rules were added on 2026-11-25, the six-principles remediation,
rem item 4. Each of them is a rule that the previous version did not have:
rem
rem   A. THE DEVICE BELONGS TO ONE RUN AT A TIME. The script takes an
rem      exclusive lock under %MAEF_TRIAL_DIR%\locks\<device>.lock before it
rem      touches the device. A run that finds a live lock refuses to start
rem      instead of killing an emulator that somebody else is using. A lock
rem      older than MAEF_E2E_LOCK_STALE_MIN minutes is stale - the session
rem      that took it is gone - and is taken over. The previous version killed
rem      ANY emulator it found, with no owner and no limit.
rem
rem   B. A FAILED RUN IS NOT REPLAYED BLINDLY. The previous version replayed
rem      the whole upload whenever the log held the words "not found", which
rem      cannot tell "the case never reached the business action" from "the
rem      device died after the upload". Now the readback of the database
rem      decides: the state is taken before the run, compared after a
rem      failure, and the run is replayed only when the state did NOT
rem      change. A changed state means business rows were written, and the
rem      run reports an unknown result instead of uploading a second time. A
rem      state that could not be read is unknown, and unknown is not a
rem      licence to replay.
rem
rem   C. EVERY WAIT HAS A BOUND. The three waits of the emulator - the device
rem      disappears, the device appears, the device finished booting - had no
rem      counter at all: a dead device meant an endless wait. Each of them
rem      has a limit now, and the whole run has a budget
rem      (MAEF_E2E_BUDGET_MIN minutes, 45 by default) that is checked before
rem      the test starts.
rem
rem   D. THE END OF THE RUN SAYS WHAT IT LEFT BEHIND: the lock is released
rem      (or the failure to release it is printed), and the result line
rem      names one of PASSED / FAILED / UNKNOWN-WRITE-HAPPENED /
rem      UNKNOWN-STATE / TIMEOUT / REFUSED.
rem
rem Three traps of the batch language are avoided here on purpose:
rem   - a batch file that runs another batch file needs `call`, otherwise the
rem     control goes to the inner one and this script stops at that line;
rem   - a variable inside a parenthesized block is expanded when the block is
rem     parsed, so the flow below uses labels and not blocks;
rem   - a batch file that calls another batch file from inside a `call :label`
rem     subroutine leaves the shell of this file in a state where the next
rem     lookup of a label does not find it. Measured on 2026-11-25: after such
rem     a call a label of at most 13 characters (the colon included) is found
rem     and a longer one is reported as missing. The call of flutter is
rem     therefore in the main flow and not in a subroutine, and every label of
rem     this file is at most 13 characters long.
rem
rem The credential never appears on a command line and never in a log: the
rem values are read from the repository-outside secrets file by
rem write-e2e-defines.ps1, which prints only the path of the JSON define file
rem it wrote. The file is deleted when the run ends.
rem
rem The whole output goes to a log file. The exit code of flutter is the exit
rem code of this script.
rem
rem Exit codes: 0 ok, 2 the define file is missing, 3 the device is not
rem usable, 4 the build failed, 5 the device is held by another run, 6 the
rem clock is not readable, 7 the budget of the run is spent.
rem ---------------------------------------------------------------------------
setlocal
if not defined MEETUS_PROJECT_ROOT set "MEETUS_PROJECT_ROOT=F:\projects\meetusmvp\meet-us"
if not defined MAEF_TRIAL_DIR set "MAEF_TRIAL_DIR=C:\Users\Public\maef-trial"
if not defined MEETUS_FLUTTER_ROOT set "MEETUS_FLUTTER_ROOT=F:\devenvironment\flutter_windows_3.16.9-stable"
if not defined MEETUS_ANDROID_SDK set "MEETUS_ANDROID_SDK=F:\devenvironment\asdk"
if not defined MEETUS_AVD_HOME set "MEETUS_AVD_HOME=F:\devenvironment\avdhome"
if not defined MEETUS_JAVA_HOME set "MEETUS_JAVA_HOME=F:\devenvironment\OpenJDK17U-jdk_x64_windows_hotspot_17.0.18_8\jdk-17.0.18+8"
if not defined ANDROID_DEVICE set "ANDROID_DEVICE=emulator-5554"
if not defined MAEF_E2E_BUDGET_MIN set "MAEF_E2E_BUDGET_MIN=45"
if not defined MAEF_E2E_LOCK_STALE_MIN set "MAEF_E2E_LOCK_STALE_MIN=30"
rem The bounds of the waits and the length of the sleep between them. The
rem defaults are the production ones; a smaller bound makes the script give
rem up earlier, never later. They exist so that the synthetic faults, the
rem tests of this command, can reach the bound in seconds instead of in
rem minutes.
if not defined MAEF_E2E_PING_WAIT set "MAEF_E2E_PING_WAIT=11"
if not defined MAEF_E2E_MAX_GONE_TRIES set "MAEF_E2E_MAX_GONE_TRIES=6"
if not defined MAEF_E2E_MAX_DEVICE_TRIES set "MAEF_E2E_MAX_DEVICE_TRIES=40"
if not defined MAEF_E2E_MAX_BOOT_TRIES set "MAEF_E2E_MAX_BOOT_TRIES=60"
if not defined MAEF_E2E_MAX_IP_TRIES set "MAEF_E2E_MAX_IP_TRIES=30"
set "HERE=%~dp0"
rem the machine scope sets JAVA_HOME to JDK 21; the android build of this
rem project needs JDK 17, so the home is set here and not inherited.
set "JAVA_HOME=%MEETUS_JAVA_HOME%"
set "ANDROID_SDK_ROOT=%MEETUS_ANDROID_SDK%"
set "ANDROID_HOME=%MEETUS_ANDROID_SDK%"
set "PATH=%JAVA_HOME%\bin;%PATH%"
set "LOGDIR=%MAEF_TRIAL_DIR%\logs"
if not exist "%LOGDIR%" mkdir "%LOGDIR%"
set "BUILDLOG=%LOGDIR%\app-upload-e2e-build.log"
set "LOG=%LOGDIR%\app-upload-e2e.log"
set "DBBASE=%LOGDIR%\app-upload-e2e-db-baseline.json"
set "DBREAD=%LOGDIR%\app-upload-e2e-db-readback.json"
rem ---------------------------------------------------------------------------
rem The toolchain environment of this command (defect fix of 2026-12-03).
rem
rem This command is run inside the isolated environment of a MAEF round, and
rem that environment is built from a short allowlist: LOCALAPPDATA is NOT
rem one of the inherited entries, and USERPROFILE/HOME point at the isolated
rem home of the round instead of the home of the user. Three things break
rem because of that, and all three were measured, not guessed:
rem
rem   1. `flutter test` dies before any test runs. The test kernel of the
rem      Dart SDK reads the global test configuration with
rem      `Platform.environment['LOCALAPPDATA']!` and the `!` is a null check:
rem      without that variable the tool crashes with
rem      "Null check operator used on a null value" at
rem      test_core/src/executable.dart:31. The log of the run showed exactly
rem      that line, and no line of the test itself.
rem   2. The gradle build has no cache: gradle reads GRADLE_USER_HOME, and
rem      the default is %USERPROFILE%\.gradle, which in a round is the empty
rem      home of the round. The build then needs the network, which a round
rem      does not have.
rem   3. The credential define file was written under %TEMP%, which in a round
rem      is a path under the home of the user (the name of that home is not
rem      ASCII) and the shell of the command read the path badly, so the test
rem      logged in with an empty username and the backend answered
rem      "account or password wrong".
rem
rem So this command names the four places of the toolchain itself, instead of
rem inheriting them: the temp directory, the local app data directory, the
rem pub cache and the gradle home. All four are under %MAEF_TRIAL_DIR%, which
rem is an ASCII path outside the repository. The pub cache and the gradle
rem home are directory junctions to the caches of the user, so the build is
rem offline and fast.
rem ---------------------------------------------------------------------------
set "MAEF_E2E_TMP=%MAEF_TRIAL_DIR%\tmp"
if not exist "%MAEF_E2E_TMP%" mkdir "%MAEF_E2E_TMP%"
set "TEMP=%MAEF_E2E_TMP%"
set "TMP=%MAEF_E2E_TMP%"
set "MAEF_E2E_LOCALAPPDATA=%MAEF_TRIAL_DIR%\localappdata"
if not exist "%MAEF_E2E_LOCALAPPDATA%" mkdir "%MAEF_E2E_LOCALAPPDATA%"
set "LOCALAPPDATA=%MAEF_E2E_LOCALAPPDATA%"
set "PUB_CACHE=%MAEF_TRIAL_DIR%\pubcache"
set "GRADLE_USER_HOME=%MAEF_TRIAL_DIR%\gradlehome"
set "DEF=%MAEF_E2E_TMP%\maef-e2e-defines.json"
set "ADB=%MEETUS_ANDROID_SDK%\platform-tools\adb.exe"
set "FLUTTER=%MEETUS_FLUTTER_ROOT%\flutter\bin\flutter.bat"
set "LOCKDIR=%MAEF_TRIAL_DIR%\locks\%ANDROID_DEVICE%.lock"
set "RC=0"
set "RESULT=UNKNOWN"
set "WRITE_OUTCOME=none"
set "LOCK_STATE=not-taken"
set "DEVICE_STATE=unknown"
set "START_EPOCH="

echo === environment ===
echo project=%MEETUS_PROJECT_ROOT%
echo device=%ANDROID_DEVICE%
echo java=%JAVA_HOME%
echo budget-minutes=%MAEF_E2E_BUDGET_MIN%
echo lock-stale-minutes=%MAEF_E2E_LOCK_STALE_MIN%

rem --- the clock of the run ---
call :now_epoch
if errorlevel 1 goto :clock_none
set "START_EPOCH=%NOW_EPOCH%"
set /a DEADLINE_EPOCH=%START_EPOCH%+%MAEF_E2E_BUDGET_MIN%*60

rem --- 0. the device belongs to one run at a time ---
echo step=lock
call :device_lock
if errorlevel 1 goto :busy

rem --- 1. the build (no device needed) ---
cd /d "%MEETUS_PROJECT_ROOT%\Flutter"
echo step=build
call "%FLUTTER%" build apk --debug --target=integration_test/upload_test.dart > "%BUILDLOG%" 2>&1
if errorlevel 1 goto :build_failed
echo build=ok

rem --- 2. the define file (the credential values never leave it) ---
rem The script prints the path of the file it wrote; the path is known here
rem already, so the output is dropped and only the existence is checked.
powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%HERE%write-e2e-defines.ps1" -OutFile "%DEF%" >nul
if not exist "%DEF%" goto :defines_none
set "DEFFILE=%DEF%"
echo defines=written

rem --- 3. the state of the business rows before the run ---
rem This state is what tells a run that never reached the business action
rem from a run that wrote and then lost the device.
call :db_snapshot
if errorlevel 1 echo db-baseline=unavailable

rem --- 4. the emulator ---
echo step=emulator
call :emulator_up
if errorlevel 1 goto :emu_failed

rem --- 5. the run itself ---
rem The call of flutter is here and not in a subroutine of this file: a
rem batch file that calls another batch file from inside a `call :label`
rem leaves the shell of this file in a state where the next lookup of a
rem label does not find it (see the third trap in the head of this file).
call :budget_left
if errorlevel 1 goto :budget_spent
echo cmd=flutter test integration_test/upload_test.dart -d %ANDROID_DEVICE%
call "%FLUTTER%" test integration_test/upload_test.dart -d %ANDROID_DEVICE% --dart-define-from-file="%DEFFILE%" > "%LOG%" 2>&1
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" goto :test_failed
goto :test_done

:test_failed
rem The emulator can die between the build and the install. Whether the run
rem may be replayed is a question of the database, not of the log.
findstr /C:"not found" "%LOG%" >nul
if errorlevel 1 goto :test_done
echo classify=device-lost-suspected
call :db_compare
if "%WRITE_OUTCOME%"=="unchanged" goto :test_replay
if "%WRITE_OUTCOME%"=="changed" goto :test_written
goto :test_unknown

:test_written
rem The business rows changed before the failure: the upload happened and
rem the device died afterwards. A replay would upload the same recording a
rem second time, so the run reports an unknown result and stops.
echo write-state=changed
echo note=the business rows changed before the failure; the run is NOT replayed
set "RESULT=UNKNOWN-WRITE-HAPPENED"
goto :test_done

:test_unknown
rem The state could not be read. Unknown is not a licence to replay.
echo write-state=unknown
echo note=the state of the business rows could not be compared; the run is NOT replayed
set "RESULT=UNKNOWN-STATE"
goto :test_done

:test_replay
rem No business row changed: the case never reached the upload, so one
rem replay with a fresh device is safe.
echo retry=device-lost-no-write
call :emulator_up
if errorlevel 1 goto :test_done
call "%FLUTTER%" test integration_test/upload_test.dart -d %ANDROID_DEVICE% --dart-define-from-file="%DEFFILE%" > "%LOG%" 2>&1
set "RC=%ERRORLEVEL%"
goto :test_done

:test_done
del "%DEFFILE%" >nul 2>&1
findstr /C:"All tests passed" "%LOG%" >nul && set "RESULT=PASSED"
findstr /C:"Some tests failed" "%LOG%" >nul && set "RESULT=FAILED"
if "%WRITE_OUTCOME%"=="changed" set "RESULT=UNKNOWN-WRITE-HAPPENED"
if "%WRITE_OUTCOME%"=="unknown" set "RESULT=UNKNOWN-STATE"
echo flutter-exit=%RC%
echo result=%RESULT%
echo log=%LOG%
findstr /C:"Test failed" "%LOG%"
call :unlock
echo lock=%LOCK_STATE%
echo device-state=%DEVICE_STATE%
exit /b %RC%

:build_failed
echo build=FAILED
echo log=%BUILDLOG%
call :unlock
echo lock=%LOCK_STATE%
exit /b 4

:defines_none
echo defines=missing
call :unlock
echo lock=%LOCK_STATE%
exit /b 2

:emu_failed
echo emulator=FAILED
call :unlock
echo lock=%LOCK_STATE%
exit /b 3

:busy
echo device=LOCKED
echo result=REFUSED
echo lock=held-by-another-run
exit /b 5

:clock_none
echo clock=unavailable
echo result=REFUSED
exit /b 6

:budget_spent
echo timeout=budget
echo result=TIMEOUT
call :unlock
echo lock=%LOCK_STATE%
exit /b 7

rem ---------------------------------------------------------------------------
rem The exclusive lock of the device.
rem
rem The lock is a directory that only one run may create. A run that finds
rem a lock that is younger than MAEF_E2E_LOCK_STALE_MIN minutes refuses to
rem start: that device belongs to a run that is still alive. A lock that is
rem older than that is stale - the session that took it is gone - and is
rem taken over, which is what the earlier version did to the emulator
rem without an owner.
rem ---------------------------------------------------------------------------
:device_lock
powershell -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $d='%LOCKDIR%'; $stale=%MAEF_E2E_LOCK_STALE_MIN%; if (Test-Path -LiteralPath $d) { $age=((Get-Date)-(Get-Item -LiteralPath $d).LastWriteTime).TotalMinutes; if ($age -lt $stale) { Write-Output ('held-by=' + ((Get-Content -LiteralPath (Join-Path $d 'owner.txt') -Raw) -replace '\s+',' ')); exit 2 }; Remove-Item -LiteralPath $d -Recurse -Force }; New-Item -ItemType Directory -Path $d -ErrorAction Stop | Out-Null; Set-Content -LiteralPath (Join-Path $d 'owner.txt') -Value ('host=' + $env:COMPUTERNAME + ' started=' + (Get-Date).ToString('o')); exit 0" > "%LOGDIR%\app-upload-e2e-lock.txt" 2>&1
if errorlevel 2 goto :lock_held
if errorlevel 1 goto :lock_error
set "LOCK_STATE=taken"
echo lock=acquired
exit /b 0
:lock_held
echo lock=held-by-another-run
type "%LOGDIR%\app-upload-e2e-lock.txt"
exit /b 1
:lock_error
echo lock=error
type "%LOGDIR%\app-upload-e2e-lock.txt"
exit /b 2

:unlock
if not "%LOCK_STATE%"=="taken" exit /b 0
powershell -NoProfile -NonInteractive -Command "Remove-Item -LiteralPath '%LOCKDIR%' -Recurse -Force -ErrorAction SilentlyContinue" >nul 2>&1
if exist "%LOCKDIR%" goto :lock_kept
set "LOCK_STATE=released"
exit /b 0
:lock_kept
set "LOCK_STATE=not-released"
exit /b 0

rem ---------------------------------------------------------------------------
rem The state of the business rows, before and after a failure.
rem ---------------------------------------------------------------------------
:db_snapshot
del "%DBBASE%" >nul 2>&1
node "%HERE%check-app-upload-db.mjs" --save "%DBBASE%" > "%LOGDIR%\app-upload-e2e-db-baseline.log" 2>&1
if not exist "%DBBASE%" exit /b 1
exit /b 0

:db_compare
del "%DBREAD%" >nul 2>&1
node "%HERE%check-app-upload-db.mjs" --compare "%DBBASE%" > "%DBREAD%" 2>&1
if errorlevel 2 goto :db_unknown
findstr /C:"changed=false" "%DBREAD%" >nul
if not errorlevel 1 goto :db_unchanged
findstr /C:"changed=true" "%DBREAD%" >nul
if not errorlevel 1 goto :db_changed
goto :db_unknown
:db_unchanged
set "WRITE_OUTCOME=unchanged"
exit /b 0
:db_changed
set "WRITE_OUTCOME=changed"
exit /b 0
:db_unknown
set "WRITE_OUTCOME=unknown"
exit /b 1

rem ---------------------------------------------------------------------------
rem The budget of the run.
rem ---------------------------------------------------------------------------
:budget_left
call :now_epoch
if errorlevel 1 exit /b 1
set /a REMAIN=%DEADLINE_EPOCH%-%NOW_EPOCH%
if %REMAIN% LEQ 0 exit /b 1
echo budget-remaining-seconds=%REMAIN%
exit /b 0

rem ---------------------------------------------------------------------------
rem The clock, read through a file.
rem
rem The command of the clock is written to a file instead of being read
rem through a `for /f`: a command with brackets inside a `for /f` is
rem parsed by the shell of the loop, and the shell of the loop is not the
rem shell that runs this script.
rem ---------------------------------------------------------------------------
:now_epoch
set "NOW_EPOCH="
powershell -NoProfile -NonInteractive -Command "[DateTimeOffset]::UtcNow.ToUnixTimeSeconds()" > "%LOGDIR%\app-upload-e2e-epoch.txt" 2>nul
for /f "tokens=1" %%T in ('type "%LOGDIR%\app-upload-e2e-epoch.txt"') do set "NOW_EPOCH=%%T"
if not defined NOW_EPOCH exit /b 1
exit /b 0

rem ---------------------------------------------------------------------------
rem The emulator, started by this script and waited for.
rem
rem - The emulator of this layout must be F:\devenvironment\asdk\emulator with
rem   ANDROID_AVD_HOME set: the other SDK has no lib/pc-bios and fails with
rem   "qemu: could not load PC BIOS 'bios-256k.bin'".
rem - It must be started with Start-Process: the other launch paths of this
rem   SDK fail the same way.
rem - `timeout /t N /nobreak >nul` does not work in a non-interactive session
rem   ("does not support input redirection"); `ping` does the same waiting.
rem - The guest reaches the host only after wlan0 has an IPv4 (10.0.2.16);
rem   until then the upload cannot leave the guest.
rem - Every wait has a limit now. A device that does not come is reported
rem   with the phase it stopped in, and the run fails instead of waiting.
rem ---------------------------------------------------------------------------
:emulator_up
rem a stale instance of this AVD may belong to a session that is already gone
rem and it may die in the middle of the run: release it first. The lock is
rem what makes that release safe: no other run of this command may hold the
rem device while this one runs.
set "RECLAIMED=no"
"%ADB%" -s %ANDROID_DEVICE% emu kill >nul 2>&1
if not errorlevel 1 set "RECLAIMED=yes"
echo device-reclaimed=%RECLAIMED%
set "GONE_TRIES=0"
:emu_gone_w
set /a GONE_TRIES+=1
ping -n %MAEF_E2E_PING_WAIT% 127.0.0.1 >nul
"%ADB%" devices | findstr /C:"%ANDROID_DEVICE%" >nul
if not errorlevel 1 goto :emu_gone_m
goto :emu_start
:emu_gone_m
if %GONE_TRIES% GEQ %MAEF_E2E_MAX_GONE_TRIES% goto :emu_gone_to
goto :emu_gone_w
:emu_start
set "ANDROID_AVD_HOME=%MEETUS_AVD_HOME%"
powershell -NoProfile -NonInteractive -Command "Start-Process -FilePath '%MEETUS_ANDROID_SDK%\emulator\emulator.exe' -ArgumentList '-avd','probe_api36','-no-window','-no-boot-anim','-no-snapshot','-gpu','swiftshader_indirect','-no-audio' -WindowStyle Hidden"
set "DEV_TRIES=0"
:emu_dev_w
set /a DEV_TRIES+=1
ping -n %MAEF_E2E_PING_WAIT% 127.0.0.1 >nul
"%ADB%" devices | findstr /C:"%ANDROID_DEVICE%" >nul
if errorlevel 1 goto :emu_dev_m
goto :emu_boot
:emu_dev_m
if %DEV_TRIES% GEQ %MAEF_E2E_MAX_DEVICE_TRIES% goto :emu_dev_to
goto :emu_dev_w
:emu_boot
set "BOOT_TRIES=0"
:emu_bstp
set /a BOOT_TRIES+=1
ping -n %MAEF_E2E_PING_WAIT% 127.0.0.1 >nul
"%ADB%" -s %ANDROID_DEVICE% shell getprop sys.boot_completed | findstr /C:"1" >nul
if errorlevel 1 goto :emu_bmor
goto :emu_ip
:emu_bmor
if %BOOT_TRIES% GEQ %MAEF_E2E_MAX_BOOT_TRIES% goto :emu_bto
goto :emu_bstp
:emu_ip
set "TRIES=0"
:emu_istp
set /a TRIES+=1
"%ADB%" -s %ANDROID_DEVICE% shell "ip -4 addr show wlan0 | grep inet" | findstr /C:"inet" >nul
if not errorlevel 1 goto :emu_ready
if %TRIES% GEQ %MAEF_E2E_MAX_IP_TRIES% goto :emu_noip
ping -n %MAEF_E2E_PING_WAIT% 127.0.0.1 >nul
goto :emu_istp
:emu_gone_to
echo emulator=timeout
echo timeout-phase=the-old-device-did-not-disappear
exit /b 3
:emu_dev_to
echo emulator=timeout
echo timeout-phase=the-device-did-not-appear
exit /b 3
:emu_bto
echo emulator=timeout
echo timeout-phase=the-device-did-not-finish-booting
exit /b 3
:emu_noip
echo emulator=no-ipv4-on-wlan0
exit /b 3
:emu_ready
echo emulator=ready
set "DEVICE_STATE=ready"
"%ADB%" -s %ANDROID_DEVICE% shell "ip -4 addr show wlan0"
exit /b 0
