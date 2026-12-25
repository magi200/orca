# Whether the open bot is marked in the sidebar of the installed app: a bot's chat, a group chat, and no mark on other pages.
param([string]$VipInstaller)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-app.ps1"
. "$PSScriptRoot/belongings.ps1"
$VipInstaller = (Resolve-Path $VipInstaller).Path
$shots = (New-Item -ItemType Directory -Force "$env:RUNNER_TEMP\shots").FullName
function Invoke-App([string]$Expression) { node "$PSScriptRoot/devtools.mjs" $OrcaVip.Debug $Expression }

Step 'OrcaVIP with two bots and a group'
New-Item -ItemType Directory -Force "$env:USERPROFILE\.claude" | Out-Null
Set-Content "$env:USERPROFILE\.claude.json" '{"hasCompletedOnboarding":true,"customApiKeyResponses":{"approved":["not-a-real-key"],"rejected":[]}}'
Set-Content "$env:USERPROFILE\.claude\settings.json" '{"env":{"ANTHROPIC_BASE_URL":"http://127.0.0.1:8787","ANTHROPIC_API_KEY":"not-a-real-key"}}'
Start-Process node -ArgumentList "$PSScriptRoot/fake-claude-api.mjs", 'plain' -RedirectStandardOutput "$env:RUNNER_TEMP\api.txt" -WindowStyle Hidden
Install-App $VipInstaller
Assert-App $OrcaVip (Get-InstallerVersion $VipInstaller)
Start-App $OrcaVip -Seconds 20 | Out-Null
$made = Invoke-App @"
await (async () => {
  const call = async (method, params) => { const reply = await window.api.runtime.call({ method, params }); if (!reply.ok) throw new Error(method + ': ' + reply.error.message); return reply.result }
  const ids = []
  for (const name of ['Ada', 'Bea']) ids.push((await call('bots.create', { name, agent: 'claude' })).bot.id)
  const { group } = await call('bots.groups.create', { name: 'Team', botIds: ids })
  return { bots: ids.length, group: group.name }
})()
"@
Check ($made -eq '{"bots":2,"group":"Team"}') "Made the bots Ada and Bea and the group Team ($made)"
Invoke-App '(await window.api.onboarding.update({ closedAt: Date.now(), outcome: "dismissed" }), setTimeout(() => location.reload(), 200), true)' | Out-Null
Start-Sleep -Seconds 10

Step 'The mark'
node "$PSScriptRoot/bot-marks.mjs" $OrcaVip.Debug $shots | Out-Host
Check ($LASTEXITCODE -eq 0) 'Exactly the open bot or group is marked'
Stop-App $OrcaVip
Complete-Proof
