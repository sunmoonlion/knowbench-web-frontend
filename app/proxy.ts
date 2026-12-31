import createMiddleware from 'next-intl/middleware'
import type { NextRequest } from 'next/server'
import { routing } from './i18n/routing'
import { routes, taskIdOf, usageReturn } from './lib/workbench/routes'
import { createContentSecurityPolicy } from './lib/security/content-security-policy'

const routeByLocale = createMiddleware(routing)

// Next 16 calls this request-bound routing boundary Proxy. It composes locale
// routing with a per-request CSP nonce. Authentication and authorization stay
// in the product API or server-side data layer and are never delegated here.
export default function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  const policy = createContentSecurityPolicy(nonce)
  // Only forward the destination. OAuth state, arbitrary query parameters and
  // caller-supplied navigation headers cannot select a return address.
  const path = request.nextUrl.pathname
  const center = routing.locales.some(
    (locale) =>
      path === routes.methods(locale) ||
      ['connections', 'skills', 'method-skill-center'].some(
        (section) => path === `/${locale}/workbench/settings/${section}`,
      ),
  )
  const query = request.nextUrl.searchParams
  const task =
    routing.locales.some((locale) => path === routes.home(locale)) &&
    (query.size === 1 || (query.size === 2 && query.get('from') === 'knowbase'))
      ? taskIdOf(query.get('ref'))
      : null
  const usage = query.size === 0 && routing.locales.some((locale) => usageReturn(path, locale))
  request.headers.set('x-workbench-entry', center ? 'methods' : usage ? path : (task ?? ''))
  request.headers.set('x-nonce', nonce)
  request.headers.set('Content-Security-Policy', policy)

  const response = routeByLocale(request)
  response.headers.set('Content-Security-Policy', policy)
  return response
}

// Keep the matcher narrow so static assets and internal Next routes are not
// redirected by locale negotiation.
export const config = {
  matcher: ['/', '/(en|zh-CN)/:path*'],
}
