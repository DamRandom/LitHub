import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'
process.env.STORAGE_PROVIDER = 'local'

import { __resetMockDb } from './mocks/prisma-mock'
import { __clearTestCookies, __getTestCookie, __setTestCookie } from './mocks/next-headers'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { AUTH_COOKIE_NAME } from '../src/lib/auth-jwt'
import { extractPrivateKeyFromUrl, getStorageProvider } from '../src/lib/storage'

import { POST as registerPOST } from '../src/app/api/auth/register/route'
import { POST as booksPOST } from '../src/app/api/books/route'
import { GET as bookByIdGET } from '../src/app/api/books/[id]/route'
import { GET as quotesGET, POST as quotesPOST } from '../src/app/api/quotes/route'
import { PUT as quoteByIdPUT, DELETE as quoteByIdDELETE } from '../src/app/api/quotes/[id]/route'
import { POST as quoteUploadPOST } from '../src/app/api/quotes/upload/route'

const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
])

function jsonReq(url: string, method: string, body: unknown, ip = '10.0.19.1'): Request {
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
        edad: 29,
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

function makeImageFormData(filename: string, bytes: Buffer, mime: string): FormData {
  const fd = new FormData()
  fd.append('file', new File([new Uint8Array(bytes)], filename, { type: mime }))
  return fd
}

describe('HTTP Runtime Integration: Quotes Visual Notes, Image Storage, Atomic ReadCount & Cleanup', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('uploads safe images, rejects SVG/base64, increments/resets readCount atomically, enforces ownership, and cleans up files', async () => {
    const tokenA = await registerUser('quoteOwnerA', 'PasswordQ123!', '10.0.19.1')
    const tokenB = await registerUser('quoteUserB', 'PasswordQ456!', '10.0.19.2')

    // Unauthenticated upload rejected
    actAs(null)
    const unauthUpload = await quoteUploadPOST(
      new Request('http://localhost/api/quotes/upload', {
        method: 'POST',
        body: makeImageFormData('note.png', VALID_PNG_BYTES, 'image/png'),
      })
    )
    assert.equal(unauthUpload.status, 401)

    // User A creates a book
    actAs(tokenA)
    const bookRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Piranesi',
        author: 'Susanna Clarke',
        status: 'reading',
      })
    )
    assert.equal(bookRes.status, 201)
    const book = (await bookRes.json()).book

    // Reject SVG payload on upload
    const svgUpload = await quoteUploadPOST(
      new Request('http://localhost/api/quotes/upload', {
        method: 'POST',
        body: makeImageFormData('evil.svg', Buffer.from('<svg onload="alert(1)"/>'), 'image/svg+xml'),
      })
    )
    assert.equal(svgUpload.status, 400)

    // Upload valid PNG image #1
    const uploadRes1 = await quoteUploadPOST(
      new Request('http://localhost/api/quotes/upload', {
        method: 'POST',
        body: makeImageFormData('excerpt1.png', VALID_PNG_BYTES, 'image/png'),
      })
    )
    assert.equal(uploadRes1.status, 201)
    const imageUrl1 = (await uploadRes1.json()).imageUrl as string
    assert.ok(imageUrl1.startsWith('/api/files/quoteOwnerA/quotes/'))

    // Reject base64 data URL directly in POST /api/quotes
    const base64Reject = await quotesPOST(
      jsonReq('http://localhost/api/quotes', 'POST', {
        bookId: book.id,
        text: 'No base64 allowed',
        imageUrl: 'data:image/png;base64,iVBORw0KGgo=',
      })
    )
    assert.equal(base64Reject.status, 400)

    // Create text-only quote (image optional)
    const textOnlyRes = await quotesPOST(
      jsonReq('http://localhost/api/quotes', 'POST', {
        bookId: book.id,
        text: 'The Beauty of the House is immeasurable.',
      })
    )
    assert.equal(textOnlyRes.status, 201)
    const textOnlyQuote = (await textOnlyRes.json()).quote
    assert.equal(textOnlyQuote.imageUrl, '')
    assert.equal(textOnlyQuote.readCount, 0)

    // Create quote with uploaded image #1
    const withImgRes = await quotesPOST(
      jsonReq('http://localhost/api/quotes', 'POST', {
        bookId: book.id,
        text: 'Its Kindness infinite.',
        imageUrl: imageUrl1,
      })
    )
    assert.equal(withImgRes.status, 201)
    const imgQuote = (await withImgRes.json()).quote
    assert.equal(imgQuote.imageUrl, imageUrl1)
    assert.equal(imgQuote.readCount, 0)

    // Atomic increment_read twice
    const inc1 = await quoteByIdPUT(
      jsonReq(`http://localhost/api/quotes/${imgQuote.id}`, 'PUT', { action: 'increment_read' }),
      { params: Promise.resolve({ id: imgQuote.id }) }
    )
    assert.equal(inc1.status, 200)
    assert.equal((await inc1.json()).quote.readCount, 1)

    const inc2 = await quoteByIdPUT(
      jsonReq(`http://localhost/api/quotes/${imgQuote.id}`, 'PUT', { action: 'increment_read' }),
      { params: Promise.resolve({ id: imgQuote.id }) }
    )
    assert.equal(inc2.status, 200)
    const afterInc2 = (await inc2.json()).quote
    assert.equal(afterInc2.readCount, 2)
    assert.equal(afterInc2.text, 'Its Kindness infinite.')
    assert.equal(afterInc2.imageUrl, imageUrl1)

    // Reset read count preserves text & imageUrl
    const resetRes = await quoteByIdPUT(
      jsonReq(`http://localhost/api/quotes/${imgQuote.id}`, 'PUT', { action: 'reset_read' }),
      { params: Promise.resolve({ id: imgQuote.id }) }
    )
    assert.equal(resetRes.status, 200)
    const afterReset = (await resetRes.json()).quote
    assert.equal(afterReset.readCount, 0)
    assert.equal(afterReset.text, 'Its Kindness infinite.')
    assert.equal(afterReset.imageUrl, imageUrl1)

    // Ownership isolation: User B cannot mutate, increment, reset, or delete User A's quote
    actAs(tokenB)
    assert.equal(
      (await quoteByIdPUT(jsonReq('http://localhost', 'PUT', { action: 'increment_read' }), { params: Promise.resolve({ id: imgQuote.id }) })).status,
      404
    )
    assert.equal(
      (await quoteByIdDELETE(new Request('http://localhost'), { params: Promise.resolve({ id: imgQuote.id }) })).status,
      404
    )

    // User A replaces image #1 with image #2 -> image #1 is deleted from storage
    actAs(tokenA)
    const uploadRes2 = await quoteUploadPOST(
      new Request('http://localhost/api/quotes/upload', {
        method: 'POST',
        body: makeImageFormData('excerpt2.png', VALID_PNG_BYTES, 'image/png'),
      })
    )
    assert.equal(uploadRes2.status, 201)
    const imageUrl2 = (await uploadRes2.json()).imageUrl as string

    const editRes = await quoteByIdPUT(
      jsonReq(`http://localhost/api/quotes/${imgQuote.id}`, 'PUT', {
        text: 'Updated passage text',
        imageUrl: imageUrl2,
      }),
      { params: Promise.resolve({ id: imgQuote.id }) }
    )
    assert.equal(editRes.status, 200)

    const provider = getStorageProvider()
    const key1 = extractPrivateKeyFromUrl(imageUrl1)
    const key2 = extractPrivateKeyFromUrl(imageUrl2)
    assert.ok(key1 && key2)
    assert.equal(await provider.get(key1), null)
    assert.ok(await provider.get(key2))

    // Deleting quote deletes image #2 from storage without affecting the book
    const delRes = await quoteByIdDELETE(new Request('http://localhost'), {
      params: Promise.resolve({ id: imgQuote.id }),
    })
    assert.equal(delRes.status, 200)
    assert.equal(await provider.get(key2), null)

    const bookStillThere = await bookByIdGET(new Request(`http://localhost/api/books/${book.id}`), {
      params: Promise.resolve({ id: book.id }),
    })
    assert.equal(bookStillThere.status, 200)

    const remainingQuotes = (await (await quotesGET()).json()).quotes
    assert.equal(remainingQuotes.length, 1)
    assert.equal(remainingQuotes[0].id, textOnlyQuote.id)
  })
})

describe('Quotes UI Redesign Contracts', () => {
  it('removes search and All/Favorites filter controls and exposes Mark as Read, Copy, and 3-dot menu', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src/components/Quotes.tsx'), 'utf8')
    assert.equal(src.includes('Search quotes or books'), false)
    assert.equal(src.includes("setFilter('favorites')"), false)
    assert.equal(src.includes('markQuoteAsRead'), true)
    assert.equal(src.includes('resetQuoteReadCount'), true)
    assert.equal(src.includes('navigator.clipboard'), true)
    assert.equal(src.includes('Edit quote'), true)
    assert.equal(src.includes('Reset read count'), true)
    assert.equal(src.includes('Delete quote'), true)
  })
})
