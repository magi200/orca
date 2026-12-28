# Run only on an ephemeral hosted Windows runner. Never export the Security log.
param([ValidateSet('start','report')][string]$Phase)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:PROOF_RUNNER -ne 'github-hosted') { throw 'Hosted runner only' }
$root = "$env:LOCALAPPDATA\Programs"
$stamp = "$env:RUNNER_TEMP\audit-start.txt"
if ($Phase -eq 'start') {
  New-Item -Type Directory -Force $root | Out-Null
  if ((Get-WinEvent -ListLog Security).MaximumSizeInBytes -lt 1GB) {
    wevtutil sl Security /ms:1073741824
    if ($LASTEXITCODE) { throw 'Security log capacity' }
  }
  $policy = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Policies\System\Audit'
  if (!(Test-Path $policy)) { New-Item -Path $policy -Force | Out-Null }
  New-ItemProperty $policy -Name ProcessCreationIncludeCmdLine_Enabled -PropertyType DWord -Value 1 -Force | Out-Null
  foreach ($kind in 'File System','Process Creation') {
    auditpol /set "/subcategory:$kind" /success:enable
    if ($LASTEXITCODE) { throw "Cannot audit $kind" }
  }
  $acl = Get-Acl -LiteralPath $root -Audit
  $everyone = [System.Security.Principal.SecurityIdentifier]::new('S-1-1-0')
  $rule = [System.Security.AccessControl.FileSystemAuditRule]::new(
    $everyone, 'WriteData,AppendData,Delete', 'ContainerInherit,ObjectInherit', 'None', 'Success')
  $acl.AddAuditRule($rule)
  Set-Acl -LiteralPath $root -AclObject $acl
  [DateTime]::UtcNow.ToString('o') | Set-Content $stamp
  $probe = Join-Path $root 'proof-write-test.tmp'
  Set-Content $probe 'marker'
  Remove-Item -LiteralPath $probe
  return
}

$since = [DateTime]::Parse((Get-Content $stamp))
$out = New-Item -Type Directory -Force "$env:RUNNER_TEMP\install-record"
$escaped = [regex]::Escape($root)
function Format-PathForReport([string]$Path) {
  $Path.Replace($env:USERPROFILE, '%PROFILE%').Replace($env:GITHUB_WORKSPACE, '%WORKSPACE%').Replace($env:RUNNER_TEMP, '%TEMP%')
}
function Format-Launch([string]$Line) {
  # Keep the app's launch and debugger flags, never pairing URIs or arbitrary arguments.
  if ($Line -match '^"?[A-Za-z]:\\[\w .()\\-]*\\Orca(VIP)?\.exe"?(\s+--remote-debugging-port=\d+)?\s*$' -and $Line -notmatch '://') {
    return Format-PathForReport $Line
  }
  if (!$Line) { return '[missing]' }
  return '[arguments withheld]'
}
$started = @{}
$events = @{LogName='Security'; Id=4688,4663; StartTime=$since}
$counts = @{}
$probeSeen = $false
Get-WinEvent -FilterHashtable $events -Oldest | ForEach-Object {
  $e = $_
  $v = $e.Properties
  if ($e.Id -eq 4688) {
    $started[[string]$v[4].Value] = @{time=$e.TimeCreated; image=$v[5].Value; command=(Format-Launch $v[8].Value)}
  } else {
    $path = [string]$v[6].Value
    if ($path -eq "$root\proof-write-test.tmp") { $probeSeen = $true }
    if ($path -match "^$escaped\\(OrcaVIP|Orca)\\") {
      $product = $Matches[1]
      $counts[$product] = 1 + $counts[$product]
      $processId = [string]$v[10].Value
      $process = $started[$processId]
      $image = [string]$v[11].Value
      $line = if ($process -and $image -eq $process.image) { $process.command } else { '[unmatched]' }
      $entry = [pscustomobject]@{
        utc=$e.TimeCreated.ToUniversalTime().ToString('o')
        record=$e.RecordId
        product=$product
        path=(Format-PathForReport $path)
        access=[int]$v[9].Value
        pid=$processId
        image=(Format-PathForReport $image)
        startUtc=$(if ($process) { $process.time.ToUniversalTime().ToString('o') })
        launch=$line
      }
      if ($path -match '\\(9a4049c2(\.[^\\]+)?|foreign-probe\.tmp)$') {
        Write-Host ($entry | ConvertTo-Json -Compress)
      }
      $entry
    }
  }
} | Export-Csv -NoTypeInformation "$out\writes.csv"
Write-Host "Proof marker recorded: $probeSeen. Events per installation: $($counts | ConvertTo-Json -Compress)"
if (!$probeSeen -or !$counts.Orca -or !$counts.OrcaVIP) { throw 'Missing audit records' }
