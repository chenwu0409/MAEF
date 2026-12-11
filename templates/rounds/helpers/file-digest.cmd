@echo off
rem ---------------------------------------------------------------------------
rem The digest of the files that are under review, as one standing helper
rem command.
rem
rem The parameters come from the request file
rem   Java/meetus-api/target/maef-requests/digest.json
rem which the role writes with its file tool. A path given on the command
rem line is digested as well, for a manual run of the host.
rem
rem The command prints the digest, the size and the number of the lines of
rem each file. It never prints the content of a file and never writes
rem anything.
rem ---------------------------------------------------------------------------
setlocal
if not defined MEETUS_PROJECT_ROOT set "MEETUS_PROJECT_ROOT=F:\projects\meetusmvp\meet-us"
set "HERE=%~dp0"
set "MAEF_PROJECT_ROOT=%MEETUS_PROJECT_ROOT%"
rem The request file is looked up in the places the roles may write; the
rem helper names the file it used in its output.
call node "%HERE%file-digest.mjs" %*
exit /b %ERRORLEVEL%
