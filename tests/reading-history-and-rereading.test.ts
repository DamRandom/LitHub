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
import { POST as bookCompletePOST } from '../src/app/api/books/[id]/complete/route'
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

    // Ambiguous legacy notes (source: null) remain null across GET and PUT (never coerced)
    const legacyNoteRes = await notesPOST(
      jsonReq('http://localhost/api/notes', 'POST', {
        bookId,
        text: 'Legacy ambiguous note.',
        page: 18,
        source: null,
      })
    )
    assert.equal(legacyNoteRes.status, 201)
    const legacyNote = (await legacyNoteRes.json()).note
    assert.equal(legacyNote.source, null)

    const legacyEditRes = await noteByIdPUT(
      jsonReq(`http://localhost/api/notes/${legacyNote.id}`, 'PUT', {
        text: 'Legacy ambiguous note (edited).',
      }),
      { params: Promise.resolve({ id: legacyNote.id }) }
    )
    assert.equal(legacyEditRes.status, 200)
    assert.equal((await legacyEditRes.json()).note.source, null)

    // Verify migration SQL keeps Note.source nullable, reconciles duplicates non-destructively,
    // covers finished books with older archived cycles, and never executes DELETEs outside rollback
    const migrationSql = fs.readFileSync(
      path.join(ROOT, 'prisma/migrations/20270101_reading_history_cycles/migration.sql'),
      'utf8'
    )
    const activeSqlBeforeRollback = migrationSql.split('-- ROLLBACK PLAN')[0]
    assert.equal(activeSqlBeforeRollback.includes("DEFAULT 'manual'"), false)
    assert.equal(activeSqlBeforeRollback.includes('ADD COLUMN IF NOT EXISTS "source" TEXT;'), true)
    assert.equal(activeSqlBeforeRollback.includes("LIKE '%— Quoted excerpt:%'"), true)
    assert.equal(activeSqlBeforeRollback.includes('ROW_NUMBER() OVER'), true)
    assert.equal(activeSqlBeforeRollback.includes('WHERE dup_rank > 1'), true)
    assert.equal(
      activeSqlBeforeRollback.indexOf('WHERE dup_rank > 1') <
        activeSqlBeforeRollback.indexOf('CREATE UNIQUE INDEX IF NOT EXISTS "ReadingCycle_bookId_cycleNumber_key"'),
      true
    )
    assert.equal(/\bDELETE\s+FROM\b/i.test(activeSqlBeforeRollback), false)
    assert.equal(activeSqlBeforeRollback.includes('ON CONFLICT DO NOTHING'), true)
    assert.equal(activeSqlBeforeRollback.includes('rc_active_backfill_'), true)
    assert.equal(activeSqlBeforeRollback.includes('rc."finishedAt" = NULLIF(TRIM(b."dateFinished"), \'\')'), true)
  })

  it('16. Serializes concurrent POST /api/books/[id]/reread and POST /api/books/[id]/complete requests (200 + 409, zero overwrites)', async () => {
    await createTestUserAndSignIn('concurrent_reread_user', 'StrongPass#1234', '10.0.25.7')

    const createRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Kingdom of Ash',
        author: 'Sarah J. Maas',
        format: 'physical',
        status: 'finished',
        dateStarted: '2026-12-31',
        dateFinished: '2026-12-31',
        rating: 5,
      })
    )
    assert.equal(createRes.status, 201)
    const bookId = (await createRes.json()).book.id as string

    // Fire two concurrent "Read again" requests simultaneously (simulating a 27ms double-tap)
    const [r1, r2] = await Promise.all([
      bookRereadPOST(
        new Request(`http://localhost/api/books/${bookId}/reread`, { method: 'POST' }),
        { params: Promise.resolve({ id: bookId }) }
      ),
      bookRereadPOST(
        new Request(`http://localhost/api/books/${bookId}/reread`, { method: 'POST' }),
        { params: Promise.resolve({ id: bookId }) }
      ),
    ])

    const rereadStatuses = [r1.status, r2.status].sort((a, b) => a - b)
    assert.deepEqual(rereadStatuses, [200, 409])

    // Fire two concurrent POST /complete requests with different ratings/reviews:
    // only one succeeds (200), the racing duplicate gets 409 and does NOT overwrite the winner's rating/review
    const [c1, c2] = await Promise.all([
      bookCompletePOST(
        jsonReq(`http://localhost/api/books/${bookId}/complete`, 'POST', {
          rating: 5,
          personalReview: 'Winner reflection.',
        }),
        { params: Promise.resolve({ id: bookId }) }
      ),
      bookCompletePOST(
        jsonReq(`http://localhost/api/books/${bookId}/complete`, 'POST', {
          rating: 2,
          personalReview: 'Stale racing overwrite.',
        }),
        { params: Promise.resolve({ id: bookId }) }
      ),
    ])

    const completeStatuses = [c1.status, c2.status].sort((a, b) => a - b)
    assert.deepEqual(completeStatuses, [200, 409])

    const fetched = await bookByIdGET(new Request(`http://localhost/api/books/${bookId}`), {
      params: Promise.resolve({ id: bookId }),
    })
    const book = (await fetched.json()).book as Book
    const cycles = book.readingCycles as ReadingCycle[]
    const cycleNumbers = cycles.map((c) => c.cycleNumber)
    assert.equal(new Set(cycleNumbers).size, cycleNumbers.length)
    assert.equal(cycles.filter((c) => !c.finishedAt).length, 0)
    const latest = [...cycles].sort((a, b) => b.cycleNumber - a.cycleNumber)[0]
    assert.equal(latest.rating, 5)
    assert.equal(latest.personalReview, 'Winner reflection.')
  })

  it('17. Simulates exact Step 0 reconciliation & Step 4/5 backfills across discontinuous numbering, Kingdom of Ash, repeated dates, null dateStarted, existing reviews, and repeated runs', () => {
    interface SimCycle {
      id: string
      bookId: string
      cycleNumber: number
      startedAt: string | null
      finishedAt: string | null
      rating: number | null
      personalReview: string | null
      createdAt: string
    }
    interface SimBook {
      id: string
      status: 'finished' | 'reading' | 'unread'
      dateStarted: string | null
      dateFinished: string | null
      rating: number | null
      deletedAt: string | null
    }

    // Exact replica of Step 0 (ultra-conservative: only dup_rank > 1 reassigned to max + 1...)
    function runStep0(cycles: SimCycle[]): SimCycle[] {
      const result = cycles.map((c) => ({ ...c }))
      const byBook = new Map<string, SimCycle[]>()
      for (const c of result) {
        const list = byBook.get(c.bookId) || []
        list.push(c)
        byBook.set(c.bookId, list)
      }
      for (const list of byBook.values()) {
        const maxCycle = list.reduce((m, c) => Math.max(m, c.cycleNumber), 0)
        const byNum = new Map<number, SimCycle[]>()
        for (const c of list) {
          const g = byNum.get(c.cycleNumber) || []
          g.push(c)
          byNum.set(c.cycleNumber, g)
        }
        const dups: SimCycle[] = []
        for (const g of byNum.values()) {
          g.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
          if (g.length > 1) {
            dups.push(...g.slice(1))
          }
        }
        dups.sort(
          (a, b) =>
            a.cycleNumber - b.cycleNumber ||
            a.createdAt.localeCompare(b.createdAt) ||
            a.id.localeCompare(b.id)
        )
        dups.forEach((d, idx) => {
          d.cycleNumber = maxCycle + idx + 1
        })
      }
      return result
    }

    // Exact replica of Step 4 (finished backfill) + Step 5 (reading active backfill)
    function runSteps4And5(books: SimBook[], cycles: SimCycle[]): SimCycle[] {
      const next = cycles.map((c) => ({ ...c }))
      const trimOrNull = (s: string | null) => (s && s.trim() !== '' ? s.trim() : null)

      for (const b of books) {
        if (b.deletedAt !== null) continue
        const bCycles = next.filter((c) => c.bookId === b.id)
        const maxNum = bCycles.reduce((m, c) => Math.max(m, c.cycleNumber), 0)

        if (b.status === 'finished') {
          const finDate = trimOrNull(b.dateFinished)
          const needsBackfill =
            bCycles.length === 0 ||
            (finDate !== null && !bCycles.some((c) => c.finishedAt === finDate))
          const newId = `rc_backfill_${b.id}`
          if (needsBackfill && !next.some((c) => c.id === newId)) {
            next.push({
              id: newId,
              bookId: b.id,
              cycleNumber: maxNum + 1,
              startedAt: trimOrNull(b.dateStarted),
              finishedAt: finDate,
              rating: b.rating && b.rating >= 1 && b.rating <= 5 ? b.rating : null,
              personalReview: null,
              createdAt: '2027-01-01T00:00:00.000Z',
            })
          }
        } else if (b.status === 'reading') {
          const hasOpen = bCycles.some((c) => c.finishedAt === null)
          const newId = `rc_active_backfill_${b.id}`
          if (!hasOpen && !next.some((c) => c.id === newId)) {
            next.push({
              id: newId,
              bookId: b.id,
              cycleNumber: maxNum + 1,
              startedAt: trimOrNull(b.dateStarted),
              finishedAt: null,
              rating: null,
              personalReview: null,
              createdAt: '2027-01-01T00:00:00.000Z',
            })
          }
        }
      }
      return next
    }

    // Scenario A: [1, 2, 2, 3], [1, 2, 2, 5], [2, 2, 4, 5] — NEVER alters non-duplicate historical cycles
    const step0Cases = runStep0([
      // Book 1: 1, 2, 2, 3 -> 1, 2, 4, 3 (only 2-dup moves to 4)
      { id: 'a1', bookId: 's1', cycleNumber: 1, startedAt: null, finishedAt: '2024-01-01', rating: null, personalReview: null, createdAt: '2024-01-01T00:00:00.000Z' },
      { id: 'a2', bookId: 's1', cycleNumber: 2, startedAt: null, finishedAt: '2024-02-01', rating: null, personalReview: null, createdAt: '2024-02-01T00:00:00.000Z' },
      { id: 'a2d', bookId: 's1', cycleNumber: 2, startedAt: null, finishedAt: '2024-02-01', rating: null, personalReview: null, createdAt: '2024-02-01T00:00:00.027Z' },
      { id: 'a3', bookId: 's1', cycleNumber: 3, startedAt: null, finishedAt: '2024-03-01', rating: null, personalReview: null, createdAt: '2024-03-01T00:00:00.000Z' },
      // Book 2: 1, 2, 2, 5 -> 1, 2, 6, 5 (cycle 5 untouched!)
      { id: 'b1', bookId: 's2', cycleNumber: 1, startedAt: null, finishedAt: '2024-01-01', rating: null, personalReview: null, createdAt: '2024-01-01T00:00:00.000Z' },
      { id: 'b2', bookId: 's2', cycleNumber: 2, startedAt: null, finishedAt: '2024-02-01', rating: null, personalReview: null, createdAt: '2024-02-01T00:00:00.000Z' },
      { id: 'b2d', bookId: 's2', cycleNumber: 2, startedAt: null, finishedAt: '2024-02-01', rating: null, personalReview: null, createdAt: '2024-02-01T00:00:00.027Z' },
      { id: 'b5', bookId: 's2', cycleNumber: 5, startedAt: null, finishedAt: '2024-05-01', rating: null, personalReview: null, createdAt: '2024-05-01T00:00:00.000Z' },
      // Book 3: 2, 2, 4, 5 -> 2, 6, 4, 5 (cycles 2, 4, 5 untouched!)
      { id: 'c2', bookId: 's3', cycleNumber: 2, startedAt: null, finishedAt: '2024-02-01', rating: null, personalReview: null, createdAt: '2024-02-01T00:00:00.000Z' },
      { id: 'c2d', bookId: 's3', cycleNumber: 2, startedAt: null, finishedAt: '2024-02-01', rating: null, personalReview: null, createdAt: '2024-02-01T00:00:00.027Z' },
      { id: 'c4', bookId: 's3', cycleNumber: 4, startedAt: null, finishedAt: '2024-04-01', rating: null, personalReview: null, createdAt: '2024-04-01T00:00:00.000Z' },
      { id: 'c5', bookId: 's3', cycleNumber: 5, startedAt: null, finishedAt: '2024-05-01', rating: null, personalReview: null, createdAt: '2024-05-01T00:00:00.000Z' },
    ])
    const numOf = (id: string) => step0Cases.find((c) => c.id === id)!.cycleNumber
    assert.deepEqual([numOf('a1'), numOf('a2'), numOf('a2d'), numOf('a3')], [1, 2, 4, 3])
    assert.deepEqual([numOf('b1'), numOf('b2'), numOf('b2d'), numOf('b5')], [1, 2, 6, 5])
    assert.deepEqual([numOf('c2'), numOf('c2d'), numOf('c4'), numOf('c5')], [2, 6, 4, 5])

    // Scenario B: Kingdom of Ash + repeated dateFinished + discontinuous [1,5] + null dateStarted + existing reviews
    const books: SimBook[] = [
      { id: 'cmyavckd50001kz08clvn7bwy', status: 'finished', dateStarted: '2026-12-31', dateFinished: '2026-12-31', rating: 5, deletedAt: null },
      { id: 'book-repeated-date', status: 'finished', dateStarted: '2025-05-01', dateFinished: '2025-05-10', rating: 4, deletedAt: null },
      { id: 'book-discontinuous', status: 'finished', dateStarted: '2026-09-01', dateFinished: '2026-09-20', rating: 5, deletedAt: null },
      { id: 'book-null-start', status: 'finished', dateStarted: null, dateFinished: '2025-08-12', rating: 3, deletedAt: null },
      { id: 'book-existing-review', status: 'finished', dateStarted: '2026-10-01', dateFinished: '2026-10-15', rating: 5, deletedAt: null },
    ]
    const initialCycles: SimCycle[] = [
      // Kingdom of Ash: two duplicate cycleNumber=2 rows created 27ms apart
      { id: 'cmyc64vrx0001jn08s22gshj9', bookId: 'cmyavckd50001kz08clvn7bwy', cycleNumber: 2, startedAt: '2025-01-21', finishedAt: '2025-01-28', rating: null, personalReview: null, createdAt: '2025-01-28T10:00:00.000Z' },
      { id: 'cmyc64vso0001l50885dpj11r', bookId: 'cmyavckd50001kz08clvn7bwy', cycleNumber: 2, startedAt: '2025-01-21', finishedAt: '2025-01-28', rating: null, personalReview: null, createdAt: '2025-01-28T10:00:00.027Z' },
      // Repeated finish date already archived
      { id: 'rep-1', bookId: 'book-repeated-date', cycleNumber: 1, startedAt: '2025-05-01', finishedAt: '2025-05-10', rating: 4, personalReview: 'Keep me', createdAt: '2025-05-10T10:00:00.000Z' },
      // Discontinuous [1, 5]
      { id: 'disc-1', bookId: 'book-discontinuous', cycleNumber: 1, startedAt: '2024-01-01', finishedAt: '2024-01-10', rating: 4, personalReview: null, createdAt: '2024-01-10T10:00:00.000Z' },
      { id: 'disc-5', bookId: 'book-discontinuous', cycleNumber: 5, startedAt: '2025-01-01', finishedAt: '2025-01-10', rating: 5, personalReview: 'Great reread', createdAt: '2025-01-10T10:00:00.000Z' },
      // Existing reviews preserved
      { id: 'rev-1', bookId: 'book-existing-review', cycleNumber: 1, startedAt: '2025-01-01', finishedAt: '2025-01-15', rating: 4, personalReview: 'Original reflection 1', createdAt: '2025-01-15T10:00:00.000Z' },
    ]

    const afterRun1 = runSteps4And5(books, runStep0(initialCycles))
    // Re-running Step 0 + Steps 4 & 5 must be 100% idempotent
    const afterRun2 = runSteps4And5(books, runStep0(afterRun1))
    assert.deepEqual(afterRun2, afterRun1)

    // Kingdom of Ash: both original rows preserved + new 2026-12-31 cycle created as #4
    const koaCycles = afterRun1.filter((c) => c.bookId === 'cmyavckd50001kz08clvn7bwy')
    assert.equal(koaCycles.length, 3)
    assert.equal(koaCycles.find((c) => c.id === 'cmyc64vrx0001jn08s22gshj9')?.cycleNumber, 2)
    assert.equal(koaCycles.find((c) => c.id === 'cmyc64vso0001l50885dpj11r')?.cycleNumber, 3)
    const koaNew = koaCycles.find((c) => c.id === 'rc_backfill_cmyavckd50001kz08clvn7bwy')!
    assert.equal(koaNew.cycleNumber, 4)
    assert.equal(koaNew.startedAt, '2026-12-31')
    assert.equal(koaNew.finishedAt, '2026-12-31')
    assert.equal(koaNew.rating, 5)
    assert.equal(koaNew.personalReview, null)

    // Repeated dateFinished: NO duplicate cycle created
    assert.equal(afterRun1.filter((c) => c.bookId === 'book-repeated-date').length, 1)

    // Discontinuous [1, 5]: 1 and 5 untouched, new 2026-09-20 cycle added as 6
    const discCycles = afterRun1.filter((c) => c.bookId === 'book-discontinuous')
    assert.deepEqual(discCycles.map((c) => c.cycleNumber), [1, 5, 6])

    // Null dateStarted: stays null (never fabricated)
    const nullStartCycle = afterRun1.find((c) => c.bookId === 'book-null-start')!
    assert.equal(nullStartCycle.startedAt, null)
    assert.equal(nullStartCycle.finishedAt, '2025-08-12')

    // Existing review preserved intact alongside new backfilled cycle
    const revCycles = afterRun1.filter((c) => c.bookId === 'book-existing-review')
    assert.equal(revCycles.length, 2)
    assert.equal(revCycles.find((c) => c.id === 'rev-1')?.personalReview, 'Original reflection 1')
  })
})
