# Builds public/downloads/Caliber-HR-Scanner.exe with the C# compiler of Windows, and notes what it was built from.
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot; $out = Join-Path $here '..\..\public\downloads'; $exe = Join-Path $out 'Caliber-HR-Scanner.exe'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
New-Item -ItemType Directory -Force $out | Out-Null
& $csc /nologo /target:winexe /platform:anycpu /optimize+ /warnaserror+ /nowarn:649 /codepage:65001 "/out:$exe" `
  "/resource:$here\scanner.html,scanner.html" "/resource:$here\scanner.js,scanner.js" `
  /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll /r:Microsoft.CSharp.dll "$here\CaliberHrScanner.cs"
if ($LASTEXITCODE) { throw 'The program was not built.' }
# Line endings differ between computers, so the sources are compared without carriage returns.
$sha = [Security.Cryptography.SHA256]::Create()
function Get-Sum([byte[]]$bytes) { ([BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '').ToLower() }
$text = ('CaliberHrScanner.cs', 'scanner.html', 'scanner.js' | ForEach-Object { [IO.File]::ReadAllText((Join-Path $here $_)) -replace "`r", '' }) -join ''
$version = [Diagnostics.FileVersionInfo]::GetVersionInfo($exe).FileVersion -replace '\.0$', ''
$json = '{"version":"' + $version + '","source":"' + (Get-Sum ([Text.Encoding]::UTF8.GetBytes($text))) + '","exe":"' + (Get-Sum ([IO.File]::ReadAllBytes($exe))) + '"}'
[IO.File]::WriteAllText((Join-Path $here 'build.json'), $json + "`n")
$json
