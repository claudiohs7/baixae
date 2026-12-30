import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { loadState, saveState, type SavedState } from './saved-state'

const match = { videoId: 'v', title: 't', channel: 'c', views: 1, still: false }
const state: SavedState = {
  url: 'https://open.spotify.com/playlist/x',
  info: null,
  playlist: { source: 'spotify', playlistId: 'x', title: 'X', uploader: null, itemCount: 0, items: [] },
  selectedIds: ['a', 'b'],
  quality: 'avi480',
  matches: { 'a:true': match },
}

beforeEach(() => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('devolve o que foi salvo', () => {
  expect(loadState()).toBeNull()
  saveState(state)
  expect(loadState()).toMatchObject(state)
})

test('clipes velhos são descartados, as marcações não', () => {
  vi.useFakeTimers({ now: 0 })
  saveState(state)
  vi.setSystemTime(2 * 86_400_000)
  saveState(state) // marcar algo depois não renova os clipes
  vi.setSystemTime(4 * 86_400_000)
  expect(loadState()).toMatchObject({ selectedIds: ['a', 'b'], matches: {} })
})

test('dados corrompidos ou armazenamento bloqueado não quebram', () => {
  localStorage.setItem('baixae:ultima-tela', '{ruim')
  expect(loadState()).toBeNull()
  vi.stubGlobal('localStorage', undefined)
  expect(loadState()).toBeNull()
  expect(() => saveState(state)).not.toThrow()
})
