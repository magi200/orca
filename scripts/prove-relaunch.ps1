# The installer's relaunch by itself: when the start with administrator rights fails, the normal one must follow.
param([string]$MakeNsis, [string]$StdUtils, [string]$Plugins, [string]$Relaunch, [string]$Work)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/belongings.ps1"
New-Item -ItemType Directory -Force $Work | Out-Null
$Work = (Resolve-Path $Work).Path
& $MakeNsis /V2 "/DOUT=$Work\relaunch.exe" "/DPLUGINS=$Plugins" "/DSTDUTILS=$StdUtils" "/DRELAUNCH=$Relaunch" "$PSScriptRoot\relaunch-proof.nsi" | Out-Host
if ($LASTEXITCODE) { throw 'The relaunch proof did not compile' }
Set-Content "$Work\normal.cmd" "@echo normal %*> `"$Work\started.txt`"" -Encoding ascii
function Test-Relaunch([string]$When, [string[]]$Arguments, [int]$Exit, [string]$Expected) {
  Remove-Item "$Work\started.txt" -ErrorAction SilentlyContinue
  $run = Start-Process "$Work\relaunch.exe" -ArgumentList (@('/S') + $Arguments) -PassThru -Wait
  for ($i = 0; $i -lt 40 -and -not (Test-Path "$Work\started.txt") -and $Expected; $i++) { Start-Sleep -Milliseconds 250 }
  Start-Sleep -Seconds 1
  $started = if (Test-Path "$Work\started.txt") { (Get-Content -Raw "$Work\started.txt").Trim() } else { '' }
  Check ($run.ExitCode -eq $Exit -and $started -eq $Expected) "$When`: started '$started', exit $($run.ExitCode)"
}
Step 'The relaunch when the start with rights fails'
Remove-Item "$Work\app.exe" -ErrorAction SilentlyContinue
Test-Relaunch 'The program cannot be started directly' '--orca-keep-administrator' 0 'normal --updated'
Set-Content "$Work\app.exe" 'not a program'
Test-Relaunch 'The program is damaged' '--orca-keep-administrator' 0 'normal --updated'
Test-Relaunch 'Without the option nothing is started here' '--other' 3 ''
# A program that starts must start once: the normal start may not follow it.
Add-Type -TypeDefinition "class P { static void Main(string[] a) { System.IO.File.AppendAllText(@`"$Work\started.txt`", `"direct `" + string.Join(`" `", a)); } }" -OutputAssembly "$Work\direct.exe" -OutputType ConsoleApplication
Copy-Item "$Work\direct.exe" "$Work\app.exe" -Force
Test-Relaunch 'The program starts' '--orca-keep-administrator' 0 'direct --updated'
Complete-Proof
