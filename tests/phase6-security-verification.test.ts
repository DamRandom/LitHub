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
import { POST as booksPOST } from '../src/app/api/books/route'
import { PUT as bookPUT, DELETE as bookDELETE } from '../src/app/api/books/[id]/route'
import { GET as filesGET } from '../src/app/api/files/[...key]/route'
import { loadBookBinaryWithCache } from '../src/lib/offline/epub-cache'
import { clearLocalPersonalData } from '../src/lib/local-reset'

const JPEG_A = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01])
const JPEG_B = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x02, 0x02, 0x03])

function actAs(token: string | null) {
  __clearTestCookies()
  if (token) __setTestCookie(AUTH_COOKIE_NAME, token)
}

function jsonReq(url: string, method: string, body: unknown, ip = '10.0.18.1'): Request {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-real-ip': ip },
    body: JSON.stringify(body),
  })
}

describe('Phase 6.3 Security Review: File Invalidation, Deduplication & Cache Isolation', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('returns 404 (never 304) for deleted files even with matching If-None-Match ETag, and never serves stale cover after replacement', async () => {
    const token = await createTestUserAndSignIn('invalUser', 'StrongPass1234!', '10.0.18.2')
    actAs(token)

    // Upload cover 1
    const form1 = new FormData()
    form1.append('file', new File([new Uint8Array(JPEG_A)], 'cover.jpg', { type: 'image/jpeg' }))
    const up1 = await coverUploadPOST(
      new Request('http://localhost/api/covers/upload', { method: 'POST', body: form1 })
    )
    const { coverImage: url1 } = await up1.json()
    const seg1 = (url1 as string).replace('/api/files/', '').split('/')

    // Fetch cover 1 -> 200 + ETag
    const get1 = await filesGET(new Request('http://localhost/api/files'), {
      params: Promise.resolve({ key: seg1 }),
    })
    assert.equal(get1.status, 200)
    const etag1 = get1.headers.get('etag')!
    assert.ok(etag1)

    // Matching ETag while file exists -> 304 Not Modified
    const get1Cached = await filesGET(
      new Request('http://localhost/api/files', { headers: { 'if-none-match': etag1 } }),
      { params: Promise.resolve({ key: seg1 }) }
    )
    assert.equal(get1Cached.status, 304)

    // Create book with cover 1, then replace with cover 2
    const bookRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Cover Lifecycle',
        author: 'Tester',
        coverImage: url1,
      })
    )
    const book = (await bookRes.json()).book

    const form2 = new FormData()
    form2.append('file', new File([new Uint8Array(JPEG_B)], 'cover.jpg', { type: 'image/jpeg' }))
    const up2 = await coverUploadPOST(
      new Request('http://localhost/api/covers/upload', { method: 'POST', body: form2 })
    )
    const { coverImage: url2 } = await up2.json()
    assert.notEqual(url1, url2, 'Replaced cover must receive a brand-new versioned URL')

    const putRes = await bookPUT(
      jsonReq(`http://localhost/api/books/${book.id}`, 'PUT', { coverImage: url2 }),
      { params: Promise.resolve({ id: book.id }) }
    )
    assert.equal(putRes.status, 200)

    // Cover 1 was deleted -> conditional request with old ETag MUST return 404, NEVER 304
    const get1AfterDelete = await filesGET(
      new Request('http://localhost/api/files', { headers: { 'if-none-match': etag1 } }),
      { params: Promise.resolve({ key: seg1 }) }
    )
    assert.equal(get1AfterDelete.status, 404)

    // Delete book -> cover 2 also deleted and returns 404 even with its ETag
    const seg2 = (url2 as string).replace('/api/files/', '').split('/')
    const get2 = await filesGET(new Request('http://localhost/api/files'), {
      params: Promise.resolve({ key: seg2 }),
    })
    const etag2 = get2.headers.get('etag')!
    await bookDELETE(new Request('http://localhost'), { params: Promise.resolve({ id: book.id }) })
    const get2AfterDelete = await filesGET(
      new Request('http://localhost/api/files', { headers: { 'if-none-match': etag2 } }),
      { params: Promise.resolve({ key: seg2 }) }
    )
    assert.equal(get2AfterDelete.status, 404)
  })

  it('deduplicates concurrent simultaneous EPUB downloads into a single network request and rejects truncated downloads', async () => {
    const origFetch = globalThis.fetch
    let fetchCalls = 0
    const payload = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8])

    globalThis.fetch = (async () => {
      fetchCalls += 1
      await new Promise((r) => setTimeout(r, 35))
      return new Response(payload, {
        status: 200,
        headers: {
          'content-type': 'application/epub+zip',
          'content-length': String(payload.byteLength),
        },
      })
    }) as typeof fetch

    try {
      // Two simultaneous calls for the same EPUB -> MUST share 1 single network request
      const [r1, r2] = await Promise.all([
        loadBookBinaryWithCache({
          bookId: 'concurrent-book',
          fileUrl: '/api/files/u1/books/test.epub',
          usuario: 'u1',
        }),
        loadBookBinaryWithCache({
          bookId: 'concurrent-book',
          fileUrl: '/api/files/u1/books/test.epub',
          usuario: 'u1',
        }),
      ])

      assert.equal(fetchCalls, 1)
      assert.equal(r1.buffer.byteLength, payload.byteLength)
      assert.equal(r2.buffer.byteLength, payload.byteLength)

      // Truncated download (Content-Length mismatch) MUST reject and never be treated as valid
      globalThis.fetch = (async () => {
        return new Response(new Uint8Array([0x50, 0x4b]), {
          status: 200,
          headers: {
            'content-type': 'application/epub+zip',
            'content-length': '9999',
          },
        })
      }) as typeof fetch

      await assert.rejects(
        () =>
          loadBookBinaryWithCache({
            bookId: 'truncated-book',
            fileUrl: '/api/files/u1/books/broken.epub',
            usuario: 'u1',
          }),
        /Incomplete download/
      )
    } finally {
      globalThis.fetch = origFetch
    }
  })

  it('clears lithub-pages-v1 Cache Storage and personal localStorage keys on logout/reset while preserving static & catalog caches', async () => {
    const deletedCaches: string[] = []
    const origWindow = (globalThis as Record<string, unknown>).window
    const origCaches = (globalThis as Record<string, unknown>).caches
    const origLocalStorage = (globalThis as Record<string, unknown>).localStorage

    const store = new Map<string, string>([
      ['lithub_offline_user_v1', '{"usuario":"userA"}'],
      ['epub_cfi_book1', 'epubcfi(/6/2)'],
      ['lithub_tts_rate', '1.2'],
      ['lithub_pwa_install_dismissed', 'true'],
    ])

    const mockLS = {
      get length() {
        return store.size
      },
      key(i: number) {
        return Array.from(store.keys())[i] ?? null
      },
      getItem(k: string) {
        return store.get(k) ?? null
      },
      removeItem(k: string) {
        store.delete(k)
      },
    }

    ;(globalThis as Record<string, unknown>).window = {}
    ;(globalThis as Record<string, unknown>).localStorage = mockLS
    ;(globalThis as Record<string, unknown>).caches = {
      async delete(name: string) {
        deletedCaches.push(name)
        return true
      },
    }

    try {
      await clearLocalPersonalData('userA')
      assert.equal(store.has('lithub_offline_user_v1'), false)
      assert.equal(store.has('epub_cfi_book1'), false)
      assert.equal(store.has('lithub_tts_rate'), false)
      assert.equal(store.has('lithub_pwa_install_dismissed'), true, 'Global UI preference preserved')
      assert.deepEqual(deletedCaches, ['lithub-pages-v1', 'lithub-rsc-v1'])
    } finally {
      ;(globalThis as Record<string, unknown>).window = origWindow
      ;(globalThis as Record<string, unknown>).caches = origCaches
      ;(globalThis as Record<string, unknown>).localStorage = origLocalStorage
    }

    // Verify SW refuses to cache responses with Set-Cookie, no-store, or private
    const sw = fs.readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8')
    assert.equal(sw.includes("response.headers.has('set-cookie')"), true)
    assert.equal(sw.includes("cc.includes('no-store')"), true)
    assert.equal(sw.includes("cc.includes('private')"), true)
  })
})
