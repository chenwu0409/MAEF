# The stop of the backend of the standing helper commands.
#
# It stops the process that listens on the port of the backend and waits
# until the port is free again. It never touches any other process.
#
# The port comes from BACKEND_PORT (default 8082). Nothing is printed but
# the state of the port; no value of a credential is read or printed here.
$ErrorActionPreference = 'Continue'

$port = if ($env:BACKEND_PORT) { [int]$env:BACKEND_PORT } else { 8082 }

$listen = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if (-not $listen) {
  Write-Output ("backend-not-running port=" + $port)
  exit 0
}
foreach ($pid_ in ($listen | Select-Object -ExpandProperty OwningProcess -Unique)) {
  Write-Output ("stopping-pid=" + $pid_)
  Stop-Process -Id $pid_ -Force -ErrorAction SilentlyContinue
}
$deadline = (Get-Date).AddSeconds(30)
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Seconds 1
  $still = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  if (-not $still) {
    Write-Output ("port-free port=" + $port)
    exit 0
  }
}
Write-Output ("port-still-listening port=" + $port)
exit 1
