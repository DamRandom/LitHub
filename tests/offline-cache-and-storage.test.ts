import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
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
import { GET as filesGET } from '../src/app/api/files/[...key]/route'
import {
  computeBufferSha256Hex,
  MAX_PERSONAL_EPUB_SLOTS,
  selectLruEvictionKeys,
} from '../src/lib/offline/epub-cache'

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01])

function actAs(token: string | null) {
  __clearTestCookies()
  if (token) __setTestCookie(AUTH_COOKIE_NAME, token)
}

describe('Phase 6: Local Storage, EPUB 2+2 LRU Policy, ETag Caching & Offline SW', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('enforces strict 2-slot LRU eviction without evicting the active protected book', () => {
    assert.equal(MAX_PERSONAL_EPUB_SLOTS, 2)

    // 2 items -> no eviction
    assert.deepEqual(
      selectLruEvictionKeys([
        { key: 'u:b1', bookId: 'b1', lastAccessedAt: 100 },
        { key: 'u:b2', bookId: 'b2', lastAccessedAt: 200 },
      ]),
      []
    )

    // 3 items -> evicts oldest (b1)
    assert.deepEqual(
      selectLruEvictionKeys(
        [
          { key: 'u:b1', bookId: 'b1', lastAccessedAt: 100 },
          { key: 'u:b2', bookId: 'b2', lastAccessedAt: 200 },
          { key: 'u:b3', bookId: 'b3', lastAccessedAt: 300 },
        ],
        2,
        'b3'
      ),
      ['u:b1']
    )

    // Protected book is never evicted even if its timestamp were oldest
    assert.deepEqual(
      selectLruEvictionKeys(
        [
          { key: 'u:b1', bookId: 'b1', lastAccessedAt: 100 },
          { key: 'u:b2', bookId: 'b2', lastAccessedAt: 200 },
          { key: 'u:b3', bookId: 'b3', lastAccessedAt: 300 },
        ],
        2,
        'b1'
      ),
      ['u:b2']
    )
  })

  it('computes SHA-256 hex digest matching Node crypto for EPUB integrity checks', async () => {
    const sample = Buffer.from('lithub-offline-integrity-check')
    const expected = crypto.createHash('sha256').update(sample).digest('hex')
    const actual = await computeBufferSha256Hex(
      sample.buffer.slice(sample.byteOffset, sample.byteOffset + sample.byteLength)
    )
    assert.equal(actual, expected)
  })

  it('serves private files with strong ETag, immutable private Cache-Control, and 304 Not Modified', async () => {
    const token = await createTestUserAndSignIn('etagUser', 'StrongPass1234!', '10.0.17.1')
    actAs(token)

    const form = new FormData()
    form.append('file', new File([new Uint8Array(JPEG_BYTES)], 'cover.jpg', { type: 'image/jpeg' }))
    const upRes = await coverUploadPOST(
      new Request('http://localhost/api/covers/upload', { method: 'POST', body: form })
    )
    assert.equal(upRes.status, 201)
    const { coverImage } = await upRes.json()
    const segments = (coverImage as string).replace('/api/files/', '').split('/')

    // Initial GET -> 200 with ETag & private immutable Cache-Control
    const firstRes = await filesGET(new Request('http://localhost/api/files'), {
      params: Promise.resolve({ key: segments }),
    })
    assert.equal(firstRes.status, 200)
    const etag = firstRes.headers.get('etag')
    assert.ok(etag && etag.startsWith('"'))
    assert.equal(firstRes.headers.get('cache-control'), 'private, max-age=31536000, immutable')

    // Conditional GET with matching If-None-Match -> 304 Not Modified (zero body transfer)
    const condRes = await filesGET(
      new Request('http://localhost/api/files', {
        headers: { 'if-none-match': etag },
      }),
      { params: Promise.resolve({ key: segments }) }
    )
    assert.equal(condRes.status, 304)
  })

  it('verifies Online-First SW static/catalog caching, privacy blocklist, and multi-user local isolation', () => {
    const sw = fs.readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8')
    assert.equal(sw.includes('lithub-static-v5'), true)
    assert.equal(sw.includes('lithub-public-catalog-v1'), true)
    assert.equal(sw.includes('lithub-pages-v1'), false)
    assert.equal(sw.includes('lithub-rsc-v1'), false)
    assert.equal(sw.includes('OFFLINE_SHELL_ROUTES'), false)

    const authSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/auth-context.tsx'), 'utf8')
    assert.equal(authSrc.includes('clearLocalPersonalData'), true)
    assert.equal(authSrc.includes('cacheOfflineUserIdentity'), false)
    assert.equal(authSrc.includes('readOfflineUserIdentity'), false)

    const resetSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/local-reset.ts'), 'utf8')
    assert.equal(resetSrc.includes('clearUserOfflineData'), true)

    const readerSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/reader/BookReaderModal.tsx'),
      'utf8'
    )
    assert.equal(readerSrc.includes('loadBookBinaryWithCache'), true)
  })
})
