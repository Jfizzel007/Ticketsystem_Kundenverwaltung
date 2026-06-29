# Lokaler Mini-Webserver fuer die Kundenverwaltung.
# Keine Installation noetig - laeuft mit dem in Windows enthaltenen PowerShell.
# Wird vom Starter "Kundenverwaltung starten.bat" aufgerufen (Fallback, falls kein Python da ist).
$ErrorActionPreference = 'Stop'
$root = Join-Path $PSScriptRoot 'src'
$port = 8000

# Korrekte MIME-Typen - WICHTIG: .js muss als text/javascript ausgeliefert werden,
# sonst fuehrt der Browser die ES-Module nicht aus.
$mime = @{
  '.html' = 'text/html; charset=utf-8';       '.js'   = 'text/javascript; charset=utf-8';
  '.mjs'  = 'text/javascript; charset=utf-8';  '.css'  = 'text/css; charset=utf-8';
  '.json' = 'application/json; charset=utf-8'; '.svg'  = 'image/svg+xml';
  '.ico'  = 'image/x-icon';  '.png' = 'image/png';  '.jpg' = 'image/jpeg';
  '.jpeg' = 'image/jpeg';    '.gif' = 'image/gif';  '.woff' = 'font/woff'; '.woff2' = 'font/woff2'
}

$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
$listener.Start()
$url = "http://localhost:$port/"
Write-Host ""
Write-Host "  Kundenverwaltung laeuft auf $url"
Write-Host "  Zum Beenden dieses Fenster schliessen."
Write-Host ""
Start-Process $url

$rootFull = [System.IO.Path]::GetFullPath($root)
while ($true) {
  $client = $listener.AcceptTcpClient()
  try {
    # Read-Timeout: Browser oeffnen oft leere "preconnect"-Sockets. Ohne Timeout wuerde
    # dieser Single-Thread-Server dort ewig auf eine Anfrage warten und CSS/JS nie
    # ausliefern. Nach 2 s wird ein stiller Socket verworfen und der naechste bedient.
    $client.ReceiveTimeout = 2000
    $stream = $client.GetStream()
    $stream.ReadTimeout = 2000
    $reader = New-Object System.IO.StreamReader($stream)
    $requestLine = $reader.ReadLine()
    if (-not $requestLine) { continue }
    $parts = $requestLine.Split(' ')
    $rawPath = if ($parts.Length -ge 2) { $parts[1] } else { '/' }
    $rel = [Uri]::UnescapeDataString($rawPath.Split('?')[0]).TrimStart('/')
    if ([string]::IsNullOrWhiteSpace($rel)) { $rel = 'index.html' }
    $full = [System.IO.Path]::GetFullPath((Join-Path $root $rel))
    if ($full.StartsWith($rootFull) -and (Test-Path $full -PathType Leaf)) {
      $ext = [System.IO.Path]::GetExtension($full).ToLower()
      $ct = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }
      $body = [System.IO.File]::ReadAllBytes($full)
      $status = '200 OK'
    } else {
      $ct = 'text/plain; charset=utf-8'
      $body = [System.Text.Encoding]::UTF8.GetBytes('404 Not Found')
      $status = '404 Not Found'
    }
    $header = "HTTP/1.1 $status`r`nContent-Type: $ct`r`nContent-Length: $($body.Length)`r`nCache-Control: no-store, no-cache, must-revalidate, max-age=0`r`nPragma: no-cache`r`nExpires: 0`r`nConnection: close`r`n`r`n"
    $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($header)
    $stream.Write($headerBytes, 0, $headerBytes.Length)
    $stream.Write($body, 0, $body.Length)
    $stream.Flush()
  } catch {
    # einzelne fehlerhafte Verbindung ignorieren
  } finally {
    $client.Close()
  }
}
