@echo off
rem ---------------------------------------------------------------------------
rem The counted way to a call that reaches the vendor.
rem
rem   vendor-call.cmd --role <role> --key <key> [--grant <grant.json>]
rem
rem The standing grant of the owner says which commands reach the vendor and
rem how many times each of them may run in one round. This command counts the
rem call in the ledger of the round, refuses the call that is above the
rem number the grant allows, and only then runs the command of the vendor.
rem
rem The count is taken before the command of the vendor runs, so that a call
rem that crashes is still a call that reached the vendor.
rem ---------------------------------------------------------------------------
setlocal
set "HERE=%~dp0"
call node "%HERE%vendor-call.mjs" %*
exit /b %ERRORLEVEL%
