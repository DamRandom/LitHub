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
import { formatLocalDateKey } from '../src/lib/reading-streak'
import {
  computeReadingDurationDays,
  formatReadingDurationDays,
} from '../src/lib/reading-lifecycle'
import {
  computeAnnualStats,
  computeMonthCalendar,
  computeMonthlyStats,
} from '../src/lib/statistics'
import type { Book } from '../src/lib/store'

function jsonReq(url: string, method: string, body: unknown, ip = '10.0.15.1'): Request {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-real-ip': ip },
    body: JSON.stringify(body),
  })
}

function actAs(token: string | null) {
  __clearTestCookies()
  if (token) __setTestCookie(AUTH_COOKIE_NAME, token)
}

describe('Book Management Refinement: Lifecycle, Re-reads, Duration & Series', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('computes calendar-day reading duration accurately without timezone drift', () => {
    assert.equal(computeReadingDurationDays('2026-12-10', '2026-12-18'), 8)
    assert.equal(formatReadingDurationDays(8), '8 days')
    assert.equal(computeReadingDurationDays('2026-12-10', '2026-12-11'), 1)
    assert.equal(formatReadingDurationDays(1), '1 day')
    assert.equal(computeReadingDurationDays('2026-12-10', '2026-12-10'), 0)
    assert.equal(formatReadingDurationDays(0), 'Same day')
    assert.equal(computeReadingDurationDays('2026-12-18', '2026-12-10'), null)
    assert.equal(computeReadingDurationDays(null, '2026-12-18'), null)
  })

  it('handles start/finish dates, pause/resume preservation, un-finishing, and re-read cycle archival', async () => {
    const token = await createTestUserAndSignIn('lifecycleUser', 'StrongPass1234!', '10.0.15.2')
    actAs(token)

    const todayKey = formatLocalDateKey(new Date())

    // 1. Adding a book in unread status MUST NOT set dateStarted or dateFinished
    const createRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Piranesi',
        author: 'Susanna Clarke',
        description: 'A labyrinth of statues and tides.',
        status: 'unread',
      })
    )
    assert.equal(createRes.status, 201)
    const created = (await createRes.json()).book as Book
    assert.equal(created.dateStarted, null)
    assert.equal(created.dateFinished, null)

    // 2. First transition unread -> reading automatically sets dateStarted = today
    const startRes = await bookPUT(
      jsonReq(`http://localhost/api/books/${created.id}`, 'PUT', { status: 'reading' }),
      { params: Promise.resolve({ id: created.id }) }
    )
    assert.equal(startRes.status, 200)
    const started = (await startRes.json()).book as Book
    assert.equal(started.status, 'reading')
    assert.equal(started.dateStarted, todayKey)

    // Set historical start date to test pause/resume preservation & duration calculation
    const setPastStart = await bookPUT(
      jsonReq(`http://localhost/api/books/${created.id}`, 'PUT', {
        dateStarted: '2026-12-10',
      }),
      { params: Promise.resolve({ id: created.id }) }
    )
    assert.equal(setPastStart.status, 200)

    // 3. Pause -> preserves original dateStarted
    const pauseRes = await bookPUT(
      jsonReq(`http://localhost/api/books/${created.id}`, 'PUT', { status: 'paused' }),
      { params: Promise.resolve({ id: created.id }) }
    )
    assert.equal(pauseRes.status, 200)
    const paused = (await pauseRes.json()).book as Book
    assert.equal(paused.status, 'paused')
    assert.equal(paused.dateStarted, '2026-12-10')

    // 4. Resume paused -> reading preserves original dateStarted
    const resumeRes = await bookPUT(
      jsonReq(`http://localhost/api/books/${created.id}`, 'PUT', { status: 'reading' }),
      { params: Promise.resolve({ id: created.id }) }
    )
    assert.equal(resumeRes.status, 200)
    const resumed = (await resumeRes.json()).book as Book
    assert.equal(resumed.status, 'reading')
    assert.equal(resumed.dateStarted, '2026-12-10')

    // 5. Reject finished date earlier than started date
    const invalidOrder = await bookPUT(
      jsonReq(`http://localhost/api/books/${created.id}`, 'PUT', {
        status: 'finished',
        dateFinished: '2026-12-05',
      }),
      { params: Promise.resolve({ id: created.id }) }
    )
    assert.equal(invalidOrder.status, 400)

    // 6. Finish with valid date -> Reading duration = 8 days
    const finishRes = await bookPUT(
      jsonReq(`http://localhost/api/books/${created.id}`, 'PUT', {
        status: 'finished',
        dateFinished: '2026-12-18',
      }),
      { params: Promise.resolve({ id: created.id }) }
    )
    assert.equal(finishRes.status, 200)
    const finished = (await finishRes.json()).book as Book
    assert.equal(finished.status, 'finished')
    assert.equal(finished.dateStarted, '2026-12-10')
    assert.equal(finished.dateFinished, '2026-12-18')
    assert.equal(computeReadingDurationDays(finished.dateStarted, finished.dateFinished), 8)

    // 7. Re-read: finished -> reading archives completed cycle and starts fresh cycle
    const rereadRes = await bookPUT(
      jsonReq(`http://localhost/api/books/${created.id}`, 'PUT', { status: 'reading' }),
      { params: Promise.resolve({ id: created.id }) }
    )
    assert.equal(rereadRes.status, 200)
    const rereading = (await rereadRes.json()).book as Book
    assert.equal(rereading.status, 'reading')
    assert.equal(rereading.dateStarted, todayKey)
    assert.equal(rereading.dateFinished, null)
    assert.equal(rereading.progress, 0)
    assert.equal(rereading.readingCycles?.length, 2)
    assert.equal(rereading.readingCycles?.[0].startedAt, '2026-12-10')
    assert.equal(rereading.readingCycles?.[0].finishedAt, '2026-12-18')
    assert.equal(rereading.readingCycles?.[1].cycleNumber, 2)
    assert.equal(rereading.readingCycles?.[1].startedAt, todayKey)
    assert.equal(rereading.readingCycles?.[1].finishedAt, null)

    // 8. Statistics & calendar still preserve the archived December 2026 completion and start day
    const allBooks = (await (await booksGET()).json()).books as Book[]
    const decMonthly = computeMonthlyStats(allBooks, [], 2026, 11, null)
    assert.equal(decMonthly.finishedBooks.some((b) => b.id === created.id), true)

    const decCalendar = computeMonthCalendar(allBooks, [], 2026, 11, 'all')
    const startCell = decCalendar.find((c) => c.dateKey === '2026-12-10')
    const finishCell = decCalendar.find((c) => c.dateKey === '2026-12-18')
    assert.ok(startCell?.hasStartedBooks)
    assert.ok(finishCell?.hasFinishedBooks)

    const annual2026 = computeAnnualStats(allBooks, [], 2026, 'all')
    assert.equal(annual2026.monthlySeries[11].books, 1)

    // 9. Changing a finished book to unread clears dateFinished so it stops counting as finished
    const createFin2 = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Accidental Finish',
        author: 'Test Author',
        status: 'finished',
        dateFinished: '2026-11-10',
      })
    )
    const fin2 = (await createFin2.json()).book as Book
    assert.equal(fin2.dateFinished, '2026-11-10')

    const unfinishRes = await bookPUT(
      jsonReq(`http://localhost/api/books/${fin2.id}`, 'PUT', { status: 'unread' }),
      { params: Promise.resolve({ id: fin2.id }) }
    )
    const unfinished = (await unfinishRes.json()).book as Book
    assert.equal(unfinished.status, 'unread')
    assert.equal(unfinished.dateFinished, null)
  })

  it('verifies Series terminology across navigation, modals, and views', () => {
    const navSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/Navbar.tsx'), 'utf8')
    const bottomSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/MobileBottomNav.tsx'), 'utf8')
    const tabsSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/TabsSection.tsx'), 'utf8')
    const colSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/Collections.tsx'), 'utf8')
    const addSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/AddBookModal.tsx'), 'utf8')
    const detailSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/BookDetailModal.tsx'), 'utf8')

    assert.equal(navSrc.includes("name: 'Series'"), true)
    assert.equal(bottomSrc.includes("name: 'Series'"), true)
    assert.equal(tabsSrc.includes("label: 'Series'"), true)
    assert.equal(colSrc.includes('Add series'), true)
    assert.equal(colSrc.includes('Create series'), true)
    assert.equal(colSrc.includes('Series name'), true)
    assert.equal(addSrc.includes('No series'), true)
    assert.equal(detailSrc.includes('No series'), true)
    assert.equal(detailSrc.includes('Reading duration'), true)
  })
})
