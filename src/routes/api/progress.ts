import { createFileRoute } from '@tanstack/react-router'
import { findAviProfile } from '#/lib/avi'

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

export const Route = createFileRoute('/api/progress')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url)
        const videoId = url.searchParams.get('v') ?? ''
        const quality = url.searchParams.get('q') ?? ''

        if (!VIDEO_ID.test(videoId)) {
          return new Response('ID inválido.', { status: 400 })
        }
        if (quality !== 'audio' && quality !== 'mp3' && !findAviProfile(quality) && !/^\d{2,4}$/.test(quality)) {
          return new Response('Qualidade inválida.', { status: 400 })
        }

        const { startJob, getJob } = await import('#/lib/jobs')
        const jobId = startJob(videoId, quality)

        const encoder = new TextEncoder()
        const stream = new ReadableStream({
          async start(controller) {
            const send = (obj: unknown) =>
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`))

            send({ jobId, percent: 0, status: 'starting', stage: 'Iniciando…' })

            while (true) {
              const job = getJob(jobId)
              if (!job) {
                send({ status: 'error', error: 'Sessão de download perdida.' })
                break
              }
              send({
                jobId,
                percent: job.percent,
                status: job.status,
                stage: job.stage,
                error: job.error,
              })
              if (job.status === 'done' || job.status === 'error') break
              await new Promise((r) => setTimeout(r, 300))
            }
            controller.close()
          },
        })

        return new Response(stream, {
          headers: {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-store, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
          },
        })
      },
    },
  },
})
