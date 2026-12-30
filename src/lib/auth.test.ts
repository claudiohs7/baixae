import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { checkAccess } from './auth'

const page = (headers: Record<string, string> = {}, path = '/') =>
  new Request(`http://localhost${path}`, { headers: { accept: 'text/html', ...headers } })

function login(senha: string, ip = '1.1.1.1') {
  const body = new URLSearchParams({ senha }).toString()
  return checkAccess(
    new Request('http://localhost/entrar', {
      method: 'POST',
      body,
      headers: { 'content-length': String(body.length), 'x-forwarded-for': ip },
    }),
  )
}
const cookieOf = (res: Response | null) => res!.headers.get('set-cookie')!.split(';')[0]

beforeEach(() => vi.stubEnv('BAIXAE_SENHA', 'segredo'))
afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

test('sem senha configurada, libera', async () => {
  vi.stubEnv('BAIXAE_SENHA', '')
  expect(await checkAccess(page())).toBeNull()
})

test('sem entrar, barra página, API e server function', async () => {
  expect((await checkAccess(page()))?.status).toBe(401)
  expect((await checkAccess(page({ accept: '*/*' }, '/api/progress')))?.status).toBe(401)
  const fn = new Request('http://localhost/_serverFn/x', { method: 'POST' })
  expect((await checkAccess(fn))?.status).toBe(401)
})

test('senha certa entra; senha errada e cookie falso não', async () => {
  const ok = await login('segredo')
  expect(ok?.status).toBe(303)
  expect(await checkAccess(page({ cookie: cookieOf(ok) }))).toBeNull()
  expect((await login('errada'))?.status).toBe(401)
  expect((await checkAccess(page({ cookie: '__Host-baixae=9999999999999.abc' })))?.status).toBe(401)
})

test('trocar a senha ou passar da validade desconecta', async () => {
  const cookie = cookieOf(await login('segredo'))
  vi.stubEnv('BAIXAE_SENHA', 'outra')
  expect((await checkAccess(page({ cookie })))?.status).toBe(401)
  vi.stubEnv('BAIXAE_SENHA', 'segredo')
  vi.useFakeTimers({ now: Date.now() + 91 * 86_400_000 })
  expect((await checkAccess(page({ cookie })))?.status).toBe(401)
})

test('bloqueia quem erra demais, sem bloquear os outros', async () => {
  for (let i = 0; i < 8; i++) await login('errada', '2.2.2.2')
  expect((await login('segredo', '2.2.2.2'))?.status).toBe(429)
  expect((await login('segredo', '3.3.3.3'))?.status).toBe(303)
})
