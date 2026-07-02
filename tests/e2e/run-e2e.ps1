# E2E run: starts a local server (repo root), runs the headless driver in Microsoft Edge
# (with timeout + clean shutdown), parses the result and cleans up.
# Usage:  powershell -ExecutionPolicy Bypass -File tests\e2e\run-e2e.ps1
# (ASCII-only on purpose: Windows PowerShell 5.1 reads .ps1 as ANSI.)
param([int]$Port = 8771, [int]$Budget = 90000, [int]$TimeoutSec = 240)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)   # tests/e2e -> repo root
Set-Location $repo

$edge = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { Write-Error 'Microsoft Edge not found.'; exit 2 }
$py = (Get-Command python -ErrorAction SilentlyContinue); if (-not $py) { $py = Get-Command py -ErrorAction SilentlyContinue }
if (-not $py) { Write-Error 'Python not found (needed for the local test server).'; exit 2 }

& node "tests\e2e\gen-drive.mjs"

$prof = Join-Path $env:TEMP ("e2e_edge_" + [System.Guid]::NewGuid().ToString('N'))
$out = New-TemporaryFile
$server = $null; $ep = $null
# Snapshot existing Edge PIDs so we only kill the ones THIS run spawns (spares your browser).
$preEdge = @(Get-Process msedge -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)
try {
  $server = Start-Process -FilePath $py.Source -ArgumentList @('-m', 'http.server', "$Port") -WorkingDirectory $repo -PassThru -WindowStyle Hidden
  Start-Sleep -Seconds 2
  $url = "http://localhost:$Port/src/_e2e.html"
  $eArgs = @('--headless=new', '--disable-gpu', '--disable-software-rasterizer', '--no-sandbox', '--no-first-run',
    '--disable-extensions', '--disable-background-networking', '--disable-dev-shm-usage',
    '--window-size=1440,900',
    "--user-data-dir=$prof", "--virtual-time-budget=$Budget", '--dump-dom', $url)
  $ep = Start-Process -FilePath $edge -ArgumentList $eArgs -PassThru -RedirectStandardOutput $out.FullName -WindowStyle Hidden
  # headless Edge does not always exit after --dump-dom -> wait with timeout, then kill
  $ep | Wait-Process -Timeout $TimeoutSec -ErrorAction SilentlyContinue
  $dom = Get-Content -Raw -Path $out.FullName
} finally {
  if ($server) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue }
  # Beendet die von DIESEM Lauf gestarteten Edge-(Kind-)Prozesse via taskkill /T (Prozessbaum);
  # vorhandene Edge-Fenster (im Snapshot) bleiben unangetastet. Kurze Wiederholung gegen Nachzuegler.
  for ($i = 0; $i -lt 3; $i++) {
    $stray = @(Get-Process msedge -ErrorAction SilentlyContinue | Where-Object { $preEdge -notcontains $_.Id })
    if (-not $stray) { break }
    foreach ($p in $stray) { & taskkill /F /T /PID $p.Id 2>$null | Out-Null }
    Start-Sleep -Milliseconds 400
  }
  Remove-Item $out.FullName -ErrorAction SilentlyContinue
  Remove-Item (Join-Path $repo 'src\_e2e.html') -ErrorAction SilentlyContinue
  Remove-Item $prof -Recurse -Force -ErrorAction SilentlyContinue
}

$m = [regex]::Match($dom, 'RESULT::(.*?)::END')
if (-not $m.Success) { Write-Error 'No E2E result (driver did not finish / budget too small).'; exit 1 }
$items = $m.Groups[1].Value -split '\|'
$fail = 0
foreach ($it in $items) {
  if ($it -match '=FAIL') { $fail++; Write-Host "  FAIL  $it" -ForegroundColor Red }
  else { Write-Host "  ok    $it" -ForegroundColor Green }
}

# Decode detailed trace -> tests/e2e/last-run.log
$logPath = Join-Path $PSScriptRoot 'last-run.log'
$tm = [regex]::Match($dom, 'TRACE64::(.*?)::END')
if ($tm.Success) {
  $lines = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($tm.Groups[1].Value)) | ConvertFrom-Json
  $header = "E2E run {0}  -  {1} entries, {2} fail" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $items.Count, $fail
  @($header, '') + $lines | Set-Content -Path $logPath -Encoding utf8
  Write-Host "`nLog: $logPath" -ForegroundColor Cyan
}
Write-Host ("E2E: {0} entries, {1} fail" -f $items.Count, $fail)
exit ($(if ($fail) { 1 } else { 0 }))
