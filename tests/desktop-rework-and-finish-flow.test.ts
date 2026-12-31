import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'

import { hasRealBookRating, validateFinishBookInput } from '../src/lib/finish-book'
import { buildStatusTransitionUpdates } from '../src/lib/reading-list'
import { __resetMockDb } from './mocks/prisma-mock'
import { __clearTestCookies } from './mocks/next-headers'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { createTestUserAndSignIn } from './helpers/auth-test-helper'
import { POST as booksPOST } from '../src/app/api/books/route'
import { GET as bookByIdGET, PUT as bookByIdPUT } from '../src/app/api/books/[id]/route'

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

const ROOT = process.cwd()

describe('Desktop Rework & Book Completion Flow', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  describe('Finish book validation & real rating helpers', () => {
    it('accepts a valid completion date and 1-5 integer rating', () => {
      const res = validateFinishBookInput({
        dateFinished: '2026-06-15',
        rating: 4,
        dateStarted: '2026-06-01',
        todayKey: '2026-06-20',
      })
      assert.equal(res.valid, true)
      if (res.valid) {
        assert.equal(res.dateFinished, '2026-06-15')
        assert.equal(res.rating, 4)
      }
    })

    it('rejects missing, zero, or out-of-range ratings (never auto-assigns 5)', () => {
      for (const badRating of [null, 0, -1, 6, 3.5]) {
        const res = validateFinishBookInput({
          dateFinished: '2026-06-15',
          rating: badRating as number | null,
          todayKey: '2026-06-20',
        })
        assert.equal(res.valid, false)
        if (!res.valid) {
          assert.equal(res.field, 'rating')
        }
      }
    })

    it('rejects future completion dates and dates earlier than dateStarted', () => {
      const futureRes = validateFinishBookInput({
        dateFinished: '2026-06-25',
        rating: 5,
        todayKey: '2026-06-20',
      })
      assert.equal(futureRes.valid, false)
      if (!futureRes.valid) assert.equal(futureRes.field, 'dateFinished')

      const beforeStartRes = validateFinishBookInput({
        dateFinished: '2026-05-30',
        rating: 4,
        dateStarted: '2026-06-01',
        todayKey: '2026-06-20',
      })
      assert.equal(beforeStartRes.valid, false)
      if (!beforeStartRes.valid) assert.equal(beforeStartRes.field, 'dateFinished')
    })

    it('hasRealBookRating returns false for unrated values (0, null, undefined) and true for 1..5', () => {
      assert.equal(hasRealBookRating(0), false)
      assert.equal(hasRealBookRating(null), false)
      assert.equal(hasRealBookRating(undefined), false)
      assert.equal(hasRealBookRating(6), false)
      for (const r of [1, 2, 3, 4, 5]) {
        assert.equal(hasRealBookRating(r), true)
      }
    })
  })

  describe('API persistence for finishing, editing rating, clearing rating, and status rollback', () => {
    it('persists dateFinished + rating when finishing, allows editing and clearing rating, and keeps consistent state on status change', async () => {
      await createTestUserAndSignIn('desktop_reader', 'StrongPass#1234', '10.0.21.2')

      // 1. Create a reading book (starts unrated: rating = 0)
      const createRes = await booksPOST(
        jsonReq('http://localhost/api/books', 'POST', {
          title: 'The Left Hand of Darkness',
          author: 'Ursula K. Le Guin',
          status: 'reading',
          dateStarted: '2026-03-01',
        })
      )
      assert.equal(createRes.status, 201)
      const created = await createRes.json()
      const bookId = created.book.id as string
      assert.equal(created.book.rating, 0)

      // 2. Finish book with explicit dateFinished and rating = 4
      const finishUpdates = {
        ...buildStatusTransitionUpdates(created.book, 'finished'),
        dateFinished: '2026-03-14',
        rating: 4,
      }
      const finishRes = await bookByIdPUT(
        jsonReq(`http://localhost/api/books/${bookId}`, 'PUT', finishUpdates),
        { params: Promise.resolve({ id: bookId }) }
      )
      assert.equal(finishRes.status, 200)
      const finishedBody = await finishRes.json()
      assert.equal(finishedBody.book.status, 'finished')
      assert.equal(finishedBody.book.dateFinished, '2026-03-14')
      assert.equal(finishedBody.book.rating, 4)

      // 3. Edit rating from 4 to 5 and update dateFinished
      const editRatingRes = await bookByIdPUT(
        jsonReq(`http://localhost/api/books/${bookId}`, 'PUT', {
          rating: 5,
          dateFinished: '2026-03-15',
        }),
        { params: Promise.resolve({ id: bookId }) }
      )
      assert.equal(editRatingRes.status, 200)
      const editedBody = await editRatingRes.json()
      assert.equal(editedBody.book.rating, 5)
      assert.equal(editedBody.book.dateFinished, '2026-03-15')

      // 4. Clear rating back to 0 (unrated)
      const clearRatingRes = await bookByIdPUT(
        jsonReq(`http://localhost/api/books/${bookId}`, 'PUT', {
          rating: 0,
        }),
        { params: Promise.resolve({ id: bookId }) }
      )
      assert.equal(clearRatingRes.status, 200)
      const clearedBody = await clearRatingRes.json()
      assert.equal(clearedBody.book.rating, 0)

      // 5. Transition back from finished to reading clears dateFinished cleanly
      const reopenRes = await bookByIdPUT(
        jsonReq(`http://localhost/api/books/${bookId}`, 'PUT', {
          status: 'reading',
          dateFinished: null,
        }),
        { params: Promise.resolve({ id: bookId }) }
      )
      assert.equal(reopenRes.status, 200)

      const fetchedRes = await bookByIdGET(new Request(`http://localhost/api/books/${bookId}`), {
        params: Promise.resolve({ id: bookId }),
      })
      const fetchedBody = await fetchedRes.json()
      assert.equal(fetchedBody.book.status, 'reading')
      assert.equal(fetchedBody.book.dateFinished, null)
      assert.equal(fetchedBody.book.rating, 0)
    })
  })

  describe('Desktop UI visual consistency & mobile preservation checks', () => {
    it('ContinueReading desktop removes Reading now badge, pulsing green dot, EPUB pill, and uses Continue reading while preserving mobile', () => {
      const source = fs.readFileSync(path.join(ROOT, 'src/components/ContinueReading.tsx'), 'utf8')
      assert.equal(source.includes('Reading now'), false)
      assert.equal(source.includes('bg-emerald-500 animate-pulse'), false)
      assert.equal(source.includes("featuredBook.format.toUpperCase()"), false)
      assert.equal(source.includes('Start reading'), false)
      assert.equal(source.includes('Continue reading'), true)
      // Mobile hero preserved intact
      assert.equal(source.includes('md:hidden'), true)
    })

    it('FinishedBooks desktop removes green Finished badge, CheckCircle2 heading box, and guards stars with hasRealBookRating while preserving mobile', () => {
      const source = fs.readFileSync(path.join(ROOT, 'src/components/FinishedBooks.tsx'), 'utf8')
      assert.equal(source.includes('bg-emerald-500/15 text-emerald-800'), false)
      assert.equal(source.includes('CheckCircle2'), false)
      assert.equal(source.includes('hasRealBookRating(book.rating)'), true)
      // Mobile horizontal shelf preserved intact
      assert.equal(source.includes('MOBILE (< md): Horizontal editorial shelf'), true)
    })

    it('BookDetailModal wires FinishBookModal on transition to finished with cancel safety and includes rating editor in Edit Book', () => {
      const source = fs.readFileSync(path.join(ROOT, 'src/components/BookDetailModal.tsx'), 'utf8')
      assert.equal(source.includes("import FinishBookModal from './FinishBookModal'"), true)
      assert.equal(source.includes("if (status === 'finished')"), true)
      assert.equal(source.includes('setShowFinishModal(true)'), true)
      assert.equal(source.includes('handleConfirmFinish'), true)
      assert.equal(source.includes('handleCancelFinish'), true)
      assert.equal(source.includes('Clear rating'), true)
      // Mobile editorial header preserved intact
      assert.equal(source.includes('MOBILE EDITORIAL HEADER (< md)'), true)
    })

    it('Dashboard adds desktop vertical spacing between Streak/Loans grid and TabsSection without altering mobile', () => {
      const source = fs.readFileSync(path.join(ROOT, 'src/app/dashboard/page.tsx'), 'utf8')
      assert.equal(source.includes('md:mb-10'), true)
    })
  })
})
