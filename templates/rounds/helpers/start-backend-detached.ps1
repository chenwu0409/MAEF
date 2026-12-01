# The detached start of the backend, as one of the standing helper commands.
#
# The backend has to outlive the shell that starts it: the process tree of a
# shell of the harness is cleaned up when that shell ends, and a backend that
# belongs to such a tree dies with it. This script therefore starts the
# backend through WMI, which makes the Windows management service the parent
# of the new process.
#
# The wait is bounded (BACKEND_START_TIMEOUT_S, default 90 seconds). The
# script reports the state of the port and stops: it does not poll forever.
$ErrorActionPreference = 'Stop'

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $env:MEETUS_PROJECT_ROOT) { $env:MEETUS_PROJECT_ROOT = 'F:\projects\meetusmvp\meet-us' }
if (-not $env:MAEF_TRIAL_DIR) { $env:MAEF_TRIAL_DIR = 'C:\Users\Public\maef-trial' }
if (-not $env:BACKEND_PORT) { $env:BACKEND_PORT = '8082' }
$timeoutS = 90
if ($env:BACKEND_START_TIMEOUT_S) { $timeoutS = [int]$env:BACKEND_START_TIMEOUT_S }

$launcher = Join-Path $here 'start-backend.cmd'
$workDir = Join-Path $env:MEETUS_PROJECT_ROOT 'Java\meetus-api'
$port = [int]$env:BACKEND_PORT

$listen = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if ($listen) {
  Write-Output ("backend-already-listening pid=" + $listen.OwningProcess)
  exit 0
}

$cmd = 'cmd /c "' + $launcher + '"'
$result = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
  CommandLine     = $cmd
  CurrentDirectory = $workDir
}
Write-Output ("wmi-create-return=" + $result.ReturnValue + " pid=" + $result.ProcessId)

$deadline = (Get-Date).AddSeconds($timeoutS)
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Seconds 3
  $listen = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  if ($listen) {
    Write-Output ("backend-listening pid=" + $listen.OwningProcess)
    exit 0
  }
}
Write-Output ("backend-not-listening-after=" + $timeoutS + "s")
exit 1
