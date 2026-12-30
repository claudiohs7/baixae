import { useEffect, useRef, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  List,
  Loader2,
  Music,
  Pause,
  Play,
  User,
  Video,
} from 'lucide-react'
import { DownloadsTray } from '#/components/downloads-tray'
import { PreviewPlayer, preloadPlayer, type PreviewPlayerHandle } from '#/components/preview-player'
import { AVI_AUDIO_KBPS, AVI_PROFILES } from '#/lib/avi'
import { loadState, saveState } from '#/lib/saved-state'
import { parseSpotifyUrl, type SpotifyTrack } from '#/lib/spotify'
import { useDownloads, type DownloadTask } from '#/lib/use-downloads'
import {
  extractVideo,
  extractPlaylist,
  extractSpotify,
  matchTrack,
  isPlaylistUrl,
  type VideoInfo,
  type VideoQuality,
  type PlaylistInfo,
  type PlaylistItem,
  type VideoMatch,
} from '#/lib/youtube'

export const Route = createFileRoute('/')({ component: Home })

/** Dados da faixa do Spotify usados na busca do clipe. */
function toTrack(item: PlaylistItem): SpotifyTrack {
  return {
    title: item.title,
    artists: (item.uploader ?? '').split(', ').filter(Boolean),
    duration: item.duration ?? 0,
  }
}

/** Buscas simultâneas ao abrir a playlist; mais que isso pode fazer o YouTube bloquear. */
const PREFETCH_WORKERS = 3

const clipKey = (id: string, needsClip: boolean) => `${id}:${needsClip}`

type PreviewState = { index: number; found: VideoMatch | null; error?: string }

// `kbps` (vídeo + áudio) serve para estimar o tamanho pela duração. Em AVI e MP3 é o valor
// que nós geramos; em MP4 e M4A é a média medida em clipes do YouTube.
const PLAYLIST_QUALITIES = [
  { id: '1080', label: '1080p', ext: 'mp4', kind: 'video' as const, kbps: 3220 },
  { id: '720', label: '720p', ext: 'mp4', kind: 'video' as const, kbps: 1120 },
  { id: '480', label: '480p', ext: 'mp4', kind: 'video' as const, kbps: 765 },
  { id: '360', label: '360p', ext: 'mp4', kind: 'video' as const, kbps: 525 },
  ...AVI_PROFILES.map((p) => ({
    id: p.id,
    label: `AVI ${p.height}p (som/DVD)`,
    ext: 'avi',
    kind: 'video' as const,
    kbps: p.videoKbps + AVI_AUDIO_KBPS,
  })),
  { id: 'audio', label: 'Áudio (m4a)', ext: 'm4a', kind: 'audio' as const, kbps: 130 },
  { id: 'mp3', label: 'MP3', ext: 'mp3', kind: 'audio' as const, kbps: 192 },
]

function formatDuration(seconds: number | null): string {
  if (!seconds || seconds <= 0) return ''
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  const pad = (n: number) => n.toString().padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

/** Tamanho estimado em bytes para uma duração em segundos. */
const estimateSize = (seconds: number, kbps: number) => (seconds * kbps * 1000) / 8

function formatViews(views: number | null): string {
  if (!views) return ''
  const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
  return ` · ${compact.format(views)} de visualizações`
}

function formatSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return ''
  const mb = bytes / (1024 * 1024)
  if (mb >= 1024) return `~${(mb / 1024).toFixed(1)} GB`
  return mb < 1 ? '<1 MB' : `~${Math.round(mb)} MB`
}

/** Servidor desligado ou reiniciando chega aqui como erro técnico em inglês. */
function errorMessage(err: unknown): string {
  if (!(err instanceof Error)) return 'Algo deu errado. Tente outro link.'
  const offline =
    !err.message || err instanceof TypeError || /invariant failed|failed to fetch|bad gateway/i.test(err.message)
  return offline
    ? 'O Baixaê está desligado ou reiniciando. Espere um minuto e tente de novo. Se continuar, o computador do Baixaê deve estar desligado.'
    : err.message
}

function Home() {
  const extract = useServerFn(extractVideo)
  const extractPl = useServerFn(extractPlaylist)
  const extractSp = useServerFn(extractSpotify)
  const match = useServerFn(matchTrack)

  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // single video
  const [info, setInfo] = useState<VideoInfo | null>(null)

  // playlist
  const [playlist, setPlaylist] = useState<PlaylistInfo | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [playlistQuality, setPlaylistQuality] = useState('720')

  // prévia (ouvir antes de baixar)
  const [preview, setPreview] = useState<PreviewState | null>(null)
  const previewRequestRef = useRef(0)
  const playerRef = useRef<PreviewPlayerHandle>(null)
  const [previewPlaying, setPreviewPlaying] = useState(false)
  // Buscas já feitas, para o download não repetir a de uma música que foi ouvida.
  const matchCacheRef = useRef(new Map<string, Promise<VideoMatch | null>>())
  // Resultado de cada busca, para a lista mostrar o que já está pronto (null = não achou).
  const [matches, setMatches] = useState<Record<string, VideoMatch | null>>({})

  const downloads = useDownloads()

  // Recupera a última tela. Só depois de montar, porque o servidor não tem esses dados.
  const [restored, setRestored] = useState(false)
  useEffect(() => {
    const saved = loadState()
    if (saved) {
      for (const [key, found] of Object.entries(saved.matches)) {
        matchCacheRef.current.set(key, Promise.resolve(found))
      }
      setMatches(saved.matches)
      setUrl(saved.url)
      setInfo(saved.info)
      setPlaylist(saved.playlist)
      setSelectedIds(new Set(saved.selectedIds))
      if (PLAYLIST_QUALITIES.some((q) => q.id === saved.quality)) setPlaylistQuality(saved.quality)
    }
    setRestored(true)
  }, [])

  useEffect(() => {
    if (!restored || loading) return
    const ids = new Set(playlist?.items.map((i) => i.videoId))
    const found = Object.entries(matches).filter(
      (entry): entry is [string, VideoMatch] => !!entry[1] && ids.has(entry[0].split(':')[0]),
    )
    saveState({
      url,
      info,
      playlist,
      selectedIds: [...selectedIds],
      quality: playlistQuality,
      matches: Object.fromEntries(found),
    })
  }, [restored, loading, url, info, playlist, selectedIds, playlistQuality, matches])

  const needsClip = PLAYLIST_QUALITIES.find((q) => q.id === playlistQuality)?.kind !== 'audio'

  // Ao abrir a playlist, já procura todos os clipes para o play ser imediato.
  useEffect(() => {
    if (!playlist) return
    preloadPlayer()
    if (playlist.source !== 'spotify') return
    let cancelled = false
    async function searchAll(items: PlaylistItem[]) {
      const pending = [...items]
      const missing: PlaylistItem[] = []
      await Promise.all(
        Array.from({ length: PREFETCH_WORKERS }, async () => {
          while (!cancelled) {
            const item = pending.shift()
            if (!item) return
            if (!(await findClip(item.videoId, toTrack(item), needsClip))) missing.push(item)
          }
        }),
      )
      return missing
    }
    void searchAll(playlist.items).then((missing) => {
      // Uma segunda chance: a falha pode ter sido só da conexão.
      if (!cancelled && missing.length > 0) void searchAll(missing)
    })
    return () => {
      cancelled = true
    }
  }, [playlist, needsClip])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!url.trim() || loading) return
    setLoading(true)
    setError(null)
    setInfo(null)
    setPlaylist(null)
    setSelectedIds(new Set())
    closePreview()
    try {
      const isSpotify = !!parseSpotifyUrl(url)
      if (isSpotify || isPlaylistUrl(url)) {
        const result = await (isSpotify ? extractSp : extractPl)({ data: url })
        setPlaylist(result)
        setSelectedIds(new Set(result.items.map((i) => i.videoId)))
      } else {
        const result = await extract({ data: url })
        setInfo(result)
      }
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  /** Busca o clipe da faixa, reaproveitando buscas anteriores (falhas não ficam guardadas). */
  function findClip(id: string, track: SpotifyTrack, needsClip: boolean) {
    const key = clipKey(id, needsClip)
    const cached = matchCacheRef.current.get(key)
    if (cached) return cached
    const request = match({ data: { track, needsClip } }).catch(() => null)
    matchCacheRef.current.set(key, request)
    void request.then((found) => {
      if (!found) matchCacheRef.current.delete(key)
      setMatches((prev) => ({ ...prev, [key]: found }))
    })
    return request
  }

  async function openPreview(index: number) {
    if (!playlist) return
    const item = playlist.items[index]
    const request = ++previewRequestRef.current
    if (playlist.source !== 'spotify') {
      const found = {
        videoId: item.videoId,
        title: item.uploader ?? '',
        channel: '',
        views: null,
        still: false,
      }
      setPreview({ index, found })
      return
    }
    const ready = matches[clipKey(item.videoId, needsClip)]
    if (ready) {
      setPreview({ index, found: ready })
      return
    }
    setPreview({ index, found: null })
    const found = await findClip(item.videoId, toTrack(item), needsClip)
    if (previewRequestRef.current !== request) return // já trocou de música ou fechou
    setPreview({
      index,
      found,
      error: found ? undefined : 'Não achei um vídeo confiável dessa música.',
    })
  }

  function closePreview() {
    previewRequestRef.current++
    setPreview(null)
  }

  function handleQualityClick(q: VideoQuality) {
    if (!info) return
    const { videoId, title } = info
    downloads.add([{ itemId: videoId, title, quality: q, resolve: async () => ({ videoId }) }])
  }

  /** Baixa os itens informados, na qualidade escolhida para a playlist. */
  function downloadItems(items: PlaylistItem[]) {
    if (!playlist) return
    const quality = PLAYLIST_QUALITIES.find((q) => q.id === playlistQuality) ?? PLAYLIST_QUALITIES[1]
    const isSpotify = playlist.source === 'spotify'
    downloads.add(
      items.map((item) => {
        const { videoId } = item
        if (!isSpotify) {
          return { itemId: videoId, title: item.title, quality, resolve: async () => ({ videoId }) }
        }
        const track = toTrack(item)
        return {
          itemId: videoId,
          title: [track.artists.slice(0, 2).join(', '), item.title].filter(Boolean).join(' - '),
          quality,
          resolve: async () => {
            const found = await findClip(videoId, track, quality.kind === 'video')
            return (
              found && { videoId: found.videoId, note: found.still ? 'só a capa, sem clipe' : undefined }
            )
          },
        }
      }),
    )
  }

  function toggleSelectAll() {
    if (!playlist) return
    if (selectedIds.size === playlist.items.length) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(playlist.items.map((i) => i.videoId)))
    }
  }

  function toggleItem(videoId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(videoId)) next.delete(videoId)
      else next.add(videoId)
      return next
    })
  }

  const videoQualities =
    info?.qualities.filter((q) => q.kind === 'video' && q.ext !== 'avi') ?? []
  const aviQualities = info?.qualities.filter((q) => q.ext === 'avi') ?? []
  const audioQualities = info?.qualities.filter((q) => q.kind === 'audio') ?? []

  /** Ícone do botão de baixar conforme o andamento. */
  function downloadIcon(task: DownloadTask | undefined) {
    if (task?.status === 'active') {
      return task.percent > 0 ? (
        <span className="text-[11px] font-bold tabular-nums text-[var(--yt-red)]">{task.percent}%</span>
      ) : (
        <Loader2 className="h-4 w-4 animate-spin text-[var(--yt-red)]" />
      )
    }
    if (task?.status === 'waiting') return <Clock className="h-4 w-4" />
    if (task?.status === 'done') return <CheckCircle2 className="h-4 w-4 text-[var(--ok)]" />
    if (task?.status === 'error') return <AlertTriangle className="h-4 w-4 text-[var(--yt-red-dark)]" />
    return <Download className="h-4 w-4" />
  }

  const isBusy = (task: DownloadTask | undefined) =>
    task?.status === 'active' || task?.status === 'waiting'

  function downloadLabel(task: DownloadTask | undefined, title: string) {
    if (task?.status === 'active') return `Baixando ${title}`
    if (task?.status === 'waiting') return `Na fila: ${title}`
    if (task?.status === 'done') return `Baixar de novo ${title}`
    if (task?.status === 'error') return `Falhou, tentar de novo ${title}`
    return `Baixar só ${title}`
  }

  function renderQuality(q: VideoQuality) {
    const task = downloads.tasks.find((t) => t.itemId === info?.videoId && t.quality.id === q.id)
    return (
      <button
        key={q.id}
        type="button"
        onClick={() => handleQualityClick(q)}
        disabled={isBusy(task)}
        className="group flex items-center justify-between rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-left transition hover:border-[var(--yt-red)] hover:shadow-sm"
      >
        <span className="flex items-center gap-2.5">
          {q.kind === 'audio' ? (
            <Music className="h-4 w-4 text-[var(--ink-soft)]" />
          ) : (
            <Video className="h-4 w-4 text-[var(--yt-red)]" />
          )}
          <span className="font-bold">{q.label}</span>
          <span className="text-xs uppercase text-[var(--ink-soft)]">{q.ext}</span>
        </span>
        <span className="flex items-center gap-2 text-sm text-[var(--ink-soft)]">
          {formatSize(q.filesize)}
          <span className="flex min-w-8 justify-end transition group-hover:text-[var(--yt-red)]">
            {downloadIcon(task)}
          </span>
        </span>
      </button>
    )
  }

  const playlistKbps = PLAYLIST_QUALITIES.find((q) => q.id === playlistQuality)?.kbps ?? 0
  const selectedSeconds =
    playlist?.items.reduce(
      (sum, i) => sum + (selectedIds.has(i.videoId) ? (i.duration ?? 0) : 0),
      0,
    ) ?? 0

  const playlistQualityLabel = PLAYLIST_QUALITIES.find((q) => q.id === playlistQuality)?.label
  const itemTasks = new Map(
    downloads.tasks.filter((t) => t.quality.id === playlistQuality).map((t) => [t.itemId, t]),
  )
  const itemMatch = (item: PlaylistItem) => matches[clipKey(item.videoId, needsClip)]
  const searchedCount = playlist?.items.filter((i) => itemMatch(i) !== undefined).length ?? 0
  const notFoundCount = playlist?.items.filter((i) => itemMatch(i) === null).length ?? 0

  const allSelected = playlist ? selectedIds.size === playlist.items.length : false

  return (
    <div
      className={`page-wrap flex min-h-screen flex-col items-center justify-start py-12 md:py-20 ${preview ? 'preview-open' : ''}`}
    >
      <header className="rise-in mb-8 text-center">
        <div className="mb-4 flex items-center justify-center gap-3">
          <span className="flex h-11 w-16 items-center justify-center rounded-2xl bg-[var(--yt-red)] shadow-[0_6px_16px_rgba(255,0,0,0.35)]">
            <Play className="h-5 w-5 fill-white text-white" />
          </span>
          <span className="text-3xl font-black tracking-tight text-[var(--ink)]">Baixaê</span>
        </div>
        <span className="island-kicker">Baixe vídeos do YouTube</span>
        <h1 className="display-title mt-2 text-4xl text-[var(--ink)] md:text-5xl">
          Cole o link. Escolha a qualidade. Baixe.
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-base text-[var(--ink-soft)]">
          Baixamos e preparamos o vídeo no servidor — inclusive em alta definição. Sem cadastro.
        </p>
      </header>

      {/* Formulário */}
      <form onSubmit={handleSubmit} className="rise-in island-shell w-full max-w-2xl rounded-2xl p-2.5">
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <input
            type="url"
            inputMode="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Link do YouTube ou do Spotify"
            className="h-14 w-full shrink-0 rounded-xl sm:h-12 sm:w-auto sm:min-w-0 sm:flex-1 sm:shrink border border-[var(--line)] bg-[var(--surface)] px-4 text-base text-[var(--ink)] outline-none transition focus:border-[var(--yt-red)]"
          />
          <button
            type="submit"
            disabled={loading || !url.trim()}
            className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[var(--yt-red)] px-6 font-bold text-white transition hover:bg-[var(--yt-red-dark)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Analisando…
              </>
            ) : (
              <>
                <Download className="h-4 w-4" /> Analisar
              </>
            )}
          </button>
        </div>
      </form>

      {/* Erro */}
      {error && (
        <div className="rise-in mt-6 flex w-full max-w-2xl items-start gap-3 rounded-xl border border-[var(--yt-red)]/30 bg-[var(--yt-red)]/5 p-4 text-sm text-[var(--yt-red-dark)]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Resultado — vídeo único */}
      {info && (
        <div className="rise-in feature-card mt-6 w-full max-w-2xl rounded-2xl border border-[var(--line)] p-5">
          <div className="flex flex-col gap-4 sm:flex-row">
            {info.thumbnail && (
              <img
                src={info.thumbnail}
                alt={info.title}
                className="aspect-video w-full rounded-xl object-cover sm:w-56"
              />
            )}
            <div className="min-w-0 flex-1">
              <h2 className="line-clamp-2 text-lg font-bold leading-snug">{info.title}</h2>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--ink-soft)]">
                {info.uploader && (
                  <span className="inline-flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5" /> {info.uploader}
                  </span>
                )}
                {formatDuration(info.duration) && (
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" /> {formatDuration(info.duration)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="mt-5 space-y-5">
            <div>
              <p className="island-kicker mb-3">Vídeo (com áudio)</p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {videoQualities.map((q) => renderQuality(q))}
              </div>
            </div>

            {aviQualities.length > 0 && (
              <div className="border-t border-[var(--line)] pt-5">
                <p className="island-kicker mb-1">Vídeo AVI (para som/DVD)</p>
                <p className="mb-3 text-xs text-[var(--ink-soft)]">
                  Aparelhos de som costumam aceitar até 480p. Se travar, tente 360p ou 240p.
                </p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {aviQualities.map((q) => renderQuality(q))}
                </div>
              </div>
            )}

            {audioQualities.length > 0 && (
              <div className="border-t border-[var(--line)] pt-5">
                <p className="island-kicker mb-3">Apenas áudio</p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {audioQualities.map((q) => renderQuality(q))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Resultado — playlist */}
      {playlist && (
        <div className="rise-in feature-card mt-6 w-full max-w-2xl rounded-2xl border border-[var(--line)] p-5">
          {/* Cabeçalho */}
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--yt-red)]/10">
              <List className="h-4 w-4 text-[var(--yt-red)]" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="line-clamp-2 text-lg font-bold leading-snug">{playlist.title}</h2>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-[var(--ink-soft)]">
                {playlist.uploader && (
                  <span className="inline-flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5" /> {playlist.uploader}
                  </span>
                )}
                <span>
                  {playlist.itemCount} {playlist.source === 'spotify' ? 'músicas' : 'vídeos'}
                </span>
              </div>
            </div>
          </div>

          {playlist.source === 'spotify' && (
            <p className="mt-3 text-xs text-[var(--ink-soft)]">
              Nos formatos de vídeo, baixamos o clipe mais visto de cada música no YouTube. Dê play
              para conferir o vídeo escolhido.
              {playlist.items.length >= 100 &&
                ' O Spotify só mostra as 100 primeiras músicas de cada lista.'}
            </p>
          )}

          {playlist.source === 'spotify' && (
            <p className="mt-2 flex items-center gap-2 text-sm font-medium" role="status">
              {searchedCount < playlist.items.length ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-[var(--yt-red)]" />
                  Procurando no YouTube: {searchedCount} de {playlist.items.length}
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 text-[var(--ok)]" />
                  {notFoundCount === 0
                    ? 'Tudo pronto, é só dar play'
                    : `${playlist.items.length - notFoundCount} prontas · ${notFoundCount} não ${notFoundCount === 1 ? 'encontrada' : 'encontradas'} no YouTube`}
                </>
              )}
            </p>
          )}

          {/* Controles */}
          <div className="mt-2 flex flex-wrap items-center gap-3 bg-[var(--surface)] py-2 sm:sticky sm:top-0 sm:z-10">
            <button
              type="button"
              onClick={toggleSelectAll}
              className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium transition hover:border-[var(--yt-red)] hover:text-[var(--yt-red)]"
            >
              {allSelected ? 'Desmarcar tudo' : 'Marcar tudo'}
            </button>
            <span className="text-sm text-[var(--ink-soft)]">
              {selectedIds.size} de {playlist.items.length} selecionados
              {selectedSeconds > 0 && (
                <strong className="text-[var(--ink)]">
                  {' · '}
                  {formatSize(estimateSize(selectedSeconds, playlistKbps))}
                </strong>
              )}
            </span>

            <div className="flex w-full flex-col gap-2 sm:ml-auto sm:w-auto sm:flex-row sm:items-center">
              <select
                value={playlistQuality}
                onChange={(e) => setPlaylistQuality(e.target.value)}
                className="h-11 w-full rounded-lg sm:h-9 sm:w-auto border border-[var(--line)] bg-[var(--surface)] px-2 text-sm text-[var(--ink)] outline-none transition focus:border-[var(--yt-red)]"
              >
                {PLAYLIST_QUALITIES.map((q) => (
                  <option key={q.id} value={q.id}>
                    {[q.label, formatSize(estimateSize(selectedSeconds, q.kbps))]
                      .filter(Boolean)
                      .join(' · ')}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  downloadItems(playlist.items.filter((i) => selectedIds.has(i.videoId)))
                }
                disabled={selectedIds.size === 0}
                className="flex h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap sm:h-9 rounded-lg bg-[var(--yt-red)] px-4 text-sm font-bold text-white transition hover:bg-[var(--yt-red-dark)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                Baixar selecionados
              </button>
            </div>
          </div>

          {/* Lista de itens */}
          <div className="mt-1 overflow-hidden rounded-xl border border-[var(--line)]">
            {playlist.items.map((item, idx) => (
              <div
                key={item.videoId}
                className={`flex items-center pr-2 transition hover:bg-black/[0.04] ${idx !== 0 ? 'border-t border-[var(--line)]' : ''} ${preview?.index === idx ? 'bg-[var(--yt-red)]/5' : ''}`}
              >
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={selectedIds.has(item.videoId)}
                    onChange={() => toggleItem(item.videoId)}
                    className="h-4 w-4 shrink-0 accent-[var(--yt-red)]"
                  />
                  <span className="hidden w-6 shrink-0 text-right text-xs sm:block tabular-nums text-[var(--ink-soft)]">
                    {item.index}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium leading-snug">{item.title}</span>
                    <span className="block truncate text-xs text-[var(--ink-soft)]">
                      {[
                        formatDuration(item.duration),
                        itemMatch(item) === null ? 'Não encontrada no YouTube' : null,
                        itemMatch(item)?.still ? 'Sem clipe, só a capa' : null,
                        playlist.source === 'spotify' ? item.uploader : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-[var(--ink-soft)]">
                    {formatSize(estimateSize(item.duration ?? 0, playlistKbps))}
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (preview?.index === idx && preview.found) playerRef.current?.togglePlay()
                    else void openPreview(idx)
                  }}
                  aria-label={`${preview?.index === idx && previewPlaying ? 'Pausar' : 'Ouvir'} ${item.title}`}
                  title={preview?.index === idx && previewPlaying ? 'Pausar' : 'Ouvir antes de baixar'}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition hover:border-[var(--yt-red)] hover:text-[var(--yt-red)] ${preview?.index === idx ? 'border-[var(--yt-red)] text-[var(--yt-red)]' : 'border-[var(--line)] text-[var(--ink-soft)]'}`}
                >
                  {preview?.index === idx && !preview.found && !preview.error ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : preview?.index === idx && previewPlaying ? (
                    <Pause className="h-4 w-4 fill-current" />
                  ) : (
                    <Play className="h-4 w-4 fill-current" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => downloadItems([item])}
                  disabled={isBusy(itemTasks.get(item.videoId))}
                  aria-label={downloadLabel(itemTasks.get(item.videoId), item.title)}
                  title={`${downloadLabel(itemTasks.get(item.videoId), 'esta')} (${playlistQualityLabel})`}
                  className="ml-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--line)] text-[var(--ink-soft)] transition hover:border-[var(--yt-red)] hover:text-[var(--yt-red)]"
                >
                  {downloadIcon(itemTasks.get(item.videoId))}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <footer className="mt-auto pt-12 text-center text-xs text-[var(--ink-soft)]">
        Use apenas para conteúdo próprio, com permissão ou licença que permita o download.
      </footer>

      {/* Prévia: ouvir antes de baixar */}
      {preview && playlist && (
        <>
          <div className="preview-spacer h-80 shrink-0" aria-hidden />
          <PreviewPlayer
            ref={playerRef}
            onPlayingChange={setPreviewPlaying}
            title={playlist.items[preview.index].title}
            videoId={preview.found?.videoId ?? null}
            detail={
              preview.found
                ? [preview.found.title, preview.found.channel].filter(Boolean).join(' · ') +
                  formatViews(preview.found.views) +
                  (preview.found.still ? ' (só a capa, sem clipe)' : '')
                : undefined
            }
            error={preview.error}
            onPrev={preview.index > 0 ? () => void openPreview(preview.index - 1) : undefined}
            onNext={
              preview.index < playlist.items.length - 1
                ? () => void openPreview(preview.index + 1)
                : undefined
            }
            onClose={closePreview}
          />
        </>
      )}

      <DownloadsTray tasks={downloads.tasks} onRetry={downloads.add} onRemove={downloads.remove} />
    </div>
  )
}
