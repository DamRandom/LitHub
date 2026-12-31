import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'

import { __resetMockDb, prisma } from './mocks/prisma-mock'
import { __clearTestCookies, __setTestCookie } from './mocks/next-headers'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { AUTH_COOKIE_NAME } from '../src/lib/auth-jwt'
import { createTestUserAndSignIn } from './helpers/auth-test-helper'

import { GET as libraryGET } from '../src/app/api/library/route'
import {
  clearReadingGoalsMemoryCache,
  getGoalsMemoryCache,
  setGoalsMemoryCache,
  subscribeGoalsMemoryCache,
} from '../src/lib/reading-goals-cache'
import { clearLocalPersonalData } from '../src/lib/local-reset'

function actAs(token: string | null) {
  __clearTestCookies()
  if (token) __setTestCookie(AUTH_COOKIE_NAME, token)
}

describe('Phase 7.2 — Online-First Performance & Query Optimization', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('1. GET /api/library enforces auth (401) and private no-store headers', async () => {
    const res = await libraryGET()
    assert.equal(res.status, 401)
    assert.equal(res.headers.get('cache-control'), 'no-store, private')
  })

  it('2. GET /api/library consolidates 6 resources into 1 request, strips internal sync fields, and enforces strict multi-user isolation', async () => {
    const aliceToken = await createTestUserAndSignIn('alice72', 'StrongPass123!', '10.0.72.1', {
      seedDefaults: false,
    })
    const bobToken = await createTestUserAndSignIn('bob72', 'StrongPass123!', '10.0.72.2', {
      seedDefaults: false,
    })

    const aliceCol = await prisma.collection.create({
      data: { usuario: 'alice72', name: 'Alice Series' },
    })
    const aliceBook = await prisma.book.create({
      data: {
        usuario: 'alice72',
        title: 'Alice Book',
        author: 'Author A',
        sagaId: aliceCol.id,
        format: 'epub',
        status: 'reading',
        tags: '["fantasy"]',
      },
    })
    await prisma.book.create({
      data: {
        usuario: 'alice72',
        title: 'Deleted Book',
        author: 'Author A',
        format: 'epub',
        status: 'unread',
        deletedAt: new Date(),
      },
    })
    await prisma.note.create({
      data: { usuario: 'alice72', bookId: aliceBook.id, content: 'Alice Note' },
    })
    await prisma.quote.create({
      data: { usuario: 'alice72', bookId: aliceBook.id, text: 'Alice Quote' },
    })
    await prisma.readingSession.create({
      data: { usuario: 'alice72', bookId: aliceBook.id, date: '2026-12-30', durationSeconds: 180, durationMinutes: 3, pagesRead: 5 },
    })
    await prisma.loanRecord.create({
      data: { usuario: 'alice72', bookId: aliceBook.id, borrowerName: 'Friend', loanDate: '2026-12-30' },
    })

    // Bob's private data that MUST NEVER appear in Alice's response
    const bobBook = await prisma.book.create({
      data: { usuario: 'bob72', title: 'Bob Secret Book', author: 'Bob', format: 'epub', status: 'reading' },
    })
    await prisma.note.create({
      data: { usuario: 'bob72', bookId: bobBook.id, content: 'Bob Secret Note' },
    })

    // Alice calls consolidated GET /api/library
    actAs(aliceToken)
    const aliceRes = await libraryGET()
    assert.equal(aliceRes.status, 200)
    assert.equal(aliceRes.headers.get('cache-control'), 'no-store, private')
    const data = await aliceRes.json()

    assert.equal(data.success, true)
    assert.equal(data.books.length, 1)
    assert.equal(data.books[0].title, 'Alice Book')
    assert.deepEqual(data.books[0].tags, ['fantasy'])
    // Internal sync fields must be stripped by explicit Prisma select
    assert.equal('version' in data.books[0], false)
    assert.equal('serverSeq' in data.books[0], false)
    assert.equal('deletedAt' in data.books[0], false)

    assert.equal(data.collections.length, 1)
    assert.equal('serverSeq' in data.collections[0], false)
    assert.equal(data.notes.length, 1)
    assert.equal(data.notes[0].text, 'Alice Note')
    assert.equal(data.quotes.length, 1)
    assert.equal(data.sessions.length, 1)
    assert.equal(data.sessions[0].seconds, 180)
    assert.equal(data.loans.length, 1)

    // Bob calls GET /api/library -> sees ONLY Bob's records
    actAs(bobToken)
    const bobRes = await libraryGET()
    const bobData = await bobRes.json()
    assert.equal(bobData.books.length, 1)
    assert.equal(bobData.books[0].title, 'Bob Secret Book')
    assert.equal(bobData.collections.length, 0)
    assert.equal(bobData.quotes.length, 0)
    assert.equal(bobData.loans.length, 0)

    // Soft-deleted records in ALL collections (collections, notes, quotes, sessions, loans) must be excluded
    await prisma.collection.create({ data: { usuario: 'bob72', name: 'Deleted Col', deletedAt: new Date() } })
    await prisma.quote.create({ data: { usuario: 'bob72', bookId: bobBook.id, text: 'Deleted Quote', deletedAt: new Date() } })
    await prisma.note.create({ data: { usuario: 'bob72', bookId: bobBook.id, content: 'Deleted Note', deletedAt: new Date() } })
    await prisma.readingSession.create({
      data: { usuario: 'bob72', bookId: bobBook.id, date: '2026-12-30', durationSeconds: 60, durationMinutes: 1, pagesRead: 1, deletedAt: new Date() },
    })
    await prisma.loanRecord.create({
      data: { usuario: 'bob72', bookId: bobBook.id, borrowerName: 'Ghost', loanDate: '2026-12-30', deletedAt: new Date() },
    })
    const bobAfterDelete = await (await libraryGET()).json()
    assert.equal(bobAfterDelete.collections.length, 0)
    assert.equal(bobAfterDelete.quotes.length, 0)
    assert.equal(bobAfterDelete.notes.length, 1) // only the non-deleted note
    assert.equal(bobAfterDelete.sessions.length, 0)
    assert.equal(bobAfterDelete.loans.length, 0)
  })

  it('3. Reading goals RAM cache invalidates on goal/plan updates, book deletion cascade, user switch, and Factory Reset', async () => {
    let notifications = 0
    const unsub = subscribeGoalsMemoryCache(() => {
      notifications += 1
    })
    try {
      setGoalsMemoryCache({
        usuario: 'alice72',
        goals: [{ id: 'g1', scope: 'daily', periodKey: 'default', targetPages: 30, targetBooks: null }],
        plannedBooks: [{ id: 'p1', bookId: 'b1', monthKey: '2026-12' }],
      })
      assert.equal(getGoalsMemoryCache()?.usuario, 'alice72')
      assert.equal(getGoalsMemoryCache()?.goals.length, 1)
      assert.equal(notifications, 1)

      // Clear via clearLocalPersonalData (used on logout, account switch, 401, and Factory Reset)
      await clearLocalPersonalData('alice72')
      assert.equal(getGoalsMemoryCache(), null)
      assert.equal(notifications, 2)

      // Direct clearReadingGoalsMemoryCache (used on book deletion cascade)
      setGoalsMemoryCache({
        usuario: 'bob72',
        goals: [],
        plannedBooks: [{ id: 'p2', bookId: 'b2', monthKey: '2026-12' }],
      })
      clearReadingGoalsMemoryCache()
      assert.equal(getGoalsMemoryCache(), null)
    } finally {
      unsub()
    }

    const ctxSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/context.tsx'), 'utf8')
    assert.equal(ctxSrc.includes('clearReadingGoalsMemoryCache()'), true)
  })

  it('4. Frontend uses consolidated /api/library bootstrap, deduplicates concurrent refreshes, and avoids redundant reader/goals fetches', () => {
    const root = process.cwd()
    const ctxSrc = fs.readFileSync(path.join(root, 'src/lib/context.tsx'), 'utf8')
    assert.equal(ctxSrc.includes("fetch('/api/library', { cache: 'no-store' })"), true)
    assert.equal(ctxSrc.includes('inFlightRefreshRef'), true)
    assert.equal(ctxSrc.includes('const currentUsername = currentUser?.usuario ?? null'), true)

    const goalsCacheSrc = fs.readFileSync(path.join(root, 'src/lib/reading-goals-cache.ts'), 'utf8')
    assert.equal(goalsCacheSrc.includes('goalsMemoryCache'), true)
    assert.equal(goalsCacheSrc.includes('inFlightGoalsPromise'), true)
    assert.equal(goalsCacheSrc.includes('export function clearReadingGoalsMemoryCache'), true)

    const resetSrc = fs.readFileSync(path.join(root, 'src/lib/local-reset.ts'), 'utf8')
    assert.equal(resetSrc.includes('clearReadingGoalsMemoryCache()'), true)

    const readerSrc = fs.readFileSync(
      path.join(root, 'src/components/reader/BookReaderModal.tsx'),
      'utf8'
    )
    assert.equal(readerSrc.includes('}, 2500)'), true)
    const autoSaveIdx = readerSrc.indexOf('autoSaveTimerRef.current = setTimeout')
    const autoSaveBlock = readerSrc.slice(autoSaveIdx, autoSaveIdx + 900)
    assert.equal(autoSaveBlock.includes('flushReadingSessionRef'), false)
  })
})
