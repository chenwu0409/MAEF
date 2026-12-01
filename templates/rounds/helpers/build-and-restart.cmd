@echo off
rem ---------------------------------------------------------------------------
rem The build and the restart of the backend, as one standing helper command.
rem
rem The order is the point of this script, and it is the order that the
rem measured run of the round needed:
rem
rem   0. CHECK the environment the backend needs. A helper that stops a
rem      working backend and cannot start it again leaves the round worse
rem      than it found it, so this check runs BEFORE anything is stopped.
rem   1. STOP the backend first. On Windows the running process holds the
rem      jar open, so a repackage that runs while the backend is up fails
rem      with a file lock, and the failed build is then mistaken for a
rem      broken source.
rem   2. Package with the tests skipped. The tests are a separate command
rem      (verify-target.cmd during the iteration, verify-all.cmd once at
rem      the end); running them here would run them twice.
rem   3. START the backend again, detached, and wait for the port with a
rem      bounded wait.
rem
rem The build is offline and writes only into Java/meetus-api/target, which
rem is the write face of the round. No credential value is read or printed.
rem ---------------------------------------------------------------------------
setlocal
if not defined MEETUS_PROJECT_ROOT set "MEETUS_PROJECT_ROOT=F:\projects\meetusmvp\meet-us"
if not defined MAEF_TRIAL_DIR set "MAEF_TRIAL_DIR=C:\Users\Public\maef-trial"
set "HERE=%~dp0"
set "LOGDIR=%MAEF_TRIAL_DIR%\logs"
if not exist "%LOGDIR%" mkdir "%LOGDIR%"

echo step=preflight
call "%HERE%check-backend-env.cmd"
if errorlevel 1 (
  echo preflight-failed
  echo backend-not-stopped
  exit /b 1
)

echo step=stop
powershell -NoProfile -ExecutionPolicy Bypass -File "%HERE%stop-backend.ps1"
if errorlevel 1 (
  echo stop-failed
  exit /b 1
)

echo step=package
cd /d "%MEETUS_PROJECT_ROOT%"
call mvn --batch-mode --no-transfer-progress -o -s "%HERE%maven-settings.xml" -DskipTests package -f Java/meetus-api/pom.xml > "%LOGDIR%\build-backend.log" 2>&1
set RC=%ERRORLEVEL%
echo mvn-exit=%RC%
echo log=%LOGDIR%\build-backend.log
findstr /C:"BUILD SUCCESS" "%LOGDIR%\build-backend.log" >nul && echo build=SUCCESS
findstr /C:"BUILD FAILURE" "%LOGDIR%\build-backend.log" >nul && echo build=FAILURE
if not "%RC%"=="0" (
  echo package-failed
  exit /b %RC%
)

echo step=start
powershell -NoProfile -ExecutionPolicy Bypass -File "%HERE%start-backend-detached.ps1"
if errorlevel 1 (
  echo start-failed
  exit /b 1
)
echo backend-ready
exit /b 0
