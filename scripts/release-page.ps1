# A stand-in for the release page that installed apps ask, on a throwaway runner. Needs windows-app.ps1.
function Initialize-ReleasePage {
  $certificate = New-SelfSignedCertificate -DnsName github.com -CertStoreLocation Cert:\LocalMachine\My
  Export-PfxCertificate -Cert $certificate -FilePath "$env:RUNNER_TEMP\page.pfx" -Password (ConvertTo-SecureString 'proof' -AsPlainText -Force) | Out-Null
  Export-Certificate -Cert $certificate -FilePath "$env:RUNNER_TEMP\page.cer" | Out-Null
  Import-Certificate "$env:RUNNER_TEMP\page.cer" -CertStoreLocation Cert:\LocalMachine\Root | Out-Null
  Add-Content "$env:SystemRoot\System32\drivers\etc\hosts" "`n127.0.0.1 github.com"
  ipconfig /flushdns | Out-Null
}
function Start-ReleasePage([string]$AssetName, [string]$Installer, [string]$Version) {
  $log = "$env:RUNNER_TEMP\page-$AssetName.txt"
  $page = Start-Process node -ArgumentList "$PSScriptRoot/fake-release-page.mjs", $env:GITHUB_REPOSITORY, $Version, $Installer, $AssetName, "$env:RUNNER_TEMP\page.pfx", 'proof' -RedirectStandardOutput $log -PassThru -WindowStyle Hidden
  Start-Sleep -Seconds 4
  if ($page.HasExited) { throw 'The stand-in release page did not start' }
  $page
}
# Lets the running OrcaVIP find, download and install the offered version, and waits until it has started again.
function Update-OrcaVip([string]$Version) {
  $planted = "$((Get-AppExe $OrcaVip).DirectoryName)\resources\old-install.txt"
  Set-Content $planted 'an installer replaces this folder'
  $asked = Get-Date
  node "$PSScriptRoot/drive-update.mjs" $Version | Out-Host
  if ($LASTEXITCODE) { Get-Content "$env:RUNNER_TEMP\page-orcavip-windows-setup.exe.txt" -ErrorAction SilentlyContinue | Out-Host; throw 'The update did not install' }
  $deadline = (Get-Date).AddMinutes(6)
  do {
    Start-Sleep -Seconds 5
    $restarted = @(Get-AppProcesses $OrcaVip | Where-Object { $_.StartTime -gt $asked.AddSeconds(5) })
    $installing = @(Get-Process | Where-Object { $_.Path -like '*orcavip-updater*' -or $_.Path -like '*orcavip-windows-setup*' })
  } until (($restarted -and -not $installing) -or (Get-Date) -gt $deadline)
  Start-Sleep -Seconds 20
  if (Test-Path $planted) { throw 'The installer never replaced the program folder' }
  if (-not $restarted) { throw 'OrcaVIP did not start again after its update' }
}
