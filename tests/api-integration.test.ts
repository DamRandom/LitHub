import { describe, it, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import path from 'node:path'

// Ensure isolated test harness is active before importing route handlers
process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'
process.env.STORAGE_PROVIDER = 'local'

import { __resetMockDb } from './mocks/prisma-mock'
import { __clearTestCookies, __getTestCookie, __setTestCookie } from './mocks/next-headers'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { AUTH_COOKIE_NAME } from '../src/lib/auth-jwt'

import { POST as registerPOST } from '../src/app/api/auth/register/route'
import { POST as loginPOST } from '../src/app/api/auth/login/route'
import { POST as logoutPOST } from '../src/app/api/auth/logout/route'
import { GET as meGET } from '../src/app/api/auth/me/route'
import { PUT as profilePUT } from '../src/app/api/auth/profile/route'
import { GET as booksGET, POST as booksPOST } from '../src/app/api/books/route'
import { GET as bookByIdGET, PUT as bookByIdPUT, DELETE as bookByIdDELETE } from '../src/app/api/books/[id]/route'
import { POST as bookCompletePOST } from '../src/app/api/books/[id]/complete/route'
import { POST as collectionsPOST } from '../src/app/api/collections/route'
import { PUT as collectionByIdPUT, DELETE as collectionByIdDELETE } from '../src/app/api/collections/[id]/route'
import { POST as notesPOST } from '../src/app/api/notes/route'
import { PUT as noteByIdPUT, DELETE as noteByIdDELETE } from '../src/app/api/notes/[id]/route'
import { POST as quotesPOST } from '../src/app/api/quotes/route'
import { PUT as quoteByIdPUT, DELETE as quoteByIdDELETE } from '../src/app/api/quotes/[id]/route'
import { GET as sessionsGET, POST as sessionsPOST } from '../src/app/api/sessions/route'
import { PUT as sessionByIdPUT, DELETE as sessionByIdDELETE } from '../src/app/api/sessions/[id]/route'
import { POST as uploadPOST } from '../src/app/api/upload/route'
import { GET as filesGET } from '../src/app/api/files/[...key]/route'

function jsonReq(url: string, method: string, body?: unknown, ip = '10.0.0.1'): Request {
  return new Request(url, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-vercel-forwarded-for': ip,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
}

async function registerUser(usuario: string, password: string, ip = '10.0.0.1') {
  __clearTestCookies()
  const res = await registerPOST(
    jsonReq(
      'http://localhost/api/auth/register',
      'POST',
      { usuario, nombre: usuario, apellido: 'Tester', password, edad: 25, sexo: 'Male' },
      ip
    )
  )
  const token = __getTestCookie(AUTH_COOKIE_NAME) || ''
  return { res, body: await res.json(), token }
}

function actAs(token: string | null) {
  __setTestCookie(AUTH_COOKIE_NAME, token)
}

describe('HTTP Runtime Integration: Auth, Revocation & Password Change', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('enforces 8-char password on register, authenticates login/me, and revokes token on logout', async () => {
    // Weak password rejected
    const weak = await registerUser('alice', 'short1', '10.0.0.10')
    assert.equal(weak.res.status, 400)

    // Valid register
    const reg = await registerUser('alice', 'StrongPass123!', '10.0.0.11')
    assert.equal(reg.res.status, 201)
    assert.ok(reg.token)

    // /api/auth/me works with token
    actAs(reg.token)
    const me1 = await meGET()
    assert.equal(me1.status, 200)

    // Logout revokes token server-side
    const lo = await logoutPOST()
    assert.equal(lo.status, 200)

    // Reusing old token after logout MUST fail with 401
    actAs(reg.token)
    const meAfterLogout = await meGET()
    assert.equal(meAfterLogout.status, 401)

    // Login issues a fresh valid token
    const loginRes = await loginPOST(
      jsonReq('http://localhost/api/auth/login', 'POST', { usuario: 'alice', password: 'StrongPass123!' }, '10.0.0.12')
    )
    assert.equal(loginRes.status, 200)
    const freshToken = __getTestCookie(AUTH_COOKIE_NAME) || ''
    assert.ok(freshToken)

    // Password change requires valid currentPassword and revokes previous token
    actAs(freshToken)
    const badChange = await profilePUT(
      jsonReq('http://localhost/api/auth/profile', 'PUT', {
        currentPassword: 'WrongPassword!',
        password: 'NewStrongPass999!',
      })
    )
    assert.equal(badChange.status, 401)

    const goodChange = await profilePUT(
      jsonReq('http://localhost/api/auth/profile', 'PUT', {
        currentPassword: 'StrongPass123!',
        password: 'NewStrongPass999!',
      })
    )
    assert.equal(goodChange.status, 200)
    const rotatedToken = __getTestCookie(AUTH_COOKIE_NAME) || ''
    assert.notEqual(rotatedToken, freshToken)

    // Old token before password change is rejected
    actAs(freshToken)
    assert.equal((await meGET()).status, 401)

    // New rotated token works
    actAs(rotatedToken)
    assert.equal((await meGET()).status, 200)

    // Profile avatar rejects SVG XSS payloads (400) and persists genuine PNG data URLs
    const svgAvatarRes = await profilePUT(
      jsonReq('http://localhost/api/auth/profile', 'PUT', {
        avatar: 'data:image/svg+xml;base64,PHN2Zy8+',
      })
    )
    assert.equal(svgAvatarRes.status, 400)

    const validPngB64 = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]).toString('base64')
    const validAvatarDataUrl = `data:image/png;base64,${validPngB64}`
    const goodAvatarRes = await profilePUT(
      jsonReq('http://localhost/api/auth/profile', 'PUT', {
        avatar: validAvatarDataUrl,
      })
    )
    assert.equal(goodAvatarRes.status, 200)
    const meWithAvatar = await (await meGET()).json()
    assert.equal(meWithAvatar.user.avatar, validAvatarDataUrl)
  })
})

describe('HTTP Runtime Integration: Cross-Tenant IDOR Isolation (User A vs User B)', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('blocks User A from accessing or mutating User B books, collections, notes, and quotes', async () => {
    const userA = await registerUser('userA', 'PasswordA123!', '10.0.1.1')
    const userB = await registerUser('userB', 'PasswordB123!', '10.0.1.2')

    // User B creates a collection, book, note, and quote
    actAs(userB.token)
    const colBRes = await collectionsPOST(
      jsonReq('http://localhost/api/collections', 'POST', { name: 'B Private Collection' })
    )
    assert.equal(colBRes.status, 201)
    const colB = (await colBRes.json()).collection

    const bookBRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', { title: 'B Secret Book', author: 'Author B', sagaId: colB.id })
    )
    assert.equal(bookBRes.status, 201)
    const bookB = (await bookBRes.json()).book

    const noteBRes = await notesPOST(
      jsonReq('http://localhost/api/notes', 'POST', { bookId: bookB.id, text: 'B private note', page: 5 })
    )
    assert.equal(noteBRes.status, 201)
    const noteB = (await noteBRes.json()).note

    const quoteBRes = await quotesPOST(
      jsonReq('http://localhost/api/quotes', 'POST', { bookId: bookB.id, text: 'B private quote', page: 10 })
    )
    assert.equal(quoteBRes.status, 201)
    const quoteB = (await quoteBRes.json()).quote

    // Switch to User A and attempt IDOR attacks on all resources
    actAs(userA.token)

    // Books IDOR
    assert.equal((await bookByIdGET(new Request('http://localhost'), { params: Promise.resolve({ id: bookB.id }) })).status, 404)
    assert.equal((await bookByIdPUT(jsonReq('http://localhost', 'PUT', { title: 'Hacked' }), { params: Promise.resolve({ id: bookB.id }) })).status, 404)
    assert.equal((await bookByIdDELETE(new Request('http://localhost'), { params: Promise.resolve({ id: bookB.id }) })).status, 404)

    // Attaching User B's collection sagaId to User A's book -> 403
    const crossColBook = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', { title: 'A Book', author: 'A', sagaId: colB.id })
    )
    assert.equal(crossColBook.status, 403)

    // Collections IDOR
    assert.equal((await collectionByIdPUT(jsonReq('http://localhost', 'PUT', { name: 'Hijacked' }), { params: Promise.resolve({ id: colB.id }) })).status, 404)
    assert.equal((await collectionByIdDELETE(new Request('http://localhost'), { params: Promise.resolve({ id: colB.id }) })).status, 404)

    // Notes IDOR (create into B's book -> 403; edit/delete B's note -> 404)
    assert.equal((await notesPOST(jsonReq('http://localhost/api/notes', 'POST', { bookId: bookB.id, text: 'Injected note' }))).status, 403)
    assert.equal((await noteByIdPUT(jsonReq('http://localhost', 'PUT', { text: 'Edited by A' }), { params: Promise.resolve({ id: noteB.id }) })).status, 404)
    assert.equal((await noteByIdDELETE(new Request('http://localhost'), { params: Promise.resolve({ id: noteB.id }) })).status, 404)

    // Quotes IDOR (create into B's book -> 403; edit/delete B's quote -> 404)
    assert.equal((await quotesPOST(jsonReq('http://localhost/api/quotes', 'POST', { bookId: bookB.id, text: 'Injected quote' }))).status, 403)
    assert.equal((await quoteByIdPUT(jsonReq('http://localhost', 'PUT', { text: 'Edited by A' }), { params: Promise.resolve({ id: quoteB.id }) })).status, 404)
    assert.equal((await quoteByIdDELETE(new Request('http://localhost'), { params: Promise.resolve({ id: quoteB.id }) })).status, 404)

    // User A's GET /api/books never includes User B's book
    const booksARes = await booksGET()
    const booksA = (await booksARes.json()).books as Array<{ id: string }>
    assert.equal(booksA.some((b) => b.id === bookB.id), false)
  })
})

describe('HTTP Runtime Integration: Sessions CRUD, Ownership & Non-Destructive Completion', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('persists sessions with ownership isolation and preserves all data on book completion', async () => {
    const userA = await registerUser('readerA', 'PasswordA123!', '10.0.2.1')
    const userB = await registerUser('readerB', 'PasswordB123!', '10.0.2.2')

    actAs(userA.token)
    const bookRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', { title: 'Dune', author: 'Frank Herbert', pages: 600 })
    )
    const book = (await bookRes.json()).book

    // Create note, quote, and reading session
    await notesPOST(jsonReq('http://localhost/api/notes', 'POST', { bookId: book.id, text: 'Spice melange' }))
    await quotesPOST(jsonReq('http://localhost/api/quotes', 'POST', { bookId: book.id, text: 'Fear is the mind-killer.' }))

    const sessCreate = await sessionsPOST(
      jsonReq('http://localhost/api/sessions', 'POST', {
        bookId: book.id,
        date: '2026-12-26',
        seconds: 1200,
        pagesRead: 35,
        startedAt: '2026-12-26T10:00:00.000Z',
        endedAt: '2026-12-26T10:20:00.000Z',
      })
    )
    assert.equal(sessCreate.status, 201)
    const session = (await sessCreate.json()).session
    assert.equal(session.minutes, 20)
    assert.equal(session.seconds, 1200)

    // User B cannot create session for User A's book or mutate User A's session
    actAs(userB.token)
    assert.equal((await sessionsPOST(jsonReq('http://localhost/api/sessions', 'POST', { bookId: book.id, minutes: 10 }))).status, 403)
    assert.equal((await sessionByIdPUT(jsonReq('http://localhost', 'PUT', { minutes: 99 }), { params: Promise.resolve({ id: session.id }) })).status, 404)
    assert.equal((await sessionByIdDELETE(new Request('http://localhost'), { params: Promise.resolve({ id: session.id }) })).status, 404)

    // Back to User A: update session, persist lastCfi & lastOpenedAt, then complete book
    actAs(userA.token)
    const sessUpdate = await sessionByIdPUT(
      jsonReq('http://localhost', 'PUT', { seconds: 1800, pagesRead: 50 }),
      { params: Promise.resolve({ id: session.id }) }
    )
    assert.equal(sessUpdate.status, 200)
    assert.equal((await sessUpdate.json()).session.minutes, 30)

    const progUpdate = await bookByIdPUT(
      jsonReq('http://localhost', 'PUT', {
        progress: 45,
        lastCfi: 'epubcfi(/6/8!/4/2/1:0)',
        lastOpenedAt: '2026-12-26T11:00:00.000Z',
      }),
      { params: Promise.resolve({ id: book.id }) }
    )
    assert.equal(progUpdate.status, 200)
    const updatedBook = (await progUpdate.json()).book
    assert.equal(updatedBook.lastCfi, 'epubcfi(/6/8!/4/2/1:0)')
    assert.ok(updatedBook.lastOpenedAt)

    // Complete book — MUST NOT delete book, notes, quotes, or sessions
    const completeRes = await bookCompletePOST(
      jsonReq('http://localhost', 'POST', { rating: 5 }),
      { params: Promise.resolve({ id: book.id }) }
    )
    assert.equal(completeRes.status, 200)

    const fetchedAfterComplete = await bookByIdGET(new Request('http://localhost'), {
      params: Promise.resolve({ id: book.id }),
    })
    assert.equal(fetchedAfterComplete.status, 200)
    const fullBook = (await fetchedAfterComplete.json()).book
    assert.equal(fullBook.status, 'finished')
    assert.equal(fullBook.progress, 100)
    assert.equal(fullBook.rating, 5)
    assert.equal(fullBook.notes.length, 1)
    assert.equal(fullBook.quotes.length, 1)
    assert.equal(fullBook.sessions.length, 1)

    // GET /api/sessions recovers session and DELETE removes it cleanly
    const listSess = await sessionsGET(new Request(`http://localhost/api/sessions?bookId=${book.id}`))
    assert.equal(listSess.status, 200)
    assert.equal((await listSess.json()).sessions.length, 1)

    const delSess = await sessionByIdDELETE(new Request('http://localhost'), {
      params: Promise.resolve({ id: session.id }),
    })
    assert.equal(delSess.status, 200)
  })
})

describe('HTTP Runtime Integration: File Uploads & Private File Access Control', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  after(async () => {
    await rm(path.join(process.cwd(), '.lithub-storage', 'fileOwnerB'), { recursive: true, force: true }).catch(() => {})
  })

  it('validates file formats, magic bytes, size limits, and enforces private ownership on /api/files', async () => {
    const userA = await registerUser('fileUserA', 'PasswordA123!', '10.0.3.1')
    const userB = await registerUser('fileOwnerB', 'PasswordB123!', '10.0.3.2')

    actAs(userB.token)

    // 1. Invalid extension rejected (400)
    const badExtForm = new FormData()
    badExtForm.append('file', new File([Buffer.from('<svg></svg>')], 'evil.svg', { type: 'image/svg+xml' }))
    const badExtRes = await uploadPOST(new Request('http://localhost/api/upload', { method: 'POST', body: badExtForm }))
    assert.equal(badExtRes.status, 400)

    // 2. Spoofed .epub with non-ZIP magic bytes rejected (400)
    const spoofForm = new FormData()
    spoofForm.append('file', new File([Buffer.from('<script>alert(1)</script>')], 'fake.epub', { type: 'application/epub+zip' }))
    const spoofRes = await uploadPOST(new Request('http://localhost/api/upload', { method: 'POST', body: spoofForm }))
    assert.equal(spoofRes.status, 400)

    // 2b. Oversized file (>50 MB) rejected with 413 Payload Too Large
    const fakeHugeFile = {
      name: 'huge.epub',
      size: 51 * 1024 * 1024,
      arrayBuffer: async () => new ArrayBuffer(8),
    }
    const oversizedReq = {
      formData: async () => ({
        get: (k: string) => (k === 'file' ? fakeHugeFile : null),
      }),
    } as unknown as Request
    const oversizedRes = await uploadPOST(oversizedReq)
    assert.equal(oversizedRes.status, 413)

    // 3. Valid EPUB (ZIP header) succeeds and returns private /api/files/ URL
    const validEpubBytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00])
    const goodForm = new FormData()
    goodForm.append('file', new File([validEpubBytes], 'private-book.epub', { type: 'application/epub+zip' }))
    const goodRes = await uploadPOST(new Request('http://localhost/api/upload', { method: 'POST', body: goodForm }))
    assert.equal(goodRes.status, 200)
    const { fileUrl } = await goodRes.json()
    assert.match(fileUrl, /^\/api\/files\/fileOwnerB\/books\/.+\.epub$/)
    const keySegments = (fileUrl as string).replace('/api/files/', '').split('/')

    // 4. Owner (User B) can read their own private file (200)
    const ownerGet = await filesGET(new Request('http://localhost'), {
      params: Promise.resolve({ key: keySegments }),
    })
    assert.equal(ownerGet.status, 200)
    assert.equal(ownerGet.headers.get('x-content-type-options'), 'nosniff')

    // 5. User A is BLOCKED with 403 Forbidden
    actAs(userA.token)
    const otherUserGet = await filesGET(new Request('http://localhost'), {
      params: Promise.resolve({ key: keySegments }),
    })
    assert.equal(otherUserGet.status, 403)

    // 6. Unauthenticated request is BLOCKED with 401 Unauthorized
    actAs(null)
    const unauthGet = await filesGET(new Request('http://localhost'), {
      params: Promise.resolve({ key: keySegments }),
    })
    assert.equal(unauthGet.status, 401)
  })
})

describe('HTTP Runtime Integration: Full Book Metadata Editing & Safety', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('updates bibliographic metadata while preserving progress, file, and relations, and enforces validation & ownership', async () => {
    const owner = await registerUser('metaOwner', 'PasswordA123!', '10.0.4.1')
    const attacker = await registerUser('metaAttacker', 'PasswordB123!', '10.0.4.2')

    actAs(owner.token)
    const col1Res = await collectionsPOST(
      jsonReq('http://localhost/api/collections', 'POST', { name: 'Blood and Moonlight' })
    )
    const col1 = (await col1Res.json()).collection

    const bookRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Silence and Shadow',
        author: 'Erin Beaty',
        pages: 464,
        format: 'epub',
        fileUrl: '/api/files/metaOwner/books/sample.epub',
        description: 'Initial synopsis',
        tags: ['fantasy'],
      })
    )
    assert.equal(bookRes.status, 201)
    const book = (await bookRes.json()).book

    // Seed reading progress, lastCfi, note, quote, and session
    await bookByIdPUT(
      jsonReq('http://localhost', 'PUT', {
        status: 'reading',
        progress: 41,
        lastCfi: 'epubcfi(/6/12!/4/2/1:0)',
        dateStarted: '2026-12-26',
      }),
      { params: Promise.resolve({ id: book.id }) }
    )
    await notesPOST(jsonReq('http://localhost/api/notes', 'POST', { bookId: book.id, text: 'Keep this note' }))
    await quotesPOST(jsonReq('http://localhost/api/quotes', 'POST', { bookId: book.id, text: 'Keep this quote' }))
    await sessionsPOST(jsonReq('http://localhost/api/sessions', 'POST', { bookId: book.id, minutes: 25, pagesRead: 20 }))

    // Attacker cannot edit owner's book (404)
    actAs(attacker.token)
    const attackerEdit = await bookByIdPUT(
      jsonReq('http://localhost', 'PUT', { title: 'Tampered Title' }),
      { params: Promise.resolve({ id: book.id }) }
    )
    assert.equal(attackerEdit.status, 404)

    // Attacker creates a collection; owner cannot attach attacker's collection (403)
    const colAttackerRes = await collectionsPOST(
      jsonReq('http://localhost/api/collections', 'POST', { name: 'Attacker Col' })
    )
    const colAttacker = (await colAttackerRes.json()).collection

    actAs(owner.token)
    const foreignColEdit = await bookByIdPUT(
      jsonReq('http://localhost', 'PUT', { sagaId: colAttacker.id }),
      { params: Promise.resolve({ id: book.id }) }
    )
    assert.equal(foreignColEdit.status, 403)

    // Validation rejections: empty title, empty author, invalid pages, invalid dateStarted
    assert.equal(
      (await bookByIdPUT(jsonReq('http://localhost', 'PUT', { title: '   ' }), { params: Promise.resolve({ id: book.id }) })).status,
      400
    )
    assert.equal(
      (await bookByIdPUT(jsonReq('http://localhost', 'PUT', { author: '' }), { params: Promise.resolve({ id: book.id }) })).status,
      400
    )
    assert.equal(
      (await bookByIdPUT(jsonReq('http://localhost', 'PUT', { pages: -10 }), { params: Promise.resolve({ id: book.id }) })).status,
      400
    )
    assert.equal(
      (await bookByIdPUT(jsonReq('http://localhost', 'PUT', { dateStarted: 'not-a-date' }), { params: Promise.resolve({ id: book.id }) })).status,
      400
    )

    // Full valid bibliographic edit (including forged usuario/id which must be ignored)
    const editRes = await bookByIdPUT(
      jsonReq('http://localhost', 'PUT', {
        id: 'forged-id',
        usuario: 'metaAttacker',
        title: 'Silence and Shadow (Revised)',
        author: 'Erin Beaty',
        description: 'Updated synopsis for edition.',
        sagaId: col1.id,
        tags: ['fantasy', 'mystery', 'ya'],
        pages: 480,
        publisher: 'Macmillan',
        isbn: '978-1250000000',
        language: 'en',
        dateStarted: '2026-12-20',
      }),
      { params: Promise.resolve({ id: book.id }) }
    )
    assert.equal(editRes.status, 200)
    const updated = (await editRes.json()).book
    assert.equal(updated.id, book.id)
    assert.equal(updated.usuario, 'metaOwner')
    assert.equal(updated.title, 'Silence and Shadow (Revised)')
    assert.equal(updated.description, 'Updated synopsis for edition.')
    assert.equal(updated.sagaId, col1.id)
    assert.deepEqual(updated.tags, ['fantasy', 'mystery', 'ya'])
    assert.equal(updated.pages, 480)
    assert.equal(updated.publisher, 'Macmillan')
    assert.equal(updated.isbn, '978-1250000000')
    assert.equal(updated.language, 'en')
    assert.equal(updated.dateStarted, '2026-12-20')

    // Verify unmodified fields & relations are preserved via GET /api/books/[id]
    const fetchedRes = await bookByIdGET(new Request('http://localhost'), {
      params: Promise.resolve({ id: book.id }),
    })
    assert.equal(fetchedRes.status, 200)
    const fetched = (await fetchedRes.json()).book
    assert.equal(fetched.format, 'epub')
    assert.equal(fetched.fileUrl, '/api/files/metaOwner/books/sample.epub')
    assert.equal(fetched.progress, 41)
    assert.equal(fetched.lastCfi, 'epubcfi(/6/12!/4/2/1:0)')
    assert.equal(fetched.notes.length, 1)
    assert.equal(fetched.quotes.length, 1)
    assert.equal(fetched.sessions.length, 1)
  })
})
