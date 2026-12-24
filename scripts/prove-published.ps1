# The published update as installed apps see it: an earlier release asks GitHub itself, with no stand-in.
param([string]$PreviousInstaller, [string]$Version)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-app.ps1"
. "$PSScriptRoot/release-page.ps1"
Install-App (Resolve-Path $PreviousInstaller).Path
Assert-App $OrcaVip
Start-App $OrcaVip -Seconds 20 | Out-Null
Update-OrcaVip $Version
Assert-App $OrcaVip $Version
Write-Host "OK: updated itself from GitHub to $Version"
