import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import { parseBoundedInt, safeParseTags } from '@/lib/validation'
import { formatLocalDateKey } from '@/lib/reading-streak'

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

    const nowDate = formatLocalDateKey(new Date())

    const updated = await prisma.book.update({
      where: { id },
      data: {
        status: 'finished',
        progress: 100,
        dateFinished: book.dateFinished || nowDate,
        rating: ratingToSave,
        lastOpenedAt: new Date(),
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
