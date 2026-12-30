// ⚠️ Módulo SERVER-ONLY. Gerencia downloads como "jobs" com progresso ao vivo.
// Carregado só via `await import('#/lib/jobs')` de dentro de handlers de servidor.
import { spawn } from 'node:child_process'
import { mkdtempSync, createReadStream, promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { AVI_AUDIO_KBPS, findAviProfile, type AviProfile } from './avi'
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

function aviArgs({ videoKbps }: AviProfile): string {
  const maxrate = Math.round(videoKbps * 1.5)
  return (
    '-c:v mpeg4 -vtag XVID -vf scale=trunc(iw/2)*2:trunc(ih/2)*2 -fpsmax 30 -pix_fmt yuv420p ' +
    `-b:v ${videoKbps}k -maxrate ${maxrate}k -bufsize ${maxrate}k ` +
    `-c:a libmp3lame -b:a ${AVI_AUDIO_KBPS}k -ar 44100 -ac 2`
  )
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
  const avi = findAviProfile(quality)
  const h = avi ? avi.height : Number(quality)
  // Primeiro a altura EXATA: o YouTube só tem avc1 até 1080p, então pedir
  // "avc1 até 2160p" devolvia 1080p. A ordem espelha pickVideo() em downloader.ts.
  const format =
    `bv[height=${h}][vcodec^=avc1][protocol=https]+ba[ext=m4a]/` +
    `bv[height=${h}][ext=mp4][protocol=https]+ba[ext=m4a]/` +
    `bv[height=${h}]+ba[ext=m4a]/` +
    `bv*[height<=${h}][vcodec^=avc1]+ba[ext=m4a]/` +
    `bv*[height<=${h}][ext=mp4]+ba[ext=m4a]/` +
    `b[height<=${h}][ext=mp4]/` +
    `bv*[height<=${h}]+ba[ext=m4a]/` +
    `bv*[height<=${h}]+ba/b[height<=${h}]`
  const args = ['-f', format, '--merge-output-format', 'mp4', '-o', output]
  // AVI para som automotivo/DVD: esses aparelhos só leem MPEG-4 ASP (Xvid) + MP3
  // estéreo, em definição padrão. Os args vêm depois dos do yt-dlp e prevalecem.
  if (avi) args.push('--recode-video', 'avi', '--ppa', `VideoConvertor+ffmpeg_o:${aviArgs(avi)}`)
  return args
}

const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '')

/**
 * Faxina de segurança: se o usuário nunca baixar, descarta 10 min depois de TERMINAR.
 * (Contar desde o início apagaria downloads/conversões longos ainda em andamento.)
 */
function scheduleCleanup(id: string) {
  setTimeout(() => disposeJob(id), TEN_MINUTES)
}

/** Inicia o download em background e devolve o id do job imediatamente. */
export function startJob(videoId: string, quality: string): string {
  const id = randomUUID()
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'ytdl-'))
  const output = path.join(tmpDir, 'media.%(ext)s')
  const job: Job = { id, percent: 0, status: 'starting', stage: 'Iniciando…', tmpDir }
  jobs.set(id, job)

  void launch(job, videoId, quality, output, tmpDir)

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
    scheduleCleanup(job.id)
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
      job.stage =
        quality === 'mp3'
          ? 'Convertendo para MP3…'
          : /Converting/i.test(line)
            ? 'Convertendo para AVI… (pode demorar)'
            : 'Juntando áudio e vídeo…'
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
    scheduleCleanup(job.id)
  })

  child.on('close', async (code) => {
    if (job.status === 'error') return
    scheduleCleanup(job.id)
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
