// Lithub Privacy-First Service Worker
// Caches ONLY immutable public static shell assets.
// NEVER caches /api/*, authentication, cookies, private books (EPUB/PDF), covers, notes, quotes, or sessions.

const CACHE_VERSION = 'lithub-static-v2'
const PRECACHE_ASSETS = [
  '/manifest.webmanifest',
  '/favicon.ico',
  '/icons/favicon-32.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/images/logo-horizontal.png',
  '/images/logo-vertical.png',
]

function isAllowedStaticAsset(url) {
  const pathname = url.pathname

  // STRICT PRIVACY BLOCKLIST — never cache APIs, user files, uploads, or book binaries
  if (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/uploads/') ||
    pathname.startsWith('/sample_books/') ||
    pathname.endsWith('.epub') ||
    pathname.endsWith('.pdf')
  ) {
    return false
  }

  // ALLOWLIST — only immutable Next.js static bundles and public branding/PWA assets
  return (
    pathname.startsWith('/_next/static/') ||
    pathname.startsWith('/icons/') ||
    pathname === '/images/favicon.png' ||
    pathname === '/images/logo-horizontal.png' ||
    pathname === '/images/logo-vertical.png' ||
    pathname === '/manifest.webmanifest' ||
    pathname === '/favicon.ico'
  )
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .catch(() => {})
  )
  // Note: Do NOT auto-skipWaiting here; updates activate via controlled SKIP_WAITING message
  // so active reading sessions are never interrupted unexpectedly.
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_VERSION).map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
  )
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

self.addEventListener('fetch', (event) => {
  const request = event.request

  // Only intercept safe same-origin GET requests
  if (request.method !== 'GET') return
  if (request.headers.has('authorization')) return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // Never cache navigation HTML (preserves fresh auth/session state)
  if (request.mode === 'navigate') return

  if (!isAllowedStaticAsset(url)) return

  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone()
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy)).catch(() => {})
          }
          return response
        })
        .catch(() => cached)

      return cached || networkFetch
    })
  )
})
