import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import {
  asOptionalString,
  isNonEmptyString,
  parseOptionalPositiveInt,
} from '@/lib/validation'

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

    const existing = await prisma.note.findFirst({
      where: { id, usuario: user.usuario },
    })

    if (!existing) {
      return NextResponse.json({ success: false, message: 'Note not found.' }, { status: 404 })
    }

    const payload = body as Record<string, unknown>
    let nextContent = existing.content
    if (payload.text !== undefined) {
      if (!isNonEmptyString(payload.text)) {
        return NextResponse.json({ success: false, message: 'Note text cannot be empty.' }, { status: 400 })
      }
      nextContent = payload.text.trim().slice(0, 10000)
    }

    let nextPage = existing.page
    if (payload.page !== undefined) {
      const parsedPage = parseOptionalPositiveInt(payload.page)
      if (!parsedPage.valid) {
        return NextResponse.json(
          { success: false, message: 'Page must be a valid non-negative integer.' },
          { status: 400 }
        )
      }
      nextPage = parsedPage.value
    }

    const nextChapter =
      payload.chapter !== undefined
        ? asOptionalString(payload.chapter, 200) ?? null
        : existing.chapter

    const updated = await prisma.note.update({
      where: { id },
      data: {
        content: nextContent,
        page: nextPage,
        chapter: nextChapter,
      },
    })

    return NextResponse.json({
      success: true,
      note: {
        id: updated.id,
        bookId: updated.bookId,
        text: updated.content,
        page: updated.page,
        chapter: updated.chapter,
        source: updated.source === 'reader' ? 'reader' : updated.source === 'manual' ? 'manual' : null,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
    })
  } catch (error) {
    console.error('Error updating note:', error)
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
    const note = await prisma.note.findFirst({
      where: { id, usuario: user.usuario },
    })

    if (!note) {
      return NextResponse.json({ success: false, message: 'Note not found.' }, { status: 404 })
    }

    await prisma.note.delete({
      where: { id },
    })

    return NextResponse.json({ success: true, message: 'Note deleted.' })
  } catch (error) {
    console.error('Error deleting note:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
  }
}
