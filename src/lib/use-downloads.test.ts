// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { useDownloads } from './use-downloads'

class FakeStream {
  static all: FakeStream[] = []
  onmessage?: (e: { data: string }) => void
  onerror?: () => void
  closed = false
  constructor(public url: string) {
    FakeStream.all.push(this)
  }
  close() {
    this.closed = true
  }
  send(data: object) {
    act(() => this.onmessage?.({ data: JSON.stringify(data) }))
  }
}

const quality = { id: '360', label: '360p', kind: 'video' as const, ext: 'mp4' }
const request = (n: number, found = true) => ({
  itemId: `i${n}`,
  title: `Música ${n}`,
  quality,
  resolve: async () => (found ? { videoId: `v${n}` } : null),
})
const statuses = (h: { current: ReturnType<typeof useDownloads> }) => h.current.tasks.map((t) => t.status)

beforeEach(() => {
  FakeStream.all = []
  vi.stubGlobal('EventSource', FakeStream)
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('baixa 3 por vez e chama o próximo quando um termina', async () => {
  const { result } = renderHook(() => useDownloads())
  await act(async () => result.current.add([1, 2, 3, 4].map((n) => request(n))))
  expect(statuses(result)).toEqual(['active', 'active', 'active', 'waiting'])
  await act(async () => FakeStream.all[1].onmessage?.({ data: '{"status":"done","jobId":"j"}' }))
  expect(statuses(result)).toEqual(['active', 'done', 'active', 'active'])
  expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce()
})

test('não repete o que já está baixando; falha pode ser tentada de novo', async () => {
  const { result } = renderHook(() => useDownloads())
  await act(async () => result.current.add([request(1)]))
  await act(async () => result.current.add([request(1)]))
  expect(result.current.tasks).toHaveLength(1)
  FakeStream.all[0].send({ status: 'error', error: 'x' })
  expect(statuses(result)).toEqual(['error'])
  await act(async () => result.current.add([result.current.tasks[0]]))
  expect(result.current.tasks).toHaveLength(1)
  expect(result.current.tasks[0]).toMatchObject({ status: 'active', error: undefined })
})

test('cancelar libera a vaga; não encontrado vira falha', async () => {
  const { result } = renderHook(() => useDownloads())
  await act(async () => result.current.add([request(1), request(2, false), request(3), request(4)]))
  expect(statuses(result)).toEqual(['active', 'error', 'active', 'active'])
  await act(async () => result.current.remove([result.current.tasks[0].id]))
  expect(FakeStream.all[0].closed).toBe(true)
  expect(statuses(result)).toEqual(['error', 'active', 'active'])
})
