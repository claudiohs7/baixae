/** Perfis de AVI (MPEG-4/Xvid + MP3) para som automotivo e DVD. */
export const AVI_AUDIO_KBPS = 192

export type AviProfile = { id: string; height: number; videoKbps: number }

/** Da maior para a menor definição. */
export const AVI_PROFILES: AviProfile[] = [
  { id: 'avi720', height: 720, videoKbps: 3500 },
  { id: 'avi480', height: 480, videoKbps: 2000 },
  { id: 'avi360', height: 360, videoKbps: 1200 },
  { id: 'avi240', height: 240, videoKbps: 700 },
]

export function findAviProfile(id: string): AviProfile | undefined {
  return AVI_PROFILES.find((p) => p.id === id)
}

/**
 * Perfis que fazem sentido para as alturas do vídeo, sem ampliar a imagem.
 * Vídeos de cinema têm alturas como 450 ou 338; elas contam como 480 e 360.
 */
export function aviProfilesFor(heights: number[]): AviProfile[] {
  return AVI_PROFILES.filter((p, i) => {
    const below = AVI_PROFILES[i + 1]?.height ?? 0
    return heights.some((h) => h <= p.height && h > below)
  })
}
