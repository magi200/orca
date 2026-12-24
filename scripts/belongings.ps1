# What one app owns on this PC, and whether another app's install changed any of it. Needs windows-app.ps1.
$problems = [System.Collections.Generic.List[string]]::new()
function Step([string]$Text) { Write-Host "`n=== $Text" }
function Check([bool]$Good, [string]$Text) {
  Write-Host "$(if ($Good) { 'OK  ' } else { 'FAIL' }) $Text"
  if (-not $Good) { $problems.Add($Text) }
}
function Complete-Proof {
  if ($problems) { Write-Host "`n$($problems.Count) failed:"; $problems | ForEach-Object { Write-Host "::error::$_" }; exit 1 }
  Write-Host "`nAll good."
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
      # The other app's own entry in the list of installed apps, when that app was there before.
      $entry = @(Get-AppInstalls $(if ($other -eq 'orca') { $OfficialOrca } else { $OrcaVip })).PSChildName
      $changed = @($changed | Where-Object { -not ($entry -and $_ -like "*\Uninstall\$entry|*") })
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
