import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

// Ensure isolated test harness is active before importing route handlers
process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'

import {
  computeReadingStreak,
  formatLocalDateKey,
  isValidReadingActivity,
  MIN_STREAK_PAGES_READ,
  MIN_STREAK_READING_SECONDS,
} from '../src/lib/reading-streak'
import type { ReadingSession } from '../src/lib/store'
import { __resetMockDb } from './mocks/prisma-mock'
import { __clearTestCookies, __getTestCookie, __setTestCookie } from './mocks/next-headers'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { AUTH_COOKIE_NAME } from '../src/lib/auth-jwt'

import { POST as registerPOST } from '../src/app/api/auth/register/route'
import { POST as booksPOST, GET as booksGET } from '../src/app/api/books/route'
import { GET as sessionsGET, POST as sessionsPOST } from '../src/app/api/sessions/route'
import { GET as loansGET, POST as loansPOST } from '../src/app/api/loans/route'
import { PUT as loanByIdPUT, DELETE as loanByIdDELETE } from '../src/app/api/loans/[id]/route'

function makeSession(overrides: Partial<ReadingSession>): ReadingSession {
  return {
    id: `s-${Math.random().toString(36).slice(2)}`,
    bookId: 'book-1',
    date: '2026-12-28',
    minutes: 15,
    seconds: 900,
    pagesRead: 10,
    ...overrides,
  }
}

function jsonReq(url: string, method: string, body: unknown, ip = '10.0.9.1'): Request {
  return new Request(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-real-ip': ip,
    },
    body: JSON.stringify(body),
  })
}

async function registerUser(usuario: string, password: string, ip: string) {
  __clearTestCookies()
  const res = await registerPOST(
    jsonReq('http://localhost/api/auth/register', 'POST', {
      usuario,
      password,
      nombre: usuario,
      apellido: 'Tester',
      edad: 28,
      sexo: 'Male',
    }, ip)
  )
  assert.equal(res.status, 201)
  return __getTestCookie(AUTH_COOKIE_NAME) || ''
}

function actAs(token: string | null) {
  __clearTestCookies()
  if (token) __setTestCookie(AUTH_COOKIE_NAME, token)
}

describe('Reading Streak: Real Activity Rules, Deduplication, Reset & Persistence', () => {
  it('1. opening LitHub without reading sessions keeps streak at 0 and all weekdays incomplete', () => {
    const now = new Date(2026, 11, 28, 12, 0, 0) // Monday Dec 28, 2026
    const result = computeReadingStreak([], now)
    assert.equal(result.currentStreak, 0)
    assert.equal(result.bestStreak, 0)
    assert.equal(result.readToday, false)
    assert.equal(result.totalReadingDays, 0)
    assert.deepEqual(
      result.weekDays.map((d) => d.abbrLabel),
      ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
    )
    assert.ok(result.weekDays.every((d) => d.completed === false))
  })

  it('2. opening a book and closing immediately (< 60s and 0 pages advanced) does not increment streak', () => {
    const now = new Date(2026, 11, 28, 12, 0, 0)
    const immediateClose = makeSession({
      date: '2026-12-28',
      minutes: 0,
      seconds: 5,
      pagesRead: 0,
    })
    const almostMinuteNoPage = makeSession({
      date: '2026-12-28',
      minutes: 0,
      seconds: MIN_STREAK_READING_SECONDS - 1,
      pagesRead: 0,
    })
    assert.equal(isValidReadingActivity(immediateClose), false)
    assert.equal(isValidReadingActivity(almostMinuteNoPage), false)

    const result = computeReadingStreak([immediateClose, almostMinuteNoPage], now)
    assert.equal(result.currentStreak, 0)
    assert.equal(result.bestStreak, 0)
    assert.equal(result.readToday, false)
    assert.equal(result.weekDays[0].completed, false)

    // Guard against regression in BookReaderModal: pagesRead must never be floored at 1
    const readerSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/reader/BookReaderModal.tsx'),
      'utf8'
    )
    assert.equal(readerSrc.includes('Math.max(1, currentPageRef.current - initialPageRef.current)'), false)
    assert.equal(readerSrc.includes('Math.max(0, currentPageRef.current - initialPageRef.current)'), true)
  })

  it('3. reading actively for at least 60 seconds increments the streak even with 0 pages turned', () => {
    const now = new Date(2026, 11, 28, 12, 0, 0)
    const activeMinute = makeSession({
      date: '2026-12-28',
      minutes: 1,
      seconds: MIN_STREAK_READING_SECONDS,
      pagesRead: 0,
    })
    assert.equal(isValidReadingActivity(activeMinute), true)

    const result = computeReadingStreak([activeMinute], now)
    assert.equal(result.currentStreak, 1)
    assert.equal(result.bestStreak, 1)
    assert.equal(result.readToday, true)
    assert.equal(result.weekDays[0].completed, true)
  })

  it('4. advancing at least 1 page also counts as valid reading activity', () => {
    const now = new Date(2026, 11, 28, 12, 0, 0)
    const onePageAdvanced = makeSession({
      date: '2026-12-28',
      minutes: 0,
      seconds: 25,
      pagesRead: MIN_STREAK_PAGES_READ,
    })
    assert.equal(isValidReadingActivity(onePageAdvanced), true)

    const result = computeReadingStreak([onePageAdvanced], now)
    assert.equal(result.currentStreak, 1)
    assert.equal(result.readToday, true)
    assert.equal(result.weekDays[0].completed, true)
  })

  it('5. multiple sessions during the same day count as a single day and days without activity stay incomplete', () => {
    // Wednesday Dec 30, 2026 (local noon): Mon & Wed read, Tue skipped -> Tue must remain incomplete
    const now = new Date(2026, 11, 30, 12, 0, 0)
    const sessions: ReadingSession[] = [
      makeSession({ date: '2026-12-30', minutes: 10, seconds: 600, pagesRead: 4 }),
      makeSession({ date: '2026-12-30', minutes: 20, seconds: 1200, pagesRead: 8 }), // same day -> still 1 day
      makeSession({ date: '2026-12-28', minutes: 15, seconds: 900, pagesRead: 5 }),
    ]

    const result = computeReadingStreak(sessions, now)
    assert.equal(result.currentStreak, 1)
    assert.equal(result.bestStreak, 1)
    assert.equal(result.readToday, true)
    assert.equal(result.totalReadingDays, 2)
    assert.equal(result.weekDays[0].completed, true) // Mon Dec 28
    assert.equal(result.weekDays[1].completed, false) // Tue Dec 29 (no activity)
    assert.equal(result.weekDays[2].completed, true) // Wed Dec 30 (today)
    assert.equal(result.weekDays[2].isToday, true)
    assert.equal(result.weekDays[3].completed, false) // Thu Dec 31 (future)
    assert.equal(result.weekDays[3].isFuture, true)
  })

  it('preserves active streak when user read yesterday and has not read today yet', () => {
    const now = new Date(2026, 11, 28, 10, 0, 0)
    const sessions: ReadingSession[] = [
      makeSession({ date: '2026-12-27', minutes: 20, seconds: 1200 }),
      makeSession({ date: '2026-12-26', minutes: 15, seconds: 900 }),
    ]
    const result = computeReadingStreak(sessions, now)
    assert.equal(result.currentStreak, 2)
    assert.equal(result.bestStreak, 2)
    assert.equal(result.readToday, false)
  })

  it('resets current streak when broken while preserving historical best streak', () => {
    const now = new Date(2026, 11, 28, 12, 0, 0)
    const sessions: ReadingSession[] = [
      // Historical 4-day streak earlier in the month
      makeSession({ date: '2026-12-10' }),
      makeSession({ date: '2026-12-11' }),
      makeSession({ date: '2026-12-12' }),
      makeSession({ date: '2026-12-13' }),
      // Last read was 2 days ago (Dec 26) -> gap on Dec 27 & Dec 28 breaks streak
      makeSession({ date: '2026-12-26' }),
    ]
    const result = computeReadingStreak(sessions, now)
    assert.equal(result.currentStreak, 0)
    assert.equal(result.bestStreak, 4)
  })

  it('uses local calendar date from session timestamps when crossing midnight', () => {
    // Local Dec 28, 2026 at 23:30
    const lateLocal = new Date(2026, 11, 28, 23, 30, 0)
    const localKey = formatLocalDateKey(lateLocal)
    assert.equal(localKey, '2026-12-28')

    const sessions: ReadingSession[] = [
      makeSession({
        date: '2026-12-29', // even if raw date field were UTC next day, endedAt resolves to local Dec 28
        endedAt: lateLocal.toISOString(),
      }),
    ]
    const result = computeReadingStreak(sessions, lateLocal)
    assert.equal(result.readToday, true)
    assert.equal(result.currentStreak, 1)
  })

  it('7. persists reading sessions through /api/sessions so streak survives reloads across sessions', async () => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()

    const token = await registerUser('streakUser', 'PasswordS123!', '10.0.8.9')
    actAs(token)

    const bookRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Dune',
        author: 'Frank Herbert',
        status: 'reading',
      })
    )
    assert.equal(bookRes.status, 201)
    const book = (await bookRes.json()).book

    // Persist two consecutive days of real reading + one noise 5s/0-page session
    const post1 = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId: book.id,
        date: '2026-12-27',
        seconds: 120,
        pagesRead: 3,
      })
    )
    assert.equal(post1.status, 201)

    const post2 = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId: book.id,
        date: '2026-12-28',
        seconds: 75,
        pagesRead: 0,
      })
    )
    assert.equal(post2.status, 201)

    const noisePost = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId: book.id,
        date: '2026-12-26',
        seconds: 5,
        pagesRead: 0,
      })
    )
    assert.equal(noisePost.status, 201)

    // Simulate reload: fetch persisted sessions via GET /api/sessions
    const fetchedRes = await sessionsGET(new Request('http://localhost/api/sessions'))
    assert.equal(fetchedRes.status, 200)
    const fetchedSessions = (await fetchedRes.json()).sessions as ReadingSession[]
    assert.equal(fetchedSessions.length, 3)

    const streak = computeReadingStreak(fetchedSessions, new Date(2026, 11, 28, 15, 0, 0))
    // Noise session on Dec 26 is ignored; Dec 27 + Dec 28 form a 2-day persisted streak
    assert.equal(streak.currentStreak, 2)
    assert.equal(streak.bestStreak, 2)
    assert.equal(streak.readToday, true)
  })
})

describe('HTTP Runtime Integration: Loan Records CRUD, Duplicate Prevention & Ownership', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('creates, returns, edits, deletes loans, blocks duplicate active loans, and enforces ownership', async () => {
    const tokenA = await registerUser('loanOwnerA', 'PasswordA123!', '10.0.8.1')
    const tokenB = await registerUser('loanUserB', 'PasswordB123!', '10.0.8.2')

    actAs(tokenA)
    const bookRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'The Name of the Wind',
        author: 'Patrick Rothfuss',
        status: 'reading',
      })
    )
    assert.equal(bookRes.status, 201)
    const book = (await bookRes.json()).book

    // 1. Create active loan
    const createRes = await loansPOST(
      jsonReq('http://localhost/api/loans', 'POST', {
        bookId: book.id,
        borrowerName: 'Alex Rivera',
        loanDate: '2026-12-20',
        dueDate: '2027-01-10',
        notes: 'Hardcover copy',
      })
    )
    assert.equal(createRes.status, 201)
    const loan = (await createRes.json()).loan
    assert.equal(loan.status, 'on_loan')
    assert.equal(loan.borrowerName, 'Alex Rivera')

    // Book remains in library with status unchanged
    const booksAfterLoan = (await (await booksGET()).json()).books as Array<{ id: string; status: string }>
    const storedBook = booksAfterLoan.find((b) => b.id === book.id)
    assert.ok(storedBook)
    assert.equal(storedBook.status, 'reading')

    // 2. Duplicate simultaneous active loan for same book is rejected with 409 Conflict
    const dupRes = await loansPOST(
      jsonReq('http://localhost/api/loans', 'POST', {
        bookId: book.id,
        borrowerName: 'Someone Else',
        loanDate: '2026-12-21',
      })
    )
    assert.equal(dupRes.status, 409)

    // 3. Ownership isolation: User B cannot create loan on User A's book or read/modify/delete User A's loan
    actAs(tokenB)
    assert.equal(
      (await loansPOST(jsonReq('http://localhost/api/loans', 'POST', { bookId: book.id, borrowerName: 'Thief' }))).status,
      403
    )
    assert.equal(
      (await loanByIdPUT(jsonReq('http://localhost', 'PUT', { borrowerName: 'Hacked' }), { params: Promise.resolve({ id: loan.id }) })).status,
      404
    )
    assert.equal(
      (await loanByIdDELETE(new Request('http://localhost'), { params: Promise.resolve({ id: loan.id }) })).status,
      404
    )
    const loansB = (await (await loansGET(new Request('http://localhost/api/loans'))).json()).loans
    assert.equal(loansB.length, 0)

    // 4. User A edits loan & marks as returned
    actAs(tokenA)
    const editRes = await loanByIdPUT(
      jsonReq('http://localhost', 'PUT', {
        borrowerName: 'Alex R.',
        notes: 'Returned in great condition',
        status: 'returned',
        returnedAt: '2026-12-28',
      }),
      { params: Promise.resolve({ id: loan.id }) }
    )
    assert.equal(editRes.status, 200)
    const edited = (await editRes.json()).loan
    assert.equal(edited.status, 'returned')
    assert.equal(edited.returnedAt, '2026-12-28')
    assert.equal(edited.borrowerName, 'Alex R.')

    // 5. After returning, the same book can be loaned again
    const secondLoanRes = await loansPOST(
      jsonReq('http://localhost/api/loans', 'POST', {
        bookId: book.id,
        borrowerName: 'Jordan Lee',
        loanDate: '2026-12-28',
      })
    )
    assert.equal(secondLoanRes.status, 201)
    const secondLoan = (await secondLoanRes.json()).loan

    // 6. Persistence check via GET /api/loans
    const persistedLoans = (await (await loansGET(new Request('http://localhost/api/loans'))).json()).loans as Array<{ id: string }>
    assert.equal(persistedLoans.length, 2)

    // 7. Delete loan record
    const delRes = await loanByIdDELETE(new Request('http://localhost'), {
      params: Promise.resolve({ id: secondLoan.id }),
    })
    assert.equal(delRes.status, 200)
    const afterDelete = (await (await loansGET(new Request('http://localhost/api/loans'))).json()).loans as Array<{ id: string }>
    assert.equal(afterDelete.length, 1)
  })
})
