import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'

import { __resetMockDb } from './mocks/prisma-mock'
import { __clearTestCookies, __setTestCookie } from './mocks/next-headers'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { AUTH_COOKIE_NAME } from '../src/lib/auth-jwt'
import { createTestUserAndSignIn } from './helpers/auth-test-helper'

import { POST as booksPOST, GET as booksGET } from '../src/app/api/books/route'
import { PUT as bookPUT } from '../src/app/api/books/[id]/route'
import { POST as notesPOST } from '../src/app/api/notes/route'
import { POST as quotesPOST } from '../src/app/api/quotes/route'
import { POST as sessionsPOST } from '../src/app/api/sessions/route'
import { GET as meGET } from '../src/app/api/auth/me/route'
import { computeEpubBoundaryState, canNavigateEpub } from '../src/lib/epub-navigation'
import { resolveDefaultCatalogEntry, selectLruEvictionKeys } from '../src/lib/offline/epub-cache'

function actAs(token: string | null) {
  __clearTestCookies()
  if (token) __setTestCookie(AUTH_COOKIE_NAME, token)
}

describe('Phase 7.1 — Online-First Architecture Verification', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('1. Removes offline sync infrastructure, personal snapshots, and sync endpoints cleanly', () => {
    const root = process.cwd()
    assert.equal(fs.existsSync(path.join(root, 'src/lib/offline/sync-queue.ts')), false)
    assert.equal(fs.existsSync(path.join(root, 'src/components/OfflineSyncBadge.tsx')), false)
    assert.equal(fs.existsSync(path.join(root, 'src/app/api/sync/push/route.ts')), false)
    assert.equal(fs.existsSync(path.join(root, 'src/app/api/sync/pull/route.ts')), false)

    const dbSrc = fs.readFileSync(path.join(root, 'src/lib/offline/db.ts'), 'utf8')
    assert.equal(dbSrc.includes('OFFLINE_DB_VERSION = 3'), true)
    assert.equal(dbSrc.includes('STORE_USER_SNAPSHOTS'), false)
    assert.equal(dbSrc.includes('STORE_SYNC_OUTBOX'), false)
    assert.equal(dbSrc.includes('STORE_SYNC_META'), false)
    assert.equal(dbSrc.includes("LEGACY_STORES_TO_DELETE = ['user_snapshots', 'sync_outbox', 'sync_meta']"), true)

    const ctxSrc = fs.readFileSync(path.join(root, 'src/lib/context.tsx'), 'utf8')
    assert.equal(ctxSrc.includes('sync-queue'), false)
    assert.equal(ctxSrc.includes('OfflineSyncBadge'), false)
    assert.equal(ctxSrc.includes('loadUserSnapshot'), false)
    assert.equal(ctxSrc.includes('saveUserSnapshot'), false)
    assert.equal(ctxSrc.includes('/api/sync/'), false)

    const goalsSrc = fs.readFileSync(path.join(root, 'src/lib/use-reading-goals.ts'), 'utf8')
    assert.equal(goalsSrc.includes('loadUserSnapshot'), false)
    assert.equal(goalsSrc.includes('saveUserSnapshot'), false)

    // No persistent local reading session checkpoint (state kept in memory, persisted directly to PostgreSQL)
    const trackerSrc = fs.readFileSync(path.join(root, 'src/lib/reading-tracker.ts'), 'utf8')
    assert.equal(trackerSrc.includes('lithub_pending_reading_session_v1'), false)
    assert.equal(trackerSrc.includes('savePendingSessionCheckpoint'), false)
    assert.equal(trackerSrc.includes('loadPendingSessionCheckpoint'), false)

    const readerSrc = fs.readFileSync(path.join(root, 'src/components/reader/BookReaderModal.tsx'), 'utf8')
    assert.equal(readerSrc.includes('savePendingSessionCheckpoint'), false)
    assert.equal(readerSrc.includes('clearPendingSessionCheckpoint'), false)
    assert.equal(readerSrc.includes('keepalive: true'), true)

    assert.equal(ctxSrc.includes('loadPendingSessionCheckpoint'), false)
    assert.equal(ctxSrc.includes('clearPendingSessionCheckpoint'), false)
  })

  it('2. Enforces online server authentication with no local offline identity fallback', async () => {
    const authSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/auth-context.tsx'), 'utf8')
    assert.equal(authSrc.includes('cacheOfflineUserIdentity'), false)
    assert.equal(authSrc.includes('readOfflineUserIdentity'), false)
    assert.equal(authSrc.includes('OFFLINE_USER_KEY'), false)

    // Unauthenticated /api/auth/me must return 401
    const unauthRes = await meGET()
    assert.equal(unauthRes.status, 401)

    // Authenticated /api/auth/me returns server identity
    const token = await createTestUserAndSignIn('online_user', 'StrongPass123!', '10.0.71.1', {
      seedDefaults: false,
    })
    actAs(token)
    const authRes = await meGET()
    assert.equal(authRes.status, 200)
    const body = await authRes.json()
    assert.equal(body.user.usuario, 'online_user')
  })

  it('3. Executes CRUD directly against server APIs with strict cross-user isolation', async () => {
    const aliceToken = await createTestUserAndSignIn('alice71', 'StrongPass123!', '10.0.71.2', {
      seedDefaults: false,
    })
    const bobToken = await createTestUserAndSignIn('bob71', 'StrongPass123!', '10.0.71.3', {
      seedDefaults: false,
    })

    // Alice creates a book, updates progress, creates note, quote, and session
    actAs(aliceToken)
    const createBookRes = await booksPOST(
      new Request('http://localhost/api/books', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Online First Book',
          author: 'Author Name',
          format: 'epub',
          status: 'reading',
        }),
      })
    )
    assert.equal(createBookRes.status, 201)
    const { book } = await createBookRes.json()

    const putRes = await bookPUT(
      new Request(`http://localhost/api/books/${book.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ progress: 42, lastCfi: 'epubcfi(/6/8!/4/2/1:0)' }),
      }),
      { params: Promise.resolve({ id: book.id }) }
    )
    assert.equal(putRes.status, 200)

    const noteRes = await notesPOST(
      new Request('http://localhost/api/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookId: book.id, text: 'Persisted directly in PostgreSQL' }),
      })
    )
    assert.equal(noteRes.status, 201)

    const quoteRes = await quotesPOST(
      new Request('http://localhost/api/quotes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookId: book.id, text: 'Server-first quote' }),
      })
    )
    assert.equal(quoteRes.status, 201)

    const sessRes = await sessionsPOST(
      new Request('http://localhost/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookId: book.id,
          date: '2026-12-30',
          seconds: 300,
          minutes: 5,
          pagesRead: 7,
        }),
      })
    )
    assert.equal(sessRes.status, 201)

    // Bob cannot read Alice's books or attach a note to Alice's book
    actAs(bobToken)
    const bobBooksRes = await booksGET()
    const bobBooks = await bobBooksRes.json()
    assert.equal(bobBooks.books.length, 0)

    const bobNoteRes = await notesPOST(
      new Request('http://localhost/api/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookId: book.id, text: 'Unauthorized note' }),
      })
    )
    assert.equal(bobNoteRes.status, 403)
  })

  it('4. Service Worker preserves PWA installability while removing HTML/RSC caches and blocking private APIs', () => {
    const sw = fs.readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8')
    assert.equal(sw.includes("const STATIC_CACHE = 'lithub-static-v5'"), true)
    assert.equal(sw.includes("const CATALOG_CACHE = 'lithub-public-catalog-v2'"), true)
    assert.equal(sw.includes('lithub-pages-v1'), false)
    assert.equal(sw.includes('lithub-rsc-v1'), false)
    assert.equal(sw.includes("if (request.mode === 'navigate') return"), true)
    assert.equal(sw.includes("if (request.headers.get('rsc') === '1' || url.searchParams.has('_rsc')) return"), true)
    assert.equal(sw.includes("pathname.startsWith('/api/')"), true)
    assert.equal(sw.includes('SKIP_WAITING'), true)
    assert.equal(sw.includes('self.clients.claim()'), true)
  })

  it('5. Preserves EPUB preliminary navigation and 2+2 EPUB binary cache policy', () => {
    const ch1 = computeEpubBoundaryState(
      { atStart: false, atEnd: false, start: { index: 5, percentage: 0, displayed: { page: 1, total: 10 } } },
      20
    )
    assert.equal(ch1.atStart, false)
    assert.equal(canNavigateEpub('prev', ch1), true)

    const start = computeEpubBoundaryState(
      { atStart: true, atEnd: false, start: { index: 0, percentage: 0, displayed: { page: 1, total: 1 } } },
      20
    )
    assert.equal(start.atStart, true)
    assert.equal(canNavigateEpub('prev', start), false)

    const defEntry = resolveDefaultCatalogEntry('', 'default:blood-and-moonlight')
    assert.ok(defEntry)
    assert.equal(defEntry.fileUrl, '/catalog/defaults/blood-and-moonlight.epub')

    const evicted = selectLruEvictionKeys(
      [
        { key: 'u:1', bookId: '1', lastAccessedAt: 100 },
        { key: 'u:2', bookId: '2', lastAccessedAt: 200 },
        { key: 'u:3', bookId: '3', lastAccessedAt: 300 },
      ],
      2,
      '3'
    )
    assert.deepEqual(evicted, ['u:1'])
  })
})
