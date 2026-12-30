// Guarda a última tela no navegador, para recarregar a página sem perder as marcações.
import type { PlaylistInfo, VideoInfo, VideoMatch } from './youtube'

const KEY = 'baixae:ultima-tela'
const VERSION = 1
/** Depois disso os clipes são procurados de novo: podem ter saído do ar. */
const MATCHES_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000

export type SavedState = {
  url: string
  info: VideoInfo | null
  playlist: PlaylistInfo | null
  selectedIds: string[]
  quality: string
  matches: Record<string, VideoMatch>
}

export function loadState(): SavedState | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as
      | (SavedState & { version: number; matchesSince: number })
      | null
    if (saved?.version !== VERSION) return null
    const expired = Date.now() - saved.matchesSince > MATCHES_MAX_AGE_MS
    return { ...saved, matches: expired ? {} : saved.matches }
  } catch {
    return null // dados corrompidos ou navegador sem armazenamento
  }
}

export function saveState(state: SavedState) {
  try {
    const old = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    // A idade conta da primeira busca desta playlist, não da última marcação.
    const samePlaylist =
      old?.version === VERSION &&
      old.playlist?.playlistId === state.playlist?.playlistId &&
      Date.now() - old.matchesSince <= MATCHES_MAX_AGE_MS
    const matchesSince = samePlaylist ? old.matchesSince : Date.now()
    localStorage.setItem(KEY, JSON.stringify({ ...state, version: VERSION, matchesSince }))
  } catch {
    // sem espaço ou bloqueado: o app funciona igual, só não lembra
  }
}
