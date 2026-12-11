@echo off
rem ---------------------------------------------------------------------------
rem The diagnosis of this package: what is here, what is missing and what the
rem OpenCode backend answers. It reads only; it starts nothing.
rem
rem   bin\maef-doctor.cmd
rem ---------------------------------------------------------------------------
setlocal
node "%~dp0..\app\tools\maef-runtime\maef-runtime.mjs" doctor
exit /b %ERRORLEVEL%
