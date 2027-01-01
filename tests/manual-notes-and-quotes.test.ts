import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'
process.env.STORAGE_PROVIDER = 'local'

import { __resetMockDb } from './mocks/prisma-mock'
import { __clearTestCookies } from './mocks/next-headers'
import { resetRateLimitStore } from '../src/lib/rate-limit'
import { createTestUserAndSignIn } from './helpers/auth-test-helper'
import { extractPrivateKeyFromUrl, getStorageProvider } from '../src/lib/storage'
import { POST as booksPOST } from '../src/app/api/books/route'
import { GET as notesGET, POST as notesPOST } from '../src/app/api/notes/route'
import { PUT as noteByIdPUT, DELETE as noteByIdDELETE } from '../src/app/api/notes/[id]/route'
import { GET as quotesGET, POST as quotesPOST } from '../src/app/api/quotes/route'
import { PUT as quoteByIdPUT } from '../src/app/api/quotes/[id]/route'
import { POST as quoteUploadPOST } from '../src/app/api/quotes/upload/route'

const ROOT = process.cwd()

const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
])

function jsonReq(url: string, method: string, body: unknown, ip = '10.0.29.1'): Request {
  return new Request(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-real-ip': ip,
    },
    body: JSON.stringify(body),
  })
}

function makeImageFormData(filename: string, bytes: Buffer, mime: string): FormData {
  const fd = new FormData()
  fd.append('file', new File([new Uint8Array(bytes)], filename, { type: mime }))
  return fd
}

describe('Unified Manual Notes & Quotes Creation, Reflection, Photo & Date Persistence', () => {
  beforeEach(() => {
    __resetMockDb()
    __clearTestCookies()
    resetRateLimitStore()
  })

  it('creates manual Notes with reflection, private photo, and custom date; preserves date on edit unless explicitly changed; cleans up photo on delete', async () => {
    await createTestUserAndSignIn('unified_notes_user', 'StrongPass#1234', '10.0.29.2')

    const bookRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'The Secret History',
        author: 'Donna Tartt',
        format: 'physical',
        status: 'reading',
      })
    )
    assert.equal(bookRes.status, 201)
    const bookId = (await bookRes.json()).book.id as string

    // Upload private photo using existing storage pipeline
    const uploadRes = await quoteUploadPOST(
      new Request('http://localhost/api/quotes/upload', {
        method: 'POST',
        body: makeImageFormData('note-photo.png', VALID_PNG_BYTES, 'image/png'),
      })
    )
    assert.equal(uploadRes.status, 201)
    const photoUrl = (await uploadRes.json()).imageUrl as string

    const customDateIso = '2026-04-12T12:00:00.000Z'

    // Create manual Note with reflection + photo + custom date
    const createNoteRes = await notesPOST(
      jsonReq('http://localhost/api/notes', 'POST', {
        bookId,
        text: 'Beauty is terror.',
        reflection: 'This line frames the entire tragedy of the Greek class.',
        imageUrl: photoUrl,
        source: 'manual',
        createdAt: customDateIso,
      })
    )
    assert.equal(createNoteRes.status, 201)
    const note = (await createNoteRes.json()).note
    assert.equal(note.text, 'Beauty is terror.')
    assert.equal(note.reflection, 'This line frames the entire tragedy of the Greek class.')
    assert.equal(note.imageUrl, photoUrl)
    assert.equal(note.createdAt, customDateIso)

    // Edit note text & reflection WITHOUT sending createdAt -> original date is preserved
    const editRes1 = await noteByIdPUT(
      jsonReq(`http://localhost/api/notes/${note.id}`, 'PUT', {
        text: 'Beauty is terror. Whatever we call beautiful, we quiver before it.',
        reflection: 'Updated personal reflection.',
      }),
      { params: Promise.resolve({ id: note.id }) }
    )
    assert.equal(editRes1.status, 200)
    const edited1 = (await editRes1.json()).note
    assert.equal(edited1.reflection, 'Updated personal reflection.')
    assert.equal(edited1.createdAt, customDateIso)

    // Edit note WITH explicit new date -> date updates
    const newDateIso = '2026-04-20T12:00:00.000Z'
    const editRes2 = await noteByIdPUT(
      jsonReq(`http://localhost/api/notes/${note.id}`, 'PUT', {
        createdAt: newDateIso,
      }),
      { params: Promise.resolve({ id: note.id }) }
    )
    assert.equal(editRes2.status, 200)
    assert.equal((await editRes2.json()).note.createdAt, newDateIso)

    // Delete note cleans up its private photo from storage
    const key = extractPrivateKeyFromUrl(photoUrl)
    assert.ok(key)
    assert.ok(await getStorageProvider().get(key))

    const delRes = await noteByIdDELETE(
      new Request(`http://localhost/api/notes/${note.id}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: note.id }) }
    )
    assert.equal(delRes.status, 200)
    assert.equal(await getStorageProvider().get(key), null)

    const remaining = (await (await notesGET()).json()).notes
    assert.equal(remaining.length, 0)
  })

  it('creates manual Quotes with custom date and optional photo, preserves date on edit unless explicitly changed, and never adds reflection', async () => {
    await createTestUserAndSignIn('unified_quotes_user', 'StrongPass#1234', '10.0.29.3')

    const bookRes = await booksPOST(
      jsonReq('http://localhost/api/books', 'POST', {
        title: 'Circe',
        author: 'Madeline Miller',
        format: 'physical',
        status: 'finished',
      })
    )
    const bookId = (await bookRes.json()).book.id as string

    const customDateIso = '2026-07-04T12:00:00.000Z'
    const createRes = await quotesPOST(
      jsonReq('http://localhost/api/quotes', 'POST', {
        bookId,
        text: 'Humbling women seems to me a chief pastime of poets.',
        createdAt: customDateIso,
      })
    )
    assert.equal(createRes.status, 201)
    const quote = (await createRes.json()).quote
    assert.equal(new Date(quote.createdAt).toISOString(), customDateIso)
    assert.equal('reflection' in quote, false)

    // Edit text without createdAt -> preserves customDateIso
    const editRes1 = await quoteByIdPUT(
      jsonReq(`http://localhost/api/quotes/${quote.id}`, 'PUT', {
        text: 'Humbling women seems to me a chief pastime of poets. As if there can be no story unless we crawl and weep.',
      }),
      { params: Promise.resolve({ id: quote.id }) }
    )
    assert.equal(editRes1.status, 200)
    assert.equal(new Date((await editRes1.json()).quote.createdAt).toISOString(), customDateIso)

    // Edit with explicit new createdAt -> updates date
    const updatedDateIso = '2026-07-10T12:00:00.000Z'
    const editRes2 = await quoteByIdPUT(
      jsonReq(`http://localhost/api/quotes/${quote.id}`, 'PUT', {
        createdAt: updatedDateIso,
      }),
      { params: Promise.resolve({ id: quote.id }) }
    )
    assert.equal(editRes2.status, 200)
    assert.equal(new Date((await editRes2.json()).quote.createdAt).toISOString(), updatedDateIso)

    const allQuotes = (await (await quotesGET()).json()).quotes
    assert.equal(allQuotes.length, 1)
  })

  it('exposes Add quote and Add note in Quotes.tsx and gates Personal reflection strictly to Note mode in AddNoteModal.tsx', () => {
    const quotesSrc = fs.readFileSync(path.join(ROOT, 'src/components/Quotes.tsx'), 'utf8')
    const modalSrc = fs.readFileSync(path.join(ROOT, 'src/components/AddNoteModal.tsx'), 'utf8')
    const migrationSrc = fs.readFileSync(
      path.join(ROOT, 'prisma/migrations/20270102_notes_reflection_and_image/migration.sql'),
      'utf8'
    )

    assert.equal(quotesSrc.includes("sectionTab === 'notes' ? 'Add note' : 'Add quote'"), true)
    assert.equal(quotesSrc.includes("mode={createModalMode ?? 'note'}"), true)
    assert.equal(modalSrc.includes('!isQuoteMode'), true)
    assert.equal(modalSrc.includes('Personal reflection'), true)
    assert.equal(modalSrc.includes('Add photo'), true)
    assert.equal(modalSrc.includes('manual-entry-date'), true)
    assert.equal(migrationSrc.includes('ADD COLUMN IF NOT EXISTS "reflection" TEXT'), true)
    assert.equal(migrationSrc.includes('ADD COLUMN IF NOT EXISTS "imageUrl" TEXT'), true)
  })
})
