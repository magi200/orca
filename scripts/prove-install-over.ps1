# The owner's own case: OrcaVIP in use, then a newer build. A higher version arrives through the app's own updater;
# the same version is installed by hand and put back afterwards. With -Published, GitHub itself offers those
# versions, one after the other.
param([string]$OfficialInstaller, [string]$VipInstaller, [string[]]$Published, [string]$PreviousInstaller, [string]$NextInstaller, [ValidateSet('off', 'on')][string]$SignIn = 'off')
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-app.ps1"
. "$PSScriptRoot/belongings.ps1"
. "$PSScriptRoot/release-page.ps1"
if (-not $Published) { $VipInstaller = (Resolve-Path $VipInstaller).Path }
$PreviousInstaller = (Resolve-Path $PreviousInstaller).Path
$version = if ($Published) { $Published[-1] } else { Get-InstallerVersion $VipInstaller }
$previousVersion = Get-InstallerVersion $PreviousInstaller
$updates = $version -ne $previousVersion
$shots = (New-Item -ItemType Directory -Force "$env:RUNNER_TEMP\shots").FullName
$pfx = "$env:RUNNER_TEMP\front.pfx"
function Invoke-SignIn([string]$Part, [string]$Version) { node "$PSScriptRoot/web-login-proof.mjs" $Part $pfx $shots $Version | Out-Host; Check ($LASTEXITCODE -eq 0) "Sign-in proof: $Part" }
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
# One workspace of the project per app, both in the folder that official Orca uses.
function New-Workspace($App, [string]$Name) {
  $made = Invoke-Cli $App 'worktree', 'create', '--repo', "path:$project", '--name', $Name, '--setup', 'skip'
  $folder = $made.result.worktree.path
  Check ([bool]($made.ok -and $folder -and (Test-Path $folder))) "$($App.Name) made the workspace $Name $(if ($folder) { $folder } else { $made | ConvertTo-Json -Depth 6 -Compress })"
  if (-not $folder) { Complete-Proof }
  Set-Content (Join-Path $folder "$Name.txt") $Name
  git -C $folder add .; git -C $folder -c user.name=ci -c user.email=ci@localhost commit -q -m $Name
  $folder
}
function Test-Workspaces([string]$Mode, [string]$Own = $ownWorkspace) {
  node "$PSScriptRoot/workspaces.mjs" $Mode $project $Own $officialWorkspace "$env:RUNNER_TEMP\official-workspace.json" | Out-Host
  Check ($LASTEXITCODE -eq 0) "Workspaces: $Mode"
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
Assert-App $OrcaVip $previousVersion

Step 'Sample data'
New-Item -ItemType Directory -Force $project | Out-Null
git -C $project init -q; git -C $project -c user.name=ci -c user.email=ci@localhost commit -q --allow-empty -m start
$made = Invoke-App "await window.api.runtime.call({ method: 'bots.create', params: { name: 'Proof bot', agent: 'claude' } }).then(({ ok, error }) => ({ ok, error }))"
Check ($made -match '"ok":true') "Made a bot $(if ($made -notmatch '"ok":true') { $made })"
Check ((Invoke-Cli $OrcaVip 'repo', 'add', '--path', $project).ok) 'Added a project'
Check ((Invoke-Cli $OfficialOrca 'repo', 'add', '--path', $project).ok) 'Added the same project to official Orca'
$ownWorkspace = New-Workspace $OrcaVip 'vip-ws'
$officialWorkspace = New-Workspace $OfficialOrca 'official-ws'
Test-Workspaces 'before'
Invoke-App "(await window.api.settings.set({ theme: 'light', terminalFontSize: 17 }), true)" | Out-Null
# The code is a key; never print it, this log is public.
$offer = Invoke-Cli $OfficialOrca 'pair', '--address', '127.0.0.1' | ConvertTo-Json -Depth 8
$code = if ($offer -match 'orca://pair[^"\\\s]+') { $Matches[0] }
Check ([bool]($code -and (Invoke-Cli $OrcaVip 'environment', 'add', '--name', 'official', '--pairing-code', $code).ok)) 'Paired another computer'
node "$PSScriptRoot/kept-pairing.mjs" pair $browser
Check ($LASTEXITCODE -eq 0) 'Paired a browser'
Set-Content "$env:APPDATA\orcavip\kept.txt" 'kept'
if ($SignIn -eq 'on') {
  $certificate = New-SelfSignedCertificate -DnsName orca.example -CertStoreLocation Cert:\LocalMachine\My
  Export-PfxCertificate -Cert $certificate -FilePath $pfx -Password (ConvertTo-SecureString 'proof' -AsPlainText -Force) | Out-Null
  Invoke-SignIn 'on'
  Invoke-SignIn 'use'
  # A push service must never hear from a proof.
  Add-Content "$env:SystemRoot\System32\drivers\etc\hosts" "`n127.0.0.1 web.push.apple.com"
  Invoke-SignIn 'subscribe'
}
$sample = Get-Sample
Check ($sample['bots'] -match 'Proof bot' -and $sample['projects'] -match 'proof-project' -and $sample['paired computers'] -match 'official' -and $sample['settings'] -match '"light".*17') 'The sample data can be read back'
Close-Window
Stop-App $OfficialOrca
$official = Get-Belongings $OfficialOrca
Invoke-SignIn 'note'

if ($updates) {
  Step "OrcaVIP $previousVersion updates itself to $version"
  if (-not $Published) {
    Initialize-ReleasePage
    $page = Start-ReleasePage 'orcavip-windows-setup.exe' $VipInstaller $version
  }
  foreach ($next in $(if ($Published) { $Published } else { $version })) {
    Start-App $OrcaVip -Seconds 20 | Out-Null
    Update-OrcaVip $next
    # It started itself again without the debugging port.
    Close-Window
    Assert-App $OrcaVip $next
  }
  if (-not $Published) { Stop-Process $page -Force }
} else {
  Step 'The new build over it'
  Install-App $VipInstaller
}
Assert-App $OrcaVip $version
Check ((Get-Asar) -ne $previous) 'The program was replaced'
Start-App $OrcaVip -Seconds 20 | Out-Null
$listeners = @(Get-NetTCPConnection -State Listen -LocalPort 6880 -ErrorAction SilentlyContinue).LocalAddress
$state = Invoke-App '(({ enabled, running }) => ({ enabled, running }))(await window.api.webLogin.get())'
Invoke-SignIn 'same'
if ($SignIn -eq 'on') {
  Check ($state -eq '{"enabled":true,"running":true}') "The web sign-in is still on ($state)"
  Check (($listeners | Sort-Object -Unique) -join ',' -eq '127.0.0.1') "Port 6880 listens on 127.0.0.1 only ($($listeners -join ', '))"
  Invoke-SignIn 'back'
  Invoke-SignIn 'subscribed'
  Invoke-SignIn 'http'
  Invoke-SignIn 'vietnamese'
} else {
  Check (-not $listeners) 'Port 6880 is closed'
  Check ($state -eq '{"enabled":false,"running":false}') "The web sign-in is there and off ($state)"
}
Test-Sample 'After installing over it'
node "$PSScriptRoot/smoke-phone-page.mjs"
Check ($LASTEXITCODE -eq 0) '/mobile-web on 6868 works and pairs as before'

Step 'Workspaces of both apps in the old folder'
Test-Workspaces 'after'
$refused = Invoke-Cli $OrcaVip 'worktree', 'rm', '--worktree', "path:$officialWorkspace", '--force'
Check (-not $refused.ok -and $refused.error.message -match 'left it in place') "Deleting official Orca's by command is refused ($($refused.error.message))"
# Another app's workspace in a folder that somebody chose, with files that Git does not have.
$chosen = "$env:RUNNER_TEMP\chosen\orca\workspaces\proof-project\their-ws"
Set-Content "$project\.git\info\exclude" 'secret.env'
git -C $project worktree add -q --detach $chosen
Set-Content "$chosen\secret.env" 'only copy'
Set-Content "$chosen\uncommitted.txt" 'only copy'
foreach ($options in @(), @('--force')) {
  $refused = Invoke-Cli $OrcaVip (@('worktree', 'rm', '--worktree', "path:$chosen") + $options)
  Check (-not $refused.ok -and $refused.error.message -match 'Only a person can delete it') "The command line may not delete another app's workspace in a chosen folder $options ($($refused.error.message))"
  Check ((Get-Content "$chosen\secret.env") -eq 'only copy' -and (Get-Content "$chosen\uncommitted.txt") -eq 'only copy') 'Its ignored and its uncommitted file are still there'
}
Test-Workspaces 'chosen' $chosen
# Another checkout where OrcaVIP once had one: its old record must not count for it.
$swapped = New-Workspace $OrcaVip 'swapped'
Start-Sleep -Seconds 5
git -C $project worktree remove --force $swapped
git -C $project worktree add -q --detach $swapped
Test-Workspaces 'swapped' $swapped
$refused = Invoke-Cli $OrcaVip 'worktree', 'rm', '--worktree', "path:$swapped", '--force'
Check (-not $refused.ok -and $refused.error.message -match 'left it in place') "The command line may not delete it ($($refused.error.message))"
Check (Test-Path "$swapped\.git") 'It is still there'
if ($updates) {
  # Its records go with the project; its workspaces must still be known.
  $name = Split-Path $project -Leaf
  $ids = "(await window.api.repos.list()).filter(({ path, executionHostId }) => path.endsWith('$name') && (executionHostId ?? 'local') === 'local').map(({ id }) => id).join()"
  $before = Invoke-App $ids
  Invoke-App "(await window.api.repos.removeForHost({ repoId: $before, hostId: 'local' }), true)" | Out-Null
  $none = Invoke-App $ids
  $again = (Invoke-Cli $OrcaVip 'repo', 'add', '--path', $project).ok
  $after = Invoke-App $ids
  Check ($before.Length -gt 2 -and $none -eq '""' -and $again -and $after.Length -gt 2 -and $after -ne $before) "Took the project out of OrcaVIP and added it again ($before, then $none, then $after)"
}
$removed = Invoke-Cli $OrcaVip 'worktree', 'rm', '--worktree', "path:$ownWorkspace", '--force'
Check ($removed.ok -and -not (Test-Path $ownWorkspace)) "OrcaVIP removes its own $(if (-not $removed.ok) { $removed | ConvertTo-Json -Depth 6 -Compress })"
Check ([IO.Path]::GetFullPath((New-Workspace $OrcaVip 'new-ws')) -like "$env:USERPROFILE\orcavip\workspaces\*") 'A new workspace is made in its own folder'
Test-Workspaces 'unchanged'

Close-Window
Compare-Belongings $OfficialOrca $official (Get-Belongings $OfficialOrca) -When 'After installing and using the new build'

Step 'The computer paired before, which runs another version'
Start-App $OfficialOrca -Seconds 20 | Out-Null
Start-App $OrcaVip -Seconds 20 | Out-Null
$theirs = Invoke-Cli $OrcaVip 'repo', 'list', '--environment', 'official'
Test-Workspaces 'unchanged'
$kept = Invoke-Cli $OfficialOrca 'worktree', 'rm', '--worktree', "path:$officialWorkspace", '--force'
Check ($kept.ok -and -not (Test-Path $officialWorkspace)) "Official Orca still has its workspace and can remove it itself $(if (-not $kept.ok) { $kept | ConvertTo-Json -Depth 6 -Compress })"
Check ($theirs.ok -eq $true) "OrcaVIP $version reads from it (Orca $(Get-AppVersion $OfficialOrca)) $(if (-not $theirs.ok) { $theirs | ConvertTo-Json -Depth 6 -Compress })"
Close-Window
Stop-App $OfficialOrca

if ($SignIn -eq 'on' -and $NextInstaller) {
  $NextInstaller = (Resolve-Path $NextInstaller).Path
  $next = Get-InstallerVersion $NextInstaller
  Step "The web app's own button updates $version to $next"
  if (-not $updates) { Initialize-ReleasePage }
  $page = Start-ReleasePage 'orcavip-windows-setup.exe' $NextInstaller $next
  Start-App $OrcaVip -Seconds 20 | Out-Null
  Invoke-SignIn 'note'
  Invoke-SignIn 'update' $next
  Stop-Process $page -Force
  Assert-App $OrcaVip $next
  Check ((Get-AppProcesses $OrcaVip).Count -gt 0) 'OrcaVIP started again by itself'
  Close-Window
  Start-App $OrcaVip -Seconds 20 | Out-Null
  Invoke-SignIn 'same'
  Invoke-SignIn 'subscribed'
  Close-Window
}

# An older version may not open newer data, so only a build of the same version is put back.
if ($updates) { Complete-Proof; exit 0 }

Step 'Back to the previous build'
# The smoke test above paired one more browser.
Install-App $PreviousInstaller
Assert-App $OrcaVip $previousVersion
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
