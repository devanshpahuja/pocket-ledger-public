[CmdletBinding(SupportsShouldProcess)]
param([ValidateRange(1024, 65535)][int]$Port)

$ErrorActionPreference = 'Stop'
$stopped = 0
$seen = @{}
$listenerPattern = '^\s*TCP\s+127\.0\.0\.1:(\d+)\s+\S+\s+LISTENING\s+(\d+)\s*$'
foreach ($line in (netstat.exe -ano -p tcp)) {
    if ($line -notmatch $listenerPattern) { continue }
    $localPort = [int]$Matches[1]
    $serverId = [int]$Matches[2]
    if (($Port -and $localPort -ne $Port) -or $seen.ContainsKey($serverId)) { continue }
    $process = Get-Process -Id $serverId -ErrorAction SilentlyContinue
    if (!$process -or $process.ProcessName -ne 'node') { continue }
    $started = $process.StartTime

    # Confirm the app before stopping a Node process on any local port.
    $base = "http://127.0.0.1:$localPort"
    try {
        $page = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -MaximumRedirection 0 -Uri "$base/"
        if ($page.Content -notmatch '<title>\s*Pocket Ledger\s*</title>') { continue }
        $app = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -MaximumRedirection 0 -Uri "$base/app.js"
        if ($app.Content -notmatch 'function importCsv\(') { continue }
    } catch { continue }

    $running = Get-Process -Id $serverId -ErrorAction SilentlyContinue
    if (!$running -or $running.StartTime -ne $started) { continue }
    $seen[$serverId] = $true
    if ($PSCmdlet.ShouldProcess("Pocket Ledger on port $localPort (PID $serverId)", 'Stop server')) {
        Stop-Process -InputObject $running -Confirm:$false
        $stopped++
    }
}

if (!$WhatIfPreference) { Write-Output "Stopped $stopped Pocket Ledger server(s)." }
