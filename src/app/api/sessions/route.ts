import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import {
  isNonEmptyString,
  isValidIsoDateString,
  parseBoundedInt,
} from '@/lib/validation'
import {
  atomicUpsertReadingSession,
  validateClientSessionKey,
} from '@/lib/sessions-idempotency'

function serializeSession(s: {
  id: string
  bookId: string
  cycleId?: string | null
  clientSessionKey?: string | null
  pagesRead: number
  durationMinutes: number
  durationSeconds: number
  date: string
  startedAt: Date | null
  endedAt: Date | null
  usuario: string
}) {
  return {
    id: s.id,
    usuario: s.usuario,
    bookId: s.bookId,
    cycleId: s.cycleId ?? null,
    clientSessionKey: s.clientSessionKey ?? null,
    date: s.date,
    minutes: s.durationMinutes,
    seconds: s.durationSeconds > 0 ? s.durationSeconds : s.durationMinutes * 60,
    pagesRead: s.pagesRead,
    startedAt: s.startedAt ? s.startedAt.toISOString() : null,
    endedAt: s.endedAt ? s.endedAt.toISOString() : null,
  }
}

export async function GET(req: Request) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, sessions: [] }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const bookId = searchParams.get('bookId')?.trim()
    const date = searchParams.get('date')?.trim()
    const month = searchParams.get('month')?.trim()
    const year = searchParams.get('year')?.trim()
    const limitParam = searchParams.get('limit')?.trim()

    const where: Record<string, unknown> = { usuario: user.usuario }
    if (bookId) {
      where.bookId = bookId
    }
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      where.date = date
    } else if (month && /^\d{4}-\d{2}$/.test(month)) {
      where.date = { startsWith: `${month}-` }
    } else if (year && /^\d{4}$/.test(year)) {
      where.date = { startsWith: `${year}-` }
    }

    let take: number | undefined
    if (limitParam) {
      const parsedLimit = parseBoundedInt(limitParam, 1, 2000)
      if (parsedLimit.valid) take = parsedLimit.value
    }

    const sessions = await prisma.readingSession.findMany({
      where,
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      ...(take ? { take } : {}),
    })

    return NextResponse.json({
      success: true,
      sessions: sessions.map(serializeSession),
    })
  } catch (error) {
    console.error('Error fetching sessions:', error)
    return NextResponse.json({ success: false, sessions: [] }, { status: 500 })
  }
}

export async function POST(req: Request) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Invalid request body.' }, { status: 400 })
    }

    const {
      bookId,
      cycleId,
      clientSessionKey,
      date,
      minutes,
      seconds,
      pagesRead,
      startedAt,
      endedAt,
    } = body as Record<string, unknown>

    if (!isNonEmptyString(bookId)) {
      return NextResponse.json({ success: false, message: 'bookId is required.' }, { status: 400 })
    }

    const validatedKey = validateClientSessionKey(clientSessionKey)
    if (!validatedKey.valid) {
      return NextResponse.json({ success: false, message: validatedKey.message }, { status: 400 })
    }

    // IDOR protection: verify the book belongs to the authenticated user
    const ownedBook = await prisma.book.findFirst({
      where: { id: bookId.trim(), usuario: user.usuario },
      select: { id: true },
    })
    if (!ownedBook) {
      return NextResponse.json(
        { success: false, message: 'Book not found or access denied.' },
        { status: 403 }
      )
    }

    const finalDate =
      typeof date === 'string' && isValidIsoDateString(date)
        ? date.slice(0, 10)
        : new Date().toISOString().slice(0, 10)

    let durationSeconds = 0
    let durationMinutes = 0

    if (seconds !== undefined && seconds !== null && seconds !== '') {
      const parsedSec = parseBoundedInt(seconds, 0, 86400)
      if (!parsedSec.valid) {
        return NextResponse.json(
          { success: false, message: 'seconds must be an integer between 0 and 86400.' },
          { status: 400 }
        )
      }
      durationSeconds = parsedSec.value
      durationMinutes = Math.floor(durationSeconds / 60)
    } else if (minutes !== undefined && minutes !== null && minutes !== '') {
      const parsedMin = parseBoundedInt(minutes, 0, 1440)
      if (!parsedMin.valid) {
        return NextResponse.json(
          { success: false, message: 'minutes must be an integer between 0 and 1440.' },
          { status: 400 }
        )
      }
      durationMinutes = parsedMin.value
      durationSeconds = durationMinutes * 60
    } else {
      return NextResponse.json(
        { success: false, message: 'Either minutes or seconds is required.' },
        { status: 400 }
      )
    }

    let finalPagesRead = 0
    if (pagesRead !== undefined && pagesRead !== null && pagesRead !== '') {
      const parsedPages = parseBoundedInt(pagesRead, 0, 10000)
      if (!parsedPages.valid) {
        return NextResponse.json(
          { success: false, message: 'pagesRead must be an integer between 0 and 10000.' },
          { status: 400 }
        )
      }
      finalPagesRead = parsedPages.value
    }

    let parsedStartedAt: Date | null = null
    if (startedAt !== undefined && startedAt !== null && startedAt !== '') {
      if (!isValidIsoDateString(startedAt)) {
        return NextResponse.json({ success: false, message: 'Invalid startedAt timestamp.' }, { status: 400 })
      }
      parsedStartedAt = new Date(startedAt as string)
    }

    let parsedEndedAt: Date | null = null
    if (endedAt !== undefined && endedAt !== null && endedAt !== '') {
      if (!isValidIsoDateString(endedAt)) {
        return NextResponse.json({ success: false, message: 'Invalid endedAt timestamp.' }, { status: 400 })
      }
      parsedEndedAt = new Date(endedAt as string)
    }

    // Resolve ReadingCycle association: verify cycleId belongs to both bookId and user.usuario,
    // otherwise automatically bind to the book's active (unfinished) ReadingCycle.
    let resolvedCycleId: string | null = null
    if (typeof cycleId === 'string' && cycleId.trim()) {
      const ownedCycle = await prisma.readingCycle.findFirst({
        where: { id: cycleId.trim(), bookId: ownedBook.id, usuario: user.usuario },
        select: { id: true },
      })
      if (!ownedCycle) {
        return NextResponse.json(
          { success: false, message: 'Reading cycle not found or access denied.' },
          { status: 403 }
        )
      }
      resolvedCycleId = ownedCycle.id
    } else {
      const activeCycle = await prisma.readingCycle.findFirst({
        where: { bookId: ownedBook.id, usuario: user.usuario, finishedAt: null },
        orderBy: { cycleNumber: 'desc' },
        select: { id: true },
      })
      resolvedCycleId = activeCycle?.id ?? null
    }

    if (validatedKey.value) {
      const result = await atomicUpsertReadingSession({
        bookId: ownedBook.id,
        cycleId: resolvedCycleId,
        clientSessionKey: validatedKey.value,
        date: finalDate,
        durationMinutes,
        durationSeconds,
        pagesRead: finalPagesRead,
        startedAt: parsedStartedAt,
        endedAt: parsedEndedAt,
        usuario: user.usuario,
      })

      if (result.status === 'conflict') {
        return NextResponse.json(
          {
            success: false,
            message: 'clientSessionKey already belongs to another book or reading cycle.',
          },
          { status: 409 }
        )
      }

      return NextResponse.json(
        {
          success: true,
          session: serializeSession(result.session),
          ...(result.status === 'merged' ? { deduplicated: true } : {}),
        },
        { status: result.status === 'created' ? 201 : 200 }
      )
    }

    // Standard non-idempotent path for manual sessions / legacy clients without clientSessionKey
    const created = await prisma.readingSession.create({
      data: {
        bookId: ownedBook.id,
        cycleId: resolvedCycleId,
        clientSessionKey: null,
        date: finalDate,
        durationMinutes,
        durationSeconds,
        pagesRead: finalPagesRead,
        startedAt: parsedStartedAt,
        endedAt: parsedEndedAt,
        usuario: user.usuario,
      },
    })

    return NextResponse.json(
      { success: true, session: serializeSession(created) },
      { status: 201 }
    )
  } catch (error) {
    console.error('Error creating reading session:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
  }
}
