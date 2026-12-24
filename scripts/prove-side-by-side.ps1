# Official Orca and OrcaVIP on one throwaway PC: install, run, update and uninstall one while watching the other.
param([string]$OfficialInstaller, [string]$VipInstaller, [ValidateSet('official', 'vip')][string]$First)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-app.ps1"
$OfficialOrca.Installer = (Resolve-Path $OfficialInstaller).Path
$OrcaVip.Installer = (Resolve-Path $VipInstaller).Path
$one, $two = if ($First -eq 'official') { $OfficialOrca, $OrcaVip } else { $OrcaVip, $OfficialOrca }
$work = (New-Item -ItemType Directory -Force "$env:RUNNER_TEMP\proof").FullName
$claudeSettings = "$env:USERPROFILE\.claude\settings.json"
$problems = [System.Collections.Generic.List[string]]::new()
function Step([string]$Text) { Write-Host "`n=== $Text" }
function Check([bool]$Good, [string]$Text) {
  Write-Host "$(if ($Good) { 'OK  ' } else { 'FAIL' }) $Text"
  if (-not $Good) { $problems.Add($Text) }
}

# --- What belongs to one app -------------------------------------------------
function Get-FileList([string]$Root) {
  $list = @{}
  if (Test-Path $Root) {
    Get-ChildItem $Root -Recurse -File -Force -ErrorAction SilentlyContinue | ForEach-Object {
      $list[$_.FullName] = (Get-FileHash $_.FullName -Algorithm SHA256 -ErrorAction SilentlyContinue).Hash
    }
  }
  $list
}
function Get-RegistryList {
  $list = @{}
  $roots = 'HKCU:\Software\Classes', 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall', 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run', 'HKCU:\Environment'
  $keys = @($roots | Where-Object { Test-Path $_ } | ForEach-Object { Get-Item $_; Get-ChildItem $_ -Recurse -ErrorAction SilentlyContinue })
  $keys += @(Get-ChildItem 'HKCU:\Software' | Where-Object { $_.PSChildName -match '^\{?[0-9a-f]{8}-' })
  # Windows keeps its own notes there.
  foreach ($key in $keys | Where-Object { $_.Name -notmatch 'Classes\\Local Settings' }) {
    $list[$key.Name] = '(key)'
    foreach ($name in $key.GetValueNames()) { $list["$($key.Name)|$name"] = "$($key.GetValue($name, '', 'DoNotExpandEnvironmentNames'))" }
  }
  $list
}
function Get-Shortcuts {
  $shell = New-Object -ComObject Shell.Application
  $list = @{}
  Get-ChildItem "$env:APPDATA\Microsoft\Windows\Start Menu", ([Environment]::GetFolderPath('Desktop')) -Recurse -Filter '*rca*.lnk' -ErrorAction SilentlyContinue |
    ForEach-Object { 
      $item = $shell.NameSpace($_.DirectoryName).ParseName($_.Name); $link = $item.GetLink
      $properties = 'ID', 'ToastActivatorCLSID', 'RelaunchCommand' | ForEach-Object { "$_=$($item.ExtendedProperty("System.AppUserModel.$_"))" }
      $list[$_.FullName] = "$($link.Path) args=$($link.Arguments) folder=$($link.WorkingDirectory) about=$($link.Description) $($properties -join ' ')"
    }
  $list
}
function Get-Belongings($App) {
  @{
    'install folder' = Get-FileList (Get-AppExe $App).DirectoryName
    'data folder' = Get-FileList "$env:APPDATA\$($App.Slug)"
    'local folder' = Get-FileList "$env:LOCALAPPDATA\$($App.Name)"
    'home folder' = Get-FileList "$env:USERPROFILE\.$($App.Slug)"
    'update cache' = Get-FileList "$env:LOCALAPPDATA\$($App.Slug)-updater"
    'shortcuts' = Get-Shortcuts
    'registry' = Get-RegistryList
  }
}
# The other app may add entries of its own to shared places; it may not change or remove any.
function Compare-Belongings($App, $Before, $After, [string[]]$Skip = @(), [string]$When) {
  $other = if ($App.Slug -eq 'orca') { 'orcavip' } else { 'orca' }
  foreach ($area in $Before.Keys | Where-Object { $_ -notin $Skip } | Sort-Object) {
    $old, $new = $Before[$area], $After[$area]
    $gone = @($old.Keys | Where-Object { -not $new.ContainsKey($_) })
    $changed = @($old.Keys | Where-Object { $new.ContainsKey($_) -and $new[$_] -ne $old[$_] })
    if ($area -eq 'registry') {
      # PATH is one shared value: the other app may add its folder, nothing else.
      $changed = @($changed | Where-Object {
        -not ($_ -match '\\Environment\|Path$' -and -not (Compare-Object ($old[$_] -split ';' | Where-Object { $_ }) ($new[$_] -split ';' | Where-Object { $_ -and $_ -notmatch "\\Programs\\$other\\" })))
      })
    }
    $added = @($new.Keys | Where-Object { -not $old.ContainsKey($_) })
    if ($area -in 'registry', 'shortcuts') { Write-Host "     $area added: $($added.Count)" } elseif ($added) { $changed += $added }
    Check (-not $gone -and -not $changed) "$When, $($App.Name)'s $area is as before ($($old.Count) entries)"
    @($gone | Select-Object -First 8 | ForEach-Object { "     gone: $_" }) + @($changed | Select-Object -First 8 | ForEach-Object { "     changed: $_`n       from $($old[$_])`n       to   $($new[$_])" }) | Write-Host
  }
}

# --- Using an app ------------------------------------------------------------
function Get-Bin($App) { Join-Path (Get-AppExe $App).DirectoryName "resources\bin\$($App.Slug).exe" }
function Invoke-Cli($App, [string[]]$Arguments) {
  $text = & (Get-Bin $App) @Arguments '--json' 2>&1 | Out-String
  try { $text | ConvertFrom-Json } catch { throw "$($App.Slug) $($Arguments -join ' '): $text" }
}
function Wait-Until([string]$What, [scriptblock]$Probe, [int]$Seconds = 90) {
  $deadline = (Get-Date).AddSeconds($Seconds)
  do { $value = try { & $Probe } catch { $null }; if ($value) { return $value }; Start-Sleep -Seconds 2 } while ((Get-Date) -lt $deadline)
  Check $false "$What (waited $Seconds s)"
}
function Invoke-App($App, [string]$Expression) { node "$PSScriptRoot/devtools.mjs" $App.Debug $Expression }
function Get-HookEntries($App) {
  if (-not (Test-Path $claudeSettings)) { return @() }
  $folder = if ($App.Slug -eq 'orca') { '[\\/]\.orca[\\/]' } else { '[\\/]\.orcavip[\\/]' }
  @((Get-Content -Raw $claudeSettings | ConvertFrom-Json).hooks.PSObject.Properties | ForEach-Object { $event = $_.Name; $_.Value.hooks | Where-Object { "$($_.command) $($_.args)" -match $folder } | ForEach-Object { "$event $($_ | ConvertTo-Json -Compress)" } })
}
# Codex keeps its settings in several files, so this compares every line there that names the app's home folder.
function Get-CodexLines($App) {
  @(Get-ChildItem "$env:USERPROFILE\.codex" -Recurse -File -Include '*.json', '*.toml' -ErrorAction SilentlyContinue | ForEach-Object {
    $file = $_.Name; (Get-Content $_.FullName) -match "[\\/]\.$($App.Slug)[\\/]" | ForEach-Object { "$file $($_.Trim())" }
  })
}
# A new profile adds hooks once its first-run setup is answered; nobody is here to answer it.
function Enable-Hooks($App) {
  $reply = Invoke-Cli $App 'agent', 'hooks', 'on'
  Write-Host "     hooks: $($reply.ok) $(($reply.result.statuses | Where-Object { $_.agent -in 'claude', 'codex' } | ForEach-Object { "$($_.agent) $($_.state) $($_.detail)" }) -join '; ')"
  Wait-Until "$($App.Name) adds its hooks to Claude's settings" { Get-HookEntries $App } 60 | Out-Null
}
# Real Claude Code in one of the app's terminals; it runs `orca status`, as the app's instructions tell agents to.
function Test-Agent($App, $Other, [string]$Tag) {
  $folder = "$work\$($App.Slug)-$Tag"
  New-Item -ItemType Directory -Force $folder | Out-Null
  git -C $folder init -q; git -C $folder -c user.name=ci -c user.email=ci@localhost commit -q --allow-empty -m start
  $status = "$folder\status.json"
  Set-Content "$folder\agent.cmd" @"
@echo off
set PROOF_STATUS=$($status -replace '\\', '/')
set ANTHROPIC_BASE_URL=http://127.0.0.1:8787
set ANTHROPIC_API_KEY=not-a-real-key
where orca > "$folder\where.txt"
echo ORCA=%ORCA_AGENT_HOOK_PORT% ORCAVIP=%ORCAVIP_AGENT_HOOK_PORT% > "$folder\hooks.txt"
claude -p "Proof $Tag" --dangerously-skip-permissions > "$folder\claude.txt" 2>&1
"@
  $added = Invoke-Cli $App 'repo', 'add', '--path', $folder
  if (-not $added.ok) { Write-Host ($added | ConvertTo-Json -Depth 6) }
  $created = Invoke-Cli $App 'terminal', 'create', '--worktree', "path:$folder", '--command', "cmd /c $folder\agent.cmd"
  if (-not $created.ok) { Write-Host ($created | ConvertTo-Json -Depth 6) }
  $needle = "$($App.Slug)-$Tag"
  $listed = Wait-Until "$Tag`: $($App.Name) hears from its agent" { $text = Invoke-Cli $App 'agent', 'list' | ConvertTo-Json -Depth 12; if ($text -match $needle) { $text } } 90
  Check ([bool]$listed) "$Tag`: $($App.Name) lists the agent that runs in it $(if ($listed -match '"state":\s*"(\w+)"') { "($($Matches[1]))" })"
  if ($Other -and (Get-AppProcesses $Other)) {
    Check (-not ((Invoke-Cli $Other 'agent', 'list' | ConvertTo-Json -Depth 12) -match $needle)) "$Tag`: $($Other.Name) heard nothing of it"
  }
  Wait-Until "$Tag`: Claude Code finishes in $($App.Name)" { (Test-Path "$folder\claude.txt") -and (Get-Content -Raw "$folder\claude.txt") } 120 | Out-Null
  Get-Content "$folder\claude.txt", "$folder\hooks.txt", "$folder\where.txt" -ErrorAction SilentlyContinue | ForEach-Object { "     $_" } | Write-Host
  $reached = if (Test-Path $status) { (Get-Content -Raw $status | ConvertFrom-Json).result.app.pid }
  Check ($reached -and (Get-Process -Id $reached -ErrorAction SilentlyContinue).Name -eq $App.Name) "$Tag`: ``orca`` run by an agent inside $($App.Name) reaches $($App.Name) (process $reached)"
}
function Show-Running {
  foreach ($app in $OfficialOrca, $OrcaVip) {
    $ids = @((Get-AppProcesses $app).Id)
    if (-not $ids) { continue }
    $ports = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -in $ids } | Select-Object -ExpandProperty LocalPort -Unique | Sort-Object)
    $service = @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like "$env:LOCALAPPDATA\$($app.Name)\daemon-host*" })
    Write-Host "     $($app.Name): processes $($ids -join ', '); ports $($ports -join ', '); background service $($service.ProcessId -join ', ') $($service.ExecutablePath | Select-Object -Unique)"
    Check ($app.Port -in $ports) "$($app.Name) listens on its own port $($app.Port)"
    Check ($service.Count -gt 0) "$($app.Name) has its own background service"
    Check (Test-Path "$env:APPDATA\$($app.Slug)") "$($app.Name) has its own data folder"
  }
}
function Test-Commands($Apps) {
  # A new window gets PATH from the registry, not from this script.
  $path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
  foreach ($app in $Apps) {
    $reply = cmd /c "set `"PATH=$path`"&& where $($app.Slug) && $($app.Slug) status --json" | Out-String
    Write-Host "     $(($reply -split "`r?`n")[0])"
    $reached = if ($reply -match '"pid":\s*(\d+)') { [int]$Matches[1] }
    Check ($reached -and (Get-Process -Id $reached -ErrorAction SilentlyContinue).Name -eq $app.Name) "``$($app.Slug)`` typed in a new window reaches $($app.Name) (process $reached)"
  }
}
function Uninstall-App($App) {
  $folder = (Get-AppExe $App).DirectoryName
  $uninstaller = Get-ChildItem $folder -Filter 'Uninstall*.exe' | Select-Object -First 1
  # _?= makes it run in place, so the exit is the real end.
  $run = Start-Process $uninstaller.FullName -ArgumentList '/S', "_?=$folder" -PassThru
  if (-not $run.WaitForExit(240000)) { throw "$($App.Name)'s uninstaller did not finish" }
  Start-Sleep -Seconds 5
}

# --- The proof ---------------------------------------------------------------
New-Item -ItemType Directory -Force "$env:USERPROFILE\.claude", "$env:USERPROFILE\.codex" | Out-Null
Set-Content "$env:USERPROFILE\.claude.json" '{"hasCompletedOnboarding":true,"customApiKeyResponses":{"approved":["not-a-real-key"],"rejected":[]}}'
Start-Process node -ArgumentList "$PSScriptRoot/fake-claude-api.mjs" -RedirectStandardOutput "$work\api.txt" -WindowStyle Hidden
try {
  Step "$($one.Name) alone"
  Install-App $one.Installer
  Assert-App $one
  Start-App $one | Out-Null
  Write-Host "     command: $(Invoke-App $one 'await window.api.cli.install().then(({ state, commandPath }) => ({ state, commandPath }))')"
  Enable-Hooks $one
  Test-Agent $one $null 'alone'
  $hooksOfOne = @(Get-HookEntries $one)
  Check ($hooksOfOne.Count -gt 0) "$($one.Name) added $($hooksOfOne.Count) hook entries to Claude's settings"
  $codexOfOne = @(Get-CodexLines $one)
  Write-Host "     $($one.Name) is named in $($codexOfOne.Count) lines of Codex's settings"
  Stop-App $one
  $before = Get-Belongings $one

  Step "$($two.Name) installed and used while $($one.Name) is closed"
  Install-App $two.Installer
  Assert-App $two
  Assert-App $one
  Start-App $two | Out-Null
  Write-Host "     command: $(Invoke-App $two 'await window.api.cli.install().then(({ state, commandPath }) => ({ state, commandPath }))')"
  Enable-Hooks $two
  Test-Agent $two $one 'second'
  Check (-not (Compare-Object $hooksOfOne @(Get-HookEntries $one))) "$($one.Name)'s hook entries are as before"
  Write-Host "     $($two.Name) is named in $(@(Get-CodexLines $two).Count) lines of Codex's settings"
  Check (-not (Compare-Object $codexOfOne @(Get-CodexLines $one))) "$($one.Name)'s lines in Codex's settings are as before"
  Stop-App $two
  Compare-Belongings $one $before (Get-Belongings $one) -When "After installing and using $($two.Name)"

  Step 'Both at once'
  $pidOne = Start-App $one
  $pidTwo = Start-App $two
  Test-Agent $one $two 'both'
  Test-Agent $two $one 'both'
  Show-Running
  Test-Commands $one, $two
  node "$PSScriptRoot/smoke-phone-page.mjs"
  Check ($LASTEXITCODE -eq 0) "/mobile-web pairs with OrcaVIP while official Orca runs"
  # The code is a key; never print it, this log is public.
  $offer = (Invoke-Cli $OfficialOrca 'pair', '--address', '127.0.0.1' | ConvertTo-Json -Depth 8)
  $code = if ($offer -match 'orca://pair[^"\\\s]+') { $Matches[0] }
  if ($code) {
    $added = Invoke-Cli $OrcaVip 'environment', 'add', '--name', 'official', '--pairing-code', $code
    $repos = Invoke-Cli $OrcaVip 'repo', 'list', '--environment', 'official' | ConvertTo-Json -Depth 8
    $bots = Invoke-Cli $OrcaVip 'bot', 'list', '--environment', 'official'
    Check ($added.ok -and $repos -match 'orca-both' -and $repos -notmatch 'orcavip-both') 'OrcaVIP paired with official Orca lists official Orca''s projects'
    Check ([bool]$bots.ok) 'OrcaVIP paired with official Orca can ask it for its bots'
  } else { Check $false 'Official Orca made a pairing link' }
  $hooksOfTwo = @(Get-HookEntries $two)
  Check ($hooksOfTwo.Count -gt 0) "$($two.Name) has $($hooksOfTwo.Count) hook entries of its own"

  Step "$($two.Name) installed again over itself, as its updater does, while both run"
  Stop-App $two
  Install-App $two.Installer '--updated', '/S', '--force-run'
  Check ([bool](Get-Process -Id $pidOne -ErrorAction SilentlyContinue)) "$($one.Name) kept running (process $pidOne)"
  Stop-App $two
  Start-App $two | Out-Null
  Test-Agent $two $one 'updated'

  # Each app writes its notification ID into its own shortcut when it first shows one.
  foreach ($app in $one, $two) {
    Write-Host "     $($app.Name) notification: $(Invoke-App $app "await window.api.notifications.dispatch({ source: 'test' })")"
  }
  Start-Sleep -Seconds 5
  $shortcuts = Get-Shortcuts
  $before['shortcuts'] = @{}
  $shortcuts.Keys | Where-Object { $_ -like "*\$($one.Name).lnk" } | ForEach-Object { $before['shortcuts'][$_] = $shortcuts[$_] }
  $shortcuts.GetEnumerator() | ForEach-Object { Write-Host "     $($_.Key) -> $($_.Value)" }
  $clickIds = @($shortcuts.GetEnumerator() | Where-Object { $_.Value -match 'CLSID=(\{[^}]+\})' } | ForEach-Object { "$(Split-Path $_.Key -Leaf) $([regex]::Match($_.Value, '\{[^}]+\}').Value)" } | Sort-Object -Unique)
  Check (@($clickIds | ForEach-Object { ($_ -split ' ')[1] } | Sort-Object -Unique).Count -eq $clickIds.Count) "Notification IDs are not shared: $($clickIds -join ', ')"

  Step "$($two.Name) uninstalled while $($one.Name) runs"
  Uninstall-App $two
  Check (-not (Get-AppInstalls $two)) "$($two.Name) is gone from the list of installed apps"
  Check ([bool](Get-Process -Id $pidOne -ErrorAction SilentlyContinue)) "$($one.Name) kept running (process $pidOne)"
  Check (-not (Get-HookEntries $two)) "$($two.Name)'s hook entries are gone"
  Check (-not (Compare-Object $hooksOfOne @(Get-HookEntries $one))) "$($one.Name)'s hook entries are as before"
  Check (-not (Get-CodexLines $two)) "$($two.Name)'s lines in Codex's settings are gone"
  Check (-not (Compare-Object $codexOfOne @(Get-CodexLines $one))) "$($one.Name)'s lines in Codex's settings are as before"
  Test-Commands @(, $one)
  Test-Agent $one $null 'left'
  Show-Running
  Stop-App $one
  Compare-Belongings $one $before (Get-Belongings $one) -Skip 'data folder', 'home folder', 'local folder' -When "After uninstalling $($two.Name)"
  $left = @("$env:APPDATA\$($two.Slug)", "$env:LOCALAPPDATA\$($two.Name)", "$env:LOCALAPPDATA\$($two.Slug)-updater", "$env:USERPROFILE\.$($two.Slug)") | Where-Object { Test-Path $_ }
  Write-Host "     left by $($two.Name): $($left -join ', ')"
} finally {
  if ($problems) { Get-Content "$work\api.txt" -ErrorAction SilentlyContinue | Select-Object -Last 20 }
  Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like '*fake-claude-api*' } | Stop-Process -Force -ErrorAction SilentlyContinue
}
if ($problems) { Write-Host "`n$($problems.Count) failed:"; $problems | ForEach-Object { Write-Host "::error::$_" }; exit 1 }
Write-Host "`nAll good."
