# E2E-Lauf: startet einen lokalen Server (Repo-Wurzel), führt den Headless-Treiber in
# Microsoft Edge aus, parst das Ergebnis und räumt auf.
# Aufruf:  powershell -ExecutionPolicy Bypass -File tests\e2e\run-e2e.ps1
param([int]$Port = 8771)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)   # …/tests/e2e → Repo-Wurzel
Set-Location $repo

# Edge finden
$edge = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { Write-Error 'Microsoft Edge nicht gefunden.'; exit 2 }

# Python finden
$py = (Get-Command python -ErrorAction SilentlyContinue) ?? (Get-Command py -ErrorAction SilentlyContinue)
if (-not $py) { Write-Error 'Python nicht gefunden (für den lokalen Testserver).'; exit 2 }

# Treiber-HTML erzeugen
& node "tests\e2e\gen-drive.mjs"

$prof = Join-Path $env:TEMP ("e2e_edge_" + [System.Guid]::NewGuid().ToString('N'))
$server = $null
try {
  $server = Start-Process -FilePath $py.Source -ArgumentList @('-m', 'http.server', "$Port") -WorkingDirectory $repo -PassThru -WindowStyle Hidden
  Start-Sleep -Seconds 2
  $url = "http://localhost:$Port/src/_e2e.html"
  $dom = & $edge --headless=new --disable-gpu --no-sandbox "--user-data-dir=$prof" --virtual-time-budget=40000 --dump-dom $url 2>$null | Out-String
} finally {
  if ($server) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue }
  Remove-Item (Join-Path $repo 'src\_e2e.html') -ErrorAction SilentlyContinue
  Remove-Item $prof -Recurse -Force -ErrorAction SilentlyContinue
}

$m = [regex]::Match($dom, 'RESULT::(.*?)::END')
if (-not $m.Success) { Write-Error 'Kein E2E-Ergebnis erhalten (Treiber lief nicht durch).'; exit 1 }
$items = $m.Groups[1].Value -split '\|'
$fail = 0
foreach ($it in $items) {
  if ($it -match '=FAIL') { $fail++; Write-Host "  FAIL  $it" -ForegroundColor Red }
  else { Write-Host "  ok    $it" -ForegroundColor Green }
}

# Detailliertes Protokoll dekodieren und nach tests/e2e/last-run.log schreiben
$logPath = Join-Path $PSScriptRoot 'last-run.log'
$tm = [regex]::Match($dom, 'TRACE64::(.*?)::END')
if ($tm.Success) {
  $lines = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($tm.Groups[1].Value)) | ConvertFrom-Json
  $header = "E2E-Lauf $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  —  $($items.Count) Schritte, $fail Fehler"
  ($header, '') + $lines | Set-Content -Path $logPath -Encoding utf8
  Write-Host "`nProtokoll: $logPath" -ForegroundColor Cyan
}
Write-Host ("E2E: {0} Schritte, {1} Fehler" -f $items.Count, $fail)
exit ($(if ($fail) { 1 } else { 0 }))
