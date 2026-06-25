import { useEffect, useRef, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  Music,
  Play,
  User,
  Video,
  X,
} from 'lucide-react'
import { extractVideo, type VideoInfo, type VideoQuality } from '#/lib/youtube'

export const Route = createFileRoute('/')({ component: Home })

type DownloadState = {
  quality: VideoQuality
  percent: number
  status: 'starting' | 'downloading' | 'processing' | 'done' | 'error'
  stage: string
  error?: string
}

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
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<VideoInfo | null>(null)
  const [download, setDownload] = useState<DownloadState | null>(null)
  const esRef = useRef<EventSource | null>(null)

  useEffect(() => () => esRef.current?.close(), [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!url.trim() || loading) return
    setLoading(true)
    setError(null)
    setInfo(null)
    try {
      const result = await extract({ data: url })
      setInfo(result)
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

  function startDownload(q: VideoQuality) {
    if (!info) return
    esRef.current?.close()
    setDownload({ quality: q, percent: 0, status: 'starting', stage: 'Iniciando…' })

    const es = new EventSource(`/api/progress?v=${info.videoId}&q=${q.id}`)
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
        triggerFileDownload(data.jobId, info.title)
      } else if (data.status === 'error') {
        es.close()
      }
    }

    es.onerror = () => {
      es.close()
      setDownload((prev) =>
        prev && prev.status !== 'done'
          ? { ...prev, status: 'error', error: 'Conexão de progresso perdida.' }
          : prev,
      )
    }
  }

  function closeModal() {
    esRef.current?.close()
    setDownload(null)
  }

  const videoQualities = info?.qualities.filter((q) => q.kind === 'video') ?? []
  const audioQualities = info?.qualities.filter((q) => q.kind === 'audio') ?? []

  function renderQuality(q: VideoQuality) {
    return (
      <button
        key={q.id}
        type="button"
        onClick={() => startDownload(q)}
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
            placeholder="https://www.youtube.com/watch?v=..."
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

      {/* Resultado */}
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

      <footer className="mt-auto pt-12 text-center text-xs text-[var(--ink-soft)]">
        Use apenas para conteúdo próprio, com permissão ou licença que permita o download.
      </footer>

      {/* Modal de progresso */}
      {download && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="island-shell w-full max-w-md rounded-2xl p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="island-kicker">Baixando</p>
                <h3 className="mt-1 line-clamp-2 font-bold leading-snug">{info?.title}</h3>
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

            {download.status === 'error' ? (
              <div className="mt-5 flex items-start gap-2.5 text-sm text-[var(--yt-red-dark)]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{download.error ?? 'Falha no download.'}</span>
              </div>
            ) : (
              <>
                <div className="mt-5 h-3 w-full overflow-hidden rounded-full bg-black/10">
                  <div
                    className="h-full rounded-full bg-[var(--yt-red)] transition-[width] duration-300 ease-out"
                    style={{ width: `${download.percent}%` }}
                  />
                </div>
                <div className="mt-2.5 flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 text-[var(--ink-soft)]">
                    {download.status === 'done' ? (
                      <CheckCircle2 className="h-4 w-4 text-[var(--ok)]" />
                    ) : (
                      <Loader2 className="h-4 w-4 animate-spin text-[var(--yt-red)]" />
                    )}
                    {download.status === 'done' ? 'Download iniciado!' : download.stage}
                  </span>
                  <span className="font-bold tabular-nums">{download.percent}%</span>
                </div>
                {download.status === 'done' && (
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
