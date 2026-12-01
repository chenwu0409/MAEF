@echo off
rem ---------------------------------------------------------------------------
rem The web panel of this package in the browser of the person.
rem
rem The panel is started if it is not running, and the browser is opened on it.
rem In an automated run the browser is not opened at all: the address is
rem written to the output instead.
rem
rem   bin\maef-panel-open.cmd
rem ---------------------------------------------------------------------------
setlocal
node "%~dp0..\app\tools\maef-runtime\maef-runtime.mjs" panel-open
exit /b %ERRORLEVEL%
