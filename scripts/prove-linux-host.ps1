# A Linux computer reached over SSH: OrcaVIP puts its server there and works on it. The Linux is this runner's WSL,
# with a real SSH server on another port, so nothing about the connection is special.
param([string]$VipInstaller)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-app.ps1"
. "$PSScriptRoot/belongings.ps1"
$VipInstaller = (Resolve-Path $VipInstaller).Path

Step 'A Linux computer with SSH'
$env:WSL_UTF8 = '1'
wsl.exe --update | Out-Host
wsl.exe --install -d Ubuntu-24.04 --no-launch | Out-Host
$key = "$env:USERPROFILE\.ssh\proof"
New-Item -ItemType Directory -Force (Split-Path $key) | Out-Null
ssh-keygen -q -t ed25519 -N '' -f $key | Out-Host
$public = Get-Content "$key.pub"
$setup = @"
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get update -q >/dev/null
apt-get install -qy openssh-server git >/dev/null
useradd -m -s /bin/bash proof
install -d -m 700 -o proof -g proof /home/proof/.ssh
echo '$public' > /home/proof/.ssh/authorized_keys
chown proof:proof /home/proof/.ssh/authorized_keys
chmod 600 /home/proof/.ssh/authorized_keys
mkdir -p /run/sshd
su proof -c 'git init -q ~/linux-project && git -C ~/linux-project -c user.name=ci -c user.email=ci@localhost commit -q --allow-empty -m start'
"@ -replace "`r", ''
[IO.File]::WriteAllText("$env:RUNNER_TEMP\linux.sh", $setup)
$inside = (wsl.exe -d Ubuntu-24.04 -u root wslpath -a ("$env:RUNNER_TEMP\linux.sh" -replace '\\', '/')).Trim()
wsl.exe -d Ubuntu-24.04 -u root bash $inside | Out-Host
Check ($LASTEXITCODE -eq 0) 'The Linux computer is set up'
$sshd = Start-Process wsl.exe -ArgumentList '-d', 'Ubuntu-24.04', '-u', 'root', '/usr/sbin/sshd', '-D', '-e', '-p', '2222' -PassThru -WindowStyle Hidden
Start-Sleep -Seconds 5
$address = '127.0.0.1'
$hello = ssh -i $key -p 2222 -o StrictHostKeyChecking=accept-new -o BatchMode=yes "proof@$address" 'uname -sm; ls ~' | Out-String
Check ($hello -match 'Linux') "It answers over SSH: $($hello -replace '\s+', ' ')"
if ($hello -notmatch 'Linux') { throw 'No Linux computer to connect to' }

Step 'OrcaVIP sets it up'
Install-App $VipInstaller
Start-App $OrcaVip -Seconds 20 | Out-Null
function Invoke-App([string]$Expression) { node "$PSScriptRoot/devtools.mjs" $OrcaVip.Debug $Expression }
$identity = $key -replace '\\', '/'
$id = Invoke-App "(await window.api.ssh.addTarget({ target: { label: 'Linux', host: '$address', port: 2222, username: 'proof', identityFile: '$identity', source: 'manual' } }).then((added) => (added.target ?? added).id))"
Check ($id -match '\w') "Added the host ($id)"
Invoke-App "(void window.api.ssh.connect({ targetId: $id }).catch(() => {}), true)" | Out-Null
$deadline = (Get-Date).AddMinutes(6); $last = ''
do {
  Start-Sleep -Seconds 5
  $state = Invoke-App "(({ status, error, remotePlatform, plainSsh, managedServer } = {}) => ({ status, error, remotePlatform, plainSsh, managedServer }))(await window.api.ssh.getState({ targetId: $id }) ?? {})"
  if ($state -ne $last) { Write-Host $state; $last = $state }
  $now = $state | ConvertFrom-Json
  # It counts as connected while the server is still on its way.
} until (($now.status -eq 'connected' -and $now.managedServer.kind -ne 'setting-up') -or $now.status -in 'error', 'auth-failed', 'reconnection-failed' -or (Get-Date) -gt $deadline)
Check ($now.status -eq 'connected' -and $now.managedServer.kind -eq 'managed' -and -not $now.plainSsh) 'Connected, with OrcaVIP''s own server set up on the Linux host'
$known = (Invoke-Cli $OrcaVip 'environment', 'list').result | ConvertTo-Json -Depth 12 -Compress
Check ($known -match 'Linux') 'The Linux host is one of its computers'
$server = ssh -i $key -p 2222 -o BatchMode=yes "proof@$address" "ps -eo args | grep '[o]rcad' ; ls -d ~/.orcavip*" | Out-String
Write-Host $server
Check ($server -match 'orcad' -and $server -match '\.orcavip') "OrcaVIP's own server runs on it"
Stop-Process $sshd -Force
Complete-Proof
