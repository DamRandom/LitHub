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
import { GET as filesGET, HEAD as filesHEAD } from '../src/app/api/files/[...key]/route'
import { deleteOwnedPrivateFile, getStorageProvider } from '../src/lib/storage'
import {
  computeBufferSha256Hex,
  isCachedBinaryValid,
  selectLruEvictionKeys,
} from '../src/lib/offline/epub-cache'

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01])

function actAs(token: string | null) {
  __clearTestCookies()
  if (token) __setTestCookie(AUTH_COOKIE_NAME, token)
}

describe('Phase 7.3 — Cache, Storage & Bandwidth Optimization', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('1. Validates cached EPUB binaries against corruption, truncation, URL version changes, and SHA-256 mismatch', async () => {
    const sample = new Uint8Array([1, 2, 3, 4, 5, 6]).buffer
    const sha = await computeBufferSha256Hex(sample)
    assert.ok(sha && sha.length === 64)

    const validRec = {
      fileUrl: '/api/files/alice/books/v1.epub',
      sha256: sha,
      sizeBytes: 6,
    }
    assert.equal(isCachedBinaryValid(validRec, '/api/files/alice/books/v1.epub', sha, 6), true)
    // Truncated / 0-byte corruption
    assert.equal(isCachedBinaryValid(validRec, '/api/files/alice/books/v1.epub', sha, 0), false)
    assert.equal(isCachedBinaryValid(validRec, '/api/files/alice/books/v1.epub', sha, 4), false)
    // URL / version invalidation
    assert.equal(isCachedBinaryValid(validRec, '/api/files/alice/books/v2.epub', sha, 6), false)
    // SHA-256 content mismatch
    assert.equal(isCachedBinaryValid(validRec, '/api/files/alice/books/v1.epub', 'deadbeef', 6), false)

    // LRU 2+2 eviction protects active book
    const evict = selectLruEvictionKeys(
      [
        { key: 'u:b1', bookId: 'b1', lastAccessedAt: 10 },
        { key: 'u:b2', bookId: 'b2', lastAccessedAt: 20 },
        { key: 'u:b3', bookId: 'b3', lastAccessedAt: 5 }, // active book must be protected
      ],
      2,
      'b3'
    )
    assert.deepEqual(evict, ['u:b1'])
  })

  it('2. /api/files supports strong/weak ETag 304, Vary: Cookie, Range 206/416, HEAD, ownership 403, and deleted 404', async () => {
    const aliceToken = await createTestUserAndSignIn('alice73', 'StrongPass123!', '10.0.73.1', {
      seedDefaults: false,
    })
    const bobToken = await createTestUserAndSignIn('bob73', 'StrongPass123!', '10.0.73.2', {
      seedDefaults: false,
    })

    actAs(aliceToken)
    const form = new FormData()
    form.append('file', new File([new Uint8Array(JPEG_BYTES)], 'cover.jpg', { type: 'image/jpeg' }))
    const upRes = await coverUploadPOST(
      new Request('http://localhost/api/covers/upload', { method: 'POST', body: form })
    )
    assert.equal(upRes.status, 201)
    const { coverImage } = await upRes.json()
    const segments = (coverImage as string).replace('/api/files/', '').split('/')

    // GET 200 for private cover uses private, no-cache, must-revalidate (mandatory server revalidation, never 1-year immutable)
    const getRes = await filesGET(new Request('http://localhost/api/files'), {
      params: Promise.resolve({ key: segments }),
    })
    assert.equal(getRes.status, 200)
    const etag = getRes.headers.get('etag')!
    assert.ok(etag.startsWith('"'))
    assert.equal(getRes.headers.get('cache-control'), 'private, no-cache, must-revalidate')
    assert.equal(getRes.headers.get('vary'), 'Cookie')
    assert.equal(getRes.headers.get('accept-ranges'), 'bytes')
    assert.equal(getRes.headers.get('content-length'), String(JPEG_BYTES.length))

    // Private EPUB/PDF book binaries use strict `private, no-store` (already managed per-user in IndexedDB)
    const provider = getStorageProvider()
    const epubKey = 'alice73/books/1700000000000-abcdef-private.epub'
    await provider.put(epubKey, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x01]), 'application/epub+zip')
    try {
      const epubRes = await filesGET(new Request('http://localhost/api/files'), {
        params: Promise.resolve({ key: epubKey.split('/') }),
      })
      assert.equal(epubRes.status, 200)
      assert.equal(epubRes.headers.get('cache-control'), 'private, no-store')
    } finally {
      await provider.delete(epubKey)
    }

    // Weak ETag + comma-separated If-None-Match -> 304 Not Modified (0 bytes transferred)
    const weak304 = await filesGET(
      new Request('http://localhost/api/files', {
        headers: { 'if-none-match': `"other", W/${etag}` },
      }),
      { params: Promise.resolve({ key: segments }) }
    )
    assert.equal(weak304.status, 304)
    assert.equal(weak304.headers.get('vary'), 'Cookie')

    // HEAD returns metadata with 0 body bytes
    const headRes = await filesHEAD(new Request('http://localhost/api/files', { method: 'HEAD' }), {
      params: Promise.resolve({ key: segments }),
    })
    assert.equal(headRes.status, 200)
    assert.equal(headRes.headers.get('content-length'), String(JPEG_BYTES.length))
    assert.equal((await headRes.arrayBuffer()).byteLength, 0)

    // Range: bytes=0-3 -> 206 Partial Content
    const rangeRes = await filesGET(
      new Request('http://localhost/api/files', { headers: { range: 'bytes=0-3' } }),
      { params: Promise.resolve({ key: segments }) }
    )
    assert.equal(rangeRes.status, 206)
    assert.equal(rangeRes.headers.get('content-range'), `bytes 0-3/${JPEG_BYTES.length}`)
    assert.equal((await rangeRes.arrayBuffer()).byteLength, 4)

    // Invalid Range -> 416
    const badRange = await filesGET(
      new Request('http://localhost/api/files', { headers: { range: 'bytes=999-1000' } }),
      { params: Promise.resolve({ key: segments }) }
    )
    assert.equal(badRange.status, 416)

    // Cross-user isolation: Bob gets 403 with no-store
    actAs(bobToken)
    const bobRes = await filesGET(new Request('http://localhost/api/files'), {
      params: Promise.resolve({ key: segments }),
    })
    assert.equal(bobRes.status, 403)
    assert.equal(bobRes.headers.get('cache-control'), 'no-store, private')

    // Deleted file returns 404 (never stale 304)
    actAs(aliceToken)
    await deleteOwnedPrivateFile(coverImage, 'alice73')
    const afterDel = await filesGET(
      new Request('http://localhost/api/files', { headers: { 'if-none-match': etag } }),
      { params: Promise.resolve({ key: segments }) }
    )
    assert.equal(afterDel.status, 404)
    assert.equal(afterDel.headers.get('cache-control'), 'no-store, private')
  })

  it('3. Default catalog covers are optimized (< 200 KB, valid JPEG), lazy-loaded, and configured with immutable public cache headers', () => {
    const root = process.cwd()
    for (const file of ['silence-and-shadow.jpg', 'blood-and-moonlight.jpg']) {
      const p = path.join(root, 'public/catalog/defaults', file)
      const buf = fs.readFileSync(p)
      assert.equal(buf[0], 0xff)
      assert.equal(buf[1], 0xd8)
      assert.equal(buf[2], 0xff)
      assert.ok(buf.length < 200_000, `${file} should be < 200 KB (got ${buf.length} B)`)
    }

    const finishedSrc = fs.readFileSync(path.join(root, 'src/components/FinishedBooks.tsx'), 'utf8')
    assert.equal(finishedSrc.includes('loading="lazy" decoding="async"'), true)

    const contSrc = fs.readFileSync(path.join(root, 'src/components/ContinueReading.tsx'), 'utf8')
    assert.equal(contSrc.includes('loading="lazy" decoding="async"'), true)

    const nextCfg = fs.readFileSync(path.join(root, 'next.config.ts'), 'utf8')
    assert.equal(nextCfg.includes('/catalog/defaults/:path*'), true)
    assert.equal(nextCfg.includes('public, max-age=86400, stale-while-revalidate=604800'), true)
    assert.equal(nextCfg.includes('max-age=31536000, immutable'), false)

    // Verify SW activate listener purges old public catalog caches not in ACTIVE_CACHES
    const swSrc = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8')
    assert.equal(swSrc.includes("const CATALOG_CACHE = 'lithub-public-catalog-v2'"), true)
    assert.equal(swSrc.includes('keys.filter((key) => !ACTIVE_CACHES.has(key)).map((oldKey) => caches.delete(oldKey))'), true)
  })
})
