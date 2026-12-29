# Baixaê — inicia o app no seu PC e abre um túnel público gratuito (Cloudflare).
# A URL pública (https://...trycloudflare.com) aparece no final.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# O YouTube muda sempre e quebra versoes antigas do yt-dlp (erro 403): atualiza a cada inicio.
$ytdlp = "$PSScriptRoot\node_modules\youtube-dl-exec\bin\yt-dlp.exe"
if (Test-Path $ytdlp) {
  Write-Host "Atualizando o yt-dlp..." -ForegroundColor Cyan
  & $ytdlp -U
}

Write-Host "[1/3] Gerando o build de producao..." -ForegroundColor Cyan
npm run build

Write-Host "[2/3] Iniciando o servidor na porta 8080 (janela minimizada)..." -ForegroundColor Cyan
Start-Process -WindowStyle Minimized powershell -ArgumentList @(
  '-NoExit', '-Command',
  "`$env:PORT=8080; node `"$PSScriptRoot\.output\server\index.mjs`""
)
Start-Sleep -Seconds 3

$cf = @(
  "C:\Program Files (x86)\cloudflared\cloudflared.exe",
  "C:\Program Files\cloudflared\cloudflared.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $cf) {
  Write-Host "cloudflared nao encontrado. Instale com:  winget install Cloudflare.cloudflared" -ForegroundColor Red
  exit 1
}

Write-Host "[3/3] Abrindo o tunel publico. Copie a URL https://...trycloudflare.com que aparece abaixo:" -ForegroundColor Green
Write-Host "(Para parar tudo: feche esta janela e a janela minimizada do servidor.)" -ForegroundColor DarkGray
& $cf tunnel --url http://localhost:8080
