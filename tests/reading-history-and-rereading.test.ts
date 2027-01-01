import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'

import {
  buildHistoricalBackfillCycle,
  computeReadingHistoryTotals,
  formatCycleOrdinal,
  getBookCompletedReadCount,
  getSortedReadingCycles,
  getVisibleReadingHistorySummary,
} from '../src/lib/reading-history'
import { validateFinishBookInput } from '../src/lib/finish-book'
import { computeAllTimeStats, computeAnnualStats } from '../src/lib/statistics'
import type { Book, ReadingCycle } from '../src/lib/store'
import { __resetMockDb } from './mocks/prisma-mock'
import { __clearTestCookies } from './mocks/next-headers'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { createTestUserAndSignIn } from './helpers/auth-test-helper'
import { POST as booksPOST } from '../src/app/api/books/route'
import { GET as bookByIdGET, PUT as bookByIdPUT } from '../src/app/api/books/[id]/route'
import { POST as bookRereadPOST } from '../src/app/api/books/[id]/reread/route'
import { POST as sessionsPOST } from '../src/app/api/sessions/route'
import { GET as notesGET, POST as notesPOST } from '../src/app/api/notes/route'
import { PUT as noteByIdPUT, DELETE as noteByIdDELETE } from '../src/app/api/notes/[id]/route'

const ROOT = process.cwd()

function jsonReq(url: string, method: string, body: unknown, ip = '10.0.25.1'): Request {
  return new Request(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-real-ip': ip,
    },
    body: JSON.stringify(body),
  })
}

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: `b-${Math.random().toString(36).slice(2)}`,
    title: 'Queen of Shadows',
    author: 'Sarah J. Maas',
    pages: 648,
    format: 'epub',
    description: '',
    status: 'finished',
    coverImage: '',
    rating: 5,
    language: 'en',
    tags: [],
    favorite: false,
    progress: 100,
    ...overrides,
  }
}

describe('Reading History & Re-reading System', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('1-6. Creates first cycle, finishes with optional personal review, starts multiple re-reads, and never overwrites previous cycles', async () => {
    await createTestUserAndSignIn('history_reader', 'StrongPass#1234', '10.0.25.2')

    // Create unread book
    const createRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Queen of Shadows',
        author: 'Sarah J. Maas',
        status: 'unread',
      })
    )
    assert.equal(createRes.status, 201)
    const bookId = (await createRes.json()).book.id as string

    // 1. Start Cycle #1 (unread -> reading)
    const start1Res = await bookByIdPUT(
      jsonReq(`http://localhost/api/books/${bookId}`, 'PUT', {
        status: 'reading',
        dateStarted: '2025-01-10',
      }),
      { params: Promise.resolve({ id: bookId }) }
    )
    assert.equal(start1Res.status, 200)
    const afterStart1 = await start1Res.json()
    assert.equal(afterStart1.book.readingCycles.length, 1)
    assert.equal(afterStart1.book.readingCycles[0].cycleNumber, 1)
    assert.equal(afterStart1.book.readingCycles[0].startedAt, '2025-01-10')
    assert.equal(afterStart1.book.readingCycles[0].finishedAt, null)

    // 2 & 3. Finish Cycle #1 with rating = 5 and personal reflection
    const finish1Res = await bookByIdPUT(
      jsonReq(`http://localhost/api/books/${bookId}`, 'PUT', {
        status: 'finished',
        dateFinished: '2025-01-25',
        rating: 5,
        personalReview: 'Unforgettable pacing and character growth.',
      }),
      { params: Promise.resolve({ id: bookId }) }
    )
    assert.equal(finish1Res.status, 200)
    const afterFinish1 = await finish1Res.json()
    assert.equal(afterFinish1.book.readingCycles.length, 1)
    assert.equal(afterFinish1.book.readingCycles[0].rating, 5)
    assert.equal(
      afterFinish1.book.readingCycles[0].personalReview,
      'Unforgettable pacing and character growth.'
    )

    // 4. Start second reading via POST /api/books/[id]/reread ("Read again")
    const reread2Res = await bookRereadPOST(
      new Request(`http://localhost/api/books/${bookId}/reread`, { method: 'POST' }),
      { params: Promise.resolve({ id: bookId }) }
    )
    assert.equal(reread2Res.status, 200)
    const afterReread2 = await reread2Res.json()
    assert.equal(afterReread2.book.status, 'reading')
    assert.equal(afterReread2.book.progress, 0)
    assert.equal(afterReread2.book.lastCfi, null)
    assert.equal(afterReread2.book.readingCycles.length, 2)
    assert.equal(afterReread2.activeCycle.cycleNumber, 2)

    // Finish Cycle #2 with different rating (4) and different personal reflection (optional empty also works)
    const finish2Res = await bookByIdPUT(
      jsonReq(`http://localhost/api/books/${bookId}`, 'PUT', {
        status: 'finished',
        dateStarted: '2026-12-05',
        dateFinished: '2026-12-20',
        rating: 4,
        personalReview: 'Second read felt calmer and more nostalgic.',
      }),
      { params: Promise.resolve({ id: bookId }) }
    )
    assert.equal(finish2Res.status, 200)

    // 5. Start third reading via POST /api/books/[id]/reread
    const reread3Res = await bookRereadPOST(
      new Request(`http://localhost/api/books/${bookId}/reread`, { method: 'POST' }),
      { params: Promise.resolve({ id: bookId }) }
    )
    assert.equal(reread3Res.status, 200)

    // 6. Verify all 3 cycles exist independently and Cycle #1 & #2 were NEVER overwritten
    const finalGet = await bookByIdGET(new Request(`http://localhost/api/books/${bookId}`), {
      params: Promise.resolve({ id: bookId }),
    })
    const finalBook = (await finalGet.json()).book as Book
    const cycles = finalBook.readingCycles as ReadingCycle[]
    assert.equal(cycles.length, 3)

    const c1 = cycles.find((c) => c.cycleNumber === 1)!
    const c2 = cycles.find((c) => c.cycleNumber === 2)!
    const c3 = cycles.find((c) => c.cycleNumber === 3)!

    assert.equal(c1.startedAt, '2025-01-10')
    assert.equal(c1.finishedAt, '2025-01-25')
    assert.equal(c1.rating, 5)
    assert.equal(c1.personalReview, 'Unforgettable pacing and character growth.')

    assert.equal(c2.startedAt, '2026-12-05')
    assert.equal(c2.finishedAt, '2026-12-20')
    assert.equal(c2.rating, 4)
    assert.equal(c2.personalReview, 'Second read felt calmer and more nostalgic.')

    assert.equal(c3.finishedAt, null)
    assert.equal(c3.rating, null)
    assert.equal(c3.personalReview, null)
  })

  it('7. Associates ReadingSession automatically to the active ReadingCycle without mixing reads', async () => {
    await createTestUserAndSignIn('session_cycle_user', 'StrongPass#1234', '10.0.25.3')

    const createRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Dune',
        author: 'Frank Herbert',
        status: 'unread',
      })
    )
    const bookId = (await createRes.json()).book.id as string

    // Start Cycle #1
    const start1 = await bookByIdPUT(
      jsonReq(`http://localhost/api/books/${bookId}`, 'PUT', {
        status: 'reading',
        dateStarted: '2026-01-01',
      }),
      { params: Promise.resolve({ id: bookId }) }
    )
    const cycle1Id = (await start1.json()).book.readingCycles[0].id as string

    // Log session during Cycle #1
    const sess1Res = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId,
        date: '2026-01-02',
        minutes: 30,
        pagesRead: 25,
      })
    )
    assert.equal(sess1Res.status, 201)
    const sess1 = (await sess1Res.json()).session
    assert.equal(sess1.cycleId, cycle1Id)

    // Finish Cycle #1 and start Cycle #2
    await bookByIdPUT(
      jsonReq(`http://localhost/api/books/${bookId}`, 'PUT', {
        status: 'finished',
        dateFinished: '2026-01-10',
        rating: 5,
      }),
      { params: Promise.resolve({ id: bookId }) }
    )
    const reread2 = await bookRereadPOST(
      new Request(`http://localhost/api/books/${bookId}/reread`, { method: 'POST' }),
      { params: Promise.resolve({ id: bookId }) }
    )
    const cycle2Id = (await reread2.json()).activeCycle.id as string
    assert.notEqual(cycle2Id, cycle1Id)

    // Log session during Cycle #2
    const sess2Res = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId,
        date: '2026-02-01',
        minutes: 45,
        pagesRead: 40,
      })
    )
    assert.equal(sess2Res.status, 201)
    const sess2 = (await sess2Res.json()).session
    assert.equal(sess2.cycleId, cycle2Id)
    assert.notEqual(sess2.cycleId, sess1.cycleId)
  })

  it('8 & 9. Shows only the latest 3 reads in summary and exposes all reads in full history (newest first)', () => {
    const book = makeBook({
      readingCycles: [
        { id: 'c1', bookId: 'b1', cycleNumber: 1, startedAt: '2023-01-01', finishedAt: '2023-01-10', rating: 4, personalReview: 'First' },
        { id: 'c2', bookId: 'b1', cycleNumber: 2, startedAt: '2024-02-01', finishedAt: '2024-02-12', rating: 5, personalReview: 'Second' },
        { id: 'c3', bookId: 'b1', cycleNumber: 3, startedAt: '2025-03-01', finishedAt: '2025-03-14', rating: 5, personalReview: 'Third' },
        { id: 'c4', bookId: 'b1', cycleNumber: 4, startedAt: '2026-04-01', finishedAt: '2026-04-18', rating: 4, personalReview: 'Fourth' },
      ],
    })

    const summary = getVisibleReadingHistorySummary(book, 3)
    assert.equal(summary.totalCount, 4)
    assert.equal(summary.hasMore, true)
    assert.deepEqual(
      summary.visibleCycles.map((c) => c.cycleNumber),
      [4, 3, 2]
    )
    assert.deepEqual(
      summary.allCycles.map((c) => c.cycleNumber),
      [4, 3, 2, 1]
    )
    assert.equal(formatCycleOrdinal(1), 'First read')
    assert.equal(formatCycleOrdinal(2), 'Second read')
    assert.equal(formatCycleOrdinal(4), 'Fourth read')
  })

  it('10 & 11. Separates unique books finished from total completed reads in statistics', () => {
    const bookRereadTwiceIn2026 = makeBook({
      id: 'book-a',
      status: 'finished',
      dateFinished: '2026-11-15',
      readingCycles: [
        { id: 'a1', bookId: 'book-a', cycleNumber: 1, startedAt: '2026-01-05', finishedAt: '2026-01-20', rating: 5 },
        { id: 'a2', bookId: 'book-a', cycleNumber: 2, startedAt: '2026-11-01', finishedAt: '2026-11-15', rating: 4 },
      ],
    })
    const bookFinishedOnceIn2026 = makeBook({
      id: 'book-b',
      status: 'finished',
      dateFinished: '2026-05-10',
      readingCycles: [
        { id: 'b1', bookId: 'book-b', cycleNumber: 1, startedAt: '2026-05-01', finishedAt: '2026-05-10', rating: 5 },
      ],
    })

    const annual = computeAnnualStats(
      [bookRereadTwiceIn2026, bookFinishedOnceIn2026],
      [],
      2026,
      'all',
      new Date('2026-12-31T12:00:00Z')
    )
    assert.equal(annual.uniqueBooksFinished, 2)
    assert.equal(annual.totalBooksFinished, 2)
    assert.equal(annual.totalCompletedReads, 3)
    assert.equal(annual.totalRereads, 1)

    const allTime = computeAllTimeStats([bookRereadTwiceIn2026, bookFinishedOnceIn2026], [])
    assert.equal(allTime.uniqueBooksFinished, 2)
    assert.equal(allTime.totalCompletedReads, 3)
    assert.equal(allTime.totalRereads, 1)

    const totals = computeReadingHistoryTotals([bookRereadTwiceIn2026, bookFinishedOnceIn2026])
    assert.equal(totals.uniqueFinishedBooks, 2)
    assert.equal(totals.totalCompletedReads, 3)
    assert.equal(totals.totalRereads, 1)
    assert.equal(getBookCompletedReadCount(bookRereadTwiceIn2026), 2)
  })

  it('12. Migrates/backfills legacy finished books without ReadingCycle safely without inventing reviews', async () => {
    const legacyBook = makeBook({
      id: 'legacy-1',
      status: 'finished',
      dateStarted: '2024-06-01',
      dateFinished: '2024-06-15',
      rating: 4,
      readingCycles: [],
    })

    const backfill = buildHistoricalBackfillCycle(legacyBook)
    assert.ok(backfill)
    assert.equal(backfill!.cycleNumber, 1)
    assert.equal(backfill!.startedAt, '2024-06-01')
    assert.equal(backfill!.finishedAt, '2024-06-15')
    assert.equal(backfill!.rating, 4)
    assert.equal(backfill!.personalReview, null)

    // UI helper also surfaces the virtual Cycle #1 before SQL backfill runs
    const cycles = getSortedReadingCycles(legacyBook)
    assert.equal(cycles.length, 1)
    assert.equal(cycles[0].rating, 4)
    assert.equal(cycles[0].personalReview, null)

    // When starting a re-read on a legacy finished book via API, Cycle #1 is archived first before Cycle #2
    await createTestUserAndSignIn('legacy_backfill_user', 'StrongPass#1234', '10.0.25.4')
    const createRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Legacy Classic',
        author: 'Classic Author',
        status: 'finished',
        dateStarted: '2024-06-01',
        dateFinished: '2024-06-15',
        rating: 4,
      })
    )
    assert.equal(createRes.status, 201)
    const legacyId = (await createRes.json()).book.id as string

    const rereadRes = await bookRereadPOST(
      new Request(`http://localhost/api/books/${legacyId}/reread`, { method: 'POST' }),
      { params: Promise.resolve({ id: legacyId }) }
    )
    assert.equal(rereadRes.status, 200)
    const rereadBody = await rereadRes.json()
    assert.equal(rereadBody.book.readingCycles.length, 2)
    assert.equal(rereadBody.book.readingCycles[0].cycleNumber, 1)
    assert.equal(rereadBody.book.readingCycles[0].finishedAt, '2024-06-15')
    assert.equal(rereadBody.book.readingCycles[0].rating, 4)
    assert.equal(rereadBody.book.readingCycles[0].personalReview, null)
    assert.equal(rereadBody.book.readingCycles[1].cycleNumber, 2)
    assert.equal(rereadBody.book.readingCycles[1].finishedAt, null)
  })

  it('13. Validates optional personalReview and preserves cancel safety in FinishBookModal and BookDetailModal', () => {
    const withEmptyReview = validateFinishBookInput({
      dateFinished: '2026-08-10',
      rating: 4,
      personalReview: '   ',
      dateStarted: '2026-08-01',
      todayKey: '2026-08-20',
    })
    assert.equal(withEmptyReview.valid, true)
    if (withEmptyReview.valid) {
      assert.equal(withEmptyReview.personalReview, null)
    }

    const withReview = validateFinishBookInput({
      dateFinished: '2026-08-10',
      rating: 5,
      personalReview: '  Loved every chapter.  ',
      dateStarted: '2026-08-01',
      todayKey: '2026-08-20',
    })
    assert.equal(withReview.valid, true)
    if (withReview.valid) {
      assert.equal(withReview.personalReview, 'Loved every chapter.')
    }

    const finishModalSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/FinishBookModal.tsx'),
      'utf8'
    )
    assert.equal(finishModalSrc.includes('What did you think about this read?'), true)

    const detailSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/BookDetailModal.tsx'),
      'utf8'
    )
    assert.equal(detailSrc.includes('Reading History'), true)
    assert.equal(detailSrc.includes('View all reading history'), true)
    assert.equal(detailSrc.includes('handleCancelFinish'), true)
    assert.equal(detailSrc.includes('rereadBook(currentBook.id)'), true)
    assert.equal(detailSrc.includes('Read again'), true)
  })

  it('14. Blocks accidentally creating a second active cycle via POST /api/books/[id]/reread and supports physical books', async () => {
    await createTestUserAndSignIn('physical_reread_user', 'StrongPass#1234', '10.0.25.5')

    const createRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Kingdom of Ash',
        author: 'Sarah J. Maas',
        format: 'physical',
        status: 'finished',
        dateStarted: '2025-01-10',
        dateFinished: '2025-01-28',
        rating: 3,
      })
    )
    assert.equal(createRes.status, 201)
    const bookId = (await createRes.json()).book.id as string

    // Starting re-read on a finished physical book succeeds and creates Cycle #2
    const firstReread = await bookRereadPOST(
      new Request(`http://localhost/api/books/${bookId}/reread`, { method: 'POST' }),
      { params: Promise.resolve({ id: bookId }) }
    )
    assert.equal(firstReread.status, 200)

    // Attempting to start another re-read while Cycle #2 is still active is rejected (409)
    const duplicateReread = await bookRereadPOST(
      new Request(`http://localhost/api/books/${bookId}/reread`, { method: 'POST' }),
      { params: Promise.resolve({ id: bookId }) }
    )
    assert.equal(duplicateReread.status, 409)
  })

  it('15. Creates, lists, edits, and deletes Manual Notes without EPUB/PDF/CFI and distinguishes Reader Notes', async () => {
    await createTestUserAndSignIn('manual_notes_user', 'StrongPass#1234', '10.0.25.6')

    // Physical book with no fileUrl / no EPUB / no PDF
    const createBookRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Meditations',
        author: 'Marcus Aurelius',
        format: 'physical',
        status: 'finished',
      })
    )
    assert.equal(createBookRes.status, 201)
    const bookId = (await createBookRes.json()).book.id as string

    // Create manual note with optional page & chapter (no CFI, no EPUB)
    const manualRes = await notesPOST(
      jsonReq('http://localhost/api/notes', 'POST', {
        bookId,
        text: 'Imported reflection from my paper notebook.',
        page: 42,
        chapter: 'Book IV',
        source: 'manual',
      })
    )
    assert.equal(manualRes.status, 201)
    const manualNote = (await manualRes.json()).note
    assert.equal(manualNote.source, 'manual')
    assert.equal(manualNote.page, 42)
    assert.equal(manualNote.chapter, 'Book IV')

    // Create manual note without page or chapter (both optional)
    const minimalManualRes = await notesPOST(
      jsonReq('http://localhost/api/notes', 'POST', {
        bookId,
        text: 'Standalone thought without page number.',
      })
    )
    assert.equal(minimalManualRes.status, 201)
    const minimalNote = (await minimalManualRes.json()).note
    assert.equal(minimalNote.source, 'manual')
    assert.equal(minimalNote.page, null)
    assert.equal(minimalNote.chapter, null)

    // Create reader note (compatibility preserved)
    const readerNoteRes = await notesPOST(
      jsonReq('http://localhost/api/notes', 'POST', {
        bookId,
        text: 'Created from reader.',
        page: 12,
        source: 'reader',
      })
    )
    assert.equal(readerNoteRes.status, 201)
    assert.equal((await readerNoteRes.json()).note.source, 'reader')

    // Edit manual note (text, page, chapter)
    const editRes = await noteByIdPUT(
      jsonReq(`http://localhost/api/notes/${manualNote.id}`, 'PUT', {
        text: 'Updated manual reflection.',
        page: 44,
        chapter: 'Book IV (revised)',
      }),
      { params: Promise.resolve({ id: manualNote.id }) }
    )
    assert.equal(editRes.status, 200)
    const edited = (await editRes.json()).note
    assert.equal(edited.text, 'Updated manual reflection.')
    assert.equal(edited.page, 44)
    assert.equal(edited.chapter, 'Book IV (revised)')
    assert.equal(edited.source, 'manual')

    // Delete manual note
    const delRes = await noteByIdDELETE(
      new Request(`http://localhost/api/notes/${minimalNote.id}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: minimalNote.id }) }
    )
    assert.equal(delRes.status, 200)

    const listRes = await notesGET()
    const listed = (await listRes.json()).notes
    assert.equal(listed.length, 2)

    // Verify UI components expose AddNoteModal and never render "Go to page" on manual notes
    const notesListSrc = fs.readFileSync(path.join(ROOT, 'src/components/NotesList.tsx'), 'utf8')
    const quotesSrc = fs.readFileSync(path.join(ROOT, 'src/components/Quotes.tsx'), 'utf8')
    const addNoteSrc = fs.readFileSync(path.join(ROOT, 'src/components/AddNoteModal.tsx'), 'utf8')

    assert.equal(notesListSrc.includes('AddNoteModal'), true)
    assert.equal(notesListSrc.includes('Go to page'), false)
    assert.equal(quotesSrc.includes('AddNoteModal'), true)
    assert.equal(quotesSrc.includes('Go to page'), false)
    assert.equal(addNoteSrc.includes("source: 'manual'"), true)
    assert.equal(addNoteSrc.includes('Chapter'), true)
    assert.equal(addNoteSrc.includes('Page'), true)
  })
})
