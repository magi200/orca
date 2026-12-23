# Installs the real installer on a throwaway runner and checks that the app starts and stays up.
param([string]$Installer, [string]$Version, [string]$Owner)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-app.ps1"
Write-Host "Installer signature: $((Get-AuthenticodeSignature $Installer).Status)"
Install-Orca $Installer
Assert-Orca $Version $Owner
Start-Orca
Get-ChildItem "$env:APPDATA\orca" | Select-Object Name, Length | Format-Table | Out-String | Write-Host
Stop-Orca
