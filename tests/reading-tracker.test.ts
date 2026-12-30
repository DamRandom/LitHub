import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'

import {
  CONFIRMATION_COUNTDOWN_MS,
  INACTIVITY_THRESHOLD_MS,
  ReadingTrackerEngine,
} from '../src/lib/reading-tracker'
import {
  computeAllTimeStats,
  computeAnnualStats,
  computeDailyStats,
  computeMonthCalendar,
  computeMonthlyStats,
  formatReadingDuration,
  splitSessionByLocalDay,
} from '../src/lib/statistics'
import type { Book, ReadingSession } from '../src/lib/store'
import { __resetMockDb } from './mocks/prisma-mock'
import { __clearTestCookies, __getTestCookie, __setTestCookie } from './mocks/next-headers'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { AUTH_COOKIE_NAME } from '../src/lib/auth-jwt'
import { POST as registerPOST } from '../src/app/api/auth/register/route'
import { POST as booksPOST } from '../src/app/api/books/route'
import { GET as sessionsGET, POST as sessionsPOST } from '../src/app/api/sessions/route'
import { PUT as sessionPUT } from '../src/app/api/sessions/[id]/route'

function makeBook(overrides: Partial<Book>): Book {
  return {
    id: `book-${Math.random().toString(36).slice(2)}`,
    title: 'Sample Book',
    author: 'Author Name',
    pages: 320,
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

function jsonReq(url: string, method: string, body: unknown, ip = '10.0.44.1'): Request {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-real-ip': ip },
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
        apellido: 'Reader',
        edad: 28,
        sexo: 'Female',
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

describe('Reading Tracker Engine: Stopwatch, Navigation, Visibility, TTS & Smart Activity Check', () => {
  it('1 & 5. starts timer automatically on book open and counts prolonged reading on a single page', () => {
    let clock = 1_700_000_000_000
    const tracker = new ReadingTrackerEngine(() => clock)

    tracker.start({
      bookId: 'b1',
      format: 'epub',
      initialPage: 10,
      totalPages: 300,
      initialCfi: 'epubcfi(/6/4!/4/2/1:0)',
      initialProgress: 3,
    })

    assert.equal(tracker.getState(), 'active')
    assert.equal(tracker.getPagesRead(), 0)

    // Read same page for 120 seconds (in 1s ticks) without turning a page
    for (let i = 0; i < 120; i++) {
      clock += 1000
      const res = tracker.tick(false)
      assert.equal(res.showInactivityModal, false)
    }

    assert.equal(tracker.getActiveSeconds(), 120)
    assert.equal(tracker.getPagesRead(), 0)
  })

  it('2, 3, 4 & 18. tracks forward pages, backward re-reading without duplicating pages, and keeps timer running', () => {
    let clock = 1_700_000_000_000
    const tracker = new ReadingTrackerEngine(() => clock)

    tracker.start({
      bookId: 'b1',
      format: 'epub',
      initialPage: 1,
      totalPages: 200,
      initialCfi: 'cfi-1',
    })

    // Initial relocation on open must NOT count a page
    const initRes = tracker.recordNavigation({
      page: 1,
      locationKey: 'cfi-1',
      cfi: 'cfi-1',
      progress: 1,
      direction: 'initial',
    })
    assert.equal(initRes.countedNewPage, false)
    assert.equal(tracker.getPagesRead(), 0)

    // Advance 3 distinct screens
    clock += 5000
    tracker.tick(false)
    assert.equal(
      tracker.recordNavigation({ page: 2, locationKey: 'cfi-2', cfi: 'cfi-2', progress: 1, direction: 'forward' })
        .countedNewPage,
      true
    )
    clock += 5000
    tracker.tick(false)
    assert.equal(
      tracker.recordNavigation({ page: 3, locationKey: 'cfi-3', cfi: 'cfi-3', progress: 2, direction: 'forward' })
        .countedNewPage,
      true
    )
    clock += 5000
    tracker.tick(false)
    assert.equal(
      tracker.recordNavigation({ page: 4, locationKey: 'cfi-4', cfi: 'cfi-4', progress: 2, direction: 'forward' })
        .countedNewPage,
      true
    )
    assert.equal(tracker.getPagesRead(), 3)

    // Go backward twice to re-read: time continues accumulating, pagesRead stays 3
    clock += 5000
    tracker.tick(false)
    assert.equal(
      tracker.recordNavigation({ page: 3, locationKey: 'cfi-3', cfi: 'cfi-3', progress: 2, direction: 'backward' })
        .countedNewPage,
      false
    )
    clock += 5000
    tracker.tick(false)
    assert.equal(
      tracker.recordNavigation({ page: 2, locationKey: 'cfi-2', cfi: 'cfi-2', progress: 1, direction: 'backward' })
        .countedNewPage,
      false
    )
    assert.equal(tracker.getPagesRead(), 3)

    // Advance again over already-visited pages 3 and 4 -> NO duplication
    clock += 5000
    tracker.tick(false)
    assert.equal(
      tracker.recordNavigation({ page: 3, locationKey: 'cfi-3', cfi: 'cfi-3', progress: 2, direction: 'forward' })
        .countedNewPage,
      false
    )
    assert.equal(
      tracker.recordNavigation({ page: 4, locationKey: 'cfi-4', cfi: 'cfi-4', progress: 2, direction: 'forward' })
        .countedNewPage,
      false
    )
    assert.equal(tracker.getPagesRead(), 3)

    // Advance to brand new page 5 -> counts +1 (total 4)
    assert.equal(
      tracker.recordNavigation({ page: 5, locationKey: 'cfi-5', cfi: 'cfi-5', progress: 3, direction: 'forward' })
        .countedNewPage,
      true
    )
    assert.equal(tracker.getPagesRead(), 4)
    assert.equal(tracker.getActiveSeconds(), 30)
    assert.equal(tracker.getCurrentCfi(), 'cfi-5')
  })

  it('18b. tracks PDF pages accurately without duplicates and never invents pages for physical books', () => {
    let clock = 1_700_000_000_000
    const pdfTracker = new ReadingTrackerEngine(() => clock)
    pdfTracker.start({ bookId: 'pdf1', format: 'pdf', initialPage: 5, totalPages: 120 })

    assert.equal(pdfTracker.recordNavigation({ page: 6, direction: 'forward' }).countedNewPage, true)
    assert.equal(pdfTracker.recordNavigation({ page: 7, direction: 'forward' }).countedNewPage, true)
    assert.equal(pdfTracker.recordNavigation({ page: 6, direction: 'backward' }).countedNewPage, false)
    assert.equal(pdfTracker.recordNavigation({ page: 7, direction: 'forward' }).countedNewPage, false)
    assert.equal(pdfTracker.recordNavigation({ page: 8, direction: 'forward' }).countedNewPage, true)
    assert.equal(pdfTracker.getPagesRead(), 3)

    const physicalTracker = new ReadingTrackerEngine(() => clock)
    physicalTracker.start({ bookId: 'phys1', format: 'physical', initialPage: 1, totalPages: 250 })
    clock += 6000
    physicalTracker.tick(false)
    assert.equal(physicalTracker.recordNavigation({ page: 2, direction: 'forward' }).countedNewPage, false)
    assert.equal(physicalTracker.getPagesRead(), 0)
  })

  it('6, 7, 8 & 9. triggers Smart Activity Check at 5m, supports confirmation, runs 30s real-time countdown, and auto-finalizes once at 0', () => {
    let clock = 1_700_000_000_000
    const tracker = new ReadingTrackerEngine(() => clock)
    tracker.start({
      bookId: 'b1',
      format: 'epub',
      initialPage: 1,
      totalPages: 100,
      initialCfi: 'cfi-start',
    })
    tracker.setSessionId('sess-existing-1')

    // Advance 4m59s without activity -> modal NOT open yet
    for (let i = 0; i < 299; i++) {
      clock += 1000
      const r = tracker.tick(false)
      assert.equal(r.showInactivityModal, false)
    }

    // At 5m00s -> modal triggers with 30s countdown
    clock += 1000
    const triggered = tracker.tick(false)
    assert.equal(triggered.showInactivityModal, true)
    assert.equal(triggered.confirmationRemainingSeconds, 30)
    assert.equal(triggered.shouldAutoFinalize, false)

    // After 10 seconds elapsed, countdown reflects real wall-clock time (20s)
    clock += 10_000
    const mid = tracker.tick(false)
    assert.equal(mid.confirmationRemainingSeconds, 20)
    // Active reading seconds do NOT increase while modal is waiting
    assert.equal(tracker.getActiveSeconds(), 300)

    // User clicks "Yes, I'm reading (20)" -> resumes SAME session
    tracker.confirmStillReading()
    assert.equal(tracker.getState(), 'active')
    assert.equal(tracker.getSessionId(), 'sess-existing-1')

    // Another 5 minutes pass without activity -> modal opens again
    for (let i = 0; i < INACTIVITY_THRESHOLD_MS / 1000; i++) {
      clock += 1000
      tracker.tick(false)
    }
    assert.equal(tracker.getState(), 'awaiting_confirmation')
    assert.equal(tracker.getConfirmationRemainingSeconds(), 30)

    // Let full 30s countdown expire -> auto-finalize signals once
    clock += CONFIRMATION_COUNTDOWN_MS
    const expired = tracker.tick(false)
    assert.equal(expired.confirmationRemainingSeconds, 0)
    assert.equal(expired.shouldAutoFinalize, true)

    // Second tick does NOT re-signal auto-finalize
    clock += 1000
    assert.equal(tracker.tick(false).shouldAutoFinalize, false)

    // Finalize is idempotent (only executes once)
    const snap1 = tracker.finalize()
    const snap2 = tracker.finalize()
    assert.ok(snap1)
    assert.equal(snap2, null)
    assert.equal(snap1.seconds, 600)
    assert.equal(snap1.lastCfi, 'cfi-start')
  })

  it('10 & 17. manual close before 5 minutes finalizes cleanly and prevents duplicate finalization', () => {
    let clock = 1_700_000_000_000
    const tracker = new ReadingTrackerEngine(() => clock)
    tracker.start({ bookId: 'b1', format: 'epub', initialPage: 1, totalPages: 100 })

    for (let i = 0; i < 45; i++) {
      clock += 1000
      tracker.tick(false)
    }

    const snap = tracker.finalize()
    assert.ok(snap)
    assert.equal(snap.seconds, 45)
    assert.equal(tracker.finalize(), null)
  })

  it('11 & 12. pauses on tab switch / screen lock, never counts hidden or OS-sleep time, and resumes same session', () => {
    let clock = 1_700_000_000_000
    const tracker = new ReadingTrackerEngine(() => clock)
    tracker.start({ bookId: 'b1', format: 'epub', initialPage: 1, totalPages: 100 })
    tracker.setSessionId('sess-vis-1')

    // Read 20s
    for (let i = 0; i < 20; i++) {
      clock += 1000
      tracker.tick(false)
    }
    assert.equal(tracker.getActiveSeconds(), 20)

    // Switch tab / lock screen for 15 minutes
    tracker.setVisibility(false, false)
    assert.equal(tracker.getState(), 'paused_hidden')
    clock += 15 * 60 * 1000
    const hiddenTick = tracker.tick(false)
    assert.equal(hiddenTick.activeSeconds, 20)
    assert.equal(hiddenTick.showInactivityModal, false)

    // Return to foreground -> resumes SAME session, 0 background seconds added
    tracker.setVisibility(true, false)
    assert.equal(tracker.getState(), 'active')
    assert.equal(tracker.getSessionId(), 'sess-vis-1')

    clock += 5000
    tracker.tick(false)
    assert.equal(tracker.getActiveSeconds(), 25)

    // Simulate abrupt OS suspension without visibilitychange (5 minute wall-clock jump in a single tick)
    clock += 5 * 60 * 1000
    tracker.tick(false)
    // Clamped to MAX_TICK_DELTA_MS (10s), NOT +300s!
    assert.equal(tracker.getActiveSeconds(), 35)
  })

  it('13. active TTS keeps session alive beyond 5 minutes without false inactivity modals', () => {
    let clock = 1_700_000_000_000
    const tracker = new ReadingTrackerEngine(() => clock)
    tracker.start({ bookId: 'b1', format: 'epub', initialPage: 1, totalPages: 100 })

    // 7 minutes of continuous TTS playback without manual clicks
    for (let i = 0; i < 420; i++) {
      clock += 1000
      const r = tracker.tick(true)
      assert.equal(r.showInactivityModal, false)
    }

    assert.equal(tracker.getState(), 'active')
    assert.equal(tracker.getActiveSeconds(), 420)
  })
})

describe('Reading Sessions Persistence, Recovery & Full Statistics Synchronization', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('14, 15, 16 & 17. persists sessions via POST/PUT /api/sessions with ownership isolation and supports crash recovery without duplicates', async () => {
    const token = await registerUser('sync_reader', 'StrongPass123!', '10.0.44.10')
    actAs(token)

    const createBookRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Synchronized Novel',
        author: 'A. Writer',
        pages: 250,
        format: 'epub',
        status: 'reading',
      })
    )
    assert.equal(createBookRes.status, 201)
    const { book } = await createBookRes.json()

    // Initial checkpoint POST (e.g., 15 seconds, 1 page read)
    const startedAt = new Date(2026, 11, 29, 14, 0, 0).toISOString()
    const postRes = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId: book.id,
        date: '2026-12-29',
        seconds: 15,
        minutes: 0,
        pagesRead: 1,
        startedAt,
        endedAt: new Date(2026, 11, 29, 14, 0, 15).toISOString(),
      })
    )
    assert.equal(postRes.status, 201)
    const { session: created } = await postRes.json()
    assert.equal(created.seconds, 15)
    assert.equal(created.pagesRead, 1)

    // Periodic / recovery PUT updates the SAME session in place (no duplicate session created)
    const putRes = await sessionPUT(
      jsonReq(`http://localhost/api/sessions/${created.id}`, 'PUT', {
        seconds: 185,
        minutes: 3,
        pagesRead: 6,
        endedAt: new Date(2026, 11, 29, 14, 3, 5).toISOString(),
      }),
      { params: Promise.resolve({ id: created.id }) }
    )
    assert.equal(putRes.status, 200)

    const listRes = await sessionsGET(new Request('http://localhost/api/sessions?date=2026-12-29'))
    assert.equal(listRes.status, 200)
    const { sessions } = await listRes.json()
    assert.equal(sessions.length, 1)
    assert.equal(sessions[0].id, created.id)
    assert.equal(sessions[0].seconds, 185)
    assert.equal(sessions[0].pagesRead, 6)
  })

  it('19, 20, 21 & 22. splits midnight-crossing sessions accurately and keeps Daily, Monthly, Annual, All-Time & Book Calendar 100% synchronized', () => {
    const bookFinished = makeBook({
      id: 'b-fin',
      title: 'Midnight Tales',
      status: 'finished',
      progress: 100,
      dateFinished: '2026-12-29',
    })
    const bookReading = makeBook({
      id: 'b-read',
      title: 'Morning Essay',
      status: 'reading',
      progress: 40,
      dateFinished: null,
    })

    // Session crossing midnight: Dec 28 23:45 -> Dec 29 00:15 (30m = 1800s, 10 pages -> 50/50 split)
    const midnightSession: ReadingSession = {
      id: 'sess-midnight',
      bookId: 'b-fin',
      date: '2026-12-28',
      minutes: 30,
      seconds: 1800,
      pagesRead: 10,
      startedAt: new Date(2026, 11, 28, 23, 45, 0).toISOString(),
      endedAt: new Date(2026, 11, 29, 0, 15, 0).toISOString(),
    }

    // Short 45-second real session on Dec 29 (must NOT disappear or show as 0m!)
    const shortSession: ReadingSession = {
      id: 'sess-short',
      bookId: 'b-read',
      date: '2026-12-29',
      minutes: 0,
      seconds: 45,
      pagesRead: 2,
      startedAt: new Date(2026, 11, 29, 9, 0, 0).toISOString(),
      endedAt: new Date(2026, 11, 29, 9, 0, 45).toISOString(),
    }

    assert.equal(formatReadingDuration(0), '0m')
    assert.equal(formatReadingDuration(45), '45s')
    assert.equal(formatReadingDuration(2700), '45m')
    assert.equal(formatReadingDuration(8100), '2h 15m')

    // Verify midnight split preserves exact totals
    const slices = splitSessionByLocalDay(midnightSession)
    assert.equal(slices.length, 2)
    assert.equal(slices[0].dateKey, '2026-12-28')
    assert.equal(slices[0].seconds, 900)
    assert.equal(slices[0].pagesRead, 5)
    assert.equal(slices[1].dateKey, '2026-12-29')
    assert.equal(slices[1].seconds, 900)
    assert.equal(slices[1].pagesRead, 5)

    const books = [bookFinished, bookReading]
    // Include duplicate session entry to prove deduplication across all views
    const sessions = [midnightSession, { ...midnightSession }, shortSession]
    const now = new Date(2026, 11, 29, 12, 0, 0)

    const day28 = computeDailyStats(books, sessions, '2026-12-28')
    const day29 = computeDailyStats(books, sessions, '2026-12-29')
    assert.equal(day28.totalSeconds, 900)
    assert.equal(day28.pagesRead, 5)
    assert.equal(day29.totalSeconds, 945)
    assert.equal(day29.pagesRead, 7)
    assert.equal(day29.booksInvolved.length, 2)
    assert.equal(day29.finishedBooks.length, 1)

    const monthly = computeMonthlyStats(books, sessions, 2026, 11, null, now)
    assert.equal(monthly.totalSeconds, day28.totalSeconds + day29.totalSeconds)
    assert.equal(monthly.totalPages, day28.pagesRead + day29.pagesRead)
    assert.equal(monthly.readingDays, 2)
    assert.equal(monthly.finishedBooks.length, 1)

    const annual = computeAnnualStats(books, sessions, 2026, 'all', now)
    assert.equal(annual.totalSeconds, monthly.totalSeconds)
    assert.equal(annual.totalPages, monthly.totalPages)
    assert.equal(annual.totalBooksFinished, 1)
    assert.equal(annual.activeMonths, 1)

    const allTime = computeAllTimeStats(books, sessions)
    assert.equal(allTime.totalSeconds, annual.totalSeconds)
    assert.equal(allTime.totalPages, annual.totalPages)
    assert.equal(allTime.totalSessions, 2)
    assert.equal(allTime.totalReadingDays, 2)

    const calendar = computeMonthCalendar(books, sessions, 2026, 11, 'all', now)
    const cell28 = calendar.find((c) => c.dateKey === '2026-12-28')!
    const cell29 = calendar.find((c) => c.dateKey === '2026-12-29')!
    assert.equal(cell28.hasReadingActivity, true)
    assert.equal(cell28.totalSeconds, day28.totalSeconds)
    assert.equal(cell28.pagesRead, day28.pagesRead)
    assert.equal(cell28.displayBooks.length, 0) // not finished on Dec 28
    assert.equal(cell29.hasReadingActivity, true)
    assert.equal(cell29.hasFinishedBooks, true)
    assert.equal(cell29.totalSeconds, day29.totalSeconds)
    assert.equal(cell29.pagesRead, day29.pagesRead)
    assert.equal(cell29.displayBooks.length, 1) // cover shown on real finish date Dec 29
  })
})
