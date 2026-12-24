# The owner's own case: a new build of the same version installed by hand over OrcaVIP, then the old one put back.
param([string]$OfficialInstaller, [string]$VipInstaller, [string]$PreviousInstaller)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-app.ps1"
. "$PSScriptRoot/belongings.ps1"
$VipInstaller = (Resolve-Path $VipInstaller).Path
$PreviousInstaller = (Resolve-Path $PreviousInstaller).Path
$browser = "$env:RUNNER_TEMP\kept-browser"
$project = "$env:RUNNER_TEMP\proof-project"
function Invoke-App([string]$Expression) { node "$PSScriptRoot/devtools.mjs" $OrcaVip.Debug $Expression }
function Get-Asar { (Get-FileHash (Join-Path (Get-AppExe $OrcaVip).DirectoryName 'resources\app.asar')).Hash }
# As when a person quits it: the background service with the terminals stays.
function Close-Window { Get-Process OrcaVIP -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep -Seconds 2 }
function Get-Sample {
  [ordered]@{
    'bots' = Invoke-App "(await window.api.runtime.call({ method: 'bots.list', params: {} })).result"
    'projects' = (Invoke-Cli $OrcaVip 'repo', 'list').result | ConvertTo-Json -Depth 12 -Compress
    'paired computers' = (Invoke-Cli $OrcaVip 'environment', 'list').result | ConvertTo-Json -Depth 12 -Compress
    'paired phones' = Invoke-App '(await window.api.mobile.listDevices()).devices.map(({ deviceId, name }) => ({ deviceId, name }))'
    'settings' = Invoke-App '(({ theme, terminalFontSize }) => ({ theme, terminalFontSize }))(await window.api.settings.get())'
  }
}
function Test-Sample([string]$When) {
  $now = Get-Sample
  foreach ($kind in $sample.Keys) {
    Set-Content "$env:RUNNER_TEMP\before.json" $sample[$kind]
    Set-Content "$env:RUNNER_TEMP\after.json" $now[$kind]
    $changed = @(node "$PSScriptRoot/changed-fields.mjs" "$env:RUNNER_TEMP\before.json" "$env:RUNNER_TEMP\after.json")
    Check ($LASTEXITCODE -eq 0 -and -not $changed) "$When, the $kind are as before"
    $changed | Select-Object -First 12 | ForEach-Object { Write-Host "     $_" }
  }
  Check ((Get-Content "$env:APPDATA\orcavip\kept.txt") -eq 'kept') "$When, a file in the data folder is still there"
  node "$PSScriptRoot/kept-pairing.mjs" check $browser
  Check ($LASTEXITCODE -eq 0) "$When, the browser paired before signs in with the same key"
}

Step 'Official Orca and the OrcaVIP that is installed today'
Install-App (Resolve-Path $OfficialInstaller).Path
Install-App $PreviousInstaller
Start-App $OfficialOrca -Seconds 15 | Out-Null
Start-App $OrcaVip -Seconds 20 | Out-Null
$previous = Get-Asar

Step 'Sample data'
New-Item -ItemType Directory -Force $project | Out-Null
git -C $project init -q; git -C $project -c user.name=ci -c user.email=ci@localhost commit -q --allow-empty -m start
$made = Invoke-App "await window.api.runtime.call({ method: 'bots.create', params: { name: 'Proof bot', agent: 'claude' } }).then(({ ok, error }) => ({ ok, error }))"
Check ($made -match '"ok":true') "Made a bot $(if ($made -notmatch '"ok":true') { $made })"
Check ((Invoke-Cli $OrcaVip 'repo', 'add', '--path', $project).ok) 'Added a project'
Invoke-App "(await window.api.settings.set({ theme: 'light', terminalFontSize: 17 }), true)" | Out-Null
# The code is a key; never print it, this log is public.
$offer = Invoke-Cli $OfficialOrca 'pair', '--address', '127.0.0.1' | ConvertTo-Json -Depth 8
$code = if ($offer -match 'orca://pair[^"\\\s]+') { $Matches[0] }
Check ([bool]($code -and (Invoke-Cli $OrcaVip 'environment', 'add', '--name', 'official', '--pairing-code', $code).ok)) 'Paired another computer'
node "$PSScriptRoot/kept-pairing.mjs" pair $browser
Check ($LASTEXITCODE -eq 0) 'Paired a browser'
Set-Content "$env:APPDATA\orcavip\kept.txt" 'kept'
$sample = Get-Sample
Check ($sample['bots'] -match 'Proof bot' -and $sample['projects'] -match 'proof-project' -and $sample['paired computers'] -match 'official' -and $sample['settings'] -match '"light".*17') 'The sample data can be read back'
Close-Window
Stop-App $OfficialOrca
$official = Get-Belongings $OfficialOrca

Step 'The new build over it'
Install-App $VipInstaller
Assert-App $OrcaVip '1.4.321'
Check ((Get-Asar) -ne $previous) 'The program was replaced'
Start-App $OrcaVip -Seconds 20 | Out-Null
Check (-not (Get-NetTCPConnection -State Listen -LocalPort 6880 -ErrorAction SilentlyContinue)) 'Port 6880 is closed'
Check ((Invoke-App '(({ enabled, running }) => ({ enabled, running }))(await window.api.webLogin.get())') -eq '{"enabled":false,"running":false}') 'The web sign-in is there and off'
Test-Sample 'After installing over it'
node "$PSScriptRoot/smoke-phone-page.mjs"
Check ($LASTEXITCODE -eq 0) '/mobile-web on 6868 works and pairs as before'
Close-Window
Compare-Belongings $OfficialOrca $official (Get-Belongings $OfficialOrca) -When 'After installing and using the new build'

Step 'Back to the previous build'
# The smoke test above paired one more browser.
Install-App $PreviousInstaller
Assert-App $OrcaVip '1.4.321'
Check ((Get-Asar) -eq $previous) 'The previous program is back'
Start-App $OfficialOrca -Seconds 1 | Out-Null
Start-App $OrcaVip -Seconds 20 | Out-Null
$phones = Invoke-App '(await window.api.mobile.listDevices()).devices.map(({ deviceId, name }) => ({ deviceId, name }))'
$known = ($sample['paired phones'] | ConvertFrom-Json).deviceId
Check (-not ($known | Where-Object { $phones -notmatch $_ })) 'After going back, the phones paired at the start are still listed'
$sample['paired phones'] = $phones
Test-Sample 'After going back'
Check ((Get-AppProcesses $OfficialOrca).Count -gt 0) 'Official Orca runs beside it'
Complete-Proof
