@echo off
rem ---------------------------------------------------------------------------
rem The search of the MAEF framework repository, as one standing helper
rem command.
rem
rem The native runtime of the roles cannot search: the resources of the tools
rem `grep` and `glob` are the search patterns and not the paths, so a search
rem cannot be limited to the read face of the round. This command is the
rem search instead. It is deterministic and it is granted once.
rem
rem Usage:
rem   maef-search.cmd --root <dir> --pattern <text> [--ignore-case] [--regex]
rem                    [--include <ext>] [--max-results <n>]
rem
rem The root is a directory inside the repository, relative to it. The
rem command never leaves the repository, never calls the vendor and never
rem writes anything.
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
call node "%HERE%maef-search.mjs" %*
exit /b %ERRORLEVEL%
