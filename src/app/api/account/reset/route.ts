import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import {
  AUTH_COOKIE_NAME,
  comparePassword,
  getSessionUser,
  signToken,
} from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import { checkRateLimit, getClientIp } from '@/lib/rate-limit'
import { DEFAULT_BOOK_CATALOG, SAMPLE_COLLECTION } from '@/lib/sample-books'
import { deleteOwnedPrivateFile, extractPrivateKeyFromUrl } from '@/lib/storage'

const RESET_RATE_LIMIT = 5
const RESET_WINDOW_MS = 15 * 60 * 1000 // 15 minutes

/**
 * POST /api/account/reset
 *
 * Factory-resets all personal reading data for the authenticated user inside a
 * single database transaction:
 * - Verifies currentPassword server-side and explicit confirmation flag.
 * - Deletes all personal records (books, collections, notes, quotes, highlights,
 *   sessions, loans, goals, planned books, preferences, idempotency records)
 *   strictly scoped to `user.usuario`.
 * - Preserves user identity, credentials, role, and account status.
 * - Increments `tokenVersion` (revoking all other device sessions) and `dataEpoch`
 *   (invalidating delayed offline sync queues) while re-issuing a fresh cookie
 *   for the current session.
 * - Re-provisions the 2 permanent default catalog books in a clean unread/0% state
 *   so every counter and statistic starts at zero.
 * - Cleans up owned private files after commit without touching shared defaults.
 */
export async function POST(req: Request) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const ip = getClientIp(req)
    const rate = await checkRateLimit(
      `auth:reset:${user.usuario}:${ip}`,
      RESET_RATE_LIMIT,
      RESET_WINDOW_MS
    )
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, message: 'Too many reset attempts. Please try again later.' },
        {
          status: 429,
          headers: { 'Retry-After': String(rate.retryAfterSeconds) },
        }
      )
    }

    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Invalid request body.' }, { status: 400 })
    }

    const { currentPassword, confirmReset } = body as {
      currentPassword?: unknown
      confirmReset?: unknown
    }

    if (confirmReset !== true) {
      return NextResponse.json(
        { success: false, message: 'Explicit reset confirmation is required.' },
        { status: 400 }
      )
    }

    if (typeof currentPassword !== 'string' || !currentPassword) {
      return NextResponse.json(
        { success: false, message: 'Current password is required.' },
        { status: 400 }
      )
    }

    // Re-verify password strictly on the server
    const dbUser = await prisma.user.findUnique({
      where: { usuario: user.usuario },
      select: {
        usuario: true,
        nombre: true,
        rol: true,
        isActive: true,
        passwordHash: true,
      },
    })

    if (!dbUser || !dbUser.isActive) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const validPassword = await comparePassword(currentPassword, dbUser.passwordHash)
    if (!validPassword) {
      return NextResponse.json(
        { success: false, message: 'Current password is incorrect.' },
        { status: 401 }
      )
    }

    // Collect owned private storage URLs prior to transaction (deleted only after commit)
    const [existingBooks, existingQuotes] = await Promise.all([
      prisma.book.findMany({
        where: { usuario: user.usuario },
        select: { fileUrl: true, coverImage: true },
      }),
      prisma.quote.findMany({
        where: { usuario: user.usuario },
        select: { imageUrl: true },
      }),
    ])

    const privateFilesToDelete = new Set<string>()
    for (const b of existingBooks) {
      if (extractPrivateKeyFromUrl(b.fileUrl)) privateFilesToDelete.add(b.fileUrl!)
      if (extractPrivateKeyFromUrl(b.coverImage)) privateFilesToDelete.add(b.coverImage!)
    }
    for (const q of existingQuotes) {
      if (extractPrivateKeyFromUrl(q.imageUrl)) privateFilesToDelete.add(q.imageUrl!)
    }

    const usuario = user.usuario

    // Execute full personal data wipe + epoch/session revocation + default catalog provisioning atomically
    const result = await prisma.$transaction(async (tx) => {
      await tx.highlight.deleteMany({ where: { usuario } })
      await tx.note.deleteMany({ where: { usuario } })
      await tx.quote.deleteMany({ where: { usuario } })
      await tx.readingSession.deleteMany({ where: { usuario } })
      await tx.readingCycle.deleteMany({ where: { usuario } })
      await tx.loanRecord.deleteMany({ where: { usuario } })
      await tx.monthlyPlannedBook.deleteMany({ where: { usuario } })
      await tx.readingGoal.deleteMany({ where: { usuario } })
      await tx.book.deleteMany({ where: { usuario } })
      await tx.collection.deleteMany({ where: { usuario } })
      await tx.userPreferences.deleteMany({ where: { usuario } })
      await tx.idempotencyRecord.deleteMany({ where: { usuario } })

      // Increment tokenVersion (revokes all other sessions) and dataEpoch (invalidates stale offline sync)
      const updatedUser = await tx.user.update({
        where: { usuario },
        data: {
          tokenVersion: { increment: 1 },
          dataEpoch: { increment: 1 },
          syncSeq: 0,
        },
        select: {
          usuario: true,
          nombre: true,
          rol: true,
          tokenVersion: true,
          dataEpoch: true,
        },
      })

      // Re-provision default collection + 2 permanent default EPUBs in clean initial state (0 progress, 0 finished)
      const defaultCollection = await tx.collection.create({
        data: {
          name: SAMPLE_COLLECTION.name,
          description: SAMPLE_COLLECTION.description,
          usuario,
        },
      })

      for (const catalogBook of DEFAULT_BOOK_CATALOG) {
        await tx.book.create({
          data: {
            defaultBookKey: catalogBook.defaultBookKey,
            title: catalogBook.title,
            author: catalogBook.author,
            description: catalogBook.description,
            pages: catalogBook.pages,
            format: catalogBook.format,
            coverImage: catalogBook.coverImage,
            fileUrl: catalogBook.fileUrl,
            fileSha256: catalogBook.fileSha256,
            fileSizeBytes: catalogBook.fileSizeBytes,
            publisher: catalogBook.publisher,
            isbn: catalogBook.isbn,
            language: catalogBook.language,
            tags: JSON.stringify(catalogBook.tags),
            status: 'unread',
            progress: 0,
            rating: 0,
            dateStarted: null,
            dateFinished: null,
            lastCfi: null,
            lastOpenedAt: null,
            favorite: false,
            sagaId: defaultCollection.id,
            usuario,
          },
        })
      }

      return updatedUser
    })

    // Re-issue fresh HttpOnly cookie for the current device only (all other devices are now revoked)
    const freshToken = signToken({
      usuario: result.usuario,
      nombre: result.nombre,
      rol: result.rol,
      tokenVersion: result.tokenVersion,
    })

    const cookieStore = await cookies()
    cookieStore.set(AUTH_COOKIE_NAME, freshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
    })

    // Post-commit cleanup of owned private storage files (never touches /catalog/defaults/ or shared files)
    if (privateFilesToDelete.size > 0) {
      await Promise.allSettled(
        Array.from(privateFilesToDelete).map((url) => deleteOwnedPrivateFile(url, usuario))
      )
    }

    return NextResponse.json({
      success: true,
      message: 'Application data has been reset to factory settings.',
      dataEpoch: result.dataEpoch,
    })
  } catch (error) {
    console.error(
      'Factory reset error:',
      error instanceof Error ? error.message : 'Unexpected error'
    )
    return NextResponse.json(
      { success: false, message: 'Could not reset application data. Please try again.' },
      { status: 500 }
    )
  }
}
