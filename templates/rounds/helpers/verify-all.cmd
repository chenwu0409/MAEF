@echo off
rem ---------------------------------------------------------------------------
rem The whole unit test suite of the backend, as one standing helper command.
rem
rem This command runs ONCE per round, at the end: it is the acceptance
rem signal of the suite, not the instrument of the iteration. During the
rem iteration the targeted command (verify-target.cmd) is the one that runs.
rem
rem The run is offline and without `clean` (a `clean` would delete files
rem inside the write face). The tests that need the cloud vendor skip
rem themselves when the credential is absent, and the flag
rem -Dmeetus.allow.real.external.tests=0 keeps them off: the round calls no
rem vendor here.
rem
rem The full output goes to a log file, so the console shows only the
rem summary and the exit code of Maven is the exit code of this script. The
rem reports of the tests stay in Java/meetus-api/target/surefire-reports,
rem which is the read face of the guardian.
rem ---------------------------------------------------------------------------
setlocal
if not defined MEETUS_PROJECT_ROOT set "MEETUS_PROJECT_ROOT=F:\projects\meetusmvp\meet-us"
if not defined MAEF_TRIAL_DIR set "MAEF_TRIAL_DIR=C:\Users\Public\maef-trial"
set "HERE=%~dp0"
set "LOGDIR=%MAEF_TRIAL_DIR%\logs"
if not exist "%LOGDIR%" mkdir "%LOGDIR%"

cd /d "%MEETUS_PROJECT_ROOT%"
call mvn --batch-mode --no-transfer-progress -o -s "%HERE%maven-settings.xml" -Dmeetus.allow.real.external.tests=0 test -f Java/meetus-api/pom.xml > "%LOGDIR%\verify-all.log" 2>&1
set RC=%ERRORLEVEL%
echo mvn-exit=%RC%
echo log=%LOGDIR%\verify-all.log
findstr /C:"Tests run:" "%LOGDIR%\verify-all.log" | findstr /R /C:"Tests run: [0-9]*," | findstr /V "in com"
findstr /C:"BUILD SUCCESS" "%LOGDIR%\verify-all.log" >nul && echo build=SUCCESS
findstr /C:"BUILD FAILURE" "%LOGDIR%\verify-all.log" >nul && echo build=FAILURE
exit /b %RC%
