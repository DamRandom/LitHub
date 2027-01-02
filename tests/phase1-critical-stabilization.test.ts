import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'

import { ReadingTrackerEngine, type ReadingSessionSnapshot } from '../src/lib/reading-tracker'
import {
  ReadingSessionFlushCoordinator,
  resolveTtsPostPageTurnAction,
  upsertGuestSessionToStorage,
  type StorageLike,
} from '../src/lib/reading-session-flush'
import { clearLocalPersonalData } from '../src/lib/local-reset'
import { hasRealBookRating } from '../src/lib/finish-book'
import { __resetMockDb } from './mocks/prisma-mock'
import { __clearTestCookies, __setTestCookie } from './mocks/next-headers'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { AUTH_COOKIE_NAME } from '../src/lib/auth-jwt'
import { createTestUserAndSignIn } from './helpers/auth-test-helper'
import { POST as booksPOST } from '../src/app/api/books/route'

const ROOT = process.cwd()

function jsonReq(url: string, method: string, body: unknown, ip = '10.0.91.1'): Request {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-real-ip': ip },
    body: JSON.stringify(body),
  })
}

function makeSnapshot(overrides: Partial<ReadingSessionSnapshot> = {}): ReadingSessionSnapshot {
  return {
    bookId: 'book-auth-1',
    sessionId: null,
    date: '2026-12-30',
    seconds: 25,
    minutes: 1,
    pagesRead: 2,
    startedAt: '2026-12-30T10:00:00.000Z',
    endedAt: '2026-12-30T10:00:25.000Z',
    currentPage: 12,
    progress: 6,
    lastCfi: null,
    visitedCount: 2,
    ...overrides,
  }
}

function makeMemoryStorage(initial: Record<string, string> = {}): StorageLike & { raw: Map<string, string> } {
  const raw = new Map<string, string>(Object.entries(initial))
  return {
    raw,
    getItem: (k: string) => raw.get(k) ?? null,
    setItem: (k: string, v: string) => {
      raw.set(k, v)
    },
  }
}

describe('Phase 1 & 1.1 Critical Stabilization: Behavioral Regression Suite', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('C1: ReadingTrackerEngine preserves elapsed time, pages, and sessionId across progress updates, and BookReaderModal does not restart tracker on progress changes', () => {
    let now = 1_700_000_000_000
    const engine = new ReadingTrackerEngine(() => now)

    engine.start({
      bookId: 'book-1',
      format: 'epub',
      initialPage: 10,
      totalPages: 200,
      initialCfi: 'epubcfi(/6/4!/4/2)',
      initialProgress: 5,
    })

    for (let i = 0; i < 15; i++) {
      now += 1_000
      engine.tick(false)
    }
    engine.recordNavigation({ cfi: 'epubcfi(/6/4!/4/4)', progress: 6, page: 12, direction: 'forward' })

    engine.setSessionId('sess-123')
    for (let i = 0; i < 20; i++) {
      now += 1_000
      engine.tick(false)
    }
    engine.recordNavigation({ cfi: 'epubcfi(/6/4!/4/6)', progress: 7, page: 14, direction: 'forward' })
    const tickRes = engine.tick(false)

    assert.equal(tickRes.activeSeconds, 35)
    assert.equal(engine.getSessionId(), 'sess-123')
    const snap = engine.getSnapshot()
    assert.equal(snap.sessionId, 'sess-123')
    assert.equal(snap.seconds, 35)
    assert.ok(snap.pagesRead >= 1)

    const readerSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/reader/BookReaderModal.tsx'),
      'utf8'
    )
    const startIdx = readerSrc.indexOf('// Start automatic reading session tracking strictly when modal opens or book changes')
    assert.ok(startIdx > -1)
    const startBlock = readerSrc.slice(startIdx, startIdx + 1200)
    assert.equal(startBlock.includes('}, [open, currentBook.id])'), true)
    assert.equal(
      startBlock.includes('}, [open, currentBook.id, currentBook.format, currentBook.progress, totalPages])'),
      false
    )
  })

  it('C2: TTS post-page-turn decision handles loading, user pause/cancel, and disappeared viewerRef', () => {
    // 1. Active loading state with viewer mounted -> continue speaking next page
    assert.equal(
      resolveTtsPostPageTurnAction({ ttsOpen: true, status: 'loading', hasViewer: true }),
      'continue'
    )
    assert.equal(
      resolveTtsPostPageTurnAction({ ttsOpen: true, status: 'playing', hasViewer: true }),
      'continue'
    )

    // 2. Viewer disappeared during async 140ms transition -> must STOP so TTS never stays stuck in 'loading'
    assert.equal(
      resolveTtsPostPageTurnAction({ ttsOpen: true, status: 'loading', hasViewer: false }),
      'stop'
    )
    assert.equal(
      resolveTtsPostPageTurnAction({ ttsOpen: true, status: 'playing', hasViewer: false }),
      'stop'
    )

    // 3. User paused, stopped, or closed TTS during transition -> abort while preserving paused/stopped state
    assert.equal(
      resolveTtsPostPageTurnAction({ ttsOpen: true, status: 'paused', hasViewer: true }),
      'abort_preserve_state'
    )
    assert.equal(
      resolveTtsPostPageTurnAction({ ttsOpen: true, status: 'stopped', hasViewer: true }),
      'abort_preserve_state'
    )
    assert.equal(
      resolveTtsPostPageTurnAction({ ttsOpen: false, status: 'loading', hasViewer: true }),
      'abort_preserve_state'
    )

    // Confirm BookReaderModal wires resolveTtsPostPageTurnAction
    const readerSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/reader/BookReaderModal.tsx'),
      'utf8'
    )
    assert.equal(readerSrc.includes('resolveTtsPostPageTurnAction'), true)
  })

  it('H5: Opening a finished book in BookReaderModal preserves finished status', () => {
    const readerSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/reader/BookReaderModal.tsx'),
      'utf8'
    )
    const syncIdx = readerSrc.indexOf('When modal opens, sync book state')
    assert.ok(syncIdx > -1)
    const syncBlock = readerSrc.slice(syncIdx, syncIdx + 600)
    assert.equal(syncBlock.includes("if (currentBook.status === 'finished')"), true)
  })

  it('H7: clearLocalPersonalData removes both current and legacy guest reading goals & planned books keys', async () => {
    const store = new Map<string, string>([
      ['lithub_guest_data', '{"books":[]}'],
      ['lithub_guest_reading_goals', '[{"id":"g1"}]'],
      ['lithub_guest_planned_books', '[{"id":"p1"}]'],
      ['lithub_guest_reading_goals_v1', '[{"id":"g_old"}]'],
      ['lithub_guest_planned_books_v1', '[{"id":"p_old"}]'],
      ['epub_cfi_book1', 'epubcfi(/6/2)'],
      ['unrelated_app_setting', 'keep-me'],
    ])

    const mockStorage = {
      get length() {
        return store.size
      },
      key(index: number) {
        return Array.from(store.keys())[index] ?? null
      },
      getItem(k: string) {
        return store.get(k) ?? null
      },
      setItem(k: string, v: string) {
        store.set(k, v)
      },
      removeItem(k: string) {
        store.delete(k)
      },
      clear() {
        store.clear()
      },
    }

    const prevWindow = (globalThis as Record<string, unknown>).window
    const prevLocalStorage = (globalThis as Record<string, unknown>).localStorage
    ;(globalThis as Record<string, unknown>).window = {}
    ;(globalThis as Record<string, unknown>).localStorage = mockStorage

    try {
      await clearLocalPersonalData()
      assert.equal(store.has('lithub_guest_data'), false)
      assert.equal(store.has('lithub_guest_reading_goals'), false)
      assert.equal(store.has('lithub_guest_planned_books'), false)
      assert.equal(store.has('lithub_guest_reading_goals_v1'), false)
      assert.equal(store.has('lithub_guest_planned_books_v1'), false)
      assert.equal(store.has('epub_cfi_book1'), false)
      assert.equal(store.get('unrelated_app_setting'), 'keep-me')
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window
      } else {
        ;(globalThis as Record<string, unknown>).window = prevWindow
      }
      if (prevLocalStorage === undefined) {
        delete (globalThis as Record<string, unknown>).localStorage
      } else {
        ;(globalThis as Record<string, unknown>).localStorage = prevLocalStorage
      }
    }
  })

  it('H8: AddBookModal does not fabricate a 5-star rating when creating a finished book', async () => {
    const modalSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/AddBookModal.tsx'),
      'utf8'
    )
    assert.equal(modalSrc.includes('rating: isFinished ? 5 : null'), false)
    assert.equal(modalSrc.includes('rating: null,'), true)

    const token = await createTestUserAndSignIn('phase1RatingUser', 'PasswordP1!', '10.0.91.2')
    __setTestCookie(AUTH_COOKIE_NAME, token)

    const res = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Unrated Finished Book',
        author: 'Author Test',
        status: 'finished',
        progress: 100,
        rating: null,
        dateFinished: '2026-12-20',
      })
    )
    assert.equal(res.status, 201)
    const { book } = await res.json()
    assert.notEqual(book.rating, 5)
    assert.equal(hasRealBookRating(book.rating), false)
  })

  it('H9.1: visibilitychange followed immediately by pagehide while POST is in flight sends only ONE POST, then reuses sessionId via PUT', async () => {
    const coordinator = new ReadingSessionFlushCoordinator()
    let sessionId: string | null = null
    let currentSnap = makeSnapshot({ seconds: 25, pagesRead: 2 })

    let resolveCreate!: (val: { id: string }) => void
    const addCalls: unknown[] = []
    const updateCalls: Array<{ id: string; seconds: number }> = []
    const keepaliveCalls: Array<{ url: string; method: string }> = []

    const deps = {
      getSnapshot: () => ({ ...currentSnap, sessionId }),
      getSessionId: () => sessionId,
      setSessionId: (id: string) => {
        sessionId = id
      },
      addSession: (input: unknown) => {
        addCalls.push(input)
        return new Promise<{ id: string }>((resolve) => {
          resolveCreate = resolve
        })
      },
      updateSession: async (id: string, input: { seconds: number }) => {
        updateCalls.push({ id, seconds: input.seconds })
      },
      keepaliveFetch: (async (url: string | URL | Request, init?: RequestInit) => {
        keepaliveCalls.push({ url: String(url), method: String(init?.method || 'GET') })
        return new Response(null, { status: 200 })
      }) as typeof fetch,
    }

    // 1. visibilitychange(hidden) starts serialized POST (now in flight)
    const visPromise = coordinator.flush(deps, { isFinal: false })

    // 2. Immediately before POST resolves, pagehide fires with useKeepalive: true
    await coordinator.flush(deps, { isFinal: false, useKeepalive: true })
    assert.equal(keepaliveCalls.length, 0, 'pagehide must NOT fire a duplicate keepalive POST while creation is in flight')

    // 3. Initial POST resolves with sessionId
    resolveCreate({ id: 'sess-created-1' })
    await visPromise
    assert.equal(addCalls.length, 1)
    assert.equal(sessionId, 'sess-created-1')

    // 4. Later checkpoint & pagehide both reuse sessionId via PUT (zero additional POSTs)
    currentSnap = makeSnapshot({ seconds: 55, pagesRead: 4 })
    await coordinator.flush(deps, { isFinal: false })
    assert.equal(addCalls.length, 1)
    assert.equal(updateCalls.length, 1)
    assert.equal(updateCalls[0].id, 'sess-created-1')

    currentSnap = makeSnapshot({ seconds: 70, pagesRead: 5 })
    await coordinator.flush(deps, { isFinal: true, useKeepalive: true })
    assert.equal(keepaliveCalls.length, 1)
    assert.equal(keepaliveCalls[0].method, 'PUT')
    assert.equal(keepaliveCalls[0].url, '/api/sessions/sess-created-1')
  })

  it('H9.2: failed initial POST clears in-flight state and allows clean retry on next flush or pagehide', async () => {
    const coordinator = new ReadingSessionFlushCoordinator()
    let sessionId: string | null = null
    let attempt = 0
    const snap = makeSnapshot({ seconds: 30, pagesRead: 1 })

    const deps = {
      getSnapshot: () => ({ ...snap, sessionId }),
      getSessionId: () => sessionId,
      setSessionId: (id: string) => {
        sessionId = id
      },
      addSession: async () => {
        attempt += 1
        if (attempt === 1) {
          throw new Error('Transient network failure')
        }
        return { id: 'sess-retry-ok' }
      },
      updateSession: async () => {},
    }

    // First attempt fails gracefully
    await coordinator.flush(deps, { isFinal: false })
    assert.equal(attempt, 1)
    assert.equal(sessionId, null)

    // Retry succeeds and binds sessionId
    await coordinator.flush(deps, { isFinal: false })
    assert.equal(attempt, 2)
    assert.equal(sessionId, 'sess-retry-ok')
  })

  it('H9.3: consecutive pagehide, beforeunload, and unmount events without sessionId send only ONE keepalive POST', async () => {
    const coordinator = new ReadingSessionFlushCoordinator()
    const snap = makeSnapshot({ seconds: 20, pagesRead: 1 })
    const keepaliveCalls: Array<{ url: string; method: string }> = []

    const deps = {
      getSnapshot: () => snap,
      getSessionId: () => null,
      setSessionId: () => {},
      addSession: async () => ({ id: 'unused' }),
      updateSession: async () => {},
      keepaliveFetch: (async (url: string | URL | Request, init?: RequestInit) => {
        keepaliveCalls.push({ url: String(url), method: String(init?.method || 'GET') })
        return new Response(null, { status: 201 })
      }) as typeof fetch,
    }

    // Simulate pagehide -> beforeunload -> unmount firing back-to-back
    await coordinator.flush(deps, { isFinal: false, useKeepalive: true })
    await coordinator.flush(deps, { isFinal: false, useKeepalive: true })
    await coordinator.flush(deps, { isFinal: true, useKeepalive: true, snapshot: snap })

    assert.equal(keepaliveCalls.length, 1)
    assert.equal(keepaliveCalls[0].method, 'POST')
    assert.equal(keepaliveCalls[0].url, '/api/sessions')
  })

  it('H9.4: guest mode upsert creates and updates session synchronously across pagehide/beforeunload/unmount without duplicates', async () => {
    const storage = makeMemoryStorage({
      lithub_guest_data: JSON.stringify({ books: [], sessions: [] }),
    })

    // Direct pure helper verification
    const id1 = upsertGuestSessionToStorage(
      storage,
      makeSnapshot({ bookId: 'guest-book-1', seconds: 18, pagesRead: 1 }),
      null,
      () => 1700000000000
    )
    assert.equal(id1, 'guest-session-1700000000000')

    // Coordinator end-to-end across pagehide -> beforeunload -> unmount
    const coordinator = new ReadingSessionFlushCoordinator()
    let guestSessionId: string | null = id1
    let currentSnap = makeSnapshot({ bookId: 'guest-book-1', seconds: 42, pagesRead: 3 })

    const deps = {
      getSnapshot: () => ({ ...currentSnap, sessionId: guestSessionId }),
      getSessionId: () => guestSessionId,
      setSessionId: (id: string) => {
        guestSessionId = id
      },
      addSession: async () => ({ id: 'unused' }),
      updateSession: async () => {},
      storage,
      now: () => 1700000000999,
    }

    await coordinator.flush(deps, { isFinal: false, useKeepalive: true })
    currentSnap = makeSnapshot({ bookId: 'guest-book-1', seconds: 50, pagesRead: 4 })
    await coordinator.flush(deps, { isFinal: false, useKeepalive: true })
    await coordinator.flush(deps, { isFinal: true, useKeepalive: true })

    const persisted = JSON.parse(storage.getItem('lithub_guest_data') || '{}')
    assert.equal(persisted.sessions.length, 1, 'Guest sessions must not duplicate across unload events')
    assert.equal(persisted.sessions[0].id, 'guest-session-1700000000000')
    assert.equal(persisted.sessions[0].seconds, 50)
    assert.equal(persisted.sessions[0].pagesRead, 4)
  })
})
