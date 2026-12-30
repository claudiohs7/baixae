import { createFileRoute } from '@tanstack/react-router'

const CONTENT_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  avi: 'video/x-msvideo',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  opus: 'audio/opus',
}

/** Remove caracteres problemáticos do nome do arquivo. */
function sanitize(name: string): string {
  const clean = name
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
  return clean || 'video'
}

/** Content-Disposition com fallback ASCII + variante UTF-8 (RFC 5987). */
function contentDisposition(filename: string): string {
  const asciiFallback = filename.replace(/[^\x20-\x7E]/g, '_')
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`
}

export const Route = createFileRoute('/api/download')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url)
        const jobId = url.searchParams.get('job') ?? ''
        const title = sanitize(url.searchParams.get('t') ?? 'video')

        if (!jobId) {
          return new Response('Job não informado.', { status: 400 })
        }

        const { openJobFile } = await import('#/lib/jobs')
        const file = openJobFile(jobId)
        if (!file) {
          return new Response('Arquivo não está pronto ou expirou.', { status: 409 })
        }

        const filename = `${title}.${file.ext}`
        return new Response(file.stream, {
          headers: {
            'Content-Type': CONTENT_TYPES[file.ext] ?? 'application/octet-stream',
            'Content-Length': String(file.size),
            'Content-Disposition': contentDisposition(filename),
            'Cache-Control': 'no-store',
          },
        })
      },
    },
  },
})
