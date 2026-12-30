const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

function normalizeOrigin(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim())
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.origin.toLowerCase()
  } catch {
    return null
  }
}

function getConfiguredExtraOrigins(): Set<string> {
  const result = new Set<string>()
  const raw = process.env.ALLOWED_ORIGINS || process.env.NEXT_PUBLIC_APP_URL || ''
  for (const part of raw.split(',')) {
    const norm = normalizeOrigin(part)
    if (norm) result.add(norm)
  }
  return result
}

export interface CsrfCheckResult {
  allowed: boolean
  reason?: string
}

/**
 * Explicit CSRF origin verification for state-changing API requests (POST, PUT, PATCH, DELETE).
 *
 * Rules:
 * - Safe methods (GET, HEAD, OPTIONS) and non-API routes pass through.
 * - Uses exact origin equality (NEVER substring or suffix checks).
 * - Rejects explicit `Sec-Fetch-Site: cross-site` requests.
 * - When `Origin` is present, it MUST exactly match the request's host origin or an explicitly configured origin.
 * - When `Origin` is absent, validates `Referer` origin if present; permits legitimate same-origin / server calls lacking both headers unless `Sec-Fetch-Site: cross-site`.
 */
export function validateCsrfRequest(req: {
  method: string
  url: string
  headers: Headers
}): CsrfCheckResult {
  const method = req.method.toUpperCase()
  if (!MUTATING_METHODS.has(method)) {
    return { allowed: true }
  }

  let pathname = ''
  let urlOrigin: string | null = null
  try {
    const parsedUrl = new URL(req.url)
    pathname = parsedUrl.pathname
    urlOrigin = parsedUrl.origin.toLowerCase()
  } catch {
    return { allowed: false, reason: 'Invalid request URL.' }
  }

  if (!pathname.startsWith('/api/')) {
    return { allowed: true }
  }

  const secFetchSite = req.headers.get('sec-fetch-site')?.trim().toLowerCase()
  if (secFetchSite === 'cross-site') {
    return { allowed: false, reason: 'Cross-site request blocked.' }
  }

  const configuredOrigins = getConfiguredExtraOrigins()
  const allowedOrigins = new Set<string>(configuredOrigins)
  if (urlOrigin) allowedOrigins.add(urlOrigin)

  // When explicit ALLOWED_ORIGINS are configured in production, do not trust dynamic x-forwarded-host
  const trustForwardedHost = process.env.NODE_ENV !== 'production' || configuredOrigins.size === 0
  const host =
    (trustForwardedHost ? req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() : undefined) ||
    req.headers.get('host')?.trim()
  const proto =
    req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ||
    (urlOrigin?.startsWith('https:') ? 'https' : 'http')

  if (host) {
    const hostOrigin = normalizeOrigin(`${proto}://${host}`)
    if (hostOrigin) allowedOrigins.add(hostOrigin)
    if (process.env.NODE_ENV !== 'production') {
      const httpHostOrigin = normalizeOrigin(`http://${host}`)
      if (httpHostOrigin) allowedOrigins.add(httpHostOrigin)
    }
  }

  const originHeader = req.headers.get('origin')
  if (originHeader !== null && originHeader.trim() !== '') {
    const normalizedOrigin = normalizeOrigin(originHeader)
    if (!normalizedOrigin || !allowedOrigins.has(normalizedOrigin)) {
      return { allowed: false, reason: 'Request origin is not authorized.' }
    }
    return { allowed: true }
  }

  const refererHeader = req.headers.get('referer')
  if (refererHeader !== null && refererHeader.trim() !== '') {
    const normalizedReferer = normalizeOrigin(refererHeader)
    if (!normalizedReferer || !allowedOrigins.has(normalizedReferer)) {
      return { allowed: false, reason: 'Request referer is not authorized.' }
    }
    return { allowed: true }
  }

  // In production, cookie-authenticated mutating API requests MUST carry positive same-origin proof
  const cookieHeader = req.headers.get('cookie') || ''
  const hasSessionCookie = cookieHeader.includes('lithub_session_token=')
  if (
    process.env.NODE_ENV === 'production' &&
    hasSessionCookie &&
    secFetchSite !== 'same-origin' &&
    secFetchSite !== 'same-site'
  ) {
    return { allowed: false, reason: 'Missing Origin/Referer on authenticated mutating request.' }
  }

  // Legitimate non-browser / unauthenticated / internal requests without Origin or Referer
  return { allowed: true }
}
