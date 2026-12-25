# An update of OrcaVIP with and without administrator rights, on the desktop of a person who has both identities.
# Runs elevated in that person's session (second-account.ps1); what the person clicks is started by the desktop.
param(
  [ValidateSet('administrator', 'normal')][string]$Rights,
  [ValidateSet('automatic', 'web', 'window')][string]$How,
  [string]$PreviousInstaller, [string]$NextInstaller,
  # The version installed first does not have the fix: its update drops the rights once.
  [switch]$First
)
$ErrorActionPreference = 'Stop'
foreach ($part in 'windows-app', 'belongings', 'release-page', 'rights') { . "$PSScriptRoot/$part.ps1" }
Remove-Item Env:ORCA_BACKGROUND_LAUNCH -ErrorAction SilentlyContinue
$PreviousInstaller = (Resolve-Path $PreviousInstaller).Path
$NextInstaller = (Resolve-Path $NextInstaller).Path
$from, $to = (Get-InstallerVersion $PreviousInstaller), (Get-InstallerVersion $NextInstaller)
$shots = (New-Item -ItemType Directory -Force "$env:RUNNER_TEMP\shots").FullName
$project = "$env:RUNNER_TEMP\admin-project"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
function Save-Screen([string]$Name) {
  try {
    $size = [Windows.Forms.Screen]::PrimaryScreen.Bounds.Size
    $picture = [Drawing.Bitmap]::new($size.Width, $size.Height)
    [Drawing.Graphics]::FromImage($picture).CopyFromScreen(0, 0, 0, 0, $size)
    $picture.Save("$shots\$Name.png")
  } catch { Write-Host "     no picture $Name`: $($_.Exception.Message)" }
}
# The app's own process: its helpers never have rights of their own, and its background service has the same name.
function Get-AppParts { @(Get-CimInstance Win32_Process -Filter "Name = 'OrcaVIP.exe'" | Where-Object { $_.ExecutablePath -notlike "$env:LOCALAPPDATA\OrcaVIP\daemon-host*" }) }
function Get-Main { Get-AppParts | Where-Object { $_.CommandLine -notmatch '--type=' } | Sort-Object CreationDate | Select-Object -Last 1 }
# As when a person quits it: the background service with the chats stays.
function Close-App { Get-AppParts | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep -Seconds 3 }
function Get-Services { @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like "$env:LOCALAPPDATA\OrcaVIP\daemon-host*" }) }
function Show-Rights([string]$When) {
  $main = Get-Main
  Write-Host "     $When`: OrcaVIP $($main.ProcessId) $([Rights]::Of($main.ProcessId)); background service $((Get-Services | ForEach-Object { "$($_.ProcessId) $([Rights]::Of($_.ProcessId))" }) -join ', ')"
}
function Open-App([string]$As, [int]$Seconds = 25) {
  $Arguments = "--remote-debugging-port=$($OrcaVip.Debug)"
  $exe = (Get-AppExe $OrcaVip).FullName
  if ($As -eq 'administrator') { Start-Process $exe -ArgumentList $Arguments } else { (Get-Desktop).ShellExecute($exe, $Arguments) }
  Start-Sleep -Seconds $Seconds
  $has = [Rights]::Of((Get-Main).ProcessId)
  Check ($has -eq $As) "OrcaVIP is opened as $As (it is $has)"
}
function Invoke-App([string]$Expression) { node "$PSScriptRoot/devtools.mjs" $OrcaVip.Debug $Expression }
function Send-Chat([string]$Word) {
  $sent = Invoke-Cli $OrcaVip 'agent', 'send', "orca_session_id:$chat", "Please answer PROOF-$Word"
  if (-not $sent.ok) { return "refused: $($sent.error.message)" }
  $end = Invoke-Cli $OrcaVip 'agent', 'wait', $sent.result.receipt.requestId, '--timeout', '90'
  $text = Invoke-Cli $OrcaVip 'agent', 'read', "orca_session_id:$chat", '--limit', '6' | ConvertTo-Json -Depth 12 -Compress
  if ($end.result.status -eq 'done' -and $end.result.outcome -eq 'success' -and $text -match "Heard: PROOF-$Word") { return 'answered' }
  "$($end | ConvertTo-Json -Depth 6 -Compress) $(if ($text -match '[^"]*(administrator|reach this chat)[^"]*') { $Matches[0] })"
}

Step "OrcaVIP $from as $Rights, with an open chat"
$policy = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System'
# As on a person's PC: a program that wants the rights has to ask. Nobody is here to answer.
Set-ItemProperty $policy ConsentPromptBehaviorAdmin 5 -Type DWord
$prompts = Start-Job { while ($true) { Get-Process consent, elevate -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Name) $(Get-Date -Format HH:mm:ss)" }; Start-Sleep -Milliseconds 200 } }
New-Item -ItemType Directory -Force "$env:USERPROFILE\.claude", $project | Out-Null
Set-Content "$env:USERPROFILE\.claude.json" '{"hasCompletedOnboarding":true,"customApiKeyResponses":{"approved":["not-a-real-key"],"rejected":[]}}'
Set-Content "$env:USERPROFILE\.claude\settings.json" '{"env":{"ANTHROPIC_BASE_URL":"http://127.0.0.1:8787","ANTHROPIC_API_KEY":"not-a-real-key"}}'
git config --global --add safe.directory '*'
git -C $project init -q; git -C $project -c user.name=ci -c user.email=ci@localhost commit -q --allow-empty -m start
Start-Process node -ArgumentList "$PSScriptRoot/fake-claude-api.mjs", 'plain' -RedirectStandardOutput "$env:RUNNER_TEMP\api.txt" -WindowStyle Hidden
# From here on the release page is only the stand-in, which offers nothing until it is started.
Initialize-ReleasePage
Install-App $PreviousInstaller
Assert-App $OrcaVip $from
Open-App $Rights
Invoke-App '(await window.api.onboarding.update({ closedAt: Date.now(), outcome: "dismissed" }), setTimeout(() => location.reload(), 200), true)' | Out-Null
Start-Sleep -Seconds 8
Check ((Invoke-Cli $OrcaVip 'repo', 'add', '--path', $project).ok) 'Added a project'
$launched = Invoke-Cli $OrcaVip 'agent', 'launch', '--agent', 'claude', '--surface', 'chat', '--worktree', "path:$project", '--prompt', 'Please answer PROOF-start', '--focus'
$chat = $launched.result.outcome.sessionId
Check ([bool]$chat) "Opened a chat $(if (-not $chat) { $launched | ConvertTo-Json -Depth 8 -Compress })"
if (-not $chat) { Save-Screen 'no-chat'; Complete-Proof }
$answer = Send-Chat 'before'
Check ($answer -eq 'answered') "The chat answers before the update ($answer)"
Show-Rights 'Before'
Save-Screen '1-before'
$old = Get-Main
$services = @((Get-Services).ProcessId)
Check ($old.ProcessId -notin $services -and $services) "OrcaVIP $($old.ProcessId) and its background service are apart"
$page = Start-ReleasePage 'orcavip-windows-setup.exe' $NextInstaller $to
$asked = Get-Date

Step "The $How update to $to"
$watch = Start-Job -ArgumentList $shots {
  param($Shots)
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  for ($i = 0; $i -lt 150; $i++) {
    $size = [Windows.Forms.Screen]::PrimaryScreen.Bounds.Size
    $picture = [Drawing.Bitmap]::new($size.Width, $size.Height)
    try { [Drawing.Graphics]::FromImage($picture).CopyFromScreen(0, 0, 0, 0, $size); $picture.Save("$Shots\2-during-$('{0:000}' -f ($i * 3))s.png") } catch {}
    $picture.Dispose()
    Start-Sleep -Seconds 3
  }
}
if ($How -eq 'web') {
  $pfx = "$env:RUNNER_TEMP\front.pfx"
  $certificate = New-SelfSignedCertificate -DnsName orca.example -CertStoreLocation Cert:\LocalMachine\My
  Export-PfxCertificate -Cert $certificate -FilePath $pfx -Password (ConvertTo-SecureString 'proof' -AsPlainText -Force) | Out-Null
  foreach ($part in 'on', 'use', 'update') {
    node "$PSScriptRoot/web-login-proof.mjs" $part $pfx $shots $to | Out-Host
    Check ($LASTEXITCODE -eq 0) "Web page: $part"
  }
} elseif ($How -eq 'automatic') {
  # Only a check that nobody asked for installs by itself, and OrcaVIP makes one when it starts.
  Invoke-App "(await window.api.settings.set({ automaticUpdateMode: 'auto', automaticUpdates: true }), true)" | Out-Null
  Start-Sleep -Seconds 3
  Close-App
  # The kept background service still holds the port of the app that started it.
  $OrcaVip.Debug = 9340
  $asked = Get-Date
  # The update may come at any moment from here.
  Open-App $Rights -Seconds 3
  $old = Get-Main
  $seen = ''
  for ($i = 0; $i -lt 120 -and (Get-Process -Id $old.ProcessId -ErrorAction SilentlyContinue); $i++) {
    $state = try { node "$PSScriptRoot/devtools.mjs" $OrcaVip.Debug '(({ state, version, installing, automaticInstallHeld, message }) => ({ state, version, installing, automaticInstallHeld, message }))(await window.api.updater.getStatus())' 2>$null } catch { '' }
    if ($state -and $state -ne $seen) { Write-Host "     $($seen = $state)" }
    Start-Sleep -Seconds 2
  }
} else {
  node "$PSScriptRoot/drive-update.mjs" $to | Out-Host
  Check ($LASTEXITCODE -eq 0) 'The update was downloaded and started from the window'
}
$commands = [System.Collections.Generic.HashSet[string]]::new()
$deadline = (Get-Date).AddMinutes(6)
do {
  Start-Sleep -Milliseconds 500
  $setup = @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '*orcavip-updater*' -or $_.Name -like '*orcavip-windows-setup*' })
  foreach ($one in $setup) { if ($commands.Add("$($one.CommandLine)")) { Write-Host "     installer $([Rights]::Of($one.ProcessId)): $($one.CommandLine)" } }
  $main = Get-Main
  $again = $main -and $main.ProcessId -ne $old.ProcessId -and $main.CreationDate -gt $old.CreationDate
} until (($again -and -not $setup) -or (Get-Date) -gt $deadline)
Write-Host "     $([int]((Get-Date) - $asked).TotalSeconds) s after asking"
Start-Sleep -Seconds 30
Stop-Job $watch
Stop-Process $page -Force
Check ([bool]$again) 'OrcaVIP came back by itself'
Assert-App $OrcaVip $to
Save-Screen '3-after'
Show-Rights 'After'
$has = [Rights]::Of((Get-Main).ProcessId)
$asks = @(Receive-Job $prompts)
Check (-not $asks) "Windows asked nothing ($($asks -join ', '))"
Write-Host "     same background service: $((Get-Services).ProcessId -join ', ') (before: $($services -join ', '))"

if ($First) {
  Step 'The first update, from a version without the fix'
  Check ($has -eq 'normal') "It came back as $has"
  $answer = Send-Chat 'refused'
  Check ($answer -match '"status":"refused"') "A message is refused ($answer)"
  Start-Sleep -Seconds 3
  Save-Screen '4-refused'
  # Its window can only be read with the debugging port, so quit it and open it in the same way.
  Close-App
  # The kept background service still holds the port of the app that started it.
  $OrcaVip.Debug = 9341
  Open-App 'normal'
  $words = "document.body.innerText.split('\n').filter((line) => /couldn|administrator|not sent|reach this/i.test(line)).join(' | ')"
  Write-Host "     the chat shows: $(Invoke-App $words)"
  node "$PSScriptRoot/tap.mjs" $OrcaVip.Debug 'Details' | Out-Host
  Start-Sleep -Seconds 2
  $details = "$(Invoke-App $words)"
  Write-Host "     after a click on Details: $details"
  Check ($details -match 'administrator') 'Behind Details it says to open it as administrator'
  Save-Screen '4-details'
  # What the message asks for: quit it, then right-click and Run as administrator.
  Close-App
  Open-App 'administrator'
  Write-Host "     same background service: $((Get-Services).ProcessId -join ', ')"
  $answer = Send-Chat 'again'
  Check ($answer -eq 'answered') "After opening it as administrator, the same chat answers ($answer)"
  Save-Screen '5-administrator'
} else {
  Check ($has -eq $Rights) "It came back as $has"
  $answer = Send-Chat 'after'
  Check (-not (Compare-Object $services @((Get-Services).ProcessId))) 'Its background service was kept'
  Check ($answer -eq 'answered') "Without touching anything, the kept chat accepts a message and answers ($answer)"
  Save-Screen '4-answered'
}
Stop-Job $prompts
if ($problems) { Get-Content "$env:RUNNER_TEMP\api.txt" -Tail 8 -ErrorAction SilentlyContinue }
Complete-Proof
