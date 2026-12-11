@echo off
rem ---------------------------------------------------------------------------
rem The entry that runs one script file under the repository root.
rem
rem The reviewer uses it to run a verification script of her own: the script
rem lives in her own verification workspace, and the command surface of the
rem round holds this one fixed command only. The script path and its
rem arguments are written by the role inside her own write surface.
rem
rem Usage: maef-node.cmd <script> [args...]
rem   <script> is a path relative to the repository root, for instance
rem   build/verification/maef-reviewer/checks/overlap-check.mjs.
rem
rem Exit code: the exit code of the script; a wrong usage, or a script that
rem   does not exist, exits 2.
rem
rem Prepared on 2026-11-27 for run-70 (business workspace apart from the
rem   verification workspace of the reviewer).
rem ---------------------------------------------------------------------------
setlocal
set "REPO=%~dp0..\..\.."
cd /d "%REPO%" || exit /b 2
set "SCRIPT=%~1"
if "%SCRIPT%"=="" goto usage
if not exist "%SCRIPT%" (
  echo the script %SCRIPT% does not exist under the repository root
  exit /b 2
)
shift
call node "%SCRIPT%" %*
exit /b %errorlevel%

:usage
echo usage: maef-node.cmd ^<script^> [args...]
exit /b 2
