// ⚠️ Módulo SERVER-ONLY. Senha única de acesso, para quando o app fica aberto na internet.
// Só vale se BAIXAE_SENHA estiver definida (o start.ps1 le de senha.txt; vazio = site aberto).
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

const COOKIE = '__Host-baixae'
const SESSION_DAYS = 90
const LOGIN_PATH = '/entrar'
const MAX_FAILURES = 8
const FAILURE_WINDOW_MS = 10 * 60 * 1000
const MAX_FORM_BYTES = 4096

const failures = new Map<string, number[]>()

const sha256 = (text: string) => createHash('sha256').update(text).digest()
const sameText = (a: string, b: string) => timingSafeEqual(sha256(a), sha256(b))

/** O cookie guarda a validade assinada com a senha: trocar a senha desconecta todo mundo. */
const sign = (expires: string, password: string) =>
  createHmac('sha256', sha256(`baixae:${password}`)).update(expires).digest('base64url')

function createToken(password: string): string {
  const expires = String(Date.now() + SESSION_DAYS * 86_400_000)
  return `${expires}.${sign(expires, password)}`
}

function isLoggedIn(request: Request, password: string): boolean {
  const token = request.headers
    .get('cookie')
    ?.split(/;\s*/)
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1)
  const [expires, signature] = token?.split('.') ?? []
  if (!expires || !signature) return false
  return sameText(signature, sign(expires, password)) && Number(expires) > Date.now()
}

/** O túnel acrescenta o IP de quem acessa no fim de X-Forwarded-For. */
const clientOf = (request: Request) =>
  request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'local'

function recentFailures(client: string): number[] {
  const since = Date.now() - FAILURE_WINDOW_MS
  for (const [key, times] of failures) {
    const recent = times.filter((t) => t > since)
    if (recent.length > 0) failures.set(key, recent)
    else failures.delete(key)
  }
  return failures.get(client) ?? []
}

function loginPage(status: number, error = ''): Response {
  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>Baixaê</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px;background:#f9f9f9;color:#0f0f0f;font-family:Roboto,system-ui,sans-serif}
form{width:100%;max-width:360px;background:#fff;border:1px solid #e5e5e5;border-radius:20px;padding:28px;box-shadow:0 10px 30px rgba(0,0,0,.06)}
h1{margin:0 0 20px;font-size:28px;font-weight:900}
label{display:block;margin-bottom:8px;font-size:14px;color:#606060}
input,button{width:100%;height:52px;border-radius:12px;font:inherit;font-size:16px}
input{border:1px solid #e5e5e5;padding:0 16px}
input:focus{outline:2px solid #f00;outline-offset:-1px}
.campo{position:relative}
.campo input{padding-right:56px}
button.olho{position:absolute;top:4px;right:4px;width:44px;height:44px;margin:0;padding:0;display:flex;align-items:center;justify-content:center;background:none;color:#606060}
.olho svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.olho[aria-pressed=true] .risco{display:none}
button{margin-top:12px;border:0;background:#e60000;color:#fff;font-weight:700;cursor:pointer}
p{margin:12px 0 0;font-size:14px;color:#c00}
</style></head><body>
<form method="post" action="${LOGIN_PATH}"><h1>Baixaê</h1>
<label for="senha">Senha</label>
<div class="campo">
<input id="senha" name="senha" type="password" autocomplete="current-password" autocapitalize="none" required autofocus>
<button class="olho" type="button" aria-label="Mostrar senha" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path class="risco" d="M3 3l18 18"/></svg></button>
</div>
<button type="submit">Entrar</button>${error ? `<p role="alert">${error}</p>` : ''}
</form>
<script>
const campo=document.getElementById('senha'),olho=document.querySelector('.olho')
olho.onclick=()=>{const ver=campo.type==='password';campo.type=ver?'text':'password';olho.setAttribute('aria-pressed',ver);olho.setAttribute('aria-label',ver?'Esconder senha':'Mostrar senha');campo.focus()}
</script></body></html>`
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
    },
  })
}

async function logIn(request: Request, password: string): Promise<Response> {
  const client = clientOf(request)
  if (recentFailures(client).length >= MAX_FAILURES) {
    return loginPage(429, 'Muitas tentativas. Espere 10 minutos.')
  }
  const length = Number(request.headers.get('content-length'))
  if (!(length > 0 && length <= MAX_FORM_BYTES)) return loginPage(400, 'Pedido inválido.')

  const typed = new URLSearchParams(await request.text()).get('senha')?.trim() ?? ''
  if (!sameText(typed, password)) {
    failures.set(client, [...recentFailures(client), Date.now()])
    return loginPage(401, 'Senha errada. Tente de novo.')
  }
  failures.delete(client)
  return new Response(null, {
    status: 303,
    headers: {
      Location: '/',
      'Cache-Control': 'no-store',
      'Set-Cookie': `${COOKIE}=${createToken(password)}; Path=/; Max-Age=${SESSION_DAYS * 86_400}; HttpOnly; Secure; SameSite=Lax`,
    },
  })
}

/** Resposta que barra o pedido (tela de senha ou 401), ou null se pode seguir. */
export async function checkAccess(request: Request): Promise<Response | null> {
  const password = process.env.BAIXAE_SENHA?.trim()
  if (!password) return null

  const { pathname } = new URL(request.url)
  if (request.method === 'POST' && pathname === LOGIN_PATH) return logIn(request, password)
  if (isLoggedIn(request, password)) return null
  // Só a navegação recebe a tela; API e server functions recebem um erro simples.
  const wantsPage =
    request.method === 'GET' && !!request.headers.get('accept')?.includes('text/html')
  return wantsPage
    ? loginPage(401)
    : new Response('Entre com a senha: recarregue a página.', { status: 401 })
}
