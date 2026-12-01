@echo off
rem ---------------------------------------------------------------------------
rem The preflight of the backend environment, as one standing helper command.
rem
rem It checks that the values the backend needs are RESOLVABLE and prints
rem only the NAMES of the ones that are missing. It never prints a value.
rem
rem It exists because a helper that stops a working backend and cannot start
rem it again leaves the round worse than it found it. The caller runs this
rem BEFORE it stops anything.
rem
rem The values come from two places, in this order:
rem   1. the user scope of the machine (DB_PASSWORD, DB_USERNAME, ...);
rem   2. the secrets file that the host keeps OUTSIDE both repositories.
rem      Its path comes from MAEF_SECRETS_CMD, and the candidates are the
rem      trial root and the material directory of the earlier rounds, where
rem      the file of the host really is.
rem ---------------------------------------------------------------------------
setlocal
if not defined MEETUS_PROJECT_ROOT set "MEETUS_PROJECT_ROOT=F:\projects\meetusmvp\meet-us"
if not defined MAEF_TRIAL_DIR set "MAEF_TRIAL_DIR=C:\Users\Public\maef-trial"
if not defined BACKEND_PORT set "BACKEND_PORT=8082"

rem --- the secrets file: the explicit path, then the two candidates --------
set "SECRETS="
if defined MAEF_SECRETS_CMD if exist "%MAEF_SECRETS_CMD%" set "SECRETS=%MAEF_SECRETS_CMD%"
if not defined SECRETS if exist "%MAEF_TRIAL_DIR%\secrets.cmd" set "SECRETS=%MAEF_TRIAL_DIR%\secrets.cmd"
if not defined SECRETS if exist "%MAEF_TRIAL_DIR%\run-59\secrets.cmd" set "SECRETS=%MAEF_TRIAL_DIR%\run-59\secrets.cmd"

rem --- the user scope of the machine (names only; values are never printed)
for /f "usebackq delims=" %%v in (`powershell -NoProfile -NonInteractive -Command "[Environment]::GetEnvironmentVariable('DB_PASSWORD','User')"`) do set "DB_PASSWORD=%%v"
for /f "usebackq delims=" %%v in (`powershell -NoProfile -NonInteractive -Command "[Environment]::GetEnvironmentVariable('DB_USERNAME','User')"`) do set "DB_USERNAME=%%v"
for /f "usebackq delims=" %%v in (`powershell -NoProfile -NonInteractive -Command "[Environment]::GetEnvironmentVariable('MINIMAX_API_KEY','User')"`) do set "MINIMAX_API_KEY=%%v"
for /f "usebackq delims=" %%v in (`powershell -NoProfile -NonInteractive -Command "[Environment]::GetEnvironmentVariable('MINIMAX_API_KEY_STARTER','User')"`) do if not defined MINIMAX_API_KEY set "MINIMAX_API_KEY=%%v"
if defined SECRETS call "%SECRETS%"

rem --- what the backend cannot start without --------------------------------
set "MISSING="
if not defined DB_PASSWORD set "MISSING=%MISSING% DB_PASSWORD"
if not defined MINIMAX_API_KEY set "MISSING=%MISSING% MINIMAX_API_KEY"
if not defined MEETUS_JWT_SECRET set "MISSING=%MISSING% MEETUS_JWT_SECRET"
if not defined MEETUS_LOGIN_PASSWORD_SALT set "MISSING=%MISSING% MEETUS_LOGIN_PASSWORD_SALT"

if not "%MISSING%"=="" (
  echo backend-env-missing=%MISSING%
  echo secrets-file=%SECRETS%
  exit /b 1
)
if defined SECRETS (
  echo backend-env-ok secrets-file=%SECRETS%
) else (
  echo backend-env-ok secrets-file=none
)
exit /b 0
