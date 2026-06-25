// ⚠️ Módulo SERVER-ONLY. Gerencia downloads como "jobs" com progresso ao vivo.
// Carregado só via `await import('#/lib/jobs')` de dentro de handlers de servidor.
import { spawn } from 'node:child_process'
import { mkdtempSync, createReadStream, promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { resolveBinaries, ytdlpExtraArgs } from './bin'

const BASE_ARGS = ['--no-warnings', '--no-playlist', '--no-check-certificates']

export type JobStatus = 'starting' | 'downloading' | 'processing' | 'done' | 'error'

export type Job = {
  id: string
  percent: number
  status: JobStatus
  stage: string
  filePath?: string
  ext?: string
  size?: number
  error?: string
  tmpDir: string
}

const jobs = new Map<string, Job>()
const TEN_MINUTES = 10 * 60 * 1000

function cleanupDir(dir: string) {
  void fsp.rm(dir, { recursive: true, force: true }).catch(() => {})
}

export function getJob(id: string): Job | undefined {
  return jobs.get(id)
}

/** Chamado depois que o arquivo é entregue: remove o registro e o temporário. */
export function disposeJob(id: string) {
  const job = jobs.get(id)
  if (job) {
    cleanupDir(job.tmpDir)
    jobs.delete(id)
  }
}

function buildFormatArgs(quality: string, output: string): string[] {
  if (quality === 'audio') {
    return ['-f', 'ba[ext=m4a]/ba/bestaudio', '-o', output]
  }
  if (quality === 'mp3') {
    return [
      '-f', 'ba/bestaudio',
      '-x', '--audio-format', 'mp3', '--audio-quality', '192K',
      '-o', output,
    ]
  }
  const h = Number(quality)
  const format =
    `bv*[height<=${h}][vcodec^=avc1]+ba[ext=m4a]/` +
    `bv*[height<=${h}][ext=mp4]+ba[ext=m4a]/` +
    `b[height<=${h}][ext=mp4]/` +
    `bv*[height<=${h}]+ba[ext=m4a]/` +
    `bv*[height<=${h}]+ba/b[height<=${h}]`
  return ['-f', format, '--merge-output-format', 'mp4', '-o', output]
}

const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '')

/** Inicia o download em background e devolve o id do job imediatamente. */
export function startJob(videoId: string, quality: string): string {
  const id = randomUUID()
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'ytdl-'))
  const output = path.join(tmpDir, 'media.%(ext)s')
  const job: Job = { id, percent: 0, status: 'starting', stage: 'Iniciando…', tmpDir }
  jobs.set(id, job)

  void launch(job, videoId, quality, output, tmpDir)

  // Faxina de segurança: se o usuário nunca baixar, descarta após 10 min.
  setTimeout(() => {
    if (jobs.has(id)) disposeJob(id)
  }, TEN_MINUTES)

  return id
}

async function launch(
  job: Job,
  videoId: string,
  quality: string,
  output: string,
  tmpDir: string,
) {
  let ytdlp: string
  let ffmpeg: string
  try {
    ;({ ytdlp, ffmpeg } = await resolveBinaries())
  } catch {
    job.status = 'error'
    job.error = 'Não foi possível localizar o yt-dlp/ffmpeg no servidor.'
    cleanupDir(tmpDir)
    return
  }

  const url = `https://www.youtube.com/watch?v=${videoId}`
  const isVideo = quality !== 'audio' && quality !== 'mp3'
  const segments = isVideo ? 2 : 1 // vídeo = baixa vídeo + áudio (2 fases) antes de juntar
  let segIndex = 0
  let lastRaw = 0

  const args = [
    ...buildFormatArgs(quality, output),
    '--newline',
    '--progress-template',
    'PROG:%(progress._percent_str)s',
    '--ffmpeg-location', ffmpeg,
    ...ytdlpExtraArgs(),
    ...BASE_ARGS,
    url,
  ]

  const handleLine = (rawLine: string) => {
    const line = stripAnsi(rawLine)
    const m = line.match(/PROG:\s*([\d.]+)/)
    if (m) {
      const raw = parseFloat(m[1])
      if (raw + 5 < lastRaw) segIndex = Math.min(segIndex + 1, segments - 1)
      lastRaw = raw
      const overall = ((segIndex + raw / 100) / segments) * 90
      job.percent = Math.min(90, Math.max(job.percent, Math.round(overall)))
      job.status = 'downloading'
      job.stage =
        segments > 1 ? (segIndex === 0 ? 'Baixando vídeo…' : 'Baixando áudio…') : 'Baixando áudio…'
      return
    }
    if (/Merging|ExtractAudio|Fixing|Remux|Converting/i.test(line)) {
      job.status = 'processing'
      job.stage = quality === 'mp3' ? 'Convertendo para MP3…' : 'Juntando áudio e vídeo…'
      job.percent = Math.max(job.percent, 95)
    }
  }

  const child = spawn(ytdlp, args, { windowsHide: true })
  job.status = 'downloading'
  job.stage = 'Baixando…'

  let buf = ''
  const consume = (chunk: Buffer) => {
    buf += chunk.toString('utf8')
    let idx: number
    while ((idx = buf.indexOf('\n')) >= 0) {
      handleLine(buf.slice(0, idx))
      buf = buf.slice(idx + 1)
    }
  }
  child.stdout.on('data', consume)
  child.stderr.on('data', consume)

  child.on('error', () => {
    job.status = 'error'
    job.error = 'Não foi possível iniciar o download.'
    cleanupDir(tmpDir)
  })

  child.on('close', async (code) => {
    if (job.status === 'error') return
    if (code !== 0) {
      job.status = 'error'
      job.error = 'Falha ao baixar. Tente outra qualidade.'
      cleanupDir(tmpDir)
      return
    }
    try {
      const files = await fsp.readdir(tmpDir)
      if (files.length === 0) throw new Error('sem arquivo')
      const filePath = path.join(tmpDir, files[0])
      const stat = await fsp.stat(filePath)
      job.filePath = filePath
      job.ext = path.extname(filePath).slice(1).toLowerCase() || (isVideo ? 'mp4' : 'm4a')
      job.size = stat.size
      job.percent = 100
      job.status = 'done'
      job.stage = 'Concluído'
    } catch {
      job.status = 'error'
      job.error = 'Falha ao finalizar o arquivo.'
      cleanupDir(tmpDir)
    }
  })
}

/** Stream do arquivo pronto + limpeza ao terminar. Retorna null se indisponível. */
export function openJobFile(
  id: string,
): { stream: ReadableStream; size: number; ext: string } | null {
  const job = jobs.get(id)
  if (!job || job.status !== 'done' || !job.filePath || job.size == null) return null
  const nodeStream = createReadStream(job.filePath)
  const done = () => disposeJob(id)
  nodeStream.on('close', done)
  nodeStream.on('error', done)
  return {
    stream: Readable.toWeb(nodeStream) as unknown as ReadableStream,
    size: job.size,
    ext: job.ext ?? 'mp4',
  }
}
