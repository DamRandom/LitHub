import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'

import {
  getBooksForCollection,
  getCollectionCoverImage,
} from '../src/lib/collections'
import type { Book } from '../src/lib/store'
import { __resetMockDb } from './mocks/prisma-mock'
import { __clearTestCookies } from './mocks/next-headers'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { createTestUserAndSignIn } from './helpers/auth-test-helper'
import { POST as collectionsPOST } from '../src/app/api/collections/route'
import { POST as booksPOST } from '../src/app/api/books/route'
import { PUT as bookByIdPUT, DELETE as bookByIdDELETE } from '../src/app/api/books/[id]/route'
import { GET as libraryGET } from '../src/app/api/library/route'

const ROOT = process.cwd()

type SeriesBook = Book & { createdAt?: string; seriesOrder?: number | null }

function makeBook(overrides: Partial<SeriesBook>): SeriesBook {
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

function jsonReq(url: string, method: string, body: unknown, ip = '10.0.22.1'): Request {
  return new Request(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-real-ip': ip,
    },
    body: JSON.stringify(body),
  })
}

describe('Bug Fix: Duplicate React Keys & Series Cover Synchronization', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  describe('1. React key uniqueness in BookDetailModal', () => {
    it('keeps FinishBookModal outside AnimatePresence and assigns a stable key to the modal backdrop', () => {
      const src = fs.readFileSync(path.join(ROOT, 'src/components/BookDetailModal.tsx'), 'utf8')
      const animateStart = src.indexOf('<AnimatePresence>')
      const animateEnd = src.indexOf('</AnimatePresence>')
      const finishModalIdx = src.indexOf('<FinishBookModal')

      assert.ok(animateStart !== -1 && animateEnd !== -1, 'AnimatePresence block should exist')
      assert.ok(finishModalIdx > animateEnd, 'FinishBookModal must be rendered outside AnimatePresence')

      const insideAnimatePresence = src.slice(animateStart, animateEnd)
      assert.equal(insideAnimatePresence.includes('key="book-detail-backdrop"'), true)
      assert.equal(insideAnimatePresence.includes('<FinishBookModal'), false)
      assert.equal(src.includes('key={cycle.id || `cycle-${cycle.cycleNumber}`}'), true)
    })
  })

  describe('2. Dynamic series cover derivation & synchronization', () => {
    it('selects the latest added book cover deterministically and updates on cover edit, new book added, move, and deletion', () => {
      const b1 = makeBook({
        id: 'b1',
        title: 'Blood and Moonlight',
        sagaId: 'series-1',
        coverImage: '/catalog/defaults/blood-and-moonlight.jpg',
        createdAt: '2026-01-01T10:00:00.000Z',
      })
      const b2 = makeBook({
        id: 'b2',
        title: 'Silence and Shadow',
        sagaId: 'series-1',
        coverImage: '/catalog/defaults/silence-and-shadow.jpg',
        createdAt: '2026-01-02T10:00:00.000Z',
      })

      // Regardless of input array order, deterministic selection picks the latest added book (b2)
      let books: SeriesBook[] = [b1, b2]
      assert.equal(getCollectionCoverImage(books, 'series-1'), '/catalog/defaults/silence-and-shadow.jpg')
      assert.equal(getCollectionCoverImage([b2, b1], 'series-1'), '/catalog/defaults/silence-and-shadow.jpg')

      // 1) Updating the latest book's cover immediately updates the series cover
      const newPrivateCover = '/api/files/testuser/covers/new-cover-123.jpg'
      books = books.map((b) => (b.id === 'b2' ? { ...b, coverImage: newPrivateCover } : b))
      assert.equal(getCollectionCoverImage(books, 'series-1'), newPrivateCover)

      // 2) Adding a newer book with a cover switches the series cover to the newly added book
      const b3 = makeBook({
        id: 'b3',
        title: 'Third Volume',
        sagaId: 'series-1',
        coverImage: '/api/files/testuser/covers/book-3.jpg',
        createdAt: '2026-01-03T10:00:00.000Z',
      })
      books = [...books, b3]
      assert.equal(getCollectionCoverImage(books, 'series-1'), '/api/files/testuser/covers/book-3.jpg')

      // 3) Moving the latest book (b3) to another series updates BOTH series
      books = books.map((b) => (b.id === 'b3' ? { ...b, sagaId: 'series-2' } : b))
      assert.equal(getCollectionCoverImage(books, 'series-1'), newPrivateCover)
      assert.equal(getCollectionCoverImage(books, 'series-2'), '/api/files/testuser/covers/book-3.jpg')

      // 4) Deleting the latest book (b2) falls back to the previous latest book (b1)
      books = books.filter((b) => b.id !== 'b2')
      assert.equal(getCollectionCoverImage(books, 'series-1'), '/catalog/defaults/blood-and-moonlight.jpg')

      // 5) Deleting the last remaining book clears the series cover to null
      books = books.filter((b) => b.id !== 'b1')
      assert.equal(getCollectionCoverImage(books, 'series-1'), null)
      assert.deepEqual(getBooksForCollection(books, 'series-1'), [])
    })

    it('Collections.tsx uses getCollectionCoverImage and native <img> so private /api/files covers load with auth cookies', () => {
      const src = fs.readFileSync(path.join(ROOT, 'src/components/Collections.tsx'), 'utf8')
      assert.equal(src.includes('getCollectionCoverImage(books, col.id)'), true)
      assert.equal(src.includes("import Image from 'next/image'"), false)
      assert.equal(src.includes('<Image'), false)
    })

    it('persists updated book cover in PostgreSQL so GET /api/library derives the updated series cover after reload', async () => {
      await createTestUserAndSignIn('series_cover_user', 'StrongPass#1234', '10.0.22.2')

      const colRes = await collectionsPOST(
        jsonReq('http://localhost/api/collections', 'POST', { name: 'Chronicles' })
      )
      assert.equal(colRes.status, 201)
      const colId = (await colRes.json()).collection.id as string

      const book1Res = await booksPOST(
        jsonReq('http://localhost/api/books', 'POST', {
          title: 'Book One',
          author: 'Author A',
          sagaId: colId,
          coverImage: '/catalog/defaults/blood-and-moonlight.jpg',
        })
      )
      assert.equal(book1Res.status, 201)

      // Ensure a strictly newer createdAt timestamp for Book Two
      await new Promise((resolve) => setTimeout(resolve, 10))

      const book2Res = await booksPOST(
        jsonReq('http://localhost/api/books', 'POST', {
          title: 'Book Two',
          author: 'Author A',
          sagaId: colId,
          coverImage: '/catalog/defaults/silence-and-shadow.jpg',
        })
      )
      assert.equal(book2Res.status, 201)
      const book2Id = (await book2Res.json()).book.id as string

      // Update the latest added book (Book Two)'s cover to a new private owned cover URL
      const updatedCover = '/api/files/series_cover_user/covers/custom-cover.jpg'
      const putRes = await bookByIdPUT(
        jsonReq(`http://localhost/api/books/${book2Id}`, 'PUT', { coverImage: updatedCover }),
        { params: Promise.resolve({ id: book2Id }) }
      )
      assert.equal(putRes.status, 200)

      // Reload library via GET /api/library and confirm derived series cover reflects the latest book's new cover
      const libRes1 = await libraryGET()
      assert.equal(libRes1.status, 200)
      const lib1 = await libRes1.json()
      assert.equal(getCollectionCoverImage(lib1.books, colId), updatedCover)

      // Delete the latest book (Book Two) and confirm series cover falls back cleanly to Book One's cover
      const delRes = await bookByIdDELETE(
        new Request(`http://localhost/api/books/${book2Id}`, { method: 'DELETE' }),
        { params: Promise.resolve({ id: book2Id }) }
      )
      assert.equal(delRes.status, 200)

      const libRes2 = await libraryGET()
      const lib2 = await libRes2.json()
      assert.equal(
        getCollectionCoverImage(lib2.books, colId),
        '/catalog/defaults/blood-and-moonlight.jpg'
      )
    })
  })

  describe('3. Private book cover rendering consistency across all views', () => {
    it('renders book covers with native <img> (never next/image) in ContinueReading, BooksToReadLater, FinishedBooks, Collections, Quotes, BookDetailModal, and StatusBookListPage', () => {
      const coverComponents = [
        'src/components/ContinueReading.tsx',
        'src/components/BooksToReadLater.tsx',
        'src/components/FinishedBooks.tsx',
        'src/components/Collections.tsx',
        'src/components/Quotes.tsx',
        'src/components/BookDetailModal.tsx',
        'src/components/StatusBookListPage.tsx',
      ]

      for (const relPath of coverComponents) {
        const src = fs.readFileSync(path.join(ROOT, relPath), 'utf8')
        assert.equal(
          src.includes("from 'next/image'"),
          false,
          `${relPath} must not import next/image for private authenticated book covers`
        )
        assert.equal(
          /<Image[\s>]/.test(src),
          false,
          `${relPath} must not render <Image> for private authenticated book covers`
        )
        assert.equal(
          src.includes('<img'),
          true,
          `${relPath} should render book covers via native <img>`
        )
        assert.equal(
          src.includes('object-cover'),
          true,
          `${relPath} should preserve object-cover aspect fitting`
        )
      }
    })
  })
})
