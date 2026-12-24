# Replaces the installed Orca with a build the updater cannot offer: waits for Orca to close, backs up its
# data, checks the backup, installs, starts Orca again. Run it from its own PowerShell window, never inside Orca.
#   install-by-hand.ps1 -Installer <setup.exe> -Sha512 <hash> -BackupRoot <folder>
#   install-by-hand.ps1 -Restore <backup folder>      puts a backup back
param(
  [string]$Installer, [string]$Sha512, [string]$BackupRoot, [string]$Restore,
  [int]$WaitMinutes = 60
)
$ErrorActionPreference = 'Stop'
$data = Join-Path $env:APPDATA 'orca'
$daemonRoots = "$env:LOCALAPPDATA\Orca\daemon-host\", "$env:LOCALAPPDATA\Orca\daemon-host-profiles\"
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'

function Say([string]$Text) { Write-Host "$(Get-Date -Format 'HH:mm:ss')  $Text" }
function Get-Install {
  $entry = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
    Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -like 'Orca*' }
  if (@($entry).Count -ne 1) { throw "Expected one installed Orca, found $(@($entry).Count)" }
  if ($entry.UninstallString -notmatch '^"(.+)\\[^\\]+"') { throw 'Cannot tell where Orca is installed' }
  [pscustomobject]@{ Version = $entry.DisplayVersion; Folder = $Matches[1]; Exe = Join-Path $Matches[1] 'Orca.exe' }
}
function Get-Under([string[]]$Folders) {
  @(Get-CimInstance Win32_Process | Where-Object {
      $exe = $_.ExecutablePath
      $exe -and ($Folders | Where-Object { $exe.StartsWith($_, [StringComparison]::OrdinalIgnoreCase) })
    })
}
function Wait-Closed([string[]]$Folders, [string]$Hint) {
  if ((Get-Under $Folders).Count) { Say $Hint }
  $deadline = (Get-Date).AddMinutes($WaitMinutes); $quiet = 0
  # An agent's own "orca" command also runs from the install folder for a moment.
  while ($quiet -lt 5) {
    if ((Get-Date) -gt $deadline) { throw "Orca was still open after $WaitMinutes minutes. Nothing was changed." }
    if ((Get-Under $Folders).Count) { $quiet = 0 } else { $quiet++ }
    Start-Sleep -Seconds 1
  }
}
# /SJ keeps junctions as junctions: Claude profiles in the data folder point into the user's own .claude folder.
function Copy-Tree([string]$From, [string]$To) {
  robocopy $From $To /E /SJ /SL /COPY:DAT /DCOPY:DAT /R:2 /W:2 /MT:8 /NFL /NDL /NP /NJH | Out-Host
  if ($LASTEXITCODE -ge 8) { throw "Copy failed (robocopy $LASTEXITCODE)" }
}
function Get-Hashes([string]$Root) {
  $sha = [Security.Cryptography.SHA256]::Create(); $found = @{}
  foreach ($file in Get-ChildItem -LiteralPath $Root -Recurse -File -Force) {
    $name = $file.FullName.Substring($Root.Length).TrimStart('\')
    try {
      $stream = [IO.File]::Open($file.FullName, 'Open', 'Read', 'ReadWrite, Delete')
      try { $found[$name] = [BitConverter]::ToString($sha.ComputeHash($stream)) } finally { $stream.Dispose() }
    } catch [IO.FileNotFoundException] { continue }
  }
  $found
}
function Get-Differences([string]$From, [string]$To) {
  $a = Get-Hashes $From; $b = Get-Hashes $To
  Say "Compared $($a.Count) files"
  @($a.Keys | Where-Object { $a[$_] -ne $b[$_] })
}

for ($id = $PID; $id; $id = $parent.ParentProcessId) {
  $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$id"
  if (-not $parent) { break }
  if ($parent.Name -match '^(Orca|orca-.*)\.exe$') { throw 'This window belongs to Orca. Open PowerShell from the Start menu instead.' }
}
$install = Get-Install
$app = @("$($install.Folder)\")

if ($Restore) {
  if (-not (Test-Path "$Restore\backup-checked.txt")) { throw 'That folder is not a checked backup' }
  # Agents work inside the data folder, so it cannot be swapped while the terminal service runs.
  Wait-Closed ($app + $daemonRoots) 'Close Orca with "Quit Completely". This stops every terminal and agent.'
  $aside = "$data.replaced-$stamp"
  Rename-Item -LiteralPath $data -NewName (Split-Path $aside -Leaf)
  Copy-Tree "$Restore\data" $data
  $bad = Get-Differences "$Restore\data" $data
  if ($bad.Count) { throw "Restored data differs: $($bad | Select-Object -First 10)" }
  Say "Data restored. The data it replaced is in $aside"
  Start-Process $install.Exe
  return
}

if (-not ($Installer -and $Sha512 -and $BackupRoot)) { throw 'Installer, Sha512 and BackupRoot are needed' }
$Installer = (Resolve-Path -LiteralPath $Installer).Path
if ((Get-FileHash -LiteralPath $Installer -Algorithm SHA512).Hash -ne $Sha512) { throw 'The installer is not the file that was checked' }
New-Item -ItemType Directory -Force $BackupRoot | Out-Null
$size = (Get-ChildItem -LiteralPath $data -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum
$free = (Get-Item -LiteralPath $BackupRoot).PSDrive.Free
if ($free -lt 2 * $size) { throw "Not enough room in $BackupRoot" }
Say "Orca $($install.Version) in $($install.Folder); data $([math]::Round($size / 1GB, 2)) GB"

Wait-Closed $app 'Waiting. In Orca choose File > Quit. Do NOT choose "Quit Completely": it stops every agent.'
$service = @(Get-Under $daemonRoots).ProcessId
$installing = $false
try {
  $backup = Join-Path $BackupRoot "orca-$($install.Version)-$stamp"
  Say "Backing up to $backup"
  Copy-Tree $data "$backup\data"
  Say 'Checking the backup'
  $changed = Get-Differences $data "$backup\data"
  # Agents that keep running write here meanwhile; everything else must be identical.
  $live = '^(chat-scratch|logs|daemon|terminal-history|agent-session-runtimes|agent-hooks|claude-profiles|codex-runtime-home)\\'
  $bad = @($changed | Where-Object { $_ -notmatch $live })
  if ($bad.Count) { throw "The backup differs in: $(($bad | Select-Object -First 10) -join ', ')" }
  Set-Content "$backup\backup-checked.txt" "Orca $($install.Version), $stamp. Changed by running agents meanwhile:`r`n$($changed -join "`r`n")"
  Say "Backup is good ($($changed.Count) files changed by running agents meanwhile)"

  if ((Get-Under $app | Where-Object { $_.CommandLine -notmatch 'cli' }).Count) { throw 'Orca was opened again during the backup' }
  Say 'Installing'
  $installing = $true
  $setup = Start-Process $Installer -ArgumentList '/S' -PassThru
  if (-not $setup.WaitForExit(600000)) { throw 'The installer did not finish in 10 minutes' }
  if ($setup.ExitCode -ne 0) { throw "The installer ended with code $($setup.ExitCode)" }
} catch {
  Say "STOPPED: $_"
  if (-not $installing) { Say 'Nothing was installed. Starting the old Orca again.' }
  if ((Test-Path $install.Exe) -and -not (Get-Under $app).Count) { Start-Process $install.Exe }
  throw
}
$now = Get-Install
Say "Installed $($now.Version), updates from: $((Get-Content (Join-Path $now.Folder 'resources\app-update.yml') | Select-String '^(owner|repo):') -join ' ')"
if (-not (Get-Under $app).Count) { Start-Process $now.Exe }
Say 'Started Orca. Checking the phone page'
$ok = $false
for ($i = 0; $i -lt 45 -and -not $ok; $i++) {
  Start-Sleep -Seconds 2
  try { $ok = (Invoke-WebRequest 'http://127.0.0.1:6768/mobile-web' -UseBasicParsing -TimeoutSec 5).Content -match 'app\.webmanifest' } catch { }
}
$kept = @(Get-Under $daemonRoots | Where-Object { $_.ProcessId -in $service }).Count
Say "Phone page: $(if ($ok) { 'works' } else { 'no answer yet on port 6768' }). Terminal service processes kept: $kept of $($service.Count)"
Say "Backup: $backup"
