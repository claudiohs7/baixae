// ⚠️ Módulo SERVER-ONLY. Lê metadados do vídeo via yt-dlp.
// Carregado só via `await import('#/lib/downloader')` de handlers de servidor.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { AVI_AUDIO_KBPS, aviProfilesFor } from './avi'
import { resolveBinaries, ytdlpExtraArgs } from './bin'
import { isAudioOnlyByTitle, isOtherVersion, rankMatches, type SearchCandidate, type SpotifyRef, type SpotifyTrack } from './spotify'
import type { VideoMatch, VideoInfo, VideoQuality, PlaylistInfo, PlaylistItem } from './youtube'

const execFileAsync = promisify(execFile)
const BASE_ARGS = ['--no-warnings', '--no-playlist', '--no-check-certificates']

type RawFormat = {
  format_id: string
  ext: string
  vcodec?: string
  acodec?: string
  height?: number | null
  fps?: number | null
  protocol?: string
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

/** Tamanho em bytes; quando o YouTube não informa, calcula por bitrate x duração. */
const sizeOf = (f: RawFormat, duration: number): number =>
  f.filesize ?? f.filesize_approx ?? Math.round(((f.tbr ?? 0) * 1000 * duration) / 8)

const hasAudio = (f: RawFormat) => !!f.acodec && f.acodec !== 'none'

/** Escolhe o formato que o download vai usar (mesma ordem de buildFormatArgs em jobs.ts). */
function pickVideo(formats: RawFormat[]): RawFormat {
  const rank = (f: RawFormat): number[] => [
    hasAudio(f) ? 0 : 1,
    f.protocol === 'https' ? 1 : 0,
    f.vcodec?.startsWith('avc1') ? 2 : f.ext === 'mp4' ? 1 : 0,
    f.fps ?? 0,
    f.tbr ?? 0,
  ]
  return [...formats].sort((a, b) => {
    const ra = rank(a)
    const rb = rank(b)
    const i = ra.findIndex((v, k) => v !== rb[k])
    return i < 0 ? 0 : rb[i] - ra[i]
  })[0]
}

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
    .sort(
      (a, b) => Number(b.ext === 'm4a') - Number(a.ext === 'm4a') || (b.abr ?? 0) - (a.abr ?? 0),
    )[0]
  const duration = raw.duration ?? 0
  const audioSize = bestAudio ? sizeOf(bestAudio, duration) : 0

  const byHeight = new Map<number, RawFormat[]>()
  for (const f of formats) {
    if (!f.vcodec || f.vcodec === 'none' || !f.height) continue
    byHeight.set(f.height, [...(byHeight.get(f.height) ?? []), f])
  }

  const qualities: VideoQuality[] = [...byHeight.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([height, candidates]) => {
      const f = pickVideo(candidates)
      const vSize = sizeOf(f, duration)
      const estimate = vSize && !hasAudio(f) ? vSize + audioSize : vSize
      return {
        id: String(height),
        label: `${height}p`,
        kind: 'video' as const,
        ext: 'mp4',
        filesize: estimate || null,
      }
    })

  for (const p of aviProfilesFor([...byHeight.keys()])) {
    qualities.push({
      id: p.id,
      label: `${p.height}p`,
      kind: 'video',
      ext: 'avi',
      filesize: Math.round((duration * (p.videoKbps + AVI_AUDIO_KBPS) * 1000) / 8) || null,
    })
  }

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
    source: 'youtube',
    playlistId,
    title: raw.title ?? 'Playlist',
    uploader: raw.uploader ?? null,
    itemCount: raw.playlist_count ?? items.length,
    items,
  }
}

type SpotifyEntity = {
  name?: string
  title?: string
  subtitle?: string
  duration?: number
  artists?: { name: string }[]
  trackList?: { uri: string; title: string; subtitle: string; duration: number }[]
}

/** Lê nome, artistas e duração pela página pública de incorporação (sem login). */
export async function fetchSpotifyInfo(ref: SpotifyRef): Promise<PlaylistInfo> {
  const res = await fetch(`https://open.spotify.com/embed/${ref.type}/${ref.id}`, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`Spotify respondeu HTTP ${res.status}`)
  const html = await res.text()
  const json = html.match(/<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s)?.[1]
  const entity = json
    ? (JSON.parse(json).props?.pageProps?.state?.data?.entity as SpotifyEntity | undefined)
    : undefined
  if (!entity) throw new Error('Página do Spotify sem os dados esperados')

  const name = entity.title ?? entity.name ?? 'Spotify'
  const tracks = entity.trackList ?? [
    {
      uri: `spotify:track:${ref.id}`,
      title: name,
      subtitle: entity.artists?.map((a) => a.name).join(', ') ?? entity.subtitle ?? '',
      duration: entity.duration ?? 0,
    },
  ]
  const items: PlaylistItem[] = tracks
    .filter((t) => t.uri.startsWith('spotify:track:'))
    .map((t, i) => ({
      videoId: t.uri.slice('spotify:track:'.length),
      title: t.title,
      duration: Math.round(t.duration / 1000),
      uploader: t.subtitle.replace(/\u00a0/g, ' '),
      thumbnail: null,
      index: i + 1,
    }))
  if (items.length === 0) throw new Error('Nenhuma música encontrada no link do Spotify')

  return {
    source: 'spotify',
    playlistId: ref.id,
    title: name,
    uploader: 'Spotify',
    itemCount: items.length,
    items,
  }
}

/** Baixa algo pequeno; se falhar ou passar de 2,5s, abre outra conexão e usa a que chegar antes. */
async function fetchQuick(url: string, headers: Record<string, string> = {}): Promise<Buffer> {
  const done = new AbortController()
  const signal = AbortSignal.any([done.signal, AbortSignal.timeout(10_000)])
  const attempt = async () => {
    const res = await fetch(url, { headers, signal })
    if (!res.ok) throw new Error(`${new URL(url).hostname} respondeu HTTP ${res.status}`)
    return Buffer.from(await res.arrayBuffer())
  }
  const first = attempt()
  let timer: ReturnType<typeof setTimeout> | undefined
  const second = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, 2_500)
    first.catch(() => resolve())
  }).then(attempt)
  try {
    return await Promise.any([first, second])
  } finally {
    clearTimeout(timer)
    done.abort() // encerra a conexão que sobrou
  }
}

type VideoRenderer = {
  videoId: string
  title?: { runs?: { text: string }[] }
  ownerText?: { runs?: { text: string }[] }
  lengthText?: { simpleText?: string }
  viewCountText?: { simpleText?: string }
}

function collectVideos(node: unknown, out: VideoRenderer[] = []): VideoRenderer[] {
  if (!node || typeof node !== 'object') return out
  for (const [key, value] of Object.entries(node)) {
    if (key === 'videoRenderer') out.push(value as VideoRenderer)
    else collectVideos(value, out)
  }
  return out
}

/** Lê a página de resultados do YouTube direto: ~1s, contra vários segundos do yt-dlp. */
async function searchYoutubePage(query: string): Promise<SearchCandidate[]> {
  const html = await fetchQuick(
    `https://www.youtube.com/results?hl=pt&gl=BR&search_query=${encodeURIComponent(query)}`,
    {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      'Accept-Language': 'pt-BR,pt;q=0.9',
      Cookie: 'SOCS=CAI', // pula a tela de consentimento de cookies
    },
  )
  const json = html.toString('utf8').match(/var ytInitialData = (\{.*?\});<\/script>/s)?.[1]
  if (!json) throw new Error('Busca do YouTube sem os dados esperados')

  const text = (t?: { runs?: { text: string }[] }) => t?.runs?.map((r) => r.text).join('') ?? ''
  return collectVideos(JSON.parse(json)).map((v) => {
    const views = v.viewCountText?.simpleText?.replace(/\D/g, '')
    return {
      id: v.videoId,
      title: text(v.title),
      channel: text(v.ownerText),
      duration:
        v.lengthText?.simpleText?.split(':').reduce((sec, n) => sec * 60 + Number(n), 0) ?? null,
      view_count: views ? Number(views) : null,
    }
  })
}

/** Busca pelo yt-dlp: reserva para quando a leitura direta falhar. */
async function searchWithYtdlp(query: string): Promise<SearchCandidate[]> {
  const { ytdlp } = await resolveBinaries()
  const { stdout } = await execFileAsync(
    ytdlp,
    [
      '--flat-playlist',
      '--dump-single-json',
      '--no-warnings',
      '--no-check-certificates',
      ...ytdlpExtraArgs(),
      // Sem isto o YouTube traduz os títulos para inglês e a comparação falha.
      '--extractor-args',
      'youtube:lang=pt',
      `ytsearch10:${query}`,
    ],
    { maxBuffer: 1024 * 1024 * 32, windowsHide: true, timeout: 60_000 },
  )
  return (JSON.parse(stdout) as { entries?: SearchCandidate[] }).entries ?? []
}

/** Busca rápida nas duas consultas; o que falhar (ou se nada vier) é refeito pelo yt-dlp. */
async function searchYoutube(queries: string[]): Promise<SearchCandidate[]> {
  const fast = await Promise.allSettled(
    queries.map((q) => searchYoutubePage(q).catch(() => searchWithYtdlp(q))),
  )
  const found = fast.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  if (found.length > 0) return found

  const slow = await Promise.allSettled(queries.map(searchWithYtdlp))
  const failed = slow.find((r) => r.status === 'rejected')
  const retried = slow.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  if (retried.length === 0 && failed) throw failed.reason
  return retried
}

// Diferença média (0 a 255) entre as miniaturas: capas, mesmo animadas, ficam até ~1,4;
// clipes começam em ~4.
const STILL_THUMB_DIFF = 2.5
const THUMB_W = 32
const THUMB_H = 24

/** Compara as 3 miniaturas que o YouTube tira do começo, meio e fim do vídeo. */
async function thumbnailsDiffer(videoId: string): Promise<boolean> {
  const { ffmpeg } = await resolveBinaries()
  const images = await Promise.all(
    [1, 2, 3].map((n) => fetchQuick(`https://i.ytimg.com/vi/${videoId}/hq${n}.jpg`)),
  )
  const pending = execFileAsync(
    ffmpeg,
    [
      ...['-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-i', 'pipe:0'],
      ...['-vf', `scale=${THUMB_W}:${THUMB_H},format=gray`, '-f', 'rawvideo', 'pipe:1'],
    ],
    { encoding: 'buffer', windowsHide: true, timeout: 10_000 },
  )
  pending.child.stdin?.on('error', () => {}) // se o ffmpeg cair, o erro vem de `pending`
  pending.child.stdin?.end(Buffer.concat(images))
  const { stdout } = await pending

  const size = THUMB_W * THUMB_H
  if (stdout.length !== size * 3) throw new Error('Miniaturas ilegíveis')
  const diff = (a: number, b: number) => {
    let sum = 0
    for (let i = 0; i < size; i++) sum += Math.abs(stdout[a * size + i] - stdout[b * size + i])
    return sum / size
  }
  return Math.max(diff(0, 1), diff(1, 2), diff(0, 2)) > STILL_THUMB_DIFF
}

// Em 480p, capa parada fica abaixo de ~80 kbps e clipe de verdade passa de ~330 kbps.
const STILL_IMAGE_KBPS = 150
const MAX_CLIP_CHECKS = 5

/** true = imagem em movimento; false = capa parada; null = vídeo indisponível. */
async function hasMovingImage(videoId: string): Promise<boolean | null> {
  try {
    return await thumbnailsDiffer(videoId)
  } catch {
    // sem miniaturas: decide pelo bitrate, que é mais lento
  }
  const { ytdlp } = await resolveBinaries()
  try {
    const { stdout } = await execFileAsync(
      ytdlp,
      [
        '--print',
        '%(tbr)s',
        '-f',
        'bv[height<=480][vcodec^=avc1][protocol=https]/bv[height<=480][protocol=https]/b',
        ...ytdlpExtraArgs(),
        ...BASE_ARGS,
        `https://www.youtube.com/watch?v=${videoId}`,
      ],
      { windowsHide: true, timeout: 60_000 },
    )
    const kbps = parseFloat(stdout)
    return !(kbps < STILL_IMAGE_KBPS) // sem a informação (NaN), aceita o vídeo
  } catch {
    return null
  }
}

/**
 * Procura no YouTube o vídeo que corresponde à faixa. Com `needsClip`, pula os que só
 * mostram a capa parada; se não houver clipe, devolve o melhor deles com `still: true`.
 */
export async function findVideoForTrack(
  track: SpotifyTrack,
  needsClip: boolean,
): Promise<VideoMatch | null> {
  // Duas buscas juntas: cada uma sozinha às vezes volta vazia ou sem o clipe oficial.
  const found = await searchYoutube([
    [...track.artists.slice(0, 2), track.title].join(' '),
    [...track.artists.slice(0, 1), track.title, 'clipe oficial'].join(' '),
  ])
  const ranked = rankMatches(track, found)
  const toMatch = (c: SearchCandidate, still: boolean): VideoMatch => ({
    videoId: c.id,
    title: c.title ?? '',
    channel: c.channel ?? '',
    views: c.view_count ?? null,
    still,
  })
  if (!needsClip) return ranked[0] ? toMatch(ranked[0], false) : null

  // Quase sempre o primeiro serve; só se não servir checamos os demais, em paralelo.
  const [first, ...others] = ranked.slice(0, MAX_CLIP_CHECKS)
  if (!first) return null
  const isClip = async (c: SearchCandidate) => {
    const moving = await hasMovingImage(c.id)
    // Uma versão alterada não vale como clipe: melhor a original com a capa parada.
    return moving && (isAudioOnlyByTitle(track, c) || isOtherVersion(track, c)) ? false : moving
  }
  const firstMoving = await isClip(first)
  if (firstMoving) return toMatch(first, false)
  const othersMoving = await Promise.all(others.map(isClip))
  const clip = others.find((_, i) => othersMoving[i])
  if (clip) return toMatch(clip, false)
  const still = firstMoving === false ? first : others.find((_, i) => othersMoving[i] === false)
  return still ? toMatch(still, true) : null
}
