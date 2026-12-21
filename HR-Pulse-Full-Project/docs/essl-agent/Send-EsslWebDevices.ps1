# HR Pulse › Biometric Live: reads the device table of the eSSL web dashboard and sends it to HR Pulse.
# For a PC that cannot reach eSSL's database (owner, 21 Dec 2026: "Run from this PC"). The dependable setup is
# Send-EsslDevices.ps1 on the eSSL server PC itself; this one works only while this PC is on, and breaks if eSSL
# changes its page.
#
# It signs in to eSSL as a person does, opens Device Status (Status: All) and reads the table. It changes nothing in eSSL
# and reads no punch.
#
#   Save the eSSL password (typed at a prompt, kept encrypted for this Windows user only):
#       powershell -ExecutionPolicy Bypass -File Send-EsslWebDevices.ps1 -SetPassword
#   Try it, nothing is sent:      powershell -ExecutionPolicy Bypass -File Send-EsslWebDevices.ps1 -Test
#   Send once:                    powershell -ExecutionPolicy Bypass -File Send-EsslWebDevices.ps1
#   Keep sending every minute:    powershell -ExecutionPolicy Bypass -File Send-EsslWebDevices.ps1 -Loop
#   Read a saved page (no eSSL):  powershell -ExecutionPolicy Bypass -File Send-EsslWebDevices.ps1 -Test -TestFile page.html
#
# Settings: web-config.json beside this file (copy web-config.sample.json). See README.md.
param([string]$ConfigPath = (Join-Path $PSScriptRoot 'web-config.json'), [switch]$Test, [switch]$Loop, [switch]$SetPassword, [string]$TestFile = '')

$ErrorActionPreference = 'Stop'
$logPath = Join-Path $PSScriptRoot 'web-agent.log'
$passwordPath = Join-Path $PSScriptRoot 'essl-password.dat'
# eSSL calls a machine online for a few minutes after its ping; HR Pulse for 5 minutes. eSSL's own word decides.
$OnlineAtMost = 120
$OfflineAtLeast = 301

function Write-AgentLog([string]$text) {
    $line = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $text
    if ($Test -or $SetPassword) { Write-Host $line; return }
    try {
        $old = @(); if (Test-Path $logPath) { $old = @(Get-Content $logPath -Tail 499) }
        Set-Content -Path $logPath -Value ($old + $line) -Encoding utf8
    } catch { }
}

if ($SetPassword) {
    $secure = Read-Host 'eSSL password (not shown)' -AsSecureString
    if (-not $secure.Length) { Write-Host 'Nothing typed. Not saved.'; exit 1 }
    Set-Content -Path $passwordPath -Value ($secure | ConvertFrom-SecureString) -Encoding ascii
    Write-Host "Saved, encrypted for the Windows user $env:USERNAME on this PC only."
    exit 0
}

function Get-PlainPassword {
    if (-not (Test-Path $passwordPath)) { throw 'The eSSL password is not saved yet. Run this script once with -SetPassword.' }
    $secure = (Get-Content $passwordPath -Raw).Trim() | ConvertTo-SecureString
    return (New-Object System.Net.NetworkCredential('', $secure)).Password
}

# The sign-in page encrypts the password in the browser with the key it carries (AES, ECB, PKCS7): the same here.
function Protect-ForEssl([string]$plain, [string]$key) {
    $aes = [System.Security.Cryptography.Aes]::Create()
    try {
        $aes.Mode = [System.Security.Cryptography.CipherMode]::ECB
        $aes.Padding = [System.Security.Cryptography.PaddingMode]::PKCS7
        $aes.Key = [Text.Encoding]::UTF8.GetBytes($key)
        $bytes = [Text.Encoding]::UTF8.GetBytes($plain)
        return [Convert]::ToBase64String($aes.CreateEncryptor().TransformFinalBlock($bytes, 0, $bytes.Length))
    } finally { $aes.Dispose() }
}

function Get-InputValue([string]$html, [string]$name) {
    $tag = [regex]::Match($html, '<input[^>]*name="' + [regex]::Escape($name) + '"[^>]*>', 'IgnoreCase').Value
    if (-not $tag) { return $null }
    return [System.Net.WebUtility]::HtmlDecode([regex]::Match($tag, 'value="([^"]*)"', 'IgnoreCase').Groups[1].Value)
}

function Get-CellText([string]$cell) {
    return ([System.Net.WebUtility]::HtmlDecode(($cell -replace '<[^>]+>', ' ')) -replace '\s+', ' ').Trim()
}

# The device table of WorkerPage.aspx: one line a machine. $serverNow is the eSSL server's own clock time.
function Read-Devices([string]$html, [datetime]$serverNow) {
    $devices = New-Object System.Collections.ArrayList
    foreach ($row in [regex]::Matches($html, '<tr[^>]*class="?ob_gRA?"?[^>]*>(.*?)</tr>', 'IgnoreCase,Singleline')) {
        $cells = @([regex]::Matches($row.Groups[1].Value, '<td[^>]*>(.*?)</td>', 'IgnoreCase,Singleline') | ForEach-Object { $_.Groups[1].Value })
        if ($cells.Count -lt 10) { continue }
        $serial = Get-CellText $cells[3]
        if ($serial -notmatch '^[A-Za-z0-9_.-]{1,40}$') { continue }
        $status = (Get-CellText $cells[9]).ToLower()
        $ago = $null
        $stamp = [regex]::Match($cells[8], '(\d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2})').Groups[1].Value
        if ($stamp) {
            $ping = [datetime]::ParseExact($stamp, 'dd-MM-yyyy HH:mm:ss', [Globalization.CultureInfo]::InvariantCulture)
            $ago = [long][Math]::Max(0, ($serverNow - $ping).TotalSeconds)
            if ($status -eq 'online') { $ago = [Math]::Min($ago, $OnlineAtMost) }
            elseif ($status -eq 'offline') { $ago = [Math]::Max($ago, $OfflineAtLeast) }
        }
        [void]$devices.Add([ordered]@{ serial = $serial; name = (Get-CellText $cells[2]); shortName = (Get-CellText $cells[1]); secondsAgo = $ago; status = $status })
    }
    return , $devices
}

function Show-Devices($devices) {
    $on = @($devices | Where-Object { $_.status -eq 'online' }).Count
    Write-Host ("{0} devices read: {1} online, {2} offline. Nothing was sent (-Test)." -f $devices.Count, $on, ($devices.Count - $on))
    $devices | ForEach-Object { '{0,-16} {1,-9} {2,-34} {3,-8} last ping {4} s ago' -f $_.serial, $_.shortName, $_.name, $_.status, $_.secondsAgo } | Write-Host
}

if ($TestFile) {
    $html = Get-Content $TestFile -Raw -Encoding UTF8
    # A saved page has no clock of its own: the latest ping on it stands for "now".
    $latest = [regex]::Matches($html, '\d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2}') | ForEach-Object { [datetime]::ParseExact($_.Value, 'dd-MM-yyyy HH:mm:ss', [Globalization.CultureInfo]::InvariantCulture) } | Sort-Object | Select-Object -Last 1
    Show-Devices (Read-Devices $html $latest)
    exit 0
}

if (-not (Test-Path $ConfigPath)) { Write-AgentLog 'FAILED: web-config.json not found beside the script. Copy web-config.sample.json to web-config.json and fill it in.'; exit 1 }
$config = Get-Content $ConfigPath -Raw | ConvertFrom-Json
$base = ([string]$config.EsslUrl).TrimEnd('/') + '/'
$offset = 330; if ($null -ne $config.EsslUtcOffsetMinutes) { $offset = [int]$config.EsslUtcOffsetMinutes }
$script:cookies = @{}
$script:signedIn = $false

# One request to eSSL. Windows PowerShell's own cookie box does not keep eSSL's session cookie, so the cookies and
# the redirects are followed here by hand. Returns the page and the server's Date.
function Invoke-Essl([string]$url, $form = $null) {
    for ($hop = 0; $hop -lt 6; $hop++) {
        $request = [System.Net.HttpWebRequest]::Create($url)
        $request.AllowAutoRedirect = $false
        $request.Timeout = 30000
        # eSSL signs a caller out at once unless it looks like an ordinary browser (found 21 Dec 2026).
        $request.UserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
        $request.Accept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        $request.Headers['Accept-Language'] = 'en-US,en;q=0.9'
        $request.Referer = $base + 'Main.aspx'
        if ($script:cookies.Count) { $request.Headers['Cookie'] = (($script:cookies.GetEnumerator() | ForEach-Object { '{0}={1}' -f $_.Key, $_.Value }) -join '; ') }
        if ($form) {
            $request.Method = 'POST'
            $request.ContentType = 'application/x-www-form-urlencoded'
            $data = [Text.Encoding]::UTF8.GetBytes((($form.GetEnumerator() | ForEach-Object { [uri]::EscapeDataString([string]$_.Key) + '=' + [uri]::EscapeDataString([string]$_.Value) }) -join '&'))
            $request.ContentLength = $data.Length
            $stream = $request.GetRequestStream(); $stream.Write($data, 0, $data.Length); $stream.Close()
        }
        $response = $request.GetResponse()
        try {
            foreach ($piece in @($response.Headers.GetValues('Set-Cookie'))) {
                $found = [regex]::Match([string]$piece, '^\s*([^=;,\s]+)=([^;]*)')
                if (-not $found.Success) { continue }
                if ($found.Groups[2].Value) { $script:cookies[$found.Groups[1].Value] = $found.Groups[2].Value } else { $script:cookies.Remove($found.Groups[1].Value) }
            }
            $reader = New-Object System.IO.StreamReader($response.GetResponseStream(), [Text.Encoding]::UTF8)
            $content = $reader.ReadToEnd(); $reader.Close()
            $status = [int]$response.StatusCode; $date = $response.Headers['Date']; $next = $response.Headers['Location']
        } finally { $response.Close() }
        if ($status -ge 300 -and $status -lt 400 -and $next) { $url = (New-Object System.Uri((New-Object System.Uri($url)), $next)).AbsoluteUri; $form = $null; continue }
        return @{ Content = $content; Date = $date; Url = $url }
    }
    throw 'eSSL kept redirecting.'
}

function Connect-Essl {
    $script:cookies = @{}
    $page = Invoke-Essl ($base + 'Default.aspx')
    $key = Get-InputValue $page.Content 'StaffloginDialog$txtKey'
    if (-not $key) { throw 'The eSSL sign-in page has changed: its key box was not found.' }
    $form = @{
        '__VIEWSTATE'                    = (Get-InputValue $page.Content '__VIEWSTATE')
        '__VIEWSTATEGENERATOR'           = (Get-InputValue $page.Content '__VIEWSTATEGENERATOR')
        'StaffloginDialog$txt_LoginName' = [string]$config.EsslUser
        'StaffloginDialog$Txt_Password'  = (Protect-ForEssl (Get-PlainPassword) $key)
        'StaffloginDialog$txtKey'        = $key
        'StaffloginDialog$Btn_Ok'        = 'Login'
    }
    $validation = Get-InputValue $page.Content '__EVENTVALIDATION'
    if ($null -ne $validation) { $form['__EVENTVALIDATION'] = $validation }
    [void](Invoke-Essl ($base + 'Default.aspx') $form)
    $script:signedIn = $true
}

function Get-DevicePage {
    return Invoke-Essl ($base + 'WorkerPage.aspx?Location=All&Status=All&Interval=30')
}

function Send-Once {
    if (-not $script:signedIn) { Connect-Essl }
    $page = Get-DevicePage
    if ($page.Content -notmatch 'grid_Devices') {
        # Signed out (the session ended): sign in once more.
        Connect-Essl
        $page = Get-DevicePage
        if ($page.Content -notmatch 'grid_Devices') { $script:signedIn = $false; throw 'eSSL did not show the device page after signing in: check the eSSL user name in web-config.json and the saved password (-SetPassword).' }
    }
    $serverNow = [datetime]::UtcNow
    if ($page.Date) { $serverNow = ([datetimeoffset]::Parse([string]$page.Date, [Globalization.CultureInfo]::InvariantCulture)).UtcDateTime }
    $devices = Read-Devices $page.Content $serverNow.AddMinutes($offset)
    if ($Test) {
        if (-not $devices.Count) { Set-Content -Path (Join-Path $PSScriptRoot 'last-page.html') -Value $page.Content -Encoding utf8; Write-Host 'No device was read from the page. It was saved as last-page.html beside the script.' }
        else { Show-Devices $devices }
        return
    }
    if (-not $devices.Count) { throw 'The eSSL device page was read but no device was found on it. Nothing was sent.' }
    $total = [regex]::Match($page.Content, 'ob_grid_DevicesTotalRecords"[^>]*value="(\d+)"').Groups[1].Value
    $short = ''; if ($total -and [int]$total -gt $devices.Count) { $short = " (eSSL has $total devices: only the first page was read)" }
    if (-not $config.Key -or ([string]$config.Key).Length -lt 32) { throw 'web-config.json: Key must be the same value as ESSL_SYNC_KEY in HR Pulse.' }
    $list = @($devices | ForEach-Object { [ordered]@{ serial = $_.serial; name = $_.name; shortName = $_.shortName; secondsAgo = $_.secondsAgo } })
    $body = [Text.Encoding]::UTF8.GetBytes((@{ devices = $list } | ConvertTo-Json -Depth 4 -Compress))
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $answer = Invoke-RestMethod -Uri $config.Url -Method Post -Body $body -ContentType 'application/json; charset=utf-8' -Headers @{ 'X-ESSL-Key' = [string]$config.Key } -TimeoutSec 30
    $on = @($devices | Where-Object { $_.status -eq 'online' }).Count
    Write-AgentLog ("Sent {0} devices ({1} online, {2} offline); {3} matched the Machine Master{4}" -f $answer.devices, $on, ($devices.Count - $on), $answer.matched, $short)
}

if (-not $Loop) {
    try { Send-Once } catch { Write-AgentLog ('FAILED: ' + $_.Exception.Message); exit 1 }
    exit 0
}

# Every minute, for ever. Only one such loop on this PC.
$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'Global\HRPulseEsslWebDevices', [ref]$created)
if (-not $created) { exit 0 }
Write-AgentLog 'Started: every minute.'
while ($true) {
    $began = Get-Date
    try { Send-Once } catch { Write-AgentLog ('FAILED: ' + $_.Exception.Message) }
    $wait = 60 - ((Get-Date) - $began).TotalSeconds
    if ($wait -gt 1) { Start-Sleep -Seconds ([int]$wait) }
}
