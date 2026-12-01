@echo off
rem ---------------------------------------------------------------------------
rem The read only web panel of this package.
rem
rem The panel shows the runs of this package. It writes nothing, starts no
rem role and reads no credential. It binds the loopback interface only.
rem
rem This entry is kept for troubleshooting: the unified start brings the panel
rem up together with the Core.
rem
rem   bin\maef-panel.cmd
rem ---------------------------------------------------------------------------
setlocal
node "%~dp0..\app\tools\maef-runtime\maef-runtime.mjs" panel
exit /b %ERRORLEVEL%
