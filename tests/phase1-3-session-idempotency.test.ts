import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'

import { ReadingTrackerEngine, type ReadingSessionSnapshot } from '../src/lib/reading-tracker'
import {
  ReadingSessionFlushCoordinator,
  type StorageLike,
} from '../src/lib/reading-session-flush'
import { __resetMockDb } from './mocks/prisma-mock'
import { __clearTestCookies, __setTestCookie } from './mocks/next-headers'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { AUTH_COOKIE_NAME } from '../src/lib/auth-jwt'
import { createTestUserAndSignIn } from './helpers/auth-test-helper'
import { POST as booksPOST } from '../src/app/api/books/route'
import { POST as completePOST } from '../src/app/api/books/[id]/complete/route'
import { POST as rereadPOST } from '../src/app/api/books/[id]/reread/route'
import { GET as sessionsGET, POST as sessionsPOST } from '../src/app/api/sessions/route'
import { PUT as sessionPUT } from '../src/app/api/sessions/[id]/route'

function jsonReq(url: string, method: string, body: unknown, ip = '10.0.93.1'): Request {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-real-ip': ip },
    body: JSON.stringify(body),
  })
}

function makeMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const raw = new Map<string, string>(Object.entries(initial))
  return {
    getItem: (k: string) => raw.get(k) ?? null,
    setItem: (k: string, v: string) => {
      raw.set(k, v)
    },
  }
}

describe('Phase 1.3: ReadingSession Idempotency & Monotonic Updates (prisma-mock + client runtime)', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('1. Repeated POST with same clientSessionKey creates once (201) then merges (200) with same id and 1 DB row', async () => {
    const token = await createTestUserAndSignIn('idemUser1', 'PasswordI1!', '10.0.93.1')
    __setTestCookie(AUTH_COOKIE_NAME, token)

    const bookRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', { title: 'Dune', author: 'Frank Herbert', status: 'reading' })
    )
    const { book } = await bookRes.json()

    const key = 'rs_repeated_key_0001'
    const res1 = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId: book.id,
        clientSessionKey: key,
        date: '2026-12-30',
        seconds: 120,
        pagesRead: 3,
        startedAt: '2026-12-30T10:00:00.000Z',
        endedAt: '2026-12-30T10:02:00.000Z',
      })
    )
    assert.equal(res1.status, 201)
    const body1 = await res1.json()

    const res2 = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId: book.id,
        clientSessionKey: key,
        date: '2026-12-31', // must NOT overwrite original date
        seconds: 185,
        pagesRead: 5,
        startedAt: '2026-12-30T10:00:05.000Z', // later startedAt must NOT overwrite earlier
        endedAt: '2026-12-30T10:03:05.000Z',
      })
    )
    assert.equal(res2.status, 200)
    const body2 = await res2.json()

    assert.equal(body2.deduplicated, true)
    assert.equal(body2.session.id, body1.session.id)
    assert.equal(body2.session.seconds, 185)
    assert.equal(body2.session.minutes, 3)
    assert.equal(body2.session.pagesRead, 5)
    assert.equal(body2.session.date, '2026-12-30')
    assert.equal(body2.session.startedAt, '2026-12-30T10:00:00.000Z')
    assert.equal(body2.session.endedAt, '2026-12-30T10:03:05.000Z')

    const allSessions = (await (await sessionsGET(new Request('http://localhost/api/sessions'))).json()).sessions
    assert.equal(allSessions.length, 1)
  })

  it('2. Simultaneous POSTs (in-memory prisma-mock serialization) with same key return same id and 1 row', async () => {
    const token = await createTestUserAndSignIn('idemUser2', 'PasswordI2!', '10.0.93.2')
    __setTestCookie(AUTH_COOKIE_NAME, token)

    const { book } = await (
      await booksPOST(
        jsonReq('http://localhost/api/books', 'POST', { title: 'Foundation', author: 'Isaac Asimov', status: 'reading' })
      )
    ).json()

    const key = 'rs_parallel_key_0002'
    const [r1, r2] = await Promise.all([
      sessionsPOST(
        jsonReq('http://localhost/api/sessions', 'POST', {
          bookId: book.id,
          clientSessionKey: key,
          date: '2026-12-30',
          seconds: 95,
          pagesRead: 2,
          startedAt: '2026-12-30T12:00:00.000Z',
          endedAt: '2026-12-30T12:01:35.000Z',
        })
      ),
      sessionsPOST(
        jsonReq('http://localhost/api/sessions', 'POST', {
          bookId: book.id,
          clientSessionKey: key,
          date: '2026-12-30',
          seconds: 130,
          pagesRead: 4,
          startedAt: '2026-12-30T12:00:00.000Z',
          endedAt: '2026-12-30T12:02:10.000Z',
        })
      ),
    ])

    const statuses = [r1.status, r2.status].sort()
    assert.deepEqual(statuses, [200, 201])
    const b1 = await r1.json()
    const b2 = await r2.json()
    assert.equal(b1.session.id, b2.session.id)

    const allSessions = (await (await sessionsGET(new Request('http://localhost/api/sessions'))).json()).sessions
    assert.equal(allSessions.length, 1)
    assert.equal(allSessions[0].seconds, 130)
    assert.equal(allSessions[0].pagesRead, 4)
  })

  it('3. Out-of-order POSTs preserve maximum seconds/pagesRead, earliest startedAt, and latest endedAt', async () => {
    const token = await createTestUserAndSignIn('idemUser3', 'PasswordI3!', '10.0.93.3')
    __setTestCookie(AUTH_COOKIE_NAME, token)

    const { book } = await (
      await booksPOST(
        jsonReq('http://localhost/api/books', 'POST', { title: 'Hyperion', author: 'Dan Simmons', status: 'reading' })
      )
    ).json()

    const key = 'rs_out_of_order_0003'
    // Newer snapshot arrives FIRST (e.g., pagehide keepalive)
    await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId: book.id,
        clientSessionKey: key,
        date: '2026-12-30',
        seconds: 240,
        pagesRead: 7,
        startedAt: '2026-12-30T14:00:02.000Z',
        endedAt: '2026-12-30T14:04:02.000Z',
      })
    )

    // Older snapshot arrives SECOND (e.g., delayed visibilitychange)
    const lateRes = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId: book.id,
        clientSessionKey: key,
        date: '2026-12-30',
        seconds: 150,
        pagesRead: 4,
        startedAt: '2026-12-30T14:00:00.000Z',
        endedAt: '2026-12-30T14:02:30.000Z',
      })
    )
    assert.equal(lateRes.status, 200)
    const { session } = await lateRes.json()
    assert.equal(session.seconds, 240)
    assert.equal(session.minutes, 4)
    assert.equal(session.pagesRead, 7)
    assert.equal(session.startedAt, '2026-12-30T14:00:00.000Z')
    assert.equal(session.endedAt, '2026-12-30T14:04:02.000Z')
  })

  it('4. Delayed PUT on automatic session (with clientSessionKey) never reduces values and never mutates date/startedAt/cycleId', async () => {
    const token = await createTestUserAndSignIn('idemUser4', 'PasswordI4!', '10.0.93.4')
    __setTestCookie(AUTH_COOKIE_NAME, token)

    const { book } = await (
      await booksPOST(
        jsonReq('http://localhost/api/books', 'POST', { title: 'Solaris', author: 'Stanislaw Lem', status: 'reading' })
      )
    ).json()

    const createRes = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId: book.id,
        clientSessionKey: 'rs_put_monotonic_0004',
        date: '2026-12-30',
        seconds: 300,
        pagesRead: 9,
        startedAt: '2026-12-30T15:00:00.000Z',
        endedAt: '2026-12-30T15:05:00.000Z',
      })
    )
    const { session: created } = await createRes.json()

    // Delayed PUT with smaller values + attempted date/startedAt/cycleId mutation
    const putRes = await sessionPUT(
      jsonReq(`http://localhost/api/sessions/${created.id}`, 'PUT', {
        seconds: 120,
        pagesRead: 3,
        date: '2025-01-01',
        startedAt: '2025-01-01T00:00:00.000Z',
        cycleId: 'injected-cycle-id',
        endedAt: '2026-12-30T15:02:00.000Z',
      }),
      { params: Promise.resolve({ id: created.id }) }
    )
    assert.equal(putRes.status, 200)
    const { session: afterPut } = await putRes.json()

    assert.equal(afterPut.seconds, 300)
    assert.equal(afterPut.minutes, 5)
    assert.equal(afterPut.pagesRead, 9)
    assert.equal(afterPut.date, '2026-12-30')
    assert.equal(afterPut.startedAt, '2026-12-30T15:00:00.000Z')
    assert.equal(afterPut.endedAt, '2026-12-30T15:05:00.000Z')
    assert.equal(afterPut.cycleId, created.cycleId)
  })

  it('5. Two different users using the exact same clientSessionKey do not collide (tenant isolation)', async () => {
    const tokenA = await createTestUserAndSignIn('idemTenantA', 'PasswordA1!', '10.0.93.5')
    const tokenB = await createTestUserAndSignIn('idemTenantB', 'PasswordB1!', '10.0.93.6')

    const sharedKey = 'rs_shared_key_tenants_05'

    __setTestCookie(AUTH_COOKIE_NAME, tokenA)
    const { book: bookA } = await (
      await booksPOST(jsonReq('http://localhost/api/books', 'POST', { title: 'Book A', author: 'A', status: 'reading' }))
    ).json()
    const resA = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId: bookA.id,
        clientSessionKey: sharedKey,
        seconds: 60,
        pagesRead: 2,
      })
    )
    assert.equal(resA.status, 201)

    __setTestCookie(AUTH_COOKIE_NAME, tokenB)
    const { book: bookB } = await (
      await booksPOST(jsonReq('http://localhost/api/books', 'POST', { title: 'Book B', author: 'B', status: 'reading' }))
    ).json()
    const resB = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId: bookB.id,
        clientSessionKey: sharedKey,
        seconds: 90,
        pagesRead: 3,
      })
    )
    assert.equal(resB.status, 201)

    const bodyA = await resA.json()
    const bodyB = await resB.json()
    assert.notEqual(bodyA.session.id, bodyB.session.id)
  })

  it('6 & 7. Reusing clientSessionKey for another book OR another reading cycle returns 409 Conflict', async () => {
    const token = await createTestUserAndSignIn('idemConflictUser', 'PasswordC1!', '10.0.93.7')
    __setTestCookie(AUTH_COOKIE_NAME, token)

    const { book: book1 } = await (
      await booksPOST(jsonReq('http://localhost/api/books', 'POST', { title: 'Book 1', author: 'A', status: 'reading' }))
    ).json()
    const { book: book2 } = await (
      await booksPOST(jsonReq('http://localhost/api/books', 'POST', { title: 'Book 2', author: 'B', status: 'reading' }))
    ).json()

    // Complete book1 to create cycle #1, then start reread cycle #2
    await completePOST(
      jsonReq(`http://localhost/api/books/${book1.id}/complete`, 'POST', {
        rating: 4,
        dateFinished: '2026-12-20',
      }),
      { params: Promise.resolve({ id: book1.id }) }
    )
    const rereadRes = await rereadPOST(
      jsonReq(`http://localhost/api/books/${book1.id}/reread`, 'POST', {}),
      { params: Promise.resolve({ id: book1.id }) }
    )
    const rereadBody = await rereadRes.json()
    const cycles = rereadBody.book.readingCycles as Array<{ id: string; cycleNumber: number }>
    assert.ok(cycles.length >= 2)
    const cycle1 = cycles.find((c) => c.cycleNumber === 1)!
    const cycle2 = cycles.find((c) => c.cycleNumber === 2)!

    const key = 'rs_conflict_key_0006'
    const firstRes = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId: book1.id,
        cycleId: cycle1.id,
        clientSessionKey: key,
        seconds: 100,
        pagesRead: 2,
      })
    )
    assert.equal(firstRes.status, 201)

    // Reuse key with another book -> 409
    const otherBookRes = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId: book2.id,
        clientSessionKey: key,
        seconds: 120,
        pagesRead: 3,
      })
    )
    assert.equal(otherBookRes.status, 409)

    // Reuse key with same book but another cycle -> 409
    const otherCycleRes = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId: book1.id,
        cycleId: cycle2.id,
        clientSessionKey: key,
        seconds: 120,
        pagesRead: 3,
      })
    )
    assert.equal(otherCycleRes.status, 409)
  })

  it('8 & 9. Sessions without clientSessionKey (manual/legacy) create independently and allow manual PUT edits', async () => {
    const token = await createTestUserAndSignIn('idemManualUser', 'PasswordM1!', '10.0.93.8')
    __setTestCookie(AUTH_COOKIE_NAME, token)

    const { book } = await (
      await booksPOST(jsonReq('http://localhost/api/books', 'POST', { title: 'Manual Book', author: 'A', status: 'reading' }))
    ).json()

    const r1 = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', { bookId: book.id, date: '2026-12-30', minutes: 30, pagesRead: 20 })
    )
    const r2 = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', { bookId: book.id, date: '2026-12-30', minutes: 15, pagesRead: 10 })
    )
    assert.equal(r1.status, 201)
    assert.equal(r2.status, 201)

    const s1 = (await r1.json()).session
    const s2 = (await r2.json()).session
    assert.notEqual(s1.id, s2.id)

    // Manual session without clientSessionKey allows lowering minutes via PUT
    const editRes = await sessionPUT(
      jsonReq(`http://localhost/api/sessions/${s1.id}`, 'PUT', { minutes: 20, pagesRead: 12 }),
      { params: Promise.resolve({ id: s1.id }) }
    )
    assert.equal(editRes.status, 200)
    const edited = (await editRes.json()).session
    assert.equal(edited.minutes, 20)
    assert.equal(edited.pagesRead, 12)
  })

  it('10 & 11. Client ReadingTrackerEngine + Coordinator: parallel keepalive with clientSessionKey, retry after network error, and deterministic guest mode', async () => {
    const engine = new ReadingTrackerEngine(() => 1_700_000_000_000)
    engine.start({ bookId: 'book-client-1', format: 'epub', initialPage: 1, totalPages: 100 })
    const generatedKey = engine.getClientSessionKey()
    assert.ok(generatedKey && generatedKey.startsWith('rs_'))
    assert.equal(engine.getSnapshot().clientSessionKey, generatedKey)

    // Parallel visibilitychange + pagehide with clientSessionKey: both allowed to send same key
    const coordinator = new ReadingSessionFlushCoordinator()
    let sessionId: string | null = null
    let addAttempts = 0
    const keepalivePayloads: Array<Record<string, unknown>> = []

    const snap: ReadingSessionSnapshot = {
      ...engine.getSnapshot(),
      seconds: 30,
      minutes: 0,
      pagesRead: 2,
    }

    const deps = {
      getSnapshot: () => ({ ...snap, sessionId }),
      getSessionId: () => sessionId,
      setSessionId: (id: string) => {
        sessionId = id
      },
      addSession: async () => {
        addAttempts += 1
        if (addAttempts === 1) throw new Error('Network dropped')
        return { id: 'sess-recovered-1' }
      },
      updateSession: async () => {},
      keepaliveFetch: (async (_url: string | URL | Request, init?: RequestInit) => {
        keepalivePayloads.push(JSON.parse(String(init?.body || '{}')))
        return new Response(null, { status: 201 })
      }) as typeof fetch,
    }

    // 1. visibilitychange fails with network error, pagehide keepalive still fires with same clientSessionKey
    const visP = coordinator.flush(deps, { isFinal: false })
    await coordinator.flush(deps, { isFinal: false, useKeepalive: true })
    await visP

    assert.equal(keepalivePayloads.length, 1)
    assert.equal(keepalivePayloads[0].clientSessionKey, generatedKey)

    // 2. Retry succeeds with same clientSessionKey
    await coordinator.flush(deps, { isFinal: false })
    assert.equal(addAttempts, 2)
    assert.equal(sessionId, 'sess-recovered-1')

    // 3. Guest mode deterministic key prevents duplicates across unload events
    const storage = makeMemoryStorage({
      lithub_guest_data: JSON.stringify({ books: [], sessions: [] }),
    })
    const guestEngine = new ReadingTrackerEngine(() => 1_700_000_010_000)
    guestEngine.start({ bookId: 'guest-book-1', format: 'epub', initialPage: 1, totalPages: 50 })
    const guestKey = guestEngine.getClientSessionKey()!

    const guestCoordinator = new ReadingSessionFlushCoordinator()
    let guestId: string | null = null
    let guestSeconds = 20

    const guestDeps = {
      getSnapshot: () => ({
        ...guestEngine.getSnapshot(),
        sessionId: guestId,
        seconds: guestSeconds,
        pagesRead: 2,
      }),
      getSessionId: () => guestId,
      setSessionId: (id: string) => {
        guestId = id
      },
      addSession: async () => ({ id: 'unused' }),
      updateSession: async () => {},
      storage,
    }

    await guestCoordinator.flush(guestDeps, { isFinal: false, useKeepalive: true })
    guestSeconds = 45
    await guestCoordinator.flush(guestDeps, { isFinal: true, useKeepalive: true })

    const parsedGuest = JSON.parse(storage.getItem('lithub_guest_data') || '{}')
    assert.equal(parsedGuest.sessions.length, 1)
    assert.equal(parsedGuest.sessions[0].id, `guest-session-${guestKey}`)
    assert.equal(parsedGuest.sessions[0].seconds, 45)
  })

  it('12. Null startedAt/endedAt/cycleId on idempotent POST & monotonic PUT work cleanly and SQL uses explicit PostgreSQL casts', async () => {
    const token = await createTestUserAndSignIn('idemNullUser', 'PasswordN1!', '10.0.93.9')
    __setTestCookie(AUTH_COOKIE_NAME, token)

    const { book } = await (
      await booksPOST(jsonReq('http://localhost/api/books', 'POST', { title: 'Null Test', author: 'A', status: 'reading' }))
    ).json()

    const key = 'rs_null_params_0012'
    const postRes = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId: book.id,
        clientSessionKey: key,
        date: '2026-12-30',
        seconds: 75,
        pagesRead: 1,
        startedAt: null,
        endedAt: null,
      })
    )
    assert.equal(postRes.status, 201)
    const { session: created } = await postRes.json()
    assert.equal(created.startedAt, null)
    assert.equal(created.endedAt, null)
    assert.equal(created.cycleId, null)

    const putRes = await sessionPUT(
      jsonReq(`http://localhost/api/sessions/${created.id}`, 'PUT', {
        seconds: 120,
        pagesRead: 3,
        endedAt: null,
      }),
      { params: Promise.resolve({ id: created.id }) }
    )
    assert.equal(putRes.status, 200)
    const { session: updated } = await putRes.json()
    assert.equal(updated.seconds, 120)
    assert.equal(updated.pagesRead, 3)
    assert.equal(updated.endedAt, null)

    // Verify explicit PostgreSQL parameter casts are present in SQL queries
    const idempSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/lib/sessions-idempotency.ts'),
      'utf8'
    )
    assert.equal(idempSrc.includes('${input.cycleId}::text'), true)
    assert.equal(idempSrc.includes('${input.startedAt}::timestamp(3)'), true)
    assert.equal(idempSrc.includes('${input.endedAt}::timestamp(3)'), true)
    assert.equal(idempSrc.includes('${incomingSeconds}::integer'), true)
    assert.equal(idempSrc.includes('${incomingPages}::integer'), true)
    assert.equal(idempSrc.includes('${incomingEndedAt}::timestamp(3)'), true)
  })

  it('13. Keepalive deduplicates identical payloads across consecutive close events, sends when seconds or pagesRead increase, and retries after failure', async () => {
    const coordinator = new ReadingSessionFlushCoordinator()
    let currentSnap: ReadingSessionSnapshot = {
      sessionId: null,
      clientSessionKey: 'rs_keepalive_dedup_13',
      bookId: 'book-keepalive-13',
      date: '2026-12-30',
      startedAt: '2026-12-30T10:00:00.000Z',
      endedAt: '2026-12-30T10:00:30.000Z',
      seconds: 30,
      minutes: 0,
      pagesRead: 2,
      currentPage: 10,
      progress: 10,
      lastCfi: null,
      visitedCount: 2,
    }

    let mode: 'ok' | 'throw' | 'reject' = 'ok'
    const sentPayloads: Array<{ seconds: number; pagesRead: number }> = []

    const deps = {
      getSnapshot: () => currentSnap,
      getSessionId: () => currentSnap.sessionId,
      setSessionId: () => {},
      addSession: async () => ({ id: 'unused' }),
      updateSession: async () => {},
      keepaliveFetch: ((_url: string | URL | Request, init?: RequestInit) => {
        if (mode === 'throw') {
          throw new Error('Sync fetch dispatch failure')
        }
        const parsed = JSON.parse(String(init?.body || '{}'))
        sentPayloads.push({ seconds: parsed.seconds, pagesRead: parsed.pagesRead })
        if (mode === 'reject') {
          return Promise.reject(new Error('Async network failure'))
        }
        return Promise.resolve(new Response(null, { status: 201 }))
      }) as typeof fetch,
    }

    // 1. Consecutive pagehide -> beforeunload -> unmount with identical payload -> only 1 sent
    await coordinator.flush(deps, { isFinal: false, useKeepalive: true })
    await coordinator.flush(deps, { isFinal: false, useKeepalive: true })
    await coordinator.flush(deps, { isFinal: true, useKeepalive: true })
    assert.equal(sentPayloads.length, 1)
    assert.deepEqual(sentPayloads[0], { seconds: 30, pagesRead: 2 })

    // 2. Increased seconds -> new keepalive sent
    currentSnap = { ...currentSnap, seconds: 45 }
    await coordinator.flush(deps, { isFinal: false, useKeepalive: true })
    assert.equal(sentPayloads.length, 2)
    assert.deepEqual(sentPayloads[1], { seconds: 45, pagesRead: 2 })

    // 3. Increased pagesRead (same seconds) -> new keepalive sent
    currentSnap = { ...currentSnap, pagesRead: 3 }
    await coordinator.flush(deps, { isFinal: false, useKeepalive: true })
    assert.equal(sentPayloads.length, 3)
    assert.deepEqual(sentPayloads[2], { seconds: 45, pagesRead: 3 })

    // 4. Synchronous throw does NOT mark payload as sent -> retry with same payload succeeds
    currentSnap = { ...currentSnap, seconds: 60 }
    mode = 'throw'
    await coordinator.flush(deps, { isFinal: false, useKeepalive: true })
    assert.equal(sentPayloads.length, 3)

    mode = 'ok'
    await coordinator.flush(deps, { isFinal: false, useKeepalive: true })
    assert.equal(sentPayloads.length, 4)
    assert.deepEqual(sentPayloads[3], { seconds: 60, pagesRead: 3 })

    // 5. Async rejection reverts lastKeepaliveSent -> retry with same payload succeeds
    currentSnap = { ...currentSnap, seconds: 75 }
    mode = 'reject'
    await coordinator.flush(deps, { isFinal: false, useKeepalive: true })
    // Let microtask rejection handler run
    await new Promise((r) => setTimeout(r, 10))
    assert.equal(sentPayloads.length, 5)

    mode = 'ok'
    await coordinator.flush(deps, { isFinal: false, useKeepalive: true })
    assert.equal(sentPayloads.length, 6)
    assert.deepEqual(sentPayloads[5], { seconds: 75, pagesRead: 3 })
  })

  it('14. Keepalive epoch & reference-identity guard: stale P1 rejection after reset() never mutates new session, and consecutive P1+P2 failures allow clean retry', async () => {
    const coordinator = new ReadingSessionFlushCoordinator()
    const makeSnap = (bookId: string, key: string, seconds: number, pagesRead: number): ReadingSessionSnapshot => ({
      sessionId: null,
      clientSessionKey: key,
      bookId,
      date: '2026-12-30',
      startedAt: '2026-12-30T10:00:00.000Z',
      endedAt: '2026-12-30T10:00:30.000Z',
      seconds,
      minutes: Math.floor(seconds / 60),
      pagesRead,
      currentPage: 10,
      progress: 10,
      lastCfi: null,
      visitedCount: pagesRead,
    })

    // Scenario A: P1 pending -> reset() (book switch) -> P2 with IDENTICAL {30, 2} -> P1 rejects later
    let rejectP1!: (err: Error) => void
    let callIdx = 0
    const dispatched: Array<{ bookId: string; seconds: number; pagesRead: number }> = []

    const createDeps = (getSnap: () => ReadingSessionSnapshot) => ({
      getSnapshot: getSnap,
      getSessionId: () => null,
      setSessionId: () => {},
      addSession: async () => ({ id: 'unused' }),
      updateSession: async () => {},
      keepaliveFetch: ((_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || '{}'))
        dispatched.push({ bookId: body.bookId, seconds: body.seconds, pagesRead: body.pagesRead })
        callIdx += 1
        if (callIdx === 1) {
          return new Promise<Response>((_res, rej) => {
            rejectP1 = rej
          })
        }
        return Promise.resolve(new Response(null, { status: 201 }))
      }) as typeof fetch,
    })

    const snapBook1 = makeSnap('book-1', 'rs_epoch_book1_key', 30, 2)
    await coordinator.flush(createDeps(() => snapBook1), { isFinal: false, useKeepalive: true })
    assert.equal(dispatched.length, 1)

    // Switch book -> reset()
    coordinator.reset()

    // New session sends identical { seconds: 30, pagesRead: 2 }
    const snapBook2 = makeSnap('book-2', 'rs_epoch_book2_key', 30, 2)
    await coordinator.flush(createDeps(() => snapBook2), { isFinal: false, useKeepalive: true })
    assert.equal(dispatched.length, 2)

    // Now stale P1 from book-1 rejects asynchronously
    rejectP1(new Error('Stale book-1 network error'))
    await new Promise((r) => setTimeout(r, 10))

    // Book-2 state must NOT have been reverted: another identical keepalive for book-2 is still deduplicated
    await coordinator.flush(createDeps(() => snapBook2), { isFinal: true, useKeepalive: true })
    assert.equal(dispatched.length, 2, 'Stale rejection from previous session must not reset new session keepalive state')

    // Scenario B: P1 fails AND P2 fails -> retry with either value succeeds cleanly
    coordinator.reset()
    let failNext = true
    const retryDispatched: Array<{ seconds: number; pagesRead: number }> = []
    let activeSnap = makeSnap('book-3', 'rs_epoch_book3_key', 30, 2)

    const retryDeps = {
      getSnapshot: () => activeSnap,
      getSessionId: () => null,
      setSessionId: () => {},
      addSession: async () => ({ id: 'unused' }),
      updateSession: async () => {},
      keepaliveFetch: ((_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || '{}'))
        retryDispatched.push({ seconds: body.seconds, pagesRead: body.pagesRead })
        if (failNext) {
          return Promise.reject(new Error('Network offline'))
        }
        return Promise.resolve(new Response(null, { status: 201 }))
      }) as typeof fetch,
    }

    // P1 fails
    await coordinator.flush(retryDeps, { isFinal: false, useKeepalive: true })
    // P2 (higher values) also fails
    activeSnap = makeSnap('book-3', 'rs_epoch_book3_key', 45, 3)
    await coordinator.flush(retryDeps, { isFinal: false, useKeepalive: true })
    await new Promise((r) => setTimeout(r, 10))
    assert.equal(retryDispatched.length, 2)

    // Retry after both failures succeeds cleanly (lastKeepaliveSent was reset to null, not P1's failed value)
    failNext = false
    await coordinator.flush(retryDeps, { isFinal: true, useKeepalive: true })
    assert.equal(retryDispatched.length, 3)
    assert.deepEqual(retryDispatched[2], { seconds: 45, pagesRead: 3 })
  })
})
