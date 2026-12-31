import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import {
  buildUserStorageKey,
  deleteOwnedPrivateFile,
  getContentTypeForExtension,
  getStorageProvider,
  sanitizeFilename,
  StorageNotConfiguredError,
} from '@/lib/storage'
import { enforceRemoteBookRetention } from '@/lib/storage/book-retention'
import {
  MAX_BOOK_FILE_BYTES,
  validateBookMagicBytes,
} from '@/lib/validation'

export async function POST(req: Request) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const provider = getStorageProvider()

    const formData = await req.formData()
    const file = formData.get('file') as File | null
    const bookId = formData.get('bookId') as string | null

    if (!file) {
      return NextResponse.json({ success: false, message: 'No file provided.' }, { status: 400 })
    }

    if (file.size <= 0 || file.size > MAX_BOOK_FILE_BYTES) {
      return NextResponse.json(
        {
          success: false,
          message: `File size must be between 1 byte and ${MAX_BOOK_FILE_BYTES / (1024 * 1024)} MB.`,
        },
        { status: 413 }
      )
    }

    const ext = file.name.split('.').pop()?.toLowerCase()
    if (ext !== 'epub' && ext !== 'pdf') {
      return NextResponse.json(
        { success: false, message: 'Only PDF and EPUB files are supported.' },
        { status: 400 }
      )
    }

    // Verify bookId ownership BEFORE writing to storage (prevents orphaned files & IDOR)
    let existingBook: { id: string; fileUrl: string | null } | null = null
    if (bookId && bookId.trim()) {
      existingBook = await prisma.book.findFirst({
        where: { id: bookId.trim(), usuario: user.usuario },
        select: { id: true, fileUrl: true },
      })
      if (!existingBook) {
        return NextResponse.json(
          { success: false, message: 'Book not found or access denied.' },
          { status: 404 }
        )
      }
    }

    const bytes = await file.arrayBuffer()
    const buffer = Buffer.from(bytes)

    if (!validateBookMagicBytes(buffer, ext)) {
      return NextResponse.json(
        {
          success: false,
          message: `Uploaded file content does not match a valid ${ext.toUpperCase()} archive/document.`,
        },
        { status: 400 }
      )
    }

    const safeFileName = sanitizeFilename(file.name, ext)
    const key = buildUserStorageKey(user.usuario, 'books', safeFileName)
    const contentType = getContentTypeForExtension(ext)
    const stored = await provider.put(key, buffer, contentType)

    let updatedBook = null
    if (existingBook) {
      const oldFileUrl = existingBook.fileUrl
      updatedBook = await prisma.book.update({
        where: { id: existingBook.id },
        data: {
          fileUrl: stored.url,
          format: ext,
        },
      })
      if (oldFileUrl && oldFileUrl !== stored.url) {
        await deleteOwnedPrivateFile(oldFileUrl, user.usuario)
      }
      await enforceRemoteBookRetention(prisma, user.usuario, existingBook.id)
    }

    return NextResponse.json({
      success: true,
      fileUrl: stored.url,
      format: ext,
      book: updatedBook,
    })
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      return NextResponse.json({ success: false, message: error.message }, { status: 501 })
    }
    console.error('Error handling file upload:', error)
    return NextResponse.json(
      { success: false, message: 'Error uploading file.' },
      { status: 500 }
    )
  }
}
