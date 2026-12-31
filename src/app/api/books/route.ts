import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import { isOwnedPrivateOrPublicUrl } from '@/lib/storage'
import { enforceRemoteBookRetention } from '@/lib/storage/book-retention'
import {
  asOptionalString,
  isFutureCalendarDate,
  isNonEmptyString,
  isSafeUrl,
  isValidBookFormat,
  isValidBookStatus,
  isValidCalendarDateKey,
  isValidIsoDateString,
  parseBoundedInt,
  safeParseTags,
} from '@/lib/validation'
import { formatLocalDateKey } from '@/lib/reading-streak'

export async function GET() {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, books: [] }, { status: 401 })
    }

    const books = await prisma.book.findMany({
      where: { usuario: user.usuario, deletedAt: null },
      include: {
        readingCycles: {
          where: { usuario: user.usuario },
          orderBy: { cycleNumber: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    })

    const formattedBooks = books.map((b) => ({
      ...b,
      tags: safeParseTags(b.tags),
    }))

    return NextResponse.json({ success: true, books: formattedBooks })
  } catch (error) {
    console.error('Error fetching books:', error)
    return NextResponse.json({ success: false, books: [] }, { status: 500 })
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
      title,
      author,
      sagaId,
      pages,
      format,
      description,
      status,
      coverImage,
      fileUrl,
      language,
      tags,
      isbn,
      publisher,
      progress,
      rating,
      dateStarted,
      dateFinished,
      lastCfi,
      lastOpenedAt,
      favorite,
    } = body as Record<string, unknown>

    if (!isNonEmptyString(title) || !isNonEmptyString(author)) {
      return NextResponse.json(
        { success: false, message: 'Title and author are required.' },
        { status: 400 }
      )
    }

    // IDOR protection: verify sagaId (Collection) belongs to the authenticated user
    let verifiedSagaId: string | null = null
    if (sagaId !== undefined && sagaId !== null && sagaId !== '') {
      if (typeof sagaId !== 'string') {
        return NextResponse.json({ success: false, message: 'Invalid collection ID.' }, { status: 400 })
      }
      const ownedCollection = await prisma.collection.findFirst({
        where: { id: sagaId, usuario: user.usuario },
        select: { id: true },
      })
      if (!ownedCollection) {
        return NextResponse.json(
          { success: false, message: 'Collection not found or access denied.' },
          { status: 403 }
        )
      }
      verifiedSagaId = ownedCollection.id
    }

    const finalFormat = format !== undefined ? format : 'physical'
    if (!isValidBookFormat(finalFormat)) {
      return NextResponse.json({ success: false, message: 'Invalid book format.' }, { status: 400 })
    }

    const finalStatus = status !== undefined ? status : 'unread'
    if (!isValidBookStatus(finalStatus)) {
      return NextResponse.json({ success: false, message: 'Invalid book status.' }, { status: 400 })
    }

    if (!isSafeUrl(coverImage) || !isOwnedPrivateOrPublicUrl(coverImage, user.usuario)) {
      return NextResponse.json({ success: false, message: 'Invalid coverImage URL.' }, { status: 400 })
    }
    if (!isSafeUrl(fileUrl) || !isOwnedPrivateOrPublicUrl(fileUrl, user.usuario)) {
      return NextResponse.json({ success: false, message: 'Invalid fileUrl.' }, { status: 400 })
    }

    let finalPages = 0
    if (pages !== undefined && pages !== null && pages !== '') {
      const parsedPages = parseBoundedInt(pages, 0, 100000)
      if (!parsedPages.valid) {
        return NextResponse.json({ success: false, message: 'Pages must be a valid integer.' }, { status: 400 })
      }
      finalPages = parsedPages.value
    }

    let finalProgress = 0
    if (progress !== undefined && progress !== null && progress !== '') {
      const parsedProgress = parseBoundedInt(progress, 0, 100)
      if (!parsedProgress.valid) {
        return NextResponse.json(
          { success: false, message: 'Progress must be an integer between 0 and 100.' },
          { status: 400 }
        )
      }
      finalProgress = parsedProgress.value
    }

    let finalRating = 0
    if (rating !== undefined && rating !== null && rating !== '') {
      const parsedRating = parseBoundedInt(rating, 0, 5)
      if (!parsedRating.valid) {
        return NextResponse.json(
          { success: false, message: 'Rating must be an integer between 0 and 5.' },
          { status: 400 }
        )
      }
      finalRating = parsedRating.value
    }

    let parsedLastOpenedAt: Date | null = null
    if (lastOpenedAt !== undefined && lastOpenedAt !== null && lastOpenedAt !== '') {
      if (!isValidIsoDateString(lastOpenedAt)) {
        return NextResponse.json({ success: false, message: 'Invalid lastOpenedAt date.' }, { status: 400 })
      }
      parsedLastOpenedAt = new Date(lastOpenedAt as string)
    }

    let finalDateStarted: string | null = null
    if (dateStarted !== undefined && dateStarted !== null && dateStarted !== '') {
      const normalizedStarted = typeof dateStarted === 'string' ? dateStarted.trim().slice(0, 10) : ''
      if (!isValidCalendarDateKey(normalizedStarted)) {
        return NextResponse.json({ success: false, message: 'Invalid started date.' }, { status: 400 })
      }
      if (isFutureCalendarDate(normalizedStarted)) {
        return NextResponse.json(
          { success: false, message: 'Started date cannot be in the future.' },
          { status: 400 }
        )
      }
      finalDateStarted = normalizedStarted
    } else if (finalStatus === 'reading') {
      finalDateStarted = formatLocalDateKey(new Date())
    }

    let finalDateFinished: string | null = null
    if (dateFinished !== undefined && dateFinished !== null && dateFinished !== '') {
      const normalizedFinished = typeof dateFinished === 'string' ? dateFinished.trim().slice(0, 10) : ''
      if (!isValidCalendarDateKey(normalizedFinished)) {
        return NextResponse.json({ success: false, message: 'Invalid finished date.' }, { status: 400 })
      }
      if (isFutureCalendarDate(normalizedFinished)) {
        return NextResponse.json(
          { success: false, message: 'Finished date cannot be in the future.' },
          { status: 400 }
        )
      }
      if (finalStatus === 'finished') {
        finalDateFinished = normalizedFinished
      }
    } else if (finalStatus === 'finished') {
      finalDateFinished = formatLocalDateKey(new Date())
    }

    if (finalDateStarted && finalDateFinished && finalDateFinished < finalDateStarted) {
      return NextResponse.json(
        { success: false, message: 'Finished date cannot be earlier than started date.' },
        { status: 400 }
      )
    }

    if (finalStatus === 'finished' && progress === undefined) {
      finalProgress = 100
    }

    const newBook = await prisma.book.create({
      data: {
        title: title.trim().slice(0, 300),
        author: author.trim().slice(0, 200),
        sagaId: verifiedSagaId,
        pages: finalPages,
        format: finalFormat,
        description: asOptionalString(description, 10000) ?? '',
        status: finalStatus,
        coverImage: typeof coverImage === 'string' ? coverImage.trim() : '',
        fileUrl: typeof fileUrl === 'string' ? fileUrl.trim() : '',
        language: asOptionalString(language, 20) || 'en',
        tags: JSON.stringify(safeParseTags(tags)),
        isbn: asOptionalString(isbn, 40) ?? '',
        publisher: asOptionalString(publisher, 200) ?? '',
        progress: finalProgress,
        rating: finalRating,
        favorite: Boolean(favorite),
        dateStarted: finalDateStarted,
        dateFinished: finalDateFinished,
        lastCfi: asOptionalString(lastCfi, 1024) ?? null,
        lastOpenedAt: parsedLastOpenedAt,
        usuario: user.usuario,
      },
    })

    // Enforce Remote 2+2 active book binary retention when a personal book has an uploaded binary
    if (typeof newBook.fileUrl === 'string' && newBook.fileUrl.startsWith('/api/files/')) {
      await enforceRemoteBookRetention(prisma, user.usuario, newBook.id)
    }

    return NextResponse.json(
      {
        success: true,
        message: 'Book added successfully.',
        book: {
          ...newBook,
          tags: safeParseTags(newBook.tags),
        },
      },
      { status: 201 }
    )
  } catch (error) {
    console.error('Error creating book:', error)
    return NextResponse.json(
      { success: false, message: 'Internal error saving book to database.' },
      { status: 500 }
    )
  }
}
