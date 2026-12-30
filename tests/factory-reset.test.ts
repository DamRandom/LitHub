import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'

import { POST as resetPOST } from '../src/app/api/account/reset/route'
import { POST as loginPOST } from '../src/app/api/auth/login/route'
import { GET as meGET } from '../src/app/api/auth/me/route'
import { GET as booksGET, POST as booksPOST } from '../src/app/api/books/route'
import { GET as collectionsGET, POST as collectionsPOST } from '../src/app/api/collections/route'
import { GET as notesGET, POST as notesPOST } from '../src/app/api/notes/route'
import { GET as quotesGET, POST as quotesPOST } from '../src/app/api/quotes/route'
import { GET as sessionsGET, POST as sessionsPOST } from '../src/app/api/sessions/route'
import { GET as goalsGET, PUT as goalsPUT } from '../src/app/api/stats/goals/route'
import { AUTH_COOKIE_NAME } from '../src/lib/auth-jwt'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { DEFAULT_BOOK_CATALOG } from '../src/lib/sample-books'
import { computeReadingStreak } from '../src/lib/reading-streak'
import {
  computeAnnualStats,
  computeDailyStats,
  computeMonthCalendar,
  computeMonthlyStats,
} from '../src/lib/statistics'
import { __resetMockDb, __setMockTxFailureHook, prisma as mockPrisma } from './mocks/prisma-mock'
import { __clearTestCookies, __getTestCookie, __setTestCookie } from './mocks/next-headers'
import { createTestUserAndSignIn } from './helpers/auth-test-helper'

const ROOT = process.cwd()

function jsonReq(url: string, method: string, body: unknown, ip = '10.0.88.1'): Request {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-real-ip': ip },
    body: JSON.stringify(body),
  })
}

describe('Factory Reset: Transactional Wipe, Security, Isolation, Counters & Recovery', () => {
  beforeEach(async () => {
    __resetMockDb()
    __setMockTxFailureHook(null)
    __clearTestCookies()
    await resetRateLimitStore()
  })

  it('1 & 2. rejects unauthenticated requests (401), missing confirmation (400), and wrong password (401) without deleting data', async () => {
    // 2. Unauthenticated
    const unauth = await resetPOST(
      jsonReq('http://localhost/api/account/reset', 'POST', {
        currentPassword: 'AnyPassword1234!',
        confirmReset: true,
      })
    )
    assert.equal(unauth.status, 401)

    const token = await createTestUserAndSignIn('reset_guard', 'StrongPass1234!', '10.0.88.2')
    __setTestCookie(AUTH_COOKIE_NAME, token)

    await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Personal Novel',
        author: 'A. Writer',
        pages: 200,
        format: 'epub',
        status: 'reading',
      })
    )

    // Missing explicit confirmation
    const noConfirm = await resetPOST(
      jsonReq('http://localhost/api/account/reset', 'POST', {
        currentPassword: 'StrongPass1234!',
        confirmReset: false,
      })
    )
    assert.equal(noConfirm.status, 400)

    // 1. Wrong password
    const wrongPw = await resetPOST(
      jsonReq('http://localhost/api/account/reset', 'POST', {
        currentPassword: 'WrongPassword999!',
        confirmReset: true,
      })
    )
    assert.equal(wrongPw.status, 401)

    // Verify personal book was NOT deleted
    const listAfter = await (await booksGET()).json()
    assert.equal(listAfter.books.length, 3)
  })

  it('3, 4, 5, 6, 7, 8, 9 & 10. wipes all personal data for User A only, preserves User B & account credentials & server defaults, zeroes all counters, revokes old tokens, and bumps dataEpoch', async () => {
    const tokenA = await createTestUserAndSignIn('user_reset_a', 'UserAPassword123!', '10.0.88.10')
    const tokenB = await createTestUserAndSignIn('user_reset_b', 'UserBPassword123!', '10.0.88.11')

    // Populate User B with personal data that MUST NOT be affected
    __setTestCookie(AUTH_COOKIE_NAME, tokenB)
    const bookBRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'User B Private Book',
        author: 'Author B',
        pages: 300,
        format: 'epub',
        status: 'reading',
      })
    )
    const bookB = (await bookBRes.json()).book
    await notesPOST(jsonReq('http://localhost/api/notes', 'POST', { bookId: bookB.id, text: 'User B note' }))

    // Populate User A with personal book, collection, note, quote, highlight, session, goal, preferences, idempotency
    __setTestCookie(AUTH_COOKIE_NAME, tokenA)
    const colARes = await collectionsPOST(
      jsonReq('http://localhost/api/collections', 'POST', { name: 'My Custom Shelf' })
    )
    const colA = (await colARes.json()).collection

    const bookARes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'User A Personal Book',
        author: 'Author A',
        pages: 350,
        format: 'epub',
        status: 'finished',
        progress: 100,
        dateFinished: '2026-12-30',
        sagaId: colA.id,
      })
    )
    const bookA = (await bookARes.json()).book

    await notesPOST(jsonReq('http://localhost/api/notes', 'POST', { bookId: bookA.id, text: 'Personal note A' }))
    await quotesPOST(jsonReq('http://localhost/api/quotes', 'POST', { bookId: bookA.id, text: 'Personal quote A' }))
    await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId: bookA.id,
        date: '2026-12-30',
        seconds: 1800,
        minutes: 30,
        pagesRead: 42,
      })
    )
    await goalsPUT(
      jsonReq('http://localhost/api/stats/goals', 'PUT', {
        scope: 'daily',
        periodKey: 'default',
        targetPages: 50,
      })
    )
    await mockPrisma.highlight.create({
      data: { bookId: bookA.id, usuario: 'user_reset_a', cfiRange: 'epubcfi(/6/2)', text: 'Highlight A' },
    })
    await mockPrisma.userPreferences.create({
      data: { usuario: 'user_reset_a', theme: 'dark', fontSize: 120 },
    })
    await mockPrisma.idempotencyRecord.create({
      data: { usuario: 'user_reset_a', idempotencyKey: 'op-old-1', endpoint: '/api/sync/push', responseJson: '{}' },
    })

    // Execute Factory Reset for User A (even if someone maliciously passes another usuario in body, it is ignored!)
    const resetRes = await resetPOST(
      jsonReq('http://localhost/api/account/reset', 'POST', {
        usuario: 'user_reset_b', // ignored by server!
        currentPassword: 'UserAPassword123!',
        confirmReset: true,
      }, '10.0.88.12')
    )
    assert.equal(resetRes.status, 200)
    const resetBody = await resetRes.json()
    assert.equal(resetBody.success, true)
    assert.equal(resetBody.dataEpoch, 2)

    // 7. Old session token from other devices is immediately revoked; fresh token is issued for current device
    const freshTokenA = __getTestCookie(AUTH_COOKIE_NAME)
    assert.ok(freshTokenA && freshTokenA !== tokenA)
    __setTestCookie(AUTH_COOKIE_NAME, tokenA)
    assert.equal((await meGET()).status, 401)
    __setTestCookie(AUTH_COOKIE_NAME, freshTokenA)
    assert.equal((await meGET()).status, 200)

    // 4 & 7. Only the 2 permanent default books remain (in clean unread/0% state) + 1 default collection
    const booksAfter = (await (await booksGET()).json()).books
    const colsAfter = (await (await collectionsGET()).json()).collections
    const notesAfter = (await (await notesGET()).json()).notes
    const quotesAfter = (await (await quotesGET()).json()).quotes
    const sessionsAfter = (await (await sessionsGET(new Request('http://localhost/api/sessions'))).json()).sessions
    const goalsAfter = (await (await goalsGET(new Request('http://localhost/api/goals'))).json()).goals

    assert.equal(booksAfter.length, 2)
    assert.deepEqual(
      booksAfter.map((b: { defaultBookKey: string }) => b.defaultBookKey).sort(),
      DEFAULT_BOOK_CATALOG.map((b) => b.defaultBookKey).sort()
    )
    assert.ok(booksAfter.every((b: { status: string; progress: number; dateFinished: string | null }) => b.status === 'unread' && b.progress === 0 && b.dateFinished === null))
    assert.equal(colsAfter.length, 1)
    assert.equal(notesAfter.length, 0)
    assert.equal(quotesAfter.length, 0)
    assert.equal(sessionsAfter.length, 0)
    assert.equal(goalsAfter.length, 0)
    assert.equal((await mockPrisma.highlight.findMany({ where: { usuario: 'user_reset_a' } })).length, 0)
    assert.equal((await mockPrisma.userPreferences.findMany({ where: { usuario: 'user_reset_a' } })).length, 0)
    assert.equal((await mockPrisma.idempotencyRecord.findMany({ where: { usuario: 'user_reset_a' } })).length, 0)

    // 8 & 9. Every single statistics counter & streak is strictly ZERO
    const now = new Date(2026, 11, 30, 12, 0, 0)
    const daily = computeDailyStats(booksAfter, sessionsAfter, '2026-12-30')
    const monthly = computeMonthlyStats(booksAfter, sessionsAfter, 2026, 11, null, now)
    const annual = computeAnnualStats(booksAfter, sessionsAfter, 2026, 'all', now)
    const streak = computeReadingStreak(sessionsAfter, now)
    const calendar = computeMonthCalendar(booksAfter, sessionsAfter, 2026, 11, 'all', now)

    assert.equal(daily.pagesRead, 0)
    assert.equal(daily.totalSeconds, 0)
    assert.equal(monthly.totalPages, 0)
    assert.equal(monthly.readingDays, 0)
    assert.equal(annual.totalBooksFinished, 0)
    assert.equal(annual.totalPages, 0)
    assert.equal(annual.activeMonths, 0)
    assert.equal(streak.currentStreak, 0)
    assert.equal(streak.bestStreak, 0)
    assert.equal(calendar.some((c) => c.hasReadingActivity || c.hasFinishedBooks), false)

    // 6. Permanent default EPUB files on disk remain completely intact
    for (const defBook of DEFAULT_BOOK_CATALOG) {
      assert.equal(fs.existsSync(path.join(ROOT, 'public', defBook.fileUrl)), true)
    }

    // 5. Account & credentials preserved (User A can still log in with same password)
    __clearTestCookies()
    const relogin = await loginPOST(
      jsonReq('http://localhost/api/auth/login', 'POST', {
        usuario: 'user_reset_a',
        password: 'UserAPassword123!',
      }, '10.0.88.13')
    )
    assert.equal(relogin.status, 200)

    // 3. User B's data is 100% untouched
    __setTestCookie(AUTH_COOKIE_NAME, tokenB)
    const booksB = (await (await booksGET()).json()).books
    const notesB = (await (await notesGET()).json()).notes
    assert.equal(booksB.length, 3)
    assert.equal(notesB.length, 1)
  })

  it('11 & 12. rolls back atomically on interruption and leaves clean state under concurrent reset calls', async () => {
    const token = await createTestUserAndSignIn('reset_atomic', 'AtomicPass1234!', '10.0.88.20')
    __setTestCookie(AUTH_COOKIE_NAME, token)

    await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Must Survive Rollback',
        author: 'Rollback Author',
        pages: 180,
        format: 'epub',
        status: 'reading',
      })
    )

    // 12. Simulate interruption inside transaction -> full rollback, 0 partial deletion!
    __setMockTxFailureHook(() => {
      throw new Error('Simulated mid-transaction DB failure')
    })

    const failedReset = await resetPOST(
      jsonReq('http://localhost/api/account/reset', 'POST', {
        currentPassword: 'AtomicPass1234!',
        confirmReset: true,
      }, '10.0.88.21')
    )
    assert.equal(failedReset.status, 500)

    // All 3 books must still exist intact after rollback
    const afterRollback = (await (await booksGET()).json()).books
    assert.equal(afterRollback.length, 3)
    assert.ok(afterRollback.some((b: { title: string }) => b.title === 'Must Survive Rollback'))

    // 11. Concurrent reset calls finish cleanly with exact 2 default books (no partial/corrupted state)
    const [r1, r2] = await Promise.all([
      resetPOST(
        jsonReq('http://localhost/api/account/reset', 'POST', {
          currentPassword: 'AtomicPass1234!',
          confirmReset: true,
        }, '10.0.88.22')
      ),
      resetPOST(
        jsonReq('http://localhost/api/account/reset', 'POST', {
          currentPassword: 'AtomicPass1234!',
          confirmReset: true,
        }, '10.0.88.22')
      ),
    ])
    assert.equal(r1.status, 200)
    assert.equal(r2.status, 200)

    const freshToken = __getTestCookie(AUTH_COOKIE_NAME)
    assert.ok(freshToken)
    __setTestCookie(AUTH_COOKIE_NAME, freshToken)
    const finalBooks = (await (await booksGET()).json()).books
    assert.equal(finalBooks.length, 2)
  })
})
