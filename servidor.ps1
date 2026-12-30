# Mantem o Baixae no ar: se o servidor cair, abre de novo. Quem chama e o start.ps1.
Set-Location $PSScriptRoot
while ($true) {
  cmd /c 'node .output\server\index.mjs >> "%BAIXAE_LOG%" 2>&1'
  Add-Content $env:BAIXAE_LOG "Caiu em $(Get-Date); abrindo de novo."
  Start-Sleep -Seconds 3
}
