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

    // Close active ReadingCycle or create one if none exists
    const existingCycles = await prisma.readingCycle.findMany({
      where: { bookId: id, usuario: user.usuario },
      select: { id: true, cycleNumber: true, startedAt: true, finishedAt: true },
    })
    const activeCycle = existingCycles
      .filter((c) => !c.finishedAt)
      .sort((a, b) => b.cycleNumber - a.cycleNumber)[0]

    if (activeCycle) {
      await prisma.readingCycle.update({
        where: { id: activeCycle.id },
        data: {
          finishedAt: finalDateFinished,
          rating: hasRealBookRating(ratingToSave) ? ratingToSave : null,
          ...(personalReview !== null ? { personalReview } : {}),
        },
      })
    } else if (book.status !== 'finished' || existingCycles.length === 0) {
      const nextCycleNumber = existingCycles.reduce((max, c) => Math.max(max, c.cycleNumber), 0) + 1
      await prisma.readingCycle.create({
        data: {
          bookId: id,
          usuario: user.usuario,
          cycleNumber: nextCycleNumber,
          startedAt: book.dateStarted ? book.dateStarted.trim().slice(0, 10) : null,
          finishedAt: finalDateFinished,
          rating: hasRealBookRating(ratingToSave) ? ratingToSave : null,
          personalReview,
        },
      })
    }

    const updated = await prisma.book.update({
      where: { id },
      data: {
        status: 'finished',
        progress: 100,
        dateFinished: finalDateFinished,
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

    return NextResponse.json({
      success: true,
      message: `"${updated.title}" marked as completed.`,
      completedBook: {
        ...updated,
        tags: safeParseTags(updated.tags),
      },
    })
  } catch (error) {
    console.error('Error completing book:', error)
    return NextResponse.json(
      { success: false, message: 'Internal server error while completing the book.' },
      { status: 500 }
    )
  }
}
