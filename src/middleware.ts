import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { validateCsrfRequest } from '@/lib/csrf'

const AUTH_COOKIE_NAME = 'lithub_session_token'

// Pages that strictly require an authenticated session (not accessible in guest mode)
const AUTH_ONLY_PATHS = ['/profile', '/settings']

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  // Explicit CSRF protection on all mutating /api/* requests
  const csrf = validateCsrfRequest(request)
  if (!csrf.allowed) {
    return NextResponse.json(
      { success: false, message: 'Forbidden: invalid request origin.' },
      { status: 403 }
    )
  }

  if (AUTH_ONLY_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    const token = request.cookies.get(AUTH_COOKIE_NAME)?.value
    if (!token) {
      const loginUrl = new URL('/', request.url)
      return NextResponse.redirect(loginUrl)
    }
  }

  const response = NextResponse.next()

  // Baseline security headers
  response.headers.set('X-Content-Type-Options', 'nosniff')
  response.headers.set('X-Frame-Options', 'SAMEORIGIN')
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')

  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
