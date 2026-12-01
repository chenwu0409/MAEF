@echo off
rem ---------------------------------------------------------------------------
rem Every other command of the CLI of MAEF, unchanged.
rem
rem   bin\maef.cmd core stop
rem   bin\maef.cmd work-loop status --run-id <id>
rem   bin\maef.cmd help
rem ---------------------------------------------------------------------------
setlocal
node "%~dp0..\app\tools\maef-runtime\maef-runtime.mjs" cli %*
exit /b %ERRORLEVEL%
