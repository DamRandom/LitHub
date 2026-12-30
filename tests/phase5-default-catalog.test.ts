import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'

import { DEFAULT_BOOK_CATALOG, seedUserSampleBooks } from '../src/lib/sample-books'
import { GET as defaultsGET } from '../src/app/api/catalog/defaults/route'
import { POST as registerPOST } from '../src/app/api/auth/register/route'
import { GET as booksGET } from '../src/app/api/books/route'
import { DELETE as bookDELETE } from '../src/app/api/books/[id]/route'
import { __resetMockDb, prisma as mockPrisma } from './mocks/prisma-mock'
import { __clearTestCookies, __getTestCookie, __setTestCookie } from './mocks/next-headers'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { AUTH_COOKIE_NAME } from '../src/lib/auth-jwt'
import type { PrismaClient } from '@prisma/client'

const ROOT = process.cwd()

function jsonReq(url: string, method: string, body: unknown, ip = '10.0.51.1'): Request {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-real-ip': ip },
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
        apellido: 'Catalog',
        edad: 27,
        sexo: 'Female',
      },
      ip
    )
  )
  assert.equal(res.status, 201)
  return __getTestCookie(AUTH_COOKIE_NAME) || ''
}

describe('Phase 5.1: Immutable Default EPUB Catalog & Idempotent Provisioning', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('GET /api/catalog/defaults exposes both permanent default EPUBs matching on-disk SHA-256 and ZIP headers', async () => {
    const res = await defaultsGET()
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.success, true)
    assert.equal(body.books.length, 2)

    for (const entry of body.books) {
      assert.ok(entry.defaultBookKey.startsWith('default:'))
      assert.ok(entry.fileUrl.startsWith('/catalog/defaults/'))
      const diskPath = path.join(ROOT, 'public', entry.fileUrl)
      assert.equal(fs.existsSync(diskPath), true, `Missing default EPUB: ${diskPath}`)

      const buf = fs.readFileSync(diskPath)
      assert.equal(buf.length, entry.fileSizeBytes)
      // Verify valid ZIP/EPUB magic bytes (PK\x03\x04)
      assert.equal(buf[0], 0x50)
      assert.equal(buf[1], 0x4b)
      assert.equal(buf[2], 0x03)
      assert.equal(buf[3], 0x04)

      const sha = crypto.createHash('sha256').update(buf).digest('hex')
      assert.equal(sha, entry.fileSha256)
    }

    // Verify stray personal EPUBs are no longer exposed in public/uploads/books
    const publicUploadsDir = path.join(ROOT, 'public/uploads/books')
    if (fs.existsSync(publicUploadsDir)) {
      const files = fs.readdirSync(publicUploadsDir)
      assert.equal(
        files.some((f) => f.includes('Drawn_Together')),
        false,
        'Stray personal EPUB must not remain in public/uploads/books'
      )
    }
  })

  it('provisions default books idempotently, respects voluntary deletion via tombstone, and restores on forceRestore', async () => {
    const token = await registerUser('cat_user', 'StrongPass123!', '10.0.51.10')
    __setTestCookie(AUTH_COOKIE_NAME, token)

    // Register already seeded 2 default books; re-seeding must NEVER create duplicates
    await seedUserSampleBooks(mockPrisma as unknown as PrismaClient, 'cat_user')

    let listRes = await booksGET()
    assert.equal(listRes.status, 200)
    let listJson = await listRes.json()
    assert.equal(listJson.books.length, 2)
    assert.deepEqual(
      listJson.books.map((b: { defaultBookKey: string }) => b.defaultBookKey).sort(),
      DEFAULT_BOOK_CATALOG.map((b) => b.defaultBookKey).sort()
    )

    // Voluntarily delete one default book -> soft-deleted (tombstone), hidden from library
    const targetBook = listJson.books[0]
    const delRes = await bookDELETE(new Request(`http://localhost/api/books/${targetBook.id}`, { method: 'DELETE' }), {
      params: Promise.resolve({ id: targetBook.id }),
    })
    assert.equal(delRes.status, 200)

    // Permanent server file must still exist untouched on disk
    assert.equal(fs.existsSync(path.join(ROOT, 'public', targetBook.fileUrl)), true)

    // Regular provisioning must respect voluntary deletion (not resurrect deleted default book)
    await seedUserSampleBooks(mockPrisma as unknown as PrismaClient, 'cat_user')
    listRes = await booksGET()
    listJson = await listRes.json()
    assert.equal(listJson.books.length, 1)

    // Explicit Reset application data (`forceRestore: true`) restores both defaults without duplicating
    await seedUserSampleBooks(mockPrisma as unknown as PrismaClient, 'cat_user', { forceRestore: true })
    listRes = await booksGET()
    listJson = await listRes.json()
    assert.equal(listJson.books.length, 2)
  })
})
