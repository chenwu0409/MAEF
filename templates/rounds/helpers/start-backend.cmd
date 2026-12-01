@echo off
rem ---------------------------------------------------------------------------
rem The start of the backend, as one of the standing helper commands.
rem
rem The configuration of the backend comes from the environment only:
rem   DB_PASSWORD / DB_USERNAME     the database, from the user scope
rem   MINIMAX_API_KEY               the credential of the cloud vendor
rem   MEETUS_JWT_SECRET             the signing secret of the token
rem   MEETUS_LOGIN_PASSWORD_SALT    the salt of the legacy password digest
rem
rem No value is written into any repository and no value is printed. The
rem values that the machine does not carry in its user scope are read from
rem the secrets file that the host keeps OUTSIDE both repositories; its path
rem comes from MAEF_SECRETS_CMD, and the candidates are the trial root and
rem the material directory of the earlier rounds.
rem The file is optional: without it the backend starts with the values that
rem the user scope carries.
rem
rem The script is idempotent: when the port already listens, it says so and
rem starts nothing.
rem ---------------------------------------------------------------------------
setlocal
if not defined MEETUS_PROJECT_ROOT set "MEETUS_PROJECT_ROOT=F:\projects\meetusmvp\meet-us"
if not defined MAEF_TRIAL_DIR set "MAEF_TRIAL_DIR=C:\Users\Public\maef-trial"
if not defined BACKEND_PORT set "BACKEND_PORT=8082"
if not defined MAEF_SECRETS_CMD set "MAEF_SECRETS_CMD="

for /f "usebackq delims=" %%v in (`powershell -NoProfile -NonInteractive -Command "[Environment]::GetEnvironmentVariable('DB_PASSWORD','User')"`) do set "DB_PASSWORD=%%v"
for /f "usebackq delims=" %%v in (`powershell -NoProfile -NonInteractive -Command "[Environment]::GetEnvironmentVariable('DB_USERNAME','User')"`) do set "DB_USERNAME=%%v"
for /f "usebackq delims=" %%v in (`powershell -NoProfile -NonInteractive -Command "[Environment]::GetEnvironmentVariable('MINIMAX_API_KEY','User')"`) do set "MINIMAX_API_KEY=%%v"
for /f "usebackq delims=" %%v in (`powershell -NoProfile -NonInteractive -Command "[Environment]::GetEnvironmentVariable('MINIMAX_API_KEY_STARTER','User')"`) do if not defined MINIMAX_API_KEY set "MINIMAX_API_KEY=%%v"
rem The secrets file is optional: without it the backend starts with the
rem values that the user scope carries. Its path comes from
rem MAEF_SECRETS_CMD; the candidates are the trial root and the material
rem directory of the earlier rounds, where the file of the host really is.
set "SECRETS="
if defined MAEF_SECRETS_CMD if exist "%MAEF_SECRETS_CMD%" set "SECRETS=%MAEF_SECRETS_CMD%"
if not defined SECRETS if exist "%MAEF_TRIAL_DIR%\secrets.cmd" set "SECRETS=%MAEF_TRIAL_DIR%\secrets.cmd"
if not defined SECRETS if exist "%MAEF_TRIAL_DIR%\run-59\secrets.cmd" set "SECRETS=%MAEF_TRIAL_DIR%\run-59\secrets.cmd"
if defined SECRETS call "%SECRETS%"

if not defined FFMPEG_PATH set "FFMPEG_PATH=F:\devenvironment\ffmpeg\ffmpeg-9.0.2-essentials_build\bin\ffmpeg.exe"
if not defined FFPROBE_PATH set "FFPROBE_PATH=F:\devenvironment\ffmpeg\ffmpeg-9.0.2-essentials_build\bin\ffprobe.exe"
if not defined ASR_PROVIDER set "ASR_PROVIDER=minimax"
if not defined MINIMAX_ASR_WORKSPACE_DIR set "MINIMAX_ASR_WORKSPACE_DIR=%MAEF_TRIAL_DIR%\asr-workspace"
if not defined MINIMAX_LLM_BASE_URL set "MINIMAX_LLM_BASE_URL=https://api.minimax.cn/v1"
if exist "%MAEF_TRIAL_DIR%\llm-base-url.txt" (
  for /f "usebackq delims=" %%v in ("%MAEF_TRIAL_DIR%\llm-base-url.txt") do set "MINIMAX_LLM_BASE_URL=%%v"
)

if not exist "%MAEF_TRIAL_DIR%\logs" mkdir "%MAEF_TRIAL_DIR%\logs"

set LISTEN=
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":%BACKEND_PORT% " ^| findstr "LISTENING"') do set LISTEN=%%p
if not "%LISTEN%"=="" (
  echo backend-already-listening
  exit /b 0
)
if "%DB_PASSWORD%"=="" (
  echo missing-DB_PASSWORD
  exit /b 1
)
if "%MINIMAX_API_KEY%"=="" (
  echo missing-MINIMAX_API_KEY
  exit /b 1
)
cd /d "%MEETUS_PROJECT_ROOT%\Java\meetus-api"
echo backend-starting port=%BACKEND_PORT%
java -jar target\meetus-api-1.0.0.jar --server.port=%BACKEND_PORT% >> "%MAEF_TRIAL_DIR%\logs\backend.log" 2>> "%MAEF_TRIAL_DIR%\logs\backend.err"
exit /b %ERRORLEVEL%
