@echo off
rem ---------------------------------------------------------------------------
rem The unified stop of this package: the Core and the web panel of this data
rem root, and nothing else.
rem
rem The Core is stopped through the authenticated stop of the Core itself (the
rem store id and the execution epoch of the discovery record have to match).
rem The web panel is ended by number only when this package can prove that the
rem process is its own: the same start moment, the same program, the same
rem arguments. The OpenCode backend of the person is never touched.
rem
rem   bin\maef-stop.cmd
rem ---------------------------------------------------------------------------
setlocal
node "%~dp0..\app\tools\maef-runtime\maef-runtime.mjs" stop
exit /b %ERRORLEVEL%
