import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import { isValidIsoDateString, parseBoundedInt } from '@/lib/validation'

function serializeSession(s: {
  id: string
  bookId: string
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
    const updateData: Record<string, unknown> = {}

    if (payload.seconds !== undefined) {
      const parsedSec = parseBoundedInt(payload.seconds, 0, 86400)
      if (!parsedSec.valid) {
        return NextResponse.json(
          { success: false, message: 'seconds must be an integer between 0 and 86400.' },
          { status: 400 }
        )
      }
      updateData.durationSeconds = parsedSec.value
      updateData.durationMinutes = Math.floor(parsedSec.value / 60)
    } else if (payload.minutes !== undefined) {
      const parsedMin = parseBoundedInt(payload.minutes, 0, 1440)
      if (!parsedMin.valid) {
        return NextResponse.json(
          { success: false, message: 'minutes must be an integer between 0 and 1440.' },
          { status: 400 }
        )
      }
      updateData.durationMinutes = parsedMin.value
      updateData.durationSeconds = parsedMin.value * 60
    }

    if (payload.pagesRead !== undefined) {
      const parsedPages = parseBoundedInt(payload.pagesRead, 0, 10000)
      if (!parsedPages.valid) {
        return NextResponse.json(
          { success: false, message: 'pagesRead must be an integer between 0 and 10000.' },
          { status: 400 }
        )
      }
      updateData.pagesRead = parsedPages.value
    }

    if (payload.date !== undefined) {
      if (!isValidIsoDateString(payload.date)) {
        return NextResponse.json({ success: false, message: 'Invalid date.' }, { status: 400 })
      }
      updateData.date = (payload.date as string).slice(0, 10)
    }

    if (payload.endedAt !== undefined) {
      if (payload.endedAt === null) {
        updateData.endedAt = null
      } else if (isValidIsoDateString(payload.endedAt)) {
        updateData.endedAt = new Date(payload.endedAt as string)
      } else {
        return NextResponse.json({ success: false, message: 'Invalid endedAt timestamp.' }, { status: 400 })
      }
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
