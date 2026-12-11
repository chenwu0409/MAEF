@echo off
rem ---------------------------------------------------------------------------
rem The summary of the test reports of the round, as one standing helper
rem command.
rem
rem It reads the surefire reports of the last run
rem   Java/meetus-api/target/surefire-reports
rem and prints the counts per test class, the totals and the names of the
rem failed cases. It never calls Maven, never calls the vendor and never
rem writes anything.
rem ---------------------------------------------------------------------------
setlocal
if not defined MEETUS_PROJECT_ROOT set "MEETUS_PROJECT_ROOT=F:\projects\meetusmvp\meet-us"
set "HERE=%~dp0"
set "MAEF_PROJECT_ROOT=%MEETUS_PROJECT_ROOT%"
if not defined MAEF_SUREFIRE_DIR set "MAEF_SUREFIRE_DIR=%MEETUS_PROJECT_ROOT%\Java\meetus-api\target\surefire-reports"
call node "%HERE%surefire-summary.mjs"
exit /b %ERRORLEVEL%
