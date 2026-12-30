# Baixae - inicia o app neste PC. Na primeira vez, instala o que falta.
# Roda escondido, sem janela. Para desligar: parar.bat
# So publica na internet (Tailscale) se existir o arquivo publicar.txt nesta pasta.
# Senha opcional: escreva uma em senha.txt (nao vai para o GitHub) e abra de novo.
# Sem o arquivo, ou com ele vazio, o site fica aberto para qualquer pessoa.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$port = 8080

if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) {
  Write-Host "O Baixae ja esta aberto. Para reiniciar, abra antes o parar.bat." -ForegroundColor Yellow
  exit 0
}

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Host "Falta instalar o Node.js. Baixe a versao LTS em https://nodejs.org, instale e abra o start.bat de novo." -ForegroundColor Red
  exit 1
}
$nodeVersion = (& node -v).TrimStart('v')
if ([version]$nodeVersion -lt [version]'22.22.0') {
  Write-Host "Seu Node.js ($nodeVersion) e antigo. Instale a versao LTS de https://nodejs.org e abra o start.bat de novo." -ForegroundColor Red
  exit 1
}

# O npm so grava este arquivo no fim: se faltar, a instalacao nao foi feita ou parou no meio.
if (-not (Test-Path "$PSScriptRoot\node_modules\.package-lock.json")) {
  Write-Host "Primeira vez: instalando o Baixae. Pode levar alguns minutos..." -ForegroundColor Cyan
  npm ci
  if ($LASTEXITCODE -ne 0) {
    Write-Host "A instalacao falhou. Confira a internet e abra o start.bat de novo." -ForegroundColor Red
    exit 1
  }
}

$senhaFile = "$PSScriptRoot\senha.txt"
$senha = ''
if (Test-Path $senhaFile) { $senha = [IO.File]::ReadAllText($senhaFile).Trim() }

# O YouTube muda sempre e quebra versoes antigas do yt-dlp (erro 403): atualiza a cada inicio.
$ytdlp = "$PSScriptRoot\node_modules\youtube-dl-exec\bin\yt-dlp.exe"
if (Test-Path $ytdlp) {
  Write-Host "Atualizando o yt-dlp..." -ForegroundColor Cyan
  & $ytdlp -U
}

Write-Host "[1/3] Preparando o Baixae..." -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) {
  Write-Host "O preparo falhou. Veja a mensagem acima." -ForegroundColor Red
  exit 1
}

Write-Host "[2/3] Iniciando o servidor (escondido)..." -ForegroundColor Cyan
$env:PORT = $port
$env:HOST = '127.0.0.1' # so o tunel e este PC alcancam o servidor
$env:BAIXAE_SENHA = $senha
$env:BAIXAE_LOG = "$env:LOCALAPPDATA\Baixae\servidor.log"
New-Item -ItemType Directory -Force (Split-Path $env:BAIXAE_LOG) | Out-Null
Set-Content $env:BAIXAE_LOG "Iniciado em $(Get-Date)"
Start-Process -WindowStyle Hidden powershell -ArgumentList @(
  '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSScriptRoot\servidor.ps1`""
)
for ($i = 0; $i -lt 40; $i++) {
  if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) { break }
  Start-Sleep -Milliseconds 500
}
if ($i -eq 40) {
  Write-Host "O servidor nao abriu. Veja o motivo em $env:BAIXAE_LOG" -ForegroundColor Red
  exit 1
}

$publicar = Test-Path "$PSScriptRoot\publicar.txt"
if ($publicar) {
  Write-Host "[3/3] Publicando na internet pelo Tailscale..." -ForegroundColor Cyan
  $ts = 'C:\Program Files\Tailscale\tailscale.exe'
  if (Test-Path $ts) {
    & $ts funnel --bg --yes $port
    if ($LASTEXITCODE -ne 0) { Write-Host "O Tailscale falhou: so funciona neste PC por enquanto." -ForegroundColor Red }
  } else {
    Write-Host "Tailscale nao instalado: so funciona neste PC. (winget install Tailscale.Tailscale)" -ForegroundColor Red
  }
} else {
  Write-Host "[3/3] Abrindo so neste PC..." -ForegroundColor Cyan
}

Write-Host ""
Write-Host "Pronto! Abra: http://localhost:$port" -ForegroundColor Green
if ($senha) { Write-Host "Senha: $senha" }
elseif ($publicar) { Write-Host "Sem senha: qualquer pessoa com o link publico pode usar." }
Write-Host "Pode fechar esta janela. Para desligar o Baixae, abra o parar.bat."
Start-Process "http://localhost:$port"
