# Runs a script as a person's own administrator account: Windows gives such an account a normal and an elevated
# identity, while the runner's built-in one has only the elevated. Its desktop runs with the normal one, as on a PC.
# Only for throwaway runners.
param([string]$Script, [string]$Log)
$ErrorActionPreference = 'Stop'
$name = 'proof'
$password = "Pr0of-$([guid]::NewGuid())"
net user $name $password /add /y | Out-Null
net localgroup Administrators $name /add | Out-Null
$who = [pscredential]::new("$env:COMPUTERNAME\$name", (ConvertTo-SecureString $password -AsPlainText -Force))
foreach ($folder in (Split-Path $PSScriptRoot), $env:RUNNER_TEMP) { icacls $folder /grant "${name}:(OI)(CI)F" /T /C /Q | Out-Null }
$keep = 'RUNNER_TEMP', 'GITHUB_REPOSITORY', 'GITHUB_REPOSITORY_OWNER', 'GITHUB_ACTIONS', 'ProgramFiles', 'PROOF_*'
$given = @(Get-Item ($keep | ForEach-Object { "Env:$_" }) -ErrorAction SilentlyContinue | ForEach-Object { "`$env:$($_.Name) = '$($_.Value)'" })
$pwsh = (Get-Process -Id $PID).Path
$elevated = "$env:RUNNER_TEMP\elevated.ps1"
Set-Content $elevated @"
$($given -join "`n")
`$env:Path = '$($env:Path -replace "'", "''")'
Set-Location '$(Split-Path $PSScriptRoot)'
`$code = 1
try { & { $Script; if (`$LASTEXITCODE) { throw "exit `$LASTEXITCODE" } } *>&1 | Out-File '$Log' -Encoding utf8; `$code = 0 } catch { `$_ | Out-String | Add-Content '$Log' }
Set-Content '$Log.exit' `$code
"@
# Windows' own shell would start again as the runner's account.
Set-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon' AutoRestartShell 0 -Type DWord
Get-Process explorer -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Process "$env:windir\explorer.exe" -Credential $who -LoadUserProfile -WorkingDirectory $env:windir
Start-Sleep -Seconds 12
# Without a question here: this runner is set to elevate administrators silently.
$start = "Start-Process '$pwsh' -Verb RunAs -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','$elevated'"
Start-Process $pwsh -Credential $who -LoadUserProfile -WorkingDirectory $env:windir -WindowStyle Hidden -ArgumentList '-NoProfile', '-Command', "`"$start`""
$shown = 0
$deadline = (Get-Date).AddMinutes(40)
do {
  Start-Sleep -Seconds 2
  $lines = @(Get-Content $Log -ErrorAction SilentlyContinue)
  $lines | Select-Object -Skip $shown | Out-Host
  $shown = $lines.Count
} until ((Test-Path "$Log.exit") -or (Get-Date) -gt $deadline)
Get-Content $Log -ErrorAction SilentlyContinue | Select-Object -Skip $shown | Out-Host
exit $(if (Test-Path "$Log.exit") { [int](Get-Content "$Log.exit") } else { 1 })
