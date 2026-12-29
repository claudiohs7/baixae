import { createServerFn } from '@tanstack/react-start'

/** Uma qualidade baixável apresentada ao usuário. */
export type VideoQuality = {
  /** Identificador usado na URL de download: altura ("720", "1080") ou "audio". */
  id: string
  /** Rótulo exibido, ex.: "1080p" ou "Áudio". */
  label: string
  kind: 'video' | 'audio'
  ext: string
  /** Tamanho estimado em bytes, quando disponível. */
  filesize: number | null
}

export type VideoInfo = {
  videoId: string
  title: string
  thumbnail: string | null
  duration: number | null
  uploader: string | null
  qualities: VideoQuality[]
}

export type PlaylistItem = {
  videoId: string
  title: string
  duration: number | null
  uploader: string | null
  thumbnail: string | null
  index: number
}

export type PlaylistInfo = {
  playlistId: string
  title: string
  uploader: string | null
  itemCount: number
  items: PlaylistItem[]
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

/** Retorna true se a URL for uma playlist pura (pathname = /playlist). */
export function isPlaylistUrl(value: string): boolean {
  try {
    const u = new URL(value.trim())
    const host = u.hostname.replace(/^www\./, '')
    return (
      (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') &&
      u.pathname === '/playlist' &&
      !!u.searchParams.get('list')
    )
  } catch {
    return false
  }
}

/** Extrai o ID de 11 caracteres de qualquer formato de link do YouTube. */
export function extractVideoId(value: string): string | null {
  try {
    const u = new URL(value.trim())
    const host = u.hostname.replace(/^www\./, '')
    if (host === 'youtu.be') {
      const id = u.pathname.slice(1).split('/')[0]
      return VIDEO_ID.test(id) ? id : null
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      if (u.pathname === '/watch') {
        const id = u.searchParams.get('v') ?? ''
        return VIDEO_ID.test(id) ? id : null
      }
      const m = u.pathname.match(/^\/(?:shorts|embed|v|live)\/([A-Za-z0-9_-]{11})/)
      if (m) return m[1]
    }
    return null
  } catch {
    return null
  }
}

export const extractVideo = createServerFn({ method: 'POST' })
  .validator((url: unknown) => {
    if (typeof url !== 'string' || !url.trim()) {
      throw new Error('Cole um link do YouTube.')
    }
    const id = extractVideoId(url)
    if (!id) {
      throw new Error('Esse link não parece ser um vídeo do YouTube válido.')
    }
    return id
  })
  .handler(async ({ data: videoId }): Promise<VideoInfo> => {
    const { fetchVideoInfo } = await import('#/lib/downloader')
    try {
      const info = await fetchVideoInfo(videoId)
      if (info.qualities.length === 0) {
        throw new Error('Nenhum formato disponível para esse vídeo.')
      }
      return info
    } catch (err) {
      if (err instanceof Error && err.message.includes('Nenhum formato')) throw err
      // Loga o motivo real (stderr do yt-dlp) nos logs do servidor para diagnóstico.
      const e = err as { stderr?: string; message?: string }
      console.error('[extractVideo] yt-dlp falhou:', e.stderr || e.message || err)
      throw new Error(
        'Não consegui ler esse vídeo. Ele pode ser privado, restrito por idade ou indisponível.',
      )
    }
  })

export const extractPlaylist = createServerFn({ method: 'POST' })
  .validator((url: unknown) => {
    if (typeof url !== 'string' || !url.trim()) {
      throw new Error('Cole um link do YouTube.')
    }
    if (!isPlaylistUrl(url)) {
      throw new Error('Esse link não parece ser uma playlist do YouTube.')
    }
    return new URL(url.trim()).searchParams.get('list')!
  })
  .handler(async ({ data: playlistId }): Promise<PlaylistInfo> => {
    const { fetchPlaylistInfo } = await import('#/lib/downloader')
    try {
      return await fetchPlaylistInfo(playlistId)
    } catch (err) {
      const e = err as { stderr?: string; message?: string }
      console.error('[extractPlaylist] yt-dlp falhou:', e.stderr || e.message || err)
      throw new Error('Não consegui ler essa playlist. Ela pode ser privada ou indisponível.')
    }
  })
