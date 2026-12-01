@echo off
rem ---------------------------------------------------------------------------
rem The targeted test run, as one standing helper command.
rem
rem This is the command of the iteration: it runs the test classes that the
rem change is about, and nothing else. The whole suite is a separate command
rem (verify-all.cmd) that runs once, at the end of the round.
rem
rem Which classes are targeted comes from the file
rem   Java/meetus-api/target/maef-targeted-tests.txt
rem (one or more class names, separated by a comma). The file lives in the
rem write face of the round, so the role may write it. When the file is
rem absent the default list below is used.
rem
rem The run is offline and without `clean` (a `clean` would delete files
rem inside the write face). The tests that need the cloud vendor skip
rem themselves when the credential is absent, and the flag
rem -Dmeetus.allow.real.external.tests=0 keeps them off: the round calls no
rem vendor here.
rem
rem The full output goes to a log file, so the console shows only the
rem summary and the exit code of Maven is the exit code of this script.
rem ---------------------------------------------------------------------------
setlocal
if not defined MEETUS_PROJECT_ROOT set "MEETUS_PROJECT_ROOT=F:\projects\meetusmvp\meet-us"
if not defined MAEF_TRIAL_DIR set "MAEF_TRIAL_DIR=C:\Users\Public\maef-trial"
set "HERE=%~dp0"
set "LOGDIR=%MAEF_TRIAL_DIR%\logs"
if not exist "%LOGDIR%" mkdir "%LOGDIR%"
set "LISTFILE=%MEETUS_PROJECT_ROOT%\Java\meetus-api\target\maef-targeted-tests.txt"

set TARGETS=LlmResponseParserTest
if exist "%LISTFILE%" (
  set /p TARGETS=<"%LISTFILE%"
)
if "%TARGETS%"=="" set TARGETS=LlmResponseParserTest
echo targets=%TARGETS%

cd /d "%MEETUS_PROJECT_ROOT%"
call mvn --batch-mode --no-transfer-progress -o -s "%HERE%maven-settings.xml" -Dmeetus.allow.real.external.tests=0 -Dtest=%TARGETS% -Dsurefire.failIfNoSpecifiedTests=false test -f Java/meetus-api/pom.xml > "%LOGDIR%\verify-target.log" 2>&1
set RC=%ERRORLEVEL%
echo mvn-exit=%RC%
echo log=%LOGDIR%\verify-target.log
findstr /C:"Tests run:" "%LOGDIR%\verify-target.log"
findstr /C:"BUILD SUCCESS" "%LOGDIR%\verify-target.log" >nul && echo build=SUCCESS
findstr /C:"BUILD FAILURE" "%LOGDIR%\verify-target.log" >nul && echo build=FAILURE
exit /b %RC%
