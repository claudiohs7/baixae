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
  Play,
  User,
  Video,
  X,
} from 'lucide-react'
import {
  extractVideo,
  extractPlaylist,
  isPlaylistUrl,
  type VideoInfo,
  type VideoQuality,
  type PlaylistInfo,
} from '#/lib/youtube'

export const Route = createFileRoute('/')({ component: Home })

type DownloadState = {
  currentTitle: string
  quality: { id: string; label: string; kind: 'video' | 'audio'; ext: string }
  percent: number
  status: 'starting' | 'downloading' | 'processing' | 'done' | 'error'
  stage: string
  error?: string
  queueTotal?: number
  queuePos?: number // 0-based
  queueFailed?: number // itens da playlist que falharam
  queueFinished?: boolean
}

const PLAYLIST_QUALITIES = [
  { id: '1080', label: '1080p', ext: 'mp4', kind: 'video' as const },
  { id: '720', label: '720p', ext: 'mp4', kind: 'video' as const },
  { id: '480', label: '480p', ext: 'mp4', kind: 'video' as const },
  { id: '360', label: '360p', ext: 'mp4', kind: 'video' as const },
  { id: 'audio', label: 'Áudio (m4a)', ext: 'm4a', kind: 'audio' as const },
  { id: 'mp3', label: 'MP3', ext: 'mp3', kind: 'audio' as const },
]

function formatDuration(seconds: number | null): string {
  if (!seconds || seconds <= 0) return ''
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  const pad = (n: number) => n.toString().padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

function formatSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return ''
  const mb = bytes / (1024 * 1024)
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`
}

function Home() {
  const extract = useServerFn(extractVideo)
  const extractPl = useServerFn(extractPlaylist)

  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // single video
  const [info, setInfo] = useState<VideoInfo | null>(null)

  // playlist
  const [playlist, setPlaylist] = useState<PlaylistInfo | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [playlistQuality, setPlaylistQuality] = useState('720')

  // download
  const [download, setDownload] = useState<DownloadState | null>(null)
  const esRef = useRef<EventSource | null>(null)
  const queueRef = useRef<Array<{ videoId: string; title: string }>>([])
  const queuePosRef = useRef(0)
  const queueFailedRef = useRef(0)
  const queueQualityRef = useRef(PLAYLIST_QUALITIES[0])

  useEffect(() => () => esRef.current?.close(), [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!url.trim() || loading) return
    setLoading(true)
    setError(null)
    setInfo(null)
    setPlaylist(null)
    setSelectedIds(new Set())
    try {
      if (isPlaylistUrl(url)) {
        const result = await extractPl({ data: url })
        setPlaylist(result)
        setSelectedIds(new Set(result.items.map((i) => i.videoId)))
      } else {
        const result = await extract({ data: url })
        setInfo(result)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Algo deu errado. Tente outro link.')
    } finally {
      setLoading(false)
    }
  }

  function triggerFileDownload(jobId: string, title: string) {
    const a = document.createElement('a')
    a.href = `/api/download?job=${jobId}&t=${encodeURIComponent(title)}`
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  /** Passa para o próximo item da playlist, ou encerra a fila no último. */
  function advanceQueue(queueTotal: number) {
    const nextPos = queuePosRef.current + 1
    if (nextPos >= queueTotal) {
      setDownload((prev) =>
        prev ? { ...prev, queueFinished: true, queueFailed: queueFailedRef.current } : prev,
      )
      return
    }
    queuePosRef.current = nextPos
    const queue = queueRef.current
    setTimeout(() => {
      // Modal fechado (ou outra fila iniciada) durante a espera: não continua.
      if (queueRef.current !== queue) return
      const next = queue[nextPos]
      startSingleDownload(next.videoId, next.title, queueQualityRef.current, queueTotal, nextPos)
    }, 800)
  }

  function startSingleDownload(
    videoId: string,
    title: string,
    quality: { id: string; label: string; kind: 'video' | 'audio'; ext: string },
    queueTotal?: number,
    queuePos?: number,
  ) {
    esRef.current?.close()
    setDownload({ currentTitle: title, quality, percent: 0, status: 'starting', stage: 'Iniciando…', queueTotal, queuePos })

    const es = new EventSource(`/api/progress?v=${videoId}&q=${quality.id}`)
    esRef.current = es

    es.onmessage = (e) => {
      const data = JSON.parse(e.data) as Partial<DownloadState> & { jobId?: string }
      setDownload((prev) =>
        prev
          ? {
              ...prev,
              percent: data.percent ?? prev.percent,
              status: data.status ?? prev.status,
              stage: data.stage ?? prev.stage,
              error: data.error,
            }
          : prev,
      )
      if (data.status === 'done' && data.jobId) {
        es.close()
        triggerFileDownload(data.jobId, title)
        if (queueTotal !== undefined) advanceQueue(queueTotal)
      } else if (data.status === 'error') {
        es.close()
        if (queueTotal !== undefined) {
          queueFailedRef.current += 1
          advanceQueue(queueTotal)
        }
      }
    }

    es.onerror = () => {
      es.close()
      setDownload((prev) =>
        prev && prev.status !== 'done'
          ? { ...prev, status: 'error', error: 'Conexão de progresso perdida.' }
          : prev,
      )
      if (queueTotal !== undefined) {
        queueFailedRef.current += 1
        advanceQueue(queueTotal)
      }
    }
  }

  function handleQualityClick(q: VideoQuality) {
    if (!info) return
    startSingleDownload(info.videoId, info.title, q)
  }

  function startPlaylistQueue() {
    if (!playlist || selectedIds.size === 0) return
    const selectedItems = playlist.items.filter((i) => selectedIds.has(i.videoId))
    const quality = PLAYLIST_QUALITIES.find((q) => q.id === playlistQuality) ?? PLAYLIST_QUALITIES[1]
    queueRef.current = selectedItems.map((i) => ({ videoId: i.videoId, title: i.title }))
    queueQualityRef.current = quality
    queuePosRef.current = 0
    queueFailedRef.current = 0
    const first = queueRef.current[0]
    startSingleDownload(first.videoId, first.title, quality, selectedItems.length, 0)
  }

  function closeModal() {
    esRef.current?.close()
    setDownload(null)
    queueRef.current = []
    queuePosRef.current = 0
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

  const videoQualities = info?.qualities.filter((q) => q.kind === 'video') ?? []
  const audioQualities = info?.qualities.filter((q) => q.kind === 'audio') ?? []

  function renderQuality(q: VideoQuality) {
    return (
      <button
        key={q.id}
        type="button"
        onClick={() => handleQualityClick(q)}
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
          <Download className="h-4 w-4 transition group-hover:text-[var(--yt-red)]" />
        </span>
      </button>
    )
  }

  const downloadFinished =
    download?.queueTotal === undefined ? download?.status === 'done' : !!download.queueFinished

  const allSelected = playlist ? selectedIds.size === playlist.items.length : false

  return (
    <div className="page-wrap flex min-h-screen flex-col items-center justify-start py-12 md:py-20">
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
            placeholder="https://www.youtube.com/watch?v=... ou /playlist?list=..."
            className="h-12 flex-1 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 text-base text-[var(--ink)] outline-none transition focus:border-[var(--yt-red)]"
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
                <span>{playlist.itemCount} vídeos</span>
              </div>
            </div>
          </div>

          {/* Controles */}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={toggleSelectAll}
              className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium transition hover:border-[var(--yt-red)] hover:text-[var(--yt-red)]"
            >
              {allSelected ? 'Desmarcar tudo' : 'Marcar tudo'}
            </button>
            <span className="text-sm text-[var(--ink-soft)]">
              {selectedIds.size} de {playlist.items.length} selecionados
            </span>

            <div className="ml-auto flex items-center gap-2">
              <select
                value={playlistQuality}
                onChange={(e) => setPlaylistQuality(e.target.value)}
                className="h-9 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2 text-sm text-[var(--ink)] outline-none transition focus:border-[var(--yt-red)]"
              >
                {PLAYLIST_QUALITIES.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={startPlaylistQueue}
                disabled={selectedIds.size === 0}
                className="flex h-9 items-center gap-2 rounded-lg bg-[var(--yt-red)] px-4 text-sm font-bold text-white transition hover:bg-[var(--yt-red-dark)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                Baixar selecionados
              </button>
            </div>
          </div>

          {/* Lista de itens */}
          <div className="mt-3 max-h-[28rem] overflow-y-auto rounded-xl border border-[var(--line)]">
            {playlist.items.map((item, idx) => (
              <label
                key={item.videoId}
                className={`flex cursor-pointer items-center gap-3 px-3 py-2.5 transition hover:bg-black/[0.04] ${idx !== 0 ? 'border-t border-[var(--line)]' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={selectedIds.has(item.videoId)}
                  onChange={() => toggleItem(item.videoId)}
                  className="h-4 w-4 shrink-0 accent-[var(--yt-red)]"
                />
                <span className="w-6 shrink-0 text-right text-xs tabular-nums text-[var(--ink-soft)]">
                  {item.index}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium leading-snug">{item.title}</span>
                  {item.duration ? (
                    <span className="text-xs text-[var(--ink-soft)]">{formatDuration(item.duration)}</span>
                  ) : null}
                </span>
              </label>
            ))}
          </div>
        </div>
      )}

      <footer className="mt-auto pt-12 text-center text-xs text-[var(--ink-soft)]">
        Use apenas para conteúdo próprio, com permissão ou licença que permita o download.
      </footer>

      {/* Modal de progresso */}
      {download && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="island-shell w-full max-w-md rounded-2xl p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="island-kicker">
                  {download.queueTotal !== undefined
                    ? `Baixando ${(download.queuePos ?? 0) + 1} de ${download.queueTotal}`
                    : 'Baixando'}
                </p>
                <h3 className="mt-1 line-clamp-2 font-bold leading-snug">{download.currentTitle}</h3>
                <p className="mt-0.5 text-sm text-[var(--ink-soft)]">
                  {download.quality.label} · {download.quality.ext.toUpperCase()}
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="rounded-lg p-1 text-[var(--ink-soft)] transition hover:bg-black/5 hover:text-[var(--ink)]"
                aria-label="Fechar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {download.status === 'error' && !download.queueFinished ? (
              <div className="mt-5 flex items-start gap-2.5 text-sm text-[var(--yt-red-dark)]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{download.error ?? 'Falha no download.'}</span>
              </div>
            ) : (
              <>
                <div className="mt-5 h-3 w-full overflow-hidden rounded-full bg-black/10">
                  <div
                    className="h-full rounded-full bg-[var(--yt-red)] transition-[width] duration-300 ease-out"
                    style={{ width: `${downloadFinished ? 100 : download.percent}%` }}
                  />
                </div>
                <div className="mt-2.5 flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 text-[var(--ink-soft)]">
                    {downloadFinished ? (
                      <CheckCircle2 className="h-4 w-4 text-[var(--ok)]" />
                    ) : (
                      <Loader2 className="h-4 w-4 animate-spin text-[var(--yt-red)]" />
                    )}
                    {!downloadFinished
                      ? download.stage
                      : download.queueTotal === undefined
                        ? 'Download iniciado!'
                        : `${download.queueTotal - (download.queueFailed ?? 0)} de ${download.queueTotal} baixados` +
                          (download.queueFailed ? ` · ${download.queueFailed} com falha` : '')}
                  </span>
                  <span className="font-bold tabular-nums">{downloadFinished ? 100 : download.percent}%</span>
                </div>
                {downloadFinished && (
                  <p className="mt-3 text-xs text-[var(--ink-soft)]">
                    Se o download não começar, verifique a barra de downloads do navegador.
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
