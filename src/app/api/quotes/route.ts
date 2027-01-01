import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import { isOwnedPrivateOrPublicUrl } from '@/lib/storage'
import {
  isNonEmptyString,
  isSafeUrl,
  isValidIsoDateString,
  parseOptionalPositiveInt,
} from '@/lib/validation'

export async function GET() {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, quotes: [] }, { status: 401 })
    }

    const quotes = await prisma.quote.findMany({
      where: { usuario: user.usuario, deletedAt: null },
      select: {
        id: true,
        bookId: true,
        text: true,
        page: true,
        favorite: true,
        imageUrl: true,
        readCount: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    })

    return NextResponse.json({ success: true, quotes })
  } catch (error) {
    console.error('Error fetching quotes:', error)
    return NextResponse.json({ success: false, quotes: [] }, { status: 500 })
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

    const { bookId, text, page, favorite, imageUrl, createdAt } = body as Record<string, unknown>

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
          { success: false, message: 'Invalid or unauthorized quote image URL.' },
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

    const newQuote = await prisma.quote.create({
      data: {
        bookId: ownedBook.id,
        text: text.trim().slice(0, 5000),
        page: parsedPage.value,
        favorite: Boolean(favorite),
        imageUrl: safeImageUrl,
        readCount: 0,
        usuario: user.usuario,
        ...(parsedCreatedAt ? { createdAt: parsedCreatedAt } : {}),
      },
    })

    return NextResponse.json({ success: true, quote: newQuote }, { status: 201 })
  } catch (error) {
    console.error('Error creating quote:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
  }
}
