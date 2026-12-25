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
# This runner elevates administrators silently, so the first step up asks nothing.
$start = "Start-Process '$pwsh' -Verb RunAs -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','$elevated'"
Set-Content "$env:RUNNER_TEMP\normal.ps1" $start
Set-Content "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\StartUp\proof.cmd" "@if /i `"%USERNAME%`"==`"$name`" start `"`" /min `"$pwsh`" -NoProfile -ExecutionPolicy Bypass -File `"$env:RUNNER_TEMP\normal.ps1`"" -Encoding ascii
# A session of its own, as if the person had signed in: only there do the desktop and the account belong together.
$ts = 'HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server'
Set-ItemProperty $ts fDenyTSConnections 0 -Type DWord
Set-ItemProperty "$ts\WinStations\RDP-Tcp" UserAuthentication 0 -Type DWord
Start-Service TermService
New-Item 'HKCU:\Software\Microsoft\Terminal Server Client' -Force | New-ItemProperty -Name AuthenticationLevelOverride -Value 0 -PropertyType DWord | Out-Null
cmdkey /generic:TERMSRV/127.0.0.2 /user:"$env:COMPUTERNAME\$name" /pass:$password | Out-Null
Start-Process mstsc.exe -ArgumentList '/v:127.0.0.2', '/w:1280', '/h:900'
for ($i = 0; $i -lt 30 -and -not (Get-Process explorer -IncludeUserName | Where-Object UserName -like "*\$name"); $i++) { Start-Sleep -Seconds 3 }
quser 2>&1 | Out-Host
$shown = 0
$deadline = (Get-Date).AddMinutes([double]($env:PROOF_MINUTES ?? 40))
do {
  Start-Sleep -Seconds 2
  $lines = @(Get-Content $Log -ErrorAction SilentlyContinue)
  $lines | Select-Object -Skip $shown | Out-Host
  $shown = $lines.Count
} until ((Test-Path "$Log.exit") -or (Get-Date) -gt $deadline)
Get-Content $Log -ErrorAction SilentlyContinue | Select-Object -Skip $shown | Out-Host
exit $(if (Test-Path "$Log.exit") { [int](Get-Content "$Log.exit") } else { 1 })
