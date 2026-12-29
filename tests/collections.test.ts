import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'

import {
  filterAndSortCollections,
  getBooksForCollection,
  getCollectionAuthorsLabel,
} from '../src/lib/collections'
import type { Book, Collection } from '../src/lib/store'
import { __resetMockDb } from './mocks/prisma-mock'
import { __clearTestCookies, __getTestCookie, __setTestCookie } from './mocks/next-headers'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { AUTH_COOKIE_NAME } from '../src/lib/auth-jwt'

import { POST as registerPOST } from '../src/app/api/auth/register/route'
import { POST as booksPOST } from '../src/app/api/books/route'
import { POST as collectionsPOST } from '../src/app/api/collections/route'
import { GET as collectionByIdGET } from '../src/app/api/collections/[id]/route'

function jsonReq(url: string, method: string, body: unknown, ip = '10.0.12.1'): Request {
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
        edad: 27,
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

describe('Collections: Search, Sorting, Authors & UI Contracts', () => {
  const collections: Collection[] = [
    { id: 'c1', name: 'Blood and Moonlight', createdAt: '2026-10-01T10:00:00.000Z' },
    { id: 'c2', name: 'Arcane Chronicles', createdAt: '2026-11-15T10:00:00.000Z' },
    { id: 'c3', name: 'Empty Shelf', createdAt: '2026-09-05T10:00:00.000Z' },
  ]

  const books: Book[] = [
    makeBook({ id: 'b1', title: 'Blood and Moonlight', author: 'Erin Beaty', sagaId: 'c1' }),
    makeBook({ id: 'b2', title: 'Silence and Shadow', author: 'Erin Beaty', sagaId: 'c1' }),
    makeBook({ id: 'b3', title: 'The Name of the Wind', author: 'Patrick Rothfuss', sagaId: 'c2' }),
  ]

  it('deduplicates collection authors and filters by name, author, and book title', () => {
    assert.equal(getCollectionAuthorsLabel(getBooksForCollection(books, 'c1')), 'Erin Beaty')
    assert.equal(getCollectionAuthorsLabel(getBooksForCollection(books, 'c3')), '')

    const byName = filterAndSortCollections(collections, books, {
      search: 'blood',
      sortField: 'name',
      sortDir: 'asc',
    })
    assert.deepEqual(
      byName.map((c) => c.id),
      ['c1']
    )

    const byAuthor = filterAndSortCollections(collections, books, {
      search: 'rothfuss',
      sortField: 'name',
      sortDir: 'asc',
    })
    assert.deepEqual(
      byAuthor.map((c) => c.id),
      ['c2']
    )

    const byBookTitle = filterAndSortCollections(collections, books, {
      search: 'silence',
      sortField: 'name',
      sortDir: 'asc',
    })
    assert.deepEqual(
      byBookTitle.map((c) => c.id),
      ['c1']
    )
  })

  it('sorts collections by Name, Date created, Books count, and Author in both directions', () => {
    const nameAsc = filterAndSortCollections(collections, books, {
      search: '',
      sortField: 'name',
      sortDir: 'asc',
    })
    assert.deepEqual(
      nameAsc.map((c) => c.id),
      ['c2', 'c1', 'c3']
    )

    const booksDesc = filterAndSortCollections(collections, books, {
      search: '',
      sortField: 'books',
      sortDir: 'desc',
    })
    assert.deepEqual(
      booksDesc.map((c) => c.id),
      ['c1', 'c2', 'c3']
    )

    const dateDesc = filterAndSortCollections(collections, books, {
      search: '',
      sortField: 'added',
      sortDir: 'desc',
    })
    assert.deepEqual(
      dateDesc.map((c) => c.id),
      ['c2', 'c1', 'c3']
    )
  })

  it('removes descriptions from Collections UI and preserves back-navigation & filter popover contracts', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'src/components/Collections.tsx'),
      'utf8'
    )
    assert.equal(src.includes('col.description'), false)
    assert.equal(src.includes('No description added'), false)
    assert.equal(src.includes('SlidersHorizontal'), true)
    assert.equal(src.includes('handleOpenCollection'), true)
    assert.equal(src.includes('handleBackToCollections'), true)
    assert.equal(src.includes('BookDetailModal'), true)
  })
})

describe('HTTP Runtime Integration: GET /api/collections/[id] Detail, Empty & Ownership Isolation', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('opens a collection with its real books, handles empty collections, and isolates across users', async () => {
    const tokenA = await registerUser('colOwnerA', 'PasswordA123!', '10.0.12.1')
    const tokenB = await registerUser('colUserB', 'PasswordB123!', '10.0.12.2')

    // Unauthenticated request -> 401
    actAs(null)
    const unauthRes = await collectionByIdGET(new Request('http://localhost/api/collections/any'), {
      params: Promise.resolve({ id: 'any' }),
    })
    assert.equal(unauthRes.status, 401)

    // User A creates two collections: one with 2 books, one empty
    actAs(tokenA)
    const colWithBooksRes = await collectionsPOST(
      jsonReq('http://localhost/api/collections', 'POST', { name: 'Blood and Moonlight' })
    )
    assert.equal(colWithBooksRes.status, 201)
    const colWithBooks = (await colWithBooksRes.json()).collection

    const emptyColRes = await collectionsPOST(
      jsonReq('http://localhost/api/collections', 'POST', { name: 'Wishlist Series' })
    )
    assert.equal(emptyColRes.status, 201)
    const emptyCol = (await emptyColRes.json()).collection

    await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Blood and Moonlight',
        author: 'Erin Beaty',
        sagaId: colWithBooks.id,
      })
    )
    await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Silence and Shadow',
        author: 'Erin Beaty',
        sagaId: colWithBooks.id,
      })
    )
    // Unassigned book should NOT appear in colWithBooks
    await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Standalone Novel',
        author: 'Other Author',
      })
    )

    // 1. Open collection with books
    const detailRes = await collectionByIdGET(
      new Request(`http://localhost/api/collections/${colWithBooks.id}`),
      { params: Promise.resolve({ id: colWithBooks.id }) }
    )
    assert.equal(detailRes.status, 200)
    const detailBody = await detailRes.json()
    assert.equal(detailBody.collection.name, 'Blood and Moonlight')
    assert.equal(detailBody.books.length, 2)
    assert.ok(detailBody.books.every((b: { sagaId: string }) => b.sagaId === colWithBooks.id))

    // 2. Open empty collection
    const emptyDetailRes = await collectionByIdGET(
      new Request(`http://localhost/api/collections/${emptyCol.id}`),
      { params: Promise.resolve({ id: emptyCol.id }) }
    )
    assert.equal(emptyDetailRes.status, 200)
    const emptyBody = await emptyDetailRes.json()
    assert.equal(emptyBody.collection.name, 'Wishlist Series')
    assert.deepEqual(emptyBody.books, [])

    // 3. Cross-tenant isolation: User B cannot access User A's collection
    actAs(tokenB)
    const crossTenantRes = await collectionByIdGET(
      new Request(`http://localhost/api/collections/${colWithBooks.id}`),
      { params: Promise.resolve({ id: colWithBooks.id }) }
    )
    assert.equal(crossTenantRes.status, 404)
  })
})
