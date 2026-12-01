@echo off
rem ---------------------------------------------------------------------------
rem The unified start of this package: the Core first, then the web panel.
rem
rem Both are confirmed before the result is written. A Core that comes up and
rem a panel that does not is a partial success: it is reported as such, the
rem Core keeps running, and the exit code says that the start was not
rem complete.
rem
rem The OpenCode backend of the person who runs the package is never started,
rem never stopped and never reconfigured here.
rem
rem   bin\maef-start.cmd
rem ---------------------------------------------------------------------------
setlocal
node "%~dp0..\app\tools\maef-runtime\maef-runtime.mjs" start
exit /b %ERRORLEVEL%
