@echo off
rem ---------------------------------------------------------------------------
rem The test and build entry of the MAEF framework repository.
rem
rem One command, one argument: the roles of a round run the targeted cases,
rem the whole suite, the build, the type check, the lint and the security scan
rem through this helper, instead of each of them spelling out a long command.
rem
rem Usage:
rem   maef-test.cmd test [filter]   vitest. Without a filter, or with the
rem                                  filter "all", the whole suite runs; with a
rem                                  path fragment only the matching files run.
rem   maef-test.cmd build           the build (tsc -b).
rem   maef-test.cmd typecheck       the type check (tsc -b --force).
rem   maef-test.cmd lint            the lint (eslint).
rem   maef-test.cmd security        the security scan (scripts/security-gate.mjs).
rem
rem Exit code: the exit code of the tool that was called (0 is success, a
rem   non-zero code is a failure). A wrong usage exits 2.
rem
rem The write footprint of this helper is the write footprint of the tools it
rem   calls: the caches and the build outputs of pnpm, vitest and tsc, in the
rem   places those tools already use (node_modules/.vitest, dist, the tsbuildinfo
rem   files). The helper creates no directory of its own.
rem
rem Prepared on 2026-11-27 for run-70 (business workspace apart from the
rem   verification workspace of the reviewer).
rem ---------------------------------------------------------------------------
setlocal
set "REPO=%~dp0..\..\.."
cd /d "%REPO%" || exit /b 2
set "MODE=%~1"
if "%MODE%"=="" goto usage

if /I "%MODE%"=="test" goto test
if /I "%MODE%"=="build" goto build
if /I "%MODE%"=="typecheck" goto typecheck
if /I "%MODE%"=="lint" goto lint
if /I "%MODE%"=="security" goto security
goto usage

:test
set "FILTER=%~2"
if "%FILTER%"=="" goto test_all
if /I "%FILTER%"=="all" goto test_all
call pnpm exec vitest run "%FILTER%"
exit /b %errorlevel%

:test_all
call pnpm exec vitest run
exit /b %errorlevel%

:build
call pnpm run build
exit /b %errorlevel%

:typecheck
call pnpm run typecheck
exit /b %errorlevel%

:lint
call pnpm run lint
exit /b %errorlevel%

:security
call node scripts/security-gate.mjs
exit /b %errorlevel%

:usage
echo usage: maef-test.cmd ^<test^|build^|typecheck^|lint^|security^> [filter]
exit /b 2
