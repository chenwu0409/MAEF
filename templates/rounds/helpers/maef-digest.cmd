@echo off
rem ---------------------------------------------------------------------------
rem The digest of the files that are under review in the MAEF framework
rem repository, as one standing helper command.
rem
rem Usage: maef-digest.cmd <path> [<path>...]
rem
rem The command prints, for every path, the sha256 of the file, its size and
rem its number of lines. It never prints the content of a file and never
rem writes anything. A path that resolves outside the repository is refused.
rem
rem The repository root is the one this helper lives in, three levels up.
rem It can be overridden with MAEF_PROJECT_ROOT for a manual host run.
rem
rem Prepared on 2026-11-27 for run-70 (business workspace apart from the
rem verification workspace of the reviewer).
rem ---------------------------------------------------------------------------
setlocal
set "HERE=%~dp0"
set "MAEF_PROJECT_ROOT=%HERE%..\..\.."
cd /d "%MAEF_PROJECT_ROOT%" || exit /b 2
call node "%HERE%file-digest.mjs" %*
exit /b %ERRORLEVEL%
