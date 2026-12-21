# HR Pulse › Biometric Live: sends the eSSL server's device list to HR Pulse.
# Runs on the eSSL (eTimeTrackLite) server PC, once a minute, from the Windows Task Scheduler.
# It only READS the device list (serial no., names, last ping). It reads no punch and changes nothing in eSSL.
#
#   Try it first, nothing is sent:   powershell -ExecutionPolicy Bypass -File Send-EsslDevices.ps1 -Test
#   Send once:                       powershell -ExecutionPolicy Bypass -File Send-EsslDevices.ps1
#
# Settings are in config.json beside this file (copy config.sample.json). See README.md.
param([string]$ConfigPath = (Join-Path $PSScriptRoot 'config.json'), [switch]$Test)

$ErrorActionPreference = 'Stop'
$logPath = Join-Path $PSScriptRoot 'agent.log'
function Write-AgentLog([string]$text) {
    $line = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $text
    if ($Test) { Write-Host $line; return }
    try {
        # Keep the log small: the last 500 lines.
        $old = @(); if (Test-Path $logPath) { $old = @(Get-Content $logPath -Tail 499) }
        Set-Content -Path $logPath -Value ($old + $line) -Encoding utf8
    } catch { }
}

try {
    if (-not (Test-Path $ConfigPath)) { throw "config.json not found beside the script. Copy config.sample.json to config.json and fill it in." }
    $config = Get-Content $ConfigPath -Raw | ConvertFrom-Json
    if (-not $config.ConnectionString) { throw 'config.json: ConnectionString is empty.' }
    if (-not $Test -and (-not $config.Key -or $config.Key.Length -lt 32)) { throw 'config.json: Key must be the same value as ESSL_SYNC_KEY in HR Pulse (32 characters or more).' }

    # secondsAgo is worked out by the database itself (its own clock), so a wrong time zone on this PC cannot move it.
    $query = $config.Query
    if (-not $query) {
        $query = 'SELECT SerialNumber AS serial, DeviceFName AS name, DeviceSName AS shortName, DATEDIFF(SECOND, LastPing, GETDATE()) AS secondsAgo FROM Devices'
    }

    $connection = New-Object System.Data.SqlClient.SqlConnection $config.ConnectionString
    $devices = New-Object System.Collections.ArrayList
    try {
        $connection.Open()
        $command = $connection.CreateCommand()
        $command.CommandText = $query
        $command.CommandTimeout = 20
        $reader = $command.ExecuteReader()
        while ($reader.Read()) {
            $serial = [string]$reader['serial']
            if (-not $serial.Trim()) { continue }
            $ago = $null
            if (-not $reader.IsDBNull($reader.GetOrdinal('secondsAgo'))) { $ago = [long]$reader['secondsAgo'] }
            [void]$devices.Add([ordered]@{
                serial     = $serial.Trim()
                name       = [string]$reader['name']
                shortName  = [string]$reader['shortName']
                secondsAgo = $ago
            })
        }
        $reader.Close()
    } finally { $connection.Close() }

    if ($Test) {
        Write-Host ("{0} devices read from eSSL. Nothing was sent (-Test)." -f $devices.Count)
        $devices | ForEach-Object { '{0,-18} {1,-10} {2,-32} last ping {3} seconds ago' -f $_.serial, $_.shortName, $_.name, $_.secondsAgo } | Write-Host
        exit 0
    }
    if (-not $devices.Count) { throw 'eSSL returned no device. Nothing was sent.' }

    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $body = [Text.Encoding]::UTF8.GetBytes((@{ devices = @($devices) } | ConvertTo-Json -Depth 4 -Compress))
    $answer = Invoke-RestMethod -Uri $config.Url -Method Post -Body $body -ContentType 'application/json; charset=utf-8' -Headers @{ 'X-ESSL-Key' = $config.Key } -TimeoutSec 30
    $extra = @($answer.notInMachineMaster)
    Write-AgentLog ("Sent {0} devices; {1} matched the Machine Master{2}" -f $answer.devices, $answer.matched, $(if ($extra.Count) { '; not in Machine Master: ' + ($extra -join ', ') } else { '' }))
} catch {
    Write-AgentLog ('FAILED: ' + $_.Exception.Message)
    exit 1
}
