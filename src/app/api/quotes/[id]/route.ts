import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import { deleteOwnedPrivateFile, isOwnedPrivateOrPublicUrl } from '@/lib/storage'
import {
  isNonEmptyString,
  isSafeUrl,
  isValidIsoDateString,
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

    const existing = await prisma.quote.findFirst({
      where: { id, usuario: user.usuario },
    })

    if (!existing) {
      return NextResponse.json({ success: false, message: 'Quote not found.' }, { status: 404 })
    }

    const payload = body as Record<string, unknown>

    // Dedicated atomic readCount actions (never alter text, imageUrl, bookId, or createdAt)
    if (payload.action === 'increment_read') {
      const updated = await prisma.quote.update({
        where: { id },
        data: { readCount: { increment: 1 } },
      })
      return NextResponse.json({ success: true, quote: updated })
    }

    if (payload.action === 'reset_read') {
      const updated = await prisma.quote.update({
        where: { id },
        data: { readCount: 0 },
      })
      return NextResponse.json({ success: true, quote: updated })
    }

    let nextText = existing.text
    if (payload.text !== undefined) {
      if (!isNonEmptyString(payload.text)) {
        return NextResponse.json({ success: false, message: 'Quote text cannot be empty.' }, { status: 400 })
      }
      nextText = payload.text.trim().slice(0, 5000)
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

    let nextImageUrl = existing.imageUrl ?? ''
    const imageWasChanged = payload.imageUrl !== undefined
    if (imageWasChanged) {
      if (payload.imageUrl === null || payload.imageUrl === '') {
        nextImageUrl = ''
      } else if (
        typeof payload.imageUrl === 'string' &&
        !payload.imageUrl.trim().startsWith('data:') &&
        isSafeUrl(payload.imageUrl) &&
        isOwnedPrivateOrPublicUrl(payload.imageUrl, user.usuario)
      ) {
        nextImageUrl = payload.imageUrl.trim()
      } else {
        return NextResponse.json(
          { success: false, message: 'Invalid or unauthorized quote image URL.' },
          { status: 400 }
        )
      }
    }

    let nextCreatedAt: Date | undefined
    if (payload.createdAt !== undefined && payload.createdAt !== null && payload.createdAt !== '') {
      if (!isValidIsoDateString(payload.createdAt)) {
        return NextResponse.json({ success: false, message: 'Invalid date value.' }, { status: 400 })
      }
      nextCreatedAt = new Date(payload.createdAt as string)
    }

    const updated = await prisma.quote.update({
      where: { id },
      data: {
        text: nextText,
        page: nextPage,
        favorite: payload.favorite !== undefined ? Boolean(payload.favorite) : existing.favorite,
        imageUrl: nextImageUrl,
        ...(nextCreatedAt ? { createdAt: nextCreatedAt } : {}),
      },
    })

    // Clean up replaced or removed private image file after successful DB update
    if (imageWasChanged && existing.imageUrl && existing.imageUrl !== nextImageUrl) {
      await deleteOwnedPrivateFile(existing.imageUrl, user.usuario)
    }

    return NextResponse.json({ success: true, quote: updated })
  } catch (error) {
    console.error('Error updating quote:', error)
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
    const existing = await prisma.quote.findFirst({
      where: { id, usuario: user.usuario },
    })

    if (!existing) {
      return NextResponse.json({ success: false, message: 'Quote not found.' }, { status: 404 })
    }

    await prisma.quote.delete({
      where: { id },
    })

    // Clean up owned quote image file (never affects the associated book)
    if (existing.imageUrl) {
      await deleteOwnedPrivateFile(existing.imageUrl, user.usuario)
    }

    return NextResponse.json({ success: true, message: 'Quote deleted successfully.' })
  } catch (error) {
    console.error('Error deleting quote:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
  }
}
