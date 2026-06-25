# Deploy do Baixaê no Render (grátis)

O Baixaê é um **servidor Node** que roda `yt-dlp` + `ffmpeg`. Por isso ele **não funciona** em
hospedagem estática (public_html) nem em serverless (Vercel). O Render (plano free) roda um
processo de pé, que é o que precisamos.

## Pré-requisitos

- Conta no [GitHub](https://github.com) (grátis)
- Conta no [Render](https://render.com) (grátis)

## 1) Suba o código para o GitHub

> ⚠️ **Não suba a pasta `node_modules`** — os binários são do Windows e não rodam no Linux do
> Render. O `.gitignore` já ignora `node_modules` e `.output`. O Render roda `npm install`
> sozinho, baixando as versões **Linux** do `yt-dlp` e do `ffmpeg`.

No terminal, dentro da pasta do projeto:

```bash
git init
git add .
git commit -m "Baixaê"
git branch -M main
# crie um repositório vazio no GitHub e cole a URL abaixo:
git remote add origin https://github.com/SEU_USUARIO/baixae.git
git push -u origin main
```

## 2) Crie o serviço no Render

**Opção A — Blueprint (mais fácil, usa o `render.yaml` do projeto):**

1. No Render: **New** → **Blueprint**.
2. Conecte o repositório do GitHub.
3. O Render lê o `render.yaml` e cria o serviço `baixae` no plano **free**. Clique em **Apply**.

**Opção B — Manual:**

1. **New** → **Web Service** → conecte o repositório.
2. Configure:
   - **Runtime:** Node
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `node .output/server/index.mjs`
   - **Plan:** Free
   - **Health Check Path:** `/`
   - **Environment Variable:** `NODE_VERSION = 22`

## 3) Pronto

O primeiro build leva alguns minutos (instala dependências + baixa os binários). Quando
terminar, o Render te dá uma URL tipo `https://baixae.onrender.com`.

---

## ⚠️ Limitações do plano grátis do Render

- **Dorme após ~15 min sem uso.** A primeira visita depois disso demora ~1 min para "acordar".
- **512 MB de RAM / CPU fraca.** Vídeos **longos/grandes** (ex.: 1080p de 25 min) podem falhar
  ou ficar lentos. Funciona bem para testar e vídeos menores.
- **Disco temporário e limitado** + limite de banda mensal.

Para produção de verdade (vídeos grandes, vários usuários), use um plano pago ou uma VPS.

## ⚠️ O YouTube bloqueia IPs de datacenter

Rodando na nuvem, o `yt-dlp` pode dar erro do tipo _"Sign in to confirm you're not a bot"_,
porque o YouTube bloqueia IPs de servidores. Soluções comuns: passar **cookies** de uma conta
logada (`--cookies`) ou usar um **proxy residencial**. É o maior desafio prático deste tipo de
serviço.

## Manter o yt-dlp atualizado

O YouTube muda com frequência e quebra versões antigas do `yt-dlp`. Para atualizar, basta
refazer o deploy (o `npm install` baixa a versão mais nova) ou rodar `yt-dlp -U` no servidor.
