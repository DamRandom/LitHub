import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'

import { __resetMockDb, prisma } from './mocks/prisma-mock'
import { __clearTestCookies, __setTestCookie } from './mocks/next-headers'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { AUTH_COOKIE_NAME } from '../src/lib/auth-jwt'
import { createTestUserAndSignIn } from './helpers/auth-test-helper'

import { S3PrivateStorageProvider } from '../src/lib/storage/s3-provider'
import {
  enforceRemoteBookRetention,
  MAX_REMOTE_PERSONAL_BOOK_FILES,
  selectRemoteBookFilesToEvict,
} from '../src/lib/storage/book-retention'
import { getStorageProvider } from '../src/lib/storage'
import { POST as presignPOST } from '../src/app/api/upload/presign/route'
import { POST as confirmPOST } from '../src/app/api/upload/confirm/route'
import { POST as extractPOST } from '../src/app/api/upload/extract/route'
import { GET as filesGET } from '../src/app/api/files/[...key]/route'
import { POST as booksPOST } from '../src/app/api/books/route'
import { PUT as bookPUT, DELETE as bookDELETE } from '../src/app/api/books/[id]/route'
import { POST as resetPOST } from '../src/app/api/account/reset/route'

function actAs(token: string | null) {
  __clearTestCookies()
  if (token) __setTestCookie(AUTH_COOKIE_NAME, token)
}

describe('Phase 7.4 Prep — Cloudflare R2 SigV4 Presigned URLs, Upload/Confirm & Remote 2+2 Retention', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('1. S3PrivateStorageProvider generates valid short-lived SigV4 presigned GET & PUT URLs for Cloudflare R2 (region=auto)', async () => {
    const s3 = new S3PrivateStorageProvider({
      endpoint: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com',
      bucket: 'lithub-storage',
      region: 'auto',
      accessKeyId: 'test_access_key_id_1234567890ab',
      secretAccessKey: 'test_secret_access_key_0123456789abcdef0123456789abcdef0123456789',
    })

    const getSigned = await s3.getPresignedGetUrl('alice/books/1700-abc-book.epub', 60)
    assert.equal(getSigned.expiresInSeconds, 60)
    assert.ok(getSigned.url.startsWith('https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/lithub-storage/alice/books/1700-abc-book.epub?'))
    assert.ok(getSigned.url.includes('X-Amz-Algorithm=AWS4-HMAC-SHA256'))
    assert.ok(getSigned.url.includes('X-Amz-Expires=60'))
    assert.ok(getSigned.url.includes('X-Amz-Signature='))
    assert.ok(getSigned.url.includes('%2Fauto%2Fs3%2Faws4_request'))

    // TTL clamping: requesting 9999s is strictly clamped to 300s max
    const clampedGet = await s3.getPresignedGetUrl('alice/books/1700-abc-book.epub', 9999)
    assert.equal(clampedGet.expiresInSeconds, 300)

    const putSigned = await s3.getPresignedPutUrl(
      'alice/books/1700-abc-book.epub',
      'application/epub+zip',
      12_500_000,
      120
    )
    assert.equal(putSigned.expiresInSeconds, 120)
    assert.equal(putSigned.requiredHeaders['content-type'], 'application/epub+zip')
    assert.equal('content-length' in putSigned.requiredHeaders, false, 'Must not sign browser-forbidden Content-Length header')
    assert.ok(putSigned.url.includes('X-Amz-SignedHeaders=content-type%3Bhost'))
    assert.equal(putSigned.url.includes('content-length'), false)
  })

  it('2. POST /api/upload/presign & /confirm enforce auth (401), extension allowlist (400), size limit (413), ownership (403), and existence (404)', async () => {
    // Unauthenticated -> 401
    const unauth = await presignPOST(
      new Request('http://localhost/api/upload/presign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: 'books', filename: 'novel.epub', sizeBytes: 1024 }),
      })
    )
    assert.equal(unauth.status, 401)

    const aliceToken = await createTestUserAndSignIn('alice74', 'StrongPass123!', '10.0.74.1', {
      seedDefaults: false,
    })
    const bobToken = await createTestUserAndSignIn('bob74', 'StrongPass123!', '10.0.74.2', {
      seedDefaults: false,
    })

    actAs(aliceToken)

    // Disallowed file type (.svg / .exe) -> 400
    const badExt = await presignPOST(
      new Request('http://localhost/api/upload/presign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: 'covers', filename: 'xss.svg', sizeBytes: 512 }),
      })
    )
    assert.equal(badExt.status, 400)

    // Oversized file (100 MB book) -> 413
    const tooBig = await presignPOST(
      new Request('http://localhost/api/upload/presign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: 'books', filename: 'huge.epub', sizeBytes: 100 * 1024 * 1024 }),
      })
    )
    assert.equal(tooBig.status, 413)

    // Valid presign (local provider -> direct mode, server-controlled namespace)
    const okPresign = await presignPOST(
      new Request('http://localhost/api/upload/presign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: 'books', filename: '../../evil.epub', sizeBytes: 2048 }),
      })
    )
    assert.equal(okPresign.status, 200)
    const pData = await okPresign.json()
    assert.equal(pData.success, true)
    assert.ok((pData.key as string).startsWith('alice74/books/'))
    assert.equal((pData.key as string).includes('..'), false)

    // Confirming non-existent object -> 404
    const missingConfirm = await confirmPOST(
      new Request('http://localhost/api/upload/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: pData.key }),
      })
    )
    assert.equal(missingConfirm.status, 404)

    // Bob trying to confirm Alice's key -> 403
    actAs(bobToken)
    const crossConfirm = await confirmPOST(
      new Request('http://localhost/api/upload/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: pData.key }),
      })
    )
    assert.equal(crossConfirm.status, 403)
  })

  it('3. Remote 2+2 active book retention evicts oldest personal binary ONLY while preserving default books, covers, notes, quotes, and sessions', async () => {
    assert.equal(MAX_REMOTE_PERSONAL_BOOK_FILES, 2)

    const token = await createTestUserAndSignIn('alice_ret', 'StrongPass123!', '10.0.74.3', {
      seedDefaults: true, // creates 2 default books with defaultBookKey
    })
    actAs(token)

    const provider = getStorageProvider()
    const key1 = 'alice_ret/books/1700000000001-aaaaaa-book1.epub'
    const key2 = 'alice_ret/books/1700000000002-bbbbbb-book2.epub'
    const key3 = 'alice_ret/books/1700000000003-cccccc-book3.epub'
    const cover1 = 'alice_ret/covers/1700000000001-dddddd-cover1.jpg'

    await provider.put(key1, Buffer.from([0x50, 0x4b, 0x03, 0x04, 1]), 'application/epub+zip')
    await provider.put(key2, Buffer.from([0x50, 0x4b, 0x03, 0x04, 2]), 'application/epub+zip')
    await provider.put(key3, Buffer.from([0x50, 0x4b, 0x03, 0x04, 3]), 'application/epub+zip')
    await provider.put(cover1, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]), 'image/jpeg')

    const b1 = await prisma.book.create({
      data: {
        usuario: 'alice_ret',
        title: 'Oldest Personal Book',
        author: 'A',
        format: 'epub',
        status: 'reading',
        progress: 45,
        fileUrl: `/api/files/${key1}`,
        coverImage: `/api/files/${cover1}`,
        lastOpenedAt: new Date('2026-12-01T10:00:00.000Z'),
      },
    })
    await prisma.note.create({
      data: { usuario: 'alice_ret', bookId: b1.id, content: 'Preserved note on evicted book' },
    })
    await prisma.quote.create({
      data: { usuario: 'alice_ret', bookId: b1.id, text: 'Preserved quote on evicted book' },
    })
    await prisma.readingSession.create({
      data: { usuario: 'alice_ret', bookId: b1.id, date: '2026-12-01', durationSeconds: 600, durationMinutes: 10, pagesRead: 12 },
    })

    const b2 = await prisma.book.create({
      data: {
        usuario: 'alice_ret',
        title: 'Second Recent Book',
        author: 'B',
        format: 'epub',
        status: 'reading',
        fileUrl: `/api/files/${key2}`,
        lastOpenedAt: new Date('2026-12-15T10:00:00.000Z'),
      },
    })

    // Creating a 3rd personal book with a binary triggers retention: b1 binary evicted, b2 & b3 kept!
    const b3Res = await booksPOST(
      new Request('http://localhost/api/books', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Newest Book',
          author: 'C',
          format: 'epub',
          status: 'reading',
          fileUrl: `/api/files/${key3}`,
        }),
      })
    )
    assert.equal(b3Res.status, 201)

    // b1 binary deleted from storage & fileUrl cleared, BUT record, cover, notes, quotes, sessions preserved!
    assert.equal(await provider.head(key1), null)
    assert.notEqual(await provider.head(key2), null)
    assert.notEqual(await provider.head(key3), null)
    assert.notEqual(await provider.head(cover1), null) // Cover MUST NOT be evicted!

    const b1After = await prisma.book.findFirst({ where: { id: b1.id, usuario: 'alice_ret' } })
    assert.ok(b1After)
    assert.equal(b1After.fileUrl, '')
    assert.equal(b1After.progress, 45)
    assert.equal(b1After.coverImage, `/api/files/${cover1}`)
    assert.equal((await prisma.note.findMany({ where: { bookId: b1.id } })).length, 1)
    assert.equal((await prisma.quote.findMany({ where: { bookId: b1.id } })).length, 1)
    assert.equal((await prisma.readingSession.findMany({ where: { bookId: b1.id } })).length, 1)

    // Both default books MUST still be completely untouched
    const defaults = (await prisma.book.findMany({ where: { usuario: 'alice_ret', deletedAt: null } })).filter(
      (b) => Boolean(b.defaultBookKey)
    )
    assert.equal(defaults.length, 2)

    // Pure selector verification: never selects default books
    const evictList = selectRemoteBookFilesToEvict(
      [
        { id: 'def1', defaultBookKey: 'default:blood-and-moonlight', fileUrl: '/catalog/defaults/blood-and-moonlight.epub' },
        { id: String(b2.id), defaultBookKey: null, fileUrl: `/api/files/${key2}`, lastOpenedAt: new Date('2026-12-15T10:00:00.000Z') },
      ],
      null,
      2
    )
    assert.equal(evictList.length, 0)

    // Cleanup remaining test files & verify Factory Reset cleans up private files too
    const resetRes = await resetPOST(
      new Request('http://localhost/api/account/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: 'StrongPass123!', confirmReset: true }),
      })
    )
    assert.equal(resetRes.status, 200)
    assert.equal(await provider.head(key2), null)
    assert.equal(await provider.head(key3), null)
    assert.equal(await provider.head(cover1), null)
  })

  it('4. Deleting a book or replacing a cover removes old private files cleanly and GET /api/files returns 404 after deletion', async () => {
    const token = await createTestUserAndSignIn('alice_del', 'StrongPass123!', '10.0.74.4', {
      seedDefaults: false,
    })
    actAs(token)

    const provider = getStorageProvider()
    const oldCoverKey = 'alice_del/covers/1700000000001-111111-old.jpg'
    const newCoverKey = 'alice_del/covers/1700000000002-222222-new.jpg'
    const bookKey = 'alice_del/books/1700000000001-333333-my.epub'

    await provider.put(oldCoverKey, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]), 'image/jpeg')
    await provider.put(newCoverKey, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 2]), 'image/jpeg')
    await provider.put(bookKey, Buffer.from([0x50, 0x4b, 0x03, 0x04, 1]), 'application/epub+zip')

    const book = await prisma.book.create({
      data: {
        usuario: 'alice_del',
        title: 'Replace Cover Book',
        author: 'Author',
        format: 'epub',
        status: 'reading',
        coverImage: `/api/files/${oldCoverKey}`,
        fileUrl: `/api/files/${bookKey}`,
      },
    })

    // Replace cover via PUT /api/books/[id] -> oldCoverKey deleted, newCoverKey kept
    const bookIdStr = String(book.id)
    const putRes = await bookPUT(
      new Request(`http://localhost/api/books/${bookIdStr}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ coverImage: `/api/files/${newCoverKey}` }),
      }),
      { params: Promise.resolve({ id: bookIdStr }) }
    )
    assert.equal(putRes.status, 200)
    assert.equal(await provider.head(oldCoverKey), null)
    assert.notEqual(await provider.head(newCoverKey), null)

    // Delete book -> both newCoverKey and bookKey deleted, GET /api/files returns 404
    const delRes = await bookDELETE(
      new Request(`http://localhost/api/books/${bookIdStr}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: bookIdStr }) }
    )
    assert.equal(delRes.status, 200)
    assert.equal(await provider.head(newCoverKey), null)
    assert.equal(await provider.head(bookKey), null)

    const afterDelGet = await filesGET(new Request('http://localhost/api/files'), {
      params: Promise.resolve({ key: bookKey.split('/') }),
    })
    assert.equal(afterDelGet.status, 404)

    // Also verify enforceRemoteBookRetention is safe with 0 books
    const emptyRet = await enforceRemoteBookRetention(
      prisma as unknown as Parameters<typeof enforceRemoteBookRetention>[0],
      'alice_del'
    )
    assert.deepEqual(emptyRet.evictedBookIds, [])
  })

  it('5. POST /api/upload/extract JSON { key } mode supports >4.5MB R2 books safely while blocking cross-user extraction and spoofed magic bytes', async () => {
    const aliceToken = await createTestUserAndSignIn('alice_ext', 'StrongPass123!', '10.0.74.5', {
      seedDefaults: false,
    })
    const bobToken = await createTestUserAndSignIn('bob_ext', 'StrongPass123!', '10.0.74.6', {
      seedDefaults: false,
    })

    const provider = getStorageProvider()
    const validKey = 'alice_ext/books/1700000000001-abcdef-sample_book.pdf'
    const spoofedKey = 'alice_ext/books/1700000000002-abcdef-spoofed.epub'

    // Minimal valid PDF header bytes + spoofed HTML pretending to be EPUB
    await provider.put(validKey, Buffer.from('%PDF-1.4\n%test'), 'application/pdf')
    await provider.put(spoofedKey, Buffer.from('<html>not an epub</html>'), 'application/epub+zip')

    try {
      // Unauthenticated -> 401
      actAs(null)
      const unauthRes = await extractPOST(
        new Request('http://localhost/api/upload/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: validKey }),
        })
      )
      assert.equal(unauthRes.status, 401)

      // Bob cannot extract metadata from Alice's uploaded book -> 403
      actAs(bobToken)
      const crossRes = await extractPOST(
        new Request('http://localhost/api/upload/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: validKey }),
        })
      )
      assert.equal(crossRes.status, 403)

      // Alice extracting a non-book key (cover) -> 400
      actAs(aliceToken)
      const wrongCat = await extractPOST(
        new Request('http://localhost/api/upload/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: 'alice_ext/covers/1700-abc-c.jpg' }),
        })
      )
      assert.equal(wrongCat.status, 400)

      // Alice extracting spoofed magic bytes -> 400 AND spoofed object deleted from storage
      const spoofRes = await extractPOST(
        new Request('http://localhost/api/upload/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: spoofedKey }),
        })
      )
      assert.equal(spoofRes.status, 400)
      assert.equal(await provider.head(spoofedKey), null)

      // Alice extracting her valid uploaded book -> 200 with metadata & fileUrl
      const okRes = await extractPOST(
        new Request('http://localhost/api/upload/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: validKey, originalFilename: 'Author Name - Sample Book.pdf' }),
        })
      )
      assert.equal(okRes.status, 200)
      const okData = await okRes.json()
      assert.equal(okData.success, true)
      assert.equal(okData.fileUrl, `/api/files/${validKey}`)
      assert.equal(okData.format, 'pdf')
    } finally {
      await provider.delete(validKey)
      await provider.delete(spoofedKey)
    }
  })
})
