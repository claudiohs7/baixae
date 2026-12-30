import { createCsrfMiddleware, createMiddleware, createStart } from '@tanstack/react-start'

// Vale para tudo: páginas, /api e server functions.
const accessMiddleware = createMiddleware().server(async ({ next, request }) => {
  const { checkAccess } = await import('#/lib/auth')
  return (await checkAccess(request)) ?? next()
})

// O TanStack só aplica esta proteção sozinho quando este arquivo não existe.
const csrfMiddleware = createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === 'serverFn' })

export const startInstance = createStart(() => ({
  requestMiddleware: [accessMiddleware, csrfMiddleware],
}))
