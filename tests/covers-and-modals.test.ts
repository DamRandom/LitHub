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
import { POST as coverUploadPOST } from '../src/app/api/covers/upload/route'
import { POST as booksPOST, GET as booksGET } from '../src/app/api/books/route'
import { PUT as bookPUT } from '../src/app/api/books/[id]/route'
import { GET as filesGET } from '../src/app/api/files/[...key]/route'
import { detectSafeCoverImage, isSafeUrl } from '../src/lib/validation'
import type { Book } from '../src/lib/store'

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01])
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
const WEBP_BYTES = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56])
const HEIC_BYTES = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0x00])
const SVG_BYTES = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8')

function actAs(token: string | null) {
  __clearTestCookies()
  if (token) __setTestCookie(AUTH_COOKIE_NAME, token)
}

function makeUploadRequest(bytes: Buffer, filename: string, mime: string): Request {
  const form = new FormData()
  form.append('file', new File([new Uint8Array(bytes)], filename, { type: mime }))
  return new Request('http://localhost/api/covers/upload', {
    method: 'POST',
    body: form,
  })
}

function jsonReq(url: string, method: string, body: unknown, ip = '10.0.16.1'): Request {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-real-ip': ip },
    body: JSON.stringify(body),
  })
}

describe('Cover Uploads, Book Cover Editing & Reusable Modal Scroll Lock', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('detects JPEG, PNG, WebP, and HEIC magic bytes while strictly rejecting SVG and blob: URLs', () => {
    assert.equal(detectSafeCoverImage(JPEG_BYTES)?.ext, 'jpg')
    assert.equal(detectSafeCoverImage(PNG_BYTES)?.ext, 'png')
    assert.equal(detectSafeCoverImage(WEBP_BYTES)?.ext, 'webp')
    assert.equal(detectSafeCoverImage(HEIC_BYTES)?.ext, 'heic')
    assert.equal(detectSafeCoverImage(SVG_BYTES), null)

    // Temporary blob: preview URLs must never be accepted as persisted cover URLs
    assert.equal(isSafeUrl('blob:https://lithub.app/1234-5678'), false)
    assert.equal(isSafeUrl('/api/files/userA/covers/123-cover.jpg'), true)
  })

  it('uploads JPEG/PNG/WebP/HEIC covers via FormData, blocks SVG & unauth, and supports safe cover replacement', async () => {
    // 1. Unauthenticated upload rejected
    const unauthRes = await coverUploadPOST(makeUploadRequest(JPEG_BYTES, 'photo.jpg', 'image/jpeg'))
    assert.equal(unauthRes.status, 401)

    const tokenA = await createTestUserAndSignIn('coverOwnerA', 'StrongPass1234!', '10.0.16.2')
    const tokenB = await createTestUserAndSignIn('coverUserB', 'StrongPass1234!', '10.0.16.3')
    actAs(tokenA)

    // 2. Reject SVG disguised as .jpg
    const svgRes = await coverUploadPOST(makeUploadRequest(SVG_BYTES, 'evil.jpg', 'image/jpeg'))
    assert.equal(svgRes.status, 400)

    // 3. Upload valid JPEG, PNG, WebP, HEIC
    const jpegRes = await coverUploadPOST(makeUploadRequest(JPEG_BYTES, 'android-photo.jpg', 'image/jpeg'))
    assert.equal(jpegRes.status, 201)
    const jpegBody = await jpegRes.json()
    assert.ok(jpegBody.coverImage.startsWith('/api/files/coverOwnerA/covers/'))

    const pngRes = await coverUploadPOST(makeUploadRequest(PNG_BYTES, 'cover.png', 'image/png'))
    assert.equal(pngRes.status, 201)
    const pngBody = await pngRes.json()

    const webpRes = await coverUploadPOST(makeUploadRequest(WEBP_BYTES, 'cover.webp', 'image/webp'))
    assert.equal(webpRes.status, 201)

    const heicRes = await coverUploadPOST(makeUploadRequest(HEIC_BYTES, 'IMG_001.heic', 'image/heic'))
    assert.equal(heicRes.status, 201)

    // 4. Reject temporary blob: URL on POST /api/books
    const blobBookRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Bad Blob Cover',
        author: 'Tester',
        coverImage: 'blob:http://localhost:3000/abc-123',
      })
    )
    assert.equal(blobBookRes.status, 400)

    // 5. Create book with uploaded JPEG cover and verify persistence & private file access
    const createRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Custom Cover Book',
        author: 'Jane Doe',
        status: 'reading',
        progress: 40,
        coverImage: jpegBody.coverImage,
      })
    )
    assert.equal(createRes.status, 201)
    const createdBook = (await createRes.json()).book as Book
    assert.equal(createdBook.coverImage, jpegBody.coverImage)

    // Owner can fetch private cover; User B cannot
    const keySegments = jpegBody.coverImage.replace('/api/files/', '').split('/')
    const ownerFetch = await filesGET(new Request('http://localhost'), {
      params: Promise.resolve({ key: keySegments }),
    })
    assert.equal(ownerFetch.status, 200)

    actAs(tokenB)
    const intruderFetch = await filesGET(new Request('http://localhost'), {
      params: Promise.resolve({ key: keySegments }),
    })
    assert.equal(intruderFetch.status, 403)

    // 6. Edit book WITHOUT changing cover -> preserves existing cover and progress
    actAs(tokenA)
    const editTitleRes = await bookPUT(
      jsonReq(`http://localhost/api/books/${createdBook.id}`, 'PUT', {
        title: 'Custom Cover Book (Edited)',
      }),
      { params: Promise.resolve({ id: createdBook.id }) }
    )
    assert.equal(editTitleRes.status, 200)
    const editedTitle = (await editTitleRes.json()).book as Book
    assert.equal(editedTitle.coverImage, jpegBody.coverImage)
    assert.equal(editedTitle.progress, 40)

    // 7. Edit book WITH new PNG cover -> replaces cover, preserves other fields, removes unreferenced old cover
    const editCoverRes = await bookPUT(
      jsonReq(`http://localhost/api/books/${createdBook.id}`, 'PUT', {
        coverImage: pngBody.coverImage,
      }),
      { params: Promise.resolve({ id: createdBook.id }) }
    )
    assert.equal(editCoverRes.status, 200)
    const editedCover = (await editCoverRes.json()).book as Book
    assert.equal(editedCover.coverImage, pngBody.coverImage)
    assert.equal(editedCover.title, 'Custom Cover Book (Edited)')
    assert.equal(editedCover.progress, 40)

    // Persisted after reload
    const listBooks = (await (await booksGET()).json()).books as Book[]
    assert.equal(listBooks.find((b) => b.id === createdBook.id)?.coverImage, pngBody.coverImage)

    // Old unreferenced JPEG cover was cleaned up from private storage
    const oldFileFetch = await filesGET(new Request('http://localhost'), {
      params: Promise.resolve({ key: keySegments }),
    })
    assert.equal(oldFileFetch.status, 404)
  })

  it('verifies reusable scroll-lock hook and cover editing integration across modals', () => {
    const hookSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/lib/use-modal-scroll-lock.ts'),
      'utf8'
    )
    assert.equal(hookSrc.includes('activeLockCount'), true)
    assert.equal(hookSrc.includes("body.style.position = 'fixed'"), true)
    assert.equal(hookSrc.includes("overscrollBehavior = 'none'"), true)
    assert.equal(hookSrc.includes('window.scrollTo'), true)
    assert.equal(hookSrc.includes("e.key === 'Escape'"), true)

    for (const rel of [
      'src/components/AddBookModal.tsx',
      'src/components/BookDetailModal.tsx',
      'src/components/BooksToReadLater.tsx',
      'src/components/LoanRecordsSection.tsx',
      'src/app/settings/page.tsx',
    ]) {
      const src = fs.readFileSync(path.join(process.cwd(), rel), 'utf8')
      assert.equal(src.includes('useModalScrollLock'), true, `${rel} should use useModalScrollLock`)
    }

    const addSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/AddBookModal.tsx'), 'utf8')
    assert.equal(addSrc.includes('uploadBookCoverFile'), true)
    assert.equal(addSrc.includes('overscroll-contain'), true)

    const detailSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/BookDetailModal.tsx'), 'utf8')
    assert.equal(detailSrc.includes('uploadBookCoverFile'), true)
    assert.equal(detailSrc.includes('id="edit-book-cover"'), true)
    assert.equal(detailSrc.includes('overscroll-contain'), true)
  })
})
