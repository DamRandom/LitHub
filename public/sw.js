// LitHub Privacy-First Offline-Ready Service Worker
// - Cache-First for immutable Next.js static bundles (/_next/static/*) and branding icons
// - Cache-First (dedicated cache) for public starter catalog covers (/catalog/defaults/*.jpg)
// - Network-First with offline fallback cache for app-shell navigation routes
// - NEVER caches /api/*, authentication, cookies, private books (EPUB/PDF), or private user data
//   (private data and the 2+2 EPUB binaries are managed per-user inside IndexedDB `lithub_offline_db`)

const STATIC_CACHE = 'lithub-static-v3'
const CATALOG_CACHE = 'lithub-public-catalog-v1'
const PAGES_CACHE = 'lithub-pages-v1'
const ACTIVE_CACHES = new Set([STATIC_CACHE, CATALOG_CACHE, PAGES_CACHE])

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

const OFFLINE_SHELL_ROUTES = new Set([
  '/dashboard',
  '/collections',
  '/quotes',
  '/stats',
  '/stats/daily',
  '/stats/monthly',
  '/stats/annual',
  '/stats/calendar',
  '/settings',
  '/finished',
  '/paused',
  '/abandoned',
  '/reading',
])

function isBlockedPrivatePath(pathname) {
  return (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/uploads/') ||
    pathname.startsWith('/sample_books/') ||
    pathname.endsWith('.epub') ||
    pathname.endsWith('.pdf')
  )
}

function isImmutableStaticAsset(pathname) {
  return (
    pathname.startsWith('/_next/static/') ||
    pathname.startsWith('/icons/') ||
    pathname.startsWith('/assets/') ||
    pathname === '/images/favicon.png' ||
    pathname === '/images/logo-horizontal.png' ||
    pathname === '/images/logo-vertical.png' ||
    pathname === '/manifest.webmanifest' ||
    pathname === '/favicon.ico'
  )
}

function isPublicCatalogCover(pathname) {
  return (
    pathname.startsWith('/catalog/defaults/') &&
    (pathname.endsWith('.jpg') || pathname.endsWith('.png') || pathname.endsWith('.webp'))
  )
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .catch(() => {})
  )
  // Controlled activation via SKIP_WAITING so active reading sessions are never interrupted
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => !ACTIVE_CACHES.has(key)).map((oldKey) => caches.delete(oldKey))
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

  const pathname = url.pathname

  // STRICT PRIVACY BLOCKLIST — never cache APIs, uploads, or book binaries in Cache Storage
  if (isBlockedPrivatePath(pathname)) return

  // App-shell navigation: Network-First with offline fallback for known app routes only
  if (request.mode === 'navigate') {
    if (!OFFLINE_SHELL_ROUTES.has(pathname)) return

    event.respondWith(
      fetch(request)
        .then((response) => {
          const cc = (response.headers.get('cache-control') || '').toLowerCase()
          const hasSetCookie = response.headers.has('set-cookie')
          if (
            response &&
            response.ok &&
            !response.redirected &&
            response.type === 'basic' &&
            !hasSetCookie &&
            !cc.includes('no-store') &&
            !cc.includes('private')
          ) {
            const copy = response.clone()
            caches.open(PAGES_CACHE).then((cache) => cache.put(pathname, copy)).catch(() => {})
          }
          return response
        })
        .catch(() =>
          caches.open(PAGES_CACHE).then((cache) =>
            cache.match(pathname).then((hit) => hit || cache.match('/dashboard'))
          )
        )
    )
    return
  }

  // Public starter catalog covers: Cache-First in dedicated catalog cache
  if (isPublicCatalogCover(pathname)) {
    event.respondWith(
      caches.open(CATALOG_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          if (cached) return cached
          return fetch(request).then((response) => {
            if (response && response.ok && response.type === 'basic') {
              cache.put(request, response.clone()).catch(() => {})
            }
            return response
          })
        })
      )
    )
    return
  }

  // Immutable static shell assets (/_next/static/*, icons, logos, manifest): pure Cache-First
  if (isImmutableStaticAsset(pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          if (cached) return cached
          return fetch(request).then((response) => {
            if (response && response.ok && response.type === 'basic') {
              cache.put(request, response.clone()).catch(() => {})
            }
            return response
          })
        })
      )
    )
  }
})
