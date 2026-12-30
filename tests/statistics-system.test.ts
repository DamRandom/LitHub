import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'

import {
  computeAnnualStats,
  computeDailyStats,
  computeMonthCalendar,
  computeMonthlyStats,
  deduplicateSessions,
  getAvailableYears,
  getBookFinishedLocalDateKey,
} from '../src/lib/statistics'
import type { Book, ReadingGoal, ReadingSession } from '../src/lib/store'
import { __resetMockDb } from './mocks/prisma-mock'
import { __clearTestCookies, __getTestCookie, __setTestCookie } from './mocks/next-headers'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { AUTH_COOKIE_NAME } from '../src/lib/auth-jwt'

import { POST as registerPOST } from '../src/app/api/auth/register/route'
import { POST as booksPOST } from '../src/app/api/books/route'
import { GET as bookByIdGET } from '../src/app/api/books/[id]/route'
import { GET as sessionsGET, POST as sessionsPOST } from '../src/app/api/sessions/route'
import { GET as goalsGET, PUT as goalsPUT, DELETE as goalsDELETE } from '../src/app/api/stats/goals/route'
import {
  GET as plannedGET,
  POST as plannedPOST,
  DELETE as plannedDELETE,
} from '../src/app/api/stats/planned-books/route'

function makeBook(overrides: Partial<Book>): Book {
  return {
    id: `b-${Math.random().toString(36).slice(2)}`,
    title: 'Sample Book',
    author: 'Author Name',
    pages: 300,
    format: 'epub',
    description: '',
    status: 'reading',
    coverImage: '',
    rating: 0,
    language: 'en',
    tags: [],
    favorite: false,
    progress: 0,
    ...overrides,
  }
}

function makeSession(overrides: Partial<ReadingSession>): ReadingSession {
  return {
    id: `s-${Math.random().toString(36).slice(2)}`,
    bookId: 'b1',
    date: '2026-12-29',
    minutes: 20,
    seconds: 1200,
    pagesRead: 15,
    ...overrides,
  }
}

function jsonReq(url: string, method: string, body: unknown, ip = '10.0.21.1'): Request {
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
    jsonReq(
      'http://localhost/api/auth/register',
      'POST',
      {
        usuario,
        password,
        nombre: usuario,
        apellido: 'Tester',
        edad: 30,
        sexo: 'Male',
      },
      ip
    )
  )
  assert.equal(res.status, 201)
  return __getTestCookie(AUTH_COOKIE_NAME) || ''
}

function actAs(token: string | null) {
  __clearTestCookies()
  if (token) __setTestCookie(AUTH_COOKIE_NAME, token)
}

describe('Statistics Engine: Daily, Monthly, Annual, Calendar, Comparisons & Timezones', () => {
  it('computes daily stats, deduplicates sessions, and evaluates daily goals & finish dates strictly', () => {
    const books: Book[] = [
      makeBook({ id: 'b1', title: 'Book One', status: 'finished', progress: 100, dateFinished: '2026-12-29' }),
      // 100% progress while still "reading" MUST NOT count as finished!
      makeBook({ id: 'b2', title: 'Not Yet Marked Finished', status: 'reading', progress: 100, dateFinished: null }),
    ]
    assert.equal(getBookFinishedLocalDateKey(books[0]), '2026-12-29')
    assert.equal(getBookFinishedLocalDateKey(books[1]), null)

    const dupSession = makeSession({ id: 'dup-1', bookId: 'b1', date: '2026-12-29', seconds: 900, pagesRead: 20 })
    const sessions: ReadingSession[] = [
      dupSession,
      { ...dupSession }, // duplicate ID must be ignored
      makeSession({ id: 's-2', bookId: 'b2', date: '2026-12-29', seconds: 600, pagesRead: 15 }),
    ]
    assert.equal(deduplicateSessions(sessions).length, 2)

    const dailyGoal: ReadingGoal = { id: 'g1', scope: 'daily', periodKey: 'default', targetPages: 50 }
    const daily = computeDailyStats(books, sessions, '2026-12-29', dailyGoal)
    assert.equal(daily.pagesRead, 35)
    assert.equal(daily.totalMinutes, 25)
    assert.equal(daily.booksInvolved.length, 2)
    assert.equal(daily.finishedBooks.length, 1)
    assert.equal(daily.goalProgress?.percent, 70)
    assert.equal(daily.goalProgress?.remainingPages, 15)
  })

  it('respects local calendar date near midnight across timezones', () => {
    const lateLocal = new Date(2026, 11, 29, 23, 45, 0) // Dec 29 23:45 local
    const books = [makeBook({ id: 'b1' })]
    const sessions = [
      makeSession({
        id: 'tz-1',
        bookId: 'b1',
        date: '2026-12-30', // even if raw date were UTC next day, endedAt resolves locally to Dec 29
        endedAt: lateLocal.toISOString(),
        pagesRead: 12,
        seconds: 600,
      }),
    ]
    const dec29 = computeDailyStats(books, sessions, '2026-12-29')
    const dec30 = computeDailyStats(books, sessions, '2026-12-30')
    assert.equal(dec29.pagesRead, 12)
    assert.equal(dec30.pagesRead, 0)
  })

  it('builds Book Calendar with real 28/29/30/31-day grids, leap years, multiple finished books, and working filters', () => {
    const now = new Date(2026, 11, 29, 12, 0, 0)

    // 1. Verify exact day counts for 28, 29 (leap year), 30, and 31-day months
    const feb2025 = computeMonthCalendar([], [], 2025, 1, 'all', now) // 28 days
    const feb2024 = computeMonthCalendar([], [], 2024, 1, 'all', now) // 29 days (leap year)
    const apr2026 = computeMonthCalendar([], [], 2026, 3, 'all', now) // 30 days
    const dec2026 = computeMonthCalendar([], [], 2026, 11, 'all', now) // 31 days

    assert.equal(feb2025.filter((c) => c.isCurrentMonth).length, 28)
    assert.equal(feb2025.length % 7, 0)
    assert.equal(feb2024.filter((c) => c.isCurrentMonth).length, 29)
    assert.ok(feb2024.some((c) => c.dateKey === '2024-02-29' && c.isCurrentMonth))
    assert.equal(apr2026.filter((c) => c.isCurrentMonth).length, 30)
    assert.equal(dec2026.filter((c) => c.isCurrentMonth).length, 31)

    // 2. Verify finished-book covers vs reading-only indicators + multiple finished books on one day
    const books = [
      makeBook({ id: 'b1', title: 'Alpha', status: 'reading' }),
      makeBook({ id: 'b2', title: 'Beta', status: 'finished', dateFinished: '2026-12-15' }),
      makeBook({ id: 'b3', title: 'Gamma', status: 'finished', dateFinished: '2026-12-15' }),
    ]
    const sessions = [
      makeSession({ id: 's1', bookId: 'b1', date: '2026-12-15', seconds: 1200, pagesRead: 10 }),
      makeSession({ id: 's2', bookId: 'b2', date: '2026-12-15', seconds: 600, pagesRead: 8 }),
      makeSession({ id: 's3', bookId: 'b1', date: '2026-12-10', seconds: 900, pagesRead: 12 }),
    ]

    const allCells = computeMonthCalendar(books, sessions, 2026, 11, 'all', now)
    const dec15All = allCells.find((c) => c.dateKey === '2026-12-15')!
    const dec10ReadingOnly = allCells.find((c) => c.dateKey === '2026-12-10')!
    const dec12Empty = allCells.find((c) => c.dateKey === '2026-12-12')!

    // Dec 15: 2 finished books shown as covers + 2 reading sessions in detail panel
    assert.equal(dec15All.displayBooks.length, 2)
    assert.equal(dec15All.finishedBooks.length, 2)
    assert.equal(dec15All.booksInvolved.length, 2)
    assert.equal(dec15All.hasReadingActivity, true)
    assert.equal(dec15All.hasFinishedBooks, true)

    // Dec 10: reading-only day shows indicator, NO fabricated finished cover thumbnail
    assert.equal(dec10ReadingOnly.hasReadingActivity, true)
    assert.equal(dec10ReadingOnly.hasFinishedBooks, false)
    assert.equal(dec10ReadingOnly.displayBooks.length, 0)

    // Dec 12: empty day stays clean
    assert.equal(dec12Empty.isVisibleUnderFilter, false)

    // Filter switching
    const finishedOnly = computeMonthCalendar(books, sessions, 2026, 11, 'finished', now)
    assert.equal(finishedOnly.find((c) => c.dateKey === '2026-12-15')!.isVisibleUnderFilter, true)
    assert.equal(finishedOnly.find((c) => c.dateKey === '2026-12-10')!.isVisibleUnderFilter, false)

    const readingOnly = computeMonthCalendar(books, sessions, 2026, 11, 'reading', now)
    assert.equal(readingOnly.find((c) => c.dateKey === '2026-12-10')!.isVisibleUnderFilter, true)
    assert.equal(readingOnly.find((c) => c.dateKey === '2026-12-15')!.displayBooks.length, 0)

    // Consistency across Daily, Monthly, and Annual aggregations
    const daily15 = computeDailyStats(books, sessions, '2026-12-15')
    const monthlyDec = computeMonthlyStats(books, sessions, 2026, 11, null, now)
    const annual2026 = computeAnnualStats(books, sessions, 2026, 'all', now)
    assert.equal(daily15.pagesRead, 18)
    assert.equal(monthlyDec.totalPages, 30)
    assert.equal(annual2026.totalPages, monthlyDec.totalPages)
    assert.equal(annual2026.totalBooksFinished, monthlyDec.finishedBooks.length)
  })

  it('verifies zero decorative emojis remain in src/ (excluding legal © symbol)', () => {
    const violations: string[] = []
    function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
          walk(full)
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          const content = fs.readFileSync(full, 'utf8')
          const matches = content.match(/\p{Extended_Pictographic}/gu) || []
          const nonLegal = matches.filter((m) => m !== '©' && m !== '®' && m !== '™')
          if (nonLegal.length > 0) {
            violations.push(`${full}: ${nonLegal.join(', ')}`)
          }
        }
      }
    }
    walk(path.join(process.cwd(), 'src'))
    assert.deepEqual(violations, [])
  })

  it('computes monthly series, monthly goals, annual stats, format filters, and real year-over-year comparison', () => {
    const now = new Date(2026, 11, 29, 12, 0, 0)
    const books = [
      makeBook({ id: 'b25', format: 'epub', status: 'finished', dateFinished: '2025-06-10' }),
      makeBook({ id: 'b26a', format: 'epub', status: 'finished', dateFinished: '2026-12-05' }),
      makeBook({ id: 'b26b', format: 'physical', status: 'finished', dateFinished: '2026-12-20' }),
    ]
    const sessions = [
      makeSession({ id: 's25', bookId: 'b25', date: '2025-06-10', seconds: 1800, pagesRead: 40 }),
      makeSession({ id: 's26a', bookId: 'b26a', date: '2026-12-05', seconds: 3600, pagesRead: 80 }),
      makeSession({ id: 's26b', bookId: 'b26b', date: '2026-12-20', seconds: 1800, pagesRead: 40 }),
    ]

    // No future years
    const years = getAvailableYears(books, sessions, now)
    assert.deepEqual(years, [2026, 2025])

    // Monthly stats & goal
    const mGoal: ReadingGoal = { id: 'mg1', scope: 'monthly', periodKey: '2026-12', targetPages: 200, targetBooks: 2 }
    const monthly = computeMonthlyStats(books, sessions, 2026, 11, mGoal, now)
    assert.equal(monthly.totalPages, 120)
    assert.equal(monthly.finishedBooks.length, 2)
    assert.equal(monthly.pagesGoalProgress?.percent, 60)
    assert.equal(monthly.booksGoalProgress?.percent, 100)
    assert.equal(monthly.dailySeries.find((d) => d.day === 1)?.pages, 0)

    // Annual stats with comparison against 2025
    const annual2026 = computeAnnualStats(books, sessions, 2026, 'all', now)
    assert.equal(annual2026.totalBooksFinished, 2)
    assert.equal(annual2026.totalPages, 120)
    assert.equal(annual2026.comparison?.previousYear, 2025)
    assert.equal(annual2026.comparison?.books.diff, 1)
    assert.equal(annual2026.comparison?.books.percentChange, 100)

    // Annual stats for 2025 has no 2024 data -> comparison is null (never fabricated!)
    const annual2025 = computeAnnualStats(books, sessions, 2025, 'all', now)
    assert.equal(annual2025.comparison, null)

    // Format filter works cleanly
    const annualEpub = computeAnnualStats(books, sessions, 2026, 'epub', now)
    assert.equal(annualEpub.totalBooksFinished, 1)
    assert.equal(annualEpub.totalPages, 80)
  })
})

describe('HTTP Runtime Integration: Sessions Date Filters, Goals & Planned Books Ownership & Persistence', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('persists goals, planned books (without changing Book.status), filters sessions by date/month/year, and isolates users', async () => {
    const tokenA = await registerUser('statsOwnerA', 'PasswordA123!', '10.0.21.1')
    const tokenB = await registerUser('statsUserB', 'PasswordB123!', '10.0.21.2')

    actAs(tokenA)
    const bookRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'The Left Hand of Darkness',
        author: 'Ursula K. Le Guin',
        status: 'unread',
      })
    )
    assert.equal(bookRes.status, 201)
    const book = (await bookRes.json()).book

    // 1. Sessions filtered by date, month, year
    assert.equal(
      (await sessionsPOST(jsonReq('http://localhost/api/sessions', 'POST', { bookId: book.id, date: '2026-12-29', seconds: 900, pagesRead: 15 }))).status,
      201
    )
    assert.equal(
      (await sessionsPOST(jsonReq('http://localhost/api/sessions', 'POST', { bookId: book.id, date: '2025-11-10', seconds: 600, pagesRead: 10 }))).status,
      201
    )

    const byDate = (await (await sessionsGET(new Request('http://localhost/api/sessions?date=2026-12-29'))).json()).sessions
    assert.equal(byDate.length, 1)
    const byMonth = (await (await sessionsGET(new Request('http://localhost/api/sessions?month=2026-12'))).json()).sessions
    assert.equal(byMonth.length, 1)
    const byYear = (await (await sessionsGET(new Request('http://localhost/api/sessions?year=2025'))).json()).sessions
    assert.equal(byYear.length, 1)

    // 2. Daily & Monthly Goals persistence + update + delete
    const putDaily = await goalsPUT(
      jsonReq('http://localhost/api/stats/goals', 'PUT', { scope: 'daily', periodKey: 'default', targetPages: 40 })
    )
    assert.equal(putDaily.status, 200)
    const putMonthly = await goalsPUT(
      jsonReq('http://localhost/api/stats/goals', 'PUT', {
        scope: 'monthly',
        periodKey: '2026-12',
        targetPages: 600,
        targetBooks: 3,
      })
    )
    assert.equal(putMonthly.status, 200)

    const fetchedGoals = (await (await goalsGET(new Request('http://localhost/api/stats/goals'))).json()).goals
    assert.equal(fetchedGoals.length, 2)

    // 3. Monthly Planned Books: does NOT alter book.status
    const addPlan = await plannedPOST(
      jsonReq('http://localhost/api/stats/planned-books', 'POST', { bookId: book.id, monthKey: '2026-12' })
    )
    assert.equal(addPlan.status, 201)
    const plannedList = (await (await plannedGET(new Request('http://localhost/api/stats/planned-books?monthKey=2026-12'))).json()).plannedBooks
    assert.equal(plannedList.length, 1)

    // Verify book status is still 'unread'
    const bookAfterPlan = (
      await (
        await bookByIdGET(new Request(`http://localhost/api/books/${book.id}`), {
          params: Promise.resolve({ id: book.id }),
        })
      ).json()
    ).book
    assert.equal(bookAfterPlan.status, 'unread')

    // 4. Ownership isolation: User B cannot see User A's goals/plans or plan User A's book
    actAs(tokenB)
    assert.equal((await (await goalsGET(new Request('http://localhost/api/stats/goals'))).json()).goals.length, 0)
    assert.equal((await (await plannedGET(new Request('http://localhost/api/stats/planned-books'))).json()).plannedBooks.length, 0)
    assert.equal(
      (await plannedPOST(jsonReq('http://localhost/api/stats/planned-books', 'POST', { bookId: book.id, monthKey: '2026-12' }))).status,
      403
    )

    // 5. User A deletes monthly goal and planned book
    actAs(tokenA)
    assert.equal((await goalsDELETE(new Request('http://localhost/api/stats/goals?scope=monthly&periodKey=2026-12'))).status, 200)
    assert.equal(
      (await plannedDELETE(new Request(`http://localhost/api/stats/planned-books?bookId=${book.id}&monthKey=2026-12`))).status,
      200
    )
    assert.equal((await (await plannedGET(new Request('http://localhost/api/stats/planned-books'))).json()).plannedBooks.length, 0)
  })
})
