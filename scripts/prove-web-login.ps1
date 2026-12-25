# The web sign-in of the installed app: off at first, then turned on with throwaway details, on this PC only.
param([string]$OfficialInstaller, [string]$VipInstaller)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-app.ps1"
. "$PSScriptRoot/belongings.ps1"
$shots = (New-Item -ItemType Directory -Force "$env:RUNNER_TEMP\shots").FullName
function Get-Listeners { @(Get-NetTCPConnection -State Listen -LocalPort 6880 -ErrorAction SilentlyContinue) }
function Test-Connect([string]$Address, [int]$Port) {
  $client = [System.Net.Sockets.TcpClient]::new()
  try { $client.ConnectAsync($Address, $Port).Wait(3000) -and $client.Connected } catch { $false } finally { $client.Dispose() }
}
function Test-OnlyHere([string]$When) {
  $listeners = Get-Listeners
  Check (($listeners.LocalAddress | Sort-Object -Unique) -join ',' -eq '127.0.0.1') "$When, 6880 listens on 127.0.0.1 only ($($listeners.LocalAddress -join ', '))"
  Check ((Get-Process -Id $listeners[0].OwningProcess).Name -eq 'OrcaVIP') "$When, it is OrcaVIP that listens there"
  Check (Test-Connect '127.0.0.1' 6880) "$When, 127.0.0.1:6880 answers"
  $own = @(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.AddressState -eq 'Preferred' }).IPAddress
  Check ($own.Count -gt 0 -and -not ($own | Where-Object { Test-Connect $_ 6880 })) "$When, this PC's $($own.Count) other addresses do not answer on 6880"
}
function Invoke-Proof([string]$Part) {
  node "$PSScriptRoot/web-login-proof.mjs" $Part $pfx $shots
  $passed = $LASTEXITCODE -eq 0
  if (-not $passed) {
    # Tells an app that stopped from one whose debugging port never opened.
    Get-AppProcesses $OrcaVip | ForEach-Object { Write-Host "     running: $($_.Id) since $($_.StartTime.ToString('HH:mm:ss'))" }
    Get-NetTCPConnection -LocalPort $OrcaVip.Debug, 6880 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "     port $($_.LocalPort): $($_.State), process $($_.OwningProcess)" }
  }
  Check $passed "Sign-in proof: $Part"
}

$certificate = New-SelfSignedCertificate -DnsName orca.example -CertStoreLocation Cert:\LocalMachine\My
$pfx = "$env:RUNNER_TEMP\front.pfx"
Export-PfxCertificate -Cert $certificate -FilePath $pfx -Password (ConvertTo-SecureString 'proof' -AsPlainText -Force) | Out-Null

Step 'Installed and started'
$VipInstaller = (Resolve-Path $VipInstaller).Path
Install-App $VipInstaller
Assert-App $OrcaVip (Get-InstallerVersion $VipInstaller)
Start-App $OrcaVip -Seconds 20 | Out-Null
Check (-not (Get-Listeners)) 'Port 6880 is closed by default'
Step 'Turned on'
Invoke-Proof 'on'
Test-OnlyHere 'Turned on'
Invoke-Proof 'use'
Invoke-Proof 'http'
Invoke-Proof 'vietnamese'
Step 'After a restart'
Stop-App $OrcaVip
Check (-not (Get-Listeners)) 'Port 6880 closes with the app'
Start-App $OrcaVip -Seconds 20 | Out-Null
Test-OnlyHere 'After a restart'
Step 'Turned off'
Invoke-Proof 'off'
Check (-not (Get-Listeners)) 'Port 6880 is closed again'
Complete-Proof
