# HR Pulse › attendance punches fetched from eSSL by themselves: sends eSSL's new punches to HR Pulse.
# Runs on the eSSL (eTimeTrackLite) server PC, every 5 minutes, from the Windows Task Scheduler.
# It only READS eSSL's punch tables. It changes nothing in eSSL and nothing on a machine.
#
#   Try it first, nothing is sent:   powershell -ExecutionPolicy Bypass -File Send-EsslPunches.ps1 -Test
#   Send:                            powershell -ExecutionPolicy Bypass -File Send-EsslPunches.ps1
#
# Settings are in config.json beside this file (the same file Send-EsslDevices.ps1 uses). See README.md.
# What was sent is remembered in punches-state.json beside this file: the last punch row of each monthly table. A punch
# is sent again only if HR Pulse did not answer; HR Pulse keeps a punch once however often it is sent.
param([string]$ConfigPath = (Join-Path $PSScriptRoot 'config.json'), [switch]$Test)

$ErrorActionPreference = 'Stop'
$logPath = Join-Path $PSScriptRoot 'punches.log'
$statePath = Join-Path $PSScriptRoot 'punches-state.json'
$BatchSize = 2000      # HR Pulse takes up to 2000 punches a post
$MaxBatches = 40       # at most 80,000 punches a run; the rest goes with the next run

function Write-AgentLog([string]$text) {
    $line = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $text
    if ($Test) { Write-Host $line; return }
    try {
        $old = @(); if (Test-Path $logPath) { $old = @(Get-Content $logPath -Tail 499) }
        Set-Content -Path $logPath -Value ($old + $line) -Encoding utf8
    } catch { }
}

# Only one run at a time: a long first run must not be overtaken by the next one.
$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'Global\HRPulseEsslPunches', [ref]$created)
if (-not $created) { exit 0 }

try {
    if (-not (Test-Path $ConfigPath)) { throw 'config.json not found beside the script. Copy config.sample.json to config.json and fill it in.' }
    $config = Get-Content $ConfigPath -Raw | ConvertFrom-Json
    if (-not $config.ConnectionString) { throw 'config.json: ConnectionString is empty.' }
    if (-not $Test -and (-not $config.Key -or $config.Key.Length -lt 32)) { throw 'config.json: Key must be the same value as ESSL_SYNC_KEY in HR Pulse (32 characters or more).' }
    $url = [string]$config.PunchUrl
    if (-not $url) { $url = ([string]$config.Url) -replace '/devices$', '/punches' }
    $from = [string]$config.PunchesFrom; if (-not $from) { $from = '2026-12-01' }
    $fromDate = [datetime]::ParseExact($from, 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)

    # eTimeTrackLite keeps the punches of a month in their own table, usually DeviceLogs_<month>_<year> (DeviceLogs_12_2026).
    # {M} month without a leading zero, {MM} with, {yyyy} the year. Put another pattern in config.json › PunchTable if -Test
    # says the table is not found.
    $pattern = [string]$config.PunchTable; if (-not $pattern) { $pattern = 'DeviceLogs_{M}_{yyyy}' }
    # The query must return: id (a number that only grows in that table), serial, userId, at (date and time), direction.
    # {table} {top} {last} and {from} are filled in here.
    $queryText = [string]$config.PunchQuery
    if (-not $queryText) {
        # Found on the real eSSL database (22 Dec 2026): the In / Out key of a punch is in C1 ("in" / "out"); Direction is
        # blank on most punches. NOLOCK: the read does not wait behind eSSL's own writing.
        $queryText = 'SELECT TOP {top} l.DeviceLogId AS id, d.SerialNumber AS serial, l.UserId AS userId, l.LogDate AS at, ' +
            'COALESCE(NULLIF(LTRIM(RTRIM(l.C1)), ''''), l.Direction) AS direction ' +
            'FROM {table} l WITH (NOLOCK) JOIN Devices d WITH (NOLOCK) ON d.DeviceId = l.DeviceId WHERE l.DeviceLogId > {last} AND l.LogDate >= ''{from}'' ORDER BY l.DeviceLogId'
    }
    # How long one read of eSSL may take (seconds), and how often it is tried again when eSSL does not answer in time.
    $queryTimeout = 300; if ($config.QueryTimeout) { $queryTimeout = [int]$config.QueryTimeout }
    $Tries = 3
    $connectionText = [string]$config.ConnectionString
    if ($connectionText -notmatch '(?i)connect(ion)? timeout') { $connectionText = $connectionText.TrimEnd(';') + ';Connect Timeout=60' }

    # The months to read: from the month of PunchesFrom, at most the last three, up to this month.
    $months = New-Object System.Collections.ArrayList
    $month = Get-Date -Day 1 -Hour 0 -Minute 0 -Second 0
    for ($back = 0; $back -lt 3; $back++) {
        $one = $month.AddMonths(-$back)
        if ($one -lt (Get-Date $fromDate -Day 1)) { break }
        [void]$months.Insert(0, $one)
    }

    $state = @{}
    if (Test-Path $statePath) { (Get-Content $statePath -Raw | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $state[$_.Name] = [long]$_.Value } }

    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $connection = New-Object System.Data.SqlClient.SqlConnection $connectionText
    $sent = 0; $added = 0; $batches = 0; $answer = $null; $skipped = @{}
    try {
        $connection.Open()
        foreach ($one in $months) {
            $table = $pattern.Replace('{MM}', $one.ToString('MM')).Replace('{M}', [string]$one.Month).Replace('{yyyy}', $one.ToString('yyyy'))
            if ($table -notmatch '^[A-Za-z0-9_\.\[\]]+$') { throw "config.json: PunchTable gives a table name that is not allowed: $table" }
            $exists = $connection.CreateCommand()
            $exists.CommandText = "SELECT CASE WHEN OBJECT_ID(@name) IS NULL THEN 0 ELSE 1 END"
            [void]$exists.Parameters.AddWithValue('@name', $table)
            if (-not [int]$exists.ExecuteScalar()) { if ($Test) { Write-Host "Table $table is not in the eSSL database (no punch of that month yet, or another table name: see PunchTable in README.md)." }; continue }
            $last = [long]0; if ($state.ContainsKey($table)) { $last = $state[$table] }
            while ($batches -lt $MaxBatches) {
                $reader = $null
                for ($try = 1; -not $reader; $try++) {
                    try {
                        if ($connection.State -ne 'Open') { $connection.Close(); $connection.Open() }
                        $command = $connection.CreateCommand()
                        $command.CommandText = $queryText.Replace('{table}', $table).Replace('{top}', [string]$BatchSize).Replace('{last}', [string]$last).Replace('{from}', $from)
                        $command.CommandTimeout = $queryTimeout
                        $reader = $command.ExecuteReader()
                    } catch {
                        if ($try -ge $Tries) { throw }
                        if ($Test) { Write-Host "eSSL did not answer (try $try of $Tries): $($_.Exception.Message)" }
                        Start-Sleep -Seconds 20
                    }
                }
                $punches = New-Object System.Collections.ArrayList
                $highest = $last
                while ($reader.Read()) {
                    $highest = [long]$reader['id']
                    $direction = ''; if (-not $reader.IsDBNull($reader.GetOrdinal('direction'))) { $direction = ([string]$reader['direction']).Trim() }
                    [void]$punches.Add([ordered]@{
                        serial    = ([string]$reader['serial']).Trim()
                        userId    = ([string]$reader['userId']).Trim()
                        at        = ([datetime]$reader['at']).ToString('yyyy-MM-dd HH:mm:ss')
                        direction = $direction
                    })
                }
                $reader.Close()
                if (-not $punches.Count) { break }
                if ($Test) {
                    Write-Host ("{0}: {1} punches after row {2}. Nothing was sent (-Test). The first 15:" -f $table, $punches.Count, $last)
                    $punches | Select-Object -First 15 | ForEach-Object { '{0,-18} user {1,-10} {2}  key "{3}"' -f $_.serial, $_.userId, $_.at, $_.direction } | Write-Host
                    Write-Host 'Keys in these punches (HR Pulse takes in, out, 0, 1, 4 and 5; any other is left out):'
                    $punches | Group-Object { $_.direction } | ForEach-Object { '   "{0}": {1}' -f $_.Name, $_.Count } | Write-Host
                    break
                }
                $body = [Text.Encoding]::UTF8.GetBytes((@{ punches = @($punches) } | ConvertTo-Json -Depth 4 -Compress))
                $answer = Invoke-RestMethod -Uri $url -Method Post -Body $body -ContentType 'application/json; charset=utf-8' -Headers @{ 'X-ESSL-Key' = [string]$config.Key } -TimeoutSec 60
                # Only after HR Pulse answered: these punches are not sent again.
                $last = $highest; $state[$table] = $last
                Set-Content -Path $statePath -Value ($state | ConvertTo-Json -Compress) -Encoding utf8
                $sent += $punches.Count; $added += [long]$answer.added; $batches++
                if ($answer.skipped) { $answer.skipped.PSObject.Properties | ForEach-Object { $skipped[$_.Name] = [long]$skipped[$_.Name] + [long]$_.Value } }
                if ($punches.Count -lt $BatchSize) { break }
            }
        }
    } finally { $connection.Close() }

    if ($Test) { exit 0 }
    if (-not $sent) { Write-AgentLog 'No new punch in eSSL.' }
    else {
        $left = ''; if ($skipped.Count) { $left = '; left out: ' + (($skipped.GetEnumerator() | ForEach-Object { '{0} ({1})' -f $_.Value, $_.Key }) -join ', ') }
        $wait = ''; if ($answer.waiting.machine -or $answer.waiting.locked) { $wait = '; waiting in HR Pulse: {0} for a machine not in Machine Master, {1} for locked days' -f $answer.waiting.machine, $answer.waiting.locked }
        Write-AgentLog ("Sent {0} punches; {1} new in HR Pulse{2}{3}" -f $sent, $added, $left, $wait)
    }
} catch {
    Write-AgentLog ('FAILED: ' + $_.Exception.Message)
    exit 1
} finally { try { $mutex.ReleaseMutex() } catch { } }
