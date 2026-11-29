# Installs the Hikvision bridge as a hidden background app that starts with Windows.
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

$cfg = Join-Path $here 'bridge_config.json'
if (-not (Test-Path $cfg)) {
  Copy-Item (Join-Path $here 'bridge_config.example.json') $cfg
  Write-Host 'bridge_config.json was missing. A copy of the example was created and opened in Notepad.'
  Write-Host 'Fill in the real values, save, then run install_autostart.bat again.'
  Start-Process notepad $cfg
  exit 1
}

$py = (Get-Command python -ErrorAction SilentlyContinue).Source
if (-not $py) { Write-Host 'Python was not found. Install Python 3 and tick "Add python.exe to PATH", then run this again.'; exit 1 }
$exeDir = (& $py -c "import sys,os;print(os.path.dirname(sys.executable))").Trim()
$pyw = Join-Path $exeDir 'pythonw.exe'
if (-not (Test-Path $pyw)) { Write-Host "pythonw.exe was not found next to $py"; exit 1 }

Write-Host 'Checking the requests library...'
& $py -m pip install requests --quiet

# stop any older copy (console window version or previous hidden copy)
Get-CimInstance Win32_Process |
  Where-Object { $_.CommandLine -match 'bridge_runner\.pyw|hikvision_bridge\.py|start_bridge\.bat' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

# remove the old startup file of the previous installer
$startup = [Environment]::GetFolderPath('Startup')
Remove-Item (Join-Path $startup 'hikvision_bridge_start.bat') -ErrorAction SilentlyContinue

# startup shortcut -> hidden runner
$runner = Join-Path $here 'bridge_runner.pyw'
$ws = New-Object -ComObject WScript.Shell
$lnk = $ws.CreateShortcut((Join-Path $startup 'Hikvision Bridge.lnk'))
$lnk.TargetPath = $pyw
$lnk.Arguments = '"' + $runner + '"'
$lnk.WorkingDirectory = $here
$lnk.WindowStyle = 7
$lnk.Save()

# start it now, hidden
Start-Process -FilePath $pyw -ArgumentList ('"' + $runner + '"') -WorkingDirectory $here -WindowStyle Hidden
Write-Host 'Started. Waiting for the bridge...'
Start-Sleep -Seconds 6
try {
  $st = Invoke-RestMethod -Uri 'http://127.0.0.1:8765/status' -TimeoutSec 5
  Write-Host ('Bridge is running. Device connected: ' + $st.ok + ' | Cloud upload: ' + $st.cloud_ok + ' (' + $st.cloud_msg + ')')
} catch {
  Write-Host 'The bridge did not answer yet. Check bridge.log in this folder.'
}
Write-Host ''
Write-Host 'Done. The bridge now starts automatically when you sign in to Windows, with no window.'
