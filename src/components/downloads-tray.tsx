import { useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Loader2, RotateCcw, X } from 'lucide-react'
import type { DownloadRequest, DownloadTask } from '#/lib/use-downloads'

const ORDER: Record<DownloadTask['status'], number> = { active: 0, error: 1, waiting: 2, done: 3 }
const ICON_BUTTON =
  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--ink-soft)] transition hover:bg-black/5 hover:text-[var(--ink)]'

type Props = {
  tasks: DownloadTask[]
  onRetry: (requests: DownloadRequest[]) => void
  onRemove: (ids: number[]) => void
}

/** Resumo dos downloads no canto da tela; não bloqueia o resto da página. */
export function DownloadsTray({ tasks, onRetry, onRemove }: Props) {
  const [open, setOpen] = useState(false)
  if (tasks.length === 0) return null

  const count = (status: DownloadTask['status']) => tasks.filter((t) => t.status === status).length
  const active = count('active')
  const waiting = count('waiting')
  const failed = count('error')
  const done = count('done')
  const running = active + waiting > 0
  const pending = tasks.filter((t) => t.status === 'active' || t.status === 'waiting')
  const percent = running
    ? Math.round(pending.reduce((sum, t) => sum + t.percent, 0) / pending.length)
    : 100
  const summary = [
    active > 0 && `Baixando ${active}`,
    waiting > 0 && `${waiting} na fila`,
    done > 0 && `${done} ${done === 1 ? 'pronto' : 'prontos'}`,
    failed > 0 && `${failed} com falha`,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <section
      aria-label="Downloads"
      className="downloads-tray overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)] shadow-[0_10px_30px_rgba(0,0,0,0.18)]"
    >
      <div className="flex items-center gap-1 pr-2">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2.5 px-4 py-3 text-left text-sm font-bold"
        >
          {running ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--yt-red)]" />
          ) : failed > 0 ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--yt-red-dark)]" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--ok)]" />
          )}
          <span className="min-w-0 flex-1 truncate">{summary}</span>
          {open ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronUp className="h-4 w-4 shrink-0" />}
        </button>
        {!running && (
          <button
            type="button"
            onClick={() => onRemove(tasks.map((t) => t.id))}
            aria-label="Fechar downloads"
            className={ICON_BUTTON}
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      {running && (
        <div className="h-1 bg-black/10">
          <div
            className="h-full bg-[var(--yt-red)] transition-[width] duration-300"
            style={{ width: `${percent}%` }}
          />
        </div>
      )}

      {open && (
        <>
          <ul className="max-h-64 overflow-y-auto border-t border-[var(--line)]">
            {[...tasks]
              .sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.id - b.id)
              .map((t) => (
                <li key={t.id} className="flex items-center gap-1 py-1.5 pl-4 pr-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{t.title}</p>
                    <p
                      className={`text-xs ${t.status === 'error' ? 'text-[var(--yt-red-dark)]' : 'truncate text-[var(--ink-soft)]'}`}
                    >
                      {[
                        `${t.quality.label} ${t.quality.label.toLowerCase().includes(t.quality.ext) ? '' : t.quality.ext.toUpperCase()}`.trim(),
                        t.status === 'done' ? 'Pronto' : (t.error ?? t.stage),
                        t.status === 'active' && t.percent > 0 && `${t.percent}%`,
                        t.note,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  {t.status === 'error' && (
                    <button
                      type="button"
                      onClick={() => onRetry([t])}
                      aria-label={`Tentar de novo: ${t.title}`}
                      title="Tentar de novo"
                      className={ICON_BUTTON}
                    >
                      <RotateCcw className="h-4 w-4" />
                    </button>
                  )}
                  {t.status !== 'done' && (
                    <button
                      type="button"
                      onClick={() => onRemove([t.id])}
                      aria-label={`Cancelar ${t.title}`}
                      title={t.status === 'error' ? 'Tirar da lista' : 'Cancelar'}
                      className={ICON_BUTTON}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </li>
              ))}
          </ul>
          {pending.length > 1 && (
            <button
              type="button"
              onClick={() => onRemove(pending.map((t) => t.id))}
              className="w-full border-t border-[var(--line)] py-2.5 text-sm font-medium text-[var(--ink-soft)] transition hover:text-[var(--yt-red)]"
            >
              Cancelar tudo
            </button>
          )}
        </>
      )}
    </section>
  )
}
