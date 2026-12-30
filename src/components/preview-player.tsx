import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import {
  AlertTriangle,
  FastForward,
  Loader2,
  Pause,
  Play,
  Rewind,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react'

// Só o que usamos da API de incorporação do YouTube.
type YTPlayer = {
  loadVideoById: (id: string) => void
  playVideo: () => void
  pauseVideo: () => void
  stopVideo: () => void
  seekTo: (seconds: number, allowSeekAhead: boolean) => void
  getCurrentTime: () => number
  getDuration: () => number
  destroy: () => void
}
type YTApi = {
  Player: new (
    el: HTMLElement,
    options: {
      width: string
      height: string
      videoId: string
      playerVars: Record<string, number | string>
      events: {
        onReady: () => void
        onStateChange: (e: { data: number }) => void
        onError: (e: { data: number }) => void
      }
    },
  ) => YTPlayer
}
declare global {
  interface Window {
    YT?: YTApi
    onYouTubeIframeAPIReady?: () => void
  }
}

const UNSTARTED = -1
const ENDED = 0
const PLAYING = 1
const PAUSED = 2
const CUED = 5
const SEEK_STEP = 10
// Códigos de erro: removido/privado (100) e incorporação proibida (101, 150).
const BLOCKED = [100, 101, 150]

let apiPromise: Promise<YTApi> | null = null
function loadYouTubeApi(): Promise<YTApi> {
  apiPromise ??= new Promise<YTApi>((resolve, reject) => {
    if (window.YT?.Player) {
      resolve(window.YT)
      return
    }
    window.onYouTubeIframeAPIReady = () => resolve(window.YT!)
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = () => {
      apiPromise = null // permite tentar de novo
      script.remove()
      reject(new Error('API do YouTube indisponível'))
    }
    document.head.appendChild(script)
  })
  return apiPromise
}

/** Carrega o player com antecedência, para o primeiro play ser imediato. */
export function preloadPlayer() {
  loadYouTubeApi().catch(() => {}) // se falhar, o play tenta de novo e mostra o erro
}

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`
}

export type PreviewPlayerHandle = { togglePlay: () => void }

type Props = {
  ref?: Ref<PreviewPlayerHandle>
  title: string
  /** null enquanto o vídeo está sendo procurado. */
  videoId: string | null
  /** Detalhe do vídeo escolhido (título, canal, visualizações). */
  detail?: string
  error?: string
  onPrev?: () => void
  onNext?: () => void
  onClose: () => void
  onPlayingChange?: (playing: boolean) => void
}

const CONTROL =
  'flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink)] transition hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-30'

/** Player flutuante para ouvir/ver o clipe antes de baixar. */
export function PreviewPlayer({
  ref,
  title,
  videoId,
  detail,
  error,
  onPrev,
  onNext,
  onClose,
  onPlayingChange,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<YTPlayer | null>(null)
  const readyRef = useRef(false)
  const videoIdRef = useRef(videoId)
  const onNextRef = useRef(onNext)
  onNextRef.current = onNext

  const [playing, setPlaying] = useState(false)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(0)
  const [playerError, setPlayerError] = useState<string | null>(null)

  const onPlayingChangeRef = useRef(onPlayingChange)
  onPlayingChangeRef.current = onPlayingChange
  useEffect(() => onPlayingChangeRef.current?.(playing), [playing])
  useImperativeHandle(ref, () => ({ togglePlay }))

  useEffect(() => {
    videoIdRef.current = videoId
    setPlayerError(null)
    setPosition(0)
    setDuration(0)

    if (playerRef.current) {
      // Antes do onReady os métodos não existem; ele carrega o vídeo atual sozinho.
      if (!readyRef.current) return
      if (videoId) playerRef.current.loadVideoById(videoId)
      else playerRef.current.stopVideo()
      return
    }
    if (!videoId) return

    let cancelled = false
    loadYouTubeApi()
      .then((YT) => {
        if (cancelled || playerRef.current || !hostRef.current) return
        // A API troca o elemento por um iframe, então ele não pode ser do React.
        const el = document.createElement('div')
        hostRef.current.appendChild(el)
        playerRef.current = new YT.Player(el, {
          width: '100%',
          height: '100%',
          videoId,
          playerVars: { autoplay: 1, playsinline: 1, rel: 0 },
          events: {
            onReady: () => {
              readyRef.current = true
              const current = videoIdRef.current
              if (!current) playerRef.current?.stopVideo()
              else if (current !== videoId) playerRef.current?.loadVideoById(current)
              else playerRef.current?.playVideo()
            },
            onStateChange: ({ data }) => {
              if (data === PLAYING) setPlaying(true)
              if ([UNSTARTED, ENDED, PAUSED, CUED].includes(data)) setPlaying(false)
              if (data === ENDED) onNextRef.current?.()
            },
            onError: ({ data }) => {
              setPlaying(false)
              setPlayerError(
                BLOCKED.includes(data)
                  ? 'O dono do vídeo não deixa tocar fora do YouTube.'
                  : 'O vídeo falhou ao carregar. Clique no play para tentar de novo.',
              )
            },
          },
        })
      })
      .catch(() => {
        if (!cancelled) setPlayerError('Não consegui carregar o player do YouTube.')
      })
    return () => {
      cancelled = true
    }
  }, [videoId])

  useEffect(
    () => () => {
      playerRef.current?.destroy()
      playerRef.current = null
      readyRef.current = false
    },
    [],
  )

  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => {
      const p = playerRef.current
      if (!p) return
      setPosition(p.getCurrentTime())
      setDuration(p.getDuration())
    }, 500)
    return () => clearInterval(timer)
  }, [playing])

  const canControl = !!videoId && !error && !playerError && duration > 0

  function seek(to: number) {
    const target = Math.min(Math.max(0, to), Math.max(0, duration - 1))
    playerRef.current?.seekTo(target, true)
    setPosition(target)
  }

  function togglePlay() {
    const player = playerRef.current
    if (!player || !videoId) return
    if (playerError) {
      setPlayerError(null)
      player.loadVideoById(videoId)
    } else if (playing) player.pauseVideo()
    else player.playVideo()
  }

  const message = error ?? playerError

  return (
    <div
      role="region"
      aria-label="Prévia da música"
      className="preview-player island-shell rounded-2xl p-3"
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold">{title}</p>
          {detail && <p className="truncate text-xs text-[var(--ink-soft)]">{detail}</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar prévia"
          className="rounded-lg p-1 text-[var(--ink-soft)] transition hover:bg-black/5 hover:text-[var(--ink)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black">
        <div ref={hostRef} className="h-full w-full" />
        {(message || !videoId) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black p-4 text-center text-sm text-white">
            {message ? (
              <>
                <AlertTriangle className="h-5 w-5" />
                <span>{message}</span>
                {videoId && (
                  <a
                    href={`https://www.youtube.com/watch?v=${videoId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    Abrir no YouTube
                  </a>
                )}
              </>
            ) : (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                <span>Procurando o clipe no YouTube…</span>
              </>
            )}
          </div>
        )}
      </div>

      <div className="mt-2 flex items-center gap-2 text-xs tabular-nums text-[var(--ink-soft)]">
        <span>{formatTime(position)}</span>
        <input
          type="range"
          min={0}
          max={Math.max(1, Math.floor(duration))}
          value={Math.floor(position)}
          disabled={!canControl}
          onChange={(e) => seek(Number(e.target.value))}
          aria-label="Posição da música"
          className="h-1 min-w-0 flex-1 accent-[var(--yt-red)]"
        />
        <span>{formatTime(duration)}</span>
      </div>

      <div className="mt-1 flex items-center justify-center gap-1">
        <button type="button" onClick={onPrev} disabled={!onPrev} aria-label="Música anterior" title="Música anterior" className={CONTROL}>
          <SkipBack className="h-4 w-4" />
        </button>
        <button type="button" onClick={() => seek(position - SEEK_STEP)} disabled={!canControl} aria-label="Voltar 10 segundos" title="Voltar 10 segundos" className={CONTROL}>
          <Rewind className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={togglePlay}
          disabled={!videoId || !!error}
          aria-label={playing ? 'Pausar' : 'Tocar'}
          title={playing ? 'Pausar' : 'Tocar'}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--yt-red)] text-white transition hover:bg-[var(--yt-red-dark)] disabled:opacity-40"
        >
          {playing ? <Pause className="h-4 w-4 fill-white" /> : <Play className="h-4 w-4 fill-white" />}
        </button>
        <button type="button" onClick={() => seek(position + SEEK_STEP)} disabled={!canControl} aria-label="Avançar 10 segundos" title="Avançar 10 segundos" className={CONTROL}>
          <FastForward className="h-4 w-4" />
        </button>
        <button type="button" onClick={onNext} disabled={!onNext} aria-label="Próxima música" title="Próxima música" className={CONTROL}>
          <SkipForward className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}
