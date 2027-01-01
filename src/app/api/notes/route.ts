import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import { isOwnedPrivateOrPublicUrl } from '@/lib/storage'
import {
  asOptionalString,
  isNonEmptyString,
  isSafeUrl,
  isValidIsoDateString,
  parseOptionalPositiveInt,
} from '@/lib/validation'

function serializeNoteSource(raw: unknown): 'manual' | 'reader' | null {
  if (raw === 'reader') return 'reader'
  if (raw === 'manual') return 'manual'
  return null
}

export async function GET() {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, notes: [] }, { status: 401 })
    }

    const notes = await prisma.note.findMany({
      where: { usuario: user.usuario, deletedAt: null },
      select: {
        id: true,
        bookId: true,
        content: true,
        reflection: true,
        imageUrl: true,
        page: true,
        chapter: true,
        source: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: 'desc' },
    })

    const formatted = notes.map((n) => ({
      id: n.id,
      bookId: n.bookId,
      text: n.content,
      reflection: n.reflection ?? null,
      imageUrl: n.imageUrl ?? '',
      page: n.page,
      chapter: n.chapter,
      source: serializeNoteSource(n.source),
      createdAt: n.createdAt.toISOString(),
      updatedAt: n.updatedAt.toISOString(),
    }))

    return NextResponse.json({ success: true, notes: formatted })
  } catch (error) {
    console.error('Error fetching notes:', error)
    return NextResponse.json({ success: false, notes: [] }, { status: 500 })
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

    const { bookId, text, reflection, imageUrl, page, chapter, source, createdAt } = body as Record<
      string,
      unknown
    >

    if (!isNonEmptyString(bookId) || !isNonEmptyString(text)) {
      return NextResponse.json(
        { success: false, message: 'Book and text are required.' },
        { status: 400 }
      )
    }

    // IDOR protection: verify the target book belongs to the authenticated user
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

    const parsedPage = parseOptionalPositiveInt(page)
    if (!parsedPage.valid) {
      return NextResponse.json(
        { success: false, message: 'Page must be a valid non-negative integer.' },
        { status: 400 }
      )
    }

    let safeImageUrl = ''
    if (imageUrl !== undefined && imageUrl !== null && imageUrl !== '') {
      if (
        typeof imageUrl !== 'string' ||
        imageUrl.trim().startsWith('data:') ||
        !isSafeUrl(imageUrl) ||
        !isOwnedPrivateOrPublicUrl(imageUrl, user.usuario)
      ) {
        return NextResponse.json(
          { success: false, message: 'Invalid or unauthorized note image URL.' },
          { status: 400 }
        )
      }
      safeImageUrl = imageUrl.trim()
    }

    let parsedCreatedAt: Date | undefined
    if (createdAt !== undefined && createdAt !== null && createdAt !== '') {
      if (!isValidIsoDateString(createdAt)) {
        return NextResponse.json({ success: false, message: 'Invalid date value.' }, { status: 400 })
      }
      parsedCreatedAt = new Date(createdAt as string)
    }

    const normalizedSource: 'manual' | 'reader' | null =
      source === 'reader'
        ? 'reader'
        : source === 'manual'
          ? 'manual'
          : source === null
            ? null
            : 'manual'

    const newNote = await prisma.note.create({
      data: {
        bookId: ownedBook.id,
        content: text.trim().slice(0, 10000),
        reflection: asOptionalString(reflection, 5000) ?? null,
        imageUrl: safeImageUrl,
        page: parsedPage.value,
        chapter: asOptionalString(chapter, 200) ?? null,
        source: normalizedSource,
        usuario: user.usuario,
        ...(parsedCreatedAt ? { createdAt: parsedCreatedAt } : {}),
      },
    })

    return NextResponse.json(
      {
        success: true,
        note: {
          id: newNote.id,
          bookId: newNote.bookId,
          text: newNote.content,
          reflection: newNote.reflection ?? null,
          imageUrl: newNote.imageUrl ?? '',
          page: newNote.page,
          chapter: newNote.chapter,
          source: serializeNoteSource(newNote.source),
          createdAt: newNote.createdAt.toISOString(),
          updatedAt: newNote.updatedAt.toISOString(),
        },
      },
      { status: 201 }
    )
  } catch (error) {
    console.error('Error creating note:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
  }
}
