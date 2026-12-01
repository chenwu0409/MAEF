@echo off
rem ---------------------------------------------------------------------------
rem The evidence of the backend, as one standing helper command.
rem
rem The judgment of a failure starts with the evidence, not with an
rem inference: the log of the backend is where the database, the vendor and
rem the runtime of the service say what actually happened. This command
rem prints the tail of that log and the lines that carry an error, so a
rem failure can be named instead of guessed.
rem
rem It prints no credential: it prints the log of the backend, which the
rem backend wrote itself.
rem ---------------------------------------------------------------------------
setlocal
if not defined MAEF_TRIAL_DIR set "MAEF_TRIAL_DIR=C:\Users\Public\maef-trial"
set "LOGDIR=%MAEF_TRIAL_DIR%\logs"
set "LOG=%LOGDIR%\backend.log"
set "ERR=%LOGDIR%\backend.err"

if not exist "%LOG%" (
  echo no-backend-log path=%LOG%
  exit /b 0
)
echo log=%LOG%
powershell -NoProfile -NonInteractive -Command "Get-Content -LiteralPath '%LOG%' -Tail 200"
echo ---- errors-of-the-last-2000-lines ----
powershell -NoProfile -NonInteractive -Command "Get-Content -LiteralPath '%LOG%' -Tail 2000 | Select-String -Pattern 'ERROR|Exception|Caused by|SQLException|Data truncated' | Select-Object -Last 40"
if exist "%ERR%" (
  echo err=%ERR%
  powershell -NoProfile -NonInteractive -Command "Get-Content -LiteralPath '%ERR%' -Tail 40"
)
exit /b 0
