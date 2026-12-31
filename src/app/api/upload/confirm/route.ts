import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import {
  deleteOwnedPrivateFile,
  getStorageProvider,
  parseAndValidateStorageKey,
  StorageNotConfiguredError,
} from '@/lib/storage'
import { enforceRemoteBookRetention } from '@/lib/storage/book-retention'
import { MAX_BOOK_FILE_BYTES, MAX_COVER_FILE_BYTES } from '@/lib/validation'

/**
 * POST /api/upload/confirm
 *
 * Confirms a completed direct presigned upload to Cloudflare R2 / S3:
 * - Verifies session + strict `<usuario>/...` ownership of `key`.
 * - Verifies object existence & size via `provider.head(key)` (deletes oversized objects).
 * - Updates the associated Book record if `bookId` is provided, cleans up any replaced file,
 *   and enforces the Remote 2+2 Active Book Binary Retention rule for `books`.
 */
export async function POST(req: Request) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized.' },
        { status: 401, headers: { 'Cache-Control': 'no-store, private' } }
      )
    }

    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Invalid request body.' }, { status: 400 })
    }

    const { key, bookId } = body as Record<string, unknown>
    if (typeof key !== 'string' || !key.trim()) {
      return NextResponse.json({ success: false, message: 'Storage key is required.' }, { status: 400 })
    }

    const parsed = parseAndValidateStorageKey(key.trim().split('/'))
    if (!parsed) {
      return NextResponse.json({ success: false, message: 'Invalid storage key.' }, { status: 400 })
    }

    if (parsed.usuario !== user.usuario) {
      return NextResponse.json({ success: false, message: 'Forbidden.' }, { status: 403 })
    }

    const provider = getStorageProvider()
    const head = await provider.head(parsed.key)
    if (!head) {
      return NextResponse.json(
        { success: false, message: 'Uploaded object not found in storage.' },
        { status: 404 }
      )
    }

    const maxBytes = parsed.category === 'books' ? MAX_BOOK_FILE_BYTES : MAX_COVER_FILE_BYTES
    if (head.size <= 0 || head.size > maxBytes) {
      await provider.delete(parsed.key).catch(() => {})
      return NextResponse.json(
        { success: false, message: 'Uploaded object exceeds maximum allowed size.' },
        { status: 413 }
      )
    }

    const fileUrl = `/api/files/${parsed.key}`
    const ext = parsed.filename.split('.').pop()?.toLowerCase() || ''
    let updatedBook = null
    let evictedBookIds: string[] = []

    if (typeof bookId === 'string' && bookId.trim()) {
      const existingBook = await prisma.book.findFirst({
        where: { id: bookId.trim(), usuario: user.usuario, deletedAt: null },
        select: { id: true, fileUrl: true, coverImage: true },
      })
      if (!existingBook) {
        return NextResponse.json(
          { success: false, message: 'Book not found or access denied.' },
          { status: 404 }
        )
      }

      if (parsed.category === 'books') {
        const oldFileUrl = existingBook.fileUrl
        updatedBook = await prisma.book.update({
          where: { id: existingBook.id },
          data: {
            fileUrl,
            format: ext === 'pdf' ? 'pdf' : 'epub',
            fileSizeBytes: head.size,
            lastOpenedAt: new Date(),
          },
        })
        if (oldFileUrl && oldFileUrl !== fileUrl) {
          await deleteOwnedPrivateFile(oldFileUrl, user.usuario)
        }
        const retention = await enforceRemoteBookRetention(prisma, user.usuario, existingBook.id)
        evictedBookIds = retention.evictedBookIds
      } else if (parsed.category === 'covers') {
        const oldCover = existingBook.coverImage
        updatedBook = await prisma.book.update({
          where: { id: existingBook.id },
          data: { coverImage: fileUrl },
        })
        if (oldCover && oldCover !== fileUrl) {
          await deleteOwnedPrivateFile(oldCover, user.usuario)
        }
      }
    }

    return NextResponse.json(
      {
        success: true,
        key: parsed.key,
        fileUrl,
        size: head.size,
        contentType: head.contentType,
        book: updatedBook,
        evictedBookIds,
      },
      { headers: { 'Cache-Control': 'no-store, private' } }
    )
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      return NextResponse.json({ success: false, message: error.message }, { status: 501 })
    }
    console.error('Error confirming presigned upload:', error)
    return NextResponse.json(
      { success: false, message: 'Could not confirm upload.' },
      { status: 500 }
    )
  }
}
