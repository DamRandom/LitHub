import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Contract & regression verification tests for Phase 1 security and persistence invariants.
 * These tests verify that all critical server-side ownership checks, non-destructive book
 * completion, reading sessions persistence, and JWT hardening remain enforced in the routes.
 */
const ROOT = process.cwd()

function readSrc(relPath: string): string {
  return readFileSync(path.join(ROOT, relPath), 'utf8')
}

describe('Security Contracts: IDOR & Cross-Tenant Isolation in API Routes', () => {
  it('POST /api/notes enforces book ownership before creating a note', () => {
    const src = readSrc('src/app/api/notes/route.ts')
    assert.match(src, /prisma\.book\.findFirst\(\{\s*where:\s*\{\s*id:\s*bookId\.trim\(\),\s*usuario:\s*user\.usuario\s*\}/)
    assert.match(src, /status:\s*403/)
  })

  it('PUT & DELETE /api/notes/[id] enforce note ownership', () => {
    const src = readSrc('src/app/api/notes/[id]/route.ts')
    assert.match(src, /export async function PUT/)
    assert.match(src, /prisma\.note\.findFirst\(\{\s*where:\s*\{\s*id,\s*usuario:\s*user\.usuario\s*\}/)
  })

  it('POST /api/quotes enforces book ownership before creating a quote', () => {
    const src = readSrc('src/app/api/quotes/route.ts')
    assert.match(src, /prisma\.book\.findFirst\(\{\s*where:\s*\{\s*id:\s*bookId\.trim\(\),\s*usuario:\s*user\.usuario\s*\}/)
    assert.match(src, /status:\s*403/)
  })

  it('POST /api/books and PUT /api/books/[id] enforce collection (sagaId) ownership', () => {
    const booksRoute = readSrc('src/app/api/books/route.ts')
    const bookByIdRoute = readSrc('src/app/api/books/[id]/route.ts')
    assert.match(booksRoute, /prisma\.collection\.findFirst\(\{\s*where:\s*\{\s*id:\s*sagaId,\s*usuario:\s*user\.usuario\s*\}/)
    assert.match(bookByIdRoute, /prisma\.collection\.findFirst\(\{\s*where:\s*\{\s*id:\s*payload\.sagaId,\s*usuario:\s*user\.usuario\s*\}/)
  })

  it('GET /api/books/[id] scopes nested quotes, notes, and sessions by usuario', () => {
    const src = readSrc('src/app/api/books/[id]/route.ts')
    assert.match(src, /quotes:\s*\{\s*where:\s*\{\s*usuario:\s*user\.usuario\s*\}/)
    assert.match(src, /notes:\s*\{\s*where:\s*\{\s*usuario:\s*user\.usuario\s*\}/)
    assert.match(src, /sessions:\s*\{\s*where:\s*\{\s*usuario:\s*user\.usuario\s*\}/)
  })

  it('GET /api/files/[...key] enforces authentication and user namespace ownership', () => {
    const src = readSrc('src/app/api/files/[...key]/route.ts')
    assert.match(src, /const user = await getSessionUser\(\)/)
    assert.match(src, /if \(parsed\.usuario !== user\.usuario\)/)
    assert.match(src, /status:\s*403/)
    assert.match(src, /Content-Security-Policy/)
  })

  it('POST /api/sessions enforces book ownership and PUT/DELETE /api/sessions/[id] enforce session ownership', () => {
    const sessionsRoute = readSrc('src/app/api/sessions/route.ts')
    const sessionByIdRoute = readSrc('src/app/api/sessions/[id]/route.ts')
    assert.match(sessionsRoute, /prisma\.book\.findFirst\(\{\s*where:\s*\{\s*id:\s*bookId\.trim\(\),\s*usuario:\s*user\.usuario\s*\}/)
    assert.match(sessionByIdRoute, /prisma\.readingSession\.findFirst\(\{\s*where:\s*\{\s*id,\s*usuario:\s*user\.usuario\s*\}/)
  })
})

describe('Persistence Contracts: Non-Destructive Completion, Progress & Sessions', () => {
  it('POST /api/books/[id]/complete marks book finished WITHOUT deleting it', () => {
    const src = readSrc('src/app/api/books/[id]/complete/route.ts')
    assert.match(src, /status:\s*'finished'/)
    assert.match(src, /progress:\s*100/)
    assert.doesNotMatch(src, /\.book\.delete\(/)
  })

  it('PUT /api/books/[id] persists lastOpenedAt and lastCfi', () => {
    const src = readSrc('src/app/api/books/[id]/route.ts')
    assert.match(src, /updateData\.lastOpenedAt/)
    assert.match(src, /updateData\.lastCfi/)
  })

  it('AppContext fetches /api/sessions and persists sessions & note edits to API', () => {
    const src = readSrc('src/lib/context.tsx')
    assert.match(src, /fetch\('\/api\/sessions'/)
    assert.match(src, /fetch\(`\/api\/notes\/\$\{id\}`/)
    assert.match(src, /fetch\(`\/api\/sessions\/\$\{id\}`/)
  })

  it('BookReaderModal flushes pending progress on close and reads/writes lastCfi', () => {
    const src = readSrc('src/components/reader/BookReaderModal.tsx')
    assert.match(src, /flushPendingProgress\(\)/)
    assert.match(src, /currentBook\.lastCfi/)
    assert.match(src, /updates\.lastCfi/)
  })
})

describe('Auth Contracts: JWT Pinning, Revocation & Current Password Check', () => {
  it('auth-jwt pins HS256 and enforces tokenVersion revocation without static hardcoded secret', () => {
    const src = readSrc('src/lib/auth-jwt.ts')
    assert.match(src, /algorithms:\s*\[JWT_ALGORITHM\]/)
    assert.match(src, /tokenVersion !== user\.tokenVersion/)
    assert.doesNotMatch(src, /dev_insecure_placeholder/)
  })

  it('logout revokes sessions server-side via invalidateUserSessions', () => {
    const src = readSrc('src/app/api/auth/logout/route.ts')
    assert.match(src, /invalidateUserSessions\(user\.usuario\)/)
  })

  it('profile password update requires and verifies currentPassword', () => {
    const src = readSrc('src/app/api/auth/profile/route.ts')
    assert.match(src, /currentPassword/)
    assert.match(src, /comparePassword\(currentPassword,\s*dbUser\.passwordHash\)/)
  })
})
