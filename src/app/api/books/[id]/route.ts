import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import { deleteOwnedPrivateFile, isOwnedPrivateOrPublicUrl } from '@/lib/storage'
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
  type ValidBookStatus,
} from '@/lib/validation'
import { resolveBookStatusTransition } from '@/lib/reading-lifecycle'
import { hasRealBookRating } from '@/lib/finish-book'
import { normalizePersonalReview } from '@/lib/reading-history'

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const { id } = await params
    const book = await prisma.book.findFirst({
      where: { id, usuario: user.usuario, deletedAt: null },
      include: {
        quotes: { where: { usuario: user.usuario }, orderBy: { createdAt: 'desc' } },
        notes: { where: { usuario: user.usuario }, orderBy: { createdAt: 'desc' } },
        sessions: { where: { usuario: user.usuario }, orderBy: { createdAt: 'desc' } },
        readingCycles: { where: { usuario: user.usuario }, orderBy: { cycleNumber: 'asc' } },
      },
    })

    if (!book) {
      return NextResponse.json({ success: false, message: 'Book not found.' }, { status: 404 })
    }

    return NextResponse.json({
      success: true,
      book: {
        ...book,
        tags: safeParseTags(book.tags),
      },
    })
  } catch (error) {
    console.error('Error fetching book:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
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

    // Verify ownership of the book
    const existing = await prisma.book.findFirst({
      where: { id, usuario: user.usuario, deletedAt: null },
    })

    if (!existing) {
      return NextResponse.json({ success: false, message: 'Book not found.' }, { status: 404 })
    }

    const payload = body as Record<string, unknown>
    const updateData: Record<string, unknown> = {}

    if (payload.title !== undefined) {
      if (!isNonEmptyString(payload.title)) {
        return NextResponse.json({ success: false, message: 'Title cannot be empty.' }, { status: 400 })
      }
      updateData.title = payload.title.trim().slice(0, 300)
    }

    if (payload.author !== undefined) {
      if (!isNonEmptyString(payload.author)) {
        return NextResponse.json({ success: false, message: 'Author cannot be empty.' }, { status: 400 })
      }
      updateData.author = payload.author.trim().slice(0, 200)
    }

    // IDOR protection on sagaId
    if (payload.sagaId !== undefined) {
      if (payload.sagaId === null || payload.sagaId === '') {
        updateData.sagaId = null
      } else if (typeof payload.sagaId === 'string') {
        const ownedCol = await prisma.collection.findFirst({
          where: { id: payload.sagaId, usuario: user.usuario },
          select: { id: true },
        })
        if (!ownedCol) {
          return NextResponse.json(
            { success: false, message: 'Collection not found or access denied.' },
            { status: 403 }
          )
        }
        updateData.sagaId = ownedCol.id
      } else {
        return NextResponse.json({ success: false, message: 'Invalid collection ID.' }, { status: 400 })
      }
    }

    if (payload.pages !== undefined) {
      const parsedPages = parseBoundedInt(payload.pages, 0, 100000)
      if (!parsedPages.valid) {
        return NextResponse.json({ success: false, message: 'Invalid pages value.' }, { status: 400 })
      }
      updateData.pages = parsedPages.value
    }

    if (payload.format !== undefined) {
      if (!isValidBookFormat(payload.format)) {
        return NextResponse.json({ success: false, message: 'Invalid book format.' }, { status: 400 })
      }
      updateData.format = payload.format
    }

    if (payload.description !== undefined) {
      updateData.description = asOptionalString(payload.description, 10000) ?? ''
    }

    let nextStatus: ValidBookStatus = isValidBookStatus(existing.status) ? existing.status : 'unread'
    if (payload.status !== undefined) {
      if (!isValidBookStatus(payload.status)) {
        return NextResponse.json({ success: false, message: 'Invalid book status.' }, { status: 400 })
      }
      nextStatus = payload.status
      updateData.status = payload.status
    }

    if (payload.coverImage !== undefined) {
      if (!isSafeUrl(payload.coverImage) || !isOwnedPrivateOrPublicUrl(payload.coverImage, user.usuario)) {
        return NextResponse.json({ success: false, message: 'Invalid coverImage URL.' }, { status: 400 })
      }
      updateData.coverImage = typeof payload.coverImage === 'string' ? payload.coverImage.trim() : ''
    }

    if (payload.fileUrl !== undefined) {
      if (!isSafeUrl(payload.fileUrl) || !isOwnedPrivateOrPublicUrl(payload.fileUrl, user.usuario)) {
        return NextResponse.json({ success: false, message: 'Invalid fileUrl.' }, { status: 400 })
      }
      updateData.fileUrl = typeof payload.fileUrl === 'string' ? payload.fileUrl.trim() : ''
    }

    if (payload.rating !== undefined) {
      if (payload.rating === null) {
        updateData.rating = 0
      } else {
        const parsedRating = parseBoundedInt(payload.rating, 0, 5)
        if (!parsedRating.valid) {
          return NextResponse.json({ success: false, message: 'Rating must be between 0 and 5.' }, { status: 400 })
        }
        updateData.rating = parsedRating.value
      }
    }

    if (payload.progress !== undefined) {
      const parsedProgress = parseBoundedInt(payload.progress, 0, 100)
      if (!parsedProgress.valid) {
        return NextResponse.json(
          { success: false, message: 'Progress must be an integer between 0 and 100.' },
          { status: 400 }
        )
      }
      updateData.progress = parsedProgress.value
    }

    let explicitDateStarted: string | null | undefined = undefined
    if (payload.dateStarted !== undefined) {
      if (payload.dateStarted === null || payload.dateStarted === '') {
        explicitDateStarted = null
      } else {
        const normalizedStarted =
          typeof payload.dateStarted === 'string' ? payload.dateStarted.trim().slice(0, 10) : ''
        if (!isValidCalendarDateKey(normalizedStarted)) {
          return NextResponse.json({ success: false, message: 'Invalid started date.' }, { status: 400 })
        }
        if (isFutureCalendarDate(normalizedStarted)) {
          return NextResponse.json(
            { success: false, message: 'Started date cannot be in the future.' },
            { status: 400 }
          )
        }
        explicitDateStarted = normalizedStarted
      }
    }

    let explicitDateFinished: string | null | undefined = undefined
    if (payload.dateFinished !== undefined) {
      if (payload.dateFinished === null || payload.dateFinished === '') {
        explicitDateFinished = null
      } else {
        const normalizedFinished =
          typeof payload.dateFinished === 'string' ? payload.dateFinished.trim().slice(0, 10) : ''
        if (!isValidCalendarDateKey(normalizedFinished)) {
          return NextResponse.json({ success: false, message: 'Invalid finished date.' }, { status: 400 })
        }
        if (isFutureCalendarDate(normalizedFinished)) {
          return NextResponse.json(
            { success: false, message: 'Finished date cannot be in the future.' },
            { status: 400 }
          )
        }
        explicitDateFinished = normalizedFinished
      }
    }

    if (payload.favorite !== undefined) {
      updateData.favorite = Boolean(payload.favorite)
    }

    if (payload.tags !== undefined) {
      updateData.tags = JSON.stringify(safeParseTags(payload.tags))
    }

    if (payload.isbn !== undefined) {
      updateData.isbn = asOptionalString(payload.isbn, 40) ?? ''
    }

    if (payload.publisher !== undefined) {
      updateData.publisher = asOptionalString(payload.publisher, 200) ?? ''
    }

    if (payload.language !== undefined) {
      updateData.language = asOptionalString(payload.language, 20) || existing.language
    }

    if (payload.lastCfi !== undefined) {
      if (payload.lastCfi === null || payload.lastCfi === '') {
        updateData.lastCfi = null
      } else if (typeof payload.lastCfi === 'string' && payload.lastCfi.length <= 1024) {
        updateData.lastCfi = payload.lastCfi.trim()
      } else {
        return NextResponse.json({ success: false, message: 'Invalid lastCfi value.' }, { status: 400 })
      }
    }

    if (payload.lastOpenedAt !== undefined) {
      if (payload.lastOpenedAt === null || payload.lastOpenedAt === '') {
        updateData.lastOpenedAt = null
      } else if (isValidIsoDateString(payload.lastOpenedAt)) {
        updateData.lastOpenedAt = new Date(payload.lastOpenedAt as string)
      } else {
        return NextResponse.json({ success: false, message: 'Invalid lastOpenedAt date.' }, { status: 400 })
      }
    }

    const previousStatus: ValidBookStatus = isValidBookStatus(existing.status)
      ? existing.status
      : 'unread'

    const lifecycle = resolveBookStatusTransition({
      previousStatus,
      nextStatus,
      previousDateStarted: existing.dateStarted,
      previousDateFinished: existing.dateFinished,
      explicitDateStarted,
      explicitDateFinished,
      explicitProgress: typeof updateData.progress === 'number' ? updateData.progress : undefined,
    })

    if (
      lifecycle.dateStarted &&
      lifecycle.dateFinished &&
      lifecycle.dateFinished < lifecycle.dateStarted
    ) {
      return NextResponse.json(
        { success: false, message: 'Finished date cannot be earlier than started date.' },
        { status: 400 }
      )
    }

    if (payload.status !== undefined || explicitDateStarted !== undefined) {
      updateData.dateStarted = lifecycle.dateStarted
    }
    if (payload.status !== undefined || explicitDateFinished !== undefined) {
      updateData.dateFinished = lifecycle.dateFinished
    }
    if (lifecycle.progressOverride !== undefined) {
      updateData.progress = lifecycle.progressOverride
    }
    if (lifecycle.resetLastCfi && payload.lastCfi === undefined) {
      updateData.lastCfi = null
    }

    // Atomically synchronize ReadingCycle records + Book update inside a transaction
    // to prevent concurrent TOCTOU duplicate cycle creation.
    const updated = await prisma.$transaction(async (tx) => {
      const existingCycles = await tx.readingCycle.findMany({
        where: { bookId: id, usuario: user.usuario },
        select: { id: true, cycleNumber: true, startedAt: true, finishedAt: true },
      })
      let maxCycleNumber = existingCycles.reduce((max, c) => Math.max(max, c.cycleNumber), 0)
      const activeOpenCycle = existingCycles
        .filter((c) => !c.finishedAt)
        .sort((a, b) => b.cycleNumber - a.cycleNumber)[0]

      const hasExplicitPersonalReview = payload.personalReview !== undefined
      const normalizedPersonalReview = hasExplicitPersonalReview
        ? normalizePersonalReview(
            typeof payload.personalReview === 'string' ? payload.personalReview : null
          )
        : undefined

      const effectiveRating =
        typeof updateData.rating === 'number'
          ? updateData.rating
          : typeof existing.rating === 'number'
            ? existing.rating
            : 0
      const cycleRating = hasRealBookRating(effectiveRating) ? effectiveRating : null

      const currentInTx = await tx.book.findFirst({
        where: { id, usuario: user.usuario, deletedAt: null },
        select: { status: true, rating: true, dateStarted: true, dateFinished: true },
      })
      const txPrevStatus: ValidBookStatus =
        currentInTx && isValidBookStatus(currentInTx.status) ? currentInTx.status : previousStatus

      if (lifecycle.archiveCompletedCycle) {
        // Transitioning finished -> reading (re-read):
        // Archive previous completed reading ONLY if no cycle already captures it,
        // then open a new active ReadingCycle for the new read (only if none is open).
        const alreadyArchived = existingCycles.some(
          (c) => c.finishedAt && c.finishedAt === lifecycle.archiveCompletedCycle?.finishedAt
        )
        if (!alreadyArchived) {
          maxCycleNumber += 1
          await tx.readingCycle.create({
            data: {
              bookId: id,
              usuario: user.usuario,
              cycleNumber: maxCycleNumber,
              startedAt: lifecycle.archiveCompletedCycle.startedAt,
              finishedAt: lifecycle.archiveCompletedCycle.finishedAt,
              rating: hasRealBookRating(existing.rating) ? existing.rating : null,
              personalReview: null,
            },
          })
        }
        if (!activeOpenCycle) {
          maxCycleNumber += 1
          await tx.readingCycle.create({
            data: {
              bookId: id,
              usuario: user.usuario,
              cycleNumber: maxCycleNumber,
              startedAt: lifecycle.dateStarted,
              finishedAt: null,
              rating: null,
              personalReview: null,
            },
          })
        }
      } else if (nextStatus === 'reading' && txPrevStatus !== 'reading' && !activeOpenCycle) {
        // Starting a first (or new) read from unread/paused/abandoned: ensure an active cycle exists
        maxCycleNumber += 1
        await tx.readingCycle.create({
          data: {
            bookId: id,
            usuario: user.usuario,
            cycleNumber: maxCycleNumber,
            startedAt: lifecycle.dateStarted,
            finishedAt: null,
            rating: null,
            personalReview: null,
          },
        })
      } else if (nextStatus === 'finished' && (txPrevStatus !== 'finished' || hasExplicitPersonalReview)) {
        // Completing a reading cycle: close active cycle or create a new completed cycle.
        // Guard against concurrent finish overwriting an already-closed cycle: if the book
        // already transitioned to finished in a racing request, only update explicitly passed fields.
        if (activeOpenCycle) {
          await tx.readingCycle.update({
            where: { id: activeOpenCycle.id },
            data: {
              startedAt: lifecycle.dateStarted ?? activeOpenCycle.startedAt,
              finishedAt: lifecycle.dateFinished,
              ...(payload.rating !== undefined ? { rating: cycleRating } : {}),
              ...(hasExplicitPersonalReview ? { personalReview: normalizedPersonalReview ?? null } : {}),
            },
          })
        } else if (txPrevStatus !== 'finished') {
          maxCycleNumber += 1
          await tx.readingCycle.create({
            data: {
              bookId: id,
              usuario: user.usuario,
              cycleNumber: maxCycleNumber,
              startedAt: lifecycle.dateStarted,
              finishedAt: lifecycle.dateFinished,
              rating: cycleRating,
              personalReview: normalizedPersonalReview ?? null,
            },
          })
        } else {
          // Already finished and updating review/rating/date on the latest cycle
          const latestCycle = [...existingCycles].sort((a, b) => b.cycleNumber - a.cycleNumber)[0]
          if (latestCycle) {
            await tx.readingCycle.update({
              where: { id: latestCycle.id },
              data: {
                ...(explicitDateFinished !== undefined ? { finishedAt: lifecycle.dateFinished } : {}),
                ...(payload.rating !== undefined ? { rating: cycleRating } : {}),
                ...(hasExplicitPersonalReview ? { personalReview: normalizedPersonalReview ?? null } : {}),
              },
            })
          }
        }
      } else if (
        nextStatus === 'finished' &&
        txPrevStatus === 'finished' &&
        (payload.rating !== undefined || explicitDateFinished !== undefined || explicitDateStarted !== undefined)
      ) {
        // Keep the latest completed cycle synchronized when editing a finished book's dates or rating
        const latestCycle = [...existingCycles].sort((a, b) => b.cycleNumber - a.cycleNumber)[0]
        if (latestCycle) {
          await tx.readingCycle.update({
            where: { id: latestCycle.id },
            data: {
              ...(explicitDateStarted !== undefined ? { startedAt: lifecycle.dateStarted } : {}),
              ...(explicitDateFinished !== undefined ? { finishedAt: lifecycle.dateFinished } : {}),
              ...(payload.rating !== undefined ? { rating: cycleRating } : {}),
            },
          })
        }
      }

      return tx.book.update({
        where: { id },
        data: updateData,
        include: {
          readingCycles: {
            where: { usuario: user.usuario },
            orderBy: { cycleNumber: 'asc' },
          },
        },
      })
    })

    // Clean up replaced private cover file ONLY if no other book of this user references it
    if (
      payload.coverImage !== undefined &&
      existing.coverImage &&
      existing.coverImage !== updated.coverImage
    ) {
      const otherRefs = await prisma.book.findMany({
        where: {
          usuario: user.usuario,
          coverImage: existing.coverImage,
          deletedAt: null,
        },
        select: { id: true },
      })
      const stillReferenced = otherRefs.some((b) => b.id !== id)
      if (!stillReferenced) {
        await deleteOwnedPrivateFile(existing.coverImage, user.usuario)
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Book updated successfully.',
      book: {
        ...updated,
        tags: safeParseTags(updated.tags),
      },
    })
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code)
        : ''
    const message = error instanceof Error ? error.message : ''
    if (code === 'P2002' || message.includes('Unique constraint failed')) {
      return NextResponse.json(
        { success: false, message: 'A concurrent reading cycle update occurred. Please retry.' },
        { status: 409 }
      )
    }
    console.error('Error updating book:', error)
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
    const existing = await prisma.book.findFirst({
      where: { id, usuario: user.usuario, deletedAt: null },
    })

    if (!existing) {
      return NextResponse.json({ success: false, message: 'Book not found.' }, { status: 404 })
    }

    if (existing.defaultBookKey) {
      // Soft-delete personal record for default catalog book so voluntary deletion
      // is respected across devices and the permanent server EPUB is never touched.
      await prisma.book.update({
        where: { id },
        data: {
          deletedAt: new Date(),
          version: (existing.version ?? 1) + 1,
        },
      })
    } else {
      await prisma.book.delete({
        where: { id },
      })

      // Clean up private stored files owned by this user (never deletes shared default files)
      await Promise.all([
        deleteOwnedPrivateFile(existing.fileUrl, user.usuario),
        deleteOwnedPrivateFile(existing.coverImage, user.usuario),
      ])
    }

    return NextResponse.json({ success: true, message: 'Book deleted successfully.' })
  } catch (error) {
    console.error('Error deleting book:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
  }
}
