import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import { formatLocalDateKey } from '@/lib/reading-streak'
import { hasRealBookRating } from '@/lib/finish-book'
import { safeParseTags } from '@/lib/validation'

/**
 * POST /api/books/[id]/reread
 *
 * Starts a brand-new reading cycle ("Read again") for a finished book without
 * overwriting or deleting any previous cycle, rating, personal reflection,
 * reading session, note, or quote.
 *
 * If the finished book predates ReadingCycle backfill (0 persisted cycles),
 * its completed reading is archived first as Cycle #1 before creating Cycle #2.
 */
export async function POST(
  _req: Request,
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

    const existing = await prisma.book.findFirst({
      where: { id, usuario: user.usuario, deletedAt: null },
    })

    if (!existing) {
      return NextResponse.json({ success: false, message: 'Book not found.' }, { status: 404 })
    }

    const today = formatLocalDateKey(new Date())
    const now = new Date()

    const existingCycles = await prisma.readingCycle.findMany({
      where: { bookId: id, usuario: user.usuario },
      select: { id: true, cycleNumber: true, finishedAt: true },
    })

    // Guard: never allow accidentally creating a second active cycle while a read is already in progress
    const hasOpenCycle = existingCycles.some((c) => !c.finishedAt)
    if (existing.status === 'reading' || hasOpenCycle) {
      return NextResponse.json(
        { success: false, message: 'This book already has an active reading cycle.' },
        { status: 409 }
      )
    }

    let maxCycleNumber = existingCycles.reduce((max, c) => Math.max(max, c.cycleNumber), 0)

    // Backfill legacy finished book before creating the new re-read cycle
    if (existing.status === 'finished' && existingCycles.length === 0) {
      maxCycleNumber = 1
      await prisma.readingCycle.create({
        data: {
          bookId: id,
          usuario: user.usuario,
          cycleNumber: 1,
          startedAt: existing.dateStarted ? existing.dateStarted.trim().slice(0, 10) : null,
          finishedAt: existing.dateFinished ? existing.dateFinished.trim().slice(0, 10) : today,
          rating: hasRealBookRating(existing.rating) ? existing.rating : null,
          personalReview: null,
        },
      })
    }

    // Create a brand-new active ReadingCycle for the new read (never reuse previous cycle)
    const nextCycleNumber = maxCycleNumber + 1
    const activeCycle = await prisma.readingCycle.create({
      data: {
        bookId: id,
        usuario: user.usuario,
        cycleNumber: nextCycleNumber,
        startedAt: today,
        finishedAt: null,
        rating: null,
        personalReview: null,
      },
    })

    const updated = await prisma.book.update({
      where: { id },
      data: {
        status: 'reading',
        dateStarted: today,
        dateFinished: null,
        progress: 0,
        lastCfi: null,
        lastOpenedAt: now,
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
      message: 'Started a new reading cycle.',
      activeCycle,
      book: {
        ...updated,
        tags: safeParseTags(updated.tags),
      },
    })
  } catch (error) {
    console.error('Error starting re-read cycle:', error)
    return NextResponse.json(
      { success: false, message: 'Internal server error while starting re-read.' },
      { status: 500 }
    )
  }
}
