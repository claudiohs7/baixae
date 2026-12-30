// Regras puras do Spotify: ler o link e escolher o vídeo do YouTube equivalente.
// O áudio NÃO vem do Spotify: só nome, artistas e duração, usados na busca.

export type SpotifyRef = { type: 'track' | 'playlist' | 'album'; id: string }

export type SpotifyTrack = {
  title: string
  artists: string[]
  /** Duração em segundos. */
  duration: number
}

export type SearchCandidate = {
  id: string
  title?: string | null
  channel?: string | null
  duration?: number | null
  view_count?: number | null
}

/** Aceita links de música, playlist e álbum (com ou sem /intl-pt/ e ?si=). */
export function parseSpotifyUrl(value: string): SpotifyRef | null {
  try {
    const u = new URL(value.trim())
    if (u.hostname !== 'open.spotify.com') return null
    const m = u.pathname.match(
      /^\/(?:intl-[a-z-]+\/)?(track|playlist|album)\/([A-Za-z0-9]{22})\/?$/i,
    )
    return m ? { type: m[1].toLowerCase() as SpotifyRef['type'], id: m[2] } : null
  } catch {
    return null
  }
}

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Fração das palavras de `wanted` presentes em `text` (0 a 1). */
function overlap(wanted: string, text: string): number {
  const words = normalize(wanted).split(' ').filter(Boolean)
  if (words.length === 0) return 0
  const have = new Set(normalize(text).split(' '))
  return words.filter((w) => have.has(w)).length / words.length
}

// Versões que não são a música/clipe original.
const UNWANTED =
  /\b(cover|karaoke|playback|instrumental|fitdance|coreografia|choreography|reacao|reagindo|react|reaction|tutorial|cifra|speed|sped|slowed|reverb|8d|letra|lyrics?|remix|nightcore|(?:com|mais) grave|grave batendo|bass ?boost(?:ed)?)\b/g

/** Versão alterada ou de outra pessoa (cover, karaokê, remix, com grave...). */
export function isOtherVersion(track: SpotifyTrack, c: SearchCandidate): boolean {
  return (normalize(`${c.title ?? ''} ${c.channel ?? ''}`).match(UNWANTED) ?? []).some(
    (w) => !normalize(track.title).includes(w),
  )
}

// Vídeos sem imagem de verdade (capa parada). Canais "- Topic" são gerados pelo YouTube
// só com a capa do álbum.
const STATIC_IMAGE =
  /\b(topic|visualizer|visualiser|audio oficial|official audio|audio only|pseudo ?video|capa)\b/

/** O próprio título/canal diz que não é clipe (ex.: "Áudio Oficial" com capa animada). */
export function isAudioOnlyByTitle(track: SpotifyTrack, c: SearchCandidate): boolean {
  const hit = normalize(`${c.title ?? ''} ${c.channel ?? ''}`).match(STATIC_IMAGE)
  return !!hit && !normalize(track.title).includes(hit[0])
}

/** Título sem "- Ao Vivo" e "(feat. ...)", que os vídeos escrevem de outro jeito ou omitem. */
const coreTitle = (title: string) =>
  title
    .replace(/[([]\s*(feat|ft|part|com)\b[^)\]]*[)\]]/gi, ' ')
    .replace(/\s+-\s+ao vivo.*$/i, ' ')
    .trim() || title

/**
 * Vídeos que são desta faixa, do MAIS VISTO para o menos visto. Covers, letras, coreografias
 * e áudios com capa vão para o fim, por mais vistos que sejam.
 */
export function rankMatches(
  track: SpotifyTrack,
  candidates: SearchCandidate[],
): SearchCandidate[] {
  const title = coreTitle(track.title)
  const wanted = normalize(title)
  const matches = new Map<
    string,
    { candidate: SearchCandidate; titleScore: number; secondary: boolean }
  >()

  for (const c of candidates) {
    if (!c.duration) continue
    const diff = Math.abs(c.duration - track.duration)
    if (diff > Math.max(30, track.duration * 0.2)) continue

    const text = `${c.title ?? ''} ${c.channel ?? ''}`
    const titleScore = overlap(title, c.title ?? '')
    const artistScore = Math.max(0, ...track.artists.map((a) => overlap(a, text)))
    // Título longo ou numerado ("Resenha 062") e idêntico basta: esses vídeos nem sempre
    // citam os artistas.
    const distinctive =
      titleScore === 1 && (wanted.split(' ').length >= 4 || /\d{2,}/.test(wanted))
    if (titleScore < 0.5 || (artistScore < 0.5 && !distinctive)) continue

    const unwanted = isOtherVersion(track, c)
    // Canal do artista + mesma duração: é a música, mesmo com o título abreviado.
    const sameRecording =
      diff <= 5 && track.artists.some((a) => overlap(a, c.channel ?? '') === 1)
    matches.set(c.id, {
      candidate: c,
      titleScore: sameRecording ? 1 : titleScore,
      secondary: unwanted || isAudioOnlyByTitle(track, c),
    })
  }

  // Só disputam em visualizações os vídeos com o título tão parecido quanto o melhor deles;
  // sem isso, um sucesso maior do mesmo artista ganharia da música pedida.
  const all = [...matches.values()]
  const bestTitle = Math.max(0, ...all.map((m) => m.titleScore))
  const tier = (m: (typeof all)[number]) =>
    (m.secondary ? 2 : 0) + (m.titleScore < bestTitle - 0.1 ? 1 : 0)
  return all
    .sort(
      (a, b) =>
        tier(a) - tier(b) || (b.candidate.view_count ?? 0) - (a.candidate.view_count ?? 0),
    )
    .map((m) => m.candidate)
}
