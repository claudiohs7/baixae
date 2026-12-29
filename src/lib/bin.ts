// Resolve os caminhos dos binários yt-dlp e ffmpeg em runtime. SERVER-ONLY.
//
// Por que import dinâmico com /* @vite-ignore */ e especificador em variável:
// os pacotes `youtube-dl-exec` e `ffmpeg-static` usam `__dirname` para achar o
// binário. Se o bundler (Nitro/Rollup) os converte para ESM, `__dirname` deixa de
// existir e o caminho fica errado/quebra. Importando assim, o bundler NÃO os
// empacota — eles são resolvidos do node_modules normal em runtime, com o binário
// no lugar certo.
//
// Também aceita YT_DLP_PATH / FFMPEG_PATH via env (útil em Docker/VPS com binários
// do sistema).
import { copyFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let cached: { ytdlp: string; ffmpeg: string } | null = null

export async function resolveBinaries(): Promise<{ ytdlp: string; ffmpeg: string }> {
  if (cached) return cached

  let ytdlp = process.env.YT_DLP_PATH ?? ''
  let ffmpeg = process.env.FFMPEG_PATH ?? ''

  if (!ytdlp) {
    const mod = 'youtube-dl-exec'
    const imported = (await import(/* @vite-ignore */ mod)) as {
      default?: { constants: { YOUTUBE_DL_PATH: string } }
      constants?: { YOUTUBE_DL_PATH: string }
    }
    const ytdl = imported.default ?? imported
    ytdlp = ytdl.constants!.YOUTUBE_DL_PATH
  }

  if (!ffmpeg) {
    const mod = 'ffmpeg-static'
    const imported = (await import(/* @vite-ignore */ mod)) as { default?: string }
    ffmpeg = (imported.default ?? (imported as unknown as string)) as string
  }

  cached = { ytdlp, ffmpeg }
  return cached
}

// O yt-dlp REESCREVE o arquivo de cookies após usar. No Render, os Secret Files
// ficam em /etc/secrets (somente leitura) → crasha com "Read-only file system".
// Por isso copiamos o arquivo para uma pasta gravável (/tmp) e usamos a cópia.
let cookiePath: string | null | undefined

function writableCookies(): string | null {
  if (cookiePath !== undefined) return cookiePath
  const src = process.env.YT_DLP_COOKIES
  if (!src || !existsSync(src)) {
    cookiePath = null
    return null
  }
  try {
    const dest = join(tmpdir(), 'yt-cookies.txt')
    copyFileSync(src, dest)
    cookiePath = dest
  } catch {
    cookiePath = src // melhor tentar do que nada
  }
  return cookiePath
}

/**
 * Args extras para o yt-dlp em servidores:
 * - --cookies: contorna o bloqueio de IP de datacenter ("not a bot").
 * - --extractor-args player_client: força clientes que entregam formatos baixáveis
 *   (o YouTube serve só SABR para alguns clientes/IPs → "Requested format is not available").
 * Ambos configuráveis por env (YT_DLP_COOKIES / YT_DLP_PLAYER_CLIENT).
 */
export function ytdlpExtraArgs(): string[] {
  // O YouTube exige um runtime JavaScript para liberar os formatos; sem ele os
  // downloads falham com HTTP 403. O yt-dlp só habilita o deno por padrão, então
  // apontamos para o próprio Node que está rodando este servidor.
  const args: string[] = ['--js-runtimes', `node:${process.execPath}`]

  const cookies = writableCookies()
  if (cookies) args.push('--cookies', cookies)

  // Player client só é forçado se definido via env (em IP residencial o padrão do
  // yt-dlp funciona melhor; o override só serve para tentativas em servidor).
  const client = process.env.YT_DLP_PLAYER_CLIENT
  if (client) args.push('--extractor-args', `youtube:player_client=${client}`)

  // Proxy residencial: a solução definitiva p/ o bloqueio de IP de datacenter.
  const proxy = process.env.YT_DLP_PROXY
  if (proxy) args.push('--proxy', proxy)

  return args
}
