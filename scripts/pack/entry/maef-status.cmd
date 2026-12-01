@echo off
rem ---------------------------------------------------------------------------
rem The status of this package: the Core and the web panel. It reads only; it
rem starts nothing.
rem
rem   bin\maef-status.cmd
rem ---------------------------------------------------------------------------
setlocal
node "%~dp0..\app\tools\maef-runtime\maef-runtime.mjs" status
exit /b %ERRORLEVEL%
