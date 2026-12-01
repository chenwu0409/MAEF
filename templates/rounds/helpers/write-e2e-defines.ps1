# Writes the dart-define file for the App-side upload run.
#
# The credential values live in the repository-outside secrets file of the
# owner (C:/Users/Public/maef-trial/run-59/secrets.cmd). This script reads
# them, writes a JSON define file, and prints ONLY the path of the file it
# wrote. It never prints a credential value and never writes one into the
# repository.
#
#   powershell -File write-e2e-defines.ps1 -OutFile <path>
#
# Exit codes: 0 ok, 2 secrets file missing, 3 keys missing.
param(
  [string]$SecretsFile = 'C:\Users\Public\maef-trial\run-59\secrets.cmd',
  [string]$OutFile = ''
)
$ErrorActionPreference = 'Stop'
if (-not $OutFile) {
  $OutFile = Join-Path $env:TEMP 'maef-e2e-defines.json'
}
if (-not (Test-Path -LiteralPath $SecretsFile)) {
  Write-Output ('missing-secrets=' + $SecretsFile)
  exit 2
}
$vars = @{}
foreach ($line in Get-Content -LiteralPath $SecretsFile) {
  if ($line -match '^\s*set\s+"([A-Z0-9_]+)=(.*)"\s*$') { $vars[$Matches[1]] = $Matches[2] }
}
$user = $vars['MAEF_E2E_USERNAME']
$pass = $vars['MAEF_E2E_PASSWORD']
if (-not $user -or -not $pass) {
  Write-Output 'missing-keys=MAEF_E2E_USERNAME|MAEF_E2E_PASSWORD'
  exit 3
}
$json = @{ E2E_USERNAME = $user; E2E_PASSWORD = $pass } | ConvertTo-Json -Compress
# UTF-8 without BOM: the flutter tool reads this file as a JSON object and a
# BOM would turn it into an unparsable env file.
[System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding($false)))
Write-Output $OutFile
exit 0
