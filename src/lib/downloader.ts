// ⚠️ Módulo SERVER-ONLY. Lê metadados do vídeo via yt-dlp.
// Carregado só via `await import('#/lib/downloader')` de handlers de servidor.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolveBinaries, ytdlpExtraArgs } from './bin'
import type { VideoInfo, VideoQuality, PlaylistInfo, PlaylistItem } from './youtube'

const execFileAsync = promisify(execFile)
const BASE_ARGS = ['--no-warnings', '--no-playlist', '--no-check-certificates']

type RawFormat = {
  format_id: string
  ext: string
  vcodec?: string
  acodec?: string
  height?: number | null
  tbr?: number | null
  abr?: number | null
  filesize?: number | null
  filesize_approx?: number | null
}

type RawInfo = {
  title?: string
  thumbnail?: string | null
  duration?: number | null
  uploader?: string | null
  formats?: RawFormat[]
}

const sizeOf = (f: RawFormat): number => f.filesize ?? f.filesize_approx ?? 0

/** Lê os metadados do vídeo e monta a lista de qualidades disponíveis. */
export async function fetchVideoInfo(videoId: string): Promise<VideoInfo> {
  const { ytdlp } = await resolveBinaries()

  // Diagnóstico: confirma se o arquivo de cookies está configurado e existe.
  const cookiesPath = process.env.YT_DLP_COOKIES
  if (cookiesPath) {
    const { existsSync, statSync } = await import('node:fs')
    const ok = existsSync(cookiesPath)
    console.log(
      `[cookies] YT_DLP_COOKIES=${cookiesPath} | existe=${ok}` +
        (ok ? ` | bytes=${statSync(cookiesPath).size}` : ''),
    )
  } else {
    console.log('[cookies] YT_DLP_COOKIES não definido')
  }

  const { stdout } = await execFileAsync(
    ytdlp,
    [
      '--dump-single-json',
      ...ytdlpExtraArgs(),
      ...BASE_ARGS,
      `https://www.youtube.com/watch?v=${videoId}`,
    ],
    { maxBuffer: 1024 * 1024 * 128, windowsHide: true },
  )
  const raw = JSON.parse(stdout) as RawInfo
  const formats = raw.formats ?? []

  const bestAudio = formats
    .filter((f) => (!f.vcodec || f.vcodec === 'none') && f.acodec && f.acodec !== 'none')
    .sort((a, b) => (b.abr ?? 0) - (a.abr ?? 0))[0]
  const audioSize = bestAudio ? sizeOf(bestAudio) : 0

  const byHeight = new Map<number, RawFormat>()
  for (const f of formats) {
    if (!f.vcodec || f.vcodec === 'none' || !f.height) continue
    const cur = byHeight.get(f.height)
    if (!cur || (f.tbr ?? 0) > (cur.tbr ?? 0)) byHeight.set(f.height, f)
  }

  const qualities: VideoQuality[] = [...byHeight.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([height, f]) => {
      const isProgressive = !!f.acodec && f.acodec !== 'none'
      const vSize = sizeOf(f)
      const estimate = isProgressive ? vSize : vSize && audioSize ? vSize + audioSize : 0
      return {
        id: String(height),
        label: `${height}p`,
        kind: 'video' as const,
        ext: 'mp4',
        filesize: estimate || null,
      }
    })

  if (bestAudio) {
    qualities.push({
      id: 'audio',
      label: 'Áudio',
      kind: 'audio',
      ext: 'm4a',
      filesize: audioSize || null,
    })
    qualities.push({
      id: 'mp3',
      label: 'Áudio',
      kind: 'audio',
      ext: 'mp3',
      filesize: raw.duration ? Math.round((raw.duration * 192_000) / 8) : null,
    })
  }

  return {
    videoId,
    title: raw.title ?? 'Vídeo do YouTube',
    thumbnail: raw.thumbnail ?? null,
    duration: raw.duration ?? null,
    uploader: raw.uploader ?? null,
    qualities,
  }
}

type RawPlaylistEntry = {
  id: string
  title?: string
  duration?: number | null
  uploader?: string | null
  thumbnail?: string | null
  playlist_index?: number | null
}

type RawPlaylist = {
  title?: string
  uploader?: string | null
  playlist_count?: number | null
  entries?: RawPlaylistEntry[]
}

/** Lê os itens de uma playlist via --flat-playlist (sem baixar vídeos). */
export async function fetchPlaylistInfo(playlistId: string): Promise<PlaylistInfo> {
  const { ytdlp } = await resolveBinaries()

  const { stdout } = await execFileAsync(
    ytdlp,
    [
      '--flat-playlist',
      '--dump-single-json',
      '--no-warnings',
      '--no-check-certificates',
      ...ytdlpExtraArgs(),
      `https://www.youtube.com/playlist?list=${playlistId}`,
    ],
    { maxBuffer: 1024 * 1024 * 128, windowsHide: true },
  )

  const raw = JSON.parse(stdout) as RawPlaylist
  const entries = raw.entries ?? []

  const items: PlaylistItem[] = entries
    .filter((e) => e.id)
    .map((e, i) => ({
      videoId: e.id,
      title: e.title ?? `Faixa ${i + 1}`,
      duration: e.duration ?? null,
      uploader: e.uploader ?? null,
      thumbnail: e.thumbnail ?? null,
      index: e.playlist_index ?? i + 1,
    }))

  return {
    playlistId,
    title: raw.title ?? 'Playlist',
    uploader: raw.uploader ?? null,
    itemCount: raw.playlist_count ?? items.length,
    items,
  }
}
