import { describe, it, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { rm } from 'node:fs/promises'
import {
  detectSafeCoverImage,
  isSafeUrl,
  parseBoundedInt,
  parseOptionalPositiveInt,
  safeParseTags,
  validateBookMagicBytes,
  validatePasswordForNewOrChange,
} from '../src/lib/validation'
import {
  buildUserStorageKey,
  extractPrivateKeyFromUrl,
  parseAndValidateStorageKey,
  sanitizeFilename,
} from '../src/lib/storage/index'
import { LocalPrivateStorageProvider } from '../src/lib/storage/local-provider'
import { checkRateLimit, resetRateLimitStore } from '../src/lib/rate-limit'

describe('Security: File & XSS Validation', () => {
  it('accepts valid EPUB (ZIP) and PDF magic bytes', () => {
    const validEpub = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])
    const validPdf = Buffer.from('%PDF-1.7\n%binary')
    assert.equal(validateBookMagicBytes(validEpub, 'epub'), true)
    assert.equal(validateBookMagicBytes(validPdf, 'pdf'), true)
  })

  it('rejects spoofed extensions with invalid magic bytes', () => {
    const fakeScript = Buffer.from('<script>alert(1)</script>')
    assert.equal(validateBookMagicBytes(fakeScript, 'epub'), false)
    assert.equal(validateBookMagicBytes(fakeScript, 'pdf'), false)
  })

  it('rejects SVG and HTML payloads as cover images (Stored XSS protection)', () => {
    const svgPayload = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>')
    const htmlPayload = Buffer.from('<!DOCTYPE html><script>alert(1)</script>')
    assert.equal(detectSafeCoverImage(svgPayload), null)
    assert.equal(detectSafeCoverImage(htmlPayload), null)
  })

  it('accepts genuine JPEG, PNG, WebP, and GIF cover images', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const gif = Buffer.from('GIF89a000000')
    const webp = Buffer.from('RIFF\x00\x00\x00\x00WEBP')

    assert.deepEqual(detectSafeCoverImage(jpeg), { mime: 'image/jpeg', ext: 'jpg' })
    assert.deepEqual(detectSafeCoverImage(png), { mime: 'image/png', ext: 'png' })
    assert.deepEqual(detectSafeCoverImage(gif), { mime: 'image/gif', ext: 'gif' })
    assert.deepEqual(detectSafeCoverImage(webp), { mime: 'image/webp', ext: 'webp' })
  })

  it('rejects javascript:, data:image/svg+xml, and protocol-relative URLs', () => {
    assert.equal(isSafeUrl('javascript:alert(1)'), false)
    assert.equal(isSafeUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), false)
    assert.equal(isSafeUrl('data:text/html;base64,PHNjcmlwdD4='), false)
    assert.equal(isSafeUrl('//evil.example/payload.js'), false)
    assert.equal(isSafeUrl('/api/files/alice/books/sample.epub'), true)
    assert.equal(isSafeUrl('https://example.com/cover.jpg'), true)
    assert.equal(isSafeUrl('data:image/png;base64,iVBORw0KGgo='), true)
  })
})

describe('Validation: Passwords, Numbers, Tags', () => {
  it('enforces minimum password length of 8 characters', () => {
    assert.equal(validatePasswordForNewOrChange('1234').valid, false)
    assert.equal(validatePasswordForNewOrChange('1234567').valid, false)
    assert.equal(validatePasswordForNewOrChange('StrongPass1!').valid, true)
  })

  it('rejects NaN, floats, and out-of-range integers', () => {
    assert.equal(parseBoundedInt('abc', 0, 100).valid, false)
    assert.equal(parseBoundedInt(NaN, 0, 100).valid, false)
    assert.equal(parseBoundedInt(12.5, 0, 100).valid, false)
    assert.equal(parseBoundedInt(101, 0, 100).valid, false)
    assert.deepEqual(parseBoundedInt(42, 0, 100), { valid: true, value: 42 })
    assert.deepEqual(parseOptionalPositiveInt(null), { valid: true, value: null })
    assert.equal(parseOptionalPositiveInt('not-a-num').valid, false)
  })

  it('safely parses malformed JSON tags without throwing', () => {
    assert.deepEqual(safeParseTags('{broken-json'), [])
    assert.deepEqual(safeParseTags('["fantasy","sci-fi"]'), ['fantasy', 'sci-fi'])
  })
})

describe('Security: Private Storage & Ownership Isolation', () => {
  const tmpStorageDir = path.join(os.tmpdir(), `lithub-test-storage-${Date.now()}`)
  const provider = new LocalPrivateStorageProvider(tmpStorageDir)

  after(async () => {
    await rm(tmpStorageDir, { recursive: true, force: true })
  })

  it('stores private files under user namespace and serves via /api/files/', async () => {
    const fileName = sanitizeFilename('My Book.epub', 'epub')
    const key = buildUserStorageKey('userA', 'books', fileName)
    const content = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x01, 0x02])

    const stored = await provider.put(key, content, 'application/epub+zip')
    assert.equal(stored.url, `/api/files/${key}`)
    assert.equal(extractPrivateKeyFromUrl(stored.url), key)

    const retrieved = await provider.get(key)
    assert.ok(retrieved)
    assert.equal(retrieved.contentType, 'application/epub+zip')
    assert.deepEqual(retrieved.buffer, content)

    await provider.delete(key)
    assert.equal(await provider.get(key), null)
  })

  it('blocks path traversal and malformed storage keys', () => {
    assert.equal(parseAndValidateStorageKey(['..', 'books', 'secret.epub']), null)
    assert.equal(parseAndValidateStorageKey(['userA', 'books', '../userB/secret.epub']), null)
    assert.equal(parseAndValidateStorageKey(['userA', 'other', 'file.epub']), null)
    assert.equal(parseAndValidateStorageKey(['userA', 'books']), null)
    assert.throws(() => buildUserStorageKey('../evil', 'books', 'a.epub'))
  })

  it('distinguishes User A vs User B ownership on parsed keys', () => {
    const parsedB = parseAndValidateStorageKey(['userB', 'books', 'private.epub'])
    assert.ok(parsedB)
    assert.equal(parsedB.usuario, 'userB')
    assert.notEqual(parsedB.usuario, 'userA')
  })
})

describe('Security: Auth Rate Limiting', () => {
  beforeEach(() => {
    resetRateLimitStore()
  })

  it('blocks requests exceeding the configured window limit', async () => {
    for (let i = 0; i < 3; i++) {
      const r = await checkRateLimit('auth:login:127.0.0.1', 3, 60_000)
      assert.equal(r.allowed, true)
    }
    const blocked = await checkRateLimit('auth:login:127.0.0.1', 3, 60_000)
    assert.equal(blocked.allowed, false)
    assert.ok(blocked.retryAfterSeconds >= 1)
  })
})
