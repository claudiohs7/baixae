# Baixaê

Baixe vídeos, músicas e playlists do YouTube no seu próprio computador. Também aceita links do
Spotify: o Baixaê procura o clipe de cada música no YouTube e baixa o vídeo.

Tudo roda no seu PC. Não tem cadastro, mensalidade nem propaganda.

**Neste guia:** [Instalar](#1-instalar-windows) ·
[Usar](#2-usar) ·
[Qual formato escolher](#3-qual-formato-escolher) ·
[Desligar e abrir de novo](#4-desligar-e-abrir-de-novo) ·
[Atualizar](#5-atualizar) ·
[Problemas comuns](#6-problemas-comuns) ·
[Usar no celular ou com amigos](#7-usar-no-celular-ou-com-amigos-opcional) ·
[Desinstalar](#8-desinstalar) ·
[Mac e Linux](#mac-e-linux) ·
[Para desenvolvedores](#para-desenvolvedores)

## O que ele faz

- Baixa vídeo em **MP4**, na qualidade que o YouTube oferecer
- Converte para **AVI**, para som automotivo e DVD que não tocam MP4
- Baixa só o áudio, em **MP3** ou **M4A**
- Abre **playlists** inteiras e deixa escolher quais músicas baixar
- Lê **música, álbum e playlist do Spotify** e acha o clipe mais visto de cada música
- Toca a música **antes de baixar**
- Faz até **3 downloads ao mesmo tempo**; os outros esperam na fila

## 1. Instalar (Windows)

### O que você precisa

- Windows 10 ou 11 de 64 bits
- Internet
- Cerca de 1 GB livre no disco, mais o espaço dos vídeos que for baixar

### Passo 1: instale o Node.js

1. Abra <https://nodejs.org>.
2. Baixe a versão **LTS** para Windows. O Baixaê precisa da versão **22.22 ou mais nova**.
3. Abra o arquivo baixado e clique em **Next** até o fim. Não precisa mudar nenhuma opção.

### Passo 2: baixe o Baixaê

1. No alto desta página, clique no botão verde **Code** e depois em **Download ZIP**.
2. Abra a pasta Downloads, clique com o botão direito no ZIP e escolha **Extrair tudo**.
3. Mova a pasta extraída para um lugar simples, como `C:\Baixae`. Evite pastas do OneDrive, porque
   ele tentaria enviar milhares de arquivos para a nuvem.

> Não abra o `start.bat` de dentro do ZIP. Ele só funciona depois de extrair.

Se você usa o Git, pode trocar este passo por:

```bash
git clone https://github.com/claudiohs7/baixae.git
```

### Passo 3: abra o Baixaê

1. Entre na pasta e dê dois cliques em **`start.bat`**.
2. Se o Windows mostrar "O Windows protegeu o computador", clique em **Mais informações** e em
   **Executar assim mesmo**. Isso aparece porque o arquivo veio da internet.
3. Espere. **Na primeira vez pode levar alguns minutos**, porque ele baixa tudo o que precisa.
4. Quando aparecer **Pronto!**, o navegador abre sozinho em <http://localhost:8080>.

Pode fechar a janela preta: o Baixaê continua ligado, escondido.

## 2. Usar

### Baixar um vídeo

1. Copie o link do vídeo no YouTube.
2. Cole no Baixaê e clique em **Analisar**.
3. Clique na qualidade que você quer. O tamanho aproximado aparece ao lado.

O arquivo vai para a pasta **Downloads** do navegador, como qualquer outro.

### Baixar uma playlist do YouTube

1. Abra a **página da playlist**. O link dela tem `youtube.com/playlist?list=`.
2. Cole no Baixaê e clique em **Analisar**.
3. Marque as músicas que quer, ou use **Marcar tudo**.
4. Escolha o formato e clique em **Baixar selecionados**.

Para baixar uma música só, use o botão de download ao lado dela.

> Um link que começa com `youtube.com/watch` abre só aquele vídeo, mesmo que ele faça parte de uma
> playlist.

Na primeira vez, o navegador pode perguntar se o site pode baixar **vários arquivos**. Clique em
**Permitir**.

### Usar um link do Spotify

1. No Spotify, abra **Compartilhar** e copie o link da música, do álbum ou da playlist.
2. Cole no Baixaê e clique em **Analisar**.
3. Espere a busca terminar. Ele mostra quantas músicas já achou no YouTube.
4. Aperte o play para conferir o vídeo escolhido e baixe.

Bom saber:

- O arquivo vem do **YouTube**. Do Spotify, ele usa só o nome, o artista e a duração.
- A playlist precisa ser **pública**.
- O Spotify mostra só as **100 primeiras músicas** de cada lista.
- **Sem clipe, só a capa** quer dizer que o YouTube só tem a música com imagem parada.
- A escolha é automática e pode errar. Por isso vale ouvir antes.

### Ouvir antes de baixar

Aperte o play ao lado da música. No player dá para pausar, avançar ou voltar 10 segundos e passar
para a próxima.

### Se fechar ou recarregar a página

O link, a lista e as músicas marcadas ficam salvos no navegador. Já os downloads em andamento
precisam que a página continue aberta.

## 3. Qual formato escolher

| Onde vai usar | Formato |
| --- | --- |
| Celular, PC ou TV nova | MP4 720p ou 1080p |
| Som automotivo ou DVD | AVI 480p |
| Som ou DVD que trava em 480p | AVI 360p ou 240p |
| Só ouvir, em qualquer aparelho | MP3 |
| Só ouvir, com arquivo menor | M4A |

- O AVI demora mais, porque o seu PC precisa converter o vídeo.
- Antes de encher o pen drive, **teste uma música** no aparelho.
- Muitos sons automotivos só leem pen drive formatado em **FAT32**. Formatar apaga tudo o que está
  nele.

## 4. Desligar e abrir de novo

- **Desligar:** dois cliques em **`parar.bat`**. Os downloads em andamento são cancelados.
- **Abrir de novo:** dois cliques em **`start.bat`**. A partir da segunda vez é bem mais rápido.

O Baixaê não abre junto com o Windows. Depois de reiniciar o PC, abra o `start.bat` outra vez.

## 5. Atualizar

**O programa que baixa do YouTube (yt-dlp)** se atualiza sozinho toda vez que você abre o
`start.bat`. Se os downloads começarem a falhar, abra o `parar.bat` e depois o `start.bat`. Isso
costuma resolver.

**O Baixaê:**

1. Abra o `parar.bat`.
2. Baixe o ZIP de novo e extraia em uma **pasta nova**.
3. Abra o `start.bat` da pasta nova e apague a antiga.

Com o Git, rode na pasta do projeto, com o Baixaê desligado:

```bash
git pull
npm ci
```

## 6. Problemas comuns

| O que aparece | O que fazer |
| --- | --- |
| **Falta instalar o Node.js** | Faça o [passo 1](#passo-1-instale-o-nodejs). Se já instalou, reinicie o PC. |
| **Seu Node.js é antigo** | Instale a versão LTS de <https://nodejs.org> por cima. |
| **A instalação falhou** | Confira a internet e abra o `start.bat` de novo. Se continuar, apague a pasta `node_modules` e tente outra vez. |
| **O preparo falhou** | Apague a pasta `node_modules` e abra o `start.bat` de novo. |
| **O Baixaê já está aberto**, mas o site não abre | Abra o `parar.bat` e depois o `start.bat`. Se continuar, outro programa está usando a porta 8080: feche-o ou reinicie o PC. |
| **O Baixaê está desligado ou reiniciando** | Abra o `start.bat`. |
| **Falha ao baixar. Tente outra qualidade** | Teste outra qualidade. Se todas falharem, abra o `parar.bat` e depois o `start.bat`, para atualizar o yt-dlp. |
| **Não consegui ler esse vídeo** | O vídeo pode ser privado, ter restrição de idade ou ter sido removido. Teste outro link. |
| **Não consegui ler essa playlist** | Ela precisa ser pública ou não listada. "Assistir mais tarde" e "Vídeos marcados com Gostei" não funcionam. |
| **Não consegui ler esse link do Spotify** | A playlist precisa ser pública. |
| O YouTube pede para confirmar que você não é um robô | Espere algumas horas. Se usa VPN, desligue. |
| O antivírus bloqueou `yt-dlp.exe` ou `ffmpeg.exe` | São os programas que baixam e convertem. Confira no antivírus se o arquivo está dentro da pasta do Baixaê antes de liberar. |
| O som não toca o arquivo | Baixe em AVI 480p. Se travar, tente 360p ou 240p. |

**Ainda com erro?** O registro do que aconteceu fica em `%LOCALAPPDATA%\Baixae\servidor.log`. Para
abrir, aperte <kbd>Windows</kbd> + <kbd>R</kbd>, cole esse caminho e aperte <kbd>Enter</kbd>.

## 7. Usar no celular ou com amigos (opcional)

Do jeito que vem, o Baixaê funciona **só no PC onde está instalado**. Para usar de fora, dá para
publicar um link gratuito com o [Tailscale](https://tailscale.com):

1. Instale o Tailscale e entre com a sua conta.
2. Na pasta do Baixaê, crie um arquivo de texto vazio chamado `publicar.txt`.
3. Para pedir senha, crie também um `senha.txt` com a senha dentro.
4. Abra o `parar.bat` e depois o `start.bat`. O endereço que termina em `.ts.net` aparece na janela.

Na primeira vez, o Tailscale pode mostrar um link para você liberar o **Funnel** na sua conta.

> **Atenção:** sem o `senha.txt`, qualquer pessoa com o link consegue usar o seu PC para baixar. O
> link só funciona com o PC ligado e acordado.

Para voltar a usar só no seu PC, apague o `publicar.txt` e rode no PowerShell:

```powershell
& 'C:\Program Files\Tailscale\tailscale.exe' funnel reset
```

## 8. Desinstalar

1. Abra o `parar.bat`.
2. Apague a pasta do Baixaê.
3. Apague também a pasta `%LOCALAPPDATA%\Baixae`, onde fica o registro.
4. Se não usa o Node.js para mais nada, remova em **Configurações > Aplicativos**.

## Mac e Linux

Os arquivos `.bat` são só para Windows, e o Baixaê **não foi testado** no Mac nem no Linux. Para
tentar, você precisa do Node.js 22.22 ou mais novo e do Python 3.11 ou mais novo:

```bash
git clone https://github.com/claudiohs7/baixae.git
cd baixae
npm ci
npm run build
HOST=127.0.0.1 PORT=8080 npm start
```

Depois abra <http://localhost:8080>. Para desligar, aperte <kbd>Ctrl</kbd> + <kbd>C</kbd>.

## Para desenvolvedores

Feito com TanStack Start (React 19), Vite, Nitro e Tailwind CSS. O download usa
[yt-dlp](https://github.com/yt-dlp/yt-dlp) e a conversão usa [FFmpeg](https://ffmpeg.org). Os dois
são baixados pelo `npm ci`.

```bash
npm ci          # instala
npm run dev     # desenvolvimento, em http://localhost:3001
npm test        # testes
npm run build   # gera a versão final em .output/
npm start       # roda a versão final
```

| Arquivo | O que faz |
| --- | --- |
| `src/routes/index.tsx` | Tela principal |
| `src/routes/api/` | Início, progresso e entrega dos downloads |
| `src/lib/downloader.ts` | Lê vídeos e playlists e busca clipes |
| `src/lib/jobs.ts` | Baixa e converte |
| `src/lib/spotify.ts` | Regras para escolher o clipe certo |
| `src/lib/auth.ts` | Senha opcional |
| `start.ps1`, `servidor.ps1`, `parar.ps1` | Abrir, manter ligado e desligar no Windows |

Variáveis de ambiente, todas opcionais:

| Variável | Para que serve |
| --- | --- |
| `PORT`, `HOST` | Porta e endereço do servidor. O `start.bat` usa sempre `8080` e `127.0.0.1` |
| `BAIXAE_SENHA` | Senha de acesso. O `start.bat` usa o conteúdo do `senha.txt` |
| `YT_DLP_PATH`, `FFMPEG_PATH` | Usar outra instalação do yt-dlp ou do FFmpeg |
| `YT_DLP_COOKIES` | Caminho de um arquivo de cookies do YouTube |
| `YT_DLP_PROXY` | Proxy para o yt-dlp |
| `YT_DLP_PLAYER_CLIENT` | Força um cliente do YouTube no yt-dlp |

O arquivo de cookies dá acesso à sua conta do Google. **Nunca envie esse arquivo para o GitHub.**

Para hospedar em servidor, veja o [DEPLOY.md](DEPLOY.md). O YouTube costuma bloquear servidores.

## Aviso

Use apenas para conteúdo próprio, com permissão ou licença que permita o download. Respeite os
direitos autorais e os termos do YouTube e do Spotify.
