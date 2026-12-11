@echo off
rem ---------------------------------------------------------------------------
rem The stop of the web panel of this package.
rem
rem This entry is kept for troubleshooting: the unified stop stops the panel
rem together with the Core.
rem
rem   bin\maef-panel-stop.cmd
rem ---------------------------------------------------------------------------
setlocal
node "%~dp0..\app\tools\maef-runtime\maef-runtime.mjs" panel-stop
exit /b %ERRORLEVEL%
