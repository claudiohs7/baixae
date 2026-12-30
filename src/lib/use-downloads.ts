import { useEffect, useRef, useState } from 'react'

/** Downloads simultâneos por pessoa; os demais esperam a vez. */
const MAX_ACTIVE = 3

export type DownloadQuality = { id: string; label: string; kind: 'video' | 'audio'; ext: string }

/** Vídeo do YouTube a baixar, com um aviso opcional (ex.: "só a capa"). */
export type DownloadSource = { videoId: string; note?: string }

export type DownloadRequest = {
  /** Item da tela a que o download pertence, para mostrar o andamento nele. */
  itemId: string
  title: string
  quality: DownloadQuality
  /** Descobre o vídeo; null = não encontrado. */
  resolve: () => Promise<DownloadSource | null>
}

export type DownloadTask = DownloadRequest & {
  id: number
  status: 'waiting' | 'active' | 'done' | 'error'
  percent: number
  stage: string
  note?: string
  error?: string
}

type Progress = {
  jobId?: string
  percent?: number
  status?: string
  stage?: string
  error?: string
}

const isPending = (t: DownloadTask) => t.status === 'waiting' || t.status === 'active'

function saveFile(jobId: string, title: string) {
  const a = document.createElement('a')
  a.href = `/api/download?job=${jobId}&t=${encodeURIComponent(title)}`
  // Sem isto cada clique é uma navegação, e um download cancelaria o outro.
  a.download = ''
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/** Fila de downloads em segundo plano, vários ao mesmo tempo. */
export function useDownloads() {
  const [tasks, setTasks] = useState<DownloadTask[]>([])
  const tasksRef = useRef<DownloadTask[]>([])
  const streamsRef = useRef(new Map<number, EventSource>())
  const nextIdRef = useRef(1)

  useEffect(() => {
    const streams = streamsRef.current
    return () => streams.forEach((es) => es.close())
  }, [])

  function commit(next: DownloadTask[]) {
    tasksRef.current = next
    setTasks(next)
  }

  function update(id: number, patch: Partial<DownloadTask>) {
    commit(tasksRef.current.map((t) => (t.id === id ? { ...t, ...patch } : t)))
  }

  const exists = (id: number) => tasksRef.current.some((t) => t.id === id)

  function finish(id: number, patch: Partial<DownloadTask>) {
    streamsRef.current.get(id)?.close()
    streamsRef.current.delete(id)
    update(id, patch)
    startNext()
  }

  function startNext() {
    const free = MAX_ACTIVE - tasksRef.current.filter((t) => t.status === 'active').length
    const next = tasksRef.current.filter((t) => t.status === 'waiting').slice(0, Math.max(0, free))
    for (const task of next) {
      update(task.id, { status: 'active', stage: 'Procurando…' })
      void run(task)
    }
  }

  async function run({ id, title, quality, resolve }: DownloadTask) {
    const source = await resolve().catch(() => null)
    if (!exists(id)) return // cancelado durante a busca
    if (!source) {
      finish(id, { status: 'error', error: 'Não achei um vídeo confiável dessa música.' })
      return
    }
    update(id, { stage: 'Iniciando…', note: source.note })

    const es = new EventSource(`/api/progress?v=${source.videoId}&q=${quality.id}`)
    streamsRef.current.set(id, es)
    es.onmessage = (e) => {
      const data = JSON.parse(e.data) as Progress
      if (data.status === 'done' && data.jobId) {
        saveFile(data.jobId, title)
        finish(id, { status: 'done', percent: 100 })
      } else if (data.status === 'error') {
        finish(id, { status: 'error', error: data.error ?? 'Falha no download.' })
      } else {
        const current = tasksRef.current.find((t) => t.id === id)
        const percent = data.percent ?? current?.percent ?? 0
        const stage = data.stage ?? current?.stage ?? ''
        if (current?.percent !== percent || current.stage !== stage) update(id, { percent, stage })
      }
    }
    es.onerror = () => finish(id, { status: 'error', error: 'A conexão caiu durante o download.' })
  }

  /** Põe na fila; ignora o que já está baixando na mesma qualidade. */
  function add(requests: DownloadRequest[]) {
    const same = (t: DownloadRequest, r: DownloadRequest) =>
      t.itemId === r.itemId && t.quality.id === r.quality.id
    const fresh = requests.filter((r) => !tasksRef.current.some((t) => isPending(t) && same(t, r)))
    commit([
      // Baixar de novo substitui o registro anterior (pronto ou com falha).
      ...tasksRef.current.filter((t) => isPending(t) || !fresh.some((r) => same(t, r))),
      ...fresh.map((r) => ({
        ...r,
        id: nextIdRef.current++,
        status: 'waiting' as const,
        percent: 0,
        stage: 'Na fila',
        note: undefined,
        error: undefined,
      })),
    ])
    startNext()
  }

  function remove(ids: number[]) {
    for (const id of ids) {
      streamsRef.current.get(id)?.close()
      streamsRef.current.delete(id)
    }
    commit(tasksRef.current.filter((t) => !ids.includes(t.id)))
    startNext()
  }

  return { tasks, add, remove }
}
