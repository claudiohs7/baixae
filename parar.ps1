# Encerra o Baixae (o servidor escondido e os downloads em andamento).
$servidor = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
  Where-Object { $_.CommandLine -like "*$PSScriptRoot\servidor.ps1*" }
if (-not $servidor) {
  Write-Host "O Baixae ja estava parado." -ForegroundColor Yellow
  exit 0
}
$servidor | ForEach-Object { taskkill /PID $_.ProcessId /T /F | Out-Null }
Write-Host "Baixae parado. Para voltar, abra o start.bat." -ForegroundColor Green
