import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import { isValidIsoDateString, parseBoundedInt } from '@/lib/validation'
import { atomicMonotonicUpdateReadingSession } from '@/lib/sessions-idempotency'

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

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const { id } = await params
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Invalid request body.' }, { status: 400 })
    }

    const existing = await prisma.readingSession.findFirst({
      where: { id, usuario: user.usuario },
    })

    if (!existing) {
      return NextResponse.json({ success: false, message: 'Session not found.' }, { status: 404 })
    }

    const payload = body as Record<string, unknown>
    let parsedSeconds: number | undefined
    let parsedMinutes: number | undefined
    let parsedPages: number | undefined
    let parsedEndedAt: Date | null | undefined

    if (payload.seconds !== undefined) {
      const parsedSec = parseBoundedInt(payload.seconds, 0, 86400)
      if (!parsedSec.valid) {
        return NextResponse.json(
          { success: false, message: 'seconds must be an integer between 0 and 86400.' },
          { status: 400 }
        )
      }
      parsedSeconds = parsedSec.value
      parsedMinutes = Math.floor(parsedSec.value / 60)
    } else if (payload.minutes !== undefined) {
      const parsedMin = parseBoundedInt(payload.minutes, 0, 1440)
      if (!parsedMin.valid) {
        return NextResponse.json(
          { success: false, message: 'minutes must be an integer between 0 and 1440.' },
          { status: 400 }
        )
      }
      parsedMinutes = parsedMin.value
      parsedSeconds = parsedMin.value * 60
    }

    if (payload.pagesRead !== undefined) {
      const parsedPg = parseBoundedInt(payload.pagesRead, 0, 10000)
      if (!parsedPg.valid) {
        return NextResponse.json(
          { success: false, message: 'pagesRead must be an integer between 0 and 10000.' },
          { status: 400 }
        )
      }
      parsedPages = parsedPg.value
    }

    if (payload.endedAt !== undefined) {
      if (payload.endedAt === null) {
        parsedEndedAt = null
      } else if (isValidIsoDateString(payload.endedAt)) {
        parsedEndedAt = new Date(payload.endedAt as string)
      } else {
        return NextResponse.json({ success: false, message: 'Invalid endedAt timestamp.' }, { status: 400 })
      }
    }

    // Automatic tracked sessions (identified by clientSessionKey) use atomic monotonic updates
    // so delayed PUT requests can never reduce persisted seconds, pagesRead, or endedAt,
    // and never modify startedAt, date, or cycleId.
    if (existing.clientSessionKey) {
      const updated = await atomicMonotonicUpdateReadingSession({
        id,
        usuario: user.usuario,
        durationSeconds: parsedSeconds,
        pagesRead: parsedPages,
        endedAt: parsedEndedAt,
      })

      if (!updated) {
        return NextResponse.json({ success: false, message: 'Session not found.' }, { status: 404 })
      }

      return NextResponse.json({
        success: true,
        session: serializeSession(updated),
      })
    }

    // Manual / historical sessions without clientSessionKey preserve direct edit semantics
    // while never accidentally mutating startedAt, date, or cycleId.
    const updateData: Record<string, unknown> = {}
    if (parsedSeconds !== undefined && parsedMinutes !== undefined) {
      updateData.durationSeconds = parsedSeconds
      updateData.durationMinutes = parsedMinutes
    }
    if (parsedPages !== undefined) {
      updateData.pagesRead = parsedPages
    }
    if (parsedEndedAt !== undefined) {
      updateData.endedAt = parsedEndedAt
    }

    const updated = await prisma.readingSession.update({
      where: { id },
      data: updateData,
    })

    return NextResponse.json({
      success: true,
      session: serializeSession(updated),
    })
  } catch (error) {
    console.error('Error updating reading session:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const { id } = await params
    const existing = await prisma.readingSession.findFirst({
      where: { id, usuario: user.usuario },
    })

    if (!existing) {
      return NextResponse.json({ success: false, message: 'Session not found.' }, { status: 404 })
    }

    await prisma.readingSession.delete({
      where: { id },
    })

    return NextResponse.json({ success: true, message: 'Reading session deleted.' })
  } catch (error) {
    console.error('Error deleting reading session:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
  }
}
