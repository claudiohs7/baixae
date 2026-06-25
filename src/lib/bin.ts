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

/**
 * Args extras para o yt-dlp. Em servidores (Render/VPS) o YouTube bloqueia IPs de
 * datacenter; passar cookies de uma conta logada contorna isso.
 * Configure YT_DLP_COOKIES com o caminho de um arquivo cookies.txt (ex.: Secret File
 * no Render).
 */
export function ytdlpExtraArgs(): string[] {
  const cookies = process.env.YT_DLP_COOKIES
  return cookies ? ['--cookies', cookies] : []
}
