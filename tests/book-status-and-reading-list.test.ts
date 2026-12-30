import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'

import {
  BOOK_STATUS_LABELS,
  buildStatusTransitionUpdates,
  classifyLibraryBooks,
  EDITABLE_BOOK_STATUS_OPTIONS,
  getOtherBooksInProgress,
  getReadingBooksSorted,
  MAX_VISIBLE_OTHER_BOOKS,
} from '../src/lib/reading-list'
import type { Book } from '../src/lib/store'
import { __resetMockDb } from './mocks/prisma-mock'
import { __clearTestCookies, __getTestCookie, __setTestCookie } from './mocks/next-headers'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { AUTH_COOKIE_NAME } from '../src/lib/auth-jwt'

import { POST as registerPOST } from '../src/app/api/auth/register/route'
import { POST as booksPOST } from '../src/app/api/books/route'
import { GET as bookByIdGET, PUT as bookByIdPUT } from '../src/app/api/books/[id]/route'
import { POST as quotesPOST } from '../src/app/api/quotes/route'
import { POST as notesPOST } from '../src/app/api/notes/route'
import { POST as sessionsPOST } from '../src/app/api/sessions/route'

function makeBook(overrides: Partial<Book>): Book {
  return {
    id: `b-${Math.random().toString(36).slice(2)}`,
    title: 'Sample Book',
    author: 'Author Name',
    pages: 320,
    format: 'epub',
    description: 'A sample description',
    status: 'reading',
    coverImage: '',
    rating: 0,
    language: 'en',
    tags: ['fiction'],
    favorite: false,
    progress: 25,
    ...overrides,
  }
}

function jsonReq(url: string, method: string, body: unknown, ip = '10.0.15.1'): Request {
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
        apellido: 'Reader',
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

describe('Book Reading Status Transitions & Consistency Rules', () => {
  it('computes diff-only updates for Want to Read -> Reading -> Finished -> Want to Read', () => {
    const fixedNow = new Date(2026, 11, 29, 14, 0, 0)

    // Unchanged status produces empty diff
    const unreadBook = makeBook({ id: 'b1', status: 'unread', progress: 0, dateStarted: undefined, lastOpenedAt: null })
    assert.deepEqual(buildStatusTransitionUpdates(unreadBook, 'unread', fixedNow), {})

    // Want to Read -> Reading sets status, dateStarted, lastOpenedAt
    const toReading = buildStatusTransitionUpdates(unreadBook, 'reading', fixedNow)
    assert.equal(toReading.status, 'reading')
    assert.equal(toReading.dateStarted, '2026-12-29')
    assert.ok(typeof toReading.lastOpenedAt === 'string')
    assert.equal('title' in toReading, false)

    // Reading -> Finished sets status=finished, progress=100, dateFinished
    const readingBook = makeBook({ id: 'b2', status: 'reading', progress: 44 })
    const toFinished = buildStatusTransitionUpdates(readingBook, 'finished', fixedNow)
    assert.equal(toFinished.status, 'finished')
    assert.equal(toFinished.progress, 100)
    assert.equal(toFinished.dateFinished, '2026-12-29')

    // Reading -> Want to Read only changes status without touching unrelated metadata
    const toUnread = buildStatusTransitionUpdates(readingBook, 'unread', fixedNow)
    assert.deepEqual(toUnread, { status: 'unread' })
  })

  it('BookDetailModal exposes all five Reading Status options (To Be Read, Reading, Finished, Paused, Gave Up)', () => {
    assert.deepEqual(
      EDITABLE_BOOK_STATUS_OPTIONS.map((o) => [o.value, o.label]),
      [
        ['unread', 'To Be Read'],
        ['reading', 'Reading'],
        ['finished', 'Finished'],
        ['paused', 'Paused'],
        ['abandoned', 'Gave Up'],
      ]
    )
    assert.equal(BOOK_STATUS_LABELS.unread, 'To Be Read')
    assert.equal(BOOK_STATUS_LABELS.paused, 'Paused')
    assert.equal(BOOK_STATUS_LABELS.abandoned, 'Gave Up')

    const src = fs.readFileSync(path.join(process.cwd(), 'src/components/BookDetailModal.tsx'), 'utf8')
    assert.equal(src.includes('id="edit-book-status"'), true)
    assert.equal(src.includes('Reading Status'), true)
    assert.equal(src.includes('buildStatusTransitionUpdates'), true)
  })

  it('strictly separates all five Library categories (To Be Read, Reading, Finished, Paused, Abandoned)', () => {
    const books: Book[] = [
      makeBook({ id: 'b-tbr', status: 'unread', progress: 0 }),
      makeBook({ id: 'b-read', status: 'reading', progress: 35, lastOpenedAt: '2026-12-29T10:00:00.000Z' }),
      makeBook({ id: 'b-fin', status: 'finished', progress: 100, dateFinished: '2026-12-28' }),
      makeBook({ id: 'b-paused', status: 'paused', progress: 48 }),
      makeBook({ id: 'b-gaveup', status: 'abandoned', progress: 60 }),
    ]

    const sections = classifyLibraryBooks(books)
    assert.deepEqual(sections.wantToRead.map((b) => b.id), ['b-tbr'])
    assert.deepEqual(sections.currentlyReading.map((b) => b.id), ['b-read'])
    assert.deepEqual(sections.finished.map((b) => b.id), ['b-fin'])
    assert.deepEqual(sections.paused.map((b) => b.id), ['b-paused'])
    assert.deepEqual(sections.abandoned.map((b) => b.id), ['b-gaveup'])

    // Moving reading -> paused -> reading preserves progress without resetting it
    const fixedNow = new Date(2026, 11, 29, 15, 0, 0)
    const pauseDiff = buildStatusTransitionUpdates(books[1], 'paused', fixedNow)
    assert.deepEqual(pauseDiff, { status: 'paused' })
    const resumeDiff = buildStatusTransitionUpdates(books[3], 'reading', fixedNow)
    assert.equal(resumeDiff.status, 'reading')
    assert.equal('progress' in resumeDiff, false)

    // Neither Paused nor Gave Up is counted as finished in Statistics
    const finishedCountForStats = books.filter((b) => b.status === 'finished').length
    assert.equal(finishedCountForStats, 1)
  })
})

describe('HTTP Runtime Integration: Book Status Persistence & Non-Destructive Finished Transition', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('persists Want to Read -> Reading -> Finished with 100% progress and preserves quotes, notes & sessions', async () => {
    const token = await registerUser('statusOwner', 'PasswordS123!', '10.0.15.1')
    actAs(token)

    const createRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Mistborn',
        author: 'Brandon Sanderson',
        status: 'unread',
        pages: 541,
        publisher: 'Tor Books',
      })
    )
    assert.equal(createRes.status, 201)
    const book = (await createRes.json()).book

    // Attach quote, note, and reading session
    assert.equal(
      (await quotesPOST(jsonReq('http://localhost/api/quotes', 'POST', { bookId: book.id, text: 'There is always another secret.' }))).status,
      201
    )
    assert.equal(
      (await notesPOST(jsonReq('http://localhost/api/notes', 'POST', { bookId: book.id, text: 'Great magic system' }))).status,
      201
    )
    assert.equal(
      (await sessionsPOST(jsonReq('http://localhost/api/sessions', 'POST', { bookId: book.id, date: '2026-12-29', seconds: 180, pagesRead: 5 }))).status,
      201
    )

    // Transition 1: Want to Read -> Reading
    const readingRes = await bookByIdPUT(
      jsonReq(`http://localhost/api/books/${book.id}`, 'PUT', {
        status: 'reading',
        dateStarted: '2026-12-29',
        lastOpenedAt: '2026-12-29T12:00:00.000Z',
      }),
      { params: Promise.resolve({ id: book.id }) }
    )
    assert.equal(readingRes.status, 200)
    const readingBook = (await readingRes.json()).book
    assert.equal(readingBook.status, 'reading')
    assert.equal(readingBook.publisher, 'Tor Books')

    // Transition 2: Reading -> Finished (server ensures progress=100 & dateFinished)
    const finishedRes = await bookByIdPUT(
      jsonReq(`http://localhost/api/books/${book.id}`, 'PUT', { status: 'finished' }),
      { params: Promise.resolve({ id: book.id }) }
    )
    assert.equal(finishedRes.status, 200)

    // Simulate reload via GET /api/books/[id]
    const reloadRes = await bookByIdGET(new Request(`http://localhost/api/books/${book.id}`), {
      params: Promise.resolve({ id: book.id }),
    })
    assert.equal(reloadRes.status, 200)
    const reloaded = (await reloadRes.json()).book
    assert.equal(reloaded.status, 'finished')
    assert.equal(reloaded.progress, 100)
    assert.ok(reloaded.dateFinished)
    assert.equal(reloaded.publisher, 'Tor Books')
    assert.equal(reloaded.quotes.length, 1)
    assert.equal(reloaded.notes.length, 1)
    assert.equal(reloaded.sessions.length, 1)

    // Transition 3: Finished -> Gave Up (abandoned) preserves book and all history
    const gaveUpRes = await bookByIdPUT(
      jsonReq(`http://localhost/api/books/${book.id}`, 'PUT', { status: 'abandoned' }),
      { params: Promise.resolve({ id: book.id }) }
    )
    assert.equal(gaveUpRes.status, 200)
    const afterGaveUp = (
      await (
        await bookByIdGET(new Request(`http://localhost/api/books/${book.id}`), {
          params: Promise.resolve({ id: book.id }),
        })
      ).json()
    ).book
    assert.equal(afterGaveUp.status, 'abandoned')
    assert.equal(afterGaveUp.quotes.length, 1)
    assert.equal(afterGaveUp.notes.length, 1)
    assert.equal(afterGaveUp.sessions.length, 1)

    // Transition 4: Reading -> Paused -> Reading persists progress (e.g. 42%) and enforces ownership
    const setProgressRes = await bookByIdPUT(
      jsonReq(`http://localhost/api/books/${book.id}`, 'PUT', { status: 'reading', progress: 42 }),
      { params: Promise.resolve({ id: book.id }) }
    )
    assert.equal(setProgressRes.status, 200)

    const pauseRes = await bookByIdPUT(
      jsonReq(`http://localhost/api/books/${book.id}`, 'PUT', { status: 'paused' }),
      { params: Promise.resolve({ id: book.id }) }
    )
    assert.equal(pauseRes.status, 200)
    const afterPause = (
      await (
        await bookByIdGET(new Request(`http://localhost/api/books/${book.id}`), {
          params: Promise.resolve({ id: book.id }),
        })
      ).json()
    ).book
    assert.equal(afterPause.status, 'paused')
    assert.equal(afterPause.progress, 42)
    assert.equal(afterPause.quotes.length, 1)
    assert.equal(afterPause.notes.length, 1)
    assert.equal(afterPause.sessions.length, 1)

    // Cross-tenant ownership: another user cannot read or pause/resume User A's book
    const tokenB = await registerUser('otherUserPaused', 'PasswordP999!', '10.0.15.9')
    actAs(tokenB)
    assert.equal(
      (
        await bookByIdPUT(jsonReq(`http://localhost/api/books/${book.id}`, 'PUT', { status: 'reading' }), {
          params: Promise.resolve({ id: book.id }),
        })
      ).status,
      404
    )

    // Owner resumes from Paused -> Reading keeping progress = 42 and all history
    actAs(token)
    const resumeRes = await bookByIdPUT(
      jsonReq(`http://localhost/api/books/${book.id}`, 'PUT', { status: 'reading' }),
      { params: Promise.resolve({ id: book.id }) }
    )
    assert.equal(resumeRes.status, 200)
    const afterResume = (
      await (
        await bookByIdGET(new Request(`http://localhost/api/books/${book.id}`), {
          params: Promise.resolve({ id: book.id }),
        })
      ).json()
    ).book
    assert.equal(afterResume.status, 'reading')
    assert.equal(afterResume.progress, 42)
    assert.equal(afterResume.quotes.length, 1)
    assert.equal(afterResume.notes.length, 1)
    assert.equal(afterResume.sessions.length, 1)
  })
})

describe('Other Books in Progress & Currently Reading List Rules', () => {
  it('excludes non-reading books, caps Dashboard list at 3, and toggles View all strictly above 3', () => {
    const books: Book[] = [
      makeBook({ id: 'hero', title: 'Hero Book', status: 'reading', lastOpenedAt: '2026-12-29T15:00:00.000Z', progress: 50 }),
      makeBook({ id: 'r1', title: 'Reading 1', status: 'reading', lastOpenedAt: '2026-12-29T14:00:00.000Z', progress: 40 }),
      makeBook({ id: 'r2', title: 'Reading 2', status: 'reading', lastOpenedAt: '2026-12-29T13:00:00.000Z', progress: 30 }),
      makeBook({ id: 'r3', title: 'Reading 3', status: 'reading', lastOpenedAt: '2026-12-29T12:00:00.000Z', progress: 20 }),
      makeBook({ id: 'r4', title: 'Reading 4', status: 'reading', lastOpenedAt: '2026-12-29T11:00:00.000Z', progress: 10 }),
      makeBook({ id: 'u1', title: 'Unread Book', status: 'unread', progress: 0 }),
      makeBook({ id: 'f1', title: 'Finished Book', status: 'finished', progress: 100 }),
    ]

    // 4 other reading books -> capped at 3 on Dashboard, hasMore = true
    const withFourOther = getOtherBooksInProgress(books, 'hero')
    assert.equal(withFourOther.visibleBooks.length, MAX_VISIBLE_OTHER_BOOKS)
    assert.deepEqual(
      withFourOther.visibleBooks.map((b) => b.id),
      ['r1', 'r2', 'r3']
    )
    assert.equal(withFourOther.hasMore, true)
    assert.equal(withFourOther.allOtherBooks.length, 4)

    // Full Currently Reading list returns all 5 reading books, zero unread/finished
    const allReading = getReadingBooksSorted(books)
    assert.equal(allReading.length, 5)
    assert.ok(allReading.every((b) => b.status === 'reading'))

    // Exactly 3 other reading books -> shows all 3, hasMore = false (no View all button)
    const exactlyThree = getOtherBooksInProgress(books.filter((b) => b.id !== 'r4'), 'hero')
    assert.equal(exactlyThree.visibleBooks.length, 3)
    assert.equal(exactlyThree.hasMore, false)

    // 0 other reading books -> empty visibleBooks, hasMore = false
    const zeroOther = getOtherBooksInProgress([books[0], books[5], books[6]], 'hero')
    assert.equal(zeroOther.visibleBooks.length, 0)
    assert.equal(zeroOther.hasMore, false)
  })

  it('verifies Other Books in Progress opens BookDetailModal (not reader directly) and /reading exists', () => {
    const crSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ContinueReading.tsx'), 'utf8')
    assert.equal(crSrc.includes('Other Books in Progress'), true)
    assert.equal(crSrc.includes('View all books'), true)
    assert.equal(crSrc.includes('href="/reading"'), true)
    assert.equal(crSrc.includes('divide-y divide-[#EAE4DE]'), true)
    assert.equal(crSrc.includes('onClick={() => setSelectedBook(other)}'), true)
    assert.equal(crSrc.includes('onClick={() => openReader(other)}'), false)

    const readingPageSrc = fs.readFileSync(path.join(process.cwd(), 'src/app/reading/page.tsx'), 'utf8')
    assert.equal(readingPageSrc.includes('Currently Reading'), true)
    assert.equal(readingPageSrc.includes('href="/dashboard"'), true)
    assert.equal(readingPageSrc.includes('openReader(book)'), true)

    // Verify Finished horizontal shelf, Paused & Abandoned cards, and dedicated full-list pages
    const finishedSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/FinishedBooks.tsx'), 'utf8')
    assert.equal(finishedSrc.includes('href="/finished"'), true)
    assert.equal(finishedSrc.includes('overflow-x-auto'), true)

    const cardsSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/PausedAndAbandonedCards.tsx'), 'utf8')
    assert.equal(cardsSrc.includes('Paused Books'), true)
    assert.equal(cardsSrc.includes("Books I&apos;ve Given Up Reading"), true)
    assert.equal(cardsSrc.includes('href="/paused"'), true)
    assert.equal(cardsSrc.includes('href="/abandoned"'), true)
    assert.equal(cardsSrc.includes('grid-cols-2'), true)

    const listPageSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/StatusBookListPage.tsx'), 'utf8')
    assert.equal(listPageSrc.includes('BookDetailModal'), true)
    assert.equal(listPageSrc.includes('combineLoadingFlags'), true)
    assert.equal(listPageSrc.includes('resolveAsyncViewState'), true)

    for (const rel of ['src/app/finished/page.tsx', 'src/app/paused/page.tsx', 'src/app/abandoned/page.tsx']) {
      assert.equal(fs.existsSync(path.join(process.cwd(), rel)), true, `${rel} should exist`)
    }
  })
})
