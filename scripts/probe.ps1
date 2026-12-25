. "$PSScriptRoot/rights.ps1"
"me $([Environment]::UserName) $([Rights]::Of($PID)) session $((Get-Process -Id $PID).SessionId) profile $env:USERPROFILE appdata $env:APPDATA"
Get-Process explorer -ErrorAction SilentlyContinue | ForEach-Object { "explorer $($_.Id) $([Rights]::Of($_.Id))" }
$from = Get-Date
$desktop = Get-Desktop
"desktop after $([int]((Get-Date) - $from).TotalSeconds) s"
Set-Content "$env:RUNNER_TEMP\pipe.ps1" '$c = [IO.Pipes.NamedPipeClientStream]::new(".", "probe"); try { $c.Connect(3000); "connected" } catch { $_.Exception.Message } | Set-Content "$env:PUBLIC\pipe.txt"'
if ($desktop) {
  $desktop.ShellExecute("$env:windir\System32\notepad.exe"); Start-Sleep 3
  Get-Process notepad -ErrorAction SilentlyContinue | ForEach-Object { "notepad through the shell $([Rights]::Of($_.Id))" }
  Start-Job { $s = [IO.Pipes.NamedPipeServerStream]::new('probe'); $s.WaitForConnection(); Start-Sleep 5 } | Out-Null
  Start-Sleep 4
  $desktop.ShellExecute((Get-Process -Id $PID).Path, "-NoProfile -File `"$env:RUNNER_TEMP\pipe.ps1`"")
  Start-Sleep 8
  "normal program to an administrator's pipe: $(Get-Content "$env:PUBLIC\pipe.txt")"
}
"node $(node --version) consent: $((Get-ItemProperty HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System).ConsentPromptBehaviorAdmin)"
