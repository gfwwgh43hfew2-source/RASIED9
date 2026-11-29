# Stops the hidden bridge and removes it from Windows startup.
$startup = [Environment]::GetFolderPath('Startup')
Remove-Item (Join-Path $startup 'Hikvision Bridge.lnk') -ErrorAction SilentlyContinue
Remove-Item (Join-Path $startup 'hikvision_bridge_start.bat') -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process |
  Where-Object { $_.CommandLine -match 'bridge_runner\.pyw|hikvision_bridge\.py|start_bridge\.bat' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Write-Host 'Bridge stopped and removed from startup.'
