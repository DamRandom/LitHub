import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import { parseBoundedInt, safeParseTags } from '@/lib/validation'
import { formatLocalDateKey } from '@/lib/reading-streak'
import { hasRealBookRating } from '@/lib/finish-book'
import { normalizePersonalReview } from '@/lib/reading-history'

/**
 * POST /api/books/[id]/complete
 *
 * Marks a book as finished while preserving the Book record and all of its
 * associated Notes, Quotes, ReadingSessions, and Collection relationships.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const { id } = await params
    if (!id?.trim()) {
      return NextResponse.json({ success: false, message: 'Book ID is required.' }, { status: 400 })
    }

    // Verify ownership
    const book = await prisma.book.findFirst({
      where: { id, usuario: user.usuario },
    })

    if (!book) {
      return NextResponse.json({ success: false, message: 'Book not found.' }, { status: 404 })
    }

    const body = await req.json().catch(() => ({}))
    let ratingToSave = book.rating ?? 0
    if (body && typeof body === 'object' && 'rating' in body && body.rating !== undefined && body.rating !== null) {
      const parsedRating = parseBoundedInt(body.rating, 0, 5)
      if (!parsedRating.valid) {
        return NextResponse.json(
          { success: false, message: 'Rating must be an integer between 0 and 5.' },
          { status: 400 }
        )
      }
      ratingToSave = parsedRating.value
    }

    const personalReview =
      body && typeof body === 'object' && 'personalReview' in body && typeof body.personalReview === 'string'
        ? normalizePersonalReview(body.personalReview)
        : null

    const nowDate = formatLocalDateKey(new Date())
    const finalDateFinished = book.dateFinished || nowDate

    // Atomically verify state, close active ReadingCycle (or create one if none exists),
    // and mark Book finished — preventing duplicate completions or accidental overwrites.
    const txResult = await prisma.$transaction(async (tx) => {
      const current = await tx.book.findFirst({
        where: { id, usuario: user.usuario, deletedAt: null },
      })
      if (!current) {
        return { kind: 'not_found' as const }
      }

      const existingCycles = await tx.readingCycle.findMany({
        where: { bookId: id, usuario: user.usuario },
        select: { id: true, cycleNumber: true, startedAt: true, finishedAt: true },
      })
      const activeCycle = existingCycles
        .filter((c) => !c.finishedAt)
        .sort((a, b) => b.cycleNumber - a.cycleNumber)[0]

      // If a concurrent request already completed this book (no open cycle remains and at least
      // one completed cycle exists), return 409 instead of overwriting its rating/review/date.
      if (current.status === 'finished' && !activeCycle && existingCycles.length > 0) {
        return { kind: 'conflict' as const }
      }

      const resolvedDateFinished = current.dateFinished || finalDateFinished

      if (activeCycle) {
        await tx.readingCycle.update({
          where: { id: activeCycle.id },
          data: {
            finishedAt: resolvedDateFinished,
            rating: hasRealBookRating(ratingToSave) ? ratingToSave : null,
            ...(personalReview !== null ? { personalReview } : {}),
          },
        })
      } else {
        const nextCycleNumber = existingCycles.reduce((max, c) => Math.max(max, c.cycleNumber), 0) + 1
        await tx.readingCycle.create({
          data: {
            bookId: id,
            usuario: user.usuario,
            cycleNumber: nextCycleNumber,
            startedAt: current.dateStarted ? current.dateStarted.trim().slice(0, 10) : null,
            finishedAt: resolvedDateFinished,
            rating: hasRealBookRating(ratingToSave) ? ratingToSave : null,
            personalReview,
          },
        })
      }

      const updated = await tx.book.update({
        where: { id },
        data: {
          status: 'finished',
          progress: 100,
          dateFinished: resolvedDateFinished,
          rating: ratingToSave,
          lastOpenedAt: new Date(),
        },
        include: {
          readingCycles: {
            where: { usuario: user.usuario },
            orderBy: { cycleNumber: 'asc' },
          },
        },
      })

      return { kind: 'ok' as const, updated }
    })

    if (txResult.kind === 'not_found') {
      return NextResponse.json({ success: false, message: 'Book not found.' }, { status: 404 })
    }
    if (txResult.kind === 'conflict') {
      return NextResponse.json(
        { success: false, message: 'This book has already been marked as finished.' },
        { status: 409 }
      )
    }

    return NextResponse.json({
      success: true,
      message: `"${txResult.updated.title}" marked as completed.`,
      completedBook: {
        ...txResult.updated,
        tags: safeParseTags(txResult.updated.tags),
      },
    })
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code)
        : ''
    const message = error instanceof Error ? error.message : ''
    if (code === 'P2002' || message.includes('Unique constraint failed')) {
      return NextResponse.json(
        { success: false, message: 'A concurrent reading cycle completion occurred. Please retry.' },
        { status: 409 }
      )
    }
    console.error('Error completing book:', error)
    return NextResponse.json(
      { success: false, message: 'Internal server error while completing the book.' },
      { status: 500 }
    )
  }
}
